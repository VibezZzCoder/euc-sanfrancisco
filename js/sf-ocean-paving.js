// MIT © 2026 VibezZzCoder. See provenance/landmarks/ocean.md.
// Paving of the Pacific edge, clipped into the shared 8 m ground triangles (the
// method of js/sf-hills-paving.js: every piece lies in a terrain plane, so the
// wheel rides the fitted ground and sees the same surface; nothing is lifted).
// Furniture (pedestrian signals, esplanade lamps) is one vertex-coloured mesh per
// section with its own registered posts.
import * as THREE from 'three/webgpu';
import {buildPaving} from './sf-hills-paving.js';
import { mergeDrawn } from './sf-ocean-merge.js';
import {GREEN_IN, GREEN_OUT, GREEN_NORTH, ESPLANADE, SLAB, FALL, GREEN_RAMPS, rampGeometry} from './sf-ocean-plan.js';

const SECTION = 48;           // rows (about 190 m) per drawing section
const IRON = [.30, .33, .33], LENS = [1, .87, .67], HEAD = [.16, .17, .17], WALK = [.95, .95, .9];
const KERB = [.47, .46, .42], SOIL = [.13, .12, .07];   // linear
const ASPHALT = [.11, .11, .1], EDGE = [.35, .33, .28], TACTILE = [.7, .45, .03];
const SCRUB = [[.06, .09, .035], [.1, .13, .05], [.15, .15, .07], [.08, .1, .05]];
function hash(n) { const x = Math.sin(n*12.9898+78.233)*43758.5453; return x-Math.floor(x); }
function noise(t) { const i = Math.floor(t), f = t-i, u = f*f*(3-2*f); return hash(i)*(1-u)+hash(i+1)*u; }

// One median cross-section at z: outer kerb faces down below the ground, kerb tops
// 15 cm up, the soil 3 cm below them.
function medianSection(plan, ground, z) {
  const r = plan.at(z), m = r.half-9, c = r.x, g = x => ground(x, z);
  return [[c-m, g(c-m)-.05], [c-m, g(c-m)+.15], [c-m+.2, g(c-m+.2)+.15], [c-m+.2, g(c-m+.2)+.12],
    [c+m-.2, g(c+m-.2)+.12], [c+m-.2, g(c+m-.2)+.15], [c+m, g(c+m)+.15], [c+m, g(c+m)-.05]].map(([x, y]) => [x, y, z])
    .reverse();   // east to west, so lofted tops face up
}

