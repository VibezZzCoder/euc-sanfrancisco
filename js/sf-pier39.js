(function () {
// DataSF record, centre, depth and side of the pedestrian lane. Individual
// shop lots follow the traced retail blocks; tenant divisions are estimates.
const N = window.NYC, T = N.THREE, K = N.SFWaterfrontKit;
const shops = [
  [5590,-728,-2216,9,-1],[5590,-694,-2216,9,1],[6058,-646,-2216,9,1],
  [5590,-726,-2230,9,-1],[5590,-693,-2230,9,1],[6058,-652,-2230,9,1],
  [5590,-717,-2244,9,-1],[5590,-691,-2244,9,1],[6058,-650,-2244,9,1],
  [5590,-717,-2258,9,-1],[5590,-684,-2258,9,1],[5590,-717,-2272,9,-1],[5590,-683,-2272,9,1],
  [5590,-720,-2285,9,-1],[5590,-688,-2286,7,1],[5590,-728,-2300,9,-1],
  [5590,-734,-2314,7,-1],[6537,-705,-2314,9,1],[5590,-740,-2328,9,-1],[6537,-714,-2328,9,1],
  [6537,-720,-2342,9,1],[9718,-749,-2356,5,-1],[6537,-721,-2355,7,1],
  [7518,-764,-2370,9,-1],[6537,-725,-2370,9,1],[7518,-766,-2384,9,-1],
  [7518,-775,-2398,9,-1],[6044,-740,-2398,9,1],[6044,-775,-2412,9,-1],[6044,-735,-2412,9,1],
  [6044,-738,-2426,9,1],[5702,-778,-2440,9,-1],[5702,-784,-2454,9,-1],[5702,-738,-2454,9,1],
  [5702,-773,-2468,9,-1],[5702,-751,-2468,9,1],[5702,-751,-2482,9,1],[5702,-745,-2496,9,1]
];
// 5590 also contains a garage and overhead bridge; SFWharf owns those pieces.
const replaced = new Set([433, ...shops.map(row => row[0]).filter(id => id !== 5590)]);
const wood = [0x776352,0x846552,0x71665b,0x847264,0x876456];
const awnings = [0x98463f,0x365e58,0x36516c,0xb7965b];
const cream = 0xe6d7b9, trim = 0x584b41, platform = 5.65;
function shopFrame(x,z,side) {
  const a = z < -2280 ? .40 : 0;
  return K.edge({x,z},{x:x+side*Math.sin(a),z:z+side*Math.cos(a)});
}
function shop(batch, glass, row, i, full) {
  const [,x,z,depth,side] = row, f = shopFrame(x,z,side), p = f.at;
  const front = depth/2, back = -front, floor = platform, eave = floor+6.85+(i%3)*.38;
  const roof = eave+1.85, walls = wood[i%wood.length], canopy = awnings[i%awnings.length];
  const ride = N.RideGeometry;
  K.beam(batch,f,-5.9,5.9,0,eave,back,front,walls,ride);
  // Gables face the lane. The ridge runs from the storefront to the rear.
  for (const s of [front,back]) {
    const end = s===front ? 1 : -1;
    batch.triangle(p(-5.9*end,eave,s),p(5.9*end,eave,s),p(0,roof,s),walls);
  }
  batch.quad(p(-5.9,eave,back),p(-5.9,eave,front),p(0,roof,front),p(0,roof,back),0x5e6562);
  batch.quad(p(0,roof,back),p(0,roof,front),p(5.9,eave,front),p(5.9,eave,back),0x545d58);
  const support=[];
  for (const [left,right,y0,y1] of [[-5.9,0,eave,roof],[0,5.9,roof,eave]]) {
    const a=p(left,y0,back),b=p(left,y0,front),c=p(right,y1,front),d=p(right,y1,back);
    support.push(...a,...b,...c,...a,...c,...d);
  }
  ride?.addTriangles(new Float32Array(support),null,'wood',{layered:true});
  // A balcony belongs to one opening, with closed end rails and brackets.
  // Narrow lots have a Juliet rail rather than an inaccessible long platform.
  const hasStair=full && i%6===0;
  const balconyHalf=hasStair?5.85:2.45,balconyDepth=hasStair?1.2:.75;
  K.beam(batch,f,-balconyHalf,balconyHalf,floor+3.12,floor+3.38,front,front+balconyDepth,trim,ride);
  for (const h of [floor+.22,floor+3.6]) {
    for (const s of [-3.75,0,3.75]) {
      K.panel(batch,f,s-1.48,s+1.48,h,h+2.4,front+.025,cream);
      K.panel(glass,f,s-1.35,s+1.35,h+.13,h+2.27,front+.045,[0x836143,0x394642,0x626650,0xa07950][(i+Math.round(s)+4)%4]);
      K.panel(batch,f,s-1.36,s+1.36,h+1.67,h+1.78,front+.062,trim);
      if(s && h<floor+1)K.panel(batch,f,s-.76,s+.57,h+.32,h+.69,front+.057,awnings[i%4]);
      K.panel(batch,f,s-.065,s+.065,h+.13,h+2.27,front+.066,trim);
    }
  }
  K.panel(batch,f,-.88,.88,floor-.16,floor+2.44,front+.077,trim);
  K.panel(glass,f,-.71,.71,floor+.65,floor+2.26,front+.091,0x647776);
  const lip=front+balconyDepth;
  for(const end of [-balconyHalf,balconyHalf]){
    K.beam(batch,f,end-.07,end+.07,floor+4.27,floor+4.41,front,lip,cream,ride);
    K.beam(batch,f,end-.08,end+.08,floor+3.38,floor+4.27,lip-.14,lip,cream,ride);
  }
  K.beam(batch,f,-balconyHalf,hasStair?-1.5:balconyHalf,floor+4.27,floor+4.41,lip-.15,lip,cream,ride);
  if(hasStair)K.beam(batch,f,.35,balconyHalf,floor+4.27,floor+4.41,lip-.15,lip,cream,ride);
  for(let u=-balconyHalf+.65;u<balconyHalf;u+=1.05){
    if(!hasStair||u< -1.5||u>.35)K.beam(batch,f,u-.05,u+.05,floor+3.38,floor+4.27,lip-.13,lip,cream,ride);
  }
  // The marina sees the other three elevations. Use ferry-side sash windows
  // and overlapping weatherboards rather than repeating the retail entrances.
  const rear=shopFrame(x,z,-side);
  for(const h of [floor+.6,floor+3.7])for(const u of [-3.8,0,3.8]){
    K.panel(batch,rear,u-1.27,u+1.27,h,h+1.8,front+.025,cream);
    K.panel(glass,rear,u-1.12,u+1.12,h+.14,h+1.64,front+.045,0x475959);
    K.panel(batch,rear,u-.055,u+.055,h+.13,h+1.65,front+.067,trim);
  }
  if (!full) return;
  for(const frame of [f,rear]){
    for(let h=floor+.18;h<eave;h+=.29)
      K.panel(batch,frame,-5.9,5.9,h,h+.038,front+.013,0x56493f);
  }
  for(const u of [-5.91,5.91]){
    for(let v=-front+.45;v<front;v+=.46){
      batch.quad(p(u,floor,v),p(u,eave,v),p(u,eave,v+.045),p(u,floor,v+.045),trim);
      batch.quad(p(u,floor,v+.045),p(u,eave,v+.045),p(u,eave,v),p(u,floor,v),trim);
    }
  }
  if(hasStair){
    for(let j=0;j<19;j++){
      const top=floor+3.38*(j+1)/19, u=-5.85+j*.31;
      K.beam(batch,f,u,u+.31,floor-.08,top,front+1.2,front+2.62,wood[(i+2)%wood.length],ride);
    }
    K.beam(batch,f,.04,1.16,floor+3.2,floor+3.38,front+1.2,front+2.62,trim,ride);
  }
  for(let j=0;j<12;j++) {
    const l=-5.7+j*.95,r=l+.95,c=j%4===0?cream:canopy;
    batch.quad(p(l,floor+2.97,front+.09),p(l,floor+2.61,front+1.42),p(r,floor+2.61,front+1.42),p(r,floor+2.97,front+.09),c);
    K.panel(batch,f,l,r,floor+2.45,floor+2.61,front+1.42,c);
  }
  for(const u of [-balconyHalf+.18,balconyHalf-.18]) K.beam(batch,f,u-.09,u+.09,0,floor+3.15,lip-.18,lip,trim,ride);
  for(let y=eave+.28;y<roof-.18;y+=.28){const half=5.9*(roof-y)/(roof-eave);K.panel(batch,f,-half,half,y-.04,y,front+.025,trim);}
}
function boardwalk(group,resources) {
  const pos=[],uv=[];
  // The hydro-flattened DEM already contains the peninsula. Ease each end and
  // side back down onto it, rather than covering the water with a support lid.
  const start=-2178, end=-2500;
  function section(z,offset) {
    const plaza=Math.max(0,Math.min(1,(z+2190)/12));
    const x=Math.max(-762,-706+Math.min(0,z+2280)*.42)+offset*(1+.70*plaza)+plaza*11;
    const blend=Math.max(0,Math.min(1,(start-2-z)/10));
    const contactZ=Math.max(start-2,z);
    const landfall=N.Terrain.groundAt(x,contactZ)+(N.blockAt(x,contactZ)?N.CURB_H:0);
    return [x,(landfall+.035)*(1-blend)+platform*blend,z];
  }
  const landingOffsets=Array.from({length:17},(_,i)=>-16+2*i);
  for(let z=start;z>end;z-=2){
    const offsets=(start-z<26 || z-end<=12)?landingOffsets:[-16,-14,-12,12,14,16];
    for(let i=1;i<offsets.length;i++){
      const l=offsets[i-1],r=offsets[i];
      const a=section(z,l),b=section(z,r),c=section(z-2,r),d=section(z-2,l);
      for(const v of [a,b,c,a,c,d]) {pos.push(...v);uv.push(v[0]/5,v[2]/1.64);}
    }
  }
  // A broad, flush mouth takes the diagonal arrival from Jefferson. Beyond
  // the mouth, timber cheeks and a continuous handrail mark each raised side.
  const guides=K.batch();
  for(const side of [-1,1]){
    for(let z=start-2;z>-2192;z-=2){
      const a=section(z,16*side),b=section(z-2,16*side),f=K.edge(a,b);
      const foot=p=>[p[0],N.Terrain.groundAt(p[0],p[2])-.08,p[2]];
      const face=[foot(a),foot(b),b,a];if(side<0)face.reverse();
      guides.quad(...face,trim);
      const low=Math.min(a[1],b[1]),high=Math.max(a[1],b[1]);
      K.beam(guides,f,-.06,f.length+.06,high+.56,high+.68,-.09,.09,trim,N.RideGeometry);
      K.beam(guides,f,-.08,.08,low-.06,high+.69,-.10,.10,cream,N.RideGeometry);
    }
  }
  guides.finish(group,resources.mat,'Pier 39 entrance guides');
  const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geo.computeVertexNormals();
  const mat=K.boardMaterial(geo);
  mat.color.setHex(0xc1a584);
  if(!N.DATA.lightTerrain){
    // Warm pools under the suspended lights, without eight shadow-casting
    // lights or a separate ground overlay. Preserve the actual board grain.
    const ts=N.TSL,z=ts.positionWorld.z;
    const centre=ts.max(-762,ts.min(0,z.add(2280)).mul(.42).sub(706));
    const across=ts.positionWorld.x.sub(centre).div(9);
    const along=z.add(2224).div(32).add(.5).fract().sub(.5).mul(3.2);
    const pool=ts.max(0,ts.float(1).sub(across.mul(across)).sub(along.mul(along)));
    mat.emissiveNode=ts.texture(mat.map).rgb.mul(ts.vec3(.33,.22,.12))
      .mul(pool).mul(N.cityUniforms.uInteriorGlow);
  }
  geo.attributes.uv.copyArray(uv);
  N.RideGeometry?.addTriangles(geo.attributes.position.array,null,'pavement',{layered:true,shore:true});
  const mesh=new T.Mesh(geo,mat);mesh.name='Pier 39 timber walk';mesh.receiveShadow=true;group.add(mesh);
  return mat;
}
function shopSigns(group) {
  const labels=['BAKERY','CHANDLERY','CHOWDER','BOOKS','SALT WATER TAFFY','FISH MARKET','PRINTS','THE TEA ROOM'];
  const c=document.createElement('canvas');c.width=512;c.height=512;const ctx=c.getContext('2d');
  labels.forEach((text,i)=>{
    ctx.fillStyle=['#6d3430','#284c49','#4c453d','#25485c'][i%4];ctx.fillRect(0,i*64,512,64);
    ctx.strokeStyle='#c9b384';ctx.lineWidth=2;ctx.strokeRect(6,i*64+5,500,54);
    ctx.fillStyle='#f4e3b7';ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 38px Georgia, serif';ctx.fillText(text,256,i*64+34,474);
  });
  const pos=[],uv=[];
  shops.forEach(([,x,z,d,side],i)=>{
    const f=shopFrame(x,z,side),row=i%labels.length,back=d/2+.035,h=platform+6.4;
    const a=f.at(-2.35,h-.32,back),b=f.at(2.35,h-.32,back),c=f.at(2.35,h+.32,back),d0=f.at(-2.35,h+.32,back);
    pos.push(...a,...b,...c,...a,...c,...d0);const lo=1-(row+1)/8+.001,hi=1-row/8-.001;
    uv.push(0,lo,1,lo,1,hi,0,lo,1,hi,0,hi);
  });
  const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geo.computeVertexNormals();
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  const mat=new T.MeshStandardNodeMaterial({map,roughness:.89});const m=new T.Mesh(geo,mat);m.name='Pier 39 painted shop boards';m.userData.detailDistance=180;group.add(m);
}

function inscription(group,text,width,height,x,y,z,yaw) {
  const canvas=document.createElement('canvas');canvas.width=512;canvas.height=96;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#294559';ctx.fillRect(0,0,512,96);
  ctx.strokeStyle='#e2cb9b';ctx.lineWidth=5;ctx.strokeRect(5,5,502,86);
  ctx.fillStyle='#fff1cc';ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 65px Georgia, serif';ctx.fillText(text,256,52,476);
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
  const mat=new T.MeshStandardNodeMaterial({map,roughness:.85});mat.emissiveNode=N.TSL.texture(map).rgb.mul(N.cityUniforms.uInteriorGlow).mul(.33);
  const m=new T.Mesh(new T.PlaneGeometry(width,height),mat);m.position.set(x,y,z);m.rotation.y=yaw;m.name=text;group.add(m);
}
function marketTables(batch){
  for(let j=0;j<10;j++){
    const z=-2222-j*26,side=j%2?1:-1;
    const x=Math.max(-762,-706+Math.min(0,z+2280)*.42)+side*6.75;
    const f=K.edge({x,z},{x,z:z-1}),h=platform;
    K.beam(batch,f,-.07,.07,h,h+3.15,-.07,.07,cream,N.RideGeometry);
    K.beam(batch,f,-.72,.72,h+.89,h+.98,-.6,.6,trim,N.RideGeometry);
    for(const u of [-1.12,1.12]){
      K.beam(batch,f,u-.22,u+.22,h,h+.56,-.32,.32,wood[j%5],N.RideGeometry);
    }
    for(let k=0;k<10;k++){
      const a=k*Math.PI/5,b=(k+1)*Math.PI/5;
      const point=t=>[x+1.68*Math.cos(t),h+2.54,z+1.68*Math.sin(t)];
      const tip=[x,h+3.16,z],l=point(a),r=point(b),colour=k%2?cream:awnings[j%4];
      batch.triangle(tip,r,l,colour);batch.triangle(tip,l,r,colour);
      batch.quad(r,l,[l[0],l[1]-.13,l[2]],[r[0],r[1]-.13,r[2]],colour);
    }
  }
}
function carousel(batch,glass) {
  const x=-757.1,z=-2440.7,y=platform,r=4.3,n=16;
  const at=(a,r,h)=>[x+r*Math.cos(a),y+h,z+r*Math.sin(a)];
  const ring=[];
  const spindle=K.edge({x,z},{x:x+1,z});
  K.beam(batch,spindle,-.54,.54,y+.48,y+4.3,-.54,.54,cream,N.RideGeometry);
  for(let j=0;j<n;j++){
    const a=j*Math.PI*2/n,b=(j+1)*Math.PI*2/n, colour=j%2?0xb25542:cream;
    const base=at(a,r,0);ring.push({x:base[0],z:base[2]});
    batch.quad(at(b,r,-.2),at(a,r,-.2),at(a,r,.48),at(b,r,.48),0x794b39);
    batch.triangle(at(b,r,.48),at(a,r,.48),at(a,0,.48),0xb49166);
    batch.quad(at(b,r,3.5),at(a,r,3.5),at(a,r,3.95),at(b,r,3.95),colour);
    batch.triangle(at(b,r,3.95),at(a,r,3.95),at(a,0,5.6),colour);
    const post=at(a,3.22,0),f=K.edge({x:post[0],z:post[2]},{x:post[0]-Math.sin(a),z:post[2]+Math.cos(a)});
    K.beam(batch,f,-.055,.055,y+.48,y+3.7,-.055,.055,0xb39259,N.RideGeometry);
    if(j%2===0){K.beam(batch,f,-.49,.49,y+1,y+1.32,-.16,.16,colour,N.RideGeometry);K.beam(batch,f,.2,.47,y+1.32,y+1.69,-.13,.13,colour,N.RideGeometry);}
    if(j%2===0 && !N.DATA.lightTerrain){
      K.beam(batch,f,.39,.70,y+1.49,y+1.65,-.12,.12,colour,N.RideGeometry);
      K.beam(batch,f,-.17,.16,y+1.32,y+1.40,-.18,.18,trim,N.RideGeometry);
      for(const u of [-.38,.32])for(const v of [-.11,.11])
        K.beam(batch,f,u-.05,u+.05,y+.70,y+1.02,v-.04,v+.04,colour,N.RideGeometry);
    }
    glass.triangle(at(a+.12,r+.012,3.68),at(a+.19,r+.012,3.82),at(a+.26,r+.012,3.68),0xffc579);
  }
  N.RideGeometry?.addPrism(ring,y-.2,y+.48);N.RideGeometry?.addTop(ring,y+.48,'pavement',{layered:true});
}
// Approximate outside edge of the mapped retail peninsula, inside the wet berths.
const perimeter=[[-722,-2193],[-736,-2193],[-740,-2196],[-741,-2201],[-741,-2243],[-736,-2278],[-746,-2317],[-764,-2353],[-777,-2374],[-784,-2398],[-799,-2425],[-814,-2460],[-808,-2480],[-779,-2502],[-760,-2512],[-738,-2514],[-718,-2500],[-706,-2472],[-712,-2438],[-716,-2392],[-717,-2373],[-703,-2344],[-681,-2296],[-666,-2270],[-637,-2251],[-636,-2227],[-637,-2201],[-640,-2195],[-645,-2193],[-690,-2193]];
function build(group,resources) {
  const full=!N.DATA.lightTerrain,batch=K.batch(),glass=K.batch(),entry=K.edge({x:-706,z:-2203},{x:-705,z:-2203});
  const boards=boardwalk(group,resources);
  const outside=K.batch();
  const surface=K.deckRibbon(outside,perimeter,2.65,()=>platform,true);
  const deck=new T.BufferGeometry(),uv=new Float32Array(surface.length/3*2);
  for(let i=0;i<surface.length/3;i++){
    uv[2*i]=surface[3*i]/5;
    uv[2*i+1]=surface[3*i+2]/1.64;
  }
  deck.setAttribute('position',new T.BufferAttribute(surface,3));
  deck.setAttribute('uv',new T.BufferAttribute(uv,2));deck.computeVertexNormals();
  const walk=new T.Mesh(deck,boards);walk.name='Pier 39 perimeter planks';walk.receiveShadow=true;group.add(walk);
  outside.finish(group,resources.mat,'Pier 39 outer pier and piles');
  const panes=K.batch();shops.forEach((r,i)=>shop(batch,panes,r,i,full));
  const glazing=resources.mat.clone();glazing.emissiveNode=N.TSL.vertexColor().rgb.mul(N.cityUniforms.uInteriorGlow).mul(.49);
  panes.finish(group,glazing,'Pier 39 sash windows');
  for(const x of [-6,6]) {
    K.beam(batch,entry,x-.26,x+.26,3,platform+5.7,-.25,.25,trim,N.RideGeometry);
    K.beam(batch,entry,x-.34,x+.34,platform+.3,platform+.46,-.34,.34,cream,N.RideGeometry);
  }
  K.beam(batch,entry,-6.35,6.35,platform+3.9,platform+5.68,-.29,.29,trim,N.RideGeometry);
  inscription(group,'PIER 39',12.2,1.62,-706,platform+4.79,-2202.68,0);
  for(const side of [-1,1]){
    const x=-706+side*10.6,z=-2207,f=shopFrame(x,z,side);
    K.beam(batch,f,-3.15,3.15,3.3,platform+3.45,-2.1,2.1,wood[side+1],N.RideGeometry);
    K.beam(batch,f,-3.4,3.4,platform+3.45,platform+3.7,-2.35,2.35,0x476461,N.RideGeometry);
    for(let j=0;j<7;j++){
      const a=-3.15+j*.9,b=a+.9,colour=j%2?cream:awnings[side+1];
      batch.quad(f.at(a,platform+3.42,2.1),f.at(a,platform+2.93,3.3),
        f.at(b,platform+2.93,3.3),f.at(b,platform+3.42,2.1),colour);
    }
    K.panel(glass,f,-2.52,2.52,platform+.94,platform+2.48,2.13,0x47666c);
    K.beam(batch,f,-2.72,2.72,platform+.84,platform+.96,2.1,2.55,cream,N.RideGeometry);
  }
  // Paired palm tubs frame the gate; rows of planting and flags carry that
  // rhythm down the public walk without placing objects in its central line.
  for(const [x,z] of [[-718,-2198],[-694,-2198],[-720,-2206],[-692,-2206]]){
    const f=K.edge({x,z},{x:x+1,z});
    const y=N.Terrain.groundAt(x,z)+(N.blockAt(x,z)?N.CURB_H:0);
    K.beam(batch,f,-1.15,1.15,y-.08,platform+.55,-1.15,1.15,0x825d41,N.RideGeometry);
    K.beam(batch,f,-.25,.25,platform+.55,platform+6.5,-.25,.25,0x805d43,N.RideGeometry);
    for(let j=0;j<13;j++){
      const a=j*2.4,rad=j%2?3.3:2.55,tint=j%3?0x587443:0x79904d;
      const pt=(r,h,w)=>[x+r*Math.cos(a)-w*Math.sin(a),platform+h,z+r*Math.sin(a)+w*Math.cos(a)];
      for(const side of [-1,1]){
        const tip=pt(rad,5.7,0),mid=pt(rad*.52,7.6,0),edge=pt(rad*.48,7.23,side*.48),root=pt(0,6.45,0);
        batch.triangle(root,edge,mid,tint);batch.triangle(mid,edge,tip,tint);
        batch.triangle(mid,edge,root,tint);batch.triangle(tip,edge,mid,tint);
      }
    }
  }
  for(let z=-2212,j=0;z>=-2480;z-=18,j++){
    const side=j%2?1:-1,x=Math.max(-762,-706+Math.min(0,z+2280)*.42)+side*4.8;
    const f=K.edge({x,z},{x,z:z-1});
    K.beam(batch,f,-.78,.78,platform-.12,platform+.55,-.44,.44,trim,N.RideGeometry);
    K.beam(batch,f,-.7,.7,platform+.55,platform+.76,-.37,.37,0x46684c,N.RideGeometry);
    if(j%3===0)K.bench(batch,f,2.2,platform,0,N.RideGeometry);
    if(j%2===0){
      K.beam(batch,f,-.07,.07,platform+.76,platform+5.85,-.07,.07,cream,N.RideGeometry);
      K.beam(batch,f,-.05,.8,platform+5.72,platform+5.8,-.055,.055,trim);
      K.panel(batch,f,.09,.76,platform+3.93,platform+5.72,.025,awnings[j%4]);
      K.panel(batch,f,.18,.67,platform+4.18,platform+4.34,.045,cream);
    }
  }
  carousel(batch,glass);
  if(full){
    marketTables(batch);
    shopSigns(group);
    for(let j=0;j<8;j++){
      const row=shops[2+j*4],f=shopFrame(row[1],row[2],row[4]),h=platform+9.8;
      K.beam(batch,f,-.056,.056,h-1.8,h+2.9,-.055,.055,cream);
      const a=f.at(0,h+2.85),b=f.at(1.65,h+2.38,.28),c=f.at(3,h+2.55,-.12),d=f.at(0,h+1.78);
      const tint=awnings[j%4];batch.triangle(a,b,d,tint);batch.triangle(b,c,d,tint);batch.triangle(d,b,a,tint);batch.triangle(d,c,b,tint);
    }
  }
  for(let z=-2224;z>=-2480;z-=32){
    const x=Math.max(-762,-706+Math.min(0,z+2280)*.42)-5.7;
    const edge=K.edge({x,z},{x:x+1,z});
    if(full){
      K.lamp(batch,glass,edge,0,platform,0,N.RideGeometry);
      const end=11.4;
      K.beam(batch,edge,end-.08,end+.08,platform,platform+5.8,-.08,.08,trim,N.RideGeometry);
      for(let j=0;j<12;j++){
        const u=j*end/12,v=(j+1)*end/12;
        const height=t=>platform+5.8-.72*Math.sin(Math.PI*t/end);
        batch.quad(edge.at(u,height(u),0),edge.at(v,height(v),0),edge.at(v,height(v)+.04,0),edge.at(u,height(u)+.04,0),trim);
        K.beam(glass,edge,v-.065,v+.065,height(v)-.14,height(v),-.065,.065,0xffdf99);
      }
    }
  }
  batch.finish(group,resources.mat,'Pier 39 retail village');
  glass.finish(group,resources.light,'Pier 39 shop windows and lanterns');
}
N.SFPier39={build,replaced,shops,shopFrame,perimeter,inscription,platform};
})();
