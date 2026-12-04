// Golden Gate commuter service. The shared freeway engine owns all driving,
// wheel poses, ordinary vehicle instances, following and player yielding.
export const gateCrossings=[
  {x:-6573,z:-2103,dx:1,dz:0,half:15},
  {x:-6542,z:-2100.5,dx:0,dz:1,half:15},
  {x:-6498,z:-2099.5,dx:Math.SQRT1_2,dz:-Math.SQRT1_2,half:20},
  {x:-6498.4,z:-2110,dx:0,dz:1,half:5},
  {x:-6935.5,z:-4896,dx:1,dz:0,half:13}
];
export function addGoldenGateService(city, highway) {
  const lanes=highway.lanes.filter(lane=>lane.goldenGate);
  if(!lanes.length)return highway;
  const {THREE,BUS_SPEC}=city;
  const coaches=[],parked=[],extras=city.createSfDynamicBodyIndex(),player={};
  const coachInteriors=new WeakSet();
  // Visitor riders cross the moving lanes at the cafe exit and the Marin
  // parking aisle. Reserve the crossing before a car's nose occupies it.
  const crossings=gateCrossings.map(c=>({...c,busy:false}));
  for(const lane of lanes) {
    lane.crossings=[];
    for(const crossing of crossings){
      let entry=Infinity,exit=-Infinity;
      for(let i=1;i<lane.pts.length;i++){
        const p=lane.pts[i],x=p.x-crossing.x,z=p.z-crossing.z;
        if(Math.abs(x*crossing.dx+z*crossing.dz)>crossing.half+1.4||
          Math.abs(x*crossing.dz-z*crossing.dx)>2.8)continue;
        entry=Math.min(entry,lane.cum[i-1]);
        exit=lane.cum[Math.min(lane.pts.length-1,i+1)];
      }
      if(entry<=exit)lane.crossings.push({crossing,entry,exit});
    }
    // Keep the native freeway spacing (24–74 m; mean 49 m) on all four tracks.
    for(let i=0;i<lane.cars.length;i++) {
      const c=lane.cars[i];
      c.v=Math.min(c.v,5.5+Math.max(0,Math.hypot(c.x+6523,c.z+2100.5)-18)*.12);
      c.coach=lane.coachLane!==false&&i%10===8;
      c.dayService=!c.coach&&i%3!==0;
      if(c.coach){coaches.push(c);coachInteriors.add(c.dynamicBody);}
    }
  }
  // A coach body encloses the standard vehicle that supplies its freeway
  // movement and lamps. Its drawn shell has its own matching native hull.
  const parts=[];
  function part(geometry,tint,x,y,z) {
    const g=geometry.toNonIndexed(),color=new THREE.Color(tint),colors=[];
    g.translate(x,y,z);
    for(let k=0;k<g.attributes.position.count;k++)colors.push(color.r,color.g,color.b);
    g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));parts.push(g);
  }
  part(new THREE.BoxGeometry(2.57,1.32,11.55),0xd1c8ac,0,.94,0);
  part(new THREE.BoxGeometry(2.47,1.04,11.43),0x314550,0,2.12,0);
  part(new THREE.BoxGeometry(2.52,.28,11.48),0xe1d5bb,0,2.78,0);
  for(const side of [-1,1]) {
    for(let z=-4.7;z<5;z+=1.55)part(new THREE.BoxGeometry(.09,1.06,.09),0xaba993,side*1.21,2.12,z);
    for(const z of [-3.6,3.6])part(new THREE.CylinderGeometry(.48,.48,.28,10).rotateZ(Math.PI/2),0x242424,side*1.17,.48,z);
    part(new THREE.BoxGeometry(.32,.15,.04),0xffe3ac,side*.84,.86,5.79);
    part(new THREE.BoxGeometry(.24,.18,.04),0xc84030,side*.90,.92,-5.79);
  }
  const geometry=city.Addons.mergeGeometries(parts);
  const material=new THREE.MeshStandardNodeMaterial({vertexColors:true,roughness:.74});
  const {positionLocal:p,color,smoothstep,float,mix}=city.TSL;
  const lamps=smoothstep(5.78,5.80,p.z.abs()).mul(float(1).sub(smoothstep(1,1.1,p.y)));
  material.emissiveNode=mix(color(0xff3021),color(0xffe0af),smoothstep(0,.1,p.z))
    .mul(lamps).mul(city.cityUniforms.uInteriorGlow);
  const mesh=new THREE.InstancedMesh(geometry,material,coaches.length);
  mesh.name='Golden Gate commuter coaches';mesh.frustumCulled=false;
  // The enclosed near-LOD car already supplies a moving contact shadow.
  mesh.receiveShadow=true;
  highway.group.add(mesh);
  const profile=city.sfVehicleShape(geometry,BUS_SPEC),matrix=new THREE.Object3D();
  for(const c of coaches)c.coachBody={};
  const originalUpdate=highway.update,originalQuery=highway.dynamicBodiesNear;
  let firstUpdate=true,parkedX,parkedY,parkedZ;
  highway.update=(dt,camera,entity,mode)=>{
    const night=city.cityUniforms.uInteriorGlow.value>1;
    city.readSfPlayerBody(entity,player);
    for(const crossing of crossings){
      crossing.busy=false;
      if(!player.active)continue;
      const {dx,dz,half}=crossing,x=player.x-crossing.x,z=player.z-crossing.z;
      // Predict entry through the ends of the stripe as well as its sides.
      // A rider travelling along it may have zero transverse velocity.
      let enter=0,leave=3.5;
      for(const [position,velocity,extent] of [
        [x*dz-z*dx,player.vx*dz-player.vz*dx,5],
        [x*dx+z*dz,player.vx*dx+player.vz*dz,half+3]
      ]){
        if(Math.abs(velocity)<.001){
          if(Math.abs(position)>extent)leave=-1;
        }else{
          const a=(-extent-position)/velocity,b=(extent-position)/velocity;
          enter=Math.max(enter,Math.min(a,b));leave=Math.min(leave,Math.max(a,b));
        }
      }
      crossing.busy=enter<=leave||(Math.abs(x*dz-z*dx)<10&&Math.abs(x*dx+z*dz)<half+3);
    }
    if(!night)for(let i=parked.length-1;i>=0;i--) {
      const c=parked[i];
      const lane=c.lane;
      if(lane.cars.some(other=>other.u<22 || lane.len-other.u<22))continue;
      c.u=0;c.seg=0;c.v=lane.speed;
      parked.splice(i,1);lane.cars.unshift(c);highway.cars.push(c);
    }
    const onSpan=player.active&&Math.hypot(player.vx,player.vz)<.4&&player.z< -2300&&player.z> -4700;
    const findPassingStation=onSpan&&(player.x!==parkedX||player.y!==parkedY||player.z!==parkedZ);
    parkedX=onSpan?player.x:undefined;parkedY=player.y;parkedZ=player.z;
    for(const lane of lanes) {
      if(!onSpan||findPassingStation)lane.passStation=null;
      if(findPassingStation){
        for(let i=1;i<lane.pts.length;i++){
          const a=lane.pts[i-1],b=lane.pts[i],dx=b.x-a.x,dz=b.z-a.z,length=Math.hypot(dx,dz);
          const rx=player.x-a.x,rz=player.z-a.z,t=(rx*dx+rz*dz)/(length*length);
          if(t<0||t>1||Math.abs(player.y-a.y-t*(b.y-a.y))>2)continue;
          const right=(-rx*dz+rz*dx)/length;
          // A rider between opposing directions must never shift a stream
          // into an occupied lane. The rider is on this track or to its left.
          if(right>=-5&&right<=1.15)lane.passStation=lane.cum[i-1]+t*(lane.cum[i]-lane.cum[i-1]);
          if(lane.passStation!=null)break;
        }
      }
      for(let i=lane.cars.length-1;i>=0;i--) {
        const c=lane.cars[i];
        if(night&&c.dayService&&lane.len-c.u<10) {
          lane.cars.splice(i,1);highway.cars.splice(highway.cars.indexOf(c),1);
          parked.push(c);continue;
        }
        const distance=Math.hypot(c.x+6523,c.z+2100.5);
        const limit=Math.min(lane.speed,5.5+Math.max(0,distance-18)*.12);
        let target=limit;
        for(const {crossing,entry,exit} of lane.crossings){
          const half=c.coach?5.8:2.5,ahead=entry-c.u-half;
          if(ahead<0||ahead>80)continue;
          const lead=lane.cars[i+1];
          const room=!lead||lead.v>2||lead.u-(lead.coach?5.8:2.5)>exit+2*half+3;
          if(crossing.busy||!room)
            target=Math.min(target,Math.sqrt(9*Math.max(0,ahead-1)));
        }
        c.serviceLimit=target;
      }
    }
    originalUpdate(dt,camera,entity,mode);
    extras.begin();mesh.count=0;
    for(const c of coaches) {
      extras.add(city.writeSfVehicleBody(c.coachBody,profile,c.x,c.y,c.z,c.yaw,c.pitch,0,c.velocityX,c.velocityZ));
      if(!camera||Math.hypot(c.x-camera.position.x,c.z-camera.position.z)>1600)continue;
      matrix.position.set(c.x,c.y,c.z);matrix.rotation.set(c.pitch,c.yaw,0,'YXZ');matrix.updateMatrix();
      mesh.setMatrixAt(mesh.count++,matrix.matrix);
    }
    extras.commit();
    if(firstUpdate&&!mesh.count) {
      // Compile the instance variant along with the rest of the game. Keep
      // the warm-up instance below ground until the first real service update.
      matrix.position.set(0,-1000,0);matrix.updateMatrix();
      mesh.setMatrixAt(mesh.count++,matrix.matrix);
    }
    firstUpdate=false;
    mesh.visible=mesh.count>0;
    if(mesh.count)mesh.instanceMatrix.needsUpdate=true;
  };
  highway.dynamicBodiesNear=(x,z,r,out)=>{
    const start=out.length;
    originalQuery(x,z,r,out);
    for(let i=out.length-1;i>=start;i--)if(coachInteriors.has(out[i]))out.splice(i,1);
    extras.dynamicBodiesNear(x,z,r,out);
  };
  return highway;
}
