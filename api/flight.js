// Where the selected jet's current flight started.
//
//   GET /api/flight?hex=a1b2c3
//   → { hex, departure: { code, iata, name, city, country, lat, lon, distanceKm, departedAt } | null,
//            destinations: [{ code, iata, name, city, country, lat, lon, distanceKm,
//                             p, pAirport, nearby }],  // % for the area, % for this airport
//            arrival: destinations[0] + { guessed: true } | null }
//
// Business jets broadcast no route, so the departure is inferred: find where the current leg
// begins in adsb.lol's full trace for the day (a "new leg" flag, or the last ground-to-air
// change), then take the nearest jet-capable airport (api/_data/airports.js, built from
// OurAirports by scripts/build_airports.py). Nothing is returned when the leg started before
// the trace begins or far from any airport.
//
// The arrival is a guess: airports ahead of the jet ranked by how well they fit its heading, the
// leg flown so far and its descent, with rough percentages. See destinations().
import AIRPORT_ROWS from './_data/airports.js';

export const maxDuration = 15;

export const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };
export const UA = { 'User-Agent': 'business-jet-globe (vercel relay)' };
const HEX_RE = /^[0-9a-f]{6}$/;
const MAX_MATCH_KM = 25;          // a leg that starts further than this from any airport isn't matched
const LOW_START_FT = 4000;        // a trace whose first point is this low counts as a take-off
const AREA_KM = 60;               // airports this close together count as one destination area
const DESCENT_FPM = -400;         // sinking faster than this counts as descending
const MAX_GUESS_FT = 24000;       // above this, a descent may be a step down, not an approach

export const airports = () => AIRPORT_ROWS;

export function OPTIONS() {
  return new Response(null, { headers: CORS });
}

export async function GET(request) {
  const params = new URL(request.url).searchParams;
  const hex = (params.get('hex') || '').toLowerCase();
  const typeHint = (params.get('type') || '').toUpperCase().slice(0, 4);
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
  const found = start && nearestAirport(start.lat, start.lon);
  const departure = found && found.distanceKm <= MAX_MATCH_KM ? found : null;
  const [jet, airportTotals] = await Promise.all([
    history(request, `${hex.slice(0, 3)}.json`).then((shard) => shard?.[hex] ?? null),
    history(request, 'airports.json'),
  ]);
  const list = destinations(trace, start?.index ?? 0, rangeKm(trace?.t || typeHint),
    { jet, airports: airportTotals, from: departure?.code });
  // Short cache: the guesses sharpen as the jet flies on and descends.
  return json({
    hex,
    departure: departure ? { ...departure, departedAt: start.t } : null,
    destinations: list,
    arrival: list[0] ? { ...list[0], guessed: true } : null,
  }, 200, 'public, s-maxage=90, stale-while-revalidate=60');
}

// Landing history built daily by scripts/build_history.py into data/history/, served as static
// files by this same deployment. Missing files (no history yet) just mean no history.
const historyCache = new Map();   // file → { at, promise }
export function history(request, file) {
  const hit = historyCache.get(file);
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit.promise;
  const promise = fetch(new URL(`/data/history/${file}`, request.url), { signal: AbortSignal.timeout(3000) })
    .then((res) => (res.ok ? res.json() : null))
    .catch(() => null);
  historyCache.set(file, { at: Date.now(), promise });
  if (historyCache.size > 500) historyCache.delete(historyCache.keys().next().value);
  return promise;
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
  return { lat: r[1], lon: r[2], t: Math.round(base + r[0] * 1000), index: start };
}

/**
 * Where the jet is probably heading: a ranked list of airports with rough likelihoods.
 *
 * Each airport ahead of the jet gets a score from four things, then the scores are normalised
 * so the list adds up to 100%:
 *  - Heading: how far the airport lies off the jet's current track (and, on longer legs, off
 *    the great circle it has flown since departure). Jets fly close to straight lines.
 *  - Descent: while sinking below MAX_GUESS_FT, airports near where that descent would end
 *    score higher; while cruising, airports nearer than the top of descent score lower.
 *  - Range: airports beyond what the type can still fly (its range less the distance flown so
 *    far, with a little slack) are left out.
 *  - Trip length: business-jet legs are mostly 500 to 3,000 km, and a jet that has already
 *    flown far is likely to fly further, so the total leg length gets a broad prior.
 *  - Airport: large and medium airports count more than small ones, and airports that see more
 *    business-jet landings count more (from data/history/airports.json once it exists, else
 *    the hand-made BIZJET_HUBS list).
 *  - This jet's history: airports it has landed at before, and above all ones it has flown to
 *    from today's departure airport, count much more (data/history/<prefix>.json).
 * The percentages are a heuristic ranking, not a calibrated forecast.
 *
 * @returns {{ code, iata, name, city, country, lat, lon, distanceKm, p }[]} best first, at most 5
 */
