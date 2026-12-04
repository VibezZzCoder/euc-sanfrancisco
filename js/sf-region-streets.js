// DataSF-derived, estimated regional street sections. See provenance/region-streets.md.
// A tile's contact and drawing are two evaluations of the same clipped planar grid.
import {atEnd,createSiteRegistry,outsideSites,ownsPoint} from './sf-street-sites.js';
const MIN_TREAD=.6;
// Offset half-planes at a rotated right angle meet up to sqrt(2) times farther in X/Z.
const TOE_BOUNDS=MIN_TREAD*Math.SQRT2;
const TILE = 64, STEP = 4, MOUTH_SAMPLES = 32;
// Downtown kerb raster (geo-curbs.mjs: core bounds plus 60 m).
export const downtown={x0:-2523,x1:1630,z0:-2831,z1:2638};
const coreOwns=(x,z)=>x>=downtown.x0&&x<=downtown.x1&&z>=downtown.z0&&z<=downtown.z1;
const coreJoin=(x,z)=>x>=downtown.x0-160&&x<=downtown.x1+160&&z>=downtown.z0-160&&z<=downtown.z1+160;
const tileKey = (i, j) => i * 4096 + j;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function streetGraph({buf, header, offset}) {
  const corners=header.corners??[];
  const rampCount=header.ramps??0;
  if (header.format !== 'sf-region-streets' || ![2,3,4].includes(header.version) ||
      buf.byteLength-offset !== header.nodes*8+header.links*24+corners.length*625+rampCount*4) throw Error('Invalid regional street graph');
  const nodes = new Float32Array(buf,offset,header.nodes*2);
  const links = new DataView(buf,offset+nodes.byteLength);
  const degree = new Uint8Array(header.nodes), buckets = new Map();
  const pinches=header.pinches??{};
  // stop bars painted where the outer traffic stops and the survey marks none (setStopPaint; bit 0 end A, bit 1 end B)
  let stopPaint=null;
  let edge=function(i) {
    const k=i*24, a=links.getUint16(k,true), b=links.getUint16(k+2,true), type=links.getUint8(k+20);
    const ax=nodes[a*2], az=nodes[a*2+1], bx=nodes[b*2], bz=nodes[b*2+1];
    const length=Math.hypot(bx-ax,bz-az);
    const curbLeft=links.getUint16(k+12,true)/100,curbRight=links.getUint16(k+14,true)/100;
    return {a,b,ax,az,bx,bz,length,crossings:header.crossings?.[i],pinch:pinches[i],footway:!!(links.getUint8(k+22)&8),ux:(bx-ax)/length,uz:(bz-az)/length,type,half:(curbLeft+curbRight)/2,
      curbLeft,curbRight,left:links.getUint16(k+16,true)/100,right:links.getUint16(k+18,true)/100,
      cnn:links.getUint32(k+4,true),name:header.names[links.getUint16(k+8,true)],direction:links.getInt8(k+10),
      roadClass:links.getUint8(k+11),controls:links.getUint8(k+21),surveyFlags:links.getUint8(k+22),stopPaint:stopPaint?stopPaint[i]:0};
  };
  const grazingJoins=[];
  const trench=bareTrench(header.links,edge);
  for (let i=0;i<header.links;i++) {
    const e=edge(i); degree[e.a]++; degree[e.b]++;
    for(const [x,z] of [[e.ax,e.az],[e.bx,e.bz]]){
      const west=x===downtown.x0;
      if(!west&&z!==downtown.z1)continue;
      const normal=Math.abs(west?e.ux:e.uz);
      if(normal<.001||normal>=.30)continue;
      const start=west?z:x,lateral=west?e.ux:-e.uz;
      const a=start-e.left/lateral,b=start+e.right/lateral;
      const direction=Math.sign(west?-e.ux:e.uz);
      grazingJoins.push({west,min:Math.min(a,b),max:Math.max(a,b),
        tangent:direction*(west?e.uz:e.ux),normal});
    }
    // A vertex interpolates distances up to the 32 m field limit. Allow the
    // second link's 3 m corner blend as well, on either side of a tile seam.
    const margin=Math.max(e.left,e.right)+35;
    for (let tx=Math.floor((Math.min(e.ax,e.bx)-margin)/TILE);tx<=Math.floor((Math.max(e.ax,e.bx)+margin)/TILE);tx++)
      for (let tz=Math.floor((Math.min(e.az,e.bz)-margin)/TILE);tz<=Math.floor((Math.max(e.az,e.bz)+margin)/TILE);tz++) {
        const key=tileKey(tx,tz);
        if (!buckets.has(key)) buckets.set(key,[]);
        buckets.get(key).push(i);
      }
  }
  const cornerTiles=new Map(),cornerValues=new Int8Array(buf,offset+nodes.byteLength+header.links*24,corners.length*625);
  for(const [index,[x0,z0]] of corners.entries()){
    for(let tx=Math.floor(x0/TILE);tx<=Math.floor((x0+48)/TILE);tx++)
      for(let tz=Math.floor(z0/TILE);tz<=Math.floor((z0+48)/TILE);tz++){
        const key=tileKey(tx,tz);
        if(!cornerTiles.has(key))cornerTiles.set(key,[]);
        cornerTiles.get(key).push({x0,z0,offset:index*625});
      }
  }
  const rampTiles=new Map(),rampView=new DataView(buf,cornerValues.byteOffset+cornerValues.byteLength);
  for(let i=0;i<rampCount;i++){
    const x=rampView.getInt16(i*4,true)/2,z=rampView.getInt16(i*4+2,true)/2;
    for(let a=Math.floor((x-8)/TILE);a<=Math.floor((x+8)/TILE);a++)
      for(let b=Math.floor((z-8)/TILE);b<=Math.floor((z+8)/TILE);b++){
        const key=tileKey(a,b);
        if(!buckets.has(key))continue;
        if(!rampTiles.has(key))rampTiles.set(key,[]);
        rampTiles.get(key).push(x,z);
      }
  }
  const surveyEdge=edge;
  if(trench)edge=i=>{const e=surveyEdge(i);if(trench.cnns.has(e.cnn))e.bare=trench.strip;return e;};
  return {grazingJoins,excludedBuildings:header.excludedBuildings??[],walkBuildings:header.walkBuildings??[],edge,degree,buckets,cornerTiles,cornerValues,rampTiles,surveyRamps:header.version>=4,count:header.links,
    setStopPaint(flags){if(flags&&flags.length!==header.links)throw Error('stop paint flags do not match the street graph');stopPaint=flags;}};
}

// Geary Boulevard passes under Fillmore Street in a trench (bare-earth survey: floor 33.6 m, plateau
// about 39.4 m). The centrelines do not say so: the main pair (CNN 6041101/6041201) has no node at
// Fillmore and the four frontage links end on one node in the middle of the trench, so their estimated
// sidewalk bands, and those of Fillmore and of Avery Street's corner, left fragments between the carriageways. Until the underpass is
// built, these links carry no sidewalk band between the two frontage centrelines (the medians are flush
// ground); the outer building-front walks and their corners are unchanged.
const TRENCH_MAIN=[6041101,6041201],TRENCH_FRONTAGE=[6041102,6041103,6041202,6041203],TRENCH_CROSS=[5546000,5547000,2566000];
function bareTrench(count,edge){
  const main=[],side=[];
  for(let i=0;i<count;i++){
    const e=edge(i),k=TRENCH_MAIN.indexOf(e.cnn);
    // The long chord through the trench (the records continue beyond it in short pieces).
    if(k>=0&&e.length>(main[k]?.length??0))main[k]=e;
    else if(TRENCH_FRONTAGE.includes(e.cnn))side.push(e);
  }
  if(!main[0]||!main[1]||!side.length)return null;
  const [p,q]=main,ax=(p.ax+q.ax)/2,az=(p.az+q.az)/2,bx=(p.bx+q.bx)/2,bz=(p.bz+q.bz)/2;
  const L=Math.hypot(bx-ax,bz-az),ux=(bx-ax)/L,uz=(bz-az)/L;
  const across=(x,z)=>(z-az)*ux-(x-ax)*uz;
  let lo=0,hi=0;
  for(const e of side)for(const s of [across(e.ax,e.az),across(e.bx,e.bz)])
    if(Math.abs(s)>8){lo=Math.min(lo,s);hi=Math.max(hi,s);}
  // Plain numbers: edges are posted to the street worker by structured clone.
  return {cnns:new Set([...TRENCH_MAIN,...TRENCH_FRONTAGE,...TRENCH_CROSS]),strip:{ax,az,ux,uz,L,lo,hi}};
}
function inStrip(b,x,z){
  const t=(x-b.ax)*b.ux+(z-b.az)*b.uz,s=(z-b.az)*b.ux-(x-b.ax)*b.uz;
  return t>=0&&t<=b.L&&s>b.lo&&s<b.hi;
}

// Distance to the union gives one intersection pad, rather than a kerb across every arm.
// A link's round caps join the next chord around a bend. The closest second road rounds
// an inside intersection corner; straight residential streets are intentionally unstriped.
// A street deck (js/sf-street-decks.js) narrows the link to the bridge's own section: kerb and walk
// widths [curbLeft, curbRight, left, right] taper over stations t[0]..t[1] and t[2]..t[3] of the link.
function deckWidthAt(w,t){
  const [t0,t1,t2,t3]=w.t;
  let from,to,f;
  if(t<t1){from=w.a;to=w.m;f=t1>t0?clamp((t-t0)/(t1-t0),0,1):1;}
  else if(t>t2){from=w.m;to=w.b;f=t3>t2?clamp((t-t2)/(t3-t2),0,1):0;}
  else return w.m;
  f=f*f*(3-2*f);
  return [0,1,2,3].map(k=>from[k]+(to[k]-from[k])*f);
}
function distances(x,z,edges,degree,surveyRamps) {
  let inner=32, second=32, outer=32, lift=.15;
  for (const e of edges) {
    if(e.footway)continue; // The path is submitted as an exact, flush strip below.
    const rx=x-e.ax, rz=z-e.az, t=clamp(rx*e.ux+rz*e.uz,0,e.length);
    const side=rz*e.ux-rx*e.uz, d=Math.hypot(rx-e.ux*t,rz-e.uz*t);
    const w=e.deckWidth?deckWidthAt(e.deckWidth,t):null;
    let dist=d-(side<0?w?.[0]??e.curbLeft:w?.[1]??e.curbRight);
    let walkDistance=e.bare&&inStrip(e.bare,x,z)?dist:d-(side<0?w?.[2]??e.left:w?.[3]??e.right);
    if(e.pinch&&!w){
      const last=e.pinch.length/2-1,u=t/e.length*last,i=Math.min(last-1,Math.floor(u)),f=u-i;
      const limit=k=>(e.pinch[2*i+k]*(1-f)+e.pinch[2*i+2+k]*f)/100;
      const left=limit(0),right=limit(1),centre=(left+right)/2;
      dist=Math.hypot(rx-e.ux*t+e.uz*centre,rz-e.uz*t-e.ux*centre)-(right-left)/2;
      // A side squeezed inward by a facade loses its walk gradually along
      // the baked taper. Do not leave an isolated raised sliver by the wall.
      const inset=side<centre?left+e.curbLeft:e.curbRight-right;
      const nominal=side<centre?e.left-e.curbLeft:e.right-e.curbRight;
      walkDistance=dist-nominal*(1-clamp(inset/.65,0,1));
    }
    outer=Math.min(outer,walkDistance);
    if (dist>=inner) { second=Math.min(second,dist); continue; }
    second=inner; inner=dist;
    const corner=Math.min(degree[e.a]>=3 ? t : Infinity, degree[e.b]>=3 ? e.length-t : Infinity);
    const crossing=clamp((Math.abs(corner-(e.half+2))-1.2)/2,0,1);
    const driveway=e.type<3 ? clamp((Math.abs((t+e.a%9)%14-7)-1.4)/1.4,0,1) : 1;
    lift=.015+.135*Math.min(surveyRamps?1:crossing,driveway);
  }
  inner-=.65*Math.max(0,1-(second-inner)/3)**2;
  return [inner,outer,lift];
}

