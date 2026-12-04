import {buildStreetBuffers,buildWorkerTile} from './sf-region-streets.js';

function build(data){
  const tile=buildWorkerTile(data);
  return {tile,buffers:buildStreetBuffers(tile.workPacket())};
}
self.onmessage=({data})=>{
  if(!data.stack){
    const {tile,buffers}=build(data);
    const transfers=[tile.values.buffer];
    for(const part of buffers)if(part)transfers.push(part.positions.buffer,part.normal.buffer);
    self.postMessage({buffers,values:tile.values,step:tile.step},transfers);
    return;
  }
  // A tile under street decks: each variant is built on its own ground and clipped to its side of the
  // deck outlines (sf-region-streets.js preparePacket); the meshes are concatenated per material.
  const built=data.stack.map(build),buffers=[];
  for(const {buffers:parts} of built)parts.forEach((part,i)=>{
    if(!part)return;
    const prev=buffers[i];
    if(!prev){buffers[i]={positions:part.positions,normal:part.normal,min:[...part.min],max:[...part.max]};return;}
    const positions=new Float32Array(prev.positions.length+part.positions.length),normal=new Float32Array(positions.length);
    positions.set(prev.positions);positions.set(part.positions,prev.positions.length);
    normal.set(prev.normal);normal.set(part.normal,prev.normal.length);
    buffers[i]={positions,normal,min:prev.min.map((v,k)=>Math.min(v,part.min[k])),max:prev.max.map((v,k)=>Math.max(v,part.max[k]))};
  });
  for(let i=0;i<buffers.length;i++)buffers[i]??=null;
  const values=built.map(b=>b.tile.values),steps=built.map(b=>b.tile.step);
  const transfers=values.map(v=>v.buffer);
  for(const part of buffers)if(part)transfers.push(part.positions.buffer,part.normal.buffer);
  self.postMessage({buffers,values,steps},transfers);
};
