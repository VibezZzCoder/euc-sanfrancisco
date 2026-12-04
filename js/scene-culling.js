(function () {
// js/scene-culling.js
// Spatial culling for the island-wide static geometry. Most of Manhattan's street furniture and building massing is
// built as a handful of instanced meshes spanning the whole island (bounding spheres ~7 km across), which three.js can
// never cull: every frame the GPU transformed every lamp post, signal and facade box of the island three times (the
// view and both sun shadow cascades). This module, run once after the city is built (main.js):
// 1. Splits the instanced meshes of small props into spatial chunks, each culled by the view frustum and hidden beyond
//    the distance where its props shrink below a pixel or two (updateSceneCulling, every frame).
// 2. Gives the big static shadow casters (facade boxes, piers, viaducts...) position-only stand-ins cut into cells, on
//    a layer only the shadow cascade cameras render (they cull the cells outside the ~300 m the cascades cover); the
//    originals stop casting. The stand-ins share one material per face side, so a cell costs one draw.

const { THREE } = window.NYC;

const SHADOW_PROXY_LAYER = 3;
// Distance at which an instance of typical size s (m) is culled: about s / d * 1100 px tall on a 1300 px viewport
const CULL_PER_METRE = 1100;
const CULL_MIN = 300; // never closer: the shadow cascades reach ~300 m at street level
const CULL_MAX = 2000; // beyond this the props are kept at any distance
const PROXY_CELL = 500; // the far cascade spans ~400 m at street level: a cascade sees a few cells

const _m = new THREE.Matrix4();
const _wm = new THREE.Matrix4();
const _size = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();

const triangleCount = (geo) => (geo.index ? geo.index.count : geo.attributes.position.count) / 3;

// Typical size of an instance: sqrt(middle x largest of its extents), so thin poles count by their length and flat
// decals by their area. The 90th percentile, so the larger instances of a mesh set its cull distance.
function instanceSize(mesh) {
  const geo = mesh.geometry;
  if (!geo.boundingBox) geo.computeBoundingBox();
  geo.boundingBox.getSize(_size);
  const e = mesh.instanceMatrix.array;
  const n = mesh.count;
  const step = Math.max(1, Math.floor(n / 1024));
  const sizes = [];
  for (let i = 0; i < n; i += step) {
    const o = i * 16;
    const d = [
      Math.hypot(e[o], e[o + 1], e[o + 2]) * _size.x,
      Math.hypot(e[o + 4], e[o + 5], e[o + 6]) * _size.y,
      Math.hypot(e[o + 8], e[o + 9], e[o + 10]) * _size.z
    ].sort((p, q) => p - q);
    sizes.push(Math.sqrt(d[1] * d[2]));
  }
  sizes.sort((p, q) => p - q);
  return sizes[Math.floor(sizes.length * 0.9)] || 0;
}

function isStaticMesh(o) {
  return o.isMesh && !o.isSkinnedMesh && o.visible && o.frustumCulled !== false && !o.morphTargetInfluences && !o.userData.dynamicInstances;
}

function copyObjectState(dst, src) {
  dst.name = src.name;
  dst.castShadow = src.castShadow;
  dst.receiveShadow = src.receiveShadow;
  dst.renderOrder = src.renderOrder;
  dst.layers.mask = src.layers.mask;
  dst.visible = src.visible;
  dst.userData = { ...src.userData };
  dst.position.copy(src.position);
  dst.quaternion.copy(src.quaternion);
  dst.scale.copy(src.scale);
  dst.matrixAutoUpdate = src.matrixAutoUpdate;
  dst.matrix.copy(src.matrix);
  if (Object.prototype.hasOwnProperty.call(src, 'onBeforeRender')) dst.onBeforeRender = src.onBeforeRender;
  if (Object.prototype.hasOwnProperty.call(src, 'onAfterRender')) dst.onAfterRender = src.onAfterRender;
}

// One InstancedMesh per `cell` x `cell` m square of the instances' positions, sharing the source's vertex data and
// material (so the same shader pipeline) with its per-instance data split up
function chunkInstancedMesh(mesh, cell) {
  const n = mesh.count;
  const src = mesh.instanceMatrix.array;
  const cells = new Map();
  for (let i = 0; i < n; i++) {
    const key = Math.floor(src[i * 16 + 12] / cell) + ',' + Math.floor(src[i * 16 + 14] / cell);
    let ids = cells.get(key);
    if (!ids) cells.set(key, (ids = []));
    ids.push(i);
  }
  const geo0 = mesh.geometry;
  if (!geo0.boundingSphere) geo0.computeBoundingSphere();
  if (!geo0.boundingBox) geo0.computeBoundingBox();
  const attrs = Object.entries(geo0.attributes);
  const chunks = [];
  for (const ids of cells.values()) {
    const geo = new THREE.BufferGeometry();
    geo.setIndex(geo0.index);
    for (const [name, a] of attrs) {
      if (!a.isInstancedBufferAttribute) {
        geo.setAttribute(name, a);
        continue;
      }
      const s = a.itemSize;
      const arr = new a.array.constructor(ids.length * s);
      ids.forEach((id, j) => arr.set(a.array.subarray(id * s, id * s + s), j * s));
      geo.setAttribute(name, new THREE.InstancedBufferAttribute(arr, s, a.normalized, a.meshPerAttribute));
    }
    for (const g of geo0.groups) geo.addGroup(g.start, g.count, g.materialIndex);
    geo.setDrawRange(geo0.drawRange.start, geo0.drawRange.count);
    geo.boundingSphere = geo0.boundingSphere;
    geo.boundingBox = geo0.boundingBox;

    const chunk = new THREE.InstancedMesh(geo, mesh.material, ids.length);
    ids.forEach((id, j) => chunk.instanceMatrix.array.set(src.subarray(id * 16, id * 16 + 16), j * 16));
    if (mesh.instanceColor) {
      const c = mesh.instanceColor.array;
      const arr = new Float32Array(ids.length * 3);
      ids.forEach((id, j) => arr.set(c.subarray(id * 3, id * 3 + 3), j * 3));
      chunk.instanceColor = new THREE.InstancedBufferAttribute(arr, 3);
    }
    copyObjectState(chunk, mesh);
    chunk.computeBoundingSphere();
    chunks.push(chunk);
  }
  return chunks;
}

// A caster can stand in as bare positions only if its material neither moves its vertices nor cuts holes in it
function proxyableMaterial(mat) {
  return !!mat && !Array.isArray(mat) && !mat.transparent && !(mat.alphaTest > 0) && !mat.alphaMap &&
    !mat.positionNode && !mat.castShadowPositionNode && !mat.castShadowNode && !mat.alphaTestNode &&
    !mat.maskNode && !mat.maskShadowNode && !mat.depthNode && !mat.displacementMap;
}

// Only construction-static, position-only shadow stand-ins use this admission override. Keep geometry bounds
// untouched (shared attributes/spheres are also used by the originals). The renderer updates matrixWorld before
// calling intersectsFrustum; rebuild the world box per pass so later object/parent transforms cannot stale it.
function setShadowProxyBoxCulling(mesh) {
  const local = new THREE.Box3().setFromBufferAttribute(mesh.geometry.attributes.position);
  const transformMargin = (box, matrix) => {
    const x = Math.max(Math.abs(box.min.x), Math.abs(box.max.x));
    const y = Math.max(Math.abs(box.min.y), Math.abs(box.max.y));
    const z = Math.max(Math.abs(box.min.z), Math.abs(box.max.z));
    const e = matrix.elements;
    // Four Float32-operation epsilons plus 1 mm, including large terms that cancel near the world origin.
    return .001 + 2 ** -21 * Math.max(
      Math.abs(e[0]) * x + Math.abs(e[4]) * y + Math.abs(e[8]) * z + Math.abs(e[12]),
      Math.abs(e[1]) * x + Math.abs(e[5]) * y + Math.abs(e[9]) * z + Math.abs(e[13]),
      Math.abs(e[2]) * x + Math.abs(e[6]) * y + Math.abs(e[10]) * z + Math.abs(e[14]));
  };
  if (mesh.isInstancedMesh) {
    const base = local.clone(), instance = new THREE.Box3();
    local.makeEmpty();
    // Proxy instance transforms/count are immutable after this builder publishes them. Bound their uploaded
    // Float32 matrices, including arithmetic error in the instancing stage, independently of matrixWorld.
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, _m);
      local.union(instance.copy(base).applyMatrix4(_m).expandByScalar(transformMargin(base, _m)));
    }
  }
  const world = new THREE.Box3();
  mesh.intersectsFrustum = function (frustum) {
    if (typeof frustum.intersectsBox !== 'function') return THREE.Mesh.prototype.intersectsFrustum.call(this, frustum);
    world.copy(local).applyMatrix4(this.matrixWorld).expandByScalar(transformMargin(local, this.matrixWorld));
    return frustum.intersectsBox(world); // native Frustum and FrustumArray; no redundant sphere admission
  };
}

