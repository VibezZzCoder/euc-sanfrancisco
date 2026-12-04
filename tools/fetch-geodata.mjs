// tools/fetch-geodata.mjs — downloads every raw input of the SF pipeline for a named box into data/raw/
// usage: node tools/fetch-geodata.mjs --box slice [--only datasf,osm,dem] [--osm coast,piers,...] [--force]
//        node tools/fetch-geodata.mjs --verify            re-hash every file in the manifest
// Sources (see provenance/data-sources.md): DataSF (Socrata SoQL, paginated), OpenStreetMap (Overpass, via tools/overpass.sh),
// USGS 1 m DEM (TNM API). data/raw/MANIFEST.json records url, query hash, size, sha256, rows & license per file; a file
// whose query hash is unchanged is not fetched again.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const RAW = path.join(ROOT, 'data/raw');
const MANIFEST = path.join(RAW, 'MANIFEST.json');
const argv = process.argv.slice(2);
const opt = (name, def) => (argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : def);
const FORCE = argv.includes('--force');
const log = (...a) => console.log('[fetch]', ...a);

fs.mkdirSync(RAW, { recursive: true });
// The raw directory can be shared by several checkouts. Publish one consistent
// manifest at a time. A killed writer leaves the PID for manual inspection.
if (!argv.includes('--verify')) {
  const lock = path.join(RAW, '.fetch.lock');
  try {
    fs.writeFileSync(lock, String(process.pid), { flag: 'wx' });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    throw new Error(`Raw store locked by PID ${fs.readFileSync(lock, 'utf8')}; check that process before removing ${lock}`);
  }
  process.on('exit', () => fs.unlinkSync(lock));
}
const manifest = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, 'utf8')) : { files: {} };
const saveManifest = () => {
  fs.writeFileSync(`${MANIFEST}.tmp`, JSON.stringify(manifest, null, 1));
  fs.renameSync(`${MANIFEST}.tmp`, MANIFEST);
};
function sha256(file) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r'), chunk = Buffer.allocUnsafe(1024 * 1024);
  try {
    let count;
    while ((count = fs.readSync(fd, chunk)) > 0) hash.update(chunk.subarray(0, count));
    return hash.digest('hex');
  } finally { fs.closeSync(fd); }
}
const hashOf = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 12);

if (argv.includes('--verify')) {
  if (!Object.keys(manifest.files).length) throw new Error(`No source files recorded in ${MANIFEST}`);
  let bad = 0;
  for (const [rel, m] of Object.entries(manifest.files)) {
    const f = path.join(RAW, rel);
    const ok = fs.existsSync(f) && sha256(f) === m.sha256;
    if (!ok) { bad++; log('MISMATCH', rel); }
  }
  log(bad ? `${bad} file(s) differ` : `all ${Object.keys(manifest.files).length} files verified`);
  process.exit(bad ? 1 : 0);
}

const BOXES = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/boxes.json'), 'utf8'));
const boxName = opt('box', 'slice');
const box = BOXES[boxName];
if (!box) throw new Error(`unknown box ${boxName}`);
const only = new Set((opt('only', 'datasf,dem')).split(','));

// DataSF datasets: [id, short name, geometry column, extra where, optional select]
const DATASF = [
  ['3psu-pn9h', 'streets', 'line', 'active=true'],
  ['emxt-b6yg', 'curbs', 'the_geom', ''],
  ['4g86-grxu', 'sidewalks', 'shape', ''],
  ['ybh5-27n2', 'signals', 'shape', ''],
  ['4542-gpa3', 'stops', 'shape', ''],
  ['tkzw-k3nq', 'trees', 'latlon', ''], // its `point` column is text: filter on latitude/longitude, build points here
  ['i28k-bkz6', 'muni-stops', 'shape', ''],
  ['9exe-acju', 'muni-routes', 'shape', ''],
  ['ygmz-vaxd', 'bikeways', 'shape', ''],
  ['c5ge-t6pj', 'landuse', 'the_geom', ''],
  ['gtr9-ntp6', 'parks', 'shape', ''],
  ['5kya-mfst', 'tall-buildings', 'polygon', ''],
  ['ynuv-fyni', 'buildings', 'shape', ''],
  ['3t7b-gebn', 'speed-limits', 'shape', ''],
  ['8vzz-qzz9', 'parking-meters', 'shape', ''],
  ['hi6h-neyh', 'parking-regulations', 'shape', ''],
  ['ch9w-7kih', 'curb-ramps', 'latlon', ''],
  ['j2bu-swwd', 'neighborhoods', 'the_geom', ''],
  ['3i4a-hu95', 'zoning', 'the_geom', ''],
  ['acdm-wktn', 'parcels', 'shape', 'active=true'],
  // Latest closed roll at the 2026-11-28 review. Select only architectural attributes, never valuations.
  ['wv5m-vpq2', 'assessment', 'the_geom', 'closed_roll_year=2025',
    'the_geom,parcel_number,block,lot,closed_roll_year,year_property_built,use_code,use_definition,property_class_code,number_of_stories,number_of_units,construction_type,lot_depth,lot_frontage,zoning_code']
];
const OSM = opt('osm', 'coast,piers,landuse,landmarks,rail,roads-tags,peaks').split(','); // landmarks-named: --box landmarks only (P5.1)

