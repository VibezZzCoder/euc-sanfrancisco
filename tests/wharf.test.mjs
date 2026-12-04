import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import * as THREE from '../vendor/three/build/three.webgpu.js';
import * as TSL from '../vendor/three/build/three.tsl.js';
import { pointInPolygon } from './helpers/sf-skateparks-world.mjs';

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
  return {getContext:() => new Proxy({}, {get:()=>()=>{}})};
}}});
for (const f of ['sf-geodata','city-config','terrain','world-collision','sf-ride-geometry','sf-waterfront-kit','sf-embarcadero','sf-pier39','sf-wharf-boats','sf-wharf']) {
  vm.runInContext(fs.readFileSync(new URL(`js/${f}.js`,root),'utf8'),context);
}
const [terrain, samples] = binary('terrain', Uint16Array);
N.Terrain.load(terrain,samples);

const [hdr, records]=binary('buildings',Float32Array);
const verts=records.subarray(hdr.tableFloats);
function record(id){
  const [base,roof,,start,count]=records.subarray(id*hdr.fields.length);
  const ring=Array.from({length:count},(_,i)=>({x:verts[2*(start+i)],z:verts[2*(start+i)+1]}));
  return {base,roof,ring};
}
test('shops and roof sign supports stay on their surveyed building parcels',()=>{
  const pier=N.SFPier39;
  assert.equal(pier.shops.length,38);
  for(const [id,x,z,depth,side] of pier.shops){
    const f=pier.shopFrame(x,z,side),{ring}=record(id);
    for(let u=-5.9;u<=5.9;u+=.59)for(const w of [-depth/2,0,depth/2]){
      const [x,,z]=f.at(u,0,w);assert.ok(pointInPolygon(ring,{x,z}),`shop ${id} at ${x},${z}`);
    }
  }
  const a=-Math.atan(.16),{ring}=record(5966);
  for(const u of [-21,-10.5,0,10.5,21])for(const d of [.3,1.8]){
    const x=-1825+u*Math.cos(a)-d*Math.sin(a),z=-1943+u*Math.sin(a)+d*Math.cos(a);
    assert.ok(pointInPolygon(ring,{x,z}));
  }
});
test('both tiers build finite waterfront geometry, with district hulls and animals only on Full',()=>{
  for(const light of [true,false]){
    N.DATA.lightTerrain=light;
    const group=new THREE.Group(),resources=N.SFEmbarcadero.pierResources();
    N.SFPier39.build(group,resources);N.SFWharf.build(group,resources);
    for(const mesh of group.children)assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite),mesh.name);
    assert.equal(group.children.filter(m=>m.name==='Sea lion landing round').length,light?0:1);
    assert.equal(group.children.filter(m=>m.name.includes('historic ships hull')).length,light?0:2);
    const index=group.children.find(m=>m.name==='Pier 39 timber walk').geometry.attributes.position;
    for(let i=0;i<index.count;i++){
      const x=index.getX(i),z=index.getZ(i);if(z!==-2178)continue;
      assert.ok(Math.abs(index.getY(i)-N.Terrain.groundAt(x,z)-(N.blockAt(x,z)?N.CURB_H:0)-.035)<.003);
    }
  }
});
test('factory and museum masses register the actual outline and lidar roof; Hyde landing reaches dry ground across its width',()=>{
  const group=new THREE.Group(),resources=N.SFEmbarcadero.pierResources();
  for(const id of [5966,6000,6289,6506,4660,5762,6588,5845]){
    const {base,roof,ring}=record(id),colliders=[];
    N.SFWharf.facade(group,resources.mat,id,ring,base,roof,colliders,{});
    assert.equal(colliders[0].polygon,ring);assert.equal(colliders[0].maxY,roof);
  }
  const p=N.WATERFRONT_PIERS.find(p=>p.name==='Hyde Street Pier'),initial=N.ride.tops.length;
  const top=N.SFWharf.hydeDeckLevel(p);
  N.SFWharf.hydeLanding(group,resources,p,top);
  const f=N.SFWaterfrontKit.edge(p.ring[16],p.ring[17]),tops=N.ride.tops.slice(initial).filter(t=>t.shore);
  for(let i=0;i<=48;i++){
    const [x,,z]=f.at(.005+(f.length-.01)*i/48,0,14.999);
    const t=tops.find(t=>pointInPolygon(t.poly,{x,z}));assert.ok(t);
    const q=t.plane,y=q?q.y+(x-q.x)*q.dx+(z-q.z)*q.dz:t.top;
    const floor=N.Terrain.groundAt(x,z)+(N.blockAt(x,z)?N.CURB_H:0);
    assert.ok(floor>N.Terrain.waterLevel+.5&&Math.abs(y-floor)<.06);
  }
});

