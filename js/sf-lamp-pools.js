// SF lamp standards share one depth-tested additive material and a draw per visible tile.
export function createLampPools(scene, city) {
  const { THREE } = city;
  const tiles = new Map(), slots = [];
  const tileSize = 96;
  const transform = new THREE.Matrix4(), tint = new THREE.Color(), forward = new THREE.Vector3();
  let quad, material, capacity = 0, storage, lanternMaterial;
  let previousX, previousZ, previousAheadX, previousAheadZ, previouslyLit;
  // Night look, round 2: street standards (those registered with a street direction) as x, ground y, z, angle per
  // tile (plus the ground's grade there); the nearest go to cityUniforms.uLamps for lampGroundLight (js/tsl-materials.js). Full only (no manager on Light).
  const standards = new Map();
  const pick = { d: new Float64Array(64), i: new Int32Array(64), t: new Array(64) };
  let lastLampX = NaN, lastLampZ = NaN, lastLampHeading = NaN, lampsShown = false;
  function feedLamps(camera, lit) {
    const u = city.cityUniforms, slots = u?.uLamps?.array, grades = u?.uLampGrades?.array;
    if (!slots) return;
    const look = lit && u.uLookPools.value > 0;
    if (!look) { if (lampsShown) { u.uLampCount.value = 0; lampsShown = false; lastLampX = NaN; } return; }
    const cx = camera.position.x, cz = camera.position.z;
    camera.getWorldDirection(forward);
    const heading = Math.atan2(forward.x, forward.z);
    if (lampsShown && Math.hypot(cx - lastLampX, cz - lastLampZ) < 2 && Math.abs(heading - lastLampHeading) < .05) return;
    lastLampX = cx; lastLampZ = cz; lastLampHeading = heading; lampsShown = true;
    const tx = Math.floor(cx / tileSize), tz = Math.floor(cz / tileSize), cap = slots.length;
    let n = 0;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const list = standards.get(`${tx+dx}:${tz+dz}`);
      if (!list) continue;
      for (let j = 0; j < list.length; j += 8) {
        const ox = list[j] - cx, oz = list[j + 2] - cz, d2 = ox * ox + oz * oz;
        if (d2 > 130 * 130) continue;
        // lamps behind the camera count as three times as far: the view needs the ones ahead
        const score = (ox * forward.x + oz * forward.z) < -10 ? d2 * 9 : d2;
        // keep the `cap` best in a small insertion-sorted list
        if (n < cap) n++; else if (score >= pick.d[cap - 1]) continue;
        let k = n - 1;
        while (k > 0 && pick.d[k - 1] > score) { pick.d[k] = pick.d[k - 1]; pick.i[k] = pick.i[k - 1]; pick.t[k] = pick.t[k - 1]; k--; }
        pick.d[k] = score; pick.i[k] = j; pick.t[k] = list;
      }
    }
    for (let k = 0; k < cap; k++) {
      if (k < n) { const l = pick.t[k], j = pick.i[k]; slots[k].set(l[j], l[j + 1], l[j + 2], l[j + 3]); grades[k].set(l[j + 4], l[j + 5], 1 / l[j + 6], 1 / l[j + 7]); }
      else { slots[k].set(0, -1e5, 0, 0); grades[k].set(0, 0, 1, 1); }
    }
    for (let k = 0; k < n; k++) pick.t[k] = null;
    u.uLampCount.value = n;
  }

  function makeSlot() {
    const mesh = new THREE.InstancedMesh(quad, material, capacity);
    mesh.name = 'Street lamp pools';
    mesh.userData.noShadow = true;
    if (storage) mesh.instanceMatrix = new THREE.StorageInstancedBufferAttribute(mesh.instanceMatrix.array, 16);
    // Allocate the tint attribute before the representative enters shader warm-up.
    mesh.setColorAt(0, tint); mesh.count = 0; mesh.visible = false;
    scene.add(mesh);
    const slot = { mesh, tile: null };
    slots.push(slot);
    return slot;
  }
  function fill(mesh, lamps) {
    mesh.count = lamps.length / 7;
    for (let i = 0; i < mesh.count; i++) {
      const j = i * 7, r = lamps[j + 3];
      transform.set(r,0,0,lamps[j], lamps[j+5],1,lamps[j+6],lamps[j+1], 0,0,r,lamps[j+2], 0,0,0,1);
      mesh.setMatrixAt(i, transform);
      mesh.setColorAt(i, tint.setHex(lamps[j+4]));
    }
    mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }
  return {
    setLanternMaterial(material) { lanternMaterial = material; },
    // `street`: the street's heading (radians, x += sin, z += cos) for a street standard, or { angle, along, across }
    // with the pool's half-lengths in metres (default 8.5 x 5.5: a cobra head); it also lights the ground
    // in the night look (round 2). Other callers leave it out.
    add(x, y, z, radius = 4, tint = 0xffdbac, gradeX = 0, gradeZ = 0, street = null) {
      const key = `${Math.floor(x/tileSize)}:${Math.floor(z/tileSize)}`;
      if (!tiles.has(key)) tiles.set(key, []);
      const lamps = tiles.get(key);
      lamps.push(x, y + .04, z, radius, tint, gradeX * radius, gradeZ * radius);
      capacity = Math.max(capacity, lamps.length / 7);
      if (street !== null) {
        if (!standards.has(key)) standards.set(key, []);
        const shape = typeof street === 'number' ? { angle: street } : street;
        standards.get(key).push(x, y, z, shape.angle ?? 0, gradeX, gradeZ, shape.along ?? 8.5, shape.across ?? 5.5);
      }
    },
    publish(useStorage) {
      if (!capacity) return;
      // These are the seven independent values from the old Float32 matrix
      // and tint; a 24-bit color is also exactly representable in Float32.
      for (const [key, values] of tiles) tiles.set(key, new Float32Array(values));
      for (const [key, values] of standards) standards.set(key, new Float32Array(values));
      storage = useStorage;
      quad = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
      material = city.createParkLampPoolMaterial();
      const first = makeSlot();
      first.tile = tiles.values().next().value;
      fill(first.mesh, first.tile);
    },
    update(camera, hour, heading = 0) {
      const lit = hour === 'twilight' || hour === 'midnight';
      feedLamps(camera, lit);
      // Preserve the ground layer in close Grant Street reflections.
      if (lanternMaterial) lanternMaterial.visible = hour !== 'midday' ||
        (camera.position.x > -550 && camera.position.x < -160 &&
         camera.position.z > -930 && camera.position.z < -60);
      const x = Math.floor(camera.position.x / tileSize), z = Math.floor(camera.position.z / tileSize);
      const aheadX = Math.round(Math.sin(heading)), aheadZ = Math.round(Math.cos(heading));
      if (lit === previouslyLit && (!lit || (x === previousX && z === previousZ &&
        aheadX === previousAheadX && aheadZ === previousAheadZ))) return;
      previousX = x; previousZ = z; previousAheadX = aheadX; previousAheadZ = aheadZ; previouslyLit = lit;
      for (const { mesh } of slots) mesh.visible = false;
      if (!lit) return;
      // Current 3×3 is drawn. Prepare the next 3×3 in the direction of travel, including
      // its diagonal corner, before entry. A teleport fills its current tiles synchronously.
      const wanted = new Map();
      for (const ahead of [true, false]) {
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
          const lamps = tiles.get(`${x+dx+(ahead?aheadX:0)}:${z+dz+(ahead?aheadZ:0)}`);
          if (lamps) wanted.set(lamps, !ahead);
        }
      }
      for (const [tile, visible] of wanted) {
        let slot = slots.find(s => s.tile === tile);
        if (!slot) {
          slot = slots.find(s => !wanted.has(s.tile)) || makeSlot();
          fill(slot.mesh, tile); slot.tile = tile;
        }
        slot.mesh.visible = visible;
      }
    },
    /** QA: every lamp that feeds the ground light, [x, y, z, angle, gradeX, gradeZ, along, across] per lamp. */
    feedPoints() { return [...standards.values()].flatMap(list => [...list]); },
    dispose() { for (const { mesh } of slots) mesh.dispose(); },
    get representative() { return slots[0]?.mesh; }
  };
}
