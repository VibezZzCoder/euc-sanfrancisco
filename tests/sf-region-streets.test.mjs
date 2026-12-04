import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import * as THREE from '../vendor/three/build/three.webgpu.js';
import {buildStreetBuffers,buildWorkerTile,createStreetLayer,streetElevation,streetGraph,streetPages} from '../js/sf-region-streets.js';

test('street submission drops empty parts and keeps only visible, resident tile triangles after page growth',()=>{
  const parent=new THREE.Group(),pages=streetPages(THREE,parent,[new THREE.MeshBasicMaterial()]);
  function add(x){
    const positions=new Float32Array([x,0,0,x+1,0,0,x,0,1]);
    return pages.add(0,0,{material:0,positions,normal:new Float32Array(9),
      bounds:new THREE.Box3(new THREE.Vector3(x,0,0),new THREE.Vector3(x+1,0,1))});
  }
  assert.equal(pages.add(0,0,{positions:new Float32Array()}),null);
  assert.equal(parent.children.length,0);
  const a=add(0),b=add(10);
  const mesh=parent.children[0];
  const camera=new THREE.OrthographicCamera(5,25,5,-5,.1,20);
  camera.position.z=10;camera.updateMatrixWorld();
  function firstVertices(){
    const g=mesh.geometry;
    return Array.from(g.index.array.slice(0,g.drawRange.count),i=>g.attributes.position.getX(i));
  }
  mesh.onBeforeRender(null,null,camera);
  assert.deepEqual(firstVertices(),[10,11,10]);
  pages.remove(a);
  const c=add(20);
  assert.equal(parent.children.length,1);
  mesh.onBeforeRender(null,null,camera);
  assert.deepEqual(firstVertices(),[10,11,10,20,21,20]);
  camera.position.x=50;camera.updateMatrixWorld();
  mesh.onBeforeRender(null,null,camera);
  assert.equal(mesh.count,0);
  pages.remove(c);pages.remove(b);
  assert.equal(parent.children.length,0);
});

function binaryFixture(name){
  const file=fs.readFileSync(new URL(`../data/region/${name}.bin`,import.meta.url));
  const offset=8+file.readUInt32LE(4);
  return {buf:file.buffer.slice(file.byteOffset,file.byteOffset+file.length),
    header:JSON.parse(file.toString('utf8',8,offset)),offset};
}
const graphFixture=()=>streetGraph(binaryFixture('streets'));

test('an elevated deck retains the rendered street, markings and wheel support below',()=>{
  const graph=graphFixture(),tx=-129,tz=62,x=tx*64,z=tz*64;
  const grid={x0:x-8,z0:z-8,w:11,h:11,step:8,heights:new Float32Array(121).fill(30)};
  const clean=createStreetLayer(graph,grid),layer=createStreetLayer(graph,grid);
  const ring=[[x-1,z-1],[x+65,z-1],[x+65,z+65],[x-1,z+65]];
  layer.registry.registerStreetSite({id:'deck',polygons:[{ring,minY:45,maxY:47}],heightAt:()=>46});
  const pending=layer.preparePacket(tx,tz);
  let packet;
  do{packet=pending.next();}while(!packet.done);
  const worker=buildWorkerTile(structuredClone(packet.value));
  assert.deepEqual(packet.value.sites.masks.map(m=>[m.minY,m.maxY]),[[45,47]]);
  const expected=clean.tile(tx,tz).geometry(),tile=layer.tile(tx,tz);
  assert.ok(expected[0].length&&expected[3].length+expected[4].length);
  for(const t of [tile,worker])assert.deepEqual(t.geometry(),expected);
  const road=expected[0],px=(road[0]+road[3]+road[6])/3,pz=(road[2]+road[5]+road[8])/3;
  for(const t of [tile,worker]){
    assert.ok(t.sample(px,pz,new Float64Array(5))[0]<0);
    assert.ok(t.sample(px,pz,new Float64Array(5),46)[1]>0);
  }
  for(const y of [30,45,46,47,48]){
    const owned=y>=45&&y<=47,contact={height:y,plane:{},surface:'original'};
    assert.equal(layer.registry.owns(px,pz,y),owned);
    layer.apply(px,pz,contact);
    assert.equal(contact.surface,owned?'original':'pavement');
    const paint=[[px,y,pz],[px+.01,y,pz],[px,y,pz+.01]];
    assert.deepEqual(layer.clipSitePaint(paint),owned?[]:[paint]);
    const far=paint.map(([x,h,z])=>[x,h+.08,z]);
    assert.deepEqual(layer.clipSitePaint(far,.08),owned?[]:[far]);
  }
});