test('ground-level waterfront fixtures leave road lanes and the transit swept width clear',()=>{
  N.DATA.lightTerrain=false;
  const group=new THREE.Group(),resources=N.SFEmbarcadero.pierResources();
  const start=N.ride.solids.length,prismStart=N.ride.prisms.length,facades=[];
  N.SFPier39.build(group,resources);N.SFWharf.build(group,resources);
  for(const id of N.SFWharf.buildings){
    const {ring,base,roof}=record(id);
    N.SFWharf.facade(group,resources.mat,id,ring,base,roof,facades,{});
  }
  const hyde=N.WATERFRONT_PIERS.find(p=>p.name==='Hyde Street Pier');
  N.SFWharf.hydeLanding(group,resources,hyde,N.SFWharf.hydeDeckLevel(hyde));
  const G=N.GEO.roadGraph, corridors=[];
  function add(pts,width,name){
    for(let i=2;i<pts.length;i+=2){
      const [x,z,u,v]=pts.slice(i-2,i+2),dx=u-x,dz=v-z;
      if(Math.max(z,v)<-2600||Math.min(z,v)>-1800||Math.max(x,u)<-2250||Math.min(x,u)>-580)continue;
      if(dx*dx+dz*dz>0)corridors.push({x,z,dx,dz,width,name});
    }
  }
  for(const [a,b,id,w,,,inner] of G.links){
    add([...G.nodes.slice(2*a,2*a+2),...inner,...G.nodes.slice(2*b,2*b+2)],w/2,G.names[id]);
  }
  for(const r of N.GEO.transit)add(r.pts,1.5,r.name);
  const failures=new Set();
  const footprints=facades.filter(f=>f.polygon).map(f=>[f.polygon,f.minY,f.maxY]);
  for(const p of N.ride.prisms.slice(prismStart))footprints.push([p.outer,p.minY,p.maxY]);
  for(const body of N.ride.solids.slice(start)){
    const {centre,halfExtents}=body;
    footprints.push([N.RideGeometry.boxPoly(centre,halfExtents,body.rotationY),centre.y-halfExtents.y,centre.y+halfExtents.y]);
  }
  function closest(p,x,z,dx,dz){
    const t=Math.max(0,Math.min(1,((p.x-x)*dx+(p.z-z)*dz)/(dx*dx+dz*dz||1)));
    return {x:x+t*dx,z:z+t*dz};
  }
  for(const [poly,lo,hi] of footprints){
    const xs=poly.map(p=>p.x),zs=poly.map(p=>p.z);
    for(const c of corridors){
      const end={x:c.x+c.dx,z:c.z+c.dz};
      if(Math.max(c.x,end.x)+c.width<Math.min(...xs)||Math.min(c.x,end.x)-c.width>Math.max(...xs)||
         Math.max(c.z,end.z)+c.width<Math.min(...zs)||Math.min(c.z,end.z)-c.width>Math.max(...zs))continue;
      for(let i=0;i<poly.length;i++){
        const a=poly[i],b=poly[(i+1)%poly.length],dx=b.x-a.x,dz=b.z-a.z;
        const pairs=[[a,closest(a,c.x,c.z,c.dx,c.dz)]];
        for(const p of [c,end])pairs.push([pointInPolygon(poly,p)?p:closest(p,a.x,a.z,dx,dz),p]);
        const det=c.dx*dz-c.dz*dx;
        if(det){
          const t=((a.x-c.x)*dz-(a.z-c.z)*dx)/det,u=((a.x-c.x)*c.dz-(a.z-c.z)*c.dx)/det;
          if(t>=0&&t<=1&&u>=0&&u<=1){const p={x:c.x+t*c.dx,z:c.z+t*c.dz};pairs.push([p,p]);}
        }
        for(const [a,p] of pairs){
          const y=N.Terrain.groundAt(p.x,p.z);
          if(hi>=y+.15 && lo<=y+(c.width===1.5?4.2:2.1) && Math.hypot(a.x-p.x,a.z-p.z)<c.width-.01)
            failures.add(`${p.x.toFixed(1)},${p.z.toFixed(1)}: ${c.name}`);
        }
      }
    }
  }
  assert.deepEqual([...failures].slice(0,10),[]);
});

