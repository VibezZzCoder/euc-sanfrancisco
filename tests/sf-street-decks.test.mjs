// Street decks (js/sf-street-decks.js, the deck levels of js/sf-region-streets.js): the generated table, the
// street layer's contract with a deck registered (top / deck / level beneath by referenceY), answers outside
// every outline identical to the street as baked, a continuous deck surface over the open span, flush joins,
// and the deck support over Islais Creek. Builds the real Full street layer from the committed data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadStreets, endJoin } from '../tools/build-street-decks.mjs';
import { STREET_DECKS, deckPlan, deckStructure, deckLinks, deckFills, deckArms } from '../js/sf-street-decks.js';
import { DECK_CLEARED_BUILDINGS } from '../js/sf-street-decks-table.js';
import { createStreetLayer, DECK_REACH } from '../js/sf-region-streets.js';

const ctx = loadStreets();
const bare = ctx.layer, base = (x, z) => bare.baseHeight(x, z);
const planOf = spec => deckPlan(spec, deckLinks(spec, ctx.graph), base, spec.pair ? deckLinks({ ...spec.pair, id: spec.id }, ctx.graph) : null);
const register = (layer, spec) => {
  const plan = planOf(spec), structure = deckStructure(plan, base), arms = deckArms(ctx.graph, plan, structure);
  layer.registerDeck({ id: spec.id, edges: [...plan.edges, ...arms], junctions: arms.length ? [plan.at(plan.s0), plan.at(plan.s1)] : false,
    ring: plan.ring, fills: deckFills(plan, structure), heightAt: plan.heightAt, widths: plan.edgeWidths });
  return { plan, structure };
};
const inRing = (ring, x, z) => { let hit = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i], [c, d] = ring[j];
  if ((b > z) !== (d > z) && x < a + (c - a) * (z - b) / (d - b)) hit = !hit; } return hit; };
const query = (layer, x, z, referenceY) => { const out = { height: base(x, z), plane: { y: base(x, z), dx: 0, dz: 0 }, surface: 'pavement' };
  layer.apply(x, z, out, undefined, referenceY); return out; };
const pick = id => STREET_DECKS.find(s => s.id === id);

test('the table: unique ids, ends at the street, displaced buildings listed by ordinal', () => {
  assert.equal(new Set(STREET_DECKS.map(s => s.id)).size, STREET_DECKS.length);
  assert.ok(STREET_DECKS.length >= 26);
  for (const s of STREET_DECKS) {
    assert.equal(s.profile[0][1], 'ground', s.id); assert.equal(s.profile.at(-1)[1], 'ground', s.id);
    assert.ok(s.links.length >= 1 && s.cnn.length === s.links.length, s.id);
  }
  assert.ok(DECK_CLEARED_BUILDINGS.every(Number.isInteger));
  assert.deepEqual([...DECK_CLEARED_BUILDINGS].sort((a, b) => a - b), STREET_DECKS.flatMap(s => (s.clearBuildings ?? []).map(([o]) => o)).sort((a, b) => a - b));
});

// A single span (20th St), a divided road over a street (San Jose Ave over Bosworth St), a trimmed divided
// deck (Lincoln Way), the bascule over water (3rd St).
for (const id of ['20th-street-oc', 'san-jose-avenue-bosworth', 'lincoln-way-sunset', 'third-street-islais']) {
  test(`${id}: top, deck and level beneath by referenceY; identical answers outside the outline`, () => {
    const layer = createStreetLayer(ctx.graph, ctx.grid, ctx.surveys), { plan, structure } = register(layer, pick(id));
    // Inside: the deck's own carriageway at mid-span.
    const t = (structure.a0 + structure.a1) / 2, s = plan.sideAt(t), q = (s[0] + Math.min(s[1], s[0] + 8)) / 2, [x, z] = plan.point(t, q);
    const deckY = plan.heightAt(x, z);
    const top = query(layer, x, z), onDeck = query(layer, x, z, deckY + .1);
    assert.ok(Math.abs(top.height - deckY) < .05, `top ${top.height} deck ${deckY}`);
    assert.ok(Math.abs(onDeck.height - deckY) < .05, `on the deck ${onDeck.height} deck ${deckY}`);
    // A body well below (DECK_REACH and more): not the deck.
    const under = query(layer, x, z, deckY - DECK_REACH - 1);
    assert.ok(under.height < deckY - DECK_REACH, `beneath ${under.height} deck ${deckY}`);
    // Outside the outline (its box and 40 m around, every 3 m): exactly the street as baked.
    const xs = plan.ring.map(p => p[0]), zs = plan.ring.map(p => p[1]);
    let compared = 0;
    for (let px = Math.min(...xs) - 40; px <= Math.max(...xs) + 40; px += 3) for (let pz = Math.min(...zs) - 40; pz <= Math.max(...zs) + 40; pz += 3) {
      if (inRing(plan.ring, px, pz)) continue;
      for (const ref of [undefined, base(px, pz) + .3]) assert.deepEqual(query(layer, px, pz, ref), query(bare, px, pz, ref), `${px},${pz}`);
      compared++;
    }
    assert.ok(compared > 500);
  });
}

