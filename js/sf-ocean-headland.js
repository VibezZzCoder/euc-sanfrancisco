// MIT © 2026 VibezZzCoder. See provenance/landmarks/ocean.md.
// Point Lobos headland: the Cliff House lookout, the Cliff House, Seal Rocks and the
// Sutro Baths ruins (references: cliff.jpg, 135, 136).
//  * Lookout: three level terraces (raised decks, two low steps between each) beside the
//    Cliff House, a 2 m lane on the fitted ground on their east side (the wheel's way
//    through), rails on the north and west edges over the bluff.
//  * Cliff House: the neoclassical block long to the south, three storeys over its base
//    floor with real window reveals, a colonnaded top floor, cornice and parapet; lower
//    storeys down the slope; the tall glass wing to the west; a railed terrace on a
//    retaining wall. Windows glow at night. Solid as drawn (createLandmarkParts boxes).
//  * The bluff: bare tawny rock over the steep ground, boulders at the water.
//  * Seal Rocks: rough rocks offshore (drawn only; the sea is not ridden).
//  * Sutro Baths: basins at different levels inside broken ruin walls (closed off).
import * as THREE from 'three/webgpu';
import { buildPaving } from './sf-hills-paving.js';
import { mergeDrawn } from './sf-ocean-merge.js';
import { color, float, floor as tslFloor, fract, positionWorld, sin, smoothstep, step } from 'three/tsl';
import { LOOKOUT, LOOKOUT_LANE, CLIFF_HOUSE } from './sf-ocean-plan.js';

function noise(t) { const i = Math.floor(t), f = t-i, u = f*f*(3-2*f); return hash(i)*(1-u)+hash(i+1)*u; }
function hash(n) { const x = Math.sin(n*43.17+3.7)*43758.5453; return x-Math.floor(x); }

