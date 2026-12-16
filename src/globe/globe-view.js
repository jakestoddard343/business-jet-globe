// The live globe: a choice of planet looks (brand dots, brand solid, satellite, night lights),
// a glowing atmosphere, one marker per business jet rotated to its track, fading flight
// lines, and a constant slow spin.
//
// globe.gl draws the planet. Planes and flight lines are our own three.js objects, batched so
// the whole fleet costs a handful of draw calls: one instanced mesh per family for the icons,
// one line batch for the trails. Between feed updates each plane is dead-reckoned from its
// ground speed and track, and corrections from a new fix are eased in, so the fleet glides.
import Globe from 'globe.gl';
import * as THREE from 'three';
import { getThemeColors } from '../shared/store.js';
import { FAMILIES, familyById } from '../shared/models.js';
import { iconSVG, markerSVG, ICON_SCALE } from './icons.js';
import { buildLandMesh } from './land-mesh.js';
import { buildModel } from './models.js';
import { GLOBE_STYLES, MARKER_STYLES, MARKER_SIZE, DEFAULT_GLOBE_STYLE, DEFAULT_MARKER_STYLE } from './styles.js';

const ICON_PX = 22;              // on-screen icon size for a scale-1 family
const HIT_PX = 14;               // click / hover radius around an icon
const TEX_PX = 128;              // icon texture resolution
const MAX_EXTRAPOLATE_S = 60;    // stop dead-reckoning a plane after this long without a fix
const CORRECTION_TAU_S = 0.8;    // how quickly a new fix pulls the drawn position onto it
const DEG = Math.PI / 180;
const NM_PER_DEG = 60;
const MODEL_K = 1.2;             // 3D models read a little smaller than flat icons at the same size
const CHASE_SIZE = 0.03;         // followed plane's length in world units (globe radius is 100)
const CHASE_IN_MS = 2800;        // swoop from orbit into the chase camera
const CHASE_OUT_MS = 2200;       // and back out

const FALLBACK = {
  dark: { 'globe-ocean': '#08112a', 'globe-land': '#3a5a9e', 'globe-atmosphere': '#4d86ff', accent: '#5aa9ff', 'brand-bright': '#4d86ff', 'deep-blue': '#0b1324', 'trail-start': 'rgba(42,91,215,0)', 'trail-end': 'rgba(90,169,255,0.9)', 'trail-lilac': '#ffe08a' },
  light: { 'globe-ocean': '#f4f7fb', 'globe-land': '#2a4a8a', 'globe-atmosphere': '#9ab8e6', accent: '#1f6fe0', 'brand-bright': '#4d86ff', 'deep-blue': '#0b1324', 'trail-start': 'rgba(42,91,215,0)', 'trail-end': 'rgba(31,111,224,0.9)', 'trail-lilac': '#c27a00' },
};

const lerp = (a, b, k) => a + (b - a) * k;
const easeInOut = t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** True altitude as a fraction of Earth radius, just above the drawn land layer (0.002). */
function trueAltitude(altFt) {
  return 0.0025 + Math.max(altFt ?? 0, 1000) * 0.3048 / 6_371_000;
}

/** Globe altitude (fraction of Earth radius) for a barometric altitude in feet. Exaggerated
 *  so cruise traffic visibly floats above the land dots without leaving the planet. */
export function altitudeFor(altFt) {
  return 0.006 + Math.min(Math.max(altFt ?? 0, 0), 45_000) / 45_000 * 0.022;
}

