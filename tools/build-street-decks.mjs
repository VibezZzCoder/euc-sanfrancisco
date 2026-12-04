// Street decks: build js/sf-street-decks-table.js from tools/street-decks-design.json and the committed street
// data (data/region/streets.bin, roads.bin, the regional ground). No geographic fetches. `--check` compares.
// Per design: the link chain (CNN nearest to `at`, continued through degree-2 nodes of the same street), an
// optional parallel second carriageway (`pair`), the plateau stations p0/p1 where the deck meets the street,
// optional crest points, the bridge section. Ends move onto a junction node closer than NODE_SNAP. Bents are
// placed every `spanMax` metres or less over the open span, moved off every road beneath (roads.bin segments).
// Evidence per deck: provenance/street-decks.md.
import fs from 'node:fs';
import { streetGraph, createStreetLayer, streetElevation } from '../js/sf-region-streets.js';
import { deckPlan, deckStructure, deckLinks, deckFills, deckArms, chainFrame, NODE_SNAP } from '../js/sf-street-decks.js';
import { features } from './region-street-survey.mjs';
import { worldLines } from './geo-base.mjs';

const root = new URL('../', import.meta.url);
function bin(name) {
  const f = fs.readFileSync(new URL(`data/region/${name}.bin`, root)), offset = 8 + f.readUInt32LE(4);
  return { buf: f.buffer.slice(f.byteOffset, f.byteOffset + f.length), header: JSON.parse(f.toString('utf8', 8, offset)), offset };
}
export function loadStreets() {
  const manifest = JSON.parse(fs.readFileSync(new URL('data/region/manifest.json', root)));
  const grid = { ...manifest.city, heights: new Float32Array(manifest.city.w * manifest.city.h) };
  for (const file of grid.files) {
    const { header, buf, offset } = bin(file.url.split('/').pop().replace('.bin', ''));
    const v = new Uint16Array(buf, offset), col = (header.originX - grid.x0) / grid.step, row = (header.originZ - grid.z0) / grid.step;
    for (let j = 0; j < header.h; j++) for (let i = 0; i < header.w; i++) grid.heights[(row + j) * grid.w + col + i] = header.minH + v[j * header.w + i] * header.scale;
  }
  const surveys = ['sunset', 'alamo'].map(id => streetElevation(bin('streets-' + id), grid));
  const graph = streetGraph(bin('streets'));
  return { grid, surveys, graph, layer: createStreetLayer(graph, grid, surveys) };
}

// The design's chain: nearest link of that CNN, continued through degree-2 nodes along the same street name.
export function findChain(graph, cnn, [px, pz], single = false) {
  const edges = Array.from({ length: graph.count }, (_, i) => ({ i, ...graph.edge(i) }));
  let start = null, bd = Infinity;
  for (const e of edges) {
    if (e.footway || e.cnn !== cnn) continue;
    const t = Math.max(0, Math.min(e.length, (px - e.ax) * e.ux + (pz - e.az) * e.uz)), d = Math.hypot(e.ax + e.ux * t - px, e.az + e.uz * t - pz);
    if (d < bd) { bd = d; start = e; }
  }
  if (!start) throw Error(`no link ${cnn}`);
  const next = (e, forward) => edges.find(f => f !== e && f.name === e.name && !f.footway &&
    (forward ? Math.hypot(f.ax - e.bx, f.az - e.bz) < .01 : Math.hypot(f.bx - e.ax, f.bz - e.az) < .01));
  const chain = [start];
  if (single) return chain;
  for (let k = 0; k < 6; k++) { const e = chain.at(-1); if (graph.degree[e.b] !== 2) break; const f = next(e, true); if (!f) break; chain.push(f); }
  for (let k = 0; k < 6; k++) { const e = chain[0]; if (graph.degree[e.a] !== 2) break; const f = next(e, false); if (!f) break; chain.unshift(f); }
  return chain;
}
const nodesOf = chain => chain.map(e => [e.ax, e.az, e.bx, e.bz]);

