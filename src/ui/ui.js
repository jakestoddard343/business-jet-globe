// UI layer: collapsible filter bar, details panel, light/dark switch.
// Contract: createUI(root, store, config) → { destroy() }. See CONTRACT.md.
import { FAMILIES, MAKES, CATEGORIES, typeName } from '../shared/models.js';
import { ICONS } from './icons.js';
import { photoFor } from './photos.js';
import { ownerFor, flightFor, getBoard } from './lookups.js';

const EMERGENCY = { '7500': 'Hijack', '7600': 'Radio failure', '7700': 'General emergency' };
// Short chip labels; the full label from models.js is used in tooltips and the details panel.
const iconUrl = (icon) => new URL(`../../assets/icons/${icon}.svg`, import.meta.url).href;

export function createUI(root, store, config = {}) {
  const families = FAMILIES.map((f) => ({
    id: f.id,
    name: f.label,
    make: f.make,
    category: f.category,
    color: f.color,
    icon: iconUrl(f.icon || f.id),
    types: f.typeCodes || [],
  }));
  const makeName = (id) => MAKES.find((m) => m.id === id)?.label || 'Other';
  const catName = (id) => CATEGORIES.find((c) => c.id === id)?.label || '';
  const idsWhere = (fn) => families.filter(fn).map((f) => f.id);
  const famById = new Map(families.map((f) => [f.id, f]));
  const allIds = () => new Set(families.map((f) => f.id));
  const spinMax = config.spinSpeedMax ?? 3;
  const spinDefault = config.spinSpeed ?? 0.35;

  const cleanups = [];
  const on = (el, ev, fn, opts) => {
    el.addEventListener(ev, fn, opts);
    cleanups.push(() => el.removeEventListener(ev, fn, opts));
  };

  root.classList.add('eg-ui');
  root.innerHTML = template(families, spinMax);
  const $ = (sel) => root.querySelector(sel);
  const bar = $('.eg-bar');
  const fab = $('.eg-fab');
  const panel = $('.eg-details');
  const spin = $('.eg-spin input');
  const spinOut = $('.eg-spin output');
  const pauseBtn = $('[data-act="pause"]');
  const pop = $('.eg-pop');
  const displayBtn = $('[data-act="display"]');
  const photoEl = $('.eg-photo');

  // Details panel sits just under the bar, whatever height the bar wraps to.
  const ro = new ResizeObserver(() => root.style.setProperty('--bar-h', `${bar.offsetHeight}px`));
  ro.observe(bar);
  cleanups.push(() => ro.disconnect());

  // Fill in anything main.js hasn't set, so the UI also works on its own.
  const s0 = store.get();
  const init = {};
  if (!(s0.visibleFamilies instanceof Set)) init.visibleFamilies = allIds();
  if (typeof s0.showTrails !== 'boolean') init.showTrails = true;
  if (s0.followHex === undefined) init.followHex = null;
  if (typeof s0.spinSpeed !== 'number') init.spinSpeed = spinDefault;
  if (s0.theme !== 'dark' && s0.theme !== 'light') init.theme = config.theme || 'dark';
  // Filters start open on wide screens and tucked away on phones.
  init.filtersOpen = !matchMedia('(max-width: 720px)').matches;
  store.set(init);

  // Display options (globe style, marker type, marker size) are defined by the globe module.
  let display = null;
  import('../globe/styles.js')
    .then((m) => {
      pop.innerHTML = popTemplate(m);
      display = m;
      const s = store.get();
      const d = {};
      if (!m.GLOBE_STYLES.some((g) => g.id === s.globeStyle)) d.globeStyle = m.DEFAULT_GLOBE_STYLE;
      if (!m.MARKER_STYLES.some((g) => g.id === s.markerStyle)) d.markerStyle = m.DEFAULT_MARKER_STYLE;
      if (typeof s.markerSize !== 'number') d.markerSize = m.MARKER_SIZE.default;
      store.set(d);
      displayBtn.hidden = false;
      renderPop(store.get());
    })
    .catch((err) => console.warn('[ui] display options unavailable', err));

  const setPop = (open) => {
    if (open && !display) return;
    if (open) {
      const r = displayBtn.getBoundingClientRect();
      pop.style.top = `${r.bottom + 10}px`;
      pop.style.right = `${Math.max(10, innerWidth - r.right)}px`;
    }
    pop.classList.toggle('is-open', open);
    pop.inert = !open;
    displayBtn.setAttribute('aria-expanded', String(open));
  };
  on(pop, 'click', (e) => {
    const opt = e.target.closest('[data-key]');
    if (opt) store.set({ [opt.dataset.key]: opt.dataset.val });
  });
  on(pop, 'input', (e) => {
    if (e.target.name === 'markerSize') store.set({ markerSize: Number(e.target.value) });
  });
  on(document, 'pointerdown', (e) => {
    if (pop.classList.contains('is-open') && !pop.contains(e.target) && !displayBtn.contains(e.target)) setPop(false);
  });

  let lastSpin = store.get().spinSpeed || spinDefault;
  const toggleSpin = () => {
    const { spinSpeed } = store.get();
    if (spinSpeed > 0) {
      lastSpin = spinSpeed;
      store.set({ spinSpeed: 0 });
    } else store.set({ spinSpeed: lastSpin || spinDefault });
  };
  const toggleTheme = () => store.set({ theme: store.get().theme === 'dark' ? 'light' : 'dark' });

  // ---- events -------------------------------------------------------------
  // Three ways to filter, all writing the same set of model ids: size buttons across every make,
  // a check per make, and the make's cascade (make → size → model) in a popover.
  const casc = $('.eg-casc');
  let openMake = null;
  const toggleIds = (ids) => {
    const vis = new Set(store.get().visibleFamilies);
    const allOn = ids.every((id) => vis.has(id));
    ids.forEach((id) => (allOn ? vis.delete(id) : vis.add(id)));
    store.set({ visibleFamilies: vis });
  };
  const soloOr = (id, e) => {
    const vis = store.get().visibleFamilies;
    if (e.altKey || e.shiftKey) {
      // Solo this model, or bring everything back if it is already alone.
      const alone = vis.size === 1 && vis.has(id);
      store.set({ visibleFamilies: alone ? allIds() : new Set([id]) });
    } else toggleIds([id]);
  };
  const setCasc = (make) => {
    openMake = make;
    for (const b of bar.querySelectorAll('[data-open]')) b.setAttribute('aria-expanded', String(b.dataset.open === make));
    if (!make) {
      casc.classList.remove('is-open');
      casc.inert = true;
      return;
    }
    casc.innerHTML = cascTemplate(make, families, makeName(make));
    casc.style.setProperty('--c', `var(--make-${make})`);
    casc.style.setProperty('--fam', `var(--make-${make})`);
    const anchor = bar.querySelector(`.eg-make[data-make-id="${make}"]`).getBoundingClientRect();
    casc.style.top = `${anchor.bottom + 8}px`;
    casc.style.left = `${Math.max(10, Math.min(anchor.left, innerWidth - 330))}px`;
    casc.classList.add('is-open');
    casc.inert = false;
    renderCasc(store.get());
  };
  on(casc, 'click', (e) => {
    const row = e.target.closest('[data-family], [data-mc]');
    if (!row) return;
    if (row.dataset.family) soloOr(row.dataset.family, e);
    else {
      const [make, cat] = row.dataset.mc.split('|');
      toggleIds(idsWhere((f) => f.make === make && f.category === cat));
    }
  });

  on(bar, 'click', (e) => {
    const make = e.target.closest('[data-make]')?.dataset.make;
    const opener = e.target.closest('[data-open]')?.dataset.open;
    const cat = e.target.closest('[data-cat]')?.dataset.cat;
    const act = e.target.closest('[data-act]')?.dataset.act;
    const vis = new Set(store.get().visibleFamilies);
    if (opener) setCasc(openMake === opener ? null : opener);
    else if (make) toggleIds(idsWhere((f) => f.make === make));
    else if (cat === 'all') store.set({ visibleFamilies: allIds() });
    else if (cat) {
      const ids = idsWhere((f) => f.category === cat);
      // From "everything", a size button shows just that size; after that it adds or removes it.
      if (families.every((f) => vis.has(f.id)) && !(e.altKey || e.shiftKey)) store.set({ visibleFamilies: new Set(ids) });
      else if (e.altKey || e.shiftKey) store.set({ visibleFamilies: new Set(ids) });
      else toggleIds(ids);
    } else if (act === 'all') {
      store.set({ visibleFamilies: families.every((f) => vis.has(f.id)) ? new Set() : allIds() });
    } else if (act === 'trails') store.set({ showTrails: !store.get().showTrails });
    else if (act === 'airports') toggleAirports();
    else if (act === 'theme') toggleTheme();
    else if (act === 'pause') toggleSpin();
    else if (act === 'display') setPop(!pop.classList.contains('is-open'));
    else if (act === 'collapse') {
      setPop(false);
      setCasc(null);
      store.set({ filtersOpen: false });
    }
  });
  on(document, 'pointerdown', (e) => {
    if (openMake && !casc.contains(e.target) && !e.target.closest?.('[data-open]')) setCasc(null);
  });
  on(window, 'resize', () => openMake && setCasc(openMake));
  on(fab, 'click', () => store.set({ filtersOpen: true }));
  on(spin, 'input', () => {
    const v = Number(spin.value);
    if (v > 0) lastSpin = v;
    store.set({ spinSpeed: v });
  });
  on($('.eg-close'), 'click', () => store.set({ selectedHex: null, followHex: null, selectedAirport: null }));
  const toggleAirports = () => {
    const on = !store.get().showAirports;
    store.set(on ? { showAirports: true } : { showAirports: false, selectedAirport: null });
  };

  // Track aircraft: the globe flies a follow camera on `followHex`; the UI adds the cinematic layer.
  const hud = $('.eg-track');
  const startTracking = (hex) => store.set({ selectedHex: hex, followHex: hex });
  const stopTracking = () => store.set({ followHex: null });
  on(panel, 'click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'track') startTracking(store.get().selectedHex);
    else if (act === 'untrack') stopTracking();
  });
  on(hud, 'click', (e) => {
    if (e.target.closest('[data-act="untrack"]')) stopTracking();
  });

  on(window, 'keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || /^(input|textarea|select)$/i.test(e.target.tagName)) return;
    const k = e.key.toLowerCase();
    if (k === 'escape' && openMake) setCasc(null);
    else if (k === 'escape' && pop.classList.contains('is-open')) setPop(false);
    else if (k === 'escape' && store.get().followHex) stopTracking();
    else if (k === 'escape' && store.get().selectedHex) store.set({ selectedHex: null });
    else if (k === 'escape' && store.get().selectedAirport) store.set({ selectedAirport: null });
    else if (k === 'f') store.set({ filtersOpen: !store.get().filtersOpen });
    else if (k === 'l') store.set({ showTrails: !store.get().showTrails });
    else if (k === 'a') toggleAirports();
    else if (k === 't') toggleTheme();
    else if (k === ' ' && !e.target.closest?.('button, a')) {
      e.preventDefault();
      toggleSpin();
    }
  });

  // Idle fade: on an always-on screen the chrome dims until someone touches it.
  let idleTimer;
  const idleMs = config.uiIdleMs ?? 15000;
  const wake = () => {
    root.classList.remove('is-idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (root.querySelector(':hover') || root.contains(document.activeElement)) wake();
      else root.classList.add('is-idle');
    }, idleMs);
  };
  for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel']) on(window, ev, wake, { passive: true });
  wake();
  cleanups.push(() => clearTimeout(idleTimer));

  // ---- rendering ----------------------------------------------------------
  function renderBar(s) {
    const vis = s.visibleFamilies || new Set();
    const counts = new Map();
    for (const a of s.aircraft || []) if (!a.onGround) counts.set(a.family, (counts.get(a.family) || 0) + 1);
    let total = 0;
    let shown = 0;
    for (const f of families) {
      const n = counts.get(f.id) || 0;
      total += n;
      if (vis.has(f.id)) shown += n;
    }
    const sum = (ids) => ids.reduce((t, id) => t + (counts.get(id) || 0), 0);
    const state = (ids) => {
      const on = ids.filter((id) => vis.has(id)).length;
      return on === 0 ? 'off' : on === ids.length ? 'on' : 'some';
    };
    for (const el of bar.querySelectorAll('.eg-make')) {
      const ids = idsWhere((f) => f.make === el.dataset.makeId);
      const st = state(ids);
      el.dataset.state = st;
      el.querySelector('[data-make]').setAttribute('aria-pressed', st === 'off' ? 'false' : st === 'on' ? 'true' : 'mixed');
      setCount(el.querySelector('.eg-count'), sum(ids));
    }
    const everything = families.every((f) => vis.has(f.id));
    for (const el of bar.querySelectorAll('[data-cat]')) {
      if (el.dataset.cat === 'all') {
        el.setAttribute('aria-pressed', String(everything));
        continue;
      }
      const ids = idsWhere((f) => f.category === el.dataset.cat);
      const st = everything ? 'off' : state(ids);   // with everything on, no single size is "picked"
      el.dataset.state = st;
      el.setAttribute('aria-pressed', st === 'off' ? 'false' : st === 'on' ? 'true' : 'mixed');
      setCount(el.querySelector('.eg-count'), sum(ids));
    }
    renderCasc(s, counts);
    const allOn = families.every((f) => vis.has(f.id));
    $('[data-act="all"]').textContent = allOn ? 'Hide all' : 'Show all';
    $('.eg-shown').innerHTML = allOn
      ? `<b>${total.toLocaleString()}</b> in the air`
      : shown === 0 && vis.size === 0
        ? 'No aircraft match these filters'
        : `<b>${shown.toLocaleString()}</b> of ${total.toLocaleString()} shown`;
    fab.querySelector('.eg-fab-count').textContent = allOn ? '' : `${vis.size}/${families.length}`;

    $('[data-act="trails"]').setAttribute('aria-pressed', String(!!s.showTrails));
    $('[data-act="airports"]').setAttribute('aria-pressed', String(!!s.showAirports));

    const speed = Number(s.spinSpeed) || 0;
    if (document.activeElement !== spin) spin.value = String(speed);
    spin.style.setProperty('--fill', `${(Math.min(speed, spinMax) / spinMax) * 100}%`);
    spinOut.textContent = spinLabel(speed);
    pauseBtn.setAttribute('aria-pressed', String(speed === 0));
    pauseBtn.innerHTML = speed === 0 ? ICONS.play : ICONS.pause;
    pauseBtn.title = speed === 0 ? 'Resume spin (Space)' : 'Pause spin (Space)';
    root.style.setProperty('--spin-period', `${speed ? Math.min(60 / speed, 600) : 0}s`);
    root.classList.toggle('is-paused', speed === 0);

    const themeBtn = $('[data-act="theme"]');
    themeBtn.setAttribute('aria-checked', String(s.theme === 'light'));
    themeBtn.title = s.theme === 'dark' ? 'Switch to light mode (T)' : 'Switch to dark mode (T)';

    root.classList.toggle('filters-open', !!s.filtersOpen);
    bar.inert = !s.filtersOpen;
    fab.inert = !!s.filtersOpen;
  }

  function renderPop(s) {
    if (!display) return;
    for (const b of pop.querySelectorAll('[data-key]')) {
      b.setAttribute('aria-checked', String(s[b.dataset.key] === b.dataset.val));
    }
    const size = pop.querySelector('[name="markerSize"]');
    const v = Number(s.markerSize) || display.MARKER_SIZE.default;
    if (document.activeElement !== size) size.value = String(v);
    const { min, max } = display.MARKER_SIZE;
    size.style.setProperty('--fill', `${((v - min) / (max - min)) * 100}%`);
    pop.querySelector('.eg-size-out').textContent = `${v.toFixed(1)}×`;
  }

  // Photo of the selected airframe. Loaded once per selection so feed refreshes don't flicker it.
  function loadPhoto(ac) {
    const hex = ac.hex;
    photoEl.className = 'eg-photo is-loading';
    photoEl.innerHTML = '';
    photoFor(hex, ac.registration).then((ph) => {
      if (shownHex !== hex) return;
      if (!ph) {
        photoEl.className = 'eg-photo is-none';
        photoEl.innerHTML = `<span>No photo on file for this aircraft</span>`;
        return;
      }
      photoEl.innerHTML = `
        <a href="${esc(ph.link)}" target="_blank" rel="noopener" title="View on Planespotters.net">
          <img src="${esc(ph.src)}" alt="Photo of ${esc(ac.registration || ac.callsign || hex.toUpperCase())}" referrerpolicy="no-referrer">
        </a>
        <span class="eg-photo-credit">© ${esc(ph.photographer)} · Planespotters.net</span>`;
      const img = photoEl.querySelector('img');
      const done = () => { if (shownHex === hex) photoEl.className = 'eg-photo is-ready'; };
      const fail = () => { if (shownHex === hex) photoEl.className = 'eg-photo is-none'; };
      img.complete && img.naturalWidth ? done() : (img.onload = done, img.onerror = fail);
    });
  }

  // Owner, departure and arrival arrive after the panel opens; `extras` holds them for the
  // shown jet. The flight lookup repeats every two minutes so the arrival guess shows up once
  // the jet starts descending.
  let extras = {};
  let flightTimer;
  function loadExtras(ac) {
    const hex = ac.hex;
    extras = { hex, owner: 'loading', departure: 'loading', arrival: null, destinations: [] };
    const render = () => renderDetails(store.get());
    ownerFor(hex).then((o) => { if (extras.hex === hex) { extras.owner = o; render(); } });
    clearInterval(flightTimer);
    if (ac.onGround) { extras.departure = null; return; }
    const loadFlight = () => flightFor(hex, config.apiBase || '', ac.typeCode).then((f) => {
      if (extras.hex !== hex) return;
      if (f?.departure || extras.departure === 'loading') extras.departure = f?.departure ?? null;
      extras.arrival = f?.arrival ?? null;
      extras.destinations = f?.destinations ?? [];
      render();
    });
    loadFlight();
    flightTimer = setInterval(() => (extras.hex === hex && shownHex === hex ? loadFlight() : clearInterval(flightTimer)), 120_000);
  }

  let shownHex = null;
  let freshTimer;
  let lastAc = null;
  // The reticle matches the chase camera's default framing; once the user zooms, the plane
  // no longer sits inside it, so it bows out until the next lock-on.
  on(window, 'wheel', () => { if (root.classList.contains('is-tracking')) hud.classList.add('is-zoomed'); }, { passive: true });
  on(window, 'touchmove', (e) => { if (e.touches.length > 1 && root.classList.contains('is-tracking')) hud.classList.add('is-zoomed'); }, { passive: true });
  function renderTracking(s, changed) {
    const hex = s.followHex || null;
    // The globe also clears followHex when the plane leaves the feed or another plane is selected;
    // closing the card always stops tracking.
    if (hex && !s.selectedHex) return store.set({ followHex: null });
    const wasTracking = root.classList.contains('is-tracking');
    root.classList.toggle('is-tracking', !!hex);
    hud.inert = !hex;
    if (!hex) return;
    if (!wasTracking || changed?.includes('followHex')) {
      // Replay the lock-on animation for each new target.
      hud.classList.remove('is-locking', 'is-zoomed');
      void hud.offsetWidth;
      hud.classList.add('is-locking');
    }
    const ac = (s.aircraft || []).find((a) => a.hex === hex);
    hud.classList.toggle('is-lost', !ac);
    if (!ac) return;
    const fam = famById.get(ac.family);
    hud.style.setProperty('--fam', fam ? `var(${fam.color})` : 'var(--accent)');
    hud.querySelector('.eg-hud-body').innerHTML = hudHTML(ac, fam);
  }

  function setCount(c, n) {
    const txt = n.toLocaleString();
    if (c.textContent !== txt) {
      c.textContent = txt;
      bump(c);
    }
  }

  function familyCounts(s) {
    const counts = new Map();
    for (const a of s.aircraft || []) if (!a.onGround) counts.set(a.family, (counts.get(a.family) || 0) + 1);
    return counts;
  }

  function renderCasc(s, counts = familyCounts(s)) {
    if (!openMake) return;
    const vis = s.visibleFamilies || new Set();
    for (const row of casc.querySelectorAll('[data-family]')) {
      const on = vis.has(row.dataset.family);
      row.dataset.state = on ? 'on' : 'off';
      row.setAttribute('aria-checked', String(on));
      setCount(row.querySelector('.eg-count'), counts.get(row.dataset.family) || 0);
    }
    for (const row of casc.querySelectorAll('[data-mc]')) {
      const [make, cat] = row.dataset.mc.split('|');
      const ids = idsWhere((f) => f.make === make && f.category === cat);
      const on = ids.filter((id) => vis.has(id)).length;
      row.dataset.state = on === 0 ? 'off' : on === ids.length ? 'on' : 'some';
      row.setAttribute('aria-checked', on === 0 ? 'false' : on === ids.length ? 'true' : 'mixed');
      setCount(row.querySelector('.eg-count'), ids.reduce((t, id) => t + (counts.get(id) || 0), 0));
    }
  }

  // Airport board: on the ground, departures and likely arrivals from /api/airport, refreshed
  // every two minutes while the airport is selected.
  let shownAirport = null;
  let board = null;           // { code, data | null, error }
  let boardTimer;
  function loadBoard(code) {
    getBoard(code, config.apiBase || '').then((data) => {
      if (store.get().selectedAirport !== code) return;
      board = { code, data, error: data ? null : 'unavailable' };
      renderDetails(store.get());
    });
  }
  function renderAirport(s) {
    const code = s.selectedAirport;
    if (code !== shownAirport) {
      shownAirport = code;
      board = { code, data: null, error: null };
      loadBoard(code);
      clearInterval(boardTimer);
      boardTimer = setInterval(() => (store.get().selectedAirport === code ? loadBoard(code) : clearInterval(boardTimer)), 120_000);
      panel.classList.remove('is-open');
      void panel.offsetWidth;
      photoEl.className = 'eg-photo is-none';
    }
    panel.classList.add('is-airport');
    panel.classList.remove('is-lost');
    panel.style.setProperty('--fam', 'var(--accent)');
    panel.querySelector('.eg-details-body').innerHTML = airportHTML(code, board?.code === code ? board : null, s.aircraft || []);
    panel.classList.add('is-open');
    panel.inert = false;
  }
  on(panel, 'click', (e) => {
    const row = e.target.closest('[data-pick-hex]');
    if (row) store.set({ selectedHex: row.dataset.pickHex, selectedAirport: null });
  });

  function renderDetails(s) {
    const hex = s.selectedHex;
    if (!hex && s.selectedAirport) {
      shownHex = null;
      lastAc = null;
      return renderAirport(s);
    }
    shownAirport = null;
    clearInterval(boardTimer);
    panel.classList.remove('is-airport');
    if (!hex) {
      panel.classList.remove('is-open');
      panel.inert = true;
      shownHex = null;
      lastAc = null;
      return;
    }
    if (hex !== shownHex) lastAc = null;
    const ac = (s.aircraft || []).find((a) => a.hex === hex);
    if (ac) lastAc = ac;
    const shown = ac || lastAc;
    const fam = famById.get(shown?.family);
    panel.classList.toggle('is-lost', !ac);
    panel.style.setProperty('--fam', fam ? `var(${fam.color})` : 'var(--accent)');
    if (hex !== shownHex && shown) loadExtras(shown);
    panel.querySelector('.eg-details-body').innerHTML = shown
      ? detailsHTML(shown, fam, !ac, s.followHex === hex, extras.hex === hex ? extras : {})
      : `<p class="eg-empty">This aircraft is no longer reporting. It has most likely landed or left receiver coverage.</p>`;
    if (shownHex !== hex) {
      panel.classList.remove('is-open');
      void panel.offsetWidth; // replay the entrance animation for a new plane
      shownHex = hex;
      if (shown) loadPhoto(shown);
      else photoEl.className = 'eg-photo is-none';
      panel.classList.add('is-fresh');
      clearTimeout(freshTimer);
      freshTimer = setTimeout(() => panel.classList.remove('is-fresh'), 1000);
    }
    panel.classList.add('is-open');
    panel.inert = !!s.followHex; // the card steps aside while tracking
  }
  // Keep "updated 4s ago" honest between feed polls.
  const ageTimer = setInterval(() => {
    const el = panel.querySelector('[data-seen]');
    if (el) el.textContent = ago(Number(el.dataset.seen));
  }, 1000);
  cleanups.push(() => clearInterval(ageTimer), () => clearTimeout(freshTimer));

  const unsub = [
    store.subscribe(renderBar, ['aircraft', 'visibleFamilies', 'showTrails', 'showAirports', 'spinSpeed', 'theme', 'filtersOpen']),
    store.subscribe(renderDetails, ['selectedHex', 'selectedAirport', 'aircraft', 'followHex']),
    store.subscribe(renderTracking, ['followHex', 'selectedHex', 'aircraft']),
    store.subscribe(renderPop, ['globeStyle', 'markerStyle', 'markerSize']),
  ];
  renderBar(store.get());
  renderDetails(store.get());
  renderTracking(store.get());

  return {
    destroy() {
      unsub.forEach((u) => u());
      cleanups.forEach((c) => c());
      root.innerHTML = '';
      root.classList.remove('eg-ui', 'filters-open', 'is-idle', 'is-paused');
    },
  };
}

