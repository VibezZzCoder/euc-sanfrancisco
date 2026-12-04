import test from 'node:test';
import assert from 'node:assert/strict';
import { openSync, readSync, closeSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { grading } from '../js/sf-twin-peaks-grading.js';
import { routes, terrace, buildPeakField, height } from '../js/sf-twin-peaks-field.js';
import { createTwinPeaksOwnership } from '../js/sf-twin-peaks-ownership.js';

test('regional ownership follows the footprint and clips only paint inside site surfaces',()=>{
  const site=createTwinPeaksOwnership();
  assert.ok(site.building(-3948,3790.8,39.7,19.5,-.5996));
  assert.ok(site.footprint([[-3951,3786],[-3945,3787],[-3946,3792],[-3952,3791]]));
  assert.ok(!site.footprint([[-4400,3790],[-4395,3791],[-4395,3796],[-4400,3795]]));
  const passage=site.paint(-4430,3790,1,0,0,700);
  assert.equal(passage[0][0],0);
  assert.equal(passage.at(-1)[1],700);
  assert.ok(passage.some(([lo,hi])=>lo<482&&482<hi)); // interior is no longer public pavement
});

// Read only the site from the committed 8 m source. A failed comparison must
// never stringify the city's entire height array in a Node assertion diff.
const fd=openSync(new URL('../data/light-terrain.bin',import.meta.url),'r');
const read=(offset,n)=>{const b=Buffer.alloc(n);assert.equal(readSync(fd,b,0,n,offset),n);return b;};
const headerLength=read(4,4).readUInt32LE();
const manifest=JSON.parse(read(8,headerLength)),base=manifest.city;
const land={x0:-4424,z0:3496,step:8,w:93,h:123,heights:new Float32Array(93*123)};
for(let j=0;j<land.h;j++){
  const k=(land.x0-base.x0)/8+((land.z0-base.z0)/8+j)*base.w;
  const row=read(8+headerLength+manifest.layout.city.offset+k*4,land.w*4);
  for(let i=0;i<land.w;i++)land.heights[j*land.w+i]=row.readFloatLE(i*4);
}
closeSync(fd);
const {field,lines}=buildPeakField(land);
test('source-data check: regenerate the 2 m USGS cut and DataSF lines', {
  skip:process.env.SF_CHECK_TWIN_PEAKS_DATA!=='1' && 'requires raw data and city-data tools'
},()=>{
  const cwd=new URL('../',import.meta.url);
  execFileSync(process.execPath,['tools/dem-patch.mjs','--rect','-4416,3504,-3696,4464',
    '--cell','2','--out','data/patches/twin-peaks.bin','--check'],{cwd});
  execFileSync(process.execPath,['tools/build-twin-peaks-lines.mjs','--check'],{cwd});
});
test('the shipped Full grid matches the surrounding triangles all around its perimeter',()=>{
  const bytes=readFileSync(new URL('../data/patches/twin-peaks.bin',import.meta.url));
  const size=bytes.readUInt32LE(4),header=JSON.parse(bytes.subarray(8,8+size));
  const samples=new Uint16Array(bytes.buffer,bytes.byteOffset+8+size,header.w*header.h);
  const h=Float32Array.from(samples,v=>header.minH+v*header.scale);
  const dem={x0:header.originX,z0:header.originZ,nx:header.w,nz:header.h,step:header.cell,h};
  buildPeakField(land,dem);
  const check=(x,z)=>assert.ok(Math.abs(height(dem,x,z)-height(land,x,z))<.001,`seam at ${x},${z}`);
  for(let z=3504;z<=4464;z+=.5){check(-4416,z);check(-3696,z);}
  for(let x=-4416;x<=-3696;x+=.5){check(x,3504);check(x,4464);}
  const works=new Map(grading.map(([x,z,mm])=>[(x-dem.x0)/2+(z-dem.z0)/2*dem.nx,mm/1000]));
  for(let j=8;j<dem.nz-8;j++)for(let i=8;i<dem.nx-8;i++){
    const k=i+j*dem.nx;
    assert.equal(h[k],Math.fround(works.get(k)??(header.minH+samples[k]*header.scale)));
  }
});
test('the finished promenade and circulating lane follow their grade limits',()=>{
  const bytes=readFileSync(new URL('../data/patches/twin-peaks.bin',import.meta.url));
  const size=bytes.readUInt32LE(4),header=JSON.parse(bytes.subarray(8,8+size));
  const samples=new Uint16Array(bytes.buffer,bytes.byteOffset+8+size,header.w*header.h);
  const dem={x0:header.originX,z0:header.originZ,nx:header.w,nz:header.h,step:header.cell,
    h:Float32Array.from(samples,v=>header.minH+v*header.scale)};
  const {lines}=buildPeakField(land,dem);
  for(const [points,half,crossfall] of [[terrace,3.9,false],[lines[6].points,1.5,true]]){
    for(let i=1;i<points.length;i++){
      const [x,z]=points[i-1],dx=points[i][0]-x,dz=points[i][1]-z,length=Math.hypot(dx,dz);
      if(!length)continue;
      for(let step=0;step<=Math.ceil(2*length);step++)for(let u=-half;u<=half;u+=.25){
        const t=step/Math.ceil(2*length),px=x+t*dx-u*dz/length+.00001,pz=z+t*dz+u*dx/length+.00002;
        const h=height(dem,px,pz),gx=(height(dem,px+.000001,pz)-h)*1e6,gz=(height(dem,px,pz+.000001)-h)*1e6;
        const grade=crossfall?Math.abs(gz*dx-gx*dz)/length:Math.hypot(gx,gz);
        assert.ok(grade<=(crossfall?.08:.1),`grade ${grade} at ${px},${pz}`);
      }
    }
  }
});
test('a measured patch retains its native samples and triangle planes without regrading',()=>{
  const samples=new Float32Array(21*21).fill(10);
  const i=10*21+10;
  samples[i+1]=12;samples[i+21]=14;samples[i+22]=20;
  const measured={x0:10,z0:20,step:2,nx:21,nz:21,h:samples};
  const regional={...measured,h:new Float32Array(samples.length).fill(8)};
  const {field}=buildPeakField(regional,measured);
  assert.equal(field.h,measured.h);
  assert.equal(height(field,30.5,40.5),11.5);
  assert.equal(height(field,31.5,41.5),16.5);
  assert.equal(height(field,10,40),8);
});
test('the western and eastern branches reach exactly the same three junctions',()=>{
  for(const [west,east] of [[1,4],[2,5]])for(const i of [0,-1]){
    assert.deepEqual(routes[west][2].at(i),routes[east][2].at(i));
    assert.deepEqual(lines[west].points.at(i),lines[east].points.at(i));
  }
  assert.deepEqual(lines[6].points[0],lines[6].points.at(-1));
});
test('all four DEM boundaries and both approach ends meet across their full width',()=>{
  const check=(x,z)=>assert.ok(Math.abs(height(field,x,z)-height(land,x,z))<.001,`seam at ${x}, ${z}`);
  for(let i=0;i<(field.nx-1)*4;i+=.5)for(const z of [field.z0,field.z0+4*(field.nz-1)])check(field.x0+i,z);
  for(let j=0;j<(field.nz-1)*4;j+=.5)for(const x of [field.x0,field.x0+4*(field.nx-1)])check(x,field.z0+j);
  for(const [line,first] of [[lines[0],true],[lines[3],false]]){
    const a=line.points.at(first?0:-1),b=line.points.at(first?1:-2),dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
    for(let offset=-3.7;offset<=3.7;offset+=.1)assert.ok(Math.abs(height(field,a[0]-dz/len*offset,a[1]+dx/len*offset)
      -height(land,a[0]-dz/len*offset,a[1]+dx/len*offset))<.04);
  }
});
test('grade and crossfall across boulevard, parking loop and summit trails',t=>{
  for(const l of lines) {
    let grade=0,cross=0;
    for(let i=1;i<l.points.length;i++){
      const a=l.points[i-1],b=l.points[i],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz),ux=dx/len,uz=dz/len;
      for(let s=0;s<len;s+=1)for(const side of [-.35,0,.35]){
        const x=a[0]+ux*s-uz*side*l.width,z=a[1]+uz*s+ux*side*l.width;
        grade=Math.max(grade,Math.abs(height(field,x+ux*.5,z+uz*.5)-height(field,x-ux*.5,z-uz*.5)));
        cross=Math.max(cross,Math.abs(height(field,x-uz*.5,z+ux*.5)-height(field,x+uz*.5,z-ux*.5)));
      }
    }
    t.diagnostic(`${l.name}: grade ${grade.toFixed(3)}, crossfall ${cross.toFixed(3)}`);
    const loop=l.name.endsWith('west')||l.name.endsWith('east');
    assert.ok(grade<(loop?.05:l.trail?.55:.24),`${l.name} grade ${grade}`);
    assert.ok(cross<(loop?.04:l.trail?.23:l.name==='lookout'?.08:.31),`${l.name} crossfall ${cross}`);
  }
});


