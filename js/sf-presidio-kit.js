// SF Spin-off: EUC Thrills — © 2026 VibezZzCoder, MIT.
// Presidio construction kit. Everything near the rider is vertex-coloured
// geometry gathered into a few spatial cells: one draw per cell in view, one
// material for the whole site. A per-vertex glow (rgb emitted light, a = share
// of the surface colour washed by nearby fixtures) lights windows, lamp heads
// and porch walls after dusk without a second material. The phone world casts
// no Presidio shadows (its terrain receives none); Full gets one coarse
// shadow stand-in per cell.
import * as T from 'three/webgpu';
import {attribute,float,smoothstep,vec3,vertexColor} from 'three/tsl';

export function presidioMaterial(city) {
  const mat=new T.MeshStandardNodeMaterial({vertexColors:true,roughness:.9});
  const glow=attribute('presidioGlow','vec4');
  const night=smoothstep(.48,1.32,city.cityUniforms.uInteriorGlow);
  // a > 0: fixture wash; a < 0: foliage, which darkens after dusk like the lawns.
  // (vertexColors multiplies the colour node by the vertex colour.)
  mat.colorNode=vec3(1,1,1).mul(float(1).sub(night.mul(glow.a.negate().max(0))));
  mat.emissiveNode=glow.rgb.add(vertexColor().rgb.mul(glow.a.max(0))).mul(night);
  // Paths lie a few millimetres over the ground they follow; everything in
  // the batch shares the same small bias, so their own order is unchanged.
  mat.polygonOffset=true;mat.polygonOffsetFactor=-1;mat.polygonOffsetUnits=-2;
  mat.name='Presidio paint';
  return mat;
}

const NONE=[0,0,0,0];
export const FOLIAGE=[0,0,0,-.55];
export function presidioBatch() {
  const positions=[],colours=[],glows=[],palette=new Map();
  let wash=null;
  function colourOf(tint){
    if(!palette.has(tint))palette.set(tint,new T.Color(tint));
    return palette.get(tint);
  }
  function triangle(a,b,c,tint,glow=NONE){
    const {r,g,b:blue}=colourOf(tint);
    for(const p of [a,b,c]){
      positions.push(p[0],p[1],p[2]);colours.push(r,g,blue);
      const w=wash?Math.max(glow[3]??0,wash(p)):glow[3]??0;
      glows.push(glow[0],glow[1],glow[2],w);
    }
  }
  function quad(a,b,c,d,tint,glow){triangle(a,b,c,tint,glow);triangle(a,c,d,tint,glow);}
  return {
    triangle,quad,
    // Both faces: fronds, cables, signs seen from either side.
    twoSided(a,b,c,tint,glow){triangle(a,b,c,tint,glow);triangle(a,c,b,tint,glow);},
    setWash(fn){wash=fn;},
    get count(){return positions.length/9;},
    geometry(){
      if(!positions.length)return null;
      const g=new T.BufferGeometry();
      g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
      g.setAttribute('color',new T.Float32BufferAttribute(colours,3));
      g.setAttribute('presidioGlow',new T.Float32BufferAttribute(glows,4));
      g.computeVertexNormals();g.computeBoundingSphere();g.computeBoundingBox();
      // Construction-static: the residency module may drop CPU copies after upload.
      g.userData.sfStaticGeometry=true;
      positions.length=colours.length=glows.length=0;palette.clear();
      return g;
    }
  };
}

// Oriented frame on the ground plane: u across, v along, origin (x, z), yaw as
// the barracks use it (u axis = (cos, -sin), v axis = (sin, cos)).
export function frame(x,z,yaw){
  const c=Math.cos(yaw),s=Math.sin(yaw);
  return {x,z,yaw,c,s,at:(u,y,v)=>[x+c*u+s*v,y,z-s*u+c*v]};
}

