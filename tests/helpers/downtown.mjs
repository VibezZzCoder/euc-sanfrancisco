import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as core from '../../vendor/three/build/three.core.js';
import { stub } from './landmarks-build.cjs';

export function siteFixture(module) {
  const ctx = vm.createContext({ window: { NYC: {} }, document: stub(), console });
  const city = ctx.window.NYC;
  const read = (name) => readFileSync(new URL('../../js/' + name + '.js', import.meta.url), 'utf8');
  for (const name of ['sf-geodata', 'city-config', 'terrain', 'sf-ride-geometry']) vm.runInContext(read(name), ctx);
  const buf = readFileSync(new URL('../../data/terrain-core.bin', import.meta.url)),
    n = buf.readUInt32LE(4),
    h = JSON.parse(buf.subarray(8, 8 + n));
  city.Terrain.load(h, new Uint16Array(buf.buffer, buf.byteOffset + 8 + n, h.w * h.h));
  city.THREE = { ...core, MeshBasicNodeMaterial: core.MeshBasicMaterial, MeshStandardNodeMaterial: core.MeshStandardMaterial };
  city.TSL = stub();
  city.cityUniforms = stub();
  city.Addons = {
    mergeGeometries(geos) {
      const g = new core.BufferGeometry();
      const pos = geos.flatMap((p) => Array.from(p.attributes.position.array));
      g.setAttribute('position', new core.Float32BufferAttribute(pos, 3));
      return g;
    },
  };
  for (const name of ['landmarks', module]) vm.runInContext(read(name), ctx);
  const group = new core.Group(), mat = new core.MeshStandardMaterial();
  city.landmarkTreeSites = [];
  const materials = new Proxy({}, { get: () => mat });
  return { city, group, materials, core };
}
