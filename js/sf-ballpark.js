// King Street and the McCovey Cove arcade. The field and stadium shell are
// built by landmarks.js; all distances here are in the same mapped SF frame.
(function () {
const N=window.NYC,K=N.SFWaterfrontKit,T=N.THREE;
const frame=(a,b)=>K.edge({x:a[0],z:a[1]},{x:b[0],z:b[1]});
const king=()=>frame([1121.9,995.1],[974.4,1143.6]);
const cove=()=>frame([1086.3,1240.9],[1222.5,1169.9]);
const red=0x944e39,band=0x663e34,limestone=0xc0ad8e,grille=0x244943,glass=0x344f55;
// Use the same frames for visible entrances and parking exclusion rectangles.
const gatehouseFrame=()=>frame([978.1,1146.4],[1007.3,1176.4]);
function reserveParking(provider){
  for(const [f,back,front] of [[king(),-2,3],[gatehouseFrame(),-2,3],[plazaFrame(),-8,8]]){
    const [x,,z]=f.at(f.length/2,0,(back+front)/2);
    provider.reserve(x,z,Math.atan2(f.dx,f.dz),(front-back)/2,f.length/2);
  }
}
const terrain=(x,z)=>N.Terrain.groundAt(x,z)+(N.blockAt(x,z)?N.CURB_H:0);
function grounded(f,u,v) {const [x,,z]=f.at(u,0,v);return terrain(x,z);}

// Both radial edges and the soffit follow each voussoir, leaving real sky
// through the arch. On King Street a recessed gate occupies that opening.
function arch(batch,f,mid,radius,spring,depth,tint) {
  for(let i=0;i<14;i++) {
    const a=Math.PI*i/14,b=Math.PI*(i+1)/14;
    const p=(angle,r,v)=>f.at(mid+r*Math.cos(angle),spring+r*Math.sin(angle),v);
    const c=i===6||i===7?limestone:tint;
    batch.quad(p(a,radius,depth),p(a,radius+.48,depth),p(b,radius+.48,depth),p(b,radius,depth),c,22);
    batch.quad(p(a,radius,depth-.65),p(a,radius,depth),p(b,radius,depth),p(b,radius,depth-.65),band,12);
  }
}
// Rectangular steel sections in the plane of a facade, including their returns.
function bar(batch,f,u,y,U,Y,v,width,tint,night=0){
  const length=Math.hypot(U-u,Y-y),du=(Y-y)*width/(2*length),dy=(u-U)*width/(2*length);
  const points=[[u+du,y+dy],[U+du,Y+dy],[U-du,Y-dy],[u-du,y-dy]];
  const face=points.map(([x,h])=>f.at(x,h,v));
  batch.quad(...face,tint,night);
  for(let i=0;i<4;i++){
    const j=(i+1)%4;
    batch.quad(face[j],face[i],f.at(...points[i],v-width),f.at(...points[j],v-width),tint,night);
  }
}
function grilleBody(f,left,right,base,top,v){
  const [x,y,z]=f.at((left+right)/2,(base+top)/2,v-.055);
  N.RideGeometry.addBox({x,y,z},{x:(right-left)/2,y:(top-base)/2,z:.075},f.angle,{wheelSweep:true});
}
function ironGate(trim,lights,f,left,right,base,top,v,named=true){
  const foot=Math.min(grounded(f,left,v),grounded(f,right,v),base)-.15;
  grilleBody(f,left,right,foot,top,v);
  const mid=(left+right)/2,green=named?0x365748:0x243930,brass=named?0xb99b63:green;
  K.panel(trim,f,left,right,base,top,v-.83,0x435b59,60);
  for(let u=left+.45;u<right;u+=1.55){
    K.panel(trim,f,u,Math.min(u+1.28,right),base+.4,top-.5,v-.8,0x617677,74);
    K.panel(trim,f,u,Math.min(u+1.28,right),base+.72,base+1.0,v-.77,0xaa936d,60);
  }
  const transom=top-2.15;
  for(let u=left+.19;u<right-.05;u+=.41){
    K.beam(trim,f,u-.055,u+.055,foot,transom-.12,v-.11,v,green);
    trim.triangle(f.at(u-.15,transom-.4,v+.02),f.at(u+.15,transom-.4,v+.02),f.at(u,transom+.04,v+.02),brass,32);
  }
  for(const h of [base+.85,base+2.65,transom,top-.22])K.beam(trim,f,left,right,h,h+.18,v-.16,v+.05,green);
  for(let u=left+.1;u<right-.9;u+=.94){
    bar(trim,f,u,transom+.21,u+.82,top-.26,v+.1,.105,green);
    bar(trim,f,u+.82,transom+.21,u,top-.26,v+.1,.105,green);
  }
  K.beam(trim,f,mid-.09,mid+.09,base+.14,transom,v-.14,v+.07,green);
  for(const u of [left+.26,right-.26]){
    K.beam(trim,f,u-.12,u+.12,base+4.2,base+4.45,v,v+.55,0x385448);
    K.beam(lights,f,u-.19,u+.19,base+4.42,base+5.1,v+.3,v+.64,0xffd897);
    K.beam(trim,f,u-.26,u+.26,base+5.1,base+5.25,v+.23,v+.71,green);
    const [x,,z]=f.at(u,0,v+1.7);K.poolAt(x,terrain(x,z),z,2.6);
  }
}
const glyphs={B:['00 02 12 21 11 01','11 20 10 00'],A:['00 12 20','01 21'],L:['02 00 20'],P:['00 02 12 21 11 01'],R:['00 02 12 21 11 01','11 20'],K:['00 02','22 01 20']};
function gateCrest(trim,f,mid,y,v,scale){
  const text='BALLPARK',w=scale*11;
  for(let i=0;i<16;i++){
    const x=-w+2*w*i/16,X=-w+2*w*(i+1)/16;
    const crown=t=>y+scale*(2.1-.85*(t/w)**2);
    trim.quad(f.at(mid+x,y-scale*.25,v),f.at(mid+X,y-scale*.25,v),f.at(mid+X,crown(X),v),f.at(mid+x,crown(x),v),0x32594e,35);
    bar(trim,f,mid+x,crown(x),mid+X,crown(X),v+.09,.13,0xb89963,45);
  }
  for(let i=0;i<text.length;i++)for(const stroke of glyphs[text[i]]){
    const pts=stroke.split(' ').map(p=>[mid+scale*((i-3.5)*2.55+(+p[0]-1)*.86),y+scale*(.12+Math.sin((i+.5)*Math.PI/8)*.43+Number(p[1])*.62)]);
    for(let j=1;j<pts.length;j++)bar(trim,f,...pts[j-1],...pts[j],v+.17,.14*scale,0xf1cd8c,82);
  }
  const cy=y+3.16*scale,r=.98*scale;
  for(let i=0;i<24;i++){
    const a=i*Math.PI/12,b=(i+1)*Math.PI/12;
    const A=[mid+r*Math.cos(a),cy+r*Math.sin(a)],B=[mid+r*Math.cos(b),cy+r*Math.sin(b)];
    trim.triangle(f.at(mid,cy,v+.09),f.at(...A,v+.09),f.at(...B,v+.09),0xd6c9a0,90);
    bar(trim,f,...A,...B,v+.18,.12,0x776346);
    if(i%2===0)bar(trim,f,mid+.84*r*Math.cos(a),cy+.84*r*Math.sin(a),mid+.67*r*Math.cos(a),cy+.67*r*Math.sin(a),v+.19,.075,0x37473f);
  }
  bar(trim,f,mid,cy,mid-.5*r,cy+.4*r,v+.21,.12,0x263b36);
  bar(trim,f,mid,cy,mid+.53*r,cy+.58*r,v+.22,.09,0x263b36);
}
function stadium(parent,r){
  const shell=K.batch(),seats=K.batch(),lights=K.batch(),steel=0x53645f;
  const rim=[[980,1147],[1009,1180],[1086,1234],[1160,1195],[1216,1166],[1211,1111]];
  for(let i=1;i<rim.length;i++){
    const f=frame(rim[i-1],rim[i]),h=i<3?36:22;
    const band=(b,v,y,V,Y,tint)=>b.quad(f.at(0,y,v),f.at(f.length,y,v),f.at(f.length,Y,V),f.at(0,Y,V),tint);
    band(shell,-1,14,-12,h,0x536b69);band(shell,-12,h,-22,h+1.5,0x637067);
    K.beam(shell,f,0,f.length,h-.5,h+.45,-12.8,-11.5,0xc2bba4);
    for(let row=0;row<12;row++){
      const t=(row+.25)/12,v=-1-11*t,y=14+(h-14)*t;
      K.beam(seats,f,0,f.length,y,y+.34,v-.62,v+.04,row%4===0?0xaaa796:0x335a52);
    }
    for(let u=7;u<f.length;u+=19){
      K.beam(seats,f,u-.18,u+.18,13,h,-12.1,-11.8,steel);
      K.beam(seats,f,u-.07,u+.07,h,h+3.5,-12.1,-11.94,0xcfccb9);
      const flag=[f.at(u,h+3.5,-12),f.at(u+1.7,h+3.18,-11.75),f.at(u+3,h+2.68,-12),f.at(u,h+2.3,-12)];
      seats.quad(...flag,i%2?0xa15440:0xe1d1ad);
    }
    if(i===2||i===3||i===4||i===5){
      const mid=f.length*.56,top=h+19;
      for(const u of [mid-2.9,mid+2.9])K.beam(shell,f,u-.22,u+.22,h,top,-12.1,-11.7,steel);
      for(let y=h;y<top-3;y+=3.8){bar(seats,f,mid-2.8,y,mid+2.8,y+3.7,-11.66,.25,steel);bar(seats,f,mid+2.8,y,mid-2.8,y+3.7,-11.66,.25,steel);}
      K.beam(shell,f,mid-5.2,mid+5.2,top-.6,top+2.1,-12.4,-11.5,steel);
      for(let k=-4;k<=4;k+=2)for(let row=0;row<2;row++)K.beam(lights,f,mid+k-.58,mid+k+.58,top-.33+row*1.12,top+.46+row*1.12,-11.51,-11.33,0xf6e7b9);
    }
  }
  const f=cove();for(const u of [4,f.length-3])K.beam(shell,f,u-.11,u+.11,4,29,-2.4,-2.16,0xe6bc48);
  // A strip of outfield visible between the piers at walking height.
  const turf=K.batch();
  turf.quad(f.at(1,4.61,-1.8),f.at(f.length-1,4.61,-1.8),f.at(f.length-1,4.61,-15),f.at(1,4.61,-15),0xffffff);
  turf.finish(parent,N.createParkLawnMaterial('striped'),'Ballpark outfield through the arcade');
  const water=N.Terrain.waterLevel;
  for(let i=0;i<7;i++){
    const craft=frame([1111+i*14,1271-i*5],[1117+i*14,1267-i*5]),w=i%3===0?1.35:.4,L=i%3===0?8:3.6;
    const rim=[[0,0],[.24*L,-w],[.79*L,-w],[L,0],[.79*L,w],[.24*L,w]].map(([u,v])=>craft.at(u,water+w*.55,v));
    for(let j=0;j<6;j++){const a=rim[j],b=rim[(j+1)%6];seats.triangle(craft.at(L*.5,water-.12,0),a,b,0xab6446);seats.triangle(craft.at(L*.5,water+w*.55,0),b,a,i%2?0xc39051:0x526f7c);}
    K.beam(seats,craft,L*.35,L*.63,water+w*.55,water+w*1.32,-w*.6,w*.6,0xe4d8be);
  }
  shell.finish(parent,r.mat,'Ballpark upper deck and towers');seats.finish(parent,r.mat,'Ballpark seat rows and cove craft');lights.finish(parent,r.light,'Ballpark tower lamps');
}

function kingFront(parent,brick,trim,lamps) {
  const f=king(),base=3.55,n=21,w=f.length/n;
  for(let i=0;i<n;i++) {
    const left=i*w,right=(i+1)*w,mid=(left+right)/2;
    const gate=i===1||i===18||i===19,top=base+(gate?22.5:18.2);
    K.beam(brick,f,left,right,base-1,top,-3.2,-1.8,red,N.RideGeometry);
    K.beam(trim,f,left,right,base-.35,base+1.48,-1.8,-1.58,limestone);
    K.beam(brick,f,left,left+.83,base,top+.55,-1.82,-.96,i%2?red:0xa05c43,N.RideGeometry);
    K.beam(trim,f,left-.08,left+.94,base-.1,base+1.56,-1.8,-.86,limestone,N.RideGeometry);
    for(let h=2;h<top-base;h+=3.25)K.panel(trim,f,left,left+.83,base+h,base+h+.19,-.94,band);
    const bottom=base+1.5,lintel=base+(gate?11:7.5);
    ironGate(trim,lamps,f,left+.82,right,bottom,lintel,-.96,i===1);
    K.beam(trim,f,left+1.1,right-.4,lintel,lintel+.42,-1.8,-1.06,limestone);
    K.panel(trim,f,left+1.25,right-.46,lintel+.42,top-1.1,-1.5,glass,i%4===0?68:27);
    for(let j=1;j<4;j++)K.beam(trim,f,left+1.1+j*2,left+1.24+j*2,lintel+.42,top-1.1,-1.62,-1.25,grille);
    K.beam(trim,f,left,right,top-.7,top-.32,-1.8,-1.03,band);
    K.beam(trim,f,left-.12,right+.12,top-.14,top+.16,-1.8,-.78,limestone);
    if(i%4===1)K.beam(lamps,f,mid-.42,mid+.42,lintel-.58,lintel-.32,-1.45,-.98,0xffdc9c);
  }
  K.beam(trim,f,w+.4,2*w+.4,base+11.8,base+12.25,-1.82,-.65,grille);
  gateCrest(trim,f,1.5*w,base+12.15,-.73,.78);
}
function gatehouse(parent,brick,trim,lights) {
  const f=gatehouseFrame(),eave=25.2;
  for(let i=0;i<5;i++){
    const u=i*f.length/5,w=f.length/5,mid=u+w/2;
    K.beam(brick,f,u,u+1.3,2.8,eave,-2.6,.5,red,N.RideGeometry);
    K.beam(trim,f,u-.15,u+1.46,2.9,5.25,-2.8,.8,limestone,N.RideGeometry);
    K.beam(brick,f,u+1.3,u+w,13.2,eave,-2.6,.18,red);
    ironGate(trim,lights,f,u+1.3,u+w,3.65,12.8,.24);
    arch(trim,f,mid+.55,w/2-.71,10.1,.65,0xd2c0a4);
    for(let j=0;j<3;j++)K.panel(trim,f,u+1.6+j*2.15,u+3.43+j*2.15,17.1,22.8,.21,glass,48);
    K.beam(lights,f,u+.38,u+.93,8,8.84,.52,.84,0xffe0ad);
  }
  K.beam(trim,f,0,f.length,eave,eave+.6,-2.7,.94,limestone);
  gateCrest(trim,f,f.length/2,14.4,.68,.93);
}
const plazaFrame=()=>frame([962,1158],[989,1185]);
// Work in forecourt coordinates so the replacement slabs can be cut out of
// the original core triangles without changing the plane at their edges.
function plazaSurface(f){
  const [ox,,oz]=f.at(0,0), block=N.blockAt(ox,oz), mesh={pos:[],idx:[],nrm:[]};
  N.Drape.polygon(N.Drape.densify(block.poly,2),(x,z)=>N.Terrain.groundAt(x,z),
    (x,z,n)=>N.Terrain.normalAt(x,z,n),N.CURB_H,mesh);
  const facets=[];
  for(let i=0;i<mesh.idx.length;i+=3){
    const points=mesh.idx.slice(i,i+3).map(id=>{
      const k=id*3,x=mesh.pos[k]-ox,z=mesh.pos[k+2]-oz;
      return {x:x*f.dx+z*f.dz,z:z*f.dx-x*f.dz,y:mesh.pos[k+1]};
    });
    const ring=N.Drape.clipToRect(points,0,-8,f.length,8);
    if(ring.length<3)continue;
    const [a,b,c]=points,X=b.x-a.x,Z=b.z-a.z,U=c.x-a.x,V=c.z-a.z,det=X*V-U*Z;
    const along=((b.y-a.y)*V-(c.y-a.y)*Z)/det,across=(X*(c.y-a.y)-U*(b.y-a.y))/det;
    const height=(u,v)=>a.y+.002+along*(u-a.x)+across*(v-a.z);
    facets.push({ring,height});
  }
  return {facets,height(u,v){
    for(const facet of facets)if(facet.ring.every((a,i,ring)=>{
      const b=ring[(i+1)%ring.length];return (b.x-a.x)*(v-a.z)-(b.z-a.z)*(u-a.x)<=1e-7;
    }))return facet.height(u,v);
    return grounded(f,u,v);
  }};
}
function plaza(parent,r,trim) {
  const f=plazaFrame(),{facets,height}=plazaSurface(f),deck=K.batch({facadeLighting:true}),pos=[];
  for(const {ring,height} of facets){
    for(let u=0;u<f.length;u+=4){
      for(const [left,right,tint] of [[u,u+.28,0xa5785c],[u+.28,u+4,0xc5b49a]]){
        const piece=N.Drape.clipToRect(ring,left,-8,right,8).map(p=>f.at(p.x,height(p.x,p.z),p.z));
        for(let j=1;j<piece.length-1;j++){
          deck.triangle(piece[0],piece[j],piece[j+1],tint,15);
          pos.push(...piece[0],...piece[j],...piece[j+1]);
        }
      }
    }
  }
  const mesh=deck.finish(parent,r.paving,'Main gate forecourt');
  mesh.userData.pavingBoundary=[[0,-8],[f.length,-8],[f.length,8],[0,8]].map(([u,v])=>{const [x,,z]=f.at(u,0,v);return [x,z];});
  N.RideGeometry.addTriangles(new Float32Array(pos),null,'pavement',{layered:true,shore:true});
  // Separate bronze forms: planted legs, twisting torso, raised bat and cap.
  const u=19,v=-4.4,y=height(u,v);K.beam(trim,f,u-1.35,u+1.35,y,y+.28,v-1.35,v+1.35,limestone,N.RideGeometry);
  K.beam(trim,f,u-.98,u+.98,y+.28,y+1.48,v-.92,v+.92,0x8e7960,N.RideGeometry);
  const bronze=new T.MeshStandardNodeMaterial({color:0x4c5040,roughness:.7,metalness:.3});
  const model=new T.Group();model.name='Bronze ballplayer';model.position.set(...f.at(u,y+1.48,v));
  const limb=(a,b,wide,narrow)=>{const p=new T.Vector3(...a),q=new T.Vector3(...b),axis=q.clone().sub(p);
    const m=new T.Mesh(new T.CylinderGeometry(narrow,wide,axis.length(),8),bronze);
    m.position.copy(p).lerp(q,.5);m.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),axis.normalize());model.add(m);};
  limb([-.47,0,-.15],[-.13,1.32,0],.17,.24);limb([.48,0,.12],[.07,1.32,0],.18,.27);
  limb([0,1.26,0],[-.14,2.14,0],.34,.44);limb([-.12,2.14,0],[-.15,2.62,0],.19,.23);
  limb([-.15,2.55,0],[-.15,2.67,0],.31,.27);limb([-.43,2.08,0],[-.68,1.89,.33],.14,.12);
  limb([-.68,1.89,.33],[.35,2.26,.27],.12,.1);limb([.17,2.07,0],[.35,2.28,.27],.16,.13);
  limb([.22,2.18,.27],[1.43,3.36,.3],.045,.092);parent.add(model);
}
function plant(sites){
  const f=plazaFrame(),{height}=plazaSurface(f);for(const v of [-6.7,6.7])for(const u of [4,12,26,34]){
    const [x,y,z]=f.at(u,height(u,v),v);if(!sites.some(p=>Math.hypot(p.x-x,p.z-z)<3))sites.push({x,y,z,species:4,scale:1.32,yaw:u*v,tier:3});
  }
}
function arcade(parent,r,brick,trim,lamps,last){
  const f=cove(),n=17,w=f.length/n,level=5;
  for(let i=0;i<n;i++) {
    const u=i*w,mid=u+w/2;
    K.beam(brick,f,u,u+1.18,level-3.3,level+5.4,-1.15,.55,red,N.RideGeometry);
    K.beam(trim,f,u-.14,u+1.32,level-.5,level+1.05,-1.22,.72,limestone,N.RideGeometry);
    arch(trim,f,mid+.55,w/2-.67,level+3.5,.67,0xb9a68b);
    K.beam(brick,f,u,u+w,level+7,level+8.38,-1.2,.55,red);
    K.beam(trim,f,u,u+w,level+8.38,level+8.74,-1.32,.84,limestone);
    K.beam(trim,f,u+1.18,u+w,level+2.32,level+2.55,-.1,.12,grille);
    grilleBody(f,u+1.18,u+w,level-2.5,level+2.55,.12);
    K.beam(trim,f,u+1.18,u+w,level+.24,level+.33,-.1,.12,grille);
    for(let picket=u+1.28;picket<u+w;picket+=.29)
      K.beam(trim,f,picket-.024,picket+.024,level-2.5,level+2.33,-.02,.055,grille);
    if(i%3===0){const [x,,z]=f.at(u+.61,level,4.8);K.poolAt(x,level,z,2.9);}
    if(i%3===0)K.beam(lamps,f,u+.28,u+.94,level+4.3,level+4.96,.62,.86,0xffe3af);
  }
  const width=4.3,axis=[[1268,1148],[1268.7,1153],[1266,1160],[1256,1167],[1243,1172],
    [1224.4,1174.6],[1088.7,1245.7],[1072,1255],[1054,1266],[1043,1271],[1038,1267]];
  // The first station reuses the actual four Pier 28 continuation vertices;
  // subsequent cross-sections miter each turn to avoid gaps on the quay.
  const threshold=K.batch({facadeLighting:true}), thresholdFaces=[];
  let prior=last,deck=K.batch({facadeLighting:true}),side=K.batch(),pos=[];
  const fs=axis.slice(1).map((p,i)=>frame(axis[i],p));
  for(let i=1;i<axis.length;i++){
    const g=fs[i-1],next=fs[i]||g,scale=1+g.dx*next.dx+g.dz*next.dz,nx=(g.dz+next.dz)/scale,nz=-(g.dx+next.dx)/scale;
    const count=Math.ceil(g.length/2),start=prior;
    const end=[-width/2,-1.9,0,width/2].map(v=>[axis[i][0]+nx*v,axis[i][1]+nz*v]);
    for(let j=1;j<=count;j++){
      const t=j/count,line=end.map(([x,z],k)=>[start[k][0]+(x-start[k][0])*t,0,start[k][2]+(z-start[k][2])*t]);
      const desired=Math.max(level,...line.map(([x,,z])=>terrain(x,z)+.09));
      const y=prior[2][1]+Math.max(-.063*g.length/count,Math.min(.063*g.length/count,desired-prior[2][1]));
      const landing=axis.at(-1),remaining=Math.hypot(line[2][0]-landing[0],line[2][2]-landing[1]);
      line.forEach(p=>{
        const finish=terrain(landing[0],landing[1])+.003;
        p[1]=remaining<40 ? finish+(level-finish)*remaining/40 : y;
        if(i===axis.length-1)p[1]+=t*(terrain(p[0],p[2])+ .003-finish);
      });
      if(i===6){
        // Fill the short gap between the quay and the arcade's rail. Both
        // edges reuse their owner's coordinates; no overlay on the public walk.
        const toe=p=>{const v=(p[2]-1240.9)*f.dx-(p[0]-1086.3)*f.dz;return [p[0]+f.dz*(v-.12),level,p[2]-f.dx*(v-.12)];};
        const a=prior[0],b=line[0],c=toe(b),d=toe(a);
        threshold.quad(b,a,d,c,0xb4a897,28);thresholdFaces.push(...b,...a,...d,...b,...d,...c);
      }
      for(let k=0;k<3;k++){const a=prior[k],b=line[k],c=line[k+1],d=prior[k+1];deck.quad(a,b,c,d,k===0?0x918171:0xb4a897,28);pos.push(...a,...b,...c,...a,...c,...d);}
      const ring=[prior[0],line[0],line[3],prior[3]];N.RideGeometry.addPrism(ring.map(([x,,z])=>({x,z})),N.Terrain.waterLevel-.45,Math.min(...ring.map(p=>p[1]))-.045);
      for(const [a,b] of [[prior[3],line[3]],[line[0],prior[0]]])side.quad(a,b,[b[0],-1.6,b[2]],[a[0],-1.6,a[2]],0x786f60);
      prior=line;
    }
    if(g.length>30){const rail=K.edge(start[3],prior[3]);K.railing(trim,rail,prior[3][1],1,rail.length-1,.12,N.RideGeometry);}
  }
  threshold.finish(parent,r.paving,'Cove arcade threshold');
  N.RideGeometry.addTriangles(new Float32Array(thresholdFaces),null,'pavement',{layered:true,shore:true});
  deck.finish(parent,N.SFWaterfrontKit.deckPaving()??r.paving,'McCovey Cove public walk');side.finish(parent,r.mat,'McCovey quay');
  N.RideGeometry.addTriangles(new Float32Array(pos),null,'pavement',{layered:true,shore:true});
  // The scoreboard sits behind the outfield wall; keep its face generic.
  const board=K.batch(),screen=frame([1197,1118],[1195,1153]);
  for(const u of [2,screen.length-2])K.beam(board,screen,u-.6,u+.6,3.15,43,-.48,.48,grille,N.RideGeometry);
  K.beam(board,screen,0,screen.length,22,43,-.55,.55,grille);
  for(const v of [-.57,.57])K.beam(board,screen,1,screen.length-1,23,42,v-.008,v+.008,0x172c33);
  board.finish(parent,r.mat,'Ballpark scoreboard silhouette');
  // A nine-inning linescore. The lit strokes and ruled cells are near detail.
  const digits=['abcdef','bc','abdeg','abcdg','bcfg','acdfg','acdefg','abc','abcdefg','abcdfg'];
  const strokes=[[0,2,1,2],[1,2,1,1],[1,1,1,0],[0,0,1,0],[0,0,0,1],[0,1,0,2],[0,1,1,1]];
  for(let col=0;col<9;col++){
    const u=2.3+col*3.45;
    K.panel(trim,screen,u-.48,u-.39,25.4,39,.62,0x698178);
    for(const [row,value] of [col+1,[0,0,1,0,2,0,0,1,0][col],[1,0,0,0,1,0,0,0,0][col]].entries()){
      const y=36-row*4.1;
      for(const segment of digits[value]){
        const [a,b,c,d]=strokes[segment.charCodeAt(0)-97];
        K.panel(lamps,screen,u+Math.min(a,c)*1.25-.09,u+Math.max(a,c)*1.25+.09,
          y+Math.min(b,d)-.09,y+Math.max(b,d)+.09,.65,0xffd28b);
      }
    }
  }
  for(const y of [26,30.7,34.8,39])K.panel(trim,screen,1.65,screen.length-1.65,y,y+.11,.62,0x698178);
}
function build(parent,r,last){
  const brick=K.batch({facadeLighting:true}),trim=K.batch({facadeLighting:true}),lights=K.batch();
  stadium(parent,r);kingFront(parent,brick,trim,lights);gatehouse(parent,brick,trim,lights);plaza(parent,r,trim);arcade(parent,r,brick,trim,lights,last);
  const material=N.SFEmbarcadero.material(true),{positionWorld:p,fract,step,mod,floor,attribute}=N.TSL;
  const course=p.y.div(.31),along=p.x.mul(.69).sub(p.z.mul(.72)).div(.78).add(mod(floor(course),2).mul(.5));
  material.colorNode=attribute('color','vec3').mul(step(.055,fract(along)).mul(step(.09,fract(course))).mul(.32).add(.68));
  brick.finish(parent,material,'Ballpark brick elevations');trim.finish(parent,r.paving,'Ballpark limestone and steel');lights.finish(parent,r.light,'Ballpark fixtures');
}
N.SFBallpark={build,plant,reserveParking};
})();
