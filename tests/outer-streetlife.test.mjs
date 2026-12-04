// Outer street life (lamps and kerb parking): the committed bakes as data, the provider contract and the
// fleet's wait for street tiles. The bake's own --check regenerates both files from their inputs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { streetGraph, createStreetLayer, downtown } from '../js/sf-region-streets.js';
import { readLamps, poleRing, lampFrame, LAMP_KINDS, drapePools } from '../js/sf-outer-lamps.js';
import { readOuterParking, parkingOnFor, outerParkingSites, occupied, seedOf, OUTER_ID, OUTER_PARKING_SUPPRESSED } from '../js/sf-outer-parking.js';

function binary(name) {
  const data = readFileSync(new URL(`../data/region/${name}`, import.meta.url)), offset = 8 + data.readUInt32LE(4);
  return { header: JSON.parse(data.toString('utf8', 8, offset)), offset,
    buf: data.buffer.slice(data.byteOffset, data.byteOffset + data.length) };
}
const graph = streetGraph(binary('streets.bin'));
const flat = { x0: -12000, z0: -6000, step: 8, w: 2, h: 2, heights: new Float32Array(4) };
const layer = createStreetLayer(graph, flat, [], { originX: -2584, originZ: -2892, w: 2, h: 2, cell: 2, heights: flat.heights });
const lamps = readLamps(binary('lamps.bin')), parking = readOuterParking(binary('parking-outer.bin'));
const key = (x, z) => Math.floor(x / 64) * 4096 + Math.floor(z / 64);
const core = (x, z) => x >= downtown.x0 && x <= downtown.x1 && z >= downtown.z0 && z <= downtown.z1;
const probe = new Float64Array(5);
function field(x, z) {
  const tile = layer.tile(Math.floor(x / 64), Math.floor(z / 64));
  if (!tile) return null;
  tile.sample(x, z, probe);
  return probe;
}

test('lamp bake: sorted by street tile, outside downtown, two kinds, on graph links', () => {
  assert.equal(lamps.count, binary('lamps.bin').header.count);
  assert.ok(lamps.count > 30000, `${lamps.count} lamps`);
  let previous = -Infinity;
  for (let i = 0; i < lamps.count; i++) {
    const k = key(lamps.x[i], lamps.z[i]);
    assert.ok(k >= previous); previous = k;
    assert.ok(!core(lamps.x[i], lamps.z[i]));
    assert.ok(lamps.kind[i] === 0 || lamps.kind[i] === 1);
    assert.ok(lamps.link[i] < graph.count && Math.abs(lamps.side[i]) === 1);
  }
});

test('every seventh pole stands on raised walk, wholly, clear of the kerb face, by the street layer itself', () => {
  let checked = 0;
  for (let i = 0; i < lamps.count; i += 7) {
    const x = lamps.x[i], z = lamps.z[i], r = LAMP_KINDS[lamps.kind[i]].radius;
    const f = field(x, z)?.slice();
    assert.ok(f && f[0] >= r + .15 && f[1] <= -.9 && f[2] >= .115, `lamp ${i} at ${x},${z}: ${f && [...f]}`);
    for (const p of poleRing(x, z, r)) {
      const v = field(p.x, p.z);
      assert.ok(v[0] > 0 && v[1] < 0, `lamp ${i} ring off the walk`);
    }
    // The arm reaches out over the carriageway, never back over the lot.
    const fr = lampFrame(graph, lamps, i), k = LAMP_KINDS[lamps.kind[i]];
    assert.ok(field(x + fr.ox * k.arm, z + fr.oz * k.arm)[0] <= -.2, `lamp ${i}: head not over the carriageway`);
    checked++;
  }
  assert.ok(checked > 4000);
});

test('the pole body is the drawn eight-sided pole, turned with the pole', () => {
  const yaw = .7, ring = poleRing(10, 20, .15, yaw);
  assert.equal(ring.length, 8);
  for (const [j, p] of ring.entries()) {
    // CylinderGeometry vertex j at (sin θ, cos θ)·r, then the instance's Y rotation by yaw.
    const a = j * Math.PI / 4, lx = Math.sin(a) * .15, lz = Math.cos(a) * .15;
    assert.ok(Math.abs(p.x - 10 - (lx * Math.cos(yaw) + lz * Math.sin(yaw))) < 1e-12);
    assert.ok(Math.abs(p.z - 20 - (-lx * Math.sin(yaw) + lz * Math.cos(yaw))) < 1e-12);
  }
});

