// Outer-city moving traffic (js/sf-outer-traffic.js): network rules on the real outer street graph and a seeded
// ten-minute census of the bubble, unwatched and watched; the whole network's swept paths against the drawn street
// field (the paths bake applied as the browser applies it); the named arterials both ways; two junction queues.
// Flat ground: this tests routes and rules, not heights.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { streetGraph, createStreetLayer, downtown } from '../js/sf-region-streets.js';
import { prepareOuterNetwork, createOuterTraffic, outerFacts, outerPaths, OUTER_CAR_CAP } from '../js/sf-outer-traffic.js';
import { readOuterParking, parkingOnFor, OUTER_PARKING_SUPPRESSED } from '../js/sf-outer-parking.js';
import { footprint } from '../tools/outer-footprint.mjs';

function loadGraph() {
  const raw = gunzipSync(readFileSync(new URL('../data/region/streets.bin.gz', import.meta.url)));
  const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length);
  const n = new DataView(buf).getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n)));
  return streetGraph({ buf, header, offset: 8 + n });
}
const graph = loadGraph();
function loadBin(name) {
  const raw = gunzipSync(readFileSync(new URL(`../data/region/${name}.gz`, import.meta.url)));
  const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length);
  const n = new DataView(buf).getUint32(4, true);
  return { buf, header: JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))), offset: 8 + n };
}
const paths = outerPaths(loadBin('outer-paths.bin'), graph.count);
// as the browser builds it: the parked-car package's per-kerb flags and the swept-path facts
const parking = readOuterParking(loadBin('parking-outer.bin')), parkingOn = parkingOnFor(parking);
const net = prepareOuterNetwork(graph, { downtown, ...outerFacts(loadBin('outer-traffic.bin'), graph.count), paths, parkingOn });

// city-config.js signalGroupPhase for two groups (SIGNAL_TIMING cycle 60, avenue amber 26, red 30, street amber 56)
function signalPhase(time, group) {
  const t = ((time % 60) + 60) % 60;
  if (group === 0) return t < 26 ? 'green' : t < 30 ? 'amber' : 'red';
  return t < 30 ? 'red' : t < 56 ? 'green' : 'amber';
}
const host = {
  groundY: () => 0, normalAt: (x, z, out) => { out.x = 0; out.y = 1; out.z = 0; return out; },
  signalPhase, writeBody: (body, v) => Object.assign(body, { x: v.x, z: v.z, headingY: v.yaw, halfWidthMetres: v.halfWidth, halfLengthMetres: v.half }),
};
const SUNSET = { x: -8250, z: 3971 };

test('outer network: no live arc in downtown, on a footway, against a one-way or without a way on', () => {
  assert.ok(net.sccSize > 8000, `largest strongly connected set of ways ${net.sccSize}`);
  let live = 0;
  for (let arc = 0; arc < net.A; arc++) {
    if (!net.live[arc]) continue;
    live++;
    const e = graph.edge(arc >> 1), fwd = arc & 1 ? -1 : 1;
    assert.ok(!e.footway, `footway ${e.name}`);
    assert.notEqual(e.name, 'GREAT HWY', 'a car on the Upper Great Highway');
    assert.ok(e.direction === 0 || e.direction === fwd, `against one-way ${e.name}`);
    for (const [x, z] of [[e.ax, e.az], [e.bx, e.bz]])
      assert.ok(!(x >= downtown.x0 - 2 && x <= downtown.x1 + 2 && z >= downtown.z0 - 2 && z <= downtown.z1 + 2), `downtown ${e.name}`);
    const w = net.arcWay[arc];
    assert.ok(net.liveWay[w], 'live arc on a way that is not live');
    if (net.lastArc(w) === arc) {
      let onward = 0;
      const n = net.wayTo[w];
      for (let k = net.wayOutStart[n]; k < net.wayOutStart[n + 1]; k++) if (net.liveWay[net.wayOut[k]] && net.wayTurnOk(w, net.wayOut[k])) onward++;
      assert.ok(onward > 0, `dead end after ${e.name}`);
    }
    // a two-way link's lanes keep to their side of the centre line (that every lane keeps the widest car on the
    // drawn carriageway is the swept-path test below: the surveyed kerb numbers are not the drawn kerb everywhere)
    for (let k = 0; k < net.laneCount[arc]; k++) {
      const off = net.laneOff[arc * 3 + k];
      if (!e.direction) assert.ok(off - 1.15 >= -1e-6, `two-way lane over the centre line on ${e.name}`);
    }
  }
  console.log('live arcs', live, 'of', net.A, 'live ways', net.liveWays, 'of', net.W, 'reasons', JSON.stringify(net.reasons), 'live km', (net.liveLength / 1000).toFixed(1));
});

