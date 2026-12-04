// SF Spin-off: EUC Thrills — MIT © 2026 VibezZzCoder.
// DataSF park parcels 117 and 63, inset from the surveyed street sections.
// Separate north and south lawns leave Dolores Park's 19th Street footway live.
import * as THREE from 'three/webgpu';
import { hillsPlan, jChurch } from './sf-hills-plan.js';
import { lightHeight } from './sf-light-terrain.js';
import { buildHillsFurniture } from './sf-hills-furniture.js';
import { buildPaving, readPaving, rectKeep, rectOutside, releasePavingMaterial } from './sf-hills-paving.js';
import { color, mix, positionWorld, select, texture, uniform, vec2 } from 'three/tsl';

const sites = [
  { id:'alamo-square-lawn', origin:[-3040,1240], parcels:[hillsPlan.alamo], plans:['alamo'] },
  { id:'dolores-park-lawns', origin:[-2336,3020], parcels:[hillsPlan.north,hillsPlan.south], plans:['north','south'] }
];

export function fitPostcardGround(city, {header,buf,offset}) {
  const data=city.DATA.fullRegion ?? city.DATA.lightTerrain;
  const fine=data.streetElevations?.find(g=>g.x0===-3008);
  const grids=[fine ? null : data.city,data.city,data.city,fine];
  const {counts}=header;
  if(header.format!=='sf-hills-fit' || counts?.length!==4 || counts.some(n=>!Number.isInteger(n)||n<0) ||
    buf.byteLength-offset!==counts.reduce((a,b)=>a+b,0)*8)throw Error('Invalid hills terrain fit');
  const view=new DataView(buf,offset);
  let at=0;
  for(const [i,count] of counts.entries())for(let j=0;j<count;j++,at+=8){
    const g=grids[i];if(!g)continue;
    const x=(view.getInt16(at,true)-g.x0)/g.step,z=(view.getInt16(at+2,true)-g.z0)/g.step;
    const y=view.getFloat32(at+4,true);
    if(!Number.isInteger(x)||!Number.isInteger(z)||x<0||z<0||x>=g.w||z>=g.h||!Number.isFinite(y))throw Error('Invalid hills terrain vertex');
    g.heights[x+z*g.w]=y;
  }
  if(data.trees){
    // Two mapped forest trunks are on the new Dolores paths. Move each
    // before either drawing or collision takes ownership of the inventory.
    for(const [ordinal,oldX,oldZ,x,z] of [[111355,-2202.1,3104.4,-2201.1,3109.4],[111428,-2201.5,3296.9,-2206.5,3293.9]]){
      const k=4*ordinal;
      if(Math.hypot(data.trees[k]-oldX,data.trees[k+2]-oldZ)>.1)throw Error('Dolores tree inventory changed');
      data.trees[k]=x;data.trees[k+2]=z;
    }
    // Keep all eleven tree bases on the fitted lawn.
    for(const ordinal of [110643,110646,110649,111343,111355,111370,111382,111393,111411,111428,111457]){
      const k=4*ordinal,x=data.trees[k],z=data.trees[k+2];
      data.trees[k+1]=lightHeight(z<1500 && fine ? fine : data.city,x,z);
    }
  }
}

// Grove edges on the crown, behind the viewing lawn and off the path.
export const alamoGrove=[
  [-2882,1380,17,0],[-2893,1386,19,0],[-2898,1380,15,1],[-2907,1381,21,0],
  [-2924,1398,18,1],[-2918,1412,18,0],[-2894,1436,13,0],[-2911,1443,16,1],
  [-2960,1387,19,0],[-2964,1399,20,1],[-2852,1350,15,1],[-2863,1358,17,0]
].map(([x,z,height,species],i)=>({x,z,height,species,seed:i*19,center:[-2905,1399]}));

// The distant atlas: one texel per metre, painted inside the paving edges (walk
// edge bands left out, shelves inset) so far texels blur under the crisp near mesh.
const ATLAS={asphalt:'#000',asphaltEdge:'#000',concrete:'#00f',concreteEdge:'#00f',tennis:'#f00',
  tennisSurround:'#f00',line:'#f00',basketball:'#000',key:'#f00',rubberBlue:'#f00',rubberGreen:'#f00',
  rubberRed:'#f00',sand:'#00f',playApron:'#00f',courtApron:'#00f'};
function paint(ctx,index,site,paving,inset) {
  ctx.save();ctx.translate(index*384-site.origin[0],-site.origin[1]);
  for(const {ring} of site.parcels){
    ctx.save();ctx.beginPath();ctx.moveTo(...ring[0]);
    for(const point of ring.slice(1))ctx.lineTo(...point);
    ctx.closePath();ctx.fillStyle='#00ff00';ctx.fill();ctx.restore();
  }
  for(const part of paving.parts){
    // The inset copy leaves out the 0.3 m edge bands of the walks.
    if(!site.plans.includes(part.site)||(inset&&part.name.endsWith('Edge')))continue;
    const r=part.ring;ctx.beginPath();ctx.moveTo(r[0],r[1]);
    for(let i=2;i<r.length;i+=2)ctx.lineTo(r[i],r[i+1]);
    ctx.closePath();ctx.fillStyle=ATLAS[part.name];ctx.fill();
  }
  if(inset){
    ctx.strokeStyle='#00ff00';ctx.lineWidth=1.2;
    for(const p of site.parcels)for(const [x,z,w,d] of [...(p.courts??[]),...(p.play?[p.play]:[])])ctx.strokeRect(x-w/2,z-d/2,w,d);
  }
  ctx.restore();
}