test('authored sites own rendered triangles, contacts and paint, and match both road mouths',()=>{
  const graph=graphFixture(),grid={x0:-4096,z0:3456,step:8,w:48,h:128,heights:new Float32Array(48*128)};
  const baseline=createStreetLayer(graph,grid),layer=createStreetLayer(graph,grid);
  const ends=[{x:-3953.6,z:3570.7,width:7.4,heading:Math.PI},{x:-3909,z:4334,width:7.4,heading:0}];
  const heightAt=(x,z)=>{
    const axis=-3953.6+(z-3570.7)*44.6/(4334-3570.7);
    return 25+.037*(x+3950)+.16*(z-3570)-.12*Math.abs(x-axis);
  };
  const fine=(x,z)=>heightAt(x,z)-1.5;
  const [north,south]=ends,xmin=-3980,xmax=-3880;
  const polygon=[[xmin,north.z],[xmax,north.z],[xmax,south.z],[xmin,south.z]];
  layer.registry.registerStreetSite({id:'test peaks',polygon,heightAt,ends});
  layer.registry.registerStreetGround({id:'fine ground',x0:-4050,x1:-3850,z0:3490,z1:4400,step:2,heightAt:fine});
  // Independent rectangle clipping. A centroid-only check misses triangles crossing an edge.
  function intervalHit(ax,az,bx,bz){
    let lo=0,hi=1;
    for(const [a,b,min,max] of [[ax,bx,xmin,xmax],[az,bz,north.z,south.z]]){
      if(a===b){if(a<=min+1e-7||a>=max-1e-7)return false;continue;}
      const t=(min+1e-7-a)/(b-a),u=(max-1e-7-a)/(b-a);
      lo=Math.max(lo,Math.min(t,u));hi=Math.min(hi,Math.max(t,u));
    }
    return hi>lo;
  }
  for(let tx=Math.floor(xmin/64);tx<=Math.floor(xmax/64);tx++)for(let tz=Math.floor(north.z/64);tz<=Math.floor(south.z/64);tz++){
    const groups=layer.tile(tx,tz)?.geometry()??[];
    for(const group of groups)for(let k=0;k<group.length;k+=9)for(let i=0;i<3;i++){
      const a=k+i*3,b=k+(i+1)%3*3;
      assert.equal(intervalHit(group[a],group[a+2],group[b],group[b+2]),false);
    }
  }
  for(const end of ends){
    const tx=Math.floor(end.x/64),tz=Math.floor(end.z/64),tile=layer.tile(tx,tz);
    const groups=tile.geometry();
    for(const s of [-3.699,0,3.699]){
      const x=end.x+s,z=end.z+.0001*Math.cos(end.heading);
      const drawn=triangleHeight(groups[0],x,z);
      assert.ok(drawn!==null&&Math.abs(drawn-heightAt(x,z))<.01,`mouth ${x},${z}: ${drawn}`);
      const contact={height:0,plane:{}};
      layer.apply(x,z,contact);
      assert.ok(Math.abs(contact.height-heightAt(x,z))<.01,`contact ${x},${z}: ${contact.height}`);
    }
    const interior=end.z-Math.cos(end.heading)*.1,out={height:-10,plane:{}};
    assert.ok(tile.sample(end.x,interior,new Float64Array(5))[1]>0);
    assert.equal(layer.registry.owns(end.x,interior),true);
    layer.apply(end.x,interior,out);assert.equal(out.height,-10);
    const preparation=layer.preparePacket(tx,tz);
    let packet=preparation.next();
    while(!packet.done)packet=preparation.next();
    const workerTile=buildWorkerTile(structuredClone(packet.value));
    const buffers=buildStreetBuffers(workerTile.workPacket());
    for(let i=0;i<6;i++)assert.deepEqual(buffers[i]?.positions??new Float32Array(),Float32Array.from(groups[i]));
  }
  const far=layer.clipSitePaint([[xmin-1,0,north.z+1,0,0],[xmin+2,0,north.z+2,3,0],[xmin+1,0,north.z+3,2,1]]);
  assert.ok(far.length&&far.every(poly=>poly.every(p=>p[0]<=xmin+1e-8)));
  assert.equal(layer.registry.groundHeight(-4000,3650,()=>0),fine(-4000,3650));
  assert.throws(()=>layer.registry.registerStreetSite({}),/before building/);
  // All six buffers, including normals/indices represented by vertex order, on unaffected street tiles.
  for(const [tx,tz] of [[-129,62],[-43,22],[-8,103]]){
    const expected=buildStreetBuffers(baseline.tile(tx,tz).workPacket());
    const actual=buildStreetBuffers(layer.tile(tx,tz).workPacket());
    assert.deepEqual(actual,expected);
  }
});

