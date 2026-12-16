// 3D aircraft, one per model family, built from the same parts as the 2D icons (icons.js) so
// the planform matches: nose along +y, wings along x, +z up. One unit is the 64-unit icon box,
// so a model and its icon are the same size on the globe.
//
// Models are painted in a plain business-jet livery with vertex colours: a white upper fuselage
// over a slate belly that sweeps up into the tail, slate wings, tail and engines, a dark
// windscreen and a row of cabin windows.
import * as THREE from 'three';
import { iconParts } from './icons.js';

const U = 1 / 64;
const THICK = 0.9 * U;                 // wing and tail thickness

export const LIVERY = {
  white: '#f4f6fa',
  navy: '#2a3447',
  glass: '#070a16',
  intake: '#05060c',
};
const PAINT = Object.fromEntries(Object.entries(LIVERY).map(([k, v]) => [k, new THREE.Color(v)]));

// Families whose tailplane sits on top of the fin (T-tail).
const T_TAIL = new Set(['learjet', 'challenger', 'global', 'gulfstreammid', 'gulfstream', 'gulfstreamulr', 'citationmid',
  'legacy', 'phenom100', 'phenom300', 'praetor', 'pc24']);
// High-wing families: the wing sits on top of the fuselage.
const HIGH_WING = new Set();

const toY = y => (32 - y) * U;         // icon y (down) -> model y (nose up)
const solid = paint => () => PAINT[paint];

/**
 * A merged, non-indexed BufferGeometry (position, normal, color) for an icon key. The default
 * is light enough to instance across the whole fleet; `detailed` adds cabin windows, pylons and
 * a finer fuselage for the one plane the follow camera flies next to.
 */
export function buildModel(key, detailed = false) {
  const parts = iconParts(key);
  const fus = parts.find(p => p.kind === 'fuselage').p;
  const r = fus.w / 2 * U;
  const surfaces = parts.filter(p => p.kind === 'surface').map(p => p.p);
  const wing = surfaces.reduce((a, b) => (b.span > a.span ? b : a));
  const tail = surfaces.find(s => s !== wing);
  const tTail = T_TAIL.has(key);
  const high = HIGH_WING.has(key);
  const wingZ = high ? r * 0.75 : -r * 0.55;
  const finH = tail ? tail.span * 0.36 * U : r * 3;
  const navy = solid('navy');

  const pieces = [[fuselage(fus, detailed), fuselagePaint(fus, wing)]];
  if (detailed) pieces.push(...windows(fus, wing).map(g => [g, solid('glass')]));
  pieces.push([surface(wing, wingZ), navy]);
  if (wing.rake > 0) pieces.push(...winglets(wing, wingZ).map(g => [g, navy]));
  if (tail) {
    pieces.push([surface(tail, tTail ? finH : r * 0.1), navy]);
    pieces.push([fin(tail, finH, tTail), navy]);
  }
  for (const part of parts) {
    if (part.kind !== 'engines') continue;
    const { x, y, w, h } = part.p;
    const underWing = x > fus.w / 2 + w + 1;   // else mounted on the rear fuselage
    const er = w / 2 * U;
    const ez = underWing ? wingZ - er * (high ? 0.7 : 1.05) : r * 0.4;
    // Rear-mounted engines hug the fuselage (the flat icon spreads them out to stay readable).
    const ex = underWing ? x * U : r + er * 0.95;
    const ey = toY(y + h / 2);
    for (const side of [1, -1]) {
      pieces.push([nacelle(side * ex, ey, ez, er, h * U), nacellePaint]);
      if (detailed) pieces.push([pylon(side, ex, ey, ez, er, h * U, underWing, wingZ, r), navy]);
    }
  }
  if (parts.some(p => p.kind === 'props') && !parts.some(p => p.kind === 'engines')) {
    pieces.push([spinner(fus), navy]);  // single-prop trainer: a nose spinner
  }
  return merge(pieces);
}

