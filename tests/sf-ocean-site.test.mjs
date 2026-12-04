// Whole-site checks of the Pacific edge as data: the plan's furniture against the
// carriageways, crossings and walks; the esplanade's flights, inland edge, end faces
// and coping on the real shared ground (light-terrain grid + ocean-ground shelf).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

const aliases = { 'three/webgpu': 'three.webgpu.js', 'three/tsl': 'three.tsl.js' };
registerHooks({ resolve(id, context, next) {
  return aliases[id] ? { url: new URL(`../vendor/three/build/${aliases[id]}`, import.meta.url).href, shortCircuit: true } : next(id, context);
} });
const THREE = await import('three/webgpu');
const { lightHeight } = await import('../js/sf-light-terrain.js');
const { installPacificShelf } = await import('../js/sf-ocean-ground.js');
const { createPlan, GREEN_IN, GREEN_OUT, GREEN_NORTH, ESPLANADE, STAIRS, SLAB, FALL } = await import('../js/sf-ocean-plan.js');
const { buildEsplanade, FLIGHT_HALF } = await import('../js/sf-ocean-esplanade.js');

function bin(path) {
  const source = readFileSync(new URL(`../data/${path}`, import.meta.url));
  const offset = 8 + source.readUInt32LE(4);
  return { header: JSON.parse(source.toString('utf8', 8, offset)), offset,
    buf: source.buffer.slice(source.byteOffset, source.byteOffset + source.length) };
}
const terrain = bin('light-terrain.bin'), land = { ...terrain.header.city };
land.heights = Float32Array.from(new Float32Array(terrain.buf, terrain.offset, land.w * land.h));
const mouths = installPacificShelf(land, bin('patches/ocean-ground.bin'));
const links = bin('patches/ocean-highway.bin').header.links;
const plan = createPlan(links, mouths);
const ground = (x, z) => lightHeight(land, x, z);
const wall = r => r.x - r.half - 38;

test('the carriageways keep their alignment through the four single crossings', () => {
  for (const a of plan.singles) {
    const r = plan.at(a.seam[1]);
    assert.ok(r.half > 9.5, `half width ${r.half.toFixed(2)} m at ${a.cnn}`);
  }
});

test('no signal post stands in a carriageway, a crossing or a walk, and every crossing has its posts', () => {
  const walk = (x, z) => {
    const r = plan.at(z), e = r.x + r.half;
    if (z >= GREEN_NORTH && x >= e + GREEN_IN && x <= e + GREEN_OUT && !plan.crossingGap(x, z)) return 'greenway';
    if (z > ESPLANADE[0] && z < ESPLANADE[1] && x >= wall({ ...r, z }) && x <= wall({ ...r, z }) + SLAB + 4) return 'esplanade';
    for (const c of plan.crossings) {
      const [t, s] = plan.frame(c.arm, x, z);
      if (s >= c.s0 && s <= c.s1 && t >= c.t1) return 'connector';
    }
    for (const a of plan.singles) {
      const [t, s] = plan.frame(a, x, z);
      if (t >= 0 && x >= e + GREEN_IN && ((s >= -a.left && s <= -a.curb[0]) || (s >= a.curb[1] && s <= a.right))) return 'street sidewalk';
    }
    return null;
  };
  assert.equal(plan.signals.length, 3 * plan.singles.length);
  for (const sig of plan.signals) {
    for (let k = 0; k <= 8; k++) {
      const [x, z] = k ? [sig.x + .09 * Math.cos(k * Math.PI / 4), sig.z + .09 * Math.sin(k * Math.PI / 4)] : [sig.x, sig.z];
      const where = `signal at (${sig.x.toFixed(2)}, ${sig.z.toFixed(2)})`;
      assert.ok(!plan.carriageway(x, z), `${where} in a carriageway`);
      assert.ok(!plan.inCrossing(x, z), `${where} in a crossing`);
      assert.equal(walk(x, z), null, `${where} on a walk`);
    }
  }
  // The first round's south Lincoln post stood on the southbound line: nothing near it now.
  assert.ok(plan.signals.every(s => Math.hypot(s.x + 9534.331, s.z - 2763.770) > 20));
});

