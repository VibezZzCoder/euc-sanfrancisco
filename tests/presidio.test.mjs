// Presidio public grades in the shared four-metre bake and the registered decks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {measureWalk,buildCrossings} from '../js/sf-presidio-crossings.js';
import {postWalks,buildPostApproach} from '../js/sf-presidio-approach.js';
import {streetGraph,createStreetLayer} from '../js/sf-region-streets.js';

function binary(path){
  const bytes=fs.readFileSync(new URL('../data/'+path,import.meta.url)),offset=8+bytes.readUInt32LE(4);
  return {header:JSON.parse(bytes.toString('utf8',8,offset)),buf:bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),offset};
}
const file=binary('light-terrain.bin'),g=file.header.city,grid={...g,heights:new Float32Array(file.buf,file.offset,g.w*g.h)};
const baked=binary('patches/presidio-shelf.bin'),delta=new Int16Array(baked.buf,baked.offset);
const points=JSON.parse(fs.readFileSync(new URL('../js/sf-presidio.js',import.meta.url),'utf8').match(/crissyWalk = (\[[^;]+\]);/)[1]);
const route=measureWalk(points);
function sample(x,z,x0,z0,step,w,h,H){
  const gx=(x-x0)/step,gz=(z-z0)/step,i=Math.min(w-2,Math.floor(gx)),j=Math.min(h-2,Math.floor(gz));
  const a=gx-i,b=gz-j,k=j*w+i;
  return a+b<=1?H[k]+(H[k+1]-H[k])*a+(H[k+w]-H[k])*b:H[k+w+1]+(H[k+w]-H[k+w+1])*(1-a)+(H[k+1]-H[k+w+1])*(1-b);
}
const raw=(x,z)=>sample(x,z,g.x0,g.z0,8,g.w,g.h,grid.heights);
let cursor=0;
const fields=baked.header.tiles.map(([x,z,w,h])=>({x,z,w,h,H:Float32Array.from({length:w*h},(_,i)=>raw(x+4*(i%w),z+4*Math.floor(i/w))+delta[cursor++]/1000)}));
test('every baked bank facet stays within 15 percentage points of the original slope',()=>{
  let worst=0;
  for(const {x,z,w,h,H} of fields){
    for(let j=0;j<h-1;j++)for(let i=0;i<w-1;i++){
      const k=j*w+i;
      const original=[raw(x+4*i,z+4*j),raw(x+4*i+4,z+4*j),
        raw(x+4*i,z+4*j+4),raw(x+4*i+4,z+4*j+4)];
      const finished=[H[k],H[k+1],H[k+w],H[k+w+1]];
      for(const corner of [0,3]){
        const slope=q=>Math.hypot(q[1]-q[corner],q[2]-q[corner])/4;
        worst=Math.max(worst,slope(finished)-slope(original));
      }
    }
  }
  assert.ok(worst<=.15,`worst bank increase: ${100*worst} points`);
});
const earth=(x,z)=>{const f=fields.find(f=>x>=f.x&&x<=f.x+4*(f.w-1)&&z>=f.z&&z<=f.z+4*(f.h-1));return f?sample(x,z,f.x,f.z,4,f.w,f.h,f.H):raw(x,z);};
const layer=createStreetLayer(streetGraph(binary('region/streets.bin')),grid),probe=new Float64Array(5);
function streetRise(west,k){const [x,z]=route.at(west?0:route.length,k);return layer.tile(Math.floor(x/64),Math.floor(z/64)).sample(x,z,probe)[2];}
const city={THREE:{MeshStandardNodeMaterial:class {}},SFWaterfrontKit:{batch:()=>({quad(){},finish:()=>({userData:{}})}),beam(_batch,frame){assert.ok(Number.isFinite(frame.length));},edge:(a,b)=>({length:Math.hypot(a[0]-b[0],a[2]-b[2])})},RideGeometry:{addPrism(){},addTriangles(){}}};
for(const light of [false,true])test((light?'Light':'Full')+' Halleck approach top facets',()=>{
  let stretch=0;
  const hosts={...city,RideGeometry:{addPrism(){},addTriangles(faces){
    const route=postWalks[stretch++];
    let worstAlong=0,worstAcross=0;
    for(let i=0;i<faces.length;i+=9){
      const [x,y,z,bx,by,bz,cx,cy,cz]=faces.subarray(i,i+9);
      const ex=bx-x,ez=bz-z,fx=cx-x,fz=cz-z,det=ex*fz-ez*fx;
      if(Math.abs(det)<1e-6)continue;
      const gx=((by-y)*fz-(cy-y)*ez)/det,gz=(ex*(cy-y)-fx*(by-y))/det;
      let best=Infinity;
      let along,across;
      for(let j=1;j<route.length;j++){
        const [ax,az]=route[j-1],[dx,dz]=[route[j][0]-ax,route[j][1]-az],length=Math.hypot(dx,dz);
        const mx=(x+bx+cx)/3-ax,mz=(z+bz+cz)/3-az;
        const t=Math.max(0,Math.min(1,(dx*mx+dz*mz)/(length*length)));
        const distance=Math.hypot(mx-t*dx,mz-t*dz);
        if(distance<best){best=distance;along=Math.abs(gx*dx+gz*dz)/length;across=Math.abs(gz*dx-gx*dz)/length;}
      }
      worstAlong=Math.max(worstAlong,along);worstAcross=Math.max(worstAcross,across);
    }
    console.log('Halleck',stretch,{worstAlong,worstAcross});
    assert.ok(worstAlong<=.0801&&worstAcross<=.0301);
  }}};
  buildPostApproach(hosts,{quad(){}},earth,(x,z)=>light?0:layer.tile(Math.floor(x/64),Math.floor(z/64)).sample(x,z,probe)[2]);
});
for(const light of [false,true])test((light?'Light':'Full')+' deck gradients and terminal heights',()=>{
  const decks=buildCrossings(city,()=>({quad(){}}),route,earth,streetRise,light);
  for(const {name,stations,rows,start,end} of decks){
    const log=[];let worstAcross=0,worstAlong=0,step=0;
    for(let i=0;i<rows.length;i++){
      const s=stations[i],row=rows[i];let across=0;
      for(let j=1;j<row.length;j++){
        const a=row[j-1],b=row[j];across=Math.max(across,Math.abs(a[1]-b[1])/Math.hypot(a[0]-b[0],a[2]-b[2]));
      }
      if(i)for(let j=0;j<row.length;j++){
        const p=rows[i-1][j],q=row[j];worstAlong=Math.max(worstAlong,Math.abs(p[1]-q[1])/Math.hypot(p[0]-q[0],p[2]-q[2]));
      }
      if(s<=2.5||route.length-s<=2.5)log.push([+s.toFixed(3),+(100*across).toFixed(2)]);
      if(s>=2.5&&route.length-s>=2.5)worstAcross=Math.max(worstAcross,across);
      if(s===0||s===route.length)for(let j=0;j<row.length;j++){
        const [x,y,z]=row[j],k=3-6*j/(row.length-1);step=Math.max(step,Math.abs(y-raw(x,z)-(light?0:streetRise(!s,k))));
      }
    }
    console.log(name,JSON.stringify({start,end,worstAlong,worstAcross,step,taper:log}));
    assert.ok(step<.01&&worstAlong<=.08001&&worstAcross<=.03001,name+' public grade');
  }
});

