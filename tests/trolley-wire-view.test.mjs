// Full trolley wire runs are compacted to what the camera sees (js/sf-street-details.js wireView). With no run in
// view the mesh must submit no draw at all: an indexed draw of zero made WebGPU warn "Draw with an index count of 0"
// on every outer-city frame (found by the outer-traffic package on euc@25e40e6, with and without its bubble).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import vm from 'node:vm';

const aliases = { 'three/webgpu': 'three.webgpu.js', 'three/tsl': 'three.tsl.js' };
registerHooks({ resolve(id, context, next) {
  return aliases[id] ? { url: new URL(`../vendor/three/build/${aliases[id]}`, import.meta.url).href, shortCircuit: true } : next(id, context);
} });
const THREE = await import('three/webgpu');
const city = { THREE, Addons: { mergeGeometries: () => null }, TSL: {} };
const context = vm.createContext({ window: { NYC: city }, Math, Float32Array, Uint32Array, Array, Object });
vm.runInContext(readFileSync(new URL('../js/sf-street-details.js', import.meta.url), 'utf8'), context);

function wires() {
  // two 10 m ribbons (four vertices each) near the origin, 5.6 m up
  const positions = new Float32Array(2 * 12), index = new Uint32Array(2 * 6);
  for (let s = 0; s < 2; s++) {
    const z = s * 10;
    positions.set([0, 5.6, z, 0.02, 5.6, z, 0, 5.6, z + 10, 0.02, 5.6, z + 10], s * 12);
    index.set([0, 2, 1, 1, 2, 3].map((v) => v + s * 4), s * 6);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  return new THREE.Mesh(geo, new THREE.MeshBasicNodeMaterial());
}
const renderer = { getRenderTarget: () => null, domElement: { height: 900 } };
function cameraAt(x, z, lookX, lookZ) {
  const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.3, 3000);
  camera.position.set(x, 2, z); camera.lookAt(lookX, 2, lookZ); camera.updateMatrixWorld(true);
  return camera;
}

test('wire runs out of view submit no draw; back in view they draw again', () => {
  const mesh = wires();
  const view = context.window.NYC.buildSFStreetDetails.wireRunView(mesh);
  view(renderer, cameraAt(5000, 5000, 6000, 6000));
  assert.equal(mesh.geometry.drawRange.count, 0);
  assert.equal(mesh.count, 0, 'an empty selection still had an instance to draw');
  view(renderer, cameraAt(0, -40, 0, 0));
  assert.equal(mesh.geometry.drawRange.count, 12);
  assert.equal(mesh.count, 1);
});
