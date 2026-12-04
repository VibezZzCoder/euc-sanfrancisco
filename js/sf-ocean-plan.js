// MIT © 2026 VibezZzCoder. See provenance/landmarks/ocean.md.
// Plan of the Pacific edge in plain numbers (no three.js): the highway rows,
// the seven mouths, the crossings and the furniture positions. The ground fit
// (tools/ocean_regions.py) uses the same definitions; keep the two in step.

export const UNPINCH = 22, SEAM_EAST = 14, GREEN_IN = 2, GREEN_OUT = 5.9, GREEN_NORTH = 1345;
export const ESPLANADE = [1430, 2560], STAIRS = [1515, 1750, 1929, 2030, 2350];
// Highway crossing at a single mouth: a band beside the street's right kerb line.
export const CROSS_GAP = .4, CROSS_WIDTH = 3;
// The esplanade's coping slab: from the wall line SLAB m inland, falling FALL to the sea;
// its inland edge is flush with the ground (tools/ocean_regions.py keeps the ground under it).
export const SLAB = 12, FALL = .005;
// Headland and windmill garden (mirrored in tools/ocean_regions.py where the ground is fitted).
export const LOOKOUT = [-9852, -9840, 1112, 1136];          // x0, x1, z0, z1: level plaza
export const LOOKOUT_LANE = 2;                                // the east lane of the lookout stays on the ground
export const CLIFF_HOUSE = { east: -9852, west: -9882, z0: 1110, z1: 1128 };   // the main block's core; wing west of it, terrace south
export const MILL = [-9456.1, 2028.3], MILL_PLAZA = [6.6, 9];
// The ring walk at the mill's foot: the north half (angle 0..π, z = mill z - r·sin), the one
// outline drawn (js/sf-ocean-mill.js), registered (below) and fitted (tools/ocean_regions.py).
export const millRingPoint = (r, t) => [MILL[0]+Math.cos(t)*r, MILL[1]-Math.sin(t)*r];
export const MILL_RING_SECTORS = 14;
export const MILL_PATH = [[-9463, 1957], [-9458.6, 2019.4], 1.6];
export const MILL_BEDS = [[-9476, 2010, 5.5, 4, 1], [-9442, 2010, 6, 4.5, 2], [-9478, 2030, 4, 6, 3], [-9436, 2032, 4.5, 6, 4],
  [-9474, 1988, 5, 3.5, 5], [-9450, 1990, 5, 3.5, 6],
  // Two long beds flanking the path in front of the map arrival (photo 133: beds in front, mill behind).
  [-9467.2, 1984, 3.3, 11, 7], [-9455.6, 1984, 3.3, 11, 8]];
// Trees behind the mill (south), planted by the park woodland kit (js/sf-gg-woodland.js).
// All Monterey cypress (species 0, photo 133; one species keeps them to one far draw).
export const MILL_TREES = [[-9484, 2044, 15, 0, 41], [-9492, 2027, 13, 0, 77], [-9430, 2046, 16, 0, 12], [-9418, 2030, 14, 0, 199],
  [-9440, 2060, 17, 0, 150], [-9472, 2050, 13, 0, 88]].map(([x, z, height, species, seed]) => ({ x, z, height, species, seed }));