test('every deck: the drawn surface over the open span is the deck, joins at both ends flush on the carriageway', () => {
  for (const spec of STREET_DECKS.filter(s => ['20th-street-oc', 'lincoln-way-sunset', 'san-jose-avenue-bosworth', 'sloat-boulevard-sunset'].includes(s.id))) {
    const layer = createStreetLayer(ctx.graph, ctx.grid, ctx.surveys), { plan, structure } = register(layer, spec);
    const cache = new Map(), geo = (x, z) => { const k = Math.floor(x / 64) + ',' + Math.floor(z / 64);
      if (!cache.has(k)) cache.set(k, layer.tile(Math.floor(x / 64), Math.floor(z / 64))?.geometry() ?? []); return cache.get(k); };
    const drawn = (x, z) => { let best = null; for (const tri of geo(x, z)) { if (!tri) continue; for (let k = 0; k < tri.length; k += 9) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = tri.slice(k, k + 9), d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz); if (Math.abs(d) < 1e-12) continue;
      const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d, l3 = 1 - l1 - l2;
      if (l1 < -1e-9 || l2 < -1e-9 || l3 < -1e-9) continue; const y = l1 * ay + l2 * by + l3 * cy; if (best === null || y > best) best = y; } } return best; };
    for (let t = structure.a0 + 1; t <= structure.a1 - 1; t += 3) {
      // Inside the end blends the deck follows rough ground (never below it) and the 2 m triangulation is the
      // surface; compare where the deck is its profile.
      if (plan.weight(t) < 1) continue;
      const s = plan.sideAt(t);
      for (let q = s[0] + .5; q <= s[1] - .5; q += 2) {
        const [x, z] = plan.point(t, q), m = plan.median(t);
        if (m && q >= m[0] && q <= m[1]) continue; // the median top is a deck piece, not street drawing
        if (Math.abs(plan.frame.locate(x, z)[0] - t) > .5) continue;
        const got = drawn(x, z), want = plan.heightAt(x, z);
        assert.ok(got !== null && got >= want - .05, `${spec.id} t ${t.toFixed(1)} q ${q.toFixed(1)}: drawn ${got} deck ${want.toFixed(2)}`);
      }
    }
    for (const end of [0, 1]) { const j = endJoin(ctx, spec, end, { road: true }); assert.ok(j < .02, `${spec.id} end ${end}: ${j}`); }
  }
});

test('Islais Creek: applyDeck answers on the 3rd St deck for a body at deck height, and nowhere over open water', () => {
  const layer = createStreetLayer(ctx.graph, ctx.grid, ctx.surveys), { plan, structure } = register(layer, pick('third-street-islais'));
  const t = (structure.a0 + structure.a1) / 2, s = plan.sideAt(t), [x, z] = plan.point(t, (s[0] + s[1]) / 2 + 2), deckY = plan.heightAt(x, z);
  const out = { height: -4, plane: null };
  assert.equal(layer.applyDeck(x, z, out, deckY + .1), true);
  assert.ok(Math.abs(out.height - deckY) < .05, `${out.height} ${deckY}`);
  assert.equal(layer.applyDeck(x, z, { height: -4, plane: null }, -3), false, 'a swimmer under the deck keeps the water');
  const [ox, oz] = plan.point(t, s[3] + 25);
  assert.equal(layer.applyDeck(ox, oz, { height: -4, plane: null }, Infinity), false, 'open water beside the deck');
});

