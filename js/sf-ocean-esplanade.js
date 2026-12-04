// MIT © 2026 VibezZzCoder. See provenance/landmarks/ocean.md.
// The O'Shaughnessy seawall esplanade (photos 121, 135): a broad concrete coping
// slab SLAB m wide whose inland edge is flush with the fitted shelf (a station at
// every place that edge crosses a ground facet, so it never floats or sinks between
// them) and which falls FALL toward the sea, where the ground lies under it
// (tools/ocean_regions.py); a low parapet with a rounded cap over five broad seats
// that step down to the beach, and five open flights.
// Flights are ridden on a smooth support along the nosing line, treads drawn only
// (the San Juan method, js/sf-stairs.js). Every run of seats or steps is closed at
// both ends by a drawn end face.
import * as THREE from 'three/webgpu';
import { ESPLANADE, STAIRS, SLAB, FALL } from './sf-ocean-plan.js';

export const CHUNK = 320, FLIGHT_HALF = 4, SEAT_DEPTH = 3.8, SEAT_DROP = 1.4, SEATS = 5;
const PARAPET = [[.16, 0], [.16, .62], [.12, .70], [.02, .76], [-.15, .76], [-.27, .70], [-.31, .62]];
const PARAPET_LIGHT = [[.16, 0], [.16, .76], [-.31, .76]];
const NEAR = 460;

// A flight: FLIGHT_N risers over FLIGHT_D m from the slab to the sand at its toe
// (tools/ocean_regions.py keeps the ground under its treads). fitFlight checks a
// flight against the ground it stands on (tests).
export const FLIGHT_D = 4.11, FLIGHT_N = 9;
export function fitFlight(rows, ground) {
  const n = FLIGHT_N, d = FLIGHT_D;
  for (const r of rows) {
    const foot = ground(r.x-d, r.z), riser = (r.y-foot)/n;
    if (riser < .15) return null;
    for (let u = .05; u < d-d/n; u += .05) if (ground(r.x-u, r.z) > r.y-riser*(Math.floor(u/(d/n))+1)+.002) return null;
  }
  return { d, n };
}

function cross(s, kind, flight, foot, light) {
  const { x, y, e, z } = s, P = [[x+SLAB, e]];
  if (kind === 'bay') {
    const base = y+FALL*.16-.02;
    for (const [dx, dy] of light ? PARAPET_LIGHT : PARAPET) P.push([x+dx, base+dy]);
    const x0 = x-.31, rise = SEAT_DROP/SEATS;
    for (let k = 1; k <= SEATS; k++) P.push([x0-SEAT_DEPTH*(k-1)/SEATS, y-rise*k], [x0-SEAT_DEPTH*k/SEATS, y-rise*k]);
    P.push([x0-SEAT_DEPTH, Math.min(y-SEAT_DROP, foot)-.12]);
  } else {
    P.push([x, y]);
    // The support passes through every nosing (one point per tread), so between two
    // stations it is lofted over the same quads as the treads and never under them.
    if (kind === 'support') for (let k = 1; k <= flight.n; k++) P.push([x-flight.d*k/flight.n, y-(y-foot)*k/flight.n]);
    else {
      const riser = (y-foot)/flight.n;
      for (let k = 1; k <= flight.n; k++) P.push([x-flight.d*(k-1)/flight.n, y-riser*k], [x-flight.d*k/flight.n, y-riser*k]);
    }
    P.push([x-flight.d-.4, foot-.12]);
  }
  return P.map(([px, py]) => [px, py, z]);
}

// Every z where the straight wall line between two rows crosses a ground facet edge.
function facetCrossings(a, b, grid) {
  const out = [];
  const X = t => a.x+(b.x-a.x)*t, Z = t => a.z+(b.z-a.z)*t, s = grid.step;
  const u = t => (X(t)-grid.x0)/s, v = t => (Z(t)-grid.z0)/s;
  for (const f of [u, v, t => u(t)+v(t)]) {
    const f0 = f(0), f1 = f(1);
    for (let k = Math.ceil(Math.min(f0, f1)); k <= Math.floor(Math.max(f0, f1)); k++) {
      const t = (k-f0)/(f1-f0);
      if (t > 1e-6 && t < 1-1e-6) out.push(Z(t));
    }
  }
  return out;
}

