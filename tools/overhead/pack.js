// Runs in the offline compiler's isolated page. The reference geometry uses the
// unmodified c85ebd4 packing algorithm, independently of the runtime decoder.
async function packOverhead(segments,poles,fittings,geometry,stats,light) {
  const step=light?6:7, count=segments.length/step;
  const positions=new Float32Array(count*6), directions=new Int8Array(light?0:count*4);
  for(let i=0;i<count;i++) {
    for(let j=0;j<6;j++) positions[i*6+j]=segments[i*step+j];
    if(!light) directions.set(geometry.attributes.wire.array.subarray(i*16+4,i*16+8),i*4);
  }
  const poleValues=new Float64Array(poles.length*4);
  poles.forEach(({elements:e},i)=>poleValues.set([e[12],e[13],e[14],e[5]],i*4));
  const matrices=list=>Float64Array.from(list.flatMap(m=>m.elements));
  const arrays={poles:poleValues,fittings:matrices(fittings),positions,directions};
  const reference={positions:geometry.attributes.position.array,poles:Float32Array.from(matrices(poles)),
    fittings:Float32Array.from(arrays.fittings)};
  if(!light) Object.assign(reference,{directions:geometry.attributes.wire.array,indices:geometry.index.array});
  const digests={};
  for(const [name,arr] of Object.entries(reference)) {
    const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',arr));
    digests[name]=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  }
  return {arrays,digests,stats};
}