// ---- templates --------------------------------------------------------------
function template(families, spinMax) {
  const makes = MAKES.filter((m) => families.some((f) => f.make === m.id));
  const cats = CATEGORIES.filter((c) => families.some((f) => f.category === c.id));
  return `
  <div class="eg-bar" role="toolbar" aria-label="Globe filters">
    <div class="eg-bar-inner">
      <div class="eg-top">
        <div class="eg-meta">
          <span class="eg-title">Filters</span>
          <span class="eg-shown"></span>
          <button class="eg-link" type="button" data-act="all">Hide all</button>
        </div>
        <div class="eg-controls">
          <button class="eg-toggle" type="button" data-act="trails" aria-pressed="true" title="Flight lines (L)">
            ${ICONS.trail}<span>Flight lines</span><span class="eg-switch" aria-hidden="true"></span>
          </button>
          <button class="eg-toggle" type="button" data-act="airports" aria-pressed="false" title="Airports (A). Click an airport for its departures and arrivals.">
            ${ICONS.airport}<span>Airports</span><span class="eg-switch" aria-hidden="true"></span>
          </button>

          <div class="eg-spin">
            <button class="eg-icon-btn" type="button" data-act="pause" aria-pressed="false">${ICONS.pause}</button>
            <label>
              <span class="eg-spin-head"><span class="eg-orbit" aria-hidden="true">${ICONS.globe}</span>Spin<output></output></span>
              <input type="range" min="0" max="${spinMax}" step="0.05" aria-label="Globe spin speed">
            </label>
          </div>

          <button class="eg-toggle eg-display-btn" type="button" data-act="display" aria-expanded="false" aria-haspopup="true" title="Globe style and aircraft markers" hidden>
            ${ICONS.layers}<span>Display</span>
          </button>

          <button class="eg-theme" type="button" role="switch" data-act="theme" aria-checked="false" aria-label="Light mode">
            <span class="eg-theme-seg">${ICONS.moon}<span>Dark</span></span>
            <span class="eg-theme-seg">${ICONS.sun}<span>Light</span></span>
          </button>

          <button class="eg-icon-btn eg-collapse" type="button" data-act="collapse" title="Hide filters (F)" aria-label="Hide filters">${ICONS.chevronUp}</button>
        </div>
      </div>

      <div class="eg-models">
        <div class="eg-cats" role="group" aria-label="Filter by size">
          <span class="eg-grp-label eg-row-label">Size</span>
          <button class="eg-cat" type="button" data-cat="all" aria-pressed="true">All sizes</button>
          ${cats.map((c) => `
            <button class="eg-cat" type="button" data-cat="${esc(c.id)}" aria-pressed="false" title="Show only ${esc(c.label.toLowerCase())} jets, then click more sizes to add them. Shift-click to show only this size.">
              <span>${esc(c.label)}</span><span class="eg-count">0</span>
            </button>`).join('')}
        </div>
        <div class="eg-makes" role="group" aria-label="Filter by make">
          <span class="eg-grp-label eg-row-label">Make</span>
          ${makes.map((m) => `
            <div class="eg-make" data-make-id="${esc(m.id)}" style="--c: var(--make-${esc(m.id)})">
              <button class="eg-make-btn" type="button" data-make="${esc(m.id)}" aria-pressed="true" title="Show or hide every ${esc(m.label)} jet">
                <span class="eg-check" aria-hidden="true"></span><span>${esc(m.label)}</span><span class="eg-count">0</span>
              </button>
              <button class="eg-make-open" type="button" data-open="${esc(m.id)}" aria-expanded="false" aria-haspopup="true" aria-label="${esc(m.label)}: choose sizes and models">${ICONS.chevronUp}</button>
            </div>`).join('')}
        </div>
      </div>
    </div>
  </div>

  <div class="eg-casc" role="dialog" aria-label="Sizes and models" inert></div>

  <button class="eg-fab" type="button" title="Show filters (F)" aria-label="Show filters">
    ${ICONS.sliders}<span>Filters</span><span class="eg-fab-count"></span>
  </button>

  <div class="eg-pop" role="dialog" aria-label="Display options" inert></div>

  <div class="eg-track" aria-live="polite" inert>
    <div class="eg-letterbox eg-letterbox-top" aria-hidden="true"></div>
    <div class="eg-letterbox eg-letterbox-bottom" aria-hidden="true"></div>
    <div class="eg-vignette" aria-hidden="true"></div>
    <div class="eg-reticle" aria-hidden="true"><i></i><i></i><i></i><i></i><span class="eg-scan"></span></div>
    <div class="eg-hud">
      <div class="eg-hud-body"></div>
      <button class="eg-hud-stop" type="button" data-act="untrack">${ICONS.close}<span>Stop tracking</span><kbd>Esc</kbd></button>
    </div>
  </div>

  <aside class="eg-details" aria-label="Aircraft details" inert>
    <button class="eg-close eg-icon-btn" type="button" aria-label="Close details (Esc)">${ICONS.close}</button>
    <figure class="eg-photo"></figure>
    <div class="eg-details-body"></div>
  </aside>`;
}

