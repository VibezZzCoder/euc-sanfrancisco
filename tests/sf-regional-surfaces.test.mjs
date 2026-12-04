// CPU geometry only: no renderer, browser, WebGPU adapter or geography downloads.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as THREE from '../vendor/three/build/three.webgpu.js';
import * as TSL from '../vendor/three/build/three.tsl.js';

const root = new URL('../', import.meta.url);
const source = path => fs.readFileSync(new URL(path, root), 'utf8');
function context(extra = {}) {
  const c = vm.createContext({ window: { NYC: { THREE, TSL, createParkLawnMaterial: () => new THREE.MeshStandardNodeMaterial(), parkLawnAlbedo: () => TSL.vec3(.1), streetSkyResponse() {}, ...extra } }, console: { info() {} },
    location: { search: '' }, URLSearchParams });
  return { c, N: c.window.NYC, load: f => vm.runInContext(source(`js/${f}.js`), c) };
}
function mergeGeometries(gs) {
  const out = new THREE.BufferGeometry();
  for (const key of Object.keys(gs[0].attributes)) {
    const size = gs[0].attributes[key].itemSize;
    out.setAttribute(key, new THREE.Float32BufferAttribute(gs.flatMap(g => Array.from(g.attributes[key].array)), size));
  }
  return out;
}
const inside = (poly,x,z) => {
  let sign = 0;
  for (let i=0;i<poly.length;i++) {
    const a=poly[i],b=poly[(i+1)%poly.length],d=(b.x-a.x)*(z-a.z)-(b.z-a.z)*(x-a.x);
    if (Math.abs(d)<1e-5) continue;
    if (sign && Math.sign(d)!==sign) return false;
    sign=Math.sign(d);
  }
  return true;
};
const height = (t,x,z) => t.plane ? t.plane.y+t.plane.dx*(x-t.plane.x)+t.plane.dz*(z-t.plane.z) : t.top;
function boxContains(b,p) {
  const dx=p[0]-b.centre.x,dz=p[2]-b.centre.z,c=Math.cos(b.rotationY),s=Math.sin(b.rotationY);
  return Math.abs(c*dx-s*dz)<b.halfExtents.x-1e-5 && Math.abs(s*dx+c*dz)<b.halfExtents.z-1e-5
    && Math.abs(p[1]-b.centre.y)<b.halfExtents.y-1e-5;
}

