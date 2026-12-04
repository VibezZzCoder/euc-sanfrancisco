// Full-only street-tree corrections. No network, graphics or random state.
import fs from 'node:fs';
import {gzipSync} from 'node:zlib';
import {streetGraph,createStreetLayer} from '../js/sf-region-streets.js';
import {pointInRing} from './geo-base.mjs';

const root=new URL('../data/region/',import.meta.url);
function binary(name){
  const data=fs.readFileSync(name==='streets.bin' && process.env.STREET_BAKE_OUT?
    `${process.env.STREET_BAKE_OUT}/${name}`:new URL(name,root));
  const offset=8+data.readUInt32LE(4);
  return {header:JSON.parse(data.toString('utf8',8,offset)),buf:data.buffer.slice(data.byteOffset,data.byteOffset+data.length),offset};
}
const graph=streetGraph(binary('streets.bin')),source=binary('trees.bin');
const trees=new Float32Array(source.buf,source.offset);
const flat={x0:-12000,z0:-6000,step:8,w:2,h:2,heights:new Float32Array(4)};
// Terrain heights have no effect on the footprint. Use the actual seam resolution.
const layer=createStreetLayer(graph,flat,[],{originX:-2584,originZ:-2892,w:2,h:2,cell:2,heights:flat.heights});
const blockKey=(x,z,size)=>Math.floor(x/size)*4096+Math.floor(z/size);
const boxes=new Map();
const manifest=JSON.parse(fs.readFileSync(new URL('manifest.json',root)));
for(const file of manifest.buildings.files){
  const b=binary(file.url.split('/').pop()),v=new Int32Array(b.buf,b.offset);
  for(let i=0;i<v.length;i+=7){
    const x=b.header.originX+v[i]/10,z=b.header.originZ+v[i+1]/10;
    const w=v[i+4]/20,d=v[i+5]/20,c=Math.cos(v[i+6]/10000),s=Math.sin(v[i+6]/10000);
    const box={x,z,w,d,c,s},rx=Math.abs(c*w)+Math.abs(s*d)+2,rz=Math.abs(s*w)+Math.abs(c*d)+2;
    for(let a=Math.floor((x-rx)/64);a<=Math.floor((x+rx)/64);a++)for(let j=Math.floor((z-rz)/64);j<=Math.floor((z+rz)/64);j++){
      const key=a*4096+j;
      if(!boxes.has(key))boxes.set(key,[]);
      boxes.get(key).push(box);
    }
  }
}
function buildingClear(x,z,r){
  return !(boxes.get(blockKey(x,z,64))??[]).some(b=>{
    const dx=x-b.x,dz=z-b.z;
    return Math.hypot(Math.max(0,Math.abs(dx*b.c-dz*b.s)-b.w),Math.max(0,Math.abs(dx*b.s+dz*b.c)-b.d))<r+.6;
  });
}
const edges=Array.from({length:graph.count},(_,i)=>graph.edge(i)),probe=new Float64Array(5);
const section=(x,z)=>graph.buckets.get(blockKey(x,z,64))??[];
function field(x,z){
  if(layer.coreOwns(x,z))return null;
  const tile=layer.tile(Math.floor(x/64),Math.floor(z/64));
  if(!tile)return null;
  tile.sample(x,z,probe);
  return probe;
}
function corner(x,z,ids){
  for(const id of ids){
    const e=edges[id];
    const gapA=Math.abs(e.crossings?.[0])/100+3.75||e.half+6;
    const gapB=Math.abs(e.crossings?.[1])/100+3.75||e.half+6;
    if(graph.degree[e.a]>=3 && Math.hypot(x-e.ax,z-e.az)<gapA ||
       graph.degree[e.b]>=3 && Math.hypot(x-e.bx,z-e.bz)<gapB)return true;
  }
  return false;
}
function classify(x,z,r){
  const f=field(x,z);
  const outside=!f || f[1]>r+.6;
  if(!outside && (f[0]<r+.6 || f[1]>-r-.5 || f[2]<.115 || corner(x,z,section(x,z)) || !buildingClear(x,z,r)))return 'conflict';
  // A large trunk can reach a neighbouring two-metre corner facet even when its
  // centre is on a four-metre tile. Inspect a circumscribed footprint as well.
  for(const [dx,dz] of rim){
    const v=field(x+dx*(r+.15),z+dz*(r+.15));
    if(v && v[0]<.12 && v[1]<.12)return 'conflict';
    if(!outside && (!v || v[1]>-.12 || v[2]<.11))return 'conflict';
  }
  return outside?'outside':'walk';
}
const rim=Array.from({length:8},(_,i)=>[Math.cos(i*Math.PI/4),Math.sin(i*Math.PI/4)]);
const occupied=new Map();
function reserve(x,z){
  const key=blockKey(x,z,8);
  if(!occupied.has(key))occupied.set(key,[]);
  occupied.get(key).push([x,z]);
}
function spaced(x,z){
  for(let i=Math.floor(x/8)-1;i<=Math.floor(x/8)+1;i++)for(let j=Math.floor(z/8)-1;j<=Math.floor(z/8)+1;j++)
    if(occupied.get(i*4096+j)?.some(([a,b])=>Math.hypot(x-a,z-b)<6))return false;
  return true;
}
const places=fs.readFileSync(new URL('../js/sf-places.js',import.meta.url),'utf8');
const districts=JSON.parse(places.slice(places.indexOf(' = {')+3).trim().replace(/;$/,'')).neighborhoods;
function district(x,z){
  return districts.find(n=>{
    const [a,b,c,d]=n.bounds;
    return x>=a&&x<=c&&z>=b&&z<=d && n.polygons.some(p=>pointInRing(x,z,p[0])&&!p.slice(1).some(h=>pointInRing(x,z,h)));
  })?.name??'Outside named districts';
}
const pending=[],walks=[],edits=[];
const byDistrict=Object.fromEntries(districts.map(d=>[d.name,{moved:0,dropped:0}]));
// Spatial order makes the shared runtime footprint cache effective. Existing safe trees have priority.
const sorted=Array.from({length:trees.length/4},(_,i)=>i).sort((a,b)=>
  blockKey(trees[a*4],trees[a*4+2],64)-blockKey(trees[b*4],trees[b*4+2],64)||a-b);