function census(watched, F = SUNSET) {
  const sim = createOuterTraffic(net, host, { seed: watched ? 7 : 3 });
  const player = { active: false };
  // watched: a camera at the focus looking north with a 90 degree field; unwatched: nothing is ever seen
  // (r: the sphere radius the simulation passes as its margin, as the game's frustum test honours it)
  const visible = watched ? (x, z, r = 0) => { const dx = x - F.x, dz = z - F.z; return dz < r && Math.abs(dx) < -dz + r * 1.42; } : () => false;
  const dt = 1 / 20, stuck = new Map();
  let maxActive = 0, arcsVisited = new Set(), junctionCrossings = 0, worstStill = 0, overlaps = 0;
  let maxWalkers = 0, offWalk = 0, carOnWalker = 0, walkerStill = 0, offWalkWorst = 0;
  const wstill = new Map();
  const lastArc = new Map(), wasActive = new Map(), lastPos = new Map();
  let seenSpawns = 0, seenRetires = 0, farRetires = 0;
  for (let step = 0; step < 600 * 20; step++) {
    const t = step * dt;
    sim.update(dt, t, F.x, F.z, player, visible, watched ? 0 : 0, watched ? -1 : 0);
    let active = 0;
    for (const v of sim.vehicles) {
      if (step > 0 && v.active && !wasActive.get(v) && visible(v.x, v.z)) seenSpawns++;
      if (step > 0 && !v.active && wasActive.get(v) && visible(...lastPos.get(v))) {
        // the far safety cut (900 m, a car under half a degree wide) is reported, not failed
        if (Math.hypot(lastPos.get(v)[0] - F.x, lastPos.get(v)[1] - F.z) < 800) seenRetires++; else farRetires++;
      }
      wasActive.set(v, v.active);
      if (v.active) lastPos.set(v, [v.x, v.z]);
      if (!v.active) { stuck.delete(v); lastArc.delete(v); continue; }
      active++;
      assert.ok(net.liveWay[v.way], 'vehicle on a way that is not live');
      assert.ok(!(v.x > downtown.x0 && v.x < downtown.x1 && v.z > downtown.z0 && v.z < downtown.z1), 'vehicle inside downtown');
      arcsVisited.add(v.way);
      if (lastArc.get(v) !== undefined && lastArc.get(v) !== v.way) junctionCrossings++;
      lastArc.set(v, v.way);
      const still = v.speed < 0.1 ? (stuck.get(v) || 0) + dt : 0;
      stuck.set(v, still);
      worstStill = Math.max(worstStill, still);
    }
    let wa = 0;
    for (const p of sim.walkers) {
      if (!p.active) { wstill.delete(p); continue; }
      wa++;
      const st = p.v < 0.05 && p.pause <= 0 && !p.waiting ? (wstill.get(p) || 0) + dt : 0;
      wstill.set(p, st); walkerStill = Math.max(walkerStill, st);
    }
    maxWalkers = Math.max(maxWalkers, wa);
    if (step % 20 === 0) {
      // a walker off its walk: in the carriageway (between the kerbs of its link) except on a crosswalk leg
      for (const p of sim.walkers) {
        if (!p.active || p.crossNode >= 0 || p.leg !== p.legCount - 1) continue;
        const e = graph.edge(p.link), t = (p.x - e.ax) * e.ux + (p.z - e.az) * e.uz;
        if (t < 2 || t > e.length - 2) continue; // corners belong to the junction
        const lat = -(p.x - e.ax) * e.uz + (p.z - e.az) * e.ux;
        if (lat > -e.curbLeft && lat < e.curbRight) { offWalk++; offWalkWorst = Math.max(offWalkWorst, Math.min(lat + e.curbLeft, e.curbRight - lat)); }
      }
      for (const p of sim.walkers) if (p.active) for (const v of sim.vehicles) {
        if (!v.active) continue;
        const dx = p.x - v.x, dz = p.z - v.z, fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
        if (Math.abs(dx * fx + dz * fz) < v.half + 0.1 && Math.abs(dx * fz - dz * fx) < v.halfWidth + 0.1) carOnWalker++;
      }
      const act = sim.vehicles.filter((v) => v.active);
      for (let i = 0; i < act.length; i++) for (let j = i + 1; j < act.length; j++) {
        const a = act[i], b = act[j];
        if (Math.hypot(a.x - b.x, a.z - b.z) < 2.0) overlaps++;
      }
    }
    maxActive = Math.max(maxActive, active);
  }
  return { maxActive, maxWalkers, offWalk, offWalkWorst, carOnWalker, walkerStill, crossings: sim.walkerStats.crossings, arcs: arcsVisited.size, junctionCrossings, worstStill, overlaps, seenSpawns, seenRetires, farRetires, stats: sim.stats };
}

