(function () {
// Shared construction-time pier kit. Coordinates are metres, Y up. Each batch
// becomes one spatially bounded mesh; no individual plank, sill or pile is a draw.
const N = window.NYC;
const T = N.THREE;
const siteMeshes = new WeakSet();
const eyeOnly = new WeakSet();

// Module level: a closure made inside publishCells would keep its construction scope alive for the session.
const PART_NEVER_DRAWN = () => false;
function batch({ facadeLighting = false } = {}) {
  const positions = [], colours = [], palette = new Map();
  const glow = facadeLighting ? [] : null;
  function triangle(a, b, c, tint, night = 0) {
    positions.push(...a, ...b, ...c);
    if (glow) {
      if (Array.isArray(night)) glow.push(night[0]/255,night[1]/255,night[2]/255);
      else glow.push(night / 255, night / 255, night / 255);
    }
    if (!palette.has(tint)) palette.set(tint, new T.Color(tint));
    const { r, g, b: blue } = palette.get(tint);
    for (let i = 0; i < 3; i++) colours.push(r, g, blue);
  }
  function quad(a, b, c, d, tint, night) {
    triangle(a, b, c, tint, night);
    triangle(a, c, d, tint, night);
  }
  function finish(parent, material, name) {
    if (!positions.length) return;
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(colours, 3));
    if (glow) g.setAttribute('facadeNight', new T.Float32BufferAttribute(glow, 1));
    g.computeVertexNormals(); g.computeBoundingSphere(); g.computeBoundingBox();
    g.userData.sfStaticGeometry = true; // phone memory: CPU copy released after upload (js/geometry-residency.js)
    const mesh = new T.Mesh(g, material);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    siteMeshes.add(mesh);
    parent.add(mesh);
    return mesh;
  }
  return { triangle, quad, finish };
}

// Run pages (city-perf3, 2026-11-29). Kit vertices are baked in parent coordinates. All eligible parts under one
// parent with the same shadow role, face sides, render order and attribute set share ONE vertex buffer, laid out by
// material and then along a Hilbert curve (64 m) of their centres, so the parts one camera sees are mostly
// contiguous. Each material is drawn by a few "run" meshes, as sf-ground.js::groundPage draws the kerbs: a run is a
// contiguous range of parts that pass exactly the test a part was drawn by on its own (its own visibility and its
// own bounding sphere through Frustum.intersectsObject). Casters are drawn in the sun passes the same way over the
// whole buffer with the kit's position-only depth material, on the shadow layer. Same vertices, same triangles in
// the same order inside each part, same materials: only the number of submissions changes. Selection runs at
// collection and again in onBeforeRender from the drawing camera (a shadow pass can collect between the eye's
// collection and the eye's draw); it writes draw ranges only, never a buffer. The parts stay in the scene (other
// code toggles their visibility) but no longer draw themselves.
const RUN_CLIP = new T.Matrix4(), RUN_FRUSTUM = new T.Frustum();
function hilbert(x, z) {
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
// parts: [first, last) of `members` (page order), drawn with `material`; returns the run meshes (lead first).
function runMeshes(parent, members, first, last, attributes, material, shadow, bounds) {
  const n = last - first, maxRuns = Math.ceil(n / 2);
  const start = new Uint32Array(n), count = new Uint32Array(n);
  for (let k = 0; k < n; k++) {
    const r = members[first + k].geometry.drawRange;
    start[k] = r.start; count[k] = r.count;
  }
  const collect = new Uint32Array(maxRuns * 2), draw = new Uint32Array(maxRuns * 2), clip = new Float64Array(16);
  const page = { runs: 0, drawRuns: 0, camera: null, stamp: 0, drawStamp: -1 };
  const select = (frustum, out) => {
    let runs = 0, open = false;
    for (let k = 0; k < n; k++) {
      const part = members[first + k];
      // a page may span top-level roots: a part under another root also needs that root visible
      if (part.visible && (part.parent === parent || part.parent.visible) && frustum.intersectsObject(part)) {
        if (open) out[runs * 2 - 1] += count[k];
        else { out[runs * 2] = start[k]; out[runs * 2 + 1] = count[k]; runs++; open = true; }
      } else open = false;
    }
    return runs;
  };
  const meshes = [];
  let lead = null;
  const apply = (mesh, r, list, runs) => {
    const range = mesh.geometry.drawRange;
    if (r < runs) { range.start = list[r * 2]; range.count = list[r * 2 + 1]; mesh.count = 1; }
    else { range.start = 0; range.count = 0; mesh.count = 0; }
  };
  for (let r = 0; r < maxRuns; r++) {
    const g = new T.BufferGeometry();
    for (const [name, a] of Object.entries(attributes)) if (!shadow || name === 'position') g.setAttribute(name, a);
    g.boundingBox = bounds.box; g.boundingSphere = bounds.sphere;
    g.setDrawRange(start[0], r ? 0 : count.reduce((s, c) => s + c, 0));
    const mesh = new T.Mesh(g, material);
    mesh.name = members[first].name + (shadow ? ' • shadow run' : ' • run');
    mesh.renderOrder = members[first].renderOrder;
    mesh.castShadow = shadow;
    mesh.receiveShadow = !shadow;
    if (shadow) mesh.layers.set(N.SHADOW_PROXY_LAYER);
    if (r) mesh.userData.sharesPipelineWith = meshes[0];
    mesh.intersectsFrustum = r ? function () {
      // Warm-up and compilation draw the lead unculled: it then draws the whole range alone.
      return lead.frustumCulled !== false && lead.visible && r < page.runs;
    } : function (frustum) {
      page.stamp++; // part visibility may have changed since the last draw-side selection
      page.runs = frustum instanceof T.FrustumArray ? (members.slice(first, last).some(p => p.visible) ? 1 : 0)
        : select(frustum, collect);
      if (frustum instanceof T.FrustumArray) { collect[0] = start[0]; collect[1] = count.reduce((s, c) => s + c, 0); }
      // Admission only: never write a draw range here. A sun pass collects this page in the middle of the eye's
      // draws (its shadow map is rendered when the first lit object is drawn), after this page's onBeforeRender.
      return page.runs > 0;
    };
    mesh.onBeforeRender = function (_renderer, _scene, camera) {
      if (lead.frustumCulled === false || camera.isArrayCamera) {
        page.camera = null; draw[0] = start[0]; draw[1] = count.reduce((s, c) => s + c, 0); page.drawRuns = 1;
      } else {
        RUN_CLIP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        const e = RUN_CLIP.elements;
        let same = page.camera === camera && page.drawStamp === page.stamp;
        for (let k = 0; same && k < 16; k++) same = clip[k] === e[k];
        if (!same) {
          clip.set(e); page.camera = camera; page.drawStamp = page.stamp;
          RUN_FRUSTUM.setFromProjectionMatrix(RUN_CLIP, camera.coordinateSystem, camera.reversedDepth);
          page.drawRuns = select(RUN_FRUSTUM, draw);
        }
      }
      apply(this, r, draw, page.drawRuns);
    };
    meshes.push(mesh);
    parent.add(mesh);
  }
  lead = meshes[0];
  // Tests and QA read the layout and the last collection back.
  lead.userData.kitRuns = { parts: members.slice(first, last), runs: meshes,
    collected: () => Array.from({ length: page.runs }, (_, r) => [collect[r * 2], collect[r * 2 + 1]]) };
  for (let k = first; k < last; k++) members[k].userData.sharesPipelineWith = lead;
  return meshes;
}

// Plain kit materials (city-perf3 item 4): several site modules each create the same vertex-coloured standard
// material (no nodes, no maps). Parameter-identical plain materials become one object (same shader, same uniform
// values: the same pixels), so their parts share run pages. Such a material reads only position, normal and colour:
// other attributes on its parts (an unused facadeNight or uv) are dropped, which also lets pages of top-level roots
// with an identity transform (SFGround, SFStreetDetails, ManhattanCityBlocks, SFLandmarks) be shared.
const PLAIN_KEYS = ['name', 'opacity', 'transparent', 'alphaTest', 'side', 'shadowSide', 'vertexColors', 'flatShading', 'fog',
  'roughness', 'metalness', 'emissiveIntensity', 'envMapIntensity', 'depthWrite', 'depthTest', 'colorWrite', 'blending',
  'polygonOffset', 'polygonOffsetFactor', 'polygonOffsetUnits', 'toneMapped', 'dithering', 'premultipliedAlpha', 'visible',
  'forceSinglePass', 'alphaToCoverage', 'lights', 'wireframe', 'stencilWrite'];
function plainSignature(m) {
  if (m.constructor !== T.MeshStandardNodeMaterial || !m.vertexColors || Object.keys(m.userData).length || m.clippingPlanes) return null;
  for (const [k, v] of Object.entries(m)) if (v != null && v !== false && (/Node$/.test(k) || /Map$/.test(k) || k === 'map')) return null;
  return JSON.stringify([...PLAIN_KEYS.map(k => m[k]), m.defines ?? null, m.color.r, m.color.g, m.color.b, m.emissive.r, m.emissive.g, m.emissive.b]);
}
const PLAIN_ATTRIBUTES = new Set(['position', 'normal', 'color']);

function publishCells(scene) {
  const banks = new Map();
  const identity = new T.Matrix4();
  const plain = new Map(), sharedRoot = o => o.parent === scene && o.matrixWorld.equals(identity) && o.matrix.equals(identity);
  scene.traverse(mesh => {
    if (!siteMeshes.has(mesh) || (!mesh.castShadow && !eyeOnly.has(mesh)) || !mesh.receiveShadow || !mesh.visible ||
        !mesh.frustumCulled || mesh.geometry.index || !mesh.matrix.equals(identity) || mesh.layers.mask !== 1) return;
    const m = mesh.material;
    if (m.transparent || m.alphaTest || m.alphaMap || m.map || m.positionNode || m.castShadowNode ||
        m.castShadowPositionNode || m.maskNode || m.maskShadowNode || m.alphaTestNode || m.depthNode ||
        m.displacementMap || m.clippingPlanes || m.wireframe) return;
    const g = mesh.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    if (!g.boundingBox) g.computeBoundingBox();
    const centre = g.boundingSphere.center;
    const signature = plainSignature(m);
    if (signature !== null && g.attributes.normal && g.attributes.color) {
      if (!plain.has(signature)) plain.set(signature, m);
      mesh.material = plain.get(signature);
      for (const name of Object.keys(g.attributes)) if (!PLAIN_ATTRIBUTES.has(name)) g.deleteAttribute(name);
    }
    const key = [sharedRoot(mesh.parent) ? 'roots' : mesh.parent.id, mesh.castShadow, mesh.renderOrder, mesh.material.side,
      mesh.material.shadowSide, Object.keys(g.attributes).sort().join(':')].join('/');
    if (!banks.has(key)) banks.set(key, []);
    banks.get(key).push({ mesh, order: banks.get(key).length, curve: hilbert(centre.x, centre.z) });
  });
  const shadowMaterials = new Map();
  for (const entries of banks.values()) {
    if (entries.length < 2) continue;
    entries.sort((a, b) => a.mesh.material.id - b.mesh.material.id || a.curve - b.curve || a.order - b.order);
    const parts = entries.map(e => e.mesh);
    const parent = parts[0].parent;
    const first = parts[0].geometry;
    const count = parts.reduce((n,part) => n + part.geometry.attributes.position.count, 0);
    const attributes = {};
    for (const name of Object.keys(first.attributes).sort()) {
      const attribute = first.attributes[name];
      const data = new Float32Array(count * attribute.itemSize);
      let offset = 0;
      for (const part of parts) {
        const source = part.geometry.attributes[name].array;
        data.set(source, offset);
        offset += source.length;
      }
      attributes[name] = new T.BufferAttribute(data, attribute.itemSize);
    }
    let offset = 0;
    for (const part of parts) {
      const geometry = part.geometry;
      const size = geometry.attributes.position.count;
      for (const [name,a] of Object.entries(attributes)) geometry.setAttribute(name,a);
      geometry.setDrawRange(offset,size);
      offset += size;
    }
    const bounds = (from, to) => {
      const box = new T.Box3();
      for (let k = from; k < to; k++) box.union(parts[k].geometry.boundingBox);
      return { box, sphere: box.getBoundingSphere(new T.Sphere()) };
    };
    for (let from = 0; from < parts.length;) {
      let to = from + 1;
      while (to < parts.length && parts[to].material === parts[from].material) to++;
      runMeshes(parent, parts, from, to, attributes, parts[from].material, false, bounds(from, to));
      from = to;
    }
    // The parts keep their own bounds and visibility for selection, but no longer submit anything themselves.
    const casts = parts[0].castShadow;
    for (const part of parts) { part.intersectsFrustum = PART_NEVER_DRAWN; part.castShadow = false; part.userData.neverDrawn = true; }
    if (!casts) continue;
    const source = parts[0].material, side = `${source.side}:${source.shadowSide}`;
    if (!shadowMaterials.has(side)) {
      const depth = new T.MeshBasicNodeMaterial({side:source.side});
      depth.shadowSide = source.shadowSide;
      shadowMaterials.set(side, depth);
    }
    runMeshes(parent, parts, 0, parts.length, attributes, shadowMaterials.get(side), true, bounds(0, parts.length));
  }
}

// For a clockwise XZ polygon the left of an edge faces outdoors. Along
// increases to the right when the player stands outside looking at the wall.
function edge(a, b) {
  const ax=a.x??a[0], az=a.z??a[2], bx=b.x??b[0], bz=b.z??b[2];
  const length = Math.hypot(bx - ax, bz - az);
  if (length < .001) return null;
  const dx = (bx - ax) / length, dz = (bz - az) / length;
  return {
    length, dx, dz, angle: Math.atan2(-dz, dx),
    at(along, y, out = 0) {
      return [ax + dx * along - dz * out, y, az + dz * along + dx * out];
    }
  };
}

function panel(batch, frame, left, right, bottom, top, offset, tint, night) {
  batch.quad(frame.at(left, bottom, offset), frame.at(right, bottom, offset),
    frame.at(right, top, offset), frame.at(left, top, offset), tint, night);
}

function beam(batch, frame, left, right, bottom, top, back, front, tint, ride) {
  const p = frame.at;
  const a = p(left, bottom, back), b = p(right, bottom, back);
  const c = p(right, bottom, front), d = p(left, bottom, front);
  const A = p(left, top, back), B = p(right, top, back);
  const C = p(right, top, front), D = p(left, top, front);
  batch.quad(d, c, C, D, tint); batch.quad(b, a, A, B, tint);
  batch.quad(a, d, D, A, tint); batch.quad(c, b, B, C, tint);
  batch.quad(A, D, C, B, tint); batch.quad(a, b, c, d, tint);
  if (ride) {
    const [x,y,z]=frame.limitedProjection ? [ (a[0]+c[0])/2,(bottom+top)/2,(a[2]+c[2])/2 ] :
      p((left+right)/2,(bottom+top)/2,(front+back)/2);
    const depth=frame.limitedProjection?Math.hypot(d[0]-a[0],d[2]-a[2]):front-back;
    ride.addBox({ x, y, z }, { x: (right - left) / 2, y: (top - bottom) / 2, z: depth / 2 },
      frame.angle, { top: true, layered: true });
  }
}

function deckEdge(batch, frame, top, water, full, timber = false) {
  const w = frame.length;
  // Fender boards stay below the riding plane. Mount piles inside this face
  // so a wheel leaving the deck still drops into the existing water recovery.
  panel(batch, frame, 0, w, top - .4, top, .025, timber ? 0x715941 : 0xabaaa1);
  if ((!full && !timber) || top - water < .65) return;
  panel(batch, frame, 0, w, top - .82, top - .46, .042, 0x544537);
  const n = Math.floor(w / (full ? 5.8 : 16));
  for (let i = 0; i < n; i++) {
    const at = w * (i + .5) / n;
    beam(batch, frame, at - .21, at + .21, water - .22, top - .4, -.6, .055, 0x4f4438);
  }
}

function railing(batch, frame, y, start, end, offset, ride) {
  const green = 0x40564c;
  for (const h of [.46, 1.05]) {
    beam(batch, frame, start, end, y + h, y + h + .065, offset - .04, offset + .04, green, ride);
  }
  const spans = Math.ceil((end - start) / 2.75);
  for (let i = 0; i <= spans; i++) {
    const at = start + (end - start) * i / spans;
    beam(batch, frame, at - .042, at + .042, y, y + 1.05, offset - .042, offset + .042, green, ride);
  }
}

// Posts can be built before their walk (and before the core is clipped). Resolve
// the receiving face once the riding sampler owns the finished support planes.
const pendingPools=new WeakMap();
function poolAt(x,y,z,radius){
  const pools=N.lampPools;if(!pools)return;
  let points=pendingPools.get(pools);
  if(!points){points=[];pendingPools.set(pools,points);}
  points.push({x,y,z,radius});
}
function fitLampPools(pools,sampler){
  const points=pendingPools.get(pools);if(!points)return;
  const probe={normal:{}};
  for(const {x,y,z,radius} of points){
    const floor=sampler.cityGround(x,z,probe,y+1.4), n=floor.normal;
    // night look: the promenade lanterns also light the ground (a small round pool; js/sf-lamp-pools.js feed)
    pools.add(x,floor.height,z,radius,undefined,-n.x/n.y,-n.z/n.y,{angle:0,along:4.5,across:4.5});
  }
  pendingPools.delete(pools);
}

function lamp(batch, glass, frame, at, y, offset, ride, inset = 0) {
  const [x,,z] = frame.at(at, y, offset);
  const [px,,pz] = frame.at(at,y,offset-inset);
  poolAt(px,y,pz,inset || 3.5);
  const rings = [[0,.18],[.16,.18],[.27,.12],[.65,.105],[.73,.08],[3.08,.065],
    [3.18,.14],[3.28,.13],[3.69,.235],[3.76,.255],[3.94,.06],[4.03,.025]];
  const point = (r, a) => [x + r[1] * Math.cos(a), y + r[0], z + r[1] * Math.sin(a)];
  for (let j = 1; j < rings.length; j++) {
    const lit = j === 8, n = 8, target = lit ? glass : batch;
    for (let i = 0; i < n; i++) {
      const a = 2 * Math.PI * i / n, b = 2 * Math.PI * (i + 1) / n;
      target.quad(point(rings[j-1], b), point(rings[j-1], a), point(rings[j], a), point(rings[j], b),
        lit ? 0xffe3af : 0x34483e);
      if (lit && i % 2 === 0) {
        const post = r => [r[0], r[1] + .004];
        batch.quad(point(post(rings[j-1]), a + .07), point(post(rings[j-1]), a),
          point(post(rings[j]), a), point(post(rings[j]), a + .07), 0x34483e);
      }
    }
  }
  for (const [bottom, top, radius] of [[0,.27,.18],[.27,.73,.105],[.73,3.18,.075],[3.18,4.03,.19]]) {
    const ring = Array.from({ length: 8 }, (_, i) => ({
      x: x + radius * Math.cos(i * Math.PI / 4), z: z + radius * Math.sin(i * Math.PI / 4)
    }));
    ride?.addPrism(ring, y + bottom, y + top);
  }
}

function bench(batch, frame, at, y, offset, ride) {
  const wood = 0x856544, iron = 0x38483f;
  for (const u of [-.66, .66]) beam(batch, frame, at + u - .065, at + u + .065,
    y, y + .445, offset - .44, offset + .04, iron, ride);
  for (let i = 0; i < 4; i++) beam(batch, frame, at - .98, at + .98, y + .445, y + .5,
    offset - .48 + .128*i, offset - .365 + .128*i, wood, ride);
  for (const u of [-.71,.71]) beam(batch, frame, at + u - .035, at + u + .035,
    y + .5, y + .97, offset + .04, offset + .105, iron, ride);
  for (const h of [.69,.85]) beam(batch, frame, at - .98, at + .98, y + h, y + h + .13,
    offset - .015, offset + .04, wood, ride);
}

function landingProfile(boundary,fraction,run,width,groundAt) {
  const centre = boundary.length * fraction;
  const a = boundary.at(centre, 0), b = boundary.at(centre, 0, run);
  const f=edge(a,b),half=width/2,across=Math.ceil(width/.2);
  const segments=Math.ceil(run/.5),ds=run/segments;
  const contact = side => { const [x,,z] = f.at(run,0,side); return groundAt(x,z)+.045; };
  const bank = Array.from({length:segments+1},(_,j)=>{
    let high=-Infinity;
    for (let k=0;k<=across;k++) {
      const [x,,z]=f.at(j*ds,0,-half+width*k/across);
      high=Math.max(high,groundAt(x,z));
    }
    return high+.11;
  });
  for(let j=segments-1;j>=0;j--)bank[j]=Math.max(bank[j],bank[j+1]-.22*ds);
  return {f,segments,ds,bank,contact};
}

function gangway(batch, boundary, fraction, run, width, deckY, terminal, groundAt, fineContact=false) {
  const steel = 0x53615d, chalk = 0xeae3d1;
  const pieces = Math.ceil(width / (fineContact?.12:.9)), half = width / 2, ride = N.RideGeometry;
  const {f,segments,ds,bank,contact}=landingProfile(boundary,fraction,run,width,groundAt);
  const end=contact(0),surface=[];
  const heights=bank.map((high,j)=>Math.max(high,deckY+(end-deckY)*j/segments));
  heights[0]=deckY;
  const point=(u,side)=>{
    const j=Math.min(segments-1,Math.floor(u/ds)),t=u/ds-j;
    const next=j+1===segments?contact(side):heights[j+1];
    return f.at(u,heights[j]*(1-t)+next*t,side);
  };
  for (let j = 0; j < segments; j++) {
    const u = run * j / segments, v = run * (j+1) / segments;
    for (let i = 0; i < pieces; i++) {
      const left = -half + width * i / pieces, right = -half + width * (i+1) / pieces;
      const A = point(u,left), B = point(u,right), C = point(v,right), D = point(v,left);
      batch.quad(A,B,C,D, terminal ? 0x929b96 : 0xb1a99a);
      surface.push(...A,...B,...C,...A,...C,...D);
      if (i !== 0 && i !== pieces-1) continue;
      const p = i === 0 ? D : B, q = i === 0 ? A : C;
      batch.quad([p[0],p[1]-.24,p[2]],[q[0],q[1]-.24,q[2]],q,p,steel);
    }
  }
  ride?.addTriangles(new Float32Array(surface), null, 'pavement', { layered:true, shore:true });
  if (!terminal) return;
  // White truss gangways, as seen behind the Ferry Building (photo 057).
  // Keep the entire centre open. Each straight side truss has real posts and
  // chords; a horizontal chord steps only at a post, following the tidal ramp.
  const bays = Math.max(1, Math.round(run / 3.5));
  for (const side of [-half,half]) {
    for (let j=0; j<=bays; j++) {
      const u = run*j/bays, h = point(u,side)[1];
      beam(batch,f,u-.065,u+.065,h-.2,h+2.76,side-.065,side+.065,chalk,ride);
      if (j === bays) continue;
      const v = run*(j+1)/bays, h2 = point(v,side)[1];
      for (const y of [h+1.02,h+2.7]) beam(batch,f,u,v,y,y+.075,side-.065,side+.065,chalk,ride);
      // Diagonal between the high chord and handrail, above the low barrier.
      const y0 = h + (j%2 ? 2.7 : 1.05), y1 = h2 + (j%2 ? 1.05 : 2.7);
      const A=f.at(u,y0,side+.038), B=f.at(v,y1,side+.038);
      const C=f.at(v,y1+.12,side+.038), D=f.at(u,y0+.12,side+.038);
      batch.quad(A,B,C,D,chalk); batch.quad(D,C,B,A,chalk);

    }
  }
  for (let j=0;j<bays;j+=2) {
    const u=run*j/bays,h=point(u,0)[1];
    beam(batch,f,u-.08,u+.08,h+2.76,h+2.9,-half,half,chalk,ride);
  }
  // Photo 057: a shallow covered landing at the float end, on the existing
  // posts, with its fascia clear of the higher, landward truss.
  const length=run*Math.min(3,bays)/bays, roof=point(length,0)[1]+3.04;
  beam(batch,f,-.15,length+.15,roof,roof+.22,-half-.26,half+.26,0x8d9992,ride);
  for(const side of [-half,half])
    beam(batch,f,-.15,length+.15,roof-.12,roof+.03,side-.20,side+.20,steel);
}

function inscription(parent,f,text,u,y,v,width,height,ink,paper) {
  const canvas=document.createElement('canvas');canvas.width=512;canvas.height=72;
  const ctx=canvas.getContext('2d');ctx.fillStyle=paper;ctx.fillRect(0,0,512,72);
  ctx.fillStyle=ink;ctx.font='bold 58px Georgia, serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,256,39,482);
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
  const mat=new T.MeshStandardNodeMaterial({map,roughness:.87});
  mat.emissiveNode=N.TSL.texture(map).rgb.mul(N.TSL.smoothstep(.6,1.5,N.cityUniforms.uInteriorGlow)).mul(.65);
  const mesh=new T.Mesh(new T.PlaneGeometry(width,height),mat);mesh.position.set(...f.at(u,y,v));
  mesh.rotation.y=f.angle;mesh.name=text+' inscription';parent.add(mesh);
}
// Cross-sections share mitred edge points. The concrete slab is independent of
// the DEM tongue except at the public landfall. The planked marina walk uses
// the same section builder; its outer fascia follows the deck down to water.
function deckRibbon(batch,points,half,level,timber=false){
  const sections=points.map(([x,z],i)=>{
    const a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)];
    const previous=Math.hypot(x-a[0],z-a[1]),next=Math.hypot(b[0]-x,b[1]-z);
    const ux=previous?(x-a[0])/previous:(b[0]-x)/next;
    const uz=previous?(z-a[1])/previous:(b[1]-z)/next;
    const vx=next?(b[0]-x)/next:ux,vz=next?(b[1]-z)/next:uz;
    // Offset both adjacent straight centre lines by the full half-width;
    // their intersection is the deck corner, even when leg lengths differ.
    const scale=half/(1+ux*vx+uz*vz);
    return [-1,1].map(side=>{
      const px=x-side*scale*(uz+vz),pz=z+side*scale*(ux+vx);
      return [px,level(i,px,pz),pz];
    });
  });
  const positions=[],tint=timber?0xa78b6c:0xc1bdb1;
  for(let i=1;i<sections.length;i++){
    const [a,b]=sections[i-1],[d,c]=sections[i];
    if(!timber)batch.quad(a,b,c,d,tint);
    positions.push(...a,...b,...c,...a,...c,...d);
    const low=Math.min(a[1],b[1],c[1],d[1]);
    N.RideGeometry?.addPrism([a,b,c,d].map(([x,,z])=>({x,z})),low-.62,low-.015);
    for(const [l,r] of [[d,a],[b,c]]){
      const f=edge({x:l[0],z:l[2]},{x:r[0],z:r[2]});
      const top=(l[1]+r[1])*.5;
      panel(batch,f,0,f.length,timber?N.Terrain.waterLevel+.5:top-.65,top,0,timber?0x675145:0xa29b8c);
      for(let u=1;u<f.length;u+=8)beam(batch,f,u-.19,u+.19,N.Terrain.waterLevel-.6,top-.1,-.23,.23,timber?0x564639:0x999588);
      if(!timber && i>1)beam(batch,f,0,f.length,top-.12,top+.63,-.12,.12,0xb9b4a7,N.RideGeometry);
      if(timber && l===d && i>1 && i<sections.length-1){
        beam(batch,f,0,f.length,top,top+.19,-.075,.075,0xa38d70,N.RideGeometry);
        beam(batch,f,0,f.length,top+.91,top+1.02,-.055,.055,0x766551,N.RideGeometry);
        for(let u=.1;u<f.length;u+=3.8)
          beam(batch,f,u-.055,u+.055,top+.19,top+.91,-.055,.055,0x766551,N.RideGeometry);
      }
    }
  }
  if(!timber){
    const [a,b]=sections.at(-1),f=edge({x:a[0],z:a[2]},{x:b[0],z:b[2]});
    beam(batch,f,0,f.length,a[1]-.62,a[1]+.63,-.12,.12,0xb9b4a7,N.RideGeometry);
  }
  const surface=new Float32Array(positions);
  N.RideGeometry?.addTriangles(surface,null,timber?'wood':'pavement',{layered:true,shore:true});
  return surface;
}
function boardMaterial(geo) {
  const canvas = document.createElement('canvas');
  canvas.width=256; canvas.height=128;
  const c = canvas.getContext('2d');
  const shades = ['#967f63','#998269','#a08b70','#927d64','#a38d70','#97856d','#9c896e','#a18a70'];
  c.fillStyle='#675b4b'; c.fillRect(0,0,256,128);
  for (let i=0; i<8; i++) {
    c.fillStyle=shades[i]; c.fillRect(0,i*16,256,15);
    c.fillStyle='#82715c'; c.fillRect((i*71)%247,i*16,1,15);
    for (let j=0;j<4;j++) c.fillRect((i*29+j*63)%243,i*16+2+j*3,8+(i+j)%12,1);
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace; map.wrapS=map.wrapT=T.RepeatWrapping; map.anisotropy=4;
  const pos=geo.getAttribute('position'), uv=geo.getAttribute('uv');
  for (let i=0;i<pos.count;i++) {
    const x=pos.getX(i)-477, z=pos.getZ(i)+1117;
    uv.setXY(i,(.59*x+.808*z)/5,(.808*x-.59*z)/1.64);
  }
  return new T.MeshStandardNodeMaterial({map, roughness:.91});
}

function registerEyePart(mesh) {
  eyeOnly.add(mesh);
  siteMeshes.add(mesh);
}

// Concrete walking tops of the waterfront (Herb Caen Way's seawall walk, Pier 40, the McCovey and South Beach walks):
// the city's sidewalk concrete (1.5 m flags with joints), one shared instance. Their flat pale tint read as a blank
// white slab in the sun. Full only: on the phone world callers keep their plain kit material (no new draw there).
let deckConcrete;
function deckPaving() {
  if (N.DATA?.lightTerrain || typeof N.createSidewalkMaterial !== 'function') return null;
  return (deckConcrete ??= N.createSidewalkMaterial());
}

N.SFWaterfrontKit = { registerPart: mesh => siteMeshes.add(mesh), registerEyePart,
  publishCells, poolAt, fitLampPools, deckRibbon, boardMaterial, deckPaving,
  inscription, landingProfile, gangway, batch, edge, panel, beam, deckEdge, railing, lamp, bench };
})();
