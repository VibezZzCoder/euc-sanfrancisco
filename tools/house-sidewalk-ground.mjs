// SF Spin-off: EUC Thrills — © 2026 VibezZzCoder — MIT. Offline, unbound street layer.
import {peakBuildingIds} from '../js/sf-house-street-config.js';
export async function buildSidewalkSampler(read,manifest,city,sites){
  function load(name){
    const b=read(name),offset=8+b.readUInt32LE(4);
    return {header:JSON.parse(b.toString('utf8',8,offset)),offset,buf:b.buffer.slice(b.byteOffset,b.byteOffset+b.length)};
  }
  const dependencies=['sf-region-streets','sf-street-sites','sf-terrain-sampler','terrain',
    'sf-twin-peaks-ownership','sf-twin-peaks-field','sf-twin-peaks-lines','sf-twin-peaks-grading'];
  for(const module of dependencies)read(`js/${module}.js`);
  const {streetGraph,streetElevation,createStreetLayer}=await import('../js/sf-region-streets.js');
  const {createTwinPeaksOwnership}=await import('../js/sf-twin-peaks-ownership.js');
  const {SfTerrainSampler}=await import('../js/sf-terrain-sampler.js');
  globalThis.window={NYC:{}};
  await import('../js/terrain.js');
  const terrain=window.NYC.Terrain,core=load('data/terrain-core.bin');
  terrain.load(core.header,new Uint16Array(core.buf,core.offset));
  const graph=streetGraph(load('data/region/streets.bin'));
  const fine=['alamo','sunset'].map(n=>streetElevation(load(`data/region/streets-${n}.bin`),city));
  const b=load('data/patches/twin-peaks.bin'),h=b.header;
  const peak={x0:h.originX,z0:h.originZ,step:h.cell,nx:h.w,nz:h.h,rect:true,twinPeaks:true,
    h:Float32Array.from(new Uint16Array(b.buf,b.offset),v=>h.minH+h.scale*v)};
  terrain.addPatch(peak);
  for(const g of fine)terrain.addPatch({...g,rect:true,streetElevation:true,nx:g.w,nz:g.h,h:g.heights});
  const coarse={x0:city.x0,z0:city.z0,step:city.step,nx:city.w,nz:city.h,h:city.heights,rect:true};
  terrain.installCoreTransition(coarse);terrain.addPatch(coarse);
  const layer=createStreetLayer(graph,city,fine,terrain);
  createTwinPeaksOwnership().registerStreets(layer.registry,peak);
  const excluded=new Set([...graph.excludedBuildings,...peakBuildingIds]),walks=new Set(graph.walkBuildings);
  for(const group of sites.values())for(const b of group)if(walks.has(b.ordinal)&&!excluded.has(b.ordinal))layer.registerWalkFace({...b,rot:b.angle});
  // Recreate only the downtown islands intersecting a rim sampled by the street loft.
  // Their registered draped curb tops (including raised lawn) outrank the core DEM there.
  for(const name of ['sf-geodata','city-config','sf-ride-geometry','drape']){
    read(`js/${name}.js`);await import(`../js/${name}.js`);
  }
  const {BLOCKS,CURB_H,Drape,RideGeometry}=window.NYC;
  const {downtown}=await import('../js/sf-region-streets.js');
  for(const block of BLOCKS){
    const xs=block.poly.map(p=>p.x),zs=block.poly.map(p=>p.z);
    if(!xs.length)continue;
    const west=Math.min(...xs)<=downtown.x0+2 && Math.max(...xs)>=downtown.x0-2;
    const south=Math.min(...zs)<=downtown.z1+2 && Math.max(...zs)>=downtown.z1-2;
    if(!west&&!south)continue;
    for(const lawn of block.park>.5&&!block.median?[false,true]:[false]){
      const out={pos:[],nrm:[],idx:[]};
      Drape.polygon(Drape.densify(block.poly,2),(x,z)=>terrain.groundAt(x,z),(x,z,o)=>terrain.normalAt(x,z,o),CURB_H+(lawn?.012:0),out);
      RideGeometry.addTriangles(Float32Array.from(out.pos),Uint32Array.from(out.idx),lawn?'grass':'pavement',{replacesTerrain:true});
    }
  }
  const mask=load('data/groundmask-core.bin');
  const groundMask={header:mask.header,mask:new Uint8Array(mask.buf,mask.offset,mask.header.w*mask.header.h)};
  const sampler=new SfTerrainSampler({terrain,waterAt:()=>false,data:{groundMask,fullRegion:{manifest,streets:layer}}});
  graph.downtownSampler=sampler;
  const probe=new Float64Array(5),out={normal:{}};
  return (x,z,nx,nz)=>{
    for(const offset of [.02,.12,.32]){
      const u=x+offset*nx,v=z+offset*nz;
      if(layer.coreOwns(u,v))continue;
      const tile=layer.tile(Math.floor(u/64),Math.floor(v/64));
      if(!tile)continue;
      tile.sample(u,v,probe);
      if(probe[0]>=0&&probe[1]<=0)return sampler.cityGround(u,v,out).height;
    }
    return sampler.cityGround(x,z,out).height;
  };
}
