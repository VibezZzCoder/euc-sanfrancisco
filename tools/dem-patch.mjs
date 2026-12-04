// Cut a site-sized SFB1 patch of USGS bare earth. Coordinates are inclusive world metres.
// node tools/dem-patch.mjs --rect -4416,3504,-3696,4464 --cell 2 --out data/patches/twin-peaks.bin [--check]
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { RAW, ROOT } from './geo-base.mjs';
import { sampleTerrain, encodeTerrain, writeBin, readBin } from './geo-terrain.mjs';

// parseArgs otherwise treats a negative rectangle following --rect as an option.
const args = process.argv.slice(2);
const i = args.indexOf('--rect');
if (i >= 0 && i + 1 < args.length) args.splice(i, 2, `--rect=${args[i + 1]}`);
const { values } = parseArgs({ args, options: {
  rect: { type: 'string' }, cell: { type: 'string' }, out: { type: 'string' }, check: { type: 'boolean' },
} });
const rect = values.rect?.split(',').map(Number) ?? [];
const [x0, z0, x1, z1] = rect;
const cell = Number(values.cell);
const w = (x1 - x0) / cell + 1, h = (z1 - z0) / cell + 1;
if (!values.out || rect.length !== 4 || !rect.every(Number.isSafeInteger) || ![1, 2, 4].includes(cell) ||
    ![w, h].every(n => Number.isInteger(n) && n >= 2) || Math.max(x1 - x0, z1 - z0) > 2048) {
  throw new Error('Expected --rect x0,z0,x1,z1 (inclusive, at most 2048 m per side, divisible by cell), --cell 1|2|4, --out file');
}
const manifest = JSON.parse(fs.readFileSync(path.join(RAW, 'MANIFEST.json'))).files;
const files = Object.keys(manifest).filter(key => key.startsWith('dem/') && key.endsWith('.tif')).sort().map(key => key.slice(4));
// B23 wins overlaps; the older Marin survey only fills nodata.
files.sort((a, b) => Number(b.includes('SanFrancisco_B23')) - Number(a.includes('SanFrancisco_B23')));
const { heights, used } = await sampleTerrain(x0, z0, w, h, cell, files);
if (!used.length) throw new Error('No valid raw elevation at any sample of this rectangle');
const sourceSha256 = {};
for (const name of used) {
  const key = `dem/${name}`;
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(path.join(RAW, key))) hash.update(chunk);
  sourceSha256[name] = hash.digest('hex');
  if (sourceSha256[name] !== manifest[key].sha256) throw new Error(`Changed source: ${key}`);
}
const { waterLevel } = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/region/manifest.json')));
// Some coastal flights measured the bay at a different tide. Preserve high inland lakes,
// depressions on dry land and the core bake, but normalize near-sea-level mapped water.
// The regional mask is the game's committed shoreline; no live shoreline query.
const coast = {};
if (heights.some(v => v < 5 || !Number.isFinite(v))) {
  const file = path.join(ROOT, 'data/region/groundmask.bin');
  const { header: mask, payload } = readBin(file);
  const water = mask.classes.indexOf('water');
  const classes = new Uint8Array(mask.w * mask.h);
  let cursor = 0;
  for (let off = 0; off < payload.length; off += 4) {
    const run = payload.readUInt32LE(off), end = cursor + (run >>> 8);
    if (end > classes.length) throw new Error('Invalid regional mask run');
    classes.fill(run & 255, cursor, end);
    cursor = end;
  }
  if (cursor !== classes.length || water < 0) throw new Error('Incomplete regional mask');
  const core = readBin(path.join(ROOT, 'data/terrain-core.bin')).header;
  const coreEast = core.originX + (core.w - 1) * core.cell;
  const coreSouth = core.originZ + (core.h - 1) * core.cell;
  let normalized = 0, missingLand = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = x0 + cell * i, z = z0 + cell * j;
    if (x >= core.originX && z >= core.originZ && x <= coreEast && z <= coreSouth) continue;
    const col = Math.floor((x - mask.originX) / mask.cell), row = Math.floor((z - mask.originZ) / mask.cell);
    if (col < 0 || col >= mask.w || row < 0 || row >= mask.h) continue;
    const k = j * w + i;
    if (classes[row * mask.w + col] === water) {
      if (heights[k] < 5) { heights[k] = waterLevel; normalized++; }
    } else if (!Number.isFinite(heights[k])) missingLand++;
  }
  if (normalized || missingLand) Object.assign(coast, { normalized, missingLand,
    shoreline: 'data/region/groundmask.bin (City and County of San Francisco; © OpenStreetMap contributors, ODbL)',
    shorelineSha256: createHash('sha256').update(fs.readFileSync(file)).digest('hex') });
}
const { q, minH, maxH, scale, missing } = encodeTerrain(heights, w, h, waterLevel);
const header = { format: 'sf-terrain', version: 1, box: 'patch', cell, originX: x0, originZ: z0, w, h, minH, maxH, scale, waterLevel,
  datum: 'NAVD88 m', source: used, sourceSha256, missing, ...coast };
const out = path.resolve(values.out);
fs.mkdirSync(path.dirname(out), { recursive: true });
const tmp = fs.mkdtempSync(path.join(path.dirname(out), '.dem-patch-'));
try {
  const staged = path.join(tmp, 'patch.bin');
  writeBin(staged, header, q);
  if (values.check) {
    if (!fs.readFileSync(staged).equals(fs.readFileSync(out))) throw new Error(`Patch differs: ${out}`);
  } else fs.renameSync(staged, out);
  console.log(`${values.check ? 'Verified' : 'Wrote'} ${out}: ${w} × ${h}, ${used.length} source(s), ${missing} nodata samples filled at ${waterLevel} m`);
  if (coast.missingLand) console.warn(`Missing on mapped land: ${coast.missingLand} samples; do not install without checking these gaps.`);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