// Roads beneath: every roads.bin chord (DataSF centrelines, freeways included) crossing the deck's footprint,
// with a half-width (the drawn street's walk where it is one, 8 m for a freeway or ramp the street layer omits).
function obstacles(plan, graph, roads, lifted) {
  const out = [], s = t => plan.sideAt(t), probe = [];
  const drawn = [];
  for (let i = 0; i < graph.count; i++) { if (lifted.has(i)) continue; const e = graph.edge(i); if (!e.footway) drawn.push(e); }
  for (const r of roads) {
    const { ax, az, bx, bz } = r;
    const len = Math.hypot(bx - ax, bz - az); if (len < .5) continue;
    const n = Math.ceil(len / 1), hits = [];
    for (let j = 0; j <= n; j++) {
      const x = ax + (bx - ax) * j / n, z = az + (bz - az) * j / n, [t, side] = plan.frame.locate(x, z);
      if (t <= plan.s0 + .01 || t >= plan.s1 - .01) continue;
      const [cx, cz] = plan.frame.at(t);
      if (Math.abs(Math.hypot(x - cx, z - cz) - Math.abs(side)) > .5) continue; // beyond the chain's end, not beside it
      const lat = side, w = s(t);
      if (lat >= w[2] - 1 && lat <= w[3] + 1) hits.push(t);
    }
    if (!hits.length) continue;
    // Its own drawn street? (a lifted link's chord is the deck itself)
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    const own = [...lifted].some(i => { const e = graph.edge(i), t = Math.max(0, Math.min(e.length, (mx - e.ax) * e.ux + (mz - e.az) * e.uz));
      return Math.hypot(e.ax + e.ux * t - mx, e.az + e.uz * t - mz) < 1.5 && Math.abs(e.ux * (bx - ax) + e.uz * (bz - az)) > .95 * len; });
    if (own) continue;
    const match = drawn.find(e => { const t = Math.max(0, Math.min(e.length, (mx - e.ax) * e.ux + (mz - e.az) * e.uz));
      return Math.hypot(e.ax + e.ux * t - mx, e.az + e.uz * t - mz) < 1.5; });
    const half = r.half ?? (match ? Math.max(match.left, match.right) + .5 : 8);
    // Along the deck, the road's band spans its hits widened by the half-width over the crossing angle.
    const sin = Math.max(.2, Math.abs(plan.frame.local((hits[0] + hits.at(-1)) / 2)[0].ux * (bz - az) / len - plan.frame.local((hits[0] + hits.at(-1)) / 2)[0].uz * (bx - ax) / len));
    out.push({ t0: Math.min(...hits) - half / sin, t1: Math.max(...hits) + half / sin, half, name: r.name ?? (match ? match.name : 'road'), drawn: !r.name && !!match,
      at: [mx, mz], t: (hits[0] + hits.at(-1)) / 2, seg: [ax, az, bx, bz] });
    probe.push(0);
  }
  return out;
}

