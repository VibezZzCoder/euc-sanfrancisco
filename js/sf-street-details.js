(function () {
// js/sf-street-details.js
// San Francisco's street furniture from the road network (road-network.js), standing on the terrain (P2.10):
// - a signal mast on the near right corner of every signalised approach, its arm reaching over the lanes and its head
//   facing the drivers, lit by the junction's own phase (the lens material reads the mast's ground, the junction's
//   offset in the cycle and its right-of-way group: the same phases traffic.js obeys);
// - a stop sign on the near right corner of every approach with one (DataSF Stop Signs);
// - cobra-head lamps every LAMP_STEP m along the streets, on alternate sides, on the curb islands;
// - a fire hydrant on a corner of every junction;
// - Muni stops (GEO.muniStops, P4.4): a pole with a yellow band at the curb, and a glass shelter behind it where the
//   data says the stop has one and the sidewalk is wide enough;
// - overhead trolleybus wires (GEO.trolley: OSM trolley_wire=yes): a pair of wires 5.6 m over the curb lane of each
//   way the street runs, hung from span wires between poles on both curbs every TROLLEY_SPAN m;
// - parking meters along the curbs downtown (Financial District, SoMa, the Tenderloin, Chinatown);
// - the street trees of the DataSF Street Tree Inventory (GEO.trees, P4.5) that stand on a curb island, in five looks
//   (trees.js species: plane, ficus, palm, elm-like and fine-leaved broadleaf, conifer), sized by trunk diameter.
// No New York street furniture is built in San Francisco (steam stacks, scaffolding sheds, yellow-cab stands and NYC
// signage come from street-details.js and the NYC lot builders, which FEATURES leaves off).
// Returns what main.js expects of buildStreetDetails: { footprints (for traffic to keep clear of), signalClock }.

const { THREE } = window.NYC;
const { mergeGeometries } = window.NYC.Addons;
const { uniform, color, mix, smoothstep } = window.NYC.TSL;
const { blockAt, cityUniforms, CURB_H, SIGNAL_TIMING, createTrafficSignalLensMaterial } = window.NYC;

const LAMP_STEP = 30;
const POLE_H = 6.4; // signal mast
const HEAD_Y = 5.42; // signal head centre above the mast's ground (the lens material's red / amber / green heights)

// Only the glowing cobra heads use this representation: rigid Y rotations and
// translations, no scale, no instance colors, no shadow passes. The original
// contact registration and full-population bounding sphere are already complete.
function lampHeadView(mesh) {
  const count = mesh.count;
  const matrices = mesh.instanceMatrix.array;
  const pose = new Float32Array(count * 5);
  const cellFor = new Uint32Array(count);
  const cells = [], lookup = new Map();
  const point = new THREE.Vector3();
  const pad = 5; // 4 m guard plus the whole lamp (<1 m from its origin)
  for (let i = 0; i < count; i++) {
    const p = i * 5, m = i * 16;
    point.fromArray(matrices, m + 12);
    point.toArray(pose, p);
    pose[p + 3] = matrices[m];
    pose[p + 4] = matrices[m + 8];
    const key = `${Math.floor(point.x / 128)},${Math.floor(point.z / 128)}`;
    let id = lookup.get(key);
    if (id === undefined) {
      id = cells.length;
      lookup.set(key, id);
      cells.push(new THREE.Box3());
    }
    cellFor[i] = id;
    cells[id].expandByPoint(point);
  }
  for (const cell of cells) cell.expandByScalar(pad);
  const admitted = new Uint8Array(cells.length);
  const order = Uint32Array.from({length:count}, (_,i)=>i);
  const previous = new THREE.Matrix4(), clip = new THREE.Matrix4();
  const frustum = new THREE.Frustum(), sphere = new THREE.Sphere(point, pad);
  let valid = false;
  return camera => {
    clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld);
    if (valid && previous.equals(clip)) return;
    previous.copy(clip);
    valid = true;
    frustum.setFromProjectionMatrix(clip, camera.coordinateSystem, camera.reversedDepth);
    for (let c = 0; c < cells.length; c++) admitted[c] = frustum.intersectsBox(cells[c]);
    let n = 0, changed = false;
    for (let i = 0; i < count; i++) {
      if (!admitted[cellFor[i]]) continue;
      const p = i * 5;
      point.fromArray(pose, p);
      if (!frustum.intersectsSphere(sphere)) continue;
      const m = 16 * n;
      if (order[n] === i) { n++; continue; }
      changed = true;
      order[n++] = i;
      // All other elements are invariant across this specific pool.
      matrices[m] = matrices[m + 10] = pose[p + 3];
      matrices[m + 2] = -pose[p + 4];
      matrices[m + 8] = pose[p + 4];
      point.toArray(matrices, m + 12);
    }
    mesh.count = n;
    if (changed) mesh.instanceMatrix.needsUpdate = true;
  };
}

// Preserve segment/blend order. Bound short consecutive runs, starting a new
// run at a spatial jump. No second copy of the 32-bit index or segment list.
function wireView(mesh) {
  const geo = mesh.geometry, positions = geo.attributes.position.array;
  const indices = geo.index.array, runs = [];
  let run;
  for (let i = 0; i < indices.length / 6; i++) {
    const j = i * 12;
    if (!run || i - run.start >= 64 ||
        Math.abs(positions[j] - positions[run.start * 12]) > 128 ||
        Math.abs(positions[j + 2] - positions[run.start * 12 + 2]) > 128) {
      run = {start:i, end:i, box:new THREE.Box3(), visible:true};
      runs.push(run);
    }
    const min = run.box.min, max = run.box.max;
    for (const k of [j,j+6]) {
      min.x=Math.min(min.x,positions[k]); min.y=Math.min(min.y,positions[k+1]); min.z=Math.min(min.z,positions[k+2]);
      max.x=Math.max(max.x,positions[k]); max.y=Math.max(max.y,positions[k+1]); max.z=Math.max(max.z,positions[k+2]);
    }
    run.end=i+1;
  }
  // The residency owner may release the immutable vertex arrays after upload.
  // Stream usage protects just the compact index. Unlike DynamicDrawUsage the
  // pinned renderer only re-uploads it when the ordered run membership changes.
  geo.index.setUsage(THREE.StreamDrawUsage);
  const frustum=new THREE.Frustum(), clip=new THREE.Matrix4(), padded=new THREE.Box3();
  return (renderer,camera)=>{
    const height=renderer.getRenderTarget()?.height || renderer.domElement.height;
    // Exactly the shader's maximum half width at the far plane plus a safety margin.
    const margin=1+2*camera.far/(Math.abs(camera.projectionMatrix.elements[5])*Math.max(1,height));
    clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(mesh.matrixWorld);
    frustum.setFromProjectionMatrix(clip,camera.coordinateSystem,camera.reversedDepth);
    let changed=false;
    for(const r of runs){
      const visible=frustum.intersectsBox(padded.copy(r.box).expandByScalar(margin));
      changed ||= visible!==r.visible;
      r.visible=visible;
    }
    if(!changed)return;
    let n=0;
    for(const r of runs)if(r.visible)for(let i=r.start;i<r.end;i++){
      const v=i*4;
      indices[n++]=v;indices[n++]=v+2;indices[n++]=v+1;
      indices[n++]=v+1;indices[n++]=v+2;indices[n++]=v+3;
    }
    geo.setDrawRange(0,n);
    // No run in view: zero instances, so no indexed draw of zero (WebGPU warns "index count of 0").
    mesh.count=n>0?1:0;
    geo.index.needsUpdate=true;
  };
}

// Furniture-only counterpart of RideGeometry.addMesh/convexSlices at 282e6f1.
// Keep world-space transform, band/edge order, stable sort and hull tolerances exact.
// The few shared furniture meshes reuse scratch, never registered tops/body rings.
function streetContactsWorkspace() {
  let pos = new Float64Array(0), points = new Float64Array(0);
  let order = new Uint32Array(0), sorted = new Uint32Array(0), hull = new Uint32Array(0);
  let busy = false;
  return function register(geo, matrix, R, packed) {
    // A nested construction (including an attribute/registry callback) owns fresh scratch.
    if (busy) return streetContactsWorkspace()(geo, matrix, R, packed);
    busy = true;
    try {
      const attr = geo.getAttribute('position'), m = matrix.elements;
      if (!attr || !Number.isFinite(attr.count)) return;
      if (pos.length !== attr.count * 3) pos = new Float64Array(attr.count * 3);
      for (let i = 0; i < attr.count; i++) {
        const x = attr.getX(i), y = attr.getY(i), z = attr.getZ(i), k = i * 3;
        pos[k] = m[0] * x + m[4] * y + m[8] * z + m[12];
        pos[k + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
        pos[k + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
      }
      const determinant = m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2]);
      const idx = geo.index?.array || null, n = idx ? idx.length : pos.length / 3;
      R.addTriangles(pos, idx, 'pavement', { layered: true, packed, flipWinding: determinant < 0 });
      let lo = Infinity, hi = -Infinity;
      for (let k = 1; k < pos.length; k += 3) { lo = Math.min(lo, pos[k]); hi = Math.max(hi, pos[k]); }
      if (!(hi - lo > 1e-6)) return;
      const count = Math.min(8, Math.max(1, Math.ceil((hi - lo) / 0.16)));
      // At most one endpoint and two band crossings per directed triangle edge.
      if (order.length < n * 3) {
        points = new Float64Array(n * 6);
        order = new Uint32Array(n * 3); sorted = new Uint32Array(n * 3); hull = new Uint32Array(n * 6);
      }
      let prev = null;
      for (let j = 0; j < count; j++) {
        const y0 = lo + (hi - lo) * j / count, y1 = lo + (hi - lo) * (j + 1) / count;
        let length = 0;
        for (let t = 0; t + 2 < n; t += 3) for (let k = 0; k < 3; k++) {
          const ai = t + k, bi = t + (k + 1) % 3;
          const a = (idx ? idx[ai] : ai) * 3, b = (idx ? idx[bi] : bi) * 3;
          const ax = pos[a], ay = pos[a + 1], az = pos[a + 2], bx = pos[b], by = pos[b + 1], bz = pos[b + 2];
          if (ay >= y0 && ay <= y1) { points[length * 2] = ax; points[length * 2 + 1] = az; length++; }
          for (let band = 0; band < 2; band++) {
            const y = band === 0 ? y0 : y1;
            if ((ay < y && by > y) || (ay > y && by < y)) {
              const f = (y - ay) / (by - ay);
              points[length * 2] = ax + (bx - ax) * f; points[length * 2 + 1] = az + (bz - az) * f; length++;
            }
          }
        }
        for (let i = 0; i < length; i++) order[i] = i;
        // Stable merge sort of the active prefix: no per-band sort scratch or point objects.
        // Equal (incl. signed-zero) coordinates retain the original edge emission order.
        for (let width = 1; width < length; width *= 2) {
          for (let start = 0; start < length; start += width * 2) {
            const mid = Math.min(start + width, length), end = Math.min(start + width * 2, length);
            let a = start, b = mid;
            for (let dst = start; dst < end; dst++) {
              const ai = order[a] * 2, bi = order[b] * 2;
              const cmp = points[ai] - points[bi] || points[ai + 1] - points[bi + 1];
              sorted[dst] = a < mid && (b >= end || !(cmp > 0)) ? order[a++] : order[b++];
            }
          }
          const swap = order; order = sorted; sorted = swap;
        }
        let h = 0;
        for (let side = 0; side < 2; side++) {
          const start = h;
          for (let i = 0; i < length; i++) {
            const p = order[side ? length - 1 - i : i], c = p * 2;
            while (h - start > 1) {
              const a = hull[h - 2] * 2, b = hull[h - 1] * 2;
              const cross = (points[b] - points[a]) * (points[c + 1] - points[a + 1])
                - (points[b + 1] - points[a + 1]) * (points[c] - points[a]);
              if (!(cross <= 1e-10)) break;
              h--;
            }
            hull[h++] = p;
          }
          if (h > start) h--; // half(pts).pop(), then half(reverse(pts)).pop()
        }
        if (h < 3) continue;
        let same = prev && prev.outer.length === h;
        for (let k = 0; same && k < h; k++) {
          const p = hull[k] * 2;
          same = Math.abs(points[p] - prev.outer[k].x) < 1e-8 && Math.abs(points[p + 1] - prev.outer[k].z) < 1e-8;
        }
        if (same) prev.maxY = y1;
        else {
          const outer = [];
          for (let k = 0; k < h; k++) { const p = hull[k] * 2; outer.push({ x: points[p], z: points[p + 1] }); }
          prev = { outer, minY: y0, maxY: y1, surface: 'pavement', support: false };
          window.NYC.ride.prisms.push(prev);
        }
      }
    } finally { busy = false; }
  };
}

// The two plane trees share the near street-tree asset and its leaf atlas.
// Keep their crowns out of the global shadow pools: one low caster per tree.
function addFilbertCanopy(group,sites,city){
  if(!sites?.length)return;
  const assets=city.getTreeAssets(), source=assets.geos[0][0][0];
  const geo=new THREE.BufferGeometry();
  for(const [name,attr] of Object.entries(source.attributes))geo.setAttribute(name,attr);
  geo.setIndex(source.index);
  const tint=new THREE.Color(0x74974f), data=new Float32Array(sites.length*4);
  geo.setAttribute('aTreeData',new THREE.InstancedBufferAttribute(data,4));
  const trees=new THREE.InstancedMesh(geo,assets.material,sites.length);
  const proxy=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,0).scale(3.5,2.2,3).translate(0,7,0),
    new THREE.MeshBasicMaterial(),sites.length);
  proxy.castShadow=true;proxy.layers.set(city.SHADOW_PROXY_LAYER??3);
  sites.forEach(({x,y,z,scale},i)=>{
    const matrix=new THREE.Matrix4().makeRotationY(i*2.4).scale(new THREE.Vector3(scale,scale,scale)).setPosition(x,y,z);
    trees.setMatrixAt(i,matrix);proxy.setMatrixAt(i,matrix);
    data.set([tint.r,tint.g,tint.b,i*.37],4*i);
    const e=matrix.elements;
    for(const section of source.userData.rideTrunk){
      const ring=section.outer.map(p=>({x:e[0]*p.x+e[8]*p.z+x,z:e[2]*p.x+e[10]*p.z+z}));
      city.RideGeometry.addPrism(ring,y+scale*section.minY,y+scale*section.maxY,{surface:'wood',source:'filbert-canopy'});
    }
  });
  trees.name='FilbertCanopy';trees.receiveShadow=true;proxy.name='FilbertCanopyShadow';
  group.add(trees,proxy);
}