test('ten simulated minutes round the Outer Sunset, unwatched: everyone keeps moving', () => {
  const r = census(false);
  console.log('unwatched', JSON.stringify(r));
  assert.ok(r.maxActive > 20 && r.maxActive <= OUTER_CAR_CAP, `active ${r.maxActive}`);
  assert.ok(r.junctionCrossings > 500, `junction crossings ${r.junctionCrossings}`);
  assert.ok(r.worstStill < 60, `a car stood still for ${r.worstStill.toFixed(1)} s`);
  assert.equal(r.overlaps, 0, 'two cars closer than 2 m');
});

test('ten simulated minutes round the Outer Sunset, watched: nobody is placed or removed in view', () => {
  const r = census(true);
  console.log('watched', JSON.stringify(r));
  assert.equal(r.seenSpawns, 0, 'a car appeared in view');
  assert.equal(r.seenRetires, 0, 'a car vanished in view nearer than 800 m');
  assert.ok(r.worstStill < 60, `a car stood still for ${r.worstStill.toFixed(1)} s`);
  assert.equal(r.overlaps, 0, 'two cars closer than 2 m');
});

test('ten simulated minutes at Mission & 24th (commercial, 600 m from downtown), watched: moving, no pop-in', () => {
  const r = census(true, { x: -1442.8, z: 4049.2 });
  console.log('mission', JSON.stringify(r));
  assert.ok(r.maxActive > 40, `active ${r.maxActive}`);
  assert.ok(r.worstStill < 60, `a car stood still for ${r.worstStill.toFixed(1)} s`);
  assert.equal(r.overlaps, 0, 'two cars closer than 2 m');
  assert.equal(r.seenSpawns, 0, 'a car appeared in view');
  assert.equal(r.seenRetires, 0, 'a car vanished in view nearer than 800 m');
});

test('outer walkers: on the walks or a crosswalk, crossing streets, never under a car, never stuck', () => {
  const r = census(true, { x: -1442.8, z: 4049.2 });
  console.log('walkers', JSON.stringify({ maxWalkers: r.maxWalkers, offWalk: r.offWalk, offWalkWorst: r.offWalkWorst, carOnWalker: r.carOnWalker, walkerStill: r.walkerStill, crossings: r.crossings }));
  assert.ok(r.maxWalkers >= 30, `walkers ${r.maxWalkers}`);
  assert.equal(r.offWalk, 0, 'a walker in the carriageway away from a crosswalk');
  assert.equal(r.carOnWalker, 0, 'a car over a walker');
  assert.ok(r.crossings > 30, `crossings ${r.crossings}`);
  assert.ok(r.walkerStill < 60, `a walker stood still ${r.walkerStill.toFixed(1)} s`);
});

// -- swept paths, whole network --------------------------------------------------------------------------------------
// The drawn street field (the layer the street layer draws and the rider rides), flat ground: 0 carriageway, 1 sidewalk
const layer = createStreetLayer(graph, { x0: -20000, z0: -20000, step: 40000, w: 2, h: 2, heights: new Float32Array(4) });
const tileCache = new Map(), sampleOut = new Float64Array(5);
function field(x, z) {
  const tx = Math.floor(x / 64), tz = Math.floor(z / 64), key = tx * 8192 + tz;
  let t = tileCache.get(key);
  if (t === undefined) { if (tileCache.size > 2500) tileCache.clear(); t = layer.tile(tx, tz) ?? null; tileCache.set(key, t); }
  if (!t) return 2;
  t.sample(x, z, sampleOut);
  return sampleOut[0] < 0 ? 0 : sampleOut[1] <= 0 ? 1 : 2;
}
const flatHost = { groundY: () => 0, normalAt: (x, z, o) => { o.x = 0; o.y = 1; o.z = 0; return o; }, signalPhase: () => 'green', writeBody: (b) => b };