function ground(grid,x,z) {
  const gx=(x-grid.x0)/grid.step,gz=(z-grid.z0)/grid.step;
  const i=clamp(Math.floor(gx),0,grid.w-2),j=clamp(Math.floor(gz),0,grid.h-2),u=gx-i,v=gz-j;
  const k=j*grid.w+i,h=grid.heights;
  return u+v<=1 ? h[k]+(h[k+1]-h[k])*u+(h[k+grid.w]-h[k])*v :
    h[k+grid.w+1]-(h[k+grid.w+1]-h[k+grid.w])*(1-u)-(h[k+grid.w+1]-h[k+1])*(1-v);
}

export function streetElevation({header,buf,offset}, coarse) {
  const {originX:x0,originZ:z0,w,h,cell:step,minH,scale}=header;
  if(step!==4 || w<2 || h<2 || buf.byteLength-offset!==w*h*2)throw Error('Invalid street elevation');
  const q=new Uint16Array(buf,offset,w*h),heights=new Float32Array(w*h);
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const k=j*w+i, fine=minH+scale*q[k];
    const blend=Math.min(1,Math.min(i,j,w-1-i,h-1-j)/4);
    const baseline=ground(coarse,x0+i*step,z0+j*step);
    heights[k]=baseline+(fine-baseline)*blend*blend*(3-2*blend);
  }
  return {x0,z0,x1:x0+(w-1)*step,z1:z0+(h-1)*step,w,h,step,heights};
}

function clip(poly, distance) {
  const result=[];
  for(let i=0;i<poly.length;i++) {
    const p=poly[i],q=poly[(i+1)%poly.length],a=distance(p),b=distance(q);
    if(a>=0) result.push(p);
    if((a<0)!==(b<0)) { const t=a/(a-b); result.push(p.map((v,j)=>v+(q[j]-v)*t)); }
  }
  return result;
}

function inRing(ring,x,z){
  let hit=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const [a,b]=ring[i],[c,d]=ring[j];
    if((b>z)!==(d>z)&&x<a+(c-a)*(z-b)/(d-b))hit=!hit;
  }
  return hit;
}
// Keep the parts of a polygon ([x,y,z,...] vertices) inside (or outside) a set of disjoint deck outlines.
// Split along every outline edge that meets the piece, then classify each cell by its centroid.
function clipRings(poly,rings,keepInside){
  const xs=poly.map(p=>p[0]),zs=poly.map(p=>p[2]);
  const minX=Math.min(...xs),maxX=Math.max(...xs),minZ=Math.min(...zs),maxZ=Math.max(...zs);
  let cells=[poly],touched=false;
  for(const ring of rings){
    if(ring.box[2]<minX||ring.box[0]>maxX||ring.box[3]<minZ||ring.box[1]>maxZ)continue;
    touched=true;
    for(let i=0;i<ring.points.length;i++){
      const [ax,az]=ring.points[i],[bx,bz]=ring.points[(i+1)%ring.points.length],dx=bx-ax,dz=bz-az;
      const side=p=>dx*(p[2]-az)-dz*(p[0]-ax);
      cells=cells.flatMap(cell=>{
        if(!cell.some(p=>side(p)>1e-8)||!cell.some(p=>side(p)<-1e-8))return [cell];
        return [clip(cell,side),clip(cell,p=>-side(p))].filter(c=>c.length>=3);
      });
    }
  }
  if(!touched)return keepInside?[]:[poly];
  return cells.filter(cell=>{
    const x=cell.reduce((v,p)=>v+p[0],0)/cell.length,z=cell.reduce((v,p)=>v+p[2],0)/cell.length;
    return rings.some(r=>inRing(r.points,x,z))===keepInside;
  });
}
function finish(steps){
  let result;
  do {result=steps.next();} while(!result.done);
  return result.value;
}
function* buildTile(tx,tz,graph,grid,ids,sites) {
  const corners=graph.cornerTiles.get(tileKey(tx,tz));
  const ramps=graph.rampTiles.get(tileKey(tx,tz));
  const STEP=Math.min(corners?2:4,grid.step),CELLS=TILE/STEP,STRIDE=CELLS+1;
  const edges=ids.map(graph.edge), values=new Float32Array(STRIDE*STRIDE*3), x0=tx*TILE,z0=tz*TILE;
  const strip=edges.find(e=>e.bare)?.bare;
  for(let j=0;j<STRIDE;j++) for(let i=0;i<STRIDE;i++) {
    if(i%4===0)yield;
    const x=x0+i*STEP,z=z0+j*STEP,sample=distances(x,z,edges,graph.degree,graph.surveyRamps);
    if(ramps)for(let k=0;k<ramps.length;k+=2){
      const d=Math.hypot(x-ramps[k],z-ramps[k+1]);
      sample[2]=Math.min(sample[2],.015+.135*clamp((d-5.8)/1.2,0,1));
    }
    // The baked kerb returns would restore the trench's estimated walks (bareTrench).
    if(!strip||!inStrip(strip,x,z))for(const c of corners??[]){
      const ix=(x-c.x0)/2,iz=(z-c.z0)/2;
      const margin=Math.min(ix,iz,24-ix,24-iz);
      if(margin<=0)continue;
      const q=graph.cornerValues[c.offset+Math.round(iz)*25+Math.round(ix)];
      if(q===-128 || sample[1]>8)continue;
      const change=(q/8-sample[0])*Math.min(1,margin/3)*clamp(1-Math.max(0,sample[1])/8,0,1);
      sample[0]+=change;sample[1]+=change;
      break;
    }
    if(grid.join){
      const j=grid.join,along=j.west?z:x,d=j.west?downtown.x0-x:z-downtown.z1;
      const index=clamp(Math.round((along-j.start)*MOUTH_SAMPLES),0,j.signed.length-1);
      if(d>=-1&&d<8&&sample[1]<4){
        const weight=clamp(1-d/8,0,1);
        sample[0]+=(j.signed[index]-sample[0])*weight;
        sample[1]+=(Math.min(sample[1],sample[0]-1)-sample[1])*weight;
        sample[2]+=(j.lift[index]-sample[2])*weight;
        if(j.grass[index]&&d<=1)sample[0]=sample[1]=4;
      }
    }
    if(sites)for(const end of sites.ends){
      const join=atEnd(end,x,z);
      if(!join)continue;
      const inner=Math.abs(join.s)-end.half;
      // Suppressing the replaced road removes its contribution to the round
      // intersection pad. Preserve a flush mouth all the way to each jamb;
      // otherwise this grid interpolates a new, 15 cm kerb *across* the join.
      if(end.flushOpening && Math.abs((x-end.x)*end.ux+(z-end.z)*end.uz)<=2 && inner<=1){
        sample[0]=Math.min(-.01,sample[0]);sample[1]=Math.min(sample[0],sample[1]);sample[2]=0;
        continue;
      }
      // An entrance joining a cross street fills open ground; it must not
      // replace the existing street section with its narrower approach.
      if(end.joinsStreet&&(sample[1]<=0||inner>=sample[1]))continue;
      sample[0]+=(inner-sample[0])*join.weight;
      sample[1]+=(inner-sample[1])*join.weight;
      sample[2]*=1-join.weight;
    }
    values.set(sample,(j*STRIDE+i)*3);
  }
  // Join the two-metre corner mesh to the straight edges of adjacent four-metre cells.
  if(STEP<4)for(const [cx,cz,dx,dz,otherX,otherZ] of [[0,0,1,0,0,-1],[0,CELLS,1,0,0,1],
    [0,0,0,1,-1,0],[CELLS,0,0,1,1,0]]){
    const paired=corners&&graph.cornerTiles.has(tileKey(tx+otherX,tz+otherZ));
    const liftStride=4/STEP;
    const stride=3*(dx+dz*STRIDE);
    for(let i=1;i<CELLS;i++){
      const k=3*((cz+i*dz)*STRIDE+cx+i*dx);
      if(STEP===2&&!paired&&i%2)for(let c=0;c<2;c++)values[k+c]=(values[k+c-stride]+values[k+c+stride])*.5;
      const rem=i%liftStride;
      if(rem)values[k+2]=values[k-rem*stride+2]*(1-rem/liftStride)+values[k+(liftStride-rem)*stride+2]*rem/liftStride;
    }
  }
  return makeTile(x0,z0,STEP,values,edges,graph.degree,grid,sites);
}

// A 2.4 m alley can lie entirely between samples of the 4 m terrain mesh.
// Use actual planar road strips for the minimum opening, clipping them against
// each native terrain facet; no extra height mesh and no change to the DEM.
function alleyStrips(edges,x0,z0){
  const strips=[];
  for(const e of edges){
    if(!e.pinch&&!e.footway&&e.curbLeft+e.curbRight>=4)continue;
    const n=e.pinch?e.pinch.length/2-1:1,scale=e.length/n;
    const normal=e.footway?[-.6,.6]:[-e.curbLeft,e.curbRight];
    const at=(k,side)=>e.pinch?e.pinch[k*2+side]/100:normal[side];
    const along=(x0+32-e.ax)*e.ux+(z0+32-e.az)*e.uz;
    let i=Math.max(0,Math.floor((along-46)/scale));
    const last=Math.min(n,Math.ceil((along+46)/scale));
    while(i<last){
      let j=i+1;
      while(j<last&&[0,1].every(k=>Math.abs(at(j+1,k)-2*at(j,k)+at(j-1,k))<1e-6))j++;
      const point=(k,s)=>[e.ax+e.ux*k*scale-e.uz*s,e.az+e.uz*k*scale+e.ux*s];
      function add(ring,kind,gutterSides=[]){
        const xs=ring.map(p=>p[0]),zs=ring.map(p=>p[1]);
        const minX=Math.min(...xs),maxX=Math.max(...xs),minZ=Math.min(...zs),maxZ=Math.max(...zs);
        if(minX>=x0+64||maxX<=x0||minZ>=z0+64||maxZ<=z0)return;
        const planes=ring.map(([x,z],k)=>{const [u,v]=ring[(k+1)%4];return (px,pz)=>(u-x)*(pz-z)-(v-z)*(px-x);});
        const gutter=gutterSides.map(k=>[planes[k],.12*Math.hypot(ring[k][0]-ring[(k+1)%4][0],ring[k][1]-ring[(k+1)%4][1])]);
        strips.push({minX,minZ,maxX,maxZ,planes,gutter,footway:kind==='path',shoulder:kind==='shoulder'});
      }
      const limits=[at(i,0),at(j,0),at(j,1),at(i,1)];
      const ring=[point(i,limits[0]),point(j,limits[1]),point(j,limits[2]),point(i,limits[3])];
      const gutterSides=[];
      if(e.pinch&&!e.footway){
        // End the raised walk square at the first fitted station. In the
        // taper itself the exact kerb line, not the 4 m raster, owns the edge.
        // A flat margin can meet the wall without a skinny raised walk.
        if(Math.max(limits[0],limits[1])>normal[0]+.02){
          gutterSides.push(0);
          add([point(i,-e.left),point(j,-e.left),ring[1],ring[0]],'shoulder');
        }
        if(Math.min(limits[2],limits[3])<normal[1]-.02){
          gutterSides.push(2);
          add([ring[3],ring[2],point(j,e.right),point(i,e.right)],'shoulder');
        }
      }
      add(ring,e.footway?'path':'road',gutterSides);
      i=j;
    }
  }
  return strips.sort((a,b)=>Number(b.footway)-Number(a.footway)||Number(a.shoulder)-Number(b.shoulder));
}

