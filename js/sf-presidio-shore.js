// SF Spin-off: EUC Thrills — © 2026 VibezZzCoder, MIT.
// Crissy Field's shore: the promenade as gravel with edges (photo 137), the
// post-and-cable dune fence with its beach openings, beach grass, benches and
// lamp standards, the marsh banks by the timber bridge (M1) and a few signs.
import {frame,box,column,shrub,lampStandard,FOLIAGE} from './sf-presidio-kit.js';
import {drawWalk,drape} from './sf-presidio-walks.js';
import {GRAVEL} from './sf-presidio-crossings.js';

function seeded(seed){let s=seed>>>0;return ()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};}
const LAMP=[1.9,1.5,.95,0];

// The earth sections of the promenade (the raised sections draw themselves).
export const EARTH=[[126,1728],[1803,1888],[2200,-34]];

export function drawPromenade(cellAt,route,points,fields,land,heightAt,light){
  const end=route.length;
  const vary=s=>{const k=Math.floor(s/4);return (k*2654435761>>>0)%5<2?0x8b7a5c:GRAVEL.body;};
  for(const [a,b] of EARTH){
    const to=b<0?end+b:b;
    // one call per cell-sized stretch, so each stretch lands in its own cell
    for(let s=a;s<to;s+=100){
      const e=Math.min(to,s+100);
      drawWalk(cellAt(s+50).eye,fields,land,heightAt,points,3,{...GRAVEL,body:vary,simple:light},{from:s,to:e,step:4});
    }
  }
}

// Benches face the water on the field side; lamp standards every ~110 m on
// the field side with a pool of light after dusk (Full).
export function furnishPromenade(city,cellAt,route,heightAt){
  const kit=city.SFWaterfrontKit,ride=city.RideGeometry;
  for(const stations of [[560,658,735],[832,942,1052],[1160,1262,1370],[1484,1580,1644]]){
    for(const s of stations){
      const b=cellAt(s).eye;
      const [ax,az]=route.at(s-2,5.2),[bx,bz]=route.at(s+2,5.2);
      const f=kit.edge({x:ax,z:az},{x:bx,z:bz});
      const [x,,z]=f.at(2,0);
      kit.bench(b,f,2,heightAt(x,z),0,ride);
      if(s===stations[1]){
        const [px,,pz]=f.at(-1,0),[qx,,qz]=f.at(-1,0,-3.5);
        lampStandard(b,null,px,pz,heightAt(px,pz),ride);
        kit.poolAt(qx,heightAt(qx,qz),qz,3.5);
      }
    }
  }
}

// Post-and-cable fence between the walk and the dunes. Stakes every 5.5 m;
// two sagging cables between them; at each beach access the fence stops with
// a pair of heavier posts and the sand path shows through. The cables are a
// thin body from the ground to the top cable (a wheel cannot ride under).
export function buildDuneFence(city,cellAt,route,heightAt,light){
  const ride=city.RideGeometry,water=city.Terrain.waterLevel,rnd=seeded(138);
  const openings=[300,660,1000,1250,1460];
  const out=[];
  for(const [start,end] of [[208,416],[558,777],[949,1180],[1320,1550]]){
    let last=null;
    for(let s=start;s<=end+1e-6;s+=5.5){
      const b=cellAt(s).eye;
      const [x,z]=route.at(s,-4.4),y=heightAt(x,z);
      const gap=openings.some(o=>Math.abs(s-o)<4);
      if(y<water+.5||gap){
        if(last&&gap)column(b,last[0],last[2],last[1]-.2,last[1]+1.05,.11,.1,6,0x7a6a55,ride);
        last=null;continue;
      }
      const p=[x,y,z];
      column(b,x,z,y-.15,y+.92,.075,.065,5,0x8b7860,ride);
      if(last){
        // the first post after an opening is a heavier one
        const L=Math.hypot(p[0]-last[0],p[2]-last[2]),ux=(p[0]-last[0])/L,uz=(p[2]-last[2])/L;
        for(const h of [.42,.78]){
          const n=4,pts=[];
          for(let k=0;k<=n;k++){const t=k/n,sag=.045*Math.sin(Math.PI*t);pts.push([last[0]+(p[0]-last[0])*t,last[1]+(p[1]-last[1])*t+h-sag,last[2]+(p[2]-last[2])*t]);}
          for(let k=1;k<=n;k++){
            const a=pts[k-1],c=pts[k],t=.016;
            b.twoSided([a[0],a[1]-t,a[2]],[c[0],c[1]-t,c[2]],[c[0],c[1]+t,c[2]],0x5e574c);
            b.twoSided([a[0],a[1]-t,a[2]],[c[0],c[1]+t,c[2]],[a[0],a[1]+t,a[2]],0x5e574c);
          }
        }
        const mx=(p[0]+last[0])/2,mz=(p[2]+last[2])/2,lo=Math.min(p[1],last[1])-.05,hi=Math.max(p[1],last[1])+.8;
        ride.addBox({x:mx,y:(lo+hi)/2,z:mz},{x:L/2,y:(hi-lo)/2,z:.03},Math.atan2(-uz,ux),{wheelSweep:true});
      }
      last=p;
      // beach grass tufts behind the fence
      for(let j=0;j<3;j++){
        const [cx,cz]=route.at(s+5.5*rnd(),-6.5-12*rnd()),cy=heightAt(cx,cz);
        if(cy<water+.8)continue;
        grassTuft(b,cx,cz,cy,rnd,.5+.4*rnd(),rnd()<.5?0x9a9563:0x7b8052);
      }
    }
  }
  return out;
}

