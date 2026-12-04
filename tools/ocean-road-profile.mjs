// Extract the two carriageway profiles from the local USGS B23 raster.
// Heights in centimetres NAVD88 at uniformly spaced world-z stations.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './geo-base.mjs';
import { readBin, sampleTerrain } from './geo-terrain.mjs';
import { gzipSync } from 'node:zlib';

const dir = path.join(ROOT,'data/patches');
const {header:{links}} = readBin(path.join(dir,'ocean-highway.bin'));
const firstZ = Math.ceil(links[0].points[0][1]);
const lastZ = Math.floor(links.at(-1).points.at(-1)[1]);
const spacing = 2;
const count = Math.floor((lastZ-firstZ)/spacing)+1;
const profile = new Int16Array(count);
const tileNames = fs.readdirSync(path.join(ROOT,'data/raw/dem')).filter(n=>n.endsWith('SanFrancisco_B23.tif')).sort();
function centreAt(line,z) {
  const i=line.findIndex(p=>p[1]>=z);
  if(i===0)return line[0][0];
  if(i<0)return line.at(-1)[0];
  const [x,a]=line[i-1],[y,b]=line[i];
  return x+(y-x)*(z-a)/(b-a);
}
for(let start=0;start<count;start+=128){
  const end=Math.min(count,start+128), pairs=[];
  for(let j=start;j<end;j++){
    const z=firstZ+j*spacing;
    const i=links.findIndex(l=>l.points.at(-1)[1]>=z);
    pairs.push([centreAt(links[i].points,z),centreAt(links[i+1].points,z)]);
  }
  const minX=Math.floor(Math.min(...pairs.flat()))-1;
  const width=Math.ceil(Math.max(...pairs.flat()))-minX+2;
  const height=(end-start-1)*spacing+1;
  const {heights}=await sampleTerrain(minX,firstZ+start*spacing,width,height,1,tileNames);
  for(const [i,xs] of pairs.entries()){
    const levels=xs.map(x=>{
      const dx=x-minX,k=i*spacing*width+Math.floor(dx);
      return heights[k]+(heights[k+1]-heights[k])*(dx%1);
    });
    if(!levels.every(Number.isFinite))throw Error(`Unsurveyed highway at ${firstZ+(start+i)*spacing}`);
    profile[start+i]=Math.round(50*(levels[0]+levels[1]));
  }
}
let json=Buffer.from(JSON.stringify({format:'sf-ocean-road-profile',version:1,firstZ,spacing,count,units:'NAVD88 cm'}));
json=Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,32)]);
const prefix=Buffer.alloc(8);
prefix.write('SFB1');prefix.writeUInt32LE(json.length,4);
const bytes=Buffer.concat([prefix,json,Buffer.from(profile.buffer)]);
for(const [name,content] of [['ocean-profile.bin',bytes],['ocean-profile.bin.gz',gzipSync(bytes,{level:9})]]){
  const file=path.join(dir,name);
  if(process.argv.includes('--check')){
    if(!fs.readFileSync(file).equals(content))throw Error(`Stale ${name}`);
  }else fs.writeFileSync(file,content);
}
