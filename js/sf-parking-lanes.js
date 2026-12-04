// Reserve kerb space on surveyed links without removing a route, approach or signal movement.
// Keep existing, obstacle-tested lane centres and their exact terrain profiles. Compress the old
// lane-to-lane maps monotonically onto the retained lanes, before anyone asks for a connector.
export const parkingEdgeKey = e => `${e.arrive.link}:${e.x0}:${e.z0}:${e.to.x}:${e.to.z}`;

export function applyParkingLanePlan(network, plan, crossSlopeLinks = new Set(), lanePlan) {
  const retained = new Map();
  let narrowed = 0, lanesRemoved = 0;
  for (const e of network.edges) {
    const link = e.arrive?.link, allowance = plan.has(link);
    if (!allowance || e.bore || e.divided || e.lanes.length < 2) continue;
    const indices = e.lanes.map((_, i) => i);
    // A steep one-way shoulder can take a 5 m-deep transverse row if traffic
    // stays in the opposite existing lane. No centre, profile or wire is shifted.
    const crossSlope = crossSlopeLinks.has(link);
    const fits = lanePlan ? indices.filter(i => !lanePlan[parkingEdgeKey(e)]?.includes(e.lanes[i])) : crossSlope ? [indices.at(-1)] : indices.filter((i) => Math.abs(e.lanes[i]) + 3.75 <= e.half);
    if (!fits.length) {
      fits.push(indices.reduce((a, b) => Math.abs(e.lanes[a]) <= Math.abs(e.lanes[b]) ? a : b));
    }
    if (fits.length === indices.length) continue;
    const map = indices.map((i) =>
      fits.reduce(
        (best, k, j) =>
          Math.abs(e.lanes[i] - e.lanes[k]) < Math.abs(e.lanes[i] - e.lanes[fits[best]]) ? j : best,
        0,
      )
    );
    retained.set(e, { fits, map });
    narrowed++;
    lanesRemoved += indices.length - fits.length;
  }
  for (const edge of network.edges) {
    const from = retained.get(edge);
    for (const move of edge.moves) {
      const to = retained.get(move.to);
      if (!from && !to) continue;
      const next = new Array(from?.fits.length ?? edge.lanes.length).fill(-1);
      // Keep the exact original connection of each surviving lane where possible. Redistribute a removed
      // lane's turn to its nearest survivor if that survivor did not already offer this turn.
      for (let i = 0; i < next.length; i++) {
        const j = move.out[from ? from.fits[i] : i];
        if (j >= 0) next[i] = to ? to.map[j] : j;
      }
      for (let i = 0; i < move.out.length; i++) {
        const k = from ? from.map[i] : i, j = move.out[i];
        if (next[k] < 0 && j >= 0) next[k] = to ? to.map[j] : j;
      }
      move.out = next;
    }
  }
  for (const [e, { fits }] of retained) {
    e.lanes = fits.map((i) => e.lanes[i]);
    e.laneProf = fits.map((i) => e.laneProf[i]);
  }
  return { narrowed, lanesRemoved };
}
