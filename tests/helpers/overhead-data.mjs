import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {installLightTerrain,loadLightTerrain} from '../../js/sf-light-data.js';
import {streetElevation} from '../../js/sf-region-streets.js';

// The landmarks fixture has already decoded the regional grids but has not
// installed the collar. Preserve fine patches (including Twin Peaks) first.
export async function useRidingTerrain(city,tier) {
  const terrain=city.Terrain;
  const fullRegions=terrain.patches.filter(p=>p.rect && !p.coreTransition && !p.streetElevation); // a second call finds the fine grids it added
  terrain.patches=terrain.patches.filter(p=>!p.rect);
  terrain.coreTransition=null;
  terrain.patchesEnabled=true;
  if(tier==='light') {
    const data=await loadLightTerrain(async name=>{
      const bytes=readFileSync(new URL('../../'+name,import.meta.url));
      const offset=8+bytes.readUInt32LE(4);
      return {header:JSON.parse(bytes.toString('utf8',8,offset)),offset,
        buf:bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length)};
    });
    hillsFit(data.city&&{x0:data.city.x0,z0:data.city.z0,step:data.city.step,nx:data.city.w,nz:data.city.h,h:data.city.heights},
      (data.streetElevations||[]).map(g=>({x0:g.x0,z0:g.z0,step:g.step,nx:g.w,nz:g.h,h:g.heights,streetElevation:true})));
    installLightTerrain(city,data);
  } else {
    // The two fine street-elevation grids main.js decodes on Full (data/region/streets-alamo.bin and
    // streets-sunset.bin), ahead of the city grid as region.js installs them.
    const city=fullRegions.filter(p=>!p.streetElevation).sort((a,b)=>a.step-b.step)[0];
    const coarse={x0:city.x0,z0:city.z0,step:city.step,w:city.nx,h:city.nz,heights:city.h};
    const fine=['streets-alamo','streets-sunset'].map(name=>{
      const bytes=readFileSync(new URL(`../../data/region/${name}.bin`,import.meta.url)),offset=8+bytes.readUInt32LE(4);
      const g=streetElevation({header:JSON.parse(bytes.toString('utf8',8,offset)),offset,buf:bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length)},coarse);
      return {x0:g.x0,z0:g.z0,step:g.step,nx:g.w,nz:g.h,h:g.heights,rect:true,streetElevation:true};
    });
    hillsFit(city,fine);
    for(const patch of fine)terrain.addPatch(patch);
    terrain.installCoreTransition(fullRegions[0]);
    for(const patch of fullRegions)terrain.addPatch(patch);
  }
}
// The game rewrites the regional ground at Alamo Square and Dolores Park at start-up on both tiers
// (js/sf-postcard-parks.js fitPostcardGround, data/patches/hills-fit.bin): the bake's masts stand on it.
function hillsFit(city,streetElevations) {
  const bytes=readFileSync(new URL('../../data/patches/hills-fit.bin',import.meta.url)),offset=8+bytes.readUInt32LE(4);
  const {counts}=JSON.parse(bytes.toString('utf8',8,offset));
  const fine=streetElevations.find(g=>g.x0===-3008);
  const grids=[fine?null:city,city,city,fine];
  let at=offset;
  for(const [i,count] of counts.entries())for(let j=0;j<count;j++,at+=8){
    const g=grids[i];if(!g)continue;
    const x=(bytes.readInt16LE(at)-g.x0)/g.step,z=(bytes.readInt16LE(at+2)-g.z0)/g.step;
    assert.ok(Number.isInteger(x)&&Number.isInteger(z)&&x>=0&&z>=0&&x<g.nx&&z<g.nz,'hills fit vertex on its grid');
    g.h[x+z*g.nx]=bytes.readFloatLE(at+4);
  }
}

export function baked(tier) {
  const name=`overhead-${tier}.bin`;
  const file=process.env.SF_OVERHEAD_STAGE ? pathToFileURL(resolve(process.env.SF_OVERHEAD_STAGE,name)) : new URL('../../data/'+name,import.meta.url);
  const bytes=readFileSync(file), offset=8+bytes.readUInt32LE(4);
  assert.ok(bytes.equals(gunzipSync(readFileSync(new URL(file.href+'.gz')))),`stale ${tier} gzip`);
  return {header:JSON.parse(bytes.toString('utf8',8,offset)),offset,
    buf:bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length)};
}