function buildSite() {
  const tops = [], prisms = [], objects = [];
  const scene = { add(o) { objects.push(o); } };
  const city = { RideGeometry: {
    addMesh(mesh) { tops.push(mesh.geometry.getAttribute('position').array.slice()); },
    addPrism(outer, minY, maxY) { prisms.push({ outer, minY, maxY }); } } };
  const far = { add() {} };
  const built = buildEsplanade(scene, city, plan, wall, ground, false, far, land);
  const walls = objects[0].children.filter(m => m.name === 'Ocean Beach · esplanade slab, seawall, seats and flights');
  return { tops: tops.flatMap(a => Array.from(a)), drawn: walls.flatMap(m => Array.from(m.geometry.getAttribute('position').array)),
    prisms, built, objects };
}
// Highest registered support under (x, z), from up-facing triangles (2 m buckets).
const buckets = new Map();
function index(tris) {
  for (let i = 0; i < tris.length; i += 9) {
    const xs = [tris[i], tris[i + 3], tris[i + 6]], zs = [tris[i + 2], tris[i + 5], tris[i + 8]];
    for (let bx = Math.floor(Math.min(...xs) / 2); bx <= Math.floor(Math.max(...xs) / 2); bx++)
      for (let bz = Math.floor(Math.min(...zs) / 2); bz <= Math.floor(Math.max(...zs) / 2); bz++) {
        const k = bx * 100000 + bz;
        if (!buckets.has(k)) buckets.set(k, []);
        buckets.get(k).push(i);
      }
  }
}
function support(tris, x, z) {
  let best = -Infinity;
  for (const i of buckets.get(Math.floor(x / 2) * 100000 + Math.floor(z / 2)) ?? []) {
    const ax = tris[i], ay = tris[i + 1], az = tris[i + 2], bx = tris[i + 3], by = tris[i + 4], bz = tris[i + 5],
      cx = tris[i + 6], cy = tris[i + 7], cz = tris[i + 8];
    if (Math.max(ax, bx, cx) < x || Math.min(ax, bx, cx) > x || Math.max(az, bz, cz) < z || Math.min(az, bz, cz) > z) continue;
    const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(det) < 1e-12) continue;
    const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det, l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
    if (l1 < -1e-9 || l2 < -1e-9 || l1 + l2 > 1 + 1e-9) continue;
    best = Math.max(best, l1 * ay + l2 * by + (1 - l1 - l2) * cy);
  }
  return best;
}

const site = buildSite();
index(site.tops);
const supportTris = site.tops;
const drawnBuckets = new Map(buckets); buckets.clear(); index(site.drawn);
const drawnIndex = new Map(buckets); buckets.clear();
for (const [k, v] of drawnBuckets) buckets.set(k, v);
function drawnAt(x, z) { const keep = new Map(buckets); buckets.clear(); for (const [k, v] of drawnIndex) buckets.set(k, v);
  const y = support(site.drawn, x, z); buckets.clear(); for (const [k, v] of keep) buckets.set(k, v); return y; }

test('every flight: support never under the sand, treads never buried, a toe on the sand', () => {
  for (const Z of STAIRS) {
    const f = site.built.flights.get(Z);
    assert.ok(!f.fallback, `flight ${Z} found no fit`);
    for (let z = Z - FLIGHT_HALF + .1; z <= Z + FLIGHT_HALF - .1; z += .4) {
      const x = plan.at(z).x - plan.at(z).half - 38;
      let toe = null;
      for (let u = .05; u <= f.d + .3; u += .05) {
        const y = support(supportTris, x - u, z), g = ground(x - u, z), tread = drawnAt(x - u, z);
        if (u < f.d - f.d / f.n - .05) {
          assert.ok(y >= g - .005, `flight ${Z}: support ${((g - y) * 1000).toFixed(0)} mm under the sand at z=${z.toFixed(1)} u=${u.toFixed(2)}`);
          assert.ok(tread >= g - .01, `flight ${Z}: tread buried ${((g - tread) * 1000).toFixed(0)} mm at z=${z.toFixed(1)} u=${u.toFixed(2)}`);
          assert.ok(tread <= y + 1e-4, `flight ${Z}: tread ${((tread - y) * 1000).toFixed(1)} mm above its support at z=${z.toFixed(2)} u=${u.toFixed(2)}`);
        }
        if (toe === null && Math.abs(Math.max(y, g) - g) < .01 && u > f.d - f.d / f.n - .1) toe = u;
      }
      assert.ok(toe !== null, `flight ${Z} at z=${z.toFixed(1)}: no toe on the sand`);
    }
  }
});

