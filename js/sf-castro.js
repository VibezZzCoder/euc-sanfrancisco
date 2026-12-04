// SF Spin-off: EUC Thrills: MIT (c) 2026 VibezZzCoder.
// The Castro (night3-castro, 2026-12-02): the district's heart at Castro and Market down to 18th Street.
// - The Castro Theatre (1922) on its own lot (outer footprint 41609, east side of Castro Street): the plaster front with
//   its wide north wing, the projecting central bay with the big arched window and the scrolled crest, the marquee over
//   the sidewalk and the tall blade sign reading CASTRO (a place name, kept like the game's other landmark names; every
//   other sign stays blank). Letters, marquee bulbs, shop windows and the arched window glow steadily after dusk.
//   References: research/sf-references photo 114 (the front, 2023), 113 (the block south from the theatre).
// - The rainbow crossings at Castro and 18th: four crossings of six stripes, drawn in the street tiles' own planes (4 m
//   cells split on the same diagonal, heights from the street layer) and lit like the outer street paint; the white
//   ladders there are dropped from the street tiles (castroStreetPaint). Reference: photo 068 (2021).
// - Harvey Milk Plaza at Castro and Market: a paved granite plaza on the corner, the tall flagpole with the large
//   rainbow flag (static gentle wave, as the Civic Center's flags) and the transit entrance as a low-walled canopy.
//   No photo of the plaza in the pack: proportions are estimates.
// Full world only (the phone world draws no outer streets or houses here). `?castro=0` leaves all of it out.
import * as THREE from 'three/webgpu';
import { markStaticGeometry } from './geometry-residency.js';
import { LAMP_KINDS } from './sf-outer-lamps.js';

export const castroEnabled = () => new URLSearchParams(globalThis.location?.search ?? '').get('castro') !== '0';

// Castro Street, link 3790000 (DataSF centre line, the street bake's own node positions): from the Market/17th
// junction south to 18th. Local frame: a along the street (south), e east of the centre line.
export const CASTRO_A = [-2913.4, 2919.9], CASTRO_B = [-2901.0, 3089.2];
const LEN = Math.hypot(CASTRO_B[0] - CASTRO_A[0], CASTRO_B[1] - CASTRO_A[1]);
const UX = (CASTRO_B[0] - CASTRO_A[0]) / LEN, UZ = (CASTRO_B[1] - CASTRO_A[1]) / LEN;
const EX = UZ, EZ = -UX; // east (the theatre's side)
export const castroPoint = (a, e) => [CASTRO_A[0] + UX * a + EX * e, CASTRO_A[1] + UZ * a + EZ * e];
export const castroLocal = (x, z) => { const dx = x - CASTRO_A[0], dz = z - CASTRO_A[1]; return [dx * UX + dz * UZ, dx * EX + dz * EZ]; };

// The theatre replaces outer building 41609 (34.5 x 51.2 m, its mapped footprint; source ordinal, never renumbered).
export const THEATRE_ORDINAL = 41609;
export const castroReplacesHouse = b => b.sourceOrdinal === THEATRE_ORDINAL && castroEnabled();
// Front on the back of the east sidewalk (kerb 9.01 m, back of walk 10.51 m from the centre line).
export const THEATRE = { centre: 44.3, half: 17.2, front: 10.62, back: 56, wall: 10.95 };
// Junction of Castro and 18th Street (node 17069) and its four arms: link CNN and which end meets the junction.
export const RAINBOW_NODE = [-2901.0, 3089.2];
export const RAINBOW_ARMS = [[3790000, 1], [3791000, 0], [891000, 1], [892000, 0]];
const STRIPES = [0xd8352b, 0xec7f22, 0xf2d43a, 0x2f8f45, 0x2f5fc4, 0x7a3d93];

// Street tiles paint no white ladder on the four crossings that carry the rainbow (a negative crossing value: "no
// mark here", its distance kept). Returns a copy of the bin's header; the bake input itself is untouched.
export function castroStreetPaint(bin) {
  const { header, buf, offset } = bin;
  if (header?.format !== 'sf-region-streets' || !castroEnabled() || !header.crossings) return bin;
  const nodes = new Float32Array(buf, offset, header.nodes * 2);
  const links = new DataView(buf, offset + nodes.byteLength, header.links * 24);
  // keyed by link index (an object in the bake's header, an array in a fixture)
  const crossings = Array.isArray(header.crossings) ? header.crossings.slice() : { ...header.crossings };
  let changed = 0;
  for (let i = 0; i < header.links; i++) {
    const cnn = links.getUint32(i * 24 + 4, true), arm = RAINBOW_ARMS.find(r => r[0] === cnn);
    if (!arm || !crossings[i]) continue;
    const node = links.getUint16(i * 24 + arm[1] * 2, true);
    if (Math.hypot(nodes[node * 2] - RAINBOW_NODE[0], nodes[node * 2 + 1] - RAINBOW_NODE[1]) > .5) continue;
    const pair = crossings[i].slice();
    pair[arm[1]] = -Math.abs(pair[arm[1]]); crossings[i] = pair; changed++;
  }
  return changed ? { ...bin, header: { ...header, crossings } } : bin;
}

// The rainbow stripes as world quads: per arm, the crossing band (2.5 m across, centred at the street's own crossing
// distance from the junction) kerb to kerb less 0.3 m, cut into six stripes along the walking line.
export function rainbowQuads(edges) {
  const quads = [];
  for (const e of edges) {
    const end = e.junctionEnd, mouth = Math.abs(end ? e.crossings[1] : e.crossings[0]) / 100;
    const t0 = end ? e.length - mouth - 1.25 : mouth - 1.25, w = 2.5 / 6;
    const lo = -e.curbLeft + .3, hi = e.curbRight - .3;
    const point = (t, s) => [e.ax + e.ux * t - e.uz * s, e.az + e.uz * t + e.ux * s];
    for (let k = 0; k < 6; k++) {
      // stripe 0 (red) nearest the junction on every arm
      const a = end ? t0 + 2.5 - (k + 1) * w : t0 + k * w, b = a + w;
      quads.push({ colour: STRIPES[k], ring: [point(a, lo), point(b, lo), point(b, hi), point(a, hi)] });
    }
  }
  return quads;
}

