// Top-down aircraft silhouettes, one per business jet family (keys match `icon` in
// src/shared/models.js). Nose points up, 64×64 viewBox, a single fill colour so the same
// shapes work as WebGL textures (tinted by the material) and as CSS masks in the UI.
//
// The same shapes are written to assets/icons/<icon>.svg by src/globe/build-icons.mjs.

const C = 32; // centre line

const n = v => +v.toFixed(2);

function fuselage(p) {
  return { kind: 'fuselage', p, svg: fuselageSVG(p) };
}
function fuselageSVG({ y, len, w }) {
  const hw = w / 2, noseEnd = y + w * 1.3, taper = y + len * 0.74, tail = y + len;
  return `<path d="M${C} ${n(y)} C${n(C + hw * 0.75)} ${n(y)} ${n(C + hw)} ${n(y + w * 0.55)} ${n(C + hw)} ${n(noseEnd)}` +
    ` L${n(C + hw)} ${n(taper)} L${n(C + hw * 0.32)} ${n(tail)} L${n(C - hw * 0.32)} ${n(tail)} L${n(C - hw)} ${n(taper)}` +
    ` L${n(C - hw)} ${n(noseEnd)} C${n(C - hw)} ${n(y + w * 0.55)} ${n(C - hw * 0.75)} ${n(y)} ${C} ${n(y)}Z"/>`;
}

// A symmetric swept surface (wing or tailplane). `rake` pushes the trailing tip outward
// for raked or winglet-style tips.
function surface(p) {
  return { kind: 'surface', p, svg: surfaceSVG(p) };
}
function surfaceSVG({ y, span, root, tip, sweep, rake = 0 }) {
  const s = span / 2;
  const side = k => `M${C} ${n(y)} L${n(C + k * s)} ${n(y + sweep)} L${n(C + k * (s + rake))} ${n(y + sweep + tip)} L${C} ${n(y + root)}Z`;
  return `<path d="${side(1)} ${side(-1)}"/>`;
}

function pair(x, draw) {
  return draw(C + x) + draw(C - x);
}

function engines(p) {
  return { kind: 'engines', p, svg: enginesSVG(p) };
}
function enginesSVG({ x, y, w, h }) {
  return pair(x, cx => `<rect x="${n(cx - w / 2)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${n(w / 2)}"/>`);
}

function props(p) {
  return { kind: 'props', p, svg: propsSVG(p) };
}
function propsSVG({ x, y, span }) {
  const bar = cx => `<rect x="${n(cx - span / 2)}" y="${n(y)}" width="${n(span)}" height="1.3" rx="0.65"/>`;
  return x === 0 ? bar(C) : pair(x, bar);
}

