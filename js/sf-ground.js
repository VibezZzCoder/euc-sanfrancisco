(function () {
// js/sf-ground.js
// San Francisco's ground: the bay at the terrain's water level, the terrain surface itself (js/terrain-mesh.js: roadway,
// seawall & all), every real curb island (DataSF curbs, js/city-config.js BLOCKS) as a sidewalk draped CURB_H above the
// terrain behind granite curb faces (js/drape.js), with parkland lawns on top, and the piers. Replaces city-grid.js's Manhattan ground; returns the same shape (sidewalks, footprints,
// colliders, highwayLanes) for main.js, plus the terrain.

const { THREE } = window.NYC;
const { mergeGeometries } = window.NYC.Addons;
const { BLOCKS, WATERFRONT_PIERS, GEO } = window.NYC;
const { createSidewalkMaterial, createCurbMaterial, createWaterMaterial, createParkLawnMaterial, buildTerrainMesh, Terrain, Drape, CURB_H } = window.NYC;

const CELL = 512; // curb islands are merged per CELL x CELL m square (one draw per material per cell, frustum culled)
const OUTLINE_STEP = 2; // metres between outline points: curbs follow the grade at the height field's spacing
const CURB_BURY = 0.3; // curb faces reach this far below the road surface (coarser terrain levels sag between samples)
const CAVITY_PAD = 0.02; // match grade-separation's seam overlap, including the two exterior bore endpoints

const shapeOf = (pts) => {
  const s = new THREE.Shape();
  pts.forEach((p, i) => (i ? s.lineTo(p.x, -p.z) : s.moveTo(p.x, -p.z)));
  s.closePath();
  return s;
};
// Prism over a ring from y0 to y1 (world xz), flat-shaded
function prism(pts, y0, y1) {
  const g = new THREE.ExtrudeGeometry(shapeOf(pts), { depth: y1 - y0, bevelEnabled: false, curveSegments: 1 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y0, 0);
  return g;
}
const merged = (geos, mat, name, { cast = false } = {}) => {
  const mesh = new THREE.Mesh(mergeGeometries(geos.map((g) => (g.index ? g.toNonIndexed() : g)), false), mat);
  mesh.name = name;
  mesh.receiveShadow = true;
  mesh.castShadow = cast;
  return mesh;
};

const overlaps = (a, b) => a.maxX >= b.minX && a.minX <= b.maxX && a.maxZ >= b.minZ && a.minZ <= b.maxZ;

// Terrain cuts extend indefinitely below the bore. Curb cuts instead intersect the exact registered tunnel floor
// footprints (with the same 2 cm seam pad) and upward halfspaces, so an approach below/on the floor cannot disappear. This runs
// only during construction, over the grade builder's newly appended tops; no physical lookup or terrain data changes.
function curbCavityCuts(cuts, tops, start, end) {
  if (!cuts.length || !tops) return [];
  const floors = [];
  for (let i = start; i < end; i++) {
    const t = tops[i];
    if (!t.layered || !t.replacesTerrain || !Number.isFinite(t.maxReferenceY)) continue;
    const p = t.plane || { x: 0, y: t.top, z: 0, dx: 0, dz: 0 };
    const floor = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity,
      planes: [[-p.dx, 1, -p.dz, p.dx * p.x + p.dz * p.z - p.y]] };
    let cx = 0, cz = 0;
    for (const v of t.poly) {
      floor.minX = Math.min(floor.minX, v.x); floor.maxX = Math.max(floor.maxX, v.x);
      floor.minZ = Math.min(floor.minZ, v.z); floor.maxZ = Math.max(floor.maxZ, v.z);
      cx += v.x / t.poly.length; cz += v.z / t.poly.length;
    }
    for (let j = 0; j < t.poly.length; j++) {
      const a = t.poly[j], b = t.poly[(j + 1) % t.poly.length];
      const nx = a.z - b.z, nz = b.x - a.x, d = -nx * a.x - nz * a.z;
      const sign = nx * cx + nz * cz + d < 0 ? -1 : 1;
      floor.planes.push([nx * sign, 0, nz * sign, d * sign + CAVITY_PAD * Math.hypot(nx, nz)]);
    }
    floor.minX -= CAVITY_PAD; floor.maxX += CAVITY_PAD;
    floor.minZ -= CAVITY_PAD; floor.maxZ += CAVITY_PAD;
    floors.push(floor);
  }
  const bounded = [];
  for (const cut of cuts) for (const floor of floors) if (overlaps(cut, floor)) bounded.push({
    minX: Math.max(cut.minX, floor.minX), maxX: Math.min(cut.maxX, floor.maxX),
    minZ: Math.max(cut.minZ, floor.minZ), maxZ: Math.min(cut.maxZ, floor.maxZ),
    planes: [...floor.planes, ...cut.planes]
  });
  return bounded;
}

// The waterfront replaces the block top only inside its actual paving. Use
// its drawn strip corners rather than a block bounding box: the original
// kerb, its face, crossings and untouched sidewalk margins still belong here.
function waterfrontCuts(group) {
  const cuts=[];
  function cut(corners){
    const xs=corners.map(p=>p[0]),zs=corners.map(p=>p[1]);
    const cx=xs.reduce((a,b)=>a+b)/xs.length,cz=zs.reduce((a,b)=>a+b)/zs.length;
    const planes=corners.map(([x,z],j)=>{
      const [X,Z]=corners[(j+1)%corners.length],dx=z-Z,dz=X-x,sign=dx*(cx-x)+dz*(cz-z)<0?-1:1;
      return [sign*dx,0,sign*dz,-sign*(dx*x+dz*z)];
    });
    cuts.push({minX:Math.min(...xs),maxX:Math.max(...xs),minZ:Math.min(...zs),maxZ:Math.max(...zs),planes});
  }
  const field=window.NYC.LANDMARK_SITES?.['Oracle Park']?.field;
  if(field && window.NYC.SFBallpark){
    const ring=[];for(let i=0;i<field.length;i+=2)ring.push({x:field[i],z:field[i+1]});
    if(Drape.signedArea(ring)>0)ring.reverse();
    const idx=Drape.earClip(ring);
    for(let i=0;i<idx.length;i+=3)cut(idx.slice(i,i+3).map(j=>[ring[j].x,ring[j].z]));
  }
  for(const mesh of group?.children || []) {
    if(mesh.userData.pavingBoundary){cut(mesh.userData.pavingBoundary);continue;}
    const promenade=mesh.name==='South Beach floor: promenade'||mesh.name==='McCovey Cove public walk';
    const apron=mesh.name==='South Beach floor: Piers 30–32';
    if(!promenade && !apron && !(mesh.name.startsWith('South Beach floor:')&&!mesh.name.includes('roof')) && mesh.name!=='Cove arcade threshold')continue;
    const pos=mesh.geometry.attributes.position.array,stride=promenade||apron?54:18;
    for(let i=0;i<pos.length;i+=stride){
      const corners=(stride===54?[0,3,42,51]:[0,3,6,15]).map(k=>[pos[i+k],pos[i+k+2]]);
      cut(corners);
    }
  }
  return cuts;
}

function clipCurbFaces(out, cuts) {
  const buffer = array => ({ array, get length() { return array.length; }, push(x, y, z) { array.push(x, y, z); } });
  const pos = buffer(out.pos), nrm = buffer(out.nrm), idx = [], local = [];
  // Construction-only 16 m buckets. Numeric nested keys avoid a string/Set allocation for every Drape triangle.
  // IDs are original cut indices; stamps dedupe multi-bucket hits, and the reusable sorted prefix restores exactly
  // the previous source iteration order. All storage dies with this batch, never entering the live sampler/cache.
  const grid = new Map(), stamps = new Uint32Array(cuts.length), ids = new Uint32Array(cuts.length);
  let stamp = 0;
  for (let id = 0; id < cuts.length; id++) {
    const cut = cuts[id];
    for (let x = Math.floor(cut.minX / 16); x <= Math.floor(cut.maxX / 16); x++) {
      let column = grid.get(x);
      if (!column) grid.set(x, (column = new Map()));
      for (let z = Math.floor(cut.minZ / 16); z <= Math.floor(cut.maxZ / 16); z++) {
        let bucket = column.get(z);
        if (!bucket) column.set(z, (bucket = []));
        bucket.push(id);
      }
    }
  }
  for (let i = 0; i < out.idx.length; i += 3) {
    const a = out.idx[i], b = out.idx[i + 1], c = out.idx[i + 2], p = out.pos;
    const minX = Math.min(p[a * 3], p[b * 3], p[c * 3]), maxX = Math.max(p[a * 3], p[b * 3], p[c * 3]);
    const minZ = Math.min(p[a * 3 + 2], p[b * 3 + 2], p[c * 3 + 2]), maxZ = Math.max(p[a * 3 + 2], p[b * 3 + 2], p[c * 3 + 2]);
    local.length = 0;
    let count = 0;
    stamp = (stamp + 1) >>> 0;
    if (!stamp) { stamps.fill(0); stamp = 1; }
    for (let x = Math.floor(minX / 16); x <= Math.floor(maxX / 16); x++) {
      const column = grid.get(x);
      if (!column) continue;
      for (let z = Math.floor(minZ / 16); z <= Math.floor(maxZ / 16); z++) {
        const bucket = column.get(z);
        if (!bucket) continue;
        for (const id of bucket) {
          if (stamps[id] === stamp) continue;
          stamps[id] = stamp;
          const cut = cuts[id];
          if (cut.maxX < minX || cut.minX > maxX || cut.maxZ < minZ || cut.minZ > maxZ) continue;
          // Keep the original plane rejection arithmetic, including coplanar floor/upper-surface handling.
          let separated = false;
          for (const q of cut.planes) {
            if (q[0] * p[a * 3] + q[1] * p[a * 3 + 1] + q[2] * p[a * 3 + 2] + q[3] <= 0 &&
                q[0] * p[b * 3] + q[1] * p[b * 3 + 1] + q[2] * p[b * 3 + 2] + q[3] <= 0 &&
                q[0] * p[c * 3] + q[1] * p[c * 3 + 1] + q[2] * p[c * 3 + 2] + q[3] <= 0) { separated = true; break; }
          }
          if (separated) continue;
          let at = count++;
          while (at && ids[at - 1] > id) { ids[at] = ids[at - 1]; at--; }
          ids[at] = id;
        }
      }
    }
    for (let j = 0; j < count; j++) local.push(cuts[ids[j]]);
    if (local.length) window.NYC.clipTerrainFace(a, b, c, local, pos, nrm, idx, true);
    else idx.push(a, b, c);
  }
  out.idx = idx;
}

// Move an appended block back to its reserved insertion point. An in-place splice/rotation avoids spreading millions
// of support records into function arguments or retaining a second registry. Order within both blocks is preserved.
function insertTail(array, insertion, start) {
  if (insertion === start || start === array.length) return;
  const reverse = (a, b) => { while (a < b) { const item = array[a]; array[a++] = array[b]; array[b--] = item; } };
  reverse(insertion, start - 1); reverse(start, array.length - 1); reverse(insertion, array.length - 1);
}

// Arrays from js/drape.js as one cell's geometry. Clip in doubles, then draw/register exactly the same final Float32
// facets. The cell is drawn as a range of a ground page (below), never as a mesh of its own.
function drapedCell(out, name, cuts) {
  if (cuts.length) clipCurbFaces(out, cuts);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(out.nrm, 3));
  g.setIndex(out.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(out.idx, 1) : new THREE.Uint16BufferAttribute(out.idx, 1));
  g.computeBoundingSphere();
  // Capture the final Float32 Drape facets, before cells are paged/culling changes.
  if (name !== 'SFCurbs') window.NYC.RideGeometry?.addTriangles(g.attributes.position.array, g.index.array,
    name === 'SFParkLawns' ? 'grass' : 'pavement', { replacesTerrain: true, packed: true });
  return g;
}

// Ground pages (city-coreground, 2026-11-30). Downtown's kerb tops, kerb faces and lawns used to be one mesh per
// 512 m cell and material: one draw per cell in view (180 from Twin Peaks). A page holds several cells of one
// material in one vertex/index buffer, cells laid out in a serpentine row order so that the cells one frustum sees are
// mostly contiguous. The page is drawn by a few "run" meshes that share its buffers: each draws one contiguous range
// of cells that pass exactly the test the old per-cell mesh passed (Three's Frustum.intersectsObject on the cell's
// own bounding sphere). Same vertices, same triangles in the same order inside each cell, same material: only the
// number of submissions changes. Nothing is rewritten on the GPU after construction; per frame and pass the cost is
// the old per-cell sphere tests plus a few integer writes.
// Selection happens twice with identical input: at collection (Mesh.intersectsFrustum, to decide which run meshes
// enter the render list) and at the actual draw (onBeforeRender, from the drawing camera), because a shadow camera
// can collect its list between the eye's collection and the eye's submission.
// Options (core terrain, js/terrain-mesh.js): `enabled(owner)` says whether a cell is currently drawn from the page
// (a terrain tile is, only while it publishes exactly its coarsest geometry; otherwise its own mesh draws it), and
// `version()` changes whenever that answer may have changed. `geometryUserData` is copied onto each run geometry;
// `sharesPipelineWith` makes the lead share an existing mesh's pipeline in the start-up pre-compile.
const RUN_SPHERE = new THREE.Sphere(), RUN_CLIP = new THREE.Matrix4(), RUN_FRUSTUM = new THREE.Frustum();
function groundPage(group, name, material, cells, IndexType, options = {}) {
  const { enabled = null, version = null, geometryUserData = null, sharesPipelineWith = null } = options;
  const n = cells.length;
  let vertices = 0, indices = 0;
  for (const c of cells) { vertices += c.geometry.attributes.position.count; indices += c.geometry.index.count; }
  const pos = new Float32Array(vertices * 3), nrm = new Float32Array(vertices * 3), idx = new IndexType(indices);
  // Per cell: first index, index count, first vertex, vertex count, build order (tests reconstruct the old meshes).
  const start = new Uint32Array(n), count = new Uint32Array(n), first = new Uint32Array(n), size = new Uint32Array(n);
  const order = new Uint32Array(n), spheres = new Array(n), owners = new Array(n), bounds = new THREE.Sphere();
  let v = 0, i = 0;
  for (let k = 0; k < n; k++) {
    const g = cells[k].geometry, nv = g.attributes.position.count, ni = g.index.count, src = g.index.array;
    pos.set(g.attributes.position.array, v * 3); nrm.set(g.attributes.normal.array, v * 3);
    for (let j = 0; j < ni; j++) idx[i + j] = src[j] + v;
    start[k] = i; count[k] = ni; first[k] = v; size[k] = nv; order[k] = cells[k].order;
    spheres[k] = g.boundingSphere; owners[k] = cells[k].owner;
    if (k) bounds.union(g.boundingSphere); else bounds.copy(g.boundingSphere);
    v += nv; i += ni;
    cells[k] = null; // the cell's own arrays are garbage now (phone startup memory)
  }
  const position = new THREE.BufferAttribute(pos, 3), normal = new THREE.BufferAttribute(nrm, 3);
  const index = new THREE.BufferAttribute(idx, 1);
  const box = new THREE.Box3().setFromBufferAttribute(position);
  // Selection scratch: two run lists (collection, draw), each [first index, index count] per run.
  const collect = new Uint32Array(n * 2), draw = new Uint32Array(n * 2), clip = new Float64Array(16);
  const page = { cells: { start, count, first, size, order, spheres, owners }, runs: 0, drawRuns: 0, camera: null, version: -1 };
  let lead = null;
  const select = (frustum, matrixWorld, out) => {
    let runs = 0, open = false;
    for (let k = 0; k < n; k++) {
      if (enabled && !enabled(owners[k])) { open = false; continue; }
      RUN_SPHERE.copy(spheres[k]).applyMatrix4(matrixWorld);
      if (frustum.intersectsSphere(RUN_SPHERE)) {
        if (open) out[runs * 2 - 1] += count[k];
        else { out[runs * 2] = start[k]; out[runs * 2 + 1] = count[k]; runs++; open = true; }
      } else open = false;
    }
    return runs;
  };
  const whole = out => { out[0] = 0; out[1] = indices; return 1; };
  const meshes = [];
  for (let r = 0; r < n; r++) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', position); g.setAttribute('normal', normal); g.setIndex(index);
    g.boundingSphere = bounds; g.boundingBox = box;
    if (geometryUserData) Object.assign(g.userData, geometryUserData);
    g.setDrawRange(0, r ? 0 : indices);
    const mesh = new THREE.Mesh(g, material);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    if (r) mesh.userData.sharesPipelineWith = meshes[0];
    else { mesh.userData.groundPage = page; if (sharesPipelineWith) mesh.userData.sharesPipelineWith = sharesPipelineWith; }
    mesh.intersectsFrustum = r ? function () {
      // Warm-up and compilation draw the lead unculled: it then draws the whole page alone.
      return lead.frustumCulled !== false && lead.visible && r < page.runs;
    } : function (frustum) {
      // An array camera (XR) gets the whole page, tested by its union sphere, on both sides of the draw.
      page.runs = frustum instanceof THREE.FrustumArray ? (THREE.Mesh.prototype.intersectsFrustum.call(this, frustum) ? 1 : 0)
        : select(frustum, this.matrixWorld, collect);
      return page.runs > 0;
    };
    mesh.onBeforeRender = function (_renderer, _scene, camera) {
      if (lead.frustumCulled === false || camera.isArrayCamera) { page.camera = null; page.drawRuns = whole(draw); }
      else {
        RUN_CLIP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        const e = RUN_CLIP.elements;
        const current = version ? version() : 0;
        let same = page.camera === camera && page.version === current;
        for (let k = 0; same && k < 16; k++) same = clip[k] === e[k];
        if (!same) {
          clip.set(e); page.camera = camera; page.version = current;
          RUN_FRUSTUM.setFromProjectionMatrix(RUN_CLIP, camera.coordinateSystem, camera.reversedDepth);
          page.drawRuns = select(RUN_FRUSTUM, lead.matrixWorld, draw);
        }
      }
      const geometry = this.geometry;
      if (r < page.drawRuns) { geometry.drawRange.start = draw[r * 2]; geometry.drawRange.count = draw[r * 2 + 1]; this.count = 1; }
      else { geometry.drawRange.start = 0; geometry.drawRange.count = 0; this.count = 0; }
    };
    meshes.push(mesh);
    group.add(mesh);
  }
  lead = meshes[0];
  return meshes;
}

