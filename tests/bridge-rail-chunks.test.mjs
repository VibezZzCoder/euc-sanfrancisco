import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import * as THREE from '../vendor/three/build/three.webgpu.js';

// js/sf-bridges.js::chunkRails (phone world): the Golden Gate's rail-steel meshes regrouped into stretches along the span,
// drawn as one contiguous range near a camera on the deck, whole from anywhere else.
function load() {
  const NYC = { THREE };
  vm.runInNewContext(fs.readFileSync(new URL('../js/sf-bridges.js', import.meta.url), 'utf8'), { window: { NYC } });
  return NYC.chunkRails;
}
// A frame like sf-bridges.js's: t along a slanted span, s across it.
const ux = Math.cos(.4), uz = Math.sin(.4), o = [-500, 300];
const F = { t: p => (p[0] - o[0]) * ux + (p[1] - o[1]) * uz, s: p => -(p[0] - o[0]) * uz + (p[1] - o[1]) * ux,
  at: (t, s, y) => [o[0] + ux * t - uz * s, y, o[1] + uz * t + ux * s] };
const deckY = t => 70 + 4 * Math.sin(t / 900);
function rails(indexed) {
  const parts = [];
  for (let t = 0; t < 2400; t += 4) for (const s of [-13.5, -9.6, 13.5]) for (const h of (s === -9.6 ? [.7] : [.25, 1.05])) {
    const a = F.at(t, s, deckY(t) + h), b = F.at(t + 4, s, deckY(t + 4) + h);
    const g = new THREE.BoxGeometry(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), .16, .16);
    g.rotateY(-Math.atan2(b[2] - a[2], b[0] - a[0])).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    parts.push(indexed ? g : g.toNonIndexed());
  }
  const merged = new THREE.BufferGeometry(), names = ['position', 'normal', 'uv'];
  for (const name of names) {
    const size = parts[0].attributes[name].itemSize, data = new Float32Array(parts.reduce((n, g) => n + g.attributes[name].array.length, 0));
    let at = 0; for (const g of parts) { data.set(g.attributes[name].array, at); at += g.attributes[name].array.length; }
    merged.setAttribute(name, new THREE.BufferAttribute(data, size));
  }
  if (indexed) {
    const index = new Uint32Array(parts.reduce((n, g) => n + g.index.count, 0)); let at = 0, base = 0;
    for (const g of parts) { for (const i of g.index.array) index[at++] = i + base; base += g.attributes.position.count; }
    merged.setIndex(new THREE.BufferAttribute(index, 1));
  }
  const mesh = new THREE.Mesh(merged, new THREE.MeshStandardNodeMaterial());
  mesh.updateMatrixWorld(true);
  return mesh;
}
const triangles = mesh => {
  const g = mesh.geometry, p = g.attributes.position, idx = g.index?.array, n = (idx ? idx.length : p.count) / 3, out = [];
  for (let t = 0; t < n; t++) {
    const v = [0, 1, 2].map(k => { const i = idx ? idx[3 * t + k] : 3 * t + k; return [p.getX(i), p.getY(i), p.getZ(i)].map(x => x.toFixed(4)).join(','); });
    out.push(v.join('|'));
  }
  return out;
};
const camera = (t, s, y) => {
  const c = new THREE.PerspectiveCamera(56, 2, .3, 60000); const e = F.at(t, s, y); c.position.set(...e);
  const l = F.at(t + 100, s, y); c.lookAt(...l); c.updateMatrixWorld(true); return c;
};
const centroidT = (mesh, i) => {
  const g = mesh.geometry, p = g.attributes.position, idx = g.index?.array, c = [0, 0, 0];
  for (let k = 0; k < 3; k++) { const j = idx ? idx[i + k] : i + k; c[0] += p.getX(j) / 3; c[1] += p.getY(j) / 3; c[2] += p.getZ(j) / 3; }
  return c;
};

for (const indexed of [false, true]) test(`rail stretches (${indexed ? 'indexed' : 'non-indexed'}): same triangles, contiguous range near the deck camera, whole elsewhere`, () => {
  const chunkRails = load(), mesh = rails(indexed);
  const before = triangles(mesh), bytes = Object.values(mesh.geometry.attributes).reduce((n, a) => n + a.array.byteLength, 0) + (mesh.geometry.index?.array.byteLength || 0);
  const state = chunkRails(mesh, F, { tMin: -60, tMax: 2460, nearMin: 0, nearMax: 2400, deckY, cut: 900 });
  assert.ok(state && state.chunks > 50);
  const after = triangles(mesh);
  assert.deepEqual([...after].sort(), [...before].sort(), 'the same triangles, only regrouped');
  assert.equal(Object.values(mesh.geometry.attributes).reduce((n, a) => n + a.array.byteLength, 0) + (mesh.geometry.index?.array.byteLength || 0), bytes);
  const versions = [mesh.geometry.index, ...Object.values(mesh.geometry.attributes)].filter(Boolean).map(a => a.version);
  for (const [t, s, inside] of [[200, 4, true], [1200, -4, true], [2350, 0, true], [1200, 80, false], [-150, 0, false], [2600, 0, false]]) {
    const cam = camera(t, s, deckY(Math.max(0, Math.min(2400, t))) + 2.6);
    mesh.onBeforeRender(null, null, cam);
    const { start, count } = mesh.geometry.drawRange;
    if (!inside) { assert.equal(start, 0); assert.equal(count, Infinity, 'a camera off the deck draws every rail'); continue; }
    const items = indexed ? mesh.geometry.index.count : mesh.geometry.attributes.position.count;
    // every triangle within the cut-off is drawn; nothing beyond the cut-off plus one stretch is
    for (let i = 0; i < items; i += 3) {
      const c = centroidT(mesh, i), d = Math.hypot(c[0] - cam.position.x, c[1] - cam.position.y, c[2] - cam.position.z);
      const drawn = i >= start && i < start + count;
      if (d < 900 - 30) assert.ok(drawn, `near triangle at ${d.toFixed(0)} m drawn`);
      if (d > 900 + 40) assert.ok(!drawn, `far triangle at ${d.toFixed(0)} m skipped`);
    }
  }
  // high above the deck (a helicopter view of the span) is not "on the deck"
  mesh.onBeforeRender(null, null, camera(1200, 0, deckY(1200) + 200));
  assert.equal(mesh.geometry.drawRange.count, Infinity);
  assert.deepEqual([mesh.geometry.index, ...Object.values(mesh.geometry.attributes)].filter(Boolean).map(a => a.version), versions,
    'draw range only: no attribute is marked for upload');
});
