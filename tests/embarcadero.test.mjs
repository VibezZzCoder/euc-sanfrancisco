import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import * as THREE from '../vendor/three/build/three.webgpu.js';
import * as TSL from '../vendor/three/build/three.tsl.js';
import { pointInPolygon } from './helpers/sf-skateparks-world.mjs';
import { SfTerrainSampler } from '../js/sf-terrain-sampler.js';
import { EucController } from '../js/euc/simulation/EucController.js';
import { NEUTRAL_ACTIONS } from '../js/euc/input/actions.js';

const root = new URL('../', import.meta.url);
function binary(name, ArrayType) {
  const b = fs.readFileSync(new URL(`data/${name}-core.bin`, root));
  const len = b.readUInt32LE(4);
  return [JSON.parse(b.toString('utf8', 8, 8+len)),
    new ArrayType(b.buffer, b.byteOffset + 8 + len, (b.length - 8 - len) / ArrayType.BYTES_PER_ELEMENT)];
}
const N = { THREE, TSL, DATA:{}, cityUniforms:{uInteriorGlow:TSL.uniform(.5)} };
const context=vm.createContext(vm.constants.DONT_CONTEXTIFY);
Object.assign(context,{ window:{NYC:N}, console, document:{ createElement() {
  return {getContext:() => ({fillRect(){},fillText(){}})};
}}});
for (const f of ['sf-geodata','city-config','terrain','drape','world-collision','sf-ride-geometry','sf-waterfront-kit','sf-embarcadero']) {
  vm.runInContext(fs.readFileSync(new URL(`js/${f}.js`,root),'utf8'),context);
}
const [terrain, samples] = binary('terrain', Uint16Array);
N.Terrain.load(terrain,samples);
const E=N.SFEmbarcadero, kit=N.SFWaterfrontKit;
test('the South Beach extension starts on all four Pier 28 ramp vertices and registers every paving face', () => {
  vm.runInContext(fs.readFileSync(new URL('js/sf-south-beach.js',root),'utf8'),context);
  const [header,data]=binary('buildings',Float32Array);
  N.DATA.buildings={header,table:data,verts:data.subarray(header.tableFloats)};
  N.createParkLawnMaterial=()=>new THREE.MeshStandardNodeMaterial();
  vm.runInContext(fs.readFileSync(new URL('js/sf-ballpark.js',root),'utf8'),context);
  const seam=[[1277.8530785,3.65044695,172.68498635],[1278.10272055,3.66356252,172.69836003],
    [1280,3.74534126,172.8],[1282.14692148,3.78029727,172.91501365]].map(p=>p.map(Math.fround));
  for (const light of [false,true]) {
    N.DATA.lightTerrain=light;
    const group=new THREE.Group(), registered=[], add=N.RideGeometry.addTriangles;
    const firstBox=N.ride.solids.length,firstPrism=N.ride.prisms.length,firstTop=N.ride.tops.length;
    N.RideGeometry.addTriangles=(pos,...args)=>{registered.push(pos);return add(pos,...args);};
    try { N.SFSouthBeach.build(group,[]); } finally { N.RideGeometry.addTriangles=add; }
    const floors=group.children.filter(m=>m.name.startsWith('South Beach floor:'));
    const first=floors[0].geometry.attributes.position.array;
    for(const [x,y,z] of seam) assert.ok(first.some((v,i)=>i<54 && i%3===0 && v===x && first[i+1]===y && first[i+2]===z));
    let previous=seam;
    for(const mesh of floors.filter(m=>m.name==='South Beach floor: promenade')) {
      const pos=mesh.geometry.attributes.position.array;
      // Each station emits three strips, with triangles ABC and ACD.
      // Carry the previous four end vertices across mesh boundaries too.
      for(let i=0;i<pos.length;i+=54) {
        const vertex=offset=>Array.from(pos.subarray(i+offset,i+offset+3));
        assert.deepEqual([0,18,36,51].map(vertex),previous);
        previous=[3,21,39,42].map(vertex);
      }
    }
    assert.deepEqual([previous[2][0],previous[2][2]],[1268,1148]);
    const cove=group.getObjectByName('McCovey Cove public walk').geometry.attributes.position.array;
    assert.deepEqual([0,18,36,51].map(i=>Array.from(cove.slice(i,i+3))),previous,'unchanged four-vertex cove seam');
    assert.ok(registered.some(arr=>arr.length===cove.length && arr.every((v,i)=>v===cove[i])));
    const hulls=group.children.filter(m=>m.isInstancedMesh && /Cabin cruisers|Moored sailing yachts/.test(m.name));
    assert.equal(hulls.length,4);assert.ok(hulls.reduce((n,m)=>n+m.count,0)>25);
    for(const mesh of floors) {
      const drawn=mesh.geometry.attributes.position.array;
      assert.ok(registered.some(arr=>arr.length===drawn.length && arr.every((v,i)=>v===drawn[i])),mesh.name);
      for(let i=0;i<drawn.length;i+=9) {
        const dx=drawn[i+3]-drawn[i],dz=drawn[i+5]-drawn[i+2],ex=drawn[i+6]-drawn[i],ez=drawn[i+8]-drawn[i+2];
        const area=dz*ex-dx*ez;
        assert.ok(area>0,`downward or collapsed floor: ${mesh.name}`);
        const dy=drawn[i+4]-drawn[i+1],ey=drawn[i+7]-drawn[i+1];
        if(!mesh.name.includes('roof'))assert.ok(Math.hypot(dy*ez-ey*dz,ey*dx-dy*ex)/area<=.08,mesh.name);
        for(const [u,v] of [[0,0],[1,0],[0,1],[.333,.333]]) {
          const x=drawn[i]+u*dx+v*ex,z=drawn[i+2]+u*dz+v*ez,y=drawn[i+1]+u*dy+v*ey;
          assert.ok(y>=N.Terrain.groundAt(x,z)-.002,`buried ${mesh.name} at ${x},${z}`);
        }
      }
    }
    assert.ok(floors.length>=6);
    const sites=[];
    N.SFSouthBeach.plant(sites);
    for(const box of N.ride.solids.slice(firstBox))sites.push(...N.RideGeometry.boxPoly(box.centre,box.halfExtents,box.rotationY));
    for(const prism of N.ride.prisms.slice(firstPrism))sites.push(...prism.outer);
    const verifyClearance=(flat,halfWidth)=>{
      for(let i=2;i<flat.length;i+=2) {
        const x=flat[i-2],z=flat[i-1],dx=flat[i]-x,dz=flat[i+1]-z;
        if(Math.max(x,x+dx)<1150 || Math.min(x,x+dx)>1580 ||
            Math.max(z,z+dz)<150 || Math.min(z,z+dz)>1170 || dx*dx+dz*dz<.001)continue;
        for(const p of sites) {
          const u=Math.max(0,Math.min(1,((p.x-x)*dx+(p.z-z)*dz)/(dx*dx+dz*dz)));
          assert.ok(Math.hypot(p.x-x-u*dx,p.z-z-u*dz)>halfWidth,`fixture in traffic at ${p.x},${p.z}`);
        }
      }
    };
    const graph=N.GEO.roadGraph;
    for(const [a,b,,width,,,inner,flags] of graph.links) {
      if(flags&(1|4|8|16))continue;
      verifyClearance([...graph.nodes.slice(2*a,2*a+2),...inner,...graph.nodes.slice(2*b,2*b+2)],width/2);
    }
    for(const rail of N.GEO.rail)verifyClearance(rail.pts,1.65);
    const sampler=new SfTerrainSampler({city:N});
    for(const [x,z,low] of [[1255,900.5,4],[1271,900.5,1]]) {
      assert.equal(sampler.findPlacementTarget({x,z,referenceY:low}),null,'no standing room under marina head');
      assert.ok(Math.abs(sampler.findPlacementTarget({x,z,referenceY:6}).y-4.84)<.001);
    }
    let y=4.84;
    for(let x=1255;x<1344;x+=.025) {
      const ground=sampler.sampleGround(x,900.5,{normal:{}},y);
      assert.ok(!ground.water && Math.abs(ground.height-y)<.012,`gangway support at ${x}`);
      y=ground.height;
    }
    for(const [x,z,bankY] of [[1277,894,4.84],[1340,927,4.84],[1435,815,4.28]]) {
      const target=sampler.findRecoveryTarget({fallen:{x,z,y:-2.3},safePoints:[]});
      assert.ok(target && Math.abs(target.y-bankY)<.001,'water returns to checked fixed quay');
    }
    const spawn={position:{x:1446,y:N.Terrain.waterLevel+.86,z:921.4},headingY:Math.PI/2};
    const rider=new EucController(sampler,{spawn});
    assert.ok(rider.reset(spawn,4));
    const serial=rider.placementSerial, actions={...NEUTRAL_ACTIONS,throttle:.5};
    let enteredWater=false;
    for(let tick=0;tick<1200 && rider.placementSerial===serial;tick++) {
      rider.step(1/120,actions);
      const p=rider.snapshot().position;
      enteredWater ||= sampler.needsWaterRecovery(p.x,p.z,p.y);
    }
    const landed=rider.snapshot();
    assert.ok(enteredWater && rider.placementSerial===serial+1);
    assert.ok(landed.position.x>1440 && landed.position.x<1459 && Math.abs(landed.position.y-4.28)<.001,
      'riding off the eastern marina float returns to the top of Pier 40');
    assert.equal(landed.speed,0);
    N.ride.solids.length=firstBox;
    N.ride.prisms.length=firstPrism;
    N.ride.tops.length=firstTop;
  }
  delete N.DATA.lightTerrain;
});
const polygonArea = ring => Math.abs(ring.reduce((a,p,i) => {
  const q=ring[(i+1)%ring.length];
  return a+p.x*q.z-q.x*p.z;
},0))/2;

