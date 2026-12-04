const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname,'..');
const demRoot=process.env.SF_DEM_TOOL_ROOT||root;
test('rebuild the Golden Gate USGS cuts against their recorded extents', {
  skip: fs.existsSync(path.join(demRoot,'data/raw/dem'))&&fs.existsSync(path.join(demRoot,'tools/dem-patch.mjs'))?
    false:'requires city-data tool and local USGS reference files'
},()=>{
  const {execFileSync}=require('node:child_process');
  for(const [name,rect,cell] of [['south','-6752,-2528,-6376,-1952','2'],['marin','-7152,-5016,-6512,-4624','2'],
    ['flank','-7248,-4624,-6672,-4176','4']])
    execFileSync(process.execPath,['tools/dem-patch.mjs',`--rect=${rect}`,'--cell',cell,'--out',
      path.join(root,`data/patches/golden-gate-${name}.bin`),'--check'],{cwd:demRoot,stdio:'pipe'});
});
const source = fs.readFileSync(path.join(root,'js/region.js'),'utf8');
const helpers = source.slice(source.indexOf('function decodeRegionRLE'), source.indexOf('function buildSFRegion'));
function harness() {
  const patches=[];
  const context=vm.createContext({Uint8Array,Uint16Array,Uint32Array,Int32Array,Float32Array,Map,Promise,Error,Array,Math,
    window:{NYC:{}},Terrain:{addPatch:p=>patches.push(p)},fetch:async()=>({ok:true,json:async()=>JSON.parse(fs.readFileSync(path.join(root,'data/region/manifest.json')))})});
  vm.runInContext(helpers,context);
  return {context,patches};
}
test('region loader reconstructs full terrain and limits concurrent asset requests',async t=>{
  const {context,patches}=harness();let active=0,peak=0;
  const data=await context.loadSFRegion(async url=>{
    active++;peak=Math.max(peak,active);await new Promise(r=>setImmediate(r));
    const b=fs.readFileSync(path.join(root,url));const n=b.readUInt32LE(4);
    active--;return {header:JSON.parse(b.toString('utf8',8,8+n)),buf:b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),offset:8+n};
  });
  assert.ok(peak<=8&&peak>1);assert.equal(data.mask.length,data.manifest.mask.w*data.manifest.mask.h);
  assert.equal(data.city.heights.length,data.city.w*data.city.h);
  assert.ok(data.city.heights.some(y=>y>270));assert.ok(data.horizon.heights.some(y=>y>500));
  context.installRegionTerrain(data);assert.deepEqual(patches.map(p=>p.step),[2,2,4,2,8,32]);
  for(const p of patches.filter(p=>p.bridgeSite)) {
    let triangles=0;
    for(let j=0;j<p.nz;j++)for(let i=0;i<p.nx;i++) {
      const k=j*p.nx+i;
      if(i<p.nx-1&&j<p.nz-1&&Math.max(p.h[k],p.h[k+1],p.h[k+p.nx],p.h[k+p.nx+1])>data.manifest.waterLevel+.05)
        triangles+=2;
      if(i&&j&&i<p.nx-1&&j<p.nz-1)continue;
      const expected=context.regionFacet(data.city,p.x0+i*p.step,p.z0+j*p.step);
      assert.ok(Math.abs(p.h[j*p.nx+i]-expected)<.00001,'fine terrain perimeter meets coarse facets');
    }
    t.diagnostic(`Fine grid ${p.x0},${p.z0}: ${triangles} dry or mixed triangles, ${p.h.byteLength} decoded bytes`);
  }
  assert.equal(patches[3],data.twinPeaks);
  assert.equal(context.window.NYC.FLIGHT_BOUNDS.minX,data.horizon.x0);
  assert.equal(context.window.NYC.FLIGHT_BOUNDS.maxZ,data.horizon.z1);
  assert.equal(data.buildings.reduce((n,b)=>n+b.header.count,0),data.manifest.buildings.stats.boxes);
  assert.equal(data.trees.length/4,Object.values(data.manifest.trees.counts).reduce((a,b)=>a+b,0));
});
test('region loader rejects corrupt mask lengths and unknown classes',()=>{
  const {context}=harness();
  for(const [runs,count]of[[[0],1],[[0x209],2],[[0x200],1],[[0x100],2]])assert.throws(()=>context.decodeRegionRLE(new Uint32Array(runs),count));
});

