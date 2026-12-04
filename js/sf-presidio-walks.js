// SF Spin-off: EUC Thrills — © 2026 VibezZzCoder, MIT.
// Paths as geometry with an edge. Each walk is the ground's own triangles
// clipped to the walk outline and lifted LIFT metres, so the drawn walk lies
// on the surface the wheel rides (the sampler keeps riding the ground). Bands
// across the walk get their own colour: a darker compacted edge, a lighter
// loose verge, the worn centre. Ends meeting a sidewalk ramp up to its top
// over its ramp (rampLengths); only that ramp is registered as support.
import {measureWalk} from './sf-presidio-crossings.js';

export const LIFT=.004, RAMP=9, APRON=1, FLARE=.5;
// Phone world (no street layer): a walk that reaches a street ends in a landing,
// a paved apron APRON metres long that flares FLARE metres each side, lying in one
// plane: the walk end's own crossfall (held to 2.5%) and the native ground's fall
// over the apron (held to 6%). The shelf is banked into that plane round it
// (bankLanding), so the apron meets the ground flush all round and the paving is
// not warped to the ground.
export function landingPlane(points,half,ground,e){
  const route=measureWalk(points),L=route.length,s0=e?L:0,[x0,z0]=route.at(s0),[xi,zi]=route.at(e?L-.5:.5);
  const ul=Math.hypot(x0-xi,z0-zi),ux=(x0-xi)/ul,uz=(z0-zi)/ul,[ax,az]=route.at(s0,1),nx=ax-x0,nz=az-z0;
  const ks=[],ys=[];for(let k=-half;k<=half+1e-9;k+=.25){ks.push(k);ys.push(ground(x0+nx*k,z0+nz*k));}
  const mk=ks.reduce((a,b)=>a+b,0)/ks.length,my=ys.reduce((a,b)=>a+b,0)/ks.length;
  let sxy=0,sxx=0;ks.forEach((k,i)=>{sxy+=(k-mk)*(ys[i]-my);sxx+=(k-mk)**2;});
  const m=Math.max(-.025,Math.min(.025,sxy/sxx)),c=my-m*mk;
  const g=Math.max(-.06,Math.min(.06,(ground(x0+ux*APRON,z0+uz*APRON)-c)/APRON));
  const frame=(x,z)=>{const dx=x-x0,dz=z-z0;return [dx*nx+dz*nz,dx*ux+dz*uz];};
  return {x0,z0,ux,uz,nx,nz,half,frame,at:(x,z)=>{const [k,d]=frame(x,z);return c+m*k+g*d;}};
}
// Set every shelf vertex of a four-metre cell that the landing (and the last
// metre of walk before it, out to 0.2 m round) reaches onto the landing's plane.
// Returns how many sample points of that zone lie outside the shelf (0: fully banked).
export function bankLanding(fields,plane){
  const inZone=(x,z)=>{const [k,d]=plane.frame(x,z);return d>=-1.2&&d<=APRON+.2&&Math.abs(k)<=plane.half+FLARE+.2;};
  const r=plane.half+FLARE+APRON+2;let outside=0;
  const cells=new Set();
  for(let x=plane.x0-r;x<=plane.x0+r;x+=.5)for(let z=plane.z0-r;z<=plane.z0+r;z+=.5){
    if(!inZone(x,z))continue;
    const f=fields.find(f=>x>=f.x0&&x<=f.x0+4*(f.nx-1)&&z>=f.z0&&z<=f.z0+4*(f.nz-1));
    if(!f){outside++;continue;}
    cells.add(`${Math.floor(x/4)*4},${Math.floor(z/4)*4}`);
  }
  for(const key of cells){
    const [cx,cz]=key.split(',').map(Number);
    for(const [vx,vz] of [[cx,cz],[cx+4,cz],[cx,cz+4],[cx+4,cz+4]])for(const f of fields){
      const i=(vx-f.x0)/4,j=(vz-f.z0)/4;
      if(Number.isInteger(i)&&Number.isInteger(j)&&i>=0&&j>=0&&i<f.nx&&j<f.nz)f.h[j*f.nx+i]=plane.at(vx,vz);
    }
  }
  return outside;
}
// A street-end ramp runs at least RAMP metres and on until the walk's own ground
// is within 2.6% across for 3 m (a walk meeting its street at an angle runs over
// cells the street's sidewalk also uses, whose ground keeps its native shape), at
// most 20 m. One rule for the game, the tests and the census.
export function rampLengths(points,half,ground,ends){
  // (the steepest crossfall between neighbouring samples 0.25 m apart)
  const route=measureWalk(points),L=route.length,slope=s=>{
    let worst=0,prev=null;
    for(let k=-half;k<=half+1e-9;k+=.25){const [x,z]=route.at(s,k),y=ground(x,z);if(prev!==null)worst=Math.max(worst,Math.abs(y-prev)/.25);prev=y;}
    return worst;
  };
  return ends.map((flag,e)=>{
    if(!flag)return 0;
    for(let d=RAMP;d<=20;d+=.5){
      let ok=true;for(let t=0;t<=3+1e-9&&ok;t+=.25){const s=e?L-d-t:d+t;if(s<0||s>L||slope(s)>.026)ok=false;}
      if(ok)return d;
    }
    return 20;
  });
}

