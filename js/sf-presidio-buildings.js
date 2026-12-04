// SF Spin-off: EUC Thrills — © 2026 VibezZzCoder, MIT.
// Crissy Field's buildings: the Warming Hut (photo 137), the Mason Street
// hangars (H1) and Torpedo Wharf (W1), plus the far silhouettes of the site.
import {frame,box,column,palm,shrub,presidioBatch} from './sf-presidio-kit.js';
import {drape} from './sf-presidio-walks.js';
import {barracks} from './sf-presidio-paths.js';
import {postHouses} from './sf-presidio-post.js';

// Regional source boxes: ordinal, centre X/Z, width, depth, yaw, base and roof.
const hut=[103205,-6102,-2209.1,9,25.8,1.0247,3.8,8.9];
const hangars=[
  [81823,-5689.9,-1590.2,57.1,40.4,2.8198,3.8,16.9],
  [81827,-5613,-1582.6,31.8,49.8,.3048,3.6,11.8],
  [81840,-5532.1,-1591.3,32,39.4,-1.7166,3,9.1],
  [81845,-5336.3,-1565,27.3,34.7,1.417,3.2,10.5]
];
// Apron depth in front of each hangar's doors (m); DataSF street graph, offline:
// qa-artifacts/sf-city/presidio/round2 (Mason Street is 1.2-26 m from the doors).
const APRON={81823:18,81827:8,81840:18,81845:18};
export const presidioShoreOrdinals=new Set([hut[0],...hangars.map(b=>b[0])]);
for(const ordinal of [81726,81727,81732,81733,81736,81737,81741,81742,81743,81744,81745,81746,81644])
  presidioShoreOrdinals.add(ordinal);

const xz=(f,u,v)=>{const p=f.at(u,0,v);return [p[0],p[2]];};
function seeded(seed){let s=seed>>>0;return ()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};}

// Far stand-ins, one per area, shown only while that area's near cell is not.
export function buildDistant(city){
  const areas={'Main Post':presidioBatch(),'Warming Hut':presidioBatch(),'Mason Street hangars':presidioBatch()};
  function shell(b,x,z,w,d,yaw,eaves,ridge,wall,roof,porch=false){
    const f=frame(x,z,yaw);
    const a=f.at(-w/2,eaves,-d/2),bb=f.at(w/2,eaves,-d/2),p=f.at(w/2,eaves,d/2),q=f.at(-w/2,eaves,d/2);
    for(const [l,r] of [[a,bb],[bb,p],[p,q],[q,a]])b.quad([r[0],eaves-13,r[2]],[l[0],eaves-13,l[2]],l,r,wall);
    const m=f.at(0,ridge,-d/2+(porch?8.7:0)),n=f.at(0,ridge,d/2-(porch?8.7:0));
    b.triangle(bb,a,m,roof);b.triangle(q,p,n,roof);b.quad(a,q,n,m,roof);b.quad(m,n,p,bb,roof);
    if(porch)b.quad(f.at(w/2+3,eaves-7.5,-d/2),f.at(w/2+3,eaves-7.5,d/2),f.at(w/2+3,eaves-7.2,d/2),f.at(w/2+3,eaves-7.2,-d/2),0xe9e2d0);
  }
  for(const [x,z,ridge] of barracks)shell(areas['Main Post'],x,z,32,46,-.545,ridge-3.6,ridge,0xa8553a,0x7f3a2d,true);
  for(const [x,z,,ridge] of postHouses)shell(areas['Main Post'],x,z,13,12.6,-.54,ridge-2.25,ridge,0xe2dcc7,0x575c56);
  shell(areas['Main Post'],-5026.5,-968,42,54,1.0494,35.65,37.8,0xd8bf99,0x9d583c);
  const [,hx,hz,hw,hd,hy,,hr]=hut;
  shell(areas['Warming Hut'],hx,hz,hw,hd,hy,hr-3.3,hr,0xe6e3d8,0x8f4a3c);
  for(const [,x,z,w,d,yaw,,ridge] of hangars)shell(areas['Mason Street hangars'],x,z,w,d,yaw,ridge-Math.min(w*.13,3.5),ridge,0xd9d4c4,0xb5553a);
  return areas;
}