// DataSF draws both carriageways into one node at every junction. Through the four
// single crossings the carriageways keep their alignment: within UNPINCH metres of the
// node each side follows the straight chord between its positions UNPINCH m either side.
export function highwayRows(links) {
  const atZ = (pts, z) => {
    const i = pts.findIndex(p => p[1] >= z);
    if (i <= 0) return pts[i === 0 ? 0 : pts.length - 1][0];
    const [x0, z0] = pts[i - 1], [x1, z1] = pts[i];
    return x0 + (x1 - x0) * (z - z0) / (z1 - z0);
  };
  const raw = [];
  for (let i = 0; i < links.length; i += 2) {
    const a = links[i].points, b = links[i + 1].points;
    const start = a[0][1], end = a.at(-1)[1], count = Math.ceil((end - start) / 4);
    for (let k = i ? 1 : 0; k <= count; k++) {
      const z = start + (end - start) * k / count;
      raw.push([z, atZ(a, z), atZ(b, z)]);
    }
  }
  const interp = (z, col) => {
    let i = raw.findIndex(r => r[0] >= z);
    if (i <= 0) return raw[i === 0 ? 0 : raw.length - 1][col];
    const p = raw[i - 1], q = raw[i];
    return p[col] + (q[col] - p[col]) * (z - p[0]) / (q[0] - p[0]);
  };
  const rows = raw.map(r => r.slice());
  for (let k = 2; k < links.length - 2; k += 2) {
    const zn = links[k].points[0][1];
    if (!(zn > 1400 && zn < 2400)) continue;
    const za = zn - UNPINCH, zb = zn + UNPINCH;
    for (const col of [1, 2]) {
      const va = interp(za, col), vb = interp(zb, col);
      for (let r = 0; r < raw.length; r++) if (raw[r][0] > za && raw[r][0] < zb)
        rows[r][col] = va + (vb - va) * (raw[r][0] - za) / (zb - za);
    }
  }
  return rows.map(([z, east, west]) => ({ z, x: (east + west) / 2, half: Math.abs(east - west) / 2 + 4.5, east, west }));
}

