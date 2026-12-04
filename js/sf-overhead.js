(function () {
const city=window.NYC;
function readOverhead({header,buf,offset},light) {
  if (header.format!=='sf-overhead' || header.version!==1 || header.tier!==(light?'light':'full'))
    throw Error('Invalid overhead data or tier');
  let end=0;
  function array(name,Type,stride) {
    const field=header.layout[name];
    if (!field || field.offset!==end || !Number.isSafeInteger(field.length) || field.length<0 || field.length%stride)
      throw Error(`Invalid overhead array: ${name}`);
    end+=field.length*Type.BYTES_PER_ELEMENT;
    return new Type(buf,offset+field.offset,field.length);
  }
  const poles=array('poles',Float64Array,4), fittings=array('fittings',Float64Array,16);
  const positions=array('positions',Float32Array,6), directions=array('directions',Int8Array,4);
  if (offset+end!==buf.byteLength || directions.length!==(light?0:positions.length/6*4))
    throw Error('Invalid overhead buffer layout');
  return {poles,fittings,positions,directions};
}
// A camera-facing ribbon. Signed width and unit tangent occupy four bytes per
// corner. Increase the footprint to ~two pixels and attenuate its coverage
// continuously; crossing the pixel threshold must not pop the line on/off.
function wireMesh(data,light) {
  const {THREE:T,TSL:S}=city;
  const g=new T.BufferGeometry();
  if (light) {
    g.setAttribute('position',new T.BufferAttribute(data.positions,3));
    return new T.LineSegments(g,new T.LineBasicNodeMaterial({color:0x343638}));
  }
  const count=data.positions.length/6, positions=new Float32Array(count*12), tangents=new Int8Array(count*16);
  const indices=count*4>65535 ? new Uint32Array(count*6) : new Uint16Array(count*6);
  for(let i=0;i<count;i++) {
    for(let k=0;k<4;k++) {
      const j=i*6+(k>=2?3:0), p=i*12+k*3, t=i*16+k*4;
      positions[p]=data.positions[j]; positions[p+1]=data.positions[j+1]; positions[p+2]=data.positions[j+2];
      tangents[t]=data.directions[i*4]; tangents[t+1]=data.directions[i*4+1]; tangents[t+2]=data.directions[i*4+2];
      tangents[t+3]=(k%2?1:-1)*data.directions[i*4+3];
    }
    const v=i*4;
    indices.set([v,v+2,v+1,v+1,v+2,v+3],i*6);
  }
  g.setAttribute('position',new T.BufferAttribute(positions,3));
  g.setAttribute('wire',new T.BufferAttribute(tangents,4,true));
  g.setIndex(new T.BufferAttribute(indices,1));
  const m=new T.MeshBasicNodeMaterial({color:0x28292a,side:T.DoubleSide,transparent:true,depthWrite:false});
  m.forceSinglePass=true;
  const attr=S.attribute('wire','vec4'), eye=S.cameraPosition.sub(S.positionGeometry);
  const eyeDepth=S.cameraViewMatrix.mul(S.vec4(S.positionGeometry,1)).z.negate().max(.1);
  const pixel=eyeDepth.mul(2).div(S.cameraProjectionMatrix.element(1).y.mul(S.screenSize.y));
  const radius=attr.w.abs().mul(.018), half=radius.max(pixel.mul(.95));
  const perpendicular=S.cross(eye,attr.xyz);
  m.positionNode=S.positionGeometry.add(perpendicular.div(S.length(perpendicular).max(.001)).mul(attr.w.sign()).mul(half));
  const edge=S.varying(attr.w.sign(),'vOverheadEdge');
  m.opacityNode=S.varying(radius.div(half).pow(.55),'vOverheadCoverage').mul(S.float(1).sub(edge.abs().smoothstep(.32,1)));
  return new T.Mesh(g,m);
}
Object.assign(city,{readOverhead,wireMesh});
})();
