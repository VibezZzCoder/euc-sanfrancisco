// MIT © 2026 VibezZzCoder. Street decks over the gaps the bare-earth survey has emptied.
// The outer streets are draped on the USGS bare-earth model, which removes bridge decks: where a surveyed
// street really crosses a freeway, a railway cut, a creek or another street on a structure, the street used
// to dive into the gap and climb out at 30–80%. Each deck here restores the street's profile between its two
// ends at grade and builds a plain structure under it. Evidence per deck: provenance/street-decks.md.
//
// Full: the outer street layer draws and supports the deck itself (sf-region-streets.js registerDeck: the
// deck's links on their own ground inside the deck outline; whatever runs beneath stays a street at its level).
// This module adds parapets, fascia, soffit, abutments and bents, drawn and solid alike. Light (no outer street
// layer): the same structure plus a plain deck top, drawn and registered as support.
// A 'fill' deck (a survey fault: the centreline crosses a gully the built street fills) is the closed form:
// side and retaining walls down to the ground, no open span, nothing to get under.
//
// Contract with whatever rides the streets (rider sampler, outer traffic, pursuit), Full tier; names are stable:
//   streets.apply(x, z, out, lookup = tile, referenceY)   (js/sf-region-streets.js; streets = data.streets)
//     writes the drawn street surface at (x, z) into out (height, plane, surface) where a street is drawn.
//     With a height (referenceY: the body's own contact height): under a deck outline, the deck if referenceY is
//     no more than DECK_REACH (2 m) below the deck's ground there, otherwise the level beneath (the streets that
//     pass under, at their own height). Without one (undefined or Infinity): the topmost level, the deck.
//     Inside an approach fill (deckFills): always the deck. Outside every outline: the same answer as without
//     decks (tests/sf-street-decks.test.mjs compares every 3 m around four decks).
//   streets.applyDeck(x, z, out, referenceY) -> boolean: the deck level only (the sampler asks it over water).
//   streets.decks: [{ id, edges, ring, fills, heightAt(x, z, ground) }]; edges = the lifted link ids (streets.bin
//     graph indices) and the deck's arms (junction legs drawn with it at the street's own height near its ends).
//   SfTerrainSampler.sampleGround(x, z, out, referenceY) passes referenceY through; registered tops (Light's deck
//     top, Full's median tops) are chosen only within its support reach of referenceY.
// A body following a lifted link keeps its height continuous: each deck leaves the street at the street's own
// height at both ends (joins measured on drawn triangles), so querying with its own height every step moves it
// onto the deck with the approach. Lifted links, their deck heights and the streets beneath with clearances:
// the package hand-over (outer-traffic.md); evidence per deck: provenance/street-decks.md.
import { STREET_DECKS } from './sf-street-decks-table.js';
export { STREET_DECKS };

const DEAD = 3, MARGIN = 2.5, END_ZONE = 12, END_FIX = 15, RAIL_DROP = .6, PARAPET = 1.07, PARAPET_T = 0.3, WALK_LIFT = 0.15, CLEAR = 2.6, BLEND = 10, SMOOTH = 20, TAPER = 12, STEP = 4;
// A deck end this close to a junction node moves onto the node; the junction's arms are then drawn with the deck.
export const NODE_SNAP = 25;
// Light deck top colours (linear RGB of the regional street layer's asphalt and pale walk).
const ASPHALT = [.042, .046, .05], WALK = [.33, .32, .29];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smooth = f => f * f * (3 - 2 * f);

export function findDeckLink(graph, cnn, [ax, az, bx, bz]) {
  for (let i = 0; i < graph.count; i++) {
    const e = graph.edge(i);
    if (e.cnn === cnn && Math.hypot(e.ax - ax, e.az - az) < .01 && Math.hypot(e.bx - bx, e.bz - bz) < .01) return i;
  }
  return -1;
}
// A chain's links in order. Full: the street graph's edges, checked against the table. Light: geometry from the
// table with the bridge's own section throughout.
export function deckLinks({ id, cnn, links, section }, graph = null) {
  const cnns = Array.isArray(cnn) ? cnn : links.map(() => cnn);
  return links.map((nodes, k) => {
    if (graph) {
      const i = findDeckLink(graph, cnns[k], nodes);
      if (i < 0) throw Error(`Street deck ${id}: link ${cnns[k]} is not in the street graph as tabled`);
      return { id: i, e: graph.edge(i) };
    }
    const [ax, az, bx, bz] = nodes, length = Math.hypot(bx - ax, bz - az), s = section ?? { curb: [4, 4], walk: [2, 2] };
    return { id: -1, e: { ax, az, bx, bz, length, ux: (bx - ax) / length, uz: (bz - az) / length, curbLeft: s.curb[0],
      curbRight: s.curb[1], left: s.curb[0] + s.walk[0], right: s.curb[1] + s.walk[1], pinch: null } };
  });
}

// The kerb and walk lines the street layer draws for a link at station t ([curbLeft, curbRight, left, right],
// distances from the centreline), including a building pinch (sf-region-streets.js distances()).
export function streetWidths(e, t) {
  if (!e.pinch) return [e.curbLeft, e.curbRight, e.left, e.right];
  const last = e.pinch.length / 2 - 1, u = clamp(t / e.length, 0, 1) * last, i = Math.min(last - 1, Math.floor(u)), f = u - i;
  const limit = k => (e.pinch[2 * i + k] * (1 - f) + e.pinch[2 * i + 2 + k] * f) / 100;
  const left = limit(0), right = limit(1);
  const walkL = -left + (e.left - e.curbLeft) * (1 - clamp((left + e.curbLeft) / .65, 0, 1));
  const walkR = right + (e.right - e.curbRight) * (1 - clamp((e.curbRight - right) / .65, 0, 1));
  return [-left, right, walkL, walkR];
}

// A chain of links as one station frame: stations run from the first link's A node along the chain.
export function chainFrame(links) {
  const segs = [];
  let off = 0;
  for (const { e } of links) { segs.push({ e, off }); off += e.length; }
  const seg = t => { let k = 0; while (k < segs.length - 1 && t > segs[k].off + segs[k].e.length) k++; return segs[k]; };
  const at = t => { const { e, off } = seg(t); return [e.ax + e.ux * (t - off), e.az + e.uz * (t - off)]; };
  // Lateral s > 0 is the link's right (the street layer's side > 0); mitred at the chain's inner nodes.
  function point(t, s) {
    const [x, z] = at(t), k = segs.findIndex(q => Math.abs(q.off - t) < 1e-6);
    let { e } = seg(t), nx = -e.uz, nz = e.ux;
    if (k > 0) {
      const p = segs[k - 1].e; e = segs[k].e;
      const bx = -p.uz - e.uz, bz = p.ux + e.ux, l = Math.hypot(bx, bz), c = (bx * -e.uz + bz * e.ux) / l;
      nx = bx / l / c; nz = bz / l / c;
    }
    return [x + nx * s, z + nz * s];
  }
  // Inverse of point(): each link owns the region between the bisector lines at its two inner nodes (the
  // mitres point() uses), so a point beside a wide deck on a kinked chain gets the station it was drawn at,
  // not the station of whichever link happens to be nearest (a short junction connector at an angle).
  const cuts = segs.slice(1).map(({ e }, i) => { const p = segs[i].e, tx = p.ux + e.ux, tz = p.uz + e.uz, l = Math.hypot(tx, tz) || 1;
    return [e.ax, e.az, tx / l, tz / l]; });
  function locate(x, z) {
    let k = 0;
    while (k < cuts.length && (x - cuts[k][0]) * cuts[k][2] + (z - cuts[k][1]) * cuts[k][3] >= 0) k++;
    const { e, off } = segs[k], t = clamp((x - e.ax) * e.ux + (z - e.az) * e.uz, 0, e.length);
    return [off + t, (z - e.az) * e.ux - (x - e.ax) * e.uz];
  }
  const local = t => { const q = segs.findLast(q => q.off <= t + 1e-9) ?? segs[0]; return [q.e, t - q.off, q]; };
  return { segs, length: off, at, point, locate, station: (x, z) => locate(x, z)[0], local, nodes: segs.slice(1).map(q => q.off) };
}

