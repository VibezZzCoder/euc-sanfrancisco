// Fit current DataSF street and sidewalk sections to the kerb survey. The
// street class and building clearances fill gaps in the survey.
// No geographic fetches. Record dimensions and uncertainty are described in provenance/region-streets.md.
import fs from 'node:fs';
import {streetBuildingClearance} from './street-building-clearance.mjs';
import { gzipSync } from 'node:zlib';
import { rdp, worldLines } from './geo-base.mjs';
import { features, curbSections } from './region-street-survey.mjs';
import {downtown,streetGraph,createStreetLayer} from '../js/sf-region-streets.js';

const root = new URL('../data/region/', import.meta.url);
function binary(name) {
  const bytes = fs.readFileSync(new URL(name, root));
  if (bytes.toString('ascii', 0, 4) !== 'SFB1') throw Error(name);
  const end = 8 + bytes.readUInt32LE(4);
  return { header: JSON.parse(bytes.toString('utf8', 8, end)), payload: bytes.subarray(end) };
}
const manifest = JSON.parse(fs.readFileSync(new URL('manifest.json', root)));

// Candidate boxes in a 64 m grid; each box enters every touched bucket, including very large sheds.
const buckets = new Map();
function visitBounds(x0, z0, x1, z1, visit) {
  for (let i = Math.floor(x0 / 64); i <= Math.floor(x1 / 64); i++)
    for (let j = Math.floor(z0 / 64); j <= Math.floor(z1 / 64); j++) visit(i * 4096 + j);
}
let ordinal=0;
for (const file of manifest.buildings.files) {
  const { header, payload } = binary(file.url.split('/').pop());
  for (let k = 0; k < payload.length; k += 28) {
    const x = header.originX + payload.readInt32LE(k) / 10, z = header.originZ + payload.readInt32LE(k + 4) / 10;
    const w = payload.readInt32LE(k + 16) / 20, d = payload.readInt32LE(k + 20) / 20;
    const rot = payload.readInt32LE(k + 24) / 10000, c = Math.cos(rot), s = Math.sin(rot);
    const box = { ordinal:ordinal++,base:payload.readInt32LE(k+8)/10,roof:payload.readInt32LE(k+12)/10,w,d,c,s,x, z, wx: w * c, wz: -w * s, dx: d * s, dz: d * c };
    const ex = Math.abs(box.wx) + Math.abs(box.dx), ez = Math.abs(box.wz) + Math.abs(box.dz);
    visitBounds(x - ex, z - ez, x + ex, z + ez, key => {
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(box);
    });
  }
}

// In the road frame, clip the four box edges at both end stations. The extrema are either
// retained corners or intersections at those stations. This is the actual box, not its world AABB.
function clearances(ax, az, bx, bz, ux, uz, length) {
  let left = 26, right = 26;
  const seen = new Set();
  visitBounds(Math.min(ax, bx) - 26, Math.min(az, bz) - 26, Math.max(ax, bx) + 26, Math.max(az, bz) + 26, key => {
    for (const b of buckets.get(key) || []) {
      if (seen.has(b)) continue;
      seen.add(b);
      const along = (b.x - ax) * ux + (b.z - az) * uz, side = (b.z - az) * ux - (b.x - ax) * uz;
      const p = b.wx * ux + b.wz * uz, q = b.dx * ux + b.dz * uz;
      const r = b.wz * ux - b.wx * uz, s = b.dz * ux - b.dx * uz;
      if (along + Math.abs(p) + Math.abs(q) < 0 || along - Math.abs(p) - Math.abs(q) > length) continue;
      const corners = [[along-p-q,side-r-s],[along+p-q,side+r-s],[along+p+q,side+r+s],[along-p+q,side-r+s]];
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < 4; i++) {
        const [a,v] = corners[i], [b,w] = corners[(i+1)%4];
        if (a >= 0 && a <= length) { lo = Math.min(lo,v); hi = Math.max(hi,v); }
        for (const station of [0,length]) if ((a < station) !== (b < station)) {
          const h = v + (w-v)*(station-a)/(b-a);
          lo = Math.min(lo,h); hi = Math.max(hi,h);
        }
      }
      if (hi < 0) left = Math.min(left,-hi);
      else if (lo > 0) right = Math.min(right,lo);
      else left = right = 0;
    }
  });
  return [left,right];
}