// Keep a*x + b*z + c >= 0 of a polygon.
export function clipHalf(poly, a, b, c) {
  const out = [];
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const p = poly[j], q = poly[i], dp = a * p[0] + b * p[1] + c, dq = a * q[0] + b * q[1] + c;
    if ((dp < 0) !== (dq < 0)) { const t = dp / (dp - dq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    if (dq >= 0) out.push(q);
  }
  return out;
}

export function createPlan(links, mouths) {
  const rows = highwayRows(links);
  const zs = rows.map(r => r.z);
  function find(z) {
    let lo = 0, hi = rows.length - 1;
    if (z <= zs[0]) return [0, 0, 0];
    if (z >= zs[hi]) return [hi, hi, 0];
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (zs[mid] <= z) lo = mid; else hi = mid; }
    return [lo, hi, (z - zs[lo]) / (zs[hi] - zs[lo])];
  }
  const at = z => {
    const [a, b, t] = find(z), p = rows[a], q = rows[b];
    return { x: p.x + (q.x - p.x) * t, half: p.half + (q.half - p.half) * t };
  };
  const tangent = z => {
    const dx = at(z + 2).x - at(z - 2).x, n = Math.hypot(dx, 4);
    return [dx / n, 4 / n];
  };
  const arms = [];
  mouths.forEach((m, index) => {
    for (const a of m.arms ?? [m]) arms.push({ ...a, mouth: index, split: !!m.arms, lobos: index === 0 });
  });
  const frame = (a, x, z) => {
    const [cx, cz] = a.seam, [ux, uz] = a.inward;
    return [(x - cx) * ux + (z - cz) * uz, -(x - cx) * uz + (z - cz) * ux];
  };
  const point = (a, t, s) => [a.seam[0] + t * a.inward[0] - s * a.inward[1], a.seam[1] + t * a.inward[1] + s * a.inward[0]];
  const inRows = z => z >= zs[0] && z <= zs.at(-1);
  const edges = z => { const r = at(z); return { west: r.x - r.half, east: r.x + r.half, x: r.x, half: r.half }; };
  // Where on an arm's line at offset s does x reach f(z)? Bisection on t.
  function lineMeets(a, s, f, lo = -60, hi = 80) {
    const g = t => { const [x, z] = point(a, t, s); return x - f(z); };
    let ga = g(lo);
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2, gm = g(mid);
      if ((gm < 0) === (ga < 0)) { lo = mid; ga = gm; } else hi = mid;
    }
    return (lo + hi) / 2;
  }
  const singles = arms.filter(a => a.single);
  // The two carriageways (median excluded) and the highway crossing band of each single mouth.
  function carriageway(x, z) {
    if (!inRows(z)) return false;
    const r = at(z), d = Math.abs(x - r.x);
    return d <= r.half && d >= Math.max(0, r.half - 9);
  }
  function median(x, z) {
    if (!inRows(z)) return false;
    const r = at(z);
    return Math.abs(x - r.x) < Math.max(0, r.half - 9);
  }
  const crossings = singles.map(a => {
    const s0 = a.curb[1] + CROSS_GAP, s1 = s0 + CROSS_WIDTH;
    const west = Math.min(...[s0, s1].map(s => lineMeets(a, s, z => edges(z).west - 1.2)));
    const east = Math.max(...[s0, s1].map(s => lineMeets(a, s, z => edges(z).east + GREEN_IN)));
    // East end: the greenway; west end: 1.2 m beyond the west carriageway edge.
    return { arm: a, s0, s1, t0: east, t1: west,
      ring: [point(a, east, s0), point(a, east, s1), point(a, west, s1), point(a, west, s0)] };
  });
  // Greenway crossing of each single arm's carriageway (between its kerb lines).
  const greenCrossings = singles.map(a => {
    const tIn = lineMeets(a, 0, z => edges(z).east + GREEN_IN), tOut = lineMeets(a, 0, z => edges(z).east + GREEN_OUT);
    return { arm: a, ring: [point(a, tOut, -a.curb[0]), point(a, tOut, a.curb[1]), point(a, tIn, a.curb[1]), point(a, tIn, -a.curb[0])] };
  });
  function insidePolygon(ring, x, z) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, zi] = ring[i], [xj, zj] = ring[j];
      if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
    }
    return inside;
  }
  const inCrossing = (x, z) => crossings.some(c => insidePolygon(c.ring, x, z)) ||
    greenCrossings.some(c => insidePolygon(c.ring, x, z));
  // Greenway gap: a single arm's carriageway; a street-drawn junction's whole section.
  function crossingGap(x, z) {
    for (const a of arms) {
      const [t, s] = frame(a, x, z);
      if (a.single) { if (t >= -2 && t <= a.length + 4 && s >= -a.curb[0] - .3 && s <= a.curb[1] + .3) return true; }
      else if (t >= -66 && t <= a.length + 4 && s >= -a.left - 3 && s <= a.right + 3) return true;
    }
    return false;
  }
  // A street-drawn junction (Lincoln, Sloat): its fixed section and apron, padded.
  const splitZone = (x, z) => arms.some(a => {
    if (a.single || !a.split) return false;
    const [t, s] = frame(a, x, z);
    return t >= -66 && t <= a.length + 4 && s >= -a.left - 3 && s <= a.right + 3;
  });
  // A polygon minus the street parts the greenway does not cross on site ground: a
  // single street's carriageway (a marked crossing instead), a street-drawn junction's
  // section with its corner returns. Convex pieces; used for paving and ownership alike.
  function minusGaps(poly) {
    let pieces = [poly];
    for (const a of arms) {
      const [cx, cz] = a.seam, [ux, uz] = a.inward;
      const sLo = a.single ? -a.curb[0] - .3 : -a.left - 3, sHi = a.single ? a.curb[1] + .3 : a.right + 3;
      const tLo = a.single ? -2 : -66, tHi = a.length + 4;
      const sPlane = (k, off) => [-uz * k, ux * k, (cx * uz - cz * ux) * k - off * k];
      const tPlane = (k, off) => [ux * k, uz * k, (-cx * ux - cz * uz) * k - off * k];
      const next = [];
      for (const p of pieces) {
        const below = clipHalf(p, ...sPlane(-1, sLo)), above = clipHalf(p, ...sPlane(1, sHi));
        const mid = clipHalf(clipHalf(p, ...sPlane(1, sLo)), ...sPlane(-1, sHi));
        if (below.length >= 3) next.push(below);
        if (above.length >= 3) next.push(above);
        if (mid.length >= 3) {
          const before = clipHalf(mid, ...tPlane(-1, tLo)), after = clipHalf(mid, ...tPlane(1, tHi));
          if (before.length >= 3) next.push(before);
          if (after.length >= 3) next.push(after);
        }
      }
      pieces = next;
    }
    return pieces;
  }
  // The median: runs of z where it is at least MEDIAN_MIN wide, outside the street-drawn
  // junctions and broken over each highway crossing band (0.3 m clear either side), so
  // each crossing has a nose on either side and the refuge signal stands on the far one.
  const MEDIAN_MIN = .75;
  function medianRuns(step = 2) {
    const gaps = crossings.map(c => {
      const sAt = z => frame(c.arm, at(z).x, z)[1];
      const solve = target => { let lo = c.arm.seam[1]-25, hi = c.arm.seam[1]+25;
        const f = z => sAt(z)-target, flo = f(lo);
        for (let k = 0; k < 60; k++) { const m = (lo+hi)/2; if ((f(m) < 0) === (flo < 0)) lo = m; else hi = m; }
        return (lo+hi)/2; };
      const a = solve(c.s0-.3), b = solve(c.s1+.3);
      return [Math.min(a, b), Math.max(a, b)];
    });
    const z0 = zs[0], z1 = zs.at(-1), cuts = gaps.flat();
    const ok = z => at(z).half-9 >= MEDIAN_MIN && !splitZone(at(z).x, z) && !gaps.some(([a, b]) => z > a && z < b);
    const stations = [];
    for (let z = z0; z <= z1; z += step) stations.push(z);
    stations.push(...cuts);
    stations.sort((p, q) => p-q);
    const runs = [];
    let run = null;
    for (let i = 1; i < stations.length; i++) {
      const a = stations[i-1], b = stations[i];
      if (b-a < 1e-3) continue;
      if (ok((a+b)/2)) { if (!run) runs.push(run = [a]); run.push(b); } else run = null;
    }
    return runs;
  }
  // Pedestrian signals: one post at each end of a highway crossing and one on the
  // median refuge, each 0.6 m beyond the crossing band on the side away from the
  // street, behind every kerb line and outside every walk's clear width.
  const signals = [];
  for (const c of crossings) {
    const a = c.arm, s = c.s1 + .6;
    const tEast = lineMeets(a, s, z => edges(z).east + 1.0), tWest = lineMeets(a, s, z => edges(z).west - .9);
    const tMid = lineMeets(a, s, z => edges(z).x);
    for (const [t, faces] of [[tEast, 1], [tMid, 2], [tWest, 1]]) {
      const [x, z] = point(a, t, s);
      signals.push({ x, z, yaw: Math.atan2(a.inward[0], a.inward[1]), faces, mouth: a.mouth });
    }
  }
  return { links, rows, at, tangent, arms, singles, frame, point, edges, inRows, carriageway, median, crossings,
    greenCrossings, inCrossing, crossingGap, splitZone, minusGaps, medianRuns, signals, insidePolygon };
}

