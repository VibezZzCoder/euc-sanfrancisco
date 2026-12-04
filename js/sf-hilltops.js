// SF Spin-off: EUC Thrills: MIT (c) 2026 VibezZzCoder.
// Hilltop character (city-openground, 2026-11-30): what makes Bernal Heights, Corona Heights, Grandview, Mount
// Davidson, Buena Vista and the Twin Peaks summits recognisable, with a handful of shapes each (from reference
// photographs not distributed with the game). Worn dirt paths and summit ground are clipped into the triangles of the 8 m
// ground both tiers draw near the rider (js/sf-hills-paving.js `drape`), so they lie in the ground's own planes and the
// wheel rides exactly what is drawn; red-brown chert outcrops, Mount Davidson's concrete cross and Bernal's tower are
// solids registered from the corners they are drawn from. Trees go through the park woodland's extra planting
// (`hilltopTrees`, js/sf-gg-woodland.js): eucalyptus on Davidson, pines on Buena Vista, cypress on Grandview.
// Everything uses the paving kit's shared vertex-colour material: no new shader. `?hilltops=0` leaves it all out.
import * as THREE from 'three/webgpu';
import { HILLTOPS } from './sf-hilltops-plan.js';
import { drape, pavingMaterial } from './sf-hills-paving.js';
import { markStaticGeometry } from './geometry-residency.js';

export const hilltopsEnabled = () => new URLSearchParams(globalThis.location?.search ?? '').get('hilltops') !== '0';

// Worn ground per hill: Bernal's and Corona's paths are chert soil, Grandview's dune sand, Davidson's forest duff.
const PATH_COLOUR = { bernal: 0x6f6356, corona: 0x6c5b4e, grandview: 0x8a7f68, davidson: 0x64594b };
const CHERT = [0x5f4034, 0x573a30, 0x664638, 0x5c463c, 0x544238];
const CONCRETE = 0xcdc8bc, TOWER = 0xa7a49b;
// Beyond this camera distance only the landmarks stay (the cross, the tower, Corona's two highest crags).
export const HILLTOP_FAR = 480;
const FAR_ROCKS = { corona: 2 };

function seeded(seed) {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
}
const hashNoise = (x, z) => { const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return s - Math.floor(s); };
function valueNoise(x, z) {
  const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hashNoise(i, j), b = hashNoise(i + 1, j), c = hashNoise(i, j + 1), d = hashNoise(i + 1, j + 1);
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}

// Trees for the park woodland's extra planting list (each hill a local grove with its own LOD).
export function hilltopTrees(light) {
  if (!hilltopsEnabled()) return [];
  const out = [];
  for (const hill of Object.values(HILLTOPS)) {
    hill.trees.forEach(([x, z, height, species, seed], i) => {
      // The phone world plants every other tree of the larger groves.
      if (light && hill.trees.length > 12 && i % 2) return;
      out.push({ x, z, height, species, seed, center: hill.centre });
    });
  }
  return out;
}