function hudHTML(a, fam) {
  const vr = a.vrateFpm;
  const trend = vr == null || Math.abs(vr) < 200 ? 'level' : vr > 0 ? 'climb' : 'descend';
  return `
    <div class="eg-hud-id">
      <span class="eg-hud-kicker"><span class="eg-hud-rec" aria-hidden="true"></span>Tracking</span>
      <strong>${esc(a.callsign || a.registration || a.hex.toUpperCase())}</strong>
      <span class="eg-hud-sub">${esc([fam?.name, a.operator].filter(Boolean).join(' · '))}</span>
    </div>
    ${a.origin || a.destination ? `<div class="eg-hud-route">${esc(a.origin || '—')}<i aria-hidden="true"></i>${esc(a.destination || '—')}</div>` : ''}
    <dl class="eg-hud-stats">
      <div><dt>Alt</dt><dd>${a.onGround ? 'GND' : `${num(a.altFt)}<small>ft</small>`}</dd></div>
      <div><dt>Spd</dt><dd>${num(a.gsKt)}<small>kt</small></dd></div>
      <div><dt>Hdg</dt><dd>${a.track == null ? '—' : `${String(Math.round(a.track)).padStart(3, '0')}°`}</dd></div>
      <div><dt>V/S</dt><dd class="eg-vr" data-trend="${trend}">${vr == null ? '—' : `${ICONS.arrow}${num(Math.abs(vr))}`}</dd></div>
    </dl>`;
}