test('source ordinals survive a mast predicate and a footprint exclusion, across tiles and through the last taper',()=>{
  const {context}=harness(),manifest=JSON.parse(fs.readFileSync(path.join(root,'data/region/manifest.json'))),files=new Map();
  for(const {url} of manifest.buildings.files){const b=fs.readFileSync(path.join(root,url)),offset=8+b.readUInt32LE(4);files.set(url,{header:JSON.parse(b.toString('utf8',8,offset)),buf:b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),offset});}
  const original=context.decodeBuildingTiles(manifest,files,[]), removed=new Set(),target=original[0];
  const px=target.header.originX+target.records[0]*.1,pz=target.header.originZ+target.records[1]*.1;
  const result=context.decodeBuildingTiles(manifest,files,[b=>b.height>80&&Math.max(b.w,b.d)<10&&b.height>15*Math.max(b.w,b.d),b=>b.corners.every(v=>Math.abs(v.x-px)<22&&Math.abs(v.z-pz)<22)]);
  let first=0;
  for(let t=0;t<result.length;t++){const {records,ordinals}=result[t],raw=original[t].records;let n=0;
    for(let k=0;k<raw.length;k+=7){const id=first+k/7;if(ordinals[n]!==id){removed.add(id);continue;}
      const local=id-result[t].firstOrdinal;
      assert.equal((local+1)*.137,(k/7+1)*.137);assert.equal(local%5,(k/7)%5);
      for(let j=0;j<7;j++)assert.equal(records[7*n+j],raw[k+j]);n++;
    }
    assert.equal(n,ordinals.length);first+=raw.length/7;
  }
  assert.ok(removed.has(70949));assert.ok(removed.has(0));assert.ok(removed.size<50);
});

test('five Twin Peaks exclusions and the reserved Sutro rule retain complete source frontage records',async()=>{
  const {peakBuildingIds,isSutroMast}=await import('../js/sf-house-street-config.js');
  const {createHash}=require('node:crypto'),{context}=harness();
  const manifest=JSON.parse(fs.readFileSync(path.join(root,'data/region/manifest.json')));
  function binary(file){
    const b=fs.readFileSync(path.join(root,file)),offset=8+b.readUInt32LE(4);
    return {header:JSON.parse(b.toString('utf8',8,offset)),buf:b.buffer.slice(b.byteOffset,b.byteOffset+b.length),offset};
  }
  const files=new Map(manifest.buildings.files.map(({url})=>[url,binary(url)]));
  const {decodeHouseFronts}=await import('../js/sf-house-data.js');
  const f=decodeHouseFronts(binary('data/region/house-fronts.bin')),q=binary('data/region/house-quads.bin');
  const fronts=Buffer.from(f.buf,f.offset),quads=Buffer.from(q.buf,q.offset),outlines=new Map();
  for(let k=0;k<quads.length;k+=12)outlines.set(quads.readUInt32LE(k),quads.subarray(k+4,k+12));
  const entries=fronts.subarray(24*f.header.count),peaks=new Set(peakBuildingIds);
  const removePeak=b=>peaks.has(b.sourceOrdinal);
  const streetIds=new Set(binary('data/region/streets.bin').header.excludedBuildings);
  const removeStreet=b=>streetIds.has(b.sourceOrdinal);
  assert.equal(new Set([...streetIds,...peaks]).size,154);
  for(const [rules,expected] of [
    [[removePeak],'cd6c4388c31c88cedabcfb7a85408337aa38c49b5545ad9148f809419868bfa2'],
    [[removePeak,removeStreet],'7445dc68d4a538df51f20f44f69eeb31410f63aac0d0f301b5819b019920a5f5'],
    [[removePeak,removeStreet,isSutroMast],'4d213276eff0b5fb408d8b816c36346cba3fe6e1629b2ddcc345a22cecff31d2'],
    [[removePeak,isSutroMast],'9aec5cc6ce619b54e1f84ffe50c748c9329d44cd9164011234dccc27889dc4f7']]){
    const tuples=createHash('sha256'),survivors=new Set();
    const hash=createHash('sha256'),idBytes=Buffer.alloc(4),flags=[Buffer.from([0]),Buffer.from([1])];
    for(const tile of context.decodeBuildingTiles(manifest,files,rules)){
      const raw=Buffer.from(tile.records.buffer,tile.records.byteOffset,tile.records.byteLength);
      for(let j=0;j<tile.ordinals.length;j++){
        const id=tile.ordinals[j],row=id*24,outline=outlines.get(id);
        idBytes.writeUInt32LE(id);hash.update(idBytes).update(raw.subarray(j*28,j*28+28)).update(fronts.subarray(row,row+24)).update(flags[Number(!!outline)]);
        tuples.update(idBytes).update(raw.subarray(j*28,j*28+28)).update(fronts.subarray(row,row+24)).update(flags[Number(!!outline)]);
        if(outline){hash.update(outline);tuples.update(outline);}
        survivors.add(id);
        const end=id+1===f.header.count?entries.length:fronts.readUInt32LE(row+44)*4;
        hash.update(entries.subarray(fronts.readUInt32LE(row+20)*4,end));
      }
    }
    assert.equal(hash.digest('hex'),expected);
    if(rules.length===2&&rules.includes(isSutroMast)){
      assert.equal(survivors.size,161639);
      const excluded=Array.from({length:f.header.count},(_,i)=>i).filter(i=>!survivors.has(i));
      assert.deepEqual(excluded,[70358,70359,70899,70941,70944,70949]);
      assert.equal(tuples.digest('hex'),'537023389824747074eaf3d5a529eb559f0464ca89b16c41458992ffd9430ab8');
    }
  }
});
