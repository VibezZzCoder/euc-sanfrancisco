// MIT © 2026 VibezZzCoder. Full regional scenery must yield to these authored surfaces.
import { height, inside, roundLine, routes, terrace } from './sf-twin-peaks-field.js';

import { parking, structures } from './sf-twin-peaks-compound.js';

function bounds(points){
  const xs=points.map(p=>p[0]),zs=points.map(p=>p[1]);
  return [Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs)];
}
const overlaps=(a,b)=>a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1];
const cross=(x,z,u,v)=>x*v-z*u;

// Parameter on a→b at each crossing, including endpoints of collinear overlaps.
function crossings(a,b,ring){
  const out=[],dx=b[0]-a[0],dz=b[1]-a[1],squared=dx*dx+dz*dz;
  if(!squared)return out;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const p=ring[j],q=ring[i],sx=q[0]-p[0],sz=q[1]-p[1],x=p[0]-a[0],z=p[1]-a[1];
    const den=cross(dx,dz,sx,sz);
    if(Math.abs(den)<1e-10){
      if(Math.abs(cross(x,z,dx,dz))>1e-8)continue;
      const t=(x*dx+z*dz)/squared,u=t+(sx*dx+sz*dz)/squared;
      if(Math.max(t,u)>=0&&Math.min(t,u)<=1)out.push(Math.max(0,Math.min(t,u)),Math.min(1,Math.max(t,u)));
    }else{
      const t=cross(x,z,sx,sz)/den,u=cross(x,z,dx,dz)/den;
      if(t>=0&&t<=1&&u>=0&&u<=1)out.push(t);
    }
  }
  return out;
}

export function createTwinPeaksOwnership(){
  const polygons=[];
  const add=ring=>polygons.push({ring,box:bounds(ring)});
  parking.forEach(add);
  function strip(points,width){
    const left=[],right=[];
    for(let i=0;i<points.length;i++){
      const a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)];
      const dx=b[0]-a[0],dz=b[1]-a[1],k=.5*width/Math.hypot(dx,dz),[x,z]=points[i];
      left.push([x-dz*k,z+dx*k]);right.push([x+dz*k,z-dx*k]);
      if(i)add([left[i-1],left[i],right[i],right[i-1]]);
    }
  }
  strip(terrace,7.8);
  for(const [,width,points] of routes)strip(roundLine(points),width);
  const extent=bounds(polygons.flatMap(p=>p.ring));
  const replacements=structures.map(ring=>({ring,box:bounds(ring)}));
  function intersects(ring,areas){
    const box=bounds(ring);
    if(!overlaps(box,extent))return false;
    return areas.some(p=>overlaps(box,p.box)&&(inside(p.ring,...ring[0])||inside(ring,...p.ring[0])||
      ring.some((b,i)=>crossings(ring[(i+ring.length-1)%ring.length],b,p.ring).length>0)));
  }
  const footprint=ring=>intersects(ring,polygons)||intersects(ring,replacements);
  return {
    registerStreets(registry,field){
      const ends=routes.filter(([name])=>name.endsWith(' approach')).map(([name,width,line])=>{
        const points=roundLine(line),north=name==='north approach';
        const [x,z]=north?points[0]:points.at(-1),next=north?points[1]:points.at(-2);
        return {x,z,width,heading:Math.atan2(x-next[0],z-next[1])};
      });
      registry.registerStreetSite({id:'twin-peaks',polygons:polygons.map(p=>p.ring),
        ends,replacesCNNs:[3996000],heightAt:(x,z)=>height(field,x,z)});
    },
    // ring: actual ordered [worldX,worldZ] footprint when available. The box is the
    // current renderer's exact footprint; never substitute its centre for a polygon.
    footprint,
    nearChord(ax,az,bx,bz){
      return Math.max(ax,bx)>=extent[0]&&Math.max(az,bz)>=extent[1]&&Math.min(ax,bx)<=extent[2]&&Math.min(az,bz)<=extent[3];
    },
    building(x,z,w,d,angle){
      const r=.5*Math.hypot(w,d);
      if(x+r<extent[0]||z+r<extent[1]||x-r>extent[2]||z-r>extent[3])return false;
      const c=Math.cos(angle),s=Math.sin(angle);
      return footprint([[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]].map(([u,v])=>
        [x+w*u*c+d*v*s,z-w*u*s+d*v*c]));
    },
    paint(ax,az,dx,dz,start,end){
      const a=[ax+dx*start,az+dz*start],b=[ax+dx*end,az+dz*end],box=bounds([a,b]);
      if(!overlaps(box,extent))return [[start,end]];
      const local=polygons.filter(p=>overlaps(box,p.box)),cuts=[0,1];
      for(const p of local)cuts.push(...crossings(a,b,p.ring));
      cuts.sort((u,v)=>u-v);
      const keep=[];
      for(let i=1;i<cuts.length;i++){
        const lo=start+cuts[i-1]*(end-start),hi=start+cuts[i]*(end-start),mid=.5*(lo+hi);
        if(hi-lo>1e-7&&!local.some(p=>inside(p.ring,ax+dx*mid,az+dz*mid)))keep.push([lo,hi]);
      }
      return keep;
    }
  };
}
