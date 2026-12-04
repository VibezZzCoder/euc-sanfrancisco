import { overlaps } from './euc-dynamic.js';
import { parkingSpecs, scooterModel } from './sf-parked-models.js';

const PAINTS = [
  0xdadbd6,
  0xe5e4de,
  0xbfc2bf,
  0xa2a8ac,
  0x73797e,
  0x41444a,
  0x24272a,
  0x353536,
  0xb8b9b2,
  0xd3c8b5,
  0x354c66,
  0x677e93,
  0x793b37,
  0x4e635e,
];
// Opaque cars, no coverage fade (alphaHash showed as a fixed dot pattern without temporal anti-aliasing).
// Near and far models share body and cabin and differ only in the wheels (round tyres and rims near,
// blocks far: under a pixel at 48 m). A car changes model at NEAR ± SWAP; between the two it keeps the one it had,
// so a rider standing at the boundary never sees it flip. The last SHRINK metres before FAR scale the car
// (and its contact shadow) down about its ground point instead of fading it.
const FAR = 172, NEAR = 48, SWAP = 2.5, SHRINK = 24;
// Prepare complete 64 m stretches well outside the 172 m draw radius. A 40 km/h rider
// crosses one tile in 5.76 s. Work closest-first, including after a checked teleport.
const TILE = 64, RANGE = 4, ARRIVAL_BUDGET = 12;
const tileKey = (tx, tz) => tx * 4096 + tz;
const neighbours = [];
for (let dx = -RANGE; dx <= RANGE; dx++) for (let dz = -RANGE; dz <= RANGE; dz++) neighbours.push([dx, dz]);
neighbours.sort(([ax, az], [bx, bz]) => ax * ax + az * az - bx * bx - bz * bz);
const FLEET = [
  'sedan',
  'sedan',
  'sedan',
  'sedan',
  'sedan',
  'suv',
  'suv',
  'suv',
  'suv',
  'hatch',
  'hatch',
  'hatch',
  'van',
  'van',
  'pickup',
  'scooter',
];
const kindOf = (seed) => FLEET[seed % FLEET.length];
const isNear = (t, tx, tz) => Math.abs(t.x - tx) <= 1 && Math.abs(t.z - tz) <= 1;
// Distant slots per kind, 768 in all as the two shared family pools held (the most a downtown view needs:
// 148, 120, 87, 61, 34; tests/sf-parking.test.mjs). A full pool spills to the kind's other model.
const FAR_SLOTS = { sedan: 256, suv: 208, hatch: 144, van: 96, pickup: 64 };

