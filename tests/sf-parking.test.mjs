import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { coreParkingSites, reserveStreetAccess } from '../js/sf-parking-sites.js';
import { overlaps } from '../js/euc-dynamic.js';

function core() {
  const data = gunzipSync(readFileSync(new URL('../data/parking-core.bin.gz', import.meta.url)));
  const offset = data.readUInt32LE(4) + 8;
  return coreParkingSites({
    buf: data.buffer.slice(data.byteOffset, data.byteOffset + data.length),
    offset,
    header: JSON.parse(data.toString('utf8', 8, offset)),
  });
}
function sites(p, x, z, r, night) {
  const rows = [];
  p.visit(x, z, r, night, (...row) => rows.push(row));
  return rows;
}
const box = (r) => ({
  x: r[1],
  z: r[3],
  headingY: r[4],
  halfWidthMetres: 1.06,
  halfLengthMetres: 2.36,
  minY: r[2],
  maxY: r[2] + 2.3,
});

test('core parking density stays within the original range', () => {
  const all = sites(core(), 0, 0, 4200, null);
  assert.ok(all.length >= 20000 && all.length <= 50000);
});

test('every quantized parked footprint is clear of every adjacent vehicle; day/night subsets and tile revisits are deterministic', () => {
  const p = core(), all = sites(p, 0, 0, 4200, null);
  for (const row of all) {
    const a = box(row);
    p.visit(a.x, a.z, 6, null, (...b) => {
      if (row[0] !== b[0]) assert.equal(overlaps(a, box(b)), false, `sites ${row[0]}, ${b[0]}`);
    });
  }
  const day = sites(p, -930, -700, 160, false), night = sites(p, -930, -700, 160, true);
  assert.ok(day.length > 3 && night.length > 3);
  assert.deepEqual(day, sites(core(), -930, -700, 160, false));
  assert.notDeepEqual(day, night);
});

test('tile populations fit the near and far render pools even before final exclusions', () => {
  const p = core();
  // js/sf-parked.js: FLEET (seed % 16) and FAR_SLOTS; near pools hold 128 each, scooters 192 (near only).
  const KIND = [0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 3, 3, 4, 5];
  const FAR_SLOTS = [256, 208, 144, 96, 64, 192];
  const maxNear = [0, 0, 0, 0, 0, 0], maxFar = [0, 0, 0, 0, 0, 0];
  // Query the centre of each 32 m square with its entire half-diagonal added to the actual radii.
  for (let x = -2480; x < 1600; x += 32) {
    for (let z = -2800; z < 2600; z += 32) {
      const near = [0, 0, 0, 0, 0, 0], far = [0, 0, 0, 0, 0, 0];
      p.visit(x, z, 195, null, (id, px, py, pz, h, pitch, roll, seed, d2) => {
        const kind = KIND[seed % 16];
        far[kind]++;
        if (d2 <= 71 ** 2) near[kind]++;
      });
      for (let k = 0; k < 6; k++) {
        maxNear[k] = Math.max(maxNear[k], near[k]);
        maxFar[k] = Math.max(maxFar[k], far[k]);
      }
    }
  }
  for (let k = 0; k < 6; k++) {
    assert.ok(maxNear[k] < 128, `${maxNear} near`);
    assert.ok(maxFar[k] < FAR_SLOTS[k], `${maxFar} far`);
  }
});

test('commercial bays populate with daytime goods vehicles and clear overnight', () => {
  const bytes = readFileSync(new URL('../data/parking-core.bin', import.meta.url));
  const start = bytes.readUInt32LE(4) + 8;
  const {count} = JSON.parse(bytes.toString('utf8', 8, start));
  const provider = core();
  const day = new Set(sites(provider,0,0,4200,false).map(row=>row[0]));
  const night = new Set(sites(provider,0,0,4200,true).map(row=>row[0]));
  let deliveries=0;
  for(let id=0;id<count;id++) {
    const offset=start+id*16;
    if (!(bytes[offset+14]&8)) continue;
    assert.ok([12,14].includes(bytes.readUInt16LE(offset+12)%16));
    assert.ok(!night.has(id));
    if(day.has(id)) deliveries++;
  }
  assert.ok(deliveries>0);
});

