// SF Spin-off: EUC Thrills — © 2026 VibezZzCoder, MIT.
import * as T from 'three/webgpu';
import {color, float, mix, positionWorld, sin, smoothstep, texture, vec2} from 'three/tsl';
import {installPresidioShelf, drawPresidioShelf} from './sf-presidio-ground.js';
import {buildCrossings,measureWalk} from './sf-presidio-crossings.js';
import {buildDistant,buildHangars,buildTorpedoWharf,buildWarmingHut,dressWarmingHut,presidioShoreOrdinals} from './sf-presidio-buildings.js';
import {buildPostApproach,postWalks} from './sf-presidio-approach.js';
import {keepClearPolygons,KEEP_CLEAR_Y} from './sf-presidio-keepclear.js';
import {buildMainPost} from './sf-presidio-post.js';
import {paradeLawn,barracks,BARRACKS_YAW} from './sf-presidio-paths.js';
import {createCells,presidioMaterial,SHRUB} from './sf-presidio-kit.js';
import {drawPromenade,furnishPromenade,buildDuneFence,buildMarshBanks,sign} from './sf-presidio-shore.js';
import {lightHeight} from './sf-light-terrain.js';

// DataSF bikeways, GOLDEN GATE PROMENADE TRAIL, rounded stations west to east.
export const crissyWalk = [
  [-6141.042,-2222.497],[-6138.992,-2227.058],[-6113,-2225],[-6099,-2222],[-6053,-2203],[-6035,-2189],
  [-5990,-2148],[-5952,-2111],[-5932,-2086],[-5916,-2059],[-5898,-2022],
  [-5874,-1963],[-5861,-1941],[-5840,-1918],[-5807,-1887],[-5716,-1815],
  [-5695,-1801],[-5672,-1794],[-5584,-1772],[-5542,-1765],[-5500,-1761],
  [-5458,-1761],[-5416,-1763],[-5283,-1772],[-5234,-1773],[-5186,-1773],
  [-5129,-1780],[-5014,-1801],[-4865,-1826],[-4694,-1851],[-4559,-1872],
  [-4530,-1878],[-4494,-1893],[-4468,-1904],[-4440,-1910],[-4261,-1938],
  [-4192,-1950],[-4174,-1955],[-4157,-1963],[-4133,-1971],[-4109,-1977],
  [-4073,-1981],[-4053.252,-1977.963],[-4051.563,-1973.257]
];
// Reclaimed landing field inside the bend of the promenade, before the
// marsh. Leave the southern edge and all apron buildings on Mason alone.
const airfield = [[-5820,-1881],[-5705,-1794],[-5583,-1762],[-5478,-1753],
  [-5211,-1765],[-4975,-1800],[-5000,-1710],[-5540,-1678],[-5735,-1690],[-5790,-1755]];

function registerWalk(registry,heightAt) {
  if(!registry)return;
  const sections=crissyWalk.map(([x,z],i)=>{
    const a=crissyWalk[Math.max(0,i-1)],b=crissyWalk[Math.min(crissyWalk.length-1,i+1)];
    const dx=b[0]-a[0],dz=b[1]-a[1],scale=3/Math.hypot(dx,dz);
    return [[x-dz*scale,z+dx*scale],[x+dz*scale,z-dx*scale]];
  });
  const polygons=sections.slice(1).map(([a,b],i)=>[...sections[i],b,a]);
  // The two terminal panels butt against raised, public sidewalk tops. A
  // street end would resample the entire tile and lower its driveway lip.
  registry.registerStreetSite({id:'crissy-field-promenade',polygons:polygons.slice(2,-2),heightAt});
}
// Three pockets on the slopes behind Montgomery and Lincoln. Each centre
// clears the survey's building envelope by 4 m and public sidewalks by 5 m.
const slopePlanting=[
  [-5118,-1356],[-5125,-1342],[-5171,-1368],[-5115,-1369],[-5130,-1335],[-5132,-1349],[-5167,-1374],
  [-5121,-1294],[-5115,-1281],[-5154,-1300],[-5185,-1276],[-5123,-1273],[-5120,-1287],
  [-5033,-1509],[-4985,-1502],[-5046,-1482],[-5047,-1495],[-5052,-1487],[-4992,-1503],[-5012,-1482],[-5005,-1492]
].map(([x,z],i)=>({x,z,height:10+(i*3)%7,species:0,seed:(i*67+138)%256,center:[-5080,-1390]}));
const replaced = new Set([81826,81830,81831,81833,81834,81835,81836,81837,81838]);
export const presidioReplacesHouse = building => replaced.has(building.sourceOrdinal)||presidioShoreOrdinals.has(building.sourceOrdinal);

