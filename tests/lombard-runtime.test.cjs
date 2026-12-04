// Lombard Street's crooked block (js/city-config.js planCrookedBlock, js/sf-lombard.js) on real pinned Three geometry
// and the committed terrain/roads, without a renderer or browser: the plan, the drawn and registered ground, the
// stairs, the solids and the owned terrain cut.
const assert = require('node:assert/strict');
const test = require('node:test');
const vm = require('node:vm');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { buildLandmarksHeadless, available } = require('./helpers/landmarks-build.cjs');

const root = join(__dirname, '..');
const skip = !available && 'no data';
const source = name => readFileSync(join(root, `js/${name}.js`), 'utf8');
let fixture;
async function build() {
  if (fixture) return fixture;
  const THREE = await import('../vendor/three/build/three.webgpu.js');
  const utils = readFileSync(join(root, 'vendor/three/examples/jsm/utils/BufferGeometryUtils.js'), 'utf8')
    .replace("from 'three'", `from '${pathToFileURL(join(root, 'vendor/three/build/three.core.js')).href}'`);
  const Addons = await import('data:text/javascript;base64,' + Buffer.from(utils).toString('base64'));
  // Reuse decoded terrain/roads only. An empty site table skips unrelated landmark models.
  const { NYC: inherited } = buildLandmarksHeadless();
  inherited.Terrain.site = null;
  const NYC = { THREE, Addons, cableTables: [], TSL: inherited.TSL, cityUniforms: inherited.cityUniforms, GEO: inherited.GEO,
    Terrain: inherited.Terrain, LANDMARK_SITES: {}, lombardPlan: inherited.lombardPlan, blockAt: inherited.blockAt, siteOwns: inherited.siteOwns,
    worldTier: 'full',
    createParkLawnMaterial: () => new THREE.MeshStandardNodeMaterial(),
    createPreWarBuildingMaterial: () => new THREE.MeshStandardNodeMaterial(),
    createCurtainWallMaterial: () => new THREE.MeshStandardNodeMaterial() };
  const context = vm.createContext({ window: { NYC }, console: { info() {}, warn() {} } });
  for (const name of ['sf-ride-geometry', 'sf-stairs', 'sf-lombard', 'landmarks']) vm.runInContext(source(name), context);
  const scene = new THREE.Scene();
  const result = NYC.buildLandmarks(scene);
  const lod = result.group.getObjectByName('Lombard LOD');
  assert.ok(lod, 'the runtime built Lombard');
  lod.updateMatrixWorld(true);
  const D = NYC.lombardDesign, P = NYC.lombardPlan;
  fixture = { THREE, NYC, lod, D, P, result };
  return fixture;
}
const meshNamed = (lod, name) => { let found = null; lod.traverse(o => { if (o.name === name) found = o; }); return found; };
function worldTriangles(mesh, THREE) {
  const g = mesh.geometry, p = g.attributes.position, idx = g.index, out = [], m = mesh.matrixWorld;
  const v = k => new THREE.Vector3().fromBufferAttribute(p, k).applyMatrix4(m);
  const n = idx ? idx.count : p.count;
  for (let i = 0; i < n; i += 3) out.push([0, 1, 2].map(j => v(idx ? idx.getX(i + j) : i + j)));
  return out;
}

test('the plan: eight hairpins of 5.5 m, the corridor between the house fronts, both intersections kept', { skip }, async () => {
  const { P } = await build();
  const apexes = P.pis.filter(p => p.apex);
  assert.equal(apexes.length, 8);
  for (const p of apexes) {
    assert.equal(p.r, 5.5);
    assert.ok(p.turn > 75 * Math.PI / 180, `hairpin turns ${(p.turn * 180 / Math.PI).toFixed(1)} deg`);
  }
  const s = P.stations.map(p => p.s);
  const swing = Math.max(...s) - Math.min(...s);
  assert.ok(swing > 9.5 && swing < 9.7, `peak-to-peak ${swing}`);
  const C = P.corridor, reach = C.half + C.kerb + C.hedge;
  assert.ok(Math.max(...s) + reach <= C.southCheek + 1e-6 && Math.min(...s) - reach >= C.northCheek - 1e-6, 'the shelf never crosses a stair cheek');
  // monotone in t (the garden strips are graphs over t)
  for (let i = 1; i < P.stations.length; i++) assert.ok(P.stations[i].t > P.stations[i - 1].t);
  assert.ok(Math.abs(P.stations[0].t) < 1e-9 && Math.abs(P.stations.at(-1).t - P.axis.length) < 1e-9);
});

