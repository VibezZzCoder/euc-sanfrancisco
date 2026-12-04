// Site opt-in to the upload-aware CPU-copy release (js/geometry-residency.js): late flagged geometry, the
// markStaticGeometry helper, dynamic indices kept, and the canvas backing release after upload.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/build/three.core.js';
import { installSfGeometryResidency, markStaticGeometry, releaseUploadedCanvases, uploadVisibleCanvasTextures } from '../js/geometry-residency.js';
import { uploadFixture } from './helpers/geometry-upload-fixture.mjs';

const plain = (name = 'Site') => { const m = new THREE.Mesh(new THREE.BoxGeometry(2, 3, 4), new THREE.MeshBasicMaterial()); m.name = name; return m; };

test('markStaticGeometry flags ordinary meshes with bounds and skips instanced and empty geometry', () => {
  const root = new THREE.Group(), a = plain(), inst = new THREE.InstancedMesh(new THREE.BoxGeometry(), undefined, 3), empty = plain();
  empty.geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(0), 3));
  root.add(a, inst, empty);
  assert.equal(markStaticGeometry(root), 1);
  assert.equal(a.geometry.userData.sfStaticGeometry, true);
  assert.ok(a.geometry.boundingBox && a.geometry.boundingSphere);
  assert.equal(inst.geometry.userData.sfStaticGeometry, undefined);
  assert.equal(empty.geometry.userData.sfStaticGeometry, undefined);
});

for (const kind of ['webgl2', 'webgpu']) {
  test(`${kind}: geometry flagged after installation releases at its first native submission; a dynamic index stays`, () => {
    const f = uploadFixture(kind), scene = new THREE.Scene(), installed = installSfGeometryResidency(f.renderer, scene);
    const late = plain('SFRegionGroundChunk'); markStaticGeometry(late); scene.add(late); // e.g. Light terrain re-centred
    const banks = plain('Presidio • promenade banks'); banks.geometry.index.setUsage(THREE.DynamicDrawUsage);
    markStaticGeometry(banks); scene.add(banks);
    const unflagged = plain(); scene.add(unflagged);
    f.submit(late); f.submit(banks); f.submit(unflagged);
    for (const a of [...Object.values(late.geometry.attributes).filter(a => a !== late.geometry.attributes.uv), late.geometry.index])
      assert.equal(a.array.length, 0);
    assert.ok(late.geometry.attributes.position.count > 0 && late.geometry.boundingSphere.radius > 0);
    assert.equal(banks.geometry.attributes.position.array.length, 0, 'banks vertices released');
    assert.ok(banks.geometry.index.array.length > 0, 'DynamicDraw index rewritten at run time is kept');
    banks.geometry.index.array[0] = 1; banks.geometry.index.needsUpdate = true;
    f.submit(banks); // a dynamic index re-upload is allowed
    assert.ok(unflagged.geometry.attributes.position.array.length > 0, 'unflagged geometry is untouched');
    installed.dispose(); f.stop();
  });
}

test('canvas backings shrink after the last known texture upload; live, re-versioned and keep modes stay', async () => {
  class Canvas { constructor(w, h) { this.width = w; this.height = h; } }
  const saved = globalThis.HTMLCanvasElement; globalThis.HTMLCanvasElement = Canvas;
  try {
    const data = new WeakMap(), textures = { has: t => data.has(t), get: t => data.get(t) };
    const upload = t => { data.set(t, { initialized: true, isDefaultTexture: false }); t.onUpdate?.(t); data.get(t).version = t.version; };
    const tex = (canvas) => { const t = new THREE.Texture(canvas); t.needsUpdate = true; return t; };
    const done = new Canvas(64, 32), shared = new Canvas(16, 16), live = new Canvas(8, 8), bumped = new Canvas(4, 4);
    const tDone = tex(done), tA = tex(shared), tB = tex(shared), tLive = tex(live), tBumped = tex(bumped);
    tLive.userData.sfLiveCanvas = true;
    let previousCalls = 0; const counting = () => { previousCalls++; }; tA.onUpdate = counting;
    upload(tDone); // already on the GPU when the release is installed
    const scene = new THREE.Scene();
    const m = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ map: tDone, alphaMap: tA, emissiveMap: tLive }));
    // A TSL-style node graph holding a texture in .value
    m.material.colorNode = { isNode: true, value: tB, inner: { isNode: true, value: tBumped } };
    scene.add(m);
    const stats = releaseUploadedCanvases({ _textures: textures }, scene, { search: '' });
    await Promise.resolve();
    assert.equal(done.width * done.height, 1, 'uploaded canvas shrinks');
    upload(tA); await Promise.resolve();
    assert.equal(shared.width, 16, 'shared canvas waits for its second texture');
    assert.equal(previousCalls, 1, 'an existing onUpdate is still called');
    upload(tB); await Promise.resolve();
    assert.equal(shared.width * shared.height, 1);
    upload(tBumped); tBumped.needsUpdate = true; await Promise.resolve();
    assert.equal(bumped.width, 4, 'a texture asking for a new upload keeps its canvas');
    upload(tLive); await Promise.resolve();
    assert.equal(live.width, 8, 'sfLiveCanvas opts out');
    assert.equal(stats.canvases, 2); assert.equal(stats.bytes, (64 * 32 + 16 * 16) * 4);
    assert.equal(tA.onUpdate, counting, 'wrapper restores the previous callback'); assert.equal(tB.onUpdate, null);
    const keep = new Canvas(8, 8), tKeep = tex(keep); upload(tKeep);
    const s2 = new THREE.Scene(); s2.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ map: tKeep })));
    releaseUploadedCanvases({ _textures: textures }, s2, { search: '?geocopies=keep' }); await Promise.resolve();
    assert.equal(keep.width, 8);
  } finally { globalThis.HTMLCanvasElement = saved; }
});