test('a reserved through lane, hydrant, bus stop or garage excludes its previously permitted site at every hour', () => {
  for (const name of ['lane', 'Hydrants', 'MuniStopPoles', 'SFGarageDoors']) {
    const p = core(), target = sites(p, -930, -700, 160, null)[0], [id, x, , z, yaw] = target;
    const matrix = new Float32Array(16);
    matrix[0] = 3;
    matrix[10] = 1;
    matrix[12] = x;
    matrix[14] = z;
    const dx = Math.sin(yaw), dz = Math.cos(yaw);
    const edges = name === 'lane'
      ? [{ len: 40, sx: x - 20 * dx, sz: z - 20 * dz, dx, dz, rx: -dz, rz: dx, lanes: [0] }]
      : [];
    reserveStreetAccess(p, { edges }, {
      traverse(fn) {
        if (name !== 'lane') fn({ name, count: 1, instanceMatrix: { array: matrix } });
      },
    });
    assert.ok(!sites(p, x, z, 4, null).some((r) => r[0] === id));
  }
});

test('a multi-frame stretch publishes all six silhouettes and native bodies together before the rider arrives', async (t) => {
  const vm = await import('node:vm');
  const root = new URL('../', import.meta.url);
  const threeURL = new URL('vendor/three/build/three.webgpu.js', root).href;
  const THREE = await import(threeURL), TSL = await import(new URL('vendor/three/build/three.tsl.js', root));
  const source = readFileSync(new URL('vendor/three/examples/jsm/utils/BufferGeometryUtils.js', root), 'utf8')
    .replace("from 'three'", `from '${threeURL}'`);
  const Addons = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
  const city = { THREE, TSL, Addons, cityUniforms: { uInteriorGlow: TSL.uniform(0) } };
  const c = vm.createContext(vm.constants.DONT_CONTEXTIFY);
  c.window = { NYC: city };
  for (const name of ['sf-dynamic-bodies', 'actor-models']) {
    vm.runInContext(readFileSync(new URL(`js/${name}.js`, root), 'utf8'), c);
  }
  const { createParkedFleet } = await import('../js/sf-parked.js');
  const scene = new THREE.Scene();
  const seeds = [0, 5, 9, 12, 14, 15],
    provider = {
      visit(x, z, r, night, fn) {
        for (let i = 0; i < seeds.length; i++) {
          const d2 = (x - i * 8) ** 2 + z * z;
          if (d2 <= r * r) fn(i, i * 8, 10, 0, 0, 0, 0, seeds[i], d2);
        }
      },
    };
  city.createContactShadowMaterial=()=>new THREE.MeshBasicMaterial();
  const fleet = createParkedFleet(city, scene, [provider]);
  fleet.bindSampler({
    sampleGround(x, z, g) {
      g.height = 10;
      return g;
    },
    isStaticVolumeClear: () => true,
  });
  const ahead = [];
  fleet.dynamicBodiesNear(0, 0, .1, ahead);
  assert.equal(ahead.length, 0);
  assert.ok(
    fleet.blocks({ x: 0, z: 0, headingY: 0, halfWidthMetres: .3, halfLengthMetres: .5, minY: 10, maxY: 12 }),
  );
  // The mocked clock advances 2 ms per read: six generator steps on the first view (a jump from nowhere
  // gets the 12 ms arrival budget), then two per view (4 ms while a tile round the rider is pending).
  // The first step collects the poses, then each pose takes four wheel samples, one static check and
  // one body step: 38 steps, published together on the 17th view.
  let clock = 0;
  const timer = t.mock.method(performance, 'now', () => (clock += 2));
  for (let frame = 1; frame <= 38; frame++) {
    fleet.update({ x: 20, z: 24 - frame * (40 / 3.6) / 30 }, 'midday');
    const visible = scene.children.reduce((n, mesh) => n + (mesh.name.endsWith("shadows") ? 0 : mesh.count), 0);
    const near = [];
    fleet.dynamicBodiesNear(20, 0, 30, near);
    assert.equal(near.length, frame >= 17 ? 6 : 0);
    assert.equal(visible, near.length);
  }
  timer.mock.restore();
  for (let i = 0; i < 6; i++) {
    const bodies = [];
    fleet.dynamicBodiesNear(i * 8, 0, .1, bodies);
    assert.equal(bodies.length, 1);
    const b = bodies[0];
    assert.equal(b.velocityX, 0);
    assert.equal(b.velocityZ, 0);
    assert.ok(b.maxY > 10.8 && b.minY < 10.03);
    assert.ok(b.crashProfile.length >= 4);
    assert.ok(fleet.blocks({ ...b, minY: 10.3, maxY: 10.7 }));
    assert.ok(!fleet.blocks({ ...b, minY: 13, maxY: 14 }));
    assert.ok(fleet.raycast({ x: i * 8, y: 10.65, z: -4 }, { x: 0, y: 0, z: 1 }, 6) < 4);
  }
  fleet.update({ x: 20, z: 0 }, 'midday');
  assert.equal(scene.children.filter((o) => o.count > 0).length, 7);
  assert.ok(scene.children.every((o) => !o.material.emissiveNode));
  const { createEucDynamicWorld, combineBodySources } = await import('../js/euc-dynamic.js');
  const { EucController } = await import('../js/euc/simulation/EucController.js');
  const { NEUTRAL_ACTIONS } = await import('../js/euc/input/actions.js');
  const world = createEucDynamicWorld(combineBodySources(fleet));
  const ground = {
    sampleGround(x, z, g) {
      Object.assign(g, { height: 10, surface: 'pavement', offCourse: false });
      Object.assign(g.normal, { x: 0, y: 1, z: 0 });
      return g;
    },
    raycast() {
      return null;
    },
  };
  const rider = new EucController(ground, {
    spawn: { position: { x: 0, y: 10, z: -5 }, headingY: 0 },
    dynamicWorld: world,
  });
  rider.speed = 10;
  for (let i = 0; i < 90 && !rider.crashed; i++) rider.step(1 / 120, NEUTRAL_ACTIONS);
  assert.ok(rider.crashed);
  const body = { x: 0, z: 0, minY: 10, maxY: 12, halfWidthMetres: .35, halfLengthMetres: .5, headingY: 0 };
  assert.equal(world.canPlace({ reason: 'recover', body }), false);
  assert.equal(world.canPlace({ reason: 'recover', body: { ...body, x: 4 } }), true);
});

