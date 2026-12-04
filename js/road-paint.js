(function () {
// js/road-paint.js
// Road markings generated from the drivable road network (js/road-network.js), so the paint matches where traffic
// actually drives and stops: dashed lane lines, double yellow centre lines on two-way roads, stop bars and continental
// crosswalks (curb to curb, where traffic.js walks its pedestrians) at the junctions with signals or stop signs, and
// green bike lanes where the DataSF Bike Network has class II lanes or class IV separated ones (GEO.bikeways, P4.4:
// along both curbs, or along the curb on the right of a one-way lane's travel; a white buffer line on buffered ones);
// and the track beds and rails of the surface rail lines, with the cable slot along the cable-car lines. Every strip is a ribbon draped on the terrain
// (js/terrain.js), a vertex pair every metre.

const { THREE, CROSSWALK, createRoadPaintMaterial, blockAt } = window.NYC;

const WHITE = new THREE.Color(0xe6e2d6);
const YELLOW = new THREE.Color(0xe8ad22);
const GREEN = new THREE.Color(0x2a8a4e);
const STEEL = new THREE.Color(0x606269);
const SLOT = new THREE.Color(0x141414);
const GAUGE = 1.435; // standard gauge, between the rails' centres (near enough)
const HEIGHT = 0.012; // above the asphalt
const STEP = 1; // metres between the vertex pairs of a strip
// Shader-expanded bounds: NYC @9c4cfc9 (MIT, © 2026 Mr.doob).
const MAX_WIDEN = 16; // createRoadPaintMaterial's screen-space clamp
const PAINT_LEAF_TRIANGLES = 256;
// Re-selection slack: draw an ordered superset selected with frustum planes pushed out this far, and keep it
// while it still covers every leaf the tight frustum needs. Leaves fully outside the tight frustum add no
// pixels (bounds already include the 16x widening), so output is unchanged while index copies/uploads drop
// from ~every moving frame to once per this much travel/turn (measured: per-frame re-copy cost 1–2.5 ms CPU).
const PAINT_MARGIN = 24;
// Above this share of all leaves, drawing the complete stream beats compacting it.
const PAINT_FULL_SHARE = 0.8;

// Light-only exact style encoding. Bound the uniform palette before allocating vertex output; unfamiliar data
// keeps the original attributes. Keys are Float32 BITS (not rounded decimal strings or THREE.Color conversions).
// No strip/city references escape into the material. The pinned uniformArray vec3 writer canonicalizes z=-0,
// so that exceptional blue component deliberately falls back rather than losing its original bit pattern.
function collectPaintPalette(calls) {
  const styles = [], keys = new Map(), values = new Float32Array(5), bits = new Uint32Array(values.buffer);
  for (const call of calls) {
    const col = call[5];
    values[0] = col.r; values[1] = col.g; values[2] = col.b; values[3] = call[6]; values[4] = call[7];
    if (!values.every(Number.isFinite) || values[3] <= 0 || values[4] < 0 || values[4] > 1
      || Object.is(values[2], -0)) return null;
    const key = bits.join(',');
    let id = keys.get(key);
    if (id === undefined) {
      if (styles.length === 16) return null;
      id = styles.length; keys.set(key, id); styles.push(Array.from(values));
    }
    call[10] = id;
  }
  return styles.length ? styles : null;
}

// Light-only compact vertex layout, built from the finished Float32 arrays BEFORE the mesh, so its bounds and the
// culling leaf bounds are computed from exactly the values the GPU receives. Per vertex 28 bytes (Float32 normal 12,
// side 8, distance and style 8) -> 16, the same on both backends (every stride a multiple of 4 bytes, as Metal needs):
// - normal: normalized Int16 x4 (snorm16x4); xyz the normal (as packLightVertexFormats rounds it), w the style ID
//   exactly (id/32767 decodes back to id after *32767 and rounding, in the VERTEX stage; never interpolated);
// - paintU: the along-strip distance, Float32 (unchanged bits: the dashes stay exact);
// - side: native Float16 x2, rounded to nearest. NOT exact: at most 2^-11 of the value's own size (0.015 mm on a rail
//   half-width, 0.5 mm on a 1.75 m crosswalk bar). Positions stay Float32, and `side` moves a vertex only through the
//   screen-space widening (factor 1 near the camera), so near paint is placed exactly as before. A three
//   Float16BufferAttribute (Uint16 storage) is not used: the pinned WebGPU upload widens non-normalized Uint16 to Uint32.
// Returns null (keep the raw palette layout) when anything is outside those rules, Float16Array is missing, or
// `?vformats=0`.
function compactLightPaint(normal, side, paint, styles) {
  if (typeof Float16Array === 'undefined' || ['0', 'color'].includes(new URLSearchParams(globalThis.location?.search || '').get('vformats'))) return null;
  const count = normal.length / 3, n16 = new Int16Array(count * 4), u = new Float32Array(count);
  for (let v = 0; v < count; v++) {
    for (let k = 0; k < 3; k++) {
      const x = normal[v * 3 + k];
      if (!(x >= -1.0001 && x <= 1.0001)) return null;
      const q = Math.round(x * 32767); n16[v * 4 + k] = q > 32767 ? 32767 : q < -32767 ? -32767 : q;
    }
    const id = paint[v * 2 + 1];
    if (!Number.isInteger(id) || id < 0 || id >= styles) return null;
    n16[v * 4 + 3] = id; u[v] = paint[v * 2];
  }
  for (let i = 0; i < side.length; i++) if (!(Math.abs(side[i]) < 60000)) return null;
  return { normal: n16, paintU: u, side: new Float16Array(side) };
}

// One transparent render item, original vertices and original primitive order. Only its index prefix changes.
// Defined outside buildRoadPaint so the render hook cannot retain the large temporary construction arrays.
function installOrderedPaintCulling(mesh) {
  const geometry = mesh.geometry, index = geometry.index, target = index.array, count = index.count;
  if (count === 0) return;
  let original = target.slice(); // immutable source; target remains the one existing GPU index buffer
  const leafSize = PAINT_LEAF_TRIANGLES * 3, leaves = Math.ceil(count / leafSize);
  let base = 1;
  while (base < leaves) base *= 2;
  let bounds = new Float64Array(base * 2 * 6);
  let selected = new Uint32Array(leaves), previous = new Uint32Array(leaves), member = new Uint8Array(leaves).fill(1);
  let sourceViews = new Array(leaves);
  const positions = geometry.attributes.position.array, sides = geometry.attributes.side.array;
  for (let node = 0; node < base * 2; node++) {
    const o = node * 6;
    bounds[o] = bounds[o + 1] = bounds[o + 2] = Infinity;
    bounds[o + 3] = bounds[o + 4] = bounds[o + 5] = -Infinity;
  }
  for (let leaf = 0; leaf < leaves; leaf++) {
    const start = leaf * leafSize, end = Math.min(count, start + leafSize), o = (base + leaf) * 6;
    sourceViews[leaf] = original.subarray(start, end); // construction-only views, never new views per frame
    previous[leaf] = leaf;
    for (let j = start; j < end; j++) {
      const v = original[j], p = v * 3, s = v * 2;
      const x = positions[p], y = positions[p + 1], z = positions[p + 2];
      const wx = x + sides[s] * (MAX_WIDEN - 1), wz = z + sides[s + 1] * (MAX_WIDEN - 1);
      bounds[o] = Math.min(bounds[o], x, wx); bounds[o + 1] = Math.min(bounds[o + 1], y);
      bounds[o + 2] = Math.min(bounds[o + 2], z, wz);
      bounds[o + 3] = Math.max(bounds[o + 3], x, wx); bounds[o + 4] = Math.max(bounds[o + 4], y);
      bounds[o + 5] = Math.max(bounds[o + 5], z, wz);
    }
    const magnitude = Math.max(Math.abs(bounds[o]), Math.abs(bounds[o + 1]), Math.abs(bounds[o + 2]),
      Math.abs(bounds[o + 3]), Math.abs(bounds[o + 4]), Math.abs(bounds[o + 5]));
    const pad = .01 + magnitude * 2 ** -21; // Float32 widening/clip-edge allowance, including wide track beds
    for (let axis = 0; axis < 3; axis++) { bounds[o + axis] -= pad; bounds[o + axis + 3] += pad; }
  }
  for (let node = base - 1; node > 0; node--) {
    const o = node * 6, left = node * 12, right = left + 6;
    for (let axis = 0; axis < 3; axis++) {
      bounds[o + axis] = Math.min(bounds[left + axis], bounds[right + axis]);
      bounds[o + axis + 3] = Math.max(bounds[left + axis + 3], bounds[right + axis + 3]);
    }
  }
  const clip = new THREE.Matrix4(), previousClip = new THREE.Matrix4(), frustum = new THREE.Frustum();
  const uploadRange = { start: 0, count: 0 }; // native backends clear the array; reuse the range object too
  let previousCount = leaves, selectedCount = 0, validClip = false, coordinateSystem, reversedDepth, disposed = false;
  let neededAtSelect = leaves; // tight leaf count when the drawn superset was chosen
  const before = mesh.onBeforeRender;
  // Pending ranges survive skipped consumption: merge into one covering [start, end) range.
  function dirtyRange(start, end) {
    for (let i = 0; i < index.updateRanges.length; i++) {
      const range = index.updateRanges[i];
      start = Math.min(start, range.start); end = Math.max(end, range.start + range.count);
    }
    index.clearUpdateRanges(); uploadRange.start = start; uploadRange.count = end - start;
    index.updateRanges.push(uploadRange); index.needsUpdate = true;
  }
  function fullStream() {
    if (previousCount !== leaves) {
      target.set(original); dirtyRange(0, count);
      for (let i = 0; i < leaves; i++) previous[i] = i;
      previousCount = leaves;
    }
    member.fill(1); neededAtSelect = leaves;
    mesh.count = 1;
    geometry.setDrawRange(0, count);
    validClip = false;
  }
  // -1 outside, 0 intersecting, 1 fully inside. Typed node bounds avoid per-node Box3/Vector allocations.
  function classify(node) {
    const o = node * 6;
    const minX = bounds[o], minY = bounds[o + 1], minZ = bounds[o + 2];
    const maxX = bounds[o + 3], maxY = bounds[o + 4], maxZ = bounds[o + 5];
    let inside = 1;
    for (let i = 0; i < 6; i++) {
      const plane = frustum.planes[i], n = plane.normal;
      if (n.x * (n.x > 0 ? maxX : minX) + n.y * (n.y > 0 ? maxY : minY) + n.z * (n.z > 0 ? maxZ : minZ) + plane.constant < 0) return -1;
      if (n.x * (n.x > 0 ? minX : maxX) + n.y * (n.y > 0 ? minY : maxY) + n.z * (n.z > 0 ? minZ : maxZ) + plane.constant < 0) inside = 0;
    }
    return inside;
  }
  function visit(node, first, end) {
    if (first >= leaves) return;
    const classification = classify(node);
    if (classification < 0) return;
    if (classification === 1 || node >= base) {
      const last = Math.min(end, leaves);
      for (let leaf = first; leaf < last; leaf++) selected[selectedCount++] = leaf;
    } else {
      const middle = (first + end) / 2;
      visit(node * 2, first, middle); visit(node * 2 + 1, middle, end); // left-to-right SOURCE order
    }
  }
  function onBeforeRender(renderer, scene, camera, geo, material, group) {
    // e27dfa9 renderObject invokes this BEFORE _renderObjectDirect captures drawRange and updates geometries.
    // The observer tracks index.version; retain StaticDrawUsage so identical selections do not upload again.
    before.call(this, renderer, scene, camera, geo, material, group);
    if (disposed) return;
    // The host disables culling for warmup. CompileAsync calls this hook before uploading too. Array views use
    // the full stream rather than choosing one eye's frustum; this game normally supplies a perspective camera.
    if (renderer?._precompilationState != null || !this.frustumCulled || camera.isArrayCamera) { fullStream(); return; }
    clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(this.matrixWorld);
    if (validClip && coordinateSystem === camera.coordinateSystem && reversedDepth === camera.reversedDepth && clip.equals(previousClip)) return;
    previousClip.copy(clip); coordinateSystem = camera.coordinateSystem; reversedDepth = camera.reversedDepth; validClip = true;
    frustum.setFromProjectionMatrix(clip, coordinateSystem, reversedDepth);
    selectedCount = 0; visit(1, 0, base);
    const needed = selectedCount;
    let covered = true;
    for (let i = 0; covered && i < needed; i++) if (!member[selected[i]]) covered = false;
    // The drawn superset still covers the view and is not mostly waste: no copying or upload.
    if (covered && needed * 2 >= neededAtSelect) return;
    for (let i = 0; i < 6; i++) frustum.planes[i].constant += PAINT_MARGIN;
    selectedCount = 0; visit(1, 0, base);
    if (selectedCount >= leaves * PAINT_FULL_SHARE) { for (let i = 0; i < leaves; i++) selected[i] = i; selectedCount = leaves; }
    neededAtSelect = needed;
    for (let i = 0; i < previousCount; i++) member[previous[i]] = 0;
    for (let i = 0; i < selectedCount; i++) member[selected[i]] = 1;
    // Unchanged leading leaves keep their bytes; copy/upload only from the first difference. Every leaf
    // before that position is full-size (the short last leaf can only be the final entry).
    let first = 0;
    while (first < selectedCount && first < previousCount && selected[first] === previous[first]) first++;
    if (first === selectedCount && first === previousCount) return;
    let written = first * leafSize;
    if (first === selectedCount && first > 0) written = (first - 1) * leafSize + sourceViews[selected[first - 1]].length;
    const start = written;
    for (let i = first; i < selectedCount; i++) {
      const leaf = selected[i], source = sourceViews[leaf];
      target.set(source, written); written += source.length; previous[i] = leaf;
    }
    previousCount = selectedCount;
    // Three skips zero instances before encoding a draw. Keep the object
    // visible so a later camera can select paint again in onBeforeRender.
    mesh.count = written ? 1 : 0;
    geometry.setDrawRange(0, written);
    // An empty or pure-truncation selection changes only drawRange; pending bytes remain pending.
    if (written > start) dirtyRange(start, written);
  }
  mesh.onBeforeRender = onBeforeRender;
  function dispose() {
    if (disposed) return;
    // Geometry.dispose normally ends this scene. Restore a complete CPU stream as well so re-uploading the same
    // geometry later remains valid; release the private source/hierarchy while native disposal frees its GPU index.
    fullStream(); disposed = true;
    if (mesh.onBeforeRender === onBeforeRender) mesh.onBeforeRender = before;
    geometry.removeEventListener('dispose', dispose);
    original = bounds = selected = previous = member = sourceViews = null;
  }
  geometry.addEventListener('dispose', dispose);
}

// Preserve source-order blending of overlapping SF rail/paint ribbons.
function createBikewayMatcher() {
  // Bike lanes (GEO.bikeways) by 16 m grid cell, segment by segment, to find the one running along a road
  const BIKE_CELL = 16;
  const bikeGrid = new Map();
  for (const b of window.NYC.GEO.bikeways || []) {
    for (let i = 2; i < b.pts.length; i += 2) {
      const ax = b.pts[i - 2], az = b.pts[i - 1], bx = b.pts[i], bz = b.pts[i + 1];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.5) continue;
      const seg = { b, ax, az, ux: (bx - ax) / L, uz: (bz - az) / L, L };
      for (let t = 0; t <= L; t += BIKE_CELL / 2) {
        const k = Math.floor((ax + seg.ux * t) / BIKE_CELL) * 100000 + Math.floor((az + seg.uz * t) / BIKE_CELL);
        if (!bikeGrid.has(k)) bikeGrid.set(k, new Set());
        bikeGrid.get(k).add(seg);
      }
    }
  }
  // the bike lane along edge e: its segments within 4 m of e's centreline at a quarter, half & three quarters, running
  // within 25 degrees of it (at two of the three); with the drawing direction's sign against e
  function bikewayAlong(e) {
    const hits = new Map();
    for (const f of [0.25, 0.5, 0.75]) {
      const x = e.sx + e.dx * e.len * f, z = e.sz + e.dz * e.len * f;
      const seen = new Set();
      for (const seg of bikeGrid.get(Math.floor(x / BIKE_CELL) * 100000 + Math.floor(z / BIKE_CELL)) || []) {
        if (seen.has(seg.b)) continue;
        const dot = seg.ux * e.dx + seg.uz * e.dz;
        if (Math.abs(dot) < 0.9) continue;
        const t = Math.max(0, Math.min(seg.L, (x - seg.ax) * seg.ux + (z - seg.az) * seg.uz));
        if (Math.hypot(seg.ax + seg.ux * t - x, seg.az + seg.uz * t - z) > 4) continue;
        seen.add(seg.b);
        const h = hits.get(seg.b) || { n: 0, sign: Math.sign(dot) };
        h.n++;
        hits.set(seg.b, h);
      }
    }
    for (const [b, h] of hits) if (h.n >= 2) return { b, sign: h.sign };
    return null;
  }

  return bikewayAlong;
}

function buildRoadPaint(scene, network, mappedBuilding=null) {
  // Phone memory: the markings (~1.6 M vertices) used to grow plain JS number arrays and then copy them into Float32
  // attributes, holding both at once. The pass below only records each strip; the exact vertex/index counts then size
  // typed arrays that `emit` fills with the same values, in the same order (Float32 rounding happens on write, as in
  // Float32BufferAttribute's copy).
  const calls = [];
  let vertexCount = 0, indexCount = 0;
  let position, normal, side, paint, colors, index, vp = 0, ip = 0;
  const T = window.NYC.Terrain;
  const loaded = T && T.loaded;
  const n = { x: 0, y: 1, z: 0 };

  // Strip w wide from a to b, with a dash pattern (period, duty cycle) running along it, on the ground (and on the curb
  // islands' tops, `onIslands`)
  // `rows` > 1 (fitted crosswalks only) adds vertex rows across the width; 1 is the original pair layout.
  function strip(ax, az, bx, bz, w, col, period = 1, duty = 1, onIslands = false, lift = 0, rows = 1) {
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.05) return;
    const steps = Math.max(1, Math.ceil(len / STEP));
    calls.push(rows === 1 ? [ax, az, bx, bz, w, col, period, duty, onIslands, lift]
      : [ax, az, bx, bz, w, col, period, duty, onIslands, lift, undefined, rows]);
    vertexCount += (rows + 1) * (steps + 1); indexCount += 6 * rows * steps;
  }
  function emit(ax, az, bx, bz, w, col, period, duty, onIslands, lift, styleId, rows = 1) {
    const len = Math.hypot(bx - ax, bz - az);
    const sx = ((az - bz) / len) * w * 0.5;
    const sz = ((bx - ax) / len) * w * 0.5;
    const steps = Math.max(1, Math.ceil(len / STEP));
    const i0 = vp;
    for (let k = 0; k <= steps; k++) {
      const u = (len * k) / steps;
      const x = ax + ((bx - ax) * k) / steps;
      const z = az + ((bz - az) * k) / steps;
      for (let r = 0; r <= rows; r++) {
        const s = rows === 1 ? (r ? 1 : -1) : -1 + (2 * r) / rows;
        const px = x + sx * s, pz = z + sz * s;
        const island = onIslands && blockAt(px, pz) ? window.NYC.CURB_H : 0;
        // fitted rows sit on the drawn terrain triangles (drawnAt), the rest on the bilinear ground as before
        position[vp * 3] = px; position[vp * 3 + 1] = (loaded ? (rows > 1 ? drawnAt(px, pz) : T.groundAt(px, pz)) : 0) + island + HEIGHT + lift; position[vp * 3 + 2] = pz;
        if (loaded) T.normalAt(px, pz, n);
        normal[vp * 3] = n.x; normal[vp * 3 + 1] = n.y; normal[vp * 3 + 2] = n.z;
        side[vp * 2] = sx * s; side[vp * 2 + 1] = sz * s;
        if (palette) {
          paint[vp * 2] = u; paint[vp * 2 + 1] = styleId;
        } else {
          paint[vp * 3] = u; paint[vp * 3 + 1] = period; paint[vp * 3 + 2] = duty;
          colors[vp * 3] = col.r; colors[vp * 3 + 1] = col.g; colors[vp * 3 + 2] = col.b;
        }
        vp++;
      }
      if (k > 0) for (let r = 0; r < rows; r++) {
        const i = i0 + (rows + 1) * (k - 1) + r, n = rows + 1; // n = 2 for one row: the original i, i+1, i+3, i+2
        index[ip++] = i; index[ip++] = i + 1; index[ip++] = i + n + 1; index[ip++] = i; index[ip++] = i + n + 1; index[ip++] = i + n;
      }
    }
  }
  // How far the roadway reaches either side of the point s along edge e (to the first curb island), like the
  // crosswalk tracks of traffic.js: [left, right]
  function curbs(e, s) {
    const x = e.sx + e.dx * s, z = e.sz + e.dz * s;
    const reach = (dir) => {
      for (let r = 0; r < e.half + 8; r += 0.25) if (blockAt(x + e.rx * r * dir, z + e.rz * r * dir)) return r;
      return e.half;
    };
    return [reach(-1), reach(1)];
  }

  // A crosswalk is a broad strip sampled only along its two long edges (bilinear ground + HEIGHT); its triangles span
  // ~3 m of road that the terrain draws as its own 2 m triangles. Over a crest the road rises above the paint between
  // the edges (Lombard at Hyde: bars cut by the asphalt). The extra lift this crossing needs so that its triangles stay
  // CLEAR above the drawn finest-level terrain triangles everywhere (sampled 6 x 6 per paint triangle); 0 when they
  // already do, so most crossings are unchanged. Construction only; nothing is kept.
  const CLEAR = 0.006, MAX_FIT = 0.06, FIT_ROWS_FROM = 0.015, FIT_GIVE_UP = 0.02;
  function drawnAt(x, z) {
    const site = T.site;
    if (site && x >= site.minX && x <= site.maxX && z >= site.minZ && z <= site.maxZ) return T.groundAt(x, z);
    const fi = (x - T.originX) / T.cell, fj = (z - T.originZ) / T.cell;
    if (!(fi >= 0 && fj >= 0 && fi <= T.w - 1 && fj <= T.h - 1)) return T.groundAt(x, z);
    const i = Math.min(T.w - 2, fi | 0), j = Math.min(T.h - 2, fj | 0), tx = fi - i, tz = fj - j, H = T.heights, k = j * T.w + i;
    // terrain-mesh.js faces (a,b)(a,b+1)(a+1,b) and (a+1,b)(a,b+1)(a+1,b+1): the diagonal runs (a+1,b)-(a,b+1)
    const y = tx + tz <= 1 ? H[k] + (H[k + 1] - H[k]) * tx + (H[k + T.w] - H[k]) * tz
      : H[k + T.w + 1] + (H[k + T.w] - H[k + T.w + 1]) * (1 - tx) + (H[k + 1] - H[k + T.w + 1]) * (1 - tz);
    return Math.max(y, T.waterLevel);
  }
  function crossingLift(ax, az, bx, bz, w, rows = 1) {
    // Full only: the phone world draws its own coarser terrain (no torn bars there) and keeps its paint byte-identical.
    if (!loaded || !T.heights || window.NYC.worldTier === 'light') return 0;
    const len = Math.hypot(bx - ax, bz - az), steps = Math.max(1, Math.ceil(len / STEP));
    const sx = ((az - bz) / len) * w * 0.5, sz = ((bx - ax) / len) * w * 0.5;
    const v = [];
    for (let k = 0; k <= steps; k++) {
      const x = ax + ((bx - ax) * k) / steps, z = az + ((bz - az) * k) / steps;
      for (let r = 0; r <= rows; r++) {
        const s = -1 + (2 * r) / rows, px = x + sx * s, pz = z + sz * s;
        v.push([px, (rows > 1 ? drawnAt(px, pz) : T.groundAt(px, pz)) + HEIGHT, pz]);
      }
    }
    let need = 0;
    const n = rows + 1;
    for (let k = 1; k <= steps; k++) for (let row = 0; row < rows; row++) {
      const i = n * (k - 1) + row;
      for (const [p, q, r] of [[v[i], v[i + 1], v[i + n + 1]], [v[i], v[i + n + 1], v[i + n]]]) {
        for (let m = 0; m <= 6; m++) for (let n = 0; n <= 6 - m; n++) {
          const b = m / 6, c = n / 6, a = 1 - b - c;
          const x = a * p[0] + b * q[0] + c * r[0], z = a * p[2] + b * q[2] + c * r[2], y = a * p[1] + b * q[1] + c * r[1];
          need = Math.max(need, drawnAt(x, z) + CLEAR - y);
        }
      }
    }
    return Math.min(need, MAX_FIT);
  }

  // Edges run between stop lines; s is measured from the start one and o to the right of the centre line
  const at = (e, s, o) => [e.sx + e.dx * s + e.rx * o, e.sz + e.dz * s + e.rz * o];
  const along = (e, o, w, col, period, duty) => strip(...at(e, 0.9, o), ...at(e, e.len - 0.9, o), w, col, period, duty);
  const across = (e, s, o0, o1, w, col, period, duty) => strip(...at(e, s, o0), ...at(e, s, o1), w, col, period, duty);
  // A nominal link width can be a fallback on an alley. Require a clear
  // traffic lane each side of a dividing stripe for its entire length.
  function dividerRuns(e, mid) {
    if (e.noDivider || e.half < 3.5) return [];
    const runs=[], steps = Math.max(1, Math.ceil(e.len / 2));
    let start=null;
    for (let i = 0; i <= steps; i++) {
      const s = 0.9 + (e.len - 1.8) * i / steps;
      let clear=true;
      for (const o of [mid - 2.7, mid, mid + 2.7]) {
        const [x, z] = at(e, s, o);
        // a site's own painted crossing (window.NYC.paintBreakAt) breaks the divider like a block does
        if (blockAt(x, z) || mappedBuilding?.(x,z,.1) || window.NYC.paintBreakAt?.(x, z)) { clear=false; break; }
      }
      if(clear && start===null) start=s;
      if(start!==null && (!clear || i===steps)) {
        const end=clear?s:s-(e.len-1.8)/steps;
        if(end-start>=4) runs.push([start,end]);
        start=null;
      }
    }
    return runs;
  }

  const crossings=new Map();
  function crossing(e, s) {
    const width = CROSSWALK - 0.3;
    // The whole painted rectangle must clear even a skewed curb return.
    const extents = [-width / 2, 0, width / 2].map(offset => curbs(e, s + offset));
    const left = Math.min(e.half, ...extents.map(pair => pair[0])) - 0.25;
    const right = Math.min(e.half, ...extents.map(pair => pair[1])) - 0.25;
    if(left+right<4)return;
    const corners=[at(e,s-width/2,-left),at(e,s-width/2,right),at(e,s+width/2,right),at(e,s+width/2,-left)];
    // Sweeping a disc of half the stripe width includes its entire painted
    // rectangle. A road network AABB would occlude legitimate skew crossings.
    if(mappedBuilding)for(let o=-left;o<=right+.25;o+=.25){
      const [x,z]=at(e,s,Math.min(right,o));if(mappedBuilding(x,z,width/2+.015))return;
    }
    const node=s<0?e.from:e.to, prior=crossings.get(node)||[];
    function separated(a,b) {
      return [0,1].some(i=>{
        const dx=a[i+1][0]-a[i][0],dz=a[i+1][1]-a[i][1];
        const project=p=>p[0]*dz-p[1]*dx, u=a.map(project),v=b.map(project);
        return Math.max(...u)<=Math.min(...v)||Math.max(...v)<=Math.min(...u);
      });
    }
    if(prior.some(other=>!separated(corners,other)&&!separated(other,corners)))return;
    prior.push(corners);crossings.set(node,prior);
    // A crossing that would need more than FIT_ROWS_FROM of lift follows the road with rows every ~0.5 m instead.
    const [ax,az]=at(e,s,-left),[bx,bz]=at(e,s,right);
    // Only a crossing the drawn road actually covers somewhere (need > CLEAR) changes; one still short by more than
    // FIT_GIVE_UP with rows stands on a surface this model does not know (a site's own paving): left as it was.
    let rows=1,lift=crossingLift(ax,az,bx,bz,width);
    if(lift<=CLEAR)lift=0;
    else if(lift>FIT_ROWS_FROM){rows=Math.ceil(width/.5);lift=crossingLift(ax,az,bx,bz,width,rows);if(lift>FIT_GIVE_UP){rows=1;lift=0;}}
    strip(ax,az,bx,bz,width,WHITE,1.2,.5,false,lift,rows);
  }

  const bikewayAlong = createBikewayMatcher();
  // The one or two directed edges of each road between a pair of intersections
  let bikeLanes = 0;
  const roads = new Map();
  for (const e of network.edges) {
    if (e.bore) continue; // paint is draped on the terrain: tunnels and bridges have their own (grade-separation.js)
    const key = Math.min(e.from.id, e.to.id) * 65536 + Math.max(e.from.id, e.to.id);
    if (roads.has(key)) roads.get(key).push(e);
    else roads.set(key, [e]);
  }

  for (const [e, back] of roads.values()) {
    // Lanes of both directions, measured to the right of e, left to right
    const lanes = e.lanes.map((o) => ({ o, dir: 1 }));
    if (back) for (const o of back.lanes) lanes.push({ o: -o, dir: -1 });
    lanes.sort((p, q) => p.o - q.o);

    // Dashed white between lanes going the same way, double yellow between opposing ones
    // (nothing across a median or a lane closed off by an obstacle)
    for (let k = 0; k + 1 < lanes.length; k++) {
      const p = lanes[k];
      const q = lanes[k + 1];
      if (q.o - p.o > 4.5) continue;
      const mid = (p.o + q.o) / 2;
      for(const [start,end] of dividerRuns(e,mid)) {
        if(p.dir===q.dir) strip(...at(e,start,mid),...at(e,end,mid),.13,WHITE,12,.25);
        else for(const offset of [-.12,.12]) strip(...at(e,start,mid+offset),...at(e,end,mid+offset),.11,YELLOW);
      }
    }

    // Bike lanes: a 1.6 m green lane with white edge lines, outside a 2.4 m parking lane (class II, where it fits
    // beside the traffic lanes) or against the curb (class IV, separated); a buffered one gets a line 0.9 m further in
    const bike = bikewayAlong(e);
    if (bike) {
      const curbR = e.half, curbL = -(back ? back.half : e.half);
      // a one-way bike lane runs on the right of its travel: travel along e when the drawing runs with e and side is 1
      const sides = bike.b.side === 0 ? [1, -1] : [bike.b.side * bike.sign > 0 ? 1 : -1];
      for (const sign of sides) {
        const curb = sign > 0 ? curbR : curbL;
        const outer = sign > 0 ? lanes[lanes.length - 1].o : lanes[0].o; // the traffic lane nearest this curb
        let c = curb - sign * (bike.b.cls === 4 ? 1.1 : 3.2);
        if ((c - outer) * sign < 2.4) c = curb - sign * 1.1;
        if ((c - outer) * sign < 1.6) continue; // no room beside the traffic
        // Highlight the conflict zones approaching and leaving junctions. The
        // ordinary mid-block bike lane is asphalt with the same white edges.
        const start = 0.9, end = e.len - 0.9;
        if (end - start <= 20) along(e, c, 1.6, GREEN);
        else {
          strip(...at(e, start, c), ...at(e, start + 10, c), 1.6, GREEN);
          strip(...at(e, end - 10, c), ...at(e, end, c), 1.6, GREEN);
        }
        along(e, c - sign * 0.86, 0.12, WHITE);
        along(e, c + sign * 0.86, 0.12, WHITE);
        if (e.len>45 && /^(04TH|FOURTH) ST$/.test(e.name)) {
          const point=(u,v)=>at(e,e.len/2+sign*u,c+v);
          const stroke=(a,b)=>strip(...point(...a),...point(...b),.075,WHITE);
          for(const hub of [-.63,.67])for(let k=0;k<10;k++){
            const wheel=i=>[hub+.32*Math.cos(i*Math.PI/5),.32*Math.sin(i*Math.PI/5)];
            stroke(wheel(k),wheel(k+1));
          }
          for(const [a,b] of [[[-.63,0],[-.21,.45]],[[-.21,.45],[.1,-.03]],[[.1,-.03],[-.63,0]],[[.1,-.03],[.47,.43]],[[.47,.43],[.67,0]],[[-.21,.45],[.47,.43]]])stroke(a,b);
        }
        if (bike.b.buffered && (c - sign * 1.76 - outer) * sign > 1.2) along(e, c - sign * 1.76, 0.12, WHITE);
        bikeLanes++;
      }
    }

    // Stop bars across the lanes arriving at a signal or a stop sign, from the centre line (or median) to the curb
    const controlled = (node, f) => node.signal || (f && f.stop);
    for (const f of back ? [e, back] : [e]) {
      if (!controlled(f.to, f)) continue;
      const left = back ? Math.max(0, f.lanes[0] - 1.8) : -f.half;
      const [l, r] = curbs(f, f.len - 0.35);
      const start = Math.max(left, -l) + 0.25, end = Math.min(f.half, r) - 0.25;
      if (end - start >= 1.8) across(f, f.len - 0.35, start, end, 0.45, WHITE);
    }

    // Continental crosswalks curb to curb, between the stop lines and the junctions with signals or stop signs
    if (e.from.signal || e.from.stop) {
      crossing(e, -CROSSWALK / 2);
    }
    if (e.to.signal || e.to.stop) {
      crossing(e, e.len + CROSSWALK / 2);
    }
  }

  // The route data stops at the passenger stop; the rails continue to the
  // table. Draw the slot on the actual rail geometry, including those last
  // metres, and never twice where the Hyde and Mason services share track.
  const cableSegments=[];
  const slots=[];
  for(const t of window.NYC.GEO.transit || []) if(t.kind==='cablecar') {
    for(let i=2;i<t.pts.length;i+=2) {
      const x=t.pts[i-2], z=t.pts[i-1], dx=t.pts[i]-x,dz=t.pts[i+1]-z;
      const len=Math.hypot(dx,dz);
      if (len>.1) cableSegments.push({x,z,dx:dx/len,dz:dz/len,len});
    }
  }
  const tables=window.NYC.cableTables || [];
  function needsSlot(x,z,dx,dz) {
    if (tables.some(s=>Math.hypot(s.x-x,s.z-z)<32)) return true;
    return cableSegments.some(c=>{
      if(Math.abs(dx*c.dx+dz*c.dz)<.9) return false;
      const along=Math.max(0,Math.min(c.len,(x-c.x)*c.dx+(z-c.z)*c.dz));
      return Math.hypot(x-c.x-along*c.dx,z-c.z-along*c.dz)<1;
    });
  }
  // Replace only the mapped terminal throats. Splice points are vertices of
  // the retained approaches (Hyde west is split on its long straight). The
  // two cubic arcs meet a single straight lead with matching tangents.
  const tracks=[];
  const terminalStubs=new Set(['-1686.5,-2031.9','-1680.3,-2027.3','-1160.1,-1832.5',
    '-1684.2,-2038.4','-1152.9,-1806.9','-1155.3,-1821.4','-1150.7,-1793.8','-500.4,436.7','-496.8,442.5','-504.3,411.2']);
  const entries={
    'Hyde & Beach': [[-1667.1,-2017.5,-1639.1,-1996.8],[-1665.6,-2021.23,-1637.9,-2000.3]],
    'Taylor & Bay': [[-1157.4,-1812.7,-1146,-1741.6],[-1150.7,-1793.8,-1148.8,-1782.1]],
    'Powell & Market': [[-504.3,411.2,-511.2,366.4],[-498.9,425.7,-508.3,366]]
  };
  for (const track of window.NYC.GEO.rail || []) {
    const pts=track.pts, start=`${pts[0]},${pts[1]}`;
    if (!tables.length || track.kind!=='tram') { tracks.push(track); continue; }
    if (terminalStubs.has(start)) continue;
    if (start==='-1626.3,-1980.1') {
      const last=pts.indexOf(-1637.9), x=-1665.6;
      const z=pts[last+1]+(x-pts[last])*(pts[last+3]-pts[last+1])/(pts[last+2]-pts[last]);
      entries['Hyde & Beach'][1][1]=z;
      tracks.push({...track,pts:[...pts.slice(0,last+2),x,z]});
    } else tracks.push(track);
  }
  for (const table of tables) {
    const ux=Math.sin(table.yaw), uz=Math.cos(table.yaw), toe=8;
    const x=table.x+toe*ux, z=table.z+toe*uz;
    tracks.push({kind:'cablecar', pts:[table.x+(table.apron-.08)*ux,table.z+(table.apron-.08)*uz,x,z]});
    for(const [ax,az,bx,bz] of entries[table.terminal]) {
      const length=Math.hypot(ax-x,az-z), tangent=Math.hypot(bx-ax,bz-az), arm=length/3;
      const cx=x+ux*arm, cz=z+uz*arm, ex=ax-(bx-ax)*arm/tangent, ez=az-(bz-az)*arm/tangent;
      const pts=[],steps=Math.ceil(length/.25);
      for(let i=0;i<=steps;i++) {
        const t=i/steps,h=1-t;
        pts.push(h*h*h*x+3*h*h*t*cx+3*h*t*t*ex+t*t*t*ax,
          h*h*h*z+3*h*h*t*cz+3*h*t*t*ez+t*t*t*az);
      }
      tracks.push({kind:'cablecar',pts});
    }
  }
  for (const r of tracks) {
    // Both segments of a bend must end at the SAME offset rail joint. Taking
    // their normals independently leaves the shiny outer rail visibly broken.
    const normals=[];
    for (let i=2;i<r.pts.length;i+=2) {
      const dx=r.pts[i]-r.pts[i-2], dz=r.pts[i+1]-r.pts[i-1], len=Math.hypot(dx,dz)||1;
      normals.push([-dz/len,dx/len]);
    }
    function joint(k) {
      const a=normals[Math.max(0,k-1)], b=normals[Math.min(k,normals.length-1)];
      if(a===b) return a;
      const scale=1/Math.max(.5,1+a[0]*b[0]+a[1]*b[1]);
      return [(a[0]+b[0])*scale,(a[1]+b[1])*scale];
    }
    for (let i = 2; i < r.pts.length; i += 2) {
      const [ax, az, bx, bz] = [r.pts[i - 2], r.pts[i - 1], r.pts[i], r.pts[i + 1]];
      const a=joint(i/2-1), b=joint(i/2);
      for (const s of [-GAUGE / 2, GAUGE / 2]) strip(ax + a[0] * s, az + a[1] * s, bx + b[0] * s, bz + b[1] * s, 0.12, STEEL, 3, 1, true, 0.004);
      const normal=normals[i/2-1];
      if(r.kind==='cablecar' || r.kind!=='light_rail' && needsSlot((ax+bx)/2,(az+bz)/2,normal[1],-normal[0]))
        slots.push([ax,az,bx,bz]);
    }
  }
  for(const [ax,az,bx,bz] of slots) strip(ax,az,bx,bz,.05,SLOT,1,1,true,.006);

  const palette = window.NYC.worldTier === 'light' ? collectPaintPalette(calls) : null;
  position = new Float32Array(vertexCount * 3); normal = new Float32Array(vertexCount * 3); side = new Float32Array(vertexCount * 2);
  paint = new Float32Array(vertexCount * (palette ? 2 : 3));
  if (!palette) colors = new Float32Array(vertexCount * 3);
  // Same index type three's setIndex(array) picks: Uint32 once any index reaches 65535.
  index = vertexCount - 1 >= 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);
  for (const c of calls) emit(...c);
  calls.length = 0;
  if (vp !== vertexCount || ip !== indexCount) throw new Error('Road paint sizing mismatch');
  const compact = palette ? compactLightPaint(normal, side, paint, palette.length) : null;
  const material = createRoadPaintMaterial(palette, compact !== null);
  const attributes = compact
    ? { position: [position, 3], normal: [compact.normal, 4, true], side: [compact.side, 2], paintU: [compact.paintU, 1] }
    : { position: [position, 3], normal: [normal, 3], side: [side, 2] };
  if (compact) normal = side = paint = null; // the Float32 originals are not kept
  else if (palette) attributes.paintStyle = [paint, 2];
  else { attributes.color = [colors, 3]; attributes.paint = [paint, 3]; }
  function makeMesh(data, indices, name) {
    const geometry = new THREE.BufferGeometry();
    for (const [key, [values, size, normalized = false]] of Object.entries(data)) geometry.setAttribute(key, new THREE.BufferAttribute(values, size, normalized));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    // Bound the uploaded Float32 positions + side vectors, not a nominal cell.
    // SF's full-width track beds/crosswalks can expand much further than 16 m.
    let pad = 0;
    const sides = geometry.attributes.side.array;
    for (let i = 0; i < sides.length; i += 2) pad = Math.max(pad, Math.hypot(sides[i], sides[i + 1]) * (MAX_WIDEN - 1));
    pad += 0.01;
    geometry.boundingBox.expandByScalar(pad);
    geometry.boundingSphere.radius += pad;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.renderOrder = -1; // under contact shadows and headlight beams
    return mesh;
  }
  const result = makeMesh(attributes, index, 'RoadMarkings');
  installOrderedPaintCulling(result);
  scene.add(result);
  console.info(`[paint] ${bikeLanes} bike lanes along ${roads.size} roads`);
  return result;
}

Object.assign(window.NYC, { buildRoadPaint, createBikewayMatcher });
})();
