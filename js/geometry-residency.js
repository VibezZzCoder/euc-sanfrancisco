// SF Spin-off: EUC Thrills — © 2026 VibezZzCoder — MIT.
// Phone memory: release the CPU copy of construction-static geometry once its GPU buffer exists.
//
// Three keeps every BufferAttribute's typed array after upload. For meshes whose vertices never change after the
// city is built, that copy (~290 MB in SF) is dead weight, and iOS counts it toward the tab's memory limit together
// with the GPU copy. This uploads each eligible attribute through the renderer's own attribute owner (the same call a
// first render makes), then swaps its array for an empty array of the same type. Count, item size, usage, version
// and precomputed bounds are kept, so draw ranges, vertex formats and culling are unchanged, and a static attribute
// is never uploaded again (three re-uploads only on a version bump or dynamic usage).
//
// Legacy eager helper below. The upload-aware owner also admits immutable regional LODs, but NEVER core TerrainTile.
// Only explicitly named static roots qualify. Never pass core terrain tiles, actors, the rider,
// instanced or interleaved data, storage buffers, or any attribute that runtime code edits (e.g. the road-marking
// index, rewritten by ordered paint culling). Physics never reads drawn geometry.

const STATIC_DRAW = 35044; // THREE.StaticDrawUsage
const VERTEX = 1, INDEX = 2; // three AttributeType (vendored e27dfa9)
const OWNERS = new WeakMap();

function releasable(attribute) {
  return attribute?.isBufferAttribute === true && attribute.isInterleavedBufferAttribute !== true
    && attribute.isInstancedBufferAttribute !== true && attribute.isStorageBufferAttribute !== true
    && attribute.usage === STATIC_DRAW && ArrayBuffer.isView(attribute.array) && attribute.array.length > 0;
}

/**
 * @param renderer initialized WebGPURenderer (either backend)
 * @param meshes iterable of { mesh, keepIndex } for construction-static meshes
 * @returns {{ attributes: number, bytes: number }}
 */
export function releaseStaticGeometryCopies(renderer, meshes) {
  const owner = renderer._attributes;
  const stats = { attributes: 0, bytes: 0 };
  if (!owner || typeof owner.update !== 'function') return stats;
  const done = new Set();
  const release = (attribute, type) => {
    if (done.has(attribute) || !releasable(attribute)) return;
    done.add(attribute);
    owner.update(attribute, type); // creates the GPU buffer now (no-op if already uploaded at this version)
    stats.attributes++; stats.bytes += attribute.array.byteLength;
    attribute.array = new attribute.array.constructor(0);
  };
  for (const { mesh, keepIndex = false } of meshes) {
    const geometry = mesh.geometry;
    if (!geometry?.isBufferGeometry || mesh.isSkinnedMesh || mesh.isInstancedMesh || mesh.isBatchedMesh) continue;
    // Bounds are computed from the CPU copy; frustum culling must never need to recompute them.
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    for (const attribute of Object.values(geometry.attributes)) release(attribute, VERTEX);
    if (geometry.index && !keepIndex) release(geometry.index, INDEX);
  }
  return stats;
}

/** Construction-static meshes of the SF scene, by explicit root/name. */
export function staticSfMeshes(scene) {
  const out = [];
  const add = (root, filter = () => true, keepIndex = false) => {
    root?.traverse(object => { if (object.isMesh && filter(object)) out.push({ mesh: object, keepIndex }); });
  };
  for (const name of ['SFGround', 'SFLandmarks', 'SFBridges', 'ManhattanCityBlocks', 'SFStreetDetails', 'SFGradeSeparation']) {
    add(scene.getObjectByName(name));
  }
  for (const child of scene.children) if (child.name.startsWith('SFSkatepark:')) add(child);
  add(scene.getObjectByName('SFRegion'), object => object.name === 'SFHorizonTerrain'); // far tiles never change LOD
  // Ordered paint culling rewrites the index every few frames; its vertex attributes are static.
  for (const child of scene.children) if (child.name === 'RoadMarkings') out.push({ mesh: child, keepIndex: true });
  return out;
}

// Geometry-level opt-in, not flags on potentially shared attributes. region.js sets this on every newly built
// immutable tile (including deferred variants), with an exact CPU rebuild recipe that owns no output arrays.
const REGION_REBUILD = 'sfTerrainCpuRebuild';
const STATIC_GEOMETRY = 'sfStaticGeometry';

