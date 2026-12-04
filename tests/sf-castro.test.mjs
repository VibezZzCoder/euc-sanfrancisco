// The Castro (js/sf-castro.js, night3-castro): the rainbow crossings replace exactly the four white ladders at Castro and
// 18th, lie on the carriageway and in the street tiles' own cells; the theatre's solid starts where its storefront is
// drawn, behind the sidewalk; the flagpole and the station entrance are solid as drawn; the plaza's top is registered as
// drawn, facing up; every mesh is flagged construction-static; the map arrival's 25 m run-out stays in the lane;
// `?castro=0` leaves all of it out. CPU only: the real street graph, a plane for the ground.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { registerHooks } from 'node:module';

const aliases = { 'three/webgpu': 'three.webgpu.js', 'three/tsl': 'three.tsl.js' };
registerHooks({ resolve(id, context, next) {
  return aliases[id] ? { url: new URL(`../vendor/three/build/${aliases[id]}`, import.meta.url).href, shortCircuit: true } : next(id, context);
} });
const THREE = await import('three/webgpu');
const TSL = await import('three/tsl');
const castro = await import('../js/sf-castro.js');
const { streetGraph } = await import('../js/sf-region-streets.js');

function streetsBin() {
  const url = new URL('../data/region/streets.bin', import.meta.url);
  let data; try { data = readFileSync(url); } catch { data = gunzipSync(readFileSync(new URL('../data/region/streets.bin.gz', import.meta.url))); }
  const offset = 8 + data.readUInt32LE(4);
  return { header: JSON.parse(data.toString('utf8', 8, offset)), offset, buf: data.buffer.slice(data.byteOffset, data.byteOffset + data.length) };
}
const setSearch = s => { globalThis.location = { search: s }; };
const ground = (x, z) => 40 - .05 * (z - 2900) + .01 * (x + 2900);

function world() {
  const bin = streetsBin(), graph = streetGraph(castro.castroStreetPaint(bin));
  const prisms = [], tops = [];
  const city = {
    THREE, TSL, cityUniforms: { uInteriorGlow: TSL.uniform(1), uStreetSky: TSL.uniform(new THREE.Vector3()) },
    Terrain: { groundAt: ground },
    RideGeometry: { addPrism: (ring, minY, maxY, o) => prisms.push({ ring, minY, maxY, source: o?.source }),
      addTriangles: (pos, idx, surface) => tops.push({ pos: Array.from(pos), surface }) },
    DATA: { fullRegion: { streets: { graph, tile: () => ({}), apply: (x, z, out) => { out.height = ground(x, z); } } } }
  };
  return { bin, graph, city, prisms, tops };
}
const arms = graph => {
  const out = [];
  for (let i = 0; i < graph.count; i++) {
    const e = graph.edge(i), arm = castro.RAINBOW_ARMS.find(r => r[0] === e.cnn);
    if (!arm) continue;
    const [x, z] = arm[1] ? [e.bx, e.bz] : [e.ax, e.az];
    if (Math.hypot(x - castro.RAINBOW_NODE[0], z - castro.RAINBOW_NODE[1]) < .5) out.push({ ...e, junctionEnd: arm[1], index: i });
  }
  return out;
};

test('exactly the four crossings at Castro and 18th lose their white ladder; distances and the bake input stay', () => {
  setSearch('');
  const bin = streetsBin(), before = JSON.stringify(bin.header.crossings), patched = castro.castroStreetPaint(bin);
  assert.equal(JSON.stringify(bin.header.crossings), before, 'the loaded header is not mutated');
  const a = bin.header.crossings, b = patched.header.crossings, changed = [];
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (JSON.stringify(a[k]) === JSON.stringify(b[k])) continue;
    for (const end of [0, 1]) if (a[k][end] !== b[k][end]) {
      changed.push([+k, end]);
      assert.equal(b[k][end], -Math.abs(a[k][end]), 'negative: no mark, same distance');
    }
  }
  assert.equal(changed.length, 4);
  const g = streetGraph(patched);
  assert.deepEqual(arms(g).map(e => [e.index, e.junctionEnd]).sort((p, q) => p[0] - q[0]), changed.sort((p, q) => p[0] - q[0]));
  setSearch('?castro=0');
  assert.equal(castro.castroStreetPaint(bin), bin, '?castro=0 keeps the ladders');
  setSearch('');
});

