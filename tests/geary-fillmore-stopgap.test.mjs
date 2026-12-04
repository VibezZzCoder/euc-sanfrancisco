import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { streetGraph, createStreetLayer } from '../js/sf-region-streets.js';

// Geary under Fillmore: until the underpass is built, no sidewalk band (raised or flush) between the two
// frontage roads; the building-front walks north and south of them, and Fillmore's outside them, remain.
function layer() {
  const b = readFileSync(new URL('../data/region/streets.bin', import.meta.url));
  const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
  const len = new DataView(buf).getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, len)));
  const graph = streetGraph({ buf, header, offset: 8 + len });
  const flat = { x0: -4000, z0: -1000, step: 8, w: 2, h: 2, heights: new Float32Array(4) };
  return { graph, L: createStreetLayer(graph, flat) };
}

test('Geary/Fillmore trench strip has no sidewalk band; outer walks and corners survive', () => {
  const { graph, L } = layer();
  const out = new Float64Array(5);
  const at = (x, z) => L.tile(Math.floor(x / 64), Math.floor(z / 64)).sample(x, z, out);
  const bare = [];
  for (let i = 0; i < graph.count; i++) { const e = graph.edge(i); if (e.bare) bare.push(e.cnn); }
  assert.ok(new Set(bare).size === 9, `trench links found: ${[...new Set(bare)]}`);
  // Strip between the frontage centrelines: the main pair's axis +-14 m, x -2790 .. -2650 (0.5 m lattice).
  const ax = -2582.95, az = 463.05, bx = -2852.6, bz = 505.8, l = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / l, uz = (bz - az) / l;
  let walk = 0, samples = 0;
  for (let t = 70; t <= 210; t += .5) for (let s = -14; s <= 14; s += .5) {
    const x = ax + ux * t - uz * s, z = az + uz * t + ux * s, q = at(x, z);
    samples++; if (q[0] >= 0 && q[1] <= 0) walk++;
  }
  assert.equal(walk, 0, `${walk} of ${samples} strip samples are sidewalk`);
  // Outer walks: north of the north frontage road and south of the south one, and Fillmore beyond them.
  const isWalk = (x, z) => { const q = at(x, z); return q[0] >= 0 && q[1] <= 0; };
  let north = 0, south = 0, fillmore = 0;
  for (let t = 70; t <= 210; t += 2) {
    for (let s = -26; s <= -21; s += .5) north += isWalk(ax + ux * t - uz * s, az + uz * t + ux * s);
    for (let s = 21; s <= 26; s += .5) south += isWalk(ax + ux * t - uz * s, az + uz * t + ux * s);
  }
  for (const z of [420, 430, 440, 530, 540, 550]) for (let x = -2745; x <= -2690; x += .5) fillmore += isWalk(x, z);
  assert.ok(north > 60 && south > 60, `outer walks north ${north}, south ${south}`);
  assert.ok(fillmore > 40, `Fillmore walks outside the strip ${fillmore}`);
});
