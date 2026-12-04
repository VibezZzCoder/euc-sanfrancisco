// Compare the encoded facade entrances to independent regional terrain triangles and neighbour OBBs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const root=new URL('../',import.meta.url);
function binary(name){const bytes=fs.readFileSync(new URL(name,root)),start=8+bytes.readUInt32LE(4);return [JSON.parse(bytes.toString('utf8',8,start)),bytes.subarray(start)];}
const manifest=JSON.parse(fs.readFileSync(new URL('data/region/manifest.json',root)));
const {decodeHouseFronts}=await import('../js/sf-house-data.js');
const [header,packed]=binary('data/region/house-fronts.bin');
const decoded=decodeHouseFronts({header,buf:packed.buffer.slice(packed.byteOffset,packed.byteOffset+packed.length),offset:0});
const fronts=Buffer.from(decoded.buf,decoded.offset);
// The street corrections sit alongside the original data: keep testing the original
// orientation, access and fallback DEM even where the fitted layer supersedes it.

const entries=fronts.subarray(header.stride*header.count),cells=new Map(),boxes=[];
const {w,h,step,x0,z0}=manifest.city,heights=new Float32Array(w*h);
for(const file of manifest.city.files){const [tile,q]=binary(file.url),ix=Math.round((tile.originX-x0)/step),iz=Math.round((tile.originZ-z0)/step);
  for(let j=0;j<tile.h;j++)for(let i=0;i<tile.w;i++)heights[(iz+j)*w+ix+i]=tile.minH+q.readUInt16LE(2*(j*tile.w+i))*tile.scale;
}
function elevation(x,z){const u=(x-x0)/step,v=(z-z0)/step,i=Math.floor(u),j=Math.floor(v),a=u-i,b=v-j,k=j*w+i;
  return a+b<=1?heights[k]+a*(heights[k+1]-heights[k])+b*(heights[k+w]-heights[k]):heights[k+w+1]+(1-b)*(heights[k+1]-heights[k+w+1])+(1-a)*(heights[k+w]-heights[k+w+1]);
}
for(const file of manifest.buildings.files){const [tile,q]=binary(file.url);
  for(let i=0;i<q.length;i+=28){const angle=q.readInt32LE(i+24)*.0001,box={id:boxes.length,x:tile.originX+q.readInt32LE(i)*.1,z:tile.originZ+q.readInt32LE(i+4)*.1,base:q.readInt32LE(i+8)*.1,w:q.readInt32LE(i+16)*.1,d:q.readInt32LE(i+20)*.1,angle,c:Math.cos(angle),s:Math.sin(angle)};boxes.push(box);
    const rx=(Math.abs(box.c)*box.w+Math.abs(box.s)*box.d)/2,rz=(Math.abs(box.s)*box.w+Math.abs(box.c)*box.d)/2;
    for(let x=Math.floor((box.x-rx)/16);x<=Math.floor((box.x+rx)/16);x++)for(let z=Math.floor((box.z-rz)/16);z<=Math.floor((box.z+rz)/16);z++){
      const key=x+','+z;if(!cells.has(key))cells.set(key,[]);cells.get(key).push(box);
    }
  }
}
test('every printed door and garage is grounded at its own opening and opens onto unoccupied space',t=>{
  let blocked=0,badHeight=0,checked=0,rear=0;
  for(const b of boxes){const k=b.id*header.stride,face=fronts[k+2],corner=fronts[k+3],kind=fronts[k+1],span=fronts.readUInt16LE(k+14)*.01;
    const left=fronts.readInt16LE(k+8)*.1,right=fronts.readInt16LE(k+10)*.1;
    const bottom=b.base+Math.min(-1,left,right,fronts.readInt16LE(k+4)*.1,fronts.readInt16LE(k+6)*.1)-.3;
    let entry=header.version>=3?fronts.readUInt32LE(k+20)*4:0;
    for(const turn of corner?[0,corner]:[0]){const side=(face+turn)%4,width=side%2?b.d:b.w,depth=side%2?b.w:b.d,angle=b.angle+side*Math.PI/2,s=Math.sin(angle),c=Math.cos(angle);
      const n=Math.max(1,Math.round(width/((!turn&&span)||(kind===5?18:kind===3||kind===6?11.5:7.62))));
      for(let j=0;j<n;j++,entry+=4){if(entries.length&&!(entries[entry+1]&128)){rear++;continue;}
        for(const [u,offset] of [[.8,0],[.3,2]]){const mirrored=entries.length&&entries[entry+3]>=128,dx=((j+(mirrored?1-u:u))/n-.5)*width;
          const x=b.x+c*dx+s*depth/2,z=b.z-s*dx+c*depth/2;
          const level=entries.length?bottom+((entries.readUInt16LE(entry+offset)&8191)-1024)*.02:b.base+left+(right-left)*(j+.5)/n;
          if(Math.abs(level-elevation(x,z))>.011)badHeight++;
          const px=x+s*.5,pz=z+c*.5;
          if((cells.get(Math.floor(px/16)+','+Math.floor(pz/16))||[]).some(o=>o!==b&&Math.abs((px-o.x)*o.c-(pz-o.z)*o.s)<o.w/2-.01&&Math.abs((px-o.x)*o.s+(pz-o.z)*o.c)<o.d/2-.01))blocked++;
          checked++;
        }
      }
    }
    if(entries.length){const next=b.id+1===boxes.length?entries.length:4*fronts.readUInt32LE(k+header.stride+20);assert.equal(entry,next,`unit range for ${b.id}`);}
  }
  t.diagnostic(JSON.stringify({checked,rear,badHeight,blocked}));assert.equal(blocked,0);assert.equal(badHeight,0);
});