function clipPoly(poly, f) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], fp = f(p), fq = f(q);
    if (fp >= 0) out.push(p);
    if ((fp >= 0) !== (fq >= 0)) { const t = fp / (fp - fq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
  }
  return out;
}
// Pieces of a convex XZ polygon inside each 4 m street cell half (cells at multiples of 4 m, split on x + z = const),
// so a flush marking lies in the planes the street tile draws (the same cut as sf-region-streets.js stripe()).
export function streetCellPieces(poly, step = 4) {
  const xs = poly.map(p => p[0]), zs = poly.map(p => p[1]), pieces = [];
  for (let x = Math.floor(Math.min(...xs) / step) * step; x < Math.max(...xs); x += step)
    for (let z = Math.floor(Math.min(...zs) / step) * step; z < Math.max(...zs); z += step) {
      let cell = poly;
      for (const f of [p => p[0] - x, p => x + step - p[0], p => p[1] - z, p => z + step - p[1]]) cell = clipPoly(cell, f);
      if (cell.length < 3) continue;
      for (const sign of [-1, 1]) {
        const piece = clipPoly(cell, p => sign * (p[0] + p[1] - x - z - step));
        if (piece.length >= 3) pieces.push(piece);
      }
    }
  return pieces;
}

// Six-colour flag, the theatre's letters: 5 x 7 cells per glyph, runs merged per row.
const GLYPHS = {
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.']
};
export function glyphRuns(ch) {
  const runs = [];
  GLYPHS[ch].forEach((row, r) => {
    for (let c = 0; c < 5; c++) if (row[c] === '#') { let d = c; while (d + 1 < 5 && row[d + 1] === '#') d++; runs.push([c, d + 1, 6 - r, 7 - r]); c = d; }
  });
  return runs; // [col0, col1, row0, row1] with row 0 at the bottom
}

class Batch {
  constructor(night = false) { this.pos = []; this.col = []; this.nite = night ? [] : null; }
  tri(a, b, c, colour, night) {
    this.pos.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) { this.col.push(colour.r, colour.g, colour.b); if (this.nite) this.nite.push(night.r, night.g, night.b); }
  }
  quad(a, b, c, d, colour, night) { this.tri(a, b, c, colour, night); this.tri(a, c, d, colour, night); }
  get triangles() { return this.pos.length / 9; }
  geometry() {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (this.nite) g.setAttribute('nightColor', new THREE.Float32BufferAttribute(this.nite, 3));
    g.computeVertexNormals();
    this.pos = this.col = this.nite = null;
    return g;
  }
}
const C = hex => new THREE.Color(hex);

