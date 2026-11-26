import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three/build/three.core.js';
import { redRiderCamera } from '../js/euc/render/redRiderKit.js';
import { COP_LOOK } from '../js/euc/render/riderLook.js';
import { createPlaceholderRider } from '../js/euc/render/rider.js';
import { createRidingRig } from '../js/euc/render/ridingRig.js';
import { TROLLINA_LOOK } from '../js/euc/render/riderAppearance-trollina.js';
import { TROLLINA_MACHINE_LOOK } from '../js/euc/render/machineLook.js';
import { createPose } from '../js/euc/simulation/EucController.js';

test('each player kit loads only with its appearance, and the shared officer head is eager', () => {
  const manifest = JSON.parse(readFileSync(new URL('../js/euc/MANIFEST.json', import.meta.url)));
  assert.ok(manifest.eager.includes('render/dorkinsHead.js'));
  for (const [module, owner] of Object.entries({
    redRiderKit: 'red-rider', trollinaSculpt: 'trollina', floRaceJacket: 'flo-with-zo',
    floWithZoHelmet: 'flo-with-zo', adonisb2Kit: 'adonisb2',
  })) {
    const path = `render/${module}.js`;
    assert.ok(manifest.deferred.includes(path));
    assert.deepEqual(Object.keys(manifest.appearances).filter(id => manifest.appearances[id].includes(path)), [owner]);
    assert.ok(!manifest.workers.modules.includes(path));
  }
});

test('Red Rider’s camera stays on his own left, with the lens recessed behind its rim', () => {
  const mesh = new THREE.Mesh(redRiderCamera(), new THREE.MeshBasicMaterial());
  const hit = x => new THREE.Raycaster(new THREE.Vector3(x, .297, .5),
    new THREE.Vector3(0, 0, -1)).intersectObject(mesh)[0].point.z;
  try {
    mesh.geometry.computeBoundingBox();
    assert.ok(mesh.geometry.boundingBox.min.x > .01);
    assert.ok(hit(.0592) - hit(.048) > .003);
  } finally { mesh.geometry.dispose(); mesh.material.dispose(); }
});

test('Dorkins’ glasses extend over both ears and hook behind them', () => {
  const rider = createPlaceholderRider(COP_LOOK);
  try {
    const mesh = rider.root.getObjectByName('rider-cop-face');
    const tint = new THREE.Color(0x4c4034).r / new THREE.Color(COP_LOOK.materials.limbs.colour).r;
    for (const side of [-1, 1]) {
      for (const [y, z] of [[.204, .100], [.205, .056], [.201, .009], [.189, -.012]]) {
        const ray = new THREE.Raycaster(new THREE.Vector3(side * .2, y, z), new THREE.Vector3(-side, 0, 0), 0, .122);
        assert.ok(ray.intersectObject(mesh).some(hit =>
          Math.abs(mesh.geometry.attributes.color.getX(hit.face.a) - tint) < 1e-6));
      }
    }
  } finally { rider.dispose(); }
});

test('Trollina’s mounted hem swings to either side and returns below the belt', () => {
  const rig = createRidingRig(TROLLINA_LOOK, TROLLINA_MACHINE_LOOK);
  const torso = rig.rider.pelvis.children.find(child => child.isMesh && child.castShadow);
  const position = torso.geometry.attributes.position;
  const columns = TROLLINA_LOOK.density.torso;
  const skirtRows = TROLLINA_LOOK.profiles.torso.filter(row => row.y <= .176).length;
  const indices = torso.geometry.index;
  const lamp = rig.group.getObjectByName('euc-taillight');
  lamp.geometry.computeBoundingBox();
  try {
    for (const roll of [-.55, .55, 0]) {
      const pose = Object.assign(createPose(), { riderRoll: roll, rollAngle: roll, tuck: roll ? .9 : 0 });
      rig.apply(pose);
      rig.group.updateMatrixWorld(true);
      const hem = new THREE.Vector3(), point = new THREE.Vector3();
      for (let i = 0; i < columns; i++) hem.add(point.fromBufferAttribute(position, i));
      torso.localToWorld(hem.divideScalar(columns));
      const belt = torso.localToWorld(point.set(0, TROLLINA_LOOK.hemDrapeGravity.anchorY, 0));
      const outward = hem.x - belt.x;
      assert.ok(roll ? -Math.sign(roll) * outward > .012 : Math.abs(outward) < .009);
      const toLamp = lamp.matrixWorld.clone().invert().multiply(torso.matrixWorld);
      const triangle = new THREE.Triangle();
      for (let i = 0; i < (skirtRows - 1) * columns * 6; i += 3) {
        for (const [j, corner] of [triangle.a, triangle.b, triangle.c].entries()) {
          corner.fromBufferAttribute(position, indices.getX(i + j)).applyMatrix4(toLamp);
        }
        assert.ok(!lamp.geometry.boundingBox.intersectsTriangle(triangle), `hem covers rear lamp at roll ${roll}`);
      }
    }
  } finally { rig.dispose(); }
});
