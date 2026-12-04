import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import vm from 'node:vm';
import { gunzipSync } from 'node:zlib';
import { coreParkingSites, reserveStreetAccess } from '../js/sf-parking-sites.js';
import { applyParkingLanePlan } from '../js/sf-parking-lanes.js';
import { RAW, ROOT, toWorld } from '../tools/geo-base.mjs';

const b = fs.readFileSync(path.join(ROOT, 'data/parking-core.bin'));
const offset = 8 + b.readUInt32LE(4), header = JSON.parse(b.toString('utf8', 8, offset));
const provider = coreParkingSites({
  buf: b.buffer.slice(b.byteOffset, b.byteOffset + b.length),
  header,
  offset,
});
const context = vm.createContext(vm.constants.DONT_CONTEXTIFY);
context.window = { NYC: { DEBUG_ROADS: false } };
for (const name of ['sf-geodata', 'city-config', 'terrain', 'road-network']) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, `js/${name}.js`), 'utf8'), context);
}
const NYC = context.window.NYC, dem = fs.readFileSync(path.join(ROOT, 'data/terrain-core.bin'));
const doff = 8 + dem.readUInt32LE(4);
NYC.Terrain.load(
  JSON.parse(dem.toString('utf8', 8, doff)),
  new Uint16Array(dem.buffer, dem.byteOffset + doff, (dem.length - doff) / 2),
);
const snapshot = path.join(ROOT, 'provenance/core-parking-world.json.gz');
const obstacles = fs.existsSync(snapshot) ? JSON.parse(gunzipSync(fs.readFileSync(snapshot))).obstacles : [];
const network = NYC.buildRoadNetwork(NYC.BLOCKS.map((block) => ({ ...block, block })), obstacles);
applyParkingLanePlan(network, new Set(header.parkingLinks), new Set(header.crossSlopeLinks), header.lanePlan);

// Two checks read the raw DataSF downloads (data/raw), which the public tree does not carry: they skip there.
const needsRaw = (rel) => (fs.existsSync(path.join(RAW, rel)) ? false : 'needs data/raw');

// Use the centreline tangent between the axles, not the tangent at one point.
test('parking compiler retains the survey link through every internal shape station', async () => {
  const { parkingLinkResolver } = await import('../tools/parking-solve.mjs');
  const graph=NYC.GEO.roadGraph, parkingSourceLink=parkingLinkResolver(graph);
  const network=NYC.buildRoadNetwork(NYC.BLOCKS.map(block=>({...block,block})),[]);
  let internal=0;
  for(const edge of network.edges){

    const id=parkingSourceLink(edge);
    assert.ok(Number.isInteger(id) && id>=0);
    assert.equal(graph.names[graph.links[id][2]],edge.name);
    if(!edge.arrive)internal++;
  }
  assert.ok(internal>0);
});

test('every drivable connector clears every usable parked footprint', () => {
  // Historical bakes relied on runtime strips. Final output contains only solved bays.
  if (!header.lanePlan) reserveStreetAccess(provider, network, { traverse() {} });
  let curves = 0, intersections = 0;
  for (const e of network.edges) {
    for (const move of e.moves) {
      for (const [i, j] of move.out.entries()) {
        if (j < 0) continue;
        const c = network.connector(e, i, move.to, j);
        curves++;
        const point = (s) => {
          if (s < 0) return { x: c.x0 + e.dx * s, z: c.z0 + e.dz * s };
          if (s > c.len) return { x: c.x3 + move.to.dx * (s - c.len), z: c.z3 + move.to.dz * (s - c.len) };
          return network.curvePoint(c, s, {});
        };
        for (let s = -3; s < c.len + 3; s += .73) {
          for (const [axle, hw, hl] of [[3.6, 1.3, 6], [1.4, 1.05, 2.5]]) {
            const p = point(s - axle), q = point(s + axle), angle = Math.atan2(q.x - p.x, q.z - p.z);
            const x = (p.x + q.x) / 2,
              z = (p.z + q.z) / 2,
              y = network.curveY(c, Math.max(0, Math.min(s, c.len)));
            provider.visit(x, z, 9, null, (_id, px, py, pz, h) => {
              if (Math.abs(py - y) > 1.4) return;
              const axes = [angle, angle + Math.PI / 2, h, h + Math.PI / 2];
              if (
                axes.every((a) =>
                  Math.abs((x - px) * Math.sin(a) + (z - pz) * Math.cos(a)) <
                    hl * Math.abs(Math.cos(a - angle)) + hw * Math.abs(Math.sin(a - angle)) +
                      2.5 * Math.abs(Math.cos(a - h)) + 1.13 * Math.abs(Math.sin(a - h))
                )
              ) intersections++;
            });
          }
        }
      }
    }
  }
  assert.ok(curves > 10000);
  assert.equal(intersections, 0);
});

