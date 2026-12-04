// SF Spin-off: EUC Thrills — © 2026 VibezZzCoder, MIT.
// The Main Post: five Montgomery Street barracks (photo 138), the Main Parade
// with its Anza palm row (photo 147), the walks between them, flagpole and
// cannon, and the Funston Avenue houses and Officers' Club behind.
import {frame,box,column,palm,shrub,lampStandard} from './sf-presidio-kit.js';
import {drawWalk,landingPlane,bankLanding} from './sf-presidio-walks.js';
import {barracks,BARRACKS_YAW,PORCH_FRONT,WALK_U,STAIR_V,postPaths,ANZA_EDGE} from './sf-presidio-paths.js';

const BRICK=0xb65e3e,BRICK_DARK=0x9a4b33,TRIM=0xe9e2d0,ROOF=0x7f3a2d,ROOF_DARK=0x6c3127,GLASS=0x4b575d,DOOR=0x6a4a33;
const FLOOR=0x8f8c84,BASE=0x7f8a8e,CONCRETE={edge:0x6a6761,verge:0xa29e94,body:0x9b978d,centre:0x948f86};
// Two or three warm tones for the minority of lit rooms after dusk.
const LIT=[[.95,.66,.36,0],[.86,.8,.62,0],[.62,.42,.22,0]];
const PORCH_LAMP=[1.6,1.25,.8,0];

function seeded(seed){let s=seed>>>0;return ()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};}

// A sash window on a wall plane (frame f, wall at u = face, outward sign `out`).
// Bottom sill y0, height h, width w, centred at v. Lit windows glow at night.
function windowOn(b,f,face,out,v,y0,w,h,lit){
  const p=(du,y,dv)=>f.at(face+out*du,y,v+dv);
  const quad=(du,y0q,y1q,hw,tint,glow)=>{
    const a=p(du,y0q,-hw),c=p(du,y1q,hw),A=p(du,y0q,hw),C=p(du,y1q,-hw);
    if(out>0)b.quad(A,a,C,c,tint,glow);else b.quad(a,A,c,C,tint,glow);
  };
  quad(.03,y0-.08,y0+h+.1,w/2+.1,TRIM);
  quad(.045,y0,y0+h,w/2-.02,GLASS,lit);
  quad(.05,y0+h*.48,y0+h*.48+.06,w/2-.02,TRIM);
  // A shallow segmental head over the frame: the arched brick of photo 138.
  const top=y0+h+.1;
  b.triangle(...(out>0?[p(.031,top,w/2+.1),p(.031,top,-w/2-.1),p(.031,top+.22,0)]:[p(.031,top,-w/2-.1),p(.031,top,w/2+.1),p(.031,top+.22,0)]),BRICK_DARK);
}
function windowAcross(b,f,face,out,u,y0,w,h,lit){
  // A window on an end wall (v = face), centred at u.
  const p=(dv,y,du)=>f.at(u+du,y,face+out*dv);
  const quad=(dv,y0q,y1q,hw,tint,glow)=>{
    const a=p(dv,y0q,-hw),c=p(dv,y1q,hw),A=p(dv,y0q,hw),C=p(dv,y1q,-hw);
    if(out>0)b.quad(a,A,c,C,tint,glow);else b.quad(A,a,C,c,tint,glow);
  };
  quad(.03,y0-.08,y0+h+.1,w/2+.1,TRIM);
  quad(.045,y0,y0+h,w/2-.02,GLASS,lit);
  quad(.05,y0+h*.48,y0+h*.48+.06,w/2-.02,TRIM);
}

function hippedRoof(b,f,u0,u1,v0,v1,y,rise,ridgeInset,tint,under=TRIM){
  if(!b)return;
  const a=f.at(u0,y,v0),bb=f.at(u1,y,v0),c=f.at(u1,y,v1),d=f.at(u0,y,v1);
  const mid=(u0+u1)/2,lo=f.at(mid,y+rise,v0+ridgeInset),hi=f.at(mid,y+rise,v1-ridgeInset);
  b.triangle(a,lo,bb,tint);b.quad(bb,lo,hi,c,tint);b.triangle(c,hi,d,tint);b.quad(d,hi,lo,a,tint);
  // soffit: the underside of the overhang
  b.quad(a,bb,c,d,under);
}

