// Per-aircraft lookups for the details panel, fetched when a jet is selected and cached.
//  - Owner: data/owners/<first 3 hex chars>.json, built weekly from the FAA registry
//    (US-registered jets only; individuals appear as "Private owner").
//  - Departure and arrival: /api/flight, which finds where the current leg began and the
//    nearest airport, and guesses the arrival airport while the jet is descending.
const shards = new Map();      // prefix → Promise<object|null>
const flights = new Map();     // hex → { at, promise }
const FLIGHT_TTL_MS = 100_000;  // the arrival guess changes as the jet descends

/** @returns {Promise<{o:string, c?:string, s?:string, f?:boolean}|null>} */
export function ownerFor(hex) {
  const prefix = hex.slice(0, 3);
  if (!shards.has(prefix)) {
    const url = new URL(`../../data/owners/${prefix}.json`, import.meta.url);
    shards.set(prefix, getJson(url).catch(() => null));
  }
  return shards.get(prefix).then((shard) => shard?.[hex] ?? null);
}

/** @returns {Promise<{departure: object|null, arrival: object|null, destinations: object[]}>} */
export function flightFor(hex, apiBase = '', type = '') {
  const hit = flights.get(hex);
  if (hit && Date.now() - hit.at < FLIGHT_TTL_MS) return hit.promise;
  const promise = getJson(`${apiBase.replace(/\/$/, '')}/api/flight?hex=${encodeURIComponent(hex)}&type=${encodeURIComponent(type || '')}`)
    .then((r) => ({ departure: r?.departure ?? null, arrival: r?.arrival ?? null, destinations: r?.destinations ?? [] }))
    .catch(() => null);
  flights.set(hex, { at: Date.now(), promise });
  if (flights.size > 300) flights.delete(flights.keys().next().value);
  return promise;
}

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(12_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** One airport's board from /api/airport (see api/airport.js), or null if it failed. */
export function getBoard(code, apiBase = '') {
  return getJson(`${apiBase.replace(/\/$/, '')}/api/airport?code=${encodeURIComponent(code)}`).catch(() => null);
}
