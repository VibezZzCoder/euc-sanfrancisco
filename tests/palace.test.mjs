import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const city = {};
vm.runInNewContext(fs.readFileSync(new URL('../js/sf-palace.js', import.meta.url), 'utf8'), { window: { NYC: city } });
const site = city.palacePlan;

test('all eight rotunda passages and both curving walks have ground-level clearance', () => {
  const piers = site.piers();
  assert.equal(piers.length, 8);
  for (let i = 0; i < piers.length; i++) {
    const a = piers[i], b = piers[(i + 1) % piers.length];
    assert.ok(Math.hypot(a.x-b.x, a.z-b.z) - 2 * site.pierFootRadius > 9);
  }
  for (const arm of site.arms) {
    const pairs = site.stations(arm);
    for (const [left,right] of pairs) assert.ok(Math.hypot(left.x-right.x,left.z-right.z)-2*site.columnFootRadius >= 3);
    for (let i=1;i<pairs.length;i++) for (const j of [0,1]) {
      const a=pairs[i-1][j], b=pairs[i][j];
      assert.ok(Math.hypot(a.x-b.x,a.z-b.z)>2*site.columnFootRadius);
    }
  }
});

import { siteFixture } from './helpers/downtown.mjs';
for (const tier of ['light','full']) test(`${tier}: eight unobstructed arches beneath a closed dome`, t => {
  const {city, core, group}=siteFixture('sf-palace');
  city.worldTier=tier;
  const site=city.LANDMARK_SITES['Palace of Fine Arts'];
  const build=city.createLandmarkParts();
  city.buildPalace(build,site,{}, {
    std: color=>new core.MeshStandardMaterial({color}),
    localRing: (_,flat)=>Array.from({length:flat.length/2},(_,i)=>[flat[2*i]-site.x,flat[2*i+1]-site.z]),
  });
  const result=build.build(group,'Palace');
  const V=core.Vector3, origin=new V(-1.4,2,.1);
  for(const {angle} of city.palacePlan.piers()) {
    const bearing=angle+Math.PI/8,ray=new core.Raycaster(origin,new V(Math.cos(bearing),0,Math.sin(bearing)),0,31);
    assert.equal(ray.intersectObjects(group.children).length,0);
  }
  const roof=new core.Raycaster(origin,new V(0,1,0)).intersectObjects(group.children);
  assert.ok(roof.some(hit=>hit.point.y>47 && hit.point.y<50));
  t.diagnostic(`${result.tris} triangles, ${result.draws} material batches, ${city.ride.solids.length} boxes, ${city.ride.prisms.length} prisms.`);
});