// Axis-aligned box in a frame: u0..u1, y0..y1, v0..v1. Optional body.
export function box(batch,f,u0,u1,y0,y1,v0,v1,tint,ride=null,glow){
  if(!batch){if(!ride)return;}
  else{  const p=(u,y,v)=>f.at(u,y,v);
  const a=p(u0,y0,v0),b=p(u1,y0,v0),c=p(u1,y0,v1),d=p(u0,y0,v1);
  const A=p(u0,y1,v0),B=p(u1,y1,v0),C=p(u1,y1,v1),D=p(u0,y1,v1);
  batch.quad(A,D,C,B,tint,glow);
  batch.quad(a,A,B,b,tint,glow);batch.quad(b,B,C,c,tint,glow);
  batch.quad(c,C,D,d,tint,glow);batch.quad(d,D,A,a,tint,glow);
  }
  if(ride){
    const [x,,z]=f.at((u0+u1)/2,0,(v0+v1)/2);
    // A plain solid nothing else keeps: registered as a regional body, so the
    // support store packs it at the registry handoff (phone heap).
    (ride.addRegionalBox??ride.addBox)({x,y:(y0+y1)/2,z},{x:(u1-u0)/2,y:(y1-y0)/2,z:(v1-v0)/2},f.yaw);
  }
}

// Upright n-gon prism (trunks, posts). Body is a prism with the same corners.
export function column(batch,x,z,y0,y1,r0,r1,n,tint,ride=null){
  if(!batch)return;
  const ring=(r,y)=>Array.from({length:n},(_,i)=>{const a=i*2*Math.PI/n;return [x+r*Math.cos(a),y,z+r*Math.sin(a)];});
  const lo=ring(r0,y0),hi=ring(r1,y1);
  for(let i=0;i<n;i++){const j=(i+1)%n;batch.quad(lo[j],lo[i],hi[i],hi[j],tint);}
  for(let i=1;i+1<n;i++)batch.triangle(hi[0],hi[i+1],hi[i],tint);
  // eight-sided: a regional body the store packs at the handoff; others stay ordinary
  const outer=lo.map(([px,,pz])=>({x:px,z:pz}));
  if(n===8&&ride?.addRegionalPrism)ride.addRegionalPrism(outer,y0,y1,{support:false});else ride?.addPrism(outer,y0,y1);
}

