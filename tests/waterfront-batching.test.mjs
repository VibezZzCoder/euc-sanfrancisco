import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import * as THREE from '../vendor/three/build/three.webgpu.js';
import * as TSL from '../vendor/three/build/three.tsl.js';

test('waterfront range views preserve per-pass geometry and share every vertex buffer', () => {
  const NYC = { THREE, SHADOW_PROXY_LAYER: 3 };
  vm.runInNewContext(fs.readFileSync(new URL('../js/sf-waterfront-kit.js', import.meta.url), 'utf8'), { window: { NYC } });
  const kit = NYC.SFWaterfrontKit;
  const group = new THREE.Group();
  const materials = [new THREE.MeshStandardNodeMaterial(), new THREE.MeshStandardNodeMaterial()];
  const parts = [0, 1, 2, 3].map(i => {
    const batch = kit.batch({ facadeLighting: true });
    batch.triangle([i, 0, 0], [i, 0, 1], [i, 1, 1], 0xabcdef - i, [i, i + 1, 255]);
    return batch.finish(group, materials[i % 2], `part ${i}`);
  });
  const cutout = kit.batch();
  cutout.triangle([0, 1, 0], [0, 1, 1], [0, 2, 1], 0xffffff);
  const sign = cutout.finish(group, new THREE.MeshStandardNodeMaterial({ alphaTest: 0.5 }), 'cutout sign');
  const signPosition = sign.geometry.attributes.position;
  group.updateMatrixWorld();
  const bytes = () => {
    const arrays = new Set(group.children.flatMap(m => Object.values(m.geometry.attributes).map(a => a.array)));
    return Array.from(arrays).reduce((n, a) => n + a.byteLength, 0);
  };
  const originalBytes = bytes();
  const source = parts.map(part => ({ ...part.geometry.attributes }));
  kit.publishCells(group);
  assert.equal(bytes(), originalBytes);
  assert.equal(sign.geometry.attributes.position, signPosition);
  assert.equal(sign.castShadow, true);
  for (const [i, part] of parts.entries()) {
    const { start, count } = part.geometry.drawRange;
    for (const [name, attribute] of Object.entries(source[i])) {
      const packed = part.geometry.getAttribute(name);
      const first = start * packed.itemSize;
      assert.deepEqual(
        Array.from(packed.array.subarray(first, first + count * packed.itemSize)),
        Array.from(attribute.array)
      );
    }
  }
  for (const hidden of [false, true]) {
    parts[1].visible = !hidden;
    for (let mask = 0; mask < 16; mask++) {
      const admitted = new Set(parts.filter((_, i) => mask & (1 << i)));
      const frustum = {intersectsObject: m => admitted.has(m)};
      const expected = parts.flatMap((m, i) => m.visible && admitted.has(m) ? [i] : []);
      for (const shadow of [true, false]) {
        const actual = [];
        for (const m of group.children) {
          if (m === sign) continue;
          if (!m.visible || (shadow ? !m.castShadow : !m.layers.isEnabled(0)) || !m.intersectsFrustum(frustum)) continue;
          // the parts never draw themselves; a lead reports its runs (run r > 0 is admitted iff r < runs)
          if (!m.userData.kitRuns) { assert.ok(m.userData.sharesPipelineWith.userData.kitRuns.runs.includes(m)); continue; }
          const pos = m.geometry.attributes.position;
          for (const [start, count] of m.userData.kitRuns.collected()) {
            for (let j = start; j < start + count; j += 3) {
              const id = pos.getX(j);
              actual.push(id);
              if (!shadow) assert.equal(m.material, materials[id % 2]);
            }
          }
        }
        assert.deepEqual(actual.sort(), expected);
      }
    }
  }
});

