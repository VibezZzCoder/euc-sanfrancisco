import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {siteFixture} from './helpers/downtown.mjs';

// Independent of the baked attachment seats. Decode the rectangles and solid
// outlines used by buildings.js; test endpoints passed to the geometry builder.
function grantWalls() {
  const bytes = readFileSync(new URL('../data/buildings-core.bin', import.meta.url));
  const size = bytes.readUInt32LE(4);
  const header = JSON.parse(bytes.subarray(8,8+size));
  const data = new Float32Array(bytes.buffer,bytes.byteOffset+8+size);
  const masses = data.subarray(header.tableFloats+header.vertexFloats);
  const rings = data.subarray(header.tableFloats);
  const walls=[];
  for(let i=0;i<header.count;i++) {
    const k=i*header.fields.length;
    const [bottom,roof,,start,num,yaw,first,count]=data.subarray(k,k+8);
    if(rings[2*start]<-460 || rings[2*start]>-265 || rings[2*start+1]<-840 || rings[2*start+1]>-170) continue;
    const cs=Math.cos(yaw),sn=Math.sin(yaw);
    function add(poly) {
      for(let j=0;j<poly.length;j++) walls.push({bottom:bottom-3,roof,a:poly[j],b:poly[(j+1)%poly.length]});
    }
    if(!count) add(Array.from({length:num},(_,j)=>[rings[2*(start+j)],rings[2*(start+j)+1]]));
    for(let j=first;j<first+count;j++) {
      const [x,z,w,d]=masses.subarray(4*j,4*j+4);
      add([[-1,-1],[1,-1],[1,1],[-1,1]].map(([u,v])=>[x+u*w*cs/2+v*d*sn/2,z-u*w*sn/2+v*d*cs/2]));
    }
  }
  return walls;
}

test('Grant street mounts meet masonry or their own drawn hangers within 3 cm',()=>{
  const {city,core,group,materials}=siteFixture('sf-chinatown');
  const walls=grantWalls(),factory=city.createLandmarkParts, failures=[];
  let span=0,segments=0,brackets=0,ledgers=0,signs=0;
  const arms=[],tops=[];
  function wall([x,y,z],label) {
    let best=Infinity;
    for(const {bottom,roof,a,b} of walls){
      if(y<bottom || y>roof) continue;
      const dx=b[0]-a[0],dz=b[1]-a[1];
      const t=Math.max(0,Math.min(1,((x-a[0])*dx+(z-a[1])*dz)/(dx*dx+dz*dz||1)));
      best=Math.min(best,Math.hypot(x-a[0]-t*dx,z-a[1]-t*dz));
    }
    if(best>.03) failures.push(`${span}: ${label} ${best.toFixed(3)} m`);
  }
  city.createLandmarkParts=(...args)=>{
    const p=factory(...args),beam=p.beam,add=p.add;
    p.beam=(m,a,b,width,...rest)=>{
      if(width===.035){
        if(segments%6===0){span++;wall(a,'west wire');}
        if(++segments%6===0)wall(b,'east wire');
      } else if(span && width===.09){arms.push([a,b]);wall(a,'sign arm');}
      else if(span && (width===.08 || width===.1 && Math.abs(a[0]-b[0])>1)) {brackets++;wall(a,'bracket');}
      return beam(m,a,b,width,...rest);
    };
    p.add=(m,g,mat,...rest)=>{
      if(span && mat){
        const e=mat.elements;
        if(Math.abs(Math.hypot(e[8],e[9],e[10])-3.86)<.001){
          for(const end of [-.5,.5]) wall([e[12]+e[8]*end,e[13],e[14]+e[10]*end],'awning ledger');
          ledgers++;
        }
        if(g.type==='PlaneGeometry' && g.parameters.height===2.65){
          const top=new core.Vector3(0,1.325,0).applyMatrix4(mat);
          tops.push(top);
          signs++;
        }
      }
      return add(m,g,mat,...rest);
    };
    return p;
  };
  city.buildChinatown(group,materials);
  assert.deepEqual([span,segments,brackets,ledgers,signs],[16,96,64,16,16]);
  for(const [i,top] of tops.entries()) {
    const line=new core.Line3(...arms[i].map(pt=>new core.Vector3(...pt)));
    if(line.closestPointToPoint(top,true,new core.Vector3()).distanceTo(top)>.03) failures.push(`${i+1}: sign to arm`);
  }
  assert.deepEqual(failures,[]);
});