function grassTuft(b,x,z,y,rnd,h,tint){
  for(let k=0;k<5;k++){
    const a=rnd()*Math.PI*2,dx=Math.cos(a),dz=Math.sin(a);
    b.twoSided([x-.08*dz,y-.03,z+.08*dx],[x+.08*dz,y-.03,z-.08*dx],[x+.32*dx,y+h*(.7+.3*rnd()),z+.32*dz],k%2?tint:0x8a8758,FOLIAGE);
  }
}

// Crissy Marsh (M1): at the timber bridge the inlet has wet mud at the water,
// a sandy bank above it, pickleweed and salt grass on the flat, coyote brush
// on the drier rise. All drawn on the shelf's own facets; brush is solid.
export function buildMarshBanks(city,cell,route,fields,land,heightAt){
  const water=city.Terrain.waterLevel,b=cell.eye,rnd=seeded(1688),ride=city.RideGeometry;
  // Mud and sand: whole four-metre ground cells (two triangles each, exactly
  // on the ridden facets) where the bank lies within 0.8 m of the water.
  const near=(x,z)=>{
    let best=Infinity;
    for(let s=1680;s<=1850;s+=10){const [px,pz]=route.at(s,0);best=Math.min(best,Math.hypot(x-px,z-pz));}
    return best;
  };
  for(const f of fields){
    if(f.x0+64<-4700||f.x0>-4460)continue;
    for(let j=0;j<f.nz-1;j++)for(let i=0;i<f.nx-1;i++){
      const x=f.x0+4*i,z=f.z0+4*j;
      if(near(x+2,z+2)>30)continue;
      const k=j*f.nx+i,h=[f.h[k],f.h[k+1],f.h[k+f.nx],f.h[k+f.nx+1]],lo=Math.min(...h)-water,hi=Math.max(...h)-water;
      if(hi<.02||lo>.8)continue;
      const tint=hi<.4?(rnd()<.5?0x51493c:0x585042):(rnd()<.5?0x8c7d5e:0x837455);
      const A=[x,h[0]+.008,z],B=[x+4,h[1]+.008,z],C=[x,h[2]+.008,z+4],D=[x+4,h[3]+.008,z+4];
      b.triangle(A,C,B,tint);b.triangle(D,B,C,tint);
    }
  }
  // Pickleweed mats and salt-grass tufts on the flat above the mud; coyote
  // brush on the drier rise (solid).
  for(let s=1690;s<1845;s+=3.4){
    for(const side of [-1,1]){
      for(let off=4.2;off<27;off+=3.4){
        const [x,z]=route.at(s+rnd()*1.4,side*(off+rnd()*.9)),y=heightAt(x,z),above=y-water;
        if(above>=.45&&above<1.7&&rnd()<.7){
          if(rnd()<.5)mat(b,x,z,heightAt,rnd);else grassTuft(b,x,z,y,rnd,.35+.25*rnd(),0x8e8a58);
        }
        // coyote brush only on the drier rise round the flat (M1), never on it
        if(above>=3&&off>6&&rnd()<.1)shrub(b,x,z,y,.9+.6*rnd(),.7+.5*rnd(),Math.floor(s*10+off),0x56693a,ride);
      }
    }
  }
}
function mat(b,x,z,heightAt,rnd){
  const n=7,r=.5+.35*rnd(),c=[x,heightAt(x,z)+.13+.06*rnd(),z];
  const ring=Array.from({length:n},(_,i)=>{const a=i*2*Math.PI/n,rr=r*(.75+.4*rnd());const px=x+rr*Math.cos(a),pz=z+rr*Math.sin(a);return [px,heightAt(px,pz)+.01,pz];});
  for(let i=0;i<n;i++)b.triangle(ring[(i+1)%n],ring[i],c,i%2?0x7a6a45:0x6f7448,FOLIAGE);
}

// Interpretive signs: a dark brown panel on two posts, angled to the walk.
export function sign(city,b,x,z,y,heading){
  const f=frame(x,z,heading),ride=city.RideGeometry;
  for(const u of [-.55,.55])box(b,f,u-.05,u+.05,y,y+1.05,-.05,.05,0x4d4134,ride);
  const p=(u,yy,v)=>f.at(u,yy,v);
  b.quad(p(-.7,y+1.25,-.02),p(.7,y+1.25,-.02),p(.7,y+.55,-.08),p(-.7,y+.55,-.08),0x5b4a3a);
  b.quad(p(-.62,y+1.19,-.026),p(.62,y+1.19,-.026),p(.62,y+.6,-.083),p(-.62,y+.6,-.083),0xcfc4a6);
  b.quad(p(-.55,y+1.12,-.06),p(.2,y+1.12,-.06),p(.2,y+1.04,-.085),p(-.55,y+1.04,-.085),0x3e4a3a);
  b.quad(p(-.7,y+.55,.04),p(.7,y+.55,.04),p(.7,y+1.25,-.02),p(-.7,y+1.25,-.02),0x4d4134);
}
