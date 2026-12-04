// MIT © 2026 VibezZzCoder. Eastern Golden Gate Park: the Music Concourse.
import * as THREE from 'three/webgpu';
import { registerParkPool } from './sf-gg-pools.js';
import { drape } from './sf-hills-paving.js';
import { lightHeight } from './sf-light-terrain.js';
import {Fn, If, positionWorld, vec2, color, mix, smoothstep, float, texture, uv, normalViewGeometry, cameraPosition} from 'three/tsl';

// Along the axis from the Spreckels stage towards JFK; across towards the Academy.
const origin=[-5856,2090], direction=Math.atan2(-.666,.746);
const c=Math.cos(direction), s=Math.sin(direction);
function world(u,v){return [origin[0]+u*c-v*s,origin[1]+u*s+v*c];}
const point=(u,y,v)=>{const [x,z]=world(u,v);return [x,y,z];};
// Academy, bandshell (two footprints), terrace and the north-end monument.
const replacedHouses=new Set([85625,85647,85648,86278,86283]);
// Academy footprint centre (regional ordinal 85625) in (u, v); its six-metre mouth's
// outer row is at v - 99, u + 9 .. u + 15. A limestone walk of the mouth's width
// joins that row to the oval's paved edge.
const academy=(()=>{const dx=-5629-origin[0],dz=2108-origin[1];return [dx*c+dz*s,-dx*s+dz*c];})();
const walkU=academy[0]+12, walkFront=academy[1]-99, walkHalf=3;
// Two flights up the bowl's bank (survey: about 2 m between v 46 and 56, then 9% to v 62): each
// flight's first riser (foot), its top riser (head) and the level landing above it.
const FLIGHTS=[{foot:46,head:56,landing:2.5},{foot:58.5,head:60,landing:2.5}];
const ovalEdge=u=>44*Math.sqrt(Math.max(0,1-((u-119)/119)**2));
export const parkHouseReplacement=b=>replacedHouses.has(b.sourceOrdinal);
export function inConcourse(x,z){
  const dx=x-origin[0],dz=z-origin[1],u=dx*c+dz*s,v=-dx*s+dz*c;
  return ((u-119)/119)**2+(v/44)**2<1 || (Math.abs(u-119)<26 && Math.abs(v)<98);
}

// The oval and its two forecourts own their ground as well as the five
// approach links. Neither polygon reaches the park perimeter streets.
export function visitorGroundRings(){
  const oval=Array.from({length:96},(_,i)=>{
    const a=2*Math.PI*i/96;return world(119+119*Math.cos(a),44*Math.sin(a));
  });
  return [oval,[[93,-98],[145,-98],[145,98],[93,98]].map(([u,v])=>world(u,v))];
}

// Distances in metres, evaluated per pixel on the terrain that supplies wheel height.
// Edging is independent of the metre-resolution diffuse atlas on both tiers.
export function formalGround(base,detail,lawn){return Fn(()=>{
  const p=positionWorld.xz, out=base.toVar();
  If(p.sub(cameraPosition.xz).length().lessThan(560),()=>{
  const garden=p.sub(vec2(-5122.8,1787.7));
  If(garden.x.abs().lessThan(67).and(garden.y.greaterThan(22)).and(garden.y.lessThan(126)),()=>{
    const x=garden.dot(vec2(Math.cos(-.103),Math.sin(-.103))).abs();
    const z=garden.dot(vec2(-Math.sin(-.103),Math.cos(-.103)));
    // Width interpolates between the same five stations as the registered park walks.
    const w=z.sub(49).mul(1.4).clamp(0,7).add(z.sub(54).div(23).clamp(0,1).mul(2))
      .add(z.sub(77).div(29).clamp(0,1).mul(3)).sub(z.sub(106).div(16).clamp(0,1).mul(12));
    const path=x.sub(w).abs().sub(1.8).max(float(49).sub(z)).max(z.sub(122));
    const signed=garden.dot(vec2(Math.cos(-.103),Math.sin(-.103)));
    const sideWalk=signed.add(42).abs().sub(1.6).max(z.sub(60.5).abs().sub(34.5));
    const landing=signed.add(39.25).abs().sub(2.75).max(z.sub(26).abs().sub(1.6));
    const paved=path.min(z.sub(95).abs().sub(1.15).max(x.sub(50))).min(sideWalk).min(landing);
    out.assign(mix(out,mix(color(0xb9a78a),color(0x605846),smoothstep(-.21,-.17,paved)),smoothstep(-.015,.035,paved).oneMinus()));
  });
  const delta=p.sub(vec2(...origin)),u=delta.dot(vec2(c,s)),v=delta.dot(vec2(-s,c));
  If(u.greaterThan(-14).and(u.lessThan(256)).and(v.abs().lessThan(105)),()=>{
    const oval=vec2(u.sub(119).div(119),v.div(44)).length().sub(1).mul(44);
    const court=u.sub(119).abs().sub(26).max(v.abs().sub(98));
    const boundary=oval.min(court);
    const edging=smoothstep(-.38,-.33,boundary);
    const cross=u.sub(119).abs().sub(2.6).min(v.abs().sub(4));
    const grove=oval.add(4.5).max(cross.negate());
    const worn=smoothstep(-3,1,cross);
    const gravel=mix(color(0x97764e),color(0xb79871),worn).mul(detail.mul(.85).add(.34));
    const hedges=v.abs().sub(26).abs().sub(4.1).max(u.sub(119).abs().sub(77)).max(u.sub(119).abs().sub(10).negate());
    const planted=mix(gravel,mix(lawn,color(0x715f47),smoothstep(-.26,-.21,hedges)),smoothstep(-.02,.03,hedges).oneMinus());
    const row=v.div(2.4).floor();
    const joints=vec2(u.div(3.8).add(row.mul(.5)),v.div(2.4)).fract().sub(.5).abs();
    const seam=smoothstep(.481,.497,joints.x.max(joints.y));
    const flags=mix(color(0xa5a091),color(0x766e61),seam).mul(detail.mul(.42).add(.65));
    // The oval's edging colour continues as a 0.3 m band along both sides of the Academy walk.
    const walkEdge=u.sub(walkU).abs().sub(walkHalf+.15).abs().sub(.15).max(v.sub(walkFront)).max(oval.negate());
    const paving=mix(mix(planted,flags,smoothstep(-1,1,oval)),color(0x776a57),edging.max(smoothstep(-.015,.015,walkEdge).oneMinus()));
    out.assign(mix(out,paving,smoothstep(-.015,.035,boundary.min(walkEdge)).oneMinus()));
  });
  });
  return out;
})();}