// Width lines of a deck at station t (sf-region-streets.js deckWidthAt; stations of the width's own frame).
export function deckWidthsAt(w, t) {
  const [t0, t1, t2, t3] = w.t;
  let from, to, f;
  if (t < t1) { from = w.a; to = w.m; f = t1 > t0 ? clamp((t - t0) / (t1 - t0), 0, 1) : 1; }
  else if (t > t2) { from = w.m; to = w.b; f = t3 > t2 ? clamp((t - t2) / (t3 - t2), 0, 1) : 0; }
  else return w.m;
  f = smooth(f);
  return [0, 1, 2, 3].map(k => from[k] + (to[k] - from[k]) * f);
}

// Taper of one chain between frame stations u0 < u1 (the deck's ends seen on that chain).
function chainWidths(frame, section, u0, u1) {
  const a = streetWidths(...frame.local(u0).slice(0, 2)), b = streetWidths(...frame.local(u1).slice(0, 2));
  const m = section ? [section.curb[0], section.curb[1], section.curb[0] + section.walk[0], section.curb[1] + section.walk[1]]
    : a.map((v, k) => Math.min(v, b[k]));
  const taper = Math.min(TAPER, (u1 - u0) / 3);
  return { t: [u0, u0 + taper, u1 - taper, u1], a, m, b };
}

