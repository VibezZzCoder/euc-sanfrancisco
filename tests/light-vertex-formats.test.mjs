// Light (phone) world compact vertex formats (js/geometry-residency.js::packLightVertexFormats): which attributes are
// converted, the decode error, and that the upload-aware owner uploads them with the pinned renderer's own code and
// then releases the 16-bit CPU copy like a Float32 one.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/build/three.core.js';
import { installSfGeometryResidency, markStaticGeometry, packLightVertexFormats } from '../js/geometry-residency.js';
import { uploadFixture } from './helpers/geometry-upload-fixture.mjs';

const box = name => { const m = new THREE.Mesh(new THREE.BoxGeometry(2, 3, 4, 2, 2, 2), new THREE.MeshBasicMaterial()); m.name = name; return m; };
const noBackend = { backend: { has: () => false } };
const sphere = () => new THREE.SphereGeometry(1, 12, 8).attributes.normal.array; // non-axial unit normals

function world() {
  const scene = new THREE.Scene(), root = new THREE.Group(); root.name = 'SFLandmarks'; scene.add(root);
  const plain = box('plain'); plain.geometry.setAttribute('normal', new THREE.Float32BufferAttribute(sphere().slice(0, plain.geometry.attributes.position.count * 3), 3));
  const sharedSrc = new THREE.InstancedMesh(box('src').geometry, undefined, 2); // an instanced source outside the set
  const aliased = box('aliased'); aliased.geometry.setAttribute('normal', sharedSrc.geometry.attributes.normal);
  const scaled = box('scaled'); const sn = scaled.geometry.attributes.normal; for (let i = 0; i < sn.array.length; i++) sn.array[i] *= 2;
  const regional = box('SFRegionGroundChunk'); regional.geometry.userData.sfTerrainCpuRebuild = () => regional.geometry.clone();
  const tile = box('TerrainTile'); scene.add(tile); // core terrain keeps CPU arrays: never in the set
  const flagged = box('flagged'); markStaticGeometry(flagged); scene.add(flagged);
  const coloured = box('coloured'), n = coloured.geometry.attributes.position.count;
  coloured.geometry.setAttribute('color', new THREE.Float32BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => (i * 0.37) % 1), 3));
  const hdr = box('hdr'); hdr.geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(1.5), 3));
  root.add(plain, aliased, scaled, regional, coloured, hdr); scene.add(sharedSrc);
  return { scene, plain, aliased, scaled, regional, tile, flagged, coloured, hdr };
}

test('normals: static ones become normalized Int16 within half a step; shared, out-of-range, regional and tile ones stay', () => {
  const w = world(), before = w.plain.geometry.attributes.normal.array.slice();
  const keep = [w.aliased, w.scaled, w.regional, w.tile].map(m => m.geometry.attributes.normal);
  const stats = packLightVertexFormats(noBackend, w.scene, THREE.BufferAttribute, { colors: false });
  const a = w.plain.geometry.attributes.normal;
  assert.ok(a.array instanceof Int16Array && a.normalized === true && a.itemSize === 4 && a.usage === THREE.StaticDrawUsage);
  for (let v = 0; v < a.count; v++) assert.equal(a.array[v * 4 + 3], 0, 'normal w is 0');
  let worst = 0; for (let i = 0; i < before.length; i++) worst = Math.max(worst, Math.abs(a.getComponent(Math.floor(i / 3), i % 3) - before[i]));
  assert.ok(worst <= 0.5 / 32767 + 1e-9, `decode error ${worst}`);
  assert.ok(w.flagged.geometry.attributes.normal.array instanceof Int16Array, 'flagged static geometry is converted');
  [w.aliased, w.scaled, w.regional, w.tile].forEach((m, i) => assert.equal(m.geometry.attributes.normal, keep[i], m.name));
  assert.ok(w.coloured.geometry.attributes.color.array instanceof Float32Array, 'colours untouched when not asked');
  assert.equal(stats.normal.attributes, 4); // plain, flagged and the two coloured boxes' own normals
  assert.equal(stats.normal.saved, stats.normal.bytes / 3); // 12 -> 8 bytes a vertex
});

