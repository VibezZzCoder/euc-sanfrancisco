// Pioneer Park, photos 086 and 104. Telegraph Hill Blvd's two approach roads stay on their mapped grades.
(function () {
  const city = window.NYC;
  city.buildPioneerPark = function (group, mats) {
    const { THREE, Terrain } = city, P = city.createLandmarkParts({ batchSite: true });
    const ground = (x, z) => Terrain.groundAt(x, z) + (city.blockAt(x, z) ? city.CURB_H : 0);
    const verts = new Map();
    function quad(mat, a, b, c, d) {
      if (!verts.has(mat)) verts.set(mat, []);
      const up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
      if (up < 0) verts.get(mat).push(...d, ...c, ...b, ...d, ...b, ...a);
      else verts.get(mat).push(...a, ...b, ...c, ...a, ...c, ...d);
    }
    function on(x, z, offset = .095) {
      return [x, ground(x, z) + offset, z];
    }
    // The paving that crosses the park block's edge: the kerb's 15 cm step becomes a ramp over the 1.2 m outside
    // the block, so no quad across the edge dips under the block's top (it showed as jagged brown and dark
    // triangles in the loop). Drawn and registered from the same corners, as before.
    const kerbRamp = new Map();
    function paved(x, z, offset) {
      const key = x.toFixed(3) + ',' + z.toFixed(3);
      let lift = kerbRamp.get(key);
      if (lift === undefined) {
        let near = city.blockAt(x, z) ? 0 : 1.2;
        for (let r = .2; r < near - 1e-9; r += .2)
          for (let k = 0; k < 12 && near > r; k++)
            if (city.blockAt(x + r * Math.cos(k * Math.PI / 6), z + r * Math.sin(k * Math.PI / 6))) near = r;
        lift = city.CURB_H * (1 - near / 1.2);
        kerbRamp.set(key, lift);
      }
      return [x, Terrain.groundAt(x, z) + lift + offset, z];
    }
    // The bulb belongs on the flat north shelf. Its eastern tangent meets the mapped
    // end of the boulevard at (-333.4,-1559.2); the tower stands on higher ground to the south.
    const cx = -343, cz = -1556;
    function ellipse(phi, lane) {
      return paved(cx + Math.cos(phi) * (12 + lane), cz + Math.sin(phi) * (7.5 + lane), .095);
    }
    // Part of the loop lies inside the park block (kerb height) and part on the street: a quad across that kerb line
    // interpolated down through the block's lawn, which showed as brown patches on the road. On Full such a quad is
    // split, only where it crosses, down to ~0.2 m pieces; the phone world keeps the plain quads.
    const parkAt = (phi, lane) => !!city.blockAt(cx + Math.cos(phi) * (12 + lane), cz + Math.sin(phi) * (7.5 + lane));
    const fine = city.worldTier !== 'light';
    function laneQuad(mat, a, r0, b, r1, depth = 0) {
      if (fine && depth < 3) {
        const k = [parkAt(a, r0), parkAt(a, r1), parkAt(b, r1), parkAt(b, r0)];
        if (k.some(Boolean) && !k.every(Boolean)) {
          const m = (a + b) / 2, r = (r0 + r1) / 2;
          for (const [p, q, s, t] of [[a, r0, m, r], [m, r0, b, r], [a, r, m, r1], [m, r, b, r1]]) laneQuad(mat, p, q, s, t, depth + 1);
          return;
        }
      }
      quad(mat, ellipse(a, r0), ellipse(a, r1), ellipse(b, r1), ellipse(b, r0));
    }
    for (let i = 0; i < 64; i++) {
      for (let j = 0; j < 4; j++) {
        const a = i * Math.PI / 32, b = (i + 1) * Math.PI / 32, r = -3.4 + j * 1.7;
        laneQuad(mats.roofDark, a, r, b, r + 1.7);
      }
    }
    // Four short parking stalls occupy the south tangent apron, joined to the carriageway.
    for (let j=0;j<16;j++) {
      const a=.64+j*.33, b=a+.33, gap=.009;
      laneQuad(mats.stoneLight,a,3.4,a+gap,6.65);
      laneQuad(mats.roofDark,a+gap,3.4,b,6.65);
    }
    for (let x = -353; x < -333; x++) {
      for (let z = -1549; z < -1541; z++) {
        const gap = (x + 353) % 5 === 0 ? .11 : 0;
        const surface = (x, z) => paved(x, z, .125);
        if (gap) quad(mats.stoneLight, surface(x, z), surface(x + gap, z), surface(x + gap, z + 1), surface(x, z + 1));
        quad(mats.roofDark, surface(x + gap, z), surface(x + 1, z), surface(x + 1, z + 1), surface(x + gap, z + 1));
      }
    }
    // Present-day memorial island: the 2020 removal left the capped plinth.
    const base = ground(cx, cz);
    P.box(mats.stoneLight, cx, base - .2, cz, 2.3, .52, 2.3);
    P.box(mats.concrete, cx, base + .32, cz, 1.62, 2.04, 1.62);
    P.box(mats.stoneLight, cx, base + 2.36, cz, 1.88, .23, 1.88);
    for(let i=0;i<20;i++) {
      const a=i*Math.PI/10,x=cx+2.6*Math.cos(a),z=cz+2.6*Math.sin(a);
      P.add(mats.copperGreen,new THREE.IcosahedronGeometry(.51,0),P.at(x,ground(x,z)+.22,z,a,1,.68,1),null,false);
    }
    // North-facing overlook wall; continuous coping and a clear path round both ends.
    for (let i = 0; i < 14; i++) {
      const a = ellipse(Math.PI * (1.12 + i * .052), 7.1), b = ellipse(Math.PI * (1.12 + (i + 1) * .052), 7.1);
      const lift = (p, t) => [p[0], p[1] + t, p[2]];
      P.beam(mats.concrete, lift(a, .3), lift(b, .3), .87, .5);
      P.beam(mats.stoneLight, lift(a, .76), lift(b, .76), .12, .58);
    }
    // Station heights follow the DEM at both edges. Each tread and riser shares its nosing,
    // and is divided when needed so climbing a public stair stays within the 15 cm kerb rule.
    function steps(ax, az, bx, bz, width) {
      const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz), nx = -dz / len, nz = dx / len;
      const edges = (t) => {
        const lift = .045 + .195 * Math.min(1, t * len / 2, (1 - t) * len / 2);
        return [-1, 1].map((s) => on(ax + t * dx + s * nx * width / 2, az + t * dz + s * nz * width / 2, lift));
      };
      function tread(t, q) {
        const a = edges(t), b = edges(q);
        if (Math.max(...b.map((p, i) => Math.abs(p[1] - a[i][1]))) > .145 && q - t > .0002) {
          const m = (t + q) / 2;
          tread(t, m);
          tread(m, q);
          return;
        }
        const end = b.map((p, i) => [p[0], a[i][1], p[2]]);
        quad(mats.stoneWarm, a[0], a[1], end[1], end[0]);
        quad(mats.concrete, end[0], end[1], b[1], b[0]);
      }
      const count = Math.ceil(len / .57);
      for (let i = 0; i < count; i++) tread(i / count, (i + 1) / count);
    }
    steps(-330, -1548, -332, -1529, 3.2); // north terrace, from the Greenwich/Boulevard meeting
    // Leave the southern slope at its mapped grade. The Filbert garden flights
    // are further downhill; the old straight concrete flight here was invented.
    // Groves flank the approaches; centres stay outside the mapped roadway and the open vista.
    const roads = [];
    const graph = city.GEO.roadGraph;
    for (const [a, b, n, width, , , inner] of graph.links) {
      const x = graph.nodes[2 * a], z = graph.nodes[2 * a + 1];
      if (Math.abs(x - cx) > 190 || Math.abs(z - cz) > 200) continue;
      const line = [x, z, ...inner, graph.nodes[2 * b], graph.nodes[2 * b + 1]];
      for (let j = 2; j < line.length; j += 2) {
        roads.push([line[j - 2], line[j - 1], line[j], line[j + 1], width / 2 + 4]);
      }
    }
    function clear(x, z) {
      return roads.every(([a, b, c, d, r]) => {
        const dx = c - a,
          dz = d - b,
          t = Math.max(0, Math.min(1, ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz || 1)));
        return Math.hypot(x - a - t * dx, z - b - t * dz) > r;
      });
    }
    const light = city.worldTier === 'light';
    const shrub = new THREE.IcosahedronGeometry(1, 1);
    const leaves = [0x34472f, 0x495539, 0x283c31].map(color => new THREE.MeshStandardNodeMaterial({color,roughness:.96}));
    // Swept sprays, in tiers along a bough. Unequal terminal fans break up
    // the silhouette and leave daylight between limbs instead of a solid ball.
    const fans = [];
    for (let tier=0;tier<4;tier++) for (let limb=0;limb<9;limb++) {
      const az=limb*2.4+tier*.91, dx=Math.cos(az), dz=Math.sin(az);
      const r=(1-tier*.16)*(.74+.22*Math.sin(limb*73+tier)), y=tier*.27;
      fans.push(0,y,0, r*dx-dz*.28,y-.12,r*dz+dx*.28,
        r*1.38*dx,y+.12*Math.sin(az),r*1.38*dz,
        0,y,0,r*1.38*dx,y+.12*Math.sin(az),r*1.38*dz,
        r*dx+dz*.23,y+.16,r*dz-dx*.23);
    }
    const sprays=new THREE.BufferGeometry();
    sprays.setAttribute('position',new THREE.Float32BufferAttribute(fans,3));
    sprays.computeVertexNormals();
    const needles=new THREE.MeshStandardNodeMaterial({color:0x344d39,side:THREE.DoubleSide,roughness:.98});
    const fern = [];
    for (let i=0;i<7;i++) {
      const angle=i*2.4, x=Math.cos(angle),z=Math.sin(angle);
      for (let k=1;k<=5;k++) {
        const r=k/6, h=Math.sin(r*Math.PI*.87)*.75;
        const width=.22*(1-r*.8);
        fern.push(r*x,h,r*z,(r+.24)*x,h-.09,(r+.24)*z,
          (r+.1)*x-z*width,h-.06,(r+.1)*z+x*width,
          r*x,h,r*z,(r+.1)*x+z*width,h-.06,(r+.1)*z-x*width,
          (r+.24)*x,h-.09,(r+.24)*z);
      }
    }
    const fronds = new THREE.BufferGeometry();
    fronds.setAttribute('position',new THREE.Float32BufferAttribute(fern,3));
    fronds.computeVertexNormals();
    const fernMat = new THREE.MeshStandardNodeMaterial({color:0x576b3b,side:THREE.DoubleSide,roughness:.97});
    // Low groundcover can grow on the steep verge without putting a trunk
    // into the boulevard or onto its linked paths.
    for(let j=0;j<(light?150:270);j++) {
      const x=-345+(j*23.71%54),z=-1486+(j*17.33%35);
      if (city.blockAt(x,z)?.parkName !== 'Telegraph Hill - Pioneer Park') continue;
      const s=.7+(j%7)*.12;
      const normal=Terrain.normalAt(x,z,{});
      const tilt=Math.acos(Math.min(1,normal.y));
      // Flattened ivy follows the bank even on its steep outer face.
      P.add(leaves[j%3],fronds,P.at(x,ground(x,z)+.09,z,Math.atan2(normal.x,normal.z),s*1.8,.36,s*1.4,tilt),null,false);
      P.add(fernMat,fronds,P.at(x,ground(x,z)+.08,z,j*1.9,s,s,s),null,false);
    }
    for (let i = 0; i < 245; i++) {
      const a = i * 2.39996, r = 17 + (i * 19 % 67), x = -332 + Math.cos(a) * r, z = -1516 + Math.sin(a) * r;
      const block = city.blockAt(x,z);
      if (city.BLOCKS && block?.parkName !== 'Telegraph Hill - Pioneer Park') continue;
      if (!clear(x, z) || z < -1536 && x > -365 && x < -314 || Math.abs(x + 331)<4 && z < -1526 || light && i % 3 === 1) {
        continue;
      }
      const palm = i % 4 === 0;
      const scale = 1.16 + (i * 13 % 47) / 100;
      city.landmarkTreeSites.push({
        x,
        z,
        y: ground(x, z),
        species: palm ? 4 : 5,
        scale,
        yaw: a,
        tier: 1,
      });
      // Broad overlapping wind-pruned crown lobes give the pine silhouettes
      // continuous coverage behind the shared tree field's fine needle cards.
      if (!palm) for (let j=0;j<10;j++) {
        const az=a+j*2.4, radius=(2.5-.18*j)*scale;
        P.add(needles,sprays,P.at(x+Math.cos(az)*radius*.61,
          ground(x,z)+(3.8+j*.75)*scale,z+Math.sin(az)*radius*.61,az,
          radius*1.24,1.9*scale,radius*.97),null,false);
      }
      for (let j=0; j<(light?2:4); j++) {
        const b=a+j*2.1, sx=x+Math.cos(b)*2.7, sz=z+Math.sin(b)*2.7;
        if (!clear(sx,sz)) continue;
        P.add(leaves[(i+j)%3],shrub,P.at(sx,ground(sx,sz)+.49,sz,b,1.7,.94,1.23),null,false);
      }
    }
    kerbRamp.clear();
    for (const [mat, pos] of verts) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.computeVertexNormals();
      P.add(mat, geo);
    }
    return { name: 'Pioneer Park', slug: 'pioneer-park', ...P.build(group, 'Pioneer Park') };
  };
})();