test('the drawn sidewalk is above the regional terrain along 37th and Goettingen',()=>{
  const manifest=JSON.parse(fs.readFileSync(new URL('../data/region/manifest.json',import.meta.url)));
  const grid={...manifest.city,heights:new Float32Array(manifest.city.w*manifest.city.h)};
  for(const file of grid.files){
    const {header,buf,offset}=binaryFixture(file.url.split('/').pop().replace('.bin',''));
    const values=new Uint16Array(buf,offset);
    const col=(header.originX-grid.x0)/grid.step,row=(header.originZ-grid.z0)/grid.step;
    for(let j=0;j<header.h;j++)for(let i=0;i<header.w;i++)
      grid.heights[(row+j)*grid.w+col+i]=header.minH+values[j*header.w+i]*header.scale;
  }
  const surveys=['sunset','alamo'].map(id=>streetElevation(binaryFixture('streets-'+id),grid));
  const graph=graphFixture(),layer=createStreetLayer(graph,grid,surveys);
  const faces=new Map();
  for(const [name,startX,startZ] of [['37TH AVE',-8253,3921],['GOETTINGEN ST',-484,6600]]){
    const edge=Array.from({length:graph.count},(_,i)=>graph.edge(i)).find(e=>e.name===name&&
      Math.hypot(e.ax-startX,e.az-startZ)<2);
    assert.ok(edge,name);
    for(let t=16;t<edge.length-16;t+=4)for(const side of [-1,1]){
      const offset=side*((side<0?edge.curbLeft:edge.curbRight)+.5);
      const x=edge.ax+t*edge.ux-offset*edge.uz,z=edge.az+t*edge.uz+offset*edge.ux;
      const tx=Math.floor(x/64),tz=Math.floor(z/64),key=`${tx},${tz}`;
      if(!faces.has(key))faces.set(key,Float32Array.from(layer.tile(tx,tz).geometry()[1]));
      const top=triangleHeight(faces.get(key),x,z);
      const g=surveys.find(s=>x>=s.x0&&z>=s.z0&&x<s.x1&&z<s.z1)??grid;
      const col=Math.floor((x-g.x0)/g.step),row=Math.floor((z-g.z0)/g.step);
      const corner=(i,j)=>[g.x0+(col+i)*g.step,g.heights[(row+j)*g.w+col+i],g.z0+(row+j)*g.step];
      const a=corner(0,0),b=corner(0,1),c=corner(1,0),d=corner(1,1);
      const terrain=triangleHeight([...a,...b,...c,...c,...b,...d],x,z);
      assert.ok(top!==null&&top>terrain+.005,`${name}, ${t} m side ${side}: walk ${top}, terrain ${terrain}`);
      const contact={height:terrain,plane:{dx:0,dz:0,y:terrain}};
      layer.apply(x,z,contact);
      assert.ok(Math.abs(contact.height-top)<.002,`${name}: support ${contact.height}, top ${top}`);
    }
  }
});