// Convex hull (monotone chain) of [x, z] points, counter-clockwise in x/z.
function hull(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower.at(-2), lower.at(-1), q) <= 0) lower.pop(); lower.push(q); }
  for (const q of p.reverse()) { while (upper.length >= 2 && cross(upper.at(-2), upper.at(-1), q) <= 0) upper.pop(); upper.push(q); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

// Keep a*x + b*z + c >= 0 (Sutherland-Hodgman against one half-plane).
function clipHalf(poly, a, b, c) {
  const out = [];
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const p = poly[j], q = poly[i], dp = a * p[0] + b * p[1] + c, dq = a * q[0] + b * q[1] + c;
    if ((dp < 0) !== (dq < 0)) { const t = dp / (dp - dq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    if (dq >= 0) out.push(q);
  }
  return out;
}
// The parts of `poly` outside the convex polygon `cut` (counter-clockwise), as up to cut.length pieces.
function subtractConvex(poly, cut) {
  const pieces = []; let inside = poly;
  for (let i = 0; i < cut.length && inside.length >= 3; i++) {
    const a = cut[i], b = cut[(i + 1) % cut.length];
    // the inside of a counter-clockwise hull edge is on its left
    const nx = -(b[1] - a[1]), nz = b[0] - a[0], c = -(nx * a[0] + nz * a[1]);
    const outside = clipHalf(inside, -nx, -nz, -c);
    if (outside.length >= 3) pieces.push(outside);
    inside = clipHalf(inside, nx, nz, c);
  }
  return pieces;
}

// Path pieces: one quad per segment and an octagon at every vertex (all convex, counter-clockwise).
function corridor(points, width) {
  const half = width / 2, pieces = [];
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i], L = Math.hypot(bx - ax, bz - az);
    if (L < 1e-6) continue;
    const nx = -(bz - az) / L * half, nz = (bx - ax) / L * half;
    pieces.push(hull([[ax + nx, az + nz], [bx + nx, bz + nz], [bx - nx, bz - nz], [ax - nx, az - nz]]));
  }
  for (const [x, z] of points)
    pieces.push(hull(Array.from({ length: 8 }, (_, k) => [x + Math.cos(k * Math.PI / 4) * half / Math.cos(Math.PI / 8), z + Math.sin(k * Math.PI / 4) * half / Math.cos(Math.PI / 8)])));
  return pieces;
}

