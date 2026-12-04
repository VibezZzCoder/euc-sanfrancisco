// SF-specific curved flights. The smooth-support / posed-tyre separation follows
// VibezZzCoder's El Viejo San Juan js/sj-stairs.js (MIT); geometry here is SF's.
(function () {
  const N = window.NYC;
  const cells = new Map();
  const tyreCache = new WeakMap();
  const key = (x,z) => Math.floor(x/2)*65536 + Math.floor(z/2);

  function footprint(ring) {
    const minX=Math.min(...ring.map(p=>p.x)), maxX=Math.max(...ring.map(p=>p.x));
    const minZ=Math.min(...ring.map(p=>p.z)), maxZ=Math.max(...ring.map(p=>p.z));
    const planes=ring.map((a,i)=>{
      const b=ring[(i+1)%ring.length], nx=b.z-a.z, nz=a.x-b.x;
      return [nx,0,nz,-nx*a.x-nz*a.z];
    });
    return {minX,maxX,minZ,maxZ,planes};
  }

  function remember(ring, height) {
    const face=footprint(ring);
    face.height=height;
    for(let x=Math.floor((face.minX-.4)/2);x<=Math.floor((face.maxX+.4)/2);x++) {
      for(let z=Math.floor((face.minZ-.4)/2);z<=Math.floor((face.maxZ+.4)/2);z++) {
        const id=x*65536+z;
        if(!cells.has(id))cells.set(id,[]);
        cells.get(id).push(face);
      }
    }
  }

  // The near terrain mesh uses two-metre cells and the NE–SW diagonal.
  // A linear facet takes its maximum at a vertex of its clipped polygon.
  function bankMaximum(ring, terrain) {
    const f=footprint(ring), spacing=2;
    const left=terrain.originX+spacing*Math.floor((f.minX-terrain.originX)/spacing);
    const back=terrain.originZ+spacing*Math.floor((f.minZ-terrain.originZ)/spacing);
    let highest=-Infinity;
    for(let x=left;x<f.maxX;x+=spacing)for(let z=back;z<f.maxZ;z+=spacing){
      const corners=[[x,z],[x+spacing,z],[x,z+spacing],[x+spacing,z+spacing]]
        .map(([x,z])=>({x,z,y:terrain.groundAt(x,z)}));
      for(const indices of [[0,2,1],[1,2,3]]){
        let poly=indices.map(i=>corners[i]);
        for(const [nx,,nz,offset] of f.planes){
          if(!poly.length)break;
          const result=[];
          let a=poly.at(-1),da=nx*a.x+nz*a.z+offset;
          for(const b of poly){
            const db=nx*b.x+nz*b.z+offset;
            if((da<0)!==(db<0)){
              const t=da/(da-db);
              result.push({x:a.x+t*(b.x-a.x),z:a.z+t*(b.z-a.z),y:a.y+t*(b.y-a.y)});
            }
            if(db>=0)result.push(b);
            a=b;da=db;
          }
          poly=result;
        }
        for(const p of poly)highest=Math.max(highest,p.y);
      }
    }
    return highest;
  }

  function registerSupport(sections,runs,ride) {
    const anchors=[];
    for(let i=0;i<runs.length;i++) {
      const {start,end,y}=runs[i];
      const previous=runs[i-1]?.y ?? y, next=runs[i+1]?.y ?? y;
      if(y>=previous) anchors.push([start,y]);
      if(y>=next) anchors.push([end,y]);
    }
    const pos=[],idx=[];
    let a=0;
    for(let i=0;i<sections.length;i++) {
      while(a+2<anchors.length && anchors[a+1][0]<=i)a++;
      const [s,lo]=anchors[a],[e,hi]=anchors[a+1];
      const t=e>s?(i-s)/(e-s):0;
      const p=sections[i];
      // Both cheeks use the same nose plane; a constant pair of anchors gives a level landing.
      const y=lo+(hi-lo)*t;
      for(const side of [0,2])pos.push(p[side].x,y,p[side].z);
      const k=i*2;
      if(i)idx.push(k-2,k-1,k+1,k-2,k+1,k);
    }
    ride?.addTriangles(pos,idx,'pavement',{source:'hill-incline',replacesTerrain:true});
  }

  // Sample the posed tyre's rings against the finite tops. Clamp the visual rig
  // only; sampling the controller point loses the pitch and near-wall offsets.
  const circle=Array.from({length:144},(_,i)=>[Math.cos(i*Math.PI/72),Math.sin(i*Math.PI/72)]);
  const tyreProfile = [[-.0375,.824],[-.02325,.928],[-.01125,.986],[0,1],
    [.01125,.986],[.02325,.928],[.0375,.824]];
  function seat(rig,pose) {
    const near=cells.get(key(pose.x,pose.z));
    if(!near || pose.airHeight>.01 || pose.crashBlend>0 || pose.ragdollBlend>0)return;
    let tyre=tyreCache.get(rig);
    if(!tyre){tyre=rig.group.getObjectByName('euc-tyre');if(!tyre)return;tyreCache.set(rig,tyre);}
    tyre.updateWorldMatrix(true,false);
    const m=tyre.matrixWorld.elements;
    let lift=-Infinity;
    for(const f of near){
      if(Math.abs(f.height-pose.y)>.4 || m[12]+.32<f.minX || m[12]-.32>f.maxX || m[14]+.32<f.minZ || m[14]-.32>f.maxZ)continue;
      for(const [axial,fraction] of tyreProfile){
        const radius=fraction*rig.visualTyreRadius;
        for(const [c,s] of circle){
          const y=m[13]+m[5]*axial+radius*(m[1]*c+m[9]*s);
          if(y>m[13]-.05 || f.height-y<=lift)continue;
          const x=m[12]+m[4]*axial+radius*(m[0]*c+m[8]*s);
          const z=m[14]+m[6]*axial+radius*(m[2]*c+m[10]*s);
          if(f.planes.every(q=>q[0]*x+q[2]*z+q[3]>=-1e-8))lift=f.height-y;
        }
      }
    }
    if(Number.isFinite(lift))rig.group.position.y+=lift+.005;
  }
  function quarryReserve(x,z){
    // The turning landings extend five metres either side of the Sansome
    // pedestrian link. Leave the excavated strip and cheek foundations clear.
    const dx=x+117.3,dz=z+1486.4, along=-.98718*dx+.15602*dz;
    return along>=-1 && along<=36.2 && Math.abs(.15602*dx+.98718*dz)<=6.8;
  }
  N.sfStairs={cuts:[],begin:()=>cells.clear(),footprint,bankMaximum,remember,registerSupport,seat,quarryReserve};
})();