// Internal shape stations have no arrival link. Recover their generating street
// from the quantized longitudinal station and appearance seed, before looking at
// survey direction. Do not select a parallel carriageway just because it agrees.
function shapeStationStreet(edges, x, z, heading, seed, delivery) {
  const names = new Set();
  for (const e of edges) {
    if (e.bore || e.noWalk || Math.abs(Math.sin(heading)*e.dx + Math.cos(heading)*e.dz) < .99999) continue;
    const along = (x-e.sx)*e.dx + (z-e.sz)*e.dz;
    const across = (x-e.sx)*e.rx + (z-e.sz)*e.rz;
    if (along < 3 || along > e.len-3 || Math.abs(across) > Math.min(28,e.half+10)) continue;
    const key = Math.min(e.from.id,e.to.id)*65536 + Math.max(e.from.id,e.to.id);
    const start = 3.2 + (key%7)*.1;
    const steps = Math.round((along-start)/1.14);
    let station = start;
    for (let n=0; n<steps; n++) station += 1.14;
    if (Math.abs(along-station) > .072) continue; // decimetre XZ quantization
    // On the narrowest strips a quantized centre can cross the road axis.
    const sides = Math.abs(across) <= .072 ? [-1, 1] : [Math.sign(across)];
    for (const side of sides) {
      const raw = (Math.imul(key ^ Math.round(station*10),0x45d9f3b) ^ (side*0x76f345)) >>> 0;
      const candidateSeed = delivery ? (raw & 0xfff0) + (raw%3===0 ? 14 : 12) : raw & 65535;
      if (seed === candidateSeed) names.add(e.name.toUpperCase());
    }
  }
  assert.equal(names.size,1,`Expected one generating street for internal parking station at ${x}, ${z}`);
  return names.values().next().value;
}

// Independent of the road-network builder: classify the baked nose against
// active survey centrelines. At a join, adjacent CNNs can both cover a bay.
test('parallel bays follow signed DataSF travel on their own kerb', { skip: needsRaw('datasf/streets-city.geojson') }, async () => {
  const cells = new Map();
  const streets = readline.createInterface({
    input: fs.createReadStream(path.join(RAW, 'datasf/streets-city.geojson')),
  });
  for await (const line of streets) {
    if (!line.startsWith('{"type":"Feature",')) continue;
    const { properties: f, geometry: g } = JSON.parse(line.replace(/,$/, ''));
    if (!f.active || !['T', 'F', 'B'].includes(f.oneway)) continue;
    const points = g.coordinates.map((c) => toWorld(...c));
    for (let i = 1; i < points.length; i++) {
      const [x, z] = points[i - 1], [bx, bz] = points[i], len = Math.hypot(bx - x, bz - z);
      if (!len) continue;
      const seg = { x, z, len, dx: (bx - x) / len, dz: (bz - z) / len, f };
      for (
        let gx = Math.floor((Math.min(x, bx) - 30) / 32);
        gx <= Math.floor((Math.max(x, bx) + 30) / 32);
        gx++
      ) {
        for (
          let gz = Math.floor((Math.min(z, bz) - 30) / 32);
          gz <= Math.floor((Math.max(z, bz) + 30) / 32);
          gz++
        ) {
          const key = `${gx},${gz}`;
          if (!cells.has(key)) cells.set(key, []);
          cells.get(key).push(seg);
        }
      }
    }
  }
  const links = fs.readFileSync(path.join(ROOT, 'provenance/core-parking-links.bin'));
  const generatorEdges = NYC.buildRoadNetwork(NYC.BLOCKS.map(block => ({...block, block})), []).edges;
  const wrong = [], ambiguous = [];
  for (let i = 0; i < header.count; i++) {
    const pos = offset + i * 16;
    if (b[pos + 14] & 4) continue;
    const x = b.readInt16LE(pos) / 10, z = b.readInt16LE(pos + 2) / 10, h = b.readInt16LE(pos + 6) / 10000;
    const link = NYC.GEO.roadGraph.links[links.readInt16LE(i * 2)],
      name = link ? NYC.GEO.roadGraph.names[link[2]] : shapeStationStreet(generatorEdges, x, z, h,
        b.readUInt16LE(pos+12), (b[pos+14]&8)!==0);
    const matches = [];
    for (const seg of cells.get(`${Math.floor(x / 32)},${Math.floor(z / 32)}`) ?? []) {
      const { dx, dz, len, f } = seg, dot = Math.sin(h) * dx + Math.cos(h) * dz;
      const along = (x - seg.x) * dx + (z - seg.z) * dz, side = (z - seg.z) * dx - (x - seg.x) * dz;
      const distance = Math.hypot(side, Math.max(0, -along, along - len));
      if (Math.abs(dot) < .65 || distance > 30) continue;
      const good = dot * (f.oneway === 'T' ? -1 : f.oneway === 'F' ? 1 : Math.sign(side)) > 0;
      matches.push({
        name: f.streetname,
        cnn: f.cnn,
        distance,
        good,
        covers: Math.abs(dot) >= .8 && distance <= 20 && along > -1 && along < len + 1,
      });
    }
    matches.sort((a, b) =>
      Number(b.name === name) - Number(a.name === name) || a.distance - b.distance ||
      String(a.cnn).localeCompare(String(b.cnn))
    );
    const nearest = matches[0];
    if (nearest?.good) {
      // Nearly equidistant overlapping carriageways can prescribe opposite
      // directions even when the nearest one agrees with this pose.
      if (matches.some(m => m.covers && m.name === nearest.name && !m.good &&
          m.cnn !== nearest.cnn && m.distance - nearest.distance < 1)) {
        ambiguous.push([x, z, nearest.name, nearest.cnn]);
      }
      continue;
    }
    const alternatives = matches.filter((m) => m.name === nearest?.name && m.covers);
    const entry = [x, z, nearest?.name, nearest?.cnn];
    if (nearest && (!alternatives.length || alternatives.some((m) => m.good))) ambiguous.push(entry);
    else wrong.push(entry);
  }
  console.log('Raw heading ambiguities (x,z,street,CNN):', JSON.stringify(ambiguous));
  assert.deepEqual(wrong, []);
});