test('surveyed pier roofs tile their exact building outline with the same triangles used for support', () => {
  const [h,data]=binary('buildings',Float32Array), verts=data.subarray(h.tableFloats);
  for (const id of E.buildings.keys()) {
    const [base,roof,,start,count,, ,masses]=data.subarray(id*h.fields.length);
    assert.ok(masses>0, `navigation excluded the original OBB for ${id}`);
    const pts=Array.from({length:count},(_,i)=>({x:verts[2*(start+i)],z:verts[2*(start+i)+1]}));
    const colliders=[], group=new THREE.Group(), initial=N.ride.tops.length;
    E.shed(group,E.material(),id,pts,base,roof,colliders,{});
    assert.equal(colliders.length,id===7347?3:1); assert.ok(colliders.at(-1).polygon.length >= pts.filter((p,i)=>kit.edge(p,pts[(i+1)%pts.length])).length);
    const tops=N.ride.tops.slice(initial);
    // Roof facets are registered before portal mouldings, and only those may slope.
    const roofTops=tops.filter(t=>t.plane);
    const area=roofTops.reduce((acc,t)=>acc+polygonArea(t.poly),0);
    assert.ok(Math.abs(area-polygonArea(pts)) < .06, `${id}: supported ${area}, footprint ${polygonArea(pts)}`);
    const geo=group.children.at(-1).geometry, pos=geo.attributes.position;
    const night=geo.getAttribute('facadeNight');
    assert.equal(night.count,pos.count);
    assert.equal(night.array.BYTES_PER_ELEMENT,4);
    if (id === 5604) {
      assert.ok(night.array.includes(1), 'Pier 9 masonry receives a lamp wash');
      assert.ok(night.array.some(value => value >= 50/255 && value < 100/255), 'Pier 9 has lit bays');
    }
    for (const t of roofTops) {
      assert.ok(t.top<roof+1.2 && t.top>roof-1.2, `survey height ${id}`);
    }
    assert.ok(pos.count>count*3 && pos.array.every(Number.isFinite));
  }
  assert.equal(E.buildings.size,21);
});

