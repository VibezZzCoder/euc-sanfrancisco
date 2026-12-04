// MIT © 2026 VibezZzCoder. Lombard Street's crooked block (Hyde -> Leavenworth), built on the plan of
// js/city-config.js planCrookedBlock: a one-lane brick road on terraces, kerbs and a clipped hedge on a shelf beside it,
// planted banks between the legs, a public stair on each side. References (photographs not distributed with the game): L1, L2, L3,
// 088, 105. Estimates: kerb rise, bank shape, the stair risers, planting density.
//
// Block frame: t along the Hyde -> Leavenworth axis (downhill), s across, positive south. Everything between the
// cut lines t = corridor.start / corridor.end and between the house-side stair edges is owned here: the core terrain
// and curb islands are cut out (window.NYC.siteTerrainCuts), every surface a wheel can reach is drawn and registered
// from the same triangles (replacesTerrain), and Terrain.heightAt answers with the same ground (Terrain.site) so that
// traffic, cameras and anything placed later sit on it.
(function () {
const N = window.NYC;
const { THREE } = N;
const clamp01 = x => x <= 0 ? 0 : x >= 1 ? 1 : x;
const smooth01 = x => { x = clamp01(x); return x * x * (3 - 2 * x); };
const lerp = (a, b, f) => a + (b - a) * f;
// Section across a stair (block s, metres): house-side cheek, 1.8 m clear, garden-side cheek.
const STAIRS = {
  north: { side: -1, outer: -11.75, houseCheek: -11.63, gardenCheek: -9.83, garden: -9.68 },
  south: { side: 1, outer: 7.37, houseCheek: 7.25, gardenCheek: 5.45, garden: 5.3 }
};
const K = { kerbRise: 0.18, kerbWidth: 0.15, riser: 0.165, maxRun: 1.4, landing: 1.2, cheekRise: 0.15,
  gardenDrop: 0.1, rows: 6, endBlend: 3, superelevation: 0.03, arcGrade: 0.8, sidewalk: 0.15, bankSlope: 1.0 };

// The core terrain as drawn and sampled: 2 m cells split 00,01,10 / 10,01,11 (terrain-mesh.js, sampler fields).
function demSurface(T) {
  const H = T.heights, w = T.w, cell = T.cell;
  return (x, z) => {
    const fx = (x - T.originX) / cell, fz = (z - T.originZ) / cell;
    const i = Math.max(0, Math.min(w - 2, Math.floor(fx))), j = Math.max(0, Math.min(T.h - 2, Math.floor(fz)));
    const u = fx - i, v = fz - j, k = j * w + i;
    const h00 = H[k], h10 = H[k + 1], h01 = H[k + w], h11 = H[k + w + 1];
    return u + v <= 1 ? h00 + (h10 - h00) * u + (h01 - h00) * v : h11 - (h11 - h01) * (1 - u) - (h11 - h10) * (1 - v);
  };
}

// Heights of the whole block, as functions of the block frame. Pure: no THREE, no registration.
function designLombard(plan, T) {
  const C = plan.corridor, dem = demSurface(T);
  const demAt = (t, s) => { const [x, z] = plan.world(t, s); return dem(x, z); };
  const st = plan.stations.map(p => ({ ...p, nt: -Math.sin(p.heading), ns: Math.cos(p.heading) }));
  const tIndex = t => { let a = 0, b = st.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (st[m].t <= t) a = m; else b = m; } return a; };
  const sigmaAtT = t => { const i = tIndex(t), a = st[i], b = st[i + 1]; return a.sigma + (b.sigma - a.sigma) * (t - a.t) / (b.t - a.t); };
  const centreS = t => { const i = tIndex(t), a = st[i], b = st[i + 1]; return a.s + (b.s - a.s) * clamp01((t - a.t) / (b.t - a.t)); };
  const sigma0 = sigmaAtT(C.start), sigma1 = sigmaAtT(C.end);
  const sIndex = sigma => { let a = 0, b = st.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (st[m].sigma <= sigma) a = m; else b = m; } return a; };
  // Longitudinal profile on a 0.1 m grid of centreline distance: arcs flatter than legs (their inner edge is
  // steeper by R / (R - half)), both ends leaving and meeting the intersections at the surveyed ground's grade.
  const n = Math.ceil((sigma1 - sigma0) / 0.1), d = (sigma1 - sigma0) / n;
  const rawW = new Float64Array(n + 1), rawQ = new Float64Array(n + 1);
  for (let k = 0; k <= n; k++) {
    const i = sIndex(sigma0 + k * d), c = st[i].curvature || st[i + 1]?.curvature || 0;
    rawQ[k] = Math.sign(c);
  }
  // flatter through each arc and 1.5 m either side of it, so the arc's steeper inner edge never meets a leg's grade
  const dilate = Math.round(1.5 / d);
  for (let k = 0; k <= n; k++) {
    let arc = false;
    for (let j = Math.max(0, k - dilate); j <= Math.min(n, k + dilate) && !arc; j++) arc = rawQ[j] !== 0;
    rawW[k] = arc ? K.arcGrade : 1;
  }
  const box = (src, half) => {
    const out = new Float64Array(src.length), r = Math.round(half / d);
    for (let k = 0; k < src.length; k++) {
      let sum = 0, count = 0;
      for (let j = Math.max(0, k - r); j <= Math.min(src.length - 1, k + r); j++) { sum += src[j]; count++; }
      out[k] = sum / count;
    }
    return out;
  };
  const w = box(box(rawW, 1.5), 1.5), q = box(box(rawQ, 2), 2);
  const pointAt = sigma => {
    const i = sIndex(sigma), a = st[i], b = st[Math.min(st.length - 1, i + 1)], f = b.sigma > a.sigma ? clamp01((sigma - a.sigma) / (b.sigma - a.sigma)) : 0;
    return { t: lerp(a.t, b.t, f), s: lerp(a.s, b.s, f), nt: lerp(a.nt, b.nt, f), ns: lerp(a.ns, b.ns, f) };
  };
  const gradeAt = sigma => {
    const i = sIndex(sigma), a = st[i], dt = Math.cos(a.heading), ds = Math.sin(a.heading), p = pointAt(sigma);
    return (demAt(p.t + dt, p.s + ds) - demAt(p.t - dt, p.s - ds)) / 2;
  };
  const gA = gradeAt(sigma0), gB = gradeAt(sigma1);
  const p0 = pointAt(sigma0), p1 = pointAt(sigma1), yA = demAt(p0.t, p0.s), yB = demAt(p1.t, p1.s);
  const f = new Float64Array(n + 1), base = new Float64Array(n + 1);
  for (let k = 0; k <= n; k++) {
    const r0 = smooth01(k * d / 6), r1 = smooth01((n - k) * d / 6);
    f[k] = w[k] * r0 * r1; base[k] = gA * (1 - r0) + gB * (1 - r1);
  }
  const integral = a => { let sum = 0; for (let k = 1; k <= n; k++) sum += (a[k] + a[k - 1]) / 2 * d; return sum; };
  const G = (yB - yA - integral(base)) / integral(f);
  const profile = new Float64Array(n + 1), grade = new Float64Array(n + 1);
  for (let k = 0; k <= n; k++) grade[k] = G * f[k] + base[k];
  profile[0] = yA;
  for (let k = 1; k <= n; k++) profile[k] = profile[k - 1] + (grade[k] + grade[k - 1]) / 2 * d;
  const sample = (a, sigma) => { const x = clamp01((sigma - sigma0) / (sigma1 - sigma0)) * n, k = Math.min(n - 1, Math.floor(x)); return a[k] + (a[k + 1] - a[k]) * (x - k); };
  const roadY = sigma => sample(profile, sigma), tilt = sigma => K.superelevation * sample(q, sigma);
  const endWeight = t => smooth01(Math.min(t - C.start, C.end - t) / K.endBlend);
  // Brick at centreline distance sigma and offset o (positive along the station normal, +s at heading 0).
  const brick = (sigma, o, t, s) => lerp(demAt(t, s), roadY(sigma) - tilt(sigma) * o, endWeight(t));
  const shelf = (sigma, side, t, s) => lerp(demAt(t, s), roadY(sigma) - tilt(sigma) * side * C.half + K.kerbRise, endWeight(t));
  // Stairs: nosing line = the surveyed ground along the stair, averaged over +-4 m, sidewalk height, monotone,
  // a 1.6 m landing at each end that meets the intersection's sidewalk height.
  const stairs = {};
  for (const [name, S] of Object.entries(STAIRS)) {
    const sc = (S.houseCheek + S.gardenCheek) / 2, step = 0.25, m = Math.round((C.end - C.start) / step);
    // the surveyed ground along the stair, averaged over +-5 m, never rising, averaged again over +-2 m (ends
    // reflected, no seam), then eased into a level landing at each cut line at the intersection's sidewalk height
    const raw = [];
    for (let k = 0; k <= m; k++) {
      const t = C.start + k * step;
      let sum = 0, count = 0;
      for (let u = -5; u <= 5; u += 0.5) { sum += demAt(Math.max(C.start, Math.min(C.end, t + u)), sc); count++; }
      raw.push(sum / count + K.sidewalk);
    }
    for (let k = 1; k <= m; k++) raw[k] = Math.min(raw[k], raw[k - 1]);
    const reflect = k => k < 0 ? -k : k > m ? 2 * m - k : k;
    const smoothRaw = raw.map((_, k) => { let sum = 0; for (let j = -8; j <= 8; j++) sum += raw[reflect(k + j)]; return sum / 17; });
    // ends: the intersection's own surface beyond each cut line (a sidewalk island 0.15 m up, or the street)
    const sidewalk = t => { const [x, z] = plan.world(t + (t <= C.start ? -0.3 : 0.3), sc); return N.blockAt?.(x, z) ? K.sidewalk : 0; };
    const top = demAt(C.start, sc) + sidewalk(C.start), bottom = demAt(C.end, sc) + sidewalk(C.end);
    const gTop = Math.min(0, demAt(C.start, sc) - demAt(C.start - 1, sc)), gBottom = Math.min(0, demAt(C.end + 1, sc) - demAt(C.end, sc));
    // level landings, joined to the flight by cubic Hermite easements 6 m long (value and grade continuous)
    const y = smoothRaw.slice(), ease = Math.round(6 / step);
    const slope = k => (smoothRaw[k + 1] - smoothRaw[k - 1]) / (2 * step);
    const hermite = (k0, y0, m0, k1, y1, m1) => {
      const L = (k1 - k0) * step;
      for (let k = k0; k <= k1; k++) {
        const u = (k - k0) / (k1 - k0), u2 = u * u, u3 = u2 * u;
        y[k] = (2 * u3 - 3 * u2 + 1) * y0 + (u3 - 2 * u2 + u) * L * m0 + (-2 * u3 + 3 * u2) * y1 + (u3 - u2) * L * m1;
      }
    };
    // the flight leaves and meets each intersection at that surface's own grade: no crease at the cut lines
    hermite(0, top, gTop, ease, smoothRaw[ease], slope(ease));
    hermite(m - ease, smoothRaw[m - ease], slope(m - ease), m, bottom, gBottom);
    for (let k = 1; k <= m; k++) y[k] = Math.min(y[k], y[k - 1]);
    const nose = t => { const x = clamp01((t - C.start) / (C.end - C.start)) * m, k = Math.min(m - 1, Math.floor(x)); return y[k] + (y[k + 1] - y[k]) * (x - k); };
    // Montclair Terrace's mouth (north stair): across the clear width the surface leans to the street's own height at
    // the house edge, and the house cheek drops flush with it
    const mouth = name === 'north' && plan.montclair ? plan.montclair[0] : NaN;
    // the opening is Montclair's own roadway at the house edge: from where its north sidewalk island ends to where the
    // south one begins (the islands meet the cheek at the cheek's own height; the cheek eases down over them)
    const roadway = () => {
      const off = t => { const [x, z] = plan.world(t, S.outer - 0.05); return !N.blockAt?.(x, z); };
      if (!off(mouth)) return [mouth - 1.2, mouth + 5.8];
      let a = mouth, b = mouth;
      while (a > mouth - 8 && off(a - 0.05)) a -= 0.05;
      while (b < mouth + 12 && off(b + 0.05)) b += 0.05;
      return [a, b];
    };
    const opening = Number.isFinite(mouth) ? roadway() : null;
    const openWeight = t => opening ? smooth01((t - opening[0] + 0.6) / 0.6) * smooth01((opening[1] + 0.6 - t) / 0.6) : 0;
    const surface = (t, s) => nose(t) + openWeight(t) * clamp01((s - S.gardenCheek) / (S.houseCheek - S.gardenCheek)) * (demAt(t, S.outer) - nose(t));
    // house cheek top: across the roadway flush with the landing (the street's height); beside Montclair's sidewalk
    // islands it eases from its own height to the island's top, so at the opening's edges its only step is the
    // island's own kerb
    const inOpening = t => opening && t >= opening[0] && t <= opening[1];
    const houseTop = t => inOpening(t) ? surface(t, S.houseCheek)
      : nose(t) + K.cheekRise + openWeight(t) * (demAt(t, S.outer) + K.sidewalk - nose(t) - K.cheekRise);
    const cheekUniform = [];
    for (let k = 0, n = Math.ceil(C.end - C.start); k <= n; k++) cheekUniform.push(lerp(C.start, C.end, k / n));
    const cheekTs = cheekUniform.slice();
    if (opening) {
      for (const e of [opening[0] - 0.6, opening[1]]) for (let j = 0; j <= 6; j++) cheekTs.push(e + j * 0.1);
      cheekTs.push(opening[0] - 0.02, opening[1] + 0.02); // the kerb's face at each edge
    }
    cheekTs.sort((a, b) => a - b);
    for (let k = cheekTs.length - 1; k > 0; k--) if (cheekTs[k] - cheekTs[k - 1] < 0.01) cheekTs.splice(k - 1, 1);
    cheekTs[0] = C.start; cheekTs[cheekTs.length - 1] = C.end;
    stairs[name] = { ...S, centre: sc, nose, y, step, opening, openWeight, surface, houseTop, cheekTs, cheekUniform };
  }
  // The hedge shelf's outer edge on either side, sorted by t (the centreline is monotone in t; offsets of 2.7 m stay
  // inside every arc's 5.5 m radius, so the edges are too).
  const reach = C.half + C.kerb + C.hedge;
  const edges = {};
  for (const side of [-1, 1]) {
    const pts = [];
    for (const p of st) {
      const t = p.t + side * reach * p.nt, s = p.s + side * reach * p.ns;
      if (pts.length && t <= pts.at(-1).t + 1e-6) continue;
      pts.push({ t, s, sigma: p.sigma });
    }
    edges[side] = pts;
  }
  const edgeAt = (side, t) => {
    const e = edges[side];
    let a = 0, b = e.length - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (e[m].t <= t) a = m; else b = m; }
    const f = clamp01((t - e[a].t) / (e[b].t - e[a].t));
    return { t, s: lerp(e[a].s, e[b].s, f), sigma: lerp(e[a].sigma, e[b].sigma, f) };
  };
  const stairOf = side => side < 0 ? stairs.north : stairs.south;
  // Garden: straight banks across each column, from the hedge shelf's edge to the stair's garden cheek.
  // Where the cheek's garden level and the shelf differ by more than soil stands (K.bankSlope over the column's
  // width), the bank stops at that slope and the stair's garden cheek is the retaining wall for the rest.
  const gardenEdge = (side, t) => {
    const e = edgeAt(side, t), S = stairOf(side);
    const yE = shelf(e.sigma, side, e.t, e.s), want = S.nose(t) + K.cheekRise - K.gardenDrop;
    const limit = K.bankSlope * Math.abs(S.garden - e.s);
    return { e, yE, yC: lerp(yE + Math.max(-limit, Math.min(limit, want - yE)), want, 1 - endWeight(t)) };
  };
  const garden = (side, t, v) => {
    const { e, yE, yC } = gardenEdge(side, t), S = stairOf(side);
    const s = lerp(e.s, S.garden, v);
    return { s, y: lerp(demAt(t, s), lerp(yE, yC, v), endWeight(t)) };
  };
  // Top of the stair's garden-side cheek: the nosing line plus the cheek rise, or the retained bank if higher.
  const cheekTop = (side, t) => Math.max(stairOf(side).nose(t) + K.cheekRise, garden(side, t, 1).y + 0.05);
  // Nearest centreline point to (t, s) within `limit` metres, or null.
  function nearest(t, s, limit) {
    let best = null, bestD = limit;
    const i0 = tIndex(t - limit - 1), i1 = tIndex(t + limit + 1) + 1;
    for (let i = Math.max(0, i0); i < Math.min(st.length - 1, i1); i++) {
      const a = st[i], b = st[i + 1], dt = b.t - a.t, ds = b.s - a.s, l2 = dt * dt + ds * ds;
      const u = clamp01(((t - a.t) * dt + (s - a.s) * ds) / l2), pt = a.t + dt * u, ps = a.s + ds * u;
      const dd = Math.hypot(t - pt, s - ps);
      if (dd <= bestD) {
        const nt = lerp(a.nt, b.nt, u), ns = lerp(a.ns, b.ns, u);
        bestD = dd; best = { sigma: lerp(a.sigma, b.sigma, u), o: (t - pt) * nt + (s - ps) * ns, distance: dd };
      }
    }
    return best;
  }
  // The finished ground at a point of the block (what Terrain.heightAt answers there), or undefined outside.
  function groundAt(t, s) {
    if (!(t >= C.start && t <= C.end && s >= STAIRS.north.outer && s <= STAIRS.south.outer)) return undefined;
    if (s < STAIRS.north.garden) return stairs.north.surface(t, Math.max(s, STAIRS.north.houseCheek));
    if (s > STAIRS.south.garden) return stairs.south.nose(t);
    const near = nearest(t, s, reach);
    if (near) {
      if (Math.abs(near.o) <= C.half) return brick(near.sigma, near.o, t, s);
      return shelf(near.sigma, Math.sign(near.o), t, s);
    }
    const side = s > centreS(t) ? 1 : -1, e = edgeAt(side, t), S = stairOf(side);
    const v = clamp01((s - e.s) / (S.garden - e.s));
    return garden(side, t, v).y;
  }
  return { plan, C, st, dem, demAt, roadY, tilt, brick, shelf, garden, gardenEdge, cheekTop, stairs, edges, edgeAt, endWeight, groundAt,
    sigma0, sigma1, grade, G, gA, gB, reach, d, nearest, centreS };
}

