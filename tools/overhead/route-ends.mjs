// Trolleybus wire ends at the edge of the wire survey: `node tools/overhead/route-ends.mjs [--check]`.
// The trolley-wire ways in js/sf-geodata.js are clipped near the downtown box, so a route that leaves it used to
// stop wherever the clip fell: mid-block, often over an outer street. Each such end is cut back along its route to
// the first street junction (core road graph or outer street graph, three or more arms), 4 m short of the junction
// centre, so the wire ends on its terminating strain span at a crossing street. Rail ends are kept: streetcars and
// trains run to the end of their mapped track. Output: tools/overhead/route-ends.json (read by the overhead bake and
// by tests/overhead-service.test.mjs, which exempts exactly the recorded chains).
import fs from 'node:fs';
import vm from 'node:vm';
import {streetGraph} from '../../js/sf-region-streets.js';

const root = new URL('../../', import.meta.url);
const context = vm.createContext(vm.constants.DONT_CONTEXTIFY);
context.window = {NYC: {}};
vm.runInContext(fs.readFileSync(new URL('js/sf-geodata.js', root), 'utf8'), context);
const GEO = context.window.NYC.GEO, box = GEO.box, rg = GEO.roadGraph;
const EDGE = 40, REACH = 15, BACK = 4, MAX = 320;

// Street junctions: three or more arms, from both street graphs.
const junctions = [];
{
  const degree = new Map();
  for (const [a, b] of rg.links) for (const n of [a, b]) degree.set(n, (degree.get(n) || 0) + 1);
  for (const [n, d] of degree) if (d >= 3) junctions.push([rg.nodes[n * 2], rg.nodes[n * 2 + 1]]);
  const bytes = fs.readFileSync(new URL('data/region/streets.bin', root)), end = 8 + bytes.readUInt32LE(4);
  const header = JSON.parse(bytes.toString('utf8', 8, end));
  const graph = streetGraph({header, buf: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), offset: end});
  const deg = new Map();
  for (let i = 0; i < header.links; i++) {
    const e = graph.edge(i);
    if (e.footway) continue;
    for (const n of [e.a, e.b]) deg.set(n, (deg.get(n) || 0) + 1);
  }
  for (let i = 0; i < header.links; i++) {
    const e = graph.edge(i);
    for (const [n, x, z] of [[e.a, e.ax, e.az], [e.b, e.bx, e.bz]]) if (deg.get(n) >= 3) junctions.push([x, z]);
  }
}
const cells = new Map(), K = (x, z) => Math.floor(x / 32) * 100000 + Math.floor(z / 32);
for (const j of junctions) { const k = K(...j); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(j); }
function junctionNear(x, z, r) {
  let best = null, d = r;
  for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) for (const j of cells.get(K(x, z) + i * 100000 + k) || []) {
    const q = Math.hypot(j[0] - x, j[1] - z);
    if (q < d) { d = q; best = j; }
  }
  return best;
}