test('the rainbow: six stripes on each of the four crossings, on the carriageway, inside the street cells', () => {
  setSearch('');
  const g = streetGraph(castro.castroStreetPaint(streetsBin())), edges = arms(g), quads = castro.rainbowQuads(edges);
  assert.equal(edges.length, 4); assert.equal(quads.length, 24);
  for (const [k, q] of quads.entries()) {
    const e = edges[Math.floor(k / 6)];
    for (const [x, z] of q.ring) {
      const dx = x - e.ax, dz = z - e.az, t = dx * e.ux + dz * e.uz, s = -dx * e.uz + dz * e.ux;
      assert.ok(s > -e.curbLeft + .25 && s < e.curbRight - .25, `stripe ${k} inside the kerbs (${s.toFixed(2)})`);
      const mouth = Math.abs(e.crossings[e.junctionEnd]) / 100, fromNode = e.junctionEnd ? e.length - t : t;
      assert.ok(fromNode > mouth - 1.26 && fromNode < mouth + 1.26, `stripe ${k} on the crossing band`);
    }
  }
  // cell pieces cover the stripe exactly, each inside one 4 m cell half
  const area = p => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
  for (const q of quads.slice(0, 6)) {
    const pieces = castro.streetCellPieces(q.ring);
    assert.ok(Math.abs(pieces.reduce((s, p) => s + area(p), 0) - area(q.ring)) < 1e-6);
    for (const p of pieces) {
      const cx = p.reduce((s, v) => s + v[0], 0) / p.length, cz = p.reduce((s, v) => s + v[1], 0) / p.length;
      const x0 = Math.floor(cx / 4) * 4, z0 = Math.floor(cz / 4) * 4, side = Math.sign(cx + cz - x0 - z0 - 4);
      for (const [x, z] of p) {
        assert.ok(x >= x0 - 1e-9 && x <= x0 + 4 + 1e-9 && z >= z0 - 1e-9 && z <= z0 + 4 + 1e-9, 'one cell');
        assert.ok(side * (x + z - x0 - z0 - 4) >= -1e-9, 'one half of the cell');
      }
    }
  }
});

test('the theatre stands on its own lot behind the sidewalk; its solid starts at the drawn storefront', () => {
  setSearch('');
  const w = world(), built = castro.buildCastro(new THREE.Scene(), w.city, false);
  assert.ok(built);
  const link = (() => { for (let i = 0; i < w.graph.count; i++) { const e = w.graph.edge(i); if (e.cnn === 3790000 && e.length > 100) return e; } })();
  const theatre = w.prisms.find(p => p.source === 'castro theatre');
  const fronts = theatre.ring.map(([x, z]) => castro.castroLocal(x, z)[1]);
  assert.ok(Math.min(...fronts) >= link.left - .001, `front ${Math.min(...fronts).toFixed(2)} behind the back of walk ${link.left}`);
  assert.ok(Math.abs(Math.min(...fronts) - castro.THEATRE.front) < 1e-6, 'the solid starts at the storefront face');
  // the theatre's lot is outer building 41609, whose centre lies inside the theatre's footprint
  const centre = castro.castroLocal(-2877.9, 2964.1);
  assert.ok(Math.abs(centre[0] - castro.THEATRE.centre) < castro.THEATRE.half && centre[1] > castro.THEATRE.front && centre[1] < castro.THEATRE.back);
  assert.equal(castro.castroReplacesHouse({ sourceOrdinal: castro.THEATRE_ORDINAL }), true);
  assert.equal(castro.castroReplacesHouse({ sourceOrdinal: 41608 }), false);
  // drawn storefront face at the same plane as the solid: some theatre vertex at e = front, none in front of it below 4 m
  const mesh = built.group.getObjectByName('Castro Theatre'), p = mesh.geometry.attributes.position.array;
  let atFront = 0, inFront = 0;
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i] + mesh.position.x + built.group.children[0].position.x, z = p[i + 2] + mesh.position.z + built.group.children[0].position.z;
    const y = p[i + 1] + mesh.position.y + built.group.children[0].position.y, e = castro.castroLocal(x, z)[1];
    if (Math.abs(e - castro.THEATRE.front) < 1e-3) atFront++;
    if (e < castro.THEATRE.front - 1e-3 && y < ground(x, z) + 2.8) inFront++; // a rider's reach over the sidewalk
  }
  assert.ok(atFront > 0, 'storefront face drawn at the solid');
  assert.equal(inFront, 0, 'nothing drawn in front of the solid within a rider\'s reach');
  built.dispose();
});

