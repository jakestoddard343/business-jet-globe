// Recent tracks for every airborne aircraft of the given types, so the site can draw
// flight lines the moment it opens instead of growing them from its own 10s polls.
//
//   GET /api/tracks?types=E170,E75L,...
//   → { now, tracks: { <hex>: [[lat, lon, altFt|null, epochMs], ...] } }  (oldest first)
//
// The Vercel CDN caches each response for a few minutes (and serves the stale copy while it
// refreshes), so adsb.lol sees one fan-out of trace requests per cache period no matter how
// many people have the globe open. Visitors' clients then extend the lines themselves.
export const maxDuration = 30;

const TYPES_RE = /^[A-Z0-9]{2,4}(,[A-Z0-9]{2,4}){0,127}$/;
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };
const UA = { 'User-Agent': 'business-jet-globe (vercel relay)' };
const WINDOW_MS = 25 * 60_000;   // how much history to send
const SPACING_MS = 30_000;       // one point per 30s is plenty at globe scale
const CONCURRENCY = 12;
const PER_REQUEST_MS = 6_000;
const BUDGET_MS = 22_000;        // send whatever we have before the function times out
const MAX_AIRCRAFT = 600;

export function OPTIONS() {
  return new Response(null, { headers: CORS });
}

export async function GET(request) {
  const types = new URL(request.url).searchParams.get('types') || '';
  if (!TYPES_RE.test(types)) return json({ error: 'bad types' }, 400, 'no-store');

  const started = Date.now();
  let list;
  try {
    list = await fetchJson(`https://api.adsb.lol/v2/type/${types}`);
  } catch (err) {
    return json({ error: `upstream ${err.message}` }, 502, 'no-store');
  }
  const hexes = (list.ac ?? [])
    .filter(a => a.hex && !String(a.hex).startsWith('~') && a.alt_baro !== 'ground' && a.lat != null)
    .map(a => String(a.hex).toLowerCase())
    .slice(0, MAX_AIRCRAFT);

  const tracks = {};
  let next = 0;
  async function worker() {
    while (next < hexes.length && Date.now() - started < BUDGET_MS) {
      const hex = hexes[next++];
      try {
        const trace = await fetchJson(`https://adsb.lol/data/traces/${hex.slice(-2)}/trace_recent_${hex}.json`);
        const points = simplify(trace);
        if (points.length > 1) tracks[hex] = points;
      } catch { /* one missing trace just means that plane's line grows client-side */ }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  // A partial result (budget ran out) is still useful but shouldn't stick in the cache as long.
  const complete = next >= hexes.length;
  return json({ now: Date.now(), tracks }, 200,
    complete ? 'public, s-maxage=240, stale-while-revalidate=900' : 'public, s-maxage=30, stale-while-revalidate=120');
}

/** readsb trace → [[lat, lon, altFt|null, epochMs]], last WINDOW_MS, current leg only, thinned. */
export function simplify(trace) {
  const base = Number(trace?.timestamp) * 1000;
  const rows = Array.isArray(trace?.trace) ? trace.trace : [];
  if (!Number.isFinite(base) || !rows.length) return [];
  const end = base + rows[rows.length - 1][0] * 1000;
  const out = [];
  for (const r of rows) {
    const t = Math.round(base + r[0] * 1000);
    const [lat, lon, alt, , , flags] = [r[1], r[2], r[3], r[4], r[5], r[6]];
    if (t < end - WINDOW_MS || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (flags & 2) out.length = 0;  // bit 1: start of a new leg, so drop the previous flight
    if (flags & 1) continue;        // bit 0: stale position
    const last = out[out.length - 1];
    if (last && t - last[3] < SPACING_MS) continue;
    out.push([round(lat), round(lon), alt === 'ground' || !Number.isFinite(alt) ? null : alt, t]);
  }
  return out;
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(PER_REQUEST_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function json(body, status, cacheControl) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': cacheControl },
  });
}

const round = x => Math.round(x * 1e4) / 1e4;