// ---------- fuselage and its paint ----------

function fuselage({ y, len, w }, detailed) {
  const rings = detailed ? 44 : 10, around = detailed ? 48 : 18;
  const hw = w / 2;
  const nose = y, noseEnd = y + w * 1.3, taper = y + len * 0.74, tail = y + len;
  const pts = [];
  // From tail (lowest model y) to nose, radius along the body. Plenty of rings along the
  // straight section so the painted belly line stays crisp.
  pts.push(new THREE.Vector2(0.0001, toY(tail)));
  pts.push(new THREE.Vector2(hw * 0.32 * U, toY(tail)));
  const cone = detailed ? 14 : 5;
  for (let i = 1; i < cone; i++) {
    const t = i / cone;
    const k = 0.32 + (1 - 0.32) * Math.sin(t * Math.PI / 2);
    pts.push(new THREE.Vector2(hw * k * U, toY(tail - (tail - taper) * t)));
  }
  for (let i = 0; i <= rings; i++) pts.push(new THREE.Vector2(hw * U, toY(taper - (taper - noseEnd) * i / rings)));
  for (let i = 1; i <= 8; i++) {
    const t = i / 8;                                  // round the nose
    pts.push(new THREE.Vector2(hw * Math.cos(t * Math.PI / 2) * U, toY(noseEnd - (noseEnd - nose) * Math.sin(t * Math.PI / 2))));
  }
  pts[pts.length - 1].x = 0.0001;
  return new THREE.LatheGeometry(pts, around);
}

function fuselagePaint({ y, len, w }, wing) {
  const r = w / 2 * U;
  const yNose = toY(y);
  const yWingTE = toY(wing.y + wing.root);          // wing root trailing edge
  const yTail = toY(y + len);
  return (p) => {
    // Windscreen: a dark band wrapping the top of the nose.
    const fromNose = (yNose - p.y) / (w * U);
    if (fromNose > 0.55 && fromNose < 1.25 && p.z > r * 0.18 && Math.abs(p.x) < r * 0.95) return PAINT.glass;
    // Belly line: low along the cabin, sweeping up behind the wing into a navy tail cone.
    const t = Math.min(Math.max((yWingTE - p.y) / (yWingTE - yTail), 0), 1);
    const belt = -r * 0.3 + t * t * r * 1.5;
    return p.z > belt ? PAINT.white : PAINT.navy;
  };
}

function windows({ y, len, w }, wing) {
  const r = w / 2 * U;
  const start = y + w * 2.3, end = Math.min(wing.y + wing.root * 0.9, y + len * 0.62);
  const pitch = Math.max(w * 0.34, 1.6);
  const out = [];
  const zc = r * 0.28, xc = Math.sqrt(1 - 0.28 * 0.28) * r;
  for (let yy = start; yy < end; yy += pitch) {
    for (const side of [1, -1]) {
      const g = new THREE.BoxGeometry(0.08 * U, pitch * 0.42 * U, r * 0.3);
      g.translate(side * (xc + 0.02 * U), toY(yy), zc);
      out.push(g);
    }
  }
  return out;
}

// ---------- flying surfaces ----------

function surface({ y, span, root, tip, sweep, rake = 0 }, z) {
  const s = span / 2;
  const shape = new THREE.Shape();
  shape.moveTo(0, toY(y));
  shape.lineTo(s * U, toY(y + sweep));
  shape.lineTo((s + rake) * U, toY(y + sweep + tip));
  shape.lineTo(0, toY(y + root));
  shape.lineTo(-(s + rake) * U, toY(y + sweep + tip));
  shape.lineTo(-s * U, toY(y + sweep));
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: THICK, bevelEnabled: false });
  g.translate(0, 0, z - THICK / 2);
  return g;
}

