// MIT © 2026 VibezZzCoder. Eastern Golden Gate Park: planted belts, open glades and duff.
import * as THREE from 'three/webgpu';
import { color as tslColor, float, mix, normalViewGeometry, positionWorld, smoothstep, texture, uv, vec2, vertexColor } from 'three/tsl';

const TAU = 2 * Math.PI;
const BARK = [0x645a49, 0x684939, 0xb8ada0];
const LEAVES = [0x344c2c, 0x41532f, 0x708574];
const ROOT_RADIUS = .023, FORK = .21, BASE = -.045;

function random(seed) {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
}

// One opaque white texel patch for wood and one spray of leaves for all the
// tree forms. Paint several small irregular clusters, leaving daylight between
// them. The centres are much denser than the softly ragged outside edges.
function foliageAtlas() {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d'), rng = random(47491);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 12, 12);
  // Strips of pale and dark vertical bark share the unused left edge.
  for (let j=0;j<18;j++) {
    const tone=175+Math.round(rng()*65);ctx.fillStyle=`rgb(${tone},${tone},${tone})`;
    ctx.fillRect(j,0,1,256);
  }
  for (let i = 0; i < 73; i++) {
    const a = rng() * TAU, r = Math.sqrt(rng()), x = 142 + Math.cos(a)*r*81, y = 134 + Math.sin(a)*r*77;
    const reach = 6 + rng()*16, brightness = 132 + 62*(1-y/256) + 48*rng();
    for (let j = 0; j < 70; j++) {
      const b = TAU*rng(), d = Math.sqrt(rng())*reach, tone = Math.floor(brightness + rng()*32);
      const px = x + Math.cos(b)*d, py = y + Math.sin(b)*d*.73;
      ctx.fillStyle = `rgb(${tone},${tone},${tone})`;
      ctx.beginPath(); ctx.ellipse(px, py, .8+rng()*3.4, .8+rng()*2.3, b, 0, TAU); ctx.fill();
    }
  }
  const atlas = new THREE.CanvasTexture(canvas); atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 4; return atlas;
}

// Short strokes of grass and fallen needles, shared across the park. The
// mip chain averages the strokes away at distance, without moving the ground.
function groundGrain() {
  const canvas=document.createElement('canvas');canvas.width=canvas.height=128;
  const ctx=canvas.getContext('2d'),rng=random(30291);
  ctx.fillStyle='#bebebe';ctx.fillRect(0,0,128,128);
  for(let i=0;i<4800;i++) {
    const x=rng()*128,y=rng()*128,tone=Math.floor(65+rng()*175);
    ctx.strokeStyle=`rgb(${tone},${tone},${tone})`;ctx.lineWidth=.6+rng();
    ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+1+rng()*4,y-1-rng()*4);ctx.stroke();
  }
  const map=new THREE.CanvasTexture(canvas);map.wrapS=map.wrapT=THREE.RepeatWrapping;map.anisotropy=4;
  return map;
}

