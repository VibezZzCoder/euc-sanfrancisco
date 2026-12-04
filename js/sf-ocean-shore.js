// MIT © 2026 VibezZzCoder. See provenance/landmarks/ocean.md.
// The waterline of Ocean Beach (photos 121, 135): a ribbon of surf wash that runs up
// and back over the wet sand, and dune grass beside the highway south of the seawall.
// Drawing only (the rider rides the ground; water recovery is unchanged).
// Sections of 96 rows (about 380 m), drawn only near the camera.
import * as THREE from 'three/webgpu';
import { uv, positionWorld, sin, smoothstep, float, time, cameraPosition } from 'three/tsl';
import { ESPLANADE } from './sf-ocean-plan.js';

const SECTION = 96, ACROSS = [-28, -18, -10, -5, -2.5, 0, 1.5, 3];   // metres from the waterline (sea negative)

function hash(n) { const x = Math.sin(n*91.7+17.3)*43758.5453; return x-Math.floor(x); }

function surfMaterial(light) {
  const m = new THREE.MeshStandardNodeMaterial({ color: 0xf4f6f2, roughness: .45, transparent: true, depthWrite: false });
  const t = (window.NYC?.cityUniforms?.uTime) ?? time, z = positionWorld.z, u = uv().x;
  // The wash front runs up the sand and back; a bright lace at its edge, broken
  // whitewater behind it, and nothing on the dry side of the front.
  // u runs 0 (28 m out) to 1 (3 m up the sand); the waterline is at u ≈ .9.
  const front = sin(t.mul(.45).add(z.mul(.021))).mul(.035).add(sin(t.mul(1.1).add(z.mul(.083))).mul(.012)).add(.915);
  const lace = smoothstep(front.sub(.035), front, u).mul(float(1).sub(smoothstep(front, front.add(.012), u)));
  // Broken whitewater behind it: irregular bands rolling in, thinning out to sea.
  // Bands parallel to the shore rolling in (u rises with time), wiggling slowly along it,
  // and broken along the beach by a slow gate.
  const wiggle = sin(z.mul(.05)).mul(1.5).add(sin(z.mul(.13)).mul(.6));
  const bands = sin(u.mul(22).sub(t.mul(1.2)).add(wiggle)).mul(.5).add(.5);
  const gate = smoothstep(-.4, .7, sin(z.mul(.047).add(t.mul(.15))).add(sin(z.mul(.11).sub(.7)).mul(.5)));
  const foam = smoothstep(.55, .95, bands).mul(gate).mul(smoothstep(.15, .8, u));
  const white = foam.mul(float(1).sub(smoothstep(front.sub(.02), front, u))).mul(.42);
  // A broken band of whitewater just behind the lace, wider than the rolling bands.
  const near = smoothstep(.62, .86, u).mul(float(1).sub(smoothstep(front.sub(.012), front, u)))
    .mul(smoothstep(.35, .8, sin(z.mul(.19).add(u.mul(6)).sub(t.mul(.7))).mul(.5).add(.5).add(gate.mul(.3))));
  // Fade with distance (sections are hidden only once every fragment has faded).
  const [f0, f1] = light ? [150, 200] : [300, 360];
  const fade = float(1).sub(smoothstep(f0, f1, positionWorld.sub(cameraPosition).length()));
  m.opacityNode = lace.mul(.7).add(white).add(near.mul(.38)).mul(smoothstep(0, .2, u)).mul(fade).clamp(0, .82);
  return m;
}

