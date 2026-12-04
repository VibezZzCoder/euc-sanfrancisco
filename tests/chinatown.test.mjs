import assert from 'node:assert/strict';
import test from 'node:test';
import { siteFixture } from './helpers/downtown.mjs';
import { SfTerrainSampler } from '../js/sf-terrain-sampler.js';

test('Grant gate: three clear ground-level passages between solid matching piers; diagram fits the mapped street', () => {
  const { city, group, materials, core } = siteFixture('sf-chinatown');
  city.buildChinatown(group, materials);
  const gate = group.children.filter((o) => o.name === 'Dragon Gate');
  const pin = city.GEO.landmarks['Dragon Gate'],
    angle = Math.atan2(14.8, 103.5),
    cs = Math.cos(angle),
    sn = Math.sin(angle);
  const base = city.Terrain.groundAt(pin.x, pin.z);
  const hits = (u, y) =>
    new core.Raycaster(
      new core.Vector3(pin.x + cs * u + sn * 3, base + y, pin.z - sn * u + cs * 3),
      new core.Vector3(-sn, 0, -cs),
      0,
      6,
    ).intersectObjects(gate, false).length;
  for (const u of [-4.46, -3.17, 3.78, 5.67]) {
    assert.ok(hits(u, 2));
    const x = pin.x + cs * u, z = pin.z - sn * u;
    assert.ok(city.ride.solids.some((b) => Math.abs(b.centre.x - x) < .01 && Math.abs(b.centre.z - z) < .01));
  }
  for (const [min, max, height] of [[-4.15, -3.65, 2.4], [-2.78, 3.35, 4.25], [4.28, 5.34, 2.4]]) {
    for (let u = min; u <= max; u += .18) {
      for (let y = .8; y <= height; y += .3) assert.equal(hits(u, y), 0, `opening at ${u}, ${y}`);
    }
  }
  // Sweep overlapping rider-sized volumes through both faces, including the
  // lions' projecting plinths. A clear sightline alone misses hidden bodies.
  const sampler = new SfTerrainSampler({city});
  for (const u of [-3.965, .305, 4.915]) {
    for (let v = -7; v <= 7; v += .12) {
      const x = pin.x + cs*u + sn*v, z = pin.z - sn*u + cs*v;
      const floor = city.Terrain.groundAt(x,z) + (city.blockAt(x,z) ? city.CURB_H : 0);
      assert.ok(sampler.isVolumeClear({x,z,headingY:angle,halfWidthMetres:.25,
        halfLengthMetres:.28,minY:floor+.17,maxY:floor+1.85}), `blocked at ${u}, ${v}`);
    }
  }
});
test('Grant pedestrian tracks clear the pier between sidewalk stations', () => {
  const { city } = siteFixture('sf-chinatown');
  const yaw = Math.atan2(14.8,103.5), cs = Math.cos(yaw), sn = Math.sin(yaw);
  function clear(u,v) {
    const x = -310.7 + cs*u + sn*v, z = -218.3 - sn*u + cs*v;
    return city.grantWalkClear(x-.4,x+.4,z-.4,z+.4);
  }
  for (const u of [5.7868,5.8217]) {
    assert.equal(clear(u,-.75),false);
    assert.equal(clear(u,.75),false);
  }
  assert.ok(clear(4.75,0));
  assert.ok(clear(6.65,0));
  assert.ok(clear(5.82,4));
});
