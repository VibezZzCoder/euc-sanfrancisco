import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { siteFixture } from './helpers/downtown.mjs';

// The plaza frame of js/sf-civic-center.js: u across the axis (+ south), d along it (+ east) from the dome's centre.
const CX = -1512.2, CZ = 1048.75, NX = .9874, NZ = -.158, TX = .158, TZ = .9874;
const at = (u, d) => [CX + TX * u + NX * d, CZ + TZ * u + NZ * d];

function built() {
  const f = siteFixture('sf-civic-center');
  vm.runInContext(readFileSync(new URL('../js/drape.js', import.meta.url), 'utf8'), vm.createContext(Object.assign({}, { window: { NYC: f.city } })));
  f.city.lampPools = { added: [], add(...a) { this.added.push(a); } };
  // record every registered support surface the site adds (for the facet census)
  const R = f.city.RideGeometry, registered = [], add = R.addTriangles;
  R.addTriangles = (pos, idx, surface, options = {}) => { registered.push({ pos: Array.from(pos), idx: idx ? Array.from(idx) : null, surface, source: options.source }); return add(pos, idx, surface, options); };
  const stats = f.city.buildCivicCenter(f.group, f.materials);
  R.addTriangles = add;
  return { ...f, stats, registered };
}

test('City Hall plaza keeps a clear axial walk through both groves and the flagpole rows', () => {
  const { group, core } = built();
  for (const u of [-9, -6, -3, 0, 3, 6, 9]) {
    for (let d = 90; d < 200; d += 2) {
      const [x, z] = at(u, d);
      const hit = new core.Raycaster(new core.Vector3(x, 60, z), new core.Vector3(0, -1, 0)).intersectObjects(group.children, false);
      // only the walk's own surface may be under the axis (no draped strip lies inside |u| < 13)
      assert.equal(hit.length, 0, `something stands on the axial walk at u ${u}, d ${d}`);
    }
  }
});

test('the site owns its blocks\' lawns and tops: no page lawn, convex top cuts under every lawn and strip, inside its blocks', () => {
  const { city, group } = built();
  const plaza = city.blockAt(...at(0, 120)), hall = city.blockAt(...at(0, 56)), un = city.blockAt(...at(-50, 545));
  assert.ok(plaza && hall && un && new Set([plaza, hall, un]).size === 3);
  for (const b of [plaza, hall, un]) assert.equal(city.coreSiteLawns(b).length, 0);
  assert.equal(city.coreSiteLawns(city.BLOCKS[0]), null);
  const lawns = group.getObjectByName('Civic Center lawns');
  assert.ok(lawns, 'the site draws its lawns');
  const p = lawns.geometry.attributes.position;
  for (let i = 0; i < p.count; i += 7) assert.ok([plaza, hall].includes(city.blockAt(p.getX(i), p.getZ(i))), 'lawn vertex outside its blocks');
  const cuts = city.coreSiteTopCuts();
  assert.ok(cuts.length >= 40);
  // every lawn vertex lies inside some top cut (the sidewalk top under it is removed, never hidden)
  const inside = (c, x, z) => c.planes.every(q => q[0] * x + q[2] * z + q[3] >= -1e-6);
  for (let i = 0; i < p.count; i += 11) assert.ok(cuts.some(c => inside(c, p.getX(i), p.getZ(i))), 'lawn over an uncut top');
});

test('kerb ramps at both ends of the Polk crossing and at the Larkin crossing, on the axis, with eased flares', () => {
  const { city } = built();
  const plaza = city.blockAt(...at(0, 120)), hall = city.blockAt(...at(0, 56));
  const p = city.coreSiteRamps(plaza), h = city.coreSiteRamps(hall), C = city.CURB_H;
  assert.equal(typeof p, 'function'); assert.equal(typeof h, 'function');
  assert.ok(Math.abs(p(...at(0, 84.4)) - C) < 1e-3 && Math.abs(p(...at(2.5, 207.45)) - C) < 1e-3 && Math.abs(h(...at(-2, 62.9)) - C) < 1e-3);
  assert.equal(p(...at(0, 87.5)), 0); assert.equal(p(...at(6.1, 84.4)), 0); assert.equal(p(...at(0, 120)), 0);
  // steepest slope of the lowering, along and across, sampled at 5 cm: under 10%
  let worst = 0;
  for (let u = -6.5; u <= 6.5; u += .05) for (let d = 84.4; d <= 87.6; d += .05) {
    const g = p(...at(u, d));
    worst = Math.max(worst, Math.abs(p(...at(u + .05, d)) - g) / .05, Math.abs(p(...at(u, d + .05)) - g) / .05);
  }
  assert.ok(worst < .08, `ramp slope ${worst}`);
  assert.equal(city.coreSiteRamps(city.BLOCKS[0]), null);
});