for(const i of sorted){
  const x=trees[4*i],z=trees[4*i+2],kind=classify(x,z,Math.max(.08,trees[4*i+3]*.022));
  if(kind==='outside')reserve(x,z);
  else (kind==='walk'?walks:pending).push(i);
}
for(const i of walks){
  const x=trees[4*i],z=trees[4*i+2];
  if(spaced(x,z))reserve(x,z);else pending.push(i);
}
for(const i of pending){
  const x=trees[4*i],z=trees[4*i+2],r=Math.max(.08,trees[4*i+3]*.022);
  let best=24**2,site=null;
  for(const id of section(x,z)){
    const e=edges[id],along=(x-e.ax)*e.ux+(z-e.az)*e.uz;
    for(const side of [-1,1]){
      const offset=side*((side<0?e.curbLeft:e.curbRight)+Math.max(1,r+.65));
      for(let t=Math.max(1,Math.ceil(along-24));t<=Math.min(e.length-1,along+24);t++){
        const px=Math.fround(Math.round((e.ax+t*e.ux-offset*e.uz)*100)/100);
        const pz=Math.fround(Math.round((e.az+t*e.uz+offset*e.ux)*100)/100);
        const dist=(px-x)**2+(pz-z)**2;
        if(dist>=best || !spaced(px,pz) || classify(px,pz,r)!=='walk')continue;
        best=dist;site=[px,pz];
      }
    }
  }
  const row=byDistrict[district(x,z)]??={moved:0,dropped:0};
  if(site){reserve(...site);edits.push([i,...site.map(n=>Math.round(n*100))]);row.moved++;}
  else {edits.push([i,0x7fffffff,0]);row.dropped++;}
}
edits.sort((a,b)=>a[0]-b[0]);
const header=Buffer.from(JSON.stringify({format:'sf-street-tree-edits',version:1,sourceCount:trees.length/4,byDistrict}));
const length=Math.ceil(header.length/4)*4,bytes=Buffer.alloc(8+length+edits.length*12);
bytes.write('SFB1');bytes.writeUInt32LE(length,4);bytes.fill(32,8,8+length);header.copy(bytes,8);
for(let i=0;i<edits.length;i++)for(let c=0;c<3;c++)bytes.writeInt32LE(edits[i][c],8+length+12*i+c*4);
for(const [name,data] of [['street-trees.bin',bytes],['street-trees.bin.gz',gzipSync(bytes,{level:9})]]){
  const file=process.env.STREET_BAKE_OUT?`${process.env.STREET_BAKE_OUT}/${name}`:new URL(name,root);
  if(process.argv.includes('--check')){if(!data.equals(fs.readFileSync(file)))throw Error(`Stale ${name}`);}
  else fs.writeFileSync(file,data);
}
console.log(JSON.stringify({sources:trees.length/4,edits:edits.length,byDistrict},null,2));