// Shadow-only pages (city-perf3, 2026-11-29). The position-only shadow stand-ins (this module's triangle cells and the
// core terrain's 8 m hill cells) were one draw per cell in each sun cascade. Stand-ins with the same parent, material,
// index use and render order now share one vertex (and 16-bit index) buffer per page, cells in serpentine 500 m order,
// each page at most 65,536 vertices; a page is drawn by run meshes, each a contiguous range of cells that pass exactly
// the stand-in's own box test (its existing intersectsFrustum) for the drawing camera. Depth-only: the shadow map
// cannot depend on submission order. Same bytes; the stand-ins leave the scene. Selection writes draw ranges only in
// onBeforeRender (see sf-waterfront-kit.js: a pass can collect between a page's onBeforeRender and its draw).
const PROXY_PAGE_VERTICES = 65536;
const EMPTY_GEOMETRY = new THREE.BufferGeometry();
const _runClip = new THREE.Matrix4(), _runFrustum = new THREE.Frustum();
function proxyRunPage(parent, members, tests, material, indexed) {
  const n = members.length;
  const first = new Uint32Array(n), count = new Uint32Array(n);
  let vertices = 0, items = 0;
  for (let k = 0; k < n; k++) {
    const g = members[k].geometry;
    first[k] = items; count[k] = indexed ? g.index.count : g.attributes.position.count;
    items += count[k]; vertices += g.attributes.position.count;
  }
  const pos = new Float32Array(vertices * 3), idx = indexed ? new Uint16Array(items) : null;
  const box = new THREE.Box3();
  for (let k = 0, v = 0; k < n; k++) {
    const g = members[k].geometry, nv = g.attributes.position.count;
    pos.set(g.attributes.position.array, v * 3);
    if (idx) { const src = g.index.array; for (let j = 0; j < src.length; j++) idx[first[k] + j] = src[j] + v; }
    if (!g.boundingBox) g.computeBoundingBox();
    box.union(g.boundingBox);
    v += nv;
  }
  const position = new THREE.BufferAttribute(pos, 3), index = idx ? new THREE.BufferAttribute(idx, 1) : null;
  return shadowRuns({ parent, members, tests, first, count, items, position, index, box, material,
    renderOrder: members[0].renderOrder, proxy: true });
}