// One merged furniture mesh: geometry pieces with a colour each; posts registered.
function furniture(city) {
  const kit = city.createLandmarkParts(), iron = new THREE.MeshStandardNodeMaterial({ color: 0x4d5455 });
  const parts = [];
  const put = (geo, matrix, rgb, solid) => {
    // Solid parts register their sides exactly as drawn (createLandmarkParts.body).
    const g = solid ? kit.body(iron, geo, matrix, { sides: { sliceHeight: .5, maxSlices: 16 } }) : geo.index ? geo.toNonIndexed() : geo;
    if (!solid) { g.applyMatrix4(matrix); geo.dispose(); }
    for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
    const n = g.attributes.position.count, colour = new Float32Array(n*3);
    for (let i = 0; i < n; i++) colour.set(rgb, i*3);
    g.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
    parts.push(g);
  };
  const cyl = (x, y, z, r0, r1, h, rgb, solid = true, n = 8) =>
    put(new THREE.CylinderGeometry(r1, r0, h, n), kit.at(x, y+h/2, z), rgb, solid);
  const box = (x, y, z, w, h, d, yaw, rgb, solid = true) => put(new THREE.BoxGeometry(w, h, d), kit.at(x, y+h/2, z, yaw), rgb, solid);
  // Raw vertex-coloured triangles; `surface` registers them as riding tops.
  const raw = (positions, colours, surface = null, draw = true) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    if (surface) city.RideGeometry.addMesh({ geometry: g }, surface);
    if (!draw) { g.dispose(); return; }
    g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
    parts.push(g);
  };
  // A low irregular shrub: a squashed, jittered icosahedron and a smaller lump beside it.
  const mound = (x, y, z, r, h, rgb, seed) => {
    for (const [dx, dz, f] of [[0, 0, 1], [.5, .3, .6]]) {
      const g = new THREE.IcosahedronGeometry(1, 0), p = g.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        const j = 1+.28*(hash(seed*3.1+i*1.7)-.5);
        p.setXYZ(i, p.getX(i)*r*f*j, Math.max(-.15, p.getY(i))*h*f*j, p.getZ(i)*r*f*j);
      }
      const shade = rgb.map((c, i) => c*(.85+.3*hash(seed+i+dx)));
      put(g, kit.at(x+dx*r, y, z+dz*r, hash(seed)*6.3), shade, false);
    }
  };
  return {
    cyl, box, raw, mound,
    mesh(name, material) {
      if (!parts.length) return null;
      const merged = new THREE.BufferGeometry();
      let count = 0;
      for (const g of parts) count += g.attributes.position.count;
      const pos = new Float32Array(count*3), col = new Float32Array(count*3);
      let at = 0;
      for (const g of parts) { pos.set(g.attributes.position.array, at*3); col.set(g.attributes.color.array, at*3); at += g.attributes.position.count; g.dispose(); }
      merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      merged.setAttribute('color', new THREE.BufferAttribute(col, 3));
      merged.computeVertexNormals(); merged.computeBoundingSphere();
      iron.dispose();
      const mesh = new THREE.Mesh(merged, material);
      mesh.name = name; mesh.castShadow = false; mesh.receiveShadow = true;
      return mesh;
    }
  };
}

// One kerb ramp: a grid over the greenway's width from the ramp's start to the street's
// kerb, top = ground + the ramp's height (at least 4 mm, clear of the flat paving under it),
// sides down into the ground, a yellow tactile band over its last 0.6 m. The top is
// registered as pavement (the wheel rides the higher surface).
function rampMesh(kit, g, ground) {
  const N = 28, rows = g.offs.map(o => {
    const za = g.start(o), zb = g.dir*(g.kerbAt(o)-za) > 0 ? g.kerbAt(o) : za;
    return Array.from({ length: N+1 }, (_, j) => { const z = za+(zb-za)*j/N, x = g.x(o, z);
      return { p: [x, ground(x, z)+Math.max(g.height(o, z), .004), z], o, d: (g.kerbAt(o)-z)*g.dir }; });
  });
  const tops = [], pos = [], col = [];
  const colour = v => v.d < .6 ? TACTILE : (v.o < GREEN_IN+.25 || v.o > GREEN_OUT-.25) ? EDGE : ASPHALT;
  const tri = (a, b, c) => { tops.push(...a.p, ...b.p, ...c.p); pos.push(...a.p, ...b.p, ...c.p); for (const v of [a, b, c]) col.push(...colour(v)); };
  for (let i = 1; i < rows.length; i++) for (let j = 1; j <= N; j++) {
    const a = rows[i-1][j-1], b = rows[i][j-1], c = rows[i][j], d = rows[i-1][j];
    tri(a, b, c); tri(a, c, d);
  }
  // Wind every top triangle upward (RideGeometry drops downward-facing tops).
  for (let k = 0; k < tops.length; k += 9) {
    const ux = tops[k+3]-tops[k], uz = tops[k+5]-tops[k+2], vx = tops[k+6]-tops[k], vz = tops[k+8]-tops[k+2];
    if (uz*vx-ux*vz < 0) for (const arr of [tops, pos, col]) for (let m = 0; m < 3; m++) {
      const t = arr[k+3+m]; arr[k+3+m] = arr[k+6+m]; arr[k+6+m] = t; }
  }
  for (const side of [rows[0], rows.at(-1)]) for (let j = 1; j <= N; j++) {
    const a = side[j-1].p, b = side[j].p, lo = p => [p[0], ground(p[0], p[2])-.05, p[2]];
    pos.push(...a, ...b, ...lo(b), ...a, ...lo(b), ...lo(a), ...a, ...lo(b), ...b, ...a, ...lo(a), ...lo(b));
    for (let v = 0; v < 12; v++) col.push(...EDGE);
  }
  // Lap: the support runs on 30 cm under the street's sidewalk at the sidewalk's own
  // height (support only), so the wheel never finds the ground in the join.
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i-1].at(-1), b = rows[i].at(-1), lap = v => { const z = v.p[2]+g.dir*.3, x = g.x(v.o, z);
      return [x, ground(x, z)+g.riseAt(v.o), z]; };
    const pa = [a.p[0], ground(a.p[0], a.p[2])+g.riseAt(a.o), a.p[2]], pb = [b.p[0], ground(b.p[0], b.p[2])+g.riseAt(b.o), b.p[2]];
    const quad = [pa, pb, lap(b), pa, lap(b), lap(a)];
    const [p0, p1, p2] = quad, ux = p1[0]-p0[0], uz = p1[2]-p0[2], vx = p2[0]-p0[0], vz = p2[2]-p0[2];
    const up = uz*vx-ux*vz > 0;
    for (const t of [quad.slice(0, 3), quad.slice(3)]) tops.push(...(up ? t : [t[0], t[2], t[1]]).flat());
  }
  kit.raw(pos, col);
  kit.raw(tops, null, 'pavement', false);
}

