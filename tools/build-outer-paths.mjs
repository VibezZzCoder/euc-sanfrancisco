#!/usr/bin/env node
// MIT © 2026 VibezZzCoder. Swept-path facts for the outer traffic bubble (js/sf-outer-traffic.js), measured on the
// drawn street field (js/sf-region-streets.js createStreetLayer, the same field the street layer draws and the rider
// rides), per link of data/region/streets.bin:
//   car[link]   up to two lateral intervals (link frame, positive normal (-uz, ux), cm) where a car centre keeps the
//               widest outer body (half width 0.92 m) plus a 0.15 m margin on the carriageway, at every station from
//               7 m inside each end every 2 m (the junction mouths are the moves' business);
//   walk[link]  per side, the interval of distances from the centre line where a walker (0.3 m half width) stays on
//               the drawn sidewalk at every station (every 0.25 m between the junction mouths);
//   laneDrops   (way, lane) whose car footprint (tools/outer-footprint.mjs: the oriented rectangle of the widest car
//               with its margin and 8 cm more across, 15 cm more along, every 0.25 m along the whole way) leaves the carriageway or overlaps a
//               parked space, after a refit (laneShifts: the lane moved across by up to 0.8 m) was tried;
//   moves       junction moves (in arc, out arc) whose footprint (every 0.25 m along lane end, curve and next lane
//               start, every lane pair a car may use) does either, after a refit (moveHandles: the curve with other
//               handle lengths) was tried: taken out of the network;
//   stopPaint   per link, bit 0 / bit 1: a stop bar at end A / end B where the bubble stops and the street layer
//               paints none (js/sf-region-streets.js draws it in the tile's own white paint).
// Parking suppressions (written into js/sf-outer-parking.js and provenance/outer-parking-suppressions.json, an input
// to the final parking bake), in this order: (1) on a one-way link whose single lane is narrower than 3.5 m between
// the parked rows, the kerb with fewer spaces parks nowhere (ties: not the garage side, else the left kerb); (2) a
// parked space that the footprint of a way's only lane or of a straight move (a through street's direction) cannot
// avoid is suppressed alone; every other conflict drops the lane or forbids the move.
// The network is the runtime one, built with these bands and the parked-car package's per-kerb flags
// (data/region/parking-outer.bin) after suppression, as in the browser. `--check` rebuilds and compares bytes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const OUT = 'data/region/outer-paths.bin', PROV = 'provenance/outer-paths.json';
const STREETS = 'data/region/streets.bin.gz', MODULE = 'js/sf-outer-traffic.js', FIELD = 'js/sf-region-streets.js';
const { streetGraph, createStreetLayer, downtown } = await import(pathToFileURL(path.join(root, FIELD)));
const { prepareOuterNetwork, createOuterTraffic, outerFacts, outerPaths } = await import(pathToFileURL(path.join(root, MODULE)));
const PARKING = 'data/region/parking-outer.bin.gz';
const PARK_MODULE = 'js/sf-outer-parking.js', SUPPRESS = 'provenance/outer-parking-suppressions.json';
const { readOuterParking, parkingOnFor } = await import(pathToFileURL(path.join(root, PARK_MODULE)));
const { footprint, PARK_HALF_W } = await import(pathToFileURL(path.join(root, 'tools/outer-footprint.mjs')));

function loadBin(file) {
  const raw = gunzipSync(fs.readFileSync(path.join(root, file)));
  const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length);
  const n = new DataView(buf).getUint32(4, true);
  return { buf, header: JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))), offset: 8 + n };
}
const graph = streetGraph(loadBin('data/region/streets.bin.gz'));
// the parked-car package's spaces and per-kerb flags, raw and after a suppression list
const parkingBin = loadBin(PARKING);
const parkingWith = (list) => readOuterParking(parkingBin, { suppress: list });
const raw = parkingWith(null);
const trafficFacts = outerFacts(loadBin('data/region/outer-traffic.bin.gz'), graph.count);
const factsOf = (parking) => ({ ...trafficFacts, parkingOn: parkingOnFor(parking) });
const facts = factsOf(raw);
// Western Golden Gate Park's car-free route and service roads (js/sf-gg-west.js owns the lists; the browser passes the
// same set as carFree): no lane, move, stop bar or suppression is measured on them.
const ggWestText = fs.readFileSync(path.join(root, 'js/sf-gg-west.js'), 'utf8');
const cnnList = (name) => { const m = ggWestText.match(new RegExp(`export const ${name} = \\[([\\d,\\s]+)\\]`)); if (!m) throw Error('No ' + name + ' in sf-gg-west.js'); return JSON.parse('[' + m[1] + ']'); };
const carFree = new Set([...cnnList('CAR_FREE'), ...cnnList('SERVICE_ONLY')]);
const L = graph.count, NONE = -32768;
export const CAR_HALF = 0.92 + 0.15, WALK_HALF = 0.3, STEP = 0.1, CAR_STATION = 2, WALK_STATION = 0.25, LANE_STEP = 0.25, MOVE_STEP = 0.25, GROW = 0.08, GROW_LENGTH = 0.15;