function popTemplate({ GLOBE_STYLES, MARKER_STYLES, MARKER_SIZE }) {
  const opt = (key, o, extra = '') => `
    <button type="button" role="radio" aria-checked="false" data-key="${key}" data-val="${esc(o.id)}" title="${esc(o.hint || o.label)}"${extra}>
      ${key === 'globeStyle' ? `<span class="eg-swatch" data-style="${esc(o.id)}" aria-hidden="true"></span>` : `<span class="eg-mark" data-mark="${esc(o.id)}" aria-hidden="true"></span>`}
      <span>${esc(o.label)}</span>
    </button>`;
  return `
    <section>
      <h3 class="eg-pop-label">Globe style</h3>
      <div class="eg-pop-grid" role="radiogroup" aria-label="Globe style">${GLOBE_STYLES.map((o) => opt('globeStyle', o)).join('')}</div>
    </section>
    <section>
      <h3 class="eg-pop-label">Aircraft markers</h3>
      <div class="eg-pop-seg" style="--n:${MARKER_STYLES.length}" role="radiogroup" aria-label="Aircraft markers">${MARKER_STYLES.map((o) => opt('markerStyle', o)).join('')}</div>
    </section>
    <section>
      <h3 class="eg-pop-label">Marker size <output class="eg-size-out"></output></h3>
      <input class="eg-range" type="range" name="markerSize" min="${MARKER_SIZE.min}" max="${MARKER_SIZE.max}" step="${MARKER_SIZE.step}" aria-label="Aircraft marker size">
    </section>`;
}

