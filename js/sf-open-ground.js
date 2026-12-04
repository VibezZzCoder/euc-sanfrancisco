// SF Spin-off: EUC Thrills: MIT (c) 2026 VibezZzCoder.
// Where San Francisco's ground is wild open grass (city-openground, round 2): the unmown hill parks and open spaces,
// as soft discs [x, z, radius] in game metres (centres from the parks' coordinates, radii from their extent). Mown
// parks, golf courses, house lots and lawns are not listed and keep their green. The terrain shaders read this
// through one small shared map (`openGroundMap`, js/tsl-materials.js); the phone world's ground per vertex
// (js/sf-light-terrain.js). Steep unbuilt land of the regional "urban" class is dry wherever it is (js/region.js).
export const WILD_GROUND = [
  [-1120, 5060, 230],  // Bernal Heights Park
  [-3250, 2625, 115],  // Corona Heights
  [-4028, 3232, 55],   // Tank Hill
  [-3570, 3432, 75],   // Kite Hill
  [-4010, 4000, 430],  // Twin Peaks
  [-6140, 3595, 85],   // Grandview Park
  [-4590, 5600, 170],  // Mount Davidson
  [-2778, 5408, 80],   // Billy Goat Hill
  [-3518, 5630, 260],  // Glen Canyon
  [-1492, 7794, 650],  // McLaren Park
  [508, 7894, 300],    // Bayview Hill
  [-7600, -5200, 900], // Marin Headlands, above the bridge
  [-8800, -5600, 1100] // Marin Headlands, west
];
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// 1 inside a wild space, easing to 0 over its outer 30%.
export function wildGroundAt(x, z) {
  let w = 0;
  // Index loop and a box test before the distance (d < r needs |dx| < r and |dz| < r): same answer, called per vertex
  // by the phone world's near-ground rebuilds (2026-12-01).
  for (let k = 0; k < WILD_GROUND.length; k++) {
    const disc = WILD_GROUND[k], cx = disc[0], cz = disc[1], r = disc[2];
    if (!(Math.abs(x - cx) < r && Math.abs(z - cz) < r)) continue;
    const d = Math.hypot(x - cx, z - cz);
    if (d < r) w = Math.max(w, 1 - smooth(r * .7, r, d));
  }
  return w;
}
// The map's frame: 256 x 256 cells of about 70 m over the regional world.
export const WILD_MAP = { x0: -12500, z0: -7000, size: 18000, n: 256 };

// Installed on the city namespace when the game loads this module (main.js imports it after window.NYC exists), so the
// classic terrain scripts (tsl-materials.js, region.js) can read it; Node tests import the functions directly.
if (globalThis.window?.NYC) Object.assign(globalThis.window.NYC, { wildGroundAt, wildGroundFrame: WILD_MAP });
