// MIT © 2026 VibezZzCoder. Local park geometry; no per-frame site builder.
import * as THREE from 'three/webgpu';
import { markStaticGeometry } from './geometry-residency.js';
import { cameraPosition, mix, positionWorld, sin, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import { lightMaskValue } from './sf-light-data.js';
import { curbs } from './sf-twin-peaks-lines.js';
import { buildPeakField, height, inside, terrace, lot, reservoir, towerPath } from './sf-twin-peaks-field.js';

import { bays, bayPoint, drive, parking, structures, yard } from './sf-twin-peaks-compound.js';

const groundPalette=['#777366','#454950','#6b8053','#b9ad83','#77746c','#3e593f','#768267','#7b7972','#536b70'];
function seeded(seed) {
  return () => { seed=(Math.imul(seed,1664525)+1013904223)>>>0; return seed/4294967296; };
}
// A small repeating detail tile supplies sub-metre variation without a second
// site-sized texture. Mipmaps average the grass strokes away in skyline views.
function groundDetail(){
  const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
  const ctx=canvas.getContext('2d'),rng=seeded(70931);
  ctx.fillStyle='#e6e6e6';ctx.fillRect(0,0,256,256);
  for(let i=0;i<9500;i++){
    const x=rng()*256,y=rng()*256,length=.6+rng()**2*10;
    ctx.strokeStyle=rng()<.62?'#ababab':'#ffffff';ctx.lineWidth=.7+rng()*1.3;
    ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+length*.55,y-length);ctx.stroke();
  }
  const detail=new THREE.CanvasTexture(canvas);
  detail.wrapS=detail.wrapT=THREE.RepeatWrapping;detail.anisotropy=4;
  return detail;
}
function offsetLine(points,offset) {
  return points.map(([x,z],i)=>{
    const a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)];
    const dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
    return [x-offset*dz/len,z+offset*dx/len];
  });
}
const asphalt='#515253';
function siteMap(field,lines,data,light) {
  const w=(field.nx-1)*field.step,h=(field.nz-1)*field.step;
  const coarse=document.createElement('canvas');
  coarse.width=w/4;coarse.height=h/4;
  const c=coarse.getContext('2d'), mask=data.mask, m=light?mask.header:data.manifest.mask;
  const rng=seeded(27473);
  for(let j=0;j<coarse.height;j++)for(let i=0;i<coarse.width;i++){
    const x=field.x0+4*i+2,z=field.z0+4*j+2,col=Math.floor((x-m.originX)/4),row=Math.floor((z-m.originZ)/4);
    const kind=light?lightMaskValue(mask,col,row):mask[row*m.w+col];
    const ridge=Math.max(0,1-((x+4010)/146)**2-((z-3980)/325)**2);
    // Open ground (city-openground): the park's grass is summer-dry hill grass, mottled straw, olive and a little
    // green in the hollows, as the rest of the city's hilltops; not the lowland lawn green.
    if(kind===2){
      const n=Math.sin(x*.031+Math.sin(z*.047)*1.7)+.8*Math.sin(z*.058-x*.039)+((Math.sin(i*12.9898+j*78.233)*43758.5453)%1+1)%1*.5;
      c.fillStyle=n>1.1?'#515a3d':n>.25?'#655f45':n>-.6?'#6e684b':'#5b5b41';
    }else c.fillStyle=groundPalette[kind];
    c.fillRect(i,j,1,1);
    if(kind!==8&&ridge>0) {
      const east=height(field,x+2,z),west=height(field,x-2,z);
      const north=height(field,x,z-2),south=height(field,x,z+2);
      const slope=Math.hypot(east-west,south-north)/4;
      const hollow=(east+west+north+south)/4-height(field,x,z);
      const patch=Math.sin(x*.043+Math.sin(z*.075)*1.3)+.72*Math.sin(z*.093-x*.052)+rng()*.43;
      c.globalAlpha=Math.min(1,ridge*4);
      // (city-openground: the summits are grassy, the hills' dry olive-gold with grey-green remnants, worn red-brown
      // where steep; not pale sand)
      c.fillStyle=hollow>.15?'#4d543a':slope>.45&&patch>-.2?'#6c5444':
        patch>.85?'#565d41':patch<-.72?'#6c6549':'#666043';
      c.fillRect(i,j,1,1); c.globalAlpha=1;
    }
  }
  const scale=light?1:2, canvas=document.createElement('canvas');
  canvas.width=w*scale; canvas.height=h*scale;
  const g=canvas.getContext('2d');g.drawImage(coarse,0,0,canvas.width,canvas.height);
  g.setTransform(scale,0,0,scale,-field.x0*scale,-field.z0*scale);
  function path(points) {
    g.beginPath();g.moveTo(...points[0]);for(const p of points.slice(1))g.lineTo(...p);
  }
  function stroke(points,width,color) {
    path(points);g.lineWidth=width;g.strokeStyle=color;g.lineJoin='round';g.lineCap='round';g.stroke();
  }
  function fill(points,color){path(points);g.closePath();g.fillStyle=color;g.fill();}
  if(!light){
    // Clumps resolve from the boulevard; the repeating detail handles closer
    // views. Keep the edges irregular and let the roads cut through them.
    for(let i=0;i<32500;i++){
      const x=-4175+rng()*333,z=3718+rng()*600;
      const r=1-((x+4010)/166)**2-((z-3980)/325)**2;
      if(r<=0||r<rng()*.3)continue;
      g.fillStyle=rng()<.52?'rgba(80,68,45,.32)':'rgba(128,120,90,.3)';
      g.beginPath();g.ellipse(x,z,.35+rng()*1.6,.14+rng()*.4,-.6,0,Math.PI*2);g.fill();
    }
  }
  stroke(towerPath,2.2,'#ab9a79');
  stroke(reservoir,5.2,'#b1ab98');
  fill(reservoir,'#526e73');
  stroke([[-4096,3560],[-4091,3644]],1.8,'#a09b8c');
  const loop=lines.find(l=>l.name==='lookout').points;
  fill(loop,'#948b65');
  // Grass on the bank, compacted gravel in the fenced yard; both follow the DEM.
  fill(yard,'#a69d88');stroke(drive,3.2,'#afa595');
  for(let i=0;i<(light?160:2800);i++){
    const x=-3990+rng()*80,z=3745+rng()*85;
    if(!inside(lot,x,z))continue;
    g.fillStyle=inside(yard,x,z)?'rgba(72,66,55,.2)':'rgba(83,83,46,.36)';
    g.fillRect(x,z,.25+rng()*.85,.2+rng()*.45);
  }
  for(const l of lines)stroke(l.points,l.width+(l.trail?1.5:3.4),l.trail?'#76684f':'#b5a186');
  for(const l of lines)stroke(l.points,l.width,l.trail?'#86735a':'#515253');
  if(!light)for(const l of lines.filter(l=>l.trail)){
    // Embedded timber edges are flush with the worn track. Use the ground
    // raster itself so a diagonal approach never encounters a hidden box.
    let along=0,next=5;
    for(let i=1;i<l.points.length;i++){
      const a=l.points[i-1],b=l.points[i],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
      while(next<along+len){
        const t=(next-along)/len,x=a[0]+dx*t,z=a[1]+dz*t;
        stroke([[x-l.width*.49*dz/len,z+l.width*.49*dx/len],[x+l.width*.49*dz/len,z-l.width*.49*dx/len]],.24,'#816447');
        next+=1.38;
      }
      along+=len;
    }
  }
  for(const l of lines.filter(l=>!l.trail))for(const side of [-1,1])
    stroke(offsetLine(l.points,side*l.width*.23),1.05,'#4e5050');
  for(const polygon of parking)fill(polygon,asphalt);
  for(const edge of Object.values(curbs))stroke(edge,.32,'#b0aaa0');
  stroke(terrace,7.8,'#aba293');
  const recess=offsetLine(terrace,-2.1);
  for(const i of [1,2,4,6,7,8,11,13,16,17,18]){
    const [x,z]=recess[i];stroke([[x-.8,z],[x+.8,z]],1.55,'#bcb2a0');
  }
  stroke(offsetLine(terrace,-3.1),.9,'#8d8171');
  stroke(offsetLine(terrace,3.75),.40,'#c1b8a8');
  const seam=offsetLine(terrace,.65);
  stroke(seam,.20,'#817a70');
  let along=0,next=1;
  for(let i=1;i<terrace.length;i++){
    const a=terrace[i-1],b=terrace[i],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
    while(next<along+len){
      const t=(next-along)/len,x=a[0]+dx*t,z=a[1]+dz*t;
      const across=d=>[x-dz*d/len,z+dx*d/len];
      stroke([across(-3.65),across(3.65)],.18,'#807a71');
      if(Math.round((next-1)/3.8)%4===0){
        stroke([across(2.6),across(3.35)],.62,'#5a5650');
        for(const d of [2.7,2.95,3.2])stroke([across(d),across(d+.08)],.5,'#a8a096');
      }
      next+=3.8;
    }
    along+=len;
  }
  // The phone world's lane lines are thin draped strips (lightStriping): painted into this 1 m texture they were
  // a fifth of a texel wide and read as soft yellow and white smudges at rider height.
  for(const polygon of parking)stroke([...polygon,polygon[0]],.22,'#e1ddd0');
  let lastArrow=0;
  for(let i=1;i<loop.length;i++){
    const [x,z]=loop[i],dx=x-loop[i-1][0],dz=z-loop[i-1][1],len=Math.hypot(dx,dz);
    lastArrow+=len;
    if(lastArrow<33)continue;
    lastArrow=0;
    const arrow=[[-2,-.28],[.35,-.28],[.35,-.95],[2,0],[.35,.95],[.35,.28],[-2,.28]];
    fill(arrow.map(([a,b])=>[x+(a*dx-b*dz)/len,z+(a*dz+b*dx)/len]),'#dfdaca');
  }
  for(const [x,z] of [[-3992,3928],[-4024,4120]]) {
    g.fillStyle='#7c6c55';g.beginPath();g.ellipse(x,z,6.4,4.8,-.4,0,Math.PI*2);g.fill();
  }
  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=4;
  texture.userData.sfKeepResolution=true; // painted lane lines blur at half size: never halved on Light
  // Keep a compact local material override. The unchanged regional source
  // still supplies everything outside our pavement and worn trail footprints.
  const cell=2,cols=w/cell,rows=h/cell;
  coarse.width=cols;coarse.height=rows;
  c.setTransform(1/cell,0,0,1/cell,-field.x0/cell,-field.z0/cell);
  c.lineCap='round';c.lineJoin='round';
  function maskPath(points){
    c.beginPath();c.moveTo(...points[0]);for(const point of points.slice(1))c.lineTo(...point);
  }
  for(const l of lines){maskPath(l.points);c.strokeStyle=l.trail?'#00ff00':'#ff0000';c.lineWidth=l.width;c.stroke();}
  maskPath(loop);c.fillStyle='#00ff00';c.fill();
  maskPath(drive);c.strokeStyle='#00ff00';c.lineWidth=3.2;c.stroke();
  for(const l of lines.filter(l=>l.name==='lookout')){maskPath(l.points);c.strokeStyle='#ff0000';c.lineWidth=l.width;c.stroke();}
  for(const polygon of parking){maskPath(polygon);c.fillStyle='#ff0000';c.fill();}
  maskPath(terrace);c.strokeStyle='#ff0000';c.lineWidth=7.8;c.stroke();
  const pixels=c.getImageData(0,0,cols,rows).data,packed=new Uint8Array(Math.ceil(cols*rows/4));
  for(let k=0;k<cols*rows;k++)if(pixels[k*4+3]>=128)
    packed[k>>2]|=(pixels[k*4]>pixels[k*4+1]?1:2)<<((k&3)*2);
  field.surfaceAt=surfaceLookup(packed,cols,rows,field.x0,field.z0);
  return texture;
}
function surfaceLookup(packed,cols,rows,x0,z0){
  return (x,z)=>{
    const col=Math.floor((x-x0)/2),row=Math.floor((z-z0)/2);
    if(col<0||row<0||col>=cols||row>=rows)return null;
    const k=col+cols*row,id=packed[k>>2]>>((k&3)*2)&3;
    return id===1?'pavement':id===2?'dirt':null;
  };
}

