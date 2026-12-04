// Grant at Bush. Locations are in the committed core frame; dimensions estimated from photos 089–091.
(function () {
  const city = window.NYC;
  const pierAxes = [-4.46, -3.17, 3.78, 5.67];
  const gateYaw = Math.atan2(14.8,103.5);
  const gc = Math.cos(gateYaw), gs = Math.sin(gateYaw);
  // Sidewalk tracks sample 0.8 m boxes every 1.5 m. Extend the pier along
  // the street by half a sample so no track can step over a narrow base.
  city.grantWalkClear = (minX,maxX,minZ,maxZ) => {
    if (maxX < -318 || minX > -302 || maxZ < -222 || minZ > -214) return true;
    const dx=(minX+maxX)/2+310.7, dz=(minZ+maxZ)/2+218.3;
    const hx=(maxX-minX)/2,hz=(maxZ-minZ)/2;
    if (Math.abs(dx*gs+dz*gc) > .38+.75+hx*gs+hz*gc) return true;
    const u=dx*gc-dz*gs, extent=hx*gc+hz*gs;
    return pierAxes.every((axis, i) => {
      const halfWidth = i === 0 || i === 3 ? .22 : .32;
      return Math.abs(u - axis) > extent + halfWidth;
    });
  };
  // Facade seats baked from buildings-core mass faces: west x/z/tangent yaw, then east.
  // Seats have 4.4 m of exposed wall at bracket, wire and balcony height.
  const spans = [
    [-316.863, -226.288, 0.157042, -307.0176, -235.0824, 0.162869],
    [-323.6018, -260.1724, 0.155773, -313.0603, -273.5582, 0.159447],
    [-327.1566, -282.9043, 0.154071, -316.3236, -291.8417, 0.15986],
    [-333.806, -321.4148, 0.15845, -321.4803, -324.8036, 0.160311],
    [-341.0929, -372.9675, 0.156839, -328.7271, -378.3269, 0.163603],
    [-350.4633, -435.2332, 0.147366, -336.8582, -444.8734, 0.154927],
    [-357.0963, -470.8228, 0.150537, -347.2598, -480.3934, 0.156082],
    [-359.3317, -492.5088, 0.153028, -348.8872, -501.1198, 0.159931],
    [-368.4199, -539.3238, 0.156808, -355.8062, -548.5408, 0.161606],
    [-373.0161, -585.4886, 0.163747, -364.7817, -593.6795, 0.158879],
    [-383.918, -635.0882, 0.153325, -371.8572, -646.9026, 0.157711],
    [-389.1877, -667.2824, 0.157607, -377.7942, -676.0255, 0.157441],
    [-393.2609, -694.1746, 0.166055, -380.1333, -697.6648, 0.161922],
    [-399.1042, -732.7342, 0.163457, -387.1781, -741.6496, 0.157884],
    [-404.3758, -764.9456, 0.145019, -393.2379, -773.7494, 0.159906],
    [-407.0403, -780.0793, 0.160217, -394.5185, -781.6897, 0.159906],
  ];
  city.buildChinatown = function (group, mats) {
    const { THREE, Terrain, TSL } = city;
    const P = city.createLandmarkParts({ batchSite: true });
    const light = city.worldTier === 'light';
    const tile = new THREE.MeshStandardNodeMaterial({ color: 0x24584b, roughness: .43, side: THREE.DoubleSide });
    const paper = new THREE.MeshStandardNodeMaterial({ color: 0xcd352e, roughness: .8 });
    const ball = new THREE.SphereGeometry(1, light ? 8 : 12, 6);
    const box = new THREE.BoxGeometry();
    const yaw = Math.atan2(14.8, 103.5), cs = Math.cos(yaw), sn = Math.sin(yaw);
    const origin = city.GEO.landmarks['Dragon Gate'];
    const base = Terrain.groundAt(origin.x, origin.z);
    // Baked fixture washes evaluated in world space: grazing light on the piers,
    // a softer reflected fill under the eaves. No new dynamic city lights.
    const night = TSL.smoothstep(.48, 1.15, city.cityUniforms.uInteriorGlow);
    const facing = TSL.normalWorld.z.mul(.25).add(.75);
    const height = TSL.positionWorld.y.sub(base);
    const wash = TSL.smoothstep(.3, 6.3, height).oneMinus().mul(.55).add(.29);
    function litFinish(source, color, strength) {
      const material = source.clone();
      material.emissiveNode = TSL.color(color).mul(night).mul(strength).mul(facing);
      return material;
    }
    mats = Object.assign(Object.create(mats), {
      concrete: litFinish(mats.concrete, 0xffcf86, wash),
      stoneWarm: litFinish(mats.stoneWarm, 0xffdbac, wash),
      stoneLight: litFinish(mats.stoneLight, 0xffe7c1, wash),
      copperGreen: litFinish(mats.copperGreen, 0x83b59d, .48),
      redTile: litFinish(mats.redTile, 0xff6e37, .43),
      roofDark: litFinish(mats.roofDark, 0xe0904c, .48),
      gold: litFinish(mats.gold, 0xffc261, .9),
    });
    tile.emissiveNode = TSL.color(0x619789).mul(night).mul(.64);
    const columnTile = litFinish(tile,0x779b7d,.57);
    // Silk brightens towards the centre; darker horizontal hoops stay visible.
    const latitude = TSL.uv().y;
    const ribs = latitude.mul(38).cos().mul(.12).add(.88);
    const centre = latitude.sub(.5).abs().mul(1.9).oneMinus().max(0);
    paper.emissiveNode = TSL.mix(TSL.color(0xab1722), TSL.color(0xff6e35), centre)
      .mul(ribs).mul(night).mul(1.55);
    // Light thrown by a strand onto the asphalt and sidewalk. Sample the
    // existing street at sub-kerb intervals across the discontinuity; the
    // transparent, depth-tested wash leaves road paint and paving visible.
    const spill = light ? null : new THREE.MeshBasicNodeMaterial({
      transparent:true, depthWrite:false, blending:THREE.AdditiveBlending, side:THREE.DoubleSide
    });
    if (spill) {
      spill.userData.noShadow = true;
      const distance = TSL.uv().sub(.5).mul(2).length();
      spill.colorNode = TSL.color(0xf2a976).mul(night);
      spill.opacityNode = TSL.smoothstep(.05,1,distance).oneMinus().mul(.19);
      city.lampPools?.setLanternMaterial(spill);
    }
    // The wash lies on two receivers: the asphalt and the kerb-top paving. One sheet that jumped between them
    // bridged the kerb with steep triangles that the paving cut into shards (dark wedges at dusk and night). Each
    // cell now takes one receiver; a cell the kerb line crosses is split into 4 x 4 pieces, and each piece is cut
    // along the kerb line (its crossings found by bisection) into an asphalt part and a paving part. UVs stay one
    // continuous ellipse across the pieces.
    function lanternPool(x,z,width,length) {
      if (!spill) return;
      const N = 12, S = 4, pos = [], uv = [], idx = [];
      const kerbAt = (gx, gy) => {
        const u=gx*width, v=gy*length;
        return city.blockAt(x+cs*u+sn*v, z-sn*u+cs*v) ? 1 : 0;
      };
      // Heights inside a split cell come from its four corners (bilinear), so the split pieces meet the
      // neighbouring whole cells' edges exactly (no T-junction cracks).
      const ground = (gx, gy) => { const u=gx*width, v=gy*length; return Terrain.groundAt(x+cs*u+sn*v, z-sn*u+cs*v); };
      let cell = null;
      const polygon = (ring, kerb) => {
        if (ring.length < 3) return;
        const base = pos.length / 3;
        for (const [gx, gy] of ring) {
          const u=gx*width, v=gy*length, px=x+cs*u+sn*v, pz=z-sn*u+cs*v;
          let y;
          if (cell) {
            const a = (gx - cell[0]) / cell[2], b = (gy - cell[1]) / cell[2], h = cell[3];
            y = (h[0] * (1 - a) + h[1] * a) * (1 - b) + (h[3] * (1 - a) + h[2] * a) * b;
          } else y = Terrain.groundAt(px,pz);
          pos.push(px, y + (kerb ? city.CURB_H : 0) + .046, pz);
          uv.push(gx + .5, gy + .5);
        }
        for (let k = 1; k + 1 < ring.length; k++) idx.push(base, base + k, base + k + 1);
      };
      // Square in ring order; corners on both sides of the line give two crossings (one cut). Four crossings
      // (a saddle) are rare at these sizes: that piece takes the asphalt.
      const square = (gx0, gy0, d, kinds) => {
        const ring = [[gx0, gy0], [gx0 + d, gy0], [gx0 + d, gy0 + d], [gx0, gy0 + d]];
        const sides = [[], []];
        let crossings = 0;
        for (let k = 0; k < 4; k++) {
          const a = ring[k], b = ring[(k + 1) % 4], ka = kinds[k], kb = kinds[(k + 1) % 4];
          sides[ka].push(a);
          if (ka === kb) continue;
          let lo = 0, hi = 1;
          for (let it = 0; it < 10; it++) {
            const m = (lo + hi) / 2;
            if (kerbAt(a[0] + (b[0] - a[0]) * m, a[1] + (b[1] - a[1]) * m) === ka) lo = m; else hi = m;
          }
          const t = (lo + hi) / 2, c = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
          sides[0].push(c); sides[1].push(c); crossings++;
        }
        if (crossings > 2) { polygon(ring, 0); return; }
        polygon(sides[0], 0); polygon(sides[1], 1);
      };
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const gx0 = -.5 + i / N, gy0 = -.5 + j / N, d = 1 / N;
        const kinds = [kerbAt(gx0, gy0), kerbAt(gx0 + d, gy0), kerbAt(gx0 + d, gy0 + d), kerbAt(gx0, gy0 + d)];
        cell = null;
        if (kinds.every(k => k === kinds[0])) { polygon([[gx0, gy0], [gx0 + d, gy0], [gx0 + d, gy0 + d], [gx0, gy0 + d]], kinds[0]); continue; }
        cell = [gx0, gy0, d, [ground(gx0, gy0), ground(gx0 + d, gy0), ground(gx0 + d, gy0 + d), ground(gx0, gy0 + d)]];
        const e = d / S;
        for (let b = 0; b < S; b++) for (let a = 0; a < S; a++) {
          const sx = gx0 + a * e, sy = gy0 + b * e;
          square(sx, sy, e, [kerbAt(sx, sy), kerbAt(sx + e, sy), kerbAt(sx + e, sy + e), kerbAt(sx, sy + e)]);
        }
      }
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geom.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).fill(0).map((_, k) => k % 3 === 1 ? 1 : 0), 3));
      geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geom.setIndex(idx);
      P.add(spill,geom,null,null,false);
    }
    lanternPool(origin.x,origin.z,13,18);
    const pt = (u, y, v) => [origin.x + cs * u + sn * v, base + y, origin.z - sn * u + cs * v];
    function slab(mat, u, y, v, w, h, d) {
      P.box(mat, ...pt(u, y, v), w, h, d, yaw);
    }
    function oval(mat, p, w, h, d, solid = false) {
      P.add(mat, ball, P.at(...p, yaw, w, h, d), null, solid ? { sides: { maxSlices: 5 } } : false);
    }
    function rod(mat, a, b, w) {
      P.beam(mat, a, b, w, w, false);
    }
    function relief(mat, u, y, v, w, h, d) {
      P.add(mat, box, P.at(...pt(u, y, v), yaw, w, h, d), null, false);
    }
    // Swept, concave half-roofs. Each successive course shortens toward the ridge;
    // the corners lift more strongly at the eaves. Raised rolls follow that same surface.
    function roof(u, y, width, depth, rise) {
      const pos = [];
      function at(t, k, side) {
        return pt(
          u + t * (width / 2 - .6 * k),
          y + rise * k * k + .55 * Math.pow(Math.abs(t), 5) * (1 - k),
          side * depth * (1 - k) / 2,
        );
      }
      for (const side of [-1, 1]) {
        for (let j = 0; j < 4; j++) {
          for (let i = 0; i < 16; i++) {
            const t = i / 8 - 1,
              k = j / 4,
              a = at(t, k, side),
              b = at(t + 1 / 8, k, side),
              c = at(t + 1 / 8, k + .25, side),
              d = at(t, k + .25, side);
            if (side === 1) pos.push(...a, ...b, ...c, ...a, ...c, ...d);
            else pos.push(...d, ...c, ...a, ...c, ...b, ...a);
          }
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.computeVertexNormals();
      P.add(tile, geo, null, null, false);
      const rolls = Math.ceil(width / (light ? .45 : .23));
      for (const side of [-1, 1]) {
        for (let i = 0; i <= rolls; i++) {
          for (let j = 0; j < 3; j++) {
            rod(mats.copperGreen, at(i * 2 / rolls - 1, j / 3, side), at(i * 2 / rolls - 1, (j + 1) / 3, side), .075);
          }
        }
      }
      relief(tile, u, y + rise + .08, 0, width - 1.05, .16, .22);
      // Ridge beasts: raised tails, arched necks and open muzzles, facing the centre pearl.
      for (const side of [-1, 1]) {
        const xx = u + side * (width * .5 - .75), yy = y + rise;
        const path = [[.22, .34], [-.04, .1], [-.28, .29], [-.47, .53], [-.66, .52]];
        for (let j = 1; j < path.length; j++) {
          rod(
            mats.copperGreen,
            pt(xx + side * path[j - 1][0], yy + path[j - 1][1], 0),
            pt(xx + side * path[j][0], yy + path[j][1], 0),
            .14,
          );
        }
      }
    }
    for (const x of pierAxes) {
      const [px, , pz] = pt(x, 0, 0),
        low = Terrain.groundAt(px, pz) - base - .22,
        top = x === -3.17 || x === 3.78 ? 6.45 : 4.28;
      const outer = x === -4.46 || x === 5.67;
      slab(mats.concrete, x, low, 0, outer ? .44 : .64, .74, .76);
      slab(columnTile, x, low + .74, 0, outer ? .38 : .54, top - low - .74, .6);
      for(let y=low+.95;y<top-.24;y+=.45) {
        relief(mats.copperGreen,x,y,0,outer ? .392 : .552,.035,.612);
      }
      slab(mats.stoneLight, x, top - .24, 0, outer ? .58 : .88, .24, .86);
      if (outer) continue;
      slab(mats.concrete, x, low, .94, .9, .58, 1.13);
      oval(mats.stoneLight, pt(x, low + .95, .94), .36, .54, .41, true);
      oval(mats.stoneLight, pt(x, low + 1.4, 1.13), .35, .33, .31, true);
      oval(mats.stoneWarm, pt(x, low + 1.34, 1.38), .24, .15, .18, true);
      for (const side of [-1, 1]) oval(mats.stoneLight, pt(x + side * .23, low + 1.66, 1.09), .11, .12, .09, true);
    }
    for (
      const [x, w, y, h, d] of [[.305, 8.55, 6.65, 1.55, 3.25], [-3.815, 1.94, 4.5, .85, 2.2], [
        4.725,
        2.40,
        4.5,
        .85,
        2.35,
      ]]
    ) {
      slab(mats.stoneWarm, x, y - .68, 0, w - .7, .56, .56);
      relief(tile, x, y - .25, 0, w - .55, .24, d * .74);
      for (let j = 1; j <= 7; j++) relief(mats.redTile, x + (j / 8 - .5) * (w - .55), y - .46, 0, .22, .3, d * .58);
      roof(x, y, w, d, h);
    }
    function lettering(text, background, ink, vertical = false) {
      const cv = document.createElement('canvas');
      cv.width = vertical ? 64 : 256;
      cv.height = vertical ? 256 : 64;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 3;
      ctx.strokeRect(3, 3, cv.width - 6, cv.height - 6);
      ctx.fillStyle = ink;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 45px serif';
      if (vertical) [...text].forEach((c, i) => ctx.fillText(c, 32, (i + .5) * 256 / text.length));
      else ctx.fillText(text, 128, 33, 224);
      const map = new THREE.CanvasTexture(cv);
      map.colorSpace = THREE.SRGBColorSpace;
      const material = new THREE.MeshStandardNodeMaterial({ map, roughness: .76, side: THREE.DoubleSide });
      material.emissiveNode = TSL.texture(map).rgb.mul(night).mul(vertical ? 1.7 : .85);
      return material;
    }
    const plaque = lettering('天下為公', '#15375e', '#f3d379');
    for (const side of [-1, 1]) {
      relief(mats.roofDark,0,6.22,side*.275,2.76,.68,.068);
      P.add(
        plaque,
        new THREE.PlaneGeometry(2.7, .62),
        P.at(...pt(0, 6.22, side * .31), yaw + (side < 0 ? Math.PI : 0)),
        null,
        false,
      );
    }
    const signs = ['TEA', 'HERBS', 'BAKE', '麵食'].map((t, i) =>
      lettering(t, ['#77332c', '#14544b', '#a34a27', '#35495a'][i], '#ffe3ae', true)
    );
    let totals = P.build(group, 'Dragon Gate');
    spans.forEach(([ax, az, westYaw, bx, bz, eastYaw], i) => {
      const ay = Terrain.groundAt(ax, az) + 7.6, by = Terrain.groundAt(bx, bz) + 7.6;
      const hang = (t) => [ax + (bx - ax) * t, ay + (by - ay) * t - 3 * t * (1 - t), az + (bz - az) * t];
      const count = light ? 3 : 5;
      lanternPool((ax+bx)/2,(az+bz)/2,Math.hypot(bx-ax,bz-az)+3,22);
      for (let j = 0; j <= count; j++) {
        rod(mats.roofDark, hang(j / (count + 1)), hang((j + 1) / (count + 1)), .035);
        if (!j) continue;
        const [x, y, z] = hang(j / (count + 1));
        rod(mats.roofDark,[x,y,z],[x,y-.16,z],.045);
        oval(paper, [x, y - .42, z], .34, .36, .34);
        P.add(mats.gold, box, P.at(x, y - .12, z, 0, .19, .13, .19), null, false);
        P.add(mats.redTile, box, P.at(x, y - .72, z, 0, .06, .19, .06), null, false);
      }
      const side = i % 2 === 0 ? 1 : -1, x = side === 1 ? ax : bx, z = side === 1 ? az : bz, y = side === 1 ? ay : by;
      const wallYaw = side === 1 ? westYaw : eastYaw;
      const wc = Math.cos(wallYaw), ws = Math.sin(wallYaw);
      const mount = (out, along, h) => [x+wc*side*out+ws*along,y-3.7+h,z-ws*side*out+wc*along];
      const signTop = mount(.94,0,3.47);
      rod(mats.roofDark,mount(0,0,3.47),mount(1.45,0,3.47),.09);
      P.add(signs[i%4],new THREE.PlaneGeometry(.94,2.65),
        P.at(signTop[0],signTop[1]-1.325,signTop[2],wallYaw),null,false);
      const awning = i % 2 ? tile : mats.redTile;
      P.add(mats.roofDark,box,P.at(...mount(.012,0,0),wallYaw,.23,.28,3.86),null,false);
      P.add(awning,box,P.at(...mount(.61,0,-.21),wallYaw,1.64,.10,3.8,0,-side*.32),null,false);
      P.add(awning,box,P.at(...mount(1.37,0,-.55),wallYaw,.085,.25,3.8),null,false);
      for (const end of [-1.58,1.58]) {
        rod(mats.steelGrey,mount(0,end,-.97),mount(1.34,end,-.51),.10);
        rod(mats.steelGrey,mount(0,end,-.10),mount(1.34,end,-.51),.08);
      }
      if (i % 3 === 1) {
        // A stepped jade standard and paired upswept arms. The shaft owns its drawn footprint.
        const px = x + side * 1.15, py = Terrain.groundAt(px, z);
        P.cyl(tile, px, py - .18, z, .17, .13, .69, 8);
        P.cyl(tile, px, py + .51, z, .095, .075, 3.8, 8);
        for (const end of [-1, 1]) {
          rod(tile, [px, py + 3.85, z], [px, py + 4.39, z + end * .44], .1);
          rod(tile, [px, py + 4.39, z + end * .44], [px, py + 4.48, z + end * .68], .1);
          oval(mats.lamp, [px, py + 4.25, z + end * .61], .13, .19, .13);
        }
      }
      if (!light && i % 4 === 1) {
        P.add(tile, box, P.at(...mount(.56,0,4.8),wallYaw,1.38,.23,4.2),null,false);
        for (const end of [-1,1]) rod(mats.redTile,mount(.94,end*1.8,4.82),mount(.94,end*1.8,5.90),.12);
        rod(mats.redTile,mount(.94,-1.84,5.88),mount(.94,1.84,5.88),.13);
      }
      if (i % 4 === 3 || i === spans.length - 1) {
        const st = P.build(group, 'Grant Avenue lanterns and fronts', { drawDistance: light ? 430 : 680 });
        totals.tris += st.tris;
        totals.draws += st.draws;
      }
    });
    return { name: 'Dragon Gate and Grant Avenue', slug: 'dragon-gate', ...totals };
  };
})();
