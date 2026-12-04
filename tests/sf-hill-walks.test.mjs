import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import * as THREE from '../vendor/three/build/three.core.js';
import {readBin} from './helpers/runtime-region.cjs';
import {fileURLToPath} from 'node:url';

test('mapped hill flights ride continuous support beside surveyed garden banks; treads are presentation only', t => {
  const root = new URL('../',import.meta.url), city = {}, window = {NYC:city};
  const load = name => readFileSync(new URL(`js/${name}.js`,root),'utf8');
  for(const name of ['sf-geodata','city-config','terrain','sf-ride-geometry','sf-stairs'])new Function('window',load(name))(window);
  const {header,ab} = readBin(fileURLToPath(new URL('data/terrain-core.bin',root)));
  city.Terrain.load(header,new Uint16Array(ab,0,header.w*header.h));
  const src=load('sf-ground'), begin=src.indexOf('function buildHillWalks'), end=src.indexOf('function buildSFGround');
  const group=new THREE.Group(), mat=new THREE.MeshBasicMaterial();
  new Function('window','THREE','GEO','Terrain','CURB_H','group','mat',
    src.slice(begin,end)+'\nbuildHillWalks(group,mat);')(window,THREE,city.GEO,city.Terrain,city.CURB_H,group,mat);
  const inclines=city.ride.tops.filter(t=>t.source==='hill-incline');
  const vertices=group.getObjectByName('HillWalkLandings').geometry.attributes.position;
  const count=vertices.count/6;
  assert.ok(inclines.length>0 && count>0);
  assert.ok(inclines.every(t=>t.replacesTerrain));
  assert.ok(!city.ride.prisms.some(t=>t.source==='hill-walk'));
  assert.ok(!city.ride.tops.some(t=>t.source==='hill-walk'));
  assert.ok(!group.getObjectByName('HillWalkWheelChannel'));
  for(const [a,b,ni,,,,,flags] of city.GEO.roadGraph.links){
    const g=city.GEO.roadGraph;
    if(!(flags&8)||!['FILBERT ST','GREENWICH ST'].includes(g.names[ni])||g.nodes[2*a]<-450||g.nodes[2*a]>=0)continue;
    for(const node of [a,b]){
      const x=g.nodes[2*node],z=g.nodes[2*node+1];
      const face=inclines.find(t=>t.poly.some((p,i)=>{
        const q=t.poly[(i+1)%t.poly.length];return Math.hypot((p.x+q.x)/2-x,(p.z+q.z)/2-z)<.001;
      }));
      assert.ok(face,`missing support at ${node}`);
      const p=face.plane,y=p?p.y+p.dx*(x-p.x)+p.dz*(z-p.z):face.top;
      assert.ok(Math.abs(y-city.Terrain.groundAt(x,z)-(city.blockAt(x,z)?city.CURB_H:0))<.145);
    }
  }
  const posts = group.getObjectByName('HillWalkRailPosts');
  assert.equal(posts.count+group.getObjectByName('FilbertPaintedPosts').count,city.ride.solids.filter(b=>b.source==='hill-post').length);
  assert.ok(posts.count>0 && group.getObjectByName('HillWalkHandrails').geometry.index.count>0);
  const cheeks=city.ride.prisms.filter(b=>b.source==='hill-cheek');
  assert.ok(cheeks.length>0 && cheeks.length<count*2);
  const banks=group.children.filter(m=>m.name==='FilbertGardenBank');
  const faces=city.ride.tops.filter(t=>t.source==='filbert-garden-bank');
  let index=0;
  for(const mesh of banks){
    const p=mesh.geometry.attributes.position;
    for(let k=0;k<mesh.geometry.index.count;k+=3){
      const face=faces[index++];assert.ok(face.replacesTerrain);
      for(let j=0;j<3;j++){
        const n=mesh.geometry.index.array[k+j],x=p.getX(n),z=p.getZ(n);
        assert.ok(face.poly.some(v=>v.x===x && v.z===z));
        const plane=face.plane;
        const y=plane?plane.y+plane.dx*(x-plane.x)+plane.dz*(z-plane.z):face.top;
        assert.ok(Math.abs(y-p.getY(n))<.00001);
      }
    }
  }
  assert.equal(index,faces.length);assert.ok(index>0);
  assert.equal(city.filbertTreeSites.filter(t=>t.scale>=.58).length,2);
  for(const site of city.filbertTreeSites){
    assert.ok(!inclines.some(t=>t.poly.every((a,i)=>{
      const b=t.poly[(i+1)%t.poly.length];return (b.z-a.z)*(site.x-a.x)-(b.x-a.x)*(site.z-a.z)>=0;
    })),`tree in walking strip at ${site.x},${site.z}`);
  }
  const contacts=city.ride.solids.filter(b=>['filbert-trestle','hill-post'].includes(b.source));
  const inspect=new THREE.Matrix4(),v=new THREE.Vector3();
  for(const name of ['FilbertTimberFrame','FilbertPaintedPosts']){
    const mesh=group.getObjectByName(name);
    for(let i=0;i<mesh.count;i++){
      mesh.getMatrixAt(i,inspect);
      if(Math.abs(inspect.elements[1])+Math.abs(inspect.elements[4])+Math.abs(inspect.elements[6])>.0001)continue;
      v.setFromMatrixPosition(inspect);
      if(name==='FilbertTimberFrame' && Math.abs(inspect.elements[0]-.105)>.00001)continue;
      assert.ok(contacts.some(b=>Math.hypot(b.centre.x-v.x,b.centre.y-v.y,b.centre.z-v.z)<.0001 &&
        Math.abs(b.halfExtents.y*2-inspect.elements[5])<.0001));
    }
  }
  const normals = group.getObjectByName('HillWalkLandings').geometry.attributes.normal;
  for(let i=0;i<normals.count;i++) assert.equal(normals.getY(i),1);
  t.diagnostic(`${posts.count} solid posts, ${city.ride.solids.filter(b=>b.source==='hill-rail').length} sloped rail contact segments`);
  let worst=0,matches=0;
  for(let k=6;k<vertices.count;k+=6){
    if(Math.hypot(vertices.getX(k)-vertices.getX(k-1),vertices.getZ(k)-vertices.getZ(k-1))>.01)continue;
    worst=Math.max(worst,Math.abs(vertices.getY(k)-vertices.getY(k-1)));matches++;
  }
  assert.ok(matches>=count-7);
  assert.ok(worst<=.14002,`adjacent tread rise ${worst} m`);
  t.diagnostic(`${count} drawn treads, ${inclines.length} incline facets, ${worst} m maximum rise`);
  assert.ok(group.getObjectByName('ChestnutSidewalk'));
  assert.ok(city.ride.tops.some(t=>t.source==='residential-walk'));
  assert.ok(worst<=.15);
});
