// Outer street lamps (Full tier only). Positions come from data/region/lamps.bin
// (tools/build-outer-streetlife.mjs: placed by rule along the regional street graph, each pole
// checked against the street layer's own walk/kerb classification). References:
// photographs not distributed with the game (photos 001-004: cobra heads on mast arms from wooden utility
// poles on residential blocks, grey steel standards on the arterials; 006-007: the night grid).
//
// - Poles are registered regional prisms (packed, support:false) from the same eight corners
//   that are drawn (rotated with the pole), before the sampler handoff: the wheel hits what it sees.
// - Near: the lamps of the published street tiles (7×7 × 64 m round the rider) as two
//   instanced pole meshes and one head mesh, refilled only when a street tile is published or
//   dropped, standing at the sampler's finished pavement height.
// - Pools: draped on the street layer's own published triangles (carriageway, walk, kerb faces,
//   repairs), clipped to each pool's square, one draw; a radial falloff in the shader. They lie on the
//   surface that receives them and continue onto the walk at the walk's height.
// - Far: every street lamp in the city, downtown included, as one point draw (major, arterial and
//   residential classes), so the city reads as warm lines and dots from a height.
// - Near heads and pools fade out exactly as the far dots fade in (NEAR_FULL..NEAR_ZERO, one distance
//   function), and are gone before a street tile can drop (192 m at the earliest). No shadows anywhere.

// Kinds. Dimensions are estimates from the photos (no survey of SF poles): metres above the walk.
export const LAMP_KINDS = [
  // Residential: a weathered wooden utility pole with a cross-arm, the cobra head on a short arm.
  { name: 'wood', pool: 15, radius: .15, height: 10.4, armY: 7.75, arm: 1.75, headY: 7.95, color: 0x5d5044 },
  // Arterial: a grey steel standard with a long mast arm.
  { name: 'steel', pool: 14, radius: .12, height: 8.9, armY: 8.55, arm: 2.6, headY: 8.75, color: 0x8a8f92 },
];
export const NEAR_FULL = 100, NEAR_ZERO = 180;
const TILE = 64;
const tileKey = (tx, tz) => tx * 4096 + tz;

export function readLamps({ header, buf, offset }) {
  if (header.format !== 'sf-outer-lamps' || header.version !== 1 || header.stride !== 12 ||
      buf.byteLength - offset !== header.count * 12) throw Error('Invalid outer lamp data');
  const n = header.count, view = new DataView(buf, offset);
  const x = new Float32Array(n), z = new Float32Array(n), link = new Uint16Array(n);
  const kind = new Uint8Array(n), side = new Int8Array(n), tiles = new Map();
  for (let i = 0; i < n; i++) {
    const o = i * 12;
    x[i] = view.getFloat32(o, true); z[i] = view.getFloat32(o + 4, true);
    link[i] = view.getUint16(o + 8, true); kind[i] = view.getUint8(o + 10); side[i] = view.getInt8(o + 11);
    const k = tileKey(Math.floor(x[i] / TILE), Math.floor(z[i] / TILE));
    const range = tiles.get(k);
    if (range) range[1] = i + 1; else tiles.set(k, [i, i + 1]);
  }
  return { count: n, x, z, link, kind, side, tiles };
}

// The arm points from the pole out over the carriageway (toward the link's centreline).
export function lampFrame(graph, lamps, i) {
  const e = graph.edge(lamps.link[i]), s = lamps.side[i];
  const ox = e.uz * s, oz = -e.ux * s; // unit vector from the kerb side back toward the road
  return { ox, oz, yaw: Math.atan2(ox, oz) };
}

// The eight vertices of THREE.CylinderGeometry(r, r, h, 8), (sin θ, cos θ) at θ = jπ/4, after the
// instance's rotation by `yaw` about +Y: (sin(θ + yaw), cos(θ + yaw)).
export function poleRing(x, z, r, yaw = 0) {
  return Array.from({ length: 8 }, (_, j) => ({ x: x + Math.sin(j * Math.PI / 4 + yaw) * r, z: z + Math.cos(j * Math.PI / 4 + yaw) * r }));
}

