// Hilltops (js/sf-hilltops.js, city-openground): solids equal what is drawn, nothing solid on a path, the Twin Peaks
// trails and summit arrivals stay clear, ground pieces lie in the 8 m ground's own triangles and face up, the phone
// world's thinner groves, ?hilltops=0, and the construction-static flag. CPU only, on a synthetic hill field.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const aliases = { 'three/webgpu': 'three.webgpu.js', 'three/tsl': 'three.tsl.js' };
registerHooks({ resolve(id, context, next) {
  return aliases[id] ? { url: new URL(`../vendor/three/build/${aliases[id]}`, import.meta.url).href, shortCircuit: true } : next(id, context);
} });
const THREE = await import('three/webgpu');
const { buildHilltops, hilltopTrees, REPLACED_BUILDINGS } = await import('../js/sf-hilltops.js');
const { HILLTOPS } = await import('../js/sf-hilltops-plan.js');
const { routes } = await import('../js/sf-twin-peaks-field.js');
const { lightHeight } = await import('../js/sf-light-terrain.js');

// An 8 m field with a dome on every hill (heights about the real ones), split along the game's anti-diagonal.
const grid = { x0: -6400, z0: 2200, step: 8, w: 721, h: 476 };
grid.heights = new Float32Array(grid.w * grid.h);
const domes = Object.values(HILLTOPS).map(h => h.centre);
for (let j = 0; j < grid.h; j++) for (let i = 0; i < grid.w; i++) {
  const x = grid.x0 + i * grid.step, z = grid.z0 + j * grid.step;
  let y = 30 + 4 * Math.sin(x * .013) * Math.cos(z * .011);
  for (const [cx, cz] of domes) y += 150 * Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (2 * 120 ** 2));
  grid.heights[j * grid.w + i] = y;
}
const groundAt = (x, z) => lightHeight(grid, x, z);

function build({ light = false, search = '' } = {}) {
  globalThis.location = { search };
  const prisms = [], scene = new THREE.Scene();
  const city = { DATA: { fullRegion: { city: grid } }, Terrain: { groundAt },
    RideGeometry: { addPrism: (ring, minY, maxY, options) => { prisms.push({ ring, minY, maxY, source: options?.source }); return {}; } } };
  const result = buildHilltops(scene, city, light);
  return { result, prisms, scene };
}
const meshesOf = (scene, test) => { const out = []; scene.traverse(o => { if (o.isMesh && test(o)) out.push(o); }); return out; };
function inside(ring, x, z) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c;
  }
  return c;
}
const segDist = (px, pz, [ax, az], [bx, bz]) => {
  const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1e-9, t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L));
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
};
const lineDist = (x, z, line) => Math.min(...line.slice(1).map((b, i) => segDist(x, z, line[i], b)));

test('every drawn solid face within reach lies inside a registered solid, and every solid is built from drawn corners', () => {
  const { scene, prisms } = build();
  assert.ok(prisms.length > 60, `${prisms.length} solids`);
  let checked = 0;
  for (const mesh of meshesOf(scene, m => m.name.endsWith(' solids') || (/• \w+$/.test(m.name) && !m.name.includes('far')))) {
    const p = mesh.geometry.attributes.position.array, o = mesh.parent.parent.position, n = mesh.geometry.attributes.normal.array;
    for (let k = 0; k < p.length; k += 3) {
      const x = p[k] + o.x, y = p[k + 1] + o.y, z = p[k + 2] + o.z;
      // ground pieces (upward normals in the ground's plane) and decoration out of reach are not solids
      if (Math.abs(y - groundAt(x, z)) < .02 && n[k + 1] > .5) continue;
      if (y > groundAt(x, z) + 4) continue;
      checked++;
      assert.ok(prisms.some(s => y >= s.minY - .01 && y <= s.maxY + .01 && (inside(s.ring, x, z) || s.ring.some(([rx, rz]) => Math.hypot(rx - x, rz - z) < .01)
        || Math.min(...s.ring.map((a, i) => segDist(x, z, a, s.ring[(i + 1) % s.ring.length]))) < .01)), `drawn vertex ${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)} (${mesh.name}) is outside every solid`);
    }
  }
  assert.ok(checked > 1000, `${checked} drawn vertices checked`);
  // each solid's corners are drawn vertices (foot rings and waist rings), so no solid reaches past what is drawn
  const drawn = new Set();
  for (const mesh of meshesOf(scene, () => true)) {
    const p = mesh.geometry.attributes.position.array, o = mesh.parent.parent.position;
    for (let k = 0; k < p.length; k += 3) drawn.add(`${Math.round((p[k] + o.x) * 100)},${Math.round((p[k + 2] + o.z) * 100)}`);
  }
  const near = (x, z) => [-1, 0, 1].some(a => [-1, 0, 1].some(b => drawn.has(`${Math.round(x * 100) + a},${Math.round(z * 100) + b}`)));
  for (const s of prisms) for (const [x, z] of s.ring) assert.ok(near(x, z), `solid corner ${x.toFixed(2)},${z.toFixed(2)} (${s.source}) is not a drawn corner`);
});