export function buildShore(scene, city, plan, ground, water, light) {
  const rows = plan.rows, sections = [];
  const surf = surfMaterial(light);
  const grass = light ? null : new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .9, side: THREE.DoubleSide });
  const blades = [[.78, .82, .5], [.62, .68, .38], [.7, .66, .42], [.52, .6, .33]];
  for (let first = 0; first < rows.length-1; first += SECTION) {
    const span = rows.slice(first, first+SECTION+1);
    const pos = [], tex = [], idx = [], n = ACROSS.length;
    for (const r of span) for (let k = 0; k < n; k++) {
      const x = r.shore+ACROSS[k], y = Math.max(ground(x, r.z), water)+.05;
      pos.push(x, y, r.z); tex.push(k/(n-1), 0);
    }
    for (let i = 0; i < span.length-1; i++) for (let k = 0; k < n-1; k++) {
      const a = i*n+k, b = a+n;
      idx.push(a, b, a+1, a+1, b, b+1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(tex, 2));
    g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere();
    const ribbon = new THREE.Mesh(g, surf);
    // ?surf=0 leaves the surf out (comparisons).
    if (new URLSearchParams(globalThis.location?.search ?? '').get('surf') === '0') ribbon.visible = false;
    ribbon.name = 'Ocean Beach · surf wash'; ribbon.renderOrder = 2; ribbon.castShadow = false; ribbon.receiveShadow = true;
    const group = new THREE.Group(); group.name = 'Ocean Beach · shore'; group.add(ribbon);
    // Dune grass (Full): clumps of six leaning blades in the vegetated band beside the highway.
    if (grass) {
      const gp = [], gc = [];
      let seed = first*13+1;
      for (const r of span) {
        if (r.z < ESPLANADE[1]) continue;
        for (let c = 0; c < 6; c++, seed++) {
          const edge = r.x-r.half-2, d = 1+30*Math.pow(hash(seed), 1.6), x = edge-d, z = r.z+(hash(seed*1.7)-.5)*4;
          if (hash(seed*2.9) < .25) continue;
          const y = ground(x, z)-.03, h = .45+.5*hash(seed*3.3), col = blades[Math.floor(hash(seed*5.1)*4)];
          for (let b = 0; b < 6; b++) {
            const a = (b+hash(seed*7+b))*Math.PI/3, lean = .18+.25*hash(seed+b*11), w = .05;
            const tx = x+Math.sin(a)*lean*h, tz = z+Math.cos(a)*lean*h;
            gp.push(x-Math.cos(a)*w, y, z+Math.sin(a)*w, x+Math.cos(a)*w, y, z-Math.sin(a)*w, tx, y+h, tz);
            for (let v = 0; v < 3; v++) gc.push(...(v === 2 ? col.map(q => Math.min(1, q*1.25)) : col.map(q => q*.7)));
          }
        }
      }
      if (gp.length) {
        const gg = new THREE.BufferGeometry();
        gg.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3));
        gg.setAttribute('color', new THREE.Float32BufferAttribute(gc, 3));
        gg.computeVertexNormals(); gg.computeBoundingSphere();
        const m = new THREE.Mesh(gg, grass); m.name = 'Ocean Beach · dune grass'; m.castShadow = false; m.receiveShadow = true;
        group.add(m);
      }
    }
    scene.add(group);
    const mid = span[Math.floor(span.length/2)];
    sections.push({ group, x: mid.shore, z: mid.z, reach: (span.at(-1).z-span[0].z)/2+(light ? 220 : 380) });
  }
  // Far shoreline: from a distance the regional terrain draws a coarse level whose
  // waterline steps in 20 m stairs. One strip along the smoothed shore, 22 m out to 25 m
  // in, 0.45 m over the water, wet to dry sand, fading in beyond about 300 m from the
  // camera (near, the fitted 8 m ground draws its own shore): 286 triangles, one draw.
  const fp = [], fc = [], wetC = new THREE.Color('#8e877a'), dryC = new THREE.Color('#b3a07d');
  let last = -Infinity;
  for (const r of rows) {
    if (r.z-last < 32 && r !== rows.at(-1)) continue;
    last = r.z;
    fp.push(r.shore-22, water+.45, r.z, r.shore+25, water+.45, r.z);
    fc.push(wetC.r*.85, wetC.g*.85, wetC.b*.85, dryC.r, dryC.g, dryC.b);
  }
  const fi = [];
  for (let i = 0; i < fp.length/6-1; i++) { const a = i*2; fi.push(a, a+2, a+1, a+1, a+2, a+3); }
  const fg = new THREE.BufferGeometry();
  fg.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3)); fg.setAttribute('color', new THREE.Float32BufferAttribute(fc, 3));
  fg.setIndex(fi); fg.computeVertexNormals(); fg.computeBoundingSphere();
  const farMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .95, transparent: true, depthWrite: false });
  farMat.opacityNode = smoothstep(280, 420, positionWorld.sub(cameraPosition).length());
  const farShore = new THREE.Mesh(fg, farMat);
  farShore.name = 'Ocean Beach · far shoreline'; farShore.renderOrder = 1; farShore.castShadow = false;
  // ?surf=0 leaves it out too (comparisons).
  if (new URLSearchParams(globalThis.location?.search ?? '').get('surf') === '0') farShore.visible = false;
  scene.add(farShore);
  return {
    update(camera) { for (const s of sections) s.group.visible = Math.hypot(camera.position.x-s.x, camera.position.z-s.z) < s.reach; },
    dispose() { surf.dispose(); grass?.dispose(); farMat.dispose(); fg.dispose(); scene.remove(farShore); }
  };
}
