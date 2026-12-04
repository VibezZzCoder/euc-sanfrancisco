import assert from 'node:assert/strict';
import test from 'node:test';
import { siteFixture } from './helpers/downtown.mjs';

test('Powell queue and kiosk leave the entire moving disc and the map stand clear', () => {
  const { city, group, materials } = siteFixture('sf-powell-terminal');
  city.blockAt = () => true;
  city.CURB_H = .15;
  city.buildPowellTerminal(group, materials);
  const site = city.GEO.landmarks['Cable Car Turntable (Powell & Market)'];
  let checked = 0;
  for (const mesh of group.children) {
    const pos = mesh.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      assert.ok(Math.hypot(x - site.x, z - site.z) > 5);
      assert.ok(Math.hypot(x + 492.9, z - 425.5) > 8);
      checked++;
    }
  }
  assert.ok(checked > 200);
  assert.ok(city.ride.prisms.length > 18);
  assert.ok(city.ride.solids.length >= 8);
});