// Round 2: Main Post walks on the fitted four-metre ground, both tiers (the
// shelf is the same bake on Full and Light), and the drawn walks on it.
import {postPaths,barracks,BARRACKS_YAW,WALK_U,STAIR_V} from '../js/sf-presidio-paths.js';
import {drawWalk,LIFT,rampLengths} from '../js/sf-presidio-walks.js';
const shelfFields=fields.map(({x,z,w,h,H})=>({x0:x,z0:z,nx:w,nz:h,step:4,h:H}));
const land={x0:g.x0,z0:g.z0,step:8,w:g.w,heights:grid.heights};
const spurs=barracks.flatMap(([x,z])=>STAIR_V.map(v=>{
  const c=Math.cos(BARRACKS_YAW),s=Math.sin(BARRACKS_YAW),at=u=>[x+c*u+s*v,z-s*u+c*v];
  return ['spur',1.2,[at(23.05),at(WALK_U-1.2)],0,0];
}));
test('Main Post walks: at most 8% along and 3% across within 40% of the width either side',()=>{
  const report=[];
  for(const [name,half,points,startStreet,endStreet] of [...postPaths,...spurs]){
    const RL=rampLengths(points,half,earth,[startStreet,endStreet]),axis=measureWalk(points),from=startStreet?RL[0]:0,to=axis.length-(endStreet?RL[1]:0);
    let along=0,across=0;
    for(let s=from;s<=to-.1;s+=.23)for(let k=-.4*2*half;k<=.4*2*half+1e-9;k+=.2){
      const p=axis.at(s,k),q=axis.at(s+.1,k),r=axis.at(s,k+.1),y=earth(...p);
      along=Math.max(along,Math.abs(earth(...q)-y)/Math.hypot(q[0]-p[0],q[1]-p[1]));
      across=Math.max(across,Math.abs(earth(...r)-y)/Math.hypot(r[0]-p[0],r[1]-p[1]));
    }
    report.push([name,+(100*along).toFixed(2),+(100*across).toFixed(2)]);
    assert.ok(along<=.08&&across<=.03,`${name}: ${100*along}% along, ${100*across}% across`);
  }
  console.log('Main Post walk grades (% along, % across):',JSON.stringify(report));
});
test('Main Post walks and the promenade are drawn on the ridden ground, ramps meet the sidewalk',()=>{
  let worst=0,count=0,rampEnd=0,rampAlong=0,rampAcross=0;
  const top=(x,z)=>raw(x,z)+layer.tile(Math.floor(x/64),Math.floor(z/64)).sample(x,z,probe)[2];
  for(const [name,half,points,a,b] of [...postPaths,...spurs]){
    const RL=rampLengths(points,half,earth,[a,b]),tris=[];
    const batch={triangle(p,q,r){tris.push(p,q,r);},quad(p,q,r,s){tris.push(p,q,r,p,r,s);}};
    const ride={addTriangles(f){
      for(let i=0;i<f.length;i+=9){
        const [x,y,z,bx,by,bz,cx,cy,cz]=f.subarray(i,i+9),ex=bx-x,ez=bz-z,fx=cx-x,fz=cz-z,det=ex*fz-ez*fx;
        if(Math.abs(det)<1e-6)continue;
        const gx=((by-y)*fz-(cy-y)*ez)/det,gz=(ex*(cy-y)-fx*(by-y))/det,axis=measureWalk(points);
        const [px,pz]=axis.at(0),[qx,qz]=axis.at(axis.length),L=Math.hypot(qx-px,qz-pz);
        // a ramp is short and straight: its direction is the end segment's
        const n=points.length,ux=(points[n-1][0]-points[n-2][0]),uz=(points[n-1][1]-points[n-2][1]),u=Math.hypot(ux,uz);
        const vx=(points[1][0]-points[0][0]),vz=(points[1][1]-points[0][1]),v=Math.hypot(vx,vz);
        const end=Math.hypot(x-qx,z-qz)<Math.hypot(x-px,z-pz),dx=end?ux/u:vx/v,dz=end?uz/u:vz/v;
        // the rule's width: facets reaching within 40% of the width either side of centre
        const [ex0,ez0]=end?[qx,qz]:[px,pz],lat=Math.min(...[[x,z],[bx,bz],[cx,cz]].map(([X,Z])=>Math.abs((Z-ez0)*dx-(X-ex0)*dz)));
        // facets lying on the sidewalk (the 0.15 m overlap) take the sidewalk's own slope
        const beyond=Math.max(...[[x,z],[bx,bz],[cx,cz]].map(([X,Z])=>(end?1:-1)*((X-ex0)*dx+(Z-ez0)*dz)));
        if(lat>.8*half||beyond>.01)continue;
        rampAlong=Math.max(rampAlong,Math.abs(gx*dx+gz*dz));rampAcross=Math.max(rampAcross,Math.abs(gz*dx-gx*dz));
      }
    }};
    const route=drawWalk(batch,shelfFields,land,earth,points,half,{edge:1,verge:2,body:3,centre:4},{ends:[a?top:null,b?top:null],ride,step:4,sidewalk:(x,z)=>{const v=layer.tile(Math.floor(x/64),Math.floor(z/64)).sample(x,z,probe);return v[1]<=0&&v[0]>=0?earth(x,z)+v[2]:-Infinity;}});
    for(const p of tris){
      if(p[1]<earth(p[0],p[2])-.005)continue; // a ramp's drawn side face
      const s=nearest(route,p[0],p[2]);
      if((a&&s<RL[0]+.01)||(b&&s>route.length-RL[1]-.01)){
        // the outermost row (0.15 m onto the sidewalk) is the sidewalk top
        const proj=(e,q,r)=>{const L=Math.hypot(q[0]-r[0],q[1]-r[1]);return ((p[0]-q[0])*(q[0]-r[0])+(p[2]-q[1])*(q[1]-r[1]))/L;};
        const out0=a?proj(0,points[0],points[1]):-1,out1=b?proj(1,points.at(-1),points.at(-2)):-1;
        if(((a&&s<.01&&out0>.14)||(b&&s>route.length-.01&&out1>.14))&&p[1]>earth(p[0],p[2])-.005)
          rampEnd=Math.max(rampEnd,p[1]-Math.max(earth(p[0],p[2]),top(p[0],p[2]))<-.006?1:0);
        continue;
      }
      worst=Math.max(worst,Math.abs(p[1]-earth(p[0],p[2])-LIFT));count++;
    }
  }
  console.log('walk vertices',count,'worst height off the ground plus lift (m)',worst,'ramp overlap more than 6 mm below the sidewalk (0 = never)',rampEnd,
    'ramp % along/across',+(100*rampAlong).toFixed(2),+(100*rampAcross).toFixed(2));
  assert.ok(worst<1e-3&&rampEnd<1e-3&&rampAlong<=.08&&rampAcross<=.03);
});
function nearest(route,x,z){
  let best=Infinity,at=0;
  for(let i=1;i<route.line.length;i++){
    const a=route.line[i-1],b=route.line[i],dx=b.x-a.x,dz=b.z-a.z,L2=dx*dx+dz*dz;if(!L2)continue;
    const t=Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)/L2)),d=Math.hypot(x-a.x-t*dx,z-a.z-t*dz);
    if(d<best){best=d;at=a.s+(b.s-a.s)*t;}
  }
  return at;
}