test('every marked stall and painted stop sits on a strip below ten percent grade', async t=>{
  const {bays,bayPoint}=await import('../js/sf-twin-peaks-compound.js');
  const bytes=readFileSync(new URL('../data/patches/twin-peaks.bin',import.meta.url));
  const size=bytes.readUInt32LE(4),meta=JSON.parse(bytes.subarray(8,8+size));
  const samples=new Uint16Array(bytes.buffer,bytes.byteOffset+8+size,meta.w*meta.h);
  const dem={x0:meta.originX,z0:meta.originZ,nx:meta.w,nz:meta.h,step:2,h:Float32Array.from(samples,v=>meta.minH+meta.scale*v)};
  for(const ground of [dem,field]){
    let worst=0;
    for(const bay of bays){
      for(let i=0;i<=14;i++)for(let j=0;j<=40;j++){
        const [x,z]=bayPoint(bay,-1.05+i*.15,-3+j*.15);
        const dx=(height(ground,x+.01,z)-height(ground,x-.01,z))/.02;
        const dz=(height(ground,x,z+.01)-height(ground,x,z-.01))/.02;
        worst=Math.max(worst,Math.hypot(dx,dz));
      }
    }
    t.diagnostic(`${ground===dem?'Full':'Light'}: ${bays.length} bays and stops; maximum grade ${worst}`);
    assert.ok(worst<=.1);
  }
});