export function createParkedFleet(city, scene, providers) {
  const { THREE } = city, palette = PAINTS.map((hex) => new THREE.Color(hex));
  const dummy = new THREE.Object3D(), groups = {}, profiles = {};
  const allMeshes = [];
  const specs = parkingSpecs(city);
  function pool(geometry, material, name, capacity) {
    geometry.setAttribute('paintColor', new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3));
    if (!geometry.attributes.painted) {
      geometry.setAttribute('carState', new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4));
    }
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.name = `Parked ${name}`;
    mesh.userData.dynamicInstances = true;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.count = 0;
    scene.add(mesh);
    allMeshes.push(mesh);
    return mesh;
  }
  for (const [kind, spec] of Object.entries(specs)) {
    const material = city.createLoftedCarMaterial(spec).clone();
    material.emissiveNode = null;
    const geo = city.buildCarProxyGeometry(spec, true), far = city.buildCarProxyGeometry(spec);
    if (kind === 'hatch') {
      geo.scale(.96, 1, .88);
      far.scale(.96, 1, .88);
    }
    profiles[kind] = city.sfVehicleShape(geo);
    // Each kind has its own distant model (same body and cabin as near), so a van or a pickup
    // does not turn into an SUV at the swap. One material for both: no new shader variant.
    groups[kind] = { near: pool(geo, material, kind + ' near', 128), far: pool(far, material, kind + ' distant', FAR_SLOTS[kind]) };
  }
  const scooter = scooterModel(city);
  profiles.scooter = city.sfVehicleShape(scooter.geometry);
  // Outer kerbs park a scooter in the gap between two garage doors: up to 136 occupied within the draw radius.
  groups.scooter = { near: pool(scooter.geometry, scooter.material, 'scooters', 192) };
  const shadow = pool(new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2),city.createContactShadowMaterial(),'contact shadows',512);
  shadow.renderOrder=998;
  shadow.receiveShadow=false;
  const frustum=new THREE.Frustum(), clip=new THREE.Matrix4(), previousClip=new THREE.Matrix4();
  const sphere=new THREE.Sphere(new THREE.Vector3(),3.6);
  let hasView=false;
  let lastX = Infinity, lastZ = Infinity, night = false, version = 0;
  const deferred = new Map();
  const lod = new Map(); // id -> pass * 2 + (1 when drawn with the distant model)
  let lodPass = 0;
  const tiles = new Map(), scratch = [];
  let focusTileX = Infinity, focusTileZ = Infinity, pending = [], work = null, workNear = false, republish = false;
  let drawnTileX = Infinity, drawnTileZ = Infinity;
  const visit = (x, z, r, fn) => {
    for (const p of providers) p.visit(x, z, r, night, fn);
  };
  let sampler = null;
  function* checkPose(x, y, z, yaw, pitch, roll) {
    const dx = Math.sin(yaw), dz = Math.cos(yaw);
    const g = { normal: {} };
    for (const l of [-1.4, 1.4]) {
      for (const w of [-.85, .85]) {
        const px = x + l * dx + w * dz, pz = z + l * dz - w * dx;
        const expected = y - l * Math.tan(pitch) + w * Math.tan(roll);
        sampler.sampleGround(px, pz, g, expected);
        if (g.offCourse || g.water || Math.abs(expected - g.height) > .085) return false;
        yield;
      }
    }
    return sampler.isStaticVolumeClear({
      x,
      z,
      headingY: yaw,
      halfWidthMetres: 1.08,
      halfLengthMetres: 2.4,
      minY: y + .12,
      maxY: y + 2.2,
      floorY: y,
      floorPlane: {
        x,
        z,
        y,
        dx: -dx * Math.tan(pitch) + dz * Math.tan(roll),
        dz: -dz * Math.tan(pitch) - dx * Math.tan(roll),
      },
    });
  }
  function preparedBody(id, x, z) {
    return tiles.get(tileKey(Math.floor(x / TILE), Math.floor(z / TILE)))?.get(id);
  }
  function selectTiles(tx, tz) {
    focusTileX = tx;
    focusTileZ = tz;
    pending = [];
    for (const [dx, dz] of neighbours) {
      const x = tx + dx, z = tz + dz, key = tileKey(x, z);
      if (!tiles.has(key)) pending.push({ x, z, key });
    }
    for (const key of tiles.keys()) {
      const x = Math.round(key / 4096), z = key - x * 4096;
      if (Math.abs(tx - x) > RANGE || Math.abs(tz - z) > RANGE) tiles.delete(key);
    }
    work = null;
  }
  function* prepareTile({ x, z, key }) {
    const ready = new Map();
    for (const provider of providers) {
      // The core already has an exact tile index. Never scan neighbouring tiles or
      // materialize an entire array of poses in a single generator step.
      let poses;
      if (provider.tilePoses) {
        poses = provider.tilePoses(key);
      } else {
        poses = [];
        provider.visit((x + .5) * TILE, (z + .5) * TILE, TILE * Math.SQRT1_2, null, (...pose) => {
          if (Math.floor(pose[1] / TILE) === x && Math.floor(pose[3] / TILE) === z) poses.push(pose);
        });
      }
      yield;
      for (const [id, px, py, pz, yaw, pitch, roll, seed] of poses) {
        const slot = provider.fitSlot ? provider.fitSlot(id) : id;
        const known = provider.fitState?.[slot] ?? 0;
        const valid = known ? known === 1 : yield* checkPose(px, py, pz, yaw, pitch, roll);
        if (!known && provider.fitState) provider.fitState[slot] = valid ? 1 : 2;
        yield; // Static clearance and native shape construction have separate budgets.
        if (valid) ready.set(id, city.writeSfVehicleBody({}, profiles[kindOf(seed)], px, py, pz, yaw, pitch, roll, 0, 0));
        yield;
      }
    }
    tiles.set(key, ready); // Single publication for rendering, camera, pursuit and native collision.
    version++;
    return ready.size;
  }
  function draw(id, x, y, z, yaw, pitch, roll, seed, d2) {
    if (deferred.has(id) || !preparedBody(id, x, z)) return;
    const kind = kindOf(seed), distance = Math.sqrt(d2);
    // Model choice with hysteresis, kept for cars out of view too so it is current when they come back.
    const was = lod.get(id);
    const far = kind !== 'scooter' && (was === undefined ? distance > NEAR
      : distance > (was % 2 ? NEAR - SWAP : NEAR + SWAP));
    lod.set(id, lodPass * 2 + (far ? 1 : 0));
    sphere.center.set(x,y+1,z);
    if(hasView && !frustum.intersectsSphere(sphere))return;
    let shrink = Math.min(1, (FAR - distance) / SHRINK);
    if (shrink <= .02) return;
    shrink = shrink * shrink * (3 - 2 * shrink);
    const colour = palette[(seed >>> 3) % palette.length];
    dummy.position.set(x, y, z);
    dummy.rotation.set(pitch, yaw, roll, 'YXZ');
    dummy.position.y=y+.018;
    dummy.scale.set(kind==='scooter'?.78:2.22,1,kind==='scooter'?1.95:kind==='hatch'?4.44:5.05).multiplyScalar(shrink);
    dummy.updateMatrix();
    if (shadow.count < shadow.instanceMatrix.count) shadow.setMatrixAt(shadow.count++, dummy.matrix);
    dummy.position.y=y;
    dummy.scale.setScalar(shrink);
    const group = groups[kind];
    if (!write(far ? group.far : group.near, colour) && group.far) write(far ? group.near : group.far, colour);
  }
  function write(mesh, colour) {
    const i = mesh.count;
    if (i >= mesh.instanceMatrix.count) return false;
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.geometry.attributes.paintColor.setXYZ(i, colour.r, colour.g, colour.b);
    mesh.count++;
    return true;
  }
  // Tile preparation, closest first, until the deadline. True when a tile with cars was published.
  function prepare(tx, tz, deadline) {
    let published = false;
    while (work || pending.length) {
      if (!work) {
        // A provider may hold a tile back until its ground exists (outer kerbs wait for the street tile).
        const next = pending.findIndex(t => providers.every(p => !p.tileReady || p.tileReady(t.key)));
        if (next < 0) break;
        const tile = pending.splice(next, 1)[0];
        workNear = isNear(tile, tx, tz);
        work = prepareTile(tile);
      }
      const next = work.next();
      if (next.done) {
        published ||= next.value > 0;
        work = null;
      }
      if (performance.now() >= deadline) break;
    }
    return published;
  }
  // Map arrivals (main.js): while the map still covers the screen, the host prepares the 5 x 5 stretches round the
  // destination (cars to about 130 m, most of what the first view shows), so the first visible frame is furnished.
  function readyAround(focus) {
    const tx = Math.floor(focus.x / TILE), tz = Math.floor(focus.z / TILE);
    for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) if (!tiles.has(tileKey(tx + dx, tz + dz))) return false;
    return true;
  }
  // Outer kerb cars (providers that wait for street tiles) not yet prepared that a viewer at focus looking along
  // (dx, dz) would see: within 24 m all round, or within r inside the cosHalf cone. Downtown cars never count: their
  // stretches are prepared in the arrival frame's own budget (main.js arrival hold).
  function missingInView(focus, dx, dz, r, cosHalf) {
    let n = 0;
    for (const p of providers) {
      if (!p.tileReady) continue;
      p.visit(focus.x, focus.z, r, night, (id, x, y, z) => {
        if (tiles.has(tileKey(Math.floor(x / TILE), Math.floor(z / TILE)))) return;
        const ox = x - focus.x, oz = z - focus.z, d = Math.hypot(ox, oz);
        if (d < 24 || ox * dx + oz * dz >= cosHalf * d) n++;
      });
    }
    return n;
  }
  function prepareAround(focus, ms) {
    const tx = Math.floor(focus.x / TILE), tz = Math.floor(focus.z / TILE);
    if (tx !== focusTileX || tz !== focusTileZ) selectTiles(tx, tz);
    if (prepare(tx, tz, performance.now() + ms)) republish = true;
  }
  function update(focus, hour, camera) {
    let changedView=false;
    if(camera){
      camera.updateMatrixWorld();
      clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
      changedView=!hasView || !previousClip.equals(clip);
      if(changedView) {
        hasView=true; previousClip.copy(clip);
        frustum.setFromProjectionMatrix(clip,camera.coordinateSystem,camera.reversedDepth);
      }
    }
    const dark = hour === 'midnight';
    const tx = Math.floor(focus.x / TILE), tz = Math.floor(focus.z / TILE);
    // After a jump (map arrival, recovery, booking) the stretches round the rider get a larger budget
    // (12 ms in the arrival frame, then 4 ms a frame until the 3 x 3 tiles round the rider are ready), so
    // the cars there are drawn at once instead of appearing one stretch at a time over a few seconds.
    // Ordinary riding prepares tiles 192 m or more ahead and keeps the 1.5 ms budget.
    // (A map arrival may have selected the tiles already, in prepareAround: the jump is measured from the last update.)
    const jumped = Math.abs(tx - drawnTileX) > 1 || Math.abs(tz - drawnTileZ) > 1;
    drawnTileX = tx;
    drawnTileZ = tz;
    if (tx !== focusTileX || tz !== focusTileZ) selectTiles(tx, tz);
    const nearPending = (work && workNear) || (pending.length > 0 && isNear(pending[0], tx, tz));
    let published = prepare(tx, tz, performance.now() + (jumped ? ARRIVAL_BUDGET : nearPending ? 4 : 1.5)) || republish;
    republish = false;
    if (!changedView && !published && dark === night && (focus.x - lastX) ** 2 + (focus.z - lastZ) ** 2 < 4) return;
    if (night !== dark) {
      // A time change must not materialize a vehicle around the player.
      const previous = new Set();
      visit(focus.x, focus.z, 4, (id) => previous.add(id));
      night = dark;
      visit(focus.x, focus.z, 4, (id, x, y, z) => {
        if (!previous.has(id)) deferred.set(id, { x, z });
      });
      version++;
    }
    for (const [id, p] of deferred) {
      if ((p.x - focus.x) ** 2 + (p.z - focus.z) ** 2 > 25) {
        deferred.delete(id);
        version++;
      }
    }
    lastX = focus.x;
    lastZ = focus.z;
    for (const mesh of allMeshes) mesh.count = 0;
    lodPass++;
    visit(lastX, lastZ, FAR, draw);
    // Forget cars left behind: every 64th pass keeps only the cars that pass visited.
    if (lodPass % 64 === 0) for (const [id, v] of lod) if (Math.floor(v / 2) !== lodPass) lod.delete(id);
    for (const mesh of allMeshes) {
      if (mesh.count) {
        for (const attr of [mesh.instanceMatrix, mesh.geometry.attributes.paintColor]) {
          attr.clearUpdateRanges();
          attr.addUpdateRange(0, mesh.count * attr.itemSize);
          attr.needsUpdate = true;
        }
      }
    }
  }
  function dynamicBodiesNear(x, z, r, out) {
    visit(x, z, r + 3, (id, px, py, pz) => {
      const b = preparedBody(id, px, pz);
      if (b && !deferred.has(id)) out.push(b);
    });
  }
  function blocks(body) {
    // A remote teleport/get-up clearance probe precedes the first view update. Reserve
    // candidate footprints conservatively, without constructing a tile in the input frame.
    let blocked = false;
    visit(body.x, body.z, Math.hypot(body.halfWidthMetres, body.halfLengthMetres) + 3, (id, x, y, z, yaw) => {
      if (blocked || deferred.has(id)) return;
      const tile = tiles.get(tileKey(Math.floor(x / TILE), Math.floor(z / TILE)));
      const obstacle = tile
        ? tile.get(id)
        : { x, z, headingY: yaw, halfWidthMetres: 1.25, halfLengthMetres: 2.7, minY: y - 1, maxY: y + 3 };
      if (obstacle && overlaps(body, obstacle)) blocked = true;
    });
    return blocked;
  }
  // Rays are used by the chase camera and Dorkins. Step along the segment, never enumerate a whole-city radius.
  function raycast(o, d, length) {
    let best = Infinity;
    for (let t = 0; t < length && t < best; t += 12) {
      const step = Math.min(12, length - t), mid = t + step * .5;
      scratch.length = 0;
      dynamicBodiesNear(o.x + d.x * mid, o.z + d.z * mid, step * .5, scratch);
      for (const b of scratch) {
        const c = Math.cos(b.headingY), s = Math.sin(b.headingY), x = o.x - b.x, z = o.z - b.z;
        let lo = 0, hi = length;
        function slab(p, v, min, max) {
          if (Math.abs(v) < 1e-8) return p >= min && p <= max;
          const a = (min - p) / v, k = (max - p) / v;
          lo = Math.max(lo, Math.min(a, k));
          hi = Math.min(hi, Math.max(a, k));
          return lo <= hi;
        }
        if (
          slab(o.y, d.y, b.minY, b.maxY) &&
          slab(x * c - z * s, d.x * c - d.z * s, -b.halfWidthMetres, b.halfWidthMetres) &&
          slab(x * s + z * c, d.x * s + d.z * c, -b.halfLengthMetres, b.halfLengthMetres)
        ) best = Math.min(best, lo);
      }
    }
    return best === Infinity ? null : best;
  }
  return {
    bindSampler(s) {
      sampler = s;
    },
    update,
    readyAround,
    missingInView,
    prepareAround,
    dynamicBodiesNear,
    bodyVersion: () => version,
    blocks,
    raycast,
  };
}
