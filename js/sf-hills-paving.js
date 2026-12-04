// SF Spin-off: EUC Thrills — MIT © 2026 VibezZzCoder.
// Paving, court and playground surfaces of Alamo Square and Dolores Park with real
// edges. The plan polygons (data/patches/hills-paving.bin, tools/build-hills-paving.py)
// are clipped into the triangles of the terrain the active tier draws, so every piece
// lies in a terrain plane: the wheel rides the fitted ground and sees the same surface.
// A depth bias draws them over the lawn; nothing is lifted, so there is no lip.
import * as THREE from 'three/webgpu';

const COLOURS = {
  asphalt: 0x5e5d59, asphaltEdge: 0xb9b3a7, concrete: 0xc9c4b8, concreteEdge: 0x9f9a90,
  tennis: 0x40765a, tennisSurround: 0x2f5b4a, line: 0xeeede6, basketball: 0x7d7f7b, key: 0x9d5340,
  rubberBlue: 0x587ea9, rubberGreen: 0x84a585, rubberRed: 0xae6552, sand: 0xd6c193, playApron: 0xd0cbc1,
  courtApron: 0xbeb9ae
};

export function readPaving({header, buf, offset}) {
  if (header.format !== 'sf-hills-paving' || header.version !== 1 || !Array.isArray(header.parts))
    throw Error('Invalid hills paving');
  const total = header.parts.reduce((n, p) => n + p[2], 0);
  if (buf.byteLength - offset !== total * 8) throw Error('Hills paving size mismatch');
  const coords = new Float32Array(buf, offset, total * 2);
  let at = 0;
  const parts = header.parts.map(([site, cls, count]) => {
    const ring = coords.subarray(at, at + count * 2); at += count * 2;
    const name = header.classes[cls];
    if (!(name in COLOURS) || count < 3) throw Error('Invalid hills paving part');
    return { site, name, ring };
  });
  return { parts };
}

function clip(poly, a, b, c) {
  // Keep a*x + b*z + c >= 0.
  const out = [];
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const p = poly[j], q = poly[i], dp = a * p[0] + b * p[1] + c, dq = a * q[0] + b * q[1] + c;
    if ((dp < 0) !== (dq < 0)) { const t = dp / (dp - dq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    if (dq >= 0) out.push(q);
  }
  return out;
}

// Grid g: {x0, z0, step, w, h, heights}. `keep` lists half-planes [a,b,c] of the
// region this grid draws (the fine Alamo survey on Full; everything else for the city).
export function drape(ring, grid, keep, emit) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  const poly = [];
  for (let i = 0; i < ring.length; i += 2) {
    const x = ring[i], z = ring[i + 1]; poly.push([x, z]);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
  }
  let region = poly;
  for (const [a, b, c] of keep) { region = clip(region, a, b, c); if (region.length < 3) return; }
  const s = grid.step, H = grid.heights, w = grid.w;
  const i0 = Math.max(0, Math.floor((x0 - grid.x0) / s)), i1 = Math.min(w - 2, Math.floor((x1 - grid.x0) / s));
  const j0 = Math.max(0, Math.floor((z0 - grid.z0) / s)), j1 = Math.min(grid.h - 2, Math.floor((z1 - grid.z0) / s));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const x = grid.x0 + i * s, z = grid.z0 + j * s, k = i + j * w;
    const nw = H[k], ne = H[k + 1], sw = H[k + w], se = H[k + w + 1];
    let cell = clip(region, 1, 0, -x); if (cell.length < 3) continue;
    cell = clip(cell, -1, 0, x + s); if (cell.length < 3) continue;
    cell = clip(cell, 0, 1, -z); if (cell.length < 3) continue;
    cell = clip(cell, 0, -1, z + s); if (cell.length < 3) continue;
    // NW triangle: u + v <= 1, i.e. (x + s + z) - (px + pz) >= 0. SE: the opposite.
    const upper = clip(cell, -1, -1, x + z + s), lower = clip(cell, 1, 1, -(x + z + s));
    if (upper.length >= 3) emit(upper, (px, pz) => nw + (ne - nw) * (px - x) / s + (sw - nw) * (pz - z) / s,
      (ne - nw) / s, (sw - nw) / s);
    if (lower.length >= 3) emit(lower, (px, pz) => se - (se - sw) * (1 - (px - x) / s) - (se - ne) * (1 - (pz - z) / s),
      (se - sw) / s, (se - ne) / s);
  }
}

// One vertex-colour mesh per site. `grids` = [{grid, keep}] in drawing order of the tier.
export function buildPaving(parent, paving, site, grids, name) {
  const positions = [], normals = [], colours = [];
  const colour = new THREE.Color(), contour = [];
  for (const part of paving.parts) {
    if (part.site !== site) continue;
    colour.set(COLOURS[part.name]);
    for (const {grid, keep} of grids) drape(part.ring, grid, keep, (poly, y, gx, gz) => {
      contour.length = 0;
      for (const [px, pz] of poly) contour.push(new THREE.Vector2(px, pz));
      const triangles = THREE.ShapeUtils.triangulateShape(contour, []);
      const n = new THREE.Vector3(-gx, 1, -gz).normalize();
      for (const tri of triangles) {
        // Wind each triangle to face up (+y): ShapeUtils keeps the contour's own order.
        const [a, b, c] = tri, pa = poly[a], pb = poly[b], pc = poly[c];
        const up = (pb[1] - pa[1]) * (pc[0] - pa[0]) - (pb[0] - pa[0]) * (pc[1] - pa[1]) > 0;
        for (const p of up ? [pa, pb, pc] : [pa, pc, pb]) {
          positions.push(p[0], y(p[0], p[1]), p[1]);
          normals.push(n.x, n.y, n.z);
          colours.push(colour.r, colour.g, colour.b);
        }
      }
    });
  }
  if (!positions.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  g.computeBoundingSphere(); g.computeBoundingBox();
  g.userData.sfStaticGeometry = true; // phone memory: CPU copy released after upload (js/geometry-residency.js)
  const material = pavingMaterial();
  const mesh = new THREE.Mesh(g, material);
  mesh.name = name; mesh.receiveShadow = true; mesh.castShadow = false;
  parent.add(mesh);
  return mesh;
}

let shared = null;
export function pavingMaterial() {
  if (shared) return shared;
  shared = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .9 });
  // The lawn is drawn in the same plane: win the depth test as the street layer's paving does.
  shared.polygonOffset = true; shared.polygonOffsetFactor = -1; shared.polygonOffsetUnits = -2;
  return shared;
}
export function releasePavingMaterial() { shared?.dispose(); shared = null; }

// Half-planes of a rectangle (inside) and of its outside as four convex bands.
export function rectKeep(r) { return [[1, 0, -r.x0], [-1, 0, r.x1], [0, 1, -r.z0], [0, -1, r.z1]]; }
export function rectOutside(r) {
  return [[[-1, 0, r.x0]], [[1, 0, -r.x1]], [[1, 0, -r.x0], [-1, 0, r.x1], [0, -1, r.z0]],
    [[1, 0, -r.x0], [-1, 0, r.x1], [0, 1, -r.z1]]];
}

export { COLOURS as PAVING_COLOURS };
