// Live business jet feed from adsb.lol. See CONTRACT.md.
//
// One request per poll covers every business jet type: /v2/type/{codes} passes the
// comma-separated list straight to readsb's find_type. The /v2 endpoints send no
// CORS headers, so they go through the site's own relay (api/v2.js, same origin).
// Aircraft on the ground and aircraft adsb.lol flags as military are dropped.
// Routes come from /api/0/routeset, which does send CORS headers, so that call
// always goes straight to adsb.lol.
//
// `?demo=1` (or config.demo) swaps in synthetic flights for offline development.
import { JET_TYPE_CODES, familyForType } from '../shared/models.js';

const ROUTES_API = 'https://api.adsb.lol/api/0/routeset';
const ROUTE_BATCH = 100;            // server limit per routeset call
const ROUTE_TTL_MS = 30 * 60_000;   // callsign → route rarely changes mid-flight
const ROUTE_RETRY_MS = 5 * 60_000;  // retry unknown routes this often
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_BACKOFF_MS = 120_000;
const TRAIL_BREAK_MS = 10 * 60_000; // a gap this long starts a fresh trail
const TRAIL_MIN_MOVE_DEG = 0.005;   // ~500 m; skip duplicate points while parked
const SEED_KEEP_MS = 5 * 60_000;    // how long relay tracks wait for their plane to appear

