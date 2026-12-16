// Build data/airports-map.json: the airports the globe can draw when "Airports" is on.
//
//   node scripts/build_airport_map.mjs
//
// Every large airport, the busy business-jet airports in api/flight.js (BIZJET_HUBS), and,
// once data/history/airports.json exists, the 400 airports with the most business-jet
// landings. Each row: [code, iata, name, city, lat, lon, tier], tier 2 = busy for business
// jets, 1 = other large airport. The History workflow re-runs this after each day.
import { readFileSync, writeFileSync } from 'node:fs';
import AIRPORTS from '../api/_data/airports.js';
import { BIZJET_HUBS } from '../api/flight.js';

const root = new URL('../', import.meta.url);
let busy = new Set();
try {
  const totals = JSON.parse(readFileSync(new URL('data/history/airports.json', root), 'utf8'));
  busy = new Set(Object.entries(totals).sort((a, b) => b[1] - a[1]).slice(0, 400).map(([code]) => code));
} catch { /* no history yet */ }

const rows = [];
for (const [code, iata, name, city, , lat, lon, size] of AIRPORTS) {
  const tier = BIZJET_HUBS.has(code) || busy.has(code) ? 2 : size === 3 ? 1 : 0;
  if (tier) rows.push([code, iata, name, city, lat, lon, tier]);
}
writeFileSync(new URL('data/airports-map.json', root), JSON.stringify(rows));
console.log(`${rows.length} airports (${rows.filter((r) => r[6] === 2).length} busy) -> data/airports-map.json`);