test('the brick faces up, measures metres in its UVs, and is the registered support the wheel meets', { skip }, async () => {
  const { THREE, NYC, lod, D } = await build();
  const brick = meshNamed(lod, 'Lombard • brick');
  const tris = worldTriangles(brick, THREE);
  let maxSlope = 0;
  for (const [a, b, c] of tris) {
    const n = b.clone().sub(a).cross(c.clone().sub(a));
    assert.ok(n.y > 0, 'every brick triangle faces up');
    maxSlope = Math.max(maxSlope, Math.hypot(n.x, n.z) / n.y);
  }
  assert.ok(maxSlope < 0.36, `steepest brick facet ${maxSlope}`);
  const uv = brick.geometry.attributes.uv;
  let across = 0; for (let i = 0; i < uv.count; i++) across = Math.max(across, uv.getY(i));
  assert.ok(Math.abs(across - 4.2) < 1e-5, 'across UV is the 4.2 m width');
  const { SfTerrainSampler } = await import('../js/sf-terrain-sampler.js');
  const sampler = new SfTerrainSampler({ city: NYC });
  let worst = 0;
  for (let i = 0; i < tris.length; i += 7) {
    const [a, b, c] = tris[i], x = (a.x + b.x + c.x) / 3, y = (a.y + b.y + c.y) / 3, z = (a.z + b.z + c.z) / 3;
    const g = sampler.sampleGround(x, z, { normal: {} }, y + 0.3);
    assert.ok(g.registered && g.surface === 'brick', 'the native sampler selects the brick');
    worst = Math.max(worst, Math.abs(g.height - y));
  }
  assert.ok(worst < 1e-4, `brick drawn and ridden agree within ${worst}`);
  // the drawn ground answers Terrain.heightAt inside the block (cars, cameras)
  const [x, z] = D.plan.world(60, D.centreS(60));
  assert.ok(Math.abs(NYC.Terrain.heightAt(x, z) - D.groundAt(60, D.centreS(60))) < 1e-9);
});

test('crossfall at most 4%, centreline grade even, stairs smooth and monotone', { skip }, async () => {
  const { D } = await build();
  const C = D.C;
  for (let sigma = D.sigma0 + 3; sigma < D.sigma1 - 3; sigma += 0.5) {
    const i = D.st.findIndex(p => p.sigma >= sigma), p = D.st[i];
    const a = D.brick(p.sigma, -1.8, p.t - 1.8 * p.nt, p.s - 1.8 * p.ns), b = D.brick(p.sigma, 1.8, p.t + 1.8 * p.nt, p.s + 1.8 * p.ns);
    assert.ok(Math.abs(a - b) / 3.6 <= 0.04, `crossfall at sigma ${sigma}`);
  }
  for (const S of Object.values(D.stairs)) {
    let previous = Infinity, crest = Infinity;
    for (let k = 1; k + 1 < S.y.length; k++) {
      assert.ok(S.y[k] <= previous + 1e-9, 'the nosing line never rises downhill'); previous = S.y[k];
      const c = (S.y[k + 1] - 2 * S.y[k] + S.y[k - 1]) / (S.step * S.step);
      if (c < 0) crest = Math.min(crest, -1 / c);
    }
    assert.ok(crest > 9.8, `crest radius ${crest} m: no lift at 8 m/s`);
    // the ends meet each intersection's own surface
    assert.ok(Math.abs(S.nose(C.start) - S.y[0]) < 1e-9 && Math.abs(S.nose(C.end) - S.y.at(-1)) < 1e-9);
  }
});

test('stairs, rails, lamps and trees: solids as drawn; planting passes; the owned rectangle is cut and claimed', { skip }, async () => {
  const { NYC, lod, D, P } = await build();
  const prisms = NYC.ride.prisms, boxes = NYC.ride.solids;
  const rails = prisms.filter(p => p.source === 'lombard-rail');
  assert.ok(rails.length > 400, `rail solids ${rails.length}`);
  for (const r of rails) {
    for (const v of r.outer) {
      const [t, s] = P.local(v.x, v.z);
      assert.ok(t >= D.C.start - 0.5 && t <= D.C.end + 0.5 && (s < -9.6 || s > 5.2), 'rails stand on the stair cheeks');
    }
    assert.ok(r.maxY - r.minY > 1, 'rails stop a rider');
  }
  assert.equal(boxes.filter(b => b.source === 'lombard-lamp').length, 6);
  for (const name of ['Lombard • hydrangeas', 'Lombard • hydrangea heads']) assert.ok(meshNamed(lod, name)?.count > 300, name);
  assert.equal(prisms.filter(p => p.source === 'lombard-planting').length, 0, 'planting has no bodies');
  const cut = NYC.siteTerrainCuts.at(-1);
  assert.equal(cut.planes.length, 5);
  const inside = (t, s) => { const [x, z] = P.world(t, s); return cut.planes.every(q => q[0] * x + q[1] * 50 + q[2] * z + q[3] >= 0); };
  assert.ok(inside(70, 0) && inside(10, -11.7) && inside(140, 7.3) && !inside(5, 0) && !inside(70, -12) && !inside(70, 7.5));
  assert.ok(NYC.siteOwns(...P.world(70, 0)) && !NYC.siteOwns(...P.world(70, -13)));
  // the far mesh stands in for the whole site in a few hundred triangles
  assert.ok(NYC.lombardDesign && meshNamed(lod, 'Lombard • far').geometry.index.count / 3 < 1500);
});

