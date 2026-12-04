(function () {
// js/landmarks.js
// San Francisco's landmarks (phase 5): models built from primitives on their real sites. A site is an OpenStreetMap
// outline (GEO.landmarks via LANDMARK_SITES, tools/geo-landmarks.mjs) with `base`, the lowest DEM ground under it, and
// `topH`, its OSM height. Every model is built in metres around a local origin on its site (y = 0 at the base, +x along
// the outline's long axis unless a model says otherwise) and placed by fitToSite; facts, sources and what is simplified
// are in provenance/landmarks/<slug>.md. Where OSM draws the structure part by part (Sutro Tower), the parts are extruded as
// drawn. Outside the core the sites stand on the interim region ground (sf-ground.js, PLAN P5-1).
// Exports: buildLandmarks(scene) -> { group, colliders }, window.NYC.landmarkCovers(x, z) (the generated building masses
// under a model are left out, buildings.js) and window.NYC.landmarkStats (triangles and draws per landmark).

const { THREE, LANDMARK_SITES } = window.NYC;
const { mergeGeometries } = window.NYC.Addons;
const { createPreWarBuildingMaterial, createCurtainWallMaterial } = window.NYC;

const UP = new THREE.Vector3(0, 1, 0);

// Local fixture illumination on the actual receiving surfaces. A directional
// component preserves the relief of ribs, pilasters and mouldings after sunset.
// `lookSides` (Coit Tower): in a night look other than Current (cityUniforms.uLookPlaces) the less exposed sides keep
// much less of the wash (0.18 on the far side instead of 0.34), so the shaft reads lit from one side, not evenly white.
function landmarkWash(material, hue, strength, lowY, range, lookSides = false) {
  const { TSL, cityUniforms } = window.NYC;
  const night = TSL.smoothstep(.48, 1.32, cityUniforms.uInteriorGlow);
  const height = TSL.positionWorld.y.sub(lowY);
  const upLight = TSL.smoothstep(0, range, height).oneMinus().mul(.52).add(.48);
  let facing = TSL.normalWorld.x.mul(.27).add(TSL.normalWorld.z.mul(.17)).add(.66);
  if (lookSides) {
    const exposed = TSL.normalWorld.x.mul(.846).add(TSL.normalWorld.z.mul(.533)).mul(.5).add(.5);
    facing = TSL.mix(facing, exposed.mul(exposed).mul(.80).add(.18), cityUniforms.uLookPlaces);
    // and the pale concrete takes less of the moon at night (albedo 60%), so the wash's sides read; day: exactly 1
    material.colorNode = TSL.materialColor.mul(TSL.mix(TSL.float(1), TSL.float(.6), night.mul(cityUniforms.uLookPlaces)));
  }
  material.emissiveNode = TSL.color(hue).mul(strength).mul(night).mul(upLight).mul(facing);
  return material;
}
window.NYC.landmarkWash = landmarkWash;

// Receiving light, shared by the mapped shell and its separately batched details.
// Taylor and Polk have parallel frontages; u is across the frontage, d towards the lamps.
function facadeFinish(material, site) {
  const { TSL, cityUniforms } = window.NYC;
  const civic = site === 'Polk';
  const x = TSL.positionWorld.x.sub(civic ? -1512.2 : -959.9);
  const z = TSL.positionWorld.z.sub(civic ? 1048.75 : -354.3);
  const u = x.mul(.158).add(z.mul(.9874));
  const d = x.mul(.9874).sub(z.mul(.158));
  const height = TSL.positionWorld.y.sub(civic ? window.NYC.GEO.landmarks['San Francisco City Hall'].base : 94.55);
  // Polk: brightest across the giant order (10–25 m), a darker base and attic; Taylor: brightest low
  const lift = civic ? TSL.smoothstep(1, 10, height).mul(TSL.smoothstep(24, 40, height).oneMinus().mul(.5).add(.5)).mul(.8).add(.2)
    : TSL.smoothstep(0, 55, height).oneMinus().mul(.65).add(.35);
  const axis = TSL.smoothstep(4, civic ? 65 : 20, u.abs()).oneMinus().mul(.45).add(.55);
  // Polk/Van Ness: both fronts alike (|d|); lit faces are those turned along the axis, side walls stay dark
  const depth = civic ? TSL.smoothstep(39, 54, d.abs()).mul(.56).add(.44) : TSL.smoothstep(-5, 2, d).mul(.56).add(.44);
  const facing = civic ? TSL.normalWorld.x.mul(.9874).sub(TSL.normalWorld.z.mul(.158)).abs().mul(.8).add(.12).sub(TSL.normalWorld.y.mul(.22)).max(.08)
    : TSL.normalWorld.x.mul(.45).sub(TSL.normalWorld.y.mul(.22)).add(.55).max(.16);
  // Polk's floodlight only starts at twilight (glow 1.25 → about 0.12) and is full at midnight (1.55)
  const night = civic ? TSL.smoothstep(1.15, 1.6, cityUniforms.uInteriorGlow) : TSL.smoothstep(.48,1.32,cityUniforms.uInteriorGlow);
  // Polk: the mapped shell is the wall in the bays behind the relief's columns and trim: a weak, neutral wash (dark
  // recesses at night, C1/C2); the warm floodlight is on the relief's trim (sf-civic-center.js, `wash` above 1)
  material.emissiveNode = TSL.color(material.color).mul(TSL.color(civic ? 0xdcdcda : 0xffe4bf))
    .mul(lift).mul(axis).mul(depth).mul(facing).mul(night).mul(civic ? 1.7 * .2 : 2.6);
  // and the shell's own colour darkens to 42 % by midnight, so the bays read as dark recesses (arithmetic blend: Naga)
  if (civic) material.colorNode = TSL.color(material.color).mul(night.mul(-.58).add(1));
  return material;
}
window.NYC.facadeFinish = facadeFinish;

// A flight of narrow steps seen from across a street alternates tread and riser below a pixel, and the
// alternation crawls as the camera moves (owner's playtest round, 2026-11-30). Between `near` and `far`
// metres from the camera the stair's normal turns to its slope plane (`slope`, a world direction) and a
// riser's colour (`toward`, optional) to the tread's: crisp steps up close, a calm sloped surface far off.
// `riser` (0..1): the share of the flight a street-level viewer sees as risers. The far normal leans that far from the
// slope plane towards the risers' facing (down the flight), so the far form takes the steps' average light; the bare
// slope plane is lit like a tread and read as a pale ramp, 2-3 times the steps' light at midday. With `bySun` the lean
// follows the sun's height (none at golden hour, `riser` with a high sun): where a low sun lights the treads and not
// the risers (the Conservatory at golden hour), the plain slope plane already matched.
// Drawing only; support and collision are untouched. Arithmetic blends (Naga).
function stairCalm(material, slope, near, far, toward = null, riser = 0, bySun = false) {
  const { TSL, cityUniforms } = window.NYC;
  const len = Math.hypot(...slope), across = Math.hypot(slope[0], slope[2]) || 1;
  const up = [slope[0] / len, slope[1] / len, slope[2] / len], down = [slope[0] / across, 0, slope[2] / across];
  let plane;
  if (bySun) {
    const w = cityUniforms.uSkySunDir.y.sub(.35).div(.4).clamp(0, 1).mul(riser);
    plane = TSL.vec3(...up).add(TSL.vec3(...down.map((d, i) => d - up[i])).mul(w)).normalize();
  } else {
    const lean = up.map((u, i) => u + (down[i] - u) * riser), l = Math.hypot(...lean);
    plane = TSL.vec3(lean[0] / l, lean[1] / l, lean[2] / l);
  }
  const t = TSL.smoothstep(near, far, TSL.positionWorld.distance(TSL.cameraPosition));
  const n = TSL.normalViewGeometry;
  material.normalNode = n.add(TSL.transformNormalToView(plane).sub(n).mul(t)).normalize();
  if (toward !== null) {
    const a = new THREE.Color(material.color), b = new THREE.Color(toward);
    material.colorNode = TSL.vec3(a.r, a.g, a.b).add(TSL.vec3(b.r - a.r, b.g - a.g, b.b - a.b).mul(t));
  }
  material.userData.stairCalm = true; // QA: finds the faded stair materials
  return material;
}
window.NYC.stairCalm = stairCalm;

// Geometry gathered per material and merged into one mesh each (a landmark costs one draw per material)
function createParts({ frame = null, surfaceOf = () => 'pavement', batchSite = false } = {}) {
  const byMat = new Map();
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _e = new THREE.Euler();
  const _s = new THREE.Vector3();
  const _p = new THREE.Vector3();
  const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();
  const R = window.NYC.RideGeometry;
  const world = (x, y, z) => frame ? { x: frame.cx + x * frame.cs - z * frame.sn, y: frame.y + y, z: frame.cz + x * frame.sn + z * frame.cs } : { x, y, z };
  const worldRing = (r) => r.map(([x, z]) => world(x, 0, z));
  const worldMatrix = frame ? new THREE.Matrix4().compose(new THREE.Vector3(frame.cx, frame.y, frame.cz),
    new THREE.Quaternion().setFromAxisAngle(UP, -frame.ang), new THREE.Vector3(1, 1, 1)) : null;
  const P = {
    // a geometry (cloned, non-indexed) under matrix m; `paint` [wall rgb + surface, trim rgb + lit share] for the
    // paint-mode facade materials (tsl-materials.js createPreWarBuildingMaterial({ paint: true }))
    add(mat, geo, m = null, paint = null, contact = {}) {
      const g = P.body(mat, geo, m, contact);
      if (mat.userData.paint) {
        const [wall, trim] = paint || mat.userData.paint;
        const n = g.attributes.position.count;
        const a = new Float32Array(n * 4), b = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) { a.set(wall, i * 4); b.set(trim, i * 4); }
        g.setAttribute('paintWall', new THREE.Float32BufferAttribute(a, 4));
        g.setAttribute('paintTrim', new THREE.Float32BufferAttribute(b, 4));
      }
      if (!byMat.has(mat)) byMat.set(mat, []);
      byMat.get(mat).push(g);
      return P;
    },
    // add()'s physical half only: registers the same contact body (surface of `mat`) without drawing; returns the
    // prepared geometry (for parts drawn some other way, e.g. instanced trees)
    body(mat, geo, m = null, contact = {}) {
      const g = geo.index ? geo.toNonIndexed() : geo.clone();
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv' && !(k === 'color' && mat.vertexColors)) g.deleteAttribute(k);
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      if (m) g.applyMatrix4(m);
      if (R && contact !== false && !mat.userData.noShadow) R.addMesh({ geometry: g, matrixWorld: worldMatrix }, surfaceOf(mat),
        { layered: true, ...contact });
      return g;
    },
    // matrix: translate (x, y, z), turn ry about y (then rx, rz), scale (sx, sy, sz)
    at(x, y, z, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) {
      _e.set(rx, ry, rz, 'YXZ');
      return new THREE.Matrix4().compose(_p.set(x, y, z), _q.setFromEuler(_e), _s.set(sx, sy, sz));
    },
    // a box standing on y (w along x, d along z), turned ry
    box(mat, x, y, z, w, h, d, ry = 0, paint = null) {
      return P.add(mat, UNIT_BOX, P.at(x, y + h / 2, z, ry, w, h, d), paint, {
        bodies: [{ centre: world(x, y + h / 2, z), halfExtents: { x: w / 2, y: h / 2, z: d / 2 }, rotationY: ry - (frame?.ang || 0) }]
      });
    },
    // a frustum standing on y (radii at the bottom and the top), n sides
    cyl(mat, x, y, z, rBottom, rTop, h, n = 24, ry = 0, open = false, paint = null) {
      return P.add(mat, new THREE.CylinderGeometry(rTop, rBottom, h, n, 1, open), P.at(x, y + h / 2, z, ry), paint,
        open ? {} : { sides: { sliceHeight: 0.5, maxSlices: 16 } });
    },
    // a lathe of [r, y] points about the vertical through (x, z), from y
    lathe(mat, pts, x, y, z, n = 32, paint = null) {
      return P.add(mat, new THREE.LatheGeometry(pts.map(([r, yy]) => new THREE.Vector2(Math.max(0, r), yy)), n), P.at(x, y, z), paint,
        { sides: { sliceHeight: 0.5, maxSlices: 32 } });
    },
    // a vertical prism over a local outline [[x, z], ...] (holes: more outlines) from y0 to y1
    prism(mat, outline, y0, y1, holes = [], paint = null) {
      const area = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1]; return Math.abs(a / 2); };
      if (outline.length < 3 || area(outline) < 0.01) return P;
      const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z)));
      for (const h of holes) if (h.length >= 3 && area(h) > 0.25) shape.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z))));
      let g;
      try {
        g = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false, curveSegments: 1 });
      } catch (e) {
        // a hole the triangulator can't place (OSM rings touching): drawn without its holes
        shape.holes.length = 0;
        g = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false, curveSegments: 1 });
      }
      g.rotateX(-Math.PI / 2);
      g.translate(0, y0, 0);
      return P.add(mat, g, null, paint, { bodies: [{ outer: worldRing(outline), holes: shape.holes.length ? holes.map(worldRing) : [],
        minY: world(0, y0, 0).y, maxY: world(0, y1, 0).y }] });
    },
    // a member from p0 to p1 ([x, y, z]), a thick (up-ish) by b wide
    beam(mat, p0, p1, a, b = a, contact = true) {
      X.set(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
      const len = X.length();
      if (len < 1e-4) return P;
      X.multiplyScalar(1 / len);
      Z.crossVectors(X, Math.abs(X.y) > 0.95 ? _p.set(1, 0, 0) : UP).normalize();
      Y.crossVectors(Z, X);
      _m.makeBasis(X.multiplyScalar(len), Y.multiplyScalar(a), Z.multiplyScalar(b));
      _m.setPosition((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2);
      return P.add(mat, UNIT_BOX, _m, null, contact && { sides: { sliceHeight: 0.5, maxSlices: 24 } });
    },
    // one mesh per material under `parent`; returns { tris, draws }
    build(parent, name, { shadow = true, drawDistance = Infinity } = {}) {
      let tris = 0, draws = 0;
      for (const [mat, geos] of byMat) {
        const geo = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
        geo.computeBoundingSphere(); geo.computeBoundingBox();
        // Phone memory: construction-static (js/geometry-residency.js releases the CPU copy after upload).
        // Construction-time readers (shadow proxies, kit pages, visitor views) all run before that release.
        geo.userData.sfStaticGeometry = true;
        const mesh = new THREE.Mesh(geo, mat);
        mesh.name = name;
        if (Number.isFinite(drawDistance)) mesh.userData.landmarkDrawDistance = drawDistance;
        mesh.castShadow = shadow && !mat.userData.noShadow;
        mesh.receiveShadow = true;
        if (batchSite) window.NYC.SFWaterfrontKit?.registerPart(mesh);
        parent.add(mesh);
        tris += geo.attributes.position.count / 3;
        draws++;
      }
      byMat.clear();
      return { tris, draws };
    }
  };
  return P;
}
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);

