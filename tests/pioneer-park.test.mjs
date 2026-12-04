import test from 'node:test';
import assert from 'node:assert/strict';
import { siteFixture } from './helpers/downtown.mjs';
import { SfTerrainSampler } from '../js/sf-terrain-sampler.js';
test('Pioneer Park loop has continuous matched support in both lanes', () => {
  const { city, group, materials, core } = siteFixture('sf-pioneer-park');
  city.buildPioneerPark(group, materials);
  const sampler = new SfTerrainSampler({ city });
  for (let i = 0; i < 64; i++) {
    for (const r of [-2, 0, 2]) {
      const a = (i + .4) * Math.PI / 32, x = -343 + Math.cos(a) * (12 + r), z = -1556 + Math.sin(a) * (7.5 + r);
      const y = new core.Raycaster(new core.Vector3(x, 96, z), new core.Vector3(0, -1, 0)).intersectObjects(
        group.children,
        false,
      )[0]?.point.y;
      const f = sampler.sampleGround(x, z, { normal: {} }, y);
      assert.ok(f.registered && Math.abs(f.height - y) < .02, `${i}, ${r}: ${f.height}, draw ${y}`);
    }
  }
  assert.ok(city.landmarkTreeSites.length > 55);
  assert.ok(city.landmarkTreeSites.every(t => city.blockAt(t.x,t.z)?.parkName === 'Telegraph Hill - Pioneer Park'));
});
