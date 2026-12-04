import { overlaps } from './euc-dynamic.js';
// A provider visits parked poses within a circle. Addresses stay stable when revisiting a street.
const TILE = 64;
export function coreParkingSites({ header, buf, offset }) {
  if (
    header.format !== 'sf-core-parking' || header.version !== 1 || header.stride !== 16 ||
    !Number.isSafeInteger(header.count) || header.count < 0 || buf.byteLength - offset !== header.count * 16
  ) {
    throw Error('Invalid SF kerb parking data');
  }
  const records = new DataView(buf, offset), tiles = new Map();
  for (let i = 0; i < header.count; i++) {
    const x = records.getInt16(i * 16, true) / 10, z = records.getInt16(i * 16 + 2, true) / 10;
    const key = Math.floor(x / TILE) * 4096 + Math.floor(z / TILE);
    let ids = tiles.get(key);
    if (!ids) tiles.set(key, ids = []);
    ids.push(i);
  }
  const excluded = new Uint8Array(header.count);
  function visit(x, z, r, night, accept) {
    for (let tx = Math.floor((x - r) / TILE); tx <= Math.floor((x + r) / TILE); tx++) {
      for (let tz = Math.floor((z - r) / TILE); tz <= Math.floor((z + r) / TILE); tz++) {
        const ids = tiles.get(tx * 4096 + tz);
        if (!ids) continue;
        for (const id of ids) {
          if (excluded[id]) continue;
          const i = id * 16, px = records.getInt16(i, true) / 10, pz = records.getInt16(i + 2, true) / 10;
          const d2 = (px - x) ** 2 + (pz - z) ** 2;
          if (d2 > r * r) continue;
          const seed = records.getUint16(i + 12, true), flags = records.getUint8(i + 14);
          const downtown = (flags & 1) !== 0;
          if (night && (flags & 8)) continue;
          if (night !== null && seed % 100 >= (downtown ? (night ? 34 : 81) : (night ? 95 : 84))) continue;
          accept(
            id,
            px,
            records.getInt16(i + 4, true) / 100,
            pz,
            records.getInt16(i + 6, true) / 10000,
            records.getInt16(i + 8, true) / 10000,
            records.getInt16(i + 10, true) / 10000,
            seed,
            d2,
          );
        }
      }
    }
  }
  // Stamp exclusions from the final logical lanes and positioned street furniture, before culling may split meshes.
  // Keep only one byte per site; never retain the construction geometry or an extra citywide lane graph.
  function reserve(x, z, yaw, halfWidthMetres, halfLengthMetres, minY = -Infinity, maxY = Infinity) {
    const area = { x, z, headingY: yaw, halfWidthMetres, halfLengthMetres, minY, maxY };
    visit(x, z, Math.hypot(halfWidthMetres, halfLengthMetres) + 3, null, (id, px, py, pz, headingY) => {
      if (
        overlaps(area, {
          x: px,
          z: pz,
          headingY,
          halfWidthMetres: 1.13,
          halfLengthMetres: 2.5,
          minY: py,
          maxY: py + 2.5,
        })
      ) excluded[id] = 1;
    });
  }
  function* tilePoses(key) {
    for (const id of tiles.get(key) ?? []) {
      if (excluded[id]) continue;
      const i = id * 16;
      yield [id, records.getInt16(i,true)/10, records.getInt16(i+4,true)/100, records.getInt16(i+2,true)/10,
        records.getInt16(i+6,true)/10000, records.getInt16(i+8,true)/10000, records.getInt16(i+10,true)/10000,
        records.getUint16(i+12,true)];
    }
  }
  // Only static ground and structure are cached. Occupancy and collision remain live.
  return { visit, reserve, tilePoses, fitState: new Uint8Array(header.count) };
}

export function reserveStreetAccess(provider, network, scene) {
  for (const e of network.edges) {
    if (e.bore) continue;
    const yaw = Math.atan2(e.dx, e.dz);
    for (const offset of e.lanes) {
      for (let start = 0; start < e.len; start += 32) {
        const end = Math.min(e.len, start + 32), mid = (start + end) / 2;
        provider.reserve(
          e.sx + e.dx * mid + e.rx * offset,
          e.sz + e.dz * mid + e.rz * offset,
          yaw,
          1.7,
          (end - start) / 2,
        );
      }
    }
  }
  scene.traverse((mesh) => {
    if (!['Hydrants', 'MuniStopPoles', 'SFGarageDoors'].includes(mesh.name)) return;
    const a = mesh.instanceMatrix.array;
    for (let i = 0; i < mesh.count; i++) {
      const k = i * 16, x = a[k + 12], z = a[k + 14];
      if (mesh.name === 'SFGarageDoors') {
        const width = Math.hypot(a[k], a[k + 2]);
        if (width >= 1.8) provider.reserve(x, z, Math.atan2(-a[k + 2], a[k]), width / 2 + .45, 13);
      } else {
        const clear = mesh.name === 'Hydrants' ? 4.6 : 13;
        provider.reserve(x, z, 0, clear, clear);
      }
    }
  });
}