// Market's vehicle and bicycle clearance (bus clearance round): a standard stands outside the swept body of the widest
// vehicle that uses any Market lane beside it (a bus or the F-line streetcar, 1.3 m half width, plus 0.35 m for mirrors,
// lean and sway, plus the 0.09 m shaft: MARKET_LANE_CLEAR from every lane centre) and outside every bicycle stripe.
// Market's edges are straight; where lanes bend (junctions) the cross-street clearance keeps standards away.
function marketVehicleClearance(network, bikeways = []) {
  const market = network.edges.filter(e => e.name === 'MARKET ST' && !e.bore && e.len > 0);
  // Bicycle stripes (fix round): road-paint.js paints a 1.6 m stripe on the right of a Market edge that a DataSF
  // bikeway runs along, centred 1.1 m (class IV) or 3.2 m (class II, with room) in from the edge's kerb line. The same
  // centres are computed here for every Market edge with a bikeway within 4 m of its centre line, running with it.
  const bikeAlong = e => bikeways.some(b => {
    let n = 0;
    for (const f of [0.25, 0.5, 0.75]) {
      const x = e.sx + e.dx * e.len * f, z = e.sz + e.dz * e.len * f;
      for (let i = 2; i < b.pts.length; i += 2) {
        const ax = b.pts[i - 2], az = b.pts[i - 1], L = Math.hypot(b.pts[i] - ax, b.pts[i + 1] - az);
        if (L < 0.5) continue;
        const ux = (b.pts[i] - ax) / L, uz = (b.pts[i + 1] - az) / L;
        if (Math.abs(ux * e.dx + uz * e.dz) < 0.9) continue;
        const t = Math.max(0, Math.min(L, (x - ax) * ux + (z - az) * uz));
        if (Math.hypot(ax + ux * t - x, az + uz * t - z) <= 4) { n++; break; }
      }
    }
    return n >= 2;
  });
  for (const e of market) {
    const outer = Math.max(...e.lanes);
    e._marketBike = !bikeAlong(e) ? [] : [e.half - 1.1, e.half - 3.2].filter(c => c - outer >= 1.6);
  }
  return (x, z) => market.every(e => {
    const along = (x - e.sx) * e.dx + (z - e.sz) * e.dz;
    if (along < -2 || along > e.len + 2) return true;
    const off = (x - e.sx) * e.rx + (z - e.sz) * e.rz;
    return e.lanes.every(lane => Math.abs(off - lane) >= MARKET_LANE_CLEAR) &&
      e._marketBike.every(c => Math.abs(off - c) >= MARKET_BIKE_CLEAR);
  });
}

