// Region geometry fixtures build real Three materials but do not evaluate their illumination.
// Return fresh uniforms for each world so baseline and candidate do not share mutable nodes.
export function regionLighting(TSL) {
  return {
    parkLawnAlbedo: () => TSL.vec3(.1),
    streetSkyResponse() {},
    cityUniforms: { uInteriorGlow: TSL.uniform(1), uTime: TSL.uniform(0) }
  };
}