function makeTile(x0,z0,STEP,values,edges,degree,grid,sites){
  const CELLS=TILE/STEP,STRIDE=CELLS+1;
  const profileOwns=grid?.join||sites?.ends.length;
  const alleys=alleyStrips(profileOwns?edges.filter(e=>e.footway):edges,x0,z0);
  const cuts=[];
  if(x0+TILE>downtown.x0&&x0<downtown.x1&&z0+TILE>downtown.z0&&z0<downtown.z1){
    if(x0<=downtown.x0)cuts.push(p=>downtown.x0-p[0]);
    if(x0+TILE>=downtown.x1)cuts.push(p=>p[0]-downtown.x1);
    if(z0<=downtown.z0)cuts.push(p=>downtown.z0-p[2]);
    if(z0+TILE>=downtown.z1)cuts.push(p=>p[2]-downtown.z1);
    if(!cuts.length)cuts.push(()=>-1);
  }
  function outsideCore(poly){
    if(!cuts.length)return [poly];
    const pieces=[];
    for(const cut of cuts){
      const part=clip(poly,cut);
      if(part.length>=3)pieces.push(part);
      if(cuts.length>1)poly=clip(poly,p=>-cut(p));
    }
    return pieces;
  }
  function fieldSample(x,z,out) {
    const gx=(x-x0)/STEP,gz=(z-z0)/STEP,i=clamp(Math.floor(gx),0,CELLS-1),j=clamp(Math.floor(gz),0,CELLS-1);
    const u=gx-i,v=gz-j,k=(j*STRIDE+i)*3,flipped=u+v>1;
    const o=flipped?k+(STRIDE+1)*3:k, a=flipped?k+STRIDE*3:k+3,b=flipped?k+3:k+STRIDE*3;
    const wu=flipped?1-u:u,wv=flipped?1-v:v;
    for(let c=0;c<3;c++) out[c]=values[o+c]+(values[a+c]-values[o+c])*wu+(values[b+c]-values[o+c])*wv;
    out[3]=(values[a+2]-values[o+2])*(flipped?-1:1)/STEP;
    out[4]=(values[b+2]-values[o+2])*(flipped?-1:1)/STEP;
    return out;
  }
  // The last metre is a loft from the true downtown cross-section to the
  // regular field. A coarse vertex on opposite sides of a kerb must not
  // interpolate the elevation jump across the entire width of a cell.
  const join=grid?.join;
  const rimDistance=(x,z)=>join.west?downtown.x0-x:z-downtown.z1;
  function rimVertex(t,d){
    const x=join.west?downtown.x0-d:t,z=join.west?t:downtown.z1+d;
    const k=clamp(Math.round((t-join.start)*MOUTH_SAMPLES),0,join.signed.length-1);
    const sample=fieldSample(x,z,new Float64Array(5));
    let inner=sample[0],outer=sample[1],h=ground(grid,x,z),grass=-1;
    if(d===0){
      inner=join.signed[k];grass=join.grass[k]?1:-1;
      // Reconstruct the width at the mouth from its unmodified road section;
      // the core raster's clipping plane can pass through a round end cap.
      outer=Math.min(outer,fieldSample(join.west?x-2:x,join.west?z:z+2,new Float64Array(5))[1])-3;
      h+=join.deltaY[k];
    }else if(outer<=0&&inner>=0)h+=sample[2];
    return [x,h,z,inner,outer,grass];
  }
  // Barycentric interpolation on exactly the two submitted rim triangles.
  function rimSample(x,z){
    if(!join)return null;
    const d=rimDistance(x,z);if(d<0||d>=1)return null;
    const t=join.west?z:x,start=Math.floor(t*MOUTH_SAMPLES)/MOUTH_SAMPLES,u=(t-start)*MOUTH_SAMPLES;
    const hi=u+d>1,origin=rimVertex(start+(hi?1/MOUTH_SAMPLES:0),hi?1:0);
    const a=rimVertex(start+(hi?0:1/MOUTH_SAMPLES),hi?1:0),b=rimVertex(start+(hi?1/MOUTH_SAMPLES:0),hi?0:1);
    const value=i=>origin[i]+(a[i]-origin[i])*(hi?1-u:u)+(b[i]-origin[i])*(hi?1-d:d);
    const along=(a[1]-origin[1])*(hi?-MOUTH_SAMPLES:MOUTH_SAMPLES),outward=(b[1]-origin[1])*(hi?-1:1);
    return {inner:value(3),outer:value(4),height:value(1),grass:value(5)>0,
      dx:join.west?-outward:along,dz:join.west?along:outward};
  }
  // A clipped building face can leave less than a tread between the wall
  // and the kerb. Keep that paving flush. The same half-planes split its
  // triangles and classify wheel contacts (including oblique OBB faces).
  const wallClearances=(sites?.walks??[]).map(mask=>({mask,planes:mask.edges.map(e=>{
    const length=Math.hypot(e.dx,e.dz);
    return (x,z)=>((x-e.x)*e.dz-(z-e.z)*e.dx)/length;
  })}));
  const narrow=MIN_TREAD;
  function atWall(mask,x,z,y){return x>=mask.box[0]-TOE_BOUNDS&&x<=mask.box[2]+TOE_BOUNDS&&
    z>=mask.box[1]-TOE_BOUNDS&&z<=mask.box[3]+TOE_BOUNDS&&y>=mask.minY&&y<=mask.maxY;}
  function sample(x,z,out,baseY){
    if(sites?.masks.length&&ownsPoint(sites.masks,x,z,baseY??(grid?ground(grid,x,z):undefined))){
      out[0]=out[1]=32;out[2]=out[3]=out[4]=0;return out;
    }
    fieldSample(x,z,out);
    const rim=rimSample(x,z);
    if(rim){out[0]=rim.inner;out[1]=rim.outer;}
    for(const a of alleys){
      if(x>=a.minX&&x<=a.maxX&&z>=a.minZ&&z<=a.maxZ&&a.planes.every(p=>p(x,z)>=0)){
        out[0]=a.shoulder ? .001 : Math.min(-.001,out[0]);out[1]=Math.min(-.001,out[1]);
        if(a.shoulder)out[2]=out[3]=out[4]=0;
        break;
      }
    }
    if(out[1]<=0&&sites?.walks?.length){
      const y=baseY??(grid?ground(grid,x,z):undefined);
      if(ownsPoint(sites.walks,x,z,y))out[0]=out[1]=32;
    }
    if(out[1]<=0&&out[0]>=0){
      const y=baseY??(grid?ground(grid,x,z):0);
      if(out[0]-out[1]<narrow||out[0]<narrow&&wallClearances.some(({mask,planes})=>
        atWall(mask,x,z,y)&&planes.every(plane=>plane(x,z)+out[0]<narrow)))out[2]=out[3]=out[4]=0;
    }
    return out;
  }
  function contactBase(x,z){
    const y=ground(grid,x,z);
    for(const end of sites?.ends??[]){
      if(end.flushOpening)continue;
      const t=(x-end.x)*end.ux+(z-end.z)*end.uz;
      if(Math.abs(t)>1)continue;
      const join=atEnd(end,x,z);
      if(!join||Math.abs(join.s)>end.half+4)continue;
      const seam=ground(grid,end.x-end.uz*join.s,end.z+end.ux*join.s);
      return y+(1-Math.abs(t))*(join.height-seam);
    }
    return y;
  }
  function parts(poly){
    let pieces=outsideCore(poly);
    // A tile under a street deck is built as three variants, each clipped exactly to its side of the outline.
    if(sites?.deckClip){
      pieces=pieces.flatMap(piece=>clipRings(piece,sites.deckClip.rings,sites.deckClip.inside));
      // The level beneath has nothing under a deck's approach fills (sf-street-decks.js closes them).
      if(sites.deckClip.except?.length)pieces=pieces.flatMap(piece=>clipRings(piece,sites.deckClip.except,false));
    }
    const publicPieces=sites?.masks?.length?pieces.flatMap(piece=>outsideSites(piece,sites.masks,clip)):pieces;
    return sites?.walks?.length?publicPieces.flatMap(piece=>outsideSites(piece,sites.walks,clip)):publicPieces;
  }
  function seamVertex(p){
    for(const end of sites?.ends??[]){
      const along=(p[0]-end.x)*end.ux+(p[2]-end.z)*end.uz;
      if(Math.abs(along)>1e-5)continue;
      const join=atEnd(end,p[0],p[2]);
      if(!join||Math.abs(join.s)>end.half+4)continue;
      if(!end.flushOpening)p[1]=join.height;
      if(p.length>=6){p[3]=p[4]=Math.abs(join.s)-end.half;p[5]=0;}
    }
    return p;
  }
  function* geometrySteps() {
    const road=[],walk=[],faces=[],white=[],yellow=[],repairs=[],lawn=[];
    const vertex=(i,j)=>{
      const x=x0+i*STEP,z=z0+j*STEP,k=(j*STRIDE+i)*3;
      return [x,ground(grid,x,z),z,values[k],values[k+1],values[k+2]];
    };
    function fan(dst,poly,top) {
      if(!sites?.ends.length){
        for(let i=1;i+1<poly.length;i++)for(const p of [poly[0],poly[i],poly[i+1]])dst.push(p[0],p[1]+(top?p[5]:0),p[2]);
        return;
      }
      for(let i=1;i+1<poly.length;i++){
        const tri=[poly[0],poly[i],poly[i+1]];
        let split=false;
        for(const end of sites?.ends??[]){
          const on=tri.map(p=>Math.abs((p[0]-end.x)*end.ux+(p[2]-end.z)*end.uz)<1e-6);
          const j=on.indexOf(false);
          if(j<0||!on[(j+1)%3]||!on[(j+2)%3])continue;
          const a=tri[(j+1)%3],b=tri[(j+2)%3];
          const lateral=p=>(p[2]-end.z)*end.ux-(p[0]-end.x)*end.uz;
          const lo=lateral(a),hi=lateral(b);
          const stations=[0,1];
          for(let k=-end.n;k<=end.n;k++){
            const t=(k*end.half/end.n-lo)/(hi-lo);
            if(t>0&&t<1)stations.push(t);
          }
          stations.sort((u,v)=>u-v);
          const at=t=>seamVertex(a.map((v,k)=>v+(b[k]-v)*t));
          for(let k=1;k<stations.length;k++)for(const p of [tri[j],at(stations[k-1]),at(stations[k])]){
            dst.push(p[0],p[1]+(top?p[5]:0),p[2]);
          }
          split=true;break;
        }
        if(!split)for(const p of tri){
          if(sites?.ends.length)seamVertex(p);
          dst.push(p[0],p[1]+(top?p[5]:0),p[2]);
        }
      }
    }
    const edgeProbe=new Float64Array(5);
    function wall(p,q) {
      for(const [v,top] of [[p,0],[p,1],[q,0],[q,0],[p,1],[q,1]]) faces.push(v[0],v[1]+top*v[5],v[2]);
    }
    function withAlleys(poly){
      if(!alleys.length){triangle(poly);return;}
      const xs=poly.map(p=>p[0]),zs=poly.map(p=>p[2]);
      const minX=Math.min(...xs),maxX=Math.max(...xs),minZ=Math.min(...zs),maxZ=Math.max(...zs);
      let remainder=[poly];
      for(const a of alleys){
        if(a.maxX<=minX||a.minX>=maxX||a.maxZ<=minZ||a.minZ>=maxZ)continue;
        const next=[];
        for(const piece of remainder){
          if(a.planes.some(plane=>piece.every(p=>plane(p[0],p[2])<=0))){next.push(piece);continue;}
          let inside=piece;
          for(const plane of a.planes){
            const outside=clip(inside,p=>-plane(p[0],p[2]));
            if(outside.length>=3)next.push(outside);
            inside=clip(inside,p=>plane(p[0],p[2]));
          }
          // Split the asphalt at its fitted edge: a flush 12 cm tar joint,
          // cut from the same terrain triangle, never a floating overlay.
          for(const [plane,width] of a.gutter){
            fan(repairs,clip(inside,p=>width-plane(p[0],p[2])),false);
            inside=clip(inside,p=>plane(p[0],p[2])-width);
          }
          fan(a.footway||a.shoulder?walk:road,inside,false);
        }
        remainder=next;
      }
      for(const part of remainder)triangle(part);
    }
    function triangle(poly) {
      if(sites?.ends.length)poly.forEach(seamVertex);
      if(poly.every(p=>p[4]>0))return;
      fan(road,clip(poly,p=>-p[3]),false);
      const sidewalk=clip(clip(poly,p=>p[3]),p=>-p[4]);
      if(sidewalk.length<3)return;
      const width=p=>p[3]-p[4]-narrow;
      fan(walk,clip(sidewalk,p=>-width(p)),false);
      let raised=[clip(sidewalk,width)].filter(piece=>piece.length>=3);
      // Clip only the short street-facing toe of a footprint; a wide public
      // walk keeps its full raised top right up to the facade.
      for(const {mask,planes} of wallClearances){
        if(!sidewalk.some(p=>p[3]<narrow+STEP*2)||sidewalk.every(p=>p[0]<mask.box[0]-TOE_BOUNDS)||
          sidewalk.every(p=>p[0]>mask.box[2]+TOE_BOUNDS)||sidewalk.every(p=>p[2]<mask.box[1]-TOE_BOUNDS)||
          sidewalk.every(p=>p[2]>mask.box[3]+TOE_BOUNDS))continue;
        const next=[];
        for(const poly of raised){
          let toe=poly;
          for(const dist of [p=>mask.minY-p[1],p=>p[1]-mask.maxY,...planes.map(plane=>p=>p[3]+plane(p[0],p[2])-narrow)]){
            if(toe.every(p=>dist(p)<=0))continue;
            const outside=clip(toe,dist);if(outside.length>=3)next.push(outside);
            toe=clip(toe,p=>-dist(p));if(toe.length<3)break;
          }
          fan(walk,toe,false);
        }
        raised=next;
      }
      for(const piece of raised)raisedTop(piece);
    }
    function raisedTop(sidewalk){
      // A street-level rider sees the granite nosing even looking along a grade.
      // Split the same supported top plane rather than overlaying a second skin.
      for(const [dst,part] of [[faces,clip(sidewalk,p=>.18-p[3])],[walk,clip(sidewalk,p=>p[3]-.18)]]){
        if(part.length<3)continue;
        fan(dst,part,true);
        capEdges(part);
      }
    }
    function capEdges(sidewalk){
      for(let i=0;i<sidewalk.length;i++) {
        const p=sidewalk[i],q=sidewalk[(i+1)%sidewalk.length];
        if(Math.abs(p[3])<1e-7 && Math.abs(q[3])<1e-7)wall(p,q);
        else if(Math.abs(p[3]-p[4]-narrow)<1e-7&&Math.abs(q[3]-q[4]-narrow)<1e-7)wall(p,q);
        else if(wallClearances.some(({mask,planes})=>atWall(mask,(p[0]+q[0])/2,(p[2]+q[2])/2,(p[1]+q[1])/2)&&
          planes.some(plane=>Math.abs(p[3]+plane(p[0],p[2])-narrow)<1e-7&&Math.abs(q[3]+plane(q[0],q[2])-narrow)<1e-7)))wall(p,q);
        else {
          // Clipping to a strip or facade can create a new edge anywhere in
          // the original facet. Cap an exposed side, not a fan diagonal or an
          // interior subdivision left over from clipping another polygon.
          const dx=q[0]-p[0],dz=q[2]-p[2],len=Math.hypot(dx,dz);
          if(len<1e-7)continue;
          // A high polygon can outlast the flush strip that cuts its side.
          // Split at the ends of each overlap before testing the two sides.
          const cuts=[0,1];
          for(const strip of alleys){
            if(Math.max(p[0],q[0])<strip.minX||Math.min(p[0],q[0])>strip.maxX||
              Math.max(p[2],q[2])<strip.minZ||Math.min(p[2],q[2])>strip.maxZ)continue;
            let lo=0,hi=1;
            for(const plane of strip.planes){
              const a=plane(p[0],p[2]),b=plane(q[0],q[2]);
              if(a< -1e-7&&b< -1e-7){hi=-1;break;}
              if(a< -1e-7)lo=Math.max(lo,a/(a-b));
              if(b< -1e-7)hi=Math.min(hi,a/(a-b));
            }
            if(hi>lo)cuts.push(lo,hi);
          }
          cuts.sort((a,b)=>a-b);
          const at=t=>p.map((v,i)=>v+t*(q[i]-v));
          for(let i=1;i<cuts.length;i++){
            const lo=cuts[i-1],hi=cuts[i];if(hi-lo<1e-8)continue;
            const t=(lo+hi)/2,x=p[0]+t*dx,z=p[2]+t*dz,y=p[1]+t*(q[1]-p[1]);
            const drops=sign=>{
              const v=sample(x+sign*.0001*dz/len,z-sign*.0001*dx/len,edgeProbe,y);
              return v[1]>0||v[0]<0||v[2]<.001;
            };
            if(drops(-1)||drops(1))wall(lo===0?p:at(lo),hi===1?q:at(hi));
          }
        }
      }
    }
    for(let j=0;j<CELLS;j++) for(let i=0;i<CELLS;i++) {
      if(i%8===0)yield;
      const a=vertex(i,j), b=vertex(i,j+1), c=vertex(i+1,j), d=vertex(i+1,j+1);
      if(join&&rimDistance(x0+(i+.5)*STEP,z0+(j+.5)*STEP)===.5){
        const t=join.west?z0+j*STEP:x0+i*STEP;
        if([a,b,c,d].every(p=>p[4]>4))continue;
        for(let n=0;n<MOUTH_SAMPLES;n++){
          const lo=t+n/MOUTH_SAMPLES,hi=lo+1/MOUTH_SAMPLES;
          const A=rimVertex(lo,0),B=rimVertex(hi,0),C=rimVertex(lo,1),D=rimVertex(hi,1);
          for(const tri of [[A,B,C],[B,D,C]]){
            // Upward-facing triangles have negative signed area in XZ.
            if((tri[1][0]-tri[0][0])*(tri[2][2]-tri[0][2])-(tri[1][2]-tri[0][2])*(tri[2][0]-tri[0][0])>0)tri.reverse();
            for(const piece of parts(clip(tri,p=>-p[4]))){
              fan(lawn,clip(piece,p=>p[5]),false);
              const paved=clip(piece,p=>-p[5]);
              fan(road,clip(paved,p=>-p[3]),false);
              const sidewalk=clip(paved,p=>p[3]);
              for(const walkPart of outsideSites(sidewalk,sites?.walks??[],clip))fan(walk,walkPart,false);
            }
          }
        }
        continue;
      }
      for(const part of parts([a,b,c]))withAlleys(part);
      for(const part of parts([c,b,d]))withAlleys(part);
    }
    // Paint is clipped first to the tile, then to the native DEM facets. It never
    // bridges a dip or goes through a hill. A depth bias, not a floating strip, separates it.
    function* stripe(e,start,end,lo,hi,dst) {
      if(end<=start || hi<=lo)return;
      const point=(t,s)=>[e.ax+e.ux*t-e.uz*s,0,e.az+e.uz*t+e.ux*s];
      let poly=[point(start,lo),point(start,hi),point(end,hi),point(end,lo)];
      for(const cut of [p=>p[0]-x0,p=>x0+TILE-p[0],p=>p[2]-z0,p=>z0+TILE-p[2]]) poly=clip(poly,cut);
      if(poly.length<3)return;
      const minX=Math.min(...poly.map(p=>p[0])),maxX=Math.max(...poly.map(p=>p[0]));
      const minZ=Math.min(...poly.map(p=>p[2])),maxZ=Math.max(...poly.map(p=>p[2]));
      // A surveyed island can lie inside a nominal crosswalk. Clip paint to the
      // same signed carriageway facets that own drawing and contact.
      const step=STEP,roadProbe=new Float64Array(5);
      for(let x=Math.floor(minX/step)*step;x<maxX;x+=step)for(let z=Math.floor(minZ/step)*step;z<maxZ;z+=step){
        if(z===Math.floor(minZ/step)*step)yield;
        let cell=poly;
        for(const cut of [p=>p[0]-x,p=>x+step-p[0],p=>p[2]-z,p=>z+step-p[2]])cell=clip(cell,cut);
        for(const sign of [-1,1]){
          let piece=clip(cell,p=>sign*(p[0]+p[2]-x-z-step));
          piece=clip(piece,p=>-fieldSample(p[0],p[2],roadProbe)[0]);
          for(const p of piece)p[1]=ground(grid,p[0],p[2]);
          for(const part of parts(piece))fan(dst,part.map(p=>[p[0],p[1]+.012,p[2]]),false);
        }
      }
    }
    for(const e of edges){
      if(e.footway)continue;
      const junctionA=degree[e.a]>=3,junctionB=degree[e.b]>=3;
      const mouthA=Math.abs(e.crossings?.[0])/100||e.half+2.25,mouthB=Math.abs(e.crossings?.[1])/100||e.half+2.25;
      const start=junctionA?mouthA+3.75:0,end=e.length-(junctionB?mouthB+3.75:0);
      const arterial=e.roadClass>=2 && e.roadClass<=4;
      // Resurfaced utility cuts follow the lane, stopping short of the junction.
      if(e.cnn%7===0 && end-start>20){
        const side=.45*e.curbRight,begin=start+3+e.cnn%9;
        yield* stripe(e,begin,Math.min(end-2,begin+12+e.cnn%27),side,side+.65,repairs);
      }
      if((e.type>=3 || arterial) && !e.direction)for(const side of [-1,1]){
        yield* stripe(e,start,end,side*.18-.06,side*.18+.06,yellow);
        if(e.type===4)for(let t=start;t<end;t+=12)yield* stripe(e,t,Math.min(t+4,end),side*3.6-.07,side*3.6+.07,white);
      }
      if(arterial && e.direction)for(let t=start;t<end;t+=10)yield* stripe(e,t,Math.min(t+3,end),-.085,.085,white);
      for(const [present,reverse] of [[junctionA,false],[junctionB,true]])if(present){
        const bar=(near,far,lo,hi)=>stripe(e,reverse?e.length-far:near,reverse?e.length-near:far,lo,hi,white);
        const d=(reverse?mouthB:mouthA)-1.25;
        // a stop bar where the outer traffic stops and the survey has no mark, crosswalk or room for one
        const stopHere=e.stopPaint>>(reverse?1:0)&1;
        if(end-start<3||e.crossings?.[reverse?1:0]<0){
          if(stopHere)yield* bar(d+3.8,d+4.12,reverse?0:-e.curbLeft+.3,reverse?e.curbRight-.3:0);
          continue;
        }
        if(arterial || e.type>=3 || (reverse?e.controls>>2:e.controls&3))for(let side=-e.curbLeft+.4;side<e.curbRight-.4;side+=1.2)yield* bar(d,d+2.5,side,Math.min(e.curbRight-.2,side+.55));
        else {yield* bar(d,d+.16,-e.half+.25,e.half-.25);yield* bar(d+2.3,d+2.46,-e.half+.25,e.half-.25);}
        const control=reverse?e.controls>>2:e.controls&3;
        if(control||stopHere)yield* bar(d+3.8,d+4.12,reverse?0:-e.curbLeft+.3,reverse?e.curbRight-.3:0);
      }
    }
    return lawn.length?[road,walk,faces,white,yellow,repairs,lawn]:[road,walk,faces,white,yellow,repairs];
  }
  function* roadNormals(positions){
    const normals=new Float32Array(positions.length);
    for(let i=0;i<positions.length;i+=3){
      if(i%384===0)yield;
      const x=positions[i],z=positions[i+2],s=grid.step*.5;
      const dx=(ground(grid,x+s,z)-ground(grid,x-s,z))/(2*s);
      const dz=(ground(grid,x,z+s)-ground(grid,x,z-s))/(2*s);
      const inv=1/Math.hypot(dx,1,dz);
      normals[i]=-dx*inv;normals[i+1]=inv;normals[i+2]=-dz*inv;
    }
    return normals;
  }
  function workPacket(){
    const degrees={};
    for(const e of edges){degrees[e.a]=degree[e.a];degrees[e.b]=degree[e.b];}
    return {x0,z0,step:STEP,values,edges,degrees,grid:localGrid(x0,z0,grid),sites};
  }
  return {sample,geometry:()=>finish(geometrySteps()),geometrySteps,roadNormals,workPacket,values,step:STEP,
    siteGround:grid?.siteGround?grid:null,contactBase,rimSample};
}

