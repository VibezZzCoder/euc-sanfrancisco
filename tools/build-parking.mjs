// Offline bake: only the small committed core graph is built in memory. City inventories stream by feature.
import fs from 'node:fs';
import { applyParkingLanePlan } from '../js/sf-parking-lanes.js';
import path from 'node:path';
import {solveParking, parkingLinkResolver} from './parking-solve.mjs';
import vm from 'node:vm';
import readline from 'node:readline';
import { RAW, ROOT, toWorld } from './geo-base.mjs';

class Points {
  cells = new Map();
  add(x, z) {
    const key = Math.floor(x / 16) * 4096 + Math.floor(z / 16);
    let bucket = this.cells.get(key);
    if (!bucket) this.cells.set(key, bucket = []);
    bucket.push(x, z);
  }
  near(x, z, r) {
    for (let a = Math.floor((x - r) / 16); a <= Math.floor((x + r) / 16); a++) {
      for (let b = Math.floor((z - r) / 16); b <= Math.floor((z + r) / 16); b++) {
        const points = this.cells.get(a * 4096 + b);
        if (points) {
          for (let k = 0; k < points.length; k += 2) {
            if ((points[k] - x) ** 2 + (points[k + 1] - z) ** 2 < r * r) return true;
          }
        }
      }
    }
    return false;
  }
  line(x, z, bx, bz) {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - x, bz - z) / 2));
    for (let i = 0; i <= n; i++) this.add(x + (bx - x) * i / n, z + (bz - z) * i / n);
  }
}
const context = vm.createContext(vm.constants.DONT_CONTEXTIFY);
context.window = { NYC: {} };
for (const f of ['sf-geodata', 'city-config', 'terrain', 'road-network']) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, `js/${f}.js`), 'utf8'), context);
}
const city = context.window.NYC;
const dem = fs.readFileSync(path.join(ROOT, 'data/terrain-core.bin'));
const off = 8 + dem.readUInt32LE(4);
city.Terrain.load(
  JSON.parse(dem.toString('utf8', 8, off)),
  new Uint16Array(dem.buffer, dem.byteOffset + off, (dem.length - off) / 2),
);
const net = city.buildRoadNetwork(city.BLOCKS.map((block) => ({ ...block, block })), []);
const ramps = new Points();
if(process.argv.includes('--solve')){
  const dir=process.env.PARKING_STAGE;
  const data=fs.readFileSync(path.join(dir,'candidates.bin'));
  const offset=8+data.readUInt32LE(4),header=JSON.parse(data.toString('utf8',8,offset));
  const links=JSON.parse(fs.readFileSync(path.join(dir,'links.json')));
  const {obstacles,fitIds}=JSON.parse(fs.readFileSync(path.join(dir,'world.json')));
  const makeNetwork=()=>city.buildRoadNetwork(city.BLOCKS.map(block=>({...block,block})),obstacles);
  const result=solveParking({header,offset,buf:data.buffer.slice(data.byteOffset,data.byteOffset+data.length)},links,makeNetwork,fitIds);
  fs.writeFileSync(path.join(dir,'solution.json'),JSON.stringify(result));
  process.exit(0);
}
const loading = new Points();
const meters = new Points(),
  permitted = new Points(),
  restricted = new Points(),
  bus = new Points(),
  rail = new Points(),
  bike = new Points();