// Shadow run meshes over a shared position (+ index) buffer: member k occupies items [first[k], first[k]+count[k])
// (index entries if indexed, else vertices). Used by the stand-in pages above and the caster banks below.
// With `eye`, the runs draw a material segment of a bank in the camera passes instead (all attributes, own material).
function shadowRuns({ parent, members, tests, first, count, items, position, index, box, material, renderOrder, proxy,
  eye = null }) {
  const n = members.length, maxRuns = Math.ceil(n / 2), sphere = box.getBoundingSphere(new THREE.Sphere());
  const wholeStart = first[0], wholeCount = first[n - 1] + count[n - 1] - first[0]; // members are contiguous
  const collect = new Uint32Array(maxRuns * 2), draw = new Uint32Array(maxRuns * 2), clip = new Float64Array(16);
  const page = { runs: 0, drawRuns: 0, camera: null, stamp: 0, drawStamp: -1 };
  const select = (frustum, out) => {
    let runs = 0, open = false;
    for (let k = 0; k < n; k++) {
      if (members[k].visible && tests[k].call(members[k], frustum)) {
        if (open) out[runs * 2 - 1] += count[k];
        else { out[runs * 2] = first[k]; out[runs * 2 + 1] = count[k]; runs++; open = true; }
      } else open = false;
    }
    return runs;
  };
  const meshes = [];
  let lead = null;
  for (let r = 0; r < maxRuns; r++) {
    const g = new THREE.BufferGeometry();
    if (eye) for (const [name, a] of Object.entries(eye.attributes)) g.setAttribute(name, a);
    else g.setAttribute('position', position);
    if (index) g.setIndex(index);
    g.boundingBox = box; g.boundingSphere = sphere;
    g.setDrawRange(wholeStart, r ? 0 : wholeCount);
    const mesh = new THREE.Mesh(g, material);
    mesh.name = proxy ? 'ShadowProxy' : parent.name + (eye ? ' • run' : ' • shadow bank');
    if (!eye) mesh.layers.set(SHADOW_PROXY_LAYER);
    mesh.castShadow = !eye;
    mesh.receiveShadow = eye ? eye.receiveShadow : false;
    mesh.renderOrder = renderOrder;
    if (proxy) mesh.userData.shadowProxy = true;
    if (r) mesh.userData.sharesPipelineWith = meshes[0];
    mesh.intersectsFrustum = r ? function () {
      return lead.frustumCulled !== false && lead.visible && r < page.runs; // warm-up: the lead draws the whole page
    } : function (frustum) {
      page.stamp++;
      page.runs = frustum instanceof THREE.FrustumArray ? 1 : select(frustum, collect);
      return page.runs > 0;
    };
    mesh.onBeforeRender = function (_renderer, _scene, camera) {
      if (lead.frustumCulled === false || camera.isArrayCamera) {
        page.camera = null; draw[0] = wholeStart; draw[1] = wholeCount; page.drawRuns = 1;
      } else {
        _runClip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        const e = _runClip.elements;
        let same = page.camera === camera && page.drawStamp === page.stamp;
        for (let k = 0; same && k < 16; k++) same = clip[k] === e[k];
        if (!same) {
          clip.set(e); page.camera = camera; page.drawStamp = page.stamp;
          _runFrustum.setFromProjectionMatrix(_runClip, camera.coordinateSystem, camera.reversedDepth);
          page.drawRuns = select(_runFrustum, draw);
        }
      }
      const range = this.geometry.drawRange;
      if (r < page.drawRuns) { range.start = draw[r * 2]; range.count = draw[r * 2 + 1]; this.count = 1; }
      else { range.start = 0; range.count = 0; this.count = 0; }
    };
    meshes.push(mesh);
    parent.add(mesh);
  }
  lead = meshes[0];
  lead.userData[proxy ? 'proxyRuns' : eye ? 'eyeRuns' : 'casterRuns'] = { members, runs: meshes, first, count, // tests read the layout back
    collected: () => Array.from({ length: page.runs }, (_, r) => [collect[r * 2], collect[r * 2 + 1]]) };
  return meshes;
}

