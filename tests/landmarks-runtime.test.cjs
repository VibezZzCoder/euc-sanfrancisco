// The landmarks and bridges at runtime (P5.6), built headless (tests/helpers/landmarks-build.cjs): every Tier 1 model is
// built, every collider is finite, oriented (OBB) and bounded in height by its landmark (minY / maxY), the generated
// building masses are left out only under a modelled outline, and the Bay Bridge hands its decks to the freeway.
const assert = require('node:assert/strict');
const test = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const { buildLandmarksHeadless, available, stub } = require('./helpers/landmarks-build.cjs');

const skip = !available && 'no data';
const TIER1 = ['transamerica', 'salesforce-tower', 'ferry-building', 'coit-tower', 'city-hall', 'sutro-tower', 'palace-of-fine-arts', 'oracle-park'];

test('every Tier 1 landmark and both bridges are built', { skip }, () => {
  const { NYC } = buildLandmarksHeadless();
  const slugs = new Set(NYC.landmarkStats.map((s) => s.slug));
  for (const s of ['cable-car-turntable','hyde-turntable','taylor-turntable']) assert.ok(slugs.has(s), `${s} built`);
  for (const s of TIER1) assert.ok(slugs.has(s), `${s} built`);
  const bridges = new Set(NYC.bridgeStats.map((s) => s.name));
  assert.ok(bridges.has('golden-gate-bridge') && bridges.has('bay-bridge'));
});

test('every turntable paving collar fits entirely on the road', { skip }, () => {
  const { NYC } = buildLandmarksHeadless();
  for (const table of NYC.cableTables) {
    assert.equal(NYC.blockAt(table.x, table.z), null, table.name);
    for (const block of NYC.BLOCKS) {
      if (table.x + table.apron < block.minX || table.x - table.apron > block.maxX ||
          table.z + table.apron < block.minZ || table.z - table.apron > block.maxZ) continue;
      for (let i = 0; i < block.poly.length; i++) {
        const a = block.poly[i], b = block.poly[(i + 1) % block.poly.length];
        const dx = b.x - a.x, dz = b.z - a.z;
        const t = Math.max(0, Math.min(1, ((table.x-a.x)*dx + (table.z-a.z)*dz) / (dx*dx + dz*dz || 1)));
        assert.ok(Math.hypot(table.x-a.x-t*dx, table.z-a.z-t*dz) > table.apron, `${table.name}: kerb ${block.id}`);
      }
    }
  }
});

test('landmark and bridge colliders are finite OBBs within their landmark\'s heights', { skip }, () => {
  const { landmarks, bridges, NYC } = buildLandmarksHeadless();
  const all = [...landmarks.colliders, ...bridges.colliders];
  assert.ok(landmarks.colliders.length > 40, `${landmarks.colliders.length} landmark colliders`);
  // 09977d5 removed the old whole-deck/tower envelopes. Remaining bridge OBBs are navigation-only;
  // physical deck coverage is checked against the real registry below, not an obsolete >60 envelope count.
  assert.ok(bridges.colliders.length > 0, 'bridge navigation OBBs remain');
  assert.ok(bridges.colliders.every(c => c.rideIgnore === true), 'legacy envelopes must not block EUC riding');
  const water = NYC.Terrain.waterLevel;
  for (const c of all) {
    for (const k of ['minX', 'maxX', 'minZ', 'maxZ', 'minY', 'maxY']) assert.ok(Number.isFinite(c[k]), `collider ${k} ${c[k]}`);
    assert.ok(c.maxX > c.minX && c.maxZ > c.minZ && c.maxY > c.minY, 'collider has size');
    assert.ok(c.obb && Number.isFinite(c.obb.hx) && Number.isFinite(c.obb.cs), 'oriented');
    assert.ok(c.minY > water - 10 && c.maxY < 600, `heights ${c.minY.toFixed(1)} - ${c.maxY.toFixed(1)}`);
  }
  // the tallest reach no higher than the data says: Salesforce Tower 326 m, Sutro Tower 298 m over their ground
  const S = NYC.LANDMARK_SITES;
  for (const name of ['Salesforce Tower', 'Sutro Tower', 'Transamerica Pyramid']) {
    const s = S[name];
    const near = all.filter((c) => Math.abs((c.minX + c.maxX) / 2 - s.x) < 40 && Math.abs((c.minZ + c.maxZ) / 2 - s.z) < 40);
    assert.ok(near.length, `${name} has colliders`);
    const top = Math.max(...near.map((c) => c.maxY));
    if (name === 'Sutro Tower') {
      assert.ok(top > s.base && top < s.base + 15, 'only the closed transmitter yard owns a navigation envelope');
      continue;
    }
    assert.ok(Math.abs(top - (s.base + s.topH)) < 1, `${name} top ${top.toFixed(1)} vs ${s.base + s.topH}`);
  }
});