export function design(d, ctx) {
  const { graph, layer } = ctx, base = (x, z) => layer.baseHeight(x, z);
  // trim: [first, last] links dropped from each end of a chain (a short junction connector at a sharp angle:
  // a wide deck's lateral lines fold over within a few metres of such a kink). They become the deck's arms.
  const trimmed = (c, [a, b] = [0, 0]) => c.slice(a, c.length - b);
  const fullChain = findChain(graph, d.cnn, d.at, d.single), chain = trimmed(fullChain, d.trim);
  const pairChain = d.pair ? trimmed(findChain(graph, d.pair.cnn, d.pair.at), d.pair.trim) : null;
  if (d.trim?.[0]) { const shift = fullChain.slice(0, d.trim[0]).reduce((v, e) => v + e.length, 0); d = { ...d, p0: Math.max(0, d.p0 - shift), p1: d.p1 - shift }; }
  const spec = { id: d.id, name: d.name, kind: d.kind ?? 'span', cnn: chain.map(e => e.cnn), links: nodesOf(chain) };
  if (pairChain) spec.pair = { cnn: pairChain.map(e => e.cnn), links: nodesOf(pairChain), ...(d.pair.section ? { section: d.pair.section } : {}) };
  if (d.section) spec.section = d.section;
  if (d.clearBuildings) spec.clearBuildings = d.clearBuildings;
  const length = chain.reduce((v, e) => v + e.length, 0);
  // A divided road: the deck's ends lie within both carriageways' chains (their junction ends become arms).
  let lim0 = 0, lim1 = length;
  if (pairChain) {
    const f1 = chainFrame(chain.map(e => ({ e }))), q = [[pairChain[0].ax, pairChain[0].az], [pairChain.at(-1).bx, pairChain.at(-1).bz]].map(p => f1.station(...p)).sort((a, b) => a - b);
    lim0 = q[0] < 1 ? 0 : q[0]; lim1 = q[1] > length - 1 ? length : q[1];
  }
  if (d.profile) spec.profile = d.profile;
  else {
    let s0 = Math.max(lim0, d.p0 - 12), s1 = Math.min(lim1, d.p1 + 12);
    if (s0 < lim0 + NODE_SNAP) s0 = lim0;
    if (s1 > lim1 - NODE_SNAP) s1 = lim1;
    const p0 = Math.max(d.p0, s0), p1 = Math.min(d.p1, s1), pts = [[s0, 'ground']];
    if (p0 - s0 > .5) pts.push([p0, 'ground']);
    for (const c of d.crest ?? []) pts.push(c);
    if (s1 - p1 > .5) pts.push([p1, 'ground']);
    pts.push([s1, 'ground']);
    spec.profile = pts.map(([t, h]) => [+t.toFixed(2), h]);
    spec.blend = [Math.min(10, Math.max(3, p0 - s0 + 3)), Math.min(10, Math.max(3, s1 - p1 + 3))];
  }
  if (d.depth) spec.depth = d.depth;
  if (d.blend) spec.blend = d.blend;
  if (d.abutment) spec.abutment = d.abutment;
  // Each end: the arm reach that makes the join flush (searched unless the design gives it).
  if (!ctx.noSearch && !d.armZone) {
    const zones = [12, 0, 8, 16, 24], pick = [12, 12], result = [];
    for (const end of [0, 1]) {
      let best = Infinity, choice = [12, 0];
      const atBound = end ? spec.profile.at(-1)[0] >= lim1 - .01 : spec.profile[0][0] <= lim0 + .01;
      // Move the end outward along the street only if no arm reach makes it flush where it is.
      for (const shift of atBound || d.profile ? [0] : [0, 4, 8, 14, 20]) {
        const prof = spec.profile.map(p => [...p]);
        if (end) prof[prof.length - 1][0] = Math.min(lim1, prof.at(-1)[0] + shift); else prof[0][0] = Math.max(lim0, prof[0][0] - shift);
        for (const z of zones) {
          const trial = { ...spec, profile: prof, armZone: end ? [pick[0], z] : [z, 12] };
          const err = endJoin(ctx, trial, end);
          if (err < best - 1e-4) { best = err; choice = [z, shift, prof]; }
          if (err < .005) break;
        }
        if (best < .005) break;
      }
      pick[end] = choice[0];
      if (choice[1]) spec.profile = choice[2];
      result.push(+(best * 100).toFixed(2));
    }
    if (pick[0] !== 12 || pick[1] !== 12) spec.armZone = pick;
    spec.joinsCm = result;
  } else if (d.armZone) spec.armZone = d.armZone;
  if (d.bascule) spec.bascule = d.bascule;
  const links = deckLinks(spec, graph), pair = spec.pair ? deckLinks({ ...spec.pair, id: spec.id }, graph) : null;
  const plan = deckPlan(spec, links, base, pair), structure = deckStructure(plan, base);
  const lifted = new Set(plan.edges);
  const obs = obstacles(plan, graph, ctx.roads, lifted);
  if (d.bents) spec.bents = d.bents;
  else if (structure.a0 !== null) {
    // Bents: as few as the longest allowed span needs, each at the free station nearest its even share.
    const span = structure.a1 - structure.a0, max = d.spanMax ?? 36, n = Math.max(0, Math.ceil(span / max) - 1), bents = [];
    const free = t => obs.every(o => t < o.t0 - 1 || t > o.t1 + 1) && t > structure.a0 + 6 && t < structure.a1 - 6;
    for (let k = 1; k <= n; k++) {
      const ideal = structure.a0 + span * k / (n + 1);
      let best = null;
      for (let dt = 0; dt < span / 2 && best === null; dt += .5) for (const t of [ideal - dt, ideal + dt]) if (free(t)) { best = t; break; }
      if (best !== null && !bents.some(b => Math.abs(b - best) < 8)) bents.push(+best.toFixed(1));
    }
    spec.bents = bents.sort((a, b) => a - b);
  }
  if (d.evidence) spec.evidence = d.evidence;
  if (d.estimated) spec.estimated = d.estimated;
  return { spec, plan, structure, obstacles: obs };
}