// Parts per family, back to front. Proportions follow each type's real planform closely
// enough that the families read differently at 20 px: wing sweep and span, engine
// placement (rear fuselage or over the wing), tail size and overall length.
const SHAPES = {
  citation: [
    surface({ y: 30, span: 40, root: 9, tip: 3.5, sweep: 2 }),
    surface({ y: 47, span: 15, root: 4.5, tip: 2.5, sweep: 3 }),
    engines({ x: 4.8, y: 38, w: 3.2, h: 6.5 }),
    fuselage({ y: 13, len: 40, w: 4.6 }),
  ],
  citationmid: [
    surface({ y: 29, span: 44, root: 10, tip: 3, sweep: 7, rake: 1 }),
    surface({ y: 50, span: 17, root: 5, tip: 2.5, sweep: 5 }),
    engines({ x: 5.2, y: 40, w: 3.6, h: 7.5 }),
    fuselage({ y: 8, len: 48, w: 5 }),
  ],
  hawker: [
    surface({ y: 30, span: 42, root: 10, tip: 3, sweep: 5, rake: 1.2 }),
    surface({ y: 50, span: 16, root: 5, tip: 2.5, sweep: 4 }),
    engines({ x: 5, y: 39, w: 3.4, h: 7 }),
    fuselage({ y: 10, len: 44, w: 4.8 }),
  ],
  learjet: [
    surface({ y: 31, span: 36, root: 8, tip: 3, sweep: 4, rake: 1.6 }),
    surface({ y: 50, span: 14, root: 4.5, tip: 2.4, sweep: 6 }),
    engines({ x: 4.6, y: 40, w: 3.2, h: 6.5 }),
    fuselage({ y: 10, len: 44, w: 4.4 }),
  ],
  challenger: [
    surface({ y: 28, span: 46, root: 11, tip: 3, sweep: 9, rake: 1.6 }),
    surface({ y: 51, span: 17, root: 5, tip: 2.5, sweep: 6 }),
    engines({ x: 5.6, y: 41, w: 4, h: 8 }),
    fuselage({ y: 8, len: 48, w: 5.6 }),
  ],
  global: [
    surface({ y: 26, span: 56, root: 13, tip: 3, sweep: 12, rake: 2 }),
    surface({ y: 54, span: 20, root: 6, tip: 2.5, sweep: 7 }),
    engines({ x: 6, y: 42, w: 4.4, h: 9 }),
    fuselage({ y: 3, len: 58, w: 5.8 }),
  ],
  gulfstreammid: [
    surface({ y: 29, span: 42, root: 10, tip: 3, sweep: 8, rake: 1.4 }),
    surface({ y: 50, span: 16, root: 5, tip: 2.5, sweep: 6 }),
    engines({ x: 5.2, y: 40, w: 3.6, h: 7 }),
    fuselage({ y: 9, len: 46, w: 5 }),
  ],
  gulfstream: [
    surface({ y: 27, span: 52, root: 13, tip: 3, sweep: 11, rake: 2 }),
    surface({ y: 53, span: 19, root: 6, tip: 2.5, sweep: 7 }),
    engines({ x: 6, y: 41, w: 4.4, h: 9 }),
    fuselage({ y: 5, len: 54, w: 5.8 }),
  ],
  gulfstreamulr: [
    surface({ y: 26, span: 58, root: 14, tip: 3, sweep: 12.5, rake: 2.2 }),
    surface({ y: 55, span: 21, root: 6.5, tip: 2.5, sweep: 7 }),
    engines({ x: 6.4, y: 42, w: 4.8, h: 10 }),
    fuselage({ y: 2, len: 60, w: 6.2 }),
  ],
  falcon: [
    surface({ y: 28, span: 48, root: 12, tip: 3, sweep: 10, rake: 1.5 }),
    surface({ y: 50, span: 18, root: 5.5, tip: 2.5, sweep: 6 }),
    engines({ x: 5.6, y: 40, w: 3.8, h: 8 }),
    fuselage({ y: 7, len: 50, w: 5.4 }),
  ],
  phenom100: [
    surface({ y: 31, span: 34, root: 8, tip: 3, sweep: 3 }),
    surface({ y: 47, span: 14, root: 4, tip: 2.5, sweep: 3 }),
    engines({ x: 4.6, y: 39, w: 3, h: 6 }),
    fuselage({ y: 15, len: 36, w: 4.8 }),
  ],
  phenom300: [
    surface({ y: 30, span: 38, root: 8.5, tip: 2.8, sweep: 6, rake: 1.3 }),
    surface({ y: 48.5, span: 15, root: 4.5, tip: 2.4, sweep: 4.5 }),
    engines({ x: 4.8, y: 39, w: 3.2, h: 6.5 }),
    fuselage({ y: 12, len: 40, w: 5 }),
  ],
  praetor: [
    surface({ y: 28, span: 44, root: 10, tip: 2.8, sweep: 9, rake: 1.6 }),
    surface({ y: 51, span: 17, root: 5, tip: 2.4, sweep: 5 }),
    engines({ x: 5.2, y: 40, w: 3.6, h: 7 }),
    fuselage({ y: 9, len: 46, w: 5.2 }),
  ],
  legacy: [
    surface({ y: 28, span: 42, root: 9.5, tip: 2.8, sweep: 7.5, rake: 1.5 }),
    surface({ y: 52, span: 16, root: 5, tip: 2.5, sweep: 4 }),
    engines({ x: 5.4, y: 40, w: 3.6, h: 8 }),
    fuselage({ y: 9, len: 48, w: 4.6 }),
  ],
  pc24: [
    surface({ y: 29, span: 40, root: 9, tip: 3.5, sweep: 2 }),
    surface({ y: 48, span: 16, root: 5, tip: 2.5, sweep: 7 }),
    engines({ x: 5, y: 38, w: 3.4, h: 7 }),
    fuselage({ y: 11, len: 42, w: 5.2 }),
  ],
  hondajet: [
    surface({ y: 30, span: 37, root: 8, tip: 3, sweep: 2 }),
    surface({ y: 48, span: 14, root: 4.5, tip: 2.4, sweep: 4 }),
    engines({ x: 9, y: 27, w: 3.2, h: 7 }),
    fuselage({ y: 12, len: 40, w: 4.6 }),
  ],
  vlj: [
    surface({ y: 30, span: 36, root: 8, tip: 3, sweep: 1 }),
    surface({ y: 46, span: 13, root: 4, tip: 2.5, sweep: 3 }),
    engines({ x: 4.2, y: 38, w: 3, h: 6 }),
    fuselage({ y: 15, len: 36, w: 4.4 }),
  ],
  classic: [
    surface({ y: 28, span: 44, root: 10, tip: 3, sweep: 9 }),
    surface({ y: 50, span: 17, root: 5, tip: 2.5, sweep: 5 }),
    engines({ x: 5, y: 40, w: 3.6, h: 7.5 }),
    fuselage({ y: 8, len: 48, w: 5 }),
  ],
};
SHAPES.default = SHAPES.challenger;

/** The parts of an icon key (fuselage, surfaces, engines, props) in 64×64 icon units, for 3D models. */
export function iconParts(key) {
  return SHAPES[key] ?? SHAPES.default;
}

export const ICON_KEYS = Object.keys(SHAPES).filter(k => k !== 'default');

/** SVG markup for an icon key, filled with `fill`. Unknown keys get a generic jet. */
export function iconSVG(key, fill = '#1e2a44') {
  const parts = SHAPES[key] ?? SHAPES.default;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64" fill="${fill}">${parts.map(part => part.svg).join('')}</svg>`;
}

/** Relative size on the globe, so a Global or G650 reads bigger than a Citation Mustang. */
export const ICON_SCALE = {
  citation: 0.78, citationmid: 0.9, hawker: 0.86, learjet: 0.82, challenger: 0.95, global: 1.1,
  gulfstreammid: 0.88, gulfstream: 1.02, gulfstreamulr: 1.12, falcon: 0.98,
  phenom100: 0.72, phenom300: 0.8, praetor: 0.86, legacy: 0.92,
  pc24: 0.8, hondajet: 0.72, vlj: 0.68, classic: 0.92,
};

/** Simple markers for the "Triangles" and "Dots" marker styles. Triangles point along the track. */
export function markerSVG(kind, fill = '#1e2a44') {
  const shape = kind === 'dot'
    ? '<circle cx="32" cy="32" r="13"/>'
    : '<path d="M32 8 L48 54 L32 45 L16 54 Z"/>';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64" fill="${fill}">${shape}</svg>`;
}