// Major streets read as continuous lines from a height: DataSF classes 2-3 outside downtown.
export const majorLink = e => e.roadClass >= 2 && e.roadClass <= 3;
// Downtown lamp heads by the street they light (the road network's nearest edge): Market and streets 20 m or
// wider between kerbs are major, 14 m or wider arterial, the rest residential.
export function downtownClass(edge) {
  if (!edge) return 0;
  if (edge.name === 'MARKET ST' || edge.half >= 10) return 2;
  return edge.half >= 7 ? 1 : 0;
}

// Clip a triangle (flat xyz) to an axis-aligned square in XZ; returns a convex polygon as [x,y,z] points.
function clipSquare(tri, x0, z0, x1, z1) {
  let poly = [[tri[0], tri[1], tri[2]], [tri[3], tri[4], tri[5]], [tri[6], tri[7], tri[8]]];
  for (const [axis, bound, keepAbove] of [[0, x0, true], [0, x1, false], [2, z0, true], [2, z1, false]]) {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      const dp = keepAbove ? p[axis] - bound : bound - p[axis], dq = keepAbove ? q[axis] - bound : bound - q[axis];
      if (dp >= 0) out.push(p);
      if ((dp < 0) !== (dq < 0)) { const t = dp / (dp - dq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]); }
    }
    poly = out;
    if (poly.length < 3) return null;
  }
  return poly;
}
// The street layer parts a pool lies on: 0 carriageway, 1 walk, 2 kerb tops and faces, 5 repairs.
// Paint (3, 4) is an unlit basic material and keeps its own colour; lawn (6) is not street.
const RECEIVERS = new Set([0, 1, 2, 5]);
// Pool triangles for one published tile: every receiving triangle of the tile clipped to each pool square.
// Output: positions (xyz) and the pool each vertex belongs to (head x, head y, head z, radius).
export function drapePools(parts, pools) {
  const pos = [], pool = [];
  for (const part of parts) {
    if (!RECEIVERS.has(part.material)) continue;
    const p = part.positions;
    for (let k = 0; k < p.length; k += 9) {
      const minX = Math.min(p[k], p[k + 3], p[k + 6]), maxX = Math.max(p[k], p[k + 3], p[k + 6]);
      const minZ = Math.min(p[k + 2], p[k + 5], p[k + 8]), maxZ = Math.max(p[k + 2], p[k + 5], p[k + 8]);
      for (const q of pools) {
        if (maxX <= q.x - q.r || minX >= q.x + q.r || maxZ <= q.z - q.r || minZ >= q.z + q.r) continue;
        const poly = clipSquare(p.subarray(k, k + 9), q.x - q.r, q.z - q.r, q.x + q.r, q.z + q.r);
        if (!poly) continue;
        for (let i = 1; i + 1 < poly.length; i++) for (const v of [poly[0], poly[i], poly[i + 1]]) {
          pos.push(v[0], v[1], v[2]); pool.push(q.x, q.y, q.z, q.r);
        }
      }
    }
  }
  return { positions: new Float32Array(pos), pools: new Float32Array(pool) };
}

