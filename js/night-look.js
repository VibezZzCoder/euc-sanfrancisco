// js/night-look.js — the switchable night look (sf-night round, 2026-12-02).
//
// Blue Hour (`twilight`) and Night (`midnight`) have four positions: 0 Current (the picture before this round), 1 Balanced,
// 2 Deep, 3 Mixed (Balanced at Blue Hour, Deep at Night): Mixed ships; the others exist for QA comparisons (?nightlook). The look restores separation between what emits light and what receives it (inspector's
// report, qa-artifacts/sf-night/inspect): a darker hemisphere fill and environment, a graded dusk dome at blue hour,
// contrast part-way back, sharper wet patches in the street's film, a warmer, wider shoulder on the street-standard
// lamp pools, and part of the old hemisphere response kept on asphalt and paint so the riding line stays readable.
// Midday and Golden Hour are never touched: nightLookValues returns null for them at every position, and every
// consumer then runs today's code path (uniform values exactly 0 or today's preset values).
//
// The look works only through uniforms that exist from boot (no shader compiles while riding) and one environment
// re-bake into the existing target on a look or hour change. It adds no texture or render target.
//
// The Golden Gate keeps its night picture (owner: "i really like how the new lit golden gate looks at night"): its lit
// materials get back the hemisphere light the look removes (`fill`) and undo the look's contrast change on their own
// pixels (`invert`), see applyBridgeLook.

export const NIGHT_LOOK_NAMES = Object.freeze(['Current', 'Balanced', 'Deep', 'Mixed']);

/** The look every player gets: Mixed (3), on Full and Light alike. Owner, 2026-12-03, after riding all four: "mixed it
 *  is. and no switching with L in live game". ?nightlook selects another position for QA comparisons only. */
export const DEFAULT_NIGHT_LOOK = 3;
/** ?nightlook=0|1|2|3 selects; anything else (or absent) is the default, Mixed. */
export function parseNightLook(search = '') {
  const value = new URLSearchParams(search).get('nightlook');
  return value === '0' ? 0 : value === '1' ? 1 : value === '2' ? 2 : value === '3' ? 3 : DEFAULT_NIGHT_LOOK;
}

// Today's dark-hour presets (js/lighting.js TIME_PRESETS, js/post-processing.js LOOKS) and the live build's hemisphere
// (ae75d71 js/lighting.js). Hex colours are sRGB; they are converted to linear before any blend.
const CURRENT = {
  twilight: { sky: 0xb6d1ff, ground: 0x8792a9, intensity: 2.22, env: 0.72, contrast: 1.04, exposure: 1.06 },
  midnight: { sky: 0x91accb, ground: 0x667792, intensity: 1.10, env: 0.48, contrast: 0.80, exposure: 1.04 }
};
const LIVE = {
  twilight: { sky: 0x4c6ca8, ground: 0x6e5048, intensity: 0.85 },
  midnight: { sky: 0x263a62, ground: 0x382e36, intensity: 0.72 }
};

// Per hour, per position: hemi = share of the way to the live hemisphere (colours and intensity, linear RGB);
// env = scene.environmentIntensity; contrast = the grade's contrast; sky = share of the old dusk-dome composition
// (today's sun) in the visible sky and its environment bake; wet = strength of the sharper wet patches; pools =
// strength of the street-standard pool shoulder; roadKeep = share of the removed hemisphere light given back to
// asphalt and paint (so the road and its markings stay readable); bridgeSky / bridgeGround = the Golden Gate's fill
// on up- and down-facing sides as a share of the removed hemisphere light (above 1 also covers the lower environment
// light; tuned on matched crops, qa-artifacts/sf-night/look/bridge.py).
const TWILIGHT_BALANCED = Object.freeze({ hemi: 0.58, env: 0.56, contrast: 1.06, sky: 0.30, wet: 0.65, pools: 0.6, roadKeep: 0.60, bridgeSky: 1.25, bridgeGround: 2.3 });
const TWILIGHT_DEEP = Object.freeze({ hemi: 0.80, env: 0.44, contrast: 1.04, sky: 0.45, wet: 1.00, pools: 1.0, roadKeep: 0.70, bridgeSky: 1.22, bridgeGround: 2.6 });
const MIDNIGHT_BALANCED = Object.freeze({ hemi: 0.42, env: 0.42, contrast: 0.86, sky: 0.00, wet: 0.65, pools: 0.6, roadKeep: 0.55, bridgeSky: 0.92, bridgeGround: 0.95 });
const MIDNIGHT_DEEP = Object.freeze({ hemi: 0.72, env: 0.34, contrast: 0.85, sky: 0.00, wet: 1.00, pools: 1.0, roadKeep: 0.70, bridgeSky: 0.98, bridgeGround: 1.05 });
// Position 3, Mixed (critic's recommendation, fix round): exactly Balanced at blue hour and exactly Deep at night.
export const NIGHT_LOOK_TABLE = Object.freeze({
  twilight: Object.freeze([null, TWILIGHT_BALANCED, TWILIGHT_DEEP, TWILIGHT_BALANCED]),
  midnight: Object.freeze([null, MIDNIGHT_BALANCED, MIDNIGHT_DEEP, MIDNIGHT_DEEP])
});

