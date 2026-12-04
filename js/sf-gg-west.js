// MIT © 2026 VibezZzCoder. Western Golden Gate Park: drives, lakes, woodland and meadows from
// Crossover Drive to the Great Highway, and Stow Lake's water. Data: data/patches/gg-west.bin
// (tools/build-gg-west.py), provenance/gg-west.md. Off with ?ggwest=0.
import * as THREE from 'three/webgpu';
import { Discard, Fn, If, vertexColor, cameraPosition, color as tslColor, float, mix, positionWorld, sin, smoothstep, texture, time, vec2, vec3 } from 'three/tsl';
import { drape, pavingMaterial } from './sf-hills-paving.js';
import { mergeDrawn } from './sf-ocean-merge.js';
// Park drives west of Crossover Drive (DataSF Street Centerlines, layer PARKS). Golden Gate
// Park's drives have kerbs or soft edges but no sidewalks; the street layer draws every link
// with the sidewalk widths of its survey class. The links' sidewalk bands are set to zero
// here, before the street layer reads the graph, except on the first segment at a node shared
// with a city street (Fulton, Lincoln, Crossover, Sunset), where the city sidewalk turns the
// corner and ends. JFK's mouth at the Great Highway (7549000) and the Dutch Windmill access
// (12991000) stay as they are: Ocean Beach fitted its crossings to those widths.
export const PARK_DRIVES = [1380000, 1646000, 1647000, 1795000, 1796000, 1797000, 1798000, 1799000,
  1800000, 1909000, 2042000, 3880000, 3881000, 3882000, 3883000, 3884000, 3885000, 3886000, 7541000,
  7542000, 7543000, 7544000, 7545000, 7546000, 7547000, 7548000, 8933000, 8998000, 9006000, 9007000,
  9010000, 10063000, 11990000, 11991000, 11992000, 11993000, 11994000, 11995000, 11996000, 11997000,
  11998000, 11999000, 12051000, 12295000, 12672000, 12673000, 12674000, 12675000, 12983000, 12993000,
  12998000, 12999000];

// The signed car-free route (SF Recreation and Parks): Overlook Drive, Middle Drive West between Overlook and
// the Polo Field loop, western MLK Drive and Bernice Rodgers Way. Bollards where they meet a car road.
export const CAR_FREE = [10063000, 9006000, 11996000, 11997000, 11998000, 11999000, 8933000];

// Service roads (recycling centre, Millwright Cottage, Bercut): no traffic either.
export const SERVICE_ONLY = [12993000, 12295000, 12998000];

// ?ggwest=0 leaves every piece of this package out (the drive sections and the windmill's box too).
const off = () => new URLSearchParams(globalThis.location?.search ?? '').get('ggwest') === '0';

export function parkDriveSections(bin) {
  const {header, buf, offset} = bin;
  if (header?.format !== 'sf-region-streets' || off()) return bin;
  const nodes = new Float32Array(buf, offset, header.nodes * 2);
  const links = new DataView(buf, offset + nodes.byteLength, header.links * 24);
  const drives = new Set(PARK_DRIVES), city = new Uint8Array(header.nodes);
  for (let i = 0; i < header.links; i++) {
    const k = i * 24;
    if (drives.has(links.getUint32(k + 4, true))) continue;
    city[links.getUint16(k, true)] = 1; city[links.getUint16(k + 2, true)] = 1;
  }
  let patched = 0;
  for (let i = 0; i < header.links; i++) {
    const k = i * 24;
    if (!drives.has(links.getUint32(k + 4, true))) continue;
    if (city[links.getUint16(k, true)] || city[links.getUint16(k + 2, true)]) continue;
    links.setUint16(k + 16, links.getUint16(k + 12, true), true);
    links.setUint16(k + 18, links.getUint16(k + 14, true), true);
    patched++;
  }
  bin.parkDriveLinks = patched;
  return bin;
}


// The Murphy Windmill replaces its regional building box (source ordinal 140208, js/main.js house rules).
export const MURPHY_ORDINAL = 140208;
export const ggWestReplacesHouse = b => b.sourceOrdinal === MURPHY_ORDINAL && !off();

// Streams by distance from the view camera: near cards (Full), far cards to MID, then one canopy mesh.
const NEAR = 80, MID_FULL = 360, MID_LIGHT = 300, CELL = 64, CANOPY = 96, PAVE_TILE = 384;
const WALK = 0x6b6962, COPING = 0xc9c3b5, EARTH = 0x3d3428, TRACK = 0x8e7556, TRACK_EDGE = 0x6d5d48;

function grid8(city, light) {
  const g = (light ? city.DATA?.lightTerrain : city.DATA?.fullRegion)?.city;
  if (!g) return null;
  if (g.step !== 8 || g.w !== 2126 || g.x0 !== -12000 || g.z0 !== -6000) throw Error('Unexpected park terrain frame');
  return g;
}

// Ground triangles of the shared 8 m grid (the split the terrain draws and rides).
function groundAt(g, x, z) {
  const gx = (x - g.x0) / g.step, gz = (z - g.z0) / g.step, i = Math.floor(gx), j = Math.floor(gz);
  const u = gx - i, v = gz - j, k = j * g.w + i, h = g.heights;
  return u + v <= 1 ? h[k] + (h[k + 1] - h[k]) * u + (h[k + g.w] - h[k]) * v
    : h[k + g.w + 1] - (h[k + g.w + 1] - h[k + g.w]) * (1 - u) - (h[k + g.w + 1] - h[k + 1]) * (1 - v);
}

function offsetRing(ring, d) {
  const n = ring.length, out = [];
  for (let i = 0; i < n; i++) {
    const p0 = ring[(i + n - 1) % n], p1 = ring[i], p2 = ring[(i + 1) % n];
    const n1 = norm(p1[0] - p0[0], p1[1] - p0[1]), n2 = norm(p2[0] - p1[0], p2[1] - p1[1]);
    let mx = n1[1] + n2[1], mz = -n1[0] - n2[0]; const l = Math.hypot(mx, mz) || 1; mx /= l; mz /= l;
    const s = 1 / Math.max(.5, mx * n1[1] - mz * n1[0]);
    out.push([p1[0] + mx * d * s, p1[1] + mz * d * s]);
  }
  return out;
}
function norm(x, z) { const l = Math.hypot(x, z) || 1; return [x / l, z / l]; }

