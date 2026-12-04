// Seams and street ownership of the Pacific edge with the real outer street layer.
// `node tools/ocean-street-census.mjs [--json FILE]` (no network, no graphics).
// Full support = the street layer's surface over the shared ground (js/sf-region-streets.js
// apply(), the function the wheel's sampler calls on Full); Light support = the ground.
// For every street arm: the support across its seam (t = -3 mm and +3 mm) at 1/32 m over
// its whole outer width; then the street layer must emit nothing on the site's walks.
import fs from 'node:fs';
import {streetGraph, createStreetLayer} from '../js/sf-region-streets.js';
import {installPacificShelf} from '../js/sf-ocean-ground.js';
import {createPlan, siteRegistration, GREEN_IN, GREEN_OUT, GREEN_NORTH, ESPLANADE, SLAB} from '../js/sf-ocean-plan.js';

const root = new URL('../data/', import.meta.url);
function bin(name) {
  const file = fs.readFileSync(new URL(name, root)), offset = 8 + file.readUInt32LE(4);
  return {header: JSON.parse(file.subarray(8, offset)), buf: file.buffer.slice(file.byteOffset, file.byteOffset + file.length), offset};
}
function facet(g, x, z) {
  const u = (x - g.x0) / g.step, v = (z - g.z0) / g.step, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j,
    k = j * g.w + i, h = g.heights;
  return a + b <= 1 ? h[k] + (h[k + 1] - h[k]) * a + (h[k + g.w] - h[k]) * b
    : h[k + g.w + 1] - (h[k + g.w + 1] - h[k + g.w]) * (1 - a) - (h[k + g.w + 1] - h[k + 1]) * (1 - b);
}
const land = bin('light-terrain.bin'), grid = {...land.header.city};
grid.heights = Float32Array.from(new Float32Array(land.buf, land.offset, grid.w * grid.h));
const mouths = installPacificShelf(grid, bin('patches/ocean-ground.bin'));
const plan = createPlan(bin('patches/ocean-highway.bin').header.links, mouths);
const ground = (x, z) => facet(grid, x, z);
const layer = createStreetLayer(streetGraph(bin('region/streets.bin')), grid);
layer.registry.registerStreetSite({id: 'ocean-highway', ...siteRegistration(plan), heightAt: ground});
const tiles = new Map();
const lookup = (tx, tz) => { const k = tx + ',' + tz; if (!tiles.has(k)) tiles.set(k, layer.tile(tx, tz)); return tiles.get(k); };
const full = (x, z) => { const base = ground(x, z), o = {height: base, plane: {dx: 0, dz: 0, y: base}}; layer.apply(x, z, o, lookup); return o.height; };

const out = {seams: [], walks: {}};
for (const a of plan.arms) {
  let worst = {full: 0, light: 0}, count = 0;
  for (let s = -a.left; s <= a.right + 1e-7; s += 1 / 32) {
    const p = t => plan.point(a, t, s);
    const [x0, z0] = p(-.003), [x1, z1] = p(.003);
    const f = Math.abs(full(x1, z1) - full(x0, z0)), l = Math.abs(ground(x1, z1) - ground(x0, z0));
    if (f > worst.full) worst = {...worst, full: f, fullAt: [+x0.toFixed(2), +z0.toFixed(2)]};
    if (l > worst.light) worst = {...worst, light: l, lightAt: [+x0.toFixed(2), +z0.toFixed(2)]};
    count++;
  }
  out.seams.push({cnn: a.cnn, kind: a.single ? 'single crossing' : a.split ? 'street-drawn junction' : 'Point Lobos',
    stations: count, fullMm: +(worst.full * 1000).toFixed(3), lightMm: +(worst.light * 1000).toFixed(3),
    fullAt: worst.fullAt, lightAt: worst.lightAt});
}
// Walks of the site: the street layer must leave the ground as it is (no kerb, no lift).
function check(name, inside, x0, x1, z0, z1, step = .5) {
  let worst = 0, at = null, n = 0;
  for (let z = z0; z <= z1; z += step) for (let x = x0(z); x <= x1(z); x += step) {
    if (!inside(x, z)) continue;
    const d = Math.abs(full(x, z) - ground(x, z));
    n++;
    if (d > worst) { worst = d; at = [+x.toFixed(2), +z.toFixed(2)]; }
  }
  out.walks[name] = {points: n, maxStreetDifferenceMm: +(worst * 1000).toFixed(2), at};
}
const edge = z => { const r = plan.at(z); return r.x + r.half; }, wall = z => { const r = plan.at(z); return r.x - r.half - 38; };
check('greenway', (x, z) => !plan.crossingGap(x, z) && !plan.splitZone(x, z), z => edge(z) + GREEN_IN + .1, z => edge(z) + GREEN_OUT - .1,
  GREEN_NORTH + 1, plan.rows.at(-1).z - 1);
check('esplanade inland band', () => true, z => wall(z) + SLAB, z => wall(z) + SLAB + 4, ESPLANADE[0] + 1, ESPLANADE[1] - 1);
check('carriageways', (x, z) => { const r = plan.at(z); return Math.abs(x - r.x) <= r.half - .05 && !plan.median(x, z) && !plan.splitZone(x, z); }, z => edge(z) - 30, z => edge(z), plan.rows[0].z + 12, plan.rows.at(-1).z - 1, 1);
for (const c of plan.crossings) {
  const a = c.arm;
  check(`crossing ${a.cnn} (sidewalks, crossings, connector)`, (x, z) => {
    const [t, s] = plan.frame(a, x, z);
    const r = plan.at(z);
    return t >= .05 && ((s >= -a.left + .05 && s <= a.right - .05) || (s >= c.s0 && s <= c.s1 && x <= r.x + r.half + GREEN_IN));
  }, z => edge(z) - 60, z => edge(z) + 30, a.seam[1] - a.left - 6, a.seam[1] + a.right + 6, .25);
}
const text = JSON.stringify(out, null, 1);
const i = process.argv.indexOf('--json');
if (i > 0) fs.writeFileSync(process.argv[i + 1], text);
for (const s of out.seams) console.log(`seam ${s.cnn} ${s.kind}: Full ${s.fullMm} mm, Light ${s.lightMm} mm over ${s.stations} stations`);
for (const [k, v] of Object.entries(out.walks)) console.log(`${k}: ${v.points} points, street difference ${v.maxStreetDifferenceMm} mm`);