test('both tiers have supported promenade paving; only full builds its lamp glazing', () => {
  for (const light of [false,true]) {
    N.DATA.lightTerrain = light;
    const group = new THREE.Group(), initial = N.ride.tops.length;
    E.promenade(group, []);
    const paving=group.children.filter(m=>m.name==='Embarcadero boulevard paving');
    const head=paving[0].geometry.attributes.position.array;
    assert.deepEqual([0,3,21,39].map(i=>Array.from(head.slice(i,i+3))),[
      [1277.8530785,3.65044695,172.68498635],[1278.10272055,3.66356252,172.69836003],
      [1280,3.74534126,172.8],[1282.14692148,3.78029727,172.91501365]
    ].map(p=>p.map(Math.fround)), 'Pier 28 waterside extension seam');
    // The last quad of each of the three paving bands meets Wharf geometry
    // built on another branch. These Float32 positions come from 40c98b8.
    const fixed=[[-387.31851797439407,3.347524037020338,-2049.7065583885856],
      [-387.2000856517901,3.34743314682241,-2049.9267260178194],
      [-386.3,3.3807210779190022,-2051.6],[-385.28148202560595,3.42977284407396,-2053.4934416114143]];
    const surfaces=group.children.filter(m=>m.name==='Embarcadero boulevard paving');
    const hits=[];
    for(const mesh of surfaces){
      const arr=mesh.geometry.attributes.position.array;
      for(let i=0;i+54<=arr.length;i+=3){
        if(Math.abs(arr[i+24]+386.3)>.001||Math.abs(arr[i+26]+2051.6)>.001)continue;
        const row=[15,6,24,42].map(j=>Array.from(arr.slice(i+j,i+j+3)));
        if(Math.abs(row[0][0]-fixed[0][0])<.001)hits.push(row);
      }
    }
    assert.equal(hits.length,1);const [edge]=hits;
    assert.deepEqual(edge,fixed.map(p=>p.map(Math.fround)), 'Pier 35 seam positions and order');
    const tops = N.ride.tops.slice(initial).filter(t => t.shore);
    assert.ok(tops.length > 100);
    assert.ok(group.children.some(m => m.name.includes('glazing')) === !light);
    for (const mesh of group.children) {
      assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
    }
  }
  delete N.DATA.lightTerrain;
});

