// SF city host: unable12/slop-sanfrancisco@bdd5d37 (MIT, Kamil / Mr.doob).
// EUC lifecycle/selection/viewport integration: euc-newyork@cf56976 (MIT, VibezZzCoder).
// City scripts finish before this graph is imported by boot.js.
import * as THREE from 'three/webgpu';
import { buildBridgesWithVisitorSites } from './sf-golden-gate-sites.js';
import { addGoldenGateService } from './sf-golden-gate-traffic.js';
import { pass, mrt, output, normalView, positionView, metalness, roughness, vec2, vec4, smoothstep } from 'three/tsl';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { ClusteredLighting } from 'three/addons/lighting/ClusteredLighting.js';
import { releaseStaticGeometryCopies, staticSfMeshes, installSfGeometryResidency, releaseUploadedCanvases, uploadVisibleCanvasTextures, packLightVertexFormats, compactVertexAttribute } from './geometry-residency.js';
import { releaseSfTerrainSource } from './source-residency.js';
import { ThirdPersonControllerManager } from './controllers.js';
import { CameraSystem, CAMERA_PRESETS } from './cameras.js';
import { TouchControls } from './touch-controls.js';
import { GamepadControls } from './gamepad-controls.js';
import { CityAudioSystem } from './audio-system.js';
import { createEucDynamicWorld, combineBodySources } from './euc-dynamic.js';
import { prepareEucRider } from './euc-rider.js';
import { releaseAppearanceCaches } from './euc/render/appearanceLoader.js';
import { PLAYABLE_RIDERS, RIDERS, isPlayableRider } from './euc-roster.js';
import { GameMenu, RiderSelection, MAIN_MENU_URL, menuOwner } from './game-menu.js';
import { EucHud, formatSpeed } from './euc-hud.js';
import { renderHudControls, bindHudSelectFocus, bindSecondFingerTaps } from './hud-controls.js';
import { TitleScreen } from './title-screen.js';
import { createViewPreferences } from './view-preferences.js';
import { createPlayerState } from './player-state.js';
import { createFrameRatePreference, createFramePacer, frameRateHealth } from './frame-rate.js';
import { createRenderResolutionPreference, drawingBufferRatio, initialRenderPreferences } from './render-resolution.js';
import { createGraphicsQualityPreference, createGraphicsQuality } from './graphics-quality.js';
import { createLampPools } from './sf-lamp-pools.js';
import { parseNightLook, nightLookValues, setNightLookUniforms, applyBridgeLook } from './night-look.js';
import { buildSFSkateparks, skateparkPaintIntervals } from './sf-skateparks.js';
import { createSfNemesis } from './sf-nemesis.js';
import { SfChaseHud } from './sf-chase-hud.js';
import { createBookingDirector, BookingScreen } from './booking.js';
import { createBookingScene } from './booking-scene.js';
import { createSfBookingPlacement } from './sf-booking-placement.js';
import { createRenderStats } from './render-stats.js';
import { createWorldTierPolicy } from './world-tier.js';
import { loadLightTerrain, installLightTerrain } from './sf-light-data.js';
import { parkHouseReplacement } from './sf-gg-concourse.js';
import { buildPromenade } from './sf-gg-promenade.js';
import { buildParkWoodland } from './sf-gg-woodland.js';
import { buildHilltops, hilltopTrees, hilltopsEnabled, REPLACED_BUILDINGS } from './sf-hilltops.js';
import './sf-open-ground.js'; // installs the wild open-ground list on window.NYC before any terrain material
import { buildPacificEdge, preparePacificEdge } from './sf-ocean.js';
import { buildGGWest, ggWestReplacesHouse, parkDriveSections, prepareGGWest } from './sf-gg-west.js';
import { MILL_TREES } from './sf-ocean-plan.js';
import { buildLightTerrain } from './sf-light-terrain.js';
import { buildPalaceGarden } from './sf-palace-garden.js';
import { buildPresidio, presidioReplacesHouse } from './sf-presidio.js';
import { alamoGrove, buildPostcardGround, fitPostcardGround } from './sf-postcard-parks.js';
import { buildTwinPeaks } from './sf-twin-peaks.js';
import { createTwinPeaksOwnership } from './sf-twin-peaks-ownership.js';
import { createLightBoundaryReturn } from './sf-light-boundary.js';
import { waitForRenderCompletion } from './render-completion.js';
import { buildStreetDecks } from './sf-street-decks.js';
import { DECK_CLEARED_BUILDINGS } from './sf-street-decks-table.js';

// Exploratory survey points, NOT accepted final staging. The intake is derived from the
// surveyed desk point; every transfer and release is independently checked at runtime.
const BOOKING_DESK = Object.freeze({ x: -286.649, y: 5.890, z: 1535.154, heading: 0.78335 });
const BOOKING_INTAKE = Object.freeze({ x: BOOKING_DESK.x + Math.sin(BOOKING_DESK.heading) * 1.5,
  y: BOOKING_DESK.y, z: BOOKING_DESK.z + Math.cos(BOOKING_DESK.heading) * 1.5,
  heading: BOOKING_DESK.heading + Math.PI });
const BOOKING_RELEASE = Object.freeze({ x: -275.715, y: 5.988, z: 1544.136, heading: 0.78335 });
// Only the first point has a bounded exploratory ride-away survey. The other
// positions are unsurveyed, short offsets along that sidewalk-aligned heading.
// Every candidate is independently checked, including its floor and departure.
const BOOKING_RELEASE_SITES = Object.freeze([0, 1.8, -1.8, 3.6, -3.6].map(distance => Object.freeze({
  x: BOOKING_RELEASE.x + Math.sin(BOOKING_RELEASE.heading) * distance,
  y: BOOKING_RELEASE.y,
  z: BOOKING_RELEASE.z + Math.cos(BOOKING_RELEASE.heading) * distance,
  heading: BOOKING_RELEASE.heading,
})));