test('both roofs over the Hyde entrance leave room for a rider on the approach',()=>{
  const group=new THREE.Group(),resources=N.SFEmbarcadero.pierResources();
  for(const id of [8908,14838]){
    const {ring,base,roof}=record(id),obstacles=[],start=N.ride.prisms.length;
    N.SFWharf.facade(group,resources.mat,id,ring,base,roof,obstacles,{});
    assert.equal(obstacles.length,0);
    const [slab]=N.ride.prisms.slice(start);
    assert.equal(slab.maxY,roof);
    for(const {x,z} of ring)assert.ok(slab.minY-N.Terrain.groundAt(x,z)>2.1);
  }
});

test('the harbor cut removes flooded block paving but keeps the raised quay',()=>{
  vm.runInContext(fs.readFileSync(new URL('js/terrain-mesh.js',root),'utf8'),context);
  const cut=N.SFWharf.fishingBasinCut();
  for(const [x,z] of [[-1540,-2208],[-1350,-2190]]){
    assert.ok(N.blockAt(x,z),'the source block crosses open water');
    for(const [y,expected] of [[N.Terrain.groundAt(x,z)+N.CURB_H,0],[3.4,3]]){
      const pos={array:[x,y,z,x+1,y,z,x,y,z-1]},nrm={array:[0,1,0,0,1,0,0,1,0]},idx=[];
      N.clipTerrainFace(0,1,2,[cut],pos,nrm,idx,true);
      assert.equal(idx.length,expected);
    }
  }
});

test('moored hulls are afloat around their whole waterline',()=>{
  N.DATA.lightTerrain=false;
  const group=new THREE.Group();N.SFWharfBoats.build(group);group.updateMatrixWorld(true);
  const failures=[],v=new THREE.Vector3(),instance=new THREE.Matrix4();
  const hyde=N.WATERFRONT_PIERS.find(p=>p.name==='Hyde Street Pier');
  for(const mesh of group.children.filter(m=>m.name.endsWith(' hull'))){
    const pos=mesh.geometry.attributes.position;
    for(let i=0;i<mesh.count;i++){
      mesh.getMatrixAt(i,instance);instance.premultiply(mesh.matrixWorld);
      for(let j=0;j<pos.count;j++){
        v.fromBufferAttribute(pos,j).applyMatrix4(instance);
        if(mesh.name==='Hyde historic ships hull')assert.equal(pointInPolygon(hyde.ring,v),false);
        if(N.Terrain.groundAt(v.x,v.z)>N.Terrain.waterLevel+.19){failures.push(`${mesh.name}:${i}`);break;}
      }
    }
  }
  assert.deepEqual(failures,[]);
});

test('Municipal Pier has dry registered support and under 15 cm cross-fall at one-metre sections',()=>{
  const start=N.ride.tops.length;
  N.SFWharf.build(new THREE.Group(),N.SFEmbarcadero.pierResources());
  const tiles=new Map();
  for(const t of N.ride.tops.slice(start).filter(t=>t.shore)){
    const xs=t.poly.map(p=>p.x),zs=t.poly.map(p=>p.z);
    for(let x=Math.floor(Math.min(...xs)/8);x<=Math.floor(Math.max(...xs)/8);x++)
      for(let z=Math.floor(Math.min(...zs)/8);z<=Math.floor(Math.max(...zs)/8);z++){
        const key=`${x}:${z}`;if(!tiles.has(key))tiles.set(key,[]);tiles.get(key).push(t);
      }
  }
  const points=N.SFWharf.municipal;let worst=0;
  for(let i=1;i<points.length;i++){
    const [x,z]=points[i-1],[u,v]=points[i],dx=u-x,dz=v-z,L=Math.hypot(dx,dz);
    for(let j=.1;j<L;j++){
      const heights=[];
      for(let k=0;k<=8;k++){
        const offset=(k-4)*.9,p={x:x+(dx*j-dz*offset)/L,z:z+(dz*j+dx*offset)/L};
        const surfaces=tiles.get(`${Math.floor(p.x/8)}:${Math.floor(p.z/8)}`)||[];
        const t=surfaces.find(t=>pointInPolygon(t.poly,p));assert.ok(t,JSON.stringify(p));
        const q=t.plane;heights.push(q?q.y+(p.x-q.x)*q.dx+(p.z-q.z)*q.dz:t.top);
      }
      worst=Math.max(worst,Math.max(...heights)-Math.min(...heights));
      assert.ok(Math.min(...heights)>N.Terrain.waterLevel);
    }
  }
  assert.ok(worst<.15,`maximum transverse drop ${worst.toFixed(3)} m`);
});