// -- the field, tile by tile (flat ground: only the plan matters) --------------------------------------------------
const flat = { x0: -20000, z0: -20000, step: 40000, w: 2, h: 2, heights: new Float32Array(4) };
const layer = createStreetLayer(graph, flat), tiles = new Map(), out = new Float64Array(5);
let tilesBuilt = 0;
function field(x, z) {
  const tx = Math.floor(x / 64), tz = Math.floor(z / 64), key = tx * 8192 + tz;
  let t = tiles.get(key);
  if (t === undefined) {
    if (tiles.size > 1500) tiles.clear();
    t = layer.tile(tx, tz) ?? null; tiles.set(key, t); tilesBuilt++;
  }
  if (!t) return 2; // nothing drawn here: not road, not walk
  t.sample(x, z, out);
  return out[0] < 0 ? 0 : out[1] <= 0 ? 1 : 2; // 0 carriageway, 1 sidewalk, 2 neither
}
export { field };

// -- bands per link ----------------------------------------------------------------------------------------------
// junction mouths (crosswalk middles) from the network as built without paths: a walk line runs between them
const plain = prepareOuterNetwork(graph, { downtown, ...facts, carFree });
export const walkStart = (net, i, end) => (net.degree[end ? net.nodeB[i] : net.nodeA[i]] >= 3 ? Math.max(7, net.mouth[i * 2 + end] + 1) : 7);
const car = new Int16Array(L * 4).fill(NONE), walk = new Int16Array(L * 4).fill(NONE);
const inDowntown = (x, z) => x >= downtown.x0 - 2 && x <= downtown.x1 + 2 && z >= downtown.z0 - 2 && z <= downtown.z1 + 2;
// links in tile order, so consecutive links reuse built tiles
const order = [...Array(L).keys()].map((i) => { const e = graph.edge(i); return [i, Math.floor((e.ax + e.bx) / 128) * 8192 + Math.floor((e.az + e.bz) / 128)]; })
  .sort((a, b) => a[1] - b[1]).map((r) => r[0]);
