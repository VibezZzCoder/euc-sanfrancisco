// Outer-city street life: an activity bubble of moving cars round the rider on the outer street graph
// (js/sf-region-streets.js). Downtown's traffic (js/traffic.js) owns the meshes, lights and the dynamic-body index;
// this module only simulates. It feeds renderCar() and the body index through traffic.attachOuter(), so the outer
// cars add instances to downtown's instanced meshes, never a mesh of their own.
//
// The network is the outer street graph as published: links are chords of DataSF centrelines; junction nodes carry
// DataSF signals and stop signs per approach (`controls`), one-way streets their direction. Chords between two
// junctions are joined into one "way" (the continuation through a node of two links is unique), so a car stops at
// the painted bar before the junction even where the last chord is a few metres long. Cars keep to lanes fitted
// inside the carriageway between the kerbs (and inside a pinch, where a facade narrows it), clear of parking strips,
// stop at the stop bars, take turns at stop signs, obey signals, give way at uncontrolled corners and to the rider,
// and only ever drive ways from which they can go on for ever without a U-turn (the largest strongly connected set of
// ways). Nothing drives inside downtown's rectangle, on a footway, inside a registered site or on a link a site took.
// Ground heights come from the rider's own ground query, sampled once per way and per junction curve when a car
// enters it (no per-frame ground queries).
//
// Pure ES module, no Three.js; the browser host passes the ground query, signal clock helper and body writer.
import { downtown as DOWNTOWN, DECK_REACH } from './sf-region-streets.js';

// Two body types outside downtown (draw budget: each type is a mesh, and the distant level of both is the sedan's);
// vans and robotaxis stay downtown
export const OUTER_CAR_MIX = Object.freeze({ sedan: 34, suv: 26 });
export const OUTER_CAR_CAP = Object.values(OUTER_CAR_MIX).reduce((a, b) => a + b, 0);
export const OUTER_WALKER_CAP = 60;
// What js/traffic.js must add to its meshes for the bubble (opts.outer)
export const OUTER_CAPACITY = Object.freeze({ cars: OUTER_CAR_MIX, farBody: 'sedan', peds: OUTER_WALKER_CAP });

const LIVE_RADIUS = 280;      // m: beyond this, out of view, a car is moved round the rider again
const SPAWN_MIN = 110, SPAWN_MAX = 270;
const FAR_RETIRE = 900;       // m: retired at once, seen or not (a teleport left it behind)
const BEHIND_RETIRE = 70;     // m: a hidden car this far behind the camera is moved ahead
const DENSITY = 9;            // cars per km of lane round the rider, before the cap
const LOOKAHEAD = 60;
const STOP_HOLD = 0.8, STOP_TIMEOUT = 7;
const LANE_HALF = 1.15;       // m: half the swept width a lane needs (car 1.84 m wide plus mirrors and margin)
const PINCH_MARGIN = 0.25;
const PARK_WIDTH = 2.2;       // the contract with the parked-car package: footprints within 2.2 m of the kerb face
const GRADE_SLOW = 0.08;
const DRIVER = { a: 2.0, b: 3.0, T: 1.2, s0: 2.0, aLat: 3.0 };
const TILE = 64;
const PROFILE = 257, CONN_SEG = 10, ADJOIN = 8;
// Links on a street deck no car drives (js/sf-street-decks.js), each with its reason. Bayshore Blvd's second
// carriageway (link 20854, one-way off the deck to the south) meets the deck's one level about 5 m below the first
// carriageway's ground at the same station, so the deck's south end climbs about 5.5 m within 10 m there (47%); a
// car would drive it at 23-34 degrees of pitch. Needs per-carriageway end stations in the deck plan. Keyed by CNN and a
// point on the link (link ids change with a street re-bake); resolved against the graph at run time.
// 20th St's ground-level link along the south side of the deck's east ramp (CNN 1028000, westbound, lanes up to 10.9 m
// south of its centre line, i.e. under the ramp and its fill): its turn onto Minnesota St pitched cars over 50 degrees
// (critic, round 3); the whole link carries no cars (owner's orchestrator decision, round 4).
export const DECK_DROPPED_LINKS = [{ cnn: 2796000, at: [311, 7990], deck: 'bayshore-oc' },
  { cnn: 1028000, at: [1060, 3138.5], deck: '20th-street-oc' }];
// A lane of a link no deck lifts that runs through a deck's approach fill where the deck stands more than FILL_LIFT
// above that street's ground: there is no level beneath there, so its wheels would find the deck (one axle on each
// level). Sampled every metre along the lane, inside the outline only.
const FILL_LIFT = 0.6;
export function deckFillLanes(graph, decks, groundAt) {
  const near = (decks ?? []).map(d => ({ d, own: new Set(d.edges) }));
  const inR = (r, x, z) => { let h = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [a, b] = r[i], [c, e] = r[j];
    if ((b > z) !== (e > z) && x < a + (c - a) * (z - b) / (e - b)) h = !h; } return h; };
  return (i, q) => {
    const e = graph.edge(i);
    for (const { d, own } of near) {
      if (own.has(i) || !d.fills?.length) continue;
      const b = d.ring.box;
      if (Math.max(e.ax, e.bx) + 30 < b[0] || Math.min(e.ax, e.bx) - 30 > b[2] || Math.max(e.az, e.bz) + 30 < b[1] || Math.min(e.az, e.bz) - 30 > b[3]) continue;
      for (let u = 0; u <= e.length; u += 1) {
        const x = e.ax + e.ux * u - e.uz * q, z = e.az + e.uz * u + e.ux * q;
        if (x < b[0] || x > b[2] || z < b[1] || z > b[3] || !d.fills.some(f => inR(f.points, x, z))) continue;
        if (d.heightAt(x, z) - groundAt(x, z) > FILL_LIFT) return true;
      }
    }
    return false;
  };
}
export function deckDroppedLinks(graph, decks) {
  const ids = new Set(), on = new Set((decks ?? []).map(d => d.id));
  for (const { cnn, at: [x, z], deck } of DECK_DROPPED_LINKS) {
    if (!on.has(deck)) continue;
    for (let i = 0; i < graph.count; i++) { const e = graph.edge(i); if (e.cnn !== cnn) continue;
      const u = Math.max(0, Math.min(e.length, (x - e.ax) * e.ux + (z - e.az) * e.uz));
      if (Math.hypot(e.ax + e.ux * u - x, e.az + e.uz * u - z) < 6) ids.add(i); }
  }
  return ids;
}
const tileKey = (i, j) => i * 4096 + j;
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

// Speeds by DataSF class (2 major, 3 arterial, 4 collector, 5 residential, 0 other), metres per second.
const CLASS_SPEED = { 0: 7, 2: 13.4, 3: 12.5, 4: 11.6, 5: 10.5, 6: 11 };
// Car-free streets that no registered site has taken yet: the Upper Great Highway (closed to cars; the ocean-side site
// package takes it with `replacesCNNs` when it merges, which this rule then duplicates harmlessly)
const CAR_FREE = new Set(['GREAT HWY']);

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------------------------------------------
// NETWORK
// ---------------------------------------------------------------------------------------------------------------
/**
 * Arcs: 2 per link, arc = 2*link (a->b) or 2*link+1 (b->a). Lane offsets are to the right of the arc's own travel
 * direction; lane 0 is the kerb lane. Ways: chains of arcs between nodes that are not of degree two.
 * `downtown` is the core rectangle; `registry` the outer street layer's site registry (optional);
 * `parkingOn(link, side)` package A's per-link, per-side flag (side +1 = the link's positive side, -1 the other),
 * else parking is assumed on both sides where the carriageway is at least 9 m between kerbs.
 */