test('parking suppressions: the list is applied (strips park nowhere, single spaces are gone) and parkingOn agrees', () => {
  const { strips, spaces } = OUTER_PARKING_SUPPRESSED;
  // Since the final bakes the street-life bake applies these at the source (provenance/outer-parking-source-
  // suppressions.json), so the list the paths bake writes is empty or nearly so; whatever it holds is still applied.
  assert.ok(strips.length < 100 && spaces.length < 200, `${strips.length} strips, ${spaces.length} spaces`);
  const raw = readOuterParking(loadBin('parking-outer.bin'), { suppress: null }), rawOn = parkingOnFor(raw);
  for (const [i, side] of strips) {
    assert.ok(rawOn(i, side), `strip ${i}/${side} had no parking to suppress`);
    assert.equal(parkingOn(i, side), false, `parkingOn(${i}, ${side}) still true`);
    assert.equal(parkingOn(i, -side), rawOn(i, -side), `the other kerb of ${i} changed`);
  }
  let inStrips = 0;
  const stripSet = new Set(strips.map(([i, side]) => i * 2 + (side < 0 ? 0 : 1)));
  for (let k = 0; k < parking.count; k++) {
    const want = stripSet.has(parking.link[k] * 2 + (parking.side[k] < 0 ? 0 : 1)) || spaces.includes(k);
    assert.equal(!!parking.gone[k], want, `space ${k}`);
    if (want) inStrips++;
  }
  assert.equal(raw.gone, undefined, 'the raw read suppresses nothing');
  console.log('suppressed', strips.length, 'strips,', spaces.length, 'single spaces,', inStrips, 'spaces in all');
});

test('whole footprint: every lane of every live way (every 1.27 m) and every junction move for every lane pair (every 1.17 m): the widest car with its margin as an oriented rectangle stays on the drawn carriageway and overlaps no parked space', () => {
  assert.ok(paths, 'data/region/outer-paths.bin is missing or does not match streets.bin (tools/build-outer-paths.mjs)');
  const sim = createOuterTraffic(net, flatHost), fp = footprint({ field, graph, parking, skip: parking.gone });
  let poses = 0, road = 0, parked = 0, moves = 0, km = 0;
  const worst = [];
  const check = (kind) => (x, z, dx, dz) => {
    poses++;
    if (!fp.onRoad(x, z, dx, dz)) { road++; if (worst.length < 6) worst.push([kind, 'road', +x.toFixed(2), +z.toFixed(2)]); }
    const k = fp.parkedHit(x, z, dx, dz);
    if (k >= 0) { parked++; if (worst.length < 6) worst.push([kind, 'space ' + k, +x.toFixed(2), +z.toFixed(2)]); }
  };
  for (let w = 0; w < net.W; w++) {
    if (!net.liveWay[w]) continue;
    for (let lane = 0; lane < net.wayLanes[w]; lane++) { sim.qaLane(w, lane, 1.27, check('lane')); km += net.wayLen[w]; }
    const n = net.wayTo[w];
    for (let k = net.wayOutStart[n]; k < net.wayOutStart[n + 1]; k++) {
      const x = net.wayOut[k];
      if (!net.liveWay[x] || !net.wayTurnOk(w, x)) continue;
      moves++;
      for (const lane of sim.movesLanes(w, x)) for (let lx = 0; lx < net.wayLanes[x]; lx++) sim.qaMove(w, lane, x, lx, 1.17, check('move'));
    }
  }
  console.log('footprint poses', poses, 'moves', moves, 'lane km', (km / 1000).toFixed(1), 'road-edge misses', road, 'parked overlaps', parked, 'live km', (net.liveLength / 1000).toFixed(1), JSON.stringify(net.reasons));
  assert.equal(road + parked, 0, `footprint conflicts at ${JSON.stringify(worst)}`);
});