function intervals(ok, o0) {
  const list = [];
  for (let k = 0; k < ok.length; k++) {
    if (!ok[k]) continue;
    let j = k; while (j + 1 < ok.length && ok[j + 1]) j++;
    list.push([o0 + k * STEP, o0 + j * STEP]); k = j;
  }
  return list;
}
for (const i of order) {
  const e = graph.edge(i);
  if (e.footway || (inDowntown(e.ax, e.az) && inDowntown(e.bx, e.bz))) continue;
  const stationsEvery = (step) => { const list = []; if (e.length < 14) list.push(e.length / 2); else { for (let t = 7; t < e.length - 7; t += step) list.push(t); list.push(e.length - 7); } return list; };
  const oMin = -(Math.max(e.left, e.curbLeft) + 1), oMax = Math.max(e.right, e.curbRight) + 1;
  const n = Math.ceil((oMax - oMin) / STEP) + 1;
  const carOk = new Uint8Array(n).fill(1), walkPos = new Uint8Array(n).fill(1);
  const cls = new Uint8Array(n);
  const reach = Math.ceil(CAR_HALF / STEP), wr = Math.ceil(WALK_HALF / STEP);
  // car: the carriageway between the kerbs (and a little beyond, for drawn kerbs off the surveyed line)
  const cMin = Math.max(0, Math.floor((-(e.curbLeft + 1) - oMin) / STEP)), cMax = Math.min(n - 1, Math.ceil((e.curbRight + 1 - oMin) / STEP));
  for (const t of stationsEvery(CAR_STATION)) {
    const cx = e.ax + e.ux * t, cz = e.az + e.uz * t;
    for (let k = cMin; k <= cMax; k++) { const o = oMin + k * STEP; cls[k] = field(cx - e.uz * o, cz + e.ux * o); }
    for (let k = 0; k < n; k++) {
      if (!carOk[k]) continue;
      let c = k - reach >= cMin && k + reach <= cMax;
      for (let d = -reach; d <= reach && c; d++) c = cls[k + d] === 0;
      if (!c) carOk[k] = 0;
    }
  }
  // walk: from 1 m inside each kerb out to the walk's outer edge and 1 m beyond, both sides
  const sideRange = [[Math.max(0, Math.floor((e.curbRight - 1 - oMin) / STEP)), n - 1], [0, Math.min(n - 1, Math.ceil((-(e.curbLeft - 1) - oMin) / STEP))]];
  const w0 = walkStart(plain, i, 0), w1 = e.length - walkStart(plain, i, 1);
  const walkStations = [];
  if (w1 < w0) walkStations.push(e.length / 2); else { for (let t = w0; t < w1; t += WALK_STATION) walkStations.push(t); walkStations.push(w1); }
  for (const t of walkStations) {
    const cx = e.ax + e.ux * t, cz = e.az + e.uz * t;
    for (const [k0, k1] of sideRange) for (let k = k0; k <= k1; k++) { const o = oMin + k * STEP; cls[k] = field(cx - e.uz * o, cz + e.ux * o); }
    for (const [k0, k1] of sideRange) for (let k = k0; k <= k1; k++) {
      if (!walkPos[k]) continue;
      let w = k - wr >= k0 && k + wr <= k1;
      for (let d = -wr; d <= wr && w; d++) w = cls[k + d] === 1;
      if (!w) walkPos[k] = 0;
    }
  }
  // (cells between the two scanned side ranges were never walk)
  for (let k = sideRange[1][1] + 1; k < sideRange[0][0]; k++) walkPos[k] = 0;
  const cars = intervals(carOk, oMin).sort((a, b) => (b[1] - b[0]) - (a[1] - a[0])).slice(0, 2).sort((a, b) => a[0] - b[0]);
  cars.forEach(([a, b], k) => { car[i * 4 + 2 * k] = Math.round(a * 100); car[i * 4 + 2 * k + 1] = Math.round(b * 100); });
  // walk: on each side the interval nearest the kerb (the sidewalk beside this street), as distances from the centre
  const walks = intervals(walkPos, oMin);
  const pos = walks.filter(([a]) => a > 0).sort((a, b) => a[0] - b[0])[0];
  const neg = walks.filter(([, b]) => b < 0).sort((a, b) => b[1] - a[1])[0];
  if (pos) { walk[i * 4] = Math.round(pos[0] * 100); walk[i * 4 + 1] = Math.round(pos[1] * 100); }
  if (neg) { walk[i * 4 + 2] = Math.round(-neg[1] * 100); walk[i * 4 + 3] = Math.round(-neg[0] * 100); }
}

// -- the network, its lanes, moves and the parking they meet ---------------------------------------------------------
function encode(movesList, dropList = [], stopPaint = null, shiftList = [], handleList = []) {
  const at = L * 16 + movesList.length * 4 + dropList.length * 4, at2 = at + shiftList.length * 4;
  let json = Buffer.from(JSON.stringify({ format: 'sf-outer-paths', version: 3, links: L, moves: movesList.length / 2, laneDrops: dropList.length / 2,
    laneShifts: shiftList.length / 3, moveHandles: handleList.length / 3,
    layout: { car: 0, walk: L * 8, moves: L * 16, laneDrops: L * 16 + movesList.length * 4, laneShifts: at, moveHandles: at2, stopPaint: at2 + handleList.length * 4 }, units: 'cm', none: NONE }));
  json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 32)]);
  const head = Buffer.alloc(8); head.write('SFB1'); head.writeUInt32LE(json.length, 4);
  return Buffer.concat([head, json, Buffer.from(car.buffer), Buffer.from(walk.buffer), Buffer.from(Int32Array.from(movesList).buffer),
    Buffer.from(Int32Array.from(dropList).buffer), Buffer.from(Int32Array.from(shiftList).buffer), Buffer.from(Int32Array.from(handleList).buffer), Buffer.from(stopPaint ?? new Uint8Array(L))]);
}
function asBin(bytes) { const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length); const n = new DataView(buf).getUint32(4, true);
  return { buf, header: JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))), offset: 8 + n }; }