// A single indexed mesh per species and detail level. Every low trunk has the
// identical eight corners used by collision. Above the fork, cypress opens into
// wind-pruned horizontal pads; pine climbs in tiers; gum has a taller pale shaft.
function treeGeometry(species, near) {
  const pos = [], nor = [], uv = [], col = [], ix = [], v = new THREE.Vector3();
  const bark = new THREE.Color(BARK[species]), leaf = new THREE.Color(LEAVES[species]);
  const rng = random(7149 + species*1747);
  function vertex(x,y,z,nx,ny,nz,u,w,color,tint) {
    const id = pos.length/3; pos.push(x,y,z); v.set(nx,ny,nz).normalize(); nor.push(v.x,v.y,v.z);
    uv.push(u,w); col.push(color.r*tint,color.g*tint,color.b*tint); return id;
  }
  function limb(ax,ay,az,bx,by,bz,r0,r1,sides) {
    const tangent = new THREE.Vector3(bx-ax,by-ay,bz-az).normalize();
    const cross = new THREE.Vector3().crossVectors(tangent,new THREE.Vector3(1,0,0)).normalize();
    const side = new THREE.Vector3().crossVectors(tangent,cross); const first = pos.length/3;
    for (const [x,y,z,r] of [[ax,ay,az,r0],[bx,by,bz,r1]]) for(let j=0;j<sides;j++) {
      const c=Math.cos(j*TAU/sides),s=Math.sin(j*TAU/sides);
      const nx=c*cross.x+s*side.x,ny=c*cross.y+s*side.y,nz=c*cross.z+s*side.z;
      vertex(x+nx*r,y+ny*r,z+nz*r,nx,ny,nz,.008+(j%3)*.022,y+.05,bark,.87+.13*c);
    }
    for(let j=0;j<sides;j++) {const a=first+j,b=first+(j+1)%sides;ix.push(a,b,b+sides,a,b+sides,a+sides);}
  }
  function spray(x,y,z,r,h,angle,tilt,tone) {
    const start=pos.length/3,c=Math.cos(angle),s=Math.sin(angle),dt=Math.sin(tilt),dy=Math.cos(tilt);
    const steps=near ? 2 : 1;
    for(let j=0;j<=1;j++) for(let i=0;i<=steps;i++) {
      const u=i/steps,w=j,a=(u-.5)*2*r,b=(w-.5)*2*h;
      const bulge=(1-Math.abs(2*u-1)*.6-Math.abs(2*w-1)*.4)*h*.58;
      vertex(x+c*a-s*(dt*b+bulge),y+dy*b,z+s*a+c*(dt*b+bulge),
        x*1.8+c*(u-.5)*.65,.24+w*.43,z*1.8+s*(u-.5)*.65,
        .08+u*.91,.025+w*.94,leaf,tone*(.68+w*.32));
    }
    for(let j=0;j<1;j++) for(let i=0;i<steps;i++) {
      const row=steps+1,p=start+j*row+i; ix.push(p,p+1,p+1+row,p,p+1+row,p+row);
    }
  }
  limb(0,BASE,0,0,FORK,0,ROOT_RADIUS,ROOT_RADIUS,8);
  const lean = species===0 ? .155 : .065;
  if(near) {
    limb(0,FORK,0,lean*.8,.54,.025,ROOT_RADIUS,.017,7);
    limb(lean*.8,.54,.025,lean,.93,0,.017,.004,7);
  } else limb(0,FORK,0,lean,.93,0,ROOT_RADIUS,.004,4);
  const branches = species===1 ? 13 : 10;
  for(let j=0;j<branches;j++) {
    const t=j/(branches-1),a=j*2.39996+rng()*.52;
    const y = species===0 ? .58+t*.35 : species===1 ? .61+t*.33 : .62+t*.37;
    const spread = species===0 ? .52*(1-.78*t) : species===1 ? .39*Math.sin(.64+2.45*t) : .37*(1-.65*t);
    const cx=lean*t+Math.cos(a)*spread,cz=Math.sin(a)*spread, fork=Math.max(FORK,y-.2);
    const radius=(species===2 ? .105 : .35)*(1-.38*t),height=species===2 ? .23 : species===0 ? .12 : .195;
    const tone=.84+.26*rng();
    if(!near && j%3===1)continue;
    if(near || j%4===0) {
      const fx=fork<=.54 ? lean*.8*(fork-FORK)/(.54-FORK) : lean*(.8+.2*(fork-.54)/.39);
      const mx=fx+(cx-fx)*.48,mz=cz*.39,my=fork+(y-fork)*.32;
      if(near) {
        limb(fx,fork,.015,mx,my,mz,.016*(1-.5*t),.010,6);
        limb(mx,my,mz,cx,y,cz,.010,.003,5);
      } else limb(fx,fork,.015,cx,y,cz,.012,.003,3);
    }
    spray(cx,y,cz,radius,height,a,.19,tone);
    spray(cx,y,cz,radius*.92,height,a+Math.PI*.5,.12,tone);
    if(species===2) spray(cx,y-.12,cz,radius*.68,height*.94,a+.45,.14,tone*.94);
    else spray(cx,y+.036,cz,radius,radius*.84,a+.35,1.30,tone*1.04);
    if(near) {
      for(let k=0;k<4;k++) {
        const b=a+k*TAU/4;
        spray(cx+Math.cos(b)*radius*.51,y-.018+k*.012,cz+Math.sin(b)*radius*.51,radius*.72,height*.78,b+.66,.4,tone);
      }
    }
  }
  if(near) for(let i=0;i<10;i++) {
    const a=i*2.39996,r=.037+i*.0038;
    spray(Math.cos(a)*r,.013+i*.0016,Math.sin(a)*r,.053,.034,a+.3,.47,.89);
    spray(Math.cos(a)*r,.031+i*.0019,Math.sin(a)*r,.044,.028,a,1.1,.99);
  }
  const g=new THREE.BufferGeometry();
  for(const [name,data,size] of [['position',pos,3],['normal',nor,3],['uv',uv,2],['color',col,3]])
    g.setAttribute(name,new THREE.Float32BufferAttribute(data,size));
  g.setIndex(ix);g.computeBoundingSphere();return g;
}

