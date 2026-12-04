(function () {
// js/data-loader.js
// Fetches the pipeline's binary data (provenance/formats.md) named in GEO.data before the city is built (main.js):
//   window.NYC.DATA.terrain   { header, q: Uint16Array }                  height field (tools/geo-terrain.mjs)
//   window.NYC.DATA.buildings { header, table, verts, masses: Float32Array }   footprints (tools/geo-buildings.mjs)
//   window.NYC.DATA.groundMask { header, mask: Uint8Array }                 ground classes, 1 m (tools/geo-groundmask.mjs)
//   window.NYC.DATA.fullRegion City/horizon tiles, footprint boxes, trees and ground mask (tools/geo-region.mjs)

const { GEO } = window.NYC;

// Generated URLs name the committed SFB1 bytes; delivery is their lossless `${url}.gz` copy
// (tools/compress-data.mjs). Sniff the gzip magic: a host that adds Content-Encoding: gzip hands
// back bytes the browser already inflated (pattern: mrdoob/slop-newyork 062c4a9 + 2813f08, MIT).
// Static hosts (GitHub Pages) occasionally answer a single file with a transient 5xx/429 or drop the
// connection. Retry only those, a bounded three attempts with short backoff; 404 and bad bytes fail at once.
const TRANSIENT = new Set([408, 425, 429, 500, 502, 503, 504]);
async function fetchWithRetry(url, attempts = 3) {
  for (let i = 1; ; i++) {
    let res;
    try { res = await fetch(url); } catch (error) { if (i >= attempts) throw error; }
    if (res && (res.ok || !TRANSIENT.has(res.status) || i >= attempts)) return res;
    await new Promise(resolve => setTimeout(resolve, 400 * 3 ** (i - 1)));
  }
}

async function fetchBin(url, onBytes) {
  const res = await fetchWithRetry(`${url}.gz`);
  if (!res.ok) throw new Error(`${url}.gz: HTTP ${res.status}`);
  let buf = await res.arrayBuffer();
  const lead = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
  if (lead[0] === 0x1f && lead[1] === 0x8b) {
    if (typeof DecompressionStream !== 'function') throw new Error('This browser cannot decompress the city data (DecompressionStream is unavailable).');
    buf = await new Response(new Response(buf).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  if (onBytes) onBytes(buf.byteLength);
  const magic = new TextDecoder().decode(new Uint8Array(buf, 0, 4));
  if (magic !== 'SFB1') throw new Error(`${url}: not an SFB1 file`);
  const n = new DataView(buf).getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n)));
  return { header, buf, offset: 8 + n };
}

async function loadCityData(onProgress, { loadOuter = window.NYC.loadSFRegion,
  installOuter = window.NYC.installRegionTerrain, outerKey = 'fullRegion' } = {}) {
  const d = GEO.data;
  let done = 0;
  const step = () => onProgress && onProgress(++done / 4);
  // One core file at a time (the region loader runs its own small bounded queue afterwards), so at most one
  // large file is in flight and being inflated at once.
  const t = await fetchBin(d.terrain.url, step);
  const b = await fetchBin(d.buildings.url, step);
  const m = await fetchBin(d.groundMask.url, step);
  const mask = new Uint8Array(m.buf, m.offset, m.header.w * m.header.h);
  const streetFile = await fetchBin('data/street-surfaces.bin', step);
  const surfaces = streetFile.header;
  for (let i = 0; i < surfaces.runs.length; i += 3) {
    const start = surfaces.runs[i];
    mask.fill(surfaces.runs[i + 2], start, start + surfaces.runs[i + 1]);
  }
  const [outer, overhead] = await Promise.all([loadOuter(fetchBin), fetchBin(`data/overhead-${window.NYC.worldTier}.bin`)]);
  const DATA = {
    terrain: { header: t.header, q: new Uint16Array(t.buf, t.offset, t.header.w * t.header.h) },
    buildings: {
      header: b.header,
      table: new Float32Array(b.buf, b.offset, b.header.tableFloats),
      verts: new Float32Array(b.buf, b.offset + b.header.tableFloats * 4, b.header.vertexFloats),
      masses: new Float32Array(b.buf, b.offset + (b.header.tableFloats + b.header.vertexFloats) * 4, b.header.massFloats || 0)
    },
    curbLawns: surfaces.lawns,
    curbVerges: surfaces.verges,
    vergeBoundaries: surfaces.boundaries,
    vergeRamps: surfaces.ramps,
    pinchedRoads: surfaces.pinched,
    meterSites: new Int16Array(streetFile.buf.slice(streetFile.offset)),
    groundMask: { header: m.header, mask }
  };
  DATA.overhead = overhead;
  DATA[outerKey] = outer;
  window.NYC.DATA = DATA;
  window.NYC.Terrain.load(DATA.terrain.header, DATA.terrain.q);
  installOuter(outer);
  return DATA;
}

// Short-lived plan/height lookup for paint and furniture. Keep indices into
// the existing binary rather than expanding all building rings into objects.
function streetBuildingTest({header,table,verts}) {
  const cells=new Map(),stride=header.fields.length, cell=32;
  // Each building's box: a point clear of it (by more than r and a 1 mm margin) below, above or to the right can
  // neither cross an edge to its right nor come within r of one, so the ring is not walked (same answers; the left
  // side is not skipped: there the crossings are counted and their parity is the ring's own).
  let box=new Float64Array(4*Math.ceil(table.length/stride));
  for(let i=0;i<table.length;i+=stride){
    const end=2*(table[i+3]+table[i+4]);let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
    for(let k=2*table[i+3];k<end;k+=2){x0=Math.min(x0,verts[k]);x1=Math.max(x1,verts[k]);z0=Math.min(z0,verts[k+1]);z1=Math.max(z1,verts[k+1]);}
    const b=4*(i/stride);box[b]=x0;box[b+1]=x1;box[b+2]=z0;box[b+3]=z1;
    for(let x=Math.floor(x0/cell);x<=Math.floor(x1/cell);x++)for(let z=Math.floor(z0/cell);z<=Math.floor(z1/cell);z++){
      const key=x*65536+z;if(!cells.has(key))cells.set(key,[]);cells.get(key).push(i);
    }
  }
  const test=(x,z,r=0,y=null)=>{
    for(let ix=Math.floor((x-r)/cell);ix<=Math.floor((x+r)/cell);ix++)for(let iz=Math.floor((z-r)/cell);iz<=Math.floor((z+r)/cell);iz++){
      for(const i of cells.get(ix*65536+iz)||[]){
        if(y!==null && (y<table[i]-.3||y>table[i+1]))continue;
        const b=4*(i/stride),m=r+.001;
        if(x-m>box[b+1]||z+m<box[b+2]||z-m>box[b+3])continue;
        const start=2*table[i+3],end=start+2*table[i+4];let inside=false;
        for(let k=start,j=end-2;k<end;j=k,k+=2){
          const ax=verts[j],az=verts[j+1],dx=verts[k]-ax,dz=verts[k+1]-az;
          if((az>z)!==(az+dz>z) && x<ax+dx*(z-az)/dz)inside=!inside;
          if(r){const t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz||1)));
            if((x-ax-t*dx)**2+(z-az-t*dz)**2<r*r)return true;}
        }
        if(inside)return true;
      }
    }
    return false;
  };
  // Phone memory: the builders that ask it keep it in their scopes for the session; the host releases its cells once
  // the last of them (road paint) has run. A released test throws rather than answer "no building".
  let released=false;
  const asked=(x,z,r,y)=>{if(released)throw new Error('streetBuildingTest asked after release');return test(x,z,r,y);};
  asked.release=()=>{cells.clear();box=null;released=true;};
  return asked;
}

Object.assign(window.NYC, { loadCityData, fetchWithRetry, fetchBin, streetBuildingTest });
})();