function pageShadowProxies(scene) {
  const identity = new THREE.Matrix4(), banks = new Map(), centre = new THREE.Vector3();
  scene.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.userData.shadowProxy !== true || !o.castShadow || !o.visible ||
        !o.frustumCulled || o.layers.mask !== (1 << SHADOW_PROXY_LAYER) || !o.matrix.equals(identity) ||
        Array.isArray(o.material) || o.onBeforeRender !== THREE.Mesh.prototype.onBeforeRender) return;
    const g = o.geometry;
    if (Object.keys(g.attributes).join() !== 'position' || g.groups.length || g.drawRange.start !== 0 ||
        g.drawRange.count !== Infinity || (g.index && !(g.index.array instanceof Uint16Array)) ||
        !(g.attributes.position.array instanceof Float32Array)) return;
    if (!g.boundingSphere) g.computeBoundingSphere();
    centre.copy(g.boundingSphere.center).applyMatrix4(o.matrixWorld);
    const key = [o.parent.id, o.material.id, !!g.index, o.renderOrder].join('/');
    if (!banks.has(key)) banks.set(key, []);
    const list = banks.get(key);
    list.push({ mesh: o, order: list.length, iz: Math.floor(centre.z / PROXY_CELL), ix: Math.floor(centre.x / PROXY_CELL) });
  });
  let pages = 0;
  for (const list of banks.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.iz - b.iz || (a.iz & 1 ? b.ix - a.ix : a.ix - b.ix) || a.order - b.order);
    const indexed = !!list[0].mesh.geometry.index;
    for (let from = 0; from < list.length;) {
      let to = from, vertices = 0;
      while (to < list.length && (to === from || vertices + list[to].mesh.geometry.attributes.position.count <= PROXY_PAGE_VERTICES)) {
        vertices += list[to].mesh.geometry.attributes.position.count; to++;
      }
      const members = list.slice(from, to).map(e => e.mesh);
      if (members.length > 1 && (!indexed || vertices <= PROXY_PAGE_VERTICES)) {
        const parent = members[0].parent, tests = members.map(m => m.intersectsFrustum);
        proxyRunPage(parent, members, tests, members[0].material, indexed);
        // A stand-in's box test reads only its matrixWorld and the box it captured: its own arrays are garbage now.
        for (const m of members) { parent.remove(m); m.geometry.dispose(); m.geometry = EMPTY_GEOMETRY; }
        pages++;
      }
      from = to;
    }
  }
  return pages;
}

