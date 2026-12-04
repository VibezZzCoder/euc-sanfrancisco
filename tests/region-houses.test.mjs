import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { lotCount, loadHouseCity } from '../js/sf-region-houses.js';
import { loadLightTerrain } from '../js/sf-light-data.js';

const root=new URL('../',import.meta.url);
const read=name=>fs.readFileSync(new URL(name,root));
function binary(name){const b=read(name),offset=8+b.readUInt32LE(4);return {header:JSON.parse(b.toString('utf8',8,offset)),buf:b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),offset};}
const manifest=JSON.parse(read('data/region/manifest.json'));
test('all source boxes receive a known front, secondary orientation, district and facade family',async t=>{
  const {houses}=await loadHouseCity(binary,()=>({manifest}));const counts=new Uint32Array(7),districts=new Uint32Array(42),chunks=new Map();let id=0,totalLots=0;
  for(const {url} of manifest.buildings.files){const {header,buf,offset}=binary(url),boxes=new Int32Array(buf,offset);
    for(let i=0;i<boxes.length;i+=7,id++){
      const row=id*houses.stride, district=houses.fronts.getUint8(row),kind=houses.fronts.getUint8(row+1),face=houses.fronts.getUint8(row+2),corner=houses.fronts.getUint8(row+3);
      assert.ok(kind<7 && district<=41 && face<4 && [0,1,3].includes(corner));counts[kind]++;districts[district]++;
      const w=boxes[i+(face%2?5:4)]*.1,n=lotCount(w,kind,houses.fronts.getUint16(row+14,true)*.01),unit=w/n;
      assert.ok(n>=1 && Number.isInteger(n));let end=0;for(let lot=0;lot<n;lot++){assert.ok(Math.abs(lot*unit-end)<1e-9);end=(lot+1)*unit;}assert.ok(Math.abs(end-w)<1e-9);totalLots+=n;
      const key=Math.floor((header.originX+boxes[i]*.1)/960)+','+Math.floor((header.originZ+boxes[i+1]*.1)/960);chunks.set(key,(chunks.get(key)??0)+1);
    }
  }
  assert.equal(id,manifest.buildings.stats.boxes);assert.ok(counts.every(n=>n>0));const largest=Math.max(...chunks.values());assert.ok(largest<4000);
  t.diagnostic(JSON.stringify({boxes:id,totalLots,counts:[...counts],districts:[...districts],chunks:chunks.size,largest,largestInstanceBytes:largest*128}));
});
test('every surveyed taper registers its four corners in wall order, excludes a box corner and stays inside the original box',async()=>{
  const {houses}=await loadHouseCity(binary,()=>({manifest}));let id=0,prisms=0;
  for(const file of manifest.buildings.files){
    const {header,buf,offset}=binary(file.url),q=new Int32Array(buf,offset);
    for(let i=0;i<q.length;i+=7,id++){
      if(!houses.outlines.has(id))continue;
      const b={sourceOrdinal:id,x:header.originX+q[i]*.1,z:header.originZ+q[i+1]*.1,y:q[i+2]*.1-1,h:(q[i+3]-q[i+2])*.1+1,w:q[i+4]*.1,d:q[i+5]*.1,rot:q[i+6]*.0001};
      assert.ok(houses.registerOutline({addRegionalPrism(points,base,roof){
        assert.equal(base,houses.wallBottom(b));assert.equal(roof,b.y+b.h);
        const local=points.map(p=>[(p.x-b.x)*Math.cos(b.rot)-(p.z-b.z)*Math.sin(b.rot),(p.x-b.x)*Math.sin(b.rot)+(p.z-b.z)*Math.cos(b.rot)]);
        let twiceArea=0;
        for(let j=0;j<4;j++){
          const [x,z]=local[j],[X,Z]=local[(j+1)%4];
          assert.ok(Math.abs(x)<=b.w/2+.009&&Math.abs(z)<=b.d/2+.009);
          twiceArea+=x*Z-z*X;
        }
        assert.ok(twiceArea>0&&twiceArea<1.94*b.w*b.d);
        prisms++;
      }},b));
    }
  }
  assert.equal(prisms,houses.outlines.size);assert.ok(prisms>200);
});
test('Light world only requests its own terrain; no regional frontage buffers or constructor',async()=>{
  const calls=[];const world=await loadLightTerrain(name=>{calls.push(name);return binary(name);});assert.deepEqual(calls,['data/light-terrain.bin']);assert.equal(world.houses,undefined);
});

test('registered wall extents agree with the four-corner drawn foundation and retained roof for every source ordinal',async t=>{
  const {houses}=await loadHouseCity(binary,()=>({manifest}));
  const skipped=new Set([...binary('data/region/streets.bin').header.excludedBuildings,
    ...(await import('../js/sf-house-street-config.js')).peakBuildingIds]);
  const source=read('js/region.js').toString();
  const register=new Function('buildings','data','ride',source.slice(source.indexOf('  const buildingCount=buildings.length;'),source.indexOf('  const houseField=')));
  let sourceOrdinal=0,mismatches=0;
  for(const file of manifest.buildings.files){
    const {buf,offset,header}=binary(file.url),q=new Int32Array(buf,offset), buildings=[];
    for(let i=0;i<q.length;i+=7,sourceOrdinal++) if(!skipped.has(sourceOrdinal)) buildings.push({sourceOrdinal,x:header.originX+q[i]*.1,z:header.originZ+q[i+1]*.1,y:q[i+2]*.1-1,h:Math.max(1,(q[i+3]-q[i+2])*.1+1),w:q[i+4]*.1,d:q[i+5]*.1,rot:q[i+6]*.0001});
    let n=0;
    function compare(lo,hi){const b=buildings[n++],row=b.sourceOrdinal*houses.stride;
      const ground=[0,1,2,3].map(j=>b.y+1+.1*houses.fronts.getInt16(row+4+j*2,true));
      if(Math.abs(Math.min(b.y,...ground)-.3-(houses.drops.get(b.sourceOrdinal)??0)*.02-lo)>1e-7||Math.abs(b.y+b.h-hi)>1e-7)mismatches++;
    }
    register(buildings,{houses},{addRegionalPrism:(_,lo,hi)=>compare(lo,hi),addRegionalBox:(p,h)=>compare(p.y-h.y,p.y+h.y)});
    assert.equal(n,buildings.length);
  }
  assert.equal(sourceOrdinal-skipped.size,161491);
  t.diagnostic(`${mismatches} mismatches of ${sourceOrdinal}`);assert.equal(mismatches,0);
});