function ground(scene,field,map,light) {
  const material=new THREE.MeshStandardNodeMaterial({map,roughness:.98});
  // Grass and dirt, not a dielectric mirror (city-openground): the default grazing Fresnel reflected the bright sky
  // and turned the summits pale cream at rider height. The lawn material's weakened, capped specular.
  const S=window.NYC?.TSL;
  if(S?.specularColor)material.setupSpecular=function(){S.specularColor.assign(S.vec3(.025));S.specularColorBlended.assign(S.vec3(.025));S.specularF90.assign(.3);};
  if(!light){
    const base=texture(map).rgb;
    const detail=texture(groundDetail(),positionWorld.xz.mul(.24)).r;
    // Red-green separation isolates the chert, leaving asphalt, paint and
    // plants untouched. From far away, exposed rock mixes with dry stems.
    const chert=smoothstep(.035,.14,base.r.sub(base.g));
    const far=smoothstep(45,175,cameraPosition.sub(positionWorld).length());
    const grass=vec3(.33,.27,.16);
    const fringe=sin(positionWorld.x.mul(.33).add(sin(positionWorld.z.mul(.47))))
      .mul(sin(positionWorld.z.mul(.18))).mul(.13).add(.81);
    material.colorNode=mix(base,grass,chert.mul(far).mul(fringe)).mul(detail);
  }else{
    // Phone memory: the map's coordinates come from the world position (the mesh is unmoved), not a uv attribute
    // (27,021 vertices x 8 bytes); that saving pays for the lane-line strips (lightStriping).
    const w=(field.nx-1)*field.step,h=(field.nz-1)*field.step;
    material.colorNode=texture(map,vec2(positionWorld.x.sub(field.x0).div(w),positionWorld.z.sub(field.z0).div(h).oneMinus()));
  }
  const nx=field.nx,nz=field.nz,pos=[],uv=[],index=[];
  for(let j=0;j<nz;j++) for(let i=0;i<nx;i++){
    const k=j*nx+i;
    pos.push(field.x0+i*field.step,field.h[k],field.z0+j*field.step);
    if(!light)uv.push(i/(nx-1),1-j/(nz-1));
    if(i<nx-1&&j<nz-1)index.push(k,k+nx,k+1,k+1,k+nx,k+nx+1);
  }
  // Distant region LODs sample a coarser grid outside this fixed island. A
  // downward skirt conceals their residual gap; the actual riding join is flush.
  const edges=[Array.from({length:nx},(_,i)=>i),Array.from({length:nz},(_,i)=>i*nx+nx-1),
    Array.from({length:nx},(_,i)=>nx*nz-1-i),Array.from({length:nz},(_,i)=>(nz-1-i)*nx)];
  for(const edge of edges) {
    const start=pos.length/3;
    for(const k of edge){pos.push(pos[k*3],pos[k*3+1]-12,pos[k*3+2]);if(!light)uv.push(uv[k*2],uv[k*2+1]);}
    for(let i=1;i<edge.length;i++)index.push(edge[i-1],edge[i],start+i-1,edge[i],start+i,start+i-1);
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  if(!light)geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.setIndex(index);geo.computeVertexNormals();geo.computeBoundingSphere();
  const mesh=new THREE.Mesh(geo,material);mesh.name='Twin Peaks • boulevard and summit ground';mesh.receiveShadow=true;scene.add(mesh);
  // The far surface samples the same positions and normals. Keep the fine skirt
  // and choose the index range before rendering, independently of rider physics.
  const nearCount=index.length;
  for(let j=0;j<nz-1;j+=4)for(let i=0;i<nx-1;i+=4){
    const endI=Math.min(i+4,nx-1),endJ=Math.min(j+4,nz-1);
    const a=j*nx+i,b=j*nx+endI,c=endJ*nx+i,d=endJ*nx+endI;
    index.push(a,c,b,b,c,d);
  }
  const skirtStart=(nx-1)*(nz-1)*6;
  for(let k=skirtStart;k<nearCount;k++)index.push(index[k]);
  geo.setIndex(index);
  const farCount=index.length-nearCount;
  geo.setDrawRange(0,nearCount);
  return camera=>{
    const distant=geo.boundingSphere.distanceToPoint(camera.position)>850;
    geo.setDrawRange(distant?nearCount:0,distant?farCount:nearCount);
  };
}

// Paint is narrower than one ground-map texel. Split each stripe along the
// actual terrain triangles so that it follows switchbacks without a raised lip.
function roadPaint(scene,city,field,lines) {
  const positions=[],colors=[];
  for(const line of lines.filter(l=>!l.trail&&l.name!=='lookout')){
    const path=line.points.slice(line.name==='north approach'?0:2,line.name==='south approach'?undefined:-2);
    for(const [offset,color,width] of [
      [-.17,0xcaa14b,.12],[.17,0xcaa14b,.12],
      [-line.width/2+.28,0xc1bbac,.15],[line.width/2-.28,0xc1bbac,.15]
    ]){
      const rgb=new THREE.Color(color);
      const left=offsetLine(path,offset-width/2),right=offsetLine(path,offset+width/2);
      const end=line.name==='north approach'?line.points[0]:line.name==='south approach'?line.points.at(-1):null;
      if(end)for(let j=0;j<path.length;j++){
        const t=Math.min(1,Math.hypot(path[j][0]-end[0],path[j][1]-end[1])/25);
        for(let k=0;k<2;k++){
          const mid=(left[j][k]+right[j][k])/2;
          left[j][k]=mid+(left[j][k]-mid)*t;right[j][k]=mid+(right[j][k]-mid)*t;
        }
      }
      for(let i=1;i<path.length;i++){
        const quad=[left[i-1],left[i],right[i],right[i-1]].map(([x,z])=>({x,z}));
        const xs=quad.map(p=>p.x),zs=quad.map(p=>p.z),s=field.step;
        for(let z=field.z0+Math.floor((Math.min(...zs)-field.z0)/s)*s;z<Math.max(...zs);z+=s)
          for(let x=field.x0+Math.floor((Math.min(...xs)-field.x0)/s)*s;x<Math.max(...xs);x+=s){
            const poly=city.Drape.clipToRect(quad,x,z,x+s,z+s);
            if(poly.length<3)continue;
            for(const sign of [-1,1]){
              const face=[];
              for(let a=0,b=poly.length-1;a<poly.length;b=a++){
                const p=poly[b],q=poly[a],d=sign*(p.x+p.z-x-z-s),e=sign*(q.x+q.z-x-z-s);
                if(d*e<0){const t=d/(d-e);face.push({x:p.x+t*(q.x-p.x),z:p.z+t*(q.z-p.z)});}
                if(e>=0)face.push(q);
              }
              for(let j=1;j<face.length-1;j++)for(const p of [face[0],face[j],face[j+1]]){
                positions.push(p.x,height(field,p.x,p.z)+.015,p.z);colors.push(rgb.r,rgb.g,rgb.b);
              }
            }
          }
      }
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geo.computeVertexNormals();
  const mesh=new THREE.Mesh(geo,new THREE.MeshStandardNodeMaterial({vertexColors:true,side:THREE.DoubleSide}));
  mesh.name='Twin Peaks • boulevard striping';mesh.receiveShadow=true;scene.add(mesh);
}
// Phone world: the same lane lines as roadPaint's (edge lines and the double yellow, eased in over the last 25 m at
// the two approach ends), as thin strips following the 4 m ground: positions only (flat shading, one material per
// colour), every 2 m along the line, 3 cm above the ground and pulled forward in depth. About 8,900 vertices; less
// than the ground's dropped uv attribute.
function lightStriping(scene,field,lines) {
  const out={white:{pos:[],index:[]},yellow:{pos:[],index:[]}};
  for(const l of lines.filter(l=>!l.trail&&l.name!=='lookout')) {
    const src=l.points.slice(l.name==='north approach'?0:2,l.name==='south approach'?undefined:-2);
    const end=l.name==='north approach'?src[0]:l.name==='south approach'?src.at(-1):null;
    const pts=[src[0]];
    for(let i=1;i<src.length;i++){
      const [ax,az]=src[i-1],[bx,bz]=src[i],n=Math.max(1,Math.ceil(Math.hypot(bx-ax,bz-az)/2));
      for(let k=1;k<=n;k++)pts.push([ax+(bx-ax)*k/n,az+(bz-az)*k/n]);
    }
    const taper=pts.map(p=>end?Math.min(1,Math.hypot(p[0]-end[0],p[1]-end[1])/25):1);
    for(const side of [-1,1])for(const [offset,width,kind] of [[l.width/2-.26,.24,'white'],[.22,.20,'yellow']]){
      const {pos,index}=out[kind];
      for(let i=0;i<pts.length;i++){
        const a=pts[Math.max(0,i-1)],b=pts[Math.min(pts.length-1,i+1)],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
        const half=width*taper[i]/2,o=side*offset,base=pos.length/3;
        for(const d of [o-half,o+half]){
          const x=pts[i][0]-d*dz/len,z=pts[i][1]+d*dx/len;
          pos.push(x,height(field,x,z)+.03,z);
        }
        if(i)index.push(base-2,base,base-1,base-1,base,base+1);
      }
    }
  }
  for(const [kind,hex] of [['white',0xc1bbac],['yellow',0xcaa14b]]){
    const {pos,index}=out[kind],geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));geo.setIndex(index);geo.computeBoundingSphere();
    const material=new THREE.MeshStandardNodeMaterial({color:hex,roughness:.8,flatShading:true,side:THREE.DoubleSide,
      polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2});
    const mesh=new THREE.Mesh(geo,material);mesh.name=`Twin Peaks • ${kind} lane lines (phone)`;mesh.receiveShadow=true;
    scene.add(mesh);
  }
}
function dress(scene,city,field,lines,light,map) {
  const groups=new Map(),box=new THREE.BoxGeometry(),post=new THREE.CylinderGeometry(.5,.5,1,10);
  const stone=new THREE.IcosahedronGeometry(.5,0),crown=new THREE.IcosahedronGeometry(.5,1);
  const rng=seeded(18219), y=(x,z)=>height(field,x,z), temp=new THREE.Object3D();
  const material=new THREE.MeshStandardNodeMaterial({roughness:.92});
  const glow=new THREE.MeshStandardNodeMaterial({color:0xc3b69b});
  glow.emissiveNode=vec3(1,.62,.30).mul(smoothstep(.7,1.45,city.cityUniforms.uInteriorGlow)).mul(.55);
  function place(shape,x,cy,z,w,h,d,color,angle=0,solid=false,lit=false) {
    temp.position.set(x,cy,z);temp.scale.set(w,h,d);temp.rotation.set(0,angle,0);temp.updateMatrix();
    const key=lit?'lamp':shape.uuid;
    if(!groups.has(key))groups.set(key,{shape,material:lit?glow:material,instances:[]});
    groups.get(key).instances.push([temp.matrix.clone(),color]);
    if(!solid)return;
    if(shape===stone){
      city.RideGeometry.addMesh({geometry:shape},'gravel',{matrix:temp.matrix,
        source:'Twin Peaks faceted stone',sides:{sliceHeight:.2,maxSlices:5}});
    }else city.RideGeometry.addBox({x,y:cy,z},{x:w/2,y:h/2,z:d/2},angle,{source:'Twin Peaks park fixtures'});
  }
  function beam(a,b,width,thickness,up,color,solid=false) {
    const x=(a[0]+b[0])/2,z=(a[1]+b[1])/2,dx=b[0]-a[0],dz=b[1]-a[1];
    place(box,x,y(x,z)+up,z,width,thickness,Math.hypot(dx,dz)+.03,color,Math.atan2(dx,dz),solid);
  }
  function stations(points,spacing,visit) {
    let along=0,next=0;
    for(let i=1;i<points.length;i++) {
      const a=points[i-1],b=points[i],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
      while(next<along+len){const t=(next-along)/len;visit(a[0]+t*dx,a[1]+t*dz,Math.atan2(dx,dz),next);next+=spacing;}
      along+=len;
    }
  }
  // Four surveyed outlines; split the concave main structure into the same
  // roof triangles used for its solid prisms. First-return mast elevations
  // are not roof heights. Foundations extend to the low side of the bank.
  const pos=[],tints=[];
  function face(a,b,c,color){
    const tint=new THREE.Color(color);
    for(const v of [a,b,c]){pos.push(...v);tints.push(tint.r,tint.g,tint.b);}
  }
  // The connected DataSF return includes the small antenna pad and cable
  // trench west of the rectangular roof. They occupy the same mapped outline
  // but are not an extra wing of the building (photo 022).
  const main=structures[0];
  const parts=[main.slice(4,17),...structures.slice(1),[...main.slice(0,5),...main.slice(16)]];
  parts.forEach((ring,index)=>{
    const ground=ring.map(([x,z])=>y(x,z));
    const base=Math.min(...ground)-.5,roof=Math.max(...ground)+[2.85,2.47,2.52,1.1,.18][index];
    const top=ring.map(([x,z])=>[x,roof,z]);
    const triangles=THREE.ShapeUtils.triangulateShape(ring.map(([x,z])=>new THREE.Vector2(x,z)),[]);
    for(const ids of triangles){
      face(top[ids[0]],top[ids[2]],top[ids[1]],index===0?0xa36049:0x83796b);
      const footprint=ids.map(i=>ring[i]);
      city.RideGeometry.addPrism(footprint,base,roof,{source:'Christmas Tree Point service building'});
      city.RideGeometry.addTop(footprint,roof,'pavement',{layered:true});
    }
    for(let i=0;i<ring.length;i++){
      const j=(i+1)%ring.length,[x,z]=ring[i],[xx,zz]=ring[j];
      const a=[x,base,z],b=[xx,base,zz];
      face(a,b,top[j],0xb8afa0);face(a,top[j],top[i],0xb8afa0);
      const dx=xx-x,dz=zz-z;
      place(box,(x+xx)/2,roof-.10,(z+zz)/2,.13,.18,Math.hypot(dx,dz),0x775849,Math.atan2(dx,dz));
    }
  });
  const shell=new THREE.BufferGeometry();
  shell.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));shell.setAttribute('color',new THREE.Float32BufferAttribute(tints,3));shell.computeVertexNormals();
  const buildings=new THREE.Mesh(shell,new THREE.MeshStandardNodeMaterial({vertexColors:true,side:THREE.DoubleSide,roughness:.94}));
  buildings.name='Christmas Tree Point • radio compound';buildings.castShadow=buildings.receiveShadow=true;scene.add(buildings);
  // Service entrance and louvres on the long north-facing wall, from its own
  // endpoints so their planes stay on the facade through map reprojection.
  const a=main[9],b=main[10],angle=Math.atan2(b[0]-a[0],b[1]-a[1]);
  for(const [t,width,h,tint] of [[.73,1.25,2.16,0x676d64],[.26,1.3,.85,0x555852]]){
    const x=a[0]+(b[0]-a[0])*t,z=a[1]+(b[1]-a[1])*t;
    place(box,x,y(x,z)+h/2+.10,z,.16,h,width,tint,angle);
  }
  for(const [x,z,rise] of [[-3958,3778,15],[-3919,3799,19]]){
    const base=y(x,z),h=base+rise;
    place(post,x,base+rise/2,z,.34,rise,.34,0x858780,0,true);
    for(const up of [h-6,h-3,h-1]){
      place(box,x,up,z,2.2,.11,.14,0x60665f);
      for(const dx of [-1,1])place(post,x+dx,up+.70,z,.09,1.55,.09,0xd2cebf);
    }
    place(post,x,h+.95,z,.075,1.9,.075,0xc5c5bc);
  }
  // Follow every corner. One post top supplies both adjacent rail endpoints;
  // each closed mesh panel has the same footprint as its registered barrier.
  const posts=[];
  for(let i=1;i<yard.length;i++){
    const a=yard[i-1],b=yard[i],dx=b[0]-a[0],dz=b[1]-a[1],count=Math.ceil(Math.hypot(dx,dz)/2.7);
    for(let j=0;j<count;j++){
      const x=a[0]+dx*j/count,z=a[1]+dz*j/count,base=y(x,z);
      posts.push(new THREE.Vector3(x,base+1.78,z));
      place(post,x,base+.89,z,.095,1.78,.095,0x555d55,0,true);
    }
  }
  const railAxis=new THREE.Vector3(0,0,1);
  function slopedRail(a,b,size,color){
    const direction=new THREE.Vector3().subVectors(b,a);
    temp.position.addVectors(a,b).multiplyScalar(.5);
    temp.quaternion.setFromUnitVectors(railAxis,direction.clone().normalize());
    temp.scale.set(size,size,direction.length());temp.updateMatrix();
    groups.get(box.uuid).instances.push([temp.matrix.clone(),color]);
  }
  const wire=document.createElement('canvas');wire.width=wire.height=32;
  const pen=wire.getContext('2d');pen.strokeStyle='#657067';pen.lineWidth=3;
  pen.beginPath();pen.moveTo(0,0);pen.lineTo(32,32);pen.moveTo(32,0);pen.lineTo(0,32);pen.stroke();
  const weave=new THREE.CanvasTexture(wire);weave.wrapS=weave.wrapT=THREE.RepeatWrapping;weave.colorSpace=THREE.SRGBColorSpace;
  const fenceVertices=[],fenceUV=[];
  posts.forEach((a,i)=>{
    const b=posts[(i+1)%posts.length],dx=b.x-a.x,dz=b.z-a.z,L=Math.hypot(dx,dz);
    slopedRail(a,b,.065,0x72796e);
    // Split the pitched top into short vertical prisms. The small altitude
    // steps are shared by the wire and collision, also across the shut gate.
    const slices=Math.max(1,Math.ceil(Math.abs(b.y-a.y)/.03));
    for(let j=0;j<slices;j++){
      const u=j/slices,v=(j+1)/slices,p=a.clone().lerp(b,u),q=a.clone().lerp(b,v);
      const top=(p.y+q.y)/2,base=Math.min(p.y,q.y,y((p.x+q.x)/2,(p.z+q.z)/2)+1.78)-2.12;
      const nx=.035*dz/L,nz=-.035*dx/L;
      city.RideGeometry.addPrism([[p.x+nx,p.z+nz],[q.x+nx,q.z+nz],[q.x-nx,q.z-nz],[p.x-nx,p.z-nz]],base,top,{source:'yard fence'});
      for(const [k,t] of [[u,base],[v,base],[v,top],[v,top],[u,top],[u,base]]){
        fenceVertices.push(a.x+k*dx,t,a.z+k*dz);fenceUV.push(k*L*5,(t-a.y)*5);
      }
    }
    if((a.x+b.x)/2>-3921 && (a.z+b.z)/2>3784 && (a.z+b.z)/2<3791){
      const low=a.clone();low.y-=1.68;slopedRail(low,b,.075,0x535c54);
    }
  });
  const fenceGeo=new THREE.BufferGeometry();fenceGeo.setAttribute('position',new THREE.Float32BufferAttribute(fenceVertices,3));
  fenceGeo.setAttribute('uv',new THREE.Float32BufferAttribute(fenceUV,2));fenceGeo.computeVertexNormals();
  // The weave's mipmapped coverage blends (no hard cut-out): at road distance the mesh settles to an even translucent
  // grey instead of crawling in checkerboard waves (playtest round 1). It casts no shadow.
  weave.anisotropy=4;
  const fence=new THREE.Mesh(fenceGeo,new THREE.MeshStandardNodeMaterial({map:weave,transparent:true,depthWrite:false,forceSinglePass:true,side:THREE.DoubleSide,roughness:.9}));
  fence.name='Christmas Tree Point • utility fence and closed gate';scene.add(fence);
  // Keep the monuments beside the tread, clear of both summit arrivals.
  for(const [x,z] of [[-3989,3928],[-4021,4120]]){
    place(post,x,y(x,z)+.19,z,.94,.42,.94,0x8a7c6a,0,true);
    place(post,x,y(x,z)+.43,z,.60,.06,.60,0xb59761,0,true);
  }
  const outer=offsetLine(terrace,-3.6);
  // Individual car stops leave pedestrian gaps; keep them out of the
  // circulating aisle and the playable terrace. Front of each angled bay.
  for(const bay of bays){
    const [x,z]=bayPoint(bay,0,2.67),h=y(x,z);
    place(box,x,h+.08,z,1.56,.16,.22,0xe2c673,bay[2],true);
    place(box,x,h+.168,z,1.24,.018,.19,0xf4e9be,bay[2]);
  }
  // On Full the parapet continues down through the fill on its bank side.
  let prev;
  stations(outer,2.5,(x,z,angle,distance)=>{
    const h=y(x,z);
    place(post,x,h+.86,z,.095,.54,.095,0x45443d);
    if(prev){
      if(light)beam(prev,[x,z],.48,.63,.30,0x968777,true);
      else{
        const a=new THREE.Vector3(prev[0],y(...prev),prev[1]),b=new THREE.Vector3(x,h,z);
        const dx=b.x-a.x,dz=b.z-a.z,L=Math.hypot(dx,dz);
        const nx=dz/L,nz=-dx/L,upper=(a.y+b.y)/2+.63;
        const base=Math.min(a.y,b.y,y(x+nx,z+nz),y(a.x+nx,a.z+nz))-.65;
        place(box,(a.x+b.x)/2,(upper+base)/2,(a.z+b.z)/2,.48,upper-base,L+.02,
          distance%5===0?0x968777:0x9a8b79,Math.atan2(dx,dz),true);
      }
      beam(prev,[x,z],.56,.12,.65,0xb9ad98,true);
      beam(prev,[x,z],.08,.09,1.10,0x484841,true);
    }
    prev=[x,z];
  });
  const recess=offsetLine(terrace,-2.1);
  const telescopes=[recess[6],recess[11],recess[16]];
  if(!light) {
    // The reservoir is closed to the public; the dirt connector runs outside
    // its rim. Fit each curb section and fence post to the local DEM.
    let previous;
    stations(reservoir,2.9,(x,z)=>{
      const h=y(x,z);
      place(post,x,h+.87,z,.085,1.82,.085,0x616963,0,true);
      if(previous){
        beam(previous,[x,z],.43,.51,.20,0xa59f8f,true);
        for(const up of [.76,1.22,1.75])beam(previous,[x,z],.06,.065,up,0x717970,true);
      }
      previous=[x,z];
    });
    // Reflector posts on the outside halves of the two closed branches leave
    // a central opening for wheels. There is no motor traffic in the region.
    for(const line of lines.filter(l=>l.name.endsWith('east'))){
      const [x,z]=line.points[4],a=line.points[3],b=line.points[5],angle=Math.atan2(b[0]-a[0],b[1]-a[1]);
      const px=x+2.65*Math.cos(angle),pz=z-2.65*Math.sin(angle),h=y(px,pz);
      place(post,px,h+.55,pz,.19,1.15,.19,0xd8a82d,0,true);
      const end=[px+3.8*Math.sin(angle),pz+3.8*Math.cos(angle)];
      beam([px,pz],end,.14,.21,.87,0xe7ba3b,true);
      beam([px,pz],end,.09,.09,.48,0xc99c31,true);
      place(box,end[0],y(...end)+.7,end[1],.13,.56,.14,0xedc34a,angle,true);
    }
    // Retain the city's sedan and paint shader rather than making block cars.
    const occupied=[bays[0],bays[2],bays[5]],spec=city.BODY_SPECS.sedan,car=city.buildCarGeometry(spec);
    const colors=new Float32Array(occupied.length*3);
    car.setAttribute('paintColor',new THREE.InstancedBufferAttribute(colors,3));
    car.setAttribute('carState',new THREE.InstancedBufferAttribute(new Float32Array(occupied.length*4),4));
    const cars=new THREE.InstancedMesh(car,city.createLoftedCarMaterial(spec),occupied.length);
    occupied.forEach((bay,i)=>{
      const [x,z,heading]=bay;
      const ground=(u,v)=>y(...bayPoint(bay,u,v));
      const {wheelX,wheelZ}=spec;
      const a=ground(-wheelX,-wheelZ),b=ground(wheelX,-wheelZ),c=ground(-wheelX,wheelZ),d=ground(wheelX,wheelZ);
      const forward=new THREE.Vector3(Math.sin(heading),(c+d-a-b)/(4*wheelZ),Math.cos(heading)).normalize();
      const right=new THREE.Vector3(Math.cos(heading),(b+d-a-c)/(4*wheelX),-Math.sin(heading));
      const up=new THREE.Vector3().crossVectors(forward,right).normalize();
      right.crossVectors(up,forward);
      const matrix=new THREE.Matrix4().makeBasis(right,up,forward).setPosition(x,(a+b+c+d)/4,z);
      cars.setMatrixAt(i,matrix);new THREE.Color([0x546877,0xc4bfb2,0x734d43][i]).toArray(colors,i*3);
      city.RideGeometry.addMesh({geometry:car},'pavement',{matrix,tops:false,sides:{sliceHeight:.35,maxSlices:6},source:'Christmas Tree Point parked car'});
    });
    cars.name='Christmas Tree Point • parked sedans';cars.castShadow=cars.receiveShadow=true;scene.add(cars);
    const sx=-3970,sz=3847,sy=y(sx,sz);
    place(post,sx,sy+1.55,sz,.105,3.1,.105,0x565953,0,true);
    const plate=document.createElement('canvas');plate.width=512;plate.height=64;
    const ctx=plate.getContext('2d');ctx.fillStyle='#dbd6c7';ctx.fillRect(0,0,512,64);
    ctx.strokeStyle='#41443e';ctx.lineWidth=6;ctx.strokeRect(4,4,504,56);ctx.fillStyle='#343832';
    ctx.font='bold 37px sans-serif';ctx.textAlign='center';ctx.fillText('Christmas Tree Point',256,45);
    const label=new THREE.CanvasTexture(plate);label.colorSpace=THREE.SRGBColorSpace;
    const sign=new THREE.Mesh(new THREE.PlaneGeometry(1.65,.23),new THREE.MeshStandardNodeMaterial({map:label}));
    sign.position.set(sx,sy+2.95,sz+.065);sign.rotation.y=-.42;sign.name='Christmas Tree Point • street sign';scene.add(sign);
    const blade=plate.cloneNode();const ink=blade.getContext('2d');
    ink.fillStyle='#ded9ca';ink.fillRect(0,0,512,64);ink.font='bold 39px sans-serif';ink.textAlign='center';ink.fillStyle='#313a32';ink.fillText('Twin Peaks Blvd',256,45);
    const bladeMap=new THREE.CanvasTexture(blade);bladeMap.colorSpace=THREE.SRGBColorSpace;
    const second=new THREE.Mesh(sign.geometry,new THREE.MeshStandardNodeMaterial({map:bladeMap}));
    second.position.set(sx,sy+2.68,sz);second.rotation.y=1.15;scene.add(second);
    const stop=document.createElement('canvas');stop.width=stop.height=128;
    const inkStop=stop.getContext('2d');inkStop.fillStyle='#a7362b';inkStop.fillRect(0,0,128,128);
    inkStop.fillStyle='#fff5df';inkStop.font='bold 41px sans-serif';inkStop.textAlign='center';inkStop.fillText('STOP',64,78);
    const stopMap=new THREE.CanvasTexture(stop);stopMap.colorSpace=THREE.SRGBColorSpace;
    const stopSign=new THREE.Mesh(new THREE.CircleGeometry(.44,8,Math.PI/8),new THREE.MeshStandardNodeMaterial({map:stopMap}));
    stopSign.position.set(sx,sy+2.02,sz+.1);stopSign.rotation.y=-.42;scene.add(stopSign);
    const backing=new THREE.MeshStandardNodeMaterial({color:0x777b72,side:THREE.BackSide});
    for(const front of [sign,second,stopSign])front.add(new THREE.Mesh(front.geometry,backing));
    for(const [x,z] of telescopes){
      const h=y(x,z);
      place(post,x,h+.09,z,.56,.18,.56,0x5b635f,0,true);
      place(post,x,h+.72,z,.21,1.15,.21,0x526358,0,true);
      place(stone,x,h+1.43,z,.53,.41,.68,0xa8aca1,-.75,true);
      place(post,x+.13,h+1.52,z-.12,.23,.12,.23,0x41494a);
    }
    for(const [x,z] of [recess[4],recess[7],recess[13]]){
      const h=y(x,z),angle=-.38;
      for(const side of [-.77,.77])place(box,x+side*.93,h+.21,z+side*.37,.17,.42,.52,0x55584e,angle,true);
      place(box,x,h+.48,z,2.05,.13,.52,0x846843,angle,true);
      place(box,x-.10,h+.77,z+.26,2.05,.47,.13,0x977b55,angle,true);
    }
    for(const [x,z] of [recess[2],recess[18]])place(post,x,y(x,z)+.48,z,.69,.96,.69,0x536354,0,true);
  }
  for(const [x,z] of [recess[1],recess[8],recess[17]]){
    const h=y(x,z);
    place(post,x,h+2.35,z,.14,4.7,.14,0x626462,0,true);
    place(box,x,h+4.65,z+.55,.15,.17,1.18,0x555953);
    place(stone,x,h+4.61,z+1.16,.72,.40,1.14,0x555953);
    city.lampPools?.add(x,h,z+1.17,4);
    place(stone,x,h+4.44,z+1.17,.62,.21,.96,0xfff2d0,0,false,true);
  }
  if(!light) {
    // Vegetation is deliberately discontinuous; the two brows stay open.
    const verts=crown.attributes.position;
    for(let i=0;i<verts.count;i++){
      const x=verts.getX(i),z=verts.getZ(i),h=verts.getY(i);
      const twig=Math.sin(43*x+17*z)*Math.cos(31*z-19*h);
      verts.setXYZ(i,x*(1+.26*twig),h+(h>0?.36:.08)*twig,z*(1+.31*twig));
    }
    crown.computeVertexNormals();
    const westBank=lines.find(l=>l.name==='north west').points;
    const segments=lines.flatMap(l=>l.points.slice(1).map((b,i)=>[l.points[i],b,l.width/2+3]));
    for(let i=0;i<3850;i++){
      let x,z;
      if(i<2700){x=-4113+rng()*218;z=3859+rng()*357;}
      else{
        const j=1+Math.floor(rng()*(westBank.length-1)),a=westBank[j-1],b=westBank[j];
        const dx=b[0]-a[0],dz=b[1]-a[1],f=rng(),side=(rng()<.5?-1:1)*(5+rng()*13)/Math.hypot(dx,dz);
        x=a[0]+f*dx-side*dz;z=a[1]+f*dz+side*dx;
      }
      const h=y(x,z);
      if(h<230||Math.hypot(x+3992,z-3928)<11||Math.hypot(x+4024,z-4120)<11)continue;
      if(Math.sin(x*.058+z*.039)+Math.sin(z*.053-x*.061)<-.55)continue;
      if(segments.some(([a,b,r])=>{
        const dx=b[0]-a[0],dz=b[1]-a[1],t=Math.min(1,Math.max(0,((x-a[0])*dx+(z-a[1])*dz)/(dx*dx+dz*dz)));
        return (x-a[0]-t*dx)**2+(z-a[1]-t*dz)**2<r*r;
      }))continue;
      const slope=Math.hypot(y(x+1,z)-y(x-1,z),y(x,z+1)-y(x,z-1))/2;
      if(slope>.43&&rng()<.12){
        // Low exposed chert ribs: a faceted crown above a terrain-seated base.
        place(stone,x,h-.06,z,1.4+rng()*1.6,.64+rng()*.75,.8+rng(),0x967159,rng()*.4,true);
      }else{
        // Wind-pruned coastal scrub has a broken crown and a darker, woody
        // centre. Seat each lobe separately on steep slopes.
        const w=.6+rng()*1.35,angle=rng()*Math.PI,olive=rng()<.55;
        const ctx=map.image.getContext('2d');
        ctx.fillStyle='rgba(48,48,34,.38)';
        ctx.beginPath();ctx.ellipse(x,z,w*.69,w*.54,angle,0,Math.PI*2);ctx.fill();
        for(let lobe=0;lobe<4;lobe++){
          const a=angle+lobe*2.1,r=lobe===0?0:w*.37;
          const px=x+r*Math.cos(a),pz=z+r*Math.sin(a);
          const scale=w*(lobe===0?.95:.52+rng()*.28);
          place(crown,px,y(px,pz)+scale*.20,pz,scale,scale*(.62+rng()*.20),scale*(.49+rng()*.39),
            lobe===0?0x444b2e:olive?0x596137:0x6a6941,a);
        }
      }
    }
    for(const name of ['north west','south west']){
      const pts=offsetLine(lines.find(l=>l.name===name).points,4.7); let last;
      stations(pts,3.7,(x,z,a,d)=>{
        if(d<22||d>155){last=null;return;}
        const h=y(x,z);place(box,x,h+.35,z,.17,.83,.19,0x867962,a,true);
        if(last)beam(last,[x,z],.13,.19,.64,0x939694,true);
        last=[x,z];
      });
    }
  }
  let updateScrub;
  for(const {shape,material:mat,instances} of groups.values()){
    const mesh=new THREE.InstancedMesh(shape,mat,instances.length);mesh.name='Twin Peaks • park fixtures';
    for(let i=0;i<instances.length;i++){mesh.setMatrixAt(i,instances[i][0]);mesh.setColorAt(i,new THREE.Color(instances[i][1]));}
    mesh.receiveShadow=true;mesh.castShadow=true;mesh.computeBoundingSphere();scene.add(mesh);
    if(shape===crown){
      // Each bush is four crown lobes; the first is its broad central lobe.
      // Keep its yaw and footprint in the shadow silhouette, including the
      // surrounding smaller lobes. This separate draw belongs only to the sun.
      const hull=new THREE.IcosahedronGeometry(.5,0).scale(1.45,1.12,1.5);
      const proxy=new THREE.InstancedMesh(hull,mat,instances.length/4);
      for(let j=0;j<instances.length;j+=4)proxy.setMatrixAt(j/4,instances[j][0]);
      proxy.name='Twin Peaks • scrub shadow';proxy.layers.set(city.SHADOW_PROXY_LAYER??3);
      proxy.castShadow=true;proxy.computeBoundingSphere();scene.add(proxy);
      mesh.castShadow=false;
      updateScrub=scrubEyeView(mesh);
    }
  }
  return updateScrub;
}