// Junction clearance (junction round): a bus also turns through Market's junctions on the traffic graph's
// lane-to-lane curves (network.connector / curvePoint, the curves traffic.js drives). Each curve, extended 7 m along its
// end tangents for the approach and the exit, is sampled every 0.5 m with traffic.js's two-axle pose: front axle 3.6 m
// ahead of the sample, rear axle 3.6 m behind, body centred between them along their line, 6 m half length, 1.3 m
// half width (createVehicle(true, 6.0, 1.3, 3.6, ...)). A standard keeps MARKET_TURN_CLEAR (shaft 0.09 m + 0.3 m)
// outside every such body. Only the curves out of or into a Market edge are swept. Returns (x, z) => clear.
const MARKET_TURN_CLEAR = 0.09 + 0.3;
function marketJunctionClearance(network) {
  if (typeof network.connector !== 'function' || typeof network.curvePoint !== 'function') return () => true;
  const cells = new Map(), C = 16, p = { x: 0, z: 0, dx: 0, dz: 0 };
  const at = (c, s, out) => {
    if (s < 0) { network.curvePoint(c, 0, out); out.x += out.dx * s; out.z += out.dz * s; }
    else if (s > c.len) { network.curvePoint(c, c.len, out); out.x += out.dx * (s - c.len); out.z += out.dz * (s - c.len); }
    else network.curvePoint(c, s, out);
    return out;
  };
  const f = { x: 0, z: 0, dx: 0, dz: 0 }, r = { x: 0, z: 0, dx: 0, dz: 0 };
  for (const e of network.edges) for (const m of e.moves || []) {
    if (e.name !== 'MARKET ST' && m.to.name !== 'MARKET ST') continue;
    for (let i = 0; i < (m.out || []).length; i++) {
      const j = m.out[i];
      if (!(j >= 0)) continue;
      const c = network.connector(e, i, m.to, j);
      if (!c || !(c.len >= 0)) continue;
      for (let s = -7; s <= c.len + 7; s += 0.5) {
        at(c, s + 3.6, f); at(c, s - 3.6, r);
        const l = Math.hypot(f.x - r.x, f.z - r.z) || 1;
        const body = [(f.x + r.x) / 2, (f.z + r.z) / 2, (f.x - r.x) / l, (f.z - r.z) / l];
        for (let gx = Math.floor((body[0] - 7) / C); gx <= Math.floor((body[0] + 7) / C); gx++)
          for (let gz = Math.floor((body[1] - 7) / C); gz <= Math.floor((body[1] + 7) / C); gz++) {
            const k = gx * 100000 + gz;
            if (!cells.has(k)) cells.set(k, []);
            cells.get(k).push(body);
          }
      }
    }
  }
  return (x, z) => !(cells.get(Math.floor(x / C) * 100000 + Math.floor(z / C)) || []).some(([cx, cz, tx, tz]) => {
    const ax = x - cx, az = z - cz;
    return Math.abs(ax * tx + az * tz) < 6 + MARKET_TURN_CLEAR && Math.abs(ax * tz - az * tx) < 1.3 + MARKET_TURN_CLEAR;
  });
}