// Join at one end of a deck: drawn heights 4 mm either side of the end line every 0.25 m across the width
// (worst difference, metres), with only this deck registered on a fresh street layer.
export function endJoin(ctx, spec, end, { road = false } = {}) {
  const layer = createStreetLayer(ctx.graph, ctx.grid, ctx.surveys), base = (x, z) => layer.baseHeight(x, z);
  const plan = deckPlan(spec, deckLinks(spec, ctx.graph), base, spec.pair ? deckLinks({ ...spec.pair, id: spec.id }, ctx.graph) : null);
  const structure = deckStructure(plan, base), arms = deckArms(ctx.graph, plan, structure);
  layer.registerDeck({ id: spec.id, edges: [...plan.edges, ...arms], junctions: arms.length ? [plan.at(plan.s0), plan.at(plan.s1)] : false, ring: plan.ring, fills: deckFills(plan, structure),
    heightAt: plan.heightAt, widths: plan.edgeWidths });
  const geo = new Map(), at = (x, z) => { const k = Math.floor(x / 64) + ',' + Math.floor(z / 64);
    if (!geo.has(k)) geo.set(k, layer.tile(Math.floor(x / 64), Math.floor(z / 64))?.geometry() ?? []); return geo.get(k); };
  const drawn = (x, z) => { let best = null; for (const g of [0, 1, 2]) { const tri = at(x, z)[g] ?? []; for (let k = 0; k < tri.length; k += 9) {
    const ax = tri[k], ay = tri[k + 1], az = tri[k + 2], bx = tri[k + 3], by = tri[k + 4], bz = tri[k + 5], cx = tri[k + 6], cy = tri[k + 7], cz = tri[k + 8];
    if (Math.max(ax, bx, cx) < x || Math.min(ax, bx, cx) > x || Math.max(az, bz, cz) < z || Math.min(az, bz, cz) > z) continue;
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz); if (Math.abs(d) < 1e-12) continue;
    const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d, l3 = 1 - l1 - l2;
    if (l1 < -1e-9 || l2 < -1e-9 || l3 < -1e-9) continue; const y = l1 * ay + l2 * by + l3 * cy; if (best === null || y > best) best = y; } } return best; };
  const t = end ? plan.s1 : plan.s0, s = plan.sideAt(t);
  let worst = 0, oneSided = 0;
  for (let q = s[2] + .05; q <= s[3] - .05; q += .25) {
    const a = drawn(...plan.point(t - .004, q)), b = drawn(...plan.point(t + .004, q));
    // Where only one side has street, the other side is the terrain: compare with the ground there.
    if ((a === null) !== (b === null)) { if (road && !(q > s[0] && q < s[1])) continue; const [x, z] = plan.point(t + (a === null ? -.004 : .004), q); worst = Math.max(worst, Math.abs((a ?? b) - base(x, z))); oneSided++; continue; }
    if (a !== null && (!road || (q > s[0] && q < s[1]))) worst = Math.max(worst, Math.abs(a - b));
  }
  return worst;
}