test('source Golden Gate approaches/deck and tower-bypass sidewalks remain supported and clear; Bay openings stay open', async () => {
  const {N,load}=context({Addons:{mergeGeometries}});
  load('sf-geodata'); load('city-config'); load('sf-ride-geometry');
  N.Terrain={waterLevel:-1.07,groundAt:()=>12,heightAt:()=>12};
  load('landmarks'); load('sf-bridges');
  const bridge=N.buildSFBridges(new THREE.Group()),ride=N.ride,gg=bridge.routes.goldengate;
  assert.ok(bridge.colliders.every(c=>c.rideIgnore),'legacy bridge reservations must not reach native contacts');
  assert.ok(gg.stations.length>600);
  for(const p of [gg.south,gg.north])assert.ok(p[1]>=12.05&&p[1]<12.3,'bounded eased join above flat fixture terrain');
  // Test every drawn interval's midpoint as well as its joins, in both travel orders.
  for (const stations of [gg.stations,gg.stations.slice().reverse()]) for(let i=1;i<stations.length;i++) {
    const a=stations[i-1],b=stations[i];
    assert.ok(Math.hypot(b[0]-a[0],b[2]-a[2])<9,'no source-way bend discontinuity');
    const p=a.map((v,k)=>(v+b[k])/2);
    assert.ok(ride.tops.some(t=>inside(t.poly,p[0],p[2])&&Math.abs(height(t,p[0],p[2])-p[1])<.1), 'continuous exact deck');
    assert.ok(!ride.solids.some(s=>boxContains(s,[p[0],p[1]+1,p[2]])),'Golden Gate road is not a structural collision lid');
    const obstruction=ride.prisms.find(s=>s.minY<p[1]+1&&s.maxY>p[1]+1&&inside(s.outer,p[0],p[2]));
    assert.ok(!obstruction,`Golden Gate anchorages stay below the road: ${JSON.stringify({p,obstruction})}`);
  }
  // Independently follow each actual sidewalk centre, including the bends outside both OSM tower legs.
  // Point support alone misses railings or truss members crossing the usable riding corridor.
  const { SfTerrainSampler } = await import('../js/sf-terrain-sampler.js');
  const sampler = new SfTerrainSampler({ city:N, colliders:bridge.colliders });
  const [south,north] = N.GEO.bridges.goldenGate.towers.slice().sort((a,b)=>b.c[1]-a.c[1]);
  const dx=north.c[0]-south.c[0], dz=north.c[1]-south.c[1], span=Math.hypot(dx,dz), ux=dx/span, uz=dz/span;
  for (const side of [-1,1]) {
    let previous;
    for (const centre of gg.stations) {
      const station=(centre[0]-south.c[0])*ux+(centre[2]-south.c[1])*uz;
      const u=Math.max(0,Math.min(1,(43-Math.min(Math.abs(station),Math.abs(station-span)))/30));
      const lateral=side*(11.55+9*u*u*(3-2*u));
      const p=[centre[0]-uz*lateral,centre[1],centre[2]+ux*lateral];
      const ground=sampler.sampleGround(p[0],p[2],{normal:{}},p[1]);
      assert.ok(ground.registered&&!ground.water&&Math.abs(ground.height-p[1])<.1, `side ${side} station ${station}: supported walkway`);
      if(previous) {
        const x=p[0]-previous[0],z=p[2]-previous[2],length=Math.hypot(x,z);
        const hit=sampler.raycastObstacle({x:previous[0],y:previous[1]+.6,z:previous[2]},
          {x:x/length,y:(p[1]-previous[1])/length,z:z/length},length,.3);
        assert.equal(hit,null,`side ${side} station ${station}: no tower, truss or guardrail across the walkway`);
        if (station > ((gg.north[0]-south.c[0])*ux+(gg.north[2]-south.c[1])*uz)-60) {
          const clear=sampler.isVolumeClear({x:p[0],z:p[2],headingY:Math.atan2(x,z),halfWidthMetres:.35,
            halfLengthMetres:.35,minY:p[1]+.2,maxY:p[1]+1.7});
          assert.ok(clear,`side ${side} station ${station}: full rider volume clears the Marin approach rail`);
        }
      }
      previous=p;
    }
  }
  const bay=bridge.routes.baybridge;
  for(const [a,b] of [[bay.westUpper,bay.islandUpper],[bay.westLower,bay.islandLower]]) {
    for(let i=0;i<=80;i++) {
      const x=a[0]+(b[0]-a[0])*i/80,z=a[2]+(b[2]-a[2])*i/80;
      const at=bridge.bridgeDeckAt(x,z,a===bay.westUpper).y;
      assert.ok(ride.tops.some(t=>inside(t.poly,x,z)&&Math.abs(height(t,x,z)-at)<.06));
      assert.ok(!ride.solids.some(s=>boxContains(s,[x,at+1,z])),'no whole-tower, portal or deck collision lid');
      assert.ok(!ride.prisms.some(s=>s.minY<at+1&&s.maxY>at+1&&inside(s.outer,x,z)),'anchorage leaves both lanes open');
    }
  }
  assert.ok(ride.solids.every(b=>b.support===false));
  assert.ok(ride.tops.every(t=>t.layered&&t.shore));
});