// Plan-view coverage of a mesh's non-vertical triangles at block-frame points, through a t-binned index.
function coverage(mesh, P, THREE) {
  const tris = worldTriangles(mesh, THREE).map(([a, b, c]) => {
    const [at, as] = P.local(a.x, a.z), [bt, bs] = P.local(b.x, b.z), [ct, cs] = P.local(c.x, c.z);
    const area = (bt - at) * (cs - as) - (bs - as) * (ct - at);
    return { at, as, bt, bs, ct, cs, area, y: [a.y, b.y, c.y] };
  }).filter(t => Math.abs(t.area) > 1e-9);
  const bins = new Map(), bin = t => Math.floor(t);
  for (const tr of tris) for (let k = bin(Math.min(tr.at, tr.bt, tr.ct)); k <= bin(Math.max(tr.at, tr.bt, tr.ct)); k++) {
    if (!bins.has(k)) bins.set(k, []); bins.get(k).push(tr);
  }
  return (t, s) => {
    const hits = [];
    for (const tr of bins.get(bin(t)) || []) {
      const w0 = ((tr.bt - t) * (tr.cs - s) - (tr.bs - s) * (tr.ct - t)) / tr.area;
      const w1 = ((tr.ct - t) * (tr.as - s) - (tr.cs - s) * (tr.at - t)) / tr.area;
      const w2 = 1 - w0 - w1;
      if (w0 >= -1e-9 && w1 >= -1e-9 && w2 >= -1e-9) hits.push(w0 * tr.y[0] + w1 * tr.y[1] + w2 * tr.y[2]);
    }
    return hits;
  };
}

test('the far level tiles the whole cut rectangle exactly once and meets the near level at its edges', { skip }, async t => {
  const { THREE, lod, P } = await build();
  const C = P.corridor, far = meshNamed(lod, 'Lombard • far');
  assert.ok(far.geometry.index.count / 3 <= 1500, 'far budget');
  const hit = coverage(far, P, THREE);
  let points = 0, missing = 0, double = 0;
  for (let tt = C.start + 0.0137; tt < C.end; tt += 0.2) for (let s = C.northOuter + 0.0113; s < C.southOuter; s += 0.2) {
    const n = hit(tt, s).length; points++;
    if (n === 0) missing++; else if (n > 1) double++;
  }
  assert.equal(missing, 0, 'no uncovered point'); assert.equal(double, 0, 'no point covered twice');
  // at the rectangle's edges (5 cm inside) the far surface is near the near level's top surface
  const nearHits = ['Lombard • brick', 'Lombard • ground and stairs'].map(n => coverage(meshNamed(lod, n), P, THREE));
  const nearTop = (tt, s) => Math.max(...nearHits.flatMap(f => f(tt, s)));
  let worst = { end: 0, side: 0 }, at = {};
  const edge = (tt, s, kind) => { const f = hit(tt, s)[0], n = nearTop(tt, s); const d = Math.abs(f - n); if (d > worst[kind]) { worst[kind] = d; at[kind] = [tt, s]; } };
  for (let s = C.northOuter + 0.05; s < C.southOuter - 0.05; s += 0.1) { edge(C.start + 0.05, s, 'end'); edge(C.end - 0.05, s, 'end'); }
  for (let tt = C.start + 0.05; tt < C.end - 0.05; tt += 0.25) { edge(tt, C.northOuter + 0.05, 'side'); edge(tt, C.southOuter - 0.05, 'side'); }
  t.diagnostic(JSON.stringify({ points, missing, double, triangles: far.geometry.index.count / 3, worst, at }));
  assert.ok(worst.end < 0.05 && worst.side < 0.1, `far meets near at the edges: ${JSON.stringify(worst)}`);
});