// The minimum-area rectangle of a flat outline [x0, z0, x1, z1, ...]: centre, length along `ang` (rad from +x towards
// +z), width (tools/geo-extra.mjs orientedBox)
function orientedBox(flat) {
  const ring = [];
  for (let i = 0; i + 1 < flat.length; i += 2) ring.push([flat[i], flat[i + 1]]);
  let best = null;
  for (let i = 0; i < ring.length; i++) {
    const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length];
    const L = Math.hypot(x1 - x0, z1 - z0);
    if (L < 1) continue;
    const ux = (x1 - x0) / L, uz = (z1 - z0) / L;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [x, z] of ring) {
      const a = x * ux + z * uz, b = -x * uz + z * ux;
      a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
    }
    const area = (a1 - a0) * (b1 - b0);
    if (!best || area < best.area) best = { area, ux, uz, a0, a1, b0, b1 };
  }
  const { ux, uz, a0, a1, b0, b1 } = best;
  const ca = (a0 + a1) / 2, cb = (b0 + b1) / 2;
  let len = a1 - a0, wid = b1 - b0, ang = Math.atan2(uz, ux);
  if (wid > len) { [len, wid] = [wid, len]; ang += Math.PI / 2; }
  return { cx: ca * ux - cb * uz, cz: ca * uz + cb * ux, len, wid, ang };
}
function pointInFlatRing(flat, x, z) {
  let inside = false;
  for (let i = 0, j = flat.length - 2; i < flat.length; j = i, i += 2) {
    const xi = flat[i], zi = flat[i + 1], xj = flat[j], zj = flat[j + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function buildLandmarks(scene) {
  const group = new THREE.Group();
  group.name = 'SFLandmarks';
  const colliders = [];
  const covers = [];
  const landmarkTreeSites = (window.NYC.landmarkTreeSites = []);
  const stats = [];
  const T = window.NYC.Terrain;
  const water = T ? T.waterLevel : 0;

  // ---------------------------------------------------------------------------------------------------------------
  // Materials (shared across landmarks: one pipeline each)
  // ---------------------------------------------------------------------------------------------------------------
  const std = (color, roughness = 0.7, metalness = 0.05, extra = {}) => new THREE.MeshStandardNodeMaterial({ color, roughness, metalness, ...extra });
  const hex = (c) => new THREE.Color(c);
  const rgb = (c) => { const k = hex(c); return [k.r, k.g, k.b]; };
  // paint-mode masonry (windows, panel joints and night lights by world position): userData.paint is the default
  // [wall rgb + surface (3 stone/concrete panels, 1 stucco), trim rgb + lit-window share]
  // (a seed of its own keeps it apart from the buildings' cached paint material)
  let paintSeed = 501;
  const paintMat = (wall, trim, surface = 3, lit = 0.35, opts = {}) => {
    const m = createPreWarBuildingMaterial({ paint: true, seed: paintSeed++, ...opts });
    m.userData.paint = [[...rgb(wall), surface], [...rgb(trim), lit]];
    return m;
  };
  const mats = {
    orange: std(0xbf4e3b, 0.62, 0.25), // OSM building:colour of the Golden Gate and Sutro Tower red
    white: std(0xe9e9df, 0.55, 0.25), // OSM building:colour of Sutro Tower's white
    steelGrey: std(0x8e959c, 0.55, 0.55),
    concrete: std(0xb9b5ab, 0.85, 0.0),
    stoneLight: std(0xe2ddd1, 0.72, 0.02),
    stoneWarm: std(0xd9cdb4, 0.75, 0.02),
    copperGreen: std(0x5d8f7c, 0.55, 0.3),
    gold: std(0xc9a24a, 0.35, 0.85),
    glassDark: std(0x2a3a48, 0.12, 0.85),
    roofDark: std(0x3b3f44, 0.8, 0.1),
    grass: window.NYC.createParkLawnMaterial(),
    dirt: std(0x8a7a5c, 0.95, 0.0),
    redTile: std(0x9a4a35, 0.8, 0.0),
    lamp: new THREE.MeshBasicNodeMaterial({ color: 0xfff1cc })
  };
  mats.lamp.userData.noShadow = true;

  // ---------------------------------------------------------------------------------------------------------------
  // Placement: fitToSite puts a model built round a local origin onto its real outline (NYC's role, terrain-aware):
  // centre on the outline's oriented box (+ offset in the model's frame), y = the site's base (lowest ground under the
  // outline) unless `y` is given, turned so the model's +x runs along the outline's long axis (or `yaw`). Colliders
  // given in the model's frame (collide()) follow it as oriented boxes with minY / maxY.
  // ---------------------------------------------------------------------------------------------------------------
  const site = (name) => LANDMARK_SITES[name];
  let place = null; // the current model's frame
  function frameOf(s, { yaw, offset = [0, 0], y, centre = 'box' } = {}) {
    const ob = orientedBox(s.ring);
    if (centre === 'home' && s.field) {
      // a ballpark from its OSM field: the backstop is where the outline's vertices crowd (its curve), centre field
      // the vertex farthest from it; home plate 15 m (the 48 ft backstop) in front of the backstop, +x to centre field
      const v = [];
      for (let i = 0; i + 1 < s.field.length; i += 2) v.push([s.field[i], s.field[i + 1]]);
      const dense = v.filter((p, i) => Math.hypot(p[0] - v[(i + 1) % v.length][0], p[1] - v[(i + 1) % v.length][1]) < 3);
      let bx = 0, bz = 0;
      for (const [x, z] of dense) { bx += x; bz += z; }
      bx /= dense.length; bz /= dense.length;
      const cf = v.reduce((a, p) => (Math.hypot(p[0] - bx, p[1] - bz) > Math.hypot(a[0] - bx, a[1] - bz) ? p : a), v[0]);
      const ang = Math.atan2(cf[1] - bz, cf[0] - bx);
      const hx = bx + Math.cos(ang) * 15, hz = bz + Math.sin(ang) * 15;
      return { cx: hx, cz: hz, y: y ?? s.base, ang, cs: Math.cos(ang), sn: Math.sin(ang), len: ob.len, wid: ob.wid };
    }
    const ang = yaw ?? ob.ang;
    const cs = Math.cos(ang), sn = Math.sin(ang);
    const cx = (centre === 'box' ? ob.cx : s.x) + offset[0] * cs - offset[1] * sn;
    const cz = (centre === 'box' ? ob.cz : s.z) + offset[0] * sn + offset[1] * cs;
    return { cx, cz, y: y ?? s.base, ang, cs, sn, len: ob.len, wid: ob.wid };
  }
  // model (x, z) -> world, for the frame `f` (+x along ang, +z to its right: (-sn, cs))
  const toWorld = (f, x, z) => [f.cx + x * f.cs - z * f.sn, f.cz + x * f.sn + z * f.cs];
  // (w along the model's direction ry, d across it)
  function collide(x, z, w, d, y0, y1, ry = 0) {
    const f = place;
    const [cx, cz] = toWorld(f, x, z);
    const a = f.ang + ry;
    const cs = Math.cos(a), sn = Math.sin(a);
    // buildings.js / controllers.js OBB convention: local = R_y(-theta)(p - c), theta = -a (three.js rotation.y)
    const ex = (Math.abs(cs) * w + Math.abs(sn) * d) * 0.5, ez = (Math.abs(sn) * w + Math.abs(cs) * d) * 0.5;
    colliders.push({ minX: cx - ex, maxX: cx + ex, minZ: cz - ez, maxZ: cz + ez, minY: f.y + y0, maxY: f.y + y1,
      rideIgnore: true, // navigation legacy only; precise EUC contacts come from the drawn parts
      obb: { cx, cz, hx: w * 0.5, hz: d * 0.5, cs: Math.cos(-a), sn: Math.sin(-a) } });
  }
  function fitToSite(obj, s, f, name) {
    obj.position.set(f.cx, f.y, f.cz);
    obj.rotation.y = -f.ang;
    obj.name = name;
    group.add(obj);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // The models. Each: [OSM name, build(P, s, f) -> { cover }, frame options]. P builds in the model's frame;
  // collide() adds colliders in it. `cover`: the generated masses under the outline are left out (default true)
  // ---------------------------------------------------------------------------------------------------------------
  const MODELS = [];
  const model = (name, build, frame = {}) => MODELS.push({ name, build, frame });

  // world (x, z) -> the model's frame (the inverse of toWorld)
  const toLocal = (f, x, z) => [(x - f.cx) * f.cs + (z - f.cz) * f.sn, -(x - f.cx) * f.sn + (z - f.cz) * f.cs];
  const localRing = (f, flat) => { const o = []; for (let i = 0; i + 1 < flat.length; i += 2) o.push(toLocal(f, flat[i], flat[i + 1])); return o; };
  // the model-frame axis nearest a world direction (wx, wz): [axis 'x' | 'z', sign]
  const nearestAxis = (f, wx, wz) => { const lx = wx * f.cs + wz * f.sn, lz = -wx * f.sn + wz * f.cs; return Math.abs(lx) >= Math.abs(lz) ? ['x', Math.sign(lx)] : ['z', Math.sign(lz)]; };
  const colourMats = new Map();
  const matOfColour = (c, fallback) => {
    if (!c) return fallback;
    if (!colourMats.has(c)) colourMats.set(c, std(c, 0.7, /#61c1c3|#f2e923/i.test(c) ? 0.6 : 0.05));
    return colourMats.get(c);
  };
  // OSM building parts as drawn (rings in world xz, heights above the site's base) with their roof shapes: dome (a half
  // ellipsoid over the part's box), pyramidal (to an apex over its centre), gabled (ridge along its long side), else
  // flat; `matOf(part, isRoof)` picks the material. Returns the highest top
  function renderParts(P, s, f, matOf, parts = s.parts) {
    let top = 0;
    for (const part of parts) {
      const rings = part.rings.map((r) => localRing(f, r));
      const roofH = part.roof === 'dome' || part.roof === 'pyramidal' || part.roof === 'gabled' ? Math.min(part.h - part.min, part.roofH ?? part.h - part.min) : 0;
      const wallTop = part.h - roofH;
      if (wallTop - part.min > 0.05) P.prism(matOf(part, false), rings[0], part.min, wallTop, rings.slice(1));
      if (roofH > 0) {
        const xs = rings[0].map((p) => p[0]), zs = rings[0].map((p) => p[1]);
        const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
        const rx = (Math.max(...xs) - Math.min(...xs)) / 2, rz = (Math.max(...zs) - Math.min(...zs)) / 2;
        if (part.roof === 'dome') {
          P.add(matOf(part, true), new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), P.at(cx, wallTop, cz, 0, rx, roofH, rz), null, { sides: { maxSlices: 24 } });
        } else if (part.roof === 'pyramidal') {
          const pos = [];
          for (let i = 0; i < rings[0].length; i++) {
            const [ax, az] = rings[0][i], [bx, bz] = rings[0][(i + 1) % rings[0].length];
            // wound so the face looks outwards and up: (B - A) x (C - A) has y > 0
            const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
            if (ny >= 0) pos.push(ax, wallTop, az, bx, wallTop, bz, cx, part.h, cz);
            else pos.push(ax, wallTop, az, cx, part.h, cz, bx, wallTop, bz);
          }
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
          g.computeVertexNormals();
          P.add(matOf(part, true), g, null, null, { sides: { maxSlices: 24 } });
        } else {
          const ob = orientedBox(rings[0].flat());
          const shape = new THREE.Shape([new THREE.Vector2(-ob.wid / 2, 0), new THREE.Vector2(ob.wid / 2, 0), new THREE.Vector2(0, roofH)]);
          const g = new THREE.ExtrudeGeometry(shape, { depth: ob.len, bevelEnabled: false });
          g.translate(0, 0, -ob.len / 2);
          g.rotateY(Math.PI / 2 - ob.ang);
          g.translate(ob.cx, wallTop, ob.cz);
          P.add(matOf(part, true), g, null, null, { sides: { maxSlices: 24 } });
        }
      }
      top = Math.max(top, part.h);
    }
    return top;
  }
  const extrudeParts = (P, s, f, matOf) => renderParts(P, s, f, matOf);

  // Sutro's tripod narrows at the waist, then spreads to the antenna deck.
  // The leg axes also locate the ends of every crossarm on both detail levels.
  model('Sutro Tower', (P, s, f) => {
    const deck=232, waist=156, light=window.NYC.worldTier==='light';
    const beacon=std(0xc52418,.55,0);
    beacon.emissiveNode=window.NYC.TSL.color(0xff2015).mul(window.NYC.cityUniforms.uInteriorGlow).mul(4);
    function station(leg,y) {
      const width=y<waist ? 45.7+(18.3-45.7)*y/waist : 18.3+(30.5-18.3)*(y-waist)/(deck-waist);
      const angle=(leg*2/3+.5)*Math.PI;
      return [Math.cos(angle)*width/Math.sqrt(3),y,Math.sin(angle)*width/Math.sqrt(3)];
    }
    function chord(center,k,r) {
      const angle=(k*2/3+.5)*Math.PI;
      return [center[0]+r*Math.cos(angle),center[1],center[2]+r*Math.sin(angle)];
    }
    // Photos 036-038: the legs are open lattice; above the waist two levels of crossarms project well past the
    // legs (the deck at 232 m widest), with an X of bracing between each pair of legs under the deck and a V from the
    // lower crossarm (104 m) up to the middle of the one at 182 m. The far level (beyond 460 m) draws the same members
    // as single beams whose widths match the near lattice's projected coverage (no pop at the switch).
    // At the switch distance the near lattice blends with the sky: the far beams use a lighter red.
    const farOrange=std(0xd08a7e,.62,.25);
    function buildSteel(parts,near) {
      const orange=near?mats.orange:farOrange;
      for(let leg=0;leg<3;leg++) {
        for(let y=0;y<deck;y+=26) {
          const hi=Math.min(deck,y+26), paint=y>=52 && (y/26)%2===0?orange:mats.white;
          const base=station(leg,y), top=station(leg,hi);
          if(!near) { parts.beam(paint,base,top,1.5,1.5,false); continue; }
          for(let k=0;k<3;k++) {
            parts.beam(paint,chord(base,k,2.3),chord(top,k,2.3),.49,.49,false);
            const panels=light?2:4;
            for(let j=0;j<panels;j++) {
              const lo=station(leg,y+(hi-y)*j/panels),up=station(leg,y+(hi-y)*(j+1)/panels);
              parts.beam(paint,chord(lo,k,2.3),chord(up,(k+1)%3,2.3),.26,.26,false);
              parts.beam(paint,chord(lo,k,2.3),chord(lo,(k+1)%3,2.3),.23,.23,false);
            }
          }
        }
        const along=(a,b,u)=>a.map((v,k)=>v+(b[k]-v)*u);
        for(const [y,reach] of [[104,0],[182,5.5],[deck,9]]) {
          const A=station(leg,y),B=station((leg+1)%3,y),paint=y===104?mats.white:orange;
          const span=Math.hypot(B[0]-A[0],B[2]-A[2]), u0=-reach/span, u1=1+reach/span;
          const a=along(A,B,u0),b=along(A,B,u1);
          if(!near) { parts.beam(paint,[a[0],y-2,a[2]],[b[0],y-2,b[2]],1.5,.7,false); continue; }
          const depth=y===104?4:5, low=[a[0],y-depth,a[2]], end=[b[0],y-depth,b[2]];
          parts.beam(paint,a,b,.55,.6,false);
          parts.beam(paint,low,end,.55,.6,false);
          const panels=Math.round((span+2*reach)/3.2);
          for(let j=0;j<panels;j++) {
            const p=(j%2?a:low),q=(j%2?b:end),r=(j%2?low:a),t=(j%2?end:b);
            parts.beam(paint,p.map((v,k)=>v+(q[k]-v)*j/panels),r.map((v,k)=>v+(t[k]-v)*(j+1)/panels),.35,.35,false);
          }
          // cantilever ends: a post closing each projecting truss
          if(reach)for(const e of [[a,low],[b,end]])parts.beam(paint,e[0],e[1],.4,.4,false);
        }
        // X under the deck and V from 104 m to the middle of the 182 m crossarm, between this leg and the next
        const n1=(leg+1)%3, w=near?.62:1.05;
        for(const [p,q] of [[station(leg,182),station(n1,deck-5)],[station(n1,182),station(leg,deck-5)]])
          parts.beam(orange,p,q,w,w,false);
        const mid=along(station(leg,182-5),station(n1,182-5),.5);
        for(const p of [station(leg,104),station(n1,104)]) parts.beam(mats.white,p,mid,near?.55:.95,near?.55:.95,false);
        const [x,,z]=station(leg,deck);
        for(let band=0;band<4;band++) {
          const y=deck+16.5*band, width=1.65-.22*band;
          parts.beam(band%2?mats.white:orange,[x,y,z],[x,y+16.5,z],width,width,false);
        }
        parts.add(beacon,UNIT_BOX,parts.at(x,298,z,0,1.4,1,1.4),null,false);
      }
    }
    buildSteel(P,true);
    function ground(x,z){return T.groundAt(f.cx+x,f.cz+z)-f.y;}
    for(let leg=0;leg<3;leg++){
      const [x,,z]=station(leg,0), foot=Math.min(-.35,ground(x,z)-.8);
      P.box(mats.concrete,x,foot,z,6.4,1.15-foot,6.4);
    }
    const floor=ground(8,6);
    P.box(mats.concrete,8,floor-3,6,15,10,11);
    P.box(mats.steelGrey,8,floor+7,6,15.5,.34,11.5);
    const meshFence=std(0x62696c,.8,.25,{alphaTest:.4});
    const grid=window.NYC.TSL.positionWorld;
    const across=grid.x.add(grid.z).mul(4);
    const wire=window.NYC.TSL.min(across.add(grid.y.mul(4)).fract(),
                                  across.sub(grid.y.mul(4)).fract());
    meshFence.opacityNode=window.NYC.TSL.smoothstep(.09,.18,wire).oneMinus();
    for(let side=0;side<4;side++) {
      const corner=[[-31,-31],[31,-31],[31,31],[-31,31]],a=corner[side],b=corner[(side+1)%4];
      for(let i=0;i<16;i++) {
        const x=a[0]+(b[0]-a[0])*(i+.5)/16,z=a[1]+(b[1]-a[1])*(i+.5)/16;
        const y=ground(x,z), half=1.94, ends=side%2?[ground(x,z-half),ground(x,z+half)]:[ground(x-half,z),ground(x+half,z)];
        // every panel's lower edge reaches the lowest ground under it (it steps with the grade along the slope)
        const bottom=Math.min(y,...ends)-.08;
        P.box(meshFence,x,bottom,z,side%2?.11:3.875,y+2.05-bottom,side%2?3.875:.11);
        P.add(mats.steelGrey,UNIT_BOX,P.at(x,y+.7,z,0,.11,2.7,.11),null,false);
        P.add(mats.steelGrey,UNIT_BOX,P.at(x,y+2,z,0,side%2?.08:3.875,.08,side%2?3.875:.08),null,false);
      }
    }
    collide(0,0,62,62,-4,11);
    return {cover:false,skyline:parts=>buildSteel(parts,false)};
  }, { yaw: 0, centre: 'site' });

  // Square frustum (4-sided, turned so its sides run along x and z) of widths w0 -> w1 from y0 to y1
  const frustum = (P, mat, x, z, y0, y1, w0, w1, paint) => P.add(mat, new THREE.CylinderGeometry(w1 / Math.SQRT2, w0 / Math.SQRT2, y1 - y0, 4, 1), P.at(x, (y0 + y1) / 2, z, Math.PI / 4), paint, { sides: { maxSlices: 32 } });
  // A loft of rounded squares: [y, width, corner radius] levels, n points per corner arc; closed top
  function roundedLoft(P, mat, levels, n = 6) {
    const ring = (w, r) => {
      const pts = [];
      const h = w / 2 - r;
      for (const [cx, cz, a0] of [[h, h, 0], [-h, h, Math.PI / 2], [-h, -h, Math.PI], [h, -h, Math.PI * 1.5]]) {
        for (let i = 0; i <= n; i++) { const a = a0 + (Math.PI / 2) * (i / n); pts.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); }
      }
      return pts;
    };
    const pos = [];
    for (let k = 0; k + 1 < levels.length; k++) {
      const [y0, w0, r0] = levels[k], [y1, w1, r1] = levels[k + 1];
      const a = ring(w0, r0), b = ring(w1, r1);
      for (let i = 0; i < a.length; i++) {
        const j = (i + 1) % a.length;
        pos.push(a[i][0], y0, a[i][1], b[j][0], y1, b[j][1], a[j][0], y0, a[j][1]);
        pos.push(a[i][0], y0, a[i][1], b[i][0], y1, b[i][1], b[j][0], y1, b[j][1]);
      }
    }
    const [yt, wt, rt] = levels[levels.length - 1];
    const t = ring(wt, rt);
    for (let i = 0; i < t.length; i++) { const j = (i + 1) % t.length; pos.push(0, yt, 0, t[j][0], yt, t[j][1], t[i][0], yt, t[i][1]); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    P.add(mat, g, null, null, { sides: { maxSlices: 32 } });
    return ring;
  }

  // ===== Transamerica Pyramid (provenance/landmarks/transamerica-pyramid.md): a square pyramid 53 m at the base (OSM 54 m) to
  // the 48th floor at 212 m, 15 m across there (OSM's top part), the aluminium spire to 260 m; the wings (east: lifts,
  // west: stairs) as vertical faces 14 m out from the axis, 10.7 m wide (OSM's 27.9 x 10.7 m part), from where the
  // pyramid's face falls behind them to their gable at 215 m (OSM); a 4-storey base (Wikipedia) behind a colonnade
  // (ESTIMATE: 8 columns a side, the truss band over it). White quartz precast panels with recessed windows =====
  const quartz = paintMat(0xece8df, 0xc4beb2, 3, 0.4, { floorHeight: 4.4, windowWidth: 2.2, windowRatioX: 0.42, windowRatioY: 0.5 });
  const aluminium = std(0xd9dde0, 0.35, 0.8);
  model('Transamerica Pyramid', (P, s, f) => {
    const W0 = 53, W1 = 15, TOP = 212, TIP = s.topH || 260, BASE = 16, WING_OUT = 13.95, WING_W = 10.7, WING_TOP = 215;
    const half = (y) => (W0 - (W0 - W1) * (y / TOP)) / 2;
    P.box(mats.glassDark, 0, 0, 0, W0 - 6, BASE, W0 - 6);
    frustum(P, quartz, 0, 0, BASE, TOP, half(BASE) * 2, W1);
    frustum(P, aluminium, 0, 0, TOP, TIP, W1, 0.6);
    // the colonnade and the truss band over it
    for (const sd of [-1, 1]) {
      for (let i = 0; i < 8; i++) {
        const u = -W0 / 2 + 3 + ((W0 - 6) * i) / 7;
        P.beam(quartz, [u, 0, sd * (W0 / 2 - 1)], [u * 0.97, BASE, sd * (half(BASE) - 0.5)], 1.6, 1.6);
        P.beam(quartz, [sd * (W0 / 2 - 1), 0, u], [sd * (half(BASE) - 0.5), BASE, u * 0.97], 1.6, 1.6);
      }
      P.box(quartz, 0, BASE - 2.5, sd * (half(BASE) - 0.6), W0, 2.5, 1.4);
      P.box(quartz, sd * (half(BASE) - 0.6), BASE - 2.5, 0, 1.4, 2.5, W0);
    }
    // wings on the faces nearest world east and west
    const yW = TOP * (W0 / 2 - WING_OUT) / ((W0 - W1) / 2);
    for (const wx of [1, -1]) {
      const [axis, sg] = nearestAxis(f, wx, 0);
      const mid = sg * (WING_OUT + W1 / 2) / 2, depth = WING_OUT - W1 / 2;
      if (axis === 'x') { P.box(quartz, mid, yW, 0, depth, WING_TOP - yW, WING_W); P.add(quartz, new THREE.CylinderGeometry(0.01, WING_W / 2, 6, 3, 1), P.at(sg * (WING_OUT - depth / 2), WING_TOP, 0, 0, depth / WING_W * 1.6, 1, 1), null, { sides: { maxSlices: 12 } }); }
      else { P.box(quartz, 0, yW, mid, WING_W, WING_TOP - yW, depth); }
    }
    for (const [y0, y1, w] of [[0, 60, W0], [60, 120, half(60) * 2], [120, 180, half(120) * 2], [180, TIP, half(180) * 2]]) collide(0, 0, w, w, y0, y1);
  });

  // ===== Salesforce Tower (provenance/landmarks/salesforce-tower.md): square in plan with rounded corners (54 m, OSM's
  // outline), tapering softly in its top third to the roof at 296 m, the crown to 326 m: glass and white aluminium fins.
  // ESTIMATES: the corner radius (9 m), the widths at the roof (41 m) and the crown top (33 m), the taper's start (196 m),
  // 30 fins round the crown =====
  const sfGlass = createCurtainWallMaterial({ glassTint: 0x4f6a7e, frameTint: 0xe6ebee, windowWidth: 1.5, floorHeight: 4.2, mullionThickness: 0.12, spandrelRatio: 0.28, litProbability: 0.5, reflectivity: 0.9, seed: 61.3 });
  const finWhite = std(0xeef1f2, 0.45, 0.4);
  model('Salesforce Tower', (P, s, f) => {
    const W0 = 54, ROOF = 296, TIP = s.topH || 326;
    const levels = [[0, W0, 9], [196, W0, 9]];
    for (let k = 1; k <= 6; k++) { const u = k / 6; levels.push([196 + (ROOF - 196) * u, W0 - (W0 - 41) * (1 - Math.cos((u * Math.PI) / 2)), 9 - 2 * u]); }
    roundedLoft(P, sfGlass, levels);
    // the crown: a dark core and the fins round it, rising to the top
    roundedLoft(P, mats.glassDark, [[ROOF, 36, 6], [TIP - 6, 28, 5]]);
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
      const r0 = 41 / 2 / Math.max(Math.abs(c), Math.abs(sn)) * 0.97, r1 = 33 / 2 / Math.max(Math.abs(c), Math.abs(sn)) * 0.97;
      P.beam(finWhite, [c * r0, ROOF - 1, sn * r0], [c * r1, TIP, sn * r1], 0.6, 1.4);
    }
    P.box(finWhite, 0, ROOF - 1.5, 0, 42, 1.5, 42);
    collide(0, 0, W0, W0, 0, 196);
    collide(0, 0, 44, 44, 196, TIP);
  });

  model('San Francisco Ferry Building', (P,s,f)=>window.NYC.buildFerryBuilding(P,s,f,{localRing,orientedBox,collide,std,mats}), {yaw:0,centre:'site'});

  // ===== Coit Tower (provenance/landmarks/coit-tower.md): OSM's parts (the base terrace and rotunda, the 11 m shaft to 50 m,
  // the 9 m top to 64 m), unpainted concrete (#E0E0E0), red tile roofs on the rotunda (OSM roof:colour); the fluting as
  // ribs round the shaft and the arcade of the observation level under the top (ESTIMATE: 16 flutes, 8 arches at 50-58 m) =====
  model('Coit Tower', (P, s, f) => {
    const conc = std(0xaba699, .86, 0), tile = std(0x8e5448, .8, 0);
    landmarkWash(conc,0xffefcd,1.15,s.base+8,74,true);
    renderParts(P, s, f, () => conc, s.parts.filter(part => part.h < 50));
    for (const part of s.parts.filter(part => part.roofColour && part.h <= 12)) {
      P.prism(tile, localRing(f, part.rings[0]), part.h, part.h + .3);
    }
    const outline = localRing(f, s.parts.find(part => part.h === 50).rings[0]);
    const xs = outline.map(p => p[0]), zs = outline.map(p => p[1]);
    const cx = (Math.max(...xs) + Math.min(...xs))/2, cz = (Math.max(...zs) + Math.min(...zs))/2;
    const radius = (Math.max(...xs) - Math.min(...xs))/2;
    const radial = (a, r, y) => [cx + r*Math.cos(a), y, cz + r*Math.sin(a)];
    // The grooves are cut into the shaft itself; its silhouette tapers into the
    // octagonal observation arcade rather than hiding the arches behind a second cylinder.
    const skin = [], quad = (a,b,c,d) => skin.push(...a,...b,...c,...a,...c,...d);
    for (let i=0; i<96; i++) {
      function wall(k,y,inset) {
        const a = k*Math.PI/48, flute = (.5-.5*Math.cos(16*a))*.49;
        return radial(a, radius-inset-flute, y);
      }
      quad(wall(i,9,0),wall(i,50,.47),wall(i+1,50,.47),wall(i+1,9,0));
    }
    const R=radius-.53;
    for (let i=0;i<8;i++) {
      const a=i*Math.PI/4;
      P.cyl(conc,...radial(a,R-.36,50),.57,.54,10.2,12);
      // Thick soffit and spandrel over the actual opening (no dark window decal).
      for (let j=0;j<12;j++) {
        const vertex=(k,r,upper)=>radial(a+k*Math.PI/48,r,upper?62.15:57.5+2.7*Math.sqrt(Math.max(0,1-(k/6-1)**2)));
        quad(vertex(j,R,false),vertex(j,R,true),vertex(j+1,R,true),vertex(j+1,R,false));
        quad(vertex(j,R-.65,false),vertex(j,R,false),vertex(j+1,R,false),vertex(j+1,R-.65,false));
        quad(vertex(j,R-.65,false),vertex(j+1,R-.65,false),vertex(j+1,R-.65,true),vertex(j,R-.65,true));
      }
    }
    const shell=new THREE.BufferGeometry();shell.setAttribute('position',new THREE.Float32BufferAttribute(skin,3));shell.computeVertexNormals();
    P.add(conc,shell,null,null,false);
    P.cyl(conc,cx,0,cz,radius-.46,radius-.46,10,32);
    P.cyl(conc,cx,49.7,cz,R+.21,R+.09,1.03,48);
    P.cyl(conc,cx,62.15,cz,R+.14,R-.12,1.85,48);
    collide(cx,cz,radius*2,radius*2,0,64);
    collide(0, 0, 22, 22, 0, 12);
  }, { yaw: 0, centre: 'site' });

  // ===== City Hall (provenance/landmarks/city-hall.md): OSM's 19 parts as drawn (the two-block base to 30 m, the central
  // block, the drum stages, the dome 60-75 m, the lantern and its gilded finial to 93 m; OSM colours); granite walls with
  // windows; a colonnade round the drum (ESTIMATE: 32 columns on the 46-56 m stage) =====
  const granite = facadeFinish(std(0xa29d93, .88, .02), 'Polk');
  model('San Francisco City Hall', (P, s, f) => {
    // Polk Street's civic model owns the single drum, dome and lantern, atop
    // these mapped wings. Keep a complete base model in headless fixture builds.
    const civicDome = !!window.NYC.buildCivicCenter;
    // Two mapped outlines describe the same 30 m wings almost vertex for
    // vertex. Use the full (portico-inclusive) outline only.
    const wings = s.parts.find(p => p.min === 0 && p.h === 30);
    const parts = civicDome ? s.parts.filter(p => p.min < 40 && !(p.min === 0 && p.h === 30 && p !== wings)) : s.parts;
    renderParts(P, s, f, (p, roof) => roof ? mats.steelGrey : granite, parts);
    collide(0, 0, 39, 39, 30, 93);
    const ob = orientedBox(localRing(f, s.ring).flat());
    collide(ob.cx, ob.cz, ob.len, ob.wid, 0, 30, ob.ang);
  }, { yaw: 0, centre: 'site' });

  model('Palace of Fine Arts', (P,s,f)=>window.NYC.buildPalace(P,s,f,{std,localRing}), {yaw:0,centre:'site'});

  // ===== Oracle Park (provenance/landmarks/oracle-park.md): the field as OSM maps it (home plate on its west side, centre
  // field 119 m east-south-east, right field along McCovey Cove to the south, left field to the bay); the stands as a ring sector
  // round home plate behind a brick wall, the 24 ft (7.3 m) brick wall in right field (Wikipedia), centre field 119 m
  // (Wikipedia), the two 122 ft (37 m) clock towers (SABR), the Coca-Cola bottle (24 m, Wikipedia) and the glove (8 x
  // 9.75 m, SABR) behind left field. The grandstand fills the foul side between OSM's field and the stadium's outline.
  // ESTIMATES: its height (32 m), the clock towers' plan (9 m) and places, the light towers =====
  const brick = paintMat(0x9c4a32, 0xd8cfc0, 0, 0.3, { floorHeight: 5.0, windowWidth: 3.2 });
  const seats = std(0x2b3a4a, 0.7, 0.1), grass = window.NYC.createParkLawnMaterial('striped'), clay = std(0xa86a42, 0.95, 0.0);
  model('Oracle Park', (P, s, f) => {
    // the frame: origin on home plate, +x towards centre field, +z to its right (right field, the cove)
    const out = localRing(f, s.ring), field = localRing(f, s.field);
    // the distance along the ray at angle a from home plate to the farthest crossing of a ring
    const ray = (ring, a) => {
      const dx = Math.cos(a), dz = Math.sin(a);
      let best = 0;
      for (let i = 0; i < ring.length; i++) {
        const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
        const ex = bx - ax, ez = bz - az, den = dx * ez - dz * ex;
        if (Math.abs(den) < 1e-9) continue;
        const t = (ax * ez - az * ex) / den, u = (ax * dz - az * dx) / den;
        if (t > 0 && u >= 0 && u <= 1) best = Math.max(best, t);
      }
      return best;
    };
    const N = 72, H = 32;
    const pos = [];
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * Math.PI * 2 - Math.PI, a1 = ((i + 1) / N) * Math.PI * 2 - Math.PI, am = (a0 + a1) / 2;
      const rf0 = Math.max(18, ray(field, a0)), rf1 = Math.max(18, ray(field, a1)), ro0 = ray(out, a0), ro1 = ray(out, a1);
      const foul = Math.abs(am) > Math.PI / 4 + 0.08;
      const inner0 = foul ? rf0 + 4 : rf0, inner1 = foul ? rf1 + 4 : rf1;
      const pt = (a, r, y) => [Math.cos(a) * r, y, Math.sin(a) * r];
      if (foul && ro0 > inner0 + 8 && ro1 > inner1 + 8) {
        // the grandstand: rising from the field's edge to the outline, a brick wall at its back
        const q = [pt(a0, inner0, 2), pt(a1, inner1, 2), pt(a1, ro1 - 2, H), pt(a0, ro0 - 2, H)];
        pos.push(...q[0], ...q[2], ...q[1], ...q[0], ...q[3], ...q[2]);
        const rm = (ro0 + ro1) / 2 - 1.2, L = Math.hypot(...[0, 2].map((k) => pt(a1, ro1, 0)[k] - pt(a0, ro0, 0)[k])) + 0.3;
        P.box(brick, Math.cos(am) * rm, 0, Math.sin(am) * rm, 1.4, H + 4, L, Math.PI / 2 - Math.atan2(pt(a1, ro1, 0)[2] - pt(a0, ro0, 0)[2], pt(a1, ro1, 0)[0] - pt(a0, ro0, 0)[0]));
        P.box(mats.concrete, Math.cos(am) * inner0, 0, Math.sin(am) * inner0, 1, 2.5, (Math.PI * 2 / N) * inner0 + 0.3, -am);
        collide(Math.cos(am) * (inner0 + ro0) / 2, Math.sin(am) * (inner0 + ro0) / 2, ro0 - inner0, L, 0, H + 4, am);
      } else if (!foul) {
        // The separate cove arcade is the tall exterior wall. Its inner sill must leave a standing-height sightline.
        const h = am > 0.05 ? .65 : 2.5;
        P.beam(am > 0.05 ? brick : mats.roofDark, pt(a0, rf0, h / 2), pt(a1, rf1, h / 2), h, 0.8);
        // left and centre field bleachers between the fence and the outline (ESTIMATE: 10 m)
        if (am < -0.05 && ro0 > rf0 + 10) {
          const q = [pt(a0, rf0 + 1, 2.5), pt(a1, rf1 + 1, 2.5), pt(a1, Math.min(ro1, rf1 + 30), 10), pt(a0, Math.min(ro0, rf0 + 30), 10)];
          pos.push(...q[0], ...q[2], ...q[1], ...q[0], ...q[3], ...q[2]);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    const nrm = g.attributes.normal;
    for (let k = 0; k < nrm.count; k++) if (nrm.getY(k) < 0) nrm.setXYZ(k, -nrm.getX(k), -nrm.getY(k), -nrm.getZ(k));
    P.add(seats, g, null, null, { doubleSided: true });
    // the field: OSM's pitch in grass, the infield dirt and its grass square (a 90 ft = 27.4 m diamond)
    const level=4.65-f.y, base=27.43*Math.SQRT1_2;
    // The warning track follows the mapped perimeter; the bases are 90 feet apart.
    P.prism(clay,field,level-.16,level-.02);
    const centre=field.reduce(([x,z],[u,v])=>[x+u/field.length,z+v/field.length],[0,0]);
    const inner=field.map(([x,z])=>{const d=Math.hypot(x-centre[0],z-centre[1]);return [x-2.8*(x-centre[0])/d,z-2.8*(z-centre[1])/d];});
    P.prism(grass,inner,level-.02,level);
    const diamond=[[0,0],[base,-base],[2*base,0],[base,base]];
    P.prism(clay,diamond,level,level+.035);
    P.prism(grass,diamond.map(([x,z])=>[base+(x-base)*.78,z*.78]),level+.035,level+.055);
    for(const [x,z] of diamond)P.box(mats.concrete,x,level+.04,z,.7,.055,.7,Math.PI/4);
    for(const side of [-1,1]){
      const a=side*Math.PI/4,d=ray(field,a),x=Math.cos(a)*d,z=Math.sin(a)*d;
      P.box(mats.concrete,x/2,level+.065,z/2,d,.025,.14,-a);
    }
    // clock towers (37 m) where the grandstand's back meets the outline behind home plate (ESTIMATE: 9 m square)
    for (const a of [Math.PI - 0.9, -Math.PI + 0.9]) {
      const r = ray(out, a) + 2, x = Math.cos(a) * r, z = Math.sin(a) * r;
      P.box(brick, x, 0, z, 9, 34, 9, -a);
      P.add(mats.copperGreen, new THREE.ConeGeometry(6.5, 5, 4), P.at(x, 36.5, z, Math.PI / 4 - a), null, { sides: { maxSlices: 12 } });
      collide(x, z, 9, 9, 0, 37, -a);
    }
    // The waterfront model owns the four light towers and upper-deck rim.
  }, { centre: 'home' });

  // ----- Tier 2 -----
  // the highest generated roof (data/buildings-<box>.bin: base + roof) among the footprints whose centroid is inside an
  // outline: what an elevated park or a rooftop sign stands on
  function roofUnder(flat) {
    const B = window.NYC.DATA && window.NYC.DATA.buildings;
    if (!B) return null;
    const { header, table, verts } = B, F = header.fields.length;
    let top = null;
    for (let i = 0; i < header.count; i++) {
      const ringStart = table[i * F + 3], ringCount = table[i * F + 4];
      let sx = 0, sz = 0;
      for (let k = 0; k < ringCount; k++) { sx += verts[2 * (ringStart + k)]; sz += verts[2 * (ringStart + k) + 1]; }
      if (pointInFlatRing(flat, sx / ringCount, sz / ringCount)) top = Math.max(top ?? -Infinity, table[i * F + 1]);
    }
    return top;
  }
  mats.cathedralStone = facadeFinish(std(0x999183, .93, .01), 'Taylor');
  // ===== Grace Cathedral (provenance/landmarks/grace-cathedral.md): OSM's parts (the body to 28 m, the two towers to 53 m,
  // the flèche to 75 m); ferroconcrete; ESTIMATES: the nave's pitched roof (9 m), the flèche's spire from 48 m, the towers'
  // pinnacles =====
  model('Grace Cathedral', (P, s, f) => {
    const body = s.parts.find((p) => p.h === 28), spire = s.parts.find((p) => p.h === 75), towers = s.parts.filter((p) => p.h === 53);
    if (body) {
      renderParts(P, s, f, () => mats.cathedralStone, [body]);
      // the nave's roof along the body's long axis, 26 m wide and 10 m short of its ends (ESTIMATE)
      const ob = orientedBox(localRing(f, body.rings[0]).flat());
      const c = Math.cos(ob.ang), sn = Math.sin(ob.ang), hl = ob.len / 2 - 5, hw = 13;
      const roofRing = [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]].map(([u, v]) => [ob.cx + u * c - v * sn, ob.cz + u * sn + v * c]);
      const toW = roofRing.map(([x, z]) => toWorld(f, x, z)).flat();
      renderParts(P, s, f, () => mats.roofDark, [{ rings: [toW], min: 28, h: 37, roof: 'gabled', roofH: 9 }]);
    }
    renderParts(P, s, f, () => mats.cathedralStone, towers.map(t => ({ ...t, h: 35 })));
    if (spire) {
      const r = localRing(f, spire.rings[0]);
      const x = r.reduce((a, p) => a + p[0], 0) / r.length, z = r.reduce((a, p) => a + p[1], 0) / r.length;
      P.cyl(mats.roofDark, x, 37, z, 3.4, 3.0, 11, 8);
      P.cyl(mats.copperGreen, x, 48, z, 3.0, 0.15, 27, 8);
    }
    const ob = orientedBox(localRing(f, s.ring).flat());
    collide(ob.cx, ob.cz, ob.len, ob.wid, 0, 37, ob.ang);
  }, { yaw: 0, centre: 'site' });

  // ===== Chase Center (provenance/landmarks/chase-center.md): OSM's outline (a ~155 m drum) to its 38.1 m height; white
  // aluminium panels over a glass base (Architect's Newspaper via the notes); ESTIMATES: the glass base (to 9 m), the
  // three set-back tiers =====
  const panelWhite = std(0xeef0ee, 0.45, 0.35);
  model('Chase Center', (P, s, f) => {
    const r = localRing(f, s.ring), H = s.topH || 38.1;
    const shrink = (k) => r.map(([x, z]) => [x * k, z * k]);
    P.prism(mats.glassDark, shrink(0.97), 0, 9);
    P.prism(panelWhite, r, 9, 22);
    P.prism(panelWhite, shrink(0.96), 22, 31);
    P.prism(panelWhite, shrink(0.92), 31, H);
    const xs = r.map((p) => p[0]);
    collide(0, 0, Math.max(...xs) - Math.min(...xs), Math.max(...xs) - Math.min(...xs), 0, H);
  }, { yaw: 0, centre: 'site' });

  // ===== Conservatory of Flowers (provenance/landmarks/conservatory-of-flowers.md): 73 m long (OSM 75 x 35), white-painted
  // wood and glass, the octagonal central pavilion with its dome to 18 m (Wikipedia), arched wings; ESTIMATES: the
  // pavilion's size (16 m across), the wings' 7 m vaults, the white frames =====
  const glassPale = std(0x93b4ba,.19,.08), frameWhiteM=std(0xf2f0df,.6,.03);
  const paneShadow=std(0x849b97,.35,.15), stoneStep=std(0x968579,.91,0);
  const frond=std(0x415b31,.93,0), frondLit=std(0x657643,.94,0), palmBark=std(0x786552,.96,0);
  if(window.NYC.cityUniforms)landmarkWash(glassPale,0xffdfa3,.64,74,19);
    function palm(P,ground,x,z,h,phase){
      const y=ground(x,z)-.22;
      const fern=h<1,scale=fern ? .35 : 1;
      if(!fern){P.cyl(palmBark,x,y,z,.53,.36,h,10);P.cyl(palmBark,x,y+h-.9,z,.52,.64,1.04,10);}

      const vertices=[];
      for(let j=0;j<19;j++){
        const a=phase+j*2.4,c=Math.cos(a),v=Math.sin(a),reach=(3.7+j%4*.48)*scale;
        const point=t=>[x+c*reach*t,y+h+scale*(1.5*Math.sin(Math.PI*t)-2.2*t*t+(j%3)*.32*t),z+v*reach*t];
        for(let k=1;k<=11;k++){
          const t=k/12,p=point(t-.07),q=point(t+.035),width=scale*.72*Math.sin(t*Math.PI)**.65;
          for(const sign of [-1,1])vertices.push(...p,...q,q[0]+c*.6*scale-v*width*sign,q[1]-.55*scale,q[2]+v*.6*scale+c*width*sign);
        }
      }
      const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));g.computeVertexNormals();
      const material=phase<2?frond:frondLit;material.side=THREE.DoubleSide;P.add(material,g,null,null,false);
    }
  model('Conservatory of Flowers', (P,s,f)=>{
    const ground=(x,z)=>T.groundAt(...toWorld(f,x,z))-f.y;
    const top=1.10;
    // The south terrace sits above the actual measured bank. Each broad tread is
    // drawn with its bottom buried; a single plane through the noses supports the wheel.
    P.box(stoneStep,0,-1.7,18.2,74,top+1.7,25.4);
    const nose=30.9,depth=.66,count=28,foot=nose+depth*count;
    const bottom=ground(0,foot)+.04;
    const rise=(top-bottom)/count;
    // The treads shade as the flight's slope from beyond 20 m (stairCalm): 28 thin risers crawled from the lawn.
    const slope=(top-bottom)/(foot-nose);
    const treadStone=window.NYC.stairCalm(stoneStep.clone(),[-slope*f.sn,1,slope*f.cs],20,45,stoneStep.color.clone().multiplyScalar(.78),.45,true);
    for(let i=0;i<count;i++) {
      const z=nose+(i+.5)*depth,level=top-(i+1)*rise;
      const h=level-bottom+2;
      P.add(treadStone,UNIT_BOX,P.at(0,bottom-2+h/2,z,0,16.4,h,depth),null,false);
    }
    const ramp=new THREE.BufferGeometry();
    ramp.setAttribute('position',new THREE.Float32BufferAttribute([
      -8.2,top,nose,-8.2,bottom,foot,8.2,top,nose,8.2,top,nose,-8.2,bottom,foot,8.2,bottom,foot],3));
    ramp.computeVertexNormals();P.body(stoneStep,ramp);
    // Feather the bottom across the full stair width; the bank is not level
    // across sixteen metres. There is no vertical face to hit at either edge.
    const apron=[];
    for(let x=-8.2;x<8.19;x+=1){const b=Math.min(x+1,8.2);
      apron.push(x,bottom,foot,x,ground(x,foot+4)-.025,foot+4,b,bottom,foot,
        b,bottom,foot,x,ground(x,foot+4)-.025,foot+4,b,ground(b,foot+4)-.025,foot+4);}
    const skirt=new THREE.BufferGeometry();skirt.setAttribute('position',new THREE.Float32BufferAttribute(apron,3));skirt.computeVertexNormals();P.add(stoneStep,skirt);
    // Level landing at the side walk. Run the final rise back down the
    // long side, away from the central stair and the patterned beds.
    const surface=(x,z)=>Math.max(ground(x,z)-.02,top-.065*Math.max(0,z-28));
    const sideRamp=[];
    function panel(x0,x1,z0,z1){
      const a=[x0,surface(x0,z0),z0],b=[x1,surface(x1,z0),z0],d=[x1,surface(x1,z1),z1],e=[x0,surface(x0,z1),z1];
      sideRamp.push(...a,...e,...b,...b,...e,...d);
    }
    for(let z=24.4;z<95;z+=2)panel(-43.6,-40.4,z,Math.min(z+2,95));
    panel(-40.4,-36.98,24.4,27.6);
    for(const x of [-43.6,-40.4])for(let z=24.4;z<95;z+=2){
      const end=Math.min(z+2,95),a=[x,surface(x,z),z],b=[x,surface(x,end),end];
      const d=[x,ground(x,end)-.12,end],e=[x,ground(x,z)-.12,z];
      if(x>-42){sideRamp.push(...a,...b,...d,...a,...d,...e);}else{sideRamp.push(...a,...d,...b,...a,...e,...d);}
    }
    const deck=new THREE.BufferGeometry();deck.setAttribute('position',new THREE.Float32BufferAttribute(sideRamp,3));deck.computeVertexNormals();P.add(stoneStep,deck);
    const white=frameWhiteM;
    function rib(a,b,w=.125){P.beam(white,a,b,w,w,false);}
    function vault(cx,len,zc,r,wall){
      const axis=top+wall;
      P.box(glassPale,cx,top,zc,len,wall,2*r);
      P.box(stoneStep,cx,top-.08,zc,len+.20,.56,2*r+.18);
      // Rotating the cylinder axis into x turns sin(theta) into roof height.
      const roof=new THREE.CylinderGeometry(r,r,len,24,1,false,0,Math.PI);
      roof.rotateZ(Math.PI/2);P.add(glassPale,roof,P.at(cx,axis,zc),null,{sides:{maxSlices:12}});
      for(let j=0;j<=Math.ceil(len/1.25);j++){
        const x=cx-len/2+j*len/Math.ceil(len/1.25);
        for(let i=0;i<12;i++){
          const a=i*Math.PI/12,b=(i+1)*Math.PI/12;
          rib([x,axis+Math.sin(a)*(r+.06),zc+Math.cos(a)*(r+.06)],
              [x,axis+Math.sin(b)*(r+.06),zc+Math.cos(b)*(r+.06)]);
        }
        for(const side of [-1,1])rib([x,top,zc+side*(r+.04)],[x,axis,zc+side*(r+.04)],.13);
      }
      for(let i=0;i<=14;i++){
        const a=i*Math.PI/14,y=axis+Math.sin(a)*(r+.04),z=zc+Math.cos(a)*(r+.04);
        rib([cx-len/2,y,z],[cx+len/2,y,z],.10);
      }
      for(const side of [-1,1]){
        const face=zc+side*(r+.06);
        for(const dy of [.3,wall*.58,wall])rib([cx-len/2,top+dy,face],[cx+len/2,top+dy,face],.16);
      }
    }
    for(const side of [-1,1]) {
      vault(side*21,27,-.8,5.6,2.25);
      vault(side*34.4,6.7,2,6.2,2.4);
      const x=side*34.4;
      P.box(white,x,top,7.95,5.4,3.8,2.4);
      P.box(paneShadow,x,top+.24,9.18,3.7,2.85,.12);
      rib([x,top+.24,9.26],[x,top+3.1,9.26],.15);
      for(const dir of [-1,1])rib([x+2.84*dir,top+3.8,9.2],[x,top+5.15,9.2],.26);
    }
    P.cyl(glassPale,0,top,0,9.2,9.2,5.1,16);
    P.lathe(glassPale,[[9.2,5.1],[8.8,6.25],[7.8,7.6],[6.4,8.6],[5.4,8.95]],0,top,0,32);
    P.cyl(paneShadow,0,top+8.89,0,5.45,5.45,2.25,16);
    P.lathe(glassPale,[[5.6,11.14],[5.45,12.2],[4.8,13.6],[3.85,14.65],[2.4,15.4],[.74,15.9]],0,top,0,32);
    P.cyl(white,0,top+15.9,0,.75,.47,1.25,12);P.cyl(white,0,top+17.15,0,.26,0,.92,10);
    for(const [r,y,h] of [[9.28,5.03,.22],[5.6,8.85,.24],[5.62,11.04,.28]])P.cyl(white,0,top+y,0,r,r,h,32);
    for(let i=0;i<32;i++){
      const a=i*2*Math.PI/32,c=Math.cos(a),v=Math.sin(a);
      const levels=[[9.21,0],[9.21,5.1],[8.85,6.25],[7.87,7.60],[6.47,8.6],[5.52,8.95],[5.52,11.14],[5.48,12.2],[4.86,13.6],[3.91,14.65],[2.48,15.4],[.76,15.94]];
      for(let j=1;j<levels.length;j++){
        const [r,y]=levels[j-1],[r1,y1]=levels[j];rib([c*r,top+y,v*r],[c*r1,top+y1,v*r1],i%4===0?.18:.10);
      }
    }
    P.box(glassPale,0,top,10.2,6,3.9,5.4);
    P.box(paneShadow,0,top,12.94,2.05,2.95,.12);
    for(const x of [-3,-1.2,1.2,3])rib([x,top,13],[x,top+3.92,13],.21);
    for(let j=0;j<16;j++){
      const a=j*Math.PI/16,b=(j+1)*Math.PI/16;
      rib([1.32*Math.cos(a),top+2.35+1.32*Math.sin(a),13.09],
        [1.32*Math.cos(b),top+2.35+1.32*Math.sin(b),13.09],.23);
    }
    const gable=new THREE.Shape();gable.moveTo(-3.3,0);gable.lineTo(3.3,0);gable.lineTo(0,1.55);gable.closePath();
    P.add(glassPale,new THREE.ExtrudeGeometry(gable,{depth:6,bevelEnabled:false}),P.at(0,top+3.93,7.1));
    for(const side of [-1,1]){
      rib([side*3.3,top+4.0,13.15],[0,top+5.55,13.15],.26);
    }
    // Feather palms flank the landing, outside the stair axis. A palm frond is
    // an arched rachis with paired pointed leaflets, not an evergreen crown.
    for(const side of [-1,1]){palm(P,ground,side*13.2,26,side<0?15:12.8,side+1.5);palm(P,ground,side*31,31,7.8,3+side);}
    // Contiguous colour bands follow a clipped, low box border. Use rings on
    // the real bank rather than sampling a dotted fill in a ground atlas.
    const bands=[mats.grass,std(0x493422)];
    const petalColors=[0xf4a905,0xad1820,0x5b2784,0xf6ca35].map(col=>new THREE.Color(col));
    const plants=[],light=window.NYC.worldTier==='light',spacing=light ? .62 : .40;
    function parterre(x,z,rx,rz){
      const profile=[[1,-.18],[1,.30],[.91,.30],[.84,.38],[.66,.36],[.59,.40],[.39,.35],[.32,.39],[.001,.35]];
      for(let j=1;j<profile.length;j++){
        const vertices=[];
        function vertex(a,[r,h]){
          const central=x===0,cos=Math.cos(a),sin=Math.sin(a);
          const petal=central ? 1 : .88+.12*Math.cos(4*a);
          const u=x+rx*r*petal*(central?Math.sign(cos)*Math.abs(cos)**.49:cos);
          const v=z+rz*r*petal*(central?Math.sign(sin)*Math.abs(sin)**.62:sin);
          const height=h*(central ? .48 : .64);
          return [u,ground(u,v)+height,v];
        }
        for(let i=0;i<64;i++){
          const a=i*Math.PI/32,b=(i+1)*Math.PI/32;
          const p=vertex(a,profile[j-1]),q=vertex(b,profile[j-1]),t=vertex(a,profile[j]),v=vertex(b,profile[j]);
          vertices.push(...p,...t,...q,...q,...t,...v);
        }
        const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));g.computeVertexNormals();
        const m=bands[j<=2?0:1];m.side=THREE.DoubleSide;P.add(m,g,null,null,{layered:false});
      }
      // Fit the same scalloped bed as the edging, leaving a dark soil reveal.
      for(let i=0;i<2*rx/spacing;i++)for(let j=0;j<2*rz/spacing;j++){
        const seed=Math.sin(i*43.7+j*19.1+x)*4375,noise=seed-Math.floor(seed);
        const dx=-rx+(i+.3+.39*noise)*spacing,dz=-rz+(j+.55-.24*noise)*spacing;
        const u=dx/rx,v=dz/rz,angle=Math.atan2(v,u);
        const inside=x===0 ? Math.abs(u)**3.6+Math.abs(v)**2.9<.62 : Math.hypot(u,v)<.86*(.88+.12*Math.cos(4*angle));
        if(!inside)continue;
        const chevron=Math.abs(v)*3+Math.abs(u)*.76;
        const band=x===0?Math.floor(chevron*2)%4:Math.floor((v+1)*2.7+.17*Math.sin(u*4))%4;
        plants.push({matrix:P.at(x+dx,ground(x+dx,z+dz)+.27+(noise-.4)*.09,z+dz,angle,spacing*.68,.15+.09*noise,spacing*.62),tint:petalColors[band]});
      }
    }
    parterre(0,78,3.9,17.4);
    for(const side of [-1,1])for(const [x,z,rx,rz] of [[31,65,13,4.3],[32,48,13,2.8],[32,82,11,3.4]])parterre(side*x,z,rx,rz);
    const blooms=new THREE.InstancedMesh(new THREE.OctahedronGeometry(1,0),std(0xffffff,.95),plants.length);
    blooms.name='Conservatory flower carpet';blooms.receiveShadow=true;
    plants.forEach(({matrix,tint},i)=>{blooms.setMatrixAt(i,matrix);blooms.setColorAt(i,tint);});
    collide(0,0,f.len,12,top,18);return {planting:blooms};
  },{yaw:-.103,centre:'site'});

  // ===== de Young Museum (provenance/landmarks/de-young-museum.md): OSM's outline (the relation with its courtyards) at 13 m
  // and the Hamon Tower's stacked slices to 51 m (OSM; Wikipedia gives 44 m), perforated copper =====
  const copper = std(0x866849, .68, .48);
  const copperFin=std(0x69634b,.62,.38), lobbyGlass=std(0x445654,.26,.15);
  if(window.NYC.TSL && window.NYC.cityUniforms){
    const {positionWorld,vec2,mix,color,smoothstep,fwidth}=window.NYC.TSL;
    const along=positionWorld.x.mul(.746).sub(positionWorld.z.mul(.666));
    const coords=vec2(along,positionWorld.y),fine=coords.mul(4.2);
    const holes=fine.fract().sub(.5).length();
    const patina=along.mul(.08).sin().mul(.22).add(positionWorld.y.mul(.28).cos().mul(.18)).add(.50);
    const course=positionWorld.y.div(1.25).floor();
    const stain=course.mul(1.72).sin().mul(.17).add(patina);
    const plate=mix(color(0xaa6541),color(0x59634f),stain.clamp(0,1));
    const resolved=smoothstep(.12,.65,fwidth(fine.x).max(fwidth(fine.y))).oneMinus();
    const panel=vec2(along.div(3.3).add(course.mul(.5)),positionWorld.y.div(1.25)).fract().sub(.5).abs();
    const joint=smoothstep(.475,.497,panel.x.max(panel.y));
    copper.colorNode=plate.mul(joint.mul(-.32).add(1)).mul(smoothstep(.16,.28,holes).oneMinus().mul(resolved).mul(-.47).add(1));
  }
  model('de Young Museum', (P, s, f) => {
    P.prism(copper, localRing(f, s.ring), 0, s.topH || 13);
    renderParts(P,s,f,()=>copper,s.parts.filter(part=>part.min<13));
    // Loft the surveyed top parallelogram from a rectangular base. Connect
    // corresponding corners rather than stacking offset vertical slab faces.
    const topPart=s.parts.reduce((a,b)=>a.h>b.h?a:b),top=topPart.h;
    const upper=localRing(f,topPart.rings[0]).slice(0,4);
    const cx=upper.reduce((sum,p)=>sum+p[0]/4,0),cz=upper.reduce((sum,p)=>sum+p[1]/4,0);
    const lower=[[1,1],[1,-1],[-1,-1],[-1,1]].map(([i,j])=>{
      const u=12*i,v=15*j;return [cx+.746*u+.666*v,cz-.666*u+.746*v];
    });
    // Preserve cyclic order across the loft. Opposite winding pinches the
    // middle into a blade even when both end polygons have four corners.
    const options=[];
    for(const dir of [-1,1])for(let start=0;start<4;start++){
      const ring=upper.map((_,i)=>upper[(start+i*dir+4)%4]);
      options.push({ring,cost:ring.reduce((sum,p,i)=>sum+(p[0]-lower[i][0])**2+(p[1]-lower[i][1])**2,0)});
    }
    const topRing=options.sort((a,b)=>a.cost-b.cost)[0].ring;
    const vertices=[];
    function corner(i,t){return [lower[i][0]*(1-t)+topRing[i][0]*t,12+(top-12)*t,lower[i][1]*(1-t)+topRing[i][1]*t];}
    for(let j=0;j<12;j++)for(let i=0;i<4;i++){
      const k=(i+1)%4,a=corner(i,j/12),b=corner(k,j/12),c=corner(k,(j+1)/12),d=corner(i,(j+1)/12);
      vertices.push(...a,...b,...d,...b,...c,...d);
    }
    const skin=new THREE.BufferGeometry();skin.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));skin.computeVertexNormals();
    copper.side=THREE.DoubleSide;P.add(copper,skin,null,null,false);P.prism(lobbyGlass,upper,top-.24,top);

    // The long SE face looks onto the grove. Project the glazing and paired
    // copper screen fins from its surveyed endpoints, in the landmark frame.
    const a=[-5899.1,1991.3],b=[-5792,1894.3],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
    const ux=dx/len,uz=dz/len,yaw=-Math.atan2(uz,ux);
    function facade(m,t,setback,base,w,h,d){
      P.box(m,a[0]+dx*t-uz*setback-f.cx,base,a[1]+dz*t+ux*setback-f.cz,w,h,d,yaw);
    }
    facade(lobbyGlass,.48,.50,5.5,len*.72,4.4,.85);
    facade(copperFin,.48,1.6,9.8,len*.76,.34,3.6);
    for(let j=0;j<=48;j++)facade(copperFin,.12+j*.72/48,.98,5.5,.23,4.4,.40);
    for(const t of [.17,.32,.47,.62,.78])facade(copperFin,t,2.7,3.6,.33,6.2,.36);
    const ground=(x,z)=>T.groundAt(x+f.cx,z+f.cz)-f.y;
    for(const t of [.19,.34,.65,.80]){
      const x=a[0]+dx*t-uz*5.5-f.cx,z=a[1]+dz*t+ux*5.5-f.cz;
      palm(P,ground,x,z,7.1+t*2.8,t*9);
      for(const offset of [-2.6,2.3])palm(P,ground,x+ux*offset,z+uz*offset,.94,t*3);
    }
    facade(lobbyGlass,.48,1.2,1.4,len*.73,3.2,1.55);
    facade(copperFin,.49,3.5,5.05,len*.26,.39,6.3);
    collide(0, 0, 40, 40, 0, top);
    return { cover: false };
  }, { yaw: 0, centre: 'site' });

  // ===== Fort Point (provenance/landmarks/fort-point.md): OSM's outline with its parade ground, 3 levels and 15 m (OSM),
  // brick (OSM building:material) with the casemates' openings =====
  const fortBrick = paintMat(0x9a5b45, 0x6b4a3c, 0, 0.1, { floorHeight: 5, windowWidth: 3.2, windowRatioX: 0.35, windowRatioY: 0.55 });
  // The courtyard faces carry the drawn blind casemates: plain brick behind them (a window grid there showed blue
  // glass round every arch). Its own seed, so the seeds of the paint materials below are unchanged.
  const fortPlain = createPreWarBuildingMaterial({ paint: true, seed: 499, floorHeight: 5, windowWidth: 3.2, windows: false });
  fortPlain.userData.paint = fortBrick.userData.paint;
  model('Fort Point', (P, s, f) => {
    const outer=localRing(f,s.ring), inner=outer.map(([x,z])=>[x*.61,z*.61]), split=outer.map(([x,z])=>[x*.66,z*.66]);
    const masonry=std(0x96614e,.96,0), shadow=std(0x503e37,.98,0), coping=std(0xb29279,.94,0);
    if(window.NYC.worldTier!=='light') {
      // Light from the four yard lanterns reaches the low arcade courses.
      // Dark recesses receive less spill than the brick piers.
      const {positionWorld,vec3,float,color}=window.NYC.TSL;
      const night=(window.NYC.cityUniforms?.uInteriorGlow||float(0)).sub(.5).max(0);
      let nearest=float(1000);
      for(const [x,z] of [[-6618,-2423],[-6602,-2424],[-6599,-2402],[-6617,-2412]])
        nearest=nearest.min(positionWorld.sub(vec3(x,f.y+3.1,z)).length());
      const glow=color(0xffa259).mul(float(1).sub(nearest.div(18).min(1)).pow2()).mul(night);
      fortBrick.emissiveNode=glow.mul(.68);
      fortPlain.emissiveNode=glow.mul(.68);
      shadow.emissiveNode=glow.mul(.06);
      coping.emissiveNode=glow.mul(.36);
    }
    const top=s.topH||15, arches=[], trim=[];
    // The committed land-front outline includes short collinear edges around the gate.
    // Keep a single 5.4 m portal there, with its roof supported on the two real flanks.
    for(let i=0;i<outer.length;i++) {
      const j=(i+1)%outer.length, a=inner[i], b=inner[j], w=[outer[i],outer[j],b,a];
      const portal=i===2||i===3;
      // Outer faces keep the casemate window grid; the courtyard band is plain (their shared face is inside the wall).
      P.prism(fortBrick,[outer[i],outer[j],split[j],split[i]],portal?5.7:-1,top);
      P.prism(fortPlain,[split[i],split[j],b,a],portal?5.7:-1,top);
      P.prism(masonry,w,top,top+.25);
      if(window.NYC.worldTier!=='light') {
        // The open barbette is seen from the high sidewalk. The raised perimeter
        // and flush circular mounting pads distinguish the roof from the parade.
        const [ax,az]=outer[i],[bx,bz]=outer[j];
        P.beam(coping,[ax,top+.55,az],[bx,top+.55,bz],.64,.52);
        if(Math.hypot(bx-ax,bz-az)>12) {
          const mx=(ax+bx)*.405,mz=(az+bz)*.405;
          P.cyl(shadow,mx,top+.25,mz,1.66,1.66,.12,16);
          P.cyl(coping,mx,top+.37,mz,1.26,1.26,.065,16);
        }
      }
      const dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
      if(len<2.1)continue;
      const bays=Math.max(1,Math.round(len/3.65));
      // Blind casemates: the recessed dark brick opening and pale voussoirs sit on the
      // courtyard face. The usable area ends at the masonry, not at a hidden solid courtyard.
      const nx=dz/len,nz=-dx/len, dir=nx*(-a[0])+nz*(-a[1])>0?1:-1;
      const point=(u,y)=>[a[0]+dx*u/len+nx*dir*.045,y,a[1]+dz*u/len+nz*dir*.045];
      for(let tier=portal?1:0;tier<3;tier++) for(let bay=0;bay<bays;bay++) {
        const mid=(bay+.5)*len/bays,r=Math.min(1.36,len/bays*.39),bottom=tier*5+.45, spring=bottom+2.15;
        arches.push(...point(mid-r,bottom),...point(mid+r,bottom),...point(mid+r,spring),
          ...point(mid-r,bottom),...point(mid+r,spring),...point(mid-r,spring));
        for(let k=0;k<8;k++) {
          const u=Math.PI*k/8,v=Math.PI*(k+1)/8;
          arches.push(...point(mid,spring),...point(mid+r*Math.cos(u),spring+r*Math.sin(u)),
            ...point(mid+r*Math.cos(v),spring+r*Math.sin(v)));
          const arc=(angle,radius)=>point(mid+radius*Math.cos(angle),spring+radius*Math.sin(angle));
          const rr=r+(k===3||k===4?.26:.19);
          trim.push(...arc(u,r),...arc(u,rr),...arc(v,rr),...arc(u,r),...arc(v,rr),...arc(v,r));
        }
      }
    }
    shadow.side=THREE.DoubleSide;
    const openings=new THREE.BufferGeometry();
    openings.setAttribute('position',new THREE.Float32BufferAttribute(arches,3));
    openings.computeVertexNormals();P.add(shadow,openings,null,null,false);
    const archTrim=new THREE.BufferGeometry();
    archTrim.setAttribute('position',new THREE.Float32BufferAttribute(trim,3));
    archTrim.computeVertexNormals();coping.side=THREE.DoubleSide;
    P.add(coping,archTrim,null,null,false);
    // Lighthouse on the seaward parapet, visible from Marine Drive beneath the bridge arch.
    const lx=-22,lz=-15;
    P.cyl(masonry,lx,top+.2,lz,2.1,1.58,3.1,12);
    P.cyl(shadow,lx,top+3.3,lz,1.95,1.95,.27,12);
    P.cyl(coping,lx,top+3.57,lz,1.16,1.16,1.5,8);
    for(let i=0;i<8;i++) {
      const a=i*Math.PI/4;
      P.box(shadow,lx+1.16*Math.sin(a),top+3.57,lz+1.16*Math.cos(a),.13,1.5,.13);
    }
    P.cyl(shadow,lx,top+5.07,lz,1.6,.08,1.05,8);
    return { cover: false };
  }, { yaw: 0, centre: 'site', y: window.NYC.sfDestinationFloorAt?.(-6596.9,-2404.1) });

  // OSM buildings on a site (Alcatraz, the Painted Ladies): each on the lowest ground under it, to its height (where
  // OSM has none, `fallback`), its roof shape and colours
  function siteBuildings(P, s, f, matOf, fallback) {
    for (const b of s.buildings || []) {
      let g = Infinity;
      for (let i = 0; i < b.ring.length; i += 2) g = Math.min(g, T.groundAt(b.ring[i], b.ring[i + 1]));
      const y0 = g - f.y - 1, h = b.h ?? fallback(b);
      const part = { rings: [b.ring], min: y0, h: y0 + 1 + h, roof: b.roof, roofH: b.roofH, colour: b.colour, roofColour: b.roofColour };
      renderParts(P, s, f, (p, roof) => matOf(b, roof), [part]);
      const r = localRing(f, b.ring);
      const xs = r.map((p) => p[0]), zs = r.map((p) => p[1]);
      collide((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2, Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs), y0, y0 + 1 + h);
    }
  }
  // ===== Alcatraz (provenance/landmarks/alcatraz.md): the island is the region ground; its OSM buildings to their heights
  // (the cellhouse, untagged, 3 storeys: 13.5 m ESTIMATE; others untagged 9 m ESTIMATE), the lighthouse (26 m, OSM) with
  // its lantern, the 94 ft (28.7 m, NPS) water tower on legs =====
  const prisonConc = paintMat(0xd4cfc2, 0x8f8a7e, 1, 0.15, { floorHeight: 4.5, windowWidth: 2.0 });
  model('Alcatraz Island', (P, s, f) => {
    const isTower = (b) => /water/i.test(b.name), isLight = (b) => /Lighthouse/i.test(b.name);
    siteBuildings(P, { ...s, buildings: (s.buildings || []).filter((b) => !isTower(b) && !isLight(b)) }, f, () => prisonConc, (b) => (/Main Prison/i.test(b.name) ? 13.5 : 9));
    for (const b of (s.buildings || []).filter((q) => isLight(q) || isTower(q))) {
      const r = localRing(f, b.ring);
      const x = r.reduce((a, p) => a + p[0], 0) / r.length, z = r.reduce((a, p) => a + p[1], 0) / r.length;
      const [wx, wz] = toWorld(f, x, z);
      const g = T.groundAt(wx, wz) - f.y;
      if (isLight(b)) {
        const h = b.h || 26;
        P.cyl(mats.white, x, g, z, 2.6, 1.8, h - 4, 8);
        P.cyl(mats.glassDark, x, g + h - 4, z, 1.6, 1.6, 2.5, 8);
        P.cyl(mats.roofDark, x, g + h - 1.5, z, 1.9, 0.2, 1.5, 8);
      } else {
        const H = 28.7;
        for (const [dx, dz] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) P.beam(mats.steelGrey, [x + dx, g, z + dz], [x + dx * 0.8, H - 8, z + dz * 0.8], 0.6, 0.6);
        P.cyl(mats.white, x, g + H - 9, z, 6, 6, 7, 16);
        P.cyl(mats.roofDark, x, g + H - 2, z, 6.2, 0.5, 2, 16);
      }
    }
    return { cover: false };
  }, { yaw: 0, centre: 'site' });

  // ===== Painted Ladies (provenance/landmarks/painted-ladies.md): the seven OSM houses on Steiner St with their heights,
  // colours and gabled roofs (OSM), wood siding; bay windows on the street fronts (ESTIMATE: one 2-storey bay each) =====
  const siding = paintMat(0xd8c8a8, 0xf2efe8, 2, 0.35, { floorHeight: 3.6, windowWidth: 1.6 });
  model('Painted Ladies', (P, s, f) => {
    // Window glass and shallow trim are set into an opaque wall. Only their street face
    // is visible; a single west-facing quad avoids submitting five hidden box faces.
    const inset=new THREE.PlaneGeometry(1,1);inset.rotateY(-Math.PI/2);
    // North to south in photo 108. Original roof tags identify the seven, not paint alone.
    const finishes={
      '#96a55b':['#a1b2a3','#e1e5d5','#56655f'], '#d5c09d':['#c1bb96','#f0e7ce','#746d50'],
      '#d4ceb0':['#b4beb0','#ece9d9','#657263'], '#e4c78b':['#dbbf91','#f4e6cb','#92765c'],
      '#dadbde':['#cfb9a5','#efe2ce','#7d6359'], '#cad8d5':['#b3c8cb','#ecede2','#687c81'],
      '#c9b085':['#dbcbb2','#f2ebda','#93806a']};
    const TSL=window.NYC.TSL;
    const gable=std(0xffffff,.87,0);
    gable.userData.paint=siding.userData.paint;
    // Shingle courses in metres, staggered by half a shingle. Filter their scalloped
    // lower edge by its pixel footprint so they merge into the paint from the lawn.
    const uv=TSL.uv(),course=uv.y.div(.23),shingle=uv.x.div(.32).add(course.floor().mod(2).mul(.5));
    const edge=course.fract().sub(shingle.fract().sub(.5).abs().pow(2).mul(1.3)).abs();
    const seam=TSL.float(1).sub(TSL.smoothstep(.025,TSL.fwidth(course).add(.08),edge));
    gable.colorNode=TSL.mix(TSL.attribute('paintWall','vec4').rgb,TSL.attribute('paintTrim','vec4').rgb,seam.mul(.32));
    for (const b of s.buildings || []) {
      let g = Infinity;
      for (let i = 0; i < b.ring.length; i += 2) g = Math.min(g, T.groundAt(b.ring[i], b.ring[i + 1]));
      const sister=b.roof==='gabled'||b.roof==='hipped';
      const y0=g-f.y-.5,h=b.h??10,roofH=sister?(b.roofH??3):0,eave=y0+h-roofH;
      const [body,light,dark]=sister?finishes[b.colour]:[b.colour||'#bbc3b5','#f2efe8','#878373'];
      const wall=[...rgb(body),2],trim=[...rgb(light),.35],accent=[...rgb(dark),2];
      const r=localRing(f,b.ring),xs=r.map(p=>p[0]),zs=r.map(p=>p[1]);
      P.prism(siding,r,y0,eave,[],[wall,trim]);
      // Along Steiner the street runs 9 degrees east of north in this coordinate system.
      // Project the whole surveyed footprint, including the notches in the hipped house.
      const yaw=.16,c=Math.cos(yaw),sn=Math.sin(yaw);
      const across=r.map(([x,z])=>x*c-z*sn),along=r.map(([x,z])=>x*sn+z*c);
      const west=Math.min(...across),east=Math.max(...across),mid=(Math.min(...along)+Math.max(...along))/2;
      const width=Math.max(...along)-Math.min(...along);
      const xy=(u,v)=>[(west+u)*c+(mid+v)*sn,-(west+u)*sn+(mid+v)*c];
      function detail(mat,u,v,y,depth,height,span,paint=null){
        const flat=depth<=.18,[x,z]=xy(flat?u-depth/2:u,v);
        P.add(mat,flat?inset:UNIT_BOX,P.at(x,y+height/2,z,yaw,depth,height,span),paint,false);
      }
      if(sister){
        if(b.roof==='hipped'){
          const length=east-west,dip=Math.min(width*.48,length*.3);
          const pt=(u,v,y)=>{const [x,z]=xy(u,v);return [x,y,z];};
          const a=pt(0,-width/2,eave),b0=pt(0,width/2,eave),c0=pt(length,width/2,eave),d=pt(length,-width/2,eave);
          const l=pt(dip,0,eave+roofH),rr=pt(length-dip,0,eave+roofH),geo=new THREE.BufferGeometry();
          geo.setAttribute('position',new THREE.Float32BufferAttribute([a,b0,l,b0,c0,rr,b0,rr,l,c0,d,rr,d,a,l,d,l,rr].flat(),3));
          geo.computeVertexNormals();P.add(mats.roofDark,geo,null,null,false);
        }else{
          const point=(u,v,h)=>{const [x,z]=xy(u,v);return [x,eave+h,z];};
          const half=width/2,length=east-west;
          const l=point(0,-half,0),r=point(0,half,0),tip=point(0,0,roofH);
          const L=point(length,-half,0),R=point(length,half,0),top=point(length,0,roofH);
          function surface(material,vertices,uvs,paint){
            const geo=new THREE.BufferGeometry();
            geo.setAttribute('position',new THREE.Float32BufferAttribute(vertices.flat(),3));
            if(uvs)geo.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
            geo.computeVertexNormals();P.add(material,geo,null,paint,false);
          }
          surface(mats.roofDark,[l,tip,L,L,tip,top,tip,r,top,top,r,R,L,top,R]);
          surface(gable,[l,r,tip],[-half,0,half,0,0,roofH],[wall,accent]);
          // Two narrow sloping bargeboards frame the painted end; a small louvred attic vent.
          for(const side of [-1,1])P.beam(mats.stoneLight,point(-.08,side*half,.02),point(-.08,0,roofH+.02),.14);
          const sill=eave+roofH*.25;
          detail(gable,-.09,0,sill,.09,.88,1.03,[trim,accent]);
          detail(gable,-.15,0,sill+.10,.06,.67,.78,[accent,accent]);
          for(let j=0;j<4;j++)detail(gable,-.21,0,sill+.17+j*.14,.05,.045,.68,[trim,trim]);
        }
        const bay=-width*.18,door=width*.28;
        // Chamfered bay, sash, belt courses and moulded window heads on the park face.
        const bayPlan=[[.16,-1.56],[-.8,-1.56],[-1.32,-1.04],[-1.32,1.04],[-.8,1.56],[.16,1.56]];
        P.prism(siding,bayPlan.map(([u,v])=>xy(u,bay+v)),y0+.5,eave,[],[wall,trim]);
        for(const y of [y0+2.1,eave-2.7]){
          detail(mats.stoneLight,-1.36,bay,y,.14,2.1,2.14);
          for(const v of [-.49,.49])detail(mats.glassDark,-1.45,bay+v,y+.12,.06,1.82,.85);
          detail(mats.stoneLight,-1.50,bay,y+.92,.08,.08,1.98);
          detail(mats.stoneWarm,-1.4,bay,y-.19,.30,.20,2.34);
        }
        const [sx,sz]=xy(-2.5,door),[wx,wz]=toWorld(f,sx,sz),ground=T.groundAt(wx,wz)-f.y;
        for(let i=0;i<7;i++){
          const [x,z]=xy(-2.52+i*.30,door);
          P.box(mats.stoneWarm,x,ground-.28,z,.31,.28+(i+1)*.17,1.3,yaw);
        }
        // A thin stone facing seats the first riser on the actual sloping walk.
        // Its original step boxes still own collision, including the still-buried sides.
        const toeWorld=toWorld(f,...xy(-2.675,door));
        const fit=window.NYC.DATA?.fullRegion?.houses?.paintedStoops?.find(([x,z])=>
          Math.hypot(x-toeWorld[0],z-toeWorld[1])<.02);
        if(fit){
          const positions=[];
          function point(depth,v,y){const [x,z]=xy(depth,door+v);return [x,y,z];}
          for(let k=0;k<4;k++){
            const v=-.65+.325*k,V=v+.325,bottom=fit[k+2]-f.y+.005,next=fit[k+3]-f.y+.005;
            const y=Math.max(ground+.175,bottom+.012),Y=Math.max(ground+.175,next+.012);
            const l=point(-2.679,v,bottom),r=point(-2.679,V,next),L=point(-2.679,v,y),R=point(-2.679,V,Y);
            const backL=point(-2.57,v,y),backR=point(-2.57,V,Y);
            positions.push(...l,...r,...R,...l,...R,...L,...L,...R,...backR,...L,...backR,...backL);
          }
          const facing=new THREE.BufferGeometry();
          facing.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
          facing.computeVertexNormals();P.add(mats.stoneWarm,facing,null,null,false);
        }
        detail(mats.glassDark,-.09,door,ground+1.17,.38,2.24,1.02);
        for(const v of [-.71,.71])detail(mats.stoneLight,-1.22,door+v,ground+1.1,.15,2.55,.15);
        detail(siding,-.64,door,ground+3.56,1.75,.28,1.8,[wall,trim]);
        detail(gable,-1.47,bay,eave-.30,.12,.18,2.27,[accent,accent]);

      }
      // Ordinary flats around the seven keep the siding's own window grid: framed sash quads added on the
      // footprint's projected west plane crossed that grid (owner's playtest, 2026-11-30: "weird windows colliding").
      collide((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2, Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs), y0, y0 + h);
    }
    inset.dispose();
    return { cover: false };
  }, { yaw: 0, centre: 'site' });

  for (const name of ['Old Mission Dolores', 'Mission Dolores Basilica']) {
    const old=name==='Old Mission Dolores';
    model(name,(P,s,f)=>window.NYC.buildMissionDolores(P,s,f,old),
      {yaw:old?-.14:-.081,centre:'site'});
  }

  // ===== Salesforce Transit Center and Park (provenance/landmarks/salesforce-park.md): the centre (opened 2018, after the
  // DataSF footprints' lidar) from OSM's outline to its OSM height (30 m), the park on its roof: OSM's outline, a lawn
  // and trees (ESTIMATES: the park level at the OSM height, the white skin, tree count and size) =====
  const skinWhite = paintMat(0xe9ebe8, 0xcfd3d2, 3, 0.2, { floorHeight: 7.5, windowWidth: 1.4, windowRatioX: 0.6, windowRatioY: 0.75 });
  // The streets that run under it (1st St, Fremont St) pass through openings TC_CLEAR m high, as wide as the roadway and
  // TC_SIDEWALK m each side (ESTIMATES: OSM and DataSF give neither)
  const TC_CLEAR = 9, TC_SIDEWALK = 3;
  model('Salesforce Transit Center', (P, s, f) => {
    const top = s.topH || 30;
    const ring = localRing(f, s.ring);
    const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
    const xMin = Math.min(...xs), xMax = Math.max(...xs), zMid = (Math.min(...zs) + Math.max(...zs)) / 2, wid = Math.max(...zs) - Math.min(...zs);
    // drivable centreline links crossing the outline's long axis: [x0, x1, floor of the opening]
    const RG = window.NYC.GEO.roadGraph;
    const openings = [];
    for (const [a, b, , w, , , inner, flags] of RG.links) {
      if (flags & (1 | 4 | 8 | 16)) continue; // footways, private ways, freeways and ramps (road-network.js)
      const pts = [[RG.nodes[2 * a], RG.nodes[2 * a + 1]]];
      for (let k = 0; k < inner.length; k += 2) pts.push([inner[k], inner[k + 1]]);
      pts.push([RG.nodes[2 * b], RG.nodes[2 * b + 1]]);
      for (let k = 0; k + 1 < pts.length; k++) {
        const [px, pz] = toLocal(f, ...pts[k]), [qx, qz] = toLocal(f, ...pts[k + 1]);
        if ((pz > zMid) === (qz > zMid)) continue;
        const x = px + ((zMid - pz) * (qx - px)) / (qz - pz);
        if (x < xMin || x > xMax) continue;
        const half = (w / 2 + TC_SIDEWALK) * Math.hypot(qx - px, qz - pz) / Math.abs(qz - pz); // wider where it crosses aslant
        const [gx, gz] = toWorld(f, x, zMid);
        openings.push([x - half, x + half, T.groundAt(gx, gz) - f.y + TC_CLEAR]);
      }
    }
    openings.sort((p, q) => p[0] - q[0]);
    // the outline cut to xa <= x <= xb (Sutherland-Hodgman, one side at a time)
    const clip = (r, keep, cut) => {
      const out = [];
      for (let i = 0; i < r.length; i++) {
        const p = r[i], q = r[(i + 1) % r.length];
        if (keep(p)) out.push(p);
        if (keep(p) !== keep(q)) out.push(cut(p, q));
      }
      return out;
    };
    const at = (x) => (p, q) => [x, p[1] + ((x - p[0]) * (q[1] - p[1])) / (q[0] - p[0])];
    const piece = (xa, xb, y0) => {
      if (xb - xa < 0.1) return;
      P.prism(skinWhite, clip(clip(ring, (p) => p[0] >= xa, at(xa)), (p) => p[0] <= xb, at(xb)), y0, top);
      collide((xa + xb) / 2, zMid, xb - xa, wid, y0, top);
    };
    let x = xMin;
    for (const [x0, x1, y0] of openings) {
      piece(x, Math.max(x, x0), 0);
      piece(Math.max(x, x0), Math.min(xMax, x1), y0);
      x = Math.max(x, Math.min(xMax, x1));
    }
    piece(x, xMax, 0);
    return { cover: false };
  });
  model('Salesforce Park', (P, s, f) => {
    const tc = site('Salesforce Transit Center');
    const roof = tc ? tc.base + (tc.topH || 30) : roofUnder(s.ring);
    if (roof == null) return { cover: false };
    const y = roof - f.y;
    const r = localRing(f, s.ring);
    P.prism(mats.grass, r, y, y + 0.4);
    const xs = r.map((p) => p[0]), zs = r.map((p) => p[1]);
    let n = 0;
    const plantings = [];
    for (let x = Math.min(...xs) + 6; x < Math.max(...xs) - 6 && n < 120; x += 14) {
      for (let z = Math.min(...zs) + 6; z < Math.max(...zs) - 6; z += 14) {
        if (!pointInFlatRing(r.flat(), x, z) || ((x * 7 + z * 13) & 3) === 0) continue;
        // The original trunk's contact body (0.25 -> 0.2 m, 3 m), now drawn by the species tree standing in it
        P.body(mats.dirt, new THREE.CylinderGeometry(0.2, 0.25, 3, 5, 1, false), P.at(x, y + 1.5, z), { sides: { sliceHeight: 0.5, maxSlices: 16 } });
        plantings.push([x, y, z]);
        n++;
      }
    }
    // As street-tree field sites (trees.js: the downtown trees' species, levels of detail, shadows and wind). London
    // plane at 0.8 (a 0.24 m trunk) or ficus at 1 (0.26 m), enclosing the trunk body above; turn, species and size
    // are deterministic from the position (ESTIMATES). `body: false`: the trunk body is the one registered here.
    for (const [x, py, z] of plantings) {
      const [wx, wz] = toWorld(f, x, z), r = Math.abs(Math.sin(wx * 12.9898 + wz * 78.233) * 43758.5453) % 1;
      const ficus = r < 1 / 3;
      landmarkTreeSites.push({ x: wx, y: f.y + py + 0.4, z: wz, scale: (ficus ? 1 : 0.8) * (0.95 + r * 0.1), species: ficus ? 3 : 0,
        yaw: r * 17.3 % (Math.PI * 2), tier: 0, body: false });
    }
    return { cover: false };
  }, { yaw: 0, centre: 'site' });

  // Ghirardelli Square. The sign runs parallel to the north facade of DataSF
  // building 5966. Every strut foot is inside this record's drawn roof.
  model('Ghirardelli Square', (P, s, f) => {
    const B = window.NYC.DATA?.buildings;
    if (!B || B.header.count <= 5966) return { cover: false };
    const roof = B.table[5966 * B.header.fields.length + 1] - f.y;
    const [cx, cz] = toLocal(f, -1825, -1943);
    const c = document.createElement('canvas'); c.width = 1024; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#fff2ce'; g.font = 'bold 110px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('GHIRARDELLI', 512, 66, 1010);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.MeshStandardNodeMaterial({ map: tex, alphaTest: .35, side: THREE.DoubleSide,
      emissiveMap: tex, emissive: 0xffe8be, emissiveIntensity: .55, roughness: .64 });
    if (window.NYC.cityUniforms) sign.emissiveNode = window.NYC.TSL.texture(tex).rgb.mul(window.NYC.cityUniforms.uInteriorGlow).mul(.7);
    P.add(sign, new THREE.PlaneGeometry(46, 5.8), P.at(cx, roof + 4.45, cz, Math.PI));
    for (const h of [1.7, 5.65]) P.beam(mats.steelGrey, [cx - 22.9, roof + h, cz + .22], [cx + 22.9, roof + h, cz + .22], .15, .16);
    for (const dx of [-21, -10.5, 0, 10.5, 21]) {
      P.beam(mats.steelGrey, [cx + dx, roof, cz + .3], [cx + dx, roof + 6.6, cz + .3], .24, .24);
      P.beam(mats.steelGrey, [cx + dx, roof, cz + 1.8], [cx + dx, roof + 5.65, cz + .3], .16, .16);
    }
    return { cover: false };
  }, { yaw: -Math.atan(.16), centre: 'site' });

  // ===== The Powell & Market cable car turntable (provenance/landmarks/cable-car-turntable.md): a redwood-faced revolving
  // platform at OSM's node, pushed round by hand. ESTIMATE: its diameter (8.5 m, room for a car: OSM's 5.1 m outline is
  // not a sourced figure); the rails across it =====
  const redwood = std(0x69513a, .92, 0, {vertexColors:true});
  const apronConcrete = std(0x716b60,.91,0);
  const rimSteel = std(0x525453,.38,.65);
  const cableSlot = std(0x302e2a, .92, .04);
  // A low, ground-following face shared by the drawing and the ride registry.
  // Board joints, the rim and the paving occupy adjacent areas of this face.
  for (const table of window.NYC.cableTables) {
    const {name, yaw, radius, apron} = table;
    model(name, (P, site, frame) => {
      const ux=Math.sin(yaw), uz=Math.cos(yaw);
      function patch(mat, corners, tone=1) {
        const pos=[];
        for (let i=1;i<corners.length-1;i++) for (const j of [0,i+1,i]) {
          const [across,along]=corners[j];
          const x=uz*across+ux*along, z=-ux*across+uz*along;
          const wx=frame.cx+x,wz=frame.cz+z;
          const y=T.groundAt(wx,wz)+(window.NYC.blockAt(wx,wz)?window.NYC.CURB_H:0);
          pos.push(x,y-frame.y+.024,z);
        }
        const geo=new THREE.BufferGeometry();
        geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
        if(mat===redwood) geo.setAttribute('color',new THREE.Float32BufferAttribute(new Float32Array(pos.length).fill(tone),3));
        geo.computeVertexNormals(); P.add(mat,geo);
      }
      const steps=96;
      function circle(r,i) { const a=i*2*Math.PI/steps;return [r*Math.cos(a),r*Math.sin(a)]; }
      function annulus(mat,inner,outer,withTrack,bothEnds=false) {
        for(let i=0;i<steps;i++) {
          const quad=[circle(inner,i),circle(outer,i),circle(outer,i+1),circle(inner,i+1)];
          if(!withTrack || (!bothEnds && i>=steps/2)) {patch(mat,quad);continue;}
          for(let j=1;j<cuts.length;j++) {
            const poly=clip(clip(quad,0,cuts[j-1],1),0,cuts[j],-1);
            if(poly.length>=3)patch(j%2 ? mat : j===4 ? cableSlot : mats.steelGrey,poly);
          }
        }
      }
      // Clip timber strips and inset steel to the same circular boundary.
      const face=Array.from({length:steps},(_,i)=>circle(radius-.14,i));
      function clip(poly,axis,limit,sign) {
        const result=[];
        for(let i=0;i<poly.length;i++) {
          const a=poly[i],b=poly[(i+1)%poly.length];
          const inside=sign*(a[axis]-limit)>=0, next=sign*(b[axis]-limit)>=0;
          if(inside)result.push(a);
          if(inside!==next){const t=(limit-a[axis])/(b[axis]-a[axis]);result.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])]);}
        }
        return result;
      }
      const cuts=[-apron,-.7575,-.6775,-.032,.032,.6775,.7575,apron];
      for(let i=1;i<cuts.length;i++) {
        const strip=clip(clip(face,0,cuts[i-1],1),0,cuts[i],-1);
        if(i%2===0) { patch(i===4?cableSlot:mats.steelGrey,strip);continue; }
        for(let z=-radius;z<radius;z+=.265) {
          const board=clip(clip(strip,1,z,1),1,z+.228,-1);
          const joint=clip(clip(strip,1,z+.228,1),1,z+.265,-1);
          if(board.length>=3)patch(redwood,board,.82+.17*Math.sin(19*z)+.06*Math.cos(7*z));
          if(joint.length>=3)patch(cableSlot,joint);
        }
      }
      annulus(rimSteel,radius-.14,radius,true,true);
      annulus(cableSlot,radius,radius+.075,false);
      annulus(apronConcrete,radius+.075,apron,true);
      return {cover:false};
    }, {yaw:0, centre:'site', offset:[table.x-site(name).x,table.z-site(name).z]});
  }

  // Lombard Street's crooked block: js/sf-lombard.js (plan in js/city-config.js planCrookedBlock)
  const buildLombard = () => window.NYC.buildLombardSite?.(group, mats)?.stats ?? null;

  // ---------------------------------------------------------------------------------------------------------------
  // Build every model whose site resolved
  // ---------------------------------------------------------------------------------------------------------------
  for (const m of MODELS) {
    let s = site(m.name);
    if (s && !s.ring?.length && m.name.startsWith('Cable Car Turntable (')) {
      const {x,z}=s, r=4.35;
      s={...s,slug:m.name.includes('Hyde')?'hyde-turntable':'taylor-turntable',base:T.groundAt(x,z),
        ring:[x-r,z-r,x+r,z-r,x+r,z+r,x-r,z+r]};
    }
    if (!s || !s.ring || s.ring.length < 6) {
      console.warn(`[landmarks] no site for ${m.name}`);
      continue;
    }
    const f = frameOf(s, m.frame);
    place = f;
    const P = createParts({ frame: f, batchSite: m.name === 'Palace of Fine Arts',
      surfaceOf: (mat) => mat === mats.grass || mat === grass ? 'grass' :
      mat === mats.dirt || mat === clay ? 'dirt' : mat === redwood ? 'wood' : mat === brick ? 'brick' : 'pavement' });
    const res = m.build(P, s, f) || {};
    const obj = new THREE.Group();
    const st = P.build(obj, `landmark:${s.slug}`, {shadow:!res.skyline});
    if(res.skyline) {
      const near=new THREE.Group(),far=new THREE.Group(),lod=new THREE.LOD();
      near.add(...obj.children.slice());
      const outline=createParts();res.skyline(outline);
      outline.build(far,'Sutro skyline',{shadow:false});
      lod.autoUpdate=false;lod.name='Sutro tower LOD';
      lod.addLevel(near,0);lod.addLevel(far,460);obj.add(lod);
    }
    if(res.churchSilhouette){
      const near=new THREE.Group(),far=new THREE.Group(),lod=new THREE.LOD(),outline=createParts();
      near.add(...obj.children.slice());res.churchSilhouette(outline);
      outline.build(far,`landmark:${s.slug}:distant`,{shadow:false});
      lod.name='Park visitor landmark LOD';lod.autoUpdate=false;
      lod.addLevel(near,0);lod.addLevel(far,335,.08);obj.add(lod);
    }
    if(s.slug==='oracle-park')for(const mesh of obj.children){
      if([seats,grass,clay,mats.lamp].includes(mesh.material))mesh.userData.detailDistance=430;
    }
    if(m.name==='de Young Museum' || m.name==='Conservatory of Flowers'){
      const near=new THREE.Group(),far=new THREE.Group(),lod=new THREE.LOD();
      if(res.planting)near.add(res.planting);
      near.add(...obj.children.slice());lod.autoUpdate=false;lod.name='Park visitor landmark LOD';
      const outline=createParts();
      if(m.name==='de Young Museum'){
        outline.add(copper,UNIT_BOX,outline.at(0,6.5,0,.733,151,13,73),null,false);
        outline.add(copper,UNIT_BOX,outline.at(33,29,-60,.57,23,42,16),null,false);
      }else{
        outline.add(glassPale,UNIT_BOX,outline.at(0,4,0,0,74,5.7,13),null,false);
        outline.add(glassPale,new THREE.SphereGeometry(1,12,7),outline.at(0,6.5,0,0,9.2,10.7,9.2),null,false);
      }
      outline.build(far,'park silhouette: '+m.name,{shadow:false});
      lod.addLevel(near,0);lod.addLevel(far,550);obj.add(lod);
    }
    fitToSite(obj, s, f, `landmark:${s.slug}`);
    if (res.buildDistant && window.NYC.palaceDetail) {
      const far=new THREE.Group(),parts=createParts();
      res.buildDistant(parts);parts.build(far,`landmark:${s.slug}:distant`,{shadow:false});
      fitToSite(far,s,f,`landmark:${s.slug}:distant`);
      window.NYC.palaceDetail.near.push(obj);window.NYC.palaceDetail.far.push(far);
    }
    if (res.cover !== false) {
      const xs = [], zs = [];
      for (let i = 0; i < s.ring.length; i += 2) { xs.push(s.ring[i]); zs.push(s.ring[i + 1]); }
      covers.push({ ring: s.ring, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) });
    }
    stats.push({ name: m.name, slug: s.slug, ...st });
  }

  if (window.NYC.buildChinatown) stats.push(window.NYC.buildChinatown(group, mats));

  if (window.NYC.buildUnionSquare) stats.push(window.NYC.buildUnionSquare(group, mats));
  if (window.NYC.buildPowellTerminal) stats.push(window.NYC.buildPowellTerminal(group, mats));
  if (window.NYC.buildPioneerPark) stats.push(window.NYC.buildPioneerPark(group, mats));
  if (window.NYC.buildGraceFront) stats.push(window.NYC.buildGraceFront(group, mats));
  if (window.NYC.buildCivicCenter) stats.push(window.NYC.buildCivicCenter(group, mats));
  const lombard = buildLombard();
  if (lombard) stats.push(lombard);

  window.NYC.landmarkCovers = (x, z) => covers.some((c) => x >= c.x0 && x <= c.x1 && z >= c.z0 && z <= c.z1 && pointInFlatRing(c.ring, x, z));
  window.NYC.landmarkStats = stats;
  const total = stats.reduce((a, s) => ({ tris: a.tris + s.tris, draws: a.draws + s.draws }), { tris: 0, draws: 0 });
  console.info(`[landmarks] ${stats.length} models, ${Math.round(total.tris / 1000)}k triangles, ${total.draws} draws: ${stats.map((s) => `${s.slug} ${Math.round(s.tris / 100) / 10}k/${s.draws}`).join(', ')}`);
  scene.add(group);
  return { group, colliders };
}

Object.assign(window.NYC, { buildLandmarks, orientedBoxOfRing: orientedBox, createLandmarkParts: createParts });
})();