export function destinations(trace, legStartIndex = 0, rangeLimitKm = 7500, hist = {}) {
  const scored = scoreAirports(trace, legStartIndex, rangeLimitKm, hist);
  if (!scored.length) return [];

  // Far from the destination the heading points at a metro area more than at one airport, so
  // airports within AREA_KM of a likelier one are grouped under it: `p` is the whole area's
  // chance, `pAirport` the lead airport's own, and `nearby` how many others the area holds.
  const areas = [];
  for (const x of scored.slice(0, 400)) {
    const area = areas.find((g) => haversineKm(g.a[5], g.a[6], x.a[5], x.a[6]) <= AREA_KM);
    if (area) { area.p += x.p; area.nearby += 1; } else areas.push({ ...x, pAirport: x.p, nearby: 0 });
  }
  areas.sort((x, y) => y.p - x.p);
  return areas.slice(0, 5).map(({ a, km, p, pAirport, nearby }) => {
    const [code, iata, name, city, country, aLat, aLon] = a;
    return { code, iata, name, city, country, lat: aLat, lon: aLon, distanceKm: Math.round(km),
      p: Math.round(p * 100), pAirport: Math.round(pAirport * 100), nearby };
  }).filter((c) => c.p >= 1);
}

/**
 * Every candidate airport for the jet's current leg, best first: { a (airport row), km, ll, p }
 * with p summing to 1. See destinations() for what the score weighs.
 */