class Batch {
  constructor(origin) { this.o = origin; this.pos = []; this.nor = []; this.col = []; }
  tri(a, b, c, colour) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    for (const p of [a, b, c]) {
      this.pos.push(p[0] - this.o[0], p[1] - this.o[1], p[2] - this.o[2]); this.nor.push(nx, ny, nz);
      this.col.push(colour.r, colour.g, colour.b);
    }
  }
  // A ground piece: the triangles of `poly` ([x, z]) in the plane y(x, z) of one ground triangle, facing up.
  ground(poly, y, gx, gz, colourAt) {
    const contour = poly.map(([x, z]) => new THREE.Vector2(x, z));
    const n = new THREE.Vector3(-gx, 1, -gz).normalize(), c = new THREE.Color();
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(contour, [])) {
      const pa = poly[i], pb = poly[j], pc = poly[k];
      const up = (pb[1] - pa[1]) * (pc[0] - pa[0]) - (pb[0] - pa[0]) * (pc[1] - pa[1]) > 0;
      for (const p of up ? [pa, pb, pc] : [pa, pc, pb]) {
        colourAt(p[0], p[1], c);
        this.pos.push(p[0] - this.o[0], y(p[0], p[1]) - this.o[1], p[1] - this.o[2]); this.nor.push(n.x, n.y, n.z);
        this.col.push(c.r, c.g, c.b);
      }
    }
  }
  get triangles() { return this.pos.length / 9; }
  geometry() {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

// A chert outcrop: a cluster of tilted slabs. Each slab has an irregular five- or six-sided foot 0.4 m into the ground,
// a waist, and a top ring that rises across the slab (the bedding tilt), capped by a fan. Two stacked solids envelope
// each slab: the foot's prism up to the waist and the waist's prism to the top (every drawn face lies inside them).
function slab(x, z, radius, height, rng, groundAt, tilt) {
  const k = 5 + (rng() < .5 ? 1 : 0), foot = [];
  for (let i = 0; i < k; i++) {
    const a = (i + rng() * .6) * 2 * Math.PI / k, r = radius * (.74 + rng() * .26);
    foot.push([x + Math.cos(a) * r, z + Math.sin(a) * r]);
  }
  const ring = hull(foot), ys = ring.map(([px, pz]) => groundAt(px, pz));
  const low = Math.min(...ys) - .4, high = Math.max(...ys), tx = Math.cos(tilt), tz = Math.sin(tilt);
  const rise = i => { const d = ((ring[i][0] - x) * tx + (ring[i][1] - z) * tz) / radius; return .35 + .65 * Math.max(0, Math.min(1, (d + 1) / 2)); };
  const at = (s, i, y) => [x + (ring[i][0] - x) * s, y, z + (ring[i][1] - z) * s];
  const top = ring.map((_, i) => at(.72 + rng() * .1, i, high + height * (rise(i) * (.9 + rng() * .12))));
  const waist = ring.map((_, i) => at(.9, i, (ys[i] + top[i][1]) / 2));
  const cy = top.reduce((n, p) => n + p[1], 0) / top.length;
  const cap = [top.reduce((n, p) => n + p[0], 0) / top.length, cy + height * .04, top.reduce((n, p) => n + p[2], 0) / top.length];
  const wLow = Math.min(...waist.map(p => p[1])), wHigh = Math.max(...waist.map(p => p[1])), maxY = Math.max(cap[1], ...top.map(p => p[1]));
  return { ring, base: ring.map(([px, pz], i) => [px, ys[i] - .4, pz]), waist, top, cap, minY: low, maxY,
    solids: [{ ring, minY: low, maxY: wHigh }, { ring: hull(waist.map(p => [p[0], p[2]])), minY: wLow, maxY }] };
}
export function rockShape(x, z, radius, height, seed, groundAt) {
  const rng = seeded(seed * 7919 + 17), tilt = rng() * 2 * Math.PI, slabs = [slab(x, z, radius, height, rng, groundAt, tilt)];
  // larger outcrops are a main slab and one or two lower ones leaning on it
  for (let i = 0; radius >= 1.9 && i < (radius >= 2.6 ? 2 : 1); i++) {
    const a = tilt + Math.PI * (.6 + i * .8 + rng() * .3), d = radius * (.62 + rng() * .15);
    slabs.push(slab(x + Math.cos(a) * d, z + Math.sin(a) * d, radius * (.5 + rng() * .15), height * (.45 + rng() * .25), rng, groundAt, tilt + (rng() - .5)));
  }
  return slabs;
}
function addRock(batch, slabs, colour) {
  const side = new THREE.Color(colour), upper = side.clone().lerp(new THREE.Color(0x857a6c), .25), lit = side.clone().lerp(new THREE.Color(0x968b7a), .45);
  for (const shape of slabs) {
    const n = shape.ring.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      // counter-clockwise rings: (a, c, b) and (a, d, c) face outward
      for (const [lo, hi, c] of [[shape.base, shape.waist, side], [shape.waist, shape.top, upper]]) {
        batch.tri(lo[i], hi[j], lo[j], c); batch.tri(lo[i], hi[i], hi[j], c);
      }
      batch.tri(shape.top[i], shape.cap, shape.top[j], lit);
    }
  }
}
function box(batch, cx, y0, cz, hx, hz, h, colour, taperTo = 1, yaw = 0) {
  const c = new THREE.Color(colour), y1 = y0 + h, cs = Math.cos(yaw), sn = Math.sin(yaw);
  const corner = (dx, dz, y) => [cx + dx * cs + dz * sn, y, cz - dx * sn + dz * cs];
  const b = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([dx, dz]) => corner(dx, dz, y0));
  const t = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([dx, dz]) => corner(dx * taperTo, dz * taperTo, y1));
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; batch.tri(b[i], t[j], b[j], c); batch.tri(b[i], t[i], t[j], c); }
  batch.tri(t[0], t[2], t[1], c); batch.tri(t[0], t[3], t[2], c);
  return b.map(p => [p[0], p[2]]);
}
// Mount Davidson's cross (1934; 31.4 m, concrete), on the DataSF footprint it replaces (building 73240: 12 x 2.8 m,
// the arms along its long axis, nearly north-south, so it faces the city): plain shaft and arms on a low base.
// Bernal Heights' microwave tower rises from its compound (building 6821, kept): a tapered grey shaft and cab.
export const REPLACED_BUILDINGS = [73240];
const CROSS_YAW = -1.7223;
function structure(batch, kind, x, z, groundAt, ride) {
  const y = Math.min(groundAt(x - 3, z - 3), groundAt(x + 3, z - 3), groundAt(x + 3, z + 3), groundAt(x - 3, z + 3), groundAt(x, z));
  const solid = (ring, y0, y1) => ride?.addPrism(ring, y0, y1, { source: `hilltop ${kind}` });
  if (kind === 'cross') {
    // w axis (arms) = (cos yaw, -sin yaw): box() puts its x half-extent on that axis
    solid(box(batch, x, y - .6, z, 2.6, 2.6, .95, 0xb9b4a8, 1, CROSS_YAW), y - .6, y + .35);
    solid(box(batch, x, y + .35, z, 1.4, 1.4, 31, CONCRETE, .93, CROSS_YAW), y + .35, y + 31.35);
    for (const side of [-1, 1]) {
      const d = side * 3.55, ax = x + Math.cos(CROSS_YAW) * d, az = z - Math.sin(CROSS_YAW) * d;
      box(batch, ax, y + 20.6, az, 2.3, 1.3, 2.8, CONCRETE, 1, CROSS_YAW);
    }
    return;
  }
  // tower: the shaft (with its solid) from the ground through the compound's roof
  solid(box(batch, x, y - .5, z, 2.2, 2.2, 26.5, TOWER, .7), y - .5, y + 26);
  box(batch, x, y + 26, z, 2.9, 2.9, 3.2, 0xbdbab1);
  box(batch, x, y + 29.2, z, .25, .25, 4.5, 0x8d8a83);
}