// The trolley graph as the solver builds it (0.55 m node snapping).
const nodes = [], grid = new Map();
function node(x, z) {
  const col = Math.floor(x), row = Math.floor(z);
  for (let i = col - 1; i <= col + 1; i++) for (let j = row - 1; j <= row + 1; j++)
    for (const p of grid.get(i + ':' + j) || []) if (Math.hypot(x - p.x, z - p.z) <= .55) return p;
  const p = {x, z, id: nodes.length, next: new Set()};
  if (!grid.has(col + ':' + row)) grid.set(col + ':' + row, []);
  grid.get(col + ':' + row).push(p); nodes.push(p);
  return p;
}
for (const way of GEO.trolley) {
  let prev = null;
  for (let i = 0; i < way.pts.length; i += 2) {
    const p = node(way.pts[i], way.pts[i + 1]);
    if (prev && prev !== p) { prev.next.add(p); p.next.add(prev); }
    prev = p;
  }
}
const edgeDistance = (x, z) => Math.min(x - box.x0, box.x1 - x, z - box.z0, box.z1 - z);
const ends = nodes.filter(n => n.next.size === 1);
const trims = [], kept = [];
for (const e of ends) {
  if (edgeDistance(e.x, e.z) > EDGE) continue;
  // The solver bridges same-tangent breaks up to 16 m: not an end.
  if (ends.some(o => o !== e && Math.hypot(o.x - e.x, o.z - e.z) <= 16 && Math.hypot(o.x - e.x, o.z - e.z) >= .55)) continue;
  if (junctionNear(e.x, e.z, REACH)) { kept.push({end: [+e.x.toFixed(2), +e.z.toFixed(2)], reason: 'at a junction'}); continue; }
  const chain = [e];
  let prev = null, cur = e, walked = 0, cut = null;
  while (walked < MAX) {
    const next = [...cur.next].find(n => n !== prev);
    if (!next) break;
    const L = Math.hypot(next.x - cur.x, next.z - cur.z);
    // The first point along this segment within reach of a junction: walk on to the point nearest to it.
    const steps = Math.max(1, Math.ceil(L / .5));
    for (let s = 1; s <= steps && !cut; s++) {
      const t = s / steps, x = cur.x + (next.x - cur.x) * t, z = cur.z + (next.z - cur.z) * t, j = junctionNear(x, z, REACH);
      if (!j) continue;
      // nearest point of the chain ahead to the junction, then BACK metres back toward the end of the route
      let best = {d: Infinity}, a = cur, b = next, travelled = walked;
      for (let hop = 0; hop < 4 && b; hop++) {
        const l = Math.hypot(b.x - a.x, b.z - a.z), ux = (b.x - a.x) / l, uz = (b.z - a.z) / l;
        const u = Math.max(0, Math.min(l, (j[0] - a.x) * ux + (j[1] - a.z) * uz));
        const d = Math.hypot(a.x + ux * u - j[0], a.z + uz * u - j[1]);
        if (d < best.d) best = {d, s: travelled + u};
        travelled += l;
        const after = [...b.next].find(n => n !== a);
        if (b.next.size !== 2) break;
        a = b; b = after;
      }
      cut = {s: Math.max(0, best.s - BACK), junction: j};
    }
    if (cut) break;
    walked += L; chain.push(next);
    if (next.next.size !== 2) break;
    prev = cur; cur = next;
  }
  if (!cut) { kept.push({end: [+e.x.toFixed(2), +e.z.toFixed(2)], reason: `no junction within ${MAX} m along the route`}); continue; }
  // Resolve the cut arc length into a point and the chain from the end to it.
  const points = [[e.x, e.z]];
  let beyond = null;
  {
    let a = e, p0 = null, s = 0;
    while (true) {
      const b = [...a.next].find(n => n !== p0), l = Math.hypot(b.x - a.x, b.z - a.z);
      if (s + l >= cut.s) { const t = (cut.s - s) / l; points.push([a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t]); beyond = [b.x, b.z]; break; }
      s += l; points.push([b.x, b.z]); p0 = a; a = b;
    }
  }
  trims.push({end: points[0].map(v => +v.toFixed(2)), cut: points.at(-1).map(v => +v.toFixed(2)),
    junction: cut.junction.map(v => +v.toFixed(2)), beyond: beyond.map(v => +v.toFixed(2)), length: +cut.s.toFixed(1),
    chain: points.map(p => p.map(v => +v.toFixed(2)))});
}
trims.sort((a, b) => a.end[0] - b.end[0] || a.end[1] - b.end[1]);
kept.sort((a, b) => a.end[0] - b.end[0] || a.end[1] - b.end[1]);
const text = JSON.stringify({
  description: 'Trolleybus wire ends at the edge of the wire survey, cut back to the first street junction (tools/overhead/route-ends.mjs).',
  rule: {edgeMetres: EDGE, junctionReach: REACH, backFromJunction: BACK, maxCut: MAX},
  trims, kept,
}, null, 1) + '\n';
const file = new URL('tools/overhead/route-ends.json', root);
if (process.argv.includes('--check')) {
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text) throw Error('Stale tools/overhead/route-ends.json');
} else fs.writeFileSync(file, text);
console.log(JSON.stringify({ends: ends.length, nearEdge: trims.length + kept.length, trimmed: trims.length,
  kept: kept.length, longest: Math.max(0, ...trims.map(t => t.length))}));