test('each surrendered lane intersects an occupied row on its own directed stretch', () => {
  const ledger = JSON.parse(fs.readFileSync(path.join(ROOT, 'provenance/core-parking-lanes.json')));
  const unreserved = coreParkingSites({
    buf: b.buffer.slice(b.byteOffset, b.byteOffset + b.length),
    header,
    offset,
  });
  const empty = [];
  for (const row of ledger) {
    const e = row.sx === undefined ? network.edges[row.edge] : { ...row, rx: -row.dz, rz: row.dx };
    for (const i of row.removed) {
      const ids = new Set();
      for (const night of [true, false]) {
        unreserved.visit(
          e.sx + e.dx * e.len / 2,
          e.sz + e.dz * e.len / 2,
          e.len / 2 + 24,
          night,
          (id, x, y, z, h) => {
            const t = (x - e.sx) * e.dx + (z - e.sz) * e.dz, o = (x - e.sx) * e.rx + (z - e.sz) * e.rz;
            const width = 1.13 * Math.abs(e.rx * Math.cos(h) - e.rz * Math.sin(h)) +
              2.5 * Math.abs(e.rx * Math.sin(h) + e.rz * Math.cos(h));
            if (t >= 0 && t <= e.len && Math.abs(o - row.oldOffsets[i]) < width + 1.7) ids.add(id);
          },
        );
      }
      if (ids.size < 2) empty.push([row.link, i]);
    }
  }
  assert.equal(empty.length, 0, JSON.stringify(empty.slice(0, 12)));
});

test('all existing kerb ramps clear the body and door zone by a metre', { skip: needsRaw('datasf/curb-ramps-city.geojson') }, async () => {
  const fresh = coreParkingSites({
    buf: b.buffer.slice(b.byteOffset, b.byteOffset + b.length),
    header,
    offset,
  });
  let conflicts = 0, ramps = 0;
  for await (
    const line of readline.createInterface({
      input: fs.createReadStream(path.join(RAW, 'datasf/curb-ramps-city.geojson')),
    })
  ) {
    if (!line.startsWith('{"type":"Feature",')) continue;
    const g = JSON.parse(line.replace(/,$/, ''));
    if (g.properties.crexist !== '1') continue;
    const [x, z] = toWorld(...g.geometry.coordinates);
    ramps++;
    fresh.visit(x, z, 6, null, (_id, px, py, pz, h) => {
      const w = Math.abs((x - px) * Math.cos(h) - (z - pz) * Math.sin(h));
      const l = Math.abs((x - px) * Math.sin(h) + (z - pz) * Math.cos(h));
      if (Math.hypot(Math.max(0, w - 1.93), Math.max(0, l - 2.5)) < 1) conflicts++;
    });
  }
  assert.ok(ramps > 10000);
  assert.equal(conflicts, 0);
});