const survey = await curbSections();
const sidewalks = new Map(), signals = new Set(), stops = new Map();
for await (const {properties:p} of features('sidewalks')) {
  const width = Number(p.sidewalk_f) * .3048;
  if (!(width > 0 && width < 20)) continue;
  const sides = sidewalks.get(p.cnn) ?? {};
  sides[String(p.side ?? 'BOTH').toUpperCase()] = width;
  sidewalks.set(p.cnn, sides);
}
for await (const {properties:p} of features('signals')) if (p.type === 'SIGNAL') signals.add(Number(p.cnn));
for await (const {properties:p} of features('stops')) {
  const id = Number(p.cnn);
  if (!stops.has(id)) stops.set(id, new Set());
  stops.get(id).add(p.st_facing);
}
const nodes = new Map(), coords = [], links = [], names = new Map();
const totals = {}, disposition={}, sections = [5.5, 9, 12, 16, 21];
const publicLayers=new Set(['STREETS','STREETS_HUNTERSP','PARKS','PARKS_NPS_PRESIDIO',
  'PARKS_NPS_FTMASON','STREETS_PEDESTRI','UPROW','STREETS_TI','STREETS_YBI']);
function record(layer,reason,length){
  const row=disposition[layer]??={};
  row[reason]=(row[reason]??0)+length;
}
function excludedReason(p,lines){
  if(!p.active)return 'inactive';
  if(!publicLayers.has(p.layer))return 'outside public road layers';
  if(Number(p.classcode)===1)return 'freeway';
  if(['TUNL','RAMP'].includes(p.st_type))return 'grade-separated';
  if(/\b(?:STEPS|STAIRS|STAIRWAY)\b/.test(p.streetname))return 'named stairs';
  return lines.length===1?null:'multipart';
}
function outsideIntervals(ax,az,bx,bz){
  let enter=0,leave=1;
  for(const [a,b,lo,hi] of [[ax,bx,downtown.x0,downtown.x1],[az,bz,downtown.z0,downtown.z1]]){
    if(a===b){
      if(a<lo||a>hi)return [[0,1]];
      continue;
    }
    const t=(lo-a)/(b-a),u=(hi-a)/(b-a);
    enter=Math.max(enter,Math.min(t,u));leave=Math.min(leave,Math.max(t,u));
  }
  if(leave<=enter)return [[0,1]];
  return [[0,enter],[leave,1]].filter(([a,b])=>b>a);
}
function node(key,x,z) {
  if (!nodes.has(key)) { nodes.set(key,coords.length/2); coords.push(x,z); }
  return nodes.get(key);
}
function tally(reason, length) { totals[reason] = (totals[reason] || 0) + length; }
function control(cnn, dx, dz) {
  if (signals.has(cnn)) return 2;
  const heading = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 'EB' : 'WB') : (dz > 0 ? 'SB' : 'NB');
  return stops.get(cnn)?.has(heading) ? 1 : 0;
}
function widthOf(sides, dx, dz) {
  const north = dz < 0 ? 'N' : 'S', east = dx < 0 ? 'W' : 'E';
  const face = Math.abs(dx) < .38 ? north : Math.abs(dz) < .38 ? east : north + east;
  return sides?.[face] ?? sides?.BOTH;
}
// Some polylines are digitized T → F. The two candidate CNNs remain the
// only possible endpoint IDs. Adjacent source records disambiguate direction.
const votes=new Map();
const site=([x,z])=>`${Math.round(x*10)}:${Math.round(z*10)}`;
for await(const {geometry,properties:p} of features('streets')){
  const [line]=worldLines(geometry);
  if(!line?.length)continue;
  for(const point of [line[0],line.at(-1)]){
    const key=site(point);
    if(!votes.has(key))votes.set(key,new Map());
    const ids=votes.get(key);
    for(const cnn of [p.f_node_cnn,p.t_node_cnn])if(cnn)ids.set(cnn,(ids.get(cnn)??0)+1);
  }
}
for await (const {geometry,properties:p} of features('streets')) {
  const lines = worldLines(geometry);
  const metres=lines.reduce((sum,line)=>sum+line.slice(1).reduce((s,[x,z],i)=>s+Math.hypot(x-line[i][0],z-line[i][1]),0),0);
  const reason=excludedReason(p,lines);
  if(reason){record(p.layer,reason,metres);continue;}
  const line=lines[0],mid=Math.floor(line.length/2);
  const closed=line.length>2 && Math.hypot(line[0][0]-line.at(-1)[0],line[0][1]-line.at(-1)[1])<.25;
  const pts=closed?[...rdp(line.slice(0,mid+1),.30),...rdp(line.slice(mid),.30).slice(1)]:rdp(line,.30);
  const start=votes.get(site(pts[0])),end=votes.get(site(pts.at(-1)));
  const score=(a,b)=>(start?.get(a)??0)+(end?.get(b)??0);
  if(score(p.t_node_cnn,p.f_node_cnn)>score(p.f_node_cnn,p.t_node_cnn))pts.reverse();
  let simplified=0;
  for (let i = 1; i < pts.length; i++) {
  const [sx,sz]=pts[i-1],[ex,ez]=pts[i],dx=ex-sx,dz=ez-sz;
  const original=Math.hypot(dx,dz);simplified+=original;
  const intervals=outsideIntervals(sx,sz,ex,ez);
  const downtownLength=original*(1-intervals.reduce((sum,[lo,hi])=>sum+hi-lo,0));
  if(downtownLength>0)record(p.layer,'within downtown kerb raster',downtownLength);
  for(const [lo,hi] of intervals){
  const ax=sx+dx*lo,az=sz+dz*lo,bx=sx+dx*hi,bz=sz+dz*hi,cutA=lo>0,cutB=hi<1;
  const length = Math.hypot(bx-ax,bz-az), ux = (bx-ax)/length, uz = (bz-az)/length;
  if (length < .25) {record(p.layer,'short chord',length);continue;}
  const x = (ax+bx)/2, z = (az+bz)/2;
  if(x<manifest.city.x0||x>manifest.city.x1||z<manifest.city.z0||z>manifest.city.z1){
    record(p.layer,'outside playable DEM',length);continue;
  }
  const [left,right] = clearances(ax,az,bx,bz,ux,uz,length);
  const measured = [];
  for (const f of [.25,.5,.75]) {
    const x = ax+(bx-ax)*f, z = az+(bz-az)*f;
    const [l,r] = survey.section(x,z,-uz,ux);
    if (l >= 1.25 && r >= 1.25 && l+r <= 42) measured.push([l,r]);
  }
  measured.sort((a,b)=>a[0]+a[1]-b[0]-b[1]);
  const pair = measured[Math.floor(measured.length/2)];
  const fallback=p.layer==='UPROW'||p.layer==='STREETS_PEDESTRI'?5.5:({2:21,3:16,4:12}[p.classcode]??9);
  const target = pair ? pair[0]+pair[1] : fallback;
  let type = 0;
  for (let t=1;t<sections.length;t++) if (Math.abs(sections[t]-target)<Math.abs(sections[type]-target)) type=t;
  const l = pair?.[0] ?? sections[type]/2, r = pair?.[1] ?? sections[type]/2;
  const sides = sidewalks.get(p.cnn);
  const lw = widthOf(sides,uz,-ux), rw = widthOf(sides,-uz,ux);
  const outer = (inner, width, clearance) => inner+(width ?? Math.max(1.5,Math.min(2.7,clearance-inner)));
  const atA = i===1&&!cutA, atB = i===pts.length-1&&!cutB;
  const keyAt = (index,cnn) => cnn ? `node:${cnn}:${site(pts[index])}` : `${p.cnn}:${index}`;
  const ca = atA && Number(p.f_node_cnn), cb = atB && Number(p.t_node_cnn);
  const a=node(cutA?`${p.cnn}:cut:${site([ax,az])}`:keyAt(i-1,ca),ax,az);
  const b=node(cutB?`${p.cnn}:cut:${site([bx,bz])}`:keyAt(i,cb),bx,bz);
  if (a===b) {record(p.layer,'identical node',length);continue;}
  if (!names.has(p.streetname)) names.set(p.streetname,names.size);
  const footway=Number(p.classcode)===0&&['STREETS_PEDESTRI','UPROW'].includes(p.layer)&&l+r<6;
  links.push({a,b,cnn:Number(p.cnn),name:names.get(p.streetname),type,l,r,
    left:outer(l,lw,left),right:outer(r,rw,right),cls:Number(p.classcode),
    dir:p.oneway==='F'?1:p.oneway==='T'?-1:0,controls:control(ca,-ux,-uz)+4*control(cb,ux,uz),
    flags:Number(!!pair)+2*Number(!!lw)+4*Number(!!rw)+8*Number(footway)});
  tally(pair?'surveyed kerb':'estimated kerb',length);
  tally('kept',length);
  record(p.layer,pair?'surveyed':'class default',length);
  }
  }
  record(p.layer,'simplification residual',metres-simplified);
}
if (nodes.size>65535 || names.size>65535) throw Error('Street index needs widening');
const quadrants=new Map();
for await(const {properties:p} of features('curb-ramps')){
  if(p.crexist!=='1')continue;
  const cnn=Number(p.cnn);
  if(!quadrants.has(cnn))quadrants.set(cnn,new Set());
  quadrants.get(cnn).add(p.curbreturnloc);
}
const nodeQuadrants=new Map();
for(const [key,n] of nodes){
  if(!key.startsWith('node:'))continue;
  const surveyed=quadrants.get(Number(key.split(':')[1]));
  if(surveyed)nodeQuadrants.set(n,surveyed);
}
const degree=new Uint16Array(nodes.size),corners=[],fields=[];
for(const e of links){degree[e.a]++;degree[e.b]++;}
for(let n=0;n<degree.length;n++){
  if(degree[n]<3)continue;
  const x=coords[2*n],z=coords[2*n+1];
  const x0=Math.floor(x/2)*2-24,z0=Math.floor(z/2)*2-24;
  const values=new Int8Array(25*25);
  for(let j=0;j<25;j++)for(let i=0;i<25;i++){
    const distance=survey.corner(x0+2*i,z0+2*j);
    values[j*25+i]=distance===null?-128:Math.max(-127,Math.min(127,Math.round(distance*8)));
  }
  if(values.some(v=>v!==-128)){corners.push([x0,z0]);fields.push(values);}
}
// Build a temporary no-ramp field. Locate each measured crossing on the actual
// polygonized street edge, not at the survey point (the junction centre).
const ramps=[];
let header=Buffer.from(JSON.stringify({format:'sf-region-streets',version:4,nodes:nodes.size,links:links.length,names:[...names.keys()],corners,ramps:0}));
const aligned = Math.ceil(header.length/4)*4;
let bytes = Buffer.alloc(8+aligned+coords.length*4+links.length*24+fields.length*625+ramps.length*2);
bytes.write('SFB1'); bytes.writeUInt32LE(aligned,4); bytes.fill(32,8,8+aligned); header.copy(bytes,8);
let offset=8+aligned;
for (const coord of coords) { bytes.writeFloatLE(coord,offset); offset+=4; }
for (const e of links) {
  bytes.writeUInt16LE(e.a,offset); bytes.writeUInt16LE(e.b,offset+2); bytes.writeUInt32LE(e.cnn,offset+4);
  bytes.writeUInt16LE(e.name,offset+8); bytes.writeInt8(e.dir,offset+10); bytes[offset+11]=e.cls;
  for (const [i,width] of [e.l,e.r,e.left,e.right].entries()) bytes.writeUInt16LE(Math.round(width*100),offset+12+i*2);
  bytes[offset+20]=e.type; bytes[offset+21]=e.controls; bytes[offset+22]=e.flags; offset+=24;
}
for(const field of fields){bytes.set(field,offset);offset+=field.length;}
for(const coord of ramps){bytes.writeInt16LE(coord,offset);offset+=2;}
// One bit per legacy paint piece: near a parallel fitted carriageway, the
// published tile owns the markings. Excluded streets keep their old paint.
const metadata=JSON.parse(header),packet={header:metadata,buf:bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),offset:8+aligned};
let graph=streetGraph(packet);
const fitted=Array.from({length:graph.count},(_,i)=>graph.edge(i));
const buildingAudit=streetBuildingClearance(fitted,buckets,manifest,binary);
if(buildingAudit.blocked.length)throw Error(`Unresolved street clearance: ${JSON.stringify(buildingAudit.blocked.slice(0,5))}`);
metadata.pinches=buildingAudit.pinches;
graph=streetGraph(packet);
// The cross street sets the stop line on each incident arm. Project its
// kerb width onto this arm, including skew; ignore the opposite through arm.
const arms=new Map();
for(const e of fitted)for(const n of [e.a,e.b]){
  if(!arms.has(n))arms.set(n,[]);
  arms.get(n).push(e);
}
function crossWidth(e,n){
  let width=0;
  for(const other of arms.get(n)){
    const sine=Math.abs(e.ux*other.uz-e.uz*other.ux);
    if(other.footway||sine<.38)continue;
    width=Math.max(width,other.half/sine);
  }
  return width||e.half;
}
metadata.crossings={};
for(const [id,e] of fitted.entries()){
  if(e.footway||degree[e.a]<3&&degree[e.b]<3)continue;
  metadata.crossings[id]=[e.a,e.b].map(n=>degree[n]>=3?Math.round(100*(crossWidth(e,n)+2.25)):0);
}
const flat={x0:0,z0:0,step:8,w:2,h:2,heights:new Float32Array(4)};
const fittedLayer=createStreetLayer(graph,flat),probe=new Float64Array(5),rampKeys=new Set();
// Survey points identify a corner, not the finished walk boundary. Pair the
// two modeled kerb returns on one cross-section. Prefer the projected station;
// on a skew or bulb-out, advance beyond the corner rather than painting in it.
const sampleAt=(x,z)=>fittedLayer.tile(Math.floor(x/64),Math.floor(z/64))?.sample(x,z,probe);
function walkEnd(e,node,sign,station,side){
  const cx=coords[node*2]+sign*station*e.ux,cz=coords[node*2+1]+sign*station*e.uz;
  const at=d=>sampleAt(cx-side*d*e.uz,cz+side*d*e.ux);
  if((at(0)?.[0]??32)>=0)return null;
  for(let hi=.25;hi<=35;hi+=.25){
    const q=at(hi);
    if(!q||q[0]<0)continue;
    if(q[1]>0)return null;
    let lo=hi-.25;
    for(let k=0;k<6;k++){const mid=(lo+hi)/2;if((at(mid)?.[0]??32)<0)lo=mid;else hi=mid;}
    return [Math.round(2*(cx-side*hi*e.uz)),Math.round(2*(cz+side*hi*e.ux))];
  }
  return null;
}
for(const [id,e] of fitted.entries())for(const [end,node,sign] of [[0,e.a,1],[1,e.b,-1]]){
  if(e.footway||!nodeQuadrants.has(node)||degree[node]<3)continue;
  const stations=metadata.crossings[id],start=stations[end]/100;
  let matched=[];
  for(let d=start;d<=Math.min(start+12,e.length-1.25);d+=1){
    const pair=[walkEnd(e,node,sign,d,-1),walkEnd(e,node,sign,d,1)].filter(Boolean);
    if(pair.length>matched.length){matched=pair;stations[end]=Math.round(d*100);}
    if(pair.length===2)break;
  }
  for(const [ix,iz] of matched){
    const key=ix+','+iz;
    if(!rampKeys.has(key)){rampKeys.add(key);ramps.push(ix,iz);}
  }
  // Negative means the survey intersection has no complete modeled crossing.
  // Keep its diagnostic station; omit the misleading transverse paint.
  if(matched.length<2)stations[end]=-stations[end];
}
metadata.ramps=ramps.length/2;
metadata.excludedBuildings=buildingAudit.exclusions.map(r=>r.ordinal);
// Corner fields and round road ends can extend beyond the rectangular
// right of way. Include every surviving box in a street tile; the polygon
// clip and the native sampler use its vertical extent to admit overpasses.
const excluded=new Set(metadata.excludedBuildings),facades=new Set();
for(const key of graph.buckets.keys())for(const b of buckets.get(key)??[]){
  if(!excluded.has(b.ordinal))facades.add(b.ordinal);
}
metadata.walkBuildings=[...facades].sort((a,b)=>a-b);
const auditFile=new URL('../provenance/street-building-exclusions.json',new URL('../',root));
const audit=JSON.stringify(buildingAudit.exclusions,null,1)+'\n';
if(process.argv.includes('--check')){
  if(fs.readFileSync(auditFile,'utf8')!==audit)throw Error('Stale street building reasons');
}else if(!process.env.STREET_BAKE_OUT)fs.writeFileSync(auditFile,audit);
header=Buffer.from(JSON.stringify(metadata));
const nextOffset=8+Math.ceil(header.length/4)*4;
const out=Buffer.alloc(nextOffset+bytes.length-8-aligned+ramps.length*2,32);
out.write('SFB1');out.writeUInt32LE(nextOffset-8,4);header.copy(out,8);bytes.copy(out,nextOffset,8+aligned);
ramps.forEach((v,i)=>out.writeInt16LE(v,out.length-ramps.length*2+i*2));bytes=out;
const {payload}=binary('roads.bin'),coverage=[],footwayPieces=[];
let pieces=0;
for(let i=0;i<payload.length;i+=16){
  const ax=payload.readFloatLE(i),az=payload.readFloatLE(i+4);
  const dx=payload.readFloatLE(i+8)-ax,dz=payload.readFloatLE(i+12)-az,len=Math.hypot(dx,dz);
  if(len<.1)continue;
  const n=Math.ceil(len/16);
  for(let j=0;j<n;j++,pieces++){
    const x=ax+dx*(j+.5)/n,z=az+dz*(j+.5)/n;
    const ids=graph.buckets.get(Math.floor(x/64)*4096+Math.floor(z/64))??[];
    let covered=false,vehicle=false;
    for(const id of ids){
      const e=fitted[id],rx=x-e.ax,rz=z-e.az,t=rx*e.ux+rz*e.uz;
      if(Math.abs(dx*e.ux+dz*e.uz)<=.85*len||t< -2||t>e.length+2||
        Math.abs(rz*e.ux-rx*e.uz)>=Math.min(e.curbLeft,e.curbRight))continue;
      covered=true;
      if(!e.footway){vehicle=true;break;}
    }
    if(covered&&!vehicle)footwayPieces.push(pieces);
    const slot=pieces>>3;
    coverage[slot]=(coverage[slot]??0)|(Number(covered)<<(pieces&7));
  }
}
const meta=Buffer.from(JSON.stringify({format:'sf-street-paint-coverage',pieces,footwayPieces})),n=Math.ceil(meta.length/4)*4;
const paint=Buffer.alloc(8+n+coverage.length,32);
paint.write('SFB1');paint.writeUInt32LE(n,4);meta.copy(paint,8);paint.set(coverage,8+n);
for (const [name, data] of [['streets.bin',bytes],['streets.bin.gz',gzipSync(bytes,{level:9})],
  ['street-paint.bin',paint],['street-paint.bin.gz',gzipSync(paint,{level:9})]]) {
  const url = process.env.STREET_BAKE_OUT?`${process.env.STREET_BAKE_OUT}/${name}`:new URL(name,root);
  if (process.argv.includes('--check')) {
    if (!fs.readFileSync(url).equals(data)) throw Error(`Stale ${name}`);
  } else fs.writeFileSync(url,data);
}
console.log(JSON.stringify({nodes:nodes.size,links:links.length,surveyedJunctions:corners.length,buildingExclusions:buildingAudit.exclusions.length,pinchedLinks:Object.keys(buildingAudit.pinches).length,blockedStations:buildingAudit.blocked.length,blockedLinks:new Set(buildingAudit.blocked.map(row=>row.id)).size,metres:totals,disposition}));