test('committed regional DEM supplies both Golden Gate landings; actual graded approaches keep registered support', async t => {
  const {N,c,load}=context({Addons:{mergeGeometries}});
  for(const f of ['sf-geodata','sf-places','city-config','sf-destinations','terrain','sf-ride-geometry'])load(f);
  const bin=fs.readFileSync(new URL('data/terrain-core.bin',root)),n=bin.readUInt32LE(4),header=JSON.parse(bin.toString('utf8',8,8+n));
  N.Terrain.load(header,new Uint16Array(bin.buffer.slice(bin.byteOffset+8+n,bin.byteOffset+bin.length)));
  c.fetch=async()=>({ok:true,json:async()=>JSON.parse(source('data/region/manifest.json'))});
  N.cityUniforms={uInteriorGlow:TSL.uniform(0),uTime:TSL.uniform(0)};
  load('region');
  const data=await N.loadSFRegion(async url=>{
    const b=fs.readFileSync(new URL(url,root)),n=b.readUInt32LE(4);
    return {header:JSON.parse(b.toString('utf8',8,8+n)),buf:b.buffer.slice(b.byteOffset,b.byteOffset+b.length),offset:8+n};
  });
  N.installRegionTerrain(data);load('landmarks');
  // Test-only access to construction functions, never a runtime test hook.
  vm.runInContext(source('js/sf-bridges.js').replace('routes.goldengate =',
    'window.NYC.testBridge={F,road,t0,t1,L}; routes.goldengate ='),c);
  load('drape');
  const {buildBridgesWithVisitorSites}=await import('../js/sf-golden-gate-sites.js');
  const sites=[];
  N.DATA={...N.DATA,fullRegion:{...data,streets:{registry:{registerStreetSite:site=>sites.push(site)}}}};
  const {bridges:r,finishSites}=buildBridgesWithVisitorSites(N,new THREE.Group()),route=r.routes.goldengate;
  finishSites();
  await t.test('street ownership contains every fitted paving triangle',()=>{
    assert.equal(sites.length,4);
    const area=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
    const rings=sites.flatMap(site=>site.polygons).map(entry=>{
      const closed=entry.ring??entry;
      if(entry.ring)assert.ok(Number.isFinite(entry.minY)&&entry.minY<=entry.maxY);
      assert.deepEqual(closed[0],closed.at(-1));
      const ring=closed.slice(0,-1);
      for(let i=0;i<ring.length;i++){
        const a=ring[i],b=ring[(i+1)%ring.length];
        for(let j=i+2;j<ring.length;j++){
          const c=ring[j],d=ring[(j+1)%ring.length];
          assert.ok(!(area(a,b,c)*area(a,b,d)<0&&area(c,d,a)*area(c,d,b)<0),'simple ring');
        }
      }
      return ring.map(([x,z])=>({x,z}));
    });
    // A float vertex on a boundary can be rounded outwards by 0.25 mm.
    function contains(ring,p){
      let interior=false;
      for(let i=0,j=ring.length-1;i<ring.length;j=i++){
        const a=ring[i],b=ring[j];
        if((a.z>p.z)!==(b.z>p.z)&&p.x<a.x+(b.x-a.x)*(p.z-a.z)/(b.z-a.z))interior=!interior;
      }
      if(interior)return true;
      return ring.some((a,i)=>{
        const b=ring[(i+1)%ring.length],dx=b.x-a.x,dz=b.z-a.z;
        const u=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.z-a.z)*dz)/(dx*dx+dz*dz||1)));
        return Math.hypot(p.x-a.x-u*dx,p.z-a.z-u*dz)<.001;
      });
    }
    const extensions=new Set();
    for(const f of N.ride.tops.filter(p=>/^golden-gate:(visitor-paving|highway):/.test(p.source))){
      const owner=rings.find(r=>f.poly.every(p=>contains(r,p)));
      assert.ok(owner,`unowned face at ${f.poly[0].x}, ${f.poly[0].z}`);
      if(!f.source.startsWith('golden-gate:highway:'))continue;
      extensions.add(f.source);
      if(!f.plane)continue;
      // Each deck section is ordered left-start, left-end, right-end,
      // right-start. Test both transverse directions on every tilted facet.
      for(const [a,b] of [[owner[0],owner[3]],[owner[1],owner[2]]]){
        const dx=b.x-a.x,dz=b.z-a.z;
        const crossfall=Math.abs(f.plane.dx*dx+f.plane.dz*dz)/Math.hypot(dx,dz);
        assert.ok(crossfall<=.08,`${f.source}: ${crossfall} crossfall at ${a.x}, ${a.z}`);
      }
    }
    assert.equal(extensions.size,2);
  });
  assert.deepEqual([...N.goldenGateHighwayLanes].map(l=>l.direction).sort(),[-1,-1,1,1]);
  for(const direction of [-1,1]){
    const midspan=N.goldenGateHighwayLanes.filter(l=>l.direction===direction).map(l=>{
      const z=-3255;
      const i=l.pts.findIndex((p,j)=>j>0&&(p.z-z)*(l.pts[j-1].z-z)<=0);
      assert.ok(i>0,'lane crosses the midspan section');
      const a=l.pts[i-1],b=l.pts[i];
      return a.clone().lerp(b,(z-a.z)/(b.z-a.z));
    });
    assert.ok(midspan[0].distanceTo(midspan[1])>=3.1,'separate bridge traffic lanes');
  }
  await t.test('paving follows a usable grade across the entire site',()=>{
    const limits={parking:.08,terrace:.08,road:.32}, peaks={parking:0,terrace:0,road:0}, worst={},bad=new Map();
    for(const f of N.ride.tops.filter(p=>p.source?.startsWith('golden-gate:visitor-paving:'))) {
      const xs=f.poly.map(p=>p.x),zs=f.poly.map(p=>p.z);
      const kind=f.source.split(':').at(-1),grade=Math.hypot(f.plane?.dx||0,f.plane?.dz||0);
      // Tiny cut triangles need not contain an integer lattice point. Their
      // plane has constant grade, so the centroid covers those slivers too.
      if(grade>peaks[kind]){
        peaks[kind]=grade;
        worst[kind]=[xs.reduce((a,b)=>a+b)/xs.length,zs.reduce((a,b)=>a+b)/zs.length];
      }
      for(let x=Math.ceil(Math.min(...xs));x<=Math.max(...xs);x++)
        for(let z=Math.ceil(Math.min(...zs));z<=Math.max(...zs);z++) {
          if(!inside(f.poly,x,z))continue;
          if(grade>limits[kind]){const key=`${kind} ${Math.floor(x/12)*12} ${Math.floor(z/12)*12}`;bad.set(key,Math.max(bad.get(key)||0,grade));}
        }
    }
    t.diagnostic(JSON.stringify({peaks,worst,bad:[...bad].map(([k,v])=>[k,+v.toFixed(2)])}));
    for(const [kind,max] of Object.entries(peaks))assert.ok(max>0&&max<=limits[kind],`${kind}: ${max} at ${worst[kind]}`);
  });
  await t.test('regional trees inside landmark patches use the fine ground',()=>{
    let count=0,max=0;
    for(let k=0;k<data.trees.length;k+=4) {
      const [x,y,z]=data.trees.subarray(k,k+3);
      if(!data.bridgePatches.some(p=>x>=p.x0&&z>=p.z0&&x<p.x0+(p.nx-1)*p.step&&z<p.z0+(p.nz-1)*p.step))continue;
      count++;max=Math.max(max,Math.abs(y-N.sfDestinationFloorAt(x,z)));
    }
    assert.ok(count&&max<.025,`${count} regional tree bases; maximum error ${max} m`);
  });
  await t.test('submitted paint, drawn and solid trees and building foundations meet patch terrain',()=>{
    const patches=data.bridgePatches;
    const local=(x,z)=>patches.some(p=>x>=p.x0&&z>=p.z0&&x<p.x0+(p.nx-1)*p.step&&z<p.z0+(p.nz-1)*p.step);
    const trees=[],roads=[];
    for(let k=0;k<data.trees.length;k+=4)if(local(data.trees[k],data.trees[k+2]))trees.push(...data.trees.subarray(k,k+4));
    for(let k=0;k<data.roads.length;k+=4) {
      const [x,z,X,Z]=data.roads.subarray(k,k+4);
      if(patches.some(p=>Math.min(x,X)<=p.x0+(p.nx-1)*p.step&&Math.max(x,X)>=p.x0&&
        Math.min(z,Z)<=p.z0+(p.nz-1)*p.step&&Math.max(z,Z)>=p.z0))roads.push(x,z,X,Z);
    }
    const buildings=data.buildings.map(({header,records})=>{
      const boxes=[];
      for(let k=0;k<records.length;k+=7)if(local(header.originX+.1*records[k],header.originZ+.1*records[k+1]))
        boxes.push(...records.subarray(k,k+7));
      return {header,records:boxes};
    });
    N.DATA={fullRegion:{...data,trees,roads,buildings,city:{...data.city,tiles:[]},horizon:{...data.horizon,tiles:[]}}};
    const b0=N.ride.solids.length,p0=N.ride.prisms.length;
    const region=N.buildSFRegion(new THREE.Group());
    const fineTerrain=region.group.children.filter(mesh=>mesh.name==='Golden Gate fine terrain');
    assert.ok(fineTerrain.length>0);
    assert.ok(fineTerrain.every(mesh=>mesh.geometry.index.count>0),'only draw fine terrain with dry triangles');
    const drawnBases=new Map();
    for(const mesh of region.group.children)if(mesh.name.startsWith('SFRegionBuildings:')) {
      const m=new THREE.Matrix4();
      for(let i=0;i<mesh.count;i++){
        mesh.getMatrixAt(i,m);
        const e=m.elements;
        drawnBases.set(`${e[12].toFixed(1)},${e[14].toFixed(1)}`,e[13]);
      }
    }
    const errors={paint:0,trunk:0,prism:0,building:0},counts={paint:0,trunk:0,prism:0,building:0};
    function check(kind,x,y,z){
      if(!local(x,z))return;
      counts[kind]++;
      errors[kind]=Math.max(errors[kind],Math.abs(y-N.sfDestinationFloorAt(x,z)));
    }
    for(const mesh of region.group.children) {
      if(mesh.name.startsWith('SFRegionTrees:')) {
        const a=mesh.geometry.attributes.aFarPos.array;
        for(let i=0;i<a.length;i+=4)check('trunk',a[i],a[i+1],a[i+2]);
      }
      if(mesh.name.startsWith('SFRegionRoadPaint:')) {
        const a=mesh.geometry.attributes.position.array;
        for(let i=0;i<a.length;i+=9) {
          const x=(a[i]+a[i+3]+a[i+6])/3,z=(a[i+2]+a[i+5]+a[i+8])/3;
          const m=data.manifest.mask,ix=Math.floor((x-m.originX)/4),iz=Math.floor((z-m.originZ)/4);
          if(data.mask[iz*m.w+ix]===1)check('paint',x,(a[i+1]+a[i+4]+a[i+7])/3,z);
        }
      }
    }
    for(const p of N.ride.prisms.slice(p0)){
      const x=p.outer.reduce((s,v)=>s+v.x,0)/p.outer.length,z=p.outer.reduce((s,v)=>s+v.z,0)/p.outer.length;
      check('prism',x,p.minY,z);
    }
    for(const b of N.ride.solids.slice(b0)) {
      const {x,z}=b.centre,c=Math.cos(b.rotationY),s=Math.sin(b.rotationY);
      assert.ok(Math.abs(drawnBases.get(`${x.toFixed(1)},${z.toFixed(1)}`)-(b.centre.y-b.halfExtents.y))<.001,
        `drawn and physical building base at ${x}, ${z}`);
      const feet=[[x,z]];
      for(const u of [-b.halfExtents.x,b.halfExtents.x])for(const v of [-b.halfExtents.z,b.halfExtents.z])feet.push([x+u*c+v*s,z-u*s+v*c]);
      const lowest=feet.filter(([X,Z])=>local(X,Z)).sort((a,b)=>N.sfDestinationFloorAt(...a)-N.sfDestinationFloorAt(...b))[0];
      check('building',lowest[0],b.centre.y-b.halfExtents.y,lowest[1]);
    }
    t.diagnostic(JSON.stringify({counts,errors}));
    for(const kind of Object.keys(errors))assert.ok(counts[kind]>0&&errors[kind]<.04,`${kind} grounding error ${errors[kind]} m`);
  });
  for(const [id,p] of Object.entries(N.goldenGateArrivals)) {
    assert.ok(N.ride.tops.some(t=>t.source?.startsWith('golden-gate:visitor-paving:') &&
      inside(t.poly,p.x,p.z) && Math.abs(height(t,p.x,p.z)-p.y)<.01),id);
    assert.ok(!N.ride.solids.some(b=>boxContains(b,[p.x,p.y+1,p.z])),id);
  }
  for(const [name,x,z] of [['toll apron',-6524,-2101],['seawall parking',-6556.5,-2416],
    ['curved viewing terrace',-6851.5,-4849.4]]) {
    const y=sites.find(site=>site.id===`golden-gate-${name==='toll apron'?'presidio':name==='seawall parking'?'marine-drive':'vista-point'}`).heightAt(x,z);
    assert.ok(N.ride.tops.some(t=>t.source?.startsWith('golden-gate:visitor-paving:')&&inside(t.poly,x,z)
      &&Math.abs(height(t,x,z)-y)<.01),`${name} has registered terrain-fitted paving`);
  }
  for(const p of [route.south,route.north]) {
    const floor=N.sfDestinationFloorAt(p[0],p[2]);
    assert.ok(floor>N.Terrain.waterLevel+.05,'endpoint has committed dry DEM coverage');
    assert.ok(p[1]>=floor+.049&&p[1]-floor<1,'short tangent-matched seam stays above the committed land profile');
  }
  let maxStep=0;
  for(let i=1;i<route.stations.length;i++) {
    const a=route.stations[i-1],b=route.stations[i];maxStep=Math.max(maxStep,Math.abs(b[1]-a[1]));
    const p=a.map((v,k)=>(v+b[k])/2);
    assert.ok(N.ride.tops.some(s=>inside(s.poly,p[0],p[2])&&Math.abs(height(s,p[0],p[2])-p[1])<.1));
  }
  t.diagnostic(JSON.stringify({south:route.south,north:route.north,stations:route.stations.length,
    maxStationRise:maxStep,tops:N.ride.tops.length,boxes:N.ride.solids.length,prisms:N.ride.prisms.length}));
  const {SfTerrainSampler}=await import('../js/sf-terrain-sampler.js');
  const sampler=new SfTerrainSampler({city:N,colliders:r.colliders});
  const {F,road,t0,t1}=N.testBridge;
  await t.test('steered rider envelopes at four landing mouths and four tower bypasses',()=>{
    for(const side of [-1,1]) {
      const sweep=(label,start,end,offset,halfWidth)=>{
        for(let t=start;t<=end;t+=.25) {
          const s=side*offset(t),p=F.at(t,s,road(t,s));
          const q=F.at(t+.25,side*offset(t+.25),0);
          const heading=Math.atan2(q[0]-p[0],q[2]-p[2]);
          // Sweep overlapping 1 m rider hulls across a 3 m opening. Each
          // samples its own floor on the crossfall, just as the controller does.
          for(let d=.5-halfWidth;d<=halfWidth-.5;d+=.5) {
            const x=p[0]+d*Math.cos(heading),z=p[2]-d*Math.sin(heading);
            const g=sampler.sampleGround(x,z,{normal:{}},p[1]+.6);
            const floorPlane={x,y:g.height,z,dx:-g.normal.x/g.normal.y,dz:-g.normal.z/g.normal.y};
            assert.ok(sampler.isVolumeClear({x,z,headingY:heading,halfWidthMetres:.5,halfLengthMetres:.55,
              floorPlane,floorY:g.height,minY:g.height+.24,maxY:g.height+1.8}),`${label}, side ${side}, station ${t}, offset ${d}: ${x},${z}`);
          }
        }
      };
      for(const edge of [t0,t1]) {
        const direction=edge===t0?1:-1;
        const offset=t=>{
          const u=Math.min(1,Math.max(0,((t-edge)*direction+5)/30));
          return 8+3.55*u*u*(3-2*u);
        };
        sweep('landing',edge-15,edge+15,offset,1.5);
      }
      for(const tower of [0,N.testBridge.L]) {
        const offset=t=>{
          const u=Math.min(1,Math.max(0,(43-Math.abs(t-tower))/30));
          return 11.55+9*u*u*(3-2*u);
        };
        sweep('tower bypass',tower-50,tower+50,offset,.5);
      }
    }
  });
  // Wheel positions from the 12 m/s west landing replay, including the
  // narrow crack in the first attempt at a separately meshed flare.
  for(const [x,z] of [[-6574.348,-2151.467],[-6574.172,-2151.642],[-6574.299,-2151.100]]) {
    const station=F.t([x,z]),centre=F.at(station,0,0);
    const expected=road(station,(x-centre[0])*F.sx+(z-centre[2])*F.sz);
    const floor=sampler.sampleGround(x,z,{normal:{}},expected+.25);
    assert.ok(Math.abs(floor.height-expected)<.10,`west landing at ${x}, ${z}: wheel ${floor.height}, deck ${expected}`);
  }
  for(const [x,z] of [[-6574.1,-2151.7],[-6574.2,-2152.9]]) {
    const near=N.ride.solids.filter(b=>{
      const dx=x-b.centre.x,dz=z-b.centre.z,c=Math.cos(b.rotationY),s=Math.sin(b.rotationY);
      return Math.hypot(Math.max(0,Math.abs(dx*c-dz*s)-b.halfExtents.x),
        Math.max(0,Math.abs(dx*s+dz*c)-b.halfExtents.z))<=1.5;
    });
    t.diagnostic(JSON.stringify({x,z,station:F.t([x,z])-t0,lateral:F.s([x,z]),near:near.map(b=>[b.source,b.centre,b.halfExtents])}));
  }
  // Owner regression: the old centreline passed while -5 m south had a 59 cm lip.
  // Check the full usable width, both deck seams and the outer land-access ends.
  let maximumJump=0;
  for(const edge of [t0,t1]) for(const lateral of [-12,-10,-8,-5,0,5,8,10,12]) {
    const dir=edge===t0?-1:1;
    for(const seam of [edge,edge+dir*40]) {
      let previous;
      for(let k=-20;k<=20;k++) {
        const station=seam+k*.05,p=F.at(station,lateral,road(station,lateral));
        const g=sampler.sampleGround(p[0],p[2],{normal:{}},p[1]+.3);
        assert.ok(!g.water&&!g.offCourse,`dry full-width seam ${edge}/${lateral}/${k}`);
        if(previous) {
          const jump=Math.abs(g.height-previous.height);maximumJump=Math.max(maximumJump,jump);
          assert.ok(jump<.075,`wheel-safe seam ${edge}/${lateral}/${k}: ${jump}`);
        }
        previous=g;
      }
    }
    const p=F.at(edge,lateral,road(edge,lateral));
    assert.ok(p[1]>=N.sfDestinationFloorAt(p[0],p[2])+.049&&p[1]-N.sfDestinationFloorAt(p[0],p[2])<1.5,
      'bounded full-width vertical seam fit stays above actual terrain');
  }
  t.diagnostic(`Full-width original/outer seam maximum 5 cm increment rise: ${maximumJump}`);
  // Native WebGL2 failure reconstruction: matching heights had hidden a -61% to +1%
  // grade kink. Use the last noncrashed sample, before its held right input turns the
  // forward wheel sweep into a neighbouring slab strip. Reset reconstructs pose/speed,
  // not the browser's hidden lean/control history; no external QA artifacts are needed.
  const {EucController}=await import('../js/euc/simulation/EucController.js');
  const recorded={position:{x:-6923.344268542236,y:70.78340039764556,z:-4840.694279207912},
    headingY:0.026786079857856332,speed:4.715868626894739};
  const actions=steer=>({throttle:0,steer,crouch:false,hop:false,hopHeld:false,swing:false,
    reset:false,cameraCycle:false,pause:false,muteAudio:false});
  const replayController=(terrain,position)=>{
    const spawn={position,headingY:recorded.headingY};
    const controller=new EucController(terrain,{spawn});
    assert.ok(controller.reset(spawn,recorded.speed),'recorded seam replay placement admitted');
    controller.invulnerableTimer=0;
    return controller;
  };
  // Easing raises this surface: preserve the exact recorded XZ/heading/speed while
  // placing on the new facet, rather than starting below the repaired road.
  const spawn={...recorded.position};
  spawn.y=sampler.sampleGround(spawn.x,spawn.z,{normal:{}},road(t1,5)).height;
  for(const steer of [-1,0,1]) {
    const controller=replayController(sampler,spawn);
    for(let i=0;i<120;i++) {
      controller.step(1/120,actions(steer));
      assert.ok(!controller.snapshot().crashed,`Marin native seam replay steer ${steer}, tick ${i}`);
    }
  }
  // Negative control: reconstruct only the pre-easing profile in a separate VM/city.
  // Reuse decoded regional arrays read-only, but own the Terrain and ride registries;
  // never replace or append to the current fixture's geometry or sampler indexes.
  const before=context({Addons:{mergeGeometries}});
  for(const f of ['sf-geodata','sf-places','city-config','sf-destinations','terrain','sf-ride-geometry'])before.load(f);
  before.N.Terrain.load(header,new Uint16Array(bin.buffer.slice(bin.byteOffset+8+n,bin.byteOffset+bin.length)));
  before.load('region');before.N.DATA={fullRegion:data};before.N.installRegionTerrain(data);before.load('landmarks');
  const bridgeSource=source('js/sf-bridges.js');
  const easing=/    const road = \(t,s=0\) => \{[\s\S]*?\n    \};(?=\n    trussDeck\(P, D, F, tEndS)/g;
  const sections=[...bridgeSource.matchAll(easing)];
  assert.equal(sections.length,1,'negative fixture must replace exactly the shared road easing');
  assert.ok(sections[0][0].includes('a=edge-4,b=edge+4')&&sections[0][0].includes('fittedRoad'),
    'negative fixture targets the eight-metre fit, not another road function');
  vm.runInContext(bridgeSource.replace(easing,'    const road = fittedRoad;'),before.c);
  const oldBridge=before.N.buildSFBridges(new THREE.Group());
  const oldSampler=new SfTerrainSampler({city:before.N,colliders:oldBridge.colliders});
  const oldGround=oldSampler.sampleGround(recorded.position.x,recorded.position.z,{normal:{}},recorded.position.y);
  assert.equal(oldGround.support?.source,'bridge:golden-gate-road-access');
  assert.ok(Math.abs(oldGround.height-recorded.position.y)<1e-8,'pre-easing facet reproduces recorded height');
  const control=replayController(oldSampler,recorded.position);
  control.step(1/120,actions(1));
  const failed=control.snapshot();
  assert.ok(failed.crashed&&failed.blocked,'without easing the recorded right input fails on the first native step');
  assert.equal(failed.crashCause,'obstacle');
  assert.ok(failed.collisionImpact>control.tuning.obstacleCrashSpeed,'negative control reproduces a crash-speed solid hit');
  t.diagnostic('Exact precrash replay: eased -1/0/+1 steering each clears 120 ticks; no-easing control crashes on tick 1.');
});