export function buildHilltops(scene, city, light) {
  if (!hilltopsEnabled()) return null;
  const grid = (city.DATA?.fullRegion ?? city.DATA?.lightTerrain)?.city;
  if (!grid) return null;
  const groundAt = (x, z) => city.Terrain.groundAt(x, z), ride = city.RideGeometry;
  const root = new THREE.Group(); root.name = 'SF hilltops'; scene.add(root);
  const material = pavingMaterial(), stats = {};
  for (const [id, hill] of Object.entries(HILLTOPS)) {
    const [cx, cz] = hill.centre, origin = [cx, groundAt(cx, cz), cz];
    const ground = new Batch(origin), solids = new Batch(origin), far = new Batch(origin);
    const pathColour = new THREE.Color(PATH_COLOUR[id] ?? 0x86684f);
    const pathAt = (x, z, c) => c.copy(pathColour);
    const cuts = hill.path ? corridor(hill.path, hill.width) : [];
    const emit = (poly, colourAt) => drape(poly.flat(), grid, [], (piece, y, gx, gz) => ground.ground(piece, y, gx, gz, colourAt));
    for (const piece of cuts) emit(piece, pathAt);
    // Davidson's summit clearing and the fire road east along the ridge (the regional mask's paved strip there):
    // the path's own dirt, so the overlap with the path pieces is invisible.
    if (hill.clearing) emit(hill.clearing, pathAt);
    if (hill.patch) {
      const [px, pz, r] = hill.patch, rng = seeded(px * 31 + pz);
      emit(Array.from({ length: 20 }, (_, k) => { const a = k * Math.PI / 10, s = r * (.82 + rng() * .3); return [px + Math.cos(a) * s, pz + Math.sin(a) * s]; }), pathAt);
    }
    // Mount Davidson's eucalyptus floor: duff and ivy between the clearing and the wood's edge, around the trail.
    if (id === 'davidson' && !light) {
      const duff = new THREE.Color(0x4d3f2f), ivy = new THREE.Color(0x3d4b2f);
      const floorAt = (x, z, c) => c.copy(duff).lerp(ivy, Math.min(1, Math.max(0, valueNoise(x * .06, z * .06) * 1.6 - .4)))
        .multiplyScalar(.88 + valueNoise(x * .21 + 7, z * .21) * .24);
      const rng = seeded(4242), radius = k => (k % 2 ? 1 : .93) * (.92 + rng() * .14);
      const S = 16, inner = Array.from({ length: S + 1 }, (_, k) => 26 * radius(k)), outer = Array.from({ length: S + 1 }, (_, k) => 100 * radius(k));
      inner[S] = inner[0]; outer[S] = outer[0];
      for (let k = 0; k < S; k++) {
        const a0 = k * 2 * Math.PI / S, a1 = (k + 1) * 2 * Math.PI / S, am = (a0 + a1) / 2;
        let pieces = [[[cx + Math.cos(a0) * inner[k], cz + Math.sin(a0) * inner[k]], [cx + Math.cos(a0) * outer[k], cz + Math.sin(a0) * outer[k]],
          [cx + Math.cos(am) * (outer[k] + outer[k + 1]) / 2, cz + Math.sin(am) * (outer[k] + outer[k + 1]) / 2],
          [cx + Math.cos(a1) * outer[k + 1], cz + Math.sin(a1) * outer[k + 1]], [cx + Math.cos(a1) * inner[k + 1], cz + Math.sin(a1) * inner[k + 1]]]];
        for (const cut of hill.clearing ? [...cuts, hull(hill.clearing)] : cuts) pieces = pieces.flatMap(p => subtractConvex(p, cut));
        for (const p of pieces) emit(p, floorAt);
      }
    }
    const rocks = [...hill.rocks].sort((a, b) => b[3] - a[3]);
    rocks.forEach(([x, z, r, h], i) => {
      const shape = rockShape(x, z, r, h, Math.round(x * 13 + z * 7) >>> 0, groundAt);
      const colour = CHERT[i % CHERT.length];
      addRock(solids, shape, colour);
      if (i < (FAR_ROCKS[id] ?? 0)) addRock(far, shape, colour);
      for (const slab of shape) for (const solid of slab.solids) ride?.addPrism(solid.ring, solid.minY, solid.maxY, { source: 'hilltop rock' });
    });
    for (const [kind, x, z] of hill.structures) { structure(solids, kind, x, z, groundAt, ride); structure(far, kind, x, z, groundAt, null); }
    const lod = new THREE.LOD(); lod.name = `Hilltop • ${id}`; lod.userData.viewLOD = true; lod.autoUpdate = false;
    lod.position.set(...origin); root.add(lod);
    const near = new THREE.Group(); near.name = `Hilltop • ${id} near`;
    const mesh = (batch, name, cast) => {
      const g = batch.geometry(); if (!g) return null;
      const m = new THREE.Mesh(g, material); m.name = name; m.receiveShadow = true; m.castShadow = cast; return m;
    };
    if (light || hill.trees.length) {
      // The phone world, and on Full a hill with a tree grove (whose shadow stand-ins already take the sun passes),
      // draw a hill as one mesh: ground pieces and solids together, no shadow casting.
      const all = new Batch(origin);
      for (const b of [ground, solids]) { all.pos = all.pos.concat(b.pos); all.nor = all.nor.concat(b.nor); all.col = all.col.concat(b.col); }
      const m = mesh(all, `Hilltop • ${id}`, false); if (m) near.add(m);
    } else {
      const g = mesh(ground, `Hilltop • ${id} ground`, false), s = mesh(solids, `Hilltop • ${id} solids`, true);
      if (g) near.add(g); if (s) near.add(s);
    }
    lod.addLevel(near, 0, .04);
    const farMesh = mesh(far, `Hilltop • ${id} far`, false);
    lod.addLevel(farMesh ?? new THREE.Object3D(), HILLTOP_FAR, .04);
    lod.addLevel(new THREE.Object3D(), 3000, .04);
    stats[id] = { groundTriangles: ground.triangles, solidTriangles: solids.triangles, farTriangles: far.triangles, rocks: rocks.length };
  }
  // Name the hills' tree groves (local LODs the woodland centred on each hill) so costs can be told apart.
  const centres = Object.entries(HILLTOPS).filter(([, h]) => h.trees.length).map(([id, h]) => [id, h.centre]);
  scene.getObjectByName('Golden Gate Park woodland')?.children.forEach(o => {
    const hit = o.isLOD && centres.find(([, [x, z]]) => Math.abs(o.position.x - x) < .01 && Math.abs(o.position.z - z) < .01);
    if (hit) o.name = `Hilltop grove • ${hit[0]}`;
  });
  markStaticGeometry(root);
  return { group: root, stats,
    dispose() { root.traverse(o => o.geometry?.dispose()); root.removeFromParent(); } };
}