function detailsHTML(a, fam, lost, tracking, extras = {}) {
  const emerg = EMERGENCY[a.squawk];
  const vr = a.vrateFpm;
  const trend = vr == null || Math.abs(vr) < 200 ? 'level' : vr > 0 ? 'climb' : 'descend';
  const title = a.callsign || a.registration || a.hex.toUpperCase();
  const sub = [a.operator, a.callsign && a.registration].filter(Boolean).map(esc).join(' · ');
  // From: the published route when adsb.lol knows one, else the airport where this leg began.
  // To: the published route, else the top guess from the flight path, with its chance.
  const routeFrom = a.route?.airports?.[0];
  const routeTo = a.route?.airports?.[a.route.airports.length - 1];
  const dep = extras.departure && extras.departure !== 'loading' ? extras.departure : null;
  const from = routeFrom
    ? { code: a.origin, place: routeFrom.city || routeFrom.name, title: routeFrom.name }
    : dep ? { code: dep.iata || dep.code, place: dep.city || dep.name, title: `${dep.name}${dep.departedAt ? `, departed ${clock(dep.departedAt)}` : ''}` }
    : { code: extras.departure === 'loading' ? '…' : '—', place: extras.departure === 'loading' ? 'Finding' : 'Unknown' };
  const arr = extras.arrival;
  const to = routeTo
    ? { code: a.destination, place: routeTo.city || routeTo.name, title: routeTo.name }
    : arr ? { code: arr.iata || arr.code, place: `${arr.p}% · ${arr.city || arr.name}`, title: `${arr.name}: best guess from the flight path, ${Math.round(arr.distanceKm / 1.852)} nm ahead` }
    : { code: '—', place: 'Not broadcast' };
  const apt = (label, p, cls = '') => `
    <span class="eg-apt ${cls}" title="${esc(p.title || '')}"><small>${label}</small>${esc(p.code || '—')}<span class="eg-apt-place">${esc(p.place || '')}</span></span>`;
  const route = a.onGround ? '' : `
    <div class="eg-route">
      ${apt('From', from)}
      <span class="eg-route-line" aria-hidden="true"><i></i><span class="eg-route-plane">${ICONS.plane}</span></span>
      ${apt(routeTo || !arr ? 'To' : 'Likely to', to, 'eg-apt-to')}
    </div>`;
  // Ranked guesses from the flight path, shown only when no published route names the arrival.
  const guesses = !routeTo && !a.onGround && extras.destinations?.length ? `
    <div class="eg-guess">
      <p class="eg-guess-head">Possible destinations <span>· from the flight path</span></p>
      <ol>${extras.destinations.map((d) => `
        <li title="${esc(d.name)}${d.nearby ? ` (this airport ${d.pAirport}%, plus ${d.nearby} nearby)` : ''}">
          <b>${esc(d.iata || d.code)}</b>
          <span class="eg-guess-place">${esc(d.city || d.name)}${d.nearby ? ` <small>+${d.nearby} nearby</small>` : ''}</span>
          <span class="eg-guess-dist">${Math.round(d.distanceKm / 1.852).toLocaleString()} nm</span>
          <span class="eg-guess-bar" style="--p:${Math.min(100, d.p)}%"><i></i></span>
          <span class="eg-guess-p">${d.p}%</span>
        </li>`).join('')}
      </ol>
    </div>` : '';
  const ow = extras.owner;
  const owner = a.private ? 'Withheld at the owner\'s request'
    : ow === 'loading' ? '…'
    : ow ? [ow.o, [ow.c, ow.s].filter(Boolean).join(', '), ow.f ? 'Fractional' : ''].filter(Boolean).join(' · ')
    : /^a[0-9a-d]/.test(a.hex) ? 'Not on file' : 'Not on file (non-US registration)';
  return `
    <header class="eg-d-head">
      <div class="eg-d-badge" aria-hidden="true">
        <span class="eg-glyph" style="--icon: url('${esc(fam?.icon || '')}'); --rot: ${a.track ?? 0}deg"></span>
      </div>
      <div class="eg-d-titles">
        <p class="eg-d-kicker">${esc([typeName(a.typeCode) || fam?.name, fam && catOf(fam.category)].filter(Boolean).join(' · ') || 'Business jet')}</p>
        <h2 class="eg-d-title">${esc(title)}</h2>
        ${sub ? `<p class="eg-d-sub">${sub}</p>` : ''}
      </div>
    </header>
    ${lost ? `<p class="eg-alert eg-alert-muted">Signal lost. Showing the last known position.</p>` : ''}
    ${emerg ? `<p class="eg-alert" role="alert">Squawk ${esc(a.squawk)} · ${emerg}</p>` : ''}
    ${route}
    ${guesses}
    <button class="eg-track-btn" type="button" data-act="${tracking ? 'untrack' : 'track'}" aria-pressed="${tracking}"${lost ? ' disabled' : ''}>
      <span class="eg-track-ic" aria-hidden="true">${ICONS.target}</span>
      <span>${tracking ? 'Stop tracking' : 'Track aircraft'}</span>
    </button>
    <div class="eg-hero">
      <div class="eg-gauge">
        <span class="eg-gauge-label">Altitude</span>
        <span class="eg-gauge-value">${a.onGround ? 'Ground' : `${num(a.altFt)}<small> ft</small>`}</span>
        <span class="eg-meter" style="--v:${clamp((a.altFt || 0) / 45000)}"></span>
      </div>
      <div class="eg-gauge">
        <span class="eg-gauge-label">Ground speed</span>
        <span class="eg-gauge-value">${num(a.gsKt)}<small> kt</small></span>
        <span class="eg-meter" style="--v:${clamp((a.gsKt || 0) / 520)}"></span>
      </div>
    </div>
    <dl class="eg-stats">
      <div><dt>Heading</dt><dd><span class="eg-compass" style="--rot:${a.track ?? 0}deg" aria-hidden="true"></span>${a.track == null ? '—' : `${Math.round(a.track)}°`}</dd></div>
      <div><dt>Vertical</dt><dd class="eg-vr" data-trend="${trend}">${vr == null ? '—' : `${ICONS.arrow}${num(Math.abs(vr))}<small> fpm</small>`}</dd></div>
      <div><dt>Registration</dt><dd class="eg-mono">${esc(a.registration || '—')}</dd></div>
      <div><dt>Type</dt><dd class="eg-mono">${esc(a.typeCode || '—')}</dd></div>
      <div><dt>Squawk</dt><dd class="eg-mono">${esc(a.squawk || '—')}</dd></div>
      <div><dt>ICAO hex</dt><dd class="eg-mono">${esc(a.hex.toUpperCase())}</dd></div>
      <div class="eg-wide"><dt>Registered owner</dt><dd>${esc(owner)}</dd></div>
      <div class="eg-wide"><dt>Position</dt><dd class="eg-mono">${coord(a.lat, 'N', 'S')}&ensp;${coord(a.lon, 'E', 'W')}</dd></div>
    </dl>
    <footer class="eg-d-foot">
      <span>Updated <span data-seen="${a.seenAt || ''}">${ago(a.seenAt)}</span></span>
      <a href="https://globe.adsb.lol/?icao=${encodeURIComponent(a.hex)}" target="_blank" rel="noopener">Open in adsb.lol ${ICONS.external}</a>
    </footer>`;
}