// Street-site registration (js/sf-street-sites.js registerStreetSite, without heightAt):
// the carriageways reach by reach, each single crossing's whole outer width from its
// seam, the greenway in runs that stop short of the two street-drawn junctions (whose
// own sidewalks the street layer keeps), the esplanade with its slab and seats, the
// crossing connectors and the map run-outs. The outer street layer emits nothing inside
// these polygons, and the outer lamps and parking skip any point inside them.
// Greenway kerb ramps (Full: the street layer's raised corner sidewalks, js/sf-region-streets.js).
// At Lincoln's south side and at Sloat the greenway's line meets a street-drawn corner
// sidewalk 15 cm high, 0–3.2 m past the end of the site's paving. The site owns the strip
// up to that kerb and lays a ramp on its paving: a plane rising along the path
// (its own grade, along the path only)
// to KERB_RISE at a straight line fitted on the site's side of the kerb, then level to the
// kerb itself. Kerb z per greenway offset (GREEN_IN to GREEN_OUT every .25 m), measured with
// the street layer (tests/sf-ocean-site.test.mjs checks them); dir: from the paving to the kerb.
export const KERB_RISE = .15;
export const GREEN_RAMPS = [
  { name: 'Lincoln south', dir: -1, grade: .025, kerb: [2761.58, 2761.78, 2761.96, 2762.26, 2762.58, 2762.9, 2763.18, 2763.42, 2763.68,
    2763.92, 2764.42, 2765.02, 2765.52, 2766.12, 2766.22, 2766.32] },
  { name: 'Sloat', dir: 1, grade: .025, kerb: [5871.86, 5871.76, 5871.52, 5871.28, 5871.04, 5871.08, 5871.16, 5871.26, 5871.36, 5871.46,
    5871.56, 5871.68, 5871.8, 5871.92, 5872.04, 5872.16],
    // the sidewalk's own height there (its first five offsets sit 6 mm low)
    rise: [.1439, .1436, .1438, .1441, .1443, .15, .15, .15, .15, .15, .15, .15, .15, .15, .15, .15] }];
