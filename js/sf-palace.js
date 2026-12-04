(function () {
// The SF16 footprint supplies the two pergola centre lines and rectangular end courts.
// X and Z below are relative to the landmark pin; heights are above its NAVD88 base.
const city = window.NYC;
const tau = 2*Math.PI, octant=tau/8;
const arms = [
  [[-36,-26],[-34,-38],[-30,-49],[-25,-59],[-18,-68],[-11,-75],[-2,-81],[7,-83],[16,-84]],
  [[-28,32],[-22,43],[-15,52],[-7,60],[3,67],[13,72],[23,75],[34,73],[39,72]],
];
const pierFootRadius=4.6, columnFootRadius=1.2;
function piers() {
  return Array.from({length:8},(_,i)=>{
    const angle=.215+octant*i;
    return {angle,x:-1.4+24*Math.cos(angle),z:.1+24*Math.sin(angle)};
  });
}
function stations(path) {
  return path.map(([x,z],i)=>{
    const prev=path[Math.max(0,i-1)], next=path[Math.min(i+1,path.length-1)];
    const before=Math.hypot(x-prev[0],z-prev[1])||1,after=Math.hypot(next[0]-x,next[1]-z)||1;
    const dx=(x-prev[0])/before+(next[0]-x)/after,dz=(z-prev[1])/before+(next[1]-z)/after,len=Math.hypot(dx,dz);
    const offset=i===0||i===path.length-1?2.85:2.85/Math.max(.65,len/2);
    return [-1,1].map(sign=>({x:x-sign*dz/len*offset,z:z+sign*dx/len*offset}));
  });
}
city.palacePlan={piers,arms,stations,pierFootRadius,columnFootRadius};
// SF16 hall, pergola and terminal features in the original regional manifest order.
city.palaceBuildingIds=new Set([61298,61299,61347,61348,61350,61351,61609,61610,61611,61612]);
city.buildPalace=function(P,site,f,{std,localRing}) {
  const T=city.THREE, light=city.worldTier==='light';
  function finish(color,strength) {
    const mat=std(color,.89,0);
    if(city.cityUniforms){
      const {TSL:S}=city, pos=S.positionWorld, h=pos.y.sub(site.base);
      const night=S.smoothstep(.48,1.32,city.cityUniforms.uInteriorGlow);
      const ax=pos.x.add(4081.4),az=pos.z.add(1575.7),radius=S.vec2(ax,az).length();
      const bearing=S.atan(az,ax).sub(.215),pier=S.cos(bearing.mul(8)).mul(.5).add(.5);
      const rotunda=S.smoothstep(29,39,radius).oneMinus();
      const pool=pier.mul(.68).add(.32).mul(rotunda).add(rotunda.oneMinus().mul(.37));
      const drop=S.smoothstep(3,49,h).oneMinus().mul(.85).add(.15);
      const inner=S.smoothstep(17,25,radius).oneMinus().mul(S.smoothstep(25,40,h));
      const facing=S.smoothstep(-.16,.85,S.normalWorld.x.mul(.82).add(S.normalWorld.z.mul(.55)))
        .mul(.84).add(.16);
      mat.emissiveNode=S.color(color).mul(S.vec3(1,.54,.20)).mul(night).mul(strength*2.15)
        .mul(pool.mul(drop).mul(facing).add(inner.mul(.62)));
    }
    return mat;
  }
  const stone=finish(0xbc905e,1.36),trim=finish(0xd8ad77,1.6);
  const shaft=finish(0xa05e44,1.12),clay=finish(0xd5a18a,.74),shade=finish(0x89674c,.96);
  const cube=new T.BoxGeometry(),sphere=new T.SphereGeometry(1,8,5), cap=new T.SphereGeometry(1,light?24:64,light?6:16,0,tau,0,Math.PI/2);
  const decor=(mat,geo,m)=>P.add(mat,geo,m,null,false);
  const box=(mat,x,y,z,w,h,d,yaw=0)=>decor(mat,cube,P.at(x,y+h/2,z,yaw,w,h,d));
  function band(mat,a,b,y,h,w) {
    const dx=b.x-a.x,dz=b.z-a.z;
    box(mat,(a.x+b.x)/2,y,(a.z+b.z)/2,Math.hypot(dx,dz)+.11,h,w,-Math.atan2(dz,dx));
  }
  function ring(mat,r,y,h,w) {
    const corners=piers().map(({angle})=>({x:-1.4+r*Math.cos(angle),z:.1+r*Math.sin(angle)}));
    corners.forEach((p,i)=>band(mat,p,corners[(i+1)%8],y,h,w));
  }
  function lathe(mat,x,y,z,profile,n) {
    decor(mat,new T.LatheGeometry(profile.map(([r,h])=>new T.Vector2(r,h)),n),P.at(x,y,z));
  }
  function column(x,z,base,top,r,paint) {
    const h=top-base,sides=light?8:20;
    const foot=r*1.37;
    // Solid, load-bearing plinth and shaft. One footprint under each individual column.
    P.box(stone,x,base-1,z,2*foot,1+h*.07,2*foot);
    // A three-band envelope differs from the tapered stone by at most 5.6 cm
    // on the largest shaft. Use it on both tiers; the plinth keeps its own box.
    const shaftGeometry=new T.CylinderGeometry(r*.86,r,h*.84,sides);
    P.add(paint,shaftGeometry,P.at(x,base+h*.49,z),null,{sides:{maxSlices:3}});
    lathe(trim,x,base+h*.91,z,[[r*.86,0],[r*.91,h*.022],[r*1.31,h*.055],[r*1.5,h*.062],[r*1.26,h*.07],[r*1.46,h*.08]],sides);
    box(trim,x,base+h*.99,z,2.72*r,h*.01,2.72*r);
    if(light)return;
    // Leaf tips curl out beneath the broad abacus; small flutes are part of the shaft colour.
    for(let j=0;j<8;j++){
      const t=j*tau/8,dx=Math.cos(t),dz=Math.sin(t);
      decor(stone,sphere,P.at(x+dx*r,base+h*.95,z+dz*r,-t,.34*r,.039*h,.29*r));
    }
    for(let j=0;j<16;j++){
      const t=j*tau/16;
      const p=(rr,yy)=>[x+rr*Math.cos(t),yy,z+rr*Math.sin(t)];
      P.beam(paint,p(r*.997,base+h*.075),p(.86*r,base+h*.905),r*.085,r*.105,false);
    }
  }
  const robe=new T.CylinderGeometry(.48,.78,1,8), hood=new T.SphereGeometry(1,8,5);
  function figure(x,y,z,bearing,scale,lean){
    const cs=Math.cos(bearing),sn=Math.sin(bearing);
    const point=(u,h,v)=>[x+scale*(u*cs-v*sn),y+h*scale,z+scale*(u*sn+v*cs)];
    decor(trim,robe,P.at(...point(0,1.1,0),-bearing,.8*scale,2.2*scale,.70*scale,0,lean));
    decor(trim,hood,P.at(...point(-lean,2.28,0),-bearing,.46*scale,.61*scale,.67*scale));
    decor(stone,hood,P.at(...point(-lean*2,3.02,0),-bearing,.35*scale,.46*scale,.33*scale));
    for(const side of [-1,1])P.beam(trim,point(-lean,2.53,side*.48),point(-lean-.32,1.76,side*.36),.32*scale,.33*scale,false);
  }
  const vertices=piers();
  for(let i=0;i<8;i++){
    const a=vertices[i], b=vertices[(i+1)%8],cs=Math.cos(a.angle),sn=Math.sin(a.angle);
    P.box(stone,a.x,-1,a.z,6.2,27,6.2,-a.angle);
    for(const side of [-1,1]){
      const x=a.x+cs*2.85-sn*side*1.65,z=a.z+sn*2.85+cs*side*1.65;
      column(x,z,0,31.5,1.18,shaft);
    }
    const dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz),yaw=-Math.atan2(dz,dx);
    const arch=new T.Shape(),r=len/2-2.7,spring=20.5;
    arch.moveTo(-len/2,spring);arch.lineTo(-r,spring);arch.absarc(0,spring,r,Math.PI,0,true);
    arch.lineTo(len/2,spring);arch.lineTo(len/2,32.2);arch.lineTo(-len/2,32.2);arch.closePath();
    const extrusion=new T.ExtrudeGeometry(arch,{depth:5.2,bevelEnabled:false,curveSegments:light?6:18});
    extrusion.translate(0,0,-2.6);decor(stone,extrusion,P.at((a.x+b.x)/2,0,(a.z+b.z)/2,yaw));
    const bearing=a.angle+octant/2, ux=Math.cos(bearing),uz=Math.sin(bearing);
    function tablet(mat,rad,y,w,h,d){box(mat,-1.4+rad*ux,y,.1+rad*uz,w,h,d,Math.PI/2-bearing);}
    tablet(shade,24.42,34,13,5.4,.35);
    if(!light){
      tablet(shade,24.64,34.4,12.3,4.55,.28);
      for(let j=-2;j<=2;j++){
        const u=j*2.05,x=-1.4+24.87*ux-u*uz,z=.1+24.87*uz+u*ux;
        figure(x,34.68,z,bearing,1.16,.12*Math.sin(j+1));
      }
    }
    box(trim,a.x,32.2,a.z,5.9,8.65,6.1,-a.angle);
  }
  ring(stone,24,32,8.3,4.2);ring(trim,24,31.45,.8,5.4);ring(trim,24,39.7,.8,5.2);
  // Closed shell above the arches, with an open concave interior rather than a horizontal lid.
  clay.side=T.DoubleSide;decor(clay,cap,P.at(-1.4,40.45,.1,0,24.35,8.55,24.35));
  if(!light){
    const inner=finish(0xe3c696,1.48);inner.side=T.BackSide;
    decor(inner,cap,P.at(-1.4,39.98,.1,0,23.7,8.42,23.7));
    // Hexagonal coffers are open wells. Their proud lips narrow to a recessed
    // plaster centre on the ellipsoid; side faces catch light from the arches.
    const faces=[],lips=[];
    function ceiling(r,a,inset){return [-1.4+r*Math.cos(a),39.98+8.42*Math.sqrt(Math.max(0,1-(r/23.7)**2))-inset,.1+r*Math.sin(a)];}
    for(const [mid,dr,count,phase] of [[6,4.7,8,0],[14,4.9,12,.5],[20.7,2.9,16,0]]){
      for(let j=0;j<count;j++){
        const angle=tau*(j+phase)/count;
        const hex=(size,depth)=>Array.from({length:6},(_,k)=>{
          const t=k*tau/6;return ceiling(mid+Math.cos(t)*dr*size,angle+Math.sin(t)*Math.PI/count*size,depth);
        });
        const edge=hex(.998,1.25),mouth=hex(.82,1.25),back=hex(.67,.28);
        for(let k=0;k<6;k++){const n=(k+1)%6;
          lips.push(...edge[k],...edge[n],...mouth[n],...edge[k],...mouth[n],...mouth[k]);
          faces.push(...mouth[k],...mouth[n],...back[n],...mouth[k],...back[n],...back[k]);
        }
      }
    }
    for(const [data,mat] of [[faces,shade],[lips,trim]]){
      const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(data,3));geo.computeVertexNormals();mat.side=T.DoubleSide;decor(mat,geo,null);
    }
  }
  // Terminal groups flank the two return walks; the long arms are open between their beams.
  for(const [index,arm] of arms.entries()){
    const sign=index===0?-1:1;
    const end=arm[arm.length-1], endCourt=[[end[0]-13,end[1]+sign*12],[end[0]-11,end[1]+sign*25],[end[0]+4,end[1]+sign*25],end];
    {
      // Use one pair at the elbow, with its axis bisecting the turn. Two
      // perpendicular terminal pairs here used to block each other’s aisle.
      const path=[...arm,...endCourt.slice(0,-1).reverse()];
      const pairs=stations(path);
      pairs.forEach((pair,i)=>{
        pair.forEach((p,j)=>{
          column(p.x,p.z,0,15,.85,shaft);
          if(i){band(stone,pairs[i-1][j],p,15,1.2,1.85);band(trim,pairs[i-1][j],p,16.2,.36,2.05);}
        });
        band(stone,pair[0],pair[1],15,.9,1.6);
        if(i===0||i===pairs.length-1||i===arm.length-1||i===arm.length+1||i===3){
          for(const {x,z} of pair){
            box(trim,x,16.55,z,2.95,.45,3.05);box(stone,x,17,z,2.75,2.85,2.85);box(trim,x,19.85,z,3.05,.4,3.15);
            if(!light)for(const dx of [-1,1])for(const dz of [-1,1])figure(x+dx*1.34,16.92,z+dz*1.36,Math.atan2(dz,dx),.98,.22);
          }
        }
      });
    }
  }
  // Semicircular exhibition hall, one solid ring strip from the committed mapped outline.
  const hall=site.parts.find(p=>p.h===15 && p.rings[0].length>100);
  if(hall){const outline=localRing(f,hall.rings[0]);const facade=std(0xab947b,.96,0);P.prism(facade,outline,-1,13.9);P.prism(shade,outline,13.9,15);
    for(let i=0;i<outline.length;i++){
      const a=outline[i],b=outline[(i+1)%outline.length],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
      // First exterior wall seen from the garden, looking west. Short survey
      // segments still receive a single panel where the curved facade turns.
      const midX=(a[0]+b[0])/2,midZ=(a[1]+b[1])/2;
      if(Math.abs(dz)<.01 || outline.some(([x,z],j)=>{
        const [ex,ez]=outline[(j+1)%outline.length];
        if(j===i||(z>midZ)===(ez>midZ))return false;
        const hit=x+(midZ-z)*(ex-x)/(ez-z);
        return hit>midX+.01&&(midX>0||hit<=0);
      }))continue;
      const sign=Math.sign(dz),nx=sign*dz/len,nz=-sign*dx/len;
      const count=Math.max(1,Math.round(len/8)),pitch=len/count,yaw=-Math.atan2(dz,dx);
      for(let k=0;k<count;k++){
        const t=(k+.5)/count,x=a[0]+dx*t,z=a[1]+dz*t;
        const door=Math.abs(z)<9 || Math.abs(Math.abs(z)-76)<4;
        box(shade,x+nx*.13,door?0:2,z+nz*.13,pitch*.78,door?9.5:7.5,.22,yaw);
        box(facade,x+nx*.29,1,z+nz*.29,pitch*.065,8.5,.16,yaw);
        box(stone,x+nx*.38,9.5,z+nz*.38,pitch*.86,.48,.70,yaw);
        box(trim,x+nx*.36,12.7,z+nz*.36,pitch+.015,.45,.74,yaw);
        const u=k/count;
        box(stone,a[0]+dx*u+nx*.29,0,a[1]+dz*u+nz*.29,Math.min(.9,pitch*.15),12.65,.56,yaw);
      }
    }}
  function buildDistant(parts){
    const post=new T.CylinderGeometry(1,1,1,8),roof=new T.SphereGeometry(1,16,6,0,tau,0,Math.PI/2);
    const add=(mat,g,x,y,z,w,h,d,angle=0)=>parts.add(mat,g,parts.at(x,y,z,angle,w,h,d),null,false);
    add(clay,roof,-1.4,40,.1,24,9,24);
    add(stone,post,-1.4,34,.1,24,12,24);
    for(const p of piers())add(stone,cube,p.x,14,p.z,7,28,7,-p.angle);
    for(const arm of arms){
      const pairs=stations(arm);
      for(const [i,pair] of pairs.entries())for(const [j,p] of pair.entries()){
        add(shaft,post,p.x,7.5,p.z,1,15,1);
        if(i){const a=pairs[i-1][j],dx=p.x-a.x,dz=p.z-a.z;
          add(stone,cube,(p.x+a.x)/2,15.7,(p.z+a.z)/2,Math.hypot(dx,dz),1.6,1.8,-Math.atan2(dz,dx));}
      }
    }
  }
  return {cover:false,buildDistant};
};
})();