test('UN Plaza: one draw; the fountain is shallow and solid only where drawn, with step exits', () => {
  const { city, group, registered } = built();
  assert.ok(!!group.getObjectByName('UN Plaza') && !group.getObjectByName('UN Plaza brick') && !group.getObjectByName('UN Plaza lanterns')); // one draw
  const F = city.civicFountain, ring = F.FOUNT.map(([u, d]) => { const [x, z] = at(u, d); return { x, z }; });
  const inPoly = (poly, x, z) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j];
    if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) c = !c; } return c; };
  // no invisible wall: every prism over the basin stops at the coping's top there (the coping's own band)
  const cope = Math.max(...F.FOUNT.map(([u, d]) => F.brickLevel(u, d))) + F.COPE;
  for (const p of city.ride.prisms) {
    if (!p.outer.some(q => inPoly(ring, q.x, q.z))) continue;
    assert.ok(p.maxY <= cope + 1e-6, `prism up to ${p.maxY} over the basin (coping ${cope})`);
  }
  // every registered top inside the coping: the beds 28 cm below the coping's top, or a slab top
  const tops = [];
  for (const { pos, idx } of registered) {
    const m = idx ? idx.length : pos.length / 3, v = (k) => { const i = (idx ? idx[k] : k) * 3; return [pos[i], pos[i + 1], pos[i + 2]]; };
    for (let t = 0; t < m; t += 3) tops.push([v(t), v(t + 1), v(t + 2)]);
  }
  const heights = (x, z) => tops.filter(([a, b, c]) => {
    const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]); if (Math.abs(det) < 1e-12) return false;
    const l1 = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det, l2 = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det;
    return l1 >= 0 && l2 >= 0 && 1 - l1 - l2 >= 0;
  }).map(([a, b, c]) => { const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    const l1 = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det, l2 = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det;
    return l1 * a[1] + l2 * b[1] + (1 - l1 - l2) * c[1]; });
  const inner = F.inset.map(([u, d]) => { const [x, z] = at(u, d); return { x, z }; });
  let n = 0;
  for (let u = -30.8; u < -14.4; u += .9) for (let d = 511; d < 537.5; d += .9) {
    const [x, z] = at(u, d);
    if (!inPoly(inner, x, z)) continue;
    const hs = heights(x, z), bed = F.brickLevel(u, d) + F.BED;
    n++;
    assert.ok(hs.some(h => Math.abs(h - bed) < .01), `no bed at u ${u.toFixed(1)}, d ${d.toFixed(1)}`);
  }
  assert.ok(n > 400);
  // the exits: bed → step slab → coping, each 15 cm or less
  for (const [u, d, w, l, h] of F.SLABS.slice(0, 3)) {
    const c = F.brickLevel(u, d);
    assert.ok(h <= .15 && (F.COPE - F.BED) - h <= .15, `exit at ${u}, ${d}`);
    const [x, z] = at(u, d);
    const box = city.ride.solids.find(b => Math.hypot(b.centre.x - x, b.centre.z - z) < .01);
    assert.ok(box && Math.abs(box.centre.y + box.halfExtents.y - (c + F.BED + h)) < .01, `exit slab solid and top at ${u}, ${d}`);
    assert.ok(box.centre.y - box.halfExtents.y < c + F.BED, 'the slab stands on (into) the beds: nothing under it');
  }
});

test('trees, flagpoles, lanterns, benches and fences are registered as drawn; lamps get pools', () => {
  const { city, stats } = built();
  // 3 grove rows x 16 trees x 2 sides trunks, 18 flagpoles (base + pole), lanterns, swing posts, fence panels
  assert.ok(city.ride.prisms.length >= 96 + 36 + 20, `prisms ${city.ride.prisms.length}`);
  assert.ok(city.lampPools.added.length >= 20);
  assert.ok(stats.draws <= 12, `draws ${stats.draws}`);
});

