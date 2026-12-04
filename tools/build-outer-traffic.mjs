#!/usr/bin/env node
// MIT © 2026 VibezZzCoder. Per-link street-life facts for the outer traffic bubble (js/sf-outer-traffic.js), joined by
// DataSF CNN to the outer street graph's links (data/region/streets.bin, link order):
//   meters[link]  on-street parking meters on the link's CNN (active flags M, T, P), capped at 255: commercial streets
//   mph[link]     posted speed limit on the CNN (0 = not posted; 99 and 0 in the source are not posted)
// Inputs: data/region/streets.bin.gz and two local DataSF exports, one GeoJSON feature per line:
//   $GEO_RAW/datasf/parking-meters-city.geojson, $GEO_RAW/datasf/speed-limits-city.geojson (GEO_RAW defaults to
//   data/raw). No network step. The stamp hashes exactly these three inputs, so unrelated merges never make it stale.
// `--check` rebuilds and compares the SFB1, gzip and provenance bytes; without the raw exports it checks the stamp of
// streets.bin and the decodability of the committed file only, and says so.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');
const raw = path.resolve(root, process.env.GEO_RAW || 'data/raw');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const OUT = 'data/region/outer-traffic.bin', PROV = 'provenance/outer-traffic.json';
const STREETS = 'data/region/streets.bin.gz';
const METERS = 'datasf/parking-meters-city.geojson', SPEEDS = 'datasf/speed-limits-city.geojson';

const streetsGz = fs.readFileSync(path.join(root, STREETS));
const streets = gunzipSync(streetsGz);
const hlen = streets.readUInt32LE(4), header = JSON.parse(streets.toString('utf8', 8, 8 + hlen));
const linkBase = 8 + hlen + header.nodes * 8, links = header.links;
const linkCNN = new Uint32Array(links);
for (let i = 0; i < links; i++) linkCNN[i] = streets.readUInt32LE(linkBase + i * 24 + 4);

async function* features(file) {
  const lines = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  for await (let line of lines) {
    line = line.trim();
    if (!line.startsWith('{"type":"Feature"')) continue;
    yield JSON.parse(line.replace(/,$/, ''));
  }
}
const haveRaw = fs.existsSync(path.join(raw, METERS)) && fs.existsSync(path.join(raw, SPEEDS));
if (!haveRaw) {
  if (!check) throw Error(`Raw DataSF exports not found under ${raw}`);
  const prov = JSON.parse(fs.readFileSync(path.join(root, PROV), 'utf8'));
  if (prov.inputs[STREETS] !== sha(streetsGz)) throw Error('Stale outer traffic facts: streets.bin changed');
  const out = gunzipSync(fs.readFileSync(path.join(root, OUT + '.gz')));
  if (sha(out) !== prov.outputs[OUT].sha256) throw Error('Committed outer traffic facts do not match provenance');
  console.log(JSON.stringify({ check, rebuilt: false, note: 'raw exports absent: stamp and decode checked only' }));
  process.exit(0);
}
const perCNN = new Map(); // cnn -> [meters, mph]
const fact = (cnn) => perCNN.get(cnn) ?? (perCNN.set(cnn, [0, 0]), perCNN.get(cnn));
let meterRows = 0, speedRows = 0;
for await (const { properties: p } of features(path.join(raw, METERS))) {
  if (p.on_offstreet_type !== 'ON' || !['M', 'T', 'P'].includes(p.active_meter_flag) || !p.street_seg_ctrln_id) continue;
  fact(Number(p.street_seg_ctrln_id))[0]++; meterRows++;
}
for await (const { properties: p } of features(path.join(raw, SPEEDS))) {
  const mph = Number(p.speedlimit);
  if (!p.cnn || !(mph > 0 && mph < 99)) continue;
  const f = fact(Number(p.cnn));
  f[1] = Math.max(f[1], mph); speedRows++;
}
const meters = new Uint8Array(links), mph = new Uint8Array(links);
let commercialLinks = 0, postedLinks = 0;
for (let i = 0; i < links; i++) {
  const f = perCNN.get(linkCNN[i]);
  if (!f) continue;
  meters[i] = Math.min(255, f[0]); mph[i] = f[1];
  if (f[0]) commercialLinks++;
  if (f[1]) postedLinks++;
}
let json = Buffer.from(JSON.stringify({ format: 'sf-outer-traffic', version: 1, links, layout: { meters: 0, mph: links } }));
json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 32)]);
const output = Buffer.concat([Buffer.from('SFB1'), Buffer.alloc(4), json, Buffer.from(meters), Buffer.from(mph)]);
output.writeUInt32LE(json.length, 4);
const compressed = gzipSync(output, { level: 9 });
const provenance = {
  description: 'Per-link on-street parking meter counts (commercial streets) and posted speed limits for the outer traffic bubble, joined by CNN to data/region/streets.bin link order.',
  license: 'DataSF exports under PDDL (provenance/data-sources.md); derived locally, no download.',
  inputs: { [STREETS]: sha(streetsGz), [METERS]: sha(fs.readFileSync(path.join(raw, METERS))), [SPEEDS]: sha(fs.readFileSync(path.join(raw, SPEEDS))) },
  rules: { meters: 'on_offstreet_type ON, active_meter_flag M/T/P, keyed by street_seg_ctrln_id (CNN)', mph: 'max posted speedlimit per CNN; 0 and 99 are not posted' },
  counts: { links, meterRows, speedRows, commercialLinks, postedLinks },
  outputs: { [OUT]: { sha256: sha(output), bytes: output.length }, [OUT + '.gz']: { sha256: sha(compressed), bytes: compressed.length } },
};
const files = { [OUT]: output, [OUT + '.gz']: compressed, [PROV]: Buffer.from(JSON.stringify(provenance, null, 2) + '\n') };
for (const [name, bytes] of Object.entries(files)) {
  if (check) { if (!fs.readFileSync(path.join(root, name)).equals(bytes)) throw Error('Stale outer traffic facts: ' + name); }
  else fs.writeFileSync(path.join(root, name), bytes);
}
console.log(JSON.stringify({ check, rebuilt: true, ...provenance.counts, bytes: output.length, compressed: compressed.length }));