// Keep-clear masks for the outer street life: every kerb car and lamp pole found at
// a walk mouth, in the Yacht Road run-out or before a hangar apron (implementer's
// and critic's lists, 2026-11-29) lies inside one; the runtime then drops it.
import {keepClearPolygons} from '../js/sf-presidio-keepclear.js';
import {readLamps} from '../js/sf-outer-lamps.js';
import {readOuterParking} from '../js/sf-outer-parking.js';
test('keep-clear masks cover the listed outer cars and poles',()=>{
  const src=fs.readFileSync(new URL('../js/sf-presidio.js',import.meta.url),'utf8');
  const crissy=JSON.parse(src.match(/crissyWalk = (\[[^;]+\]);/)[1]);
  const polys=keepClearPolygons(crissy,postWalks);
  const inside=(ring,x,z)=>{let hit=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const [a,b]=ring[i],[c,d]=ring[j];
    if((b>z)!==(d>z)&&x<a+(c-a)*(z-b)/(d-b))hit=!hit;}return hit;};
  const kept=(x,z)=>polys.some(r=>inside(r,x,z));
  const listed=[[-4869.1,-1459.3],[-4633.9,-1721.2],[-4923.4,-1440.4],[-4989.6,-1330.7],[-4927.4,-1468.6],
    [-4826.4,-1443.6],[-4969.6,-1345.0],[-4966.4,-1350.2],[-4926.6,-1435.2],[-4986.5,-1335.9],[-5055.8,-1221.1],
    [-5052.7,-1226.3],[-4632.9,-1719.8],[-4630.1,-1710.4],[-4636.1,-1709.2],[-4050.7,-1969.5],[-4056.4,-1967.5],
    [-4044.9,-1971.6],[-5703.23,-1640.04],[-5695.26,-1640.05],[-5689.28,-1638.82],[-5683.30,-1637.60],
    [-5622.79,-1623.56],[-5629.52,-1626.57],[-5623.55,-1625.35],[-5617.57,-1624.12],[-5611.59,-1622.90],
    [-5609.63,-1632.49],[-5701.23,-1641.27],[-5605.62,-1621.67],[-4925.77,-1475.36],[-4050.67,-1969.53]];
  const missed=listed.filter(([x,z])=>!kept(x,z));
  const bin=name=>{const d=fs.readFileSync(new URL(`../data/region/${name}`,import.meta.url)),o=8+d.readUInt32LE(4);
    return {header:JSON.parse(d.toString('utf8',8,o)),offset:o,buf:d.buffer.slice(d.byteOffset,d.byteOffset+d.length)};};
  const lamps=readLamps(bin('lamps.bin')),cars=readOuterParking(bin('parking-outer.bin'));
  const count=set=>{let n=0;for(let i=0;i<set.count;i++)if(kept(set.x[i],set.z[i]))n++;return n;};
  console.log('keep-clear masks',polys.length,'listed places',listed.length,'missed',JSON.stringify(missed),
    'baked lamps inside',count(lamps),'baked car slots inside',count(cars));
  assert.deepEqual(missed,[]);
  // The masks are registered after the street-tree pass and do not act on trees:
  // no regional tree (inventory after the baked street-tree edits, as the outer
  // bake reads it) stands inside one.
  const trees=bin('trees.bin'),T=new Float32Array(trees.buf,trees.offset).slice(),edits=bin('street-trees.bin'),ops=new Int32Array(edits.buf,edits.offset);
  for(let j=0;j<ops.length;j+=3){const k=ops[j]*4;if(ops[j+1]===0x7fffffff){T[k]=NaN;continue;}T[k]=ops[j+1]/100;T[k+2]=ops[j+2]/100;}
  const inside_trees=[];for(let k=0;k<T.length;k+=4)if(Number.isFinite(T[k])&&kept(T[k],T[k+2]))inside_trees.push([T[k],T[k+2]]);
  console.log('regional trees inside the keep-clear masks',inside_trees.length);
  assert.deepEqual(inside_trees,[]);
  // nothing on the Parade lawn's interior or the promenade's middle is masked
  assert.ok(!kept(-4935,-1352)&&!kept(-5450,-1765));
});
