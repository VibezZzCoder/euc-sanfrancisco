// Outer street life (Full tier only): lamp standards and kerb parking placed by rule along the regional street
// graph. `node tools/build-outer-streetlife.mjs [--check]`. No network, graphics or random state.
// Two outputs, each stamped with the data it reads: data/region/lamps.bin and data/region/parking-outer.bin.
// Every pole is checked against the street layer's own classification of the ground (raised walk,
// clear of the kerb face, ramps, driveway dips, trunks and building boxes). Runtime adds heights.
// The header stamps only the data this bake reads; --check regenerates and compares the bytes.
import fs from 'node:fs';
import crypto from 'node:crypto';
import zlib,{gzipSync} from 'node:zlib';
import {streetGraph,createStreetLayer} from '../js/sf-region-streets.js';
import {LAMP_KINDS} from '../js/sf-outer-lamps.js';
import {decodeHouseFronts} from '../js/sf-house-data.js';
import {lotCount} from '../js/sf-region-houses.js';
import {toWorld} from './geo-base.mjs';
import {peakBuildingIds,isSutroMast} from '../js/sf-house-street-config.js';
import {jChurch} from '../js/sf-hills-plan.js';

const root=new URL('../data/region/',import.meta.url);
const inputs={};
function read(name,base=root){
  const data=fs.readFileSync(new URL(name,base));
  inputs[name]=crypto.createHash('sha256').update(data).digest('hex');
  return data;
}
function binary(name){
  const data=read(name),offset=8+data.readUInt32LE(4);
  return {header:JSON.parse(data.toString('utf8',8,offset)),buf:data.buffer.slice(data.byteOffset,data.byteOffset+data.length),offset};
}
const graph=streetGraph(binary('streets.bin'));
const flat={x0:-12000,z0:-6000,step:8,w:2,h:2,heights:new Float32Array(4)};
// Heights do not change the plan classification. Use the actual seam resolution.
const layer=createStreetLayer(graph,flat,[],{originX:-2584,originZ:-2892,w:2,h:2,cell:2,heights:flat.heights});
const key=(x,z,size)=>Math.floor(x/size)*4096+Math.floor(z/size);

// Trunks as the runtime places them (inventory, forest and park trees after the street-tree edits).
const treeSource=binary('trees.bin'),trees=new Float32Array(treeSource.buf,treeSource.offset).slice();
{
  const edits=binary('street-trees.bin'),ops=new Int32Array(edits.buf,edits.offset);
  for(let j=0;j<ops.length;j+=3){
    const k=ops[j]*4;
    if(ops[j+1]===0x7fffffff){trees[k]=NaN;continue;}
    trees[k]=ops[j+1]/100;trees[k+2]=ops[j+2]/100;
  }
}
const trunks=new Map();
for(let k=0;k<trees.length;k+=4){
  if(!Number.isFinite(trees[k]))continue;
  const c=key(trees[k],trees[k+2],8);
  if(!trunks.has(c))trunks.set(c,[]);
  trunks.get(c).push(trees[k],trees[k+2],Math.max(.08,trees[k+3]*.022));
}
function trunkClear(x,z,r){
  for(let i=Math.floor(x/8)-1;i<=Math.floor(x/8)+1;i++)for(let j=Math.floor(z/8)-1;j<=Math.floor(z/8)+1;j++){
    const t=trunks.get(i*4096+j);
    if(t)for(let n=0;n<t.length;n+=3)if(Math.hypot(x-t[n],z-t[n+1])<r+t[n+2]+1.1)return false;
  }
  return true;
}
const manifest=JSON.parse(read('manifest.json'));
const boxes=new Map();
for(const file of manifest.buildings.files){
  const b=binary(file.url.split('/').pop()),v=new Int32Array(b.buf,b.offset);
  for(let i=0;i<v.length;i+=7){
    const x=b.header.originX+v[i]/10,z=b.header.originZ+v[i+1]/10;
    const w=v[i+4]/20,d=v[i+5]/20,c=Math.cos(v[i+6]/10000),s=Math.sin(v[i+6]/10000);
    const box={x,z,w,d,c,s},rx=Math.abs(c*w)+Math.abs(s*d)+2,rz=Math.abs(s*w)+Math.abs(c*d)+2;
    for(let a=Math.floor((x-rx)/64);a<=Math.floor((x+rx)/64);a++)for(let j=Math.floor((z-rz)/64);j<=Math.floor((z+rz)/64);j++){
      const k=a*4096+j;
      if(!boxes.has(k))boxes.set(k,[]);
      boxes.get(k).push(box);
    }
  }
}
// House fronts (refitted thresholds, js/sf-house-data.js): every lot of a street face is a front point
// (for the 30 m rule and the shop flag); every open lot of a house kind with a garage band (kinds 0-3 and 5;
// shops and flats have none) is a garage door exactly where the house material paints one (js/sf-region-houses.js
// `carriageDoor`, tools/build-house-atlas.py): kinds 1, 2 and 5 always, kinds 0 and 3 on odd panel variants only.
// The driveway runs from that door straight to the nearest kerb it faces. Every open lot's entrance (door at
// 0.3 of the lot from its centre, 1.5 m wide) gives a walkway mouth that a lamp pole keeps clear of.
// Buildings the Full runtime removes (main.js loadHouseCity rules) have no front: the street exclusions, the
// Twin Peaks peak structures, the two summit records, the Palace and Concourse replacements and the Sutro mast.
// The ordinals are read from the modules that own them; the header stamps the resulting list, not the files.
const ownedSet=(file,pattern)=>{
  const text=fs.readFileSync(new URL(file,import.meta.url),'utf8'),m=text.match(pattern);
  if(!m)throw Error(`No building ordinals in ${file}`);
  return JSON.parse('['+m[1]+']');
};
const removed=new Set([...graph.excludedBuildings,...peakBuildingIds,103147,103148,
  ...ownedSet('../js/sf-palace.js',/palaceBuildingIds=new Set\(\[([\d,]+)\]\)/),
  ...ownedSet('../js/sf-gg-concourse.js',/replacedHouses=new Set\(\[([\d,]+)\]\)/)]);
