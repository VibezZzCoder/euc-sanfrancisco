import { applyParkingLanePlan, parkingEdgeKey } from '../js/sf-parking-lanes.js';
import { coreParkingSites, reserveStreetAccess } from '../js/sf-parking-sites.js';
import { reserveTurns } from './parking-turns.mjs';
import { overlaps } from '../js/euc-dynamic.js';

// Reconnect a subdivided run to its original survey geometry. Junctions carry
// all their pre-merge node IDs (even if later classified as shape nodes for
// traffic); internal stations retain exact surveyed XZ coordinates. Matching
// BOTH endpoints avoids mistaking the parallel roadway for the generating one.
export function parkingLinkResolver(graph) {
  const incident=new Map();
  function record(key,link) {
    if(!incident.has(key))incident.set(key,new Set());
    incident.get(key).add(link);
  }
  graph.links.forEach(([a,b,, , , , inner],link)=>{
    record(a,link);record(b,link);
    for(let i=0;i<inner.length;i+=2)record(`${inner[i]}:${inner[i+1]}`,link);
  });
  function links(node) {
    if(!node.rg.length)return incident.get(`${node.x}:${node.z}`) ?? new Set();
    return new Set(node.rg.flatMap(id=>Array.from(incident.get(id) ?? [])));
  }
  return edge=>{
    const direct=edge.arrive?.link ?? edge.link;
    if(Number.isInteger(direct) && direct>=0)return direct;
    const to=links(edge.to);
    const candidates=[...links(edge.from)].filter(link=>to.has(link) && graph.names[graph.links[link][2]]===edge.name);
    if(candidates.length!==1)throw Error(`Ambiguous parking source for ${edge.name}: ${candidates}`);
    return candidates[0];
  };
}

// Offline only. Gradually restore lanes until every remaining removal is
// supported by two occupied, fully accessible bays on that side of this edge.
export function solveParking(bytes, links, makeNetwork, fitIds) {
  const allowed = new Set(bytes.header.parkingLinks), steep = new Set(bytes.header.crossSlopeLinks);
  let plan;
  const fits = new Set(fitIds);
  for (let pass = 0; pass < 32; pass++) {
    const net = makeNetwork(), original = net.edges.map((e) => [...e.lanes]);
    applyParkingLanePlan(net, allowed, steep, plan);
    const sites = coreParkingSites(bytes);
    reserveStreetAccess(sites, net, { traverse() {} });
    reserveTurns(net, sites);
    const eligible = [];
    sites.visit(0, 0, 6000, null, id => {
      if (fits.has(id)) eligible.push(id);
    });
    const available = new Set(), selected = new Map();
    const records = new DataView(bytes.buf, bytes.offset);
    const cellKey = (x, z) => x * 4096 + z;
    for (const id of eligible.sort((a, b) => a - b)) {
      const offset = id * 16;
      const x = records.getInt16(offset, true) / 10, z = records.getInt16(offset + 2, true) / 10;
      const y = records.getInt16(offset + 4, true) / 100;
      const body = { x, z, headingY: records.getInt16(offset + 6, true) / 10000,
        minY: y, maxY: y + 2.5, halfWidthMetres: 1.13, halfLengthMetres: 2.5 };
      const cx = Math.floor(x / 8), cz = Math.floor(z / 8);
      let occupied = false;
      for (let dx = -1; dx <= 1 && !occupied; dx++) {
        for (let dz = -1; dz <= 1 && !occupied; dz++) {
          occupied = selected.get(cellKey(cx + dx, cz + dz))?.some(other => overlaps(body, other, .26));
        }
      }
      if (occupied) continue;
      const key = cellKey(cx, cz);
      if (!selected.has(key)) selected.set(key, []);
      selected.get(key).push(body);
      available.add(id);
    }
    const next = {}, ledger = [];
    for (const e of net.edges) {
      const old = original[e.id];
      if (old.length === e.lanes.length) continue;
      const needed = [], removed = [];
      for (const [i, lane] of old.entries()) {
        if (e.lanes.includes(lane)) continue;
        const seen = new Set();
        for (const night of [false, true]) {
          sites.visit(
            e.sx + e.dx * e.len / 2,
            e.sz + e.dz * e.len / 2,
            e.len / 2 + 32,
            night,
            (id, x, y, z, h) => {
              if (!available.has(id) || links[id] !== e.arrive.link) return;
              const t = (x - e.sx) * e.dx + (z - e.sz) * e.dz, o = (x - e.sx) * e.rx + (z - e.sz) * e.rz;
              const width = 1.13 * Math.abs(e.rx * Math.cos(h) - e.rz * Math.sin(h)) +
                2.5 * Math.abs(e.rx * Math.sin(h) + e.rz * Math.cos(h));
              if (t >= 0 && t <= e.len && Math.abs(o - lane) < width + 1.7) seen.add(id);
            },
          );
        }
        if (seen.size >= 2) {
          needed.push(lane);
          removed.push(i);
        }
      }
      if (!needed.length) continue;
      next[parkingEdgeKey(e)] = needed;
      ledger.push({
        edge: e.id,
        link: e.arrive.link,
        arrivalNode: e.arrive.node,
        from: e.from.id,
        to: e.to.id,
        name: e.name,
        sx: e.sx,
        sz: e.sz,
        len: e.len,
        dx: e.dx,
        dz: e.dz,
        oldOffsets: old,
        newOffsets: old.filter((o) => !needed.includes(o)),
        removed,
      });
    }
    if (JSON.stringify(plan) === JSON.stringify(next)) {
      return {
        plan,
        ledger,
        ids: [...available].sort((a, b) => a - b),
      };
    }
    plan = next;
  }
  throw Error('Parking lane plan did not converge');
}