// Far arterial glow: chains of major links (same name through a node, the straightest continuation), sampled
// every 8 m at ground height, then simplified (3D, Douglas-Peucker) with a tolerance raised until the city fits
// `maxQuads` quads. Each chain is a list of [x, y, z, half-width]. Deterministic, construction only.
export function majorChains(graph, heightAt, keep, extra = [], maxQuads = 2000) {
  const at = new Map(), used = new Uint8Array(graph.count), chains = [];
  const links = [];
  for (let i = 0; i < graph.count; i++) {
    const e = graph.edge(i);
    if (e.footway || !majorLink(e) || !keep(e)) continue;
    links.push(i);
    for (const n of [e.a, e.b]) (at.get(n) ?? at.set(n, []).get(n)).push(i);
  }
  const point = (e, end) => end ? [e.bx, e.bz] : [e.ax, e.az];
  for (const start of links) {
    if (used[start]) continue;
    used[start] = 1;
    let e = graph.edge(start), line = [[e.ax, e.az, e.half], [e.bx, e.bz, e.half]];
    for (const forward of [true, false]) {
      let node = forward ? e.b : e.a, prev = e, dir = forward ? [e.ux, e.uz] : [-e.ux, -e.uz];
      for (;;) {
        let best = null, score = .85;
        for (const id of at.get(node) ?? []) {
          if (used[id]) continue;
          const f = graph.edge(id), out = f.a === node ? [f.ux, f.uz] : [-f.ux, -f.uz];
          const s = out[0] * dir[0] + out[1] * dir[1] + (f.name === prev.name ? .1 : 0);
          if (s > score) { score = s; best = id; }
        }
        if (best === null) break;
        used[best] = 1;
        const f = graph.edge(best), fromA = f.a === node, next = point(f, fromA);
        if (forward) line.push([next[0], next[1], f.half]); else line.unshift([next[0], next[1], f.half]);
        node = fromA ? f.b : f.a; prev = f; dir = fromA ? [f.ux, f.uz] : [-f.ux, -f.uz];
      }
    }
    chains.push(line);
  }
  chains.push(...extra);
  // Densify on the terrain.
  const dense = chains.map(line => {
    const out = [];
    for (let i = 0; i + 1 < line.length; i++) {
      const [ax, az, ah] = line[i], [bx, bz, bh] = line[i + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 8));
      for (let k = 0; k < n; k++) { const t = k / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t; out.push([x, heightAt(x, z), z, ah + (bh - ah) * t]); }
    }
    const [x, z, h] = line.at(-1); out.push([x, heightAt(x, z), z, h]);
    return out;
  });
  function simplify(pts, tol) {
    const keepIt = new Uint8Array(pts.length); keepIt[0] = keepIt[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop(); let worst = -1, wd = tol;
      const [ax, ay, az] = pts[a], [bx, by, bz] = pts[b], L = Math.hypot(bx - ax, by - ay, bz - az) || 1e-9;
      for (let i = a + 1; i < b; i++) {
        const [px, py, pz] = pts[i], t = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay) + (pz - az) * (bz - az)) / (L * L)));
        const d = Math.hypot(px - ax - t * (bx - ax), (py - ay - t * (by - ay)) * 3, pz - az - t * (bz - az)); // vertical counts 3×
        if (d > wd) { wd = d; worst = i; }
      }
      if (worst >= 0) { keepIt[worst] = 1; stack.push([a, worst], [worst, b]); }
    }
    return pts.filter((_, i) => keepIt[i]);
  }
  let tol = 1.5, out;
  for (;;) {
    out = dense.map(p => simplify(p, tol));
    if (out.reduce((n, p) => n + p.length - 1, 0) <= maxQuads || tol > 200) break;
    tol *= 1.25;
  }
  return { chains: out, tolerance: tol };
}

