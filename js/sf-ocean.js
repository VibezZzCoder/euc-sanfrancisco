// MIT © 2026 VibezZzCoder. See provenance/landmarks/ocean.md.
import * as THREE from 'three/webgpu';
import { mix, positionWorld, texture, vec2 } from 'three/tsl';
import { lightHeight } from './sf-light-terrain.js';
import { buildHighwayPaving } from './sf-ocean-paving.js';
import { installPacificShelf } from './sf-ocean-ground.js';
import { createPlan, siteRegistration, keepClear, KEEP_CLEAR_Y, ESPLANADE, STAIRS } from './sf-ocean-plan.js';
import { buildEsplanade } from './sf-ocean-esplanade.js';
import { buildShore } from './sf-ocean-shore.js';
import { mergeDrawn } from './sf-ocean-merge.js';
import { buildHeadland } from './sf-ocean-headland.js';
import { buildMillGarden } from './sf-ocean-mill.js';

// Beyond this distance from every part, one merged silhouette mesh replaces them all.
const FAR_ALL = 520;

// Deterministic noise for painting (no Math.random: the same coast every boot).
function hash(n) { const x = Math.sin(n*127.1+311.7)*43758.5453; return x-Math.floor(x); }
function noise1(t) { const i = Math.floor(t), f = t-i, u = f*f*(3-2*f); return hash(i)*(1-u)+hash(i+1)*u; }

// The waterline of every highway row: the first point seaward of the carriageway where
// the shared ground reaches the sea (sand at the water is drawn down to it).
export function shoreline(plan, ground, water) {
  for (const r of plan.rows) {
    let x = r.x-r.half;
    while (ground(x, r.z) > water+.05 && x > r.x-r.half-600) x -= 2;
    let a = x, b = x+2;
    for (let k = 0; k < 20; k++) { const m = (a+b)/2; if (ground(m, r.z) > water+.05) b = m; else a = m; }
    r.shoreRaw = (a+b)/2;
  }
  // The crossing of the native 8 m facets with the water level zigzags in 8 m teeth; the
  // bands and the surf follow its running mean over ±16 m (whole teeth cancel).
  const rows = plan.rows;
  for (let i = 0, lo = 0, hi = 0, sum = 0; i < rows.length; i++) {
    while (hi < rows.length && rows[hi].z <= rows[i].z+16) sum += rows[hi++].shoreRaw;
    while (rows[lo].z < rows[i].z-16) sum -= rows[lo++].shoreRaw;
    rows[i].shore = sum/(hi-lo);
  }
}