// Serpentine page order over the 512 m cells (rows north to south, alternate rows reversed), then pages of at most
// 65,536 vertices on both tiers, so every index stays 16-bit as the per-cell meshes were (one 32-bit page per material
// would save more draws but adds 17 MB of index and a large construction transient: rejected for tablets and phones).
const PAGE_VERTICES = 65536;
function addGroundPages(group, batches, limit = PAGE_VERTICES, options = {}) {
  const meshes = [];
  for (const { name, material, cells } of batches) {
    cells.sort((a, b) => a.iz - b.iz || (a.iz & 1 ? b.ix - a.ix : a.ix - b.ix) || a.order - b.order);
    let from = 0;
    while (from < cells.length) {
      let to = from, vertices = 0;
      while (to < cells.length && (to === from || vertices + cells[to].geometry.attributes.position.count <= limit)) {
        vertices += cells[to].geometry.attributes.position.count; to++;
      }
      // a lone oversized cell keeps 32-bit, as before
      meshes.push(...groundPage(group, name, material, cells.slice(from, to), vertices > 65536 ? Uint32Array : Uint16Array, options));
      for (let k = from; k < to; k++) cells[k] = null;
      from = to;
    }
  }
  return meshes;
}

// Interim ground outside the core (PLAN P5-1): the 16 m DEM grid (data/terrain-region.bin) as 2 km chunks, so the
// landmarks beyond the core (Sutro Tower, the Palace of Fine Arts, the Golden Gate's south end) stand on their real
// hills until phase 6's region terrain. Bare ground, coloured by slope; quads all on the water or all inside the core's
// own terrain are skipped, vertices on the water drop 4 m under it (the seawall rule, P2-2) and those under the core's
// terrain 1.5 m (no z-fighting where the two overlap). Receives shadows, casts none
function buildRegionGround(region) {
  const group = new THREE.Group();
  group.name = 'SFRegionGround';
  // finer DEM patches over some sites (GEO.landmarks[...].detail: Alcatraz's cliffs), checked before the region's
  const details = Object.values(window.NYC.GEO.landmarks).filter((s) => s.detail).map((s) => {
    const d = s.detail, h = new Float32Array(d.h.length);
    for (let k = 0; k < h.length; k++) h[k] = d.h[k] / 10;
    const patch = { x0: d.x0, z0: d.z0, step: d.step, nx: d.nx, nz: d.nz, h, rect: true };
    Terrain.patches.unshift(patch);
    return patch;
  });
  const inDetail = (x, z) => details.some((d) => x > d.x0 + (region?.step || 8) && z > d.z0 + (region?.step || 8) && x < d.x0 + (d.nx - 1) * d.step - (region?.step || 8) && z < d.z0 + (d.nz - 1) * d.step - (region?.step || 8));
  for (const d of details) addGroundMesh(group, d, () => false, null);
  if (region) addGroundMesh(group, region, inDetail, details.length ? (x, z) => details.some((d) => x >= d.x0 && z >= d.z0 && x <= d.x0 + (d.nx - 1) * d.step && z <= d.z0 + (d.nz - 1) * d.step) : null);
  return group;
}
// A ground patch as 2 km chunks (CH cells): `skip(x, z)` cells (all four corners) are left out, `under(x, z)` vertices
// sit 0.5 m low (under a finer patch's edge)
function addGroundMesh(group, p, skip, under) {
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 });
  const water = Terrain.waterLevel;
  const cx0 = Terrain.originX + Terrain.cell, cz0 = Terrain.originZ + Terrain.cell;
  const cx1 = Terrain.originX + (Terrain.w - 2) * Terrain.cell, cz1 = Terrain.originZ + (Terrain.h - 2) * Terrain.cell;
  const inCore = (x, z) => x > cx0 && x < cx1 && z > cz0 && z < cz1;
  const lowland = new THREE.Color(0x6f6c56), upland = new THREE.Color(0x5e6a45), rock = new THREE.Color(0x6e6558), c = new THREE.Color();
  const CH = 128;
  for (let cj = 0; cj < p.nz - 1; cj += CH) {
    for (let ci = 0; ci < p.nx - 1; ci += CH) {
      const nx = Math.min(CH, p.nx - 1 - ci) + 1, nz = Math.min(CH, p.nz - 1 - cj) + 1;
      const pos = new Float32Array(nx * nz * 3), col = new Float32Array(nx * nz * 3);
      const wet = new Uint8Array(nx * nz), core = new Uint8Array(nx * nz);
      for (let j = 0; j < nz; j++) {
        for (let i = 0; i < nx; i++) {
          const gi = ci + i, gj = cj + j, k = j * nx + i, y = p.h[gj * p.nx + gi];
          const x = p.x0 + gi * p.step, z = p.z0 + gj * p.step;
          wet[k] = y <= water + 0.05 ? 1 : 0;
          core[k] = inCore(x, z) || skip(x, z) ? 1 : 0;
          pos[k * 3] = x; pos[k * 3 + 1] = wet[k] ? water - 4 : inCore(x, z) ? y - 1.5 : under && under(x, z) ? y - 0.5 : y; pos[k * 3 + 2] = z;
          const gx = p.h[gj * p.nx + Math.min(p.nx - 1, gi + 1)] - p.h[gj * p.nx + Math.max(0, gi - 1)];
          const gz = p.h[Math.min(p.nz - 1, gj + 1) * p.nx + gi] - p.h[Math.max(0, gj - 1) * p.nx + gi];
          const slope = Math.hypot(gx, gz) / (2 * p.step);
          const n = (Math.sin(x * 0.0131 + z * 0.0097) + Math.sin(x * 0.0043 - z * 0.0061)) * 0.25 + 0.5;
          c.copy(lowland).lerp(upland, Math.min(1, Math.max(0, (y - 40) / 120)) * 0.7 + n * 0.3).lerp(rock, Math.min(1, Math.max(0, (slope - 0.35) * 2.5)));
          col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
        }
      }
      const idx = [];
      for (let j = 0; j + 1 < nz; j++) {
        for (let i = 0; i + 1 < nx; i++) {
          const k = j * nx + i, q = [k, k + 1, k + nx, k + nx + 1];
          if (q.every((v) => wet[v]) || q.every((v) => core[v])) continue;
          idx.push(k, k + nx, k + 1, k + 1, k + nx, k + nx + 1);
        }
      }
      if (!idx.length) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = 'SFRegionGroundChunk';
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
}

// Follow the mapped pedestrian streets, retaining the hillside beside them.
// The tread width and finish are estimates. The highest ground across each
// tread defines its level; equal levels coalesce into natural landings.
function buildHillWalks(group, concrete, stairCuts=[], building=null) {
  const graph = GEO.roadGraph;
  if (!graph) return;
  const treadPos = [], wallPos = [], rise = .14, ride = window.NYC.RideGeometry;
  const stairs=window.NYC.sfStairs;
  stairs.begin();
  const treadUV = [], wallUV = [], posts = [], railVertices = [], railIndices = [];
  const hedge = [], gates = [], pathPos = [], pathUV = [];
  const lumber=[], painted=[], woodPosts=[], fern=[], cushions=[], blooms=[];
  const gardenTrees=window.NYC.filbertTreeSites=[];
  const light=window.NYC.worldTier==='light';
  function beam(target,a,b,width,depth) {
    const dir=b.clone().sub(a), length=dir.length();
    target.push(new THREE.Matrix4().compose(a.clone().lerp(b,.5),
      new THREE.Quaternion().setFromUnitVectors(up,dir.normalize()),new THREE.Vector3(width,length,depth)));
  }
  // Three small meshes for the whole walk. Vary a clump's radius, colour
  // and orientation rather than putting a scaled street tree at each root.
  const greens=[0x456a32,0x668343,0x718e4f,0x3d694b];
  const petals=[0xaf3558,0xc95065,0xe9ddd0,0xa84137];
  const cottagePaths=[];
  function plant(list,x,y,z,radius,height,angle,tint){
    for(const path of cottagePaths){
      const t=THREE.MathUtils.clamp(((x-path.x)*path.dx+(z-path.z)*path.dz)/path.lengthSq,0,1);
      if(Math.hypot(x-path.x-t*path.dx,z-path.z-t*path.dz)<.43+radius)return;
    }
    list.push({matrix:new THREE.Matrix4().makeRotationY(angle)
      .scale(new THREE.Vector3(radius,height,radius)).setPosition(x,y,z),tint});
  }
  function drift(x,z,surface,seed,side){
    const phase=seed*2.39996+side,variation=.5+.5*Math.sin(seed*1.719+side);
    const flowering=Math.sin(x*.39+z*.62)>.44;
    for(let k=0;k<(light?2:5);k++){
      const angle=phase+k*2.39996,spread=.26*Math.sqrt(k);
      const px=x+Math.cos(angle)*spread,pz=z+Math.sin(angle)*spread,y=surface(px,pz);
      const r=.20+.10*variation+.05*Math.sin(angle),h=.14+r*(.8+.5*Math.cos(k));
      const tint=greens[(seed+k)%4];
      plant(k%3===0?cushions:fern,px,y,pz,r,h,angle,tint);
      if(flowering && k===0 && seed%3===0){
        for(let j=0;j<(light?1:4);j++){
          const t=angle+j*1.8;
          plant(blooms,px+.11*Math.cos(t),y+h*.78,pz+.11*Math.sin(t),.049,.066,t,petals[seed%4]);
        }
      }
    }
  }
  const doors=window.NYC.hillDoorSites || [], usedDoors=new Set();
  delete window.NYC.hillDoorSites;
  function gardenGate(x,z,ux,uz,side,ground){
    const yaw=Math.atan2(ux,uz);
    const base=ground(x,z);
    if(building?.(x,z,1.4) || Math.abs(base-ground(x+ux,z+uz))>.42)return;
    const matrix=(x,y,z,w,h,d)=>new THREE.Matrix4().makeRotationY(yaw)
      .scale(new THREE.Vector3(w,h,d)).setPosition(x,y,z);
    for(let i=0;i<7;i++){
      const s=(i-3)*.155,post=Math.abs(i-3)===3,h=post?.94:.70;
      gates.push(matrix(x+ux*s,base+h/2,z+uz*s,.07,h,post?.09:.105));
    }
    gates.push(matrix(x,base+.24,z,.058,.075,.99),matrix(x,base+.56,z,.058,.075,.99));
    ride?.addBox({x,y:base+.42,z},{x:.035,y:.42,z:.52},yaw,{source:'garden-gate'});
    for(const s of [-1.65,-1.08,1.14,1.72]){
      const px=x+ux*s-uz*.30*side,pz=z+uz*s+ux*.30*side;
      if(building?.(px,pz,.64))continue;
      hedge.push(matrix(px,ground(px,pz)+.24,pz,.51,.43,.63));
    }
  }
  const quad = (out,p,q,r,s) => out.push(...p,...q,...r,...p,...r,...s);
  const vertex = (p,h) => [p.x,h,p.z];
  const pipe = new THREE.CylinderGeometry(.037,.037,1,8);
  const up = new THREE.Vector3(0,1,0);
  function handrail(p,q,drawnInWood=false) {
    const direction = q.clone().sub(p), length = direction.length();
    const centre = p.clone().lerp(q,.5);
    const rotation = new THREE.Quaternion().setFromUnitVectors(up,direction.normalize());
    const matrix=new THREE.Matrix4().compose(centre,rotation,new THREE.Vector3(1,length,1));
    const point=new THREE.Vector3(), first=railVertices.length/3;
    for(let i=0;!drawnInWood && i<pipe.attributes.position.count;i++) {
      point.fromBufferAttribute(pipe.attributes.position,i).applyMatrix4(matrix);
      railVertices.push(point.x,point.y,point.z);
    }
    if(!drawnInWood)for(const i of pipe.index.array) railIndices.push(first+i);
    const along = Math.hypot(q.x-p.x,q.z-p.z), yaw = Math.atan2(q.x-p.x,q.z-p.z);
    const slices = Math.max(1,Math.ceil(Math.abs(q.y-p.y)/.10));
    for(let i=0;i<slices;i++) {
      ride?.addBox(p.clone().lerp(q,(i+.5)/slices),{x:.037,y:.037+Math.abs(q.y-p.y)/(2*slices),z:along/(2*slices)},yaw,{source:'hill-rail'});
    }
  }
  const terrainAt=(x,z)=>Terrain.groundAt(x,z)+(window.NYC.blockAt(x,z)?CURB_H:0);
  // Keep Montgomery's two street elevations. Ease only the steep lip on the
  // pedestrian crossing; feather the asphalt back into the original crossfall.
  function montgomeryCrossing() {
    const ax=-219.4, az=-1470.2, bx=-229.2, bz=-1468.7;
    const length=Math.hypot(bx-ax,bz-az), dx=(bx-ax)/length, dz=(bz-az)/length;
    const rows=24, offsets=[-3,-1.2,0,1.2,3], positions=[], indices=[];
    const head=terrainAt(bx,bz)+.025;
    for(let i=0;i<=rows;i++){
      const d=length*i/rows;
      for(let j=0;j<offsets.length;j++){
        const o=offsets[j], x=ax+dx*d-dz*o, z=az+dz*d+dx*o;
        const ground=terrainAt(x,z), blend=Math.min(1,(3-Math.abs(o))/1.8);
        const lift=Math.max(0,head-.55*(length-d)-ground);
        positions.push(x,ground+.012+blend*lift,z);
        if(i && j){
          const k=i*offsets.length+j, a=k-offsets.length;
          indices.push(a-1,a,k,k,a-1+offsets.length,a-1);
        }
      }
    }
    const geom=new THREE.BufferGeometry();
    geom.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    geom.setIndex(indices); geom.computeVertexNormals();
    const mesh=new THREE.Mesh(geom,new THREE.MeshStandardMaterial({color:0x55565b,roughness:.97}));
    mesh.name='MontgomeryPedestrianCrossing'; mesh.receiveShadow=true; group.add(mesh);
    ride?.addTriangles(geom.attributes.position.array,indices,'pavement',{source:'montgomery-crossing',replacesTerrain:true});
  }
  function flight(ax, az, bx, bz, half, timber, cliff) {
    const length = Math.hypot(bx-ax,bz-az);
    if (length < .2) return;
    const vx=(bx-ax)/length,vz=(bz-az)/length;
    // The quarry apron is wide enough for alternating runs roughly parallel
    // to the contours. Round the turns so the two cheeks never close the route.
    const at=(d,w)=>new THREE.Vector3(ax+vx*d-vz*w,0,az+vz*d+vx*w);
    const path=new THREE.CurvePath(),legs=[];
    const flights=cliff?Math.ceil((Math.abs(terrainAt(ax,az)-terrainAt(bx,bz))/rise-20)/16)+2:1;
    if(cliff){
      let point=at(0,0);
      const station=i=>{const t=i/(flights-1);return length*(.73*t+.27*t**4);};
      for(let i=0;i<flights;i++){
        const d=station(i),side=i%2?1:-1;
        const w=i===flights-1?0:side*(i===0||i===flights-2?5.4:3.2),end=at(d,w);
        const start=path.getLength()||0;
        path.add(new THREE.LineCurve3(point,end));
        legs.push([start,path.getLength()]);
        point=end;
        if(i===flights-1)break;
        const next=station(i+1),radius=(next-d)/2,mid=at(d+radius,w+side*radius);
        // Two quarter circles: a radius wider than the flight prevents the
        // inside cheek folding over itself. The entire turn is a level landing.
        const k=.55228475*radius;
        path.add(new THREE.CubicBezierCurve3(point,at(d,w+side*k),at(d+radius-k,w+side*radius),mid));
        point=at(next,w);
        path.add(new THREE.CubicBezierCurve3(mid,at(d+radius+k,w+side*radius),at(next,w+side*k),point));
      }
    }else path.add(new THREE.LineCurve3(at(0,0),at(length,0)));
    const len=path.getLength(),count=Math.ceil(len/.075);
    function cross(i) {
      const t=i/count, p=path.getPointAt(t),dir=path.getTangentAt(t);
      const nx=dir.x,nz=dir.z, norm=Math.hypot(nx,nz);
      return [-half,0,half].map(side=>{
        // Keep sections ordered across the sharp quarry turns. Rotating the
        // inside cheek through the apex used to invert its corner triangles.
        const x=p.x-nz*side/norm,z=p.z+nx*side/norm;
        return {x,z,y:terrainAt(x,z)};
      });
    }
    let ux=vx,uz=vz;
    function step(a,b,y,descending,openTurn) {
      const ring = [a[0],a[2],b[2],b[0]];
      const floor = timber ? y-.16 : Math.min(y,...ring.map(p=>p.y),a[1].y,b[1].y)-.4;
      stairs.remember(ring,y);
      quad(treadPos,...ring.map(p=>vertex(p,y)));
      const depth = Math.hypot(b[1].x-a[1].x,b[1].z-a[1].z);
      ux=(b[1].x-a[1].x)/depth; uz=(b[1].z-a[1].z)/depth;
      const near = descending ? depth : 0, far = depth-near;
      const wooden=timber && (!cliff || Math.hypot(a[1].x-ax,a[1].z-az)>6.5);
      const board=wooden ? 16 : 0;
      treadUV.push(board,near,board+2*half,near,board+2*half,far,board,near,board+2*half,far,board,far);
      for(let i=0;i<4;i++){
        const p=ring[i], q=ring[(i+1)%4];
        quad(wallPos,vertex(q,y),vertex(p,y),vertex(p,floor),vertex(q,floor));
        wallUV.push(board,y,board+depth,y,board+depth,floor,board,y,board+depth,floor,board,floor);
      }
      // A narrow cast cheek continues down into the bank on either side.
      for(const side of openTurn || timber?[]:[-1,1]) {
        const i=side<0?0:2, p=a[i], q=b[i], dx=-uz*side*.16, dz=ux*side*.16;
        const outside = v => ({x:v.x+dx,z:v.z+dz});
        const cheek = side<0?[outside(p),p,q,outside(q)]:[p,outside(p),outside(q),q];
        const top=Math.max(y+.085,stairs.bankMaximum(cheek,Terrain)+.04);
        const base=Math.min(floor,Terrain.groundAt(p.x+dx,p.z+dz)-.15,Terrain.groundAt(q.x+dx,q.z+dz)-.15);
        quad(wallPos,...cheek.map(v=>vertex(v,top)));
        wallUV.push(0,1,.16,1,.16,1,0,1,.16,1,0,1);
        for(let j=0;j<4;j++) {
          const s=cheek[j],t=cheek[(j+1)%4];
          quad(wallPos,vertex(t,top),vertex(s,top),vertex(s,base),vertex(t,base));
          wallUV.push(0,top,depth,top,depth,base,0,top,depth,base,0,base);
        }
        ride?.addPrism(cheek,base,top,{source:'hill-cheek'});
      }
    }
    const sections=Array.from({length:count+1},(_,i)=>cross(i));
    const crown=sections.map(row=>Math.max(...row.map(p=>p.y))+.055);
    crown[0]=sections[0][1].y+.025; crown[count]=sections[count][1].y+.025;
    // Pick the landings on the surveyed profile before designing each flight.
    // Never propagate an uphill design height back into the street entrance.
    const joins=[0];
    for(let i=1;i<count;i++) {
      const last=joins.at(-1);
      if((i-last)*len/count>=4 && Math.abs(crown[i]-crown[last])>=1.75 && (count-i)*len/count>=3)joins.push(i);
    }
    joins.push(count);
    const levels=new Float64Array(count),landing=new Uint8Array(count);
    for(let j=1;j<joins.length;j++) {
      const a=joins[j-1],b=joins[j],dh=crown[b]-crown[a];
      const landingSamples=Math.min(Math.round((cliff?1.2:.75)*count/len),Math.floor((b-a)/4));
      const risers=Math.max(1,Math.ceil(Math.abs(dh)/rise));
      for(let i=a;i<b;i++){
        const f=Math.max(0,Math.min(1,(i+.5-a-landingSamples)/(b-a-2*landingSamples)));
        levels[i]=crown[a]+Math.round(f*risers)*dh/risers;
        landing[i]=f===0 || f===1;
      }
    }
    // Fit a longitudinal profile above the hillside. Limit the grade in
    // distance along the walking line rather than propagating a riser count
    // backwards from a high corner into the approach.
    const ds=len/count, grade=.65;
    const profile=sections.map((row,i)=>Math.max(row[1].y+.035,crown[i],levels[Math.min(i,count-1)]));
    for(let i=1;i<=count;i++)profile[i]=Math.max(profile[i],profile[i-1]-grade*ds);
    for(let i=count-1;i>=0;i--)profile[i]=Math.max(profile[i],profile[i+1]-grade*ds);
    for(let i=0;i<=count;i++)profile[i]=Math.min(profile[i],crown[0]+grade*i*ds,crown[count]+grade*(count-i)*ds);
    const datum=crown[0];
    for(let i=0;i<count;i++)levels[i]=datum+rise*Math.floor((profile[i]-datum+.000001)/rise);
    levels[0]=crown[0];levels[count-1]=crown[count];
    if(cliff) {
      const totalRisers=Math.ceil(Math.abs(crown[count]-datum)/rise);
      const stepRise=(crown[count]-datum)/totalRisers;
      const atLeg=i=>i===0?0:i===flights?totalRisers:10+Math.round((totalRisers-20)*(i-1)/(flights-2));
      let leg=0;
      for(let i=0;i<count;i++){
        const d=(i+.5)*ds;
        while(leg+1<legs.length && d>=legs[leg+1][0])leg++;
        const [start,end]=legs[leg],foot=start+(leg===0?1.5:0),head=end-(leg===flights-1?1.5:0);
        const t=Math.max(0,Math.min(1,(d-foot)/(head-foot)));
        levels[i]=datum+stepRise*(atLeg(leg)+Math.round(t*(atLeg(leg+1)-atLeg(leg))));
        landing[i]=d>=head||d<=foot;
      }
    }
    // Cut one continuous garden into the DEM. A lower run constrains the bank
    // beside it; an upper run can stand clear on posts over the same hillside.
    let plantBanks;
    function buildGardenBank() {
      const extent=cliff?11:3.8, apron=cliff?4:0, bankLength=length+apron;
      const cols=Math.ceil(2*extent/.65), rows=Math.ceil(bankLength/.65);
      const samples=sections.filter((_,i)=>i%4===0 || i===count);
      const heights=[], positions=[], colors=[], indices=[];
      function fitted(x,z) {
        let ceiling=Infinity;
        for(let j=0;j<samples.length;j++){
          const p=samples[j][1], y=levels[Math.min(j*4,count-1)];
          const clear=Math.max(0,Math.hypot(x-p.x,z-p.z)-half-.65);
          ceiling=Math.min(ceiling,y-.46+1.5*clear);
        }
        return Math.min(terrainAt(x,z)-.03,ceiling);
      }
      const atGrid=(i,j)=>at(bankLength*i/rows,extent*(2*j/cols-1));
      for(let i=0;i<=rows;i++)for(let j=0;j<=cols;j++){
        const p=atGrid(i,j), margin=Math.min(j,cols-j,i,rows-i);
        const original=terrainAt(p.x,p.z), y=THREE.MathUtils.lerp(original,fitted(p.x,p.z),Math.min(1,margin/2));
        heights.push(y);positions.push(p.x,y,p.z);
        const stone=cliff && i/rows<.12, shade=.76+.17*Math.sin(i*.76+j*.81)+.11*Math.sin(y*2.3+j*.62);
        const col=new THREE.Color(stone?0x6f6556:0x75a35a).multiplyScalar(shade);
        colors.push(col.r,col.g,col.b);
        const k=heights.length-1;
        if(i && j)indices.push(k-cols-2,k-cols-1,k,k-cols-2,k,k-1);
      }
      const corners=[atGrid(0,0),atGrid(0,cols),atGrid(rows,cols),atGrid(rows,0)];
      stairCuts.push(stairs.footprint(corners));
      // Surface metres along and across the grid (3D chord sums), so the ivy keeps its
      // leaf scale on a steep face instead of stretching into stripes down the fall line.
      const surfaceUV=new Float32Array(heights.length*2),W=cols+1;
      const chord=(a,b)=>Math.hypot(positions[3*a]-positions[3*b],heights[a]-heights[b],positions[3*a+2]-positions[3*b+2]);
      for(let i=0;i<=rows;i++)for(let j=0;j<=cols;j++){
        const k=i*W+j;
        // Start from the bank's corner in world metres: each bank its own leaf pattern.
        surfaceUV[2*k]=i?surfaceUV[2*(k-W)]+chord(k,k-W):positions[0];
        surfaceUV[2*k+1]=j?surfaceUV[2*(k-1)+1]+chord(k,k-1):positions[2];
      }
      const geo=new THREE.BufferGeometry();
      geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
      geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
      geo.setAttribute('uv',new THREE.BufferAttribute(surfaceUV,2));
      geo.setIndex(indices);geo.computeVertexNormals();
      const bank=new THREE.Mesh(geo,window.NYC.filbertBankMaterial?.() ?? new THREE.MeshStandardMaterial({vertexColors:true,roughness:1}));
      bank.name='FilbertGardenBank';bank.receiveShadow=true;group.add(bank);
      ride?.addTriangles(geo.attributes.position.array,indices,'grass',{source:'filbert-garden-bank',replacesTerrain:true,merge:false});
      // Sample the two triangles actually drawn in the containing grid cell.
      function surface(x,z) {
        const along=(x-ax)*vx+(z-az)*vz, across=(z-az)*vx-(x-ax)*vz;
        if(along<0 || along>length+apron || Math.abs(across)>extent)return terrainAt(x,z);
        const u=Math.min(along/bankLength*rows,rows-.00001);
        const v=Math.min((across/extent+1)*cols/2,cols-.00001);
        const i=Math.floor(u),j=Math.floor(v), k=i*(cols+1)+j, a=u-i,b=v-j;
        return heights[k]*(1-Math.max(a,b))+heights[k+cols+2]*Math.min(a,b)
          +heights[k+1]*Math.max(0,b-a)+heights[k+cols+1]*Math.max(0,a-b);
      }
      plantBanks=()=>{
        // A second layer on the shoulders, outside the linear rail-side planting.
        // Keep larger branches off the walking width and out of the cottage bays.
        const spacing=light?3:1;
        for(let i=2;i<rows-2;i+=spacing)for(let j=2;j<cols-2;j+=spacing){
          const seed=i*(cols+1)+j;
          const p=atGrid(i+.36*Math.sin(seed*7.3),j+.41*Math.cos(seed*1.7));
          if(cliff && i/rows<.12 || building?.(p.x,p.z,.65))continue;
          if(samples.some(row=>Math.hypot(row[1].x-p.x,row[1].z-p.z)<half+1.1))continue;
          if(Math.cos(p.x*.66+p.z*.29)+Math.sin(p.z*.85)<-.65)continue;
          drift(p.x,p.z,surface,seed,1);
        }
      };
      return surface;
    }
    const bankAt=timber?buildGardenBank():terrainAt;
    const runs=[];
    let start=0;
    for(let i=1;i<=count;i++)if(i===count || Math.abs(levels[i]-levels[start])>1e-7 || cliff && (i-start)*len/count>.55) {
      runs.push({start,end:i,y:levels[start]});
      const openTurn=cliff && (count-start)*ds<1.6 || Math.hypot(ax+152.1,az+1480.9)<.1 && start*ds<1.6;
      step(sections[start],sections[i],levels[start],levels[Math.min(i,count-1)]<levels[start],openTurn);
      start=i;
    }
    stairs.registerSupport(sections,runs,ride);
    const openings=[];
    if(!cliff){
      let previous=-Infinity;
      for(let i=1;i<count-1;i++){
        if(!landing[i] || i*ds<7 || (count-i)*ds<7 || i*ds-previous<19)continue;
        // Use the actual entry bay selected by the frontage builder. Don't
        // break a rail for a path that leads only to a side wall.
        const centre=sections[i][1];
        let target=null, nearest=10;
        for(const door of doors){
          if(usedDoors.has(door))continue;
          const dx=door[0]-centre.x,dz=door[1]-centre.z,d=Math.hypot(dx,dz);
          if(d<nearest && d>half+1.3 && Math.abs(dx*vx+dz*vz)<d*.72){nearest=d;target=door;}
        }
        if(!target)continue;
        const side=Math.sign((target[0]-centre.x)*-vz+(target[1]-centre.z)*vx);
        const edge=sections[i][side<0?0:2], dx=target[0]-edge.x, dz=target[1]-edge.z;
        const length=Math.hypot(dx,dz), nx=-dz/length, nz=dx/length;
        if(building?.(edge.x+dx*.5,edge.z+dz*.5,.35))continue;
        const at=(t,offset)=>{
          const x=edge.x+t*dx+nx*offset,z=edge.z+t*dz+nz*offset;
          return [x,t===0?levels[i]+.09:bankAt(x,z)+.04,z];
        };
        for(let k=0;k<5;k++){
          const a=at(k/5,-.43),b=at(k/5,.43),c=at((k+1)/5,.43),d=at((k+1)/5,-.43);
          quad(pathPos,a,b,c,d);pathUV.push(0,0,.86,0,.86,.8,0,0,.86,.8,0,.8);
        }
        cottagePaths.push({x:edge.x,z:edge.z,dx,dz,lengthSq:length*length});
        gardenGate(edge.x+dx*.52,edge.z+dz*.52,nx,nz,side,bankAt);
        openings.push({at:i*ds,side});usedDoors.add(target);previous=i*ds;
      }
    }
    plantBanks?.();
    if(timber) {
      const stride=light?2.0:1.05;
      let trees=0;
      for(let d=1.4,n=0;d<len-1;d+=stride,n++)for(const side of [-1,1]){
        const i=Math.min(count-1,Math.round(d/ds)),edge=sections[i][side<0?0:2], dir=path.getTangentAt(i/count);
        const offset=side*(.62+.22*(1+Math.sin(n*2.1))),x=edge.x-dir.z*offset,z=edge.z+dir.x*offset;
        if(openings.some(o=>o.side===side&&Math.abs(o.at-d)<1.4) || building?.(x,z,.45)
          || sections.some(r=>Math.hypot(r[1].x-x,r[1].z-z)<half+.48))continue;
        const y=bankAt(x,z);
        drift(x,z,bankAt,n,side);
        if(!light && cliff && trees<2 && d>len*(.33+.23*trees) && side===(trees?1:-1)){
          gardenTrees.push({x,y,z,species:0,scale:.76+.11*trees,tier:1});
          trees++;
        }
      }
    }
    // Grow drifts against the outside of the cheeks. On a switchback the
    // next flight can be closer than the bank, so test all the sections.
    for(let i=0,clump=0;!timber && i<count;i+=Math.ceil((cliff?2.8:6.5)/ds),clump++){
      if(i*ds<3 || (count-i)*ds<3 || landing[i])continue;
      const dir=path.getTangentAt(i/count), side=clump%2?1:-1;
      const edge=sections[i][side<0?0:2];
      for(let k=0;k<(cliff?7:4);k++){
        const along=(k%3-1)*.48, away=(.78+.41*Math.floor(k/3))*side;
        const x=edge.x+dir.x*along-dir.z*away,z=edge.z+dir.z*along+dir.x*away;
        if(building?.(x,z,.38) || sections.some(row=>Math.hypot(row[1].x-x,row[1].z-z)<half+.38))continue;
        if(openings.some(p=>p.side===side && Math.abs(p.at-i*ds)<2))continue;
        const r=.28+.14*((k+clump)%3);
        hedge.push(new THREE.Matrix4().makeScale(r*1.3,r*.72,r).setPosition(x,terrainAt(x,z)+r*.35,z));
      }
    }
    // The quarry flight cuts into the hillside. Remove only the terrain and
    // old curb faces directly beneath the tread strip, at every terrain LOD.
    const cutRuns=cliff?runs:[{start:0,end:count,y:Math.min(...levels)}];
    for(const {start,end,y} of cutRuns){
      const a=sections[start],b=sections[end];
      const cut=stairs.footprint([a[0],a[2],b[2],b[0]]);
      // Paving finishes above the clipped terrain. The lower hillside stays
      // intact under supported spans, including the stair's open approaches.
      cut.planes.push([0,1,0,-y+.035]);
      stairCuts.push(cut);
    }
    const bays=Math.ceil(len/1.65);
    for(const side of [-1,1]) {
      let previous;
      for(let i=0;i<=bays;i++) {
        if(cliff && len*(1-i/bays)<1.6 || Math.hypot(ax+152.1,az+1480.9)<.1 && i*len/bays<1.6){previous=null;continue;}
        const n=Math.round(i*count/bays), edge=sections[n][side<0?0:2];
        const index=Math.min(n,count-1), y=levels[index]+.085;
        if(openings.some(p=>p.side===side && Math.abs(p.at-n*ds)<1.2)){previous=null;continue;}
        if (landing[index] && i>0 && i<bays) {previous=null;continue;}
        const dir=path.getTangentAt(n/count); ux=dir.x;uz=dir.z;
        const post=new THREE.Vector3(edge.x-uz*side*.08,y+.49,edge.z+ux*side*.08);
        const wooden=timber && (!cliff || Math.hypot(edge.x-ax,edge.z-az)>6.5);
        if(wooden)woodPosts.push(new THREE.Matrix4().makeScale(.074,.98,.074).setPosition(post));
        else posts.push(post);
        if(timber){
          const bottom=bankAt(post.x,post.z), height=y-bottom;
          if(height>.16){
            const centre={x:post.x,y:(bottom+y)/2,z:post.z};
            lumber.push(new THREE.Matrix4().makeScale(.105,height,.105).setPosition(centre.x,centre.y,centre.z));
            ride?.addBox(centre,{x:.0525,y:height/2,z:.0525},0,{source:'filbert-trestle'});
          }
        }
        ride?.addBox(post,{x:.037,y:.49,z:.037},0,{source:'hill-post'});
        const tip=post.clone(); tip.y+=.49;
        if(previous) {
          if(timber){
            const a=previous.clone(),b=tip.clone();a.y-=1.18;b.y-=1.18;
            beam(lumber,a,b,.10,.15);
          }
          if(wooden)beam(painted,previous,tip,.074,.074);
          handrail(previous,tip,wooden);
        }
        previous=tip;
      }
    }
  }
  // Residential sidewalk follows the street longitudinally. Across its
  // width it stays level, with fill only on the downhill side.
  function residentialWalk(ax,az,bx,bz) {
    const length=Math.hypot(bx-ax,bz-az), dx=(bx-ax)/length,dz=(bz-az)/length;
    const sections=Math.ceil(length/1.5),position=[], indices=[];
    let last, lastRail;
    for(let i=0;i<=sections;i++) {
      const t=i/sections, cx=ax+(bx-ax)*t,cz=az+(bz-az)*t;
      // The two projecting house fronts narrow the downhill walk. Bring its
      // edge around their measured projections, blending across the frontage.
      const distance=t*length;
      // Stay streetward of the continuous row of trees and the western
      // lamp. Threading back between individual trunks leaves pinch points.
      const shift=3.3*Math.min(1,distance/10,(length-distance)/10);
      const at=o=>({x:cx-dz*o,z:cz+dx*o}), inner=at(-6.1+shift),outer=at(-8.1+shift);
      const y=terrainAt(inner.x,inner.z)+.035;
      position.push(...vertex(outer,y),...vertex(inner,y));
      const bottom=Terrain.groundAt(outer.x,outer.z)-.1;
      if(last){
        const k=2*i;indices.push(k-2,k-1,k+1,k-2,k+1,k);
        quad(wallPos,vertex(outer,y),vertex(last.outer,last.y),vertex(last.outer,last.bottom),vertex(outer,bottom));
        wallUV.push(0,1,1,1,1,0,0,1,1,0,0,0);
        const ring=[last.outer,last.inner,inner,outer];
        ride?.addPrism(ring,Math.min(bottom,last.bottom,last.y,y)-.1,Math.min(last.y,y)-.015,{source:'residential-fill'});
      }
      const entrance=[14,32,123,136].some(d=>Math.abs(distance-d)<1.25);
      if(y-bottom>.6 && !entrance){
        const tip=new THREE.Vector3(outer.x,y+.98,outer.z);
        const post=tip.clone();post.y-=.49;posts.push(post);
        ride?.addBox(post,{x:.037,y:.49,z:.037},0,{source:'hill-post'});
        if(lastRail)handrail(lastRail,tip);
        lastRail=tip;
      } else lastRail=null;
      last={outer,inner,y,bottom};
    }
    const geom=new THREE.BufferGeometry();geom.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
    geom.setIndex(indices);geom.computeVertexNormals();
    const mesh=new THREE.Mesh(geom,new THREE.MeshStandardMaterial({color:0xb3aaa0,roughness:.95}));
    mesh.name='ChestnutSidewalk';mesh.receiveShadow=true;group.add(mesh);
    ride?.addTriangles(geom.attributes.position.array,indices,'pavement',{source:'residential-walk',replacesTerrain:true});
  }
  montgomeryCrossing();
  for(const [a,b,ni,, , ,inner,flags] of graph.links){
    const name=graph.names[ni], x=graph.nodes[a*2], z=graph.nodes[a*2+1];
    const telegraph=(flags & 8) && (name==='GREENWICH ST' || name==='FILBERT ST') && x>-450 && x<0;
    const chestnut=name==='CHESTNUT ST' && x < -1560 && x > -1563 && z < -1570;
    if(!telegraph && !chestnut)continue;
    const pts=[x,z,...inner,graph.nodes[b*2],graph.nodes[b*2+1]];
    for(let j=2;j<pts.length;j+=2) {
      if(chestnut) residentialWalk(pts[j-2],pts[j-1],pts[j],pts[j+1]);
      else flight(pts[j-2],pts[j-1],pts[j],pts[j+1],x>-119?.85:1.2,name==='FILBERT ST'&&x>-219,name==='FILBERT ST'&&x>-119);
    }
  }
  for(const [pos,uv,name] of [[treadPos,treadUV,'HillWalkLandings'],[wallPos,wallUV,'HillWalkRetainingEdges'],[pathPos,pathUV,'HillWalkGardenPaths']]){
    if(!pos.length)continue;
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    geo.computeVertexNormals();
    const mesh=new THREE.Mesh(geo,concrete);
    mesh.name=name;mesh.receiveShadow=true;group.add(mesh);
    window.NYC.SFWaterfrontKit?.registerEyePart(mesh);
  }
  if(posts.length) {
    const steel=new THREE.MeshStandardMaterial({color:0x65706e,roughness:.62,metalness:.24});
    const uprights=new THREE.InstancedMesh(pipe,steel,posts.length);
    const matrix=new THREE.Matrix4().makeScale(1,.98,1);
    posts.forEach((p,i)=>uprights.setMatrixAt(i,matrix.setPosition(p)));
    uprights.name='HillWalkRailPosts';
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(railVertices,3));
    geometry.setIndex(railIndices);
    geometry.computeVertexNormals();
    const rails=new THREE.Mesh(geometry,steel);
    rails.name='HillWalkHandrails';
    group.add(uprights,rails);
  }
  // A fern fan has five folded fronds, two triangles apiece. A flowering
  // cushion is a low eight-face crown. The centres are the instance roots.
  const fanVertices=[];
  for(let i=0;i<5;i++){
    const t=i*2.39996,dx=Math.cos(t),dz=Math.sin(t),lift=.62+.29*Math.sin(i*2.1);
    const left=[dx*.49-dz*.23,lift,dz*.49+dx*.23],right=[dx*.49+dz*.23,lift,dz*.49-dx*.23];
    fanVertices.push(0,0,0,...left,...right,...left,dx,lift*.83,dz,...right);
  }
  const fan=new THREE.BufferGeometry();fan.setAttribute('position',new THREE.Float32BufferAttribute(fanVertices,3));fan.computeVertexNormals();
  const crown=new THREE.OctahedronGeometry(1).scale(1,.57,1).translate(0,.43,0);
  for(const [items,geo,name] of [[fern,fan,'Ferns'],[cushions,crown,'Shrubs'],[blooms,new THREE.OctahedronGeometry(1),'Blossoms']]){
    if(!items.length){geo.dispose();continue;}
    const mat=new THREE.MeshStandardMaterial({roughness:1,side:THREE.DoubleSide,
      emissive:name==='Blossoms'?0x391723:0x172513});
    const mesh=new THREE.InstancedMesh(geo,mat,items.length);
    // Distance culling uses the bounds of the planted batch.
    for(let i=0;i<items.length;i++){
      mesh.setMatrixAt(i,items[i].matrix);
      mesh.setColorAt(i,new THREE.Color(items[i].tint));
    }
    mesh.computeBoundingSphere();mesh.frustumCulled=true;
    mesh.userData.detailDistance=95;
    mesh.name='Filbert'+name;group.add(mesh);
  }
  for(const [matrices,name,geometry,color] of [
    [painted,'FilbertPaintedRails',new THREE.BoxGeometry(1,1,1),0xa7b5a4],
    [lumber,'FilbertTimberFrame',new THREE.BoxGeometry(1,1,1),0x544238],
    [woodPosts,'FilbertPaintedPosts',new THREE.BoxGeometry(1,1,1),0xa7b5a4],
    [hedge,'HillWalkGardenShrubs',new THREE.IcosahedronGeometry(1,1),0x536c41],
    [gates,'HillWalkCottageGates',new THREE.BoxGeometry(1,1,1),0x86725e]
  ]){
    if(!matrices.length){geometry.dispose();continue;}
    const mesh=new THREE.InstancedMesh(geometry,new THREE.MeshStandardMaterial({color,roughness:.94}),matrices.length);
    mesh.name=name;
    matrices.forEach((m,i)=>mesh.setMatrixAt(i,m));
    group.add(mesh);
  }
}

