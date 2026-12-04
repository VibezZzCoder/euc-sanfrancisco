// A hand-turned timber table and the pedestrian side of the Powell terminal.
// The transit and track systems own the running rails, slot and moving cars.
(function () {
  const city = window.NYC;
  city.finishPowellTimber = function (mat) {
    const { THREE } = city, canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    for (let i = 0; i < 32; i++) {
      const k = (i * 19 % 13) - 6;
      ctx.fillStyle = `rgb(${165 + k},${123 + k},${86 + k})`;
      ctx.fillRect(i * 8, 0, 8, 256);
      ctx.fillStyle = '#775943';
      ctx.fillRect(i * 8, 0, 1, 256);
      ctx.fillStyle = '#92725a';
      const y = (i * 47) % 224;
      ctx.fillRect(i * 8 + 1, y, 7, 1);
      ctx.fillRect(i * 8 + 2, y + 3, 1, 1);
      ctx.fillRect(i * 8 + 5, y + 3, 1, 1);
    }
    mat.color.set(0xffffff);
    mat.map = new THREE.CanvasTexture(canvas);
    mat.map.colorSpace = THREE.SRGBColorSpace;
    mat.emissiveNode = city.TSL.texture(mat.map).rgb.mul(city.TSL.color(0xffce96))
      .mul(city.TSL.smoothstep(.48,1.32,city.cityUniforms.uInteriorGlow)).mul(.53);
  };
  city.buildPowellTerminal = function (group, mats) {
    const P = city.createLandmarkParts({ batchSite: true }), site = city.GEO.landmarks['Cable Car Turntable (Powell & Market)'];
    const yaw = Math.atan2(2.7, 19.4), cs = Math.cos(yaw), sn = Math.sin(yaw);
    const wash=(m,hue,level)=>city.landmarkWash(m.clone(),hue,level,site.base,6);
    mats=Object.assign(Object.create(mats),{
      copperGreen:wash(mats.copperGreen,0x839f8c,.35),
      glassDark:wash(mats.glassDark,0xffd7a7,.39),
      // the queue rails and lamp standards: a faint warm wash only (it flattened the steel at night)
      steelGrey:wash(mats.steelGrey,0xf1cba6,.12),
      stoneWarm:wash(mats.stoneWarm,0xf2d7ad,.35)
    });
    function pt(u, v, h) {
      const x = site.x + cs * u + sn * v, z = site.z - sn * u + cs * v;
      return [x, city.Terrain.groundAt(x, z) + (city.blockAt(x, z) ? city.CURB_H : 0) + h, z];
    }
    // Leave the circular swept area and both track approaches open. Only two low arcs
    // to guide the waiting line; its entry faces the pedestrian apron, not the street.
    for (const r of [5.35, 6.85]) {
      let prev = null;
      for (let j = 0; j <= 8; j++) {
        const a = Math.PI * (.14 + j * .078), u = Math.sin(a) * r, v = Math.cos(a) * r;
        const foot = pt(u, v, -.12);
        P.cyl(mats.steelGrey, ...foot, .065, .065, 1.13, 8);
        const rail = pt(u, v, .95);
        if (prev) P.beam(mats.steelGrey, prev, rail, .075, .075);
        prev = rail;
      }
    }
    // The two lenses: the shared lamp colour by day, brighter than it after dusk (the shared one is constant)
    const lens = mats.lamp.clone();
    lens.userData.noShadow = true;
    lens.colorNode = city.TSL.color(0xfff1cc).mul(city.TSL.smoothstep(.48, 1.32, city.cityUniforms.uInteriorGlow).mul(1.6).add(1));
    for(const [u,v] of [[7.8,-3],[7.8,5.2]]) {
      const [x,y,z]=pt(u,v,-.12);
      P.cyl(mats.steelGrey,x,y,z,.17,.11,4.68,12);
      P.beam(mats.steelGrey,[x,y+4.64,z],[x-.83,y+4.64,z],.12,.12);
      P.cyl(lens,x-.83,y+4.31,z,.28,.26,.30,12);
      P.cyl(mats.steelGrey,x-.83,y+4.60,z,.34,.12,.18,12);
    }
    const [x, y, z] = pt(5.35, 9.1, -.16);
    P.box(mats.copperGreen, x, y, z, 2.15, 1.05, 2.7, yaw);
    P.box(mats.glassDark, x, y + 1.05, z, 2.06, 1.25, 2.59, yaw);
    for (const u of [-1.03, 1.03]) {
      for (const v of [-1.29, 1.29]) {
        const [px, , pz] = pt(5.35 + u, 9.1 + v, 0);
        P.box(mats.stoneWarm, px, y + 1.05, pz, .11, 1.36, .11, yaw);
      }
    }
    P.box(mats.stoneWarm, x, y + 2.3, z, 2.77, .23, 3.29, yaw);
    P.box(mats.copperGreen, x, y + 2.53, z, 2.38, .25, 2.92, yaw);
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 48;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#21463d';
    ctx.fillRect(0, 0, 256, 48);
    ctx.fillStyle = '#f7e8bf';
    ctx.textAlign = 'center';
    ctx.font = 'bold 26px serif';
    ctx.fillText('CABLE CAR · TICKETS', 128, 33, 246);
    const map = new city.THREE.CanvasTexture(cv);
    map.colorSpace = city.THREE.SRGBColorSpace;
    const sign = new city.THREE.MeshStandardNodeMaterial({ map });
    P.box(mats.copperGreen,x-sn*1.34,y+2.04,z-cs*1.34,2.12,.41,.225,yaw);
    sign.emissiveNode=city.TSL.texture(map).rgb.mul(city.TSL.smoothstep(.48,1.32,city.cityUniforms.uInteriorGlow));
    P.add(
      sign,
      new city.THREE.PlaneGeometry(2.04, .37),
      P.at(x - sn * 1.454, y + 2.24, z - cs * 1.454, yaw + Math.PI),
      null,
      false,
    );
    return { name: 'Powell queue and kiosk', slug: 'powell-terminal', ...P.build(group, 'Powell terminal') };
  };
})();