export function buildOuterLamps(scene, city, data) {
  const { THREE } = city, { mergeGeometries } = city.Addons;
  const { color, mix, smoothstep, positionWorld, cameraPosition, distance, float, vec2, vec3, attribute, length, pow,
    clamp, uniform, positionLocal, vertexIndex, select } = city.TSL;
  const layer = data.streets, graph = layer.graph, lamps = readLamps(data.lamps);
  delete data.lamps;
  const registry = layer.registry, ride = city.RideGeometry;
  const alive = new Uint8Array(lamps.count), baseY = new Float32Array(lamps.count).fill(NaN);
  let bodies = 0;
  // Bodies: before the sampler exists. Ground from the regional terrain; the prism reaches a
  // metre below it so survey patches and site ground (within ±0.5 m) stay inside it.
  for (let i = 0; i < lamps.count; i++) {
    const x = lamps.x[i], z = lamps.z[i];
    if (layer.coreOwns(x, z) || registry.hasSites && (registry.owns(x, z) ||
        registry.ownsCNN(graph.edge(lamps.link[i]).cnn))) continue;
    alive[i] = 1;
    const k = LAMP_KINDS[lamps.kind[i]], g = city.Terrain.groundAt(x, z);
    ride?.addRegionalPrism(poleRing(x, z, k.radius, lampFrame(graph, lamps, i).yaw), g - 1, g + .15 + k.height, { support: false });
    bodies++;
  }

  const group = new THREE.Group();
  group.name = 'SFOuterLamps';
  scene.add(group);
  // Pole, arm and (wood) cross-arm in the pole's frame: +Y up, the arm toward +Z.
  function poleGeometry(k) {
    const parts = [new THREE.CylinderGeometry(k.radius, k.radius, k.height, 8).translate(0, k.height / 2, 0)];
    const arm = new THREE.CylinderGeometry(.045, .055, k.arm, 6).rotateX(Math.PI / 2 - .1)
      .translate(0, k.armY + Math.sin(.1) * k.arm / 2, k.arm / 2);
    parts.push(arm);
    if (k.name === 'wood') {
      parts.push(new THREE.BoxGeometry(2.4, .1, .1).translate(0, k.height - .45, .16));
      parts.push(new THREE.BoxGeometry(1.6, .09, .09).translate(0, k.height - 1.35, .16));
    } else {
      // A short bracket under the mast arm, as on the Judah standards (photo 004).
      parts.push(new THREE.CylinderGeometry(.035, .035, 1.1, 5).rotateX(Math.PI / 4).translate(0, k.armY - .38, .38));
    }
    return mergeGeometries(parts.map(g => g.toNonIndexed()));
  }
  const glow = city.cityUniforms.uInteriorGlow;
  // The near/far handoff: 1 near the camera, 0 from NEAR_ZERO; the far dots use exactly 1 minus this.
  const nearWeight = d => float(1).sub(smoothstep(NEAR_FULL, NEAR_ZERO, d));
  const headMaterial = new THREE.MeshBasicNodeMaterial();
  headMaterial.colorNode = mix(color(0x8f918c), color(0xffe3bd).mul(2.1),
    smoothstep(0.4, 1.1, glow).mul(nearWeight(distance(positionWorld, cameraPosition))));
  // The downtown cobra head (sf-street-details.js), a little smaller: a glowing half-ellipsoid along the arm.
  const headGeometry = new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(.26, .15, .55);
  const meshes = LAMP_KINDS.map(k => {
    const mesh = new THREE.InstancedMesh(poleGeometry(k),
      new THREE.MeshStandardNodeMaterial({ color: k.color, roughness: k.name === 'wood' ? .9 : .5, metalness: k.name === 'wood' ? 0 : .5 }), 256);
    mesh.name = `Outer lamp poles (${k.name})`;
    return mesh;
  });
  const heads = new THREE.InstancedMesh(headGeometry, headMaterial, 512);
  heads.name = 'Outer lamp heads';
  for (const mesh of [...meshes, heads]) {
    mesh.castShadow = false; mesh.receiveShadow = true;
    mesh.userData.noShadow = true; mesh.userData.dynamicInstances = true;
    mesh.frustumCulled = false; mesh.count = 1; // one parked instance so the start-up precompile sees it
    mesh.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, -500, 0));
    group.add(mesh);
  }

  // ---- Pools draped on the street layer's triangles ----
  // Its own variant of the park pool material (same additive blend and SSR pass-through): the shared downtown
  // pool material is not touched. Pulled forward over its own receiving triangle (the road uses offset -1);
  // road paint (-4, 12 mm higher) stays in front. One more pipeline, compiled in the start-up warm-up.
  const poolMaterial = city.createParkLampPoolMaterial();
  const P = attribute('lampPool', 'vec4');
  const across = length(positionWorld.xz.sub(vec2(P.x, P.z))).div(P.w);
  const falloff = pow(clamp(float(1).sub(across), 0, 1), 2.2);
  // Night look (js/night-look.js; uLookPools is 0 in Current): the same small bright core and warm, wider shoulder
  // as the core city's street standards.
  const inside = clamp(float(1).sub(across.mul(across)), 0, 1);
  // (fix round: softer core and shoulder so the pavement texture still reads under the brightest part)
  const lookPool = color(0xffb878).mul(inside.mul(inside).mul(.17)).add(color(0xffd6a8).mul(pow(clamp(float(1).sub(across), 0, 1), 4).mul(.28)));
  const poolNear = nearWeight(distance(vec3(P.x, P.y, P.z), cameraPosition)), poolNight = smoothstep(0.35, 1.3, glow);
  poolMaterial.colorNode = mix(color(0xffcf9a).mul(falloff.mul(poolNight).mul(.32).mul(poolNear)),
    lookPool.mul(poolNight).mul(poolNear), city.cityUniforms.uLookPools);
  poolMaterial.polygonOffset = true; poolMaterial.polygonOffsetFactor = -4; poolMaterial.polygonOffsetUnits = -4;
  const poolGeometry = new THREE.BufferGeometry();
  const placeholder = () => {
    poolGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, -500, 0, 1, -500, 0, 0, -500, 1]), 3));
    poolGeometry.setAttribute('lampPool', new THREE.BufferAttribute(new Float32Array([0, -500, 0, 1, 0, -500, 0, 1, 0, -500, 0, 1]), 4));
  };
  placeholder();
  const poolMesh = new THREE.Mesh(poolGeometry, poolMaterial);
  poolMesh.name = 'Outer lamp pools';
  poolMesh.frustumCulled = false; poolMesh.userData.noShadow = true; poolMesh.renderOrder = 997;
  poolMesh.visible = false; poolMesh.userData.empty = true;
  group.add(poolMesh);
  // Pools that reach a tile: lamps of that tile and its eight neighbours (a pool is at most 15 m across a seam).
  function poolsFor(tx, tz) {
    const out = [], x0 = tx * TILE, z0 = tz * TILE;
    for (let a = tx - 1; a <= tx + 1; a++) for (let b = tz - 1; b <= tz + 1; b++) {
      const range = lamps.tiles.get(tileKey(a, b));
      if (!range) continue;
      for (let i = range[0]; i < range[1]; i++) {
        if (!alive[i]) continue;
        const k = LAMP_KINDS[lamps.kind[i]], f = lampFrame(graph, lamps, i);
        const x = lamps.x[i] + f.ox * k.arm, z = lamps.z[i] + f.oz * k.arm;
        if (x + k.pool <= x0 || x - k.pool >= x0 + TILE || z + k.pool <= z0 || z - k.pool >= z0 + TILE) continue;
        out.push({ x, z, r: k.pool, y: city.Terrain.groundAt(lamps.x[i], lamps.z[i]) + .15 + k.headY });
      }
    }
    return out;
  }
  const draped = new Map(), waiting = new Map();
  layer.pendingStreetLife = () => waiting.size;
  let poolsDirty = false;
  function rebuildPools() {
    let n = 0;
    for (const t of draped.values()) n += t.positions.length;
    if (!n) { placeholder(); poolMesh.userData.empty = true; return; }
    const position = new Float32Array(n), pool = new Float32Array(n / 3 * 4);
    let o = 0, q = 0;
    for (const t of draped.values()) { position.set(t.positions, o); pool.set(t.pools, q); o += t.positions.length; q += t.pools.length; }
    poolGeometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    poolGeometry.setAttribute('lampPool', new THREE.BufferAttribute(pool, 4));
    poolMesh.userData.empty = false;
  }

  // ---- Far points: every street lamp in the city at its head ----
  // Order in the buffer: major lamps (25 points each), arterial (9), residential (4); the shader tells the classes
  // apart by vertex index (no attribute). Spread in pixels across the view; each point's light is weighted so a
  // major lamp is a bright warm core with a faint 5×5 halo, an arterial a 3×3 dot, a residential a dim 2×2 dot
  // within about 1.5 km and a single pixel beyond.
  const heads3 = [[], [], []]; // residential, arterial, major
  for (let i = 0; i < lamps.count; i++) {
    if (!alive[i]) continue;
    const k = LAMP_KINDS[lamps.kind[i]], f = lampFrame(graph, lamps, i), e = graph.edge(lamps.link[i]);
    const cls = lamps.kind[i] === 1 ? (majorLink(e) ? 2 : 1) : 0;
    heads3[cls].push(lamps.x[i] + f.ox * k.arm, city.Terrain.groundAt(lamps.x[i], lamps.z[i]) + .15 + k.headY, lamps.z[i] + f.oz * k.arm);
  }
  const farCount = (heads3[0].length + heads3[1].length + heads3[2].length) / 3;
  const viewRight = uniform(new THREE.Vector3(1, 0, 0)), viewUp = uniform(new THREE.Vector3(0, 1, 0));
  const pixelAngle = uniform(.0012), majorEnd = uniform(0), arterialEnd = uniform(0);
  const index = vertexIndex.toFloat(), range = distance(positionLocal, cameraPosition);
  const major = index.lessThan(majorEnd), arterial = index.lessThan(arterialEnd);
  const nearby = float(1).sub(smoothstep(1200, 1800, range));
  const m25 = index.mod(25), a9 = index.sub(majorEnd).mod(9), r4 = index.sub(arterialEnd).mod(4);
  const cx = select(major, m25.mod(5).sub(2), select(arterial, a9.mod(3).sub(1), r4.mod(2).sub(.5)));
  const cy = select(major, m25.div(5).floor().sub(2), select(arterial, a9.div(3).floor().sub(1), r4.div(2).floor().sub(.5)));
  const spread = select(major, float(1), select(arterial, float(1), nearby));
  // Light per point: the centre carries the core, the ring a fraction (a halo), so that a lamp's sum is bright
  // and its footprint large at long range without a hard square.
  const ring = cx.abs().max(cy.abs());
  const weight = select(major, select(ring.lessThan(.5), 3.4, select(ring.lessThan(1.5), .9, .28)),
    select(arterial, select(ring.lessThan(.5), 2.2, .55), nearby.mul(.25).add(.6)));
  const pointMaterial = new THREE.PointsNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  pointMaterial.positionNode = positionLocal.add(viewRight.mul(cx).add(viewUp.mul(cy)).mul(spread.mul(range).mul(pixelAngle)));
  const night = smoothstep(0.4, 1.1, glow);
  const farWeight = float(1).sub(nearWeight(range));
  // The pools' own warm tint (0xffcf9a family), saturated a little so it stays amber after tone mapping.
  pointMaterial.colorNode = color(0xffb46a).mul(night.mul(weight));
  pointMaterial.opacityNode = farWeight.mul(night);
  const pointGeometry = new THREE.BufferGeometry();
  const points = new THREE.Points(pointGeometry, pointMaterial);
  points.name = 'Street lamp points';
  points.userData.noShadow = true;
  points.frustumCulled = false;
  group.add(points);
  // Far arterial glow (second far draw): faint warm strips over the major streets, depth-tested, nothing within
  // 450 m. 5 m above the ground so that the coarse distant terrain LOD (which can sit above the street) does not
  // bury them; at that range 5 m cannot be seen.
  // Front faces only (a double-sided transparent mesh is submitted twice); the quads are wound to face up.
  const stripMaterial = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const acrossStrip = attribute('stripAcross', 'float');
  stripMaterial.colorNode = color(0xffb46a).mul(pow(float(1).sub(acrossStrip.abs()), 1.5).mul(.3).mul(night)
    .mul(smoothstep(450, 900, distance(positionWorld, cameraPosition))));
  const stripGeometry = new THREE.BufferGeometry();
  stripGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9).fill(-500), 3));
  stripGeometry.setAttribute('stripAcross', new THREE.BufferAttribute(new Float32Array(3), 1));
  const strips = new THREE.Mesh(stripGeometry, stripMaterial);
  strips.name = 'Major street glow';
  strips.frustumCulled = false; strips.userData.noShadow = true;
  group.add(strips);
  // Heights are taken here, at region construction (main.js later builds the street details with the terrain's
  // patches switched off, when groundAt does not answer for the outer city). Market joins later as plain segments.
  const outerChains = majorChains(graph, (x, z) => city.Terrain.groundAt(x, z) + 5,
    e => !layer.coreOwns((e.ax + e.bx) / 2, (e.az + e.bz) / 2) && !(registry.hasSites && registry.ownsCNN(e.cnn)), [], 1900);
  let stripStats = { quads: 0, tolerance: 0 };
  function setStrips(extraLines) {
    const chains = [...outerChains.chains, ...extraLines], tolerance = outerChains.tolerance;
    const pos = [], across = [];
    for (const line of chains) for (let i = 0; i + 1 < line.length; i++) {
      const [ax, ay, az, ah] = line[i], [bx, by, bz, bh] = line[i + 1], L = Math.hypot(bx - ax, bz - az) || 1;
      const nx = -(bz - az) / L, nz = (bx - ax) / L, wa = ah * 1.3, wb = bh * 1.3;
      const A = [ax + nx * wa, ay, az + nz * wa], B = [ax - nx * wa, ay, az - nz * wa], C = [bx + nx * wb, by, bz + nz * wb], D = [bx - nx * wb, by, bz - nz * wb];
      for (const [v, s] of [[A, 1], [C, 1], [B, -1], [C, 1], [D, -1], [B, -1]]) { pos.push(...v); across.push(s); }
    }
    stripGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    stripGeometry.setAttribute('stripAcross', new THREE.BufferAttribute(new Float32Array(across), 1));
    stripStats = { quads: pos.length / 18, tolerance: +tolerance.toFixed(2) };
  }
  const counts = { major: 0, arterial: 0, residential: 0 };
  function setFarPoints(extra = [[], [], []]) {
    const lists = [[...heads3[2], ...extra[2]], [...heads3[1], ...extra[1]], [...heads3[0], ...extra[0]]];
    const per = [25, 9, 4], n = lists.map(l => l.length / 3);
    const cluster = new Float32Array((n[0] * 25 + n[1] * 9 + n[2] * 4) * 3);
    let o = 0;
    lists.forEach((list, c) => {
      for (let i = 0; i < n[c]; i++) for (let k = 0; k < per[c]; k++, o += 3) {
        cluster[o] = list[i * 3]; cluster[o + 1] = list[i * 3 + 1]; cluster[o + 2] = list[i * 3 + 2];
      }
    });
    pointGeometry.setAttribute('position', new THREE.BufferAttribute(cluster, 3));
    pointGeometry.computeBoundingSphere();
    majorEnd.value = n[0] * 25; arterialEnd.value = n[0] * 25 + n[1] * 9;
    counts.major = n[0]; counts.arterial = n[1]; counts.residential = n[2];
    return n[0] + n[1] + n[2];
  }
  let farTotal = setFarPoints();

  // Near instances and pools follow the street tiles' publication.
  const active = new Set();
  let sampler = null, dirty = false, lit = null;
  layer.tileListeners?.add((tx, tz, on, parts) => {
    const k = tileKey(tx, tz);
    if (on) { active.add(k); if (parts) waiting.set(k, { tx, tz, parts }); }
    else { active.delete(k); waiting.delete(k); if (draped.delete(k)) poolsDirty = true; }
    dirty = true;
  });
  const probe = { normal: {} }, matrix = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  function ground(x, z, expected) {
    sampler.sampleGround(x, z, probe, expected);
    return probe.height;
  }
  function refill() {
    const n = [0, 0];
    let h = 0;
    for (const k of active) {
      const range = lamps.tiles.get(k);
      if (!range) continue;
      for (let i = range[0]; i < range[1]; i++) {
        if (!alive[i]) continue;
        const x = lamps.x[i], z = lamps.z[i], kind = LAMP_KINDS[lamps.kind[i]], f = lampFrame(graph, lamps, i);
        if (Number.isNaN(baseY[i])) baseY[i] = ground(x, z, city.Terrain.groundAt(x, z) + .5);
        const y = baseY[i], mesh = meshes[lamps.kind[i]];
        if (n[lamps.kind[i]] >= mesh.instanceMatrix.count || h >= heads.instanceMatrix.count) continue;
        q.setFromAxisAngle(up, f.yaw);
        mesh.setMatrixAt(n[lamps.kind[i]]++, matrix.compose(pos.set(x, y, z), q, one));
        heads.setMatrixAt(h++, matrix.compose(pos.set(x + f.ox * kind.arm, y + kind.headY, z + f.oz * kind.arm), q, one));
      }
    }
    // An empty instanced mesh still costs a submitted draw: hide it instead.
    meshes.forEach((mesh, i) => { mesh.count = n[i]; mesh.visible = n[i] > 0; mesh.instanceMatrix.needsUpdate = true; });
    heads.count = h; heads.visible = h > 0; heads.instanceMatrix.needsUpdate = true;
  }
  return {
    group, bodies, get count() { return farTotal; },
    // Night-only objects the start-up shader warm-up must see (their first use must not compile).
    warmup: [poolMesh, points, strips],
    bindSampler(s) { sampler = s; dirty = true; },
    // Downtown's lamps (sf-street-details.js) join the far point draw, classified by the street they light, so
    // the night grid has no edge at the downtown rectangle and Market reads as a line from Twin Peaks.
    addDowntownLamps(scene, network) {
      const extra = [[], [], []], cells = new Map();
      for (const e of network?.edges ?? []) for (let t = 0; t <= e.len; t += 8) {
        const k = Math.floor((e.sx + e.dx * t) / 16) * 8192 + Math.floor((e.sz + e.dz * t) / 16);
        (cells.get(k) ?? cells.set(k, new Set()).get(k)).add(e);
      }
      const nearest = (x, z) => {
        let best = null, bd = Infinity;
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const e of cells.get((Math.floor(x / 16) + a) * 8192 + Math.floor(z / 16) + b) ?? []) {
          const t = Math.max(0, Math.min(e.len, (x - e.sx) * e.dx + (z - e.sz) * e.dz));
          const d = Math.hypot(x - e.sx - e.dx * t, z - e.sz - e.dz * t) - e.half;
          if (d < bd) { bd = d; best = e; }
        }
        return best;
      };
      scene.traverse(mesh => {
        if (mesh.name !== 'LampHeads' && mesh.name !== 'MarketLampGlobes' || !mesh.isInstancedMesh) return;
        const a = mesh.instanceMatrix.array;
        for (let i = 0; i < mesh.count; i++) {
          const x = a[i * 16 + 12], y = a[i * 16 + 13], z = a[i * 16 + 14];
          extra[mesh.name === 'MarketLampGlobes' ? 2 : downtownClass(nearest(x, z))].push(x, y, z);
        }
      });
      farTotal = setFarPoints(extra);
      heads3.length = 0; // the point buffer now owns the positions
      // Market's glow strips from the downtown road network (one per undirected edge).
      const market = [], seen = new Set();
      for (const e of network?.edges ?? []) {
        if (e.name !== 'MARKET ST') continue;
        const ex = e.sx + e.dx * e.len, ez = e.sz + e.dz * e.len;
        const key = [e.sx, e.sz, ex, ez].map(v => Math.round(v)).sort((a, b) => a - b).join(',');
        if (seen.has(key)) continue;
        seen.add(key);
        market.push([[e.sx, city.Terrain.groundAt(e.sx, e.sz) + 5, e.sz, e.half], [ex, city.Terrain.groundAt(ex, ez) + 5, ez, e.half]]);
      }
      setStrips(market);
      return { major: extra[2].length / 3, arterial: extra[1].length / 3, residential: extra[0].length / 3 };
    },
    update(hour, camera, pixelsHigh) {
      const night = hour === 'twilight' || hour === 'midnight';
      if (night !== lit) { lit = night; points.visible = night; strips.visible = night; }
      if (night && camera) {
        camera.updateMatrixWorld();
        viewRight.value.setFromMatrixColumn(camera.matrixWorld, 0);
        viewUp.value.setFromMatrixColumn(camera.matrixWorld, 1);
        if (pixelsHigh > 0) pixelAngle.value = 2 * Math.tan(camera.fov * Math.PI / 360) / pixelsHigh;
      }
      // Drape newly published tiles within about 4 ms per frame (at least one tile).
      const deadline = performance.now() + 4;
      for (const [k, t] of waiting) {
        waiting.delete(k);
        if (!active.has(k)) continue;
        const pools = poolsFor(t.tx, t.tz);
        if (pools.length) { draped.set(k, drapePools(t.parts, pools)); poolsDirty = true; }
        if (performance.now() >= deadline) break;
      }
      if (poolsDirty) { poolsDirty = false; rebuildPools(); }
      poolMesh.visible = night && !poolMesh.userData.empty;
      if (dirty && sampler) { dirty = false; refill(); }
    },
    stats: () => {
      let poolTriangles = 0;
      for (const t of draped.values()) poolTriangles += t.positions.length / 9;
      return { lamps: farCount, farPoints: farTotal, classes: { ...counts }, bodies, near: meshes.map(m => m.count),
        heads: heads.count, tiles: active.size, drapedTiles: draped.size, poolTriangles, strips: { ...stripStats } };
    },
  };
}
