// Outer kerb parking (Full tier only). Spaces come from data/region/parking-outer.bin
// (tools/build-outer-streetlife.mjs): along each kerb face, axis 1.1 m from the real kerb (the footprint
// within 2.2 m), 6 m clear of each crosswalk, clear of drawn garage doors (+0.5 m each side), ramps and
// "no parking any time" kerbs, only where the moving lanes remain, never overlapping another space.
// Cars, bodies and shadows are the downtown fleet's (js/sf-parked.js): no new draw.
const TILE = 64;
const tileKey = (tx, tz) => tx * 4096 + tz;
// Space ids live above the core's (23,642 baked downtown spaces) in the fleet's shared id space.
export const OUTER_ID = 1 << 24;

// Suppressed parking (outer traffic's joint fit, 2026-11-30; written by tools/build-outer-paths.mjs, reasons in
// provenance/outer-parking-suppressions.json, an input to the final parking bake). strips: [edgeIndex, side]: that
// kerb of the link parks nowhere (a one-way street's single lane narrower than 3.5 m between the rows); spaces:
// single space indices that a lane or junction move of a through street cannot avoid. A suppressed space is not
// fitted, drawn or solid, and parkingOn(edgeIndex, side) is false for a suppressed strip.
// BEGIN SUPPRESSIONS (generated)
export const OUTER_PARKING_SUPPRESSED = Object.freeze({
 strips: [
 ],
 spaces: [
 ],
});
// END SUPPRESSIONS
export function suppressOuterParking(parking, list = OUTER_PARKING_SUPPRESSED) {
  const gone = parking.gone ?? (parking.gone = new Uint8Array(parking.count));
  const strip = new Set(list.strips.map(([i, side]) => i * 2 + (side < 0 ? 0 : 1)));
  for (const [i, side] of list.strips) parking.linkSides[i] &= ~(side < 0 ? 1 : 2);
  for (let k = 0; k < parking.count; k++) if (strip.has(parking.link[k] * 2 + (parking.side[k] < 0 ? 0 : 1))) gone[k] = 1;
  for (const k of list.spaces) gone[k] = 1;
  return parking;
}

export function readOuterParking(bin, { suppress = OUTER_PARKING_SUPPRESSED } = {}) {
  const parking = readRawOuterParking(bin);
  return suppress ? suppressOuterParking(parking, suppress) : parking;
}

function readRawOuterParking({ header, buf, offset }) {
  if (header.format !== 'sf-outer-parking' || header.version !== 1 || header.stride !== 12 ||
      buf.byteLength - offset !== header.count * 12 + header.links) throw Error('Invalid outer parking data');
  const n = header.count, view = new DataView(buf, offset);
  const x = new Float32Array(n), z = new Float32Array(n), link = new Uint16Array(n);
  const side = new Int8Array(n), flags = new Uint8Array(n), tiles = new Map();
  for (let i = 0; i < n; i++) {
    const o = i * 12;
    x[i] = view.getFloat32(o, true); z[i] = view.getFloat32(o + 4, true);
    link[i] = view.getUint16(o + 8, true); side[i] = view.getInt8(o + 10); flags[i] = view.getUint8(o + 11);
    const k = tileKey(Math.floor(x[i] / TILE), Math.floor(z[i] / TILE));
    const range = tiles.get(k);
    if (range) range[1] = i + 1; else tiles.set(k, [i, i + 1]);
  }
  const linkSides = new Uint8Array(buf, offset + n * 12, header.links).slice(); // a copy: the file buffer can go
  return { count: n, x, z, link, side, flags, tiles, linkSides };
}

// The contract with outer traffic: true where the bake has parked spaces on that kerb of the link
// (side +1 is the link's positive side (-uz, ux)). Answerable for any link at load, before any tile.
export function parkingOnFor(parking) {
  return (edgeIndex, side) => (parking.linkSides[edgeIndex] & (side < 0 ? 1 : 2)) !== 0;
}

