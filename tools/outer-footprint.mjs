// MIT © 2026 VibezZzCoder. The outer traffic's whole-footprint check (tools/build-outer-paths.mjs and
// tests/sf-outer-traffic.test.mjs): a moving car is an oriented rectangle (half width CAR_HALF_W: the widest outer
// body 0.92 m plus a 0.15 m margin; half length CAR_HALF_L 2.30 m) centred on a lane or connector pose, facing (dx, dz).
//   onRoad(x, z, dx, dz)   every one of its test points lies on the drawn carriageway (field() === 0): the middle row
//                          at five offsets across, both ends at the centre and both corners;
//   parkedHit(...)         index of a parked space whose envelope (PARK_HALF_L x PARK_HALF_W, axis along its link)
//                          the rectangle overlaps (separating-axis test), or -1; spaces with skip[k] set are ignored.
export const CAR_HALF_W = 0.92 + 0.15, CAR_HALF_L = 2.30, PARK_HALF_L = 2.25, PARK_HALF_W = 0.90;

export function footprint({ field, graph, parking, skip = null, grow = 0, growLength = grow }) {
  // (a sweep at step d covers the poses between its stations only with growLength >= d / 2)
  const W = CAR_HALF_W + grow, L = CAR_HALF_L + growLength;
  // test points in the car's frame: [along, across]
  const pts = [[0, -W], [0, -W / 2], [0, 0], [0, W / 2], [0, W], [L, -W], [L, 0], [L, W], [-L, -W], [-L, 0], [-L, W]];
  function onRoad(x, z, dx, dz) {
    for (const [l, o] of pts) if (field(x + dx * l + dz * o, z + dz * l - dx * o) !== 0) return false;
    return true;
  }
  // parked spaces in 16 m cells, each with its link's axis
  const cells = new Map(), n = parking ? parking.count : 0;
  const ax = new Float32Array(n), az = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const e = graph.edge(parking.link[k]);
    ax[k] = e.ux; az[k] = e.uz;
    const key = Math.floor(parking.x[k] / 16) * 8192 + Math.floor(parking.z[k] / 16);
    (cells.get(key) ?? cells.set(key, []).get(key)).push(k);
  }
  // half projection of a rectangle (half extents hl along (ux, uz), hw across) on the unit axis (px, pz)
  const proj = (ux, uz, hl, hw, px, pz) => hl * Math.abs(ux * px + uz * pz) + hw * Math.abs(-uz * px + ux * pz);
  function overlaps(x, z, dx, dz, k) {
    const cx = parking.x[k] - x, cz = parking.z[k] - z, ux = ax[k], uz = az[k];
    for (const [px, pz] of [[dx, dz], [-dz, dx], [ux, uz], [-uz, ux]]) {
      const d = Math.abs(cx * px + cz * pz);
      if (d >= proj(dx, dz, L, W, px, pz) + proj(ux, uz, PARK_HALF_L, PARK_HALF_W, px, pz)) return false;
    }
    return true;
  }
  function parkedHit(x, z, dx, dz) {
    if (!n) return -1;
    const gx = Math.floor(x / 16), gz = Math.floor(z / 16);
    for (let a = gx - 1; a <= gx + 1; a++) for (let b = gz - 1; b <= gz + 1; b++) {
      const list = cells.get(a * 8192 + b);
      if (!list) continue;
      for (const k of list) if (!(skip && skip[k]) && overlaps(x, z, dx, dz, k)) return k;
    }
    return -1;
  }
  return { onRoad, parkedHit, overlaps };
}