function buildSFGround(scene, { deferCurbSurfaces = false } = {}) {
  const group = new THREE.Group();
  group.name = 'SFGround';

  // 1. The bay
  const water = new THREE.Mesh(new THREE.PlaneGeometry(60000, 60000, 1, 1).rotateX(-Math.PI / 2), createWaterMaterial());
  water.position.y = Terrain.waterLevel;
  water.name = 'SFBay';
  group.add(water);

  // 2. Land: the terrain surface (its own group, outside the static culling: its tiles rebuild as the camera moves)
  const terrain = buildTerrainMesh(scene);

  // 3. Navigation metadata is immediate; main defers only the curb drawing/registration until grade cuts exist.
  // Snapshot the original patch selection (not the height buffers): later regional installation and main's temporary
  // patchesEnabled=false must not change any uncut Drape vertices or central-difference normals at the core boundary.
  let curbTerrain = { ...Terrain, patches: (Terrain.patches || []).slice() };
  const topInsertion = window.NYC.ride?.tops.length ?? 0, meshInsertion = group.children.length;
  let finished = false;
  const sidewalks = [];
  for (const b of BLOCKS) {
    if (b.poly.length < 3) continue;
    sidewalks.push({ minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ, block: b });
  }

  let stairCuts;
  function prepareHillWalks(mappedBuilding) {
    if(stairCuts)return;
    stairCuts=[];
    buildHillWalks(group,window.NYC.flightConcrete(),stairCuts,mappedBuilding);
  }

  function finishCurbSurfaces(terrainCuts = [], gradeTopStart = 0, mappedBuilding=null) {
    if (finished) return;
    finished = true;
    const tops = window.NYC.ride?.tops, topStart = tops?.length ?? 0, meshStart = group.children.length;
    try {
      const cuts = curbCavityCuts(terrainCuts, tops, gradeTopStart, topStart);
      if(window.NYC.SFWharf){
        cuts.push(window.NYC.SFWharf.fishingBasinCut());
        // A separate drowned corner of block 10 lies west of the main fishing basin.
        cuts.push({minX:-1737,maxX:-1716,minZ:-2182,maxZ:-2158,planes:[[1,0,0,1737],[-1,0,0,-1716],
          [0,0,1,2182],[0,0,-1,-2158],[0,-1,0,Terrain.waterLevel+window.NYC.CURB_H+.07]]});
      }
      const ground = (x, z) => curbTerrain.groundAt(x, z), normal = (x, z, o) => curbTerrain.normalAt(x, z, o);
      // Group blocks by cell first (same cell order and same block order within each cell), then Drape and finish one
      // cell at a time: only one cell's plain JS vertex arrays exist at once (phone startup memory). Drape is a pure
      // function of the block ring and the snapshotted terrain, so every cell's arrays are unchanged.
      const cells = new Map();
      function addBlock(b) {
        const key = Math.floor((b.minX + b.maxX) / 2 / CELL) + ',' + Math.floor((b.minZ + b.maxZ) / 2 / CELL);
        let c = cells.get(key);
        if (!c) cells.set(key, (c = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity, blocks: [] }));
        c.minX = Math.min(c.minX, b.minX); c.maxX = Math.max(c.maxX, b.maxX);
        c.minZ = Math.min(c.minZ, b.minZ); c.maxZ = Math.max(c.maxZ, b.maxZ);
        c.blocks.push(b);
      }
      const sites=waterfrontCuts(scene.getObjectByName('SFStreetDetails'));
      for (const {block} of sidewalks) addBlock(block);
      for (const [i,flat] of (window.NYC.DATA?.curbVerges || []).entries()) {
        const poly = [];
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (let i = 0; i < flat.length; i += 2) {
          const x = flat[i], z = flat[i+1];
          poly.push({x,z});
          minX = Math.min(minX,x); maxX = Math.max(maxX,x);
          minZ = Math.min(minZ,z); maxZ = Math.max(maxZ,z);
        }
        addBlock({poly,minX,maxX,minZ,maxZ,boundary:new Set(window.NYC.DATA.vergeBoundaries[i]),ramps:window.NYC.DATA.vergeRamps[i]});
      }
      const sidewalkMat = createSidewalkMaterial(), curbMat = createCurbMaterial(), lawnMat = createParkLawnMaterial(false);
      prepareHillWalks(mappedBuilding);
      cuts.push(...stairCuts, ...(window.NYC.siteTerrainCuts || []));
      if(window.NYC.sfStairs)window.NYC.sfStairs.cuts=stairCuts;
      const woodland = createParkLawnMaterial(false, true);
      let islandTris = 0, built = 0;
      const batches = [sidewalkMat, curbMat, lawnMat, woodland].map((material, i) =>
        ({ name: ['SFCurbIslands', 'SFCurbs', 'SFParkLawns', 'SFParkLawns'][i], material, cells: [] }));
      for (const [key, c] of cells) {
        const comma = key.indexOf(','), ix = +key.slice(0, comma), iz = +key.slice(comma + 1);
        const keep = (b, geometry) => b.cells.push({ geometry, ix, iz, order: built++ });
        c.top = { pos: [], nrm: [], idx: [] }; c.curb = { pos: [], nrm: [], idx: [] }; c.lawn = { pos: [], nrm: [], idx: [] };
        const underTrees = {pos: [], nrm: [], idx: []};
        for (const b of c.blocks) {
          // kerb ramps: mapped verge ramps, or a site's own at its crossings: points [x, z, ...] (same lowering) or a
          // function (x, z) => metres to lower the top and kerb face by (0 … CURB_H), for a shaped ramp with flares
          const ramps = b.ramps?.length ? b.ramps : window.NYC.coreSiteRamps?.(b);
          const ring = Drape.densify(b.poly, ramps && (ramps.length || typeof ramps === 'function') ? .65 : OUTLINE_STEP,b.boundary);
          if (b.parkName === 'Telegraph Hill - Pioneer Park' && !b.median) {
            Drape.polygon(ring, ground, normal, CURB_H + .012, underTrees);
            Drape.wall(ring, ground, -CURB_BURY, CURB_H + .012, c.curb);
            continue;
          }
          const bed=typeof ramps === 'function' ? (x,z)=>ground(x,z)-ramps(x,z) : ramps?.length ? (x,z)=>{
            let distance=3;
            for(let i=0;i<ramps.length;i+=2)distance=Math.min(distance,Math.hypot(x-ramps[i],z-ramps[i+1]));
            return ground(x,z)-CURB_H*Math.max(0,Math.min(1,(3-distance)/1.4));
          }:ground;
          Drape.polygon(ring, bed, normal, CURB_H, c.top);
          Drape.wall(ring, bed, -CURB_BURY, CURB_H, c.curb);
          // A site may own a block's lawns (outlines it supplies): drawn and registered here, in the shared page.
          const siteLawns = window.NYC.coreSiteLawns?.(b);
          if (siteLawns) for (const flat of siteLawns) {
            const outline = [];
            for (let i = 0; i < flat.length; i += 2) outline.push({x: flat[i], z: flat[i + 1]});
            Drape.polygon(Drape.densify(outline, OUTLINE_STEP), ground, normal, CURB_H + 0.012, c.lawn);
          } else if (b.park > 0.5 && !b.median && b.parkName !== 'Union Square' && b.parkName !== 'Joseph L Alioto Performing Arts Piazza') {
            const lawns = window.NYC.DATA?.curbLawns?.[b.id];
            if (!lawns) Drape.polygon(ring, ground, normal, CURB_H + 0.012, c.lawn);
            else for (const flat of lawns) {
              const outline = [];
              for (let i = 0; i < flat.length; i += 2) outline.push({x: flat[i], z: flat[i + 1]});
              Drape.polygon(Drape.densify(outline, OUTLINE_STEP), ground, normal, CURB_H + 0.012, c.lawn);
            }
          }
        }
        const local = cuts.filter(cut => overlaps(c, cut));
        const topsOnly=local.concat(sites.filter(site=>overlaps(c,site)));
        // A site's own paving and lawns replace the block top inside its convex cuts (not its lawns or kerb faces).
        const siteTops=(window.NYC.coreSiteTopCuts?.() || []).filter(cut=>overlaps(c,cut));
        if (c.top.idx.length) keep(batches[0], drapedCell(c.top, 'SFCurbIslands', siteTops.length ? topsOnly.concat(siteTops) : topsOnly));
        if (c.curb.idx.length) keep(batches[1], drapedCell(c.curb, 'SFCurbs', local));
        if (c.lawn.idx.length) keep(batches[2], drapedCell(c.lawn, 'SFParkLawns', topsOnly));
        if (underTrees.idx.length) keep(batches[3], drapedCell(underTrees, 'SFParkLawns', topsOnly));
        islandTris += (c.top.idx.length + c.curb.idx.length + c.lawn.idx.length + underTrees.idx.length) / 3;
        c.top = c.curb = c.lawn = c.blocks = null; // this cell's plain arrays are garbage now
      }
      addGroundPages(group, batches);
      if (tops) insertTail(tops, topInsertion, topStart);
      insertTail(group.children, meshInsertion, meshStart);
      console.info(`[ground] ${BLOCKS.length} curb islands (${cells.size} cells, ${islandTris} triangles), ${pierCount} piers (box ${GEO.box.name})`);
    } finally { curbTerrain = null; }
  }

  // 4. Piers (OSM outlines): concrete decks on the bay, level with the shore they leave from (the highest ground under
  //    their outline)
  const deck = new THREE.MeshStandardNodeMaterial({ color: 0x8c8880, roughness: 0.8, metalness: 0.04 });
  const pierTop = (ring) => Math.max(...ring.map((p) => Terrain.groundAt(p.x, p.z))) + 0.1;
  const piers = [], waterfront = window.NYC.SFEmbarcadero;
  const resources = waterfront?.pierResources();
  window.NYC.SFPier39?.build(group, resources);
  window.NYC.SFWharf?.build(group, resources);
  const mappedPiers = WATERFRONT_PIERS.filter((p) => p.ring && p.ring.length > 2);
  for (const p of mappedPiers) {
    const dressed = waterfront?.landings.has(Math.round(p.cx));
    const top = p.name === 'Hyde Street Pier' && window.NYC.SFWharf
      ? window.NYC.SFWharf.hydeDeckLevel(p)
      : dressed ? waterfront.deckHeight(p) : Math.max(pierTop(p.ring), Terrain.waterLevel);
    const bottom = dressed ? top - .58 : Terrain.waterLevel - 0.3;
    const R = window.NYC.RideGeometry;
    R?.addTop(p.ring, top, 'pavement', { layered: true, shore: true });
    R?.addPrism(p.ring, bottom, top); // actual slab/sides, not a water-plane lid
    const geo = prism(p.ring, bottom, top);
    if (p.name === 'Hyde Street Pier') window.NYC.SFWharf?.hydeLanding(group, resources, p, top);
    if (dressed) waterfront.dressPier(group, resources, p, top);
    if (dressed && p.name === 'Pier 7') {
      const mesh = new THREE.Mesh(geo, waterfront.boardMaterial(geo));
      mesh.name = 'Pier 7 timber deck';
      mesh.receiveShadow = mesh.castShadow = true;
      group.add(mesh);
    } else piers.push(geo);
  }
  if (piers.length) group.add(merged(piers, deck, 'SFPiers', { cast: true }));
  const pierCount = mappedPiers.length; // the retained one-shot finalizer must not capture the unmerged construction geometries

  scene.add(group);
  // Omit the same regional scenery for the phone default or explicit ?region=0.
  if (window.NYC.DATA?.lightTerrain) scene.add(buildRegionGround(null));
  if (window.NYC.DATA && (window.NYC.DATA.region || window.NYC.DATA.fullRegion) && (window.NYC.regionEnabled ?? (new URLSearchParams(location.search).get('region') !== '0'))) scene.add(buildRegionGround(window.NYC.DATA.fullRegion ? null : window.NYC.DATA.region));
  if (!deferCurbSurfaces) finishCurbSurfaces();
  return { group, terrain, sidewalks, prepareHillWalks, finishCurbSurfaces, footprints: [], colliders: [], highwayLanes: [] };
}

Object.assign(window.NYC, { buildSFGround, addGroundPages });
})();
