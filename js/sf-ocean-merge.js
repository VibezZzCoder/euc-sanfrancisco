// MIT © 2026 VibezZzCoder. See provenance/landmarks/ocean.md.
// Draw merging for the Pacific edge's drawn-only pieces (draw budget, Light above all).
import * as THREE from 'three/webgpu';

// Every drawn mesh under `group` (solids were registered as they were added) becomes one
// of two vertex-coloured meshes, matte and glossy (roughness under .5), or one with
// `single`. `keep` meshes stay as built. Colour: the vertex colour times the material's.
export function mergeDrawn(group, keep, disposables, single = false, name = group.name) {
  group.updateMatrixWorld(true);
  const toGroup = group.matrixWorld.clone().invert();
  const parts = { matte: [], glossy: [] }, meshes = [];
  group.traverse(m => { if (m.isMesh && !keep(m)) meshes.push(m); });
  const c = new THREE.Color();
  // Paving lies in the ground's plane and wins the depth test by a polygon offset: keep it.
  const offset = meshes.find(m => m.material.polygonOffset)?.material;
  for (const m of meshes) {
    const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(toGroup.clone().multiply(m.matrixWorld));
    const n = g.attributes.position.count, colour = new Float32Array(n*3), own = g.getAttribute('color');
    c.copy(m.material.color ?? new THREE.Color(1, 1, 1));
    for (let i = 0; i < n; i++) own ? colour.set([own.getX(i)*c.r, own.getY(i)*c.g, own.getZ(i)*c.b], i*3) : colour.set([c.r, c.g, c.b], i*3);
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', g.getAttribute('position')); out.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
    parts[!single && m.material.roughness < .5 ? 'glossy' : 'matte'].push(out);
    m.parent.remove(m); m.geometry.dispose(); g.dispose();
  }
  for (const [kind, list] of Object.entries(parts)) {
    if (!list.length) continue;
    let count = 0; for (const g of list) count += g.attributes.position.count;
    const pos = new Float32Array(count*3), col = new Float32Array(count*3);
    let at = 0;
    for (const g of list) { pos.set(g.attributes.position.array, at*3); col.set(g.attributes.color.array, at*3); at += g.attributes.position.count; }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals(); geo.computeBoundingSphere();
    const material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: kind === 'glossy' ? .25 : .9 });
    if (offset) { material.polygonOffset = true; material.polygonOffsetFactor = offset.polygonOffsetFactor; material.polygonOffsetUnits = offset.polygonOffsetUnits; }
    disposables.push(material);
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = `${name} · ${kind}`; mesh.receiveShadow = true; mesh.castShadow = false;
    group.add(mesh);
  }
}

