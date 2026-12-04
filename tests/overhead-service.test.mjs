import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {baked,useRidingTerrain} from './helpers/overhead-data.mjs';
import landmarks from './helpers/landmarks-build.cjs';
import world from './helpers/ride-world.cjs';

const {NYC:n,context}=landmarks.buildLandmarksHeadless();
for(const name of ['road-network','sf-overhead']) vm.runInContext(readFileSync(new URL(`../js/${name}.js`,import.meta.url),'utf8'),context);
const bin=baked('full'), {positions:p,directions,fittings}=n.readOverhead(bin,false);
const contacts=new Map(),ends=new Map();
const key=(x,z)=>Math.floor(x/16)+':'+Math.floor(z/16);
for(let i=0;i<p.length;i+=6) {
  if(directions[i/6*4+3]!==127) continue;
  for(const j of [i,i+3]) {const id=p.slice(j,j+3).join(':');ends.set(id,(ends.get(id)||0)+1);}
  for(let x=Math.floor(Math.min(p[i],p[i+3])/16);x<=Math.floor(Math.max(p[i],p[i+3])/16);x++)
    for(let z=Math.floor(Math.min(p[i+2],p[i+5])/16);z<=Math.floor(Math.max(p[i+2],p[i+5])/16);z++) {
      const k=x+':'+z;if(!contacts.has(k)) contacts.set(k,[]);contacts.get(k).push(i);
    }
}
// A rail contact or a lone strand cannot supply a trolleybus. Identify
// the two distinct wires by checking both ends of their parallel segments.
const paired=new Set();
for(const group of contacts.values()) for(const i of group) {
  if(paired.has(i))continue;
  for(const ox of [-16,0,16])for(const oz of [-16,0,16])for(const j of contacts.get(key(p[i]+ox,p[i+2]+oz))||[]) {
    if(i===j)continue;
    if([0,3].every(d=>Math.abs(Math.hypot(p[i+d]-p[j+d],p[i+d+2]-p[j+d+2])-.6)<.025 && Math.abs(p[i+d+1]-p[j+d+1])<.05)) {
      paired.add(i);paired.add(j);break;
    }
  }
}
function close(x,y,z,reach,bus=false) {
  for(const ox of [-16,0,16]) for(const oz of [-16,0,16]) for(const i of contacts.get(key(x+ox,z+oz))||[]) {
    if(bus && !paired.has(i))continue;
    const dx=p[i+3]-p[i],dy=y===null?0:p[i+4]-p[i+1],dz=p[i+5]-p[i+2];
    const ax=x-p[i],ay=y===null?0:y-p[i+1],az=z-p[i+2];
    const t=Math.max(0,Math.min(1,(ax*dx+ay*dy+az*dz)/(dx*dx+dy*dy+dz*dz)));
    if(Math.hypot(ax-t*dx,ay-t*dy,az-t*dz)<=reach) return true;
  }
  return false;
}
function path(pts) {
  const s=[0];for(let i=2;i<pts.length;i+=2)s.push(s.at(-1)+Math.hypot(pts[i]-pts[i-2],pts[i+1]-pts[i-1]));
  function at(d) { d=Math.max(0,Math.min(s.at(-1),d));let i=1;while(i<s.length-1 && s[i]<d)i++;
    const f=(d-s[i-1])/(s[i]-s[i-1]||1);return [pts[2*i-2]+f*(pts[2*i]-pts[2*i-2]),pts[2*i-1]+f*(pts[2*i+1]-pts[2*i-1])]; }
  return {at,length:s.at(-1)};
}
// Reviewed physical obstructions. Bound the exception to this interval and
// service; a future silent omission or expanding an interval must fail.
// No station-length service outages are authorised by a fitted end alone.
const breaks=[
  [false,4.7,545.8,-3.7,554.2,'building wall'], // Howard facade
  [false,201.8,-709.1,209.4,-710.9,'building wall'], // Clay facade
  [false,628.8,-182.5,626.5,-180.8,'landmark:salesforce-park'], // Transit Center opening edge, checked against its world triangles
];
// Trolleybus routes cut back from the edge of the wire survey to their first junction (tools/overhead/route-ends.mjs):
// exempt exactly the recorded chains, each one from an end within 40 m of the survey box (or outside it), at most
// 320 m long, and ending 4 m short of the point nearest a junction.
const routeEnds=JSON.parse(readFileSync(new URL('../tools/overhead/route-ends.json',import.meta.url),'utf8'));
const box=n.GEO.box;
for(const t of routeEnds.trims){
  const [x,z]=t.end;
  assert.ok(Math.min(x-box.x0,box.x1-x,z-box.z0,box.z1-z)<=40 && t.length<=320,`route-end trim ${t.end}`);
  assert.ok(Math.hypot(t.cut[0]-t.junction[0],t.cut[1]-t.junction[1])<=20,`trim ends by its junction ${t.cut}`); // 4 m back, junction within 15 m of the route
}
function trimmed(x,z){
  return routeEnds.trims.some(({chain})=>chain.some((a,i)=>{const b=chain[i+1];if(!b)return false;
    const dx=b[0]-a[0],dz=b[1]-a[1],t=Math.max(0,Math.min(1,((x-a[0])*dx+(z-a[1])*dz)/(dx*dx+dz*dz||1)));
    return Math.hypot(x-a[0]-t*dx,z-a[1]-t*dz)<1;}));
}
function exempt(x,z,bus) {
  if(bus && trimmed(x,z))return true;
  return breaks.some(([rail,ax,az,bx,bz])=>{
    if(rail===bus)return false;
    const dx=bx-ax,dz=bz-az,t=((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz);
    return t>=-.02 && t<=1.02 && Math.hypot(x-ax-t*dx,z-az-t*dz)<(bus?3:1);
  });
}
test('every two metres of electric service has reachable contact',async t=>{
  n.Terrain.patchesEnabled=false;
  const {grade}=world.buildRideWorld(n.buildRoadNetwork(n.BLOCKS.map(b=>({...b,block:b})),[]));
  await useRidingTerrain(n,'full');
  function floor(x,z) {const y=n.Terrain.groundAt(x,z),d=grade.floorAt(x,z,y+12);return d!=null&&d>y+.5?d:y+(n.blockAt(x,z)?n.CURB_H:0);}
  const missed={},examples={},excluded={};let samples=0;
  for(const r of [...n.GEO.transit,...n.GEO.trolley]) {
    if(r.kind==='cablecar') continue;
    const {length,at}=path(r.pts),bus=!r.kind, half=(r.kind==='streetcar'?14.2:23)*.38;
    for(let s=0;s<=length;s+=2) {
      let [x,z]=at(s),ok;
      if(bus) ok=close(x,null,z,9,true); // mapped road centre to curb lane; no simulated trolleybus collector
      else {const a=at(s+half),b=at(s-half),yf=floor(...a),yr=floor(...b),yaw=Math.atan2(a[0]-b[0],a[1]-b[1]);
        const pitch=-Math.atan2(yf-yr,2*half),f=r.kind==='streetcar',h=f?4.55+3*Math.sin(.345):5.595,l=f?-2.6-3*Math.cos(.345):0;
        const y=(yf+yr)/2+h*Math.cos(pitch)-l*Math.sin(pitch),along=h*Math.sin(pitch)+l*Math.cos(pitch);
        x=(a[0]+b[0])/2+Math.sin(yaw)*along;z=(a[1]+b[1])/2+Math.cos(yaw)*along;
        ok=(f?[0]:[-.8,-.4,0,.4,.8]).some(v=>close(x+v*Math.cos(yaw),y,z-v*Math.sin(yaw),.5));}
      samples++;if(!ok && exempt(x,z,bus)){const k=r.name||'trolley';excluded[k]=(excluded[k]||0)+1;continue;}if(!ok){const k=r.name||'trolley';missed[k]=(missed[k]||0)+1;(examples[k]??=[]).length<45 && examples[k].push([+x.toFixed(2),+z.toFixed(2)]);}
    }
  }
  t.diagnostic(JSON.stringify({samples,excluded,missed,examples}));assert.equal(Object.keys(missed).length,0);
});
test('every terminal contact carries identifiable anchored strain hardware',()=>{
  const built=bin.header.stats.resolutions.filter(r=>r.method==='section break');
  assert.deepEqual(built.map(r=>[r.rail,...r.from.concat(r.to).map(n=>+n.toFixed(1)),r.reason]),breaks);
  let missing=0;
  for(const [k,count] of ends) if(count===1) {
    const [x,y,z]=k.split(':').map(Number);
    if(!fittings.some((v,i)=>i%16===12 && Math.hypot(v-x,fittings[i+1]-y,fittings[i+2]-z)<2))missing++;
  }
  assert.equal(missing,0,'unterminated electrical ends');
  assert.equal(bin.header.stats.freeEnds,0,'hardware graph must reach a mast, wall anchor or tunnel roof');
  assert.ok(bin.header.stats.longestArm<=6,'one-mast cantilever exceeds 6 m');
  assert.deepEqual(bin.header.stats.gaps,[],'unmarked intervals between stations');
});
