// Offline only: near-LOD woody triangles in tree-local one-metre cells.
function woodIntersector(trees) {
  const meshes=new Map(),cells=new Map(),a=new THREE.Vector3(),b=a.clone(),v=a.clone(),w=a.clone(),u=a.clone(),hit=a.clone();
  const ray=new THREE.Ray(), bounds=new THREE.Box3();
  function visit(grid,box,size,fn) {
    for(let x=Math.floor(box.min.x/size);x<=Math.floor(box.max.x/size);x++)for(let z=Math.floor(box.min.z/size);z<=Math.floor(box.max.z/size);z++){
      const k=x*10000+z;if(fn(grid,k))return true;
    }
    return false;
  }
  const add=(grid,k,v)=>{if(!grid.has(k))grid.set(k,[]);grid.get(k).push(v);};
  for(const {geo,matrix} of trees) {
    const pos=geo.attributes.position,idx=geo.index.array;
    if(!meshes.has(geo)) {
      const local=new Map();
      for(let i=0;i<idx.length;i+=3){if(geo.attributes.aTree.getX(idx[i])>.5)continue;
        bounds.setFromPoints([v.fromBufferAttribute(pos,idx[i]),w.fromBufferAttribute(pos,idx[i+1]),u.fromBufferAttribute(pos,idx[i+2])]);
        visit(local,bounds,1,(g,k)=>add(g,k,i));}
      meshes.set(geo,local);
    }
    geo.computeBoundingBox();const box=geo.boundingBox.clone().applyMatrix4(matrix),tree={box,inv:matrix.clone().invert(),local:meshes.get(geo),pos,idx};
    visit(cells,box,16,(g,k)=>add(g,k,tree));
  }
  const worldBox=new THREE.Box3();
  return (from,to)=>{
    worldBox.setFromPoints([from,to]);
    return visit(cells,worldBox,16,(g,k)=>{
      for(const tree of g.get(k)||[]) {
        if(!tree.box.intersectsBox(worldBox))continue;
        a.copy(from).applyMatrix4(tree.inv);b.copy(to).applyMatrix4(tree.inv);bounds.setFromPoints([a,b]);
        ray.origin.copy(a);ray.direction.copy(b).sub(a);const length=ray.direction.length();ray.direction.normalize();
        if(visit(tree.local,bounds,1,(local,j)=>{for(const i of local.get(j)||[]) {
          const {pos,idx}=tree;v.fromBufferAttribute(pos,idx[i]);w.fromBufferAttribute(pos,idx[i+1]);u.fromBufferAttribute(pos,idx[i+2]);
          if(ray.intersectTriangle(v,w,u,false,hit)&&a.distanceTo(hit)<=length)return true;
        }}))return true;
      }
    });
  };
}