test('core lane reservations keep every route and signal, and moving cars and buses use valid lanes', async () => {
  const { loadTraffic } = await import('./helpers/traffic-harness.cjs');
  const { applyParkingLanePlan } = await import('../js/sf-parking-lanes.js');
  const bytes = readFileSync(new URL('../data/parking-core.bin', import.meta.url));
  const {parkingLinks,crossSlopeLinks,lanePlan} = JSON.parse(bytes.toString('utf8', 8, 8 + bytes.readUInt32LE(4)));
  const { system } = loadTraffic({seed: 76, prepareNetwork(network) {
    const turns = network.edges.map(e => e.moves.map(m => m.out.some(i => i >= 0)));
    const {narrowed}=applyParkingLanePlan(network,new Set(parkingLinks),new Set(crossSlopeLinks),lanePlan);
    assert.ok(narrowed>0 && narrowed<=Object.keys(lanePlan).length);
    network.edges.forEach((e, i) => {
      assert.equal(e.laneProf.length, e.lanes.length);
      e.moves.forEach((m, j) => {
        assert.equal(m.out.length, e.lanes.length);
        assert.equal(m.out.some(k => k >= 0), turns[i][j]);
        assert.ok(m.out.every(k => k >= -1 && k < m.to.lanes.length));
      });
    });
  }});
  const focus = {x:-330, y:0, z:-560};
  for(let i=0;i<600;i++) system.update(.05, i*.05, focus, null, 'car', null);
  assert.equal(system.cars.length, 60);
  assert.equal(system.buses.length, 6);
  for(const vehicle of [...system.cars,...system.buses]) {
    if(vehicle.edge) assert.ok(vehicle.lane >= 0 && vehicle.lane < vehicle.edge.lanes.length);
  }
});