// Atlas: a sheared strip that follows the coast, 1.5 px per metre across and 0.5 along
// (half on Light). It carries the shore's bands (photos 121, 135): warm pale dry sand,
// dune vegetation beside the highway south of the seawall and ice plant along it, the
// darker cooler wet band and its glossy swash edge, a broken wrack line; the carriageways
// and crossings. Its transparent margin keeps edge texels from clamping elsewhere.
const ATLAS_W = 600, ATLAS_WEST = 60;
function coastGround(data, plan, light, ground) {
  const rows = plan.rows, north = rows[0].z, south = rows.at(-1).z;
  const canvas = document.createElement('canvas');
  const scale = light ? .5 : 1;
  canvas.width = ATLAS_W*scale; canvas.height = Math.ceil((south-north)*.5*scale)+4;
  const ctx = canvas.getContext('2d');
  const offset = z => -9630+.098*(z-north)-ATLAS_WEST;
  const pixel = (x, z) => [((x-offset(z))*1.5+ATLAS_W/2)*scale, (z-north)*.5*scale+2];
  const lobos = plan.arms[0];
  // Nothing of the highway north of the Point Lobos seam (the fixed street).
  const northOfLobos = ([x, z]) => (x-lobos.seam[0])*lobos.inward[0]+(z-lobos.seam[1])*lobos.inward[1] >= 0;
  function clipLobos(points) {
    const ring = [];
    let a = points.at(-1), ia = northOfLobos(a);
    for (const b of points) {
      const ib = northOfLobos(b);
      if (ia !== ib) {
        const da = (a[0]-lobos.seam[0])*lobos.inward[0]+(a[1]-lobos.seam[1])*lobos.inward[1];
        const db = (b[0]-lobos.seam[0])*lobos.inward[0]+(b[1]-lobos.seam[1])*lobos.inward[1];
        const k = da/(da-db); ring.push([a[0]+k*(b[0]-a[0]), a[1]+k*(b[1]-a[1])]);
      }
      if (ib) ring.push(b);
      a = b; ia = ib;
    }
    return ring;
  }
  function fill(ring, colour) {
    if (ring.length < 3) return;
    ctx.fillStyle = colour; ctx.beginPath();
    ring.map(([x, z]) => pixel(x, z)).forEach(([x, z], i) => i ? ctx.lineTo(x, z) : ctx.moveTo(x, z));
    ctx.closePath(); ctx.fill();
  }
  function stripe(span, left, right, colour) {
    const ring = span.map(r => [left(r), r.z]);
    for (let i = span.length-1; i >= 0; i--) ring.push([right(span[i]), span[i].z]);
    fill(clipLobos(ring), colour);
  }
  const left = r => r.x-r.half, right = r => r.x+r.half;
  const wall = r => left(r)-38;
  const median = r => Math.max(0, r.half-9);
  // Sand, from well out under the sea to the carriageway's verge.
  stripe(rows, r => r.shore-60, r => left(r)-2, '#b3a07d');
  // Beside the highway: dune vegetation south of the seawall (photo 121), a band of ice
  // plant along the seawall's landward strip and below the bluff (photo 135), mottled.
  const dune = r => r.z >= ESPLANADE[1] ? 18+22*noise1(r.z/57) : r.z > ESPLANADE[0] ? 4+5*noise1(r.z/23) : 10+8*noise1(r.z/31);
  stripe(rows, r => left(r)-2-dune(r), r => left(r)-2, '#8b8f5d');
  for (let i = 0; i < rows.length*(light ? 2 : 6); i++) {
    const r = rows[Math.floor(hash(i*3.1)*rows.length)], d = dune(r);
    const x = left(r)-2-d*Math.pow(hash(i*7.7), .7)-hash(i*1.9)*6, z = r.z+(hash(i*5.3)-.5)*8;
    const big = r.z >= ESPLANADE[1] ? 2.5+5*hash(i*2.3) : 1.5+3*hash(i*2.3);
    ctx.fillStyle = ['#6f7a49', '#7d8650', '#94915f', '#cdbd95', '#5f6c43'][Math.floor(hash(i*4.1)*5)];
    const [px, pz] = pixel(x, z);
    ctx.beginPath(); ctx.ellipse(px, pz, big*1.5*scale, Math.max(1, big*.5*scale), 0, 0, Math.PI*2); ctx.fill();
  }
  // The wet band (cooler, darker), its swash edge, and the wrack line above it.
  const wet = r => 9+7*noise1(r.z/41)+3*noise1(r.z/9);
  stripe(rows, r => r.shore-60, r => r.shore+wet(r), '#8e877a');
  stripe(rows, r => r.shore-60, r => r.shore+2.5+1.5*noise1(r.z/13), '#77756c');
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i-1], b = rows[i];
    if (hash(i*.37) < .35) continue;
    const xa = a.shore+wet(a)+1.2+.8*noise1(a.z/7), xb = b.shore+wet(b)+1.2+.8*noise1(b.z/7);
    fill([[xa, a.z], [xa+.7, a.z], [xb+.7, b.z], [xb, b.z]], '#675f4f');
  }
  stripe(rows, left, right, '#4f5050');
  stripe(rows, r => r.x-median(r), r => r.x+median(r), '#777c58');
  // Single crossings: the street's carriageway on site ground, and the highway
  // crossing band (over the median too).
  for (const a of plan.singles) {
    fill([plan.point(a, -.5, -a.curb[0]), plan.point(a, -.5, a.curb[1]), plan.point(a, a.length, a.curb[1]),
      plan.point(a, a.length, -a.curb[0])], '#4f5050');
  }
  for (const c of plan.crossings) fill(c.ring, '#4f5050');
  const atlas = new THREE.CanvasTexture(canvas); atlas.flipY = false; atlas.colorSpace = THREE.SRGBColorSpace;
  // Phone memory: once the GPU has the atlas (and its mips), drop the canvas's 2D backing
  // store. In a microtask after onUpdate: pinned Three reads the mip sizes for accounting
  // right after the callback. The texture is never updated again (no needsUpdate).
  atlas.onUpdate = () => { atlas.onUpdate = null; queueMicrotask(() => { canvas.width = canvas.height = 1; }); };
  atlas.anisotropy = 4;
  const z = positionWorld.z.sub(north);
  const atlasUV = vec2(positionWorld.x.add(9630+ATLAS_WEST).sub(z.mul(.098)).mul(1.5).add(ATLAS_W/2).mul(scale).div(canvas.width),
    z.mul(.5*scale).add(2).div(canvas.height));
  const layer = texture(atlas, atlasUV);
  return { ground: (base, grain) => mix(base, layer.rgb.mul(grain), layer.a), paintVisibility: layer.a.oneMinus(),
    wall, dispose: () => atlas.dispose() };
}