test('worker geometry matches the sampler on a curved, offset elevation grid',()=>{
  const x=-129*64,z=62*64,w=15,h=15;
  const heights=Float32Array.from({length:w*h},(_,i)=>Math.sin(i*.017)*19);
  const layer=createStreetLayer(graphFixture(),{x0:x-13,z0:z-9,w,h,step:8,heights});
  const tile=layer.tile(-129,62);
  const buffers=buildStreetBuffers(structuredClone(tile.workPacket()));
  tile.geometry().forEach((raw,i)=>{
    const expected=new Float32Array(raw),actual=buffers[i]?.positions??new Float32Array();
    assert.equal(actual.length,expected.length);
    assert.ok(expected.every((v,j)=>v===actual[j]),`geometry channel ${i}`);
  });
});

test('a surviving facade cuts only the outer paving and its wheel support',()=>{
  const graph=graphFixture(),flat={x0:0,z0:0,step:8,w:2,h:2,heights:new Float32Array(4)};
  const layer=createStreetLayer(graph,flat),baseline=createStreetLayer(graph,flat);
  const e=Array.from({length:graph.count},(_,i)=>graph.edge(i)).find(e=>e.name==='37TH AVE'&&Math.hypot(e.ax+8253,e.az-3921)<2);
  const at=offset=>[e.ax+32*e.ux-offset*e.uz,e.az+32*e.uz+offset*e.ux];
  // Leave an unambiguously sub-0.6 m tread ahead of the 0.8 m deep box.
  const [x,z]=at(e.curbRight+.95);
  layer.registerWalkFace({x,z,w:10,d:.8,rot:-Math.atan2(e.uz,e.ux)});
  const tx=Math.floor(x/64),tz=Math.floor(z/64);
  assert.ok(triangleHeight(baseline.tile(tx,tz).geometry()[1],x,z)>0);
  const groups=layer.tile(tx,tz).geometry();
  assert.equal(triangleHeight(groups[1],x,z),null);
  const inside={height:0,plane:{}};
  layer.apply(x,z,inside);
  assert.equal(inside.height,0);
  for(const offset of [.10,.45,1.5]){
    const [px,pz]=at(e.curbRight+offset);
    const height=triangleHeight(groups[1],px,pz);
    assert.notEqual(height,null);
    if(offset<.55)assert.equal(height,0);
    else assert.ok(height>0);
    assert.ok(Math.abs(layer.tile(tx,tz).sample(px,pz,new Float64Array(5))[2]-height)<1e-6);
  }
});

test('a narrow Quane Street section remains asphalt between terrain vertices',()=>{
  const graph=graphFixture(),edge=Array.from({length:graph.count},(_,i)=>graph.edge(i))
    .find(e=>e.cnn===10803000&&e.pinch&&e.length>52);
  assert.equal(edge.name,'QUANE ST');
  const station=51.5,n=edge.pinch.length/2-1,k=Math.floor(station*n/edge.length);
  const centre=(edge.pinch[k*2]+edge.pinch[k*2+1])/200;
  const layer=createStreetLayer(graph,{x0:0,z0:0,step:8,w:2,h:2,heights:new Float32Array(4)});
  let seamSamples=0;
  for(const offset of [-1.17,0,1.17]){
    const x=edge.ax+edge.ux*station-edge.uz*(centre+offset);
    const z=edge.az+edge.uz*station+edge.ux*(centre+offset);
    const tile=layer.tile(Math.floor(x/64),Math.floor(z/64));
    assert.ok(tile.sample(x,z,new Float64Array(5))[0]<0);
    const groups=tile.geometry(),road=triangleHeight(groups[0],x,z),joint=triangleHeight(groups[5],x,z);
    if(joint!==null)seamSamples++;
    assert.equal(road??joint,0);
    assert.ok(road===null||joint===null,'the flush tar joint replaces its strip of asphalt');
  }
  assert.ok(seamSamples>0);
});