export function buildHeadland(scene, city, ground, light, far, grid, RIM_ROAD) {
  const group = new THREE.Group(); group.name = 'Point Lobos headland';
  const disposables = [];
  const mat = (c, r = .9) => { const m = new THREE.MeshStandardNodeMaterial({ color: c, roughness: r }); disposables.push(m); return m; };
  const cream = mat(0xe4d8bb), trim = mat(0xf0ebdf), glass = mat(0x34434a, .35), stone = mat(0xa39581), iron = mat(0x3f4446, .7);
  const ruin = mat(0x9f978a);
  const kit = city.createLandmarkParts();
  // ---- Lookout: three level terraces stepping down north along the avenue's fall, each
  // dropping to the next by two low steps; a 2 m lane on the east side stays on the fitted
  // ground (its gentle fall is the wheel's way through and the map arrival's run-out).
  const deck = mat(0xa49d90), coping = mat(0x857f74);
  const [x0, x1, z0, z1] = LOOKOUT, xd = x1-LOOKOUT_LANE;
  const zb = [z0, z0+8, z0+16, z1], tops = [];
  for (let i = 0; i < 3; i++) {
    let m = -Infinity;
    for (let x = x0; x <= xd+1e-6; x += .5) for (let z = zb[i]; z <= zb[i+1]+1e-6; z += .5) m = Math.max(m, ground(x, z));
    tops.push(m+.04);
  }
  const lowAt = (xa, xb, za, zc) => { let m = Infinity;
    for (let x = xa; x <= xb+1e-6; x += 1) for (let z = za; z <= zc+1e-6; z += 1) m = Math.min(m, ground(Math.min(x, xb), Math.min(z, zc))); return m-.3; };
  const slabBox = (m, xa, xb, za, zc, yTop) => { const lo = lowAt(xa, xb, za, zc); kit.box(m, (xa+xb)/2, lo, (za+zc)/2, xb-xa, yTop-lo, zc-za); };
  const cut = [[z0, z0+8], [z0+8, z0+16], [z0+16, z1]];
  for (let i = 0; i < 2; i++) {           // a mid tread on the lower side of each boundary
    const b = zb[i+1], hi = Math.max(tops[i], tops[i+1]), lo = Math.min(tops[i], tops[i+1]);
    if (hi-lo < .03) { tops[i] = tops[i+1] = hi; continue; }
    const lower = tops[i] < tops[i+1] ? i : i+1, t = lower === i+1 ? [b, b+.45] : [b-.45, b];
    if (lower === i+1) cut[i+1][0] = b+.45; else cut[i][1] = b-.45;
    slabBox(deck, x0, xd, t[0], t[1], (hi+lo)/2);
  }
  for (let i = 0; i < 3; i++) {
    slabBox(deck, x0, xd, cut[i][0], cut[i][1], tops[i]);
    kit.box(coping, x0+.15, tops[i]-.02, (cut[i][0]+cut[i][1])/2, .3, .021, cut[i][1]-cut[i][0]);   // edge band
    for (let x = x0+2; x < xd-.5; x += 2) kit.box(coping, x, tops[i]-.02, (cut[i][0]+cut[i][1])/2, .06, .021, cut[i][1]-cut[i][0]-.1);   // joints, 1 mm proud
  }
  const lane = [{ name: 'concrete', site: 'lookout', ring: [xd, z0, x1, z0, x1, z1-.3, xd, z1-.3] }];
  buildPaving(group, { parts: lane }, 'lookout', [{ grid, keep: [] }], 'Cliff House lookout · lane paving');
  const level = tops[2];
  // Rails: the north edge (over the bluff) and the west edge north of the Cliff House.
  const rail = (pts, yAt) => {
    for (let k = 0; k < pts.length-1; k++) {
      const [ax, az] = pts[k], [bx, bz] = pts[k+1], L = Math.hypot(bx-ax, bz-az), n = Math.max(1, Math.round(L/2.4));
      for (let j = 0; j <= n; j++) { const x = ax+(bx-ax)*j/n, z = az+(bz-az)*j/n; kit.box(iron, x, yAt(x, z)-.05, z, .09, 1.15, .09); }
      // Bars as exact boxes post to post (a beam's contact slices are 0.5 m tall: the
      // solid then reached above and below the drawn bars).
      for (let j = 0; j < n; j++) {
        const xa = ax+(bx-ax)*j/n, za = az+(bz-az)*j/n, xb = ax+(bx-ax)*(j+1)/n, zb2 = az+(bz-az)*(j+1)/n, y = (yAt(xa, za)+yAt(xb, zb2))/2;
        for (const h of [.55, 1.05]) kit.box(iron, (xa+xb)/2, y+h-.03, (za+zb2)/2, .06, .06, Math.hypot(xb-xa, zb2-za)+.09, Math.atan2(xb-xa, zb2-za));
      }
    }
  };
  rail([[x0+.15, CLIFF_HOUSE.z1+.5], [x0+.15, z1-.15], [xd, z1-.15]], () => tops[2]);
  rail([[xd+.05, z1-.15], [x1-.2, z1-.15]], (x, z) => ground(x, z));
  // ---- Cliff House (cliff.jpg): the neoclassical block long to the south, three storeys
  // over the terrace level (small windows, a row of windows, a colonnaded top floor), a
  // deep cornice and parapet; lower storeys down the slope to the west; the tall glass
  // wing at its west end; a terrace on a retaining wall over the rock with its own rail.
  // Windows are real reveals: cream frames 0.45 m proud of a dark core that glows at night.
  const ch = CLIFF_HOUSE, E = ch.east, W = ch.west, S = ch.z0, N = ch.z1, zc = (S+N)/2;
  const floor = ground(E+.6, zc), top = floor+11.4;
  let lowest = Infinity;
  for (let x = W-9; x <= E; x += 2) for (let z = S; z <= N+7; z += 2) lowest = Math.min(lowest, ground(x, z));
  const box = (m, xa, xb, ya, yb, za, zb2) => kit.box(m, (xa+xb)/2, ya, (za+zb2)/2, Math.abs(xb-xa), yb-ya, Math.abs(zb2-za));
  const litKit = city.createLandmarkParts();
  const night = city.cityUniforms?.uInteriorGlow ? smoothstep(.48, 1.15, city.cityUniforms.uInteriorGlow) : float(0);
  const cellId = tslFloor(positionWorld.x.div(2.2)).mul(12.9898).add(tslFloor(positionWorld.y.div(3.6)).mul(78.233)).add(tslFloor(positionWorld.z.div(2.2)).mul(37.719));
  const lit = new THREE.MeshStandardNodeMaterial({ color: 0x56666b, roughness: .16 }); disposables.push(lit);
  lit.emissiveNode = color(0xffc78a).mul(night).mul(step(.38, fract(sin(cellId).mul(43758.5453)))).mul(.95);
  litKit.box(lit, (W+E)/2, lowest-.5, zc, E-W, top-lowest+.5, N-S);                     // the core
  // One face: frames between its inner line (the core's face) and 0.45 m out.
  function face(axis, c, out, a, b, y0, y1, sill, win, bay, columns = false, door = false) {
    const L = b-a, n = Math.max(1, Math.round(L/bay)), pw = columns ? .7 : .7, d = .45;
    const put = (u0, u1, ya, yb) => axis === 'x'
      ? box(cream, a+u0, a+u1, ya, yb, c, c+out*d) : box(cream, c, c+out*d, ya, yb, a+u0, a+u1);
    put(0, L, y0, y0+sill); put(0, L, y0+sill+win, y1);
    for (let k = 0; k <= n; k++) {
      const u = k*L/n;
      if (columns && k > 0 && k < n) {
        const [px, pz] = axis === 'x' ? [a+u, c+out*.3] : [c+out*.3, a+u];
        kit.cyl(trim, px, y0+sill, pz, .32, .28, win, light ? 6 : 10);
      } else put(Math.max(0, u-pw/2), Math.min(L, u+pw/2), y0+sill, y0+sill+win);
    }
    if (door) { const u = L/2; put(u-1.9, u-1.5, y0, y0+sill); put(u+1.5, u+1.9, y0, y0+sill); }
  }
  const bayW = light ? 3.3 : 2.2;   // Light: wider bays (fewer frames)
  const storeys = [[0, 3.6, 1.1, 1.6, bayW, false], [3.6, 7, .9, 1.9, bayW, false], [7, 11.4, .6, 3.2, 4.3, true]];
  for (let k = 1; floor-3.6*k > lowest-3.6; k++) storeys.unshift([-3.6*k, -3.6*(k-1), 1.1, 1.6, bayW, false]);
  for (const [ya, yb, sill, win, bay, columns] of storeys) {
    const y0 = floor+ya, y1 = floor+yb;
    if (light && ya < 0) { box(cream, W-.45, E+.45, y0, y1, S-.45, N+.45); continue; }   // Light: plain lower storeys
    face('x', S, -1, W, E, y0, y1, sill, win, bay, columns);
    face('x', N, 1, W, E, y0, y1, sill, win, bay, columns);
    face('z', E, 1, S, N, y0, y1, ya === 0 ? 0 : sill, ya === 0 ? 2.8 : win, bay, columns);
    face('z', W, -1, S, N, y0, y1, sill, win, bay, columns);
    box(trim, W-.6, E+.6, y1-.25, y1, S-.6, S-.45); box(trim, W-.6, E+.6, y1-.25, y1, N+.45, N+.6);   // floor bands
  }
  // The entrance on the lookout (arrival) side: a canopy on two columns over the terrace,
  // a lit sign band on its fascia.
  const deckTop = z => tops[z < zb[1] ? 0 : z < zb[2] ? 1 : 2];
  box(trim, E+.45, E+2.6, floor+3.25, floor+3.6, zc-3.4, zc+3.4);
  litKit.box(lit, E+2.6, floor+3.3, zc, .06, .26, 5.2);
  for (const dz of [-3, 3]) kit.cyl(trim, E+2.25, deckTop(zc+dz)-.02, zc+dz, .2, .18, floor+3.27-deckTop(zc+dz), 10);
  box(trim, W-1.1, E+1.1, top, top+.75, S-1.1, N+1.1);                       // cornice
  box(cream, W-.45, E+.45, top+.75, top+1.5, S-.45, N+.45);                   // parapet
  // The tall glass wing at the west end (white mullions over dark glass).
  const wx0 = W-9, wTop = top+1.2;
  litKit.box(lit, wx0+4.5, lowest-.5, zc, 9, wTop-lowest+.5, N-S-4);
  for (let x = wx0; x <= W+1e-6; x += 1.5) for (const z of [S+2, N-2]) box(trim, x-.08, x+.08, lowest, wTop, z-.1, z+.1);
  for (let z = S+2; z <= N-2+1e-6; z += 1.5) box(trim, wx0-.1, wx0+.1, lowest, wTop, z-.08, z+.08);
  for (let y = floor-3.6*4; y <= wTop; y += 3.6) if (y > lowest) {
    box(trim, wx0-.12, W, y-.1, y+.1, S+1.9, S+2.1); box(trim, wx0-.12, W, y-.1, y+.1, N-2.1, N-1.9);
    box(trim, wx0-.15, wx0+.05, y-.1, y+.1, S+2, N-2);
  }
  box(trim, wx0-.3, W, wTop, wTop+.4, S+1.7, N-1.7);
  // The terrace on its retaining wall over the rock, at the block's base floor, with a rail.
  // (on the beach side: z grows to the south here)
  const tx0 = W-1, tx1 = E-1, tz1 = N+7;
  box(stone, tx0, tx1, lowest-1, floor-.05, N+.45, tz1);
  box(trim, tx0-.2, tx1, floor-.05, floor+.05, N+.45, tz1+.2);
  rail([[tx0, tz1-.1], [tx1, tz1-.1]], () => floor+.05);
  rail([[tx0+.1, N+.5], [tx0+.1, tz1]], () => floor+.05);
  litKit.build(group, 'Cliff House · lit windows', { shadow: false });
  kit.build(group, 'Cliff House · above the Pacific', { shadow: false });
  far.add(new THREE.BoxGeometry(E-W, top+1.5-lowest, N-S), cream.color, new THREE.Vector3((W+E)/2, (top+1.5+lowest)/2, zc));
  far.add(new THREE.BoxGeometry(9, wTop-lowest, N-S-4), glass.color, new THREE.Vector3(wx0+4.5, (wTop+lowest)/2, zc));
  // ---- The bluff as bare tawny rock (cliff.jpg): a skin 8 cm over the ground wherever it is
  // steep or near the water, under and north of the Cliff House (both tiers), banded by
  // strata, darker where wet; boulders at its foot. Flat tops keep the regional ground.
  {
    const step2 = light ? 6 : 2, pos = [], col = [], cc = new THREE.Color();
    const cover = (x, z) => (x > W-9 && x < E && z > S && z < N) || (x > W-1 && x < E-1 && z > N && z < N+7);
    const steep = (x, z) => Math.hypot(ground(x+.7, z)-ground(x-.7, z), ground(x, z+.7)-ground(x, z-.7))/1.4;
    // The rim road (Point Lobos Avenue round the headland): rock keeps 12 m from it and,
    // south of the lookout, stays on its seaward side.
    const road = RIM_ROAD;
    const roadDist = (x, z) => { let d = Infinity;
      for (let k = 0; k < road.length-1; k++) { const [ax, az] = road[k], [bx, bz] = road[k+1], dx = bx-ax, dz = bz-az;
        const t = Math.max(0, Math.min(1, ((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz))); d = Math.min(d, Math.hypot(x-ax-t*dx, z-az-t*dz)); }
      return d; };
    const roadX = z => { for (let k = 16; k < road.length-1; k++) { const [ax, az] = road[k], [bx, bz] = road[k+1];
      if (z >= az && z <= bz) return ax+(bx-ax)*(z-az)/(bz-az); } return -Infinity; };
    const rockAt = (x, z) => {
      const y = ground(x, z);
      if (y < -.6 || roadDist(x, z) < 12) return false;
      if (x < E) return y < floor-3 || steep(x, z) > .15 || y < 4;          // the headland round the Cliff House
      return z > LOOKOUT[3]+1 && x < roadX(z) && (steep(x, z) > (light ? .35 : .25) || y < 5);   // the bluff under the rim road
    };
    const inLookout = (x, z) => x > LOOKOUT[0]-1 && x < LOOKOUT[1]+1 && z > LOOKOUT[2]-1 && z < LOOKOUT[3]+1;
    const colourAt = (x, y, z) => {
      const strata = noise(y*.8+noise((x+z)*.04)*3), v = .8+.4*hash(Math.floor(x*1.3)*7+Math.floor(z*1.3)*13+Math.floor(y*2));
      cc.setRGB(.42, .25, .12).lerp(new THREE.Color(.2, .12, .065), strata*.7).lerp(new THREE.Color(.55, .38, .2), (1-strata)*.35);
      if (y < 2.5) cc.multiplyScalar(.55+.18*Math.max(0, y));
      return [cc.r*v, cc.g*v, cc.b*v];
    };
    for (let x = -9916; x < -9690; x += step2) for (let z = 1040; z < 1330; z += step2) {
      const q = [[x, z], [x+step2, z], [x+step2, z+step2], [x, z+step2]];
      if (cover(x+step2/2, z+step2/2) || inLookout(x+step2/2, z+step2/2) || !q.some(([a, b]) => rockAt(a, b))) continue;
      if (!q.every(([a, b]) => roadDist(a, b) > 10)) continue;
      for (const k of [0, 2, 1, 0, 3, 2]) {
        const [a, b] = q[k], y = ground(a, b)+.08;
        pos.push(a, y, b); col.push(...colourAt(a, y, b));
      }
    }
    // Boulders where the rock meets the water.
    for (let k = 0; k < (light ? 6 : 14); k++) {
      const z = 1050+140*hash(k*3.7+1);
      let x = -9930; while (x < -9850 && ground(x, z) < .4) x += 1;
      if (x >= -9850) continue;
      const r = 1.6+3*hash(k*5.1), g = new THREE.IcosahedronGeometry(1, light ? 0 : 1), p = g.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        const j = .75+.45*hash(Math.round(p.getX(i)*91)+Math.round(p.getY(i)*83)*7+Math.round(p.getZ(i)*79)*13+k*31);
        p.setXYZ(i, x-r*.6+p.getX(i)*r*j, ground(x, z)-.6+(p.getY(i)+.3)*r*j*.8, z+p.getZ(i)*r*j);
        pos.push(p.getX(i), p.getY(i), p.getZ(i)); col.push(...colourAt(p.getX(i), p.getY(i)+3, p.getZ(i)));
      }
      g.dispose();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 1 }); disposables.push(m);
    const skin = new THREE.Mesh(g, m); skin.name = 'Point Lobos · rock'; group.add(skin);
  }
  // ---- Seal Rocks (drawn only), and the far silhouette.
  const rocks = [], rp = [], rc = [], dark = new THREE.Color(0x6b5a46), pale = new THREE.Color(0xe2dccd), c = new THREE.Color();
  for (const [x, z, r, h, seed] of [[-10050, 1160, 29, 24, 1], [-10088, 1184, 18, 15, 2], [-10068, 1206, 12, 9, 3], [-10030, 1194, 8, 6, 4], [-9990, 1150, 9, 6, 5]]) {
    const g = new THREE.IcosahedronGeometry(1, light ? 0 : 1), p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const k = Math.round(p.getX(i)*97)+Math.round(p.getY(i)*89)*7+Math.round(p.getZ(i)*83)*13;
      const j = .72+.5*hash(k+seed*101), y = p.getY(i);
      p.setXYZ(i, x+p.getX(i)*r*j, -4+(y+.35)*h*j*(y > 0 ? 1 : .4), z+p.getZ(i)*r*j*.8);
      c.copy(dark).lerp(pale, y > .55 ? .55*hash(k) : .08*hash(k)); rc.push(c.r, c.g, c.b);
    }
    rp.push(...p.array); g.dispose(); rocks.push([x, z]);
  }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); rg.setAttribute('color', new THREE.Float32BufferAttribute(rc, 3));
  rg.computeVertexNormals();
  const rockMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 1 }); disposables.push(rockMat);
  const seal = new THREE.Mesh(rg, rockMat); seal.name = 'Seal Rocks'; group.add(seal);
  far.add(rg, null);
  // ---- Sutro Baths ruins (photos 135, 136): four basins of different sizes at slightly
  // different levels inside the mapped pools, irregular outlines, low broken concrete walls
  // with stepped joins, still glossy water with algae; a sandy footpath down with timber
  // posts. Every basin wall is solid and stands at least 0.5 m over the ground beside it:
  // closed off. Water and algae are drawn only.
  const ruinKit = city.createLandmarkParts();
  const waterMat = mat(0x22332f, .05), algae = mat(0x6f8a2c, .85), sand = mat(0xa38d6a), post = mat(0x6b5843);
  const ruinDark = mat(0x7c756a), shallow = mat(0x4d5a48, .3);
  const rings = [];
  const centres = [];
  const ring = (x0, x1, z0, z1, seed) => {            // a jittered outline, 2–4 m segments
    const pts = [], corners = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
    for (let c = 0; c < 4; c++) {
      const [ax, az] = corners[c], [bx, bz] = corners[(c+1)%4], L = Math.hypot(bx-ax, bz-az), n = Math.max(2, Math.round(L/3));
      for (let k = 0; k < n; k++) {
        const t = k/n, j = (hash(seed*17+c*31+k*7.3)-.5)*(k ? 1.2 : 2.4);
        const nx = -(bz-az)/L, nz = (bx-ax)/L;
        pts.push([ax+(bx-ax)*t+nx*j, az+(bz-az)*t+nz*j]);
      }
    }
    return pts;
  };
  const BASINS = [[-9866, -9839, 930, 984, 0, .15], [-9838, -9816, 928, 955, .45, .05], [-9838, -9817, 957, 996, .22, .6],
    [-9870, -9845, 900, 922, .6, .25]];
  BASINS.forEach(([bx0, bx1, bz0, bz1, off, algaeShare], p) => {
    let top = -Infinity;
    for (let x = bx0+1; x <= bx1-1; x += 2) for (let z = bz0+1; z <= bz1-1; z += 2) top = Math.max(top, ground(x, z));
    const water = top-.1+off, pts = ring(bx0, bx1, bz0, bz1, p+1);
    rings.push(pts);
    centres.push(new THREE.Vector3((bx0+bx1)/2, water, (bz0+bz1)/2));
    const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
    const wg = new THREE.ShapeGeometry(shape).rotateX(-Math.PI/2); wg.translate(0, water, 0);
    const wm = new THREE.Mesh(wg, waterMat); wm.name = 'Sutro Baths · water'; group.add(wm);
    // Shallow margins: a lighter band 1–2 m wide just inside the walls.
    const cxm = (bx0+bx1)/2, czm = (bz0+bz1)/2;
    const inner = pts.map(([x, z], k) => { const f = 1-(1.2+.8*hash(p*5+k))/Math.min(bx1-bx0, bz1-bz0)*2; return [cxm+(x-cxm)*f, czm+(z-czm)*f]; });
    const ms = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
    ms.holes.push(new THREE.Path(inner.map(([x, z]) => new THREE.Vector2(x, -z))));
    const mg = new THREE.ShapeGeometry(ms).rotateX(-Math.PI/2); mg.translate(0, water+.015, 0);
    const mm = new THREE.Mesh(mg, shallow); mm.name = 'Sutro Baths · shallows'; group.add(mm);
    // Walls along the outline: broken tops, here and there stepped down toward the water.
    for (let k = 0; k < pts.length; k++) {
      const [ax, az] = pts[k], [cx, cz] = pts[(k+1)%pts.length], L = Math.hypot(cx-ax, cz-az);
      const outside = Math.max(ground(ax, az), ground(cx, cz), ground((ax+cx)/2, (az+cz)/2));
      const rise = .35+1.1*hash(p*57+k*3.9), topY = Math.max(water+rise, outside+.5), lo = Math.min(water-.6, outside-.4);
      const yaw = Math.atan2(cx-ax, cz-az), thick = .5+.25*hash(k+p*11);
      ruinKit.box(k % 3 ? ruin : ruinDark, (ax+cx)/2, lo, (az+cz)/2, thick, topY-lo, L+.3, yaw);
      if (!light && hash(p*91+k*5.3) < .3) {              // a broken step on the water side
        const nx = (cz-az)/L, nz = -(cx-ax)/L, d = .7;
        ruinKit.box(ruin, (ax+cx)/2+nx*d, lo, (az+cz)/2+nz*d, .6, water+.12-lo, L*.6, yaw);
      }
    }
    // Algae: irregular mats on the water, more in some basins.
    const n = Math.round(2+6*algaeShare);
    for (let k = 0; k < n; k++) {
      const cx = bx0+3+(bx1-bx0-6)*hash(p*13+k*2.7), cz = bz0+3+(bz1-bz0-6)*hash(p*19+k*4.1);
      const r = 2+(algaeShare > .4 ? 7 : 3.5)*hash(p*7+k), ap = [];
      for (let i = 0; i < 14; i++) { const a = i/14*Math.PI*2, rr = r*(.6+.5*noise(i*.9+k*3+p)); ap.push(new THREE.Vector2(cx+Math.cos(a)*rr, -(cz+Math.sin(a)*rr))); }
      const ag = new THREE.ShapeGeometry(new THREE.Shape(ap)).rotateX(-Math.PI/2); ag.translate(0, water+.02, 0);
      const am = new THREE.Mesh(ag, algae); am.name = 'Sutro Baths · algae'; group.add(am);
    }
  });
  // The footpath down from the Point Lobos side (sand, timber posts), drawn on the ground.
  {
    const path = [[-9772, 1046], [-9784, 1024], [-9796, 1010], [-9806, 1001], [-9812, 999]], half = .9;
    const pp = [];
    for (let k = 0; k < path.length-1; k++) {
      const [ax, az] = path[k], [bx, bz] = path[k+1], L = Math.hypot(bx-ax, bz-az), nx = -(bz-az)/L*half, nz = (bx-ax)/L*half;
      const n = Math.ceil(L/2);
      for (let i = 0; i < n; i++) {
        const p0 = [ax+(bx-ax)*i/n, az+(bz-az)*i/n], p1 = [ax+(bx-ax)*(i+1)/n, az+(bz-az)*(i+1)/n];
        const v = ([x, z], s) => [x+s*nx, ground(x+s*nx, z+s*nz)+.05, z+s*nz];
        pp.push(...v(p0, -1), ...v(p1, 1), ...v(p1, -1), ...v(p0, -1), ...v(p0, 1), ...v(p1, 1));
      }
      if (!light) for (let i = 0; i <= n; i += 2) for (const sgn of [-1.4, 1.4]) {
        const x = ax+(bx-ax)*i/n+nx/half*sgn, z = az+(bz-az)*i/n+nz/half*sgn;
        ruinKit.box(post, x, ground(x, z)-.2, z, .14, 1.1, .14);
      }
    }
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.Float32BufferAttribute(pp, 3)); pg.computeVertexNormals();
    const pm = new THREE.Mesh(pg, sand); pm.name = 'Sutro Baths · footpath'; group.add(pm);
  }
  // Rough ground framing the basins (sand, scree and scrub), 8 cm over the ground, and
  // ice-plant mounds along the outside of the walls.
  {
    const inside = (x, z) => rings.some(r => { let hit = false;
      for (let i = 0, j = r.length-1; i < r.length; j = i++) { const [a, b] = r[i], [c2, d] = r[j];
        if ((b > z) !== (d > z) && x < a+(c2-a)*(z-b)/(d-b)) hit = !hit; } return hit; });
    const st = light ? 6 : 2, pos = [], col = [], cc = new THREE.Color(), scrubC = new THREE.Color(.13, .17, .07), sandC = new THREE.Color(.36, .27, .15);
    for (let x = -9886; x < -9800; x += st) for (let z = 888; z < 1014; z += st) {
      const q = [[x, z], [x+st, z], [x+st, z+st], [x, z+st]];
      if (q.some(([a, b]) => inside(a, b))) continue;
      for (const k of [0, 2, 1, 0, 3, 2]) {
        const [a, b] = q[k], n = noise(a*.11+noise(b*.07)*4), v = .8+.4*hash(Math.floor(a*3)*7+Math.floor(b*3)*13);
        cc.copy(sandC).lerp(scrubC, Math.max(0, Math.min(1, (n-.35)*2.2)));
        pos.push(a, ground(a, b)+.08, b); col.push(cc.r*v, cc.g*v, cc.b*v);
      }
    }
    for (let k = 0; k < (light ? 10 : 26); k++) {
      const r = rings[k % rings.length], v = r[Math.floor(hash(k*3.3)*r.length)], cxm = r.reduce((s2, q) => s2+q[0], 0)/r.length, czm = r.reduce((s2, q) => s2+q[1], 0)/r.length;
      const dx = v[0]-cxm, dz = v[1]-czm, L = Math.hypot(dx, dz), x = v[0]+dx/L*2.2, z = v[1]+dz/L*2.2, rr = 1+1.4*hash(k*7.1);
      const g = new THREE.IcosahedronGeometry(1, light ? 0 : 1), pp = g.getAttribute('position'), mag = hash(k*2.9) < .35;
      for (let i = 0; i < pp.count; i++) {
        const y = Math.max(-.1, pp.getY(i));
        pos.push(x+pp.getX(i)*rr, ground(x, z)+y*.45*rr, z+pp.getZ(i)*rr*1.3);
        const fleck = mag && hash(i*1.7+k) < .3;
        col.push(...(fleck ? [.45, .06, .25] : [.11+.05*hash(i+k), .19+.06*hash(i*3+k), .07]));
      }
      g.dispose();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 1 }); disposables.push(m);
    const mesh = new THREE.Mesh(g, m); mesh.name = 'Sutro Baths · rough ground'; group.add(mesh);
  }
  ruinKit.build(group, 'Sutro Baths · ruin walls', { shadow: false });
  // Light: one mesh for the whole headland (no window glow, matte water and paving).
  mergeDrawn(group, m => !light && /paving|lit windows/.test(m.name), disposables, light, 'Point Lobos headland');
  scene.add(group);
  return { anchors: [new THREE.Vector3(E, floor, zc), new THREE.Vector3(-10050, 0, 1160), ...centres],
    group, level, dispose() { for (const m of disposables) m.dispose(); } };
}
