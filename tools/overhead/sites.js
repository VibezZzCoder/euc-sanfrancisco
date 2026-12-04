// Construction-only. Each exclusion is expressed in the frame of the actual lane,
// crosswalk or rail car, rather than an offset from the route being electrified.
// zones (all optional, recorded in the bake header as stats.zones so the acceptance test re-checks every mast):
//   rects:   [{kind,x,z,dx,dz,halfLength,halfWidth}] mast-free rectangles (arrival run-outs, keep-clear spans, gates)
//   rings:   [{kind,ring:[[x,z],...]}] mast-free outlines (registered street sites)
//   grounds: [{kind,ring:[[x,z],...]}] reservations a mast may stand on (they also override a site ring)
function poleSites(city, network, ramps, poses, outerKerbs=[], colliders=[], zones={}) {
  const cells=new Map();
  function cell(x,z) { return Math.floor(x/20)*100000+Math.floor(z/20); }
  function rectangle(kind,x,z,dx,dz,halfLength,halfWidth) {
    const ex=Math.abs(dx)*halfLength+Math.abs(dz)*halfWidth;
    const ez=Math.abs(dz)*halfLength+Math.abs(dx)*halfWidth;
    const rect={kind,x,z,dx,dz,halfLength,halfWidth};
    for(let i=Math.floor((x-ex)/20);i<=Math.floor((x+ex)/20);i++)
      for(let j=Math.floor((z-ez)/20);j<=Math.floor((z+ez)/20);j++) {
        const key=i*100000+j;if(!cells.has(key))cells.set(key,[]);cells.get(key).push(rect);
      }
  }
  // Reserve the final Full parked fleet, including open doors and mast radius.
  const parking=city.overheadParking;
  if(parking){
    const view=new DataView(parking.buf,parking.offset);
    for(let id=0;id<parking.header.count;id++){
      const i=id*16, h=view.getInt16(i+6,true)/10000;
      rectangle('parking',view.getInt16(i,true)/10,view.getInt16(i+2,true)/10,
        Math.sin(h),Math.cos(h),2.60,2.03);
    }
  }
  for(const [x,z] of ramps) rectangle('ramp',x,z,1,0,1.5,1.5);
  for(const e of network.edges) {
    if(e.bore)continue;
    const {sx,sz,dx,dz,rx,rz,len}=e;
    for(const off of e.lanes)rectangle('lane',sx+dx*len/2+rx*off,sz+dz*len/2+rz*off,dx,dz,len/2,1.55);
    for(const t of [e.from.signal||e.from.stop?-city.CROSSWALK/2:null,e.to.signal||e.to.stop?len+city.CROSSWALK/2:null]) {
      if(t===null)continue;
      const cx=sx+dx*t,cz=sz+dz*t;
      function reach(sign) {for(let r=0;r<e.half+8;r+=.25)if(city.blockAt(cx+rx*r*sign,cz+rz*r*sign))return r;return e.half;}
      const left=reach(-1),right=reach(1),offset=(right-left)/2;
      rectangle('crossing',cx+rx*offset,cz+rz*offset,dx,dz,city.CROSSWALK/2,(right+left)/2+.2);
    }
  }
  poses((v,kind)=>rectangle('rail',v.x,v.z,Math.sin(v.yaw),Math.cos(v.yaw),v.K.len/2+1,kind==='lightrail'?1.55:1.5));
  for(const r of zones.rects||[])rectangle(r.kind,r.x,r.z,r.dx,r.dz,r.halfLength,r.halfWidth);
  const polygons=new Map(), candidates=new Map(), siteRings=new Map();
  function put(grid,x,z,value){const k=cell(x,z);if(!grid.has(k))grid.set(k,[]);grid.get(k).push(value);}
  const insideRing=(ring,x,z)=>{let hit=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const [a,b]=ring[i],[c,d]=ring[j];
    if((b>z)!==(d>z)&&x<a+(c-a)*(z-b)/(d-b))hit=!hit;}return hit;};
  function boxed(list,grid){for(const r of list){const xs=r.ring.map(p=>p[0]),zs=r.ring.map(p=>p[1]);
    r.box=[Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs)];
    for(let i=Math.floor(r.box[0]/20);i<=Math.floor(r.box[2]/20);i++)for(let j=Math.floor(r.box[1]/20);j<=Math.floor(r.box[3]/20);j++)put(grid,i*20,j*20,r);}}
  const reservations=new Map();
  boxed(zones.rings||[],siteRings);boxed(zones.grounds||[],reservations);
  const reserved=(x,z)=>(reservations.get(cell(x,z))||[]).some(r=>insideRing(r.ring,x,z));
  const outer=[...outerKerbs.map(r=>({poly:(r.kerb||r).map(([x,z])=>({x,z})),frontOnly:!!r.kerb})),
    ...(zones.grounds||[]).map(r=>({poly:r.ring.map(([x,z])=>({x,z})),frontOnly:false}))];
  for(const block of outer){
    const xs=block.poly.map(p=>p.x),zs=block.poly.map(p=>p.z);
    for(let i=Math.floor(Math.min(...xs)/20);i<=Math.floor(Math.max(...xs)/20);i++)
      for(let j=Math.floor(Math.min(...zs)/20);j<=Math.floor(Math.max(...zs)/20);j++)put(polygons,i*20,j*20,block);
  }
  function ground(x,z){
    const drawn=city.blockAt(x,z);if(drawn)return drawn;
    for(const block of polygons.get(cell(x,z))||[]){let inside=false;
      for(let i=0,j=block.poly.length-1;i<block.poly.length;j=i++){
        const a=block.poly[i],c=block.poly[j];
        if((a.z>z)!==(c.z>z)&&x<(c.x-a.x)*(z-a.z)/(c.z-a.z)+a.x)inside=!inside;
      }
      if(inside)return block;
    }
    return null;
  }
  const walls=new Map();
  for(const c of colliders.flatMap(c=>c.parts||[c])){
    if(c.rideIgnore || !Number.isFinite(c.maxY) || !(c.obb||c.polygon||c.buildingId!=null))continue;
    for(let i=Math.floor((c.minX-1)/20);i<=Math.floor((c.maxX+1)/20);i++)
      for(let j=Math.floor((c.minZ-1)/20);j<=Math.floor((c.maxZ+1)/20);j++)put(walls,i*20,j*20,c);
  }
  function walkClear(x,z,block){
    let nearest=Infinity,nx=0,nz=0;
    const poly=block.poly,limit=block.frontOnly?1:poly.length;
    for(let i=0;i<limit;i++){
      const a=poly[i],b=poly[(i+1)%poly.length],dx=b.x-a.x,dz=b.z-a.z,L=Math.hypot(dx,dz);
      const along=((x-a.x)*dx+(z-a.z)*dz)/L;
      if(!L || along<0 || along>L)continue;
      const across=((x-a.x)*dz-(z-a.z)*dx)/L;
      if(Math.abs(across)<nearest){nearest=Math.abs(across);nx=Math.sign(across)*dz/L;nz=-Math.sign(across)*dx/L;}
    }
    const required=.9+.095+.001;
    // Clip the two rider-width rays at kerbs and at solids at body height.
    let back=nearest,front=Infinity;
    function clip(ring,count){
      for(let j=0;j<count;j++){
        const a=ring[j],b=ring[(j+1)%ring.length],dx=b.x-a.x,dz=b.z-a.z,det=nx*dz-nz*dx;
        if(Math.abs(det)<1e-8)continue;
        const t=((a.x-x)*dz-(a.z-z)*dx)/det,u=((a.x-x)*nz-(a.z-z)*nx)/det;
        if(u<0||u>1)continue;
        if(t>0)front=Math.min(front,t);else back=Math.min(back,-t);
      }
    }
    clip(poly,limit);
    const y=city.Terrain.groundAt(x,z)+(city.blockAt(x,z)?city.CURB_H:0)+1;
    for(const c of walls.get(cell(x,z))||[]){
      if(y<c.minY-.05 || y>c.maxY+.05)continue;
      const ring=city.WorldCollision.colliderShape(c).points;clip(ring,ring.length);
    }
    return Math.max(front,back)>=required;
  }
  function violations(x,z) {
    const reasons=new Set();const block=ground(x,z);
    if(!block)reasons.add('roadway');
    else for(let i=0;i<(block.frontOnly?1:block.poly.length);i++) {
      const a=block.poly[i],b=block.poly[(i+1)%block.poly.length],dx=b.x-a.x,dz=b.z-a.z;
      const t=Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz||1)));
      if(Math.hypot(x-a.x-t*dx,z-a.z-t*dz)<.70){reasons.add('kerb');break;}
    }
    if(block && !reasons.size && !walkClear(x,z,block))reasons.add('footway');
    for(const r of cells.get(cell(x,z))||[]){const u=x-r.x,v=z-r.z;
      if(Math.abs(u*r.dx+v*r.dz)<=r.halfLength && Math.abs(v*r.dx-u*r.dz)<=r.halfWidth)reasons.add(r.kind);
    }
    for(const r of siteRings.get(cell(x,z))||[])if(x>=r.box[0]&&x<=r.box[2]&&z>=r.box[1]&&z<=r.box[3]&&insideRing(r.ring,x,z)&&!reserved(x,z)){reasons.add(r.kind);break;}
    return reasons;
  }
  // Enumerate from surveyed kerb faces, always towards the polygon interior.
  // Search this inventory by distance to the suspension point, not distance to
  // a road centre (which admits live lanes where the sidewalk data ends).
  for(const block of [...city.BLOCKS,...outer]){
    let twiceArea=0;const poly=block.poly;
    for(let i=0;i<poly.length;i++){const a=poly[i],b=poly[(i+1)%poly.length];twiceArea+=a.x*b.z-b.x*a.z;}
    const side=Math.sign(twiceArea);
    for(let i=0;i<poly.length;i++){
      const a=poly[i],b=poly[(i+1)%poly.length],dx=b.x-a.x,dz=b.z-a.z,L=Math.hypot(dx,dz);if(L<.2)continue;
      const steps=Math.ceil(L/2.5);
      for(let j=0;j<steps;j++)for(const offset of [.71,1.05,1.8,3.1,5,7.5]){
        const t=(j+.5)/steps,x=a.x+t*dx-side*dz/L*offset,z=a.z+t*dz+side*dx/L*offset;
        put(candidates,x,z,{x,z});
      }
    }
  }
  violations.near=(x,z,r)=>{
    const result=[];
    for(let i=Math.floor((x-r)/20);i<=Math.floor((x+r)/20);i++)for(let j=Math.floor((z-r)/20);j<=Math.floor((z+r)/20);j++)
      for(const pt of candidates.get(i*100000+j)||[])if(Math.hypot(x-pt.x,z-pt.z)<=r)result.push(pt);
    return result;
  };
  return violations;
}