// Grades, lakes (water level and recovery bank), keep-clear cells. Runs before the regional
// tiles are built and before the street-tree pass (js/main.js).
export async function prepareGGWest(city, light) {
  const g = grid8(city, light);
  if (!g || off()) return null;
  const { header: h, buf, offset } = await city.fetchBin('data/patches/gg-west.bin'), size = h.w * h.h * 4;
  if (h.format !== 'sf-gg-west' || h.version !== 2 || h.cell !== 4 || !Array.isArray(h.lakes) || !Array.isArray(h.grades) ||
      buf.byteLength !== offset + size + h.count * 7) throw Error('Invalid western Golden Gate Park data');
  for (const [index, y] of h.grades) {
    if (!Number.isSafeInteger(index) || index < 0 || index >= g.heights.length || !Number.isFinite(y)) throw Error('Invalid park grade');
    g.heights[index] = y;
  }
  h.grades = null;                                   // applied; not kept
  const field = new Uint8Array(buf, offset, size);   // the texture's bytes (released after upload)
  // Lake signed distance (metres, negative in water) kept on its own: the shader's cut and the
  // riding's water read the same bytes, bilinear between cell centres.
  const sd = new Uint8Array(h.w * h.h);
  for (let i = 0; i < sd.length; i++) sd[i] = field[i * 4 + 2];
  const trees = new Uint8Array(buf.slice(offset + size));
  const sdAt = (x, z) => {
    const gx = (x - h.x0 - 2) / 4, gz = (z - h.z0 - 2) / 4, i = Math.floor(gx), j = Math.floor(gz);
    if (i < 0 || j < 0 || i >= h.w - 1 || j >= h.h - 1) return 16;
    const u = gx - i, v = gz - j, k = j * h.w + i;
    const s = sd[k] * (1 - u) * (1 - v) + sd[k + 1] * u * (1 - v) + sd[k + h.w] * (1 - u) * v + sd[k + h.w + 1] * u * v;
    return (s - 128) / 8;
  };
  const lakes = h.lakes;
  const lakeAt = (x, z) => {
    for (const lake of lakes) {
      const b = lake.box;
      if (x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3] && sdAt(x, z) < 0) return lake;
    }
    return null;
  };
  // Inside a lake the ground is water at any height: the rider falls through to the water
  // recovery (sf-terrain-sampler.js needsWaterRecovery) exactly where the shader cuts the ground.
  const patch = city.Terrain.patches?.find(p => p.h === g.heights);
  if (!patch) throw Error('Park terrain patch missing');
  const x0 = Math.min(...lakes.map(l => l.box[0])), x1 = Math.max(...lakes.map(l => l.box[2]));
  const z0 = Math.min(...lakes.map(l => l.box[1])), z1 = Math.max(...lakes.map(l => l.box[3]));
  const previous = patch.waterLevelAt;
  patch.waterLevelAt = (x, z, y) => (x < x0 || x > x1 || z < z0 || z > z1 ? null : lakeAt(x, z)?.water) ?? previous?.(x, z, y) ?? null;
  // Recovery proposes the nearest dry bank 3 m out from the outer shore (the sampler's checks decide).
  const banks = new Map(lakes.map(lake => [lake, offsetRing(lake.ring, 3)]));
  const previousBank = patch.bankAt;
  patch.bankAt = (x, z) => {
    const lake = lakes.find(l => x >= l.box[0] - 2 && x <= l.box[2] + 2 && z >= l.box[1] - 2 && z <= l.box[3] + 2 && sdAt(x, z) < .5);
    if (!lake) return previousBank?.(x, z) ?? null;
    let best = null, d = Infinity;
    for (const p of banks.get(lake)) { const e = (p[0] - x) ** 2 + (p[1] - z) ** 2; if (e < d) { d = e; best = p; } }
    return best;
  };
  // The outer traffic leaves the car-free route and the service roads to people (js/sf-outer-traffic.js).
  if (city.DATA.fullRegion?.streets) city.DATA.fullRegion.streets.carFreeCNNs = new Set([...CAR_FREE, ...SERVICE_ONLY]);
  const registry = city.DATA.fullRegion?.streets?.registry;
  // Regional trees, kerb cars and lamp poles give way inside the planted cells, on the walks and in the
  // lakes (never on a drive); a height range no ground reaches leaves street drawing and riding untouched.
  registry?.registerStreetSite({ id: 'gg-west-keep-clear', polygons: h.keep, minY: -1000, maxY: -999, heightAt: () => -1000 });
  h.keep = null;
  // The eastern woodland's records that stand in Stow Lake's water are not planted (js/sf-gg-woodland.js).
  const inWater = (x, z) => sdAt(x, z) < 1.5;
  // Full: the city sidewalk's top at the path entrances, read from an unmodified street layer
  // (the Presidio's way): the live one is not built yet and must not be sealed here.
  let sidewalkLift = null;
  const streets = city.DATA.fullRegion?.streets;
  if (!light && streets?.graph && h.walks.some(w => w.entrance)) {
    const { createStreetLayer } = await import('./sf-region-streets.js');
    const plain = createStreetLayer(streets.graph, city.DATA.fullRegion.city), out = new Float64Array(5);
    sidewalkLift = (x, z) => {
      const v = plain.tile(Math.floor(x / 64), Math.floor(z / 64))?.sample(x, z, out);
      return v && v[1] <= 0 && v[0] >= 0 ? v[2] : 0;
    };
  }
  return { h, g, field, trees, sdAt, lakeAt, inWater, light, sidewalkLift };
}