test('each entrance flight meets the kerb top at its foot and the landing at its top, within one riser', () => {
  const { city } = built();
  const fronts = city.civicCenterFronts;
  assert.equal(fronts.length, 2);
  const T = city.Terrain;
  for (const f of fronts) {
    assert.ok(f.L - f.foot > .85 && f.L - f.foot < .95);
    for (let u = -f.HALF; u <= f.HALF; u += 1) {
      const [x, z] = at(u, f.side * (f.footD + .3));
      const kerb = T.groundAt(x, z) + city.CURB_H;
      assert.ok(f.foot - kerb >= -1e-6 && f.foot - kerb < .16, `foot lip ${(f.foot - kerb).toFixed(3)} at u ${u}`);
    }
  }
});

test('facet census: every registered walking surface of the site is within its design grade', () => {
  const { registered } = built();
  const toUD = (x, z) => [(x - CX) * TX + (z - CZ) * TZ, (x - CX) * NX + (z - CZ) * NZ];
  // ramp zones (eased kerb ramps and the court-end drop: their own design, ≤ 8% plus the ground's fall to the kerb)
  const kT = [-.5871, .8094], kN = [-.8094, -.5871];
  const rampZone = (u, d) => (Math.abs(u) < 6.5 && (d > 83 && d < 88 || d > 203.5 && d < 209 || d > 59 && d < 64))
    || (d > 504 && d < 512 && u > -12 && u < 14)
    || (Math.abs(u * kT[0] + (d - 537.36) * kT[1]) < 6.5 && ((u - 21.3) * kN[0] + (d - 508) * kN[1]) < 3.5 && d > 520)
    || (u < -92 && Math.abs(d - 512.45) < 6);
  let worstRamp = 0, worstPlain = 0, where = null, n = 0, slivers = 0;
  for (const { pos, idx, source } of registered) {
    if (source === 'hill-incline' || source === 'civic-join-strip') continue; // the flights' stair support (the stair convention), the joins' 6 mm support strips
    const m = idx ? idx.length : pos.length / 3, v = (k) => { const i = (idx ? idx[k] : k) * 3; return [pos[i], pos[i + 1], pos[i + 2]]; };
    for (let t = 0; t < m; t += 3) {
      const a = v(t), b = v(t + 1), c = v(t + 2);
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (Math.abs(ny) < 1e-9 || Math.abs(ny) / Math.hypot(nx, ny, nz) < .5) continue; // walls and box sides
      if (Math.max(a[1], b[1], c[1]) - Math.min(a[1], b[1], c[1]) > 1) continue;
      const g = Math.hypot(nx, nz) / Math.abs(ny), [u, d] = toUD((a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3);
      if (Math.abs(u) > 100 || d < -62 || d > 600) continue; // only the site
      n++;
      // a sliver under 10 cm across (where an oblique outline passes close to a lattice line) fits its plane through
      // three exact heights on a gently curved surface: its normal can read steep, its heights cannot; counted apart
      const area = Math.hypot(nx, ny, nz) / 2, long = Math.max(Math.hypot(ux, uz), Math.hypot(vx, vz), Math.hypot(c[0] - b[0], c[2] - b[2]));
      if (2 * area / long < .1) { slivers++; continue; }
      if (rampZone(u, d)) worstRamp = Math.max(worstRamp, g);
      else if (g > worstPlain) { worstPlain = g; where = [u, d]; }
    }
  }
  assert.ok(n > 5000, `facets ${n}`);
  assert.ok(slivers < n * .1, `slivers ${slivers} of ${n}`); // about 7 % (edges of clipped lattice cells)
  assert.ok(worstRamp < .16, `ramp facet ${worstRamp}`);
  assert.ok(worstPlain < .15, `plain facet ${worstPlain} at u ${where?.[0].toFixed(1)}, d ${where?.[1].toFixed(1)}`);
});

test('lawns meet their granite bands flush: across every edge, lawn and band support within 3 mm', () => {
  const { registered } = built();
  const tris = { grass: [], pavement: [] };
  for (const { pos, idx, surface } of registered) {
    if (!tris[surface]) continue;
    const m = idx ? idx.length : pos.length / 3, v = (k) => { const i = (idx ? idx[k] : k) * 3; return [pos[i], pos[i + 1], pos[i + 2]]; };
    for (let t = 0; t < m; t += 3) tris[surface].push([v(t), v(t + 1), v(t + 2)]);
  }
  const heightAt = (x, z, list) => {
    let best = null;
    for (const [a, b, c] of list) {
      if (Math.max(a[0], b[0], c[0]) < x || Math.min(a[0], b[0], c[0]) > x || Math.max(a[2], b[2], c[2]) < z || Math.min(a[2], b[2], c[2]) > z) continue;
      const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
      if (Math.abs(det) < 1e-12) continue;
      const l1 = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det, l2 = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det, l3 = 1 - l1 - l2;
      if (l1 >= -1e-6 && l2 >= -1e-6 && l3 >= -1e-6) best = l1 * a[1] + l2 * b[1] + l3 * c[1];
    }
    return best;
  };
  let worst = 0, n = 0;
  for (const [a, b, d0, d1] of [[34, 82, 93, 135], [34, 76, 153, 172]]) for (const s of [-1, 1]) {
    const u0 = s > 0 ? a : -b, u1 = s > 0 ? b : -a, edges = [];
    for (let u = u0 + .5; u < u1; u += 2) edges.push([u, d0, 0, -1], [u, d1, 0, 1]);
    for (let d = d0 + .5; d < d1; d += 2) edges.push([u0, d, -1, 0], [u1, d, 1, 0]);
    for (const [u, d, du, dd] of edges) {
      const L = heightAt(...at(u - du * .01, d - dd * .01), tris.grass), B = heightAt(...at(u + du * .01, d + dd * .01), tris.pavement);
      if (L === null || B === null) continue;
      n++; worst = Math.max(worst, Math.abs(L - B));
    }
  }
  assert.ok(n > 250, `edge pairs ${n}`);
  assert.ok(worst < .003, `lawn/band step ${worst}`);
});

test('UN Plaza lamp standards cast sun shadows through one position-only proxy mesh drawn in the sun passes only', () => {
  const { group } = built();
  const un = group.getObjectByName('UN Plaza'), stand = un?.children.find(m => m.name === 'UN Plaza shadow');
  assert.ok(stand, 'shadow proxy mesh');
  assert.deepEqual(Object.keys(stand.geometry.attributes), ['position']);
  assert.equal(stand.castShadow, true);
  assert.equal(stand.layers.mask, 1 << 3); // the shadow-proxy layer only: not drawn by the eye camera
  assert.equal(stand.geometry.attributes.position.count, 10 * 3 * 36); // ten standards: pole and two crossed arm bars each
  const p = stand.geometry.attributes.position.array;
  let top = -Infinity; for (let i = 1; i < p.length; i += 3) top = Math.max(top, p[i]);
  assert.ok(top > 20 && top < 26, `proxy top ${top}`);
});

// The parking bake applies window.NYC.parkingKeepClear before it fits (tools/build-parking.py): the baked kerb row
// already leaves the lane in front of the west doors free and the run-time reservation finds nothing more to drop.
test('the Van Ness keep-clear in front of the west doors is already empty in parking-core.bin (the row continues either side)', async () => {
  const { city } = built();
  const { gunzipSync } = await import('node:zlib'), { coreParkingSites } = await import('../js/sf-parking-sites.js');
  let b = readFileSync(new URL('../data/parking-core.bin.gz', import.meta.url)); if (b[0] === 0x1f) b = gunzipSync(b);
  const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), n = new DataView(buf).getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n)));
  const provider = coreParkingSites({ header, buf, offset: 8 + n }), near = () => { const ids = []; provider.visit(-1573, 1058, 40, null, id => ids.push(id)); return ids; };
  const before = near();
  assert.equal(city.parkingKeepClear.length, 1);
  for (const area of city.parkingKeepClear) provider.reserve(...area);
  const after = near();
  assert.ok(before.length >= 6, `bays within 40 m of the west doors: ${before.length}`);
  assert.deepEqual(before.filter(id => !after.includes(id)), []);
});