export function createFeed(store, config) {
  if (config.demo || new URLSearchParams(location.search).get('demo') === '1') {
    return createDemoFeed(store, config);
  }

  const base = config.apiBase.replace(/\/$/, '');
  const typeUrl = `${base}/v2/type/${JET_TYPE_CODES.join(',')}`;
  const seedUrl = `${base}/api/tracks?types=${JET_TYPE_CODES.join(',')}`;
  const tracks = new Map();  // hex → Aircraft (with trail), survives between polls
  const routes = new Map();  // callsign → { route, fetchedAt }
  let seeds = new Map();     // hex → recent track from the relay, used once per plane
  let timer = null;
  let running = false;
  let failures = 0;
  let lastSuccess = null;
  let routesInFlight = false;

  async function poll() {
    if (!running) return;
    try {
      const data = await getJson(typeUrl);
      failures = 0;
      lastSuccess = Date.now();
      ingest(data);
      publish({ state: 'live', lastUpdated: lastSuccess });
      refreshRoutes();
    } catch (err) {
      failures++;
      prune();
      const recent = lastSuccess && Date.now() - lastSuccess < config.staleAfterMs;
      publish({
        state: recent ? 'stale' : 'error',
        lastUpdated: lastSuccess,
        message: describeError(err),
      });
      console.warn('[feed] poll failed', err);
    }
    schedule();
  }

  function schedule() {
    if (!running) return;
    clearTimeout(timer);
    // Back off on repeated failures so a down API isn't hammered by every open kiosk.
    const delay = failures
      ? Math.min(MAX_BACKOFF_MS, config.refreshMs * 2 ** Math.min(failures - 1, 4))
      : config.refreshMs;
    // A hidden tab only needs to stay roughly current.
    timer = setTimeout(poll, document.hidden ? Math.max(delay, 60_000) : delay);
  }

  function ingest(data) {
    const list = data.ac ?? data.aircraft ?? [];
    const serverNow = normalizeEpochMs(data.now) ?? Date.now();
    const seen = new Set();

    for (const raw of list) {
      const a = normalize(raw, serverNow);
      if (!a) continue;
      seen.add(a.hex);
      const prev = tracks.get(a.hex);
      a.trail = extendTrail(prev, a, config.trailPoints);
      if (!prev) a.trail = takeSeed(a.hex, a.trail);
      applyRoute(a, a.callsign && routes.get(a.callsign)?.route);
      if (prev && !a.operator) a.operator = prev.operator;
      tracks.set(a.hex, a);
    }

    prune(seen);
  }

  // Aircraft missing from the latest snapshot linger until staleAfterMs, so a single
  // dropped report doesn't make a plane blink off the globe. During an outage every
  // plane ages out the same way rather than freezing in place.
  function prune(seen = new Set()) {
    const now = Date.now();
    for (const [hex, a] of tracks) {
      if (!seen.has(hex) && now - a.seenAt > config.staleAfterMs) tracks.delete(hex);
    }
  }

  async function refreshRoutes() {
    if (routesInFlight) return;
    const now = Date.now();
    const wanted = [];
    for (const a of tracks.values()) {
      if (!a.callsign || a.onGround) continue;
      const cached = routes.get(a.callsign);
      const ttl = cached?.route ? ROUTE_TTL_MS : ROUTE_RETRY_MS;
      if (!cached || now - cached.fetchedAt > ttl) wanted.push(a);
    }
    if (!wanted.length) return;

    routesInFlight = true;
    try {
      // At most three batches per poll keeps the first load gentle; the rest follow next poll.
      for (let i = 0; i < Math.min(wanted.length, ROUTE_BATCH * 3); i += ROUTE_BATCH) {
        const batch = wanted.slice(i, i + ROUTE_BATCH);
        const body = { planes: batch.map(a => ({ callsign: a.callsign, lat: a.lat, lng: a.lon })) };
        const result = await getJson(ROUTES_API, { method: 'POST', body: JSON.stringify(body) });
        const fetchedAt = Date.now();
        for (const a of batch) routes.set(a.callsign, { route: null, fetchedAt });
        for (const r of Array.isArray(result) ? result : []) {
          routes.set(r.callsign, { route: parseRoute(r), fetchedAt });
        }
      }
      for (const a of tracks.values()) applyRoute(a, a.callsign && routes.get(a.callsign)?.route);
      if (running) publish(store.get().feedStatus);
    } catch (err) {
      // Routes are a nice-to-have; the feed carries on without them.
      console.warn('[feed] route lookup failed', err);
    } finally {
      routesInFlight = false;
    }
  }

  // The relay caches every airborne plane's last ~25 minutes, so flight lines can be drawn
  // on page load. Optional: without it (or before it answers) lines grow from our own polls.
  async function loadSeeds() {
    try {
      const data = await getJson(seedUrl, {}, 30_000);  // a cold cache can take ~20s
      seeds = new Map(Object.entries(data.tracks ?? {}));
      for (const a of tracks.values()) a.trail = takeSeed(a.hex, a.trail);
      if (running && tracks.size) publish(store.get().feedStatus);
      // Anything unclaimed after a few minutes is too old to be useful.
      setTimeout(() => seeds.clear(), SEED_KEEP_MS);
    } catch (err) {
      console.info('[feed] no recent tracks from relay', err?.message ?? err);
    }
  }

  function takeSeed(hex, trail) {
    const seed = seeds.get(hex);
    if (!seed) return trail;
    seeds.delete(hex);
    return mergeSeed(seed, trail, config.trailPoints);
  }

  function publish(feedStatus) {
    store.set({ aircraft: [...tracks.values()].map(a => ({ ...a })), feedStatus });
  }

  function onVisibility() {
    // Coming back to a tab that was throttled: refresh right away.
    if (!document.hidden && running) { clearTimeout(timer); poll(); }
  }

  return {
    start() {
      if (running) return;
      running = true;
      store.set({ feedStatus: { state: 'loading', lastUpdated: null } });
      document.addEventListener('visibilitychange', onVisibility);
      poll();
      loadSeeds();
    },
    stop() {
      running = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}

// ---------------------------------------------------------------------------
// Normalization

/** Turn one adsb.lol / readsb aircraft record into the contract's Aircraft shape. */
export function normalize(raw, serverNowMs = Date.now()) {
  const typeCode = raw.t ? String(raw.t).trim().toUpperCase() : null;
  const family = familyForType(typeCode);
  if (!family) return null;
  if (Number(raw.dbFlags) & 1) return null;   // military (dbFlags bit 0)
  if (raw.alt_baro === 'ground') return null;  // "flying right now": parked and taxiing jets stay off the globe

  const lat = num(raw.lat);
  const lon = num(raw.lon);
  if (lat === null || lon === null) return null;

  const onGround = raw.alt_baro === 'ground';
  const altFt = onGround ? null : num(raw.alt_baro) ?? num(raw.alt_geom);
  const seenPos = num(raw.seen_pos) ?? num(raw.seen) ?? 0;
  const callsign = raw.flight ? String(raw.flight).trim() || null : null;

  return {
    hex: String(raw.hex).toLowerCase(),
    callsign,
    registration: raw.r ? String(raw.r).trim() : null,
    typeCode,
    family: family.id,
    lat,
    lon,
    altFt,
    gsKt: num(raw.gs),
    track: num(raw.track) ?? num(raw.true_heading) ?? num(raw.mag_heading),
    vrateFpm: num(raw.baro_rate) ?? num(raw.geom_rate),
    onGround,
    squawk: raw.squawk ?? null,
    operator: titleCase(raw.ownOp) ?? operatorForCallsign(callsign),
    origin: null,
    destination: null,
    seenAt: Math.round(serverNowMs - seenPos * 1000),
    trail: [],
    // Extras beyond the contract, for the details panel.
    description: raw.desc ?? null,
    emergency: raw.emergency && raw.emergency !== 'none' ? raw.emergency : null,
    // Owner asked not to be tracked publicly (FAA LADD, or a privacy ICAO address): the UI hides the owner.
    private: Boolean(Number(raw.dbFlags) & (8 | 4)) || String(raw.hex).startsWith('~'),
    route: null,  // { number, airlineCode, airports: [{icao, iata, name, city, country, lat, lon}, ...] }
  };
}

function extendTrail(prev, a, maxPoints) {
  const point = [a.lat, a.lon, a.altFt, a.seenAt];
  if (!prev || a.seenAt - prev.seenAt > TRAIL_BREAK_MS) return [point];
  const trail = prev.trail;
  const last = trail[trail.length - 1];
  if (last && last[3] >= a.seenAt) return trail;  // no newer position
  if (last && Math.abs(last[0] - a.lat) < TRAIL_MIN_MOVE_DEG && Math.abs(last[1] - a.lon) < TRAIL_MIN_MOVE_DEG) {
    return trail;
  }
  return [...trail, point].slice(-maxPoints);
}

/** Put the relay's older points in front of the live trail, if they join up. */
export function mergeSeed(seed, trail, maxPoints) {
  const first = trail[0];
  if (!first) return seed.slice(-maxPoints);
  const older = seed.filter(p => Array.isArray(p) && p[3] < first[3] - 1000);
  const last = older[older.length - 1];
  if (!last || first[3] - last[3] > TRAIL_BREAK_MS) return trail;
  return [...older, ...trail].slice(-maxPoints);
}

function parseRoute(r) {
  if (!r || r.airport_codes === 'unknown' || r.plausible === false) return null;
  const airports = (r._airports ?? []).map(ap => ({
    icao: ap.icao, iata: ap.iata || null, name: ap.name, city: ap.location,
    country: ap.countryiso2, lat: ap.lat, lon: ap.lon,
  }));
  if (airports.length < 2) return null;
  return {
    number: r.number && r.number !== 'unknown' ? r.number : null,
    airlineCode: r.airline_code && r.airline_code !== 'unknown' ? r.airline_code : null,
    airports,  // origin first, destination last, any stops between
  };
}

function applyRoute(a, route) {
  a.route = route || null;
  if (!a.route) { a.origin = a.destination = null; return; }
  const code = ap => ap.iata || ap.icao;
  a.origin = code(a.route.airports[0]);
  a.destination = code(a.route.airports[a.route.airports.length - 1]);
}

// ---------------------------------------------------------------------------
// Helpers

async function getJson(url, init = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      signal: ctrl.signal,
      cache: 'no-store',
      headers: init.body ? { 'Content-Type': 'application/json' } : undefined,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

function describeError(err) {
  if (err?.name === 'AbortError') return 'Flight data timed out';
  if (err instanceof TypeError) return 'Flight data unreachable';  // network or CORS
  return `Flight data error (${err?.message ?? 'unknown'})`;
}

function num(v) {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

function normalizeEpochMs(v) {
  const n = num(v);
  if (n === null) return null;
  return n < 1e12 ? n * 1000 : n;  // readsb sends ms; older builds sent seconds
}

function titleCase(s) {
  if (!s || !String(s).trim()) return null;
  return String(s).trim().toLowerCase().replace(/\b([a-z])/g, c => c.toUpperCase())
    .replace(/\b(Inc|Llc|Ltd|Sa|Ag)\b/g, m => m.toUpperCase());
}

// Callsign prefix → operator, for the large fractional and charter fleets.
// Used only when the feed carries no owner/operator name.
const OPERATORS = {
  EJA: 'NetJets', NJE: 'NetJets Europe', LXJ: 'Flexjet', VJT: 'VistaJet', JTL: 'Jet Linx',
  XSR: 'Executive AirShare', EJM: 'Executive Jet Management',
};

function operatorForCallsign(callsign) {
  if (!callsign || !/^[A-Z]{3}\d/.test(callsign)) return null;
  return OPERATORS[callsign.slice(0, 3)] ?? null;
}

// ---------------------------------------------------------------------------
// Demo mode: synthetic flights with the same output shape.

function createDemoFeed(store, config) {
  let timer = null;
  const families = [...new Set(JET_TYPE_CODES.map(t => familyForType(t)))];
  const planes = Array.from({ length: 240 }, (_, i) => {
    const fam = families[i % families.length];
    return {
      hex: 'd' + i.toString(16).padStart(5, '0'),
      callsign: `DEMO${100 + i}`, registration: `N${100 + i}DJ`,
      typeCode: fam.typeCodes[0], family: fam.id,
      lat: Math.random() * 120 - 55, lon: Math.random() * 360 - 180,
      altFt: 18000 + Math.round(Math.random() * 20000), gsKt: 380 + Math.round(Math.random() * 90),
      track: Math.random() * 360, vrateFpm: 0, onGround: false, squawk: null,
      operator: 'Demo data', origin: null, destination: null, seenAt: Date.now(), trail: [],
      description: null, emergency: null, route: null, private: false,
    };
  });

  function tick() {
    const now = Date.now();
    for (const p of planes) {
      p.trail = [...p.trail, [p.lat, p.lon, p.altFt, p.seenAt]].slice(-config.trailPoints);
      [p.lat, p.lon] = predictPosition(p, p.seenAt + config.refreshMs, Infinity);
      p.seenAt = now;
    }
    store.set({ aircraft: planes.map(p => ({ ...p })), feedStatus: { state: 'live', lastUpdated: now, message: 'Demo data' } });
  }

  return {
    start() { tick(); timer = setInterval(tick, config.refreshMs); },
    stop() { clearInterval(timer); },
  };
}

// ---------------------------------------------------------------------------
// Dead reckoning for smooth motion between polls. The globe can call this every
// frame: it projects the last report forward along its track at ground speed,
// capped so a plane that stopped reporting doesn't drift off forever.

const EARTH_RADIUS_NM = 3440.065;

/** @returns {[number, number]} predicted [lat, lon] at time `atMs` */
export function predictPosition(a, atMs = Date.now(), maxAheadMs = 60_000) {
  if (a.onGround || !a.gsKt || a.track === null || a.track === undefined) return [a.lat, a.lon];
  const dtH = Math.min(Math.max(atMs - a.seenAt, 0), maxAheadMs) / 3_600_000;
  const d = (a.gsKt * dtH) / EARTH_RADIUS_NM;  // angular distance, radians
  const brg = a.track * Math.PI / 180;
  const φ1 = a.lat * Math.PI / 180;
  const λ1 = a.lon * Math.PI / 180;
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(d) + Math.cos(φ1) * Math.sin(d) * Math.cos(brg));
  const λ2 = λ1 + Math.atan2(Math.sin(brg) * Math.sin(d) * Math.cos(φ1), Math.cos(d) - Math.sin(φ1) * Math.sin(φ2));
  return [φ2 * 180 / Math.PI, ((λ2 * 180 / Math.PI + 540) % 360) - 180];
}