// Caster banks (city-perf3, 2026-11-29). Ordinary static meshes that cast with their own material were one draw each
// in each sun pass (the Ferry Building's seven materials, Grant Avenue's sign plates, the bridges' casters, portal
// walls). Casters under one parent with the same attribute layout, index type, face sides and render order now
// share their vertex (and rebased index) buffers, laid out along a Hilbert curve of their centres; each keeps its own
// material and draws its own range in the eye pass, exactly as before (same values, same order), and stops casting.
// The sun passes draw the bank by run meshes over contiguous casters that pass their own test (visible and
// Three's sphere test), with a position-only depth material on the shadow layer: depth-only, order-free. Same bytes;
// a 16-bit index stays 16-bit (banks split at 65,536 vertices). Only geometry owned by one mesh and attributes owned
// by one geometry are banked; anything with its own render hook, custom admission, groups, morphs, interleaved,
// dynamic or non-ordinary attributes, a draw range, or a material that moves vertices or cuts holes stays as it is.
const NEVER_DRAWN = () => false; // module level: a closure made in bankStaticCasters would keep its scope alive
const BANK_ROOTS = ['SFGround', 'SFLandmarks', 'SFBridges', 'ManhattanCityBlocks', 'SFStreetDetails', 'SFGradeSeparation'];
function hilbert64(x, z) {
  let ix = Math.max(0, Math.min(65535, Math.floor((x + 20000) / 64)));
  let iz = Math.max(0, Math.min(65535, Math.floor((z + 20000) / 64)));
  let d = 0;
  for (let s = 32768; s > 0; s >>= 1) {
    const rx = (ix & s) > 0 ? 1 : 0, rz = (iz & s) > 0 ? 1 : 0;
    d += s * s * ((3 * rx) ^ rz);
    if (rz === 0) { if (rx === 1) { ix = s - 1 - ix; iz = s - 1 - iz; } const t = ix; ix = iz; iz = t; }
  }
  return d;
}
// Shadow casters must not carry `alphaTest` (see createTreeMaterial in tsl-materials.js). The sun passes copy each
// caster's `alphaTest` onto the one shared shadow material; every switch between 0 and > 0 bumps that material's
// version, and three.js then re-hashes the node graph of every later caster's shadow render object, every frame
// (3 ms of CPU a frame near the Ferry Building with three such casters, 2026-12-01). This moves the test into nodes
// with the same result: the eye pass discards alpha <= a (`alphaTestNode`), the shadow pass discards where the alpha
// three.js computes for a shadow (map alpha times colour alpha) is <= a (`maskShadowNode`). Run once before compiling.
function nodeAlphaTestCasters(scene) {
  const { float, reference } = window.NYC.TSL;
  const done = new Set();
  scene.traverse(o => {
    if (!o.isMesh || !o.castShadow) return;
    for (const m of [].concat(o.material)) {
      if (!m?.isNodeMaterial || done.has(m) || !(m.alphaTest > 0) || m.alphaTestNode) continue;
      done.add(m);
      const a = m.alphaTest, hasMap = !!m.map?.isTexture, hasColor = !!m.colorNode?.isNode;
      if (hasMap || hasColor) {
        let alpha = hasMap ? reference('map', 'texture', m).a : null;
        if (hasColor) alpha = alpha ? alpha.mul(m.colorNode.a) : m.colorNode.a;
        const keep = alpha.greaterThan(a);
        m.maskShadowNode = m.maskShadowNode ? m.maskShadowNode.and(keep) : keep;
      }
      m.alphaTestNode = float(a);
      m.alphaTest = 0;
      m.needsUpdate = true;
    }
  });
  return done.size;
}
// Layers for the render walks (2026-12-01). three.js collects every visible layer-0 object in each sun cascade too
// (frustum test, page selection, render-list entry, sort) and only then skips the ones that do not cast: about 2,000
// objects per cascade by the end of the rework. Ordinary meshes that do not cast move to EYE_LAYER, which only the
// eye camera renders; banked members and kit parts that never submit anything themselves (`userData.neverDrawn`) move
// to NEVER_LAYER, which no camera renders (they keep their visibility and bounds: their pages read those). Nothing
// drawn changes. Run once before compiling; objects made later keep layer 0 (correct, just not trimmed). A mesh that
// starts to cast later must also get layer 0 back (`layers.enable(0)`); none does today.
const EYE_LAYER = 4, NEVER_LAYER = 5;
function splitRenderLayers(scene, eyeCameras) {
  for (const camera of eyeCameras) camera.layers.enable(EYE_LAYER);
  let eye = 0, never = 0;
  scene.traverse(o => {
    // Unculled objects stay (they cost the walks little), and so does the sky: the environment bake moves it into
    // its own scene and captures it with a layer-0 cube camera.
    if (!(o.isMesh || o.isLine || o.isPoints || o.isSprite) || o.layers.mask !== 1 || o.frustumCulled !== true ||
      o.isSkyMesh) return;
    if (o.userData.neverDrawn === true) { o.layers.set(NEVER_LAYER); never++; }
    else if (o.castShadow !== true) { o.layers.set(EYE_LAYER); eye++; }
  });
  return { eye, never };
}
function bankStaticCasters(scene) {
  const identity = new THREE.Matrix4(), centre = new THREE.Vector3();
  const geometryUsers = new Map(), attributeUsers = new Map();
  scene.traverse(o => {
    const g = o.geometry; if (!g) return;
    geometryUsers.set(g, (geometryUsers.get(g) || 0) + 1);
    if (geometryUsers.get(g) > 1) return;
    for (const a of [g.index, ...Object.values(g.attributes)]) if (a) attributeUsers.set(a, (attributeUsers.get(a) || 0) + 1);
  });
  const ordinaryAttribute = a => a.isBufferAttribute === true && !a.isInterleavedBufferAttribute && !a.isInstancedBufferAttribute &&
    !a.isStorageBufferAttribute && a.usage === THREE.StaticDrawUsage && ArrayBuffer.isView(a.array) && a.array.length > 0 &&
    attributeUsers.get(a) === 1 && !(a.updateRanges?.length);
  const banks = new Map();
  for (const name of BANK_ROOTS) scene.getObjectByName(name)?.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.isBatchedMesh || !o.visible || !o.frustumCulled ||
        o.layers.mask !== 1 || !o.matrix.equals(identity) || Array.isArray(o.material) ||
        (o.castShadow ? !proxyableMaterial(o.material) : o.material.transparent || o.material.alphaToCoverage) ||
        o.material.wireframe || !o.material.depthWrite || !o.material.depthTest || !o.material.visible || o.onBeforeRender !== THREE.Mesh.prototype.onBeforeRender ||
        o.onBeforeShadow !== THREE.Mesh.prototype.onBeforeShadow ||
        o.intersectsFrustum !== THREE.Mesh.prototype.intersectsFrustum || o.morphTargetInfluences || o.userData.dynamicInstances ||
        o.userData.sharesPipelineWith || o.count !== 1) return;
    const g = o.geometry;
    if (geometryUsers.get(g) !== 1 || g.isInstancedBufferGeometry || g.groups.length || Object.keys(g.morphAttributes).length ||
        g.drawRange.start !== 0 || g.drawRange.count !== Infinity || !g.attributes.position) return;
    const attrs = Object.entries(g.attributes);
    if (!attrs.every(([, a]) => ordinaryAttribute(a)) || (g.index && !ordinaryAttribute(g.index))) return;
    if (!g.boundingSphere) g.computeBoundingSphere();
    if (!g.boundingBox) g.computeBoundingBox();
    centre.copy(g.boundingSphere.center).applyMatrix4(o.matrixWorld);
    const layout = attrs.map(([k, a]) => [k, a.itemSize, a.normalized, a.array.constructor.name].join(':')).join('|');
    const key = [o.parent.id, o.castShadow, o.receiveShadow, o.material.side, o.material.shadowSide, o.renderOrder, layout,
      g.index ? g.index.array.constructor.name : 'none'].join('/');
    if (!banks.has(key)) banks.set(key, []);
    const list = banks.get(key);
    list.push({ mesh: o, order: list.length, curve: hilbert64(centre.x, centre.z) });
  });
  const depthMaterials = new Map();
  let made = 0, casters = 0, eyeRuns = 0;
  for (const list of banks.values()) {
    if (list.length < 2) continue;
    // Casters: laid out along the curve only, so the sun-pass runs stay long (a material-major layout split them: Market
    // gained shadow draws). Non-casters: banked only when a material is used by two or more members, laid out by
    // material then along the curve, and those materials get eye runs.
    const casts = list[0].mesh.castShadow, uses = new Map();
    for (const e of list) uses.set(e.mesh.material, (uses.get(e.mesh.material) || 0) + 1);
    const repeated = !casts && [...uses.values()].some(n => n > 1);
    if (!casts && !repeated) continue;
    list.sort((a, b) => (repeated ? a.mesh.material.id - b.mesh.material.id : 0) || a.curve - b.curve || a.order - b.order);
    const g0 = list[0].mesh.geometry, indexType = g0.index?.array.constructor;
    const limit = indexType === Uint16Array ? 65536 : Infinity;
    for (let from = 0; from < list.length;) {
      let to = from, vertices = 0;
      while (to < list.length && (to === from || vertices + list[to].mesh.geometry.attributes.position.count <= limit)) {
        vertices += list[to].mesh.geometry.attributes.position.count; to++;
      }
      const members = list.slice(from, to).map(e => e.mesh);
      from = to;
      if (members.length < 2 || vertices > limit) continue;
      const n = members.length, first = new Uint32Array(n), count = new Uint32Array(n);
      let items = 0;
      for (let k = 0; k < n; k++) {
        const g = members[k].geometry;
        first[k] = items; count[k] = g.index ? g.index.count : g.attributes.position.count; items += count[k];
      }
      const attributes = {};
      for (const [name, a] of Object.entries(g0.attributes)) {
        const data = new a.array.constructor(vertices * a.itemSize);
        let offset = 0;
        for (const m of members) { const src = m.geometry.attributes[name].array; data.set(src, offset); offset += src.length; }
        attributes[name] = new THREE.BufferAttribute(data, a.itemSize, a.normalized);
      }
      let index = null;
      if (indexType) {
        const data = new indexType(items);
        for (let k = 0, v = 0; k < n; k++) {
          const g = members[k].geometry, src = g.index.array;
          for (let j = 0; j < src.length; j++) data[first[k] + j] = src[j] + v;
          v += g.attributes.position.count;
        }
        index = new THREE.BufferAttribute(data, 1);
      }
      const box = new THREE.Box3();
      for (const m of members) {
        const g = m.geometry, own = g.boundingBox, sphere = g.boundingSphere;
        for (const [name, a] of Object.entries(attributes)) g.setAttribute(name, a);
        const k = members.indexOf(m);
        if (index) g.setIndex(index);
        g.setDrawRange(first[k], count[k]);
        g.boundingBox = own; g.boundingSphere = sphere; // a member's own bounds stay its culling bounds
        box.union(own);
        m.castShadow = false;
      }
      for (let a = 0; repeated && a < n;) {
        let b = a + 1;
        while (b < n && members[b].material === members[a].material) b++;
        if (b - a > 1) {
          const segment = members.slice(a, b), segmentBox = new THREE.Box3();
          for (const m of segment) segmentBox.union(m.geometry.boundingBox);
          const runs = shadowRuns({ parent: members[0].parent, members: segment, tests: segment.map(() => THREE.Mesh.prototype.intersectsFrustum),
            first: first.subarray(a, b), count: count.subarray(a, b), items, position: attributes.position, index, box: segmentBox,
            material: segment[0].material, renderOrder: segment[0].renderOrder, proxy: false,
            eye: { attributes, receiveShadow: segment[0].receiveShadow } });
          // the members keep their bounds and visibility for selection but no longer draw themselves
          for (const m of segment) { m.intersectsFrustum = NEVER_DRAWN; m.userData.neverDrawn = true; m.userData.sharesPipelineWith = runs[0]; }
          eyeRuns += runs.length > 0 ? 1 : 0;
        }
        a = b;
      }
      if (!casts) { made++; continue; }
      const source = members[0].material, side = `${source.side}:${source.shadowSide}`;
      if (!depthMaterials.has(side)) {
        const depth = new THREE.MeshBasicNodeMaterial({ side: source.side });
        depth.shadowSide = source.shadowSide;
        depthMaterials.set(side, depth);
      }
      const tests = members.map(() => THREE.Mesh.prototype.intersectsFrustum);
      shadowRuns({ parent: members[0].parent, members, tests, first, count, items, position: attributes.position, index,
        box, material: depthMaterials.get(side), renderOrder: members[0].renderOrder, proxy: false });
      made++; casters += n;
    }
  }
  // The run meshes keep closures made in this function (their tests), and with them this function's whole scope:
  // empty the construction maps, or every member's pre-bank attributes (with their arrays) stay alive for the session.
  geometryUsers.clear(); attributeUsers.clear(); banks.clear();
  return { banks: made, casters, eyeSegments: eyeRuns };
}

