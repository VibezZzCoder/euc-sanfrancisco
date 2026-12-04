// Western Golden Gate Park (js/sf-gg-west.js, data/patches/gg-west.bin): the pure parts, no renderer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { registerHooks } from 'node:module';

const aliases = { 'three/webgpu': 'three.webgpu.js', 'three/tsl': 'three.tsl.js' };
registerHooks({ resolve(id, context, next) {
  return aliases[id] ? { url: new URL(`../vendor/three/build/${aliases[id]}`, import.meta.url).href, shortCircuit: true } : next(id, context);
} });
const { PARK_DRIVES, CAR_FREE, SERVICE_ONLY, MURPHY_ORDINAL, ggWestReplacesHouse, parkDriveSections } = await import('../js/sf-gg-west.js');
const { streetGraph } = await import('../js/sf-region-streets.js');
const { prepareOuterNetwork } = await import('../js/sf-outer-traffic.js');

function streetsBin() {
  const raw = gunzipSync(readFileSync(new URL('../data/region/streets.bin.gz', import.meta.url)));
  const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length);
  const n = new DataView(buf).getUint32(4, true);
  return { buf, header: JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))), offset: 8 + n };
}
function parkData() {
  const raw = readFileSync(new URL('../data/patches/gg-west.bin', import.meta.url));
  const n = raw.readUInt32LE(4);
  return JSON.parse(raw.toString('utf8', 8, 8 + n));
}

test('car-free and service links are park drives; the Murphy Windmill replaces only its own box', () => {
  const drives = new Set(PARK_DRIVES);
  for (const cnn of [...CAR_FREE, ...SERVICE_ONLY]) assert.ok(drives.has(cnn), `${cnn} is a park drive`);
  assert.equal(new Set([...CAR_FREE, ...SERVICE_ONLY]).size, CAR_FREE.length + SERVICE_ONLY.length);
  assert.equal(ggWestReplacesHouse({ sourceOrdinal: MURPHY_ORDINAL }), true);
  assert.equal(ggWestReplacesHouse({ sourceOrdinal: 139826 }), false, 'the millwright cottage stays');
});

test('park drives lose their sidewalk bands except at a node shared with a city street', () => {
  const plain = streetGraph(streetsBin()), patched = streetGraph(parkDriveSections(streetsBin()));
  const drives = new Set(PARK_DRIVES), cityNodes = new Set();
  for (let i = 0; i < plain.count; i++) {
    const e = plain.edge(i);
    if (!drives.has(e.cnn)) { cityNodes.add(e.a); cityNodes.add(e.b); }
  }
  let zeroed = 0, kept = 0, others = 0;
  for (let i = 0; i < plain.count; i++) {
    const a = plain.edge(i), b = patched.edge(i);
    if (!drives.has(a.cnn)) {
      assert.deepEqual([b.left, b.right], [a.left, a.right]); others++;
    } else if (cityNodes.has(a.a) || cityNodes.has(a.b)) {
      assert.deepEqual([b.left, b.right], [a.left, a.right]); kept++;
    } else {
      assert.ok(b.left <= a.left && b.right <= a.right, `${a.cnn} sidewalk not wider`); zeroed++;
    }
  }
  assert.ok(zeroed > 50 && kept > 5 && others > 1000, `zeroed ${zeroed}, kept ${kept}, others ${others}`);
});

test('the outer traffic drives on none of the car-free or service links when the park declares them', () => {
  const graph = streetGraph(parkDriveSections(streetsBin()));
  const closed = new Set([...CAR_FREE, ...SERVICE_ONLY]);
  const lanes = net => { let n = 0; for (let i = 0; i < graph.count; i++) if (closed.has(graph.edge(i).cnn)) n += net.laneCount[2 * i] + net.laneCount[2 * i + 1]; return n; };
  const open = prepareOuterNetwork(graph, {}), shut = prepareOuterNetwork(graph, { carFree: closed });
  assert.ok(lanes(open) > 0, 'without the hook the class rules would drive some of them');
  assert.equal(lanes(shut), 0);
  assert.ok(shut.reasons.carFree > open.reasons.carFree);
});

test('baked park data: version 2, eight lake bodies, entrances on Fulton and Lincoln, arrivals as the map lists them', () => {
  const h = parkData();
  assert.equal(h.version, 2);
  assert.equal(h.lakes.length, 8);
  assert.ok(h.lakes.some(l => l.name === 'Stow Lake') && h.lakes.some(l => l.name === 'Spreckels Lake'));
  const entrances = h.walks.filter(w => w.entrance);
  assert.ok(entrances.length >= 1);
  for (const w of entrances) {
    assert.match(w.entrance.name, /^(Fulton|Lincoln) at /);
    assert.ok(w.entrance.steep <= .09, `${w.id} steep ${w.entrance.steep}`);
  }
  const destinations = readFileSync(new URL('../js/sf-destinations.js', import.meta.url), 'utf8');
  for (const a of h.arrivals) {
    const row = destinations.match(new RegExp(`\\['${a.id}','[^']+',(-?[\\d.]+),(-?[\\d.]+),(-?[\\d.]+),(-?[\\d.]+)\\]`));
    assert.ok(row, `${a.id} on the map`);
    assert.deepEqual(row.slice(1).map(Number), [a.x, a.z, ...a.look]);
  }
});

