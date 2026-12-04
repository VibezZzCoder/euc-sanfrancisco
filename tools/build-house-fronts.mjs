// SF Spin-off: EUC Thrills — © 2026 VibezZzCoder, MIT. No network inputs.
import fs from 'node:fs';
import {decodeHouseFronts} from '../js/sf-house-data.js';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { gzipSync,gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { worldLines, worldPolygons, ringArea, bbox, rdp, rdpRing } from './geo-base.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
// Hash actual bytes, using relative logical names so independent checkouts agree.
// Sidewalk profiles are a second stage, fitted without changing the original parcel identity.
const inputs=new Map();
function read(name){
  const bytes=fs.readFileSync(path.join(root,name));
  inputs.set(name,createHash('sha256').update(bytes).digest('hex'));
  return bytes;
}
for(const dependency of ['tools/build-house-fronts.mjs','tools/geo-base.mjs','tools/frame.json','js/sf-house-street-config.js','tools/house-sidewalk-ground.mjs'])read(dependency);
function bin(name, Type) {
  const bytes = read(name), end = 8 + bytes.readUInt32LE(4);
  if (bytes.toString('ascii',0,4) !== 'SFB1') throw Error(name);
  return [JSON.parse(bytes.toString('utf8',8,end)),new Type(bytes.buffer,bytes.byteOffset + end,(bytes.length-end)/Type.BYTES_PER_ELEMENT)];
}
const manifest = JSON.parse(read('data/region/manifest.json'));
const geo = JSON.parse(read('js/sf-places.js').toString().split('PLACE_DATA = ')[1].split(';\n')[0]);
const districts = geo.neighborhoods;
function inside(x,z,ring) {
  let hit = false;
  for (let i=0,j=ring.length-1;i<ring.length;j=i++) {
    const [ax,az]=ring[i], [bx,bz]=ring[j];
    if ((az>z)!==(bz>z) && x<(bx-ax)*(z-az)/(bz-az)+ax) hit=!hit;
  }
  return hit;
}
function district(x,z) {
  return districts.findIndex(({bounds:[x0,z0,x1,z1],polygons}) => x>=x0 && x<=x1 && z>=z0 && z<=z1 && polygons.some(([outer,...holes])=>inside(x,z,outer)&&!holes.some(h=>inside(x,z,h))));
}
// Rasterize chord bounds into a loose grid. Rank all four wall midpoints by street clearance;
// reject a chord behind the face or running directly into it. Keep an adjacent front at corners.
const raw=process.env.GEO_RAW || path.join(root,'data/raw');
async function* features(layer){
  const name=`datasf/${layer}-city.geojson`, hash=createHash('sha256');
  const stream=fs.createReadStream(path.join(raw,name));
  stream.on('data',chunk=>hash.update(chunk));
  const lines=createInterface({input:stream,crlfDelay:Infinity});
  let n=0;
  for await(const line of lines){
    if(!line.startsWith('{"type":"Feature",'))continue;
    n++;yield JSON.parse(line.replace(/,$/,''));
  }
  if(!n)throw Error(`No features read from ${layer}`);
  inputs.set(name,hash.digest('hex'));
}
const bins=new Map(), cell=96;
for await(const feature of features('neighborhoods')){
  const district=districts.find(d=>d.name===feature.properties.nhood);
  if(!district)throw Error(`Unrecognized neighbourhood: ${feature.properties.nhood}`);
  district.polygons=worldPolygons(feature.geometry);
  const {x0,x1,z0,z1}=bbox(district.polygons.flat(2));
  district.bounds=[x0,z0,x1,z1];
}
const key=(x,z)=>x+','+z;
function addSegment(index,x,z,X,Z){
  const segment=[x,z,X-x,Z-z,Math.hypot(X-x,Z-z)];
  if(segment[4]<.25)return;
  for(let a=Math.floor(Math.min(x,X)/cell);a<=Math.floor(Math.max(x,X)/cell);a++)
    for(let b=Math.floor(Math.min(z,Z)/cell);b<=Math.floor(Math.max(z,Z)/cell);b++){
      const k=key(a,b);if(!index.has(k))index.set(k,[]);index.get(k).push(segment);
    }
}
const kerbs=new Map();
for(const [layer,index] of [['streets',bins],['curbs',kerbs]]){
  for await(const feature of features(layer)){
    if(layer==='streets'&&!feature.properties.streetname || layer==='curbs'&&feature.properties.layer!=='CURBS')continue;
    for(const line of worldLines(feature.geometry)){
      const points=rdp(line,.45);
      for(let i=1;i<points.length;i++)addSegment(index,...points[i-1],...points[i]);
    }
  }
}
function streetSides(x,z,w,d,yaw){
  const scores=[],streets=[];
  for(let f=0;f<4;f++){
    const angle=yaw+f*Math.PI/2,nx=Math.sin(angle),nz=Math.cos(angle);
    const depth=(f%2?w:d)/2,px=x+depth*nx,pz=z+depth*nz;
    let bestRoad=Infinity,bestKerb=Infinity,street=null;
    for(let a=Math.floor(px/cell)-1;a<=Math.floor(px/cell)+1;a++)for(let b=Math.floor(pz/cell)-1;b<=Math.floor(pz/cell)+1;b++){
      const bucket=key(a,b);
      for(const index of [bins,kerbs])for(const [ax,az,dx,dz,len] of index.get(bucket)||[]){
        const t=Math.max(0,Math.min(1,((px-ax)*dx+(pz-az)*dz)/(len*len)));
        const ex=ax+t*dx-px,ez=az+t*dz-pz;
        const score=Math.hypot(ex,ez)+22*Math.abs((dx*nx+dz*nz)/len)+(ex*nx+ez*nz<0?35:0);
        if(index===bins){if(score<bestRoad){bestRoad=score;street=[px+ex,pz+ez];}}
        else bestKerb=Math.min(bestKerb,score);
      }
    }scores.push(bestRoad+.2*Math.min(20,bestKerb));streets.push(street);
  }
  return scores.map((score,face)=>({score,face,street:streets[face]})).sort((a,b)=>a.score-b.score);
}
const [mh,runs]=bin(manifest.mask.url,Uint32Array),mask=new Uint8Array(mh.w*mh.h);let at=0;
for(const run of runs){mask.fill(run&255,at,at+(run>>>8));at+=run>>>8;}
const grid=manifest.city,heights=new Float32Array(grid.w*grid.h).fill(manifest.waterLevel);
for(const file of grid.files){const [h,q]=bin(file.url,Uint16Array);const ox=Math.round((h.originX-grid.x0)/grid.step),oz=Math.round((h.originZ-grid.z0)/grid.step);
  for(let j=0;j<h.h;j++)for(let i=0;i<h.w;i++)heights[(oz+j)*grid.w+ox+i]=h.minH+q[j*h.w+i]*h.scale;}
function elevation(x,z){const u=Math.max(0,Math.min(grid.w-1.001,(x-grid.x0)/grid.step)),v=Math.max(0,Math.min(grid.h-1.001,(z-grid.z0)/grid.step)),i=Math.floor(u),j=Math.floor(v),a=u-i,b=v-j,idx=j*grid.w+i;
  return (1-b)*((1-a)*heights[idx]+a*heights[idx+1])+b*((1-a)*heights[idx+grid.w]+a*heights[idx+grid.w+1]);}
const names=['Edwardian','Sunset','Marina','Apartment','Shop','Industrial','Civic'];
function classify(name,land,w,d,h,corner){
  if(land===7 && (w*d>260 || h<5) || w*d>1800 && h<12)return 5;
  if(corner && w>9 && w<42 && h>5 && h<18 && !/Park|Presidio/.test(name))return 4;
  if(h>13 || w>15 && h>10 || Math.min(w,d)>22)return 3;
  if(name==='Marina'||name==='Seacliff')return 2;
  if(/Sunset|Richmond|Lakeshore|West of Twin Peaks|Excelsior|Portola|Visitacion|Oceanview/.test(name))return 1;
  return 0;
}
const stride=24, count=manifest.buildings.stats.boxes, rows=Buffer.alloc(stride*count),counts=new Map(), kinds=Array(names.length).fill(0);let index=0;
// Index box centres once, then discard each source parcel immediately after testing it.
const sites=new Map(), parcelArea=new Float64Array(count).fill(Infinity), use=new Uint8Array(count);
let ordinal=0;
for(const file of manifest.buildings.files){
  const [tile,q]=bin(file.url,Int32Array);
  for(let k=0;k<q.length;k+=7,ordinal++){
    const x=tile.originX+q[k]*.1,z=tile.originZ+q[k+1]*.1;
    const id=key(Math.floor(x/cell),Math.floor(z/cell));
    if(!sites.has(id))sites.set(id,[]);
    sites.get(id).push({x,z,ordinal,w:q[k+4]*.1,d:q[k+5]*.1,angle:q[k+6]*.0001,base:q[k+2],roof:q[k+3]});
  }
}
for await(const feature of features('landuse')){
  const p=feature.properties;
  const retail=Number(p.retail),industrial=Number(p.pdr),units=Number(p.resunits);
  const civic=Number(p.cie)>0 && ![retail,industrial,units,+p.mips,+p.visitor,+p.med].some(n=>n>0);
  const family=civic?6:industrial>Math.max(retail,units*800)?5:retail>0&&retail>=industrial?4:units>=12?3:units>0?1:0;
  for(const [outer,...holes] of worldPolygons(feature.geometry)){
    const area=Math.abs(ringArea(outer)),{x0,z0,x1,z1}=bbox(outer);
    for(let a=Math.floor(x0/cell);a<=Math.floor(x1/cell);a++)
      for(let b=Math.floor(z0/cell);b<=Math.floor(z1/cell);b++)
        for(const site of sites.get(key(a,b))||[]){
          const {x,z,ordinal}=site;
          if(area>=parcelArea[ordinal]||x<x0||x>x1||z<z0||z>z1)continue;
          if(!inside(x,z,outer)||holes.some(hole=>inside(x,z,hole)))continue;
          use[ordinal]=family;parcelArea[ordinal]=area;
        }
  }
}
// Retain a surveyed taper only where the source heights and all four enclosing box
// edges match. A hole, split or ambiguous footprint keeps its existing decomposition.
const parents=new Array(count),outlines=new Map(),footprintLots=new Array(count),peakAboveMedian=new Uint16Array(count);
for await(const feature of features('buildings')){
  const base=Math.round(Number(feature.properties.gnd_min_m)*10),roof=Math.round(Number(feature.properties.median_1st_m)*10);
  for(const [outer,...holes] of worldPolygons(feature.geometry)){
    const bounds=bbox(outer);
    for(let a=Math.floor(bounds.x0/cell);a<=Math.floor(bounds.x1/cell);a++)
      for(let b=Math.floor(bounds.z0/cell);b<=Math.floor(bounds.z1/cell);b++)
        for(const site of sites.get(key(a,b))||[]){
          if(site.base!==base||site.roof!==roof||!inside(site.x,site.z,outer)||holes.some(h=>inside(site.x,site.z,h)))continue;
          parents[site.ordinal]=outer;
           footprintLots[site.ordinal]=String(feature.properties.mblr||'').replace(/^SF/,'');
          const peak=Number(feature.properties.peak_1st_m);
          if(peak*10>roof)peakAboveMedian[site.ordinal]=Math.min(65535,Math.round(peak*10-roof));
        }
    if(holes.length)continue;
    if(bounds.x1-bounds.x0>80||bounds.z1-bounds.z0>80)continue;
    const points=rdpRing(outer,.15);
    if(points.length!==4)continue;
    const area=Math.abs(ringArea(points)), candidates=[];
    for(let a=Math.floor(bounds.x0/cell);a<=Math.floor(bounds.x1/cell);a++)
      for(let b=Math.floor(bounds.z0/cell);b<=Math.floor(bounds.z1/cell);b++)
        for(const site of sites.get(key(a,b))||[]){
          if(site.base!==base||site.roof!==roof||area<.75*site.w*site.d||area>.94*site.w*site.d)continue;
          const c=Math.cos(site.angle),s=Math.sin(site.angle);
          const local=points.map(([x,z])=>[((x-site.x)*c-(z-site.z)*s)/site.w,((x-site.x)*s+(z-site.z)*c)/site.d]);
          const {x0,x1,z0,z1}=bbox(local);
          if(Math.max(Math.abs(x0+.5)*site.w,Math.abs(x1-.5)*site.w,Math.abs(z0+.5)*site.d,Math.abs(z1-.5)*site.d)>.21)continue;
          if(new Set(local.map(([u,v])=>(u>0?1:0)+(v>0?2:0))).size!==4)continue;
          candidates.push([site.ordinal,local]);
        }
    if(candidates.length===1)outlines.set(...candidates[0]);
  }
}
// Assessor roll: one year per parcel only when the nonzero architectural records agree.
const years=new Map(), parcelYears=new Uint16Array(count), spans=new Float32Array(2*count);
for await(const {properties:p} of features('assessment')){
  const year=Number(p.year_property_built),id=p.parcel_number;
  if(!id||!Number.isInteger(year)||year<1800||year>2026)continue;
  years.set(id,years.has(id)&&years.get(id)!==year?0:year);
}
const lotAreas=new Float64Array(count).fill(Infinity);
for await(const feature of features('parcels')){
  const p=feature.properties;
  for(const [outer,...holes] of worldPolygons(feature.geometry)){
    const area=Math.abs(ringArea(outer)),{x0,x1,z0,z1}=bbox(outer);
    for(let a=Math.floor(x0/cell);a<=Math.floor(x1/cell);a++)
      for(let b=Math.floor(z0/cell);b<=Math.floor(z1/cell);b++)
        for(const site of sites.get(key(a,b))||[]){
          const {x,z,ordinal,angle}=site;
          if(area>=lotAreas[ordinal]||x<x0||x>x1||z<z0||z>z1)continue;
          if(!inside(x,z,outer)||holes.some(hole=>inside(x,z,hole)))continue;
          lotAreas[ordinal]=area;parcelYears[ordinal]=years.get(footprintLots[ordinal])||years.get(p.blklot)||years.get(p.mapblklot)||0;
          // Intersect the lot at the wall centre, across either possible front. Nearest
          // crossings on both sides avoid combining wings of a concave block-sized lot.
          for(let axis=0;axis<2;axis++){
            const c=Math.cos(angle+axis*Math.PI/2),s=Math.sin(angle+axis*Math.PI/2);
            let left=-Infinity,right=Infinity;
            for(const ring of [outer,...holes])for(let j=0,k=ring.length-1;j<ring.length;k=j++){
              const [ax,az]=ring[k],[bx,bz]=ring[j],v0=(ax-x)*s+(az-z)*c,v1=(bx-x)*s+(bz-z)*c;
              if((v0>0)===(v1>0))continue;
              const t=v0/(v0-v1),u=(ax+(bx-ax)*t-x)*c-(az+(bz-az)*t-z)*s;
              if(u<0)left=Math.max(left,u);else right=Math.min(right,u);
            }
            spans[2*ordinal+axis]=right-left;
          }
        }
  }
}
// Filled footprints, rather than only their centres, own all grid cells they cross.
const solids=new Map();
for(const entries of sites.values())for(const b of entries){
  b.c=Math.cos(b.angle);b.s=Math.sin(b.angle);
  const rx=(Math.abs(b.c)*b.w+Math.abs(b.s)*b.d)/2,rz=(Math.abs(b.s)*b.w+Math.abs(b.c)*b.d)/2;
  for(let ix=Math.floor((b.x-rx)/16);ix<=Math.floor((b.x+rx)/16);ix++)for(let iz=Math.floor((b.z-rz)/16);iz<=Math.floor((b.z+rz)/16);iz++){
    const k=key(ix,iz);if(!solids.has(k))solids.set(k,[]);solids.get(k).push(b);
  }
}
// This datum chooses the frontage design. The sidewalk fit is applied afterwards;
// never let a new street crossfall move a door or change its handedness.
function entranceGroundAt(x,z){
  const u=Math.max(0,Math.min(grid.w-1.001,(x-grid.x0)/grid.step)),v=Math.max(0,Math.min(grid.h-1.001,(z-grid.z0)/grid.step));
  const i=Math.floor(u),j=Math.floor(v),a=u-i,b=v-j,k=j*grid.w+i;
  return a+b<=1?heights[k]*(1-a-b)+heights[k+1]*a+heights[k+grid.w]*b:
    heights[k+1]*(1-b)+heights[k+grid.w]*(1-a)+heights[k+grid.w+1]*(a+b-1);
}
function exposed(x,z,nx,nz,street,id){
  if(!street)return false;
  const sx=x+nx*.5,sz=z+nz*.5;
  if(parents[id]&&inside(sx,sz,parents[id]))return false;
  const dx=street[0]-sx,dz=street[1]-sz,len=Math.hypot(dx,dz);
  if(dx*nx+dz*nz<0 || len>65)return false;
  // Segment/OBB slab clipping: even a narrow sliver between metre samples blocks access.
  const seen=new Set();
  for(let ix=Math.floor((Math.min(sx,street[0])-.15)/16);ix<=Math.floor((Math.max(sx,street[0])+.15)/16);ix++)
    for(let iz=Math.floor((Math.min(sz,street[1])-.15)/16);iz<=Math.floor((Math.max(sz,street[1])+.15)/16);iz++)
      for(const b of solids.get(key(ix,iz))||[]){
        if(b.ordinal===id||seen.has(b))continue;seen.add(b);
        const px=sx-b.x,pz=sz-b.z;let lo=0,hi=1;
        for(const [origin,delta,half] of [[px*b.c-pz*b.s,dx*b.c-dz*b.s,b.w/2+.06],[px*b.s+pz*b.c,dx*b.s+dz*b.c,b.d/2+.06]]){
          if(Math.abs(delta)<1e-9){if(Math.abs(origin)>half){hi=-1;break;}}
          else{const t0=(-half-origin)/delta,t1=(half-origin)/delta;lo=Math.max(lo,Math.min(t0,t1));hi=Math.min(hi,Math.max(t0,t1));}
        }
        if(hi>=lo)return false;
      }
  return true;
}
const thresholds=[], signs=new Map();
// Full-detail lettering is only legible nearby. Reserve a generic name in a 320 m radius;
// other shops get a plain fascia until there is space for a different name.
function reserveSign(x,z,variant){
  const ix=Math.floor(x/320),iz=Math.floor(z/320);
  for(let i=ix-1;i<=ix+1;i++)for(let j=iz-1;j<=iz+1;j++)
    for(const p of signs.get(`${i},${j},${variant}`)||[])if(Math.hypot(x-p[0],z-p[1])<320)return false;
  const key=`${ix},${iz},${variant}`;if(!signs.has(key))signs.set(key,[]);signs.get(key).push([x,z]);return true;
}
sites.clear();
const shapeRecords=[];
const eras={unknown:0,'before 1919':0,'1919–1945':0,'1946–1970':0,'after 1970':0};
for(const file of manifest.buildings.files){const [tile,q]=bin(file.url,Int32Array);
  for(let k=0;k<q.length;k+=7,index++){
    const x=tile.originX+q[k]*.1,z=tile.originZ+q[k+1]*.1,y=q[k+2]*.1,w=q[k+4]*.1,d=q[k+5]*.1,yaw=q[k+6]*.0001;
    const sides=streetSides(x,z,w,d,yaw),id=district(x,z),name=districts[id]?.name??'Beyond neighbourhood polygons';
    const land=mask[Math.floor((z-mh.originZ)/mh.cell)*mh.w+Math.floor((x-mh.originX)/mh.cell)];
    const year=parcelYears[index]||years.get(footprintLots[index])||0;
    function survey(side,secondary=false,primaryKind=null){
      const {face,street}=side,width=face%2?d:w,depth=face%2?w:d,angle=yaw+face*Math.PI/2,c=Math.cos(angle),s=Math.sin(angle);
      let kind=use[index]>=3?use[index]:classify(name,land,width,depth,(q[k+3]-q[k+2])*.1,0);
      if(year&&kind<=1)kind=year<=1918?0:1;
      if(primaryKind!==null)kind=primaryKind;
      const measured=spans[2*index+face%2],span=!secondary&&measured>=3.5&&measured<=24?Math.round(measured*100)/100:0;
      const lots=Math.max(1,Math.round(width/(span||(kind===5?18:kind===3||kind===6?11.5:7.62))));
      const units=[];
      for(let j=0;j<lots;j++){
        const point=u=>{const along=((j+u)/lots-.5)*width;return [x+c*along+s*depth/2,z-s*along+c*depth/2];};
        const mirror=entranceGroundAt(...point(.2),s,c)>entranceGroundAt(...point(.8),s,c);
        const door=point(mirror?.2:.8),garage=point(mirror?.7:.3);
        const open=width/lots>=3.8 && !outlines.has(index) && exposed(...door,s,c,street,index) && exposed(...garage,s,c,street,index);
        units.push({position:door,door:entranceGroundAt(...door,s,c),garage:entranceGroundAt(...garage,s,c),mirror,open});
      }
      return {face,width,depth,span,kind,units};
    }
    let primary=survey(sides[0]);
    if(!primary.units.some(u=>u.open))for(const side of sides.slice(1)){
      const alt=survey(side);if(alt.units.some(u=>u.open)){primary=alt;break;}
    }
    const {face,width,depth,kind,span}=primary;
    let corner=0,secondary;
    for(const side of sides){
      const turn=(side.face-face+4)%4;if(side.score>=19||turn%2!==1)continue;
      const candidate=survey(side,true,kind);if(candidate.units.some(u=>u.open)){corner=turn;secondary=candidate;break;}
    }
    eras[!year?'unknown':year<1919?'before 1919':year<=1945?'1919–1945':year<=1970?'1946–1970':'after 1970']++;
    const i=index*stride;rows[i]=id+1;rows[i+1]=kind;rows[i+2]=face;rows[i+3]=corner;
    rows.writeUInt16LE(year,i+12);
    rows.writeUInt16LE(span>=3.5&&span<=24?Math.round(span*100):0,i+14);
    rows.writeUInt16LE(peakAboveMedian[index],i+16);
    rows.writeUInt16LE(((Math.imul(Math.round(x*10),73856093)^Math.imul(Math.round(z*10),19349663))>>>0)%65536,i+18);
    const angle=yaw+face*Math.PI/2,c=Math.cos(angle),s=Math.sin(angle);
    if(outlines.has(index)){
      const shape=Buffer.alloc(12);shape.writeUInt32LE(index);
      for(let [u,v] of outlines.get(index)){
        for(let k=0;k<face;k++)[u,v]=[-v,u];
        const slot=(u>0?1:0)+(v>0?2:0);
        shape.writeInt8(Math.round(Math.max(-1,Math.min(1,u*2))*127),4+2*slot);
        shape.writeInt8(Math.round(Math.max(-1,Math.min(1,v*2))*127),5+2*slot);
      }
      shapeRecords.push(shape);
    }
    for(let n=0;n<4;n++){const u=(n%2-.5)*width,v=(Math.floor(n/2)-.5)*depth;
      rows.writeInt16LE(Math.round(10*(elevation(x+c*u+s*v,z-s*u+c*v)-y)),i+4+2*n);}
    const bottom=Math.min(-1,...[0,1,2,3].map(j=>rows.readInt16LE(i+4+2*j)/10))-.3+y;
    rows.writeUInt32LE(thresholds.length/4,i+20);
    for(const [j,u] of [...primary.units,...(secondary?.units||[])].entries()){
      const cm=h=>Math.max(0,Math.min(8191,Math.round((h-bottom)*50)+1024));
      const door=cm(u.door),garage=cm(u.garage);
      const open=u.open && (kind!==6 || j===primary.units.findIndex(v=>v.open));
      // Stable district weighting: warmer Valencia and Castro, quieter shop boards on Noe,
      // cool Portola paint; use the remaining sign types citywide where there is no reference.
      const bias=name==='Mission'?0:name==='Castro/Upper Market'?2:name==='Noe Valley'?4:name==='Portola'?6:id;
      const label=(rows.readUInt16LE(i+18)+bias+j)%8;
      const sign=kind===4&&open&&reserveSign(...u.position,label);

      thresholds.push(door&255,(door>>8)+(open?128:0)+(label%4)*32,garage&255,(garage>>8)+(u.mirror?128:0)+(label>=4?32:0)+(sign?64:0));
    }
    kinds[kind]++;counts.set(name,(counts.get(name)||0)+1);
  }
}
if(index!==count)throw Error('Missing boxes');
const inputSHA256=createHash('sha256').update(JSON.stringify([...inputs].sort())).digest('hex');
function packed(metadata,payload){
  const text=JSON.stringify(metadata),header=Buffer.from(text.padEnd(Math.ceil(text.length/8)*8)),prefix=Buffer.alloc(8);
  prefix.write('SFB1');prefix.writeUInt32LE(header.length,4);
  return Buffer.concat([prefix,header,...payload]);
}
let output=packed({format:'sf-house-fronts',version:3,count,stride,inputSHA256},[rows,Buffer.from(thresholds)]);
// A raw layout change needs a new native street survey. Never overwrite an existing
// sidewalk fit with an unfitted bake. --base-output writes the intermediate for the packer.
const baseOption=process.argv.indexOf('--base-output');
if(baseOption>=0){fs.writeFileSync(process.argv[baseOption+1],output);process.exit(0);}
const fitted=fs.readFileSync(path.join(root,'data/region/house-fronts.bin'));
const offset=8+fitted.readUInt32LE(4),header=JSON.parse(fitted.toString('utf8',8,offset));
const decoded=decodeHouseFronts({header,offset,buf:fitted.buffer.slice(fitted.byteOffset,fitted.byteOffset+fitted.length)});
if(header.version!==4 || !Buffer.from(decoded.buf).equals(output.subarray(8+output.readUInt32LE(4))))
  throw Error('Changed house layout: survey fitted openings, then run pack-house-sidewalks.py');
output=fitted;
// Keep the original surveyed outline file format and padding stable for other readers.
const shapeHeader=JSON.stringify({format:'sf-house-quads',version:1,count:shapeRecords.length,stride:12}).padEnd(80);
const prefix=Buffer.alloc(8);prefix.write('SFB1');prefix.writeUInt32LE(80,4);
const shapes=Buffer.concat([prefix,Buffer.from(shapeHeader),...shapeRecords]);
const check=process.argv.includes('--check'),write=process.argv.includes('--write')||!check;
for(const [stem,rawBytes] of [['house-fronts',output],['house-quads',shapes]])
for(const [name,bytes] of [[`${stem}.bin`,rawBytes],[`${stem}.bin.gz`,gzipSync(rawBytes,{level:9})]]){
  const p=path.join(root,'data/region',name);
  if(write)fs.writeFileSync(p,bytes);
  if(check){const actual=fs.readFileSync(p);if(!(name.endsWith('.gz')?gunzipSync(actual).equals(rawBytes):actual.equals(bytes)))throw Error('Stale '+p);}
}
console.log(JSON.stringify({inputSHA256,inputs:inputs.size,count,quads:shapeRecords.length,footprintMatches:footprintLots.filter(v=>v!==undefined).length,landUseMatches:parcelArea.reduce((n,v)=>n+Number(Number.isFinite(v)),0),lotMatches:lotAreas.reduce((n,v)=>n+Number(Number.isFinite(v)),0),eras,kinds:Object.fromEntries(names.map((s,i)=>[s,kinds[i]])),districts:Object.fromEntries(counts)},null,2));