test('generated masses are left out under modelled outlines only', { skip }, () => {
  const { NYC } = buildLandmarksHeadless();
  const S = NYC.LANDMARK_SITES;
  for (const name of ['Transamerica Pyramid', 'Salesforce Tower', 'San Francisco City Hall', 'Oracle Park']) assert.ok(NYC.landmarkCovers(S[name].x, S[name].z), `${name} covered`);
  assert.ok(!NYC.landmarkCovers(0, 0), 'Market & Montgomery is not');
  assert.ok(!NYC.landmarkCovers(S['Ghirardelli Square'].x, S['Ghirardelli Square'].z), 'Ghirardelli keeps its buildings (a sign on them)');
});

test('registered bridge decks supply native layered support independently of navigation envelopes', { skip }, async () => {
  const { SfTerrainSampler } = await import('../js/sf-terrain-sampler.js');
  // The shared inherited fixture builds navigation records only. Build registered bridges in a separate context
  // using its decoded runtime tiled terrain, leaving its cached NYC and other consumers untouched.
  const NYC = { ...buildLandmarksHeadless().NYC, ride: undefined, RideGeometry: undefined };
  const context = vm.createContext({ window: { NYC }, console: { info() {} } });
  for (const file of ['sf-ride-geometry', 'sf-bridges']) {
    vm.runInContext(readFileSync(join(__dirname, `../js/${file}.js`), 'utf8'), context);
  }
  const bridges = NYC.buildSFBridges(stub());
  const s = new SfTerrainSampler({ city: NYC, colliders: bridges.colliders });
  const navigationOnly = new SfTerrainSampler({ terrain: NYC.Terrain, colliders: bridges.colliders });
  assert.ok(s.stats.tops > 0 && s.stats.boxes > 0 && s.stats.prisms > 0, 'decks and individual structural bodies registered');
  assert.equal(navigationOnly.colliderCount, 0, 'coarse envelopes are excluded from native collision');
  const gg = NYC.GEO.bridges.goldenGate.towers.map(t => t.c);
  const probes = [{ name: 'Golden Gate main span', x: (gg[0][0] + gg[1][0]) / 2,
    z: (gg[0][1] + gg[1][1]) / 2, y: NYC.Terrain.waterLevel + 75 }];
  const west = NYC.GEO.bridges.bayBridge.towers.map(t => t.c).sort((a, b) => a[0] - b[0]);
  for (const i of [0, 2]) {
    const x = (west[i][0] + west[i + 1][0]) / 2, z = (west[i][1] + west[i + 1][1]) / 2;
    for (const upper of [false, true]) {
      const deck = bridges.bridgeDeckAt(x, z, upper);
      assert.ok(deck?.onBridge);
      probes.push({ name: `Bay span ${i / 2 + 1} ${upper ? 'upper' : 'lower'}`, x, z, y: deck.y });
    }
  }
  for (const { name, x, z, y } of probes) {
    const ground = s.sampleGround(x, z, { normal: {} }, y);
    assert.ok(Math.abs(ground.height - y) < 0.05, `${name}: ${ground.height} vs ${y}`);
    assert.ok(ground.registered && ground.support.layered && ground.support.shore && !ground.water, `${name}: dry layered deck`);
    const bare = navigationOnly.sampleGround(x, z, { normal: {} }, y);
    assert.ok(Math.abs(bare.height - y) > 10, `${name}: navigation-only control must miss the deck`);
  }
});

test('the Bay Bridge carries the I-80 decks: upper westbound over the lower, high over the water, none off the bridge', { skip }, () => {
  const { bridges, NYC } = buildLandmarksHeadless();
  const water = NYC.Terrain.waterLevel;
  const W = NYC.GEO.bridges.bayBridge.towers.map((t) => t.c).sort((p, q) => p[0] - q[0]);
  // mid-span between the first two towers
  const x = (W[0][0] + W[1][0]) / 2, z = (W[0][1] + W[1][1]) / 2;
  const up = bridges.bridgeDeckAt(x, z, true), low = bridges.bridgeDeckAt(x, z, false);
  assert.ok(up.onBridge && low.onBridge);
  assert.ok(up.y - low.y > 8, 'upper over lower');
  assert.ok(low.y - water > 67, `lower deck ${(low.y - water).toFixed(1)} m over the water (67 m clearance below it)`);
  assert.equal(bridges.bridgeDeckAt(0, 0, true), null);
});

test('de Young frontage construction and its contact are scoped to just its own builder',()=>{
  const src=readFileSync(join(__dirname,'../js/landmarks.js'),'utf8');
  const marker='const a=[-5899.1,1991.3],b=[-5792,1894.3]';
  assert.equal(src.split(marker).length-1,1);
  const front=src.slice(src.lastIndexOf("  model('",src.indexOf(marker)),src.indexOf('return {',src.indexOf(marker)));
  assert.ok(front.startsWith("  model('de Young Museum'"));assert.match(front,/P\.box\(m,a\[0\]\+dx\*t/);
  assert.match(front,/j<=48/);assert.match(front,/for\(const t of \[\.17,\.32,\.47,\.62,\.78\]\)/);
});
