(function(){
const N=window.NYC,T=N.THREE,K=N.SFWaterfrontKit;
const factory=new Set([5966,6000,6289,6506,4660,5762]);
const sheds=new Set([5631,5641,5661,6794]);
const buildings=new Set([...factory,...sheds,6588,5845,5590,8908,14838]);
const ground=(x,z)=>N.Terrain.groundAt(x,z)+(N.blockAt(x,z)?N.CURB_H:0);
const cream=0xe4d9be, iron=0x3c4946, brick=0x9b604b, water=()=>N.Terrain.waterLevel;
function fishingBasinCut(){
  // Two mapped street blocks extend over the moorings. Drape otherwise
  // lays pavement at water + curb height, covering both the bay and boats.
  // Clip only that submerged contour within the fishing harbor. The actual
  // quays rise metres above it; their dry paving and its support survive.
  const minX=-1630,maxX=-1218,minZ=-2256,maxZ=-2150;
  return {minX,maxX,minZ,maxZ,planes:[[1,0,0,-minX],[-1,0,0,maxX],
    [0,0,1,-minZ],[0,0,-1,maxZ],[0,-1,0,water()+N.CURB_H+.07]]};
}
// Mapped wharf buildings are drawn with the Embarcadero's shed material, whose night glow reads a per-vertex
// 'facadeNight' value. These batches carry it (zero: no lit openings) so the material finds its attribute.
const lit={facadeLighting:true};
// Night bytes for the panes (same scale as the Embarcadero sheds: occupied 50-95, dark 3): a fixed scatter per
// building, pane and floor. Factories (Ghirardelli) about 40% lit, the crab market a quarter (a few late
// occupants), the Maritime Museum 30%. Day is unchanged: the glow starts with uInteriorGlow above golden hour.
function paneNight(id,face,bay,floor,share){
  const h=(Math.imul(id,73856093)^Math.imul(face+1,19349663)^Math.imul(bay+1,83492791)^Math.imul(floor+1,-1640531535))>>>0;
  return h%100<share?50+(h>>>8)%4*15:3;
}
function facade(group,material,id,pts,base,roof,colliders,bounds){
  if(id===8908||id===14838){
    // The two mapped terminal roofs cross the only dry entrance. Keep their
    // lidar rooflines; the walking lane passes beneath them at deck height.
    const batch=K.batch(lit),ride=N.RideGeometry;
    const triangles=T.ShapeUtils.triangulateShape(pts.map(p=>new T.Vector2(p.x,-p.z)),[]);
    for(const tri of triangles){
      batch.triangle(...tri.map(i=>[pts[i].x,roof,pts[i].z]),0x777e71);
      batch.triangle(...tri.slice().reverse().map(i=>[pts[i].x,roof-.32,pts[i].z]),cream);
    }
    ride?.addPrism(pts,roof-.32,roof);ride?.addTop(pts,roof,'wood',{layered:true});
    for(let i=0;i<pts.length;i++){
      const f=K.edge(pts[i],pts[(i+1)%pts.length]);if(!f)continue;
      K.panel(batch,f,0,f.length,roof-.32,roof,0,cream);
      if(f.length<3.7)continue;
      // Cantilever the southwest corner of the small canopy from the other
      // supports. Both the rendered post and its collider obstructed the turn.
      if(id===14838 && i===1){
        const cross=K.edge(pts[1],pts[0]);
        K.beam(batch,cross,0,cross.length,roof-.54,roof-.32,-.30,-.06,iron,ride);
        continue;
      }
      let d=Math.min(f.length-.22,.46);
      // Carry the southern canopy from the eastern kerb, clear of Hyde's swept lane.
      if(id===8908 && i===2)d=f.length-.16;
      K.beam(batch,f,d-.09,d+.09,base-.4,roof-.32,-.23,-.05,0x6f6455,ride);
    }
    batch.finish(group,material,'Hyde Pier covered entrance');return;
  }
  if(id===5590){garage(group,material,pts,base,roof,colliders);return;}
  if(sheds.has(id)){
    N.SFEmbarcadero.shed(group,material,id,pts,base,roof,colliders,bounds);
    if(id===5641){
      const front=pts.map((p,i)=>K.edge(p,pts[(i+1)%pts.length])).filter(f=>f && f.length>12)
        .sort((a,b)=>b.at(b.length/2,0)[2]-a.at(a.length/2,0)[2])[0];
      const b=K.batch(lit),u=front.length*.5;
      K.beam(b,front,u-6.3,u+6.3,roof-.3,roof+1.8,-3.1,.12,0xd3cbba,N.RideGeometry);
      K.beam(b,front,u-6.55,u+6.55,roof+1.8,roof+2.08,-3.3,.3,cream,N.RideGeometry);
      b.finish(group,material,'Pier 45 headhouse');
      N.SFPier39.inscription(group,'FISH HARBOR · 45',10,1.35,...front.at(u,roof+.9,.14),front.angle);
    }
    return;
  }
  const batch=K.batch(lit),museum=id===6588,market=id===5845;
  const wall=museum?0xe4dfcb:market?0x837461:id===-5590?0xab9980:brick,ledge=museum?0xcccec0:market?cream:0xb78769;
  const tris=T.ShapeUtils.triangulateShape(pts.map(p=>new T.Vector2(p.x,-p.z)),[]);
  for(const tri of tris)batch.triangle(...tri.map(i=>[pts[i].x,roof,pts[i].z]),museum?0xd9d7c7:0x746a60);
  for(let i=0;i<pts.length;i++){
    const f=K.edge(pts[i],pts[(i+1)%pts.length]);if(!f)continue;
    K.panel(batch,f,0,f.length,base-1,roof,0,wall);
    K.panel(batch,f,0,f.length,roof-.38,roof,.035,ledge);
    if(f.length<2.1)continue;
    const bays=Math.max(1,Math.round(f.length/(museum?3.6:4.35))),w=f.length/bays;
    for(let j=0;j<bays;j++){
      const at=(j+.5)*w,half=w*(museum?.43:.33),[x,,z]=f.at(at,0,.12),g=ground(x,z);
      if(factory.has(id) && f.length>7 && roof>g+3.75){
        const radius=w*.38,spring=g+2.05;
        K.panel(batch,f,at-radius,at+radius,g-.13,spring,.05,0x362f29);
        K.panel(batch,f,at-.76,at+.76,g+.04,spring-.04,.07,0x745444);
        // shop glazing in the arcade: lit like the piers' shopfronts, most bays
        K.panel(batch,f,at-.59,at+.59,g+.65,spring-.18,.084,0x516367,paneNight(id,i,j,-1,80)>3?40:3);
        const segments=N.DATA.lightTerrain?5:12;
        for(let k=0;k<segments;k++){
          const arch=(t,r,d)=>f.at(at+r*Math.cos(t),spring+r*.72*Math.sin(t),d);
          const a=k*Math.PI/segments,b=(k+1)*Math.PI/segments;
          batch.triangle(f.at(at,spring,.05),arch(a,radius,.05),arch(b,radius,.05),0x413a32);
          batch.quad(arch(a,radius,.32),arch(a,radius+.21,.32),arch(b,radius+.21,.32),arch(b,radius,.32),k===Math.floor(segments/2)?cream:ledge);
          if(!N.DATA.lightTerrain)batch.quad(arch(a,radius,.055),arch(a,radius,.32),arch(b,radius,.32),arch(b,radius,.055),0x765343);
        }
        for(const side of [-1,1]){
          const u=at+side*(radius+.10);
          K.beam(batch,f,u-.1,u+.1,g-.25,spring,0,.32,ledge,N.RideGeometry);
        }
        K.beam(batch,f,at-w/2,at+w/2,roof-.62,roof-.48,0,.24,ledge);
      }
      for(let top=roof-1.2,floor=0;top-1.8>g+(factory.has(id)?3.55:.35);top-=museum?3.55:3.85,floor++){
        K.panel(batch,f,at-half,at+half,top-1.8,top,.035,museum?0x586f72:0x414d4f,paneNight(id,i,j,floor,museum?30:market?25:40));
        if(!N.DATA.lightTerrain){K.panel(batch,f,at-.055,at+.055,top-1.8,top,.065,ledge);
          K.panel(batch,f,at-half-.09,at+half+.09,top-1.94,top-1.8,.075,ledge);}
      }
    }
  }
  if(id===6000)clockTower(batch,roof);
  if(market){
    // Raised monitor roofs admit light to the long market hall. Their ends
    // and curbs sit entirely on its L-shaped roof.
    for(const z of [-2249,-2233,-2217,-2201,-2185]){
      const f=K.edge({x:-1234,z},{x:-1234,z:z+1});
      K.beam(batch,f,-4.7,4.7,roof,roof+.9,-1.7,1.7,0x536565,N.RideGeometry);
      K.beam(batch,f,-4.9,4.9,roof+.9,roof+1.08,-1.85,1.85,0x78847a,N.RideGeometry);
      for(const side of [-1,1])for(const u of [-3,-1,1,3])
        K.beam(batch,f,u-.07,u+.07,roof+.05,roof+.91,side*1.73-.03,side*1.73+.03,cream);
    }
  }
  if(museum){
    // The bathhouse is patterned after an ocean liner: a set-back bridge,
    // a long dark window band, rounded ends below and a mast on the upper deck.
    const bridge=K.edge({x:-1923,z:-1964},{x:-1922,z:-1964.16});
    K.beam(batch,bridge,-18,18,roof,roof+2.4,-2.8,2.8,0xc9c7b5,N.RideGeometry);
    K.beam(batch,bridge,-17.8,17.8,roof+.7,roof+1.85,-2.84,2.84,0x50646b);
    K.beam(batch,bridge,-18.3,18.3,roof+2.4,roof+2.64,-3,3,cream,N.RideGeometry);
    K.beam(batch,bridge,-.10,.10,roof+2.64,roof+8.4,-.10,.10,cream);
    K.beam(batch,bridge,-2.3,2.3,roof+6,roof+6.1,-.09,.09,cream);
  }
  colliders.push({...bounds,polygon:pts,minY:base-1,maxY:roof,buildingId:id,skipRoadNetwork:id!==5966});
  N.RideGeometry?.addTop(pts,roof,'pavement',{layered:true});
  batch.finish(group,material,`${museum?'Maritime Museum':market?'Crab market':'Brick factory'} ${id}`);
}
// Outline 5590 includes the garage south of the Embarcadero AND the narrow
// second-floor pedestrian bridge. Extruding their union down to the terrain
// previously put warehouse windows and a solid wall across Stockton Street.
function garage(group,material,pts,base,roof,colliders){
  const ring=pts.slice(31,52).map((p,i)=>i===3?{x:p.x,z:p.z+.85}:p),xs=ring.map(p=>p.x),zs=ring.map(p=>p.z);
  facade(group,material,-5590,ring,base,roof,colliders,{minX:Math.min(...xs),maxX:Math.max(...xs),minZ:Math.min(...zs),maxZ:Math.max(...zs)});
  const b=K.batch(lit),y=roof-3.2;
  const middle=(a,c)=>({x:(a.x+c.x)/2,z:(a.z+c.z)/2});
  const corner=middle(pts[30],pts[52]),rear=middle(pts[31],pts[51]);
  const end={x:-738.2,z:-2222.5};
  const f=K.edge(rear,corner),g=K.edge(corner,end),half=1.4;
  for(const e of [f,g]){
    K.beam(b,e,-.12,e.length+.12,y-.42,y,-half,half,0xb8ae97,N.RideGeometry);
    for(const side of [-1,1]){
      const o=side*(half-.08);K.railing(b,e,y,.05,e.length-.05,o,N.RideGeometry);
    }
  }
  for(const [e,fraction] of [[f,.82],[g,.48]]){
    const d=e.length*fraction,[x,,z]=e.at(d,0);
    K.beam(b,e,d-.35,d+.35,ground(x,z)-.5,y-.42,-.48,.48,0x998a75,N.RideGeometry);
  }
  const h=ground(end.x,end.z);
  K.beam(b,g,g.length-.85,g.length+.85,h-.4,y,-1.48,1.48,0x857263,N.RideGeometry);
  b.finish(group,material,'Stockton overhead pedestrian bridge');
}

function clockTower(batch,roof){
  const x=-1810,z=-1875,top=roof+10.8;
  const f=K.edge({x,z},{x:x+1,z});
  K.beam(batch,f,-3.8,3.8,roof,top,-3.8,3.8,brick,N.RideGeometry);
  K.beam(batch,f,-4.05,4.05,top-.28,top+.15,-4.05,4.05,cream);
  K.beam(batch,f,-3.92,3.92,top-5.3,top-5.05,-3.92,3.92,cream);
  const peak=[x,top+7.5,z];
  for(let j=0;j<4;j++){
    const a=j*Math.PI/2,co=Math.cos(a),si=Math.sin(a);
    const edge=K.edge({x:x+3.8*si,z:z+3.8*co},{x:x+3.8*si+co,z:z+3.8*co-si});
    batch.triangle(edge.at(-4.04,top+.15,.24),edge.at(4.04,top+.15,.24),peak,0x50695c);
    const cy=top-2.6;
    for(let k=0;k<24;k++){
      const t=k*Math.PI/12,v=t+Math.PI/12;
      batch.triangle(edge.at(0,cy,.04),edge.at(1.69*Math.cos(t),cy+1.69*Math.sin(t),.04),edge.at(1.69*Math.cos(v),cy+1.69*Math.sin(v),.04),cream);
      if(k%2===0)batch.triangle(edge.at(1.36*Math.cos(t),cy+1.36*Math.sin(t),.065),edge.at(1.56*Math.cos(t-.05),cy+1.56*Math.sin(t-.05),.065),edge.at(1.56*Math.cos(t+.05),cy+1.56*Math.sin(t+.05),.065),iron);
    }
    K.panel(batch,edge,-.06,.06,cy-.1,cy+1.08,.09,iron);K.panel(batch,edge,-.86,.07,cy-.062,cy+.062,.095,iron);
  }
}
function crabSign(group,batch){
  const x=-1219.3,z=-2170,y=ground(x,z),f=K.edge({x,z},{x:x+.4,z:z-.92});
  K.beam(batch,f,-.22,.22,y-.1,y+4.64,-.19,.19,iron,N.RideGeometry);
  K.beam(batch,f,-.39,.39,y,y+.35,-.38,.38,0x827665,N.RideGeometry);
  // Photo 051: handles beyond the enclosing rim, a cream letter ring and
  // red Dungeness crab. The open space between spokes stays transparent.
  const c=document.createElement('canvas');c.width=c.height=512;const ctx=c.getContext('2d');
  ctx.translate(256,256);ctx.lineCap='round';
  function stroke(points,col,width){ctx.beginPath();points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.lineWidth=width;ctx.strokeStyle=col;ctx.stroke();}
  function oval(x,y,rx,ry,colour,angle=0){ctx.fillStyle=colour;ctx.beginPath();ctx.ellipse(x,y,rx,ry,angle,0,2*Math.PI);ctx.fill();}
  for(let j=0;j<10;j++){ctx.save();ctx.rotate(j*Math.PI/5);stroke([[0,-138],[0,-237]],'#514634',14);oval(0,-231,10,17,'#625741');ctx.restore();}
  ctx.strokeStyle='#514634';ctx.lineWidth=12;ctx.beginPath();ctx.arc(0,0,200,0,2*Math.PI);ctx.stroke();
  oval(0,0,168,168,'#4b4d40');oval(0,0,160,160,'#f3e5bd');oval(0,0,100,100,'#bfaa79');oval(0,0,94,94,'#f1e3b8');
  function letters(text,from,to,r){ctx.fillStyle='#3c402e';ctx.font='bold 26px Georgia, serif';ctx.textAlign='center';ctx.textBaseline='middle';
    [...text].forEach((letter,i)=>{const a=from+(to-from)*i/(text.length-1);ctx.save();ctx.translate(r*Math.sin(a),-r*Math.cos(a));ctx.rotate(a);ctx.fillText(letter,0,0);ctx.restore();});}
  letters("FISHERMAN’S WHARF",-1.86,1.86,134);ctx.fillStyle='#3c402e';ctx.textAlign='center';ctx.font='bold 18px Georgia, serif';ctx.fillText('SAN FRANCISCO',0,120);
  for(const side of [-1,1]){ctx.save();ctx.scale(side,1);for(let j=0;j<4;j++)stroke([[21,3+j*5],[48+j*3,-5+j*9],[68+j*3,1+j*11]],'#a3422b',5);
    stroke([[24,-5],[48,-27],[49,-43]],'#9c3d29',8);oval(50,-45,10,14,'#af4a2e',.28);stroke([[52,-50],[62,-64]],'#a3422b',5);stroke([[47,-49],[46,-62]],'#a3422b',5);ctx.restore();}
  oval(0,4,38,24,'#a9462a');oval(-7,-2,24,8,'#c55c36');
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;map.userData.sfKeepResolution=true; // lettering: never halved on Light
  const mat=new T.MeshStandardNodeMaterial({map,alphaTest:.35,side:T.FrontSide,roughness:.88});
  mat.emissiveNode=N.TSL.texture(map).rgb.mul(N.cityUniforms.uInteriorGlow).mul(.39);
  const geom=new T.PlaneGeometry(5.1,5.1),yaw=.85;
  for(const face of [-1,1]){
    const sign=new T.Mesh(geom,mat);sign.name='Fisherman’s Wharf crab wheel';
    sign.rotation.y=yaw+(face<0?Math.PI:0);
    sign.position.set(x+face*.065*Math.sin(yaw),y+6.7,z+face*.065*Math.cos(yaw));group.add(sign);
  }
  const rim=K.edge({x,z},{x:x+Math.cos(yaw),z:z-Math.sin(yaw)});
  K.beam(batch,rim,-.96,.96,y+4.53,y+4.7,-.12,.12,iron,N.RideGeometry);
  for(const u of [-.91,.91])K.beam(batch,rim,u-.075,u+.075,y+4.68,y+4.99,-.05,.05,iron);
}
function market(batch){
  for(let j=0;j<6;j++){
    const x=-1221.2-j*.32,z=-2189-j*6.35,y=ground(x,z);
    const f=K.edge({x,z},{x:x-.04,z:z-1});
    K.beam(batch,f,-2.36,2.36,y-.08,y+1.03,-.62,.59,0x53645a,N.RideGeometry);
    K.beam(batch,f,-2.43,2.43,y+1.03,y+1.14,-.65,.62,cream,N.RideGeometry);
    for(const u of [-2.3,2.3])K.beam(batch,f,u-.07,u+.07,y+1.14,y+2.94,-.62,-.48,iron,N.RideGeometry);
    for(let k=0;k<8;k++){
      const a=-2.48+k*.62,b=a+.62,c=k%2?[0xa85142,0x884134,0xb56344][j%3]:cream;
      batch.quad(f.at(a,y+2.95,-.61),f.at(a,y+2.6,.78),f.at(b,y+2.6,.78),f.at(b,y+2.95,-.61),c);
      K.panel(batch,f,a,b,y+2.4,y+2.61,.78,c);
    }
    if(!N.DATA.lightTerrain)for(const u of (j%2?[-1.6,0,1.6]:[-1.2,1.2])){
      const [px,,pz]=f.at(u,0,0),r=.31;
      for(let k=0;k<12;k++){const pt=(t,r,h)=>[px+r*Math.cos(t),y+h,pz+r*Math.sin(t)],a=k*Math.PI/6,b=(k+1)*Math.PI/6;
        batch.quad(pt(b,r,1.14),pt(a,r,1.14),pt(a,r,1.55),pt(b,r,1.55),0x7d817b);batch.triangle(pt(b,r,1.55),pt(a,r,1.55),pt(0,0,1.61),0xa29c8e);}
    }
  }
}
// Stations along the centre of the municipal pier's actual DEM land tongue.
const municipal=[[-2161,-2148],[-2166,-2170],[-2171,-2210],[-2174,-2240],[-2172,-2270],[-2166,-2300],[-2156,-2330],[-2141,-2360],[-2126,-2380],[-2108,-2400],[-2081,-2420],[-2055,-2430],[-2025,-2436],[-1995,-2432]];
function paving(batch,glass,points,width,extras=true){
  const pos=[];
  const sections=points.map(([x,z],i)=>{
    const a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
    return [-1,1].map(side=>[x-side*width*dz/len,0,z+side*width*dx/len]);
  });
  for(let i=1;i<sections.length;i++){
    const a=sections[i-1],b=sections[i],n=Math.ceil(Math.hypot(b[0][0]-a[0][0],b[0][2]-a[0][2])/2);
    const rowHeights=Array.from({length:n+1},(_,j)=>{
      const t=j/n,l=a[0].map((v,k)=>v+(b[0][k]-v)*t),r=a[1].map((v,k)=>v+(b[1][k]-v)*t);
      return Math.max(...Array.from({length:9},(_,k)=>ground(l[0]+(r[0]-l[0])*k/8,l[2]+(r[2]-l[2])*k/8)));
    });
    const point=(j,k)=>{
      const t=j/n,u=k/8,at=axis=>(a[0][axis]*(1-u)+a[1][axis]*u)*(1-t)+(b[0][axis]*(1-u)+b[1][axis]*u)*t;
      const x=at(0),z=at(2);
      // Set the section from its highest terrain sample; a sidewalk does not
      // roll off the bank along with the DEM. A slight crown sheds rain.
      const highest=rowHeights[j];return [x,highest+.045+.025*(1-Math.abs(2*u-1)),z];
    };
    for(let j=0;j<n;j++)for(let k=0;k<8;k++){
      const A=point(j,k),B=point(j,k+1),C=point(j+1,k+1),D=point(j+1,k);
      batch.quad(A,B,C,D,k===7?(j%3===0?0xc7c3b8:0xbeb9ae):j%5===0?0xb4ab9f:0xb8afa1);pos.push(...A,...B,...C,...A,...C,...D);
    }
    if(extras){
      const [x,y,z]=point(0,8),[u,,v]=point(n,8),f=K.edge({x,z},{x:u,z:v});
      if(i%2===0&& !N.DATA.lightTerrain)K.lamp(batch,glass,f,0,y,0,N.RideGeometry);
    }
  }
  N.RideGeometry?.addTriangles(new Float32Array(pos),null,'pavement',{layered:true,shore:true});
}
function hydeDeckLevel(p){
  // The pier outline stops at the tidal bank. Carry its floor level from the
  // dry street, not from the much lower edge of the DEM inside that outline.
  const f=K.edge(p.ring[16],p.ring[17]);
  return Math.max(...[0,.25,.5,.75,1].map(t=>{
    const [x,,z]=f.at(t*f.length,0,15);return ground(x,z);
  }))+.055;
}
function hydeLanding(group,resources,p,top){
  const shell=K.batch(),glass=K.batch(),full=!N.DATA.lightTerrain;
  p.ring.forEach((a,i)=>{const f=K.edge(a,p.ring[(i+1)%p.ring.length]);if(!f)return;
    K.deckEdge(shell,f,top,water(),full,true);
    if(full && f.length>45){K.lamp(shell,glass,f,f.length*.5,top,-.48,N.RideGeometry,2.0);
      K.beam(shell,f,2.8,3.1,top,top+.46,-.6,-.3,iron,N.RideGeometry);}
  });
  // A painted double edge leads past the mapped sheds (15420 and 15620),
  // then back to the middle of the narrow deck. It adds no collision lip.
  const route=[[-1666,-2228],[-1670,-2230],[-1676,-2233],[-1681,-2238],[-1687,-2247],[-1698,-2257],[-1704,-2265],[-1712,-2275],[-1728,-2290]];
  for(let i=1;i<route.length;i++){
    const [x,z]=route[i-1],[u,v]=route[i],line=K.edge({x,z},{x:u,z:v});
    for(const side of [-1,1]){
      const offset=side*1.7,y=top+.018;
      shell.quad(line.at(0,y,offset),line.at(0,y,offset+.12),line.at(line.length,y,offset+.12),line.at(line.length,y,offset),0xe4c587);
    }
  }
  const f=K.edge(p.ring[16],p.ring[17]);
  K.gangway(shell,f,.5,15,f.length,top,false,ground);
  shell.finish(group,resources.mat,'Hyde Street Pier piles and landing');glass.finish(group,resources.light,'Hyde Street Pier lanterns');
}
function beach(batch,promenade){
  // Find the first backshore contour south of the cove. Draping onto the
  // original DEM preserves the tidal edge and keeps the sandy beach rideable.
  const edge=[];for(let x=-2050;x<=-1810;x+=2){
    let z=-2080;while(z< -1960 && N.Terrain.groundAt(x,z)<.5)z++;
    if(z>=-1960)continue;edge.push([x,z]);
  }
  const pos=[];
  const sand=[0x66594b,0x726353,0x82705c,0x917b61,0xa28b6c,0xb19c7d,0xbda98a];
  for(let i=1;i<edge.length;i++){
    const a=edge[i-1],b=edge[i];
    for(let j=-3;j<9;j++){
      const pt=(p,j)=>{
        const spacing=1.8+.25*Math.sin(p[0]*.041),z=p[1]+j*spacing;
        if(j>=7){
          const crest=Math.max(...[7,8,9].map(k=>ground(p[0],p[1]+k*spacing)));
          return [p[0],crest+.055+.015*(j-7),z];
        }
        return [p[0],(j<0?N.Terrain.heightAt(p[0],z):ground(p[0],z))+.055,z];
      };
      const A=pt(a,j),B=pt(a,j+1),C=pt(b,j+1),D=pt(b,j);
      if(j>6)promenade.quad(A,B,C,D,i%5===0?0x847b6e:0x9a9282);
      else batch.quad(A,B,C,D,sand[Math.min(6,j+3)]);
      if(j>=0)pos.push(...A,...B,...C,...A,...C,...D);
    }
  }
  N.RideGeometry?.addTriangles(new Float32Array(pos),null,'dirt',{layered:true,shore:true});
  for(let i=0;i+4<edge.length;i+=4){
    const [x,z]=edge[i],[u,v]=edge[i+4];
    const f=K.edge({x,z:z+17},{x:u,z:v+17});
    if(x< -1976 || x> -1880){
      if(i%16===0 && !N.DATA.lightTerrain)K.bench(promenade,f,3.5,ground(x+3.5,z+17),0,N.RideGeometry);
      continue;
    }
    if(i%20===0)continue; // open aisles between the seating banks
    for(let j=0;j<5;j++){
      const [sx,,sz]=f.at(f.length/2,0,j+1),floor=ground(sx,sz);
      K.beam(promenade,f,.035,f.length-.035,floor-1.2,floor+.19+.21*j,j,j+.99,
        j%2?0xa5a199:0xb4afa5,N.RideGeometry);
      K.beam(promenade,f,.03,f.length-.03,floor+.19+.21*j,floor+.27+.21*j,j-.07,j+1,0xc7c1b3,N.RideGeometry);
    }
  }
}
function sandMaterial(){
  const canvas=document.createElement('canvas');canvas.width=canvas.height=96;
  const c=canvas.getContext('2d');c.fillStyle='#b29e81';c.fillRect(0,0,96,96);
  let seed=239;
  for(let i=0;i<1500;i++){
    seed=Math.imul(1664525,seed)+1013904223|0;
    c.fillStyle=i%3?'#96836e':'#d7c8ac';
    c.fillRect((seed>>>8)%96,(seed>>>18)%96,1+i%2,1);
  }
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
  map.wrapS=map.wrapT=T.RepeatWrapping;map.anisotropy=4;
  return new T.MeshStandardNodeMaterial({map,vertexColors:true,roughness:.98});
}
function coastalBank(batch){
  // Three low drifts face the cove. Keep the public path and the building pads
  // clear; vegetation clings to the measured slope instead of levelling it.
  for(const [cx,cz,span] of [[-2203,-2103,12],[-2218,-2104,14],[-2236,-2097,17]]){
    for(let j=0;j<27;j++){
      const x=cx+span*Math.cos(j*2.4)*Math.sqrt(j/27),z=cz+5.2*Math.sin(j*2.4)*Math.sqrt(j/27);
      const y=ground(x,z),radius=.85+(j%5)*.25,peak=[x,y+1.1+(j%3)*.18,z];
      for(let k=0;k<7;k++){
        const pt=k=>{const a=k*2*Math.PI/7,px=x+radius*Math.cos(a),pz=z+radius*Math.sin(a);return [px,ground(px,pz)-.08,pz];};
        batch.triangle(pt(k+1),pt(k),peak,[0x586d4b,0x677952,0x79845a][(k+j)%3]);
      }
    }
  }
}
function ferryArch(batch){
  const x=-1015,z=-2247,f=K.edge({x,z},{x:x+1,z}),y=ground(x,z);
  for(const s of [-1,1]){
    K.beam(batch,f,s*4-.65,s*4+.65,y-.6,y+8.8,-1.3,1.3,cream,N.RideGeometry);
    K.beam(batch,f,s*4-.84,s*4+.84,y+8.8,y+9.15,-1.4,1.4,0xa59a80);
  }
  for(let j=0;j<18;j++){
    const point=(j,r,d)=>{const a=j*Math.PI/18;return f.at(r*Math.cos(a),y+5.2+r*.85*Math.sin(a),d);};
    batch.quad(point(j,3.4,1.2),point(j,4.45,1.2),point(j+1,4.45,1.2),point(j+1,3.4,1.2),cream);
    batch.quad(point(j,3.4,-1.2),point(j,3.4,1.2),point(j+1,3.4,1.2),point(j+1,3.4,-1.2),0x8d8172);
    batch.quad(point(j+1,3.4,-1.2),point(j+1,4.45,-1.2),point(j,4.45,-1.2),point(j,3.4,-1.2),cream);
    batch.quad(point(j+1,4.45,-1.2),point(j+1,4.45,1.2),point(j,4.45,1.2),point(j,4.45,-1.2),0x838b83);
  }
}

function turntablePark(group,resources){
  // The transit package owns the moving car, rails and timber turntable.
  // Keep waiting furniture west of its circular sweep and the east approach.
  const b=K.batch(),g=K.batch();
  const queue=K.edge({x:-1695,z:-2042},{x:-1700,z:-2032});
  for(const u of [0,3.6,7.2,10.8]){
    const [x,,z]=queue.at(u,0);const y=ground(x,z);
    K.beam(b,queue,u-.09,u+.09,y-.10,y+1.03,-.09,.09,iron,N.RideGeometry);
    if(u<10){const [x2,,z2]=queue.at(u+3.6,0),end=ground(x2,z2)+.93;
      const a=queue.at(u,y+.93),d=queue.at(u,y+.99),c=queue.at(u+3.6,end+.06),p=queue.at(u+3.6,end);
      b.quad(a,p,c,d,iron);b.quad(d,c,p,a,iron);
      // The narrow top rail follows the ground between its two posts.
      N.RideGeometry?.addPrism([[-.035,0],[.035,0],[.035,3.6],[-.035,3.6]].map(([v,w])=>{
        const [x,,z]=queue.at(u+w,0,v);return {x,z};}),Math.min(y+.93,end),Math.max(y+.99,end+.06));
    }
  }
  const bench=K.edge({x:-1702,z:-2032},{x:-1698,z:-2042});
  for(const u of [2,7]){const [x,,z]=bench.at(u,0);K.bench(b,bench,u,ground(x,z),0,N.RideGeometry);}
  if(!N.DATA.lightTerrain)K.lamp(b,g,bench,0,ground(-1702,-2032),0,N.RideGeometry);
  b.finish(group,resources.mat,'Hyde and Beach waiting rails and seats');g.finish(group,resources.light,'Turntable park lantern');
}

function build(group,resources){
  const b=K.batch(),g=K.batch();crabSign(group,b);market(b);
  b.finish(group,resources.mat,'Taylor Street crab stands');
  const arch=K.batch();ferryArch(arch);
  const ferryFloor=ground(-1015,-2247);
  N.SFPier39.inscription(group,'FERRY LANDING',5.8,.77,-1015,ferryFloor+8.69,-2245.74,0);
  const loading=K.edge({x:-1015,z:-2247},{x:-1014,z:-2247});
  for(let v=-8;v<=3;v+=1.55)K.beam(arch,loading,-3.32,3.32,ferryFloor-.12,ferryFloor+.05,v,v+.53,0x705e4d,N.RideGeometry);
  arch.finish(group,resources.mat,'Pier 43 ferry arch');
  const shore=K.batch(),sand=K.batch();beach(sand,shore);K.deckRibbon(shore,municipal,3.7,(i,x,z)=>i===0?ground(x,z)+.025:4.18);
  sand.finish(group,sandMaterial(),'Aquatic Park tidal sand');
  const sandGeo=group.children[group.children.length-1].geometry,pos=sandGeo.attributes.position;
  const uv=new Float32Array(pos.count*2);
  for(let i=0;i<pos.count;i++){uv[i*2]=pos.getX(i)/3.5;uv[i*2+1]=pos.getZ(i)/3.5;}
  sandGeo.setAttribute('uv',new T.BufferAttribute(uv,2));
  paving(shore,g,[[-2160,-2108],[-2166,-2104],[-2172,-2100],[-2178,-2095],[-2185,-2090],[-2192,-2086],[-2204,-2079],[-2212,-2071],[-2217,-2061]],1.35,false);
  coastalBank(shore);
  const court=K.edge({x:-1868,z:-1940},{x:-1867,z:-1940.16});
  const plaza=ground(-1868,-1940);
  for(let i=0;i<12;i++){
    const y=plaza+.15*(i+1),v=i*.42;
    K.beam(shore,court,-2.8,2.8,plaza-.55,y,v,v+.42,0xb39c81,N.RideGeometry);
  }
  K.beam(shore,court,-3.3,3.3,plaza-.45,plaza+1.8,5.04,9,0xad9782,N.RideGeometry);
  // End the cove walk against a planted retaining bank approaching Fort Mason.
  for(let i=0;i<9;i++){
    const x=-2162-i*3,z=-2110+i*2.1,f=K.edge({x,z},{x:x-3,z:z+2.1});
    const h=ground(x,z);
    K.beam(shore,f,0,f.length,h-.75,h+.53,-.24,.24,0x8f897b,N.RideGeometry);
    for(let j=0;j<3;j++){
      const u=.45+j*1.15,[px,,pz]=f.at(u,0,-.85),y=ground(px,pz),r=.65;
      for(let k=0;k<6;k++){
        const a=k*Math.PI/3,b=(k+1)*Math.PI/3;
        shore.triangle([px+r*Math.cos(b),y+.2,pz+r*Math.sin(b)],[px+r*Math.cos(a),y+.2,pz+r*Math.sin(a)],
          [px,y+.8+.14*Math.sin(i+j),pz],j%2?0x63754d:0x78815a);
      }
    }
  }
  shore.finish(group,resources.mat,'Aquatic Park municipal pier');g.finish(group,resources.light,'Municipal pier lamps');
  turntablePark(group,resources);
  N.SFWharfBoats.build(group);
}
N.SFWharf={build,buildings,facade,municipal,hydeDeckLevel,hydeLanding,fishingBasinCut};
})();
