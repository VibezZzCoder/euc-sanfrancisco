import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';

function binary(name) {
  const file = new URL(`../data/${name}.bin`,import.meta.url);
  const raw = readFileSync(file);
  const end = 8 + raw.readUInt32LE(4);
  return {file,raw,header:JSON.parse(raw.subarray(8,end)),payload:raw.subarray(end)};
}

test('street overlays ship losslessly and apply only to ordered in-bounds mask cells', () => {
  const street = binary('street-surfaces'), ground = binary('groundmask-core');
  assert.ok(gunzipSync(readFileSync(new URL(`${street.file.href}.gz`))).equals(street.raw));
  const mask = Buffer.from(ground.payload), counts = [0,0];
  let previous = 0;
  const runs = street.header.runs;
  for (let i = 0; i < runs.length; i += 3) {
    const start = runs[i], length = runs[i+1], material = runs[i+2];
    assert.ok(start >= previous && length > 0 && start+length <= mask.length);
    assert.ok(material === 0 || material === 1);
    mask.fill(material,start,start+length);
    previous = start+length;
    counts[material] += length;
  }
  assert.deepEqual(counts,[16000,51722]);
  const {originX,originZ,w} = ground.header;
  const buchanan = Math.floor(918-originZ)*w + Math.floor(-2351-originX);
  assert.equal(ground.payload[buchanan],2);
  assert.equal(mask[buchanan],0);
  assert.equal(street.payload.length,5184*6);
  assert.equal(street.header.pinched.length,58);
});

test('Mission Bay walking strips have closed curb faces and pavement tops, leaving Fifth Street open', t => {
  const {header} = binary('street-surfaces');
  const c = vm.createContext({window:{NYC:{}}});
  vm.runInContext(readFileSync(new URL('../js/drape.js',import.meta.url),'utf8'),c);
  vm.runInContext(readFileSync(new URL('../js/world-collision.js',import.meta.url),'utf8'),c);
  const D = c.window.NYC.Drape, ground = ()=>0;
  const normal = (x,z,out)=>Object.assign(out,{x:0,y:1,z:0});
  let faces = 0, walls = 0, area = 0, fifthEdge = false;
  for (const flat of header.verges) {
    const ring = [];
    for (let i=0;i<flat.length;i+=2) ring.push({x:flat[i],z:flat[i+1]});
    area+=Math.abs(ring.reduce((sum,p,i)=>{
      const q=ring[(i+1)%ring.length];
      return sum+p.x*q.z-q.x*p.z;
    },0))/2;
    assert.equal(c.window.NYC.WorldCollision.inside({x:826.25,z:2178.95},ring),false);
    // Former sidewalk strips passed through all three of these points in
    // Chase Center's mapped glass drum, absent from the generic mass table.
    for (const [x,z] of [[1287.09,2264.36],[1278.99,2268.63],[1285.20,2350.54],
      [510.73,1584.77], [1106.7,1781.4], [534.09,2478.3]]) {
      assert.equal(c.window.NYC.WorldCollision.inside({x,z},ring),false);
    }
    const dense = D.densify(ring,2), top={pos:[],nrm:[],idx:[]}, wall={pos:[],nrm:[],idx:[]};
    D.polygon(dense,ground,normal,.15,top);
    D.wall(dense,ground,-.3,.15,wall);
    assert.ok(top.idx.length>0 && wall.idx.length>0);
    for(const {x,z} of dense) if(Math.hypot(x-826.25,z-2178.95)<6) fifthEdge=true;
    faces+=top.idx.length/3;
    walls+=wall.idx.length/3;
  }
  assert.ok(area>45000,`Only ${area} square metres of walking bands survived clipping`);
  assert.ok(fifthEdge);
  t.diagnostic(`${faces} top facets and ${walls} wall facets in the new sidewalk outlines (flat test surface)`);
});