test('Ridge Lane has flat paving across the fitted 1.2 m strip and no vehicle markings',()=>{
  const graph=graphFixture(),station=33.791;
  const edge=Array.from({length:graph.count},(_,i)=>graph.edge(i)).find(e=>e.footway&&e.pinch&&
    Math.hypot(e.ax+station*e.ux+4319.319,e.az+station*e.uz-7799.169)<.1);
  assert.equal(edge.name,'RIDGE LN');
  const n=edge.pinch.length/2-1,pos=station*n/edge.length,k=Math.floor(pos),f=pos-k;
  const left=(edge.pinch[2*k]*(1-f)+edge.pinch[2*k+2]*f)/100;
  const layer=createStreetLayer(graph,{x0:0,z0:0,step:8,w:2,h:2,heights:new Float32Array(4)});
  for(const offset of [.005,.6,1.195]){
    const x=edge.ax+station*edge.ux-(left+offset)*edge.uz,z=edge.az+station*edge.uz+(left+offset)*edge.ux;
    const tile=layer.tile(Math.floor(x/64),Math.floor(z/64)),groups=tile.geometry();
    assert.equal(triangleHeight(groups[1],x,z),0);
    for(const channel of [0,2,3,4,5])assert.equal(triangleHeight(groups[channel],x,z),null);
    const wheel={height:0,plane:{}};layer.apply(x,z,wheel);
    assert.equal(wheel.surface,'pavement');assert.equal(wheel.height,0);
  }
});

test('only published street tiles can contribute support or camera ray events',()=>{
  const graph=graphFixture(),tx=-129,tz=62,x=tx*64+32,z=tz*64+32;
  const layer=createStreetLayer(graph,{x0:x-64,z0:z-64,step:8,w:17,h:17,heights:new Float32Array(289)});
  const live=new Map(),key=tx*4096+tz;
  layer.bindPublished(live);
  const build=layer.prepare(tx,tz);
  let result=build.next();
  assert.equal(result.done,false);
  assert.equal(layer.tile(tx,tz),undefined);
  while(!result.done)result=build.next();
  assert.equal(layer.tile(tx,tz),undefined,'a finished field in the CPU cache is not published');
  const events=()=>{const out=[];layer.rayEvents({x,y:2,z},{x:1,y:0,z:0},8,out);return out;};
  assert.equal(events().length,0);
  live.set(key,{tile:result.value});
  assert.ok(layer.tile(tx,tz));
  assert.ok(events().length>0);
  live.delete(key);
  assert.equal(events().length,0,'eviction removes drawing and ray support together');
});

test('Hayes and Fell reach the clipped west edge of the core with their entire carriageway',()=>{
  const graph=graphFixture(),grid={x0:-2688,z0:1344,step:8,w:33,h:33,heights:new Float32Array(33*33).fill(40)};
  const layer=createStreetLayer(graph,grid),endpoints=new Set();
  for(let i=0;i<graph.count;i++){
    const e=graph.edge(i);
    if(e.ax!==-2523 || !['HAYES ST','FELL ST'].includes(e.name))continue;
    endpoints.add(e.name);
    const x=e.ax-.02,z=e.az+(x-e.ax)*e.uz/e.ux;
    const tile=layer.tile(Math.floor(x/64),Math.floor(z/64));
    const [road,walk]=tile.geometry();
    for(const lateral of [-4,-2,0,2,4]){
      const point=z+lateral,contact={height:40,plane:{y:40,dx:0,dz:0}};
      layer.apply(x,point,contact);
      assert.equal(contact.height,40);
      assert.ok(Math.abs(triangleHeight(road,x,point)-40)<.001);
      assert.equal(triangleHeight(walk,x,point),null);
    }
    assert.equal(triangleHeight(road,x+.1,z),null,'downtown side has no duplicate street lid');
  }
  assert.equal(endpoints.size,2);
});