// The deck's plan for one tier. base(x, z): the ground the tier's streets (Full) or terrain (Light) lie on.
// pair: the parallel second carriageway's links (same profile, one surface with the median), or null.
export function deckPlan(spec, links, base, pair = null) {
  const frame = chainFrame(links), { at, point } = frame;
  const [b0, b1] = Array.isArray(spec.blend) ? spec.blend : [spec.blend ?? BLEND, spec.blend ?? BLEND];
  const centre = t => base(...at(t));
  const P = spec.profile.map(([t, h]) => [t, h === 'ground' ? centre(t) : h]);
  const s0 = P[0][0], s1 = P.at(-1)[0];
  // Control polyline inside the deck, the street's own ground outside it, box-filtered over SMOOTH metres:
  // a box filter of a polyline is a parabolic vertical curve at each corner.
  const lo = s0 - SMOOTH, n = Math.round((s1 - s0 + 2 * SMOOTH) / .5) + 1, raw = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const t = lo + k * .5;
    if (t <= s0 || t >= s1) { raw[k] = centre(t); continue; }
    let j = 1; while (P[j][0] < t) j++;
    const [ta, ha] = P[j - 1], [tb, hb] = P[j];
    raw[k] = ha + (hb - ha) * (t - ta) / (tb - ta);
  }
  const prefix = new Float64Array(n + 1);
  for (let k = 0; k < n; k++) prefix[k + 1] = prefix[k] + raw[k];
  const half = SMOOTH / 2 / .5, D = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const a = Math.max(0, k - half), b = Math.min(n - 1, k + half);
    D[k] = (prefix[b + 1] - prefix[a]) / (b - a + 1);
  }
  const filtered = t => {
    const u = clamp((t - lo) / .5, 0, n - 1), k = Math.min(n - 2, Math.floor(u));
    return D[k] + (D[k + 1] - D[k]) * (u - k);
  };
  // The filter lifts the ends off the ground when a crest is near; take that back at each end, fading over
  // END_FIX metres, so the deck leaves the street at the street's own height.
  const R = Math.min(END_FIX, (s1 - s0) / 2), f0 = centre(s0) - filtered(s0), f1 = centre(s1) - filtered(s1);
  const profileAt = t => filtered(t) + f0 * (1 - smooth(clamp((t - s0) / R, 0, 1))) + f1 * (1 - smooth(clamp((s1 - t) / R, 0, 1)));
  // The last DEAD metres at each end are exactly the street's ground, so the deck's 2 m ground cells that
  // straddle the end line carry no lift (a flush join on triangle interiors, not only at the line).
  const weight = t => smooth(clamp(Math.min((t - s0 - DEAD) / b0, (s1 - DEAD - t) / b1), 0, 1));
  // Height of the deck's ground: the street's own ground at the two ends, the deck profile (level across, the
  // median included) between them, never below the street's ground.
  function heightAt(x, z, ground = base) {
    const [st, side] = frame.locate(x, z), t = clamp(st, s0, s1), b = ground(x, z);
    // Beyond the deck's own footprint the ground fades back to the street's over a cell's margin (MARGIN m):
    // arms and streets crossing near a deck end ramp onto it instead of meeting a step.
    const e = sideAt(t), out = Math.max(e[2] - PARAPET_T - side, side - e[3] - PARAPET_T, 0);
    if (out >= MARGIN) return b;
    const w = weight(t);
    if (w <= 0) return b;
    let v;
    // Where the deck is its profile it stays level across, never below the street's ground on its centreline (a
    // hump in the street before the abutment); a bank beside it is held by the retaining wall, not followed.
    if (w >= 1) v = Math.max(profileAt(t), ground(...at(t)));
    else {
      // The blend runs from the ground at the inner edge of the join zone (same lateral), not from the local
      // ground: where the survey falls away beyond a deck end the deck does not follow it down. Its floor fades
      // the same way, from the local ground at the join to the centreline ground of the full deck.
      const g = ground(...point(t < (s0 + s1) / 2 ? s0 + DEAD : s1 - DEAD, side));
      // (weight to the fourth: the local ground near the ends, where streets cross; the centreline only as the
      // blend completes)
      const w4 = w * w * w * w;
      v = Math.max((1 - w) * g + w * profileAt(t), (1 - w4) * b + w4 * ground(...at(t)));
    }
    // Over the full deck the margin keeps the deck's level (the parapet stands there; the 2 m cells at the edge
    // must not sag toward the ground far below); in the blends, near the ends, it fades to the street.
    if (out <= 0 || w >= 1) return v;
    const f = smooth(out / MARGIN);
    return v + (b - v) * f;
  }

  const widths = chainWidths(frame, spec.section, s0, s1);
  // The street layer reads each link's widths in that link's own stations.
  const edgeWidths = {};
  for (const [k, q] of frame.segs.entries()) if (links[k].id >= 0) edgeWidths[links[k].id] = { ...widths, t: widths.t.map(t => t - q.off) };
  let second = null;
  if (pair) {
    // The second carriageway in its own frame; its stations seen from the first.
    const f2 = chainFrame(pair), u0 = f2.station(...at(s0)), u1 = f2.station(...at(s1)), rev = u1 < u0;
    const w2 = chainWidths(f2, spec.pair.section, Math.min(u0, u1), Math.max(u0, u1));
    for (const [k, q] of f2.segs.entries()) if (pair[k].id >= 0) edgeWidths[pair[k].id] = { ...w2, t: w2.t.map(t => t - q.off) };
    // Lateral extents of the second carriageway in the first one's frame at station t: its whole band projected
    // (kerbs and outer walks sampled every 0.5 m along it) and binned by the first chain's station, so a
    // carriageway that leaves a junction at an angle is covered where it actually runs, not tapered across it.
    const B = .5, nb = Math.max(2, Math.ceil((s1 - s0) / B) + 1), bins = Array.from({ length: nb }, () => [Infinity, -Infinity, Infinity, -Infinity]);
    const ua = Math.min(u0, u1), ub = Math.max(u0, u1);
    for (let u = ua; u <= ub + 1e-9; u += .25) {
      const w = deckWidthsAt(w2, u), pts = [[-w[0], 0], [w[1], 1], [-w[2], 2], [w[3], 3]];
      for (const [q, k] of pts) {
        const [x, z] = f2.point(u, q), [t, side] = frame.locate(x, z);
        if (t < s0 - 1 || t > s1 + 1) continue;
        const b = bins[Math.round((clamp(t, s0, s1) - s0) / B)];
        // kerb k=0/1 and walk k=2/3: keep the band's min (left) and max (right) per kind
        const kind = k < 2 ? 0 : 2;
        b[kind] = Math.min(b[kind], side); b[kind + 1] = Math.max(b[kind + 1], side);
      }
    }
    // Fill empty bins from the nearest filled one.
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < nb; i++) {
      const j = pass ? nb - 1 - i : i, prev = pass ? j + 1 : j - 1;
      if (bins[j][0] === Infinity && prev >= 0 && prev < nb && bins[prev][0] !== Infinity) bins[j] = [...bins[prev]];
    }
    // Close the band over 15 m each way (dilate, then erode): a kinked first chain projects some stretches of the
    // second band onto other stations, leaving valleys that are not real.
    const close = (vals, sign, r) => {
      const dil = vals.map((_, i) => { let m = -Infinity; for (let j = Math.max(0, i - r); j <= Math.min(nb - 1, i + r); j++) m = Math.max(m, sign * vals[j]); return m; });
      return dil.map((_, i) => { let m = Infinity; for (let j = Math.max(0, i - r); j <= Math.min(nb - 1, i + r); j++) m = Math.min(m, dil[j]); return sign * m; });
    };
    const r = Math.round(15 / B), ch = [0, 1, 2, 3].map(k => close(bins.map(b => b[k]), k % 2 ? 1 : -1, r));
    const band = bins.map((_, i) => [0, 1, 2, 3].map(k => ch[k][i]));
    second = t => band[Math.round((clamp(t, s0, s1) - s0) / B)];
    // The band as projected (not closed): where the median must reach the walk that is actually drawn.
    second.raw = t => bins[Math.round((clamp(t, s0, s1) - s0) / B)];
    second.frame = f2;
  }
  // [left kerb, right kerb, left outer walk, right outer walk] as signed laterals in the first chain's frame.
  function sideAt(t) {
    const w = deckWidthsAt(widths, t), one = [-w[0], w[1], -w[2], w[3]];
    if (!second) return one;
    const two = second(t);
    return [Math.min(one[0], two[0]), Math.max(one[1], two[1]), Math.min(one[2], two[2]), Math.max(one[3], two[3])];
  }
  // Kerb laterals of each carriageway at station t: [[left, right]] or two of them (the second one's band).
  const kerbs = t => { const w = deckWidthsAt(widths, t), one = [-w[0], w[1]]; return second ? [one, second(t).slice(0, 2)] : [one]; };
  // A divided road's median at station t: the gap between the two carriageways' outer walks ([lo, hi] laterals,
  // 5 cm into each walk), or null. The street bake draws nothing there.
  function median(t) {
    if (!second) return null;
    const w = deckWidthsAt(widths, t), two = second(t), raw = second.raw(t), right = two[2] + two[3] > 0;
    const lo = right ? w[3] : Math.max(two[3], raw[3]), hi = right ? Math.min(Math.max(two[2], raw[2]), two[3]) : -w[2];
    return hi - lo > .3 ? [lo - .05, hi + .05] : null;
  }
  const reach = t => { const s = sideAt(t), e = frame.local(t)[0], r = Math.max(e.left, e.right) + 4;
    return [Math.min(s[2] - 4, -r), Math.max(s[3] + 4, r, second ? second(t)[3] + 4 : 0)]; };
  const cuts = [s0, ...frame.nodes.filter(t => t > s0 && t < s1), s1];
  for (let t = s0 + (second ? 2 : 20); t < s1; t += second ? 2 : 20) cuts.push(t);
  cuts.sort((a, b) => a - b);
  // On the inside of a bend wide lateral lines fold back over each other: keep only points that the frame maps
  // back to their own station (the ends always stay), so the outline never crosses itself.
  const side = k => cuts.map(t => [t, point(t, reach(t)[k])]).filter(([t, p], i) => i === 0 || i === cuts.length - 1 || Math.abs(frame.locate(...p)[0] - t) < .5).map(([, p]) => p);
  const ring = [...side(0), ...side(1).reverse()];
  const edges = [...links, ...(pair ?? [])].map(l => l.id).filter(id => id >= 0);
  return { spec, links, pair, frame, s0, s1, at, heightAt, profileAt, weight, widths, edgeWidths, ring, sideAt, median, kerbs, point, edges, blends: [b0, b1] };
}

// Structure of one deck: stations, open span (abutment faces). ground(x, z): the lowest ground drawn there.
export function deckStructure(plan, ground) {
  const { s0, s1, spec } = plan, depth = spec.depth ?? 1.2;
  const surface = t => plan.heightAt(...plan.at(t));
  const lowest = t => { const s = plan.sideAt(t); return Math.min(...[s[2] - PARAPET_T, (s[2] + s[3]) / 2, s[3] + PARAPET_T].map(v => ground(...plan.point(t, v)))); };
  // Abutment faces: the first stations from each end where the soffit clears the ground beneath by CLEAR (the
  // lowest of edges and centre; with spec.abutment 'width', the highest across the whole width every 2 m, where a
  // street beside the deck stands on a high side and would show above it before the span).
  const highest = t => { const s = plan.sideAt(t), l = s[2] - PARAPET_T, r = s[3] + PARAPET_T, n = Math.max(2, Math.ceil((r - l) / 2));
    let h = -Infinity; for (let k = 0; k <= n; k++) h = Math.max(h, ground(...plan.point(t, l + (r - l) * k / n))); return h; };
  let a0 = null, a1 = null;
  if (spec.kind !== 'fill') {
    const under = spec.abutment === 'width' ? highest : lowest;
    for (let t = s0; t <= s1; t += .5) if (surface(t) - depth - under(t) >= CLEAR) { a0 = t; break; }
    for (let t = s1; t >= s0; t -= .5) if (surface(t) - depth - under(t) >= CLEAR) { a1 = t; break; }
    if (a0 !== null && a1 <= a0) a0 = a1 = null;
  }
  const stations = new Set([s0, s1]);
  for (let t = Math.ceil(s0 / STEP) * STEP; t < s1; t += STEP) stations.add(t);
  for (const t of [plan.widths.t[1], plan.widths.t[2], a0, a1, ...plan.frame.nodes]) if (t !== null && t > s0 && t < s1) stations.add(t);
  return { surface, depth, a0, a1, stations: [...stations].sort((a, b) => a - b), lowest, groundAt: ground };
}

