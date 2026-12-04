// Intersect each source OBB with a closed road chord in (station, lateral offset).
// Keep the original manifest ordinal even when the same file occurs in many tiles.
function clipCoordinate(poly,station,sign,axis=0){
  const result=[];
  for(let i=0;i<poly.length;i++){
    const a=poly[i],b=poly[(i+1)%poly.length],da=sign*(a[axis]-station),db=sign*(b[axis]-station);
    if(da>=0)result.push(a);
    if((da<0)!==(db<0))result.push(a.map((v,k)=>k===axis?station:v+(b[k]-v)*da/(da-db)));
  }
  return result;
}
// Each cell spans a closed longitudinal interval. Projecting the clipped OBBs
// onto its lateral axis gives conservative, wall-free rectangles in that cell.
// Join only rectangles sharing a full minimum-width cross-section. The linear
// interpolation of their end sections then stays in free space throughout.
function fitStrip(e, nearby, minimum, spacing){
  const n=Math.ceil(e.length/spacing),step=e.length/n,minCM=Math.round(minimum*100);
  const left=e.footway?-60:-Math.round(e.curbLeft*100),right=e.footway?60:Math.round(e.curbRight*100);
  const cells=[];
  for(let i=0;i<n;i++){
    const spans=occupied(nearby,i*step,(i+1)*step,e);
    const choices=openings(spans,e).map(([a,b])=>({lo:Math.ceil(a*100-1e-7),hi:Math.floor(b*100+1e-7)}))
      .filter(g=>g.hi-g.lo>=minCM);
    for(const gap of choices){
      gap.cost=Infinity;
      const ownCost=Math.max(0,gap.lo-left,right-gap.hi);
      if(!i){gap.cost=ownCost;continue;}
      for(const prev of cells[i-1]){
        if(Math.min(prev.hi,gap.hi)-Math.max(prev.lo,gap.lo)<minCM)continue;
        if(prev.cost+ownCost<gap.cost){gap.prev=prev;gap.cost=prev.cost+ownCost;}
      }
    }
    const reachable=choices.filter(g=>Number.isFinite(g.cost));
    if(!reachable.length)return null;
    cells.push(reachable);
  }
  const chosen=Array(n);let cur=cells.at(-1).reduce((a,b)=>a.cost<=b.cost?a:b);
  for(let j=n-1;j>=0;j--){chosen[j]=cur;cur=cur.prev;}
  const rows=[];
  for(let j=0;j<=n;j++){
    const a=chosen[Math.max(0,j-1)],b=chosen[Math.min(n-1,j)];
    const lo=Math.max(a.lo,b.lo),hi=Math.min(a.hi,b.hi);
    const width=Math.max(minCM,Math.min(right,hi)-Math.max(left,lo));
    const centre=(Math.min(right,hi)+Math.max(left,lo))/2;
    const l=Math.min(hi-width,Math.max(lo,Math.round(centre-width/2)));
    rows.push({lo,hi,l,r:l+width});
  }
  const shape=[];
  for(const [j,row] of rows.entries()){
    let l=left,r=right;
    const taper=e.footway?10:5;
    const radius=Math.ceil(taper/step);
    for(let k=Math.max(0,j-radius);k<=Math.min(n,j+radius);k++){
      const w=Math.max(0,1-Math.abs(k-j)*step/taper);
      l=Math.max(l,left+w*(rows[k].l-left));r=Math.min(r,right+w*(rows[k].r-right));
    }
    const width=Math.min(row.hi-row.lo,Math.max(minCM,Math.round(r-l)));
    l=Math.min(row.hi-width,Math.max(row.lo,Math.round((l+r-width)/2)));
    shape.push(l,l+width);
  }
  return shape;
}
function occupied(nearby,start,end,e){
  const spans=[];
  for(const {b,poly} of nearby){
    const slice=clipCoordinate(clipCoordinate(poly,start,1),end,-1);
    if(!slice.length)continue;
    const offsets=slice.map(p=>p[1]);
    const lo=Math.max(-e.left,Math.min(...offsets)),hi=Math.min(e.right,Math.max(...offsets));
    if(hi>lo)spans.push({lo,hi,ordinal:b.ordinal});
  }
  return spans.sort((a,b)=>a.lo-b.lo);
}
function openings(spans,e){
  let cursor=-e.left;const gaps=[];
  for(const {lo,hi} of spans){if(lo>cursor)gaps.push([cursor,lo]);cursor=Math.max(cursor,hi);}
  if(cursor<e.right)gaps.push([cursor,e.right]);
  return gaps;
}