// An upright plate in the y-z plane: `front`/`back` are model-y at the root, `h` its height,
// `lean` how far the top sits behind the root, `topChord` the chord at the top.
function plate(front, back, h, lean, topChord, x, z0) {
  const shape = new THREE.Shape();
  shape.moveTo(front, 0);
  shape.lineTo(front - lean, h);
  shape.lineTo(front - lean - topChord, h);
  shape.lineTo(back, 0);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: THICK, bevelEnabled: false });
  // shape x -> model y, shape y -> model z, extrude z -> model x
  g.applyMatrix4(new THREE.Matrix4().set(
    0, 0, 1, x - THICK / 2,
    1, 0, 0, 0,
    0, 1, 0, z0,
    0, 0, 0, 1,
  ));
  return g;
}

function fin({ y, root, sweep }, h, tTail) {
  const front = toY(y - root * 0.15), back = toY(y + root * 1.05);
  const chord = front - back;
  const topChord = tTail ? chord * 0.62 : chord * 0.5;
  const topBack = back - chord * (tTail ? 0.12 : 0.3) - sweep * U * 0.2;
  return plate(front, back, h, front - (topBack + topChord), topChord, 0, 0);
}

// Upturned wingtips on the families whose icons have raked tips.
function winglets({ y, span, tip, sweep, rake }, z) {
  const s = span / 2 + rake;
  const front = toY(y + sweep + rake * 0.2), back = toY(y + sweep + tip);
  const chord = front - back;
  const h = Math.max(rake * 1.6, 2.2) * U;
  return [1, -1].map(side => plate(front, back, h, chord * 0.55, chord * 0.4, side * s * U, z));
}

// ---------- engines ----------

function nacelle(x, y, z, r, len) {
  const g = new THREE.CylinderGeometry(r * 0.82, r, len, 16, 1, false);
  g.translate(x, y, z);
  return g;
}

// Dark intake face on the front cap, navy cowling elsewhere.
function nacellePaint(p, n) {
  return n.y > 0.9 ? PAINT.intake : PAINT.navy;
}

function pylon(side, ex, ey, ez, er, len, underWing, wingZ, r) {
  if (underWing) {
    const top = wingZ, bottom = ez + er * 0.6;
    const g = new THREE.BoxGeometry(er * 0.35, len * 0.7, Math.max(top - bottom, 0.001));
    g.translate(side * ex, ey + len * 0.1, (top + bottom) / 2);
    return g;
  }
  const inner = r * 0.8, outer = ex - er * 0.6;
  const g = new THREE.BoxGeometry(Math.max(outer - inner, 0.001), len * 0.45, er * 0.35);
  g.translate(side * (inner + outer) / 2, ey, ez);
  return g;
}

function spinner({ y, w }) {
  const g = new THREE.ConeGeometry(w / 2 * U * 0.55, w * 0.7 * U, 12);
  g.translate(0, toY(y) + w * 0.2 * U, 0);
  return g;
}

// ---------- merge ----------

function merge(pieces) {
  const pos = [], nor = [], col = [];
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let [g, paint] of pieces) {
    g = g.index ? g.toNonIndexed() : g;
    if (!g.attributes.normal) g.computeVertexNormals();
    const P = g.attributes.position.array, N = g.attributes.normal.array;
    // Paint per triangle (at its centre), so livery edges stay crisp instead of smearing.
    for (let i = 0; i < P.length; i += 9) {
      p.set((P[i] + P[i + 3] + P[i + 6]) / 3, (P[i + 1] + P[i + 4] + P[i + 7]) / 3, (P[i + 2] + P[i + 5] + P[i + 8]) / 3);
      n.set(N[i] + N[i + 3] + N[i + 6], N[i + 1] + N[i + 4] + N[i + 7], N[i + 2] + N[i + 5] + N[i + 8]).normalize();
      const c = paint(p, n);
      for (let j = i; j < i + 9; j += 3) {
        pos.push(P[j], P[j + 1], P[j + 2]);
        nor.push(N[j], N[j + 1], N[j + 2]);
        col.push(c.r, c.g, c.b);
      }
    }
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}