// The merged far silhouette: geometry pieces in world space with vertex colour.
function farCollector() {
  const parts = [];
  return {
    // geometry (any), colour (or null when it carries one), world offset
    add(geometry, colour, offset = null) {
      const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'color') g.deleteAttribute(k);
      if (offset) g.translate(offset.x, offset.y, offset.z);
      if (!g.attributes.color) {
        const c = new Float32Array(g.attributes.position.count*3);
        for (let i = 0; i < c.length; i += 3) { c[i] = colour.r; c[i+1] = colour.g; c[i+2] = colour.b; }
        g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
      }
      parts.push(g);
    },
    build(scene) {
      let count = 0;
      for (const g of parts) count += g.attributes.position.count;
      const pos = new Float32Array(count*3), col = new Float32Array(count*3);
      let at = 0;
      for (const g of parts) { pos.set(g.attributes.position.array, at*3); col.set(g.attributes.color.array, at*3); at += g.attributes.position.count; g.dispose(); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.computeVertexNormals(); g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 1 }));
      mesh.name = 'Pacific edge · far silhouettes'; mesh.visible = false; mesh.castShadow = false; mesh.receiveShadow = false;
      scene.add(mesh);
      return mesh;
    }
  };
}

// Near: the kit registers the real solid pieces. Far: one opaque coloured
// silhouette, no repeated contacts, no glazing bars or sail lattice.
function landmarkLOD(scene, city, kit, name, x, z, pieces, far) {
  const lod = new THREE.LOD(), near = new THREE.Group();
  lod.name = name; lod.autoUpdate = false; lod.position.set(x, 0, z); near.position.set(-x, 0, -z);
  kit.build(near, name, { shadow: false });
  mergeDrawn(near, () => false, [], true, name);      // one draw for the near model
  const positions = [], colors = [], shade = new THREE.Color();
  for (const [shape, mat, matrix] of pieces) {
    const g = shape.toNonIndexed(); g.applyMatrix4(matrix);
    const attr = g.getAttribute('position'); shade.copy(mat.color);
    for (let i = 0; i < attr.count; i++) {
      positions.push(attr.getX(i)-x, attr.getY(i), attr.getZ(i)-z); colors.push(shade.r, shade.g, shade.b);
    }
    g.dispose(); shape.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3)); g.computeVertexNormals();
  far.add(g, null, new THREE.Vector3(x, 0, z));
  const farMesh = new THREE.Mesh(g, new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 1 }));
  lod.addLevel(near, 0); lod.addLevel(farMesh, 240); scene.add(lod); return lod;
}