const host = { groundY: () => 0, normalAt: (x, z, o) => { o.x = 0; o.y = 1; o.z = 0; return o; }, signalPhase: () => 'green', writeBody: (b) => b };
function build(parking, drops = [], forbidden = [], shifts = [], handles = []) {
  const net = prepareOuterNetwork(graph, { downtown, carFree, ...factsOf(parking), paths: outerPaths(asBin(encode(forbidden, drops, null, shifts, handles)), L) });
  return { net, sim: createOuterTraffic(net, host) };
}
const fpOf = (parking) => Object.assign(footprint({ field, graph, parking, skip: parking.gone, grow: GROW, growLength: GROW_LENGTH }),
  { exact: footprint({ field, graph, parking, skip: parking.gone }) });
const name = (i) => graph.edge(i).name;
const where = (x, z) => [Math.round(x * 100) / 100, Math.round(z * 100) / 100];

// 1. Width beside parking: a one-way link with one live lane and parked rows on both kerbs keeps 3.5 m between the
// rows' inner envelope edges, or its kerb with fewer spaces parks nowhere
const spacesOf = new Map();
for (let k = 0; k < raw.count; k++) (spacesOf.get(raw.link[k]) ?? spacesOf.set(raw.link[k], []).get(raw.link[k])).push(k);
function rows(i) {
  const e = graph.edge(i), r = { pos: Infinity, neg: Infinity, nPos: 0, nNeg: 0, garPos: 0, garNeg: 0 };
  for (const k of spacesOf.get(i) ?? []) {
    const o = -(raw.x[k] - e.ax) * e.uz + (raw.z[k] - e.az) * e.ux;
    if (raw.side[k] > 0) { r.pos = Math.min(r.pos, o - PARK_HALF_W); r.nPos++; if (raw.flags[k] & 4) r.garPos++; }
    else { r.neg = Math.min(r.neg, -o - PARK_HALF_W); r.nNeg++; if (raw.flags[k] & 4) r.garNeg++; }
  }
  // the narrower of the rows' real gap and the nominal one (kerb to kerb less two 2.2 m strips: what the lanes are fitted to)
  r.width = Math.min(r.pos + r.neg, e.curbLeft + e.curbRight - 4.4);
  return r;
}
const strips = [], stripNotes = [], twoWayNarrow = [];
{
  const { net } = build(raw);
  for (let i = 0; i < L; i++) {
    if ((raw.linkSides[i] & 3) !== 3 || !(net.live[2 * i] || net.live[2 * i + 1])) continue;
    const e = graph.edge(i), r = rows(i);
    if (!Number.isFinite(r.width)) continue;
    if (e.direction) {
      const arc = net.live[2 * i] ? 2 * i : 2 * i + 1;
      if (net.laneCount[arc] !== 1 || r.width >= 3.5) continue;
      const side = r.nPos !== r.nNeg ? (r.nPos < r.nNeg ? 1 : -1) : r.garPos !== r.garNeg ? (r.garPos > r.garNeg ? -1 : 1) : -1;
      strips.push([i, side]);
      stripNotes.push({ edgeIndex: i, side, street: e.name, at: where((e.ax + e.bx) / 2, (e.az + e.bz) / 2), widthBetweenRows: +r.width.toFixed(2),
        spaces: side > 0 ? r.nPos : r.nNeg, otherKerbSpaces: side > 0 ? r.nNeg : r.nPos,
        reason: `one-way single lane ${r.width.toFixed(2)} m between the parked rows (contract 3.5 m): the kerb with fewer spaces parks nowhere` });
    } else if (net.live[2 * i] && net.live[2 * i + 1] && r.width < 6) twoWayNarrow.push({ edgeIndex: i, street: e.name, at: where(e.ax, e.az), width: +r.width.toFixed(2) });
  }
}

