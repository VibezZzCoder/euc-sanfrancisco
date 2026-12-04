// Ownership shared by near geometry, support, distant paint and street trees.
// Coordinates are (east, south); an end's heading points OUT of the site.
const intersects=(a,b)=>a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1];
const contains=(b,x,z)=>x>=b[0]&&x<=b[2]&&z>=b[1]&&z<=b[3];
function bounds(points,zIndex){
  const box=[Infinity,Infinity,-Infinity,-Infinity];
  for(const p of points){
    box[0]=Math.min(box[0],p[0]);box[1]=Math.min(box[1],p[zIndex]);
    box[2]=Math.max(box[2],p[0]);box[3]=Math.max(box[3],p[zIndex]);
  }
  return box;
}
function inside(ring,x,z){
  let hit=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const [a,b]=ring[i],[c,d]=ring[j];
    if((b>z)!==(d>z)&&x<a+(c-a)*(z-b)/(d-b))hit=!hit;
  }
  return hit;
}
export function ownsPoint(masks,x,z,y){
  return masks.some(m=>contains(m.box,x,z)&&(y===undefined||m.minY===undefined||(y>=m.minY&&y<=m.maxY))&&inside(m.ring,x,z));
}

// Split convex input along only the boundary segments that meet its box, then
// classify each convex piece. This also handles concave rings, either winding,
// and polygons entirely enclosed by a large paint triangle.
export function outsideSites(poly,masks,clip,drawLift=0){
  if(poly.length<3)return [];
  const original=bounds(poly,2);
  let pieces=[poly];
  for(const mask of masks){
    if(!intersects(original,mask.box))continue;
    const minY=mask.minY+drawLift,maxY=mask.maxY+drawLift;
    const next=[];
    for(const piece of pieces){
      const box=bounds(piece,2);
      if(!intersects(box,mask.box)||mask.minY!==undefined&&
        (piece.every(p=>p[1]<minY)||piece.every(p=>p[1]>maxY))){next.push(piece);continue;}
      let cells=[piece];
      for(const edge of mask.edges){
        if(!intersects(edge.box,box))continue;
        const side=p=>edge.dx*(p[2]-edge.z)-edge.dz*(p[0]-edge.x);
        cells=cells.flatMap(cell=>{
          if(!cell.some(p=>side(p)>1e-8)||!cell.some(p=>side(p)<-1e-8))return [cell];
          return [clip(cell,side),clip(cell,p=>-side(p))];
        });
      }
      for(const cell of cells){
        const x=cell.reduce((v,p)=>v+p[0],0)/cell.length,z=cell.reduce((v,p)=>v+p[2],0)/cell.length;
        if(!inside(mask.ring,x,z))next.push(cell);
        else if(mask.minY!==undefined){
          if(cell.some(p=>p[1]<minY))next.push(clip(cell,p=>minY-p[1]));
          if(cell.some(p=>p[1]>maxY))next.push(clip(cell,p=>p[1]-maxY));
        }
      }
    }
    pieces=next;
  }
  return pieces;
}