export function buildWarmingHut(city,cell,heightAt,promenade){
  const ride=city.RideGeometry,b=cell.eye,shade=cell.shade,rnd=seeded(137);
  const [,x,z,w,d,yaw,base,ridge]=hut,f=frame(x,z,yaw);
  const half=w/2,long=d/2,eaves=ridge-3.35;
  const side0=promenadeSide(f,promenade);
  const floor=Math.max(...[-long,0,long].map(v=>heightAt(...xz(f,side0*half,v))))+.2;
  const bottom=Math.min(...[[-half,-long],[half,-long],[half,long],[-half,long]].map(([u,v])=>heightAt(...xz(f,u,v))))-.15;
  // White shingled walls down to the ground, darker shingle courses, corner boards.
  box(b,f,-half,half,bottom,eaves,-long,long,0xe8e5db,ride);
  box(shade,f,-half,half,bottom,eaves,-long,long,0);
  for(let y=floor+.35;y<eaves-.3;y+=.36)for(const [u0,u1,v0,v1] of [[half,half+.012,-long,long],[-half-.012,-half,-long,long],[-half,half,long,long+.012],[-half,half,-long-.012,-long]])
    box(b,f,u0,u1,y,y+.035,v0,v1,0xcfcabd);
  for(const u of [-half,half])for(const v of [-long,long])box(b,f,u-.09,u+.09,floor,eaves,v-.09,v+.09,0xf2efe6);
  // Hipped roof of faded red shingle with a deep eave and white soffit.
  const ov=.75,a=f.at(-half-ov,eaves,-long-ov),bb=f.at(half+ov,eaves,-long-ov),c=f.at(half+ov,eaves,long+ov),dd=f.at(-half-ov,eaves,long+ov);
  const rise=ridge-eaves,lo=f.at(0,ridge,-long-ov+half+ov),hi=f.at(0,ridge,long+ov-half-ov);
  const roof=0x9b4a3e,roofHip=0x8c4236;
  b.triangle(a,lo,bb,roofHip);b.quad(bb,lo,hi,c,roof);b.triangle(c,hi,dd,roofHip);b.quad(dd,hi,lo,a,roof);
  b.quad(a,bb,c,dd,0xf1eee5);
  b.quad(a,bb,[bb[0],bb[1]-.18,bb[2]],[a[0],a[1]-.18,a[2]],0xf1eee5);
  shade?.triangle(a,lo,bb,0);shade?.quad(bb,lo,hi,c,0);shade?.triangle(c,hi,dd,0);shade?.quad(dd,hi,lo,a,0);
  // The ventilator: a louvred white box with its own small pyramid cap (photo 137).
  const top=ridge-.15;
  box(b,f,-.85,.85,top,top+1.25,-.85,.85,0xf3f1ea);
  for(let k=0;k<4;k++)for(const [u0,u1,v0,v1] of [[.85,.88,-.65,.65],[-.88,-.85,-.65,.65],[-.65,.65,.85,.88],[-.65,.65,-.88,-.85]])
    box(b,f,u0,u1,top+.25+k*.22,top+.33+k*.22,v0,v1,0x9a9488);
  const cap=[f.at(-1.12,top+1.25,-1.12),f.at(1.12,top+1.25,-1.12),f.at(1.12,top+1.25,1.12),f.at(-1.12,top+1.25,1.12)],apex=f.at(0,top+2.35,0);
  for(let k=0;k<4;k++)b.triangle(cap[k],apex,cap[(k+1)%4],k%2?roof:roofHip);
  b.quad(cap[0],cap[1],cap[2],cap[3],0xf1eee5);
  box(b,f,-.04,.04,top+2.35,top+2.75,-.04,.04,0x4d4a44);
  // Windows with dark green frames; the door faces the promenade side.
  const lit=[.95,.7,.42,0];
  const windowOn=(face,out,v,y0,ww,hh,glow)=>{
    const p=(du,y,dv)=>f.at(face+out*du,y,v+dv);
    const q=(du,y0q,y1q,hw,tint,g)=>{const A=p(du,y0q,-hw),B=p(du,y0q,hw),C=p(du,y1q,hw),D=p(du,y1q,-hw);if(out>0)b.quad(B,A,D,C,tint,g);else b.quad(A,B,C,D,tint,g);};
    q(.02,y0-.12,y0+hh+.12,ww/2+.12,0x3d4a3e);q(.035,y0,y0+hh,ww/2-.02,0x2a3134,glow);
    q(.04,y0+hh*.5-.03,y0+hh*.5+.03,ww/2-.02,0x3d4a3e);q(.04,y0,y0+hh,.03,0x3d4a3e);
  };
  for(const v of [-9,-4.5,4.5,9])for(const [face,out] of [[half,1],[-half,-1]])windowOn(face,out,v,floor+1.1,1.5,1.55,rnd()<.5?lit:undefined);
  // Double door with transom in the middle of the promenade side.
  const side=promenadeSide(f,promenade);
  windowOn(side*half,side,0,floor+.02,2.2,2.6,[.7,.5,.3,0]);
  // Ramped concrete apron round the building, drawn flush on the ground.
  return {f,floor,side};
}
function promenadeSide(f,route){
  const [px,pz]=route.at(45,0),[cx,cz]=xz(f,0,0),[ux,uz]=xz(f,1,0);
  return ((px-cx)*(ux-cx)+(pz-cz)*(uz-cz))>0?1:-1;
}