// Walks, coping, shore faces, the Polo Field track and the entrance ramps: vertex-coloured meshes per
// 384 m tile. Walks are clipped into the 8 m ground triangles (sf-hills-paving.js drape): the wheel rides
// the fitted ground under them. An entrance's last 2.4 m rise to the city sidewalk's top on Full (the
// street layer draws the sidewalk 15 cm over the ground): those quads are registered as they are drawn.
function buildPaving(prep, group, city, sidewalkLift) {
  const { h, g, sdAt } = prep, pos = [], nor = [], col = [], c = new THREE.Color(), v2 = [];
  const grid = { x0: g.x0, z0: g.z0, step: g.step, w: g.w, h: g.h, heights: g.heights };
  const emitPoly = (ring, hex) => {
    c.set(hex);
    drape(ring.flat(), grid, [], (poly, y, gx, gz) => {
      v2.length = 0; for (const [px, pz] of poly) v2.push(new THREE.Vector2(px, pz));
      const n = new THREE.Vector3(-gx, 1, -gz).normalize();
      for (const [a, b, d] of THREE.ShapeUtils.triangulateShape(v2, [])) {
        const pa = poly[a], pb = poly[b], pd = poly[d];
        const up = (pb[1] - pa[1]) * (pd[0] - pa[0]) - (pb[0] - pa[0]) * (pd[1] - pa[1]) > 0;
        for (const p of up ? [pa, pb, pd] : [pa, pd, pb]) { pos.push(p[0], y(p[0], p[1]), p[1]); nor.push(n.x, n.y, n.z); col.push(c.r, c.g, c.b); }
      }
    });
  };
  const quad = (a, b, cc, d, hex) => emitPoly([a, b, cc, d], hex);
  const band = (p, closed, half0, half1, hex) => {
    const n = p.length, last = closed ? n : n - 1;
    for (let i = 0; i < last; i++) {
      const a = p[i], b = p[(i + 1) % n], prev = p[(i + n - 1) % n], next = p[(i + 2) % n];
      const ta = norm(b[0] - (closed || i ? prev[0] : a[0]), b[1] - (closed || i ? prev[1] : a[1]));
      const tb = norm((closed || i + 1 < n - 1 ? next[0] : b[0]) - a[0], (closed || i + 1 < n - 1 ? next[1] : b[1]) - a[1]);
      quad([a[0] - ta[1] * half1, a[1] + ta[0] * half1], [b[0] - tb[1] * half1, b[1] + tb[0] * half1],
        [b[0] - tb[1] * half0, b[1] + tb[0] * half0], [a[0] - ta[1] * half0, a[1] + ta[0] * half0], hex);
    }
  };
  for (const w of h.walks) band(w.points, w.closed, -w.width / 2, w.width / 2, WALK);
  // The Polo Field's dirt track, 9 m wide inside the floor's edge.
  const P = h.polo, ca = Math.cos(P.angle), sa = Math.sin(P.angle);
  const ell = (da, n = 120) => Array.from({ length: n }, (_, k) => {
    const t = k * Math.PI * 2 / n, u = (P.a + da) * Math.cos(t), v = (P.b + da) * Math.sin(t);
    return [P.cx + ca * u - sa * v, P.cz + sa * u + ca * v];
  });
  const outer = ell(-2), inner = ell(-11), edge = ell(-11.4);
  for (let k = 0; k < outer.length; k++) {
    const k1 = (k + 1) % outer.length;
    quad(outer[k], outer[k1], inner[k1], inner[k], TRACK);
    quad(inner[k], inner[k1], edge[k1], edge[k], TRACK_EDGE);
  }
  // Spreckels: a concrete coping band round the basin. Every lake: the cut face from the ground at the
  // shore down under the water (concrete there, earth elsewhere), outer shores and island shores.
  for (const lake of h.lakes) {
    const concrete = lake.kind === 'concrete';
    if (concrete) {
      const ring = lake.ring, o = offsetRing(ring, h.coping.width);
      for (let i = 0; i < ring.length; i++) quad(ring[i], ring[(i + 1) % ring.length], o[(i + 1) % ring.length], o[i], COPING);
    }
    c.set(concrete ? COPING : EARTH);
    const face = concrete ? .78 : 1;
    for (const ring of [lake.ring, ...lake.holes]) for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length], steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])));
      for (let s = 0; s < steps; s++) {
        const p = [a[0] + (b[0] - a[0]) * s / steps, a[1] + (b[1] - a[1]) * s / steps];
        const q = [a[0] + (b[0] - a[0]) * (s + 1) / steps, a[1] + (b[1] - a[1]) * (s + 1) / steps];
        const yp = groundAt(g, p[0], p[1]), yq = groundAt(g, q[0], q[1]), bottom = lake.water - .45;
        if (Math.max(yp, yq) <= lake.water + .004) continue;
        // Face into the water: the far shore's cut is what a rider sees across the lake.
        let nn = norm(-(q[1] - p[1]), q[0] - p[0]);
        if (sdAt((p[0] + q[0]) / 2 + nn[0] * .4, (p[1] + q[1]) / 2 + nn[1] * .4) > 0) nn = [-nn[0], -nn[1]];
        const A = [p[0], yp, p[1]], B = [p[0], bottom, p[1]], C = [q[0], yq, q[1]], D = [q[0], bottom, q[1]];
        const cx = (B[1] - A[1]) * (C[2] - A[2]) - (B[2] - A[2]) * (C[1] - A[1]), cz = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
        for (const [x, y, z] of cx * nn[0] + cz * nn[1] > 0 ? [A, B, C, C, B, D] : [A, C, B, C, D, B]) {
          pos.push(x, y, z); nor.push(nn[0], 0, nn[1]); col.push(c.r * face, c.g * face, c.b * face);
        }
      }
    }
  }
  // Entrance ramps (Full): from 0.4 m onto the city sidewalk (its own top) down to the walk over 2.4 m,
  // 0.25 m stations; drawn and registered from the same vertices; the sides get a face to the ground.
  const ride = [], ramps = [];
  if (sidewalkLift) for (const w of h.walks) {
    const e = w.entrance; if (!e) continue;
    const half = w.width / 2, tx = -e.nz, tz = e.nx, rows = [];
    for (let t = -.4; t <= 2.4001; t += t < 0 ? .4 : .2) {
      const row = [];
      for (let s = -half; s <= half + 1e-6; s += w.width / 8) {
        const x = e.x + e.nx * t + tx * s, z = e.z + e.nz * t + tz * s;
        const lift = t <= 0 ? sidewalkLift(x, z) : sidewalkLift(e.x - e.nx * .05 + tx * s, e.z - e.nz * .05 + tz * s) * (1 - t / 2.4);
        row.push([x, groundAt(g, x, z) + Math.max(0, lift) + .002, z]);
      }
      rows.push(row);
    }
    c.set(WALK);
    for (let r = 0; r + 1 < rows.length; r++) for (let k = 0; k + 1 < rows[r].length; k++) {
      const a = rows[r][k], b = rows[r][k + 1], d = rows[r + 1][k], f = rows[r + 1][k + 1];
      for (const tri of [[a, d, b], [b, d, f]]) {
        // Face up (RideGeometry drops downward facets).
        const ux = tri[1][0] - tri[0][0], uz = tri[1][2] - tri[0][2], vx = tri[2][0] - tri[0][0], vz = tri[2][2] - tri[0][2];
        const t2 = uz * vx - ux * vz > 0 ? tri : [tri[0], tri[2], tri[1]];
        for (const p of t2) { pos.push(...p); nor.push(0, 1, 0); col.push(c.r, c.g, c.b); ride.push(...p); }
      }
    }
    for (const k of [0, rows[0].length - 1]) for (let r = 0; r + 1 < rows.length; r++) {
      const p = rows[r][k], q = rows[r + 1][k], gp = groundAt(g, p[0], p[2]), gq = groundAt(g, q[0], q[2]);
      for (const v of [p, [p[0], gp - .05, p[2]], q, q, [p[0], gp - .05, p[2]], [q[0], gq - .05, q[2]]]) {
        pos.push(...v); nor.push(tx * (k ? 1 : -1), 0, tz * (k ? 1 : -1)); col.push(c.r * .85, c.g * .85, c.b * .85);
      }
    }
    ramps.push(e.name);
  }
  if (ride.length) city.RideGeometry.addTriangles(new Float32Array(ride), null, 'pavement', { layered: true, source: 'gg-west entrance ramps' });
  // One mesh per tile (each triangle by its first vertex): near tiles only, nothing from afar.
  // The phone world's tiles are twice as wide: fewer draws, the few hundred extra triangles cost nothing.
  const tiles = new Map(), tile = prep.light ? PAVE_TILE * 2 : PAVE_TILE;
  for (let i = 0; i < pos.length; i += 9) {
    const key = Math.floor(pos[i] / tile) * 4096 + Math.floor(pos[i + 2] / tile);
    if (!tiles.has(key)) tiles.set(key, { pos: [], nor: [], col: [] });
    const t = tiles.get(key);
    for (let k = 0; k < 9; k++) { t.pos.push(pos[i + k]); t.nor.push(nor[i + k]); t.col.push(col[i + k]); }
  }
  const meshes = [];
  for (const t of tiles.values()) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(t.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(t.nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(t.col, 3));
    geo.computeBoundingSphere(); geo.computeBoundingBox();
    geo.userData.sfStaticGeometry = true;   // CPU copy released after upload (js/geometry-residency.js)
    const mesh = new THREE.Mesh(geo, pavingMaterial()); mesh.name = 'GG west walks and shores';
    mesh.userData.box = geo.boundingBox.clone(); mesh.receiveShadow = true; group.add(mesh); meshes.push(mesh);
  }
  return { meshes, ramps };
}