// The deck's own footprint (walks and parapets) between stations ta and tb.
export function deckFootprint(plan, ta, tb) {
  const ts = [...new Set([ta, ...plan.frame.nodes.filter(t => t > ta && t < tb), tb])];
  for (let t = ta + STEP; t < tb; t += STEP) ts.push(t);
  ts.sort((a, b) => a - b);
  const left = [], right = [];
  // Same rule as the deck's ring: drop points folded back on the inside of a bend.
  const own = (t, p, i) => i === 0 || i === ts.length - 1 || Math.abs(plan.frame.locate(...p)[0] - t) < .5;
  ts.forEach((t, i) => { const s = plan.sideAt(t), l = plan.point(t, s[2] - PARAPET_T), r = plan.point(t, s[3] + PARAPET_T);
    if (own(t, l, i)) left.push(l); if (own(t, r, i)) right.push(r); });
  return [...left, ...right.reverse()];
}
// Approach fills: nothing can be beneath the deck there (the whole deck for a 'fill' deck).
export function deckFills(plan, structure) {
  const { s0, s1 } = plan, { a0, a1 } = structure;
  if (a0 === null || a1 === null) return [deckFootprint(plan, s0, s1)];
  return [deckFootprint(plan, s0, a0), deckFootprint(plan, a1, s1)];
}

// Mesh builder: positions + normals (+ colours), quads as two triangles.
function batch() {
  const pos = [], nor = [], col = [];
  return {
    pos, nor, col,
    quad(a, b, c, d, color = null) { // counter-clockwise seen from the front
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      for (const p of [a, b, c, a, c, d]) { pos.push(p[0], p[1], p[2]); nor.push(nx, ny, nz); if (color) col.push(...color); }
    },
  };
}

