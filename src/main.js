import { config } from './shared/config.js';
import { createStore } from './shared/store.js';
import { FAMILIES } from './shared/models.js';
import { GLOBE_STYLES, MARKER_STYLES, MARKER_SIZE, DEFAULT_GLOBE_STYLE, DEFAULT_MARKER_STYLE } from './globe/styles.js';

const SETTINGS_KEY = 'business-jet-globe:settings';
const PERSISTED = ['theme', 'spinSpeed', 'visibleFamilies', 'showTrails', 'globeStyle', 'markerStyle', 'markerSize', 'showAirports'];

function loadSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    if (Array.isArray(s.visibleFamilies)) s.visibleFamilies = new Set(s.visibleFamilies);
    return s;
  } catch { return {}; }
}

function saveSettings(state) {
  const out = {};
  for (const k of PERSISTED) out[k] = state[k] instanceof Set ? [...state[k]] : state[k];
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(out)); } catch { /* private mode */ }
}

function urlOverrides() {
  const p = new URLSearchParams(location.search);
  const o = {};
  if (p.get('theme') === 'light' || p.get('theme') === 'dark') o.theme = p.get('theme');
  const spin = parseFloat(p.get('spin'));
  if (Number.isFinite(spin)) o.spinSpeed = Math.max(0, Math.min(config.spinSpeedMax, spin));
  if (p.get('kiosk') === '1') o.kiosk = true;
  if (p.get('trails') === '0') o.showTrails = false;
  if (p.get('airports') === '1') o.showAirports = true;
  if (/^[A-Z0-9-]{3,7}$/.test(p.get('airport') || '')) o.selectedAirport = p.get('airport');
  if (GLOBE_STYLES.some(g => g.id === p.get('globe'))) o.globeStyle = p.get('globe');
  if (MARKER_STYLES.some(m => m.id === p.get('markers'))) o.markerStyle = p.get('markers');
  const size = parseFloat(p.get('size'));
  if (Number.isFinite(size)) o.markerSize = clampSize(size);
  return o;
}

function clampSize(n) {
  return Math.max(MARKER_SIZE.min, Math.min(MARKER_SIZE.max, n));
}

// Drop saved values that a later release no longer supports.
function sanitize(s) {
  if (typeof s.showAirports !== 'boolean') delete s.showAirports;
  if (!GLOBE_STYLES.some(g => g.id === s.globeStyle)) delete s.globeStyle;
  if (!MARKER_STYLES.some(m => m.id === s.markerStyle)) delete s.markerStyle;
  if (s.markerSize != null) {
    if (Number.isFinite(s.markerSize)) s.markerSize = clampSize(s.markerSize);
    else delete s.markerSize;
  }
  return s;
}

const store = createStore({
  aircraft: [],
  feedStatus: { state: 'loading', lastUpdated: null },
  visibleFamilies: new Set(FAMILIES.map(f => f.id)),
  showTrails: true,
  showAirports: false,
  selectedAirport: null,
  selectedHex: null,
  theme: config.theme,
  spinSpeed: config.spinSpeed,
  filtersOpen: false,
  kiosk: false,
  globeStyle: DEFAULT_GLOBE_STYLE,
  markerStyle: DEFAULT_MARKER_STYLE,
  markerSize: MARKER_SIZE.default,
  ...sanitize(loadSettings()),
  ...urlOverrides(),
});
// Families added after a visitor saved settings should start visible.
{
  const saved = store.get().visibleFamilies;
  let known = null;
  try { known = JSON.parse(localStorage.getItem(SETTINGS_KEY + ':families') || 'null'); } catch {}
  if (Array.isArray(known)) for (const f of FAMILIES) if (!known.includes(f.id)) saved.add(f.id);
  try { localStorage.setItem(SETTINGS_KEY + ':families', JSON.stringify(FAMILIES.map(f => f.id))); } catch {}
}

const root = document.documentElement;
function applyShell(state) {
  root.dataset.theme = state.theme;
  root.dataset.kiosk = String(state.kiosk);
}
applyShell(store.get());
store.subscribe(applyShell, ['theme', 'kiosk']);
store.subscribe(saveSettings, PERSISTED);

// Live count + status in the brand bar.
const countEl = document.getElementById('live-count');
const dotEl = document.getElementById('live-dot');
store.subscribe(s => {
  const n = s.aircraft.filter(a => !a.onGround && s.visibleFamilies.has(a.family)).length;
  countEl.textContent = s.feedStatus.state === 'loading' ? '--' : n.toLocaleString();
  dotEl.dataset.state = s.feedStatus.state;
}, ['aircraft', 'feedStatus', 'visibleFamilies']);

startStarfield(document.getElementById('stars'));

// Modules load independently, so a failed CDN or a bug in one doesn't blank the whole display.
const modules = [
  ['globe', () => import('./globe/globe-view.js').then(m => m.createGlobeView(document.getElementById('globe'), store, config))],
  ['ui', () => import('./ui/ui.js').then(m => m.createUI(document.getElementById('ui'), store, config))],
  ['feed', () => import('./data/feed.js').then(m => m.createFeed(store, config).start())],
];
for (const [name, init] of modules) {
  init().catch(err => console.error(`[${name}] failed to start`, err));
}

// Always-on display: reload once a day to shed any slow leaks, and recover if the tab slept.
setTimeout(() => location.reload(), 24 * 60 * 60 * 1000);

if (location.hostname === 'localhost') window.__store = store;

function startStarfield(canvas) {
  const ctx = canvas.getContext('2d');
  let stars = [];
  const resize = () => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
    canvas.style.width = innerWidth + 'px'; canvas.style.height = innerHeight + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round((innerWidth * innerHeight) / 3500);
    stars = Array.from({ length: n }, () => ({
      x: Math.random() * innerWidth, y: Math.random() * innerHeight,
      r: Math.random() * 1.1 + 0.2, a: Math.random() * 0.6 + 0.2, t: Math.random() * Math.PI * 2,
    }));
  };
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const draw = time => {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (const s of stars) {
      const tw = reduced ? 1 : 0.65 + 0.35 * Math.sin(time / 1400 + s.t);
      ctx.globalAlpha = s.a * tw;
      ctx.fillStyle = '#dfe3ff';
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
    }
    if (!reduced) requestAnimationFrame(draw);
  };
  addEventListener('resize', () => { resize(); if (reduced) draw(0); });
  resize();
  requestAnimationFrame(draw);
}