export async function initApp(startup) {
  const city = window.NYC;
  if (city.THREE !== THREE) throw new Error('City and EUC must share one Three runtime.');
  const container = document.getElementById('canvas-container');
  const loadingOverlay = document.getElementById('loading-overlay');
  const loadingStatus = document.getElementById('loading-status');
  const loadingTrack = loadingOverlay.querySelector('.loader-track');
  const loadingFill = document.getElementById('loading-progress');
  const gameUI = [...document.querySelectorAll('.hud, #touch-controls, .popover')];
  const setGameUIEnabled = enabled => { for (const root of gameUI) root.inert = !enabled; };
  setGameUIEnabled(false);
  // One loading bar through every start-up stage (pattern: mrdoob/slop-newyork 737b769, MIT). Each stage owns a
  // share sized by its typical duration measured in desktop headless Chromium; the fill glides
  // through that share as a compositor transition, so it keeps moving while synchronous construction blocks the main
  // thread, paced by how fast the earlier stages ran on this device. Shader compilation reports real batch progress.
  const STAGE_MS = { graphics: 300, lighting: 70, data: 700, ground: 340, region: 1000, landmarks: 760,
    architecture: 1280, routes: 500, details: 3200, traffic: 100, grade: 1000, curbs: 5300, transit: 1650,
    parks: 500, rider: 5000, culling: 170, effects: 120, compile: 4100, firstFrame: 2100, gpu: 550 };
  const stageNames = Object.keys(STAGE_MS);
  const totalStageMs = stageNames.reduce((sum, name) => sum + STAGE_MS[name], 0);
  const loadingStartedAt = performance.now();
  let loadingStage = { from: 0, to: 0 };
  const setLoadingProgress = (value, seconds = 0.3) => {
    loadingTrack.classList.remove('is-indeterminate');
    loadingFill.style.transition = `transform ${seconds}s ${seconds > 0.3 ? 'linear' : 'ease'}`;
    loadingFill.style.transform = `scaleX(${Math.max(0, Math.min(1, value))})`;
  };
  const setStageProgress = fraction => setLoadingProgress(loadingStage.from + (loadingStage.to - loadingStage.from) * fraction);
  function beginStage(message, name, glide = true) {
    loadingStatus.textContent = message;
    const before = stageNames.slice(0, stageNames.indexOf(name)).reduce((sum, n) => sum + STAGE_MS[n], 0);
    loadingStage = { from: before / totalStageMs, to: (before + STAGE_MS[name]) / totalStageMs };
    if (!glide) return setLoadingProgress(loadingStage.from);
    const pace = before >= 1000 ? Math.min(4, Math.max(0.5, (performance.now() - loadingStartedAt) / before)) : 1;
    setLoadingProgress(loadingStage.to, STAGE_MS[name] * pace / 1000);
  }
  const nextTask = () => globalThis.scheduler?.yield ? scheduler.yield() : new Promise(resolve => setTimeout(resolve, 0));
  async function stage(message, name, glide) {
    if (startup.failed) throw new Error('Startup interrupted');
    beginStage(message, name, glide);
    await new Promise(resolve => {
      const timeout = setTimeout(resolve, 100);
      requestAnimationFrame(() => { clearTimeout(timeout); setTimeout(resolve, 0); });
    });
    if (startup.failed) throw new Error('Startup interrupted');
  }

  const params = new URLSearchParams(location.search);
  const initialRendering = initialRenderPreferences();
  const worldTier = createWorldTierPolicy(initialRendering.phone, params);
  city.worldTier = worldTier.name;
  city.regionEnabled = worldTier.regionEnabled;
  const phoneWebGLDefault = initialRendering.phone && params.get('webgpu') !== '1';
  const forceWebGL = params.get('webgpu') === '0' || phoneWebGLDefault;
  startup.phase('graphics');
  document.body.dataset.worldTier = worldTier.name;
  await stage('Initializing graphics…', 'graphics');
  const renderer = new THREE.WebGPURenderer({ antialias: true, powerPreference: 'high-performance',
    reversedDepthBuffer: true, forceWebGL });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const resolutionPreference = createRenderResolutionPreference(undefined, initialRendering.resolution);
  const graphicsPreference = createGraphicsQualityPreference(undefined, initialRendering.quality);
  let renderScale = resolutionPreference.scale;
  let renderWidth = Math.max(1, container.clientWidth || innerWidth);
  let renderHeight = Math.max(1, container.clientHeight || innerHeight);
  renderer.setDrawingBufferSize(renderWidth, renderHeight, drawingBufferRatio(renderWidth, renderHeight, renderScale));
  renderer.shadowMap.enabled = true;
  renderer.lighting = new ClusteredLighting(256, 32, 28, 48);
  container.append(renderer.domElement);

  let rendererInit = null, compileWork = null, runtimeCompile = null, firstFrameWork = null, riderPreparationWork = null;
  let rendererBusy = false, stopped = false, pageAway = false;
  let mapRenderWork = null, mapRestoreWork = null, mapTargetsParked = false, mapClosing = false, viewRevision = 0;
  let stopRuntime = async () => {};
  const ownedDisposals = [];
  const startupPreparation = new AbortController();
  // Stricter WebGPU implementations (Firefox's wgpu/Naga) can reject a shader or pipeline that Chrome accepts.
  // Three's automatic WebGL2 fallback only covers WebGPU failing to start, so a validation failure would otherwise
  // be fatal although WebGL2 was never tried. Reload once into WebGL2 instead; ?webgpu=0 prevents any loop.
  let webglFallbackStarted = false;
  const fallbackToWebGL2 = (reason, detail) => {
    if (webglFallbackStarted) return true;
    if (params.get('webgpu') === '0' || !renderer.backend?.isWebGPUBackend) return false;
    webglFallbackStarted = true;
    console.warn(`[graphics] WebGPU ${reason}; reloading with WebGL2.`, detail);
    const url = new URL(location.href);
    url.searchParams.set('webgpu', '0'); url.searchParams.set('fallback', reason);
    location.replace(url.href);
    return true;
  };
  const consoleFunction = THREE.getConsoleFunction?.();
  THREE.setConsoleFunction?.((type, message, ...rest) => {
    if (type === 'error' && /pipeline creation failed/i.test(String(message))) fallbackToWebGL2('pipeline-validation', message);
    if (consoleFunction) consoleFunction(type, message, ...rest); else console[type](message, ...rest);
  });
  ownedDisposals.push(() => THREE.setConsoleFunction?.(consoleFunction ?? null));
  const graphicsFailed = error => {
    // Startup only for out-of-memory/device loss (a phone-sized GPU budget may still suit WebGL2); a validation
    // error means this browser's WebGPU rejects our shaders, so WebGL2 is the better session at any time.
    if (error?.api === 'WebGPU' && /validation/i.test(String(error.type))
      && fallbackToWebGL2('shader-validation', error.message)) return;
    if (error?.api === 'WebGPU' && !window.__NYC_APP?.ready && (/outofmemory/i.test(String(error.type)) || 'reason' in error)
      && fallbackToWebGL2(/outofmemory/i.test(String(error.type)) ? 'out-of-memory' : 'device-lost', error.message)) return;
    startup.phase('graphics');
    startup.fail(error instanceof Error ? error : new Error(error?.message || 'The graphics device was lost.'));
  };
  renderer.onDeviceLost = graphicsFailed;
  renderer.onError = graphicsFailed;
  renderer.domElement.addEventListener('webglcontextlost', event => {
    event.preventDefault(); graphicsFailed(new Error('The WebGL2 graphics context was lost.'));
  });
  // Boot invokes additive stops concurrently. This owner drains readers before GPU disposal.
  startup.onStop(async () => {
    stopped = true;
    startupPreparation.abort();
    setGameUIEnabled(false);
    const runtimeStop = stopRuntime(); // close modals synchronously before boot focuses Retry
    try { await renderer.setAnimationLoop(null); } catch { /* Init may still be pending. */ }
    await runtimeStop;
    for (const work of [rendererInit, riderPreparationWork, compileWork, runtimeCompile, firstFrameWork, mapRenderWork, mapRestoreWork]) {
      try { await work; } catch { /* Failed work owns resources until settled. */ }
    }
    releaseAppearanceCaches(); // also covers cancellation before the active manager existed
    await renderer.setAnimationLoop(null);
    for (const dispose of ownedDisposals.reverse()) {
      try { dispose(); } catch (error) { console.error('[graphics:dispose]', error); }
    }
    await renderer.dispose();
  });
  rendererInit = renderer.init();
  await rendererInit;
  if (startup.failed) return;
  document.body.dataset.backend = renderer.backend.isWebGPUBackend ? 'webgpu' : 'webgl2';
  const backendName = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2';
  document.getElementById('hud-backend').textContent = backendName;
  // A device report should name the build it tested (a home-screen app can keep running an old cached build).
  const buildId = document.querySelector('meta[name="euc-build"]')?.content || 'dev';
  const backendDetail = backendName !== 'WebGL2' ? ''
    : params.get('webgpu') === '0' ? (params.get('fallback') ? 'automatic fallback' : 'forced by URL')
    : phoneWebGLDefault ? 'phone default' : 'automatic fallback';
  const buildNote = document.getElementById('menu-build');
  if (buildNote) buildNote.textContent = `Build ${buildId} · ${backendName}${backendDetail ? ` (${backendDetail})` : ''}${worldTier.light ? ' · Light world' : ''}`;

  const compactSupport = worldTier.light ? city.RideGeometry.beginCompactSupport() : null;
  if (compactSupport) startup.onStop(() => compactSupport.release());
  startup.phase('city');
  await stage('Creating San Francisco sky and environment lighting…', 'lighting');
  const scene = new THREE.Scene();
  const pools = city.lampPools = worldTier.light ? null : createLampPools(scene, city);
  const lightingSystem = new city.LightingSystem(scene, renderer);
  // Night look (js/night-look.js): Mixed for every player (owner, 2026-12-03: "mixed it is. and no switching with L in
  // live game"). ?nightlook=0|1|2|3 is a comparison switch for QA only; there is no in-game control.
  let nightLook = parseNightLook(location.search);
  lightingSystem.setNightLook(hour => nightLookValues(nightLook, hour), setNightLookUniforms);
  ownedDisposals.push(() => {
    const geometries = new Set(), materials = new Set(), textures = new Set();
    scene.traverse(object => {
      if (object.geometry) geometries.add(object.geometry);
      for (const material of [].concat(object.material || [])) {
        materials.add(material);
        for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
      }
    });
    for (const resource of [...geometries, ...materials, ...textures]) resource.dispose();
    pools?.dispose();
    if (city.lampPools === pools) city.lampPools = null;
    lightingSystem.dispose?.(); scene.environment?.dispose(); scene.clear();
  });
  let castroSite = null; // js/sf-castro.js, loaded with the Full world's outer city
  await stage(worldTier.light ? 'Loading the city and lightweight outer terrain…'
    : 'Loading terrain, buildings and the San Francisco region…', 'data');
  await city.loadCityData(undefined, worldTier.light ? { loadOuter: loadLightTerrain,
    installOuter: data => installLightTerrain(city, data), outerKey: 'lightTerrain' } : { loadOuter: async fetchBin => {
      const { loadHouseCity } = await import('./sf-region-houses.js');
      const { peakBuildingIds, isSutroMast } = await import('./sf-house-street-config.js');
      const peaks = new Set(peakBuildingIds);
      const hilltopsOn = hilltopsEnabled(); // once: the rule runs for every outer building (0.2 s of URL parsing)
      castroSite = await import('./sf-castro.js'); // the Castro (Full only): the theatre's lot, the 18th St crossings
      const rules = [parkHouseReplacement, presidioReplacesHouse, ggWestReplacesHouse, b => city.palaceBuildingIds.has(b.sourceOrdinal),
        ...(castroSite.castroEnabled() ? [b => b.sourceOrdinal === castroSite.THEATRE_ORDINAL] : []),
        b => peaks.has(b.sourceOrdinal), b => b.sourceOrdinal === 103147 || b.sourceOrdinal === 103148,
        b => b.sourceOrdinal === 138316, isSutroMast,
        b => hilltopsOn && REPLACED_BUILDINGS.includes(b.sourceOrdinal)]; // Mount Davidson's cross (js/sf-hilltops.js)
      if (!worldTier.regionEnabled) return loadHouseCity(fetchBin, city.loadSFRegion, rules);
      const { streetGraph, streetElevation, createStreetLayer, buildStreetDrawing } = await import('./sf-region-streets.js');
      const graph = streetGraph(castroSite.castroStreetPaint(parkDriveSections(await fetchBin('data/region/streets.bin'))));
      // Buildings the street bake displaced, and the few a restored street deck displaces (tools/street-decks-design.json).
      const excluded = new Set([...graph.excludedBuildings, ...DECK_CLEARED_BUILDINGS]);
      rules.push(b => excluded.has(b.sourceOrdinal));
      const [data, treeEdits, paint, ...elevations] = await Promise.all([
        loadHouseCity(fetchBin, city.loadSFRegion, rules),
        ...['street-trees', 'street-paint', 'streets-alamo', 'streets-sunset'].map(name => fetchBin(`data/region/${name}.bin`))
      ]);
      data.streetElevations = elevations.map(bin => streetElevation(bin, data.city));
      data.streetTreeEdits = treeEdits;
      data.streetPaint = paint;
      // Outer traffic's stop bars (the paths bake) join the street tiles' own paint: set before any tile is built
      if (!worldTier.light && params.get('outerlife') !== '0' && params.get('outertraffic') !== '0') {
        const [{ outerPaths }, bin] = await Promise.all([import('./sf-outer-traffic.js'), fetchBin('data/region/outer-paths.bin')]);
        data.outerPathsBin = bin;
        const flags = outerPaths(bin, graph.count)?.stopPaint;
        if (flags) graph.setStopPaint(flags);
      }
      data.streets = createStreetLayer(graph, data.city, data.streetElevations, city.Terrain);
      data.buildStreetDrawing = buildStreetDrawing;
      // Outer street life (lamps): Full tier only; ?outerlife=0 leaves it out for comparisons.
      if (params.get('outerlife') !== '0') {
        let parkingModule, parking;
        [data.lamps, { buildOuterLamps: data.buildOuterLamps }, parking, parkingModule] = await Promise.all([
          fetchBin('data/region/lamps.bin'), import('./sf-outer-lamps.js'),
          fetchBin('data/region/parking-outer.bin'), import('./sf-outer-parking.js')]);
        data.outerParking = parkingModule.readOuterParking(parking);
        data.outerParkingSites = parkingModule.outerParkingSites;
        // Contract with outer traffic: parkingOn(edgeIndex, side) is answerable from load.
        data.streets.parkingOn = parkingModule.parkingOnFor(data.outerParking);
      }
      return data;
    } });
  if (startup.failed) return;
  await stage('Building hills, streets and waterfronts…', 'ground');
  if (worldTier.light || city.regionEnabled) fitPostcardGround(city,await city.fetchBin('data/patches/hills-fit.bin'));
  const cityGrid = city.buildSFGround(scene, { deferCurbSurfaces: true });
  ownedDisposals.push(() => cityGrid.terrain?.dispose());
  // Leaving the core (a regional arrival): pure-coarsening tile rebuilds run over later frames (~4 ms per call, one
  // tile minimum); any tile needing a finer level still rebuilds at once. Drawing-only; physics is unaffected.
  cityGrid.terrain?.setLodBudget?.(4);
  await stage('Building the regional landscape…', 'region');
  buildTwinPeaks(scene, city, worldTier.light);
  const peakSite=worldTier.light?null:createTwinPeaksOwnership();
  const outerData=city.DATA.fullRegion;
  // Ocean Beach installs its shelf and registers its site and keep-clear masks before
  // the street-tree pass, so trees inside them are never drawn or registered.
  // ?ocean=0 leaves the whole Ocean Beach site out (comparisons, e.g. retained memory).
  const oceanOn=new URLSearchParams(globalThis.location?.search??'').get('ocean')!=='0';
  const oceanPrep=oceanOn && (worldTier.light || city.regionEnabled) ? await preparePacificEdge(city,worldTier.light) : null;
  // Street decks over the gaps the bare-earth survey empties (both tiers; before trees and tiles). None without
  // the outer city (region off on Full): there is no street or ground for them there. ?decks=0 leaves them out
  // (comparisons).
  const decksOn=new URLSearchParams(globalThis.location?.search??'').get('decks')!=='0';
  if(decksOn && (worldTier.light || city.regionEnabled)){
    const streetDecks = buildStreetDecks(scene, city, { streets: outerData?.streets ?? null, light: worldTier.light });
    ownedDisposals.push(() => streetDecks.dispose());
  }
  // Western Golden Gate Park: grades, lakes and keep-clear cells, also before the street-tree pass.
  const ggwestPrep=(worldTier.light || city.regionEnabled) ? await prepareGGWest(city,worldTier.light) : null;
  if(outerData?.streets){
    peakSite.registerStreets(outerData.streets.registry,outerData.twinPeaks);
    // Street edits use original ordinals. The garden then trims its grounds
    // and appends the new planting with final species indices.
    city.applyStreetTreeEdits(outerData,outerData.streets.registry);
  }
  buildPalaceGarden(scene, city, worldTier.light);
  const presidio=await buildPresidio(scene,city,worldTier.light);
  if(presidio)ownedDisposals.push(presidio.dispose);
  const {bridges,finishSites}=buildBridgesWithVisitorSites(city,scene);
  // The Golden Gate keeps its night picture in every night look (owner): its lit materials compensate.
  applyBridgeLook(bridges?.group?.getObjectByName('bridge:golden-gate'), city.TSL, city.cityUniforms);
  const woodland = worldTier.light || city.regionEnabled ? buildParkWoodland(scene, city, worldTier.light,
    await city.fetchBin('data/patches/gg-woodland.bin'), [...alamoGrove, ...(oceanOn ? MILL_TREES : []), ...(presidio?.slopePlanting ?? []), ...hilltopTrees(worldTier.light)],
    ggwestPrep?.inWater) : null;
  if (woodland) ownedDisposals.push(woodland.dispose);
  // Hilltops (city-openground; ?hilltops=0 leaves them out): paths, chert, the Davidson cross, the Bernal tower.
  const hilltops = woodland ? buildHilltops(scene, city, worldTier.light) : null;
  if (hilltops) ownedDisposals.push(hilltops.dispose);
  const promenade = woodland && buildPromenade(scene, city, woodland.routes, worldTier.light, woodland.foliage);
  const ggwest = woodland && buildGGWest(scene, city, worldTier.light, ggwestPrep, woodland.kit);
  if (ggwest) ownedDisposals.push(ggwest.dispose);
  if (promenade) ownedDisposals.push(promenade.dispose);
  const ocean = woodland && oceanOn ? await buildPacificEdge(scene,city,worldTier.light,oceanPrep) : null;
  if(ocean) ownedDisposals.push(ocean.dispose);
  const postcard = woodland && buildPostcardGround(scene,city,await city.fetchBin('data/patches/hills-paving.bin'));
  if (postcard) ownedDisposals.push(postcard.dispose);
  const parkGround = woodland && ((base, grass) => {
    const east = promenade.ground(woodland.ground(base, grass), woodland.detail);
    const inner = ggwest ? ggwest.ground(east, woodland.detail) : east;
    const ground = postcard.ground(ocean ? ocean.ground(inner, woodland.detail) : inner);
    return presidio ? presidio.ground(ground, woodland.detail) : ground;
  });
  const region = worldTier.light ? buildLightTerrain(scene, city, parkGround)
    : city.buildSFRegion(scene, { parkGround, parkPaintVisibility: ocean ? promenade?.paintVisibility.mul(ocean.paintVisibility) : promenade?.paintVisibility,
      paintIntervals: skateparkPaintIntervals, peakSite });
  ownedDisposals.push(() => region.disposeTerrainCache());
  const castroLamps = outerData?.lamps; // the lamp builder drops it; the Castro hangs banners on Castro's poles
  const outerLamps = outerData?.lamps ? outerData.buildOuterLamps(scene, city, outerData) : null;
  // The Castro (night3-castro; ?castro=0 leaves it out): the theatre, Harvey Milk Plaza, the 18th St rainbow crossings.
  // After the regional build: it reads street tiles for its heights (that seals the street-site registry).
  const castro = castroSite?.buildCastro(scene, city, worldTier.light, { lamps: castroLamps }) ?? null;
  if (castro) ownedDisposals.push(castro.dispose);
  // Cold arrivals: uncached camera-threshold regional LODs build over later frames (~4 ms each, one tile minimum) and
  // publish together when complete; rider-near/seam tiles stay synchronous. Drawing-only; physics is unaffected.
  region.setLodBudget?.(4);
  await stage('Building landmarks and bridges…', 'landmarks');
  const landmarks = city.buildLandmarks(scene);
  finishSites();
  const parkViewLevels=[];
  scene.traverse(o=>{if(o.name==='Park visitor landmark LOD' || o.name==='Sutro tower LOD' || o.name==='Lombard LOD' || (o.isLOD && o.userData.viewLOD))parkViewLevels.push(o);}); // a site's LOD opts in with userData.viewLOD
  city.bridgeDeckAt = bridges.bridgeDeckAt;
  await stage('Building San Francisco architecture…', 'architecture');
  const cityBlocks = city.buildCityBlocks(scene);
  const allColliders = [...landmarks.colliders, ...bridges.colliders, ...cityBlocks.colliders, ...(cityGrid.colliders || [])];
  await stage('Finding San Francisco street routes…', 'routes');
  // Preserve core navigation inputs. Regional patches must not turn core roads into new land.
  const patchesEnabled = city.Terrain.patchesEnabled;
  city.Terrain.patchesEnabled = false;
  let parking = null;
  let roadNetwork, streetDetails, trafficSystem, gradeSeparation, highwayTraffic, transit, outerLife;
  try {
    // Same calls in the same order; yielding between them only lets the loader paint. Nothing else runs
    // meanwhile (no render loop, input or resize owners exist yet), and patchesEnabled stays false throughout.
    roadNetwork = city.buildRoadNetwork(cityGrid.sidewalks, [...cityGrid.footprints, ...allColliders.filter(c => !c.obb && !c.skipRoadNetwork)]);
    if (!worldTier.light && params.get('parked') !== '0') {
      const [{ applyParkingLanePlan }, bytes] = await Promise.all([
        import('./sf-parking-lanes.js'), city.fetchBin('data/parking-core.bin'),
      ]);
      applyParkingLanePlan(roadNetwork, new Set(bytes.header.parkingLinks), new Set(bytes.header.crossSlopeLinks), bytes.header.lanePlan);
      parking = bytes;
    }
    await stage('Placing street furniture…', 'details');
    const mappedBuilding=city.streetBuildingTest(city.DATA.buildings);
    // Garden sites must exist when the shared tree field registers trunks.
    cityGrid.prepareHillWalks(mappedBuilding);
    streetDetails = city.buildSFStreetDetails(scene, roadNetwork, allColliders, mappedBuilding);
    outerLamps?.addDowntownLamps(scene, roadNetwork);
    await stage('Creating traffic and pedestrian routes…', 'traffic');
    // Outer street life (cars round the rider beyond downtown): Full world only; ?outerlife=0 turns it off (with the
    // outer lamps and parked cars), ?outertraffic=0 turns off only the moving cars and walkers
    outerLife = !worldTier.light && params.get('outerlife') !== '0' && params.get('outertraffic') !== '0' && city.DATA.fullRegion?.streets
      ? await import('./sf-outer-traffic.js') : null;
    trafficSystem = city.createTrafficSystem(scene, cityGrid.sidewalks, [], { network: roadNetwork, outer: outerLife && outerLife.OUTER_CAPACITY });
    await stage('Building tunnels, ramps and highway decks…', 'grade');
    const gradeTopStart = city.ride.tops.length;
    // Building masses let an approach under a building (Broadway's east portal) get a slab and portal frame.
    gradeSeparation = city.buildGradeSeparation(scene, roadNetwork, { structures: cityBlocks.colliders.filter(c => c.obb) });
    city.GradeSeparation = gradeSeparation;
    cityBlocks.finishTunnelOpenings(gradeSeparation);
    await stage('Fitting curbs and sidewalks to the hills…', 'curbs');
    cityGrid.finishCurbSurfaces(gradeSeparation.terrainCuts, gradeTopStart, mappedBuilding);
    // Light (phones) only: the kerb/lawn ground pages are final here. Give them the compact normals the static-city
    // release below would give them (same function, same values) and upload them now, so their CPU copies (~75 MiB)
    // do not stay alive through traffic, transit, parks and the sampler handoff (the boot's live-memory peak, which
    // made phones reload during the first load). `?earlystatic=0` keeps the old order (QA). Full never runs this.
    if (worldTier.light && params.get('earlystatic') !== '0') {
      const leads = [];
      scene.getObjectByName('SFGround')?.traverse(o => { if (o.isMesh && o.userData.groundPage) leads.push(o); });
      for (const lead of leads) {
        const normal = lead.geometry.attributes.normal;
        if (normal?.array instanceof Float32Array && normal.itemSize === 3 && normal.usage === THREE.StaticDrawUsage
          && normal.array.every(v => v >= -1.0001 && v <= 1.0001)) {
          const fresh = compactVertexAttribute('normal', normal, THREE.BufferAttribute);
          lead.parent.traverse(o => { if (o.isMesh && o.geometry.attributes.normal === normal) o.geometry.setAttribute('normal', fresh); });
        }
      }
      releaseStaticGeometryCopies(renderer, leads.map(mesh => ({ mesh })));
    }
    cityGrid.terrain?.rebuild();
    streetDetails.finishOverhead(gradeSeparation);
    delete streetDetails.finishOverhead;
    await stage('Adding highway traffic, transit and road markings…', 'transit');
    const highwayLanes = gradeSeparation.highwayLanes.concat(city.goldenGateHighwayLanes || []);
    highwayTraffic = addGoldenGateService(city, city.createHighwayTraffic(scene, highwayLanes, lightingSystem.sunLight.shadow));
    transit = city.buildSFTransit(scene);
    if (trafficSystem.network) city.buildRoadPaint(scene, trafficSystem.network, mappedBuilding);
    mappedBuilding.release(); // its builders keep it in their scopes; its last reader (road paint) is done
  } finally { city.Terrain.patchesEnabled = patchesEnabled; }

  // Fit authored surfaces to the finalized city, without changing road-network inputs,
  // furniture, trees or pedestrian tracks. Physical construction precedes sampler handoff.
  await stage('Building UN Plaza and Zion riding lines…', 'parks');
  buildSFSkateparks(scene, city);

  // Light (phones) only: page, bank, compact and upload the static city now, before the sampler handoff (the boot's
  // live-memory peak), so the geometry's CPU copies are gone while the support store and index are built. Same calls,
  // same order, minus the camera-dependent layer split (it touches layers only, no geometry). Nothing built between
  // here and the culling stage goes under these roots (rider rig, officer, booking desk and sounds have their own).
  // `?earlystatic=0` keeps the old order (QA). Full runs both steps in the culling stage, as before.
  const cullingRoots = ['SFGround', 'SFBuildings', 'SFStreetDetails', 'SFLandmarks', 'SFBridges', 'SFMainPost',
    'ManhattanCityGrid', 'ManhattanCityBlocks', 'ManhattanStreetDetails', 'ManhattanLandmarks', 'Boroughs']
    .map(name => scene.getObjectByName(name)).filter(Boolean);
  const vformats = params.get('vformats');
  let cullingStats = null, vertexFormats = null, initialCopies = null;
  const prepareStaticCity = () => {
    cullingStats = city.setupSceneCulling(scene, cullingRoots, lightingSystem.sunLight.shadow);
    city.SFWaterfrontKit.publishCells(scene);
    city.bankStaticCasters(scene); // after publishCells: kit pages already own their parts' shadows
    city.nodeAlphaTestCasters(scene); // no `alphaTest` on a caster: it re-keys every shadow render object each frame
  };
  const releaseStaticCity = () => {
    vertexFormats = worldTier.light && vformats !== '0'
      ? packLightVertexFormats(renderer, scene, THREE.BufferAttribute, { normals: vformats !== 'color', colors: vformats !== 'normal' }) : null;
    initialCopies = params.get('geocopies') === 'keep' ? { attributes: 0, bytes: 0 }
      : releaseStaticGeometryCopies(renderer, staticSfMeshes(scene));
  };
  const earlyStatic = worldTier.light && params.get('earlystatic') !== '0';
  if (earlyStatic) { prepareStaticCity(); releaseStaticCity(); }
  await stage('Preparing the selected rider, wheel and controls…', 'rider');
  const playerState = createPlayerState({ isPlayableRider });
  const booking = createBookingDirector();
  let bookingSpawnProtected = false;
  let bookingProtectedExit = null;
  let bookingClearancePending = false;
  const rider = [params.get('rider'), playerState.rider].find(isPlayableRider) ?? PLAYABLE_RIDERS[0];
  riderPreparationWork = prepareEucRider(rider, { signal: startupPreparation.signal });
  const appearance = await riderPreparationWork;
  if (startup.failed) return;
  let parked = null, outerParking = null;
  if (parking) {
    const [{ createParkedFleet }, { coreParkingSites, reserveStreetAccess }] = await Promise.all([
      import('./sf-parked.js'), import('./sf-parking-sites.js')
    ]);
    const providers = [coreParkingSites(parking)];
    parking = null;
    reserveStreetAccess(providers[0], roadNetwork, scene);
    city.SFBallpark?.reserveParking(providers[0]);
    // sites' keep-clear kerb spans: [x, z, heading along the kerb, half width, half length] (window.NYC.parkingKeepClear)
    for (const area of city.parkingKeepClear ?? []) providers[0].reserve(...area);
    if (outerData?.outerParking) {
      outerParking = outerData.outerParkingSites(outerData.outerParking, outerData.streets, (x, z) => city.Terrain.groundAt(x, z));
      providers.push(outerParking);
    }
    parked = createParkedFleet(city, scene, providers);
  }
  const dynamicWorld = createEucDynamicWorld(combineBodySources(trafficSystem, highwayTraffic, transit, parked));
  const controllerManager = new ThirdPersonControllerManager(scene,
    [...allColliders.filter(c => !c.rideIgnore).flatMap(c => c.parts || [c]), ...gradeSeparation.colliders],
    { rider, appearance, dynamicWorld, inputEnabled: false }, compactSupport);
  // Static construction is finished. The sampler owns exact packed support and
  // shared bodies; retire the build registry only after full manager creation.
  if(city.DATA.fullRegion?.streets)city.DATA.fullRegion.streets.graph.downtownSampler=controllerManager.eucSampler;
  controllerManager.eucSampler.releaseConstructionRegistry(city.ride);
  parked?.bindSampler(controllerManager.eucSampler);
  if (outerLife) city.outerTraffic = outerLife.installOuterTraffic(city, trafficSystem, controllerManager.eucSampler);
  outerLamps?.bindSampler(controllerManager.eucSampler);
  outerParking?.bindSampler(controllerManager.eucSampler);
  controllerManager.eucSampler.parkedVehicles = parked;
  if(pools){
    city.SFWaterfrontKit.fitLampPools(pools,controllerManager.eucSampler);
    pools.publish(renderer.backend.isWebGPUBackend);
  }
  // Core construction is complete; preserve the quantized fallback via exact on-demand reconstruction.
  if (params.get('sourcecopies') !== 'keep') releaseSfTerrainSource(city.DATA, city.Terrain);
  stopRuntime = async () => {
    controllerManager.setInputEnabled(false);
    try { await compileWork; } catch { /* Drain shader readers before the rig. */ }
    await controllerManager.dispose();
  };
  playerState.restore(pose => controllerManager.teleportActiveTo(pose.x, pose.z, pose.heading, pose.y).succeeded);
  function savePlayerState() {
    // Preserve the previously committed checkpoint throughout capture/intake, including pagehide.
    if (booking.active) return;
    const entity = controllerManager.getActiveEntity();
    playerState.save({ x: entity.position.x, y: entity.position.y, z: entity.position.z, heading: entity.heading }, entity.riderId);
  }
  const cameraSystem = new CameraSystem(renderer.domElement, controllerManager);
  cameraSystem.onResize(renderWidth, renderHeight);
  const touchControls = new TouchControls(controllerManager);
  const soundButton = document.getElementById('btn-sound');
  const audioSystem = new CityAudioSystem({ controllerManager, trafficSystem, highwayTraffic, streetDetails },
    { onStateChange: updateSoundButton });
  const nemesis = params.get('cop') === '0' ? null : createSfNemesis({ scene,
    sampler: controllerManager.eucSampler, network: roadNetwork,
    getPlayer: () => controllerManager.getActiveEntity(), camera: cameraSystem.camera });
  if (nemesis) ownedDisposals.push(() => nemesis.dispose());
  const bookingOfficer = nemesis ? {
    beginBooking: (...args) => nemesis.beginBooking(...args),
    presentBooking: (...args) => nemesis.presentBooking(...args),
    endBooking: () => nemesis.endBooking(),
    onPaperTorn: () => { nemesis.audioView.hit++; }, // NYC's existing one-shot thump
  } : null;
  const bookingScene = nemesis ? createBookingScene(scene, BOOKING_DESK, bookingOfficer) : null;
  if (bookingScene) ownedDisposals.push(() => bookingScene.dispose());
  audioSystem.setChaser(nemesis);
  let bookingScreen = null;
  function updateSoundButton() {
    const reason = audioSystem.unavailableReason;
    for (const id of ['sound-unavailable', 'title-audio-status', 'menu-audio-status']) {
      const element = document.getElementById(id);
      if (element) { element.textContent = reason ?? ''; element.hidden = !reason; }
    }
    const notice = document.getElementById('sound-unavailable');
    document.body.style.setProperty('--sound-notice-space', `${reason ? Math.ceil(notice.getBoundingClientRect().height) + 8 : 0}px`);
    soundButton.disabled = !audioSystem.supported;
    soundButton.setAttribute('aria-pressed', String(audioSystem.supported && audioSystem.enabled));
    soundButton.setAttribute('aria-label', reason ?? (audioSystem.enabled ? 'Mute sound' : 'Enable sound'));
    soundButton.title = reason ?? `${audioSystem.enabled ? 'Mute' : 'Enable'} sound [N]`;
    soundButton.querySelector('use').setAttribute('href', audioSystem.supported && audioSystem.enabled ? '#i-sound' : '#i-sound-off');
  }
  soundButton.addEventListener('click', () => audioSystem.setEnabled(!audioSystem.enabled));
  updateSoundButton();
  stopRuntime = async () => {
    bookingScreen?.dispose(); clearBookingSpawnProtection();
    controllerManager.setInputEnabled(false); touchControls.setEnabled(false); audioSystem.dispose();
    try { await compileWork; } catch { /* Drain startup readers. */ }
    await controllerManager.dispose();
  };

  await stage('Preparing scene visibility and shadows…', 'culling');
  if (!earlyStatic) prepareStaticCity();
  city.splitRenderLayers(scene, [cameraSystem.camera]); // the sun cascades skip what does not cast
  // WebGL2 needs ordinary instance transforms, not WebGPU storage attributes.
  if (renderer.backend.isWebGPUBackend) scene.traverse(object => {
    if (object.isInstancedMesh && !object.instanceMatrix.isStorageInstancedBufferAttribute)
      object.instanceMatrix = new THREE.StorageInstancedBufferAttribute(object.instanceMatrix.array, 16);
  });
  // Keep the accepted pre-compile upload/release boundary for existing static city meshes; postponing that large
  // release until the first frame overlaps their CPU copies with shader compilation. New regional/proxy candidates
  // release only after native consumption, including later LODs. Core terrain keeps its CPU chunk data.
  // Light: 16-bit normalized normals and vertex colours for static geometry before the first upload
  // (`?vformats=0` keeps Float32).
  // QA: `?vformats=normal|color` applies one of the two only (road paint's own layout follows `normal`).
  const canvasCopies = releaseUploadedCanvases(renderer, scene, { search: params.toString(), light: worldTier.light }); // signs/atlases: 2D backing after upload
  // Canvas textures go up now, while the GPU process is idle (behind the geometry upload and the compiles they waited 2.2 s).
  if (params.get('texfirst') !== '0') canvasCopies.preloaded = uploadVisibleCanvasTextures(renderer, scene);
  if (!earlyStatic) releaseStaticCity();
  const geometryResidency = installSfGeometryResidency(renderer, scene, { search: params.toString() });
  const geometryCopies = { canvases: canvasCopies, vertexFormats,
    get attributes() { return initialCopies.attributes + geometryResidency.stats.attributes; },
    get bytes() { return initialCopies.bytes + geometryResidency.stats.bytes; },
    get rebuilds() { return geometryResidency.stats.rebuilds; },
    get restoredBytes() { return geometryResidency.stats.restoredBytes; }
  };
  ownedDisposals.push(() => geometryResidency.dispose());

  await stage('Setting up San Francisco fog, reflections and bloom…', 'effects');
  const scenePass = pass(scene, cameraSystem.camera);
  scenePass.renderTarget.storeMultisampledColorBuffer = false;
  // Selective NYC js/main.js@9c4cfc9 (runtime cf56976), lines 295–329:
  // reject matte rays, refine coarse hits, and keep blur off rejected surfaces.
  // Preserve SF's depth-based aerial fog and all existing pass/disposal owners.
  const ssrFade = smoothstep(360, 180, positionView.z.negate());
  const maxSSRRoughness = 0.75;
  const sceneMRT = mrt({ output, normal: normalView,
    metalRough: vec2(roughness.lessThan(maxSSRRoughness).select(metalness.mul(ssrFade), 0), roughness) });
  sceneMRT.setBlendMode('normal', new THREE.BlendMode(THREE.MaterialBlending));
  sceneMRT.setBlendMode('metalRough', new THREE.BlendMode(THREE.MaterialBlending));
  scenePass.setMRT(sceneMRT);
  const scenePassColor = scenePass.getTextureNode('output');
  const scenePassDepth = scenePass.getTextureNode('depth');
  const scenePassNormal = scenePass.getTextureNode('normal');
  const scenePassMetalRough = scenePass.getTextureNode('metalRough');
  const ssrPass = ssr(scenePassColor, scenePassDepth, scenePassNormal, {
    metalnessNode: scenePassMetalRough.r, roughnessNode: scenePassMetalRough.g, camera: cameraSystem.camera });
  ssrPass.resolutionScale = 0.5; ssrPass.blurQuality = 1;
  ssrPass.maxDistance.value = 42; ssrPass.thickness.value = 0.85;
  ssrPass.quality.value = 0.25; ssrPass.binaryRefine = true;
  ssrPass.intensity.value = 0.5; ssrPass.screenEdgeFadeBlack = true;
  const reflectionMask = scenePassMetalRough.r.greaterThan(0)
    .select(smoothstep(maxSSRRoughness, 0.55, scenePassMetalRough.g), 0);
  // NYC 4a88f17: three lazy effect graphs, shared MRT/scene/shadow ownership. Keep SF fog in all tiers.
  const graphics = createGraphicsQuality({
    shadow: lightingSystem.sunLight.shadow,
    createPipeline: quality => {
      const grade = city.createPostProcessing(renderer, scenePassColor,
        quality === 'high' ? ssrPass.mul(reflectionMask) : vec4(0),
        scenePassDepth, cameraSystem.camera, lightingSystem, { glow: quality !== 'low' });
      const pipeline = new THREE.RenderPipeline(renderer, grade.outputNode);
      return {
        pipeline, grade,
        applyTime: id => grade.applyPreset(id, lightingSystem.nightLookFor?.(id) ?? null),
        park() {
          grade.park();
          if (quality === 'high') ssrPass.setSize(32, 32);
        },
        dispose() { pipeline.dispose(); grade.dispose(); }
      };
    }
  });
  ownedDisposals.push(() => { graphics.dispose(); ssrPass.dispose(); scenePass.dispose(); });
  graphics.apply(graphicsPreference.value);
  // World matrices once per frame: three.js otherwise walks the whole scene graph again for every render of the
  // scene (the view and each sun cascade: three walks of ~4,400 objects, 2.4 ms of CPU a frame). Nothing moves an
  // object between those passes (the per-pass hooks only write instance buffers, draw ranges and visibility).
  scene.matrixWorldAutoUpdate = false;
  const renderPipeline = { render: () => { scene.updateMatrixWorld(); graphics.current.pipeline.render(); } };

  let titleScreen = null, gameMenu = null;
  let lifecycleReady = false, dirtyView = true, lastOwner = null, currentFps = 0;
  let windowFocused = document.hasFocus(), bookingSuspended = false;
  let lastTime = null, elapsed = 0, titleElapsed = 0, frameCount = 0, fpsTimer = 0, nextPlayerSave = 0, warmedUp = false;
  const cameraButtons = [...document.querySelectorAll('[data-camera]')];
  const timeButtons = [...document.querySelectorAll('[data-time]')];
  const viewPreferences = createViewPreferences({ cameraIds: CAMERA_PRESETS.map(p => p.id), timeIds: timeButtons.map(b => b.dataset.time) });
  const frameRatePreference = createFrameRatePreference();
  const framePacer = createFramePacer(frameRatePreference.value);
  const eucHud = new EucHud(document);
  const chaseHud = nemesis ? new SfChaseHud(document) : null;
  const gamepadControls = new GamepadControls(controllerManager, cameraSystem, {
    onCycleRider: step => gameMenu?.browse(step),
    onToggleMenu: openPauseAfterMap,
    onCycleCamera: cycleCamera,
    onToggleMap: () => mapSystem.toggleFullMap(!mapSystem.isFullMapOpen),
    onCloseMap: () => mapSystem.toggleFullMap(false),
    isMapOpen: () => owner() === 'map',
    onMapInput: (input, dt) => { if (!input.neutral) setPromptDevice('gamepad'); mapSystem.applyGamepadInput(input, dt); },
    onActivity: () => setPromptDevice('gamepad')
  });
  let promptDevice = touchControls.available ? 'touch' : 'keyboard';
  function setPromptDevice(device) {
    if (promptDevice === device) return;
    promptDevice = device; document.body.dataset.input = device;
    mapSystem.setInputDevice(device); renderControlHints();
  }
  function renderControlHints() {
    renderHudControls(document, promptDevice);
    mapSystem.layoutStatus?.();
  }
  let locationText = '';
  function renderLocation(label) {
    if (label === locationText) return;
    locationText = label;
    const [place, streets] = label.includes(' · ') ? label.split(' · ', 2)
      : label.includes(' & ') ? ['', label] : [label, ''];
    const nodes = [];
    if (place) {
      const element = document.createElement('div'); element.className = 'location-place'; element.textContent = place; nodes.push(element);
    }
    if (streets) {
      const row = document.createElement('div'); row.className = 'location-signs';
      for (const name of streets.split(' & ')) {
        const element = document.createElement('span'); element.className = 'street-sign'; element.textContent = name; row.append(element);
      }
      nodes.push(row);
    }
    document.getElementById('hud-location').replaceChildren(...nodes);
  }
  function selectCamera(id, snap = false, remember = true) {
    cameraSystem.setCameraPreset(id, snap);
    cameraButtons.forEach(button => {
      const selected = button.dataset.camera === cameraSystem.activePresetId;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    document.getElementById('hud-active-camera').textContent = cameraSystem.getActivePreset().name;
    if (remember) viewPreferences.setCamera(cameraSystem.getActivePreset().id);
    dirtyView = true; viewRevision++;
  }
  function cycleCamera(step) {
    const index = CAMERA_PRESETS.findIndex(p => p.id === cameraSystem.activePresetId);
    selectCamera(CAMERA_PRESETS[(index + step + CAMERA_PRESETS.length) % CAMERA_PRESETS.length].id, true);
  }
  function selectTime(id, remember = true) {
    lightingSystem.applyPreset(id); graphics.applyTime(lightingSystem.activePresetId);
    city.outerTraffic?.setHour(lightingSystem.activePresetId);
    timeButtons.forEach(button => {
      const selected = button.dataset.time === lightingSystem.activePresetId;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    if (remember) viewPreferences.setTime(lightingSystem.activePresetId);
    dirtyView = true; viewRevision++;
  }
  // Night look for QA tools (window app object only; no key, menu or HUD reaches it): flips without reload; camera,
  // placement, headlight, hour and traffic stay as they are.
  function selectNightLook(position) {
    nightLook = [0, 1, 2, 3].includes(position) ? position : 0;
    lightingSystem.setNightLook(hour => nightLookValues(nightLook, hour), setNightLookUniforms);
    graphics.applyTime(lightingSystem.activePresetId);
    dirtyView = true; viewRevision++;
    return nightLook;
  }
  function updateCommittedRider() {
    const entity = controllerManager.getActiveEntity();
    titleScreen?.setRider(entity.riderId);
    for (const id of ['hud-active-mode', 'rider-button-name']) document.getElementById(id).textContent = RIDERS[entity.riderId].name;
    savePlayerState(); // createPlayerState rejects writes until Ride authorizes them
  }
  function teleportTo(x, z, heading = Math.PI, referenceY = Infinity, policy = {}) {
    // lookUp and label are presentation only (camera aim, arrival cover): the placement request stays as it was.
    const { lookUp, label, ...placement } = policy;
    const destination = controllerManager.teleportActiveTo(x, z, heading, referenceY, placement);
    if (!destination.succeeded) return destination;
    controllerManager.resetInput(); touchControls.reset(); gamepadControls.reset();
    cameraSystem.resetForTeleport(); selectCamera('chase', true, false);
    // Keep the wheel on its dry departure while the stationary rider looks across the water.
    // Chase already recentres a manual orbit as soon as the rider moves.
    if(Number.isFinite(policy.orbitYaw))cameraSystem.orbitYawOffset=policy.orbitYaw;
    if(policy.frameSubject===true)cameraSystem.arrivalFraming=true;
    if(Number.isFinite(policy.orbitPitch)){cameraSystem.orbitPitchOffset=policy.orbitPitch;cameraSystem.arrivalPitch=true;}
    if(Number.isFinite(lookUp))cameraSystem.arrivalLookUp=lookUp;
    mapSystem.waypoint = { x: destination.x, z: destination.z, name: city.getLocationLabel(destination.x, destination.z) };
    dirtyView = true;
    // The map prepares its own arrivals behind its opaque modal (restoreMapView); every other teleport (the HUD's
    // Teleport list) is held behind a cover when its first picture would be visibly unfinished.
    if (!mapSystem.isFullMapOpen) beginArrivalHold(destination,
      heading + (policy.frameSubject === true && Number.isFinite(policy.orbitYaw) ? policy.orbitYaw : 0), label);
    return destination;
  }
  const mapSystem = new city.NYCMapSystem({ controllerManager, cameraSystem, trafficSystem,
    allBlocks: cityBlocks.allBlocks, onToggle: open => { syncLifecycle(); if (open) mapSystem.setInputDevice(promptDevice); }, onTeleport: teleportTo });
  mapSystem.beforeClose = () => restoreMapView().catch(error => { graphicsFailed(error); return false; });
  // Arrival hold (2026-12-02): an outer destination's street tiles come from a worker one at a time and its kerb cars
  // wait for them, so an uncovered teleport opened on bare kerbs for 0.7-1.3 s. Only what the arrival view shows counts:
  // outer kerb cars not yet prepared within 150 m in a 55-degree cone round the view, or 24 m all round (they wait for
  // their street tiles, so the street they stand on is published too). Missing street tiles alone do not raise it (a
  // critic found Twin Peaks and the Golden Gate viewpoint finished-looking without them); downtown cars, stretches out
  // of view and the phone world (no outer streets or kerb cars) never do. The cover needs ARRIVAL_CARS missing in view,
  // several frames of work, so it never blinks.
  // While held nothing renders and the game clock stands still; each frame does the map-open branch's work (street
  // tiles, 8 ms of parking). Bounded: the cover lifts after ARRIVAL_HOLD_MS regardless.
  const ARRIVAL_HOLD_MS = 1500, ARRIVAL_RANGE = 150, ARRIVAL_COS = Math.cos(55 * Math.PI / 180);
  const ARRIVAL_CARS = 12;
  let arrivalHold = null, arrivalCover = null, lastArrival = null;
  function arrivalMissing(at, yaw) {
    const dx = Math.sin(yaw), dz = Math.cos(yaw);
    return { cars: parked?.missingInView?.(at, dx, dz, ARRIVAL_RANGE, ARRIVAL_COS) ?? 0 };
  }
  function beginArrivalHold(at, yaw, label) {
    // The arrival frame's own work, done now: one street tile step and 12 ms of parking (sf-parked.js ARRIVAL_BUDGET).
    region.prepareStreets?.(at.x, at.z);
    if (region.streetReady?.(at.x, at.z) !== false) parked?.prepareAround(at, 12);
    const missing = arrivalMissing(at, yaw);
    lastArrival = { ...missing, shown: false, frames: 0 };
    if (missing.cars < ARRIVAL_CARS) { if (arrivalHold) endArrivalHold(); return; }
    if (!arrivalCover) {
      arrivalCover = document.createElement('div');
      arrivalCover.className = 'arrival-cover'; arrivalCover.setAttribute('aria-hidden', 'true');
      container.append(arrivalCover);
    }
    if (!label) { const name = city.getLocationLabel(at.x, at.z); label = name.includes(' · ') ? name.split(' · ', 1)[0] : name; }
    arrivalCover.textContent = label;
    arrivalCover.classList.add('is-on');
    lastArrival.shown = true;
    arrivalHold = { until: performance.now() + ARRIVAL_HOLD_MS, yaw };
  }
  function endArrivalHold() {
    arrivalHold = null; dirtyView = true;
    arrivalCover?.classList.remove('is-on');
  }

  async function openPauseAfterMap() {
    if (mapSystem.isFullMapOpen) await mapSystem.toggleFullMap(false);
    if (!stopped && !startup.failed) gameMenu?.openPause();
  }

  function parkMapTargets() {
    if (mapRenderWork || rendererBusy || mapClosing || mapTargetsParked) return;
    rendererBusy = true;
    const work = (async () => {
      try {
        await waitForRenderCompletion(renderer);
        if (stopped || startup.failed || !mapSystem.isFullMapOpen || mapClosing) return;
        scenePass.setSize(1, 1);
        graphics.current.park();
        mapTargetsParked = true;
      } finally {
        if (mapRenderWork === work) mapRenderWork = null;
        rendererBusy = false; scheduleViewportResize();
      }
    })();
    mapRenderWork = work;
    work.catch(graphicsFailed);
  }

  function restoreMapView() {
    if (mapRestoreWork) return mapRestoreWork;
    mapClosing = true;
    let parkedUntil = null;
    const restore = (async () => {
      if (mapRenderWork) await mapRenderWork;
      if (runtimeCompile) await runtimeCompile;
      // A resize/teleport/quality request during the fence invalidates that frame.
      // Render the newest view behind the still-opaque map before releasing input.
      do {
        if (stopped || startup.failed) return false;
        if (document.hidden || pageAway) {
          await new Promise(resolve => setTimeout(resolve, 50));
          continue;
        }
        applyViewportSize();
        graphics.apply(graphicsPreference.value);
        const revision = viewRevision;
        rendererBusy = true;
        const work = (async () => {
          cameraSystem.update(0, elapsed);
          const entity = controllerManager.getActiveEntity();
          entity.prepareView?.(performance.now());
          updateWorldView(elapsed);
          city.updateSceneCulling(cameraSystem.camera.position);
          renderPipeline.render();
          await waitForRenderCompletion(renderer);
        })();
        mapRenderWork = work;
        try { await work; } finally {
          if (mapRenderWork === work) mapRenderWork = null;
          rendererBusy = false;
        }
        if (stopped || startup.failed) return false;
        if (document.hidden || pageAway) continue;
        applyViewportSize();
        if (revision !== viewRevision) continue;
        const rider=controllerManager.getActiveEntity().position;
        if(region.streetReady?.(rider.x,rider.z)===false){
          await new Promise(resolve=>requestAnimationFrame(resolve));
          continue;
        }
        // Parked cars round a map arrival (sf-parked.js): the 3 x 3 stretches round the rider are prepared behind the
        // opaque map, a quarter of a second at most, so the street opens furnished. Outer stretches wait for their
        // street tile, which region.update publishes.
        if(parked && !parked.readyAround(rider)){
          parkedUntil??=performance.now()+250;
          while(performance.now()<parkedUntil){
            parked.prepareAround(rider,12);
            if(parked.readyAround(rider))break;
            await new Promise(resolve=>requestAnimationFrame(resolve));
            if(stopped || startup.failed)return false;
            region.update(cameraSystem.camera,elapsed,rider);
          }
          if (revision !== viewRevision) continue;
          // Not done in the quarter second (a player who closes the map at once): the arrival cover takes over from
          // the map, so the street still opens furnished.
          const view = cameraSystem.camera.getWorldDirection(new THREE.Vector3());
          beginArrivalHold(rider, Math.atan2(view.x, view.z), mapSystem.waypoint?.name);
        }
        mapTargetsParked = false;
        graphicsLimit.dataset.quality = graphics.value;
        graphicsLimit.removeAttribute('aria-busy');
        return true;
      } while (true);
    })();
    mapRestoreWork = restore.finally(() => { mapClosing = false; mapRestoreWork = null; });
    return mapRestoreWork;
  }
  mapSystem.chaser = nemesis; // The map reads only the officer's published presence and position.
  mapSystem.enabled = false;
  const lightNotice = worldTier.light ? document.getElementById('light-world-notice') : null;
  let lightNoticeUntil = 0;
  const lightBoundary = worldTier.light ? createLightBoundaryReturn(controllerManager, city.lightCoverage, () => {
    touchControls.reset(); gamepadControls.reset(); cameraSystem.resetForTeleport();
    lightNoticeUntil = elapsed + 4; dirtyView = true;
    lightNotice.textContent = 'Light world boundary — returned to your last safe ground.';
  }) : null;
  function owner() {
    return menuOwner({ failed: startup.failed || stopped, hidden: document.hidden, pageAway,
      booking: booking.active, menu: gameMenu?.isOpen, map: mapSystem.isFullMapOpen,
      title: !titleScreen || titleScreen.isOpen || !titleScreen.started });
  }
  let renderStats = null;
  function resetFramePacing() { framePacer.reset(); frameCount = fpsTimer = 0; renderStats?.reset(); }
  function resetFrameClock() { lastTime = null; resetFramePacing(); }
  function syncLifecycle() {
    const current = owner();
    const suspended = booking.active && (current !== 'booking' || !windowFocused || !document.hasFocus());
    const suspensionChanged = suspended !== bookingSuspended;
    bookingSuspended = suspended;
    bookingScreen?.setSuspended(suspended);
    audioSystem.setPaused(current !== 'riding' && (current !== 'booking' || suspended));
    if (suspensionChanged && lifecycleReady) resetFrameClock();
    if (current === lastOwner) return;
    startup.sessionState?.(current);
    lastOwner = current; dirtyView = true;
    if (lifecycleReady) resetFrameClock();
    const riding = current === 'riding';
    controllerManager.setInputEnabled(riding); controllerManager.resetInput();
    touchControls.setEnabled(riding); gamepadControls.setEnabled(riding); gamepadControls.reset();
    cameraSystem._clearPointers(); mapSystem.cancelGestures();
    mapSystem.enabled = riding || current === 'map';
  }
  function compileRider({ group }, { signal }) {
    const previous = runtimeCompile;
    const work = (async () => {
      if (previous) await previous;
      if (mapRenderWork) await mapRenderWork;
      if (signal.aborted || stopped) throw new DOMException('Compilation cancelled', 'AbortError');
      rendererBusy = true;
      renderStats?.reset();
      const target = renderer.getRenderTarget(), previousMRT = renderer.getMRT(), culled = [];
      try {
        scene.add(group);
        group.traverse(object => { if (object.frustumCulled) { culled.push(object); object.frustumCulled = false; } });
        renderer.setRenderTarget(scenePass.renderTarget); renderer.setMRT(sceneMRT);
        await renderer.compileAsync(group, cameraSystem.camera, scene);
      } finally {
        renderer.setMRT(previousMRT); renderer.setRenderTarget(target); group.removeFromParent();
        for (const object of culled) object.frustumCulled = true;
        rendererBusy = false; dirtyView = true; scheduleViewportResize();
      }
    })();
    runtimeCompile = work;
    work.finally(() => { if (runtimeCompile === work) runtimeCompile = null; }).catch(() => {});
    return work;
  }
  const riderSelection = new RiderSelection({ manager: controllerManager, audio: audioSystem, compile: compileRider,
    onCommit: () => { updateCommittedRider(); dirtyView = true; } });
  gameMenu = new GameMenu({ root: document.getElementById('game-menu'), riders: PLAYABLE_RIDERS, specs: RIDERS,
    getRider: () => controllerManager.getActiveEntity().riderId,
    canOpen: view => !startup.failed && !stopped && !document.hidden && !pageAway && !booking.active && !mapSystem.isFullMapOpen
      && !titleScreen?.preparing && (view === 'picker' || titleScreen?.started),
    onChange: () => { closePopovers(); titleScreen?.resetInput(); syncLifecycle(); },
    onConfirm: id => riderSelection.prepare(id), onCancel: () => riderSelection.cancel(),
    onActivity: () => setPromptDevice('gamepad'),
    // EUC Thrills' own chooser portraits: imported on the first opening of the picker, never at start-up.
    portraits: () => import('./rider-portraits.js').then(module => module.createRiderPortraits()),
    onReload: () => {
      savePlayerState(); riderSelection.cancel();
      const url = new URL(location.href); url.searchParams.set('rider', controllerManager.getActiveEntity().riderId);
      try { history.replaceState(history.state, '', url); } catch { /* Reload remains usable. */ }
      location.reload();
    },
    onLeave: () => { savePlayerState(); pageAway = true; riderSelection.cancel(); syncLifecycle(); location.replace(MAIN_MENU_URL); }
  });
  titleScreen = new TitleScreen({ root: document.getElementById('title-overlay'), riders: PLAYABLE_RIDERS,
    onRider: id => gameMenu.openPicker(id), onBrowse: step => gameMenu.browse(step),
    isBlocked: () => gameMenu.isOpen || stopped || pageAway,
    getRider: () => controllerManager.getActiveEntity().riderId, getRiderName: id => RIDERS[id].name,
    onActivity: () => setPromptDevice('gamepad'),
    onPrepareStart: () => riderSelection.prepare(controllerManager.getActiveEntity().riderId),
    onCancelStart: () => riderSelection.cancel(),
    onStart: () => {
      playerState.authorize(); cameraSystem.setTitleOrbit(false); selectCamera(viewPreferences.camera, true, false);
      setGameUIEnabled(true); syncLifecycle(); savePlayerState();
    }
  });
  stopRuntime = async () => {
    bookingScreen?.dispose(); // synchronous, before boot focuses Retry or waits on GPU readers
    trafficSystem.setPresentationClearance(null);
    clearBookingSpawnProtection();
    controllerManager.setInputEnabled(false); gamepadControls.setEnabled(false); touchControls.setEnabled(false);
    gameMenu.dispose(); titleScreen.dispose(); cameraSystem._clearPointers();
    if (mapSystem.isFullMapOpen) mapSystem.toggleFullMap(false, { immediate: true });
    mapSystem.enabled = false; setGameUIEnabled(false); audioSystem.dispose();
    await riderSelection.dispose();
    try { await mapRestoreWork; await mapRenderWork; } catch { /* Drain restoration before the active rig. */ }
    try { await compileWork; } catch { /* Active rig must survive startup compilation. */ }
    await controllerManager.dispose();
  };

  if (nemesis) {
    // Reject an unintended stacked floor even when the sampler finds a valid nearby elevation.
    function checkedBookingTeleport(x, z, heading, y, policy) {
      // The rider faces the desk. Intake only needs a stationary checked pose;
      // the 1.2 m ride-away corridor applies solely to the outside release.
      const intake = x === BOOKING_INTAKE.x && z === BOOKING_INTAKE.z;
      const checkedPolicy = { ...policy, departure: intake ? 0 : 1.2 };
      const preview = controllerManager.findTeleportPosition(x, z, heading, y, checkedPolicy);
      if (!preview || Math.abs(preview.y - y) > 0.5) return null;
      const result = controllerManager.teleportActiveTo(x, z, heading, y, checkedPolicy);
      if (result?.succeeded) {
        // The live world was checked before the controller committed. Protect the accepted
        // area from future pool spawns, including the first camera jump after a remote Skip.
        trafficSystem.setSpawnExclusions([
          { x: BOOKING_DESK.x, z: BOOKING_DESK.z, radius: 6 },
          { x, z, radius: 4 },
        ]);
        bookingSpawnProtected = true;
        bookingProtectedExit = { x, z };
      }
      return result;
    }
    const checkedManager = { teleportActiveTo: checkedBookingTeleport };
    const placement = createSfBookingPlacement({ manager: checkedManager, booking, chase: nemesis.director,
      intake: [BOOKING_INTAKE], release: BOOKING_RELEASE_SITES });
    // One conservative envelope covers all props, the complete posed officer and paddle,
    // lamp, exhaust and both torn-paper trajectories, including the gaps between them.
    // Check actual support, statics and current actors; never reserve an actor route.
    function stagingClear() {
      const s = Math.sin(BOOKING_DESK.heading), c = Math.cos(BOOKING_DESK.heading);
      const sampler = controllerManager.eucSampler;
      for (const [x, z, halfWidthMetres, halfLengthMetres, height] of [
        [BOOKING_DESK.x - c * 0.24 - s * 0.825, BOOKING_DESK.z + s * 0.24 - c * 0.825, 2.15, 1.475, 2.4],
      ]) {
        const ground = sampler.findPlacementTarget({ x, z, headingY: BOOKING_DESK.heading, referenceY: BOOKING_DESK.y,
          registeredSurfaceOnly: true, hull: { halfWidthMetres, halfLengthMetres, heightMetres: height } });
        if (!ground || Math.abs(ground.y - BOOKING_DESK.y) > 0.12) return false;
        // The prop group is level, not draped: refuse unsupported or steep corners.
        for (const u of [-halfWidthMetres, halfWidthMetres]) for (const v of [-halfLengthMetres, halfLengthMetres]) {
          const px = x + c * u + s * v, pz = z - s * u + c * v;
          const corner = sampler.sampleGround(px, pz, { normal: {} }, BOOKING_DESK.y);
          if (!corner || corner.offCourse || !Number.isFinite(corner.height)
            || Math.abs(corner.height - BOOKING_DESK.y) > 0.12) return false;
        }
        const body = { x, z, headingY: BOOKING_DESK.heading, halfWidthMetres, halfLengthMetres,
          minY: BOOKING_DESK.y - 0.6, maxY: BOOKING_DESK.y + height, floorY: ground.y, velocityX: 0, velocityZ: 0 };
        if (!sampler.isVolumeClear(body) || !dynamicWorld.canPlace({ reason: 'recover', body })) return false;
      }
      return true;
    }
    function finishBooking() {
      if (!placement.release()) return false;
      trafficSystem.setPresentationClearance(null);
      bookingClearancePending = false;
      bookingScene.end(); nemesis.hide(); // also retire an unstaged capture/Skip; release already set cooldown
      cameraSystem.setCinematic(null);
      controllerManager.resetInput(); touchControls.reset(); gamepadControls.reset();
      cameraSystem.resetForTeleport(); selectCamera('chase', true, false);
      bookingScreen.update(booking.state); syncLifecycle();
      container.focus({ preventScroll: true });
      savePlayerState(); // actual accepted outside pose, never the provisional coordinate
      dirtyView = true;
      return true;
    }
    bookingScreen = new BookingScreen({ root: document.getElementById('booking-overlay'), onRelease: finishBooking });
    // Kept on the screen owner to keep all transfer attempts behind one checked path.
    bookingScreen.transfer = () => {
      if (!stagingClear() || !placement.transfer()) return false;
      // Draw-only clearance for the temporary desk: walking, routes and physical bodies continue.
      // Pad the rotated stage envelope for pedestrian silhouettes, not just their centres.
      const s = Math.sin(BOOKING_DESK.heading), c = Math.cos(BOOKING_DESK.heading);
      const x = BOOKING_DESK.x - c * 0.24 - s * 0.825;
      const z = BOOKING_DESK.z + s * 0.24 - c * 0.825;
      const rx = Math.abs(c) * 2.15 + Math.abs(s) * 1.475 + 0.8;
      const rz = Math.abs(s) * 2.15 + Math.abs(c) * 1.475 + 0.8;
      trafficSystem.setPresentationClearance({ minX: x - rx, maxX: x + rx, minZ: z - rz, maxZ: z + rz });
      return true;
    };
  }

  function startBooking() {
    const entity = controllerManager.getActiveEntity();
    if (!booking.start(RIDERS[entity.riderId].name, nemesis.director.state.knockdowns)) return;
    closePopovers(); bookingScreen.update(booking.state); syncLifecycle();
  }

  function clearBookingSpawnProtection() {
    if (bookingSpawnProtected) trafficSystem.setSpawnExclusions();
    bookingSpawnProtected = false;
    bookingProtectedExit = null;
  }

  function retireBookingSpawnProtection(entity) {
    if (!bookingSpawnProtected || booking.active) return;
    const nearExit = p => bookingProtectedExit && Math.hypot(p.x - bookingProtectedExit.x, p.z - bookingProtectedExit.z) <= 100;
    // The just-completed traffic update covered the exit, or another checked teleport has
    // already taken the player elsewhere before that update could happen.
    if (nearExit(cameraSystem.currentPos) || !nearExit(entity.position)) {
      clearBookingSpawnProtection();
    }
  }

  function listen(target, name, callback, options) {
    target.addEventListener(name, callback, options);
    ownedDisposals.push(() => target.removeEventListener(name, callback, options));
  }
  const popovers = [...document.querySelectorAll('.popover[popover]')];
  const supportsPopover = typeof HTMLElement.prototype.togglePopover === 'function';
  function closePopovers() {
    if (supportsPopover) for (const pop of popovers) if (pop.matches(':popover-open')) pop.hidePopover();
  }
  for (const pop of popovers) listen(pop, 'beforetoggle', event => {
    const invoker = document.querySelector(`[popovertarget="${pop.id}"]`);
    invoker?.classList.toggle('is-open', event.newState === 'open');
    if (event.newState !== 'open') return;
    const anchor = document.getElementById(pop.dataset.anchor) || invoker;
    const align = document.getElementById(pop.dataset.align) || invoker;
    const rect = anchor.getBoundingClientRect();
    const aboveSpace = Math.max(0, rect.top - 20), belowSpace = Math.max(0, innerHeight - rect.bottom - 20);
    let above = pop.dataset.side === 'above';
    if ((above ? aboveSpace : belowSpace) < 160) above = aboveSpace > belowSpace;
    pop.style.display = 'block'; const width = pop.getBoundingClientRect().width; pop.style.removeProperty('display');
    pop.style.right = `${Math.max(8, Math.min(innerWidth - align.getBoundingClientRect().right, innerWidth - width - 8))}px`;
    pop.style.top = above ? 'auto' : `${rect.bottom + 8}px`;
    pop.style.bottom = above ? `${innerHeight - rect.top + 8}px` : 'auto';
    pop.style.maxHeight = `${above ? aboveSpace : belowSpace}px`;
  });
  for (const button of cameraButtons) listen(button, 'click', () => { selectCamera(button.dataset.camera, true); closePopovers(); });
  for (const button of timeButtons) listen(button, 'click', () => selectTime(button.dataset.time));
  listen(document.getElementById('cam-prev'), 'click', () => cycleCamera(-1));
  listen(document.getElementById('cam-next'), 'click', () => cycleCamera(1));
  listen(document.getElementById('btn-rider'), 'click', () => gameMenu.openPicker());
  listen(document.getElementById('btn-game-menu'), 'click', () => gameMenu.openPause());
  listen(document.getElementById('btn-open-map'), 'click', () => mapSystem.toggleFullMap(true));
  for (const button of document.querySelectorAll('[data-teleport]')) listen(button, 'click', () => {
    const destination = city.TELEPORT_LOCATIONS[button.dataset.teleport];
    if (destination) teleportTo(destination.x, destination.z, destination.heading, destination.y ?? Infinity,
      { departure: destination.exact === true ? destination.departure ?? 0 : 0, exact: destination.exact === true, orbitYaw: destination.orbitYaw, frameSubject: destination.frameSubject, orbitPitch: destination.orbitPitch, lookUp: destination.lookUp,
        label: destination.name ?? destination.landmark });
    closePopovers();
  });
  const fogSelect = document.getElementById('fog-preset');
  lightingSystem.setFogPreset(['clear', 'haze', 'marine'].includes(params.get('fog')) ? params.get('fog') : 'haze');
  fogSelect.value = lightingSystem.fogPreset;
  listen(fogSelect, 'change', () => { lightingSystem.setFogPreset(fogSelect.value); dirtyView = true; });
  const fpsLimit = document.getElementById('fps-limit'); fpsLimit.value = frameRatePreference.value;
  listen(fpsLimit, 'change', () => { if (frameRatePreference.set(fpsLimit.value)) { framePacer.set(frameRatePreference.value); resetFramePacing(); dirtyView = true; } });
  const resolutionLimit = document.getElementById('render-resolution'); resolutionLimit.value = resolutionPreference.value;
  listen(resolutionLimit, 'change', () => { if (resolutionPreference.set(resolutionLimit.value)) scheduleViewportResize(); });
  const graphicsLimit = document.getElementById('graphics-quality');
  graphicsLimit.value = graphicsPreference.value; graphicsLimit.dataset.quality = graphicsPreference.value;
  listen(graphicsLimit, 'change', () => {
    if (graphicsPreference.set(graphicsLimit.value)) {
      graphicsLimit.setAttribute('aria-busy', 'true');
       dirtyView = true; // Apply latest choice only, after compile ownership drains.
       viewRevision++;
    }
  });
  // Preserve native button/select activation. Deliberate canvas activation restores riding focus.
  for (const control of [fpsLimit, resolutionLimit, graphicsLimit, fogSelect]) {
    bindHudSelectFocus(control, () => controllerManager.resetInput(), listen);
  }
  // A second thumb's tap on a HUD, menu or map button gets no click from phone browsers while another finger is down.
  const secondFingerTaps = bindSecondFingerTaps(document, listen);
  for (const type of ['blur', 'resize', 'pagehide']) listen(window, type, () => secondFingerTaps.reset());
  listen(document, 'visibilitychange', () => { if (document.hidden) secondFingerTaps.reset(); });
  // Keep keyboard activation focus; return pointer-activated HUD buttons to riding input.
  listen(document, 'click', event => {
    const button = event.target instanceof Element ? event.target.closest('button') : null;
    if (button && event.detail > 0 && !button.closest('dialog, #title-overlay')
      && owner() === 'riding' && document.activeElement === button) button.blur();
  });
  const hudToggle = document.getElementById('btn-toggle-hud');
  listen(hudToggle, 'click', () => {
    const minimized = document.body.classList.toggle('hud-minimized');
    hudToggle.setAttribute('aria-pressed', String(minimized)); hudToggle.setAttribute('aria-label', minimized ? 'Show HUD' : 'Hide HUD');
    hudToggle.title = minimized ? 'Show the HUD [H]' : 'Clean view: hide the HUD [H]';
    if (minimized) closePopovers();
  });
  listen(window, 'keydown', event => {
    if (!city.isTypingInField(event)) setPromptDevice('keyboard');
    const current = owner();
    if (event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.isComposing
      || gameMenu.isOpen || !['riding', 'map'].includes(current) || city.isTypingInField(event)) return;
    if (!['Escape', 'KeyP'].includes(event.code) || current === 'map' && event.code === 'Escape') return;
    if (event.code === 'Escape' && supportsPopover && popovers.some(pop => pop.matches(':popover-open'))) return;
    event.preventDefault(); event.stopImmediatePropagation(); void openPauseAfterMap();
  }, true);
  listen(window, 'keydown', event => {
    if (owner() !== 'riding' || event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey
      || event.isComposing || city.isTypingInField(event) || event.target?.closest?.('button, a[href], [role="button"], [contenteditable]')) return;
    if (event.code === 'KeyC') gameMenu.openPicker();
    else if (event.code === 'Digit1' || event.code === 'Digit2') gameMenu.openPicker(PLAYABLE_RIDERS[Number(event.code.slice(5)) - 1]);
    else if (event.code === 'KeyV') cycleCamera(event.shiftKey ? -1 : 1);
    else if (event.code === 'KeyH') hudToggle.click();
    else if (event.code === 'KeyN') audioSystem.setEnabled(!audioSystem.enabled);
    else {
      const id = { Digit5: 'chase', Digit6: 'action', Digit7: 'pov', Digit8: 'fifthAve', Digit9: 'timesSquare', Digit0: 'chryslerGCT' }[event.code];
      if (id) selectCamera(id, true);
    }
  });
  listen(window, 'pointerdown', event => setPromptDevice(event.pointerType === 'touch' ? 'touch' : 'keyboard'), true);
  listen(window, 'pointermove', event => { if (event.pointerType === 'mouse' && mapSystem.isFullMapOpen) setPromptDevice('keyboard'); }, { passive: true });
  for (const type of ['pointerdown', 'wheel']) listen(renderer.domElement, type, event => {
    if (owner() !== 'riding') { event.preventDefault(); event.stopImmediatePropagation(); return; }
    if (type === 'pointerdown') container.focus({ preventScroll: true });
  }, { capture: true, passive: false });
  const suspendPage = () => {
    savePlayerState(); riderSelection.cancel(); titleScreen.cancelPreparation(); syncLifecycle(); resetFrameClock();
  };
  listen(document.getElementById('title-main-menu'), 'click', event => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    pageAway = true; suspendPage();
  });
  listen(window, 'pagehide', () => { pageAway = true; suspendPage(); });
  listen(window, 'pageshow', () => { pageAway = false; gameMenu.leaving = false; gameMenu.reset(); syncLifecycle(); resetFrameClock(); scheduleViewportResize(); });
  listen(document, 'visibilitychange', () => { if (document.hidden) suspendPage(); else { syncLifecycle(); resetFrameClock(); } });
  for (const type of ['blur', 'focus']) listen(window, type, () => {
    windowFocused = type === 'focus';
    controllerManager.resetInput(); touchControls.reset(); gamepadControls.reset(); cameraSystem._clearPointers();
    mapSystem.cancelGestures(); syncLifecycle(); resetFrameClock();
  });

  let resizePending = false;
  function applyViewportSize() {
    resizePending = false;
    if (startup.failed || stopped) return;
    if (rendererBusy) { viewRevision++; return; }
    const width = container.clientWidth, height = container.clientHeight;
    if (!(width > 0 && height > 0)) return;
    const hostChanged = width !== renderWidth || height !== renderHeight, scale = resolutionPreference.scale;
    if (hostChanged) {
      controllerManager.resetInput(); touchControls.reset(); gamepadControls.reset(); cameraSystem.onResize(width, height); mapSystem.cancelGestures();
    }
    if (hostChanged || scale !== renderScale) {
      renderer.setDrawingBufferSize(width, height, drawingBufferRatio(width, height, scale));
      renderWidth = width; renderHeight = height; renderScale = scale; dirtyView = true; viewRevision++;
    }
    document.documentElement.style.setProperty('--hud-content-top',
      `${Math.ceil(document.getElementById('hud-toolbar').getBoundingClientRect().bottom) + 12}px`);
    updateSoundButton();
    if (mapSystem.isFullMapOpen) { mapSystem.resizeFullCanvas(); mapSystem.renderFullMap(); }
  }
  function scheduleViewportResize() { if (!resizePending && !stopped) { resizePending = true; requestAnimationFrame(applyViewportSize); } }
  listen(window, 'resize', scheduleViewportResize);
  const observer = new ResizeObserver(scheduleViewportResize);
  observer.observe(container); observer.observe(document.getElementById('hud-toolbar'));
  ownedDisposals.push(() => observer.disconnect());
  scheduleViewportResize();
  document.body.dataset.mode = 'euc'; document.body.dataset.input = promptDevice;
  touchControls.setMode('euc'); touchControls.setEnabled(false);
  renderControlHints(); updateCommittedRider();
  selectCamera('chase', true, false); cameraSystem.setTitleOrbit(true); selectTime(viewPreferences.time, false);
  // Populate the retained city once without advancing its clocks. The title then freezes these
  // logical actor poses; shader warm-up sees the actual crowd/vehicle buffers, not uninitialized pools.
  cameraSystem.update(0, 0);
  trafficSystem.update(0, 0, cameraSystem.currentPos, controllerManager.getActiveEntity(), 'euc', cameraSystem.camera);
  highwayTraffic.update(0, cameraSystem.camera, controllerManager.getActiveEntity(), 'euc');
  transit.update(0);
  document.fonts?.ready.then(() => { if (!stopped) scheduleViewportResize(); });

  // Existing inspection API: ordinary runtime objects, no alternate simulation or test-only control path.
  window.__NYC_APP = { renderer, scene, renderPipeline, postFX: { scenePass, ssrPass, graphics,
      get bloomPass() { return graphics.current?.grade.bloomPass; }, get colorGrade() { return graphics.current?.grade; } },
    cityGrid, cityBlocks, quadtree: cityBlocks.quadtree, cullingStats, geometryCopies, region, bridges, gradeSeparation, roadNetwork, worldTier,
    trafficSystem, highwayTraffic, transit, parked, controllerManager, cameraSystem, touchControls, gamepadControls,
    lightingSystem, mapSystem, audioSystem, titleScreen, gameMenu, riderSelection, dynamicWorld,
    selectCamera, cycleCamera, selectTime, selectNightLook, get nightLook() { return nightLook; }, getFps: () => currentFps, ready: false,
    debug: { arrival: () => lastArrival, heightAt: (x, z) => city.Terrain.heightAt(x, z), groundAt: (x, z) => city.Terrain.groundAt(x, z),
      teleport: (x, z, heading = 180) => teleportTo(x, z, heading * Math.PI / 180), setTime: selectTime,
      streetLife: () => outerLamps?.stats() ?? null,
      stats: () => ({ fps: currentFps, calls: renderer.info.render.drawCalls ?? renderer.info.render.calls,
        triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures,
        terrain: cityGrid.terrain?.stats(), region: region.stats() }) } };

  let nemesisWarming = false;
  async function precompileShaders() {
    rendererBusy = true;
    const target = renderer.getRenderTarget(), previousMRT = renderer.getMRT(), culled = [];
    const temporary = bookingScene ? [[bookingScene.group, bookingScene.group.visible]] : [];
    // A daytime start hides the freeway lamp sprites; their first night visit
    // needs the same scene MRT as the cars. Include them in the existing warm-up.
    const lampFlares = scene.getObjectByName('HighwayLampFlares');
    if (pools?.representative) temporary.push([pools.representative, pools.representative.visible]);
    if (lampFlares) temporary.push([lampFlares, lampFlares.visible]);
    for (const object of outerLamps?.warmup ?? []) temporary.push([object, object.visible]);
    let compiled = false;
    try {
      await stage('Preparing reflections and bloom…', 'effects');
      scene.visible = false;
      try { renderPipeline.render(); } finally { scene.visible = true; }
      const player = controllerManager.getActiveEntity();
      nemesisWarming = !!nemesis?.beginWarmup(player.position.x, player.position.y, player.position.z, player.heading);
      // Far models and silhouettes that a module hides until its own distance update (which runs from the second frame,
      // or only while riding) are otherwise first drawn after the title: show every mesh hidden by its own flag under a
      // visible parent for the compile (2026-12-01: Murphy Windmill · far, Pacific edge · far silhouettes, the Golden
      // Gate site silhouettes). Hidden groups (LOD levels, night sets) keep their own warm-up rules.
      const listed = new Set(temporary.map(([object]) => object));
      scene.traverseVisible(parent => { for (const object of parent.children) {
        if (object.visible || listed.has(object) || !(object.isMesh || object.isPoints || object.isLine || object.isSprite)) continue;
        if (object.userData.shadowProxy || object.userData.sharesPipelineWith) continue;
        listed.add(object); temporary.push([object, false]);
      } });
      for (const [object] of temporary) object.visible = true;
      const jobs = [], byMaterial = new Map();
      scene.traverseVisible(object => {
        if (object.frustumCulled) { culled.push(object); object.frustumCulled = false; }
        if (!object.isMesh && !object.isLine && !object.isPoints && !object.isSprite) return;
        if (object.userData.sharesPipelineWith || object.userData.shadowProxy) return;
        if (object.isInstancedMesh || Array.isArray(object.material)) { jobs.push([object]); return; }
        let job = byMaterial.get(object.material);
        if (!job) { job = []; byMaterial.set(object.material, job); jobs.push(job); }
        job.push(object);
      });
      await stage(`Compiling scene shaders… 0 / ${jobs.length} batches`, 'compile', false);
      renderer.setRenderTarget(scenePass.renderTarget); renderer.setMRT(sceneMRT);
      // The clustered lights node adds its cluster compute's key to every lit material's cache key. It makes that
      // compute in its first real render, fitted to that render's target, and makes a new one whenever the target
      // outgrows its storage. Compiled before it, every lit material was built a second time in the first frame
      // (299 node graphs, 2.5 s on the Full world). Size the scene pass as its first render will (PassNode.updateBefore:
      // the drawing buffer) and make the grid now on that target (pinned three e27dfa9,
      // examples/jsm/tsl/lighting/ClusteredLightsNode.js `_initGrid`; `?gridfirst=0` leaves it to the first frame).
      const clusteredLights = renderer.lighting?.getNode?.(scene);
      if (params.get('gridfirst') !== '0' && typeof clusteredLights?._initGrid === 'function') {
        const size = renderer.getDrawingBufferSize(new THREE.Vector2());
        scenePass.setSize(size.width, size.height);
        clusteredLights._initGrid(renderer);
      }
      let next = 0, done = 0;
      const worker = async () => {
        while (!startup.failed && next < jobs.length) {
          const job = jobs[next++];
          for (const object of job) {
            await nextTask(); if (startup.failed) return;
            await renderer.compileAsync(object, cameraSystem.camera, scene);
          }
          if (startup.failed) return;
          done++; loadingStatus.textContent = `Compiling scene shaders… ${done} / ${jobs.length} batches`;
          setStageProgress(done / Math.max(1, jobs.length));
        }
      };
      // Drain every native compiler even if a peer fails; no early attachment/geometry disposal.
      // Touch devices (phones/tablets) run fewer concurrent native compiles: each in-flight pipeline holds compiler
      // memory in the GPU process, and iOS terminates a tab that crosses its memory limit during startup.
      const pool = matchMedia('(pointer: coarse)').matches ? 4 : 16;
      const results = await Promise.allSettled(Array.from({ length: pool }, worker));
      const failure = results.find(result => result.status === 'rejected');
      if (failure) throw failure.reason;
      compiled = true;
    } finally {
      if (!compiled && nemesisWarming) { nemesis.endWarmup(); nemesisWarming = false; }
      for (const [object, visible] of temporary) object.visible = visible;
      renderer.setMRT(previousMRT); renderer.setRenderTarget(target);
      for (const object of culled) object.frustumCulled = true;
      rendererBusy = false; scheduleViewportResize();
    }
  }
  startup.phase('shaders'); compileWork = precompileShaders(); await compileWork;
  if (startup.failed) return;
  startup.phase('first-frame'); await stage('Preparing shadows and the first frame…', 'firstFrame');
  renderStats = createRenderStats({ enabled: params.get('perf') === '1', renderer });
  if (renderStats) ownedDisposals.push(renderStats.dispose);
  lifecycleReady = true; syncLifecycle();

  function updateWorldView(viewTime) {
    pools?.update(cameraSystem.camera, lightingSystem.activePresetId, controllerManager.getActiveEntity().heading);
    parked?.update(controllerManager.getActiveEntity().position, lightingSystem.activePresetId, cameraSystem.camera);
    bridges.update(cameraSystem.camera);
    // Leave the near shadow caster visible for the first, unculled warm-up draw.
    if (warmedUp) {
      presidio?.update(cameraSystem.camera.position);
      woodland?.update(cameraSystem.camera);
      ggwest?.update(cameraSystem.camera);
      ocean?.update(cameraSystem.camera);
      postcard?.update(cameraSystem.camera);
      for(const lod of parkViewLevels)lod.update(cameraSystem.camera);
      promenade?.update(cameraSystem.camera.position);
    }
    region.update(cameraSystem.camera, viewTime, controllerManager.getActiveEntity().position);
    outerLamps?.update(lightingSystem.activePresetId, cameraSystem.camera, renderer.domElement.height);
    cityBlocks.update(cameraSystem.currentPos.x, cameraSystem.currentPos.z);
    streetDetails.update?.(cameraSystem.camera);
    lightingSystem.update(cameraSystem.currentPos, viewTime);
    cityGrid.terrain?.update(cameraSystem.camera.position, viewTime, controllerManager.getActiveEntity().position);
  }
  async function firstFrameComplete() {
    // A JS submission is insufficient. GPU rejection remains a startup failure.
    const device = renderer.backend.device;
    if (device) await device.queue.onSubmittedWorkDone();
    else {
      const gl = renderer.backend.gl;
      if (!gl || gl.isContextLost()) throw new Error('WebGL2 context was lost before the first frame completed.');
      gl.finish();
      if (gl.isContextLost()) throw new Error('WebGL2 context was lost while completing the first frame.');
    }
    if (startup.failed || stopped) return;
    titleScreen.show(); loadingOverlay.classList.add('hidden'); audioSystem.ready = true;
    if (params.get('audioprep') !== '0' && worldTier.light) audioSystem.prepareBuffers(); // see the first-frame note
    city.outerTraffic?.startPreparing(); // the outer street network builds in slices from here, off the path to the title
    setLoadingProgress(1); window.__NYC_APP.ready = true; startup.complete();
  }
  renderer.setAnimationLoop(now => {
    if (startup.failed || stopped) return;
    try {
      syncLifecycle();
      let current = owner();
      const rawDt = lastTime === null ? 0 : Math.max(0, (now - lastTime) / 1000); lastTime = now;
      let dt = arrivalHold ? 0 : Math.min(rawDt, 0.05);
      const ownerBeforeInput = current;
      if (current === 'menu') gameMenu.updateGamepad(dt);
      else if (current === 'title' && titleScreen.isOpen) titleScreen.update();
      else if (current === 'booking') bookingScreen.updateGamepad();
      else if (current === 'riding' || current === 'map') gamepadControls.update(dt);
      current = owner(); // a pad edge may change owner in this callback
      if (current !== ownerBeforeInput) dt = 0;
      renderStats?.setActive(current === 'riding' && !rendererBusy && windowFocused);
      if (current === 'hidden' || current === 'graphics' || rendererBusy) return;
      let riding = current === 'riding';
      const title = current === 'title';
      const entity = controllerManager.getActiveEntity();
      if (riding) {
        if(region.streetReady?.(entity.position.x,entity.position.z)===false)dt=0;
        elapsed += dt;
        if (streetDetails.signalClock) streetDetails.signalClock.value = elapsed;
        // Final logical actor poses reach native admission; city systems never push the rider mesh.
        trafficSystem.update(dt, elapsed, cameraSystem.currentPos, entity, 'euc', cameraSystem.camera);
        // Keep the exclusion through any old-camera frame; the first destination-focused
        // recycling pass is protected even when Skip releases directly from a remote district.
        retireBookingSpawnProtection(entity);
        highwayTraffic.update(dt, cameraSystem.camera, entity, 'euc'); transit.update(dt);
        controllerManager.update(dt, elapsed);
        lightBoundary?.update(elapsed);
      } else entity.update(0, controllerManager.keys);
      if (lightNotice) lightNotice.hidden = !riding || elapsed >= lightNoticeUntil;
      if (title) titleElapsed += dt;
      const viewTime = title ? titleElapsed : elapsed;
      if (riding || title || !warmedUp) cameraSystem.update(dt, viewTime);
      // The officer sees the final camera and player pose. A capture owns input and
      // persistence in this same callback, before any periodic save or render.
      if (nemesis && !booking.active) {
        const result = nemesis.update(dt, riding);
        if (result.captured) {
          startBooking(); current = owner(); riding = false; dt = 0;
        }
      }
      if (current === 'booking') {
        const bookingDt = bookingSuspended ? 0 : dt;
        if (bookingDt > 0) {
          elapsed += bookingDt;
          if (streetDetails.signalClock) streetDetails.signalClock.value = elapsed;
          trafficSystem.update(bookingDt, elapsed, cameraSystem.currentPos, entity, 'euc', cameraSystem.camera);
          bookingClearancePending = false;
          highwayTraffic.update(bookingDt, cameraSystem.camera, controllerManager.getActiveEntity(), 'euc');
          transit.update(bookingDt);
        }
        if (booking.update(bookingDt) === 'transfer') {
          if (bookingScreen.transfer()) {
            cameraSystem.resetForTeleport();
            // Traffic's draw buffers were packed before the stage clearance existed. Wait for
            // the next normal actor update before submitting the first staged view.
            bookingClearancePending = true;
            dirtyView = true;
          }
          else document.querySelector('#booking-overlay .booking-subtitle').textContent = 'Intake occupied. Retrying…';
        }
        const view = bookingScene.update(bookingDt, booking.state, cameraSystem.camera.aspect);
        if (view) { cameraSystem.setCinematic(view); cameraSystem.update(bookingDt, elapsed); }
        bookingScreen.update(booking.state);
      }
      mapSystem.update(); audioSystem.update(dt, elapsed, cameraSystem.camera, lightingSystem.activePresetId === 'midnight');
      eucHud.update(entity.controller, elapsed, promptDevice, entity.tricks?.label ?? ''); touchControls.setDown(entity.controller.crashed);
      if (nemesis) chaseHud.update(nemesis.hudView);
      if (riding && now >= nextPlayerSave) { savePlayerState(); nextPlayerSave = now + 5000; }
      if (mapSystem.isFullMapOpen) {
        // After a map arrival the destination's street tiles and parked cars are prepared while the map is still
        // open (the player is reading it), so closing it opens on a furnished street.
        const at = entity.position;
        if (parked && !mapClosing && !parked.readyAround(at)) { region.prepareStreets?.(at.x, at.z); parked.prepareAround(at, 8); }
        parkMapTargets(); return;
      }
      if (arrivalHold) {
        const at = entity.position;
        region.prepareStreets?.(at.x, at.z); parked?.prepareAround(at, 8);
        lastArrival.frames++;
        const missing = arrivalMissing(at, arrivalHold.yaw);
        if (missing.cars && performance.now() < arrivalHold.until) return;
        endArrivalHold();
      }
      const renderFrame = !bookingClearancePending && ((riding || title || current === 'booking')
        && framePacer.shouldRender(now) || dirtyView || (current === 'menu' && lightingSystem.streetFade) || !warmedUp);
      if (renderFrame) {
        graphics.apply(graphicsPreference.value);
        dirtyView = false; entity.prepareView?.(now); updateWorldView(elapsed);
        if (warmedUp) city.updateSceneCulling(cameraSystem.camera.position);
        if (!warmedUp) {
          const culled = [];
          scene.traverse(object => { if (object.frustumCulled && !object.userData.sharesPipelineWith) { culled.push(object); object.frustumCulled = false; } });
          try { renderPipeline.render(); } finally {
            for (const object of culled) object.frustumCulled = true;
            woodland?.update(cameraSystem.camera);
            postcard?.update(cameraSystem.camera);
            if (nemesisWarming) { nemesis.endWarmup(); nemesisWarming = false; }
          }
        }
        renderPipeline.render();
        renderStats?.submitted(now, riding);
        frameCount++;
        graphicsLimit.dataset.quality = graphics.value;
        graphicsLimit.removeAttribute('aria-busy');
        if (!warmedUp) {
          warmedUp = true; beginStage('Waiting for graphics to finish the first frame…', 'gpu');
          // Full: the city's sound buffers are synthesised from here, one per task, while the GPU finishes the first
          // frame, instead of in the Ride press (`?audioprep=0`: in the press, as before). Light starts on the title:
          // synthesising during this wait raised the phone world's start-up peak (2 of 3 loads, +200-350 MiB RSS).
          if (params.get('audioprep') !== '0' && !worldTier.light) audioSystem.prepareBuffers();
          firstFrameWork = firstFrameComplete();
          firstFrameWork.catch(graphicsFailed);
        }
      }
      fpsTimer += rawDt;
      if (fpsTimer >= 0.25) {
        currentFps = Math.round(frameCount / fpsTimer); frameCount = fpsTimer = 0;
        const fps = document.getElementById('hud-fps'); fps.textContent = String(currentFps); fps.className = frameRateHealth(currentFps, frameRatePreference.value);
        document.getElementById('hud-speed').textContent = formatSpeed(entity.speed, 'mph');
        document.getElementById('hud-speed-kmh').textContent = formatSpeed(entity.speed, 'kmh');
        document.getElementById('hud-speed-meter').style.transform = `scaleX(${Math.min(1, Math.abs(entity.speed) / Math.max(9, entity.controller.derivedTopSpeed))})`;
        document.body.classList.toggle('is-overspeed', entity.controller.overspeed > 0 && !entity.controller.crashed);
        renderLocation(city.getLocationLabel(entity.position.x, entity.position.z));
      }
    } catch (error) { graphicsFailed(error); }
  });
}