function ordinary(mesh) {
  const g = mesh?.geometry;
  return mesh?.isMesh === true && g?.isBufferGeometry === true && !mesh.isInstancedMesh && !mesh.isSkinnedMesh
    && !mesh.isBatchedMesh && !g.isInstancedBufferGeometry && !mesh.userData?.dynamicInstances
    && !mesh.morphTargetInfluences && mesh.name !== 'TerrainTile'
    && !Object.values(g.attributes).some(a => a.isInstancedBufferAttribute || a.isInterleavedBufferAttribute
      || a.isStorageBufferAttribute || a.isStorageInstancedBufferAttribute)
    && !(Array.isArray(mesh.material) ? mesh.material : [mesh.material]).some(m => m?.wireframe);
}

/**
 * Opt-in for a site builder: flag every ordinary (non-instanced) mesh geometry under `root` as construction-static
 * (`userData.sfStaticGeometry`), bounds computed first. Only for geometry that nothing rewrites, re-LODs from its
 * CPU copy, merges or reads back after the city is built. Dynamic/stream-usage attributes (e.g. an index rewritten
 * at the draw) are never released by the owner, so a geometry whose only rewritten part is such an index qualifies.
 * Returns the number of geometries flagged.
 */
export function markStaticGeometry(root) {
  let n = 0;
  root?.traverse(mesh => {
    if (!mesh.isMesh || mesh.isInstancedMesh || mesh.isSkinnedMesh || mesh.isBatchedMesh) return;
    const g = mesh.geometry;
    if (!g?.isBufferGeometry || g.isInstancedBufferGeometry || g.attributes.position?.array.length === 0) return;
    if (!g.boundingSphere) g.computeBoundingSphere();
    if (!g.boundingBox) g.computeBoundingBox();
    g.userData[STATIC_GEOMETRY] = true; n++;
  });
  return n;
}

/**
 * Phone memory: drop the 2D backing store of every canvas texture in the built scene once the GPU has it.
 * Site builders paint signs, plaques and ground atlases into canvases once and never redraw them; WebKit counts
 * each canvas backing (width × height × 4 bytes) toward the tab's memory. The canvas is shrunk to 1×1 in a
 * microtask after its last known texture's first upload (pinned Three reads the image size for accounting right
 * after onUpdate). A texture is never uploaded again unless its version changes, so the GPU copy stays as drawn.
 * Opt out with texture.userData.sfLiveCanvas = true for a canvas that is redrawn later (none is today). Textures
 * first created after this call are not seen. `?geocopies=keep` keeps every canvas.
 */
// Light (phone) world: large canvases (both sides at least 256 px, at least 512×256) are drawn at half size before
// their first upload, a quarter of the texture bytes. Those are ground and atlas paintings (Twin Peaks, the Presidio
// banks, the Palace lagoon, the Wharf's crab wheel, the Golden Gate detail); signs and plaques are smaller and keep
// their size, so their lettering is unchanged. A canvas whose texture is already uploaded, or that is live, is left, as
// is one whose texture opts out with `userData.sfKeepResolution` (the crab wheel's lettering, Twin Peaks' lane lines).
const HALVE_MIN_SIDE = 256, HALVE_MIN_AREA = 512 * 256;
function halveBeforeUpload(canvas, entry) {
  if ([...entry.textures].some(t => t.userData?.sfKeepResolution === true)) return false;
  if (canvas.width < HALVE_MIN_SIDE || canvas.height < HALVE_MIN_SIDE || canvas.width * canvas.height < HALVE_MIN_AREA) return false;
  const copy = document.createElement('canvas');
  copy.width = canvas.width; copy.height = canvas.height;
  const from = copy.getContext('2d'), to = canvas.getContext('2d');
  if (!from || !to) return false; // a canvas owned by another context kind stays as it is
  from.drawImage(canvas, 0, 0);
  canvas.width >>= 1; canvas.height >>= 1; // clears the canvas and its state
  to.imageSmoothingEnabled = true; to.imageSmoothingQuality = 'high';
  to.drawImage(copy, 0, 0, canvas.width, canvas.height);
  copy.width = copy.height = 1;
  for (const t of entry.textures) t.needsUpdate = true;
  return true;
}