export function createGlobeView(container, store, config) {
  injectStyles();

  const globe = Globe({ animateIn: true, rendererConfig: { antialias: true, alpha: true, powerPreference: 'high-performance' } })(container)
    .backgroundColor('rgba(0,0,0,0)')
    .showGraticules(false)
    .hexPolygonResolution(3)
    .hexPolygonMargin(0.42)
    .hexPolygonUseDots(true)
    .hexPolygonAltitude(0.003)
    .hexPolygonsTransitionDuration(0);

  const renderer = globe.renderer();
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  const camera = globe.camera();
  const scene = globe.scene();
  const R = globe.getGlobeRadius();
  if (location.hostname === 'localhost') window.__globe = globe;

  // Start over North America, where most of the world's business jets fly.
  const home = () => globe.pointOfView({ lat: 32, lng: -88, altitude: innerWidth < innerHeight ? 3.2 : 2.35 });
  home();

  // An always-on page can lose its WebGL context (GPU reset, sleep, memory pressure), which
  // leaves a blank canvas. Ask the browser to restore it; if it doesn't, reload the page.
  let lostTimer;
  const onContextLost = ev => {
    ev.preventDefault();
    console.warn('[globe] WebGL context lost');
    clearTimeout(lostTimer);
    lostTimer = setTimeout(() => location.reload(), 5000);
  };
  const onContextRestored = () => {
    console.warn('[globe] WebGL context restored');
    clearTimeout(lostTimer);
    applyTheme();
  };
  renderer.domElement.addEventListener('webglcontextlost', onContextLost);
  renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);


  // ---------- theme ----------

  let colors = { ...FALLBACK.dark };
  let dark = true;
  let paintGen = 0;              // drops icon paints that finish after a newer theme change

  function familyColor(id) {
    return colors.family?.(id) || colors['brand-bright'];
  }

  function shapeSVG(familyId, fill) {
    const kind = markerStyle();
    return kind === 'icon' ? iconSVG(familyById(familyId)?.icon ?? familyId, fill) : markerSVG(kind, fill);
  }

  async function paintIcon(material, familyId) {
    const gen = paintGen;
    const fill = css(familyColor(familyId)).hex;
    const img = await loadImage(shapeSVG(familyId, fill));
    if (gen !== paintGen) return;

    const cv = document.createElement('canvas');
    cv.width = cv.height = TEX_PX;
    const ctx = cv.getContext('2d');
    const pad = TEX_PX * 0.14, size = TEX_PX - pad * 2;
    // A thin deep-blue keyline keeps each silhouette crisp against land dots and neighbours.
    const line = await loadImage(shapeSVG(familyId, css(colors['deep-blue']).hex));
    if (gen !== paintGen) return;
    if (dark) {
      // In the dark, a faint halo in the business-unit colour makes each plane a point of light.
      ctx.shadowColor = fill;
      ctx.shadowBlur = TEX_PX * 0.09;
      ctx.globalAlpha = 0.45;
      ctx.drawImage(img, pad, pad, size, size);
      ctx.shadowColor = 'transparent';
    }
    const o = TEX_PX * 0.016;
    ctx.globalAlpha = 0.85;
    for (let k = 0; k < 8; k++) {
      ctx.drawImage(line, pad + o * Math.cos(k * Math.PI / 4), pad + o * Math.sin(k * Math.PI / 4), size, size);
    }
    ctx.globalAlpha = 1;
    ctx.drawImage(img, pad, pad, size, size);
    material.map?.dispose();
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    material.map = tex;
    material.opacity = 1;
    material.needsUpdate = true;
  }

  function applyTheme() {
    dark = store.get().theme !== 'light';
    colors = { ...FALLBACK[dark ? 'dark' : 'light'] };
    for (const [k, v] of Object.entries(getThemeColors())) if (v) colors[k] = v;

    applyGlobeStyle();

    ringMat.color.set(css(colors.accent).hex);
    airportColors();
    trailMat.blending = headMat.blending = dark ? THREE.AdditiveBlending : THREE.NormalBlending;
    trailMat.needsUpdate = headMat.needsUpdate = true;
    paintGen++;
    for (const [id, layer] of layers) paintIcon(layer.iconMat, id);
    // A touch of self-light keeps the navy readable against the dark globe.
    liveryMat.emissive.set(dark ? '#262d52' : '#000000');
    trailsDirty = true;
  }

  // ---------- globe styles ----------

  const asset = path => new URL(`../../${path}`, import.meta.url).href;
  const cache = new Map();
  function load(key, fn) {
    if (!cache.has(key)) cache.set(key, fn().catch(err => { cache.delete(key); throw err; }));
    return cache.get(key);
  }
  const loadGeo = file => load(file, () => fetch(new URL(`./${file}`, import.meta.url)).then(r => r.json()).then(g => g.features));
  const loadTex = path => load(path, () => new THREE.TextureLoader().loadAsync(asset(path)).then(t => {
    t.colorSpace = path.endsWith('topology.png') ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  }));

  const globeStyle = () => GLOBE_STYLES.some(g => g.id === store.get().globeStyle) ? store.get().globeStyle : DEFAULT_GLOBE_STYLE;
  const markerStyle = () => MARKER_STYLES.some(m => m.id === store.get().markerStyle) ? store.get().markerStyle : DEFAULT_MARKER_STYLE;
  const markerSize = () => {
    const v = +store.get().markerSize;
    return Number.isFinite(v) && v > 0 ? Math.min(Math.max(v, MARKER_SIZE.min), MARKER_SIZE.max) : MARKER_SIZE.default;
  };

  // "Brand solid" land: one fill mesh and one border batch, built on first use.
  const solid = new THREE.Group();
  const solidFill = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  const solidLines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false }));
  solidFill.renderOrder = solidLines.renderOrder = 0;
  // See-through styles draw the land twice: once before the translucent globe (so the far
  // side shows through, dimmed) and once after it, depth-tested, so the near side stays bright.
  const backFill = new THREE.Mesh(solidFill.geometry, solidFill.material.clone());
  const backLines = new THREE.LineSegments(solidLines.geometry, solidLines.material.clone());
  backFill.renderOrder = backLines.renderOrder = -2;
  // A latitude/longitude grid for the wireframe and glass styles, every 15°.
  const grid = new THREE.LineSegments(graticule(15), new THREE.LineBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false }));
  const backGrid = new THREE.LineSegments(grid.geometry, grid.material.clone());
  backGrid.renderOrder = -2;
  solid.add(solidFill, solidLines, backFill, backLines, grid, backGrid);
  solid.visible = false;
  scene.add(solid);

  function graticule(step) {
    const pts = [];
    const push = (lat, lng) => { const c = globe.getCoords(lat, lng, 0.0015); pts.push(c.x, c.y, c.z); };
    for (let lat = -75; lat <= 75; lat += step) {
      for (let lng = -180; lng < 180; lng += 3) { push(lat, lng); push(lat, lng + 3); }
    }
    for (let lng = -180; lng < 180; lng += step) {
      for (let lat = -84; lat < 84; lat += 3) { push(lat, lng); push(lat + 3, lng); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }

  let styleGen = 0;
  function applyGlobeStyle() {
    const style = globeStyle();
    const gen = ++styleGen;
    const mat = globe.globeMaterial();
    const ocean = new THREE.Color(css(colors['globe-ocean']).hex);
    const current = () => gen === styleGen;

    // Brand looks: a flat ocean in the theme colour, land drawn on top.
    const brandSurface = () => {
      mat.map = null; mat.bumpMap = null; mat.emissiveMap = null; mat.emissiveIntensity = 1;
      mat.color = ocean;
      mat.emissive = ocean.clone().multiplyScalar(dark ? 0.55 : 0.28);
      mat.specular = new THREE.Color(css(colors['brand-bright']).hex).multiplyScalar(dark ? 0.35 : 0.08);
      mat.shininess = dark ? 18 : 6;
      mat.needsUpdate = true;
      globe.atmosphereColor(css(colors['globe-atmosphere']).hex).atmosphereAltitude(dark ? 0.22 : 0.16);
    };
    // Imagery looks: NASA textures with terrain relief from the topology map.
    const imagery = (dayPath, night) => {
      brandSurface(); // never a black sphere while the textures download
      Promise.all([loadTex(dayPath), loadTex('assets/textures/earth-topology.png')]).then(([tex, relief]) => {
        if (!current()) return;
        mat.map = night ? null : tex;
        mat.emissiveMap = night ? tex : null;
        mat.bumpMap = relief;
        mat.bumpScale = night ? 4 : 12;
        mat.color = new THREE.Color(night ? '#141a3a' : '#ffffff');
        mat.emissive = new THREE.Color(night ? '#ffffff' : '#000000');
        mat.emissiveIntensity = night ? 1.5 : 1;
        mat.specular = new THREE.Color(night ? '#222244' : '#33415c');
        mat.shininess = night ? 10 : 14;
        mat.needsUpdate = true;
      }).catch(err => {
        console.warn('[globe] imagery unavailable, showing dots', err);
        if (!current()) return;
        const dots = rgba(css(colors['globe-land']), dark ? 0.9 : 0.8);
        globe.hexPolygonColor(() => dots);
        loadGeo('land.geo.json').then(f => { if (current()) globe.hexPolygonsData(f); }).catch(() => {});
      });
      globe.atmosphereColor(night ? css(colors['globe-atmosphere']).hex : '#7fb3ff').atmosphereAltitude(0.18);
    };

    if (style === 'satellite' || style === 'night') {
      imagery(style === 'night' ? 'assets/textures/earth-night.jpg' : 'assets/textures/earth-blue-marble.jpg', style === 'night');
    } else {
      brandSurface();
    }
    // Wireframe and glass: a translucent planet that still writes depth, so the near-side land
    // drawn after it hides what's behind, while the far side glows through dimly.
    const seeThrough = SEE_THROUGH[style];
    mat.transparent = !!seeThrough;
    mat.opacity = seeThrough ? seeThrough.globe[dark ? 0 : 1] : 1;
    mat.depthWrite = true;
    if (seeThrough) {
      mat.color = ocean.clone().multiplyScalar(dark ? 0.6 : 1);
      mat.emissive = ocean.clone().multiplyScalar(dark ? 0.4 : 0.2);
      mat.shininess = 40;
    }
    mat.needsUpdate = true;
    if (style === 'dots') {
      const dots = rgba(css(colors['globe-land']), dark ? 0.9 : 0.8);
      globe.hexPolygonColor(() => dots);
      loadGeo('land.geo.json').then(f => { if (current()) { globe.hexPolygonsData(f); hexSync = 0; } })
        .catch(err => console.warn('[globe] land unavailable', err));
    } else {
      globe.hexPolygonsData([]);
    }
    applyDetail();
  }

  // ---------- close-up detail ----------

  // Up close, brand dots give way to crisp solid land with borders, and the imagery styles
  // stream map tiles that stay sharp down to city level. Far out, the designed looks return.
  const NEAR_IN = 0.6, NEAR_OUT = 0.75;   // camera altitude in Earth radii, with hysteresis
  let near = false;
  let hexVisible = true, hexSync = 0;
  const TILES = {
    satellite: {
      url: (x, y, l) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${l}/${y}/${x}`,
      max: 18, credit: 'Imagery © Esri, Maxar, Earthstar Geographics',
    },
    night: {
      url: (x, y, l) => `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/${l}/${y}/${x}.png`,
      max: 8, credit: 'Night lights: NASA Black Marble',
    },
  };
  // Tiles only switch on once a sample tile has loaded, so a blocked tile server can never
  // leave a hole where the planet should be.
  const probeTiles = style => load(`tiles:${style}`, () => new Promise((ok, fail) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => ok(true);
    img.onerror = () => fail(new Error(`${style} tiles unavailable`));
    img.src = TILES[style].url(1, 1, 2);
  }));
  const credit = document.createElement('div');
  credit.className = 'eg-credit';
  credit.hidden = true;
  document.body.appendChild(credit);
  // A copy of the base globe just under the tiles fills any tile that hasn't arrived yet.
  const underlay = new THREE.Mesh(new THREE.SphereGeometry(R * 0.999, 120, 60), globe.globeMaterial());
  underlay.rotation.y = -Math.PI / 2;
  underlay.visible = false;
  scene.add(underlay);
  let tilesOn = null;
  function setTiles(style) {
    if (style === tilesOn) return;
    tilesOn = style;
    const t = style && TILES[style];
    underlay.material = globe.globeMaterial();
    underlay.visible = !!t;
    globe.globeTileEngineMaxLevel(t?.max ?? 17).globeTileEngineUrl(t ? t.url : null);
    credit.textContent = t?.credit ?? '';
    credit.hidden = !t;
  }

  function setHexVisible(v) {
    hexVisible = v;
    scene.traverse(o => { if (o.__globeObjType === 'hexPolygon') o.visible = v; });
  }

  // Opacities as [dark, light].
  const SEE_THROUGH = {
    wireframe: { globe: [0.72, 0.62], fill: null, lines: [0.95, 0.85], back: [0.55, 0.45], grid: [0.3, 0.35] },
    glass: { globe: [0.3, 0.28], fill: [0.8, 0.75], lines: [0.35, 0.55], back: [0.55, 0.5], grid: [0.12, 0.18] },
  };

  let detailGen = 0;
  function applyDetail() {
    const style = globeStyle();
    const gen = ++detailGen;
    const land = css(colors['globe-land']);
    const dotsNear = style === 'dots' && near;
    setHexVisible(!dotsNear);
    const see = SEE_THROUGH[style];
    if (style === 'vector' || dotsNear || see) {
      const pick = pair => pair[dark ? 0 : 1];
      solidFill.material.color.set(land.hex);
      solidFill.material.opacity = see ? pick(see.fill ?? [0, 0]) : style === 'vector' ? (dark ? 0.8 : 0.9) : (dark ? 0.62 : 0.7);
      solidFill.visible = !see || !!see.fill;
      const lineColor = style === 'wireframe' ? (dark ? css(colors.accent).hex : css(colors['globe-land']).hex)
        : style === 'vector' || style === 'glass' ? '#ffffff' : css(colors.accent).hex;
      solidLines.material.color.set(lineColor);
      solidLines.material.opacity = see ? pick(see.lines) : style === 'vector' ? (dark ? 0.22 : 0.75) : (dark ? 0.35 : 0.5);
      const glow = dark && style === 'wireframe' ? THREE.AdditiveBlending : THREE.NormalBlending;
      solidLines.material.blending = backLines.material.blending = glow;
      solidLines.material.needsUpdate = backLines.material.needsUpdate = true;
      // Back copies and the grid only exist in the see-through styles.
      backFill.visible = !!see?.fill;
      backLines.visible = grid.visible = backGrid.visible = !!see;
      solidLines.renderOrder = solidFill.renderOrder = see ? 1 : 0;
      if (see) {
        backFill.material.color.set(land.hex);
        backFill.material.opacity = pick(see.back);
        backLines.material.color.set(lineColor);
        backLines.material.opacity = pick(see.back) * (see.fill ? 0.5 : 1);
        const gridColor = dark ? css(colors['brand-bright']).hex : css(colors['globe-atmosphere']).hex;
        grid.material.color.set(gridColor);
        backGrid.material.color.set(gridColor);
        grid.material.opacity = pick(see.grid);
        backGrid.material.opacity = pick(see.grid) * 0.6;
        grid.material.blending = backGrid.material.blending = glow;
        grid.material.needsUpdate = backGrid.material.needsUpdate = true;
        grid.renderOrder = 1;
      }
      load('solid-mesh', () => loadGeo('countries-50m.geo.json').then(f => {
        const { fillGeom, lineGeom } = buildLandMesh(f, (lat, lng) => globe.getCoords(lat, lng, 0.002));
        solidFill.geometry = backFill.geometry = fillGeom;
        solidLines.geometry = backLines.geometry = lineGeom;
      })).then(() => { if (gen === detailGen) solid.visible = true; }).catch(err => {
        console.warn('[globe] countries unavailable', err);
        if (gen === detailGen) setHexVisible(true);
      });
    } else {
      solid.visible = false;
    }
    if (near && TILES[style]) {
      probeTiles(style).then(() => { if (gen === detailGen) setTiles(style); })
        .catch(err => { console.warn('[globe]', err.message); if (gen === detailGen) setTiles(null); });
    } else {
      setTiles(null);
    }
  }

  function updateNear() {
    const alt = camera.position.length() / R - 1;
    const next = near ? alt < NEAR_OUT : alt < NEAR_IN;
    if (next !== near) { near = next; applyDetail(); }
    // globe.gl rebuilds the dots when their data arrives; keep them hidden while up close.
    if (!hexVisible && hexSync++ % 30 === 0) setHexVisible(false);
  }


  // ---------- planes: one instanced mesh per family ----------

  const fleet = new THREE.Group();
  fleet.name = 'jet-fleet';
  scene.add(fleet);

  const planeGeom = new THREE.PlaneGeometry(1, 1);
  const layers = new Map();      // family id -> { mesh: InstancedMesh, cap }

  const modelGeoms = new Map();  // icon key (+ detail) -> 3D model geometry, built on first use
  function modelGeom(familyId, detailed = false) {
    const key = familyById(familyId)?.icon ?? familyId;
    const id = detailed ? `${key}:hd` : key;
    if (!modelGeoms.has(id)) modelGeoms.set(id, buildModel(key, detailed));
    return modelGeoms.get(id);
  }
  // Every model wears the same plain livery, painted into its vertex colours.
  const liveryMat = new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0x8890a8, shininess: 70 });
  const modelMaterial = () => liveryMat;
  // The followed plane fills the screen under the UI's cinematic overlay, so give it more
  // self-light and a stronger highlight than the fleet.
  const chaseMat = new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0xb0b8d0, shininess: 90, emissive: 0x3a4262 });
  const modelMode = () => markerStyle() === 'model';
  function dressLayer(familyId, layer) {
    const m = modelMode();
    layer.mesh.geometry = m ? modelGeom(familyId) : planeGeom;
    layer.mesh.material = m ? layer.modelMat : layer.iconMat;
  }

  function layerFor(familyId, need) {
    let layer = layers.get(familyId);
    if (layer && layer.cap >= need) return layer;
    const cap = Math.max(64, 2 ** Math.ceil(Math.log2(need || 1)));
    const iconMat = layer?.iconMat
      ?? new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0, toneMapped: false });
    const modelMat = layer?.modelMat ?? modelMaterial(familyId);
    if (layer) { fleet.remove(layer.mesh); layer.mesh.dispose(); }
    const mesh = new THREE.InstancedMesh(planeGeom, iconMat, cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;  // instances move every frame; bounds would always be stale
    mesh.renderOrder = 3;
    mesh.count = 0;
    fleet.add(mesh);
    const fresh = !layer;
    layer = { mesh, cap, iconMat, modelMat };
    layers.set(familyId, layer);
    dressLayer(familyId, layer);
    if (fresh) paintIcon(iconMat, familyId);
    return layer;
  }

  /** hex -> entry. */
  const entries = new Map();
  let visible = [];
  let selected = null;
  let hovered = null;

  function syncAircraft(list) {
    const now = performance.now();
    const wall = Date.now();
    const seen = new Set();
    for (const a of list) {
      if (a.onGround || !Number.isFinite(a.lat) || !Number.isFinite(a.lon)) continue;
      seen.add(a.hex);
      const fix = fixOf(a, now, wall);
      let e = entries.get(a.hex);
      if (!e) {
        e = { hex: a.hex, a, fix, err: { lat: 0, lon: 0, trk: 0 }, errAt: now, drawn: null, pos: new THREE.Vector3(), scale: 1 };
        entries.set(a.hex, e);
      } else if (e.drawn) {
        // Ease from where the plane is drawn now onto the new fix, unless it jumped far.
        const p = predict(fix, now);
        const err = { lat: e.drawn.lat - p.lat, lon: wrap180(e.drawn.lon - p.lon), trk: wrap180(e.drawn.trk - p.trk) };
        e.err = Math.abs(err.lat) > 1 || Math.abs(err.lon) > 1 ? { lat: 0, lon: 0, trk: 0 } : err;
        e.errAt = now;
      }
      e.a = a;
      e.fix = fix;
    }
    for (const hex of entries.keys()) if (!seen.has(hex)) entries.delete(hex);
    refreshVisible();
  }

  function fixOf(a, now, wall) {
    // Anchor the fix in performance.now() time, backdated by the age of the position report.
    const ageMs = a.seenAt ? Math.max(0, wall - a.seenAt) : 0;
    const fam = familyById(a.family);
    const fin = (v, d = 0) => (Number.isFinite(v) ? v : d);
    return { lat: a.lat, lon: a.lon, trk: fin(a.track), gs: Math.min(Math.max(fin(a.gsKt), 0), 1200), alt: fin(a.altFt), t: now - ageMs, family: a.family, iconScale: ICON_SCALE[fam?.icon] ?? 1 };
  }

  function predict(f, now) {
    const dt = Math.min(Math.max((now - f.t) / 1000, 0), MAX_EXTRAPOLATE_S);
    const d = (f.gs * dt / 3600) / NM_PER_DEG;
    const lat = f.lat + d * Math.cos(f.trk * DEG);
    const lon = f.lon + d * Math.sin(f.trk * DEG) / Math.max(Math.cos(f.lat * DEG), 0.05);
    return { lat: Math.max(-89.9, Math.min(89.9, lat)), lon: wrap180(lon), trk: f.trk };
  }

  function refreshVisible() {
    const s = store.get();
    visible = [];
    const byFamily = new Map();
    for (const e of entries.values()) {
      if (!s.visibleFamilies.has(e.fix.family)) continue;
      visible.push(e);
      byFamily.set(e.fix.family, (byFamily.get(e.fix.family) ?? 0) + 1);
    }
    for (const f of FAMILIES) layerFor(f.id, byFamily.get(f.id) ?? 0);
    selected = s.selectedHex ? entries.get(s.selectedHex) ?? null : null;
    if (hovered && !visible.includes(hovered)) setHovered(null);
    trailsDirty = true;
  }

  const dummy = new THREE.Object3D();
  dummy.rotation.order = 'YXZ';

  function place(e, now, unit) {
    const f = e.fix;
    const p = predict(f, now);
    const k = Math.exp(-(now - e.errAt) / 1000 / CORRECTION_TAU_S);
    const lat = p.lat + e.err.lat * k;
    const lon = wrap180(p.lon + e.err.lon * k);
    const trk = p.trk + e.err.trk * k;
    e.drawn = { lat, lon, trk };

    // A followed plane comes down from its exaggerated display altitude to its true one.
    const chased = chase?.e === e ? chase.k : 0;
    const alt = chased ? lerp(altitudeFor(f.alt), trueAltitude(f.alt), chased) : altitudeFor(f.alt);
    const c = globe.getCoords(lat, lon, alt);
    e.pos.set(c.x, c.y, c.z);
    dummy.position.copy(e.pos);
    // Local +z is the surface normal and +y points north; turn about the normal to the track.
    dummy.rotation.set(-lat * DEG, lon * DEG, 0);
    dummy.rotateZ(-trk * DEG);
    const boost = e === selected ? 1.55 : e === hovered ? 1.3 : 1;
    let scale = ICON_PX * unit * sizeK * (iconMode ? f.iconScale : 1) * boost;
    if (modelOn) scale *= MODEL_K;
    if (chased) scale = lerp(scale, CHASE_SIZE * f.iconScale, chased);
    dummy.scale.setScalar(scale);
    // 3D models sit on their belly, so lift them clear of the land below.
    if (modelOn || chased) dummy.translateZ(scale * 0.12);
    dummy.updateMatrix();
  }

  // ---------- selection ring ----------

  const ringMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.72, 48), ringMat);
  ring.renderOrder = 2;
  ring.visible = false;
  fleet.add(ring);

  let flyTimer;
  function flyTo(e) {
    if (chase) return;
    const f = e.drawn ?? e.fix;
    if (!Number.isFinite(f?.lat) || !Number.isFinite(f?.lon)) return;
    controls.autoRotate = false;
    globe.pointOfView({ lat: f.lat, lng: f.lon, altitude: Math.min(globe.pointOfView().altitude, 1.5) }, 1400);
    clearTimeout(flyTimer);
    flyTimer = setTimeout(updateSpin, 1500);
  }

  // ---------- flight lines: one line batch for every trail ----------

  // History segments only change when the feed updates. The short "head" segment from the
  // last reported point to the gliding plane is a separate small batch rewritten each frame.
  const trailGeom = new THREE.BufferGeometry();
  const trailMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false });
  const trailLines = new THREE.LineSegments(trailGeom, trailMat);
  trailLines.frustumCulled = false;
  trailLines.renderOrder = 1;
  const headGeom = new THREE.BufferGeometry();
  const headMat = trailMat.clone();
  const headLines = new THREE.LineSegments(headGeom, headMat);
  headLines.frustumCulled = false;
  headLines.renderOrder = 1;
  fleet.add(trailLines, headLines);

  let trailsDirty = true;
  let heads = [];                // entries with a head segment, in head-buffer order

  function buildTrails() {
    trailsDirty = false;
    const show = store.get().showTrails;
    trailLines.visible = headLines.visible = show;
    if (!show) return;

    // Real trails are short at globe scale (25 min at 480 kt is about 3°), so keep even the
    // oldest point faintly visible instead of fading to nothing.
    const end = rgbaParts(colors['trail-end']);
    const start0 = rgbaParts(colors['trail-start']);
    const start = { ...start0, a: Math.max(start0.a, end.a * 0.3) };
    const lilac = rgbaParts(colors['trail-lilac']);
    const lilacStart = { ...lilac, a: 0 };

    let nSeg = 0;
    heads = [];
    for (const e of visible) {
      const n = e.a.trail?.length ?? 0;
      if (n >= 1) { heads.push(e); nSeg += n - 1; }
    }
    const pos = new Float32Array(nSeg * 6);
    const col = new Float32Array(nSeg * 8);
    const hPos = new Float32Array(heads.length * 6);
    const hCol = new Float32Array(heads.length * 8);
    let i = 0;
    heads.forEach((e, h) => {
      const t = e.a.trail;
      const [c0, c1] = e === selected ? [lilacStart, lilac] : [start, end];
      let prev = globe.getCoords(t[0][0], t[0][1], altitudeFor(t[0][2] ?? e.fix.alt));
      for (let j = 1; j < t.length; j++) {
        const cur = globe.getCoords(t[j][0], t[j][1], altitudeFor(t[j][2] ?? e.fix.alt));
        pos.set([prev.x, prev.y, prev.z, cur.x, cur.y, cur.z], i * 6);
        mix(col, i * 8, c0, c1, (j - 1) / t.length);
        mix(col, i * 8 + 4, c0, c1, j / t.length);
        prev = cur;
        i++;
      }
      e.tail = prev;             // last reported point, where the head segment starts
      hPos.set([prev.x, prev.y, prev.z], h * 6);
      mix(hCol, h * 8, c0, c1, (t.length - 1) / t.length);
      mix(hCol, h * 8 + 4, c0, c1, 1);
    });
    trailGeom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    trailGeom.setAttribute('color', new THREE.BufferAttribute(col, 4));
    const hp = new THREE.BufferAttribute(hPos, 3);
    hp.setUsage(THREE.DynamicDrawUsage);
    headGeom.setAttribute('position', hp);
    headGeom.setAttribute('color', new THREE.BufferAttribute(hCol, 4));
  }

  function updateHeads() {
    const attr = headGeom.getAttribute('position');
    if (!attr || !trailLines.visible) return;
    const arr = attr.array;
    for (let h = 0; h < heads.length; h++) {
      const p = heads[h].pos;
      arr[h * 6 + 3] = p.x; arr[h * 6 + 4] = p.y; arr[h * 6 + 5] = p.z;
    }
    attr.needsUpdate = true;
  }

  // ---------- picking and tooltip ----------

  const tip = document.createElement('div');
  tip.className = 'eg-tip';
  tip.hidden = true;
  document.body.appendChild(tip);

  const proj = new THREE.Vector3();
  function pick(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect();
    const cam = camera.position;
    const minDot = R * R;        // points with pos·cam below this sit on the far side
    const hit = HIT_PX * Math.max(sizeK, 0.8);
    let best = null, bestD = hit * hit;
    for (const e of visible) {
      if (e.pos.dot(cam) < minDot) continue;
      proj.copy(e.pos).project(camera);
      if (proj.z > 1 || proj.z < -1) continue;
      const dx = (proj.x + 1) / 2 * rect.width + rect.left - clientX;
      const dy = (1 - proj.y) / 2 * rect.height + rect.top - clientY;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = e; }
    }
    return best;
  }

  function setHovered(e, x, y) {
    hovered = e;
    const apt = !e && x != null ? pickAirport(x, y) : null;
    renderer.domElement.style.cursor = e || apt ? 'pointer' : '';
    if (!e && !apt) { tip.hidden = true; return; }
    tip.innerHTML = e ? tooltip(e.a) : airportTooltip(apt);
    tip.hidden = false;
    tip.style.transform = `translate(${x + 14}px, ${y + 14}px)`;
  }

  let pointer = null, pickQueued = false, down = null;
  const onMove = ev => {
    pointer = { x: ev.clientX, y: ev.clientY };
    if (chase && down && Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 6) store.set({ followHex: null });
    if (pickQueued || ev.pointerType === 'touch') return;
    pickQueued = true;
    requestAnimationFrame(() => { pickQueued = false; if (pointer) setHovered(pick(pointer.x, pointer.y), pointer.x, pointer.y); });
  };
  const onLeave = () => { pointer = null; setHovered(null); };
  const onDown = ev => { down = { x: ev.clientX, y: ev.clientY }; };
  const onUp = ev => {
    if (!down || Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 5) { down = null; return; }
    down = null;
    const hit = pick(ev.clientX, ev.clientY);
    const apt = hit ? null : pickAirport(ev.clientX, ev.clientY);
    if (hit) store.set({ selectedHex: hit.hex, selectedAirport: null });
    else if (apt) store.set({ selectedAirport: apt.code, selectedHex: null, followHex: null });
    else if (store.get().selectedHex || store.get().selectedAirport) store.set({ selectedHex: null, selectedAirport: null });
  };
  const canvas = renderer.domElement;
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointerup', onUp);

  // ---------- airports ----------

  // Optional layer (`showAirports`): busy business-jet airports and other large airports as
  // small diamonds; clicking one sets `selectedAirport`, and the UI shows its board.
  const AIRPORT_HIT_PX = 9;
  const airportTex = (() => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 32;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(16, 3); ctx.lineTo(29, 16); ctx.lineTo(16, 29); ctx.lineTo(3, 16); ctx.closePath();
    ctx.stroke(); ctx.fill();
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  })();
  const airportMat = tier => new THREE.PointsMaterial({
    map: airportTex, size: tier === 2 ? 7 : tier === 1 ? 5 : 15, sizeAttenuation: false,
    transparent: true, depthWrite: false, alphaTest: 0.05, toneMapped: false,
  });
  const airportLayers = [2, 1].map(tier => {
    const pts = new THREE.Points(new THREE.BufferGeometry(), airportMat(tier));
    pts.renderOrder = 2;
    pts.visible = false;
    pts.frustumCulled = false;
    fleet.add(pts);
    return { tier, pts };
  });
  const airportSel = new THREE.Points(new THREE.BufferGeometry(), airportMat(0));
  airportSel.renderOrder = 4;
  airportSel.visible = false;
  airportSel.frustumCulled = false;
  fleet.add(airportSel);

  let airportList = [];          // [{ code, iata, name, city, lat, lon, tier, pos }]
  let airportsLoading = null;
  function loadAirports() {
    airportsLoading ??= fetch(asset('data/airports-map.json')).then(r => r.json()).then(rows => {
      airportList = rows.map(([code, iata, name, city, lat, lon, tier]) => {
        const c = globe.getCoords(lat, lon, 0.0035);
        return { code, iata, name, city, lat, lon, tier, pos: new THREE.Vector3(c.x, c.y, c.z) };
      });
      for (const { tier, pts } of airportLayers) {
        const arr = airportList.filter(a => a.tier === tier).flatMap(a => [a.pos.x, a.pos.y, a.pos.z]);
        pts.geometry.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      }
      syncAirports();
    }).catch(err => { airportsLoading = null; console.warn('[globe] airports', err); });
    return airportsLoading;
  }
  function airportColors() {
    // Light grey-white diamonds read apart from both the blue land dots and the make colours.
    airportLayers[0].pts.material.color.set(css(colors.text || '#eef2f7').hex);
    airportLayers[1].pts.material.color.set(css(colors['text-muted'] || colors.accent).hex);
    airportSel.material.color.set(css(colors.accent).hex);
  }
  function syncAirports() {
    const s = store.get();
    const on = !!s.showAirports;
    if (on && !airportList.length) loadAirports();
    for (const { pts } of airportLayers) pts.visible = on && airportList.length > 0;
    const sel = s.selectedAirport ? airportList.find(a => a.code === s.selectedAirport) : null;
    airportSel.visible = !!sel;
    if (sel) airportSel.geometry.setAttribute('position', new THREE.Float32BufferAttribute([sel.pos.x, sel.pos.y, sel.pos.z], 3));
    if (s.selectedAirport && !sel && !airportList.length) loadAirports();
  }
  function pickAirport(clientX, clientY) {
    if (!store.get().showAirports || !airportList.length) return null;
    const rect = renderer.domElement.getBoundingClientRect();
    const cam = camera.position;
    const minDot = R * R;
    let best = null, bestD = AIRPORT_HIT_PX * AIRPORT_HIT_PX;
    for (const a of airportList) {
      if (a.pos.dot(cam) < minDot) continue;
      proj.copy(a.pos).project(camera);
      if (proj.z > 1 || proj.z < -1) continue;
      const dx = (proj.x + 1) / 2 * rect.width + rect.left - clientX;
      const dy = (1 - proj.y) / 2 * rect.height + rect.top - clientY;
      const d = dx * dx + dy * dy - (a.tier === 2 ? 8 : 0);   // busy airports win close calls
      if (d < bestD) { bestD = d; best = a; }
    }
    return best;
  }
  function flyToAirport(code) {
    const a = airportList.find(x => x.code === code);
    if (!a || chase) return;
    controls.autoRotate = false;
    globe.pointOfView({ lat: a.lat, lng: a.lon, altitude: Math.min(globe.pointOfView().altitude, 1.2) }, 1400);
    clearTimeout(flyTimer);
    flyTimer = setTimeout(updateSpin, 1500);
  }

  // ---------- spin ----------

  const controls = globe.controls();
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  let dragging = false;
  let resumeTimer;

  function updateSpin() {
    const s = store.get();
    const speed = Number(s.spinSpeed);   // a NaN speed would turn the camera position into NaN
    controls.autoRotateSpeed = Number.isFinite(speed) ? speed : 0;
    controls.autoRotate = controls.autoRotateSpeed > 0 && (!dragging || s.kiosk);
  }
  controls.addEventListener('start', () => {
    dragging = true;
    clearTimeout(resumeTimer);
    updateSpin();
  });
  controls.addEventListener('end', () => {
    clearTimeout(resumeTimer);
    resumeTimer = setTimeout(() => { dragging = false; updateSpin(); }, config.resumeSpinAfterMs ?? 6000);
  });

  // ---------- follow camera ("Track aircraft") ----------

  // Setting `followHex` swoops the camera down behind that plane and chases it: the plane comes
  // down to its true altitude as a 3D model, the camera rides just behind and above it, and the
  // map streams in detail underneath. Clearing it eases back out to the spinning orbit.
  const chaseMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
  chaseMesh.matrixAutoUpdate = false;
  chaseMesh.renderOrder = 3;
  chaseMesh.visible = false;
  fleet.add(chaseMesh);
  let chase = null;              // { e, phase: 'in' | 'on' | 'out', t0, from, k, H, T, zoom }
  const Y_UP = new THREE.Vector3(0, 1, 0);
  const cN = new THREE.Vector3(), cH = new THREE.Vector3(), cPos = new THREE.Vector3(), cT = new THREE.Vector3(), cUp = new THREE.Vector3();
  const cQ = new THREE.Quaternion(), cQ0 = new THREE.Quaternion();

  function dressChase(e) {
    chaseMesh.geometry = modelGeom(e.fix.family, true);
    chaseMesh.material = chaseMat;
  }

  function takeCamera() {
    if (Object.hasOwn(controls, 'update')) return;
    controls.update = () => false;  // globe.gl calls this every frame; we drive the camera now
    controls.enabled = false;
    camera.near = 0.004;
    camera.updateProjectionMatrix();
  }
  function releaseCamera() {
    if (!Object.hasOwn(controls, 'update')) return;
    delete controls.update;
    controls.enabled = true;
    camera.up.copy(Y_UP);
    controls.target.set(0, 0, 0);
    camera.lookAt(0, 0, 0);
    camera.near = 0.05;
    camera.updateProjectionMatrix();
    updateSpin();
  }

  function setFollow(hex) {
    const e = hex ? entries.get(hex) : null;
    if (hex && (!e || !visible.includes(e))) { queueMicrotask(() => store.set({ followHex: null })); return; }
    const now = performance.now();
    if (e) {
      if (chase?.e === e && chase.phase !== 'out') return;
      takeCamera();
      chase = { e, phase: 'in', t0: now, from: pose(), k: chase?.k ?? 0, H: null, T: new THREE.Vector3(), zoom: chase?.zoom ?? 1 };
      dressChase(e);
    } else if (chase && chase.phase !== 'out') {
      chase.phase = 'out';
      chase.t0 = now;
      chase.from = pose();
    }
  }
  const pose = () => ({ pos: camera.position.clone(), target: chase?.T?.clone() ?? new THREE.Vector3(), up: camera.up.clone() });

  // Where the chase camera wants to be for the followed plane right now.
  function chaseTarget(dt, now) {
    const e = chase.e, d = e.drawn;
    cN.copy(e.pos).normalize();
    const step = 0.02, cosLat = Math.max(Math.cos(d.lat * DEG), 0.05);
    const a = globe.getCoords(d.lat + Math.cos(d.trk * DEG) * step, d.lon + Math.sin(d.trk * DEG) * step / cosLat, 0);
    const b = globe.getCoords(d.lat, d.lon, 0);
    cH.set(a.x - b.x, a.y - b.y, a.z - b.z);
    cH.addScaledVector(cN, -cH.dot(cN)).normalize();
    if (!chase.H) chase.H = cH.clone();
    else chase.H.lerp(cH, 1 - Math.exp(-dt / 0.6)).addScaledVector(cN, -chase.H.dot(cN)).normalize();
    const size = CHASE_SIZE * e.fix.iconScale * chase.zoom;
    const bob = Math.sin(now / 1700) * 0.06 + Math.sin(now / 2900) * 0.04;
    cPos.copy(e.pos).addScaledVector(chase.H, -size * 3.4).addScaledVector(cN, size * (1.05 + bob));
    cT.copy(e.pos).addScaledVector(chase.H, size * 2.2).addScaledVector(cN, size * 0.25);
    cUp.copy(cN);
  }

  // Blend between two camera poses along the globe: direction slerps, height blends in log
  // space, so the move reads as a dive from orbit rather than a straight line through space.
  function blendPose(from, toPos, toTarget, toUp, k) {
    cQ.setFromUnitVectors(from.pos.clone().normalize(), toPos.clone().normalize());
    cQ0.identity().slerp(cQ, k);
    const h0 = Math.max(from.pos.length() - R, 1e-4), h1 = Math.max(toPos.length() - R, 1e-4);
    const h = Math.exp(lerp(Math.log(h0), Math.log(h1), k));
    camera.position.copy(from.pos).normalize().applyQuaternion(cQ0).multiplyScalar(R + h);
    // Near the end, lock exactly onto the chase position so the handoff is seamless.
    if (k > 0.98) camera.position.lerp(toPos, (k - 0.98) / 0.02);
    chase.T.copy(from.target).lerp(toTarget, k);
    camera.up.copy(from.up).lerp(toUp, k).normalize();
    camera.lookAt(chase.T);
  }

  let lastChase = 0;
  function updateChase(now) {
    const dt = Math.min((now - (lastChase || now)) / 1000, 0.1);
    lastChase = now;
    if (!chase.e.drawn) return;
    if (chase.phase === 'out') {
      const t = Math.min((now - chase.t0) / CHASE_OUT_MS, 1);
      const k = easeInOut(t);
      chase.k = Math.min(chase.k, 1 - k);
      cN.copy(chase.e.pos).normalize();
      blendPose(chase.from, cN.clone().multiplyScalar(R * 2.1), new THREE.Vector3(), Y_UP, k);
      controls.dispatchEvent({ type: 'change' });
      if (t >= 1) { chase = null; chaseMesh.visible = false; releaseCamera(); trailsDirty = true; }
      return;
    }
    chaseTarget(dt, now);
    if (chase.phase === 'in') {
      const t = Math.min((now - chase.t0) / CHASE_IN_MS, 1);
      const k = easeInOut(t);
      chase.k = Math.max(chase.k, k);
      blendPose(chase.from, cPos, cT, cUp, k);
      if (t >= 1) chase.phase = 'on';
    } else {
      camera.position.copy(cPos);
      chase.T.copy(cT);
      camera.up.copy(cUp);
      camera.lookAt(cT);
    }
    controls.dispatchEvent({ type: 'change' }); // lets globe.gl refresh tiles and level of detail
  }

  // Scroll while following moves the chase camera closer or further back.
  const onWheel = ev => {
    if (!chase || chase.phase === 'out') return;
    ev.preventDefault();
    chase.zoom = Math.min(Math.max(chase.zoom * Math.exp(ev.deltaY * 0.0015), 0.5), 8);
  };
  renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

  // ---------- frame loop ----------

  const counts = new Map();
  let sizeK = 1, iconMode = true, modelOn = false;
  let raf = 0;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    // A broken camera (NaN or flung out of range) makes the whole globe vanish; put it back.
    const cp = camera.position;
    if (!Number.isFinite(cp.x + cp.y + cp.z) || cp.length() < R || cp.length() > R * 150) {
      console.warn('[globe] camera out of range, resetting view');
      if (chase) { chase = null; chaseMesh.visible = false; releaseCamera(); queueMicrotask(() => store.set({ followHex: null })); }
      if (controls.target) controls.target.set(0, 0, 0);
      cp.set(0, 0, R * 3.35);
      home();
      return;
    }
    // World units per screen pixel at the globe's front surface, for constant-size icons.
    const dist = camera.position.length() - R;
    const px = (dist * 2 * Math.tan((camera.fov * DEG) / 2)) / Math.max(container.clientHeight, 1);
    const unit = px * Math.min(Math.max((2.35 * R / dist) ** 0.35, 0.8), 1.6);

    sizeK = markerSize();
    iconMode = markerStyle() === 'icon' || markerStyle() === 'model';
    modelOn = markerStyle() === 'model';
    counts.clear();
    for (const e of visible) {
      place(e, now, unit);
      if (chase?.e === e) { chaseMesh.matrix.copy(dummy.matrix); continue; }
      const layer = layers.get(e.fix.family);
      if (!layer) continue;
      const i = counts.get(layer) ?? 0;
      layer.mesh.setMatrixAt(i, dummy.matrix);
      counts.set(layer, i + 1);
    }
    for (const layer of layers.values()) {
      layer.mesh.count = counts.get(layer) ?? 0;
      layer.mesh.instanceMatrix.needsUpdate = true;
    }

    chaseMesh.visible = !!chase;
    if (chase) updateChase(now);
    updateNear();

    ring.visible = !!selected?.drawn && !chase;
    if (ring.visible) {
      const pulse = (now % 1600) / 1600;
      ring.position.copy(selected.pos);
      ring.rotation.set(-selected.drawn.lat * DEG, selected.drawn.lon * DEG, 0, 'YXZ');
      ring.scale.setScalar(ICON_PX * unit * sizeK * (1.6 + pulse * 1.8));
      ringMat.opacity = 0.9 * (1 - pulse);
    }

    if (trailsDirty) buildTrails();
    // While chasing, flight lines would run from the plane's true altitude up to the display
    // altitude of its history, so hide them until the camera is back in orbit.
    if (chase) trailLines.visible = headLines.visible = false;
    updateHeads();
  }
  raf = requestAnimationFrame(frame);

  // ---------- store wiring ----------

  function onState(s, changed) {
    const has = k => !changed || changed.includes(k);
    if (has('theme')) applyTheme();
    else if (has('globeStyle')) applyGlobeStyle();
    if (changed && has('markerStyle')) {
      paintGen++;
      for (const [id, layer] of layers) { paintIcon(layer.iconMat, id); dressLayer(id, layer); }
    }
    if (has('aircraft')) syncAircraft(s.aircraft);
    else if (has('visibleFamilies') || has('selectedHex')) refreshVisible();
    if (has('showTrails')) trailsDirty = true;
    if (has('spinSpeed') || has('kiosk')) updateSpin();
    if (changed?.includes('selectedHex') && selected) flyTo(selected);
    // Follow first, so switching straight from one tracked plane to another isn't undone below.
    if (has('followHex')) setFollow(s.followHex ?? null);
    if (has('showAirports') || has('selectedAirport')) syncAirports();
    if (changed?.includes('selectedAirport') && s.selectedAirport) {
      if (airportList.length) flyToAirport(s.selectedAirport);
      else loadAirports()?.then(() => flyToAirport(store.get().selectedAirport));
    }
    if (chase && chase.phase !== 'out' && !visible.includes(chase.e)) queueMicrotask(() => store.set({ followHex: null }));
    else if (changed?.includes('selectedHex') && chase && chase.phase !== 'out' && s.selectedHex !== chase.e.hex) queueMicrotask(() => store.set({ followHex: null }));
  }
  onState(store.get());
  const unsub = store.subscribe(onState, ['aircraft', 'visibleFamilies', 'showTrails', 'theme', 'spinSpeed', 'selectedHex', 'kiosk', 'globeStyle', 'markerStyle', 'followHex', 'showAirports', 'selectedAirport']);

  // Theme tokens resolve only once data-theme has flipped, so re-read after the attribute changes.
  const themeObserver = new MutationObserver(() => requestAnimationFrame(applyTheme));
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  const resize = () => globe.width(container.clientWidth || innerWidth).height(container.clientHeight || innerHeight);
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  return {
    globe,
    destroy() {
      cancelAnimationFrame(raf);
      clearTimeout(resumeTimer);
      clearTimeout(flyTimer);
      clearTimeout(lostTimer);
      releaseCamera();
      renderer.domElement.removeEventListener('wheel', onWheel);
      credit.remove();
      scene.remove(underlay);
      underlay.geometry.dispose();
      for (const g of modelGeoms.values()) g.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      unsub();
      ro.disconnect();
      themeObserver.disconnect();
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointerup', onUp);
      tip.remove();
      for (const { mesh, iconMat } of layers.values()) { iconMat.map?.dispose(); iconMat.dispose(); mesh.dispose(); }
      liveryMat.dispose();
      chaseMat.dispose();
      solidFill.geometry.dispose(); solidFill.material.dispose(); solidLines.geometry.dispose(); solidLines.material.dispose();
      planeGeom.dispose(); ring.geometry.dispose(); ringMat.dispose();
      trailGeom.dispose(); headGeom.dispose(); trailMat.dispose(); headMat.dispose();
      globe._destructor?.();
    },
  };
}

// ---------- helpers ----------

function airportTooltip(a) {
  return `<div class="eg-tip__cs">${esc(a.iata || a.code)}</div>` +
    `<div class="eg-tip__meta">${esc(a.name)}${a.city ? ' · ' + esc(a.city) : ''}</div>`;
}

function tooltip(a) {
  const fam = familyById(a.family);
  const alt = a.altFt == null ? '' : a.altFt >= 18_000 ? `FL${Math.round(a.altFt / 100)}` : `${a.altFt.toLocaleString()} ft`;
  return `<div class="eg-tip__cs">${esc(a.callsign || a.registration || a.hex.toUpperCase())}</div>` +
    `<div class="eg-tip__meta">${esc(fam?.label ?? a.typeCode)}${alt ? ' · ' + alt : ''}</div>`;
}

function injectStyles() {
  if (document.querySelector('link[data-globe-css]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('./globe.css', import.meta.url).href;
  link.dataset.globeCss = '';
  document.head.appendChild(link);
}

function loadImage(svg) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const wrap180 = x => ((((x + 180) % 360) + 360) % 360) - 180;

// Normalise any CSS colour to {hex, r, g, b, a} (0-255, alpha 0-1) using the browser's parser.
const cssCtx = document.createElement('canvas').getContext('2d');
const cssCache = new Map();
function css(value) {
  let out = cssCache.get(value);
  if (out) return out;
  cssCtx.fillStyle = '#000';
  cssCtx.fillStyle = value;
  const s = cssCtx.fillStyle;
  const [r, g, b, a = 1] = s[0] === '#'
    ? [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16))
    : s.match(/[\d.]+/g).map(Number);
  out = { r, g, b, a, hex: '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('') };
  cssCache.set(value, out);
  return out;
}
const rgba = (c, a) => `rgba(${c.r},${c.g},${c.b},${a})`;

/** A CSS colour as linear-space RGB plus alpha, ready for vertex colours. */
function rgbaParts(value) {
  const c = css(value);
  const lin = new THREE.Color(c.hex);
  return { r: lin.r, g: lin.g, b: lin.b, a: c.a };
}

function mix(out, at, c0, c1, t) {
  // Ease the fade so the line brightens toward the plane.
  const k = Math.sqrt(t);
  out[at] = c0.r + (c1.r - c0.r) * k;
  out[at + 1] = c0.g + (c1.g - c0.g) * k;
  out[at + 2] = c0.b + (c1.b - c0.b) * k;
  out[at + 3] = c0.a + (c1.a - c0.a) * k;
}