/**
 * Sets up the culling of the static city under `roots` (Object3Ds). `shadow` is the SunLightShadow whose cascade
 * cameras render the shadow stand-ins (none are made without it). Returns stats; the culling itself runs in
 * updateSceneCulling().
 */
function setupSceneCulling(scene, roots, shadow = null, { proxyPages = true } = {}) {
  scene.updateMatrixWorld(true);
  const stats = { chunkedMeshes: 0, chunks: 0, proxiedMeshes: 0, proxies: 0, proxyTriangles: 0 };
  const culled = [];

  // 1. Small props: chunked & distance culled
  const chunkable = [];
  for (const root of roots) {
    root.traverse((o) => {
      const distance = Number.isFinite(o.userData.detailDistance) ? o.userData.detailDistance : o.userData.landmarkDrawDistance;
      if (o.isMesh && Number.isFinite(distance)) {
        const bounds = o.isInstancedMesh ? o : o.geometry;
        if (!bounds.boundingSphere) bounds.computeBoundingSphere();
        const s = bounds.boundingSphere.clone().applyMatrix4(o.matrixWorld);
        culled.push({mesh:o, x:s.center.x, y:s.center.y, z:s.center.z, r:s.radius, d:distance});
        return;
      }
      if (!o.isInstancedMesh || !isStaticMesh(o) || o.count < 64 || o.count !== o.instanceMatrix.count) return;
      if (o.count * triangleCount(o.geometry) < 40000) return;
      if (!o.boundingSphere) o.computeBoundingSphere();
      if (o.boundingSphere.radius < 1500) return;
      chunkable.push(o);
    });
  }
  for (const mesh of chunkable) {
    // unlit (glowing) props, like signal lenses & lamp bulbs, read from much further away at night
    const glow = mesh.material.isMeshBasicNodeMaterial || mesh.material.type === 'MeshBasicNodeMaterial' ? 3 : 1;
    let cullDist = Math.max(CULL_MIN, instanceSize(mesh) * CULL_PER_METRE * glow);
    if (cullDist > CULL_MAX) cullDist = Infinity;
    const cell = Number.isFinite(cullDist) ? Math.min(600, Math.max(250, cullDist * 0.5)) : 0;
    if (!cell) continue; // big things (sidewalk slabs, light pools...) stay whole: chunking them would only add draws
    const parent = mesh.parent;
    const chunks = chunkInstancedMesh(mesh, cell);
    parent.remove(mesh);
    chunks.forEach((chunk, k) => {
      parent.add(chunk);
      // shader precompile: the first chunk compiles the pipeline every chunk of the mesh shares (main.js)
      if (k > 0) chunk.userData.sharesPipelineWith = chunks[0];
      chunk.updateMatrixWorld(true);
      const sphere = chunk.boundingSphere.clone().applyMatrix4(chunk.matrixWorld);
      culled.push({ mesh: chunk, x: sphere.center.x, y: sphere.center.y, z: sphere.center.z, r: sphere.radius, d: cullDist });
    });
    stats.chunkedMeshes++;
    stats.chunks += chunks.length;
  }

  // 2. Shadow stand-ins for the big static casters
  const cams = [];
  if (shadow && typeof shadow.getCamera === 'function') {
    const count = typeof shadow.getViewportCount === 'function' ? shadow.getViewportCount() : 2;
    for (let i = 0; i < count; i++) {
      const cam = shadow.getCamera(i);
      if (cam && cam.layers) cams.push(cam);
    }
  }
  if (cams.length) {
    const instancedBySig = new Map(); // geometry signature + face side -> { geometry, material, cells: Map(key -> [matrices]) }
    const triCells = new Map(); // face side -> Map(key -> number[] world positions)
    const proxyMaterials = new Map();
    const proxyMaterial = (side) => {
      let m = proxyMaterials.get(side);
      if (!m) {
        m = new THREE.MeshBasicNodeMaterial({ side: side.side, color: 0x000000 });
        m.shadowSide = side.shadowSide;
        m.name = 'ShadowProxy';
        proxyMaterials.set(side, m);
      }
      return m;
    };
    const sideKeys = new Map();
    const sideOf = (mat) => {
      const k = mat.side + ',' + mat.shadowSide;
      let s = sideKeys.get(k);
      if (!s) sideKeys.set(k, (s = { side: mat.side, shadowSide: mat.shadowSide }));
      return s;
    };
    const cellKey = (x, z) => Math.floor(x / PROXY_CELL) + ',' + Math.floor(z / PROXY_CELL);

    const sources = [];
    for (const root of roots) {
      root.traverse((o) => {
        if (Number.isFinite(o.userData.detailDistance)) return; // retain distance ownership for shadows too
        if (!o.castShadow || !isStaticMesh(o) || !proxyableMaterial(o.material)) return;
        if (o.isInstancedMesh && o.count !== o.instanceMatrix.count) return;
        const tris = triangleCount(o.geometry) * (o.isInstancedMesh ? o.count : 1);
        if (tris < 20000) return;
        let radius;
        if (o.isInstancedMesh) {
          if (!o.boundingSphere) o.computeBoundingSphere();
          radius = o.boundingSphere.radius;
        } else {
          if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
          radius = o.geometry.boundingSphere.radius * o.matrixWorld.getMaxScaleOnAxis();
        }
        if (radius > 600) sources.push(o);
      });
    }

    for (const o of sources) {
      const side = sideOf(o.material);
      const geo = o.geometry;
      if (o.isInstancedMesh) {
        const pos = geo.attributes.position;
        if (!geo.boundingBox) geo.computeBoundingBox();
        const bb = geo.boundingBox;
        const sig = [pos.count, geo.index ? geo.index.count : -1, bb.min.toArray().map((v) => v.toFixed(3)), bb.max.toArray().map((v) => v.toFixed(3)), side.side, side.shadowSide].join('|');
        let entry = instancedBySig.get(sig);
        if (!entry) {
          const g = new THREE.BufferGeometry();
          g.setIndex(geo.index);
          g.setAttribute('position', pos);
          entry = { geometry: g, material: proxyMaterial(side), cells: new Map() };
          instancedBySig.set(sig, entry);
        }
        const e = o.instanceMatrix.array;
        for (let i = 0; i < o.count; i++) {
          _wm.multiplyMatrices(o.matrixWorld, _m.fromArray(e, i * 16));
          const key = cellKey(_wm.elements[12], _wm.elements[14]);
          let list = entry.cells.get(key);
          if (!list) entry.cells.set(key, (list = []));
          list.push(..._wm.elements);
        }
      } else {
        let bySide = triCells.get(side);
        if (!bySide) triCells.set(side, (bySide = new Map()));
        const pos = geo.attributes.position;
        const idx = geo.index;
        const start = geo.drawRange.start;
        const end = Math.min(idx ? idx.count : pos.count, start + geo.drawRange.count);
        for (let t = start; t + 2 < end; t += 3) {
          const i0 = idx ? idx.getX(t) : t;
          const i1 = idx ? idx.getX(t + 1) : t + 1;
          const i2 = idx ? idx.getX(t + 2) : t + 2;
          _a.fromBufferAttribute(pos, i0).applyMatrix4(o.matrixWorld);
          _b.fromBufferAttribute(pos, i1).applyMatrix4(o.matrixWorld);
          _c.fromBufferAttribute(pos, i2).applyMatrix4(o.matrixWorld);
          const key = cellKey((_a.x + _b.x + _c.x) / 3, (_a.z + _b.z + _c.z) / 3);
          let list = bySide.get(key);
          if (!list) bySide.set(key, (list = []));
          list.push(_a.x, _a.y, _a.z, _b.x, _b.y, _b.z, _c.x, _c.y, _c.z);
        }
      }
      o.castShadow = false;
      stats.proxiedMeshes++;
    }

    const firstProxy = new Map(); // material + kind -> the stand-in that compiles their shared pipeline
    const addProxy = (mesh, tris) => {
      mesh.name = 'ShadowProxy';
      mesh.layers.set(SHADOW_PROXY_LAYER);
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      mesh.frustumCulled = true;
      mesh.userData.shadowProxy = true;
      setShadowProxyBoxCulling(mesh);
      const kind = mesh.material.uuid + (mesh.isInstancedMesh ? ':i' : ':m');
      if (firstProxy.has(kind)) mesh.userData.sharesPipelineWith = firstProxy.get(kind);
      else firstProxy.set(kind, mesh);
      scene.add(mesh);
      stats.proxies++;
      stats.proxyTriangles += tris;
    };
    for (const entry of instancedBySig.values()) {
      const tris = triangleCount(entry.geometry);
      for (const list of entry.cells.values()) {
        const n = list.length / 16;
        const mesh = new THREE.InstancedMesh(entry.geometry, entry.material, n);
        mesh.instanceMatrix.array.set(list);
        mesh.computeBoundingSphere();
        addProxy(mesh, tris * n);
      }
    }
    for (const [side, bySide] of triCells) {
      for (const list of bySide.values()) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(list, 3));
        g.computeBoundingSphere();
        addProxy(new THREE.Mesh(g, proxyMaterial(side)), list.length / 9);
      }
    }
    for (const cam of cams) cam.layers.enable(SHADOW_PROXY_LAYER);
    if (proxyPages) stats.proxyPages = pageShadowProxies(scene); // tests pass false to inspect the stand-ins themselves
  }

  state.culled = culled;
  return stats;
}

const state = { culled: [] };

// Per frame (after the warm-up frame, which must see everything): hide the chunks beyond their cull distance
function updateSceneCulling(cameraPosition) {
  const { x, y, z } = cameraPosition;
  const palace=window.NYC.palaceDetail;
  if(palace){
    const near=(x+4081.4)**2+(z+1575.7)**2+y*y < 600**2;
    if(near!==palace.activeNear){
      palace.activeNear=near;
      for(const mesh of palace.near)mesh.visible=near;
      for(const mesh of palace.far)mesh.visible=!near;
    }
  }
  for (const c of state.culled) {
    const dx = c.x - x;
    const dy = c.y - y;
    const dz = c.z - z;
    c.mesh.visible = Math.sqrt(dx * dx + dy * dy + dz * dz) - c.r < c.d;
  }
}

Object.assign(window.NYC, { setupSceneCulling, updateSceneCulling, bankStaticCasters, nodeAlphaTestCasters, splitRenderLayers, SHADOW_PROXY_LAYER, EYE_LAYER, NEVER_LAYER });
})();
