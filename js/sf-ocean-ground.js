// MIT © 2026 VibezZzCoder. Survey fit on the grid shared by terrain, streets and riding.
// Version 3 (tools/build-ocean-ground.py): millimetre corrections to native 8 m
// vertices only. Both tiers draw and ride the same triangles; there are no fine
// apron fields. Returns the seven mouth records (seams, axes, widths).
export function installPacificShelf(grid, {header, buf, offset}) {
  if (header.format !== 'sf-ocean-ground' || header.version !== 3 || header.step !== grid.step ||
      !Number.isSafeInteger(header.count) || header.count < 1 || !Array.isArray(header.mouths) || header.mouths.length !== 7) {
    throw Error('Invalid Pacific shelf');
  }
  const records = new DataView(buf, offset);
  if (header.count*6 !== records.byteLength) throw Error('Invalid Pacific shelf payload length');
  let previous = -1;
  for (let i=0; i<header.count; i++) {
    const k=records.getUint32(i*6,true);
    if(k<=previous || k>=grid.heights.length)throw Error('Invalid Pacific shelf station');
    previous=k;
  }
  for (const m of header.mouths) {
    const arms = m.arms ?? [m];
    if (!arms.every(a => [...a.seam, ...a.inward, a.left, a.right, a.length].every(Number.isFinite)))
      throw Error('Invalid Pacific mouth');
  }
  for(let i=0;i<header.count;i++) {
    const k=records.getUint32(i*6,true);
    grid.heights[k]+=records.getInt16(i*6+4,true)/1000;
  }
  return header.mouths;
}
