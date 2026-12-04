import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three/build/three.webgpu.js';
import * as TSL from '../vendor/three/build/three.tsl.js';
import harness from './helpers/traffic-harness.cjs';
import { addGoldenGateService } from '../js/sf-golden-gate-traffic.js';

test('Golden Gate service follows the native freeway, slows at booths, includes solid coaches and reduces overnight', async t => {
  const three=new URL('../vendor/three/build/three.webgpu.js',import.meta.url);
  const utils=new URL('../vendor/three/examples/jsm/utils/BufferGeometryUtils.js',import.meta.url);
  const source=readFileSync(utils,'utf8').replace("from 'three'",`from '${three.href}'`);
  const Addons=await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
  const {NYC}=harness.loadTraffic({seed:701,actors:{THREE,Addons}});
  NYC.TSL=TSL;
  NYC.cityUniforms.uInteriorGlow={value:.25};
  const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera();
  function lane(x,z,dx,flag) {
    return {pts:Array.from({length:151},(_,i)=>new THREE.Vector3(x+dx*i,10,z)),speed:20,goldenGate:flag};
  }
  const downtown=lane(0,0,20,false),outbound=lane(-8000,-2097.5,20,true),inbound=lane(-5000,-2103.5,-20,true);
  const traffic=NYC.createHighwayTraffic(scene,[downtown,outbound,inbound]);
  const original=downtown.cars.slice();
  addGoldenGateService(NYC,traffic);
  const local=()=>traffic.cars.filter(c=>c.lane.goldenGate);
  const day=local().length, coaches=local().filter(c=>c.coach);
  const spacing=(outbound.len+inbound.len)/day;
  assert.ok(spacing>=40&&spacing<=60,`daytime mean spacing ${spacing} m per lane`);
  assert.ok(coaches.length>=2&&coaches.length<day/3);
  let atBooth=0,fastest=0;
  for(let i=0;i<1000;i++) {
    traffic.update(.05,null,null,'euc');
    if(i<200)continue;
    for(const c of local())if(Math.hypot(c.x+6523,c.z+2100.5)<12) {
      atBooth++;
      fastest=Math.max(fastest,c.v);
    }
  }
  assert.ok(atBooth&&fastest<6,`booth samples ${atBooth}, maximum ${fastest} m/s`);
  for(const c of coaches) {
    const hits=[];
    traffic.dynamicBodiesNear(c.x,c.z,1,hits);
    assert.ok(hits.includes(c.coachBody)&&!hits.includes(c.dynamicBody));
    assert.ok(c.coachBody.halfLengthMetres>=5.7);
  }
  camera.position.set(0,10,0);
  NYC.cityUniforms.uInteriorGlow.value=1.4;
  for(let i=0;i<3500;i++)traffic.update(.1,null,null,'euc');
  const night=local().length;
  assert.ok(night<day*.6&&night>=coaches.length);
  NYC.cityUniforms.uInteriorGlow.value=.25;
  for(let i=0;i<3500&&local().length<day;i++)traffic.update(.1,null,null,'euc');
  assert.equal(local().length,day);
  assert.deepEqual(downtown.cars.map(c=>original.indexOf(c)),original.map((_,i)=>i));
  const lead=outbound.cars.find(c=>Math.abs(c.x+6500)<900);
  const rider={x:lead.x+28,y:10,z:lead.z,headingY:Math.PI/2,speed:0};
  for(let i=0;i<120;i++)traffic.update(.05,null,rider,'euc');
  assert.ok(lead.x<rider.x-2&&lead.v<1,`approaching car at ${lead.x}, rider at ${rider.x}, speed ${lead.v}`);
  const last=outbound.cars.reduce((a,b)=>a.u>b.u?a:b);
  last.u=outbound.len-.3;last.v=20;last.seg=outbound.pts.length-2;
  const exit=outbound.pts.at(-1);
  camera.position.set(exit.x-15,exit.y+5,exit.z);
  camera.lookAt(exit);camera.updateMatrixWorld(true);
  for(let i=0;i<90;i++)traffic.update(1/30,camera,null,'euc');
  assert.ok(last.u<90,'camera visibility does not hold service at the covered terminus');
  t.diagnostic(JSON.stringify({day,night,coaches:coaches.length,atBooth,fastest}));
});
