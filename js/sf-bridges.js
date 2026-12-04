(function () {
// js/sf-bridges.js
// The Golden Gate Bridge and the Bay Bridge (P5.2), from the structure OpenStreetMap draws (GEO.bridges,
// tools/geo-landmarks.mjs) and the published dimensions in provenance/landmarks/golden-gate-bridge.md and bay-bridge.md:
// - Golden Gate: both towers extruded from OSM's building parts as drawn (legs in tapering stages, portal struts, the
//   concrete base), anchorages and pylons from their OSM outlines, the deck along the line through the towers from the
//   deck ways' ends, two main cables over the leg tops, suspenders, deck lamps.
// - Bay Bridge west span: the four OSM towers (cross-braced steel legs), the OSM centre anchorage, two double-deck
//   suspension spans with their cables; the Yerba Buena Island tunnel portals; the east span's single OSM tower, its
//   cable loop and the decks to Oakland along the OSM deck ways.
// Heights the sources don't give are labelled ESTIMATE where they are set. bridgeDeckAt(x, z, upper) gives the Bay
// Bridge's roadway height for grade-separation.js, so the I-80 freeway deck (and the highway traffic on it) runs on the
// bridge's upper (westbound) and lower (eastbound) decks. Far away only the towers and main cables show: the suspenders,
// truss members and lamps hide beyond FAR_DETAIL m (update(camera)).

const { THREE } = window.NYC;

const FAR_DETAIL = 3000;
const SUSPENDER_STEP = 15.24; // m (50 ft) between suspender pairs: ESTIMATE (250 pairs over 1966 m of suspended spans is 15.7 m)

// Golden Gate (provenance/landmarks/golden-gate-bridge.md): the roadway 75 m over the water at the towers (227 m towers, 152 m
// above the roadway), 27 m wide, 67 m clearance at mid span: an 8 m deep deck if the roadway is level (ESTIMATE: the
// camber is not in the sources); cables 0.92 m
const GG = { road: 75, width: 27, depth: 8, cable: 0.92, saddleBelowTop: 4 /* ESTIMATE */, cableLowAboveRoad: 3 /* ESTIMATE */ };
// Bay Bridge west span (provenance/landmarks/bay-bridge.md): 67 m navigation clearance, upper deck 18 m between curbs; the
// truss 20 m wide, the lower roadway 2 m over the truss bottom, the upper 9.5 m over the lower, 4 m of camber down to the
// towers, the cables 0.73 m (28.75 in): ESTIMATES except the clearance and the cable
const BB = { clear: 67, width: 20, lowerOverBottom: 2, upperOverLower: 9.5, camber: 4, cable: 0.73, shoreUpper: 58, portalUpper: 70, saddleBelowTop: 4, cableLowAboveRoad: 4, eastDeckWidth: 31, sasRoad: 48, oaklandRoad: 8 };


// Golden Gate guard-rail chunks (city-perf3, phone world only, 2026-11-29). The rail-steel meshes (two outer rails and the
// rub rail as 4 m beams the whole length of the deck, their posts and the lamp-standard trim) are whole-span meshes, so
// every triangle was submitted wherever the camera was: 69,092 triangles at the deck camera, 53,906 of them more than
// 300 m away where a 0.16 m rail is about 0.2 px tall. Their index is stably regrouped into CHUNK m stretches along the
// span (vertices untouched, triangle order kept inside a stretch). While the drawing camera is on or near the deck, the
// mesh draws the one contiguous index range of stretches within `cut` m of the camera; from anywhere else it draws
// everything, as before, so no camera off the deck sees a rail stop in mid-span. Draw range only: nothing is uploaded
// when the range changes. Drawing only: the rails' collision boxes are registered separately and are untouched.
const RAIL_CHUNK = 25;
function chunkRails(mesh, F, { tMin, tMax, deckY, cut = 300, nearMin = tMin, nearMax = tMax, nearLateral = 25, nearVertical = 30 } = {}) {
  const g = mesh.geometry, pos = g.attributes.position, index = g.index;
  if (g.groups.length || g.drawRange.start !== 0 || g.drawRange.count !== Infinity ||
      Object.values(g.attributes).some(a => !a.isBufferAttribute || a.isInterleavedBufferAttribute)) return null;
  const vertexOf = index ? (i => index.array[i]) : (i => i);
  const n = (index ? index.count : pos.count) / 3, chunks = Math.max(1, Math.ceil((tMax - tMin) / RAIL_CHUNK));
  const v = new THREE.Vector3(), c = new THREE.Vector3(), w = mesh.matrixWorld;
  const of = new Uint32Array(n), counts = new Uint32Array(chunks);
  for (let t = 0; t < n; t++) {
    c.set(0, 0, 0);
    for (let k = 0; k < 3; k++) c.add(v.fromBufferAttribute(pos, vertexOf(3 * t + k)));
    c.multiplyScalar(1 / 3).applyMatrix4(w);
    const k = Math.max(0, Math.min(chunks - 1, Math.floor((F.t([c.x, c.z]) - tMin) / RAIL_CHUNK)));
    of[t] = k; counts[k]++;
  }
  const start = new Uint32Array(chunks + 1);
  for (let k = 0; k < chunks; k++) start[k + 1] = start[k] + counts[k] * 3;
  // Stable regrouping, triangle order kept inside a stretch. Indexed: the index only; otherwise every attribute.
  const place = new Uint32Array(n), fill = start.slice(0, chunks);
  for (let t = 0; t < n; t++) { place[t] = fill[of[t]] / 3; fill[of[t]] += 3; }
  const arrays = index ? [[index.array, 1]] : Object.values(g.attributes).map(a => [a.array, a.itemSize]);
  for (const [array, size] of arrays) {
    const copy = array.slice(), stride = 3 * size;
    for (let t = 0; t < n; t++) array.set(copy.subarray(t * stride, (t + 1) * stride), place[t] * stride);
  }
  // Each stretch's bounding sphere (world), for the distance test.
  const boxes = Array.from({ length: chunks }, () => new THREE.Box3());
  for (let k = 0; k < chunks; k++) for (let i = start[k]; i < start[k + 1]; i++)
    boxes[k].expandByPoint(v.fromBufferAttribute(pos, vertexOf(i)).applyMatrix4(w));
  const balls = boxes.map(b => b.isEmpty() ? null : b.getBoundingSphere(new THREE.Sphere()));
  // "On the deck": over the suspended span and its towers' detours, not on the approaches or at the vista points.
  const near = p => { const t = F.t([p.x, p.z]); return t > nearMin && t < nearMax &&
    Math.abs(F.s([p.x, p.z])) < nearLateral && Math.abs(p.y - deckY(t)) < nearVertical; };
  const state = { cut, chunks, start, balls, near, F, tMin, tMax, deckY, nearMin, nearMax };
  const eye = new THREE.Vector3();
  mesh.onBeforeRender = function (_renderer, _scene, camera) {
    const range = g.drawRange, p = eye.setFromMatrixPosition(camera.matrixWorld);
    if (!near(p)) { range.start = 0; range.count = Infinity; return; }
    let a = -1, b = -1;
    for (let k = 0; k < chunks; k++) {
      const ball = balls[k];
      if (ball && ball.center.distanceTo(p) - ball.radius < state.cut) { if (a < 0) a = k; b = k; }
    }
    if (a < 0) { range.start = 0; range.count = 0; return; }
    range.start = start[a]; range.count = start[b + 1] - start[a];
  };
  mesh.userData.railChunks = state;
  return state;
}

function buildSFBridges(scene,prepareVisitorSites) {
  const ride = window.NYC.RideGeometry;
  const routes = {};
  const group = new THREE.Group();
  group.name = 'SFBridges';
  const colliders = [];
  const detail = []; // meshes hidden far away
  const railPanels = [];
  const lampPositions = [];
  const GEO = window.NYC.GEO;
  const T = window.NYC.Terrain;
  const W = T.waterLevel;
  const B = GEO.bridges || {};
  // Register primitives before the landmark batcher discards individual transforms. Legacy colliders below remain
  // navigation data only; EUC consumes NYC.ride, never those old whole-tower/deck envelopes.
  const createParts = () => {
    const P = window.NYC.createLandmarkParts();
    const add = P.add;
    P.add = (mat, geo, matrix = null, paint = null) => add(mat, geo, matrix, paint, false);
    const box = P.box, prism = P.prism, beam = P.beam, cyl = P.cyl;
    P.trim = { box, beam, cyl, prism }; // inaccessible fittings; P.add above suppresses generic surface registration
    P.box = (mat, x, y, z, w, h, d, ry = 0, ...rest) => {
      if (h > 0) ride?.addBox({ x, y: y + h / 2, z }, { x: w / 2, y: h / 2, z: d / 2 }, ry,
        { support: false, layered: true, source: 'bridge:box' });
      return box(mat, x, y, z, w, h, d, ry, ...rest);
    };
    P.prism = (mat, pts, y0, y1, ...rest) => {
      if (y1 > y0) ride?.addPrism(pts.map(([x, z]) => ({ x, z })), y0, y1,
        { support: false, layered: true, source: 'bridge:prism' });
      return prism(mat, pts, y0, y1, ...rest);
    };
    P.beam = (mat, a, b, thick, wide = thick) => {
      // Wires/suspenders and fine decorative diagonal bars are not giant collision envelopes.
      if (thick >= 0.5 && wide >= 0.5) {
        const dx = b[0] - a[0], dz = b[2] - a[2], dy = b[1] - a[1];
        const run = Math.hypot(dx, dz), len = Math.hypot(run, dy);
        if (len > 1e-6) {
          const n = Math.max(1, Math.ceil(run / 24), Math.ceil(Math.min(run, Math.abs(dy)) / 0.1));
          for (let k = 0; k < n; k++) {
            const u = (k + 0.5) / n;
            ride?.addBox({ x: a[0] + dx * u, y: a[1] + dy * u, z: a[2] + dz * u },
              { x: (run < 1e-6 ? thick : wide) / 2, y: (Math.abs(dy) / n + thick * run / len) / 2,
                z: (run / n + thick * Math.abs(dy) / len) / 2 }, Math.atan2(dx, dz),
              { support: false, layered: true, source: 'bridge:member' });
          }
        }
      }
      return beam(mat, a, b, thick, wide);
    };
    P.cyl = (mat, x, y, z, rb, rt, h, sides = 24, ry = 0, ...rest) => {
      // Inscribed horizontal slices of the drawn tapered pier (<= 10 cm radius change).
      const n = Math.max(1, Math.ceil(Math.abs(rt - rb) / 0.1));
      for (let k = 0; k < n; k++) {
        const r = Math.min(rb + (rt - rb) * k / n, rb + (rt - rb) * (k + 1) / n);
        const poly = Array.from({ length: sides }, (_, i) => {
          const a = i * Math.PI * 2 / sides + ry;
          return { x: x + Math.sin(a) * r, z: z + Math.cos(a) * r };
        });
        ride?.addPrism(poly, y + h * k / n, y + h * (k + 1) / n,
          { support: false, layered: true, source: 'bridge:pier' });
      }
      return cyl(mat, x, y, z, rb, rt, h, sides, ry, ...rest);
    };
    return P;
  };
  const std = (color, roughness, metalness) => new THREE.MeshStandardNodeMaterial({ color, roughness, metalness });
  const mats = {
    orange: std(0xc54d32, 0.56, 0.12), // painted steel, not bare reflective metal
    grey: std(0x9aa1a6, 0.5, 0.55), // the Bay Bridge's grey steel
    white: std(0xdcdcd6, 0.55, 0.3), // the east span
    concrete: std(0xb8b4aa, 0.85, 0.0),
    road: std(0x3d3f42, 0.9, 0.0),
    ggRoad: std(0x424143, 0.91, 0.0),
    ggWalk: std(0x898782, 0.92, 0.0),
    ggWhite: std(0xd5d3c7, 0.9, 0.0),
    ggYellow: std(0xd6b666, 0.9, 0.0),
    lamp: new THREE.MeshBasicNodeMaterial({ color: 0xffd9a0 })
  };
  mats.lamp.userData.noShadow = true;
  const lightWorld = window.NYC.worldTier === 'light';
  const towerSteel = std(0xc34a32, 0.59, 0.12);
  towerSteel.emissive.setHex(0xeb571c);
  towerSteel.emissiveIntensity = 0;
  const beacon = new THREE.MeshBasicNodeMaterial({ color: 0xf23a21 });
  beacon.userData.noShadow = true;
  // Small repeating maps filter to their mean coverage instead of aliasing thousands of slats or bolts.
  function tile(width, height, texel) {
    const bytes = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++)
      bytes.set(texel(x, y), (y * width + x) * 4);
    const map = new THREE.DataTexture(bytes, width, height);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.generateMipmaps = true;
    map.magFilter = THREE.LinearFilter;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.anisotropy = 4;
    map.needsUpdate = true;
    return map;
  }
  const pickets = std(0xc54d32, 0.64, 0.1);
  const railSteel = std(0xb4432c, 0.57, 0.12);
  pickets.transparent = true;
  pickets.depthWrite = false;
  pickets.side = THREE.DoubleSide;
  pickets.forceSinglePass = true;
  pickets.map = tile(32, 1, x => {
    const value = x < 2 ? 136 : x < 6 ? 246 : 202;
    return [value, value, value, x < 8 ? 255 : 0];
  });
  const flatPts = (f) => { const o = []; for (let i = 0; i + 1 < f.length; i += 2) o.push([f[i], f[i + 1]]); return o; };
  const centroid = (f) => { let x = 0, z = 0; const n = f.length / 2; for (let i = 0; i < f.length; i += 2) { x += f[i]; z += f[i + 1]; } return [x / n, z / n]; };
  const ground = (x, z) => {
    const y = window.NYC.sfDestinationFloorAt?.(x, z);
    return Number.isFinite(y) ? Math.max(W, y) : T.groundAt(x, z);
  };
  function obb(cx, cz, dx, dz, along, across, y0, y1) {
    const ex = (Math.abs(dx) * along + Math.abs(dz) * across) / 2, ez = (Math.abs(dz) * along + Math.abs(dx) * across) / 2;
    const a = Math.atan2(dz, dx);
    colliders.push({ rideIgnore: true, minX: cx - ex, maxX: cx + ex, minZ: cz - ez, maxZ: cz + ez, minY: y0, maxY: y1, obb: { cx, cz, hx: along / 2, hz: across / 2, cs: Math.cos(-a), sn: Math.sin(-a) } });
  }
  // A bridge frame: origin o, unit axis (ux, uz), side (sx, sz) = to the axis' right; at(t, s, y) -> [x, y, z]
  const frame = (o, ux, uz) => ({ o, ux, uz, sx: -uz, sz: ux, at: (t, s, y) => [o[0] + ux * t - uz * s, y, o[1] + uz * t + ux * s], t: (p) => (p[0] - o[0]) * ux + (p[1] - o[1]) * uz, s: (p) => -(p[0] - o[0]) * uz + (p[1] - o[1]) * ux });
  function westFlare(station) {
    if (station < -12 || station > 16) return 0;
    return 3.5*Math.sin(Math.PI*(station+12)/28)**2;
  }
  function deck(P, F, a, b, road, width, thickness, source, offset = 0, southStation = Infinity) {
    // The approaches meet a hillside, not a level plane. Subdivide only the crossfall patches;
    // a single 27 m face hides the centreline mismatch and leaves a wheel-high edge in adjacent lanes.
    if (width > 2 && [a,b].some(t => [-width/2,width/2].some(s => Math.abs(road(t,s)-road(t)) > 1e-6))) {
      const along=Math.ceil(b-a);
      const edges=source==='bridge:golden-gate'?[-width/2,-9.6,9.6,width/2]:[-width/2,width/2];
      for(let k=0;k<along;k++) for(let band=1;band<edges.length;band++) {
        const lo=edges[band-1],hi=edges[band],n=Math.ceil(hi-lo);
        for (let i=0;i<n;i++) deck(P,F,a+(b-a)*k/along,a+(b-a)*(k+1)/along,road,
          (hi-lo)/n,thickness,source,lo+(hi-lo)*(i+.5)/n,southStation);
      }
      return;
    }
    const lo=offset-width/2, hi=offset+width/2;
    // Widen the outside sidewalk facet itself, so the bend and the flare
    // use identical edge stations and cannot leave a crack between meshes.
    const widen=source==='bridge:golden-gate' && Math.abs(lo+GG.width/2)<1e-6;
    const corners = [F.at(a, lo-(widen?westFlare(a-southStation):0), road(a,lo)), F.at(a, hi, road(a,hi)),
      F.at(b, hi, road(b,hi)), F.at(b, lo-(widen?westFlare(b-southStation):0), road(b,lo))];
    const [p, q, r, s] = corners;
    const top = [...p, ...q, ...r, ...p, ...r, ...s];
    ride?.addTriangles(top, null, 'pavement', { layered: true, shore: true, source });
    const pos = top.slice();
    for (let i = 0; i < 4; i++) {
      const u = corners[i], v = corners[(i + 1) % 4], ub = [u[0], u[1] - thickness, u[2]], vb = [v[0], v[1] - thickness, v[2]];
      pos.push(...u, ...ub, ...vb, ...u, ...vb, ...v);
    }
    for (const v of [p, r, q, p, s, r]) pos.push(v[0], v[1] - thickness, v[2]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    const pavement = source === 'bridge:golden-gate' ? mats.ggRoad : mats.road;
    P.add(source==='bridge:golden-gate'&&Math.abs(offset)>9.6?mats.ggWalk:pavement, geo);
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(s[1]-p[1]),Math.abs(r[1]-q[1])) / 0.04));
    const mix = (a, b, u) => ({ x: a[0] + (b[0] - a[0]) * u, z: a[2] + (b[2] - a[2]) * u });
    for (let k = 0; k < n; k++) {
      const u = k / n, v = (k + 1) / n;
      const heights=[p[1]+(s[1]-p[1])*u,p[1]+(s[1]-p[1])*v,q[1]+(r[1]-q[1])*u,q[1]+(r[1]-q[1])*v];
      // Preserve the actual skewed outline on curved source approaches; a yawed bounding rectangle protrudes at bends.
      ride?.addPrism([mix(p,s,u),mix(q,r,u),mix(q,r,v),mix(p,s,v)],
        Math.min(...heights)-thickness-.002,Math.min(...heights)-.002,{support:false,layered:true,source:source+':slab'});
    }
  }
  // Cable from point to point in segments; tube of radius r
  function cable(P, mat, pts, r) {
    const path = new THREE.CurvePath();
    for (let i = 0; i + 1 < pts.length; i++) path.add(new THREE.LineCurve3(new THREE.Vector3(...pts[i]), new THREE.Vector3(...pts[i + 1])));
    const segments = pts.length * 2;
    P.add(mat, new THREE.TubeGeometry(path, segments, r, 8, false));
    return path;
  }
  // Golden Gate's sidewalks pass outside the tower legs. Widen the existing deck locally and ease the
  // paths and outer guardrails out together; the ordinary roadway and its support remain untouched.
  function goldenGateDeck(P, D, F, t0, t1, towerSpan, road) {
    const half = GG.width / 2, count = Math.ceil((t1 - t0) / 4);
    const detour = t => {
      const d = Math.min(Math.abs(t), Math.abs(t - towerSpan));
      const u = Math.max(0, Math.min(1, (43 - d) / 30));
      return 9 * u * u * (3 - 2 * u);
    };
    const registry = !lightWorld && window.NYC.DATA?.fullRegion?.streets?.registry;
    const deckMasks=[];
    const bands = { walk: [], white: [], yellow: [] };
    // Simulate the reflected sodium light analytically on the level main span. No light objects,
    // no overlapping overlay planes, and no guessed lamp footprints across the bent approaches.
    const { positionWorld, vec2, color, float, smoothstep, fwidth } = window.NYC.TSL;
    const relative = positionWorld.xz.sub(vec2(F.o[0],F.o[1]));
    const station = relative.dot(vec2(F.ux,F.uz));
    const lateral = relative.dot(vec2(F.sx,F.sz)).abs();
    const fromTower = station.abs().min(station.sub(towerSpan).abs());
    const night = (window.NYC.cityUniforms?.uInteriorGlow || float(0)).sub(.5).max(0);
    if (!lightWorld) {
      // Local spill from the tower projectors onto the deck around the shoes;
      // the ordinary sodium pools keep their own colour and spacing.
      const radius = fromTower.div(15).pow2().add(lateral.sub(13.7).div(8).pow2());
      const spill = color(0xffb687).mul(float(.16).div(radius.add(1).pow2())).mul(night);
      mats.ggRoad.emissiveNode = spill;
      mats.ggWalk.emissiveNode = spill;
    }
    // Flush steel finger joints on each side of the tower bays. Fade sub-pixel grooves;
    // no top, collision seam or shadow-casting coplanar overlay in the wheel's path.
    const teeth = lateral.mul(5).fract().sub(.5).abs().mul(.16);
    const groove = fromTower.sub(16).abs().sub(teeth).abs();
    const pixel = fwidth(station).max(.015);
    const joint = float(1).sub(smoothstep(.025,pixel.add(.05),groove)).mul(float(.12).div(pixel).min(1));
    mats.ggRoad.colorNode = color(0x424143).mul(float(1).sub(joint.mul(.47)));
    mats.ggWalk.colorNode = color(0x898782).mul(float(1).sub(joint.mul(.62)));
    function quad(out, a, b, sa0, sa1, sb0, sb1, lift = 0.012, height = road) {
      const p = F.at(a, sa0, height(a,sa0) + lift), q = F.at(a, sa1, height(a,sa1) + lift);
      const r = F.at(b, sb1, height(b,sb1) + lift), s = F.at(b, sb0, height(b,sb0) + lift);
      out.push(...p, ...q, ...r, ...p, ...r, ...s);
    }
    const sidewalkHeight = road;
    const panelPosition = [], panelUV = [];
    const slats = [];
    const slat = new THREE.BoxGeometry(.074, .80, .048);
    const transform = new THREE.Matrix4();
    function infill(p, q, u0, u1) {
      if (!lightWorld) {
        // 004/006: wide flat bars, with a dark return face even looking almost along the rail.
        const yaw = Math.atan2(q[0]-p[0], q[2]-p[2]);
        for (let i=0;i<18;i++) {
          const u=(i+.5)/18;
          slats.push(p[0]+(q[0]-p[0])*u,p[1]+(q[1]-p[1])*u+.65,p[2]+(q[2]-p[2])*u,yaw);
        }
        return;
      }
      for (const [point, u, h] of [[p,u0,.26],[q,u1,.26],[q,u1,1.05],[p,u0,.26],[q,u1,1.05],[p,u0,1.05]]) {
        panelPosition.push(point[0], point[1] + h, point[2]);
        panelUV.push(u, h);
      }
    }
    function finishPanel() {
      if (slats.length) {
        const mesh=new THREE.InstancedMesh(slat,railSteel,slats.length/4);
        for(let i=0;i<slats.length;i+=4) {
          transform.makeRotationY(slats[i+3]);
          transform.setPosition(slats[i],slats[i+1],slats[i+2]);
          mesh.setMatrixAt(i/4,transform);
        }
        mesh.computeBoundingSphere();
        mesh.name='Golden Gate flat-bar railing';
        group.add(mesh);
        railPanels.push(mesh);
        slats.length=0;
        return;
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(panelPosition, 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(panelUV, 2));
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, pickets);
      mesh.name = 'Golden Gate sidewalk pickets';
      group.add(mesh);
      railPanels.push(mesh);
      panelPosition.length = panelUV.length = 0;
    }
    function thinBeam(p, q, thick, wide) {
      // The generic bridge builder deliberately omits wire-thin members from collision. These are actual
      // accessible guardrails, so register each drawn rail with the same bounded slope approximation.
      P.beam(railSteel, p, q, thick, wide);
      const dx = q[0] - p[0], dz = q[2] - p[2], dy = q[1] - p[1];
      const run = Math.hypot(dx, dz), len = Math.hypot(run, dy);
      if (len < 1e-6) return;
      const n = Math.max(1, Math.ceil(run / 24), Math.ceil(Math.min(run, Math.abs(dy)) / 0.1));
      for (let k = 0; k < n; k++) {
        const u = (k + 0.5) / n;
        ride?.addBox({ x: p[0] + dx * u, y: p[1] + dy * u, z: p[2] + dz * u },
          { x: (run < 1e-6 ? thick : wide) / 2, y: (Math.abs(dy) / n + thick * run / len) / 2,
            z: (run / n + thick * Math.abs(dy) / len) / 2 }, Math.atan2(dx, dz),
          { support: false, layered: true, source: 'bridge:golden-gate-rail' });
      }
    }
    for (let i = 0; i < count; i++) {
      const a = t0 + (t1 - t0) * i / count, b = t0 + (t1 - t0) * (i + 1) / count;
      const da = detour(a), db = detour(b);
      if(registry){
        const corners=[[a,-half-da],[a,half+da],[b,half+db],[b,-half-db]]
          .map(([t,s])=>F.at(t,s,road(t,s)));
        const ring=corners.map(([x,,z])=>[x,z]);
        deckMasks.push({ring:[...ring,ring[0]],minY:Math.min(...corners.map(p=>p[1]))-.65,
          maxY:Math.max(...corners.map(p=>p[1]))+.65});
      }
      for (const sign of [-1, 1]) {
        const outerA = sign * (half + da), outerB = sign * (half + db);
        if (da > 1e-7 || db > 1e-7) {
          // Add only the region outside the original 27 m deck. Its drawn facets are also the support.
          const lowA = sign < 0 ? outerA : half, highA = sign < 0 ? -half : outerA;
          const lowB = sign < 0 ? outerB : half, highB = sign < 0 ? -half : outerB;
          const p = F.at(a, lowA, road(a)), q = F.at(a, highA, road(a));
          const r = F.at(b, highB, road(b)), s = F.at(b, lowB, road(b));
          const top = [...p, ...q, ...r, ...p, ...r, ...s];
          ride?.addTriangles(top, null, 'pavement', { layered: true, shore: true, source: 'bridge:golden-gate-walkway' });
          const pos = top.slice();
          for (const [u, v] of [[p,q],[q,r],[r,s],[s,p]])
            pos.push(...u, u[0],u[1]-0.6,u[2], v[0],v[1]-0.6,v[2], ...u, v[0],v[1]-0.6,v[2], ...v);
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.computeVertexNormals();
          P.add(mats.ggRoad, geo);
          const outline = [p,q,r,s].map(v => ({ x:v[0], z:v[2] }));
          ride?.addPrism(outline, Math.min(road(a),road(b))-0.602, Math.min(road(a),road(b))-0.002,
            { support:false, layered:true, source:'bridge:golden-gate-walkway:slab' });
        }
        const innerA = sign * (9.6 + da), innerB = sign * (9.6 + db);
        const loA = sign < 0 ? outerA : innerA, hiA = sign < 0 ? innerA : outerA;
        const loB = sign < 0 ? outerB : innerB, hiB = sign < 0 ? innerB : outerB;
        // Crossfall decks already draw their fine sidewalk facets with the concrete material.
        // A coarse overlay would intersect that non-planar grid, producing dark holes/z-fighting.
        const fitted=[a,b].some(t=>[-half,half].some(s=>Math.abs(road(t,s)-road(t))>1e-6));
        if(!fitted)quad(bands.walk, a,b, loA,hiA,loB,hiB, 0.012, sidewalkHeight);
        // Road-facing steel rub rail, separate from the open ocean-facing parapet (003/004).
        // Leave breaks onto the deck, and keep the whole tower detour and landing mouths open.
        if (!da && !db && i>7 && i<count-8 && i%28<25) {
          const ra=F.at(a,innerA,road(a,innerA)+.70),rb=F.at(b,innerB,road(b,innerB)+.70);
          thinBeam(ra,rb,.22,.14);
          D.trim.box(railSteel,ra[0],ra[1]-.70,ra[2],.12,.69,.13);
        }
        // The western rail turns sharply across the south join at the end of
        // the viaduct. Stop it on both sides of this turning pocket.
        const westPocket=sign<0&&i<4;
        if(!westPocket)for (const h of [0.25, 1.05])
          thinBeam(F.at(a,outerA,sidewalkHeight(a,outerA)+h), F.at(b,outerB,sidewalkHeight(b,outerB)+h), 0.16, 0.16);
        if(!westPocket)infill(F.at(a,outerA,road(a,outerA)), F.at(b,outerB,road(b,outerB)), i * 18, (i+1) * 18);
        if (!westPocket && i % 2 === 0) {
          // Posts stand 1.5 cm proud of the 16 cm rails and end inside the cap: equal widths and a shared top
          // plane fought along the cap (playtest round 1).
          const p = F.at(a,outerA,sidewalkHeight(a,outerA));
          P.box(mats.orange, p[0],p[1],p[2], 0.19,1.05,0.19);
        }
        if (!westPocket && i % 14 === 0) {
          const y = sidewalkHeight(a,outerA);
          const foot = F.at(a,outerA,y);
          D.box(mats.orange, ...foot, .33,1.65,.33);
          D.trim.box(railSteel,...foot,.48,.17,.48);
          D.trim.cyl(railSteel,foot[0],y+1.60,foot[2],.25,.14,.42,8);
          D.beam(mats.orange, foot, F.at(a,outerA,y+7.8), .19,.19);
          const elbow = F.at(a,outerA-sign*.64,y+8.05);
          const head = F.at(a,outerA-sign*2.35,y+8.05);
          D.beam(mats.orange, F.at(a,outerA,y+7.5), elbow,.19,.16);
          D.beam(mats.orange, elbow, head,.18,.16);
          D.trim.beam(railSteel,F.at(a,outerA,y+6.85),F.at(a,outerA-sign*1.15,y+8.02),.13,.10);
          D.trim.box(railSteel,...F.at(a,outerA-sign*2.25,y+7.95),.93,.20,.50);
          D.trim.box(mats.orange, ...head,.76,.18,.42);
          D.trim.box(mats.lamp, head[0],head[1]-.14,head[2],.64,.14,.34);
          if(!lightWorld){
            lampPositions.push(head[0],head[1]-.22,head[2],1);
            const grade=(road(a+1)-road(a-1))/2;
            window.NYC.lampPools?.add(head[0],road(a),head[2],6,0xffc786,grade*F.ux,grade*F.uz);
          }
        }
      }
      if (i % 32 === 31 || i === count - 1) finishPanel();
      // Real bridge: six lanes and a movable centre barrier. Paint gives that layout without adding a
      // new road obstruction; the existing traffic graph and player's crossing freedom are unchanged.
      for (const s of [-9.5, 9.5]) quad(bands.white, a,b, s-0.07,s+0.07,s-0.07,s+0.07);
      for (const s of [-0.15, 0.15]) quad(bands.yellow, a,b, s-0.055,s+0.055,s-0.055,s+0.055);
      if (i % 3 === 0) for (const s of [-6.33,-3.17,3.17,6.33])
        quad(bands.white, a,b, s-0.07,s+0.07,s-0.07,s+0.07);
    }
    // Continue each side path onto land. The centreline endpoint can be several metres above adjacent
    // ground, especially at Marin; a painted strip ending at the deck edge would not be a rideable exit.
    const landSurface = [], landRoad = [];
    // On the bent south approach the west edge sweeps inward faster than a
    // rider at speed can follow. Carry the outside of that turn over the bank.
    for (let i=-12;i<0;i++) {
      const a=t0+i,b=a+1,top=[];
      quad(top,a,b,-half-westFlare(i),-half,-half-westFlare(i+1),-half,0,
        t=>road(t,-half));
      ride?.addTriangles(top,null,'pavement',{layered:true,shore:true,source:'bridge:golden-gate-west-flare'});
      landSurface.push(...top);
    }
    for (const edge of [t0,t1]) {
      const dir=edge===t0?-1:1;
      for (let i=0;i<40;i++) for(let j=0;j<20;j++) {
        const x=edge+dir*i,y=edge+dir*(i+1),lo=-9.6+19.2*j/20,hi=-9.6+19.2*(j+1)/20;
        const top=[];
        quad(top,Math.min(x,y),Math.max(x,y),lo,hi,lo,hi,0,road);
        ride?.addTriangles(top,null,'pavement',{layered:true,shore:true,source:'bridge:golden-gate-road-access'});
        landRoad.push(...top);
      }
    }
    for (const edge of [t0,t1]) for (const sign of [-1,1]) {
      const dir = edge === t0 ? -1 : 1, length = 40, n = 40;
      const lo = sign < 0 ? -half : 9.6, hi = sign < 0 ? -9.6 : half;
      const landingY = road;
      for (let i=0;i<n;i++) {
        const x=edge+dir*length*i/n, y=edge+dir*length*(i+1)/n;
        const a=Math.min(x,y), b=Math.max(x,y);
        // Match the varying land across the path as well as along it. One wide quad can cut through
        // an 8 m terrain triangle even when both edges agree, leaving visible holes and uneven contact.
        for (let j=0;j<4;j++) {
          const left=lo+(hi-lo)*j/4, right=lo+(hi-lo)*(j+1)/4, top=[];
          quad(top,a,b,left,right,left,right,0,landingY);
          ride?.addTriangles(top,null,'pavement',{layered:true,shore:true,source:'bridge:golden-gate-land-access'});
          landSurface.push(...top);
        }
        const outer=sign*half;
        if(edge===t0&&sign<0&&i<12)continue;
        for(const h of [0.25,1.05])
          thinBeam(F.at(a,outer,landingY(a,outer)+h),F.at(b,outer,landingY(b,outer)+h),0.16,0.16);
        infill(F.at(a,outer,road(a,outer)),F.at(b,outer,road(b,outer)),(a-edge)*4.5,(b-edge)*4.5);
        if(i%8===0){const p=F.at(x,outer,landingY(x,outer));P.box(mats.orange,p[0],p[1],p[2],0.19,1.05,0.19);}
      }
      finishPanel();
    }
    const landingGeometry=new THREE.BufferGeometry();
    landingGeometry.setAttribute('position',new THREE.Float32BufferAttribute(landSurface,3)); landingGeometry.computeVertexNormals();
    P.add(mats.ggWalk,landingGeometry);
    const roadGeometry=new THREE.BufferGeometry();
    roadGeometry.setAttribute('position',new THREE.Float32BufferAttribute(landRoad,3)); roadGeometry.computeVertexNormals();
    P.add(mats.ggRoad,roadGeometry);
    for (const [key, mat] of [['walk',mats.ggWalk],['white',mats.ggWhite],['yellow',mats.ggYellow]]) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(bands[key], 3)); geo.computeVertexNormals();
      D.add(mat, geo);
    }
    if(registry)registry.registerStreetSite({id:'golden-gate-span',polygons:deckMasks,
      heightAt:(x,z)=>road(F.t([x,z]),F.s([x,z]))});
  }
  // A truss deck between stations t0 < t1 of frame F with roadway height road(t): chords, deck plate, side verticals and
  // diagonals every `panel` m (detail), lamps every 50 m (detail)
  function trussDeck(P, D, F, t0, t1, road, width, depth, mat, { panel = 7.6, lamps = true, outerRail = true } = {}) {
    const n = Math.max(2, Math.ceil((t1 - t0) / 4));
    for (let i = 0; i < n; i++) {
      const a = t0 + ((t1 - t0) * i) / n, b = t0 + ((t1 - t0) * (i + 1)) / n;
      for (const s of [-width / 2, width / 2]) {
        if (outerRail) P.beam(mat, F.at(a, s, road(a) + 0.6), F.at(b, s, road(b) + 0.6), 1.2, 0.9); // top chord
        P.beam(mat, F.at(a, s, road(a) - depth), F.at(b, s, road(b) - depth), 1.2, 0.9); // bottom chord
      }
      deck(P, F, a, b, road, width, 0.6, width === GG.width ? 'bridge:golden-gate' : 'bridge:bay-upper',0,t0);
      P.beam(mat, F.at(a, 0, road(a) - depth + 0.5), F.at(b, 0, road(b) - depth + 0.5), 0.5, width); // lower lateral plate
    }
    for (let t = t0; t < t1; t += panel) {
      const t2 = Math.min(t1, t + panel);
      for (const s of [-width / 2, width / 2]) {
        const chord=(v)=>outerRail?road(v)+.6:road(v,s)-.6;
        D.beam(mat, F.at(t, s, road(t) - depth), F.at(t, s, chord(t)), 0.5, 0.5);
        D.beam(mat, F.at(t, s, road(t) - depth), F.at(t2, s, chord(t2)), 0.35, 0.35);
      }
      if (lamps && Math.round(t / panel) % 7 === 0) for (const s of [-width / 2 + 0.4, width / 2 - 0.4]) {
        D.beam(mats.grey, F.at(t, s, road(t)), F.at(t, s, road(t) + 7), 0.22, 0.22);
        D.box(mats.lamp, ...F.at(t, s * 0.97, road(t) + 7), 0.8, 0.3, 0.5);
      }
    }
  }
  // suspenders from a cable y(t) down to the deck's top chord
  function suspenders(D, F, tA, tB, cableY, road, offsets, mat, attachment = 0.6) {
    for (let t = tA + SUSPENDER_STEP / 2; t < tB; t += SUSPENDER_STEP) {
      const yc = cableY(t), yr = road(t) + attachment;
      if (yc - yr < 1.5) continue;
      for (const s of offsets) D.beam(mat, F.at(t, s, yr), F.at(t, s, yc), 0.18, 0.4);
    }
  }
  function finish(P, D, name, centre) {
    const g = new THREE.Group();
    g.name = name;
    const a = P.build(g, name);
    const dg = new THREE.Group();
    dg.name = `${name}:detail`;
    const b = D.build(dg, `${name}:detail`, { shadow: false });
    g.add(dg);
    detail.push({ dg, centre });
    group.add(g);
    return { tris: a.tris + b.tris, draws: a.draws + b.draws };
  }
  const stats = [];

  // ===================================================================================================================
  // Golden Gate Bridge
  // ===================================================================================================================
  if (B.goldenGate && B.goldenGate.towers.length === 2) {
    const g = B.goldenGate;
    const P = createParts(), D = createParts();
    const [tS, tN] = g.towers.slice().sort((p, q) => q.c[1] - p.c[1]); // south first (larger z)
    const L = Math.hypot(tN.c[0] - tS.c[0], tN.c[1] - tS.c[1]);
    const F = frame(tS.c, (tN.c[0] - tS.c[0]) / L, (tN.c[1] - tS.c[1]) / L);
    const yaw = Math.atan2(F.ux, F.uz);
    if (!lightWorld) {
      // Overlapping plates and paired rivet rows, after the upward tower photograph (005).
      const plate = tile(128, 128, (x, y) => {
        const edge = x < 2 || y < 2;
        const dx = Math.min(Math.abs(x-8), Math.abs(x-119)), dy = y%16-8;
        const r=dx*dx+dy*dy;
        const shade = edge ? 102 : x===2||y===2 ? 251 : r<15 ? (dy<0?254:134)
          : r<25 ? 158 : 222+Math.round(6*Math.cos(x*.16));
        return [shade,shade,shade,255];
      });
      const {positionWorld: pos, normalWorldGeometry: n, vec2, texture, color, mix, step} = window.NYC.TSL;
      const across = vec2(F.sx,F.sz), along = vec2(F.ux,F.uz);
      const u = mix(pos.xz.dot(across), pos.xz.dot(along), step(.7,n.xz.dot(across).abs()));
      towerSteel.map = plate;
      towerSteel.colorNode = color(0xc34a32).mul(texture(plate,vec2(u.mul(.8),pos.y.mul(.4))));
      const {float,smoothstep}=window.NYC.TSL;
      const height=pos.y.sub(W),alongTower=pos.xz.sub(vec2(F.o[0],F.o[1])).dot(along);
      const nearTower=float(1).sub(smoothstep(12,32,alongTower.abs().min(alongTower.sub(L).abs())));
      // Light from the pier and deck overlaps continuously. The first portal
      // (111–121 m) receives the crest, then the wash fades toward the cap.
      const rise = smoothstep(13, GG.road+18, height);
      const fade = smoothstep(GG.road+33, 225, height);
      // Soften the steel-to-paving transition in the last metres of the wash;
      // below the deck the separate pier wash is still visible from the fort.
      const foot = smoothstep(0, 6, height.sub(GG.road).abs()).mul(.32).add(.68);
      const wash = float(.28).add(rise.mul(.72)).sub(fade.mul(.75)).mul(foot);
      // Use the actual stepped plan: the projecting cells catch more light
      // than the recessed webs. No repeated bands painted onto the steel.
      const signedStation=mix(alongTower,alongTower.sub(L),step(L/2,alongTower));
      const relief=smoothstep(2,6.5,signedStation.abs());
      const facing=float(.23).add(n.xz.dot(along).abs().mul(.32))
        .add(relief.mul(.25)).add(n.y.negate().max(0).mul(.26));
      towerSteel.emissiveNode=color(0xf38856).mul(facing).mul(wash).mul(.65).mul(nearTower)
        .mul((window.NYC.cityUniforms?.uInteriorGlow||float(0)).sub(.5).max(0));
      // A rolled cap channel: bolts travel along the rail in pairs at each splice, as in 006.
      const cap = tile(128,32,(x,y)=>{
        const dx=Math.min(Math.abs(x-12),Math.abs(x-28),Math.abs(x-98),Math.abs(x-114));
        const dy=y-16;
        const shade=x===0||x===1?106:dx*dx+dy*dy<22?(dy<0?250:117):218;
        return [shade,shade,shade,255];
      });
      railSteel.colorNode=color(0xb4432c).mul(texture(cap,vec2(pos.xz.dot(along).mul(.8),pos.y.sub(.97).mul(6.25))));
    }
    // towers as OSM draws them, heights over the water
    let legS = [];
    for (const tw of g.towers) {
      for (const p of tw.parts) {
        const pts = flatPts(p.ring);
        P.prism(p.material === 'concrete' || p.support === 'pylon' ? mats.concrete : towerSteel, pts, W + p.min, W + (p.h ?? 13));
        if (p.ring.length === 8 && p.min > GG.road) {
          const t = F.t(tw.c), half = Math.max(...pts.map(v => Math.abs(F.s(v))));
          // Ribbed transoms with stepped corbels at the jambs; all dimensions here are visual estimates.
          for (const sign of [-1,1]) {
            for (let j=0;j<3;j++) {
              const width=1.15*(3-j);
              P.trim.box(towerSteel,...F.at(t,sign*(half-width/2),W+p.min-(j+1)*.8),width+0.25,.85,3.5,yaw);
            }
          }
          for (const face of [-1,1]) for (let j=-4;j<=4;j++) {
            const centre = half*j/5;
            const flange = [[1.74,centre-.78],[1.74,centre+.78],[2.38,centre+.23],[2.38,centre-.23]]
              .map(([depth,offset]) => { const [x,,z]=F.at(t+face*depth,offset,0); return [x,z]; });
            P.trim.prism(towerSteel,flange,W+p.min+.25,W+p.h-.25);
          }
        }
        if (p.h === tw.top && p.min >= 195) {
          const [x,z] = centroid(p.ring);
          P.trim.box(towerSteel,x,W+tw.top,z,2.4,.72,4.8,yaw);
          P.trim.box(towerSteel,x,W+tw.top+.72,z,1.4,.65,3.8,yaw);
          P.trim.cyl(beacon,x,W+tw.top+1.37,z,.4,.34,.7,8);
        }
      }
      // the legs' tops carry the cables: lateral offsets of the top stage's two legs
      const tops = tw.parts.filter((p) => p.min >= 195 && p.h === tw.top).map((p) => F.s(centroid(p.ring)));
      if (tops.length === 2) legS = tops.sort((a, b) => a - b);
      for (const p of tw.parts.filter((q) => q.min >= 13 && q.min < 30 && q.h <= 74)) {
        const c = centroid(p.ring);
        obb(c[0], c[1], F.ux, F.uz, 16, 10, W, W + tw.top);
      }
    }
    if (legS.length !== 2) legS = [-GG.width / 2, GG.width / 2];
    // The photographs show open X bracing below the roadway, not empty ladder frames.
    // Keep these members below the navigable deck and tie them to the existing tower legs.
    for (const t of [0,L]) for (const [bottom,top] of [[14,48],[53,GG.road-2]]) {
      P.beam(mats.orange,F.at(t,legS[0],W+bottom),F.at(t,legS[1],W+top),1.1,1.1);
      P.beam(mats.orange,F.at(t,legS[1],W+bottom),F.at(t,legS[0],W+top),1.1,1.1);
    }
    // Deck between the source ways' ends. The main span retains the published roadway datum; both land approaches
    // now connect to committed regional DEM coverage (the original level, truncated flight-scene ends did not).
    const ts = g.decks.flatMap((d) => flatPts(d.pts)).map((p) => F.t(p));
    const t0 = Math.min(...ts), t1 = Math.max(...ts), tEndS = t0;
    // Follow the committed deck ways' curved approaches rather than stopping eight metres below the road.
    // Where the two carriageways overlap, their lateral midpoint is the bridge centre. Unsurveyed heights are an
    // authored, visible estimate from the 75 m tower roadway to the measured land at each source endpoint.
    const baseAt = F.at;
    const offsetsAt = t => {
      const hits = [];
      for (const d of g.decks) {
        const pts = flatPts(d.pts);
        for (let i = 1; i < pts.length; i++) {
          const a = F.t(pts[i - 1]), b = F.t(pts[i]);
          if (t < Math.min(a, b) - 1e-5 || t > Math.max(a, b) + 1e-5 || Math.abs(b - a) < 1e-6) continue;
          hits.push(F.s(pts[i - 1]) + (F.s(pts[i]) - F.s(pts[i - 1])) * (t - a) / (b - a));
        }
      }
      return hits.length ? (Math.min(...hits) + Math.max(...hits)) / 2 : 0;
    };
    const bendKnots = [...new Set([...ts, 0, L])].sort((a, b) => a - b)
      .map(t => [t, t >= 0 && t <= L ? 0 : offsetsAt(t)]);
    const rawBend = t => {
      for (let i = 1; i < bendKnots.length; i++) {
        const [a, ya] = bendKnots[i - 1], [b, yb] = bendKnots[i];
        if (t <= b) return ya + (yb - ya) * (t - a) / (b - a);
      }
      return bendKnots.at(-1)[1];
    };
    // The final source-way midpoint doubles back just before the Marin endpoint, making offset
    // guardrails cross their own sidewalk. Ease only the last 80 m to the same endpoint, with an
    // axis-aligned tangent where the land access continues. Do not change the shared DEM or actor graph.
    const smoothStart = Math.max(L, t1 - 80), smoothLength = t1 - smoothStart;
    const startBend = rawBend(smoothStart), endBend = rawBend(t1);
    const startSlope = Math.max(-0.35,Math.min(0.35,(startBend-rawBend(smoothStart-4))/4));
    const bend = t => {
      if (t <= smoothStart || smoothLength < 1) return rawBend(t);
      if (t >= t1) return endBend;
      const u = (t-smoothStart)/smoothLength, u2=u*u, u3=u2*u;
      return (2*u3-3*u2+1)*startBend+(u3-2*u2+u)*smoothLength*startSlope+(-2*u3+3*u2)*endBend;
    };
    F.at = (t, s, y) => baseAt(t, s + bend(t), y);
    const approachHeight=(x,z)=>Math.max(W,window.NYC.sfDestinationFloorAt?.(x,z,true)??ground(x,z));
    const landY = t => { const p = F.at(t, 0, 0); return approachHeight(p[0], p[2]) + 0.05; };
    const southY = landY(t0), northY = landY(t1);
    const centreRoad = t => t < 0 ? Math.max(landY(t), southY + (W + GG.road - southY) * (t - t0) / -t0)
      : t > L ? Math.max(landY(t), W + GG.road + (northY - W - GG.road) * (t - L) / (t1 - L)) : W + GG.road;
    const fittedRoad = (t,s=0) => {
      const p=F.at(t,s,0);
      if(t<t0||t>t1) return approachHeight(p[0],p[2])+.05;
      const distance=Math.min(t-t0,t1-t);
      if(distance>=40) return centreRoad(t);
      const edge=t-t0<t1-t?t0:t1,e=F.at(edge,s,0);
      const u=1-distance/40,fade=u*u*(3-2*u);
      return Math.max(approachHeight(p[0],p[2])+.05,centreRoad(t)+(approachHeight(e[0],e[2])+.05-centreRoad(edge))*fade);
    };
    // Matching heights alone leaves a sharp valley where downhill terrain meets the deck.
    // The wheel's forward sweep then strikes real slab volume. Blend the last/first four
    // metres with matching tangents, staying above the original terrain/deck profile.
    // This is an authored bridge transition, not a change to SF's DEM or native physics.
    const gates={};
    for(const [name,t] of [['southGate',t0-40],['northGate',t1+40]]){
      gates[name]=[-GG.width/2,GG.width/2].map(s=>F.at(t,s,fittedRoad(t,s)));
    }
    const visitorGround=prepareVisitorSites?.(group,gates);
    const road = (t,s=0) => {
      if(visitorGround&&(t<t0-16||t>t1+16)){
        const gate=t<t0?t0-40:t1+40;
        const p=F.at(gate,s,0),u=Math.max(0,1-Math.abs(t-gate)/24);
        const lift=visitorGround(p[0],p[2])+.05-fittedRoad(gate,s);
        return fittedRoad(t,s)+lift*u*u*(3-2*u);
      }
      const edge=Math.abs(t-t0)<Math.abs(t-t1)?t0:t1,a=edge-4,b=edge+4;
      if(t<=a||t>=b)return fittedRoad(t,s);
      const ya=fittedRoad(a,s),yb=fittedRoad(b,s),e=.01;
      const ma=(fittedRoad(a+e,s)-fittedRoad(a-e,s))/(2*e),mb=(fittedRoad(b+e,s)-fittedRoad(b-e,s))/(2*e);
      const u=(t-a)/(b-a),u2=u*u,u3=u2*u;
      const eased=(2*u3-3*u2+1)*ya+(u3-2*u2+u)*(b-a)*ma+(-2*u3+3*u2)*yb+(u3-u2)*(b-a)*mb;
      return Math.max(fittedRoad(t,s),eased);
    };
    trussDeck(P, D, F, tEndS, t1, road, GG.width, GG.depth, mats.orange, { outerRail: false, lamps: false });
    goldenGateDeck(P, D, F, tEndS, t1, L, road);
    // The east-side gates are parked open along the outer edge. The signs identify this
    // game path rather than claiming current access rules from the 2006 photograph (017).
    if (typeof document !== 'undefined') {
      const canvas=document.createElement('canvas');
      canvas.width=512; canvas.height=256;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#efeada'; ctx.fillRect(0,0,512,256);
      ctx.fillStyle='#993f32'; ctx.fillRect(0,0,512,76);
      ctx.textAlign='center'; ctx.fillStyle='#fffaf0';ctx.font='bold 48px sans-serif';
      ctx.fillText('EAST SIDEWALK',256,55);
      ctx.fillStyle='#263b3c';ctx.font='bold 39px sans-serif';ctx.fillText('GOLDEN GATE',256,139);
      ctx.font='28px sans-serif';ctx.fillText('SHARED PATH',256,191);
      ctx.fillStyle='#d9a344';ctx.fillRect(16,215,480,21);
      const signMap=new THREE.CanvasTexture(canvas);
      signMap.colorSpace=THREE.SRGBColorSpace;
      signMap.anisotropy=4;
      const sign=std(0xffffff,.84,0);sign.map=signMap;
      const zinc=std(0x898a7e,.66,.27);
      for(const t of [t0+12,t1-12]) {
        const s=GG.width/2+.12;
        const p=(dt,h,inset=0)=>F.at(t+dt,s-inset,road(t+dt,s)+h);
        for(const dt of [-1.65,1.65])D.trim.cyl(zinc,...p(dt,0),.065,.065,2.12,8);
        for(const h of [.48,2.04])D.trim.beam(zinc,p(-1.65,h),p(1.65,h),.075,.075);
        for(let i=0;i<16;i++) {
          const start=-1.65+i*.20;
          for(const dir of [-1,1]) {
            const d=Math.min(1.56,dir>0?1.65-start:start+1.65);
            if(d>.01)D.trim.beam(zinc,p(start,.48),p(start+dir*d,.48+d),.019,.019);
          }
        }
        const [x,y,z]=p(0,1.37,.05);
        D.add(sign,new THREE.PlaneGeometry(1.42,.71),D.at(x,y,z,yaw-Math.PI/2));
      }
    }
    // Approach viaduct bents: steel trestles on concrete footings, rooted in the minimum
    // terrain under each footprint. Estimated spacing, kept outside the suspended/fort spans.
    const anchorS = g.supports.find((s) => s.name === 'South Anchorage'), anchorN = g.supports.find((s) => s.name === 'North Anchor');
    const tA = anchorS ? F.t(anchorS.c) : -343, tB = anchorN ? F.t(anchorN.c) : L + 343;
    for(const [start,end] of [[t0+25,tA-45],[tB+55,t1-20]]) for(let t=start;t<end;t+=48) {
      const top=road(t)-GG.depth;
      const feet=[];
      for(const s of [-10.5,10.5]) {
        const p=F.at(t,s,0),base=Math.min(...[-2,0,2].flatMap(dt=>[-2,0,2].map(ds=>{
          const q=F.at(t+dt,s+ds,0);return ground(q[0],q[2]);}))) - .7;
        if(top-base<3)continue;
        P.box(mats.concrete,p[0],base,p[2],4,1.5,4);
        P.beam(mats.orange,F.at(t,s,base+1),F.at(t,s,top),1.3,1.3);
        feet.push({s,y:base+1});
      }
      if(feet.length===2) {
        P.beam(mats.orange,F.at(t,-10.5,top),F.at(t,10.5,top),1,1);
        P.beam(mats.orange,F.at(t,-10.5,feet[0].y),F.at(t,10.5,top),.65,.65);
        P.beam(mats.orange,F.at(t,10.5,feet[1].y),F.at(t,-10.5,top),.65,.65);
      }
    }
    // Fort Point's distinctive 320 ft arch: source-located, with an estimated rise below the existing
    // deck. Its steel members are drawn and registered, leaving the fort and waterfront unobstructed.
    const fort = window.NYC.LANDMARK_SITES?.['Fort Point'];
    if (fort) {
      const centre = F.t([fort.x, fort.z]), start = centre - 48.75, end = centre + 48.75;
      if (start >= tEndS && end <= t1) {
        const n = 20, archY = t => road(t) - GG.depth - 1 - 27 * ((t - centre) / 48.75) ** 2;
        for (const side of [-10.5, 10.5]) for (let i = 0; i < n; i++) {
          const a = start + (end-start)*i/n, b = start + (end-start)*(i+1)/n;
          P.beam(mats.orange, F.at(a,side,archY(a)), F.at(b,side,archY(b)), 1.2, 1.2);
          if (i % 2 === 0) P.beam(mats.orange, F.at(a,side,archY(a)), F.at(a,side,road(a)-GG.depth), 0.6, 0.6);
        }
        // Springings reach foundations instead of ending in midair above the fort's slopes.
        for(const t of [start,end]) for(const side of [-10.5,10.5]) {
          const p=F.at(t,side,0),base=Math.min(...[-2,2].flatMap(dt=>[-2,2].map(ds=>{
            const q=F.at(t+dt,side+ds,0);return ground(q[0],q[2]);})))-1;
          const top=archY(t)+1;
          if(top>base)P.box(mats.concrete,p[0],base,p[2],4,top-base,4);
        }
      }
    }
    // anchorages and pylons from their OSM outlines, from the ground (or the water) to the deck
    for (const s of g.supports) {
      const c = s.c;
      const station = F.t(c);
      const top = Math.abs(F.s(c) - bend(station)) < GG.width / 2
        ? Math.min(...flatPts(s.ring).map(p => road(F.t(p)))) - 0.62
        : road(station) + (/Pylon/.test(s.name) ? 3 : 1);
      // A centroid-only base floats on sloping land. Sink the entire source footprint.
      const base = Math.min(ground(c[0],c[1]),...flatPts(s.ring).map(p=>ground(...p))) - 1;
      if (top - base < 2) continue;
      P.prism(mats.concrete, flatPts(s.ring), base, top);
      obb(c[0], c[1], F.ux, F.uz, 12, 12, base, top);
    }
    // cables: anchorage -> south tower -> sag -> north tower -> anchorage (over the leg tops)
    const saddle = W + tS.top - GG.saddleBelowTop, low = W + GG.road + GG.cableLowAboveRoad;
    const cableY = (t) => {
      if (t >= 0 && t <= L) { const u = t / L; return saddle - (saddle - low) * (1 - (2 * u - 1) ** 2); }
      const ta = t < 0 ? tA : tB, tt = t < 0 ? 0 : L, ya = road(ta) + 2;
      const u = (t - ta) / (tt - ta);
      return ya + (saddle - ya) * u - 6 * u * (1 - u); // side spans: a slight sag (ESTIMATE)
    };
    const cableRings = new Map();
    for (const s of legS) {
      const pts = [];
      for (let k = 0; k <= 12; k++) { const t = tA + ((0 - tA) * k) / 12; pts.push(F.at(t, s, cableY(t))); }
      for (let k = 1; k <= 48; k++) { const t = (L * k) / 48; pts.push(F.at(t, s, cableY(t))); }
      for (let k = 1; k <= 12; k++) { const t = L + ((tB - L) * k) / 12; pts.push(F.at(t, s, cableY(t))); }
      const path = cable(P, mats.orange, pts, GG.cable / 2);
      // TubeGeometry samples uniformly in arc length. Its chords deviate from
      // the analytic cable in both height and lateral bend on the side spans.
      const segments = pts.length * 2;
      cableRings.set(s,Array.from({length:segments+1},(_,i)=>{
        const p=path.getPointAt(i/segments);
        return {p,t:F.t([p.x,p.z])};
      }));
    }
    function cablePoint(t,s,drop=0) {
      const rings=cableRings.get(s);
      let i=1;
      while(i<rings.length-1&&rings[i].t<t)i++;
      const a=rings[i-1],b=rings[i],u=Math.max(0,Math.min(1,(t-a.t)/(b.t-a.t)));
      const p=a.p.clone().lerp(b.p,u);
      return [p.x,p.y-drop,p.z];
    }
    // Cable feet meet the deck-edge girder. The former +0.6 m attachment was left
    // hanging when the solid road-level chord was replaced by an open guardrail.
    for (let t=tA+SUSPENDER_STEP/2;t<tB;t+=SUSPENDER_STEP) for (const s of legS) {
      const base = road(t)-.4;
      const offsets = lightWorld ? [0] : [-.36,.36];
      for (const dt of offsets)
        D.beam(mats.orange,F.at(t+dt,s,base),cablePoint(t+dt,s),.12,.13);
      // The pressed-steel band follows the slope of the big cable. Its cheeks enclose both ropes.
      D.trim.beam(mats.orange,cablePoint(t-.48,s),cablePoint(t+.48,s),1.02,1.02);
      D.trim.box(mats.orange,...F.at(t,s,base-.1),.38,.48,1.2,yaw);
      if (!lightWorld) {
        for(const dt of offsets) {
          const shoe=F.at(t+dt,s,base);
          D.trim.cyl(railSteel,...shoe,.19,.13,.78,8);
          const band=cablePoint(t+dt,s,.74);
          D.trim.box(towerSteel,...band,.39,.75,.18,yaw);
          D.trim.beam(towerSteel,cablePoint(t+dt-.085,s,.47),
            cablePoint(t+dt+.085,s,.47),.20,1.16);
        }
      }
    }
    for(const s of legS) for(let t=tA;t<tB;t+=4) {
      const b=Math.min(tB,t+4);
      D.beam(mats.orange,F.at(t,s,road(t)-.4),F.at(b,s,road(b)-.4),.35,.4);
    }
    // A visible terminal cable shoe into the abutment, entirely outside the riding width.
    for(const t of [tA,tB]) for(const s of legS) {
      const outside=Math.sign(s)*16.5,dir=t===tA?-1:1;
      const foot=F.at(t+dir*6,outside,0),base=ground(foot[0],foot[2])-1,top=road(t)+.5;
      P.box(mats.concrete,foot[0],base,foot[2],3,Math.max(1,top-base),6);
      cable(P,mats.orange,[F.at(t,s,cableY(t)),F.at(t+dir*6,outside,top)],GG.cable/2);
    }
    routes.goldengate = { source: 'GEO.bridges.goldenGate.decks', status: 'geometry-registered-route-pending',
      walkArrival: F.at(t0+110,11.55,road(t0+110,11.55)+.12),
      walkAhead: F.at(t0+140,11.55,road(t0+140,11.55)+.12),
      south: F.at(t0, 0, road(t0)), north: F.at(t1, 0, road(t1)),
      southGate: [-GG.width/2,GG.width/2].map(s=>F.at(t0-40,s,road(t0-40,s))),
      northGate: [-GG.width/2,GG.width/2].map(s=>F.at(t1+40,s,road(t1+40,s))),
      stations: Array.from({ length: Math.ceil((t1 - t0) / 4) + 1 }, (_, i) => {
        const t = t0 + (t1 - t0) * i / Math.ceil((t1 - t0) / 4); return F.at(t, 0, road(t));
      }) };
    if(window.NYC.worldTier!=='light'){
      // Vehicles run on their own lateral height on the crossfall. Stations
      // are denser near the two joints; the suspended span is level.
      const centre=t=>{
        const p=F.at(t,0,0),a=F.at(t-6,0,0),b=F.at(t+6,0,0);
        return [(a[0]+2*p[0]+b[0])/4,(a[2]+2*p[2]+b[2])/4];
      };
      const points=[];
      const heightAt=(x,z)=>{
        const t=F.t([x,z]);
        return road(t,F.s([x,z])-bend(t))+.018;
      };
      const addStation=t=>{
        const [x,z]=centre(t);points.push({x,z,heightAt});
      };
      for(const [a,b,step] of [[t0-40,t0+45,2],[t0+45,t1-45,12],[t1-45,t1+40,2]]){
        const n=Math.ceil((b-a)/step);
        for(let i=0;i<n;i++)addStation(a+(b-a)*i/n);
      }
      addStation(t1+40);
      routes.goldengate.trafficSpine=points;
    }
    const mid = F.at((tEndS + t1) / 2, 0, 0);
    const built = finish(P, D, 'bridge:golden-gate', { x: mid[0], z: mid[2], r: (t1 - tEndS) / 2 });
    if (lightWorld) {
      // Phone world: the guard rails draw only their stretches near a camera on the deck (chunkRails above).
      const gg = group.children.at(-1);
      gg.updateMatrixWorld(true);
      // Cut-offs from frozen rides at every hour (perf3 report): the rails stop 900 m out (at 300 and 600 m the far
      // approach curve, seen broadside at golden hour, flicked 10-24 pixels at the vanishing point); the rail posts
      // and lamp-standard trim (the detail mesh) stop at 1000 m (nearer, the housings beside the lit lenses made single
      // bright pixels blink at night).
      gg.traverse(o => { if (o.isMesh && o.material === railSteel)
        chunkRails(o, F, { tMin: t0 - 60, tMax: t1 + 60, nearMin: t0, nearMax: t1, deckY: t => road(Math.max(t0, Math.min(t1, t))),
          cut: o.parent?.name === 'bridge:golden-gate:detail' ? 1000 : 900 }); });
    }
    stats.push({ name: 'golden-gate-bridge', tris: built.tris + railPanels.reduce((n,p) => n+(p.geometry.index?.count ?? p.geometry.attributes.position.count)/3*(p.isInstancedMesh?p.count:1),0),
      draws: built.draws + railPanels.length });
  }

  // ===================================================================================================================
  // Bay Bridge
  // ===================================================================================================================
  let bayDeck = null;
  if (B.bayBridge && B.bayBridge.towers.length >= 4) {
    const bb = B.bayBridge;
    const P = createParts(), D = createParts();
    const ca = bb.supports.find((s) => s.name === 'Center Anchorage');
    const west = bb.towers.filter((t) => t.c[0] < (ca ? ca.c[0] + 1200 : 3200)).map((t) => t.c).sort((p, q) => p[0] - q[0]);
    const east = bb.towers.filter((t) => !west.includes(t.c));
    // the west span's axis: W1 -> W4 (straight), stations t from W1
    const L = Math.hypot(west[3][0] - west[0][0], west[3][1] - west[0][1]);
    const F = frame(west[0], (west[3][0] - west[0][0]) / L, (west[3][1] - west[0][1]) / L);
    const tw = west.map((c) => F.t(c));
    const tCA = ca ? F.t(ca.c) : (tw[1] + tw[2]) / 2;
    // the I-80 link's ends on land (the SF shore) and at Yerba Buena Island's west portal: the deck's reach
    const deckEnds = (() => {
      const RG = GEO.roadGraph, N = RG.nodes;
      let lo = Infinity, hi = -Infinity;
      RG.links.forEach(([a, b, ni, , , , , flags]) => {
        if (!(flags & 1) || !/^I-80 (EAST|WEST)BOUND$/.test(RG.names[ni])) return;
        for (const i of [a, b]) {
          const p = [N[2 * i], N[2 * i + 1]];
          if (Math.abs(F.s(p)) > 40) continue;
          lo = Math.min(lo, F.t(p)); hi = Math.max(hi, F.t(p));
        }
      });
      return Number.isFinite(lo) ? [lo, hi] : [tw[0] - 360, tw[3] + 480];
    })();
    const [tShore, tPortal] = deckEnds;
    // the upper roadway: the crown of each main span at clearance + lower deck + upper over lower, camber down to the
    // towers, the side spans eased to the shore and the portal heights (ESTIMATES)
    const crown = W + BB.clear + BB.lowerOverBottom + BB.upperOverLower;
    const atTower = crown - BB.camber;
    const knots = [[tShore, W + BB.shoreUpper], [tw[0], atTower], [(tw[0] + tw[1]) / 2, crown], [tw[1], atTower], [tCA, atTower], [tw[2], atTower], [(tw[2] + tw[3]) / 2, crown], [tw[3], atTower], [tPortal, W + BB.portalUpper]];
    const upper = (t) => {
      if (t <= knots[0][0]) return knots[0][1];
      for (let k = 0; k + 1 < knots.length; k++) {
        const [a, ya] = knots[k], [b, yb] = knots[k + 1];
        if (t <= b) { const u = (t - a) / (b - a), e = u * u * (3 - 2 * u); return ya + (yb - ya) * (k === 0 || k === knots.length - 2 ? u : e); }
      }
      return knots[knots.length - 1][1];
    };
    const lower = (t) => upper(t) - BB.upperOverLower;
    const depth = BB.upperOverLower + BB.lowerOverBottom;
    trussDeck(P, D, F, tShore, tPortal, upper, BB.width, depth, mats.grey, { panel: 9 });
    // the lower deck's roadway inside the truss
    for (let t = tShore; t < tPortal; t += 30) {
      const t2 = Math.min(tPortal, t + 30);
      deck(P, F, t, t2, lower, BB.width - 2, 0.6, 'bridge:bay-lower');
      for (const s of [-BB.width / 2 + 0.3, BB.width / 2 - 0.3])
        P.beam(mats.grey, F.at(t, s, lower(t) + 0.5), F.at(t2, s, lower(t2) + 0.5), 1, 0.6);
    }
    // towers: two legs tapering to the top with cross bracing (ESTIMATE: legs 6 m square at the water, 4 m at the top;
    // four X panels), a cap, concrete piers
    const legs = [-BB.width / 2 - 1, BB.width / 2 + 1];
    west.forEach((c, i) => {
      const t = tw[i], top = W + 160;
      for (const s of legs) {
        P.beam(mats.grey, F.at(t, s, W + 8), F.at(t, s * 0.92, top), 6, 5);
        P.box(mats.concrete, ...F.at(t, s, W - 2), 9, 10, 9, -Math.atan2(F.uz, F.ux));
      }
      const above = upper(t) + 6;
      const panels = [[W + 10, lower(t) - 3], [lower(t) + 5.8, upper(t) - 1.4],
        [above, (above + top) / 2], [(above + top) / 2, top - 6]];
      for (const [y0, y1] of panels) {
        const s0 = legs[0] + (legs[0] * -0.08) * ((y0 - W) / 160), s1 = legs[1] - legs[1] * 0.08 * ((y0 - W) / 160);
        const r0 = legs[0] + (legs[0] * -0.08) * ((y1 - W) / 160), r1 = legs[1] - legs[1] * 0.08 * ((y1 - W) / 160);
        P.beam(mats.grey, F.at(t, s0, y0), F.at(t, r1, y1), 1.2, 1.2);
        P.beam(mats.grey, F.at(t, s1, y0), F.at(t, r0, y1), 1.2, 1.2);
        P.beam(mats.grey, F.at(t, r0, y1), F.at(t, r1, y1), 2.2, 2.4);
      }
      P.beam(mats.grey, F.at(t, legs[0] * 0.92, top - 1.5), F.at(t, legs[1] * 0.92, top - 1.5), 3, 4);
    });
    // the centre anchorage: OSM outline, 67 m (OSM height), a cable housing on top up to the deck (ESTIMATE)
    if (ca) {
      P.prism(mats.concrete, flatPts(ca.ring), W - 2, Math.min(W + ca.h, lower(tCA) - 0.62));
      const [x, , z] = F.at(tCA, 0, 0);
      for (const s of [-13, 13]) P.box(mats.concrete, ...F.at(tCA, s, lower(tCA) - 0.62),
        20, upper(tCA) + 6 - lower(tCA), 4, -Math.atan2(F.uz, F.ux));
      P.box(mats.concrete, x, upper(tCA) + 5.4, z, 20, 0.6, 30, -Math.atan2(F.uz, F.ux));
    }
    // cables: shore anchorage -> W1 -> W2 -> centre anchorage -> W3 -> W4 -> island anchorage
    const saddle = W + 160 - BB.saddleBelowTop;
    const anchorY = (t) => upper(t) + 2;
    const spans = [[tShore, tw[0], 'side'], [tw[0], tw[1], 'main'], [tw[1], tCA, 'side'], [tCA, tw[2], 'side'], [tw[2], tw[3], 'main'], [tw[3], tPortal, 'side']];
    const cableY = (t) => {
      for (const [a, b, kind] of spans) {
        if (t < a || t > b) continue;
        const u = (t - a) / (b - a);
        if (kind === 'main') { const low = upper((a + b) / 2) + BB.cableLowAboveRoad; return saddle - (saddle - low) * (1 - (2 * u - 1) ** 2); }
        const ya = a === tShore || a === tCA ? anchorY(a) : saddle, yb = b === tPortal || b === tCA ? anchorY(b) : saddle;
        return ya + (yb - ya) * u - 8 * u * (1 - u);
      }
      return anchorY(t);
    };
    for (const s of [legs[0] * 0.92, legs[1] * 0.92]) {
      const pts = [];
      for (const [a, b] of spans) for (let k = pts.length ? 1 : 0; k <= 16; k++) { const t = a + ((b - a) * k) / 16; pts.push(F.at(t, s, cableY(t))); }
      cable(P, mats.grey, pts, BB.cable / 2);
    }
    suspenders(D, F, tShore, tPortal, cableY, upper, [legs[0] * 0.92, legs[1] * 0.92], mats.grey);
    // Yerba Buena Island tunnel portals (the deck runs into the island here; 23 m wide x 18 m high bore)
    const portal = (t, dir) => {
      const y = lower(t) - BB.lowerOverBottom;
      const [x, , z] = F.at(t + dir * 2, 0, 0);
      const ry = -Math.atan2(F.uz, F.ux);
      for (const s of [-13.5, 13.5]) P.box(mats.concrete, ...F.at(t + dir * 2, s, y), 4, 22, 3, ry);
      P.box(mats.concrete, x, y + 20, z, 4, 2, 30, ry);
    };
    portal(tPortal, 1);
    bayDeck = { F, t0: tShore, t1: tPortal, upper, lower, half: BB.width / 2 + 2 };
    routes.baybridge = { source: 'GEO.bridges.bayBridge + roadGraph', status: 'geometry-registered-route-pending',
      westUpper: F.at(tShore, 0, upper(tShore)), westLower: F.at(tShore, 0, lower(tShore)),
      islandUpper: F.at(tPortal, 0, upper(tPortal)), islandLower: F.at(tPortal, 0, lower(tPortal)) };

    // east span: the single tower (OSM, 160 m) as four columns (ESTIMATE spacing), decks along the OSM deck ways east of
    // the island descending from the self-anchored span to Oakland (ESTIMATE heights), the cable loop over the tower
    if (east.length) {
      const tower = east[0].c;
      const ways = bb.decks.map((d) => flatPts(d.pts)).filter((pts) => pts.some(([x]) => x > tower[0] - 450));
      let xEnd = -Infinity;
      for (const pts of ways) for (const [x] of pts) xEnd = Math.max(xEnd, x);
      const eastY = (x) => {
        const u = Math.min(1, Math.max(0, (x - (tower[0] + 300)) / (xEnd - tower[0] - 300)));
        return W + BB.sasRoad + (BB.oaklandRoad - BB.sasRoad) * u;
      };
      for (const pts of ways) {
        for (let i = 0; i + 1 < pts.length; i++) {
          const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
          if (Math.max(ax, bx) < tower[0] - 450) continue;
          const ya = eastY(ax), yb = eastY(bx);
          // The girder's top sits 6 cm under the roadway (at the roadway's height, it fought the asphalt).
          P.beam(mats.white, [ax, ya - 2.56, az], [bx, yb - 2.56, bz], 5, BB.eastDeckWidth);
          const E = frame([ax, az], (bx - ax) / Math.hypot(bx - ax, bz - az), (bz - az) / Math.hypot(bx - ax, bz - az));
          deck(P, E, 0, Math.hypot(bx - ax, bz - az), t => ya + (yb - ya) * t / Math.hypot(bx - ax, bz - az),
            BB.eastDeckWidth - 2, 0.4, 'bridge:bay-east');
          for (const s of [-(BB.eastDeckWidth - 2) / 2 + 0.3, (BB.eastDeckWidth - 2) / 2 - 0.3])
            P.beam(mats.white, E.at(0, s, ya + 0.5), E.at(Math.hypot(bx - ax, bz - az), s, yb + 0.5), 1, 0.6);
          const L2 = Math.hypot(bx - ax, bz - az);
          for (let s = 0; s < L2; s += 160) {
            const x = ax + ((bx - ax) * s) / L2, z = az + ((bz - az) * s) / L2;
            if (Math.abs(x - tower[0]) < 300) continue;
            P.cyl(mats.concrete, x, W - 2, z, 4, 3.5, eastY(x) - 5 - (W - 2), 12);
          }
        }
      }
      for (const [dx, dz] of [[-6, -6], [6, -6], [-6, 6], [6, 6]]) P.beam(mats.white, [tower[0] + dx, W, tower[1] + dz], [tower[0] + dx * 0.6, W + 160, tower[1] + dz * 0.6], 5, 5);
      for (let y = W + 30; y < W + 150; y += 30) P.box(mats.white, tower[0], y, tower[1], 14, 2, 14);
      // the cable loop: from the island side over the tower top to the far end of the self-anchored span (ESTIMATE:
      // 300 m either side, anchored in the deck ends)
      const loop = [];
      for (let k = 0; k <= 24; k++) {
        const u = k / 24, x = tower[0] - 300 + 600 * u, z = tower[1] + (k < 12 ? -1 : 1) * 0;
        const top = W + 160 - 4, end = W + BB.sasRoad + 2;
        loop.push([x, end + (top - end) * (1 - Math.abs(2 * u - 1)) ** 1.6, z]);
      }
      cable(P, mats.white, loop, 0.4);
    }
    const mid = F.at((tShore + tPortal) / 2, 0, 0);
    stats.push({ name: 'bay-bridge', ...finish(P, D, 'bridge:bay', { x: mid[0], z: mid[2], r: (tPortal - tShore) / 2 + 1500 }) });
  }

  // The Bay Bridge's roadway at (x, z) for grade-separation.js: the upper (westbound) or lower (eastbound) deck where the
  // point lies on the deck (within its half width of the axis, between the shore and the portal), else null; on land
  // short of the shore the approach climbs to the deck at 4.5% (ESTIMATE)
  function bridgeDeckAt(x, z, upperDeck) {
    if (!bayDeck) return null;
    const F = bayDeck.F, p = [x, z], t = F.t(p), s = F.s(p);
    if (Math.abs(s) > bayDeck.half + 6) {
      const d = Math.hypot(x - F.at(bayDeck.t0, 0, 0)[0], z - F.at(bayDeck.t0, 0, 0)[2]);
      if (t < bayDeck.t0 && d < 900) return { y: (upperDeck ? bayDeck.upper(bayDeck.t0) : bayDeck.lower(bayDeck.t0)) - 0.045 * d, onBridge: false };
      return null;
    }
    if (t < bayDeck.t0) {
      const d = bayDeck.t0 - t;
      return d < 900 ? { y: (upperDeck ? bayDeck.upper(bayDeck.t0) : bayDeck.lower(bayDeck.t0)) - 0.045 * d, onBridge: false } : null;
    }
    if (t > bayDeck.t1) return null;
    return { y: upperDeck ? bayDeck.upper(t) : bayDeck.lower(t), onBridge: true };
  }

  if(lampPositions.length&&window.NYC.createCarFlareMaterial){
    // Far-field lamp images: reuse the freeway's night-only, depth-tested
    // glare shader. A pixel-sized core preserves the lamp chain from shore.
    const geo=new THREE.PlaneGeometry(1,1),tints=[];
    for(let i=0;i<lampPositions.length;i+=4)tints.push(.95,.55,.24,0);
    geo.setAttribute('flarePos',new THREE.InstancedBufferAttribute(new Float32Array(lampPositions),4));
    geo.setAttribute('flareCol',new THREE.InstancedBufferAttribute(new Float32Array(tints),4));
    const mat=window.NYC.createCarFlareMaterial();
    const {attribute,cameraPosition,vec2}=window.NYC.TSL;
    const distance=cameraPosition.sub(attribute('flarePos','vec4').xyz).length();
    mat.scaleNode=vec2(distance.mul(.0028).clamp(.65,8));
    const lights=new THREE.Mesh(geo,mat);
    lights.count=tints.length/4;lights.frustumCulled=false;lights.renderOrder=2;
    lights.name='Golden Gate deck lamps';group.add(lights);
  }
  scene.add(group);
  window.NYC.bridgeStats = stats;
  window.NYC.SF_BRIDGE_ROUTES = routes;
  console.info(`[bridges] ${stats.map((s) => `${s.name} ${Math.round(s.tris / 1000)}k triangles / ${s.draws} draws`).join(', ')}`);
  const _c = new THREE.Vector3();
  return {
    group, colliders, bridgeDeckAt, routes,
    update(camera) {
      const glow = window.NYC.cityUniforms?.uInteriorGlow?.value || 0;
      const night = Math.max(0,glow-.5);
      towerSteel.emissiveIntensity = lightWorld?night*.14:0;
      beacon.color.setHex(0xf23a21).multiplyScalar(.65+night*3.4);
      mats.lamp.color.setHex(0xffd9a0).multiplyScalar(0.25 + Math.max(0, glow - 0.5) * 2.5);
      camera.getWorldPosition(_c);
      for (const panel of railPanels) {
        const sphere = panel.boundingSphere || panel.geometry.boundingSphere;
        panel.visible = sphere.center.distanceToSquared(_c) < (sphere.radius + 155) ** 2;
      }
      for (const { dg, centre: c } of detail) dg.visible = Math.hypot(_c.x - c.x, _c.z - c.z) - c.r < FAR_DETAIL;
    }
  };
}

Object.assign(window.NYC, { buildSFBridges, chunkRails });
})();