test('outer corners of each entrance land on a native triangle or a supported plinth',async t=>{
  const {entranceTerrain,entranceEnds}=await import('../js/sf-region-houses.js');
  const grid={...manifest.city,heights},ground=(x,z)=>entranceTerrain(grid,x,z);
  let units=0,oldOverHalf=0,worstApron=0,unsupported=0;
  for(const b of boxes){
    const row=b.id*header.stride,kind=fronts[row+1],primary=fronts[row+2],corner=fronts[row+3];
    if(kind>=5)continue;
    let entry=fronts.readUInt32LE(row+20)*4;
    for(const turn of corner?[0,corner]:[0]){
      const face=(primary+turn)%4,width=face%2?b.d:b.w,depth=face%2?b.w:b.d;
      const a=b.angle+face*Math.PI/2,s=Math.sin(a),c=Math.cos(a);
      const span=turn?0:.01*fronts.readUInt16LE(row+14),n=Math.max(1,Math.round(width/(span||(kind===3?11.5:7.62)))),unit=width/n;
      for(let j=0;j<n;j++,entry+=4){
        if(!(entries[entry+1]&128))continue;
        const mirror=entries[entry+3]>>7,offset=(j+.5)*unit-width/2;
        const px=b.x+c*offset+s*depth/2,pz=b.z-s*offset+c*depth/2;
        const y=(along,out)=>elevation(px+c*along+s*out,pz-s*along+c*out);
        const door=(mirror?-.3:.3)*unit,garage=(mirror?.2:-.2)*unit;
        const half=Math.min(1.5,unit*.24),centre=y(door,0);
        if(Math.max(...[-1,1].map(side=>Math.abs(y((mirror?-.26:.26)*unit+side*.13*unit,.34)-centre)))>.5)oldOverHalf++;
        for(const back of [false,true]){
          const edges=entranceEnds(unit,mirror,px,pz,s,c,ground,back);
          for(let side=0;side<2;side++){
            const sign=side*2-1;
            if(edges[side]-.08>y(door+sign*.75,back?0:.72)+.05)unsupported++;
            worstApron=Math.max(worstApron,Math.abs(edges[2+side]+.024-y(garage+sign*half,back?0:.24)));
          }
        }
        units++;
      }
    }
  }
  t.diagnostic(JSON.stringify({units,oldOverHalf,unsupported,worstApron}));
  assert.ok(units>150000&&oldOverHalf>0);assert.equal(unsupported,0);assert.ok(worstApron<.05);
});

test('fitted profile and below-grade repairs are present without altering base facade records',async()=>{
  const {createHash}=await import('node:crypto');
  assert.equal(createHash('sha256').update(fronts).digest('hex'),header.basePayloadSHA256);
  assert.equal(header.active,90065);
  assert.deepEqual([...decoded.drops],[[68874,22],[103229,35]]);
  assert.equal(decoded.drops.has(41527),false);
  assert.equal(decoded.profile.length,4096*Math.ceil(header.units*32/4096));
});

test('native five-station sidewalk at 41527 stays below the visible sill and garage seal',()=>{
  const unit=53385, profile=new DataView(decoded.profile.buffer);
  // Survey of the original source lot beside the live Full sidewalk. The slope is
  // large enough for a single centre sample to fail at both ends of the garage.
  for(const [station,y] of [93.8242583, 93.8519631, 93.8796679, 93.9073728, 93.9313885].entries()){
    const code=profile.getUint16(unit*32+0+2*station,true);
    const gap=93.7200+(code-32768)/80-y;
    assert.ok(gap>=0&&gap<=.02,`sill station ${station}: ${gap}`);
  }
  for(const [station,y] of [93.4802289, 93.5345462, 93.5888635, 93.6431807, 93.697498].entries()){
    const code=profile.getUint16(unit*32+10+2*station,true);
    const gap=93.4400+(code-32768)/80-y;
    assert.ok(gap>=0&&gap<=.02,`garage station ${station}: ${gap}`);
  }
  for(const [station,y] of [93.7952779, 93.8215273, 93.8477767, 93.8740261, 93.8970842].entries()){
    const code=profile.getUint16(unit*32+20+2*station,true);
    const gap=93.7200+(code-32768)/80-y;
    assert.ok(gap>=0&&gap<=.02,`foot station ${station}: ${gap}`);
  }
});