// Hosted signs have no imported street wall. Check their actual backing mesh
// from the visible face, not just a nominal kiosk or gate bounding box.
for(const [module,builder,caption] of [['sf-powell-terminal','buildPowellTerminal','ticket sign'],['sf-chinatown','buildChinatown','two gate plaques']]) {
  test(`${caption} sits on its drawn backing`,()=>{
    const {city,core,group,materials}=siteFixture(module);
    const factory=city.createLandmarkParts,plates=[],solids=[];
    city.createLandmarkParts=(...args)=>{
      const p=factory(...args),add=p.add;
      p.add=(m,g,mat,...rest)=>{
        if(mat && g.type==='PlaneGeometry' && (g.parameters.height===.37 || g.parameters.height===.62)) plates.push([g,mat.clone()]);
        if(mat && g.type==='BoxGeometry') {
          const mesh=new core.Mesh(g,new core.MeshBasicMaterial({side:core.DoubleSide}));
          mesh.matrixWorld.copy(mat);solids.push(mesh);
        }
        return add(m,g,mat,...rest);
      };
      return p;
    };
    city[builder](group,materials);
    assert.equal(plates.length,module==='sf-chinatown'?2:1);
    for(const [geometry,mat] of plates){
      const front=new core.Vector3(0,0,1).transformDirection(mat);
      const print=new core.Mesh(geometry,new core.MeshBasicMaterial({side:core.DoubleSide}));
      print.matrixWorld.copy(mat);
      for(const u of [-.42,-.21,0,.21,.42]) for(const v of [-.42,-.21,0,.21,.42]) {
        const {width,height}=geometry.parameters;
        const start=new core.Vector3(width*u,height*v,0).applyMatrix4(mat).addScaledVector(front,.06);
        const ray=new core.Raycaster(start,front.clone().negate(),0,.12);
        const hits=ray.intersectObjects([print,...solids],false);
        assert.equal(hits[0]?.object===print,true,`${caption}: lettering obscured at ${u}, ${v}`);
        const backing=hits.find(hit=>hit.object!==print);
        assert.ok(backing && backing.distance-hits[0].distance<=.002,`${caption}: unsupported print at ${u}, ${v}`);
      }
    }
  });
}

test('every parasol pole reaches the fabric hub',()=>{
  const {city,group,materials,core}=siteFixture('sf-union-square');
  const factory=city.createLandmarkParts,poles=[],canopies=[];
  city.createLandmarkParts=(...args)=>{
    const p=factory(...args),cyl=p.cyl,lathe=p.lathe;
    p.cyl=(m,x,y,z,b,t,h,...rest)=>{
      if(b===.045 && t===.045) poles.push(new core.Vector3(x,y+h,z));
      return cyl(m,x,y,z,b,t,h,...rest);
    };
    p.lathe=(m,profile,x,y,z,n,...rest)=>{
      if(profile[0][0]===2.12) canopies.push([x,y,z,profile.at(-1)]);
      return lathe(m,profile,x,y,z,n,...rest);
    };
    return p;
  };
  city.buildUnionSquare(group,materials);
  assert.ok(poles.length>=9);assert.equal(poles.length,canopies.length);
  for(const [i,[x,y,z,[r,h]]] of canopies.entries()) {
    assert.ok(Math.hypot(x-poles[i].x,z-poles[i].z)+r<=.047);
    assert.ok(y+h-poles[i].y<=.002,`canopy ${i}: hub floats ${y+h-poles[i].y} m`);
  }
});
