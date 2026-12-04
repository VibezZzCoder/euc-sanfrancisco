(function () {
// Scene-linear color grading and lens bloom, composed in the existing final render pass.
const { THREE } = window.NYC;
const { Fn, uniform, float, vec2, vec3, vec4, dot, mix, min, max, pow, smoothstep, length, screenUV, screenSize, If, normalize, getViewPosition, isBackgroundDepth } = window.NYC.TSL;
const { bloom } = window.NYC.PostFX;

// Exposure and white balance belong to the camera, independently of the physical lighting presets.
// Keep exposure restrained for ACES; stronger bloom stays selective so midtones retain their contrast.
const LOOKS = {
  golden:   { exposure: 1.04, contrast: 1.12, saturation: 1.08, balance: [1.045, 1.00, 0.955], bloom: 0.13, threshold: 1.45 },
  midday:   { exposure: 1.00, contrast: 1.10, saturation: 1.06, balance: [1.015, 1.00, 0.985], bloom: 0.18, threshold: 1.35 },
  twilight: { exposure: 1.06, contrast: 1.04, saturation: 1.08, balance: [1.025, 0.995, 1.015], bloom: 0.15, threshold: 1.30 },
  midnight: { exposure: 1.04, contrast: 0.80, saturation: 1.02, balance: [0.985, 1.00, 1.035], bloom: 0.19, threshold: 1.15 }
};

// Optional effect ownership adapted from euc-newyork@4a88f17 (MIT, VibezZzCoder).
// SF's depth reconstruction/aerial fog and grading remain identical in every tier.
function createPostProcessing(renderer, sceneColor, reflections, depth, camera, lighting, { glow = true } = {}) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  // Exposure is applied before bloom so its threshold follows the image's exposed brightness.
  // RenderPipeline performs ACES and the output color-space conversion exactly once, after this graph.
  renderer.toneMappingExposure = 1.0;

  const skyFill = window.NYC.cityUniforms.uStreetSky.y;
  // Comparison switch for the owner (night2): ?nightlift=1 puts back the toe lift removed in 31c8d1d, exactly as it
  // was. A uniform read once at start (0 by default), so the shader is the same either way and nothing compiles later.
  const nightLift = uniform(/[?&]nightlift=1(&|$)/.test(globalThis.location?.search ?? '') ? 1 : 0);
  const exposure = uniform(1.0);
  const contrast = uniform(1.0);
  const saturation = uniform(1.0);
  const balance = uniform(new THREE.Vector3(1, 1, 1));
  const fogEnabled = uniform(1);
  const inverseProjection = uniform(camera.projectionMatrixInverse);
  const cameraWorld = uniform(camera.matrixWorld);
  // e27dfa9 normalizes screenUV to top-left on both backends. Its native helper selects
  // [0,1] clip depth for WebGPU/reversed WebGL2, or remaps default WebGL2 depth to [-1,1].
  // Use the renderer's actual reversed-depth mode: WebGL2 may lack EXT_clip_control.
  // The camera inverse already includes reversed Z; never invert sampled depth again.
  const fogged = Fn(() => {
    const color = sceneColor.rgb.add(reflections.rgb).toVar();
    If(fogEnabled.greaterThan(0.5), () => {
      const view = getViewPosition(screenUV, depth.r, inverseProjection);
      const world = cameraWorld.mul(vec4(view, 1)).xyz;
      const eye = cameraWorld.mul(vec4(0, 0, 0, 1)).xyz;
      // Surface fog uses the resolved opaque depth; the sky only receives horizon haze.
      If(isBackgroundDepth(depth.r).not(), () => {
        // No toe lift by default: an additive blue added to every dark pixel within 150 m turned
        // wet streets at dusk and night into a pale milky sheet (owner play 2026-11-30). ?nightlift=1 restores it.
        const local = float(1).sub(smoothstep(65,150,length(view)));
        const value = dot(color,vec3(.2126,.7152,.0722));
        color.addAssign(vec3(.70,.88,1.18).mul(skyFill).mul(nightLift).mul(local).mul(float(1).sub(smoothstep(.025,.18,value))));
        const atmosphere = lighting.createAerialFogNode(world, eye);
        color.assign(mix(color, atmosphere.color, atmosphere.amount));
      }).Else(() => {
        const elevation = normalize(world.sub(eye)).y;
        const horizon = float(1).sub(smoothstep(0.02, 0.3, elevation));
        const marineColor = vec3(0.7, 0.76, 0.8).mul(float(1).sub(lighting.uNightFactor.mul(0.93)));
        color.assign(mix(color, marineColor, lighting.uMarine.mul(horizon).mul(0.95)));
      });
    });
    return color;
  })();
  const exposed = max(fogged, vec3(0)).mul(exposure).mul(balance);

  // Limit only bloom's peak radiance, scaling RGB together to retain neon and lamp colors.
  // The original HDR image keeps its full range for the tone mapper's highlight shoulder.
  const peak = max(max(exposed.r, exposed.g), exposed.b);
  const bloomInput = vec4(exposed.mul(float(8.0).div(max(peak, 8.0))), 1.0);
  const bloomPass = glow ? bloom(bloomInput, 0.24, 0.40, 1.20) : null;
  if (bloomPass) {
    bloomPass.smoothWidth.value = 0.30;
    bloomPass.setResolutionScale(0.5);
  }

  const outputNode = Fn(() => {
    const color = (bloomPass ? exposed.add(bloomPass.rgb) : exposed).toVar();
    const luma = dot(color, vec3(0.2126, 0.7152, 0.0722)).toVar();

    // Gentle cool shadow / warm highlight separation; multiply rather than lifting the black level.
    const shadows = mix(vec3(0.965, 1.005, 1.045), vec3(1), smoothstep(0.02, 0.60, luma));
    const highlights = mix(vec3(1), vec3(1.035, 1.005, 0.965), smoothstep(0.60, 3.0, luma));
    color.mulAssign(shadows.mul(highlights));

    // Contrast pivots around middle gray and scales RGB together, avoiding per-channel gamma shifts.
    color.mulAssign(pow(max(luma, 0.0001).div(0.18), contrast.sub(1.0)));
    const gray = dot(color, vec3(0.2126, 0.7152, 0.0722));
    const chroma = max(max(color.r, color.g), color.b).sub(min(min(color.r, color.g), color.b));
    const vibrance = float(0.10).mul(float(1).sub(chroma.div(max(max(max(color.r, color.g), color.b), 0.0001))));
    color.assign(max(mix(vec3(gray), color, saturation.add(vibrance)), vec3(0)));

    // Normalize by the corner radius so the lens falloff remains subtle in portrait and landscape.
    const aspect = screenSize.x.div(screenSize.y);
    const radius = length(screenUV.sub(0.5).mul(vec2(aspect, 1))).div(length(vec2(aspect, 1).mul(0.5)));
    const vignette = float(1).sub(smoothstep(0.35, 1.0, radius).mul(0.12));
    return vec4(color.mul(vignette), 1.0);
  })();

  // `night`: the night look's values for this hour (js/night-look.js), or null for today's grade.
  function applyPreset(id, night = null) {
    const look = LOOKS[id] || LOOKS.golden;
    exposure.value = look.exposure;
    contrast.value = night ? night.contrast : look.contrast;
    saturation.value = look.saturation;
    balance.value.set(...look.balance);
    if (bloomPass) {
      bloomPass.strength.value = look.bloom;
      bloomPass.threshold.value = look.threshold;
    }
  }

  applyPreset('golden');
  return {
    outputNode, fogEnabled, bloomPass, applyPreset, exposure, contrast, saturation, balance,
    // Half-size, five-level bloom needs a 32px input to keep every level >=1px.
    park: () => bloomPass?.setSize(32, 32),
    dispose: () => bloomPass?.dispose()
  };
}

Object.assign(window.NYC, { createPostProcessing });
})();
