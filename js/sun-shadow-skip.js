// SF Spin-off: EUC Thrills — © 2026 VibezZzCoder — MIT.
// Far sun cascade every other frame, for the vendored cascaded sun shadow (three e27dfa95ae7f453b5d7a9a36ffdb563f7c9b529b,
// examples/jsm/lights/SunShadowNode.js, MIT © three.js authors; see vendor/three/LICENSE). Installed by sf-bootstrap.js
// next to the builder-retention fix (sun-shadow-retention.js); vendor/ is not edited.
import { AlwaysDepth, DoubleSide, Matrix4, Mesh, NeverDepth, MeshBasicNodeMaterial, PlaneGeometry, Scene, Vector3 } from 'three/webgpu';
import { SunShadowNode } from 'three/addons/lights/SunShadowNode.js';

// Far cascade every other frame (frame package, 2026-11-30; switch `?shadowskip=0|1`, default on for the Full world,
// off for the Light world). The two cascades cost about 2 ms of CPU each downtown at the owner's window size. On
// every other frame the far cascade (1) is not re-rendered: its tile keeps last frame's depths and its sampling
// matrix, frustum and camera are put back to the ones it was rendered with, so still shadows are sampled exactly as
// they were drawn (same snapped texel grid); only moving casters' far shadows update at 30 Hz. The near cascade is
// fitted and drawn every frame; its tile alone is cleared by a depth-only quad at the clear depth (renderer.clear()
// would wipe the whole atlas). A skip is refused, and the far cascade drawn as before, whenever the stale far map
// does not hold the current far slice of the view (its eight corners, inset by the filter footprint and the normal
// bias) or anything the fit depends on changed: view camera or its projection, splits, sun direction, map size.
const SKIP = new WeakMap(), _skipCorner = new Vector3(), _skipInverse = new Matrix4();
let skipEnabled = null, clearScene = null, clearMesh = null;
export const shadowSkipStats = { full: 0, skipped: 0, refused: 0 };
function skipWanted() {
  if (skipEnabled === null) {
    const flag = new URLSearchParams(globalThis.location?.search || '').get('shadowskip');
    skipEnabled = flag === '1' ? true : flag === '0' ? false : globalThis.NYC?.worldTier !== 'light';
    if (globalThis.NYC) globalThis.NYC.shadowSkip = { enabled: skipEnabled, stats: shadowSkipStats };
  }
  return skipEnabled;
}
// A depth-only quad over the whole near cascade box, 1 cm inside its far plane, depth test "always": in the near tile
// it writes the depth of that plane (as good as the clear value: nothing the cascade holds lies deeper).
function clearQuad(camera, renderer) {
  if (!clearScene) {
    const material = new MeshBasicNodeMaterial();
    material.name = 'SunShadowTileClear';
    // "always": the pinned backends map a requested function through ReversedDepthFuncs when the depth buffer is
    // reversed, and that table turns AlwaysDepth into NeverDepth (so NeverDepth comes out as always there)
    material.depthFunc = renderer.reversedDepthBuffer === true ? NeverDepth : AlwaysDepth;
    material.depthTest = true;
    material.depthWrite = true;
    material.colorWrite = false;
    material.side = DoubleSide;
    clearMesh = new Mesh(new PlaneGeometry(2, 2), material);
    clearMesh.frustumCulled = false;
    clearMesh.castShadow = true; // the shadow pass draws casters only
    clearMesh.name = 'Sun shadow tile clear';
    clearScene = new Scene();
    clearScene.add(clearMesh);
  }
  clearMesh.position.copy(camera.position);
  clearMesh.quaternion.copy(camera.quaternion);
  clearMesh.translateZ(-(camera.far - 0.01));
  clearMesh.scale.set((camera.right - camera.left) * 0.51, (camera.top - camera.bottom) * 0.51, 1);
  clearMesh.position.add(_skipCorner.set((camera.right + camera.left) / 2, (camera.top + camera.bottom) / 2, 0).applyQuaternion(camera.quaternion));
  clearScene.updateMatrixWorld(true);
  return clearScene;
}
function inputsOf(shadow, viewCamera, light) {
  const d0 = shadow._cascadeData[0], d1 = shadow._cascadeData[1], e = viewCamera.projectionMatrix.elements, l = light.matrixWorld.elements;
  return [d0.x, d0.y, d0.z, d1.x, d1.y, d1.z, shadow.mapSize.x, shadow.mapSize.y, shadow.radius, l[12], l[13], l[14],
    e[0], e[5], e[8], e[9], e[10], e[14]];
}
// Does the stale far camera hold every point of the current far slice at least as well as this frame's fresh fit?
// Per corner of the slice and per side of the cascade box, the stale distance to the side must reach the fresh one,
// capped at the filter footprint plus the normal bias (the fresh fit leaves its extreme corner right at its edge).
const _freshCorner = new Vector3(), _freshInverse = new Matrix4();
function staleCovers(shadow, state, viewCamera, fresh) {
  const d = shadow._cascadeData[1], near = viewCamera.near;
  if (!viewCamera.isPerspectiveCamera || !(near > 0)) return false;
  const zNear = viewCamera.reversedDepth ? 1 : (viewCamera.coordinateSystem === 2001 ? 0 : -1); // WebGPUCoordinateSystem
  const c = state.camera;
  const texel = (c.right - c.left) / (shadow.mapSize.x * state.viewportW);
  const cap = (Math.ceil(shadow.radius) + 2) * texel + shadow.normalBias + 0.05;
  _skipInverse.multiplyMatrices(state.inverse, viewCamera.matrixWorld);
  _freshInverse.multiplyMatrices(fresh.matrixWorldInverse, viewCamera.matrixWorld);
  const ok = (stale, freshSlack) => stale >= Math.min(freshSlack, cap) - 1e-6;
  // along the sun ray the box is not snapped (it follows the deepest corner continuously): there it is enough that the
  // stale range keeps at least half the fresh slack, so the corner stays strictly inside
  const okZ = (stale, freshSlack) => stale >= 0.5 * Math.min(freshSlack, cap);
  for (let i = 0; i < 4; i++) {
    const x = i === 0 || i === 1 ? 1 : -1, y = i === 0 || i === 3 ? 1 : -1;
    for (const depth of [d.x, d.y]) {
      _freshCorner.set(x, y, zNear).applyMatrix4(viewCamera.projectionMatrixInverse).multiplyScalar(depth / near);
      _skipCorner.copy(_freshCorner).applyMatrix4(_skipInverse);
      _freshCorner.applyMatrix4(_freshInverse);
      const s = _skipCorner, f = _freshCorner;
      const checks = [ok(s.x - c.left, f.x - fresh.left), ok(c.right - s.x, fresh.right - f.x),
        ok(s.y - c.bottom, f.y - fresh.bottom), ok(c.top - s.y, fresh.top - f.y),
        okZ(-s.z - c.near, -f.z - fresh.near), okZ(c.far + s.z, fresh.far + f.z)];
      if (checks.includes(false)) return false;
    }
  }
  return true;
}
// Put back the far cascade's camera, sampling matrix and frustum as they were when its tile was last drawn.
function restoreFar(shadow, state) {
  const far = shadow.getCamera(1), c = state.camera;
  far.left = c.left; far.right = c.right; far.top = c.top; far.bottom = c.bottom; far.near = c.near; far.far = c.far;
  far.position.copy(state.position); far.quaternion.copy(state.quaternion);
  far.projectionMatrix.copy(state.projection); far.projectionMatrixInverse.copy(state.projection).invert();
  far.matrix.compose(far.position, far.quaternion, far.scale); far.matrixWorld.copy(state.world);
  far.matrixWorldInverse.copy(state.inverse);
  shadow._matrices[1].copy(state.matrix);
  const planes = shadow._frustums[1].planes;
  for (let i = 0; i < 6; i++) planes[i].copy(state.planes[i]);
}
export function installFarCascadeSkip(proto = SunShadowNode.prototype) {
  if (proto._sfFarCascadeSkip) return false;
  proto._sfFarCascadeSkip = true;
  const renderAll = proto.renderShadow;
  proto.renderShadow = function (frame) {
    const { shadow, shadowMap, light } = this;
    if (!skipWanted() || shadow.getViewportCount() !== 2) return renderAll.call(this, frame);
    const { renderer, scene, camera } = frame;
    let state = SKIP.get(shadow);
    if (!state) SKIP.set(shadow, state = { view: null, inputs: null, skippedLast: true, warmed: false, refit: false, skipFrame: -1,
      camera: { left: 0, right: 0, top: 0, bottom: 0, near: 0, far: 0 }, inverse: new Matrix4(), world: new Matrix4(),
      projection: new Matrix4(), position: new Vector3(), quaternion: null, matrix: new Matrix4(), planes: null, viewportW: 1 });
    if (!state.refit) {
      // Other code refits the cascades too (the tree field's frustum union does, from the eye pass, which may run
      // after this shadow pass): in a skipped frame every refit must put the stale far cascade back, or the eye
      // samples the old far tile with a new matrix.
      const fit = shadow.updateMatrices;
      shadow.updateMatrices = function (l, viewCamera) {
        fit.call(this, l, viewCamera);
        if (state.skipFrame === renderer._nodes.nodeFrame.frameId && viewCamera === state.view) restoreFar(this, state);
      };
      state.refit = true;
    }
    shadow.updateMatrices(light, camera);
    const inputs = inputsOf(shadow, camera, light);
    let skip = !state.skippedLast && state.view === camera && state.inputs !== null &&
      inputs.every((v, i) => v === state.inputs[i]);
    if (skip && !staleCovers(shadow, state, camera, shadow.getCamera(1))) { skip = false; shadowSkipStats.refused++; }
    const far = shadow.getCamera(1);
    if (skip) { state.skipFrame = renderer._nodes.nodeFrame.frameId; restoreFar(shadow, state); }
    const tileWidth = shadow.mapSize.width, tileHeight = shadow.mapSize.height, extents = shadow.getFrameExtents();
    shadowMap.setSize(tileWidth * extents.x, tileHeight * extents.y);
    this._atlasSize.set(tileWidth * extents.x, tileHeight * extents.y);
    const sceneName = scene.name;
    scene.name = `Shadow Map [ ${light.name || 'ID: ' + light.id} ]`;
    renderer.autoClear = false;
    if (!skip) renderer.clear();
    for (let i = 0; i < 2; i++) {
      if (skip && i === 1) continue;
      const viewport = shadow.getViewport(i);
      shadowMap.viewport.set(tileWidth * viewport.x, shadowMap.height - tileHeight * (viewport.y + viewport.w),
        tileWidth * viewport.z, tileHeight * viewport.w);
      // the tile clear (also drawn once on the first full frame, before the title, so its pipeline is compiled there)
      if (i === 0 && (skip || !state.warmed)) { renderer.render(clearQuad(shadow.getCamera(0), renderer), shadow.getCamera(0)); state.warmed = true; }
      renderer.render(scene, shadow.getCamera(i));
    }
    scene.name = sceneName;
    if (skip) shadowSkipStats.skipped++;
    else {
      shadowSkipStats.full++;
      const c = state.camera;
      c.left = far.left; c.right = far.right; c.top = far.top; c.bottom = far.bottom; c.near = far.near; c.far = far.far;
      state.position.copy(far.position); state.quaternion = (state.quaternion || far.quaternion.clone()).copy(far.quaternion);
      state.projection.copy(far.projectionMatrix); state.world.copy(far.matrixWorld); state.inverse.copy(far.matrixWorldInverse);
      state.matrix.copy(shadow._matrices[1]);
      state.planes = shadow._frustums[1].planes.map((p, i) => (state.planes?.[i] || p.clone()).copy(p));
      state.viewportW = shadow.getViewport(1).z;
      state.view = camera; state.inputs = inputs;
    }
    state.skippedLast = skip;
  };
  return true;
}