// A query this far or more below a deck's surface belongs to the level beneath (every deck in the table
// clears what runs under it by more; the abutments close the low corners).
export const DECK_REACH=2;
// One tile under street decks: `main` (clipped outside the outlines), `lower` (the street set without the
// lifted links, clipped inside) and one level per deck (clipped inside). pick(x,z,referenceY) answers which
// of them owns a point for a body at referenceY (undefined or Infinity: the topmost).
export function stackTile(main,lower,levels){
  const probe=new Float64Array(5);
  function pick(x,z,referenceY){
    let inside=false;
    for(const level of levels){
      const b=level.deck.ring.box;
      if(x<b[0]||x>b[2]||z<b[1]||z>b[3]||!inRing(level.deck.ring.points,x,z))continue;
      inside=true;
      if(level.deck.fills.some(f=>inRing(f.points,x,z)))return level.tile;
      level.tile.sample(x,z,probe);
      if(probe[1]<=0&&!(referenceY<ground(level.grid,x,z)-DECK_REACH))return level.tile;
    }
    return inside?lower:main;
  }
  const tiles=[main,lower,...levels.map(l=>l.tile)];
  // Geometry arrays per material: each variant's own triangles, concatenated. Road normals come from each
  // variant's own ground, so remember where each variant's road triangles start.
  let roadSpans=null;
  function* geometrySteps(){
    const out=[];roadSpans=[];
    for(const t of tiles){
      const arrays=yield* t.geometrySteps();
      roadSpans.push([t,arrays[0]?.length??0]);
      arrays.forEach((raw,i)=>{out[i]=out[i]?out[i].concat(raw):raw.slice();});
    }
    for(let i=0;i<out.length;i++)out[i]??=[];
    return out;
  }
  function* roadNormals(positions){
    const normals=new Float32Array(positions.length);
    let at=0;
    for(const [t,length] of roadSpans??[]){
      if(length)normals.set(yield* t.roadNormals(positions.subarray?positions.subarray(at,at+length):positions.slice(at,at+length)),at);
      at+=length;
    }
    return normals;
  }
  return {stack:{pick,main,lower,levels},
    sample:(x,z,out,baseY)=>pick(x,z,baseY).sample(x,z,out,baseY),
    contactBase:(x,z)=>pick(x,z).contactBase(x,z),rimSample:(x,z)=>pick(x,z).rimSample(x,z),
    geometrySteps,geometry:()=>finish(geometrySteps()),roadNormals,
    get siteGround(){return main.siteGround;},step:main.step,values:main.values};
}