function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
/** sRGB hex -> linear [r, g, b], the conversion THREE.Color.setHex applies with colour management on. */
export function linearRGB(hex) {
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map(v => srgbToLinear(v / 255));
}
const lerp = (a, b, t) => a + (b - a) * t;

/**
 * Everything a consumer needs for `position` at `hour`, or null when the look changes nothing (position 0, or an
 * hour that is not blue hour or night). Colours are linear RGB without intensity; `hemiIntensity` is separate.
 */
export function nightLookValues(position, hour) {
  const row = NIGHT_LOOK_TABLE[hour];
  const v = row?.[position];
  if (!v) return null;
  const cur = CURRENT[hour], live = LIVE[hour];
  const [cs, cg, ls, lg] = [cur.sky, cur.ground, live.sky, live.ground].map(linearRGB);
  const hemiSky = cs.map((c, i) => lerp(c, ls[i], v.hemi));
  const hemiGround = cg.map((c, i) => lerp(c, lg[i], v.hemi));
  const hemiIntensity = lerp(cur.intensity, live.intensity, v.hemi);
  // Irradiance the look removes from an up-facing (sky) and down-facing (ground) surface, already divided by pi
  // (three's Lambert BRDF), so `albedo * difference` is the outgoing light lost.
  const lostSky = cs.map((c, i) => Math.max(0, (c * cur.intensity - hemiSky[i] * hemiIntensity) / Math.PI));
  const lostGround = cg.map((c, i) => Math.max(0, (c * cur.intensity - hemiGround[i] * hemiIntensity) / Math.PI));
  return {
    position, hour, name: NIGHT_LOOK_NAMES[position],
    hemiSky, hemiGround, hemiIntensity,
    env: v.env, contrast: v.contrast, sky: v.sky, wet: v.wet, pools: v.pools,
    roadFill: lostSky.map(c => c * v.roadKeep),
    bridge: {
      sky: lostSky.map(c => c * v.bridgeSky),
      ground: lostGround.map(c => c * v.bridgeGround),
      // Undo the grade's contrast change on the bridge's own pixels: the grade multiplies by (Y/0.18)^(c-1); scaling
      // the material's output by (Y*e/0.18)^((c0-c)/c) makes the graded result equal to today's (fog, bloom aside).
      invert: (cur.contrast - v.contrast) / v.contrast,
      exposure: cur.exposure
    }
  };
}

/** Sets the shared look uniforms (cityUniforms.uLook*) for `look` (null = today exactly: every value 0). */
export function setNightLookUniforms(cityUniforms, look) {
  cityUniforms.uLookWet.value = look ? look.wet : 0;
  cityUniforms.uLookPools.value = look ? look.pools : 0;
  cityUniforms.uLookRoadFill.value.set(...(look ? look.roadFill : [0, 0, 0]));
  cityUniforms.uLookBridgeSky.value.set(...(look ? look.bridge.sky : [0, 0, 0]));
  cityUniforms.uLookBridgeGround.value.set(...(look ? look.bridge.ground : [0, 0, 0]));
  cityUniforms.uLookBridgeInvert.value = look ? look.bridge.invert : 0;
  cityUniforms.uLookExposure.value = look ? look.bridge.exposure : 1;
  cityUniforms.uLookPlaces.value = look ? 1 : 0;
}

/**
 * Golden Gate compensation: every lit (standard) material under `root` adds back the hemisphere light the look took
 * away and undoes the look's contrast change on its own pixels. At look 0 the fill is exactly 0 and the exponent
 * exactly 0 (pow(x, 0) = 1), so today's picture is unchanged. Emitters (basic materials: lamps, beacons) are left
 * alone. Materials with an outputNode of their own are skipped (none on the bridge when this was written).
 * Returns the number of materials changed.
 */
export function applyBridgeLook(root, TSL, cityUniforms) {
  if (!root) return 0;
  const { vec4, float, mix, max, pow, dot, vec3, output, diffuseColor, metalness, normalWorld } = TSL;
  const seen = new Set();
  root.traverse(object => {
    const list = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of list) {
      if (!material || seen.has(material) || !material.isMeshStandardNodeMaterial || material.outputNode) continue;
      seen.add(material);
      const fill = mix(cityUniforms.uLookBridgeGround, cityUniforms.uLookBridgeSky, normalWorld.y.mul(0.5).add(0.5))
        .mul(diffuseColor.rgb).mul(float(1).sub(metalness));
      const lit = output.rgb.add(fill);
      const luma = max(dot(lit, vec3(0.2126, 0.7152, 0.0722)).mul(cityUniforms.uLookExposure).div(0.18), 0.0001);
      material.outputNode = vec4(lit.mul(pow(luma, cityUniforms.uLookBridgeInvert)), output.a);
    }
  });
  return seen.size;
}