const box = city.GEO.box;
// The rendered core and the rider split each measured DEM square on 00,01,10 / 10,01,11.
function wheelHeight(x, z) {
  const t = city.Terrain, gx = (x - t.originX) / t.cell, gz = (z - t.originZ) / t.cell;
  const i = Math.floor(gx), j = Math.floor(gz), u = gx - i, v = gz - j, k = j * t.w + i, h = t.heights;
  if (i < 0 || j < 0 || i >= t.w - 1 || j >= t.h - 1) return -Infinity;
  return u + v <= 1
    ? h[k] + u * (h[k + 1] - h[k]) + v * (h[k + t.w] - h[k])
    : h[k + t.w + 1] + (1 - u) * (h[k + t.w] - h[k + t.w + 1]) + (1 - v) * (h[k + 1] - h[k + t.w + 1]);
}
// Test the drawn tyre sidewalls after the same quantization as the stored pose.
function tyresClear(row) {
  const kind=row.seed%16;
  if(kind===15)return true;
  const sedan=kind<5 || (kind>=9 && kind<=11), hatch=kind>=9 && kind<=11;
  const radius=sedan?.35:.39, base=sedan?1.38:1.40, track=sedan?.83:.87;
  const quant=(value,scale)=>Math.round(value*scale)/scale;
  const a=quant(row.yaw,1e4),p=quant(row.pitch,1e4),r=quant(row.roll,1e4);
  const x=quant(row.x,10),z=quant(row.z,10),y=quant(row.y,100);
  for(const side of [-1,1])for(const axle of [-1,1])for(let j=0;j<14;j++)for(const edge of [-.105,.105]) {
    const angle=2*Math.PI*j/14, xx=(side*track+edge)*(hatch?.96:1);
    const yy=radius*(1+Math.sin(angle)),zz=(axle*base+radius*Math.cos(angle))*(hatch?.88:1);
    const u=xx*Math.cos(r)-yy*Math.sin(r),v=xx*Math.sin(r)+yy*Math.cos(r);
    const q=v*Math.sin(p)+zz*Math.cos(p);
    if(y+v*Math.cos(p)-zz*Math.sin(p)<wheelHeight(x+u*Math.cos(a)+q*Math.sin(a),z-u*Math.sin(a)+q*Math.cos(a))-.05)return false;
  }
  return true;
}
const inside = (x, z) => x > box.x0 && x < box.x1 && z > box.z0 && z < box.z1;
async function features(name, visit) {
  const lines = readline.createInterface({
    input: fs.createReadStream(path.join(RAW, `datasf/${name}-city.geojson`)),
    crlfDelay: Infinity,
  });
  for await (const line of lines) {
    if (line.startsWith('{"type":"Feature",')) visit(JSON.parse(line.replace(/,$/, '')));
  }
}
await features('curb-ramps', ({properties,geometry}) => {
  if(properties.crexist === '1') ramps.add(...toWorld(...geometry.coordinates));
});
await features('parking-meters', ({ properties: p, geometry: g }) => {
  if (p.on_offstreet_type !== 'ON') return;
  const [x, z] = toWorld(...g.coordinates);
  if (!inside(x, z)) return;
  if (p.active_meter_flag !== 'M') return;
  if (/^(grey|green)$/i.test(p.cap_color)) meters.add(x, z);
  else if (p.cap_color === 'Yellow' && p.street_name === 'STOCKTON ST') loading.add(x, z);
  else restricted.add(x, z);
});
await features('parking-regulations', ({ properties: p, geometry: g }) => {
  const set = /^(time limited|no oversized vehicles|pay or permit|paid \+ permit)$/i.test(p.regulation) &&
      p.conflict !== '1'
    ? permitted
    : restricted;
  for (const line of g.coordinates) {
    for (let i = 1; i < line.length; i++) {
      const a = toWorld(...line[i - 1]), b = toWorld(...line[i]);
      if (inside(...a) || inside(...b)) set.line(...a, ...b);
    }
  }
});
for (const [entries, set] of [[city.GEO.rail, rail], [city.GEO.bikeways, bike]]) {
  for (const { pts } of entries) {
    for (let i = 2; i < pts.length; i += 2) set.line(pts[i - 2], pts[i - 1], pts[i], pts[i + 1]);
  }
}
for (let i = 0; i < city.GEO.muniStops.length; i += 3) {
  bus.add(city.GEO.muniStops[i], city.GEO.muniStops[i + 1]);
}
// Attribute each metre of both kerbs once, to the first failing test in evaluation order.
const reasons = new Map();
const streetAudit = {};
let audit = null;
function tally(reason, metres) {
  if (audit) audit[reason] = (audit[reason] ?? 0) + metres;
  reasons.set(reason, (reasons.get(reason) ?? 0) + metres);
}
// Test intermediate positions before committing the length of a bay. The
// final solve selects one pose only after inspecting the constructed street.
const stationStep = 1.14;
const rg = city.GEO.roadGraph, parkingLinks = {};
for (const [i, [a, b, ni, width, laneCount, dir, inner, flags]] of rg.links.entries()) {
  if (flags || width < 8.5 || /^(Market St|The Embarcadero)$/i.test(rg.names[ni])) continue;
  const points = [...rg.nodes.slice(a * 2, a * 2 + 2), ...inner, ...rg.nodes.slice(b * 2, b * 2 + 2)];
  for (let k = 2; k < points.length; k += 2) {
    const x = (points[k - 2] + points[k]) / 2, z = (points[k - 1] + points[k + 1]) / 2;
    if (bike.near(x, z, 5) || rail.near(x, z, width / 2)) continue;
    if (
      meters.near(x, z, width / 2 + 4) || permitted.near(x, z, width / 2 + 4) ||
      width - Math.max(dir ? 1 : 2, laneCount) * 3.1 >= 4.5
    ) {
      parkingLinks[i] = 1;
      break;
    }
  }
}
// A traffic edge may omit the opposite direction or represent several survey
// pieces. Use the actual named carriageway at the vehicle, including pieces
// that do not carry simulated traffic. World z increases to the south.
const streetSegments = new Map();
await features('streets', ({properties, geometry}) => {
  if (!properties.active || !['B', 'F', 'T'].includes(properties.oneway)) return;
  const points = geometry.coordinates.map(c => toWorld(...c));
  const name = properties.streetname;
  if (!streetSegments.has(name)) streetSegments.set(name, []);
  const segments = streetSegments.get(name);
  for (let i = 1; i < points.length; i++) {
    const [x,z] = points[i-1], [bx,bz] = points[i];
    const len = Math.hypot(bx-x,bz-z);
    if (len) segments.push({x,z,dx:(bx-x)/len,dz:(bz-z)/len,len,oneway:properties.oneway});
  }
});
function surveyFlow(street,x,z,edge) {
  let best = 30, flow = 0;
  for (const seg of streetSegments.get(street) ?? []) {
    const alignment = edge.dx*seg.dx + edge.dz*seg.dz;
    if (Math.abs(alignment) < .65) continue;
    const along = (x-seg.x)*seg.dx + (z-seg.z)*seg.dz;
    const side = (z-seg.z)*seg.dx - (x-seg.x)*seg.dz;
    const distance = Math.hypot(side,Math.max(0,-along,along-seg.len));
    if (distance >= best) continue;
    best = distance;
    const direction = seg.oneway === 'B' ? Math.sign(side) : seg.oneway === 'T' ? -1 : 1;
    flow = direction*Math.sign(alignment);
  }
  return flow;
}
const siteAudit = [];
const laneAudit = [];
const before = net.edges.map((e) => Array.from(e.lanes));
// Steep one-way Filbert (Hyde–Leavenworth): keep the right through lane and test the
// opposite shoulder at full vehicle depth. Other one-ways need their own site evidence.
const crossSlopeLinks = new Set();
for (const [link, [a, b, ni, width, , dir]] of rg.links.entries()) {
  if (!dir || width < 11 || rg.names[ni] !== 'FILBERT ST') continue;
  const [x, z] = rg.nodes.slice(a * 2, a * 2 + 2), [bx, bz] = rg.nodes.slice(b * 2, b * 2 + 2);
  const grade = Math.abs(city.Terrain.heightAt(x, z) - city.Terrain.heightAt(bx, bz)) /
    Math.hypot(bx - x, bz - z);
  if (grade > .095) {
    crossSlopeLinks.add(link);
    parkingLinks[link] = 1;
  }
}
const changes = applyParkingLanePlan(net, new Set(Object.keys(parkingLinks).map(Number)), crossSlopeLinks);
for (const e of net.edges) {
  const old = before[e.id];
  if (old.length === e.lanes.length) continue;
  laneAudit.push({
    edge: e.id,
    link: e.arrive.link,
    arrivalNode: e.arrive.node,
    from: e.from.id,
    to: e.to.id,
    name: e.name,
    oldOffsets: old,
    newOffsets: e.lanes,
    removed: old.flatMap((offset, index) => e.lanes.includes(offset) ? [] : [index]),
  });
}
console.log({ changes });
const lanes = new Points(),
  paintedBike = new Points(),
  rows = [],
  counts = {},
  edgesSeen = new Set();