test('a fully clipped far road paint cell submits no mesh',()=>{
  const Terrain={originX:0,originZ:0,w:2,h:2,cell:2,patches:[]};
  const city={x0:40,z0:40,step:8,w:3,h:3,heights:new Float32Array(9).fill(2),tiles:[]};
  let clipped=0;
  const streets={graph:{walkBuildings:[]},registry:{
    seal(){},hasSites:true,near:()=>true,groundHeight:(x,z,base)=>base(x,z)
  },clipSitePaint(){clipped++;return [];}};
  const data={city,horizon:city,streets,buildStreetDrawing:()=>null,buildings:[],trees:[],
    roads:[40,42,56,42],mask:new Uint8Array(16),
    manifest:{mask:{originX:40,originZ:40,w:4,h:4},waterLevel:-10,ferries:[],cargo:[]}};
  const {N,load}=context({Terrain,DATA:{fullRegion:data},cityUniforms:{uInteriorGlow:TSL.uniform(0),uTime:TSL.uniform(0)}});
  load('region');
  const region=N.buildSFRegion(new THREE.Group());
  assert.equal(clipped,2);
  assert.ok(!region.group.children.some(o=>o.name.startsWith('SFRegionRoadPaint:')));
});

test('regional buildings use actual base/yaw/height; tree bodies have matching visible trunks and survive culling', () => {
  const Terrain={loaded:true,originX:0,originZ:0,w:3,h:3,cell:2,waterLevel:-10,heightAt:()=>2,
    patches:[{rect:true,x0:24,z0:24,nx:3,nz:3,step:2,h:new Float32Array(9).fill(2)}]};
  const C={x0:-16,z0:-16,x1:48,z1:48,step:8,w:9,h:9,heights:new Float32Array(81).fill(2),
    tiles:[{x:-16,z:-16,w:9,h:9,size:64}]};
  const data={city:C,horizon:{...C,tiles:[]},manifest:{mask:{originX:-16,originZ:-16,w:16,h:16},waterLevel:-10,ferries:[],cargo:[]},
    mask:new Uint8Array(256),roads:new Float32Array(),trees:new Float32Array([20,2,20,10]),
    buildings:[{header:{originX:0,originZ:0},records:new Int32Array([200,120,100,200,40,60,5000,100,100,100,200,40,60,5000])}]};
  const {N,c,load}=context({Terrain,DATA:{fullRegion:data},parkLawnAlbedo: () => TSL.vec3(.1), streetSkyResponse() {}, cityUniforms:{uInteriorGlow:TSL.uniform(1),uTime:TSL.uniform(0)}});
  load('sf-ride-geometry');
  vm.runInContext(source('js/region.js').replace('Object.assign(window.NYC,{loadSFRegion,',
    'Object.assign(window.NYC,{decodeBuildingTiles,loadSFRegion,'),c);
  // Exercise the production loader hook before either the fallback renderer or physics sees the tile.
  const raw=data.buildings[0];
  const files=new Map([['fixture',{header:raw.header,buf:raw.records.buffer,offset:0}]]);
  data.buildings=N.decodeBuildingTiles({buildings:{files:[{url:'fixture'}]}},files,[b=>b.sourceOrdinal===0]);
  const r=N.buildSFRegion(new THREE.Group()),b=N.ride.solids[0];
  const houses=r.group.children.find(m=>m.name.startsWith('SFRegionBuildings:'));
  assert.equal(houses.count,1);
  assert.ok(Math.abs(houses.geometry.attributes.bInfo.getW(0)-.274)<1e-6);
  assert.ok(Math.abs(houses.geometry.attributes.bTint.getX(0)-(.7**2.2))<1e-6);
  assert.equal(N.ride.solids.length,1);
  assert.deepEqual({...b.centre},{x:10,y:14.5,z:10});assert.deepEqual({...b.halfExtents},{x:2,y:5.5,z:3});assert.equal(b.rotationY,.5);
  const trunk=N.ride.prisms[0];assert.equal(trunk.minY,2);assert.equal(trunk.maxY,7);assert.equal(trunk.outer.length,8);
  // Far regional trees: instance data feeds the vertex shader; the trunk is a unit square prism (inscribed radius 1,
  // y 0..1) scaled to the physical prism's radius and at least its height, so it encloses the octagonal body.
  const drawn=r.group.children.find(m=>m.name.startsWith('SFRegionTrees:'));
  assert.deepEqual([...drawn.geometry.attributes.aFarPos.array],[20,2,20,10]);assert.equal(drawn.geometry.instanceCount,1);
  const unit=drawn.geometry.attributes.position.array,part=drawn.geometry.attributes.aFarPart.array;let trunkVerts=0;
  for(let i=0;i<part.length/2;i++)if(part[i*2]===0){trunkVerts++;assert.ok(Math.abs(Math.max(Math.abs(unit[i*3]),Math.abs(unit[i*3+2]))-1)<1e-6);assert.ok(unit[i*3+1]===0||unit[i*3+1]===1);}
  assert.equal(trunkVerts,8);
  const src=source('js/region.js');
  assert.ok(src.includes('const trunkR = max(h.mul(0.022), 0.08);')&&src.includes('g.y.mul(max(base.add(crownH.mul(0.3)), h.mul(0.5)))'),'drawn trunk radius/height follow the physical prism');
  const ground=r.group.children.find(m=>m.name==='SFRegionTerrain'),coarse=ground.geometry.index.count;
  r.update({position:{x:20000,z:20000}},0,{x:10,z:10});
  assert.equal(ground.geometry.index.count,coarse,'a tile touching the fine-patch seam stays at native resolution');
  const vertices=ground.geometry.attributes.position.array;
  assert.ok(vertices.some((x,i)=>i%3===0&&x===-8),'interior 8 m grid column, not the coarse 16 m grid');
  assert.equal(drawn.visible,false);assert.equal(N.ride.prisms.length,1,'culling never removes physical trunks');
  const pos=ground.geometry.attributes.position.array,idx=ground.geometry.index.array;
  for(let k=0;k<idx.length;k+=3){
    const x=(pos[idx[k]*3]+pos[idx[k+1]*3]+pos[idx[k+2]*3])/3,z=(pos[idx[k]*3+2]+pos[idx[k+1]*3+2]+pos[idx[k+2]*3+2])/3;
    assert.ok(!(x>0&&x<4&&z>0&&z<4),'regional drawing does not replace the 2 m core');
    assert.ok(!(x>24&&x<28&&z>24&&z<28),'regional drawing does not cover a finer landmark patch');
  }
});