export function createSiteRegistry(){
  const ids=new Set(),ownedCNNs=new Set(),sources=[],cells=new Map();
  const key=(tx,tz)=>tx*4096+tz;
  function visit(box,callback){
    for(let tx=Math.floor(box[0]/64);tx<=Math.floor(box[2]/64);tx++){
      for(let tz=Math.floor(box[1]/64);tz<=Math.floor(box[3]/64);tz++)callback(key(tx,tz));
    }
  }
  function index(items,field){
    for(const item of items)visit(item.box,k=>{
      if(!cells.has(k))cells.set(k,{masks:[],ends:[]});
      cells.get(k)[field].push(item);
    });
  }
  let sealed=false;
  const fixedStreetTiles=new Set();
  function writable(){if(sealed)throw Error('Register street sites and ground before building regional scenery');}
  function registerStreetSite({id,polygon,polygons=polygon?[polygon]:[],minY,maxY,stacked=false,heightAt,ends=[],replacesCNNs=[],fixedSections=[]}){
    writable();
    if(!id||ids.has(id)||!polygons.length||typeof heightAt!=='function')throw Error('Invalid or duplicate street site');
    const masks=polygons.map(entry=>{
      const ring=Array.isArray(entry)?entry:entry.ring;
      const low=entry.minY??minY,high=entry.maxY??maxY;
      if((low!==undefined||high!==undefined)&&(!Number.isFinite(low)||!Number.isFinite(high)||low>high))
        throw Error('Invalid street site height range');
      if(ring.length<3||ring.some(p=>!Number.isFinite(p[0])||!Number.isFinite(p[1])))throw Error('Invalid street site ring');
      if((entry.stacked??stacked)&&(globalThis.location?.hostname==='127.0.0.1'||
        globalThis.location?.hostname==='localhost'||!globalThis.location)){
        if(low===undefined||ring.some(([x,z])=>{const y=heightAt(x,z);return !Number.isFinite(y)||y<low||y>high;}))
          console.warn(`Stacked street site ${id}: height range missing or does not contain its sampled deck`);
      }
      const edges=ring.map(([x,z],i)=>{
        const q=ring[(i+1)%ring.length];
        return {x,z,dx:q[0]-x,dz:q[1]-z,box:bounds([[x,z],q],1)};
      });
      return {ring,box:bounds(ring,1),edges,minY:low,maxY:high};
    });
    const approaches=ends.map(({x,z,width,heading,joinsStreet=false,flushOpening=false})=>{
      if(![x,z,width,heading].every(Number.isFinite)||width<=0)throw Error('Invalid street site end');
      const ux=Math.sin(heading),uz=Math.cos(heading),half=width/2;
      // Preserve the exact centre and edge heights even for a crowned deck.
      const n=Math.ceil(half/.25),profile=[];
      for(let i=-n;i<=n;i++){
        const s=i*half/n,h=heightAt(x-uz*s,z+ux*s);
        if(!Number.isFinite(h))throw Error('Missing street site end height');
        profile.push(h);
      }
      const pad=half+10;
      return {x,z,ux,uz,half,n,profile,joinsStreet,flushOpening,box:[Math.min(x,x+ux*20)-pad,Math.min(z,z+uz*20)-pad,
        Math.max(x,x+ux*20)+pad,Math.max(z,z+uz*20)+pad]};
    });
    for(const cnn of replacesCNNs)ownedCNNs.add(cnn);
    for(const section of fixedSections)visit(bounds(section,1),k=>fixedStreetTiles.add(k));
    ids.add(id);index(masks,'masks');index(approaches,'ends');
  }
  function registerStreetGround({id,x0,z0,x1,z1,step,heightAt}){
    writable();
    if(!id||sources.some(s=>s.id===id)||![x0,z0,x1,z1].every(Number.isFinite)||x1<=x0||z1<=z0||
       ![1,2,4,8].includes(step)||typeof heightAt!=='function')throw Error('Invalid street ground source');
    sources.push({id,box:[x0,z0,x1,z1],step,heightAt});
  }
  function local(box){
    const masks=new Set(),ends=new Set();
    visit(box,k=>{
      const cell=cells.get(k);if(!cell)return;
      for(const mask of cell.masks)if(intersects(box,mask.box))masks.add(mask);
      for(const end of cell.ends)if(intersects(box,end.box))ends.add(end);
    });
    return {masks:[...masks],ends:[...ends]};
  }
  function groundHeight(x,z,base,localSources=sources,ends=cells.get(key(Math.floor(x/64),Math.floor(z/64)))?.ends){
    const raw=(px,pz)=>localSources.findLast(s=>contains(s.box,px,pz))?.heightAt(px,pz)??base(px,pz);
    let y=raw(x,z);
    if(ends)for(const end of ends){
      if(end.flushOpening)continue; // This apron was fitted to the fixed incoming street.
      const join=atEnd(end,x,z);
      if(!join)continue;
      const seam=raw(end.x-end.uz*join.s,end.z+end.ux*join.s);
      y+=join.weight*(join.height-seam);
    }
    return y;
  }
  return {registerStreetSite,registerStreetGround,ownsCNN:cnn=>ownedCNNs.has(cnn),
    preservesStreetSection:(tx,tz)=>fixedStreetTiles.has(key(tx,tz)),seal(){sealed=true;},local,
    get hasSites(){return ids.size>0;},
    get hasGround(){return sources.length>0;},
    near(box){
      let near=false;
      visit(box,k=>{if(cells.has(k))near=true;});
      return near;
    },
    sourcesFor:box=>sources.filter(s=>intersects(s.box,box)),
    groundHeight,
    owns(x,z,y){
      const cell=cells.get(key(Math.floor(x/64),Math.floor(z/64)));
      return !!cell&&ownsPoint(cell.masks,x,z,y);
    }};
}

// Return blending weight, transverse coordinate, and elevation at the seam.
export function atEnd(end,x,z){
  const dx=x-end.x,dz=z-end.z,t=dx*end.ux+dz*end.uz,s=dz*end.ux-dx*end.uz;
  if(t< -2||t>=20||Math.abs(s)>=end.half+10)return null;
  const weight=(1-Math.max(0,t)/20)*Math.min(1,(end.half+10-Math.abs(s))/4);
  const pos=Math.max(0,Math.min(2*end.n,end.n+s/end.half*end.n));
  const i=Math.min(2*end.n-1,Math.floor(pos));
  return {weight,s,height:end.profile[i]+(pos-i)*(end.profile[i+1]-end.profile[i])};
}