// Ground facets covering a box: per native 8 m cell, the patch tile's 4 m
// facets where a tile covers the cell (tile edges lie on native grid lines),
// else the native cell's own two triangles.
function facets(fields,land,x0,z0,x1,z1,out){
  out.length=0;
  const H=land.heights??land.h,w=land.w??land.nx,s=land.step;
  const i0=Math.floor((x0-land.x0)/s),i1=Math.floor((x1-land.x0)/s),j0=Math.floor((z0-land.z0)/s),j1=Math.floor((z1-land.z0)/s);
  for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
    const cx=land.x0+i*s,cz=land.z0+j*s;
    const f=fields.find(f=>cx>=f.x0-1e-6&&cx+s<=f.x0+f.step*(f.nx-1)+1e-6&&cz>=f.z0-1e-6&&cz+s<=f.z0+f.step*(f.nz-1)+1e-6);
    if(f)collect(f.x0,f.z0,f.step,f.nx,f.nz,f.h,Math.max(x0,cx),Math.max(z0,cz),Math.min(x1,cx+s-1e-6),Math.min(z1,cz+s-1e-6),out);
    else collect(land.x0,land.z0,s,w,Infinity,H,cx,cz,cx,cz,out);
  }
  return out;
}
function collect(gx,gz,step,w,nz,H,x0,z0,x1,z1,out){
  const i0=Math.floor((x0-gx)/step),i1=Math.min(w-2,Math.floor((x1-gx)/step));
  const j0=Math.floor((z0-gz)/step),j1=Math.min(nz-2,Math.floor((z1-gz)/step));
  for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
    const k=j*w+i,ax=gx+i*step,az=gz+j*step;
    const a=[ax,H[k],az],b=[ax+step,H[k+1],az],c=[ax,H[k+w],az+step],d=[ax+step,H[k+w+1],az+step];
    out.push([a,b,c],[d,c,b]);
  }
}
function clipHalf(poly,ax,az,bx,bz){
  // keep the left side of a->b (counter-clockwise triangle interior)
  const out=[],side=p=>(bx-ax)*(p[1]-az)-(bz-az)*(p[0]-ax);
  for(let i=0;i<poly.length;i++){
    const p=poly[i],q=poly[(i+1)%poly.length],sp=side(p),sq=side(q);
    if(sp>=0)out.push(p);
    if((sp<0)!==(sq<0)){const t=sp/(sp-sq);out.push([p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t]);}
  }
  return out;
}
function planeY([a,b,c],x,z){
  const ex=b[0]-a[0],ez=b[2]-a[2],fx=c[0]-a[0],fz=c[2]-a[2],det=ex*fz-ez*fx;
  const u=((x-a[0])*fz-(z-a[2])*fx)/det,v=(ex*(z-a[2])-ez*(x-a[0]))/det;
  return a[1]+(b[1]-a[1])*u+(c[1]-a[1])*v;
}