// 2. Lanes and moves against the drawn carriageway and the parked spaces left after (1)
// each pose with its own heading and the previous pose's (a lane's heading jumps at a kink between links: the car turns
// there, its corners sweeping between the two)
function poseCheck(fp, spaces) {
  let pdx = NaN, pdz = NaN;
  const state = { off: false };
  state.at = (x, z, dx, dz) => {
    for (const [hx, hz] of pdx === pdx ? [[dx, dz], [pdx, pdz]] : [[dx, dz]]) {
      if (!state.off && !fp.onRoad(x, z, hx, hz)) state.off = true;
      const k = fp.parkedHit(x, z, hx, hz); if (k >= 0) spaces.add(k);
    }
    pdx = dx; pdz = dz;
  };
  state.reset = () => { pdx = pdz = NaN; };
  return state;
}
// (and at the stations of the whole-graph test, tests/sf-outer-traffic.test.mjs: lanes every 1.27 m, moves every
// 1.17 m, no extra margin; point samples can always step over a feature smaller than their spacing)
function sweepLane(sim, fp, w, lane, spaces) {
  const c = poseCheck(fp, spaces), e = poseCheck(fp.exact, spaces);
  sim.qaLane(w, lane, LANE_STEP, c.at);
  sim.qaLane(w, lane, 1.27, e.at);
  return c.off || e.off;
}
function sweepMove(net, sim, fp, w, x, spaces) {
  const c = poseCheck(fp, spaces), e = poseCheck(fp.exact, spaces);
  for (const lane of sim.movesLanes(w, x)) for (let lx = 0; lx < net.wayLanes[x]; lx++) {
    c.reset(); sim.qaMove(w, lane, x, lx, MOVE_STEP, c.at);
    e.reset(); sim.qaMove(w, lane, x, lx, 1.17, e.at);
  }
  return c.off || e.off;
}
const spaces = new Set(), spaceNotes = new Map();
const list = () => ({ strips, spaces: [...spaces].sort((a, b) => a - b) });
const laneDrops = [], laneShifts = [], dropNotes = { offCarriageway: 0, parked: 0 }, shiftNotes = { lanes: 0, histogramCm: {} };
// a lane refitted inside the carriageway: shifted across along its whole way (smallest shift first, right before
// left), keeping 2.6 m from the other lanes of its direction, 2.4 m from the opposite direction's innermost lane and,
// on a two-way link, 1.15 m to its side of the centre line
const SHIFTS = [];
for (let d = 10; d <= 80; d += 10) SHIFTS.push(d / 100, -d / 100);
function refit(net, sim, fp, w, j) {
  const arcs = [];
  for (let k = net.wayStart[w]; k < net.wayStart[w + 1]; k++) if (j < net.laneCount[net.wayArcs[k]]) arcs.push(net.wayArcs[k]);
  const off = net.laneOff;
  for (const d of SHIFTS) {
    let ok = true;
    for (const a of arcs) {
      const o = off[a * 3 + j] + d;
      // (a two-way link's lanes keep 1.15 m to their side of the centre line)
      if (!graph.edge(a >> 1).direction && o < 1.15) ok = false;
      for (let q = 0; q < net.laneCount[a] && ok; q++) if (q !== j && Math.abs(o - off[a * 3 + q]) < 2.6) ok = false;
      const b = a ^ 1;
      for (let q = 0; q < net.laneCount[b] && ok; q++) if (o + off[b * 3 + q] < 2.4) ok = false;
      if (!ok) break;
    }
    if (!ok) continue;
    for (const a of arcs) off[a * 3 + j] += d;
    const s = new Set();
    if (!sweepLane(sim, fp, w, j, s) && !s.size) return d;
    for (const a of arcs) off[a * 3 + j] -= d;
  }
  return 0;
}
for (let round = 0; ; round++) {
  // lanes along whole ways, every 1 m: refitted where a shift clears them; a way keeps its last lane by suppressing
  // the spaces that lane meets; any other lane that still fails goes
  if (round > 6) throw Error('lane suppression did not settle');
  const parking = parkingWith(list()), fp = fpOf(parking), { net, sim } = build(parking);
  laneDrops.length = 0; laneShifts.length = 0; dropNotes.offCarriageway = dropNotes.parked = 0; shiftNotes.lanes = 0; shiftNotes.histogramCm = {};
  let added = 0;
  for (let w = 0; w < net.W; w++) {
    if (!net.liveWay[w]) continue;
    const results = [];
    for (let lane = 0; lane < net.wayLanes[w]; lane++) {
      const s = new Set(), off = sweepLane(sim, fp, w, lane, s);
      if (off || s.size) {
        const d = refit(net, sim, fp, w, lane);
        if (d) { laneShifts.push(net.firstArc(w), lane, Math.round(d * 100)); shiftNotes.lanes++; shiftNotes.histogramCm[Math.round(d * 100)] = (shiftNotes.histogramCm[Math.round(d * 100)] || 0) + 1; results.push({ lane, off: false, s: new Set() }); continue; }
      }
      results.push({ lane, off, s });
    }
    const keepers = results.filter((r) => !r.off && !r.s.size);
    if (!keepers.length) {
      // the way would lose its direction: keep the lane on the carriageway that meets the fewest spaces
      const best = results.filter((r) => !r.off).sort((a, b) => a.s.size - b.s.size)[0];
      if (best) {
        for (const k of best.s) if (!spaces.has(k)) { spaces.add(k); added++; spaceNotes.set(k, { why: 'the only lane of its way in this direction', way: w, lane: best.lane, street: name(net.lastArc(w) >> 1) }); }
        best.s.clear();
      }
    }
    for (const r of [...results].reverse()) if (r.off || r.s.size) { laneDrops.push(net.firstArc(w), r.lane); dropNotes[r.off ? 'offCarriageway' : 'parked']++; }
  }
  if (!added) break;
}
const forbidden = [], moveHandles = [], moveNotes = { offCarriageway: 0, parked: 0, refitted: 0 };
let movesChecked = 0;
// a move refitted inside the carriageway: its curve with other handle lengths (a share of the chord; the default is
// 0.6 for a turn and 0.38 straight on), tried in this order
const HANDLES = { turn: [0.45, 0.75, 0.3, 0.9, 0.2], straight: [0.25, 0.5, 0.15, 0.6, 0.08] };
for (let round = 0; ; round++) {
  // junction moves, every 0.4 m, every lane pair: refitted where another curve clears them; a straight move (the
  // street's own direction through the junction) keeps going by suppressing the spaces it meets; any other is forbidden
  if (round > 6) throw Error('move suppression did not settle');
  const parking = parkingWith(list()), fp = fpOf(parking), { net, sim } = build(parking, laneDrops, [], laneShifts);
  forbidden.length = 0; moveHandles.length = 0; moveNotes.offCarriageway = moveNotes.parked = moveNotes.refitted = 0; movesChecked = 0;
  const trial = new Map();
  net.moveHandle = (a, b) => trial.get(a * 2 ** 20 + b);
  let added = 0;
  for (let w = 0; w < net.W; w++) {
    if (!net.liveWay[w]) continue;
    const n = net.wayTo[w];
    for (let k = net.wayOutStart[n]; k < net.wayOutStart[n + 1]; k++) {
      const x = net.wayOut[k];
      if (!net.liveWay[x] || !net.wayTurnOk(w, x)) continue;
      movesChecked++;
      let s = new Set(), off = sweepMove(net, sim, fp, w, x, s);
      if (off || s.size) {
        const key = net.lastArc(w) * 2 ** 20 + net.firstArc(x);
        for (const f of HANDLES[sim.turnOf(w, x) === 0 ? 'straight' : 'turn']) {
          trial.set(key, f);
          const s2 = new Set();
          if (!sweepMove(net, sim, fp, w, x, s2) && !s2.size) { moveHandles.push(net.lastArc(w), net.firstArc(x), Math.round(f * 100)); moveNotes.refitted++; off = false; s = s2; break; }
          trial.delete(key);
        }
        if (trial.has(key)) continue;
      }
      if (!off && s.size && sim.turnOf(w, x) === 0) {
        for (const q of s) if (!spaces.has(q)) { spaces.add(q); added++; spaceNotes.set(q, { why: 'a straight move through the junction', way: w, to: x, street: name(net.lastArc(w) >> 1) }); }
        continue;
      }
      if (off || s.size) { forbidden.push(net.lastArc(w), net.firstArc(x)); moveNotes[off ? 'offCarriageway' : 'parked']++; }
    }
  }
  if (!added) break;
}
// lanes again with every suppression: a space suppressed for a move can only free a lane, never block one
{
  const parking = parkingWith(list()), fp = fpOf(parking), { net, sim } = build(parking, laneDrops, forbidden, laneShifts, moveHandles);
  let left = 0;
  for (let w = 0; w < net.W; w++) {
    if (!net.liveWay[w]) continue;
    for (let lane = 0; lane < net.wayLanes[w]; lane++) { const s = new Set(); if (sweepLane(sim, fp, w, lane, s) || s.size) left++; }
    const n = net.wayTo[w];
    for (let k = net.wayOutStart[n]; k < net.wayOutStart[n + 1]; k++) {
      const x = net.wayOut[k];
      if (!net.liveWay[x] || !net.wayTurnOk(w, x)) continue;
      const s = new Set(); if (sweepMove(net, sim, fp, w, x, s) || s.size) left++;
    }
  }
  if (left) throw Error(`${left} lanes or moves still leave the carriageway or meet a parked space`);
}