test('residential kerbs away from building fronts stay dark: Twin Peaks Boulevard keeps only its lower lamps', () => {
  let summit = 0;
  for (let i = 0; i < lamps.count; i++) {
    if (graph.edge(lamps.link[i]).name !== 'TWIN PEAKS BLVD') continue;
    // The summit loop and the bare slopes round it. The houses of the north stretch begin about 230 m out.
    if (Math.hypot(lamps.x[i] + 4019.6, lamps.z[i] - 3809.4) < 220) summit++;
  }
  assert.equal(summit, 0);
});

function kerbAt(e, side, t) {
  if (!e.pinch) return side < 0 ? e.curbLeft : e.curbRight;
  const last = e.pinch.length / 2 - 1, u = Math.max(0, Math.min(last, t / e.length * last)), i = Math.min(last - 1, Math.floor(u)), f = u - i;
  const k = side < 0 ? 0 : 1;
  return Math.abs((e.pinch[2 * i + k] * (1 - f) + e.pinch[2 * i + 2 + k] * f) / 100);
}
const LEN = f => f & 4 ? 2.2 : f & 2 ? 4.45 : 5.05;

// The drawn model's plan size (js/sf-parked.js dummy scale; widest car body half-width 1.091 m).
const BODY = f => f & 4 ? [.975, .39] : f & 2 ? [2.22, 1.091] : [2.525, 1.091];
const road = v => v !== null && v[0] < 0;
// First point outward from (x, z) that is not carriageway, to 1 mm (5 cm march, then bisection); -1 if none in 3 m.
function kerbOut(x, z, nx, nz) {
  for (let d = 0; d <= 3; d += .05) {
    if (road(field(x + nx * d, z + nz * d))) continue;
    if (d === 0) return 0;
    let lo = d - .05, hi = d;
    while (hi - lo > .001) { const m = (lo + hi) / 2; if (road(field(x + nx * m, z + nz * m))) lo = m; else hi = m; }
    return hi;
  }
  return -1;
}

test('every space: the drawn model wholly on carriageway, the kerb beside it every 25 cm within 1.0-1.3 m and never under the body; daylighting', () => {
  assert.ok(parking.count > 150000, `${parking.count} spaces`);
  const nearest = new Float32Array(parking.count);
  let stations = 0;
  for (let i = 0; i < parking.count; i++) {
    const e = graph.edge(parking.link[i]), s = parking.side[i], f = parking.flags[i];
    const nx = -e.uz * s, nz = e.ux * s, [hl, hw] = BODY(f), x = parking.x[i], z = parking.z[i];
    // Four corners and both long-edge mid-points.
    for (const [al, la] of [[-hl, -hw], [0, -hw], [hl, -hw], [-hl, hw], [0, hw], [hl, hw]])
      assert.ok(road(field(x + e.ux * al + nx * la, z + e.uz * al + nz * la)), `space ${i} (${x}, ${z}): ${al},${la} off the carriageway`);
    // The kerb-side long edge over the model's whole length.
    let min = Infinity;
    for (let al = -hl; al <= hl + 1e-9; al += .25) {
      const k = kerbOut(x + e.ux * al, z + e.uz * al, nx, nz);
      assert.ok(k >= Math.max(1, hw) && k <= 1.3 + 1e-3, `space ${i} (${x}, ${z}) at ${al.toFixed(2)} m: kerb ${k.toFixed(3)} m`);
      min = Math.min(min, k); stations++;
    }
    nearest[i] = min;
    const rx = x - e.ax, rz = z - e.az, t = rx * e.ux + rz * e.uz, h = LEN(f) / 2;
    const mouth = end => Math.abs(e.crossings?.[end]) / 100 || e.half + 2.25;
    if (graph.degree[e.a] >= 3) assert.ok(t - h >= mouth(0) + 1.25 + 6 - 1e-3);
    if (graph.degree[e.b] >= 3) assert.ok(e.length - t - h >= mouth(1) + 1.25 + 6 - 1e-3);
  }
  const sorted = Float32Array.from(nearest).sort();
  console.log(`nearest kerb face beside the body: min ${sorted[0].toFixed(3)} m, median ${sorted[sorted.length >> 1].toFixed(3)} m, max ${sorted.at(-1).toFixed(3)} m over ${parking.count} spaces, ${stations} stations`);
});