test('UN brick: an exact plan partition, no footprint shared with any city block (as polygons)', () => {
  const { city } = built();
  const P = city.civicUnPieces, C = city.civicPlan;
  assert.ok(P.street.length > 10 && P.triangle.length > 5);
  for (const [name, pieces, own] of [['street', P.street, null], ['triangle 857', P.triangle, P.triangleBlock]]) {
    let shared = 0, area = 0;
    for (const piece of pieces) area += Math.abs(C.area2(piece));
    for (const b of city.BLOCKS) {
      if (b === own) continue;
      for (const t of C.triangles(b.poly)) for (const piece of pieces) shared += C.overlapArea(piece, t);
    }
    assert.ok(shared < 1e-6, `${name} shares ${shared} m² with other blocks`);
    // drawn and registered as the pieces' union (no seam inside): one ring of the same area
    const rings = C.unionRings(pieces);
    assert.equal(rings.length, 1, `${name} rings`);
    assert.ok(Math.abs(Math.abs(C.area2(rings[0])) - area) < 1e-3, `${name} ring area`);
    assert.ok(area > (name === 'street' ? 1900 : 4300), `${name} area ${area}`);
  }
  // the triangle's brick covers its whole block but what other blocks overlap: within a square metre of the block
  let block = 0; for (const t of C.triangles(P.triangleBlock.poly)) block += Math.abs(C.area2(t));
  let tri = 0; for (const piece of P.triangle) tri += Math.abs(C.area2(piece));
  assert.ok(block - tri < 1 && block - tri >= -1e-6, `block ${block}, brick ${tri}`);
});

