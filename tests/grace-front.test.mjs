import test from 'node:test';
import assert from 'node:assert/strict';
import { siteFixture } from './helpers/downtown.mjs';
import { SfTerrainSampler } from '../js/sf-terrain-sampler.js';
test('Taylor frontage: matched stair treads across the full width, belfry above each tower', () => {
  const { city, group, materials, core } = siteFixture('sf-grace-cathedral');
  city.buildGraceFront(group, materials);
  const sampler = new SfTerrainSampler({ city });
  for (let i = 0; i < 48; i++) {
    for (const u of [-11.8, -5, .15, 5, 11.8]) {
      const d = 1.65 + (i + .25) * 24.2 / 48,
        x = -959.9 + .15792 * u + .98745 * d,
        z = -354.3 + .98745 * u - .15792 * d;
      // Cast from rider height: the portal reveal now overhangs the landing.
      const eye = city.Terrain.groundAt(x,z) + 2;
      const y = new core.Raycaster(new core.Vector3(x, eye, z), new core.Vector3(0, -1, 0)).intersectObjects(
        group.children,
        false,
      )[0]?.point.y;
      const f = sampler.sampleGround(x, z, { normal: {} }, y);
      assert.ok(Math.abs(f.height - y) < .025, `${i},${u}: ${f.height},${y}`);
    }
  }
  assert.ok(city.ride.solids.filter((s) => s.centre.y > 125).length >= 8);
});