export function buildCastro(scene, city, light, { lamps = null } = {}) {
  const streets = city.DATA?.fullRegion?.streets;
  if (!castroEnabled() || !streets || light) return null;
  const { TSL, cityUniforms } = city;
  const ride = city.RideGeometry;
  const tiles = new Map();
  const tileAt = (tx, tz) => { const k = tx * 4096 + tz; if (!tiles.has(k)) tiles.set(k, streets.tile(tx, tz)); return tiles.get(k); };
  const probe = { height: 0, plane: { dx: 0, dz: 0 } };
  const streetY = (x, z) => { probe.height = city.Terrain.groundAt(x, z); probe.plane.dx = probe.plane.dz = 0; streets.apply(x, z, probe, tileAt); return probe.height; };
  const root = new THREE.Group(); root.name = 'SF Castro'; scene.add(root);
  const stats = {};

  // ---- materials: plaster (floodlit as a whole after dusk), glow (signs, bulbs, glass), street paint
  const plaster = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .88 });
  const T0 = THEATRE, wallPoint = (a, e) => castroPoint(T0.centre + a, e);
  const [tcx, tcz] = wallPoint(0, T0.front);
  const y0 = streetY(...castroPoint(T0.centre, 10.0));
  if (city.landmarkWash) {
    city.landmarkWash(plaster, 0xffdcae, .85, y0 + 1, 20);
    plaster.emissiveNode = plaster.emissiveNode.mul(TSL.vertexColor().rgb);
  }
  // plaza paving, the station entrance and the lamp banners: lit by the sun and the street lamps only (no floodlight)
  const plain = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .9 });
  const glow = new THREE.MeshBasicNodeMaterial({ vertexColors: true });
  // steady: by day the attribute colour, after dusk the night colour (letters, bulbs, lit glass); no time term
  // (night colours at 2.6x: lit glass and letters read as light sources, like the houses' lit windows)
  glow.colorNode = TSL.mix(TSL.vertexColor().rgb, TSL.attribute('nightColor', 'vec3').mul(2.6),
    TSL.smoothstep(.45, 1.2, cityUniforms.uInteriorGlow));
  const paint = new THREE.MeshLambertNodeMaterial({ vertexColors: true });
  {
    // as the outer street paint (createRegionalPaintMaterial): unlit flat colour by day, lit paint at blue hour and night
    const lit = cityUniforms.uStreetSky.x, blue = lit.sub(cityUniforms.uStreetSky.z), v = TSL.vertexColor().rgb;
    paint.colorNode = v.mul(TSL.vec3(1).sub(TSL.vec3(.30, .42, .57).mul(blue))).mul(lit);
    paint.emissiveNode = v.mul(TSL.float(1).sub(lit));
    paint.polygonOffset = true; paint.polygonOffsetFactor = -4; paint.polygonOffsetUnits = -4;
  }

  // ---- the theatre, in the frame of its front: a along the front (south), e east (away from the street), y up
  const near = new Batch(), lights = new Batch(true), far = new Batch();
  const P = (a, e, y) => { const [x, z] = wallPoint(a, e); return [x, y, z]; };
  const yLow = Math.min(streetY(...castroPoint(T0.centre - T0.half, 10)), streetY(...castroPoint(T0.centre + T0.half, 10))) - .6;
  const sidewalkY = a => streetY(...castroPoint(T0.centre + a, 10.2));
  // An axis box in the theatre frame; every face outward, the bottom included.
  function box(b, a0, a1, e0, e1, ya, yb, hex, night) {
    const c = C(hex), n = night ? C(night) : null;
    const q = (p, r, s, t) => b.quad(p, r, s, t, c, n);
    q(P(a0, e0, ya), P(a1, e0, ya), P(a1, e0, yb), P(a0, e0, yb)); // front (west, toward the street)
    q(P(a1, e1, ya), P(a0, e1, ya), P(a0, e1, yb), P(a1, e1, yb)); // back
    q(P(a0, e1, ya), P(a0, e0, ya), P(a0, e0, yb), P(a0, e1, yb)); // north
    q(P(a1, e0, ya), P(a1, e1, ya), P(a1, e1, yb), P(a1, e0, yb)); // south
    q(P(a0, e0, yb), P(a1, e0, yb), P(a1, e1, yb), P(a0, e1, yb)); // top
    q(P(a0, e0, ya), P(a0, e1, ya), P(a1, e1, ya), P(a1, e0, ya)); // bottom: seen from beneath (marquee, sign, cornices)
  }
  // A flat panel on the plane e (facing the street), proud by nothing: callers pass e a little in front of its carrier.
  function panel(b, a0, a1, e, ya, yb, hex, night) {
    b.quad(P(a0, e, ya), P(a1, e, ya), P(a1, e, yb), P(a0, e, yb), C(hex), night ? C(night) : null);
  }
  const CREAM = 0xe9e0c8, WHITE = 0xf3eee2, BEIGE = 0xd8c9a2, TRIM = 0xc9b07c, MAROON = 0x6a2a2c, RED = 0x9d2328;
  const H = 16.0; // cornice height over the centre of the front
  const W = T0.wall, F = T0.front;
  // body and roof parapet
  box(near, -T0.half, T0.half, W, T0.back, yLow, y0 + H + .9, CREAM);
  box(far, -T0.half, T0.half, W, T0.back, yLow, y0 + H + .9, CREAM);
  // storefront band across the front (the face a wheel meets), maroon
  box(near, -T0.half, T0.half, F, W, yLow, y0 + 4.3, MAROON);
  // pilasters and recessed panels of the wings; the projecting central bay (a 3..11)
  for (const a of [-17.0, -9.6, -1.6, 11.3, 16.95]) box(near, a - .32, a + .32, W - .07, W, y0 + 4.3, y0 + H, WHITE);
  for (const [a0, a1] of [[-16.5, -10.1], [-9.1, -2.1], [11.8, 16.45]]) {
    panel(near, a0, a1, W - .012, y0 + 5.2, y0 + 14.6, BEIGE);
    for (const [b0, b1, c0, c1] of [[a0, a1, 14.35, 14.6], [a0, a1, 5.2, 5.45], [a0, a0 + .25, 5.2, 14.6], [a1 - .25, a1, 5.2, 14.6]])
      panel(near, b0, b1, W - .03, y0 + c0, y0 + c1, WHITE);
  }
  // north wing's small ornate window (photo 114: centred in the second panel)
  {
    const a = -5.6;
    panel(lights, a - .7, a + .7, W - .04, y0 + 5.9, y0 + 8.4, 0x97a3b0, 0xe9b57a);
    box(near, a - 1.05, a + 1.05, W - .2, W - .012, y0 + 5.5, y0 + 5.75, WHITE);
    for (const s of [-1, 1]) box(near, a + s * .95 - .12, a + s * .95 + .12, W - .16, W - .012, y0 + 5.75, y0 + 8.8, WHITE);
    box(near, a - 1.15, a + 1.15, W - .2, W - .012, y0 + 8.8, y0 + 9.15, WHITE);
    box(near, a - .45, a + .45, W - .15, W - .012, y0 + 9.15, y0 + 10.0, WHITE);
  }
  // cornice and corner finials
  box(near, -T0.half - .05, 3.0, W - .4, W, y0 + H - .1, y0 + H + .35, TRIM);
  box(near, 11.0, T0.half + .05, W - .4, W, y0 + H - .1, y0 + H + .35, TRIM);
  for (const a of [-16.6, -2.0, 11.6, 16.6]) {
    box(near, a - .45, a + .45, W - .45, W + .4, y0 + H + .35, y0 + H + 1.55, CREAM);
    box(near, a - .3, a + .3, W - .38, W + .25, y0 + H + 1.55, y0 + H + 1.85, TRIM);
  }
  // central bay, proud of the wings
  const BAY = W - .4;
  box(near, 3.0, 11.0, BAY, W, y0 + 4.3, y0 + H + 1.2, WHITE);
  box(far, 3.0, 11.0, BAY, W, yLow, y0 + H + 1.2, WHITE);
  // the scrolled crest over the bay (photo 114): a profile extruded 0.4 m
  {
    const crest = [[3.0, 17.2], [3.0, 17.9], [3.6, 18.1], [4.0, 18.75], [4.7, 18.95], [5.1, 19.65], [5.85, 19.85], [6.35, 20.35],
      [7.0, 20.7], [7.65, 20.35], [8.15, 19.85], [8.9, 19.65], [9.3, 18.95], [10.0, 18.75], [10.4, 18.1], [11.0, 17.9], [11.0, 17.2]];
    const pts = crest.map(([a, y]) => new THREE.Vector2(a, y));
    const tris = THREE.ShapeUtils.triangulateShape(pts, []);
    for (const b of [near, far]) {
      const c = C(WHITE);
      for (const [i, j, k] of tris) {
        const f = THREE.ShapeUtils.isClockWise([pts[i], pts[j], pts[k]]);
        const v = (n, e) => P(crest[n][0], e, y0 + crest[n][1] - 17.2 + H + 1.2);
        // the front (facing the street) wants counter-clockwise (a, y); the back the reverse
        if (!f) { b.tri(v(i, BAY), v(j, BAY), v(k, BAY), c); b.tri(v(i, BAY + .4), v(k, BAY + .4), v(j, BAY + .4), c); }
        else { b.tri(v(i, BAY), v(k, BAY), v(j, BAY), c); b.tri(v(i, BAY + .4), v(j, BAY + .4), v(k, BAY + .4), c); }
      }
      for (let n = 0; n + 1 < crest.length; n++) {
        const a = crest[n], d = crest[n + 1], yy = h => y0 + h - 17.2 + H + 1.2;
        b.quad(P(a[0], BAY, yy(a[1])), P(d[0], BAY, yy(d[1])), P(d[0], BAY + .4, yy(d[1])), P(a[0], BAY + .4, yy(a[1])), c);
      }
    }
    // shell medallion and side scrolls
    box(near, 6.4, 7.6, BAY - .12, BAY, y0 + H + 1.6, y0 + H + 2.6, CREAM);
    for (const a of [4.3, 9.7]) box(near, a - .35, a + .35, BAY - .1, BAY, y0 + H + 1.4, y0 + H + 2.2, CREAM);
  }
  // the big arched window: glass (lit warm after dusk), mullions and a raised surround
  {
    const ac = 7.0, r = 2.0, base = y0 + 6.2, spring = y0 + 11.2, Eg = BAY - .012;
    const arch = [];
    for (let i = 0; i <= 12; i++) { const t = Math.PI * i / 12; arch.push([ac + r * Math.cos(t), spring + r * Math.sin(t)]); }
    const glass = C(0x9aa8b6), lit = C(0xd99a5c);
    lights.quad(P(ac - r, Eg, base), P(ac + r, Eg, base), P(ac + r, Eg, spring), P(ac - r, Eg, spring), glass, lit);
    for (let i = 0; i < 12; i++) lights.tri(P(ac, Eg, spring), P(arch[i][0], Eg, arch[i][1]), P(arch[i + 1][0], Eg, arch[i + 1][1]), glass, lit);
    for (const a of [ac - 1, ac, ac + 1]) box(near, a - .06, a + .06, Eg - .05, Eg, base, a === ac ? spring + r : spring + 1.6, WHITE);
    for (let y = base + 1.0; y < spring; y += 1.0) box(near, ac - r, ac + r, Eg - .05, Eg, y - .05, y + .05, WHITE);
    // surround: a ribbon round the opening
    const ribbon = C(0xf6f1e6);
    for (let i = 0; i < 12; i++) {
      const [a0, b0] = arch[i], [a1, b1] = arch[i + 1], k0 = [ac + (a0 - ac) * 1.18, spring + (b0 - spring) * 1.18], k1 = [ac + (a1 - ac) * 1.18, spring + (b1 - spring) * 1.18];
      near.quad(P(a1, BAY - .05, b1), P(a0, BAY - .05, b0), P(k0[0], BAY - .05, k0[1]), P(k1[0], BAY - .05, k1[1]), ribbon);
    }
    for (const s of [-1, 1]) box(near, ac + s * (r + .18) - .2, ac + s * (r + .18) + .2, BAY - .1, BAY, base - .3, spring, WHITE);
    box(near, ac - r - .4, ac + r + .4, BAY - .14, BAY, base - .5, base - .1, WHITE);
  }
  // shop windows and the theatre doors (lit after dusk), awnings over the two shops (blank)
  {
    const glass = 0x8a96a2;
    for (const [a0, a1, night] of [[-16.6, -10.6, 0xf2c98f], [-9.4, -3.4, 0xeec38c], [3.4, 10.6, 0xf6d3a0], [13.0, 16.6, 0xf0c48a]]) {
      const yb = Math.max(sidewalkY(a0), sidewalkY(a1));
      panel(lights, a0, a1, F - .012, yb + .35, y0 + 3.45, glass, night);
      // dark bronze frames: posts about every 1.5 m and a transom (they stay dark after dusk)
      const n = Math.max(2, Math.round((a1 - a0) / 1.5));
      for (let k = 0; k <= n; k++) { const a = a0 + (a1 - a0) * k / n; panel(lights, a - .06, a + .06, F - .04, yb + .35, y0 + 3.45, 0x2e2a27, 0x0d0c0b); }
      panel(lights, a0, a1, F - .04, y0 + 2.55, y0 + 2.66, 0x2e2a27, 0x0d0c0b);
      panel(lights, a0, a1, F - .04, yb + .35, yb + .5, 0x2e2a27, 0x0d0c0b);
    }
    for (const [a0, a1, hex] of [[-16.8, -3.2, 0x234a86], [12.8, 16.8, 0x2b2f35]]) {
      // the sidewalk climbs northward (about 5%): awnings keep 2.85 m over its highest point beneath them
      const base = Math.max(sidewalkY(a0), sidewalkY(a1)), c = C(hex), lo = base + 3.15, hi = base + 3.9, eo = F - 1.35;
      near.quad(P(a0, eo, lo), P(a1, eo, lo), P(a1, F, hi), P(a0, F, hi), c); // top
      near.quad(P(a1, eo, lo), P(a0, eo, lo), P(a0, F, hi), P(a1, F, hi), c); // underside
      near.quad(P(a0, eo, lo - .3), P(a1, eo, lo - .3), P(a1, eo, lo), P(a0, eo, lo), c); // valance, street side
      near.quad(P(a1, eo, lo - .3), P(a0, eo, lo - .3), P(a0, eo, lo), P(a1, eo, lo), c);
    }
  }
  // the marquee: reader boards (white, framed red), the patterned top band, the raised centre crest with CASTRO,
  // bulbs under the soffit; 2.4 m over the sidewalk and parking lane, its underside 3.9 m over the sidewalk
  const M0 = .2, M1 = 13.8, MO = F - 2.4, MY = y0 + 3.9;
  {
    box(near, M0, M1, MO, F, MY, MY + .35, 0xd9c7a0); // ivory soffit and lower band: the underside a rider looks up at
    // reader boards on the three outer faces (white by day, lit after dusk)
    const board = C(0xf2efe6), boardLit = C(0xfff4de);
    lights.quad(P(M0 + .2, MO - .01, MY + .45), P(M1 - .2, MO - .01, MY + .45), P(M1 - .2, MO - .01, MY + 1.75), P(M0 + .2, MO - .01, MY + 1.75), board, boardLit);
    for (const [a, sgn] of [[M0, -1], [M1, 1]]) {
      const e0 = MO + .2, e1 = F - .2, aa = a + sgn * .01;
      if (sgn < 0) lights.quad(P(aa, e1, MY + .45), P(aa, e0, MY + .45), P(aa, e0, MY + 1.75), P(aa, e1, MY + 1.75), board, boardLit);
      else lights.quad(P(aa, e0, MY + .45), P(aa, e1, MY + .45), P(aa, e1, MY + 1.75), P(aa, e0, MY + 1.75), board, boardLit);
    }
    box(near, M0, M1, MO, F, MY + .35, MY + 1.85, 0xb32a2e);
    // patterned crown band: alternating diamonds of red, blue and gold
    box(near, M0, M1, MO, F, MY + 1.85, MY + 2.35, 0x26427f);
    const gold = C(0xe1b84a), red = C(0xc0392b);
    for (let a = M0 + .45, k = 0; a < M1 - .3; a += .7, k++) {
      const c = k % 2 ? gold : red, yc = MY + 2.1, ee = MO - .012;
      near.quad(P(a - .22, ee, yc), P(a, ee, yc - .2), P(a + .22, ee, yc), P(a, ee, yc + .2), c);
    }
    // raised centre crest
    const K0 = 4.6, K1 = 9.4;
    box(near, K0, K1, MO + .1, F - .3, MY + 2.35, MY + 3.25, 0xb32a2e);
    for (const [a0, a1] of [[K0 + .9, K1 - .9]]) box(near, a0, a1, MO + .1, F - .3, MY + 3.25, MY + 3.6, 0xb32a2e);
    // CASTRO on the crest (glows after dusk); letters 0.55 m high, reading south along the front as seen from the street
    const lh = .55, px = lh / 7, word = 'CASTRO', gap = px * 1.6, width = word.length * 5 * px + (word.length - 1) * gap;
    let ax = (K0 + K1) / 2 - width / 2;
    for (const ch of word) {
      for (const [c0, c1, r0, r1] of glyphRuns(ch)) panel(lights, ax + c0 * px, ax + c1 * px, MO + .1 - .012, MY + 2.55 + r0 * px, MY + 2.55 + r1 * px, 0xf4ead2, 0xfff1d0);
      ax += 5 * px + gap;
    }
    // bulbs on the soffit: a steady grid of warm dots
    const bulbs = C(0xd9d2c0), bulbLit = C(0xfff0c8);
    // (a sparse grid of larger bulbs, 2 cm under the soffit: 15 x 2, few enough not to sparkle at a distance)
    for (let a = M0 + .5; a < M1 - .3; a += .9) for (let e = MO + .55; e < F - .3; e += 1.2) {
      const y = MY - .02, s = .09;
      lights.quad(P(a - s, e - s, y), P(a - s, e + s, y), P(a + s, e + s, y), P(a + s, e - s, y), bulbs, bulbLit);
    }
    // tie rods from the marquee to the wall
    for (const a of [M0 + .6, M1 - .6]) {
      const c = C(0x3a3a3a), top = y0 + 8.5, t = .04;
      near.quad(P(a - t, MO + .3, MY + 2.3), P(a + t, MO + .3, MY + 2.3), P(a + t, W - .02, top), P(a - t, W - .02, top), c);
      near.quad(P(a + t, MO + .3, MY + 2.3), P(a - t, MO + .3, MY + 2.3), P(a - t, W - .02, top), P(a + t, W - .02, top), c);
    }
  }
  // the blade sign: red, gold edge, CASTRO stacked on both faces; from the wall over the sidewalk (photo 114)
  const SA = 1.9;
  {
    const t = .28, e0 = W - .05, e1 = W - 2.35, yb = y0 + 7.2, yt = y0 + H + 3.3;
    box(near, SA - t, SA + t, e1, e0, yb, yt, RED);
    box(far, SA - t, SA + t, e1, e0, yb, yt, RED);
    // far blade: one pale block per letter on both faces (no glyphs), so the lettering does not vanish at the switch
    for (const side of [-1, 1]) for (let k = 0; k < 6; k++) {
      const ytop = yt - .45 - k * 1.85, a = SA + side * (t + .012), c = C(0xf3e8cf), m = (e0 + e1) / 2;
      const [u0, u1] = side > 0 ? [m - .55, m + .55] : [m + .55, m - .55];
      far.quad(P(a, u0, ytop - 1.55), P(a, u1, ytop - 1.55), P(a, u1, ytop), P(a, u0, ytop), c);
    }
    // the pointed foot and the crown of the sign
    box(near, SA - t * .7, SA + t * .7, e1 + .4, e0, yb - .7, yb, RED);
    box(near, SA - t - .04, SA + t + .04, e1 - .05, e0, yt, yt + .25, 0xd8b04a);
    // gold edge on the outer edge and both faces' borders
    box(near, SA - t - .03, SA + t + .03, e1 - .06, e1, yb, yt, 0xd8b04a);
    const lh = 1.55, px = lh / 7, gap = .3, wd = 5 * px;
    for (const side of [-1, 1]) {
      const a = SA + side * (t + .012);
      // border strips on the face (gold)
      const face = (ea, eb, ya, yb2, hex, night) => {
        const c = C(hex), n = C(night ?? hex), b = night ? lights : near;
        if (side > 0) b.quad(P(a, ea, ya), P(a, eb, ya), P(a, eb, yb2), P(a, ea, yb2), c, night ? n : null);
        else b.quad(P(a, eb, ya), P(a, ea, ya), P(a, ea, yb2), P(a, eb, yb2), c, night ? n : null);
      };
      face(e1, e1 + .14, yb, yt, 0xd8b04a); face(e0 - .14, e0, yb, yt, 0xd8b04a);
      face(e1, e0, yb, yb + .14, 0xd8b04a); face(e1, e0, yt - .14, yt, 0xd8b04a);
      // letters, top to bottom; on the south face (side +1) the reader looks north: letter x runs east (+e)
      const centre = (e0 + e1) / 2;
      let ytop = yt - .45;
      for (const ch of 'CASTRO') {
        for (const [c0, c1, r0, r1] of glyphRuns(ch)) {
          const u0 = side > 0 ? centre - wd / 2 + c0 * px : centre + wd / 2 - c1 * px, u1 = u0 + (c1 - c0) * px;
          face(u0, u1, ytop - lh + r0 * px, ytop - lh + r1 * px, 0xf3e8cf, 0xfff3da);
        }
        ytop -= lh + gap;
      }
      // a row of bulbs inside the border, steady
      for (let y = yb + .35; y < yt - .3; y += .5) face(e1 + .22, e1 + .34, y, y + .12, 0xe6d9b8, 0xffe9b0);
    }
  }
  stats.theatre = { nearTriangles: near.triangles, lightTriangles: lights.triangles, farTriangles: far.triangles };

  // solid: the front band and the body, from the storefront's face (what a wheel meets) to the back, full height
  const ring = [[-T0.half, F], [T0.half, F], [T0.half, T0.back], [-T0.half, T0.back]].map(([a, e]) => castroPoint(T0.centre + a, e));
  ride?.addPrism(ring, yLow, y0 + H + 1, { source: 'castro theatre' });

  // ---- Harvey Milk Plaza: granite paving over the corner's grass triangle, the flagpole, the transit entrance
  const plaza = new Batch(), plazaLights = new Batch(true), flagpole = new Batch();
  {
    // the corner (castroLocal of the grass triangle's three corners, see report): paved flush with a 12 cm step at the
    // street sides and a low granite edge on the building side
    const outline = [[-2927.9, 2920.6], [-2924.6, 2931.9], [-2942.4, 2931.9]];
    const lift = .12, granite = C(0x9a948a), edge = C(0x7f7a72);
    // fine fan: subdivide the triangle 6 x so the paving follows the ground
    const N = 6, top = [];
    const at = (i, j) => { const u = i / N, v = j / N, x = outline[0][0] + (outline[1][0] - outline[0][0]) * u + (outline[2][0] - outline[0][0]) * v,
      z = outline[0][1] + (outline[1][1] - outline[0][1]) * u + (outline[2][1] - outline[0][1]) * v; return [x, city.Terrain.groundAt(x, z) + lift, z]; };
    for (let i = 0; i < N; i++) for (let j = 0; i + j < N; j++) {
      const a = at(i, j), b = at(i + 1, j), c = at(i, j + 1);
      top.push([a, c, b]);
      if (i + j + 1 < N) top.push([b, c, at(i + 1, j + 1)]);
    }
    const pos = [];
    for (const [a, b, c] of top) {
      // upward facing (normal y > 0): (b - a) x (c - a) has y = dz1*dx2 - dx1*dz2
      const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
      const [p, q, r] = ny >= 0 ? [a, b, c] : [a, c, b];
      plaza.tri(p, q, r, granite); pos.push(...p, ...q, ...r);
    }
    ride?.addTriangles(new Float64Array(pos), null, 'pavement');
    // edges: faces down to 0.2 m under the ground
    for (let k = 0; k < 3; k++) {
      const a = outline[k], b = outline[(k + 1) % 3];
      for (let s = 0; s < N; s++) {
        const p = [a[0] + (b[0] - a[0]) * s / N, a[1] + (b[1] - a[1]) * s / N], q = [a[0] + (b[0] - a[0]) * (s + 1) / N, a[1] + (b[1] - a[1]) * (s + 1) / N];
        const gp = city.Terrain.groundAt(...p), gq = city.Terrain.groundAt(...q);
        plaza.quad([p[0], gp - .2, p[1]], [q[0], gq - .2, q[1]], [q[0], gq + lift, q[1]], [p[0], gp + lift, p[1]], edge);
        plaza.quad([q[0], gq - .2, q[1]], [p[0], gp - .2, p[1]], [p[0], gp + lift, p[1]], [q[0], gq + lift, q[1]], edge);
      }
    }
    // the flagpole at the corner's tip (about 23 m), on a round granite base; the rainbow flag flies east
    const fx = -2928.4, fz = 2924.4, fy = city.Terrain.groundAt(fx, fz) + lift, pole = C(0xd9d9d4), H2 = 23;
    const ringAt = (r, n = 10) => Array.from({ length: n }, (_, k) => [fx + r * Math.cos(k * 2 * Math.PI / n), fz + r * Math.sin(k * 2 * Math.PI / n)]);
    const cyl = (b, r0, r1, ya, yb, c, n = 10) => {
      const lo = ringAt(r0, n), hi = ringAt(r1, n);
      for (let k = 0; k < n; k++) { const m = (k + 1) % n; b.quad([lo[k][0], ya, lo[k][1]], [hi[k][0], yb, hi[k][1]], [hi[m][0], yb, hi[m][1]], [lo[m][0], ya, lo[m][1]], c); }
      for (let k = 1; k + 1 < n; k++) b.tri([hi[0][0], yb, hi[0][1]], [hi[k + 1][0], yb, hi[k + 1][1]], [hi[k][0], yb, hi[k][1]], c);
    };
    cyl(plaza, .75, .7, fy - .3, fy + .45, C(0x8b867d));
    ride?.addPrism(ringAt(.75), fy - .3, fy + .45, { source: 'castro flagpole base' });
    cyl(flagpole, .16, .09, fy + .45, fy + H2, pole, 8);
    ride?.addPrism(ringAt(.16, 8), fy + .45, fy + 2.6, { source: 'castro flagpole' });
    cyl(flagpole, .22, .05, fy + H2, fy + H2 + .4, C(0xd7b450), 8);
    // the flag: 8.4 x 5.3 m, six stripes, a gentle standing wave along its length (both faces drawn)
    const FL = 8.4, FH = 5.3, dir = [Math.cos(-.25), Math.sin(-.25)], side = [-dir[1], dir[0]], nx = 12;
    const flagTop = fy + H2 - .25;
    for (let s = 0; s < 6; s++) for (let i = 0; i < nx; i++) {
      const v = (t, q) => { const w = Math.sin(t * 7.2 + .4) * .34 * t + Math.sin(t * 15) * .06 * t;
        return [fx + dir[0] * (.12 + FL * t) + side[0] * w, flagTop - FH * q - .5 * t * t, fz + dir[1] * (.12 + FL * t) + side[1] * w]; };
      const t0 = i / nx, t1 = (i + 1) / nx, q0 = s / 6, q1 = (s + 1) / 6, c = C(STRIPES[s]);
      const a = v(t0, q0), b = v(t1, q0), cc = v(t1, q1), d = v(t0, q1);
      flagpole.quad(a, b, cc, d, c); flagpole.quad(d, cc, b, a, c);
    }
    // transit entrance: a canopy of glass on steel over a low-walled opening, by the building's north face
    const ex = -2933.8, ez = 2929.4, ey = city.Terrain.groundAt(ex, ez) + lift, ew = 3.0, ed = 1.6;
    const corner = (dx, dz, y) => [ex + dx, y, ez + dz];
    const wall = C(0x8f8a80), steel = C(0x4b5257), roof = C(0x6f8792);
    const block = (b, x0, x1, z0, z1, ya, yb, c) => {
      const q = (p, r, s2, t2) => b.quad(p, r, s2, t2, c);
      // every face outward (sides, top, bottom): the canopy is seen from beneath
      q(corner(x1, z0, ya), corner(x0, z0, ya), corner(x0, z0, yb), corner(x1, z0, yb));
      q(corner(x0, z1, ya), corner(x1, z1, ya), corner(x1, z1, yb), corner(x0, z1, yb));
      q(corner(x0, z0, ya), corner(x0, z1, ya), corner(x0, z1, yb), corner(x0, z0, yb));
      q(corner(x1, z1, ya), corner(x1, z0, ya), corner(x1, z0, yb), corner(x1, z1, yb));
      q(corner(x0, z0, yb), corner(x0, z1, yb), corner(x1, z1, yb), corner(x1, z0, yb));
      q(corner(x0, z0, ya), corner(x1, z0, ya), corner(x1, z1, ya), corner(x0, z1, ya));
    };
    // low walls round three sides and a dark stairwell floor between them (seen from above)
    block(plaza, -ew, ew, -ed, -ed + .3, ey - .2, ey + 1.0, wall);
    block(plaza, -ew, -ew + .3, -ed, ed, ey - .2, ey + 1.0, wall);
    block(plaza, ew - .3, ew, -ed, ed, ey - .2, ey + 1.0, wall);
    // the south mouth is closed by a steel gate on the solid's edge (the station is not open to riders)
    block(plaza, -ew + .3, ew - .3, ed - .1, ed, ey - .2, ey + 1.0, steel);
    block(plaza, -ew + .3, ew - .3, -ed + .3, ed, ey - .2, ey + .02, C(0x2a2b2d));
    for (const [x, z] of [[-ew + .15, -ed + .15], [ew - .15, -ed + .15], [-ew + .15, ed - .15], [ew - .15, ed - .15]])
      block(plaza, x - .07, x + .07, z - .07, z + .07, ey + 1.0, ey + 3.0, steel);
    block(plaza, -ew - .3, ew + .3, -ed - .3, ed + .3, ey + 3.0, ey + 3.15, roof);
    // one solid: the walled opening, to the canopy's height (no one rides down the stairs)
    ride?.addPrism([corner(-ew, -ed, 0), corner(ew, -ed, 0), corner(ew, ed, 0), corner(-ew, ed, 0)].map(p => [p[0], p[2]]), ey - .2, ey + 3.15, { source: 'castro station entrance' });
    // a warm light in the canopy soffit after dusk
    plazaLights.quad(corner(-ew + .2, -ed + .2, ey + 2.98), corner(ew - .2, -ed + .2, ey + 2.98), corner(ew - .2, ed - .2, ey + 2.98), corner(-ew + .2, ed - .2, ey + 2.98), C(0xbfc4c6), C(0xffe7b8)); // facing down
    stats.plaza = { triangles: plaza.triangles + plazaLights.triangles + flagpole.triangles };
  }

  // ---- rainbow banners on Castro Street's lamp poles (the outer lamps' own positions, both blocks from Market to 19th)
  const banners = new Batch();
  if (lamps?.header?.format === 'sf-outer-lamps' && lamps.header.stride === 12) {
    const g = streets.graph, links = new Map();
    for (let i = 0; i < g.count; i++) { const e = g.edge(i); if (e.cnn === 3790000 || e.cnn === 3791000) links.set(i, e); }
    const view = new DataView(lamps.buf, lamps.offset), cloth = STRIPES.map(C), rod = C(0x2c2f33);
    let poles = 0;
    for (let i = 0; i < lamps.header.count; i++) {
      const e = links.get(view.getUint16(i * 12 + 8, true));
      if (!e) continue;
      const x = view.getFloat32(i * 12, true), z = view.getFloat32(i * 12 + 4, true), side = view.getInt8(i * 12 + 11);
      const kind = LAMP_KINDS[view.getUint8(i * 12 + 10)] ?? LAMP_KINDS[1];
      // out from the pole toward the road (lampFrame), the banner in the vertical plane through that direction
      const ox = e.uz * side, oz = -e.ux * side, base = city.Terrain.groundAt(x, z) + .15, r = kind.radius;
      const at = (d, y) => [x + ox * (r + d), base + y, z + oz * (r + d)];
      const W = .55, y0b = 4.3, y1b = 5.9;
      for (let k = 0; k < 6; k++) {
        const ya = y1b - (k + 1) * (y1b - y0b) / 6, yb = y1b - k * (y1b - y0b) / 6, c = cloth[k];
        const a = at(.02, ya), b = at(.02 + W, ya), cc = at(.02 + W, yb), d = at(.02, yb);
        banners.quad(a, b, cc, d, c); banners.quad(d, cc, b, a, c);
      }
      for (const y of [y0b - .03, y1b + .03]) {
        const a = at(0, y - .025), b = at(W + .06, y - .025), cc = at(W + .06, y + .025), d = at(0, y + .025);
        banners.quad(a, b, cc, d, rod); banners.quad(d, cc, b, a, rod);
      }
      poles++;
    }
    stats.banners = { poles, triangles: banners.triangles };
  }

  // ---- the rainbow crossings at 18th
  const crossings = new Batch();
  {
    const g = streets.graph, edges = [];
    for (let i = 0; i < g.count; i++) {
      const e = g.edge(i), arm = RAINBOW_ARMS.find(r => r[0] === e.cnn);
      if (!arm || !e.crossings) continue;
      const [nx, nz] = arm[1] ? [e.bx, e.bz] : [e.ax, e.az];
      if (Math.hypot(nx - RAINBOW_NODE[0], nz - RAINBOW_NODE[1]) > .5) continue;
      edges.push({ ...e, junctionEnd: arm[1] });
    }
    for (const { colour, ring: quad } of rainbowQuads(edges)) {
      const c = C(colour).multiplyScalar(.86); // worn
      for (const piece of streetCellPieces(quad)) {
        const p3 = piece.map(([x, z]) => [x, streetY(x, z) + .012, z]);
        for (let k = 1; k + 1 < p3.length; k++) {
          const a = p3[0], b = p3[k], cc = p3[k + 1];
          const ny = (b[2] - a[2]) * (cc[0] - a[0]) - (b[0] - a[0]) * (cc[2] - a[2]);
          if (ny >= 0) crossings.tri(a, b, cc, c); else crossings.tri(a, cc, b, c);
        }
      }
    }
    stats.crossings = { arms: edges.length, triangles: crossings.triangles };
  }
  tiles.clear();

  // ---- meshes: near group (theatre, lights, plaza) behind a level of detail; the far theatre beyond 420 m
  const mesh = (batch, material, name, cast) => {
    const g = batch.geometry(); if (!g) return null;
    const m = new THREE.Mesh(g, material); m.name = name; m.castShadow = cast; m.receiveShadow = true; return m;
  };
  // One level of detail for the whole site, centred on the theatre's front: within 420 m everything (the plaza is 45 m
  // and the 18th St crossings 125 m from it); beyond, only the plain theatre and the flag (no pop of the 23 m flag),
  // and nothing beyond 6 km. Hidden levels take no draw and no shadow pass.
  const lod = new THREE.LOD(); lod.name = 'Castro LOD'; lod.userData.viewLOD = true; lod.autoUpdate = false;
  lod.position.set(tcx, y0, tcz);
  const nearGroup = new THREE.Group(); nearGroup.name = 'Castro near';
  const plazaMesh = mesh(plaza, plain, 'Harvey Milk Plaza', true), plazaGlow = mesh(plazaLights, glow, 'Harvey Milk Plaza lights', false);
  const flagMesh = mesh(flagpole, plaster, 'Harvey Milk Plaza flag', true);
  const cross = mesh(crossings, paint, 'Castro rainbow crossings', false), flags = mesh(banners, plain, 'Castro lamp banners', false);
  for (const m of [mesh(near, plaster, 'Castro Theatre', true), mesh(lights, glow, 'Castro Theatre lights', false), plazaMesh, plazaGlow, flagMesh, cross, flags])
    if (m) { m.position.set(-tcx, -y0, -tcz); nearGroup.add(m); }
  const farGroup = new THREE.Group(); farGroup.name = 'Castro far';
  const farMesh = mesh(far, plaster, 'Castro Theatre far', false);
  if (farMesh) { farMesh.position.set(-tcx, -y0, -tcz); farGroup.add(farMesh); }
  if (flagMesh) { const m = new THREE.Mesh(flagMesh.geometry, plaster); m.name = 'Harvey Milk Plaza flag far'; m.position.copy(flagMesh.position); farGroup.add(m); }
  lod.addLevel(nearGroup, 0, .04); lod.addLevel(farGroup, 420, .04); lod.addLevel(new THREE.Object3D(), 6000, .04);
  root.add(lod);
  markStaticGeometry(root);
  return { group: root, stats, theatreFront: [tcx, y0, tcz],
    dispose() { root.traverse(o => o.geometry?.dispose()); for (const m of [plaster, plain, glow, paint]) m.dispose(); root.removeFromParent(); } };
}