export function buildHighwayPaving(scene, city, data, plan, light, ground) {
  const merged = [];
  const ramps = GREEN_RAMPS.map(r => rampGeometry(plan, r));
  const rows = plan.rows, floor = ground, batches = [];
  const furnitureMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .8 });
  const grids = [{ grid: data.city, keep: [] }];
  const medianRuns = plan.medianRuns();
  for (let first = 0; first < rows.length-1; first += SECTION) {
    const span = rows.slice(first, first+SECTION+1), z0 = span[0].z, z1 = span.at(-1).z;
    const parts = [];
    const ring = (poly, name) => { if (poly.length >= 3) parts.push({ name, site: 'ocean', ring: poly.flat() }); };
    const quad = (l0, r0, l1, r1, za, zb) => [[l0, za], [r0, za], [r1, zb], [l1, zb]];
    for (let i = 1; i < span.length; i++) {
      const a = span[i-1], b = span[i], mid = (a.z+b.z)/2;
      // Lane edge lines at each carriageway's outer and median edge, dashes on its centre;
      // broken over every crossing and street mouth.
      for (const sign of [-1, 1]) {
        const ax = a.x+sign*(a.half-4.5), bx = b.x+sign*(b.half-4.5);
        for (const [off, w, every] of [[4.2, .09, 1], [-4.2, .09, 1], [0, .08, 3]]) {
          if ((first+i) % every) continue;
          if (off === 0 && !(a.half > 8 && b.half > 8)) continue;
          const xa = ax+sign*off, xb = bx+sign*off;
          const xm = (xa+xb)/2;
          if (plan.inCrossing(xm, mid) || plan.crossingGap(xm, mid)) continue;
          ring(quad(xa-w, xa+w, xb-w, xb+w, a.z, b.z), 'line');
        }
      }
      // The inland greenway: a narrow concrete edge either side, 3.4 m of asphalt,
      // a dashed centre line. Gaps where it crosses a street.
      if (b.z <= GREEN_NORTH) continue;
      const za = Math.max(a.z, GREEN_NORTH), e = plan.at(za), ea = e.x+e.half+GREEN_IN, eb = b.x+b.half+GREEN_IN;
      for (const [l, r, name] of [[0, .25, 'concreteEdge'], [.25, 3.65, 'asphalt'], [3.65, GREEN_OUT-GREEN_IN, 'concreteEdge']]) {
        for (const piece of plan.minusGaps(quad(ea+l, ea+r, eb+l, eb+r, za, b.z), plan)) ring(piece, name);
      }
      if ((first+i) % 2 === 0) for (const piece of plan.minusGaps(quad(ea+1.89, ea+2.01, eb+1.89, eb+2.01, za, b.z), plan)) ring(piece, 'line');
    }
    const kit = furniture(city);
    // Greenway kerb ramps (Full: Light has no raised street kerbs): drawn and ridden.
    if (!light) for (const g of ramps) {
      const zc = g.fit((GREEN_IN+GREEN_OUT)/2);
      if (zc < z0 || zc >= z1) continue;
      rampMesh(kit, g, ground);
    }
    // Single crossings: arm sidewalks to the greenway, zebra over the arm (greenway line)
    // and over the highway (beside the arm's right kerb), and a paved connector west.
    for (const c of plan.crossings) {
      const a = c.arm, mz = a.seam[1];
      if (mz < z0 || mz >= z1) continue;
      const P = (t, s) => plan.point(a, t, s);
      const meet = s => { // t where the arm line at s reaches the greenway's outer edge
        let lo = -5, hi = a.length;
        for (let k = 0; k < 50; k++) { const m = (lo+hi)/2, [x, z] = P(m, s), r = plan.at(z); if (x > r.x+r.half+GREEN_OUT) lo = m; else hi = m; }
        return (lo+hi)/2;
      };
      for (const [s0, s1] of [[-a.left, -a.curb[0]], [a.curb[1], a.right]]) {
        ring([P(0, s0), P(0, s1), P(meet(s1), s1), P(meet(s0), s0)], 'concrete');
        const k0 = s0 < 0 ? s1-.2 : s0, k1 = k0+.2;  // flush kerb line at the carriageway side
        ring([P(0, k0), P(0, k1), P(meet(k1), k1), P(meet(k0), k0)], 'concreteEdge');
      }
      const g = plan.greenCrossings.find(q => q.arm === a);
      const [gp, gq, , gs] = g.ring;   // tOut,-cl / tOut,+cr / tIn,+cr / tIn,-cl
      const tOut = (gp[0]-a.seam[0])*a.inward[0]+(gp[1]-a.seam[1])*a.inward[1];
      const tIn = (gs[0]-a.seam[0])*a.inward[0]+(gs[1]-a.seam[1])*a.inward[1];
      for (let s = -a.curb[0]+.3; s+.5 <= a.curb[1]-.2; s += 1.1) ring([P(tOut+.2, s), P(tOut+.2, s+.5), P(tIn-.2, s+.5), P(tIn-.2, s)], 'line');
      void gq;
      for (let t = c.t0+.6; t+.5 <= c.t1-.3; t += 1.1) {
        const [x, z] = P(t+.25, (c.s0+c.s1)/2);
        if (plan.median(x, z) || !plan.carriageway(x, z)) continue;
        ring([P(t, c.s0+.15), P(t+.5, c.s0+.15), P(t+.5, c.s1-.15), P(t, c.s1-.15)], 'line');
      }
      // Connector from the crossing's west end to the esplanade's inland edge.
      const west = s => { let lo = c.t0, hi = c.t1+60;
        for (let k = 0; k < 50; k++) { const m = (lo+hi)/2, [x, z] = P(m, s), r = plan.at(z); if (x > r.x-r.half) lo = m; else hi = m; }
        return (lo+hi)/2; };
      const wall = s => { let lo = c.t0, hi = c.t1+60;
        for (let k = 0; k < 50; k++) { const m = (lo+hi)/2, [x, z] = P(m, s), r = plan.at(z); if (x > r.x-r.half-38+SLAB) lo = m; else hi = m; }
        return (lo+hi)/2; };
      for (const [s0, s1, name] of [[c.s0, c.s0+.2, 'concreteEdge'], [c.s0+.2, c.s1-.2, 'concrete'], [c.s1-.2, c.s1, 'concreteEdge']])
        ring([P(west(s0), s0), P(west(s1), s1), P(wall(s1), s1), P(wall(s0), s0)], name);
    }
    // Pedestrian signals from the plan: on the verge behind each kerb and on the
    // median refuge, beyond the crossing band; two heads back to back on the refuge.
    for (const sig of plan.signals) {
      if (sig.z < z0 || sig.z >= z1) continue;
      const y = floor(sig.x, sig.z), [ux, uz] = [Math.sin(sig.yaw), Math.cos(sig.yaw)];
      kit.cyl(sig.x, y-.1, sig.z, .085, .065, 3.2, IRON);
      for (const dir of sig.faces === 2 ? [1, -1] : [sig.x > plan.at(sig.z).x ? 1 : -1]) {
        const hx = sig.x+dir*.2*ux, hz = sig.z+dir*.2*uz;
        kit.box(hx, y+2.36, hz, .4, .62, .26, sig.yaw, HEAD);
        kit.box(hx+dir*.135*ux, y+2.55, hz+dir*.135*uz, .17, .17, .02, sig.yaw, WALK, false);
      }
    }
    // The median between the carriageways, kerbed, with soil and low coastal scrub.
    for (const run of medianRuns) {
      if (run.at(-1) <= z0 || run[0] >= z1) continue;
      const zs = [Math.max(run[0], z0), ...run.filter(z => z > z0 && z < z1), Math.min(run.at(-1), z1)]
        .filter((z, i, l) => !i || z-l[i-1] > 1e-3);
      if (zs.length < 2) continue;
      const pos = [], col = [], tops = [], soil = [];
      const S = zs.map(z => medianSection(plan, ground, z));
      for (let i = 1; i < S.length; i++) {
        const a = S[i-1], b = S[i];
        for (let k = 1; k < a.length; k++) {
          const quad = [...a[k], ...b[k], ...a[k-1], ...a[k-1], ...b[k], ...b[k-1]];
          pos.push(...quad);
          for (let v = 0; v < 6; v++) col.push(...(k === 4 ? SOIL : KERB));
          if (k === 2 || k === 6) tops.push(...(k === 2 ? quad : quad));
          if (k === 4) soil.push(...quad);
        }
      }
      // Noses where a run ends inside this section (closed to the ground).
      for (const [i, facing] of [[0, -1], [S.length-1, 1]]) {
        const z = zs[i];
        if (z !== run[0] && z !== run.at(-1)) continue;
        const p = S[i], low = Math.min(...p.map(q => q[1]))-.05;
        for (let k = 1; k < p.length-2; k++) {
          const tri = [[p[0][0], low], [p[k][0], p[k][1]], [p[k+1][0], p[k+1][1]]];
          for (const [x, y] of facing > 0 ? tri : [tri[0], tri[2], tri[1]]) { pos.push(x, y, z); col.push(...KERB); }
        }
      }
      kit.raw(pos, col);
      if (tops.length) kit.raw(tops, null, 'pavement', false);
      if (soil.length) kit.raw(soil, null, 'grass', false);
      // Coastal scrub in separate clumps on the soil (1.2–2.6 m long, 0.6–1.8 m of soil
      // between), each tapering to the soil at both ends, darker at its base.
      const sp = [], sc = [];
      const prof = (z, t, seed) => {
        const r = plan.at(z), m = r.half-9-.32, taper = Math.sin(Math.PI*t)**.7;
        const h = (.26+.32*hash(seed)+.1*noise(z/.9+7))*taper, w = m*(.55+.4*hash(seed+3))*(.5+.5*taper);
        const c = r.x+(hash(seed+5)-.5)*(m-w);
        return [[-1, 0], [-.7, .55], [-.25, 1], [.3, .9], [.75, .5], [1, 0]].map(([u, v], i) =>
          [c-u*w, ground(c-u*w, z)+.11+v*h*(.85+.3*noise(z/1.3+i)), z]);
      };
      for (let z = zs[0]+.6, seed = Math.floor(zs[0]*3.7); z < zs.at(-1)-.6; seed++) {
        const len = Math.min(1.2+1.4*hash(seed*1.3), zs.at(-1)-.6-z), stations = light ? [0, .5, 1] : [0, .25, .5, .75, 1];
        if (len > .5) {
          const S2 = stations.map(t => prof(z+len*t, t, seed));
          for (let i = 1; i < S2.length; i++) for (let k = 1; k < S2[i].length; k++) {
            const pa = S2[i-1], cu = S2[i];
            sp.push(...pa[k], ...cu[k], ...pa[k-1], ...pa[k-1], ...cu[k], ...cu[k-1]);
            const tone = SCRUB[Math.floor(hash(seed*2.2+k*1.7)*3.99)], base = k === 1 || k === cu.length-1 ? .55 : 1;
            for (let v = 0; v < 6; v++) sc.push(...tone.map(c => c*base*(.8+.4*hash(z*3+k+v+i))));
          }
        }
        z += len+(light ? 2.2+2*hash(seed*7.7) : .6+1.2*hash(seed*7.7));   // Light: sparser
      }
      if (sp.length) kit.raw(sp, sc);
      if (!light) for (let z = zs[0]+2; z < zs.at(-1)-2; z += 6.5) {
        const r = plan.at(z), seed = Math.floor(z*7.13), x = r.x+(hash(seed)-.5)*(r.half-9-.6);
        kit.mound(x, ground(x, z)+.2, z, .45+.3*hash(seed+5), .45+.3*hash(seed+9), SCRUB[Math.floor(hash(seed+11)*4)], seed);
      }
    }
    // Esplanade lamps on the slab 1.2 m in from the parapet, every 13 rows; a pool each (Full).
    for (let i = 0; i < span.length-1; i++) {
      const row = span[i];
      if (row.z < ESPLANADE[0]+8 || row.z > ESPLANADE[1]-8 || (first+i) % 13) continue;
      const w = row.x-row.half-38, x = w+1.2, z = row.z, y = floor(w+SLAB, z)-FALL*(SLAB-1.2);
      kit.cyl(x, y-.02, z, .27, .2, .49, IRON);
      kit.cyl(x, y+.47, z, .14, .088, 4.85, IRON);
      kit.cyl(x, y+5.32, z, .24, .4, .16, IRON, false);
      kit.cyl(x, y+5.48, z, .38, .28, .44, LENS, false);
      kit.cyl(x, y+5.92, z, .44, .065, .24, IRON, false);
      city.lampPools?.add(x, y, z, 3.2, 0xffdaa4, FALL, (floor(w+SLAB, z+1)-floor(w+SLAB, z-1))/2);
    }
    const group = new THREE.Group();
    group.name = 'Great Highway · section';
    const paving = buildPaving(group, { parts }, 'ocean', grids, 'Great Highway · lines, greenway and crossings');
    const posts = kit.mesh('Ocean Beach · signals and lamps', furnitureMat);
    if (posts) group.add(posts);
    // One draw per section: paving and furniture are both vertex-coloured.
    mergeDrawn(group, () => false, merged, true, 'Great Highway · section');
    if (paving || posts) {
      scene.add(group);
      const mid = span[Math.floor(span.length/2)];
      batches.push({ group, x: mid.x, z: (z0+z1)/2, reach: (z1-z0)/2+(light ? 200 : 280) });
    }
  }
  return {
    update(camera) {
      for (const b of batches) b.group.visible = Math.hypot(camera.position.x-b.x, camera.position.z-b.z) < b.reach;
    },
    dispose() { furnitureMat.dispose(); for (const m of merged) m.dispose(); }
  };
}