test('the slab\'s inland edge is flush with the ground, and the ground stays under the slab', () => {
  const S = site.built.stations;
  for (let i = 1; i < S.length; i++) for (const t of [0, .25, .5, .75]) {
    const z = S[i - 1].z + (S[i].z - S[i - 1].z) * t, x = S[i - 1].x + (S[i].x - S[i - 1].x) * t;
    const e = S[i - 1].e + (S[i].e - S[i - 1].e) * t;
    assert.ok(Math.abs(e - ground(x + SLAB, z)) < 2e-3, `slab edge ${((e - ground(x + SLAB, z)) * 1000).toFixed(1)} mm off the ground at z=${z.toFixed(2)}`);
  }
  let worst = Infinity, at = null;
  for (let z = S[0].z + .25; z < S.at(-1).z - .25; z += .5) {
    const x = plan.at(z).x - plan.at(z).half - 38;
    for (let dx = .3; dx < SLAB - .2; dx += .5) {
      const gap = support(supportTris, x + dx, z) - ground(x + dx, z);
      if (gap < worst) { worst = gap; at = [x + dx, z]; }
    }
  }
  assert.ok(worst >= -1e-3, `ground ${(-worst * 1000).toFixed(1)} mm above the slab at (${at?.map(v => v.toFixed(2))})`);
});

test('the slab is level across and gentle along over its whole width', () => {
  let worstAlong = 0, worstAcross = 0;
  for (let z = ESPLANADE[0] + 4; z < ESPLANADE[1] - 4; z += .5) {
    const r = plan.at(z), x = wall({ ...r, z }), [tx, tz] = plan.tangent(z);
    for (const dx of [.6, 3, 6, 9, 11.6]) {
      const p = [x + dx, z], y = support(supportTris, ...p);
      worstAlong = Math.max(worstAlong, Math.abs(support(supportTris, p[0] + tx * .2, p[1] + tz * .2) - y) / .2);
      worstAcross = Math.max(worstAcross, Math.abs(support(supportTris, p[0] - tz * .2, p[1] + tx * .2) - y) / .2);
    }
  }
  assert.ok(worstAlong <= .08, `along ${(worstAlong * 100).toFixed(2)} %`);
  assert.ok(worstAcross <= .03, `across ${(worstAcross * 100).toFixed(2)} %`);
});

test('the bays have a parapet solid and both ends of the wall are closed', () => {
  assert.ok(site.prisms.length > 200);
  const ends = site.prisms.map(p => p.outer[0][1]);
  assert.ok(Math.min(...ends) < ESPLANADE[0] + 8 && Math.max(...ends) > ESPLANADE[1] - 12);
  void THREE;
});

