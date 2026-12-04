function referenceGeometry(segments,light) {
  const {THREE:T,TSL:S}=city;
  const g=new T.BufferGeometry();
  if (light) {
    g.setAttribute('position',new T.Float32BufferAttribute(segments,3));
    return g;
  }
  const count=segments.length/7, positions=new Float32Array(count*12), tangents=new Int8Array(count*16);
  const indices=count*4>65535 ? new Uint32Array(count*6) : new Uint16Array(count*6);
  for(let i=0;i<count;i++) {
    const s=i*7,dx=segments[s+3]-segments[s],dy=segments[s+4]-segments[s+1],dz=segments[s+5]-segments[s+2];
    const n=127/(Math.hypot(dx,dy,dz)||1);
    for(let k=0;k<4;k++) {
      const j=s+(k>=2?3:0);
      positions.set([segments[j],segments[j+1],segments[j+2]],i*12+k*3);
      tangents.set([Math.round(dx*n),Math.round(dy*n),Math.round(dz*n),(k%2?1:-1)*(segments[s+6]?55:127)],i*16+k*4);
    }
    const v=i*4;
    indices.set([v,v+2,v+1,v+1,v+2,v+3],i*6);
  }
  g.setAttribute('position',new T.BufferAttribute(positions,3));
  g.setAttribute('wire',new T.BufferAttribute(tangents,4,true));
  g.setIndex(new T.BufferAttribute(indices,1));
  return g;
}