test('drawn and registered tops of the site face up (pads, soft-surface patches, bands, brick, beds)', () => {
  const { group, registered } = built();
  const facingDown = (a, b, c) => { const nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
    ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const l = Math.hypot(nx, ny, nz); return l > 2e-4 && ny / l < -.5; }; // (under 1 cm²: Float32 cannot hold their winding)
  // drawn: the bands batch holds pads, patches and bands; walls are drawn both ways, so only near-horizontal faces count
  const bands = group.getObjectByName('Civic Center Plaza paving bands'), p = bands.geometry.attributes.position.array;
  let down = 0, up = 0;
  for (let i = 0; i < p.length; i += 9) {
    const a = [p[i], p[i + 1], p[i + 2]], b = [p[i + 3], p[i + 4], p[i + 5]], c = [p[i + 6], p[i + 7], p[i + 8]];
    if (facingDown(a, b, c)) down++; else if (facingDown(a, c, b)) up++;
  }
  assert.equal(down, 0, `${down} drawn tops face down (${up} up)`);
  let rdown = 0;
  for (const { pos, idx } of registered) {
    const m = idx ? idx.length : pos.length / 3, v = (k) => { const i = (idx ? idx[k] : k) * 3; return [pos[i], pos[i + 1], pos[i + 2]]; };
    for (let t = 0; t < m; t += 3) if (facingDown(v(t), v(t + 1), v(t + 2))) rdown++;
  }
  assert.equal(rdown, 0, `${rdown} registered tops face down`);
});

test('playground pads: where the plaza falls away beside a pad, its retaining face is solid', () => {
  const { city } = built();
  const inPoly = (poly, x, z) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j];
    if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) c = !c; } return c; };
  let checked = 0;
  for (const { u0, u1, d0, d1, padY, top } of city.civicPads) {
    const edges = [];
    for (let u = u0 + .3; u < u1; u += .5) edges.push([u, d0, 0, -1], [u, d1, 0, 1]);
    for (let d = d0 + .3; d < d1; d += .5) edges.push([u0, d, -1, 0], [u1, d, 1, 0]);
    for (const [u, d, ou, od] of edges) {
      const drop = padY(u, d) - top(u + ou * .4, d + od * .4);
      if (drop < .3) continue;
      checked++;
      const [x, z] = at(u + ou * .15, d + od * .15), y = padY(u, d) - drop / 2; // half-way down the face
      assert.ok(city.ride.prisms.some(p => p.minY <= y && p.maxY >= y && inPoly(p.outer, x, z)), `unbacked face at u ${u.toFixed(2)}, d ${d.toFixed(2)} (drop ${drop.toFixed(2)})`);
    }
  }
  assert.ok(checked > 20, `faces checked ${checked}`);
});

test('the terrain under each playground pad is cut (exactly the pad: inside every plane positive, outside not)', () => {
  const { city } = built();
  const cuts = (city.siteTerrainCuts || []).filter(c => c.planes.length === 5);
  assert.equal(city.civicPads.length, 2);
  for (const { u0, u1, d0, d1 } of city.civicPads) {
    const inside = (u, d) => { const [x, z] = at(u, d); return cuts.some(c => c.planes.every(([a, b, cc, e]) => a * x + b * 0 + cc * z + e >= 0)); };
    for (let k = 0; k < 200; k++) {
      const u = u0 + (u1 - u0) * (.01 + .98 * ((k * .618) % 1)), d = d0 + (d1 - d0) * (.01 + .98 * ((k * .382) % 1));
      assert.ok(inside(u, d), `pad point ${u}, ${d} not cut`);
    }
    for (const [u, d] of [[u0 - .1, (d0 + d1) / 2], [u1 + .1, (d0 + d1) / 2], [(u0 + u1) / 2, d0 - .1], [(u0 + u1) / 2, d1 + .1]])
      assert.ok(!inside(u, d), `outside point ${u}, ${d} cut`);
  }
});