function dutchMill(scene, city, far) {
  // The mapped 25-vertex mill footprint is 32 m south of the garden's
  // commonly quoted map pin (DataSF building 15555, regional ordinal 138316).
  const x = -9456.1, z = 2028.3, y = city.sfDestinationFloorAt(x, z);
  const kit = city.createLandmarkParts();
  const material = colour => new THREE.MeshStandardNodeMaterial({ color: colour, roughness: .93 });
  // Photo 133: dark weathered shingles, a verdigris dome, pale timber sails, a railed
  // gallery on raking struts.
  const shingle = material(0x574c43), timber = material(0x3b342d), cap = material(0x6e7d72), sail = material(0xbdb6a2);
  kit.cyl(shingle, x, y-1.6, z, 6.25, 5.7, 8, 12);
  kit.cyl(timber, x, y+6.4, z, 8, 8, .48, 16);
  for (const h of [.55, 1.05]) for (let k = 0; k < 24; k++) {
    const a = k*Math.PI/12, b = (k+1)*Math.PI/12, r = 7.85;
    kit.beam(timber, [x+Math.cos(a)*r, y+6.88+h, z+Math.sin(a)*r], [x+Math.cos(b)*r, y+6.88+h, z+Math.sin(b)*r], .05, .05, false);
  }
  for (let k = 0; k < 12; k++) {
    const a = k*Math.PI/6, c = Math.cos(a), s = Math.sin(a);
    kit.beam(timber, [x+c*7.85, y+6.88, z+s*7.85], [x+c*7.85, y+7.95, z+s*7.85], .06, .06, false);
    kit.beam(timber, [x+c*7.6, y+6.4, z+s*7.6], [x+c*5.95, y+2.2, z+s*5.95], .14, .14, false);
  }
  kit.cyl(shingle, x, y+6.88, z, 5.5, 3.45, 11.4, 12);
  kit.lathe(cap, [[3.55, 0], [3.85, .38], [3.55, 1.6], [2.55, 2.85], [.8, 3.55], [.01, 3.6]], x, y+18.28, z, 16);
  // The sails face north, toward the garden path and the map arrival (photo 133).
  const hub = [x, y+18.65, z-4.65];
  kit.beam(timber, [x, y+18.65, z-2.8], hub, .72);
  const pieces = [[new THREE.CylinderGeometry(3.4, 6.25, 19.9, 8), shingle, kit.at(x, y+8.35, z)],
    [new THREE.ConeGeometry(3.85, 3.6, 8), cap, kit.at(x, y+20.08, z)]];
  for (let arm = 0; arm < 4; arm++) {
    const angle = .37+arm*Math.PI/2, c = Math.cos(angle), s = Math.sin(angle);
    const tip = (u, v) => [x+c*u-s*v, hub[1]+s*u+c*v, hub[2]];
    kit.beam(timber, tip(0, 0), tip(15.6, 0), .31, .27, false);
    kit.beam(sail, tip(4, 1.52), tip(15.6, 1.52), .12, .12, false);
    for (let u = 4; u <= 15.6; u += 1.05) kit.beam(sail, tip(u, 0), tip(u, 1.52), .13, .12, false);
    pieces.push([new THREE.BoxGeometry(15.6, .55, .18), timber, kit.at(...tip(7.8, .15), 0, 1, 1, 1, 0, angle)]);
  }
  return landmarkLOD(scene, city, kit, 'Dutch Windmill · tower and sweeps', x, z, pieces, far);
}