test('the plaza: its top registered as drawn (face up); flagpole and entrance solid; static geometry; ?castro=0', () => {
  setSearch('');
  const w = world(), scene = new THREE.Scene(), built = castro.buildCastro(scene, w.city, false);
  assert.equal(w.tops.length, 1);
  const pos = w.tops[0].pos;
  for (let i = 0; i < pos.length; i += 9) {
    const ny = (pos[i + 5] - pos[i + 2]) * (pos[i + 6] - pos[i]) - (pos[i + 3] - pos[i]) * (pos[i + 8] - pos[i + 2]);
    assert.ok(ny > 0, 'registered top faces up');
  }
  const plaza = built.group.getObjectByName('Harvey Milk Plaza').geometry.attributes.position.array;
  const key = (a, i) => [a[i], a[i + 1], a[i + 2]].map(v => v.toFixed(3)).join();
  const drawn = new Set(); for (let i = 0; i < plaza.length; i += 3) drawn.add(key(plaza, i));
  for (let i = 0; i < pos.length; i += 3) assert.ok(drawn.has(key(pos, i)), 'every registered top vertex is drawn');
  const pole = w.prisms.filter(p => /flagpole/.test(p.source)), entrance = w.prisms.find(p => /entrance/.test(p.source));
  assert.equal(pole.length, 2); assert.ok(entrance);
  const r = Math.max(...pole[0].ring.map(([x, z]) => Math.hypot(x + 2928.4, z - 2924.4)));
  assert.ok(Math.abs(r - .75) < 1e-6, 'base solid = drawn base');
  let meshes = 0;
  built.group.traverse(o => { if (o.isMesh) { meshes++; assert.equal(o.geometry.userData.sfStaticGeometry, true, o.name); } });
  assert.ok(meshes >= 8);
  // one level of detail: near (all of it) within 420 m, the plain theatre and the flag beyond, nothing beyond 6 km
  const lod = built.group.getObjectByName('Castro LOD');
  assert.deepEqual(lod.levels.map(l => l.distance), [0, 420, 6000]);
  assert.deepEqual(lod.levels[1].object.children.map(o => o.name).sort(), ['Castro Theatre far', 'Harvey Milk Plaza flag far']);
  built.dispose(); assert.equal(scene.children.length, 0);
  setSearch('?castro=0');
  const off = world();
  assert.equal(castro.buildCastro(new THREE.Scene(), off.city, false), null);
  assert.equal(off.prisms.length + off.tops.length, 0);
  assert.equal(castro.castroReplacesHouse({ sourceOrdinal: castro.THEATRE_ORDINAL }), false);
  setSearch('');
  assert.equal(castro.buildCastro(new THREE.Scene(), world().city, true), null, 'nothing on the phone world');
});