test('survey elevations share every boundary sample with the original regional terrain',()=>{
  for(const site of ['alamo','sunset']){
    const bin=binaryFixture(`streets-${site}`),{originX:x0,originZ:z0,w,h}=bin.header;
    const nx=(w+1)/2,nz=(h+1)/2;
    const heights=Float32Array.from({length:nx*nz},(_,i)=>17+(i%nx)*.125+Math.floor(i/nx)*.25);
    const field=streetElevation(bin,{x0,z0,w:nx,h:nz,heights,step:8});
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      if(i===0 || j===0 || i===w-1 || j===h-1)assert.equal(field.heights[j*w+i],17+i*.0625+j*.125);
    }
    const q=new Uint16Array(bin.buf,bin.offset),middle=Math.floor(w*h/2);
    assert.equal(field.heights[middle],Math.fround(bin.header.minH+q[middle]*bin.header.scale));
  }
});
test('fitted sections have distinct ordered endpoints and room for a walk on each side',()=>{
  const graph=graphFixture();
  let distance=0;
  for(let i=0;i<graph.count;i++){
    const e=graph.edge(i);
    assert.notEqual(e.a,e.b);
    assert.ok(e.length>0&&Number.isFinite(e.ux)&&Number.isFinite(e.uz),`${e.name} CNN ${e.cnn}`);
    assert.ok(e.left>=e.curbLeft+.59 && e.right>=e.curbRight+.59);
    assert.ok(typeof e.name==='string' && e.cnn>0 && [-1,0,1].includes(e.direction));
    distance+=e.length;
  }
  assert.ok(distance>900_000);
  assert.equal(graph.degree.reduce((sum,d)=>sum+d,0),graph.count*2);
});

test('closed CNNs retain their circuits; Tunnel Avenue is an ordinary through street',()=>{
  const graph=graphFixture(),lengths=new Map();
  for(let i=0;i<graph.count;i++){
    const e=graph.edge(i);
    lengths.set(e.cnn,(lengths.get(e.cnn)??0)+e.length);
  }
  for(const [cnn,metres] of [[13798000,94],[19927000,404],[19662000,95],[15062000,214],
    [13018002,148],[12965000,100],[5082000,366],[4358000,140],[3996000,326],
    [12712000,121],[12713000,110],[12714000,164],[12715001,107],[12715002,28]]){
    assert.ok(Math.abs((lengths.get(cnn)??0)-metres)<1,`CNN ${cnn}`);
  }
});

test('the tile edge south of downtown classifies the same kerb on both sides',()=>{
  const x=-2111,z=2816,tx=Math.floor(x/64),tz=z/64;
  const flat={x0:x-128,z0:z-128,step:8,w:33,h:33,heights:new Float32Array(1089)};
  const core={originX:x-129,originZ:z-128,cell:2,w:129,h:129,heights:new Float32Array(129*129)};
  const layer=createStreetLayer(graphFixture(),flat,[],core);
  const sample=t=>Array.from(t.sample(x,z,new Float64Array(5))).slice(0,3);
  assert.deepEqual(sample(layer.tile(tx,tz)),sample(layer.tile(tx,tz-1)));
});