/**
 * Start-up: upload the canvas textures of everything visible in the built scene now, while the GPU process is idle,
 * instead of during shader compilation. A canvas copy waits for the GPU process; behind the bulk geometry upload and
 * the pipeline compiles it waited 2.2 s in all (one 512 × 512 canvas 0.64 s). Same textures, same contents, same
 * frame; the shader compilation then finds them uploaded. Call after `releaseUploadedCanvases` (the Light world halves
 * large canvases before their first upload) and before the static geometry upload. Live canvases are left to their
 * first use. Returns the number of textures uploaded.
 */
export function uploadVisibleCanvasTextures(renderer, scene) {
  const textures = renderer._textures;
  if (typeof textures?.has !== 'function' || typeof HTMLCanvasElement === 'undefined') return 0;
  const found = new Set(), seenNodes = new Set();
  const visitTexture = t => {
    if (t?.isTexture && t.image instanceof HTMLCanvasElement && t.image.width * t.image.height > 1
      && t.userData?.sfLiveCanvas !== true && !t.isRenderTargetTexture && !t.isVideoTexture) found.add(t);
  };
  const visitNode = (node, depth) => {
    if (!node || typeof node !== 'object' || depth > 48 || seenNodes.has(node)) return;
    seenNodes.add(node);
    if (node.isTexture) { visitTexture(node); return; }
    if (node.isNode !== true && !Array.isArray(node)) return;
    for (const key of Object.keys(node)) if (key !== 'parent') visitNode(node[key], depth + 1);
  };
  scene.traverseVisible(object => {
    for (const material of Array.isArray(object.material) ? object.material : object.material ? [object.material] : []) {
      for (const key of Object.keys(material)) {
        const v = material[key];
        if (v?.isTexture) visitTexture(v); else if (v?.isNode) visitNode(v, 0);
      }
    }
  });
  seenNodes.clear();
  let n = 0;
  for (const t of found) {
    const data = textures.has(t) ? textures.get(t) : null;
    if (t.version === 0 || (data?.initialized === true && data.version === t.version)) continue;
    renderer.initTexture(t); n++;
  }
  return n;
}

export function releaseUploadedCanvases(renderer, scene, { search = globalThis.location?.search || '', light = false } = {}) {
  const stats = { canvases: 0, bytes: 0, halved: 0 };
  const textures = renderer._textures;
  if (new URLSearchParams(search).get('geocopies') === 'keep' || typeof textures?.has !== 'function'
    || typeof HTMLCanvasElement === 'undefined') return stats;
  const byCanvas = new Map(), seenNodes = new Set();
  const visitTexture = t => {
    const image = t?.image;
    if (!t?.isTexture || !(image instanceof HTMLCanvasElement) || image.width * image.height <= 1) return;
    let entry = byCanvas.get(image);
    if (!entry) byCanvas.set(image, entry = { textures: new Set(), live: false });
    entry.textures.add(t);
    if (t.userData?.sfLiveCanvas === true || t.isVideoTexture || t.isRenderTargetTexture) entry.live = true;
  };
  const visitNode = (node, depth) => { // TSL graphs: texture(...) nodes keep their texture in .value
    if (!node || typeof node !== 'object' || depth > 48 || seenNodes.has(node)) return;
    seenNodes.add(node);
    if (node.isTexture) { visitTexture(node); return; }
    if (node.isNode !== true && !Array.isArray(node)) return;
    for (const key of Object.keys(node)) if (key !== 'parent') visitNode(node[key], depth + 1);
  };
  scene.traverse(object => {
    for (const material of Array.isArray(object.material) ? object.material : object.material ? [object.material] : []) {
      for (const key of Object.keys(material)) {
        const v = material[key];
        if (v?.isTexture) visitTexture(v); else if (v?.isNode) visitNode(v, 0);
      }
    }
  });
  // The onUpdate wrappers below share this scope: never let them keep the walk's visited set alive.
  seenNodes.clear();
  const uploaded = t => {
    if (!textures.has(t)) return false;
    const data = textures.get(t);
    return data.initialized === true && data.isDefaultTexture === false && data.version === t.version;
  };
  for (const [canvas, entry] of byCanvas) {
    if (entry.live) continue;
    if (light && ![...entry.textures].some(uploaded) && halveBeforeUpload(canvas, entry)) stats.halved++;
    const pending = new Set([...entry.textures].filter(t => !uploaded(t)));
    const bytes = canvas.width * canvas.height * 4;
    const shrink = () => queueMicrotask(() => {
      // Only if no known texture asked for a new upload meanwhile.
      if ([...entry.textures].every(uploaded)) { canvas.width = canvas.height = 1; stats.canvases++; stats.bytes += bytes; }
    });
    if (!pending.size) { shrink(); continue; }
    for (const t of pending) {
      const previous = t.onUpdate;
      t.onUpdate = function (texture) {
        if (t.onUpdate === wrapper) t.onUpdate = previous ?? null;
        previous?.call(this, texture);
        pending.delete(t);
        if (!pending.size) shrink();
      };
      const wrapper = t.onUpdate;
    }
  }
  byCanvas.clear();
  return stats;
}