// Pieces of one deck in world space: concrete (structure), steel (bascule frame), top (Light deck), bodies
// ({ring:[[x,z]..], minY, maxY}, solid as drawn).
export function deckPieces(plan, structure, { light = false } = {}) {
  const { stations, surface, depth, a0, a1 } = structure;
  const concrete = batch(), steel = batch(), top = batch(), bodies = [];
  const P = (t, s, y) => { const [x, z] = plan.point(t, s); return [x, y, z]; };
  const inSpan = t => a0 !== null && t >= a0 - 1e-9 && t <= a1 + 1e-9;
  const groundAt = (t, s) => structure.groundAt(...plan.point(t, s));
  const Y = (t, s) => plan.heightAt(...plan.point(t, s)); // the deck's ground as the street layer drapes it
  const lift = light ? 0 : WALK_LIFT; // Full: the street layer's raised walk; Light: one flush deck top
  const wasRailed = [false, false];
  const halves = (ring4, minA, minB, maxA, maxB, t0, t1, e0, e1, o0, o1) => {
    const tm = (t0 + t1) / 2, em = (e0 + e1) / 2, om = (o0 + o1) / 2, mxm = (maxA + maxB) / 2, mnm = (minA + minB) / 2;
    bodies.push({ ring: [plan.point(t0, e0), plan.point(tm, em), plan.point(tm, om), plan.point(t0, o0)], minY: Math.min(minA, mnm), maxY: Math.max(maxA, mxm) });
    bodies.push({ ring: [plan.point(tm, em), plan.point(t1, e1), plan.point(t1, o1), plan.point(tm, om)], minY: Math.min(mnm, minB), maxY: Math.max(mxm, maxB) });
  };
  for (let k = 1; k < stations.length; k++) {
    const ta = stations[k - 1], tb = stations[k], tm = (ta + tb) / 2;
    const sa = plan.sideAt(ta), sb = plan.sideAt(tb), span = inSpan(tm);
    for (const side of [-1, 1]) {
      const ea = side < 0 ? sa[2] : sa[3], eb = side < 0 ? sb[2] : sb[3]; // walk outer edges (signed lateral)
      const oa = ea + side * PARAPET_T, ob = eb + side * PARAPET_T;
      const ya = Y(ta, ea) + lift, yb = Y(tb, eb) + lift;
      const ga = groundAt(ta, oa + side), gb = groundAt(tb, ob + side);
      // A parapet wherever the walk stands more than RAIL_DROP over the ground beside it (always over the span);
      // a retaining wall where the ground beside stands above the walk (a fill along a hillside).
      // No parapet inside the end blends (DEAD + blend metres from each end): the deck is near grade there and the
      // junction at its end stays open to the streets crossing it.
      const atEnd = Math.min(tm - plan.s0 - DEAD - plan.blends[0], plan.s1 - DEAD - plan.blends[1] - tm) < 0;
      const railed = span || (!atEnd && Math.max(ya - ga, yb - gb) > RAIL_DROP), key = side < 0 ? 0 : 1;
      const topA = railed ? ya + PARAPET : Math.max(ya, ga + .15), topB = railed ? yb + PARAPET : Math.max(yb, gb + .15);
      if (railed !== wasRailed[key]) {
        // End of a parapet run: a face across it where it starts or stops (as listed, a cap faces -t on the
        // right and +t on the left; a start faces -t, a stop +t).
        const cap = [P(ta, ea, ya), P(ta, oa, ya), P(ta, oa, ya + PARAPET), P(ta, ea, ya + PARAPET)];
        if ((side > 0) === railed) concrete.quad(...cap); else concrete.quad(cap[1], cap[0], cap[3], cap[2]);
        wasRailed[key] = railed;
      }
      const botA = span ? Y(ta, oa) - depth : Math.min(ga, groundAt(ta, oa)) - .3, botB = span ? Y(tb, ob) - depth : Math.min(gb, groundAt(tb, ob)) - .3;
      // Outer face: fascia and parapet back over the span, a side wall down to the ground in the fills.
      const face = [P(ta, oa, botA), P(tb, ob, botB), P(tb, ob, topB), P(ta, oa, topA)];
      if (side < 0) concrete.quad(face[1], face[0], face[3], face[2]); else concrete.quad(...face);
      // Inner face above the walk (a parapet's, or a retaining wall's) and the coping.
      if (topA > ya + .01 || topB > yb + .01) {
        const inner = [P(ta, ea, ya), P(tb, eb, yb), P(tb, eb, topB), P(ta, ea, topA)];
        if (side < 0) concrete.quad(...inner); else concrete.quad(inner[1], inner[0], inner[3], inner[2]);
      }
      const cop = [P(ta, ea, topA), P(tb, eb, topB), P(tb, ob, topB), P(ta, oa, topA)];
      if (side < 0) concrete.quad(...cop); else concrete.quad(cop[1], cop[0], cop[3], cop[2]);
      // Solid as drawn, in halves of the drawing segment (a flat-topped body stands at most half a segment's
      // rise above the sloping coping: 0.2 m on a 10% grade).
      // In the end blends the side is drawn only: the street surface ramps over the edge margin there, and a solid
      // face would stop a street crossing the junction at the deck's end.
      if (!atEnd || railed) halves(null, botA, botB, topA, topB, ta, tb, ea, eb, oa, ob);
    }
    if (span) {
      // Soffit, seen from below.
      const la = sa[2] - PARAPET_T, ra = sa[3] + PARAPET_T, lb = sb[2] - PARAPET_T, rb = sb[3] + PARAPET_T;
      concrete.quad(P(ta, la, Y(ta, la) - depth), P(tb, lb, Y(tb, lb) - depth), P(tb, rb, Y(tb, rb) - depth), P(ta, ra, Y(ta, ra) - depth));
    }
    const ma = plan.median(ta), mb = plan.median(tb);
    if (!light && ma && mb) {
      // Median top (Full): flush with the walks either side, drawn and ridden as the same triangles.
      top.quad(P(ta, ma[1], Y(ta, ma[1]) + lift), P(tb, mb[1], Y(tb, mb[1]) + lift), P(tb, mb[0], Y(tb, mb[0]) + lift), P(ta, ma[0], Y(ta, ma[0]) + lift), WALK);
    }
    if (light) {
      // Plain deck top on the phone world: carriageways and walks, drawn and registered alike.
      const strip = (s0a, s1a, s0b, s1b, color) => top.quad(P(ta, s1a, Y(ta, s1a)), P(tb, s1b, Y(tb, s1b)),
        P(tb, s0b, Y(tb, s0b)), P(ta, s0a, Y(ta, s0a)), color);
      strip(sa[0], sa[1], sb[0], sb[1], ASPHALT);
      strip(sa[2], sa[0], sb[2], sb[0], WALK);
      strip(sa[1], sa[3], sb[1], sb[3], WALK);
    }
  }
  for (const side of [-1, 1]) if (wasRailed[side < 0 ? 0 : 1]) {
    const t = stations.at(-1), s = plan.sideAt(t), e = side < 0 ? s[2] : s[3], o = e + side * PARAPET_T, y0 = Y(t, e) + lift;
    const cap = [P(t, e, y0), P(t, o, y0), P(t, o, y0 + PARAPET), P(t, e, y0 + PARAPET)];
    if (side < 0) concrete.quad(...cap); else concrete.quad(cap[1], cap[0], cap[3], cap[2]);
  }
  // Abutment faces close the space under the deck where it is too low to stand.
  for (const [t, dir] of [[a0, 1], [a1, -1]]) {
    if (t === null) continue;
    const s = plan.sideAt(t), y = surface(t) - depth, l = s[2] - PARAPET_T, r = s[3] + PARAPET_T;
    const g = Math.min(groundAt(t, l), groundAt(t, r), groundAt(t, (l + r) / 2)) - .3;
    const face = [P(t, l, g), P(t, r, g), P(t, r, y), P(t, l, y)];
    if (dir > 0) concrete.quad(face[1], face[0], face[3], face[2]); else concrete.quad(...face);
    // Solid up to just under the road over its whole length (on a steep end ramp the deck falls along it).
    bodies.push({ ring: [plan.point(t - dir * .6, l), plan.point(t, l), plan.point(t, r), plan.point(t - dir * .6, r)], minY: g,
      maxY: Math.min(surface(t), surface(t - dir * .6), ...[l, r].map(q => Y(t, q)), ...[l, r].map(q => Y(t - dir * .6, q))) - .05 });
  }
  // Bents: a cap beam under the soffit on columns down to the ground; columns only where told (piers).
  for (const bent of plan.spec.bents ?? []) {
    const [t, cols] = Array.isArray(bent) ? bent : [bent, null];
    if (!inSpan(t)) continue;
    const s = plan.sideAt(t), y = surface(t) - depth, l = s[2] - PARAPET_T + .25, r = s[3] - .25 + PARAPET_T;
    const capBottom = y - 1.0;
    box(concrete, plan, [[t - .6, l], [t + .6, l], [t + .6, r], [t - .6, r]], capBottom, y);
    const width = r - l, count = width > 30 ? 4 : width > 14 ? 3 : 2;
    const at = cols ?? Array.from({ length: count }, (_, c) => l + width * (c + .5) / count);
    for (const sc of at) {
      const g = groundAt(t, sc) - .3;
      if (capBottom - g < .5) continue;
      const ring = [[t - .45, sc - .45], [t + .45, sc - .45], [t + .45, sc + .45], [t - .45, sc + .45]];
      box(concrete, plan, ring, g, capBottom, false);
      bodies.push({ ring: ring.map(([tt, ss]) => plan.point(tt, ss)), minY: g, maxY: capBottom });
    }
  }
  if (plan.spec.bascule) bascule(steel, concrete, plan, structure, bodies);
  return { concrete, steel, top, bodies };
}