export function prepareOuterNetwork(graph, options) {
  const steps = prepareOuterNetworkSteps(graph, options);
  for (;;) { const r = steps.next(); if (r.done) return r.value; }
}
const SLICE = 256; // links (or ways) per slice of the network build: a few milliseconds of main-thread work
/** The same build, yielding between slices (the browser runs one slice per frame after start-up). */
export function* prepareOuterNetworkSteps(graph, { downtown = DOWNTOWN, registry = null, parkingOn = null,
  speedLimit = null, commercial = null, groundAt = null, due = null, paths = null, carFree = null, deckCurbs = null, deckDropped = null, deckFillLane = null } = {}) {
  // carFree: a Set of link CNNs a site declares closed to cars (western Golden Gate Park's car-free route).
  // deckCurbs(i) -> [curbLeft, curbRight] | null: a link a street deck lifts (js/sf-street-decks.js) and the bridge's
  // own kerbs; its lanes are laid out between those kerbs over the whole link, so they stay on the deck.
  // deckDropped: a Set of link ids no car drives (DECK_DROPPED_LINKS: a deck's level there is too steep for a car)
  // deckFillLane(i, lateral) -> true: that lane (link frame, + right) of a link no deck lifts runs through a deck's
  // approach fill (no level beneath it there); the lane is not laid out
  // paths (tools/build-outer-paths.mjs, from the drawn street field): carBand(i) -> intervals [a, b, a, b] (link frame,
  // m) where a car centre keeps its widest body on the carriageway; walkBand(i, side) -> [a, b] distances from the
  // centre line where a walker keeps on the drawn sidewalk; forbidden(inArc, outArc) -> a junction move whose swept
  // path leaves the carriageway (taken out before the strongly connected set is found)
  // Yield points are fine-grained; `due()` (the host's clock budget) decides which of them end a slice. Without it a
  // slice is SLICE units of work.
  // (A threshold, not `units % 16 === 0`: phases add different fractions, and a sum off the grid of a later phase's
  // step never lands on a multiple again, so that whole phase ran in one slice.)
  let units = 0, check = due ? 16 : SLICE;
  const pause = (n = 1) => {
    units += n;
    if (units < check) return false;
    check = units + (due ? 16 : SLICE);
    return due ? due() : true;
  };
  const L = graph.count, A = 2 * L, N = graph.degree.length, degree = graph.degree;
  const lx = new Float32Array(L * 4), len = new Float32Array(L), cls = new Uint8Array(L);
  const half = new Float32Array(L), nodeA = new Int32Array(L), nodeB = new Int32Array(L), ctrl = new Uint8Array(L);
  const mouth = new Float32Array(L * 2), crossNo = new Uint8Array(L * 2), nodeX = new Float32Array(N), nodeZ = new Float32Array(N);
  const reasons = { footway: 0, downtown: 0, site: 0, taken: 0, carFree: 0, deckDropped: 0, deckFill: 0, oneway: 0, pinch: 0, narrow: 0, chain: 0, isolated: 0, walkInRoad: 0, laneInRoad: 0, walkOnLane: 0,
    laneOffField: 0, walkOffField: 0, movesForbidden: 0, chordLanes: 0, waysOffField: 0 };
  const drivable = new Uint8Array(A), laneCount = new Uint8Array(A), laneOff = new Float32Array(A * 3);
  const arcSpeed = new Float32Array(A), shopWeight = new Float32Array(A);
  // Sidewalks (walkers): kerb and outer walk distances from the centreline on the positive (R) and negative (L) side,
  // which sides carry a usable walk (bit 1 positive, bit 2 negative), how commercial each link is (0..1)
  const curbR = new Float32Array(L), curbL = new Float32Array(L), walkR = new Float32Array(L), walkL = new Float32Array(L);
  const walkSides = new Uint8Array(L), shopLink = new Float32Array(L), footwayLink = new Uint8Array(L);
  const walkBandA = new Float32Array(L * 2).fill(NaN), walkBandB = new Float32Array(L * 2).fill(NaN);
  const nameId = new Int32Array(L), names = new Map();
  const inDowntown = (x, z) => x >= downtown.x0 - 2 && x <= downtown.x1 + 2 && z >= downtown.z0 - 2 && z <= downtown.z1 + 2;
  for (let i = 0; i < L; i++) {
    if (pause()) yield 'links';
    const e = graph.edge(i);
    lx[i * 4] = e.ax; lx[i * 4 + 1] = e.az; lx[i * 4 + 2] = e.bx; lx[i * 4 + 3] = e.bz;
    len[i] = e.length; cls[i] = e.roadClass; half[i] = e.half; nodeA[i] = e.a; nodeB[i] = e.b; ctrl[i] = e.controls;
    nodeX[e.a] = e.ax; nodeZ[e.a] = e.az; nodeX[e.b] = e.bx; nodeZ[e.b] = e.bz;
    for (let end = 0; end < 2; end++) {
      const c = e.crossings?.[end];
      // the crosswalk's middle, measured from the node (js/sf-region-streets.js paint: mouth, bar at mouth - 1.25)
      mouth[i * 2 + end] = Number.isFinite(c) && c !== 0 ? Math.abs(c) / 100 : e.half + 2.25;
      crossNo[i * 2 + end] = Number.isFinite(c) && c < 0 ? 1 : 0; // the layer draws no crosswalk there
    }
    let bad = null;
    if (e.footway) bad = 'footway';
    else if (inDowntown(e.ax, e.az) || inDowntown(e.bx, e.bz)) bad = 'downtown';
    else if (registry?.ownsCNN?.(e.cnn)) bad = 'taken';
    else if (CAR_FREE.has(e.name) || carFree?.has(e.cnn)) bad = 'carFree';
    else if (deckDropped?.has(i)) bad = 'deckDropped';
    else if (registry?.hasSites) {
      for (let t = 0; t < e.length + 4 && !bad; t += 4) {
        if (pause(0.25)) yield 'links'; // one long link through a large site polygon can cost several milliseconds
        const u = Math.min(t, e.length);
        const x = e.ax + e.ux * u, z = e.az + e.uz * u;
        // level-aware where the host knows the ground: a deck's height range leaves the street under it alone
        if (registry.owns(x, z, groundAt ? groundAt(x, z) : undefined)) bad = 'site';
      }
    }
    curbR[i] = e.curbRight; curbL[i] = e.curbLeft; walkR[i] = e.right; walkL[i] = e.left; footwayLink[i] = e.footway ? 1 : 0;
    nameId[i] = names.get(e.name) ?? (names.set(e.name, names.size), names.size - 1);
    if (bad) { reasons[bad]++; continue; }
    const speed = speedLimit?.(i) || CLASS_SPEED[e.roadClass] || 10;
    const shop = commercial ? commercial(i) : 0;
    shopLink[i] = shop;
    // a walk at least 1.3 m wide, not squeezed by a facade (a pinch), not a footway: a walker may use it
    if (!e.pinch) walkSides[i] = (e.right - e.curbRight >= 1.3 ? 1 : 0) | (e.left - e.curbLeft >= 1.3 ? 2 : 0);
    if (paths?.walkBand) for (const [bit, side] of [[1, 1], [2, -1]]) {
      if (!(walkSides[i] & bit)) continue;
      const b = paths.walkBand(i, side);
      if (!b) { walkSides[i] &= ~bit; reasons.walkOffField++; continue; }
      walkBandA[i * 2 + (side > 0 ? 0 : 1)] = b[0]; walkBandB[i * 2 + (side > 0 ? 0 : 1)] = b[1];
    }
    for (let side = 0; side < 2; side++) {
      const fwd = side ? -1 : 1, arc = 2 * i + side;
      if (e.direction !== 0 && e.direction !== fwd) { reasons.oneway++; continue; }
      // Carriageway in arc-right coordinates: right kerb at +R, left kerb at -Lk.
      const dk = deckCurbs?.(i), cl = dk ? Math.min(e.curbLeft, dk[0]) : e.curbLeft, cr = dk ? Math.min(e.curbRight, dk[1]) : e.curbRight;
      const R = fwd > 0 ? cr : cl, Lk = fwd > 0 ? cl : cr;
      const wide = cl + cr >= 9;
      const parkR = (parkingOn ? parkingOn(i, fwd) : wide) ? PARK_WIDTH : 0;
      const parkL = (parkingOn ? parkingOn(i, -fwd) : wide) ? PARK_WIDTH : 0;
      let lo = e.direction ? -Lk + parkL : 0, hi = R - parkR;
      // Too narrow for the assumed parking: drive the whole carriageway, but only while parking is assumed. With the
      // parked-car package's flags a parked space is real (its rule keeps 3 m a way, or one 3.5 m lane on a one-way
      // street between two strips), so a street too narrow beside it carries no lane.
      if (hi - lo < 2 * LANE_HALF + 0.1 && !parkingOn) { lo = e.direction ? -Lk : 0; hi = R; }
      const w = hi - lo;
      if (w < 2 * LANE_HALF) { reasons.narrow++; continue; }
      const n = clamp(Math.floor(w / 3.0), 1, e.direction ? 3 : 2);
      let usable = 0;
      for (let k = 0; k < n; k++) {
        const off = hi - (w / n) * (k + 0.5); // lane 0 is the kerb (rightmost) lane
        if (e.pinch && !pinchClear(e, fwd, off)) continue;
        if (deckFillLane?.(i, fwd * off)) { reasons.deckFill++; continue; }
        laneOff[arc * 3 + usable++] = off;
      }
      if (!usable) { reasons.pinch++; continue; }
      laneCount[arc] = usable;
      drivable[arc] = 1;
      arcSpeed[arc] = speed;
      shopWeight[arc] = (1 + 2 * shop) * (e.roadClass >= 2 && e.roadClass <= 4 ? 1.4 : 1);
    }
  }

  const fromNode = (arc) => (arc & 1 ? nodeB[arc >> 1] : nodeA[arc >> 1]);
  const toNode = (arc) => (arc & 1 ? nodeA[arc >> 1] : nodeB[arc >> 1]);
  const dirX = (arc) => (arc & 1 ? -1 : 1) * (lx[(arc >> 1) * 4 + 2] - lx[(arc >> 1) * 4]) / len[arc >> 1];
  const dirZ = (arc) => (arc & 1 ? -1 : 1) * (lx[(arc >> 1) * 4 + 3] - lx[(arc >> 1) * 4 + 1]) / len[arc >> 1];
  const startX = (arc) => lx[(arc >> 1) * 4 + (arc & 1 ? 2 : 0)];
  const startZ = (arc) => lx[(arc >> 1) * 4 + (arc & 1 ? 3 : 1)];
  // A transition in -> out at in's to-node: never the reverse, never sharper than 150 degrees.
  const turnOk = (inArc, outArc) => (outArc >> 1) !== (inArc >> 1) && dirX(inArc) * dirX(outArc) + dirZ(inArc) * dirZ(outArc) > -0.866
    && !(paths?.forbidden && paths.forbidden(inArc, outArc));
  // Is (x, z) inside any link's carriageway (between its kerbs)? The street layer's 64 m buckets list every link
  // whose sections reach a tile. `skip` is a link to ignore.
  const inRoad = (x, z, skip = -1, margin = 0.1, sameStreet = false) => {
    const ids = graph.buckets.get(tileKey(Math.floor(x / TILE), Math.floor(z / TILE)));
    if (!ids) return false;
    for (let k = 0; k < ids.length; k++) {
      const j = ids[k];
      if (j === skip || footwayLink[j]) continue;
      // (a chord's neighbours along its own street overlap it at a bend: they share a node)
      if (sameStreet && skip >= 0 && (nodeA[j] === nodeA[skip] || nodeA[j] === nodeB[skip] || nodeB[j] === nodeA[skip] || nodeB[j] === nodeB[skip])) continue;
      const ux = (lx[j * 4 + 2] - lx[j * 4]) / len[j], uz = (lx[j * 4 + 3] - lx[j * 4 + 1]) / len[j];
      const rx = x - lx[j * 4], rz = z - lx[j * 4 + 1], t = rx * ux + rz * uz;
      if (t < 0 || t > len[j]) continue;
      const lat = -uz * rx + ux * rz;
      if (lat > -curbL[j] + margin && lat < curbR[j] - margin) return true;
    }
    return false;
  };
  // With the drawn field deciding where lanes may run (paths), a lane only has to keep off the lanes of other links
  // on the same asphalt (overlapping centre lines: Sunset Blvd): within 2.3 m of a parallel lane of a more important
  // link (lower class, then longer, then lower id), it goes. (Without paths: the kerb test above, which also removed
  // both directions of divided roads whose surveyed kerbs reach across the median.)
  const outranks = (j, i) => (cls[j] || 9) !== (cls[i] || 9) ? (cls[j] || 9) < (cls[i] || 9) : len[j] !== len[i] ? len[j] > len[i] : j < i;
  function laneOverlap(x, z, i, uxi, uzi) {
    const ids = graph.buckets.get(tileKey(Math.floor(x / TILE), Math.floor(z / TILE)));
    if (!ids) return false;
    for (let q = 0; q < ids.length; q++) {
      const j = ids[q];
      if (j === i || !outranks(j, i) || !(drivable[2 * j] || drivable[2 * j + 1])) continue;
      if (nodeA[j] === nodeA[i] || nodeA[j] === nodeB[i] || nodeB[j] === nodeA[i] || nodeB[j] === nodeB[i]) continue;
      const ux = (lx[j * 4 + 2] - lx[j * 4]) / len[j], uz = (lx[j * 4 + 3] - lx[j * 4 + 1]) / len[j];
      if (Math.abs(ux * uxi + uz * uzi) < 0.7) continue; // a crossing street is the junction's business
      const rx = x - lx[j * 4], rz = z - lx[j * 4 + 1], t = rx * ux + rz * uz;
      if (t < 0 || t > len[j]) continue;
      const lat = -uz * rx + ux * rz;
      for (let a = 2 * j; a <= 2 * j + 1; a++) {
        if (!drivable[a]) continue;
        for (let k = 0; k < laneCount[a]; k++) if (Math.abs(lat - (a & 1 ? -1 : 1) * laneOff[a * 3 + k]) < 2.3) return true;
      }
    }
    return false;
  }
  // A walk side is usable only if its middle line stays out of every other carriageway (divided boulevards, slip
  // roads and parallel links overlap a link's nominal walk). With paths the walk band already is the drawn sidewalk.
  for (let i = 0; i < (paths?.walkBand ? 0 : L); i++) {
    if (!walkSides[i]) continue;
    if (pause(1 / 4)) yield 'walks';
    const ux = (lx[i * 4 + 2] - lx[i * 4]) / len[i], uz = (lx[i * 4 + 3] - lx[i * 4 + 1]) / len[i];
    for (let side = 1; side <= 2; side++) {
      if (!(walkSides[i] & side)) continue;
      const o = side === 1 ? (curbR[i] + walkR[i]) / 2 : -(curbL[i] + walkL[i]) / 2;
      // between the corners (the crosswalk mouth at a junction, 4 m from a bend)
      const endBack = (n, end) => (degree[n] >= 3 ? mouth[i * 2 + end] + 1 : 4);
      for (let t = endBack(nodeA[i], 0); t < len[i] - endBack(nodeB[i], 1); t += 4) {
        if (pause(1 / 8)) yield 'walks';
        if (inRoad(lx[i * 4] + ux * t - uz * o, lx[i * 4 + 1] + uz * t + ux * o, i, -0.3)) { walkSides[i] &= ~side; reasons.walkInRoad++; break; }
      }
    }
  }
  // A lane whose middle stretch runs inside another link's roadway is not a lane (a centreline whose surveyed kerbs
  // span both roadways of a divided boulevard, beside the two roadways' own centrelines: Sunset Blvd)
  for (let arc = 0; arc < A; arc++) {
    if (!drivable[arc]) continue;
    if (pause(1 / 4)) yield 'lanes';
    const i = arc >> 1, fwd = arc & 1 ? -1 : 1, ux = (lx[i * 4 + 2] - lx[i * 4]) / len[i], uz = (lx[i * 4 + 3] - lx[i * 4 + 1]) / len[i];
    const back0 = degree[nodeA[i]] >= 3 ? mouth[i * 2] + 3 : 6, back1 = degree[nodeB[i]] >= 3 ? mouth[i * 2 + 1] + 3 : 6;
    let kept = 0;
    for (let k = 0; k < laneCount[arc]; k++) {
      const o = fwd * laneOff[arc * 3 + k];
      let clear = true;
      for (let t = back0; t < len[i] - back1 && clear; t += 4) {
        if (pause(1 / 8)) yield 'lanes';
        const px = lx[i * 4] + ux * t - uz * o, pz = lx[i * 4 + 1] + uz * t + ux * o;
        if (paths ? laneOverlap(px, pz, i, ux, uz) : inRoad(px, pz, i, 0.5, true)) clear = false;
      }
      if (clear) laneOff[arc * 3 + kept++] = laneOff[arc * 3 + k];
    }
    if (kept < laneCount[arc]) reasons.laneInRoad += laneCount[arc] - kept;
    laneCount[arc] = kept;
    if (!kept) drivable[arc] = 0;
  }
  yield 'adjacency';
  // Every link at each node (CSR; walkers turn corners and cross at junctions of all links)
  const nodeLinkStart = new Int32Array(N + 1);
  for (let i = 0; i < L; i++) { nodeLinkStart[nodeA[i] + 1]++; nodeLinkStart[nodeB[i] + 1]++; }
  for (let n = 0; n < N; n++) nodeLinkStart[n + 1] += nodeLinkStart[n];
  const nodeLinks = new Int32Array(nodeLinkStart[N]), lfill = nodeLinkStart.slice(0, N);
  for (let i = 0; i < L; i++) { nodeLinks[lfill[nodeA[i]]++] = i; nodeLinks[lfill[nodeB[i]]++] = i; }
  yield 'adjacency';
  // Drivable out-arcs per node (CSR)
  const outStart = new Int32Array(N + 1);
  for (let arc = 0; arc < A; arc++) {
    if (pause(1 / 64)) yield 'adjacency';
    if (drivable[arc]) outStart[fromNode(arc) + 1]++;
  }
  for (let n = 0; n < N; n++) outStart[n + 1] += outStart[n];
  yield 'adjacency';
  const outArcs = new Int32Array(outStart[N]), fill = outStart.slice(0, N);
  for (let arc = 0; arc < A; arc++) {
    if (pause(1 / 64)) yield 'adjacency';
    if (drivable[arc]) outArcs[fill[fromNode(arc)]++] = arc;
  }

  // Ways: from each drivable arc leaving a junction (or a dead end), along the unique continuation through nodes of
  // degree two. A chain that ends at a degree-two node (the other link not drivable this way) is not a way.
  const arcWay = new Int32Array(A).fill(-1), arcStation = new Float32Array(A);
  // (typed buffers sized for every arc: no array growth while slicing)
  const allArcs = new Int32Array(A), allStarts = new Int32Array(A + 1);
  let W = 0, filled = 0;
  yield 'ways';
  for (let first = 0; first < A; first++) {
    if (pause(0.25)) yield 'ways';
    if (!drivable[first] || degree[fromNode(first)] === 2) continue;
    let ok = true, arc = first, count = 1;
    allArcs[filled] = first;
    while (degree[toNode(arc)] === 2) {
      const n = toNode(arc);
      let next = -1;
      for (let k = outStart[n]; k < outStart[n + 1]; k++) if (turnOk(arc, outArcs[k])) next = outArcs[k];
      if (next < 0 || count > 4000) { ok = false; break; }
      allArcs[filled + count++] = next; arc = next;
    }
    if (!ok) { reasons.chain += count; continue; }
    let station = 0;
    for (let k = filled; k < filled + count; k++) {
      const a = allArcs[k];
      arcWay[a] = W; arcStation[a] = station; station += len[a >> 1];
    }
    filled += count;
    allStarts[++W] = filled;
  }
  const wayStart = allStarts.slice(0, W + 1), wayArcs = allArcs.slice(0, filled);
  const wayLen = new Float32Array(W), wayLanes = new Uint8Array(W), wayFrom = new Int32Array(W), wayTo = new Int32Array(W);
  const wayDead = new Uint8Array(W); // no lane fits the drawn carriageway: not part of the network
  for (let w = 0; w < W; w++) {
    if (pause(0.125)) yield 'way tables';
    const a0 = wayArcs[wayStart[w]], a1 = wayArcs[wayStart[w + 1] - 1];
    wayLen[w] = arcStation[a1] + len[a1 >> 1];
    wayFrom[w] = fromNode(a0); wayTo[w] = toNode(a1);
    // A short, wide chord (a junction box drawn wide, a divided road's crossing) drives the lanes of the way's longest
    // link: lanes fitted to its own kerbs were spread across the whole box and jumped sideways at both ends
    let main = a0;
    for (let k = wayStart[w]; k < wayStart[w + 1]; k++) if (len[wayArcs[k] >> 1] > len[main >> 1]) main = wayArcs[k];
    const width = (a) => curbR[a >> 1] + curbL[a >> 1];
    for (let k = wayStart[w]; k < wayStart[w + 1]; k++) {
      const a = wayArcs[k];
      if (a === main || len[a >> 1] >= 25 || width(a) <= width(main) + 2 || !laneCount[main]) continue;
      laneCount[a] = laneCount[main];
      for (let j = 0; j < 3; j++) laneOff[a * 3 + j] = laneOff[main * 3 + j];
      reasons.chordLanes++;
    }
    // the drawn carriageway (paths): a lane whose car would leave it at any station goes
    if (paths?.carBand) for (let k = wayStart[w]; k < wayStart[w + 1]; k++) {
      const a = wayArcs[k], fwd = a & 1 ? -1 : 1, band = paths.carBand(a >> 1);
      let kept = 0;
      for (let j = 0; j < laneCount[a]; j++) {
        const off = laneOff[a * 3 + j];
        if (inBand(band, fwd * off)) laneOff[a * 3 + kept++] = off; else reasons.laneOffField++;
      }
      laneCount[a] = kept;
    }
    let lanes = 3;
    for (let k = wayStart[w]; k < wayStart[w + 1]; k++) lanes = Math.min(lanes, laneCount[wayArcs[k]]);
    // lanes refitted inside the carriageway (paths: a lateral shift along the whole way, metres to the right of travel)
    const shifts = paths?.laneShifts?.(a0);
    if (shifts) for (const [j, d] of shifts) for (let k = wayStart[w]; k < wayStart[w + 1]; k++) {
      const a = wayArcs[k];
      if (j < laneCount[a]) laneOff[a * 3 + j] += d;
    }
    // lanes of this way whose swept path leaves the carriageway somewhere along it (a bend between two links): gone
    const drops = paths?.laneDrops?.(a0);
    if (drops) for (const j of drops) {
      if (j >= lanes) continue;
      for (let k = wayStart[w]; k < wayStart[w + 1]; k++) {
        const a = wayArcs[k];
        for (let q = j; q < laneCount[a] - 1; q++) laneOff[a * 3 + q] = laneOff[a * 3 + q + 1];
        laneCount[a]--;
      }
      lanes--; reasons.laneOffField++;
    }
    wayLanes[w] = lanes;
    if (!lanes) { wayDead[w] = 1; reasons.waysOffField++; }
  }
  const firstArc = (w) => wayArcs[wayStart[w]], lastArc = (w) => wayArcs[wayStart[w + 1] - 1];
  // Ways leaving each node (CSR)
  const wayOutStart = new Int32Array(N + 1);
  for (let w = 0; w < W; w++) wayOutStart[wayFrom[w] + 1]++;
  for (let n = 0; n < N; n++) wayOutStart[n + 1] += wayOutStart[n];
  const wayOut = new Int32Array(W), wfill = wayOutStart.slice(0, N);
  for (let w = 0; w < W; w++) wayOut[wfill[wayFrom[w]]++] = w;
  const wayTurnOk = (w, x) => turnOk(lastArc(w), firstArc(x));
  // Ways arriving at each node (CSR): the approaches to a junction
  const wayInStart = new Int32Array(N + 1);
  for (let w = 0; w < W; w++) wayInStart[wayTo[w] + 1]++;
  for (let n = 0; n < N; n++) wayInStart[n + 1] += wayInStart[n];
  const wayIn = new Int32Array(W), wfillIn = wayInStart.slice(0, N);
  for (let w = 0; w < W; w++) wayIn[wfillIn[wayTo[w]]++] = w;

  yield 'way tables';
  // Largest strongly connected set of ways (iterative Tarjan)
  const index = new Int32Array(W).fill(-1), low = new Int32Array(W), onStack = new Uint8Array(W);
  const stack = new Int32Array(W), call = new Int32Array(W), iter = new Int32Array(W), comp = new Int32Array(W).fill(-1);
  let counter = 0, sp = 0, compCount = 0, best = -1, bestSize = 0;
  for (let root = 0; root < W; root++) {
    if (index[root] >= 0 || wayDead[root]) continue;
    let cp = 0;
    call[cp++] = root; index[root] = low[root] = counter++; stack[sp++] = root; onStack[root] = 1;
    iter[root] = wayOutStart[wayTo[root]];
    while (cp) {
      if (pause(1 / 16)) yield 'components';
      const v = call[cp - 1], end = wayOutStart[wayTo[v] + 1];
      if (iter[v] < end) {
        const w = wayOut[iter[v]++];
        if (!wayTurnOk(v, w) || wayDead[w]) continue;
        if (index[w] < 0) {
          index[w] = low[w] = counter++; stack[sp++] = w; onStack[w] = 1; iter[w] = wayOutStart[wayTo[w]];
          call[cp++] = w;
        } else if (onStack[w]) low[v] = Math.min(low[v], index[w]);
      } else {
        cp--;
        if (cp) { const u = call[cp - 1]; low[u] = Math.min(low[u], low[v]); }
        if (low[v] === index[v]) {
          let size = 0, w;
          do { w = stack[--sp]; onStack[w] = 0; comp[w] = compCount; size++; } while (w !== v);
          if (size > bestSize) { bestSize = size; best = compCount; }
          compCount++;
        }
      }
    }
  }
  yield 'components';
  const liveWay = new Uint8Array(W), live = new Uint8Array(A), tileLength = new Map();
  let liveLength = 0, liveWays = 0;
  for (let w = 0; w < W; w++) {
    if (pause(0.25)) yield 'live ways';
    if (comp[w] !== best) { reasons.isolated += wayStart[w + 1] - wayStart[w]; continue; }
    liveWay[w] = 1; liveWays++; liveLength += wayLen[w];
    for (let k = wayStart[w]; k < wayStart[w + 1]; k++) {
      const arc = wayArcs[k], i = arc >> 1;
      live[arc] = 1;
      const key = tileKey(Math.floor((lx[i * 4] + lx[i * 4 + 2]) / 2 / TILE), Math.floor((lx[i * 4 + 1] + lx[i * 4 + 3]) / 2 / TILE));
      tileLength.set(key, (tileLength.get(key) || 0) + len[i]);
    }
  }
  // A walk side whose line passes within 1.6 m of another link's live lane is not a walk (three overlapping Sunset Blvd
  // centrelines put one roadway's lane along another's nominal walk)
  for (let i = 0; i < L; i++) {
    if (!walkSides[i]) continue;
    if (pause(1 / 2)) yield 'walks';
    const ux = (lx[i * 4 + 2] - lx[i * 4]) / len[i], uz = (lx[i * 4 + 3] - lx[i * 4 + 1]) / len[i];
    for (let side = 1; side <= 2; side++) {
      if (!(walkSides[i] & side)) continue;
      const o = side === 1 ? (curbR[i] + walkR[i]) / 2 : -(curbL[i] + walkL[i]) / 2;
      let bad = false;
      const b0 = degree[nodeA[i]] >= 3 ? mouth[i * 2] + 1 : 4, b1 = degree[nodeB[i]] >= 3 ? mouth[i * 2 + 1] + 1 : 4;
      for (let t = b0; t < len[i] - b1 && !bad; t += 4) {
        if (pause(1 / 4)) yield 'walks';
        const x = lx[i * 4] + ux * t - uz * o, z = lx[i * 4 + 1] + uz * t + ux * o;
        const ids = graph.buckets.get(tileKey(Math.floor(x / TILE), Math.floor(z / TILE)));
        if (!ids) continue;
        for (let q = 0; q < ids.length && !bad; q++) {
          const j = ids[q];
          if (j === i || !(live[2 * j] || live[2 * j + 1])) continue;
          const vx = (lx[j * 4 + 2] - lx[j * 4]) / len[j], vz = (lx[j * 4 + 3] - lx[j * 4 + 1]) / len[j];
          if (Math.abs(vx * ux + vz * uz) < 0.7) continue; // a cross street meets the walk at a crosswalk, not along it
          const rx = x - lx[j * 4], rz = z - lx[j * 4 + 1], tj = rx * vx + rz * vz;
          if (tj < 0 || tj > len[j]) continue;
          const lat = -vz * rx + vx * rz;
          for (let a = 2 * j; a <= 2 * j + 1 && !bad; a++) {
            if (!live[a]) continue;
            for (let k = 0; k < laneCount[a]; k++) if (Math.abs(lat - (a & 1 ? -1 : 1) * laneOff[a * 3 + k]) < 1.6) { bad = true; break; }
          }
        }
      }
      if (bad) { walkSides[i] &= ~side; reasons.walkOnLane++; }
    }
  }
  // Sidewalk length per 64 m tile, weighted toward commercial blocks (the walkers' target round the rider)
  const tileWalk = new Map();
  for (let i = 0; i < L; i++) {
    if (pause(1 / 8)) yield 'walks';
    const sides = (walkSides[i] & 1) + ((walkSides[i] >> 1) & 1);
    if (!sides) continue;
    const key = tileKey(Math.floor((lx[i * 4] + lx[i * 4 + 2]) / 2 / TILE), Math.floor((lx[i * 4 + 1] + lx[i * 4 + 3]) / 2 / TILE));
    tileWalk.set(key, (tileWalk.get(key) || 0) + len[i] * sides * (1 + 12 * shopLink[i]));
  }
  yield 'live ways';
  // Signal groups: the junction's main road (lowest class number, then the widest) is group 0
  const driveDeg = new Uint8Array(N), mainX = new Float32Array(N), mainZ = new Float32Array(N), mainClass = new Uint8Array(N).fill(9);
  const mainHalf = new Float32Array(N);
  for (let w = 0; w < W; w++) if (liveWay[w]) { driveDeg[wayFrom[w]]++; driveDeg[wayTo[w]]++; }
  for (let i = 0; i < L; i++) {
    if (pause(0.125)) yield 'signal groups';
    const ux = (lx[i * 4 + 2] - lx[i * 4]) / len[i], uz = (lx[i * 4 + 3] - lx[i * 4 + 1]) / len[i];
    const c = cls[i] || 7;
    for (const n of [nodeA[i], nodeB[i]]) {
      if (c < mainClass[n] || (c === mainClass[n] && half[i] > mainHalf[n])) {
        mainClass[n] = c; mainHalf[n] = half[i]; mainX[n] = ux; mainZ[n] = uz;
      }
    }
  }
  return {
    graph, L, A, N, W, lx, len, cls, half, nodeA, nodeB, ctrl, mouth, crossNo, nodeX, nodeZ, degree,
    drivable, live, laneCount, laneOff, arcSpeed, shopWeight, outStart, outArcs,
    curbR, curbL, walkR, walkL, walkSides, walkBandA, walkBandB, shopLink, nodeLinkStart, nodeLinks, inRoad,
    arcWay, arcStation, wayStart, wayArcs, wayLen, wayLanes, wayFrom, wayTo, wayOutStart, wayOut, wayInStart, wayIn, liveWay,
    driveDeg, mainX, mainZ, tileLength, tileWalk, liveLength, liveWays, reasons,
    fromNode, toNode, dirX, dirZ, startX, startZ, turnOk, wayTurnOk, firstArc, lastArc,
    sccSize: bestSize, components: compCount,
    // a junction move's curve refitted inside the carriageway (paths: its own handle length, a share of the chord)
    moveHandle: paths?.moveHandle ?? null,
  };
}

