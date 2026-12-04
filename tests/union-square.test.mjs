import assert from 'node:assert/strict';
import test from 'node:test';
import { siteFixture } from './helpers/downtown.mjs';
import { SfTerrainSampler } from '../js/sf-terrain-sampler.js';

test('Union Square: matched plaza, stair and ramp facets across each side of the court', () => {
  const { city, group, materials, core } = siteFixture('sf-union-square');
  city.buildUnionSquare(group, materials);
  const sampler = new SfTerrainSampler({ city });
  const yaw = Math.atan2(19.8, 124.1), cs = Math.cos(yaw), sn = Math.sin(yaw);
  for (const u of [-55, -42, -24, 8, 25, 42, 54]) {
    for (const v of [-35.3, -25.6, -17.1, 2.2, 15.4, 22.3, 31.6, 35.1]) {
      const x = -479.27 + cs * u + sn * v, z = 86.66 - sn * u + cs * v;
      const hits = new core.Raycaster(new core.Vector3(x, 33, z), new core.Vector3(0, -1, 0)).intersectObjects(
        group.children,
        false,
      );
      assert.ok(hits.length, `drawn at ${u},${v}`);
      const y = hits[0].point.y, floor = sampler.sampleGround(x, z, { normal: {} }, y + .02);
      assert.ok(Math.abs(floor.height - y) < .03, `sample ${u},${v}: physical ${floor.height}, drawn ${y}`);
    }
  }
  assert.ok(city.unionSquareBuildings.has(15651));
  assert.equal(city.landmarkTreeSites.length, 4);
});