test('core drawing stays on its physical 2 m diagonal around the rider with a remote camera', () => {
  const Terrain={loaded:true,originX:0,originZ:0,w:9,h:9,cell:2,waterLevel:-10,
    heights:Float32Array.from({length:81},(_,i)=>2+(i%9)*.5+Math.floor(i/9)*.2)};
  const {N,load}=context({Terrain,DATA:{groundMask:{header:{w:16,h:16},mask:new Uint8Array(256)}},
    createTerrainMaterial:()=>new THREE.MeshStandardNodeMaterial(),SHADOW_PROXY_LAYER:3});
  load('terrain-mesh');const mesh=N.buildTerrainMesh(new THREE.Group());
  mesh.update({x:20000,y:300,z:20000},0,{x:4,z:4});
  assert.equal(mesh.stats().lods[0],1);assert.equal(mesh.stats().lods[3],0);
  const geometry=mesh.group.children.find(m=>m.name==='TerrainTile').geometry;
  const pos=geometry.attributes.position.array,idx=geometry.index.array;
  const tri=Array.from(idx.slice(0,3)).map(k=>Array.from(pos.slice(k*3,k*3+3)));
  assert.deepEqual(tri.map(p=>[p[0],p[2]]),[[0,0],[0,2],[2,0]]);
  assert.ok(Math.abs(tri[2][1]-2.5)<1e-6,'real uphill profile retained');
});