// A canary palm (photos 137, 147): a slightly leaning, tapering trunk with a
// fibrous swollen foot and a full round crown of drooping fronds. The crown is
// above any rider; only the trunk is a body.
export function palm(batch,shadow,x,z,y,height,seed,ride){
  let s=seed>>>0;const rnd=()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};
  const lean=.08+.1*rnd(),dir=rnd()*Math.PI*2,lx=Math.cos(dir)*lean,lz=Math.sin(dir)*lean;
  const trunk=0x6f5f4c,foot=0x5d5040;
  const rings=[[0,.62,foot],[.5,.46,foot],[1.4,.36,trunk],[height*.5,.33,trunk],[height-.6,.36,trunk],[height,.46,0x7d6a4a]];
  const n=7;
  let prev=null;
  for(const [h,r,tint] of rings){
    const cx=x+lx*h,cz=z+lz*h;
    const ring=Array.from({length:n},(_,i)=>{const a=i*2*Math.PI/n;return [cx+r*Math.cos(a),y+h,cz+r*Math.sin(a)];});
    if(prev)for(let i=0;i<n;i++){const j=(i+1)%n;batch.quad(prev[j],prev[i],ring[i],ring[j],tint);}
    prev=ring;
  }
  const top=[x+lx*height,y+height,z+lz*height];
  // Fronds: 20 arching blades in two tiers (upper greener and rising, lower
  // drooping and drier), each a broad two-sided strip that tapers to a tip.
  const fronds=20;
  for(let k=0;k<fronds;k++){
    const upper=k%2===0,a=k*2*Math.PI/fronds+rnd()*.25;
    const len=(upper?4.3:4.8)+rnd()*.8,ca=Math.cos(a),sa=Math.sin(a);
    const lift=upper?.9:.05,drop=upper?1.3:2.5;
    const at=t=>[top[0]+ca*len*t,top[1]+lift*Math.sin(t*Math.PI*.8)-drop*t*t,top[2]+sa*len*t];
    const tint=upper?(k%4?0x4f6b3a:0x5a7741):(k%3?0x667040:0x7a7448);
    const P=[at(0),at(.45),at(.8),at(1)],W=[.2,.62,.38,0];
    const side=(p,w)=>[[p[0]-sa*w,p[1]-.06*w,p[2]+ca*w],[p[0]+sa*w,p[1]-.06*w,p[2]-ca*w]];
    for(let i=1;i<4;i++){
      const [a0,b0]=side(P[i-1],W[i-1]),[a1,b1]=side(P[i],W[i]);
      if(i<3){batch.twoSided(a0,b0,b1,tint,FOLIAGE);batch.twoSided(a0,b1,a1,tint,FOLIAGE);}
      else batch.twoSided(a0,b0,P[3],tint,FOLIAGE);
    }
  }
  // A few hanging dead fronds under the crown: the brown skirt of photo 147.
  for(let k=0;k<5;k++){
    const a=k*1.26+rnd(),ca=Math.cos(a),sa=Math.sin(a);
    const p=[top[0]+ca*.3,top[1]-.3,top[2]+sa*.3],q=[top[0]+ca*.9,top[1]-2.1,top[2]+sa*.9];
    batch.twoSided([p[0]-sa*.25,p[1],p[2]+ca*.25],[p[0]+sa*.25,p[1],p[2]-ca*.25],q,0x7b6649,FOLIAGE);
  }
  if(shadow){
    column(shadow,x+lx*height*.5,z+lz*height*.5,y,y+height,.4,.35,4,0);
    const c=[top[0],top[1]-.6,top[2]],r=3.6;
    const ring=Array.from({length:6},(_,i)=>[c[0]+r*Math.cos(i*Math.PI/3),c[1],c[2]+r*Math.sin(i*Math.PI/3)]);
    for(let i=0;i<6;i++){const j=(i+1)%6;shadow.triangle([c[0],c[1]+.9,c[2]],ring[j],ring[i],0);shadow.triangle([c[0],c[1]-.7,c[2]],ring[i],ring[j],0);}
  }
  // trunk body: an eight-point ring, a regional body the store packs at the handoff
  const body=Array.from({length:8},(_,i)=>{const a=i*Math.PI/4;return {x:x+.5*Math.cos(a),z:z+.5*Math.sin(a)};});
  if(ride?.addRegionalPrism)ride.addRegionalPrism(body,y-.2,y+2.4,{support:false});else ride?.addPrism(body,y-.2,y+2.4);
}

// A low clipped juniper or coyote-brush mass (photo 137): irregular rounded
// lumps, darker underneath, no shadow caster. Its footprint is a soft body:
// riding into it stops the wheel (it is drawn solid).
export const SHRUB={light:false};
export function shrub(batch,x,z,y,radius,height,seed,tint=0x4d6a35,ride=null){
  let s=seed>>>0;const rnd=()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};
  const tints=[tint,shade(tint,.86),shade(tint,1.16),shade(tint,.74)];
  // Two or three overlapping lumps, each a rounded mass: a tucked base, a
  // bulging middle, a shoulder ring and a low crown, faces in four greens.
  const lumps=SHRUB.light?1:radius>.9?3:2,rim=[];
  for(let l=0;l<lumps;l++){
    const a=l*2.4+rnd(),off=l?radius*.45:0,cx=x+Math.cos(a)*off,cz=z+Math.sin(a)*off;
    const r=radius*(l?.62+.2*rnd():.8),h=height*(l?.72+.25*rnd():1),n=8;
    const ring=(k,y0)=>Array.from({length:n},(_,i)=>{const b=i*2*Math.PI/n+.2*l,rr=r*k*(.85+.3*rnd());return [cx+rr*Math.cos(b),y0,cz+rr*.9*Math.sin(b)];});
    const base=ring(.72,y-.04),mid=ring(1,y+h*.42),top=ring(.62,y+h*.82);
    const crown=[cx+(rnd()-.5)*r*.3,y+h,cz+(rnd()-.5)*r*.3];
    for(let i=0;i<n;i++){
      const j=(i+1)%n;
      batch.quad(base[j],base[i],mid[i],mid[j],tints[3],FOLIAGE);
      batch.quad(mid[j],mid[i],top[i],top[j],tints[(i+l)%3],FOLIAGE);
      batch.triangle(top[j],top[i],crown,tints[(i+l+1)%3],FOLIAGE);
    }
    if(!l)rim.push(...base.map(p=>[cx+(p[0]-cx)/.72,p[1],cz+(p[2]-cz)/.72]));
  }
  // (eight points: a regional body the store packs at the handoff)
  const outer=rim.map(([px,,pz])=>({x:x+(px-x)*.8,z:z+(pz-z)*.8}));
  if(outer.length===8&&ride?.addRegionalPrism)ride.addRegionalPrism(outer,y-.2,y+height*.8,{support:false});else ride?.addPrism(outer,y-.2,y+height*.8);
}
function shade(hex,k){
  const r=Math.min(255,((hex>>16)&255)*k),g=Math.min(255,((hex>>8)&255)*k),b=Math.min(255,(hex&255)*k);
  return (Math.round(r)<<16)|(Math.round(g)<<8)|Math.round(b);
}