// Palms and junipers between the promenade and the Hut (photo 137), all
// clear of the walk; trunks and shrub masses are solid.
export function dressWarmingHut(city,cell,heightAt,route,fields,land){
  const ride=city.RideGeometry,b=cell.eye,shade=cell.shade,rnd=seeded(1370);
  const [,x,z,w,d,yaw]=hut,f=frame(x,z,yaw),side=promenadeSide(f,route);
  // lawn apron between walk and building is painted; the paved path to the door:
  const door=xz(f,side*w/2,0);
  const s=nearestStation(route,...door),[wx,wz]=route.at(s,0);
  const dx=door[0]-wx,dz=door[1]-wz,L=Math.hypot(dx,dz),ux=dx/L,uz=dz/L;
  const start=[wx+ux*2.9,wz+uz*2.9],end=[door[0]-ux*.05,door[1]-uz*.05];
  for(let t=0;t<1-1e-6;t+=.25){
    const p=[start[0]+(end[0]-start[0])*t,start[1]+(end[1]-start[1])*t],q=[start[0]+(end[0]-start[0])*(t+.25),start[1]+(end[1]-start[1])*(t+.25)];
    drape(b,fields,land,heightAt,[[p[0]-uz*1.1,p[1]+ux*1.1],[q[0]-uz*1.1,q[1]+ux*1.1],[q[0]+uz*1.1,q[1]-ux*1.1],[p[0]+uz*1.1,p[1]-ux*1.1]],0xb5b0a5);
  }
  // Palms: one each side of the door path, one at the Hut's far corner.
  const sites=[[-5.5,side*6.2],[5.5,side*6.8],[-11.5,side*7.4]];
  for(const [i,[v,u]] of sites.entries()){
    const [px,pz]=xz(f,u,v);
    palm(b,shade,px,pz,heightAt(px,pz),9.5+i*1.7,137+i*7,ride);
  }
  // Juniper masses along the walk edge, leaving the door path open.
  // (between the Hut's wall and the walk: clear of the walk edge by 0.3 m and of the wall by 1 m)
  for(let v=-12;v<=12;v+=1.7){
    if(Math.abs(v)<2.4)continue;
    const r=1.0+rnd()*.45,u=side*(w/2+1+r+rnd()*1.2),[px,pz]=xz(f,u,v+rnd()*.6);
    const sw=nearestStation(route,px,pz),[cx,cz]=route.at(sw,0);
    if(Math.hypot(px-cx,pz-cz)<3.3+r*1.15)continue;
    shrub(b,px,pz,heightAt(px,pz),r,.55+rnd()*.35,900+Math.round(v*10),0x4d6a35,ride);
  }
}
export function nearestStation(route,x,z){
  let best=Infinity,at=0;
  for(let i=1;i<route.line.length;i++){
    const a=route.line[i-1],b=route.line[i],dx=b.x-a.x,dz=b.z-a.z,L2=dx*dx+dz*dz;
    if(!L2)continue;
    const t=Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)/L2)),d=Math.hypot(x-a.x-t*dx,z-a.z-t*dz);
    if(d<best){best=d;at=a.s+(b.s-a.s)*t;}
  }
  return at;
}

