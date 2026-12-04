// The ceremonial front faces Taylor Street (geographic east). Photo 099; tier and tracery dimensions estimated.
(function () {
  const city = window.NYC;
  city.buildGraceFront = function (group, mats) {
    const { THREE, Terrain } = city, P = city.createLandmarkParts({ batchSite: true }), site = city.GEO.landmarks['Grace Cathedral'];
    const nx = .98745, nz = -.15792, tx = -nz, tz = nx, angle = Math.atan2(nx, nz);
    const X = -959.9, Z = -354.3, Y = 94.55;
    const limestone = new THREE.MeshStandardNodeMaterial({color:0xa19785,roughness:.91});
    const bronze = new THREE.MeshStandardNodeMaterial({color:0x67483a,roughness:.52,metalness:.46});
    const treads = new THREE.MeshStandardNodeMaterial({color:0x928a7d,roughness:.94});
    const risers = new THREE.MeshStandardNodeMaterial({color:0x615c54,roughness:.96});
    const wash=(mat,hue,strength)=>city.landmarkWash(mat,hue,strength,Y,48);
    city.facadeFinish(limestone,'Taylor');
    city.facadeFinish(bronze,'Taylor');
    wash(treads,0xcdb58c,.15);
    wash(risers,0xbb9d7a,.09);
    mats = Object.assign(Object.create(mats), {stoneWarm:mats.cathedralStone,stoneLight:limestone});
    function p(u, y, d) {
      return [X + tx * u + nx * d, Y + y, Z + tz * u + nz * d];
    }
    function block(mat, u, y, d, w, h, depth) {
      P.box(mat, ...p(u, y, d), w, h, depth, angle);
    }
    function bar(mat, a, b, size, depth = size) {
      P.beam(mat, p(...a), p(...b), depth, size, Math.min(a[1], b[1]) < 2.6);
    }
    // A lancet has vertical jambs and two intersecting circular arcs, not a round arch with a needle on top.
    function arch(u, y, d, w, h) {
      const spring = h - w * .86, path = [[-w / 2, 0], [-w / 2, spring]];
      for (let i = 1; i <= 8; i++) {
        const a = Math.PI - i * Math.PI / 24;
        path.push([w / 2 + w * Math.cos(a), spring + w * Math.sin(a)]);
      }
      for (let i = 1; i <= 8; i++) {
        const a = Math.PI / 3 - i * Math.PI / 24;
        path.push([-w / 2 + w * Math.cos(a), spring + w * Math.sin(a)]);
      }
      path.push([w / 2, 0]);
      return path.map(([x, dy]) => [u + x, y + dy, d]);
    }
    function outline(path, mat, thick) {
      for (let i = 1; i < path.length; i++) bar(mat, path[i - 1], path[i], thick);
    }
    function panel(path, mat) {
      const shape = new THREE.Shape(path.map(([u, y]) => new THREE.Vector2(-u, y)));
      shape.closePath();
      const g = new THREE.ShapeGeometry(shape);
      P.add(mat, g, P.at(...p(0, 0, path[0][2]), angle), null, false);
    }
    for (const [u, w, h, d] of [[0, 6.55, 10.8, .44], [-9.27, 3.28, 6.9, -1.52], [9.27, 3.28, 6.9, -1.52]]) {
      const path = arch(u, .02, d, w, h);
      panel(arch(u,.02,d+.05,w,h), mats.roofDark);
      // A solid pointed reveal: the bronze leaves are at the back of a deep
      // stone opening, not stuck on the face of the outermost arch.
      const jamb = arch(0,.02,0,w,h).map(([x,y])=>new THREE.Vector2(-x,y));
      const edge = w/2+.63;
      jamb.push(new THREE.Vector2(-edge,.02),new THREE.Vector2(-edge,h+.55),
        new THREE.Vector2(edge,h+.55),new THREE.Vector2(edge,.02));
      const surround = new THREE.ExtrudeGeometry(new THREE.Shape(jamb),{depth:1.58,bevelEnabled:false});
      const jambHeight = h - .86*w;
      const jambBodies = [-1,1].map(side => {
        const [x,y,z] = p(u+side*(w/2+.315),.02+jambHeight/2,d+.83);
        return {centre:{x,y,z},halfExtents:{x:.315,y:jambHeight/2,z:.79},rotationY:angle};
      });
      P.add(mats.stoneWarm,surround,P.at(...p(u,0,d+.04),angle),null,{bodies:jambBodies});
      for (let j = 0; j < 3; j++) {
        outline(arch(u, .02, d + 1.65 + j * .13, w + .36 * j, h + .28 * j), mats.stoneLight, .26);
      }
      const doorW = w * .65, doorH = h * .53;
      for (const sign of [-1, 1]) {
        block(bronze, u + sign * doorW / 4, .02, d + .11, doorW * .48, doorH, .12);
        for (let row = 0; row < 4; row++) {
          block(bronze, u + sign * doorW / 4, .29 + row * doorH * .23, d + .21, doorW * .35, doorH * .17, .09);
        }
      }
    }
    // Rose boss, radial mullions and twelve petal lights are backed by the same dark disc.
    const roseY = 15.65, roseD = .6, rad = 3.78;
    const disc = new THREE.CircleGeometry(rad, 48),
      roseGlass = new THREE.MeshStandardNodeMaterial({ color: 0x273e59, roughness: .47, side: THREE.DoubleSide });
    P.add(roseGlass, disc, P.at(...p(0, roseY, roseD), angle), null, false);
    // Coloured glass sits behind the projecting stone mullions.
    wash(roseGlass,0x6279c3,1.1);
    const panes=[0xcc6341,0x428aa3,0xc6a651].map(hue=>
      wash(new THREE.MeshStandardNodeMaterial({color:hue,roughness:.58}),hue,1.35));
    for(let i=0;i<12;i++) {
      const a=i*Math.PI/6;
      P.add(panes[i%3],new THREE.CircleGeometry(.37,12),
        P.at(...p(2.89*Math.cos(a),roseY+2.89*Math.sin(a),roseD+.001),angle),null,false);
    }
    for (const r of [.55, 1.36, rad - .18, rad + .12]) {
      P.add(
        mats.stoneLight,
        new THREE.TorusGeometry(r, r > 3 ? .19 : .115, 6, 36),
        P.at(...p(0, roseY, roseD + .095), angle),
        null,
        false,
      );
    }
    // The glazing is behind a splayed archivolt. The two rims are joined by
    // a sloping stone annulus so the recess remains visible from the steps.
    P.add(limestone,new THREE.CylinderGeometry(rad+.55,rad+.14,.7,48,1,true),
      P.at(...p(0,roseY,roseD+.39),angle,1,1,1,Math.PI/2),null,false);
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6, c = Math.cos(a), s = Math.sin(a);
      bar(mats.stoneLight, [c * 1.35, roseY + s * 1.35, roseD + .15], [c * 3.55, roseY + s * 3.55, roseD + .15], .125);
      P.add(
        mats.stoneLight,
        new THREE.TorusGeometry(.42, .08, 5, 12),
        P.at(...p(c * 2.89, roseY + s * 2.89, roseD + .15), angle),
        null,
        false,
      );
    }
    for (const t of site.parts.filter((q) => q.h === 53)) {
      const r = t.rings[0], cx = (r[0] + r[4]) / 2, cz = (r[1] + r[5]) / 2;
      const u = (cx - X) * tx + (cz - Z) * tz,
        d = (cx - X) * nx + (cz - Z) * nz,
        low = site.base + 35 - Y,
         top = site.base + 53 - Y;
      const facade = Math.max(...r.filter((_,i)=>i%2===0).map((x,i)=>(x-X)*nx+(r[i*2+1]-Z)*nz));
      // Stepped corner buttresses continue from the lower masonry into the
      // belfry piers. Their setbacks and drip moulds cast real side shadows.
      for (const side of [-1,1]) {
        const axis = u + side*3.27;
        for (const [bottom,head,width,projection] of [[0,9.7,1.25,1.48],[9.7,21.9,1.04,1.14],[21.9,low,.88,.84]]) {
          block(mats.stoneWarm,axis,bottom,facade+.18,width,head-bottom,projection);
          block(limestone,axis,head-.24,facade+.2,width+.23,.34,projection+.27);
        }
      }
      for (const h of [9.6,22,low-.4]) block(limestone,u,h,facade,7.7,.31,.84);
      for (const side of [-1,1]) {
        const slit = arch(u+side*1.4,10.4,facade+.09,1.53,10.95);
        panel(slit,side < 0 ? roseGlass : panes[1]);
        outline(slit,limestone,.16);
      }
      for (const su of [-1, 1]) {
        for (const sd of [-1, 1]) {
          block(mats.stoneWarm, u + su * 3.28, low, d + sd * 4.52, 1.91, top - low, 2.14);
          block(mats.stoneLight, u + su * 3.28, top, d + sd * 4.52, 2.14, .67, 2.36);
          P.cyl(mats.stoneWarm, ...p(u + su * 3.28, top + .67, d + sd * 4.52), .78, .05, 2.8, 8);
        }
      }
      // Bell chamber opens to sky at both ends; paired lancets and a cap, no solid upper box.
      block(mats.stoneWarm, u, top - 2.85, d, 7.92, 2.85, 10.6);
      for (const sd of [-1, 1]) {
        const face = d + sd * 4.93;
        for (const rise of [1.1, 8.4]) block(limestone,u,low+rise,face,7.95,.34,.94);
        for (const bay of [-1.59,1.59]) {
          for (let j=0;j<8;j++) block(mats.roofDark,u+bay,low+2+j*.78,face-sd*.46,2.63,.22,.48);
        }
        block(mats.stoneLight, u, low, face, .38, top - low - 3.3, .53);
        for (const su of [-1, 1]) {
          const opening = arch(u + su*1.59,low,face,2.82,top-low-1.95);
          outline(opening,mats.stoneLight,.34);
          for (let k=2;k<opening.length-1;k++) {
            const [a,b] = [opening[k-1],opening[k]];
            const infill = [a,b,[b[0],top-1.68,face],[a[0],top-1.68,face]];
            panel(infill,mats.stoneWarm);
          }
        }
      }
    }
    // Broad front stair, tapering back to existing Taylor pavement. A 12 cm maximum
    // riser; each full-width tread uses the same two corners for rendering and support.
    const treadFaces = [], riserFaces = [];
    function face(positions, a, b, c, d) {
      const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
      if (ny < 0) positions.push(...a, ...d, ...c, ...a, ...c, ...b);
      else positions.push(...a, ...b, ...c, ...a, ...c, ...d);
    }
    function step(u, r, h) {
      const d = 1.65 + r * 24.2, outer = p(u, 0, 25.85);
      const edge = Terrain.groundAt(outer[0], outer[2]) + .175;
      const at = p(u, (edge - Y) * h, d);
      const station = p(u,0,1.65+h*24.2);
      at[1] = Math.max(at[1], Terrain.groundAt(station[0], station[2]) + .21);
      return at;
    }
    // Two intermediate landings split the ceremonial approach into three
    // flights. Extra half-treads either side keep the rise on the mapped hill.
    const stations = [0];
    for(let i=0;i<48;i++) {
      if (i===15 || i===31) continue;
      if (i===14 || i===30) stations.push((i+.5)/48);
      stations.push((i+1)/48);
    }
    for (let i = 0; i < stations.length-1; i++) {
      for (let j = 0; j < 24; j++) {
        const r = stations[i], q = stations[i+1], u = j - 12;
        const e = q-.115/48;
        const endHeight = Math.max(r,q-1/48);
        face(treadFaces,step(u,r,r),step(u+1,r,r),step(u+1,e,endHeight),step(u,e,endHeight));
        // The nosing is the tread's own stone: a separate pale 6 cm strip broke into crawling dashes from the street.
        face(treadFaces,step(u,e,endHeight),step(u+1,e,endHeight),step(u+1,q,endHeight),step(u,q,endHeight));
        face(riserFaces,step(u,q,endHeight),step(u+1,q,endHeight),step(u+1,q,q),step(u,q,q));
      }
    }
    block(mats.stoneWarm, 0, -.55, .67, 24, .55, 1.96);
    // Beyond about 20 m the flight shades as its slope (24.2 m out, down to the Taylor walk) and the risers take
    // the treads' colour: the 48 steps no longer alternate below a pixel from across the street.
    const foot = p(0, 0, 25.85), slope = (Y - Terrain.groundAt(foot[0], foot[2]) - .175) / 24.2;
    const far = treads.color.clone().lerp(risers.color, .6); // seen from below, the risers fill most of a step
    for (const m of [treads, risers]) city.stairCalm(m, [nx * slope, 1, nz * slope], 20, 45, far, .65);
    for (const [faces,material] of [[treadFaces,treads],[riserFaces,risers]]) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(faces,3));
      geo.computeVertexNormals();
      P.add(material,geo);
    }
    // Huntington Park fountain, centred well away from the mapped arrival on the south side.
    const fx = -889.9, fz = -383.3, fy = Terrain.groundAt(fx, fz) + .16;
    P.cyl(mats.concrete, fx, fy - .18, fz, 3.75, 3.75, .41, 32);
    P.cyl(mats.copperGreen, fx, fy + .23, fz, 3.48, 3.48, .06, 32);
    P.lathe(
      mats.stoneLight,
      [
        [.59, 0],
        [.68, .25],
        [.37, .42],
        [.25, 1.17],
        [1.34, 1.48],
        [1.34, 1.59],
        [.28, 1.65],
        [.18, 2.21],
        [.73, 2.38],
        [.73, 2.47],
      ],
      fx,
      fy + .29,
      fz,
      20,
    );
    return {
      name: 'Grace Cathedral front and Huntington fountain',
      slug: 'grace-front',
      ...P.build(group, 'Grace Cathedral front'),
    };
  };
})();