const hashOf = i => (Math.imul(i + 0x51ed, 2654435761) >>> 0) >>> 8;
// The fleet picks the model from seed % 16 (js/sf-parked.js FLEET): 9-11 hatchbacks, 15 the motor scooter.
// A short space (flag 2) holds a hatchback, a micro space between two garage doors (flag 4) a scooter.
export function seedOf(i, flags) {
  const h = hashOf(i);
  if (flags & 4) return h - h % 16 + 15;
  if (flags & 2) return h - h % 16 + 9 + (h >>> 4) % 3;
  return h;
}
// Share of spaces occupied, per cent: residential kerbs fill up at night, shopping streets by day; a scooter
// space between garage doors about half the time.
export function occupied(seed, flags, night) {
  if (night === null) return true;
  const roll = (seed >>> 4) % 100;
  if (flags & 4) return roll < (night ? 50 : 40);
  return roll < (flags & 1 ? (night ? 55 : 88) : (night ? 94 : 80));
}

export function outerParkingSites(parking, layer, groundAt) {
  const { count, x, z, link, side, flags, tiles } = parking, graph = layer.graph, registry = layer.registry;
  const alive = new Uint8Array(count), y = new Float32Array(count).fill(NaN);
  const pitch = new Float32Array(count), roll = new Float32Array(count), yaw = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const e = graph.edge(link[i]);
    // Asked at the ground's height: the keep-clear outlines (height range -1000..-999: decks, parks, the coast) are
    // applied by the bake itself (tools/build-outer-streetlife.mjs), so a street beneath a deck keeps its cars.
    if (parking.gone?.[i] || layer.coreOwns(x[i], z[i]) ||
        registry.hasSites && (registry.owns(x[i], z[i], groundAt(x[i], z[i])) || registry.ownsCNN(e.cnn))) continue;
    alive[i] = 1;
    const sign = e.direction || side[i];
    yaw[i] = Math.atan2(e.ux * sign, e.uz * sign);
  }
  const published = new Set();
  layer.tileListeners?.add((tx, tz, on) => { const k = tileKey(tx, tz); if (on) published.add(k); else published.delete(k); });
  let sampler = null;
  const probe = { normal: {} };
  // Heights, pitch and roll from the sampler once the street tile carries the kerb (drawn equals ridden).
  function fit(i) {
    if (!Number.isNaN(y[i])) return;
    const dx = Math.sin(yaw[i]), dz = Math.cos(yaw[i]), base = groundAt(x[i], z[i]) + .3;
    const h = (l, w) => sampler.sampleGround(x[i] + l * dx + w * dz, z[i] + l * dz - w * dx, probe, base).height;
    y[i] = h(0, 0);
    pitch[i] = -Math.atan((h(1.4, 0) - h(-1.4, 0)) / 2.8);
    roll[i] = Math.atan((h(0, .85) - h(0, -.85)) / 1.7);
  }
  const fitState = new Uint8Array(count);
  return {
    bindSampler(s) { sampler = s; },
    // The fleet prepares a tile only when this is true: the street tile with these kerbs is published.
    tileReady: key => !tiles.has(key) || published.has(key) && sampler !== null,
    fitState,
    fitSlot: id => id - OUTER_ID,
    visit(cx, cz, r, night, accept) {
      for (let tx = Math.floor((cx - r) / TILE); tx <= Math.floor((cx + r) / TILE); tx++) {
        for (let tz = Math.floor((cz - r) / TILE); tz <= Math.floor((cz + r) / TILE); tz++) {
          const range = tiles.get(tileKey(tx, tz));
          if (!range) continue;
          for (let i = range[0]; i < range[1]; i++) {
            if (!alive[i]) continue;
            const d2 = (x[i] - cx) ** 2 + (z[i] - cz) ** 2;
            if (d2 > r * r) continue;
            const seed = seedOf(i, flags[i]);
            if (!occupied(seed, flags[i], night)) continue;
            // Before its tile is fitted a space answers with the terrain height (conservative blocking only).
            const py = Number.isNaN(y[i]) ? groundAt(x[i], z[i]) : y[i];
            accept(OUTER_ID + i, x[i], py, z[i], yaw[i], pitch[i], roll[i], seed, d2);
          }
        }
      }
    },
    *tilePoses(key) {
      const range = tiles.get(key);
      if (!range) return;
      for (let i = range[0]; i < range[1]; i++) {
        if (!alive[i]) continue;
        fit(i);
        yield [OUTER_ID + i, x[i], y[i], z[i], yaw[i], pitch[i], roll[i], seedOf(i, flags[i])];
      }
    },
    stats: () => ({ spaces: count, alive: alive.reduce((a, b) => a + b, 0), fitted: y.reduce((a, v) => a + !Number.isNaN(v), 0) }),
  };
}