// Hangars: pale corrugated walls, red roofs, and on the face toward the
// airfield the tall sliding doors of H1 over a paved apron.
export function buildHangars(city,cell,heightAt,fields,land){
  const ride=city.RideGeometry,b=cell.eye,shade=cell.shade;
  for(const [id,x,z,w,d,yaw,base,ridge] of hangars){
    const f=frame(x,z,yaw),half=w/2,long=d/2,eaves=ridge-Math.min(w*.13,3.5);
    const corners=[[-half,-long],[half,-long],[half,long],[-half,long]];
    const bottom=Math.min(base,...corners.map(([u,v])=>heightAt(...xz(f,u,v))))-.12;
    box(b,f,-half,half,bottom,eaves,-long,long,0xd9d4c4,ride);
    box(shade,f,-half,half,bottom,eaves,-long,long,0);
    // corrugation: vertical shadow lines on the long walls
    for(const [face,out] of [[half,1],[-half,-1]])for(let v=-long+.6;v<long;v+=1.2)
      box(b,f,face+(out>0?0:-.02),face+(out>0?.02:0),bottom+.3,eaves-.1,v-.04,v+.04,0xc4bfb0);
    const north=f.at(0,0,-long),south=f.at(0,0,long);
    const doorFace=north[2]<south[2]?-1:1;  // the gable end toward the field (smaller z)
    const m=f.at(0,ridge,-long),n=f.at(0,ridge,long);
    const A=f.at(-half-.4,eaves,-long-.3),B=f.at(half+.4,eaves,-long-.3),P=f.at(half+.4,eaves,long+.3),Q=f.at(-half-.4,eaves,long+.3);
    b.quad(A,Q,n,m,0xb4553b);b.quad(m,n,P,B,0xa94f37);
    b.quad(A,B,P,Q,0xc9c4b4);
    b.triangle(f.at(half,eaves,-long),f.at(-half,eaves,-long),m,0xd9d4c4);b.triangle(f.at(-half,eaves,long),f.at(half,eaves,long),n,0xd9d4c4);
    shade?.quad(A,Q,n,m,0);shade?.quad(m,n,P,B,0);
    // sliding doors: six tall leaves with rails, a clerestory band above
    const face=doorFace*long,out=doorFace,doorTop=Math.min(eaves-.6,bottom+7.5);
    const leaf=(w-2)/6;
    const panel=(u0,u1,y0,y1,dv,tint,glow)=>{
      const p0=f.at(u0,y0,face+out*dv),p1=f.at(u1,y0,face+out*dv),p2=f.at(u1,y1,face+out*dv),p3=f.at(u0,y1,face+out*dv);
      if(out<0)b.quad(p1,p0,p3,p2,tint,glow);else b.quad(p0,p1,p2,p3,tint,glow);
    };
    panel(-half+.6,half-.6,bottom+.1,doorTop+.35,.03,0x6f7a76);
    for(let k=0;k<6;k++){
      const u0=-half+1+k*leaf,u1=u0+leaf-.08;
      panel(u0,u1,bottom+.12,doorTop,.06,k%2?0xaeb3ad:0xb8bdb6);
      for(const y of [bottom+2.4,bottom+4.8])panel(u0+.1,u1-.1,y,y+.07,.075,0x8c938d);
      panel(u0+.1,u1-.1,doorTop-1.4,doorTop-.3,.075,0x3d4648,k%3?undefined:[.5,.42,.3,0]);
    }
    panel(-half+.6,half-.6,doorTop+.5,doorTop+1.2,.04,0x3d4648,[.35,.32,.26,0]);
    box(b,f,-half+.3,half-.3,doorTop+.33,doorTop+.48,face+(out>0?0:-.25),face+(out>0?.25:0),0x5a605d);
    // apron: asphalt pad in front of the doors, stopping at least half a
    // metre short of Mason Street's back of sidewalk, with a faded stripe
    const apron=APRON[id];
    for(let k=0;k<apron/3;k++){
      const v0=face+out*(.05+k*3),v1=face+out*(.05+Math.min(apron,(k+1)*3));
      const q=[xz(f,-half-1,v0),xz(f,half+1,v0),xz(f,half+1,v1),xz(f,-half-1,v1)];
      drape(b,fields,land,heightAt,q,k%2?0x5d5e5b:0x5a5b58,.02);
    }
    const s0=face+out*.05,s1=face+out*apron;
    drape(b,fields,land,heightAt,[xz(f,-.12,s0),xz(f,.12,s0),xz(f,.12,s1),xz(f,-.12,s1)],0xb9a65a,.03);
  }
}