test('walk lines: every usable walk side, at both edges and the middle of its band, on the drawn sidewalk every 1.29 m (2 cm tolerance)', () => {
  let samples = 0, misses = 0;
  const worst = [];
  for (let i = 0; i < net.L; i++) for (const [bit, s] of [[1, 1], [2, -1]]) {
    if (!(net.walkSides[i] & bit)) continue;
    const k = i * 2 + (s > 0 ? 0 : 1), a = net.walkBandA[k], b = net.walkBandB[k];
    assert.ok(a === a, 'a walk side without a band');
    const e = graph.edge(i);
    // between the junction mouths (the crosswalks; nearer the node a walker is on the corner leg)
    const start = (end) => (net.degree[end ? net.nodeB[i] : net.nodeA[i]] >= 3 ? Math.max(7, net.mouth[i * 2 + end] + 1) : 7);
    // (the critic's stations: from 0.2 m after the setback every 1.29 m; an edge sample may sit 2 cm outside)
    for (const f of [0, 0.5, 1]) for (let t = start(0) + 0.2; t < e.length - start(1); t += 1.29) {
      const o = s * (a + f * (b - a) + (f === 0 ? 0.02 : f === 1 ? -0.02 : 0)), x = e.ax + e.ux * t - e.uz * o, z = e.az + e.uz * t + e.ux * o;
      samples++;
      if (field(x, z) !== 1) { misses++; if (worst.length < 5) worst.push([e.name, +x.toFixed(1), +z.toFixed(1)]); }
    }
  }
  console.log('walk samples', samples, 'misses', misses);
  assert.equal(misses, 0, `walk line off the sidewalk at ${JSON.stringify(worst)}`);
});

test('named arterials carry traffic both ways outside downtown (Lincoln, Sunset, 19th, Geary, Park Presidio, Dolores)', () => {
  const inDT = (x, z) => x >= downtown.x0 - 2 && x <= downtown.x1 + 2 && z >= downtown.z0 - 2 && z <= downtown.z1 + 2;
  // live length per direction (km) at or above these (measured 2026-11-29 on the paths network, rounded down)
  const floor = { 'LINCOLN WAY': 4.0, 'SUNSET BLVD': 3.9, '19TH AVE': 5.8, 'GEARY BLVD': 5.9, 'PARK PRESIDIO BLVD': 1.4, 'DOLORES ST': 2.4 };
  for (const [name, min] of Object.entries(floor)) {
    const km = {};
    for (let i = 0; i < graph.count; i++) {
      const e = graph.edge(i);
      if (e.name !== name || (inDT(e.ax, e.az) && inDT(e.bx, e.bz))) continue;
      for (const side of [0, 1]) {
        if (!net.live[2 * i + side]) continue;
        const dx = side ? -e.ux : e.ux, dz = side ? -e.uz : e.uz;
        const q = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 'E' : 'W') : (dz > 0 ? 'S' : 'N');
        km[q] = (km[q] || 0) + e.length / 1000;
      }
    }
    const [a, b] = Object.values(km).sort((x, y) => y - x);
    assert.ok(b >= min && b >= 0.85 * a, `${name}: live km by direction ${JSON.stringify(km)}`);
  }
});

// -- junction queues (the critic's two scenes: flat ground, no rider, camera looking north, 1/30 s) ---------------
function queueScene(cam, node, seconds = 120, seed = 492821) {
  let n = -1, bd = Infinity;
  for (let i = 0; i < net.N; i++) { const d = Math.hypot(net.nodeX[i] - node.x, net.nodeZ[i] - node.z); if (d < bd) { bd = d; n = i; } }
  const sim = createOuterTraffic(net, flatHost, { seed });
  const visible = (x, z, r = 0) => { const dx = x - cam.x, dz = z - cam.z; return dz < r && Math.abs(dx) < -dz + r * 1.42; };
  const dt = 1 / 30, waitStart = new Map();
  let longest = 0, four = null, cohort = null, fourCleared = null;
  for (let step = 0; step < seconds * 30; step++) {
    sim.update(dt, step * dt, cam.x, cam.z, { active: false }, visible, 0, -1);
    const waiting = new Map();
    for (const v of sim.vehicles) {
      const here = v.active && v.phase === 0 && net.wayTo[v.way] === n;
      if (!here) { if (waitStart.has(v)) { longest = Math.max(longest, (step - waitStart.get(v)) * dt); waitStart.delete(v); } continue; }
      if (v.sStop - v.s - v.half < 4 && v.speed < 0.5 && !v.committed) { if (!waitStart.has(v)) waitStart.set(v, step); if (!waiting.has(v.way)) waiting.set(v.way, v); }
      if (v.committed && waitStart.has(v)) { longest = Math.max(longest, (step - waitStart.get(v)) * dt); waitStart.delete(v); }
    }
    if (four === null && waiting.size >= 4) { four = step; cohort = [...waiting.values()]; }
    if (four !== null && fourCleared === null && cohort.every((v) => v.committed || !v.active || net.wayTo[v.way] !== n)) fourCleared = (step - four) * dt;
  }
  for (const s of waitStart.values()) longest = Math.max(longest, (seconds * 30 - s) * dt);
  return { longest, fourCleared, four: four === null ? null : four * dt };
}
test('junction queues: four waiting cars clear an all-way stop within 25 s; nobody waits over 30 s (Noriega/31st, Dolores/18th)', () => {
  const noriega = queueScene({ x: -7700, z: 3970 }, { x: -7686.02, z: 3889.95 });
  const dolores = queueScene({ x: -2290, z: 3000 }, { x: -2114.96, z: 3029.43 });
  console.log('queues', JSON.stringify({ noriega, dolores }));
  for (const [name, r] of [['Noriega/31st', noriega], ['Dolores/18th', dolores]]) {
    assert.ok(r.longest < 30, `${name}: a car waited ${r.longest.toFixed(1)} s`);
    if (r.four !== null) assert.ok(r.fourCleared !== null && r.fourCleared < 25, `${name}: four waiting cars took ${r.fourCleared} s`);
  }
});