function scrubEyeView(mesh){
  const count=mesh.count;
  const matrices=mesh.instanceMatrix.array.slice(),colors=mesh.instanceColor.array.slice();
  const ids=Uint32Array.from({length:count},(_,i)=>i);
  const sphere=mesh.geometry.boundingSphere, spheres=new Float32Array(count*4);
  const transform=new THREE.Matrix4(),bound=new THREE.Sphere();
  for(let i=0;i<count;i++){
    bound.copy(sphere).applyMatrix4(transform.fromArray(matrices,i*16));
    bound.center.toArray(spheres,i*4);spheres[i*4+3]=bound.radius+4;
  }
  const clip=new THREE.Matrix4(),previous=new THREE.Matrix4(),volume=new THREE.Frustum();
  return camera=>{
    clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    if(previous.equals(clip))return;
    previous.copy(clip);volume.setFromProjectionMatrix(clip,camera.coordinateSystem,camera.reversedDepth);
    let n=0,changed=false;
    for(let i=0;i<count;i++){
      bound.center.fromArray(spheres,i*4);bound.radius=spheres[i*4+3];
      if(!volume.intersectsSphere(bound))continue;
      if(ids[n]!==i){
        for(let j=0;j<16;j++)mesh.instanceMatrix.array[n*16+j]=matrices[i*16+j];
        for(let j=0;j<3;j++)mesh.instanceColor.array[n*3+j]=colors[i*3+j];
        ids[n]=i;changed=true;
      }
      n++;
    }
    mesh.count=n;
    if(changed){mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor.needsUpdate=true;}
  };
}