/** Extra construction-static ordinary meshes. Core terrain tiles and all instance/storage data stay CPU-owned. */
function additionalSfMeshes(scene) {
  const out = [];
  scene.traverse(mesh => {
    if (!ordinary(mesh)) return;
    const g = mesh.geometry, name = mesh.name;
    if (typeof g.userData?.[REGION_REBUILD] === 'function' || g.userData?.[STATIC_GEOMETRY] === true
      || name === 'SFRegionGroundChunk' || (name === 'ShadowProxy' && mesh.userData?.shadowProxy === true)) out.push({ mesh });
  });
  return out;
}

/**
 * The compact form of one Float32 `normal` (×3, values within ±1) or `color` (×3/×4, values within 0..1) attribute:
 * a new normalized Int16 ×4 / Uint16 ×4 attribute (packLightVertexFormats below; the caller checks the ranges).
 * Always four components (8-byte stride): Metal (iOS WebGL2 through ANGLE, and WebGPU) requires vertex strides that
 * are multiples of 4 bytes, so a 6-byte Int16x3 would be converted into a padded copy kept beside the original (more
 * memory than Float32). WebGPU in three pads to 4 anyway. Normal w = 0 (unused, read as .xyz); a 3-component colour
 * gets alpha 65535 = exactly 1.0, the implicit alpha of a 3-component colour.
 */
export function compactVertexAttribute(name, a, BufferAttribute) {
  const src = a.array, count = a.count, from = a.itemSize;
  let out;
  if (name === 'normal') {
    out = new Int16Array(count * 4);
    for (let v = 0; v < count; v++) for (let k = 0; k < 3; k++) {
      const q = Math.round(src[v * 3 + k] * 32767); out[v * 4 + k] = q > 32767 ? 32767 : q < -32767 ? -32767 : q;
    }
  } else {
    out = new Uint16Array(count * 4);
    for (let v = 0; v < count; v++) {
      for (let k = 0; k < from; k++) out[v * 4 + k] = Math.round(src[v * from + k] * 65535);
      if (from === 3) out[v * 4 + 3] = 65535;
    }
  }
  // The base class: a Float32BufferAttribute's constructor would turn the array back into Float32.
  const fresh = new BufferAttribute(out, 4, true);
  fresh.name = a.name; fresh.usage = a.usage;
  return fresh;
}

/**
 * Light (phone) world only: compact vertex formats for construction-static geometry, before anything is uploaded.
 * `normal` (Float32 ×3, every value within ±1) becomes normalized Int16 ×4 (snorm16x4, w = 0), `color` (Float32 ×3/×4,
 * every value within 0..1) normalized Uint16 ×4 (unorm16x4, alpha 1.0 when it had none): 12 -> 8 bytes a vertex on
 * both backends (16 -> 8 for an RGBA colour). Shaders see the same float vectors (three declares normalized
 * attributes as floats and reads .xyz / .rgb); the stored value moves by at most 1/65534 (normals) or 1/131070
 * (colours), far below lighting precision. 8-bit colours were not used: banding in dark linear colours at night.
 *
 * Candidates are exactly the geometries the residency owner later releases (static roots, flagged sfStaticGeometry,
 * ground chunks, shadow proxies), never a regional geometry with a rebuild recipe (its restore must reproduce the
 * same array type), never an attribute also used by a mesh outside that set (instanced sources, terrain tiles,
 * actors) or already uploaded. Attributes are REPLACED on the geometries that use them (one new attribute per old one,
 * so sharing among candidates is kept), never mutated in place: an off-scene template that shares an attribute keeps
 * its Float32 copy, so geometry built from it later keeps the format its pipelines were compiled for.
 * Run once, after caster banks/pages/kit pages are built and before releaseStaticGeometryCopies (the pre-compile upload
 * boundary): every converted format is compiled in the warm-up, nothing after the title. Full never calls it.
 * Returns per-attribute-name counts and Float32 bytes replaced.
 */