test('Light: large canvases are drawn at half size before their first upload; small, opted-out, uploaded and Full ones are not', async () => {
  const draws = [];
  class Canvas { constructor(w, h) { this.width = w; this.height = h; }
    getContext() { const c = this; return { drawImage: (src, x, y, w, h) => draws.push([c, src, w ?? src.width, h ?? src.height]) }; } }
  const saved = globalThis.HTMLCanvasElement, savedDoc = globalThis.document;
  globalThis.HTMLCanvasElement = Canvas; globalThis.document = { createElement: () => new Canvas(1, 1) };
  try {
    const data = new WeakMap(), textures = { has: t => data.has(t), get: t => data.get(t) };
    const upload = t => { data.set(t, { initialized: true, isDefaultTexture: false }); t.onUpdate?.(t); data.get(t).version = t.version; };
    const tex = c => { const t = new THREE.Texture(c); t.needsUpdate = true; return t; };
    const run = (light, canvases, prep = () => {}) => {
      const ts = canvases.map(tex); prep(ts); const scene = new THREE.Scene();
      for (const t of ts) scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ map: t })));
      return [releaseUploadedCanvases({ _textures: textures }, scene, { search: '', light }), ts];
    };
    const big = new Canvas(768, 384), sign = new Canvas(1024, 128), keep = new Canvas(512, 512), done = new Canvas(1024, 256);
    const [stats, ts] = run(true, [big, sign, keep, done], ([, , k, d]) => { k.userData.sfKeepResolution = true; upload(d); });
    assert.deepEqual([big.width, big.height], [384, 192], 'a large ground painting is halved');
    assert.deepEqual([sign.width, sign.height], [1024, 128], 'a sign (a side under 256 px) keeps its size');
    assert.deepEqual([keep.width, keep.height], [512, 512], 'sfKeepResolution opts out');
    assert.equal(stats.halved, 1);
    assert.ok(draws.some(([c, , w, h]) => c === big && w === 384 && h === 192), 'redrawn from its copy at the new size');
    assert.ok(ts[0].version > 1, 'the halved texture uploads the new size');
    const full = new Canvas(768, 384); run(false, [full]);
    assert.deepEqual([full.width, full.height], [768, 384], 'Full is unchanged');
    for (const t of ts) upload(t); await Promise.resolve();
  } finally { globalThis.HTMLCanvasElement = saved; globalThis.document = savedDoc; }
});

test('start-up canvas upload: visible, pending canvas textures only; live, hidden, never-updated and current ones are left', async () => {
  class Canvas { constructor(w, h) { this.width = w; this.height = h; } }
  const saved = globalThis.HTMLCanvasElement; globalThis.HTMLCanvasElement = Canvas;
  try {
    const data = new WeakMap(), uploaded = [];
    const renderer = { _textures: { has: t => data.has(t), get: t => data.get(t) },
      initTexture: t => { uploaded.push(t); data.set(t, { initialized: true, isDefaultTexture: false }); t.onUpdate?.(t); data.get(t).version = t.version; } };
    const tex = (c, update = true) => { const t = new THREE.Texture(c); if (update) t.needsUpdate = true; return t; };
    const sign = tex(new Canvas(64, 32)), node = tex(new Canvas(32, 32)), live = tex(new Canvas(8, 8)), hidden = tex(new Canvas(16, 16));
    const blank = tex(new Canvas(16, 16), false), current = tex(new Canvas(16, 16)), dot = tex(new Canvas(1, 1));
    live.userData.sfLiveCanvas = true;
    renderer.initTexture(current); uploaded.length = 0;
    const scene = new THREE.Scene();
    const shown = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ map: sign, alphaMap: live, emissiveMap: current, aoMap: blank, lightMap: dot }));
    shown.material.colorNode = { isNode: true, value: node };
    const off = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ map: hidden })); off.visible = false;
    scene.add(shown, off);
    // Light halving and the backing release are installed first, as in main.js; their wrappers run on this upload.
    releaseUploadedCanvases(renderer, scene, { search: '' });
    assert.equal(uploadVisibleCanvasTextures(renderer, scene), 2);
    assert.deepEqual(new Set(uploaded), new Set([sign, node]));
    await Promise.resolve();
    assert.equal(sign.image.width * sign.image.height, 1, 'the backing is released after the early upload');
    assert.equal(uploadVisibleCanvasTextures(renderer, scene), 0, 'nothing is uploaded twice');
  } finally { globalThis.HTMLCanvasElement = saved; }
});
