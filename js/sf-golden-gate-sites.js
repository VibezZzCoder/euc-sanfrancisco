// Fitted visitor areas at the two ends of the Golden Gate crossing. MIT © 2026 VibezZzCoder.
// Original, compressed site plans. The site's height field, not a flat raised platform, owns the grades.
import {buildGateHighway} from './sf-golden-gate-highway.js';
import {gateCrossings} from './sf-golden-gate-traffic.js';
export function buildGoldenGateSites(city, parent, route) {
  const sites=prepareGoldenGateSites(city,parent,route);
  sites.next();
  sites.next();
}

export function buildBridgesWithVisitorSites(city,scene){
  let sites;
  const visitorViews=[];
  const bridges=city.buildSFBridges(scene,(group,gates)=>{
    sites=prepareGoldenGateSites(city,group,gates,visitorViews);
    return sites.next().value;
  });
  const update=bridges.update;
  bridges.update=camera=>{
    update(camera);
    for(const {near,distant,bounds} of visitorViews){
      distant.visible=bounds.distanceToPoint(camera.position)>(distant.visible?600:650);
      near.visible=!distant.visible;
    }
  };
  return {bridges,finishSites:()=>sites?.next(bridges.routes.goldengate)};
}
// Pause after publishing footprints when the outer street layer needs to cut
// its paint, support and trees. Resume once regional foundations are known.
export function* prepareGoldenGateSites(city, parent, route, visitorViews=null) {
  if (!route) return;
  const { THREE, Drape } = city;
  const full=city.worldTier!=='light';
  const bedStep=full?2:8; // The wearing surface and its earth share the installed DEM's lattice.
  const terrainHeight = city.sfDestinationFloorAt;
  const pavedNodes = new Map(), planned = [];
  let planning = true;
  function ground(x,z) {
    const raw=terrainHeight(x,z);
    if(planning||!pavedNodes.size||raw==null)return raw;
    const step=bedStep,ax=Math.floor(x/step)*step,az=Math.floor(z/step)*step;
    const a=(x-ax)/step,b=(z-az)/step;
    const lift=(dx,dz)=>pavedNodes.get((ax+dx)+','+(az+dz))?.lift||0;
    return raw+(a+b<=1?(1-a-b)*lift(0,0)+a*lift(step,0)+b*lift(0,step):
      (a+b-1)*lift(step,step)+(1-a)*lift(0,step)+(1-b)*lift(step,0));
  }
  if (!Number.isFinite(ground(-6523,-2100)) || !Number.isFinite(ground(-6851,-4856))) return;
  const material = (color, roughness = .8) => new THREE.MeshStandardNodeMaterial({ color, roughness });
  const asphalt = material(0x393a39), paving = material(0x9e8270), cream = material(0xe7d8b8);
  const parade=material(0x785143), aggregate=material(0x9b8975), apron=material(0x726d63);
  const yellow=material(0xd89b27), iron=material(0x393b37);
  if(full) {
    const {positionWorld,float,color,vec2,fract,floor,sin,dot,mix,smoothstep,fwidth}=city.TSL;
    const p=positionWorld.add(city.TSL.vec3(6600,0,2400));
    const noise=uv=>fract(sin(dot(uv,vec2(12.9898,78.233))).mul(43758.5453));
    // World-metre courses with a staggered bond. Suppress mortar and grain once a
    // fragment covers a whole unit: the far sidewalk should not turn into a moiré grid.
    function courses(mat,length,width,mortar) {
      const row=p.z.div(width),column=p.x.div(length).add(floor(row).mod(2).mul(.5));
      const edge=coordinate=>fract(coordinate.add(.5)).sub(.5).abs();
      const gap=edge(row).mul(width).min(edge(column).mul(length));
      const footprint=fwidth(p.x).max(fwidth(p.z)).max(.001);
      const face=smoothstep(0,footprint.add(mortar),gap);
      const variation=noise(vec2(floor(column),floor(row))).mul(.32).add(.84);
      const detail=variation.mul(face.mul(.55).add(.45));
      mat.colorNode=color(mat.color).mul(mix(detail,float(.95),smoothstep(width*.18,width,footprint)));
    }
    courses(parade,.32,.155,.012);
    courses(paving,1.35,.68,.022);
    courses(apron,2.4,2,.025);
    for(const mat of [aggregate,asphalt]) {
      const size=mat===aggregate?.045:.075,uv=p.xz.div(size);
      const visibility=float(1).sub(smoothstep(.3,1.4,fwidth(uv.x).max(fwidth(uv.y))));
      const grain=noise(floor(uv)).sub(.5).mul(visibility).mul(.30);
      mat.colorNode=color(mat.color).mul(grain.add(sin(p.x.mul(.39).add(sin(p.z.mul(.43)))).mul(.034)).add(1));
    }
  }
  const red = material(0xb34c35,.59), glass = material(0x415d66,.42), bronze = material(0x586252);
  const lawn = city.createParkLawnMaterial();
  const green = material(0x798058), stone = material(0xaa9b86);
  const lamp=material(0xf8ddad);
  const {color,float}=city.TSL,night=(city.cityUniforms?.uInteriorGlow||float(0)).sub(.5).max(0);
  lamp.emissiveNode=color(0xffbc72).mul(night).mul(2.4);
  function pavementPool(x,z,radius) {
    city.lampPools?.add(x,ground(x,z)+.05,z,radius,0xffc786,
      (ground(x+1,z)-ground(x-1,z))/2,(ground(x,z+1)-ground(x,z-1))/2);
  }
  const lotLights=[[-6895,-4911.55],[-6871,-4911.55],[-6901,-4881.55],[-6877,-4881.55],[-6850,-4881.55]];
  const fortLights=[[-6618,-2423],[-6602,-2424],[-6599,-2402],[-6617,-2412]];
  const arrivals = {};
  // Clip each convex piece to the same two triangles as the region sampler. Triangulating an
  // arbitrary paving ring first would bridge a terrain crease or produce disappearing asphalt.
  let siteUse='road';
  function pave(parts, ring, mat, lift = .05, contact = true, kind=siteUse) {
    if(planning){planned.push({parts,ring,mat,lift,contact,kind});return;}
    const xs=ring.map(p=>p[0]), zs=ring.map(p=>p[1]), points=ring.map(([x,z])=>({x,z}));
    // Fine landmark patches precede the regional grid. Each site patch must cover its entire
    // forecourt (including access) so painted and supported edges share the same cell diagonal.
    const patch=city.Terrain.patches.find(p=>ring.every(([x,z])=>
      x>=p.x0&&z>=p.z0&&x<=p.x0+(p.nx-1)*p.step&&z<=p.z0+(p.nz-1)*p.step&&city.Terrain.patchInside(p,x,z)));
    if (!patch) return;
    const {x0,z0,step}=patch;
    const pos=[];
    for (let z=z0+Math.floor((Math.min(...zs)-z0)/step)*step;z<Math.max(...zs);z+=step) {
      for (let x=x0+Math.floor((Math.min(...xs)-x0)/step)*step;x<Math.max(...xs);x+=step) {
        const piece=Drape.clipToRect(points,x,z,x+step,z+step);
        for (const side of [-1,1]) {
          const face=[];
          for(let i=0;i<piece.length;i++) {
            const a=piece[i], b=piece[(i+1)%piece.length];
            const da=(a.x-x+a.z-z-step)*side, db=(b.x-x+b.z-z-step)*side;
            if(da>=0) face.push(a);
            if(da*db<0) { const u=da/(da-db); face.push({x:a.x+(b.x-a.x)*u,z:a.z+(b.z-a.z)*u}); }
          }
          for(let i=1;i+1<face.length;i++) {
            let [a,b,c]=[face[0],face[i],face[i+1]];
            const winding=(b.z-a.z)*(c.x-a.x)-(b.x-a.x)*(c.z-a.z);
            if(Math.abs(winding)<1e-6)continue;
            if(winding<0)[b,c]=[c,b];
            for(const p of [a,b,c]){
              // Sample the coordinates that the float vertex buffer actually
              // stores; a sub-centimetre clipped corner otherwise tilts.
              const x=Math.fround(p.x),z=Math.fround(p.z);
              pos.push(x,ground(x,z)+lift,z);
            }
          }
        }
      }
    }
    if(!pos.length)return;
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    geo.computeVertexNormals();
    parts.add(mat,geo,null,null,contact ? {source:`golden-gate:visitor-paving:${kind}`,shore:true} : false);
  }
  function prepareRoadbed() {
    // Fit a shallow pavement bed above the measured earth. Constrain both
    // axes of each terrain facet so even its diagonal respects the specified grade.
    // Only cells touched by a footprint participate; the rest of the hillside keeps its relief.
    for(const {parts,ring,kind} of planned) {
      const pts=ring.map(([x,z])=>({x,z})),xs=pts.map(p=>p.x),zs=pts.map(p=>p.z);
      // Bound the projection of the two grid derivatives onto both end
      // sections. A north/south road can keep its full measured climb in z;
      // its crossfall comes from x. Reserve a little margin for float vertices.
      let limitX=.075/Math.SQRT2,limitZ=limitX;
      if(parts===north && kind==='terrace')limitZ=.022; // East-west promenade crossfall.
      const highwayJoin=kind==='road'&&ring.some(p=>p===exitSections[1][0])&&ring.some(p=>p===exitSections[2][0]);
      if(kind==='road'&&!highwayJoin){
        limitX=.30;limitZ=.30;
        for(const i of [0,2]){
          const dx=Math.abs(ring[i+1][0]-ring[i][0]),dz=Math.abs(ring[i+1][1]-ring[i][1]);
          const len=Math.hypot(dx,dz);
          if(len<.001)continue;
          const normalX=dx/len,normalZ=dz/len;
          const along=normalX*normalZ;
          // Allow more grade in the direction of travel. The combined
          // transverse contribution of both axes cannot exceed 7.5%.
          const climb=along>.001?Math.min(.24,.04/(2*along)):.24;
          limitX=Math.min(limitX,.035*normalX+climb*normalZ);
          limitZ=Math.min(limitZ,.035*normalZ+climb*normalX);
        }
      }
      for(let x=bedStep*Math.floor(Math.min(...xs)/bedStep);x<Math.max(...xs);x+=bedStep)
        for(let z=bedStep*Math.floor(Math.min(...zs)/bedStep);z<Math.max(...zs);z+=bedStep) {
          const cell=Drape.clipToRect(pts,x,z,x+bedStep,z+bedStep);
          if(cell.length<3||Math.abs(Drape.signedArea(cell))<.0000004)continue;
          for(const dx of [0,bedStep])for(const dz of [0,bedStep]) {
            const X=x+dx,Z=z+dz,key=X+','+Z;
            let node=pavedNodes.get(key);
            if(!node) {
              const raw=terrainHeight(X,Z);
              node={x:X,z:Z,raw,y:raw,limitX,limitZ,lift:0};
              pavedNodes.set(key,node);
            }
            node.limitX=Math.min(node.limitX,limitX);node.limitZ=Math.min(node.limitZ,limitZ);
          }
        }
    }
    // Propagate from high nodes until neighbouring crossfalls agree. This is
    // monotone: each raise is bounded by a measured elevation elsewhere in the bed.
    const queue=[...pavedNodes.values()];
    for(let i=0;i<queue.length;i++) {
      const a=queue[i];
      for(const [dx,dz] of [[-bedStep,0],[bedStep,0],[0,-bedStep],[0,bedStep]]) {
        const b=pavedNodes.get((a.x+dx)+','+(a.z+dz));
        if(!b)continue;
        const min=a.y-bedStep*(dx?Math.min(a.limitX,b.limitX):Math.min(a.limitZ,b.limitZ));
        if(b.y+.0001<min){b.y=min;b.lift=min-b.raw;queue.push(b);}
      }
    }
    // Seat the wearing surface on the same earth the wheel sees. Leaving a
    // metre of empty space below a raised lot makes an arrival at the survey
    // elevation select the lower terrain layer all the way across the lot.
    // Only the vertices of a touched paving cell move; the next untouched
    // terrain vertex forms its embankment. Keep 8 cm for the visible edge.
    const patches=city.Terrain.patches.filter(p=>p.step===bedStep&&(full?p.bridgeSite:p.rect&&!p.coreTransition));
    for(const node of pavedNodes.values()){
      if(node.lift<=.08)continue;
      for(const patch of patches){
        const i=(node.x-patch.x0)/bedStep,j=(node.z-patch.z0)/bedStep;
        if(!Number.isInteger(i)||!Number.isInteger(j)||i<0||i>=patch.nx||j<0||j>=patch.nz)continue;
        patch.h[j*patch.nx+i]=node.y-.08;
        node.lift=.08;
        break;
      }
    }
    const trees=city.DATA?.fullRegion?.trees;
    if(trees)for(let i=0;i<trees.length;i+=4){
      const x=trees[i],z=trees[i+2];
      if(patches.some(p=>x>=p.x0&&z>=p.z0&&x<p.x0+(p.nx-1)*2&&z<p.z0+(p.nz-1)*2))
        trees[i+1]=terrainHeight(x,z);
    }
    planning=false;
    for(const {parts,ring,mat,lift,contact,kind} of planned)pave(parts,ring,mat,lift,contact,kind);
    // Close exposed bed edges down to original earth. Internal joins have no
    // exposed face, including partially shared road/parking edges.
    // A point clear of a ring's box (by 1 mm) is outside it: no edge straddles its z, or every straddling edge is
    // counted (an even number: the straddle test uses the ring's own vertices). Boxes are made once per lot ring.
    const boxes=new Map();
    for(const lot of planned){let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity,ok=true;
      for(const [x,z] of lot.ring){if(!(Number.isFinite(x)&&Number.isFinite(z)))ok=false;x0=Math.min(x0,x);x1=Math.max(x1,x);z0=Math.min(z0,z);z1=Math.max(z1,z);}
      if(ok)boxes.set(lot.ring,[x0-.001,x1+.001,z0-.001,z1+.001]);}
    const contains=(ring,x,z)=>{
      const b=boxes.get(ring);
      if(b&&(x<b[0]||x>b[1]||z<b[2]||z>b[3]))return false;
      let inside=false;
      for(let i=0,j=ring.length-1;i<ring.length;j=i++) {
        const [ax,az]=ring[i],[bx,bz]=ring[j];
        if((az>z)!==(bz>z)&&x<(bx-ax)*(z-az)/(bz-az)+ax)inside=!inside;
      }
      return inside;
    };
    for(const lot of planned) {
      const skirt=[];
      for(let i=0;i<lot.ring.length;i++) {
        const [ax,az]=lot.ring[i],[bx,bz]=lot.ring[(i+1)%lot.ring.length];
        const n=Math.ceil(Math.hypot(bx-ax,bz-az)),dx=(bx-ax)/n,dz=(bz-az)/n;
        for(let j=0;j<n;j++) {
          const x=ax+j*dx,z=az+j*dz,X=x+dx,Z=z+dz;
          const a=terrainHeight(x,z),b=terrainHeight(X,Z),h=ground(x,z)+lot.lift,H=ground(X,Z)+lot.lift;
          if(Math.max(h-a,H-b)<.08)continue;
          const midX=(x+X)/2,midZ=(z+Z)/2;
          if(planned.some(other=>other!==lot&&(contains(other.ring,midX+.03*dz,midZ-.03*dx)||
            contains(other.ring,midX-.03*dz,midZ+.03*dx))))continue;
          const A=[x,a-.03,z],B=[X,b-.03,Z],C=[X,H,Z],D=[x,h,z];
          if(contains(lot.ring,midX+.03*dz,midZ-.03*dx))skirt.push(...A,...C,...B,...A,...D,...C);
          else skirt.push(...A,...B,...C,...A,...C,...D);
        }
      }
      if(skirt.length) {
        const geo=new THREE.BufferGeometry();
        geo.setAttribute('position',new THREE.Float32BufferAttribute(skirt,3));geo.computeVertexNormals();
        lot.parts.add(apron,geo,null,null,false);
      }
    }
    boxes.clear();
  }
  function rectangle(P,mat,x0,z0,x1,z1,lift,contact) {
    pave(P,[[x0,z0],[x1,z0],[x1,z1],[x0,z1]],mat,lift,contact);
  }
  function arrived(id,x,z,lookX,lookZ) {
    arrivals[id]={x,z,y:ground(x,z)+.05,heading:Math.atan2(lookX-x,lookZ-z)};
  }
  function seatBox(P,mat,x,z,w,h,d) {
    const floor=[-w/2,w/2].flatMap(dx=>[-d/2,d/2].map(dz=>ground(x+dx,z+dz)));
    const foot=Math.min(...floor)-.18, top=Math.max(...floor)+h;
    P.box(mat,x,foot,z,w,top-foot,d);
    return top;
  }
  function frontage(P,x,z,w,h,d) {
    const sill=seatBox(P,stone,x,z,w,.55,d);
    P.box(glass,x,sill,z,w-.24,h,d-.24);
    for(const a of [-1,1])for(const b of [-1,1])
      P.box(red,x+a*(w/2-.13),sill,z+b*(d/2-.13),.26,h,.26);
    P.box(red,x,sill+h,z,w+.55,.28,d+.55);
    return sill+h+.28;
  }
  function finish(P,name,drawDistance=Infinity) {
    const g=new THREE.Group();
    g.name=name;
    P.build(g,name,{drawDistance});
    parent.add(g);
    if(visitorViews&&(name==='Marin Vista Point'||name==='Golden Gate highway: waldo')){
      const positions=[],colors=[],a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
      for(const mesh of g.children){
        const vertices=mesh.geometry.attributes.position,indices=mesh.geometry.index;
        const count=indices?.count??vertices.count;
        for(let i=0;i<count;i+=3){
          a.fromBufferAttribute(vertices,indices?indices.getX(i):i);
          b.fromBufferAttribute(vertices,indices?indices.getX(i+1):i+1);
          c.fromBufferAttribute(vertices,indices?indices.getX(i+2):i+2);
          // Keep pavement, roof and portal faces; omit sub-square-metre trim.
          if(b.sub(a).cross(c.sub(a)).lengthSq()<4)continue;
          for(let j=0;j<3;j++){
            const k=indices?indices.getX(i+j):i+j;
            positions.push(vertices.getX(k),vertices.getY(k),vertices.getZ(k));
            const tint=mesh.material.color;colors.push(tint.r,tint.g,tint.b);
          }
        }
      }
      const geo=new THREE.BufferGeometry();
      geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
      geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
      geo.computeVertexNormals();
      const distant=new THREE.Mesh(geo,new THREE.MeshStandardNodeMaterial({vertexColors:true,roughness:.9}));
      distant.name=name+' silhouette';distant.castShadow=true;distant.receiveShadow=true;
      distant.visible=false;parent.add(distant);
      visitorViews.push({near:g,distant,bounds:new THREE.Box3().setFromObject(g)});
    }
  }
  function bridgeMouth(gate) {
    return gate.map(([x,,z])=>[x,z]);
  }
  // Each successive section runs from the west/inside edge to the east/outside edge.
  function roadSections(P,sections) {
    for(let i=1;i<sections.length;i++)
      pave(P,[sections[i-1][0],sections[i-1][1],sections[i][1],sections[i][0]],asphalt);
  }

  const south=city.createLandmarkParts();
  const fort=city.createLandmarkParts(),north=city.createLandmarkParts();
  const terraceEdge=x=>-4853+5*(1-((x+6851.5)/26.5)**2);
  // Collect adjoining pavement footprints before placing the finish or its furniture.
  roadSections(south,[bridgeMouth(route.southGate),[[-6585,-2097],[-6562,-2104]],
    [[-6577,-2088],[-6559,-2103]],[[-6564,-2082],[-6556,-2104]],
    [[-6549,-2085],[-6549,-2116]]]);
  roadSections(south,[[[-6549,-2085],[-6549,-2116]],[[-6531,-2085],[-6531,-2116]]]);
  pave(south,[[-6531,-2085],[-6531,-2116],[-6515,-2116],[-6515,-2085]],apron);
  // Continue the west shoulder outside the end booth; riders need not follow
  // a bus through the cash lanes to reach the Presidio exit.
  siteUse='terrace';
  pave(south,[[-6564,-2082],[-6549,-2085],[-6549,-2082],[-6564,-2080.5]],paving);
  // The diagonal service house clips the verge at its southernmost corner.
  // The shoulder passes the corner on the asphalt and rejoins the verge.
  pave(south,[[-6549,-2085],[-6538.2,-2085],[-6541.6,-2082],[-6549,-2082]],paving);
  pave(south,[[-6535.7,-2085],[-6515,-2085],[-6514,-2081.5],[-6532.6,-2081.5]],paving);
  siteUse='road';
  // Join the next mapped road vertex along the lower shelf. The nearer vertex
  // is behind a steep bank and a service building. Widths are estimated.
  const tollExit=[[-6515,-2100.5,15.5],[-6500,-2101,13],[-6491,-2106,8],
    [-6484,-2114,6],[-6479,-2120,6],[-6473,-2123,6],[-6467,-2123,6],
    [-6459,-2117,6],[-6444,-2102,5.6],[-6435,-2094,5.6],[-6428,-2090,6],[-6421.4,-2086.7,6]];
  const exitSections=tollExit.map(([x,z,width],i)=>{
    const a=tollExit[Math.max(0,i-1)],b=tollExit[Math.min(tollExit.length-1,i+1)];
    const dx=b[0]-a[0],dz=b[1]-a[1],k=width/Math.hypot(dx,dz);
    return [[x-dz*k,z+dx*k],[x+dz*k,z-dx*k]];
  });
  exitSections[0]=[[-6515,-2085],[-6515,-2116]];
  roadSections(south,exitSections);
  // DataSF 19789000 (UNNAMED 077), the entire short connector at the exit.
  const tieIn=[[-6421.3828125,-2086.701904296875],[-6435.58203125,-2074.153564453125]];
  const tieHeading=Math.atan2(tieIn[1][0]-tieIn[0][0],tieIn[1][1]-tieIn[0][1]);
  roadSections(south,tieIn.map(([x,z])=>[-1,1].map(side=>
    [x+side*3*Math.cos(tieHeading),z-side*3*Math.sin(tieHeading)])));

  siteUse='terrace';
  pave(south,[[-6548,-2140],[-6516,-2140],[-6499,-2128],[-6484,-2125],[-6484,-2116],[-6548,-2116]],paving);
  const site=city.LANDMARK_SITES['Fort Point'];
  const walls=[];
  for(let i=0;i<site.ring.length;i+=2) walls.push({x:site.ring[i],z:site.ring[i+1]});
  // The parade floor reaches the outer gate. The casemate wings occupy its edges.
  const order=Drape.signedArea(walls)<0?walls: walls.slice().reverse();
  const triangles=Drape.earClip(order);
  for(let i=0;i<triangles.length;i+=3)
    pave(fort,triangles.slice(i,i+3).map(k=>[order[k].x,order[k].z]),parade);
  // Split link 2747 at the fitted pavement edge. Its eastern 41 m stay
  // public; replacing its CNN would also erase the rest of Marine Drive.
  const marineJoin=[-6382,-2253.248];
  const marine=[[-6565.5,-2437.4],[-6553.9,-2389.5],[-6552.7,-2384.5],
    [-6551.1,-2379.5],[-6542.2,-2351.5],[-6522.9,-2303.2],[-6507.9,-2288.9],
    [-6465.4,-2271.8],[-6411.563,-2257.468],marineJoin];
  const marineApproach=marine.at(-2);
  const marineSections=marine.map(([x,z],i)=>{
    const prev=marine[Math.max(0,i-1)],next=marine[Math.min(i+1,marine.length-1)];
    const dx=next[0]-prev[0],dz=next[1]-prev[1],scale=3.45/Math.hypot(dx,dz);
    return [[x-dz*scale,z+dx*scale],[x+dz*scale,z-dx*scale]];
  });
  siteUse='road';
  roadSections(fort,marineSections);
  // Parking bay and seawall follow the seaward road edge to the dead end.
  const outside=marineSections.slice(0,3).map(([,right])=>[right[0]+6.8,right[1]-1.6]);
  siteUse='parking';
  roadSections(fort,outside.map((far,i)=>[marineSections[i][1],far]));
  siteUse='road';
  const entry=[[-6599.2,-2402.6],[-6594.7,-2405.6]];
  roadSections(fort,[entry,[[-6589,-2388],[-6583,-2393]],[[-6577,-2381],[-6574,-2388]],
    [marineSections[3][0],marineSections[2][0]]]);
  roadSections(north,[bridgeMouth(route.northGate),[[-6949,-4894],[-6921,-4895]],
    [[-6952,-4907],[-6920,-4907]]]);
  // Flared highway approach and the loop of parking aisles on the near-level Marin bench.
  const bluff=[[-6874,-4930],[-6840,-4907],[-6832,-4899],[-6832,-4864]];
  // Leave the narrow diagonal bank above the entrance uncovered. The lane to
  // the tunnel stays west of it; the parking aisle returns around its south tip.
  siteUse='parking';
  rectangle(north,asphalt,-6952,-4930,-6927,-4907);
  rectangle(north,asphalt,-6927,-4913,-6908,-4907);
  pave(north,[[-6908,-4930],bluff[0],bluff[1],[-6908,-4907]],asphalt);
  // First northbound reach beyond the Vista Point turnoff. Follow the broad shelf
  // in the 2 m hillshade, avoiding the steep cut to its north. Estimated alignment.
  const continuation=[[[-6952,-4930],[-6952,-4907]],[[-6980,-4936],[-6986,-4914]],
    [[-7010,-4944],[-7015,-4922]],[[-7036,-4947],[-7042,-4926]],
    [[-7064,-4957],[-7072,-4936]],[[-7092,-4972],[-7102,-4952]],
    [[-7122,-4988],[-7133,-4968]]];
  siteUse='road';
  roadSections(north,continuation);
  siteUse='parking';
  pave(north,[[-6919,-4907],...bluff.slice(1),[-6919,-4864]],asphalt);
  siteUse='terrace';
  for(let i=0;i<18;i++) {
    const x=-6878+i*53/18,next=x+53/18;
    pave(north,[[x,-4864],[next,-4864],[next,terraceEdge(next)],[x,terraceEdge(x)]],aggregate);
  }
  prepareRoadbed();
  const highwayMaterials={asphalt,stone,cream,yellow,iron,
    turf:lawn, curtain:material(0x202525),
    rainbow:[0x9e403a,0xd77835,0xe1bb46,0x527b57,0x45778d,0x645480].map(color=>material(color))};
  if(full&&typeof document!=='undefined'){
    const panel=document.createElement('canvas');
    panel.width=384;panel.height=128;
    const ctx=panel.getContext('2d');
    ctx.fillStyle='#e9e6d9';ctx.fillRect(0,0,384,128);
    ctx.fillStyle='#892d22';ctx.fillRect(3,3,378,55);
    ctx.textAlign='center';ctx.font='bold 39px sans-serif';ctx.fillStyle='#ffffff';
    ctx.fillText('NO RIDERS',192,46);
    ctx.fillStyle='#242725';ctx.font='bold 28px sans-serif';ctx.fillText('MOTOR VEHICLES ONLY',192,104);
    const map=new THREE.CanvasTexture(panel);map.colorSpace=THREE.SRGBColorSpace;
    highwayMaterials.closureSign=new THREE.MeshStandardNodeMaterial({map,roughness:.83});

  }
  const mouths=[[exitSections[1][0],exitSections[2][0]],continuation.at(-1)];
  const roads=['parkway','waldo'].map((name,i)=>{
    const parts=city.createLandmarkParts();
    const road=buildGateHighway(city,parts,name,mouths[i],ground,highwayMaterials,full);
    finish(parts,`Golden Gate highway: ${name}`);
    return road;
  });
  const roofY=Math.max(...[-2114,-2105,-2096,-2087].map(z=>ground(-6523,z)))+6.5;
  const registry=full && city.DATA?.fullRegion?.streets?.registry;
  if(registry){
    const end=(x,z,dx,dz,width)=>({x,z,width,heading:Math.atan2(dx,dz)});
    const sites=[
      [south,'presidio',[end(-6421.4,-2086.7,6.6,3.3,12)]],
      [fort,'marine-drive',[end(...marineJoin,marineJoin[0]-marineApproach[0],marineJoin[1]-marineApproach[1],6.9)]],
      [north,'vista-point',[]]
    ];
    for(const [parts,name,ends] of sites){
      const polygons=planned.filter(piece=>piece.parts===parts).map(({ring})=>[...ring,ring[0]]);
      const extension=parts===south?roads[0]:parts===north?roads[1]:null;
      if(extension){
        for(const ring of extension.polygons){
          const level=extension.deckLevels.get(ring);
          polygons.push(level?{ring,...level}:ring);
        }
        polygons.push(...extension.roofs);
      }
      if(parts===south){
        const ring=[[-6527.4,-2117],[-6518.6,-2117],[-6518.6,-2084],[-6527.4,-2084],[-6527.4,-2117]];
        polygons.push({ring,minY:roofY,maxY:roofY+1.02});
      }
      registry.registerStreetSite({id:`golden-gate-${name}`,polygons,ends,
        heightAt:(x,z)=>extension?.heightAt(x,z)??(ground(x,z)+.05)});

    }
  }
  route=(yield ground)??route;
  for(const cross of gateCrossings){
    const parts=cross.z< -4000?north:south;
    for(let u=-cross.half+.75;u<cross.half;u+=1.45){
      const point=(s,t)=>[cross.x+s*cross.dx+t*cross.dz,cross.z+s*cross.dz-t*cross.dx];
      pave(parts,[point(u-.29,-1.6),point(u+.29,-1.6),point(u+.29,1.6),point(u-.29,1.6)],cream,.069,false);
    }
  }
  // Channel both walks to the signed crossing. Keep its whole 3.2 m throat open;
  // return the east fence into the lot so the diagonal shortcut meets a rail.
  const fence=points=>{
    for(let i=1;i<points.length;i++){
      const [x,z]=points[i-1],[X,Z]=points[i];
      const count=Math.ceil(Math.hypot(X-x,Z-z)/3.5);
      for(let k=0;k<count;k++){
        const at=(u,h)=>{const a=x+(X-x)*u,b=z+(Z-z)*u;return [a,ground(a,b)+h,b];};
        const post=at(k/count,.04);
        north.box(iron,post[0],post[1],post[2],.12,1.12,.12);
        for(const h of [.42,1.08])north.beam(iron,at(k/count,h),at((k+1)/count,h),.11,.12);
        north.beam(stone,at(k/count,.19),at((k+1)/count,.19),.31,.36);
      }
    }
  };
  fence([[-6922.9,-4877],[-6923.9,-4887],[-6924.6,-4893.9]]);
  fence([[-6925.5,-4898.2],[-6926,-4905],[-6924,-4909],[-6922,-4911]]);
  // A returning rider faces west at this rail; the crossing is to their
  // right (+Z). Mount the marker on the rail, outside the rideable throat.
  const markerX=-6926,markerZ=-4905,markerY=ground(markerX,markerZ)+1.08;
  north.box(green,markerX,markerY,markerZ,.14,.72,1.6,false);
  const arrow=(z,y)=>[markerX+.084,markerY+.36+y,markerZ+z];
  north.beam(cream,arrow(-.55,0),arrow(.54,0),.09,.09,false);
  for(const y of [-.22,.22])north.beam(cream,arrow(.54,0),arrow(.25,y),.09,.09,false);
  fence([[-6942.6,-4887],[-6943,-4890],[-6943.4,-4893.9]]);
  // Wayfinding faces the lot on one side and the returning walk on the other.
  const signX=-6918.9,signZ=-4905.7,signY=ground(signX,signZ);
  north.box(iron,signX,signY,signZ,.13,2.65,.13);
  north.box(green,signX,signY+1.6,signZ,2.5,.94,.14);
  for(const side of [-1,1]){
    const z=signZ+.081*side;
    // Two bridge towers and their sagging cable, legible without text on Light.
    for(const off of [-.82,-.34])north.beam(cream,[signX+off,signY+1.85,z],[signX+off,signY+2.38,z],.055,.04,false);
    for(const end of [-.82,-.34])north.beam(cream,[signX+end,signY+2.34,z],[signX-.58,signY+2.14,z],.044,.04,false);
    north.beam(cream,[signX-.99,signY+1.99,z],[signX-.16,signY+1.99,z],.065,.04,false);
    north.beam(cream,[signX+.18,signY+2.07,z],[signX+.9,signY+2.07,z],.095,.04,false);
    for(const dy of [-.2,.2])north.beam(cream,[signX+.17,signY+2.07,z],[signX+.43,signY+2.07+dy,z],.08,.04,false);
  }
  // This site replaces the regional service house and owns its measured solid.
  const houseX=-6512.3,houseZ=-2040.6,houseYaw=-.8437;
  const housePart=(mat,u,y,v,w,h,d)=>{
    const x=houseX+u*Math.cos(houseYaw)+v*Math.sin(houseYaw);
    const z=houseZ-u*Math.sin(houseYaw)+v*Math.cos(houseYaw);
    south.add(mat,new THREE.BoxGeometry(w,h,d),south.at(x,y+h/2,z,houseYaw),null,false);
  };
  if(full) {
    const feet=[ground(houseX,houseZ)];
    for(const u of [-50.25,50.25])for(const v of [-11.85,11.85]){
      feet.push(ground(houseX+u*Math.cos(houseYaw)+v*Math.sin(houseYaw),houseZ-u*Math.sin(houseYaw)+v*Math.cos(houseYaw)));
    }
    const houseBase=Math.min(...feet)-.02;
    city.RideGeometry?.addRegionalBox({x:houseX,y:(houseBase+61.5)/2,z:houseZ},
      {x:50.25,y:(61.5-houseBase)/2,z:11.85},houseYaw,{support:false});
    housePart(material(0xbba98c),0,houseBase,0,100.5,61.5-houseBase,23.7);
    housePart(cream,0,61.24,0,100.95,.52,24.15);
    for(const side of [-1,1]) {
      housePart(stone,0,56.1,side*11.9,99,.35,.23);
      for(let i=-45;i<=45;i+=5) {
        housePart(glass,i,56.46,side*11.89,4.1,2.05,.16);
        housePart(cream,i,56.46,side*11.99,.13,2.05,.09);
      }
    }
  }
  const fittings=city.createLandmarkParts();
  // Clocked canopy and glass booths. The historical roadway's six-lane centre remains open:
  // the booths sit on the new approach, beyond the full-width landing.
  for (const z of [-2114,-2105,-2096,-2087]) {
    const sill=frontage(south,-6523,z,3.5,2.35,1.3);
    south.box(red,-6523,sill,z,.72,roofY-sill,.68);
    south.box(cream,-6523,roofY-.55,z,7.8,.55,1.6);
    seatBox(south,stone,-6527,z,3.1,.33,1.1);
    if(full) {
      const nose=seatBox(south,yellow,-6519.5,z,3.3,.33,1.25);
      for(const x of [-6520.5,-6519.55,-6518.6])
        fittings.box(iron,x,nose,z,.38,.019,1.12,-.24);
      // The amber impact cushion faces approaching traffic. Chevrons stay on its
      // face rather than floating on the pavement where the wheel would hit them.
      south.box(yellow,-6517.92,nose,z,.36,.54,1.12);
      for(const side of [-1,1])
        fittings.beam(iron,[-6517.725,nose+.44,z],[-6517.725,nose+.12,z+side*.45],.08,.046);
      for(const x of [-6547,-6541,-6535,-6516,-6510,-6504,-6498,-6492,-6486])
        rectangle(south,cream,x,z-.085,x+3.6,z+.085,.068,false);
    }
  }
  south.box(red,-6523,roofY,-2100.5,8.8,.85,33);
  south.box(cream,-6523,roofY+.85,-2100.5,8.35,.17,32.6);
  for (const z of [-2109.5,-2100.5,-2091.5]) {
    if(full)pavementPool(-6523,z,4);
    south.box(iron,-6518.86,roofY+.98,z,.50,1.06,3.4);
    for(const side of [-1,1]){
      const x=-6518.86+side*.27,h=roofY+1.47;
      south.beam(lamp,[x,h+.32,z],[x,h-.22,z],.095);
      for(const s of [-1,1])south.beam(lamp,[x,h-.23,z],[x,h+.03,z+s*.27],.095);
    }
  }
  // Dial and hands on both faces; no canvas, downloaded lettering or clock texture.
  const dialY=roofY+2.03;
  for(const [r,x,mat] of [[1.46,-6523,red],[1.26,-6522.69,cream],[1.26,-6523.31,cream]]) {
    const geo=new THREE.CylinderGeometry(r,r,mat===red?.57:.08,32);
    geo.rotateZ(Math.PI/2);
    fittings.add(mat,geo,fittings.at(x,dialY,-2100.5),null,false);
  }
  for (const x of [-6522.63,-6523.37]) {
    for(let i=0;i<12;i++) {
      const a=i*Math.PI/6;
      fittings.beam(bronze,[x,dialY+.99*Math.cos(a),-2100.5+.99*Math.sin(a)],
        [x,dialY+1.13*Math.cos(a),-2100.5+1.13*Math.sin(a)],.05,.07);
    }
    fittings.beam(glass,[x,dialY,-2100.5],[x,dialY+.76,-2100.8],.085,.085);
    fittings.beam(glass,[x,dialY,-2100.5],[x,dialY+.35,-2099.98],.11,.11);
  }
  finish(fittings,'Golden Gate booth fittings',420);
  // On the shore side of the forecourt: rounded cafe windows, stepped eaves and a
  // main-cable section in two cradles. The terrace shares the asphalt edge at z=-2116.
  const cafeX=-6497,cafeZ=-2128;
  const cafeBase=ground(cafeX,cafeZ);
  south.cyl(stone,cafeX,cafeBase-2,cafeZ,6,6,3,16);
  south.cyl(glass,cafeX,cafeBase+1,cafeZ,5.95,5.95,2.5,16);
  for(let i=0;i<16;i++) {
    const a=i*Math.PI/8;
    south.box(cream,cafeX+5.91*Math.sin(a),cafeBase+1,cafeZ+5.91*Math.cos(a),.22,2.5,.22);
  }
  south.cyl(red,cafeX,cafeBase+3.5,cafeZ,6.8,6.8,.38,16);
  south.cyl(cream,cafeX,cafeBase+3.88,cafeZ,5.3,4.8,.5,16);
  const displayY=seatBox(south,stone,-6538,-2132,3.2,.6,1.9);
  const cable=new THREE.CylinderGeometry(.52,.52,2.7,20);
  cable.rotateZ(Math.PI/2);
  south.add(red,cable,south.at(-6538,displayY+.52,-2132),null,{sides:{maxSlices:8}});
  for(let i=-2;i<=2;i++) for(let j=-2;j<=2;j++) if(i*i+j*j<=5) {
    const z=-2132+i*.17,y=displayY+.52+j*.17;
    south.box(cream,-6536.64,y-.052,z,.035,.104,.104);
  }
  for (const x of [-6530,-6519,-6508]) {
    const rim=seatBox(south,stone,x,-2137.8,7.7,.32,2.3);
    south.box(lawn,x,rim,-2137.8,7.2,.16,1.85);
    if(full)for(let k=-2;k<=2;k++)
      south.add(green,new THREE.IcosahedronGeometry(1,0),south.at(x+k*1.36,rim+.38,-2137.8,.68*k,.87,.53,.70),null,false);
  }
  arrived('golden-gate-toll-plaza',-6541,-2121,-6511,-2121);
  finish(south,'Golden Gate toll plaza');

  if(full) {
    // Twin granite gutters end in iron gratings inside the parade square.
    for(const [x,z] of fortLights) {
      pavementPool(x,z,4);
      const h=ground(x,z);
      fort.cyl(iron,x,h,z,.095,.07,2.95,8);
      fort.cyl(lamp,x,h+2.95,z,.20,.14,.38,8);
      fort.cyl(iron,x,h+3.33,z,.24,.08,.13,8);
    }
    // A soldier course along each arcade threshold gives the brickwork a scale
    // at the far side of the parade, where the individual mortar joints resolve away.
    for(let i=0;i<walls.length;i++) {
      const a=walls[i],b=walls[(i+1)%walls.length];
      const inset=(p,s)=>[site.x+(p.x-site.x)*s,site.z+(p.z-site.z)*s];
      pave(fort,[inset(a,.606),inset(b,.606),inset(b,.56),inset(a,.56)],apron,.065,false);
    }
    for(const x of [-6611,-6605]) {
      rectangle(fort,apron,x,-2426,x+.38,-2414,.065,false);
      for(const z of [-2424,-2416])for(let k=0;k<6;k++)
        rectangle(fort,iron,x+.04,z+k*.09,x+.34,z+k*.09+.05,.071,false);
    }
  }
  // Stations from the committed region/roads.bin Marine Drive line, confirmed by the
  // named DataSF segment. Split the tangent at the parade entrance so the connector
  // ends on the drawn edge, rather than overlapping a strip or cutting across the bluff.
  for(let i=1;i<outside.length;i++) {
    const [ax,az]=outside[i-1],[bx,bz]=outside[i],length=Math.hypot(bx-ax,bz-az);
    const count=Math.ceil(length/3.2);
    const wallAt=k=>{
      const u=k/count,x=ax+(bx-ax)*u,z=az+(bz-az)*u;
      return [x,ground(x,z)+.22,z];
    };
    for(let k=0;k<count;k++) {
      const a=wallAt(k),b=wallAt(k+1);
      fort.beam(stone,a,b,.43,.48);
      if(!full)continue;
      fort.cyl(iron,a[0],a[1]+.19,a[2],.085,.07,.79,8);
      const left=[a[0],a[1]+.86,a[2]],right=[b[0],b[1]+.86,b[2]];
      const sag=[(a[0]+b[0])/2,(a[1]+b[1])/2+.54,(a[2]+b[2])/2];
      fort.beam(iron,left,sag,.034);fort.beam(iron,sag,right,.034);
      const dx=(bx-ax)/length,dz=(bz-az)/length;
      pave(fort,[[a[0]-.5,a[2]],[a[0]-.5+dx*.13,a[2]+dz*.13],
        [a[0]-5.7+dx*.13,a[2]+1.2+dz*.13],[a[0]-5.7,a[2]+1.2]],cream,.067,false);
    }
    if(full&&i===outside.length-1) {
      const b=wallAt(count);fort.cyl(iron,b[0],b[1]+.19,b[2],.085,.07,.79,8);
    }
  }
  arrived('fort-point-courtyard',-6621,-2410,-6601,-2434);
  finish(fort,'Marine Drive and Fort Point parade');

  if(full) {
    for(const [x,z] of lotLights) {
      pavementPool(x,z,6);
      const y=ground(x,z);
      north.cyl(iron,x,y,z,.12,.075,6.1,8);
      for(const side of [-1,1]){
        north.beam(iron,[x,y+5.9,z],[x,y+6.2,z+side*1.45],.12);
        north.box(lamp,x,y+6.04,z+side*1.47,.50,.16,1);
      }
    }
    // Centreline and local lane offset in metres (positive to the driver's right
    // going north). Keep both toll streams in separate open booth passages.
    const centre=section=>[(section[0][0]+section[1][0])/2,(section[0][1]+section[1][1])/2];
    const outer=[...roads[0].sections.slice().reverse(),
      {x:-6499,z:-2098.5},{x:-6505,z:-2100.3},{x:-6512,z:-2100.5},
      {x:-6520,z:-2100.5},{x:-6528,z:-2100.5},
      {x:-6541,z:-2100.5,booth:true}];
    const [gx,gz]=centre(bridgeMouth(route.southGate));
    const bend=new THREE.CubicBezierCurve(new THREE.Vector2(-6545,-2100.5),new THREE.Vector2(-6561,-2100.5),
      new THREE.Vector2(gx-6,gz+20),new THREE.Vector2(gx,gz));
    for(const p of bend.getSpacedPoints(18).slice(0,-1))outer.push({x:p.x,z:p.y});
    const marin=[{x:-6935,z:-4896},{x:-6937,z:-4904},{x:-6941,z:-4911},
      {x:-6947,z:-4916},...continuation.slice(0,-1).map(section=>{
        const [x,z]=centre(section);return {x,z};
      }),...roads[1].sections];
    for(const road of roads)for(const section of road.sections)section.heightAt=road.heightAt;
    const spine=[...outer,...route.trafficSpine,...marin],samples=[];
    // Uniform station spacing prevents the yaw at a two-metre control section
    // from being dominated by a long adjacent segment at the booth entrance.
    let walked=0,next=0;
    for(let i=1;i<spine.length;i++){
      const a=spine[i-1],b=spine[i],dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz);
      while(next<walked+len){
        const u=(next-walked)/len;
        samples.push({x:a.x+dx*u,z:a.z+dz*u,heightAt:(u<.5?a:b).heightAt});
        next+=2;
      }
      walked+=len;
    }
    samples.push(spine.at(-1));
    const fitted=samples.map((p,i)=>{
      let x=0,z=0;
      for(let j=-7;j<=7;j++){
        const q=samples[Math.max(0,Math.min(samples.length-1,i+j))];
        x+=q.x;z+=q.z;
      }
      return {x:x/15,z:z/15,heightAt:p.heightAt};
    });
    city.goldenGateHighwayLanes=[-6.4,6.4,-2.05,2.05].map((lateral,i)=>{
      const side=Math.sign(lateral),outerLane=i<2;
      const pts=fitted.map((p,j)=>{
        const a=fitted[Math.max(0,j-1)],b=fitted[Math.min(j+1,fitted.length-1)];
        const dx=b.x-a.x,dz=b.z-a.z;
        const booth=Math.abs(p.z+2100)<40?Math.max(0,Math.min(1,(26-Math.abs(p.x+6525))/15)):0;
        const turn=Math.exp(-(((p.x+6573)/16)**2+((p.z+2098)/18)**2));
        // The west shoulder narrows in plan on the skewed approach deck.
        // Move the four streams off that shoulder before its first bend and
        // spread them back into the full-width visitor junctions.
        const span=Math.max(0,Math.min(1,(-2111-p.z)/28,(p.z+4897)/36));
        // Recover the inside lane's full separation on the straight bridge.
        // Keep its existing line at both visitor approaches and tower bypasses.
        const midspan=Math.max(0,Math.min(1,(-2800-p.z)/120,(p.z+4100)/120));
        const offset=lateral+booth*(side*(outerLane?9:1.95)-lateral)
          -2*turn*[1,-.7,1,-.25][i]+span*[2.95,.5,1.55,1][i]+(i===2?.2*midspan:0);
        const k=offset/Math.hypot(dx,dz),laneX=p.x-dz*k,laneZ=p.z+dx*k;
        // The southern landing is skewed to the span. Keep the whole stream
        // inside the flare as its outside kerb turns towards the booths.
        const x=laneX+2.72*Math.exp(-(((laneX+6579)/16)**2+((laneZ+2107)/23)**2));
        const z=laneZ-.935*Math.exp(-(((laneX+6573)/15)**2+((laneZ+2092)/11)**2));
        return new THREE.Vector3(x,p.heightAt?.(x,z)??ground(x,z)+.05,z);
      });
      return {pts:side>0?pts:pts.reverse(),speed:outerLane?19:21,goldenGate:true,direction:side,coachLane:!outerLane};
    });
    delete route.trafficSpine;
  }
  for(let i=1;i<continuation.length;i++) {
    const centreStripe=section=>{
      const [[ax,az],[bx,bz]]=section;
      return [.496,.504].map(u=>[ax+(bx-ax)*u,az+(bz-az)*u]);
    };
    const [a,b]=centreStripe(continuation[i-1]),[c,d]=centreStripe(continuation[i]);
    pave(north,[a,b,d,c],cream,.065,false);
  }
  for(let i=1;i<bluff.length;i++) {
    const [ax,az]=bluff[i-1],[bx,bz]=bluff[i],n=Math.ceil(Math.hypot(bx-ax,bz-az)/3);
    const at=(j,h)=>{const x=ax+(bx-ax)*j/n,z=az+(bz-az)*j/n;return [x,ground(x,z)+h,z];};
    for(let j=0;j<n;j++) {
      north.beam(stone,at(j,.12),at(j+1,.12),.24,.30);
      north.beam(iron,at(j,1.02),at(j+1,1.02),.09,.12);
      north.cyl(iron,...at(j,.18),.065,.065,.86,8);
    }
  }
  for(let i=0;i<18;i++) {
    const x=-6878+i*53/18,next=x+53/18,z=terraceEdge(x),nextZ=terraceEdge(next);
    north.beam(stone,[x,ground(x,z)+.42,z],[next,ground(next,nextZ)+.42,nextZ],.84,.56);
    if(full) {
      north.beam(apron,[x+.03,ground(x,z)+.89,z],[next-.03,ground(next,nextZ)+.89,nextZ],.11,.62);
      if(i%2===0)pave(north,[[x,-4864],[x+.035,-4864],[x+.035,z-.3],[x,z-.3]],apron,.069,false);
    }
  }
  for(const z of [-4918,-4888]) {
    const last=z<-4900?-6862:-6840;
    for(let x=-6906;x<=last;x+=3)
      rectangle(north,cream,x,z,x+.12,z+5.1,.066,false);
    // Both caps use exactly the pavement triangles. A level box on the
    // steepest corner used to leave a wheel-high stone step on its low side.
    const front=z+5.70,back=z+7.20;
    rectangle(north,lawn,-6905.96,front+.16,last-.04,back-.16,.205,false);
    const outline=[[-6906,front],[last,front],[last,back],[-6906,back]];
    const sides=[];
    for(let i=0;i<4;i++){
      const [x,z]=outline[i],[X,Z]=outline[(i+1)%4],n=Math.ceil(Math.hypot(X-x,Z-z)*2);
      for(let j=0;j<n;j++){
        const point=(k,lift)=>{
          const a=x+(X-x)*k/n,b=z+(Z-z)*k/n;
          return [a,ground(a,b)+lift,b];
        };
        const a=point(j,.048),b=point(j+1,.048),c=point(j,.20),d=point(j+1,.20);
        sides.push(...a,...c,...b,...b,...c,...d);
      }
    }
    const kerb=new THREE.BufferGeometry();
    kerb.setAttribute('position',new THREE.Float32BufferAttribute(sides,3));
    kerb.computeVertexNormals();
    north.add(stone,kerb,null,null,{source:'golden-gate:parking-kerb'});
    pave(north,outline,stone,.20,true,'parking');
  }
  if(full) {
    for(const x of [-6895,-6868,-6842]) {
      rectangle(north,cream,x-1.9,-4876.24,x+.85,-4875.76,.068,false);
      pave(north,[[x+.85,-4877],[x+2.9,-4876],[x+.85,-4875]],cream,.068,false);
    }
  }
  // Round granite drum on the sloping shelf; its bottom reaches unchanged earth.
  const rim=Array.from({length:24},(_,i)=>ground(-6851+1.08*Math.cos(i*Math.PI/12),-4856+1.08*Math.sin(i*Math.PI/12)));
  const foot=Math.min(...rim)-.12,y=Math.max(...rim)+.53;
  north.cyl(stone,-6851,foot,-4856,1.08,1.08,y-foot,32);
  north.cyl(bronze,-6851,y-.04,-4856,.94,.94,.06,32);
  for(let i=0;i<8;i++) {
    const a=i*Math.PI/4;
    const corner=(u,v)=>[-6851+Math.sin(a)*u+Math.cos(a)*v,-4856+Math.cos(a)*u-Math.sin(a)*v];
    pave(north,[corner(1.3,-.20),corner(i%2?2.2:2.8,0),corner(1.3,.20)],bronze,.07,false);
  }
  // Bronze faces the span (+z). Shape the cloth in section: flared hem,
  // a pinched waist, square shoulders, high open collar and a low cap brim.
  const patina=material(0x494638,.62);patina.metalness=.48;
  const bead=new THREE.SphereGeometry(1,14,10);
  function oval(x,h,z,w,t,d,lean=0){
    north.add(patina,bead,north.at(-6851+x,y+h,-4856+z,0,w,t,d,0,lean),null,false);
  }
  function cloth(x,h,z,sections,depth,tilt=0){
    const profile=sections.map(([r,level])=>new THREE.Vector2(r,level));
    north.add(patina,new THREE.LatheGeometry(profile,20),north.at(-6851+x,y+h,-4856+z,0,1,1,depth,0,tilt),null,false);
  }
  for(const side of [-1,1]){
    const toe=side<0?.15:.03;
    oval(side*.18,.10,toe,.115,.093,.22);
    cloth(side*.18,.15,toe-.07,[[.12,0],[.115,.21],[.095,.34],[.14,.64],[.14,.78]],1,side*.09);
  }
  cloth(-.045,.69,0,[[.32,0],[.355,.045],[.32,.23],[.29,.36],[.36,.63],[.33,.72],[.19,.76]],.69,-.045);
  for(const side of [-1,1]){
    oval(side*.32,1.26,-.01,.105,.22,.125,side*.25);
    oval(side*.32,1.075,.07,.098,.14,.13,-side*.55);
    oval(side*.237,.997,.144,.083,.072,.076);
    oval(side*.145,1.48,-.015,.087,.16,.135,-side*.42);
    for(const level of [1.06,1.19,1.32])oval(side*.095,level,.205,.018,.018,.012);
  }
  oval(.016,1.595,.04,.154,.206,.152,-.09);
  oval(.023,1.598,.18,.043,.057,.065);
  oval(.012,1.756,.087,.205,.054,.231);
  oval(.01,1.80,.02,.21,.084,.187,-.08);
  // Gathered sea bag leaning on its base, with a folded neck and carry loop.
  cloth(.58,.025,-.08,[[.14,0],[.22,.035],[.225,.32],[.19,.51],[.105,.60],[.115,.65],[.038,.69]],.92,-.12);
  north.add(patina,new THREE.TorusGeometry(.076,.018,7,16),north.at(-6850.5,y+.70,-4856.08),null,false);
  arrived('marin-vista-point',-6871,-4859,-6841,-4859);
  finish(north,'Marin Vista Point');
  if (city.worldTier !== 'light') {
    // 003/013 show dry grass on open ridges, grey outcrop and low, irregular
    // patches of coastal scrub. Restrict growth to the steep faces, clear of the road bench.
    const crown=new THREE.IcosahedronGeometry(1,0);
    const chaparral=[material(0x716c48),material(0x626347),material(0x807855)];
    const rock=material(0x857c70);
    const groups=new Map([...chaparral,rock].map(mat=>[mat,[]]));
    const plantTransform=new THREE.Object3D();
    let seed=25901;
    function random() {
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      return seed/4294967296;
    }
    for(let cluster=0;cluster<880;cluster++) {
      const flank=cluster>=540;
      const x=flank?-7248+random()*576:-7510+random()*785;
      const z=flank?-4624+random()*448:-5230+random()*575;
      const shade=chaparral[cluster%chaparral.length];
      for(let plant=0;plant<9;plant++) {
        const px=x+(random()-.5)*35,pz=z+(random()-.5)*20;
        const y=ground(px,pz);
        if(!Number.isFinite(y)||y<6||px>-6980&&pz<-4850&&pz>-4960)continue;
        const rise=Math.hypot(ground(px+4,pz)-ground(px-4,pz),ground(px,pz+4)-ground(px,pz-4));
        if(rise<2.6)continue;
        const radius=1.1+random()*2.4;
        groups.get(rise>8?rock:shade).push([px,y-.18,pz,radius,random()*Math.PI]);
      }
    }
    const distantCrown=new THREE.OctahedronGeometry(1);
    for(const [mat,plants] of groups) {
      if(!plants.length)continue;
      const mesh=new THREE.InstancedMesh(crown,mat,plants.length);
      plants.forEach(([x,y,z,radius,yaw],i)=>{
        plantTransform.position.set(x,y,z);
        plantTransform.rotation.y=yaw;
        plantTransform.scale.set(radius*1.3,radius*.65,radius);
        plantTransform.updateMatrix();
        mesh.setMatrixAt(i,plantTransform.matrix);
      });
      mesh.name='Marin headland scrub and outcrops';
      mesh.computeBoundingSphere();
      parent.add(mesh);
      if(!visitorViews)continue;
      const distant=new THREE.InstancedMesh(distantCrown,mat,0);
      distant.instanceMatrix=mesh.instanceMatrix;
      distant.count=mesh.count;
      distant.boundingSphere=mesh.boundingSphere.clone();
      distant.visible=false;distant.name='Distant Marin scrub and outcrops';parent.add(distant);
      mesh.computeBoundingBox();
      visitorViews.push({near:mesh,distant,bounds:mesh.boundingBox});
    }
  }
  city.goldenGateArrivals=arrivals;
}