// Torpedo Wharf (W1): boards laid across the deck, piles and posts, and a
// closed rail all round its three water sides, with a toe board that stops a
// wheel where the rail is drawn. The shore end is open to the promenade.
// Read-only outline for QA probes: the deck frame and its rim (u along the shore, v out).
export const wharfOutline={};
export function buildTorpedoWharf(city,cell,westernWalk){
  const {edge,beam}=city.SFWaterfrontKit,ride=city.RideGeometry,b=cell.eye,shade=cell.shade;
  const {rows,stations}=westernWalk,first=stations.findIndex(s=>s>=34);
  const left=rows[first].at(-1),right=rows[first+3].at(-1);
  const fr=edge(left,right),w=fr.length,depth=95;
  Object.assign(wharfOutline,{left,right,w,depth,rim:[[0,0],[0,depth],[-28,depth],[-28,depth+9],[w+4,depth+9],[w+4,depth],[w,depth],[w,0]].map(([u,v])=>fr.at(u,0,-v))});
  const surface=[];
  function y(u,v){return left[1]+(right[1]-left[1])*u/w*(1-Math.min(v/10,1));}
  function pos(u,v){return fr.at(u,y(u,v),-v);}
  const shades=[0xa1856a,0x9a7f64,0xa58a6e,0x977c62,0x9e8367];
  function panel(u1,u2,v1,v2,boards){
    const top=[pos(u1,v1),pos(u2,v1),pos(u2,v2),pos(u1,v2)];
    surface.push(...top[0],...top[1],...top[2],...top[0],...top[2],...top[3]);
    shade?.quad(top[0],top[1],top[2],top[3],0);
    // boards across the deck: rows of 0.3 m with a dark joint between
    const n=Math.round((v2-v1)/.3);
    for(let k=0;k<n;k++){
      const a=v1+(v2-v1)*k/n,c=v1+(v2-v1)*(k+1)/n,j=a+(c-a)*.88;
      if(boards==='u'){
        b.quad(pos(u1,a),pos(u2,a),pos(u2,j),pos(u1,j),shades[(k*7+3)%5]);
        b.quad(pos(u1,j),pos(u2,j),pos(u2,c),pos(u1,c),0x6e5c49);
      }
    }
  }
  panel(0,w,0,10,'u');panel(0,w,10,depth,'u');
  // the fishing head runs west: its boards run the other way
  const headTop=[pos(-28,depth),pos(w+4,depth),pos(w+4,depth+9),pos(-28,depth+9)];
  surface.push(...headTop[0],...headTop[1],...headTop[2],...headTop[0],...headTop[2],...headTop[3]);
  shade?.quad(headTop[0],headTop[1],headTop[2],headTop[3],0);
  for(let u=-28,k=0;u<w+4-1e-6;u+=.3,k++){
    const u2=Math.min(w+4,u+.3),j=u+(u2-u)*.88;
    b.quad(pos(u,depth),pos(j,depth),pos(j,depth+9),pos(u,depth+9),shades[(k*3+1)%5]);
    b.quad(pos(j,depth),pos(u2,depth),pos(u2,depth+9),pos(j,depth+9),0x6e5c49);
  }
  ride.addTriangles(new Float32Array(surface),null,'wood',{layered:true,shore:true});
  // Rim: fascia, piles, posts, three rails and a toe board; the rail is a
  // body from deck to top rail along every water side.
  const rim=[[0,0],[0,depth],[-28,depth],[-28,depth+9],[w+4,depth+9],[w+4,depth],[w,depth],[w,0]];
  for(let i=1;i<rim.length;i++){
    const a=pos(...rim[i-1]),c=pos(...rim[i]),side=edge(a,c),level=(a[1]+c[1])/2;
    b.quad(a,c,[c[0],c[1]-.48,c[2]],[a[0],a[1]-.48,a[2]],0x685645);
    const spans=Math.ceil(side.length/2.8);
    for(let j=0;j<=spans;j++){
      const along=j*side.length/spans,h=a[1]+(c[1]-a[1])*j/spans;
      beam(b,side,along-.09,along+.09,h,h+1.12,-.09,.09,0x6a5848);
      if(j%2===0)beam(b,side,along-.15,along+.15,city.Terrain.waterLevel-1.3,h-.05,-.15,.15,0x5b4b3f);
    }
    for(const [lo,hi,tint] of [[.04,.27,0x7b6550],[.52,.6,0x8d7560],[1.02,1.12,0x8d7560]])
      beam(b,side,0,side.length,level+lo,level+hi,-.05,.05,tint);
    // A wheel meets the toe board and rails: one thin body per side, deck to top rail.
    const [x,,z]=side.at(side.length/2,0,0);
    ride.addBox({x,y:level+.58,z},{x:side.length/2,y:.56,z:.07},side.angle,{wheelSweep:true});
  }
}
