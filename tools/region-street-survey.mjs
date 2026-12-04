// Read only the five local DataSF exports. One feature per line keeps the 100 MB
// curb survey out of the JS heap; only simplified world-space segments survive.
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { RAW, worldLines, rdp, pointInRing } from './geo-base.mjs';

export async function* features(layer) {
  const stream = fs.createReadStream(path.join(RAW, 'datasf', `${layer}-city.geojson`));
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  let count = 0, closed = false;
  for await (const line of lines) {
    const text = line.trim();
    if (text === ']}') closed = true;
    if (!text.startsWith('{"type":"Feature",')) continue;
    count++;
    yield JSON.parse(text.endsWith(',') ? text.slice(0, -1) : text);
  }
  if (!closed || !count) throw Error(`Incomplete ${layer} GeoJSON`);
}

export async function curbSections() {
  const cells = new Map(), size = 64;
  const key = (x, z) => x * 4096 + z;
  function visit(ax, az, bx, bz, fn) {
    for (let x = Math.floor(Math.min(ax, bx) / size); x <= Math.floor(Math.max(ax, bx) / size); x++)
      for (let z = Math.floor(Math.min(az, bz) / size); z <= Math.floor(Math.max(az, bz) / size); z++) fn(key(x, z));
  }
  for await (const f of features('curbs')) {
    for (const line of worldLines(f.geometry)) {
      const mid = Math.floor(line.length / 2);
      const pts = [...rdp(line.slice(0, mid + 1), .10), ...rdp(line.slice(mid), .10).slice(1)];
      const closed=Math.hypot(pts[0][0]-pts.at(-1)[0],pts[0][1]-pts.at(-1)[1])<.3;
      if(closed)pts[pts.length-1]=pts[0];
      for (let i = 1; i < pts.length; i++) {
        const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
        const segment = [ax, az, bx - ax, bz - az, closed?pts:null];
        visit(ax, az, bx, bz, k => {
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k).push(segment);
        });
      }
    }
  }
  // Signed distance along the cross-section line to the nearest intersected
  // kerb on each side. A median can own the near side of a divided carriageway.
  function section(x, z, nx, nz) {
    let negative = Infinity, positive = Infinity;
    visit(x - 28 * nx, z - 28 * nz, x + 28 * nx, z + 28 * nz, k => {
      for (const [ax, az, dx, dz] of cells.get(k) ?? []) {
        const det = nx * dz - nz * dx;
        if (Math.abs(det) < 1e-9) continue;
        const u = ((ax - x) * nz - (az - z) * nx) / det;
        if (u < 0 || u > 1) continue;
        const t = ((ax - x) * dz - (az - z) * dx) / det;
        if (t < 0) negative = Math.min(negative, -t);
        else positive = Math.min(positive, t);
      }
    });
    return [negative, positive].map(distance => distance <= 28 ? distance : null);
  }
  // At a corner a cross-section cannot determine the return radius. The closest
  // mapped kerb and its ring supply the signed distance even at a rounded nose.
  // An unclosed chain has no trustworthy inside, so leave that sample unclaimed.
  function corner(x,z){
    let best=16*16, ring=null;
    visit(x-16,z-16,x+16,z+16,k=>{
      for(const [ax,az,dx,dz,owner] of cells.get(k)??[]){
        const squared=dx*dx+dz*dz;
        if(!squared)continue;
        const t=Math.min(1,Math.max(0,((x-ax)*dx+(z-az)*dz)/squared));
        const distance=(x-ax-t*dx)**2+(z-az-t*dz)**2;
        if(distance<best){best=distance;ring=owner;}
      }
    });
    return ring?(pointInRing(x,z,ring)?1:-1)*Math.sqrt(best):null;
  }
  return {section,corner};
}
