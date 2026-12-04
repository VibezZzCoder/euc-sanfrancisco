(function () {
const N = window.NYC, K = N.SFWaterfrontKit;
const sand = 0xbfb7a9, border = 0xd0c7ae, iron = 0x40564c;
// Stations follow the clear strip between the streetcar reservation, mapped
// sheds and surveyed shoreline. Z increases south towards the right-field walk.
const walk = [[1280,172.8],[1279.7,178.4],[1280,185],[1282,215],[1278,306],[1275,349],
  [1272,376],[1269,424],[1268,490],[1272,552],[1274,574],[1269,584],
  [1262,592],[1257,603],[1255,630],[1257,641],[1263,649],[1273,655],
  [1446,642],[1522,636.5],[1531,637],[1535,645],[1538,678],[1536,685],[1527,689],
  [1272,709],[1265,713],[1262,721],[1264,746],[1269,758],[1270,775],
  [1267,782],[1251,790],[1246,798],[1245,811],[1246,823],[1250,842],[1255,860],[1256,900],
  [1259,924],[1264,949],[1266,990],[1265,1020],[1268,1050],[1262,1080],
  [1262,1118],[1268,1148]];
const marinaStart=898, marinaEnd=902;
const terrain = (x,z)=>N.Terrain.groundAt(x,z)+(N.blockAt(x,z)?N.CURB_H:0);
const frame = (a,b)=>K.edge({x:a[0],z:a[1]},{x:b[0],z:b[1]});
const point = (x,y,z)=>[x,y,z];

// Solid quay fill below the walking surface. Keep its flat collision cap
// below the lowest corner; support remains the actual sloping floor.
function foundation(ring) {
  const low=N.Terrain.waterLevel-.45, high=Math.min(...ring.map(p=>p[1]))-.045;
  N.RideGeometry.addPrism(ring.map(([x,,z])=>({x,z})),low,high);
}
function quayFace(batch,a,b,tint=0x827867) {
  const low=N.Terrain.waterLevel-.45;
  batch.quad(a,b,[b[0],low,b[2]],[a[0],low,a[2]],tint);
}

// The floor mesh, including each intermediate vertex on a ramp, is its own
// physics input. Keep fittings in a different batch so they can't become floor.
function floor(parent,material,name,lit=false) {
  const mesh=K.batch({facadeLighting:lit}),positions=[];
  return {
    quad(a,b,c,d,tint,glow) {
      mesh.quad(a,b,c,d,tint,glow);
      positions.push(...a,...b,...c,...a,...c,...d);
    },
    finish() {
      N.RideGeometry.addTriangles(new Float32Array(positions),null,'pavement',{layered:true,shore:true});
      mesh.finish(parent,material,`South Beach floor: ${name}`);
    }
  };
}

function walkSections() {
  const offsets=[-2.15,-1.9,0,2.15],rows=[];
  const frames=walk.slice(1).map((p,i)=>frame(walk[i],p));
  const axes=walk.map((_,i)=>{
    const prev=frames[Math.max(0,i-1)],next=frames[Math.min(frames.length-1,i)];
    const scale=1+prev.dx*next.dx+prev.dz*next.dz;
    return [(prev.dz+next.dz)/scale,-(prev.dx+next.dx)/scale];
  });
  for(let i=1;i<walk.length;i++) {
    const f=frames[i-1],n=Math.ceil(f.length/1.5);
    for(let j=i===1?0:1;j<=n;j++) {
      const u=j*f.length/n;
      // Point east across the path in the same order as the Pier 28 seam.
      const [cx,,cz]=f.at(u,0),tangent=j/n;
      const [nx,nz]=axes[i-1].map((v,k)=>v+(axes[i][k]-v)*tangent);
      const cross=offsets.map(v=>[cx+nx*v,0,cz+nz*v]);
      const [, ,z]=cross[2];
      const highest=Math.max(...cross.map(([x,,z])=>terrain(x,z)))+.09;
      const level=z>=185 && z<=349 ? 4.32 : z>=376 && z<=582 ? 4.55
        : z>=630 && z<=800 ? 4.28 : z>=868 && z<=939 ? 4.84 : -Infinity;
      for(const p of cross) p[1]=Math.max(highest,level);
      rows.push({cross,z});
    }
  }
  // Blend up to a raised apron before its edge, and down after it. In
  // particular the low point on the old Pier 28 ramp stays exactly in place.
  for (const direction of [1,-1]) {
    for(let i=direction===1?1:rows.length-2;i>=0 && i<rows.length;i+=direction) {
      const a=rows[i-direction],b=rows[i];
      const rise=.064*Math.hypot(a.cross[2][0]-b.cross[2][0],a.z-b.z);
      for(const p of b.cross)p[1]=Math.max(p[1],a.cross[2][1]-rise);
    }
  }
  const seam=rows[0].cross.map(p=>terrain(p[0],p[2])+.004);
  for(const {cross,z} of rows) if(z<185) for(const [i,p] of cross.entries()) {
    p[1]=seam[i]+(4.32-seam[i])*(z-172.8)/(185-172.8);
  }
  // Preserve the four shared vertices, then fade the narrow border into the inner crossfall.
  for(const {cross,z} of rows)if(z>172.8 && z<185){
    const [a,b,c]=cross, fade=Math.min(1,(z-172.8)/2.8);
    const slope=(c[1]-b[1])/Math.hypot(c[0]-b[0],c[2]-b[2]);
    a[1]+=fade*(b[1]-slope*Math.hypot(b[0]-a[0],b[2]-a[2])-a[1]);
  }
  return rows;
}

function path(parent,resources,rows,obstacles) {
  let paving, fittings,glass;

  let lampDue=22,run=0,section=0;
  for(let i=1;i<rows.length;i++) {
    if(!paving){paving=floor(parent,K.deckPaving()??resources.walk,'promenade',true);fittings=K.batch();glass=K.batch();}
    const a=rows[i-1].cross,b=rows[i].cross;
    foundation([a[0],b[0],b[3],a[3]]);
    for(let c=0;c<3;c++)paving.quad(a[c],b[c],b[c+1],a[c+1],c===0?border:i%6===0?0xbab1a2:sand,3);
    const f=K.edge(a[2],b[2]); run+=f.length;section+=f.length;
    if(i===rows.length-1)quayFace(fittings,b[3],b[0]);
    for(const side of [0,3]) {
      const p=a[side],q=b[side];
      const from=rows[i-1].z,to=rows[i].z;
      const meets=(start,end)=>from>=start && to<=end;
      const meetsApron=side===3 && (meets(185,334)||meets(376,582)||meets(778,798)||
        (from>=marinaStart && from<marinaEnd));
      if(meetsApron || side===0 && meets(871,937))continue;
      if(side===3)quayFace(fittings,p,q);else quayFace(fittings,q,p);
    }
    // The shore street narrows against Pier 38's west return. Go round
    // its working shed on a piled timber margin, clear of moving cars.
    const pier38=rows[i].z>=630 && rows[i].z<755;
    if(pier38 && run%7<f.length) {
      for(const p of [a[0],a[3]]) {
        const v=p===a[0]?1.95:-1.95;
        K.beam(fittings,f,-.19,.19,N.Terrain.waterLevel-.22,p[1]-.03,v-.18,v+.18,0x554b3f);
      }
    }
    if(run>=lampDue && !pier38 && !(rows[i].z>=755 && rows[i].z<=811)) {
      const parkLamp=rows[i].z>=871 && rows[i].z<=937;
      const offset=parkLamp?9.8:3.4;
      const [x,,z]=f.at(0,0,offset);
      // Landward standards leave all the deck mouths and the riding band open.
      if (!obstacles.some(o=>x>=o.minX-.4 && x<=o.maxX+.4 &&
          z>=o.minZ-.4 && z<=o.maxZ+.4)) {
        const base=parkLamp?a[0][1]:terrain(x,z);
        if(N.DATA.lightTerrain) {
          K.beam(fittings,f,-.09,.09,base,base+3.25,offset-.09,offset+.09,iron,N.RideGeometry);
          K.beam(glass,f,-.16,.16,base+3.25,base+3.70,offset-.16,offset+.16,0xffdd9a,N.RideGeometry);
          K.beam(fittings,f,-.20,.20,base+3.70,base+3.79,offset-.2,offset+.2,iron,N.RideGeometry);
        } else K.lamp(fittings,glass,f,0,base,offset,N.RideGeometry,parkLamp?3:1.8);

        lampDue=run+29;
      }
    }
    if(section>=175 || i===rows.length-1) {
      paving.finish();fittings.finish(parent,resources.mat,'South Beach standards');
      glass.finish(parent,resources.light,'South Beach lanterns');paving=null;section=0;
    }
  }

}

// Level slabs and a single full-width access strip. The same two end
// vertices are reused for the next quad; no mesh extends under its neighbour.
function apron(parent,r,rows,start,end,far,name,grass=false) {
  const slab=floor(parent,r.paving,name,true),fittings=K.batch(),edges=[];
  const lawn=grass?floor(parent,r.lawn,name+' lawn'):null;
  const selected=rows.filter(row=>row.z>=start && row.z<=end);
  const top=far[0][1];
  for(let i=0;i<selected.length;i++) {
    const near=selected[i].cross.at(-1);
    const t=(selected[i].z-selected[0].z)/(selected.at(-1).z-selected[0].z);
    const outer=far[0].map((v,j)=>v+(far[1][j]-v)*t);
    const width=outer[0]-near[0];
    const p=(d)=>point(near[0]+d,top,near[2]+(outer[2]-near[2])*d/width);
    edges.push([near,p(Math.min(width*.4,grass?4.4:12)),p(width-4.3),outer]);
    if(!i)continue;
    const a=edges[i-1],b=edges[i];
    foundation([a[0],b[0],b[3],a[3]]);
    for(let c=0;c<3;c++)(c===1&&grass?lawn:slab).quad(a[c],b[c],b[c+1],a[c+1],
      c===2?border:grass?sand:i%12===0?0x777571:0x666763,2);
  }
  // The piling line faces the water; the parked bollards sit on the slab.
  const outside=K.edge(far[1],far[0]);
  quayFace(fittings,far[0],far[1]);
  K.deckEdge(fittings,outside,top,N.Terrain.waterLevel,!N.DATA.lightTerrain,true);
  const faces=[edges[0],edges.at(-1).slice().reverse()];
  for(const face of faces)for(let i=1;i<face.length;i++) {
    quayFace(fittings,face[i-1],face[i]);
  }
  if(!grass && !N.DATA.lightTerrain) {
    // Faded loading-bay stripes along the long axis of the working apron.
    const lanes=frame([1320,196],[1514,182]);
    for(let row=0;row<5;row++)for(let bay=0;bay<35;bay++) {
      const u=bay*5.3,v=row*23;
      fittings.quad(lanes.at(u,top+.009,v),lanes.at(u,top+.009,v+7),
        lanes.at(u+.11,top+.009,v+7),lanes.at(u+.11,top+.009,v),0xd7cfaa);
    }
  }
  if(!grass) {
    const service=frame([1310,216],[1510,198]);
    for(let j=0;j<3;j++) {
      const u=18+j*57,v=18+j%2*32;
      fittings.quad(service.at(u,top+.014,v),service.at(u,top+.014,v+13),service.at(u+21,top+.014,v+13),service.at(u+21,top+.014,v),0x565753);
      K.beam(fittings,service,u-.2,u+.2,top,top+12,v-.2,v+.2,iron,N.RideGeometry);
      const [x,,z]=service.at(u,top,v); K.poolAt(x,top,z,7);
      K.beam(fittings,service,u-1.6,u+1.6,top+12,top+12.4,v-.34,v+.34,0xbab2a2);
    }
    for(let u=18;u<outside.length-6;u+=31){
      K.beam(fittings,outside,u-.23,u+.23,top,top+.3,-6.2,-5.85,iron,N.RideGeometry);
      K.beam(fittings,outside,u-.64,u+.64,top+.3,top+.52,-6.2,-5.85,iron,N.RideGeometry);
    }
  }
  if(grass) K.railing(fittings,outside,top,.1,outside.length-.1,-.12,N.RideGeometry);
  else for(let u=6;u<outside.length-3;u+=24)
    K.beam(fittings,outside,u-.32,u+.32,top,top+.48,-6.35,-5.83,iron,N.RideGeometry);
  if(grass) for(let u=18;u<outside.length-9;u+=32)
    K.bench(fittings,outside,u,top,-7.25,N.RideGeometry);
  slab.finish();lawn?.finish();fittings.finish(parent,r.mat,name+' quay fittings');
}

function pier40(parent,r,rows) {
  const slab=floor(parent,K.deckPaving()??r.mat,'Pier 40'),fittings=K.batch(),y=4.28;
  const edge=rows.filter(row=>row.z>=778 && row.z<=798).map(row=>row.cross.at(-1));
  const inner=[1318,y,799.6],outer=[1318,y,804.2];
  for(let i=1;i<edge.length;i++) {
    const lerp=j=>inner.map((v,k)=>v+(outer[k]-v)*j/(edge.length-1));
    slab.quad(edge[i-1],edge[i],lerp(i),lerp(i-1),sand);
    foundation([edge[i-1],edge[i],lerp(i),lerp(i-1)]);
  }
  const tipA=[1459,y,788.8],tipB=[1459,y,793.4];
  slab.quad(inner,outer,tipB,tipA,border);
  foundation([inner,outer,tipB,tipA]);
  for(const [a,b] of [[edge[0],inner],[inner,tipA],[tipA,tipB],[tipB,outer],[outer,edge.at(-1)]])
    quayFace(fittings,a,b);
  const seawall=K.edge(outer,tipB);
  K.deckEdge(fittings,seawall,y,N.Terrain.waterLevel,true,true);
  K.railing(fittings,seawall,y,0,seawall.length,-.12,N.RideGeometry);
  slab.finish();fittings.finish(parent,r.mat,'Pier 40 timber edge');
}

function pier38Rails(parent,r,rows) {
  const rails=K.batch();
  for(const [a,b] of [[1273,1446],[1446,1522],[1527,1272]]) {
    const get=x=>rows.find(row=>Math.abs(row.cross[2][0]-x)<.001 && row.z>635 && row.z<714);
    const s=get(a),e=get(b),f=K.edge(s.cross[3],e.cross[3]);
    // The short breaks at bends remain open as loading gaps. Each straight
    // guard is complete in itself with both its own end posts on the deck.
    K.railing(rails,f,4.28,1.2,f.length-1.2,.19,N.RideGeometry);
  }
  rails.finish(parent,r.mat,'Pier 38 quay rails');
}

function harbourShed(parent,r) {
  const id=5733,{header,table,verts}=N.DATA.buildings;
  const [base,roof,,start,count]=table.subarray(id*header.fields.length);
  const pts=Array.from({length:count},(_,i)=>({x:verts[2*(start+i)],z:verts[2*(start+i)+1]}));
  const outline=K.batch({facadeLighting:true}),walls=K.batch({facadeLighting:true}),eave=roof-1.25;
  const ridge=(a,b)=>[(a.x+b.x)/2,roof+1.25,(a.z+b.z)/2];
  const low=pts.map(p=>[p.x,eave,p.z]),east=ridge(pts[3],pts[0]),west=ridge(pts[1],pts[2]);
  const covering=floor(parent,r.mat,'Pier 40 shed roof');
  covering.quad(low[0],low[1],west,east,0x879596);
  covering.quad(west,low[2],low[3],east,0x99a3a0);
  covering.finish();
  // The cargo apron spans the east door and meets both existing pier decks
  // along their actual north edges (their join is at x=1459, z=788.8).
  const apron=floor(parent,K.deckPaving()??r.mat,'Pier 40 cargo apron'),top=4.28,tip=1462.5;
  const southZ=x=>x<1459 ? 788.8+(1459-x)*(799.6-788.8)/(1459-1318) : 788.8;
  const edgePoint=(x,z)=>[x,top,z];
  const north=edgePoint(pts[0].x,pts[0].z),south=edgePoint(pts[3].x,pts[3].z);
  const corner=edgePoint(south[0],southZ(south[0]));
  const middle=edgePoint(1459,southZ(1459)),end=edgePoint(tip,southZ(tip));
  const joint=edgePoint(1459,north[2]);
  const wallToQuay=edgePoint(1459,south[2]);
  apron.quad(north,south,wallToQuay,joint,0x9b907e);
  apron.quad(south,corner,middle,wallToQuay,0x9b907e);
  apron.quad(joint,middle,end,edgePoint(tip,north[2]),0x9b907e);
  apron.finish();
  const front=K.edge(edgePoint(tip,north[2]),end);
  K.beam(outline,front,0,front.length,top-.38,top-.008,-.16,0,0x66574a);
  for(let u=.3;u<front.length;u+=3.7){
    K.beam(walls,front,u-.19,u+.19,N.Terrain.waterLevel-.36,top-.38,-.32,-.03,0x51483f);
  }
  for(let i=0;i<4;i++) {
    const f=K.edge(pts[i],pts[(i+1)%4]),w=f.length;
    const gable=i%2===1,doorL=w*.25,doorR=w*.75;
    for(const [l,h] of gable?[[0,doorL],[doorR,w]]:[[0,w]]){
      K.panel(outline,f,l,h,base-.4,eave,0,0x91938b);
      for(let u=l+.35;u<h;u+=.46)K.panel(walls,f,u-.045,u,base,eave,.012,0x737971);
    }
    if(gable) {
      outline.triangle(low[i],low[(i+1)%4],i===1?west:east,0xa3a398);
      if(i===1)K.beam(outline,f,-.25,w+.25,3.65,4.26,.04,1.0,0x675b4f);
      for(let u=.5;u<w;u+=4)K.beam(walls,f,u-.22,u+.22,N.Terrain.waterLevel-.3,3.7,.32,.76,0x4f493e);
      const deck=4.28; // adjacent quay; mapped building base is below it
      K.beam(walls,f,doorL,doorR,deck-.3,deck+.015,-4.8,.03,0x747064);
      K.panel(walls,f,doorL,doorR,base,eave,-4.8,0x494a40,16);
      for(const u of [doorL,doorR-.22])K.beam(walls,f,u,u+.22,base,eave,-4.8,0,0x777769);
      for(let j=0;j<3;j++){
        const u=doorL+1.1+j*2.2;
        K.beam(walls,f,u,u+1.85,deck+.02,deck+1.25,-4.2,-2.8,0x997754);
        K.beam(walls,f,u+.16,u+1.6,deck+1.25,deck+1.94,-4,-3,0x80644d);
      }
      for(const u of [1.5,w-3.5])for(let j=0;j<3;j++){
        K.beam(walls,f,u,u+2,4.5+j*.58,4.67+j*.58,.08,.68,0x8c7154);
        K.beam(walls,f,u,u+.1,4.15,6.3,.6,.7,iron);
      }
      for(const u of [w*.22,w*.78])
        K.beam(walls,f,u-.19,u+.19,3.7,eave+1.07,-.14,.32,0xa39d90,N.RideGeometry);
      K.beam(walls,f,w*.22,w*.78,eave-.5,eave+1.07,-.14,.32,0xcac6b8);
      K.inscription(parent,f,'PIER 40',w/2,eave+.25,.34,8.5,1.35,'#293a39','#d4c9ac');
      for(const u of [w*.08,w*.82]) {
        K.panel(walls,f,u,u+w*.10,4.45,7.35,.032,0x42575a,35);
        K.beam(walls,f,u,u+w*.10,6,6.14,.036,.12,0xc6bda7);
      }
    } else {
      for(let u=5;u<w-4;u+=9.6) {
        K.panel(walls,f,u-2.7,u+2.7,6.7,8.95,.035,0x586969,Math.round(u)%4?6:53);
        K.panel(walls,f,u-.065,u+.065,6.7,8.95,.05,iron);
        K.beam(walls,f,u-2.86,u+2.86,6.52,6.7,-.04,.18,0x8e8d81);
      }
    }
  }
  // Front bays are recessed; stop the body at the rear of each loading bay.
  const spine=K.edge(west,east),half=K.edge(pts[0],pts[3]).length/2;
  K.beam(K.batch(),spine,4.8,spine.length-4.8,base-.4,eave,-half,half,iron,N.RideGeometry);
  for(const side of [[0,4.8],[spine.length-4.8,spine.length]])for(const [v,w] of [[-half,-half*.5],[half*.5,half]])
    K.beam(K.batch(),spine,...side,base-.4,eave,v,w,iron,N.RideGeometry);
  outline.finish(parent,r.mat,'Pier 40 cargo hall');
  walls.finish(parent,N.SFEmbarcadero.material(true),'Pier 40 loading bay detail');
}

function park(parent,r,rows) {
  const lawn=floor(parent,r.lawn,'South Beach Park'),path=floor(parent,K.deckPaving()??r.paving,'South Beach Park paths',true),walls=K.batch();
  const selected=rows.filter(row=>row.z>=871 && row.z<=937);
  let previous;
  for(const [i,row] of selected.entries()) {
    const near=row.cross[0],t=i/(selected.length-1);
    const breadth=6+28*Math.sin(t*Math.PI)**.7;
    const line=[0,.10,.34,.58,.82,1].map(fraction=>{
      const x=near[0]-breadth*fraction,z=near[2];
      return fraction?[x,near[1],z]:near;
    });
    if(previous)for(let j=1;j<line.length;j++)
      (j===1||j===5?path:lawn).quad(previous[j],line[j],line[j-1],previous[j-1],sand,2);
    const drop=p=>[p[0],terrain(p[0],p[2])-.10,p[2]];
    if(previous) {
      foundation([previous[0],line[0],line.at(-1),previous.at(-1)]);
      const a=previous.at(-1),b=line.at(-1);
      if(a[2]>898 && b[2]<910) {
        // A public side entrance from the original park. The level path
        // ends flush at the top; the same drawn slope takes the wheel down.
        const toe=p=>[p[0]-13,terrain(p[0]-13,p[2])+.003,p[2]];
        const across=(p,t)=>toe(p).map((v,k)=>v+(p[k]-v)*t);
        for(let j=0;j<8;j++){
          const ring=[across(a,j/8),across(b,j/8),across(b,(j+1)/8),across(a,(j+1)/8)];
          path.quad(...ring,sand,2);foundation(ring);
        }
        if(i<2 || selected[i-2].cross[0][2]<=898)quayFace(walls,toe(a),a);
        if(!selected[i+1] || selected[i+1].cross[0][2]>=910)quayFace(walls,b,toe(b));
      } else walls.quad(b,a,drop(a),drop(b),0x948b76);
    }
    if(i===0||i===selected.length-1)for(let j=1;j<line.length;j++) {
      const a=line[j-1],b=line[j],face=[a,b,drop(b),drop(a)];
      walls.quad(...(i===0?face.reverse():face),0x948b76);
    }
    previous=line;
  }
  lawn.finish();path.finish();
  walls.finish(parent,r.mat,'South Beach Park terrace edges');
}

function plant(sites) {
  for(let i=0;i<18;i++) {
    const z=201+i*22;
    const end=walk.findIndex(p=>p[1]>=z),a=walk[end-1],b=walk[end];
    const x=a[0]+(b[0]-a[0])*(z-a[1])/(b[1]-a[1])-4.6;
    if(!sites.some(p=>Math.hypot(p.x-x,p.z-z)<4))
      sites.push({x,z,y:terrain(x,z),species:4,tier:3,scale:1.23+.09*Math.cos(i),yaw:i*2.3});
  }
  for(const [x,z] of [[1239,882],[1232,894],[1230,910],[1240,923],[1246,930]]) {
    sites.push({x,z,y:4.84,species:0,tier:3,scale:1.35,yaw:x});
  }
}

// The marina floats are not a bank. Project the water entry onto the
// nearest fixed quay, then let normal recovery check the full rider volume,
// moving occupants and departure before it can choose any of these points.
function marinaBanks(x,z) {
  if(x<1245 || x>1508 || z<720 || z>1058)return [];
  const lines=[[[1459,791.15],[1476.7,791.15]],[[1318,801.9],[1457,791.25]],[[1260,900.5],[1272.5,900.5]]];
  for(let i=1;i<walk.length;i++)if(walk[i-1][1]>=798 && walk[i][1]<=1080)
    lines.push([walk[i-1],walk[i]]);
  const candidates=[];
  for(const [a,b] of lines) {
    const dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz);
    const t=((x-a[0])*dx+(z-a[1])*dz)/length;
    for(const offset of [0,-2,2]) {
      const u=Math.max(0,Math.min(length,t+offset))/length;
      candidates.push({x:a[0]+u*dx,z:a[1]+u*dz,headingY:Math.atan2(dx,dz)});
    }
  }
  return candidates.sort((a,b)=>Math.hypot(a.x-x,a.z-z)-Math.hypot(b.x-x,b.z-z));
}

// Coordinates of each shared boat are fore/aft (+x), height above water,
// and beam (+z). Instance matrices also place the hull contact ring.
function fleet(parent,r,berths) {
  const T=N.THREE, water=N.Terrain.waterLevel;
  const paint=[0x213e58,0xded9c6,0x853f39,0xc8cfcd];
  const local=frame([0,0],[10,0]);
  for(let type=0;type<4;type++) {
    const slips=berths.filter(b=>b.type===type);
    if(!slips.length)continue;
    const mesh=K.batch({facadeLighting:true}),cruiser=type===3;
    const extent=cruiser?1.95:1.68;
    const rim=[[-5,-.72],[-3.6,-1],[1,-1],[3.5,-.7],[5.6,0],[3.5,.7],[1,1],[-3.6,1],[-5,.72]];
    const top=rim.map(([x,z])=>[x,1.24,z*extent]);
    const boot=top.map(([x,,z])=>[x*.93,.36,z*.9]),keel=top.map(([x,,z])=>[x*.8,-.26,z*.55]);
    for(let i=0;i<rim.length;i++) {
      const j=(i+1)%rim.length;
      mesh.quad(keel[i],keel[j],boot[j],boot[i],0x273936);
      mesh.quad(boot[i],boot[j],top[j],top[i],paint[type],4);
      mesh.triangle([0,1.24,0],top[j],top[i],0xccbda0,4);
    }
    const box=(x1,x2,y1,y2,z1,z2,color)=>K.beam(mesh,local,x1,x2,y1,y2,z1,z2,color);
    box(-2.6,1.6,1.24,cruiser?2.65:2.05,-1.15,1.15,0xece4cc);
    for(const z of [-1.16,1.16])for(let x=-2.3;x<1.2;x+=.92)
      box(x,x+.69,1.55,cruiser?2.42:1.91,z-.018,z+.018,0x344d56);
    const h=cruiser?5.4:15+type*1.1;
    if(cruiser){box(-2.9,1.9,2.65,2.88,-1.35,1.35,0x294c65);box(-1.4,.4,2.88,3.9,-.75,.75,0xdddccc);}
    box(.5,.75,cruiser?3.9:2.05,h,-.12,.12,0xbcbcb0);
    if(!cruiser){
      box(-3.8,.62,3.25,3.52,-.18,.18,0x756859);
      box(-3.65,.61,3.52,3.98,-.23,.23,type===1?0xd3ccb4:0x49647a);
      // Furled forestay from mast truck to bow, substantial enough to read from shore.
      mesh.quad([.6,h-.16,0],[.95,h-.45,0],[5.33,1.35,0],[5.03,1.35,0],0xdcd9c8);
      mesh.quad([5.03,1.35,.015],[5.33,1.35,.015],[.95,h-.45,.015],[.6,h-.16,.015],0xdcd9c8);
    }
    const proto=new T.Group();mesh.finish(proto,r.boat,'Moored vessel');
    const inst=new T.InstancedMesh(proto.children[0].geometry,r.boat,slips.length);
    inst.name=cruiser?'Cabin cruisers':'Moored sailing yachts '+(type+1);
    const marker=new T.InstancedMesh(new T.SphereGeometry(.23,6,4),r.light,slips.length);
    marker.name='Masthead riding lights';const pose=new T.Object3D();
    slips.forEach(({f,u,scale},i)=>{
      pose.position.set(...f.at(u,water,3.05));pose.rotation.y=f.angle;pose.scale.set(scale,scale,scale);pose.updateMatrix();
      inst.setMatrixAt(i,pose.matrix);
      const ring=top.map(([x,,z])=>{const p=f.at(u+x*scale,water,3.05+z*scale);return {x:p[0],z:p[2]}});
      N.RideGeometry.addPrism(ring,water-.26*scale,water+1.24*scale);N.RideGeometry.addTop(ring,water+1.24*scale,'pavement',{layered:true,shore:true});
      const cabin=(x1,x2,y1,y2,width)=>{
        const [x,y,z]=f.at(u+(x1+x2)*scale/2,water+(y1+y2)*scale/2,3.05);
        N.RideGeometry.addBox({x,y,z},{x:(x2-x1)*scale/2,y:(y2-y1)*scale/2,z:width*scale},f.angle,{top:true,layered:true});
      };
      cabin(-2.6,1.6,1.24,cruiser?2.65:2.05,1.15);
      if(cruiser){cabin(-2.9,1.9,2.65,2.88,1.35);cabin(-1.4,.4,2.88,3.9,.75);}
      pose.position.set(...f.at(u+.625*scale,water+h*scale,3.05));pose.updateMatrix();marker.setMatrixAt(i,pose.matrix);
    });
    parent.add(inst,marker);
  }
}

function harbour(parent,r,rows) {
  const floats=floor(parent,r.mat,'floating docks'),batch=K.batch(),lights=K.batch();
  const water=N.Terrain.waterLevel,y=water+.86,ride=N.RideGeometry;
  const at=(x,z)=>point(x,y,z);
  const rectangles=[],berths=[];
  const rect=(x1,z1,x2,z2)=>{
    const ring=[at(x1,z1),at(x1,z2),at(x2,z2),at(x2,z1)];
    floats.quad(...ring,0xb4a895);
    rectangles.push({ring,x1,z1,x2,z2});
    ride.addPrism(ring.map(([x,,z])=>({x,z})),water-.18,y);
  };
  // A continuous inclined slab; the land end meets the actual promenade
  // edge. Full width stays open at both ends, including under the side rails.
  const landA=rows.find(row=>row.z>=marinaStart).cross.at(-1);
  const landB=rows.find(row=>row.z>=marinaEnd).cross.at(-1);
  const apronA=[1274,landA[1],landA[2]],apronB=[1274,landB[1],landB[2]],spine=1343;
  // Follow each edge of the bend, not the chord between its endpoints.
  const mouth=rows.map(row=>row.cross.at(-1));
  for(let i=mouth.indexOf(landA);i<mouth.indexOf(landB);i++) {
    const a=mouth[i],b=mouth[i+1],ring=[a,b,[1274,b[1],b[2]],[1274,a[1],a[2]]];
    floats.quad(...ring,0xaaa491);foundation(ring);
  }
  quayFace(batch,landA,apronA);
  quayFace(batch,apronB,landB);
  // Short sections keep the solid cap close to the incline on the shore
  // and prevent a second, lower route into water beneath the gangway.
  for(let j=0;j<48;j++){
    const row=i=>[apronA,apronB].map(p=>[1274+(spine-1274)*i/48,p[1]+(y-p[1])*i/48,p[2]]);
    const a=row(j),b=row(j+1),ring=[a[0],a[1],b[1],b[0]];
    floats.quad(...ring,0xb0afa2);foundation(ring);
    quayFace(batch,a[0],b[0]);quayFace(batch,b[1],a[1]);
  }
  for(const land of [apronA,apronB]) {
    const far=at(spine,land[2]),f=K.edge(land,far);
    K.beam(batch,f,-.22,.22,water-.35,land[1],-.18,.18,0x5e584f);
    for(let i=0;i<=8;i++) {
      const h=land[1]+(y-land[1])*i/8,u=f.length*i/8;
      K.beam(batch,f,u-.055,u+.055,h,h+1.10,-.055,.055,iron,ride);
      if(i===8)continue;
      const end=f.length*(i+1)/8,h2=land[1]+(y-land[1])*(i+1)/8;
      // Horizontal balustrade panels step down the incline at shared posts.
      K.beam(batch,f,u,end,Math.min(h,h2)+1.01,Math.min(h,h2)+1.10,-.045,.045,iron,ride);
      K.beam(batch,f,u,end,Math.min(h,h2)+.55,Math.min(h,h2)+.63,-.045,.045,iron,ride);
    }
  }
  rect(spine,835,spine+3,1012);
  for(let j=0;j<5;j++) {
    const z=842+j*39, end=1452-(j%2)*15;
    rect(spine+3,z,end,z+2.8);
    for(let x=spine+10,i=0;x<end-4;x+=N.DATA.lightTerrain?16:9,i++) {
      // Finger floats extend at right angles to the main jetty. The stern
      // faces its dock, rather than a whole row of boats tied bow-to-stern.
      rect(x,z+2.8,x+1.0,z+14.1);
      const f=K.edge(at(x,z+2.8),at(x,z+14.1));
      berths.push({f,u:6.5,scale:1.02+.14*Math.cos(i+j),type:(i+2*j)%4});

    }
  }
  // A low landing and a timber apron across the east gable of Pier 40.
  const top=4.28;
  const apron=[[1459,top,788.8],[1459,top,793.4],[1478,top,793.4],[1478,top,788.8]];
  floats.quad(...apron,0x87765f);foundation(apron);
  for(let k=1;k<=3;k++)quayFace(batch,apron[k],apron[(k+1)%4]);
  rect(1474.8,722,1478,725);rect(1478,722,1480.5,780);
  for(let i=0;i<48;i++){
    const row=j=>[1474.8,1478].map(x=>[x,top+(y-top)*j/48,788.8+(725-788.8)*j/48]);
    const a=row(i),b=row(i+1),ring=[a[0],a[1],b[1],b[0]];
    floats.quad(...ring,0x948776);foundation(ring);quayFace(batch,b[0],a[0]);quayFace(batch,a[1],b[1]);
  }
  for(let j=0;j<4;j++){
    const z=736+j*12,finger=frame([1480.5,z],[1491,z]);
    rect(1480.5,z,1491,z+1.05);berths.push({f:finger,u:5.4,scale:.87,type:j});
  }
  fleet(parent,r,berths);
  // Draw only the exposed freeboard. Joined fingers and the landing would
  // otherwise have two coincident vertical walls beneath the riding surface.
  for(const box of rectangles)for(let i=0;i<4;i++) {
    const f=K.edge(box.ring[i],box.ring[(i+1)%4]);
    let spans=[[0,f.length]];
    for(const neighbour of rectangles) {
      if(neighbour===box)continue;
      const a=f.at(0,0,.01), vertical=Math.abs(f.dx)<.5;
      if(vertical?(a[0]<neighbour.x1||a[0]>neighbour.x2):(a[2]<neighbour.z1||a[2]>neighbour.z2))continue;
      const ends=vertical?[(neighbour.z1-a[2])*f.dz,(neighbour.z2-a[2])*f.dz]:
        [(neighbour.x1-a[0])*f.dx,(neighbour.x2-a[0])*f.dx];
      const low=Math.min(...ends),high=Math.max(...ends);
      spans=spans.flatMap(([s,e])=>[[s,Math.min(e,low)],[Math.max(s,high),e]].filter(([a,b])=>b>a));
    }
    for(const [s,e] of spans) {
      K.panel(batch,f,s,e,water-.18,y,0,0x756658);
      K.panel(batch,f,s,e,y-.53,y-.43,.015,0x383e3b);
    }
  }
  // Low concrete breakwater outside the slips, visible above the hulls.
  const barrier=frame([1476,815],[1457,1051]);
  K.beam(batch,barrier,0,barrier.length,water-.35,water+1.45,-1.3,1.3,0x97958a,ride);
  floats.finish();batch.finish(parent,r.mat,'South Beach moorings and breakwater');
  lights.finish(parent,r.light,'Harbour riding lights');
}

function build(parent,obstacles) {
  const first=parent.children.length,r=N.SFEmbarcadero.pierResources(),rows=walkSections();
  r.paving=N.SFEmbarcadero.material(true);
  r.boat=N.SFEmbarcadero.material(true);r.boat.side=N.THREE.DoubleSide;
  r.lawn=N.createParkLawnMaterial();
  r.walk=N.DATA.lightTerrain?r.mat:r.paving;
  path(parent,r,rows,obstacles);
  apron(parent,r,rows,185,334,[[1549,4.32,149],[1560,4.32,335]],'Piers 30–32');
  apron(parent,r,rows,376,582,[[1282,4.63,376],[1304,4.63,582]],'Brannan Street Wharf',true);
  pier40(parent,r,rows);
  pier38Rails(parent,r,rows);
  harbourShed(parent,r);
  park(parent,r,rows);
  harbour(parent,r,rows);
  N.SFBallpark?.build(parent,r,rows.at(-1).cross);
  for(const part of parent.children.slice(first))part.traverse(mesh=>{
    if(!mesh.isMesh || mesh.name==='Ballpark upper deck and towers' || mesh.name==='Ballpark scoreboard silhouette' || mesh.name==='Pier 40 cargo hall' || mesh.name.endsWith('shed roof'))return;
    mesh.userData.detailDistance=430;
  });
}
N.SFSouthBeach={build,plant,marinaBanks,shedId:5733};
})();
