// Light world (phone memory): a large packable addTriangles call made while a compact-support certificate is open
// registers as one packed batch holding exactly the records the ordinary path registers; everything else is unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const geometry = readFileSync(new URL('../js/sf-ride-geometry.js', import.meta.url), 'utf8');
function factory() { const window = { NYC: {} }; new Function('window', geometry)(window); return window.NYC; }
// The store captures the native factory's token verifier when it is imported (boot order), as in
// sf-compact-support-addressing.test.mjs: one shared session city, its registry emptied per test.
const previousWindow = globalThis.window, shared = factory();
globalThis.window = { NYC: shared };
const { SfSupportStore } = await import('../js/sf-support-store.js');
test.after(() => { if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow; });
function session() { for (const k of ['tops', 'solids', 'prisms']) shared.ride[k].length = 0; return shared; }
// a gently rolling grid: coplanar neighbours merge into quads, sloped cells keep planes; some faces point down
function grid(n, jsArray = false) {
  const pos = [], idx = [];
  const y = (i, j) => (i % 3 === 0 ? 0 : 0.05 * i) + 0.02 * Math.floor(j / 4);
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) pos.push(i * 1.5 + 0.25, y(i, j), j * 1.5 - 7);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const a = i * (n + 1) + j, b = a + 1, c = a + n + 1, d = c + 1;
    if ((i + j) % 17 === 5) idx.push(a, c, b); else idx.push(a, b, c); // one in 17 faces down (not registered)
    idx.push(b, d, c);
  }
  return { pos: jsArray ? pos : Float32Array.from(pos), idx: Uint32Array.from(idx) };
}
const plain = list => JSON.parse(JSON.stringify(list));

test('certificate open: a large call becomes one packed batch with the ordinary records', () => {
  for (const jsArray of [false, true]) {
    const { pos, idx } = grid(30, jsArray), options = { layered: true, shore: true, replacesTerrain: true };
    const ref = factory(); ref.RideGeometry.addTriangles(pos, idx, 'pavement', { ...options });
    const N = session(), token = N.RideGeometry.beginCompactSupport();
    N.RideGeometry.addTriangles(pos, idx, 'pavement', { ...options });
    assert.equal(N.ride.tops.length, 1); assert.equal(N.ride.tops[0].packedTops, true);
    assert.deepEqual(plain(N.RideGeometry.expandTops(N.ride.tops)), plain(ref.ride.tops), 'same records, same order');
    assert.equal(token.owns(N.ride.tops[0]), 'packed', 'certified for the compact layout');
    const grade = [], store = new SfSupportStore([N.ride.tops, token.emptyTops, grade], {}, token, grade); // as the sampler builds it
    assert.equal(store.offsets, null, 'the compact layout is kept');
    token.release();
  }
});

test('certificate open: options a batch cannot carry, and small calls, keep the ordinary path', () => {
  const { pos, idx } = grid(30), small = grid(8);
  const N = session(), token = N.RideGeometry.beginCompactSupport();
  N.RideGeometry.addTriangles(pos, idx, 'pavement', { source: 'site' });
  N.RideGeometry.addTriangles(pos, idx, 'pavement', { merge: false });
  N.RideGeometry.addTriangles(pos, idx, 'pavement', { capabilities: { feature: 'x' } });
  N.RideGeometry.addTriangles(pos, idx, 'pavement', { minReferenceY: -1 });
  N.RideGeometry.addTriangles(small.pos, small.idx, 'pavement', {});
  assert.ok(N.ride.tops.length > 5 && N.ride.tops.every(t => t.packedTops !== true));
  token.release();
});

test('no certificate (Full world, tests): addTriangles registers ordinary records as before', () => {
  const { pos, idx } = grid(30), N = factory();
  N.RideGeometry.addTriangles(pos, idx, 'pavement', { layered: true });
  assert.ok(N.ride.tops.length > 100 && N.ride.tops.every(t => t.packedTops !== true));
});
