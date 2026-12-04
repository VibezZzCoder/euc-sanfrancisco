import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { clearsParkRibbons, crossoverMasks } from '../js/sf-gg-crossover.js';

function binary(path) {
  const b=readFileSync(new URL(path,import.meta.url)),off=8+b.readUInt32LE(4);
  return {header:JSON.parse(b.toString('utf8',8,off)),bytes:b.subarray(off)};
}
test('visitor fixtures clear the full ribbon and the JFK underpass owns only the lower level',()=>{
  const {header:{routes}}=binary('../data/patches/gg-woodland.bin');
  assert.equal(clearsParkRibbons(-4606.279,1948.409,.66,routes),false,'sign at the eastern fork would project into the meadow path');
  const angle=Math.atan2(-.666,.746),c=Math.cos(angle),s=Math.sin(angle);
  for(const u of [-3.1,3.1]){
    assert.ok(clearsParkRibbons(-5856+c*u+s*60,2090+s*u-c*60,.36,routes));
  }
  const jfk=routes.find(r=>r.cnn===7540000);
  const masks=jfk.points.slice(1).flatMap((b,i)=>crossoverMasks(jfk.cnn,jfk.points[i],b,jfk.width,()=>73));
  assert.ok(masks.some(m=>m.minY===71 && m.maxY===76.5));
  assert.ok(masks.some(Array.isArray),'outside the bridge JFK owns the full level');
});
test('all park grading collars preserve the surrounding hillside', t=>{
  const {header:{grades}}=binary('../data/patches/gg-woodland.bin');
  const {header:{city},bytes}=binary('../data/light-terrain.bin');
  const edits=new Map(grades), tested=new Set(),w=city.w;
  const before=k=>bytes.readFloatLE(k*4),after=k=>edits.get(k)??before(k);
  const slope=(at,[a,b,c])=>Math.hypot(at(b)-at(a),at(c)-at(a))/city.step;
  let maxRise=0,violations=0;
  for(const k of edits.keys())for(const tl of [k,k-1,k-w,k-w-1]){
    for(const tri of [[tl,tl+1,tl+w],[tl+w+1,tl+w,tl+1]]){
      const key=tri.join(',');if(tested.has(key)||tri.every(i=>edits.has(i))||!tri.some(i=>edits.has(i)))continue;
      tested.add(key);const old=slope(before,tri),now=slope(after,tri);maxRise=Math.max(maxRise,now-old);
      if(now>old+.15||now>.35&&old<=.35)violations++;
    }
  }
  t.diagnostic(`${tested.size} collar triangles, worst rise ${(maxRise*100).toFixed(3)} points, ${violations} violations`);
  assert.equal(violations,0);
  assert.equal(edits.has((2104-city.z0)/8*w+(-5168-city.x0)/8),false,'original 5.75 m fill removed');
});

test('the Academy approach reaches every door sill above the ground and below 8% grade', t=>{
  const {header:{grades}}=binary('../data/patches/gg-woodland.bin');
  const {header:{city},bytes}=binary('../data/light-terrain.bin');
  const edits=new Map(grades),at=k=>edits.get(k)??bytes.readFloatLE(k*4);
  const a=Math.atan2(-.666,.746),c=Math.cos(a),s=Math.sin(a);
  function floor(u,v){
    const x=(-5629+c*u-s*v-city.x0)/8,z=(2108+s*u+c*v-city.z0)/8;
    const i=Math.floor(x),j=Math.floor(z),k=i+j*city.w,fx=x-i,fz=z-j;
    const A=at(k),B=at(k+1),C=at(k+city.w),D=at(k+city.w+1);
    return fx+fz<=1?A+fx*(B-A)+fz*(C-A):D+(1-fx)*(C-D)+(1-fz)*(B-D);
  }
  const centre=floor(0,-64)+.85, toe=floor(12,-99)+.045;let peak=0,minClear=Infinity;
  for(let u=-18;u<=18;u+=3){
    const sill=centre+.025*u,rise=(centre+.025*12-toe)/33;
    peak=Math.max(peak,Math.abs(rise));minClear=Math.min(minClear,sill-floor(u,-64));
    assert.ok(Math.abs(rise)<=.08);assert.ok(sill>=floor(u,-64));
  }
  t.diagnostic(`13 doors, peak approach ${(100*peak).toFixed(2)}%, minimum sill above original floor ${minClear.toFixed(2)} m`);
});
