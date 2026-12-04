import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

const aliases = { 'three/webgpu': 'three.webgpu.js', 'three/tsl': 'three.tsl.js' };
registerHooks({ resolve(id, context, next) {
  return aliases[id] ? { url: new URL(`../vendor/three/build/${aliases[id]}`, import.meta.url).href, shortCircuit: true } : next(id, context);
} });
const THREE = await import('three/webgpu');
const { buildParkWoodland } = await import('../js/sf-gg-woodland.js');
const source = readFileSync(new URL('../data/patches/gg-woodland.bin', import.meta.url));
const offset = 8 + source.readUInt32LE(4);
const bin = { header:JSON.parse(source.toString('utf8',8,offset)), offset,
  buf:source.buffer.slice(source.byteOffset,source.byteOffset+source.length) };

for (const light of [false,true]) test(`${light?'Light':'Full'} woodland: every collision ring sits on its drawn trunk at both LODs`, context => {
  const ctx = { fillRect(){}, beginPath(){}, ellipse(){}, fill(){},moveTo(){},lineTo(){},stroke(){} };
  const prev = globalThis.document;
  globalThis.document = { createElement:()=>({getContext:()=>ctx}) };
  context.after(()=>{ if(prev) globalThis.document=prev;else delete globalThis.document; });
  const scene = new THREE.Scene(), trunks = new Map();
  const terrain = (x,z)=>85+.035*x+.018*z;
  const city = { Terrain:{groundAt:terrain}, RideGeometry:{addRegionalPrism(ring,lo,hi){
    const x=Math.round(ring.reduce((sum,p)=>sum+p.x,0)/8), z=Math.round(ring.reduce((sum,p)=>sum+p.z,0)/8);
    const key=`${x}:${z}`;assert.ok(!trunks.has(key),'no duplicate body');trunks.set(key,{ring,lo,hi,hits:0});
  }} };
  const woodland=buildParkWoodland(scene,city,light,bin);scene.updateMatrixWorld(true);
  const mat=new THREE.Matrix4(),point=new THREE.Vector3();
  scene.traverse(o=>{
    if(!o.isInstancedMesh) return;
    if(o.name==='GGP woodland shadow'){
      assert.equal(light,false);assert.equal(o.layers.mask,1<<3);assert.equal(o.castShadow,true);
      assert.equal(o.geometry.attributes.position.count,60);assert.equal(o.parent.castShadow,false);
      assert.equal(o.instanceMatrix,o.parent.instanceMatrix);return;
    }
    const pos=o.geometry.getAttribute('position');
    for(let i=0;i<o.count;i++) {
      o.getMatrixAt(i,mat);mat.premultiply(o.matrixWorld);
      const x=Math.round(mat.elements[12]),z=Math.round(mat.elements[14]),body=trunks.get(`${x}:${z}`);
      assert.ok(body);body.hits++;
      for(let j=0;j<16;j++) {
        point.fromBufferAttribute(pos,j).applyMatrix4(mat);
        assert.ok(Math.abs(point.y-(j<8?body.lo:body.hi))<.002,'trunk tier matches contact height');
        assert.ok(body.ring.some(p=>Math.hypot(p.x-point.x,p.z-point.z)<.002),'drawn trunk corner matches physical corner');
      }
      assert.ok(body.lo<terrain(x,z) && body.hi>terrain(x,z)+2,'buried root and clear upper fork');
    }
  });
  assert.ok(trunks.size>800);assert.ok([...trunks.values()].every(b=>b.hits===(light?1:2)));
  const camera=new THREE.PerspectiveCamera(75,1.5,.1,20000);
  camera.position.set(-5800,100,7500);camera.lookAt(-5800,0,2000);
  woodland.update(camera);
  const distant=scene.getObjectByName('Golden Gate Park woodland').children.filter(o=>o.isInstancedMesh);
  assert.equal(distant.length,3);
  assert.equal(distant.reduce((n,o)=>n+o.count,0),trunks.size);
  for(const mesh of distant){
    assert.equal(mesh.geometry.attributes.position.count/3,8);
    for(let i=0;i<mesh.count;i++){
      mesh.getMatrixAt(i,mat);
      assert.ok(trunks.has(`${Math.round(mat.elements[12])}:${Math.round(mat.elements[14])}`));
    }
  }
  camera.lookAt(-5800,100,10000);woodland.update(camera);
  assert.ok(distant.every(o=>!o.visible && !o.count));
});