// Is a link-frame lateral position inside one of the intervals [a, b, a, b] (NaN pairs unused)?
function inBand(band, o) {
  if (!band) return false;
  for (let k = 0; k + 1 < band.length; k += 2) if (o >= band[k] - 1e-3 && o <= band[k + 1] + 1e-3) return true;
  return false;
}
// Is a lane (centre `off` to the right of the arc) inside a pinched carriageway at every station?
function pinchClear(e, fwd, off) {
  const p = e.pinch;
  for (let k = 0; k < p.length; k += 2) {
    // pinch limits are link-frame signed offsets (cm) along the positive normal: [left, right]
    const lo = p[k] / 100 + PINCH_MARGIN, hi = p[k + 1] / 100 - PINCH_MARGIN;
    const c = fwd > 0 ? off : -off;
    if (c - LANE_HALF < lo || c + LANE_HALF > hi) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------------------------------------------
// SIMULATION
// ---------------------------------------------------------------------------------------------------------------
function makeConnector() {
  return { x0: 0, z0: 0, x1: 0, z1: 0, x2: 0, z2: 0, x3: 0, z3: 0, len: 0, curv: 0,
    lut: new Float32Array(CONN_SEG + 1), y: new Float32Array(CONN_SEG + 1), from: -1, to: -1, node: -1, turn: 0 };
}

/**
 * @param net prepareOuterNetwork() result
 * @param host { groundY(x,z) -> y, normalAt(x,z,out), signalPhase(time, group, count) -> 'green'|'amber'|'red',
 *               writeBody(body, vehicle) -> body, paint: {kind: [[r,g,b],...]} }
 */
export function createOuterTraffic(net, host, { mix = OUTER_CAR_MIX, seed = 0x0ade2611, capScale = 1 } = {}) {
  const rand = mulberry(seed);
  const { len, laneOff, arcSpeed, shopWeight, arcWay, arcStation, wayStart, wayArcs, wayLen, wayLanes,
    wayFrom, wayTo, wayOutStart, wayOut, liveWay, firstArc, lastArc } = net;
  const vehicles = [];
  let id = 0;
  for (const [kind, count] of Object.entries(mix)) {
    const palette = host.paint?.[kind] || [[0.8, 0.8, 0.8]];
    for (let k = 0; k < count; k++) {
      const big = kind === 'suv' || kind === 'van';
      const col = palette[(k * 3 + id) % palette.length];
      vehicles.push({
        outer: true, id: id++, bus: false, bodyType: kind, farBody: 'sedan', isTaxi: kind === 'taxi', isNYPD: false, isSUV: big,
        paint: [Math.fround(col[0]), Math.fround(col[1]), Math.fround(col[2])],
        half: big ? 2.3 : 2.25, halfWidth: big ? 0.92 : 0.86, axle: big ? 1.4 : 1.38, track: big ? 0.87 : 0.83, driver: DRIVER,
        groundRef: NaN, groundX: 0, groundZ: 0, liftF: 0, liftR: 0,
        vFactor: 0.9 + rand() * 0.2, v0: 10,
        active: false, way: -1, lane: 0, s: 0, s0: 0, sEnd: 0, sStop: 0, k: 0, phase: 0, cs: 0,
        next: -1, next2: -1, nextLane: 0, nextS0: 0, turn: 0, committed: false,
        conn: makeConnector(), trail: makeConnector(), hasTrail: false,
        prof: new Float32Array(PROFILE), profStep: 2, profN: 1,
        nextProf: new Float32Array(PROFILE), nextStep: 2, nextN: 1,
        speed: 0, acc: 0, gap: Infinity, leaderSpeed: 0, wait: 0, stopTime: 0, stopDone: false, stopAt: 0,
        x: 0, y: 0, z: 0, prevX: 0, prevZ: 0, tx: 0, tz: 1, yaw: 0, yawRate: 0, steer: 0,
        yFront: 0, yRear: 0, grade: 0, gradePitch: 0, gradeRoll: 0, gradeV0: 1,
        pitch: 0, roll: 0, pitchVel: 0, rollVel: 0, vx: 0, vz: 0, yawOffset: 0, yawVel: 0,
        blink: 0, blinkPhase: rand() * 0.8, wheelSpin: rand() * Math.PI * 2, dl: 0, dlv: 0,
        pAhead: Infinity, pRight: 0, pSpeed: 0, velocityX: 0, velocityZ: 0, dynamicBody: {},
        curvGuess: 0.02, connLenGuess: 12, stuckTime: 0, _camDistSq: 0, _effDist: 0, _sinY: 0, _cosY: 1, _braking: 0,
      });
    }
  }
  const N = net.N;
  const boxCount = new Uint8Array(N), boxWay = new Int32Array(N).fill(-1), boxTurns = new Uint8Array(N);
  const touched = new Int32Array(vehicles.length * 2 + 8);
  let touchedCount = 0;
  const pt = { x: 0, z: 0, dx: 0, dz: 0 };
  const normal = { x: 0, y: 1, z: 0 };
  const stats = { active: 0, target: 0, spawned: 0, retired: 0, profileQueries: 0, surfaceQueries: 0, connectors: 0, retiredOnRider: 0,
    corridor: 0, corridorTarget: 0, corridorKind: '', corridorSpawns: 0, corridorShed: 0, donors: 0, hourScale: 1, movesRefusedNearSites: 0, passes: 0 };
  let clock = 0, focusX = 0, focusZ = 0, fwdX = 0, fwdZ = 0, enabled = true;
  let player = null, visible = () => false;

  // -- geometry -------------------------------------------------------------------------------------------------
  // Index (into wayArcs) of the arc holding station s of way w, from a hint
  function arcAt(w, s, hint) {
    let k = clamp(hint, wayStart[w], wayStart[w + 1] - 1);
    while (k > wayStart[w] && arcStation[wayArcs[k]] > s) k--;
    while (k < wayStart[w + 1] - 1 && arcStation[wayArcs[k]] + len[wayArcs[k] >> 1] <= s) k++;
    return k;
  }
  const offsetOf = (arc, lane) => laneOff[arc * 3 + Math.min(lane, net.laneCount[arc] - 1)];
  // Lane point at station s of way w: the chord's point plus its lane offset, mitred into the neighbouring chords
  // (offsets blend linearly along a chord between the two joint mitres, so the lane is continuous)
  function wayPoint(w, lane, s, out, hint = wayStart[w]) {
    const k = arcAt(w, s, hint), arc = wayArcs[k];
    const dx = net.dirX(arc), dz = net.dirZ(arc), L = len[arc >> 1], t = s - arcStation[arc];
    const o = offsetOf(arc, lane);
    let ax = -dz * o, az = dx * o, bx = ax, bz = az;
    if (k > wayStart[w]) {
      const p = wayArcs[k - 1], px = -net.dirZ(p), pz = net.dirX(p), mx = px - dz, mz = pz + dx;
      const den = Math.max(0.3, 1 + px * -dz + pz * dx), oo = (offsetOf(p, lane) + o) / 2;
      ax = mx * oo / den; az = mz * oo / den;
    }
    if (k < wayStart[w + 1] - 1) {
      const q = wayArcs[k + 1], qx = -net.dirZ(q), qz = net.dirX(q), mx = qx - dz, mz = qz + dx;
      const den = Math.max(0.3, 1 + qx * -dz + qz * dx), oo = (offsetOf(q, lane) + o) / 2;
      bx = mx * oo / den; bz = mz * oo / den;
    }
    // the plain offset along the chord; the joint's mitre only over the last few metres at each end, capped
    const cx = -dz * o, cz = dx * o, cap = 1.5 * Math.abs(o) + 0.01;
    const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
    if (la > cap) { ax *= cap / la; az *= cap / la; }
    if (lb > cap) { bx *= cap / lb; bz *= cap / lb; }
    const blend = Math.min(6, L / 2);
    let ox = cx, oz = cz;
    if (t < blend) { const f = clamp(t / blend, 0, 1); ox = ax + (cx - ax) * f; oz = az + (cz - az) * f; }
    else if (t > L - blend) { const f = clamp((t - (L - blend)) / blend, 0, 1); ox = cx + (bx - cx) * f; oz = cz + (bz - cz) * f; }
    out.x = net.startX(arc) + dx * t + ox;
    out.z = net.startZ(arc) + dz * t + oz;
    out.dx = dx; out.dz = dz;
    return k;
  }
  // Lane ends: past the junction's crosswalk; the stop line is the painted bar (crosswalk middle + 2.9 m out)
  const arcEnd = (arc, atTo) => ((arc >> 1) * 2) + ((arc & 1) ? (atTo ? 0 : 1) : (atTo ? 1 : 0));
  const entrySetback = (w) => Math.min(wayLen[w] * 0.5, net.mouth[arcEnd(firstArc(w), false)] + 1.6);
  const exitSetback = (w) => Math.min(wayLen[w] * 0.5, net.mouth[arcEnd(lastArc(w), true)] + 1.6);
  const stopLine = (w) => wayLen[w] - (net.mouth[arcEnd(lastArc(w), true)] + 3.0);
  // Junction control: survey stop control as mapped; signals and uncontrolled junctions as all-way stops.
  // - a stop on some approaches only (35th stops, Santiago goes) is a two-way stop: the others have priority;
  // - a signal is driven as an all-way stop while no heads are drawn (host.signalHeads);
  // - a junction of three or more drivable arms where no approach has any control is an all-way stop.
  // (0 go, 1 stop, 2 signal)
  const rawControl = (w) => { const a = lastArc(w), c = net.ctrl[a >> 1]; return a & 1 ? c & 3 : c >> 2; };
  const anyControl = new Uint8Array(net.N), arms = new Uint8Array(net.N);
  for (let w = 0; w < net.W; w++) if (liveWay[w] && rawControl(w)) anyControl[wayTo[w]] = 1;
  // arms: distinct live links meeting at a node (a straight join of two links is not a junction)
  for (let n = 0; n < net.N; n++) {
    const seen = [];
    for (let k = wayOutStart[n]; k < wayOutStart[n + 1]; k++) { const w = wayOut[k]; if (liveWay[w] && !seen.includes(firstArc(w) >> 1)) seen.push(firstArc(w) >> 1); }
    for (let k = net.wayInStart[n]; k < net.wayInStart[n + 1]; k++) { const w = net.wayIn[k]; if (liveWay[w] && !seen.includes(lastArc(w) >> 1)) seen.push(lastArc(w) >> 1); }
    arms[n] = Math.min(255, seen.length);
  }
  const control = (w) => {
    const k = rawControl(w);
    if (k === 2) return host.signalHeads ? 2 : 1;
    if (k === 0 && arms[wayTo[w]] >= 3 && !anyControl[wayTo[w]]) return 1;
    return k;
  };
  // all-way stop: every live approach stops (taken in arrival order; no long-waiter gap needed)
  const allStop = new Uint8Array(net.N).fill(1);
  for (let w = 0; w < net.W; w++) if (liveWay[w] && control(w) !== 1) allStop[wayTo[w]] = 0;

  // Ground under a lane every ~2 m (at most PROFILE stations); returns the station count
  function fillProfile(w, lane, prof) {
    const L = wayLen[w], n = Math.min(PROFILE - 1, Math.max(1, Math.ceil(L / 2)));
    let hint = wayStart[w];
    for (let k = 0; k <= n; k++) {
      hint = wayPoint(w, lane, (k * L) / n, pt, hint);
      prof[k] = host.groundY(pt.x, pt.z, wayArcs[hint] >> 1);
    }
    stats.profileQueries += n + 1;
    return n;
  }
  function profileY(prof, step, n, s) {
    const f = clamp(s / step, 0, n), k = Math.min(n - 1, Math.floor(f)), t = f - k;
    return prof[k] + (prof[k + 1] - prof[k]) * t;
  }

  function buildConnector(c, w, lane, sOut, x, laneX, sIn) {
    wayPoint(w, lane, sOut, pt, wayStart[w + 1] - 1);
    c.x0 = pt.x; c.z0 = pt.z;
    const dx0 = pt.dx, dz0 = pt.dz;
    wayPoint(x, laneX, sIn, pt);
    c.x3 = pt.x; c.z3 = pt.z;
    const dx1 = pt.dx, dz1 = pt.dz;
    // a straight move: a gentle S; a turn: handles reaching toward where the two lane lines cross, so the car's inner
    // side keeps off the corner's kerb (a circular arc between the lane ends, 0.38, cut the drawn corners)
    const turning = dx0 * dx1 + dz0 * dz1 < 0.7;
    const refit = net.moveHandle?.(lastArc(w), firstArc(x));
    const d = Math.hypot(c.x3 - c.x0, c.z3 - c.z0), h = Math.max(0.05, d * (refit ?? (turning ? 0.6 : 0.38)));
    c.x1 = c.x0 + dx0 * h; c.z1 = c.z0 + dz0 * h;
    c.x2 = c.x3 - dx1 * h; c.z2 = c.z3 - dz1 * h;
    let px = c.x0, pz = c.z0, total = 0;
    c.lut[0] = 0;
    const linkOut = lastArc(w) >> 1, linkIn = firstArc(x) >> 1;
    c.y[0] = host.groundY(c.x0, c.z0, linkOut, linkIn);
    for (let k = 1; k <= CONN_SEG; k++) {
      bezier(c, k / CONN_SEG, pt);
      total += Math.hypot(pt.x - px, pt.z - pz);
      px = pt.x; pz = pt.z;
      c.lut[k] = total;
      c.y[k] = host.groundY(pt.x, pt.z, linkOut, linkIn);
    }
    stats.profileQueries += CONN_SEG + 1;
    stats.connectors++;
    c.len = Math.max(0.01, total);
    c.curv = Math.abs(Math.atan2(dx0 * dz1 - dz0 * dx1, dx0 * dx1 + dz0 * dz1)) / c.len;
    c.from = w; c.to = x;
  }
  function bezier(c, t, out) {
    const u = 1 - t, a = u * u * u, b = 3 * u * u * t, d = 3 * u * t * t, e = t * t * t;
    out.x = a * c.x0 + b * c.x1 + d * c.x2 + e * c.x3;
    out.z = a * c.z0 + b * c.z1 + d * c.z2 + e * c.z3;
    const da = -3 * u * u, db = 3 * u * u - 6 * u * t, dd = 6 * u * t - 3 * t * t, de = 3 * t * t;
    const tx = da * c.x0 + db * c.x1 + dd * c.x2 + de * c.x3, tz = da * c.z0 + db * c.z1 + dd * c.z2 + de * c.z3;
    const l = Math.hypot(tx, tz) || 1;
    out.dx = tx / l; out.dz = tz / l;
    return out;
  }
  function connParam(c, s) {
    s = clamp(s, 0, c.len);
    let k = 1;
    while (k < CONN_SEG && c.lut[k] < s) k++;
    const a = c.lut[k - 1], b = c.lut[k];
    return (k - 1 + (b > a ? (s - a) / (b - a) : 0)) / CONN_SEG;
  }
  function connY(c, s) {
    const f = connParam(c, s) * CONN_SEG, k = Math.min(CONN_SEG - 1, Math.floor(f)), t = f - k;
    return c.y[k] + (c.y[k + 1] - c.y[k]) * t;
  }

  // -- routes ---------------------------------------------------------------------------------------------------
  const wdx = (w, last) => net.dirX(last ? lastArc(w) : firstArc(w)), wdz = (w, last) => net.dirZ(last ? lastArc(w) : firstArc(w));
  function turnWeight(v, w, x) {
    const dot = wdx(w, true) * wdx(x, false) + wdz(w, true) * wdz(x, false);
    let p = dot > 0.85 ? 3.5 : 1;
    // drift back toward the rider when far away; beyond the bubble, turn back rather than drive on away
    const d = Math.hypot(focusX - v.x, focusZ - v.z);
    if (d > 200) {
      const toward = (wdx(x, false) * (focusX - v.x) + wdz(x, false) * (focusZ - v.z)) / d;
      if (toward > 0) p *= 3;
      else if (d > LIVE_RADIUS && toward < -0.3) p *= 0.05;
    }
    return p * (1 + 0.5 * (shopWeight[firstArc(x)] - 1));
  }
  // The way after w: mostly straight on, sometimes a turn (seeded)
  function chooseNext(v, w) {
    const n = wayTo[w], a = wayOutStart[n], b = wayOutStart[n + 1];
    let total = 0;
    for (let k = a; k < b; k++) { const x = wayOut[k]; if (liveWay[x] && net.wayTurnOk(w, x) && moveOk(w, x)) total += turnWeight(v, w, x); }
    let r = rand() * total, pick = -1;
    for (let k = a; k < b; k++) {
      const x = wayOut[k];
      if (!liveWay[x] || !net.wayTurnOk(w, x) || !moveOk(w, x)) continue;
      pick = x;
      r -= turnWeight(v, w, x);
      if (r < 0) break;
    }
    return pick;
  }
  // Signed angle of the move w -> x (positive turns right, x east / z south)
  function exitAngle(w, x) {
    if (x < 0) return 0;
    const dx0 = wdx(w, true), dz0 = wdz(w, true), dx1 = wdx(x, false), dz1 = wdz(x, false);
    return Math.atan2(dx0 * dz1 - dz0 * dx1, dx0 * dx1 + dz0 * dz1);
  }
  function turnOf(w, x) {
    const dx0 = wdx(w, true), dz0 = wdz(w, true), dx1 = wdx(x, false), dz1 = wdz(x, false);
    const cross = dx0 * dz1 - dz0 * dx1, dot = dx0 * dx1 + dz0 * dz1;
    return Math.abs(cross) < 0.5 && dot > 0 ? 0 : cross > 0 ? 1 : -1; // 1 = right turn (x east, z south)
  }

  // Enter way w on lane: its stations, profile, and the move after it
  function enterWay(v, w, lane, s, profile) {
    v.way = w; v.lane = lane; v.k = arcAt(w, s, wayStart[w]);
    v.s0 = entrySetback(w);
    v.sEnd = Math.max(v.s0, wayLen[w] - exitSetback(w));
    v.sStop = Math.max(v.s0, Math.min(v.sEnd, stopLine(w)));
    v.s = s;
    v.stopDone = false; v.stopTime = 0; v.committed = false;
    if (profile) { v.profN = fillProfile(w, lane, v.prof); v.profStep = wayLen[w] / v.profN; }
    // The move at the end of w was planned one junction ahead (the lane on w was chosen for it); plan the next one
    const planned = v.next2 >= 0 && wayFrom[v.next2] === wayTo[w] && liveWay[v.next2] && net.wayTurnOk(w, v.next2) && moveOk(w, v.next2);
    const x = planned ? v.next2 : chooseNext(v, w);
    v.next = x;
    v.next2 = -1;
    if (x < 0) return;
    v.turn = turnOf(w, x);
    v.next2 = chooseNext(v, x);
    // lane on x for the turn at its end: the kerb lane turns right, the inner lane left, straight on keeps its lane
    const n = wayLanes[x], turn2 = v.next2 >= 0 ? turnOf(x, v.next2) : 0;
    v.nextLane = turn2 > 0 ? 0 : turn2 < 0 ? n - 1 : Math.min(n - 1, lane);
    v.nextS0 = entrySetback(x);
    v.curvGuess = v.turn === 0 ? 0.01 : 1 / Math.max(4, net.half[firstArc(x) >> 1] + 2);
    v.connLenGuess = (wayLen[w] - v.sEnd) + v.nextS0;
  }

  // -- who is where ---------------------------------------------------------------------------------------------
  // Position of u along (way, lane), or NaN: on it, or in the junction curve into or out of it
  function posOn(u, w, lane) {
    if (u.phase === 0) return u.way === w && u.lane === lane ? u.s : NaN;
    if (u.way === w && u.lane === lane) return u.sEnd + u.cs;
    if (u.next === w && u.nextLane === lane) return u.nextS0 - (u.conn.len - u.cs);
    return NaN;
  }
  function leaderGap(v) {
    let gap = Infinity, speed = 0;
    const onWay = v.phase === 0 ? v.way : v.next, lane = v.phase === 0 ? v.lane : v.nextLane;
    const pos = v.phase === 0 ? v.s : v.nextS0 - (v.conn.len - v.cs);
    for (let k = 0; k < vehicles.length; k++) {
      const u = vehicles[k];
      if (u === v || !u.active) continue;
      let p = posOn(u, onWay, lane);
      if (p === p && p > pos) {
        const g = p - pos - u.half - v.half;
        if (g < gap) { gap = g; speed = u.speed; }
        continue;
      }
      // past the junction, on the lane v is heading for
      if (v.phase === 0 && v.next >= 0 && !(u.phase === 1 && u.way === v.way && u.lane === v.lane)) {
        p = posOn(u, v.next, v.nextLane);
        if (p === p) {
          const g = (v.sEnd - v.s) + v.connLenGuess + (p - v.nextS0) - u.half - v.half;
          if (g > -u.half - v.half && g < gap) { gap = g; speed = u.speed; continue; }
        }
      }
      // any other car whose body lies across v's way just ahead (two lanes converging in a junction curve)
      const dx = u.x - v.x, dz = u.z - v.z;
      if (dx > 16 || dx < -16 || dz > 16 || dz < -16) continue;
      const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw), ahead = dx * fx + dz * fz;
      if (ahead <= 0.3 || Math.abs(dz * fx - dx * fz) > v.halfWidth + u.halfWidth + 0.3) continue;
      if (Math.sin(u.yaw) * fx + Math.cos(u.yaw) * fz < 0.5) continue; // (only a car going v's way: crossings are the box's)
      const g = ahead - u.half - v.half;
      if (g < gap) { gap = g; speed = 0; }
    }
    v.gap = gap; v.leaderSpeed = speed;
    return gap;
  }

  // -- driving --------------------------------------------------------------------------------------------------
  const freeAcc = (v) => v.driver.a * (1 - (v.speed / Math.max(0.5, v.v0 * v.gradeV0)) ** 4);
  function brake(v, gap, speed, s0 = v.driver.s0, T = v.driver.T) {
    const { a, b } = v.driver;
    const desired = s0 + Math.max(0, v.speed * T + (v.speed * (v.speed - speed)) / (2 * Math.sqrt(a * b)));
    return -a * (desired / Math.max(gap, 0.1)) ** 2;
  }
  const stopAt = (v, d, s0 = 0.6) => brake(v, d, 0, s0, 0);
  const canStopBefore = (v, d) => freeAcc(v) + stopAt(v, d) > -v.driver.b;

  function relateToPlayer(v) {
    v.pAhead = Infinity;
    if (!player || !player.active) return;
    if (v.y + 2.2 <= player.minY || v.y - 0.5 >= player.maxY) return;
    const dx = player.x - v.x, dz = player.z - v.z;
    if (Math.abs(dx) > LOOKAHEAD + 10 || Math.abs(dz) > LOOKAHEAD + 10) return;
    const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
    v.pAhead = dx * fx + dz * fz;
    v.pRight = dz * fx - dx * fz;
    v.pSpeed = Math.max(0, player.vx * fx + player.vz * fz);
  }
  function onPlayer(v) {
    if (!player || !player.active || v.y + 2.2 <= player.minY || v.y - 0.5 >= player.maxY) return false;
    const dx = player.x - v.x, dz = player.z - v.z, fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
    const angle = player.headingY - v.yaw, c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle));
    return Math.abs(dx * fx + dz * fz) < v.half + player.halfL * c + player.halfW * s - 0.3
      && Math.abs(dz * fx - dx * fz) < v.halfWidth + player.halfW * c + player.halfL * s - 0.3;
  }
  function playerGap(v) {
    if (v.pAhead < 0 || v.pAhead > LOOKAHEAD) return Infinity;
    const angle = player.headingY - v.yaw, c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle));
    // (moving over to another lane: the rider measured from the lane the car is moving into)
    if (Math.abs(v.pRight + v.dl) > v.halfWidth + player.halfW * c + player.halfL * s + 0.5) return Infinity;
    return v.pAhead - v.half - player.halfL * c - player.halfW * s;
  }

  // Box: vehicles crossing a junction node. Compatible: same approach, or straight/right from opposite approaches.
  // May v cross junction n alongside every car holding it? Same approach: other lanes, not into the same lane, in
  // lane order; the opposite approach: straight on or right, neither turning left; anything else waits.
  // A car holds the box from its commitment until it has covered 45% of its curve (it is leaving: the next car still
  // starts from rest at its stop line, behind it)
  const holdsBox = (u) => (u.phase === 0 && u.committed) || (u.phase === 1 && u.cs < 0.45 * u.conn.len);
  function boxFree(n, v) {
    if (!boxCount[n]) return true;
    for (let k = 0; k < vehicles.length; k++) {
      const u = vehicles[k];
      if (u === v || !u.active || !holdsBox(u) || wayTo[u.way] !== n) continue;
      if (u.way === v.way) {
        if (u.lane === v.lane) continue; // following in the same lane: car following keeps the gap
        if (u.next === v.next && u.nextLane === v.nextLane) return false;
        const au = exitAngle(v.way, u.next), av = exitAngle(v.way, v.next);
        if (u.lane < v.lane ? au < av - 0.05 : av < au - 0.05) return false;
        continue;
      }
      const opposite = wdx(u.way, true) * wdx(v.way, true) + wdz(u.way, true) * wdz(v.way, true) < -0.8;
      if (!opposite || v.turn < 0 || u.turn < 0) return false;
    }
    return true;
  }
  function hold(v, n) {
    if (!boxCount[n]) { touched[touchedCount++] = n; boxWay[n] = v.way; boxTurns[n] = 0; }
    boxCount[n]++;
    if (v.turn < 0) boxTurns[n] |= 2;
  }
  function rebuildBoxes() {
    for (let k = 0; k < touchedCount; k++) { const n = touched[k]; boxCount[n] = 0; boxWay[n] = -1; boxTurns[n] = 0; }
    touchedCount = 0;
    for (let k = 0; k < vehicles.length; k++) {
      const v = vehicles[k];
      if (!v.active) continue;
      if (holdsBox(v)) hold(v, wayTo[v.way]);
    }
  }

  // Committed: it will cross; it holds the box from now on, at once, for those deciding later this frame
  function commit(v) { if (!v.committed) { v.committed = true; hold(v, wayTo[v.way]); } }
  const dToLine = (u) => u.sStop - u.s - u.half;
  // At a stop: anyone on another approach of n who stopped first and still waits, or anyone coming without a stop
  function stopQueueAhead(n, v) {
    for (let k = 0; k < vehicles.length; k++) {
      const u = vehicles[k];
      if (!u.active || u === v || u.phase !== 0 || u.way === v.way || wayTo[u.way] !== n || u.committed) continue;
      // stopped first (ties by id), unless it cannot go anyway for want of room beyond the junction
      if (u.stopDone && (u.stopAt < v.stopAt || (u.stopAt === v.stopAt && u.id < v.id)) && dToLine(u) < 3
        && (u.next < 0 || roomAhead(u))) return true;
      if (control(u.way) === 0 && u.speed > 1 && dToLine(u) < 4 + u.speed * 2.5) return true;
    }
    return false;
  }
  // Uncontrolled corner: the lesser road gives way to the greater; between equals, to the one coming from the right
  function givesWay(n, v) {
    const mine = net.cls[lastArc(v.way) >> 1] || 7;
    for (let k = 0; k < vehicles.length; k++) {
      const u = vehicles[k];
      if (!u.active || u === v || u.phase !== 0 || u.way === v.way || wayTo[u.way] !== n || u.committed) continue;
      if (control(u.way) === 1) continue; // a stop approach never has priority over the through street
      const d = dToLine(u);
      if ((u.speed < 0.5 && d > 2) || d > 4 + u.speed * 2.5) continue;
      const theirs = net.cls[lastArc(u.way) >> 1] || 7;
      if (theirs !== mine) { if (theirs < mine) return true; continue; }
      const cross = wdx(v.way, true) * wdz(u.way, true) - wdz(v.way, true) * wdx(u.way, true);
      if (cross < -0.3) return true; // u comes from v's right
    }
    return false;
  }
  function starvedElsewhere(n, v) {
    for (let k = 0; k < vehicles.length; k++) {
      const u = vehicles[k];
      if (!u.active || u === v || u.phase !== 0 || u.way === v.way || wayTo[u.way] !== n || u.committed) continue;
      // (only to one who could go now if left a gap: room beyond the junction; otherwise yielding gridlocks)
      if (u.wait > STOP_TIMEOUT && u.wait > v.wait && dToLine(u) < 3 && u.next >= 0 && roomAhead(u)) return true;
    }
    return false;
  }
  const signalOffset = (n) => ((n * 2654435761) >>> 0) % 60;

  // May v cross the stop line into the junction now?
  function mayEnter(v, d) {
    const n = wayTo[v.way];
    if (v.next < 0) return false;
    if (v.committed) return true;
    const ctl = control(v.way);
    if (ctl === 2) {
      const group = Math.abs(wdx(v.way, true) * net.mainX[n] + wdz(v.way, true) * net.mainZ[n]) > 0.707 ? 0 : 1;
      const phase = host.signalPhase(clock + signalOffset(n), group, 2);
      if (phase === 'red' || (phase === 'amber' && canStopBefore(v, d))) return false;
    } else if (ctl === 1) {
      if (!v.stopDone) return false;
      if ((allStop[n] || v.wait < STOP_TIMEOUT) && stopQueueAhead(n, v)) return false;
    } else if (arms[n] >= 3 && v.wait < STOP_TIMEOUT && givesWay(n, v)) return false;
    // a gap for someone who has waited long at another approach (a stop street across a busy one): longest first
    // (two-way stops only: at an all-way stop the arrival order already serves everyone)
    if (!allStop[n] && starvedElsewhere(n, v) && (v.speed < 0.5 || canStopBefore(v, d))) return false;
    // people on (or waiting at) the crosswalks it passes over, on the way in and on the way out
    if (walkerCrossing(n, lastArc(v.way) >> 1, firstArc(v.next) >> 1, v.wait, lastArc(v.way), firstArc(v.next), v.lane, v.nextLane)) return false;
    if (!boxFree(n, v)) return false;
    if (riderAtBox(n, v)) return false;
    return roomAhead(v);
  }
  // The rider is always yielded to: in the junction box, or riding into it within the next 3 s, from any arm
  function riderAtBox(n, v) {
    if (!player?.active || Math.abs(player.y - v.y) >= 3) return false;
    const dx = net.nodeX[n] - player.x, dz = net.nodeZ[n] - player.z, d = Math.hypot(dx, dz);
    const box = net.half[lastArc(v.way) >> 1] + 6;
    if (d < box) return true;
    const closing = d > 0.1 ? (player.vx * dx + player.vz * dz) / d : 0;
    return closing > 0.5 && d - box < closing * 3 + 3;
  }
  // Room on the next lane for v (never stop inside a junction for want of space)
  function roomAhead(v) {
    let free = wayLen[v.next] - v.nextS0;
    for (let k = 0; k < vehicles.length; k++) {
      const u = vehicles[k];
      if (!u.active || u === v) continue;
      const p = posOn(u, v.next, v.nextLane);
      if (p === p && p < v.nextS0 + 2 * v.half + 4) free = Math.min(free, p - u.half - v.nextS0);
    }
    return free > v.half + 1.5;
  }

  function accelerate(v) {
    const gap = leaderGap(v);
    let worst = gap < LOOKAHEAD ? brake(v, gap, v.leaderSpeed) : 0;
    let cap = Infinity;
    if (v.phase === 0) {
      const d = v.sStop - v.s - v.half;
      if (d < LOOKAHEAD) {
        if (!mayEnter(v, d)) worst = Math.min(worst, stopAt(v, d));
        else if (!v.committed && !canStopBefore(v, d - 4)) commit(v); // (early enough that a later car can still stop)
        // slow for the bend through the junction ahead, and to a stop at a stop sign
        const vt = Math.max(2.5, Math.sqrt(v.driver.aLat / Math.max(v.curvGuess, 1e-3)));
        cap = Math.sqrt(vt * vt + 4 * Math.max(0, v.sEnd - v.s));
        if (control(v.way) === 1 && !v.stopDone) cap = Math.min(cap, Math.sqrt(4 * Math.max(0, d) + 0.04));
      }
    } else cap = Math.max(2.5, Math.sqrt(v.driver.aLat / Math.max(v.conn.curv, 1e-3)));
    // a walker on a crosswalk in the car's path: brake as for the rider
    const wg = walkerGap(v);
    if (wg < 30) {
      worst = Math.min(worst, brake(v, wg, 0, 1.5));
      if (wg < v.gap) { v.gap = wg; v.leaderSpeed = 0; }
    }
    const pg = playerGap(v);
    if (pg < LOOKAHEAD) {
      worst = Math.min(worst, brake(v, pg, v.pSpeed));
      if (pg < v.gap) { v.gap = pg; v.leaderSpeed = v.pSpeed; }
      if (pg < 12 && v.pSpeed < 1 && v.speed < 1 && v.wait > 2.5) tryPass(v);
    }
    const gravity = -9.81 * v.grade * 0.5;
    let free = freeAcc(v) + gravity;
    if (gravity < 0) free = Math.max(free, Math.min(freeAcc(v), 0.3));
    v.acc = clamp(Math.min(free + worst, (cap - v.speed) * 2), -9, v.driver.a);
  }

  function startConnector(v) {
    const c = v.trail; v.trail = v.conn; v.conn = c; // the old curve becomes the trail
    v.hasTrail = true;
    buildConnector(v.conn, v.way, v.lane, v.sEnd, v.next, v.nextLane, v.nextS0);
    v.conn.node = wayTo[v.way];
    commit(v);
    v.phase = 1;
    v.cs = v.s - v.sEnd;
    // the next lane's ground now, while the curve is driven
    v.nextN = fillProfile(v.next, v.nextLane, v.nextProf);
    v.nextStep = wayLen[v.next] / v.nextN;
  }
  function leaveConnector(v) {
    const over = v.cs - v.conn.len;
    const p = v.prof; v.prof = v.nextProf; v.nextProf = p;
    v.profStep = v.nextStep; v.profN = v.nextN;
    v.phase = 0;
    enterWay(v, v.next, v.nextLane, v.nextS0 + over, false);
  }

  function drive(v, dt) {
    accelerate(v);
    const before = v.speed;
    v.speed = Math.max(0, v.speed + v.acc * dt);
    let ds = v.speed * dt;
    if (ds > v.gap - 0.3) { ds = Math.max(0, v.gap - 0.3); v.speed = Math.min(v.speed, v.leaderSpeed); }
    v.acc = Math.max(-9, (v.speed - before) / dt);
    v.wait = v.speed < 0.5 ? v.wait + dt : 0;
    if (v.phase === 0 && control(v.way) === 1 && !v.stopDone) {
      if (v.sStop - v.s - v.half < 2.5 && v.speed < 0.3) {
        v.stopTime += dt;
        if (v.stopTime >= STOP_HOLD) { v.stopDone = true; v.stopAt = clock; }
      } else v.stopTime = 0;
    }
    if (v.phase === 0) {
      v.s += ds;
      // never past the stop line without leave to go (unless too fast to stop: then it is committed)
      if (!v.committed && v.s + v.half > v.sStop + 0.3) {
        if (mayEnter(v, 0) || v.speed >= 4) commit(v);
        else { v.s = Math.min(v.s, v.sStop - v.half + 0.3); v.speed = 0; }
      }
      if (v.s >= v.sEnd) {
        if (v.next < 0) { v.s = v.sEnd; v.speed = 0; return; }
        startConnector(v);
      }
    } else {
      v.cs += ds;
      if (v.cs >= v.conn.len) leaveConnector(v);
    }
  }

  // Path point at distance c along v's current piece, and the road height there
  function pathPoint(v, c, out) {
    if (v.phase === 1) {
      if (c < 0) return wayPoint(v.way, v.lane, v.sEnd + c, out, v.k);
      if (c > v.conn.len) return wayPoint(v.next, v.nextLane, v.nextS0 + c - v.conn.len, out);
      return bezier(v.conn, connParam(v.conn, c), out);
    }
    if (c < v.s0 && v.hasTrail && v.trail.to === v.way) {
      const back = v.trail.len - (v.s0 - c);
      if (back >= 0) return bezier(v.trail, connParam(v.trail, back), out);
    }
    return wayPoint(v.way, v.lane, c, out, v.k);
  }
  function pathY(v, c) {
    if (v.phase === 1) {
      if (c < 0) return profileY(v.prof, v.profStep, v.profN, v.sEnd + c);
      if (c > v.conn.len) return profileY(v.nextProf, v.nextStep, v.nextN, v.nextS0 + c - v.conn.len);
      return connY(v.conn, c);
    }
    if (c < v.s0 && v.hasTrail && v.trail.to === v.way) {
      const back = v.trail.len - (v.s0 - c);
      if (back >= 0) return connY(v.trail, back);
    }
    return profileY(v.prof, v.profStep, v.profN, c);
  }
  const front = { x: 0, z: 0, dx: 0, dz: 0 }, rear = { x: 0, z: 0, dx: 0, dz: 0 };
  function locate(v) {
    const c = v.phase === 1 ? v.cs : v.s;
    if (v.phase === 0) {
      v.k = arcAt(v.way, v.s, v.k);
      v.v0 = arcSpeed[wayArcs[v.k]] * v.vFactor;
    }
    pathPoint(v, c + v.axle, front);
    pathPoint(v, c - v.axle, rear);
    v.yFront = pathY(v, c + v.axle);
    v.yRear = pathY(v, c - v.axle);
    v.y = Math.max(pathY(v, c), (v.yFront + v.yRear) / 2);
    v.grade = (v.yFront - v.yRear) / (2 * v.axle);
    v.gradePitch = Math.atan(v.grade);
    v.gradeV0 = Math.max(0.45, 1 - Math.max(0, Math.abs(v.grade) - GRADE_SLOW) * 2.5);
    const l = Math.hypot(front.x - rear.x, front.z - rear.z) || 1;
    v.tx = (front.x - rear.x) / l; v.tz = (front.z - rear.z) / l;
    v.x = (front.x + rear.x) / 2; v.z = (front.z + rear.z) / 2;
    // moving over to the next lane (passing a stopped rider): still part of the way across, to the right by dl
    if (v.dl) { v.x += -v.tz * v.dl; v.z += v.tx * v.dl; }
  }
  // The car on the finished street (host.surfaceAt: the sampler's ground with the street layer, asked with the car's
  // own height, so a deck and the street under it each keep their cars): within SETTLE_NEAR of the camera its four
  // wheel contacts (4 queries), farther its two axle middles and their surfaces' tilt (2 queries). Heights at both
  // axles, pitch and roll come from these; each axle's wheels keep their own cross-slope (liftF, liftR: half the
  // height difference across, used by the wheel drawing), the body takes the mean roll. The lane profile only seeds the
  // height a newly placed car asks with.
  const SETTLE_NEAR = 160, nF = { x: 0, y: 1, z: 0 }, nR = { x: 0, y: 1, z: 0 };
  function settle(v) {
    // The links that choose a deck's level (host.surfaceAt): on a way, its link, and within ADJOIN m of the junction
    // the link of the turn just driven or about to be; on a turn, both of its links.
    let link, link2 = -1;
    if (v.phase === 1) { link = lastArc(v.way) >> 1; link2 = v.next >= 0 ? firstArc(v.next) >> 1 : -1; }
    else {
      link = wayArcs[v.k] >> 1;
      if (v.hasTrail && v.trail.to === v.way && v.s - v.s0 < ADJOIN) link2 = lastArc(v.trail.from) >> 1;
      else if (v.next >= 0 && v.sEnd - v.s < ADJOIN) link2 = firstArc(v.next) >> 1;
    }
    // where the wheels are drawn (js/traffic.js placeWheels): the axles along the body's heading from its middle
    const hx = Math.sin(v.yaw + v.yawOffset), hz = Math.cos(v.yaw + v.yawOffset);
    const fx = v.x + hx * v.axle, fz = v.z + hz * v.axle, bx = v.x - hx * v.axle, bz = v.z - hz * v.axle;
    const kept = Number.isFinite(v.groundRef) && Math.abs(v.x - v.groundX) < 6 && Math.abs(v.z - v.groundZ) < 6;
    const ref = kept ? v.groundRef + 0.4 : v.y + 0.6;
    let yF, yR, roll;
    if (Math.hypot(v.x - focusX, v.z - focusZ) < SETTLE_NEAR) {
      // local +x = (tz, -tx): the right-hand wheels
      const rx = hz * v.track, rz = -hx * v.track;
      const fl = host.surfaceAt(fx - rx, fz - rz, ref, null, link, link2), fr = host.surfaceAt(fx + rx, fz + rz, ref, null, link, link2);
      const bl = host.surfaceAt(bx - rx, bz - rz, ref, null, link, link2), br = host.surfaceAt(bx + rx, bz + rz, ref, null, link, link2);
      yF = (fl + fr) / 2; yR = (bl + br) / 2;
      roll = Math.atan((fr - fl + br - bl) / (4 * v.track));
      v.liftF = (fr - fl) / 2; v.liftR = (br - bl) / 2;
      stats.surfaceQueries += 4;
    } else {
      yF = host.surfaceAt(fx, fz, ref, nF, link, link2); yR = host.surfaceAt(bx, bz, ref, nR, link, link2);
      const ny = Math.max(nF.y + nR.y, 0.4);
      roll = Math.atan(((nF.z + nR.z) * hx - (nF.x + nR.x) * hz) / ny);
      v.liftF = v.liftR = v.track * Math.sin(clamp(roll, -0.2, 0.2));
      stats.surfaceQueries += 2;
    }
    if (!Number.isFinite(yF) || !Number.isFinite(yR)) return;
    v.yFront = yF; v.yRear = yR; v.y = (yF + yR) / 2;
    v.grade = (yF - yR) / (2 * v.axle);
    v.gradePitch = Math.atan(v.grade);
    v.gradeRoll = clamp(roll, -0.2, 0.2);
    v.groundRef = v.y; v.groundX = v.x; v.groundZ = v.z;
  }
  // A car waiting behind a stopped or crawling rider in its lane passes only where its way has a second lane its own
  // way: it moves over (smoothly, from where it stands) if the rider is not in that lane and the lane is clear
  function tryPass(v) {
    const w = v.way, n = wayLanes[w];
    if (n < 2 || v.phase !== 0 || v.sEnd - v.s < 25 || v.dl) return;
    const arc = wayArcs[v.k], oldOff = offsetOf(arc, v.lane);
    for (const lane of [v.lane + 1, v.lane - 1]) {
      if (lane < 0 || lane >= n) continue;
      const shift = offsetOf(arc, lane) - oldOff; // to the right of travel
      if (Math.abs(shift) < 2 || Math.abs(v.pRight - shift) < 2.4) continue; // (the rider stands in that lane)
      if (!laneClear(w, lane, v.s, v.half + 12)) continue;
      v.lane = lane; v.dl = -shift;
      stats.passes++;
      return;
    }
  }
  function pose(v, dt) {
    // the lane change eases out over the distance driven (two thirds within 2.5 m, nearly all within 7 m: never
    // sideways at a standstill);
    // the body turns into it (a positive yaw turns left; dl < 0: the car still lies left of its new lane)
    if (v.dl) {
      v.dl *= Math.exp(-Math.max(0, v.speed * dt) * 0.45);
      if (Math.abs(v.dl) < 0.02) v.dl = 0;
      v.yawOffset = clamp(Math.atan(0.45 * v.dl), -0.3, 0.3);
    } else v.yawOffset = 0;
    const yaw = Math.atan2(v.tx, v.tz);
    let dYaw = yaw - v.yaw;
    dYaw -= Math.round(dYaw / (Math.PI * 2)) * Math.PI * 2;
    v.yaw = yaw;
    v.yawRate += (dYaw / dt - v.yawRate) * Math.min(1, dt * 8);
    const steer = clamp(Math.atan((2 * v.axle * v.yawRate) / Math.max(v.speed, 0.5)), -0.6, 0.6);
    v.steer += (steer - v.steer) * Math.min(1, dt * 10);
    v.blink = v.turn !== 0 && v.next >= 0 && (v.phase === 1 || v.sEnd - v.s < 30) ? (v.turn > 0 ? 1 : -1) : 0;
    if (host.surfaceAt) settle(v);
    else {
      host.normalAt(v.x, v.z, normal);
      // the ground's rise toward the car's local +x side, per metre (local +x = (tz, -tx)); a positive roll lifts that side
      const across = (normal.z * v.tx - normal.x * v.tz) / Math.max(normal.y, 0.2);
      v.gradeRoll = clamp(Math.atan(across), -0.07, 0.07);
      v.liftF = v.liftR = v.track * Math.sin(v.gradeRoll);
    }
    v.pitchVel += ((-0.008 * v.acc - v.pitch) * 68.0 - v.pitchVel * 10.8) * dt;
    v.pitch = clamp(v.pitch + v.pitchVel * dt, -0.22, 0.22);
    v.rollVel += ((0.01 * v.speed * v.yawRate - v.roll) * 68.0 - v.rollVel * 10.8) * dt;
    v.roll = clamp(v.roll + v.rollVel * dt, -0.26, 0.26);
  }

  // -- the bubble -----------------------------------------------------------------------------------------------
  function targetCount() {
    let length = 0;
    const r = Math.ceil(LIVE_RADIUS / TILE), cx = Math.floor(focusX / TILE), cz = Math.floor(focusZ / TILE);
    for (let i = cx - r; i <= cx + r; i++) for (let j = cz - r; j <= cz + r; j++) {
      const dx = (i + 0.5) * TILE - focusX, dz = (j + 0.5) * TILE - focusZ;
      if (dx * dx + dz * dz > LIVE_RADIUS * LIVE_RADIUS) continue;
      length += net.tileLength.get(tileKey(i, j)) || 0;
    }
    return Math.min(Math.round(vehicles.length * capScale * hourScale), Math.round((length / 1000) * DENSITY * hourScale));
  }
  function spawn(v, rMin, rMax, hidden) {
    const buckets = net.graph.buckets;
    for (let attempt = 0; attempt < 28; attempt++) {
      const ang = rand() * Math.PI * 2, rad = rMin + (rMax - rMin) * Math.sqrt(rand());
      const ids = buckets.get(tileKey(Math.floor((focusX + Math.cos(ang) * rad) / TILE), Math.floor((focusZ + Math.sin(ang) * rad) / TILE)));
      if (!ids) continue;
      const i = ids[Math.floor(rand() * ids.length)];
      let arc = 2 * i + (rand() < 0.5 ? 0 : 1);
      if (!net.live[arc]) arc ^= 1;
      if (!net.live[arc]) continue;
      // Favour the streets the rider can see along: those whose line passes near the rider (its own street, the
      // cross streets just ahead and behind), then commercial and arterial streets
      const lx = net.lx, ux = (lx[i * 4 + 2] - lx[i * 4]) / len[i], uz = (lx[i * 4 + 3] - lx[i * 4 + 1]) / len[i];
      const line = Math.abs((focusX - lx[i * 4]) * uz - (focusZ - lx[i * 4 + 1]) * ux);
      if (rand() * 14 > (1 + 9 * Math.exp(-line / 25)) * shopWeight[arc]) continue;
      const w = arcWay[arc];
      // the corridor (the rider's street and its approaches) is filled to its own count by feedCorridor, not here
      if (mark[w] && stats.corridor >= corridorTarget) continue;
      const x = chooseNext(v, w);
      if (x < 0) continue;
      const turn = turnOf(w, x), lane = turn > 0 ? 0 : turn < 0 ? wayLanes[w] - 1 : Math.floor(rand() * wayLanes[w]);
      const lo = Math.max(entrySetback(w) + v.half + 1, arcStation[arc]);
      const hi = Math.min(wayLen[w] - exitSetback(w) - v.half - 1, arcStation[arc] + len[i]);
      if (hi <= lo) continue;
      const s = lo + rand() * (hi - lo);
      wayPoint(w, lane, s, pt);
      const d = Math.hypot(pt.x - focusX, pt.z - focusZ);
      if (d < rMin || d > rMax) continue;
      // most cars where the camera looks: ahead or to the sides (out of view there: a cross street, or past the
      // edge of the view), few behind it
      if (attempt < 10 && ((pt.x - focusX) * fwdX + (pt.z - focusZ) * fwdZ) < -0.35 * d && rand() < 0.8) continue;
      if (hidden && seenAt(pt.x, pt.z, v.half + 4, pt.dx, pt.dz, v.half)) continue;
      if (player?.active && Math.hypot(pt.x - player.x, pt.z - player.z) < 25) continue;
      if (!laneClear(w, lane, s, v.half + 8) || walkerNear(pt.x, pt.z, v.half + 1.5)) continue;
      placeAt(v, w, lane, s, x);
      return true;
    }
    return false;
  }
  function walkerNear(x, z, r) {
    for (const p of walkers) if (p.active && Math.abs(p.x - x) < r && Math.abs(p.z - z) < r) return true;
    return false;
  }
  function placeAt(v, w, lane, s, x) {
    v.active = true; v.phase = 0; v.hasTrail = false; v.cs = 0; v.next2 = x;
    enterWay(v, w, lane, s, true);
    v.speed = Math.min(v.v0 * 0.5, Math.sqrt(Math.max(0, 2 * 2.5 * (v.sStop - s - v.half))));
    v.acc = 0; v.wait = 0; v.stuckTime = 0;
    v.pitch = v.pitchVel = v.roll = v.rollVel = 0;
    locate(v);
    v.prevX = v.x; v.prevZ = v.z; v.yaw = Math.atan2(v.tx, v.tz); v.yawRate = v.steer = 0;
    v.velocityX = v.tx * v.speed; v.velocityZ = v.tz * v.speed;
    stats.spawned++;
  }

  // -- where the rider looks ----------------------------------------------------------------------------------------
  // The same cars are spent where the camera sees them: the rider's own street ahead (both directions), the
  // approaches to its next junctions (a car waiting there or turning in is what the rider sees next) and the way
  // behind the rider in its direction (cars following). A car the camera cannot see (out of frame, or behind houses:
  // host.occluded) may be moved there; nothing appears or vanishes in view. Per street kind and hour:
  // CORRIDOR_BASE cars on those ways, times HOUR_SCALE (never under 3 on a commercial street). The camera also sees
  // cars on the streets it crosses (some 2 to 3 more at midday): the bases are set so the whole view ahead holds 6 to
  // 10 cars on a shopping street and 2 to 4 on a residential one at midday.
  const HOUR_SCALE = { midday: 1, golden: 0.85, twilight: 0.6, midnight: 0.35 };
  const CORRIDOR_AHEAD = 320, CORRIDOR_BASE = { commercial: 8, arterial: 5, residential: 2 };
  const RAY_BUDGET = 24; // line-of-sight rays per update; past it a car counts as seen
  let hourScale = 1, eyeY = NaN, rays = 0;
  const mark = new Uint8Array(net.W); // 1 the rider's street (either direction), 2 an approach, 3 behind the rider
  const marked = [], approaches = [], behind = [];
  let corridorAt = -Infinity, corridorTarget = 0, lastCorridorSpawn = -Infinity;
  function occludedPoint(x, y, z) {
    if (rays >= RAY_BUDGET) return false;
    rays++;
    return host.occluded(focusX, eyeY, focusZ, x, y, z);
  }
  // Could the camera see a car of half-length `half` at (x, z) heading (dx, dz)? In frame, and one of three rays (roof
  // middle, both ends) reaches it past the static world. Without a host test or out of rays: seen.
  function seenAt(x, z, r, dx, dz, half, y) {
    if (!visible(x, z, r)) return false;
    if (!host.occluded || !(eyeY === eyeY)) return true;
    const gy = y ?? host.terrainY(x, z);
    if (!occludedPoint(x, gy + 1.5, z)) return true;
    if (!occludedPoint(x + dx * half, gy + 1.2, z + dz * half)) return true;
    return !occludedPoint(x - dx * half, gy + 1.2, z - dz * half);
  }
  const seenCar = (v) => seenAt(v.x, v.z, v.half + 2, v.tx, v.tz, v.half, v.y);
  function markWay(w, m) { if (w < 0 || !liveWay[w] || mark[w]) return false; mark[w] = m; marked.push(w); return true; }
  const reverseOf = (w) => arcWay[lastArc(w) ^ 1];
  function refreshCorridor() {
    corridorAt = clock;
    for (const w of marked) mark[w] = 0;
    marked.length = approaches.length = behind.length = 0;
    corridorTarget = 0; stats.corridorKind = '';
    const px = player?.active ? player.x : focusX, pz = player?.active ? player.z : focusZ;
    if (!(fwdX || fwdZ)) return;
    // the rider's link: the nearest live link under the rider running along the view
    let arc = -1, best = Infinity, along = 0;
    const tx = Math.floor(px / TILE), tz = Math.floor(pz / TILE);
    for (let i = tx - 1; i <= tx + 1; i++) for (let j = tz - 1; j <= tz + 1; j++) {
      const ids = net.graph.buckets.get(tileKey(i, j));
      if (!ids) continue;
      for (const l of ids) {
        const lx = net.lx, ux = (lx[l * 4 + 2] - lx[l * 4]) / len[l], uz = (lx[l * 4 + 3] - lx[l * 4 + 1]) / len[l];
        const dot = ux * fwdX + uz * fwdZ;
        if (Math.abs(dot) < 0.6) continue;
        const rx = px - lx[l * 4], rz = pz - lx[l * 4 + 1], t = rx * ux + rz * uz;
        if (t < -2 || t > len[l] + 2) continue;
        const lat = Math.abs(rx * uz - rz * ux);
        if (lat > Math.max(net.curbR[l], net.curbL[l]) + 1.5 || lat >= best) continue;
        const a = 2 * l + (dot > 0 ? 0 : 1);
        if (!net.live[a] || arcWay[a] < 0) continue;
        best = lat; arc = a; along = dot > 0 ? t : len[l] - t;
      }
    }
    if (arc < 0) return;
    let w = arcWay[arc], d = wayLen[w] - arcStation[arc] - along;
    let shop = 0, cls = 9;
    const kindOf = (w) => { for (let k = wayStart[w]; k < wayStart[w + 1]; k++) { const l = wayArcs[k] >> 1; shop = Math.max(shop, net.shopLink[l]); if (net.cls[l]) cls = Math.min(cls, net.cls[l]); } };
    markWay(w, 1); markWay(reverseOf(w), 1); kindOf(w);
    for (let k = net.wayInStart[wayFrom[w]]; k < net.wayInStart[wayFrom[w] + 1]; k++) {
      const y = net.wayIn[k];
      if (liveWay[y] && net.wayTurnOk(y, w) && turnOf(y, w) === 0 && markWay(y, 3)) behind.push(y);
    }
    for (let guard = 0; d < CORRIDOR_AHEAD && guard < 12; guard++) {
      const n = wayTo[w];
      let x = -1;
      for (let k = wayOutStart[n]; k < wayOutStart[n + 1]; k++) {
        const o = wayOut[k];
        if (liveWay[o] && net.wayTurnOk(w, o) && turnOf(w, o) === 0) x = o;
      }
      if (x >= 0) { markWay(x, 1); markWay(reverseOf(x), 1); kindOf(x); }
      for (let k = net.wayInStart[n]; k < net.wayInStart[n + 1]; k++) if (markWay(net.wayIn[k], 2)) approaches.push(net.wayIn[k]);
      if (x < 0) break;
      d += wayLen[x]; w = x;
    }
    const kind = shop >= 0.3 ? 'commercial' : cls <= 3 ? 'arterial' : 'residential';
    stats.corridorKind = kind;
    corridorTarget = Math.round(CORRIDOR_BASE[kind] * hourScale);
    if (kind === 'commercial') corridorTarget = Math.max(3, corridorTarget);
  }
  // A place on an approach (nearest its junction first, then back along it) or behind the rider, out of sight
  function planCorridor(v, free) {
    for (let attempt = 0; attempt < 8; attempt++) {
      const fromBehind = !approaches.length || (behind.length && rand() < 0.25);
      const list = fromBehind ? behind : approaches;
      if (!list.length) return null;
      const w = list[Math.floor(rand() * list.length)];
      let x = -1;
      if (!fromBehind && rand() < 0.75) {
        // onto the rider's street, either way, where the turn is allowed
        let count = 0;
        for (let k = wayOutStart[wayTo[w]]; k < wayOutStart[wayTo[w] + 1]; k++) {
          const o = wayOut[k];
          if (mark[o] === 1 && net.wayTurnOk(w, o) && moveOk(w, o) && rand() * ++count < 1) x = o;
        }
      }
      if (x < 0) x = chooseNext(v, w);
      if (x < 0) continue;
      const turn = turnOf(w, x), lane = turn > 0 ? 0 : turn < 0 ? wayLanes[w] - 1 : Math.floor(rand() * wayLanes[w]);
      const lo = entrySetback(w) + v.half + 1, hi = wayLen[w] - exitSetback(w) - v.half - 1;
      for (let s = hi - rand() * 6; s >= lo; s -= 9) {
        wayPoint(w, lane, s, pt);
        if (Math.hypot(pt.x - focusX, pt.z - focusZ) > SPAWN_MAX + 60) continue;
        if (player?.active && Math.hypot(pt.x - player.x, pt.z - player.z) < 25) continue;
        if (!free && seenAt(pt.x, pt.z, v.half + 4, pt.dx, pt.dz, v.half)) continue;
        if (!laneClear(w, lane, s, v.half + 8) || walkerNear(pt.x, pt.z, v.half + 1.5)) continue;
        return { w, lane, s, x };
      }
    }
    return null;
  }
  // One car a step: a free one if the bubble is under its count, else one out of sight off the corridor (farthest)
  function feedCorridor(active, target, free) {
    let inCorridor = 0;
    for (const v of vehicles) if (v.active && v.way >= 0 && mark[v.way]) inCorridor++;
    stats.corridor = inCorridor; stats.corridorTarget = corridorTarget;
    // Too many (the general spawner filled these streets before the rider looked down them): one car the camera
    // cannot see and at least 40 m from the camera and the rider leaves (the spawner puts it back on a street off the corridor)
    if (inCorridor > 2 * corridorTarget + 2) {
      for (const v of vehicles) {
        if (!v.active || !(v.way >= 0 && mark[v.way]) || Math.hypot(v.x - focusX, v.z - focusZ) < 40 || seenCar(v)) continue;
        if (player?.active && Math.hypot(v.x - player.x, v.z - player.z) < 40) continue;
        retire(v); stats.corridorShed++;
        return -1;
      }
      return 0;
    }
    if (inCorridor >= corridorTarget) return 0;
    let slot = null;
    if (active < target) slot = vehicles.find((v) => !v.active) ?? null;
    if (!slot) {
      let tries = 0;
      const order = [];
      for (const v of vehicles) if (v.active && !(v.way >= 0 && mark[v.way])) order.push(v);
      order.sort((a, b) => Math.hypot(b.x - focusX, b.z - focusZ) - Math.hypot(a.x - focusX, a.z - focusZ));
      for (const v of order) {
        if (tries++ > 3 || Math.hypot(v.x - focusX, v.z - focusZ) < 60) break;
        if (!seenCar(v)) { slot = v; break; }
      }
      if (!slot) return 0;
    }
    const plan = planCorridor(slot, free);
    if (!plan) return 0;
    let delta = 0;
    if (slot.active) { retire(slot); stats.donors++; delta--; }
    placeAt(slot, plan.w, plan.lane, plan.s, plan.x);
    stats.corridorSpawns++;
    return delta + 1;
  }
  // QA and the paths bake: the swept path of a junction move as a car drives it (the end of its lane on w, the curve,
  // the start of laneX on x), one call per sample: cb(x, z, dx, dz)
  function qaMove(w, lane, x, laneX, step, cb) {
    const sEnd = Math.max(entrySetback(w), wayLen[w] - exitSetback(w)), sIn = entrySetback(x);
    for (let s = Math.max(entrySetback(w), sEnd - 9); s < sEnd; s += step) { wayPoint(w, lane, s, pt); cb(pt.x, pt.z, pt.dx, pt.dz); }
    const c = makeConnector();
    buildConnector(c, w, lane, sEnd, x, laneX, sIn);
    for (let s = 0; s <= c.len; s += step) { bezier(c, connParam(c, s), pt); cb(pt.x, pt.z, pt.dx, pt.dz); }
    for (let s = sIn; s < Math.min(wayLen[x] - exitSetback(x), sIn + 9); s += step) { wayPoint(x, laneX, s, pt); cb(pt.x, pt.z, pt.dx, pt.dz); }
  }
  // QA: every lane of a live way, start to end, one call per sample
  function qaLane(w, lane, step, cb) {
    const s0 = entrySetback(w), s1 = Math.max(s0, wayLen[w] - exitSetback(w));
    for (let s = s0; s <= s1; s += step) { wayPoint(w, lane, s, pt); cb(pt.x, pt.z, pt.dx, pt.dz); }
  }
  // Near a registered site (a park's promenade, a postcard park, a plaza: registered at run time, so the paths bake
  // could not see how they reshape the drawn field) a move is checked once against the browser's own field, the first
  // time a car considers it: its swept path (every lane pair, centre and +-1.07 m, every 1.5 m) and the lanes of the
  // way it leads to must stay on the carriageway and outside every site. Elsewhere (and in Node): allowed.
  const moveVerdict = new Map();
  function moveOk(w, x) {
    if (!host.siteNear || !host.carClear) return true;
    const n = wayTo[w];
    if (!host.siteNear(net.nodeX[n], net.nodeZ[n])) return true;
    const key = lastArc(w) * 2 ** 20 + firstArc(x);
    let ok = moveVerdict.get(key);
    if (ok === undefined) {
      ok = true;
      const test = (px, pz, dx, dz) => { if (ok && !host.carClear(px, pz, dx, dz)) ok = false; };
      for (const lane of movesLanes(w, x)) for (let lx = 0; lx < wayLanes[x] && ok; lx++) qaMove(w, lane, x, lx, 1.5, test);
      for (let lx = 0; lx < wayLanes[x] && ok; lx++) qaLane(x, lx, 2, test);
      moveVerdict.set(key, ok);
      if (!ok) stats.movesRefusedNearSites++;
    }
    return ok;
  }
  // The lanes a car may use on w for the move w -> x (the kerb lane turns right, the inner lane left, straight on any)
  const movesLanes = (w, x) => { const t = turnOf(w, x), n = wayLanes[w]; return t > 0 ? [0] : t < 0 ? [n - 1] : [...Array(n).keys()]; };
  function setHour(id) { hourScale = HOUR_SCALE[id] ?? 1; stats.hourScale = hourScale; corridorAt = -Infinity; }
  function laneClear(w, lane, s, margin) {
    for (let k = 0; k < vehicles.length; k++) {
      const u = vehicles[k];
      if (!u.active) continue;
      const p = posOn(u, w, lane);
      if (p === p && Math.abs(p - s) < margin) return false;
    }
    return true;
  }
  function retire(v) {
    v.active = false; v.way = -1; v.next = -1; v.next2 = -1; v.phase = 0; v.committed = false; v.hasTrail = false;
    stats.retired++;
  }

  // -- walkers --------------------------------------------------------------------------------------------------
  // Up to OUTER_WALKER_CAP people on the outer sidewalks, between the kerb and the outer walk edge, denser on
  // commercial blocks. Each follows a few straight legs: along a sidewalk, round a corner through the sidewalk's mitre,
  // or over a drawn crosswalk (cars give way to anyone on it or waiting at its kerb; a walker waits for any car
  // already committed to the junction or too close to stop). Drawn by downtown's crowd (traffic.js), with downtown's
  // reactions to the rider (host.dodge / host.step / host.react).
  const W_RADIUS = 180, W_SPAWN_MIN = 45, W_SPAWN_MAX = 170, W_FAR = 600, MAX_LEGS = 6;
  const { lx, nodeX, nodeZ, nodeA, nodeB, curbR, curbL, walkR, walkL, walkSides, shopLink, nodeLinkStart, nodeLinks } = net;
  const walkers = [];
  for (let i = 0; i < (host.walkers ?? OUTER_WALKER_CAP); i++) {
    const p = {
      outer: true, id: i, active: false, placed: false, rig: host.makeRig ? host.makeRig(i) : null,
      bodyScale: 1, bodyGirth: 1, dynamicBody: {}, speed: 1.2 + rand() * 0.35, v: 0, pause: 0, f: 0.3 + rand() * 0.4,
      x: 0, z: 0, bx: 0, bz: 0, ux: 0, uz: 1, dir: 1, heading: 0, velocityX: 0, velocityZ: 0,
      legs: new Float32Array(2 * (MAX_LEGS + 1)), kinds: new Uint8Array(MAX_LEGS), legCount: 0, leg: 0, t: 0, legLen: 0,
      link: -1, side: 1, toward: -1, crossNode: -1, crossLink: -1, waiting: false, wait: 0, blockCar: null,
      gx: 1e9, gz: 1e9, gy: 0, gdx: 0, gdz: 0, near: false,
      dodge: 0, bumpOX: 0, bumpOZ: 0, bumpVX: 0, bumpVZ: 0, bumpCooldown: 0, bumped: 0, reactionEpoch: 0,
    };
    if (p.rig) { p.bodyScale = p.rig.s ?? 1; p.bodyGirth = host.girthOf?.(i) ?? 1; }
    Object.assign(p.dynamicBody, { kind: 'person', source: p, onEucImpact: host.react });
    walkers.push(p);
  }
  const wstats = { active: 0, target: 0, spawned: 0, crossings: 0, groundQueries: 0, legsCut: 0, crossNo: { nearInRoad: 0, nearCorner: 0, farInRoad: 0, farCorner: 0, drawn: 0 }, corners: { tried: 0, crossOk: 0, cornerOk: 0, turnedRound: 0 } };
  const linkLen = (i) => len[i];
  const ux_ = (i) => (lx[i * 4 + 2] - lx[i * 4]) / len[i], uz_ = (i) => (lx[i * 4 + 3] - lx[i * 4 + 1]) / len[i];
  // Lateral offset (along the link's positive normal) of walker p's line on side s of link i
  const walkOff = (p, i, s) => {
    const k = i * 2 + (s > 0 ? 0 : 1), a = net.walkBandA[k], b = net.walkBandB[k];
    // on the drawn sidewalk where the field says it is (paths), else between the kerb and the walk's outer edge
    if (a === a) return s * (a + p.f * (b - a));
    return s > 0 ? curbR[i] + p.f * (walkR[i] - curbR[i]) : -(curbL[i] + p.f * (walkL[i] - curbL[i]));
  };
  // Point at station t of link i, lateral o
  function linkPoint(i, t, o, out) {
    const ux = ux_(i), uz = uz_(i);
    out.x = lx[i * 4] + ux * t - uz * o; out.z = lx[i * 4 + 1] + uz * t + ux * o;
    return out;
  }
  // Setback of a walk from a junction node: the walk stops at its corner, short of the crosswalk
  const cornerBack = (i, atB) => (net.degree[atB ? nodeB[i] : nodeA[i]] >= 3 ? Math.min(len[i] * 0.45, Math.max(2, net.mouth[i * 2 + (atB ? 1 : 0)] - 1.6)) : 0);
  const sideOk = (i, s) => (walkSides[i] & (s > 0 ? 1 : 2)) !== 0;
  const wp = { x: 0, z: 0 }, wq = { x: 0, z: 0 };
  function setLeg(p, k, x, z) { p.legs[2 * k] = x; p.legs[2 * k + 1] = z; }
  // Walk the rest of link i on side s toward its end at `atB`, from the current base point
  function legsAlong(p, i, s, atB) {
    p.link = i; p.side = s; p.toward = atB ? nodeB[i] : nodeA[i];
    const o = walkOff(p, i, s);
    let t = atB ? len[i] - cornerBack(i, true) : cornerBack(i, false);
    linkPoint(i, t, o, wp);
    // the walk ends where the junction's roadways begin (boulevards: the cross street can reach past the mouth)
    // and before the first point of the way there that lies in any roadway (converging boulevard roadways)
    const ex = wp.x, ez = wp.z, d = Math.hypot(ex - p.bx, ez - p.bz), steps = Math.ceil(d / 1.5);
    for (let k = 1; k <= steps && !inRoadAny(p.bx, p.bz); k++) { // (one standing in a roadway walks on out of it)
      const x = p.bx + (ex - p.bx) * k / steps, z = p.bz + (ez - p.bz) * k / steps;
      if (inRoadAny(x, z)) { const f = Math.max(0, (k - 1) / steps); wp.x = p.bx + (ex - p.bx) * f; wp.z = p.bz + (ez - p.bz) * f; break; }
    }
    // (and short of anything drawn or built in its way: a site, a static body, the end of the drawn sidewalk)
    const f = legClear(p.bx, p.bz, wp.x, wp.z, false);
    if (f < 1) { wp.x = p.bx + (wp.x - p.bx) * f; wp.z = p.bz + (wp.z - p.bz) * f; }
    // standing somewhere it may not (a tile drawn after it was placed): it leaves as soon as nobody sees it
    p.lost = f === 0 && !!host.walkProbe && !host.walkProbe(p.bx, p.bz, false);
    p.legCount = 1; p.leg = 0; p.t = 0;
    setLeg(p, 0, p.bx, p.bz); setLeg(p, 1, wp.x, wp.z); p.kinds[0] = 0;
    startLeg(p);
    if (p.legLen < 0.5) p.pause = Math.max(p.pause, 0.6); // nowhere to walk on here: a pause, then turn round
  }
  function startLeg(p) {
    p.gx = 1e9; // a new leg (a kerb, a corner, a crosswalk): the ground is queried afresh, not extrapolated across it
    const k = p.leg, x0 = p.legs[2 * k], z0 = p.legs[2 * k + 1], x1 = p.legs[2 * k + 2], z1 = p.legs[2 * k + 3];
    p.legLen = Math.hypot(x1 - x0, z1 - z0);
    if (p.legLen > 1e-3) { p.ux = (x1 - x0) / p.legLen; p.uz = (z1 - z0) / p.legLen; }
    p.t = 0;
  }
  // Arm geometry at node n: direction of link i away from n, and which link end is at n
  const atBof = (i, n) => nodeB[i] === n;
  const awayX = (i, n) => (atBof(i, n) ? -ux_(i) : ux_(i)), awayZ = (i, n) => (atBof(i, n) ? -uz_(i) : uz_(i));
  // The neighbouring arm of link i at node n on the side of world vector (wx, wz)
  function neighbour(n, i, wx, wz) {
    const dx = awayX(i, n), dz = awayZ(i, n), sense = Math.sign(dx * wz - dz * wx) || 1, a0 = Math.atan2(dz, dx);
    let best = -1, bestAngle = Infinity;
    for (let k = nodeLinkStart[n]; k < nodeLinkStart[n + 1]; k++) {
      const j = nodeLinks[k];
      if (j === i) continue;
      let d = (Math.atan2(awayZ(j, n), awayX(j, n)) - a0) * sense;
      d = ((d % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      if (d > 1e-3 && d < bestAngle) { bestAngle = d; best = j; }
    }
    return best;
  }
  // Side (+1 / -1 along j's positive normal) of link j facing world vector (vx, vz)
  const sideFacing = (j, vx, vz) => (-uz_(j) * vx + ux_(j) * vz >= 0 ? 1 : -1);
  // Intersection of the walk lines (point a + dir u) and (b + dir v); falls back to the midpoint
  function mitre(ax, az, aux, auz, bx, bz, bux, buz, out) {
    const det = aux * buz - auz * bux;
    if (Math.abs(det) > 0.2) {
      const t = ((bx - ax) * buz - (bz - az) * bux) / det;
      out.x = ax + aux * t; out.z = az + auz * t;
      if (Math.hypot(out.x - (ax + bx) / 2, out.z - (az + bz) / 2) < 12) return out;
    }
    out.x = (ax + bx) / 2; out.z = (az + bz) / 2;
    return out;
  }
  // At the corner where p's walk meets node n: round the corner, cross the street ahead, or turn back
  function planCorner(p) {
    const n = p.toward, i = p.link, s = p.side;
    const deg = net.degree[n];
    const wx = -uz_(i) * s, wz = ux_(i) * s; // p's side as a world vector
    if (deg === 2) {
      const j = neighbour(n, i, wx, wz);
      const sj = j >= 0 ? sideFacing(j, wx, wz) : 0;
      if (j >= 0 && sideOk(j, sj)) {
        // the next chord's walk line must continue this one (surveyed widths can jump between chords: Sunset Blvd)
        const atB = !atBof(j, n), oj = walkOff(p, j, sj);
        linkPoint(j, atB ? 0 : len[j], oj, wq);
        if (Math.hypot(wq.x - p.bx, wq.z - p.bz) < 2.5) {
          legsAlong(p, j, sj, atB);
          return;
        }
      }
      p.pause = 0.8;
      return legsAlong(p, i, s, !atBof(i, n)); // the walk ends here: turn round
    }
    const k = neighbour(n, i, wx, wz); // the street at this corner, beside p
    const r = rand();
    if (k >= 0) {
      const ks = sideFacing(k, awayX(i, n), awayZ(i, n)); // k's walk facing p's street
      const cornerOk = sideOk(k, ks);
      // crossing k (where a crosswalk is drawn at its mouth): to its far side, onto the arm beyond it
      const kEnd = atBof(k, n) ? 1 : 0, canCross = !net.crossNo[k * 2 + kEnd];
      const beyond = neighbour(n, k, -(awayX(i, n)), -(awayZ(i, n)));
      const bs = beyond >= 0 ? sideFacing(beyond, awayX(k, n), awayZ(k, n)) : 0;
      const crossOk = canCross && beyond >= 0 && beyond !== i && sideOk(beyond, bs) && sideOk(k, -ks);
      wstats.corners.tried++; if (crossOk) wstats.corners.crossOk++; if (cornerOk) wstats.corners.cornerOk++;
      const shopPull = shopLink[k] > 0.5 || (beyond >= 0 && shopLink[beyond] > 0.5);
      if (crossOk && (r < (shopPull ? 0.55 : 0.4) || !cornerOk) && planCrossing(p, n, k, ks, beyond, bs) !== false) return;
      if (cornerOk && r < 0.95 && planTurn(p, n, k, ks) !== false) return;
    }
    p.pause = 0.8;
    legsAlong(p, i, s, !atBof(i, n)); // turn round, back along the same walk
  }
  function planTurn(p, n, k, ks) {
    const ok = walkOff(p, k, ks), atB = !atBof(k, n), t = atB ? cornerBack(k, false) : len[k] - cornerBack(k, true);
    linkPoint(k, t, ok, wq);
    mitre(p.bx, p.bz, p.ux, p.uz, wq.x, wq.z, -awayX(k, n), -awayZ(k, n), wp);
    if (!cornerClear(p.bx, p.bz, wp.x, wp.z) || !cornerClear(wp.x, wp.z, wq.x, wq.z)) return false;
    if (legClear(p.bx, p.bz, wp.x, wp.z, false) < 1 || legClear(wp.x, wp.z, wq.x, wq.z, false) < 1) return false;
    // legs: corner mitre -> start of k's walk -> along k
    p.link = k; p.side = ks; p.toward = atB ? nodeB[k] : nodeA[k];
    const tEnd = atB ? len[k] - cornerBack(k, true) : cornerBack(k, false);
    setLeg(p, 0, p.bx, p.bz); setLeg(p, 1, wp.x, wp.z); setLeg(p, 2, wq.x, wq.z);
    const wx = wq.x, wz = wq.z;
    linkPoint(k, tEnd, ok, wp);
    const f = legClear(wx, wz, wp.x, wp.z, false);
    setLeg(p, 3, wx + (wp.x - wx) * f, wz + (wp.z - wz) * f);
    p.kinds[0] = p.kinds[1] = p.kinds[2] = 0; p.legCount = 3; p.leg = 0; startLeg(p);
  }
  function planCrossing(p, n, k, ks, m, ms) {
    // the crosswalk over k at its mouth: from p's corner (k's ks side) to the far kerb, then onto m's walk
    const kEnd = atBof(k, n) ? 1 : 0, mouth = net.mouth[k * 2 + kEnd];
    const t = atBof(k, n) ? len[k] - mouth : mouth;
    const near = ks > 0 ? curbR[k] + 0.8 : -(curbL[k] + 0.8), far = ks > 0 ? -(curbL[k] + 0.8) : curbR[k] + 0.8;
    // all but the crosswalk itself must keep out of the roadways
    linkPoint(k, t, near, wq);
    if (inRoadAny(wq.x, wq.z)) { wstats.crossNo.nearInRoad++; return false; }
    if (!cornerClear(p.bx, p.bz, wq.x, wq.z)) { wstats.crossNo.nearCorner++; return false; }
    const nx = wq.x, nz = wq.z;
    linkPoint(k, t, far, wq);
    const om = walkOff(p, m, ms), atB = !atBof(m, n);
    const t0 = atB ? cornerBack(m, false) : len[m] - cornerBack(m, true), t1 = atB ? len[m] - cornerBack(m, true) : cornerBack(m, false);
    linkPoint(m, t0, om, wp);
    if (inRoadAny(wq.x, wq.z)) { wstats.crossNo.farInRoad++; return false; }
    if (!cornerClear(wq.x, wq.z, wp.x, wp.z)) { wstats.crossNo.farCorner++; return false; }
    if (legClear(p.bx, p.bz, nx, nz, false) < 1 || legClear(nx, nz, wq.x, wq.z, true) < 1 || legClear(wq.x, wq.z, wp.x, wp.z, false) < 1) {
      wstats.crossNo.drawn++; return false;
    }
    setLeg(p, 0, p.bx, p.bz); setLeg(p, 1, nx, nz); setLeg(p, 2, wq.x, wq.z);
    setLeg(p, 3, wp.x, wp.z);
    const sx = wp.x, sz = wp.z;
    linkPoint(m, t1, om, wp);
    const f = legClear(sx, sz, wp.x, wp.z, false);
    setLeg(p, 4, sx + (wp.x - sx) * f, sz + (wp.z - sz) * f);
    p.kinds[0] = 0; p.kinds[1] = 1; p.kinds[2] = 0; p.kinds[3] = 0; p.legCount = 4; p.leg = 0;
    p.crossNode = n; p.crossLink = k;
    p.link = m; p.side = ms; p.toward = atB ? nodeB[m] : nodeA[m];
    startLeg(p);
    wstats.crossings++;
  }
  // May p step onto its crosswalk now? Not while a car committed to the junction comes over it, or one on the
  // crossed street is too close to stop
  function mayCross(p) {
    const n = p.crossNode, k = p.crossLink;
    const ax = p.legs[2], az = p.legs[3], bx = p.legs[4], bz = p.legs[5], dx = bx - ax, dz = bz - az, dd = dx * dx + dz * dz || 1;
    for (let q = 0; q < vehicles.length; q++) {
      const v = vehicles[q];
      if (!v.active) continue;
      // anyone standing or rolling over the crosswalk (a queue from the next junction can reach back over it)
      const t = clamp(((v.x - ax) * dx + (v.z - az) * dz) / dd, 0, 1);
      if (Math.hypot(v.x - ax - dx * t, v.z - az - dz * t) < v.half + 1.2) return false;
      if (wayTo[v.way] !== n) continue;
      const linkIn = lastArc(v.way) >> 1, linkOut = v.next >= 0 ? firstArc(v.next) >> 1 : -1;
      if (linkIn !== k && linkOut !== k) continue; // a car on other arms does not pass over this crosswalk
      if (v.phase === 1 || v.committed) return false; // inside or committed to the junction through this arm
      if (linkIn === k && v.speed > 1 && !canStopBefore(v, v.sStop - v.s - v.half)) return false;
      // a car stopped at this crosswalk that has waited longer goes first (from 0.3 s: walkers arriving after a car
      // has stopped wait their turn; one who was already waiting crosses first)
      if (v.phase === 0 && v.wait > 0.3 && v.wait > p.wait && dToLine(v) < 3) return false;
    }
    return true;
  }
  // Distance (bumper to body) to the nearest walker in v's path ahead, along v's heading
  function walkerGap(v) {
    const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
    let gap = Infinity;
    for (let q = 0; q < walkers.length; q++) {
      const p = walkers[q];
      // only people on a crosswalk can be in a car's way: every other leg keeps out of the roadways
      if (!p.active || p.crossNode < 0 || p.leg !== 1) continue;
      // one standing for this very car's body (across its line): the car goes on, then the walker
      if (p.blockCar === v) continue;
      const dx = p.x - v.x, dz = p.z - v.z;
      if (dx > 32 || dx < -32 || dz > 32 || dz < -32) continue;
      const ahead = dx * fx + dz * fz, side = dz * fx - dx * fz;
      if (ahead <= 0 || Math.abs(side) > v.halfWidth + 0.7) continue;
      gap = Math.min(gap, ahead - v.half - 0.35);
    }
    return gap;
  }
  // Cars: is anyone on (or waiting at) a crosswalk of n over link a or b?
  function walkerCrossing(n, a, b, carWait = 0, arcIn = -1, arcOut = -1, laneIn = 0, laneOut = 0) {
    for (let q = 0; q < walkers.length; q++) {
      const p = walkers[q];
      if (!p.active || p.crossNode !== n || (p.crossLink !== a && p.crossLink !== b) || p.leg !== 1) continue;
      // at its kerb, having waited longer than the car
      if (p.waiting) { if (p.wait >= carWait) return true; continue; }
      // on the crosswalk: within 2.2 m of the lane the car uses on that arm, or walking toward it within 5 m (one who
      // reaches the car's path after it has committed stops short of its body: walk)
      const arc = p.crossLink === a ? arcIn : arcOut;
      if (arc < 0) return true;
      const dx = net.dirX(arc), dz = net.dirZ(arc), rx = -dz, rz = dx; // the arc's right
      const lat = (p.x - net.startX(arc)) * rx + (p.z - net.startZ(arc)) * rz;
      const off = laneOff[arc * 3 + Math.min(p.crossLink === a ? laneIn : laneOut, net.laneCount[arc] - 1)];
      const gap = Math.abs(lat - off), toward = (p.ux * rx + p.uz * rz) * Math.sign(off - lat) > 0.3;
      if (gap < 2.2 || (toward && gap < 5)) return true;
    }
    return false;
  }
  // Ground under a walker: the rider's query when near the camera, else a plane kept from the last query (0.45 m)
  // (refreshed every update while crossing and for 2 m after, where it steps off and onto kerbs, and once after any street tile is
  // published or dropped; asked with the walker's own height)
  function walkerGround(p, x, z) {
    const epoch = host.streetEpoch ? host.streetEpoch() : 0;
    // (a crossing's last place: for 2 m after it ends the walker re-asks every update, stepping back onto the kerb)
    if (p.crossNode >= 0) { p.kerbX = x; p.kerbZ = z; }
    const atKerb = p.crossNode >= 0 || Math.abs(x - p.kerbX) < 2 && Math.abs(z - p.kerbZ) < 2;
    if (p.near || atKerb || p.gEpoch !== epoch || Math.abs(x - p.gx) > 0.45 || Math.abs(z - p.gz) > 0.45) {
      const ref = Number.isFinite(p.gy) && Math.abs(x - p.gx) < 6 && Math.abs(z - p.gz) < 6 ? p.gy + 0.5 : undefined;
      p.gEpoch = epoch;
      const g = host.groundPlane ? host.groundPlane(x, z, ref, p.link) : null;
      wstats.groundQueries++;
      if (!g) return host.groundY(x, z, p.link);
      p.gx = x; p.gz = z; p.gy = g.y; p.gdx = g.dx; p.gdz = g.dz;
      if (p.near) return g.y;
    }
    return p.gy + p.gdx * (x - p.gx) + p.gdz * (z - p.gz);
  }
  function walkTarget() {
    let w = 0;
    const r = Math.ceil(W_RADIUS / TILE), cx = Math.floor(focusX / TILE), cz = Math.floor(focusZ / TILE);
    for (let i = cx - r; i <= cx + r; i++) for (let j = cz - r; j <= cz + r; j++) {
      const dx = (i + 0.5) * TILE - focusX, dz = (j + 0.5) * TILE - focusZ;
      if (dx * dx + dz * dz <= W_RADIUS * W_RADIUS) w += net.tileWalk.get(tileKey(i, j)) || 0;
    }
    // (one walker per 140 m of weighted sidewalk: the drawn-sidewalk walk sides are about half the surveyed ones)
    return Math.min(walkers.length, Math.round(w / 140));
  }
  function spawnWalker(p, rMin, rMax, hidden) {
    const buckets = net.graph.buckets;
    for (let attempt = 0; attempt < 24; attempt++) {
      const ang = rand() * Math.PI * 2, rad = rMin + (rMax - rMin) * Math.sqrt(rand());
      const ids = buckets.get(tileKey(Math.floor((focusX + Math.cos(ang) * rad) / TILE), Math.floor((focusZ + Math.sin(ang) * rad) / TILE)));
      if (!ids) continue;
      const i = ids[Math.floor(rand() * ids.length)];
      if (!walkSides[i] || len[i] < 8) continue;
      if (rand() * 13 > 1 + 12 * shopLink[i]) continue; // most on commercial blocks, a few on residential ones
      const s = sideOk(i, 1) && (!sideOk(i, -1) || rand() < 0.5) ? 1 : -1;
      const lo = cornerBack(i, false) + 1, hi = len[i] - cornerBack(i, true) - 1;
      if (hi <= lo) continue;
      const t = lo + rand() * (hi - lo);
      linkPoint(i, t, walkOff(p, i, s), wp);
      const d = Math.hypot(wp.x - focusX, wp.z - focusZ);
      if (d < rMin || d > rMax || (hidden && visible(wp.x, wp.z, 2))) continue;
      if (player?.active && Math.hypot(wp.x - player.x, wp.z - player.z) < 6) continue;
      if (inRoadAny(wp.x, wp.z)) continue;
      // standing on the drawn sidewalk, outside every site and every static body (the browser's tests)
      if (host.walkProbe && !host.walkProbe(wp.x, wp.z, false)) continue;
      if (host.walkBody && host.walkBody(wp.x - 0.2, wp.z, wp.x + 0.2, wp.z) < 1) continue;
      p.active = p.placed = true; p.bx = p.x = wp.x; p.bz = p.z = wp.z; p.gx = 1e9;
      p.crossNode = p.crossLink = -1; p.waiting = false; p.pause = 0; p.v = p.speed; p.wait = 0;
      host.reset?.(p);
      if (p.rig) p.rig.placed = false;
      legsAlong(p, i, s, rand() < 0.5);
      p.heading = Math.atan2(p.ux, p.uz);
      wstats.spawned++;
      return true;
    }
    return false;
  }
  function walk(p, dt) {
    if (p.pause > 0) p.pause = Math.max(0, p.pause - dt);
    p.waiting = p.crossNode >= 0 && p.leg === 1 && p.t < 0.05 && !mayCross(p);
    // slower uphill: the plane's grade along the way
    const climb = p.gdx * p.ux + p.gdz * p.uz;
    const pace = p.speed * (1 - Math.min(0.5, Math.max(0, climb * 1.6)));
    // a car body just ahead: wait (on the crosswalk too: cars brake for a walker in their path, but one already across
    // the walker's line, committed to the junction, is passed behind)
    const blocked = carAhead(p);
    // held up by a car for a few seconds on its walk: turn round
    if (blocked && p.wait > 3 && p.crossNode < 0 && p.leg === p.legCount - 1) {
      p.bx = p.x; p.bz = p.z; p.pause = 0.6;
      legsAlong(p, p.link, p.side, p.toward === nodeA[p.link]);
    }
    const vMax = p.pause > 0 || p.waiting || blocked ? 0 : pace;
    p.v += clamp(vMax - p.v, -3.2 * dt, 1.3 * dt);
    let step = p.v * dt, plans = 0;
    p.wait = p.v < 0.1 ? p.wait + dt : 0;
    while (step > 0 && p.active) {
      if (plans > 3) { step = 0; break; } // (a corner that offers no way on: stand this frame, try again next)
      if (p.t + step < p.legLen) { p.t += step; step = 0; break; }
      step -= p.legLen - p.t;
      p.leg++;
      if (p.leg >= p.legCount) {
        // at the end of the walk: plan what follows from the corner
        p.bx = p.legs[2 * p.legCount]; p.bz = p.legs[2 * p.legCount + 1];
        p.crossNode = p.crossLink = -1;
        planCorner(p);
        plans++;
        if (p.crossNode >= 0) { step = 0; }
      } else {
        if (p.crossNode >= 0 && p.leg >= 2) { p.crossNode = p.crossLink = -1; }
        startLeg(p);
        if (p.crossNode >= 0 && p.leg === 1) step = 0; // stop at the kerb; the next frame decides
      }
    }
    const k = p.leg;
    p.bx = p.legs[2 * k] + p.ux * p.t; p.bz = p.legs[2 * k + 1] + p.uz * p.t;
  }
  // Is a car body within the next 1.5 m of p's way? (where a turning car sweeps a corner of the walk)
  function carAhead(p) {
    const ax = p.x + p.ux * 1.5, az = p.z + p.uz * 1.5;
    for (let q = 0; q < vehicles.length; q++) {
      const v = vehicles[q];
      if (!v.active) continue;
      const dx = ax - v.x, dz = az - v.z;
      if (dx > 6 || dx < -6 || dz > 6 || dz < -6) continue;
      const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
      if (Math.abs(dx * fx + dz * fz) < v.half + 0.4 && Math.abs(dz * fx - dx * fz) < v.halfWidth + 0.4) { p.blockCar = v; return true; }
    }
    p.blockCar = null;
    return false;
  }
  const groundFn = (p, x, z) => walkerGround(p, x, z);
  const inRoadAny = (x, z) => net.inRoad(x, z, -1, 0.1);
  // a corner leg sampled every metre stays out of every roadway
  // The browser's check of a walker's leg against what is drawn and built (host.walkProbe: the published street field,
  // sidewalk only, or the carriageway too on a crossing, never a site; host.walkBody: static bodies at torso height).
  // Returns the share of the leg that is clear from its start (1: all of it). Without host tests (Node): 1.
  function legClear(ax, az, bx, bz, crossing) {
    let clear = 1;
    if (host.walkProbe) {
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
      for (let k = 0; k <= n; k++) if (!host.walkProbe(ax + (bx - ax) * k / n, az + (bz - az) * k / n, crossing)) { clear = Math.max(0, (k - 1) / n); break; }
    }
    if (host.walkBody && clear > 0) clear = Math.min(clear, host.walkBody(ax, az, ax + (bx - ax) * clear, az + (bz - az) * clear) * clear);
    if (clear < 1) wstats.legsCut++;
    return clear;
  }
  function cornerClear(ax, az, bx, bz) {
    const d = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(d));
    for (let k = 0; k <= n; k++) if (inRoadAny(ax + (bx - ax) * k / n, az + (bz - az) * k / n)) return false;
    return true;
  }
  // a dodge or shove stays on the walk it is on: never into the carriageway or past the walk's outer edge
  const clearFn = (ax, az, bx, bz) => clearOf(clearP, bx, bz);
  let clearP = null;
  function clearOf(p, x, z) {
    if (!p || p.crossNode >= 0 || p.link < 0) return false;
    const i = p.link, dx = x - lx[i * 4], dz = z - lx[i * 4 + 1], lat = -uz_(i) * dx + ux_(i) * dz;
    const bk = i * 2 + (p.side > 0 ? 0 : 1), ba = net.walkBandA[bk], bb = net.walkBandB[bk];
    const lo = ba === ba ? (p.side > 0 ? ba : -bb) : p.side > 0 ? curbR[i] + 0.35 : -(walkL[i] - 0.3);
    const hi = ba === ba ? (p.side > 0 ? bb : -ba) : p.side > 0 ? walkR[i] - 0.3 : -(curbL[i] + 0.35);
    return lat >= lo && lat <= hi;
  }
  function updateWalkers(dt, jump) {
    const target = enabled ? walkTarget() : 0;
    wstats.target = target;
    let active = 0;
    for (let q = 0; q < walkers.length; q++) if (walkers[q].active) active++;
    let budget = jump ? Infinity : 4;
    for (let q = 0; q < walkers.length; q++) {
      const p = walkers[q];
      if (p.active) {
        const d = Math.hypot(p.x - focusX, p.z - focusZ);
        const gone = d > W_FAR || (jump && d > W_RADIUS) || !enabled;
        if (gone || (budget > 0 && (p.lost || d > W_RADIUS + 15 || (active > target && d > W_SPAWN_MIN)) && !visible(p.x, p.z, 2))) {
          p.active = p.placed = false; p.crossNode = p.crossLink = -1; active--;
          if (!gone) budget--;
        }
      }
      if (!p.active && active < target && budget > 0 && spawnWalker(p, jump ? 0 : W_SPAWN_MIN, W_SPAWN_MAX, !jump)) {
        active++;
        if (!jump) budget--;
      }
      if (!p.active) continue;
      const px = p.x, pz = p.z;
      p.near = Math.hypot(p.x - focusX, p.z - focusZ) < 40;
      if (dt > 0) {
        walk(p, dt);
        p.x = p.bx; p.z = p.bz;
        clearP = p;
        host.dodge?.(p, dt, player, groundFn, clearFn);
        host.step?.(p, dt, groundFn, clearFn);
        clearP = null;
      } else { p.x = p.bx; p.z = p.bz; }
      p.heading = Math.atan2(p.ux, p.uz);
      p.velocityX = dt > 0 ? (p.x - px) / dt : p.ux * p.v;
      p.velocityZ = dt > 0 ? (p.z - pz) / dt : p.uz * p.v;
    }
    wstats.active = active;
  }
  function addWalkerBodies(index) {
    for (let q = 0; q < walkers.length; q++) {
      const p = walkers[q];
      if (!p.active) continue;
      const b = p.dynamicBody;
      b.x = p.x; b.z = p.z; b.headingY = p.heading;
      b.halfWidthMetres = 0.3 * p.bodyScale * p.bodyGirth; b.halfLengthMetres = 0.28 * p.bodyScale;
      b.minY = walkerGround(p, p.x, p.z); b.maxY = b.minY + 1.75 * p.bodyScale;
      b.velocityX = p.velocityX || 0; b.velocityZ = p.velocityZ || 0;
      index.add(b);
    }
  }

  let lastFocusX = Infinity, lastFocusZ = Infinity;
  /** One step. `visibleFn(x, z, r)`: could the camera see this ground sphere; `playerBody`: traffic's player;
   * (viewX, viewZ): the camera's horizontal forward direction (0, 0 when there is no camera). */
  function update(dt, time, fx, fz, playerBody, visibleFn, viewX = 0, viewZ = 0, eye = NaN) {
    clock = time; focusX = fx; focusZ = fz; player = playerBody; visible = visibleFn; eyeY = eye; rays = 0;
    const vl = Math.hypot(viewX, viewZ);
    fwdX = vl > 1e-6 ? viewX / vl : 0; fwdZ = vl > 1e-6 ? viewZ / vl : 0;
    const jump = Math.hypot(fx - lastFocusX, fz - lastFocusZ) > 140;
    lastFocusX = fx; lastFocusZ = fz;
    const target = enabled ? targetCount() : 0;
    stats.target = target;
    let active = 0;
    for (let k = 0; k < vehicles.length; k++) if (vehicles[k].active) active++;
    let budget = jump ? Infinity : 3;
    rebuildBoxes();
    if (enabled) {
      if (jump || clock - corridorAt > 0.5) refreshCorridor();
      // after a jump the whole view is new: fill the corridor at once; else one car every 0.35 s at most
      if (jump) { for (let k = 0; k < corridorTarget; k++) { const d = feedCorridor(active, target, true); if (!d && stats.corridor >= corridorTarget) break; active += d; } }
      else if (clock - lastCorridorSpawn > 0.35) { const d = feedCorridor(active, target, false); if (d || stats.corridor < corridorTarget) lastCorridorSpawn = clock; active += d; }
    }
    for (let k = 0; k < vehicles.length; k++) {
      const v = vehicles[k];
      if (v.active) {
        const d = Math.hypot(v.x - fx, v.z - fz);
        const gone = d > FAR_RETIRE || (jump && d > LIVE_RADIUS) || !enabled;
        if (gone || (budget > 0 && d > LIVE_RADIUS + 20 && !seenCar(v))) {
          retire(v); active--;
          if (!gone) budget--;
        } else if (budget > 0 && d > (active > target ? SPAWN_MIN : BEHIND_RETIRE) && !(v.way >= 0 && mark[v.way] === 3)
          && (active > target || (v.x - fx) * fwdX + (v.z - fz) * fwdZ < -0.5 * d) && !seenCar(v)) {
          retire(v); active--; budget--; // surplus, or well behind the camera: wanted ahead
        }
      }
      if (!v.active && active < target && budget > 0 && spawn(v, jump ? 0 : SPAWN_MIN, SPAWN_MAX, !jump)) {
        active++;
        if (!jump) budget--;
      }
      if (!v.active) continue;
      // A car standing on the rider can only come from a placement (a teleport or a get-up next to it; contact keeps them
      // apart otherwise): it goes at once, seen or not, rather than leave the rider inside it
      if (onPlayer(v)) { retire(v); active--; stats.retiredOnRider++; continue; }
      v.prevX = v.x; v.prevZ = v.z;
      relateToPlayer(v);
      if (dt > 0) drive(v, dt);
      locate(v);
      if (dt > 0) pose(v, dt);
      v.velocityX = dt > 0 ? (v.x - v.prevX) / dt : v.tx * v.speed;
      v.velocityZ = dt > 0 ? (v.z - v.prevZ) / dt : v.tz * v.speed;
      v.stuckTime = v.speed < 0.1 ? v.stuckTime + dt : 0;
    }
    stats.active = active;
    updateWalkers(dt, jump);
  }
  function addBodies(index) {
    for (let k = 0; k < vehicles.length; k++) { const v = vehicles[k]; if (v.active) index.add(host.writeBody(v.dynamicBody, v)); }
    addWalkerBodies(index);
  }
  // QA: which rule holds a car at its stop line (read only)
  function blockedBy(v) {
    if (!v.active || v.phase !== 0) return '';
    const n = wayTo[v.way], d = v.sStop - v.s - v.half, ctl = control(v.way);
    if (v.next < 0) return 'no way on';
    if (v.committed) return 'committed';
    if (ctl === 1 && !v.stopDone) return 'stopping';
    if (ctl === 1 && (allStop[n] || v.wait < STOP_TIMEOUT) && stopQueueAhead(n, v)) return 'stop order';
    if (ctl === 0 && arms[n] >= 3 && v.wait < STOP_TIMEOUT && givesWay(n, v)) return 'gives way';
    if (!allStop[n] && starvedElsewhere(n, v) && (v.speed < 0.5 || canStopBefore(v, d))) return 'gap for a long waiter';
    if (walkerCrossing(n, lastArc(v.way) >> 1, firstArc(v.next) >> 1, v.wait, lastArc(v.way), firstArc(v.next), v.lane, v.nextLane)) return 'walker crossing';
    if (!boxFree(n, v)) return 'box';
    if (!roomAhead(v)) return 'no room ahead';
    return 'free';
  }
  return {
    vehicles, walkers, walkerStats: wstats, walkerGround: groundFn, update, addBodies, stats, net, blockedBy, setHour,
    qaMove, qaLane, movesLanes, turnOf, control,
    corridorMark: (w) => mark[w],
    setEnabled(on) { enabled = !!on; },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// BROWSER HOST
// ---------------------------------------------------------------------------------------------------------------
// Outer-street colours: what parks and drives in the Sunset, Richmond and Mission (reference photos 01, 04, 05, 06):
// white, silver and greys first, black, then a few dark blues, reds and greens. The 'taxi' body is the city's white
// robotaxi, as downtown. Linear RGB, as THREE.Color(hex) gives downtown's palettes.
const hex = (h) => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255].map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
export const OUTER_PAINT = {
  sedan: [0xe9ecef, 0xcfd6de, 0x52575e, 0x1c2026, 0x8a8f96, 0x1d3b6c, 0x7a1f24, 0xb9bcc0, 0x2f4a3c].map(hex),
  suv: [0x16191e, 0xf0f3f7, 0x3a434d, 0xbec6cf, 0x5c2a22, 0x28382e].map(hex),
  van: [0xf2f3f4, 0xf2f3f4, 0xd8dcdf, 0x2b4a6e].map(hex),
  taxi: [0xf1f3f5].map(hex),
};

/** speedLimit(link) in m/s and commercial(link) in 0..1 from the baked facts (both absent if the file is missing). */
export function outerFacts(bin, links) {
  if (!bin || bin.header?.format !== 'sf-outer-traffic' || bin.header.links !== links) return {};
  const meters = new Uint8Array(bin.buf, bin.offset + bin.header.layout.meters, links);
  const mph = new Uint8Array(bin.buf, bin.offset + bin.header.layout.mph, links);
  return {
    speedLimit: (i) => (mph[i] ? mph[i] * 0.44704 : 0),
    // a block with a few meters is a shopping street (Irving, Clement, Valencia, 24th); one meter is not
    commercial: (i) => clamp((meters[i] - 1) / 4, 0, 1),
  };
}

/** The paths bake (tools/build-outer-paths.mjs) as prepareOuterNetworkSteps' `paths` option; {} when absent/stale. */
export function outerPaths(bin, links) {
  if (!bin || bin.header?.format !== 'sf-outer-paths' || bin.header.links !== links) return null;
  const h = bin.header, car = new Int16Array(bin.buf, bin.offset + h.layout.car, links * 4);
  const walk = new Int16Array(bin.buf, bin.offset + h.layout.walk, links * 4);
  const moves = new Int32Array(bin.buf, bin.offset + h.layout.moves, h.moves * 2), forbid = new Set();
  for (let k = 0; k < h.moves; k++) forbid.add(moves[2 * k] * 2 ** 20 + moves[2 * k + 1]);
  // (first arc of a way, lane index), highest lane first per way, so removing them in order keeps the indices right
  const drops = new Map(), dl = new Int32Array(bin.buf, bin.offset + h.layout.laneDrops, h.laneDrops * 2);
  for (let k = 0; k < h.laneDrops; k++) (drops.get(dl[2 * k]) ?? drops.set(dl[2 * k], []).get(dl[2 * k])).push(dl[2 * k + 1]);
  for (const list of drops.values()) list.sort((a, b) => b - a);
  // (first arc of a way, lane index before the drops, shift in cm)
  const shifts = new Map(), ls = h.laneShifts ? new Int32Array(bin.buf, bin.offset + h.layout.laneShifts, h.laneShifts * 3) : [];
  for (let k = 0; k < (h.laneShifts ?? 0); k++) (shifts.get(ls[3 * k]) ?? shifts.set(ls[3 * k], []).get(ls[3 * k])).push([ls[3 * k + 1], ls[3 * k + 2] / 100]);
  // (in arc, out arc, handle as a share of the chord in hundredths)
  const handles = new Map(), mh = h.moveHandles ? new Int32Array(bin.buf, bin.offset + h.layout.moveHandles, h.moveHandles * 3) : [];
  for (let k = 0; k < (h.moveHandles ?? 0); k++) handles.set(mh[3 * k] * 2 ** 20 + mh[3 * k + 1], mh[3 * k + 2] / 100);
  const NONE = -32768;
  return {
    carBand: (i) => { const o = i * 4; if (car[o] === NONE) return null; return car[o + 2] === NONE ? [car[o] / 100, car[o + 1] / 100] : [car[o] / 100, car[o + 1] / 100, car[o + 2] / 100, car[o + 3] / 100]; },
    walkBand: (i, side) => { const o = i * 4 + (side > 0 ? 0 : 2); return walk[o] === NONE ? null : [walk[o] / 100, walk[o + 1] / 100]; },
    forbidden: (a, b) => forbid.has(a * 2 ** 20 + b),
    laneDrops: (firstArc) => drops.get(firstArc) ?? null,
    laneShifts: (firstArc) => shifts.get(firstArc) ?? null,
    moveHandle: (a, b) => handles.get(a * 2 ** 20 + b),
    // per link: bit 0 / 1, a stop bar at end A / B that the street layer would not paint (its builder reads it)
    stopPaint: h.layout.stopPaint === undefined ? null : new Uint8Array(bin.buf, bin.offset + h.layout.stopPaint, links),
  };
}

/**
 * Attaches the bubble to downtown's traffic. The network is built after start-up, one slice (SLICE links or ways) per
 * timer turn from the title on (startPreparing) or per traffic update, so nothing of it lies on the path to the title;
 * cars appear once it is complete.
 * Returns a handle: { vehicles, stats, ready, sim, addBodies, update, setEnabled }.
 */
export function installOuterTraffic(city, trafficSystem, sampler) {
  const streets = city.DATA.fullRegion.streets;
  const Terrain = city.Terrain;
  // Per-link meters and posted speeds (tools/build-outer-traffic.mjs); without them the bubble still runs on classes
  let facts = null, paths = null, steps = null;
  city.fetchBin('data/region/outer-traffic.bin').then((bin) => { facts = bin; }, () => { facts = false; });
  // swept-path facts from the drawn street field: without them no outer traffic runs (lanes could leave the road)
  // (main.js loaded it before the street layer, for the stop bars)
  const early = city.DATA.fullRegion.outerPathsBin;
  if (early) paths = early;
  else city.fetchBin('data/region/outer-paths.bin').then((bin) => { paths = bin; }, () => { paths = false; });
  // the kerbs of a link a deck lifts (the narrowest deck's middle section where two decks share a link)
  const deckKerbs = new Map();
  for (const d of streets.decks ?? []) for (const [k, w] of Object.entries(d.widths ?? {})) {
    const i = +k, m = w?.m, was = deckKerbs.get(i);
    if (m) deckKerbs.set(i, was ? [Math.min(was[0], m[0]), Math.min(was[1], m[1])] : [m[0], m[1]]);
  }
  const start = () => prepareOuterNetworkSteps(streets.graph, {
    deckCurbs: deckKerbs.size ? i => deckKerbs.get(i) ?? null : null,
    downtown: DOWNTOWN, registry: streets.registry, carFree: streets.carFreeCNNs ?? null,
    deckDropped: deckDroppedLinks(streets.graph, streets.decks),
    deckFillLane: streets.decks?.length ? deckFillLanes(streets.graph, streets.decks, streets.baseHeight) : null,
    parkingOn: typeof streets.parkingOn === 'function' ? streets.parkingOn : null,
    groundAt: (x, z) => Terrain.heightAt(x, z),
    due: () => performance.now() - sliceStart > 3,
    ...outerFacts(facts, streets.graph.count),
    paths: outerPaths(paths, streets.graph.count),
  });
  const probe = { height: 0, surface: 'pavement' }, surfaceProbe = { height: 0, surface: 'pavement' };
  // street tiles published or dropped since start (walkers re-ask for their floor once after a change)
  let streetEpoch = 0;
  streets.tileListeners?.add(() => { streetEpoch++; });
  // Links a street deck lifts (js/sf-street-decks.js, with the junction legs drawn with it): a lane or walk on one of
  // them is seeded from the deck (the top level), anything else from bare ground + 3 m (a street under a deck).
  // The deck's own height function answers there even before its street tiles are published (the sampler then has
  // only bare ground), so a car placed far from the camera is not seeded in the cut under it.
  const liftedBy = new Map();
  for (const d of streets.decks ?? []) for (const e of d.edges) { if (!liftedBy.has(e)) liftedBy.set(e, []); liftedBy.get(e).push(d); }
  const inRing = (r, x, z) => { let hit = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [a, b] = r[i], [c, d] = r[j];
    if ((b > z) !== (d > z) && x < a + (c - a) * (z - b) / (d - b)) hit = !hit; } return hit; };
  // Inside a deck outline the link chooses the level, never the height (a car asking by its own height climbs onto a
  // deck end ramp that passes within DECK_REACH above its street, then turns off it with one axle on each level):
  // - a link the deck lifts, or a turn or the adjoining metres (ADJOIN) touching one: the deck's level; its own
  //   heightAt stands in while the tile is unpublished;
  // - any other link: the level beneath, unless that level is within 0.6 m of the deck (the deck's ends at grade,
  //   approach fills with nothing beneath), where the drawn deck top is the street.
  const decksHere = (streets.decks ?? []).map(d => ({ d, edges: new Set(d.edges) }));
  const deckAt = (x, z) => { for (const e of decksHere) { const b = e.d.ring.box;
    if (x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3] && inRing(e.d.ring.points, x, z)) return e; } return null; };
  const deckY = (x, z, link, link2 = -1) => { const e = deckAt(x, z);
    return e && (e.edges.has(link) || e.edges.has(link2)) ? e.d.heightAt(x, z) : NaN; };
  const seedRef = (x, z, link) => { const y = deckY(x, z, link); return Number.isFinite(y) ? y + 0.5 : Terrain.heightAt(x, z) + 3; };
  const deckNormal = (d, x, z, n) => { const e = 0.5, sx = d.heightAt(x + e, z) - d.heightAt(x - e, z), sz = d.heightAt(x, z + e) - d.heightAt(x, z - e);
    const l = Math.hypot(sx, 2 * e, sz);
    if (Number.isFinite(l) && l > 0) { n.x = -sx / l; n.y = 2 * e / l; n.z = -sz / l; } else { n.x = 0; n.y = 1; n.z = 0; } };
  const finish = (g, x, z, n) => {
    if (!Number.isFinite(g.height) || g.water) { if (n) Terrain.normalAt(x, z, n); return Terrain.heightAt(x, z); }
    if (n) { n.x = g.normal.x; n.y = g.normal.y; n.z = g.normal.z; }
    return g.height;
  };
  const surfaceAt = (x, z, ref, n, link = -1, link2 = -1) => {
    const e = deckAt(x, z);
    if (!e) return finish(sampler.cityGround(x, z, surfaceProbe, ref), x, z, n);
    const dy = e.d.heightAt(x, z);
    if (!Number.isFinite(dy)) return finish(sampler.cityGround(x, z, surfaceProbe, ref), x, z, n);
    if (!(e.edges.has(link) || e.edges.has(link2))) {
      const low = sampler.cityGround(x, z, surfaceProbe, dy - DECK_REACH - 0.5);
      if (Number.isFinite(low.height) && !low.water && low.height < dy - 0.6) return finish(low, x, z, n);
    }
    const g = sampler.cityGround(x, z, surfaceProbe, dy + 0.5);
    if (!Number.isFinite(g.height) || g.water || g.height < dy - 0.5) { if (n) deckNormal(e.d, x, z, n); return dy; }
    return finish(g, x, z, n);
  };
  const host = {
    // a lane's ground for its profile or a turn's curve: as a car's wheel (surfaceAt), asked at bare ground + 3 m
    // where no deck outline is
    groundY: (x, z, link = -1, link2 = -1) => deckAt(x, z) ? surfaceAt(x, z, NaN, null, link, link2)
      : sampler.cityGround(x, z, probe, Terrain.heightAt(x, z) + 3).height,
    // a car's wheel contact on the finished street (the sampler's ground with the street layer), asked with the car's
    // own height outside deck outlines; bare terrain only where the sampler has no ground (NaN, water). link, link2:
    // the links that choose the level inside an outline (above)
    surfaceAt,
    streetEpoch: () => streetEpoch,
    normalAt: (x, z, out) => Terrain.normalAt(x, z, out),
    signalPhase: city.signalGroupPhase,
    writeBody: trafficSystem.writeOuterBody,
    paint: OUTER_PAINT,
    // walkers: downtown's rigs and reactions; the ground as a plane from the same query
    makeRig: (i) => trafficSystem.makeOuterRig(i),
    girthOf: (i) => trafficSystem.outerRigGirth(i),
    reset: (p) => city.resetSfPedestrianReaction(p),
    dodge: city.dodgeSfPedestrian, step: city.stepSfPedestrianReaction, react: city.reactSfPedestrian,
    // a walker's floor, asked with its own height (or bare ground + 3 m for a walker just placed)
    groundPlane: (x, z, ref, link = -1) => {
      const g = sampler.cityGround(x, z, probe, Number.isFinite(ref) ? ref : seedRef(x, z, link));
      plane.y = g.height; plane.dx = g.plane?.dx ?? 0; plane.dz = g.plane?.dz ?? 0;
      return plane;
    },
  };
  const plane = { y: 0, dx: 0, dz: 0 };
  // line of sight for the bubble's placement: does the static world (houses, terrain, parked cars) stop a ray from the
  // camera before it reaches (x, y, z)?
  const rayFrom = { x: 0, y: 0, z: 0 }, rayDir = { x: 0, y: 0, z: 0 };
  host.occluded = (ex, ey, ez, x, y, z) => {
    rayFrom.x = ex; rayFrom.y = ey; rayFrom.z = ez; rayDir.x = x - ex; rayDir.y = y - ey; rayDir.z = z - ez;
    const length = Math.hypot(rayDir.x, rayDir.y, rayDir.z);
    if (!(length > 1)) return false;
    const hit = sampler.raycast(rayFrom, rayDir, length);
    return hit !== null && hit < length - 1;
  };
  host.terrainY = (x, z) => Terrain.heightAt(x, z);
  // walkers' legs: the published street field (sidewalk; the carriageway too on a crossing; never a site), the site
  // registry, and static bodies at torso height (the rider's own index; 0.25 m either side), in pieces of at most 3 m
  const probeOut = new Float64Array(5), torso = { x: 0, z: 0, headingY: 0, halfWidthMetres: 0.25, halfLengthMetres: 0, minY: 0, maxY: 0 };
  host.walkProbe = (x, z, crossing) => {
    const y = Terrain.heightAt(x, z);
    if (streets.registry?.hasSites && streets.registry.owns(x, z, y)) return false;
    const t = fieldTile(Math.floor(x / 64), Math.floor(z / 64)); // (built on demand where none is published yet)
    if (!t) return true; // no street here at all: the network's own checks stand
    t.sample(x, z, probeOut, y);
    if (probeOut[0] >= 32) return false; // owned by a site
    return probeOut[0] < 0 ? crossing : probeOut[1] <= 0;
  };
  // moves near registered sites (moveOk): the drawn field there, built on demand where no tile is published yet
  const fieldTile = (tx, tz) => {
    const t = typeof streets.tile === 'function' ? streets.tile(tx, tz) : null;
    if (t || typeof streets.prepare !== 'function') return t ?? null;
    const g = streets.prepare(tx, tz);
    let r; do { r = g.next(); } while (!r.done);
    return r.value;
  };
  const nearBox = [0, 0, 0, 0];
  host.siteNear = (x, z) => {
    if (!streets.registry?.hasSites) return false;
    nearBox[0] = x - 30; nearBox[1] = z - 30; nearBox[2] = x + 30; nearBox[3] = z + 30;
    return streets.registry.near(nearBox);
  };
  const clearAt = (x, z) => {
    const y = Terrain.heightAt(x, z);
    if (streets.registry.owns(x, z, y)) return false;
    const t = fieldTile(Math.floor(x / 64), Math.floor(z / 64));
    if (!t) return false;
    t.sample(x, z, probeOut, y);
    return probeOut[0] < 0 && probeOut[0] < 32;
  };
  host.carClear = (x, z, dx, dz) => clearAt(x, z) && clearAt(x + dz * 1.07, z - dx * 1.07) && clearAt(x - dz * 1.07, z + dx * 1.07);
  host.walkBody = (ax, az, bx, bz) => {
    const d = Math.hypot(bx - ax, bz - az);
    if (!(d > 0.05) || typeof sampler.isStaticVolumeClear !== 'function') return 1;
    const n = Math.ceil(d / 3);
    for (let k = 0; k < n; k++) {
      const x = ax + (bx - ax) * (k + 0.5) / n, z = az + (bz - az) * (k + 0.5) / n;
      const gy = sampler.cityGround(x, z, probe, Terrain.heightAt(x, z) + 3).height;
      torso.x = x; torso.z = z; torso.headingY = Math.atan2(bx - ax, bz - az); torso.halfLengthMetres = d / n / 2;
      torso.minY = gy + 0.9; torso.maxY = gy + 1.6;
      if (!sampler.isStaticVolumeClear(torso)) return k / n;
    }
    return 1;
  };
  let hour = 'midday';
  let sim = null, enabled = true, slices = 0, longestSliceMs = 0, pumping = false, longestSlice = '', lastPart = '', simMs = 0, sliceStart = 0;
  function slice() {
    if (sim || facts === null || paths === null) return;
    if (paths === false || !outerPaths(paths, streets.graph.count)) { pumping = false; return; } // no swept-path facts: no bubble
    steps ??= start();
    sliceStart = performance.now();
    const r = steps.next(), ms = performance.now() - sliceStart;
    slices++;
    // (QA: which part of the build a slice ended on; the value names the next part when it yields)
    if (ms > longestSliceMs) { longestSliceMs = ms; longestSlice = r.done ? 'finish' : `before ${r.value}`; }
    if (!r.done) { lastPart = r.value; return; }
    const t1 = performance.now();
    sim = createOuterTraffic(r.value, host);
    simMs = performance.now() - t1;
    sim.setEnabled(enabled);
    sim.setHour(hour);
    handle.vehicles = sim.vehicles;
    handle.walkers = sim.walkers;
    handle.walkerGround = sim.walkerGround;
    handle.ready = true;
  }
  // one slice per timer turn: other tasks and frames run between slices
  const pump = () => { slice(); if (!sim) setTimeout(pump, 0); };
  const handle = {
    startPreparing() { if (!pumping) { pumping = true; setTimeout(pump, 0); } },
    vehicles: [], walkers: [], walkerGround: null, ready: false,
    get stats() { const b = { slices, longestSliceMs, longestSlice, simMs }; return sim ? { ...sim.stats, ...b } : { ready: false, ...b }; },
    get sim() { return sim; },
    update(...args) {
      if (!sim) { slice(); return; }
      sim.update(...args);
    },
    addBodies(index) { sim?.addBodies(index); },
    setEnabled(on) { enabled = !!on; sim?.setEnabled(enabled); },
    /** The hour preset (midday, golden, twilight, midnight): fewer cars at night */
    setHour(id) { hour = id; sim?.setHour(id); },
  };
  trafficSystem.attachOuter(handle);
  return handle;
}