test('colours: 0..1 colours become normalized Uint16 within half a step; colours above 1 stay', () => {
  const w = world(), before = w.coloured.geometry.attributes.color.array.slice(), hdr = w.hdr.geometry.attributes.color;
  packLightVertexFormats(noBackend, w.scene, THREE.BufferAttribute, { normals: false });
  const c = w.coloured.geometry.attributes.color;
  assert.ok(c.array instanceof Uint16Array && c.normalized === true && c.itemSize === 4);
  let worst = 0; for (let i = 0; i < before.length; i++) worst = Math.max(worst, Math.abs(c.array[Math.floor(i / 3) * 4 + i % 3] / 65535 - before[i]));
  for (let v = 0; v < c.count; v++) assert.equal(c.array[v * 4 + 3], 65535, 'alpha exactly 1.0, as the implicit alpha of RGB');
  assert.ok(worst <= 0.5 / 65535 + 1e-9, `decode error ${worst}`);
  assert.equal(w.hdr.geometry.attributes.color, hdr);
  assert.ok(w.plain.geometry.attributes.normal.array instanceof Float32Array, 'normals untouched when not asked');
});

test('an attribute already uploaded is never replaced', () => {
  const w = world(), a = w.plain.geometry.attributes.normal;
  packLightVertexFormats({ backend: { has: x => x === a } }, w.scene, THREE.BufferAttribute);
  assert.equal(w.plain.geometry.attributes.normal, a);
});

for (const kind of ['webgl2', 'webgpu']) {
  test(`${kind}: converted attributes upload through the pinned code with an 8-byte stride (no padding by the backend) and their CPU copy is released`, () => {
    const f = uploadFixture(kind), w = world();
    packLightVertexFormats(f.renderer, w.scene, THREE.BufferAttribute);
    const n = w.plain.geometry.attributes.normal, c = w.coloured.geometry.attributes.color, count = n.count;
    const expected = n.array.slice(), colours = c.array.slice();
    const installed = installSfGeometryResidency(f.renderer, w.scene);
    f.submit(w.plain); f.submit(w.coloured);
    assert.equal(n.array.length, 0, 'normal released'); assert.equal(c.array.length, 0, 'colour released');
    assert.ok(n.array instanceof Int16Array && c.array instanceof Uint16Array, 'array type kept for the vertex layout');
    const nb = f.buffer(n), cb = f.buffer(c);
    assert.equal(nb.size, count * 8); assert.equal(cb.size, count * 8);
    assert.deepEqual(new Int16Array(nb.bytes.buffer, nb.bytes.byteOffset, count * 4), expected);
    assert.deepEqual(new Uint16Array(cb.bytes.buffer, cb.bytes.byteOffset, count * 4), colours);
    f.submit(w.plain); // a second frame uploads nothing and does not throw
    installed.dispose(); f.stop();
  });
}

for (const kind of ['webgl2', 'webgpu']) {
  test(`${kind}: Light road paint's Float16 side and Int16x4 normal upload unwidened and their CPU copies are released`, () => {
    const f = uploadFixture(kind), scene = new THREE.Scene(), count = 6;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3).map((_, i) => i), 3));
    const side = new Float16Array(count * 2).map((_, i) => (i - 5) * 0.0333), normal = new Int16Array(count * 4).map((_, i) => i % 4 === 3 ? 6 : 1000 * i);
    g.setAttribute('side', new THREE.BufferAttribute(side.slice(), 2));
    g.setAttribute('normal', new THREE.BufferAttribute(normal.slice(), 4, true));
    g.setIndex([0, 1, 2, 3, 4, 5]);
    const paint = new THREE.Mesh(g, new THREE.MeshBasicMaterial()); paint.name = 'RoadMarkings'; scene.add(paint);
    const installed = installSfGeometryResidency(f.renderer, scene);
    f.submit(paint);
    for (const name of ['side', 'normal']) assert.equal(g.attributes[name].array.length, 0, `${name} released`);
    assert.ok(g.index.array.length > 0, 'the ordered-culling index stays');
    const sb = f.buffer(g.attributes.side), nb = f.buffer(g.attributes.normal);
    assert.equal(sb.size, count * 4); assert.equal(nb.size, count * 8);
    assert.deepEqual(new Uint16Array(sb.bytes.buffer, sb.bytes.byteOffset, count * 2), new Uint16Array(side.buffer));
    assert.deepEqual(new Int16Array(nb.bytes.buffer, nb.bytes.byteOffset, count * 4), normal);
    installed.dispose(); f.stop();
  });
}
