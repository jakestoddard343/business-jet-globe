// Solid land and country borders as two merged meshes (one fill, one line batch), for the
// "Brand solid" globe style. globe.gl's polygon layer makes a mesh per polygon, which at 50m
// detail is thousands of draw calls; this is two.
import * as THREE from 'three';

const MAX_EDGE_DEG = 6;          // subdivide fill triangles so they hug the sphere

/**
 * @param features GeoJSON Polygon / MultiPolygon features (lng, lat)
 * @param toXYZ    (lat, lng) => {x, y, z} on the globe, e.g. globe.getCoords with an altitude
 */
export function buildLandMesh(features, toXYZ) {
  const fill = [];
  const lines = [];
  const push = (out, lat, lng) => { const c = toXYZ(lat, lng); out.push(c.x, c.y, c.z); };

  for (const f of features) {
    const g = f.geometry;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    for (const rings of polys) {
      const [outer, ...holes] = rings.map(r => unwrap(dropClosing(r)).map(([x, y]) => new THREE.Vector2(x, y)));
      if (!outer || outer.length < 3) continue;
      const pts = [outer, ...holes].flat();
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(outer, holes)) {
        subdivide(pts[a], pts[b], pts[c], (p, q, r) => {
          push(fill, p.y, p.x); push(fill, q.y, q.x); push(fill, r.y, r.x);
        });
      }
      for (const ring of [outer, ...holes]) {
        for (let i = 0; i < ring.length; i++) {
          const p = ring[i], q = ring[(i + 1) % ring.length];
          if (p.distanceTo(q) > 8) continue; // skip artificial edges where the data is cut at ±180°
          push(lines, p.y, p.x); push(lines, q.y, q.x);
        }
      }
    }
  }

  const fillGeom = new THREE.BufferGeometry();
  fillGeom.setAttribute('position', new THREE.Float32BufferAttribute(fill, 3));
  const lineGeom = new THREE.BufferGeometry();
  lineGeom.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
  return { fillGeom, lineGeom };
}

// Make longitudes continuous so a ring that crosses ±180° doesn't triangulate across the planet.
function unwrap(ring) {
  let shift = 0;
  return ring.map(([x, y], i) => {
    const d = i ? x - ring[i - 1][0] : 0;
    if (d > 180) shift -= 360; else if (d < -180) shift += 360;
    return [x + shift, y];
  });
}

function dropClosing(ring) {
  const n = ring.length;
  return n > 1 && ring[0][0] === ring[n - 1][0] && ring[0][1] === ring[n - 1][1] ? ring.slice(0, -1) : ring;
}

// Split a lng/lat triangle until every edge is short, so the projected mesh follows the
// curve of the globe instead of cutting under it. Whether an edge is split depends only on
// that edge, so neighbouring triangles split a shared edge identically and no cracks open.
function subdivide(a, b, c, emit, depth = 0) {
  const sab = depth < 8 && a.distanceTo(b) > MAX_EDGE_DEG;
  const sbc = depth < 8 && b.distanceTo(c) > MAX_EDGE_DEG;
  const sca = depth < 8 && c.distanceTo(a) > MAX_EDGE_DEG;
  const n = sab + sbc + sca;
  if (n === 0) { emit(a, b, c); return; }
  const next = (p, q, r) => subdivide(p, q, r, emit, depth + 1);
  const mid = (p, q) => p.clone().lerp(q, 0.5);
  if (n === 3) {
    const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    next(a, ab, ca); next(ab, b, bc); next(ca, bc, c); next(ab, bc, ca);
  } else if (n === 1) {
    // Rotate so the split edge is p-q.
    const [p, q, r] = sab ? [a, b, c] : sbc ? [b, c, a] : [c, a, b];
    const m = mid(p, q);
    next(p, m, r); next(m, q, r);
  } else {
    // Two split edges: rotate so they are p-q and q-r.
    const [p, q, r] = !sca ? [a, b, c] : !sab ? [b, c, a] : [c, a, b];
    const m1 = mid(p, q), m2 = mid(q, r);
    next(m1, q, m2); next(p, m1, m2); next(p, m2, r);
  }
}