// Only DEM samples needed for vertices and half-cell normal taps cross threads.
function localGrid(x0,z0,grid){
    const step=grid.step;
    const i0=clamp(Math.floor((x0-grid.x0)/step)-1,0,grid.w-2);
    const j0=clamp(Math.floor((z0-grid.z0)/step)-1,0,grid.h-2);
    const w=clamp(Math.ceil((x0+TILE-grid.x0)/step)+1,i0+1,grid.w-1)-i0+1;
    const h=clamp(Math.ceil((z0+TILE-grid.z0)/step)+1,j0+1,grid.h-1)-j0+1;
    const heights=new Float64Array(w*h);
    for(let j=0;j<h;j++){
      const start=(j+j0)*grid.w+i0;
      heights.set(grid.heights.subarray(start,start+w),j*w);
    }
    return {x0:grid.x0+i0*step,z0:grid.z0+j0*step,step,w,h,heights,join:grid.join,siteGround:grid.siteGround};
}

// Worker entry point; no renderer, scene graph, or retained city copy.
export function buildStreetBuffers(p){
  const tile=makeTile(p.x0,p.z0,p.step,p.values,p.edges,p.degrees,p.grid,p.sites);
  return tile.geometry().map((raw,i)=>{
    if(!raw.length)return null;
    const positions=new Float32Array(raw);
    const normal=i===0?finish(tile.roadNormals(positions)):new Float32Array(raw.length);
    let x0=Infinity,y0=Infinity,z0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity;
    for(let k=0;k<positions.length;k+=9){
      for(let j=k;j<k+9;j+=3){
        const x=positions[j],y=positions[j+1],z=positions[j+2];
        x0=Math.min(x0,x);y0=Math.min(y0,y);z0=Math.min(z0,z);
        x1=Math.max(x1,x);y1=Math.max(y1,y);z1=Math.max(z1,z);
      }
      if(i===0)continue;
      const ax=positions[k+3]-positions[k],ay=positions[k+4]-positions[k+1],az=positions[k+5]-positions[k+2];
      const bx=positions[k+6]-positions[k],by=positions[k+7]-positions[k+1],bz=positions[k+8]-positions[k+2];
      const nx=ay*bz-az*by,ny=az*bx-ax*bz,nz=ax*by-ay*bx,len=Math.hypot(nx,ny,nz)||1;
      for(let j=k;j<k+9;j+=3){normal[j]=nx/len;normal[j+1]=ny/len;normal[j+2]=nz/len;}
    }
    return {positions,normal,min:[x0,y0,z0],max:[x1,y1,z1]};
  });
}

// Keep the large graph and its spatial index on the page. A worker needs only
// the intersecting sections, nearby corner fields and four neighbor seam flags.
function* workerPacket(graph,tx,tz,grid,ids){
  const key=tileKey(tx,tz),edges=[],degrees={};
  for(const id of ids){
    const e=graph.edge(id);
    edges.push(e);degrees[e.a]=graph.degree[e.a];degrees[e.b]=graph.degree[e.b];
    if(edges.length%16===0)yield;
  }
  const corners=[];
  for(const c of graph.cornerTiles.get(key)??[]){
    corners.push({x0:c.x0,z0:c.z0,values:graph.cornerValues.slice(c.offset,c.offset+625)});
  }
  const neighbors=[key-4096,key+4096,key-1,key+1].filter(k=>graph.cornerTiles.has(k));
  return {tx,tz,grid,edges,degrees,corners,neighbors,ramps:graph.rampTiles.get(key),surveyRamps:graph.surveyRamps};
}

export function buildWorkerTile({tx,tz,grid,edges,degrees,corners,neighbors,ramps,surveyRamps,sites}){
  const key=tileKey(tx,tz),cornerTiles=new Map(neighbors.map(k=>[k,[]]));
  const cornerValues=new Int8Array(corners.length*625);
  if(corners.length)cornerTiles.set(key,corners.map((c,i)=>{
    cornerValues.set(c.values,i*625);
    return {x0:c.x0,z0:c.z0,offset:i*625};
  }));
  const graph={edge:i=>edges[i],degree:degrees,cornerTiles,cornerValues,rampTiles:new Map([[key,ramps]]),surveyRamps};
  return finish(buildTile(tx,tz,graph,grid,edges.map((_,i)=>i),sites));
}