test('opposite walk returns are lowered on both axes at 38th and Noriega',()=>{
  const g=graphFixture();
  const layer=createStreetLayer(g,{x0:0,z0:0,step:8,w:2,h:2,heights:new Float32Array(4)});
  for(const [id,end] of [[9870,1],[9871,0],[22360,1],[22361,0]]){
    const e=g.edge(id),station=e.crossings[end]/100;
    assert.ok(station>0,`marked ${e.name} arm ${id}`);
    const t=end?e.length-station:station;
    for(const sign of [-1,1]){
      let lift=null;
      for(let d=0;d<=35;d+=.1){
        const x=e.ax+t*e.ux-sign*d*e.uz,z=e.az+t*e.uz+sign*d*e.ux;
        const v=layer.tile(Math.floor(x/64),Math.floor(z/64)).sample(x,z,new Float64Array(5));
        if(v[0]>=0&&v[1]<=0){lift=v[2];break;}
      }
      assert.ok(lift!==null&&lift<=.04,`${id} side ${sign}: ${lift}`);
    }
  }
});

test('the raised walk at -2880,5057 shares its lift across the tile edge',()=>{
  const g=graphFixture(),layer=createStreetLayer(g,{x0:0,z0:0,step:8,w:2,h:2,heights:new Float32Array(4)});
  const samples=[-.001,.001].map(d=>{
    const x=-2880+d,z=5057;
    return layer.tile(Math.floor(x/64),Math.floor(z/64)).sample(x,z,new Float64Array(5));
  });
  assert.ok(samples.every(v=>v[0]>=0&&v[1]<=0));
  assert.ok(Math.abs(samples[0][2]-samples[1][2])<.005);
});

test('the west join loft carries both the downtown kerb and its raised grass into worker geometry',()=>{
  const graph=graphFixture(),x=-2523.06,tx=Math.floor(x/64),tz=23;
  const edge=Array.from({length:graph.count},(_,i)=>graph.edge(i)).find(e=>e.name==='FELL ST'&&e.ax===-2523);
  const boundary=edge.az+.13;
  graph.downtownSampler={cityGround(x,z,out){
    out.height=z>boundary?40.16:40;out.surface=z>boundary?'grass':'pavement';return out;
  }};
  const grid={x0:-2688,z0:1344,step:8,w:33,h:33,heights:new Float32Array(1089).fill(40)};
  const layer=createStreetLayer(graph,grid),prep=layer.preparePacket(tx,tz);
  let packet=prep.next();while(!packet.done)packet=prep.next();
  const parts=buildStreetBuffers(buildWorkerTile(structuredClone(packet.value)).workPacket());
  for(const [offset,surface,index] of [[-.11,'pavement',0],[.11,'grass',6]]){
    const z=boundary+offset,out={height:40,plane:{dx:0,dz:0}};
    layer.apply(x,z,out);
    const y=triangleHeight(parts[index].positions,x,z);
    assert.equal(out.surface,surface);
    assert.ok(y!==null&&Math.abs(out.height-y)<.002);
    assert.ok(Math.abs(out.height-(index===6?40.16:40))<.02);
  }
});

