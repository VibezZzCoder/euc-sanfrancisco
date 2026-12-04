// MIT © 2026 VibezZzCoder. Construction and drawing use the same four-metre facets.
import * as T from 'three/webgpu';
import { markStaticGeometry } from './geometry-residency.js';
import { lightHeight } from './sf-light-terrain.js';

export function installPresidioShelf(terrain, land, {header,buf,offset}) {
  if(header.format!=='sf-presidio-shelf'||header.version!==1||header.cell!==4||
    !Array.isArray(header.tiles)||header.tiles.length>48)throw Error('Invalid Presidio shelf');
  const deltas=new Int16Array(buf,offset);let cursor=0;
  const fields=header.tiles.map(([x0,z0,nx,nz])=>{
    if(![x0,z0,nx,nz].every(Number.isInteger)||nx!==17||nz<2||nz>160||cursor+nx*nz>deltas.length)
      throw Error('Invalid Presidio shelf strip');
    const h=new Float32Array(nx*nz);
    for(let j=0;j<nz;j++)for(let i=0;i<nx;i++)h[j*nx+i]=lightHeight(land,x0+4*i,z0+4*j)+deltas[cursor++]/1000;
    return {x0,z0,nx,nz,h,step:4,rect:true,presidio:true,preserveStreetGrid:true};
  });
  if(cursor!==deltas.length)throw Error('Truncated Presidio shelf');
  terrain.patches.unshift(...fields);
  return fields;
}

// One submission. Positions and normals never change. Near indices are the
// native facets; the distant strip uses the same heights at wider intervals.
export function drawPresidioShelf(parent, material, fields, sea, light=false) {
  if(!fields?.length)return;
  const positions=[],strips=[],skirtTop=[];
  for(const {x0,z0,nx,nz,h,step} of fields){
    const start=positions.length/3;
    for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){
      const y=h[j*nx+i];positions.push(x0+i*step,y<=sea+.05?sea-.6:y,z0+j*step); // just under the water: a deeper drop tilted the shore normals and shaded far triangles dark
    }
    const levels=[1,2,8,16].map(stride=>{
      const list=[];
      for(let j=0;j<nz-1;j+=stride)for(let i=0;i<nx-1;i+=stride){
        const a=j*nx+i,b=j*nx+Math.min(nx-1,i+stride),c=Math.min(nz-1,j+stride)*nx+i,d=c+b-a;
        // a cell is left out only when everything inside it is under water (at a
        // coarse level its corners alone can all be wet over land in between)
        let dry=false;
        for(let jj=j;jj<=Math.min(nz-1,j+stride)&&!dry;jj++)for(let ii=i;ii<=Math.min(nx-1,i+stride);ii++)if(h[jj*nx+ii]>sea+.05){dry=true;break;}
        if(!dry)continue;
        list.push(start+a,start+c,start+b,start+b,start+c,start+d);
      }
      // Coarse regional tiles no longer retain their finest stride for this
      // shelf. Cover the distant LOD join down to the tile's existing skirt.
      if(stride>1){
        function skirt(edge){
          let previous;
          for(const k of edge){
            const v=start+k,low=positions.length/3;
            positions.push(positions[v*3],positions[v*3+1]-8,positions[v*3+2]);skirtTop.push(low,v);
            if(previous)list.push(previous.v,previous.low,v,v,previous.low,low);
            previous={v,low};
          }
        }
        const range=n=>Array.from({length:Math.ceil((n-1)/stride)+1},(_,i)=>Math.min(n-1,i*stride));
        const cols=range(nx),rows=range(nz);
        skirt(cols);skirt(cols.map(i=>(nz-1)*nx+i).reverse());
        // At the far level a strip's side joins its neighbour at the same
        // heights; only the outermost sides keep a skirt.
        const shared=dx=>stride>8&&fields.some(f=>f.x0===x0+dx&&f.z0<z0+4*(nz-1)&&f.z0+4*(f.nz-1)>z0);
        if(!shared(-64))skirt(rows.map(j=>j*nx).reverse());
        if(!shared(64))skirt(rows.map(j=>j*nx+nx-1));
      }
      return list;
    });
    strips.push({x:x0+32,z:z0+(nz-1)*2,extent:(nz-1)*2,levels:levels.map(list=>Uint32Array.from(list))});
  }
  const geom=new T.BufferGeometry();geom.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  if(light){
    // The phone world's terrain material reads vertexColor() as its base:
    // give the shelf the same colour rule as sf-light-terrain.js geometry().
    const colours=new Float32Array(positions.length),c=new T.Color(),green=new T.Color(0x667553),rock=new T.Color(0x797569);
    for(let i=0;i<positions.length;i+=3){
      c.copy(green).lerp(rock,Math.min(1,Math.max(0,positions[i+1]-200)/600));c.toArray(colours,i);
    }
    geom.setAttribute('color',new T.Float32BufferAttribute(colours,3));
  }
  const all=new Uint32Array(strips.reduce((n,s)=>n+s.levels[0].length,0));
  let at=0;for(const strip of strips){all.set(strip.levels[0],at);at+=strip.levels[0].length;}
  geom.setIndex(new T.BufferAttribute(all,1));geom.computeVertexNormals();geom.computeBoundingSphere();
  // Normals come from the finest level: a vertex only the coarse levels use (a
  // skirt, a corner of a cell left out under water) would keep a zero normal and
  // draw black from afar. A skirt takes the normal of the edge above; any other, up.
  const normal=geom.attributes.normal.array;
  for(let i=0;i<skirtTop.length;i+=2)normal.copyWithin(skirtTop[i]*3,skirtTop[i+1]*3,skirtTop[i+1]*3+3);
  for(let i=0;i<normal.length;i+=3)if(!normal[i]&&!normal[i+1]&&!normal[i+2])normal[i+1]=1;
  positions.length=0; // the attribute owns its copy; the update closure must not keep this array
  // Stream, not dynamic: three.js re-uploads a dynamic-usage attribute in full on every render; the update below flags
  // each rewrite. The residency owner releases only static-usage attributes, so this index keeps its CPU copy.
  const index=geom.index;index.setUsage(T.StreamDrawUsage);
  const mesh=new T.Mesh(geom,material);mesh.name='Presidio • promenade banks';mesh.receiveShadow=!light;mesh.castShadow=false;parent.add(mesh);
  // Phone memory: the vertex arrays are construction-static and released after upload; the LOD index above is
  // StreamDraw (rewritten here), which the residency owner never releases.
  markStaticGeometry(mesh);
  // The phone world keeps the four-metre facets closer in.
  const near=light?[70,220,480]:[100,280,480];
  let previous='';
  return (x,z)=>{
    const key=`${Math.floor(x/32)},${Math.floor(z/32)}`;if(key===previous)return;previous=key;
    let n=0;
    for(const strip of strips){
      const distance=Math.hypot(Math.max(0,Math.abs(x-strip.x)-32),Math.max(0,Math.abs(z-strip.z)-strip.extent));
      const list=strip.levels[distance<near[0]?0:distance<near[1]?1:distance<near[2]?2:3];index.array.set(list,n);n+=list.length;
    }
    index.clearUpdateRanges();index.addUpdateRange(0,n);index.needsUpdate=true;geom.setDrawRange(0,n);
  };
}