export function scoreAirports(trace, legStartIndex = 0, rangeLimitKm = 7500, hist = {}) {
  const rows = (Array.isArray(trace?.trace) ? trace.trace : []).filter((r) => Number.isFinite(r[1]) && Number.isFinite(r[2]));
  const now = rows[rows.length - 1];
  if (!now || now[3] === 'ground') return [];
  const [t, lat, lon, altRaw, , trackRaw, , vrate] = now;
  const alt = Number(altRaw);
  if (!Number.isFinite(alt)) return [];

  // Heading: the bearing over the last ~3 minutes, which irons out wobble; the current track
  // breaks ties when the jet has only just turned.
  const recent = rows.findLast((r) => t - r[0] >= 180) ?? rows[0];
  const recentKm = haversineKm(recent[1], recent[2], lat, lon);
  const track = Number.isFinite(Number(trackRaw)) ? Number(trackRaw)
    : recentKm > 2 ? finalBearing(recent[1], recent[2], lat, lon) : null;
  if (track == null) return [];
  const smoothed = recentKm > 5 ? finalBearing(recent[1], recent[2], lat, lon) : track;

  // The leg so far: distance flown, and the great circle from where it began.
  const legRows = rows.slice(Math.max(0, legStartIndex));
  let flownKm = 0;
  for (let i = 1; i < legRows.length; i++) flownKm += haversineKm(legRows[i - 1][1], legRows[i - 1][2], legRows[i][1], legRows[i][2]);
  const origin = legRows[0];
  const originKm = haversineKm(origin[1], origin[2], lat, lon);
  const legBearing = originKm > 150 ? finalBearing(origin[1], origin[2], lat, lon) : null;

  const descending = alt <= MAX_GUESS_FT && (Number(vrate) <= DESCENT_FPM || (alt < 3000 && Number(vrate) < 0));
  const todKm = (h) => Math.max(0, alt - h) / 1000 * 3 * 1.852;  // ~3 nm per 1000 ft to lose
  const tripMedianKm = Math.min(rangeLimitKm * 0.8, Math.max(900, rangeLimitKm * 0.3, flownKm * 1.5));
  const rangeLeftKm = Math.max(300, rangeLimitKm * 1.05 - flownKm);
  const maxKm = descending ? Math.min(rangeLeftKm, todKm(0) * 1.8 + 30) : rangeLeftKm;

  const jetLandings = hist.jet?.a ?? {};
  const jetTotal = Object.values(jetLandings).reduce((x, y) => x + y, 0);
  const routes = hist.jet?.r ?? {};
  const fromHere = hist.from ? Object.entries(routes).filter(([k]) => k.startsWith(`${hist.from}>`)) : [];
  const fromTotal = fromHere.reduce((x, [, n]) => x + n, 0);
  const totals = hist.airports && Object.keys(hist.airports).length > 50 ? hist.airports : null;
  const maxTotal = totals ? Math.max(...Object.values(totals)) : 0;

  const scored = [];
  for (const a of airports()) {
    if (Math.abs(a[5] - lat) > maxKm / 111) continue;
    const km = haversineKm(lat, lon, a[5], a[6]);
    if (km > maxKm || km < 1) continue;
    if (legRows.length > 20 && haversineKm(origin[1], origin[2], a[5], a[6]) < 5 && flownKm > 100) continue; // not back home
    const brg = bearing(lat, lon, a[5], a[6]);
    const off = Math.min(angleDiff(brg, track), angleDiff(brg, smoothed));
    const sigma = 5 + (Math.atan(20 / km) * 180) / Math.PI;       // close airports get more angular slack
    if (off > 4 * sigma) continue;
    let ll = -0.5 * (off / sigma) ** 2;
    if (legBearing != null && !descending) ll += -0.5 * (angleDiff(brg, legBearing) / 25) ** 2 * 0.5;
    const tod = todKm(a[8] || 0);
    if (descending) {
      ll += -0.5 * ((km - tod) / Math.max(30, tod * 0.6)) ** 2;
    } else if (km < tod * 0.8) {
      ll += -0.5 * ((tod * 0.8 - km) / 40) ** 2;               // too close to reach from cruise
    }
    const tripKm = flownKm + km;
    ll += -0.5 * (Math.log(tripKm / tripMedianKm) / 0.8) ** 2;
    ll += Math.log(airportPrior(a, totals, maxTotal));
    // This jet's own habits: share of its landings here, and of its legs from today's origin.
    const n = jetLandings[a[0]] || 0;
    if (n) ll += Math.log(1 + (8 * n) / (jetTotal + 2));
    const r = hist.from ? routes[`${hist.from}>${a[0]}`] || 0 : 0;
    if (r) ll += Math.log(1 + (15 * r) / (fromTotal + 2));
    scored.push({ a, km, ll });
  }
  if (!scored.length) return [];
  scored.sort((x, y) => y.ll - x.ll);
  const max = scored[0].ll;
  const total = scored.reduce((sum, x) => sum + Math.exp(x.ll - max), 0);
  for (const x of scored) x.p = Math.exp(x.ll - max) / total;
  return scored;
}

// Published maximum range in nautical miles by ICAO type code (rounded; real legs are shorter
// with reserves, passengers and wind, which the trip-length prior allows for).
const RANGE_NM = {
  LJ23: 1500, LJ24: 1600, LJ25: 1600, LJ28: 1500, LJ31: 1700, LJ35: 2000, LJ36: 2500,
  LJ40: 1700, LJ45: 2000, LJ70: 2000, LJ75: 2000, LJ55: 2200, LJ60: 2400, LJ85: 3000,
  CL30: 3100, CL35: 3200, CL60: 4000, GL5T: 5200, GLEX: 6000, GL6T: 6600, GL7T: 7700, GL8T: 8000,
  C510: 1150, C25M: 1550, C525: 1300, C25A: 1600, C25B: 2000, C25C: 2200,
  C500: 1300, C501: 1300, C550: 1900, C551: 1900, C55B: 1900, S550: 1900, C560: 1900,
  C56X: 2100, C650: 2300, C680: 3200, C68A: 2700, C750: 3400, C700: 3500,
  FA10: 1900, FA20: 1900, F2TH: 4000, FA50: 3300, F900: 4700, FA5X: 5200, FA6X: 5500, FA7X: 5950, FA8X: 6450,
  E50P: 1200, E55P: 2000, E545: 2900, E550: 3300, E35L: 3900,
  ASTR: 2900, G150: 2900, GALX: 3600, G280: 3600, GLF2: 3700, GLF3: 3700, GLF4: 4300,
  GA5C: 5300, GA6C: 6600, GLF5: 6750, GLF6: 7000, GA7C: 7750, GA8C: 8200,
  BE40: 1900, MU30: 1500, PRM1: 1400, H25A: 1500, H25B: 2700, H25C: 2700, HA4T: 3200,
  HDJT: 1400, PC24: 2000, SF50: 1300, EA50: 1100, SJ30: 2500,
  WW24: 2700, SBR1: 2000, SBR2: 2000, HFB3: 1300, L29A: 2400, L29B: 2700,
};
export const rangeKm = (type) => (RANGE_NM[type] ?? 4000) * 1.852;

