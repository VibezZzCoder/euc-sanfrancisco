// MIT © 2026 VibezZzCoder. JFK and the park walks follow the existing terrain triangles.
import { formalGround, buildConcourse, inConcourse, visitorGroundRings } from './sf-gg-concourse.js';
import { registerParkPool } from './sf-gg-pools.js';
import { buildCrossover, crossoverMasks, clearsParkRibbons } from './sf-gg-crossover.js';
import * as THREE from 'three/webgpu';
import { positionWorld, texture, vec2, mix, color, smoothstep } from 'three/tsl';

const west=-6880,north=1744,width=2352,height=512;
const tile=(x,z)=>Math.floor(x/64)*4096+Math.floor(z/64);

export function buildPromenade(scene,city,routes,light,foliage) {
  const canvas=document.createElement('canvas');const scale=light ? .5 : 1;
  canvas.width=width*scale;canvas.height=height*scale;
  const ctx=canvas.getContext('2d');ctx.scale(scale,scale);ctx.translate(-west,-north);
  ctx.lineCap='round';ctx.lineJoin='round';
  const cells=new Map(),polygons=[],ends=[],lamps=[],poppies=[];
  function stroke(route,color,lineWidth) {
    ctx.beginPath();route.points.forEach(([x,z],i)=>i?ctx.lineTo(x,z):ctx.moveTo(x,z));
    ctx.strokeStyle=color;ctx.lineWidth=lineWidth;ctx.stroke();
  }
  // Formal garden from reference 132. The 8 m DEM remains the ride surface;
  // lawn, soil and flowers follow the bank without any coplanar overlay mesh.
  for(const route of routes.filter(r=>!r.formal))stroke(route,route.cnn?'#849471':'#687c4d',route.width+4);
  for(const route of routes.filter(r=>!r.formal))stroke(route,route.cnn?'#aca58f':'#7c7969',route.width);
  for(const route of routes)if(route.cnn)stroke(route,'#555b59',route.width-1.1);
  for(const {cnn,visitor,points,width:w} of routes) {
    let walked=0,nextLamp=28,nextArt=25;
    for(let i=1;i<points.length;i++) {
      const [x,z]=points[i-1],[bx,bz]=points[i],dx=bx-x,dz=bz-z,len=Math.hypot(dx,dz);
      if(!len)continue;
      const ux=dx/len,uz=dz/len,r=w/2;
      const segment={x,z,ux,uz,len,r};
      for(let tx=Math.floor((Math.min(x,bx)-r)/64);tx<=Math.floor((Math.max(x,bx)+r)/64);tx++)
        for(let tz=Math.floor((Math.min(z,bz)-r)/64);tz<=Math.floor((Math.max(z,bz)+r)/64);tz++) {
          const key=tx*4096+tz;if(!cells.has(key))cells.set(key,[]);cells.get(key).push(segment);
        }
      polygons.push(...crossoverMasks(cnn,[x,z],[bx,bz],w,city.sfDestinationFloorAt));
      if(cnn && (i===1 || i===points.length-1)) {
        if(i===1)ends.push({x,z,width:w,heading:Math.atan2(-ux,-uz)});
        if(i===points.length-1)ends.push({x:bx,z:bz,width:w,heading:Math.atan2(ux,uz)});
      }
      while(cnn && nextLamp<walked+len) {
        const t=nextLamp-walked,side=lamps.length%2?1:-1;
        lamps.push([x+t*ux-uz*(r+1.4)*side,z+t*uz+ux*(r+1.4)*side,Math.atan2(ux,uz),visitor]);nextLamp+=52;
      }
      while(cnn && !visitor && nextArt<walked+len) {
        const t=nextArt-walked;
        poppies.push([x+ux*t,z+uz*t,Math.atan2(uz,ux)]);nextArt+=86;
      }
      walked+=len;
    }
  }
  function onPath(x,z) {
    if(x<west||x>west+width||z<north||z>north+height)return false;
    return inConcourse(x,z) || (cells.get(tile(x,z))?.some(s=>{
      const dx=x-s.x,dz=z-s.z,t=Math.max(0,Math.min(s.len,dx*s.ux+dz*s.uz));
      return (dx-t*s.ux)**2+(dz-t*s.uz)**2<=s.r*s.r;
    })??false);
  }
  city.Terrain.parkPathAt=onPath;
  const registry=city.DATA.fullRegion?.streets?.registry;
  buildCrossover(scene,city);
  // A join between owned links is internal; only publish profiles that lead
  // out of park paving. External streets retain their own kerbs and widths.
  const external=ends.filter(e=>!ends.some(other=>e!==other && Math.hypot(e.x-other.x,e.z-other.z)<.08));
  registry?.registerStreetSite({id:'gg-park-promenade',polygons:[...polygons,...visitorGroundRings()],ends:external,
    replacesCNNs:routes.map(r=>r.cnn).filter(Boolean),heightAt:(x,z)=>city.sfDestinationFloorAt(x,z)});
  const map=new THREE.CanvasTexture(canvas);map.flipY=false;map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=4;
  const layer=texture(map,positionWorld.xz.sub(vec2(west,north)).div(vec2(width,height)));
  const ground=(base,detail)=>formalGround(mix(base,layer.rgb.mul(detail.mul(.48).add(.56)),layer.a),detail,city.parkLawnAlbedo());
  buildConcourse(scene,city,light,foliage);
  const lampCells=new Map(),iron=new THREE.MeshStandardNodeMaterial({color:0x2c463d,roughness:.72});
  const opal=new THREE.MeshStandardNodeMaterial({color:0xe2dec9,roughness:.39});
  opal.emissiveNode=color(0xe5cba1).mul(smoothstep(.7,1.45,city.cityUniforms.uInteriorGlow)).mul(.62);
  const plate=document.createElement('canvas');plate.width=256;plate.height=88;
  const face=plate.getContext('2d');face.fillStyle='#214f42';face.fillRect(0,0,256,88);
  face.strokeStyle='#e1ddbf';face.lineWidth=4;face.strokeRect(4,4,248,80);
  face.fillStyle='#faf5dc';face.font='bold 29px sans-serif';face.textAlign='center';
  face.fillText('JFK PROMENADE',128,42);face.font='19px sans-serif';face.fillText('WALK  ·  ROLL',128,67);
  const label=new THREE.CanvasTexture(plate);label.colorSpace=THREE.SRGBColorSpace;label.anisotropy=4;
  const sign=new THREE.MeshStandardNodeMaterial({map:label,roughness:.86,side:THREE.DoubleSide});
  const signFace=new THREE.PlaneGeometry(1.25,.43);
  const bulb=new THREE.SphereGeometry(1,10,6);
  for(const [x,z,a,visitor] of lamps) {
    // Check the whole sign footprint, including across a cell boundary at forks.
    if(onPath(x,z) || !clearsParkRibbons(x,z,.66,routes))continue;
    const key=Math.floor(x/240)+':'+Math.floor(z/240);
    if(!lampCells.has(key))lampCells.set(key,{parts:city.createLandmarkParts(),x:Math.floor(x/240)*240+120,z:Math.floor(z/240)*240+120});
    const parts=lampCells.get(key).parts;
    const y=city.Terrain.groundAt(x,z);
    registerParkPool(city,x,z);
    parts.cyl(iron,x,y-.18,z,.26,.17,.8,8);parts.cyl(iron,x,y+.62,z,.14,.085,3.64,8);
    parts.add(opal,bulb,parts.at(x,y+4.5,z,0,.23,.32,.23),null,false);
    parts.cyl(iron,x,y+4.78,z,.26,.055,.15,8);
    if(!visitor && Math.abs(x)%225<45) {
      parts.box(iron,x,y+2.88,z,1.30,.48,.09,a);
      parts.add(sign,signFace,parts.at(x+.055*Math.sin(a),y+3.12,z+.055*Math.cos(a),a),null,false);
    }
  }
  for(const cell of lampCells.values()){
    cell.group=new THREE.Group();cell.group.name='JFK Promenade lamps';cell.parts.build(cell.group,cell.group.name);scene.add(cell.group);delete cell.parts;
  }
  // Small vector stamps retain their outline on both tiers. Subdivide each
  // petal across its real ground plane instead of enlarging the park atlas.
  const art=new Map(),ink=new THREE.MeshStandardNodeMaterial({vertexColors:true,roughness:.97});
  const palette=[0xc26032,0xdc9447,0xe7c975].map(hex=>new THREE.Color(hex));
  for(const [x,z,yaw] of poppies){
    const tx=Math.floor(x/192),tz=Math.floor(z/192),key=tx+':'+tz;
    if(!art.has(key))art.set(key,{x:tx*192+96,z:tz*192+96,vertices:[],colors:[]});
    const cell=art.get(key);
    for(let k=0;k<5;k++){
      const a=yaw+k*Math.PI/2,c=Math.cos(a),s=Math.sin(a),centre=k===4?0:1.53;
      function vertex(t,r){
        const u=centre+Math.cos(t)*r*(k===4 ? .62 : 1.22),v=Math.sin(t)*r*(k===4 ? .62 : .91);
        const px=x+c*u-s*v,pz=z+s*u+c*v;
        cell.vertices.push(px,city.sfDestinationFloorAt(px,pz)+.04,pz);
        palette[k===4?2:k%2].toArray(cell.colors,cell.colors.length);
      }
      for(let j=0;j<12;j++){vertex(0,0);vertex((j+1)*Math.PI/6,1);vertex(j*Math.PI/6,1);}
    }
  }
  for(const cell of art.values()){
    const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(cell.vertices,3));
    geo.setAttribute('color',new THREE.Float32BufferAttribute(cell.colors,3));geo.computeVertexNormals();
    cell.mesh=new THREE.Mesh(geo,ink);cell.mesh.name='JFK pavement poppies';cell.mesh.receiveShadow=true;
    scene.add(cell.mesh);delete cell.vertices;delete cell.colors;
  }
  const update=position=>{
    for(const cell of lampCells.values())cell.group.visible=Math.hypot(position.x-cell.x,position.z-cell.z)<530;
    for(const cell of art.values())cell.mesh.visible=Math.hypot(position.x-cell.x,position.z-cell.z)<290;
  };
  return {ground,update,paintVisibility:layer.a.oneMinus(),dispose(){map.dispose();delete city.Terrain.parkPathAt;}};
}