export function buildTwinPeaks(scene,city,light) {
  const data=light?city.DATA.lightTerrain:city.DATA.fullRegion;
  if(!data||(!light&&!city.regionEnabled))return;
  const {field,lines}=buildPeakField(data.city,data.twinPeaks);
  if(light)city.Terrain.patches.unshift(field);
  const before=new Set(scene.children);
  const map=siteMap(field,lines,data,light);
  const updateGround=ground(scene,field,map,light);
  if(!light)roadPaint(scene,city,field,lines);else lightStriping(scene,field,lines);
  const updateScrub=dress(scene,city,field,lines,light,map);
  // Phone memory: every ordinary mesh added here is construction-static (the ground's LOD is a draw range over
  // one fixed index); main's residency owner releases the CPU copies after upload. Instanced scrub is not flagged.
  for(const root of scene.children)if(!before.has(root))markStaticGeometry(root);
  const previous=scene.onBeforeRender;
  scene.onBeforeRender=function(renderer,world,camera,target){
    previous.call(this,renderer,world,camera,target);
    if(!camera.isPerspectiveCamera||camera.isArrayCamera||renderer._precompilationState!=null||
      world.overrideMaterial?.isShadowPassMaterial)return;
    updateGround(camera);updateScrub?.(camera);
  };
}