export function buildConcourse(scene,city,light,foliage){
  const P=city.createLandmarkParts(), group=new THREE.Group();group.name='Music Concourse';scene.add(group);
  const ground=(u,v)=>city.Terrain.groundAt(...world(u,v));
  const mat=(color,roughness=.83,metalness=0)=>new THREE.MeshStandardNodeMaterial({color,roughness,metalness});
  const limestone=mat(0xd8c7a3),sandstone=mat(0xb19b7d),shadow=mat(0x85725e),bronze=mat(0x4c5140,.54,.38);
  // The Academy walk lies in the terrain's own planes: win the depth test as the hills paving does.
  limestone.polygonOffset=true;limestone.polygonOffsetFactor=-1;limestone.polygonOffsetUnits=-2;
  const water=mat(0x698e85,.18),spray=mat(0xc7d9d3,.32),wood=mat(0x694c35),leafDark=mat(0x415d34);
  const glazing=mat(0x586f73,.24,.16),steel=mat(0xb7b8aa,.53,.36),turf=city.createParkLawnMaterial(),slate=mat(0x444b49);
  const box=(m,u,y,v,w,h,d)=>P.box(m,...point(u,y,v),w,h,d,-direction);
  const cyl=(m,u,y,v,r0,r1,h,n=12)=>P.cyl(m,...point(u,y,v),r0,r1,h,n);
  const beam=(m,a,b,w,d=w,contact=false)=>P.beam(m,point(...a),point(...b),w,d,contact);
  const sprays=new THREE.MeshStandardNodeMaterial({color:0x718956,map:foliage,alphaTest:.32,side:THREE.DoubleSide,roughness:1});
  sprays.normalNode=normalViewGeometry;sprays.maskShadowNode=texture(foliage,uv()).a.greaterThan(.32);
  const card=new THREE.PlaneGeometry(1,1);const coords=card.getAttribute('uv');
  for(let i=0;i<coords.count;i++)coords.setXY(i,.085+coords.getX(i)*.90,.025+coords.getY(i)*.94);
  const unitBall=new THREE.IcosahedronGeometry(1,light?0:1);
  function crown(m,u,y,v,w,h,d){P.add(m,unitBall,P.at(...point(u,y,v),-direction,w,h,d),null,false);}
  // One reusable pollard: a battered pale bole, four pruning fists and fresh
  // sprays above them. The solid octagon uses the same root radius as the mesh.
  const tree=city.createLandmarkParts(),bark=mat(0xa29576),bud=new THREE.IcosahedronGeometry(1,0);
  tree.add(bark,new THREE.CylinderGeometry(.31,.46,3.3,8),P.at(0,1.5,0),null,false);
  for(let arm=0;arm<4;arm++){
    const a=arm*1.57+.25,x=1.24*Math.cos(a),z=1.24*Math.sin(a),y=3.65+(arm%3)*.28;
    tree.beam(bark,[0,2.45,0],[x,y,z],.39,.44,false);
    tree.add(bark,bud,P.at(x,y,z,a,.54,.48,.51),null,false);
    for(let k=0;k<(light?3:6);k++){
      const turn=a+k*2.4,ex=x+Math.cos(turn)*.75,ez=z+Math.sin(turn)*.75,ey=y+1.36+.32*(k%3);
      if(k<3)tree.beam(bark,[x,y,z],[ex,ey,ez],.12,.11,false);
      tree.add(sprays,card,P.at(ex,ey+.4,ez,turn,2.3,2.7,1,-.16-.28*(k%3)),null,false);
    }
  }
  const centres=[];
  for(let u=24;u<217;u+=7.5)for(let v=-33.75;v<36;v+=7.5){
    if(Math.abs(v)<10 || Math.abs(u-119)<9 || Math.abs(u-195)<3.7 || ((u-119)/110)**2+(v/40)**2>1)continue;
    const [x,z]=world(u,v),y=ground(u,v),yaw=u*.73+v;
    centres.push(P.at(x,y,z,yaw));
    const ring=Array.from({length:8},(_,j)=>({x:x+.46*Math.sin(yaw+j*Math.PI/4),z:z+.46*Math.cos(yaw+j*Math.PI/4)}));
    city.RideGeometry.addRegionalPrism(ring,y-.15,y+2.9,{support:false});
  }
  const template=new THREE.Group();tree.build(template,'Pollarded plane');
  for(const part of template.children){
    const batch=new THREE.InstancedMesh(part.geometry,part.material,centres.length);
    batch.name='Concourse pollards';batch.castShadow=true;batch.receiveShadow=true;
    centres.forEach((m,i)=>batch.setMatrixAt(i,m));group.add(batch);
  }
  // A compact, scalloped head above the pruning fists. Leaf clusters share
  // one lit, shadow-casting batch; Light uses just the central cluster.
  const cluster=new THREE.IcosahedronGeometry(1,0);
  const leaves=new THREE.MeshStandardNodeMaterial({color:0xffffff,roughness:.94});
  const lobes=light?1:4,crowns=new THREE.InstancedMesh(cluster,leaves,centres.length*lobes);
  const shades=[0x668d39,0x5c8739,0x73963e,0x537b32].map(hex=>new THREE.Color(hex));
  centres.forEach((root,i)=>{
    for(let j=0;j<lobes;j++){
      const a=j*Math.PI*2/3+.4,edge=j<3&&!light;
      const transform=P.at(edge ? .94*Math.cos(a) : 0,edge?5.48:5.94,edge ? .94*Math.sin(a) : 0,
        i*.7+j,edge?1.48:2.13,edge?1.21:1.55,edge?1.60:2.11);
      crowns.setMatrixAt(i*lobes+j,transform.premultiply(root));
      crowns.setColorAt(i*lobes+j,shades[(i+j)%shades.length]);
    }
  });
  crowns.name='Concourse pollard crowns';crowns.castShadow=true;crowns.receiveShadow=true;group.add(crowns);
  for(const [u,r] of [[57,5],[119,7],[182,5]]){
    const y=ground(u,0)+.19;
    cyl(sandstone,u,y-.48,0,r+.50,r+.50,.6,40);cyl(limestone,u,y+.12,0,r+.39,r+.22,.35,40);
    cyl(water,u,y+.47,0,r-.08,r-.08,.025,40);
    cyl(sandstone,u,y+.48,0,.94,.58,1.30);cyl(limestone,u,y+1.78,0,.63,1.75,.44,28);
    cyl(spray,u,y+2.22,0,.16,.04,1.34,8);
    for(let k=0;k<8;k++){
      const a=k*Math.PI/4,du=Math.cos(a),dv=Math.sin(a);
      for(let j=0;j<4;j++){
        const jet=t=>[u+du*(1.42+t*1.25),y+2.19+.42*t-2.12*t*t,dv*(1.42+t*1.25)];
        beam(spray,jet(j/4),jet((j+1)/4),.065);
      }
    }
  }
  // Stage-facing benches sit behind tree boles rather than blocking the
  // through aisles. The cross aisle at 119 and meadow exit at 195 stay open.
  const enamel=mat(0x325544);
  for(let u=40;u<=188;u+=15)for(const v of [-26.25,-18.75,18.75,26.25]){
    if(Math.abs(u-119)<10 || ((u-119)/105)**2+(v/38)**2>1)continue;
    const y=ground(u,v);
    for(const dv of [-.9,.9])box(bronze,u,y-.15,v+dv,.52,.65,.12);
    box(enamel,u,y+.46,v,.54,.12,2.52);
    for(const h of [.75,.99])box(enamel,u+.27,y+h,v,.10,.16,2.52);
  }
  const globe=mat(0xece1c7);globe.emissiveNode=color(0xffcb8e).mul(city.cityUniforms.uInteriorGlow);
  for(const u of [39,75,100,141,164,203])for(const v of [-5,5]){
    const y=ground(u,v);cyl(bronze,u,y-.18,v,.20,.09,4.2,8);
    crown(globe,u,y+4.25,v,.32,.44,.32);registerParkPool(city,...world(u,v));
  }
  const monument=ground(226,0);
  box(sandstone,226,monument-.2,0,4,.65,4);box(limestone,226,monument+.45,0,2.6,3.2,2.6);
  cyl(bronze,226,monument+3.65,0,.78,.43,2.0);crown(bronze,226,monument+5.93,0,.45,.52,.45);
  // The stage arch frames a recessed shell, with paired side colonnades.
  const stage=ground(0,0)+.85;
  box(sandstone,-1,stage-2,0,14,2,51);
  box(shadow,-6,stage,0,2,18,24);
  for(const side of [-1,1]){
    box(limestone,-1,stage,side*10,11,15.8,4);
    for(const col of [13.5,17.5,21.5,25.5]){
      cyl(limestone,3.5,stage,side*col,.82,.68,7.8,16);
      cyl(sandstone,3.5,stage+7.8,side*col,.95,.97,.55,16);
    }
    box(limestone,-.6,stage+8.35,side*19.5,10.8,1.4,15.4);
    box(sandstone,-.6,stage+9.75,side*19.5,11.2,.45,15.8);
  }
  // Receding arch mouldings and the coffered inner vault give the shell
  // depth even in the shadow of the cornice. Pilasters flank the stage.
  for(let row=0;row<5;row++){
    const radius=8.18-row*.26,u=3.9-row*2.05;
    for(let i=0;i<20;i++){
      const a=Math.PI*i/20,b=Math.PI*(i+1)/20;
      const arch=t=>[u,stage+6.9+radius*Math.sin(t),radius*Math.cos(t)];
      beam(sandstone,arch(a),arch(b),.35,.34);
      if(row<4 && i%2===0)beam(sandstone,arch(a),[u-2.05,stage+6.9+(radius-.26)*Math.sin(a),(radius-.26)*Math.cos(a)],.20);
    }
  }
  for(const side of [-1,1])for(const v of [9.4,11.45]){
    cyl(sandstone,4.65,stage,side*v,1.02,.96,.72,16);
    cyl(limestone,4.65,stage+.72,side*v,.73,.63,13.85,20);
    cyl(sandstone,4.65,stage+14.57,side*v,.93,.99,.85,18);
  }
  for(let i=0;i<22;i++){
    const a=i*Math.PI/22,b=(i+1)*Math.PI/22;
    beam(limestone,[4.35,stage+6.9+8.7*Math.sin(a),8.7*Math.cos(a)],
      [4.35,stage+6.9+8.7*Math.sin(b),8.7*Math.cos(b)],1.48,1.36);
  }
  box(limestone,-.7,stage+15.6,0,11.8,2.8,24.6);box(sandstone,-.7,stage+18.4,0,12.3,.65,25.4);
  // Real depression in the DEM. Flanking ramp and stair each interpolate their
  // two ground levels. Physical ramp is one plane; treads stand on this plane.
  function access(side){
    const outer=55,inner=34,lo=ground(119,inner*side)+.16,hi=Math.max(ground(119,outer*side)+.10,lo+.65);
    const ramp=(u0,u1)=>{
      const a=point(u0,lo,inner*side),b=point(u1,lo,inner*side),e=point(u0,hi,outer*side),d=point(u1,hi,outer*side);
      const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(side>0?[...a,...e,...b,...b,...e,...d]:[...a,...b,...e,...b,...d,...e],3));g.computeVertexNormals();return g;
    };
    P.add(limestone,ramp(113,118));P.body(limestone,ramp(118,126));
    // The two sides of a wide crest do not meet the sloping boulevard at
    // the same elevation. Fade the plane into the DEM across the whole mouth.
    for(const [station,level,end] of [[inner,lo,inner-4],[outer,hi,outer+6]]){
      const vertices=[];
      for(let u=113;u<126;u++){
        const a=point(u,level,station*side),b=point(u+1,level,station*side);
        const d=point(u+1,ground(u+1,end*side)-.035,end*side),e=point(u,ground(u,end*side)-.035,end*side);
        vertices.push(...((end-station)*side>0?[...a,...e,...b,...b,...e,...d]:[...a,...b,...e,...b,...d,...e]));
      }
      const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));g.computeVertexNormals();P.add(limestone,g);
    }
    for(let i=0;i<16;i++){
      const t=(i+.5)/16,level=lo+(hi-lo)*(i+1)/16;
      P.add(sandstone,new THREE.BoxGeometry(8,.32,21/16),P.at(...point(122,level-.16,side*(inner+21*t)),-direction),null,false);
    }
  }
  access(-1);access(1);
  // Low balustrades line the upper promenade. Leave a broad opening beside
  // both access ramps, so coming off a stair never puts a rail across the exit.
  // The Academy steps pass through the east run: it ends at a post against each cheek.
  const runs=[[-1,50,89],[-1,149,185],[1,50,89],[1,149,walkU-walkHalf-.5],[1,walkU+walkHalf+.5,185]];
  for(const [sign,u0,u1] of runs){
    const v=sign*49,base=u=>ground(u,v),step=(u1-u0)/Math.round((u1-u0)/3);
    for(let k=0,n=Math.round((u1-u0)/step);k<=n;k++){
      const u=u0+k*step,y=base(u);box(limestone,u,y-.25,v,.37,1.13,.38);
      if(k<n){beam(limestone,[u,y+.88,v],[u+step,base(u+step)+.88,v],.23,.52,true);
        beam(sandstone,[u,y+.22,v],[u+step,base(u+step)+.22,v],.28,.44,true);}
    }
  }
  // Academy footprint from regional ordinal 85625. The lobby faces the oval;
  // canopy, thin posts and clerestory sit in front of the planted roof hills.
  const dx=-5629-origin[0],dz=2108-origin[1];
  const au=dx*c+dz*s,av=-dx*s+dz*c,ay=ground(au,av)-1.5;
  // Seat the visible lobby at its own forecourt elevation. Extend the walls
  // down to the hillside datum instead of burying the entrance glazing.
  const threshold=ground(au,av-64)+.85;
  const sill=du=>threshold+.025*du;
  box(glazing,au,ay,av,157,12,127);box(steel,au,ay+12,av,162,.65,132);
  box(turf,au,ay+12.65,av,156,.46,126);
  for(const [du,dv,ru,rv,h] of [[-47,-32,23,21,10.1],[15,-37,25,22,11.2],[-14,5,19,19,7.4],[43,11,17,17,6.2],[-53,24,16,17,5.4],[4,39,15,14,5],[58,-32,13,14,4.8]]){
    const cap=new THREE.SphereGeometry(1,light?20:32,12,0,Math.PI*2,0,Math.PI/2);
    P.add(turf,cap,P.at(...point(au+du,ay+13.05,av+dv),-direction,ru,h,rv));
    for(let j=0;j<7;j++){
      const a=j*2.4,r=.23+.051*j,ox=ru*r*Math.cos(a),oz=rv*r*Math.sin(a),top=ay+13.05+h*Math.sqrt(1-r*r);
      cyl(steel,au+du+ox,top-1.04,av+dv+oz,2.05,2.05,1.30,14);
      cyl(glazing,au+du+ox,top+.26,av+dv+oz,1.85,1.85,.12,14);
    }
  }
  box(steel,au,threshold+4.5,av-66,148,.53,11);
  for(let i=-72;i<=72;i+=6){box(steel,au+i,ay,av-63.55,.24,12,.28);if(i%12===0)cyl(steel,au+i,ay,av-70,.22,.20,threshold+4.5-ay);}
  for(const y of [3.8,7.6])box(steel,au,ay+y,av-63.58,155,.16,.32);
  for(let u=-70;u<=70;u+=4)box(glazing,au+u,threshold+5.04,av-66,3.86,.09,10.6);
  // One cross-section from the forecourt to the doors. The six-metre mouth
  // meets the existing grade; the limestone fans out to the full landing.
  const rise=sill(12)-ground(au+12,av-99)-.045;
  const paving=[],banks=[];
  // The park DEM is an 8 m world-aligned grid. Sample the actual two support
  // triangles rather than the bilinear landscaping height at a pavement join.
  function facetHeight(x,z){
    const x0=Math.floor(x/8)*8,z0=Math.floor(z/8)*8,tx=(x-x0)/8,tz=(z-z0)/8;
    const h=(dx,dz)=>city.Terrain.groundAt(x0+dx,z0+dz);
    const east=h(8,0),north=h(0,8);
    return tx+tz<=1?(1-tx-tz)*h(0,0)+tx*east+tz*north:
      (tx+tz-1)*h(8,8)+(1-tx)*north+(1-tz)*east;
  }
  function apronRow(dv){
    const spread=Math.min(1,(dv+99)/27);
    const left=9-30*spread,right=15+6*spread;
    function pavedPoint(u){
      const p=point(au+u,sill(u)-rise*Math.max(0,(-66-dv)/33),av+dv);
      if(dv===-99)p[1]=facetHeight(p[0],p[2]);
      return p;
    }
    const bankPoint=u=>point(au+u,ground(au+u,av+dv)+.045,av+dv);
    return [bankPoint(left-6),pavedPoint(left),pavedPoint(right),bankPoint(right+6)];
  }
  function mesh(material,vertices,contact){
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
    geometry.computeVertexNormals();P.add(material,geometry,null,null,contact);
  }
  const between=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
  function skirt(a,b){
    const foot=p=>[p[0],Math.min(p[1],facetHeight(p[0],p[2]))-.45,p[2]];
    mesh(sandstone,[...a,...b,...foot(a),...b,...foot(b),...foot(a)],false);
  }
  const hedge=mat(0x52683b),shoot=mat(0x637b42);
  const rows=[-99,-93,-90,-87,-84,-81,-78,-75,-72,-69,-66,-63];
  for(let j=1;j<rows.length;j++){
    const front=apronRow(rows[j-1]),back=apronRow(rows[j]);
    const [a,b]=front.slice(1,3),[d,e]=back.slice(1,3);
    if(j===1){
      // The western end of the mouth crosses a terrain facet boundary.
      const mid=between(a,b,.25);mid[1]=facetHeight(mid[0],mid[2]);
      paving.push(...a,...d,...mid,...mid,...d,...e,...mid,...e,...b);
    }else if(j===rows.length-1){
      const mid=between(d,e,.5);
      paving.push(...a,...d,...mid,...a,...mid,...b,...b,...mid,...e);
      skirt(e,d);
    }else paving.push(...a,...d,...b,...b,...d,...e);
    for(const i of [0,2]){
      banks.push(...front[i],...back[i],...front[i+1],...front[i+1],...back[i],...back[i+1]);
      const inner=i===0?1:2,outer=i===0?0:3;
      const bed=(row,t,lift)=>{const p=between(row[inner],row[outer],t);p[1]+=lift;return p;};
      // Offset the edging into the bed. Overlapping evergreen crowns cover a
      // continuous solid hedge core; there is no opening onto the side slope.
      function edging(material,start,width,height,depth){
        function corner(row,offset){
          const p=bed(row,offset/6,0);p[1]=row[inner][1]+height;return p;
        }
        const rim=[corner(front,start),corner(back,start),corner(back,start+width),corner(front,start+width)];
        if(i===0)rim.reverse();
        const vertices=[...rim[0],...rim[1],...rim[2],...rim[0],...rim[2],...rim[3]];
        const foot=p=>[p[0],p[1]-depth,p[2]];
        for(let k=0;k<4;k++){
          const a=rim[k],b=rim[(k+1)%4];
          vertices.push(...b,...a,...foot(a),...b,...foot(a),...foot(b));
        }
        mesh(material,vertices,{sides:{sliceHeight:.15,maxSlices:16}});
      }
      edging(sandstone,0,.24,.135,.55);
      edging(hedge,.28,1.27,.51,1.12);
      const count=Math.ceil(Math.hypot(back[inner][0]-front[inner][0],back[inner][2]-front[inner][2])/1.1);
      for(let k=0;k<count;k++)for(const t of [.18,.48,.76]){
        const p=between(bed(front,t,.27),bed(back,t,.27),(k+.5)/count);
        P.add((k+j)%3?hedge:shoot,unitBall,P.at(...p,k*.8+j,1.03,.54+.09*Math.sin(k+j),1.06),null,false);
      }
      if(i===0)skirt(back[outer],front[outer]);else skirt(front[outer],back[outer]);
      if(j===1)skirt(front[i],front[i+1]);
      if(j===rows.length-1)skirt(back[i+1],back[i]);
    }
  }
  mesh(limestone,paving);mesh(turf,banks);
  // The walk from the oval's paved edge to the mouth's outer row, up the bowl's bank by a
  // flight of steps (the Concourse is a sunken bowl; the way up to the Academy is steps).
  // The two walks are clipped into the triangles of the 8 m ground this tier draws and
  // rides, so they lie in its planes (no lip; the wheel rides the terrain they cover).
  const data=city.DATA.fullRegion ?? city.DATA.lightTerrain, g=data?.city;
  if(g){
    const grid={x0:g.x0,z0:g.z0,step:g.step,w:g.w??g.nx,h:g.h??g.nz,heights:g.heights??g.h};
    const drawn=(u,v)=>{const [x,z]=world(u,v);return lightHeight(grid,x,z);};
    const walk=[];
    const pave=ring=>drape(new Float32Array(ring),grid,[],(poly,y)=>{
      const tris=THREE.ShapeUtils.triangulateShape(poly.map(([x,z])=>new THREE.Vector2(x,z)),[]);
      for(const [a,b,d] of tris){
        const pa=poly[a],pb=poly[b],pd=poly[d],up=(pb[1]-pa[1])*(pd[0]-pa[0])-(pb[0]-pa[0])*(pd[1]-pa[1])>0;
        for(const q of up?[pa,pb,pd]:[pa,pd,pb])walk.push(q[0],y(q[0],q[1]),q[1]);
      }
    });
    const L=walkU-walkHalf,R=walkU+walkHalf,first=FLIGHTS[0],last=FLIGHTS.at(-1),top=last.head+last.landing;
    const lower=[];
    for(let k=0;k<=12;k++){const u=L+k*walkHalf/6;lower.push(...world(u,ovalEdge(u)));}
    lower.push(...world(R,first.foot),...world(L,first.foot));
    pave(lower);pave([...world(L,top),...world(R,top),...world(R,walkFront),...world(L,walkFront)]);
    if(walk.length)mesh(limestone,walk,false);
    // Risers of about 16 cm; each flight ends on a level landing, the last one's back edge
    // on the upper walk. The two edges follow the ground's own cross fall, so every tread
    // and landing stands on (or just above) the bank it covers.
    const quad=(a,b,d,e)=>[...a,...b,...d,...a,...d,...e];
    const slab=(corners,bottom)=>{ // corners: top ring (x,y,z), counter-clockwise seen from above
      const v=quad(corners[0],corners[1],corners[2],corners[3]);
      for(let k=0;k<4;k++){
        const p=corners[k],q=corners[(k+1)%4];
        v.push(...quad(q,p,[p[0],bottom,p[2]],[q[0],bottom,q[2]]));
      }
      return v;
    };
    const ccw=ring=>{const [a,b,d]=ring,up=(b[2]-a[2])*(d[0]-a[0])-(b[0]-a[0])*(d[2]-a[2]);return up>0?ring:ring.slice().reverse();};
    const low=Math.min(drawn(L,first.foot),drawn(R,first.foot))-.35;
    // Riding support along the nosing lines: per edge, (v, y) breakpoints from one tread's
    // run before each first riser up through its noses to the landing, level across it.
    const line={l:[],r:[]},treads=[];
    let base={l:drawn(L,first.foot),r:drawn(R,first.foot)};
    for(const [f,flight] of FLIGHTS.entries()){
      const {foot,head,landing}=flight,back=head+landing;
      const end={l:drawn(L,back),r:drawn(R,back)};
      const risers=Math.max(2,Math.round(((end.l-base.l)+(end.r-base.r))/2/.16)),run=(head-foot)/(risers-1);
      for(let i=1;i<=risers;i++){
        let l=base.l+(end.l-base.l)*i/risers,r=base.r+(end.r-base.r)*i/risers;
        const v0=foot+(i-1)*run,v1=i===risers?back:foot+i*run;
        let lift=0;
        for(let k=0;k<=12;k++)for(const t of [0,.5,1]){
          const u=L+k*walkHalf/6,v=v0+(v1-v0)*t;
          lift=Math.max(lift,drawn(u,v)+.005-(l+(r-l)*k/12));
        }
        if(i<risers){l+=lift;r+=lift;}
        const ring=ccw([point(L,l,v0),point(R,r,v0),point(R,r,v1),point(L,l,v1)]);
        // Top and riser only: the cheeks hide the ends, the next riser the back.
        const a=point(L,l,v0),b=point(R,r,v0),down=p=>[p[0],Math.min(low,base.l,base.r)-.05,p[2]];
        const toward=point(walkU,0,v0-1),mid=point(walkU,0,v0);
        const outward=(toward[0]-mid[0])*((b[2]-a[2]))-(toward[2]-mid[2])*(b[0]-a[0]);
        treads.push(...quad(ring[0],ring[1],ring[2],ring[3]),...(outward>0?quad(a,b,down(b),down(a)):quad(b,a,down(a),down(b))));
        city.sfStairs?.remember(ring.map(([x,,z])=>({x,z})),Math.max(l,r));
      }
      for(const e of ['l','r'])line[e].push([foot-run,base[e]],[head,end[e]]);
      base=end;
    }
    for(const e of ['l','r'])line[e].push([top,base[e]]);
    mesh(limestone,treads,false);
    const stations=line.l.map(([v])=>v),support=[];
    for(let k=1;k<stations.length;k++){
      const a=stations[k-1],b=stations[k];
      if(b-a<1e-6)continue;
      const ring=ccw([point(L,line.l[k-1][1],a),point(R,line.r[k-1][1],a),point(R,line.r[k][1],b),point(L,line.l[k][1],b)]);
      support.push(...ring[0],...ring[1],...ring[2],...ring[0],...ring[2],...ring[3]);
    }
    city.RideGeometry?.addTriangles(support,null,'pavement',{source:'gg-academy-steps',replacesTerrain:true});
    // Limestone cheeks each side, a quarter-metre over the nosing line, solid as drawn.
    for(const side of [-1,1]){
      const inner=side<0?L:R,outer=inner+side*.3,pts=side<0?line.l:line.r,cheek=[];
      for(let k=1;k<pts.length;k++){
        const [a,ya]=pts[k-1],[b,yb]=pts[k];
        if(b-a<1e-6)continue;
        const ring=ccw([point(inner,ya+.25,a),point(outer,ya+.25,a),point(outer,yb+.25,b),point(inner,yb+.25,b)]);
        cheek.push(...slab(ring,low));
      }
      mesh(limestone,cheek);
    }
    const previous=city.Terrain.parkPathAt;
    city.Terrain.parkPathAt=(x,z)=>{
      const dx=x-origin[0],dz=z-origin[1],u=dx*c+dz*s,v=-dx*s+dz*c;
      return Math.abs(u-walkU)<=walkHalf && v<=walkFront && v>=ovalEdge(u)-.5 || (previous?.(x,z) ?? false);
    };
  }
  for(let i=-18;i<=18;i+=3){
    const x=au+i;box(glazing,x,sill(i),av-64.0,2.7,4.2,.45);
    box(steel,x,sill(i)+1.6,av-64.26,2.58,.14,.09);
  }
  // Tea Garden entrance, west of the bandshell. Curved eaves built along the
  // ridge; a timber gate, rather than a solid box across the entrance.
  const gu=0,gv=-60,gy=ground(gu,gv);
  for(const u of [-3.1,3.1]){
    cyl(wood,gu+u,gy-.35,gv,.36,.32,4.28,12);
    box(wood,gu+u,gy+3.25,gv,1.48,.30,1.32);
  }
  box(wood,gu,gy+3.92,gv,8,.4,2.6);
  // P13: enclosed gallery over the through-gate, balcony and deep brackets.
  box(wood,gu,gy+4.32,gv,7,1.38,2.3);
  for(let i=-3;i<=3;i++)for(const side of [-1,1]){
    box(wood,gu+i,gy+5.7,gv+side*.8,.30,.38,1.45);
    beam(wood,[gu+i,gy+5.84,gv+side*.84],[gu+i,gy+6.19,gv+side*1.95],.26);
    // This rafter bears on the gallery bracket and meets the ridge beam.
    beam(wood,[gu+i,gy+6.33,gv+side*1.94],[gu+i*.72,gy+7.76,gv],.21,.25);
  }
  for(const side of [-1,1]){
    box(wood,gu,gy+6.15,gv+side*1.94,8.8,.34,.36);
    for(let i=-4;i<=4;i++)box(wood,gu+i*.87,gy+4.32,gv+side*1.43,.1,.87,.1);
    box(wood,gu,gy+5.14,gv+side*1.43,7.6,.13,.14);
  }
  for(let i=-5;i<5;i++)for(const side of [-1,1]){
    const eave=x=>gy+6.32+.55*(Math.abs(x)/5)**3;
    const ridge=x=>point(gu+x*.72,gy+7.86,gv);
    const tip=x=>point(gu+x,eave(x),gv+side*2.2);
    const vs=[tip(i),tip(i+1),ridge(i),ridge(i+1)];
    for(let tile=0;tile<3;tile++){const station=i+tile/3;beam(slate,ridge(station),tip(station),.08,.12);}
    if(i===-5||i===4){
      const x=i===-5?-5:5,hip=new THREE.BufferGeometry();
      hip.setAttribute('position',new THREE.Float32BufferAttribute([...tip(x),...ridge(x),...point(gu+x,eave(x),gv)],3));
      hip.computeVertexNormals();P.add(slate,hip,null,null,false);
    }
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute([ ...vs[0],...vs[2],...vs[1],...vs[1],...vs[2],...vs[3]],3));g.computeVertexNormals();slate.side=THREE.DoubleSide;P.add(slate,g,null,null,false);
  }
  box(wood,gu,gy+7.73,gv,7.50,.26,.40);
  for(const side of [-1,1]){
    box(wood,gu+side*8.3,gy-.44,gv,8.3,1.90,.28);
    box(slate,gu+side*8.3,gy+1.46,gv,8.6,.22,.63);
    for(let j=0;j<15;j++)box(wood,gu+side*(4.3+j*.54),gy-.40,gv+.18,.12,1.90,.10);
    beam(wood,[gu+side*3.1,gy+2.85,gv],[gu+side*4.65,gy+4.16,gv],.22);
    const u=gu+side*10,v=gv+2.4,y=ground(u,v);
    cyl(wood,u,y-.25,v,.30,.18,3.5,9);
    for(let k=0;k<5;k++){const du=Math.cos(k*2.4)*1.15,dv=Math.sin(k*2.4)*1.1;
      beam(wood,[u,y+1.6,v],[u+du,y+2.46+k*.36,v+dv],.22);
      crown(leafDark,u+du,y+2.62+k*.36,v+dv,1.63,.48,1.24);
    }
  }
  P.build(group,'Golden Gate Park · Music Concourse');
  // Meshes were gathered in world coordinates; using the centre as the LOD
  // origin requires an equal inverse translation on both child groups.
  const lod=new THREE.LOD(),far=new THREE.Group(),outline=city.createLandmarkParts();
  lod.name='Park visitor landmark LOD';lod.autoUpdate=false;lod.position.set(...point(112,72,0));
  group.position.copy(lod.position).negate();far.position.copy(group.position);
  function mass(m,u,y,v,w,h,d){outline.add(m,new THREE.BoxGeometry(w,h,d),outline.at(...point(u,y+h/2,v),-direction),null,false);}
  mass(turf,au,ay,av,157,13.6,128);mass(limestone,-1,stage,0,13,17.8,25);
  for(const side of [-1,1])mass(sandstone,-1,stage,side*19,11,9,14);
  for(const du of [-41,28])outline.add(turf,unitBall,outline.at(...point(au+du,ay+13.05,av-24),-direction,26,8.5,22),null,false);
  outline.build(far,'park silhouette: museum and stage',{shadow:false});
  lod.addLevel(group,0);lod.addLevel(far,475);scene.add(lod);return lod;
}