// Still water a few centimetres over the survey's level: a dark body, the sky by Fresnel, a darker
// band of the far shore's trees at grazing, a slow ripple in the reflection (the Palace lagoon's terms).
// Douglas-Peucker on a closed ring (keeps the first point and the farthest one from it).
function thin(ring, tol) {
  if (ring.length < 8) return ring;
  const far = ring.reduce((b, p, i) => (Math.hypot(p[0] - ring[0][0], p[1] - ring[0][1]) > Math.hypot(ring[b][0] - ring[0][0], ring[b][1] - ring[0][1]) ? i : b), 0);
  const keep = new Uint8Array(ring.length); keep[0] = keep[far] = 1;
  const pts = [...ring, ring[0]];
  const run = (i, j) => {
    let best = -1, d = tol;
    const [ax, az] = pts[i], [bx, bz] = pts[j], L = Math.hypot(bx - ax, bz - az) || 1;
    for (let k = i + 1; k < j; k++) { const e = Math.abs((bx - ax) * (az - pts[k][1]) - (ax - pts[k][0]) * (bz - az)) / L; if (e > d) { d = e; best = k; } }
    if (best > 0) { keep[best % ring.length] = 1; run(i, best); run(best, j); }
  };
  run(0, far); run(far, ring.length);
  return ring.filter((_, i) => keep[i]);
}

