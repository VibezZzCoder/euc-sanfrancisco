(function(){
// The moored fleet is scenery below the public decks. All transforms are
// fixed; a whole basin's hulls share one geometry and one draw submission.
const N=window.NYC,T=N.THREE;
function hullGeometry(){
  const pos=[];
  const stations=[[-.5,.02,.5],[-.38,.36,.36],[-.08,.5,.29],[.34,.45,.32],[.49,.31,.35]];
  function ring([z,r,y]){return [[-r,y,z],[r,y,z],[r*.83,-.13,z],[0,-.5,z],[-r*.83,-.13,z]];}
  const rings=stations.map(ring);
  for(let i=1;i<rings.length;i++)for(let j=0;j<5;j++){
    const a=rings[i-1],b=rings[i],k=(j+1)%5;pos.push(...a[j],...b[j],...b[k],...a[j],...b[k],...a[k]);
  }
  for(const [i,rev] of [[0,false],[4,true]])for(let j=1;j<4;j++){
    const r=rings[i];pos.push(...r[0],...r[rev?j+1:j],...r[rev?j:j+1]);
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.computeVertexNormals();return g;
}
function build(parent){
  if(N.DATA.lightTerrain)return;
  const material=new T.MeshStandardNodeMaterial({roughness:.8});
  const geom={hull:hullGeometry(),box:new T.BoxGeometry(),round:new T.SphereGeometry(.5,10,7),pole:new T.CylinderGeometry(.5,.5,1,6)};
  function basin(name,emit){
    const rows=new Map();
    function part(shape,x,y,z,sx,sy,sz,tint,yaw=0,tilt=0){
      if(!rows.has(shape))rows.set(shape,[]);
      const obj=new T.Object3D();obj.position.set(x,y+N.Terrain.waterLevel,z);obj.rotation.order='YXZ';obj.rotation.set(tilt,yaw,0);
      obj.scale.set(sx,sy,sz);obj.updateMatrix();rows.get(shape).push([obj.matrix,tint]);
    }
    emit(part);
    for(const [shape,list] of rows){
      const m=new T.InstancedMesh(geom[shape],material,list.length);
      // The city detail-distance pass uses the mesh origin. Keep transforms
      // local to the basin, not kilometres away from its geometry bounds.
      for (const [matrix] of list) m.position.add(new T.Vector3().setFromMatrixPosition(matrix));
      m.position.divideScalar(list.length);
      list.forEach(([matrix,tint],i)=>{
        matrix.elements[12]-=m.position.x;matrix.elements[13]-=m.position.y;matrix.elements[14]-=m.position.z;
        m.setMatrixAt(i,matrix);m.setColorAt(i,new T.Color(tint));
      });
      m.name=`${name} ${shape}`;m.castShadow=m.receiveShadow=true;m.computeBoundingSphere();
      m.userData.detailDistance=(name.includes('historic')?1800:520)+m.boundingSphere.radius;parent.add(m);
    }
  }
  const white=0xe4e2d2,navy=0x344e61,wood=0x987452;
  const piers=N.WATERFRONT_PIERS.filter(p=>p.cx< -550 && p.cz< -2100).map(({ring})=>{
    const xs=ring.map(p=>p.x),zs=ring.map(p=>p.z);
    return {ring,left:Math.min(...xs),right:Math.max(...xs),front:Math.min(...zs),back:Math.max(...zs)};
  });
  function vessel(part,x,z,yaw,w,l,kind,i){
    const h=kind==='sub'?4:Math.max(1.15,w*.36),c=Math.cos(yaw),s=Math.sin(yaw);
    if(kind==='boat'){
      // Several apparent open berths skim the baked bank. Screen the entire
      // waterline, including the pointed bow, before allocating this boat.
      for(const u of [-w/2,0,w/2])for(const v of [-l*.5,-l*.38,-l*.08,l*.34,l*.49]){
        const p={x:x+c*u+s*v,z:z-s*u+c*v};
        if(N.Terrain.groundAt(p.x,p.z)>N.Terrain.waterLevel+.12)return false;
        if(piers.some(b=>p.x>=b.left && p.x<=b.right && p.z>=b.front && p.z<=b.back &&
          N.WorldCollision.inside(p,b.ring)))return false;
      }
    }
    const put=(shape,u,y,v,sx,sy,sz,col,angle=0)=>part(shape,x+c*u+s*v,y,z-s*u+c*v,sx,sy,sz,col,yaw+angle);
    function spar(u0,y0,v0,u1,y1,v1,width,tint){
      const du=u1-u0,dv=v1-v0,dy=y1-y0,horizontal=Math.hypot(du,dv);
      const u=(u0+u1)/2,v=(v0+v1)/2;
      part('pole',x+c*u+s*v,(y0+y1)/2,z-s*u+c*v,width,Math.hypot(horizontal,dy),width,
        tint,yaw+Math.atan2(du,dv),Math.atan2(horizontal,dy));
    }
    if(kind==='sub'){
      put('round',0,.33,0,w,h,l,0x586065);put('box',0,2.8,-3,2.8,4.4,9,0x697073);put('pole',0,6.1,-4,.18,3,.18,navy);return;
    }
    const tall=kind==='sail',ferry=kind==='ferry',cargo=kind==='cargo',large=l>30;
    put('hull',0,h*.1,0,w,h,l,large?0x474f50:[navy,0x427472,0xb45e47,white][i%4]);
    put('hull',0,h*.4,0,w*.98,h*.34,l*.99,large?0x6b6559:white);
    if(ferry){
      put('hull',0,.10,0,w*1.012,h*.30,l*1.006,0x925540);
      for(let j=0;j<2;j++){const y=1.65+2.2*j;put('box',0,y,0,w*.87,2.05,l*.70,white);
        for(let k=-5;k<=5;k++)for(const side of [-1,1])
          put('box',side*w*.437,y+.25,k*l*.055,.10,.76,l*.045,navy);
        put('box',0,y+1.04,0,w*.98,.25,l*.76,white);}
      for(const u of [-2.5,2.5]){put('pole',u,8.3,2,1.6,5,1.6,0xa19a79);put('pole',u,10.68,2,1.66,.4,1.66,navy);}
      put('box',0,6.3,-l*.22,5.5,2.3,8,white);for(const u of [-w*.46,w*.46])put('round',u,1.7,-1,1.4,5.4,8.5,0x945839);return;
    }
    put('box',0,h*.65,.13*l,w*.61,h*.7,l*(large?.21:.32),white);
    put('box',0,h*1.04,.13*l,w*.63,h*.34,l*(large?.2:.26),navy);
    put('box',0,h*1.25,.13*l,w*.70,.22,l*(large?.24:.34),large?white:wood);
    if(cargo){put('box',0,5,4,w*.64,4,l*.16,0xadada1);put('pole',0,9,6,2.25,5.6,2.25,0x795f4e);}
    const positions=tall?[-.32,0,.29]:cargo?[-.3,.31]:[-.12];
    for(const v of positions){const height=tall?29-Math.abs(v)*15:cargo?13:i%3===0?8.5:5;
      put('pole',0,height/2+h*.4,l*v,large?.36:.095,height,large?.36:.095,tall?wood:white);
      if(tall)for(let j=0;j<4;j++)put('box',0,height*(.49+j*.14),l*v,w*(1.55-j*.24),.21,.24,wood);
      if(tall){
        for(const side of [-1,1]){
          spar(0,height*.91,l*v,w*.42*side,h*.51,l*v+4,.11,navy);
          spar(0,height*.87,l*v,w*.4*side,h*.51,l*v-3,.085,navy);
        }
        spar(0,height*.92,l*v,0,h*.70,l*(v-.19),.105,navy);
      }
      if(cargo){
        for(const side of [-1,1]){
          spar(0,4,l*v,side*w*.34,11,l*v-side*10,.47,0x999987);
          spar(0,height,l*v,side*w*.34,11,l*v-side*10,.1,navy);
        }
      }
      if(!large&&i%3!==0)put('box',0,height*.73,l*v,w*.65,.075,.085,white);
    }
    if(tall){
      spar(0,h*.52,-l*.43,0,5.3,-l*.60,.46,wood);
      spar(0,5.3,-l*.60,0,23,-l*.32,.13,navy);
      put('box',0,2.5,-l*.16,w*.57,1.8,7,0xb4a692);
      put('box',0,3.43,-l*.16,w*.63,.16,7.4,white);
    }
    return true;
  }
  basin('Pier 39 marina',part=>{
    for(let i=0;i<72;i++){
      const side=i%2?1:-1,row=Math.floor(i/2),z=-2232-row*7.1;
      const lane=Math.max(-762,-706+Math.min(0,z+2280)*.42);
      let shore=lane+side*12;
      while(Math.abs(shore-lane)<95 && N.Terrain.groundAt(shore,z)>N.Terrain.waterLevel+.05)shore+=side;
      if(Math.abs(shore-lane)>=95)continue;
      const x=shore+side*9;
      const berthed=vessel(part,x,z,side*1.24+(i%3)*.04,3.05,8.3+i%4,'boat',i);
      if(berthed && row%2===0)part('box',x,.3,z-2.95,12,.6,.85,wood,-side*.22);
    }
  });
  basin('Sea lion landing',part=>{
    for(let i=0;i<7;i++){
      const x=-831-(i%2)*10-Math.floor(i/2)*1.35,z=-2428-Math.floor(i/2)*9.7;
      part('box',x,.28,z,7.5,.55,5.15,0x796c59,.1);
      for(let j=0;j<[9,3,6,1,8,4,5][i];j++){
        const u=x+(j%3-1)*1.88+.51*Math.sin(5*j+3*i),v=z+(Math.floor(j/3)-.75)*1.22+.32*Math.cos(4*j+i),angle=.7+2.22*j+.42*i;
        const s=Math.sin(angle),c=Math.cos(angle),h=(j+i)%3===0?.7:.35;
        const tint=[0x59483a,0x796251,0x493c36,0x907862][(i+j)%4];
        part('round',u,.88,v,.86,.73,1.75,tint,angle);
        part('round',u+.62*s,.91+h*.46,v+.62*c,.59,.73+h*.48,.67,tint,angle,.23);
        part('round',u+.92*s,1+h*.75,v+.92*c,.49,.46,.62,tint,angle);
        for(const side of [-1,1])part('round',u+.40*side*c,.66,v-.40*side*s,.35,.19,.88,tint,angle+.54*side);
      }
    }
  });
  basin('Fishing basin',part=>{
    for(const [x0,z,count] of [[-1600,-2208,19],[-1585,-2222,15],[-1350,-2190,9],[-1340,-2212,7]]){
      for(let i=0;i<count;i++)vessel(part,x0+i*8,z,.21,3.4,9.4+i%4,'boat',i);
    }
  });
  basin('Hyde historic ships',part=>{vessel(part,-1771.54,-2344.85,.82,11.7,77,'sail',0);vessel(part,-1772,-2294,.82,16.5,91,'ferry',1);});
  basin('Pier 45 historic ships',part=>{vessel(part,-1421.3,-2490.2,.9,8.3,95,'sub',0);vessel(part,-1510,-2570,.9,17.4,134.6,'cargo',0);});
}
N.SFWharfBoats={build};
})();
