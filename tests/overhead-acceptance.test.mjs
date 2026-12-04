import './overhead-service.test.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import vm from 'node:vm';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {baked,useRidingTerrain} from './helpers/overhead-data.mjs';
import landmarks from './helpers/landmarks-build.cjs';
import world from './helpers/ride-world.cjs';
const root=new URL('../',import.meta.url);
const read=name=>fs.readFileSync(new URL(name,root),'utf8');
const {NYC:n,context,bridges}=landmarks.buildLandmarksHeadless();
n.bridgeDeckAt=bridges.bridgeDeckAt;
for(const file of ['road-network','sf-overhead','world-collision'])vm.runInContext(read('js/'+file+'.js'),context);
const poses=execFileSync('python3',[fileURLToPath(new URL('tools/overhead/poses.py',root))],{encoding:'utf8'});
vm.runInContext(poses+read('tools/overhead/sites.js'),context);
// Capture only the two actual freeway triangles from each floorQuad, without
// retaining the millions of unrelated ride facets in this construction fixture.
const slabs=new Map();
const slabCollector={addBox(){},addTriangles(coords,indices,surface,options={}) {
  if(options.source!=='grade:freeway')return;
  for(let k=0;k<coords.length;k+=9) {
    const tri=coords.slice(k,k+9),xs=[tri[0],tri[3],tri[6]],zs=[tri[2],tri[5],tri[8]];
    for(let x=Math.floor(Math.min(...xs)/20);x<=Math.floor(Math.max(...xs)/20);x++)
      for(let z=Math.floor(Math.min(...zs)/20);z<=Math.floor(Math.max(...zs)/20);z++){
        const key=x*100000+z;if(!slabs.has(key))slabs.set(key,[]);slabs.get(key).push(tri);
      }
  }
}};
function slabAt(x,y,z) {
  for(const [ax,ay,az,bx,by,bz,cx,cy,cz] of slabs.get(Math.floor(x/20)*100000+Math.floor(z/20))||[]){
    const det=(bx-ax)*(cz-az)-(bz-az)*(cx-ax);if(Math.abs(det)<1e-8)continue;
    const u=((x-ax)*(cz-az)-(z-az)*(cx-ax))/det,v=((z-az)*(bx-ax)-(x-ax)*(bz-az))/det;
    if(u<0||v<0||u+v>1)continue;
    const top=ay+u*(by-ay)+v*(cy-ay);if(y<top && y>top-1.4)return true;
  }
  return false;
}
const ramps=JSON.parse(read('tools/overhead/ramps.json'));
const fingerprint=execFileSync('python3',[fileURLToPath(new URL('tools/build-overhead.py',root)),'--fingerprint'],{encoding:'utf8'}).trim();
for(const tier of ['full','light'])test(tier+' installed mast and fitting clearances',async t=>{
  n.Terrain.patchesEnabled=false;
  const sidewalks=n.BLOCKS.map(b=>({...b,block:b}));
  const fixture=world.buildRideWorld(n.buildRoadNetwork(sidewalks,[]));
  const net=n.buildRoadNetwork(sidewalks,fixture.roadObstacles);
  if(tier==='full' && fs.existsSync(new URL('js/sf-parking-lanes.js',root))){
    const {applyParkingLanePlan}=await import('../js/sf-parking-lanes.js');
    const {header,ab}=landmarks.readBin(fileURLToPath(new URL('data/parking-core.bin',root)));
    n.overheadParking={header,buf:ab,offset:0};
    applyParkingLanePlan(net,new Set(header.parkingLinks),new Set(header.crossSlopeLinks),header.lanePlan);
  }
  if(tier==='light')delete n.overheadParking;
  n.GradeSeparation=world.buildRideWorld(net).grade;
  if(!slabs.size){n.RideGeometry=slabCollector;n.buildGradeSeparation(landmarks.stub(),net);delete n.RideGeometry;}
  await useRidingTerrain(n,tier);

  const binary=baked(tier);
  // Mast-free zones recorded by the bake (arrival run-outs, keep-clear spans, the ballpark's gates, registered street
  // sites, the J Church track) and the reservations a mast may stand on: every mast is re-checked against them here.
  const zones=binary.header.stats.zones;
  assert.ok(zones?.rects?.some(r=>r.kind==='runout') && zones.grounds?.length,'bake records its mast-free zones');
  const check=context.poleSites(n,net,ramps,context.visitTransitPoses,JSON.parse(read('tools/overhead/outer-kerbs.json')),fixture.colliders,zones);
  // The stamp hashes every script and data file, so any later edit anywhere marks the bake stale even when
  // nothing near a wire moved. Freshness is required when a bake is being accepted (tools/bake-checked-overhead.sh
  // stages one) and at release (`python3 tools/build-overhead.py --check`, or SF_OVERHEAD_STRICT=1 here). On a
  // working branch a stale stamp is reported and the committed bake is still audited against the current world.
  if(binary.header.inputs!==fingerprint) {
    if(process.env.SF_OVERHEAD_STAGE || process.env.SF_OVERHEAD_STRICT==='1') assert.fail(`${tier}: inputs changed after baking`);
    t.diagnostic(`${tier}: bake stamp is older than the current sources; audited as committed. Re-bake before release.`);
  }
  const {poles,fittings,positions}=n.readOverhead(binary,tier==='light');const counts={},slabExamples=[];
  const {landmarkScan,longestTransverse,gaps}=binary.header.stats;
  assert.deepEqual(gaps,[]);
  assert.ok(longestTransverse>0 && longestTransverse<=45,`transverse span: ${longestTransverse} m`);
  assert.deepEqual(landmarkScan,{masts:poles.length/4,segments:positions.length/6,mastHits:0,segmentHits:0});
  for(let i=0;i<poles.length;i+=4)for(const k of check(poles[i],poles[i+2]))counts[k]=(counts[k]||0)+1;
  // Independently of the bake's own list: the arrival run-outs the parking bake captured (2 m behind to 27 m ahead
  // of the wheel, 1.5 m either side of its line) hold no mast, and the bake reserved each of them.
  const capture=JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL('provenance/core-parking-world.json.gz',root))));
  assert.ok(capture.runouts?.length>20,'parking capture has its arrival run-outs');
  for(const [x,z,h] of capture.runouts){
    const dx=Math.sin(h),dz=Math.cos(h);
    assert.ok(zones.rects.some(r=>r.kind==='runout'&&Math.hypot(r.x-x,r.z-z)<.1),`run-out ${x},${z} reserved by the wire bake`);
    for(let i=0;i<poles.length;i+=4){const u=poles[i]-x,v=poles[i+2]-z;
      if(Math.abs(u*dx+v*dz)<=14.5 && Math.abs(v*dx-u*dz)<=1.5+.19)counts.runout=(counts.runout||0)+1;}
  }
  for(let i=0;i<fittings.length;i+=16){
    const x=fittings[i+12],y=fittings[i+13],z=fittings[i+14];
    // The Stockton tunnel has a real roof below the upper street. Select its
    // lower riding floor only within the actual covered volume.
    const floor=n.GradeSeparation.floorAt(x,z,y-4);
    const roof=n.GradeSeparation.roofAt(x,z,y-4);
    const ground=floor!=null && Number.isFinite(roof) && y<=roof ? floor : n.Terrain.groundAt(x,z);
    if(y<ground)counts.underground=(counts.underground||0)+1;
  }
  assert.ok(slabs.size,'missing freeway floor fixture');
  for(let i=0;i<positions.length;i+=6){
    const x=positions[i],y=positions[i+1],z=positions[i+2],dx=positions[i+3]-x,dy=positions[i+4]-y,dz=positions[i+5]-z;
    const steps=Math.ceil(Math.hypot(dx,dy,dz)/.2);
    for(let j=0;j<=steps;j++){
      const t=j/(steps||1);
      if(!slabAt(x+t*dx,y+t*dy,z+t*dz))continue;
      counts.slab=(counts.slab||0)+1;
      if(slabExamples.length<4)slabExamples.push({segment:i/6,point:[x+t*dx,y+t*dy,z+t*dz]});
      break;
    }
  }
  if(slabExamples.length)t.diagnostic(JSON.stringify(slabExamples));
  t.diagnostic(JSON.stringify(counts));assert.deepEqual(counts,{});
});