const fronts=decodeHouseFronts(binary('house-fronts.bin'));
const frontView=new DataView(fronts.buf,fronts.offset),entryBytes=new Uint8Array(fronts.buf,fronts.offset+fronts.header.count*24);
const frontCells=new Map(),garages=[],walkways=[];
const f32=Math.fround,fract=v=>v-Math.floor(v);
// The material's panel variant, in the shader's Float32 arithmetic: floor(fract(seed * 0.38197) * 4).
const variantOf=seed=>Math.floor(f32(fract(f32(seed*f32(.38197)))*4));
{
  let ordinal=0;
  for(const file of manifest.buildings.files){
    const b=binary(file.url.split('/').pop()),v=new Int32Array(b.buf,b.offset);
    for(let i=0;i<v.length;i+=7,ordinal++){
      const off=ordinal*24,kind=frontView.getUint8(off+1),face=frontView.getUint8(off+2),corner=frontView.getUint8(off+3);
      const x=b.header.originX+v[i]/10,z=b.header.originZ+v[i+1]/10,bw=v[i+4]/10,bd=v[i+5]/10,rot=v[i+6]/10000+face*Math.PI/2;
      if(removed.has(ordinal)||isSutroMast({x,z,w:bw,d:bd,height:(v[i+3]-v[i+2])/10,sourceOrdinal:ordinal}))continue;
      const w=face%2?bd:bw,d=face%2?bw:bd,mainX=Math.sin(rot),mainZ=Math.cos(rot);
      const span=frontView.getUint16(off+14,true)*.01,start=frontView.getUint32(off+20,true),mainCount=lotCount(w,kind,span);
      for(const secondary of corner?[false,true]:[false]){
        const turn=corner===1?1:-1,nx=secondary?turn*mainZ:mainX,nz=secondary?-turn*mainX:mainZ;
        const width=secondary?d:w,depth=secondary?w:d,count=secondary?lotCount(width,kind):mainCount,unit=width/count;
        for(let lot=0;lot<count;lot++){
          const offset=(lot+.5)*unit-width/2,px=x+nz*offset+nx*depth/2,pz=z-nx*offset+nz*depth/2;
          const c=key(px,pz,32);
          if(!frontCells.has(c))frontCells.set(c,[]);
          frontCells.get(c).push(px,pz,kind);
          const row=4*(start+(secondary?mainCount:0)+lot);
          if(kind===4||kind>5||row+3>=entryBytes.length||!(entryBytes[row+1]&128))continue;
          const sign=entryBytes[row+3]>>7?-1:1,door=sign*.3*unit;
          walkways.push({x:px+nz*door,z:pz-nx*door,nx,nz,half:.75});
          const seed=(frontView.getUint16(off+18,true)%977+lot)%1024;
          const carriage=kind===1||kind===2||kind===5||(kind===0||kind===3)&&variantOf(seed)%2===1;
          if(!carriage)continue;
          const along=sign*-.2*unit,half=Math.min(1.5,unit*.24);
          garages.push({x:px+nz*along,z:pz-nx*along,nx,nz,half});
        }
      }
    }
  }
}
// The nearest front within r metres: its kind, or -1.
function frontNear(x,z,r){
  let best=r*r,kind=-1;
  for(let i=Math.floor((x-r)/32);i<=Math.floor((x+r)/32);i++)for(let j=Math.floor((z-r)/32);j<=Math.floor((z+r)/32);j++){
    const f=frontCells.get(i*4096+j);
    if(f)for(let n=0;n<f.length;n+=3){const d=(f[n]-x)**2+(f[n+1]-z)**2;if(d<best){best=d;kind=f[n+2];}}
  }
  return kind;
}
// Kerb intervals [from, to] (link stations) per link side that must stay clear: driveways, no-parking kerbs.
const sideKey=(id,side)=>id*2+(side>0?1:0);
const driveways=new Map(),noParking=new Map(),walkMouths=new Map();
function block(map,id,side,a,b){
  const k=sideKey(id,side);
  if(!map.has(k))map.set(k,[]);
  map.get(k).push(a,b);
}
function blocked(map,id,side,a,b){
  const list=map.get(sideKey(id,side));
  if(list)for(let i=0;i<list.length;i+=2)if(a<list[i+1]&&b>list[i])return true;
  return false;
}
let drivewayCount=0,walkwayCount=0;
// The kerb a front faces: the nearest link side whose walk it backs onto, with its outward normal facing the street.
function facedKerb(g){
  let best=null;
  for(const id of graph.buckets.get(key(g.x,g.z,64))??[]){
    const e=graph.edge(id);
    if(e.footway)continue;
    const rx=g.x-e.ax,rz=g.z-e.az,t=rx*e.ux+rz*e.uz,lat=-rx*e.uz+rz*e.ux,side=lat<0?-1:1;
    const kerb=side<0?e.curbLeft:e.curbRight,outer=side<0?e.left:e.right;
    if(t<-2||t>e.length+2||Math.abs(lat)<kerb-.3||Math.abs(lat)>outer+8)continue;
    // The door must face the street: its outward normal points back across the walk to this kerb.
    if(g.nx*e.uz*side-g.nz*e.ux*side<.7)continue;
    const miss=Math.abs(Math.abs(lat)-outer);
    if(!best||miss<best.miss)best={id,side,t,miss};
  }
  return best;
}
for(const g of garages){
  const best=facedKerb(g);
  if(!best)continue;
  // The door's own width plus a half-metre kerb cut each side.
  block(driveways,best.id,best.side,best.t-g.half-.5,best.t+g.half+.5);
  drivewayCount++;
}
for(const g of walkways){
  const best=facedKerb(g);
  if(!best)continue;
  block(walkMouths,best.id,best.side,best.t-g.half,best.t+g.half);
  walkwayCount++;
}
function buildingClear(x,z,r){
  return !(boxes.get(key(x,z,64))??[]).some(b=>{
    const dx=x-b.x,dz=z-b.z;
    return Math.hypot(Math.max(0,Math.abs(dx*b.c-dz*b.s)-b.w),Math.max(0,Math.abs(dx*b.s+dz*b.c)-b.d))<r+.4;
  });
}
const probe=new Float64Array(5);
function field(x,z){
  if(layer.coreOwns(x,z))return null;
  const tile=layer.tile(Math.floor(x/64),Math.floor(z/64));
  if(!tile)return null;
  tile.sample(x,z,probe);
  return probe;
}
const isRoad=v=>v!==null&&v[0]<0;
// A roadside kerb, not an island's: past the kerb face the drawn field must stay off the carriageway (walk, verge,
// site, lot or the core) for ISLAND metres. Chosen from the measured distribution: see provenance/outer-streetlife.md.
const ISLAND=+(process.env.STREETLIFE_ISLAND??6),MEDIAN=45;
function roadAgain(x,z,nx,nz,from,to){
  for(let d=from;d<=to;d+=.1)if(isRoad(field(x+nx*d,z+nz*d)))return d;
  return Infinity;
}
// Street links by 32 m cell (segment box + 20 m): the street whose carriageway a point lies on is the nearest centreline.
const edgeCells=new Map();
for(let id=0;id<graph.count;id++){
  const e=graph.edge(id);
  for(let i=Math.floor((Math.min(e.ax,e.bx)-20)/32);i<=Math.floor((Math.max(e.ax,e.bx)+20)/32);i++)
    for(let j=Math.floor((Math.min(e.az,e.bz)-20)/32);j<=Math.floor((Math.max(e.az,e.bz)+20)/32);j++){
      const k=i*8192+j;(edgeCells.get(k)??edgeCells.set(k,[]).get(k)).push(id);
    }
}
function streetAt(x,z){
  let best=null,bd=Infinity;
  for(const id of edgeCells.get(Math.floor(x/32)*8192+Math.floor(z/32))??[]){
    const e=graph.edge(id),vx=e.bx-e.ax,vz=e.bz-e.az,t=Math.max(0,Math.min(1,((x-e.ax)*vx+(z-e.az)*vz)/(vx*vx+vz*vz||1)));
    const d=Math.hypot(e.ax+t*vx-x,e.az+t*vz-z);if(d<bd){bd=d;best=e;}
  }
  return best;
}
// A median of a divided road: the same street's other carriageway within MEDIAN metres past the kerb face, with
// nothing built in between (a greenbelt to a parallel street of another name, or back-to-back lots, is no median).
function medianOf(e,x,z,nx,nz,from){
  for(let d=from;d<=from+MEDIAN;d+=.5){
    const px=x+nx*d,pz=z+nz*d;
    if(!buildingClear(px,pz,0))return false;
    if(isRoad(field(px,pz)))return streetAt(px,pz)?.name===e.name;
  }
  return false;
}
// ---- Sites, decks and arrivals (provenance/outer-sites.json.gz, captured from the built game by
// tools/capture-outer-sites.py; its own --check says whether it is fresh) ----
// A registered street site owns its outline: no lamp and no parked car inside it, none on a street it replaces.
// The keep-clear outlines (registered with the height range -1000..-999 so that height-aware queries ignore them)
// exist to clear baked things: they act here, at the source. A deck's outline: no lamp inside it (a standard under
// a deck would pierce it) and no parked car on the deck's own links; the streets beneath keep their parking.
// A map arrival keeps its run-out clear (2 m behind to 27 m ahead of the wheel, 1.5 m either side of its line).
const siteCapture=JSON.parse(zlib.gunzipSync(read('../../provenance/outer-sites.json.gz')));
if(siteCapture.format!=='sf-outer-sites'||!siteCapture.sites?.length)throw Error('Invalid outer site capture');
// Stamp the capture's content, not its own input stamp: a script-only change elsewhere re-stamps the capture without
// changing a site, and must not make this bake (and the paths bake after it) stale.
{const {inputs:_,...content}=siteCapture;inputs['../../provenance/outer-sites.json.gz']=crypto.createHash('sha256').update(JSON.stringify(content)).digest('hex');}
const deckEdges=new Map(siteCapture.decks.map(d=>[d.id,new Set(d.edges)]));
const siteRings=new Map(),replacedCNNs=new Set();
for(const s of siteCapture.sites){
  for(const c of s.replacesCNNs)replacedCNNs.add(c);
  const deck=s.id.match(/^deck-(.+)-keep-clear$/)?.[1];
  if(deck!==undefined&&!deckEdges.has(deck))throw Error(`Deck ${deck} has no captured links`);
  for(const {ring} of s.rings){
    const xs=ring.map(p=>p[0]),zs=ring.map(p=>p[1]);
    const r={ring,box:[Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs)],deck:deck===undefined?null:deckEdges.get(deck)};
    for(let i=Math.floor(r.box[0]/64);i<=Math.floor(r.box[2]/64);i++)for(let j=Math.floor(r.box[1]/64);j<=Math.floor(r.box[3]/64);j++){
      const k=i*4096+j;if(!siteRings.has(k))siteRings.set(k,[]);siteRings.get(k).push(r);
    }
  }
}
function inRing(ring,x,z){
  let hit=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){const [a,b]=ring[i],[c,d]=ring[j];if((b>z)!==(d>z)&&x<a+(c-a)*(z-b)/(d-b))hit=!hit;}
  return hit;
}
// 'site' | 'deck' | null. A lamp (link null) is dropped by every outline; a parked car only on a deck's own link.
function siteAt(x,z,link){
  for(const r of siteRings.get(key(x,z,64))??[]){
    if(x<r.box[0]||x>r.box[2]||z<r.box[1]||z>r.box[3]||!inRing(r.ring,x,z))continue;
    if(!r.deck)return 'site';
    if(link===null||r.deck.has(link))return 'deck';
  }
  return null;
}
const runouts=siteCapture.arrivals.map(a=>{const ux=Math.sin(a.heading),uz=Math.cos(a.heading);
  return {x:a.x+ux*12.5,z:a.z+uz*12.5,ux,uz,hl:14.5,hw:1.5};});
