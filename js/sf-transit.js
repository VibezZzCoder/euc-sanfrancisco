(function () {
// js/sf-transit.js
// San Francisco's rail transit (P4.6) on the OSM Muni route runs in GEO.transit (tools/geo-extra.mjs): the F line's
// historic streetcars, Muni Metro light-rail trains (N, T, J where they run on the surface) and the cable cars of the
// Powell/Hyde, Powell/Mason and California lines. Every vehicle is bound to its run (each run is one direction of a
// route): it cruises, brakes into the route's stops, dwells and pulls away, keeps a gap behind the vehicle ahead and,
// at the end of the run, starts again at its beginning. Cable cars hold the cable's constant speed (CABLE_SPEED)
// between stops. Bodies stand on the terrain (curb islands and rail medians: CURB_H higher) or on a bridge deck
// (GradeSeparation.floorAt), pitched between their bogies.
// Generic operator liveries retain metallic light rail, maroon/cream cable cars and two-tone historic streetcars.
// Cars and pedestrians don't see the rail vehicles yet (a known gap, P4 gallery).

const { THREE } = window.NYC;
const { mergeGeometries } = window.NYC.Addons;
const { Fn, attribute, color, mix, step, float, vec3, smoothstep } = window.NYC.TSL;
const { blockAt, cityUniforms, CURB_H } = window.NYC;
const { createSfDynamicBodyIndex, sfVehicleShape, writeSfVehicleBody } = window.NYC;

const CABLE_SPEED = 15 / 3.6; // m/s: the cable's speed (PLAN P4.6: 15 km/h-equivalent)
const KINDS = {
  //            cruise (m/s), acceleration, braking, dwell (s), spacing (m), length (m), gap kept (m)
  streetcar: { v: 9, a: 1.0, b: 1.3, dwell: 14, spacing: 1400, len: 14.2, gap: 25 },
  lightrail: { v: 11, a: 1.1, b: 1.3, dwell: 18, spacing: 1100, len: 23.0, gap: 35 },
  cablecar: { v: CABLE_SPEED, a: 1.4, b: 1.6, dwell: 10, spacing: 520, len: 8.4, gap: 18 }
};
// Two-tone schemes for the F line's streetcars [lower, upper]
// (lower = skirt and side panels; upper = window pillars, letterboard and roof). After the F line's PCC cars in the
// reference pack: mint green under cream (photo 072), cream under dark green (073), red under cream (055), amber under
// cream (070), plus the orange and cream car the owner saw on Market. City attributions of each scheme are not checked.
const STREETCAR_LIVERIES = [[0x6fae7c, 0xf0e8cc], [0xd2691e, 0xf3e9cf], [0xb8312a, 0xf2e7cc], [0xece4c6, 0x2f6a40], [0xd9a441, 0xf4ecd4]];
const ROLE = { paintA: 0, paintB: 1, glass: 2, dark: 3, roof: 4, wood: 5 };

// A box part with a `role` per vertex, in the vehicle's frame: x across, y up from the rail, z along (front +z)
function part(w, h, d, x, y, z, role, rx = 0) {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  g.setAttribute('role', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(role), 1));
  g.deleteAttribute('uv');
  return g;
}

// F-line PCC streetcar (reference photos 055, 070, 072, 073): a streamlined single-ended body with rounded ends in
// plan, separate side windows between pillars, a two-pane windshield with curved corner panes, doors on the right
// (local -x), a lit destination sign over the windshield, a domed roof with a dark walkway, the trolley pole trailing
// from mid-roof, and the old trucks. The body is a shell with openings over a glass core set SC.inset behind it, so
// a window is the core seen through the shell: lit panes between unlit pillars after dark, no coplanar faces.
// Length, width, trucks and pole match the old box car. The collision profile (streetcarProfile) is that box car's,
// cut back to the drawn outline at the rounded noses; it never grows past the old box anywhere.
const SC = { W: 2.6, a: 1.3, zs: 6.1, b: 1.0, n: 2.6, inset: 0.03 };
// rows of the shell (metres over the rail): skirt and bumper (low over the trucks, as on the PCC), lower panel, windows, letterboard, sign, letterboard top
const SC_ROWS = [0.45, 0.74, 1.8, 2.72, 2.8, 2.98, 3.0];
// side windows: ten panes of 1.02 m between 0.2 m pillars from z -6 to 6; doors replace panes 4 and 9 on the right
const SC_WIN = Array.from({ length: 10 }, (_, k) => [-6 + 1.22 * k, -6 + 1.22 * k + 1.02]);
const SC_DOORS = [4, 9];

// Plan outline round the body: [x, z, nx, nz], the front end (+z) from +x to -x, then the rear end from -x to +x.
// Ends are superellipses |x/a|^n + |(|z|-zs)/b|^n = 1 (bluff, rounded noses); the straight sides join them.
function streetcarOutline() {
  const { a, zs, b, n } = SC, e = 2 / n;
  const phis = [];
  for (let k = 0; k <= 8; k++) phis.push((k * Math.PI) / 8);
  // exact points at the end openings' edges: centre pillar, sign, windshield/corner pillar, corner post
  for (const x of [0.07, 0.55, 0.88, 1.0, 1.29]) {
    const p = Math.acos(Math.pow(x / a, n / 2));
    phis.push(p, Math.PI - p);
  }
  phis.sort((p, q) => p - q);
  const list = phis.filter((p, i) => i === 0 || p - phis[i - 1] > 1e-6);
  const pts = [];
  for (const end of [1, -1]) {
    for (const phi of list) {
      const c = Math.cos(phi), s = Math.max(0, Math.sin(phi));
      const x = end * a * Math.sign(c) * Math.pow(Math.abs(c), e);
      const dz = b * Math.pow(s, e);
      const z = end * (zs + dz);
      // outward normal: gradient of the superellipse
      let nx = Math.sign(x) * Math.pow(Math.abs(x) / a, n - 1) / a, nz = end * Math.pow(dz / b, n - 1) / b;
      const l = Math.hypot(nx, nz) || 1;
      pts.push([x, z, nx / l, nz / l]);
    }
  }
  return pts;
}

function buildStreetcarGeometry() {
  const L = KINDS.streetcar.len, W = SC.W;
  const pos = [], nor = [], rol = [];
  const tri = (p, q, r, np, nq, nr, role) => {
    pos.push(...p, ...q, ...r); nor.push(...np, ...nq, ...nr); rol.push(role, role, role);
  };
  // a quad p0 p1 p2 p3 (round its edge) with vertex normals; turned to face along its normals
  const quad = (p0, p1, p2, p3, n0, n1, n2, n3, role) => {
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const vx = p3[0] - p0[0], vy = p3[1] - p0[1], vz = p3[2] - p0[2];
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    const m = [n0[0] + n1[0] + n2[0] + n3[0], n0[1] + n1[1] + n2[1] + n3[1], n0[2] + n1[2] + n2[2] + n3[2]];
    if (fx * m[0] + fy * m[1] + fz * m[2] >= 0) { tri(p0, p1, p2, n0, n1, n2, role); tri(p0, p2, p3, n0, n2, n3, role); }
    else { tri(p0, p3, p2, n0, n3, n2, role); tri(p0, p2, p1, n0, n2, n1, role); }
  };
  const wall = (x0, z0, x1, z1, n0, n1, y0, y1, role, off = 0) => {
    const a0 = [x0 - n0[0] * off, z0 - n0[2] * off], a1 = [x1 - n1[0] * off, z1 - n1[2] * off];
    quad([a0[0], y0, a0[1]], [a1[0], y0, a1[1]], [a1[0], y1, a1[1]], [a0[0], y1, a0[1]], n0, n1, n1, n0, role);
  };
  const P = streetcarOutline(), N = P.length, R = SC_ROWS;
  const isDoor = (z) => SC_DOORS.some((k) => z > SC_WIN[k][0] && z < SC_WIN[k][1]);
  const inWin = (z) => SC_WIN.some(([lo, hi]) => z > lo && z < hi);
  // role of a shell cell, or null for an opening (the glass core shows through)
  const sideCell = (row, z, right) => {
    if (row === 0) return ROLE.paintA;
    if (row === 1) return right && isDoor(z) ? null : ROLE.paintA;
    if (row === 2) return inWin(z) ? null : ROLE.paintB;
    return ROLE.paintB;
  };
  const endCell = (row, x, z) => {
    const ax = Math.abs(x);
    if (row === 0) return ROLE.roof; // aluminium anticlimber
    if (row === 1) return ROLE.paintA;
    if (row === 2) return (ax > 0.07 && ax < 0.88) || (ax > 1.0 && ax < 1.29) ? null : ROLE.paintB;
    if (row === 4 && z > 0 && ax < 0.55) return null; // destination sign
    return ROLE.paintB;
  };
  for (let i = 0; i < N; i++) {
    const p = P[i], q = P[(i + 1) % N];
    const np = [p[2], 0, p[3]], nq = [q[2], 0, q[3]];
    if (Math.abs(q[1] - p[1]) > 1) {
      // a straight side: cut at the window edges, merge equal neighbours in each row
      const right = p[0] < 0, cuts = [p[1], q[1]];
      for (const [lo, hi] of SC_WIN) cuts.push(lo, hi);
      cuts.sort((u, v) => (q[1] > p[1] ? u - v : v - u));
      for (let r = 0; r < R.length - 1; r++) {
        let start = 0;
        for (let k = 1; k <= cuts.length - 1; k++) {
          const role = sideCell(r, (cuts[k - 1] + cuts[k]) / 2, right);
          const next = k < cuts.length - 1 ? sideCell(r, (cuts[k] + cuts[k + 1]) / 2, right) : undefined;
          if (role !== next || role === null) {
            if (role !== null) wall(p[0], cuts[start], p[0], cuts[k], np, np, R[r], R[r + 1], role);
            start = k;
          }
        }
      }
      // window and door reveals across the recess: at a grazing view they keep each pillar a few pixels wide
      const xi = p[0] - np[0] * SC.inset;
      SC_WIN.forEach(([lo, hi], k) => {
        const door = right && SC_DOORS.includes(k);
        for (const [z, d] of [[lo, 1], [hi, -1]]) {
          const nz = [0, 0, d];
          quad([p[0], R[2], z], [xi, R[2], z], [xi, R[3], z], [p[0], R[3], z], nz, nz, nz, nz, ROLE.paintB);
          if (door) quad([p[0], R[1], z], [xi, R[1], z], [xi, R[2], z], [p[0], R[2], z], nz, nz, nz, nz, ROLE.paintA);
        }
      });
      continue;
    }
    // a curved end segment: rows bottom to top, equal neighbours merged
    const mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2;
    let r0 = 0;
    for (let r = 0; r < R.length - 1; r++) {
      const role = endCell(r, mx, mz);
      const next = r < R.length - 2 ? endCell(r + 1, mx, mz) : undefined;
      if (role !== next || role === null) {
        if (role !== null) wall(p[0], p[1], q[0], q[1], np, nq, R[r0], R[r + 1], role);
        r0 = r + 1;
      }
    }
  }
  // glass core behind the shell, floor to roof line, closed on top (the roof's lowest chord runs inside the outline)
  const yTop = R[R.length - 1], ins = SC.inset;
  for (let i = 0; i < N; i++) {
    const p = P[i], q = P[(i + 1) % N];
    wall(p[0], p[1], q[0], q[1], [p[2], 0, p[3]], [q[2], 0, q[3]], R[0], yTop, ROLE.glass, ins);
  }
  // fans: the floor under the body (down) and the core's lid (up)
  const fan = (y, k, up, role) => {
    for (let i = 0; i < N; i++) {
      const p = P[i], q = P[(i + 1) % N];
      const d = [0, up ? 1 : -1, 0], c = [0, y, 0];
      const u = [q[0] - q[2] * k, y, q[1] - q[3] * k], v = [p[0] - p[2] * k, y, p[1] - p[3] * k];
      // (u - c) x (v - c) has y = uz*vx - ux*vz
      if ((u[2] * v[0] - u[0] * v[2] <= 0) !== up) tri(c, u, v, d, d, d, role); else tri(c, v, u, d, d, d, role);
    }
  };
  fan(R[0], 0, false, ROLE.dark);
  fan(yTop, ins, true, ROLE.glass);
  const shell = new THREE.BufferGeometry();
  shell.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  shell.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  shell.setAttribute('role', new THREE.Float32BufferAttribute(rol, 1));
  // domed roof: rings drawn in across (to a 0.88 m crown) and along (1.3 m at each end), 0.5 m high, smooth normals
  const rings = [0, 45, 90].map((d) => (d * Math.PI) / 180);
  const rp = [];
  for (const psi of rings) {
    const sx = 1 - 0.66 * (1 - Math.cos(psi)), sz = 1 - (1.3 / (L / 2)) * (1 - Math.cos(psi)), y = R[R.length - 1] + 0.5 * Math.sin(psi);
    for (const p of P) rp.push(p[0] * sx, y, p[1] * sz);
  }
  const top = rp.length / 3;
  rp.push(0, R[R.length - 1] + 0.5, 0);
  const idx = [];
  for (let k = 0; k < rings.length - 1; k++) {
    for (let i = 0; i < N; i++) {
      const a0 = k * N + i, a1 = k * N + ((i + 1) % N), b0 = a0 + N, b1 = a1 + N;
      idx.push(a0, b1, a1, a0, b0, b1);
    }
  }
  for (let i = 0; i < N; i++) idx.push(top, (rings.length - 1) * N + ((i + 1) % N), (rings.length - 1) * N + i);
  let roof = new THREE.BufferGeometry();
  roof.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
  roof.setIndex(idx);
  // wind the roof outward whichever way the outline runs
  roof.computeVertexNormals();
  const rn = roof.attributes.normal;
  if (rn.getY(top) < 0) { idx.reverse(); roof.setIndex(idx); roof.computeVertexNormals(); }
  roof = roof.toNonIndexed();
  roof.setAttribute('role', new THREE.Float32BufferAttribute(new Float32Array(roof.attributes.position.count).fill(ROLE.paintB), 1));
  return mergeGeometries([
    shell,
    roof,
    part(0.5, 0.03, 9.0, 0, 3.52, 0, ROLE.dark), // roof walkway
    part(0.36, 0.1, 0.6, 0, 3.555, 0.2, ROLE.dark), // trolley pole base
    part(0.3, 0.3, 0.12, 0, 1.2, L / 2 - 0.03, ROLE.glass), // headlight (lit after dark with the cabin)
    part(0.08, 0.08, 6.0, 0, 4.55, -2.6, ROLE.dark, 0.345), // raised trailing shoe, 5.56 m over track
    part(W - 0.4, 0.55, 2.2, 0, 0.45, L * 0.33, ROLE.dark), // trucks
    part(W - 0.4, 0.55, 2.2, 0, 0.45, -L * 0.33, ROLE.dark)
  ]);
}
// The old box car: the base of the collision profile below
function streetcarCollisionStandIn() {
  const L = KINDS.streetcar.len, W = 2.6;
  return mergeGeometries([
    part(W, 1.1, L, 0, 1.15, 0, ROLE.paintA), // lower body
    part(W + 0.02, 1.05, L - 0.6, 0, 2.25, 0, ROLE.glass), // window band
    part(W, 0.12, L - 0.4, 0, 1.75, 0, ROLE.paintB), // belt rail under the windows
    part(W, 0.35, L - 0.2, 0, 2.95, 0, ROLE.paintB), // letterboard over them
    part(W - 0.2, 0.3, L - 0.6, 0, 3.27, 0, ROLE.roof), // roof
    part(1.2, 0.18, L * 0.55, 0, 3.5, 0, ROLE.roof), // clerestory
    part(0.08, 0.08, 6.0, 0, 4.55, -2.6, ROLE.dark, 0.345), // raised trailing shoe, 5.56 m over track
    part(W - 0.4, 0.55, 2.2, 0, 0.45, L * 0.33, ROLE.dark), // trucks
    part(W - 0.4, 0.55, 2.2, 0, 0.45, -L * 0.33, ROLE.dark)
  ]);
}
// Collision profile: the old box car's slices (length, heights and bogies unchanged), each no wider than the drawn
// body (1.30 m), and over the rounded noses cut into thin slices that follow the drawn outline from inside: a slice ends
// where the drawn half width has fallen by 4 cm and takes the narrower end's width, so nothing drawn stands more than
// 4 cm outside it (the headlight 3 cm) and no slice is wider or taller than before.
function streetcarProfile() {
  const { a, zs, b, n } = SC;
  const drawn = (z) => { const d = Math.abs(z) - zs; return d <= 0 ? a : d >= b ? 0 : a * Math.pow(1 - Math.pow(d / b, n), 1 / n); };
  const out = [];
  for (const s of sfVehicleShape(streetcarCollisionStandIn())) {
    const z0 = s.z - s.halfLengthMetres, z1 = s.z + s.halfLengthMetres;
    const piece = (lo, hi) => out.push({ ...s, z: (lo + hi) / 2, halfLengthMetres: (hi - lo) / 2,
      halfWidthMetres: Math.min(s.halfWidthMetres, drawn(lo), drawn(hi)) });
    if (Math.max(Math.abs(z0), Math.abs(z1)) <= zs) { piece(z0, z1); continue; }
    let lo = z0;
    for (let z = z0 + 0.005; z < z1; z += 0.005) {
      if (Math.abs(drawn(z) - drawn(lo)) >= 0.04) { piece(lo, z); lo = z; }
    }
    piece(lo, z1);
  }
  return out;
}
// Muni Metro two-section light-rail car: silver with a red stripe under the windows, an articulation in the middle
function buildLightRailGeometry() {
  const L = KINDS.lightrail.len, W = 2.7, S = L / 2 - 0.5;
  const parts = [];
  for (const z of [-L / 4 - 0.25, L / 4 + 0.25]) {
    parts.push(part(W, 1.15, S, 0, 1.2, z, ROLE.paintA));
    parts.push(part(W, 0.22, S, 0, 1.85, z, ROLE.paintB));
    parts.push(part(W + 0.02, 1.05, S - 0.4, 0, 2.5, z, ROLE.glass));
    parts.push(part(W, 0.4, S, 0, 3.2, z, ROLE.paintA));
    parts.push(part(W - 0.3, 0.3, S - 1, 0, 3.55, z, ROLE.roof));
  }
  parts.push(part(W - 0.3, 2.6, 1.0, 0, 1.95, 0, ROLE.dark)); // articulation bellows
  parts.push(part(.12,.1,1.85,0,4.12,.55,ROLE.dark,-.62)); // folded lower and upper pantograph arms
  parts.push(part(.09,.08,1.55,0,5.08,.61,ROLE.dark,.64));
  parts.push(part(1.6,.09,.18,0,5.55,0,ROLE.dark)); // transverse contact strip
  for (const z of [-L * 0.38, 0, L * 0.38]) parts.push(part(W - 0.5, 0.55, 2.2, 0, 0.45, z, ROLE.dark));
  return mergeGeometries(parts);
}
// Cable car: an enclosed cabin in the middle, open ends with outward benches and corner posts under one long roof,
// running boards along the sides, the grip man's lever in the middle of the open end
function buildCableCarGeometry() {
  const L = KINDS.cablecar.len, W = 2.45;
  const parts = [
    part(W, 0.3, L, 0, 0.75, 0, ROLE.paintA), // deck & side sills
    part(W + 0.5, 0.06, L - 1.2, 0, 0.5, 0, ROLE.wood), // running boards
    part(W, 1.0, 3.6, 0, 1.4, 0, ROLE.paintB), // cabin: lower panels
    part(W + 0.02, 0.9, 3.4, 0, 2.35, 0, ROLE.glass), // cabin windows
    part(W, 0.22, 3.6, 0, 2.9, 0, ROLE.paintA), // cabin letterboard
    part(W + 0.2, 0.14, L + 0.2, 0, 3.08, 0, ROLE.paintB), // roof
    part(1.4, 0.24, L - 1.6, 0, 3.27, 0, ROLE.paintB), // clerestory
    part(W + 0.24, 0.1, L + 0.24, 0, 2.98, 0, ROLE.wood) // trim under the roof (the light-blue band is paintB's edge)
  ];
  for (const sz of [-1, 1]) {
    const zEnd = sz * (L / 2 - 0.1), zMid = sz * 2.95;
    for (const sx of [-1, 1]) {
      parts.push(part(0.1, 2.2, 0.1, sx * (W / 2 - 0.08), 2.0, zEnd, ROLE.paintA)); // corner posts
      parts.push(part(0.1, 2.2, 0.1, sx * (W / 2 - 0.08), 2.0, sz * 1.85, ROLE.paintA));
      parts.push(part(0.45, 0.45, 2.0, sx * (W / 2 - 0.3), 1.12, zMid, ROLE.wood)); // outward benches
    }
    parts.push(part(W - 0.2, 0.75, 0.1, 0, 1.28, zEnd, ROLE.paintA)); // dash panel
    parts.push(part(0.06, 1.2, 0.06, 0.3, 1.5, sz * 2.0, ROLE.dark)); // grip lever
  }
  for (const z of [-L * 0.3, L * 0.3]) parts.push(part(W - 0.4, 0.5, 1.4, 0, 0.35, z, ROLE.dark)); // trucks
  return mergeGeometries(parts);
}

function createRailVehicleMaterial() {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.5, metalness: 0.2 });
  const role = attribute('role', 'float');
  const a = attribute('liveryA', 'vec3');
  const b = attribute('liveryB', 'vec3');
  const is = (r) => step(r - 0.5, role).mul(step(role, r + 0.5));
  const glass = is(ROLE.glass);
  mat.colorNode = Fn(() => {
    let c = mix(a, b, is(ROLE.paintB));
    c = mix(c, color(0x1a2430), glass);
    c = mix(c, color(0x1c1e21), is(ROLE.dark));
    c = mix(c, color(0x8d9196), is(ROLE.roof));
    c = mix(c, color(0x6b4a2e), is(ROLE.wood));
    return c;
  })();
  mat.roughnessNode = mix(float(0.55), float(0.12), glass);
  // lit cabins after dark
  mat.emissiveNode = vec3(1.0, 0.86, 0.62).mul(glass).mul(smoothstep(0.4, 1.1, cityUniforms.uInteriorGlow).mul(0.55));
  return mat;
}