// A Presidio lamp standard: dark green fluted post, lantern with four
// glowing panes and a pyramid cap; the post is a body. About 70 triangles.
export const LAMP_GLOW=[2.1,1.65,1.05,0];
export function lampStandard(batch,kit,x,z,y,ride,pool=3.2){
  const g=0x2f3d35;
  column(batch,x,z,y,y+.45,.17,.14,6,g,ride);
  column(batch,x,z,y+.45,y+3.3,.075,.06,6,g,ride);
  const f=frame(x,z,0);
  box(batch,f,-.16,.16,y+3.3,y+3.36,-.16,.16,g);
  box(batch,f,-.13,.13,y+3.36,y+3.86,-.13,.13,0xf6e7c4,null,LAMP_GLOW);
  const c=[f.at(-.2,y+3.86,-.2),f.at(.2,y+3.86,-.2),f.at(.2,y+3.86,.2),f.at(-.2,y+3.86,.2)],apex=f.at(0,y+4.12,0);
  for(let k=0;k<4;k++)batch.triangle(c[k],apex,c[(k+1)%4],g);
  batch.quad(c[0],c[1],c[2],c[3],g);
  kit?.poolAt(x,y,z,pool);
}

// Cells: spatial batches finished into one mesh each. `distance` is the
// visible range from the cell's bounds (scene-culling's detailDistance).
export function createCells(city,light){
  const cells=new Map();
  function cell(name,distance=420){
    if(!cells.has(name))cells.set(name,{name,distance,eye:presidioBatch(),shade:light?null:presidioBatch()});
    return cells.get(name);
  }
  function finish(parent){
    const material=presidioMaterial(city);
    const proxy=light?null:new T.MeshBasicNodeMaterial({color:0});
    const meshes=[];
    for(const {name,distance,eye,shade} of cells.values()){
      const g=eye.geometry();
      if(g){
        const mesh=new T.Mesh(g,material);mesh.name=`Presidio • ${name}`;
        mesh.castShadow=false;mesh.receiveShadow=!light;mesh.userData.detailDistance=distance;
        parent.add(mesh);meshes.push(mesh);
      }
      const sg=shade?.geometry();
      if(sg){
        for(const k of ['color','presidioGlow','normal'])sg.deleteAttribute(k);
        const mesh=new T.Mesh(sg,proxy);mesh.name=`Presidio • ${name} • shadow`;
        mesh.castShadow=true;mesh.receiveShadow=false;mesh.layers.set(city.SHADOW_PROXY_LAYER??3);
        mesh.userData.detailDistance=distance;parent.add(mesh);meshes.push(mesh);
      }
    }
    cells.clear();
    return {material,meshes};
  }
  return {cell,finish};
}
