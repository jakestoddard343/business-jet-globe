// One airport's business-jet board: jets on the ground there, jets that took off from it on
// their current leg, and airborne jets that may be heading there, with a rough likelihood.
//
//   GET /api/airport?code=KTEB
//   → { airport: { code, iata, name, city, country, lat, lon },
//       onGround:   [{ hex, flight, reg, type }],
//       departures: [{ hex, flight, reg, type, departedAt, altFt, distanceKm }],
//       arrivals:   [{ hex, flight, reg, type, p, pArea, distanceKm, etaMin, altFt, from }],
//       checked, now }
//
// The live list of every business jet comes from adsb.lol in one request. Fetching every jet's
// full trace would be too much, so only plausible jets are checked: for departures, jets flying
// away from the airport along the line back to it; for arrivals, jets pointing at it and within
// their type's range. Each of those gets the same trace analysis as /api/flight (legStart for
// the departure, scoreAirports for the arrival), so the two views agree. `p` is the chance for
// this airport itself, `pArea` for it and its neighbours within 60 km.
import { JET_TYPE_CODES } from '../src/shared/models.js';
import {
  CORS, UA, airports, legStart, nearestAirport, scoreAirports, rangeKm, history,
  bearing, finalBearing, angleDiff, haversineKm, json,
} from './flight.js';

export const maxDuration = 30;

const CODE_RE = /^[A-Z0-9-]{3,7}$/;
const MAX_CHECKS = 70;           // trace fetches per request
const CONCURRENCY = 12;
const BUDGET_MS = 22_000;
const GROUND_KM = 4;             // a jet on the ground this close is "at" the airport
const MATCH_KM = 25;             // as MAX_MATCH_KM in flight.js
const AREA_KM = 60;
const MIN_P = 0.03;              // arrivals below this chance aren't listed

export function OPTIONS() {
  return new Response(null, { headers: CORS });
}

export async function GET(request) {
  const code = (new URL(request.url).searchParams.get('code') || '').toUpperCase();
  if (!CODE_RE.test(code)) return json({ error: 'bad code' }, 400, 'no-store');
  const row = airports().find((a) => a[0] === code);
  if (!row) return json({ error: 'unknown airport' }, 404, 'public, s-maxage=86400');
  const [, iata, name, city, country, lat, lon] = row;
  const started = Date.now();

  let list;
  try {
    // adsb.lol sometimes takes a while to answer for all types at once: retry once.
    const url = `https://api.adsb.lol/v2/type/${JET_TYPE_CODES.join(',')}`;
    const get = () => fetch(url, { headers: UA, signal: AbortSignal.timeout(9000) });
    const res = await get().catch(() => get());
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    list = (await res.json()).ac ?? [];
  } catch (err) {
    return json({ error: `upstream ${err.message}` }, 502, 'no-store');
  }

  const jets = list
    .filter((a) => a.hex && !String(a.hex).startsWith('~') && !(Number(a.dbFlags) & 1)
      && Number.isFinite(a.lat) && Number.isFinite(a.lon))
    .map((a) => ({
      hex: String(a.hex).toLowerCase(),
      flight: String(a.flight || '').trim() || null,
      reg: a.r || null,
      type: a.t || null,
      lat: a.lat, lon: a.lon,
      ground: a.alt_baro === 'ground',
      altFt: Number.isFinite(a.alt_baro) ? a.alt_baro : null,
      track: Number.isFinite(a.track) ? a.track : null,
      gs: Number.isFinite(a.gs) ? a.gs : null,
      km: haversineKm(lat, lon, a.lat, a.lon),
    }));

  const onGround = jets.filter((j) => j.ground && j.km <= GROUND_KM).map(pub);

  // Plausible departures: moving away from here along the line back to the airport.
  // Plausible arrivals: pointing at the airport and within the type's range.
  const candidates = new Map();
  for (const j of jets) {
    if (j.ground || j.track == null) continue;
    const reach = rangeKm(j.type) * 1.05;
    if (j.km > reach) continue;
    const away = j.km > 2 ? finalBearing(lat, lon, j.lat, j.lon) : j.track;
    const toward = bearing(j.lat, j.lon, lat, lon);
    const slack = j.km < 40 ? 90 : j.km < 150 ? 40 : 25;
    if (angleDiff(away, j.track) <= slack) candidates.set(j.hex, { j, score: j.km, dep: true });
    if (j.km < 3 || angleDiff(toward, j.track) <= slack + 10) {
      const prev = candidates.get(j.hex);
      const eta = j.gs ? j.km / (j.gs * 1.852) : 99;
      candidates.set(j.hex, { j, score: Math.min(prev?.score ?? Infinity, eta * 400), arr: true, dep: prev?.dep });
    }
  }
  const toCheck = [...candidates.values()].sort((x, y) => x.score - y.score).slice(0, MAX_CHECKS);

  const airportTotals = await history(request, 'airports.json');
  const departures = [];
  const arrivals = [];
  let next = 0;
  let checked = 0;
  async function worker() {
    while (next < toCheck.length && Date.now() - started < BUDGET_MS) {
      const { j } = toCheck[next++];
      let trace;
      try {
        const res = await fetch(`https://adsb.lol/data/traces/${j.hex.slice(-2)}/trace_full_${j.hex}.json`,
          { headers: UA, signal: AbortSignal.timeout(6000) });
        if (!res.ok) continue;
        trace = await res.json();
      } catch { continue; }
      checked++;
      const start = legStart(trace);
      const dep = start && nearestAirport(start.lat, start.lon);
      const from = dep && dep.distanceKm <= MATCH_KM ? dep : null;
      if (from?.code === code) {
        departures.push({ ...pub(j), departedAt: start.t, altFt: j.altFt, distanceKm: Math.round(j.km) });
        continue;                                   // just left here, so not arriving here
      }
      const jet = await history(request, `${j.hex.slice(0, 3)}.json`).then((s) => s?.[j.hex] ?? null);
      const scored = scoreAirports(trace, start?.index ?? 0, rangeKm(trace?.t || j.type),
        { jet, airports: airportTotals, from: from?.code });
      const own = scored.find((x) => x.a[0] === code);
      if (!own) continue;
      const pArea = scored.reduce((sum, x) => sum + (haversineKm(lat, lon, x.a[5], x.a[6]) <= AREA_KM ? x.p : 0), 0);
      if (own.p < MIN_P && pArea < MIN_P * 3) continue;
      arrivals.push({
        ...pub(j), p: Math.round(own.p * 100), pArea: Math.round(pArea * 100),
        distanceKm: Math.round(j.km), etaMin: j.gs ? Math.round((j.km / (j.gs * 1.852)) * 60) : null,
        altFt: j.altFt, from: from ? (from.iata || from.code) : null,
      });
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  departures.sort((x, y) => y.departedAt - x.departedAt);
  arrivals.sort((x, y) => y.p - x.p || (x.etaMin ?? 999) - (y.etaMin ?? 999));
  const complete = next >= toCheck.length;
  return json({
    airport: { code, iata, name, city, country, lat, lon },
    onGround, departures, arrivals: arrivals.slice(0, 40),
    checked, candidates: toCheck.length, now: Date.now(),
  }, 200, complete ? 'public, s-maxage=120, stale-while-revalidate=300' : 'public, s-maxage=30, stale-while-revalidate=60');
}

const pub = (j) => ({ hex: j.hex, flight: j.flight, reg: j.reg, type: j.type });
