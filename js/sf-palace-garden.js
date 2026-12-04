// Palace of Fine Arts grounds. USGS B23, DataSF park 111 and SF16 footprints;
// see provenance/landmarks/palace-of-fine-arts.md for the fitted walks.
import * as T from 'three/webgpu';
import {markStaticGeometry} from './geometry-residency.js';
import {attribute, cameraPosition, positionWorld, smoothstep, sin, texture, time, vec2, vec3, mix} from 'three/tsl';
import {lightHeight,LIGHT_GROUND_GREEN} from './sf-light-terrain.js';

const waterY=1.82, x0=-4208,z0=-1784,x1=-3920,z1=-1384;
// Walk on the outside of the surveyed water contour, bypassing the wooded islands.
const outline=[[-4036,-1719],[-4016,-1716],[-3996,-1703],[-3982,-1676],[-3984,-1652],[-3971,-1628],[-3965,-1586],[-3976,-1574],[-3969,-1562],[-3957,-1546],[-3957,-1538],[-3963,-1530],[-3957,-1515],[-3967,-1491],[-3972,-1477],[-3980,-1464],[-4005,-1463],[-4028,-1486],[-4033,-1510],[-4044,-1513],[-4066,-1512],[-4081,-1521],[-4093,-1532],[-4080,-1545],[-4057,-1545],[-4048,-1550],[-4043,-1564],[-4039,-1586],[-4051,-1602],[-4069,-1612],[-4090,-1604],[-4104,-1611],[-4106,-1624],[-4091,-1644],[-4082,-1650],[-4057,-1652],[-4055,-1661],[-4050,-1684],[-4056,-1701]];
function rounded(points,closed){
  let line=points;
  for(let j=0;j<2;j++){
    const next=closed?[]:[line[0]];
    for(let i=0;i<line.length-(closed?0:1);i++){
      const a=line[i],b=line[(i+1)%line.length];
      for(const t of [.25,.75])next.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);
    }
    if(!closed)next.push(line.at(-1));line=next;
  }
  if(closed)line.push(line[0]);return line;
}
export const lagoonWalk=rounded(outline,true);
// The approach from Marina crosses Palace Drive on street-owned pavement.
// Both park gates are west of Lyon: the block to its east contains houses.
const northWalk=[[-4082,-1704],[-4075,-1694],[-4064,-1692],[-4053,-1693],[-4047,-1703],[-4036,-1717]];
const entries=[
  [[-4088.78,-1728.15],[-4085.99,-1723.06],[-4084,-1712],...northWalk],
  [[-4075.21,-1711.99],[-4080.96,-1711.27],...northWalk],
  [[-3952.15,-1563.05],[-3958,-1562.14],[-3963,-1551]],
];
const perimeter=[[-4082,-1731],[-4072,-1695],[-4057,-1690],[-4049,-1703],[-4047,-1719],[-4013,-1722],[-3977,-1713],[-3936,-1460],[-4026,-1445],[-4076,-1444],[-4110,-1460],[-4140,-1490],[-4164,-1526],[-4176,-1563],[-4177,-1602],[-4170,-1635],[-4160,-1658],[-4139,-1690],[-4112,-1714]];
const island=[-4005,-1628];
function inside(poly,x,z){let hit=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){
  const a=poly[i],b=poly[j];if((a[1]>z)!==(b[1]>z)&&x<(b[0]-a[0])*(z-a[1])/(b[1]-a[1])+a[0])hit=!hit;
}return hit;}
function nearest(p,x,z){let min=Infinity,point=p[0];for(let i=1;i<p.length;i++){
  const a=p[i-1],b=p[i],dx=b[0]-a[0],dz=b[1]-a[1],s=dx*dx+dz*dz;
  const u=s?Math.max(0,Math.min(1,((x-a[0])*dx+(z-a[1])*dz)/s)):0;
  const px=a[0]+u*dx,pz=a[1]+u*dz,d=(x-px)**2+(z-pz)**2;
  if(d<min){min=d;point=[px,pz];}
}return {distance:Math.sqrt(min),point};}
function arms(city){return city.palacePlan.arms.map((line,i)=>{
  const world=line.map(([x,z])=>[x-4080,z-1575.8]);
  const last=world.at(-1);return [...world,[last[0]+4,last[1]+(i?25:-25)]];
});}
const links=[
  [[-4108,-1544],[-4111,-1550],[-4107,-1553],[-4095,-1556],[-4080,-1576],[-4052,-1581],[-4041,-1585]],
  [[-4116,-1602],[-4117,-1595],[-4111,-1594],[-4101,-1590],[-4080,-1576],[-4056,-1561],[-4044,-1563]],
  [[-4037,-1478.8],[-4035,-1479],[-4025,-1480]],
  [[-4060,-1684.8],[-4062,-1698],[-4054,-1712],[-4036,-1717]],
];
export function palacePaths(city){return [[lagoonWalk,3.8],...entries.map(p=>[rounded(p,false),4.5]),...arms(city).map(p=>[p,5]),...links.map(p=>[p,4.4])];}
export function palaceField(land,measured,paths){
  const step=measured?2:4,nx=(x1-x0)/step+1,nz=(z1-z0)/step+1;
  const field={x0,z0,step,nx,nz,rect:true,palace:true,h:measured??new Float32Array(nx*nz)};
  // Outside the garden the regional triangle is the houses' contact plane.
  // Walk shoulders include an entire cell diagonal so even the outermost
  // painted triangles interpolate only vertices on the graded shelf.
  const shelf=z=>3.11+.0015*(z+1575);
  const entrances=entries.map(([[x,z]])=>({x,z,rise:lightHeight(land,x,z)-shelf(z)}));
  const boundary=[...perimeter,perimeter[0]];
  for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){
    const k=i+j*nx,x=x0+i*step,z=z0+j*step,regional=lightHeight(land,x,z);
    let y=measured?measured[k]:regional;
    if(!measured && inside(outline,x,z)){
      const d=nearest(lagoonWalk,x,z).distance;
      y=Math.min(y,3.08-Math.min(1,Math.max(0,(d-1.5)/5.5))*1.44);
    }
    const apron=Math.hypot(x+4081.4,z+1575.7)<31;
    const garden=inside(perimeter,x,z);
    if(!garden)y=regional;
    else if(measured){const t=Math.min(1,nearest(boundary,x,z).distance/6);y=regional+(y-regional)*t;}
    let verge=apron?0:Infinity;
    for(const [line,width] of paths)verge=Math.min(verge,nearest(line,x,z).distance-width/2-.3);
    const blend=Math.max(0,Math.min(1,(verge-step*Math.SQRT2)/4));
    // A broad ramp into each street keeps the mouth at the existing ground.
    let rise=0;
    for(const mouth of entrances){
      const t=Math.max(0,1-Math.max(0,Math.hypot(x-mouth.x,z-mouth.z)-6)/62);
      rise=Math.max(rise,mouth.rise*t*t*(3-2*t));
    }
    const grade=shelf(z)+rise;
    y=grade+(y-grade)*blend*blend*(3-2*blend);
    const r=Math.hypot((x-island[0])/5.8,(z-island[1])/10.3);
    if(r<1)y=Math.max(y,1.63+1.08*(1-r*r));
    const collar=Math.min(i,nx-1-i,nz-1-j,j*2)*step/8;
    field.h[k]=regional+(y-regional)*Math.min(1,collar);
  }
  const wet=(x,z,y)=>x>-4112&&x<-3950&&z>-1725&&z<-1456&&y<=waterY;
  field.waterLevelAt=(x,z,y)=>wet(x,z,y)?waterY:null;
  field.bankAt=(x,z)=>nearest(lagoonWalk,x,z).point;
  return field;
}
function gardenGround(scene,city,field,paths,light){
  const resolution=light?.75:2,canvas=document.createElement('canvas');
  canvas.width=(x1-x0)*resolution;canvas.height=(z1-z0)*resolution;
  const ctx=canvas.getContext('2d');ctx.setTransform(resolution,0,0,resolution,-x0*resolution,-z0*resolution);
  const data=city.DATA.fullRegion,mask=data?.manifest.mask;
  // Lawn is left transparent and drawn with the ground beside it: the regional park
  // lawn (parkLawnAlbedo) on Full, the phone world's terrain green on Light. The other
  // classes keep the regional ground's own colours (region.js).
  const colors=[data?.streets?'#686b69':'#777366',data?.streets?'#33363a':'#454950',null,'#b9ad83','#77746c','#3e593f','#768267','#7b7972','#536b70'];
  for(let z=z0;z<z1;z+=4)for(let x=x0;x<x1;x+=4){
    const idx=data?data.mask[Math.floor((z-mask.originZ)/4)*mask.w+Math.floor((x-mask.originX)/4)]:2;
    if(idx===2)continue;
    ctx.fillStyle=colors[idx]??colors[0];ctx.fillRect(x,z,4,4);
  }
  function line(p){ctx.beginPath();ctx.moveTo(...p[0]);for(const q of p.slice(1))ctx.lineTo(...q);}
  line(perimeter);ctx.closePath();ctx.globalCompositeOperation='destination-out';ctx.fill();ctx.globalCompositeOperation='source-over';
  ctx.save();ctx.clip();let seed=46291;
  const rand=()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296;};
  for(let i=0;i<(light?1200:18000);i++){
    const x=x0+rand()*(x1-x0),z=z0+rand()*(z1-z0);
    ctx.fillStyle=rand()<.6?'rgba(46,68,34,.09)':'rgba(234,211,146,.10)';ctx.beginPath();ctx.ellipse(x,z,.5+rand()*3,.4+rand(),.3,0,Math.PI*2);ctx.fill();
  }ctx.restore();
  ctx.lineJoin='round';ctx.lineCap='round';
  for(const [p,w] of paths){line(p);ctx.strokeStyle='#817761';ctx.lineWidth=w+.55;ctx.stroke();ctx.strokeStyle='#968974';ctx.lineWidth=w;ctx.stroke();}
  ctx.beginPath();ctx.arc(-4081.4,-1575.7,30.5,0,Math.PI*2);ctx.fillStyle='#cabea7';ctx.fill();
  for(const r of [12,23,28]){ctx.beginPath();ctx.arc(-4081.4,-1575.7,r,0,Math.PI*2);ctx.strokeStyle='#b3a284';ctx.lineWidth=.3;ctx.stroke();}
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  // Premultiplied, so that filtering and mipmaps blend path edges over the lawn correctly.
  map.premultiplyAlpha=true;
  const {nx,nz,step,h}=field,pos=new Float32Array(nx*nz*3),uv=new Float32Array(nx*nz*2),indices=[];
  for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){
    const k=j*nx+i;pos.set([x0+i*step,h[k],z0+j*step],k*3);uv.set([i/(nx-1),1-j/(nz-1)],k*2);
    if(i<nx-1&&j<nz-1)indices.push(k,k+nx,k+1,k+1,k+nx,k+nx+1);
  }
  const geo=new T.BufferGeometry();geo.setAttribute('position',new T.BufferAttribute(pos,3));geo.setAttribute('uv',new T.BufferAttribute(uv,2));geo.setIndex(indices);geo.computeVertexNormals();
  const paint=texture(map),groundMaterial=new T.MeshStandardNodeMaterial({roughness:.97});
  const lawn=light?vec3(...new T.Color(LIGHT_GROUND_GREEN).toArray()):city.parkLawnAlbedo();
  groundMaterial.colorNode=lawn.mul(paint.a.oneMinus()).add(paint.rgb);
  const mesh=new T.Mesh(geo,groundMaterial);mesh.name='Palace • grounds and walks';mesh.receiveShadow=true;scene.add(mesh);
  // The regional terrain has a cut-out here. Fill it in the distant view too,
  // reusing the near map and heights with a sparse index at 16 m spacing.
  const coarse=new T.BufferGeometry();
  for(const [key,attr] of Object.entries(geo.attributes))coarse.setAttribute(key,attr);
  const farIndices=[],stride=16/step;
  for(let j=0;j<nz-1;j+=stride)for(let i=0;i<nx-1;i+=stride){
    const a=j*nx+i,b=j*nx+Math.min(nx-1,i+stride),c=Math.min(nz-1,j+stride)*nx+i,d=c+b-a;
    farIndices.push(a,c,b,b,c,d);
  }
  coarse.setIndex(farIndices);
  const far=new T.Mesh(coarse,mesh.material);far.name='Palace • distant grounds';scene.add(far);
  city.palaceDetail.far.push(far);
  // An eight-bit surface label is enough for the contact query; never scan all paths each simulation tick.
  const cols=x1-x0,rows=z1-z0,labels=new Uint8Array(Math.ceil(cols*rows/8));
  const maskCanvas=document.createElement('canvas');maskCanvas.width=cols;maskCanvas.height=rows;const g=maskCanvas.getContext('2d');g.translate(-x0,-z0);g.lineCap='round';g.lineJoin='round';g.strokeStyle='white';
  for(const [p,width] of paths){g.beginPath();g.moveTo(...p[0]);for(const q of p.slice(1))g.lineTo(...q);g.lineWidth=width;g.stroke();}
  g.beginPath();g.arc(-4081.4,-1575.7,30.5,0,Math.PI*2);g.fill();const pixels=g.getImageData(0,0,cols,rows).data;
  for(let k=0;k<cols*rows;k++)if(pixels[4*k+3]>=128)labels[k>>3]|=1<<(k%8);
  field.surfaceAt=(x,z)=>{const k=Math.floor(x-x0)+cols*Math.floor(z-z0);return labels[k>>3]&(1<<(k%8))?'pavement':inside(perimeter,x,z)?'grass':null;};
}
// A projection of the west bank, sampled at the reflected ray intersection.
// Its openings show the sky through the same arch and lively ripples break the amber columns at night.
function reflectionMap(city){
  const c=document.createElement('canvas');c.width=1024;c.height=256;const g=c.getContext('2d');
  g.setTransform(4,0,0,-4,512,256);const rect=(z,y,w,h,col)=>{g.fillStyle=col;g.fillRect(z-w/2,y,w,h);};
  for(const arm of city.palacePlan.arms){const first=arm[0][1],last=arm.at(-1)[1];for(let z=Math.min(first,last);z<Math.max(first,last);z+=6)rect(z+1.8,15.3,3.6,.8,'#8a735f');
    for(const [,z] of arm){rect(z,1.3,2.2,14,'#b89774');rect(z,15,2.9,1.7,'#dfc396');}}
  g.fillStyle='#d4b287';g.beginPath();g.ellipse(0,40,24,9,0,0,Math.PI,false);g.fill();
  rect(0,30.5,49,10.8,'#c1a07c');rect(0,39.6,49.8,1.4,'#d5b58e');
  for(const z of [-19,-.5,18]){rect(z,1.3,5,30,'#c6a076');rect(z,2,1.8,27,'#e1be8a');}
  for(const z of [-10,9]){g.strokeStyle='#ddba8b';g.lineWidth=2.5;g.beginPath();g.arc(z,22,7.7,0,Math.PI);g.stroke();}
  const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;return t;
}
function water(scene,city,heightAt){
  const mat=new T.MeshBasicNodeMaterial();
  const V=cameraPosition.sub(positionWorld),t=positionWorld.x.add(4081.4).div(V.x.max(.01));
  const ripple=sin(positionWorld.z.mul(.48).add(positionWorld.x.mul(2.1)).add(time.mul(.72))).mul(.18)
    .add(sin(positionWorld.x.mul(3.7).sub(time.mul(.5))).mul(.12));
  // A ripple's angular deflection spreads the reflected pier more as the
  // ray's intersection moves away from its foot on the west bank.
  const spread=smoothstep(0,18,V.y.mul(t)).mul(11).add(2);
  const zz=positionWorld.z.add(1575.7).sub(V.z.mul(t)).add(ripple.mul(spread)),yy=V.y.mul(t).add(1.82).add(ripple.mul(.65));
  const reflected=texture(reflectionMap(city),vec2(zz.div(256).add(.5),yy.div(64)));
  const mask=reflected.a.mul(smoothstep(.32,.8,V.normalize().x)).mul(smoothstep(0,.06,t)).mul(.86);
  const night=smoothstep(.48,1.32,city.cityUniforms.uInteriorGlow);
  const deep=smoothstep(0,.17,attribute('basinDepth','float'));
  const body=mix(vec3(.019,.035,.028),vec3(.047,.077,.051),deep);
  const grazing=smoothstep(.15,.98,V.normalize().y.oneMinus());
  const sky=city.cityUniforms.uSkyTopColor.mul(vec3(.17,.22,.12)).mul(grazing).mul(deep.mul(.65).add(.35));
  const surface=body.mul(night.mul(.92).oneMinus()).add(sky.mul(ripple.mul(.12).add(1)));
  const glint=smoothstep(-.19,.21,ripple);
  const wash=reflected.rgb.mul(vec3(1,.49,.16)).mul(mask).mul(night).mul(glint.mul(.45).add(.06)).mul(smoothstep(3,36,yy).oneMinus().mul(.72).add(.28));
  mat.colorNode=mix(surface,reflected.rgb.mul(vec3(.36,.29,.23)),mask.mul(.4).mul(night.oneMinus())).add(wash);
  // Flat water intersects the triangulated banks. Submerged terrain is never a ride surface.
  const geo=new T.PlaneGeometry(162,269,27,45);geo.rotateX(-Math.PI/2);
  const pos=geo.attributes.position,depth=new Float32Array(pos.count);
  for(let i=0;i<depth.length;i++)depth[i]=Math.max(0,waterY-heightAt(-4031+pos.getX(i),-1590.5+pos.getZ(i)));
  geo.setAttribute('basinDepth',new T.BufferAttribute(depth,1));
  const mesh=new T.Mesh(geo,mat);mesh.position.set(-4031,waterY,-1590.5);mesh.name='Palace • lagoon';scene.add(mesh);
}
function plantAndFurnish(scene,city,heightAt,paths,light){
  const cube=new T.BoxGeometry(), crown=new T.IcosahedronGeometry(1,light?0:1);
  const leaves=new T.IcosahedronGeometry(1,light?1:2);
  const positions=leaves.getAttribute('position'),colors=[];
  for(let i=0;i<positions.count;i++){
    const x=positions.getX(i),y=positions.getY(i),z=positions.getZ(i);
    const tuft=Math.sin(6*x+3*z)*Math.sin(8*z-5*y)*Math.cos(5*x+y);
    const r=1+.20*tuft, shade=.72+.22*y+.10*tuft;
    positions.setXYZ(i,x*r,y*r,z*r);
    colors.push(shade*.98,shade,shade*.93);
  }
  leaves.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  leaves.computeVertexNormals();
  const groups=new Map(), pose=new T.Object3D();
  function part(shape,x,y,z,w,h,d,color,yaw=0,solid=false){
    pose.position.set(x,y,z);pose.scale.set(w,h,d);pose.rotation.set(0,yaw,0);pose.updateMatrix();
    if(!groups.has(shape))groups.set(shape,[]);
    groups.get(shape).push([pose.matrix.clone(),color]);
    if(solid)city.RideGeometry.addBox({x,y,z},{x:w/2,y:h/2,z:d/2},yaw,{source:'Palace garden',top:true});
  }
  const margin=(x,z)=>Math.min(...paths.map(([line,width])=>nearest(line,x,z).distance-width/2));
  // The mature groups frame the dome from the east lawn (study 101). Leave
  // breaks between the crowns and keep all trunks off the circulating walks.
  // Heights in metres; final index selects the shared regional elm, ficus or conifer.
  // The east-bank tree before the rotunda is a plane: an elm's crown starts above the
  // lagoon view's frame and left only a bare trunk and forks in it.
  const trees=[[-3977,-1584,11,0],[-3980,-1570,13,3],[-3957,-1607,17,2],
    [-3971,-1654,16,5],[-3998,-1694,14,2],[-4033,-1713,18,3],[-4046,-1696,14,5],
    [-3953,-1505,15,3],[-3950,-1550,13,2],
    [-4056,-1553,13,3],[-4055,-1598,15,2],[-4085,-1614,14,5],
    [-4006,-1633,12,2],[-4003,-1625,10,3],[-4006,-1624,14,5]];
  const regional=[],species=[];
  for(const [x,z,h,s] of trees){
    const y=heightAt(x,z);if(y<=waterY||margin(x,z)<1.6||Math.hypot(x+4081,z+1576)<32)continue;
    if(!light&&city.DATA.fullRegion?.trees){regional.push(x,y,z,h);species.push(s);continue;}
    const r=h/1.63;
    part(cube,x,y+r*.42-.12,z,.65,r*.84+.25,.65,0x615447,.3,true);
    for(let j=0;j<(light?9:19);j++){
      const t=j*2.4+x,reach=r*Math.sqrt(j/(light?9:19))*.85;
      const dx=reach*Math.cos(t),dz=reach*Math.sin(t),spread=r*(.38+.09*Math.cos(j*4.1));
      const cy=y+r*1.25-reach*.33+r*.13*Math.sin(j*1.7);
      part(leaves,x+dx,cy,z+dz,spread*1.3,spread,spread*1.15,
        [0x486343,0x556d43,0x455f45,0x627b4b][j%4],t);
    }
  }
  if(regional.length){
    // Append garden trees after the inventory split. The regional near pool
    // supplies open leaf cards and branches, and owns the matching trunks.
    const data=city.DATA.fullRegion,old=data.trees;
    const size=old.length+regional.length;
    const grown=old.byteOffset+size*4<=old.buffer.byteLength?new Float32Array(old.buffer,old.byteOffset,size):new Float32Array(size);
    if(grown.buffer!==old.buffer)grown.set(old);
    grown.set(regional,old.length);data.trees=grown;
    data.palacePlanting={first:old.length/4,species};
  }
  const reed=new T.ConeGeometry(1,1,3);
  // Mixed evergreen and rush groups along the water, below the arcade views.
  for(let j=0;j<lagoonWalk.length-1;j++){
    const [x,z]=lagoonWalk[j],q=lagoonWalk[j+1];
    const len=Math.hypot(q[0]-x,q[1]-z);
    if(!len)continue;
    const offset=3.5+(1+Math.sin(j*2.6))*.85;
    const px=x-(q[1]-z)/len*offset,pz=z+(q[0]-x)/len*offset,y=heightAt(px,pz);
    if(y<waterY-.15||margin(px,pz)<1.1||j%13<3)continue;
    const h=.6+.55*(1+Math.sin(j*1.8));
    for(let k=0;k<5+(j%4);k++){
      const t=j*2.4+k*2.1,r=.18*k,rx=px+Math.cos(t)*r,rz=pz+Math.sin(t)*r;
      const base=heightAt(rx,rz),size=h*(.32+.21*(1+Math.sin(t*2)));
      if(margin(rx,rz)>=1+size*.14)
        part(reed,rx,base+size*.48,rz,size*.14,size,size*.12,[0x626e3d,0x85844b,0x677e50][k%3],t);
    }
    if(j%3===0&&margin(px,pz)>1+h*.9)
      part(leaves,px,y+.17*h,pz,.75*h,h*.45,.52*h,0x4d694a,j);
  }
  for(let i=4;i<lagoonWalk.length-1;i+=9){
    const [a,b]=lagoonWalk.slice(i,i+2),angle=Math.atan2(b[1]-a[1],b[0]-a[0]);
    const dx=Math.sin(angle),dz=-Math.cos(angle),x=a[0]+dx*3.35,z=a[1]+dz*3.35;
    const y=heightAt(x,z);
    if(margin(x,z)<1.18||y<waterY+.45)continue;
    if(i%2){
      if(!light)city.lampPools?.add(x,y,z,3.4,0xffcf96,heightAt(x+.5,z)-heightAt(x-.5,z),heightAt(x,z+.5)-heightAt(x,z-.5));
      part(cube,x,y+.63,z,.19,1.3,.19,0x474d41,-angle,true);
      part(crown,x,y+1.33,z,.17,.21,.17,0xf2d09a);
    }else{
      part(cube,x,y+.46,z,1.8,.12,.58,0x88684e,-angle,true);
      part(cube,x+dx*.24,y+.73,z+dz*.24,1.8,.43,.10,0x957457,-angle,true);
      for(const end of [-.62,.62]){
        const px=x+Math.cos(angle)*end,pz=z+Math.sin(angle)*end,base=heightAt(px,pz)-.06;
        part(cube,px,(base+y+.40)/2,pz,.16,y+.4-base,.43,0x52584f,-angle,true);
      }
    }
  }
  const mat=new T.MeshStandardNodeMaterial({roughness:.94}),foliage=new T.MeshStandardNodeMaterial({roughness:1,vertexColors:true});
  for(const [shape,list] of groups){
    const mesh=new T.InstancedMesh(shape,shape===leaves?foliage:mat,list.length);
    list.forEach(([matrix,color],i)=>{mesh.setMatrixAt(i,matrix);mesh.setColorAt(i,new T.Color(color));});
    mesh.name='Palace • bank planting and furniture';mesh.castShadow=true;mesh.receiveShadow=true;scene.add(mesh);
  }
}
export function buildPalaceGarden(scene,city,light){
  const data=light?city.DATA.lightTerrain:city.DATA.fullRegion;if(!data||(!light&&!city.regionEnabled))return;
  const paths=palacePaths(city),field=palaceField(data.city,data.palace,paths);
  city.Terrain.patches.unshift(field);const grid={x0,z0,step:field.step,w:field.nx,h:field.nz,heights:field.h};
  const heightAt=(x,z)=>lightHeight(grid,x,z);
  if(data.trees){
    // Remove old region trees only inside the planted grounds, before both
    // drawing pools and trunk contact are made. Keep the inventory/park split.
    const trees=data.trees, inventory=data.manifest.trees.counts.inventory;
    let write=0,removedInventory=0;
    for(let k=0;k<trees.length;k+=4){
      const x=trees[k],z=trees[k+2];
      if(x>x0&&x<x1&&z>z0&&z<z1&&(inside(perimeter,x,z)||
        entries.some(line=>nearest(line,x,z).distance<3.5))){
        if(k/4<inventory)removedInventory++;
      }else{
        if(write!==k)trees.copyWithin(write,k,k+4);
        write+=4;
      }
    }
    data.trees=trees.subarray(0,write);
    data.manifest.trees.counts.inventory-=removedInventory;
  }
  if(data.streets?.registry){
    // The three approaches leave the main garden polygon. Own their strips
    // through to a square mouth across the walk, without masking the street.
    const polygons=[perimeter],ends=[];
    for(const entry of entries){
      const line=rounded(entry,false),width=4.5;
      const [[x,z],[nx,nz]]=line;
      ends.push({x,z,width,heading:Math.atan2(x-nx,z-nz),joinsStreet:true});
      const left=[],right=[];
      for(let i=0;i<line.length;i++){
        const a=line[Math.max(0,i-1)],b=line[Math.min(line.length-1,i+1)];
        const scale=width/(2*Math.hypot(b[0]-a[0],b[1]-a[1]));
        const dx=(b[1]-a[1])*scale,dz=(a[0]-b[0])*scale;
        left.push([line[i][0]+dx,line[i][1]+dz]);
        right.push([line[i][0]-dx,line[i][1]-dz]);
      }
      polygons.push([...left,...right.reverse()]);
    }
    data.streets.registry.registerStreetSite({id:'palace-garden',polygons,heightAt,ends});
    data.streets.registry.registerStreetGround({id:'palace-dem',x0,z0,x1,z1,step:field.step,heightAt});
  }
  city.palaceDetail={near:[],far:[]};
  const first=scene.children.length;
  gardenGround(scene,city,field,paths,light);
  water(scene,city,heightAt);
  plantAndFurnish(scene,city,heightAt,paths,light);
  for(const mesh of scene.children.slice(first)){
    if(!city.palaceDetail.far.includes(mesh)&&mesh.name!=='Palace • lagoon')city.palaceDetail.near.push(mesh);
    markStaticGeometry(mesh); // phone memory: construction-static, CPU copy released after upload (instanced skipped)
  }
}