// Airports with the most business-jet traffic (FBO hubs), by ICAO code. A hand-made list; it
// only nudges the ranking, so a missing airport still shows up when the heading points at it.
export const BIZJET_HUBS = new Set((
  'KTEB KHPN KVNY KDJT KFXE KOPF KMMU KDAL KHOU KAPA KASE KEGE KSDL KLAS KBCT KSNA KCRQ KPDK KBED ' +
  'KACK KMVY KMDW KPWK KADS KSAN KSJC KOAK KBFI KSUA KAPF KMIA KFLL KIAD KDCA KBOS KATL KSFO KLAX ' +
  'KSMO KBUR KTRM KPSP KSUN KJAC KBZN KTEX KHDN KSBA KMRY KAUS KSAT KIAH KBNA KCLT KTPA KSRQ KSLC ' +
  'KDEN KPHX KMSY KMSP KPTK KFRG KISP KEWR KJFK KORD KSTL KCMH KIND KSDF KRDU KCHS KSAV KHHH KMYR ' +
  'KOMA KMCI KTUL KOKC KABQ KRNO KTRK KSEE KFAT KSMF KPDX KSEA KGEG KMKE KCLE KPIT KPHL KBWI KHEF ' +
  'KJYO KORL KMCO KSFB KOSU KAGS KVRB KNEW KLUK KDPA KPVD KMHT KPSM KBDL KALB ' +
  'CYYZ CYUL CYVR CYYC CYTZ MMSD MMUN MMTO MMPR MMCZ MMLO TNCM TIST TJSJ MYNN MYEF MBPV TBPB MDPC ' +
  'LFPB LFMD LFMN LFLB LFTH LSGG LSZH LSZS EGLF EGGW EGLC EGKB EGSS EGLL EGWU EGTK LIML LIRA LIEO ' +
  'LIRQ LIPZ LEIB LEPA LEMD LEBL LEMG EDDM EDDF EDDB EDDL EHAM EBBR LOWW LOWS LKPR EPWA LPPT GCLP ' +
  'OMDW OMDB OMAA OERK OEJN OTHH LTFJ LTBA UUWW VHHH WSSS RJTT ZBAA YSSY SBGR SAEZ FAOR'
).split(' '));

function airportPrior(a, totals, maxTotal) {
  const [code, iata, , , , , , size] = a;
  const base = size === 3 ? 1 : size === 2 ? 0.8 : iata ? 0.3 : 0.1;
  if (totals) return base * (1 + (5 * Math.log1p(totals[code] || 0)) / Math.log1p(maxTotal));
  return BIZJET_HUBS.has(code) ? base * 4 : base;
}

/** Bearing of travel at the end of the great circle from point 1 to point 2. */
export function finalBearing(lat1, lon1, lat2, lon2) {
  return (bearing(lat2, lon2, lat1, lon1) + 180) % 360;
}

export function bearing(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180;
  const y = Math.sin((lon2 - lon1) * rad) * Math.cos(lat2 * rad);
  const x = Math.cos(lat1 * rad) * Math.sin(lat2 * rad) - Math.sin(lat1 * rad) * Math.cos(lat2 * rad) * Math.cos((lon2 - lon1) * rad);
  return (Math.atan2(y, x) / rad + 360) % 360;
}

export const angleDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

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

export function haversineKm(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

export function json(body, status, cacheControl) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': cacheControl },
  });
}