// Installs the shelf and registers the site and its keep-clear masks. Runs before the
// street-tree pass (js/main.js), so the masks remove regional trees before any tree is
// drawn or its trunk registered (region.js applyStreetTreeEdits asks registry.owns).
export async function preparePacificEdge(city, light) {
  const data = light ? city.DATA.lightTerrain : city.DATA.fullRegion;
  const [highway, shelf] = await Promise.all(['ocean-highway', 'ocean-ground'].map(name => city.fetchBin(`data/patches/${name}.bin`)));
  const mouths = installPacificShelf(data.city, shelf);
  const plan = createPlan(highway.header.links, mouths);
  // Both tiers ride and draw the shared native triangles; use their exact facets.
  const ground = (x, z) => lightHeight(data.city, x, z);
  registerPacificSites(data.streets?.registry, plan, ground);
  return { data, plan, ground, rimRoad: highway.header.rimRoad };
}

export function registerPacificSites(registry, plan, ground) {
  if (!registry) return;
  registry.registerStreetSite({ id: 'ocean-highway', ...siteRegistration(plan), heightAt: ground });
  registry.registerStreetSite({ id: 'ocean-keep-clear', polygons: keepClear(plan),
    minY: KEEP_CLEAR_Y[0], maxY: KEEP_CLEAR_Y[1], heightAt: ground });
}

export async function buildPacificEdge(scene, city, light, prepared) {
  // Everything this site adds to the scene is construction-static: flag it for main's
  // upload-aware release of CPU copies (js/geometry-residency.js), bounds computed first.
  const before = new Set(scene.children);
  const { data, plan, ground, rimRoad } = prepared ?? await preparePacificEdge(city, light);
  const water = city.Terrain.waterLevel;
  shoreline(plan, ground, water);
  const coast = coastGround(data, plan, light, ground);
  // Propose dry sand, facing along the beach. Normal recovery still checks
  // water, wheel support, clear departure and occupancy on every proposal.
  city.pacificBanks = (x, z) => {
    if (z < plan.rows[0].z || z > plan.rows.at(-1).z) return [];
    const r = plan.at(z), edge = r.x-r.half;
    if (x > edge-38 || x < edge-450) return [];
    const toe = z > ESPLANADE[0] && z < ESPLANADE[1] ? edge-48 : edge-90;
    return [18, 10, 5].map(offset => ({ x: toe-offset, z, headingY: Math.PI+.098 }));
  };
  const far = farCollector();
  const paving = buildHighwayPaving(scene, city, data, plan, light, ground);
  const shore = buildShore(scene, city, plan, ground, water, light);
  const esplanade = buildEsplanade(scene, city, plan, coast.wall, ground, light, far, data.city);
  const headland = buildHeadland(scene, city, ground, light, far, data.city, rimRoad);
  const garden = buildMillGarden(scene, city, ground, light, data.city);
  const lods = [dutchMill(scene, city, far)];
  const farMesh = far.build(scene);
  const anchors = [...esplanade.anchors, ...headland.anchors, ...lods.map(l => l.position)];
  void STAIRS;
  for (const root of scene.children) if (!before.has(root)) root.traverse(mesh => {
    const g = mesh.isMesh && !mesh.isInstancedMesh ? mesh.geometry : null;
    if (!g?.isBufferGeometry) return;
    if (!g.boundingSphere) g.computeBoundingSphere();
    if (!g.boundingBox) g.computeBoundingBox();
    g.userData.sfStaticGeometry = true;
  });
  return { ground: coast.ground, paintVisibility: coast.paintVisibility, plan,
    dispose() { coast.dispose(); paving.dispose(); esplanade.dispose(); shore.dispose(); headland.dispose(); garden.dispose(); },
    update(camera) {
      const p = camera.position;
      const allFar = anchors.every(a => Math.hypot(p.x-a.x, p.z-a.z) > FAR_ALL);
      farMesh.visible = allFar;
      for (const lod of lods) { lod.visible = !allFar; if (!allFar) lod.update(camera); }
      headland.group.visible = !allFar;
      garden.group.visible = !allFar && Math.hypot(p.x-lods[0].position.x, p.z-lods[0].position.z) < 420;
      esplanade.update(camera, allFar);
      paving.update(camera);
      shore.update(camera);
    } };
}
