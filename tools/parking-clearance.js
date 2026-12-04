// Loaded by the offline parking capture before city construction. Keep actual
// registered section outlines: a leaning, flared trunk isn't a disc at its root.
function createParkingClearance(city) {
  const cells = new Map();
  const counts = {};
  const key = (x,z) => x*65536+z;
  function add(kind, polygon, minY=-Infinity, maxY=Infinity) {
    const xs=polygon.map(p=>p.x), zs=polygon.map(p=>p.z);
    const obstacle={kind, polygon, minY, maxY, minX:Math.min(...xs), maxX:Math.max(...xs),
      minZ:Math.min(...zs), maxZ:Math.max(...zs)};
    counts[kind]=(counts[kind]||0)+1;
    // Expand the indexing bounds by the diagonal of the open-door rectangle.
    for(let i=Math.floor((obstacle.minX-3.3)/12);i<=Math.floor((obstacle.maxX+3.3)/12);i++) {
      for(let j=Math.floor((obstacle.minZ-3.3)/12);j<=Math.floor((obstacle.maxZ+3.3)/12);j++) {
        const k=key(i,j);
        if(!cells.has(k))cells.set(k,[]);
        cells.get(k).push(obstacle);
      }
    }
  }
  function since(kind, start) {
    const {solids,prisms}=city.ride;
    for(let i=start[0];i<solids.length;i++) {
      const b=solids[i];
      add(kind,city.RideGeometry.boxPoly(b.centre,b.halfExtents,b.rotationY),
        b.centre.y-b.halfExtents.y,b.centre.y+b.halfExtents.y);
    }
    for(let i=start[1];i<prisms.length;i++) {
      const p=prisms[i];add(kind,p.outer,p.minY,p.maxY);
    }
  }
  function conflicts(x,y,z,yaw,pitch,roll) {
    const near=cells.get(key(Math.floor(x/12),Math.floor(z/12)));
    if(!near)return null;
    const cs=Math.cos(yaw),sn=Math.sin(yaw);
    const axes=[{x:cs,z:-sn},{x:sn,z:cs}];
    function shape(w) {
      return {x,z,axes,reach:3.3,points:city.RideGeometry.boxPoly({x,z},{x:w,z:2.5},yaw)};
    }
    let body, doors;
    const tilt=2.5*Math.abs(Math.tan(pitch))+1.93*Math.abs(Math.tan(roll));
    for(const o of near) {
      if(o.maxY<y+.08-tilt || o.minY>y+2.5+tilt)continue;
      const hull=o.kind==='band'?(body??=shape(1.13)):(doors??=shape(1.93));
      if(city.WorldCollision.contact(hull,o))return o.kind;
    }
    return null;
  }
  return {add,since,counts,conflicts,mark:()=>[city.ride.solids.length,city.ride.prisms.length]};
}
