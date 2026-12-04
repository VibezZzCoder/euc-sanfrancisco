import assert from 'node:assert/strict';
import fs from 'node:fs';
import {gunzipSync} from 'node:zlib';
import test from 'node:test';
import {installPacificShelf} from '../js/sf-ocean-ground.js';

function binary(name){
  const file=fs.readFileSync(new URL('../data/'+name,import.meta.url));
  const offset=8+file.readUInt32LE(4);
  return {header:JSON.parse(file.subarray(8,offset)),buf:file.buffer.slice(file.byteOffset,file.byteOffset+file.length),offset};
}
function land(){
  const b=binary('light-terrain.bin'),g={...b.header.city};
  g.heights=Float32Array.from(new Float32Array(b.buf,b.offset,g.w*g.h));
  return g;
}

test('the delivery copy installs the Pacific shelf on the native grid and returns seven mouths',()=>{
  const g=land(),shelf=binary('patches/ocean-ground.bin');
  assert.deepEqual(gunzipSync(fs.readFileSync(new URL('../data/patches/ocean-ground.bin.gz',import.meta.url))),Buffer.from(shelf.buf));
  const before=Float32Array.from(g.heights);
  const mouths=installPacificShelf(g,shelf);
  assert.deepEqual(mouths.map(m=>m.cnn),[10544000,2694000,3516000,5956000,7549000,8387102,6437101]);
  // The four single crossings own the street's outer width beyond the greenway.
  for(const m of mouths.slice(1,5)){
    assert.ok(m.single && m.left>=m.curb[0] && m.right>=m.curb[1] && m.length>12,`mouth ${m.cnn}`);
  }
  assert.equal(mouths[5].arms.length,2);assert.equal(mouths[6].arms.length,4);
  let changed=0;
  for(let i=0;i<g.heights.length;i++)if(g.heights[i]!==before[i])changed++;
  assert.equal(changed,shelf.header.count);
});

test('fixed street sections keep their surveyed native vertices',()=>{
  const g=land(),before=Float32Array.from(g.heights),shelf=binary('patches/ocean-ground.bin');
  const mouths=installPacificShelf(g,shelf);
  // Every vertex of a triangle that reaches 2 m outward of a seam, over the arm's width.
  for(const m of mouths)for(const a of m.arms??[m]){
    const [cx,cz]=a.seam,[ux,uz]=a.inward;
    for(let s=-a.left;s<=a.right;s+=1){
      const x=cx-2*ux-s*uz,z=cz-2*uz+s*ux;
      const u=(x-g.x0)/g.step,v=(z-g.z0)/g.step,i=Math.floor(u),j=Math.floor(v);
      // The triangle (NE-SW diagonal) that carries this point of the street.
      const corners=u-i+v-j<=1?[j*g.w+i,j*g.w+i+1,(j+1)*g.w+i]:[(j+1)*g.w+i+1,(j+1)*g.w+i,j*g.w+i+1];
      for(const k of corners)
        assert.equal(g.heights[k],before[k],`arm ${a.cnn} at s=${s}`);
    }
  }
});

test('a truncated payload is rejected before the grid is changed',()=>{
  const g=land(),shelf=binary('patches/ocean-ground.bin');
  const first=new DataView(shelf.buf).getUint32(shelf.offset,true),original=g.heights[first];
  shelf.buf=shelf.buf.slice(0,-2);
  assert.throws(()=>installPacificShelf(g,shelf),/payload length/);
  assert.equal(g.heights[first],original);
});