// Draw the convex quad q (four [x,z] corners) onto the ground facets.
export function drape(batch,fields,land,heightAt,quad,tint,lift=LIFT,scratch=[]){
  const xs=quad.map(p=>p[0]),zs=quad.map(p=>p[1]);
  const tris=facets(fields,land,Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs),scratch);
  if(!tris){
    const p=quad.map(([x,z])=>[x,heightAt(x,z)+lift,z]);
    batch.quad(p[0],p[3],p[2],p[1],tint);return;
  }
  // Quad corners come counter-clockwise seen from above with x east, z south
  // when the caller walks left->right; normalise to the triangle winding.
  let poly=quad;
  const area=poly.reduce((s,p,i)=>{const q=poly[(i+1)%poly.length];return s+p[0]*q[1]-q[0]*p[1];},0);
  if(area<0)poly=[...poly].reverse();
  for(const t of tris){
    // facet corners a,b,c in xz; make counter-clockwise in the same sense
    let [a,b,c]=t;
    if((b[0]-a[0])*(c[2]-a[2])-(b[2]-a[2])*(c[0]-a[0])<0)[b,c]=[c,b];
    let piece=poly;
    for(const [p,q] of [[a,b],[b,c],[c,a]]){piece=clipHalf(piece,p[0],p[2],q[0],q[2]);if(piece.length<3)break;}
    if(piece.length<3)continue;
    const pts=piece.map(([x,z])=>[x,planeY(t,x,z)+lift,z]);
    // Up-facing: the clipped polygon is counter-clockwise in (x,z), which is
    // clockwise seen from +y; emit reversed so normals point up.
    for(let i=1;i+1<pts.length;i++)batch.triangle(pts[0],pts[i+1],pts[i],tint);
  }
}

// Bands across a walk of half width `half`, outside in: [from, to, colour].
export function bands(half,palette){
  const {edge,verge,body,centre}=palette;
  const e=Math.min(.22,half*.12),v=Math.min(.5,half*.2);
  if(palette.simple)return [[-half,-half+e,edge],[-half+e,half-e,body],[half-e,half,edge]];
  return [[-half,-half+e,edge],[-half+e,-half+e+v,verge],[-half+e+v,-half*.28,body],[-half*.28,half*.28,centre],
    [half*.28,half-e-v,body],[half-e-v,half-e,verge],[half-e,half,edge]];
}