function pickets(cell,a,b,step,light){
  // a(t) gives [p0,p1,p2,p3] for a picket at parameter t; one face on the phone world
  for(const quad of b)light?cell.quad(...quad,TRIM):(cell.twoSided(quad[0],quad[1],quad[2],TRIM),cell.twoSided(quad[0],quad[2],quad[3],TRIM));
}
function buildBarrack(cell,shade,ride,heightAt,[cx,cz,ridge],index,city,light){
  const f=frame(cx,cz,BARRACKS_YAW),rnd=seeded(138+index*17);
  const corners=[[-16,-23],[16,-23],[16,23],[-16,23],[19,-23],[19,23]];
  const foundation=Math.min(...corners.map(([u,v])=>heightAt(...xz(f,u,v))))-.4;
  const eaves=ridge-3.6,porch=eaves-7.9,floor2=porch+4.15;
  // Brick body with a grey base course; the solid is the whole shell.
  box(cell,f,-16,16,foundation,eaves,-23,23,BRICK,ride);
  box(cell,f,-16.04,16.04,foundation,porch-.15,-23.04,23.04,0x8a5a4a);
  box(cell,f,-16.06,16.06,floor2-.2,floor2-.05,-23.06,23.06,0xc9b9a0);
  // Cornice band and eave brackets under a hipped red roof with a soffit.
  box(cell,f,-16.25,16.25,eaves-.42,eaves-.05,-23.25,23.25,TRIM);
  for(let v=-22;v<=22;v+=light?4:2)box(cell,f,16.13,16.37,eaves-.62,eaves-.42,v-.06,v+.06,TRIM);
  hippedRoof(cell,f,-16.7,16.7,-23.7,23.7,eaves-.05,3.65,8.7,ROOF);
  shade?.quad(...[[-16,-23],[16,-23],[16,23],[-16,23]].map(([u,v])=>f.at(u,eaves,v)),0);
  box(shade,f,-16,16,foundation,eaves,-23,23,0);
  hippedRoof(shade,f,-16.7,16.7,-23.7,23.7,eaves-.05,3.65,8.7,0,0);
  // Chimneys on the ridge.
  for(const v of [-15,15]){
    box(cell,f,-4.6,-3.4,eaves+2.2,eaves+5.1,v-.7,v+.7,BRICK_DARK);
    box(cell,f,-4.75,-3.25,eaves+5.1,eaves+5.32,v-.85,v+.85,TRIM);
  }
  // Three dormers on the parade side: brick cheeks, white trim, paired sash, a small hipped roof.
  for(const v of [-12,0,12]){
    const roofAt=u=>eaves-.05+(16.7-u)*3.65/16.7;
    box(cell,f,9,13.2,roofAt(13.2)-.3,eaves+2.55,v-2,v+2,BRICK);
    box(cell,f,13.15,13.3,eaves+2.4,eaves+2.62,v-2.1,v+2.1,TRIM);
    hippedRoof(cell,f,8.8,13.5,v-2.25,v+2.25,eaves+2.6,.75,1.2,ROOF_DARK);
    for(const dv of [-.85,.85])windowOn(cell,f,13.2,1,v+dv,roofAt(13.2)+.05,.9,1.35,rnd()<.2?LIT[Math.floor(rnd()*3)]:undefined);
  }
  // Sash on all four walls. Parade side: doors where the stairs land.
  const doors=new Set(STAIR_V.map(v=>Math.round(v*10)));
  for(let k=0;k<14;k++){
    const v=-20.8+3.2*k;
    for(const [face,out] of [[16,1],[-16,-1]]){
      for(const [y,h] of [[porch+.55,2.65],[floor2+.55,2.35]]){
        const door=face>0&&y<floor2&&STAIR_V.some(s=>Math.abs(s-v)<1.7);
        if(door)continue;
        const lit=rnd()<.24?LIT[Math.floor(rnd()*3)]:undefined;
        windowOn(cell,f,face,out,v,y,1.15,h,lit);
      }
    }
  }
  for(const v of STAIR_V){
    // Panelled entrance door with transom, facing the stair.
    const p=(du,y,dv)=>f.at(16+du,y,v+dv);
    cell.quad(p(.03,porch+3.05,-.75),p(.03,porch+3.05,.75),p(.03,porch,.75),p(.03,porch,-.75),TRIM);
    cell.quad(p(.045,porch+2.45,-.6),p(.045,porch+2.45,.6),p(.045,porch,.6),p(.045,porch,-.6),DOOR);
    cell.quad(p(.045,porch+2.95,-.6),p(.045,porch+2.95,.6),p(.045,porch+2.55,.6),p(.045,porch+2.55,-.6),GLASS,[.7,.5,.28,0]);
  }
  for(const [face,out] of [[-23,-1],[23,1]])for(const u of [-9,0,9])for(const [y,h] of [[porch+.55,2.65],[floor2+.55,2.35]])
    windowAcross(cell,f,face,out,u,y,1.15,h,rnd()<.2?LIT[Math.floor(rnd()*3)]:undefined);

  // The porch: a deck on a painted base, posts every four metres that stop
  // under the beam, a shed roof seated on the beam with a white soffit, and a
  // balustrade broken by the two stairs. The deck is ridden; rails stop a wheel.
  const P0=16,P1=PORCH_FRONT,V0=-22.6,V1=22.6,deck=porch,beam=porch+3.72,roofLow=porch+4.02,roofHigh=porch+4.42;
  // The painted base under the deck; its solid stops 0.3 m under the deck so
  // that a wheel cresting the stair never meets its edge.
  box(cell,f,P0,P1-.02,foundation,deck-.06,V0,V1,BASE);
  box(null,f,P0,P1-.02,foundation,deck-.3,V0,V1,0,ride);
  const floor=[f.at(P0,deck,V0),f.at(P1,deck,V0),f.at(P1,deck,V1),f.at(P0,deck,V1)];
  cell.quad(floor[0],floor[3],floor[2],floor[1],FLOOR);
  // deck edge board
  box(cell,f,P1-.04,P1+.03,deck-.25,deck-.005,V0,V1,TRIM);
  ride.addTriangles(new Float32Array([...floor[0],...floor[2],...floor[1],...floor[0],...floor[3],...floor[2]]),null,'wood',{layered:true});
  const SW=1.2,stairs=STAIR_V.map(v=>[v-SW-.1,v+SW+.1]);
  const posts=[V0+.15,V1-.15];
  for(const [a,b] of stairs)posts.push(a-.12,b+.12);
  for(let v=V0+4;v<V1-2;v+=4)if(!posts.some(p=>Math.abs(p-v)<1.4))posts.push(v);
  posts.sort((a,b)=>a-b);
  for(const v of posts)box(cell,f,P1-.32,P1-.12,deck,beam,v-.1,v+.1,TRIM,ride);
  // Roof: from the wall at roofHigh down over the beam to a fascia. The beam
  // top meets the soffit at the beam's back edge and runs into the roof slab.
  const R=(u,y,v)=>f.at(u,y,v),edgeU=P1+.25;
  const yAt=u=>roofHigh+(roofLow-roofHigh)*(u-P0)/(P1-.22-P0);
  box(cell,f,P1-.38,P1-.06,beam,yAt(P1-.38)-.02,V0-.2,V1+.2,TRIM);
  const top=[R(P0,yAt(P0)+.1,V0-.3),R(edgeU,yAt(edgeU)+.1,V0-.3),R(edgeU,yAt(edgeU)+.1,V1+.3),R(P0,yAt(P0)+.1,V1+.3)];
  const sof=[R(P0,yAt(P0)-.02,V0-.3),R(edgeU,yAt(edgeU)-.02,V0-.3),R(edgeU,yAt(edgeU)-.02,V1+.3),R(P0,yAt(P0)-.02,V1+.3)];
  cell.quad(top[0],top[3],top[2],top[1],0x5d605c);
  cell.quad(sof[0],sof[1],sof[2],sof[3],TRIM);
  cell.quad(sof[1],top[1],top[2],sof[2],TRIM);
  cell.quad(sof[0],top[0],top[1],sof[1],TRIM);cell.quad(sof[2],top[2],top[3],sof[3],TRIM);
  shade?.quad(sof[0],sof[1],sof[2],sof[3],0);shade?.quad(top[0],top[3],top[2],top[1],0);
  // Porch lights: one fixture by each door, washing the porch wall at night.
  cell.setWash(([x,y,z])=>{
    let w=0;
    for(const v of STAIR_V){const [lx,lz]=xz(f,16.3,v);const d=Math.hypot(x-lx,z-lz,(y-(deck+2.7))*1.3);w=Math.max(w,.34*Math.max(0,1-d/9));}
    return w;
  });
  for(const v of STAIR_V){
    box(cell,f,16.02,16.26,deck+2.65,deck+2.95,v+1.0,v+1.2,0xf0e6cc,null,PORCH_LAMP);
    const [lx,lz]=xz(f,17.4,v+.6);city.SFWaterfrontKit.poolAt(lx,deck,lz,2.4);
  }
  cell.setWash(null);
  // Balustrade: top and bottom rails with square pickets, open at each stair.
  const runs=[];let at=V0;
  for(const [a,b] of stairs){runs.push([at,a]);at=b;}
  runs.push([at,V1]);
  const railU=P1-.2;
  for(const [a,b] of runs){
    box(cell,f,railU-.05,railU+.05,deck+.86,deck+.95,a,b,TRIM);
    box(cell,f,railU-.04,railU+.04,deck+.08,deck+.15,a,b,TRIM);
    const quads=[];
    for(let v=a+.16;v<b-.08;v+=light?.24:.16)quads.push([f.at(railU+.01,deck+.15,v+.022),f.at(railU+.01,deck+.15,v-.022),f.at(railU+.01,deck+.86,v-.022),f.at(railU+.01,deck+.86,v+.022)]);
    pickets(cell,null,quads,0,light);
    const [x,z]=xz(f,railU,(a+b)/2);
    ride.addBox({x,y:deck+.5,z},{x:.06,y:.45,z:(b-a)/2},BARRACKS_YAW,{wheelSweep:true});
  }
  for(const v of [V0,V1]){
    box(cell,f,P0,railU,deck+.86,deck+.95,v-.05,v+.05,TRIM);
    box(cell,f,P0,railU,deck+.08,deck+.15,v-.04,v+.04,TRIM);
    const quads=[],o=v<0?-.01:.01;
    for(let u=P0+.16;u<railU-.08;u+=light?.24:.16){
      const q=[f.at(u-.022,deck+.15,v+o),f.at(u+.022,deck+.15,v+o),f.at(u+.022,deck+.86,v+o),f.at(u-.022,deck+.86,v+o)];
      quads.push(v<0?[q[1],q[0],q[3],q[2]]:q);
    }
    pickets(cell,null,quads,0,light);
    const [x,z]=xz(f,(P0+railU)/2,v);
    ride.addBox({x,y:deck+.5,z},{x:(railU-P0)/2,y:.45,z:.06},BARRACKS_YAW,{wheelSweep:true});
  }
  // Stairs: drawn treads and risers, one smooth inclined support along the
  // nosing line (the San Juan method), painted stringers and two handrails.
  const stairFeet=[];
  for(const v of STAIR_V){
    const [fx,fz]=xz(f,P1,v),ground=Math.min(...[-SW,SW].map(dv=>heightAt(...xz(f,P1+3,v+dv))));
    let n=Math.max(2,Math.ceil((deck-ground)/.17));
    const g=.33;
    let footU=P1+n*g,low=Math.min(...[-SW,SW].map(dv=>heightAt(...xz(f,footU,v+dv))));
    n=Math.max(2,Math.ceil((deck-low)/.17));footU=P1+n*g;
    const lowL=heightAt(...xz(f,footU,v-SW)),lowR=heightAt(...xz(f,footU,v+SW));
    const r=(deck-Math.min(lowL,lowR))/n;
    for(let k=1;k<n;k++){
      const y=deck-k*r,u0=P1+(k-1)*g,u1=P1+k*g;
      box(cell,f,u0,u1+.02,y-r,y,v-SW,v+SW,k%2?0xd8d2c4:0xd2ccbe);
      city.sfStairs?.remember([[u0,v-SW],[u1,v-SW],[u1,v+SW],[u0,v+SW]].map(([u,w])=>{const [x,z]=xz(f,u,w);return {x,z};}),y);
    }
    // stringers (white) on both sides, from the nosing line down to the ground
    for(const side of [-1,1]){
      const dv=side*(SW+.06),a=f.at(P1,deck+.05,v+dv),b=f.at(footU,(side<0?lowL:lowR)+.05,v+dv);
      const a0=f.at(P1,Math.min(deck-.3,heightAt(...xz(f,P1,v+dv))-.05),v+dv),b0=f.at(footU,(side<0?lowL:lowR)-.05,v+dv);
      if(side>0)cell.quad(a0,b0,b,a,TRIM);else cell.quad(b0,a0,a,b,TRIM);
      box(cell,f,P1,footU,Math.min(deck-.3,heightAt(...xz(f,P1,v+dv))-.05),deck+.05,v+dv-.05,v+dv+.05,TRIM);
      // handrail on posts: dark iron, parallel to the nosing line
      for(const [u,y] of [[P1+.1,deck],[footU-.15,(side<0?lowL:lowR)+r]])box(cell,f,u-.03,u+.03,y,y+.92,v+dv-.03,v+dv+.03,0x2f3432);
      const h0=f.at(P1+.1,deck+.9,v+dv),h1=f.at(footU-.15,(side<0?lowL:lowR)+r+.9,v+dv);
      const t=.025;
      cell.twoSided([h0[0],h0[1]-t,h0[2]],[h1[0],h1[1]-t,h1[2]],[h1[0],h1[1]+t,h1[2]],0x2f3432);
      cell.twoSided([h0[0],h0[1]-t,h0[2]],[h1[0],h1[1]+t,h1[2]],[h0[0],h0[1]+t,h0[2]],0x2f3432);
      // the stair cheek stops a wheel at the side: stepped boxes along the flight
      for(let k=0;k<n;k++){
        const u0=P1+k*g,u1=P1+(k+1)*g,y=deck-k*r;
        const [x,z]=xz(f,(u0+u1)/2,v+dv);
        ride.addBox({x,y:y+.35,z},{x:g/2,y:.6,z:.05},BARRACKS_YAW,{wheelSweep:true});
      }
    }
    // smooth support: porch edge (deck height) to the ground one going past the last riser
    const pts=[f.at(P1,deck,v-SW),f.at(P1,deck,v+SW),f.at(footU,lowR,v+SW),f.at(footU,lowL,v-SW)];
    ride.addTriangles(new Float32Array([...pts[0],...pts[1],...pts[2],...pts[0],...pts[2],...pts[3]]),null,'pavement',
      {source:'presidio-porch-stair',replacesTerrain:true,layered:true});
    stairFeet.push({v,footU});
    porchStairs.push({foot:f.at(footU,Math.min(lowL,lowR),v),top:f.at(P1,deck,v),deck:f.at(P0+1,deck,v),along:[f.at(P0+1,deck,V0+1),f.at(P0+1,deck,V1-1)]});
  }
  // Planted beds at the veranda foot between the stairs (photo 138).
  for(let v=V0+1.4;v<V1-1;v+=2.1){
    if(STAIR_V.some(s=>Math.abs(s-v)<2.4))continue;
    const [x,z]=xz(f,P1+.9+rnd()*.3,v+rnd()*.4);
    shrub(cell,x,z,heightAt(x,z),.8+rnd()*.25,.85+rnd()*.35,index*97+Math.round(v*10),rnd()<.6?0x60733e:0x6f6a3c,ride);
  }
  return {frame:f,stairFeet,deck};
}