// Pure geometry of one ramp: offsets, the true kerb, the fitted line, the paving's end per
// offset (where the junction gap begins) and height(off, z) above the ground.
export function rampGeometry(plan, ramp) {
  const offs = ramp.kerb.map((_, i) => GREEN_IN + i * .25);
  if (offs.at(-1) < GREEN_OUT - 1e-9) { offs.push(GREEN_OUT); ramp = { ...ramp, kerb: [...ramp.kerb, ramp.kerb.at(-1) + (ramp.kerb.at(-1) - ramp.kerb.at(-2)) * (GREEN_OUT - offs.at(-2)) / .25] }; }
  // The ramp rises along the path only (no cross-fall of its own): it reaches the
  // sidewalk's height at the line across the path where the kerb is nearest the
  // paving, then stays level (a landing) up to the kerb, diagonal or curved.
  const n = offs.length, near = ramp.dir > 0 ? Math.min(...ramp.kerb) : Math.max(...ramp.kerb);
  const fit = () => near;
  const kerbAt = off => { const u = Math.min(Math.max((off - GREEN_IN) / .25, 0), n - 1.000001), i = Math.floor(u), f = u - i;
    return ramp.kerb[i] + (ramp.kerb[i + 1] - ramp.kerb[i]) * f; };
  // The sidewalk's height at its edge, as a straight fit across the path (mm-level variation).
  const rises = ramp.rise ?? offs.map(() => KERB_RISE), m = rises.length;
  const ro = offs.slice(0, m), rmo = ro.reduce((a, b) => a + b) / m, rmz = rises.reduce((a, b) => a + b) / m;
  let rxy = 0, rxx = 0;
  ro.forEach((o, i) => { rxy += (o - rmo) * (rises[i] - rmz); rxx += (o - rmo) ** 2; });
  const riseAt = off => rmz + (rxy / rxx) * (off - rmo);
  const height = (off, z) => { const top = riseAt(off); return Math.min(top, Math.max(0, top - ramp.grade * (fit(off) - z) * ramp.dir)); };
  const length = KERB_RISE / ramp.grade;
  const start = off => fit(off) - ramp.dir * length;
  const pavingEnd = off => { let z = start(off);
    for (let i = 0; i < 2000; i++) { const r = plan.at(z); if (plan.splitZone(r.x + r.half + off, z)) return z; z += ramp.dir * .01; }
    return z; };
  return { offs, kerbAt, fit, height, start, pavingEnd, riseAt, name: ramp.name, dir: ramp.dir,
    x: (off, z) => { const r = plan.at(z); return r.x + r.half + off; } };
}

