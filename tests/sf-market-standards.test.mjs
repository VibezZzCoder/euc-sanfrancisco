// Market Street's Path of Gold standards on both kerbs (js/sf-street-details.js planMarketStandards), on the real
// committed road graph, blocks and terrain: how many, how far apart, and never in a lane, a median or transit island,
// or a cross street's carriageway and its crossing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import * as THREE from '../vendor/three/build/three.core.js';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');

function world() {
  const context = vm.createContext(vm.constants.DONT_CONTEXTIFY);
  context.window = { NYC: { DEBUG_ROADS: false } };
  for (const name of ['sf-geodata', 'sf-places', 'city-config', 'terrain', 'road-network']) vm.runInContext(read(`js/${name}.js`), context);
  const N = context.window.NYC;
  const { BOX } = createRequire(import.meta.url)('./helpers/geo-box.cjs');
  const buf = readFileSync(new URL(`data/terrain-${BOX}.bin`, root)), n = buf.readUInt32LE(4), header = JSON.parse(buf.subarray(8, 8 + n));
  N.Terrain.load(header, new Uint16Array(buf.buffer.slice(buf.byteOffset + 8 + n, buf.byteOffset + buf.length), 0, header.w * header.h));
  const network = N.buildRoadNetwork(N.BLOCKS.map(b => ({ ...b, block: b })), []);
  // The module itself, for its planner only (no renderer, no scene).
  const city = { THREE, Addons: { mergeGeometries: () => null }, TSL: {}, blockAt: N.blockAt };
  const ctx = vm.createContext({ window: { NYC: city }, Math, Float32Array, Uint32Array, Array, Object, Map, Set });
  vm.runInContext(read('js/sf-street-details.js'), ctx);
  return { N, network, plan: city.buildSFStreetDetails.planMarketStandards, turns: city.buildSFStreetDetails.marketJunctionClearance };
}

test('Market gets paired standards on both sidewalks about every 31 m, none in the street', () => {
  const { N, network, plan } = world();
  const onIsland = (x, z, pad = 0.5) => [[0, 0], [pad, 0], [-pad, 0], [0, pad], [0, -pad]].every(([a, b]) => {
    const k = N.blockAt(x + a, z + b); return k && !k.median;
  });
  const bikeways = N.GEO.bikeways || [];
  const spots = plan(network, { onIsland, blockAt: N.blockAt, bikeways });
  const market = network.edges.filter(e => e.name === 'MARKET ST');
  // Count: Embarcadero to 15th Street is about 4.4 km of street, two sidewalks.
  assert.ok(spots.length >= 200 && spots.length <= 300, `standards: ${spots.length}`);
  for (const side of [1, -1]) assert.ok(spots.filter(s => s.side === side).length >= 95, `side ${side}`);
  for (const s of spots) {
    // On a sidewalk, not a median or a narrow island
    assert.ok(onIsland(s.x, s.z), `not on a sidewalk at ${s.x.toFixed(1)}, ${s.z.toFixed(1)}`);
    // Outside every lane of Market (lane centre ± half a lane + 0.5 m) of every Market edge it lies beside
    for (const e of market) {
      const along = (s.x - e.sx) * e.dx + (s.z - e.sz) * e.dz;
      if (along < -2 || along > e.len + 2) continue;
      const off = (s.x - e.sx) * e.rx + (s.z - e.sz) * e.rz;
      // Bicycle stripes (fix round): 1.6 m wide, centred 1.1 or 3.2 m in from the edge's kerb line where a bikeway
      // runs along the edge; the pole (0.09 m) keeps 0.3 m clear of the stripe's edge
      for (const c of e._marketBike || []) assert.ok(Math.abs(off - c) >= 1.19,
        `in a bicycle stripe at ${s.x.toFixed(1)}, ${s.z.toFixed(1)} (offset ${off.toFixed(1)}, stripe ${c.toFixed(1)})`);
      for (const lane of e.lanes) assert.ok(Math.abs(off - lane) >= 1.74,
        `in Market's lane at ${s.x.toFixed(1)}, ${s.z.toFixed(1)} (offset ${off.toFixed(1)}, lane ${lane})`);
    }
    // Not in a cross street's carriageway or its crossing (its half width + 3.5 m, along its length)
    for (const e of network.edges) {
      if (e.name === 'MARKET ST') continue;
      const along = (s.x - e.sx) * e.dx + (s.z - e.sz) * e.dz;
      if (along < -1 || along > e.len + 1) continue;
      assert.ok(Math.abs((s.x - e.sx) * e.rx + (s.z - e.sz) * e.rz) >= e.half + 3.5, `in ${e.name} at ${s.x.toFixed(1)}, ${s.z.toFixed(1)}`);
    }
  }
  // Spacing along each side: never closer than 22 m; typically 31 m
  const ux = -Math.SQRT1_2, uz = Math.SQRT1_2, gaps = [];
  for (const side of [1, -1]) {
    const t = spots.filter(s => s.side === side).map(s => s.x * ux + s.z * uz).sort((a, b) => a - b);
    for (let i = 1; i < t.length; i++) gaps.push(t[i] - t[i - 1]);
  }
  for (const side of [1, -1]) {
    const pts = spots.filter(s => s.side === side);
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++)
      assert.ok(Math.hypot(pts[i].x - pts[j].x, pts[i].z - pts[j].z) >= 22, 'two standards closer than 22 m on one side');
  }
  gaps.sort((a, b) => a - b);
  const median = gaps[gaps.length >> 1];
  assert.ok(median >= 28 && median <= 34, `median spacing ${median.toFixed(1)} m`);
  // Existing standards are kept and nothing is added within 22 m of them on their side
  const keep = [[spots[0].x, spots[0].z]];
  const again = plan(network, { onIsland, blockAt: N.blockAt, existing: keep });
  assert.ok(!again.some(s => Math.hypot(s.x - keep[0][0], s.z - keep[0][1]) < 22 && s.side === spots[0].side));
  // A clearance callback is honoured
  const none = plan(network, { onIsland, blockAt: N.blockAt, clear: () => false });
  assert.equal(none.length, 0);
});

test('bicycle stripes on Market are known to the planner', () => {
  const { N, network, plan } = world();
  const onIsland = (x, z) => { const k = N.blockAt(x, z); return k && !k.median; };
  plan(network, { onIsland, blockAt: N.blockAt, bikeways: N.GEO.bikeways || [] });
  const striped = network.edges.filter(e => e.name === 'MARKET ST' && e._marketBike?.length);
  assert.ok(striped.length >= 10, `Market edges with a bicycle stripe: ${striped.length}`);
});

test('no Market standard stands in the body of a bus turning through a junction', () => {
  const { N, network, plan, turns } = world();
  const onIsland = (x, z, pad = 0.5) => [[0, 0], [pad, 0], [-pad, 0], [0, pad], [0, -pad]].every(([a, b]) => {
    const k = N.blockAt(x + a, z + b); return k && !k.median;
  });
  const clear = turns(network);
  // The critic's three shafts, swept by the rendered bus on a junction path (critic/night7/contact-bus.json): the
  // envelope must catch each of them
  for (const [x, z] of [[409.61, -393.02], [275.62, -259.81], [-217.83, 202.70]])
    assert.equal(clear(x, z), false, `junction envelope misses the bus contact at ${x}, ${z}`);
  const spots = plan(network, { onIsland, blockAt: N.blockAt, bikeways: N.GEO.bikeways || [] });
  for (const s of spots) assert.ok(clear(s.x, s.z), `standard in a turning bus's body at ${s.x.toFixed(1)}, ${s.z.toFixed(1)}`);
});