// Market Street's "Path of Gold": triple-globe standards on both sidewalks about every MARKET_STEP m, paired across
// the street, from the Embarcadero to where the core road network's Market ends (15th Street; beyond it upper Market
// belongs to the outer city's lamps). The per-edge lamp pass above places one standard on most Market edges only
// (they are short, broken by every cross street, and always start on the same side); this pass fills the kerbs.
// A spot is on a real sidewalk (`onIsland`, not a median or transit island, with 4 m of block behind the kerb), 0.6 m
// in from the kerb, clear of every cross street's carriageway plus 3.5 m (crosswalks, corner ramps), of the turntable,
// the arrival run-outs and the furniture already placed (`clear`), and at least MARKET_GAP m from another standard on
// its side. Pure: returns [{x, z, dx, dz, side}] (dx, dz: the street's direction there).
const MARKET_POOL_SHIFT = 2.5, MARKET_STEP = 31, MARKET_GAP = 22, MARKET_LANE_CLEAR = 1.3 + 0.35 + 0.09, MARKET_BIKE_CLEAR = 0.8 + 0.3 + 0.09, MARKET_SHIFTS = [0, 3, -3, 6, -6, 9, -9, 12, -12];
function planMarketStandards(network, { onIsland, blockAt, clear = () => true, existing = [], bikeways = [] }) {
  const market = network.edges.filter(e => e.name === 'MARKET ST' && !e.bore && e.len > 0);
  if (!market.length) return [];
  let ux = 0, uz = 0;
  for (const e of market) { const s = e.dx * market[0].dx + e.dz * market[0].dz < 0 ? -1 : 1; ux += s * e.dx * e.len; uz += s * e.dz * e.len; }
  const ul = Math.hypot(ux, uz); ux /= ul; uz /= ul;
  let t0 = Infinity, t1 = -Infinity;
  for (const e of market) for (const [x, z] of [[e.sx, e.sz], [e.sx + e.dx * e.len, e.sz + e.dz * e.len]]) {
    const t = x * ux + z * uz; t0 = Math.min(t0, t); t1 = Math.max(t1, t);
  }
  let cx = 0, cz = 0; // a point on the axis line: the length-weighted mean of the edges' middles
  let wsum = 0;
  for (const e of market) { cx += (e.sx + e.dx * e.len / 2) * e.len; cz += (e.sz + e.dz * e.len / 2) * e.len; wsum += e.len; }
  cx /= wsum; cz /= wsum;
  const base = cx * ux + cz * uz; // axis point at t: (cx, cz) + u * (t - base)
  // Cross streets: every other edge that comes near Market (their carriageway plus 3.5 m keeps crossings and ramps clear).
  const cross = network.edges.filter(e => e.name !== 'MARKET ST' && market.some(m => {
    const mx = m.sx + m.dx * m.len / 2, mz = m.sz + m.dz * m.len / 2;
    return Math.hypot(e.sx - mx, e.sz - mz) < m.len / 2 + e.len + 60;
  }));
  const inCross = (x, z) => cross.some(e => {
    const along = (x - e.sx) * e.dx + (z - e.sz) * e.dz;
    if (along < -1 || along > e.len + 1) return false;
    return Math.abs((x - e.sx) * e.rx + (z - e.sz) * e.rz) < e.half + 3.5;
  });
  const nearestMarket = (x, z) => {
    let best = null, bd = Infinity;
    for (const e of market) {
      const s = Math.max(0, Math.min(e.len, (x - e.sx) * e.dx + (z - e.sz) * e.dz));
      const d = Math.hypot(x - e.sx - e.dx * s, z - e.sz - e.dz * s);
      if (d < bd) { bd = d; best = e; }
    }
    return bd < 30 ? best : null;
  };
  const sidewalk = (x, z) => { const b = blockAt(x, z); return !!b && !b.median; };
  const laneClear = marketVehicleClearance(network, bikeways);
  const turnClear = marketJunctionClearance(network);
  const kerbSpot = (t, side) => {
    const qx = cx + ux * (t - base), qz = cz + uz * (t - base);
    const e = nearestMarket(qx, qz);
    if (!e) return null;
    const s = (qx - e.sx) * e.dx + (qz - e.sz) * e.dz; // on the edge's line, unclamped
    const px = e.sx + e.dx * s, pz = e.sz + e.dz * s;
    const flip = e.rx * -uz + e.rz * ux < 0 ? -1 : 1; // side +1 is always the same side of the axis
    const nx = e.rx * side * flip, nz = e.rz * side * flip;
    for (let d = 3; d <= 30; d += 0.25) {
      const kx = px + nx * d, kz = pz + nz * d;
      if (!sidewalk(kx, kz)) continue;
      let deep = true;
      for (let k = 0.5; k <= 4 && deep; k += 0.5) deep = sidewalk(kx + nx * k, kz + nz * k);
      if (!deep) continue; // a narrow island in the street, not the sidewalk
      // 0.6 m in from the kerb, further in (up to 2 m) where a lane of the network runs close to the kerb: a car
      // centred in any lane (0.92 m half width) passes the pole with 0.24 m to spare
      for (let k = 0.6; k <= 2.01; k += 0.2) {
        const x = kx + nx * k, z = kz + nz * k;
        if (laneClear(x, z)) return { x, z, dx: e.dx, dz: e.dz, side, tx: -nx, tz: -nz };
      }
      return null;
    }
    return null;
  };
  const out = [], placed = { 1: [], [-1]: [] };
  for (const [x, z] of existing) {
    const e = nearestMarket(x, z);
    if (!e) continue;
    const flip = e.rx * -uz + e.rz * ux < 0 ? -1 : 1;
    placed[((x - e.sx) * e.rx + (z - e.sz) * e.rz) * flip >= 0 ? 1 : -1].push([x, z]);
  }
  const far = (side, x, z) => placed[side].every(([px, pz]) => Math.hypot(px - x, pz - z) >= MARKET_GAP);
  for (let t = t0 + MARKET_STEP / 2; t < t1; t += MARKET_STEP) {
    for (const side of [1, -1]) {
      for (const shift of MARKET_SHIFTS) {
        const spot = kerbSpot(t + shift, side);
        if (!spot || !far(side, spot.x, spot.z) || inCross(spot.x, spot.z) ||
            !onIsland(spot.x, spot.z, 0.5) || !clear(spot.x, spot.z) || !turnClear(spot.x, spot.z)) continue;
        placed[side].push([spot.x, spot.z]);
        out.push(spot);
        break;
      }
    }
  }
  return out;
}