export function buildEsplanade(scene, city, plan, wall, ground, light, far, grid) {
  // Weathered grey concrete (photo 135): a darker coping and parapet, paler treads and
  // seats, darker risers. One vertex-coloured material on both tiers.
  const concrete = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .95 });
  const C = { slab: [.47, .47, .45], coping: [.33, .33, .32], parapet: [.35, .35, .34], tread: [.52, .51, .48],
    riser: [.39, .39, .37], cap: [.37, .37, .35] };
  const lin = c => c.map(v => Math.pow(v, 2.2));
  for (const k in C) C[k] = lin(C[k]);
  const lineAt = z => { const r = plan.at(z); return wall({ x: r.x, half: r.half, z }); };
  // Stations: highway rows inside the esplanade, each flight's edges, and every
  // crossing of the slab's inland edge with a ground facet edge (both tiers).
  const zs = new Set(plan.rows.filter(r => r.z > ESPLANADE[0] && r.z < ESPLANADE[1]).map(r => r.z));
  for (const Z of STAIRS) { zs.add(Z-FLIGHT_HALF); zs.add(Z+FLIGHT_HALF); }
  let stations = [...zs].sort((p, q) => p-q);
  const extra = [];
  for (let i = 1; i < stations.length; i++) {
    const a = { x: lineAt(stations[i-1])+SLAB, z: stations[i-1] }, b = { x: lineAt(stations[i])+SLAB, z: stations[i] };
    extra.push(...facetCrossings(a, b, grid));
  }
  const coarseZ = new Set(stations);
  stations = [...stations, ...extra].sort((p, q) => p-q).filter((z, i, list) => !i || z-list[i-1] > .05);
  const S = stations.map(z => { const x = lineAt(z), e = ground(x+SLAB, z); return { x, z, e, y: e-FALL*SLAB, coarse: coarseZ.has(z) }; });
  const flights = new Map();
  for (const Z of STAIRS) {
    const rows = S.filter(s => Math.abs(s.z-Z) <= FLIGHT_HALF+1e-6);
    flights.set(Z, fitFlight(rows, ground) ?? { d: FLIGHT_D, n: FLIGHT_N, fallback: true });
  }
  const runs = [];
  for (let i = 0; i < S.length-1; i++) {
    const mid = (S[i].z+S[i+1].z)/2, Z = STAIRS.find(Z => Math.abs(mid-Z) < FLIGHT_HALF);
    const kind = Z === undefined ? 'bay' : Z;
    if (runs.length && runs.at(-1).kind === kind) runs.at(-1).to = i+1;
    else runs.push({ kind, from: i, to: i+1 });
  }
  const parts = { support: [] };
  const flightAt = (z0, z1) => STAIRS.some(Z => Math.abs((z0+z1)/2-Z) < FLIGHT_HALF);
  const loft = (list, a, b) => { for (let k = 1; k < a.length; k++) list.push(...a[k], ...b[k], ...a[k-1], ...a[k-1], ...b[k], ...b[k-1]); };
  // Drawn lofts carry a colour per segment: parapet (first `dark` segments), then
  // horizontal faces as treads and steep ones as risers.
  const loftC = (out, a, b, dark = 0, first = null) => {
    for (let k = 1; k < a.length; k++) {
      out.p.push(...a[k], ...b[k], ...a[k-1], ...a[k-1], ...b[k], ...b[k-1]);
      const flat = Math.abs(a[k][1]-a[k-1][1]) < Math.abs(a[k][0]-a[k-1][0]);
      const c = k <= dark ? C.parapet : first && k === 1 ? first : flat ? C.tread : C.riser;
      for (let v = 0; v < 6; v++) out.c.push(...c);
    }
  };
  function cap(profile, z, facing, out) {
    // Close a cross-section: the profile and a bottom line 0.4 m under its lowest point.
    const low = Math.min(...profile.map(p => p[1]))-.4;
    const contour = [...profile.map(p => new THREE.Vector2(p[0], p[1])), new THREE.Vector2(profile.at(-1)[0], low),
      new THREE.Vector2(profile[0][0], low)];
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(contour, [])) {
      const p = [contour[a], contour[b], contour[c]];
      const area = (p[1].x-p[0].x)*(p[2].y-p[0].y)-(p[2].x-p[0].x)*(p[1].y-p[0].y);
      for (const q of (area > 0) === (facing > 0) ? p : [p[0], p[2], p[1]]) { out.p.push(q.x, q.y, z); out.c.push(...C.cap); }
    }
  }
  // The slab is lofted over every station (its inland edge follows the ground facets);
  // the parapet and seats of a bay over the rows only, their base 2 cm into the slab;
  // a flight over every station (its top nosing is the slab's own edge).
  // Full: 320 m pieces for frustum culling; Light: one mesh (one draw).
  const chunks = new Map(), chunkOf = z => light ? 0 : Math.floor((z-ESPLANADE[0])/CHUNK);
  const bucket = z => { const k = chunkOf(z); if (!chunks.has(k)) chunks.set(k, { p: [], c: [] }); return chunks.get(k); };
  for (let i = 1; i < S.length; i++) {
    const a = S[i-1], b = S[i], open = flightAt(a.z, b.z);
    // Inland body, then a darker 1 m coping along the wall line.
    const slab = s => [[s.x+SLAB, s.e, s.z], [s.x+1.1, s.y+FALL*1.1, s.z], [s.x+(open ? 0 : .16), s.y+(open ? 0 : FALL*.16), s.z]];
    const out = bucket(a.z), A = slab(a), B = slab(b);
    out.p.push(...A[1], ...B[1], ...A[0], ...A[0], ...B[1], ...B[0], ...A[2], ...B[2], ...A[1], ...A[1], ...B[2], ...B[1]);
    for (let v = 0; v < 12; v++) out.c.push(...(v < 6 ? C.slab : C.coping));
    loft(parts.support, slab(a), slab(b));
  }
  // The slab's two ends: an end wall from the slab's top down 0.3 m into the sand along
  // the ground under it (drawn), and a solid block 0.6 m deep behind it, its top 3 cm
  // under the slab's surface, so nothing rides or looks under the slab's end.
  for (const [s, facing, depth] of [[S[0], -1, .6], [S.at(-1), 1, -.6]]) {
    const top = [[s.x+SLAB, s.e], [s.x+.16, s.y+FALL*.16]], bottom = [];
    for (let k = 0; k <= 12; k++) { const x = s.x+.16+(SLAB-.16)*k/12; bottom.push([x, Math.min(ground(x, s.z), s.y)-.3]); }
    const contour = [...top, ...bottom].map(([x, y]) => new THREE.Vector2(x, y));
    const out = bucket(s.z+(facing > 0 ? -1e-3 : 0));
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(contour, [])) {
      const p = [contour[a], contour[b], contour[c]];
      const area = (p[1].x-p[0].x)*(p[2].y-p[0].y)-(p[2].x-p[0].x)*(p[1].y-p[0].y);
      for (const q of (area > 0) === (facing > 0) ? p : [p[0], p[2], p[1]]) { out.p.push(q.x, q.y, s.z); out.c.push(...C.riser); }
    }
    const z2 = s.z+depth, x2 = lineAt(z2), low = Math.min(...bottom.map(q => q[1]))-.5;
    city.RideGeometry.addPrism([[s.x+.16, s.z], [s.x+SLAB, s.z], [x2+SLAB, z2], [x2+.16, z2]],
      low, Math.min(s.y, s.e)-.03, { source: 'O’Shaughnessy seawall slab end' });
  }
  for (const run of runs) {
    const flight = run.kind === 'bay' ? null : flights.get(run.kind);
    const drawn = [], support = [], list = [];
    for (let i = run.from; i <= run.to; i++) {
      const s = S[i];
      if (!flight && !s.coarse && i !== run.from && i !== run.to) continue;
      const foot = ground(s.x-(flight ? flight.d : SEAT_DEPTH+.31), s.z);
      list.push(s);
      drawn.push(cross(s, flight ? 'flight' : 'bay', flight, foot, light).slice(1));
      if (flight) support.push(cross(s, 'support', flight, foot, light).slice(1));
    }
    for (let i = 1; i < drawn.length; i++) {
      loftC(bucket(list[i-1].z), drawn[i-1], drawn[i], flight ? 0 : (light ? 2 : 6));
      if (flight) loft(parts.support, support[i-1], support[i]);
      else {
        loft(parts.support, drawn[i-1], drawn[i]);
        const a = list[i-1], b = list[i];
        city.RideGeometry.addPrism([[a.x-.31, a.z], [a.x+.16, a.z], [b.x+.16, b.z], [b.x-.31, b.z]],
          Math.min(a.y, b.y)-.15, Math.max(a.y, b.y)+.78, { source: 'O’Shaughnessy parapet' });
      }
    }
    // End faces; a flight's are set 2 cm inside it so they never share a plane with a bay's.
    const inset = flight ? .02 : 0, flat = p => p.map(([x, y]) => [x, y]);
    cap(flat(drawn[0]), list[0].z+inset, -1, bucket(list[0].z));
    cap(flat(drawn.at(-1)), list.at(-1).z-inset, 1, bucket(list.at(-1).z-1e-3));
  }
  const make = array => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(array, 3)); g.computeVertexNormals(); g.computeBoundingSphere();
    return g;
  };
  const support = make(parts.support);
  city.RideGeometry.addMesh({ geometry: support }, 'pavement');
  support.dispose();
  const group = new THREE.Group();
  group.name = 'Ocean Beach · esplanade';
  for (const [k, list] of chunks) {
    const g = make(list.p);
    g.setAttribute('color', new THREE.Float32BufferAttribute(list.c, 3));
    const mesh = new THREE.Mesh(g, concrete);
    mesh.name = 'Ocean Beach · esplanade slab, seawall, seats and flights';
    mesh.receiveShadow = true; mesh.castShadow = false; mesh.userData.chunk = k;
    group.add(mesh);
  }
  // Phone memory: the update closure below shares this scope, so drop the construction
  // lists now that the typed geometry owns the data.
  chunks.clear(); parts.support = null;
  scene.add(group);
  // Distant: coping and seat face every 48 m, in the merged far silhouette and as this site's own far level.
  const coarse = S.filter((s, i) => i === 0 || i === S.length-1 || Math.floor(s.z/48) !== Math.floor(S[i-1].z/48));
  const farPositions = [];
  const farProfile = s => [[s.x+SLAB, s.e, s.z], [s.x, s.y+.76, s.z], [s.x-SEAT_DEPTH, s.y-SEAT_DROP, s.z]];
  for (let i = 1; i < coarse.length; i++) loft(farPositions, farProfile(coarse[i-1]), farProfile(coarse[i]));
  const farGeometry = make(farPositions);
  const farColour = new Float32Array(farPositions.length).fill(C.slab[0]);
  farGeometry.setAttribute('color', new THREE.Float32BufferAttribute(farColour, 3));
  far.add(farGeometry, null);
  const farMesh = new THREE.Mesh(farGeometry, concrete);
  farMesh.name = 'Ocean Beach · esplanade (distant)'; farMesh.visible = false;
  scene.add(farMesh);
  const anchors = [S[0], S[Math.floor(S.length/2)], S.at(-1)].map(s => new THREE.Vector3(s.x, s.y, s.z));
  return {
    anchors, stations: S, flights,
    update(camera, allFar) {
      const p = camera.position, z = Math.min(Math.max(p.z, S[0].z), S.at(-1).z);
      const d = Math.hypot(p.x-lineAt(z), p.z-z);
      group.visible = !allFar && d < NEAR;
      farMesh.visible = !allFar && d >= NEAR;
    },
    dispose() { concrete.dispose(); }
  };
}