// The slab's two ends (critic, part 1 recheck): between the sand and the slab's top, an
// end face is drawn and a solid stands behind it, at every offset across the slab.
test('both ends of the slab are closed by a drawn face and a solid down to the sand', () => {
  const S = site.built.stations, inPoly = (ring, x, z) => { let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i], [c, d] = ring[j];
      if ((b > z) !== (d > z) && x < a + (c - a) * (z - b) / (d - b)) hit = !hit; } return hit; };
  const D = site.drawn;
  for (const [s, inward] of [[S[0], 1], [S.at(-1), -1]]) {
    let worst = 0;
    for (let x = s.x + .3; x < s.x + SLAB - .1; x += .5) {
      const slabTop = s.e - FALL * (s.x + SLAB - x), sand = ground(x, s.z);
      worst = Math.max(worst, slabTop - sand);
      for (let f = .1; f < 1; f += .2) {
        const y = sand + (slabTop - sand) * f;
        if (slabTop - sand < .02) continue;
        const face = (() => { for (let k = 0; k < D.length; k += 9) {
          if (Math.abs(D[k+2]-s.z) > 1e-3 || Math.abs(D[k+5]-s.z) > 1e-3 || Math.abs(D[k+8]-s.z) > 1e-3) continue;
          const [ax, ay, bx, by, cx, cy] = [D[k], D[k+1], D[k+3], D[k+4], D[k+6], D[k+7]];
          const d = (by-cy)*(ax-cx)+(cx-bx)*(ay-cy), l1 = ((by-cy)*(x-cx)+(cx-bx)*(y-cy))/d, l2 = ((cy-ay)*(x-cx)+(ax-cx)*(y-cy))/d;
          if (l1 >= -1e-9 && l2 >= -1e-9 && l1+l2 <= 1+1e-9) return true; } return false; })();
        assert.ok(face, `end face at x ${x.toFixed(2)} y ${y.toFixed(2)} z ${s.z.toFixed(3)}`);
        const z = s.z + inward * .3;
        // The solid's top is level, 3 cm under the slab's lowest (seaward) surface: the slab is the ridden top.
        if (y < Math.min(s.y, s.e) - .031) assert.ok(site.prisms.some(p => p.minY <= y && p.maxY >= y && inPoly(p.outer, x, z)), `end solid at x ${x.toFixed(2)} y ${y.toFixed(2)}`);
      }
    }
    assert.ok(worst > .5, 'the end stands well over the sand somewhere (the case the critic measured)');
  }
});

// What the site drops at run time from the baked outer street life and the regional
// trees (a point inside any registered polygon; js/sf-outer-lamps.js, js/sf-outer-parking.js,
// js/region.js). Items on the highway's own links were already dropped by ownership.
test('the site and its keep-clear masks drop only the street life they must', async () => {
  const { siteRegistration, keepClear } = await import('../js/sf-ocean-plan.js');
  const { readLamps } = await import('../js/sf-outer-lamps.js');
  const { readOuterParking } = await import('../js/sf-outer-parking.js');
  const { streetGraph } = await import('../js/sf-region-streets.js');
  const graph = streetGraph(bin('region/streets.bin')), owned = new Set(links.map(l => l.cnn));
  const inside = (ring, x, z) => { let hit = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i], [c, d] = ring[j];
    if ((b > z) !== (d > z) && x < a + (c - a) * (z - b) / (d - b)) hit = !hit; } return hit; };
  const site = siteRegistration(plan).polygons, clear = keepClear(plan);
  const kind = (x, z) => x < -10100 || x > -9000 || z < 1000 || z > 6100 ? null
    : site.some(r => inside(r, x, z)) ? 'site' : clear.some(r => inside(r, x, z)) ? 'keep-clear' : null;
  const lamps = readLamps(bin('region/lamps.bin')), cars = readOuterParking(bin('region/parking-outer.bin'));
  const t = bin('region/trees.bin'), trees = new Float32Array(t.buf, t.offset);
  const tally = (n, X, Z, link) => { const out = { site: [], 'keep-clear': [] };
    for (let i = 0; i < n; i++) {
      if (link && owned.has(graph.edge(link[i]).cnn)) continue;
      const k = kind(X(i), Z(i)); if (k) out[k].push([+X(i).toFixed(2), +Z(i).toFixed(2)]);
    }
    return out; };
  const L = tally(lamps.count, i => lamps.x[i], i => lamps.z[i], lamps.link);
  const C = tally(cars.count, i => cars.x[i], i => cars.z[i], cars.link);
  const T = tally(trees.length / 4, i => trees[i * 4], i => trees[i * 4 + 2]);
  console.log('dropped beyond the owned links: lamps', JSON.stringify(L), 'car slots', JSON.stringify(C),
    'regional trees', JSON.stringify(T));
  // The critic's four bake items stand on untouched survey ground and are no obstruction: kept.
  for (const [x, z] of [[-9710.513, 1308.405], [-9576.455, 1520.058], [-9183.803, 5791.648], [-9182.408, 5789.521]])
    assert.equal(kind(x, z), null, `bake item at ${x},${z}`);
  // Masks: four single crossings, three greenway ends (Lincoln both ways, Sloat), and the
  // run-outs that leave the site's own polygons (none since the lookout is an owned plaza).
  const { RUNOUT_CLEAR } = await import('../js/sf-ocean-plan.js');
  assert.equal(clear.length, plan.singles.length + 3 + RUNOUT_CLEAR.length);
});