// The Third Street bridge over Islais Creek (Levon Hagop Nishkian Bridge, photos B09/B10): a double-leaf bascule
// whose trackway between the carriageways carries a row of light-grey steel portal frames (columns, a cross beam
// cantilevered over both tracks, two longitudinal beams holding the catenary), curved fairings over the leaf
// hinges at each end, and a round concrete control tower with a green copper roof at the north-east corner.
// A few hundred triangles; columns and the tower are solid.
const FRAME = [.80, .81, .82], ROOF = [.33, .50, .42], GLASS = [.12, .15, .17], FAIRING = [.86, .87, .87];
function bascule(steel, concrete, plan, structure, bodies) {
  const { heel, toe } = plan.spec.bascule, t0 = Math.min(heel, toe), t1 = Math.max(heel, toe);
  const mid = t => { const k = plan.kerbs(t); if (k.length < 2) return [0, 3]; const [a, b] = k[0][1] < k[1][0] ? [k[0][1], k[1][0]] : [k[1][1], k[0][0]]; return [(a + b) / 2, Math.abs(b - a)]; };
  const top = t => structure.surface(t) + WALK_LIFT;
  // Portal frames every ~10 m over the leaves.
  const n = Math.max(2, Math.round((t1 - t0 - 6) / 10));
  for (let k = 0; k <= n; k++) {
    const t = t0 + 3 + (t1 - t0 - 6) * k / n, [c, w] = mid(t), y = top(t), h = 6.2, off = Math.min(1.6, w / 2 - .5);
    for (const q of [c - off, c + off]) {
      const ring = [[t - .2, q - .2], [t + .2, q - .2], [t + .2, q + .2], [t - .2, q + .2]];
      box(steel, plan, ring, y, y + h, false, FRAME);
      bodies.push({ ring: ring.map(([tt, ss]) => plan.point(tt, ss)), minY: y - .2, maxY: y + h });
    }
    box(steel, plan, [[t - .25, c - 3.4], [t + .25, c - 3.4], [t + .25, c + 3.4], [t - .25, c + 3.4]], y + h, y + h + .45, true, FRAME);
  }
  // Longitudinal catenary beams over the whole row.
  const yb = Math.max(top(t0 + 3), top(t1 - 3)) + 6.65, [cb] = mid((t0 + t1) / 2);
  for (const q of [cb - 1.1, cb + 1.1]) box(steel, plan, [[t0 + 2.5, q - .15], [t1 - 2.5, q - .15], [t1 - 2.5, q + .15], [t0 + 2.5, q + .15]], yb, yb + .35, true, FRAME);
  // Hinge fairings: a quarter-round hood each side of the trackway at each end, rising toward the leaf's heel.
  for (const [t, dir] of [[t0, 1], [t1, -1]]) {
    const [c, w] = mid(t), y = top(t), R = 1.7, L = 3.2;
    // Two hoods on a wide trackway, one centred on a narrow one (never over the lanes).
    const two = w >= 4, hwid = two ? .7 : Math.max(.4, w / 2 - .1);
    for (const q of two ? [c - Math.min(2.4, w / 2 - .9), c + Math.min(2.4, w / 2 - .9)] : [c]) {
      // Quarter-ellipse about (t, y): the front edge on the deck L metres out, the top R high at the hinge.
      const prof = [0, 1, 2, 3].map(i => { const a = i / 3 * Math.PI / 2; return [t + dir * L * Math.cos(a), y + R * Math.sin(a)]; });
      const P = (tt, ss, yy) => { const [x, z] = plan.point(tt, ss); return [x, yy, z]; }, hw = hwid, fwd = dir > 0;
      for (let i = 1; i < prof.length; i++) {
        const [ta, ya] = prof[i - 1], [tb, yb2] = prof[i];
        const quad = [P(ta, q - hw, ya), P(ta, q + hw, ya), P(tb, q + hw, yb2), P(tb, q - hw, yb2)];
        if (fwd) steel.quad(...quad, FAIRING); else steel.quad(quad[1], quad[0], quad[3], quad[2], FAIRING);
      }
      const back = [P(t, q - hw, y), P(t, q + hw, y), P(t, q + hw, y + R), P(t, q - hw, y + R)];
      if (fwd) steel.quad(back[1], back[0], back[3], back[2], FAIRING); else steel.quad(...back, FAIRING);
      for (const sgn of [-1, 1]) for (let i = 1; i < prof.length; i++) {
        const o = P(t, q + sgn * hw, y), b1 = P(prof[i - 1][0], q + sgn * hw, prof[i - 1][1]), c1 = P(prof[i][0], q + sgn * hw, prof[i][1]);
        if ((sgn > 0) === fwd) steel.quad(o, c1, b1, b1, FAIRING); else steel.quad(o, b1, c1, c1, FAIRING);
      }
      bodies.push({ ring: [plan.point(t, q - hw), plan.point(t + dir * L, q - hw), plan.point(t + dir * L, q + hw), plan.point(t, q + hw)], minY: y - .2, maxY: y + R * .6 });
    }
  }
  // Control tower: north end (the smaller station), on the east side, on the land beside the abutment.
  const east = plan.point(t0, -1)[0] > plan.point(t0, 1)[0] ? -1 : 1, edge = plan.sideAt(t0), tt = t0 - 2;
  const lat = east < 0 ? edge[2] - PARAPET_T - 5.2 : edge[3] + PARAPET_T + 5.2, [cx, cz] = plan.point(tt, lat);
  const g = structure.groundAt(cx, cz) - .3, yr = structure.surface(t0) + 6.5, r = 4, seg = 10;
  const ring = Array.from({ length: seg }, (_, i) => [cx + r * Math.cos(i / seg * 2 * Math.PI), cz + r * Math.sin(i / seg * 2 * Math.PI)]);
  for (let i = 0; i < seg; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % seg];
    const wall = (y0, y1, col, R0 = 1) => { const A = [cx + (ax - cx) * R0, cz + (az - cz) * R0], B = [cx + (bx - cx) * R0, cz + (bz - cz) * R0];
      steel.quad([B[0], y0, B[1]], [A[0], y0, A[1]], [A[0], y1, A[1]], [B[0], y1, B[1]], col); };
    wall(g, yr - 2.6, [.74, .73, .70]); wall(yr - 2.6, yr - .5, GLASS, 1.08); wall(yr - .5, yr, [.74, .73, .70], 1.08);
    // Roof: a flat copper disc with an overhang, and its underside.
    const o = 1.28, A = [cx + (ax - cx) * o, cz + (az - cz) * o], B = [cx + (bx - cx) * o, cz + (bz - cz) * o];
    steel.quad([cx, yr + .35, cz], [B[0], yr + .2, B[1]], [A[0], yr + .2, A[1]], [A[0], yr + .2, A[1]], ROOF);
    steel.quad([cx, yr, cz], [A[0], yr, A[1]], [B[0], yr, B[1]], [B[0], yr, B[1]], ROOF);
    steel.quad([A[0], yr, A[1]], [A[0], yr + .2, A[1]], [B[0], yr + .2, B[1]], [B[0], yr, B[1]], ROOF);
  }
  bodies.push({ ring: ring.map(([x, z]) => [x, z]), minY: g, maxY: yr + .35 });
}

// Closed box between minY and maxY over a quad given in (station, lateral) pairs.
function box(dst, plan, quad, minY, maxY, caps = true, color = null) {
  const pts = quad.map(([t, s]) => plan.point(t, s));
  const cx = pts.reduce((v, p) => v + p[0], 0) / 4, cz = pts.reduce((v, p) => v + p[1], 0) / 4;
  for (let i = 0; i < 4; i++) {
    const a = pts[i], b = pts[(i + 1) % 4];
    const wall = [[a[0], minY, a[1]], [b[0], minY, b[1]], [b[0], maxY, b[1]], [a[0], maxY, a[1]]];
    // quad() faces (-dz, dx) for a wall from a to b.
    const nx = -(b[1] - a[1]), nz = b[0] - a[0], outward = nx * ((a[0] + b[0]) / 2 - cx) + nz * ((a[1] + b[1]) / 2 - cz) > 0;
    if (outward) dst.quad(...wall, color); else dst.quad(wall[1], wall[0], wall[3], wall[2], color);
  }
  if (caps) {
    const [a, b, c, d] = pts.map(p => [p[0], minY, p[1]]);
    const up = (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]) > 0; // normal of quad(a,b,c,d) is +y
    const lid = [a, b, c, d].map(p => [p[0], maxY, p[2]]);
    if (up) { dst.quad(d, c, b, a, color); dst.quad(...lid, color); } else { dst.quad(a, b, c, d, color); dst.quad(lid[3], lid[2], lid[1], lid[0], color); }
  }
}

function geometry(THREE, b) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
  if (b.col.length) g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  g.computeBoundingSphere(); g.computeBoundingBox();
  // Built once at start-up and never rewritten (draw ranges only): main may release the CPU copies after upload
  // (js/geometry-residency.js). Light's deck tops are registered as support before that, from their own copy.
  g.userData.sfStaticGeometry = true;
  return g;
}

