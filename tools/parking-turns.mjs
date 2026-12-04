// Bake-only swept envelope. Follow both wheelsets around each lane-to-lane curve;
// extend over either endpoint exactly as a bus straddling the join does.
export function reserveTurns(network, provider) {
  const p = {}, q = {};
  const envelopes = [[3.6, 1.3, 6], [1.4, 1.05, 2.5]];
  for (const e of network.edges) {
    for (const move of e.moves) {
      for (const [i, j] of move.out.entries()) {
        if (j < 0) continue;
        const f = move.to, c = network.connector(e, i, f, j);
        function axle(s, out) {
          if (s < 0) {
            out.x = c.x0 + s * e.dx;
            out.z = c.z0 + s * e.dz;
          } else if (s > c.len) {
            out.x = c.x3 + (s - c.len) * f.dx;
            out.z = c.z3 + (s - c.len) * f.dz;
          } else network.curvePoint(c, s, out);
        }
        for (let s = -6; s < c.len + 6; s += .4) {
          for (const [axleOffset, halfWidth, halfLength] of envelopes) {
            axle(s - axleOffset, p);
            axle(s + axleOffset, q);
            const y = network.curveY(c, Math.max(0, Math.min(s, c.len)));
            // Pad discrete samples for travel and rotation between adjacent poses.
            provider.reserve(
              (p.x + q.x) / 2,
              (p.z + q.z) / 2,
              Math.atan2(q.x - p.x, q.z - p.z),
              halfWidth + .35,
              halfLength + .35,
              y - .5,
              y + 3.6,
            );
          }
        }
      }
    }
  }
}