// -- a stopped rider ahead in the lane ----------------------------------------------------------------------------
function stoppedRider(multi) {
  const sim = createOuterTraffic(net, flatHost, { seed: multi ? 11 : 12 });
  const F = SUNSET, visible = () => false;
  const player = { active: false, x: 0, y: 0, z: 0, vx: 0, vz: 0, minY: -1, maxY: 2, headingY: 0, halfW: 0.35, halfL: 0.5 };
  let car = null;
  for (let step = 0; step < 20 * 120 && !car; step++) {
    sim.update(1 / 20, step / 20, F.x, F.z, player, visible, 0, -1);
    if (step < 200) continue;
    for (const v of sim.vehicles) {
      if (!v.active || v.phase !== 0 || v.speed < 4 || v.sEnd - v.s < 90) continue;
      const lanes = net.wayLanes[v.way], e = graph.edge(net.lastArc(v.way) >> 1);
      if (multi ? lanes >= 2 : lanes === 1 && !e.direction) { car = v; break; }
    }
  }
  assert.ok(car, `no car on a ${multi ? 'two' : 'one'}-lane way`);
  const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
  Object.assign(player, { active: true, x: car.x + fx * 14, z: car.z + fz * 14, headingY: car.yaw });
  const lane0 = car.lane, way0 = car.way;
  let minClear = Infinity, changed = false, passed = false, stoppedBehind = false;
  for (let step = 0; step < 20 * 40; step++) {
    sim.update(1 / 20, 200 + step / 20, F.x, F.z, player, visible, 0, -1);
    if (!car.active) break;
    if (car.way === way0 && car.lane !== lane0) changed = true;
    const dx = player.x - car.x, dz = player.z - car.z, f = [Math.sin(car.yaw), Math.cos(car.yaw)];
    const along = dx * f[0] + dz * f[1], side = dz * f[0] - dx * f[1];
    // clearance between the car's body box and the rider's footprint (both as boxes, outward distance)
    const clear = Math.max(Math.abs(along) - car.half - player.halfL, Math.abs(side) - car.halfWidth - player.halfW);
    minClear = Math.min(minClear, clear);
    if (along < -car.half - 1) passed = true;
    if (car.speed < 0.1 && along > 0) stoppedBehind = true;
  }
  return { multi, lanes: net.wayLanes[way0], changed, passed, stoppedBehind, minClear: +minClear.toFixed(2), passes: sim.stats.passes };
}
test('a car behind a stopped rider passes only where its way has a second lane its own way; on one lane it waits', () => {
  const two = stoppedRider(true), one = stoppedRider(false);
  console.log('stopped rider', JSON.stringify({ two, one }));
  assert.ok(two.changed && two.passed, `two lanes: moved over ${two.changed}, passed ${two.passed}`);
  assert.ok(two.minClear > 0.3, `two lanes: came within ${two.minClear} m of the rider`);
  assert.ok(!one.changed && !one.passed && one.stoppedBehind, `one lane: moved over ${one.changed}, passed ${one.passed}, waited ${one.stoppedBehind}`);
  assert.ok(one.minClear > 0.3, `one lane: came within ${one.minClear} m of the rider`);
});