const xz=(f,u,v)=>{const p=f.at(u,0,v);return [p[0],p[2]];};

// Read-only stair list for QA probes: foot and top (porch edge) of each flight.
export const porchStairs=[];
// phone world: [walk, end, sample points of its landing zone outside the shelf]
export const landingsOutside=[];
export function buildMainPost(city,cells,heightAt,streetTop,fields,land,light,sidewalkTop=null){
  porchStairs.length=0;landingsOutside.length=0;
  const ride=city.RideGeometry,post=cells.cell('Main Post',330),shade=post.shade,b=post.eye;
  const results=barracks.map((row,i)=>buildBarrack(b,shade,ride,heightAt,row,i,city,light));
  // Walks: the barracks walk and its spurs, the parade's three, the connectors.
  // Phone world: landings first (they bank the shelf every walk then lies on).
  const landings=new Map();
  if(light)for(const [name,half,points,startStreet,endStreet] of postPaths){
    const pair=[startStreet,endStreet].map((flag,e)=>flag?landingPlane(points,half,heightAt,e):null);
    landings.set(name,pair);
    for(const [e,plane] of pair.entries())if(plane)landingsOutside.push([name,e,bankLanding(fields,plane)]);
  }
  for(const [name,half,points,startStreet,endStreet] of postPaths){
    const ends=[startStreet?streetTop:null,endStreet?streetTop:null];
    drawWalk(b,fields,land,heightAt,points,half,{...CONCRETE,simple:light},{ends,ride,step:4,seamCrossfall:light?.025:Infinity,sidewalk:sidewalkTop,landings:landings.get(name)});
  }
  for(const {frame:f,stairFeet} of results)for(const {v,footU} of stairFeet){
    drawWalk(b,fields,land,heightAt,[xz(f,footU,v),xz(f,WALK_U-1.15,v)],1.2,{...CONCRETE,simple:light},{step:2});
  }
  // Anza palm row: canary palms 4.5 m inside the lawn's Anza edge (photo 147),
  // clear of the walks' ends; trunks are solid.
  const [a,c]=ANZA_EDGE,len=Math.hypot(c[0]-a[0],c[1]-a[1]),ux=(c[0]-a[0])/len,uz=(c[1]-a[1])/len;
  const nx=-uz,nz=ux; // into the lawn
  const clear=(x,z,m)=>postPaths.every(([,half,pts])=>pts.slice(1).every((q,i)=>{
    const p=pts[i],dx=q[0]-p[0],dz=q[1]-p[1],L2=dx*dx+dz*dz,t=Math.max(0,Math.min(1,((x-p[0])*dx+(z-p[1])*dz)/L2));
    return Math.hypot(x-p[0]-t*dx,z-p[1]-t*dz)>half+m;
  }));
  const sign=((a[0]+nx-(-4940.5))**2+(a[1]+nz-(-1313.75))**2)<((a[0]-nx-(-4940.5))**2+(a[1]-nz-(-1313.75))**2)?1:-1;
  let k=0;
  for(let s=9;s<len-6;s+=12.5){
    const x=a[0]+ux*s+sign*nx*4.6,z=a[1]+uz*s+sign*nz*4.6;
    if(!clear(x,z,2.2)||(light&&k%2&&++k))continue;
    palm(b,shade,x,z,heightAt(x,z),11+((k*7)%5)*1.1,500+k*31,ride);k++;
  }
  // Flagpole and cannon at the north end of the parade.
  // Clear of every walk (pole 9.4 m, cannon 4.0 m; checked offline against postPaths).
  const poleX=-4898,poleZ=-1424.5,poleY=heightAt(poleX,poleZ);
  column(b,poleX,poleZ,poleY,poleY+16,.13,.07,8,0xe5e1cd,ride);
  box(b,frame(poleX,poleZ,0),-.5,.5,poleY-.1,poleY+.35,-.5,.5,0xb8ab92,ride);
  for(let s=0;s<7;s++)b.twoSided([poleX+.08,poleY+15.15-s*.21,poleZ],[poleX+2.9,poleY+15.15-s*.21,poleZ],[poleX+2.9,poleY+14.94-s*.21,poleZ],s%2?0xe9dfcc:0xae514a),
    b.twoSided([poleX+.08,poleY+15.15-s*.21,poleZ],[poleX+2.9,poleY+14.94-s*.21,poleZ],[poleX+.08,poleY+14.94-s*.21,poleZ],s%2?0xe9dfcc:0xae514a);
  b.twoSided([poleX+.08,poleY+15.15,poleZ+.01],[poleX+1.2,poleY+15.15,poleZ+.01],[poleX+1.2,poleY+14.3,poleZ+.01],0x495a70);
  b.twoSided([poleX+.08,poleY+15.15,poleZ+.01],[poleX+1.2,poleY+14.3,poleZ+.01],[poleX+.08,poleY+14.3,poleZ+.01],0x495a70);
  const cf=frame(poleX+5,poleZ+2,BARRACKS_YAW),cy=heightAt(poleX+5,poleZ+2);
  box(b,cf,-1.4,1.4,cy-.1,cy+.4,-.82,.82,0xb8ab92,ride);
  box(b,cf,-.9,.9,cy+.4,cy+.9,-.52,.52,0x685847,ride);
  box(b,cf,-1.25,1.25,cy+.9,cy+1.25,-.2,.2,0x485350);
  // Historic lamp standards along the barracks walk, with pools after dusk.
  const kit=city.SFWaterfrontKit;
  const walk=postPaths.find(p=>p[0]==='Barracks walk')[2];
  for(let i=0;i<4;i++){
    const p=walk[2*i+1],q=walk[2*i+2],len=Math.hypot(q[0]-p[0],q[1]-p[1]),ux=(q[0]-p[0])/len,uz=(q[1]-p[1])/len;
    // +u of the barracks: away from the buildings, toward Montgomery
    const ox=Math.cos(BARRACKS_YAW),oz=-Math.sin(BARRACKS_YAW);
    const x=(p[0]+q[0])/2+ox*2.1,z=(p[1]+q[1])/2+oz*2.1;
    lampStandard(b,kit,x,z,heightAt(x,z),ride,3);
    const bx=x+ux*3.2+ox*.5,bz=z+uz*3.2+oz*.5;
    kit.bench(b,kit.edge({x:bx,z:bz},{x:bx-ux,z:bz-uz}),0,heightAt(bx,bz),.45,ride);
  }
  buildPostHouses(city,cells.cell('Funston Avenue',260),heightAt,light);
  return results;
}