// Arms of a deck: every other link whose band reaches the deck only within its end zones (a junction at an
// end, a neighbour's wide kerb returns). Its tile draws them with the deck, at the street's own height there,
// so the kerb field on both sides of each end line is the same; the level beneath never draws them inside.
// A link whose band reaches the deck beyond the end zones (beneath the span) stays on the level beneath.
export function deckArms(graph, plan, structure) {
  const lifted = new Set(plan.edges), seen = new Set(), arms = [], [b0, b1] = plan.blends;
  const [x0, z0, x1, z1] = plan.ring.reduce((a, [x, z]) => [Math.min(a[0], x), Math.min(a[1], z), Math.max(a[2], x), Math.max(a[3], z)], [Infinity, Infinity, -Infinity, -Infinity]);
  // End zones: the junction pad at each end (END_ZONE metres) or the blend, whichever is longer. A street beneath
  // the deck is met farther in and stays on the level beneath.
  void structure;
  const [zone0, zone1] = plan.spec.armZone ?? [END_ZONE, END_ZONE];
  const lo = plan.s0 + Math.max(DEAD + b0, zone0), hi = plan.s1 - Math.max(DEAD + b1, zone1);
  for (let tx = Math.floor((x0 - 40) / 64); tx <= Math.floor((x1 + 40) / 64); tx++) for (let tz = Math.floor((z0 - 40) / 64); tz <= Math.floor((z1 + 40) / 64); tz++) {
    for (const i of graph.buckets.get(tx * 4096 + tz) ?? []) {
      if (lifted.has(i) || seen.has(i)) continue;
      seen.add(i);
      const e = graph.edge(i), R = Math.max(e.curbLeft, e.curbRight, e.left, e.right) + 3;
      let first = Infinity, last = -Infinity;
      for (let d = 0; d <= e.length; d += 1) {
        const x = e.ax + e.ux * d, z = e.az + e.uz * d, [t, side] = plan.frame.locate(x, z);
        const tc = clamp(t, plan.s0, plan.s1), w = plan.sideAt(tc);
        const lat = side < w[2] - PARAPET_T ? w[2] - PARAPET_T - side : side > w[3] + PARAPET_T ? side - w[3] - PARAPET_T : 0;
        const [cx, cz] = plan.at(t), beyond = Math.max(0, Math.hypot(x - cx, z - cz) - Math.abs(side)) + Math.abs(t - tc);
        if (Math.hypot(lat, beyond) > R) continue;
        first = Math.min(first, tc - Math.max(0, R - lat)); last = Math.max(last, tc + Math.max(0, R - lat));
      }
      if (last < plan.s0 || first > plan.s1) continue;
      if (last <= lo || first >= hi) arms.push(i);
    }
  }
  return arms;
}

// Far representation of one deck (seen from beyond NEAR_DRAW): the fascia ribbons from soffit to coping, the
// soffit over the open span, the abutment faces and a plain box per bent, every 20 m; on Light also the deck top.
// Inset a few centimetres inside the full structure, so where both draw the far one stays hidden.
const FAR_STEP = 30, FAR_INSET = .04, FAR_CONCRETE = [.46, .43, .39];
export function deckFar(plan, structure, { light = false } = {}) {
  const b = batch(), { surface, depth, a0, a1 } = structure, inSpan = t => a0 !== null && t >= a0 - 1e-9 && t <= a1 + 1e-9;
  const P = (t, s, y) => { const [x, z] = plan.point(t, s); return [x, y, z]; }, Y = (t, s) => plan.heightAt(...plan.point(t, s));
  const ts = [plan.s0, ...[a0, a1].filter(t => t !== null), plan.s1];
  for (let t = plan.s0 + FAR_STEP; t < plan.s1; t += FAR_STEP) ts.push(t);
  ts.sort((p, q) => p - q);
  const lift = light ? 0 : WALK_LIFT;
  for (let k = 1; k < ts.length; k++) {
    const ta = ts[k - 1], tb = ts[k], span = inSpan((ta + tb) / 2), sa = plan.sideAt(ta), sb = plan.sideAt(tb);
    for (const side of [-1, 1]) {
      const oa = (side < 0 ? sa[2] : sa[3]) + side * (PARAPET_T - FAR_INSET), ob = (side < 0 ? sb[2] : sb[3]) + side * (PARAPET_T - FAR_INSET);
      const ga = structure.groundAt(...plan.point(ta, oa)), gb = structure.groundAt(...plan.point(tb, ob));
      const ya = Y(ta, oa) + lift, yb = Y(tb, ob) + lift, railA = span || ya - ga > RAIL_DROP, railB = span || yb - gb > RAIL_DROP;
      const top = [ya + (railA ? PARAPET : 0) - FAR_INSET, yb + (railB ? PARAPET : 0) - FAR_INSET];
      const bot = span ? [ya - lift - depth + FAR_INSET, yb - lift - depth + FAR_INSET] : [Math.min(ga, ya) , Math.min(gb, yb)];
      if (top[0] - bot[0] < .3 && top[1] - bot[1] < .3) continue;
      const face = [P(ta, oa, bot[0]), P(tb, ob, bot[1]), P(tb, ob, top[1]), P(ta, oa, top[0])];
      if (side < 0) b.quad(face[1], face[0], face[3], face[2], FAR_CONCRETE); else b.quad(...face, FAR_CONCRETE);
    }
    if (span) {
      const la = sa[2] - PARAPET_T + FAR_INSET, ra = sa[3] + PARAPET_T - FAR_INSET, lb = sb[2] - PARAPET_T + FAR_INSET, rb = sb[3] + PARAPET_T - FAR_INSET;
      b.quad(P(ta, la, Y(ta, la) - depth + FAR_INSET), P(tb, lb, Y(tb, lb) - depth + FAR_INSET), P(tb, rb, Y(tb, rb) - depth + FAR_INSET), P(ta, ra, Y(ta, ra) - depth + FAR_INSET), FAR_CONCRETE);
    }
    const ma = plan.median(ta), mb = plan.median(tb);
    if (!light && ma && mb) b.quad(P(ta, ma[1], Y(ta, ma[1]) + lift - FAR_INSET), P(tb, mb[1], Y(tb, mb[1]) + lift - FAR_INSET), P(tb, mb[0], Y(tb, mb[0]) + lift - FAR_INSET), P(ta, ma[0], Y(ta, ma[0]) + lift - FAR_INSET), WALK);
    if (light) b.quad(P(ta, sa[3], Y(ta, sa[3]) - FAR_INSET), P(tb, sb[3], Y(tb, sb[3]) - FAR_INSET), P(tb, sb[2], Y(tb, sb[2]) - FAR_INSET), P(ta, sa[2], Y(ta, sa[2]) - FAR_INSET), ASPHALT);
  }
  for (const [t, dir] of [[a0, 1], [a1, -1]]) {
    if (t === null) continue;
    const s = plan.sideAt(t), l = s[2] - PARAPET_T + FAR_INSET, r = s[3] + PARAPET_T - FAR_INSET, y = surface(t) - depth;
    const g = Math.min(structure.groundAt(...plan.point(t, l)), structure.groundAt(...plan.point(t, r)));
    const face = [P(t + dir * FAR_INSET, l, g), P(t + dir * FAR_INSET, r, g), P(t + dir * FAR_INSET, r, y), P(t + dir * FAR_INSET, l, y)];
    if (dir > 0) b.quad(face[1], face[0], face[3], face[2], FAR_CONCRETE); else b.quad(...face, FAR_CONCRETE);
  }
  for (const bent of plan.spec.bents ?? []) {
    const t = Array.isArray(bent) ? bent[0] : bent;
    if (!inSpan(t)) continue;
    const s = plan.sideAt(t), y = surface(t) - depth, g = structure.groundAt(...plan.at(t)), w = (s[3] - s[2]) * .6;
    box(b, plan, [[t - .5, -w / 2], [t + .5, -w / 2], [t + .5, w / 2], [t - .5, w / 2]], g, y - .1, false, FAR_CONCRETE);
  }
  return b;
}
// The full structure draws within NEAR_DRAW metres of the view camera (the far representation everywhere).
const NEAR_DRAW = 150;

