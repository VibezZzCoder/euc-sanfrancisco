// Phone memory: facets with equal sparse fields share one extras entry; every answer stays the same.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SfSupportStore } from '../js/sf-support-store.js';

const square = (x, z) => [{ x, z }, { x: x + 2, z }, { x: x + 2, z: z + 2 }, { x, z: z + 2 }];
const record = (x, extra) => ({ poly: square(x, 0), top: 1 + x / 100, surface: 'pavement', layered: false, shore: false, ...extra });

test('equal source tags and plain capabilities share one entry; other fields do not', () => {
  const caps = t => ({ feature: 'park:floor', restartsAtRest: true, transition: t });
  const symbol = Symbol('diagnostic');
  const list = [
    record(0, { source: 'site-a' }), record(4, { source: 'site-a' }), record(8, { source: 'site-b' }),
    record(12, { source: 'park', capabilities: caps(false) }), record(16, { source: 'park', capabilities: caps(false) }),
    record(20, { source: 'park', capabilities: caps(true) }),
    record(24, { source: 'site-a', detail: { nested: [1] } }), record(28, { source: 'site-a', detail: { nested: [1] } }),
    record(32, { source: 'site-a', [symbol]: 1 }), record(36, { source: 'site-a', [symbol]: 1 }),
    record(40, { source: 'n', value: -0 }), record(44, { source: 'n', value: 0 }),
  ];
  const expected = list.map(t => ({ ...t }));
  const store = new SfSupportStore([list], { cacheSize: 0 });
  const e = id => store.extras.get(id);
  assert.equal(e(0), e(1), 'same source: one entry');
  assert.notEqual(e(0), e(2));
  assert.equal(e(3), e(4), 'equal plain capabilities: one entry');
  assert.notEqual(e(3), e(5), 'a different transition is a different entry');
  assert.notEqual(e(6), e(7), 'an array value is never shared');
  assert.notEqual(e(8), e(9), 'a symbol key is never shared');
  assert.notEqual(e(10), e(11), 'signed zero is kept apart');
  for (let id = 0; id < list.length; id++) {
    const view = store.get(id), want = expected[id];
    for (const k of ['source', 'capabilities', 'detail', 'value']) assert.deepEqual(view[k], want[k], `${k} of ${id}`);
    assert.ok(Object.is(store.property(id, 'value'), want.value));
    assert.equal(store.property(id, 'source'), want.source);
  }
});
