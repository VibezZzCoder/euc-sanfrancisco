import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/build/three.core.js';
import {actualSignalPlacements,signalSource} from './helpers/sf-signal-heads.mjs';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {SfTerrainSampler} from '../js/sf-terrain-sampler.js';

const distance=(a,b)=>Math.hypot(a.elements[12]-b.elements[12],a.elements[14]-b.elements[14]);
const close=(a,b,label)=>assert.ok(Math.abs(a-b)<1e-9,`${label}: ${a} != ${b}`);
test('every emitted signal connects the pole, crossarm, head stem and lenses after overlap repair',()=>{
  const {mats,metadata}=actualSignalPlacements();
  assert.ok(mats.head.length>1200);
  for(let i=0;i<mats.head.length;i++){
    const arm=mats.arm[i].elements, pole=mats.pole[i].elements, head=mats.head[i].elements;
    const {dx,dz,lx,lz,lanes}=metadata[i];
    const lateral=(head[12]-lx)*-dz+(head[14]-lz)*dx;
    assert.ok(Math.min(...lanes.map(lane=>Math.abs(lane-lateral)))<.01);
    close(head[8],-dx,'driver-facing x');close(head[10],-dz,'driver-facing z');
    assert.ok(Math.hypot(arm[8],arm[10])<=12.001);
    for(let j=0;j<i;j++)if(Math.abs(mats.head[j].elements[13]-head[13])<1.12)assert.ok(distance(mats.head[i],mats.head[j])>=.55);
    for(const [coordinate,axis] of [[12,8],[14,10]]){
      close(arm[coordinate]-arm[axis]/2,pole[coordinate],`pole ${i}`);
      close(arm[coordinate]+arm[axis]/2,head[coordinate],`stem ${i}`);
    }
    assert.ok(arm[13]<=pole[13]+pole[5]/2 && arm[13]>=pole[13]-pole[5]/2);
    assert.ok(arm[13]>=head[13]+.56 && arm[13]<=head[13]+.96);
    assert.deepEqual(head,mats.lens[i].elements);
  }
});

test('published signal and arm faces match native contacts',async t=>{
  const {mats}=actualSignalPlacements();
  const index=1219;
  const root=new URL('../',import.meta.url),read=path=>readFileSync(new URL(path,root),'utf8');
  const mergeCode=read('vendor/three/examples/jsm/utils/BufferGeometryUtils.js').replace("from 'three'",`from '${new URL('vendor/three/build/three.core.js',root).href}'`);
  const {mergeGeometries}=await import(`data:text/javascript;base64,${Buffer.from(mergeCode).toString('base64')}`);
  const workspace=signalSource.slice(signalSource.indexOf('function streetContactsWorkspace()'),signalSource.indexOf('function buildSFStreetDetails'));
  const shapes=signalSource.slice(signalSource.indexOf('  const unitBox ='),signalSource.indexOf('  const plateGeo ='));
  const registration=signalSource.slice(signalSource.indexOf('  const meshContacts ='),signalSource.indexOf("  add(unitCyl, metal, mats.stopPole"));
  assert.ok(workspace.length>0&&shapes.length>0&&registration.length>0);
  const build=placements=>{
    const N={THREE},c=vm.createContext({window:{NYC:N},THREE,mergeGeometries,
      mats:{head:[placements.head[index]],lens:[placements.lens[index]],arm:[placements.arm[index]],pole:[placements.pole[index]],
        lensBase:mats.lensBase.slice(index*3,index*3+3)},group:new THREE.Group(),
      metal:new THREE.MeshBasicMaterial(),housing:new THREE.MeshBasicMaterial(),lensMat:new THREE.MeshBasicMaterial()});
    vm.runInContext(read('js/sf-ride-geometry.js'),c);
    vm.runInContext(workspace+shapes+registration,c);
    const terrain={originX:600,originZ:-200,cell:100,w:2,h:2,heights:new Float64Array([4,4,4,4]),waterLevel:0};
    const sampler=new SfTerrainSampler({city:N,terrain,ride:N.ride,waterAt:()=>false});
    const buffers=new Set();let bytes=0,tops=0;
    for(const b of N.ride.tops){tops+=b.packedTops?b.length:1;for(const v of Object.values(b))if(ArrayBuffer.isView(v)&&!buffers.has(v.buffer)){buffers.add(v.buffer);bytes+=v.buffer.byteLength;}}
    const mesh=c.group.getObjectByName('SignalHeads');c.group.updateMatrixWorld(true);
    return {sampler,mesh,budget:{tops,solids:N.ride.solids.length,prisms:N.ride.prisms.length,typedBytes:bytes},
      arm:c.group.getObjectByName('SignalArms')};
  };
  const world=build(mats), head=mats.head[index].elements;
  const normal=new THREE.Vector3(head[8],0,head[10]);
  const centre=new THREE.Vector3(head[12],head[13],head[14]), origin=centre.clone().addScaledVector(normal,.8);
  const ray=new THREE.Raycaster(origin,normal.clone().negate(),0,1.6);
  const drawn=ray.intersectObject(world.mesh,false)[0]?.distance;
  const physical=world.sampler.raycastObstacle(origin,ray.ray.direction,1.6,0);
  assert.ok(Number.isFinite(drawn)&&Number.isFinite(physical)&&Math.abs(physical-drawn)<.001);
  // The crossarm still meets the pole after the head-separation pass.
  const arm=mats.arm[index].elements,pole=mats.pole[index].elements;
  const below=new THREE.Vector3(pole[12]+arm[8]*.04,arm[13]-1,pole[14]+arm[10]*.04),up=new THREE.Vector3(0,1,0);
  ray.set(below,up);
  const armHit=ray.intersectObject(world.arm,false)[0]?.distance;
  const armSolid=world.sampler.raycastObstacle(below,up,1.5,0);
  assert.ok(Number.isFinite(armHit)&&Number.isFinite(armSolid)&&Math.abs(armHit-armSolid)<.001);
  t.diagnostic(JSON.stringify(world.budget));
});
