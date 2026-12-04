// Civic Center: City Hall's Polk Street (east) and Van Ness (west) fronts with their entrance flights, the forecourt
// lawns, and Civic Center Plaza (the Joseph L. Alioto Performing Arts Piazza): two pairs of great lawns either side of
// the axial walk on Fulton Street's line, the double rows of pollarded London planes, the rows of flagpoles and
// lanterns, the two playgrounds at the Larkin Street corners.
// References (photographs not distributed with the game): C1–C2 aerials (2016) for the plan, C3 (2018) and 093 (2013)
// at walk level, 092 for the portico, C5 (dome, looking east) for the axis. Where measured: the mapped City Hall
// outline and the block's kerbs; where estimated: storey heights, column spacing, lawn and grove extents (from the
// aerials, ±3 m), the flight's six risers.
(function () {
  const city = window.NYC;
  // The frame: u across the axis (+ south), d along it (+ east, toward Larkin and Market), from the dome's centre.
  const CX = -1512.2, CZ = 1048.75, NX = .9874, NZ = -.158, TX = .158, TZ = .9874;
  const ANG = Math.atan2(NX, NZ); // a box turned by ANG has its width across u and its depth along d
  const at = (u, d) => [CX + TX * u + NX * d, CZ + TZ * u + NZ * d];
  const rect = (u0, u1, d0, d1) => [[u0, d0], [u1, d0], [u1, d1], [u0, d1]].flatMap(([u, d]) => at(u, d));

  // ---- The plan (metres in the frame). Plaza block kerbs: u ±89, d 84.2 (Polk) to 207.6 (Larkin). ----
  const WALK = 13;                            // the axial walk is 26 m wide, kerb to kerb of its granite bands
  const GROVE = [16, 30.5];                   // three rows of pollarded planes either side of the walk
  const GROVE_D = [95, 200];
  // west and east lawns, each side of the walk; the cross walk between them (d 135–153) holds the mapped garage kiosk
  // (u −76.7…−70, d 137.3…150.1: the stair and lift head of the garage under the plaza) on paving, 2 m clear
  const LAWNS = [[34, 82, 93, 135], [34, 76, 153, 172]]; // (east lawns stop short of the garage ramp's dip at |u| 80–84)
  const PLAY = [38, 82, 177, 201];            // the two playgrounds at the Larkin corners
  const FOREFRONT = [[16.5, 59.5, 46.6, 58.4], [25, 59.5, -56.6, -52.2]]; // west: clear of the sunken entrance court (|u| < 22) and the areaway // west: clear of the areaway's slope // City Hall's lawns, east and west
  const plazaLawns = [], hallLawns = [];
  for (const s of [-1, 1]) {
    for (const [a, b, d0, d1] of LAWNS) plazaLawns.push(rect(s * a, s * b, d0, d1));
    for (const [a, b, d0, d1] of FOREFRONT) hallLawns.push(rect(s * a, s * b, d0, d1));
  }
  // The plaza's paving strips, each replacing the block top under it: granite bands round the lawns and along the
  // walk, the groves' decomposed granite, the playgrounds' soft surfacing. [u0, u1, d0, d1, kind]
  const STRIPS = [];
  const framed = (u0, u1, d0, d1, w, kind) => STRIPS.push([u0 - w, u1 + w, d0 - w, d0, kind], [u0 - w, u1 + w, d1, d1 + w, kind],
    [u0 - w, u0, d0, d1, kind], [u1, u1 + w, d0, d1, kind]);
  for (const s of [-1, 1]) {
    STRIPS.push([s > 0 ? WALK : -WALK - .45, s > 0 ? WALK + .45 : -WALK, 89, 202, 'band']);
    for (const [a, b, d0, d1] of LAWNS) framed(s > 0 ? a : -b, s > 0 ? b : -a, d0, d1, .4, 'band');
    for (const [a, b, d0, d1] of FOREFRONT) framed(s > 0 ? a : -b, s > 0 ? b : -a, d0, d1, .35, 'band');
    STRIPS.push([s > 0 ? GROVE[0] : -GROVE[1], s > 0 ? GROVE[1] : -GROVE[0], GROVE_D[0], GROVE_D[1], 'gravel']);
    const [a, b, d0, d1] = PLAY, u0 = s > 0 ? a : -b, u1 = s > 0 ? b : -a, um = (u0 + u1) / 2;
    STRIPS.push([u0, u1, d0, d1, 'pad']); // the playground's designed pad (drawn by the playground builder)
  }
  // Convex cuts (sf-ground.js clipCurbFaces: inside where every plane is positive) under each strip and lawn.
  // Also under City Hall's two flights (set by the builder) and over the whole of block 857 (UN Plaza's triangle,
  // brick), as ear-clipped triangles. Called by sf-ground.js after the landmarks are built.
  let topCuts = null;
  const convexCut = (corners) => {
    const n = corners.length, cx = corners.reduce((t, p) => t + p[0], 0) / n, cz = corners.reduce((t, p) => t + p[1], 0) / n;
    const planes = corners.map(([x, z], j) => {
      const [X, Z] = corners[(j + 1) % n], dx = z - Z, dz = X - x, sign = dx * (cx - x) + dz * (cz - z) < 0 ? -1 : 1;
      return [sign * dx, 0, sign * dz, -sign * (dx * x + dz * z)];
    });
    const xs = corners.map(p => p[0]), zs = corners.map(p => p[1]);
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), planes };
  };
  city.coreSiteTopCuts = () => topCuts ??= [...STRIPS, ...(city.civicFlightCuts || []), ...[...LAWNS, ...FOREFRONT].flatMap(([a, b, d0, d1]) => [[-b, -a, d0, d1], [a, b, d0, d1]])]
    .map(([u0, u1, d0, d1]) => {
      const corners = [[u0, d0], [u1, d0], [u1, d1], [u0, d1]].map(([u, d]) => at(u, d));
      const cx = corners.reduce((t, p) => t + p[0], 0) / 4, cz = corners.reduce((t, p) => t + p[1], 0) / 4;
      const planes = corners.map(([x, z], j) => {
        const [X, Z] = corners[(j + 1) % 4], dx = z - Z, dz = X - x, sign = dx * (cx - x) + dz * (cz - z) < 0 ? -1 : 1;
        return [sign * dx, 0, sign * dz, -sign * (dx * x + dz * z)];
      });
      const xs = corners.map(p => p[0]), zs = corners.map(p => p[1]);
      return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), planes };
    }).concat(RAMP_AREAS().filter(r => r.ring.length >= 3).map(r => convexCut(r.ring.map(p => [p.x, p.z])))).concat((() => {
      if (!blocks) city.coreSiteLawns(null);
      const tri = blocks.un, Drape = city.Drape;
      if (!tri || !Drape) return [];
      let ring = tri.poly.map(p => ({ x: p.x, z: p.z }));
      if (Drape.signedArea(ring) > 0) ring = ring.reverse();
      const idx = Drape.earClip(ring), out = [];
      for (let i = 0; i < idx.length; i += 3) out.push(convexCut(idx.slice(i, i + 3).map(j => [ring[j].x, ring[j].z])));
      return out;
    })());
  // Kerb ramps at the two crossings on the axis: Polk (Dr Carlton B. Goodlett Place) between City Hall's steps and the
  // plaza, and Larkin at the plaza's east end (its junction crosswalk lies on the axis). sf-ground.js lowers the block
  // top and kerb face by this function: full depth over 6 m of kerb (|u| ≤ 3), flares easing out to |u| 6 and the
  // ramp easing back to full height 3 m behind the kerb (smoothstep: ≤ 7.5% at the steepest point, 5% mean).
  const ease = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
  const rampDrop = (kerbs) => (x, z) => {
    const u = (x - CX) * TX + (z - CZ) * TZ, d = (x - CX) * NX + (z - CZ) * NZ, CURB = city.CURB_H ?? .15;
    let k = 0;
    for (const [kd, sign] of kerbs) k = Math.max(k, ease((6 - Math.abs(u)) / 3) * ease(1 - sign * (d - kd) / 3));
    return CURB * k;
  };
  const plazaRamps = rampDrop([[84.4, 1], [207.45, -1]]), hallRamps = rampDrop([[62.9, -1]]);
  // UN Plaza's brick east of Leavenworth (the old UN street and the Leavenworth walk), in the frame
  const UNQ = [[-11.3, 505.2], [-9.3, 505.2], [11.3, 505.2], [13.52, 505.2], [13.8, 506.9], [14.8, 508.7], [16.4, 509.3], [20.4, 508.7], [21.3, 508.0],
    [-12.5, 554.6], [-12.5, 526.3], [-13.2, 521.3], [-15.4, 519.4], [-17.4, 519.3], [-71.6, 519.3], [-96.5, 519.3],
    [-96.5, 505.6], [-17.6, 505.6], [-13.1, 504.9]];
  const nearUNQ = (x, z, reach) => { // inside the UN brick's outline or within `reach` metres of it
    const u = (x - CX) * TX + (z - CZ) * TZ, d = (x - CX) * NX + (z - CZ) * NZ;
    let inside = false, best = Infinity;
    for (let i = 0, j = UNQ.length - 1; i < UNQ.length; j = i++) {
      const [ua, da] = UNQ[i], [ub, db] = UNQ[j];
      if ((da > d) !== (db > d) && u < (ub - ua) * (d - da) / (db - da) + ua) inside = !inside;
      const lu = ub - ua, ld = db - da, t = Math.max(0, Math.min(1, ((u - ua) * lu + (d - da) * ld) / (lu * lu + ld * ld)));
      best = Math.min(best, Math.hypot(u - ua - lu * t, d - da - ld * t));
    }
    return inside || best < reach;
  };
  city.coreSiteRamps = (b) => {
    if (!blocks) city.coreSiteLawns(null);
    return b === blocks.plaza ? plazaRamps : b === blocks.hall ? hallRamps : null;
  };
  // road-paint.js breaks its centre line where the site paints a crossing (the Polk crossing on the axis)
  // Van Ness kerb lane in front of City Hall's west doors (u −5…5): kept clear of parked cars, so a rider coming
  // straight down the flight reaches the street. The parking bake (tools/build-parking.py) applies this list before it
  // fits, so parking-core.bin has no bay there; main.js's run-time reservation stays as a safety net and finds none.
  // Centre on the lane at d −61.2, along the kerb.
  (city.parkingKeepClear ||= []).push([CX + NX * -61.2, CZ + NZ * -61.2, Math.atan2(TX, TZ), 1.3, 5.3]);
  // The playgrounds are the site's own design: mapped footprints standing in them (three 5 × 3 m masses in the south
  // one) are left out of the city's buildings (buildings.js asks before building)
  // the terrain under each playground pad is cut (the pad is a designed plane; where the ground rose above it, the
  // terrain showed through): planes inside where positive, as sf-lombard.js's cut
  {
    const o = CX * TX + CZ * TZ, q = CX * NX + CZ * NZ;
    for (const s of [-1, 1]) {
      const [a, b, d0, d1] = PLAY, u0 = s > 0 ? a : -b, u1 = s > 0 ? b : -a;
      const corners = [[u0, d0], [u1, d0], [u1, d1], [u0, d1]].map(([u, d]) => [CX + TX * u + NX * d, CZ + TZ * u + NZ * d]);
      city.siteTerrainCuts = [...(city.siteTerrainCuts || []), {
        minX: Math.min(...corners.map(c => c[0])), maxX: Math.max(...corners.map(c => c[0])),
        minZ: Math.min(...corners.map(c => c[1])), maxZ: Math.max(...corners.map(c => c[1])),
        planes: [[TX, 0, TZ, -o - u0], [-TX, 0, -TZ, o + u1], [NX, 0, NZ, -q - d0], [-NX, 0, -NZ, q + d1], [0, -1, 0, 400]],
      }];
    }
  }
  // and the two survey polygons of Halprin's fountain's own structures (15110 at the west/south-west rim, 15689 inside
  // the bed: drawn as dark-sided sheds, solid 1–2 m above the brick), which the site's basin and slabs replace; 15594,
  // grazing the coping by 0.1 m², is a neighbouring building and stays
  const FOUNTAIN_MASSES = new Set([15110, 15689]);
  city.siteCovers = (x, z, i) => {
    const u = (x - CX) * TX + (z - CZ) * TZ, d = (x - CX) * NX + (z - CZ) * NZ;
    if (FOUNTAIN_MASSES.has(i)) return Math.hypot(u + 22.6, d - 524) < 25; // (guard: only while the survey indexes it there)
    return Math.abs(u) > PLAY[0] && Math.abs(u) < PLAY[1] && d > PLAY[2] && d < PLAY[3];
  };
  city.paintBreakAt = (x, z) => {
    const u = (x - CX) * TX + (z - CZ) * TZ, d = (x - CX) * NX + (z - CZ) * NZ;
    return Math.abs(u) < 2.8 && d > 62 && d < 85.2;
  };
  // sf-ground.js asks each block for its lawns. The plaza's mapped "park" share drew none; City Hall's block had none.
  let blocks = null;
  city.coreSiteLawns = (b) => {
    if (!blocks) {
      const blockAt = city.blockAt;
      blocks = { plaza: blockAt?.(...at(0, 120)), hall: blockAt?.(...at(0, 56)), un: blockAt?.(...at(-50, 545)) };
    }
    // The site draws its own lawns (mown stripes, worn edges: see below), so these blocks take none from the page;
    // block 857 (UN Plaza's triangle) is brick, not lawn.
    if (b && (b === blocks.plaza || b === blocks.hall || b === blocks.un)) return [];
    return null;
  };

  // ---- One growable vertex batch: position, normal, colour and the hall's lighting attributes. ----
  function Batch(extra = false) {
    const pos = [], nrm = [], col = [], emit = extra ? [] : null, mr = extra ? [] : null, wash = extra ? [] : null;
    const colour = new city.THREE.Color(), glow = new city.THREE.Color();
    function style(s) {
      colour.setHex(s.c);
      if (extra) glow.setHex(s.e ?? 0).multiplyScalar(s.s ?? 0);
    }
    function vertex(p, n, s) {
      pos.push(p[0], p[1], p[2]); nrm.push(n[0], n[1], n[2]);
      col.push(colour.r, colour.g, colour.b);
      if (extra) { emit.push(glow.r, glow.g, glow.b); mr.push(s.m ?? .02, s.r ?? .88); wash.push(s.w ?? 0); }
    }
    // Phone memory: the builder's closures outlive the build (hooks set on city.*), and they keep every batch: empty
    // its number arrays once its geometry exists (a batch is finished once).
    const release = () => { for (const list of [pos, nrm, col, emit, mr, wash]) if (list) list.length = 0; };
    const B = {
      triangle(a, b, c, s) {
        style(s);
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
        for (const p of [a, b, c]) vertex(p, [nx, ny, nz], s);
      },
      quad(a, b, c, d, s) { B.triangle(a, b, c, s); B.triangle(a, c, d, s); },
      // a prepared, world-space, non-indexed geometry (P.body's output) with its own normals
      // `shade(x, y, z)` (optional) returns an sRGB-linear colour per vertex
      geometry(g, s, shade = null) {
        style(s);
        const p = g.attributes.position, n = g.attributes.normal, base = colour.clone();
        for (let i = 0; i < p.count; i++) {
          if (shade) colour.copy(shade(p.getX(i), p.getY(i), p.getZ(i), base));
          vertex([p.getX(i), p.getY(i), p.getZ(i)], n ? [n.getX(i), n.getY(i), n.getZ(i)] : [0, 1, 0], s);
        }
      },
      // Drape output {pos, nrm, idx}
      draped(out, s, shade = null) {
        style(s);
        const base = colour.clone();
        for (const i of out.idx) {
          if (shade) colour.copy(shade(out.pos[i * 3], out.pos[i * 3 + 1], out.pos[i * 3 + 2], base));
          vertex([out.pos[i * 3], out.pos[i * 3 + 1], out.pos[i * 3 + 2]], [out.nrm[i * 3], out.nrm[i * 3 + 1], out.nrm[i * 3 + 2]], s);
        }
      },
      get count() { return pos.length / 3; },
      // the collected vertices as a geometry (for templates drawn by instancing)
      build() {
        const T = city.THREE, g = new T.BufferGeometry();
        g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
        g.setAttribute('normal', new T.Float32BufferAttribute(nrm, 3));
        g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
        g.computeBoundingSphere();
        release();
        return g;
      },
      finish(parent, material, name, { distance = Infinity, shadow = true } = {}) {
        if (!pos.length) return null;
        const T = city.THREE, g = new T.BufferGeometry();
        g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
        g.setAttribute('normal', new T.Float32BufferAttribute(nrm, 3));
        g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
        if (extra) {
          g.setAttribute('emit', new T.Float32BufferAttribute(emit, 3));
          g.setAttribute('mr', new T.Float32BufferAttribute(mr, 2));
          g.setAttribute('wash', new T.Float32BufferAttribute(wash, 1));
        }
        g.computeBoundingSphere();
        release();
        const mesh = new T.Mesh(g, material);
        mesh.name = name;
        mesh.castShadow = shadow; mesh.receiveShadow = true;
        if (Number.isFinite(distance)) mesh.userData.detailDistance = distance;
        parent.add(mesh);
        return mesh;
      }
    };
    return B;
  }

  // A regular-grid drape for surfaces whose height is not the bare terrain (ramps, the UN brick): each cell of the grid
  // clipped by the outline, heights from `height`, normals from its central differences. Unlike Drape's adaptive leaves
  // it never fans a whole leaf from one corner, so no long thin facet carries a false slope. Thin facets left where an
  // outline passes close to a lattice line are KEPT (dropping them opened cracks along seams between pieces).
  function gridDrape(ring, height, cell = 1.5, out = { pos: [], nrm: [], idx: [] }, edgeH = null) {
    const D = city.Drape, ccw = D.signedArea(ring) < 0 ? ring : ring.slice().reverse(), ids = new Map();
    const xs = ccw.map(p => p.x), zs = ccw.map(p => p.z);
    const vid = (p) => {
      const key = Math.round(p.x * 200) + ',' + Math.round(p.z * 200);
      let v = ids.get(key);
      if (v === undefined) {
        v = out.pos.length / 3; ids.set(key, v);
        const e = .25, hx = (height(p.x + e, p.z) - height(p.x - e, p.z)) / (2 * e), hz = (height(p.x, p.z + e) - height(p.x, p.z - e)) / (2 * e);
        const l = Math.hypot(hx, 1, hz);
        out.pos.push(p.x, edgeH?.(p.x, p.z) ?? height(p.x, p.z), p.z); out.nrm.push(-hx / l, 1 / l, -hz / l); // (on a join: the neighbour's edge)
      }
      return v;
    };
    const x0 = Math.floor(Math.min(...xs) / cell) * cell, z0 = Math.floor(Math.min(...zs) / cell) * cell;
    for (let x = x0; x < Math.max(...xs); x += cell) for (let z = z0; z < Math.max(...zs); z += cell) {
      const piece = D.clipToRect(ccw, x, z, x + cell, z + cell);
      if (piece.length < 3) continue;
      const tris = D.earClip(piece);
      for (let t = 0; t < tris.length; t += 3) {
        const a = piece[tris[t]], b = piece[tris[t + 1]], c = piece[tris[t + 2]];
        const area = Math.abs((b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z)) / 2;
        const long = Math.max(Math.hypot(b.x - a.x, b.z - a.z), Math.hypot(c.x - b.x, c.z - b.z), Math.hypot(a.x - c.x, a.z - c.z));
        if (area < 1e-8 || 2 * area / long < 1e-5) continue; // only degenerate ones: a dropped sliver is a crack a wheel falls through
        // facing up whatever the clipped piece's winding: the y of the normal depends only on the plan
        if ((b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z) > 0) out.idx.push(vid(a), vid(b), vid(c));
        else out.idx.push(vid(a), vid(c), vid(b));
      }
    }
    return out;
  }
  // Exact plan partitions ({x, z} rings, convex pieces): a site surface minus the city's blocks, so no two tops share any
  // footprint (sampling a join can miss a sliver; polygons cannot). Shoelace sign: > 0 counter-clockwise in (x, z).
  const area2 = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j].x * r[i].z - r[i].x * r[j].z; return a / 2; };
  function halfplane(poly, a, b, keep) { // the part of a convex polygon with keep · cross(b − a, p − a) ≥ 0
    const out = [], side = (p) => keep * ((b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x));
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length], sp = side(p), sq = side(q);
      if (sp >= 0) out.push(p);
      if ((sp >= 0) !== (sq >= 0)) { const t = sp / (sp - sq); out.push({ x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t }); }
    }
    return out.length >= 3 ? out : [];
  }
  function triangles(ring) {
    const D = city.Drape, ccw = D.signedArea(ring) < 0 ? ring : ring.slice().reverse(), ids = D.earClip(ccw), out = [];
    for (let i = 0; i < ids.length; i += 3) out.push([ccw[ids[i]], ccw[ids[i + 1]], ccw[ids[i + 2]]].map(p => ({ x: p.x, z: p.z })));
    return out;
  }
  function overlapArea(piece, tri) { // area of a convex piece inside a triangle
    const o = Math.sign(area2(tri));
    let q = piece;
    for (let i = 0; i < 3 && q.length; i++) q = halfplane(q, tri[i], tri[(i + 1) % 3], o);
    return q.length ? Math.abs(area2(q)) : 0;
  }
  function subtractTriangle(pieces, tri) { // convex pieces minus one triangle, as convex pieces
    const o = Math.sign(area2(tri)), out = [];
    const tb = [Math.min(...tri.map(p => p.x)), Math.max(...tri.map(p => p.x)), Math.min(...tri.map(p => p.z)), Math.max(...tri.map(p => p.z))];
    for (const A of pieces) {
      if (Math.max(...A.map(p => p.x)) <= tb[0] || Math.min(...A.map(p => p.x)) >= tb[1] || Math.max(...A.map(p => p.z)) <= tb[2] || Math.min(...A.map(p => p.z)) >= tb[3]
        || overlapArea(A, tri) < 1e-9) { out.push(A); continue; }
      let inside = A;
      for (let i = 0; i < 3 && inside.length; i++) {
        const piece = halfplane(inside, tri[i], tri[(i + 1) % 3], -o);
        if (piece.length && Math.abs(area2(piece)) > 1e-9) out.push(piece);
        inside = halfplane(inside, tri[i], tri[(i + 1) % 3], o);
      }
    }
    return out;
  }
  // `ring` minus every city block whose outline overlaps it (but `own`), as convex pieces
  function minusBlocks(ring, own = null) {
    let pieces = triangles(ring);
    const bx = [Math.min(...ring.map(p => p.x)), Math.max(...ring.map(p => p.x)), Math.min(...ring.map(p => p.z)), Math.max(...ring.map(p => p.z))];
    for (const b of city.BLOCKS || []) {
      if (b === own || b.maxX <= bx[0] || b.minX >= bx[1] || b.maxZ <= bx[2] || b.minZ >= bx[3]) continue;
      for (const t of triangles(b.poly)) pieces = subtractTriangle(pieces, t);
    }
    return pieces;
  }
  // The outline of a set of same-oriented convex pieces (their union) as rings: edges split at every vertex lying on
  // them, opposite pairs (interior seams) cancelled, the rest chained. Draping the rings instead of the pieces leaves
  // no seam inside a surface (a lattice sliver along a seam was narrower than the sampler resolves: a crack).
  function unionRings(pieces) {
    const q = (v) => Math.round(v * 1e6) / 1e6, key = (p) => q(p.x) + ',' + q(p.z);
    const verts = new Map();
    for (const pc of pieces) for (const p of pc) verts.set(key(p), { x: q(p.x), z: q(p.z) });
    const V = [...verts.values()], edges = new Map();
    for (const pc of pieces) for (let i = 0; i < pc.length; i++) {
      const a = verts.get(key(pc[i])), b = verts.get(key(pc[(i + 1) % pc.length]));
      const L = Math.hypot(b.x - a.x, b.z - a.z); if (L < 1e-6) continue;
      const on = [a, b];
      for (const v of V) {
        if (v === a || v === b) continue;
        const t = ((v.x - a.x) * (b.x - a.x) + (v.z - a.z) * (b.z - a.z)) / (L * L);
        if (t <= 1e-9 || t >= 1 - 1e-9) continue;
        if (Math.abs((b.x - a.x) * (v.z - a.z) - (b.z - a.z) * (v.x - a.x)) / L < 1e-5) on.push(v);
      }
      on.sort((p1, p2) => ((p1.x - a.x) * (b.x - a.x) + (p1.z - a.z) * (b.z - a.z)) - ((p2.x - a.x) * (b.x - a.x) + (p2.z - a.z) * (b.z - a.z)));
      for (let k = 0; k + 1 < on.length; k++) {
        const f = key(on[k]), t2 = key(on[k + 1]), back = t2 + '>' + f;
        if (edges.has(back)) edges.delete(back); else edges.set(f + '>' + t2, [on[k], on[k + 1]]);
      }
    }
    const next = new Map();
    for (const [, [a, b]] of edges) next.set(key(a), b);
    const rings = [], seen = new Set();
    for (const [k0] of next) {
      if (seen.has(k0)) continue;
      const ring = []; let k = k0;
      while (k !== undefined && !seen.has(k)) { seen.add(k); const p = verts.get(k); ring.push({ x: p.x, z: p.z }); k = next.has(k) ? key(next.get(k)) : undefined; }
      if (ring.length >= 3) rings.push(ring);
    }
    return rings;
  }
  city.civicPlan = { triangles, overlapArea, area2, unionRings }; // for the tests
  // a convex outline clipped by a rectangle of the frame (Sutherland–Hodgman), as {x, z} points
  function clipFrame(ring, u0, u1, d0, d1) {
    let pts = ring.map(p => ({ x: p.x, z: p.z }));
    const U = p => (p.x - CX) * TX + (p.z - CZ) * TZ, Dd = p => (p.x - CX) * NX + (p.z - CZ) * NZ;
    for (const [f, lim, keepAbove] of [[U, u0, true], [U, u1, false], [Dd, d0, true], [Dd, d1, false]]) {
      const next = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length], fa = f(a) - lim, fb = f(b) - lim;
        const ina = keepAbove ? fa >= 0 : fa <= 0, inb = keepAbove ? fb >= 0 : fb <= 0;
        if (ina) next.push(a);
        if (ina !== inb) { const t = fa / (fa - fb); next.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }); }
      }
      pts = next;
      if (pts.length < 3) return [];
    }
    return pts;
  }
  // the kerb-ramp surfaces (the block top is cut there and these are drawn and registered instead)
  const RAMP_AREAS = () => {
    if (!blocks) city.coreSiteLawns(null);
    return [[blocks.plaza, 83.5, 87.7, plazaRamps], [blocks.plaza, 204.1, 208.4, plazaRamps], [blocks.hall, 59.6, 63.8, hallRamps]]
      .filter(([b]) => b).map(([b, d0, d1, fn]) => ({ ring: clipFrame(b.poly, -6.6, 6.6, d0, d1), fn })); // past the flares (|u| 6): the page never drapes their end
  };
  city.buildCivicCenter = function (group, mats) {
    const before = new Set(group.children); // the landmarks built earlier share this group: never move them
    const { THREE, Terrain, TSL } = city, R = city.RideGeometry, Drape = city.Drape, CURB = city.CURB_H ?? .15;
    const light = city.worldTier === 'light';
    let tris = 0, draws = 0;
    const P = city.createLandmarkParts(), site = city.GEO.landmarks['San Francisco City Hall'], base = site.base;
    const top = (u, d) => Terrain.groundAt(...at(u, d)) + CURB; // the finished kerb top over the plaza and forecourt
    const W = (u, y, d) => { const [x, z] = at(u, d); return [x, y, z]; };
    const solid = { userData: {} };

    // ---- Materials: one for the whole hall (granite, glass, lead, gilding by attribute), one for the plaza. ----
    const hallMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true });
    const plazaMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .86, metalness: .04 });
    const lanternMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .5 });
    {
      const { attribute, smoothstep, normalWorld, positionWorld, vertexColor, color, vec3, mix } = TSL, U = city.cityUniforms;
      const mrv = attribute('mr', 'vec2');
      hallMat.metalnessNode = mrv.x; hallMat.roughnessNode = mrv.y;
      // Gilding, lead, the drum's interior and lit windows: a floodlit glow (as the dome had); granite: facadeFinish's
      // receiving wash for Polk (brightest low on the axis, falling off smoothly), on the vertex colour.
      const flood = attribute('emit', 'vec3').mul(normalWorld.x.mul(.45).add(.55)).mul(smoothstep(.9, 1.5, U.uInteriorGlow));
      const x = positionWorld.x.sub(CX), z = positionWorld.z.sub(CZ);
      const uu = x.mul(TX).add(z.mul(TZ)), dd = x.mul(NX).add(z.mul(NZ));
      const hgt = positionWorld.y.sub(base); // as facadeFinish's Polk branch: the giant order brightest, base and attic darker
      const lift = smoothstep(1, 10, hgt).mul(smoothstep(24, 40, hgt).oneMinus().mul(.5).add(.5)).mul(.8).add(.2);
      const axis = smoothstep(4, 65, uu.abs()).oneMinus().mul(.45).add(.55);
      const depth = smoothstep(39, 54, dd.abs()).mul(.56).add(.44);
      const facing = normalWorld.x.mul(NX).add(normalWorld.z.mul(NZ)).abs().mul(.8).add(.12).sub(normalWorld.y.mul(.22)).max(.08);
      const night = smoothstep(1.15, 1.6, U.uInteriorGlow);
      // as facadeFinish's Polk wash: walls (`wash` ≤ .2, the shell's own weight) neutral and weak, trim (`wash` > 1) warm
      const w = attribute('wash', 'float'), tint = mix(color(0xdcdcda), color(0xf2e4cc), smoothstep(.3, 1, w));
      const wash = vertexColor().rgb.mul(tint).mul(lift).mul(axis).mul(depth).mul(facing).mul(night).mul(w).mul(1.7);
      hallMat.emissiveNode = flood.add(wash);
      // the relief's plain walls (`wash` .1–.3: granite, shadow bands) darken with the shell at night, to 42 % by
      // midnight: dark recesses between the lit trim and the lit windows (C1, C2); trim, glass, lead and gilding keep theirs
      const wall = smoothstep(.05, .15, w).mul(smoothstep(.3, 1, w).oneMinus());
      hallMat.colorNode = vec3(1, 1, 1).mul(wall.mul(night).mul(-.58).add(1));
      lanternMat.emissiveNode = vec3(1, .78, .5).mul(smoothstep(.7, 1.45, U.uInteriorGlow)).mul(2.2);
    }
    const hallFar = Batch(true), hallNear = Batch(true), plaza = Batch(), flat = Batch(), shade = Batch(), lanterns = Batch();

    // ---- Styles ----
    // Light grey granite, warm in sun (092, 093, C3); the dome blue-grey lead with gilded ribs; glass dark blue-grey.
    const GRANITE = { c: 0xa29d93, w: .2 }, TRIM = { c: 0xb0aa9e, w: 1.3 }, JOINT = { c: 0x77726a, w: 1 },
      WARM = { c: 0xaaa190, w: 1 }, SHADOW = { c: 0x6d6961, w: .12 },
      BRONZE = { c: 0x5b4a34, m: .55, r: .4, e: 0xffd9a0, s: .1 },
      GILD = { c: 0xc9a04e, e: 0xffca6d, s: .73, m: .6, r: .42 },
      LEAD = { c: 0x6f7c8a, e: 0x7e97b4, s: .24, m: .35, r: .55 },
      DRUM = { c: 0xa9a49a, e: 0xffd9a8, s: .43, m: .03, r: .7 },
      DRUM_IN = { c: 0x57504a, e: 0xffdfad, s: .65, m: .1, r: .68 },
      LANTERN = { c: 0x8e8272, e: 0xffe7ba, s: 1.25, m: .12, r: .68 },
      DARK = { c: 0x4b5967, m: .3, r: .24 },
      LIT = [0xffc46e, 0xf4ad5a, 0xffd690].map((e, i) => ({ c: 0x2e2b27, e, s: .6 + .12 * i, m: .16, r: .3 })); // lit rooms: amber on dark glass
    function glass(seed) {
      const h = Math.imul(seed * 2654435761 + 1, 0x45d9f3b) >>> 0, k = (h ^ (h >>> 16)) >>> 0;
      return k % 3 === 0 ? LIT[(k >>> 8) % 3] : DARK;
    }

    // ---- Geometry helpers (frame coordinates) ----
    const UNIT = new THREE.BoxGeometry(1, 1, 1);
    // An axis-aligned box in the frame (u across, d along); `body` registers its solid and top.
    function box(B, u0, u1, y0, y1, d0, d1, s, body = false) {
      const w = u1 - u0, h = y1 - y0, dp = d1 - d0;
      if (w <= 0 || h <= 0 || dp <= 0) return;
      const [x, y, z] = W((u0 + u1) / 2, (y0 + y1) / 2, (d0 + d1) / 2);
      const contact = body ? { bodies: [{ centre: { x, y, z }, halfExtents: { x: w / 2, y: h / 2, z: dp / 2 }, rotationY: ANG }] } : false;
      B.geometry(P.body(solid, UNIT, P.at(x, y, z, ANG, w, h, dp), contact), s);
    }
    function lathe(B, pts, u, y, d, n, s, body = false) {
      const [x, , z] = W(u, 0, d);
      const g = new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(Math.max(0, r), h)), n);
      B.geometry(P.body(solid, g, P.at(x, y, z), body ? { sides: { sliceHeight: .5, maxSlices: 32 } } : false), s);
    }
    function beam(B, p0, p1, a, b, s, contact = false) {
      const X = new THREE.Vector3(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]), len = X.length();
      if (len < 1e-4) return;
      X.multiplyScalar(1 / len);
      const Z = new THREE.Vector3().crossVectors(X, Math.abs(X.y) > .95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
      const Y = new THREE.Vector3().crossVectors(Z, X);
      const m = new THREE.Matrix4().makeBasis(X.multiplyScalar(len), Y.multiplyScalar(a), Z.multiplyScalar(b));
      m.setPosition((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2);
      // contact: the member's own slanted volume in thin slices (legs a wheel can meet), no top
      B.geometry(P.body(solid, UNIT, m, contact ? { tops: false, sides: { sliceHeight: .25, maxSlices: 16 } } : false), s);
    }
    function prismBody(ring, y0, y1) { R?.addPrism(ring.map(([x, z]) => ({ x, z })), y0, y1); }
    // the plaza's props cast through a few-triangle stand-in each (sun cameras only), as sf-gg-woodland.js does
    function proxy(x, y0, z, w, h, d, yaw = ANG) { shade.geometry(P.body(solid, UNIT, P.at(x, y0 + h / 2, z, yaw, w, h, d), false), { c: 0 }); }
    // A Doric column standing on y0 (absolute), `h` tall to the top of its abacus.
    function column(B, u, d, y0, h, r, s) {
      const n = light ? 10 : 16, cap = r * 1.32;
      lathe(B, [[r * 1.28, 0], [r * 1.28, .32], [r * 1.12, .42], [r * 1.06, .62], [r, .72], [r * .86, h - 1.05],
        [r * .9, h - .95], [cap, h - .62], [cap, h - .36], [cap * 1.03, h - .36], [cap * 1.03, h], [0, h]], u, y0, d, n, s);
      if (!light) box(B, u - cap, u + cap, y0 + h - .36, y0 + h, d - cap, d + cap, s); // square abacus
    }

    // =========================================================================================================
    // 1. City Hall's fronts. `side` +1: Polk Street (east), −1: Van Ness Avenue (west). The mapped outline gives each
    //    face: the central pavilion (u −12.6…12.2), the wings (|u| 15.2…47.5) and the end pavilions (|u| 47.5…60).
    // =========================================================================================================
    const outline = site.parts.find(part => part.h === 30 && part.min === 0).rings[0];
    const frontOf = (side) => {
      let pav = 0, wing = Infinity, end = 0;
      for (let i = 0; i < outline.length; i += 2) {
        const x = outline[i] - CX, z = outline[i + 1] - CZ, u = x * TX + z * TZ, d = (x * NX + z * NZ) * side;
        if (d < 30) continue;
        if (Math.abs(u) < 11) pav = Math.max(pav, d);
        // the outline has corner vertices only: wings' corners at |u| ≈ 15.2–15.9 and 46.9–48.6
        if (Math.abs(u) > 15 && Math.abs(u) < 48.7) wing = Math.min(wing, d);
        if (Math.abs(u) > 46.5 && Math.abs(u) < 59) end = Math.max(end, d);
      }
      if (!(pav > 40 && wing > 40 && end > 40)) throw new Error('City Hall outline: front faces not found');
      return { pav, wing, end };
    };
    const BASE_TOP = 10, COL0 = 10.6, COL1 = 23.4, ENT1 = 26.2; // heights above site.base (estimated from 092/093, C3)
    const fronts = [];
    for (const side of [1, -1]) {
      const F = frontOf(side), sd = (d) => side * d; // sd: frame depth on this side
      // (the lowest kerb-top under the flight: the Van Ness side falls into a sunken entrance court at the face)
      let low = Infinity;
      for (let u = -13.5; u <= 13.5; u += 1.5) for (let dd0 = F.pav; dd0 <= F.pav + 10; dd0 += 1) low = Math.min(low, top(u, sd(dd0)));
      const B = hallNear, ground = Math.min(top(0, sd(F.pav + 7)), low), wf = F.wing + .12; // wing details stand on the mapped face
      // --- Entrance flight: six risers to a landing under the balcony, treads drawn only (sf-stairs convention). ---
      const RISERS = 6, GO = .42, faceD = F.pav + .6; // the rusticated slab stands 0.6 m proud of the mapped face
      const landingD = faceD + 2.4, footD = landingD + (RISERS - 1) * GO, HALF = 12.4;
      let foot = -Infinity;
      for (let u = -HALF; u <= HALF; u += 1.55) foot = Math.max(foot, top(u, sd(footD)), top(u, sd(footD + .5)));
      const rise = .15, L = foot + RISERS * rise; // landing (door sill) height
      // the riding support runs 25 cm past the bottom nosing and ends there at the forecourt's own height, point by point
      // across the flight (the forecourt falls across it: a single foot height left a 10 cm ledge at the low end)
      const RUNOUT = .25;
      fronts.push({ side, F, L, foot, footD, landingD, faceD, HALF });
      // the block top under the flight and landing is replaced by them (sf-ground.js clips it: one top per point)
      (city.civicFlightCuts ||= []).push(side > 0 ? [-HALF, HALF, F.pav, footD + RUNOUT] : [-HALF, HALF, -footD - RUNOUT, -F.pav]);
      // landing: one solid block from below the kerb top to the sill, into the three door recesses
      const dd = (a, b) => side > 0 ? [a, b] : [-b, -a];
      box(B, -HALF, HALF, ground - 1.2, L, ...dd(faceD, landingD), WARM, true);
      for (const u of [-5, 0, 5]) box(B, u - 1.6, u + 1.6, ground - 1.2, L, ...dd(F.pav, faceD), WARM, true);
      // treads: tread k's top at foot + k·rise, its nose at landingD + (RISERS − k)·GO … drawn only
      for (let k = 1; k < RISERS; k++) {
        const d0 = landingD + (RISERS - 1 - k) * GO, d1 = d0 + GO;
        box(B, -HALF, HALF, ground - 1.2, foot + k * rise, ...dd(d0, d1), k % 2 ? TRIM : WARM, false);
        box(B, -HALF, HALF, foot + k * rise - .012, foot + k * rise + .004, ...dd(d1 - .05, d1 + .015), JOINT, false); // nosing
      }
      // smooth support along the nosing line, foot (kerb top) to the landing edge; the landing owns its own top
      if (R) {
        const N = 16, pos = [], idx = [], dFoot = footD + RUNOUT;
        for (let k = 0; k <= N; k++) {
          const u = -HALF + 2 * HALF * k / N;
          pos.push(...W(u, top(u, sd(dFoot)), sd(dFoot)), ...W(u, L, sd(landingD)));
          if (k) { const a0 = 2 * k - 2, b0 = a0 + 1, a1 = a0 + 2, b1 = a0 + 3; idx.push(...(side > 0 ? [a0, b1, a1, a0, b0, b1] : [a0, a1, b1, a0, b1, b0])); }
        }
        R.addTriangles(pos, idx, 'pavement', { source: 'hill-incline', replacesTerrain: true });
      }
      // cheek walls with a lantern standard at each foot
      for (const s of [-1, 1]) {
        const u0 = s > 0 ? HALF : -HALF - 1.1, u1 = s > 0 ? HALF + 1.1 : -HALF;
        for (let k = 0; k < RISERS; k++) {
          const d0 = landingD + (RISERS - 1 - k) * GO, d1 = k === 0 ? footD + .55 : d0 + GO;
          box(B, u0, u1, ground - 1.2, foot + k * rise + .62, ...dd(k === RISERS - 1 ? faceD : d0, d1), GRANITE, true);
        }
        const lu = s * (HALF + .55), ly = foot + .62;
        box(B, lu - .45, lu + .45, ly, ly + .9, ...dd(footD - .2, footD + .5), TRIM, true); // pedestal
        const [lx, , lz] = W(lu, 0, sd(footD + .15));
        lathe(B, [[.16, 0], [.16, .5], [.09, .62], [.07, 3.4], [.13, 3.5], [.13, 3.62]], lu, ly + .9, sd(footD + .15), 8, GILD);
        for (let j = 0; j < 4; j++) {
          const a = j * Math.PI / 2 + Math.PI / 4, ox = .42 * Math.cos(a), oz = .42 * Math.sin(a);
          beam(B, [lx, ly + 4.2, lz], [lx + ox, ly + 4.45, lz + oz], .05, .05, GILD);
          const g = new THREE.SphereGeometry(.21, 10, 7);
          lanterns.geometry(P.body(solid, g, P.at(lx + ox, ly + 4.72, lz + oz), false), { c: 0xffe7bd });
        }
        lanterns.geometry(P.body(solid, new THREE.SphereGeometry(.27, 10, 7), P.at(lx, ly + 4.95, lz), false), { c: 0xffe7bd });
        city.lampPools?.add(lx, foot, lz, 5, 0xffdbac, 0, 0);
      }

      // --- Central pavilion: rusticated base with three arched doors, balcony, six columns, entablature, pediment. ---
      const y = (h) => base + h;
      const slab = (u0, u1, y0, y1) => box(B, u0, u1, y0, y1, ...dd(F.pav, faceD), GRANITE, true);
      const doors = [-5, 0, 5], DW = 1.6, DH = 5.4; // half width, door height to the arch springing
      const spring = L + DH, crown = spring + DW, slabTop = y(BASE_TOP);
      slab(-12.6, doors[0] - DW, ground - .4, slabTop);
      slab(doors[0] + DW, doors[1] - DW, ground - .4, slabTop);
      slab(doors[1] + DW, doors[2] - DW, ground - .4, slabTop);
      slab(doors[2] + DW, 12.2, ground - .4, slabTop);
      for (const u of doors) {
        slab(u - DW, u + DW, crown + .55, slabTop);
        // The arch: the opening's square head (half width DW, up to crown + 0.55) is filled outside a semicircle of
        // radius DW: each segment's quad from the arc out to the square along its rays, plus a corner triangle where
        // the square turns. Front face on the slab's face, the soffit back to the door, the lunette's gilded grille.
        const n = light ? 6 : 12, Hq = DW + .55;
        const p = (a, r, dpt) => W(u + r * Math.cos(a), spring + r * Math.sin(a), sd(dpt));
        const toSquare = (a) => { const c = Math.cos(a), s2 = Math.sin(a); return Math.min(Math.abs(c) > 1e-6 ? DW / Math.abs(c) : Infinity, Hq / s2); };
        // a loop counter-clockwise in (u, y) faces −d: east faces (side +1) take it reversed
        const face = (a, b, c, d) => side < 0 ? B.quad(a, b, c, d, GRANITE) : B.quad(d, c, b, a, GRANITE);
        const corners = [Math.atan2(Hq, DW), Math.PI - Math.atan2(Hq, DW)];
        for (let i = 0; i < n; i++) {
          const a0 = Math.PI * i / n, a1 = Math.PI * (i + 1) / n;
          const c0 = p(a0, DW, faceD), c1 = p(a1, DW, faceD);
          const o0 = p(a0, toSquare(a0), faceD), o1 = p(a1, toSquare(a1), faceD);
          face(c0, o0, o1, c1);
          for (const k of corners) if (k > a0 && k < a1) {
            const cr = W(u + (k < Math.PI / 2 ? DW : -DW), spring + Hq, sd(faceD));
            if (side < 0) B.triangle(o0, cr, o1, GRANITE); else B.triangle(o1, cr, o0, GRANITE);
          }
          { const q = [p(a0, DW, F.pav), c0, c1, p(a1, DW, F.pav)]; B.quad(...q, GRANITE); B.quad(q[3], q[2], q[1], q[0], GRANITE); } // soffit, both sides
          const g0 = p(a0, DW, F.pav + .05), g1 = p(a1, DW, F.pav + .05), gc = W(u, spring, sd(F.pav + .05));
          if (side < 0) B.triangle(gc, g0, g1, GILD); else B.triangle(gc, g1, g0, GILD);
        }
        box(B, u - .32, u + .32, crown - .15, crown + .55, ...dd(faceD, faceD + .1), TRIM, false); // keystone
        box(B, u - DW, u + DW, L, spring, ...dd(F.pav + .02, F.pav + .1), BRONZE, false); // the door leaves
        for (const s of [-1, 1]) box(B, u + s * .02 - .03, u + s * .02 + .03, L, spring, ...dd(F.pav + .1, F.pav + .14), GILD, false);
        box(B, u - DW - .05, u + DW + .05, spring - .18, spring, ...dd(F.pav + .1, F.pav + .18), GILD, false); // transom bar
      }
      // rustication: recessed joints every 0.9 m across the pavilion and the wings' base
      // (thin darker strips 12 mm proud of the face: the joints' shadow lines; between the door openings only)
      if (!light) for (let h = 0; ground + .5 + h * .9 < slabTop - .4; h++) {
        const yy = ground + .5 + h * .9;
        for (const [a, b] of [[-12.6, -6.6], [-3.4, -1.6], [1.6, 3.4], [6.6, 12.2]]) box(B, a, b, yy, yy + .06, ...dd(faceD, faceD + .012), JOINT, false);
        if (yy > crown + .6) for (const u of doors) box(B, u - DW, u + DW, yy, yy + .06, ...dd(faceD, faceD + .012), JOINT, false);
        for (const [a, b] of [[-47.5, -15.2], [15.2, 47.5]]) box(B, a, b, yy, yy + .06, ...dd(F.wing + .12, F.wing + .132), JOINT, false);
      }
      // balcony on the slab, with a balustrade
      box(B, -12.6, 12.2, slabTop, y(BASE_TOP + .55), ...dd(F.pav, faceD + 2.0), TRIM, false);
      box(B, -12.8, 12.4, y(BASE_TOP + .55), y(BASE_TOP + .7), ...dd(F.pav, faceD + 2.1), GRANITE, false);
      if (!light) for (let u = -12.2; u <= 11.9; u += .55) lathe(B, [[.12, 0], [.07, .25], [.13, .5], [.08, .8], [.12, .9]], u, y(BASE_TOP + .7), sd(faceD + 1.85), 6, TRIM);
      box(B, -12.6, 12.2, y(BASE_TOP + 1.6), y(BASE_TOP + 1.78), ...dd(faceD + 1.65, faceD + 2.05), TRIM, false);
      // columns: paired at the ends, a pair astride the axis (092)
      for (const u of [-11.3, -8.6, -3, 3, 8.6, 11.3]) column(B, u, sd(faceD + .9), y(COL0), COL1 - COL0, .68, TRIM);
      // the pavilion wall behind the columns reads as a shaded loggia: a darker skin over the mapped face
      box(B, -12.4, 12.0, y(COL0), y(COL1), ...dd(F.pav, F.pav + .04), SHADOW, false);
      // the pavilion wall behind: tall windows between the columns, upper windows, cartouches
      for (const [u0, u1] of [[-7.3, -4.3], [-1.6, 1.6], [4.3, 7.3]]) {
        const [cxw, , czw] = W((u0 + u1) / 2, 0, sd(F.pav + .12));
        B.geometry(P.body(solid, new THREE.CylinderGeometry(1, 1, .2, light ? 10 : 16), P.at(cxw, y(20.9), czw, ANG, 1.05, 1, 1.45, Math.PI / 2), false), TRIM);
        const seed = side * 31 + u0 * 7;
        box(B, u0 - .35, u1 + .35, y(11.2), y(18.1), ...dd(F.pav, F.pav + .22), TRIM, false);
        box(B, u0, u1, y(11.5), y(17.8), ...dd(F.pav + .2, F.pav + .26), glass(seed), false);
        box(B, u0 - .5, u1 + .5, y(18.1), y(18.6), ...dd(F.pav, F.pav + .35), TRIM, false); // hood
      }
      // entablature and cornice belong to the far silhouette (below); the near batch adds the architrave's line
      box(hallFar, -13.2, 12.8, y(COL1), y(ENT1), ...dd(F.pav, faceD + 2.0), GRANITE, false);
      box(hallFar, -13.6, 13.2, y(ENT1), y(ENT1 + .6), ...dd(F.pav, faceD + 2.45), TRIM, false);
      box(B, -13.2, 12.8, y(COL1 + .9), y(COL1 + 1.1), ...dd(faceD + 2.0, faceD + 2.06), JOINT, false);
      // pediment: tympanum, raking cornice and the sculpture group (the far batch keeps the silhouette)
      {
        const half = 13.4, peak = 6.2, y0 = y(ENT1 + .6), front = faceD + 1.8;
        const tri = (Bt, dFront, dBack, s) => {
          const A = W(-half, y0, sd(dFront)), Bp = W(half, y0, sd(dFront)), C = W(0, y0 + peak, sd(dFront));
          const A2 = W(-half, y0, sd(dBack)), B2 = W(half, y0, sd(dBack)), C2 = W(0, y0 + peak, sd(dBack));
          if (side > 0) { Bt.triangle(A, C, Bp, s); Bt.quad(A2, C2, C, A, s); Bt.quad(C2, B2, Bp, C, s); }
          else { Bt.triangle(A, Bp, C, s); Bt.quad(A, C, C2, A2, s); Bt.quad(C, Bp, B2, C2, s); }
        };
        tri(hallFar, front, F.pav - 2, WARM);
        for (const s of [-1, 1]) beam(hallFar, W(s * (half + .5), y0 - .05, sd(front + .35)), W(0, y0 + peak + .35, sd(front + .35)), .62, .9, TRIM);
        for (const s of [-1, 1]) for (let j = 0; j < 5; j++) {
          const u = s * (2.1 + j * 2.25), h = (peak - .5) * (1 - j / 5.4);
          const g1 = new THREE.IcosahedronGeometry(1, 1), [fx, , fz] = W(u, 0, sd(front + .25));
          B.geometry(P.body(solid, g1, P.at(fx, y0 + h * .42, fz, ANG, .66, h * .44, .32, 0, s * side * .34), false), TRIM);
          B.geometry(P.body(solid, new THREE.SphereGeometry(1, 8, 5), P.at(fx - s * .2, y0 + h * .88, fz, ANG, .27, .3, .24), false), TRIM);
        }
        B.geometry(P.body(solid, new THREE.SphereGeometry(1, 12, 8), P.at(...W(0, y0 + 2.1, sd(front + .25)), ANG, 1.2, 1.4, .33), false), TRIM);
      }
      // --- Wings: colonnade on the rusticated base, entablature, attic windows; end pavilions with pilasters. ---
      for (const s of [-1, 1]) {
        for (let k = 0; k < 8; k++) {
          const u = s * (17.4 + 4 * k);
          column(B, u, sd(wf + .85), y(COL0), COL1 - COL0, .56, TRIM);
          if (k < 7) {
            const uc = u + s * 2, seed = side * 97 + Math.round(uc * 3);
            box(B, uc - 1.05, uc + 1.05, y(11.4), y(17.6), ...dd(wf, wf + .1), glass(seed), false);
            box(B, uc - 1.35, uc + 1.35, y(17.6), y(18.05), ...dd(wf, wf + .3), TRIM, false);
            box(B, uc - .95, uc + .95, y(19), y(22.3), ...dd(wf, wf + .08), glass(seed + 1), false);
            box(B, uc - .8, uc + .8, y(26.6), y(28.6), ...dd(wf, wf + .08), glass(seed + 2), false); // attic
          }
        }
        for (let k = 0; k < 8; k++) { // base windows, ground and mezzanine
          const uc = s * (19.4 + 4 * k);
          if (Math.abs(uc) > 46.5) continue;
          box(B, uc - .8, uc + .8, y(3.4), y(6.4), ...dd(wf, wf + .1), glass(side * 13 + k * 7 + s), false);
          box(B, uc - .7, uc + .7, y(7.4), y(8.9), ...dd(wf, wf + .1), glass(side * 17 + k * 5 + s), false);
        }
        const [w0, w1] = s > 0 ? [15.2, 47.5] : [-47.5, -15.2];
        box(B, w0, w1, y(BASE_TOP), y(BASE_TOP + .45), ...dd(wf, wf + .6), TRIM, false); // string course
        box(B, w0, w1, y(COL1), y(25.8), ...dd(wf, wf + 1.8), GRANITE, false);
        box(B, w0, w1, y(25.8), y(26.25), ...dd(wf, wf + 2.1), TRIM, false);
        box(B, w0, w1, y(29.4), y(30.2), ...dd(wf, wf + .9), TRIM, false); // attic cornice
        // end pavilion: three pilasters, two bays of windows, a low pediment above the attic
        const e0 = s * 48, e1 = s * 59.6, face = F.end;
        for (const u of [48.6, 53.8, 59]) box(B, s * u - .55, s * u + .55, y(COL0), y(COL1), ...dd(face, face + .35), TRIM, false);
        for (const u of [51.2, 56.4]) {
          const seed = side * 41 + Math.round(u) * s;
          box(B, s * u - 1.1, s * u + 1.1, y(11.4), y(17.6), ...dd(face, face + .1), glass(seed), false);
          box(B, s * u - 1.4, s * u + 1.4, y(17.6), y(18.1), ...dd(face, face + .3), TRIM, false);
          box(B, s * u - .9, s * u + .9, y(19), y(22.3), ...dd(face, face + .08), glass(seed + 1), false);
          box(B, s * u - .8, s * u + .8, y(3.4), y(6.4), ...dd(face, face + .1), glass(seed + 2), false);
        }
        box(B, Math.min(e0, e1), Math.max(e0, e1), y(COL1), y(26.2), ...dd(face, face + .8), GRANITE, false);
        {
          const um = s * 53.8, half = 6.2, y0 = y(30.2), pk = 2.4, df = face + .5;
          const A = W(um - half, y0, sd(df)), Bp = W(um + half, y0, sd(df)), C = W(um, y0 + pk, sd(df));
          const A2 = W(um - half, y0, sd(face - 2)), B2 = W(um + half, y0, sd(face - 2)), C2 = W(um, y0 + pk, sd(face - 2));
          if (side > 0) { hallFar.triangle(A, C, Bp, WARM); hallFar.quad(A2, C2, C, A, WARM); hallFar.quad(C2, B2, Bp, C, WARM); }
          else { hallFar.triangle(A, Bp, C, WARM); hallFar.quad(A, C, C2, A2, WARM); hallFar.quad(C, Bp, B2, C2, WARM); }
        }
      }
    }

    // ---- The other faces keep the mapped outline's rhythm: base, piano nobile and attic windows, piers, cornice. ----
    for (let i = 0; i < outline.length; i += 2) {
      const j = (i + 2) % outline.length;
      const dx = outline[j] - outline[i], dz = outline[j + 1] - outline[i + 1];
      const len = Math.hypot(dx, dz);
      if (len < 8) continue;
      const x = (outline[i] + outline[j]) / 2, z = (outline[i + 1] + outline[j + 1]) / 2;
      if (Math.abs((x - CX) * NX + (z - CZ) * NZ) > 38) continue; // the two fronts are dressed above
      const turn = Math.atan2(dx, dz), side = Math.sign((x - CX) * dz - (z - CZ) * dx);
      const course = (station, yy, width, height, depth, s) => {
        const xx = x + (station * dx + side * .11 * dz) / len, zz = z + (station * dz - side * .11 * dx) / len;
        hallNear.geometry(P.body(solid, UNIT, P.at(xx, base + yy, zz, turn, depth, height, width), false), s);
      };
      course(0, 29.65, len, 1.05, 1.25, GRANITE);
      course(0, 23.5, len, .68, .91, GRANITE);
      course(0, 8.5, len, .6, .95, GRANITE);
      const bays = Math.max(1, Math.round(len / 5.2));
      for (let k = 0; k < bays; k++) {
        const t = len * ((k + .5) / bays - .5);
        course(t, 4.4, 2.3, 4.3, .48, glass(i * 103 + k * 31 + 1));
        course(t, 15.75, 2.85, 10.1, .5, glass(i * 103 + k * 31 + 617));
        course(t, 15.4, 2.9, .26, .67, GRANITE);
        course(t, 26.4, 2.5, 2.25, .5, glass(i * 103 + k * 31 + 1234));
        course(t - len / bays * .46, 15.8, .64, 14.4, 1.05, GRANITE);
        course(t, 21.1, 3.6, .5, .99, GRANITE);
      }
    }

    // ---- Drum, dome and lantern (the far silhouette): profile and proportions estimated from 092–093. ----
    {
      const seg = light ? 32 : 64, B = hallFar;
      const latheAt = (pts, y0, n, s) => lathe(B, pts, 0, y0, 0, n, s);
      latheAt([[22.2, 38], [22.2, 40.1], [20.65, 41.2], [19.75, 42.15], [19.5, 45.1], [18.9, 45.55], [18.1, 46.3],
        [17.9, 58.25], [20.05, 58.7], [20.5, 59.6], [20.4, 61.1], [19.6, 61.7]], base, seg, DRUM);
      const dome = [[19.64, 61.7], [19.55, 63.4], [18.95, 66], [17.4, 69], [15.25, 71.8], [12.45, 74.4], [8.9, 76.65], [5.2, 78.1], [4.45, 78.45]];
      latheAt(dome, base, seg, LEAD);
      const on = (a, r, h) => [CX + r * Math.cos(a), base + h, CZ + r * Math.sin(a)];
      for (let i = 0; i < 24; i++) {
        const a = i * Math.PI / 12, b = a + Math.PI / 24, [x, , z] = on(a, 18.95, 0);
        B.geometry(P.body(solid, new THREE.LatheGeometry([[.77, 0], [.83, .46], [.64, .8], [.52, 11.7], [.84, 11.97], [.88, 12.36]]
          .map(([r, h]) => new THREE.Vector2(r, h)), light ? 6 : 10), P.at(x, base + 46.27, z), false), DRUM);
        B.geometry(P.body(solid, new THREE.BoxGeometry(2.04, 8.5, .32), P.at(...on(b, 18.1, 51.8), Math.PI / 2 - b), false), DRUM_IN);
        beam(B, on(a, 20.38, 60.8), on(b, 20.42, 60.12), .23, .26, GILD);
        beam(B, on(b, 20.42, 60.12), on(a + Math.PI / 12, 20.38, 60.8), .23, .26, GILD);
        for (let j = 1; j < dome.length; j++) {
          const [r, h] = dome[j - 1], [rr, hh] = dome[j];
          beam(B, on(a, r + .07, h), on(a, rr + .07, hh), .18, .3, GILD);
        }
      }
      for (const [r, yy] of [[20.45, 60.4], [19.53, 63.4], [12.46, 74.4], [4.5, 78.45]])
        B.geometry(P.body(solid, new THREE.TorusGeometry(r, .14, 6, seg), P.at(CX, base + yy, CZ, 0, 1, 1, 1, Math.PI / 2), false), GILD);
      const cyl = (y0, r0, r1, h, n, s) => B.geometry(P.body(solid, new THREE.CylinderGeometry(r1, r0, h, n), P.at(CX, base + y0 + h / 2, CZ), false), s);
      cyl(78.39, 4.65, 4.43, .85, 32, GILD);
      cyl(79.24, 2.84, 2.84, 5.2, 24, LANTERN);
      for (let i = 0; i < 8; i++) { const [x, , z] = on(i * Math.PI / 4, 3.55, 0); B.geometry(P.body(solid, new THREE.CylinderGeometry(.35, .43, 5.2, 10), P.at(x, base + 81.84, z), false), GILD); }
      cyl(84.40, 4.16, 4.17, .12, 32, GILD);
      latheAt([[4.15, 0], [4.35, .5], [3.9, .92], [3.2, 2.05], [2.05, 3.23], [.71, 4.1], [.27, 6.18], [.04, 8.56]], base + 84.44, 32, GILD);
    }

    // =========================================================================================================
    // 2. Civic Center Plaza: granite bands round the lawns and the walk, the groves' gravel, the pollarded planes,
    //    flagpoles, lanterns with pools, benches, the playground plots. All on the block's kerb top (CURB_H).
    // =========================================================================================================
    const ground = (x, z) => Terrain.groundAt(x, z), normal = (x, z, o) => Terrain.normalAt(x, z, o);
    // Drape leaves a few near-degenerate slivers on densified edges: no plan area, an arbitrary normal. Drop them before
    // drawing and registration (their gaps are under a square millimetre); what the wheel selects is then a real facet.
    const unsliver = (out) => {
      const p = out.pos, keep = [];
      for (let i = 0; i < out.idx.length; i += 3) {
        const a = out.idx[i] * 3, b = out.idx[i + 1] * 3, c = out.idx[i + 2] * 3;
        const area = Math.abs((p[b] - p[a]) * (p[c + 2] - p[a + 2]) - (p[c] - p[a]) * (p[b + 2] - p[a + 2])) / 2;
        const long = Math.max(Math.hypot(p[b] - p[a], p[b + 2] - p[a + 2]), Math.hypot(p[c] - p[b], p[c + 2] - p[b + 2]), Math.hypot(p[a] - p[c], p[a + 2] - p[c + 2]));
        if (area > 1e-4 && 2 * area / long > .004) keep.push(out.idx[i], out.idx[i + 1], out.idx[i + 2]);
      }
      out.idx = keep;
      return out;
    };
    const strip = (u0, u1, d0, d1, lift, s, surface = 'pavement', shade = null) => {
      if (!Drape) return;
      const ring = [[u0, d0], [u1, d0], [u1, d1], [u0, d1]].map(([u, d]) => { const [x, z] = at(u, d); return { x, z }; });
      const out = { pos: [], nrm: [], idx: [] };
      gridDrape(ring, (x, z) => ground(x, z) + CURB + lift, 1.5, out);
      flat.draped(out, s, shade);
      R?.addTriangles(out.pos, out.idx, surface, { layered: true });
    };
    const BAND = { c: 0xc9c4b8 }, GRAVEL = { c: 0xa8977a }, RUBBER = { c: 0x8a8f88 }, RUBBER2 = { c: 0x8a8f88 },
      BARK = { c: 0x77715d }, KNOT = { c: 0x625b4d }, WHITE = { c: 0xe9e8e2 }, IRON = { c: 0x1f2326 },
      WOOD = { c: 0x7d6246 }, GOLD = { c: 0xc69a45 }, RED = { c: 0xb2272f }, BLUE = { c: 0x23306a }, CREAM = { c: 0xf1ede2 };
    // soft surfacing in curved patches of muted blue-grey, tan and green rubber (as the 2018 playgrounds), not a slab
    const PATCH = [0x7f8c93, 0xa99674, 0x76855f].map(c => new THREE.Color(c)), patchTmp = new THREE.Color();
    const patches = (x, y, z) => {
      const f = Math.sin(x * .23 + z * .11) + Math.sin(z * .19 - x * .07 + 1.3) * .8, g2 = Math.sin(x * .13 - z * .21 + 2.1);
      return patchTmp.copy(PATCH[f > .55 ? 1 : g2 > .35 ? 2 : 0]);
    };
    const KIND = { band: [BAND, 'pavement'], gravel: [GRAVEL, 'gravel'], rubber: [RUBBER, 'rubber', patches], rubber2: [RUBBER2, 'rubber', patches] };
    for (const [u0, u1, d0, d1, kind] of STRIPS) if (KIND[kind]) strip(u0, u1, d0, d1, .004, ...KIND[kind]);
    // the kerb ramps' own surfaces, in the sidewalk's material, over the cut block top (one top per point)
    if (Drape) {
      const ramp = { pos: [], nrm: [], idx: [] };
      for (const { ring, fn } of RAMP_AREAS()) if (ring.length >= 3) gridDrape(ring, (x, z) => ground(x, z) + CURB - fn(x, z), .75, ramp);
      R?.addTriangles(ramp.pos, ramp.idx, 'pavement', { replacesTerrain: true });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(ramp.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(ramp.nrm, 3));
      g.setIndex(ramp.idx); g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, city.createSidewalkMaterial?.() ?? plazaMat);
      mesh.name = 'Civic Center kerb ramps'; mesh.receiveShadow = true; mesh.userData.detailDistance = 480;
      group.add(mesh); tris += ramp.idx.length / 3; draws++;
    }
    // Lawns: the shared lawn recipe (city.createParkLawnMaterial / parkLawnAlbedo) with the plaza's mowing stripes along
    // the axis and a worn, darker margin (C2, C3), draped flush with the granite bands round them (the kerb top under both is cut).
    const lawnPos = [], lawnNrm = [], lawnEdge = [];
    let lawnsMesh = null;
    for (const [a, b, d0, d1] of [...LAWNS, ...FOREFRONT]) for (const s of [-1, 1]) {
      if (!Drape) break;
      const u0 = s > 0 ? a : -b, u1 = s > 0 ? b : -a;
      const ring = [[u0, d0], [u1, d0], [u1, d1], [u0, d1]].map(([u, d]) => { const [x, z] = at(u, d); return { x, z }; });
      const out = { pos: [], nrm: [], idx: [] };
      // the bands' own lattice and height (the block top is cut under both): every shared edge has the same vertices
      gridDrape(ring, (x, z) => ground(x, z) + CURB + .004, 1.5, out);
      R?.addTriangles(out.pos, out.idx, 'grass', { replacesTerrain: true });
      for (const i of out.idx) {
        const x = out.pos[i * 3], z = out.pos[i * 3 + 2], uu = (x - CX) * TX + (z - CZ) * TZ, dd = (x - CX) * NX + (z - CZ) * NZ;
        const e = Math.min(uu - u0, u1 - uu, dd - d0, d1 - dd);
        lawnPos.push(x, out.pos[i * 3 + 1], z); lawnNrm.push(out.nrm[i * 3], out.nrm[i * 3 + 1], out.nrm[i * 3 + 2]);
        lawnEdge.push(.66 + .34 * Math.min(1, Math.max(0, e / 2.0)) ** .7); // a worn, browner margin
      }
    }

    // --- pollarded London planes: a short trunk, a knuckled head of stubby limbs, a boxed, clipped leaf mass ---
    // Pollarded London planes in leaf (C3, C4, 093). One instanced tree: a pale, mottled trunk to a knuckle at about
    // 2.8 m, six arms that elbow out and up with knobs and short shoots, a head of leafy lobes round them (lumpy, lit
    // from below, sky between neighbouring heads) under a thin clipped cap. The caps of a row nearly touch, so from
    // above each grove is still a dark band; from the walk the canopy is broken. Light gets a coarser template.
    const hash = (a, b) => { const h = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return h - Math.floor(h); };
    const template = (() => {
      const T = Batch(), H = 2.8, sides = light ? 6 : 8, tmp = new THREE.Color();
      const bark = [0xb9b199, 0x989480, 0xaa9f86, 0x86826e].map(c => new THREE.Color(c));
      const mottle = (x, y, z) => tmp.copy(bark[Math.floor(hash(Math.round(x * 9 + y * 3), Math.round(z * 9 - y * 2)) * 3.999)]);
      const rings = [[.26, 0], [.18, .5], [.16, 1.6], [.15, H]].map(([r, y]) => Array.from({ length: sides }, (_, k) =>
        [r * Math.cos(k * 2 * Math.PI / sides), y, r * Math.sin(k * 2 * Math.PI / sides)]));
      for (let j = 1; j < rings.length; j++) for (let k = 0; k < sides; k++) {
        const a = rings[j - 1][k], b = rings[j - 1][(k + 1) % sides], c = rings[j][(k + 1) % sides], e = rings[j][k];
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...e, ...c, ...a, ...c, ...b], 3)); g.computeVertexNormals();
        T.geometry(g, { c: 0xbdb196 }, mottle);
      }
      T.geometry(P.body(solid, new THREE.IcosahedronGeometry(.3, 0), P.at(0, H + .1, 0, 0, 1.1, .8, 1.1), false), { c: 0x9e957f }, mottle);
      const arms = light ? 4 : 6, tips = [];
      for (let k = 0; k < arms; k++) {
        const a = k * 2 * Math.PI / arms + .3, c = Math.cos(a), sn = Math.sin(a), up = .15 * (k % 2);
        const elbow = [.62 * c, H + .5 + up, .62 * sn], tip = [1.25 * c, H + 1.05 + up, 1.25 * sn];
        beam(T, [0, H + .1, 0], elbow, .1, .1, { c: 0xa49d86 });
        beam(T, elbow, tip, .075, .075, { c: 0xa49d86 });
        T.geometry(P.body(solid, new THREE.OctahedronGeometry(.13, 0), P.at(...elbow), false), { c: 0x8e8672 });
        T.geometry(P.body(solid, new THREE.OctahedronGeometry(.15, 0), P.at(...tip), false), { c: 0x8e8672 });
        if (!light && k % 2 === 0) for (const o of [-.35, .35]) beam(T, tip, [tip[0] + .25 * Math.cos(a + o), tip[1] + .55, tip[2] + .25 * Math.sin(a + o)], .035, .035, { c: 0x8f8a66 });
        tips.push(tip);
      }
      // leafy lobes: lumpy, smooth-normalled, lighter and more varied underneath than on top
      const lobe = (detail) => {
        const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = 1 + .12 * Math.sin(x * 6.1 + y * 4.7) + .08 * Math.sin(z * 7.3 - y * 3.1);
          p.setXYZ(i, x * n, y * n, z * n); g.attributes.normal.setXYZ(i, x, y, z);
        }
        return g;
      };
      const L = lobe(light ? 0 : 1), under = new THREE.Color(0x667f47), side = new THREE.Color(0x50693a), topc = new THREE.Color(0x3a5230);
      const leaf = (x, y, z) => {
        const t = Math.max(0, Math.min(1, (y - (H + .9)) / 2.4)), w = hash(Math.round(x * 4), Math.round(z * 4 + y * 3));
        return tmp.copy(under).lerp(side, Math.min(1, t * 1.8)).lerp(topc, Math.max(0, t - .55) * 2.2).multiplyScalar(.86 + .28 * w);
      };
      const lobes = [[0, H + 1.95, 0, 1.35, 1.0, 1.45], ...tips.map(([x, y, z], k) => [x * 1.05, y + .6 + .15 * (k % 3), z * 1.12, 1.0 + .12 * (k % 2), .85, 1.1])];
      for (const [x, y, z, sx, sy, sz] of lobes) T.geometry(P.body(solid, L, P.at(x, y, z, x * 3 + z, sx, sy, sz), false), { c: 0x50693a }, leaf);
      // the thin clipped cap: flat top, bumpy sides and underside, 4.4 m along the row by 3.3 m across, inside the lobes
      const cap = new THREE.BoxGeometry(3.3, .55, 4.4, light ? 1 : 4, 1, light ? 2 : 5), cp = cap.attributes.position;
      for (let i = 0; i < cp.count; i++) {
        const x = cp.getX(i), y = cp.getY(i), z = cp.getZ(i), edge = Math.abs(x) > 1.6 || Math.abs(z) > 2.15;
        cp.setXYZ(i, x * (edge ? .97 + .05 * hash(x, z) : 1), y < 0 ? y - .25 * hash(z, x) : y + .05 * hash(x + 1, z), z);
      }
      cap.computeVertexNormals();
      // the cap sits down into the lobes (no gap between head and cap); dark, as the band seen from above
      const capShade = (x, y, z) => tmp.copy(topc).multiplyScalar(.8 + .3 * hash(Math.round(x * 3), Math.round(z * 3)));
      T.geometry(P.body(solid, cap, P.at(0, H + 2.4, 0), false), { c: 0x3a5230 }, capShade);
      return T.build();
    })();
    const groveMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .92 });
    const trees = [];
    for (const s of [-1, 1]) for (const ur of [18.5, 23.25, 28]) for (let d = GROVE_D[0] + 3; d <= GROVE_D[1] - 2.5; d += 6.6) trees.push([s * ur, d]);
    const grove = new THREE.InstancedMesh(template, groveMat, trees.length);
    {
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), v = new THREE.Vector3(), tint = new THREE.Color();
      trees.forEach(([u, d], k) => {
        const [x, z] = at(u, d), y0 = top(u, d) + .004, r = hash(x, z), sxz = .94 + .1 * r;
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), ANG + (k % 2) * Math.PI + (r - .5) * .08);
        grove.setMatrixAt(k, m.compose(v.set(x, y0, z), q, sc.set(sxz, .95 + .1 * hash(z, x), sxz)));
        grove.setColorAt(k, tint.setScalar(.9 + .2 * hash(d, u)));
        prismBody(Array.from({ length: 8 }, (_, j) => [x + .26 * sxz * Math.cos(j * Math.PI / 4), z + .26 * sxz * Math.sin(j * Math.PI / 4)]), y0 - .05, y0 + 2.9);
        proxy(x, y0 + 3.2, z, 3.8, 2.4, 5.0); proxy(x, y0, z, .3, 3.2, .3);
      });
      grove.computeBoundingSphere();
      grove.name = 'Civic Center groves'; grove.castShadow = false; grove.receiveShadow = true;
      grove.userData.detailDistance = 480;
      group.add(grove);
    }
    // --- flagpoles along the walk and lanterns between them (C3, 093) ---
    // Plain flags of simple invented designs (no real nation's, organisation's or brand's flag): bicolours, tricolours,
    // a band on a field, a quartered field; muted cloth colours. Double sided, with a gentle wave.
    const CLOTH = [0x2f4f7a, 0xb8463a, 0xe8e2d0, 0x3f6b4a, 0xd8a840, 0x6a3f63, 0x2b6f78, 0xc9733a].map(c => ({ c }));
    const flag = (x, yTop, z, seed) => {
      const pick = (k) => CLOTH[(seed * 5 + k * 3) % CLOTH.length], design = seed % 4, n = 6, rows = 4, w = 2.4, h = 1.5;
      const [A, Bc, Cc] = [pick(0), pick(1), pick(2)];
      for (let i = 0; i < n; i++) for (let j = 0; j < rows; j++) {
        const v = (t, q) => { const wave = Math.sin(t * 5 + seed) * .16 * t; return [x + NX * (.1 + w * t) + TX * wave, yTop - .25 - h * q, z + NZ * (.1 + w * t) + TZ * wave]; };
        const t0 = i / n, t1 = (i + 1) / n, q0 = j / rows, q1 = (j + 1) / rows, tm = (t0 + t1) / 2, qm = (q0 + q1) / 2;
        const st = design === 0 ? (qm < .5 ? A : Bc) : design === 1 ? (tm < 1 / 3 ? A : tm < 2 / 3 ? Bc : Cc)
          : design === 2 ? (qm > .37 && qm < .63 ? Bc : A) : ((tm < .5) === (qm < .5) ? A : Cc);
        const a = v(t0, q0), b = v(t1, q0), c = v(t1, q1), d = v(t0, q1);
        plaza.quad(a, b, c, d, st); plaza.quad(d, c, b, a, st);
      }
    };
    let fi = 0;
    for (const s of [-1, 1]) for (let d = 97; d <= 199; d += 12.75) {
      const u = s * (WALK - 1.1), [x, z] = at(u, d), y0 = top(u, d), h = 14.5;
      plaza.geometry(P.body(solid, new THREE.CylinderGeometry(.075, .13, h, 8), P.at(x, y0 + h / 2, z), false), WHITE);
      plaza.geometry(P.body(solid, new THREE.CylinderGeometry(.3, .34, .35, 8), P.at(x, y0 + .175, z), false), BAND);
      plaza.geometry(P.body(solid, new THREE.SphereGeometry(.16, 8, 5), P.at(x, y0 + h + .1, z), false), GOLD);
      prismBody(Array.from({ length: 8 }, (_, k) => [x + .34 * Math.cos(k * Math.PI / 4), z + .34 * Math.sin(k * Math.PI / 4)]), y0, y0 + .35);
      prismBody(Array.from({ length: 8 }, (_, k) => [x + .13 * Math.cos(k * Math.PI / 4), z + .13 * Math.sin(k * Math.PI / 4)]), y0, y0 + h);
      flag(x, y0 + h, z, fi++);
      proxy(x, y0, z, .2, h, .2);
    }
    // lanterns: black octagonal posts with a glazed lantern (C3), at the grove's walk edge, between the flagpoles
    const lantern = (u, d) => {
      const [x, z] = at(u, d), y0 = top(u, d);
      const prof = [[.2, 0], [.2, .3], [.13, .45], [.1, 1.0], [.075, 3.3], [.13, 3.42], [.13, 3.52]];
      plaza.geometry(P.body(solid, new THREE.LatheGeometry(prof.map(([r, h]) => new THREE.Vector2(r, h)), 8), P.at(x, y0, z), false), IRON);
      // lantern: tapered glazed body, iron cap and finial
      lanterns.geometry(P.body(solid, new THREE.CylinderGeometry(.24, .15, .62, 8), P.at(x, y0 + 3.85, z), false), { c: 0xfff0d2 });
      (city.civicLanternSpots ||= []).push([x, y0 + 3.85, z, .48, .62]); // (the far level's glass)
      plaza.geometry(P.body(solid, new THREE.CylinderGeometry(.06, .3, .28, 8), P.at(x, y0 + 4.3, z), false), IRON);
      plaza.geometry(P.body(solid, new THREE.CylinderGeometry(.02, .05, .3, 6), P.at(x, y0 + 4.58, z), false), IRON);
      for (let k = 0; k < 4; k++) {
        const a = k * Math.PI / 2 + Math.PI / 8;
        beam(plaza, [x + .24 * Math.cos(a), y0 + 4.16, z + .24 * Math.sin(a)], [x + .15 * Math.cos(a), y0 + 3.54, z + .15 * Math.sin(a)], .03, .03, IRON);
      }
      prismBody(Array.from({ length: 8 }, (_, k) => [x + .2 * Math.cos(k * Math.PI / 4), z + .2 * Math.sin(k * Math.PI / 4)]), y0, y0 + 3.52);
      proxy(x, y0, z, .3, 4.5, .3);
      const e = .5, gx = (top(u + e, d) - top(u - e, d)) / (2 * e), gd = (top(u, d + e) - top(u, d - e)) / (2 * e);
      city.lampPools?.add(x, y0, z, 4.5, 0xffdbac, gx * TX + gd * NX, gx * TZ + gd * NZ);
    };
    for (const s of [-1, 1]) {
      for (let d = 103.4; d <= 195; d += 12.75) lantern(s * (WALK + 1.6), d);
      for (const u of [36, 58, 80]) { lantern(s * u, 136.1); lantern(s * u, 91.9); } // at the lawn edges: walks stay clear
    }
    // benches under the groves' edge, facing the walk, between lanterns
    for (const s of [-1, 1]) for (let d = 110; d <= 190; d += 12.75) {
      const u = s * (WALK + 2.4), [x, z] = at(u, d), y0 = top(u, d);
      const face = s; // backs to the grove
      const parts = [[-.9, .9, .42, .47, 0, .46, WOOD], [-.9, .9, .47, 1.0, .44, .5, WOOD], [-.85, -.75, 0, .42, .05, .42, IRON], [.75, .85, 0, .42, .05, .42, IRON]];
      for (const [a, b, y1, y2, c0, c1, st] of parts) {
        const ua = u + face * c0, ub = u + face * c1;
        box(plaza, Math.min(ua, ub), Math.max(ua, ub), y0 + y1, y0 + y2, d + a, d + b, st, true);
      }
    }

    // --- the two playgrounds (2018 Helen Diller playgrounds, simplified): each on a designed pad, a plane fitted to the
    //     plaza round it and passing through the gate's sill, with a granite retaining edge where the plaza falls away;
    //     bounded patches of soft surfacing under each piece of play equipment; a low iron fence with one plainly open
    //     2.2 m gate toward the walk (posts at its edges); everything seated on the pad, solids as drawn ---
    for (const s of [-1, 1]) {
      const [a, b, d0, d1] = PLAY, u0 = s > 0 ? a : -b, u1 = s > 0 ? b : -a, gateU = s > 0 ? u0 : u1, gm = (d0 + d1) / 2;
      // the pad's plane: least squares over the kerb top inside the pad (outliers: the garage's dip, discarded), then
      // shifted to meet the gate's sill exactly
      const samples = [];
      for (let u = u0 + 1; u < u1; u += 2) for (let d = d0 + 1; d < d1; d += 2) samples.push([u, d, top(u, d)]);
      const med = samples.map(q => q[2]).sort((x, y) => x - y)[samples.length >> 1];
      const keep = samples.filter(q => Math.abs(q[2] - med) < .25);
      const n = keep.length, mu = keep.reduce((t, q) => t + q[0], 0) / n, mdv = keep.reduce((t, q) => t + q[1], 0) / n, my = keep.reduce((t, q) => t + q[2], 0) / n;
      let suu = 0, sdd = 0, sud = 0, suy = 0, sdy = 0;
      for (const [u, d, y] of keep) { const U = u - mu, Dd = d - mdv, Y = y - my; suu += U * U; sdd += Dd * Dd; sud += U * Dd; suy += U * Y; sdy += Dd * Y; }
      const det = suu * sdd - sud * sud;
      const gu = (suy * sdd - sdy * sud) / det, gd = (sdy * suu - suy * sud) / det;
      const sill = top(gateU, gm) + .004, padY = (u, d) => sill + gu * (u - gateU) + gd * (d - gm);
      (city.civicPads ||= []).push({ u0, u1, d0, d1, padY, top }); // for the tests
      const PAD = { c: 0x948b78 }, EDGE = { c: 0x8c877d };
      { // the pad: two registered triangles, its retaining edge drawn round it
        const c = [[u0, d0], [u1, d0], [u1, d1], [u0, d1]].map(([u, d]) => W(u, padY(u, d), d));
        flat.quad(c[0], c[1], c[2], c[3], PAD); // (u, d) anticlockwise = facing up in the mirrored world frame
        R?.addTriangles([...c[0], ...c[1], ...c[2], ...c[3]], [0, 1, 2, 0, 2, 3], 'rubber', { replacesTerrain: true });
        for (let k = 0; k < 4; k++) {
          const [ua, da] = [[u0, d0], [u1, d0], [u1, d1], [u0, d1]][k], [ub, db] = [[u0, d0], [u1, d0], [u1, d1], [u0, d1]][(k + 1) % 4];
          const m = Math.ceil(Math.hypot(ub - ua, db - da) / 1.5);
          for (let q = 0; q < m; q++) {
            const f0 = q / m, f1 = (q + 1) / m, pa = [ua + (ub - ua) * f0, da + (db - da) * f0], pb = [ua + (ub - ua) * f1, da + (db - da) * f1];
            // the face spans the pad's edge and whatever is beside it: up to a higher plaza, down past the ground (the
            // terrain under the pad is cut, so it closes that hole too)
            const ext = (q) => [Math.max(padY(...q), top(...q)), Math.min(padY(...q), ground(...at(...q)) - .3)];
            const [ha, la] = ext(pa), [hb, lb] = ext(pb);
            const A = W(pa[0], ha, pa[1]), Bq = W(pb[0], hb, pb[1]), C = W(pb[0], lb, pb[1]), D = W(pa[0], la, pa[1]);
            flat.quad(A, Bq, C, D, EDGE); flat.quad(D, C, Bq, A, EDGE);
            // where the plaza outside falls away from the pad, the face is solid: a 0.3 m slab behind it from below the
            // low floor to the pad (no top: the pad's own edge is the riding surface; the fence above is the rail)
            const out = k === 0 ? [0, -1] : k === 1 ? [1, 0] : k === 2 ? [0, 1] : [-1, 0], o = (q, w) => [q[0] + out[0] * w, q[1] + out[1] * w];
            const lowA = top(...o(pa, .4)), lowB = top(...o(pb, .4));
            if (Math.min(padY(...pa) - lowA, padY(...pb) - lowB) > .15 || Math.max(padY(...pa) - lowA, padY(...pb) - lowB) > .3)
              prismBody([pa, pb, o(pb, .3), o(pa, .3)].map(q => at(...q)), Math.min(lowA, lowB) - .5, Math.min(padY(...pa), padY(...pb)) - .01);
          }
        }
      }
      // bounded patches of soft surfacing, 1 cm proud of the pad: [u, d, half-length u, half-length d, colour]
      const um = (u0 + u1) / 2, patch = (cu, cd, hu, hd, colour) => {
        const ring = [], N = 20;
        for (let k = 0; k < N; k++) { // a superellipse: a rounded rectangle with a clear edge
          const t = k / N * 2 * Math.PI, c = Math.cos(t), sn = Math.sin(t);
          ring.push([cu + hu * Math.sign(c) * Math.abs(c) ** .45, cd + hd * Math.sign(sn) * Math.abs(sn) ** .45]);
        }
        const pts = ring.map(([u, d]) => W(u, padY(u, d) + .01, d)), cen = W(cu, padY(cu, cd) + .01, cd);
        for (let k = 0; k < N; k++) flat.triangle(cen, pts[k], pts[(k + 1) % N], { c: colour }); // facing up (see the pad)
      };
      patch(um, gm, 5.2, 4.4, 0x6f7f88);                 // under the tower and slide
      patch(um - 5.25, gm + 6.5, 3.6, 2.4, 0x7b8a63);    // under the swings
      patch(um + s * 6, gm - 6.5, 3.2, 3.2, 0xae9a74);   // under the climbing dome
      patch(um - s * 6, gm - 5.5, 1.6, 3.4, 0x7b8a63);   // the spring riders
      patch(um + 9, gm + 6.5, 2.8, 1.4, 0x6f7f88);       // the see-saw (on the side away from the swings)
      // fence on the pad's edge: posts every ≤ 2.4 m, two rails, pickets; the gate gap 2.2 m centred on the walk side
      const posted = new Set(), post = (u, d) => { const key = u.toFixed(2) + ',' + d.toFixed(2); if (posted.has(key)) return; posted.add(key); const y0 = padY(u, d); box(plaza, u - .04, u + .04, y0, y0 + 1.1, d - .04, d + .04, IRON, true); };
      const panel = (ua, da, ub, db) => {
        const ya = padY(ua, da), yb = padY(ub, db), [x0, z0] = at(ua, da), [x1, z1] = at(ub, db), len = Math.hypot(x1 - x0, z1 - z0);
        for (const h of [.18, 1.02]) beam(plaza, [x0, ya + h, z0], [x1, yb + h, z1], .04, .04, IRON);
        const nx = -(z1 - z0) / len * .03, nz = (x1 - x0) / len * .03;
        prismBody([[x0 + nx, z0 + nz], [x1 + nx, z1 + nz], [x1 - nx, z1 - nz], [x0 - nx, z0 - nz]], Math.min(ya, yb) - .1, Math.max(ya, yb) + 1.06);
        if (!light) for (let t = .15; t < len - .05; t += .15) {
          const f = t / len, px = x0 + (x1 - x0) * f, pz = z0 + (z1 - z0) * f, py = ya + (yb - ya) * f;
          const ex = (x1 - x0) / len * .012, ez = (z1 - z0) / len * .012;
          const A = [px - ex, py + .18, pz - ez], Bq = [px + ex, py + .18, pz + ez], C = [px + ex, py + 1.02, pz + ez], D = [px - ex, py + 1.02, pz - ez];
          plaza.quad(A, Bq, C, D, IRON); plaza.quad(D, C, Bq, A, IRON);
        }
      };
      const run = (ua, da, ub, db) => { // a straight run of panels with posts at both ends
        const m = Math.max(1, Math.ceil(Math.hypot(ub - ua, db - da) / 2.4));
        for (let k = 0; k <= m; k++) post(ua + (ub - ua) * k / m, da + (db - da) * k / m);
        for (let k = 0; k < m; k++) panel(ua + (ub - ua) * k / m, da + (db - da) * k / m, ua + (ub - ua) * (k + 1) / m, da + (db - da) * (k + 1) / m);
      };
      const far = s > 0 ? u1 : u0;
      run(gateU, d0, far, d0); run(far, d0, far, d1); run(far, d1, gateU, d1);
      run(gateU, d1, gateU, gm + 1.1); run(gateU, gm - 1.1, gateU, d0); // the gate: 2.2 m between its two posts
      // play tower with a roof and a slide; swings; climbing dome; spring riders; a see-saw: each seated on the pad
      const ty = padY(um, gm);
      box(plaza, um - 1.6, um + 1.6, ty, ty + 1.5, gm - 1.6, gm + 1.6, { c: 0x5d7479 }, true);
      { const [x, z] = at(um, gm); proxy(x, ty, z, 3.8, 3.6, 3.8); }
      for (const [pu, pd] of [[-1.5, -1.5], [1.5, -1.5], [-1.5, 1.5], [1.5, 1.5]]) box(plaza, um + pu - .09, um + pu + .09, ty + 1.5, ty + 3.4, gm + pd - .09, gm + pd + .09, { c: 0xb59a62 }, true);
      box(plaza, um - 1.9, um + 1.9, ty + 3.4, ty + 3.6, gm - 1.9, gm + 1.9, { c: 0x8f5444 }, false);
      for (let k = 0; k < 6; k++) { // the slide, stepping down to the pad, its lowest piece resting on it
        const t0 = k / 6, t1 = (k + 1) / 6, ua = um + 1.6 + 3.2 * t0, ub = um + 1.6 + 3.2 * t1, yb = padY((ua + ub) / 2, gm);
        const lo = Math.max(yb, ty + 1.5 - 1.4 * t1 - .08);
        box(plaza, ua, ub, yb, Math.max(lo + .08, ty + 1.5 - 1.4 * t0), gm - .45, gm + .45, { c: 0xb9a26a }, true);
      }
      const sw = gm + 6.5, legs = [];
      for (const du of [-7.5, -3]) {
        const [x0, z0] = at(um + du, sw), yTop = padY(um + du, sw) + 2.4;
        for (const ds of [-1.3, 1.3]) { const [x1, z1] = at(um + du, sw + ds); beam(plaza, [x1, padY(um + du, sw + ds), z1], [x0, yTop, z0], .08, .08, IRON, true); }
        legs.push([x0, yTop, z0]);
      }
      beam(plaza, legs[0], legs[1], .09, .09, IRON);
      for (const f of [.3, .7]) {
        const x = legs[0][0] + (legs[1][0] - legs[0][0]) * f, z = legs[0][2] + (legs[1][2] - legs[0][2]) * f, uS = um - 7.5 + 4.5 * f, ys = padY(uS, sw);
        beam(plaza, [x, legs[0][1], z], [x, ys + .55, z], .02, .02, IRON);
        box(plaza, uS - .25, uS + .25, ys + .45, ys + .55, sw - .12, sw + .12, { c: 0x2a2a2a }, false);
      }
      { // the climbing dome: bars drawn, its octagon solid, seated on the pad
        const dc = gm - 6.5, uc2 = um + s * 6, [x0, z0] = at(uc2, dc), yb = padY(uc2, dc);
        const ico = new THREE.IcosahedronGeometry(2, 1), q = ico.attributes.position, seen = new Set();
        for (let t = 0; t < q.count; t += 3) for (let e = 0; e < 3; e++) {
          const A = t + e, Bv = t + (e + 1) % 3, ka = [q.getX(A), q.getY(A), q.getZ(A)].map(v => v.toFixed(2)).join(), kb = [q.getX(Bv), q.getY(Bv), q.getZ(Bv)].map(v => v.toFixed(2)).join();
          const key = ka < kb ? ka + kb : kb + ka;
          if (seen.has(key) || q.getY(A) < -.05 || q.getY(Bv) < -.05) continue;
          seen.add(key);
          beam(plaza, [x0 + q.getX(A), yb + q.getY(A), z0 + q.getZ(A)], [x0 + q.getX(Bv), yb + q.getY(Bv), z0 + q.getZ(Bv)], .05, .05, { c: 0x6f7f86 });
        }
        prismBody(Array.from({ length: 8 }, (_, k) => [x0 + 2 * Math.cos(k * Math.PI / 4), z0 + 2 * Math.sin(k * Math.PI / 4)]), yb - .05, yb + 2);
        proxy(x0, yb, z0, 3, 1.8, 3);
      }
      for (const dd2 of [-3.5, -1.5]) {
        const ur = um - s * 6, dr = gm + dd2 * 2.2, yr = padY(ur, dr);
        box(plaza, ur - .06, ur + .06, yr, yr + .45, dr - .06, dr + .06, IRON, true);
        box(plaza, ur - .22, ur + .22, yr + .45, yr + .8, dr - .45, dr + .45, { c: dd2 < -2 ? 0x8e6d4a : 0x5f7a6a }, true);
      }
      { // the see-saw: a pivot block and a gently tilted plank
        const uS = um + 9, dS = gm + 6.5, yS = padY(uS, dS), [x, z] = at(uS, dS);
        box(plaza, uS - .2, uS + .2, yS, yS + .45, dS - .3, dS + .3, IRON, true);
        plaza.geometry(P.body(solid, UNIT, P.at(x, yS + .5, z, ANG, 3.6, .08, .3, 0, .12), { bodies: [{ centre: { x, y: yS + .5, z }, halfExtents: { x: 1.8, y: .25, z: .15 }, rotationY: ANG }] }), { c: 0x8f5444 });
      }
      // two trees in each playground, from the game's tree kit, in the corners away from the walk
      for (const td of [d1 - 3.5, d0 + 3.5]) {
        const tu = far - s * 3.5, [tx2, tz2] = at(tu, td);
        city.landmarkTreeSites?.push({ x: tx2, y: padY(tu, td), z: tz2, species: 0, scale: .75, yaw: tu, tier: 0 });
      }
    }

    // =========================================================================================================
    // 3. UN Plaza east of Leavenworth (C5, C7, C8): the former street strip between the UN Skate Plaza court's end,
    //    the Federal block, the triangle block and Market Street becomes brick level with the sidewalks either side;
    //    kerbs only at Market and at McAllister, each with a flush ramp on the walking line. The triangle block (857)
    //    is brick too. Halprin's fountain stands in its real sunken basin (the elevation data has the pit, ~1.2 m),
    //    as a closed granite rim with tumbled slabs inside; tall bronze lamp standards line the axis.
    // =========================================================================================================
    // UN Plaza in ONE batch and one material (unMat below): stone (`wash` 0), brick (`wash` 1 selects the herringbone)
    // and the lamp globes (`emit`: their night glow); `mr` carries each part's metalness and roughness
    const unAll = Batch(true), part = (extra) => ({
      triangle: (a, b, c, st) => unAll.triangle(a, b, c, { ...st, ...extra }),
      quad: (a, b, c, d, st) => unAll.quad(a, b, c, d, { ...st, ...extra }),
      geometry: (g, st, shade) => unAll.geometry(g, { ...st, ...extra }, shade),
      draped: (o, st, shade) => unAll.draped(o, { ...st, ...extra }, shade),
      get count() { return unAll.count; },
    });
    // The standards' sun shadows: their own position-only proxy mesh, drawn in the sun's passes only (not in the plaza's
    // proxy mesh: that one would stretch 500 m to here and enter every cascade from the plaza too)
    const unShadowPos = [];
    const un = part({ w: 0, m: .04, r: .86 }), unBrick = part({ w: 1, m: 0, r: .9 }),
      unLamps = part({ w: 0, e: 0xffe5bc, s: 2.2, m: .12, r: .5 }); // emit (1, .78, .5) × 2.2 in linear, as the lanterns
    {
      const toUD = (x, z) => [(x - CX) * TX + (z - CZ) * TZ, (x - CX) * NX + (z - CZ) * NZ];
      const clamp = (v) => Math.max(0, Math.min(1, v));
      // the brick follows the ground but bridges the fountain's pit (a plane through the plaza around it)
      // (least-squares plane of the ground round the pit, u −44…−2, d 500…548 outside the basin; the bridge fades out
      // over 4 m to the true ground at the edges of its rectangle, so it meets the neighbouring tops flush)
      const plane = (u, d) => 14.399 - .0049 * (u + 22) - .0157 * (d - 524);
      // A second pit in the data (u −32…−22, d 558…570: the station stair's opening on the triangle) is paved over the
      // same way; its plane is fitted here from the ground round it (a 6 m ring outside the opening).
      const fitPlane = (u0, u1, d0, d1) => {
        const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], bv = [0, 0, 0], uc = (u0 + u1) / 2, dc = (d0 + d1) / 2;
        for (let u = u0 - 6; u <= u1 + 6; u += 1) for (let d = d0 - 6; d <= d1 + 6; d += 1) {
          if (u > u0 && u < u1 && d > d0 && d < d1) continue;
          const g = ground(...at(u, d)), r = [1, u - uc, d - dc];
          for (let i = 0; i < 3; i++) { bv[i] += r[i] * g; for (let j = 0; j < 3; j++) A[i][j] += r[i] * r[j]; }
        }
        const M = A.map((r, i) => [...r, bv[i]]);
        for (let i = 0; i < 3; i++) for (let k = i + 1; k < 3; k++) { const f = M[k][i] / M[i][i]; for (let j = i; j < 4; j++) M[k][j] -= f * M[i][j]; }
        const c = [0, 0, 0];
        for (let i = 2; i >= 0; i--) { let t = M[i][3]; for (let j = i + 1; j < 3; j++) t -= M[i][j] * c[j]; c[i] = t / M[i][i]; }
        return (u, d) => c[0] + c[1] * (u - uc) + c[2] * (d - dc);
      };
      const stair = fitPlane(-33, -21, 557, 571);
      const BRIDGES = [[plane, -40, -4, 503, 544], [stair, -38, -16, 552, 577]];
      // on the pit's north side the brick starts at block 859's sidewalk (d 505.6), whose ground already falls into
      // the pit: there the brick rises from that join (ground at d 505.6) to the plane by d 509.5, never below ground
      const joinNorth = (u) => ground(...at(u, 505.6));
      const smooth = (x, z) => {
        const g = ground(x, z), [u, d] = toUD(x, z);
        let y = g;
        for (const [pl, u0, u1, d0, d1] of BRIDGES) {
          const w = clamp((u - u0) / 4) * clamp((u1 - u) / 4) * clamp((d - d0) / 4) * clamp((d1 - d) / 4);
          // the brick is raised to the plane over the data's pit (faded out over 4 m at the rectangle's edges), and
          // lowered to it only within 2 m of the basin (the old raised fountain edge beside it): never across the
          // walks, where the plane would leave a step under the neighbouring sidewalks
          let e = pl(u, d) - .03 - g;
          if (pl === plane && d < 509.5) { const J = joinNorth(u); e = J + (pl(u, d) - .03 - J) * ease((d - 505.6) / 3.9) - g; }
          const wl = pl === plane ? clamp((u - u0) / 4) * clamp((u1 - u) / 4) * clamp((d1 - d) / 4) : w;
          if (wl > 0 && e > 0) y = Math.max(y, g + wl * e);
          e = pl(u, d) - .03 - g;
          if (e < 0 && pl === plane) {
            const lw = clamp((u + 34) / 2) * clamp((-11 - u) / 2) * clamp((d - 507.5) / 2) * clamp((541 - d) / 2);
            if (lw > 0) y = Math.min(y, g + lw * e);
          }
        }
        return y;
      };
      const KT = [-.5871, .8094], KN = [-.8094, -.5871];
      const drop = (u, d) => {
        let k = 0;
        // the court's end: down to the court within its width only (u −8.3…10.3, fading to 0 by −9.3 / 11.3); beside
        // it the brick stays at the blocks' sidewalk level and steps down to the court's asphalt margins at a kerb
        // (laterally eased out over 3 m inside the court's width, as a flare: no facet steeper than about 7%)
        if (d < 511.2) k = Math.max(k, (CURB - .008) * ease((511.2 - d) / 6) * ease((9.3 - Math.abs(u - 1)) / 3));
        const e = (u - 21.3) * KN[0] + (d - 508) * KN[1], sK = u * KT[0] + (d - 537.36) * KT[1];
        k = Math.max(k, (CURB - .012) * ease(1 - e / 3) * ease((6 - Math.abs(sK)) / 3)); // Market kerb ramp
        k = Math.max(k, (CURB - .012) * ease(1 - (u + 96.5) / 3) * ease((5.5 - Math.abs(d - 512.45)) / 3)); // McAllister
        return k;
      };
      const gB = (x, z) => { const [u, d] = toUD(x, z); return smooth(x, z) - drop(u, d); };
      const brickLevel = (u, d) => gB(...at(u, d)) + CURB;
      const ringOf = (list) => list.map(([u, d]) => { const [x, z] = at(u, d); return { x, z }; });
      const FOUNT = [[-31, 510], [-14.4, 510], [-13.6, 511.5], [-13.6, 536], [-15.2, 538.3], [-29.6, 538.3], [-31.6, 536], [-31.6, 512]];
      const fRing = ringOf(FOUNT), fc = fRing.reduce((t, p) => [t[0] + p.x / 8, t[1] + p.z / 8], [0, 0]);
      const fCut = { minX: Math.min(...fRing.map(p => p.x)), maxX: Math.max(...fRing.map(p => p.x)), minZ: Math.min(...fRing.map(p => p.z)), maxZ: Math.max(...fRing.map(p => p.z)),
        planes: fRing.map((a, j) => { const b = fRing[(j + 1) % 8], dx = a.z - b.z, dz = b.x - a.x, sg = dx * (fc[0] - a.x) + dz * (fc[1] - a.z) < 0 ? -1 : 1; return [sg * dx, 0, sg * dz, -sg * (dx * a.x + dz * a.z)]; }) };
      // drape, clip the fountain's footprint out, register and draw
      // the brick is drawn over the convex pieces of its outline left after subtracting the city's blocks (pieces); the
      // kerbs still follow the outline
      // Joins with a neighbouring block's top (sf-ground.js drapes it from its outline densified every 2 m, heights
      // ground + kerb at those points, linear between them): the brick's edge takes the same outline points and the same
      // linear heights, so the two surfaces meet at equal height; and a support-only strip ±3 mm across every join
      // (3 mm past its ends) is registered, because the sampler counts neither polygon's boundary as inside it.
      const neighbourEdges = (own, ring) => {
        const segs = [], x0 = Math.min(...ring.map(p => p.x)) - 1, x1 = Math.max(...ring.map(p => p.x)) + 1;
        const z0 = Math.min(...ring.map(p => p.z)) - 1, z1 = Math.max(...ring.map(p => p.z)) + 1;
        for (const b of city.BLOCKS || []) {
          if (b === own || b === tri || b.maxX < x0 || b.minX > x1 || b.maxZ < z0 || b.minZ > z1) continue;
          const pts = Drape.densify(b.poly, b.ramps?.length ? .65 : 2, b.boundary);
          for (let i = 0; i < pts.length; i++) {
            const a2 = pts[i], b2 = pts[(i + 1) % pts.length];
            segs.push([a2.x, a2.z, ground(a2.x, a2.z) + CURB, b2.x, b2.z, ground(b2.x, b2.z) + CURB]);
          }
        }
        return segs;
      };
      const onSeg = ([ax, az, , bx, bz], x, z) => {
        const lx = bx - ax, lz = bz - az, L2 = lx * lx + lz * lz, t = ((x - ax) * lx + (z - az) * lz) / L2;
        if (t < -1e-9 || t > 1 + 1e-9) return -1;
        return Math.abs(lx * (z - az) - lz * (x - ax)) / Math.sqrt(L2) < 2e-5 ? t : -1;
      };
      const joinEdges = (ring, segs) => { // the ring with every neighbour outline point on its edges inserted
        const out2 = [];
        for (let i = 0; i < ring.length; i++) {
          const a2 = ring[i], b2 = ring[(i + 1) % ring.length], ins = [];
          for (const sg of segs) for (const [x, z] of [[sg[0], sg[1]], [sg[3], sg[4]]]) {
            const t = onSeg([a2.x, a2.z, 0, b2.x, b2.z], x, z);
            if (t > 1e-6 && t < 1 - 1e-6) ins.push([t, x, z]);
          }
          out2.push(a2);
          ins.sort((p1, p2) => p1[0] - p2[0]).forEach(([, x, z], k) => { if (!k || x !== ins[k - 1][1] || z !== ins[k - 1][2]) out2.push({ x, z }); });
        }
        return out2;
      };
      const inRing = (ring, x, z) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const p1 = ring[i], p2 = ring[j];
        if ((p1.z > z) !== (p2.z > z) && x < (p2.x - p1.x) * (z - p1.z) / (p2.z - p1.z) + p1.x) c = !c; } return c; };
      const brickRings = [];
      const paveRing = (ring, groundFn, kerbs, pieces, own = null) => {
        if (!Drape) return;
        const out = { pos: [], nrm: [], idx: [] }, dense = Drape.densify(ring, kerbs ? .5 : 2, kerbs);
        const segs = neighbourEdges(own, ring), H = (x, z) => groundFn(x, z) + CURB;
        const edgeH = (x, z) => { for (const sg of segs) { const t = onSeg(sg, x, z); if (t >= 0) return sg[2] + (sg[5] - sg[2]) * t; } return undefined; };
        const strips = { pos: [], idx: [] };
        for (const r0 of unionRings(pieces)) {
          const ring2 = joinEdges(r0, segs);
          gridDrape(ring2, H, 1.5, out, edgeH);
          brickRings.push(ring2);
          for (let i = 0; i < ring2.length; i++) {
            const a2 = ring2[i], b2 = ring2[(i + 1) % ring2.length], L = Math.hypot(b2.x - a2.x, b2.z - a2.z);
            if (L < 1e-6) continue;
            const tx = (b2.x - a2.x) / L, tz = (b2.z - a2.z) / L, mx = (a2.x + b2.x) / 2, mz = (a2.z + b2.z) / 2;
            const ox = inRing(ring2, mx - tz * .02, mz + tx * .02) ? tz : -tz, oz = inRing(ring2, mx - tz * .02, mz + tx * .02) ? -tx : tx; // outward
            const qx = mx + ox * .02, qz = mz + oz * .02;
            if (!city.blockAt?.(qx, qz) && !brickRings.some(r => r !== ring2 && inRing(r, qx, qz)) && !(tri && inRing(tri.poly, qx, qz))) continue; // a kerb: no join
            (city.civicJoins ||= []).push([a2.x, a2.z, b2.x, b2.z, ox, oz]); // for the tests
            const e = .003, m = Math.max(1, Math.ceil(L / .5)), hAt = (x, z) => edgeH(x, z) ?? H(x, z);
            for (let q = 0; q < m; q++) { // the strip in pieces of at most 0.5 m, at the edge's own heights
            const a3 = { x: a2.x + (b2.x - a2.x) * q / m, z: a2.z + (b2.z - a2.z) * q / m }, b3 = { x: a2.x + (b2.x - a2.x) * (q + 1) / m, z: a2.z + (b2.z - a2.z) * (q + 1) / m };
            const ha = hAt(a3.x, a3.z), hb = hAt(b3.x, b3.z);
            if (inRing(fRing, (a3.x + b3.x) / 2, (a3.z + b3.z) / 2) || inRing(fRing, a3.x, a3.z) && inRing(fRing, b3.x, b3.z)) continue; // the basin: no brick
            // two strips, ends extended unequally: each quad's diagonal crosses the edge at its own centre, so a point of
            // the edge on one strip's diagonal is strictly inside the other
            for (const [ea, eb] of [[e, e], [e, 4 * e]]) {
              const base = strips.pos.length / 3;
              for (const [px, pz, h] of [[a3.x - tx * ea - ox * e, a3.z - tz * ea - oz * e, ha], [b3.x + tx * eb - ox * e, b3.z + tz * eb - oz * e, hb],
                [b3.x + tx * eb + ox * e, b3.z + tz * eb + oz * e, hb], [a3.x - tx * ea + ox * e, a3.z - tz * ea + oz * e, ha]]) strips.pos.push(px, h, pz);
              const P = (k) => [strips.pos[(base + k) * 3], strips.pos[(base + k) * 3 + 2]];
              const [A, B2, C] = [P(0), P(1), P(2)], up = (B2[1] - A[1]) * (C[0] - A[0]) - (B2[0] - A[0]) * (C[1] - A[1]) > 0;
              strips.idx.push(...(up ? [base, base + 1, base + 2, base, base + 2, base + 3] : [base, base + 2, base + 1, base, base + 3, base + 2]));
            }
            }
          }
        }
        if (strips.idx.length) R?.addTriangles(strips.pos, strips.idx, 'pavement', { replacesTerrain: true, merge: false, source: 'civic-join-strip' });
        (city.civicJoinStrips ||= []).push(strips);
        if (city.clipTerrainFace) {
          const buffer = array => ({ array, get length() { return array.length; }, push(...v) { array.push(...v); } });
          const pos = buffer(out.pos), nrm = buffer(out.nrm), idx = [];
          for (let i = 0; i < out.idx.length; i += 3) city.clipTerrainFace(out.idx[i], out.idx[i + 1], out.idx[i + 2], [fCut], pos, nrm, idx, true);
          out.idx = idx; unsliver(out);
        }
        // (merge: false: the registry's coplanar merge can join a lattice sliver and its neighbour into a concave quad,
        //  which left millimetre cracks a wheel fell through along the seams)
        R?.addTriangles(out.pos, out.idx, 'pavement', { replacesTerrain: true, merge: false });
        unBrick.draped(out, { c: 0xffffff });
        if (kerbs) { const wall = { pos: [], nrm: [], idx: [] }; Drape.wall(dense, groundFn, -.3, CURB, wall); un.draped(wall, { c: 0xa29c90 }); }
      };
      // kerbs: the court's two asphalt margins (and the corner past the Federal block), Market, McAllister; the corner
      // on block 881 follows that block's own outline so no asphalt sliver is left between them
      const tri = blocks?.un ?? city.blockAt?.(...at(-50, 545));
      const streetPieces = minusBlocks(ringOf(UNQ)), triPieces = tri ? minusBlocks(tri.poly, tri) : [];
      city.civicUnPieces = { street: streetPieces, triangle: triPieces, triangleBlock: tri };
      paveRing(ringOf(UNQ), gB, new Set([0, 1, 2, 8, 15, 18]), streetPieces);
      if (tri) paveRing(tri.poly.map(p => ({ x: p.x, z: p.z })), gB, null, triPieces, tri); // (gB: the Market ramp eases across the join)
      city.civicUnRings = brickRings; // for the tests
      // the fountain (Halprin, C7, C8), dry and shallow: exactly what is drawn is solid and rideable. A coping 26 cm over
      // the brick (solid, a riding top); dark beds 28 cm below its top (a registered floor, about the brick's level);
      // granite slabs standing on the beds (each a solid box with a riding top, nothing under them), the low ones in
      // 14 cm steps; three step slabs against the inner face (east, south, north) so a rider who drops in can climb out
      // in two 14 cm steps; a few tall masses as the sculpture. No exclusion beyond the drawn stone.
      const inset = FOUNT.map(([u, d]) => [u + (u < -22 ? .55 : -.55), d + (d < 524 ? .55 : -.55)]);
      const COPE = .26, BED = COPE - .28; // above the brick at that point
      const STONE = { c: 0xb3a993 }, CAP = { c: 0xc4baa3 }, INNER = { c: 0x55514a };
      const P0 = (q, y) => W(q[0], y, q[1]);
      const out = (q, k) => [q[0] + (q[0] < -22 ? -k : k) * (Math.abs(q[0] + 22) > 7.5 ? 1 : 0), q[1] + (q[1] < 524 ? -k : k) * (Math.abs(q[1] - 524) > 12 ? 1 : 0)];
      const copeTop = { pos: [], idx: [] };
      for (let i = 0; i < 8; i++) {
        const [ua, da] = FOUNT[i], [ub, db] = FOUNT[(i + 1) % 8], [ia, ja] = inset[i], [ib, jb] = inset[(i + 1) % 8];
        const n = Math.max(1, Math.round(Math.hypot(ub - ua, db - da) / 1.5));
        for (let k = 0; k < n; k++) {
          const f0 = k / n, f1 = (k + 1) / n, L = (a, b, f) => a + (b - a) * f;
          const o0 = [L(ua, ub, f0), L(da, db, f0)], o1 = [L(ua, ub, f1), L(da, db, f1)], i0 = [L(ia, ib, f0), L(ja, jb, f0)], i1 = [L(ia, ib, f1), L(ja, jb, f1)];
          const t0 = brickLevel(...o0) + COPE, t1 = brickLevel(...o1) + COPE, b0 = brickLevel(...i0) + BED, b1 = brickLevel(...i1) + BED;
          const c0 = out(o0, .05), c1 = out(o1, .05), n0 = out(i0, -.05), n1 = out(i1, -.05);
          const quadUD = (a, b, c, d2, st) => { un.quad(a, b, c, d2, st); un.quad(d2, c, b, a, st); };
          quadUD(P0(c0, brickLevel(...c0) - .05), P0(c1, brickLevel(...c1) - .05), P0(c1, t1), P0(c0, t0), STONE); // outer face
          quadUD(P0(n0, t0), P0(n1, t1), P0(n1, b1 - .02), P0(n0, b0 - .02), INNER); // inner face, dark, down to the beds
          const top = [P0(c0, t0), P0(c1, t1), P0(n1, t1), P0(n0, t0)];
          un.quad(top[0], top[1], top[2], top[3], CAP); un.quad(top[3], top[2], top[1], top[0], CAP);
          const base = copeTop.pos.length / 3;
          copeTop.pos.push(...top.flat());
          // facing up in the world frame (mirrored from (u, d)): whichever winding gives +y
          const [A, B2, C] = top, ny = (B2[2] - A[2]) * (C[0] - A[0]) - (B2[0] - A[0]) * (C[2] - A[2]);
          copeTop.idx.push(...(ny > 0 ? [base, base + 1, base + 2, base, base + 2, base + 3] : [base, base + 2, base + 1, base, base + 3, base + 2]));
          // the coping's solid: the band between its outer and inner faces, from below the brick to its top
          prismBody([c0, c1, n1, n0].map(q => at(...q)), Math.min(brickLevel(...c0), brickLevel(...c1)) - .3, Math.min(t0, t1));
        }
      }
      R?.addTriangles(copeTop.pos, copeTop.idx, 'pavement', { replacesTerrain: true });
      { // the beds: one registered floor over the whole inside of the coping, dark granite
        const bed = gridDrape(ringOf(inset), (x, z) => { const [u, d] = toUD(x, z); return brickLevel(u, d) + BED; }, 1.5);
        R?.addTriangles(bed.pos, bed.idx, 'pavement', { replacesTerrain: true });
        un.draped(bed, { c: 0x3e3b36 });
      }
      // slabs: [u, d, width across (u), length along (d), height above the beds, yaw off the axis, tone]
      const LT = { c: 0xb9ae96 }, DK = { c: 0x8f8675 };
      const SLABS = [
        // the three exits: 14 cm steps against the inner face, square to it
        [-14.65, 524, 1, 5, .14, 0, LT], [-21.5, 511.05, 5, 1, .14, 0, DK], [-21.5, 537.25, 5, 1, .14, 0, LT],
        // two terraces rising to the west in 14 cm steps, each slab overlapping the one below it (no 28 cm step from
        // the beds), and a low slab between them
        [-18.6, 517.2, 4.6, 4.6, .14, .15, DK], [-21.2, 519.8, 4.0, 4.0, .28, -.12, LT], [-23.8, 522.2, 3.2, 3.2, .42, .2, DK],
        [-18.8, 530.6, 4.6, 4.6, .14, -.2, LT], [-21.4, 532.4, 3.8, 3.4, .28, .2, DK], [-23.6, 529.6, 2.8, 3.0, .42, -.15, LT],
        [-19.6, 525.6, 3.0, 3.0, .14, .35, LT],
        // the sculpture: tall broad masses in the west half (C7's pile), set obliquely
        // (the tallest, 2.4 m, at the south-west rim, where the survey's own tall structure, mass 15110, stood)
        [-28.4, 514.6, 2.4, 3.0, 2.4, .35, DK], [-28.6, 533.4, 2.6, 3.2, 1.2, -.3, LT], [-27.6, 524.2, 2.0, 2.2, 1.6, .15, DK],
        [-26.0, 518.0, 1.4, 2.6, .9, -.45, LT], [-25.8, 535.4, 2.2, 1.2, .7, .5, DK]];
      const grain = new THREE.Color(), rough = (x, y, z, base) => grain.copy(base).multiplyScalar(.82 + .3 * hash(Math.round(x * 7 + y * 3), Math.round(z * 7 - y * 5)));
      for (const [u, d, w, l, h, yawOff, st] of SLABS) {
        const [x, z] = at(u, d), y0 = brickLevel(u, d) + BED - .1, y1 = brickLevel(u, d) + BED + h, yaw = ANG + yawOff;
        const body = { bodies: [{ centre: { x, y: (y0 + y1) / 2, z }, halfExtents: { x: w / 2, y: (y1 - y0) / 2, z: l / 2 }, rotationY: yaw }] };
        un.geometry(P.body(solid, UNIT, P.at(x, (y0 + y1) / 2, z, yaw, w, y1 - y0, l), body), st, rough);
      }
      city.civicFountain = { FOUNT, inset, COPE, BED, SLABS, brickLevel, toUD }; // for the tests
      // bronze lamp standards along the axis and the Leavenworth walk (C8), each with a pool
      const standard = (u, d) => {
        const [x, z] = at(u, d), y0 = brickLevel(u, d);
        un.geometry(P.body(solid, new THREE.LatheGeometry([[.3, 0], [.3, .5], [.2, .62], [.16, .9], [.13, 7.9], [.2, 8.05], [.2, 8.25]].map(([r, h]) => new THREE.Vector2(r, h)), 8), P.at(x, y0, z), false), { c: 0xa8823f });
        for (let k = 0; k < 4; k++) {
          const a = k * Math.PI / 2, ox = .55 * Math.cos(a), oz = .55 * Math.sin(a);
          beam(un, [x, y0 + 8.1, z], [x + ox, y0 + 8.35, z + oz], .05, .05, { c: 0xa8823f });
          unLamps.geometry(P.body(solid, new THREE.SphereGeometry(.22, 10, 7), P.at(x + ox, y0 + 8.62, z + oz), false), { c: 0xfff0d2 });
          (city.civicStandardSpots ||= []).push([x + ox, y0 + 8.62, z + oz, .44, .44]);
        }
        prismBody(Array.from({ length: 8 }, (_, k) => [x + .3 * Math.cos(k * Math.PI / 4), z + .3 * Math.sin(k * Math.PI / 4)]), y0 - .05, y0 + 8.25);
        // the pole, then the four arms with their globes as two crossed bars (arms run along world x and z)
        for (const [h0, h1, w, l, yaw] of [[0, 8.25, .3, .3, ANG], [8.3, 8.84, .4, 1.54, 0], [8.3, 8.84, 1.54, .4, 0]]) {
          const g = P.body(solid, UNIT, P.at(x, y0 + (h0 + h1) / 2, z, yaw, w, h1 - h0, l), false).attributes.position;
          for (let i = 0; i < g.count; i++) unShadowPos.push(g.getX(i), g.getY(i), g.getZ(i));
        }
        city.lampPools?.add(x, y0, z, 5.5, 0xffdbac, -.0157 * NX, -.0157 * NZ);
      };
      for (const d of [508.5, 519]) standard(9.6, d);
      for (const d of [508.5, 520, 532, 544]) standard(-9.6, d);
      for (const u of [-40, -55, -70, -85]) standard(u, 512.4);
      city.unPlazaFountain = { ring: FOUNT.map(([u, d]) => at(u, d)), rimMax: Math.max(...FOUNT.map(([u, d]) => brickLevel(u, d))) + .26 };
    }

    // --- finish: the hall in two batches (far silhouette always drawn, near relief within 520 m), the plaza ---
    const done = (B, mat, name, opts) => { const m = B.finish(group, mat, name, opts); if (m) { tris += m.geometry.attributes.position.count / 3; draws++; } return m; };
    done(hallFar, hallMat, 'City Hall dome and pediments');
    done(hallNear, hallMat, 'City Hall fronts', { distance: 520 });
    const props = done(plaza, plazaMat, 'Civic Center Plaza', { distance: 480, shadow: false });
    done(flat, plazaMat, 'Civic Center Plaza paving bands', { distance: 480, shadow: false });
    tris += template.attributes.position.count / 3 * trees.length; draws++;
    if (props && shade.count) {
      // a child inherits the props' distance culling; layer 3 is drawn by the sun's cameras only
      const stand = shade.finish(props, new THREE.MeshBasicNodeMaterial({ color: 0x000000 }), 'Civic Center Plaza shadow', {});
      stand.layers.set(city.SHADOW_PROXY_LAYER ?? 3); stand.receiveShadow = false;
    }
    done(lanterns, lanternMat, 'Civic Center lanterns', { distance: 480, shadow: false });
    // UN Plaza's brick (C7, C8): red-brown pavers in herringbone, mortar fading out with distance (no shimmer)
    const brickMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .9 });
    {
      const { positionWorld, cameraPosition, floor, fract, abs, sin, smoothstep, max, mix, color, length, vec2 } = TSL;
      const x = positionWorld.x.sub(CX), z = positionWorld.z.sub(CZ);
      const q = vec2(x.mul(TX).add(z.mul(TZ)), x.mul(NX).add(z.mul(NZ))).mul(1 / .1); // 10 cm units in the frame
      // herringbone: a 45° lattice of 2 × 1 pavers whose direction alternates along diagonals
      const a = q.x.add(q.y), b2 = q.x.sub(q.y), cell = floor(a.mul(.5)), turn = fract(cell.mul(.5)).mul(2);
      const along = mix(a, b2, turn), across = mix(b2, a, turn);
      const jointA = smoothstep(.0, .12, abs(fract(along.mul(.25).add(floor(across.mul(.5)).mul(.5))).sub(.5)).mul(2).oneMinus());
      const jointB = smoothstep(.0, .18, abs(fract(across.mul(.5)).sub(.5)).mul(2).oneMinus());
      const fade = smoothstep(45, 12, length(positionWorld.sub(cameraPosition)));
      const mortar = max(jointA, jointB).oneMinus().mul(fade);
      const id = fract(sin(floor(along.mul(.25)).mul(12.9898).add(floor(across.mul(.5)).mul(78.233))).mul(43758.5453));
      const brick = mix(color(0x6e3a2c), color(0x8a4a35), id);
      // (vertex colours still multiply: the brick's are white, the stone's carry its colour under a white base)
      const brickness = TSL.attribute('wash', 'float'), mrv = TSL.attribute('mr', 'vec2');
      brickMat.colorNode = mix(TSL.vec3(1), mix(mix(brick, color(0x7a4638), fade.oneMinus().mul(.6)), color(0x8d8174), mortar.mul(.8)), brickness);
      brickMat.metalnessNode = mrv.x; brickMat.roughnessNode = mrv.y;
      brickMat.emissiveNode = TSL.attribute('emit', 'vec3').mul(smoothstep(.7, 1.45, city.cityUniforms.uInteriorGlow));
    }
    // the Polk crossing on the axis: continental bars, curb to curb, as road-paint.js paints junction crossings
    if (Drape) {
      const paint = Batch(), bar = .6, period = 1.2;
      for (let d = 63.4; d + bar <= 83.8; d += period) {
        const ring = [[-2.3, d], [2.3, d], [2.3, d + bar], [-2.3, d + bar]].map(([u, dd]) => { const [x, z] = at(u, dd); return { x, z }; });
        const out = { pos: [], nrm: [], idx: [] };
        Drape.polygon(ring, ground, normal, .012, out);
        paint.draped(out, { c: 0xd9d8d0 });
      }
      const paintMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
      done(paint, paintMat, 'Civic Center Polk crossing', { distance: 300, shadow: false });
    }
    const unMesh = done(unAll, brickMat, 'UN Plaza', { shadow: false }); // brick, fountain, lamp standards and globes: one draw
    if (unMesh && unShadowPos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(unShadowPos, 3)); g.computeBoundingSphere();
      const stand = new THREE.Mesh(g, new THREE.MeshBasicNodeMaterial({ color: 0x000000 }));
      stand.name = 'UN Plaza shadow'; stand.castShadow = true; stand.receiveShadow = false;
      stand.layers.set(city.SHADOW_PROXY_LAYER ?? 3); // the sun's cameras only
      unMesh.add(stand);
    }
    if (lawnPos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(lawnPos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(lawnNrm, 3));
      g.setAttribute('lawnEdge', new THREE.Float32BufferAttribute(lawnEdge, 1));
      g.computeBoundingSphere();
      const lawnMat = city.createParkLawnMaterial?.('mown') ?? new THREE.MeshStandardNodeMaterial({ color: 0x3f5a2b });
      if (city.parkLawnAlbedo) {
        const { attribute, positionWorld, sin } = TSL;
        const across = positionWorld.x.sub(CX).mul(TX).add(positionWorld.z.sub(CZ).mul(TZ));
        lawnMat.colorNode = city.parkLawnAlbedo('mown').mul(sin(across.mul(Math.PI / 3.2)).mul(.035).add(.9)).mul(attribute('lawnEdge', 'float')); // C2: darker, quieter stripes
      }
      const mesh = new THREE.Mesh(g, lawnMat);
      mesh.name = 'Civic Center lawns'; mesh.receiveShadow = true; mesh.castShadow = false;
      group.add(mesh); tris += lawnPos.length / 9; draws++; lawnsMesh = mesh;
    }
    // Far versions. Within 480 m of its centre each part of the site draws its own detail; beyond it (4 % hysteresis)
    // one coarse mesh stands in, carrying the site's ground coverage as the near level reads from a hill or a tower:
    // the two dark grove canopies either side of the pale walk (at canopy height), four lawns (the shared lawn albedo,
    // so they follow the hour as the near lawns do), the granite bands, the muted playground pads, the kerb ramps, the
    // lanterns' glass lit at night; UN Plaza's brick and its standards' globes; City Hall's flights and landings.
    // THREE.LOD, updated by main.js (userData.viewLOD) from the eye camera.
    if (Drape) {
      const FAR = 480;
      const farMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .92 });
      if (city.parkLawnAlbedo) {
        const { attribute, smoothstep, mix, vec3 } = TSL, lawnFlag = attribute('wash', 'float');
        // lawns (wash 1, white vertex colour): the near lawn's albedo × its mean stripe (0.9), worn-edge (0.93) and shade
        farMat.colorNode = mix(vec3(1, 1, 1), city.parkLawnAlbedo('mown').mul(.78), lawnFlag); // (and the groves' shade on them)
        // lit glass (emit, as the lanterns) and City Hall's floodlight on its far fronts (mr.x above the default 0.02, as
        // the hall material's wash: from twilight, full at midnight)
        const g = city.cityUniforms.uInteriorGlow;
        farMat.emissiveNode = attribute('emit', 'vec3').mul(smoothstep(.7, 1.45, g))
          .add(TSL.vertexColor().rgb.mul(attribute('mr', 'vec2').x.sub(.02).max(0)).mul(smoothstep(1.15, 1.6, g)));
      }
      const lodOf = (name, centre, nearMeshes, build, material = farMat) => {
        const far = Batch(true); build(far);
        const lod = new THREE.LOD(); lod.name = name; lod.autoUpdate = false; lod.userData.viewLOD = true;
        const [cx, cz] = centre, cy = ground(cx, cz);
        lod.position.set(cx, cy, cz);
        const near = new THREE.Group(), farGroup = new THREE.Group();
        near.position.set(-cx, -cy, -cz); farGroup.position.copy(near.position);
        for (const m of nearMeshes) if (m) { group.remove(m); near.add(m); }
        const fm = far.finish(farGroup, material, name.replace(' LOD', ' • far'), { shadow: false });
        // (?civiclod=near or far forces a level: QA comparisons of the same frame)
        const force = typeof location === 'object' ? new URLSearchParams(location.search).get('civiclod') : null;
        lod.addLevel(near, 0); lod.addLevel(farGroup, force === 'near' ? Infinity : force === 'far' ? 1e-6 : FAR, force ? 0 : .04);
        group.add(lod);
        return fm;
      };
      const rectRing = ([u0, u1, d0, d1]) => [[u0, d0], [u1, d0], [u1, d1], [u0, d1]].map(([u, d]) => { const [x, z] = at(u, d); return { x, z }; });
      const flatTop = (x, z) => ground(x, z) + CURB + .004;
      const litGlass = (far, spots, e) => { // small crossed quads, lit by the emissive attribute at night
        for (const [x, y, z, w, h] of spots) for (const [dx, dz] of [[w / 2, 0], [0, w / 2]]) {
          const A = [x - dx, y - h / 2, z - dz], B = [x + dx, y - h / 2, z + dz], C = [x + dx, y + h / 2, z + dz], D = [x - dx, y + h / 2, z - dz];
          far.quad(A, B, C, D, e); far.quad(D, C, B, A, e);
        }
      };
      const LIT = { c: 0xfff0d2, e: 0xffe5bc, s: 2.2 };
      const keep = new Set(['City Hall dome and pediments']);
      const hallFar2 = (far) => {
        for (const { side, F, L, foot, footD, landingD, faceD, HALF } of fronts) { // flights and landings (their tops are cut)
          const sd = (d) => side * d, P0 = (u, y, d) => W(u, y, sd(d));
          const q = (a, b, c, d2) => side > 0 ? far.quad(a, b, c, d2, { c: 0xaaa190 }) : far.quad(d2, c, b, a, { c: 0xaaa190 });
          q(P0(-HALF, foot, footD), P0(HALF, foot, footD), P0(HALF, L, landingD), P0(-HALF, L, landingD));
          q(P0(-HALF, L, landingD), P0(HALF, L, landingD), P0(HALF, L, F.pav), P0(-HALF, L, F.pav));
          // the relief's fronts as pale faces just proud of the shell, in the hall's own material (they take the same
          // floodlight at night): wings to the attic, the central pavilion, the end pavilions
          const FACE = { c: 0x958f86, m: .25 }; // (the floodlight's weight, matched to the near relief's mean value at midnight)
          const face = (u0, u1, d, h) => { const A = W(u0, base, sd(d)), B = W(u1, base, sd(d)), C = W(u1, base + h, sd(d)), D = W(u0, base + h, sd(d));
            far.quad(A, B, C, D, FACE); far.quad(D, C, B, A, FACE); }; // (both ways: seen from either front)
          for (const s2 of [-1, 1]) { face(s2 > 0 ? 11 : -48.6, s2 > 0 ? 48.6 : -11, F.wing + .2, 29); face(s2 > 0 ? 48.6 : -59, s2 > 0 ? 59 : -48.6, F.end + .2, 29); }
          face(-11, 11, F.pav + .2, 29);
          // the relief's high-contrast pattern, so the front does not blink at the switch: dark window rows, the panes the
          // near level lights (the same seeds), pale column stripes; single quads turned outward, at the near positions
          const out2 = (u0, u1, y0, y1, d, st) => {
            const A = W(u0, base + y0, sd(d)), B = W(u1, base + y0, sd(d)), C = W(u1, base + y1, sd(d)), D = W(u0, base + y1, sd(d));
            const ny = (B[2] - A[2]) * (D[1] - A[1]) - (B[1] - A[1]) * (D[2] - A[2]), nx = (B[1] - A[1]) * (D[2] - A[2]) - (B[2] - A[2]) * (D[1] - A[1]);
            const facesOut = ((B[1] - A[1]) * (D[2] - A[2]) - (B[2] - A[2]) * (D[1] - A[1])) * NX * side + ((B[0] - A[0]) * (D[1] - A[1]) - (B[1] - A[1]) * (D[0] - A[0])) * NZ * side > 0;
            if (facesOut) far.quad(A, B, C, D, st); else far.quad(D, C, B, A, st);
          };
          const ROW = { c: 0x4b5967, m: .02 }, COL = { c: 0xb0aa9e, m: .25 };
          const pane = (seed, u0, u1, y0, y1, d) => { const g = glass(seed); if (g.e) out2(u0, u1, y0, y1, d, { ...g, m: .02 }); };
          const wd = F.wing + .23, ed = F.end + .23, pd = F.pav + .23;
          for (const s2 of [-1, 1]) {
            const lo = s2 * 18.35, hi = s2 * 44.45, [ua, ub] = s2 > 0 ? [lo, hi] : [hi, lo];
            out2(ua, ub, 11.4, 17.6, wd, ROW); out2(ua, ub, 19, 22.3, wd, ROW);
            for (let k = 0; k < 7; k++) {
              const uc = s2 * (17.4 + 4 * k) + s2 * 2, seed = side * 97 + Math.round(uc * 3);
              pane(seed, uc - 1.05, uc + 1.05, 11.4, 17.6, wd + .01); pane(seed + 1, uc - .95, uc + .95, 19, 22.3, wd + .01);
            }
            for (let k = 0; k < 8; k++) { const u = s2 * (17.4 + 4 * k); out2(u - .56, u + .56, 10.6, 23.4, wd + .03, COL); }
            const [ea, eb] = s2 > 0 ? [50.1, 57.5] : [-57.5, -50.1];
            out2(ea, eb, 11.4, 17.6, ed, ROW); out2(ea, eb, 19, 22.3, ed, ROW);
            for (const u of [51.2, 56.4]) { const seed = side * 41 + Math.round(u) * s2; pane(seed, s2 * u - 1.1, s2 * u + 1.1, 11.4, 17.6, ed + .01); pane(seed + 1, s2 * u - .9, s2 * u + .9, 19, 22.3, ed + .01); }
            for (const u of [48.6, 53.8, 59]) out2(s2 * u - .55, s2 * u + .55, 10.6, 23.4, ed + .03, COL);
          }
          out2(-7.3, 7.3, 11.5, 17.8, pd, ROW);
          for (const [u0, u1] of [[-7.3, -4.3], [-1.6, 1.6], [4.3, 7.3]]) pane(side * 31 + u0 * 7, u0, u1, 11.5, 17.8, pd + .01);
          for (const u of [-11.3, -8.6, -3, 3, 8.6, 11.3]) out2(u - .68, u + .68, 10.6, 23.4, pd + .03, COL);
        }
      };
      // the plaza and the hall's relief are one LOD, centred between them (d 70)
      const plazaNear = group.children.filter(o => !before.has(o) && !o.isLOD && !keep.has(o.name) && o !== unMesh);
      const plazaFar = lodOf('Civic Center Plaza LOD', at(0, 70), plazaNear, (far) => {
        hallFar2(far);
        const drape = (rect, h, st) => far.draped(gridDrape(rectRing(rect), h, 12), st);
        for (const [a, b, d0, d1] of [...LAWNS, ...FOREFRONT]) for (const s of [-1, 1]) drape([s > 0 ? a : -b, s > 0 ? b : -a, d0, d1], flatTop, { c: 0xffffff, w: 1 });
        for (const [u0, u1, d0, d1, kind] of STRIPS) if (kind === 'band') drape([u0, u1, d0, d1], flatTop, { c: 0xaaa59b });
        for (const s of [-1, 1]) {
          // the grove: the clipped canopy band (cap and lobes, 0x3a5230 / 0x50693a) at its top, about 5.5 m up
          // the grove: its gravel floor, and its three rows of clipped canopies (caps 0x3a5230 over lobes 0x50693a,
          // shaded) as dark strips at their top, 5.5 m up, so the pale gravel shows between the rows as it does near
          drape([s > 0 ? GROVE[0] : -GROVE[1], s > 0 ? GROVE[1] : -GROVE[0], GROVE_D[0], GROVE_D[1]], flatTop, { c: 0x7d7060 }); // (the gravel as seen under the canopies' shade)
          for (const ur of [18.5, 23.25, 28]) drape([s * ur - 2.4, s * ur + 2.4, GROVE_D[0] + .8, GROVE_D[1] - .3], (x, z) => ground(x, z) + CURB + 5.5, { c: 0x253620 });
        const [a, b, d0, d1] = PLAY;
          drape([s > 0 ? a : -b, s > 0 ? b : -a, d0, d1], flatTop, { c: 0x837e71 });
        }
        for (const { ring, fn } of RAMP_AREAS()) if (ring.length >= 3) far.draped(gridDrape(ring, (x, z) => ground(x, z) + CURB - fn(x, z), 8), { c: 0x9b978f });
        litGlass(far, city.civicLanternSpots || [], LIT);
      });
      const unFar = lodOf('UN Plaza LOD', at(-10, 530), [unMesh], (far) => {
        const F = city.civicFountain, P = city.civicUnPieces;
        if (!F || !P) return;
        const brick = (x, z) => { const [u, d] = F.toUD(x, z); return F.brickLevel(u, d); };
        for (const piece of [...P.street, ...P.triangle]) far.draped(gridDrape(piece, brick, 8), { c: 0x7c4434 });
        litGlass(far, city.civicStandardSpots || [], LIT);
      });
      for (const m of [plazaFar, unFar]) if (m) { tris += m.geometry.attributes.position.count / 3; }
      city.civicFar = { plaza: plazaFar, un: unFar, distance: FAR };
    }
    // the map arrival: on the walk near Larkin, facing the dome down the axis (093), 25 m of clear walk ahead
    const [ax, az] = at(0, 190);
    city.civicCenterArrival = { x: ax, z: az, heading: Math.atan2(CX - ax, CZ - az) };
    city.civicCenterFronts = fronts;
    return { name: 'City Hall and Civic Center Plaza', slug: 'civic-center-plaza', tris, draws };
  };
})();
