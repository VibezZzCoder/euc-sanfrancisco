// city-coreground: the static coarse terrain page (Full world). Full committed core + real grade cuts, Three CPU
// objects only; no renderer/browser. Proves: (1) every page cell is byte-identical to the coarse tile geometry a
// page-less terrain publishes after rebuild(); (2) along a ride plan every tile that publishes its coarse key again
// (through chunk reuse) publishes exactly its page cell, so drawing from the page never differs from the tile's own
// drawing; (3) the page draws exactly the coarse tiles the old per-tile test admits, a coarse tile's own mesh refuses,
// a finer tile's mesh is admitted by the old test; (4) the Light world builds no page and keeps the old admission.
import { optionalSourceTest } from './helpers/optional-source.mjs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { THREE, read, world, release, routes, history } from './helpers/terrain-hitch-fixture.mjs';
// The fixture's world is built from the frozen 2ff1a7c sources read from Git: skip (with the reason) without history.
const test = optionalSourceTest(history.skip);

const bytes = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
const material = () => new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

// sf-ground.js only for its page builder (addGroundPages); nothing of the ground is built.
function pageBuilder() {
  const N = { THREE, Addons: { mergeGeometries() {} }, BLOCKS: [], WATERFRONT_PIERS: [], GEO: { landmarks: {} } };
  vm.compileFunction(read('js/sf-ground.js'), ['window', 'console'], { filename: 'sf-ground.js' })({ NYC: N }, { info() {} });
  assert.equal(typeof N.addGroundPages, 'function');
  return N.addGroundPages;
}

function build({ pages, tier = 'full' }) {
  const { terrain, grade } = world();
  const N = { THREE, Terrain: terrain, GradeSeparation: grade, SHADOW_PROXY_LAYER: 3, worldTier: tier,
    DATA: { groundMask: { header: { w: 1, h: 1 }, mask: new Uint8Array([0]) } }, createTerrainMaterial: material };
  if (pages) N.addGroundPages = pageBuilder();
  vm.compileFunction(read('js/terrain-mesh.js'), ['window', 'console'], { filename: 'terrain-mesh.js' })({ NYC: N }, { info() {} });
  const mesh = N.buildTerrainMesh(new THREE.Group());
  mesh.rebuild(); // as main.js does once, after the portal carve
  return { mesh };
}
const tilesOf = f => f.mesh.group.children.filter(m => m.name === 'TerrainTile');
const leadsOf = f => f.mesh.group.children.filter(m => m.name === 'TerrainTilePage' && m.userData.groundPage);
// Page cells by tile index (cells.order is the tile's index among the TerrainTile meshes).
function cellsByTile(f) {
  const out = [];
  for (const lead of leadsOf(f)) {
    const c = lead.userData.groundPage.cells, g = lead.geometry;
    for (let k = 0; k < c.start.length; k++) out[c.order[k]] = { lead, k, owner: c.owners[k],
      position: g.attributes.position.array.subarray(c.first[k] * 3, (c.first[k] + c.size[k]) * 3),
      normal: g.attributes.normal.array.subarray(c.first[k] * 3, (c.first[k] + c.size[k]) * 3),
      index: Array.from(g.index.array.subarray(c.start[k], c.start[k] + c.count[k]), i => i - c.first[k]),
      sphere: c.spheres[k] };
  }
  return out;
}
function sameAsCell(geometry, cell, label) {
  assert.ok(bytes(geometry.attributes.position.array).equals(bytes(cell.position)), `${label}: position bytes`);
  assert.ok(bytes(geometry.attributes.normal.array).equals(bytes(cell.normal)), `${label}: normal bytes`);
  assert.deepEqual(Array.from(geometry.index.array), cell.index, `${label}: ordered triangles`);
  assert.deepEqual(cell.sphere, geometry.boundingSphere, `${label}: the old per-tile culling sphere`);
}
const pose = (x, y, z, hx = 0, hz = 1) => ({ camera: { x: x - hx * 6, y: y + 3, z: z - hz * 6 }, rider: { x, y, z } });