function promenadeBank(x,z){
  if(x < -6240 || x > -3990 || z < -2380 || z > -1750)return null;
  let nearest=null,best=145;
  for(let i=1;i<crissyWalk.length;i++){
    const [ax,az]=crissyWalk[i-1],[bx,bz]=crissyWalk[i],dx=bx-ax,dz=bz-az;
    const t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz)));
    const px=ax+t*dx,pz=az+t*dz,distance=Math.hypot(x-px,z-pz);
    if(distance<best){
      best=distance;nearest={x:px,z:pz,headingY:Math.atan2(dx,dz)};
    }
  }
  return nearest;
}

function barrackPoint(cx,cz,u,v){
  const c=Math.cos(BARRACKS_YAW),s=Math.sin(BARRACKS_YAW);
  return [cx+c*u+s*v,cz-s*u+c*v];
}
const MARSH=[-4740,-1880,-4430,-1730];
function nearestOnWalk(x,z){
  let best=Infinity,at=0,s=0;
  for(let i=1;i<crissyWalk.length;i++){
    const [ax,az]=crissyWalk[i-1],[bx,bz]=crissyWalk[i],dx=bx-ax,dz=bz-az,L=Math.hypot(dx,dz);
    const t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(L*L))),d=Math.hypot(x-ax-t*dx,z-az-t*dz);
    if(d<best){best=d;at=s+t*L;}
    s+=L;
  }
  return at;
}
// Promenade cells by station (metres from Marine Drive).
const STRETCHES=[['Warming Hut',0,420],['Crissy Field west',420,900],['Crissy Field centre',900,1350],
  ['Crissy Field east',1350,1680],['Crissy Marsh',1680,1900],['East Beach',1900,Infinity]];