function buildSFTransit(scene) {
  const group = new THREE.Group();
  group.name = 'SFTransit';
  const T = window.NYC.Terrain;
  const G = window.NYC.GradeSeparation;
  // rail height: the ground (+ a curb island's or rail median's height), or the bridge deck the line crosses
  const railY = (x, z) => {
    const g = T && T.loaded ? T.groundAt(x, z) : 0;
    const deck = G && G.floorAt ? G.floorAt(x, z, g + 12) : null;
    if (deck !== null && deck !== undefined && deck > g + 0.5) return deck;
    return g + (blockAt(x, z) ? CURB_H : 0);
  };

  // Runs (dropping a run that repeats one already kept, e.g. the S on the N's track), with their arc lengths
  const runs = [];
  for (const r of window.NYC.GEO.transit || []) {
    const P = r.pts;
    const pts = [];
    for (let i = 0; i < P.length; i += 2) pts.push([P[i], P[i + 1]]);
    const end = pts[pts.length - 1];
    if (runs.some((o) => o.kind === r.kind && Math.hypot(o.pts[0][0] - pts[0][0], o.pts[0][1] - pts[0][1]) < 30 && Math.hypot(o.end[0] - end[0], o.end[1] - end[1]) < 30)) continue;
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    runs.push({ name: r.name, kind: r.kind, pts, cum, len: cum[cum.length - 1], end, stops: r.stops, vehicles: [] });
  }
  const at = (run, s, out) => {
    s = Math.max(0, Math.min(run.len, s));
    let lo = 0, hi = run.cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (run.cum[m] <= s) lo = m; else hi = m; }
    const L = run.cum[hi] - run.cum[lo] || 1e-6;
    const t = (s - run.cum[lo]) / L;
    const [ax, az] = run.pts[lo], [bx, bz] = run.pts[hi];
    out.x = ax + (bx - ax) * t;
    out.z = az + (bz - az) * t;
    return out;
  };

  // Vehicles: spread along each run, every one at a stop or cruising
  const vehicles = [];
  let seed = 4021;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const run of runs) {
    const K = KINDS[run.kind];
    const n = Math.max(1, Math.round(run.len / K.spacing));
    for (let k = 0; k < n; k++) {
      const v = { run, K, s: (run.len * (k + rand() * 0.5)) / n, v: K.v, dwell: 0, nextStop: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, dynamicBody: {}, wrapped: false };
      v.nextStop = run.stops.findIndex((st) => st > v.s + 1);
      run.vehicles.push(v);
      vehicles.push(v);
    }
    run.vehicles.sort((p, q) => p.s - q.s);
  }

  // Meshes: one instanced mesh per kind, liveries per instance
  const material = createRailVehicleMaterial();
  const geos = { streetcar: buildStreetcarGeometry(), lightrail: buildLightRailGeometry(), cablecar: buildCableCarGeometry() };
  const profiles = {};
  for (const kind of Object.keys(KINDS)) profiles[kind] = kind === 'streetcar' ? streetcarProfile() : sfVehicleShape(geos[kind]);
  const bodyIndex = createSfDynamicBodyIndex();
  const meshes = {};
  const col = new THREE.Color();
  for (const kind of Object.keys(KINDS)) {
    const list = vehicles.filter((v) => v.K === KINDS[kind]);
    if (!list.length) continue;
    const geo = geos[kind];
    const A = new Float32Array(list.length * 3), B = new Float32Array(list.length * 3);
    list.forEach((v, i) => {
      let pair;
      if (kind === 'streetcar') pair = STREETCAR_LIVERIES[i % STREETCAR_LIVERIES.length];
      else if (kind === 'lightrail') pair = [0xc3c8cd, 0x286477];
      else pair = [0x7b1e2a, i % 4 === 3 ? 0x8fb8d8 : 0xece2c6];
      col.setHex(pair[0]).toArray(A, i * 3);
      col.setHex(pair[1]).toArray(B, i * 3);
    });
    geo.setAttribute('liveryA', new THREE.InstancedBufferAttribute(A, 3));
    geo.setAttribute('liveryB', new THREE.InstancedBufferAttribute(B, 3));
    const mesh = new THREE.InstancedMesh(geo, material, list.length);
    mesh.name = `Transit_${kind}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false; // vehicles move across the whole core
    group.add(mesh);
    meshes[kind] = { mesh, list };
  }
  scene.add(group);

  const p = { x: 0, z: 0 }, q = { x: 0, z: 0 };
  const dummy = new THREE.Object3D();
  function place(v) {
    const half = v.K.len * 0.38;
    at(v.run, v.s + half, p);
    at(v.run, v.s - half, q);
    const yf = railY(p.x, p.z), yr = railY(q.x, q.z);
    v.x = (p.x + q.x) / 2;
    v.z = (p.z + q.z) / 2;
    v.y = (yf + yr) / 2;
    v.yaw = Math.atan2(p.x - q.x, p.z - q.z);
    v.pitch = -Math.atan2(yf - yr, half * 2);
  }

  function update(dt) {
    for (const run of runs) {
      const vs = run.vehicles;
      for (let i = 0; i < vs.length; i++) {
        const v = vs[i];
        const K = v.K;
        v.wrapped = false;
        if (v.dwell > 0) { v.dwell -= dt; continue; }
        // the vehicle ahead on the run (the last one follows the first round the loop's restart)
        const lead = vs.length > 1 ? vs[(i + 1) % vs.length] : null;
        let room = Infinity;
        if (lead) room = (lead.s >= v.s ? lead.s - v.s : lead.s + run.len - v.s) - K.len - K.gap;
        const stop = v.nextStop >= 0 ? run.stops[v.nextStop] : Infinity;
        const toStop = stop - v.s;
        const brakeTo = Math.min(toStop, room);
        // the highest speed that can still stop in the distance left, capped by the cruise speed
        const vMax = Math.min(K.v, Math.sqrt(Math.max(0, 2 * K.b * Math.max(0, brakeTo))));
        v.v = v.v < vMax ? Math.min(vMax, v.v + K.a * dt) : vMax;
        v.s += v.v * dt;
        if (toStop - v.v * dt <= 0.3 && Number.isFinite(stop)) {
          v.s = stop;
          v.v = 0;
          v.dwell = K.dwell * (0.7 + 0.6 * ((v.s * 13.7) % 1));
          v.nextStop = v.nextStop + 1 < run.stops.length ? v.nextStop + 1 : -1;
        }
        if (v.s >= run.len) {
          v.s -= run.len;
          v.wrapped = true;
          v.nextStop = run.stops.findIndex((st) => st > v.s + 1);
        }
      }
      vs.sort((a, b) => a.s - b.s);
    }
    bodyIndex.begin();
    for (const v of vehicles) {
      const px = v.x, pz = v.z;
      place(v);
      // A route restart is a discontinuous stream placement, not an all-city velocity impulse.
      v.velocityX = dt > 0 && !v.wrapped ? (v.x - px) / dt : Math.sin(v.yaw) * v.v;
      v.velocityZ = dt > 0 && !v.wrapped ? (v.z - pz) / dt : Math.cos(v.yaw) * v.v;
      bodyIndex.add(writeSfVehicleBody(v.dynamicBody, profiles[v.run.kind], v.x, v.y, v.z, v.yaw, v.pitch, 0, v.velocityX, v.velocityZ));
    }
    bodyIndex.commit();
    for (const { mesh, list } of Object.values(meshes)) {
      list.forEach((v, i) => {
        dummy.position.set(v.x, v.y, v.z);
        dummy.rotation.set(v.pitch, v.yaw, 0, 'YXZ');
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
  update(0);
  console.info(`[details] transit: ${runs.length} runs, ${vehicles.length} vehicles (${Object.entries(meshes).map(([k, m]) => `${m.list.length} ${k}`).join(', ')})`);
  return { group, update, runs, vehicles, dynamicBodiesNear: bodyIndex.dynamicBodiesNear,
    bodyVersion: bodyIndex.bodyVersion, bodyQueryStats: bodyIndex.stats };
}

Object.assign(window.NYC, { buildSFTransit });
})();