// A walk along `points` (x,z polyline): stations at every vertex and at most
// `step` metres apart, mitred corners shared by both legs.
export function drawWalk(batch,fields,land,heightAt,points,half,palette,{from=0,to=Infinity,step=4,ends=[null,null],ride=null,seamCrossfall=Infinity,ground=heightAt,sidewalk=null,landings=null}={}){
  const route=measureWalk(points),end=Math.min(to,route.length);
  const RL=rampLengths(points,half,ground,ends.map(Boolean));
  const ticks=new Set([from,end,...route.line.map(p=>p.s).filter(s=>s>from&&s<end)]);
  for(let s=from+step;s<end;s+=step)ticks.add(s);
  // Ramp rows: at the end, 0.25 m, every 0.5 m to 2 m, then every metre. On a
  // sidewalk (Full) the ramp laps OVER 0.15 m onto it; on bare ground (phone
  // world) it carries on BEYOND the walk end and meets the ground there.
  const bare=Number.isFinite(seamCrossfall),OVER=bare?APRON:(sidewalk?0:.15);
  for(const [k,rampTop] of ends.entries())if(rampTop){
    const at=k?end:from;for(let d=.5;d<=RL[k]+1e-9;d+=d<2-1e-9?.5:1)ticks.add(k?at-d:at+d);
    ticks.add(k?at-RL[k]:at+RL[k]);
    ticks.add(k?at-.25:at+.25);if(OVER)ticks.add(k?at+OVER:at-OVER);
    if(!bare)ticks.add(k?at-.1:at+.1); // the sidewalk's back edge can rise steeply
  }
  const stations=[...ticks].filter(s=>s>=from-(ends[0]?OVER+.001:0)&&s<=end+(ends[1]?OVER+.001:0)).sort((a,b)=>a-b);
  const profile=bands(half,palette),scratch=[];
  const ramps=[];
  for(let i=1;i<stations.length;i++){
    const s0=stations[i-1],s1=stations[i];
    const rampAt=s=>{
      for(const [k,top] of ends.entries()){
        if(!top)continue;const d=k?end-s:s-from;
        if(d<RL[k]-1e-6)return {k,top,t:1-d/RL[k]};
      }
      return null;
    };
    const r0=rampAt(s0),r1=rampAt(s1);
    if(r0||r1){ramps.push([s0,s1]);continue;}
    for(const [a,b,tint] of profile){
      const q=[route.at(s0,a),route.at(s1,a),route.at(s1,b),route.at(s0,b)];
      drape(batch,fields,land,heightAt,q,typeof tint==='function'?tint(s0):tint,LIFT,scratch);
    }
  }
  // Ramps: the last RL metres of a walk that meets a street. Registered as
  // support; sides drawn down to the ground. Every row is one straight line
  // across the whole width (edge to edge, outer bands included), its crossfall
  // held to CROSS: the least-squares line of that row's own ground, plus an
  // offset that is the sidewalk top's at the end and runs out to nothing where
  // the ramp leaves the walk, plus a lift that keeps the ground below the row.
  const surface=[];
  const edges=[...profile.map(p=>p[0]),half];
  const bandOf=k=>profile.find(([a,b])=>k>=a-1e-9&&k<=b+1e-9)??profile[0];
  const dir=e=>{const p=e?route.at(end-.5):route.at(from+.5),q=route.at(e?end:from);
    const L=Math.hypot(q[0]-p[0],q[1]-p[1]);return [(q[0]-p[0])/L,(q[1]-p[1])/L];};
  const at=(e,s,k)=>{const d=e?s-end:from-s;if(d<=0)return route.at(s,k);const [ux,uz]=dir(e),[x,z]=route.at(e?end:from,k);return [x+ux*d,z+uz*d];};
  // a point d metres in from the end (negative: past it), k across
  const P=(e,d,k)=>at(e,e?end-d:from+d,k);
  const CROSS=.025,D0=0,STEP=.05;
  const fit=(ys)=>{ // least squares over the band edges, crossfall clamped
    const n=edges.length,mk=edges.reduce((a,k)=>a+k,0)/n,my=ys.reduce((a,y)=>a+y,0)/n;
    let sxy=0,sxx=0;edges.forEach((k,j)=>{sxy+=(k-mk)*(ys[j]-my);sxx+=(k-mk)**2;});
    const m=Math.max(-CROSS,Math.min(CROSS,sxx?sxy/sxx:0));return [my-m*mk,m];
  };
  const liftOf=d=>LIFT*Math.min(1,Math.max(0,d)/.5);
  // `ground`: what the wheel meets there (on Full the street layer raises the
  // ground behind a sidewalk by its own lift)
  const groundFit=(e,d)=>fit(edges.map(k=>{const [x,z]=P(e,d,k);return ground(x,z)+liftOf(d);}));
  // Seam: the sidewalk top (never below the ground) at the back of the sidewalk.
  const seamRow=ends.map((top,e)=>top&&fit(edges.map(k=>{const [x,z]=P(e,0,k);return Math.max(ground(x,z),top(x,z,k));})));
  const lines=ends.map((top,e)=>{
    if(!top)return null;const g0=groundFit(e,0),dc=seamRow[e][0]-g0[0],dm=seamRow[e][1]-g0[1],out=[];
    for(let d=D0;d<=RL[e]+1e-6;d+=STEP){
      if(!bare&&d<=1e-9){out.push(seamRow[e]);continue;}
      const [c,m]=groundFit(e,d),w=Math.max(0,Math.min(1,1-d/RL[e]));
      out.push([c+dc*w,Math.max(-CROSS,Math.min(CROSS,m+dm*w))]);
    }
    return out;
  });
  const lineAt=(e,d)=>{const f=(Math.max(D0,Math.min(RL[e],d))-D0)/STEP,i=Math.min(lines[e].length-2,Math.floor(f)),t=f-i,[a,b]=[lines[e][i],lines[e][i+1]];
    return [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];};
  // Lift: what keeps the ground below the line across the whole width, every
  // 0.25 m, spread so that it changes by at most SPREAD per metre (the ramp's
  // grade along changes by no more than that), zero where the ramp leaves the
  // walk, and held within 1 cm of the sidewalk or the ground at the end row.
  const SPREAD=.03,MARGIN=.004;
  // (within 0.3 m of the end, the sidewalk where it reaches into the walk)
  const need=ends.map((top,e)=>{
    if(!top)return null;const out=[];
    for(let d=D0;d<=RL[e]+1e-6;d+=STEP){
      const [c,m]=lineAt(e,d);let p=0;
      for(let k=-half;k<=half+1e-6;k+=.1){const [x,z]=P(e,d,k),g=d<=.3?Math.max(ground(x,z),sidewalk?sidewalk(x,z):top(x,z,k)):ground(x,z);p=Math.max(p,g+liftOf(d)-(c+m*k));}
      // (4 mm for a fold of the ground between samples)
      out.push([d,p>-MARGIN?p+MARGIN:0]);
    }
    return out;
  });
  const liftPoint=(e,d)=>{let L=0;for(const [di,p] of need[e])L=Math.max(L,p-SPREAD*Math.abs(d-di));return L;};
  // a row stands for the ramp half a row spacing either side of it
  const liftAt=(e,d)=>{
    let L=0;for(let o=-.5;o<=.5+1e-9;o+=.25)L=Math.max(L,liftPoint(e,Math.max(D0,Math.min(RL[e],d+o))));
    L=Math.min(L,SPREAD*(RL[e]-d));
    const fromEnd=d-D0;if(fromEnd<.5)L=Math.min(L,.01+.1*fromEnd);
    return L;
  };
  for(const [s0,s1] of ramps){
    const row=s=>{
      for(const [e,seam] of seamRow.entries()){
        if(!seam)continue;const d=e?end-s:s-from;
        if(d>RL[e]+1e-6||d<-OVER-1e-6)continue;
        // where the ramp leaves the walk it takes the walk's own heights
        if(d>RL[e]-1e-6)return edges.map(k=>{const [x,z]=route.at(s,k);return [x,heightAt(x,z)+LIFT,z];});
        // phone world, past the walk end: the landing, flaring, in its plane
        if(bare&&d<0&&landings?.[e])return edges.map(k=>{const [x,z]=at(e,s,k*(half+FLARE*(-d)/OVER)/half);return [x,landings[e].at(x,z)+LIFT,z];});
        const dd=Math.max(D0,d),[c,m]=lineAt(e,dd),poke=liftAt(e,dd);
        return edges.map(k=>{const [x,z]=at(e,s,k);return [x,c+m*k+poke,z];});
      }
      return edges.map(k=>{const [x,z]=route.at(s,k);return [x,heightAt(x,z)+LIFT,z];});
    };
    const A=row(s0),B=row(s1);
    // The walk is drawn LIFT above the ground it is ridden on; the ridden ramp
    // starts on that ground and takes up the lift over its first metre.
    const ridden=(P,s)=>{let best=Infinity,w=1;
      for(const [e,seam] of seamRow.entries()){if(!seam)continue;const d=e?end-s:s-from;if(d<best){best=d;w=Math.max(0,Math.min(1,d-(RL[e]-1)));}}
      return P.map(([x,y,z])=>[x,y-LIFT*w,z]);};
    const As=ridden(A,s0),Bs=ridden(B,s1);
    for(let j=0;j<edges.length-1;j++){
      const tint=bandOf((edges[j]+edges[j+1])/2)[2],c=typeof tint==='function'?tint(s0):tint;
      batch.quad(A[j],A[j+1],B[j+1],B[j],c);
      surface.push(...As[j],...Bs[j+1],...Bs[j],...As[j],...As[j+1],...Bs[j+1]);
    }
    for(const j of [0,edges.length-1]){
      const p=A[j],q=B[j],gp=heightAt(p[0],p[2])-.02,gq=heightAt(q[0],q[2])-.02;
      if(Math.max(p[1]-gp,q[1]-gq)<.03)continue;
      const lowP=[p[0],gp,p[2]],lowQ=[q[0],gq,q[2]];
      if(j===0)batch.quad(p,lowP,lowQ,q,palette.edge);else batch.quad(q,lowQ,lowP,p,palette.edge);
    }
  }
  // Full laps: each column of the end row runs on to where that column meets the
  // street's sidewalk (whose back edge can lie further out at one side of an
  // oblique walk), runs 0.4 m onto it (keeping the last rise gentle) and ends at
  // the sidewalk's own top: no strip of bare ground is left between walk and
  // sidewalk anywhere across the width. Rows every 0.1 m at most; a point over
  // sidewalk never lies below it (it can rise between two rows). A side standing
  // above the ground beside it gets a face and a solid outside the walk's width.
  if(!bare&&sidewalk)for(const [e,seam] of seamRow.entries()){
    if(!seam)continue;
    const [c,m]=lineAt(e,0),L0=liftAt(e,0);
    const cols=edges.map(k=>{
      let o=null;for(let d=0;d<=3+1e-9;d+=.02){const [x,z]=P(e,-d,k);if(Number.isFinite(sidewalk(x,z))){o=d;break;}}
      const len=o===null?.15:Math.min(3.4,o+.4),[ox,oz]=P(e,-len,k),top=sidewalk(ox,oz),y0=c+m*k+L0;
      return {k,len,y0,y1:Number.isFinite(top)?top:y0};
    });
    const N=Math.max(1,Math.ceil(Math.max(...cols.map(c=>c.len))/.1));
    const rowAt=t=>cols.map(({k,len,y0,y1})=>{const [x,z]=P(e,-len*t,k),sw=t>0?sidewalk(x,z):-Infinity;return [x,Math.max(y0+(y1-y0)*t,sw),z];});
    const rows=Array.from({length:N+1},(_,i)=>rowAt(i/N));
    for(let i=0;i<N;i++){
      const [A,B]=e?[rows[i],rows[i+1]]:[rows[i+1],rows[i]];
      for(let j=0;j<edges.length-1;j++){
        const tint=bandOf((edges[j]+edges[j+1])/2)[2],col=typeof tint==='function'?tint(e?end:from):tint;
        batch.quad(A[j],A[j+1],B[j+1],B[j],col);
        surface.push(...A[j],...B[j+1],...B[j],...A[j],...A[j+1],...B[j+1]);
      }
    }
    const I=rows[0],O=rows[N],[A,B]=e?[I,O]:[O,I];
    for(const j of [0,edges.length-1]){
      const p=A[j],q=B[j],gp=heightAt(p[0],p[2])-.02,gq=heightAt(q[0],q[2])-.02,h=Math.max(p[1]-gp,q[1]-gq);
      if(h<.03)continue;
      const lowP=[p[0],gp,p[2]],lowQ=[q[0],gq,q[2]];
      if(j===0)batch.quad(p,lowP,lowQ,q,palette.edge);else batch.quad(q,lowQ,lowP,p,palette.edge);
      if(h>.05&&ride?.addBox){
        const dx=q[0]-p[0],dz=q[2]-p[2],len=Math.hypot(dx,dz),top=Math.max(p[1],q[1]),bottom=Math.min(gp,gq);
        // just outside the walk's width: shifted outward by its own half thickness
        const other=I[j?0:edges.length-1],ox=I[j][0]-other[0],oz=I[j][2]-other[2],ol=Math.hypot(ox,oz)||1;
        if(len>.05)ride.addBox({x:(p[0]+q[0])/2+ox/ol*.03,y:(top+bottom)/2,z:(p[2]+q[2])/2+oz/ol*.03},{x:len/2,y:(top-bottom)/2,z:.03},Math.atan2(-dz,dx));
      }
    }
  }
  if(surface.length)ride?.addTriangles(new Float32Array(surface),null,'pavement',{layered:true});
  return route;
}