export async function buildPresidio(scene,city,light) {
  const data=light?city.DATA.lightTerrain:city.DATA.fullRegion;
  if(!data||(!light&&!city.regionEnabled))return null;
  // ?presidio=0: the site is not built (A/B checks of its cost on the same build)
  if(new URLSearchParams(globalThis.location?.search??'').get('presidio')==='0')return null;
  const fields=installPresidioShelf(city.Terrain,data.city,await city.fetchBin('data/patches/presidio-shelf.bin'));
  data.drawPresidioShelf=(group,material)=>drawPresidioShelf(group,material,fields,data.waterLevel??data.manifest.waterLevel,light);
  const heightAt=(x,z)=>{
    const field=fields.find(p=>x>=p.x0&&x<=p.x0+4*(p.nx-1)&&z>=p.z0&&z<=p.z0+4*(p.nz-1));
    return lightHeight(field??data.city,x,z);
  };
  const land=data.city;
  // The phone world has no street layer: its walks meet the native ground.
  // (on the phone world a walk end meets the shelf, banked to its landing)
  let sidewalkTop=null,streetLift=()=>0,streetTop=light?heightAt:null;
  if(data.streets){
    const {createStreetLayer}=await import('./sf-region-streets.js');
    // Read two ordinary tiles before any site cuts. Do not seal the live
    // registry or put the sampled driveway lift back into public terrain.
    const unmodified=createStreetLayer(data.streets.graph,data.city),sample=new Float64Array(5);
    streetLift=(x,z)=>unmodified.tile(Math.floor(x/64),Math.floor(z/64)).sample(x,z,sample)[2];
    // The live layer draws a sidewalk at its native ground plus this lift.
    streetTop=(x,z)=>lightHeight(data.city,x,z)+streetLift(x,z);
    // The sidewalk's top where the street layer really draws sidewalk (between
    // its kerb and its back edge): the ground (here the shelf) plus its lift.
    sidewalkTop=(x,z)=>{const t=unmodified.tile(Math.floor(x/64),Math.floor(z/64));if(!t)return -Infinity;
      const v=t.sample(x,z,sample);return v[1]<=0&&v[0]>=0?heightAt(x,z)+v[2]:-Infinity;};
  }
  const group=new T.Group();group.name='SFMainPost';scene.add(group);
  const cells=createCells(city,light);SHRUB.light=light;
  const route=measureWalk(crissyWalk);
  const stretch=s=>STRETCHES.find(([,a,b])=>s>=a&&s<b)[0];
  const distance={'Warming Hut':420,'Crissy Marsh':360};
  const cellAt=s=>cells.cell(stretch(s),distance[stretch(s)]??300);
  data.presidioBank=promenadeBank;

  buildMainPost(city,cells,heightAt,streetTop,fields,land,light,sidewalkTop);
  const streetRise=(west,k)=>streetLift(...route.at(west?0:route.length,k));
  const crossings=buildCrossings(city,(name,start,end)=>cellAt((start+Math.min(end,route.length-1))/2).eye,route,heightAt,streetRise,light);
  const hutCell=cells.cell('Warming Hut',420);
  buildTorpedoWharf(city,hutCell,crossings[0]);
  buildWarmingHut(city,hutCell,heightAt,route);
  dressWarmingHut(city,hutCell,heightAt,route,fields,land);
  buildHangars(city,cells.cell('Mason Street hangars',380),heightAt,fields,land);
  drawPromenade(cellAt,route,crissyWalk,fields,land,heightAt,light);
  furnishPromenade(city,cellAt,route,heightAt);
  buildDuneFence(city,cellAt,route,heightAt,light);
  buildMarshBanks(city,cells.cell('Crissy Marsh',360),route,fields,land,heightAt);
  buildPostApproach(city,cells.cell('Crissy Marsh',360).eye,heightAt,streetLift);
  // Interpretive signs at the Hut, both ends of the marsh bridge and East Beach.
  for(const [s,k] of [[58,4.2],[1722,4.1],[1809,4.1],[1905,-4.2]]){
    const [x,z]=route.at(s,k),[ax,az]=route.at(s-1,0),[bx,bz]=route.at(s+1,0);
    const yaw=Math.atan2(-(bz-az),bx-ax)+(k>0?Math.PI:0);
    sign(city,cellAt(s).eye,x,z,heightAt(x,z),yaw);
  }
  const {meshes,material}=cells.finish(group);
  // Far stand-ins: one per area, shown only when its near cells are not.
  const areas=buildDistant(city),far=[];
  const farMaterial=presidioMaterial(city);
  const owners={'Main Post':['Main Post','Funston Avenue'],'Warming Hut':['Warming Hut'],'Mason Street hangars':['Mason Street hangars']};
  for(const [name,batch] of Object.entries(areas)){
    const g=batch.geometry();if(!g)continue;
    const mesh=new T.Mesh(g,farMaterial);mesh.name=`Presidio • ${name} • distant`;mesh.castShadow=false;mesh.receiveShadow=false;
    group.add(mesh);far.push({mesh,owners:owners[name]});
  }
  const lods=meshes.map(mesh=>{
    const sphere=mesh.geometry.boundingSphere,name=mesh.name.replace(/^Presidio • /,'').replace(/ • shadow$/,'');
    const d=mesh.userData.detailDistance;delete mesh.userData.detailDistance;
    return {mesh,name,x:sphere.center.x,y:sphere.center.y,z:sphere.center.z,r:sphere.radius,d};
  });
  // The finish is sampled by the terrain material: lawns, sand and a worn
  // verge either side of the walk. The walk itself is geometry with edges.
  const x0=-6240,z0=-2280,width=2320,depth=1200;
  const canvas=document.createElement('canvas');
  const scale=light ? 1/3 : 1/2;
  canvas.width=Math.ceil(width*scale); canvas.height=Math.ceil(depth*scale);
  const ctx=canvas.getContext('2d');
  ctx.scale(canvas.width/width,canvas.height/depth);ctx.translate(-x0,-z0);
  function trace(points) {
    ctx.beginPath();ctx.moveTo(...points[0]);
    for(const p of points.slice(1))ctx.lineTo(...p);
  }
  const hut=[[-6102,-2209.1]].map(([x,z])=>{const c=Math.cos(1.0247),s=Math.sin(1.0247);
    return [[-14,-20],[14,-20],[14,20],[-14,20]].map(([u,v])=>[x+c*u+s*v,z-s*u+c*v]);})[0];
  // Lawn in front of the barracks, from the porch line to Montgomery's walk.
  const front=[];
  for(const [cx,cz] of barracks)for(const v of [-23,23])front.push(barrackPoint(cx,cz,16.5,v));
  for(const [cx,cz] of [...barracks].reverse())for(const v of [23,-23])front.push(barrackPoint(cx,cz,35,v));
  ctx.fillStyle='#0f0';for(const poly of [paradeLawn,airfield,hut,front]){trace(poly);ctx.fill();}
  // Yellow encodes sand in the same two-channel finish map as the verge and
  // lawn. Follow the beach side only; tidal water keeps its original mask.
  const beach=[],inland=[];
  for(let s=184;s<1608;s+=8){
    beach.push(route.at(s,-48));
    inland.push(route.at(s,-5.4-2.1*Math.sin(s/24)-1.3*Math.cos(s/11)));
  }
  ctx.fillStyle='#ff0';trace([...beach,...inland.reverse()]);ctx.fill();
  // The sandy bank between the walk and the marsh (verge code).
  const bank=[],inner=[];
  // (a narrow bank along the marsh itself, so its channel and cover reach the walk)
  for(let s=1640;s<=1910;s+=10){bank.push(route.at(s,4));inner.push(route.at(s,s>1680&&s<1860?10:34));}
  ctx.fillStyle='#f00';trace([...bank,...inner.reverse()]);ctx.fill();
  ctx.fillStyle='#ff0';
  // Crissy Marsh: the lagoon is a dry flat at 1.2-1.9 m in the elevation data.
  // Paint its land cells as salt marsh (sand code, re-coloured inside MARSH).
  for(let z=MARSH[1];z<MARSH[3];z+=8)for(let x=MARSH[0];x<MARSH[2];x+=8){
    const y=heightAt(x+4,z+4);
    const sea=data.waterLevel??data.manifest.waterLevel;
    if(y>sea-2&&y<sea+3.4&&Math.hypot(...route.at(nearestOnWalk(x+4,z+4),0).map((v,i)=>v-[x+4,z+4][i]))>5)ctx.fillRect(x,z,8,8);
  }
  trace(crissyWalk);ctx.lineWidth=9;ctx.lineCap='butt';ctx.lineJoin='round';ctx.strokeStyle='#f00';ctx.stroke();
  const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
  const coverage=new Uint8Array(canvas.width*canvas.height*2);
  for(let i=0;i<coverage.length/2;i++){
    const alpha=pixels[4*i+3]/255;
    coverage[i*2]=Math.round(pixels[4*i]*alpha);
    coverage[i*2+1]=Math.round(pixels[4*i+1]*alpha);
  }
  const mask=new T.DataTexture(coverage,canvas.width,canvas.height,T.RGFormat);
  // The closures below keep this scope alive: release the painting canvas now.
  canvas.width=canvas.height=0;
  mask.magFilter=T.LinearFilter;mask.minFilter=T.LinearMipmapLinearFilter;
  mask.generateMipmaps=true;mask.anisotropy=4;mask.needsUpdate=true;
  const sample=texture(mask,positionWorld.xz.sub(vec2(x0,z0)).div(vec2(width,depth)));
  const grass=city.parkLawnAlbedo('meadow'),verge=color(0x7f7757);
  // Branch-free box weight (no constant blend): sand inside the marsh box is pickleweed flat.
  const px=positionWorld.x,pz=positionWorld.z;
  const inMarsh=smoothstep(MARSH[0],MARSH[0]+6,px).mul(smoothstep(-MARSH[2],-MARSH[2]+6,px.negate()))
    .mul(smoothstep(MARSH[1],MARSH[1]+6,pz)).mul(smoothstep(-MARSH[3],-MARSH[3]+6,pz.negate()));
  // Crissy Marsh (M1), by height above the bay on the flat (2.0-2.8 m) and its
  // inland channel (the stream line, 2.0-2.4 m): wet mud along the channel with
  // a sharp tidal edge, a pickleweed carpet (green and russet patches) on the
  // flat, salt grass on the rise. A little positional ripple breaks the bands.
  const seaY=data.waterLevel??data.manifest.waterLevel;
  const ripple=sin(px.mul(.37).add(sin(pz.mul(.21)).mul(2.3))).mul(sin(pz.mul(.43).add(px.mul(.11))));
  const patch=sin(px.mul(.083).add(pz.mul(.061))).mul(sin(pz.mul(.097).sub(px.mul(.05))));
  const above=positionWorld.y.sub(seaY).add(ripple.mul(.05));
  const wet=float(1).sub(smoothstep(2.14,2.24,above)),edge=smoothstep(2.34,2.4,above),rise=smoothstep(2.8,2.98,above);
  // wet: a grey sheen of standing water on mud; mud: M1's tan-brown wet sand
  const mud=color(0x7a6a50).add(color(0x6c7476).sub(color(0x7a6a50)).mul(wet));
  const pickleweed=color(0x6e7040).add(color(0x7a5c40).sub(color(0x6e7040)).mul(smoothstep(-.1,.6,patch)));
  const lowCover=mud.add(pickleweed.sub(mud).mul(edge));
  const marsh=lowCover.add(color(0x949060).sub(lowCover).mul(rise));
  const sand=color(0x9d8d6b).add(marsh.sub(color(0x9d8d6b)).mul(inMarsh));
  data.streets?.registry.registerStreetSite({id:'presidio-main-parade',polygon:paradeLawn,heightAt});
  // Keep-clear masks for kerb cars and lamp poles only (see sf-presidio-keepclear.js).
  data.streets?.registry.registerStreetSite({id:'presidio-keep-clear',polygons:keepClearPolygons(crissyWalk,postWalks),
    minY:KEEP_CLEAR_Y[0],maxY:KEEP_CLEAR_Y[1],heightAt});
  registerWalk(data.streets?.registry,heightAt);
  let lastKey='';
  return {
    slopePlanting,
    update({x,y,z}){
      const key=`${Math.round(x)},${Math.round(z)},${Math.round(y)}`;
      if(key===lastKey)return;lastKey=key;
      const near=new Set();
      for(const c of lods){
        const visible=Math.hypot(c.x-x,c.y-y,c.z-z)-c.r<c.d;
        c.mesh.visible=visible;if(visible)near.add(c.name);
      }
      for(const {mesh,owners} of far)mesh.visible=!owners.some(n=>near.has(n));
    },
    ground(base,grain) {
      const green=smoothstep(.32,.68,sample.g),red=smoothstep(.32,.68,sample.r);
      const vergeOrSand=mix(verge,sand,green);
      return mix(mix(base,grass.mul(grain),green),vergeOrSand.mul(grain),red);
    },
    dispose(){
      mask.dispose();
      for(const {mesh} of [...lods,...far])mesh.geometry.dispose();
      material.dispose();farMaterial.dispose();
      delete data.presidioBank;
      delete data.drawPresidioShelf;
      const patches=city.Terrain.patches;
      for(const field of fields){
        const index=patches.indexOf(field);
        if(index>=0)patches.splice(index,1);
      }
    }
  };
}
