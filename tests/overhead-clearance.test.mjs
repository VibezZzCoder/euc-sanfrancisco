// Core-city fixture: real terrain, building and landmark colliders, navigation,
// tunnel floors, emitted pole matrices and cable segments. No renderer/region
// scene, controller, or per-sample objects retained by the audit.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {baked,useRidingTerrain} from './helpers/overhead-data.mjs';
import world from './helpers/ride-world.cjs';
import landmarks from './helpers/landmarks-build.cjs';

test('street overhead: native anchors, clearance and span census',{skip:!landmarks.available && 'no core data'},async t=>{
  const {NYC:n,context}=landmarks.buildLandmarksHeadless();
  function load(name) {
    vm.runInContext(fs.readFileSync(new URL(`../js/${name}.js`,import.meta.url),'utf8'),context);
  }
  // Register the production waterfront replacements before the building pass.
  // Without them the old garage/footbridge union becomes a wall across Stockton.
  for(const file of ['road-network','world-collision','sf-overhead','sf-waterfront-kit',
    'sf-embarcadero','sf-pier39','sf-wharf-boats','sf-wharf']) load(file);
  const kerbs=n.BLOCKS.map(b=>({...b,block:b}));
  n.Terrain.patchesEnabled=false;
  const {colliders,grade}=world.buildRideWorld(n.buildRoadNetwork(kerbs,[]));
  await useRidingTerrain(n,'full');
  const bin=baked('full'), {poles,positions,directions,fittings}=n.readOverhead(bin,false);
  const {stats}=bin.header;
  let samples=0,badFeet=0;
  const issues={},examples={};
  const buildings=new Map();
  for (const c of colliders.filter(c=>c.obb || c.buildingId!=null)) {
    for(let i=Math.floor(c.minX/24);i<=Math.floor(c.maxX/24);i++)
      for(let j=Math.floor(c.minZ/24);j<=Math.floor(c.maxZ/24);j++) {
        const k=i*10000+j;
        if(!buildings.has(k)) buildings.set(k,[]);
        buildings.get(k).push(c);
      }
  }
  // Masts on a recorded reservation (the J Church right of way through Dolores Park) are counted as well.
  const inRing=(ring,x,z)=>{let hit=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const [a,b]=ring[i],[c,d]=ring[j];
    if((b>z)!==(d>z)&&x<a+(c-a)*(z-b)/(d-b))hit=!hit;}return hit;};
  const reservations=stats.zones?.grounds||[],badExamples=[];let reservationMasts=0;
  for(let i=0;i<poles.length;i+=4) {
    const x=poles[i], z=poles[i+2];
    if(reservations.some(r=>inRing(r.ring,x,z)))reservationMasts++;
    // Reservation and verge masts do not require a sidewalk island. Require
    // their actual cylinder foot to meet the registered terrain or curb top.
    const foot=poles[i+1]-.5*poles[i+3],ground=n.Terrain.groundAt(x,z);
    if(Math.abs(foot-ground-(n.blockAt(x,z)?n.CURB_H:0))>.025){badFeet++;if(badExamples.length<12)badExamples.push([+x.toFixed(2),+z.toFixed(2),+(foot-ground).toFixed(3)]);}
  }
  for(let i=0;i<positions.length;i+=6) {
      const a={x:positions[i],y:positions[i+1],z:positions[i+2]}, b={x:positions[i+3],y:positions[i+4],z:positions[i+5]};
      const support=directions[i/6*4+3]===55;
      const steps=Math.ceil(Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z));
      for(let i=0;i<=steps;i++) {
        const f=steps ? i/steps : 0;
        const x=a.x+(b.x-a.x)*f,y=a.y+(b.y-a.y)*f,z=a.z+(b.z-a.z)*f;
        samples++;
        function bad(type) {
          const k=(support?'support-':'contact-')+type;
          issues[k]=(issues[k]||0)+1;
          if (!examples[k]) examples[k]=[x,y,z];
        }
        const road=grade.floorAt(x,z,y-3) ?? n.Terrain.groundAt(x,z);
        if(y<road+3.2) bad('ground');
        if(!support && y+.09>grade.roofAt(x,z,y-4)) bad('roof');
        for (const c of buildings.get(Math.floor(x/24)*10000+Math.floor(z/24))||[]) {
          if (c.rideIgnore || y<(c.minY??-Infinity) || y>(c.maxY??Infinity)) continue;
          if(n.WorldCollision.contact(n.WorldCollision.circleShape({x,z},.04),c)) {bad('wall');break;}
        }
      }
  }
  t.diagnostic(JSON.stringify({samples,badFeet,badExamples,reservationMasts,issues,examples,peakRSSKiB:process.resourceUsage().maxRSS}));
  assert.equal(badFeet,0);
  assert.ok(stats.longestSpan<=65);
  for(const r of stats.resolutions) {
    if(r.method==='bridge') continue;
    assert.equal(r.method,'section break');
    for(const [x,z] of [r.from,r.to])
      assert.ok(fittings.some((v,i)=>i%16===12 && Math.hypot(x-v,z-fittings[i+2])<11),`missing end fitting at ${x}, ${z}`);
  }
  assert.equal(Object.keys(issues).length,0,JSON.stringify(issues));
});
