// MIT © 2026 VibezZzCoder. DataSF Crossover carriageway centres at JFK.
// Local u follows Crossover south; v points east along the underpass.
const cx=-6794.84,cz=1996.65,ux=.39165,uz=Math.sqrt(1-ux*ux);
const halfWidth=19.3,halfOpening=10,crest=79;
const local=(x,z)=>[(x-cx)*ux+(z-cz)*uz,(x-cx)*uz-(z-cz)*ux];
const world=(u,v)=>[cx+ux*u+uz*v,cz+uz*u-ux*v];

export function clearsParkRibbons(x,z,radius,routes){
  for(const {points,width} of routes)for(let i=1;i<points.length;i++){
    const [ax,az]=points[i-1],[bx,bz]=points[i],dx=bx-ax,dz=bz-az;
    const t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz||1)));
    if(Math.hypot(x-ax-t*dx,z-az-t*dz)<=width/2+radius)return false;
  }
  return true;
}

export function crossoverMasks(cnn,a,b,width,floor){
  const dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz);
  const offsetX=-dz/length*width/2,offsetZ=dx/length*width/2;
  const cuts=[0,1],v0=local(...a)[1],v1=local(...b)[1];
  if(cnn===7540000 && v0!==v1)for(const edge of [-21,21]){
    const fraction=(edge-v0)/(v1-v0);
    if(fraction>0 && fraction<1)cuts.push(fraction);
  }
  cuts.sort((a,b)=>a-b);
  return cuts.slice(1).map((end,i)=>{
    const start=cuts[i],x=a[0]+dx*start,z=a[1]+dz*start,ex=a[0]+dx*end,ez=a[1]+dz*end;
    const ring=[[x+offsetX,z+offsetZ],[ex+offsetX,ez+offsetZ],[ex-offsetX,ez-offsetZ],[x-offsetX,z-offsetZ]];
    const [u,v]=local((x+ex)/2,(z+ez)/2);
    if(cnn!==7540000 || Math.abs(v)>21 || Math.abs(u)>halfOpening)return ring;
    const ys=ring.map(([x,z])=>floor(x,z));
    return {ring,minY:Math.min(...ys)-2,maxY:Math.max(...ys)+3.5};
  });
}

export function buildCrossover(scene,city){
  const {THREE}=city,floor=city.sfDestinationFloorAt;
  // The bare-earth DEM contains the cut, not the bridge. Hold the crown over
  // the opening and blend each approach back to the unmodified shoulder.
  function height(u,v){
    const ground=floor(...world(u,v));
    const t=Math.min(1,Math.max(0,(Math.abs(u)-12)/30));
    return Math.max(ground,crest+(ground-crest)*t*t*(3-2*t));
  }
  const registry=city.DATA.fullRegion?.streets?.registry;
  registry?.registerStreetGround({id:'gg-crossover-deck',x0:cx-40,z0:cz-49,x1:cx+40,z1:cz+49,step:1,
    heightAt(x,z){const [u,v]=local(x,z);return Math.abs(v)<=halfWidth+1 && Math.abs(u)<42?height(u,v):floor(x,z);}});
  const kit=city.createLandmarkParts(),concrete=new THREE.MeshStandardNodeMaterial({color:0xb7ac97,roughness:.97});
  const asphalt=new THREE.MeshStandardNodeMaterial({color:0x484a49,roughness:.96});
  const at=(u,y,v)=>{const [x,z]=world(u,v);return [x,y,z];};
  const yaw=Math.atan2(-uz,ux);
  kit.box(concrete,...at(0,crest-.97,0),22,.87,halfWidth*2,yaw);
  for(const side of [-1,1]){
    kit.box(concrete,...at(side*10.6,70,0),1.2,crest-.95-70,halfWidth*2,yaw);
    kit.box(concrete,...at(0,crest-.08,side*(halfWidth-.26)),22,1.02,.52,yaw);
    kit.box(concrete,...at(0,crest+.94,side*(halfWidth-.26)),22.6,.19,.68,yaw);
  }
  // Draw and register the same graded approach facets. The street tiles
  // furnish markings on Full after integration; the asphalt is also the
  // fallback road on Light. Keep it below the street layer's surface.
  const vertices=[];
  for(let u=-42;u<42;u+=2)for(let i=0;i<10;i++){
    const v=-halfWidth+i*halfWidth/5,w=v+halfWidth/5;
    const p=(u,v)=>at(u,height(u,v)+(registry?-.035:.025),v);
    vertices.push(...p(u,v),...p(u+2,v),...p(u,w),...p(u,w),...p(u+2,v),...p(u+2,w));
  }
  const deck=new THREE.BufferGeometry();
  deck.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));deck.computeVertexNormals();
  kit.add(asphalt,deck);
  // Retaining cheeks close the long sides where the approaches cross the
  // cut banks. The central 20 m remains open from east to west.
  const cheeks=[];
  for(const v of [-halfWidth,halfWidth])for(let u=-42;u<42;u+=2){
    if(u>=-10 && u<10)continue;
    const a=at(u,height(u,v),v),b=at(u+2,height(u+2,v),v);
    const c=at(u+2,floor(...world(u+2,v))-.3,v),d=at(u,floor(...world(u,v))-.3,v);
    cheeks.push(...a,...b,...d,...b,...c,...d);
  }
  const face=new THREE.BufferGeometry();face.setAttribute('position',new THREE.Float32BufferAttribute(cheeks,3));face.computeVertexNormals();
  concrete.side=THREE.DoubleSide;kit.add(concrete,face,null,null,false);
  const group=new THREE.Group();group.name='Crossover Drive at JFK';
  kit.build(group,group.name);scene.add(group);
}