// The real order (js/main.js): the site and its keep-clear masks are registered by
// preparePacificEdge before region.js applyStreetTreeEdits runs over the corrected
// positions, so the trees inside them are never drawn nor their trunks registered.
// The pass itself is region.js's own function, lifted out of the classic script.
test('keep-clear removes the regional trees in the game\'s registration order', async () => {
  const main = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
  const prep = main.indexOf('await preparePacificEdge('), edits = main.indexOf('city.applyStreetTreeEdits(');
  assert.ok(prep > 0 && edits > prep, 'preparePacificEdge must run before applyStreetTreeEdits');
  assert.ok(main.indexOf('buildPacificEdge(scene,city,worldTier.light,oceanPrep)') > edits);
  const src = readFileSync(new URL('../js/region.js', import.meta.url), 'utf8');
  const a = src.indexOf('function applyStreetTreeEdits('), b = src.indexOf('\nfunction buildSFRegion');
  const groundAt = (x, z) => ground(x, z);
  const applyStreetTreeEdits = new Function('window', `${src.slice(a, b)}\nreturn applyStreetTreeEdits;`)({ NYC: { Terrain: { groundAt } } });
  const { streetGraph, createStreetLayer } = await import('../js/sf-region-streets.js');
  const { registerPacificSites } = await import('../js/sf-ocean.js');
  const manifest = JSON.parse(readFileSync(new URL('../data/region/manifest.json', import.meta.url), 'utf8'));
  const run = withOcean => {
    const t = bin('region/trees.bin');
    const data = { trees: new Float32Array(t.buf, t.offset), streetTreeEdits: bin('region/street-trees.bin'),
      manifest: { trees: { counts: { ...manifest.trees.counts } } } };
    const layer = createStreetLayer(streetGraph(bin('region/streets.bin')), land);
    if (withOcean) registerPacificSites(layer.registry, plan, ground);
    applyStreetTreeEdits(data, layer.registry);
    return data.trees;
  };
  const before = run(false), after = run(true);
  const has = (T, x, z) => { for (let k = 0; k < T.length; k += 4) if (Math.abs(T[k]-x) < .02 && Math.abs(T[k+2]-z) < .02) return true; return false; };
  // The critic's eight trunks (r2-tree-masks.json): on the greenway, its edge and the highway.
  const eight = [[-9526.73, 2368.18], [-9518.70, 2464.71], [-9524.63, 2657.25], [-9466.60, 3295.80],
    [-9432.02, 3873.75], [-9402.80, 3935.60], [-9338.40, 4544.10], [-9327.85, 4704.57]];
  for (const [x, z] of eight) {
    assert.ok(has(before, x, z), `tree at ${x},${z} is in the inventory without the site`);
    assert.ok(!has(after, x, z), `tree at ${x},${z} removed by the site`);
  }
  console.log('regional trees after the street-tree pass: without the ocean site', before.length/4, 'with it', after.length/4);
  assert.ok(before.length - after.length >= 8*4 && before.length - after.length < 200*4);
});