export function packLightVertexFormats(renderer, scene, BufferAttribute, { normals = true, colors = true } = {}) {
  const stats = { normal: { attributes: 0, bytes: 0, saved: 0 }, color: { attributes: 0, bytes: 0, saved: 0 }, skipped: 0 };
  const backend = renderer?.backend;
  const candidates = new Set();
  for (const { mesh } of [...staticSfMeshes(scene), ...additionalSfMeshes(scene)]) {
    if (ordinary(mesh) && typeof mesh.geometry.userData?.[REGION_REBUILD] !== 'function') candidates.add(mesh.geometry);
  }
  const users = new Map(); // attribute -> Set of geometries in the scene that use it
  scene.traverse(object => {
    const g = object.geometry;
    if (!g?.isBufferGeometry) return;
    for (const a of Object.values(g.attributes || {})) { let s = users.get(a); if (!s) users.set(a, s = new Set()); s.add(g); }
  });
  const target = { normal: normals, color: colors };
  const done = new Map(); // old attribute -> new attribute (or null when refused)
  const convert = (name, a) => {
    if (done.has(a)) return done.get(a);
    let fresh = null;
    const ok = a?.isBufferAttribute === true && !a.isInterleavedBufferAttribute && !a.isInstancedBufferAttribute
      && !a.isStorageBufferAttribute && a.usage === STATIC_DRAW && a.array instanceof Float32Array && a.array.length > 0
      && a.normalized !== true && a.updateRanges.length === 0 && !(backend?.has?.(a))
      && (name === 'normal' ? a.itemSize === 3 : a.itemSize === 3 || a.itemSize === 4)
      && [...users.get(a)].every(g => candidates.has(g));
    if (ok) {
      const src = a.array, n = src.length;
      let inRange = true;
      if (name === 'normal') { for (let i = 0; i < n; i++) { const v = src[i]; if (!(v >= -1.0001 && v <= 1.0001)) { inRange = false; break; } } }
      else { for (let i = 0; i < n; i++) { const v = src[i]; if (!(v >= 0 && v <= 1)) { inRange = false; break; } } }
      if (inRange) {
        fresh = compactVertexAttribute(name, a, BufferAttribute);
        const s = stats[name]; s.attributes++; s.bytes += src.byteLength; s.saved += src.byteLength - fresh.array.byteLength;
      }
    }
    if (!fresh) stats.skipped++;
    done.set(a, fresh);
    return fresh;
  };
  for (const g of candidates) for (const name of ['normal', 'color']) {
    if (!target[name]) continue;
    const a = g.attributes[name];
    if (!a) continue;
    const fresh = convert(name, a);
    if (fresh) g.setAttribute(name, fresh);
  }
  done.clear(); users.clear();
  return stats;
}

/**
 * Install after scene construction/culling (and the existing static bulk release, if used). No GPU work here;
 * already emptied attributes are ineligible. Additional/regional candidates wait for their native consumption.
 * Pinned e27dfa9: Geometries.updateForRender uploads attributes before layouts/bindings/draw; Attributes.update
 * returns only after backend creation AND Info accounting. We empty only successfully uploaded ordinary attributes
 * after the outer geometry update returns. Array type/BYTES_PER_ELEMENT, attribute count and native buffer size stay
 * intact. Storage bindings read CPU byteLength, so storage/instance/interleaved attributes are never admitted.
 *
 * Discovery is construction-only. Later regional geometries (rebuild recipe) and later geometries flagged
 * sfStaticGeometry self-identify at their first native submission.
 * Weak ownership only: no Set of historical geometries/arrays, per-frame scene walk, polling, or eager upload.
 * dispose() is TERMINAL, after render/compile readers drain; it restores only methods still owned by this instance.
 * Cached regional buffers can be regenerated after native deletion. Other immutable buffers reject unexpected
 * deletion/mutation before a zero upload; their owner must rebuild the world (the host treats device loss as terminal).
 */
