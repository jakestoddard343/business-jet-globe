// Where the selected jet's current flight started.
//
//   GET /api/flight?hex=a1b2c3
//   → { hex, departure: { code, iata, name, city, country, lat, lon, distanceKm, departedAt } | null,
//            arrival: { code, iata, name, city, country, lat, lon, distanceKm, guessed: true } | null }
//
// Business jets broadcast no route, so the departure is inferred: find where the current leg
// begins in adsb.lol's full trace for the day (a "new leg" flag, or the last ground-to-air
// change), then take the nearest jet-capable airport (api/_data/airports.js, built from
// OurAirports by scripts/build_airports.py). Nothing is returned when the leg started before
// the trace begins or far from any airport.
//
// The arrival is a guess, made only while the jet is descending: the airport ahead of it, along
// its track, that it can reach on its current descent. See arrivalGuess().
import AIRPORT_ROWS from './_data/airports.js';

export const maxDuration = 15;

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };
const UA = { 'User-Agent': 'business-jet-globe (vercel relay)' };
const HEX_RE = /^[0-9a-f]{6}$/;
const MAX_MATCH_KM = 25;          // a leg that starts further than this from any airport isn't matched
const LOW_START_FT = 4000;        // a trace whose first point is this low counts as a take-off
const DESCENT_FPM = -400;         // sinking faster than this counts as descending
const MAX_GUESS_FT = 24000;       // above this, a descent may be a step down, not an approach
const CONE_DEG = 35;              // how far off the nose an arrival airport may lie

const airports = () => AIRPORT_ROWS;

export function OPTIONS() {
  return new Response(null, { headers: CORS });
}

export async function GET(request) {
  const hex = (new URL(request.url).searchParams.get('hex') || '').toLowerCase();
  if (!HEX_RE.test(hex)) return json({ error: 'bad hex' }, 400, 'no-store');

  let trace;
  try {
    const res = await fetch(`https://adsb.lol/data/traces/${hex.slice(-2)}/trace_full_${hex}.json`,
      { headers: UA, signal: AbortSignal.timeout(8000) });
    if (res.status === 404) return json({ hex, departure: null }, 200, 'public, s-maxage=300');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    trace = await res.json();
  } catch (err) {
    return json({ error: `upstream ${err.message}` }, 502, 'no-store');
  }

  const start = legStart(trace);
  const departure = start && nearestAirport(start.lat, start.lon);
  // Short cache: the arrival guess appears once the descent starts.
  return json({
    hex,
    departure: departure && departure.distanceKm <= MAX_MATCH_KM ? { ...departure, departedAt: start.t } : null,
    arrival: arrivalGuess(trace),
  }, 200, 'public, s-maxage=90, stale-while-revalidate=60');
}

/** The first point of the current leg: { lat, lon, t } or null. */
export function legStart(trace) {
  const base = Number(trace?.timestamp) * 1000;
  const rows = Array.isArray(trace?.trace) ? trace.trace : [];
  if (!Number.isFinite(base) || !rows.length) return null;
  let start = -1;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r[6] & 2) start = i;                                     // readsb: new leg begins here
    if (r[3] === 'ground' && rows[i + 1] && rows[i + 1][3] !== 'ground') start = i;  // take-off roll
  }
  if (start < 0) {
    const first = rows[0];
    const alt = first[3] === 'ground' ? 0 : Number(first[3]);
    if (!(alt < LOW_START_FT)) return null;                      // already cruising when the trace began
    start = 0;
  }
  const r = rows[start];
  if (!Number.isFinite(r[1]) || !Number.isFinite(r[2])) return null;
  return { lat: r[1], lon: r[2], t: Math.round(base + r[0] * 1000) };
}

/**
 * Where a descending jet is probably landing: among airports ahead of it (within CONE_DEG of
 * its track) and within reach of its descent (about 3 nm per 1000 ft, with slack), the one that
 * is closest after weighting by how far off the nose it lies. Null unless the latest trace
 * point is airborne, below MAX_GUESS_FT and sinking.
 */
export function arrivalGuess(trace) {
  const rows = Array.isArray(trace?.trace) ? trace.trace : [];
  const r = rows[rows.length - 1];
  if (!r || r[3] === 'ground') return null;
  const [, lat, lon, altRaw, , track, , vrate] = r;
  const alt = Number(altRaw);
  if (![lat, lon, alt, track].every(Number.isFinite) || !(alt <= MAX_GUESS_FT)) return null;
  if (!(Number(vrate) <= DESCENT_FPM) && !(alt < 3000 && Number(vrate) < 0)) return null;
  const reachKm = (alt / 1000) * 3 * 1.852 * 1.6 + 15;
  let best = null;
  let bestScore = Infinity;
  for (const a of airports()) {
    if (Math.abs(a[5] - lat) > reachKm / 111) continue;          // quick latitude filter
    const km = haversineKm(lat, lon, a[5], a[6]);
    if (km > reachKm) continue;
    const off = km < 4 ? 0 : angleDiff(bearing(lat, lon, a[5], a[6]), track);
    if (off > CONE_DEG) continue;
    const score = km * (1 + off / 20) * (a[1] ? 1 : 1.15);      // nudge towards airports with an IATA code
    if (score < bestScore) { bestScore = score; best = { a, km }; }
  }
  if (!best) return null;
  const [code, iata, name, city, country, aLat, aLon] = best.a;
  return { code, iata, name, city, country, lat: aLat, lon: aLon, distanceKm: Math.round(best.km * 10) / 10, guessed: true };
}

function bearing(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180;
  const y = Math.sin((lon2 - lon1) * rad) * Math.cos(lat2 * rad);
  const x = Math.cos(lat1 * rad) * Math.sin(lat2 * rad) - Math.sin(lat1 * rad) * Math.cos(lat2 * rad) * Math.cos((lon2 - lon1) * rad);
  return (Math.atan2(y, x) / rad + 360) % 360;
}

const angleDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

export function nearestAirport(lat, lon) {
  let best = null;
  let bestKm = Infinity;
  for (const a of airports()) {
    const km = haversineKm(lat, lon, a[5], a[6]);
    if (km < bestKm) { bestKm = km; best = a; }
  }
  if (!best) return null;
  const [code, iata, name, city, country, aLat, aLon] = best;
  return { code, iata, name, city, country, lat: aLat, lon: aLon, distanceKm: Math.round(bestKm * 10) / 10 };
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

function json(body, status, cacheControl) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': cacheControl },
  });
}