export function siteRegistration(plan) {
  const rows = plan.rows, left = r => r.x - r.half, right = r => r.x + r.half, wall = r => left(r) - 38;
  const lobos = plan.arms[0];
  const south = ([x, z]) => (x - lobos.seam[0]) * lobos.inward[0] + (z - lobos.seam[1]) * lobos.inward[1] >= 0;
  function clipLobos(points) {
    const ring = [], d = p => (p[0] - lobos.seam[0]) * lobos.inward[0] + (p[1] - lobos.seam[1]) * lobos.inward[1];
    let a = points.at(-1);
    for (const b of points) {
      if (south(a) !== south(b)) { const k = d(a) / (d(a) - d(b)); ring.push([a[0] + k * (b[0] - a[0]), a[1] + k * (b[1] - a[1])]); }
      if (south(b)) ring.push(b);
      a = b;
    }
    return ring;
  }
  const polygons = [];
  for (let i = 0; i < rows.length - 1; i += 8) {
    const span = rows.slice(i, i + 9);
    const ring = clipLobos([...span.map(r => [left(r), r.z]), ...span.slice().reverse().map(r => [right(r), r.z])]);
    if (ring.length >= 3) polygons.push(ring);
  }
  const ends = [], fixedSections = [];
  for (const a of plan.arms) {
    const [x, z] = a.seam, [dx, dz] = a.inward;
    if (!a.single) {
      if (a.split) fixedSections.push([-a.left, a.right].map(s => [x - dz * s, z + dx * s]));
      continue;
    }
    // Through the highway and 8 m beyond its far edge: the street's junction pad is round.
    polygons.push([plan.point(a, 0, -a.left - .02), plan.point(a, 0, a.right + .02),
      plan.point(a, a.length + 8, a.right + .02), plan.point(a, a.length + 8, -a.left - .02)]);
    const [ex, ez] = plan.point(a, 0, (a.right - a.left) / 2);
    ends.push({ x: ex, z: ez, width: a.left + a.right, heading: Math.atan2(-dx, -dz), joinsStreet: true, flushOpening: true });
  }
  // The greenway band, clipped exactly as its paving is (plan.minusGaps), row by row.
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i];
    if (b.z <= GREEN_NORTH) continue;
    const za = Math.max(a.z, GREEN_NORTH), r = plan.at(za);
    const quad = [[r.x + r.half, za], [r.x + r.half + GREEN_OUT + .3, za], [right(b) + GREEN_OUT + .3, b.z], [right(b), b.z]];
    polygons.push(...plan.minusGaps(quad));
  }
  const esplanade = rows.filter(r => r.z > ESPLANADE[0] - 4 && r.z < ESPLANADE[1] + 4);
  for (let i = 0; i < esplanade.length - 1; i += 16) {
    const span = esplanade.slice(i, i + 17);
    polygons.push([...span.map(r => [wall(r) - 9, r.z]), ...span.slice().reverse().map(r => [wall(r) + SLAB + 1, r.z])]);
  }
  for (const c of plan.crossings) {
    const p = (t, s) => plan.point(c.arm, t, s);
    polygons.push([p(c.t1 - 2, c.s0 - .3), p(c.t1 - 2, c.s1 + .3), p(c.t1 + 30, c.s1 + .3), p(c.t1 + 30, c.s0 - .3)]);
  }
  // The Cliff House lookout plaza; the windmill's half-ring plaza and its path.
  const [lx0, lx1, lz0, lz1] = LOOKOUT;
  polygons.push([[lx0, lz0], [lx1, lz0], [lx1, lz1], [lx0, lz1]]);
  const ring = [];
  for (let i = 0; i <= MILL_RING_SECTORS; i++) ring.push(millRingPoint(MILL_PLAZA[1], Math.PI*i/MILL_RING_SECTORS));
  for (let i = MILL_RING_SECTORS; i >= 0; i--) ring.push(millRingPoint(MILL_PLAZA[0], Math.PI*i/MILL_RING_SECTORS));
  polygons.push(ring);
  const [[ax, az], [bx, bz], hw] = MILL_PATH, L = Math.hypot(bx-ax, bz-az), nx = -(bz-az)/L*hw, nz = (bx-ax)/L*hw;
  polygons.push([[ax+nx, az+nz], [ax-nx, az-nz], [bx-nx, bz-nz], [bx+nx, bz+nz]]);
  for (const r of RUNOUTS) {
    const ux = Math.sin(r.heading), uz = Math.cos(r.heading), half = 2.5, len = 28;
    polygons.push([[r.x - uz * half, r.z + ux * half], [r.x + uz * half, r.z - ux * half],
      [r.x + uz * half + ux * len, r.z - ux * half + uz * len], [r.x - uz * half + ux * len, r.z + ux * half + uz * len]]);
  }
  // The strip from each kerb ramp's paving end up to the street's kerb (owned: ramp only).
  for (const ramp of GREEN_RAMPS) {
    const g = rampGeometry(plan, ramp), backZ = g.offs.map(o => g.pavingEnd(o) - g.dir * .1);
    const back = g.offs.map((o, i) => [g.x(o, backZ[i]), backZ[i]]);
    const front = g.offs.map((o, i) => { const z = g.dir * (g.kerbAt(o) - g.dir * .01 - backZ[i]) > 0 ? g.kerbAt(o) - g.dir * .01 : backZ[i];
      return [g.x(o, z), z]; });
    polygons.push([...back, ...front.reverse()]);
  }
  return { polygons, ends, fixedSections, replacesCNNs: plan.links.map(l => l.cnn) };
}

