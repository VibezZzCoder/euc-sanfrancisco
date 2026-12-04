// Stationary fleet extensions. All dimensions are estimates in metres; the wheel contact is local Y=0.
export function parkingSpecs(city) {
  const { sedan, suv, van } = city.BODY_SPECS;
  const body = (source, name, cabin) => ({
    ...source,
    name,
    _body: null,
    _layout: null,
    rails: false,
    cabin: { ...source.cabin, ...cabin },
  });
  return {
    sedan,
    suv,
    van,
    hatch: body(sedan, 'parked hatchback', {
      roofRear: -1.43,
      deck: -1.91,
      roofY: [[0, 1.49], [-.7, 1.53], [-1.43, 1.49]],
    }),
    pickup: body(suv, 'parked pickup', {
      roofRear: -.48,
      deck: -.67,
      roofY: [[.08, 1.64], [-.2, 1.67], [-.48, 1.64]],
      pillars: [-.22],
    }),
  };
}

export function scooterModel(city) {
  const { THREE, TSL } = city, parts = [];
  function part(geometry, hex, painted = false) {
    const colour = new THREE.Color(hex), n = geometry.attributes.position.count;
    const rgb = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colour.toArray(rgb, i * 3);
    geometry.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    geometry.setAttribute(
      'painted',
      new THREE.Float32BufferAttribute(new Float32Array(n).fill(Number(painted)), 1),
    );
    parts.push(geometry);
  }
  function ellipsoid(x, y, z, w, h, l, hex, painted) {
    part(new THREE.SphereGeometry(1, 10, 8).scale(w, h, l).translate(x, y, z), hex, painted);
  }
  function bar(a, b, r, hex) {
    const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b), axis = end.clone().sub(start);
    const geo = new THREE.CylinderGeometry(r, r, axis.length(), 8);
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize()));
    start.lerp(end, .5);
    part(geo.translate(start.x, start.y, start.z), hex);
  }
  for (const z of [-.69, .68]) {
    part(new THREE.TorusGeometry(.195, .06, 7, 16).rotateY(Math.PI / 2).translate(0, .255, z), 0x202126);
    part(new THREE.CylinderGeometry(.145, .145, .095, 12).rotateZ(Math.PI / 2).translate(0, .255, z), 0x959a9b);
  }
  ellipsoid(0, .48, -.43, .25, .225, .46, 0xffffff, true);
  ellipsoid(0, .705, -.36, .225, .075, .365, 0x25282a);
  part(new THREE.BoxGeometry(.36, .085, .57).translate(0, .295, .1), 0x2e3032);
  ellipsoid(0, .56, .43, .235, .34, .105, 0xffffff, true);
  bar([0, .28, .69], [0, .94, .37], .051, 0x5d6365);
  bar([-.29, .96, .34], [.29, .96, .34], .027, 0x252629);
  ellipsoid(0, .98, .42, .15, .091, .095, 0xffffff, true);
  ellipsoid(0, .986, .493, .113, .065, .023, 0xd5d5c5);
  ellipsoid(0, .585, -.824, .12, .042, .026, 0x831819);
  // A deployed side stand makes the parked stance read distinctly from a riderless moving scooter.
  bar([-.105, .30, -.12], [-.27, .01, -.20], .019, 0x34373a);
  const geometry = city.Addons.mergeGeometries(parts);
  for (const g of parts) g.dispose();
  const material = new THREE.MeshStandardNodeMaterial({ metalness: .19, roughness: .42 });
  material.colorNode = TSL.mix(
    TSL.attribute('color', 'vec3'),
    TSL.attribute('paintColor', 'vec3'),
    TSL.attribute('painted', 'float'),
  );
  return { geometry, material };
}