test('UN brick joins: support on every shared edge itself and at ±1 mm, never a gap, heights within 1 cm', () => {
  const { city, registered } = built();
  const tris = [];
  for (const { pos, idx } of registered) {
    const m = idx ? idx.length : pos.length / 3, v = (k) => { const i = (idx ? idx[k] : k) * 3; return [pos[i], pos[i + 1], pos[i + 2]]; };
    for (let t = 0; t < m; t += 3) tris.push([v(t), v(t + 1), v(t + 2)]);
  }
  // a grid over the triangles' bounds for speed
  const cell = 2, grid = new Map(), keyOf = (x, z) => Math.floor(x / cell) + ',' + Math.floor(z / cell);
  for (const t of tris) {
    const xs = t.map(p => p[0]), zs = t.map(p => p[2]);
    for (let gx = Math.floor(Math.min(...xs) / cell); gx <= Math.floor(Math.max(...xs) / cell); gx++)
      for (let gz = Math.floor(Math.min(...zs) / cell); gz <= Math.floor(Math.max(...zs) / cell); gz++) {
        const k = gx + ',' + gz; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t);
      }
  }
  // strictly inside (the sampler does not count a boundary as inside)
  const tops = (x, z) => (grid.get(keyOf(x, z)) || []).flatMap(([a, b, c]) => {
    const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]); if (Math.abs(det) < 1e-14) return [];
    const l1 = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det, l2 = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det, l3 = 1 - l1 - l2;
    return l1 > 1e-9 && l2 > 1e-9 && l3 > 1e-9 ? [l1 * a[1] + l2 * b[1] + l3 * c[1]] : [];
  });
  const basin = city.civicFountain.FOUNT.map(([u, d]) => at(u, d));
  const inBasin = (x, z) => { let c = false; for (let i = 0, j = basin.length - 1; i < basin.length; j = i++) { const [ax2, az2] = basin[i], [bx2, bz2] = basin[j];
    if ((az2 > z) !== (bz2 > z) && x < (bx2 - ax2) * (z - az2) / (bz2 - az2) + ax2) c = !c; }
    const [u, d] = [(x - CX) * TX + (z - CZ) * TZ, (x - CX) * NX + (z - CZ) * NZ]; return c || (u > -32.2 && u < -13 && d > 509.4 && d < 538.9); };
  const joins = city.civicJoins;
  assert.ok(joins.length > 20, `joins ${joins.length}`);
  let stations = 0, worst = 0, where = null;
  for (const [ax, az, bx, bz, ox, oz] of joins) {
    const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / .05));
    for (let k = 0; k <= n; k++) {
      const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n;
      if (inBasin(x, z)) continue; // the join line crosses the fountain, where there is no brick (clipped in the browser)
      for (const o of [-.001, 0, .001]) {
        const hs = tops(x + ox * o, z + oz * o);
        assert.ok(hs.length, `no support at ${(x + ox * o).toFixed(4)}, ${(z + oz * o).toFixed(4)}`);
        if (Math.max(...hs) - Math.min(...hs) > worst) { worst = Math.max(...hs) - Math.min(...hs); where = [x, z, ...hs.map(h => +h.toFixed(3))]; }
      }
      stations++;
    }
  }
  assert.ok(stations > 1000, `stations ${stations}`);
  assert.ok(worst < .01, `heights apart by ${worst} at ${where}`);
});

test('the site\'s LODs take only its own meshes: landmarks built earlier in the same group stay where they are', () => {
  const f = siteFixture('sf-civic-center');
  vm.runInContext(readFileSync(new URL('../js/drape.js', import.meta.url), 'utf8'), vm.createContext(Object.assign({}, { window: { NYC: f.city } })));
  f.city.lampPools = { added: [], add(...a) { this.added.push(a); } };
  const earlier = new f.core.Mesh(); earlier.name = 'landmark:city-hall'; f.group.add(earlier);
  f.city.buildCivicCenter(f.group, f.materials);
  assert.equal(earlier.parent, f.group);
  for (const lod of f.group.children.filter(o => o.isLOD)) lod.traverse(o => assert.ok(o === lod || !o.name.startsWith('landmark:'), `${o.name} moved into ${lod.name}`));
});