export function createStreetLayer(graph,grid,elevation=[],terrain=null) {
  const cache=new Map(),probe=new Float64Array(5);
  const registry=createSiteRegistry(),walkTiles=new Map();
  const walkBoxes=new Float32Array((graph.walkBuildings?.length??0)*7);
  let walkCount=0;
  const tileBox=(tx,tz)=>[tx*TILE,tz*TILE,(tx+1)*TILE,(tz+1)*TILE];
  function tileSites(tx,tz){
    const walkIds=walkTiles.get(tileKey(tx,tz));
    if(!registry.hasSites&&!walkIds)return;
    const box=tileBox(tx,tz),local=registry.local(box);
    const walks=(walkIds??[]).map(k=>{
      const [x,z,w,d,rot,minY,maxY]=walkBoxes.subarray(k,k+7),c=Math.cos(rot),s=Math.sin(rot);
      const ring=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([u,v])=>[x+(u*w*c+v*d*s)/2,z+(-u*w*s+v*d*c)/2]);
      const rx=(Math.abs(w*c)+Math.abs(d*s))/2,rz=(Math.abs(w*s)+Math.abs(d*c))/2;
      return {ring,minY,maxY,box:[x-rx,z-rz,x+rx,z+rz],edges:ring.map(([x,z],i)=>{
        const [a,b]=ring[(i+1)%4];return {x,z,dx:a-x,dz:b-z,box:[Math.min(a,x),Math.min(b,z),Math.max(a,x),Math.max(b,z)]};
      })};
    });
    return local.masks.length||local.ends.length||walks.length?{...local,walks}:undefined;
  }
  let published=null;
  function* downtownProfile(tx,tz,field){
    if(!graph.downtownSampler)return field;
    const x=tx*TILE,z=tz*TILE;
    const west=x<=downtown.x0&&x+TILE>=downtown.x0-8&&z+TILE>downtown.z0&&z<downtown.z1;
    const south=z<=downtown.z1+8&&z+TILE>=downtown.z1&&x+TILE>downtown.x0&&x<downtown.x1;
    if(!west&&!south)return field;
    const start=(west?z:x)-2,n=(TILE+4)*MOUTH_SAMPLES+1;
    const oblique=graph.grazingJoins.filter(s=>s.west===west&&s.min<=start+TILE+4&&s.max>=start);
    const deltaY=new Float32Array(n),signed=new Float32Array(n),lift=new Float32Array(n),grass=new Uint8Array(n),scratch={normal:{}};
    function measure(i){
      const station=start+i/MOUTH_SAMPLES;
      // A grazing road cuts the boundary along its length. Project the
      // short inward sample along that road, not across the neighboring lot.
      const section=oblique.find(s=>station>=s.min&&station<=s.max);
      const tangent=station-(section?.tangent??0)*.16;
      const depth=.08*(section?.normal??1);
      const px=west?downtown.x0+depth:tangent,pz=west?tangent:downtown.z1-depth;
      if(!coreOwns(px,pz)){signed[i]=-8;return;}
      const base=ground(field,px,pz);
      const native=graph.downtownSampler.cityGround(px,pz,scratch,base+.3);
      const delta=deltaY[i]=native.height-base;
      signed[i]=delta>.065?8:-8;
      lift[i]=delta>.065?clamp(delta,0,.4):.15;
      grass[i]=Number(native.surface==='grass');
    }
    // Quarter-metre stations find the kerb. Only a change of class or height
    // needs the finer stations; don't query the packed city index 32 times per
    // metre through long, uniform stretches of roadway.
    const stride=MOUTH_SAMPLES/4;
    for(let i=0;i<n;i+=stride){
      if(i%(8*stride)===0)yield;
      measure(i);
      if(!i)continue;
      const a=i-stride;
      const transition=signed[a]!==signed[i]||grass[a]!==grass[i]||Math.abs(deltaY[a]-deltaY[i])>.015;
      for(let k=a+1;k<i;k++){
        if(transition)measure(k);
        else{
          const t=(k-a)/stride;
          signed[k]=signed[a];grass[k]=grass[a];
          deltaY[k]=deltaY[a]+t*(deltaY[i]-deltaY[a]);
          lift[k]=lift[a]+t*(lift[i]-lift[a]);
        }
      }
    }
    // Signed distance along the section places the zero at the downtown kerb,
    // including oblique crossings. A constant +/- flag would snap it to a cell.
    for(let i=1;i<n;i++)signed[i]=Math.sign(signed[i])*Math.min(Math.abs(signed[i]),
      Math.sign(signed[i])===Math.sign(signed[i-1])?Math.abs(signed[i-1])+1/MOUTH_SAMPLES:.5/MOUTH_SAMPLES);
    for(let i=n-2;i>=0;i--)signed[i]=Math.sign(signed[i])*Math.min(Math.abs(signed[i]),
      Math.sign(signed[i])===Math.sign(signed[i+1])?Math.abs(signed[i+1])+1/MOUTH_SAMPLES:.5/MOUTH_SAMPLES);
    const w=TILE+1,heights=new Float64Array(w*w);
    for(let j=0;j<w;j++){
      yield;
      for(let i=0;i<w;i++)heights[j*w+i]=ground(field,x+i,z+j);
    }
    return {x0:x,z0:z,w,h:w,step:1,heights,join:{west,start,signed,lift,grass,deltaY}};
  }
  function* tileGrid(tx,tz){
      const field=yield* baseField(tx,tz);
      registry.seal();decksSealed=true;
      if(!registry.hasSites&&!registry.hasGround)return field??grid;
      const box=tileBox(tx,tz),sources=registry.sourcesFor(box),local=registry.hasSites?registry.local(box):null;
      if(!sources.length&&!local?.ends.length)return field??grid;
      const step=Math.min(...sources.map(s=>s.step),local?.ends.length?1:4),w=TILE/step+3;
      const x0=box[0]-step,z0=box[1]-step,heights=new Float64Array(w*w);
      const base=(px,pz)=>ground(field??grid,px,pz);
      for(let j=0;j<w;j++){
        yield;
        for(let i=0;i<w;i++){
          const x=x0+i*step,z=z0+j*step;
          heights[j*w+i]=registry.groundHeight(x,z,base,sources,local?.ends);
        }
      }
      return {x0,z0,step,w,h:w,heights,siteGround:true};
  }
  // The ground a tile's streets drape on before any registered site or deck: the fine survey rectangle,
  // a finer terrain patch, the downtown mouth loft, else the regional grid.
  function* baseField(tx,tz){
      // Survey rectangles are aligned to whole street tiles.
      const x=tx*TILE+TILE/2,z=tz*TILE+TILE/2;
      let field=elevation.find(p=>x>=p.x0 && z>=p.z0 && x<p.x1 && z<p.z1);
      if(terrain){
        // The native sampler tests the core first, then installed patches in insertion order.
        const sources=[terrain,...(terrain.patches??terrain.coreTransition?.patches??[])].map(p=>({
          x0:p.originX??p.x0,z0:p.originZ??p.z0,w:p.nx??p.w,h:p.nz??p.h,
          step:p.cell??p.step,heights:p.heights??p.h,source:p})).filter(f=>f.heights && !f.source.preserveStreetGrid &&
            f.x0<=x+32&&f.x0+(f.w-1)*f.step>=x-32&&f.z0<=z+32&&f.z0+(f.h-1)*f.step>=z-32);
        if(sources.some(s=>s.step<grid.step)){
          const x0=tx*TILE,z0=tz*TILE,step=Math.min(...sources.map(s=>s.step)),w=TILE/step+1;
          const heights=new Float64Array(w*w);
          for(let j=0;j<w;j++){
            yield;
            for(let i=0;i<w;i++){
              const px=x0+i*step,pz=z0+j*step;
              const source=sources.find(s=>px>=s.x0&&pz>=s.z0&&px<=s.x0+(s.w-1)*s.step&&pz<=s.z0+(s.h-1)*s.step&&
                (s.source.rect||!Number.isFinite(s.source.rx)||((px-s.source.cx)/s.source.rx)**4+((pz-s.source.cz)/s.source.rz)**4<=1));
              heights[j*w+i]=ground(source??field??grid,px,pz);
            }
          }
          field={x0,z0,w,h:w,step,heights};
        }
      }
      return yield* downtownProfile(tx,tz,field??grid);
  }
  // Street decks (js/sf-street-decks.js). A deck lifts part of one or more links over a gap the bare-earth
  // survey has emptied. Inside its outline a tile is built three ways: the ordinary street set clipped
  // outside, the same set without the deck's links clipped inside (whatever runs beneath stays a street
  // at its own level), and the deck's links alone on the deck's own ground clipped inside. Contact picks the
  // deck for a query at or above it, the level beneath otherwise.
  const decks=[],deckTiles=new Map();
  let decksSealed=false;
  let baseCache=null;
  function baseHeight(x,z){
    const tx=Math.floor(x/TILE),tz=Math.floor(z/TILE),key=tileKey(tx,tz);
    if(baseCache?.key!==key)baseCache={key,field:finish(baseField(tx,tz))};
    return ground(baseCache.field??grid,x,z);
  }
  // ring: the deck's outline (its link's whole band and margin between the two ends at grade); fills: the
  // deck's own footprint over its approach fills, where no level exists beneath it.
  const outline=points=>{const xs=points.map(p=>p[0]),zs=points.map(p=>p[1]);
    return {points:points.map(p=>[p[0],p[1]]),box:[Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs)]};};
  function registerDeck({id,edges,ring,fills=[],heightAt,widths,junctions=false}){
    if(decksSealed)throw Error('Register street decks before building regional scenery');
    if(!id||decks.some(d=>d.id===id)||!edges?.length||ring?.length<3||typeof heightAt!=='function')throw Error('Invalid street deck');
    if(junctions&&!Array.isArray(junctions))throw Error('Street deck junctions: the deck end points');
    const deck={id,edges:[...edges],widths,heightAt,junctions:junctions||null,ring:outline(ring),fills:fills.map(outline)};
    decks.push(deck);
    const [x0,z0,x1,z1]=deck.ring.box;
    for(let tx=Math.floor(x0/TILE);tx<=Math.floor(x1/TILE);tx++)for(let tz=Math.floor(z0/TILE);tz<=Math.floor(z1/TILE);tz++){
      const key=tileKey(tx,tz);
      if(!deckTiles.has(key))deckTiles.set(key,[]);
      deckTiles.get(key).push(deck);
    }
    return deck;
  }
  // The deck's ground over one tile at 2 m: the deck function everywhere (only its own links draw on it).
  function* deckField(deck,tx,tz,field){
    const step=2,w=TILE/step+3,x0=tx*TILE-step,z0=tz*TILE-step,heights=new Float64Array(w*w);
    const base=(x,z)=>ground(field,x,z);
    for(let j=0;j<w;j++){
      yield;
      for(let i=0;i<w;i++)heights[j*w+i]=deck.heightAt(x0+i*step,z0+j*step,base);
    }
    return {x0,z0,step,w,h:w,heights,siteGround:true};
  }
  // A deck ending on a junction keeps the junction's kerb fields (its arms are drawn with it).
  // junctions: the deck's end points ([[x,z],..]); only the corner fields and kerb ramps of those junctions
  // (patch centre within JUNCTION_REACH) stay, not those of a street crossing beneath the span.
  const JUNCTION_REACH=30,nearEnd=(deck,x,z)=>deck.junctions.some(([a,b])=>Math.hypot(x-a,z-b)<JUNCTION_REACH);
  const filterTiles=(tiles,keep)=>{const out=new Map();for(const [k,v] of tiles){const f=keep(v);if(f.length)out.set(k,f);}return out;};
  const deckJunctions=deck=>deck.junctionTiles??=deck.junctions?{
    corners:filterTiles(graph.cornerTiles,v=>v.filter(c=>nearEnd(deck,c.x0+24,c.z0+24))),
    ramps:filterTiles(graph.rampTiles,v=>{const r=[];for(let i=0;i<v.length;i+=2)if(nearEnd(deck,v[i],v[i+1]))r.push(v[i],v[i+1]);return r;})}
    :{corners:new Map(),ramps:new Map()};
  const deckGraph=deck=>({...graph,cornerTiles:deckJunctions(deck).corners,rampTiles:deckJunctions(deck).ramps,
    edge:i=>{const e=graph.edge(i),w=deck.widths?.[i];if(w){delete e.pinch;delete e.bare;}e.deckWidth=w??null;return e;}});
  const clipSites=(sites,rings,inside)=>({masks:sites?.masks??[],ends:sites?.ends??[],walks:sites?.walks??[],
    deckClip:{rings:rings.map(d=>d.ring),inside,except:inside?rings.flatMap(d=>d.fills):[]}});
  const deckSites=(sites,deck)=>({...clipSites(sites,[deck],true),deckClip:{rings:[deck.ring],inside:true,except:[]}});
  function publicLinks(ids,tx,tz){
    // At a split street entrance the combined road field supplies the actual
    // kerb and sidewalk of each arm. Site masks still clip the inland paving.
    return registry.hasSites&&!registry.preservesStreetSection(tx,tz)?ids.filter(id=>!registry.ownsCNN(graph.edge(id).cnn)):ids;
  }
  function* prepare(tx,tz) {
    const key=tileKey(tx,tz), ids=graph.buckets.get(key);
    if(!ids)return null;
    let value=cache.get(key);
    if(!value){
      const field=yield* tileGrid(tx,tz),sites=tileSites(tx,tz),stack=deckTiles.get(key);
      if(!stack)value=yield* buildTile(tx,tz,graph,field,publicLinks(ids,tx,tz),sites);
      else {
        const lifted=new Set(stack.flatMap(d=>d.edges)),own=publicLinks(ids,tx,tz);
        const main=yield* buildTile(tx,tz,graph,field,own,clipSites(sites,stack,false));
        const lower=yield* buildTile(tx,tz,graph,field,own.filter(i=>!lifted.has(i)),clipSites(sites,stack,true));
        const levels=[];
        for(const deck of stack){
          const deckGrid=yield* deckField(deck,tx,tz,field);
          const tileOf=yield* buildTile(tx,tz,deckGraph(deck),deckGrid,deck.edges.filter(i=>own.includes(i)),deckSites(sites,deck));
          levels.push({deck,tile:tileOf,grid:deckGrid});
        }
        value=stackTile(main,lower,levels);
      }
      if(cache.size>=128)cache.delete(cache.keys().next().value);
      cache.set(key,value);
    }
    return value;
  }
  function tile(tx,tz){
    return published?published.get(tileKey(tx,tz))?.tile:finish(prepare(tx,tz));
  }
  function* preparePacket(tx,tz){
    const key=tileKey(tx,tz),field=yield* tileGrid(tx,tz);
    yield;
    const grid=localGrid(tx*TILE,tz*TILE,field);
    yield;
    const own=publicLinks(graph.buckets.get(key),tx,tz),sites=tileSites(tx,tz),stack=deckTiles.get(key);
    const packet=yield* workerPacket(graph,tx,tz,grid,own);
    packet.sites=sites;
    if(!stack)return packet;
    const lifted=new Set(stack.flatMap(d=>d.edges));
    packet.sites=clipSites(sites,stack,false);
    const lower=yield* workerPacket(graph,tx,tz,grid,own.filter(i=>!lifted.has(i)));
    lower.sites=clipSites(sites,stack,true);
    const levels=[];
    for(const deck of stack){
      const deckGrid=yield* deckField(deck,tx,tz,field);
      const p=yield* workerPacket(deckGraph(deck),tx,tz,localGrid(tx*TILE,tz*TILE,deckGrid),deck.edges.filter(i=>own.includes(i)));
      p.sites=deckSites(sites,deck);
      p.deck=deck.id;
      levels.push(p);
    }
    return {tx,tz,grid:packet.grid,edges:packet.edges,sites:packet.sites,stack:[packet,lower,...levels]};
  }
  // Camera/LOS terrain rays already split at each native height facet. Add the two
  // sidewalk outlines and the finer lift plane so the same midpoint solver can see
  // a narrow sidewalk even if both ends of a ray interval land in the carriageway.
  function rayEvents(origin,d,limit,events){
    const tx=Math.floor(origin.x/TILE),tz=Math.floor(origin.z/TILE);
    const endX=Math.floor((origin.x+limit*d.x)/TILE),endZ=Math.floor((origin.z+limit*d.z)/TILE);
    if(tx===endX && tz===endZ && !graph.buckets.has(tileKey(tx,tz)))return;
    const cuts=[0,limit];
    if(registry.hasSites){
      const x=origin.x+d.x*limit,z=origin.z+d.z*limit;
      const local=registry.local([Math.min(origin.x,x),Math.min(origin.z,z),Math.max(origin.x,x),Math.max(origin.z,z)]);
      for(const mask of local.masks)for(const edge of mask.edges){
        const det=d.x*edge.dz-d.z*edge.dx;
        if(Math.abs(det)<1e-9)continue;
        const dx=edge.x-origin.x,dz=edge.z-origin.z;
        const t=(dx*edge.dz-dz*edge.dx)/det,u=(dx*d.z-dz*d.x)/det;
        if(t>0&&t<limit&&u>=0&&u<=1)cuts.push(t);
      }
    }
    for(const [start,speed] of [[origin.x,d.x],[origin.z,d.z],[origin.x+origin.z,d.x+d.z]]){
      if(Math.abs(speed)<1e-9)continue;
      const end=start+limit*speed;
      const spacing=2;
      for(let n=Math.ceil(Math.min(start,end)/spacing);n<=Math.floor(Math.max(start,end)/spacing);n++)cuts.push((n*spacing-start)/speed);
    }
    cuts.sort((a,b)=>a-b);
    const first=new Float64Array(5),last=new Float64Array(5);
    for(let i=0;i+1<cuts.length;i++){
      const lo=cuts[i],hi=cuts[i+1];
      if(hi-lo<1e-7)continue;
      const mid=(lo+hi)/2,x=origin.x+d.x*mid,z=origin.z+d.z*mid;
      const current=tile(Math.floor(x/TILE),Math.floor(z/TILE));
      if(!current)continue;
      current.sample(origin.x+d.x*lo,origin.z+d.z*lo,first);
      current.sample(origin.x+d.x*hi,origin.z+d.z*hi,last);
      events.push(lo,hi);
      for(let k=0;k<2;k++)if((first[k]<0)!==(last[k]<0))events.push(lo+(hi-lo)*first[k]/(first[k]-last[k]));
    }
  }
  // Street life listens for drawn tiles: (tx, tz, true) on publication, (tx, tz, false) on removal.
  return {graph,tile,prepare,tileGrid,tileSites,preparePacket,registry,tileListeners:new Set(),
    registerWalkFace(b){
      const k=walkCount++*7;
      // The top of a walk can be 15 cm above the raw facet. Keep clear of
      // that whole band; an elevated mass above the band admits the street.
      walkBoxes.set([b.x,b.z,b.w,b.d,b.rot,b.y===undefined?-Infinity:b.y-.15,
        b.y===undefined?Infinity:b.y+b.h],k);
      const c=Math.abs(Math.cos(b.rot)),s=Math.abs(Math.sin(b.rot));
      // The flush toe reaches beyond the wall itself, including across a tile seam.
      const rx=(b.w*c+b.d*s)/2+TOE_BOUNDS,rz=(b.w*s+b.d*c)/2+TOE_BOUNDS;
      for(let tx=Math.floor((b.x-rx)/64);tx<=Math.floor((b.x+rx)/64);tx++){
        for(let tz=Math.floor((b.z-rz)/64);tz<=Math.floor((b.z+rz)/64);tz++){
          const key=tileKey(tx,tz);
          if(!walkTiles.has(key))walkTiles.set(key,[]);
          walkTiles.get(key).push(k);
        }
      }
    },
    usesSiteGround:(x,z)=>published?.get(tileKey(Math.floor(x/TILE),Math.floor(z/TILE)))?.tile?.siteGround,
    clipSitePaint(poly,drawLift=0){
      const xs=poly.map(p=>p[0]),zs=poly.map(p=>p[2]);
      const masks=registry.local([Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs)]).masks;
      return outsideSites(poly,masks,clip,drawLift);
    },
    registerDeck,baseHeight,decks,
    bindPublished(map){published=map;},rayEvents,coreOwns,coreJoin,apply(x,z,out,lookup=tile,referenceY) {
    if(coreOwns(x,z)||(registry.hasSites&&registry.owns(x,z,out.height)))return;
    let current=lookup(Math.floor(x/TILE),Math.floor(z/TILE));
    if(!current){deckWithoutTile(x,z,out,referenceY);return;}
    if(current.stack)current=current.stack.pick(x,z,referenceY);
    applyTile(current,x,z,out);
  },
  // Over water the sampler asks only this: is there a street deck here for a body at referenceY? If so the
  // deck's support is written to out (as apply does) and true is returned; nothing else is consulted.
  applyDeck(x,z,out,referenceY){
    if(!decks.length||coreOwns(x,z))return false;
    const current=tile(Math.floor(x/TILE),Math.floor(z/TILE)),level=current?.stack?.pick(x,z,referenceY);
    if(!level||!current.stack.levels.some(l=>l.tile===level))return false;
    level.sample(x,z,probe,out.height);
    if(probe[1]>0)return false;
    out.plane??={y:out.height,dx:0,dz:0};
    applyTile(level,x,z,out);
    return true;
  }};
  // A tile not yet published (a map arrival, a recovery or a placement far from where the streets have streamed in):
  // inside a deck outline the deck's own height answers, from the deck's data known at boot, unless a body height asks
  // for the level beneath (always inside an approach fill, where there is none). Once the tile is published its drawn
  // surface answers as everywhere else (the difference is the road's few centimetres of lift).
  function deckWithoutTile(x,z,out,referenceY){
    if(!decks.length||!out.plane)return;
    for(const deck of decks){
      const b=deck.ring.box;
      if(x<b[0]||x>b[2]||z<b[1]||z>b[3]||!inRing(deck.ring.points,x,z))continue;
      const h=deck.heightAt(x,z),fill=deck.fills.some(f=>inRing(f.points,x,z));
      if(!Number.isFinite(h)||(!fill&&referenceY<h-DECK_REACH))return;
      const e=.5,dx=(deck.heightAt(x+e,z)-deck.heightAt(x-e,z))/(2*e),dz=(deck.heightAt(x,z+e)-deck.heightAt(x,z-e))/(2*e);
      out.height=out.plane.y=h;out.plane.dx=Number.isFinite(dx)?dx:0;out.plane.dz=Number.isFinite(dz)?dz:0;out.surface='pavement';
      return;
    }
  }
  function applyTile(current,x,z,out){
    current.sample(x,z,probe,out.height);
    if(probe[1]>0)return;
    const rim=current.rimSample(x,z);
    if(rim){
      out.height=out.plane.y=rim.height;out.plane.dx=rim.dx;out.plane.dz=rim.dz;
      out.surface=rim.grass?'grass':'pavement';return;
    }
    if(current.siteGround){
      const field=current.siteGround,s=field.step;
      const ix=Math.floor((x-field.x0)/s),iz=Math.floor((z-field.z0)/s);
      const u=(x-field.x0)/s-ix,v=(z-field.z0)/s-iz,k=iz*field.w+ix;
      const a=field.heights;
      out.height=current.contactBase(x,z);out.plane.y=out.height;
      out.plane.dx=(u+v<=1?a[k+1]-a[k]:a[k+field.w+1]-a[k+field.w])/s;
      out.plane.dz=(u+v<=1?a[k+field.w]-a[k]:a[k+field.w+1]-a[k+1])/s;
    }
    out.surface='pavement';
    if(probe[0]<0)return;
    out.height+=probe[2];
    out.plane.y=out.height; out.plane.dx+=probe[3]; out.plane.dz+=probe[4];
  }
}