function buildSFStreetDetails(scene, network, buildingColliders = [], mappedBuilding = null) {
  const group = new THREE.Group();
  group.name = 'SFStreetDetails';
  const signalClock = uniform(0);
  const footprints = [];
  // Construction-only broad phase. A building's bounding rectangle often
  // includes public sidewalk on sloping, skewed blocks: test the real outline.
  const structures = new Map();
  for (const parent of buildingColliders) for (const body of parent.parts || [parent]) {
    for (let ix = Math.floor((body.minX - 1) / 32); ix <= Math.floor((body.maxX + 1) / 32); ix++)
      for (let iz = Math.floor((body.minZ - 1) / 32); iz <= Math.floor((body.maxZ + 1) / 32); iz++) {
        const key = ix * 65536 + iz;
        if (!structures.has(key)) structures.set(key, []);
        structures.get(key).push(body);
      }
  }
  const clearsStructure = (x, z, pad, y) => {
    if(mappedBuilding?.(x,z,pad,y))return false;
    const near = structures.get(Math.floor(x / 32) * 65536 + Math.floor(z / 32));
    if (!near) return true;
    const G = window.NYC.WorldCollision, probe = G.circleShape({x, z}, pad);
    return !near.some(body => !(body.maxY < y || body.minY > y + 2.6) && G.contact(probe, body));
  };
  const T = window.NYC.Terrain;
  const groundAt = (x, z) => (T && T.loaded ? T.groundAt(x, z) : 0);
  // a spot on a real curb island (not a median), pad metres clear all round
  const onIsland = (x, z, pad = 0.5) => {
    if (window.NYC.siteOwns?.(x, z, pad)) return false; // a site that rebuilt this ground (Lombard's crooked block)
    for (const [ox, oz] of [[0, 0], [pad, 0], [-pad, 0], [0, pad], [0, -pad]]) {
      const b = blockAt(x + ox, z + oz);
      if (!b || b.median) return false;
    }
    return clearsStructure(x, z, pad, groundAt(x,z) + CURB_H);
  };
  // The first spot on an island from (x, z), stepping along (ax, az) and out along (bx, bz)
  const findSpot = (x, z, ax, az, bx, bz, accept = null) => {
    for (const a of [0, 1, -1, 2, -2, 3]) {
      for (const b of [0, 0.6, 1.2, 1.8, 2.4]) {
        const px = x + ax * a + bx * b, pz = z + az * a + bz * b;
        if (onIsland(px, pz) && (!accept || accept(px,pz))) return { x: px, z: pz };
      }
    }
    return null;
  };

  const dummy = new THREE.Object3D();
  const mats = {
    pole: [],
    arm: [],
    head: [],
    lens: [],
    lensBase: [],
    stopPole: [],
    stopPlate: [],
    lampPole: [],
    lampHead: [],
    marketGlobes: [],
    hydrant: [],
    muniPole: [],
    muniBand: [],
    shelterFrame: [],
    shelterGlass: [],
    shelterAd: [],
    wire: [],
    trolleyPole: [],
    meterPost: [],
    meterHead: []
  };
  const push = (list, x, y, z, ry, sx, sy, sz, rz = 0) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, ry, rz);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    list.push(dummy.matrix.clone());
  };

  // 1. Signals & 2. stop signs: on the right of each approach, just short of its crosswalk
  let signals = 0;
  let stops = 0;
  for (const e of network.edges) {
    const n = e.to;
    if (!n.signal && !e.stop) continue;
    const lx = e.sx + e.dx * e.len, lz = e.sz + e.dz * e.len; // the stop line, on the centreline
    const right = e.half + 0.9;
    // Work backwards from the controlled approach's lane, never from a
    // nearby intersection's centre. Wide skewed junctions sometimes place the
    // first curb on the opposite side or a few metres upstream of the line.
    let spot, headX, headZ;
    if(n.signal) {
      const accept=(x,z)=>{
        const station=(x-lx)*e.dx+(z-lz)*e.dz;
        const level=groundAt(x,z)+CURB_H+POLE_H-.3;
        for(const lane of e.lanes) {
          const hx=lx+e.dx*station+e.rx*lane,hz=lz+e.dz*station+e.rz*lane;
          const span=Math.hypot(hx-x,hz-z);
          if(span<.75 || span>12 || blockAt(hx,hz) || !clearsStructure(hx,hz,.35,level-1))continue;
          if(mats.head.some(({elements:m})=>Math.abs(m[13]-(level+HEAD_Y-POLE_H+.3))<1.12 && Math.hypot(m[12]-hx,m[14]-hz)<.57))continue;
          const n=Math.ceil(span/.24);
          let clear=true;
          for(let k=0;k<=n;k++)if(!clearsStructure(x+(hx-x)*k/n,z+(hz-z)*k/n,.20,level-.15)){clear=false;break;}
          if(clear){headX=hx;headZ=hz;return true;}
        }
        return false;
      };
      for(const station of [0,-4,-8,-12]) {
        for(const side of [1,-1]) {
          for(const offset of [right, ...e.lanes.map(lane=>side*lane+2.8)]) {
            spot=findSpot(lx+station*e.dx+side*offset*e.rx,lz+station*e.dz+side*offset*e.rz,e.dx,e.dz,side*e.rx,side*e.rz,accept);
            if(spot)break;
          }
          if(spot)break;
        }
        if(spot)break;
      }
    } else spot=findSpot(lx+e.rx*right,lz+e.rz*right,e.dx,e.dz,e.rx,e.rz);
    if (!spot) continue;
    const base = groundAt(spot.x, spot.z) + CURB_H;
    const facing = Math.atan2(-e.dx, -e.dz); // towards the drivers arriving
    footprints.push({ minX: spot.x - 0.3, maxX: spot.x + 0.3, minZ: spot.z - 0.3, maxZ: spot.z + 0.3 });
    if (n.signal) {
      signals++;
      push(mats.pole, spot.x, base + POLE_H / 2, spot.z, 0, 0.14, POLE_H, 0.14);
      const reach=Math.hypot(headX-spot.x,headZ-spot.z);
      const ux=(headX-spot.x)/reach,uz=(headZ-spot.z)/reach;
      const section = reach > 9 ? 0.18 : 0.11;
      push(mats.arm, spot.x + ux * reach / 2, base + POLE_H - 0.3, spot.z + uz * reach / 2, Math.atan2(ux, uz), section, section, reach);
      push(mats.head, spot.x + ux * reach, base + HEAD_Y, spot.z + uz * reach, facing, 1, 1, 1);
      mats.lens.push(dummy.matrix.clone());
      // Same vec3/12 bytes per head. Legacy z=0/1 is unchanged; z>=3 is the
      // group count, with y shifted to make this group's slot start at zero.
      mats.lensBase.push(base,
        (n.signalOffset || 0) - (n.groupCount > 2 ? e.axisIndex * SIGNAL_TIMING.avenueRed : 0),
        n.groupCount > 2 ? n.groupCount : e.axisIndex === 0 ? 1 : 0);
    } else {
      stops++;
      push(mats.stopPole, spot.x, base + 1.15, spot.z, 0, 0.06, 2.3, 0.06);
      push(mats.stopPlate, spot.x, base + 2.35, spot.z, facing, 1, 1, 1);
    }
  }

  // 3. Lamps along every street (each road once: its edges one way, or the only way of a one-way street)
  const seen = new Set();
  let lamps = 0;
  // Market's Path of Gold standard above its 8 m pole (the caller pushes the pole): a higher central globe and two
  // cupped side globes on arms along the street, one warm pool for the three.
  const marketSpots = []; // x, z of every Market standard (Full world), for the kerb pass below
  const marketEdgeSpots = []; // the per-edge pass's Market standards, checked and drawn in section 9
  // (tx, tz): unit vector from the standard toward the street. The pool's centre sits MARKET_POOL_SHIFT m that way, so
  // its bright core falls on the kerb lane and its edge still reaches the sidewalk under the globes (round 2).
  const marketStandard = (sx, sz, base, dx, dz, tx, tz) => {
    // One warm pool for the three globes on the same fitted standard.
    const px = sx + tx * MARKET_POOL_SHIFT, pz = sz + tz * MARKET_POOL_SHIFT;
    window.NYC.lampPools?.add(px, groundAt(px,pz), pz, 5, 0xffdec2,
      (groundAt(px+1,pz)-groundAt(px-1,pz))/2,
      (groundAt(px,pz+1)-groundAt(px,pz-1))/2,
      { angle: Math.atan2(dx, dz), along: 10, across: 8 }); // three globes, taller than a cobra head: a wider pool
    for (const side of [-1,0,1]) {
      const x=sx+side*.55*dx, z=sz+side*.55*dz;
      const height=side?7.66:8.18;
      if(side) push(mats.arm,(sx+x)/2,base+7.46,(sz+z)/2,
        Math.atan2(dx,dz),.075,.085,.60);
      push(mats.lampPole,x,base+height-.16,z,0,.09,.32,.09);
      push(mats.marketGlobes,x,base+height+.18,z,0,.17,.23,.17);
    }
    footprints.push({minX:sx-.2,maxX:sx+.2,minZ:sz-.2,maxZ:sz+.2});
  };

  for (const e of network.edges) {
    const key = Math.min(e.from.id, e.to.id) + ':' + Math.max(e.from.id, e.to.id);
    if (seen.has(key) || e.bore) continue; // (not in tunnels, lit inside, or on bridges: grade-separation.js)
    seen.add(key);
    for (let s = LAMP_STEP / 2, k = 0; s < e.len; s += LAMP_STEP, k++) {
      const side = k % 2 === 0 ? 1 : -1;
      const off = e.half + 0.6;
      const spot = findSpot(e.sx + e.dx * s + e.rx * off * side, e.sz + e.dz * s + e.rz * off * side, e.dx, e.dz, e.rx * side, e.rz * side);
      if (!spot) continue;
      const base = groundAt(spot.x, spot.z) + CURB_H;
      const out = Math.atan2(-e.rx * side, -e.rz * side); // the arm leans out over the road
      if (window.NYC.worldTier !== 'light' && e.name === 'MARKET ST') {
        // Drawn in section 9, once the vehicle clearance has been checked (bus clearance round)
        marketEdgeSpots.push({ x: spot.x, z: spot.z, base, e, side });
        continue;
      }
      push(mats.lampPole, spot.x, base + 4, spot.z, 0, 0.09, 8, 0.09);
      push(mats.arm, spot.x - e.rx * side * 0.7, base + 7.98, spot.z - e.rz * side * 0.7, out, 0.07, 0.07, 1.4);
      dummy.position.set(spot.x - e.rx * side * 1.4, base + 7.9, spot.z - e.rz * side * 1.4);
      dummy.rotation.set(0, out, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      if (window.NYC.lampPools) {
        const {x,z} = dummy.position;
        window.NYC.lampPools.add(x, groundAt(x,z), z, 5, 0xffdec2,
          (groundAt(x+1,z)-groundAt(x-1,z))/2, (groundAt(x,z+1)-groundAt(x,z-1))/2, Math.atan2(e.dx, e.dz));
      }
      mats.lampHead.push(dummy.matrix.clone());
      footprints.push({ minX: spot.x - 0.2, maxX: spot.x + 0.2, minZ: spot.z - 0.2, maxZ: spot.z + 0.2 });
      lamps++;
    }
  }

  // 4. A hydrant on a corner of every junction (the first approach's right-hand corner, set back from it)
  for (const n of network.nodes) {
    if (n.shape || !n.in || !n.in.length) continue;
    const e = n.in[0];
    const x = n.x - e.dx * (e.half + 6) + e.rx * (e.half + 0.5);
    const z = n.z - e.dz * (e.half + 6) + e.rz * (e.half + 0.5);
    const spot = findSpot(x, z, -e.dx, -e.dz, e.rx, e.rz);
    if (!spot) continue;
    push(mats.hydrant, spot.x, groundAt(spot.x, spot.z) + CURB_H + 0.38, spot.z, 0, 1, 1, 1);
  }

  // Directed edges by 20 m cell, sampled every 10 m: the edge nearest a point (optionally running within ~45 degrees of
  // a direction), with how far along it and to its right the point lies
  const EC = 20;
  const edgeGrid = new Map();
  for (const e of network.edges) {
    for (let t = 0; t <= e.len; t += 10) {
      const k = Math.floor((e.sx + e.dx * t) / EC) * 100000 + Math.floor((e.sz + e.dz * t) / EC);
      if (!edgeGrid.has(k)) edgeGrid.set(k, new Set());
      edgeGrid.get(k).add(e);
    }
  }
  const nearestEdge = (x, z, dx = 0, dz = 0, maxD = 15) => {
    let best = null;
    for (let gx = Math.floor(x / EC) - 1; gx <= Math.floor(x / EC) + 1; gx++) {
      for (let gz = Math.floor(z / EC) - 1; gz <= Math.floor(z / EC) + 1; gz++) {
        for (const e of edgeGrid.get(gx * 100000 + gz) || []) {
          if ((dx || dz) && e.dx * dx + e.dz * dz < 0.7) continue;
          const s = Math.max(0, Math.min(e.len, (x - e.sx) * e.dx + (z - e.sz) * e.dz));
          const px = e.sx + e.dx * s, pz = e.sz + e.dz * s;
          const d = Math.hypot(x - px, z - pz);
          if (d < maxD && (!best || d < best.d)) best = { e, s, d, off: (x - px) * e.rx + (z - pz) * e.rz };
        }
      }
    }
    return best;
  };

  // 5. Muni stops: the pole at the curb on the stop's side of the street, a shelter 1.6 m behind it facing the road
  let muniStops = 0, shelters = 0;
  const M = window.NYC.GEO.muniStops || [];
  for (let i = 0; i < M.length; i += 3) {
    const near = nearestEdge(M[i], M[i + 1]);
    if (!near || near.e.bore) continue;
    const { e } = near;
    const side = near.off >= 0 ? 1 : -1;
    const sx = e.rx * side, sz = e.rz * side; // towards the stop's curb
    const cx = e.sx + e.dx * near.s, cz = e.sz + e.dz * near.s;
    const spot = findSpot(cx + sx * (e.half + 0.5), cz + sz * (e.half + 0.5), e.dx, e.dz, sx, sz);
    if (!spot) continue;
    const base = groundAt(spot.x, spot.z) + CURB_H;
    muniStops++;
    push(mats.muniPole, spot.x, base + 1.6, spot.z, 0, 0.055, 3.2, 0.055);
    push(mats.muniBand, spot.x, base + 2.3, spot.z, 0, 0.062, 0.45, 0.062);
    footprints.push({ minX: spot.x - 0.2, maxX: spot.x + 0.2, minZ: spot.z - 0.2, maxZ: spot.z + 0.2 });
    if (!M[i + 2]) continue;
    // the shelter: 3.6 m along the curb, 1.5 m deep, its back 2.4 m from the pole; every corner on the sidewalk
    const bx = spot.x + sx * 1.7, bz = spot.z + sz * 1.7;
    const corners = [[-1.8, -0.75], [1.8, -0.75], [-1.8, 0.75], [1.8, 0.75]].every(([a, o]) => onIsland(bx + e.dx * a + sx * o, bz + e.dz * a + sz * o, 0.2));
    if (!corners) continue;
    shelters++;
    const g = groundAt(bx, bz) + CURB_H;
    // a part a m along the curb, o m back from the shelter's middle, y m up; the unit box's x along the curb
    const R = (list, a, o, y, along, up, across) => push(list, bx + e.dx * a + sx * o, g + y, bz + e.dz * a + sz * o, Math.atan2(-e.dz, e.dx), along, up, across);
    R(mats.shelterFrame, 0, 0, 2.45, 3.7, 0.08, 1.6); // roof
    R(mats.shelterGlass, 0, 0.72, 1.3, 3.6, 2.1, 0.03); // back
    R(mats.shelterGlass, -1.78, 0.1, 1.3, 0.03, 2.1, 1.25); // ends
    R(mats.shelterAd, 1.78, 0.1, 1.25, 0.12, 1.9, 1.25); // the lit advert at one end
    for (const a of [-1.75, 1.75]) R(mats.shelterFrame, a, 0.72, 1.2, 0.08, 2.4, 0.08); // back posts
    footprints.push({ minX: bx - 1.9, maxX: bx + 1.9, minZ: bz - 1.9, maxZ: bz + 1.9 });
  }

  // 7. Active DataSF on-street meters, fitted to a usable curb in the bake.
  const meters = window.NYC.DATA?.meterSites || [];
  for (let i = 0; i < meters.length; i += 3) {
    const x = meters[i] * 0.1, z = meters[i+1] * 0.1;
    if (!onIsland(x, z, .2)) continue;
    const base = groundAt(x, z) + CURB_H;
    push(mats.meterPost, x, base + 0.55, z, 0, 0.035, 1.1, 0.035);
    push(mats.meterHead, x, base + 1.25, z, meters[i+2]*Math.PI/180, 0.2, 0.32, 0.14);
  }

  // 8. Street trees: on a curb island, or moved onto the nearest one within TREE_SNAP m (tree pits sit at the curb, and
  //    the inventory's points and the 2016 curbs disagree by a metre or so), else left out and counted; turned at
  //    random, scaled by trunk diameter
  //    (3 in: a young tree at 0.42 of a mature park tree's size, 24 in and more: full size; palms keep most of their
  //    height whatever the diameter)
  const SPECIES_OF = [0, 3, 4, 2, 5, 1]; // tree-classes.json class -> trees.js species
  const TREE_SNAP = 2;
  const sites = [];
  let offSidewalk = 0, snapped = 0;
  const TR = window.NYC.GEO.trees || [];
  for (let i = 0; i < TR.length; i += 4) {
    let x = TR[i], z = TR[i + 1];
    // Inventory tree 14549 is 3.99 m north of the gate and only 1.05 m
    // off its roadway axis. The digitised curb island extends into the
    // carriageway here. Omit this instance before drawing and trunk contact.
    if (x === -312.3 && z === -222.1) continue;
    const cls = TR[i + 2], dbh = TR[i + 3];
    if (!blockAt(x, z)) {
      let best = null;
      for (let r = 0.5; r <= TREE_SNAP && !best; r += 0.5) {
        for (let k = 0; k < 8 && !best; k++) {
          const px = x + Math.cos((k * Math.PI) / 4) * r, pz = z + Math.sin((k * Math.PI) / 4) * r;
          if (blockAt(px, pz) && blockAt(px + Math.cos((k * Math.PI) / 4) * 0.4, pz + Math.sin((k * Math.PI) / 4) * 0.4)) best = [px + Math.cos((k * Math.PI) / 4) * 0.4, pz + Math.sin((k * Math.PI) / 4) * 0.4];
        }
      }
      if (!best) { offSidewalk++; continue; }
      [x, z] = best;
      snapped++;
    }
    // The inventory snap places a row of trunks directly on the north
    // Lombard flight. Its gardens supply their own street-facing trees.
    const inCrookedBlock=!!window.NYC.siteOwns?.(x, z, 0.5);
    if (inCrookedBlock || window.NYC.Terrain?.slopeAt(x, z) > 0.65 || window.NYC.sfStairs?.quarryReserve(x,z)) {
      offSidewalk++; continue;
    }
    const s = cls === 2 ? 0.75 + Math.min(dbh, 30) / 120 : Math.min(1, 0.36 + dbh / 40);
    const r = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;
    sites.push({ x, y: groundAt(x, z) + CURB_H, z, scale: s, species: SPECIES_OF[cls] ?? 2, yaw: r * Math.PI * 2, tier: 1 });
  }
  // Landmark plantings (landmarks.js: Salesforce Park's roof garden) join the same field, after the street trees
  for (const t of window.NYC.landmarkTreeSites || []) sites.push(t);
  window.NYC.SFEmbarcadero?.plazaPalms(sites);
  window.NYC.SFSouthBeach?.plant(sites);
  window.NYC.SFBallpark?.plant(sites);
  const treeField = sites.length && window.NYC.createTreeField ? window.NYC.createTreeField(scene, sites) : null;
  addFilbertCanopy(group,window.NYC.filbertTreeSites,window.NYC);
  delete window.NYC.filbertTreeSites;
  if (treeField) group.add(treeField.group);

  // 9. Market's kerbs (Full world): the Path of Gold standards the per-edge pass (3) left out, clear of what is placed
  //    above (signals, stop signs, lamps, Muni poles and shelters, hydrants, meters, street trees), of the Powell
  //    turntable and of the map arrivals' 25 m run-outs.
  let marketKerb = 0;
  const marketDropped = []; // per-edge Market standards inside a vehicle's swept body (QA: window.NYC.marketDropped)
  if (window.NYC.worldTier !== 'light') {
    const keep = [];
    for (const f of footprints) keep.push([(f.minX + f.maxX) / 2, (f.minZ + f.maxZ) / 2, Math.max(f.maxX - f.minX, f.maxZ - f.minZ) / 2 + 1.2]);
    for (const m of [...mats.hydrant, ...mats.meterPost]) keep.push([m.elements[12], m.elements[14], 1.0]);
    // Trees: the trunk and, at shaft height, the woody limbs (fix round: two shafts stood 1.6-1.9 m from a trunk inside
    // its branches); 1.6 m plus 1.4 m per unit of tree scale (2.6-3.0 m for a mature street tree)
    for (const t of sites) keep.push([t.x, t.z, 1.6 + 1.4 * Math.min(1, t.scale ?? 1)]);
    const tt = window.NYC.GEO.landmarks?.['Cable Car Turntable (Powell & Market)'];
    if (tt && Number.isFinite(tt.x)) keep.push([tt.x, tt.z, 20]);
    const runs = [];
    for (const p of [...(window.NYC.SF_DESTINATIONS || []).map(d => d.arrival), ...Object.values(window.NYC.TELEPORT_LOCATIONS || {})])
      if (p && [p.x, p.z, p.heading].every(Number.isFinite)) runs.push(p);
    const clear = (x, z) => keep.every(([kx, kz, r]) => Math.hypot(x - kx, z - kz) >= r) && runs.every(p => {
      const s = Math.sin(p.heading), c = Math.cos(p.heading), ax = x - p.x, az = z - p.z;
      const along = ax * s + az * c, across = Math.abs(ax * c - az * s);
      return along < -3 || along > 28 || across > 3.6; // the parking bake's run-out (2 m behind to 27 m ahead) plus a car and a metre
    });
    const bikeways = window.NYC.GEO.bikeways || [], vehicleClear = marketVehicleClearance(network, bikeways);
    for (const p of marketEdgeSpots) {
      if (!vehicleClear(p.x, p.z)) { marketDropped.push(+p.x.toFixed(2), +p.z.toFixed(2)); continue; }
      push(mats.lampPole, p.x, p.base + 4, p.z, 0, 0.09, 8, 0.09);
      marketStandard(p.x, p.z, p.base, p.e.dx, p.e.dz, -p.e.rx * p.side, -p.e.rz * p.side);
      marketSpots.push(p.x, p.z);
      lamps++;
    }
    window.NYC.marketDropped = marketDropped;
    for (const p of planMarketStandards(network, { onIsland, blockAt, clear, bikeways, existing: [...Array(marketSpots.length / 2)].map((_, i) => [marketSpots[2 * i], marketSpots[2 * i + 1]]) })) {
      const base = groundAt(p.x, p.z) + CURB_H;
      push(mats.lampPole, p.x, base + 4, p.z, 0, 0.09, 8, 0.09);
      marketStandard(p.x, p.z, base, p.dx, p.dz, p.tx, p.tz);
      marketKerb++;
      lamps++;
    }
  }

  // Meshes: one instanced mesh per part
  const metal = new THREE.MeshStandardNodeMaterial({ color: 0x5b6067, roughness: 0.5, metalness: 0.7 });
  const housing = new THREE.MeshStandardNodeMaterial({ color: 0x2a2f2a, roughness: 0.55, metalness: 0.3, side: THREE.DoubleSide });
  const lampGlow = new THREE.MeshBasicNodeMaterial();
  lampGlow.colorNode = mix(color(0x8f918c), color(0xfff1d6).mul(2.1), smoothstep(0.4, 1.1, cityUniforms.uInteriorGlow));
  const stopRed = new THREE.MeshStandardNodeMaterial({ color: 0xb3121b, roughness: 0.45, side: THREE.DoubleSide });
  const hydrantMat = new THREE.MeshStandardNodeMaterial({ color: 0xe8e4da, roughness: 0.5, metalness: 0.2 });
  const lensMat = createTrafficSignalLensMaterial(true, signalClock, true);

  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const unitCyl = new THREE.CylinderGeometry(1, 1, 1, 8);
  // signal head: housing (lenses on both faces, see street-details.js) over 3 lenses
  const HEAD_D = 0.28;
  const LENS_Y = [0.36, 0, -0.36];
  const headGeo = mergeGeometries([new THREE.BoxGeometry(0.4, 1.12, HEAD_D), new THREE.BoxGeometry(0.07, 0.4, 0.07).translate(0, 0.76, 0)].map((g) => g.toNonIndexed()));
  const lensGeo = mergeGeometries(LENS_Y.flatMap((ly) => [
    new THREE.CircleGeometry(0.145, 16).translate(0, ly, HEAD_D / 2 + 0.004),
    new THREE.CircleGeometry(0.145, 16).rotateY(Math.PI).translate(0, ly, -HEAD_D / 2 - 0.004)
  ]));
  const plateGeo = mergeGeometries([
    new THREE.CircleGeometry(0.38, 8).rotateZ(Math.PI / 8).translate(0, 0, 0.02),
    new THREE.CircleGeometry(0.38, 8).rotateZ(Math.PI / 8).rotateY(Math.PI).translate(0, 0, -0.02)
  ]);
  const lampHeadGeo = new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.3, 0.16, 0.65);
  const hydrantGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.14, 0.17, 0.62, 10),
    new THREE.SphereGeometry(0.15, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.31, 0),
    new THREE.CylinderGeometry(0.06, 0.06, 0.42, 6).rotateZ(Math.PI / 2).translate(0, 0.08, 0)
  ].map((g) => g.toNonIndexed()));

  const meshContacts = streetContactsWorkspace(); // released with this construction, not retained by the scene
  const add = (geo, mat, list, name, cast = true, attr = null) => {
    if (!list.length) return null;
    if (attr) geo.setAttribute(attr.name, new THREE.InstancedBufferAttribute(new Float32Array(attr.data), attr.size));
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    // Consecutive per-instance mesh tops share one packed registry batch (phone startup memory; same records).
    const run = window.NYC.RideGeometry?.packedRun?.();
    list.forEach((m, i) => {
      mesh.setMatrixAt(i, m);
      const R = window.NYC.RideGeometry;
      if (!R || name === 'SignalLenses' || name === 'MuniStopBands' || name === 'SectionInsulators') return;
      const e = m.elements;
      if (geo === unitBox) {
        R.addBox({ x: e[12], y: e[13], z: e[14] },
          { x: Math.hypot(e[0], e[2]) / 2, y: e[5] / 2, z: Math.hypot(e[8], e[10]) / 2 }, Math.atan2(-e[2], e[0]),
          { top: true, layered: true });
      } else if (geo === unitCyl) {
        // Actual eight-sided pole, including its real radius (unit cylinder radius = 1).
        const poly = Array.from({ length: 8 }, (_, k) => {
          const a = k * Math.PI / 4, x = Math.sin(a), z = Math.cos(a);
          return { x: e[12] + e[0] * x + e[8] * z, z: e[14] + e[2] * x + e[10] * z };
        });
        R.addPrism(poly, e[13] - e[5] / 2, e[13] + e[5] / 2);
        R.addTop(poly, e[13] + e[5] / 2, 'pavement', { layered: true });
      } else {
        // Each individual head/hydrant/sign; never the furniture placement footprint.
        meshContacts(geo, m, R, run);
      }
    });
    run?.close();
    mesh.name = name;
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
    return mesh;
  };
  add(unitCyl, metal, mats.pole, 'SignalPoles');
  add(unitBox, metal, mats.arm, 'SignalArms');
  add(headGeo, housing, mats.head, 'SignalHeads');
  add(lensGeo, lensMat, mats.lens, 'SignalLenses', false, { name: 'signalBase', data: mats.lensBase, size: 3 });
  add(unitCyl, metal, mats.stopPole, 'StopSignPoles');
  add(plateGeo, stopRed, mats.stopPlate, 'StopSigns');
  add(unitCyl, metal, mats.lampPole, 'LampPoles');
  const heads = add(lampHeadGeo, lampGlow, mats.lampHead, 'LampHeads', false);
  const updateHeads = heads?.isInstancedMesh === true ? lampHeadView(heads) : null;
  let updateRibbon;
  const previousView = scene.onBeforeRender;
  scene.onBeforeRender = function(renderer, world, camera, target) {
    previousView?.call(this, renderer, world, camera, target);
    if (!camera.isPerspectiveCamera || camera.isArrayCamera || renderer._precompilationState != null ||
        world.overrideMaterial?.isShadowPassMaterial) return;
    updateHeads?.(camera);
    updateRibbon?.(renderer, camera);
  };
  if(mats.marketGlobes.length) add(new THREE.SphereGeometry(1,8,6),lampGlow,mats.marketGlobes,'MarketLampGlobes',false);
  add(hydrantGeo, hydrantMat, mats.hydrant, 'Hydrants');
  // Muni: a dark-grey pole with a yellow band; shelters: grey frame, see-through glass, an advert lit at night
  const muniYellow = new THREE.MeshStandardNodeMaterial({ color: 0xf2c230, roughness: 0.5 });
  const frame = new THREE.MeshStandardNodeMaterial({ color: 0x45494e, roughness: 0.45, metalness: 0.6 });
  const glass = new THREE.MeshStandardNodeMaterial({ color: 0xbcd0d8, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.28, depthWrite: false });
  const advert = new THREE.MeshStandardNodeMaterial({ roughness: 0.3 });
  advert.colorNode = color(0xd8d2c4);
  advert.emissiveNode = color(0xfff3dc).mul(smoothstep(0.4, 1.1, cityUniforms.uInteriorGlow).mul(0.9).add(0.08));
  const meterMat = new THREE.MeshStandardNodeMaterial({ color: 0x3a3e42, roughness: 0.5, metalness: 0.5 });
  add(unitCyl, frame, mats.muniPole, 'MuniStopPoles');
  add(unitCyl, muniYellow, mats.muniBand, 'MuniStopBands');
  add(unitBox, frame, mats.shelterFrame, 'MuniShelterFrames');
  add(unitBox, glass, mats.shelterGlass, 'MuniShelterGlass', false);
  add(unitBox, advert, mats.shelterAd, 'MuniShelterAdverts');
  add(unitCyl, meterMat, mats.meterPost, 'ParkingMeterPosts', false);
  add(unitBox, meterMat, mats.meterHead, 'ParkingMeterHeads', false);

  const sceneObstacles = footprints.concat(sites.map(p => ({ minX:p.x-.65,maxX:p.x+.65,minZ:p.z-.65,maxZ:p.z+.65 })));
  for (const matrix of [...mats.hydrant,...mats.meterPost]) {
    const x=matrix.elements[12],z=matrix.elements[14];
    sceneObstacles.push({minX:x-.3,maxX:x+.3,minZ:z-.3,maxZ:z+.3});
  }
  const sidewalkScenes = window.NYC.buildSidewalkScenes(group, network, buildingColliders, sceneObstacles);
  window.NYC.SFEmbarcadero?.promenade(group, [...buildingColliders, ...sceneObstacles]);
  window.NYC.SFSouthBeach?.build(group, [...buildingColliders, ...sceneObstacles]);

  function finishOverhead(grade) {
    const n=window.NYC, light=n.worldTier==='light';
    const data=n.readOverhead(n.DATA.overhead,light);
    delete n.DATA.overhead;
    const {poles,fittings}=data;
    for(let i=0;i<poles.length;i+=4) {
      const x=poles[i], y=poles[i+1], z=poles[i+2], h=poles[i+3];
      push(mats.trolleyPole,x,y,z,0,.095,h,.095);
      footprints.push({minX:x-.18,maxX:x+.18,minZ:z-.18,maxZ:z+.18});
    }
    const sectionFittings=[];
    for(let i=0;i<fittings.length;i+=16) sectionFittings.push(new THREE.Matrix4().fromArray(fittings,i));
    if (data.positions.length) {
      const wires=n.wireMesh(data,light);
      wires.name='TrolleyWires';
      group.add(wires);
      if (!light) updateRibbon=wireView(wires);
    }
    add(unitCyl,metal,mats.trolleyPole,'TrolleyPoles');
    if(sectionFittings.length) {
      const collar=mergeGeometries([
        new THREE.CylinderGeometry(.10,.10,.65,8),
        ...[-.21,0,.21].map(y=>new THREE.CylinderGeometry(.16,.21,.11,8).translate(0,y,0))
      ]);
      add(collar,new THREE.MeshStandardNodeMaterial({color:0xac9672,roughness:.55}),sectionFittings,'SectionInsulators',false);
    }
    // Phone memory: the scene's view hook (above) keeps this function's scope for the session; the instance lists
    // (copied into the instanced meshes) and the building broad phase are construction-only and done now.
    for (const list of Object.values(mats)) list.length = 0;
    structures.clear();
  }

  scene.add(group);
  console.info(`[details] ${sites.length} street trees (${snapped} moved up to ${TREE_SNAP} m onto the sidewalk, ${offSidewalk} further off left out)`);
  console.info(`[details] ${signals} signal masts, ${stops} stop signs, ${lamps} lamps (${marketKerb} on Market's kerbs, ${marketDropped.length / 2} per-edge Market standards dropped for vehicle clearance), ${mats.hydrant.length} hydrants, ${muniStops} Muni stops (${shelters} shelters), ${mats.meterHead.length} parking meters`);
  return { group, footprints, signalClock, trees: treeField, sidewalkScenes, finishOverhead };
}

// The wire-run view, for its own test (tests/trolley-wire-view.test.mjs)
buildSFStreetDetails.wireRunView = wireView;
// Market's kerb standards, for their own test (tests/sf-market-standards.test.mjs)
buildSFStreetDetails.planMarketStandards = planMarketStandards;
buildSFStreetDetails.marketJunctionClearance = marketJunctionClearance;
Object.assign(window.NYC, { buildSFStreetDetails });
})();