test('cross-sections of all public deck and promenade support strips stay dry',()=>{
  const resources=N.SFEmbarcadero.pierResources(),group=new THREE.Group();
  const strips=[],original=N.RideGeometry.addTriangles;
  N.RideGeometry.addTriangles=function(pos,index,tag,opts){
    if(opts?.shore)strips.push({pos,tag});
    return original.call(this,pos,index,tag,opts);
  };
  const hyde=N.WATERFRONT_PIERS.find(p=>p.name==='Hyde Street Pier');
  try{
    N.SFPier39.build(group,resources);N.SFWharf.build(group,resources);
    N.SFWharf.hydeLanding(group,resources,hyde,N.SFWharf.hydeDeckLevel(hyde));
  }finally{N.RideGeometry.addTriangles=original;}
  assert.ok(strips.length>=5);
  for(const {pos,tag} of strips){
    // Each pair of triangles has the same corners used by the rendered quad.
    const rows=[];let row=[],last=null;
    for(let i=0;i<pos.length;i+=18){
      const vertex=j=>Array.from(pos.slice(i+3*j,i+3*j+3));
      const a=vertex(0),b=vertex(1),c=vertex(2),d=vertex(5);
      if(!last || a.some((v,k)=>v!==last[k])){row=[];rows.push(row);}
      row.push([a,b,c,d]);last=b;
    }
    let worst=0,count=0;
    for(let quads of rows){
      // Sand intentionally slopes down into the cove. Its top two strips are the paved promenade.
      if(tag==='dirt')quads=quads.slice(-2);
      const [a,,,d]=quads[0];const n=Math.ceil(Math.hypot(d[0]-a[0],d[2]-a[2]));
      for(let j=0;j<=n;j++){
        const t=j/n,levels=quads.flatMap(([a,b,c,d])=>[a[1]*(1-t)+d[1]*t,b[1]*(1-t)+c[1]*t]);
        assert.ok(Math.min(...levels)>N.Terrain.waterLevel+.05,'wet deck edge');
        worst=Math.max(worst,Math.max(...levels)-Math.min(...levels));count++;
      }
    }
    // Only the two terrain-matched landfalls inherit transverse street grade.
    const limit=.15;
    console.log(`strip ${pos[0].toFixed(1)},${pos[2].toFixed(1)}: ${count} sections, ${worst.toFixed(3)} m cross-fall`);
    assert.ok(worst<=limit,`cross-fall ${worst.toFixed(3)} m exceeds ${limit} m`);
  }
});

test('boat deck faces upward and bow and stern caps face outward',()=>{
  const group=new THREE.Group();N.DATA.lightTerrain=false;N.SFWharfBoats.build(group);
  const n=group.children.find(m=>m.name.endsWith(' hull')).geometry.attributes.normal;
  assert.ok(n.getY(0)>0);assert.ok(n.getZ(120)<-.99);assert.ok(n.getZ(129)>.99);
});

test('the planked return clears both reported eastern shop backs and the Hyde turn has no post',()=>{
  const group=new THREE.Group(),resources=N.SFEmbarcadero.pierResources();
  N.SFPier39.build(group,resources);
  const planks=group.getObjectByName('Pier 39 perimeter planks');
  assert.ok(planks.material.map);
  const pos=planks.geometry.attributes.position;
  function deckAt(x,z){
    for(let i=0;i<pos.count;i+=3){
      const tri=[i,i+1,i+2].map(k=>({x:pos.getX(k),z:pos.getZ(k)}));
      if(pointInPolygon(tri,{x,z}))return true;
    }
    return false;
  }
  for(const [x,z] of [[-695.67,-2328],[-689.25,-2314]])
    for(const offset of [-2.4,0,2.4])assert.ok(deckAt(x+offset,z),`missing planks near ${x},${z}`);
  const id=14838,{ring,base,roof}=record(id),first=N.ride.solids.length;
  N.SFWharf.facade(group,resources.mat,id,ring,base,roof,[],{});
  const posts=N.ride.solids.slice(first).filter(b=>b.centre.y-b.halfExtents.y<5);
  assert.ok(posts.length>=2);
  for(const p of posts)assert.ok(Math.hypot(p.centre.x+1671.49,p.centre.z+2233.30)>2);
});

