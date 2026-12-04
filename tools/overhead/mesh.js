// Offline world-space triangle index. Long quay and plaza batches cover many
// streets, so index triangles rather than using the batch bounding box as a solid.
function landmarkIntersector(scene,trees) {
  const grid=new Map(),ray=new THREE.Ray(),hit=new THREE.Vector3();
  const names=/Powell terminal|Grant Avenue|Dragon Gate|Ferry|Embarcadero|Pier |Harry Bridges|lantern glazing|Herb Caen|Working berth|Pioneer Park|Civic Center|Union Square|Grace Cathedral|landmark:|crab wheel|crab stands|Aquatic Park|Hyde and Beach|Stockton overhead|Brick factory|Crab market|Maritime Museum|Hyde Pier/i;
  function cells(x,z,u,v,fn){
    for(let i=Math.floor(x/12);i<=Math.floor(u/12);i++)for(let j=Math.floor(z/12);j<=Math.floor(v/12);j++)if(fn(i*100000+j))return true;
    return false;
  }
  function add(geo,matrix,name){
    const pos=geo.attributes.position,idx=geo.index;
    for(let i=0;i<(idx?.count??pos.count);i+=3){
      const pts=[0,1,2].map(k=>new THREE.Vector3().fromBufferAttribute(pos,idx?idx.getX(i+k):i+k).applyMatrix4(matrix));
      const box=new THREE.Box3().setFromPoints(pts),tri={pts,box,name};
      cells(box.min.x,box.min.z,box.max.x,box.max.z,k=>{if(!grid.has(k))grid.set(k,[]);grid.get(k).push(tri);});
    }
  }
  scene.updateMatrixWorld(true);
  scene.traverse(o=>{if(o.isMesh && names.test(o.name)){
    if(!o.isInstancedMesh)add(o.geometry,o.matrixWorld,o.name);
    else for(let i=0;i<o.count;i++){const m=new THREE.Matrix4();o.getMatrixAt(i,m);add(o.geometry,m.premultiply(o.matrixWorld),o.name);}
  }});
  for(const t of trees)if(t.palm)add(t.geo,t.matrix,'plaza palm');
  return function intersects(a,b,r=0){
    const x=Math.min(a.x,b.x)-r,z=Math.min(a.z,b.z)-r,u=Math.max(a.x,b.x)+r,v=Math.max(a.z,b.z)+r;
    const lo=Math.min(a.y,b.y),hi=Math.max(a.y,b.y);
    ray.origin.copy(a);ray.direction.copy(b).sub(a);const length=ray.direction.length();ray.direction.normalize();
    return cells(x,z,u,v,k=>{for(const {box,pts,name} of grid.get(k)||[]){
      if(lo>box.max.y||hi<box.min.y||u<box.min.x||x>box.max.x||v<box.min.z||z>box.max.z)continue;
      if(ray.intersectTriangle(...pts,false,hit)&&hit.distanceTo(ray.origin)<=length){intersects.object=name;return true;}
      if(!r)continue;
      let ring=pts;
      for(const [y,sign] of [[lo,1],[hi,-1]]){
        const cut=[];
        for(let j=0;j<ring.length;j++){const p=ring[j],q=ring[(j+1)%ring.length],py=(p.y-y)*sign,qy=(q.y-y)*sign;
          if(py>=0)cut.push(p);if((py>=0)!==(qy>=0))cut.push(p.clone().lerp(q,py/(py-qy)));
        }ring=cut;
      }
      for(let j=0;j<ring.length;j++){const p=ring[j],q=ring[(j+1)%ring.length],dx=q.x-p.x,dz=q.z-p.z;
        const t=Math.max(0,Math.min(1,((a.x-p.x)*dx+(a.z-p.z)*dz)/(dx*dx+dz*dz||1)));
        if(Math.hypot(p.x+t*dx-a.x,p.z+t*dz-a.z)<r)return true;
      }
    }});
  };
}