// Keep-clear masks on neighbouring streets (a street site in a height range no ground
// reaches, KEEP_CLEAR_Y: street drawing and riding ask with a height and are unaffected,
// while baked kerb cars, lamp poles and regional trees inside are dropped at run time):
// 8 m of each single crossing's street outward of its seam, 8 m of the street-drawn
// junctions' sidewalks where the greenway ends at Lincoln and Sloat, and the map run-outs.
export const KEEP_CLEAR_Y = [-1000, -999];
export function keepClear(plan) {
  const out = [];
  for (const a of plan.singles) {
    const p = (t, s) => plan.point(a, t, s);
    out.push([p(-8, -a.left - .5), p(-8, a.right + .5), p(.5, a.right + .5), p(.5, -a.left - .5)]);
  }
  // Greenway ends: where its centre line enters or leaves a street-drawn junction.
  let inside = null, last = null;
  for (let z = GREEN_NORTH; z <= plan.rows.at(-1).z; z += .5) {
    const r = plan.at(z), x = r.x + r.half + (GREEN_IN + GREEN_OUT) / 2, gap = plan.splitZone(x, z);
    if (inside !== null && gap !== inside) {
      const z0 = gap ? z : z - 8, z1 = gap ? z + 8 : z;
      const a = plan.at(z0), b = plan.at(z1);
      out.push([[a.x + a.half - .5, z0], [a.x + a.half + GREEN_OUT + 1, z0], [b.x + b.half + GREEN_OUT + 1, z1], [b.x + b.half - .5, z1]]);
    }
    inside = gap; last = z;
  }
  void last;
  for (const r of RUNOUT_CLEAR) {
    const ux = Math.sin(r.heading), uz = Math.cos(r.heading), half = 2.5, len = 28;
    out.push([[r.x - uz * half, r.z + ux * half], [r.x + uz * half, r.z - ux * half],
      [r.x + uz * half + ux * len, r.z - ux * half + uz * len], [r.x - uz * half + ux * len, r.z + ux * half + uz * len]]);
  }
  return out;
}
// Run-outs outside the site's own polygons that reach a street: none since the lookout
// and the windmill path are owned plazas (js/sf-destinations.js).
export const RUNOUT_CLEAR = [];
// Map run-outs to keep clear of baked street furniture. The outer lamps and parking
// stand only on street sidewalks and kerbs; the seawall arrival lies inside the
// esplanade polygon and the windmill garden's run-out crosses no street. Empty until
// an arrival's run-out reaches a street.
export const RUNOUTS = [];
