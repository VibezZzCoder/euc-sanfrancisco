// Dewey Monument court. Axis and pavilion locations follow the six mapped structures inside the plaza.
(function () {
  const city = window.NYC;
  // The immutable buildings-core table calls even the monument an office. The six footprints
  // below are replaced together, before mass batching, facade creation or collider registration.
  city.unionSquareBuildings = new Set([1810, 1910, 1932, 5376, 14618, 15651]);
  city.buildUnionSquare = function (group, mats) {
    const { THREE, Terrain } = city, P = city.createLandmarkParts({ batchSite: true });
    const cx = -479.27, cz = 86.66, yaw = Math.atan2(19.8, 124.1), cs = Math.cos(yaw), sn = Math.sin(yaw);
    const point = (u, v) => [cx + cs * u + sn * v, cz - sn * u + cs * v];
    const deck = (v) => 24.92 - v * .043;
    const ground = (u, v) => Terrain.groundAt(...point(u, v)) + .175;
    // Four trapezoids join the sloped central court to the mapped sidewalk. Shared corners
    // on the diagonals; return to ramped faces at each end of a flight. No new ground grade outside the plaza.
    const faces = [[], [], [], []];
    // Four staggered courses per tile. Mortar is part of the albedo (mipmapped like
    // the stone), so joints don't fight the grade mesh or shimmer at distance.
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#595550';
    ctx.fillRect(0, 0, 256, 256);
    const stone = ['#9b958b', '#969086', '#a19a90', '#928b81', '#979187'];
    for (let row = 0; row < 4; row++) {
      for (let col = -1; col < 4; col++) {
        const x = col * 96 + (row % 2) * 48;
        ctx.fillStyle = stone[(row * 3 + col + 5) % stone.length];
        ctx.fillRect(x + 1, row * 64 + 1, 94, 62);
      }
    }
    const pavingMap = new THREE.CanvasTexture(canvas);
    pavingMap.wrapS = pavingMap.wrapT = THREE.RepeatWrapping;
    pavingMap.colorSpace = THREE.SRGBColorSpace;
    const paving = [0xb8afa5, 0x6b625a, 0x807468, 0xbcb5a7].map(color =>
      new THREE.MeshStandardNodeMaterial({color, map: pavingMap, roughness: .92}));
    const {TSL} = city;
    const offset=TSL.positionWorld.xz.sub(TSL.vec2(cx,cz));
    // The central monument retains its wash; the four standards use the shared ground decals.
    const pools=TSL.smoothstep(0,13,offset.length()).oneMinus().mul(.45).add(.08);
    // Daylight shade fill as the sidewalk's (tsl-materials.js createSidewalkMaterial): golden hour and midday only
    // (uStreetSky.x is 1 at twilight and midnight); shaded paving read navy beside the grey shaded road and sidewalk.
    const shadeDay=TSL.float(1).sub(city.cityUniforms.uStreetSky.x);
    for(const mat of paving){
      const albedo=TSL.texture(pavingMap).rgb.mul(TSL.color(mat.color.getHex()));
      mat.colorNode=albedo.mul(TSL.float(1).sub(shadeDay.mul(.14)));
      mat.emissiveNode=TSL.texture(pavingMap).rgb.mul(TSL.color(0xffd4a2))
        .mul(pools).mul(TSL.smoothstep(.48,1.32,city.cityUniforms.uInteriorGlow))
        .add(albedo.mul(TSL.color(0xc8c6c2)).mul(shadeDay.mul(.55)));
    }
    mats=Object.assign(Object.create(mats),{
      stoneWarm:city.landmarkWash(mats.stoneWarm.clone(),0xffe0bd,.55,deck(0),30),
      stoneLight:city.landmarkWash(mats.stoneLight.clone(),0xffdaba,.42,deck(0),30)
    });
    function vertex(u, v, h) {
      const [x, z] = point(u, v);
      return [x, h, z];
    }
    function quad(id, a, b, c, d) {
      const normalY = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
      if (normalY < 0) faces[id].push(...d, ...c, ...b, ...d, ...b, ...a);
      else faces[id].push(...a, ...b, ...c, ...a, ...c, ...d);
    }
    const sides = [[[-57, -37], [57, -37], [-39, -19], [39, -19]], [[57, -37], [57, 37], [39, -19], [39, 19]], [
      [57, 37],
      [-57, 37],
      [39, 19],
      [-39, 19],
    ], [[-57, 37], [-57, -37], [-39, 19], [-39, -19]]];
    sides.forEach(([a, b, c, d], side) => {
      const strips = 42, steps = 44, stair = side % 2 === 0;
      function at(s, r, h) {
        const mix = (a, b, t) => a + (b - a) * t;
        const ou = mix(a[0], b[0], s), ov = mix(a[1], b[1], s), iu = mix(c[0], d[0], s), iv = mix(c[1], d[1], s);
        const outer = ground(ou, ov), inner = deck(iv);
        const eased = Math.min(1, Math.min(s, 1 - s) * 7);
        const u = mix(ou, iu, r), v = mix(ov, iv, r);
        const fitted = mix(outer, inner, stair ? mix(r, h, eased) : r);
        // The lidar grid includes intermediate landings that rise above a straight interpolation.
        return vertex(u, v, Math.max(fitted, ground(u, v) + Math.min(r * 2, .11)));
      }
      for (let j = 0; j < (stair ? steps : 12); j++) {
        for (let i = 0; i < strips; i++) {
          const s = i / strips, t = (i + 1) / strips, r = j / (stair ? steps : 12), q = (j + 1) / (stair ? steps : 12);
          if (stair) {
            const edge = q - .12 / steps;
            quad(0, at(s, r, r), at(t, r, r), at(t, edge, r), at(s, edge, r));
            quad(3, at(s, edge, r), at(t, edge, r), at(t, q, r), at(s, q, r));
          } else quad(0, at(s, r, r), at(t, r, r), at(t, q, r), at(s, q, r));
          if (stair) quad(1, at(t, q, q), at(s, q, q), at(s, q, r), at(t, q, r));
        }
      }
    });
    // Large granite slabs with restrained alternating bands in the central court, all sharing edges.
    for (let i = -13; i < 13; i++) {
      for (let j = -5; j < 5; j++) {
        const u = i * 3, v = j * 3.8, p = (x, z) => vertex(x, z, deck(z));
        quad((i + 13) % 6 === 0 || j === 0 ? 2 : 0, p(u, v), p(u + 3, v), p(u + 3, v + 3.8), p(u, v + 3.8));
      }
    }
    faces.forEach((pos, i) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      const uv = [];
      for (let j = 0; j < pos.length; j += 3) {
        const x = pos[j] - cx, z = pos[j + 2] - cz;
        uv.push((cs*x - sn*z)/3.8, (sn*x + cs*z)/3.8);
      }
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.computeVertexNormals();
      P.add(paving[i], g);
    });
    const stand = point(10, 12);
    city.deweyCourtArrival = {
      x: stand[0],
      y: deck(12),
      z: stand[1],
      heading: Math.atan2(cx - stand[0], cz - stand[1]),
    };
    const height = deck(0);
    // Plinth → molded base → tapered shaft → acanthus capital → bronze Victory with wreath and trident.
    for (const [size, y, h] of [[5.6, 0, .25], [4.65, .25, .34], [3.8, .59, .39], [3.1, .98, 1.25], [3.45, 2.23, .3]]) {
      P.box(mats.stoneLight, cx, height + y, cz, size, h, size, yaw);
    }
    P.lathe(
      mats.stoneWarm,
      [[1.48, 0], [1.48, .29], [1.2, .45], [1.02, .84], [.76, 21.55], [.88, 21.72], [1.14, 22.12], [1.27, 22.28], [
        1.25,
        22.52,
      ]],
      cx,
      height + 2.53,
      cz,
      24,
    );
    P.cyl(mats.copperGreen, cx, height + 25, cz, .7, .61, .35, 16);
    P.lathe(mats.copperGreen, [[.49, 0], [.46, .57], [.29, 1.24], [.4, 1.68], [.24, 1.86], [.13, 1.89], [.13, 1.98]], cx, height + 25.35, cz, 10);
    P.add(mats.copperGreen, new THREE.SphereGeometry(.23, 10, 6), P.at(cx, height + 27.36, cz), null, false);
    const hand = (u, y, v) => vertex(u, v, height + y);
    P.beam(mats.copperGreen, hand(0, 27, 0), hand(.76, 27.64, 0), .19, .16, false);
    P.beam(mats.copperGreen, hand(0, 27, 0), hand(-.62, 26.86, .12), .19, .16, false);
    P.beam(mats.copperGreen, hand(-.67, 25.27, .12), hand(-.67, 28.12, .12), .065, .065, false);
    P.add(mats.copperGreen, new THREE.TorusGeometry(.25, .055, 5, 14), P.at(...hand(.82, 27.93, 0), yaw), null, false);
    for (const sign of [-1, 1]) {
      P.beam(mats.copperGreen, hand(-.67, 27.83, .12), hand(-.67 + sign * .15, 28.1, .12), .055, .055, false);
    }
    // Two low glazed pavilions on opposite terrace edges; their rear walls meet the rising terrain.
    const parasols = [0x963d35,0x24665a].map(color =>
      new THREE.MeshStandardNodeMaterial({color,roughness:.94,side:THREE.DoubleSide}));
    for (const side of [-1, 1]) {
      const [x, z] = point(side * 48, 0), y = ground(side * 48, 0) - 1.4;
      P.box(mats.concrete, x, y, z, 6.4, deck(0) - y + .15, 12, yaw);
      P.box(mats.glassDark, x, deck(0) + .15, z, 6.1, 2.65, 11.6, yaw);
      P.box(mats.stoneLight, x, deck(0) + 2.8, z, 7.7, .27, 13.1, yaw);
      for (const v of [-5.9, -2, 2, 5.9]) {
        for (const u of [-3.07, 3.07]) {
          const [xx, zz] = point(side * 48 + u, v);
          P.box(mats.steelGrey, xx, deck(0) + .15, zz, .12, 2.65, .14, yaw);
        }
      }
      // The low umbrellas, café tables and red/green canvas are legible from
      // across the plaza in photo 103. Leave the monument axis clear.
      const seats = side > 0 ? [-16,-10,-4,2,8,14] : [-12,-8,-5,0,4,8];
      for (const v of seats) {
        const westCluster = side < 0 && [-12,-5,4].includes(v);
        const tableU = westCluster ? -22 : side*29 - (side > 0 && v%4 === 2 ? 3.4 : 0);
        const [px,pz] = point(tableU,v), floor=deck(v);
        P.cyl(mats.steelGrey,px,floor-.06,pz,.24,.08,.8,10);
        P.cyl(mats.stoneWarm,px,floor+.74,pz,.82,.82,.085,12);
        P.cyl(mats.steelGrey,px,floor+.825,pz,.045,.045,2.235,8);
        const fabric=parasols[(v===0)===(side===1)?0:1];
        P.lathe(fabric,[[2.12,2.26],[2.12,2.45],[.35,2.91],[.045,3.04]],px,floor,pz,8);
        P.cyl(mats.steelGrey,px,floor+3.03,pz,.095,.06,.08,8);
        for (let k=0;k<8;k+=2) {
          const a=k*Math.PI/4, dx=Math.sin(a), dz=Math.cos(a);
          P.beam(mats.steelGrey,[px,floor+3.015,pz],
            [px+.35*dx,floor+2.89,pz+.35*dz],.038,.036,false);
          P.beam(mats.steelGrey,[px+.35*dx,floor+2.89,pz+.35*dz],
            [px+2.1*dx,floor+2.44,pz+2.1*dz],.038,.036,false);
        }
        for(const offset of [-1.28,1.28]) {
          const [sx,sz]=point(tableU+offset,v);
          P.cyl(mats.steelGrey,sx,floor-.04,sz,.09,.09,.49,6);
          P.cyl(mats.redTile,sx,floor+.45,sz,.33,.33,.085,10);
        }
      }
    }
    for (const u of [-33, 33]) {
      for (const v of [-15, 15]) {
        const [x, z] = point(u, v), y = deck(v);
        P.cyl(mats.concrete, x, y - .16, z, 2.05, 2.05, .46, 16);
        P.cyl(mats.dirt, x, y + .3, z, 1.79, 1.79, .07, 16);
        city.landmarkTreeSites.push({ x, y: y + .37, z, species: 4, scale: 1.25, yaw: u * .32, tier: 0 });
        for (const off of [-4, 4]) {
          const [bx, bz] = point(u + off, v);
          P.box(mats.concrete, bx, y - .09, bz, .96, .5, .47, yaw);
          P.box(mats.redTile, bx, y + .41, bz, 2.25, .095, .58, yaw);
        }
      }
    }
    // Separate planting beds frame the terraces, leaving generous gaps to the
    // central walks. Slab caps overhang the retaining walls on both sides.
    const myrtle = new THREE.MeshStandardNodeMaterial({color: 0x3c4e32, roughness: .94});
    const bush = new THREE.BoxGeometry(2,1.2,1.58,5,2,3);
    const foliage = bush.attributes.position;
    for (let i=0;i<foliage.count;i++) {
      const x=foliage.getX(i), y=foliage.getY(i), z=foliage.getZ(i);
      const jitter=.04*Math.sin(x*35+y*57+z*71);
      foliage.setXYZ(i,x+jitter,Math.min(.65,y)+jitter,z+jitter);
    }
    bush.computeVertexNormals();
    const heart = new THREE.Shape();
    heart.moveTo(0,0);
    heart.bezierCurveTo(-.21,.32,-1.16,.79,-1.04,1.48);
    heart.bezierCurveTo(-.94,2.06,-.29,2.1,0,1.63);
    heart.bezierCurveTo(.31,2.1,.93,2.06,1.04,1.48);
    heart.bezierCurveTo(1.16,.79,.21,.32,0,0);
    const sculpture=new THREE.ExtrudeGeometry(heart,{depth:.42,bevelThickness:.14,bevelSize:.12,bevelSegments:2,curveSegments:7});
    const enamel=new THREE.MeshStandardNodeMaterial({color:0xa73945,roughness:.42});
    for(const u of [-36,36])for(const v of [-12,12]){
      const [x,z]=point(u,v),y=deck(v);
      P.box(mats.concrete,x,y-.12,z,2.04,.69,1.15,yaw);
      P.add(enamel,sculpture,P.at(x,y+.57,z,yaw),null,{sides:{maxSlices:6}});
    }
    for (const v of [-17.7, 17.7]) for (const u of [-22, 23]) {
      const [x,z] = point(u,v), y = deck(v);
      P.box(paving[2], x,y-.14,z,12,.59,2.05,yaw);
      P.box(mats.concrete,x,y+.45,z,12.3,.14,2.28,yaw);
      P.box(mats.dirt,x,y+.59,z,11.74,.08,1.79,yaw);
      for (let j=0;j<7;j++) {
        const [bx,bz] = point(u-4.8+1.6*j,v);
        P.add(myrtle,bush,P.at(bx,y+.99,bz,yaw+j*Math.PI,.8,.6,.91),null,{sides:{maxSlices:2}});
      }
      for (const offset of [-3.8,.4,3.2]) {
        const [bx,bz]=point(u+offset,v);
        const crownHeight=offset<0 ? 1.64 : 1.25;
        P.add(myrtle,new THREE.IcosahedronGeometry(1,1),
          P.at(bx,y+.66+crownHeight*.49,bz,yaw+offset,.69,crownHeight*.58,.58),null,false);
      }
    }
    const [kx, kz] = point(-9, -17), ky = deck(-17);
    P.box(mats.steelGrey, kx, ky - .12, kz, 3.2, 2.65, 2.1, yaw);
    P.box(mats.glassDark, kx, ky + 1, kz + .97, 2.7, 1.18, .36, yaw);
    P.box(mats.roofDark, kx, ky + 2.53, kz, 3.7, .24, 2.6, yaw);
    for (const u of [-27, 27]) {
      for (const v of [-16, 16]) {
        const [x, z] = point(u, v), y = deck(v);
        P.cyl(mats.steelGrey, x, y - .1, z, .12, .07, 4.25, 8);
        city.lampPools?.add(x,y,z,4,0xffdbac,-.043*sn,-.043*cs);
        P.add(mats.lamp, new THREE.SphereGeometry(.25, 8, 6), P.at(x, y + 4.32, z), null, false);
      }
    }
    return { name: 'Union Square', slug: 'union-square', ...P.build(group, 'Union Square') };
  };
})();
