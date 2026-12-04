// MIT © 2026 VibezZzCoder. Local continuations of US 101 outside the visitor roads.
// South: DataSF 3psu-pn9h, southbound CNNs 19256000, 19259000, 19260000,
// 15178000 and 15226000. North: estimated carriageway midpoint along the
// road bench on the USGS Marin bare-earth survey, ending inside Waldo Tunnel.
const parkway=[
  [-6478,-2081],[-6470,-2067],[-6466,-2050],[-6463,-2035],[-6457,-2018],[-6425,-1990],[-6389,-1948],
  [-6297,-1838],[-6251,-1787],[-6212,-1749],[-6156,-1701],[-6098,-1656],
  [-6007,-1607],[-5930,-1575],[-5839,-1545],[-5727,-1516],[-5677,-1504],
  [-5634,-1494],[-5617,-1489],[-5602,-1482],[-5587,-1472],[-5575,-1460],
  [-5570,-1444],[-5571,-1426],[-5575,-1406]
];
const waldo=[
  [-7166,-4998],[-7203,-5023],[-7241,-5062],[-7264,-5111],[-7273,-5161],
  [-7288,-5221],[-7311,-5283],[-7340,-5344],[-7374,-5408],[-7412,-5473],
  [-7445,-5534],[-7462,-5599],[-7468,-5661],[-7465,-5721],[-7436,-5760],
  [-7412,-5792],[-7396,-5824],[-7382,-5856],[-7370,-5888],[-7369,-5932],[-7368,-5980],[-7368,-6037],
  [-7370,-6065],[-7374,-6080],[-7381,-6094],[-7392,-6106],[-7405,-6116],
  [-7420,-6123],[-7438,-6126],[-7458,-6126]
];