function buildWater(prep, group, city) {
  const { h } = prep, pos = [], idx = [];
  for (const lake of h.lakes) {
    // Slightly outside the cut (the ground beyond it is higher), so no gap at the shore.
    // Outlines thinned to 0.3 m (inside the 0.6 m the water runs under the bank): fewer far triangles.
    const ring = offsetRing(thin(lake.ring, .3), .6), holes = lake.holes.map(r => offsetRing(thin(r, .3), -.6));
    const v2 = ring.map(([x, z]) => new THREE.Vector2(x, z)), h2 = holes.map(r => r.map(([x, z]) => new THREE.Vector2(x, z)));
    const base = pos.length / 3;
    for (const [x, z] of [...ring, ...holes.flat()]) pos.push(x, lake.water, z);
    for (const t of THREE.ShapeUtils.triangulateShape(v2, h2)) idx.push(base + t[0], base + t[2], base + t[1]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx);
  geo.computeBoundingSphere(); geo.computeBoundingBox(); geo.userData.sfStaticGeometry = true;
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const V = cameraPosition.sub(positionWorld).normalize(), facing = V.y.clamp(0, 1);
  const ripple = sin(positionWorld.z.mul(.48).add(positionWorld.x.mul(2.1)).add(time.mul(.72))).mul(.18)
    .add(sin(positionWorld.x.mul(3.7).sub(time.mul(.5))).mul(.12));
  const fresnel = float(.02).add(facing.oneMinus().pow(5).mul(.98)).clamp(0, 1);
  const night = smoothstep(.48, 1.32, city.cityUniforms.uInteriorGlow);
  const body = vec3(.05, .078, .074);
  // Sky reflected through a little haze (photo W01: blue, never a swimming-pool blue).
  const sky = mix(city.cityUniforms.uSkyTopColor, vec3(.42, .47, .5), .45).mul(.85);
  const shore = smoothstep(.03, 0, facing).mul(.55);
  const reflection = mix(sky, vec3(.05, .075, .055), shore).mul(ripple.mul(.25).add(1));
  mat.colorNode = mix(body, reflection, fresnel.mul(.75).add(.18)).mul(night.mul(.78).oneMinus());
  const mesh = new THREE.Mesh(geo, mat); mesh.name = 'GG west lakes'; group.add(mesh);
  return mesh;
}


// Woodland on the eastern woodland's kit (same geometries and material: no new pipeline).
// Every tree is a trunk solid on both tiers (Light keeps the same subset rule as the east).
// Drawing streams by distance from the view camera, compacted per species into one instanced
// mesh each: near cards (Full) and their 20-triangle shadow proxies, then far cards;
// beyond them one canopy mesh of the whole belt (a few hundred triangles).
function buildWoodland(prep, group, city, kit) {
  const { h, trees: rec, light } = prep, all = h.count, matrix = new THREE.Object3D(), c = new THREE.Color();
  const MID = light ? MID_LIGHT : MID_FULL;
  const kept = [];
  for (let i = 0; i < all; i++) if (!light || rec[i * 7 + 6] < 96) kept.push(i);
  const n = kept.length, xs = new Float32Array(n), ys = new Float32Array(n), zs = new Float32Array(n), sp = new Uint8Array(n);
  const mats = new Float32Array(n * 16), cols = new Float32Array(n * 3), height = new Float32Array(n);
  const RADIUS = .023, BASE = -.045, FORK = .21;
  for (let t = 0; t < n; t++) {
    const k = kept[t] * 7, x = h.x0 + (rec[k] | rec[k + 1] << 8), z = h.z0 + (rec[k + 2] | rec[k + 3] << 8);
    const tall = rec[k + 4], s = rec[k + 5], seed = rec[k + 6], y = city.Terrain.groundAt(x, z), yaw = seed * Math.PI * 2 / 256;
    xs[t] = x; ys[t] = y; zs[t] = z; sp[t] = s; height[t] = tall;
    const r = RADIUS * tall, corners = [];
    for (let j = 0; j < 8; j++) corners.push({ x: x + Math.sin(yaw + j * Math.PI / 4) * r, z: z + Math.cos(yaw + j * Math.PI / 4) * r });
    city.RideGeometry.addRegionalPrism(corners, y + tall * BASE, y + tall * FORK, { support: false });
    matrix.position.set(x, y, z); matrix.rotation.set(0, yaw, 0); matrix.scale.setScalar(tall); matrix.updateMatrix();
    matrix.matrix.toArray(mats, t * 16);
    c.setRGB(.79 + seed % 13 * .022, .83 + seed % 9 * .028, .76 + seed % 7 * .042);
    // The phone world sees these trees only as far cards: give them the dark belt's tone.
    if (light) c.multiplyScalar(.62);
    c.toArray(cols, t * 3);
  }
  // Cells of 64 m, trees sorted by species inside each.
  const cells = new Map();
  for (let t = 0; t < n; t++) {
    const key = Math.floor(xs[t] / CELL) * 4096 + Math.floor(zs[t] / CELL);
    if (!cells.has(key)) cells.set(key, { x: (Math.floor(xs[t] / CELL) + .5) * CELL, z: (Math.floor(zs[t] / CELL) + .5) * CELL, trees: [[], [], []], top: 0 });
    const cell = cells.get(key); cell.trees[sp[t]].push(t); cell.top = Math.max(cell.top, city.Terrain.groundAt(xs[t], zs[t]) + height[t]);
  }
  const list = [...cells.values()];
  for (const cell of list) { cell.y = city.Terrain.groundAt(cell.x, cell.z); cell.sphere = new THREE.Sphere(new THREE.Vector3(cell.x, (cell.y + cell.top) / 2, cell.z), 50 + (cell.top - cell.y) / 2); }
  const stream = (geometry, material, name, colour, count = n) => {
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, count));
    mesh.name = name; mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = true;
    if (colour) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, count) * 3), 3);
    mesh.instanceMatrix.setUsage(THREE.StreamDrawUsage); // rewrites are flagged; dynamic usage re-uploads every render
    group.add(mesh); return mesh;
  };
  const per = s => list.reduce((m, cell) => m + cell.trees[s].length, 0);
  const near = light ? [] : [0, 1, 2].map(s => stream(kit.species[s].near, kit.material, `GGW ${['cypress', 'pine', 'gum'][s]} near`, true, per(s)));
  const mid = [0, 1, 2].map(s => stream(kit.species[s].far, kit.material, `GGW ${['cypress', 'pine', 'gum'][s]} far`, true, per(s)));
  let proxy = null;
  if (!light) {
    proxy = stream(kit.shadowGeometry, kit.shadowMaterial, 'GGW woodland shadow', false);
    proxy.castShadow = true; proxy.layers.set(city.SHADOW_PROXY_LAYER ?? 3); proxy.userData.shadowProxy = true;
  }
  const copy = (mesh, t, slot, colour) => {
    mesh.instanceMatrix.array.set(mats.subarray(t * 16, t * 16 + 16), slot * 16);
    if (colour) mesh.instanceColor.array.set(cols.subarray(t * 3, t * 3 + 3), slot * 3);
  };
  // Compile with one instance each; the first view camera update fills them.
  for (const s of [0, 1, 2]) for (const set of [near, mid]) {
    if (!set[s]) continue;
    const t = list.find(cell => cell.trees[s].length)?.trees[s][0];
    if (t !== undefined) copy(set[s], t, 0, !!set[s].instanceColor); else set[s].visible = false;
  }
  if (proxy && n) copy(proxy, 0, 0, false);

  // Canopy beyond the streams: a heightfield over occupied cells with walls at the belt edge.
  const canopy = (() => {
    const pos = [], key = (i, j) => i * 4096 + j, have = new Map();
    for (let t = 0; t < n; t++) {
      const k = key(Math.floor(xs[t] / CANOPY), Math.floor(zs[t] / CANOPY));
      if (!have.has(k)) have.set(k, { x: (Math.floor(xs[t] / CANOPY) + .5) * CANOPY, z: (Math.floor(zs[t] / CANOPY) + .5) * CANOPY, top: 0, n: 0 });
      const cell = have.get(k); cell.top += ys[t] + height[t] * .86; cell.n++;
    }
    for (const [k, cell] of have) { if (cell.n < 4) have.delete(k); else cell.top /= cell.n; }
    const corner = new Map();
    const top = (i, j) => {
      const k = key(i, j); if (corner.has(k)) return corner.get(k);
      let sum = 0, m = 0;
      for (const [a, b] of [[i - 1, j - 1], [i, j - 1], [i - 1, j], [i, j]]) { const cell = have.get(key(a, b)); if (cell) { sum += cell.top - 4; m++; } }
      // Corners pushed off the grid and the edge dropped towards the ground: a ragged crown line, not a slab.
      const jx = ((i * 73 + j * 31) % 17 - 8) * 1.6, jz = ((i * 29 + j * 61) % 13 - 6) * 1.9;
      const x = i * CANOPY + (m === 4 ? jx * .5 : jx), z = j * CANOPY + (m === 4 ? jz * .5 : jz), ground = city.Terrain.groundAt(x, z);
      const y = m === 4 ? sum / m : ground + (sum / m - ground) * (m === 1 ? .2 : m === 2 ? .45 : .7);
      const v = [x, y + ((i * 7 + j * 13) % 7 - 3) * 1.4, z]; corner.set(k, v); return v;
    };
    for (const [k, cell] of have) {
      const i = Math.floor(cell.x / CANOPY), j = Math.floor(cell.z / CANOPY);
      const a = top(i, j), b = top(i + 1, j), cc = top(i + 1, j + 1), d = top(i, j + 1);
      pos.push(...a, ...d, ...b, ...b, ...d, ...cc);
      for (const [di, dj, p, q] of [[0, -1, a, b], [1, 0, b, cc], [0, 1, cc, d], [-1, 0, d, a]]) {
        if (have.has(key(i + di, j + dj))) continue;
        const gp = city.Terrain.groundAt(p[0], p[2]) + 2, gq = city.Terrain.groundAt(q[0], q[2]) + 2;
        pos.push(...p, ...q, p[0], gp, p[2], q[0], gq, q[2], p[0], gp, p[2], ...q);
      }
    }
    // Colour per vertex: the belt's dark cypress and pine greens with lighter gum crowns mottled in
    // (from Twin Peaks and the avenues the belt reads darker than the meadows and lawns round it).
    const tones = [0x2b4325, 0x334c2a, 0x3c5631, 0x566a4a].map(hex => new THREE.Color(hex)), col = [];
    for (let i = 0; i < pos.length; i += 3) {
      const r = Math.abs(Math.sin(pos[i] * .0173 + pos[i + 2] * .0311) * 43758.5453) % 1;
      const t = tones[Math.min(3, Math.floor(r * 4.6))], wall = (i / 3) % 6 >= 0 && pos[i + 1] < city.Terrain.groundAt(pos[i], pos[i + 2]) + 3 ? .7 : 1;
      col.push(t.r * wall, t.g * wall, t.b * wall);
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals(); geo.computeBoundingSphere(); geo.computeBoundingBox(); geo.userData.sfStaticGeometry = true;
    const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide });
    // Only beyond the streams: within MID of the camera the trees themselves are drawn.
    mat.colorNode = Fn(() => {
      If(positionWorld.xz.sub(cameraPosition.xz).length().lessThan(MID - 25), () => { Discard(); });
      return vertexColor();
    })();
    const mesh = new THREE.Mesh(geo, mat); mesh.name = 'GGW canopy (far)'; mesh.castShadow = false; mesh.receiveShadow = false;
    group.add(mesh); return mesh;
  })();

  const probe = new THREE.Sphere(), volume = new THREE.Frustum(), clip = new THREE.Matrix4(), last = new THREE.Vector3(1e9, 0, 0), lastDir = new THREE.Vector3();
  const dir = new THREE.Vector3();
  function update(camera) {
    camera.getWorldDirection(dir);
    if (camera.position.distanceToSquared(last) < 9 && dir.dot(lastDir) > .995) return;
    last.copy(camera.position); lastDir.copy(dir);
    clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    volume.setFromProjectionMatrix(clip, camera.coordinateSystem, camera.reversedDepth);
    const counts = [[0, 0, 0], [0, 0, 0]]; let shadows = 0;
    for (const cell of list) {
      const d = Math.hypot(cell.x - camera.position.x, cell.z - camera.position.z);
      if (d > MID + 46) continue;
      const seen = volume.intersectsSphere(cell.sphere), close = !light && d < NEAR + 46;
      for (let s = 0; s < 3; s++) for (const t of cell.trees[s]) {
        const td = Math.hypot(xs[t] - camera.position.x, zs[t] - camera.position.z);
        if (proxy && td < NEAR) copy(proxy, t, shadows++, false);
        if (!seen || td > MID) continue;
        // Each tree's own crown sphere against the view (cells are coarse).
        probe.center.set(xs[t], ys[t] + height[t] * .6, zs[t]); probe.radius = height[t] * .45;
        if (!volume.intersectsSphere(probe)) continue;
        if (close && td < NEAR) copy(near[s], t, counts[0][s]++, true);
        else copy(mid[s], t, counts[1][s]++, true);
      }
    }
    const publish = (mesh, count) => {
      if (!mesh) return;
      mesh.count = count; mesh.visible = count > 0;
      if (count) {
        mesh.instanceMatrix.clearUpdateRanges(); mesh.instanceMatrix.addUpdateRange(0, count * 16); mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) { mesh.instanceColor.clearUpdateRanges(); mesh.instanceColor.addUpdateRange(0, count * 3); mesh.instanceColor.needsUpdate = true; }
      }
    };
    for (let s = 0; s < 3; s++) { publish(near[s], counts[0][s]); publish(mid[s], counts[1][s]); }
    publish(proxy, shadows);
  }
  return { update, canopy, count: n };
}