// A geometry page holds one material in one near-ring-sized (7×7) cell. The index lists
// only ranges whose original tile spheres pass Three's current frustum.
// Positions and normals stay in the worker's world-space Float32 format.
export function streetPages(THREE,group,materials){
  const pages=new Map(),sphere=new THREE.Sphere();
  const projection=new THREE.Matrix4(),frustum=new THREE.Frustum();
  function pageFor(key,material){
    const ranges=new Set();
    const mesh=new THREE.Mesh(new THREE.BufferGeometry(),materials[material]);
    mesh.name='RegionalStreet'+material;
    mesh.receiveShadow=true;
    group.add(mesh);
    const page={key,mesh,ranges,end:0,dirty:true};
    // A shadow camera can collect its render list between eye collection
    // and submission. Select at the actual draw, never during collection.
    mesh.onBeforeRender=(_renderer,_scene,camera)=>{
      projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projection,camera.coordinateSystem,camera.reversedDepth);
      let changed=page.dirty;
      for(const r of ranges){
        const visible=frustum.intersectsSphere(sphere.copy(r.sphere).applyMatrix4(mesh.matrixWorld));
        if(r.visible!==visible){r.visible=visible;changed=true;}
      }
      const geo=mesh.geometry;
      if(changed){
        let written=0;
        for(const r of ranges)if(r.visible){
          for(let i=r.start;i<r.start+r.count;i++)geo.index.array[written++]=i;
        }
        geo.setDrawRange(0,written);
        if(written){
          geo.index.clearUpdateRanges();
          geo.index.addUpdateRange(0,written);
          geo.index.needsUpdate=true;
        }
        page.dirty=false;
      }
      // A zero instance count skips the native draw on both backends.
      mesh.count=geo.drawRange.count>0?1:0;
    };
    pages.set(key,page);
    return page;
  }
  function reserve(page,extra){
    const old=page.mesh.geometry;
    if(page.end+extra<=(old.index?.count??0))return;
    let live=0;
    for(const r of page.ranges)live+=r.count;
    const capacity=2**Math.ceil(Math.log2(live+extra));
    const geo=new THREE.BufferGeometry();
    for(const name of ['position','normal']){
      const a=new THREE.BufferAttribute(new Float32Array(capacity*3),3);
      let offset=0;
      for(const r of page.ranges){
        a.array.set(old.attributes[name].array.subarray(3*r.start,3*(r.start+r.count)),offset*3);
        offset+=r.count;
      }
      geo.setAttribute(name,a);
    }
    let start=0;
    geo.boundingSphere=new THREE.Sphere();
    for(const r of page.ranges){
      r.start=start; start+=r.count;
      geo.boundingSphere.union(r.sphere);
    }
    const Index=capacity>65535?Uint32Array:Uint16Array;
    geo.setIndex(new THREE.BufferAttribute(new Index(capacity),1));
    geo.setDrawRange(0,0);
    page.mesh.geometry=geo;
    old.dispose();
    page.end=live;
  }
  function add(tx,tz,{material,positions,normal,bounds}){
    const count=positions.length/3;
    if(!count)return null;
    const key=tileKey(Math.floor(tx/7),Math.floor(tz/7))*materials.length+material;
    const page=pages.get(key)??pageFor(key,material);
    reserve(page,count);
    const geo=page.mesh.geometry,start=page.end;
    for(const [name,values] of [['position',positions],['normal',normal]]){
      const a=geo.attributes[name];
      a.array.set(values,start*3);
      a.addUpdateRange(start*3,values.length);
      a.needsUpdate=true;
    }
    const range={page,start,count,sphere:bounds.getBoundingSphere(new THREE.Sphere())};
    geo.boundingSphere.union(range.sphere);
    page.end+=count;page.dirty=true;page.ranges.add(range);
    return range;
  }
  function remove(range){
    const {page}=range;
    page.ranges.delete(range);page.dirty=true;
    if(page.ranges.size)return;
    group.remove(page.mesh);
    page.mesh.geometry.dispose();
    page.mesh.dispatchEvent({type:'dispose'});
    pages.delete(page.key);
  }
  return {add,remove};
}