test('no solid stands on a fitted path, a Twin Peaks trail or a summit arrival', () => {
  const { prisms } = build();
  for (const [id, hill] of Object.entries(HILLTOPS)) {
    const mine = prisms.filter(s => s.ring.every(([x, z]) => Math.hypot(x - hill.centre[0], z - hill.centre[1]) < 400));
    for (const s of mine) for (const [x, z] of s.ring) {
      if (hill.path) assert.ok(lineDist(x, z, hill.path) > hill.width / 2 + .3, `${id}: ${s.source} corner on the path`);
      for (const p of hill.path ?? []) assert.ok(!inside(s.ring, ...p), `${id}: path point inside ${s.source}`);
    }
  }
  const peaks = prisms.filter(s => s.ring.every(([x, z]) => Math.hypot(x + 4008, z - 4024) < 160));
  assert.equal(peaks.length, HILLTOPS.twinpeaks.rocks.length * 2, 'two solids per small Twin Peaks outcrop');
  for (const s of peaks) for (const [x, z] of s.ring) {
    for (const [name, width, points] of routes) assert.ok(lineDist(x, z, points) > width / 2 + .5, `Twin Peaks rock on ${name}`);
    for (const [sx, sz] of [[-3992, 3928], [-4024, 4120]]) assert.ok(Math.hypot(x - sx, z - sz) > 3, 'Twin Peaks rock at a summit arrival');
  }
});

test('ground pieces lie in the 8 m ground triangles and face up; LOD levels; static flags; far landmarks only', () => {
  const { scene, result } = build();
  const lods = []; scene.traverse(o => { if (o.isLOD) lods.push(o); });
  assert.equal(lods.length, Object.keys(HILLTOPS).length);
  for (const lod of lods) {
    assert.equal(lod.userData.viewLOD, true);
    assert.deepEqual(lod.levels.map(l => l.distance), [0, 480, 3000]);
  }
  for (const mesh of meshesOf(scene, m => m.name.endsWith(' ground'))) {
    const p = mesh.geometry.attributes.position.array, o = mesh.parent.parent.position;
    for (let k = 0; k < p.length; k += 9) {
      const v = [0, 3, 6].map(d => [p[k + d] + o.x, p[k + d + 1] + o.y, p[k + d + 2] + o.z]);
      for (const [x, y, z] of v) assert.ok(Math.abs(y - groundAt(x, z)) < 2e-3, `ground piece off the ground by ${(y - groundAt(x, z)).toFixed(4)} m`);
      const ux = v[1][0] - v[0][0], uz = v[1][2] - v[0][2], wx = v[2][0] - v[0][0], wz = v[2][2] - v[0][2];
      assert.ok(uz * wx - ux * wz > -1e-6, 'ground piece faces down');
    }
  }
  scene.traverse(o => { if (o.isMesh) { assert.equal(o.geometry.userData.sfStaticGeometry, true); assert.ok(o.geometry.boundingBox); } });
  assert.ok(result.stats.davidson.farTriangles > 0 && result.stats.bernal.farTriangles > 0 && result.stats.corona.farTriangles > 0);
  assert.equal(result.stats.grandview.farTriangles, 0);
  assert.deepEqual(REPLACED_BUILDINGS, [73240]);
});

test('phone world: one mesh per hill, no shadow casting, no Davidson floor, half the large groves; ?hilltops=0 builds nothing', () => {
  const full = build(), light = build({ light: true });
  light.scene.traverse(o => { if (o.isLOD) assert.ok(o.levels[0].object.children.length <= 1, `${o.name}: one mesh`); });
  meshesOf(light.scene, () => true).forEach(m => assert.equal(m.castShadow, false));
  assert.ok(light.result.stats.davidson.groundTriangles < full.result.stats.davidson.groundTriangles / 2, 'woods floor is Full only');
  globalThis.location = { search: '' };
  const fullTrees = hilltopTrees(false), lightTrees = hilltopTrees(true);
  assert.equal(fullTrees.length, Object.values(HILLTOPS).reduce((n, h) => n + h.trees.length, 0));
  assert.ok(lightTrees.length < fullTrees.length && lightTrees.length >= fullTrees.length / 2 - 2);
  assert.ok(fullTrees.every(t => Array.isArray(t.center) && t.height > 5 && [0, 1, 2].includes(t.species)));
  const off = build({ search: '?hilltops=0' });
  assert.equal(off.result, null); assert.equal(off.prisms.length, 0);
  assert.deepEqual(hilltopTrees(false), []);
  globalThis.location = { search: '' };
});