export function buildGateHighway(city,parts,name,mouth,ground,material,full){
  const north=name==='waldo',path=north?waldo:parkway;
  const mid=[(mouth[0][0]+mouth[1][0])/2,(mouth[0][1]+mouth[1][1])/2];
  const axis=[mid,...path],sections=[],roofs=[],polygons=[],surface=[],faces=[],deckLevels=new Map();
  let length=0;
  const blend=(a,b,t)=>a+(b-a)*t;
  // Sample a level section every six metres. Keep the lower street and the
  // public terrain separate beneath the Presidio's elevated highway.
  for(let i=1;i<axis.length;i++){
    const [x,z]=axis[i-1],[X,Z]=axis[i],dx=X-x,dz=Z-z,d=Math.hypot(dx,dz);
    const count=Math.ceil(d/6);
    for(let j=0;j<count;j++)sections.push({x:x+dx*j/count,z:z+dz*j/count,s:length+d*j/count});
    length+=d;
  }
  sections.push({x:path.at(-1)[0],z:path.at(-1)[1],s:length});
  const layer=(x,z)=>north?null:
    // Lincoln Blvd and McDowell Ave run beneath US 101. At these stations
    // use a deck profile rather than dropping down to the lower street DEM.
    x>=-6415&&x<=-6360?55.6:
    x>=-6040&&x<=-5640?blend(50,22,(x+6040)/400):null;
  const startHeight=mouth.map(([x,z])=>ground(x,z)+.05);
  const startWidth=Math.hypot(mouth[1][0]-mouth[0][0],mouth[1][1]-mouth[0][1]);
  const leftStart=(mouth[0][0]-mid[0])*(mid[1]-path[0][1])+
    (mouth[0][1]-mid[1])*(path[0][0]-mid[0])>=0?0:1;
  const startNormal=mouth[leftStart].map((v,i)=>2*(v-mid[i])/startWidth);
  const mouthLevel=north?ground(-7368,-5980)+.06:22;
  if(north&&full){
    // The DEM is bare earth: its surface runs across the tunnel opening.
    // Only this straight entrance is below the roof and exposed from outside.
    city.waldoBore={x:-7368,z0:-6037,z1:-5974.67,halfWidth:9,
      floor:mouthLevel,roof:6.55,grade:.035,gradeStart:-5980};
  }
  for(let i=0;i<sections.length;i++){
    const q=sections[i],a=sections[Math.max(0,i-1)],b=sections[Math.min(i+1,sections.length-1)];
    const d=Math.hypot(b.x-a.x,b.z-a.z);
    q.nx=-(b.z-a.z)/d;q.nz=(b.x-a.x)/d;
    const u=Math.min(1,q.s/22),width=blend(startWidth/2,9,u);
    const nx=blend(startNormal[0],q.nx,u),nz=blend(startNormal[1],q.nz,u);
    const normalLength=Math.hypot(nx,nz);q.nx=nx/normalLength;q.nz=nz/normalLength;
    const under=north?q.z<-5980:q.x>-5640;
    const grade=layer(q.x,q.z);
    const shoulderHeight=Math.max(...[-1,-.5,0,.5,1].map(f=>
      ground(q.x+q.nx*width*f,q.z+q.nz*width*f)))+.12;
    let h=under?mouthLevel:Math.max(grade??-Infinity,shoulderHeight);
    if(!north&&q.x>=-6055&&q.x<-6040)h=blend(h,50,(q.x+6055)/15);
    if(north&&under)h+=.035*(-5980-q.z);
    q.y=blend((startHeight[0]+startHeight[1])/2,h,u);
    q.left=[q.x+q.nx*width,q.y,q.z+q.nz*width];
    q.right=[q.x-q.nx*width,q.y,q.z-q.nz*width];
    if(i===0){
      const side=(mouth[0][0]-q.x)*q.nx+(mouth[0][1]-q.z)*q.nz>=0?0:1;
      q.left=[mouth[side][0],startHeight[side],mouth[side][1]];
      q.right=[mouth[1-side][0],startHeight[1-side],mouth[1-side][1]];
    }
    q.covered=north?q.z<=-5980:q.x>=-5655.5;
    q.elevated=grade!==null;
  }
  // A partly sampled road cut in the regional DEM can put a section on
  // the high bank. Carry its height over the adjacent road, never the hill.
  for(const reverse of [false,true])for(let j=1;j<sections.length;j++){
    const i=reverse?sections.length-1-j:j,prev=sections[reverse?i+1:i-1],q=sections[i];
    if(!i||q.covered)continue;
    const low=prev.y-.095*Math.abs(q.s-prev.s);
    if(q.y<low)q.left[1]=q.right[1]=q.y=low;
  }
  const fill=[];
  for(let i=1;i<sections.length;i++){
    const q=sections[i];
    const prev=sections[i-1],[A,B,C,D]=[prev.left,q.left,q.right,prev.right];
    // Match the paving profile at every terrain-cell boundary on the mouth.
    // Its middle need not lie on the chord joining its two kerbs.
    const across=(section,u)=>{
      const l=section.left,r=section.right;
      const x=blend(l[0],r[0],u),z=blend(l[2],r[2],u);
      if(section.s>=22)return [x,section.y,z];
      const mx=blend(mouth[leftStart][0],mouth[1-leftStart][0],u);
      const mz=blend(mouth[leftStart][1],mouth[1-leftStart][1],u);
      const startMean=(startHeight[0]+startHeight[1])/2;
      return [x,section.y+(ground(mx,mz)+.05-startMean)*(1-section.s/22),z];
    };
    const strips=prev.s<22?24:1;
    for(let j=0;j<strips;j++){
      const a=across(prev,j/strips),b=across(q,j/strips);
      const c=across(q,(j+1)/strips),d=across(prev,(j+1)/strips);
      surface.push(...a,...b,...d,...d,...b,...c);
      faces.push([a,b,d],[d,b,c]);
    }
    // An elevated deck is not a replacement for streets below it.
    const ring=[A,B,C,D,A].map(p=>[p[0],p[2]]);
    polygons.push(ring);
    if(q.elevated||prev.elevated||q.covered){
      deckLevels.set(ring,{minY:Math.min(prev.y,q.y)-.65,maxY:Math.max(prev.y,q.y)+.65});
    }
    if(q.covered){
      // A rider below the viaduct can follow the open ground right up to
      // where it meets the tunnel. Reserve only the enclosed bore volume;
      // a shallow overlap under its floor prevents snapping onto the deck
      // from beneath. Ground below the slab and above the lid stays open.
      city.RideGeometry?.addPrism(ring.slice(0,-1).map(([x,z])=>({x,z})),
        Math.min(prev.y,q.y)-.45,Math.max(prev.y,q.y)+6.45,
        {source:`golden-gate:${name}:closed-bore`});
    }
    if(!full&&!q.covered)continue;
    // The short viaduct crosses Lincoln Boulevard. Carry it between
    // its abutments, without a support in the mapped street or sidewalk.
    if(full&&q.elevated&&q.x>-6050&&i%6===0){
      const earth=ground(q.x,q.z);
      if(Number.isFinite(earth)&&q.y-earth>3)parts.cyl(material.stone,q.x,earth-.3,q.z,1.1,.95,q.y-earth,10);
    }
    if(q.covered||q.elevated){
      // A lower road or hillside can see the underside of this slab.
      const bottom=p=>[p[0],p[1]-.4,p[2]];
      const [a,b,c,d]=[A,B,C,D].map(bottom);
      fill.push(...a,...d,...b,...d,...c,...b,...A,...a,...B,...B,...a,...b,
        ...D,...C,...d,...d,...C,...c);
    }
    if(q.covered){
      // Use the carriageway's actual mitred cross sections. Rectangular roof
      // planks leave daylight at the outside of every bend.
      const ceiling=Math.min(prev.y,q.y)+6.45;
      roofs.push({ring,minY:ceiling,maxY:ceiling+.7});
      parts.prism(material.stone,ring.slice(0,-1),ceiling,ceiling+.7);
      if(!prev.covered){
        // The marked threshold and its raised concrete lip share a footprint.
        // Through motor traffic continues into the covered section.
        const yaw=Math.atan2(q.x-prev.x,q.z-prev.z);
        const width=Math.hypot(prev.left[0]-prev.right[0],prev.left[2]-prev.right[2]);
        const boundaryYaw=Math.atan2(prev.left[2]-prev.right[2],prev.right[0]-prev.left[0]);
        const forward=[Math.sin(yaw),Math.cos(yaw)];
        // Return the portal frame into the banks rather than ending two
        // several-metre-tall side walls on their narrow cut faces.
        for(const side of [-1,1]){
          const edge=side>0?prev.left:prev.right;
          const wing=(offset,back)=>[edge[0]+side*prev.nx*offset-forward[0]*back,
            edge[2]+side*prev.nz*offset-forward[1]*back];
          parts.prism(material.stone,[wing(0,0),wing(.8,-.3),wing(4.8,3.8),wing(4.3,4.2)],
            Math.min(ground(...wing(4.5,4))??prev.y,prev.y)-.2,ceiling+.7);
        }
        parts.beam(material.cream,[prev.left[0],ceiling+.52,prev.left[2]],
          [prev.right[0],ceiling+.52,prev.right[2]],.32,.54);
        // A solid thick enough for a swept hopping wheel, tied into both wings.
        // Put the gate behind the facade so the dark bores retain real depth.
        const gateX=prev.x,gateZ=prev.z;
        const halfWidth=width/2+5,base=prev.y-2,height=ceiling+1-base;
        city.RideGeometry?.addBox({x:gateX,y:base+height/2,z:gateZ},
          {x:halfWidth,y:height/2,z:.85},boundaryYaw,{wheelSweep:true,source:`golden-gate:${name}:gate`});
        parts.box(material.curtain,gateX,base,gateZ,2*halfWidth,height,1.55,boundaryYaw);
        if(north){
          // Continuous headwall with two half-round reveals and painted arch bands.
          const face=new city.THREE.Shape();
          face.moveTo(-halfWidth,-1);
          for(const centre of [-4.5,4.5]){
            face.lineTo(centre-4.2,-1);
            face.absarc(centre,1.45,4.2,Math.PI,0,true);
            face.lineTo(centre+4.2,-1);
          }
          face.lineTo(halfWidth,-1);face.lineTo(halfWidth,8);face.lineTo(-halfWidth,8);face.closePath();
          const transform=parts.at(prev.x-2.5*forward[0],prev.y,prev.z-2.5*forward[1],boundaryYaw);
          parts.add(material.stone,new city.THREE.ExtrudeGeometry(face,{depth:.65,bevelEnabled:false,curveSegments:12}),transform,null,false);
          for(const centre of [-4.5,4.5])for(let j=0;j<material.rainbow.length;j++){
            const band=new city.THREE.RingGeometry(4.21+.11*j,4.32+.11*j,24,1,0,Math.PI);
            band.translate(centre,1.45,.665);parts.add(material.rainbow[j],band,transform,null,false);
            const reverse=band.clone();reverse.rotateY(Math.PI);reverse.translate(2*centre,0,.65);
            parts.add(material.rainbow[j],reverse,transform,null,false);
          }
        }else{
          parts.box(material.turf,prev.x,ceiling+.7,prev.z,width+5,.7,5,boundaryYaw);
          for(const offset of [-6,-2,2,6]){
            const x=gateX+prev.nx*offset-forward[0],z=gateZ+prev.nz*offset-forward[1];
            parts.box(material.cream,x,prev.y,z,3.8,1.15,.55,boundaryYaw);
            parts.box(material.yellow,x,prev.y+.72,z,3.86,.22,.6,boundaryYaw);
          }
        }
        const edge=prev.left;
        parts.box(material.iron,edge[0],edge[1],edge[2],.12,2.4,.12,yaw);
        const sign=material.closureSign??material.cream;
        parts.box(sign,edge[0],edge[1]+1.45,edge[2],2.3,.8,.12,yaw);
      }
    }
    for(const side of ['left','right']){
      const p=prev[side],v=q[side],raise=(w,dy)=>[w[0],w[1]+dy,w[2]];
      if(!q.elevated&&!q.covered){
        const lower=w=>[w[0],Math.min(w[1],ground(w[0],w[2])??w[1]),w[2]];
        const l=lower(p),r=lower(v);
        if(i%4===0&&p[1]-l[1]>1.7){
          // Cast concrete buttresses articulate the exposed retaining face.
          parts.box(material.stone,p[0],l[1]-.15,p[2],.68,p[1]-l[1]+.15,.75);
        }
        if(side==='left')fill.push(...p,...v,...l,...l,...v,...r);
        else fill.push(...p,...l,...v,...l,...r,...v);
      }
      parts.beam(material.stone,raise(p,.43),raise(v,.43),.86,.34);
      if(q.covered){
        parts.beam(material.stone,raise(p,3.3),raise(v,3.3),6.6,.65);
      }
    }
  }
  {
    const q=sections.at(-1),a=sections.at(-2);
    // The station belongs to the centre of a vehicle. Enclose its nose and
    // tail too, including the 2.4 m vertical dip used by the freeway loop.
    const yaw=Math.atan2(q.x-a.x,q.z-a.z),dx=Math.sin(yaw),dz=Math.cos(yaw);
    const cap=[q.left,q.right].map(([x,,z])=>[x+8*dx,z+8*dz]);
    const ring=[[q.left[0],q.left[2]],cap[0],cap[1],[q.right[0],q.right[2]]];
    roofs.push({ring:[...ring,ring[0]],minY:q.y+6.45,maxY:q.y+7.15});
    parts.prism(material.stone,ring,q.y+6.45,q.y+7.15);
    parts.prism(material.stone,ring,q.y-2.85,q.y-2.45);
    parts.box(material.stone,q.x,q.y-2.85,q.z,18.65,2.85,.3,yaw);
    for(const edge of [q.left,q.right]){
      parts.box(material.stone,edge[0]+4*dx,q.y-2.85,edge[2]+4*dz,.65,10,8,yaw);
    }
    parts.box(material.stone,q.x+8*dx,q.y-2.85,q.z+8*dz,19,10,.6,yaw);
  }
  const geom=new city.THREE.BufferGeometry();
  geom.setAttribute('position',new city.THREE.Float32BufferAttribute(surface,3));
  geom.computeVertexNormals();
  parts.add(material.asphalt,geom,null,null,{source:`golden-gate:highway:${name}`,shore:true,merge:false});
  if(fill.length){
    const sideGeometry=new city.THREE.BufferGeometry();
    sideGeometry.setAttribute('position',new city.THREE.Float32BufferAttribute(fill,3));
    sideGeometry.computeVertexNormals();
    parts.add(material.stone,sideGeometry,null,null,false);
  }
  function heightAt(x,z){
    for(const [a,b,c] of faces){
      const ax=x-a[0],az=z-a[2],bx=b[0]-a[0],bz=b[2]-a[2],cx=c[0]-a[0],cz=c[2]-a[2];
      const det=bx*cz-bz*cx,u=(ax*cz-az*cx)/det,v=(bx*az-bz*ax)/det;
      if(u>=-1e-7&&v>=-1e-7&&u+v<=1.0000001)return a[1]+u*(b[1]-a[1])+v*(c[1]-a[1]);
    }
    return null;
  }
  return {sections,polygons,roofs,deckLevels,length,heightAt};
}