test('stair landings and paths can share an eye draw without becoming shadow casters', () => {
  const NYC = { THREE, SHADOW_PROXY_LAYER: 3 };
  vm.runInNewContext(fs.readFileSync(new URL('../js/sf-waterfront-kit.js', import.meta.url), 'utf8'), { window: { NYC } });
  const group = new THREE.Group();
  const material = new THREE.MeshStandardNodeMaterial();
  for (const x of [-261, -244]) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([x, 1, 0, x, 1, 1, x + 1, 1, 0], 3));
    const part = new THREE.Mesh(g, material);
    part.receiveShadow = true;
    group.add(part);
    NYC.SFWaterfrontKit.registerEyePart(part);
  }
  group.updateMatrixWorld(true);
  const parts = [...group.children];
  NYC.SFWaterfrontKit.publishCells(group);
  assert.equal(group.children.length, 3); // two parts and one eye run
  assert.ok(group.children.every(part => !part.castShadow));
  const drawn = () => group.children.filter(m => m.visible && m.layers.isEnabled(0) && m.userData.kitRuns &&
    m.intersectsFrustum({intersectsObject: () => true})).flatMap(m => {
    const pos = m.geometry.attributes.position, xs = [];
    for (const [start, count] of m.userData.kitRuns.collected()) for (let j = start; j < start + count; j++) xs.push(pos.getX(j));
    return xs;
  });
  assert.deepEqual(drawn(), [-261, -261, -260, -244, -244, -243]);
  parts[1].visible = false;
  assert.deepEqual(drawn(), [-261, -261, -260]);
});

test('a landmark local pin is inside its shadow cell on both axes', () => {
  const NYC = { THREE, SHADOW_PROXY_LAYER: 3 };
  vm.runInNewContext(fs.readFileSync(new URL('../js/sf-waterfront-kit.js', import.meta.url), 'utf8'), { window: { NYC } });
  const group = new THREE.Group();
  group.position.set(-4080, 4, -1576);
  const material = new THREE.MeshStandardNodeMaterial();
  for (const x of [-24, 24]) for (const z of [-24, 24]) {
    const batch = NYC.SFWaterfrontKit.batch();
    batch.triangle([x, 0, z], [x, 1, z], [x, 0, z + 1], 0xaa8888);
    batch.finish(group, material, 'rotunda pier');
  }
  group.updateMatrixWorld(true);
  NYC.SFWaterfrontKit.publishCells(group);
  const frustum = { intersectsObject: () => true };
  const shadows = group.children.filter(p => p.castShadow && p.userData.kitRuns && p.intersectsFrustum(frustum));
  assert.equal(shadows.length, 1);
  assert.equal(JSON.stringify(shadows[0].userData.kitRuns.collected()), "[[0,12]]"); // the four piers in one shadow draw
});

test('a run draws what its own camera selects, even if another pass collects between its selection and its draw', () => {
  const NYC = { THREE, SHADOW_PROXY_LAYER: 3 };
  vm.runInNewContext(fs.readFileSync(new URL('../js/sf-waterfront-kit.js', import.meta.url), 'utf8'), { window: { NYC } });
  const group = new THREE.Group();
  const material = new THREE.MeshStandardNodeMaterial();
  const xs = [0, 40, 400];
  for (const x of xs) {
    const batch = NYC.SFWaterfrontKit.batch();
    batch.triangle([x, 0, -10], [x + 1, 0, -10], [x, 1, -10], 0x887766);
    batch.finish(group, material, 'pier part');
  }
  group.updateMatrixWorld(true);
  NYC.SFWaterfrontKit.publishCells(group);
  const lead = group.children.find(m => m.userData.kitRuns && !m.castShadow);
  const camera = (x) => {
    const c = new THREE.PerspectiveCamera(20, 1, 1, 100);
    c.position.set(x, 0.5, 0); c.lookAt(x, 0.5, -10); c.updateMatrixWorld(); return c;
  };
  const frustumOf = c => new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse));
  const drawnX = mesh => {
    const { start, count } = mesh.geometry.drawRange, pos = mesh.geometry.attributes.position, out = new Set();
    for (let j = start; j < start + count; j++) out.add(Math.floor(pos.getX(j)));
    return [...out].sort((a, b) => a - b);
  };
  const eye = camera(0), other = camera(400);
  assert.ok(lead.intersectsFrustum(frustumOf(eye)));
  lead.onBeforeRender(null, null, eye);
  assert.deepEqual(drawnX(lead), [0, 1]);
  assert.equal(lead.count, 1);
  lead.intersectsFrustum(frustumOf(other)); // a sun pass collecting in the middle of the eye's draws
  assert.deepEqual(drawnX(lead), [0, 1]);
  lead.onBeforeRender(null, null, other);
  assert.deepEqual(drawnX(lead), [400, 401]);
  group.children.find(m => m.name === 'pier part' && m.geometry.drawRange.start === 0).visible = false;
  lead.intersectsFrustum(frustumOf(eye));
  lead.onBeforeRender(null, null, eye);
  assert.equal(lead.count, 0); // hidden part: nothing drawn, even with an unchanged camera
  lead.frustumCulled = false; // warm-up: the lead draws its whole range
  lead.onBeforeRender(null, null, eye);
  assert.deepEqual(drawnX(lead), [0, 1, 40, 41, 400, 401]);
});