// Clearance census: every baked trunk against everything the package paved, fenced or keeps open.
// Trunk centre to the edge of each thing, metres (a trunk is under 0.6 m in radius).
test('no baked trunk stands on a walk, drive, street, bollard gap, fence line, arrival run-out, lake or the Polo Field', t => {
  const raw = readFileSync(new URL('../data/patches/gg-west.bin', import.meta.url)), n = raw.readUInt32LE(4);
  const h = JSON.parse(raw.toString('utf8', 8, 8 + n)), off = 8 + n + h.w * h.h * 4, trees = [];
  for (let i = 0; i < h.count; i++) trees.push([h.x0 + raw.readUInt16LE(off + i * 7), h.z0 + raw.readUInt16LE(off + i * 7 + 2)]);
  const seg = (px, pz, ax, az, bx, bz) => {
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz, t = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L2)) : 0;
    return Math.hypot(px - ax - dx * t, pz - az - dz * t);
  };
  const inside = (ring, x, z) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
  const hits = {}, note = (kind, x, z) => (hits[kind] ??= []).push([x, z]);
  const minX = Math.min(...trees.map(p => p[0])) - 20, maxX = Math.max(...trees.map(p => p[0])) + 20;
  const minZ = Math.min(...trees.map(p => p[1])) - 20, maxZ = Math.max(...trees.map(p => p[1])) + 20;
  const graph = streetGraph(parkDriveSections(streetsBin())), edges = [];
  for (let i = 0; i < graph.count; i++) {
    const e = graph.edge(i);
    if (Math.max(e.ax, e.bx) < minX || Math.min(e.ax, e.bx) > maxX || Math.max(e.az, e.bz) < minZ || Math.min(e.az, e.bz) > maxZ || e.footway) continue;
    edges.push([e.ax, e.az, e.bx, e.bz, Math.max(e.curbLeft, e.curbRight, e.left, e.right) + 1]);
  }
  const walks = [...h.walks.map(w => ({ pts: w.closed ? [...w.points, w.points[0]] : w.points, clear: w.width / 2 + 1 })),
    ...h.necks.map(pts => ({ pts, clear: 4 }))];   // Stow's necks onto Strawberry Hill: an 8 m lane
  const runouts = h.arrivals.map(a => { const L = Math.hypot(a.look[0] - a.x, a.look[1] - a.z);
    return [a.x, a.z, a.x + (a.look[0] - a.x) / L * 28, a.z + (a.look[1] - a.z) / L * 28]; });
  const P = h.polo, ca = Math.cos(P.angle), sa = Math.sin(P.angle);
  for (const [x, z] of trees) {
    if (edges.some(([ax, az, bx, bz, c]) => seg(x, z, ax, az, bx, bz) < c)) note('street or drive', x, z);
    if (walks.some(w => w.pts.some((p, i) => i && seg(x, z, ...w.pts[i - 1], ...p) < w.clear))) note('walk', x, z);
    for (const [bx, bz, ux, uz, half] of h.bollards) {
      const along = (x - bx) * ux + (z - bz) * uz, across = -(x - bx) * uz + (z - bz) * ux;
      if (Math.abs(along) < 3 && Math.abs(across) < half + 1) note('bollard line', x, z);
    }
    const ring = h.paddock;
    if (inside(ring, x, z) || ring.some((p, i) => seg(x, z, ...ring[(i + ring.length - 1) % ring.length], ...p) < 1.5)) note('paddock fence', x, z);
    if (runouts.some(r => seg(x, z, ...r) < 1.5)) note('arrival run-out', x, z);
    if (h.lakes.some(l => inside(l.ring, x, z) && !l.holes.some(hole => inside(hole, x, z)))) note('lake', x, z);
    const u = (x - P.cx) * ca + (z - P.cz) * sa, v = -(x - P.cx) * sa + (z - P.cz) * ca;
    if ((u / (P.a + 4)) ** 2 + (v / (P.b + 4)) ** 2 < 1) note('Polo Field', x, z);
    if (Math.hypot(x - h.murphy.x, z - h.murphy.z) < 14) note('Murphy Windmill', x, z);
  }
  t.diagnostic(`${trees.length} trunks against ${edges.length} street links, ${walks.length} walks, ${h.bollards.length} bollard lines, ` +
    `${h.necks.length} Stow necks, ${h.paddock.length}-sided paddock, ${runouts.length} run-outs, ${h.lakes.length} lakes, the Polo oval and the mill`);
  assert.deepEqual(Object.fromEntries(Object.entries(hits).map(([k, v]) => [k, v.length + ' e.g. ' + JSON.stringify(v.slice(0, 3))])), {});
});