function inRunout(x,z,margin){
  for(const r of runouts){const dx=x-r.x,dz=z-r.z;
    if(Math.abs(dx*r.ux+dz*r.uz)<=r.hl+margin&&Math.abs(dz*r.ux-dx*r.uz)<=r.hw+margin)return true;}
  return false;
}
// A lamp standard also keeps out of an arrival's first picture: 3 m either side of its line, 2 m behind to 12 m ahead
// (the Mission Dolores pole 2.3 m beside the line, 4.2 m ahead, stood in the frame of the church fronts).
function inArrivalFrame(x,z){
  for(const a of siteCapture.arrivals){const ux=Math.sin(a.heading),uz=Math.cos(a.heading),dx=x-a.x,dz=z-a.z,along=dx*ux+dz*uz;
    if(along>=-2&&along<=12&&Math.abs(dz*ux-dx*uz)<=3)return true;}
  return false;
}
// Western Golden Gate Park: no parked car on the car-free route or the service roads (js/sf-gg-west.js owns the lists).
const ggWest=fs.readFileSync(new URL('../js/sf-gg-west.js',import.meta.url),'utf8');
const cnnList=name=>{const m=ggWest.match(new RegExp(`export const ${name} = \\[([\\d,\\s]+)\\]`));if(!m)throw Error(`No ${name} in sf-gg-west.js`);return JSON.parse('['+m[1]+']');};
const carFree=new Set([...cnnList('CAR_FREE'),...cnnList('SERVICE_ONLY')]);
inputs.ggWestCarFree=crypto.createHash('sha256').update([...carFree].sort((a,b)=>a-b).join(',')).digest('hex');
// Outer traffic's joint fit, carried into this bake's own list (provenance/outer-parking-source-suppressions.json; the
// paths bake rewrites provenance/outer-parking-suppressions.json, which this bake must not read or the two stamps
// would chase each other): a strip parks nowhere, a space's position takes no car. Applied here at the source.
const suppressions=JSON.parse(read('../../provenance/outer-parking-source-suppressions.json'));
for(const s of suppressions.strips){
  const e=graph.edge(s.edgeIndex);
  if(e.name!==s.street||Math.hypot((e.ax+e.bx)/2-s.at[0],(e.az+e.bz)/2-s.at[1])>e.length)throw Error(`Suppressed strip ${s.edgeIndex} no longer on ${s.street}`);
}
const lampBeyond=process.env.STREETLIFE_BEYOND?[]:null;
// Rails outside the street layer: the J Church right of way (js/sf-hills-plan.js, drawn by sf-hills-furniture.js,
// 1.8 m either side of the alignment) crosses Church Street's parking lane and sidewalk at 18th. No pole or parked
// footprint within it.
const RAIL=1.8;
function railDistance(x,z){
  let m=Infinity;
  for(let i=1;i<jChurch.length;i++){
    const [ax,az]=jChurch[i-1],[bx,bz]=jChurch[i],vx=bx-ax,vz=bz-az,t=Math.max(0,Math.min(1,((x-ax)*vx+(z-az)*vz)/(vx*vx+vz*vz)));
    m=Math.min(m,Math.hypot(ax+t*vx-x,az+t*vz-z));
  }
  return m;
}
inputs.jChurch=crypto.createHash('sha256').update(JSON.stringify(jChurch)).digest('hex');
const rim=Array.from({length:8},(_,i)=>[Math.cos(i*Math.PI/4),Math.sin(i*Math.PI/4)]);
// A pole stands on the raised walk: kerb face at least 0.3 m in front of its centre, at least
// 0.9 m of walk behind it, never on a ramp or a driveway dip, never in a building or by a trunk.
const groundWhy={};
function standable(x,z,r){
  const f=field(x,z),no=w=>{groundWhy[w]=(groundWhy[w]??0)+1;return false;};
  if(!f)return no('core');
  if(f[0]<r+.15)return no('kerb');
  if(f[1]>-.9)return no('walkBehind');
  if(f[2]<.115)return no('notRaised');
  for(const [dx,dz] of rim){
    const v=field(x+dx*(r+.1),z+dz*(r+.1));
    if(!v || v[0]<.05 || v[1]>-.05 || v[2]<.11)return no('rim');
  }
  if(!buildingClear(x,z,r))return no('building');
  if(!trunkClear(x,z,r))return no('trunk');
  return true;
}
const edges=Array.from({length:graph.count},(_,i)=>graph.edge(i));
const lamps=[],placed=new Map();
function near(x,z,r){
  for(let i=Math.floor((x-r)/32);i<=Math.floor((x+r)/32);i++)for(let j=Math.floor((z-r)/32);j<=Math.floor((z+r)/32);j++){
    for(const l of placed.get(i*4096+j)??[])if(Math.hypot(l.x-x,l.z-z)<r)return true;
  }
  return false;
}
function place(l){
  lamps.push(l);
  const k=key(l.x,l.z,32);
  if(!placed.has(k))placed.set(k,[]);
  placed.get(k).push(l);
}
// DataSF classes 2-4, and any street 14 m or wider between kerbs (Valencia and other commercial
// streets are class 5 in the centreline data but carry standards on both kerbs, photos 004, 008).
const arterial=e=>e.roadClass>=2&&e.roadClass<=4||e.curbLeft+e.curbRight>=14;
const mouth=(e,end)=>Math.abs(e.crossings?.[end])/100||e.half+2.25;
// Kerb distance from the centreline at station t. A pinch link (a facade squeezes the walk) carries a fitted
// profile of signed kerb offsets in centimetres, as the street layer reads it (sf-region-streets.js distances()).
function kerbAt(e,side,t){
  if(!e.pinch)return side<0?e.curbLeft:e.curbRight;
  const last=e.pinch.length/2-1,u=Math.max(0,Math.min(last,t/e.length*last)),i=Math.min(last-1,Math.floor(u)),f=u-i;
  const k=side<0?0:1,v=(e.pinch[2*i+k]*(1-f)+e.pinch[2*i+2+k]*f)/100;
  return Math.abs(v);
}
const hash=n=>(Math.imul(n^0x9e3779b9,2654435761)>>>0);
const misses={station:0,side:0},reasons=[];
let movedByDriveway=0;
// Half-metre steps out to 8 m either way, nearest first: a pole fits between two driveways on 7.6 m lots.
const SHIFTS=[0];for(let k=.5;k<=8;k+=.5)SHIFTS.push(k,-k);
// Try the requested station first, then nearby stations along the kerb; never past the junction gaps.
function attempt(id,e,side,s,lo,hi,kind,spacing){
  const r=LAMP_KINDS[kind].radius,walk=(side<0?e.left:e.right)-kerbAt(e,side,s);
  const why=reasons[kind]??={narrow:0,near:0,ground:0,driveway:0,noFront:0,placed:0};
  if(walk<1.5){why.narrow++;return false;}
  let close=false,drive=false,bare=false;
  for(const shift of SHIFTS){
    const t=s+shift;
    if(t<lo||t>hi)continue;
    if(blocked(driveways,id,side,t-r-.3,t+r+.3)||blocked(walkMouths,id,side,t-r-.2,t+r+.2)){drive=true;continue;}
    const kerb=kerbAt(e,side,t);
    for(const back of [.5,.65]){
      const d=side*(kerb+back);
      const x=Math.fround(e.ax+e.ux*t-e.uz*d),z=Math.fround(e.az+e.uz*t+e.ux*d);
      // A residential kerb is lit only where a building front stands within 30 m of the pole: bare hill
      // and park-edge roads (Twin Peaks Boulevard above the last houses) stay dark.
      if(!arterial(e)&&frontNear(x,z,30)<0){bare=true;continue;}
      if(near(x,z,spacing*(kind?.4:.55))){close=true;continue;}
      if(!standable(x,z,r))continue;
      if(railDistance(x,z)<RAIL+r){groundWhy.rail=(groundWhy.rail??0)+1;continue;}
      {const site=siteAt(x,z,null);if(site||replacedCNNs.has(e.cnn)){groundWhy[site??'site']=(groundWhy[site??'site']??0)+1;continue;}}
      if(inRunout(x,z,r+.3)||inArrivalFrame(x,z)){groundWhy.runout=(groundWhy.runout??0)+1;continue;}
      // Never on a median or traffic island: past the pole, the drawn field stays off the carriageway up to
      // ISLAND metres beyond the kerb face (same rule as the parking spaces).
      {const nx=-e.uz*side,nz=e.ux*side,again=roadAgain(x,z,nx,nz,0,lampBeyond?30:ISLAND)+back;
        if(lampBeyond)lampBeyond.push([e.name,kind,+again.toFixed(2),Math.round(x),Math.round(z)]);
        if(again<=ISLAND||medianOf(e,x,z,nx,nz,0)){groundWhy.island=(groundWhy.island??0)+1;continue;}}
      // The arm reaches out over the carriageway (perpendicular to the link): at a bend or a corner the
      // kerb may turn away from the chord, so check the head position against the layer as well.
      const arm=LAMP_KINDS[kind].arm,tip=field(x+e.uz*side*arm,z-e.ux*side*arm);
      if(!tip||tip[0]>-.2){groundWhy.armOverWalk=(groundWhy.armOverWalk??0)+1;continue;}
      why.placed++;
      if(shift&&drive)movedByDriveway++;
      place({x,z,link:id,kind,side});
      return true;
    }
  }
  misses.station++;
  why[bare?'noFront':close?'near':drive?'driveway':'ground']++;
  return false;
}
const order=edges.map((_,i)=>i).sort((a,b)=>key(edges[a].ax,edges[a].az,64)-key(edges[b].ax,edges[b].az,64)||a-b);
for(const id of order){
  const e=edges[id];
  if(e.footway||e.length<10)continue;
  const lo=graph.degree[e.a]>=3?mouth(e,0)+4:1.5,hi=e.length-(graph.degree[e.b]>=3?mouth(e,1)+4:1.5);
  if(hi-lo<2)continue;
  const h=hash(e.cnn),usable=hi-lo;
  if(arterial(e)){
    // Both sides, staggered by half a spacing.
    const n=Math.max(1,Math.round(usable/40));
    for(let k=0;k<n;k++)for(const [side,phase] of [[1,.25],[-1,.75]])
      attempt(id,e,side,lo+usable*(k+phase)/n,lo,hi,1,40);
  }else{
    // One side per block, alternating from block to block, as the utility-pole line in photos 001-002.
    const n=Math.max(1,Math.round(usable/48)),side=(h&1)?1:-1;
    for(let k=0;k<n;k++){
      const s=lo+usable*(k+.5)/n;
      if(!attempt(id,e,side,s,lo,hi,0,48)&&!attempt(id,e,-side,s,lo,hi,0,48))misses.side++;
    }
  }
}
// One lamp at each junction the rule left dark (no standard within 18 m of the node).
let corners=0;
const atNode=new Map();
for(let id=0;id<edges.length;id++){
  const e=edges[id];
  if(e.footway)continue;
  for(const [node,end] of [[e.a,0],[e.b,1]]){
    if(graph.degree[node]<3)continue;
    if(!atNode.has(node))atNode.set(node,[]);
    atNode.get(node).push([id,end]);
  }
}
for(const node of [...atNode.keys()].sort((a,b)=>a-b)){
  const list=atNode.get(node),[id0,end0]=list[0],e0=edges[id0];
  const nx=end0?e0.bx:e0.ax,nz=end0?e0.bz:e0.az;
  if(layer.coreOwns(nx,nz)||near(nx,nz,18))continue;
  list.sort((p,q)=>arterial(edges[q[0]])-arterial(edges[p[0]])||p[0]-q[0]);
  let done=false;
  for(const [id,end] of list){
    // Just beyond the crossing, on whichever kerb of the approach has a walk.
    const e=edges[id],gap=mouth(e,end)+1.5;
    if(e.length<gap+2)continue;
    const from=end?Math.max(0,e.length-gap-8):gap,to=end?e.length-gap:Math.min(e.length,gap+8);
    for(const side of [1,-1])if(attempt(id,e,side,end?to:from,from,to,arterial(e)?1:0,18)){done=true;break;}
    if(done)break;
  }
  if(done)corners++;
}
inputs.removedBuildings=crypto.createHash('sha256').update([...removed].sort((a,b)=>a-b).join(',')).digest('hex');
const lampInputs={...inputs};
lamps.sort((a,b)=>key(a.x,a.z,64)-key(b.x,b.z,64)||a.x-b.x||a.z-b.z);
const counts={wood:0,steel:0,corners};
for(const l of lamps)counts[LAMP_KINDS[l.kind].name]++;
function output(name,head,records,write,tail=null){
  const header=Buffer.from(JSON.stringify(head));
  const length=Math.ceil(header.length/4)*4,bytes=Buffer.alloc(8+length+records.length*12+(tail?.length??0));
  bytes.write('SFB1');bytes.writeUInt32LE(length,4);bytes.fill(32,8,8+length);header.copy(bytes,8);
  for(let i=0;i<records.length;i++)write(bytes,8+length+i*12,records[i]);
  if(tail)Buffer.from(tail.buffer,tail.byteOffset,tail.length).copy(bytes,8+length+records.length*12);
  for(const [file,data] of [[name,bytes],[name+'.gz',gzipSync(bytes,{level:9})]]){
    const target=process.env.STREETLIFE_OUT?`${process.env.STREETLIFE_OUT}/${file}`:new URL(file,root);
    if(process.argv.includes('--check')){if(!data.equals(fs.readFileSync(target)))throw Error(`Stale ${file}`);}
    else fs.writeFileSync(target,data);
  }
  return bytes.length;
}
const lampBytes=output('lamps.bin',{format:'sf-outer-lamps',version:1,count:lamps.length,stride:12,
  kinds:LAMP_KINDS.map(k=>k.name),counts,inputs:lampInputs},lamps,(bytes,o,l)=>{
  bytes.writeFloatLE(l.x,o);bytes.writeFloatLE(l.z,o+4);bytes.writeUInt16LE(l.link,o+8);
  bytes.writeUInt8(l.kind,o+10);bytes.writeInt8(l.side,o+11);
});