test('all twelve mapped decks have clockwise edges and a dry full-width landing', () => {
  const piers=N.WATERFRONT_PIERS.filter(p=>E.landings.has(Math.round(p.cx)));
  assert.equal(piers.length,12);
  for (const p of piers) {
    const key=Math.round(p.cx), [i,fraction,run]=E.landings.get(key), ring=p.ring;
    for (let j=0;j<ring.length;j++) {
      const a=ring[j], b=ring[(j+1)%ring.length], e=kit.edge(a,b);
      assert.ok(Math.hypot(e.at(e.length,0)[0]-b.x,e.at(e.length,0)[2]-b.z)<1e-8);
    }
    const f=kit.edge(ring[i],ring[(i+1)%ring.length]);
    const width=key===577 ? f.length : Math.min(4.2,f.length*.44);
    const group=new THREE.Group(), init=N.ride.tops.length;
    E.dressPier(group,E.pierResources(),p,4);
    const surface=N.ride.tops.slice(init).filter(t=>t.shore);
    assert.ok(surface.length>0);
    for (let j=0;j<=48;j++) {
      const at=f.length*fraction+(width-.004)*(j/48-.5);
      const [x,,z]=f.at(at,0,run-.002), land=N.Terrain.groundAt(x,z)+(N.blockAt(x,z)?N.CURB_H:0);
      assert.ok(land>N.Terrain.waterLevel+.5, `${key}: wet approach at ${j}`);
      const tile = surface.find(t=>pointInPolygon(t.poly,{x,z}));
      assert.ok(tile, `${key}: missing approach at ${j}`);
      const q=tile.plane, y=q?q.y+(x-q.x)*q.dx+(z-q.z)*q.dz:tile.top;
      assert.ok(Math.abs(y-land)<.06, `${key}: join ${j} (${y-land}m)`);
    }
  }
});