test('plain kit materials made twice become one object, drop attributes they never read, and share a page across top-level roots', () => {
  const NYC = { THREE, SHADOW_PROXY_LAYER: 3 };
  vm.runInNewContext(fs.readFileSync(new URL('../js/sf-waterfront-kit.js', import.meta.url), 'utf8'), { window: { NYC } });
  const kit = NYC.SFWaterfrontKit, scene = new THREE.Scene();
  const roots = ['SFGround', 'SFStreetDetails'].map(name => { const g = new THREE.Group(); g.name = name; scene.add(g); return g; });
  const plainA = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .84 });
  const plainB = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .84 });
  const rougher = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .9 });
  const lit = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .84 });
  lit.emissiveNode = TSL.attribute('facadeNight', 'float').mul(TSL.vec3(1, .7, .4));
  const make = (root, x, material, facade) => {
    const batch = kit.batch({ facadeLighting: facade });
    batch.triangle([x, 0, 0], [x + 1, 0, 0], [x, 1, 0], 0x8899aa, 20);
    return batch.finish(root, material, `part ${x}`);
  };
  const a = make(roots[0], 0, plainA, true), b = make(roots[1], 10, plainB, true), c = make(roots[1], 20, plainB, false);
  const d = make(roots[0], 30, rougher, false), e = make(roots[1], 40, lit, true), f = make(roots[1], 50, lit, true);
  const positions = [a, b, c, d, e, f].map(m => Array.from(m.geometry.attributes.position.array));
  scene.updateMatrixWorld(true);
  kit.publishCells(scene);
  assert.equal(a.material, b.material); assert.equal(b.material, c.material);
  assert.notEqual(d.material, a.material, 'a different roughness is a different material');
  assert.equal(e.material, lit);
  for (const m of [a, b, c, d]) assert.deepEqual(Object.keys(m.geometry.attributes).sort(), ['color', 'normal', 'position']);
  for (const m of [e, f]) assert.ok(m.geometry.attributes.facadeNight, 'a material that reads facadeNight keeps it');
  // a, b and c share one page across the two roots; every part keeps its own vertices
  assert.equal(a.geometry.attributes.position, c.geometry.attributes.position);
  for (const [i, m] of [a, b, c, d, e, f].entries()) {
    const { start, count } = m.geometry.drawRange;
    assert.deepEqual(Array.from(m.geometry.attributes.position.array.subarray(start * 3, (start + count) * 3)), positions[i]);
  }
  const lead = scene.getObjectsByProperty('name', 'part 0 • run')[0] ?? [...roots[0].children, ...roots[1].children]
    .find(m => m.userData.kitRuns?.parts.includes(a) && !m.castShadow);
  const ids = () => lead.intersectsFrustum({ intersectsObject: () => true }) ?
    lead.userData.kitRuns.collected().flatMap(([s, n]) => Array.from({ length: n / 3 }, (_, t) => lead.geometry.attributes.position.getX(s + t * 3))) : [];
  assert.deepEqual(Array.from(ids()).sort((p, q) => p - q), [0, 10, 20]);
  roots[1].visible = false; // a part under a hidden root is not drawn by a run that lives under another root
  assert.deepEqual(Array.from(ids()), [0]);
});