// Greenway kerb ramps (Full): the ramp's top meets the street's raised corner sidewalk at
// its kerb, and the ridden surface (ground + ramp) stays within 8 % along and 3 % across.
test('the greenway ramps meet the street kerbs flush and stay within walk grades', async () => {
  const { GREEN_RAMPS, rampGeometry, siteRegistration } = await import('../js/sf-ocean-plan.js');
  const { streetGraph, createStreetLayer } = await import('../js/sf-region-streets.js');
  const layer = createStreetLayer(streetGraph(bin('region/streets.bin')), land);
  layer.registry.registerStreetSite({ id: 'ocean', ...siteRegistration(plan), heightAt: ground });
  const tiles = new Map(), look = (tx, tz) => { const k = tx + ',' + tz; if (!tiles.has(k)) tiles.set(k, layer.tile(tx, tz)); return tiles.get(k); };
  const street = (x, z) => { const b = ground(x, z), o = { height: b, plane: { dx: 0, dz: 0, y: b } }; layer.apply(x, z, o, look); return o.height - b; };
  for (const ramp of GREEN_RAMPS) {
    const g = rampGeometry(plan, ramp);
    let step = 0, along = 0, across = 0, at = null;
    for (const o of g.offs) {
      const zk = g.kerbAt(o);
      if (g.dir * (zk - g.pavingEnd(o)) < -.2) continue;            // kerb inside the paving's own edge
      const mine = g.height(o, zk - g.dir * .02), theirs = street(g.x(o, zk + g.dir * .05), zk + g.dir * .05);
      step = Math.max(step, Math.abs(theirs - mine));
      for (let z = g.start(o); g.dir * (zk - .1 * g.dir - z) > 0; z += g.dir * .25) {
        const s = (oo, zz) => ground(g.x(oo, zz), zz) + g.height(oo, zz);
        along = Math.max(along, Math.abs(s(o, z + .1) - s(o, z - .1)) / .2);
        if (o + .1 <= g.offs.at(-1)) { const a = Math.abs(s(o + .1, z) - s(o, z)) / .1; if (a > across) { across = a; at = [o, z.toFixed(2), (g.height(o, z)*1000).toFixed(1), ((ground(g.x(o+.1,z),z)-ground(g.x(o,z),z))/.1*100).toFixed(2)]; } }
      }
    }
    console.log(ramp.name, 'kerb step mm', (step * 1000).toFixed(1), 'along %', (along * 100).toFixed(2), 'across %', (across * 100).toFixed(2), 'at off/z/ramp mm/ground across %', at);
    assert.ok(step < .006, `${ramp.name}: ramp meets the kerb within 6 mm (${step})`);
    // Sloat: the named facet (-9210.67, 5869.33) has two vertices on the street's surveyed
    // edge 3.17 % apart across the path; the ramp meets that street flush and keeps its fall.
    // The join: the wheel takes the higher of the street's support and the ramp's (drawn up
    // to the kerb line, lapped 30 cm under the sidewalk at its height). Every 5 mm across the
    // whole width, every 1 mm through the join: no hole, no step.
    let jump = 0, hole = Infinity, at2 = null;
    for (let o = g.offs[0]; o <= g.offs.at(-1)+1e-9; o += .005) {
      const zk = g.kerbAt(o);
      if (g.dir * (zk - g.pavingEnd(o)) < -.2) continue;
      let prev = null;
      for (let d = -.03; d <= .33+1e-9; d += .001) {
        const z = zk + g.dir * d, x = g.x(o, z);
        const mine = g.dir * (z - zk) <= .3 + 1e-9 ? g.height(o, z) : -Infinity;
        const h = Math.max(street(x, z), mine);
        if (d > -.005 && d < .295) hole = Math.min(hole, h);
        if (prev !== null && Math.abs(h - prev) > jump) { jump = Math.abs(h - prev); at2 = [+o.toFixed(3), +d.toFixed(3)]; }
        prev = h;
      }
    }
    console.log(ramp.name, '1 mm join scan: largest step mm', (jump * 1000).toFixed(1), 'at off/d', at2, 'lowest support in the join mm', (hole * 1000).toFixed(1));
    assert.ok(jump < .006 && hole > .14, `${ramp.name}: join continuous`);
    const acrossLimit = ramp.name === 'Sloat' ? .0335 : .03;
    assert.ok(along <= .08 && across <= acrossLimit + 1e-4, `${ramp.name}: grades ${along} / ${across}`);
  }
});