function record(rel, entry) {
  const f = path.join(RAW, rel);
  manifest.files[rel] = { ...entry, retrievedAt: new Date().toISOString(), bytes: fs.statSync(f).size, sha256: sha256(f) };
  saveManifest();
}
const fresh = (rel, queryHash) => !FORCE && manifest.files[rel]?.queryHash === queryHash && fs.existsSync(path.join(RAW, rel));

async function request(url, consume, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'Geographic data client/1.0' }, signal: AbortSignal.timeout(300_000) });
      if (!r.ok) {
        const err = new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
        err.fatal = r.status >= 400 && r.status < 500 && r.status !== 429; // a bad query: retrying won't help
        const retryAfter = r.headers.get('retry-after');
        if (retryAfter) err.retryMs = Number.isFinite(+retryAfter) ? +retryAfter * 1000 : Date.parse(retryAfter) - Date.now();
        throw err;
      }
      return await consume(r);
    } catch (e) {
      if (e.fatal || i >= tries) throw e;
      log(`retry ${i} ${url.slice(0, 120)}: ${e.message}`);
      await new Promise((res) => setTimeout(res, Math.max(2000 * 2 ** (i - 1), e.retryMs || 0)));
    }
  }
}

const getJSON = url => request(url, response => response.json());

async function fetchDataSF() {
  const dir = path.join(RAW, 'datasf');
  fs.mkdirSync(dir, { recursive: true });
  const PAGE = 50000;
  for (const [id, name, geom, extra, select] of DATASF) {
    if (argv.includes('--datasets') && !opt('datasets').split(',').includes(name)) continue;
    const inBox = geom === 'latlon'
      ? `latitude between ${box.latS} and ${box.latN} AND longitude between ${box.lonW} and ${box.lonE}`
      : `intersects(${geom}, 'POLYGON((${box.lonW} ${box.latS}, ${box.lonE} ${box.latS}, ${box.lonE} ${box.latN}, ${box.lonW} ${box.latN}, ${box.lonW} ${box.latS}))')`; // intersects, not within_box: long lines (routes) cross the box edge
    const where = `${inBox}${extra ? ` AND ${extra}` : ''}`;
    const format = geom === 'latlon' ? 'json' : 'geojson';
    const rel = `datasf/${name}-${boxName}.geojson`;
    const queryHash = hashOf(`feature-lines-v1|${id}|${where}${select ? `|${select}` : ''}`);
    if (fresh(rel, queryHash)) { log(`${rel} up to date`); continue; }
    const meta = await getJSON(`https://data.sf.gov/api/views/${id}.json`);
    if (!['PDDL', 'CC0_10', 'CC0', 'CC_BY_40', 'CC_BY_30','PUBLIC_DOMAIN'].includes(meta.licenseId)) {
      log(`SKIP ${name}: unapproved licence ${meta.licenseId} ${meta.license?.name}`);
      continue;
    }
    const validGeometry = geom === 'latlon'
      ? ['latitude', 'longitude'].every(field => meta.columns.some(c => c.fieldName === field))
      : meta.columns.some(c => c.fieldName === geom && /point|line|polygon/i.test(c.dataTypeName));
    if (!validGeometry) {
      throw new Error(`Geometry column ${geom} not found in ${id}`);
    }
    const url = `https://data.sf.gov/resource/${id}.${format}`;
    const target = path.join(RAW, rel), tmp = `${target}.tmp.part`;
    const fd = fs.openSync(tmp, 'w');
    let rows = 0;
    try {
      fs.writeFileSync(fd, '{"type":"FeatureCollection","features":[\n');
      for (let offset = 0; ; offset += PAGE) {
        const q = new URLSearchParams({ $where: where, $order: ':id', $limit: String(PAGE), $offset: String(offset) });
        if (select) q.set('$select', select);
        const page = await getJSON(`${url}?${q}`);
        const features = format === 'json' ? page : page.features;
        if (!Array.isArray(features)) throw new Error(`${id}: no features array`);
        for (const row of features) {
          let feature = row;
          if (format === 'json') {
            const { latitude, longitude, ...properties } = row;
            feature = { geometry: { type: 'Point', coordinates: [+longitude,+latitude] }, properties };
          }
          fs.writeFileSync(fd, (rows ? ',\n' : '') + JSON.stringify({type:'Feature', geometry:feature.geometry, properties:feature.properties}));
          rows++;
        }
        if (features.length < PAGE) break;
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
      const cq = new URLSearchParams({ $select: 'count(*) AS n', $where: where });
      const [{ n }] = await getJSON(`https://data.sf.gov/resource/${id}.json?${cq}`);
      if (Number(n) !== rows) throw new Error(`${id}: got ${rows} rows, server counts ${n}`);
      fs.writeFileSync(fd, '\n]}\n');
    } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, target);
    record(rel, { source:`DataSF ${id}`, url, where, select: select ?? '*', geometryColumn: geom, order: ':id', pageSize: PAGE, queryHash, rows,
      license:meta.license.name, licenseId:meta.licenseId, dataUpdatedAt: new Date(meta.rowsUpdatedAt*1000).toISOString(), box:boxName });
    log(`${rel}: ${rows} rows`);
  }
}