export function streetBuildingClearance(edges,buckets,manifest,binary){
  const sections=[],fields=new Map(),exclusions=new Map();
  for(const file of manifest.city.files){
    const {header:h,payload}=binary(file.url.split('/').pop());
    fields.set(`${h.originX},${h.originZ}`,{h,payload});
  }
  function ground(x,z){
    const tx=Math.floor(x/1000)*1000,tz=Math.floor(z/1000)*1000;
    const field=fields.get(`${tx},${tz}`);if(!field)return manifest.waterLevel;
    const {h,payload}=field,fx=(x-tx)/8,fz=(z-tz)/8,i=Math.floor(fx),j=Math.floor(fz);
    const u=fx-i,v=fz-j,at=(a,b)=>payload.readUInt16LE(2*((j+b)*h.w+i+a));
    const q=u+v<=1?at(0,0)*(1-u-v)+u*at(1,0)+v*at(0,1):
      at(1,1)*(u+v-1)+(1-u)*at(0,1)+(1-v)*at(1,0);
    return h.minH+q*h.scale;
  }
  for(const e of edges){
    const minimum=e.footway?1.2:2.4;
    const pad=Math.max(e.left,e.right)+4,candidates=new Set(),spans=[];
    for(let i=Math.floor((Math.min(e.ax,e.bx)-pad)/64);i<=Math.floor((Math.max(e.ax,e.bx)+pad)/64);i++)
      for(let j=Math.floor((Math.min(e.az,e.bz)-pad)/64);j<=Math.floor((Math.max(e.az,e.bz)+pad)/64);j++)
        for(const b of buckets.get(i*4096+j)??[])candidates.add(b);
    for(const b of candidates){
      const tx=b.x-e.ax,tz=b.z-e.az,t=tx*e.ux+tz*e.uz,s=tz*e.ux-tx*e.uz;
      const u=e.ux*b.c-e.uz*b.s,v=e.ux*b.s+e.uz*b.c;
      const p=u*b.w,q=v*b.d,r=-v*b.w,h=u*b.d;
      if(Math.abs(s)>pad+Math.abs(r)+Math.abs(h)||t+Math.abs(p)+Math.abs(q)<0||t-Math.abs(p)-Math.abs(q)>e.length)continue;
      const poly=clipCoordinate(clipCoordinate([[t-p-q,s-r-h],[t+p-q,s+r-h],[t+p+q,s+r+h],[t-p+q,s-r+h]],0,1),e.length,-1);
      if(!poly.length)continue;
      const lo=Math.min(...poly.map(p=>p[1])),hi=Math.max(...poly.map(p=>p[1]));
      if(lo>e.right+4||hi< -e.left-4)continue;
      const atGrade=(a,d)=>{const y=ground(e.ax+a*e.ux-d*e.uz,e.az+a*e.uz+d*e.ux);return b.roof>=y+.15&&b.base<=y+1.4;};
      // The box must reach both lateral half-planes at the same station.
      // These planes overlap when the right of way is narrower than 4.8 m;
      // requiring the box to contain both boundary *lines* would miss a pinch.
      for(const [left,right,reason] of [[-e.curbLeft,e.curbRight,'whole carriageway'],
        [-e.left+minimum,e.right-minimum,`no ${minimum} m passage`]]){
        if(e.footway)break; // Fit the path first; there is no carriageway to reclaim.
        const l=clipCoordinate(poly,left,-1,1),r=clipCoordinate(poly,right,1,1);
        if(!l.length||!r.length)continue;
        const ls=l.map(p=>p[0]),rs=r.map(p=>p[0]);
        const start=Math.max(Math.min(...ls),Math.min(...rs)),end=Math.min(Math.max(...ls),Math.max(...rs));
        if(end-start<=3||!atGrade((start+end)/2,(left+right)/2))continue;
        const station=(start+end)/2,slice=clipCoordinate(clipCoordinate(poly,station,1),station,-1);
        const offsets=slice.map(p=>p[1]),low=Math.max(-e.left,Math.min(...offsets)),high=Math.min(e.right,Math.max(...offsets));
        if(high<=low||(reason!=='whole carriageway'&&Math.max(low+e.left,e.right-high)>=minimum))continue;
        const prior=exclusions.get(b.ordinal);
        if(!prior||(prior.reason!==reason?reason==='whole carriageway':end-start>prior.coveredLength)){
          exclusions.set(b.ordinal,{ordinal:b.ordinal,cnn:e.cnn,street:e.name,reason,
            coveredLength:end-start,midpointCoveredWidth:high-low,midpointLargestGap:Math.max(low+e.left,e.right-high),coveredWidthAtLeast:Math.max(0,right-left),linkLength:e.length,
            carriagewayWidth:e.curbLeft+e.curbRight,rightOfWayWidth:e.left+e.right,start,end});
        }
        break;
      }
      // Keep the full footprint for fitting if any underlying 8 m DEM facet
      // can put a rider beside the body, including its buried foundation.
      const rightOfWay=clipCoordinate(clipCoordinate(poly,-e.left,1,1),e.right,-1,1);
      if(!rightOfWay.length)continue;
      const xs=rightOfWay.map(([t,s])=>e.ax+t*e.ux-s*e.uz),zs=rightOfWay.map(([t,s])=>e.az+t*e.uz+s*e.ux);
      let low=Infinity,high=-Infinity;
      for(let x=Math.floor(Math.min(...xs)/8)*8;x<=Math.ceil(Math.max(...xs)/8)*8;x+=8)
        for(let z=Math.floor(Math.min(...zs)/8)*8;z<=Math.ceil(Math.max(...zs)/8)*8;z+=8){
          const y=ground(x,z);low=Math.min(low,y);high=Math.max(high,y);
        }
      if(b.roof<low||b.base-1>high+1.4)continue;
      spans.push({b,poly});
    }
    sections.push(spans);
  }
  const baseline=exclusions.size, blocked=[], pinches={};
  const reachesRoad=(e,{b,poly})=>!exclusions.has(b.ordinal)&&poly.some(p=>p[1]>=-e.left)&&poly.some(p=>p[1]<=e.right);
  for(const [id,e] of edges.entries()){
    const minimum=e.footway?1.2:2.4;
    const nearby=sections[id].filter(box=>reachesRoad(e,box));
    if(!nearby.length)continue;
    const stations=new Set([0,e.length]);
    for(const {poly} of nearby)for(const [t] of poly)stations.add(t);
    const n=Math.ceil(e.length);for(let i=0;i<n;i++)stations.add(i*e.length/n);
    for(const station of [...stations].sort((a,b)=>a-b)){
      const spans=occupied(nearby.filter(({b})=>!exclusions.has(b.ordinal)),station,station,e);
      const largest=list=>Math.max(0,...openings(list.toSorted((a,b)=>a.lo-b.lo),e).map(([lo,hi])=>hi-lo));
      const before=largest(spans);if(before>=minimum-1e-8)continue;
      spans.sort((a,b)=>(b.hi-b.lo)-(a.hi-a.lo)||a.ordinal-b.ordinal);
      const [offender,...rest]=spans;const after=largest(rest);
      if(after<minimum-1e-8){blocked.push({id,street:e.name,station,minimum,before,after,spans});continue;}
      exclusions.set(offender.ordinal,{ordinal:offender.ordinal,street:e.name,cnn:e.cnn,station,minimum,before,after,retained:rest.map(s=>s.ordinal),reason:'pinch'});
    }
  }
  if(exclusions.size-baseline>150)throw Error(`Stop: ${exclusions.size-baseline} distinct pinch exclusions`);
  for(const [id,e] of edges.entries()){
    const minimum=e.footway?1.2:2.4;
    const nearby=sections[id].filter(box=>reachesRoad(e,box));
    const left=e.footway?-60:-Math.round(e.curbLeft*100),right=e.footway?60:Math.round(e.curbRight*100);
    if(!nearby.length&&right-left>=Math.round(minimum*100))continue;
    let shape=null;
    for(const step of [1,.25,.0625]){
      shape=fitStrip(e,nearby,minimum,step);if(shape)break;
    }
    if(!shape){blocked.push({id,street:e.name,minimum,reason:'no continuous fitted strip'});continue;}
    if(shape.some((v,i)=>v!==(i%2?right:left)))pinches[id]=shape;
  }
  return {pinches,blocked,exclusions:[...exclusions.values()].sort((a,b)=>a.ordinal-b.ordinal)};
}
