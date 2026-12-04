// SF Spin-off: EUC Thrills — © 2026 VibezZzCoder — MIT.
// Column packing is lossless: the ordinary front records and all their identity flags decode verbatim.
export function decodeHouseFronts(file) {
  const {header,buf,offset}=file;
  if(header.version===3)return file;
  const {count,stride,units,active}=header;
  const maskSize=Math.ceil(units/8),baseSize=count*stride+units*4;
  if(header.version!==4 || !Number.isSafeInteger(count) || count<1 || stride!==24 || !Number.isSafeInteger(units) || units<1 ||
      !Number.isSafeInteger(active) || active<0 || active>units ||
      buf.byteLength-offset!==baseSize+maskSize+active*32)throw Error('Invalid sidewalk frontage payload');
  const packed=new Uint8Array(buf,offset),base=new Uint8Array(baseSize);
  let cursor=0;
  function restore(start,rows,width){
    for(let col=0;col<width;col++)for(let i=0;i<rows;i++)base[start+i*width+col]=packed[cursor++];
  }
  restore(0,count,stride);restore(count*stride,units,4);
  const view=new DataView(base.buffer);let entry=0;
  for(let i=0;i<count;i++){const k=i*stride+20;entry+=view.getUint32(k,true);view.setUint32(k,entry,true);}
  const membership=packed.subarray(cursor,cursor+maskSize);cursor+=maskSize;
  // Eight RGBA texels per unit: five sill, five garage and five stoop height
  // words, then one unused word. Zero means that station has no fitted walk.
  const profile=new Uint8Array(4096*Math.ceil(units*32/4096));let record=0;
  for(let i=0;i<units;i++){
    if(!(membership[i>>3]&(1<<(i%8))))continue;
    function word(j){const k=cursor+record+2*j*active;return (packed[k]|packed[k+active]<<8)<<16>>16;}
    const mask=word(15);
    if(mask<=0)throw Error('Invalid sidewalk station mask');
    for(let group=0;group<3;group++){
      let level=0,slope=0;
      for(let station=0;station<5;station++){
        const n=group*5+station,c=word(n);
        if(station===0)level=c;
        else {slope=station===1?c:slope+c;level+=slope;}
        if(mask&(1<<n)){
          const k=i*32+2*n,code=32768+level;
          if(code<1||code>65535)throw Error('Sidewalk station height out of range');
          profile[k]=code&255;profile[k+1]=code>>8;
        }
      }
    }
    record++;
  }
  if(record!==active)throw Error('Invalid fitted opening count');
  const drops=new Map(header.drops);
  for(const [ordinal,ticks] of drops)if(!Number.isInteger(ordinal)||ordinal<0||ordinal>=count||!Number.isInteger(ticks)||ticks<1)
    throw Error('Invalid foundation depth');
  return {header,buf:base.buffer,offset:0,profile,drops};
}
