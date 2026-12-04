// SF Spin-off: EUC Thrills — MIT © 2026 VibezZzCoder.
// Photo-derived fixtures; all horizontal distances and heights in metres.
// References (photographs not distributed with the game): 108, 109, 139, panorama, dolores-top,
// playground-aerial, chapel. Court and playground layouts are estimates.
import * as T from 'three/webgpu';
import { color, mix, smoothstep } from 'three/tsl';
import { hillsPlan } from './sf-hills-plan.js';

const GAUGE = 1.435 / 2, HEAD = .075;
// Registered tops must face up (RideGeometry skips a facet whose normal points down).
function upward(out,a,b,c){
  const ny=(b[2]-a[2])*(c[0]-a[0])-(b[0]-a[0])*(c[2]-a[2]);
  out.push(...a,...(ny>=0?b:c),...(ny>=0?c:b));
}

export function buildHillsFurniture(scene,city,height,rail,paving){
  const kit=city.SFWaterfrontKit,ride=city.RideGeometry;
  const streets=city.DATA.fullRegion?.streets;
  // The phone world (no full region) gets the same places with a lighter dressing: only
  // the palms framing the overlook (with their real fronds; the lowest LOD is a round
  // blob), half the track stations and no sleepers, fewer lamps and benches, no bins.
  const light=!city.DATA.fullRegion;
  const surface=new T.MeshStandardNodeMaterial({vertexColors:true,roughness:.92,side:T.DoubleSide});
  const glass=new T.MeshBasicNodeMaterial();
  glass.colorNode=mix(color(0xaaa78c),color(0xffe3b1).mul(2),smoothstep(.4,1.1,city.cityUniforms.uInteriorGlow));
  // Flush markings on streets and park ground (rails, track bed, patches): drawn
  // in the plane they rest on, ahead of it in depth like the street paint.
  const decal=new T.MeshStandardNodeMaterial({vertexColors:true,roughness:.7,metalness:.15});
  decal.polygonOffset=true;decal.polygonOffsetFactor=-4;decal.polygonOffsetUnits=-4;
  decal.side=T.DoubleSide;
  // Chain link: one translucent screen per site, posts and rails in the batch.
  const linkMaterial=new T.MeshStandardNodeMaterial({color:0x3a4641,roughness:.8,transparent:true,opacity:.42,
    side:T.DoubleSide,depthWrite:false});
  const groups=[];
  const make=(x,z,dx=1,dz=0)=>kit.edge({x,z},{x:x+dx,z:z+dz});
  const bottom=(x,z)=>height(x,z)-.12;
  // Before street publication, a lookup constructs the entire tile. Thousands
  // of rail cross-sections share just a few tiles; release them after the bake.
  const tiles=new Map();
  function constructionTile(tx,tz){
    const key=tx*4096+tz;
    if(!tiles.has(key))tiles.set(key,streets.tile(tx,tz));
    return tiles.get(key);
  }
  const streetHeight=(x,z)=>{const out={height:height(x,z),plane:{dx:0,dz:0}};streets?.apply(x,z,out,constructionTile);return out.height;};
  const medianX=z=>-2140.64+.0757*(z-2688);
  const median=[[medianX(2698)-2,2698],[medianX(2698)+2,2698],[medianX(2729)+2,2729],[medianX(2729)-2,2729]];
  streets?.registry.registerStreetSite({id:'dolores-palm-median',polygon:median,heightAt:height});
  // The J Church right of way crosses the corner of Church Street's raised sidewalk
  // south of 18th Street at road level (shapely: the track corridor of 1.8 m either
  // side, intersected with the sidewalk between kerb and back of walk).
  // The polygon runs 0.7 m on past the back of the walk into the park verge (never into
  // the carriageway) so that no sliver of raised walk survives beside the rails.
  const crossing=[[-2306.11,3063.9],[-2303.77,3067.06],[-2302.29,3069.34],[-2302.82,3062.28],[-2306.6,3057.37]];
  const crossingCuts=[[[-2306.6,3057.37],[-2302.82,3062.28]],[[-2306.11,3063.9],[-2302.29,3069.34]]];
  streets?.registry.registerStreetSite({id:'j-church-crossing',polygon:crossing,heightAt:height});

  // ---- Clearance against the drawn paving, stairs and shelves (plan metres).
  const rings=[];
  for(const part of paving.parts){
    const r=part.ring;let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity;
    for(let i=0;i<r.length;i+=2){x0=Math.min(x0,r[i]);x1=Math.max(x1,r[i]);z0=Math.min(z0,r[i+1]);z1=Math.max(z1,r[i+1]);}
    rings.push({r,x0,z0,x1,z1});
  }
  const keepOut=[];
  for(const site of Object.values(hillsPlan)){
    for(const [a,b] of site.stairs??[])keepOut.push(segmentArea(a,b,1.6));
    for(const t of site.terraces??[])for(let i=1;i<t.length;i++)keepOut.push(segmentArea(t[i-1],t[i],2.0));
  }
  function segmentArea(a,b,half){return {a,b,half};}
  // Map arrivals (sf-destinations.js): a clear 26 m run-out toward the subject and no
  // lamp or bench beside the stand.
  const stands=[[-2765.4,1392,-2702.5,1378],[-2243.8,3346,-1950,2950]];
  for(const [x,z,lx,lz] of stands){
    const d=Math.hypot(lx-x,lz-z);keepOut.push(segmentArea([x,z],[x+(lx-x)/d*27,z+(lz-z)/d*27],2.6));
  }
  const nearStand=(x,z)=>stands.some(([sx,sz])=>Math.hypot(x-sx,z-sz)<9);
  function onPaving(x,z,margin,flights=true){
    for(const {r,x0,z0,x1,z1} of rings){
      if(x<x0-margin||x>x1+margin||z<z0-margin||z>z1+margin)continue;
      let inside=false,best=Infinity;
      for(let i=0,j=r.length-2;i<r.length;j=i,i+=2){
        const ax=r[j],az=r[j+1],bx=r[i],bz=r[i+1];
        if((az>z)!==(bz>z)&&x<ax+(z-az)*(bx-ax)/(bz-az))inside=!inside;
        const dx=bx-ax,dz=bz-az,t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz||1)));
        best=Math.min(best,Math.hypot(x-ax-t*dx,z-az-t*dz));
      }
      if(inside||best<margin)return true;
    }
    if(flights)for(const {a,b,half} of keepOut){
      const dx=b[0]-a[0],dz=b[1]-a[1],t=Math.max(0,Math.min(1,((x-a[0])*dx+(z-a[1])*dz)/(dx*dx+dz*dz)));
      if(Math.hypot(x-a[0]-t*dx,z-a[1]-t*dz)<half+margin)return true;
    }
    return false;
  }

  const plants=[];
  const plant=(x,z,species,scale,yaw=x*.67+z)=>plants.push({x,z,y:height(x,z),species,scale,tier:3,yaw});
  const clearPlant=(x,z,species,scale,yaw)=>{if(!onPaving(x,z,1.1))plant(x,z,species,scale,yaw);};
  // Median palms spaced for the church-front arrival (sf-destinations.js): seen from the
  // stand the crowns fall north of the basilica's north belfry, between its south belfry
  // and the old mission, and south of the old mission's roof (the younger south palm
  // keeps its crown off the south belfry); no trunk before a portal.
  for(const [z,s] of [[2700,1.13],[2707,1.13],[2728,.82]])plant(medianX(z),z,4,s);
  for(const [x,z] of [[-2170,2733],[-2182,2734],[-2197,2730]])plant(x,z,3,.88);
  // Dolores palms (photos 139, dolores-top, panorama): the original ten, a
  // group either side of the overlook framing the view, and rows by the walks.
  if(!light)for(const [x,z] of [[-2253,3344],[-2230,3342],[-2257,3315],[-2207,3334],[-2251,3260],[-2170,3243],[-2158,3125],
    [-2173,3144],[-2184,3163],[-2204,3169]])clearPlant(x,z,4,1.1+.12*Math.sin(x));
  const overlook=[[-2258,3322,1.22],[-2262,3329,1.05],[-2255,3331,1.3],[-2262,3338,1.15],[-2257,3349,.98],
    [-2219,3346,1.25],[-2212,3341,1.08],[-2214,3352,1.18],[-2206,3349,1.3],[-2200,3343,1.02],[-2221,3357,1.1]];
  const rows=[[-2240,3307,1.0],[-2238,3285,1.12],[-2236,3268,1.05],[-2224,3296,1.2],[-2214,3318,1.07],[-2172,3304,1.15],
    [-2165,3290,1.0],[-2168,3315,1.22],[-2166,3328,1.06],
    [-2215,3175,1.1],[-2195,3164,1.2],[-2176,3150,1.05],[-2241,3184,1.15],[-2264,3135,1.12],[-2262,3112,1.02],
    [-2246,3098,1.18],[-2195,3113,1.08],[-2183,3101,1.2]];
  for(const [x,z,s] of light?overlook.slice(0,9):[...overlook,...rows])clearPlant(x,z,4,s,x*1.7+z*.3);
  // Alamo: a few pruned street trees on the park edge, kept out of the arrival's
  // sightline to the row (photo 108 shows them round, clipped and uneven).
  for(const [z,s,yaw] of [[1337,.62,.4],[1350,.74,2.1],[1362,.55,4.0],[1405,.7,1.3],[1417,.6,3.3]]){
    const x=-2745+(z-1331)*13/87-2.6;plant(x,z,3,s,yaw);
  }

  // Reuse the date palm’s actual frond geometry and atlas. These small site
  // stands use the middle silhouette locally and disappear with their site;
  // expanding the citywide tree/shadow batches was expensive even out of view.
  // Broadleaves (Full) since 2026-12-01: the far level now shows the near
  // tree's open crown, while these stand pruned at arm's length (photo 108:
  // round, clipped, uneven); three turned copies of the far crown make the ball,
  // built once per species. The phone world keeps the shared far geometry.
  let clipped=null;
  function clippedCrown(g,species){
    clipped??=new Map();
    if(!clipped.has(species)){
      const parts=[0,1,2].map(k=>g.clone().applyMatrix4(new T.Matrix4().makeRotationY(k*2.1+.3).scale(new T.Vector3(1-.07*k,1-.04*k,1-.07*k))));
      const merged=city.Addons.mergeGeometries(parts,false);
      for(const part of parts)part.dispose();
      merged.computeBoundingBox();merged.computeBoundingSphere(); // (shared like the tree assets: not flagged)
      clipped.set(species,merged);
    }
    return clipped.get(species);
  }
  function plantStand(group,trees,species){
    if(!trees.length)return;
    const assets=city.getTreeAssets(),family=assets.geos[species][0];
    const source=species===4?family[1]:light?family[2]:clippedCrown(family[2],species);
    const geo=new T.BufferGeometry();
    for(const [key,attribute] of Object.entries(source.attributes))geo.setAttribute(key,attribute);
    geo.setIndex(source.index);
    const tint=new T.Color(city.TREE_SPECIES[species].tints[1]),data=new Float32Array(4*trees.length);
    geo.setAttribute('aTreeData',new T.InstancedBufferAttribute(data,4));
    const mesh=new T.InstancedMesh(geo,assets.material,trees.length);
    trees.forEach(({x,y,z,scale,yaw},i)=>{
      const matrix=new T.Matrix4().makeRotationY(yaw).scale(new T.Vector3(scale,scale,scale)).setPosition(x,y,z);
      mesh.setMatrixAt(i,matrix);data.set([tint.r,tint.g,tint.b,species+.19],4*i);
      const e=matrix.elements;
      for(const trunk of family[0].userData.rideTrunk){
        const ring=trunk.outer.map(p=>({x:x+e[0]*p.x+e[8]*p.z,z:z+e[2]*p.x+e[10]*p.z}));
        ride.addPrism(ring,y+scale*trunk.minY,y+scale*trunk.maxY,{surface:'wood'});
      }
    });
    mesh.receiveShadow=true;group.add(mesh);
  }

  // Public flights: treads drawn only, ridden on one smooth support along the
  // nosing line (sf-stairs). Each flight starts on its walk or shelf and ends on
  // its landing or the back of the public sidewalk.
  function stairs(batch,a,b){
    const f=make(...a,b[0]-a[0],b[1]-a[1]),L=f.length,n=Math.max(4,Math.round(L/.32)),half=1.45;
    const g=(i,side)=>{const [x,,z]=f.at(L*Math.min(i,n)/n,0,side*half);return streetHeight(x,z);};
    // Nosing heights on each cheek: clear of the ground under the whole tread they
    // front, the last one 2 cm over the landing. Mid-flight treads are level across;
    // within 1.5 m of either end they lean to the cross-slope of what they meet.
    const nose=[];
    for(let i=0;i<=n;i++){
      const l=Math.max(g(i,-1),g(i+1,-1))+.02,r=Math.max(g(i,1),g(i+1,1))+.02,level=Math.max(l,r);
      const w=Math.max(0,1-Math.min(i,n-i)*L/n/1.5);
      nose.push([level+(l-level)*w,level+(r-level)*w]);
    }
    const p=(i,side,y)=>f.at(L*i/n,y,side*half),support=[];
    for(let i=0;i<n;i++){
      const [l,r]=nose[i],[l1,r1]=nose[i+1];
      const top=[p(i,-1,l),p(i,1,r),p(i+1,1,r),p(i+1,-1,l)];
      batch.quad(...top,0xb4afa3);
      batch.quad(p(i,-1,l+.002),p(i,1,r+.002),f.at(L*i/n+.05,r+.002,half),f.at(L*i/n+.05,l+.002,-half),0x8f8a7f);
      batch.quad(p(i+1,-1,l),p(i+1,1,r),p(i+1,1,r1),p(i+1,-1,l1),0x9d988c);
      for(const [side,y] of [[-1,l],[1,r]]){
        const q0=p(i,side,y),q1=p(i+1,side,y);
        batch.quad(q0,q1,[q1[0],bottom(q1[0],q1[2]),q1[2]],[q0[0],bottom(q0[0],q0[2]),q0[2]],0x8b867a);
      }
      city.sfStairs.remember(top.map(([x,,z])=>({x,z})),Math.max(l,r));
      upward(support,p(i,-1,l),p(i,1,r),p(i+1,1,r1));upward(support,p(i,-1,l),p(i+1,1,r1),p(i+1,-1,l1));
    }
    ride.addTriangles(support,null,'pavement',{source:'hill-incline',replacesTerrain:true});
  }
  // Stake graded walls in short spans: the foundation enters the hillside at
  // both ends. Coping, face and solid share those same four plan corners.
  function wall(batch,a,b,high,tint,width=.43){
    const f=make(...a,b[0]-a[0],b[1]-a[1]),count=Math.ceil(f.length/3);
    for(let i=0;i<count;i++){
      const left=f.length*i/count,right=f.length*(i+1)/count;
      const feet=[f.at(left,0,-width/2),f.at(right,0,-width/2),f.at(right,0,width/2),f.at(left,0,width/2)];
      const ys=feet.map(([x,,z])=>height(x,z));
      const cap=Math.max(...ys)+high,base=Math.min(...ys)-.12;
      kit.beam(batch,f,left,right,base,cap,-width/2,width/2,tint,ride);
      kit.beam(batch,f,left,right,cap,cap+.09,-width/2-.04,width/2+.04,0xb6aa96,ride);
    }
  }
  // A rectangle of chain link (posts, top and bottom rail, translucent screen),
  // solid panel by panel, with gate openings centred on the given points.
  function fence(batch,screen,x,z,w,d,high,gates=[]){
    const corners=[[x-w/2,z-d/2],[x+w/2,z-d/2],[x+w/2,z+d/2],[x-w/2,z+d/2]];
    for(let k=0;k<4;k++){
      const a=corners[k],b=corners[(k+1)%4],f=make(...a,b[0]-a[0],b[1]-a[1]);
      const spans=Math.ceil(f.length/(light?5:3));
      for(let i=0;i<spans;i++){
        const l=f.length*i/spans,r=f.length*(i+1)/spans,mid=f.at((l+r)/2,0,0);
        if(gates.some(([gx,gz])=>Math.hypot(gx-mid[0],gz-mid[2])<1.6))continue;
        const [lx,,lz]=f.at(l,0,0),[rx,,rz]=f.at(r,0,0);
        const y0=height(lx,lz),y1=height(rx,rz),y=Math.min(y0,y1);
        for(const [u,py] of [[l,y0],[r,y1]])kit.beam(batch,f,u-.03,u+.03,py-.1,py+high,-.03,.03,0x47534d,ride);
        kit.beam(batch,f,l,r,y+high-.05,y+high,-.025,.025,0x47534d);
        kit.beam(batch,f,l,r,Math.max(y0,y1)+.04,Math.max(y0,y1)+.08,-.02,.02,0x47534d);
        screen.quad(f.at(l,y0+.02,0),f.at(r,y1+.02,0),f.at(r,y+high-.05,0),f.at(l,y+high-.05,0),0xffffff);
        ride.addBox({x:mid[0],y:y+high/2,z:mid[2]},{x:(r-l)/2,y:high/2+.1,z:.04},f.angle);
      }
    }
  }
  function playground(batch,plan,big){
    const [x,z,w,d]=plan.play,f=make(x,z),y=height(x,z);
    // Play tower with roof and slide (as round one, now in the rubber field).
    const tx=big?-w*.12:-w*.15,tz=big?-d*.12:0;
    for(const u of [-2.2,2.2])for(const v of [-1.2,1.2])kit.beam(batch,f,tx+u-.10,tx+u+.10,y-.24,y+3.1,tz+v-.10,tz+v+.10,0x765d45,ride);
    kit.beam(batch,f,tx-2.45,tx+2.45,y+1.06,y+1.24,tz-1.42,tz+1.42,0x9a744f,ride);
    const roof=[f.at(tx-2.75,y+2.9,tz-1.72),f.at(tx+2.75,y+2.9,tz-1.72),f.at(tx+2.75,y+3.72,tz),f.at(tx-2.75,y+3.72,tz)];
    batch.quad(...roof,0x9a5142);batch.quad(roof[3],roof[2],f.at(tx+2.75,y+2.9,tz+1.72),f.at(tx-2.75,y+2.9,tz+1.72),0xb36449);
    const slide=[f.at(tx+2.45,y+1.23,tz-.56),f.at(tx+2.45,y+1.23,tz+.56),f.at(tx+6,y+.16,tz+.56),f.at(tx+6,y+.16,tz-.56)];
    batch.quad(...slide,0xc0a24f);ride.addTriangles([...slide[0],...slide[1],...slide[2],...slide[0],...slide[2],...slide[3]],null,'pavement',{layered:true});
    for(const v of [-.6,.6])kit.beam(batch,f,tx+2.45,tx+6,y+.3,y+.38,tz+v-.03,tz+v+.03,0x8d7540);
    // Swing set: an A-frame pair of legs at each end, a top bar and two seats.
    const sx=big?w*.25:w*.22,sz=big?-d*.22:-d*.25;
    for(const u of [-1.8,1.8])for(const v of [-.9,.9]){
      const foot=f.at(sx+u,y,sz+v),head=f.at(sx+u,y+2.35,sz);
      batch.quad([foot[0]-.05,y-.1,foot[2]],[foot[0]+.05,y-.1,foot[2]],[head[0]+.05,head[1],head[2]],[head[0]-.05,head[1],head[2]],0xb24d38);
      ride.addBox({x:(foot[0]+head[0])/2,y:y+1.1,z:(foot[2]+head[2])/2},{x:.06,y:1.2,z:.06},0);
    }
    kit.beam(batch,f,sx-1.85,sx+1.85,y+2.3,y+2.4,sz-.05,sz+.05,0xb24d38,ride);
    for(const u of [-.8,.8]){
      for(const c of [-.22,.22])kit.beam(batch,f,sx+u+c-.008,sx+u+c+.008,y+.48,y+2.3,sz-.008,sz+.008,0x777777);
      kit.beam(batch,f,sx+u-.25,sx+u+.25,y+.44,y+.5,sz-.11,sz+.11,0x2a2a2a);
    }
    // Climbing frame: a dome of bent bars over the green field.
    const cx=big?w*.27:-w*.2,cz=big?d*.17:d*.25,r=big?1.9:1.4;
    for(let i=0;i<8;i++){
      const a=i*Math.PI/4,pts=[];
      for(let k=0;k<=6;k++){const t=k*Math.PI/12;pts.push(f.at(cx+r*Math.cos(t)*Math.cos(a),y+r*1.1*Math.sin(t),cz+r*Math.cos(t)*Math.sin(a)));}
      for(let k=1;k<pts.length;k++){const p=pts[k-1],q=pts[k];
        batch.quad([p[0]-.03,p[1],p[2]],[p[0]+.03,p[1],p[2]],[q[0]+.03,q[1],q[2]],[q[0]-.03,q[1],q[2]],0x3a6b9a);
        batch.quad([p[0],p[1],p[2]-.03],[p[0],p[1],p[2]+.03],[q[0],q[1],q[2]+.03],[q[0],q[1],q[2]-.03],0x3a6b9a);}
    }
    const [dx,,dz]=f.at(cx,0,cz);
    ride.addPrism(Array.from({length:8},(_,i)=>({x:dx+r*Math.cos(i*Math.PI/4),z:dz+r*Math.sin(i*Math.PI/4)})),y-.1,y+r*1.1);
  }
  function net(batch,x,z,width){
    const f=make(x,z);for(const u of [-width/2,width/2]){
      const y=height(x+u,z);kit.beam(batch,f,u-.06,u+.06,y-.08,y+1.07,-.06,.06,0x426050,ride);
    }
    const y=height(x,z);kit.beam(batch,f,-width/2,width/2,y+.86,y+.92,-.025,.025,0xeeeee6,ride);
    for(let i=0;i<5;i++)kit.panel(batch,f,-width/2,width/2,y+.13+i*.15,y+.145+i*.15,0,0x2e3632);
    for(let i=-width/2;i<=width/2;i+=.25)kit.panel(batch,f,i,i+.012,y+.12,y+.86,0,0x2e3632);
    ride.addBox({x,y:y+.46,z},{x:width/2,y:.46,z:.026},0);
  }
  function hoop(batch,x,z,facing){
    // Pole outside the baseline, arm over it, white board, orange rim.
    const f=make(x,z,0,facing),y=height(x,z);
    kit.beam(batch,f,-.09,.09,y-.1,y+3.35,-.09,.09,0x3c4a52,ride);
    kit.beam(batch,f,0,2.0,y+3.2,y+3.3,-.05,.05,0x3c4a52);
    kit.beam(batch,f,2.0,2.05,y+2.75,y+3.8,-.9,.9,0xf1f0ea);
    for(let i=0;i<12;i++){
      const a=i*Math.PI/6,b=(i+1)*Math.PI/6,p=q=>f.at(2.43+.23*Math.cos(q),y+3.05,.23*Math.sin(q));
      const A=p(a),B=p(b);batch.quad(A,B,[B[0],B[1]+.02,B[2]],[A[0],A[1]+.02,A[2]],0xd2602b);
    }
  }
  function arrange(site,cx,cz,build){
    const group=new T.Group(),batch=kit.batch(),lights=kit.batch(),screen=kit.batch(),flush=kit.batch();
    function standard(x,z,dx,dz,side,bench=false){
      const f=make(x,z,dx,dz),[px,,pz]=f.at(0,0,side),y=height(px,pz);
      if(bench){
        kit.bench(batch,f,0,y-.06,side,ride);
        // A green bin at the bench's end (Full only).
        if(!light){const [bx,,bz]=f.at(1.45,0,side-.2),by=height(bx,bz);
        const ring=Array.from({length:8},(_,i)=>({x:bx+.24*Math.cos(i*Math.PI/4),z:bz+.24*Math.sin(i*Math.PI/4)}));
        for(let i=0;i<8;i++){const a=ring[i],b=ring[(i+1)%8];batch.quad([a.x,by-.05,a.z],[b.x,by-.05,b.z],[b.x,by+.92,b.z],[a.x,by+.92,a.z],0x3d5446);
          batch.triangle([bx,by+.92,bz],[b.x,by+.92,b.z],[a.x,by+.92,a.z],0x2c3a32);}
        ride.addPrism(ring,by-.05,by+.92);}
      }
      else kit.lamp(batch,lights,f,0,y-.045,side,ride,side);
    }
    build(batch,standard,screen,flush);
    const meshOut=batch.finish(group,surface,site);if(meshOut)meshOut.castShadow=false;
    const bulbs=lights.finish(group,glass,site+' lanterns');if(bulbs)bulbs.castShadow=false;
    const fences=screen.finish(group,linkMaterial,site+' chain link');if(fences){fences.castShadow=false;fences.receiveShadow=false;}
    const marks=flush.finish(group,decal,site+' track');if(marks){marks.castShadow=false;}
    for(const species of [0,3,4])plantStand(group,plants.filter(p=>p.species===species && Math.hypot(p.x-cx,p.z-cz)<220),species);
    group.name=site;scene.add(group);groups.push({group,cx,cz});
  }
  // Lamps and benches beside a walk, alternating sides, at about every 26 m of
  // its length; never inside the paving, a stair or a shelf.
  function dressWalk(standard,line,every,startSide){
    let next=every*.5,s=0,side=startSide;
    for(let i=1;i<line.length;i++){
      const [ax,az]=line[i-1],[bx,bz]=line[i],L=Math.hypot(bx-ax,bz-az),dx=(bx-ax)/L,dz=(bz-az)/L;
      while(next<s+L){
        const t=next-s,x=ax+dx*t,z=az+dz*t;
        for(const [kind,offset] of [['lamp',2.35*side],['bench',2.7*-side]]){
          const px=x-dz*offset,pz=z+dx*offset;
          if(!onPaving(px,pz,kind==='lamp'?.35:.7)&&!nearStand(px,pz))standard(x,z,dx,dz,offset,kind==='bench');
        }
        side=-side;next+=every;
      }
      s+=L;
    }
  }
  arrange('Alamo Square',-2871,1370,(batch,standard,screen)=>{
    const plan=hillsPlan.alamo;
    dressWalk(standard,plan.walks[0],light?45:26,1);dressWalk(standard,plan.walks[1],light?52:30,-1);
    // Viewpoint benches either side of the arrival, facing the row.
    for(const z of [1379.5,1398])if(!onPaving(-2764+(z-1404)*.133-2.7,z,.7,false))standard(-2764+(z-1404)*.133,z,-.133,-1,-2.7,true);
    wall(batch,[-2745,1331],[-2732,1418],.54,0x897d6d);
    terrace(batch,plan.terraces[0]);
    playground(batch,plan,false);
    fence(batch,screen,plan.play[0],plan.play[1],plan.play[2]+.4,plan.play[3]+.4,1.0,[[-2922,1358.2]]);
    const k=plan.courtKinds[0];
    net(batch,k.x,k.z,12.8);
    fence(batch,screen,k.x,k.z,k.w,k.d,3.0,[[-2866,1326]]);
  });
  arrange('Mission Dolores garden',-2160,2712,(batch,standard)=>{
    wall(batch,[-2157,2729],[-2156.4,2738],1.38,0xe6decb,.56);wall(batch,[-2156.4,2738],[-2202,2741],1.38,0xe6decb,.56);
    for(let i=2698;i<2729;i++){
      const points=[[medianX(i)-2,i],[medianX(i)+2,i],[medianX(i+1)+2,i+1],[medianX(i+1)-2,i+1]];
      batch.quad(...points.map(([x,z])=>[x,height(x,z)+.02,z]),0x617247);
    }
    // Chapel and basilica each meet the back of the public sidewalk at their own front.
    for(const [x,z,w] of [[-2157,2720,11.5],[-2163.2,2700.2,23.8]]){
      const f=make(x,z,.081,1);for(let k=0;k<12;k++){
        const at=(u,v)=>{const [px,,pz]=f.at(u,0,v);return [px,streetHeight(px,pz)+.008,pz];};
        const l=-w/2+w*k/12,r=l+w/12;batch.quad(at(l,-.15),at(r,-.15),at(r,-3.8),at(l,-3.8),k%4===0?0xad9f88:0xc4b9a7);
      }
    }
    // Three steps up to each door (photos chapel, church), ridden as drawn.
    for(const [x,z,w] of [[-2157,2720,3.4],[-2163.2,2700.2,5.6]]){
      const f=make(x,z,.081,1),[ox,,oz]=f.at(0,0,-1.25),base=streetHeight(ox,oz)+.008;
      for(let k=0;k<3;k++)kit.beam(batch,f,-w/2+k*.12,w/2-k*.12,base-.12,base+.15*(k+1),-1.25+k*.35,-.12,k%2?0xbdb2a0:0xcbc1b0,ride);
    }
  });
  arrange('Dolores Park',-2210,3223,(batch,standard,screen,flush)=>{
    const north=hillsPlan.north,south=hillsPlan.south;
    dressWalk(standard,north.walks[0],light?60:26,1);dressWalk(standard,south.walks[0],light?60:26,-1);
    playground(batch,south,true);
    const [px,pz,pw,pd]=south.play;
    fence(batch,screen,px,pz,pw+.4,pd+.4,1.0,[[-2197.5,3308.3],[-2180.2,3329.7]]);
    for(const k of north.courtKinds){
      if(k.kind==='tennis2'){
        for(const c of [k.x-(10.97+2.5)/2,k.x+(10.97+2.5)/2])net(batch,c,k.z,12.8);
        fence(batch,screen,k.x,k.z,k.w,k.d,3.0,[[-2228,k.z+k.d/2]]);
      } else {
        hoop(batch,k.x,k.z-k.d/2+1-.8,1);hoop(batch,k.x,k.z+k.d/2-1+.8,-1);
        fence(batch,screen,k.x,k.z,k.w,k.d,3.0,[[-2210,k.z+k.d/2]]);
      }
    }
    for(const site of [north,south])for(const [a,b] of site.stairs)stairs(batch,a,b);
    track(batch,flush);
  });

  // ---- J Church: one continuous pair of rails from beyond 18th to beyond 20th.
  function track(batch,flush){
    // Corner-cut the surveyed polyline into smooth curves, then resample at 0.25 m.
    let line=rail.map(p=>[...p]);
    for(let pass=0;pass<4;pass++){
      const next=[line[0]];
      for(let i=0;i<line.length-1;i++){
        const [ax,az]=line[i],[bx,bz]=line[i+1];
        if(i>0)next.push([ax*.75+bx*.25,az*.75+bz*.25]);
        if(i<line.length-2)next.push([ax*.25+bx*.75,az*.25+bz*.75]);
      }
      next.push(line.at(-1));line=next;
    }
    const st=[];let total=0;
    for(let i=1;i<line.length;i++)total+=Math.hypot(line[i][0]-line[i-1][0],line[i][1]-line[i-1][1]);
    // 0.25 m stations on the park's own ground, 0.1 m across the streets' crowns and gutters.
    {
      let i=1,s0=0,L=Math.hypot(line[1][0]-line[0][0],line[1][1]-line[0][1]),s=0;
      const point=s=>{
        while(i<line.length-1&&s>s0+L){s0+=L;i++;L=Math.hypot(line[i][0]-line[i-1][0],line[i][1]-line[i-1][1]);}
        const t=Math.min(1,(s-s0)/L),[ax,az]=line[i-1],[bx,bz]=line[i];
        return {x:ax+(bx-ax)*t,z:az+(bz-az)*t,s};
      };
      while(s<total){const p=point(s);st.push(p);s+=(p.z>3068.5&&p.z<3388.5&&!(p.z>3214&&p.z<3226)?.25:.1)*(light?2:1);}
      st.push(point(total));
    }
    for(let k=0;k<st.length;k++){
      const a=st[Math.max(0,k-1)],b=st[Math.min(st.length-1,k+1)],L=Math.hypot(b.x-a.x,b.z-a.z);
      st[k].nx=-(b.z-a.z)/L;st[k].nz=(b.x-a.x)/L;
    }
    // Park right of way (measured on the street layer): grass between the
    // junctions and away from 19th Street's footway; elsewhere embedded in paving.
    const park=p=>p.z>3068.5&&p.z<3388.5&&!(p.z>3215.5&&p.z<3224.5);
    // Kerb faces where the right of way cuts the sidewalk (the walk stands 15 cm above).
    if(streets)for(const [a,b] of crossingCuts){
      const dx=b[0]-a[0],dz=b[1]-a[1],L=Math.hypot(dx,dz),n=Math.ceil(L/.5);
      const mid=st.reduce((best,p)=>Math.hypot(p.x-(a[0]+b[0])/2,p.z-(a[1]+b[1])/2)<Math.hypot(best.x-(a[0]+b[0])/2,best.z-(a[1]+b[1])/2)?p:best);
      const ox=(a[0]+b[0])/2-mid.x,oz=(a[1]+b[1])/2-mid.z,ol=Math.hypot(ox,oz),ux=ox/ol*.06,uz=oz/ol*.06;
      for(let k=0;k<n;k++){
        const p=[a[0]+dx*k/n,a[1]+dz*k/n],q=[a[0]+dx*(k+1)/n,a[1]+dz*(k+1)/n];
        const tp=streetHeight(p[0]+ux,p[1]+uz),tq=streetHeight(q[0]+ux,q[1]+uz);
        batch.quad([p[0],height(p[0],p[1])-.03,p[1]],[q[0],height(q[0],q[1])-.03,q[1]],[q[0],tq,q[1]],[p[0],tp,p[1]],0xa8a398);
      }
    }
    const at=(p,o,lift)=>{const x=p.x+p.nx*o,z=p.z+p.nz*o;return [x,streetHeight(x,z)+lift,z];};
    const strip=(o0,o1,lift,tint,test)=>{
      for(let k=1;k<st.length;k++){
        const p=st[k-1],q=st[k];if(test&&!(test(p)&&test(q)))continue;
        flush.quad(at(p,o0,lift),at(q,o0,lift),at(q,o1,lift),at(p,o1,lift),tint);
      }
    };
    strip(-1.45,1.45,.002,0x857d70,park);                    // ballast between the sleepers
    for(let k=2;k<st.length-2;k+=2){                         // sleepers every 0.5 m (1 m on the phone world)
      const p=st[k];if(light||!park(p))continue;
      const tx=-p.nz,tz=p.nx,c=[[-1.3,-.11],[1.3,-.11],[1.3,.11],[-1.3,.11]]
        .map(([o,u])=>{const x=p.x+p.nx*o+tx*u,z=p.z+p.nz*o+tz*u;return [x,streetHeight(x,z)+.004,z];});
      flush.quad(...c,0x5c4c3e);
    }
    // The rails stop 1.6 m (18th) and 2.2 m (20th) short of each end of the alignment
    // (the far kerb line of each junction), clear of the gutter, where a clean patch of newer asphalt covers
    // the buried track.
    const laid=p=>p.s>1.6&&p.s<total-2.2;
    for(const side of [-1,1]){
      const inner=side*(GAUGE-HEAD/2),outer=side*(GAUGE+HEAD/2);
      strip(Math.min(inner,outer),Math.max(inner,outer),.006,0x8a8781,laid);
      // Flangeway groove on the inside of each rail where the track is embedded.
      const g0=side*(GAUGE-HEAD/2),g1=side*(GAUGE-HEAD/2-.05);
      strip(Math.min(g0,g1),Math.max(g0,g1),.005,0x1f2123,p=>laid(p)&&!park(p));
    }
    for(const [p,dir] of [[st.find(p=>p.s>=1.6),-1],[st.findLast(p=>p.s<=total-2.2),1]]){
      const tx=p.nz*dir,tz=-p.nx*dir;
      const c=[[-1.45,-.02],[1.45,-.02],[1.45,dir>0?2.25:1.65],[-1.45,dir>0?2.25:1.65]].map(([o,u])=>{
        const x=p.x+p.nx*o+tx*u,z=p.z+p.nz*o+tz*u;return [x,streetHeight(x,z)+.0045,z];});
      flush.quad(...c,0x2f3133);
    }
    // Low stops beside the track, never over it: inner edge 1.55 m from its centre.
    // The left normal points west on this southbound line: north stop east, south stop west.
    for(const [z0,z1,side] of [[3068,3094,-1],[3362,3386,1]]){
      const run=st.filter(p=>p.z>=z0&&p.z<=z1),edge=[];
      for(let k=0;k<run.length;k+=4){
        const p=run[k],ramp=.14*Math.min(1,(p.z-z0)/1.6,(z1-p.z)/1.6);
        const pair=[1.55,3.75].map(o=>{const [x,y,z]=at(p,side*o,0);return [x,y+.004+Math.max(0,ramp),z];});
        if(edge.length){
          const [a0,a1]=edge.at(-1),[b0,b1]=pair;
          batch.quad(a0,b0,b1,a1,0xbdb5a3);
          const top=[];upward(top,a0,b0,b1);upward(top,a0,b1,a1);ride.addTriangles(top,null,'pavement',{layered:true});
          for(const [u,v] of [[a0,b0],[a1,b1]])batch.quad(u,v,[v[0],height(v[0],v[2])-.05,v[2]],[u[0],height(u[0],u[2])-.05,u[2]],0x8b8476);
          // A yellow warning band along the platform edge.
          const w0=[a0[0]+(a1[0]-a0[0])*.14,a0[1]+(a1[1]-a0[1])*.14+.002,a0[2]+(a1[2]-a0[2])*.14];
          const w1=[b0[0]+(b1[0]-b0[0])*.14,b0[1]+(b1[1]-b0[1])*.14+.002,b0[2]+(b1[2]-b0[2])*.14];
          batch.quad([a0[0],a0[1]+.002,a0[2]],[b0[0],b0[1]+.002,b0[2]],w1,w0,0xd8b23c);
        }
        edge.push(pair);
      }
      // The stop's sign pole at the platform's far end.
      const p=run[Math.floor(run.length*.8)],[sx,sy,sz]=at(p,side*3.4,0),f=make(sx,sz,p.nx,p.nz);
      kit.beam(batch,f,-.04,.04,sy,sy+2.9,-.04,.04,0x55595c,ride);
      kit.beam(batch,f,-.32,.32,sy+2.2,sy+2.85,.04,.07,0xc8202a);
    }
    return {start:st[0],end:st.at(-1)};
  }

  // ---- A raised walk where the parcel's ground cannot be fitted (Alamo's south-east
  // entrance runs along a 25% ridge): a smooth top within 7.5% along and 2.9% across,
  // never below the ground, retaining faces where it stands above it, ending flush
  // with the back of the sidewalk.
  function terrace(batch,points){
    const half=1.8,st=[];let s=0;
    for(let i=1;i<points.length;i++){
      const [ax,az]=points[i-1],[bx,bz]=points[i],L=Math.hypot(bx-ax,bz-az),n=Math.ceil(L/.5);
      for(let k=i===1?0:1;k<=n;k++)st.push({x:ax+(bx-ax)*k/n,z:az+(bz-az)*k/n,s:s+L*k/n});
      s+=L;
    }
    for(let k=0;k<st.length;k++){
      const a=st[Math.max(0,k-1)],b=st[Math.min(st.length-1,k+1)],L=Math.hypot(b.x-a.x,b.z-a.z);
      st[k].nx=-(b.z-a.z)/L;st[k].nz=(b.x-a.x)/L;
    }
    const ground=(p,o)=>height(p.x+p.nx*o,p.z+p.nz*o);
    // Start where the centre leaves the fitted walk; stop at the back of the sidewalk.
    let first=0;while(first<st.length-1&&onPaving(st[first].x,st[first].z,0,false))first++;
    let last=first;while(last<st.length-1&&streetHeight(st[last].x,st[last].z)-height(st[last].x,st[last].z)<.05)last++;
    // Run 1.5 m on over the sidewalk at its own height so the end meets its whole edge.
    last=Math.min(st.length-1,last+3);
    const run=st.slice(Math.max(0,first-1),last+1);
    for(const p of run){
      const street=(o)=>streetHeight(p.x+p.nx*o,p.z+p.nz*o);
      p.L=Math.max(street(-half),street(-half/2));p.R=Math.max(street(half),street(half/2));
      const c=ground(p,0);if((p.L+p.R)/2<c){p.L+=c-(p.L+p.R)/2;p.R+=c-(p.L+p.R)/2;}
    }
    const end=run.at(-1),kerb=streetHeight(end.x,end.z);end.L=Math.max(end.L,kerb);end.R=Math.max(end.R,kerb);
    for(let pass=0;pass<4;pass++){
      for(const p of run){const lo=Math.max(p.L,p.R)-.029*2*half;p.L=Math.max(p.L,lo);p.R=Math.max(p.R,lo);}
      for(const key of ['L','R']){
        for(let k=1;k<run.length;k++)run[k][key]=Math.max(run[k][key],run[k-1][key]-.072*(run[k].s-run[k-1].s));
        for(let k=run.length-2;k>=0;k--)run[k][key]=Math.max(run[k][key],run[k+1][key]-.072*(run[k+1].s-run[k].s));
      }
    }
    const top=(p,o)=>{const t=(o+half)/(2*half);return [p.x+p.nx*o,p.L+(p.R-p.L)*t,p.z+p.nz*o];};
    const support=[];
    for(let k=1;k<run.length;k++){
      const p=run[k-1],q=run[k];
      for(const [o0,o1,tint] of [[-half,-1.5,0xb9b3a7],[-1.5,1.5,0x5e5d59],[1.5,half,0xb9b3a7]])
        batch.quad(top(p,o0),top(q,o0),top(q,o1),top(p,o1),tint);
      upward(support,top(p,-half),top(q,-half),top(q,half));upward(support,top(p,-half),top(q,half),top(p,half));
      for(const o of [-half,half]){
        const a=top(p,o),b=top(q,o),ga=ground(p,o)-.15,gb=ground(q,o)-.15;
        if(Math.max(a[1]-ga,b[1]-gb)>.17)batch.quad(a,b,[b[0],gb,b[2]],[a[0],ga,a[2]],0x9a948a);
      }
      // Under the top, a solid keeps a rider on the grass from passing beneath.
      const lift=Math.min(p.L,p.R,q.L,q.R)-Math.max(ground(p,0),ground(q,0));
      if(lift>.25){
        const ring=[top(p,-half),top(q,-half),top(q,half),top(p,half)].map(([x,,z])=>({x,z}));
        ride.addPrism(ring,Math.min(ground(p,-half),ground(p,half),ground(q,-half),ground(q,half))-.3,Math.min(p.L,p.R,q.L,q.R)-.03);
      }
    }
    ride.addTriangles(support,null,'pavement',{layered:true});
  }
  tiles.clear();
  return camera=>{for(const {group,cx,cz} of groups)group.visible=Math.hypot(camera.position.x-cx,camera.position.z-cz)<435;};
}