export function installSfGeometryResidency(renderer, scene, { search = globalThis.location?.search || '' } = {}) {
  const stats = { attributes: 0, bytes: 0, rebuilds: 0, restoredBytes: 0 };
  const noop = { stats, dispose() {} };
  if (new URLSearchParams(search).get('geocopies') === 'keep') return noop;
  if (OWNERS.has(renderer)) throw new Error('SF geometry residency is already installed');
  const owner = renderer._attributes, geometries = renderer._geometries, backend = renderer.backend;
  if (!owner?.update || !owner.get || !owner.has || !geometries?.updateForRender || !backend?.get || !backend.has
    || (!backend.isWebGPUBackend && !backend.isWebGLBackend)) return noop;
  const originalUpdate = owner.update, originalGeometryUpdate = geometries.updateForRender;
  const originalUpdateDescriptor = Object.getOwnPropertyDescriptor(owner, 'update');
  const originalGeometryDescriptor = Object.getOwnPropertyDescriptor(geometries, 'updateForRender');
  const allowed = new WeakMap(), registered = new WeakMap(), released = new WeakMap(), blocked = new WeakSet();
  const settled = new WeakMap(); // render object -> { geometry, rebuilds } when all of that record's entries were done
  let stopped = false;
  const error = message => new Error(`SF immutable geometry CPU copy: ${message}; rebuild/reload required`);
  const nativeBuffer = a => {
    if (!backend.has(a)) return null; // get() creates ownership; never invent a native record for an unuploaded array
    const data = backend.get(a);
    return backend.isWebGPUBackend ? data.buffer : data.bufferGPU;
  };
  const supported = (a, type) => releasable(a) && !a.isStorageInstancedBufferAttribute
    && (type === INDEX ? a.array instanceof Uint16Array || a.array instanceof Uint32Array : a.array instanceof Float32Array
      // Light's compact formats (packLightVertexFormats): normalized 16-bit vertex data, same release rules.
      || a.normalized === true && (a.array instanceof Int16Array || a.array instanceof Uint16Array)
      || typeof Float16Array !== 'undefined' && a.array instanceof Float16Array); // Light road-paint `side`
  // An ordinary proxy can share attributes with an excluded instanced source. Never release through that alias.
  scene.traverse(mesh => {
    if (!mesh.geometry || ordinary(mesh)) return;
    for (const a of [...Object.values(mesh.geometry.attributes || {}), mesh.geometry.index]) if (a) blocked.add(a);
  });
  function register(mesh, keepIndex = false) {
    if (!ordinary(mesh)) return null;
    const g = mesh.geometry;
    if (registered.has(g)) return registered.get(g);
    // Bounds must be final before the first array disappears. Compute neither from an already released alias.
    if ((!g.boundingSphere || !g.boundingBox) && g.attributes.position?.array.length === 0) return null;
    if (!g.boundingSphere) g.computeBoundingSphere();
    if (!g.boundingBox) g.computeBoundingBox();
    const record = { geometry: g, entries: [], rebuild: g.userData?.[REGION_REBUILD], rebuilding: false };
    for (const [name, a] of [...Object.entries(g.attributes), ...(!keepIndex && g.index ? [['index', g.index]] : [])]) {
      const type = name === 'index' ? INDEX : VERTEX;
      if (blocked.has(a) || !supported(a, type)) continue;
      // Geometry owners may share immutable ordinary attributes. The first owner controls their one native buffer.
      if (!allowed.has(a)) allowed.set(a, { record, name, type });
      record.entries.push(a);
    }
    registered.set(g, record);
    return record;
  }
  for (const { mesh, keepIndex } of [...staticSfMeshes(scene), ...additionalSfMeshes(scene)]) register(mesh, keepIndex);

  function restore(record) {
    if (typeof record.rebuild !== 'function' || record.rebuilding) throw error('buffer was deleted after CPU release');
    record.rebuilding = true;
    let replacement;
    try {
      replacement = record.rebuild();
      const restore = [];
      for (const a of record.entries) {
        const saved = released.get(a);
        if (!saved) continue;
        const { name } = allowed.get(a), fresh = name === 'index' ? replacement.index : replacement.attributes[name];
        if (!fresh || fresh.array.constructor !== saved.Type || fresh.array.byteLength !== saved.bytes
          || fresh.count !== a.count || fresh.itemSize !== a.itemSize || fresh.normalized !== a.normalized)
          throw error('regional rebuild changed attribute layout');
        restore.push([a, fresh.array, saved.bytes]);
      }
      // Validate the whole restoration before changing any live attribute. The replacement is never uploaded.
      for (const [a, array, bytes] of restore) { a.array = array; released.delete(a); stats.restoredBytes += bytes; }
      stats.rebuilds++;
    } finally { replacement?.dispose(); record.rebuilding = false; }
  }
  function update(attribute, type) {
    if (this !== owner) return originalUpdate.apply(this, arguments);
    const saved = released.get(attribute);
    if (saved) {
      // Never send empty data on a changed version/usage/type, or a missing/recreated native buffer.
      if (stopped || attribute.array !== saved.empty || attribute.version !== saved.version
        || attribute.usage !== STATIC_DRAW || type !== saved.type) throw error('released attribute was mutated');
      if (!owner.has(attribute) || owner.get(attribute).version === undefined) restore(allowed.get(attribute).record);
      else if (!nativeBuffer(attribute)) throw error('native buffer disappeared without owner disposal');
    }
    return originalUpdate.apply(this, arguments);
  }
  function release(record) {
    for (const a of record.entries) {
      const entry = allowed.get(a);
      if (!entry || blocked.has(a) || !supported(a, entry.type)) continue;
      if (!owner.has(a)) continue; // Attributes.delete assumes an existing record owns a dispose listener/WeakRef
      const data = owner.get(a);
      // Some attributes (e.g. unused UVs) have not been submitted at all. Keep them; never create a GPU buffer here.
      if (data.version !== a.version || !nativeBuffer(a)) continue;
      const Type = a.array.constructor, bytes = a.array.byteLength, empty = new Type(0);
      released.set(a, { Type, bytes, empty, version: a.version, type: entry.type });
      a.array = empty; stats.attributes++; stats.bytes += bytes;
    }
  }
  function updateGeometry(renderObject) {
    if (this !== geometries || stopped) return originalGeometryUpdate.apply(this, arguments);
    const mesh = renderObject.object, g = renderObject.geometry;
    let record = registered.get(g);
    // Late self-identification: regional variants with a rebuild recipe, and construction-static geometry flagged
    // by its builder after this owner was installed (e.g. the Light terrain's re-centred chunks). A late flagged
    // geometry must own fresh attributes: never one shared with an instanced/excluded source.
    if (!record && mesh?.geometry === g && (typeof g?.userData?.[REGION_REBUILD] === 'function'
      || g?.userData?.[STATIC_GEOMETRY] === true)) record = register(mesh);
    if (record && renderObject.material?.wireframe && record.entries.some(a => released.has(a)))
      throw error('wireframe requested after CPU release');
    const result = originalGeometryUpdate.apply(this, arguments);
    // Settled (2026-12-01): once every entry of the record is released or blocked, later frames of the same render
    // object with the same geometry have nothing to inspect or release (0.2 ms a frame of binding walks otherwise).
    // A render object keeps its identity when its mesh swaps geometry (regional LOD strides): keyed by both. A restore
    // re-arms it.
    const done = settled.get(renderObject);
    if (record && !(done && done.geometry === g && done.rebuilds === stats.rebuilds)) {
      // TSL can bind an otherwise ordinary attribute as storage without changing its class. Binding creation runs
      // AFTER geometry upload; its CPU byteLength must remain valid. Inspect this object's already-built bindings.
      for (const group of renderObject.getBindings?.() || []) for (const binding of group.bindings || []) {
        if (binding.isStorageBuffer && binding.attribute) blocked.add(binding.attribute);
      }
      release(record);
      if (record.entries.every(a => released.has(a) || blocked.has(a))) settled.set(renderObject, { geometry: g, rebuilds: stats.rebuilds });
    }
    return result;
  }
  owner.update = update;
  geometries.updateForRender = updateGeometry;
  const api = { stats, dispose() {
    if (stopped) return;
    stopped = true;
    const restoreMethod = (object, key, wrapper, descriptor) => {
      if (object[key] !== wrapper) return; // never overwrite a later owner's wrapper
      if (descriptor) Object.defineProperty(object, key, descriptor); else delete object[key];
    };
    restoreMethod(owner, 'update', update, originalUpdateDescriptor);
    restoreMethod(geometries, 'updateForRender', updateGeometry, originalGeometryDescriptor);
    OWNERS.delete(renderer);
  } };
  OWNERS.set(renderer, api);
  return api;
}
