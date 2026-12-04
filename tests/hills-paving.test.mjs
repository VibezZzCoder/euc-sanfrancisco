import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

const aliases = { 'three/webgpu': 'three.webgpu.js', 'three/tsl': 'three.tsl.js' };
registerHooks({ resolve(id, context, next) {
  return aliases[id] ? { url: new URL(`../vendor/three/build/${aliases[id]}`, import.meta.url).href, shortCircuit: true } : next(id, context);
} });
const THREE = await import('three/webgpu');
const { buildPaving, readPaving, rectKeep, rectOutside } = await import('../js/sf-hills-paving.js');
const { lightHeight } = await import('../js/sf-light-terrain.js');
const { hillsPlan } = await import('../js/sf-hills-plan.js');

function bin(path) {
  const source = readFileSync(new URL(path, import.meta.url));
  const offset = 8 + source.readUInt32LE(4);
  return { header: JSON.parse(source.toString('utf8', 8, offset)), offset,
    buf: source.buffer.slice(source.byteOffset, source.byteOffset + source.length) };
}

// A rough grid with the game's anti-diagonal split; every drawn paving vertex must lie
// in the plane of the terrain triangle that holds it, every triangle must face up.
function grid(x0, z0, step, w, h, seed) {
  const heights = new Float64Array(w * h);
  for (let i = 0; i < heights.length; i++) heights[i] = 20 + 3 * Math.sin(i * 1.7 + seed) + (i % w) * .08;
  return { x0, z0, step, w, h, heights };
}
function area2(points) {
  let a = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) a += points[j][0] * points[i][1] - points[i][0] * points[j][1];
  return Math.abs(a) / 2;
}

test('paving pieces are clipped into terrain triangles, coplanar, facing up, with the polygon area', () => {
  const g = grid(-40, -40, 8, 12, 12, .3);
  const ring = new Float32Array([-21.3, -17.2, 13.9, -19.4, 17.1, 6.6, 2.2, 15.8, -18.8, 9.1, -8.5, -3.3]);
  const paving = { parts: [{ site: 's', name: 'concrete', ring }] };
  const parent = new THREE.Group();
  const mesh = buildPaving(parent, paving, 's', [{ grid: g, keep: [] }], 'test');
  const pos = mesh.geometry.attributes.position.array;
  let area = 0;
  for (let i = 0; i < pos.length; i += 9) {
    const a = [pos[i], pos[i + 2]], b = [pos[i + 3], pos[i + 5]], c = [pos[i + 6], pos[i + 8]];
    const ny = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
    assert.ok(ny >= -1e-9, 'triangle faces up');
    area += Math.abs(ny) / 2;
    for (let k = 0; k < 9; k += 3) {
      const x = pos[i + k], y = pos[i + k + 1], z = pos[i + k + 2];
      // Float32 storage: within a millimetre of the exact plane.
      assert.ok(Math.abs(y - lightHeight(g, x, z)) < 1e-3, `vertex in its terrain plane (${x}, ${z})`);
    }
  }
  const poly = []; for (let i = 0; i < ring.length; i += 2) poly.push([ring[i], ring[i + 1]]);
  assert.ok(Math.abs(area - area2(poly)) < 1e-2 * area2(poly), `area ${area} vs ${area2(poly)}`);
});

test('a fine survey rectangle and its outside bands partition a polygon without overlap', () => {
  const coarse = grid(-80, -80, 8, 22, 22, 1.1), fine = grid(-20, -20, 4, 11, 11, 2.3);
  const rect = { x0: -20, z0: -20, x1: 20, z1: 20 };
  const ring = new Float32Array([-35, -31, 33, -30, 36, 29, -31, 34]);
  const paving = { parts: [{ site: 's', name: 'asphalt', ring }] };
  const grids = [{ grid: fine, keep: rectKeep(rect) }, ...rectOutside(rect).map(keep => ({ grid: coarse, keep }))];
  const mesh = buildPaving(new THREE.Group(), paving, 's', grids, 'split');
  const pos = mesh.geometry.attributes.position.array;
  let area = 0;
  for (let i = 0; i < pos.length; i += 9) {
    const a = [pos[i], pos[i + 2]], b = [pos[i + 3], pos[i + 5]], c = [pos[i + 6], pos[i + 8]];
    area += Math.abs((b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1])) / 2;
    const cx = (a[0] + b[0] + c[0]) / 3, cz = (a[1] + b[1] + c[1]) / 3;
    const inside = cx > rect.x0 && cx < rect.x1 && cz > rect.z0 && cz < rect.z1;
    const y = (pos[i + 1] + pos[i + 4] + pos[i + 7]) / 3;
    assert.ok(Math.abs(y - lightHeight(inside ? fine : coarse, cx, cz)) < 1e-3, 'drawn on the grid that owns it');
  }
  const poly = []; for (let i = 0; i < ring.length; i += 2) poly.push([ring[i], ring[i + 1]]);
  assert.ok(Math.abs(area - area2(poly)) < 1e-2 * area2(poly));
});

test('committed paving data parses and covers every site and class', () => {
  const paving = readPaving(bin('../data/patches/hills-paving.bin'));
  const sites = new Set(paving.parts.map(p => p.site));
  assert.deepEqual([...sites].sort(), ['alamo', 'north', 'south']);
  for (const name of ['asphalt', 'concrete', 'tennis', 'line', 'basketball', 'rubberBlue', 'sand'])
    assert.ok(paving.parts.some(p => p.name === name), name);
  assert.ok(hillsPlan.south.stairs.length === 2 && hillsPlan.north.stairs.length === 1);
});
