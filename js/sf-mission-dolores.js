(function () {
// SF Spin-off: EUC Thrills — MIT © 2026 VibezZzCoder.
// Local X points out toward Dolores Street. The front line, depth and width
// come from the existing mapped rings. Heights above the roof are photo estimates.
const city=window.NYC, T=city.THREE;
city.buildMissionDolores=function(P,site,frame,old) {
  const finish=new T.MeshStandardNodeMaterial({vertexColors:true,roughness:.9});
  if(city.cityUniforms){
    city.landmarkWash(finish,0xffdfb2,1.35,frame.y+1,old?10:28);
    finish.emissiveNode=finish.emissiveNode.mul(city.TSL.vertexColor().rgb);
  }
  const white=0xe9e4d7, sandstone=0xd8ccb3, cream=0xecdac2;
  const shadow=0x483d38, wood=0x53372a, tile=0xa95d46;
  const east=old ? [-2157.15,2720.05] : [-2163.2,2700.2];
  const dx=east[0]-frame.cx,dz=east[1]-frame.cz;
  const offsetX=dx*frame.cs+dz*frame.sn, offsetZ=dz*frame.cs-dx*frame.sn;
  function part(g,x,y,z,tint,contact=false) {
    const c=new T.Color(tint), colors=new Float32Array(3*g.attributes.position.count);
    for(let i=0;i<colors.length;i+=3){colors[i]=c.r;colors[i+1]=c.g;colors[i+2]=c.b;}
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    P.add(finish,g,P.at(x+offsetX,y,z+offsetZ),null,contact);
    g.dispose();
  }
  function box(x,y,z,depth,height,width,tint) {
    part(new T.BoxGeometry(depth,height,width),x,y+height/2,z,tint,{sides:{maxSlices:1}});
  }
  function round(x,y,z,r0,r1,height,tint,n=8) {
    part(new T.CylinderGeometry(r1,r0,height,n),x,y+height/2,z,tint,{sides:{maxSlices:4}});
  }
  function profile(points,x,depth,tint,contact=false) {
    const shape=new T.Shape(points.map(([z,y])=>new T.Vector2(-z,y)));
    const g=new T.ExtrudeGeometry(shape,{depth,bevelEnabled:false,curveSegments:1});
    g.rotateY(Math.PI/2);
    part(g,x,0,0,tint,contact);
  }
  function arch(z,y,r,height,x,tint) {
    const points=[[z-r,y],[z+r,y]];
    for(let i=0;i<=12;i++){
      const a=i*Math.PI/12;
      points.push([z+r*Math.cos(a),y+height-r+r*Math.sin(a)]);
    }
    profile(points,x,.065,tint);
  }
  // The raised archivolt is a ribbon rather than a stack of solid discs.
  function moulding(z,y,r,spring,x,thickness,tint) {
    const vertices=[];
    for(let i=0;i<18;i++){
      const point=(k,w)=>[0,spring+(r+w)*Math.sin(k*Math.PI/18),z+(r+w)*Math.cos(k*Math.PI/18)];
      vertices.push(...point(i,0),...point(i+1,thickness),...point(i,thickness),
        ...point(i,0),...point(i+1,0),...point(i+1,thickness));
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));g.computeVertexNormals();
    part(g,x,0,0,tint);
    for(const side of [-1,1])box(x-.05,y,z+side*(r+thickness/2),.10,spring-y,thickness,tint);
  }
  function belfry(z,level) {
    // CylinderGeometry's eight corners are at multiples of 45 degrees; set
    // each arched reveal on its own tangent, following the taper of the drum.
    for(let i=0;i<8;i++){
      const theta=(i+.5)*Math.PI/4,c=Math.cos(theta),s=Math.sin(theta);
      const point=(u,v)=>{
        const radius=(2.9-.32*v/3.6)*Math.cos(Math.PI/8)+.018;
        return [radius*c-u*s,v,radius*s+u*c];
      };
      const edge=[[-.68,.32],[.68,.32],[.68,2.2]];
      for(let j=1;j<=10;j++)edge.push([.68*Math.cos(j*Math.PI/10),2.2+.68*Math.sin(j*Math.PI/10)]);
      const vertices=[];
      for(let j=0;j<edge.length;j++)vertices.push(...point(0,1.4),...point(...edge[(j+1)%edge.length]),...point(...edge[j]));
      const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
      g.computeVertexNormals();part(g,-2.35,level,z,shadow);
      // A raised surround round each opening (photo church): a ribbon from the reveal's
      // edge out to an edge 20% larger, a few centimetres proud of the drum.
      const proud=(u,v,k)=>{const q=point(u*k,1.4+(v-1.4)*k);const r=1+.03/Math.hypot(q[0],q[2]);return [q[0]*r,q[1],q[2]*r];};
      const ring=[];
      for(let j=1;j<edge.length;j++){
        const a=edge[j],b=edge[(j+1)%edge.length];
        if(j===edge.length-1)continue;
        ring.push(...proud(...a,1),...proud(...b,1),...proud(...b,1.22),...proud(...a,1),...proud(...b,1.22),...proud(...a,1.22));
      }
      for(const side of [0,1]){const a=edge[side],b=edge[side+1];
        ring.push(...proud(...a,1),...proud(...b,1),...proud(...b,1.22),...proud(...a,1),...proud(...b,1.22),...proud(...a,1.22));}
      const r=new T.BufferGeometry();r.setAttribute('position',new T.Float32BufferAttribute(ring,3));
      r.computeVertexNormals();part(r,-2.35,level,z,0xf4ecdf);
    }
  }
  function cross(x,y,z,size){
    box(x,y,z,.10,size,.12,0x595049);
    box(x,y+size*.62,z,.12,.11,size*.65,0x595049);
  }
  const length=old?45:56, half=old?6.15:12.3, eave=old?6.7:13, rise=old?3.15:4;
  profile([[-half,-1],[half,-1],[half,eave],[0,eave+rise],[-half,eave]],-length,length,
    old?white:sandstone,{sides:{maxSlices:1}});
  profile([[-half-.38,eave],[0,eave+rise+.16],[half+.38,eave],[half+.38,eave+.22],
    [0,eave+rise+.4],[-half-.38,eave+.22]],-length-.22,length+.68,tile);
  if(old) {
    profile([[-6.53,6.56],[0,9.82],[6.53,6.56],[6.53,6.75],[0,10.04],[-6.53,6.75]],-.1,1.02,wood);
    arch(0,0,1.17,3.3,.02,wood);
    for(const z of [-4.9,-3,3,4.9]) {
      box(.19,0,z,.74,1.13,.8,white);
      round(.21,1.13,z,.35,.26,3.5,0xd7cbb6,10);
      box(.22,4.63,z,.76,.28,.75,cream);
    }
    box(.36,4.91,0,1.56,.29,11.5,wood);
    for(let i=-12;i<=12;i++)box(1.08,5.2,i*.44,.065,.64,.065,wood);
    box(1.08,5.84,0,.10,.10,11.25,wood);
    for(const z of [-2.62,0,2.62]){
      moulding(z,6.14,.57,7.15,.125,.15,0xc7bfad);
      arch(z,6.22,.55,1.43,.025,shadow);
      round(.12,6.43,z,.31,.14,.41,0x796c46);
    }
    cross(.11,10,0,1.03);
  } else {
    const width=5.4,bright=0xf5eee1,shade=0xcfc3ab,deep=0x3b312b;
    for(const z of [-9.25,9.25]){
      box(-2.35,-1,z,5.3,19,width,sandstone);
      // Darker plinth, corner pilasters and string courses give the plain tower
      // bases light and shade; a tall arched niche at each level of the front.
      box(-2.35,-1,z,5.6,1.95,width+.3,0xb8aa92);
      for(const c of [-2.45,2.45])box(.39,.95,z+c,.18,17.05,.5,shade);
      for(const y of [6.1,12.3])box(-2.35,y,z,5.66,.32,width+.36,cream);
      for(const [y,r,h] of [[7.1,.62,3.6],[13.25,.5,2.9]]){
        arch(z,y,r,h,.31,deep);
        moulding(z,y,r,y+h-r,.33,.16,bright);
        box(.4,y-.22,z,.2,.22,2*r+.5,cream);
      }
      for(const c of [-2.45,2.45])for(const d of [-2.45,2.45]){
        round(-2.35+c,18.58,z+d,.16,.24,.42,cream,6);round(-2.35+c,19.0,z+d,.22,.05,.38,bright,6);
      }
      box(-2.35,18,z,5.55,.58,width+.36,cream);
      for(const level of [18.58,22.68]){
        round(-2.35,level,z,2.9,2.58,3.6,cream);
        belfry(z,level);
        round(-2.35,level+3.6,z,3.02,2.81,.5,sandstone);
      }
      round(-2.35,26.78,z,2.75,2.28,.7,cream);
      const dome=new T.SphereGeometry(1,16,7,0,Math.PI*2,0,Math.PI/2);
      dome.scale(2.29,2.7,2.29);part(dome,-2.35,27.48,z,0xad7456);
      round(-2.35,30.13,z,.52,.14,.9,cream);
      cross(-2.35,31.03,z,1.54);
    }
    profile([[-6.6,12],[-6.6,15.7],[-4,15.3],[-2.6,17.1],[0,20.5],[2.6,17.1],[4,15.3],[6.6,15.7],[6.6,12]],
      -1.8,2.22,cream);
    // Frontispiece (photos church, basilica-facade): a bright slab standing proud of
    // the body round the portal, the doorway cut through it in receding orders.
    box(.175,-1,-3.3,.35,18.2,2.1,bright);box(.175,-1,3.3,.35,18.2,2.1,bright);
    box(.175,5.0,0,.35,12.2,4.5,bright);
    {
      const pts=[[-2.25,2.89],[-2.12,2.89]];
      for(let i=0;i<=16;i++){const a=Math.PI-i*Math.PI/16;pts.push([2.12*Math.cos(a),2.89+2.12*Math.sin(a)]);}
      pts.push([2.25,2.89],[2.25,5.0],[-2.25,5.0]);
      profile(pts,0,.35,bright);
      box(.175,-1,-2.18,.35,3.89,.14,bright);box(.175,-1,2.18,.35,3.89,.14,bright);
    }
    for(const [x,r,t,tint] of [[.33,2.0,.12,0xe9dfcc],[.22,1.98,.1,shade],[.12,1.92,.08,0xbfb29b]])moulding(0,0,r-t,2.89,x,t,tint);
    arch(0,7.3,2.5,6.7,.44,cream);
    arch(0,7.55,1.95,5.9,.515,shadow);
    arch(0,0,1.9,4.8,.04,wood);
    moulding(0,0,1.92,2.89,.28,.28,cream);
    // A statue niche over the window and finials at the crest's shoulders.
    arch(0,15.0,.45,1.7,.55,deep);moulding(0,15.0,.47,16.23,.57,.12,bright);
    for(const sign of [-1,1]){round(.4,15.2,sign*4.6,.2,.3,.5,cream,6);round(.4,15.7,sign*4.6,.28,.04,.55,bright,6);}
    moulding(0,7.52,1.97,11.48,.64,.28,0xd8c5a6);
    for(const z of [-2.84,2.84]){
      for(const [y,h,r] of [[.1,1.2,.49],[1.3,1.35,.41],[2.65,.84,.52],[3.49,1.28,.39],[4.77,.6,.53],[5.37,1.2,.38]]){
        round(.30,y,z,r,r*.65,h,cream);
        box(.32,y+h-.12,z,.94,.15,2*r+.08,0xd7c3a6);
      }
      for(const y of [7.0,9.5,12.1])round(.4,y,z,.38,.2,1.15,cream);
      round(.40,14,z,.47,.08,1.08,cream);
    }
    for(const [y,width] of [[5.7,6.9],[6.15,7.3],[6.68,6.5],[14.0,5.6]])
      box(.32,y,0,1,.19,width,cream);
    // Stepped shoulders curl back around the upper window, leaving the
    // central glass clear. Small lobes catch the light on the cream stone.
    for(const sign of [-1,1]){
      profile([[2,13.6],[2.2,14.9],[3.0,15.6],[3.6,15.2],[3.85,14.6],[3.46,14.55],
        [3.13,15.02],[2.8,14.79],[2.74,14.05],[3.35,13.6]].map(([z,y])=>[z*sign,y]),.5,.38,cream);
      for(const [z,y] of [[3.82,6.9],[4.95,12.6],[5.75,15.5]]){
        round(.25,y,z*sign,.34,.42,.27,0xd7bea0);
        round(.25,y+.27,z*sign,.4,.12,.85,cream);
      }
      for(let i=0;i<5;i++)box(.74,7+i*.94,sign*2.77,.24,.24,.76,0xbda382);
    }
    cross(.2,20.35,0,1.78);
    for(const z of [-5.1,-3.5,3.5,5.1]) {
      box(.18,0,z,.95,1.23,1.12,cream);
      round(.18,1.23,z,.49,.38,10.6,cream,8);
      box(.18,11.83,z,1.18,.72,1.28,cream);
    }
  }
  return {cover:false,churchSilhouette(parts){
    const wall=new T.MeshStandardNodeMaterial({color:old?white:sandstone,roughness:.94});
    const roof=new T.MeshStandardNodeMaterial({color:tile,roughness:.94});
    parts.add(wall,new T.BoxGeometry(length,eave,half*2),parts.at(offsetX-length/2,eave/2,offsetZ),null,false);
    const vertices=[0,0,-half,0,rise,0,0,0,half, length,0,-half,length,rise,0,length,0,half];
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    g.setIndex([0,2,1,3,4,5,0,1,4,0,4,3,1,2,5,1,5,4]);
    g.computeVertexNormals();parts.add(roof,g,parts.at(offsetX-length,eave,offsetZ),null,false);
    if(!old)for(const z of [-9.25,9.25]){
      parts.add(wall,new T.BoxGeometry(5.3,18,5.4),parts.at(offsetX-2.35,9,z+offsetZ),null,false);
      parts.add(wall,new T.CylinderGeometry(2.46,2.92,9.4,8),parts.at(offsetX-2.35,22.7,z+offsetZ),null,false);
      parts.add(roof,new T.ConeGeometry(2.48,3.28,8),parts.at(offsetX-2.35,29.04,z+offsetZ),null,false);
    }
  }};
};
})();
