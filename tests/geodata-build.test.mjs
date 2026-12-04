// Rebuilds the committed geodata (its box: tests/helpers/geo-box.cjs) from data/raw into a temporary file and checks it
// matches the committed output (determinism, PLAN.md D13). Skips when the raw inputs (git-ignored, tools/fetch-geodata.mjs)
// are absent.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import geoBox from './helpers/geo-box.cjs';

const root = fileURLToPath(new URL('../', import.meta.url));
// A city-wide refresh has a manifest and DEMs too, but no original core/OSM
// inputs. Starting the historical generator would rewrite terrain-core.bin
// before failing on its missing street records.
const required = [
  'tools/node_modules/geotiff', 'data/raw/MANIFEST.json',
  ...['buildings', 'streets', 'curbs', 'sidewalks', 'signals', 'stops', 'trees', 'muni-stops',
    'muni-routes', 'bikeways', 'landuse', 'parks', 'tall-buildings'].map(name => `data/raw/datasf/${name}-${geoBox.BOX}.geojson`),
  ...['coast', 'piers', 'landuse', 'landmarks', 'rail', 'roads-tags'].map(name => `data/raw/osm/${name}-${geoBox.BOX}.json`),
  'data/raw/osm/landmarks-named-landmarks.json',
];
const hasRaw = required.every(name => fs.existsSync(path.join(root, name)));

test(`${geoBox.BOX} geodata rebuilds byte-identically from the raw data`, { skip: !hasRaw && 'needs data/raw and tools/node_modules', timeout: 300000 }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-geodata-'));
  const out = path.join(dir, 'sf-geodata.js');
  execFileSync(process.execPath, ['--max-old-space-size=8192', path.join(root, 'tools/build-geodata.mjs'), geoBox.BOX, out], { cwd: root, stdio: 'pipe' });
  assert.equal(fs.readFileSync(out, 'utf8'), fs.readFileSync(path.join(root, 'js/sf-geodata.js'), 'utf8'));
  fs.rmSync(dir, { recursive: true, force: true });
});