test('coarse page cells equal the coarse tiles of a page-less terrain, and re-coarsened tiles publish exactly their cell', t => {
  const reference = build({ pages: false }), paged = build({ pages: true });
  try {
    const refTiles = tilesOf(reference), cells = cellsByTile(paged), tiles = tilesOf(paged);
    assert.equal(cells.filter(Boolean).length, refTiles.length, 'every tile has a page cell');
    for (const lead of leadsOf(paged)) {
      assert.ok(lead.geometry.attributes.position.count <= 65536 && lead.geometry.index.array.BYTES_PER_ELEMENT === 2, '16-bit pages');
      assert.equal(lead.geometry.userData.sfStaticGeometry, true, 'page CPU copy released after upload');
    }
    refTiles.forEach((m, i) => sameAsCell(m.geometry, cells[i], `tile ${i} at start-up`));
    // Ride plan, synchronous LOD (budget 0): refine around arrivals and routes, return to far, re-coarsen.
    const r = routes();
    const plan = [pose(0, 0, 0), ...r.stockton, pose(-4010.9, 257, 3876.6, -.9, .5), pose(0, 0, 0), ...r.broadway,
      pose(-6562.9, 55, -2145.8, .3, -.97), pose(-8250, 3, 3970)];
    let finer = 0, recoarsened = 0, clock = 0;
    const wasFine = new Set();
    for (const p of plan) {
      paged.mesh.update(p.camera, clock += 1, p.rider);
      tiles.forEach((m, i) => {
        const owner = cells[i].owner, coarse = owner.key === owner.coarseKey;
        if (!coarse) { finer++; wasFine.add(i); return; }
        if (wasFine.has(i)) { recoarsened++; wasFine.delete(i); sameAsCell(m.geometry, cells[i], `tile ${i} re-coarsened`); }
      });
    }
    t.diagnostic(JSON.stringify({ tiles: tiles.length, pages: leadsOf(paged).length, finerTileStates: finer, recoarsened,
      page: paged.mesh.stats().coarsePage }));
    assert.ok(finer > 50 && recoarsened > 10, 'non-vacuous: tiles refined and came back through chunk reuse');
  } finally { release(reference); release(paged); }
});

test('the page draws exactly the coarse tiles the old per-tile test admits; finer tiles draw themselves', () => {
  const f = build({ pages: true });
  try {
    f.mesh.update({ x: -444.6, y: 35, z: -168 }, 1, { x: -444.6, y: 32, z: -173.9 }); // Stockton: a mix of levels
    const tiles = tilesOf(f), cells = cellsByTile(f), leads = leadsOf(f);
    const runsOf = lead => f.mesh.group.children.filter(m => m === lead || m.userData.sharesPipelineWith === lead);
    const coarse = tiles.map((_, i) => cells[i].owner.key === cells[i].owner.coarseKey);
    assert.ok(coarse.some(Boolean) && coarse.some(c => !c), 'non-vacuous mix of coarse and finer tiles');
    let seed = 9, checked = 0;
    const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
    for (let view = 0; view < 120; view++) {
      const camera = new THREE.PerspectiveCamera(30 + random() * 60, 0.5 + random() * 2, 0.5, 4000 + random() * 8000);
      camera.position.set(-6000 + random() * 8000, 5 + random() * 400, -3000 + random() * 8000);
      camera.lookAt(-6000 + random() * 8000, random() * 80, -3000 + random() * 8000);
      camera.updateMatrixWorld(true); camera.updateProjectionMatrix();
      const frustum = new THREE.Frustum().setFromProjectionMatrix(
        new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
      tiles.forEach((m, i) => {
        const old = frustum.intersectsObject(m);
        assert.equal(m.intersectsFrustum(frustum), old && !coarse[i], `tile ${i}: own mesh admitted only when finer`);
      });
      const drawn = new Set();
      for (const lead of leads) {
        const admitted = runsOf(lead).filter(m => m.intersectsFrustum(frustum));
        for (const m of admitted) {
          m.onBeforeRender(null, null, camera);
          assert.equal(m.count, 1);
          for (let j = m.geometry.drawRange.start; j < m.geometry.drawRange.start + m.geometry.drawRange.count; j++) drawn.add(`${lead.id}:${j}`);
        }
      }
      let expected = 0;
      tiles.forEach((m, i) => {
        if (!coarse[i] || !frustum.intersectsObject({ boundingSphere: cells[i].sphere, matrixWorld: cells[i].lead.matrixWorld })) return;
        const c = cells[i].lead.userData.groundPage.cells, k = cells[i].k;
        for (let j = c.start[k]; j < c.start[k] + c.count[k]; j++) assert.ok(drawn.has(`${cells[i].lead.id}:${j}`), 'coarse visible tile drawn');
        expected += c.count[k]; checked++;
      });
      assert.equal(drawn.size, expected, 'nothing else drawn from the page');
    }
    assert.ok(checked > 200, `non-vacuous: ${checked} coarse tile admissions`);
  } finally { release(f); }
});

test('the Light world builds no coarse page and keeps the old per-tile admission', () => {
  const f = build({ pages: true, tier: 'light' });
  try {
    assert.equal(leadsOf(f).length, 0);
    for (const m of tilesOf(f)) assert.ok(!Object.prototype.hasOwnProperty.call(m, 'intersectsFrustum'));
    assert.equal(f.mesh.stats().coarsePage.meshes, 0);
  } finally { release(f); }
});
