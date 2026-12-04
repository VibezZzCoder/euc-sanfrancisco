(function () {
// EUC destination overlay, not generated geography. MIT © 2026 VibezZzCoder.
// Source: unable12/slop-sanfrancisco@bdd5d37; see NOTICE.md. Arrival proposals require checked dry support and clearance.
// Loaded after city-config. Terrain/data/bridge builders may not have run yet: arrivals are lazy proposals.
const N = window.NYC;
const finite = Number.isFinite;
const slug = name => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const withoutFlight = p => {
  const { mode, flight, fly, helicopter, ...rest } = p;
  return rest;
};
const regional = Object.fromEntries(Object.entries(N.PLACE_DATA?.regional || {}).map(([id, p]) => [id, withoutFlight(p)]));
if (N.PLACE_DATA) N.PLACE_DATA = { ...N.PLACE_DATA, regional };
const originalTeleports = Object.fromEntries(Object.entries(N.TELEPORT_LOCATIONS || {}).map(([id, p]) => [id, withoutFlight(p)]));
// Authored SF adaptations: geographic pins are independent of the checked spine
// arrivals published later by the construction module. Never guess an early floor.
const skateparks = [
  { id: 'un-plaza', name: 'UN Skate Plaza', x: -1027.4, z: 972.4, aliases: ['UN Plaza', 'United Nations Plaza'] },
  { id: 'zion', name: 'Zion / Waller Street', x: -4598.4, z: 2275.5, aliases: ['Zion Skate Plaza', 'Waller', 'Waller Street'] }
];
originalTeleports['grant-lanterns'] = { name: 'Grant Avenue lanterns', x: -336.9, z: -388.5, heading: -2.98 };
originalTeleports['dewey-monument'] = { name: 'Dewey Monument court', x: -467.4, z: 96.8, heading: -2.28 };
// West side of the summit loop, facing the tower past the capped Columbus plinth (straight at the plinth, 8 m ahead,
// the arrival's run-out hit it at 6.4 m)
originalTeleports['pioneer-park'] = { name: 'Pioneer Park overlook', x: -351, z: -1565, heading: Math.atan2(19.1, 49.3) };
for (const p of skateparks) originalTeleports[p.id] = { ...p };
// The fixed waterfront public decks stand above the mapped seabed. Resolve
// map and toolbar through the same checked upper surface and heading.
const waterfront = {
  'ballpark-gate': {name:'Ballpark main gate',x:963,z:1186,y:5.2,look:[993,1161]},
  'cove-promenade': {name:'McCovey Cove promenade',x:1100,z:1239.8,y:5,look:[1198,1188.4]},
  'pier-40': {name:'Pier 40',x:1319,z:801.8,y:4.28,look:[1458,791.2]},
  'south-beach-park': {name:'South Beach Park',x:1217,z:903.5,y:4.84,look:[1256,904]},
  // On the boardwalk's level mouth (sf-pier39.js: flat at the 5.65 m platform from z -2190), 11 m short of the
  // PIER 39 gate and facing it from the Embarcadero side; the lane's centre line beyond is kept clear of tubs,
  // tables and signs for 100 m (the review rode 64.5 m north from here). No parked car or rail on the pier.
  'pier-39': {name:'Pier 39',x:-705.5,z:-2192,y:5.65,look:[-706.5,-2260]}
};
for(const [id,p] of Object.entries(waterfront))originalTeleports[id]=p;

const bridgeStops = [
  { id:'golden-gate-toll-plaza', name:'Golden Gate Toll Plaza', x:-6523, z:-2100.5 },
  { id:'fort-point-courtyard', name:'Fort Point Courtyard', x:-6608, z:-2417 },
  { id:'marin-vista-point', name:'Marin Vista Point', x:-6851, z:-4856 }
];
for (const p of bridgeStops) originalTeleports[p.id] = { ...p };


const parkStands = [
  ['crissy-field','Crissy Field promenade',-5478,-1761,-5542,-1765],
  ['crissy-marsh','Crissy Marsh',-4638,-1859.71,-4599,-1865.78],
  // On the barracks walk at the south end of the row, facing north along it:
  // the five porches recede on the left as in photo 138; 39 m of straight walk ahead.
  ['main-parade','Presidio Main Parade',-5075.74,-1224.17,-5062.27,-1246.4],
  // Alamo: on the crest walk, 62.6 m from the seven houses and facing them, with 28 m of
  // lawn before the Steiner Street wall. Dolores: on the walk below the 20th and Church
  // flight, facing downtown down the open lawn. Mission: see CHURCH_FRAMING below.
  ['dutch-windmill-garden','Dutch Windmill garden',-9462.8,1960,-9458.6,2019.4],
  ['cliff-house-lookout','Cliff House lookout',-9841,1133.5,-9841,1100],
  ['ocean-beach-seawall','Ocean Beach seawall stairs',-9650,1890,-9660,1845],
  ['alamo-square-viewpoint','Alamo Square · Postcard Row',-2765.4,1392,-2702.5,1378],
  ['mission-dolores-front','Mission Dolores · church fronts',-2123.5,2730,-2122.6,2690],
  ['dolores-park-overlook','Dolores Park · 20th and Church',-2243.8,3346,-1950,2950],
  ['music-concourse','Music Concourse',-5792.48,2044.02,-5828.29,2075.99],
  ['academy-of-sciences','California Academy of Sciences',-5725.93,2057,-5691.22,2094.38],
  ['tea-garden','Japanese Tea Garden gate',-5878.22,2069.62,-5899.29,2041.51],
  // Western Golden Gate Park (data/patches/gg-west.bin arrivals): 27 m of straight dry run-out, clear of trunks,
  // solids and roads, facing along Spreckels' rim walk, the Polo Field's track, Stow Lake's shore, the Murphy Windmill.
  ['spreckels-lake','Spreckels Lake',-8081.7,2020.11,-8059.48,1999.99],
  ['polo-field','Polo Field',-7830.27,2292.49,-7858.42,2302.88],
  ['stow-lake','Stow Lake',-6553.44,2014.95,-6550.28,2040.59],
  ['murphy-windmill','Murphy Windmill',-9327.05,2670.5,-9392.0,2633.0],
  // The Castro (js/sf-castro.js): Castro Street's southbound lane 9 m south of the Market/17th junction, riding down
  // the block: the theatre's blade sign and marquee stand ahead on the left; the lane is straight for 160 m.
  ['the-castro','The Castro · Castro Theatre',-2917.03,2929.19,-2908.2,3049.85]
];
// The Castro is built only on the Full world with the outer city (js/sf-castro.js): ?castro=0, the phone world and
// ?region=0 leave its map entry out. The tier comes from sf-bootstrap.js before this script runs, because the map
// (sf-map.js) captures the landmark list and its labels when it is evaluated.
const tierPolicy = N.worldTierPolicy;
if (/[?&]castro=0(&|$)/.test(globalThis.location?.search ?? '') || (tierPolicy && (tierPolicy.light || !tierPolicy.regionEnabled)))
{
  parkStands.splice(parkStands.findIndex(p => p[0] === 'the-castro'), 1);
  // The toolbar's Teleport list (index.html) is fixed markup: take the entry out where the place does not exist, so it
  // leaves no gap and cannot be reached by keyboard, controller or the second-thumb helper (they only see live buttons).
  if (typeof document !== 'undefined') document.getElementById('tp-castro')?.remove();
}
// ?ggwest=0 leaves the western park out, its map entries too.
if (/[?&]ggwest=0(&|$)/.test(globalThis.location?.search ?? ''))
  for (const id of ['spreckels-lake','polo-field','stow-lake','murphy-windmill']) parkStands.splice(parkStands.findIndex(p => p[0] === id), 1);
for(const [id,name,x,z] of parkStands)originalTeleports[id]={name,x,z};
const peaks = [
  // Stand on the parking side of the promenade, facing the vista through
  // the clear gap between the viewing scope and the central bench.
  ['christmas-tree-point', 'Christmas Tree Point', -3954.5, 3749.2, 30, 0],
  ['eureka-peak', 'Twin Peaks · Eureka Peak', -3992, 3928, -3979, 3890],
  ['noe-peak', 'Twin Peaks · Noe Peak', -4024, 4120, -4038, 4140]
];
for (const [id,name,x,z] of peaks) originalTeleports[id] = {name,x,z};

// Includes every modeled site, including the two names produced by the Mission Dolores loop. Do not replace this
// inventory with all GEO.landmarks: that table also contains thousands of ordinary building/commerce footprints.
const models = [
  'Sutro Tower', 'Transamerica Pyramid', 'Salesforce Tower', 'San Francisco Ferry Building', 'Coit Tower',
  'San Francisco City Hall', 'Palace of Fine Arts', 'Oracle Park', 'Grace Cathedral', 'Chase Center',
  'Conservatory of Flowers', 'de Young Museum', 'Fort Point', 'Alcatraz Island', 'Painted Ladies',
  'Old Mission Dolores', 'Mission Dolores Basilica', 'Salesforce Transit Center', 'Salesforce Park',
  'Ghirardelli Square', 'Cable Car Turntable (Powell & Market)'
];
const aliases = { ferry: 'ferrybuilding', coit: 'coittower', nobhill: 'gracecathedral', chinatown: 'dragongate', civiccenter: 'cityhall' };
const modelIds = { 'San Francisco Ferry Building': 'ferrybuilding', 'San Francisco City Hall': 'cityhall',
  'Grace Cathedral': 'gracecathedral', 'Coit Tower': 'coittower', 'Transamerica Pyramid': 'transamerica',
  'Salesforce Tower': 'salesforce', 'Painted Ladies': 'paintedladies', 'Oracle Park': 'oraclepark' };
const inventory = new Map();
function add(id, name, pin, source, extra = {}) {
  let d = inventory.get(id);
  if (!d) {
    d = { id, name, pin: { x: pin.x, z: pin.z }, access: 'checked-map-arrival', required: true,
      status: 'source-pending-native-route-verification', sources: [], routes: [], ...extra };
    inventory.set(id, d);
  }
  d.sources.push(source);
  return d;
}
for (const p of N.NYC_LANDMARKS || []) add(p.id, p.name, p, `NYC_LANDMARKS:${p.id}`);
for (const p of skateparks) add(p.id, p.name, p, 'sf-skateparks:authored-adaptation', { aliases: [...p.aliases] });
for (const [id, p] of Object.entries(regional)) {
  const d = add(id, p.name, p, `PLACE_DATA.regional:${id}`);
  d.preferred = p;
  d.routes.push({ source: `PLACE_DATA.regional.${id}`, name: p.road, from: p.a, to: p.b,
    status: 'source-endpoints-route-pending' });
}
for (const [key, p] of Object.entries(originalTeleports)) {
  const id = aliases[key] || key;
  const d = add(id, p.name || p.landmark || (key === 'market' ? 'Market & Montgomery' : key === 'powell' ? 'Powell & California' : key),
    N.LANDMARK_SITES?.[p.landmark] || p, `TELEPORT_LOCATIONS:${key}`);
  d.preferred = p;
}
for (const name of models) {
  const site = N.LANDMARK_SITES?.[name];
  const id = modelIds[name] || slug(name);
  // Missing source sites stay in the ledger rather than silently shrinking release scope.
  const d = add(id, name, site || { x: NaN, z: NaN }, `model:${name}`);
  d.siteName = name;
  if (!site) d.status = 'missing-source-site';
}
for (const [id, name, key] of [['golden-gate-bridge', 'Golden Gate Bridge', 'goldenGate'], ['bay-bridge', 'Bay Bridge', 'bayBridge']]) {
  const towers = N.GEO?.bridges?.[key]?.towers || [];
  const a = towers[0]?.c;
  const d = add(id, name, a ? { x: a[0], z: a[1] } : { x: NaN, z: NaN }, `GEO.bridges:${key}`,
    { access: 'connected-deck-and-checked-map-arrival' });
  d.routes.push({ source: `GEO.bridges.${key}.decks`, status: 'geometry-registered-route-pending' });
}
// Yerba Buena's western portal is not an island-wide route proof. Keep its local destination explicit.
const ybi = N.LANDMARK_SITES?.['Yerba Buena Island'];
if (ybi) add('yerba-buena-island', 'Yerba Buena Island', ybi, 'LANDMARK_SITES:Yerba Buena Island');

// Arrival stands use surveyed dry support and clear ride-away paths. The nearest-road
// guesses landed inside solids (Palace, the turntable), off the end of a deck (Bay Bridge), at a busy junction (Grace),
// nowhere (Alcatraz: no committed road within 450 m) or facing along a street with the landmark beside or behind the
// rider (Painted Ladies). Each stand is a measured XZ on registered dry support with a clear >= 8 m ride toward the
// landmark and an unobstructed solid/terrain sight line; the floor still comes from committed terrain at arrival
// time and the host's checked placement still decides. `look` is the modelled feature to face (default: the site).
const STANDS = {
  ...Object.fromEntries([...parkStands,...peaks].map(([id,,x,z,lx,lz]) => [id,{x,z,look:[lx,lz]}])),
  gracecathedral: { x: -899, z: -348 }, // Huntington Park, across Taylor St from the towered east front
  paintedladies: { x: -2752.3, z: 1408.7, look: [-2702.5, 1383.6] }, // Alamo Square; centroid of the seven houses
  'palace-of-fine-arts': { x: -3987.25, z: -1686.125, look: [-3982.9088, -1661.5048] }, // northeast bank, south along the promenade; see CHURCH_FRAMING
  'cable-car-turntable-powell-market': { x: -492.9, z: 425.5 }, // Powell St pavement, off the cable-car track
  // island road below the Main Prison, facing the city skyline across the water past the cellblock's west end
  // (toward the prison itself a sand bank filled the frame)
  'alcatraz-island': { x: -1903.9, z: -4230.4, look: [-1500, -3400] },
  // Pioneer Park's lawn, 70 m south of the tower on the lip of the slope: the wheel departs west along the lawn (47 m
  // ridden clear) and the arrival camera, below the rider on the downhill side, looks up at the whole tower, crown
  // included. (The summit loop 41 m off showed only the stepped base, and its run-out met the mound at 18.5 m; straight
  // at the tower from the lawn met the loop's parapet at 15-20 m; from Filbert below the hill and trees hid it.)
  // lookUp 5: the framed camera's aim rises 5 m more, so the crown and its arches sit below a phone's HUD (portrait
  // and landscape; at -0.32 alone the toolbar hid them).
  coittower: { x: -331.9, z: -1585.7, look: [-331.9, -1515.7], heading: -Math.PI / 2, frameSubject: true,
    orbitYaw: Math.PI / 2, orbitPitch: -0.32, lookUp: 5 },
  // Columbus Avenue at Washington Square, looking down the avenue at the whole pyramid (the classic view; at its
  // foot the frame was a row of dark walls)
  transamerica: { x: -480, z: -1080, look: [-63.4, -715.4] },
  // Approach Hyde from the west, looking downhill along Lombard.
  lombard: { x: -1567.4, z: -1466.6, heading: Math.atan2(144.8, -26.3) },
  // This straight stretch of Dellbrook faces the tower and keeps the departure on the public street.
  'sutro-tower': { x: -4544.7, z: 3494.6, heading: Math.atan2(13.395, 57.63) },
  // 16th St just east of 3rd, riding east along the street; the arrival camera frames the whole arena 210 m off (at
  // Illinois, 25 m from its wall, its blank side filled the upper half of the frame)
  'chase-center': { x: 1110, z: 2421.5, heading: Math.atan2(115, -5.5), frameSubject: true,
    orbitYaw: Math.atan2(1290 - 1110, 2312.3 - 2421.5) - Math.atan2(115, -5.5) },
  // Natoma St's centreline at the centre's west end, riding north-east along it (clear for over 110 m, under 1st St):
  // the white wavy skin recedes on the left with the roof park's trees along its top and the Salesforce Tower behind
  // (the nearest road had put the arrival in the dark street under the bus deck; 10 m nearer the kerb the line met a
  // structure at 50 m)
  'salesforce-transit-center': { x: 372.6, z: 83.4, heading: 2.3524, frameSubject: true, orbitPitch: -0.2,
    orbitYaw: Math.atan2(420.4 - 372.6, -6.8 - 83.4) - 2.3524 },
  // 1st St, 30 m past Market, riding down the street toward Mission (165 m of straight street ahead): the tower stands
  // at the end of the street, 12 degrees right of the rider. At its foot the arrival opened on a wall of its base. The
  // arrival camera looks at the tower (frameSubject) from low down (orbitPitch at the camera's limit, as City Hall's).
  salesforce: { x: 279, z: -234, heading: Math.atan2(137, 140), orbitPitch: -0.32, frameSubject: true,
    orbitYaw: Math.atan2(453.7 - 279, -117 + 234) - Math.atan2(137, 140) },
  'conservatory-of-flowers': { x: -5119.3, z: 1888.1, look:[-5122,1838] },
  'de-young-museum': { x: -5779.53, z: 2002.97, look:[-5820.16,1957.46] },
  'fort-point': { x: -6536.7, z: -2362.2 }, // Marine Dr below the bridge, clear of the shore mound
  'old-mission-dolores': { x: -2141.1, z: 2718.3 },
  'mission-dolores-basilica': { x: -2137, z: 2705.8 }, // Dolores St, facing the front
  'ghirardelli-square': { x: -1853.1, z: -1982.3 },
  // Civic Center Plaza's axial walk near Larkin, facing the dome down Fulton's line (photo 093); 25 m of open walk ahead
  // (a lower arrival camera, orbitPitch, keeps the lantern and spire inside a 16:9 frame; it eases back on moving)
  cityhall: { x: -1324.6, z: 1018.7, look: [-1512.2, 1048.75], orbitPitch: -0.22, aliases: ['Civic Center', 'Civic Center Plaza'] }
};
if (STANDS['the-castro']) STANDS['the-castro'].aliases = ['Castro', 'Castro Theatre', 'Castro Street', 'Harvey Milk Plaza'];
// Bay Bridge: the constructed west upper-deck end is the deck's first station, so the rear of the standing footprint
// overhung the 25 m drop. Stand 24 m along the deck, 5 m right of its axis (the westbound lane still crosses on the
// left there).
// CHURCH_FRAMING: the church pair stands across Dolores Street, so the wheel departs
// along the sidewalk while the arrival camera looks at the fronts (frameSubject). The
// stand is 12 m south of the old one and 3 m nearer the kerb: from there the mapped street tree in front of the
// basilica (regional tree at -2152, 2704) stands clear of its portal, and the median
// palms (sf-hills-furniture.js) stand in the gaps between the two fronts and the belfries.
// The Cliff House lookout: the wheel stands on the terraces' east lane and departs south down it (its run-out);
// the camera looks a little north of Seal Rocks, so they stand over the rail beside the rider, the Cliff House on the right.
// The Palace: the wheel departs south along the promenade, the camera looks west across the lagoon at the rotunda.
// (Its orbit once came without frameSubject: the camera then sat 4.8 m to the side looking along the walk, and on a
// portrait phone the rider was outside the frame.)
for(const [id,x,z] of [['mission-dolores-front',-2160,2712],['cliff-house-lookout',-10050,1105],['palace-of-fine-arts',-4081.4,-1575.7]]){
  const s=STANDS[id];s.orbitYaw=Math.atan2(x-s.x,z-s.z)-Math.atan2(s.look[0]-s.x,s.look[1]-s.z);s.frameSubject=true;
}
// Arrivals whose stand another module owns, framed like CHURCH_FRAMING: the wheel keeps its own clear departure and
// the arrival camera looks at this point. Marin Vista Point: the plaza's clear run is east, the bridge is south (the
// point is east of the north tower so that the tower stands right of the rider, the bay and city on the left).
const FRAMES = { 'marin-vista-point': [-6640, -4110] };
const BAY_ALONG = 24, BAY_RIGHT = 5;
function lookAt(d) {
  const stand = STANDS[d.id];
  if (stand?.look) return { x: stand.look[0], z: stand.look[1] };
  const t = d.preferred?.target;
  if (Array.isArray(t) && t.every(finite)) return { x: t[0], z: t[1] }; // regional sources' authored view target
  const site = N.LANDMARK_SITES?.[d.siteName || d.preferred?.landmark];
  return site ? { x: site.x, z: site.z } : null;
}
const facing = (p, look) => Math.atan2(look.x - p.x, look.z - p.z);

// Same diagonal as terrain-mesh / region: 00,01,10 and 10,01,11. No camera LOD or bilinear saddle.
function fieldHeight(f, x, z) {
  const step = f.step ?? f.cell, x0 = f.x0 ?? f.originX, z0 = f.z0 ?? f.originZ;
  const nx = f.nx ?? f.w, nz = f.nz ?? (typeof f.h === 'number' ? f.h : undefined);
  const H = f.heights || f.h;
  const fx = (x - x0) / step, fz = (z - z0) / step;
  if (!H || !(fx >= 0 && fz >= 0 && fx <= nx - 1 && fz <= nz - 1)) return null;
  const i = Math.min(nx - 2, Math.floor(fx)), j = Math.min(nz - 2, Math.floor(fz)), u = fx - i, v = fz - j, k = j * nx + i;
  const a = H[k], b = H[k + 1], c = H[k + nx], d = H[k + nx + 1];
  return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
}
const nearPatches = [];
function floorAt(x, z, originalBridgeProfile=false) {
  const T = N.Terrain;
  if (!T?.loaded) return null;
  let y = fieldHeight(T, x, z);
  if (y !== null) return y;
  // Only the patches whose rectangle may hold the point (the terrain's patch index, same order); a patch outside
  // its rectangle answers null in fieldHeight anyway (boot: 0.5 s of scans of ~53 patches, 2026-12-01)
  const patches = T.patchesNear ? T.patchesNear(x, z, nearPatches) : T.patches || [];
  for (const p of patches) {
    if (originalBridgeProfile && p.bridgeSite) continue;
    if (T.patchInside && !T.patchInside(p, x, z)) continue;
    y = fieldHeight(p, x, z);
    if (y !== null) return y;
  }
  return null;
}
function nearestRoad(pin) {
  let best = null, distance = 450;
  const consider = (a, b) => {
    const dx = b.x - a.x, dz = b.z - a.z, len2 = dx * dx + dz * dz;
    if (len2 < 1e-6) return;
    const u = Math.max(0, Math.min(1, ((pin.x - a.x) * dx + (pin.z - a.z) * dz) / len2));
    const x = a.x + dx * u, z = a.z + dz * u, d = Math.hypot(pin.x - x, pin.z - z);
    if (d >= distance) return;
    const y = floorAt(x, z);
    if (!finite(y) || y <= N.Terrain.waterLevel + 0.05) return;
    // Of the road's two directions, face the one that points toward the destination rather than away from it.
    const toward = (pin.x - x) * dx + (pin.z - z) * dz >= 0;
    distance = d; best = { x, z, y, heading: toward ? Math.atan2(dx, dz) : Math.atan2(-dx, -dz) };
  };
  for (const road of N.ROADS || []) {
    if (road.flags & (1 | 2 | 4 | 16)) continue;
    for (let i = 1; i < road.pts.length; i++) consider(road.pts[i - 1], road.pts[i]);
  }
  const roads = N.DATA?.fullRegion?.roads || N.DATA?.lightTerrain?.roads;
  if (roads) for (let k = 0; k < roads.length; k += 4)
    consider({ x: roads[k], z: roads[k + 1] }, { x: roads[k + 2], z: roads[k + 3] });
  return best;
}
function proposal(d) {
  if (!N.Terrain?.loaded) return undefined;
  let p;
  if (skateparks.some(p => p.id === d.id)) {
    p = N.SF_SKATEPARKS?.find(p => p.id === d.id)?.arrival;
  } else if (bridgeStops.some(stop => stop.id === d.id)) {
    p = N.goldenGateArrivals?.[d.id];
  } else if (d.id === 'golden-gate-bridge') {
    const route = N.SF_BRIDGE_ROUTES?.goldengate;
    if (route) {
      const a = route.walkArrival ?? route.south, b = route.walkAhead ?? route.stations[1];
      p = { x: a[0], y: a[1], z: a[2], heading: Math.atan2(b[0] - a[0], b[2] - a[2]) };
    }
  } else if (d.id === 'bay-bridge') {
    const r = N.SF_BRIDGE_ROUTES?.baybridge;
    if (r) {
      const heading = Math.atan2(r.islandUpper[0] - r.westUpper[0], r.islandUpper[2] - r.westUpper[2]);
      const s = Math.sin(heading), c = Math.cos(heading);
      const x = r.westUpper[0] + s * BAY_ALONG - c * BAY_RIGHT, z = r.westUpper[2] + c * BAY_ALONG + s * BAY_RIGHT;
      // The upper deck's own profile at the stand (the bridge builder's height function), never the lower deck/shore.
      const deck = N.bridgeDeckAt?.(x, z, true);
      if (deck?.onBridge) p = { x, y: deck.y, z, heading };
    }
  } else if (waterfront[d.id]) {
    const stand=waterfront[d.id];p={x:stand.x,y:stand.y,z:stand.z,heading:Math.atan2(stand.look[0]-stand.x,stand.look[1]-stand.z),exact:true};
  } else if (d.id === 'dewey-monument') {
    p = N.deweyCourtArrival; // measured on the authored terrace, rather than the DEM below it
  } else if (d.siteName === 'Salesforce Park') {
    const tc = N.LANDMARK_SITES?.['Salesforce Transit Center'];
    if (tc) p = { ...d.pin, y: tc.base + (tc.topH || 30) + 0.4, heading: 0 };
  } else if (STANDS[d.id]) {
    const s = STANDS[d.id], look = lookAt(d);
    p = { x: s.x, z: s.z, y: floorAt(s.x, s.z), heading: s.heading ?? (look ? facing(s, look) : 0) };
    if(s.orbitYaw!==undefined)p.orbitYaw=s.orbitYaw;
    if(s.frameSubject)p.frameSubject=true;
    if(Number.isFinite(s.orbitPitch))p.orbitPitch=s.orbitPitch;
    if(Number.isFinite(s.lookUp))p.lookUp=s.lookUp;
  } else if (d.preferred) {
    // Regional sources face their authored view target (Twin Peaks: downtown; Marine Dr: the bridge); city-config
    // landmark arrivals already face their landmark; plain street arrivals keep their authored street heading.
    const look = d.preferred.a && d.preferred.b ? lookAt(d) : null;
    p = { x: d.preferred.x, z: d.preferred.z, y: floorAt(d.preferred.x, d.preferred.z),
      heading: look ? facing(d.preferred, look) : d.preferred.heading ?? 0 };
  } else p = nearestRoad(d.pin);
  if (!p || ![p.x, p.y, p.z, p.heading].every(finite) || p.y <= N.Terrain.waterLevel + 0.05) return undefined;
  const frame = FRAMES[d.id];
  if (frame) p = { ...p, orbitYaw: Math.atan2(frame[0] - p.x, frame[1] - p.z) - p.heading, frameSubject: true };
  return { ...p, referenceY: p.y, requireClear: true, registeredSurfaceOnly: true, departure: 1.2,
    ...(p.exact === true ? { exact: true } : {}),
    requiresValidation: true, status: 'proposal-not-native-route-acceptance' };
}

const destinations = [...inventory.values()];
for (const d of destinations) Object.defineProperty(d, 'arrival', { enumerable: true, get: () => proposal(d) });
const byId = new Map(destinations.map(d => [d.id, d]));
// Clone runtime consumers; the generated source objects and pin coordinates remain untouched.
N.TELEPORT_LOCATIONS = Object.fromEntries(Object.entries(originalTeleports).map(([key, p]) => {
  const d = byId.get(aliases[key] || key), clone = { ...p };
  // The toolbar teleport uses the same checked stand/floor/heading as the map pin; source values only before terrain.
  Object.defineProperty(clone, 'y', { enumerable: true, get: () => d?.arrival?.y });
  for (const k of ['x', 'z', 'heading']) Object.defineProperty(clone, k, { enumerable: true, get: () => d?.arrival?.[k] ?? p[k] });
  if(STANDS[d?.id]?.orbitYaw!==undefined)clone.orbitYaw=STANDS[d.id].orbitYaw;
  if(STANDS[d?.id]?.frameSubject)clone.frameSubject=true;
  if(Number.isFinite(STANDS[d?.id]?.orbitPitch))clone.orbitPitch=STANDS[d.id].orbitPitch;
  if(Number.isFinite(STANDS[d?.id]?.lookUp))clone.lookUp=STANDS[d.id].lookUp;
  if (FRAMES[d?.id]) for (const k of ['orbitYaw', 'frameSubject'])
    Object.defineProperty(clone, k, { enumerable: true, get: () => d?.arrival?.[k] });
  if (waterfront[d?.id] || skateparks.some(p => p.id === d?.id)) for (const k of ['departure', 'exact'])
    Object.defineProperty(clone, k, { enumerable: true, get: () => d?.arrival?.[k] });
  return [key, clone];
}));
const pins = [...(N.NYC_LANDMARKS || [])];
// Preserve the church buildings' street-label priority at their overlapping viewpoint.
const pinOrder = destinations.filter(d => d.id !== 'mission-dolores-front')
  .concat(destinations.filter(d => d.id === 'mission-dolores-front'));
for (const d of pinOrder) if (!pins.some(p => p.id === d.id) && [d.pin.x, d.pin.z].every(finite))
  pins.push({ id: d.id, name: d.name, short: d.name, aliases: d.aliases, ...d.pin, district: 'San Francisco' });
N.NYC_LANDMARKS = pins.map(pin => {
  const d = byId.get(pin.id), clone = withoutFlight(pin);
  // a stand's extra search names (the full map's search reads aliases): 'Civic Center' finds City Hall's arrival
  if (STANDS[pin.id]?.aliases) clone.aliases = [...(clone.aliases || []), ...STANDS[pin.id].aliases];
  Object.defineProperty(clone, 'arrival', { enumerable: true, get: () => d?.arrival });
  return clone;
});
// Check proposals through the actual host sampler; a failed candidate has no fallback to a roof/guessed y=0.
// Dynamic occupancy and the final controller placeAt(...requireClear:true) remain host-owned.
function getSFDestinationArrival(id, sampler) {
  const p = byId.get(id)?.arrival;
  if (!p || typeof sampler?.findPlacementTarget !== 'function') return null;
  return sampler.findPlacementTarget({ ...p, headingY: p.heading });
}
Object.assign(N, { SF_DESTINATIONS: destinations, getSFDestinationArrival, sfDestinationFloorAt: floorAt });
})();
