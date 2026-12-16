// Where the selected jet's current flight started.
//
//   GET /api/flight?hex=a1b2c3
//   → { hex, departure: { code, iata, name, city, country, lat, lon, distanceKm, departedAt } | null }
//
// Business jets broadcast no route, so the departure is inferred: find where the current leg
// begins in adsb.lol's full trace for the day (a "new leg" flag, or the last ground-to-air
// change), then take the nearest jet-capable airport (api/_data/airports.json, built from
// OurAirports by scripts/build_airports.py). Nothing is returned when the leg started before
// the trace begins or far from any airport.
import { readFileSync } from 'node:fs';

export const maxDuration = 15;

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };
const UA = { 'User-Agent': 'business-jet-globe (vercel relay)' };
const HEX_RE = /^[0-9a-f]{6}$/;
const MAX_MATCH_KM = 25;          // a leg that starts further than this from any airport isn't matched
const LOW_START_FT = 4000;        // a trace whose first point is this low counts as a take-off

let AIRPORTS = null;
const airports = () => (AIRPORTS ??= JSON.parse(readFileSync(new URL('./_data/airports.json', import.meta.url), 'utf8')));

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
  return json({
    hex,
    departure: departure && departure.distanceKm <= MAX_MATCH_KM ? { ...departure, departedAt: start.t } : null,
  }, 200, 'public, s-maxage=600, stale-while-revalidate=1200');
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