// Street links by 32 m cell: the street a carriageway point belongs to is the nearest centreline.
const edgeCells = new Map();
for (let id = 0; id < graph.count; id++) {
  const e = graph.edge(id);
  for (let i = Math.floor((Math.min(e.ax, e.bx) - 20) / 32); i <= Math.floor((Math.max(e.ax, e.bx) + 20) / 32); i++)
    for (let j = Math.floor((Math.min(e.az, e.bz) - 20) / 32); j <= Math.floor((Math.max(e.az, e.bz) + 20) / 32); j++)
      (edgeCells.get(i * 8192 + j) ?? edgeCells.set(i * 8192 + j, []).get(i * 8192 + j)).push(id);
}
function streetAt(x, z) {
  let best = null, bd = Infinity;
  for (const id of edgeCells.get(Math.floor(x / 32) * 8192 + Math.floor(z / 32)) ?? []) {
    const e = graph.edge(id), vx = e.bx - e.ax, vz = e.bz - e.az;
    const t = Math.max(0, Math.min(1, ((x - e.ax) * vx + (z - e.az) * vz) / (vx * vx + vz * vz || 1)));
    const d = Math.hypot(e.ax + t * vx - x, e.az + t * vz - z);
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}
// Past a roadside kerb the drawn field stays off the carriageway for 6 m; the same street's other carriageway is
// not met within 45 m (median of a divided road). This test does not load the buildings: it reports, and allows
// only, same-street carriageway beyond 6 m behind built ground, listed by street.
function beyondKerb(e, x, z, nx, nz, from) {
  for (let d = from; d <= from + 45; d += .1) {
    const v = field(x + nx * d, z + nz * d);
    if (road(v)) return { d: d - from, same: streetAt(x + nx * d, z + nz * d)?.name === e.name };
  }
  return null;
}

test('every space parks against a roadside kerb: no carriageway again within 6 m past the kerb face (medians, traffic and channelising islands, refuges)', () => {
  const sameStreet = {};
  let checked = 0;
  for (let i = 0; i < parking.count; i++) {
    const e = graph.edge(parking.link[i]), s = parking.side[i], [hl] = BODY(parking.flags[i]);
    const nx = -e.uz * s, nz = e.ux * s;
    for (const al of [0, -hl, hl, -hl / 2, hl / 2]) {
      const px = parking.x[i] + e.ux * al, pz = parking.z[i] + e.uz * al, k = kerbOut(px, pz, nx, nz);
      const b = beyondKerb(e, px, pz, nx, nz, k + .05);
      assert.ok(!b || b.d > 6 - .05, `space ${i} (${parking.x[i]}, ${parking.z[i]}) on ${e.name}: carriageway again ${b?.d.toFixed(2)} m past the kerb`);
      if (al === 0 && b?.same) sameStreet[e.name] = (sameStreet[e.name] ?? 0) + 1;
      checked++;
    }
  }
  // Same-named carriageway 6-45 m past the kerb is allowed only behind buildings (the bake's own building test).
  console.log(`${checked} stations; same street beyond 6 m (behind buildings): ${JSON.stringify(sameStreet)}`);
});

test('the critic\'s Lincoln Way median scooter and every island lamp are gone', () => {
  for (let i = 0; i < parking.count; i++)
    assert.ok(Math.hypot(parking.x[i] + 6062.05, parking.z[i] - 2553.41) > 3, `space ${i} still at the Lincoln median`);
  let checked = 0;
  for (let i = 0; i < lamps.count; i++) {
    const e = graph.edge(lamps.link[i]), s = lamps.side[i], nx = -e.uz * s, nz = e.ux * s;
    // The pole stands 0.5-0.65 m behind the kerb face: no carriageway within 6 m of that face behind it.
    for (let d = 0; d <= 5.35; d += .1)
      assert.ok(!road(field(lamps.x[i] + nx * d, lamps.z[i] + nz * d)), `lamp ${i} (${lamps.x[i]}, ${lamps.z[i]}) on ${e.name}: island`);
    checked++;
  }
  assert.equal(checked, lamps.count);
});

test('no two spaces intersect, on any link (oriented footprints, body half-width 1.091 m)', () => {
  const cells = new Map(), rects = [];
  for (let i = 0; i < parking.count; i++) {
    const e = graph.edge(parking.link[i]), micro = parking.flags[i] & 4;
    const r = { i, x: parking.x[i], z: parking.z[i], ux: e.ux, uz: e.uz, hl: LEN(parking.flags[i]) / 2, hw: micro ? .4 : 1.091 };
    rects.push(r);
    const k = Math.floor(r.x / 8) * 8192 + Math.floor(r.z / 8);
    (cells.get(k) ?? cells.set(k, []).get(k)).push(r);
  }
  const overlap = (a, b) => {
    for (const [ux, uz] of [[a.ux, a.uz], [-a.uz, a.ux], [b.ux, b.uz], [-b.uz, b.ux]]) {
      const proj = r => Math.abs(r.ux * ux + r.uz * uz) * r.hl + Math.abs(-r.uz * ux + r.ux * uz) * r.hw;
      if (Math.abs((b.x - a.x) * ux + (b.z - a.z) * uz) >= proj(a) + proj(b)) return false;
    }
    return true;
  };
  let pairs = 0;
  for (const a of rects) {
    const cx = Math.floor(a.x / 8), cz = Math.floor(a.z / 8);
    for (let i = cx - 1; i <= cx + 1; i++) for (let j = cz - 1; j <= cz + 1; j++)
      for (const b of cells.get(i * 8192 + j) ?? []) if (b.i > a.i && overlap(a, b)) pairs++;
  }
  assert.equal(pairs, 0);
});

test('parkingOn(edgeIndex, side) is true exactly on the kerbs that have spaces; lanes remain', () => {
  const parkingOn = parkingOnFor(parking), has = new Set();
  const stripped = new Set(OUTER_PARKING_SUPPRESSED.strips.map(([i, side]) => i * 2 + (side > 0)));
  for (let i = 0; i < parking.count; i++) {
    // (a kerb strip suppressed for outer traffic, js/sf-outer-parking.js OUTER_PARKING_SUPPRESSED.strips, parks nowhere;
    // single suppressed spaces leave their kerb's flag as it is)
    if (!stripped.has(parking.link[i] * 2 + (parking.side[i] > 0))) has.add(parking.link[i] * 2 + (parking.side[i] > 0));
    const e = graph.edge(parking.link[i]), s = parking.side[i];
    const t = (parking.x[i] - e.ax) * e.ux + (parking.z[i] - e.az) * e.uz, kerb = kerbAt(e, s, t);
    // Two-way: 3 m of lane beside the cars on that side; one-way: one 3.5 m lane remains.
    if (!e.direction) assert.ok(kerb >= 5.2 - 1e-6);
    else assert.ok(kerb + kerbAt(e, -s, t) - 2.2 >= 3.5 - 1e-6);
  }
  for (let i = 0; i < graph.count; i++) for (const side of [-1, 1]) assert.equal(parkingOn(i, side), has.has(i * 2 + (side > 0)));
});

test('short spaces hold hatchbacks, gaps between garage doors scooters; occupancy by hour', () => {
  for (let i = 0; i < 5000; i++) {
    assert.equal(seedOf(i, 4) % 16, 15);
    assert.ok([9, 10, 11].includes(seedOf(i, 2) % 16));
  }
  const share = (flags, night) => { let n = 0; for (let i = 0; i < 20000; i++) n += occupied(seedOf(i, flags), flags, night); return n / 20000; };
  assert.ok(Math.abs(share(0, true) - .94) < .02 && Math.abs(share(0, false) - .80) < .02);
  assert.ok(Math.abs(share(1, true) - .55) < .02 && Math.abs(share(1, false) - .88) < .02);
  assert.ok(Math.abs(share(4, true) - .50) < .02 && Math.abs(share(4, false) - .40) < .02);
});

test('a pool is draped on exactly the triangles that receive it, never floating: walk at the walk height', () => {
  // A crowned, steep road triangle and a raised walk triangle beside it (the kerb step).
  const road = new Float32Array([0, 0, 0, 10, 1.2, 0, 0, .3, 10, 10, 1.2, 0, 10, 1.5, 10, 0, .3, 10]);
  const walk = new Float32Array([0, .45, 10, 10, 1.65, 10, 0, .45, 14, 10, 1.65, 10, 10, 1.65, 14, 0, .45, 14]);
  const paint = new Float32Array([0, .31, 0, 10, 1.51, 0, 0, .31, 10]);
  const out = drapePools([{ material: 0, positions: road }, { material: 1, positions: walk }, { material: 3, positions: paint }],
    [{ x: 5, y: 9, z: 8, r: 4 }]);
  assert.ok(out.positions.length > 0 && out.positions.length % 9 === 0);
  const plane = (tri, x, z) => { // height of the plane through a source triangle
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = tri, d = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    const u = ((x - ax) * (cz - az) - (z - az) * (cx - ax)) / -d, v = ((x - ax) * (bz - az) - (z - az) * (bx - ax)) / d;
    return ay + u * (by - ay) + v * (cy - ay);
  };
  for (let k = 0; k < out.positions.length; k += 3) {
    const x = out.positions[k], y = out.positions[k + 1], z = out.positions[k + 2];
    assert.ok(x >= 1 - 1e-5 && x <= 9 + 1e-5 && z >= 4 - 1e-5 && z <= 12 + 1e-5, 'inside the pool square');
    const sources = z > 10 + 1e-5 ? [walk.subarray(0, 9), walk.subarray(9)] : z < 10 - 1e-5 ? [road.subarray(0, 9), road.subarray(9)] : [road.subarray(9), walk.subarray(0, 9)];
    assert.ok(sources.some(t => Math.abs(plane(t, x, z) - y) < 1e-4), `vertex ${x},${y},${z} off its receiving surface`);
  }
  assert.ok(out.pools.every((v, k) => v === [5, 9, 8, 4][k % 4]));
});

test('the provider waits for its street tile, uses ids above the core, and fills kerbs by hour', () => {
  const registry = { hasSites: false, owns: () => false, ownsCNN: () => false };
  const listeners = new Set();
  const fakeLayer = { graph, registry, coreOwns: core, tileListeners: listeners };
  const p = outerParkingSites(parking, fakeLayer, () => 5);
  const [k] = parking.tiles.keys(), tx = Math.round(k / 4096), tz = k - tx * 4096;
  assert.equal(p.tileReady(k), false);
  for (const f of listeners) f(tx, tz, true);
  assert.equal(p.tileReady(k), false, 'and for the sampler');
  p.bindSampler({ sampleGround: (x, z, g) => (g.height = 5 + x * .01, g) });
  assert.equal(p.tileReady(k), true);
  assert.equal(p.tileReady(999999), true, 'a tile without outer kerbs never holds the fleet back');
  const poses = [...p.tilePoses(k)];
  assert.ok(poses.length > 0 && poses.every(q => q[0] >= OUTER_ID && p.fitSlot(q[0]) < parking.count));
  for (const q of poses) assert.ok(Math.abs(q[2] - (5 + q[1] * .01)) < 1e-3);
  for (const f of listeners) f(tx, tz, false);
  assert.equal(p.tileReady(k), false);

});

test('the parked fleet holds a tile until every provider says it is ready', async () => {
  const vm = await import('node:vm');
  const root = new URL('../', import.meta.url);
  const threeURL = new URL('vendor/three/build/three.webgpu.js', root).href;
  const THREE = await import(threeURL), TSL = await import(new URL('vendor/three/build/three.tsl.js', root));
  const source = readFileSync(new URL('vendor/three/examples/jsm/utils/BufferGeometryUtils.js', root), 'utf8')
    .replace("from 'three'", `from '${threeURL}'`);
  const Addons = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
  const city = { THREE, TSL, Addons, cityUniforms: { uInteriorGlow: TSL.uniform(0) } };
  const c = vm.createContext(vm.constants.DONT_CONTEXTIFY);
  c.window = { NYC: city };
  for (const name of ['sf-dynamic-bodies', 'actor-models']) vm.runInContext(readFileSync(new URL(`js/${name}.js`, root), 'utf8'), c);
  city.createContactShadowMaterial = () => new THREE.MeshBasicMaterial();
  const { createParkedFleet } = await import('../js/sf-parked.js');
  let ready = false;
  const id = OUTER_ID + 3, fitState = new Uint8Array(8);
  const provider = {
    tileReady: () => ready, fitState, fitSlot: v => v - OUTER_ID,
    visit(x, z, r, night, fn) { const d2 = (x - 20) ** 2 + (z - 20) ** 2; if (d2 <= r * r) fn(id, 20, 10, 20, 0, 0, 0, 0, d2); },
    *tilePoses(k) { if (k === 0) yield [id, 20, 10, 20, 0, 0, 0, 0]; },
  };
  const fleet = createParkedFleet(city, new THREE.Scene(), [provider]);
  fleet.bindSampler({ sampleGround: (x, z, g) => (g.height = 10, g), isStaticVolumeClear: () => true });
  const bodies = () => { const out = []; fleet.dynamicBodiesNear(20, 20, 5, out); return out.length; };
  for (let i = 0; i < 40; i++) fleet.update({ x: 20, z: 20 }, 'midday');
  assert.equal(bodies(), 0);
  assert.equal(fitState[3], 0, 'nothing was fitted before the ground existed');
  ready = true;
  for (let i = 0; i < 40; i++) fleet.update({ x: 20.01 * (i % 2), z: 20 }, 'midday');
  assert.equal(bodies(), 1);
  assert.equal(fitState[3], 1);
});
