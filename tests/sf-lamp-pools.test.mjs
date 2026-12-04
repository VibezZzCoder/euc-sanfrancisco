import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/build/three.webgpu.js';
import { createLampPools } from '../js/sf-lamp-pools.js';

for (const storage of [false, true]) {
  test(`night tiles on first visit, teleport and return (${storage ? 'storage' : 'ordinary'} transforms)`, () => {
    const scene = new THREE.Scene();
    const pools = createLampPools(scene, { THREE, createParkLampPoolMaterial: () => new THREE.MeshBasicNodeMaterial() });
    for (let tile = -8; tile <= 8; tile++) pools.add(tile * 96, 1, 0);
    pools.publish(storage);
    assert.equal(scene.children.length, 1);
    assert.equal(pools.representative.visible, false);
    const camera = new THREE.PerspectiveCamera();
    const matrix = new THREE.Matrix4();
    for (const tile of [0, 6, -5, 0]) {
      camera.position.x = tile * 96;
      pools.update(camera, 'midnight', Math.PI / 2);
      const x = [];
      for (const mesh of scene.children) {
        assert.equal(!!mesh.instanceMatrix.isStorageInstancedBufferAttribute, storage);
        assert.equal(mesh.material, pools.representative.material);
        if (!mesh.visible) continue;
        mesh.getMatrixAt(0, matrix);
        x.push(matrix.elements[12]);
      }
      assert.deepEqual(x.sort((a,b) => a-b), [-1,0,1].map(d => (tile+d)*96));
      assert.equal(scene.children.length, 4);
    }
    pools.update(camera, 'midday', 0);
    assert.ok(scene.children.every(mesh => !mesh.visible));
    let disposed = 0;
    for (const mesh of scene.children) mesh.addEventListener('dispose', () => disposed++);
    pools.dispose();
    assert.equal(disposed, 4);
  });
}

test('night look feeds the nearest street standards (position, ground, street angle, grade) only while the look is on', () => {
  const scene = new THREE.Scene();
  const slots = Array.from({ length: 4 }, () => new THREE.Vector4(0, -1e5, 0, 0));
  const grades = Array.from({ length: 4 }, () => new THREE.Vector4());
  const cityUniforms = { uLamps: { array: slots }, uLampGrades: { array: grades }, uLampCount: { value: 0 }, uLookPools: { value: 0 } };
  const pools = createLampPools(scene, { THREE, cityUniforms, createParkLampPoolMaterial: () => new THREE.MeshBasicNodeMaterial() });
  for (let i = 0; i < 6; i++) pools.add(i * 20, 2, 0, 5, 0xffdec2, .1, 0, Math.PI / 2); // a street along +x
  pools.add(5, 2, 5, 4, 0xffdbac); // a park pool: never fed
  pools.publish(false);
  const camera = new THREE.PerspectiveCamera(); camera.position.set(-10, 3, 0); camera.lookAt(100, 0, 0); camera.updateMatrixWorld();
  pools.update(camera, 'midnight', Math.PI / 2);
  assert.equal(cityUniforms.uLampCount.value, 0, 'Current look: nothing fed');
  cityUniforms.uLookPools.value = 1;
  camera.position.x = -9.9; pools.update(camera, 'midnight', Math.PI / 2);
  assert.equal(cityUniforms.uLampCount.value, 4);
  assert.deepEqual(slots.map(v => v.x), [0, 20, 40, 60]);
  assert.ok(slots.every(v => v.y === 2 && Math.abs(v.w - Math.PI / 2) < 1e-6));
  assert.ok(grades.every(g => Math.abs(g.x - .1) < 1e-6 && g.y === 0));
  // default pool 8.5 x 5.5 m, passed as reciprocals
  assert.ok(grades.every(g => Math.abs(g.z - 1 / 8.5) < 1e-6 && Math.abs(g.w - 1 / 5.5) < 1e-6));
  pools.update(camera, 'golden', Math.PI / 2);
  assert.equal(cityUniforms.uLampCount.value, 0, 'day: nothing fed');
});

test('a lamp can carry its own pool size (Market triple globes, promenade lanterns)', () => {
  const scene = new THREE.Scene();
  const slots = Array.from({ length: 2 }, () => new THREE.Vector4());
  const grades = Array.from({ length: 2 }, () => new THREE.Vector4());
  const cityUniforms = { uLamps: { array: slots }, uLampGrades: { array: grades }, uLampCount: { value: 0 }, uLookPools: { value: 1 } };
  const pools = createLampPools(scene, { THREE, cityUniforms, createParkLampPoolMaterial: () => new THREE.MeshBasicNodeMaterial() });
  pools.add(0, 1, 0, 5, 0xffdec2, 0, 0, { angle: 1, along: 10, across: 8 });
  pools.add(5, 1, 0, 3.5, 0xffdbac, 0, 0, { angle: 0, along: 4.5, across: 4.5 });
  pools.publish(false);
  const camera = new THREE.PerspectiveCamera(); camera.position.set(-3, 3, 0); camera.lookAt(10, 0, 0); camera.updateMatrixWorld();
  pools.update(camera, 'midnight', 0);
  assert.equal(cityUniforms.uLampCount.value, 2);
  assert.equal(slots[0].w, 1);
  assert.ok(Math.abs(grades[0].z - .1) < 1e-6 && Math.abs(grades[0].w - .125) < 1e-6);
  assert.ok(Math.abs(grades[1].z - 1 / 4.5) < 1e-6);
});