/** The airport board in the details panel. */
function airportHTML(code, board, aircraft) {
  const d = board?.data;
  const apt = d?.airport;
  const live = new Set(aircraft.map((a) => a.hex));
  const jetName = (j) => j.flight || j.reg || j.hex.toUpperCase();
  const kind = (j) => esc(typeName(j.type) || j.type || '');
  const row = (j, right, extra = '') => `
    <li><button type="button" class="eg-brd-row" data-pick-hex="${esc(j.hex)}"${live.has(j.hex) ? '' : ' disabled title="Not on the map right now"'}>
      <span class="eg-brd-id"><b>${esc(jetName(j))}${j.reg && j.flight && j.reg !== j.flight ? ` <small>${esc(j.reg)}</small>` : ''}</b><small>${[kind(j), extra].filter(Boolean).join(' · ')}</small></span>
      <span class="eg-brd-right">${right}</span>
    </button></li>`;
  const section = (title, list, empty, render) => `
    <section class="eg-brd">
      <p class="eg-guess-head">${title} <span>· ${list.length}</span></p>
      ${list.length ? `<ol>${list.map(render).join('')}</ol>` : `<p class="eg-brd-empty">${empty}</p>`}
    </section>`;
  const head = `
    <header class="eg-d-head">
      <div class="eg-d-badge" aria-hidden="true"><span class="eg-apt-glyph">${ICONS.airport}</span></div>
      <div class="eg-d-titles">
        <p class="eg-d-kicker">Airport${apt?.city ? ` · ${esc(apt.city)}` : ''}${apt?.country ? `, ${esc(apt.country)}` : ''}</p>
        <h2 class="eg-d-title">${esc(apt?.iata || code)}</h2>
        <p class="eg-d-sub">${esc(apt?.name || code)}${apt?.iata ? ` · ${esc(code)}` : ''}</p>
      </div>
    </header>`;
  if (!d) {
    return `${head}<p class="eg-brd-empty eg-brd-loading">${board?.error ? 'Couldn\'t load this airport\'s traffic. Trying again shortly.' : 'Checking the business jets around this airport…'}</p>`;
  }
  const arrivals = section('Likely arrivals', d.arrivals, 'No business jets look to be heading here right now.', (j) => row(j,
    `<span class="eg-guess-bar" style="--p:${Math.min(100, j.p)}%"><i></i></span><b class="eg-guess-p" title="${j.pArea}% for this area">${j.p}%</b>`,
    [j.from ? `from ${esc(j.from)}` : '', j.etaMin != null ? `~${eta(j.etaMin)}` : ''].filter(Boolean).join(' · ')));
  const departures = section('Departures', d.departures, 'No business jets in the air left from here on their current flight.', (j) => row(j,
    `<span class="eg-brd-time">${clock(j.departedAt)}</span>`,
    `${Math.round(j.distanceKm / 1.852).toLocaleString()} nm out${j.altFt ? ` · ${j.altFt >= 18000 ? `FL${Math.round(j.altFt / 100)}` : `${num(j.altFt)} ft`}` : ''}`));
  const ground = section('On the ground', d.onGround, 'None reporting on the ground.', (j) => row(j, ''));
  return `${head}
    ${arrivals}
    ${departures}
    ${ground}
    <p class="eg-brd-note">Arrival chances are estimates from each jet's flight path, range and past airports; the area figure on hover includes airports within 60 km. Checked ${d.checked} of ${d.candidates} nearby jets.</p>
    <footer class="eg-d-foot"><span>Updated ${clock(d.now)}</span></footer>`;
}
const eta = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`);

// ---- helpers ----------------------------------------------------------------
// globe.gl autoRotateSpeed 2.0 is one revolution per 30 s at 60 fps, so a revolution takes 60/speed s.
function spinLabel(speed) {
  if (!speed) return 'Paused';
  const sec = 60 / speed;
  return sec >= 100 ? `${(sec / 60).toFixed(sec >= 600 ? 0 : 1)} min/rev` : `${Math.round(sec)} s/rev`;
}
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const num = (v) => (v == null || Number.isNaN(v) ? '—' : Math.round(v).toLocaleString());
const coord = (v, pos, neg) => (v == null ? '—' : `${Math.abs(v).toFixed(3)}°${v >= 0 ? pos : neg}`);
function ago(t) {
  if (!t) return '—';
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  return s < 3 ? 'just now' : s < 60 ? `${s}s ago` : `${Math.round(s / 60)}m ago`;
}
const clamp = (v) => Math.max(0.02, Math.min(1, v));
function bump(el) {
  el.classList.remove('bump');
  void el.offsetWidth;
  el.classList.add('bump');
}
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const makeOf = (id) => MAKES.find((m) => m.id === id)?.label || '';
const catOf = (id) => CATEGORIES.find((c) => c.id === id)?.label || '';

/** The make's cascade: each size it builds, then that size's models. */
function cascTemplate(make, families, makeLabel) {
  const mine = families.filter((f) => f.make === make);
  const cats = CATEGORIES.filter((c) => mine.some((f) => f.category === c.id));
  return `
    <p class="eg-casc-title">${esc(makeLabel)}</p>
    ${cats.map((c) => `
      <div class="eg-casc-cat">
        <button class="eg-row eg-row-cat" type="button" role="checkbox" aria-checked="true" data-mc="${esc(make)}|${esc(c.id)}">
          <span class="eg-check" aria-hidden="true"></span><span class="eg-row-name">${esc(c.label)}</span><span class="eg-count">0</span>
        </button>
        ${mine.filter((f) => f.category === c.id).map((f) => `
          <button class="eg-row eg-row-model" type="button" role="checkbox" aria-checked="true" data-family="${esc(f.id)}"
            title="${esc(f.name)} (${esc(f.types.join(', '))}). Shift-click to show only this model.">
            <span class="eg-check" aria-hidden="true"></span>
            <span class="eg-glyph" aria-hidden="true" style="--icon: url('${esc(f.icon)}')"></span>
            <span class="eg-row-name">${esc(f.name)}</span><span class="eg-count">0</span>
          </button>`).join('')}
      </div>`).join('')}`;
}