for (const e of net.edges) {
  for (const o of e.lanes) {
    const x = e.sx + e.rx * o, z = e.sz + e.rz * o;
    lanes.line(x, z, x + e.dx * e.len, z + e.dz * e.len);
  }
}
// Bicycle data follows the road axis, not the painted strip. Reserve the side and offset
// used by road-paint.js rather than discarding both kerbs along the entire route.
city.THREE = { Color: class {} }; // Only the paint palette is constructed. No renderer or scene.
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/road-paint.js'), 'utf8'), context);
const bikeMatch = city.createBikewayMatcher();
const rgCovered = new Set();
for (const e of net.edges) {
  if (e.arrive) rgCovered.add(e.arrive.link);
  const match = bikeMatch(e);
  if (!match) continue;
  const back = e.to.out.find((f) => f.to === e.from);
  const offsets = [...e.lanes, ...(back?.lanes ?? []).map((v) => -v)];
  for (const side of match.b.side ? [Math.sign(match.b.side * match.sign)] : [-1, 1]) {
    const curb = side > 0 ? e.half : -(back?.half ?? e.half),
      outer = side > 0 ? Math.max(...offsets) : Math.min(...offsets);
    let o = curb - side * (match.b.cls === 4 ? 1.1 : 3.2);
    if ((o - outer) * side < 2.4) o = curb - side * 1.1;
    if ((o - outer) * side < 1.6) continue;
    const x = e.sx + e.rx * o, z = e.sz + e.rz * o;
    paintedBike.line(x, z, x + e.dx * e.len, z + e.dz * e.len);
  }
}
const parkingSourceLink=parkingLinkResolver(rg);
const extra = [];
for (const [i, [a, b, ni, w, n, dir, inner, flags]] of rg.links.entries()) {
  if (rgCovered.has(i) || flags || w < 7 || /^(Market St|The Embarcadero)$/i.test(rg.names[ni])) continue;
  const p = [...rg.nodes.slice(2 * a, 2 * a + 2), ...inner, ...rg.nodes.slice(2 * b, 2 * b + 2)];
  for (let k = 2; k < p.length; k += 2) {
    const dx = p[k] - p[k - 2],
      dz = p[k + 1] - p[k - 1],
      span = Math.hypot(dx, dz),
      cutA = k === 2 ? 7 : 2.5,
      cutB = k === p.length - 2 ? 7 : 2.5;
    if (span < cutA + cutB + 5.5) continue;
    extra.push({
      span,
      len: span - cutA - cutB,
      dx: dx / span,
      dz: dz / span,
      rx: -dz / span,
      rz: dx / span,
      sx: p[k - 2] + dx / span * cutA,
      sz: p[k - 1] + dz / span * cutA,
      half: w / 2,
      name: rg.names[ni],
      extra: true,
      twoWay: !dir, direction: dir, link:i,
      rawKey: 1e10 + i * 65536 + k,
    });
  }
}
for (const e of [...net.edges, ...extra]) {
  const key = e.rawKey ?? Math.min(e.from.id, e.to.id) * 65536 + Math.max(e.from.id, e.to.id);
  if (edgesSeen.has(key)) continue;
  edgesSeen.add(key);
  const street = e.name.toUpperCase();
  audit = /^(FILBERT|STOCKTON) ST$/.test(street) ? (streetAudit[street] ??= {}) : null;
  if (e.bore || e.noWalk || /^(Market St|The Embarcadero)$/i.test(e.name)) {
    tally('transit, bore or non-walkable', 2 * e.span);
    continue;
  }
  if (e.len < 10 || e.half < 3.4 || (rg.links[e.arrive?.link]?.[7] & 32)) {
    tally('short or narrow street', 2 * e.span);
    continue;
  }
  const district = city.districtAt(e.sx + e.dx * e.len / 2, e.sz + e.dz * e.len / 2);
  const downtown = /financial|south_of_market/.test(district);
  for (const side of [-1, 1]) {
    let sampled = 0;
    const advance = stationStep;
    for (let s = 3.2 + (key % 7) * 0.1; s < e.len - 3.2; s += advance) {
      sampled += advance;
      let reason = 'other';
      const cx = e.sx + e.dx * s, cz = e.sz + e.dz * s;
      if (!inside(cx, cz)) {
        tally('outside core', advance);
        continue;
      }
      let curb = 2;
      while (
        curb < Math.min(28, e.half + 10) && !net.onSidewalk(cx + side * e.rx * curb, cz + side * e.rz * curb)
      ) curb += 0.2;
      if (curb >= Math.min(28, e.half + 10)) {
        tally('no mapped kerb found', advance);
        continue;
      }
      const kx = cx + side * e.rx * curb, kz = cz + side * e.rz * curb;
      const metered = meters.near(kx, kz, 3.9);
      const delivery = street === 'STOCKTON ST' && loading.near(kx, kz, 3.8);
      if (!delivery && loading.near(kx, kz, 3.5)) {
        tally('loading on adjacent street', advance);
        continue;
      }
      const seed = (Math.imul(key ^ Math.round(s * 10), 0x45d9f3b) ^ (side * 0x76f345)) >>> 0;
      if (restricted.near(kx, kz, 3.5)) {
        tally('parking regulation', advance);
        continue;
      }
      if (bus.near(kx, kz, 12)) {
        tally('stop', advance);
        continue;
      }
      const slope = (city.Terrain.heightAt(cx + 2 * e.dx, cz + 2 * e.dz) -
        city.Terrain.heightAt(cx - 2 * e.dx, cz - 2 * e.dz)) / 4;
      const preferAcross = !delivery && !metered && Math.abs(slope) > .095 && curb > 5.6;
      // A steep street can still have a narrow shoulder. Try the ordinary parallel orientation there.
      for (const inset of (preferAcross ? [2.8, 1.35, 1.98] : [1.35, 1.98])) {
        const across = inset === 2.8;
        const x = kx - side * inset * e.rx, z = kz - side * inset * e.rz;
        const reverse = e.to?.out.find(f => f.to === e.from);
        const sourceLink = parkingSourceLink(side < 0 && reverse ? reverse : e);
        const flow = across ? 0 : surveyFlow(street,Math.round(x*10)/10,Math.round(z*10)/10,e);
        if (!across && !flow) { reason='no surveyed travel direction'; continue; }
        const dx = across ? side * e.rx : flow * e.dx;
        const dz = across ? side * e.rz : flow * e.dz;
        // Half a metre between samples plus quantization margin. Include the
        // open-door strip on either side and one metre of accessible approach.
        let ramp = false;
        for (const l of [-2.5,-1.5,-.5,.5,1.5,2.5]) for (const w of [-1.93,-.965,0,.965,1.93]) {
          if (ramps.near(x+l*dx+w*dz,z+l*dz-w*dx,1.55)) ramp = true;
        }
        if (ramp) { reason='kerb ramp'; continue; }
        const height = (l, w) => wheelHeight(x + l * dx + w * dz, z + l * dz - w * dx);
        let blocked = false;
        for (const l of [-2.5, -1.25, 0, 1.25, 2.5]) {
          for (const w of [-1.1, 0, 1.1]) {
            const px = x + l * dx + w * dz, pz = z + l * dz - w * dx;
            if (!blocked) {
              if (net.onSidewalk(px, pz)) reason = 'footprint on sidewalk';
              else if (lanes.near(px, pz, 1.5)) reason = 'moving lane';
              else if (paintedBike.near(px, pz, 1.0) || (e.extra && bike.near(cx, cz, 4))) {
                reason = 'bike lane';
              } else if (rail.near(px, pz, 2.2)) reason = 'track';
              else continue;
              blocked = true;
            }
          }
        }
        if (blocked) continue;
        reason = 'slope or water';
        const ys = [height(-1.4, -.85), height(-1.4, .85), height(1.4, -.85), height(1.4, .85)];
        if (Math.abs(ys[0] + ys[3] - ys[1] - ys[2]) > .14 || Math.min(...ys) < .1) continue;
        const pitch = -Math.atan((ys[2] + ys[3] - ys[0] - ys[1]) / 5.6),
          roll = Math.atan((ys[1] + ys[3] - ys[0] - ys[2]) / 3.4);
        if (Math.abs(pitch) > .38 || Math.abs(roll) > .34) continue;
        const tile = Math.floor(x / 64) * 4096 + Math.floor(z / 64);
        rows.push({
          sourceLink,
          tile,
          x,
          z,
          y: ys.reduce((a, b) => a + b) / 4,
          yaw: Math.atan2(dx, dz),
          pitch,
          roll,
          seed: delivery ? (seed & 0xfff0) + (seed % 3 === 0 ? 14 : 12) : seed,
          delivery,
          downtown,
          metered,
          across,
        });
        if (audit && process.env.PARKING_SITE_REPORT) {
          siteAudit.push({
            street,
            x,
            z,
            across,
            delivery,
            slope,
            curb,
            side,
            link: e.arrive?.link,
            edge: e.id,
            lanes: e.lanes,
            back: e.to?.out.find((f) => f.to === e.from)?.lanes,
            half: e.half,
            dx: e.dx,
            dz: e.dz,
          });
        }
        reason = 'accepted';
        counts[district] = (counts[district] ?? 0) + 1;
      }
      tally(reason, advance);
    }
    tally('junction setbacks and partial bay', e.span - sampled);
  }
}
console.log(
  JSON.stringify({
    streetAudit,
    kerbMetres: Object.fromEntries(reasons),
    total: [...reasons.values()].reduce((a, b) => a + b, 0),
  }),
);
if (process.env.PARKING_SITE_REPORT) {
  fs.writeFileSync(process.env.PARKING_SITE_REPORT, JSON.stringify(siteAudit));
}
for(let i=rows.length-1;i>=0;i--)if(!tyresClear(rows[i]))rows.splice(i,1);
// Preserve survey traversal order: the solver can advance along a single
// kerb, preferring the kerbside pose at each station over its alternate inset.
const stride = 16;
const header = Buffer.from(
  JSON.stringify({
    format: 'sf-core-parking',
    version: 1,
    count: rows.length,
    stride,
    crossSlopeLinks: [...crossSlopeLinks],
    parkingLinks: Object.keys(parkingLinks).map(Number),
  }),
);
const output = Buffer.alloc(8 + header.length + rows.length * stride);
output.write('SFB1');
output.writeUInt32LE(header.length, 4);
header.copy(output, 8);
for (const [i, r] of rows.entries()) {
  const k = 8 + header.length + i * stride;
  for (
    const [j, n] of [r.x * 10, r.z * 10, r.y * 100, r.yaw * 10000, r.pitch * 10000, r.roll * 10000].entries()
  ) {
    output.writeInt16LE(Math.round(n), k + j * 2);
  }
  output.writeUInt16LE(r.seed & 65535, k + 12);
  output[k + 14] = Number(r.downtown) | Number(r.metered) << 1 | Number(r.across) << 2 |
    Number(r.delivery) << 3;
}
const outputDir=process.env.PARKING_STAGE;
if(!outputDir)throw Error('Use tools/build-parking.py [--check] to solve the final lanes and validate live access.');
fs.writeFileSync(path.join(outputDir,'candidates.bin'),output);
fs.writeFileSync(path.join(outputDir,'links.json'),JSON.stringify(rows.map(r=>r.sourceLink)));