// ---- Kerb parking ----
// Inputs: streets, buildings and house fronts (already read), plus DataSF parking regulations.
const parkingInputs={};
for(const name of ['streets.bin','manifest.json','house-fronts.bin','removedBuildings','jChurch','ggWestCarFree',
  '../../provenance/outer-sites.json.gz','../../provenance/outer-parking-source-suppressions.json',...manifest.buildings.files.map(f=>f.url.split('/').pop())])
  parkingInputs[name]=inputs[name];
{
  const raw=read('../raw/datasf/parking-regulations-city.geojson');
  parkingInputs['raw/datasf/parking-regulations-city.geojson']=inputs['../raw/datasf/parking-regulations-city.geojson'];
  // "No parking any time" kerbs: each 2 m station of the regulation line marks the nearest kerb it runs along.
  let segments=0;
  for(const line of raw.toString('utf8').split('\n')){
    if(!line.includes('"No parking any time"'))continue;
    const f=JSON.parse(line.trim().replace(/,$/,''));
    segments++;
    for(const part of f.geometry.coordinates){
      const pts=part.map(([lon,lat])=>toWorld(lon,lat));
      for(let i=0;i+1<pts.length;i++){
        const [ax,az]=pts[i],[bx,bz]=pts[i+1],len=Math.hypot(bx-ax,bz-az);
        for(let d=0;d<=len;d+=2){
          const x=ax+(bx-ax)*d/Math.max(len,1e-9),z=az+(bz-az)*d/Math.max(len,1e-9);
          let best=null;
          for(const id of graph.buckets.get(key(x,z,64))??[]){
            const e=graph.edge(id),rx=x-e.ax,rz=z-e.az,t=rx*e.ux+rz*e.uz,lat=-rx*e.uz+rz*e.ux,side=lat<0?-1:1;
            if(t<0||t>e.length)continue;
            const miss=Math.abs(Math.abs(lat)-(side<0?e.curbLeft:e.curbRight));
            if(miss<4&&(!best||miss<best.miss))best={id,side,t,miss};
          }
          if(best)block(noParking,best.id,best.side,best.t-1.5,best.t+1.5);
        }
      }
    }
  }
  parkingInputs.noParkingSegments=segments;
}
const LENGTH=5.05,SHORT=4.45,MICRO=2.2,GAP=1.05,FROM_KERB=1.1,LANE=3,ONE_WAY_LANE=3.5,DAYLIGHT=6;
const KERB_MIN=1.0,KERB_MAX=1.3;
const candidates=[],parkStats={links:0,sides:0,spaces:0,short:0,laneRule:0,driveway:0,noParking:0,ramp:0,offRoad:0,kerbNotThere:0,island:0,median:0,rail:0,overlap:0};
function rampNear(e,side,t){
  const x=e.ax+e.ux*t,z=e.az+e.uz*t,ramps=graph.rampTiles.get(key(x,z,64));
  if(!ramps)return false;
  const kerb=side*kerbAt(e,side,t),kx=x-e.uz*kerb,kz=z+e.ux*kerb;
  for(let i=0;i<ramps.length;i+=2)if(Math.hypot(ramps[i]-kx,ramps[i+1]-kz)<4.2)return true;
  return false;
}
// The first actual kerb face outward from a point on the car's axis: where the drawn street field stops being
// carriageway (marched at 5 cm, then bisected to 1 mm). On a divided road the graph's kerb can be a lane line in
// the middle of the asphalt; then there is no kerb within reach and the space is rejected.
function kerbOutward(x,z,nx,nz){
  for(let d=0;d<=3;d+=.05){
    const v=field(x+nx*d,z+nz*d);
    if(!v)return -1;
    if(v[0]<0)continue;
    if(d===0)return 0;
    let lo=d-.05,hi=d;
    while(hi-lo>.001){const m=(lo+hi)/2;if(isRoad(field(x+nx*m,z+nz*m)))lo=m;else hi=m;}
    return hi;
  }
  return -1;
}
// The parked model's real plan size: cars are drawn 5.05 m long (hatchback 4.44 m) with a widest body half-width
// of 1.091 m, the scooter 1.95 m long and 0.78 m wide (js/sf-parked.js dummy scale).
const SNAP=1.105,BODY=new Map([[LENGTH,[2.525,1.091]],[SHORT,[2.22,1.091]],[MICRO,[.975,.39]]]);
const FULL_FOOTPRINT=process.env.STREETLIFE_FOOTPRINT!=='0';
const beyond=process.env.STREETLIFE_BEYOND?[]:null;
function spaceAt(e,side,a,len){
  const off=FROM_KERB,c=a+len/2,kerb=kerbAt(e,side,c),d=side*(kerb-off);
  // Moving lanes that must remain beside the parked cars (one-way: both kerbs may park, one 3.5 m lane remains).
  if(!e.direction){if(kerb<2.2+LANE)return 'laneRule';}
  else{
    const other=kerbAt(e,-side,c),width=kerb+other;
    if(width-4.4<ONE_WAY_LANE&&(width-2.2<ONE_WAY_LANE||kerb<other||kerb===other&&side<0))return 'laneRule';
  }
  let x=Math.fround(e.ax+e.ux*c-e.uz*d),z=Math.fround(e.az+e.uz*c+e.ux*d);
  const nx=-e.uz*side,nz=e.ux*side,at=(al,la)=>field(x+e.ux*al+nx*la,z+e.uz*al+nz*la);
  if(!FULL_FOOTPRINT){
    const h=len/2+.05,hw=len===MICRO?.45:1;
    if(![[-h,-hw],[0,-hw],[h,-hw],[-h,hw],[0,hw],[h,hw]].every(([al,la])=>{const v=at(al,la);return v&&v[0]<-.03;}))return 'offRoad';
    for(const al of [-(len/2-.4),0,len/2-.4]){
      const k=kerbOutward(x+e.ux*al,z+e.uz*al,nx,nz);
      if(k<KERB_MIN||k>KERB_MAX)return 'kerbNotThere';
    }
  }else{
    // The whole drawn footprint: four corners and both long-edge mid-points on carriageway; the kerb face beside
    // the kerb-side long edge, every 25 cm over the model's whole length, inside the band and never closer to the
    // axis than the body's half-width (nothing of the car over the walk).
    // The space is then moved sideways onto the drawn kerb (sampled every 10 cm): the axis 1.105 m from its nearest
    // point, so the body (half-width 1.091 m) stands 1.4 cm off the kerb face and its far side 2.196 m out, wherever
    // the graph's kerb and the drawn one differ by a few centimetres. The kerb may not bend more than 0.18 m along it
    // (1.5 cm short of the 1.3 m band edge, for a kerb vertex between two stations).
    const [hl,hw]=BODY.get(len),n=Math.ceil(2*hl/.1);
    let kMin=Infinity,kMax=-Infinity;
    for(const i of [0,n,n>>1,...Array.from({length:n-1},(_,k)=>k+1)]){
      const al=-hl+2*hl*i/n,k=kerbOutward(x+e.ux*al,z+e.uz*al,nx,nz);
      if(k<KERB_MIN||k>KERB_MAX)return 'kerbNotThere';
      kMin=Math.min(kMin,k);kMax=Math.max(kMax,k);
    }
    if(kMax-kMin>KERB_MAX-SNAP-.015)return 'kerbNotThere';
    const shift=kMin-SNAP;
    x=Math.fround(x+nx*shift);z=Math.fround(z+nz*shift);
    if(![[-hl,-hw],[0,-hw],[hl,-hw],[-hl,hw],[0,hw],[hl,hw]].every(([al,la])=>isRoad(at(al,la))))return 'offRoad';
    // Between stations a kerb vertex can still reach under the body or past the band: along the whole length every
    // 2.5 cm, the body's kerb-side edge is carriageway and the line 1.3 m from the axis is not.
    for(let al=-hl;al<=hl+1e-9;al+=.025)if(!isRoad(at(al,hw+.002))||isRoad(at(al,KERB_MAX-.002)))return 'kerbNotThere';
  }
  // Island test at both ends, the quarters and the middle of the body.
  const [hl,hwBody]=BODY.get(len);
  if(railDistance(x,z)<RAIL+hl+hwBody)for(let al=-hl;al<=hl+1e-9;al+=.25)for(const la of [-hwBody,0,hwBody])
    if(railDistance(x+e.ux*al+nx*la,z+e.uz*al+nz*la)<RAIL)return 'rail';
  for(const al of [0,-hl,hl,-hl/2,hl/2]){
    const px=x+e.ux*al,pz=z+e.uz*al,k=kerbOutward(px,pz,nx,nz);
    if(k<0)return 'kerbNotThere';
    if(beyond&&al===0)beyond.push([e.name,+(roadAgain(px,pz,nx,nz,k+.05,k+30)-k).toFixed(2),Math.round(x),Math.round(z)]);
    if(roadAgain(px,pz,nx,nz,k+.05,k+ISLAND)<Infinity)return 'island';
    if(al===0&&medianOf(e,px,pz,nx,nz,k+.05))return 'median';
  }
  return {x,z,link:-1,side,len};
}
// The site, deck, arrival, park and suppression rules for one space (rectangle of the parked body).
const suppressedSpaces=suppressions.spaces;
function sourceRule(e,id,side,p){
  if(carFree.has(e.cnn))return 'carFree';
  if(replacedCNNs.has(e.cnn))return 'site';
  const [hl,hw]=BODY.get(p.len),nx=-e.uz,nz=e.ux;
  for(const [al,la] of [[0,0],[-hl,-hw],[hl,-hw],[-hl,hw],[hl,hw]]){
    const x=p.x+e.ux*al+nx*la,z=p.z+e.uz*al+nz*la,site=siteAt(x,z,id);
    if(site)return site;
  }
  for(const al of [-hl,0,hl])if(inRunout(p.x+e.ux*al,p.z+e.uz*al,hw))return 'runout';
  for(const q of suppressedSpaces){
    if(q.side!==side)continue;
    const dx=q.at[0]-p.x,dz=q.at[1]-p.z;
    if(Math.abs(dx*e.ux+dz*e.uz)<=hl+3&&Math.abs(dz*e.ux-dx*e.uz)<=hw+.5)return 'suppressed';
  }
  return null;
}
for(const s of suppressions.strips)block(noParking,s.edgeIndex,s.side,-1,graph.edge(s.edgeIndex).length+1);
for(const id of order){
  const e=edges[id];
  if(e.footway||e.length<8||layer.coreOwns((e.ax+e.bx)/2,(e.az+e.bz)/2))continue;
  // Daylighting: no car within 6 m of the far edge of a crosswalk (crossing centre + 1.25 m).
  const lo=graph.degree[e.a]>=3?mouth(e,0)+1.25+DAYLIGHT:1,hi=e.length-(graph.degree[e.b]>=3?mouth(e,1)+1.25+DAYLIGHT:1);
  for(const side of [-1,1]){
    let t=lo;
    while(t+MICRO<=hi){
      let done=false;
      // A full space where it fits; in a gap between two driveways a short one (a hatchback), and where only a
      // lot's 3.6 m between two garage doors remains, a motor scooter.
      for(const len of [LENGTH,SHORT,MICRO]){
        const a=t,b=t+len;
        if(b>hi)continue;
        if(blocked(driveways,id,side,a,b)){parkStats.driveway++;continue;}
        if(blocked(noParking,id,side,a,b)){parkStats.noParking++;continue;}
        if(rampNear(e,side,(a+b)/2)){parkStats.ramp++;continue;}
        const got=spaceAt(e,side,a,len);
        if(typeof got==='string'){parkStats[got]++;continue;}
        const why=sourceRule(e,id,side,got);
        if(why){parkStats[why]=(parkStats[why]??0)+1;continue;}
        got.link=id;got.t=a+len/2;got.flags=(frontNear(got.x,got.z,20)===4?1:0)|(len===SHORT?2:0)|(len===MICRO?4:0);
        candidates.push(got);t=b+GAP;done=true;break;
      }
      if(!done)t+=.5;
    }
  }
}
// One car per place: oriented rectangles (body half-width 1.091 m + margin) must not intersect across or within
// links. Every candidate already has its real kerb in reach; the lower link index (then station) wins.
candidates.sort((p,q)=>p.link-q.link||p.side-q.side||p.t-q.t);
const kept=new Map(),spaces=[];
function rect(p){const e=edges[p.link];return {x:p.x,z:p.z,ux:e.ux,uz:e.uz,hl:p.len/2+.15,hw:p.len===MICRO?.5:1.15};}
function overlaps(a,b){
  for(const [ux,uz] of [[a.ux,a.uz],[-a.uz,a.ux],[b.ux,b.uz],[-b.uz,b.ux]]){
    const proj=r=>Math.abs(r.ux*ux+r.uz*uz)*r.hl+Math.abs(-r.uz*ux+r.ux*uz)*r.hw;
    if(Math.abs((b.x-a.x)*ux+(b.z-a.z)*uz)>proj(a)+proj(b))return false;
  }
  return true;
}
for(const p of candidates){
  const r=rect(p),cx=Math.floor(p.x/8),cz=Math.floor(p.z/8);
  let hit=false;
  for(let i=cx-1;i<=cx+1&&!hit;i++)for(let j=cz-1;j<=cz+1&&!hit;j++)
    for(const q of kept.get(i*8192+j)??[])if(overlaps(r,q)){hit=true;break;}
  if(hit){parkStats.overlap++;continue;}
  (kept.get(cx*8192+cz)??kept.set(cx*8192+cz,[]).get(cx*8192+cz)).push(r);
  spaces.push(p);
}
// A one-way link whose single lane is narrower than 3.5 m between the parked rows (inner edges of the 0.90 m
// envelopes, axes 1.105 m from the kerbs) parks on one kerb only: the kerb with fewer spaces gives way (ties: not the
// garage side, else the left kerb). The rule of the outer traffic's joint fit, applied at the source.
{
  const bySide=new Map();
  for(const p of spaces){const e=edges[p.link];if(!e.direction)continue;const k=p.link*2+(p.side>0);(bySide.get(k)??bySide.set(k,[]).get(k)).push(p);}
  const drop=new Set();
  for(const [k,left] of bySide){
    if(k%2)continue;
    const right=bySide.get(k+1);if(!right)continue;
    const id=k/2,e=edges[id];
    let width=Infinity;
    for(const p of [...left,...right])width=Math.min(width,kerbAt(e,-1,p.t)+kerbAt(e,1,p.t)-2*(SNAP+.9));
    if(width>=ONE_WAY_LANE)continue;
    const garage=sd=>(driveways.get(sideKey(id,sd))?.length??0)>0;
    let giveWay=left.length<right.length?-1:right.length<left.length?1:garage(-1)!==garage(1)?(garage(-1)?1:-1):-1;
    for(const p of giveWay<0?left:right)drop.add(p);
  }
  parkStats.oneWay=drop.size;
  for(let i=spaces.length-1;i>=0;i--)if(drop.has(spaces[i]))spaces.splice(i,1);
}
// parkingOn is published only from what survived.
const flags=new Uint8Array(graph.count),sidesSeen=new Set();
for(const p of spaces){
  flags[p.link]|=p.side<0?1:2;parkStats.spaces++;if(p.flags&2)parkStats.short++;if(p.flags&4)parkStats.micro=(parkStats.micro??0)+1;
  const k=p.link*2+(p.side>0);if(!sidesSeen.has(k)){sidesSeen.add(k);parkStats.sides++;}
}
parkStats.links=flags.reduce((n,f)=>n+(f>0),0);
spaces.sort((a,b)=>key(a.x,a.z,64)-key(b.x,b.z,64)||a.x-b.x||a.z-b.z);
const parkingBytes=output('parking-outer.bin',{format:'sf-outer-parking',version:1,count:spaces.length,stride:12,links:graph.count,
  length:LENGTH,short:SHORT,micro:MICRO,gap:GAP,fromKerb:FROM_KERB,kerbRange:[KERB_MIN,KERB_MAX],inputs:parkingInputs},spaces,(bytes,o,p)=>{
  bytes.writeFloatLE(p.x,o);bytes.writeFloatLE(p.z,o+4);bytes.writeUInt16LE(p.link,o+8);
  bytes.writeInt8(p.side,o+10);bytes.writeUInt8(p.flags,o+11);
},flags);
if(process.env.STREETLIFE_LINK)for(const id of process.env.STREETLIFE_LINK.split(',').map(Number))for(const side of [-1,1])
  console.error('link',id,'side',side,'driveways',JSON.stringify((driveways.get(sideKey(id,side))??[]).map(v=>+v.toFixed(1))),
    'spaces',JSON.stringify(spaces.filter(p=>p.link===id&&p.side===side).map(p=>+p.t.toFixed(1))));
if(process.env.STREETLIFE_BEYOND)fs.writeFileSync(process.env.STREETLIFE_BEYOND,JSON.stringify({spaces:beyond,lamps:lampBeyond}));
console.log(JSON.stringify({lamps:lamps.length,counts,misses,reasons,groundWhy,movedByDriveway,garages:garages.length,
  drivewayCount,walkwayCount,lampBytes,parking:parkStats,parkingBytes},null,1));