test('Pier 35 shares every boundary vertex across the 4.30 m public walk',()=>{
  const group=new THREE.Group();N.SFEmbarcadero.promenade(group,[]);
  const f=N.SFWaterfrontKit.edge({x:-329.6,z:-2021.1},{x:-386.3,z:-2051.6});
  const seam=[-2.15,-1.90,0,2.15].map(v=>f.at(f.length,0,v));
  const sides=seam.map(()=>[new Set(),new Set()]);
  for(const m of group.children.filter(m=>m.name==='Embarcadero boulevard paving')){
    const p=m.geometry.attributes.position;
    for(let i=0;i<p.count;i+=3){
      const xs=[p.getX(i),p.getX(i+1),p.getX(i+2)];
      if(Math.min(...xs)<-390 || Math.max(...xs)>-382)continue;
      for(let j=0;j<3;j++)for(let k=0;k<4;k++){
        if(Math.hypot(xs[j]-seam[k][0],p.getZ(i+j)-seam[k][2])>.001)continue;
        const side=xs.reduce((a,b)=>a+b)/3+386.3;
        const centreZ=(p.getZ(i)+p.getZ(i+1)+p.getZ(i+2))/3+2051.6;
        sides[k][side*f.dx+centreZ*f.dz>0?1:0].add(p.getY(i+j));
      }
    }
  }
  for(const [east,west] of sides){assert.equal(east.size,1);assert.deepEqual(east,west);}
});

test('Pier 39 approach meets the south plank edge across its full width within 2 cm',()=>{
  const group=new THREE.Group(),res=N.SFEmbarcadero.pierResources();
  N.SFPier39.build(group,res);N.SFEmbarcadero.promenade(group,[]);
  const boards=group.getObjectByName('Pier 39 perimeter planks').geometry.attributes.position;
  const boundary=-2190.35,edgeXs=[];
  for(let i=0;i<boards.count;i++)if(Math.abs(boards.getZ(i)-boundary)<.001 && boards.getX(i)>-700)
    edgeXs.push(boards.getX(i));
  assert.ok(Math.min(...edgeXs)<-670.15 && Math.max(...edgeXs)>-665.85);
  const end=[];
  for(const mesh of group.children.filter(o=>o.name==='Embarcadero boulevard paving')){
    const pos=mesh.geometry.attributes.position;
    for(let i=0;i<pos.count;i++)if(Math.abs(pos.getZ(i)-boundary)<.001 && Math.abs(pos.getX(i)+668)<2.16){
      end.push(pos.getX(i));assert.ok(Math.abs(pos.getY(i)-N.SFPier39.platform)<.02);
    }
  }
  assert.ok(Math.abs(Math.max(...end)-Math.min(...end)-4.30)<.001);
});

test('entrance apron has a flush street edge or a solid guide on every exposed side',()=>{
  const group=new THREE.Group(),start=N.ride.solids.length;
  N.SFPier39.build(group,N.SFEmbarcadero.pierResources());
  const pos=group.getObjectByName('Pier 39 timber walk').geometry.attributes.position;
  const rows=new Map();
  for(let i=0;i<pos.count;i++){
    const z=pos.getZ(i);if(z< -2192)continue;
    if(!rows.has(z))rows.set(z,new Map());rows.get(z).set(pos.getX(i),pos.getY(i));
  }
  const boxes=N.ride.solids.slice(start).map(b=>({poly:N.RideGeometry.boxPoly(b.centre,b.halfExtents,b.rotationY),
    top:b.centre.y+b.halfExtents.y}));
  const street=(x,z)=>N.Terrain.groundAt(x,z)+(N.blockAt(x,z)?N.CURB_H:0);
  function edge(a,b,side){
    const count=Math.ceil(Math.hypot(b[0]-a[0],b[2]-a[2])/.20);
    for(let j=0;j<=count;j++){
      const [x,y,z]=a.map((v,k)=>v+(b[k]-v)*j/count);
      if(z< -2190.35)continue; // the inner section joins the flat perimeter here
      const difference=Math.abs(y-street(x+side*.01,z+(side?0:.01)));
      if(difference>.05)assert.ok(boxes.some(b=>b.top>y+.3 && pointInPolygon(b.poly,{x,z})),
        `unguarded ${difference.toFixed(3)} m edge at ${x.toFixed(2)},${z.toFixed(2)}`);
    }
  }
  let previous;
  for(const z of [...rows.keys()].sort((a,b)=>b-a)){
    const row=[...rows.get(z)].sort((a,b)=>a[0]-b[0]).map(([x,y])=>[x,y,z]);
    if(!previous){for(let j=1;j<row.length;j++)edge(row[j-1],row[j],0);}
    else {edge(previous[0],row[0],-1);edge(previous.at(-1),row.at(-1),1);}
    previous=row;
  }
});