// skip(x,z): records not to plant (the western park's Stow Lake water, js/sf-gg-west.js).
export function buildParkWoodland(scene,city,light,bin,extraTrees=[],skip=null) {
  const {header:h,buf,offset}=bin, pixels=h.w*h.h;
  if(h.format!=='sf-gg-woodland'||h.version!==1||h.w!==352||h.h!==150||
    !Number.isInteger(h.count)||h.count<1||h.count>7000||buf.byteLength!==offset+pixels+h.count*7)
    throw Error('Invalid Golden Gate Park planting');
  // Near terrain drawing and native support share this 8 m backing on both
  // tiers. Update before trees, buildings, street tiles or terrain meshes build.
  const cityGrid=(light?city.DATA?.lightTerrain:city.DATA?.fullRegion)?.city;
  if(cityGrid){
    if(cityGrid.step!==8 || cityGrid.w!==2126 || cityGrid.x0!==-12000 || cityGrid.z0!==-6000)throw Error('Unexpected park terrain frame');
    if(!Array.isArray(h.grades) || h.grades.length>5000 || h.grades.some(([index,y])=>
      !Number.isSafeInteger(index) || index<0 || index>=cityGrid.heights.length || !Number.isFinite(y)))throw Error('Invalid park grades');
    for(const [index,height] of h.grades)cityGrid.heights[index]=height;
  }
  const soil=new THREE.DataTexture(new Uint8Array(buf.slice(offset,offset+pixels)),h.w,h.h,THREE.RedFormat);
  soil.minFilter=soil.magFilter=THREE.LinearFilter;soil.needsUpdate=true;
  const records=new DataView(buf,offset+pixels), groups=new Map();
  const material=new THREE.MeshStandardNodeMaterial({map:foliageAtlas(),vertexColors:true,
    side:THREE.DoubleSide,roughness:1,metalness:0});material.name='Park woodland';
  material.normalNode=normalViewGeometry;
  material.aoNode=float(.57).add(vertexColor().g.mul(1.3)).clamp(.57,.92);
  material.alphaTestNode=float(.34);
  material.maskShadowNode=texture(material.map,uv()).a.greaterThan(.34);
  const species=[0,1,2].map(s=>({far:treeGeometry(s,false), near:light?null:treeGeometry(s,true)}));
  const size=448, matrix=new THREE.Object3D(), color=new THREE.Color();
  function plant(x,z,height,s,seed,site) {
    const y=city.Terrain.groundAt(x,z),yaw=seed*TAU/256;
    const radius=ROOT_RADIUS*height;
    const corners=Array.from({length:8},(_,j)=>({x:x+Math.sin(yaw+j*TAU/8)*radius,z:z+Math.cos(yaw+j*TAU/8)*radius}));
    city.RideGeometry.addRegionalPrism(corners,y+height*BASE,y+height*FORK,{support:false});
    const cx=site?.[0]??Math.floor(x/size)*size+size/2,cz=site?.[1]??Math.floor(z/size)*size+size/2,key=`${cx}:${cz}:${s}`;
    if(!groups.has(key)) groups.set(key,{cx,cz,s,site,trees:[]});groups.get(key).trees.push({x,y,z,height,yaw,seed});
  }
  for(let i=0;i<h.count;i++) {
    const k=i*7,seed=records.getUint8(k+6);if(light && seed>=96) continue;
    if(skip?.(h.x0+records.getUint16(k,true),h.z0+records.getUint16(k+2,true)))continue;
    plant(h.x0+records.getUint16(k,true),h.z0+records.getUint16(k+2,true),
      records.getUint8(k+4)*(seed%7===1 ? .74 : 1),records.getUint8(k+5),seed);
  }
  for(const {x,z,height,species,seed,center} of extraTrees)plant(x,z,height,species,seed,center);
  const root=new THREE.Group();root.name='Golden Gate Park woodland';scene.add(root);
  const shadowGeometry=light?null:new THREE.IcosahedronGeometry(1,0).scale(.43,.22,.37).translate(.04,.75,0);
  const shadowMaterial=light?null:new THREE.MeshBasicNodeMaterial();
  const distantCells=[[],[],[]];
  const localGroves=[];
  // One eight-face crown per tree: the distant stream's shape, and a local
  // grove's own silhouette beyond its far level (no shadow, no trunk).
  const crowns=[0,1,2].map(s=>{
    const shape=new THREE.OctahedronGeometry(1);
    const width=[.54,.40,.31][s];
    shape.scale(width,.29,width).translate(.06,.74,0);
    return {shape,material:new THREE.MeshStandardNodeMaterial({color:LEAVES[s],roughness:1})};
  });
  let nearExample,farExample;
  for(const {cx,cz,s,site,trees} of groups.values()) {
    const lod=new THREE.LOD();lod.autoUpdate=false;lod.position.set(cx,city.Terrain.groundAt(cx,cz),cz);root.add(lod);
    for(const detail of light?['far']:['near','far']) {
      const mesh=new THREE.InstancedMesh(species[s][detail],material,trees.length);
      mesh.name=`GGP ${['cypress','pine','gum'][s]} ${detail}`;
      for(let j=0;j<trees.length;j++) {
        const {x,y,z,height,yaw,seed}=trees[j];matrix.position.set(x-cx,y-lod.position.y,z-cz);
        matrix.rotation.y=yaw;matrix.scale.setScalar(height);matrix.updateMatrix();mesh.setMatrixAt(j,matrix.matrix);
        color.setRGB(.79+seed%13*.022,.83+seed%9*.028,.76+seed%7*.042);mesh.setColorAt(j,color);
      }
      mesh.computeBoundingSphere();mesh.castShadow=false;mesh.receiveShadow=true;
      const example=detail==='near'?nearExample:farExample;
      if(example)mesh.userData.sharesPipelineWith=example;
      else if(detail==='near')nearExample=mesh;else farExample=mesh;
      if(detail==='near'){
        // Inherit the near LOD's visibility. Layer 3 is enabled only on sun cameras.
        const proxy=new THREE.InstancedMesh(shadowGeometry,shadowMaterial,trees.length);
        proxy.name='GGP woodland shadow';proxy.castShadow=true;proxy.layers.set(city.SHADOW_PROXY_LAYER??3);
        proxy.instanceMatrix=mesh.instanceMatrix;proxy.computeBoundingSphere();mesh.add(proxy);
      }
      lod.addLevel(mesh,detail==='near'||light?0:site?200:425,.08);
      if(!site && detail==='far')distantCells[s].push({lod,mesh,far:false});
    }
    if(site){
      const silhouette=new THREE.InstancedMesh(crowns[s].shape,crowns[s].material,trees.length);
      silhouette.name=`Grove ${['cypress','pine','gum'][s]} silhouette`;
      for(let j=0;j<trees.length;j++){
        const {x,y,z,height,yaw}=trees[j];matrix.position.set(x-cx,y-lod.position.y,z-cz);
        matrix.rotation.y=yaw;matrix.scale.setScalar(height);matrix.updateMatrix();silhouette.setMatrixAt(j,matrix.matrix);
      }
      silhouette.computeBoundingSphere();silhouette.castShadow=false;silhouette.receiveShadow=true;
      lod.addLevel(silhouette,395,.04);
      localGroves.push(lod);
    }
  }
  // Shadow cameras and the post-processing camera must not choose the tree LOD.
  // Keep both levels visible during the title warm-up; publish the camera's
  // choice before each normal world view, including teleports and map returns.
  const distant=distantCells.map((cells,s)=>{
    const {shape,material:mat}=crowns[s];
    const mesh=new THREE.InstancedMesh(shape,mat,cells.reduce((n,c)=>n+c.mesh.count,0));
    mesh.name=`GGP distant ${['cypress','pine','gum'][s]}`;
    mesh.receiveShadow=true;mesh.count=0;mesh.frustumCulled=false;root.add(mesh);
    return mesh;
  });
  const volume=new THREE.Frustum(),clip=new THREE.Matrix4(),bound=new THREE.Sphere(),pose=new THREE.Matrix4();
  const update = camera=>{
    camera.updateWorldMatrix(true,false);
    for(const grove of localGroves)grove.update(camera);
    clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    volume.setFromProjectionMatrix(clip,camera.coordinateSystem,camera.reversedDepth);
    for(let s=0;s<3;s++){
      let changed=false;
      for(const cell of distantCells[s]){
        const {lod,mesh}=cell;
        bound.copy(mesh.boundingSphere);bound.center.add(lod.position);
        const far=bound.distanceToPoint(camera.position)>(cell.far?1500:1550);
        const admitted=far&&volume.intersectsSphere(bound);
        if(admitted!==cell.admitted){cell.admitted=admitted;changed=true;}
        cell.far=far;lod.visible=!far;
        if(!far)lod.update(camera);
      }
      const output=distant[s];
      if(changed){
        let slot=0;
        for(const {lod,mesh,admitted} of distantCells[s]){
          if(!admitted)continue;
          for(let i=0;i<mesh.count;i++){
            mesh.getMatrixAt(i,pose);
            pose.elements[12]+=lod.position.x;pose.elements[13]+=lod.position.y;pose.elements[14]+=lod.position.z;
            output.setMatrixAt(slot++,pose);
          }
        }
        output.count=slot;output.instanceMatrix.needsUpdate=true;
      }
      output.visible=output.count>0;
    }
  };
  const grain=groundGrain();
  const detail=texture(grain,positionWorld.xz.mul(.27)).r.mul(.66).add(.54);
  const ground = (base=vertexColor().rgb,grassWeight=1)=>{
    const uv=positionWorld.xz.sub(vec2(h.x0,h.z0)).div(vec2(h.w*h.cell,h.h*h.cell));
    const cover=texture(soil,uv).r;
    const meadow=city.parkLawnAlbedo('meadow');
    const tone=mix(meadow,tslColor(0x403623),smoothstep(light ? .14 : .25,.81,cover));
    return mix(base,tone.mul(detail),smoothstep(0,.065,cover).mul(grassWeight));
  };
  function dispose() {
    // Node-only sampler inputs and instanced buffers are not enumerated by the
    // host's geometry/material/texture walk. It owns all the ordinary resources.
    soil.dispose(); grain.dispose();
    root.traverse(object=>{ if(object.isInstancedMesh)object.dispose(); });
  }
  // The western park (js/sf-gg-west.js) draws its belts with these same geometries and materials.
  const kit={species,material,shadowGeometry,shadowMaterial,crowns};
  return {ground,detail,update,dispose,routes:h.routes, foliage:material.map, kit};
}