// 3. Stop bars: every approach the bubble stops at whose link end the street layer paints no bar
const final = build(parkingWith(list()), laneDrops, forbidden, laneShifts, moveHandles), fnet = final.net;
const stopPaint = new Uint8Array(L), stopNotes = {};
for (let w = 0; w < fnet.W; w++) {
  if (!fnet.liveWay[w] || final.sim.control(w) === 0) continue;
  const a = fnet.lastArc(w), i = a >> 1, atB = !(a & 1), e = graph.edge(i);
  if (graph.degree[atB ? e.b : e.a] < 3) continue;
  // the layer's own rule (sf-region-streets.js makeTile): a bar where the end has control bits, a crosswalk and at
  // least 3 m between the two mouths
  const mouthA = Math.abs(e.crossings?.[0]) / 100 || e.half + 2.25, mouthB = Math.abs(e.crossings?.[1]) / 100 || e.half + 2.25;
  const start = graph.degree[e.a] >= 3 ? mouthA + 3.75 : 0, end = e.length - (graph.degree[e.b] >= 3 ? mouthB + 3.75 : 0);
  const bits = atB ? e.controls >> 2 : e.controls & 3, crosswalk = !(e.crossings?.[atB ? 1 : 0] < 0);
  if (bits && crosswalk && end - start >= 3) continue;
  stopPaint[i] |= atB ? 2 : 1;
  const why = bits === 2 ? 'signal (no heads)' : bits ? 'survey stop' : 'unmarked junction';
  stopNotes[why] = (stopNotes[why] || 0) + 1;
}