export function buildStreetDrawing(city,group,layer) {
  const {THREE}=city;
  const {positionWorld:world,sin,cos,mix,color}=city.TSL;
  const road=new THREE.MeshStandardNodeMaterial({roughness:.93});
  // Continuous aggregate in metres. No cell IDs, tile-local coordinate reset
  // or reflective puddle grid on this asphalt. Repair strips use the road frame.
  const broad=sin(world.x.mul(.071).add(world.z.mul(.049)))
    .mul(cos(world.z.mul(.063).sub(world.x.mul(.027))));
  road.colorNode=mix(color(0x383b3e),color(0x414447),broad.mul(.5).add(.5));
  const materials=[road,city.createSidewalkMaterial(),city.createCurbMaterial(),
    // Markings: unlit flat colour by day as before, lit paint at blue hour and night (createRegionalPaintMaterial)
    ...[0xc3c2b9,0xc6a347].map(hex=>city.createRegionalPaintMaterial?.(hex)??new THREE.MeshBasicNodeMaterial({color:hex})),
    new THREE.MeshStandardNodeMaterial({color:0x343739,roughness:.9}),
    new THREE.MeshStandardNodeMaterial({color:0x606e48,roughness:1})];
  materials[0].aoNode=city.TSL.float(1);
  // The tiles' lawn strips take the regional lawn's own colour (city-openground: once lawns are mottled, a flat strip
  // showed as straight-edged polygons beside the street); dry inside the wild open spaces like the ground round them.
  if(city.parkLawnAlbedo){const wild=city.openGroundWildness?.();
    materials[6].colorNode=wild?city.openGroundAlbedo(city.parkLawnAlbedo(),wild):city.parkLawnAlbedo();}
  materials[2].side=THREE.DoubleSide;
  for(const [i,mat] of materials.entries()){
    mat.polygonOffset=true;mat.polygonOffsetFactor=i>=3?-4:-1;mat.polygonOffsetUnits=i>=3?-4:-1;
  }
  function mesh(index,positions,normals,bounds) {
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.BufferAttribute(positions instanceof Float32Array?positions:new Float32Array(positions),3));
    if(normals)geo.setAttribute('normal',new THREE.BufferAttribute(normals,3));
    else geo.computeVertexNormals();
    if(bounds)geo.boundingSphere=bounds.getBoundingSphere(new THREE.Sphere());
    const obj=new THREE.Mesh(geo,materials[index]);obj.receiveShadow=true;obj.name='RegionalStreet'+index;
    return obj;
  }
  // Compile every ordinary mesh shape through the host's existing MRT warm-up.
  const warm=materials.map((_,i)=>mesh(i,[0,-200,0,0,-200,1,1,-200,0]));
  group.add(...warm);
  const active=new Map(); let queue=[],lastX=Infinity,lastZ=Infinity;
  const pages=streetPages(THREE,group,materials);
  // One texel per nearby 64 m tile; hide overlapping legacy paint only after
  // its replacement is published. All other streets keep their distant marks.
  const paintMask=new THREE.DataTexture(new Uint8Array(49),7,7,THREE.RedFormat,THREE.UnsignedByteType);
  paintMask.unpackAlignment=1;paintMask.needsUpdate=true;
  const {uniform,positionWorld,uv,floor,texture,select}=city.TSL;
  const origin=uniform(new THREE.Vector2());
  const cell=floor(positionWorld.xz.div(TILE)).sub(origin);
  const within=cell.x.greaterThanEqual(0).and(cell.y.greaterThanEqual(0))
    .and(cell.x.lessThan(7)).and(cell.y.lessThan(7));
  const legacyVisibility=select(within.and(uv().y.lessThan(0)),texture(paintMask,cell.add(.5).div(7)).r.oneMinus(),1);
  layer.bindPublished(active);
  let worker=null,inFlight=null,workerFailed=false;
  function stopWorker(){
    worker?.terminate();worker=null;
    if(inFlight)inFlight.waiting=false;
    inFlight=null;
  }
  function startWorker(){
    try{
      worker=new Worker(new URL('./sf-street-worker.js',import.meta.url),{type:'module'});
      worker.onmessage=({data})=>{
        const {tx,tz}=inFlight;
        if(inFlight.variants){
          const [main,lower,...levels]=inFlight.variants.map((v,i)=>
            makeTile(tx*TILE,tz*TILE,data.steps[i],data.values[i],v.alleyEdges,null,v.siteGround,v.sites));
          inFlight.tile=stackTile(main,lower,levels.map((tile,i)=>({tile,grid:inFlight.variants[i+2].siteGround,
            deck:layer.decks.find(d=>d.id===inFlight.variants[i+2].deck)})));
        }else inFlight.tile=makeTile(tx*TILE,tz*TILE,data.step,data.values,inFlight.alleyEdges,null,inFlight.siteGround,inFlight.sites);
        inFlight.buffers=data.buffers;inFlight.waiting=false;inFlight=null;
      };
      worker.onerror=()=>{workerFailed=true;stopWorker();};
    }catch{workerFailed=true;stopWorker();}
  }
  startWorker();
  function submit(t,packet){
    try{
      inFlight=t;t.waiting=true;
      // A local DEM packet is small. Clone it; only transfer the large return meshes.
      worker.postMessage(packet);
    }catch{workerFailed=true;stopWorker();}
  }
  function* build(t){
    while(inFlight)yield;
    if(!workerFailed){
      const packet=yield* layer.preparePacket(t.tx,t.tz);
      const contactOf=p=>({sites:p.sites,deck:p.deck,alleyEdges:p.edges.filter(e=>e.footway||e.pinch||e.curbLeft+e.curbRight<4),
        // Published tiles also answer heightless camera queries after the worker returns.
        siteGround:p.grid.siteGround||p.grid.join||p.sites?.masks.some(mask=>mask.minY!==undefined)?p.grid:undefined});
      if(packet.stack)t.variants=packet.stack.map(contactOf);
      else Object.assign(t,contactOf(packet));
      yield;
      submit(t,packet);
      while(t.waiting)yield;
      if(t.buffers){
        for(let i=0;i<t.buffers.length;i++){
          const part=t.buffers[i];
          if(!part?.positions.length)continue;
          const bounds=new THREE.Box3(new THREE.Vector3(...part.min),new THREE.Vector3(...part.max));
          t.parts.push({material:i,positions:part.positions,normal:part.normal,bounds});yield;
        }
        delete t.buffers;
        return;
      }
    }
    t.tile=yield* layer.prepare(t.tx,t.tz);
    const arrays=yield* t.tile.geometrySteps();
    for(let i=0;i<arrays.length;i++){
      const raw=arrays[i];
      if(!raw.length)continue;
      const positions=new Float32Array(raw.length),bounds=new THREE.Box3(),point=new THREE.Vector3();
      const normal=i===0?yield* t.tile.roadNormals(raw):new Float32Array(raw.length);
      for(let k=0;k<raw.length;k+=9){
        if(k%576===0)yield;
        for(let j=k;j<k+9;j+=3){
          positions[j]=raw[j];positions[j+1]=raw[j+1];positions[j+2]=raw[j+2];
          bounds.expandByPoint(point.fromArray(positions,j));
        }
        if(i===0)continue;
        const ax=positions[k+3]-positions[k],ay=positions[k+4]-positions[k+1],az=positions[k+5]-positions[k+2];
        const bx=positions[k+6]-positions[k],by=positions[k+7]-positions[k+1],bz=positions[k+8]-positions[k+2];
        point.set(ay*bz-az*by,az*bx-ax*bz,ax*by-ay*bx).normalize();
        for(let j=k;j<k+9;j+=3)point.toArray(normal,j);
      }
      t.parts.push({material:i,positions,normal,bounds});yield;
    }
  }
  function update(x,z) {
    const tx=Math.floor(x/TILE),tz=Math.floor(z/TILE);
    if(tx!==lastX || tz!==lastZ){
      const pending=new Map(queue.map(t=>[t.key,t]));
      lastX=tx;lastZ=tz;queue=[];
      origin.value.set(tx-3,tz-3);
      paintMask.image.data.fill(0);paintMask.needsUpdate=true;
      for(let i=-3;i<=3;i++)for(let j=-3;j<=3;j++){
        const key=tileKey(tx+i,tz+j);
        if(active.has(key))paintMask.image.data[i+3+(j+3)*7]=255;
        if(!active.has(key) && layer.graph.buckets.has(key)){
          const t=pending.get(key)??{tx:tx+i,tz:tz+j,key,parts:[]};
          t.dist=i*i+j*j;queue.push(t);pending.delete(key);
        }
      }
      queue.sort((a,b)=>a.dist-b.dist);
      for(const [key,t] of active)if(Math.max(Math.abs(t.tx-tx),Math.abs(t.tz-tz))>3){
        for(const range of t.ranges)pages.remove(range);
        active.delete(key);
        for(const listen of layer.tileListeners??[])listen(t.tx,t.tz,false);
      }
    }
    const start=performance.now();
    while(queue.length && performance.now()-start<2){
      const t=queue[0];
      if(inFlight)break;
      t.steps??=build(t);
      if(!t.steps.next().done)continue;
      queue.shift();delete t.steps;
      t.ranges=t.parts.map(part=>pages.add(t.tx,t.tz,part));
      // Listeners get the tile's world-space triangles once, here; they may hold them until processed, never modify.
      for(const listen of layer.tileListeners??[])listen(t.tx,t.tz,true,t.parts);
      delete t.parts;
      active.set(t.key,t);
      paintMask.image.data[t.tx-tx+3+(t.tz-tz+3)*7]=255;
      paintMask.needsUpdate=true;
    }
    for(const obj of warm)obj.visible=false;
  }
  // Keep a wheel footprint plus one maximum-speed simulation update inside
  // published support. Relevant after remote placement or a cold tile boundary.
  function ready(x,z){
    for(let i=Math.floor((x-2)/TILE);i<=Math.floor((x+2)/TILE);i++)
      for(let j=Math.floor((z-2)/TILE);j<=Math.floor((z+2)/TILE);j++){
        const key=tileKey(i,j);
        if(layer.graph.buckets.has(key)&&!active.has(key))return false;
      }
    return true;
  }
  function disposePending(){
    stopWorker();
    paintMask.dispose();
    queue=[];
  }
  // Street life draping on published tiles reports its own backlog through the same pending count.
  return {update,ready,legacyVisibility,disposePending,pending:()=>queue.length+(layer.pendingStreetLife?.()??0)};
}