test('no published tile yet (a cold map arrival): inside a deck the deck answers from its own data, a body beneath keeps the ground', () => {
  for (const id of ['third-street-islais', 'mission-street-oc', '20th-street-oc']) {
    const layer = createStreetLayer(ctx.graph, ctx.grid, ctx.surveys), { plan, structure } = register(layer, pick(id));
    layer.bindPublished(new Map()); // streaming has published nothing here
    const t = (structure.a0 + structure.a1) / 2, s = plan.sideAt(t), [x, z] = plan.point(t, (s[0] + Math.min(s[1], s[0] + 8)) / 2), deckY = plan.heightAt(x, z), g = base(x, z);
    const ask = ref => { const out = { height: g, plane: { y: g, dx: 0, dz: 0 }, surface: 'pavement' }; layer.apply(x, z, out, undefined, ref); return out.height; };
    assert.ok(Math.abs(ask(undefined) - deckY) < 1e-9 && Math.abs(ask(Infinity) - deckY) < 1e-9, `${id}: ${ask(undefined)} vs deck ${deckY}`);
    assert.ok(Math.abs(ask(deckY + .3) - deckY) < 1e-9, id);
    assert.equal(ask(deckY - DECK_REACH - 1), g, `${id}: a body beneath keeps the ground`);
  }
});

test('links dropped for cars at a deck resolve to one link each, inside or beside its deck, only while it is built', async () => {
  const { DECK_DROPPED_LINKS, deckDroppedLinks } = await import('../js/sf-outer-traffic.js');
  const decks = STREET_DECKS.map(spec => ({ id: spec.id, plan: planOf(spec) })).map(d => ({ id: d.id, edges: d.plan.edges, ring: d.plan.ring }));
  const ids = deckDroppedLinks(ctx.graph, decks);
  assert.equal(ids.size, DECK_DROPPED_LINKS.length);
  for (const { cnn, deck } of DECK_DROPPED_LINKS) {
    const i = [...ids].find(k => ctx.graph.edge(k).cnn === cnn), e = ctx.graph.edge(i), d = decks.find(q => q.id === deck);
    const inRing = (r, x, z) => { let h = false; for (let a = 0, b = r.length - 1; a < r.length; b = a++) { const [x1, z1] = r[a], [x2, z2] = r[b];
      if ((z1 > z) !== (z2 > z) && x < x1 + (x2 - x1) * (z - z1) / (z2 - z1)) h = !h; } return h; };
    let near = false; for (let u = 0; u <= e.length && !near; u += 2) for (const q of [-e.curbLeft, 0, e.curbRight])
      near ||= inRing(d.ring, e.ax + e.ux * u - e.uz * q, e.az + e.uz * u + e.ux * q);
    assert.ok(near, `${deck}: dropped link ${i} reaches its outline`);
  }
  assert.equal(deckDroppedLinks(ctx.graph, decks.filter(d => d.id !== 'bayshore-oc' && d.id !== '20th-street-oc')).size, 0);
});

test('a lane through a deck approach fill (no level beneath) is not laid out; lanes of lifted links never are', async () => {
  const { deckFillLanes, prepareOuterNetworkSteps } = await import('../js/sf-outer-traffic.js');
  const decks = STREET_DECKS.map(spec => { const plan = planOf(spec), structure = deckStructure(plan, base);
    const xs = plan.ring.map(p => p[0]), zs = plan.ring.map(p => p[1]);
    return { id: spec.id, edges: [...plan.edges, ...deckArms(ctx.graph, plan, structure)], heightAt: plan.heightAt,
      fills: deckFills(plan, structure).map(f => ({ points: f.points ?? f })), ring: { points: plan.ring, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] } }; });
  const blocked = deckFillLanes(ctx.graph, decks, base), hit = new Set();
  const it = prepareOuterNetworkSteps(ctx.graph, { deckFillLane: (i, q) => { const r = blocked(i, q); if (r) hit.add(i); return r; } });
  let r; do r = it.next(); while (!r.done);
  const lifted = new Set(decks.flatMap(d => d.edges));
  assert.ok(hit.size >= 1 && hit.size <= 6, `lanes removed on ${[...hit]}`);
  for (const i of hit) assert.ok(!lifted.has(i), `link ${i} is lifted and keeps its lanes`);
  assert.equal(r.value.reasons.deckFill > 0, true);
});