const funston=[
  [-4828.9,-1061.1,25.6,32.4],[-4841.6,-1041,26.4,33.5],[-4854,-1020.2,27.4,34.5],
  [-4865.9,-1002,28.5,35.6],[-4879.8,-978.4,29.4,36.5],[-4892.1,-957.7,30.4,37.5]
];
export const postHouses=funston;
function buildPostHouses(city,cell,heightAt,light){
  const kit=city.SFWaterfrontKit,ride=city.RideGeometry,b=cell.eye,shade=cell.shade,rnd=seeded(81726);
  function hall(x,z,angle,w,d,eaves,ridge,adobe){
    const f=frame(x,z,angle);
    const bottom=Math.min(...[[-w/2,-d/2],[w/2,-d/2],[w/2,d/2],[-w/2,d/2]].map(([u,v])=>heightAt(...xz(f,u,v))))-.25;
    box(b,f,-w/2,w/2,bottom,eaves,-d/2,d/2,adobe?0xd8bf99:0xe2dcc7,ride);
    box(shade,f,-w/2,w/2,bottom,eaves,-d/2,d/2,0);
    const m=f.at(0,ridge,-d/2),n=f.at(0,ridge,d/2),A=f.at(-w/2-.4,eaves,-d/2-.3),B=f.at(w/2+.4,eaves,-d/2-.3),P=f.at(w/2+.4,eaves,d/2+.3),Q=f.at(-w/2-.4,eaves,d/2+.3);
    b.triangle(B,A,m,0xe0cfb2);b.triangle(Q,P,n,0xe0cfb2);
    b.quad(A,Q,n,m,adobe?0x9d583c:0x575c56);b.quad(m,n,P,B,adobe?0xaa6245:0x575c56);
    b.quad(A,B,P,Q,0xe8e0cc);
    shade?.quad(A,Q,n,m,0);shade?.quad(m,n,P,B,0);
    for(let v=-d/2+1.6;v<d/2-1;v+=3.2)windowOn(b,f,w/2,1,v,eaves-2.1,1.1,1.5,rnd()<.25?LIT[Math.floor(rnd()*3)]:undefined);
    return f;
  }
  for(const [x,z,base,ridge] of funston){
    const f=hall(x,z,-.54,13,12.6,ridge-2.25,ridge,false);
    const porch=base+.56;
    box(b,f,6.5,8.7,porch-.26,porch,-5.8,5.8,0xbba88a,ride);
    box(b,f,6.5,8.95,porch+2.65,porch+2.86,-6,6,0x687568);
    for(const v of [-5.45,-2.05,1.4,4.85])box(b,f,8.5,8.66,porch,porch+2.65,v-.08,v+.08,0xf1e9da,ride);
  }
  const angle=1.0494,x=-5026.5,z=-968,c=Math.cos(angle),s=Math.sin(angle);
  for(const [u,v,w,d,rot] of [[-18,0,17,56,0],[6,-20,14,31,Math.PI/2],[6,20,14,31,Math.PI/2]])
    hall(x+c*u+s*v,z-s*u+c*v,angle+rot,w,d,35.65,37.8,true);
}