// Simple honest shapes (photos W03-W05): the Murphy Windmill, the Polo Field's stand, the Bison
// Paddock's fence with a few static bison, and bollards where the car-free route meets car roads.
// Each is one merged draw near (registered solids as drawn); the mill alone has a far silhouette.
function buildLandmarks(prep, group, city, light, disposables) {
  const { h, g } = prep, items = [];
  const mat = hex => new THREE.MeshStandardNodeMaterial({ color: hex, roughness: .9 });
  const site = (name, x, z, build) => {
    const kit = city.createLandmarkParts(), near = new THREE.Group(); near.name = name;
    build(kit);
    kit.build(near, name, { shadow: false });
    mergeDrawn(near, m => m.userData.keepOwn === true, disposables, true, name);
    near.traverse(o => { if (o.isMesh) { o.geometry.computeBoundingBox(); o.geometry.userData.sfStaticGeometry = true; } });
    group.add(near); near.updateMatrixWorld(true); items.push({ near, x, z, box: new THREE.Box3().setFromObject(near) });
    return near;
  };
  // Murphy Windmill (W03): slate-grey shingled tower tapering from its stone base, a deep timber gallery
  // on raking struts, a dark cap and four white lattice sails facing the lawn to the south-west.
  const M = h.murphy, my = groundAt(g, M.x, M.z);
  const stand = h.arrivals.find(a => a.id === 'murphy-windmill');   // the sails face the map arrival
  const facing = stand ? Math.atan2(stand.x - M.x, stand.z - M.z) : Math.atan2(-28.9, 34.5);
  const sails = [];
  site('Murphy Windmill', M.x, M.z, kit => {
    const stone = mat(0x6f6a62), shingle = mat(0x4b5458), timber = mat(0x55392a), cap = mat(0x34393a), sail = mat(0xe4e1d8);
    kit.cyl(stone, M.x, my - 1.5, M.z, 8.2, 7.6, 7.3, 16);
    kit.cyl(shingle, M.x, my + 5.8, M.z, 6.6, 3.7, 17.5, 8);
    kit.cyl(timber, M.x, my + 6.2, M.z, 10.2, 10.2, .45, 24);
    for (let k = 0; k < 16; k++) {
      const a = k * Math.PI / 8, c = Math.cos(a), s = Math.sin(a);
      kit.beam(timber, [M.x + c * 10, my + 6.65, M.z + s * 10], [M.x + c * 10, my + 7.7, M.z + s * 10], .07, .07, false);
      const b = (k + 1) * Math.PI / 8;
      kit.beam(timber, [M.x + c * 10, my + 7.7, M.z + s * 10], [M.x + Math.cos(b) * 10, my + 7.7, M.z + Math.sin(b) * 10], .06, .06, false);
      kit.beam(timber, [M.x + c * 9.8, my + 6.2, M.z + s * 9.8], [M.x + c * 7.7, my + 2.4, M.z + s * 7.7], .16, .16, false);
    }
    kit.lathe(cap, [[4.1, 0], [4.3, .4], [3.9, 1.7], [2.6, 3.1], [.8, 3.8], [.01, 3.85]], M.x, my + 23.3, M.z, 16);
    const hub = [M.x + Math.sin(facing) * 4.9, my + 24.1, M.z + Math.cos(facing) * 4.9];
    kit.beam(timber, [M.x, my + 24.1, M.z], hub, .7);
    const rx = Math.cos(facing), rz = -Math.sin(facing);
    for (let arm = 0; arm < 4; arm++) {
      const ang = .3 + arm * Math.PI / 2, c = Math.cos(ang), s = Math.sin(ang);
      const tip = (u, v) => [hub[0] + rx * (c * u - s * v), hub[1] + s * u + c * v, hub[2] + rz * (c * u - s * v)];
      kit.beam(timber, tip(0, 0), tip(16.5, 0), .32, .27, false);
      kit.beam(sail, tip(4, 1.7), tip(16.5, 1.7), .12, .12, false);
      for (let u = 4; u <= 16.5; u += 1.1) kit.beam(sail, tip(u, 0), tip(u, 1.7), .12, .12, false);
      sails.push([tip(0, 0), tip(16.5, 0), tip(16.5, 1.7), tip(4, 1.7)]);
    }
  });
  // Far: tower, cap and sails as a few dozen coloured triangles (from 450 m; the whole near mill otherwise).
  const far = (() => {
    const parts = [], push = (geo, hex) => { const g2 = geo.index ? geo.toNonIndexed() : geo.clone(), c = new THREE.Color(hex), n = g2.attributes.position.count;
      const colour = new Float32Array(n * 3); for (let i = 0; i < n; i++) colour.set([c.r, c.g, c.b], i * 3);
      g2.setAttribute('color', new THREE.BufferAttribute(colour, 3)); g2.deleteAttribute('uv'); g2.deleteAttribute('normal'); parts.push(g2); geo.dispose(); };
    push(new THREE.CylinderGeometry(3.7, 8, 24.8, 8, 1, true).translate(M.x, my + 10.9, M.z), 0x4b5458);
    push(new THREE.ConeGeometry(4.3, 3.9, 8).translate(M.x, my + 25.2, M.z), 0x34393a);
    for (const [a, b, c2, d] of sails) {
      const s = new THREE.BufferGeometry(); s.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c2, ...a, ...c2, ...d], 3)); push(s, 0xd8d5cc);
    }
    const pos = [], col = [];
    for (const p of parts) { pos.push(...p.attributes.position.array); col.push(...p.attributes.color.array); p.dispose(); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.computeVertexNormals(); geo.computeBoundingSphere(); geo.computeBoundingBox();
    geo.userData.sfStaticGeometry = true;
    const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }); disposables.push(m);
    const mesh = new THREE.Mesh(geo, m); mesh.name = 'Murphy Windmill · far'; mesh.visible = false; group.add(mesh); return mesh;
  })();
  // The Polo Field's stand: four concrete tiers on the north bank, facing the field.
  const P = h.polo, ca = Math.cos(P.angle), sa = Math.sin(P.angle);
  const nx = sa, nz = -ca;                         // unit normal towards the north bank (v negative)
  const cx = P.cx + sa * (P.b + 7.5), cz = P.cz - ca * (P.b + 7.5);
  site('Polo Field stand', cx, cz, kit => {
    const concrete = mat(0xa8a399), bench = mat(0x6c5a47), yaw = -P.angle;   // local x along the field
    let low = Infinity;
    for (const t of [-20, 0, 20]) for (const d of [-1, 0, 8]) low = Math.min(low, groundAt(g, cx + ca * t + nx * d, cz + sa * t + nz * d));
    for (let k = 0; k < 4; k++) {
      const d = 1.1 + k * 2.1, top = low + .45 * (k + 1);
      kit.box(concrete, cx + nx * d, (top + low - .6) / 2, cz + nz * d, 40, top - low + .6, 2.1, yaw);
      kit.box(bench, cx + nx * (d - .55), top + .22, cz + nz * (d - .55), 39, .08, .4, yaw);
    }
  });
  // The Bison Paddock: a 2.4 m chain-link fence (posts, rails; the mesh as a see-through panel, solid
  // to the wheel) round the authored paddock, and five static bison (drawn only: nobody gets in).
  const ring = h.paddock, panels = [], fence = [];
  site('Bison Paddock', ring[0][0], ring[0][1], kit => {
    const steel = mat(0x4d5250), fur = mat(0x3a281c), dark = mat(0x22180f);
    for (let i = 0; i < ring.length; i++) {
      // Light: 8 m bays, square posts, two rails (a fifth of the triangles; the chain link is the same).
      const a = ring[i], b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(L / (light ? 8 : 3));
      for (let k = 0; k < n; k++) {
        const p = [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n], q = [a[0] + (b[0] - a[0]) * (k + 1) / n, a[1] + (b[1] - a[1]) * (k + 1) / n];
        const gp = groundAt(g, p[0], p[1]), gq = groundAt(g, q[0], q[1]);
        kit.cyl(steel, p[0], gp - .3, p[1], .05, .05, 2.75, light ? 4 : 6);
        for (const y of light ? [2.38, .9] : [2.38, 1.2, .06]) kit.beam(steel, [p[0], gp + y, p[1]], [q[0], gq + y, q[1]], .035, .035, false);
        panels.push([p, q, gp, gq]);
      }
    }
    const [x0, z0] = ring.reduce((s, p) => [s[0] + p[0] / ring.length, s[1] + p[1] / ring.length], [0, 0]);
    [[-38, -6, .4], [-22, 9, 2.2], [-5, -4, 4.1], [18, 6, 1.1], [33, -3, 5.6]].forEach(([u, v, yaw]) => {
      const x = x0 + u, z = z0 + v, y = groundAt(g, x, z), c = Math.cos(yaw), s = Math.sin(yaw);
      const at = (f, l, hgt) => [x + s * f + c * l, y + hgt, z + c * f - s * l];
      const part = (m, f, hgt, w, ht, l) => kit.add(m, new THREE.BoxGeometry(w, ht, l), kit.at(...at(f, 0, hgt), yaw), null, false);
      part(fur, 0, 1.15, 1.1, 1.0, 2.5); part(fur, .55, 1.55, 1.2, .8, 1.3); part(dark, 1.6, 1.15, .7, .75, .7);
      for (const [f, l] of [[.9, .38], [.9, -.38], [-.95, .38], [-.95, -.38]]) kit.add(dark, new THREE.BoxGeometry(.2, .7, .2), kit.at(...at(f, l, .35), yaw), null, false);
    });
  });
  // The chain-link mesh: one see-through panel per bay, registered as a thin solid (the fence is closed).
  {
    const pos = [];
    for (const [p, q, gp, gq] of panels) {
      pos.push(p[0], gp + .06, p[1], q[0], gq + .06, q[1], q[0], gq + 2.38, q[1], p[0], gp + .06, p[1], q[0], gq + 2.38, q[1], p[0], gp + 2.38, p[1]);
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      city.RideGeometry.addBox({ x: (p[0] + q[0]) / 2, y: (gp + gq) / 2 + 1.2, z: (p[1] + q[1]) / 2 },
        { x: L / 2, y: 1.25, z: .03 }, Math.atan2(-(q[1] - p[1]), q[0] - p[0]), { wheelSweep: true });
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals(); geo.computeBoundingSphere(); geo.computeBoundingBox(); geo.userData.sfStaticGeometry = true;
    const m = new THREE.MeshBasicNodeMaterial({ color: 0x2c3230, transparent: true, opacity: .32, side: THREE.DoubleSide, depthWrite: false });
    m.forceSinglePass = true;   // a transparent double-sided mesh is otherwise drawn twice (back, then front)
    disposables.push(m);
    const mesh = new THREE.Mesh(geo, m); mesh.name = 'Bison Paddock · chain link'; group.add(mesh);
    items.push({ near: mesh, x: ring[0][0], z: ring[0][1], box: geo.boundingBox.clone() });
  }
  // Bollards: posts across a car-free drive 8 m in from a car road: a 3 m gap on the centre line (a rider
  // heading in passes without aiming), then 2.2 m apart to the kerbs.
  if (h.bollards.length) site('GG west bollards', h.bollards[0][0], h.bollards[0][1], kit => {
    const green = mat(0x2f3c34);
    for (const [x, z, ux, uz, half] of h.bollards) for (let k = 0; 1.5 + k * 2.2 <= half - .5; k++) for (const s of [-1.5 - k * 2.2, 1.5 + k * 2.2]) {
      const px = x - uz * s, pz = z + ux * s;
      kit.cyl(green, px, groundAt(g, px, pz) - .2, pz, .11, .11, 1.15, light ? 4 : 8);
    }
  });
  // Light: the stand, the paddock (posts, rails, bison) and the bollards are one draw (one matte vertex-coloured
  // material each): shown within reach of any of them.
  if (light) {
    const names = ['Polo Field stand', 'Bison Paddock', 'GG west bollards'];
    const joined = items.filter(i => names.includes(i.near.name) && i.near.isGroup);
    const meshes = joined.flatMap(i => i.near.children.filter(o => o.isMesh));
    if (meshes.length > 1) {
      let count = 0; for (const m of meshes) count += m.geometry.attributes.position.count;
      const pos = new Float32Array(count * 3), col = new Float32Array(count * 3), nor = new Float32Array(count * 3);
      let at = 0;
      for (const m of meshes) {
        const ga = m.geometry.attributes;
        pos.set(ga.position.array, at * 3); col.set(ga.color.array, at * 3); nor.set(ga.normal.array, at * 3); at += ga.position.count;
        m.parent.remove(m); m.geometry.dispose();
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.computeBoundingSphere(); geo.computeBoundingBox(); geo.userData.sfStaticGeometry = true;
      const mesh = new THREE.Mesh(geo, meshes[0].material); mesh.name = 'GG west pieces · matte'; mesh.receiveShadow = true;
      for (const m of meshes.slice(1)) if (m.material !== meshes[0].material) disposables.push(m.material);
      const near = new THREE.Group(); near.name = 'GG west pieces'; near.add(mesh); group.add(near);
      for (const i of joined) group.remove(i.near);
      // Bollards one by one, the stand and the paddock by their boxes: shown when any of them is within reach.
      const parts = [...joined.filter(i => i.near.name !== 'GG west bollards').map(i => i.box),
        ...h.bollards.map(([x, z, , , half]) => new THREE.Box3(new THREE.Vector3(x - half, -1e3, z - half), new THREE.Vector3(x + half, 1e3, z + half)))];
      items.splice(0, items.length, ...items.filter(i => !joined.includes(i)), { near, x: 0, z: 0, box: geo.boundingBox.clone(), parts });
    }
  }
  return { items, far, mill: M };
}

export function buildGGWest(scene, city, light, prep, kit) {
  if (!prep) return null;
  const { h, field } = prep, disposables = [];
  const group = new THREE.Group(); group.name = 'SFGGWest'; scene.add(group);
  const paving = buildPaving(prep, group, city, prep.sidewalkLift);
  prep.sidewalkLift = null;
  const water = buildWater(prep, group, city);
  const woodland = kit ? buildWoodland(prep, group, city, kit) : null;
  const marks = buildLandmarks(prep, group, city, light, disposables);
  // Ground: R forest floor and wet meadows, G paving seen from afar, B lake signed distance, A override.
  const tex = new THREE.DataTexture(field, h.w, h.h, THREE.RGBAFormat);
  tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
  // Phone memory: once uploaded the bytes are not needed again (the lakes keep their own copy).
  tex.onUpdate = () => { tex.onUpdate = null; queueMicrotask(() => { tex.image = { width: h.w, height: h.h, data: null }; prep.field = null; }); };
  const f = texture(tex, positionWorld.xz.sub(vec2(h.x0, h.z0)).div(vec2(h.w * h.cell, h.h * h.cell)));
  const asphalt = tslColor(0x56554f), duff = tslColor(0x3d3424);
  const ground = (base, detail) => Fn(() => {
    // The shore: terrain inside a lake is not drawn (the water and the cut face are).
    If(f.b.lessThan(127.5 / 255).and(f.a.greaterThan(.5)), () => { Discard(); });
    const lawn = mix(city.parkLawnAlbedo('meadow'), duff, smoothstep(.15, .85, f.r)).mul(detail);
    return mix(base, mix(lawn, asphalt.mul(detail.mul(.4).add(.62)), f.g), f.a);
  })();
  // Walks are clipped into the 8 m ground triangles: beyond the regional 8 m ring (and the phone
  // world's near patch) the coarser terrain is drawn and the field's paving paint carries them.
  const reach = light ? 250 : 450, marksReach = light ? 300 : 450;
  function update(camera) {
    const p = camera.position;
    for (const mesh of paving.meshes) mesh.visible = mesh.userData.box.distanceToPoint(p) < reach;
    // By each site's own box: the bollards are spread over the whole park in one draw.
    for (const item of marks.items) item.near.visible = item.parts ? item.parts.some(b => b.distanceToPoint(p) < marksReach) : item.box.distanceToPoint(p) < marksReach;
    const millNear = Math.hypot(p.x - marks.mill.x, p.z - marks.mill.z) < marksReach;
    marks.far.visible = !millNear;
    woodland?.update(camera);
  }
  function dispose() {
    tex.dispose();
    for (const d of disposables) d.dispose?.();
    group.traverse(o => { if (o.isInstancedMesh) o.dispose(); });
  }
  return { ground, update, dispose, group, trees: woodland?.count ?? 0, ramps: paving.ramps };
}