test('the map arrival rides 25 m down the southbound lane, clear of kerbs and the theatre', () => {
  const src = readFileSync(new URL('../js/sf-destinations.js', import.meta.url), 'utf8');
  const row = src.match(/\['the-castro','([^']+)',(-?[\d.]+),(-?[\d.]+),(-?[\d.]+),(-?[\d.]+)\]/);
  assert.ok(row, 'The Castro on the map');
  assert.match(row[1], /Castro Theatre/);
  assert.match(src, /STANDS\['the-castro'\]\.aliases = \['Castro', 'Castro Theatre'/);
  const [x, z, lx, lz] = row.slice(2).map(Number), d = Math.hypot(lx - x, lz - z);
  for (let s = 0; s <= 25; s += .5) {
    const [a, e] = castro.castroLocal(x + (lx - x) * s / d, z + (lz - z) * s / d);
    assert.ok(a > 0 && e < -1.2 && e > -8.82 + 2.6, `in the southbound lane, clear of the parking lane (a ${a.toFixed(1)}, e ${e.toFixed(2)})`);
  }
});

test('the Castro is on the map, the search and the teleports only where it is built (Full with the outer city)', async () => {
  const vm = await import('node:vm');
  const src = readFileSync(new URL('../js/sf-destinations.js', import.meta.url), 'utf8');
  const { createWorldTierPolicy } = await import('../js/world-tier.js');
  const run = (phone, search) => {
    const NYC = { worldTierPolicy: createWorldTierPolicy(phone, new URLSearchParams(search)), NYC_LANDMARKS: [], TELEPORT_LOCATIONS: {} };
    const removed = [], document = { getElementById: id => ({ remove: () => removed.push(id) }) };
    const context = { window: { NYC }, location: { search }, document, console };
    vm.runInNewContext(src, context);
    // the toolbar's fixed Teleport entry is removed exactly where the destination does not exist
    assert.equal(removed.includes('tp-castro'), !('the-castro' in NYC.TELEPORT_LOCATIONS), `toolbar entry removal ${search}`);
    return { pin: NYC.NYC_LANDMARKS.some(p => p.id === 'the-castro'), dest: NYC.SF_DESTINATIONS.some(d => d.id === 'the-castro'),
      teleport: 'the-castro' in NYC.TELEPORT_LOCATIONS };
  };
  const none = { pin: false, dest: false, teleport: false }, all = { pin: true, dest: true, teleport: true };
  assert.deepEqual(run(false, ''), all, 'desktop Full');
  assert.deepEqual(run(true, ''), none, 'phone: Light world');
  assert.deepEqual(run(false, '?tier=light'), none, '?tier=light');
  assert.deepEqual(run(false, '?region=0'), none, 'Full with the outer city off');
  assert.deepEqual(run(false, '?castro=0'), none, '?castro=0');
  assert.deepEqual(run(true, '?tier=full'), all, 'phone forced to Full');
  // the map's search reads the pin's name and aliases
  const NYC = { worldTierPolicy: createWorldTierPolicy(false, new URLSearchParams('')), NYC_LANDMARKS: [], TELEPORT_LOCATIONS: {} };
  vm.runInNewContext(src, { window: { NYC }, location: { search: '' }, console });
  const pin = NYC.NYC_LANDMARKS.find(p => p.id === 'the-castro');
  assert.ok([pin.name, ...pin.aliases].some(n => /castro theatre/i.test(n)) && pin.aliases.includes('Harvey Milk Plaza'));
});

test('the Teleport list carries one Castro entry whose key is the destination id', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const entries = [...html.matchAll(/<button\b[^>]*\bdata-teleport="the-castro"[^>]*>/g)];
  assert.equal(entries.length, 1);
  assert.match(entries[0][0], /id="tp-castro"/); assert.match(entries[0][0], /class="pop-item tp-btn"/);
});
