import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {createStreetLayer,streetGraph} from '../js/sf-region-streets.js';

function binary(name){
  const file=fs.readFileSync(name!=='trees' && process.env.STREET_BAKE_OUT?
    `${process.env.STREET_BAKE_OUT}/${name}.bin`:new URL(`../data/region/${name}.bin`,import.meta.url));
  const offset=8+file.readUInt32LE(4);
  return {header:JSON.parse(file.toString('utf8',8,offset)),offset,
    buf:file.buffer.slice(file.byteOffset,file.byteOffset+file.length)};
}
function touchesTriangle(x,z,r,tri,k){
  let positive=false,negative=false;
  for(let i=0;i<3;i++){
    const a=k+3*i,b=k+3*((i+1)%3);
    const dx=tri[b]-tri[a],dz=tri[b+2]-tri[a+2],rx=x-tri[a],rz=z-tri[a+2];
    const d=dx*dx+dz*dz;
    if(!d)continue;
    const t=Math.min(1,Math.max(0,(dx*rx+dz*rz)/d));
    if((rx-t*dx)**2+(rz-t*dz)**2<=r*r)return true;
    const cross=dx*rz-dz*rx;
    if(cross>0)positive=true;
    if(cross<0)negative=true;
  }
  return !(positive&&negative);
}
test('every retained regional trunk clears every baked road and paint triangle',()=>{
  const src=binary('trees'),tree=new Float32Array(src.buf,src.offset);
  const edits=binary('street-trees'),ops=new Int32Array(edits.buf,edits.offset);
  const graph=streetGraph(binary('streets'));
  const flat={x0:0,z0:0,step:8,w:2,h:2,heights:new Float32Array(4)};
  const layer=createStreetLayer(graph,flat,[],{originX:0,originZ:0,cell:2,w:2,h:2,heights:flat.heights});
  const groups=new Map(),counts={moved:0,dropped:0,unchanged:0};
  let j=0;
  for(let i=0;i<tree.length/4;i++){
    let x=tree[i*4],z=tree[i*4+2];
    if(j<ops.length && ops[j]===i){
      const east=ops[j+1],south=ops[j+2];j+=3;
      if(east===0x7fffffff){counts.dropped++;continue;}
      counts.moved++;x=Math.fround(east/100);z=Math.fround(south/100);
    }else counts.unchanged++;
    const r=Math.max(.08,.022*tree[4*i+3]);
    for(let a=Math.floor((x-r)/64);a<=Math.floor((x+r)/64);a++)for(let b=Math.floor((z-r)/64);b<=Math.floor((z+r)/64);b++){
      const key=a*4096+b;
      if(!graph.buckets.has(key))continue;
      if(!groups.has(key))groups.set(key,{a,b,sites:[]});
      groups.get(key).sites.push({i,x,z,r});
    }
  }
  assert.equal(j,ops.length);
  for(const action of ['moved','dropped'])
    assert.equal(counts[action],Object.values(edits.header.byDistrict).reduce((n,d)=>n+d[action],0));
  assert.equal(counts.unchanged+counts.moved+counts.dropped,src.header.count);
  let contacts=0,first=null;
  for(const {a,b,sites} of groups.values()){
    const tile=layer.tile(a,b),f=new Float64Array(5);
    for(const tree of sites){
      if(Math.floor(tree.x/64)!==a||Math.floor(tree.z/64)!==b||layer.coreOwns(tree.x,tree.z))continue;
      tile.sample(tree.x,tree.z,f);
      if(f[1]<=0){
        assert.ok(f[2]>=.115,`Trunk ${tree.i} in a driveway/ramp`);
        assert.ok(f[1]<-tree.r-.49,`Trunk ${tree.i} against rear sidewalk edge`);
      }
    }
    const [road,,,white,yellow]=tile.geometry();
    for(const triangles of [road,white,yellow])for(let k=0;k<triangles.length;k+=9){
      const ax=triangles[k],az=triangles[k+2],bx=triangles[k+3],bz=triangles[k+5],cx=triangles[k+6],cz=triangles[k+8];
      if(Math.abs((bx-ax)*(cz-az)-(bz-az)*(cx-ax))<1e-8)continue;
      const x0=Math.min(ax,bx,cx),x1=Math.max(ax,bx,cx),z0=Math.min(az,bz,cz),z1=Math.max(az,bz,cz);
      for(const s of sites){
        if(s.x+s.r<x0 || s.x-s.r>x1 || s.z+s.r<z0 || s.z-s.r>z1)continue;
        if(touchesTriangle(s.x,s.z,s.r,triangles,k)){contacts++;first??={...s,paint:triangles!==road};}
      }
    }
  }
  console.log(JSON.stringify({sources:src.header.count,...counts,contacts,first}));
  assert.equal(contacts,0,JSON.stringify(first));
});