// Use the whole core table: unmapped neighbours are exactly where the earlier
// site-only fixture missed occluders. Reject by bounds before testing a ring.
const [buildingHeader,records]=binary('buildings',Float32Array);
const outlines=[];
for(let id=0;id<buildingHeader.count;id++) {
  const row=id*buildingHeader.fields.length, start=buildingHeader.tableFloats+2*records[row+3];
  const poly=Array.from({length:records[row+4]},(_,k)=>({x:records[start+2*k],z:records[start+2*k+1]}));
  const xs=poly.map(p=>p.x),zs=poly.map(p=>p.z);
  outlines.push({id,poly,minX:Math.min(...xs),maxX:Math.max(...xs),minZ:Math.min(...zs),maxZ:Math.max(...zs)});
}
function nearby(x,z,r) {
  return outlines.filter(b=>!E.deckBuildings.has(b.id)&&b.minX<=x+r&&b.maxX>=x-r&&b.minZ<=z+r&&b.maxZ>=z-r);
}
function basesAt(list,x,z) {
  return list.filter(b=>x>=b.minX&&x<=b.maxX&&z>=b.minZ&&z<=b.maxZ&&pointInPolygon(b.poly,{x,z}));
}
// Existing kerb islands are triangulated, so their interpolated heights
// can differ from DEM + kerb at the same sample. Query the real triangles.
const drapedBlocks=new Map();
function oldGround(x,z) {
  let high=N.Terrain.groundAt(x,z);
  const block=N.blockAt(x,z);
  if(!block)return high;
  if(!drapedBlocks.has(block)) {
    const out={pos:[],nrm:[],idx:[]},grid=new Map();
    N.Drape.polygon(N.Drape.densify(block.poly,2),(x,z)=>N.Terrain.groundAt(x,z),
      (x,z,o)=>N.Terrain.normalAt(x,z,o),N.CURB_H+(block.park>.5&&!block.median?.012:0),out);
    for(let i=0;i<out.idx.length;i+=3) {
      const vertices=out.idx.slice(i,i+3).map(k=>out.pos.slice(k*3,k*3+3).map(Math.fround));
      const xs=vertices.map(p=>p[0]),zs=vertices.map(p=>p[2]);
      for(let a=Math.floor(Math.min(...xs)/4);a<=Math.floor(Math.max(...xs)/4);a++)
        for(let b=Math.floor(Math.min(...zs)/4);b<=Math.floor(Math.max(...zs)/4);b++) {
          const key=a*10000+b;
          if(!grid.has(key))grid.set(key,[]);
          grid.get(key).push(vertices);
        }
    }
    drapedBlocks.set(block,grid);
  }
  for(const [a,b,c] of drapedBlocks.get(block).get(Math.floor(x/4)*10000+Math.floor(z/4))??[]) {
    const dx=b[0]-a[0],dz=b[2]-a[2],ex=c[0]-a[0],ez=c[2]-a[2],det=dx*ez-dz*ex;
    if(Math.abs(det)<1e-10)continue;
    const u=((x-a[0])*ez-(z-a[2])*ex)/det,v=(dx*(z-a[2])-dz*(x-a[0]))/det;
    if(u>=0&&v>=0&&u+v<=1)high=Math.max(high,a[1]+u*(b[1]-a[1])+v*(c[1]-a[1]));
  }
  return high;
}
function surveyDecks() {
  const rows=[];
  for(const p of N.WATERFRONT_PIERS) {
    const key=Math.round(p.cx),def=E.landings.get(key);
    if(!def) continue;
    const [i,frac,run]=def, f=kit.edge(p.ring[i],p.ring[(i+1)%p.ring.length]);
    const top=E.deckHeight?E.deckHeight(p):Math.max(N.Terrain.waterLevel+.94,...p.ring.map(v=>N.Terrain.groundAt(v.x,v.z)+.1));
    const start=N.ride.tops.length;
    E.dressPier(new THREE.Group(),E.pierResources(),p,top);
    const floors=[{poly:p.ring,top},...N.ride.tops.slice(start).filter(t=>t.shore)];
    const hits=new Set(),local=nearby(p.cx,p.cz,350);let clearance=Infinity,worst;
    for(const t of floors) {
      const xs=t.poly.map(v=>v.x),zs=t.poly.map(v=>v.z);
      const xmin=Math.min(...xs),xmax=Math.max(...xs),zmin=Math.min(...zs),zmax=Math.max(...zs);
      const sample=(x,z)=>{
        const q=t.plane,y=q?q.y+(x-q.x)*q.dx+(z-q.z)*q.dz:t.top;
        const d=y-oldGround(x,z); if(d<clearance){clearance=d;worst=[x,z,t.poly===p.ring?"slab":"ramp"];}
        for(const b of basesAt(local,x,z)) hits.add(b.id);
      };
      for(const v of t.poly) sample(v.x,v.z);
      for(let x=xmin;x<=xmax;x+=.25) for(let z=zmin;z<=zmax;z+=.25) if(pointInPolygon(t.poly,{x,z})) sample(x,z);
    }
    const half=key===577?f.length/2:Math.min(2.1,f.length*.22);
    for(let u=0;u<=5;u+=.25) for(let v=-half;v<=half;v+=.25) {
      const [x,,z]=f.at(frac*f.length+v,0,run+u);
      for(const b of basesAt(local,x,z)) hits.add(b.id);
    }
    rows.push({key,worst,clearance:+clearance.toFixed(4),hits:[...hits]});
  }
  return rows;
}
const surveyed=surveyDecks();
test('the lower end of each gangway reaches its slab without a steep lip',()=>{
  for(const p of N.WATERFRONT_PIERS) {
    const key=Math.round(p.cx),def=E.landings.get(key);
    if(!def)continue;
    const [i,fraction,run]=def,f=kit.edge(p.ring[i],p.ring[(i+1)%p.ring.length]);
    const width=key===577?f.length:Math.min(4.2,f.length*.44);
    const floor=(x,z)=>N.Terrain.groundAt(x,z)+(N.blockAt(x,z)?N.CURB_H:0);
    const profile=kit.landingProfile(f,fraction,run,width,floor);
    assert.ok(E.deckHeight(p)>=profile.bank[1]-.22*profile.ds-.001,`steep slab lip at ${key}`);
  }
});
test('all deck and approach facets clear old ground at quarter-metre spacing',()=>{
  assert.deepEqual(surveyed.filter(row=>row.clearance<-.001),[]);
});
test('decks, approaches and the five-metre sidewalk run-in clear every building footprint',()=>{
  assert.deepEqual(surveyed.filter(row=>row.hits.length),[]);
});
test('public promenade, plaza and platform clear the draped old city and all building rings',()=>{
  const start=N.ride.tops.length;
  E.promenade(new THREE.Group(),[]);
  const local=nearby(470,-940,1270);
  for(const top of N.ride.tops.slice(start)) {
    // Only addTriangles registers the paving; furniture has side solids.
    if(top.poly.length!==3)continue;
    const [a,b,c]=top.poly;
    const n=Math.ceil(Math.max(Math.hypot(b.x-a.x,b.z-a.z),Math.hypot(c.x-a.x,c.z-a.z))/.25);
    const minX=Math.min(a.x,b.x,c.x),maxX=Math.max(a.x,b.x,c.x);
    const minZ=Math.min(a.z,b.z,c.z),maxZ=Math.max(a.z,b.z,c.z);
    const localRings=local.filter(r=>r.minX<=maxX && r.maxX>=minX && r.minZ<=maxZ && r.maxZ>=minZ);
    const q=top.plane;
    for(let j=0;j<=n;j++)for(let k=0;k<=n-j;k++) {
      const x=a.x+(b.x-a.x)*j/n+(c.x-a.x)*k/n,z=a.z+(b.z-a.z)*j/n+(c.z-a.z)*k/n;
      const y=q?q.y+(x-q.x)*q.dx+(z-q.z)*q.dz:top.top;
      assert.ok(y>=oldGround(x,z)-.001,`old ground above paving at ${x}, ${z}`);
      assert.equal(basesAt(localRings,x,z).length,0,`paving in a building at ${x}, ${z}`);
    }
  }
});
test('every pier number and doorway has an unobstructed frontal and two oblique sightlines',()=>{
  const blocked=[];let signs=0;
  for(const [id] of E.buildings) {
    const group=new THREE.Group(),row=id*buildingHeader.fields.length;
    E.shed(group,E.material(),id,outlines[id].poly,records[row],records[row+1],[],{});
    for(const sign of group.children.filter(o=>o.name.endsWith(' inscription'))) {
      signs++; const {x,z}=sign.position,angle=sign.rotation.y;
      const local=nearby(x,z,40).filter(b=>b.id!==id);
      for(const side of [-28,0,28]) for(const depth of [0,-1]) {
        const seen=new Set();
        for(let i=0;i<=160;i++) {
          const t=i/160,u=side*t,v=depth+(19-depth)*t;
          for(const b of basesAt(local,x+Math.cos(angle)*u+Math.sin(angle)*v,z-Math.sin(angle)*u+Math.cos(angle)*v)) seen.add(b.id);
        }
        if(seen.size)blocked.push([sign.name,side,depth,...seen]);
      }
    }
  }
  assert.equal(signs,17);assert.deepEqual(blocked,[]);
});
