// SF Spin-off: EUC Thrills — © 2026 VibezZzCoder, MIT.
// Main Post walks (world x, z). tools/build-presidio-ground.py reads these
// literals to fit the ground under them; keep each a plain JSON array.
// Ends that meet a street stop at the back of its sidewalk (DataSF graph), each
// moved along the street (at most 6.2 m) to where the drawn sidewalk top varies
// least across the walk's width (at most 2.23%: clear of driveway dips).

// Main Parade: the block between Montgomery, Lincoln, Anza and Sheridan, kept
// at least half a metre clear of the street layer's own back of sidewalk
// (including its widened corners), rays every 2 degrees from the centre.
export const paradeLawn = [[-4888.7,-1313.75],[-4968.82,-1180.53],[-4981.52,-1149.24],[-4992.14,-1154.83],[-4997.45,-1157.29],[-5002.59,-1160.07],[-5049.17,-1193.06],[-5052.62,-1197.65],[-5042.54,-1215.21],[-4902.02,-1447.94],[-4892.2,-1462.4],[-4886.58,-1461.89],[-4860.07,-1453.05],[-4821.89,-1436.58],[-4819.26,-1430.83],[-4835.93,-1401.49]];
// The lawn's Anza Avenue edge (palm row, photo 147).
export const ANZA_EDGE = [[-4835.93,-1401.49],[-4968.82,-1180.53]];

// [name, half width, polyline, street at the start?, street at the end?]
export const postPaths = [
  ["Parade diagonal north",1.4,[[-4869.153,-1457.022],[-5017.161,-1169.34]],1,1],
  ["Parade diagonal south",1.4,[[-5030.913,-1179.07],[-4826.579,-1439.512]],1,1],
  ["Parade cross walk",1.4,[[-4964.973,-1345.239],[-4896.756,-1298.755]],1,1],
  ["Barracks walk",1.2,[[-4929.035,-1466.47],[-4952.874,-1426.568],[-4957.327,-1411.604],[-4981.174,-1372.268],[-4992.527,-1361.404],[-5016.374,-1322.068],[-5024.027,-1309.204],[-5047.874,-1269.868],[-5055.527,-1257.504],[-5073.931,-1227.147]],1,0],
  ["Barracks walk to Montgomery 1",1.0,[[-4940.951,-1446.236],[-4927.582,-1440.82]],0,1],
  ["Barracks walk to Montgomery 3",1.0,[[-5004.451,-1341.736],[-4992.536,-1333.226]],0,1],
  ["Barracks walk to Montgomery 5",1.0,[[-5067.451,-1237.836],[-5056.575,-1227.15]],0,1]
];

// Five Montgomery Street barracks: centre x, z and ridge (NAVD88 m).
export const barracks = [
  [-4962.5,-1459.3,27.3],[-4990.8,-1405,29.3],[-5026,-1354.8,32.2],
  [-5057.5,-1302.6,34.5],[-5089,-1250.9,36.9]
];
export const BARRACKS_YAW = -.545, PORCH_FRONT = 19, WALK_U = 25.2, STAIR_V = [-11.5, 11.5];
