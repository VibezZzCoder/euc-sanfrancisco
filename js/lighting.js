(function () {
// js/lighting.js
// Physically-Based Atmospheric Sky (Preetham SkyMesh + Beer-Powder Clouds),
// Live PMREMGenerator IBL Cubemap, Three.js r186 SunLight (2-Cascade CSM),
// and Occlusion-Aware Urban Canyon Global Illumination for Three.js r186 WebGPURenderer

const { THREE } = window.NYC;
const {
  Fn, float, vec3, vec4, uniform, mix, pmremTexture, length, normalize, max, min, exp, abs, select, clamp, smoothstep, sin, If, positionWorld, cameraPosition, dot
} = window.NYC.TSL;
const { SkyMesh } = window.NYC.Addons;
const { SunLight } = window.NYC.Addons;
const { SunLightNode } = window.NYC.Addons;
const { cityUniforms } = window.NYC;

const TIME_PRESETS = {
  golden: {
    id: 'golden',
    name: 'Golden Hour · 17:45',
    // Crisp Manhattan canyon sun slicing across avenues & intersections so buildings, cars, trees & pedestrians cast sharp shadows
    sunDir: new THREE.Vector3(-0.77, 0.31, -0.57).normalize(),
    sunColor: 0xffca92,
    sunIntensity: 5.8,
    hemiSky: 0x9abbe6,
    hemiGround: 0xc88a62, // Warm terracotta / limestone upward canyon bounce
    hemiIntensity: 2.32, // Lift shaded masonry and riders under the lower sun.
    skyTop: 0x2c568c,
    skyHorizon: 0xebd1b5,
    fogColor: 0xdcc5ae,
    fogDensity: 0.00024,
    interiorGlow: 0.48,
    roadWetness: 0.28,
    envIntensity: 1.05,
    canyonBounce: 0.52,
    turbidity: 8.0,
    rayleigh: 2.8,
    mieCoefficient: 0.004,
    mieDirectionalG: 0.79,
    cloudCoverage: 0.36,
    cloudDensity: 0.38,
    skyExposure: 0.148,
    nightFactor: 0.0
  },
  midday: {
    id: 'midday',
    name: 'Sunny Midday · 13:30',
    sunDir: new THREE.Vector3(-0.34, 0.82, -0.46).normalize(),
    sunColor: 0xfff5e8,
    sunIntensity: 6.6,
    hemiSky: 0xaad2ff,
    hemiGround: 0xb89678, // Warm sunlit masonry & pavement bounce
    hemiIntensity: 1.80,
    skyTop: 0x225ea8,
    skyHorizon: 0xc8dff5,
    fogColor: 0xc6dcf2,
    fogDensity: 0.00018,
    interiorGlow: 0.24,
    roadWetness: 0.08,
    envIntensity: 0.58,
    canyonBounce: 0.58,
    turbidity: 6.5,
    rayleigh: 2.4,
    mieCoefficient: 0.006,
    mieDirectionalG: 0.86,
    cloudCoverage: 0.32,
    cloudDensity: 0.35,
    skyExposure: 0.142,
    nightFactor: 0.0
  },
  twilight: {
    id: 'twilight',
    name: 'Blue Hour · 19:15',
    sunDir: new THREE.Vector3(-0.75, 0.09, -0.66).normalize(),
    sunColor: 0xff9466,
    sunIntensity: 3.1,
    hemiSky: 0xb6d1ff,
    hemiGround: 0x8792a9,
    hemiIntensity: 2.22,
    skyTop: 0x102248,
    skyHorizon: 0xb86b6c,
    fogColor: 0x353c58,
    fogDensity: 0.00032,
    interiorGlow: 1.25,
    roadWetness: 0.55,
    envIntensity: 0.72,
    canyonBounce: 0.32,
    turbidity: 9.5,
    rayleigh: 3.4,
    mieCoefficient: 0.003,
    mieDirectionalG: 0.78,
    cloudCoverage: 0.40,
    cloudDensity: 0.42,
    skyExposure: 0.115,
    nightFactor: 0.55
  },
  midnight: {
    id: 'midnight',
    name: 'Manhattan Night · 23:00',
    sunDir: new THREE.Vector3(0.42, 0.68, -0.60).normalize(),
    sunColor: 0x8cb0e8,
    sunIntensity: 1.45,
    hemiSky: 0x91accb,
    hemiGround: 0x667792,
    hemiIntensity: 1.10,
    skyTop: 0x060c1a,
    skyHorizon: 0x182640,
    fogColor: 0x0c1424,
    fogDensity: 0.00036,
    interiorGlow: 1.55,
    roadWetness: 0.62,
    envIntensity: 0.48,
    canyonBounce: 0.18,
    turbidity: 4.0,
    rayleigh: 1.5,
    mieCoefficient: 0.004,
    mieDirectionalG: 0.80,
    cloudCoverage: 0.22,
    cloudDensity: 0.25,
    skyExposure: 0.022,
    nightFactor: 0.86
  }
};

class LightingSystem {
  constructor(scene, renderer = null) {
    this.scene = scene;
    this.renderer = renderer;
    this.activePresetId = 'golden';

    // Assign SunLight its node implementation for WebGPURenderer (Light.registerNode since r187; r186 used the library)
    if (SunLight.registerNode) {
      SunLight.registerNode(SunLightNode);
    } else if (renderer && renderer.library) {
      renderer.library.addLight(SunLightNode, SunLight);
    }

    this.scene.fog = new THREE.FogExp2(0xdcc5ae, 0.00024);
    // Leave scene.background = null because SkyMesh renders the 360° sky dome, and setting
    // a THREE.Color on scene.background sets forceClear=true in WebGPURenderer's Background.update,
    // which would otherwise clear Cascade 0 when rendering Cascade 1 in SunShadowNode!
    this.scene.background = null;

    // Physical Preetham SkyMesh + Beer-Powder Clouds (from three/addons/objects/SkyMesh.js). Its unit box must contain
    // the camera wherever it flies over the 1:1 harbour (Manhattan alone is 13.6 km long; it renders at the far plane
    // whatever its size)
    this.sky = new SkyMesh();
    this.sky.scale.setScalar(200000);
    this.sky.turbidity.value = 8.0;
    this.sky.rayleigh.value = 2.8;
    this.sky.mieCoefficient.value = 0.008;
    this.sky.mieDirectionalG.value = 0.88;
    this.sky.cloudScale.value = 0.00018;
    this.sky.cloudSpeed.value = 0.000015;
    this.sky.cloudCoverage.value = 0.36;
    this.sky.cloudDensity.value = 0.38;
    this.sky.cloudElevation.value = 0.52;

    // Calibrate SkyMesh raw radiance (EE=1000 * 0.04) into standard exposure=1.0 HDR range
    this.uSkyExposure = uniform(0.148);
    this.uNightFactor = uniform(0.0);
    this.uNightSkyColor = uniform(new THREE.Color(0x273854));
    this.uOldSky = uniform(0);
    // Night look provider (main.js sets it from js/night-look.js): hour id -> values, or null for today's preset.
    this.nightLookFor = null;
    this.nightLookUniforms = null;
    const rawSkyNode = this.sky.material.colorNode;
    this.sky.material.colorNode = Fn(() => {
      const raw = rawSkyNode;
      const radiance = raw.rgb.mul(this.uSkyExposure);
      const peak = max(radiance.r, max(radiance.g, radiance.b));
      // Compress forward scattering before the environment bake, preserving its hue.
      const day = radiance.div(peak.mul(0.76).add(1));
      const direction = normalize(positionWorld.sub(cameraPosition));
      const horizon = float(1).sub(smoothstep(0, 0.52, direction.y));
      const night = this.uNightSkyColor.mul(horizon.mul(0.78).add(0.22));
      const alignment = dot(direction, cityUniforms.uSkySunDir);
      // Only the compact disc exceeds the bloom threshold. The environment capture excludes it.
      const disc = smoothstep(0.99994, 0.99999, alignment).mul(4.5)
        .add(smoothstep(0.9975, 1, alignment).mul(0.42));
      const sunlight = cityUniforms.uSunColor.mul(disc).mul(this.sky.showSunDisc)
        .mul(float(1).sub(smoothstep(0.5, 0.85, this.uNightFactor)));
      // Dusk skylight persists overhead. Carry orange through rose before joining the blue dome.
      const duskWeight = smoothstep(.1,.5,this.uNightFactor).mul(float(1).sub(smoothstep(.57,.8,this.uNightFactor)));
      const dusk = mix(vec3(.065,.15,.36), vec3(.42,.30,.34), horizon.mul(.68));
      const aureole = smoothstep(.88,1,alignment).pow(5);
      const sunset = mix(dusk,vec3(.81,.31,.095),aureole).add(day.mul(.12));
      // Night look (js/night-look.js): a share of the live build's dome composition (raw Preetham radiance mixed
      // toward a fixed deep blue) under today's sun, Mie and night factor. uOldSky is 0 except at blue hour in a look
      // other than Current; the environment is re-baked when it changes.
      const old = mix(radiance, vec3(.0033465,.007499,.021219), this.uNightFactor);
      return vec4(mix(mix(mix(day,night,this.uNightFactor),sunset,duskWeight).add(sunlight),old,this.uOldSky),float(1));
    })();

    // In reversedDepthBuffer mode ([1..0]), camera.far is z = 0.0 (whereas SkyMesh defaults to z = w)
    if (renderer && renderer.reversedDepthBuffer) {
      const rawSkyVertexNode = this.sky.material.vertexNode;
      this.sky.material.vertexNode = Fn(() => {
        const pos = rawSkyVertexNode.toVar();
        pos.z.assign(0.0);
        return pos;
      })();
    }

    this.scene.add(this.sky);

    // Reusable PMREMGenerator & offscreen envScene (mirrors webgpu_generator_city.html)
    this.pmremGenerator = renderer ? new THREE.PMREMGenerator(renderer) : null;
    this.envScene = new THREE.Scene();
    this.envRenderTarget = null;

    // Three.js r186 SunLight with automatic 2-Cascade Shadow Map (SunLightShadow + SunShadowNode)
    // Shines from its position vector toward the origin (no .target needed)
    this.sunLight = new SunLight(0xffca92, 5.8);
    this.sunLight.position.copy(TIME_PRESETS.golden.sunDir);
    this.sunLight.castShadow = true;
    // 3072x3072 per cascade = 6144x3072 2-cascade shadow atlas (an 8192x4096 one cost ~20% fps and caused hitches),
    // 2048 where the device allows less. The near cascade spans ~0.35-80 m of the view at street level (see update)
    const maxTex = (renderer && renderer.backend && renderer.backend.device && renderer.backend.device.limits.maxTextureDimension2D) || 4096;
    const tile = maxTex >= 6144 ? 3072 : 2048;
    this.sunLight.shadow.mapSize.set(tile, tile);
    this.sunLight.shadow.camera.near = 0.5;
    this.sunLight.shadow.camera.far = 300;
    // Suppress shadow acne along the surface normal in world units
    // so short casters like cars, curbs, tree trunks, and pedestrians keep crisp contact shadows
    this.sunLight.shadow.normalBias = 0.05;
    // slop-newyork e17cde4: SunLightShadow raises its caster ceiling only camera.far (300-720 m along the sun ray) above
    // the view frustum, which slices tall casters upstream of the view: Salesforce Tower (~326 m), Sutro Tower (top
    // ~550 m above datum on its hill) and the hills themselves. Shift each cascade camera a further
    // SHADOW_CEILING_M / sunDir.y towards the sun and extend its far plane to match, so every SF caster stays in front of
    // the cascade near plane at any yaw and time-of-day preset. Cascade fitting, texel snapping and splits are unchanged.
    const SHADOW_CEILING_M = 600;
    const fitCascades = this.sunLight.shadow.updateMatrices;
    this.sunLight.shadow.updateMatrices = function (light, viewCamera) {
      if (viewCamera === undefined) return;
      fitCascades.call(this, light, viewCamera);
      const extra = Math.ceil(SHADOW_CEILING_M / Math.max(0.25, this.getCamera(0).matrixWorld.elements[9]));
      for (let i = 0; i < this.getViewportCount(); i++) {
        const cam = this.getCamera(i);
        cam.translateZ(extra);
        cam.far += extra;
        cam.updateProjectionMatrix();
        cam.updateMatrixWorld();
        this._updateMatrix(cam, this._matrices[i], this._frustums[i], this._viewports[i]);
      }
    };
    this.scene.add(this.sunLight);

    // Subtle Hemisphere Sky + Warm Terracotta/Limestone Ground Bounce Fill
    // (Kept intentionally lower than sunLight so urban canyon shadows remain deep and crisp)
    this.hemiLight = new THREE.HemisphereLight(0x9abbe6, 0xc88a62, 1.05);
    this.hemiLight.position.set(0, 300, 0);
    this.scene.add(this.hemiLight);

    // Sky-matched aerial perspective (replaces the flat FogExp2 colour): distant surfaces fade into the baked sky
    // radiance just above the horizon in their view direction (sun glow included), through an exponential haze layer
    // so helicopter / observatory views stay clearer than the horizon.
    this.uFogDensity = uniform(TIME_PRESETS.golden.fogDensity);
    this.uFogHeight = uniform(900.0);
    this.uMarine = uniform(0.0);
    this.uLayerTop = uniform(200.0);
    this.uFogTime = uniform(0.0);
    this.fogPreset = 'haze';
    this.streetFade = null;
    this.applyPreset('golden');
    // Fog is composed from resolved depth in the final image graph and bloom prefilter.
    this.scene.fog = null;
  }

  createAerialFogNode(worldPosition, viewPosition) {
    const positionWorld = worldPosition, cameraPosition = viewPosition;
    const toFrag = positionWorld.sub(cameraPosition);
    const dist = length(toFrag);
    const dir = toFrag.div(max(dist, 0.001));
    const horizonDir = normalize(vec3(dir.x, max(dir.y, 0.015), dir.z));
    // Dense fog is lit diffusely: avoid the filtered environment lookup while inside the marine preset.
    // The original sky-matched aerial colour remains for clear and haze views.
    const skyColor = Fn(() => {
      const color = vec3(0.7, 0.76, 0.8).mul(float(1).sub(this.uNightFactor.mul(0.93))).toVar();
      If(this.uMarine.lessThan(0.5), () => {
        color.assign(pmremTexture(this.envRenderTarget.texture, horizonDir, float(0.3)).rgb);
      });
      return color;
    })();
    const amount = Fn(() => {
      const ya = max(positionWorld.y, 0.0), yb = max(cameraPosition.y, 0.0), dy = yb.sub(ya);
      const opticalDepth = float(0).toVar();
      If(this.uMarine.greaterThan(0.5), () => {
        // Integrate the smooth 80 m ceiling along the ray; only the marine branch pays for this work.
        const primitive = y => {
          const lo = this.uLayerTop.sub(40), t = clamp(y.sub(lo).div(80), 0, 1).toVar();
          return min(y, lo).add(t.mul(float(1).sub(t.mul(t).mul(float(1).sub(t.mul(0.5))))).mul(80));
        };
        const layerMean = select(abs(dy).greaterThan(1), primitive(yb).sub(primitive(ya)).div(dy),
          float(1).sub(smoothstep(this.uLayerTop.sub(40), this.uLayerTop.add(40), ya)));
        const west = float(1).sub(smoothstep(-7000, -500, positionWorld.x.add(cameraPosition.x).mul(0.5)));
        const drift = sin(positionWorld.x.mul(0.0008).sub(this.uFogTime.mul(0.018)))
          .mul(sin(positionWorld.z.mul(0.0011).add(this.uFogTime.mul(0.005)))).mul(0.18).add(0.82);
        // Thin haze above the marine deck uses a cheap rational height falloff.
        const haze = this.uFogDensity.mul(dist).mul(float(900).div(yb.add(900)));
        opticalDepth.assign(dist.mul(layerMean).mul(mix(0.0015, 0.006, west)).mul(drift).add(haze.mul(haze)));
      }).Else(() => {
        // Original sky-matched aerial fog, unchanged for clear and haze presets.
        const H = this.uFogHeight, ea = exp(ya.div(H).negate()), eb = exp(yb.div(H).negate());
        const meanDensity = select(abs(dy).greaterThan(1.0), ea.sub(eb).mul(H).div(dy), ea);
        const tau = this.uFogDensity.mul(dist).mul(meanDensity);
        opticalDepth.assign(tau.mul(tau));
      });
      return float(1).sub(exp(opticalDepth.negate()));
    })();
    return { color: skyColor, amount };
  }

  bakeEnvironmentMap() {
    if (!this.pmremGenerator) return;
    // Bake physical SkyMesh (without solar disc) into scene.environment for realistic canyon IBL.
    // Reuses a single RenderTarget so texture identity never changes.
    this.sky.showSunDisc.value = 0;
    this.envScene.add(this.sky);
    this.envRenderTarget = this.pmremGenerator.fromScene(this.envScene, 0, 0.1, 100, {
      renderTarget: this.envRenderTarget
    });
    this.scene.environment = this.envRenderTarget.texture;
    this.sky.showSunDisc.value = 1;
    this.scene.add(this.sky);
  }

  applyPreset(presetId, force = false) {
    const p = TIME_PRESETS[presetId] || TIME_PRESETS.golden;
    if (!force && this.activePresetId === p.id && this.envRenderTarget !== null) {
      return;
    }
    this.activePresetId = p.id;
    // Night look: null at midday, golden hour and in the Current look, so every value below is today's preset.
    const look = this.nightLookFor ? this.nightLookFor(p.id) : null;
    if (this.nightLookUniforms) this.nightLookUniforms(cityUniforms, look);
    this.uOldSky.value = look ? look.sky : 0;

    this.sunLight.color.setHex(p.sunColor);
    this.sunLight.intensity = p.sunIntensity;
    this.sunLight.position.copy(p.sunDir);
    this.sunLight.updateMatrixWorld();

    // The midnight direction is the moon. For sunlight, blend between the
    // actual elevations of golden hour and twilight rather than an hour switch.
    const night = THREE.MathUtils.smoothstep(p.nightFactor, .55, .86);
    const dusk = 1 - THREE.MathUtils.smoothstep(p.sunDir.y, TIME_PRESETS.twilight.sunDir.y, TIME_PRESETS.golden.sunDir.y);
    const weight = Math.max(dusk, night);
    this.streetFade = {
      start: performance.now(), from: cityUniforms.uStreetSky.value.clone(),
      to: new THREE.Vector3(weight, weight * THREE.MathUtils.lerp(.058, .030, night), night),
      sky: this.hemiLight.color.clone(), ground: this.hemiLight.groundColor.clone(), intensity: this.hemiLight.intensity,
      targetSky: look ? new THREE.Color().setRGB(...look.hemiSky) : new THREE.Color(p.hemiSky),
      targetGround: look ? new THREE.Color().setRGB(...look.hemiGround) : new THREE.Color(p.hemiGround),
      targetIntensity: look ? look.hemiIntensity : p.hemiIntensity
    };
    this.updateStreetFill(this.envRenderTarget ? performance.now() : Infinity);

    if (this.scene.fog) {
      this.scene.fog.color.setHex(p.fogColor);
      this.scene.fog.density = p.fogDensity;
    }
    if (this.uFogDensity) this.uFogDensity.value = p.fogDensity;

    // Update physical Preetham SkyMesh uniforms
    this.sky.turbidity.value = p.turbidity;
    this.sky.rayleigh.value = p.rayleigh;
    this.sky.mieCoefficient.value = p.mieCoefficient;
    this.sky.mieDirectionalG.value = p.mieDirectionalG;
    this.sky.cloudCoverage.value = p.cloudCoverage;
    this.sky.cloudDensity.value = p.cloudDensity;
    this.sky.sunPosition.value.copy(p.sunDir);
    this.uSkyExposure.value = p.skyExposure;
    this.uNightFactor.value = p.nightFactor;

    cityUniforms.uSunColor.value.setHex(p.sunColor);
    cityUniforms.uSkyTopColor.value.setHex(p.skyTop);
    cityUniforms.uSkyHorizonColor.value.setHex(p.skyHorizon);
    cityUniforms.uSkySunDir.value.copy(p.sunDir);
    cityUniforms.uInteriorGlow.value = p.interiorGlow;
    cityUniforms.uRoadWetness.value = p.roadWetness;
    if (cityUniforms.uCanyonBounce) {
      cityUniforms.uCanyonBounce.value = p.canyonBounce;
    }

    this.scene.environmentIntensity = look ? look.env : p.envIntensity;
    this.bakeEnvironmentMap();
    this.setFogPreset(this.fogPreset);
  }

  /** Night look: `provider(hourId)` -> values or null; `setUniforms(cityUniforms, values)`. Re-applies the hour (one
   *  environment re-bake into the existing target, the hemisphere fades over the usual 320 ms). */
  setNightLook(provider, setUniforms) {
    this.nightLookFor = provider;
    this.nightLookUniforms = setUniforms;
    this.applyPreset(this.activePresetId, true);
  }

  setFogPreset(id) {
    this.fogPreset = ['clear', 'haze', 'marine'].includes(id) ? id : 'haze';
    this.uMarine.value = this.fogPreset === 'marine' ? 1 : 0;
    const p = TIME_PRESETS[this.activePresetId] || TIME_PRESETS.golden;
    this.uFogDensity.value = p.fogDensity * (this.fogPreset === 'clear' ? 0.20 : this.fogPreset === 'marine' ? 0.35 : 0.55);
  }

  updateStreetFill(now) {
    const fade = this.streetFade;
    if (!fade) return;
    const blend = THREE.MathUtils.smoothstep(now - fade.start, 0, 320);
    cityUniforms.uStreetSky.value.lerpVectors(fade.from, fade.to, blend);
    this.hemiLight.color.lerpColors(fade.sky, fade.targetSky, blend);
    this.hemiLight.groundColor.lerpColors(fade.ground, fade.targetGround, blend);
    this.hemiLight.intensity = THREE.MathUtils.lerp(fade.intensity, fade.targetIntensity, blend);
    if (blend === 1) this.streetFade = null;
  }

  update(focusPos, elapsed = 0) {
    this.updateStreetFill(performance.now());
    this.uFogTime.value = elapsed;
    this.uLayerTop.value = 200 + Math.sin(elapsed * 0.006) * 40;
    const p = TIME_PRESETS[this.activePresetId] || TIME_PRESETS.golden;
    const within = this.fogPreset === 'marine' && focusPos ? 1 - Math.max(0, Math.min(1, (focusPos.y - this.uLayerTop.value + 40) / 80)) : 0;
    this.sunLight.intensity = p.sunIntensity * (1 - within * 0.68);
    this.sky.showSunDisc.value = 1 - within * 0.8;
    // SunLightShadow automatically fits & texel-snaps its 2 cascades to the view camera frustum
    // every frame inside SunShadowNode.renderShadow(), splitting [near, far] halfway between a uniform and a
    // logarithmic split (the near cascade ends at ~far / 4). Keep far at 300 m at street level so the near cascade
    // stays sharp, and expand it with altitude (helicopter / observatory) so shadows reach all the way down to street level.
    // altitude above the ground under the camera (js/terrain.js), not above sea level
    const T = window.NYC.Terrain;
    const ground = T && T.loaded && focusPos ? T.groundAt(focusPos.x, focusPos.z) : 0;
    const altitude = focusPos && Number.isFinite(focusPos.y) ? Math.max(0, focusPos.y - ground) : 0;
    this.sunLight.shadow.camera.far = Math.max(300, Math.min(720, 260 + altitude * 1.6));
  }
}

Object.assign(window.NYC, { LightingSystem });
})();