const output = encode(forbidden, laneDrops, stopPaint, laneShifts, moveHandles), compressed = gzipSync(output, { level: 9 });
let carLinks = 0, walkSides = 0, bars = 0;
for (let i = 0; i < L; i++) { if (car[i * 4] !== NONE) carLinks++; if (walk[i * 4] !== NONE) walkSides++; if (walk[i * 4 + 2] !== NONE) walkSides++; bars += (stopPaint[i] & 1) + (stopPaint[i] >> 1); }
// the suppression list, in the parking module (between its markers) and with reasons in provenance
const S = list();
const rowsOf = (items, per) => items.map((v, k) => (k % per === 0 ? '\n  ' : ' ') + JSON.stringify(v)).join(',');
const block = `// BEGIN SUPPRESSIONS (generated)\nexport const OUTER_PARKING_SUPPRESSED = Object.freeze({\n strips: [${rowsOf(S.strips, 8)}\n ],\n spaces: [${rowsOf(S.spaces, 12)}\n ],\n});\n// END SUPPRESSIONS`;
const moduleText = fs.readFileSync(path.join(root, PARK_MODULE), 'utf8');
const m0 = moduleText.indexOf('// BEGIN SUPPRESSIONS (generated)'), m1 = moduleText.indexOf('// END SUPPRESSIONS') + '// END SUPPRESSIONS'.length;
if (m0 < 0 || m1 < m0) throw Error('suppression markers missing in ' + PARK_MODULE);
const newModule = moduleText.slice(0, m0) + block + moduleText.slice(m1);
const suppressions = {
  description: 'Outer kerb parking suppressed for the outer traffic joint fit (tools/build-outer-paths.mjs). An input to the final parking bake (tools/build-outer-streetlife.mjs): a strip parks nowhere, a space is not placed.',
  rules: ['A one-way link whose single live lane is narrower than 3.5 m between the parked rows (inner envelope edges, half width 0.90 m) parks on one kerb only: the kerb with fewer spaces gives way (ties: not the garage side, else the left kerb, side -1).',
    'A parked space that the footprint (half width 1.07 m, half length 2.30 m, +3 cm) of the only lane of a way, or of a straight move through a junction, overlaps is suppressed alone; other conflicts drop the lane or forbid the move.'],
  strips: stripNotes,
  spaces: S.spaces.map((k) => ({ space: k, street: name(raw.link[k]), at: where(raw.x[k], raw.z[k]), side: raw.side[k], ...spaceNotes.get(k) })),
  twoWayBelow6m: { count: twoWayNarrow.length, examples: twoWayNarrow.slice(0, 12) },
};
const provenance = {
  description: 'Swept-path facts for the outer traffic bubble measured on the drawn street field: per-link car and walk bands, lanes and junction moves whose car footprint leaves the carriageway or meets a parked space, and stop bars where the bubble stops and the street layer paints none.',
  generator: 'tools/build-outer-paths.mjs',
  license: 'Derived from data/region/streets.bin (see provenance/data-sources.md); no download.',
  inputs: { [STREETS]: sha(fs.readFileSync(path.join(root, STREETS))), [MODULE]: sha(fs.readFileSync(path.join(root, MODULE))), [FIELD]: sha(fs.readFileSync(path.join(root, FIELD))),
    [PARKING]: sha(fs.readFileSync(path.join(root, PARKING))), 'tools/outer-footprint.mjs': sha(fs.readFileSync(path.join(root, 'tools/outer-footprint.mjs'))),
    ggWestCarFree: sha([...carFree].sort((a, b) => a - b).join(',')) },
  rules: { carHalfWidth: CAR_HALF, walkHalfWidth: WALK_HALF, lateralStep: STEP, footprintGrow: GROW, footprintGrowLength: GROW_LENGTH,
    stations: `car bands every ${CAR_STATION} m from 7 m inside each end; walk every ${WALK_STATION} m between the junction mouths (+1 m; 7 m at a bend); lanes every ${LANE_STEP} m; moves every ${MOVE_STEP} m, every lane pair a car may use` },
  counts: { links: L, carLinks, walkSides, movesChecked, movesForbidden: forbidden.length / 2, movesForbiddenBy: moveNotes, laneDrops: laneDrops.length / 2, laneDropsBy: dropNotes, laneShifts: shiftNotes,
    suppressedStrips: S.strips.length, suppressedSpaces: S.spaces.length, stopBars: bars, stopBarsBy: stopNotes, liveKm: +(fnet.liveLength / 1000).toFixed(2), tilesBuilt },
  outputs: { [OUT]: { sha256: sha(output), bytes: output.length }, [OUT + '.gz']: { sha256: sha(compressed), bytes: compressed.length } },
};
const files = { [OUT]: output, [OUT + '.gz']: compressed, [PROV]: Buffer.from(JSON.stringify(provenance, null, 2) + '\n'),
  [SUPPRESS]: Buffer.from(JSON.stringify(suppressions, null, 1) + '\n'), [PARK_MODULE]: Buffer.from(newModule) };
for (const [file, bytes] of Object.entries(files)) {
  if (check) { if (!fs.existsSync(path.join(root, file)) || !fs.readFileSync(path.join(root, file)).equals(bytes)) throw Error('Stale outer paths: ' + file); }
  else fs.writeFileSync(path.join(root, file), bytes);
}
console.log(JSON.stringify({ check, ...provenance.counts, bytes: output.length, compressed: compressed.length }));
