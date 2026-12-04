// MIT © 2026 VibezZzCoder. See provenance/landmarks/ocean.md.
// The Dutch Windmill's garden (photo 133): an asphalt path from the north (the map
// arrival) to a paved half-ring at the mill's foot, tulip beds in the lawn around it,
// and trees behind it to the south (planted by the park woodland kit, js/main.js).
// The ground under the path and the plaza is fitted by tools/ocean_fit.py, so the
// paving is clipped into it. Beds are drawn only (soft planting).
import * as THREE from 'three/webgpu';
import { buildPaving } from './sf-hills-paving.js';
import { mergeDrawn } from './sf-ocean-merge.js';
import { MILL, MILL_PLAZA, MILL_PATH, MILL_BEDS, MILL_RING_SECTORS, millRingPoint } from './sf-ocean-plan.js';

function hash(n) { const x = Math.sin(n*61.3+9.1)*43758.5453; return x-Math.floor(x); }
function noise(t) { const i = Math.floor(t), f = t-i, u = f*f*(3-2*f); return hash(i)*(1-u)+hash(i+1)*u; }

export function buildMillGarden(scene, city, ground, light, grid) {
  const group = new THREE.Group(); group.name = 'Dutch Windmill garden';
  const parts = [];
  const [mx, mz] = MILL, [r0, r1] = MILL_PLAZA;
  // The plaza: a half ring on the north side, in convex sectors, with an edge band.
  const sectors = MILL_RING_SECTORS;
  for (let i = 0; i < sectors; i++) {
    const a = Math.PI*i/sectors, b = Math.PI*(i+1)/sectors, p = millRingPoint;
    for (const [ra, rb, name] of [[r0, r1-.3, 'concrete'], [r1-.3, r1, 'concreteEdge']])
      parts.push({ name, site: 'mill', ring: [...p(ra, a), ...p(rb, a), ...p(rb, b), ...p(ra, b)] });
  }
  const [[ax, az], [bx, bz], half] = MILL_PATH, L = Math.hypot(bx-ax, bz-az), nx = -(bz-az)/L, nz = (bx-ax)/L;
  const strip = (o0, o1, name) => parts.push({ name, site: 'mill',
    ring: [ax+nx*o0, az+nz*o0, ax+nx*o1, az+nz*o1, bx+nx*o1, bz+nz*o1, bx+nx*o0, bz+nz*o0] });
  strip(-half, -half+.25, 'concreteEdge'); strip(-half+.25, half-.25, 'asphalt'); strip(half-.25, half, 'concreteEdge');
  buildPaving(group, { parts }, 'mill', [{ grid, keep: [] }], 'Dutch Windmill · path and plaza');
  // Beds (photo 133): a low carpet of one colour (orange calendula, a purple mound, a
  // white and yellow bed), a dark foliage rim, and on Full red and yellow tulips standing
  // above it (two crossed quads each). Colours are linear.
  const KINDS = [{ carpet: [.2, .02, .3], high: .75, tulips: 0 }, { carpet: [.72, .11, .005], high: .22, tulips: 3 },
    { carpet: [.7, .1, .004], high: .22, tulips: 3 }, { carpet: [.62, .55, .3], high: .2, tulips: 2 },
    { carpet: [.75, .13, .006], high: .22, tulips: 3 }, { carpet: [.66, .09, .004], high: .22, tulips: 2.5 }];
  const TULIPS = [[.6, .015, .02], [.75, .02, .03], [.95, .7, .05], [.5, .01, .05]];
  const pos = [], col = [], rings = light ? 3 : 6, segs = light ? 14 : 30;
  const push = (p, c) => { pos.push(...p); col.push(...c); };
  MILL_BEDS.forEach(([x, z, rx, rz, seed], b) => {
    const kind = KINDS[b % KINDS.length];
    const wob = j => .9+.2*noise(j*.6+seed*5);
    const pt = (i, j) => {
      const t = j/segs*Math.PI*2, f = i/rings, px = x+Math.cos(t)*rx*f*wob(j), pz = z+Math.sin(t)*rz*f*wob(j);
      const dome = kind.high*(1-f*f)**.5;
      const h = i === rings ? -.03 : .05+dome+.05*noise(px*1.3+pz*.9+seed);
      return [px, ground(px, pz)+h, pz, i === rings];
    };
    for (let i = 0; i < rings; i++) for (let j = 0; j < segs; j++) {
      const q = [pt(i, j), pt(i+1, j), pt(i+1, j+1), pt(i, j+1)];
      for (const k of [0, 2, 1, 0, 3, 2]) {
        const [px, py, pz, rim] = q[k], v = .85+.3*hash(px*13.1+pz*7.7);
        push([px, py, pz], rim ? [.03, .06, .02] : kind.carpet.map(c => c*v));
      }
    }
    if (light || !kind.tulips) return;
    const n = Math.round(kind.tulips*Math.PI*rx*rz*.8);
    for (let k = 0; k < n; k++) {
      const r = Math.sqrt(hash(seed*977+k*3.1))*.85, t = hash(seed*331+k*7.7)*Math.PI*2;
      const px = x+Math.cos(t)*rx*r, pz = z+Math.sin(t)*rz*r, f = r, base = ground(px, pz)+.05+kind.high*(1-f*f)**.5;
      const c = TULIPS[Math.floor(hash(k*1.7+seed)*TULIPS.length)], top = base+.22+.12*hash(k*5.3+seed), w = .055;
      const yaw = hash(k*9.1+seed)*Math.PI;
      for (const a of [yaw, yaw+Math.PI/2]) {
        const dx = Math.cos(a)*w, dz = Math.sin(a)*w;
        // stem (green, thin) and head (colour)
        push([px-dx*.2, base, pz-dz*.2], [.04, .12, .03]); push([px+dx*.2, base, pz+dz*.2], [.04, .12, .03]); push([px, top-.12, pz], [.04, .12, .03]);
        push([px-dx, top-.12, pz-dz], c); push([px+dx, top-.12, pz+dz], c); push([px+dx, top, pz+dz], c);
        push([px-dx, top-.12, pz-dz], c); push([px+dx, top, pz+dz], c); push([px-dx, top, pz-dz], c);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals(); g.computeBoundingSphere();
  pos.length = col.length = 0;   // phone memory: the closures here share the scope that holds them
  const material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .85, side: THREE.DoubleSide });
  const beds = new THREE.Mesh(g, material); beds.name = 'Dutch Windmill · tulip beds'; beds.receiveShadow = true;
  group.add(beds);
  const merged = [];
  mergeDrawn(group, () => false, merged, true, 'Dutch Windmill garden');   // path, ring and beds: one draw
  scene.add(group);
  return { group, dispose() { material.dispose(); for (const m of merged) m.dispose(); } };
}