function emit(specs) {
  const lines = ['// GENERATED by tools/build-street-decks.mjs from tools/street-decks-design.json; do not edit by hand.',
    '// Stations: metres along the first chain from its first link\'s A node. Evidence: provenance/street-decks.md.',
    'export const STREET_DECKS = ['];
  for (const s of specs) lines.push('  ' + JSON.stringify(s).replace(/"ground"/g, "'ground'") + ',');
  lines.push('];', '');
  // Regional buildings (source ordinals) a deck displaces: dropped by main.js's building rules.
  const cleared = specs.flatMap(s => (s.clearBuildings ?? []).map(([o]) => o));
  lines.push('export const DECK_CLEARED_BUILDINGS = ' + JSON.stringify(cleared) + ';', '');
  return lines.join('\n');
}

if (import.meta.url === new URL(process.argv[1], 'file://').href || process.argv[1]?.endsWith('build-street-decks.mjs')) {
  const ctx = loadStreets();
  const r = bin('roads'), raw = new Float32Array(r.buf, r.offset);
  ctx.roads = [];
  for (let k = 0; k < raw.length; k += 4) ctx.roads.push({ ax: raw[k], az: raw[k + 1], bx: raw[k + 2], bz: raw[k + 3] });
  // Freeways and ramps (the street layer omits them; drawn as paint): DataSF centrelines, class 1 and ramps.
  for await (const { geometry, properties: p } of features('streets')) {
    if (!p.active || !(Number(p.classcode) === 1 || Number(p.classcode) === 6 || p.st_type === 'RAMP')) continue;
    const half = Number(p.classcode) === 1 ? 8 : 4.5;
    for (const line of worldLines(geometry)) for (let i = 1; i < line.length; i++)
      ctx.roads.push({ ax: line[i - 1][0], az: line[i - 1][1], bx: line[i][0], bz: line[i][1], half, name: p.streetname });
  }
  // A design entry with `disabled` (one line of reason) stays in the file for a later pass and is not built.
  const designs = JSON.parse(fs.readFileSync(new URL('tools/street-decks-design.json', root))).filter(d => !d.disabled);
  const results = designs.map(d => design(d, ctx));
  const text = emit(results.map(r => r.spec)), target = new URL('js/sf-street-decks-table.js', root);
  if (process.argv.includes('--check')) {
    if (fs.readFileSync(target, 'utf8') !== text) { console.error('Stale js/sf-street-decks-table.js'); process.exit(1); }
  } else fs.writeFileSync(target, text);
  const report = results.map(({ spec, plan, structure, obstacles: o }) => ({ id: spec.id, s0: plan.s0, s1: plan.s1, a0: structure.a0, a1: structure.a1,
    bents: spec.bents, beneath: o.map(x => ({ name: x.name, t: +x.t.toFixed(1), drawn: x.drawn, seg: x.seg.map(v => +v.toFixed(1)),
      clearance: +(structure.surface(x.t) - structure.depth - ctx.layer.baseHeight(...plan.at(x.t))).toFixed(2) })) }));
  if (process.env.DECK_REPORT) fs.writeFileSync(process.env.DECK_REPORT, JSON.stringify(report, null, 1));
  for (const r of report) console.log(r.id, `t ${r.s0}..${r.s1} span ${r.a0}..${r.a1} bents ${JSON.stringify(r.bents)} beneath ${r.beneath.map(b => `${b.name}@${b.t}:${b.clearance}`).join('; ')}`);
}
