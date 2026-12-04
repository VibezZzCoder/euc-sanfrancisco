// Keep old actor, body and rig implementations but run them under today's
// traffic rules. These seeded routes are outside the Embarcadero plaza.
const SPAWN_ORDER = [
  ['    Object.assign(track, { ax, az, ux: e.dx, uz: e.dz, len: e.len, node: null, side: 0, line: 0 });\n', ''],
  ['    for (let s = 0; s < e.len + 1.5; s += 1.5) {',
    '    Object.assign(track, { ax, az, ux: e.dx, uz: e.dz, len: e.len, node: null, side: 0, line: 0 });\n' +
    '    pending = 1; pendingEdge = e;\n    return true;\n  }\n  function sidewalkValid(e) {\n    const { ax, az } = track;\n' +
    '    for (let s = 0; s < e.len + 1.5; s += 1.5) {'],
  ['  function sidewalkTrack(e) {', '  let pending = 0, pendingEdge = null;\n  function sidewalkTrack(e) {'],
  ['    const cz = n.z + arm.uz * back;\n', '    const cz = n.z + arm.uz * back;\n' +
    '    const reach = Math.hypot(cx - focusX, cz - focusZ), R = road.half + 10.25;\n' +
    '    if (reach + R < spawnRMin || reach - R > spawnRMax) return false;\n'],
  ['    if (!walkable2D(ax, az, ax + ux * len, az + uz * len)) return false;\n', ''],
  ['    if (!onSidewalk(ax, az) || !onSidewalk(ax + ux * len, az + uz * len) || window.NYC.Terrain.slopeAt(ax,az) > .40 || window.NYC.Terrain.slopeAt(ax+ux*len,az+uz*len) > .40) return false;\n', ''],
  ['    Object.assign(track, { ax, az, ux, uz, len, node: n, side: arm.side, line: back });\n',
    '    Object.assign(track, { ax, az, ux, uz, len, node: n, side: arm.side, line: back });\n    pending = 2; pendingEdge = null;\n'],
  ['  function spawnPed(p, rMin, rMax, hidden) {\n',
    '  function crosswalkValid() {\n    const { ax, az, ux, uz, len } = track;\n' +
    '    if (!walkable2D(ax, az, ax + ux * len, az + uz * len)) return false;\n' +
    '    if (!onSidewalk(ax, az) || !onSidewalk(ax + ux * len, az + uz * len) || window.NYC.Terrain.slopeAt(ax,az) > .40 || window.NYC.Terrain.slopeAt(ax+ux*len,az+uz*len) > .40) return false;\n' +
    '    return true;\n  }\n' +
    '  function trackValid() {\n    const kind = pending, e = pendingEdge;\n    pending = 0; pendingEdge = null;\n' +
    '    return kind === 1 ? sidewalkValid(e) : kind === 2 ? crosswalkValid() : true;\n  }\n' +
    '  let spawnRMin = 0, spawnRMax = Infinity;\n  function spawnPed(p, rMin, rMax, hidden) {\n    spawnRMin = rMin; spawnRMax = rMax;\n'],
  ['      if (crosswalk && track.node.curb.some((q) => Math.hypot(q.x - x, q.z - z) < QUEUE_GAP)) continue;\n',
    '      if (crosswalk && track.node.curb.some((q) => Math.hypot(q.x - x, q.z - z) < QUEUE_GAP)) continue;\n      if (!trackValid()) continue;\n']
];
function currentTrafficRules(source) {
  for (const [from, to] of [
    ['crossesStreets: i % 6', 'plazaWalker: i > 0 && i % 67 === 0, crossesStreets: i % 6'],
    ['buildRoadNetwork, signalPhase, walkSignal,', 'buildRoadNetwork, signalGroupPhase, signalGroupWalk,'],
    ['signalPhase(clock + (e.to.signalOffset || 0), e.axisIndex === 0)', 'signalGroupPhase(clock + (e.to.signalOffset || 0), e.axisIndex, e.to.groupCount)'],
    ['walkSignal(clock + (n.signalOffset || 0), !!arm && arm.group !== 0)', 'signalGroupWalk(clock + (n.signalOffset || 0), arm ? arm.group : 0, n.groupCount)'],
    ['|| !b || b.rail) return false;', '|| !b || b.rail || window.NYC.Terrain.slopeAt(x,z) > .40) return false;'],
    ['if (!onSidewalk(ax, az) || !onSidewalk(ax + ux * len, az + uz * len)) return false;',
      'if (!onSidewalk(ax, az) || !onSidewalk(ax + ux * len, az + uz * len) || window.NYC.Terrain.slopeAt(ax,az) > .40 || window.NYC.Terrain.slopeAt(ax+ux*len,az+uz*len) > .40) return false;'],
    // crossfall roll toward the vehicle's local +x side (2026-11-29; the old sign put one side's wheels 6 cm off)
    ['(_normal.x * v.tz - _normal.z * v.tx)', '(_normal.z * v.tx - _normal.x * v.tz)'],
    // pedestrian spawn tests a candidate point's distance and visibility before validating its track (frame cost
    // at the Painted Ladies, 2026-11-30): same accepted candidates, different order of random draws
    ...SPAWN_ORDER
  ]) {
    if (source.split(from).length !== 2) throw Error(`Missing unique historical traffic rule: ${from}`);
    source = source.replace(from, to);
  }
  return source;
}
module.exports = { currentTrafficRules };
