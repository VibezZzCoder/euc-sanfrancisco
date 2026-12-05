// Light world (phone memory): while a compact-support certificate is open, addTrianglesPacked takes its hash and edge
// tables from retained buffers instead of fresh typed arrays. The registered records must be exactly those of a
// fresh-array run (no certificate) on the same meshes, in any call order, across table growth, and when a call is
// made from inside another (it then falls back to fresh arrays).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const geometry = readFileSync(new URL('../js/sf-ride-geometry.js', import.meta.url), 'utf8');
function factory() { const window = { NYC: {} }; new Function('window', geometry)(window); return window.NYC; }
const plain = list => JSON.parse(JSON.stringify(list, (k, v) => (Object.is(v, -0) ? '-0' : v)));

// Seeded random meshes: a jittered grid (shared vertices, coplanar neighbours that merge, sloped cells, a few faces
// pointing down, repeated positions under different indices and signed zeros) of varying size.
function rng(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32); }
function mesh(seed, n) {
  const r = rng(seed), pos = [], idx = [];
  const flat = r() < 0.5;
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
    const y = flat && r() < 0.6 ? 0 : Math.round(r() * 40) / 100;
    pos.push(i === 0 && j === 0 ? -0 : i * 1.25 + seed, y, j === 0 ? -0 : j * 1.25 - seed);
  }
  // duplicate a row of positions under new indices (same x,z interned to one key)
  const dup = pos.length / 3;
  for (let j = 0; j <= n; j++) pos.push(pos[j * 3], pos[j * 3 + 1], pos[j * 3 + 2]);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const a = i === 0 && r() < 0.5 ? dup + j : i * (n + 1) + j, b = a === dup + j ? dup + j + 1 : a + 1;
    const c = i * (n + 1) + j + n + 1, d = c + 1;
    if (r() < 0.06) idx.push(a, c, b); else idx.push(a, b, c);
    idx.push(b, d, c);
  }
  return { pos: Float32Array.from(pos), idx: Uint32Array.from(idx) };
}
const sizes = [4, 40, 3, 70, 12, 55, 1, 30]; // grows past the 1,024-slot and 64-edge tables, then shrinks again

function fresh(meshes, options) {
  const N = factory();
  for (const { pos, idx } of meshes) N.RideGeometry.addTriangles(pos, idx, 'pavement', { ...options, packed: true });
  return plain(N.RideGeometry.expandTops(N.ride.tops));
}

test('pooled tables (certificate open) register exactly the fresh-array records, call after call', () => {
  const meshes = sizes.map((n, k) => mesh(k + 1, n));
  for (const options of [{}, { flipWinding: true, layered: true }, { shore: true, replacesTerrain: true }]) {
    const N = factory(), token = N.RideGeometry.beginCompactSupport();
    for (const { pos, idx } of meshes) N.RideGeometry.addTriangles(pos, idx, 'pavement', { ...options, packed: true });
    assert.deepEqual(plain(N.RideGeometry.expandTops(N.ride.tops)), fresh(meshes, options));
    token.release();
  }
});

test('automatic packing (large calls) is unchanged by the pooled tables', () => {
  const meshes = [mesh(11, 60), mesh(12, 25), mesh(13, 80)];
  const ref = factory();
  for (const { pos, idx } of meshes) ref.RideGeometry.addTriangles(pos, idx, 'pavement', { layered: true });
  const N = factory(), token = N.RideGeometry.beginCompactSupport();
  for (const { pos, idx } of meshes) N.RideGeometry.addTriangles(pos, idx, 'pavement', { layered: true });
  assert.ok(N.ride.tops.some(t => t.packedTops === true), 'some calls were packed');
  assert.deepEqual(plain(N.RideGeometry.expandTops(N.ride.tops)), plain(ref.ride.tops));
  token.release();
});

test('a call made from inside another falls back to fresh arrays; both register as without the pool', () => {
  const outer = mesh(21, 45), inner = mesh(22, 35);
  const N = factory(), token = N.RideGeometry.beginCompactSupport();
  let fired = 0;
  const options = { packed: true, get flipWinding() { // read inside the outer call, after its tables are taken
    if (!fired++) N.RideGeometry.addTriangles(inner.pos, inner.idx, 'grass', { packed: true });
    return false;
  } };
  N.RideGeometry.addTriangles(outer.pos, outer.idx, 'pavement', options);
  N.RideGeometry.addTriangles(outer.pos, outer.idx, 'pavement', { packed: true }); // the pool still works afterwards
  assert.equal(fired, 1);
  const ref = factory();
  ref.RideGeometry.addTriangles(inner.pos, inner.idx, 'grass', { packed: true }); // the inner batch registers first
  ref.RideGeometry.addTriangles(outer.pos, outer.idx, 'pavement', { packed: true });
  ref.RideGeometry.addTriangles(outer.pos, outer.idx, 'pavement', { packed: true });
  assert.deepEqual(plain(N.RideGeometry.expandTops(N.ride.tops)), plain(ref.RideGeometry.expandTops(ref.ride.tops)));
  token.release();
});

test('the pool is dropped with the certificate: later calls use fresh arrays and still match', () => {
  const m = mesh(31, 50);
  const N = factory(), token = N.RideGeometry.beginCompactSupport();
  N.RideGeometry.addTriangles(m.pos, m.idx, 'pavement', { packed: true });
  token.release();
  N.RideGeometry.addTriangles(m.pos, m.idx, 'pavement', { packed: true });
  assert.deepEqual(plain(N.RideGeometry.expandTops(N.ride.tops)), fresh([m, m], {}));
});