// Register every deck with the tier and build its structure. Call before regional tiles are built (Full: the
// street layer's sites and decks seal then) and before the sampler handoff (both tiers).
export function buildStreetDecks(scene, city, { streets = null, light = false } = {}) {
  const graph = streets?.graph;
  const { THREE } = city, ride = city.RideGeometry, terrain = city.Terrain;
  const base = streets ? (x, z) => streets.baseHeight(x, z) : (x, z) => terrain.groundAt(x, z);
  const groundAt = streets ? (x, z) => Math.min(terrain.groundAt(x, z), streets.baseHeight(x, z)) : (x, z) => terrain.groundAt(x, z);
  const group = new THREE.Group(); group.name = 'SFStreetDecks';
  const concrete = new THREE.MeshStandardNodeMaterial({ color: 0xb5afa4, roughness: .93 });
  const steel = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .6, metalness: .15 }); // bascule: coloured per part
  const deckTop = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .93 });
  deckTop.polygonOffset = true; deckTop.polygonOffsetFactor = -1; deckTop.polygonOffsetUnits = -1;
  const farMaterial = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .93 });
  const plans = [], meshes = [], far = [];
  // The near/far choice follows the view camera only, decided in the scene's before-render hook (before the draw
  // lists, so a hidden mesh costs no draw call and a deck shown again draws in that same frame; sun passes and
  // precompilation keep the last view's choice, so the full structure near the rider still casts). The start-up
  // warm-up frame (frustum culling off on everything) draws every full structure, so all of them upload and
  // compile before the title.
  const eye = new THREE.Vector3(), nearMeshes = [];
  const nearOf = m => eye.distanceTo(m.geometry.boundingSphere.center) - m.geometry.boundingSphere.radius < NEAR_DRAW;
  const previousView = scene.onBeforeRender;
  scene.onBeforeRender = function (renderer, world, camera, target) {
    previousView?.call(this, renderer, world, camera, target);
    if (!camera.isPerspectiveCamera || camera.isArrayCamera || renderer._precompilationState != null ||
        world.overrideMaterial?.isShadowPassMaterial) return;
    eye.setFromMatrixPosition(camera.matrixWorld);
    for (const m of nearMeshes) m.visible = !m.frustumCulled || nearOf(m);
  };
  const nearOnly = mesh => nearMeshes.push(mesh);
  for (const spec of STREET_DECKS) {
    const plan = deckPlan(spec, deckLinks(spec, graph), base, spec.pair ? deckLinks({ ...spec.pair, id: spec.id }, graph) : null);
    const structure = deckStructure(plan, groundAt);
    if (streets) {
      const arms = deckArms(graph, plan, structure);
      streets.registerDeck({ id: spec.id, edges: [...plan.edges, ...arms], junctions: arms.length ? [plan.at(plan.s0), plan.at(plan.s1)] : false, ring: plan.ring,
        fills: deckFills(plan, structure), heightAt: plan.heightAt, widths: plan.edgeWidths });
      // Baked parked cars, lamps and street trees inside the outline stood on the old ground: keep it clear
      // until the street-life bakes are re-run with the deck (a range no ground reaches clears the column only).
      streets.registry.registerStreetSite({ id: `deck-${spec.id}-keep-clear`, polygons: [plan.ring], minY: -1000, maxY: -999, heightAt: () => -999.5 });
      plan.arms = arms;
    }
    const pieces = deckPieces(plan, structure, { light });
    for (const b of pieces.bodies) ride?.addPrism(b.ring.map(([x, z]) => ({ x, z })), b.minY, b.maxY, { source: `street-deck:${spec.id}` });
    // One mesh per deck and material: frustum culling per bridge, no city-wide batch submitted from afar.
    for (const [b, mat, cast, name] of [[pieces.concrete, concrete, true, 'structure'], [pieces.steel, steel, true, 'steel'], [pieces.top, deckTop, false, 'top']]) {
      if (!b.pos.length) continue;
      const g = geometry(THREE, b), mesh = new THREE.Mesh(g, mat);
      // Light (phones): no deck casts into the sun cascades (each caster is one more draw per cascade).
      mesh.name = `Street deck ${spec.id} ${name}`; mesh.castShadow = cast && !light; mesh.receiveShadow = true;
      mesh.userData.streetDeck = spec.id;
      nearOnly(mesh);
      group.add(mesh); meshes.push(mesh);
      if (name === 'top') ride?.addTriangles(Float32Array.from(b.pos), null, 'pavement', { layered: true, source: `street-deck:${spec.id}` });
    }
    const farBatch = deckFar(plan, structure, { light }), [cx, cz] = plan.at((plan.s0 + plan.s1) / 2);
    far.push({ batch: farBatch, x: cx, z: cz });
    plans.push({ plan, structure, bodies: pieces.bodies.length, triangles: (pieces.concrete.pos.length + pieces.steel.pos.length + pieces.top.pos.length) / 9,
      farTriangles: farBatch.pos.length / 9 });
  }
  // Far representations merged by neighbourhood (decks within FAR_CLUSTER of a cluster's first deck): one draw
  // per neighbourhood in view, culled as a whole.
  const FAR_CLUSTER = 3000, clusters = [];
  for (const f of far) { const c = clusters.find(c => Math.hypot(c[0].x - f.x, c[0].z - f.z) < FAR_CLUSTER); if (c) c.push(f); else clusters.push([f]); }
  for (const [k, c] of clusters.entries()) {
    const merged = batch();
    for (const { batch: b } of c) { merged.pos.push(...b.pos); merged.nor.push(...b.nor); merged.col.push(...b.col); }
    if (!merged.pos.length) continue;
    const mesh = new THREE.Mesh(geometry(THREE, merged), farMaterial);
    mesh.name = `Street decks far ${k}`; mesh.castShadow = false; mesh.receiveShadow = true; mesh.userData.streetDeckFar = c.length;

    group.add(mesh); meshes.push(mesh);
  }
  scene.add(group);
  // Only counts are returned: the plans (frames, profile and band tables) are needed after construction only by
  // the Full street layer, which holds its own references through registerDeck; Light keeps none of them.
  const counts = plans.map(({ plan, bodies, triangles, farTriangles }) => ({ id: plan.spec.id, bodies, triangles, farTriangles }));
  plans.length = 0; far.length = 0;
  return { counts, group, clusters: clusters.length, dispose() { for (const m of meshes) m.geometry.dispose(); for (const m of [concrete, steel, deckTop, farMaterial]) m.dispose(); } };
}