export function buildPostcardGround(scene,city,pavingBin) {
  const paving=readPaving(pavingBin);
  const canvas=document.createElement('canvas');
  canvas.width=768; canvas.height=384;
  const ctx=canvas.getContext('2d');
  const registry=city.DATA.fullRegion?.streets?.registry;
  for (const [i,site] of sites.entries()) {
    paint(ctx,i,site,paving,false);
    registry?.registerStreetSite({id:site.id, polygons:site.parcels.flatMap(p=>[p.ring,...(p.aprons??[])]),
      heightAt:(x,z)=>city.Terrain.groundAt(x,z)});
  }
  const data=city.DATA.fullRegion ?? city.DATA.lightTerrain;
  const fine=data.streetElevations?.find(g=>g.x0===-3008);
  const height=(x,z)=>lightHeight(fine && x>=fine.x0 && x<=fine.x1 && z>=fine.z0 && z<=fine.z1 ? fine : data.city,x,z);
  // Surface labels follow the exact polygons; the drawn atlas is the inset copy.
  const labels=ctx.getImageData(0,0,768,384).data;
  const pavement=new Uint8Array(768*384/8);
  for(let i=0;i<768*384;i++)if(labels[4*i+3]>127 && (labels[4*i+1]<128||labels[4*i]>127))pavement[i>>3]|=1<<(i%8);
  ctx.clearRect(0,0,768,384);
  for (const [i,site] of sites.entries()) paint(ctx,i,site,paving,true);
  const oldPath=city.Terrain.parkPathAt;
  city.Terrain.parkPathAt=(x,z)=>{
    const site=sites[z>2500?1:0],u=Math.floor(x-site.origin[0]),v=Math.floor(z-site.origin[1]);
    const i=u+v*768+(z>2500?384:0);
    return u>=0&&v>=0&&u<384&&v<384&&(pavement[i>>3]&(1<<(i%8)))!==0 || oldPath?.(x,z);
  };
  // Near surfaces: the same polygons clipped into the triangles this tier draws.
  const grid=g=>({x0:g.x0,z0:g.z0,step:g.step,w:g.w??g.nx,h:g.h??g.nz,heights:g.heights??g.h});
  const fineRect=fine&&{x0:fine.x0,z0:fine.z0,x1:fine.x1,z1:fine.z1};
  const alamoGrids=fine?[{grid:grid(fine),keep:rectKeep(fineRect)},...rectOutside(fineRect).map(keep=>({grid:grid(data.city),keep}))]
    :[{grid:grid(data.city),keep:[]}];
  const cityGrids=[{grid:grid(data.city),keep:[]}];
  const pavingGroups=[];
  for(const [name,label,grids] of [['alamo','Alamo Square paving',alamoGrids],['north','Dolores Park north paving',cityGrids],
    ['south','Dolores Park south paving',cityGrids]]){
    const group=new THREE.Group();group.name=label;scene.add(group);
    const mesh=buildPaving(group,paving,name,grids,label);
    if(!mesh){scene.remove(group);continue;}
    const box=mesh.geometry.boundingBox;
    pavingGroups.push({group,box,cx:(box.min.x+box.max.x)/2,cz:(box.min.z+box.max.z)/2,site:['alamo','north','south'].indexOf(name)});
  }
  const map=new THREE.CanvasTexture(canvas);
  map.flipY=false;
  const south=positionWorld.z.greaterThan(2500);
  const xy=positionWorld.xz.sub(select(south,vec2(...sites[1].origin),vec2(...sites[0].origin)));
  const uv=vec2(xy.x.clamp(0,383).add(select(south,384,0)).div(768),xy.y.div(384));
  const layer=texture(map,uv);
  const asphalt=color(0x676665), court=color(0x577268);
  // Dolores (south) is the city's busiest lawn: the shared recipe's 'worn' style (more worn, duller, bare spots).
  const lawn=select(south,city.parkLawnAlbedo('worn'),city.parkLawnAlbedo());
  const painted=mix(mix(mix(asphalt,court,layer.r),lawn,layer.g),color(0xd7d6bd),layer.b);
  // While a site's near paving is drawn its atlas paints lawn only: a 1 m texel
  // seen at a grazing angle would blur a halo round every crisp walk edge.
  const near=[uniform(0),uniform(0),uniform(0)];
  const finish=mix(painted,lawn,select(south,select(positionWorld.z.greaterThan(3216),near[2],near[1]),near[0]));
  const light=!city.DATA.fullRegion;
  const furniture=buildHillsFurniture(scene,city,height,jChurch,paving);
  return {ground:base=>mix(base,finish,layer.a),update(camera){
    furniture(camera);
    const p=camera.position;
    for(const u of near)u.value=0;
    for(const {group,box,cx,cz,site} of pavingGroups){
      // The phone world draws its 8 m ground only round the rider (at least
      // 256 m each way): beyond that the paving would float over coarse cells.
      group.visible=light?Math.hypot(Math.max(box.min.x-p.x,0,p.x-box.max.x),Math.max(box.min.z-p.z,0,p.z-box.max.z))<240
        :Math.hypot(p.x-cx,p.z-cz)<435;
      if(group.visible)near[site].value=1;
    }
  },
  dispose(){city.Terrain.parkPathAt=oldPath;map.dispose();
    for(const {group} of pavingGroups)group.traverse(o=>o.geometry?.dispose());releasePavingMaterial();}};
}