// ---------------------------------------------------------------------------------------------------------------
// Geometry collector in block coordinates: triangles with a colour, emitted in world coordinates.
function collector(plan) {
  const pos = [], col = [], idx = [];
  const vertex = (t, s, y, c) => { const [x, z] = plan.world(t, s); pos.push(x, y, z); col.push(c[0], c[1], c[2]); return pos.length / 3 - 1; };
  return {
    pos, col, idx, vertex,
    tri(a, b, c) { idx.push(a, b, c); },
    // upward-facing quad from four vertex ids a(t0,s0) b(t1,s0) c(t1,s1) d(t0,s1), whatever their winding
    quad(a, b, c, d) { this.face(a, b, c); this.face(a, c, d); },
    face(a, b, c, wantUp = true) {
      const ax = pos[a * 3], az = pos[a * 3 + 2], bx = pos[b * 3], bz = pos[b * 3 + 2], cx = pos[c * 3], cz = pos[c * 3 + 2];
      const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      if ((ny > 0) === wantUp) idx.push(a, b, c); else idx.push(a, c, b);
    },
    // a vertical quad between two plan points, bottom y0 to top y1 at each, facing toward (ft, fs) in the block frame
    wall(t0, s0, b0, y0, t1, s1, b1, y1, c, ft, fs) {
      const a = vertex(t0, s0, b0, c), b = vertex(t1, s1, b1, c), d = vertex(t1, s1, y1, c), e = vertex(t0, s0, y0, c);
      const [ax, az] = plan.world(t0, s0), [bx, bz] = plan.world(t1, s1);
      const [fx, fz] = plan.world(t0 + ft, s0 + fs);
      // cross(b - a, d - a) points along (-(bz - az), 0, bx - ax) for a wall standing up from a to b
      const nx = -(bz - az), nz = bx - ax, out = (fx - ax) * nx + (fz - az) * nz > 0;
      if (out) idx.push(a, b, d, a, d, e); else idx.push(a, d, b, a, e, d);
    },
    geometry() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      g.computeBoundingSphere();
      // Phone memory: the site's closures (T.site.heightAt) outlive the build and keep every collector; its number
      // arrays are copied into the geometry above, so empty them (a collector is turned into geometry once).
      pos.length = col.length = idx.length = 0;
      return g;
    }
  };
}
// sRGB hex -> linear vertex colour (as THREE.Color with colour management)
const hex = h => [h >> 16, (h >> 8) & 255, h & 255].map(v => { v /= 255; return v < 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
const COLOURS = { kerb: hex(0x9d988e), shelf: hex(0x3b3a26), soil: hex(0x4a4330), soilGreen: hex(0x44502e),
  concrete: hex(0xa9a497), cheek: hex(0x9a958a), riser: hex(0x86827a), nosing: hex(0x6f6c66), cap: hex(0xb4afa3), landing: hex(0x9a9389), steel: hex(0x35393d), garage: hex(0x7d8287),
  hedge: hex(0x2a4724), hedgeTop: hex(0x35562c), brick: hex(0x8d4b39) };

// Sutherland-Hodgman clip of a block-frame polygon [{t,s,y,u,v}] to t in [t0, t1].
function clipT(poly, t0, t1) {
  const cut = (list, limit, keepAbove) => {
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const a = list[i], b = list[(i + 1) % list.length];
      const ina = keepAbove ? a.t >= limit : a.t <= limit, inb = keepAbove ? b.t >= limit : b.t <= limit;
      if (ina) out.push(a);
      if (ina !== inb) {
        const f = (limit - a.t) / (b.t - a.t), p = {};
        for (const k of Object.keys(a)) p[k] = a[k] + (b[k] - a[k]) * f;
        p.t = limit; out.push(p);
      }
    }
    return out;
  };
  return cut(cut(poly, t0, true), t1, false);
}

// ---------------------------------------------------------------------------------------------------------------
// Planting (photos L2, L3, 088): hydrangea masses filling the banks, domed and leafy, in irregular drifts of white,
// pink, lilac and blue; clustered flower heads on Full; a few small trees from the street-tree kit. Wheels pass
// through the planting (decoration over registered ground); tree trunks are solid.
const hash = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
const BLOOMS = [0xf4efe6, 0xe9a2c0, 0xb98fd6, 0x7f9be0, 0xdc86ad, 0xf6e4ec].map(hex);
function moundGeometry(segments, rings, bloomBias) {
  // A lumpy dome of unit radius and unit height above y = 0, with a skirt buried to y = -0.7 for sloping banks.
  // `flower` marks the patches where heads crowd together; `shade` darkens the inner and lower leaves.
  const pos = [], flower = [], shade = [], idx = [];
  const add = (x, y, z, f, s) => { pos.push(x, y, z); flower.push(f); shade.push(s); return pos.length / 3 - 1; };
  const top = add(0, 1, 0, 0.7, 1);
  const grid = [];
  for (let r = 1; r <= rings + 1; r++) {
    const row = [];
    for (let k = 0; k < segments; k++) {
      const a = (k + (r % 2) * 0.5) / segments * Math.PI * 2, skirt = r === rings + 1;
      const phi = skirt ? Math.PI / 2 : r / rings * Math.PI * 0.5 * 0.97;
      const lump = 1 + 0.13 * Math.sin(a * 3 + r * 1.7) * Math.cos(a * 2 - r);
      const radius = (skirt ? 0.92 : Math.sin(phi)) * lump, y = skirt ? -0.7 : Math.cos(phi) * lump;
      const f = skirt ? 0 : clamp01((Math.sin(a * 2.3 + r * 2.1) * 0.5 + 0.5) * 1.8 - bloomBias) * clamp01(y * 1.6);
      row.push(add(Math.cos(a) * radius, y, Math.sin(a) * radius, f, skirt ? 0.55 : 0.72 + 0.28 * y));
    }
    grid.push(row);
  }
  for (let k = 0; k < segments; k++) idx.push(top, grid[0][(k + 1) % segments], grid[0][k]);
  for (let r = 0; r < rings; r++) for (let k = 0; k < segments; k++) {
    const a = grid[r][k], b = grid[r][(k + 1) % segments], c = grid[r + 1][k], d = grid[r + 1][(k + 1) % segments];
    idx.push(a, b, d, a, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('flower', new THREE.Float32BufferAttribute(flower, 1));
  g.setAttribute('shade', new THREE.Float32BufferAttribute(shade, 1));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
function headGeometry() {
  // a rounded cap of florets: top, a shoulder ring and a base ring of six (18 triangles), sphere-like normals
  const pos = [0, 0.85, 0], nrm = [0, 1, 0], idx = [];
  for (const [r, y, ny] of [[0.72, 0.62, 0.72], [1, 0.05, 0.25]]) for (let k = 0; k < 6; k++) {
    const a = (k + (r < 1 ? 0 : 0.5)) / 6 * Math.PI * 2, h = Math.sqrt(1 - ny * ny);
    pos.push(Math.cos(a) * r, y, Math.sin(a) * r); nrm.push(Math.cos(a) * h, ny, Math.sin(a) * h);
  }
  for (let k = 0; k < 6; k++) {
    const a = 1 + k, b = 1 + (k + 1) % 6, c = 7 + k, d = 7 + (k + 1) % 6;
    idx.push(0, b, a, a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}
function plantingMaterial(withFlowerAttribute) {
  const tsl = N.TSL, m = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
  const bloom = tsl.attribute('bloom', 'vec3');
  // mottling at leaf and floret scale (world position, hashed per cell): never a flat colour over a dome
  const cell = scale => tsl.positionWorld.mul(scale).floor().dot(tsl.vec3(12.9898, 78.233, 37.719)).sin().mul(43758.5453).fract();
  if (withFlowerAttribute) {
    const leaf = tsl.attribute('leaf', 'vec3').mul(tsl.attribute('shade', 'float')).mul(cell(6).mul(0.38).add(0.78));
    m.colorNode = tsl.mix(leaf, bloom.mul(cell(9).mul(0.2).add(0.88)), tsl.attribute('flower', 'float'));
  } else m.colorNode = bloom.mul(cell(16).mul(0.3).add(0.8));
  return m;
}

function buildPlanting(D, plan, light, avoid) {
  const C = D.C, group = new THREE.Group(); group.name = 'Lombard • planting';
  const spacing = light ? 1.6 : 1.2, mounds = [];
  const inGarden = (t, s, r) => {
    if (t < C.start + 1.4 || t > C.end - 1.4 || s < STAIRS.north.garden + 0.35 || s > STAIRS.south.garden - 0.35) return false;
    if (D.nearest(t, s, D.reach + 0.05 + 0.35 * r)) return false;
    return !avoid.some(([at, as, ar]) => Math.hypot(t - at, s - as) < ar + 0.4 * r);
  };
  for (let t = C.start + 1; t < C.end - 1; t += spacing) for (let s = STAIRS.north.garden; s < STAIRS.south.garden; s += spacing) {
    const jt = t + (hash(t, s) - 0.5) * spacing * 0.9, js = s + (hash(s, t) - 0.5) * spacing * 0.9;
    // drifts: a slow field picks each drift's colour and size
    const drift = Math.sin(jt * 0.23 + js * 0.41) + Math.sin(jt * 0.11 - js * 0.67 + 1.3);
    const r = (light ? 1.0 : 0.78) + 0.36 * hash(js, jt) + 0.12 * drift;
    if (!inGarden(jt, js, r)) continue;
    // sit on the lowest ground under the dome: the skirt buries it uphill, it never floats downhill
    let y = D.groundAt(jt, js);
    for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; y = Math.min(y, D.groundAt(jt + Math.cos(a) * r * 0.85, js + Math.sin(a) * r * 0.85) ?? y); }
    if (!Number.isFinite(y)) continue;
    const zone = Math.floor((drift + 2) * 1.5 + hash(Math.round(jt / 7), Math.round(js / 5)) * 1.2) % BLOOMS.length;
    mounds.push({ t: jt, s: js, y, r, h: r * (0.85 + 0.3 * hash(jt + 3, js)), bloom: BLOOMS[zone], seed: hash(jt * 1.3, js * 0.7) });
  }
  const dome = moundGeometry(light ? 8 : 10, light ? 3 : 4, light ? 1.0 : 2);
  const leafAttr = new Float32Array(mounds.length * 3), bloomAttr = new Float32Array(mounds.length * 3);
  dome.setAttribute('leaf', new THREE.InstancedBufferAttribute(leafAttr, 3));
  dome.setAttribute('bloom', new THREE.InstancedBufferAttribute(bloomAttr, 3));
  const domeMesh = new THREE.InstancedMesh(dome, plantingMaterial(true), Math.max(1, mounds.length));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), sc = new THREE.Vector3();
  const leafBase = hex(0x355330), leafAlt = hex(0x4d6a37);
  mounds.forEach((m, i) => {
    const [x, z] = plan.world(m.t, m.s);
    q.setFromAxisAngle(up, m.seed * Math.PI * 2);
    m4.compose(v.set(x, m.y, z), q, sc.set(m.r, m.h, m.r * (0.85 + 0.3 * m.seed)));
    domeMesh.setMatrixAt(i, m4);
    const f = hash(m.seed, 7);
    for (let k = 0; k < 3; k++) { leafAttr[i * 3 + k] = lerp(leafBase[k], leafAlt[k], f); bloomAttr[i * 3 + k] = m.bloom[k] * (0.92 + 0.1 * m.seed); }
  });
  domeMesh.count = mounds.length; domeMesh.name = 'Lombard • hydrangeas'; domeMesh.receiveShadow = true;
  group.add(domeMesh);
  let heads = 0;
  if (!light) {
    // clustered heads on the upper half of each dome, placed on its surface in the dome's own frame
    const list = [], dm = new THREE.Matrix4(), hp = new THREE.Vector3(), hn = new THREE.Vector3(), centre = new THREE.Vector3();
    for (const m of mounds) {
      const [x, z] = plan.world(m.t, m.s);
      q.setFromAxisAngle(up, m.seed * Math.PI * 2);
      dm.compose(centre.set(x, m.y, z), q, sc.set(m.r, m.h, m.r * (0.85 + 0.3 * m.seed)));
      const n = Math.round((4.5 + 2.5 * hash(m.seed, 3)) * m.r);
      for (let k = 0; k < n; k++) {
        const a = (k / n + m.seed + 0.13 * hash(k, 9)) * Math.PI * 2, el = 0.3 + 0.95 * hash(k, m.seed);
        hp.set(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el)).multiplyScalar(1.04).applyMatrix4(dm);
        hn.copy(hp).sub(centre).normalize();
        list.push({ x: hp.x, y: hp.y, z: hp.z, nx: hn.x, ny: hn.y, nz: hn.z, size: 0.19 + 0.1 * hash(a, k),
          colour: m.bloom.map((c, j) => lerp(c, BLOOMS[0][j], 0.25 * hash(k, a))) });
      }
    }
    const geo = headGeometry(), bloom = new Float32Array(list.length * 3);
    geo.setAttribute('bloom', new THREE.InstancedBufferAttribute(bloom, 3));
    const mesh = new THREE.InstancedMesh(geo, plantingMaterial(false), Math.max(1, list.length));
    list.forEach((h, i) => {
      // tilt the cap halfway toward the dome's outward normal
      q.setFromUnitVectors(up, hn.set(h.nx * 0.6, h.ny + 0.6, h.nz * 0.6).normalize());
      m4.compose(v.set(h.x, h.y - h.size * 0.2, h.z), q, sc.set(h.size, h.size * 0.9, h.size));
      mesh.setMatrixAt(i, m4); bloom.set(h.colour, i * 3);
    });
    mesh.count = list.length; mesh.name = 'Lombard • hydrangea heads'; mesh.receiveShadow = true;
    group.add(mesh); heads = list.length;
  }
  return { group, mounds: mounds.length, heads };
}

// A few small trees in the widest garden pockets, from the street-tree kit (its leaf atlas and material), with a
// low shadow caster each and their trunks registered as solids.
function addGardenTrees(group, sites, solids) {
  const assets = N.getTreeAssets?.(); if (!assets || !sites.length) return 0;
  const source = assets.geos[0][0][0], geo = new THREE.BufferGeometry();
  if (!source?.index?.count || !source.userData?.rideTrunk) return 0; // no near tree asset in this world
  for (const [name, attr] of Object.entries(source.attributes)) geo.setAttribute(name, attr);
  geo.setIndex(source.index);
  const data = new Float32Array(sites.length * 4), tint = new THREE.Color(0x6f9350);
  geo.setAttribute('aTreeData', new THREE.InstancedBufferAttribute(data, 4));
  const trees = new THREE.InstancedMesh(geo, assets.material, sites.length);
  const proxy = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0).scale(3.5, 2.2, 3).translate(0, 7, 0), new THREE.MeshBasicMaterial(), sites.length);
  proxy.castShadow = true; proxy.layers.set(N.SHADOW_PROXY_LAYER ?? 3);
  sites.forEach(({ x, y, z, scale }, i) => {
    const matrix = new THREE.Matrix4().makeRotationY(i * 2.4).scale(new THREE.Vector3(scale, scale, scale)).setPosition(x, y, z);
    trees.setMatrixAt(i, matrix); proxy.setMatrixAt(i, matrix);
    data.set([tint.r, tint.g, tint.b, i * 0.37 + 0.2], 4 * i);
    const e = matrix.elements;
    for (const section of source.userData.rideTrunk) {
      const ring = section.outer.map(p => ({ x: e[0] * p.x + e[8] * p.z + x, z: e[2] * p.x + e[10] * p.z + z }));
      const body = N.RideGeometry?.addPrism(ring, y + scale * section.minY, y + scale * section.maxY, { surface: 'wood', source: 'lombard-tree' });
      if (body) solids.push(body);
    }
  });
  trees.name = 'Lombard • garden trees'; trees.receiveShadow = true; proxy.name = 'Lombard • garden tree shadows';
  group.add(trees, proxy);
  return sites.length;
}

// ---------------------------------------------------------------------------------------------------------------
// Red brick in running bond on metre-scaled UVs (u along the road, v across; photo 105), filtered to its mean
// where the joints are smaller than a pixel.
function brickMaterial() {
  const tsl = N.TSL, material = new THREE.MeshStandardNodeMaterial({ color: 0x93503c, roughness: 0.92, metalness: 0 });
  const brickUV = tsl.uv().mul(tsl.vec2(1 / 0.205, 1 / 0.102));
  const course = tsl.vec2(brickUV.x.add(brickUV.y.floor().mod(2).mul(0.5)), brickUV.y);
  const joint = course.fract().sub(0.5).abs();
  const mortar = tsl.smoothstep(0.465, 0.5, tsl.max(joint.x, joint.y));
  const resolved = tsl.float(1).sub(tsl.smoothstep(0.15, 0.9, tsl.fwidth(brickUV).length()));
  const tone = course.floor().dot(tsl.vec2(0.618, 0.273)).fract().sub(0.5).mul(0.16).mul(resolved).add(1);
  material.colorNode = tsl.mix(tsl.color(0x93503c).mul(tone), tsl.color(0xb78f78), mortar.mul(resolved));
  return material;
}

function buildLombardSite(parent, mats) {
  const plan = N.lombardPlan, T = N.Terrain;
  if (!plan || !T?.loaded || !T.heights) return null;
  const D = designLombard(plan, T), C = D.C, ride = N.RideGeometry, light = N.worldTier === 'light';
  const st = D.st;
  // ---- the brick: three vertices across each station, clipped at the two cut lines
  const brickPos = [], brickUV = [], brickTops = [];
  const B = (p, o) => {
    const t = p.t + o * p.nt, s = p.s + o * p.ns;
    return { t, s, y: D.brick(p.sigma, o, t, s), u: p.sigma, v: o + C.half };
  };
  const emitBrick = poly => {
    for (let i = 1; i + 1 < poly.length; i++) for (const p of [poly[0], poly[i], poly[i + 1]]) {
      const [x, z] = plan.world(p.t, p.s);
      brickPos.push(x, p.y, z); brickUV.push(p.u, p.v);
    }
  };
  const first = st.findIndex(p => p.t + C.half >= C.start) - 1, last = st.findLastIndex(p => p.t - C.half <= C.end) + 1;
  for (let i = Math.max(0, first); i < Math.min(st.length - 1, last); i++) {
    const a = st[i], b = st[i + 1];
    for (const [o0, o1] of [[-C.half, 0], [0, C.half]]) {
      const poly = clipT([B(a, o0), B(b, o0), B(b, o1), B(a, o1)], C.start, C.end);
      if (poly.length >= 3) emitBrick(poly);
    }
  }
  // every brick triangle faces up
  for (let k = 0; k < brickPos.length; k += 9) {
    const ny = (brickPos[k + 5] - brickPos[k + 2]) * (brickPos[k + 6] - brickPos[k]) - (brickPos[k + 3] - brickPos[k]) * (brickPos[k + 8] - brickPos[k + 2]);
    if (ny < 0) {
      for (const [p, q, n] of [[3, 6, 3], [4, 7, 1], [5, 8, 1]]) { const tmp = brickPos[k + p]; brickPos[k + p] = brickPos[k + q]; brickPos[k + q] = tmp; }
      const j = k / 3 * 2; let tmp = brickUV[j + 2]; brickUV[j + 2] = brickUV[j + 4]; brickUV[j + 4] = tmp;
      tmp = brickUV[j + 3]; brickUV[j + 3] = brickUV[j + 5]; brickUV[j + 5] = tmp;
    }
  }
  const brickGeometry = new THREE.BufferGeometry();
  brickGeometry.setAttribute('position', new THREE.Float32BufferAttribute(brickPos, 3));
  brickGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(brickUV, 2));
  brickGeometry.computeVertexNormals(); brickGeometry.computeBoundingSphere();
  ride?.addTriangles(brickGeometry.attributes.position.array, null, 'brick', { source: 'lombard-brick', replacesTerrain: true });

  // ---- ground: kerb, hedge shelf, garden banks, stairs (one vertex-coloured, shadow-receiving batch)
  const G = collector(plan), support = collector(plan), paved = collector(plan);
  const groundTops = [];
  // kerb faces and shelf tops, both sides, clipped at the cut lines
  for (const side of [-1, 1]) {
    for (let i = Math.max(0, first); i < Math.min(st.length - 1, last); i++) {
      const a = st[i], b = st[i + 1];
      const at = (p, o, top) => {
        const t = p.t + side * o * p.nt, s = p.s + side * o * p.ns;
        return { t, s, y: top ? D.shelf(p.sigma, side, t, s) : D.brick(p.sigma, side * o, t, s) };
      };
      for (const [o0, o1, colour] of [[C.half, C.half + C.kerb, COLOURS.kerb], [C.half + C.kerb, D.reach, COLOURS.shelf]]) {
        const poly = clipT([at(a, o0, true), at(b, o0, true), at(b, o1, true), at(a, o1, true)], C.start, C.end);
        if (poly.length < 3) continue;
        const ids = poly.map(p => G.vertex(p.t, p.s, p.y, colour));
        for (let k = 1; k + 1 < ids.length; k++) G.face(ids[0], ids[k], ids[k + 1]);
        const R = colour === COLOURS.kerb ? paved : support;
        const sids = poly.map(p => R.vertex(p.t, p.s, p.y, colour));
        for (let k = 1; k + 1 < sids.length; k++) R.face(sids[0], sids[k], sids[k + 1]);
      }
      // kerb face: brick edge up to the kerb top, facing the brick (the kerb rise is zero at the cut lines)
      const p = at(a, C.half, false), q = at(b, C.half, false);
      if (p.t >= C.start && q.t <= C.end && q.t >= C.start && p.t <= C.end)
        G.wall(p.t, p.s, p.y - 0.02, at(a, C.half, true).y, q.t, q.s, q.y - 0.02, at(b, C.half, true).y, COLOURS.kerb, -side * a.nt, -side * a.ns);
    }
  }
  // gardens: columns at the shelf edge points, K.rows straight segments to the stair cheek
  const columns = side => {
    const e = D.edges[side], list = [D.edgeAt(side, C.start)];
    for (const p of e) if (p.t > C.start + 0.02 && p.t < C.end - 0.02) list.push(p);
    list.push(D.edgeAt(side, C.end));
    return list;
  };
  for (const side of [-1, 1]) {
    const cols = columns(side), rows = K.rows;
    let previous = null, previousS = null;
    for (const e of cols) {
      const ids = [], sids = [];
      for (let j = 0; j <= rows; j++) {
        const g = D.garden(side, e.t, j / rows);
        const tint = (Math.sin(e.t * 1.7 + j * 2.3) * 0.5 + 0.5) * (j === 0 ? 0 : 1);
        const c = COLOURS.soil.map((v, k) => lerp(v, COLOURS.soilGreen[k], tint));
        ids.push(G.vertex(e.t, g.s, g.y, c)); sids.push(support.vertex(e.t, g.s, g.y, c));
      }
      if (previous) for (let j = 0; j < rows; j++) {
        G.quad(previous[j], ids[j], ids[j + 1], previous[j + 1]);
        support.quad(previousS[j], sids[j], sids[j + 1], previousS[j + 1]);
      }
      previous = ids; previousS = sids;
    }
  }
  // stairs: drawn level treads and risers, a smooth nosing support, cheeks, landings
  const solids = [];
  for (const S of Object.values(D.stairs)) {
    const inner = S.gardenCheek, outer = S.houseCheek, toward = S.side; // garden is toward -side
    const landingEnd = C.start + K.landing, landingBottom = C.end - K.landing;
    // landings: per vertex, exact sidewalk height at the cut line, blending into the nosing line
    const landing = (t0, t1, atStart) => {
      const steps = 6, ids = [], sids = [];
      for (let k = 0; k <= steps; k++) {
        const t = lerp(t0, t1, k / steps), row = [], srow = [];
        for (const s of [outer, (outer + inner) / 2, inner]) {
          const edge = atStart ? smooth01((t - C.start) / K.landing) : smooth01((C.end - t) / K.landing);
          const line = atStart ? C.start : C.end, sc = (outer + inner) / 2;
          // at the cut line each vertex takes the intersection's surface across the width; inside it, the nosing line
          const y = S.nose(t) + (D.demAt(line, s) - D.demAt(line, sc) + sidewalkAt(line, s) - sidewalkAt(line, sc)) * (1 - edge);
          row.push(G.vertex(t, s, y, COLOURS.concrete)); srow.push(paved.vertex(t, s, y, COLOURS.concrete));
        }
        ids.push(row); sids.push(srow);
      }
      for (let k = 0; k < steps; k++) for (let j = 0; j < 2; j++) {
        G.quad(ids[k][j], ids[k + 1][j], ids[k + 1][j + 1], ids[k][j + 1]);
        paved.quad(sids[k][j], sids[k + 1][j], sids[k + 1][j + 1], sids[k][j + 1]);
      }
      // kerb face at the cut line where the landing stands above the intersection (a sidewalk beyond it: none)
      const t = atStart ? C.start : C.end;
      G.wall(t, outer, D.demAt(t, outer) - 0.02, D.demAt(t, outer) + sidewalkAt(t, outer), t, inner, D.demAt(t, inner) - 0.02, D.demAt(t, inner) + sidewalkAt(t, inner),
        COLOURS.kerb, atStart ? -1 : 1, 0);
    };
    // the intersection side of each cut line: a sidewalk island (0.15 m up) or the street itself
    const sidewalkAt = (t, s) => { const [x, z] = plan.world(t + (t <= C.start ? -0.3 : 0.3), s); return N.blockAt?.(x, z) ? K.sidewalk : 0; };
    landing(C.start, landingEnd, true);
    landing(landingBottom, C.end, false);
    // Montclair Terrace's mouth on the north stair: a paved ramped landing level with the street at the house edge
    const opening = S.opening, surf = S.surface;
    if (opening) {
      const n = Math.ceil((opening[1] - opening[0]) / 0.25);
      let prevRow = null;
      for (let k = 0; k <= n; k++) {
        const tt = lerp(opening[0], opening[1], k / n);
        const row = [G.vertex(tt, outer, surf(tt, outer), COLOURS.landing), G.vertex(tt, inner, surf(tt, inner), COLOURS.landing)];
        if (prevRow) G.quad(prevRow[0], row[0], row[1], prevRow[1]);
        prevRow = row;
      }
    }
    // flights
    const pieces = [];
    let t = landingEnd;
    while (t < landingBottom - 0.05) {
      if (opening && t >= opening[0] - 1e-6 && t < opening[1]) { t = opening[1]; continue; }
      const y0 = S.nose(t), stop = opening && t < opening[0] ? Math.min(landingBottom, opening[0]) : landingBottom;
      let tb = t;
      while (tb < stop && S.nose(tb) > y0 - K.riser && tb - t < K.maxRun) tb += 0.01;
      tb = Math.min(tb, stop);
      const ramp = S.nose(tb) > y0 - K.riser * 0.7;
      pieces.push({ t0: t, t1: tb, ramp });
      t = tb;
    }
    for (const p of pieces) {
      if (p.ramp) {
        const a0 = G.vertex(p.t0, outer, S.nose(p.t0), COLOURS.concrete), a1 = G.vertex(p.t0, inner, S.nose(p.t0), COLOURS.concrete);
        const b0 = G.vertex(p.t1, outer, S.nose(p.t1), COLOURS.concrete), b1 = G.vertex(p.t1, inner, S.nose(p.t1), COLOURS.concrete);
        G.quad(a0, b0, b1, a1);
        continue;
      }
      const top = S.nose(p.t1), lip = Math.max(p.t0, p.t1 - 0.05);
      const a0 = G.vertex(p.t0, outer, top, COLOURS.concrete), a1 = G.vertex(p.t0, inner, top, COLOURS.concrete);
      const b0 = G.vertex(lip, outer, top, COLOURS.concrete), b1 = G.vertex(lip, inner, top, COLOURS.concrete);
      G.quad(a0, b0, b1, a1);
      // a worn, darker nosing at each tread's front edge: the steps read from above
      G.quad(G.vertex(lip, outer, top, COLOURS.nosing), G.vertex(p.t1, outer, top, COLOURS.nosing),
        G.vertex(p.t1, inner, top, COLOURS.nosing), G.vertex(lip, inner, top, COLOURS.nosing));
      // riser at the tread's uphill edge, facing downhill
      G.wall(p.t0, outer, top - 0.01, S.nose(p.t0), p.t0, inner, top - 0.01, S.nose(p.t0), COLOURS.riser, 1, 0);
    }
    // smooth nosing support over the flight (the wheel rides it; treads are drawn only)
    const span = landingBottom - landingEnd, m = Math.ceil(span / 0.25);
    let prev = null;
    for (let k = 0; k <= m; k++) {
      const tt = landingEnd + span * k / m, mid = (outer + inner) / 2;
      const row = [outer, mid, inner].map(ss => paved.vertex(tt, ss, surf(tt, ss), COLOURS.concrete));
      if (prev) { paved.quad(prev[0], row[0], row[1], prev[1]); paved.quad(prev[1], row[1], row[2], prev[2]); }
      prev = row;
    }
    // cheeks along the whole stair: sloped top K.cheekRise above the nosing line, faces down below the treads
    const cheek = (stairFace, otherFace, house) => {
      const s0 = Math.min(stairFace, otherFace), s1 = Math.max(stairFace, otherFace);
      const ts = house ? S.cheekTs : S.cheekUniform;
      const topAt = t => house ? S.houseTop(t) : D.cheekTop(S.side, t);
      for (let k = 0; k + 1 < ts.length; k++) {
        const ta = ts[k], tb = ts[k + 1];
        const ya = topAt(ta), yb = topAt(tb);
        const ids = [G.vertex(ta, s0, ya, COLOURS.cap), G.vertex(tb, s0, yb, COLOURS.cap), G.vertex(tb, s1, yb, COLOURS.cap), G.vertex(ta, s1, ya, COLOURS.cap)];
        G.quad(...ids);
        // where the house cheek is flush with Montclair's landing a wheel rolls over it: register its top
        if (house && S.opening && (S.openWeight(ta) > 0 || S.openWeight(tb) > 0))
          paved.quad(paved.vertex(ta, s0, ya, COLOURS.cap), paved.vertex(tb, s0, yb, COLOURS.cap), paved.vertex(tb, s1, yb, COLOURS.cap), paved.vertex(ta, s1, ya, COLOURS.cap));
        // the cap: a 6 cm band of lighter concrete at the top of both faces
        for (const face of [stairFace, otherFace]) {
          const fd = Math.sign(face - (face === stairFace ? otherFace : stairFace));
          G.wall(ta, face, ya - 0.06, ya, tb, face, yb - 0.06, yb, COLOURS.cap, 0, fd);
        }
        const dir = Math.sign(stairFace - otherFace);
        G.wall(ta, stairFace, S.nose(ta) - 0.3, ya - 0.06, tb, stairFace, S.nose(tb) - 0.3, yb - 0.06, COLOURS.cheek, 0, dir);
        const low = house ? Math.min(D.demAt(ta, otherFace), D.demAt(tb, otherFace), ya, yb) - 0.4
          : Math.min(D.garden(S.side, ta, 1).y, D.garden(S.side, tb, 1).y, S.nose(ta), S.nose(tb)) - 0.15;
        G.wall(ta, otherFace, low, ya - 0.06, tb, otherFace, low, yb - 0.06, COLOURS.cheek, 0, -dir);
      }
    };
    cheek(S.houseCheek, S.outer, true);
    cheek(S.gardenCheek, S.garden, false);
  }

  // ---- rails, posts, lamp standards and the clipped hedge: one vertex-coloured, shadow-casting batch
  const Cast = collector(plan);
  const railTube = (ta, tb, s, ya, yb, r, colour) => {
    const a0 = Cast.vertex(ta, s - r, ya + r, colour), b0 = Cast.vertex(tb, s - r, yb + r, colour);
    const b1 = Cast.vertex(tb, s + r, yb + r, colour), a1 = Cast.vertex(ta, s + r, ya + r, colour);
    Cast.quad(a0, b0, b1, a1);
    Cast.wall(ta, s - r, ya - r, ya + r, tb, s - r, yb - r, yb + r, colour, 0, -1);
    Cast.wall(ta, s + r, ya - r, ya + r, tb, s + r, yb - r, yb + r, colour, 0, 1);
  };
  const post = (t, s, y0, y1, r, colour) => {
    Cast.wall(t - r, s - r, y0, y1, t + r, s - r, y0, y1, colour, 0, -1);
    Cast.wall(t - r, s + r, y0, y1, t + r, s + r, y0, y1, colour, 0, 1);
    Cast.wall(t - r, s - r, y0, y1, t - r, s + r, y0, y1, colour, -1, 0);
    Cast.wall(t + r, s - r, y0, y1, t + r, s + r, y0, y1, colour, 1, 0);
    Cast.quad(Cast.vertex(t - r, s - r, y1, colour), Cast.vertex(t + r, s - r, y1, colour), Cast.vertex(t + r, s + r, y1, colour), Cast.vertex(t - r, s + r, y1, colour));
  };
  const box = (t0, t1, s0, s1, y0, y1, source = 'lombard-rail') => {
    const ring = [[t0, s0], [t1, s0], [t1, s1], [t0, s1]].map(([t, s]) => { const [x, z] = plan.world(t, s); return { x, z }; });
    const body = ride?.addPrism(ring, y0, y1, { source });
    if (body) solids.push(body);
  };
  // Mapped street-facing segments of the neighbouring buildings with garage doors on the stairs (t, s of the face):
  // core rings 1673, 9501, 13248, 5394, 2289, 13402, 1449. Their openings break the house-side rail.
  const garages = [[16.22, 7.77], [19.49, -11.95], [45.17, -12.3], [58.51, 8.76], [87.87, 8.36], [95.1, -12.03], [114.83, 8.67]];
  for (const S of Object.values(D.stairs)) {
    for (const house of [false, true]) {
      const s = house ? (S.outer + S.houseCheek) / 2 : (S.gardenCheek + S.garden) / 2;
      // Montclair Terrace meets the north stair (city-config.js moved its mouth to the stair's house-side edge)
      const open = t => house && (garages.some(([gt, gs]) => Math.sign(gs) === S.side && Math.abs(t - gt) < 1.7) || (S.opening && t > S.opening[0] - 0.6 && t < S.opening[1] + 0.6));
      const t0 = C.start + 0.4, t1 = C.end - 0.4, n = Math.ceil((t1 - t0) / 2.4);
      // where the house rail is not drawn (its ends, in front of the garage doors) the house cheek is solid as drawn,
      // so no wheel rides into it or past it into the strip before the houses; Montclair's opening stays open (flush)
      const cheekSolid = (ta, tb) => {
        const m = Math.max(1, Math.ceil((tb - ta) / 0.5));
        for (let j = 0; j < m; j++) {
          let a = lerp(ta, tb, j / m), b = lerp(ta, tb, (j + 1) / m);
          if (S.opening && b > S.opening[0] - 0.6 && a < S.opening[1] + 0.6) {
            if (a < S.opening[0] - 0.6) b = S.opening[0] - 0.6; else if (b > S.opening[1] + 0.6) a = S.opening[1] + 0.6; else continue;
          }
          box(a, b, Math.min(S.outer, S.houseCheek), Math.max(S.outer, S.houseCheek), Math.min(S.nose(a), S.nose(b)) - 0.3,
            Math.max(S.houseTop(a), S.houseTop(b)), 'lombard-cheek');
        }
      };
      if (house) { cheekSolid(C.start, t0); cheekSolid(t1, C.end); }
      // beside Montclair's sidewalk islands the eased cheek is solid wherever it stands over 5 cm above the island
      if (house && S.opening) for (const [e0, e1] of [[S.opening[0] - 0.6, S.opening[0]], [S.opening[1], S.opening[1] + 0.6]])
        for (let a = e0; a < e1 - 1e-6; a += 0.05) {
          const b = a + 0.05, rise = Math.max(S.houseTop(a) - D.demAt(a, S.outer), S.houseTop(b) - D.demAt(b, S.outer)) - K.sidewalk;
          if (rise > 0.05) box(a, b, Math.min(S.outer, S.houseCheek), Math.max(S.outer, S.houseCheek),
            Math.min(S.nose(a), S.nose(b)) - 0.3, Math.max(S.houseTop(a), S.houseTop(b)), 'lombard-cheek');
        }
      for (let k = 0; k < n; k++) {
        const ta = lerp(t0, t1, k / n), tb = lerp(t0, t1, (k + 1) / n);
        if (open(ta) || open(tb) || open((ta + tb) / 2)) { if (house) cheekSolid(ta, tb); continue; }
        const foot = t => (house ? S.houseTop(t) : D.cheekTop(S.side, t)) - 0.05;
        post(ta, s, foot(ta), S.nose(ta) + 1.0, 0.028, COLOURS.steel);
        if (k + 1 === n || open(tb + 2.4)) post(tb, s, foot(tb), S.nose(tb) + 1.0, 0.028, COLOURS.steel);
        for (const h of [1.0, 0.55]) railTube(ta, tb, s, S.nose(ta) + h, S.nose(tb) + h, 0.022, COLOURS.steel);
        for (let j = 0; j < 2; j++) {
          const a = lerp(ta, tb, j / 2), b = lerp(ta, tb, (j + 1) / 2);
          const low = house ? S.nose(b) - 0.25 : Math.min(S.nose(b) - 0.25, D.garden(S.side, a, 1).y - 0.05, D.garden(S.side, b, 1).y - 0.05);
          box(a, b, s - 0.05, s + 0.05, low, S.nose(a) + 1.03);
        }
      }
    }
    // garage doors on the house fronts, reaching below the cheek so the stair meets them without a gap
    for (const [gt, gs] of garages) {
      if (Math.sign(gs) !== S.side) continue;
      const s = gs - S.side * 0.03, lo = Math.min(S.nose(gt - 1.4), S.nose(gt + 1.4), D.demAt(gt - 1.4, s), D.demAt(gt + 1.4, s)) - 0.3, hi = Math.max(S.nose(gt - 1.4), S.nose(gt + 1.4)) + 2.2;
      G.wall(gt - 1.4, s, lo, hi, gt + 1.4, s, lo, hi, COLOURS.garage, 0, -S.side);
    }
  }
  // lamp standards in the gardens beside the stairs, with pools of light on Full
  const globes = [];
  for (const S of Object.values(D.stairs)) for (const t of [18, 63, 109]) {
    const s = S.garden - S.side * 0.35, y = D.groundAt(t, s);
    post(t, s, y - 0.1, y + 2.85, 0.055, COLOURS.steel);
    globes.push([t, s, y + 2.95]);
    const [x, z] = plan.world(t, s);
    ride?.addBox({ x, y: y + 1.4, z }, { x: 0.08, y: 1.5, z: 0.08 }, 0, { source: 'lombard-lamp' });
    N.lampPools?.add(x, y + 0.03, z, 3.2, 0xffdbac, (D.groundAt(t + 0.5, s) - D.groundAt(t - 0.5, s)) * plan.axis.ux, (D.groundAt(t + 0.5, s) - D.groundAt(t - 0.5, s)) * plan.axis.uz);
  }
  // the clipped hedge on its shelf along both brick edges: flat-topped with chamfered edges, dark, continuous
  for (const side of [-1, 1]) {
    let prev = null;
    for (let i = 0; i < st.length; i += 2) {
      const p = st[i];
      if (p.t < C.start + 2.5 || p.t > C.end - 2.5) { prev = null; continue; }
      const h = 0.44 + 0.03 * Math.sin(p.sigma * 2.1), o0 = C.half + C.kerb + 0.02, o1 = D.reach - 0.02, row = [];
      for (const [o, lift] of [[o0, -1], [o0, h - 0.08], [o0 + 0.08, h], [o1 - 0.08, h], [o1, h - 0.08], [o1, -1]]) {
        const t = p.t + side * o * p.nt, s = p.s + side * o * p.ns, y = D.shelf(p.sigma, side, t, s);
        row.push({ t, s, y: lift < 0 ? y - 0.05 : y + lift });
      }
      if (prev) {
        const shadeK = 0.9 + 0.12 * Math.sin(p.sigma * 0.7);
        const c = COLOURS.hedge.map(v => v * shadeK), top = COLOURS.hedgeTop.map(v => v * shadeK);
        const V = (q, col) => Cast.vertex(q.t, q.s, q.y, col);
        for (const j of [1, 2, 3]) Cast.quad(V(prev[j], top), V(row[j], top), V(row[j + 1], top), V(prev[j + 1], top));
        for (const [j, fo] of [[0, -side], [4, side]]) {
          const a0 = prev[j], a1 = prev[j + 1], b0 = row[j], b1 = row[j + 1];
          const lo0 = j === 0 ? a0 : a1, hi0 = j === 0 ? a1 : a0, lo1 = j === 0 ? b0 : b1, hi1 = j === 0 ? b1 : b0;
          Cast.wall(lo0.t, lo0.s, lo0.y, hi0.y, lo1.t, lo1.s, lo1.y, hi1.y, c, fo * p.nt, fo * p.ns);
        }
      }
      prev = row;
    }
  }
  // small trees in the widest pockets (north garden beside the south hairpins and the other way round)
  const treeSites = [], avoid = globes.map(([t, s]) => [t, s, 0.5]);
  for (const [t, side] of [[37.6, -1], [66, -1], [94.2, -1], [51.8, 1], [80.1, 1], [108.4, 1]]) {
    const S = side < 0 ? D.stairs.north : D.stairs.south, s = S.garden - S.side * 1.9;
    if (D.nearest(t, s, D.reach + 1.2) || avoid.some(([at, as]) => Math.hypot(at - t, as - s) < 2)) continue;
    const [x, z] = plan.world(t, s);
    treeSites.push({ x, y: D.groundAt(t, s) - 0.05, z, scale: 0.5 + 0.06 * (treeSites.length % 3) });
    avoid.push([t, s, 0.6]);
  }
  const planting = buildPlanting(D, plan, light, avoid);

  // ---- registration (same triangles as drawn) and drawing
  const supportGeometry = support.geometry();
  ride?.addTriangles(supportGeometry.attributes.position.array, supportGeometry.index.array, 'grass',
    { source: 'lombard-ground', replacesTerrain: true });
  supportGeometry.dispose();
  const pavedGeometry = paved.geometry();
  ride?.addTriangles(pavedGeometry.attributes.position.array, pavedGeometry.index.array, 'pavement',
    { source: 'lombard-paving', replacesTerrain: true });
  pavedGeometry.dispose();
  const groundMaterial = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  const near = new THREE.Group(); near.name = 'Lombard near';
  const brickMesh = new THREE.Mesh(brickGeometry, brickMaterial()); brickMesh.name = 'Lombard • brick'; brickMesh.receiveShadow = true;
  const groundMesh = new THREE.Mesh(G.geometry(), groundMaterial); groundMesh.name = 'Lombard • ground and stairs'; groundMesh.receiveShadow = true;
  const castMesh = new THREE.Mesh(Cast.geometry(), groundMaterial); castMesh.name = 'Lombard • rails, hedge and lamps';
  castMesh.castShadow = castMesh.receiveShadow = true;
  const globeGeometry = N.Addons.mergeGeometries(globes.map(([t, s, y]) => {
    const [x, z] = plan.world(t, s); return new THREE.SphereGeometry(0.22, 8, 5).translate(x, y, z);
  }), false);
  const globeMesh = new THREE.Mesh(globeGeometry, mats.lamp); globeMesh.name = 'Lombard • lamp globes';
  near.add(brickMesh, groundMesh, castMesh, globeMesh, planting.group);
  const trees = addGardenTrees(near, treeSites, solids);

  // ---- the core terrain and curb islands give the whole owned rectangle to this site
  const rect = [[C.start, STAIRS.north.outer], [C.end, STAIRS.north.outer], [C.end, STAIRS.south.outer], [C.start, STAIRS.south.outer]]
    .map(([t, s]) => plan.world(t, s));
  const { ux, uz, nx, nz, west } = plan.axis;
  const along = (sign, value) => [sign * ux, 0, sign * uz, -sign * (west[0] * ux + west[1] * uz) - sign * value];
  const across = (sign, value) => [sign * nx, 0, sign * nz, -sign * (west[0] * nx + west[1] * nz) - sign * value];
  N.siteTerrainCuts = [...(N.siteTerrainCuts || []), {
    minX: Math.min(...rect.map(p => p[0])), maxX: Math.max(...rect.map(p => p[0])),
    minZ: Math.min(...rect.map(p => p[1])), maxZ: Math.max(...rect.map(p => p[1])),
    planes: [along(1, C.start), along(-1, C.end), across(1, STAIRS.north.outer), across(-1, STAIRS.south.outer), [0, -1, 0, 400]]
  }];
  T.site = { minX: Math.min(...rect.map(p => p[0])), maxX: Math.max(...rect.map(p => p[0])),
    minZ: Math.min(...rect.map(p => p[1])), maxZ: Math.max(...rect.map(p => p[1])),
    heightAt: (x, z) => { const [t, s] = plan.local(x, z); return D.groundAt(t, s); } };
  N.lombardDesign = D;

  // ---- far: one strip from house edge to house edge, columns at constant t with rows exactly on both cut lines, every
  // column spanning the whole owned width. Neighbouring segments share their boundary positions (colour duplicates
  // only), so the strip tiles the cut rectangle exactly once; skirts on all four sides hide the join to the coarse
  // terrain. About 1,400 triangles.
  const far = collector(plan);
  {
    const N = D.stairs.north, S = D.stairs.south;
    // uniform columns plus the house cheek's own stations through Montclair's eases (identical t values, so the far
    // cheek top equals the near one there)
    const ts = Array.from({ length: 43 }, (_, k) => C.start + (C.end - C.start) * k / 42);
    if (N.opening) for (const t of N.cheekTs) if (t >= N.opening[0] - 0.6 - 1e-9 && t <= N.opening[0] + 1e-9 || t >= N.opening[1] - 1e-9 && t <= N.opening[1] + 0.6 + 1e-9) ts.push(t);
    ts.sort((a, b) => a - b);
    for (let k = ts.length - 1; k > 0; k--) if (ts[k] - ts[k - 1] < 0.01) ts.splice(k - (k === ts.length - 1 ? 1 : 0), 1);
    ts[0] = C.start; ts[ts.length - 1] = C.end;
    const gaps = ts.length - 1;
    const atLine = t => t <= C.start || t >= C.end;
    const tread = (St, t, s) => { if (!atLine(t)) return St.surface(t, s);
      const [x, z] = plan.world(t + (t <= C.start ? -0.3 : 0.3), s); return D.demAt(t, s) + (window.NYC.blockAt?.(x, z) ? K.sidewalk : 0); };
        const ground = (t, s) => t <= C.start || t >= C.end ? D.demAt(t, s) : D.groundAt(t, s);
    let prev = null;
    for (let k = 0; k <= gaps; k++) {
      const t = ts[k];
      const eN = Math.min(Math.max(D.edgeAt(-1, t).s, N.garden), S.garden), eS = Math.min(Math.max(D.edgeAt(1, t).s, eN), S.garden);
      const mid = Math.min(Math.max(D.centreS(t), eN), eS);
      const top = St => St.houseTop(t);
      // segments: [s0, y0, s1, y1, colour]
      const segs = [
        [N.outer, top(N), N.houseCheek, top(N), COLOURS.concrete],
        [N.houseCheek, tread(N, t, N.houseCheek), N.gardenCheek, tread(N, t, N.gardenCheek), COLOURS.concrete],
        [N.gardenCheek, D.cheekTop(-1, t), N.garden, D.cheekTop(-1, t), COLOURS.concrete],
        [N.garden, ground(t, N.garden + 1e-6), eN, ground(t, eN), COLOURS.hedge],
        [eN, ground(t, eN), mid, ground(t, mid), COLOURS.brick],
        [mid, ground(t, mid), eS, ground(t, eS), COLOURS.brick],
        [eS, ground(t, eS), S.garden, ground(t, S.garden - 1e-6), COLOURS.hedge],
        [S.garden, D.cheekTop(1, t), S.gardenCheek, D.cheekTop(1, t), COLOURS.concrete],
        [S.gardenCheek, tread(S, t, S.gardenCheek), S.houseCheek, tread(S, t, S.houseCheek), COLOURS.concrete],
        [S.houseCheek, top(S), S.outer, top(S), COLOURS.concrete]];
      const row = segs.map(([s0, y0, s1, y1, c]) => [far.vertex(t, s0, y0, c), far.vertex(t, s1, y1, c)]);
      if (prev) for (let j = 0; j < segs.length; j++) far.quad(prev.row[j][0], row[j][0], row[j][1], prev.row[j][1]);
      // skirts along the long edges, down below the surveyed ground outside
      if (prev) for (const [j, end, St, dir] of [[0, 0, N, -1], [9, 1, S, 1]]) {
        const y0 = prev.segs[j][end === 0 ? 1 : 3], y1 = segs[j][end === 0 ? 1 : 3];
        const low = Math.min(y0, y1, D.demAt(prev.t, St.outer), D.demAt(t, St.outer)) - 1;
        far.wall(prev.t, St.outer, low, y0, t, St.outer, low, y1, COLOURS.concrete, 0, dir);
      }
      // skirts along both cut lines
      if (k === 0 || k === gaps) for (const [s0, y0, s1, y1, c] of segs)
        far.wall(t, s0, Math.min(y0, y1) - 1, y0, t, s1, Math.min(y0, y1) - 1, y1, c, k === 0 ? -1 : 1, 0);
      prev = { t, row, segs };
    }
  }
  const farMesh = new THREE.Mesh(far.geometry(), groundMaterial); farMesh.name = 'Lombard • far'; farMesh.receiveShadow = true;
  const centre = plan.world((C.start + C.end) / 2, 0), y0 = D.roadY((D.sigma0 + D.sigma1) / 2);
  const lod = new THREE.LOD(); lod.name = 'Lombard LOD'; lod.autoUpdate = false;
  lod.position.set(centre[0], y0, centre[1]);
  near.position.set(-centre[0], -y0, -centre[1]);
  const farGroup = new THREE.Group(); farGroup.position.copy(near.position); farGroup.add(farMesh);
  lod.addLevel(near, 0); lod.addLevel(farGroup, 370);
  parent.add(lod);
  const tris = g => (g.index ? g.index.count : g.attributes.position.count) / 3;
  return { design: D, near, far: farMesh, lod, solids, materials: { groundMaterial },
    planting: { mounds: planting.mounds, heads: planting.heads, trees },
    stats: (() => { let draws = 0, total = 0; near.traverse(m => { if (!m.isMesh) return; draws++; total += tris(m.geometry) * (m.isInstancedMesh ? m.count : 1); });
      return { name: 'Lombard Street', slug: 'lombard-street', draws, tris: total, farTris: tris(farMesh.geometry) }; })() };
}

N.designLombard = designLombard;
N.buildLombardSite = buildLombardSite;
})();