// Shoot vertical rays at the actual Float32 world triangles. This does not call the
// field classifier to choose the face: the sampled point must be inside its three edges.
function triangleHeight(triangles,x,z){
  for(let k=0;k<triangles.length;k+=9){
    const ax=triangles[k],az=triangles[k+2],bx=triangles[k+3]-ax,bz=triangles[k+5]-az;
    const cx=triangles[k+6]-ax,cz=triangles[k+8]-az,det=bx*cz-bz*cx;
    if(Math.abs(det)<1e-8)continue;
    const u=((x-ax)*cz-(z-az)*cx)/det,v=(bx*(z-az)-bz*(x-ax))/det;
    if(u>=0 && v>=0 && u+v<=1)return triangles[k+1]+(triangles[k+4]-triangles[k+1])*u+(triangles[k+7]-triangles[k+1])*v;
  }
  return null;
}
for(const [place,x,z] of [['Sunset',-8250,3971],['Alamo Square',-2721,1389],['Portola',-2173,6680]]){
  test(`${place}: drawing and contact agree across streets, corners and lots on sloping terrain`,()=>{
    const tx=Math.floor(x/64),tz=Math.floor(z/64),x0=tx*64,z0=tz*64;
    const grid={x0:x0-8,z0:z0-8,w:11,h:11,step:8,heights:Float32Array.from({length:121},(_,i)=>18+i%11*1.5+Math.floor(i/11)*.75)};
    const layer=createStreetLayer(graphFixture(),grid),tile=layer.tile(tx,tz);
    assert.ok(tile,'chosen location has street data');
    const [roads,walks,kerb]=tile.geometry().slice(0,3).map(a=>Float32Array.from(a));
    let roadHits=0,walkHits=0;
    for(let dz=.347;dz<64;dz+=.919)for(let dx=.463;dx<64;dx+=.847){
      const ground=18+(dx+8)*1.5/8+(dz+8)*.75/8;
      const actual={height:ground,plane:{dx:1.5/8,dz:.75/8,y:ground}};
      layer.apply(x0+dx,z0+dz,actual);
      const h=triangleHeight(walks,x0+dx,z0+dz)??triangleHeight(kerb,x0+dx,z0+dz);
      if(h!==null)walkHits++;
      else if(triangleHeight(roads,x0+dx,z0+dz)!==null)roadHits++;
      assert.ok(Math.abs(actual.height-(h??ground))<.001,`x ${x0+dx}, z ${z0+dz}`);
    }
    assert.ok(roadHits>20 && walkHits>20,`road ${roadHits}, walk ${walkHits}`);
  });
}

for(const [name,x,z,nx,nz] of [
  ['Moraga',-5511.74600734,3551.33786105,-.99861,.05263],
  ['West Portal',-5934.78237520,5686.32342498,.7,.714]
])test(`${name}: both sides of the fitted edge support the submitted tops`,()=>{
  const tx=Math.floor(x/64),tz=Math.floor(z/64);
  const grid={x0:tx*64-8,z0:tz*64-8,w:11,h:11,step:8,heights:new Float32Array(121).fill(95)};
  const layer=createStreetLayer(graphFixture(),grid);
  if(name==='West Portal')layer.registerWalkFace({x:-5923.399902,z:5691.200195,w:22.1,d:7.9,rot:2.38689995});
  const tile=layer.tile(tx,tz),buffers=buildStreetBuffers(tile.workPacket());
  for(const side of [-1,1]){
    const px=x+.01*side*nx,pz=z+.01*side*nz,contact={height:95,plane:{dx:0,dz:0}};
    layer.apply(px,pz,contact);
    const heights=buffers.slice(0,3).map(b=>b&&triangleHeight(b.positions,px,pz)).filter(Number.isFinite);
    assert.ok(heights.length>0&&Math.abs(Math.max(...heights)-contact.height)<.01);
  }
  if(name==='Moraga'){
    const faces=buffers[2].positions;
    let nearest=Infinity;
    for(let k=0;k<faces.length;k+=9){
      const section=[];
      for(let j=0;j<3;j++){
        const i=k+3*j,h=k+3*((j+1)%3),y=95.075;
        if((faces[i+1]<y)===(faces[h+1]<y))continue;
        const t=(y-faces[i+1])/(faces[h+1]-faces[i+1]);
        section.push([faces[i]+t*(faces[h]-faces[i]),faces[i+2]+t*(faces[h+2]-faces[i+2])]);
      }
      if(section.length!==2)continue;
      const [[ax,az],[bx,bz]]=section,dx=bx-ax,dz=bz-az;
      if(dx===0&&dz===0)continue;
      const t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz)));
      nearest=Math.min(nearest,Math.hypot(x-ax-t*dx,z-az-t*dz));
    }
    assert.ok(nearest<=.02,`closest submitted face ${nearest} m`);
  }
});