function fetchOSM() {
  const dir = path.join(RAW, 'osm');
  fs.mkdirSync(dir, { recursive: true });
  const bbox = `${box.latS},${box.lonW},${box.latN},${box.lonE}`;
  for (const name of OSM) {
    const query = fs.readFileSync(path.join(ROOT, `tools/queries/${name}.overpassql`), 'utf8').replaceAll('{{bbox}}', bbox);
    const rel = `osm/${name}-${boxName}.json`;
    const queryHash = hashOf(query);
    if (fresh(rel, queryHash)) { log(`${rel} up to date`); continue; }
    const qfile = path.join(dir, `${name}-${boxName}.overpassql`);
    fs.writeFileSync(qfile, query);
    execFileSync('bash', [path.join(ROOT, 'tools/overpass.sh'), path.join(RAW, rel), qfile, '6'], { stdio: 'inherit' });
    const rows = JSON.parse(fs.readFileSync(path.join(RAW, rel), 'utf8')).elements.length;
    record(rel, { source: 'OpenStreetMap Overpass', url: 'https://overpass-api.de/api/interpreter', query, queryHash, rows, license: 'ODbL 1.0', box: boxName });
    log(`${rel}: ${rows} elements`);
  }
}

async function fetchDEM() {
  const dir = path.join(RAW, 'dem');
  fs.mkdirSync(dir, { recursive: true });
  const q = new URLSearchParams({ datasets: 'Digital Elevation Model (DEM) 1 meter', bbox: `${box.lonW},${box.latS},${box.lonE},${box.latN}`, max: '100' });
  const res = await getJSON(`https://tnmaccess.nationalmap.gov/api/v1/products?${q}`);
  const items = res.items.filter((it) => (/CA_SanFrancisco_B23/.test(it.title) || (boxName === 'city' && /^USGS one meter x54y419 CA NoCal Wildfires B5b (QL1 )?2018$/i.test(it.title))) && /\.tif$/i.test(it.downloadURL));
  if (!items.length) throw new Error('no CA_SanFrancisco_B23 tiles for this box');
  for (const it of items) {
    const rel = `dem/${path.basename(new URL(it.downloadURL).pathname)}`;
    const queryHash = hashOf(it.downloadURL);
    if (fresh(rel, queryHash)) { log(`${rel} up to date`); continue; }
    log(`downloading ${rel} (${(it.sizeInBytes / 1e6).toFixed(1)} MB)`);
    const tmp = path.join(RAW, `${rel}.tmp.part`);
    await request(it.downloadURL, async response => {
      await pipeline(response.body, fs.createWriteStream(tmp));
      if (it.sizeInBytes && fs.statSync(tmp).size !== it.sizeInBytes) throw new Error(`${rel}: unexpected length`);
    });
    fs.renameSync(tmp, path.join(RAW, rel));
    record(rel, { source: `USGS TNM ${it.title}`, url: it.downloadURL, queryHash, query: q.toString(), boundingBox: it.boundingBox, publicationDate: it.publicationDate, license: 'USGS 3DEP (US government work; see provenance/data-sources.md)', box: boxName });
  }
}

if (only.has('datasf')) await fetchDataSF();
if (only.has('osm')) fetchOSM();
if (only.has('dem')) await fetchDEM();
log('done');
