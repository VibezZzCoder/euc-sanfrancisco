// Differential tests compare the renderer's output for identical street
// markings. Use today's layout with each implementation of the buffer writer.
// ba4068a retired the opaque track bed and widened and darkened the steel rails.
export function currentRails(text) {
  for (const [from, to] of [
    ['strip(ax, az, bx, bz, 2.6, TRACK_BED, 1, 1, true);', ''],
    ['0.08, STEEL, 1, 1, true, 0.004);', '0.12, STEEL, 3, 1, true, 0.004);'],
    ['const STEEL = new THREE.Color(0x8d8f91);', 'const STEEL = new THREE.Color(0x606269);']
  ]) {
    if (text.split(from).length !== 2) throw Error('Missing unique rail oracle edit: ' + from);
    text = text.replace(from, to);
  }
  return text;
}
export function withCurrentMarkings(historical, current) {
  const section = /  function curbs\(e, s\)[\s\S]*?(?=  \/\/ (?:Surface rail|The route data stops))/;
  const recipe = current.match(section);
  if (!recipe || !section.test(historical)) throw Error('Missing road markings recipe');
  const matcher = current.match(/function createBikewayMatcher\(\)[\s\S]*?(?=function buildRoadPaint)/);
  if (!matcher) throw Error('Missing shared bikeway matcher');
  return matcher[0] + historical.replace('function buildRoadPaint(scene, network)', 'function buildRoadPaint(scene, network, mappedBuilding=null)')
    .replace(section, () => recipe[0]);
}
