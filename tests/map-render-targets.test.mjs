// Execute the production host transition closures with independently held readers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const main = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
const start = main.indexOf('  function parkMapTargets()');
const end = main.indexOf('  mapSystem.chaser =', start);
assert.ok(start > 0 && end > start);
function fixture() {
  const calls = [], readers = [];
  const document = { hidden: false };
  const mapSystem = { isFullMapOpen: true };
  const env = { document, mapSystem, renderer: {},
    waitForRenderCompletion: () => new Promise(resolve => readers.push(resolve)),
    scenePass: { setSize: (...size) => calls.push(['park-scene', ...size]) },
    graphics: { current: { park: () => calls.push('park-effects') }, value: 'medium', apply: () => calls.push('quality') },
    graphicsPreference: { value: 'medium' },
    graphicsLimit: { dataset: {}, removeAttribute() {} },
    scheduleViewportResize: () => calls.push('schedule-resize'),
    applyViewportSize: () => calls.push('resize'),
    graphicsFailed: error => { throw error; },
    cameraSystem: { camera: { position: {} }, update: () => calls.push('camera') },
    controllerManager: { getActiveEntity: () => ({ position: { x: 0, z: 0 }, prepareView: () => calls.push('prepare') }) },
    region: { streetReady: () => true }, parked: null,
    updateWorldView: () => calls.push('world'),
    city: { updateSceneCulling: () => calls.push('cull') },
    renderPipeline: { render: () => calls.push('render') }
  };
  const f = new Function(...Object.keys(env), `
    let mapRenderWork=null,mapRestoreWork=null,mapTargetsParked=false,mapClosing=false,viewRevision=0;
    let rendererBusy=false,stopped=false,pageAway=false,runtimeCompile=null,elapsed=12;
    const startup={failed:false};
    ${main.slice(start, end)}
    return {parkMapTargets,restoreMapView,change:()=>viewRevision++,stop:()=>stopped=true,
      busy:v=>rendererBusy=v,compile:v=>runtimeCompile=v,
      state:()=>({parked:mapTargetsParked,busy:rendererBusy,closing:mapClosing})};
  `)(...Object.values(env));
  return { ...f, calls, readers, document, mapSystem };
}
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

test('parking waits for submitted readers and never mutates a compiler-owned renderer', async () => {
  const f = fixture(); f.busy(true); f.parkMapTargets();
  assert.deepEqual(f.calls, []); assert.equal(f.readers.length, 0);
  f.busy(false); f.parkMapTargets(); f.parkMapTargets();
  assert.equal(f.readers.length, 1); assert.deepEqual(f.calls, []);
  f.readers.shift()(); await settle();
  assert.deepEqual(f.calls, [['park-scene', 1, 1], 'park-effects', 'schedule-resize']);
  assert.deepEqual(f.state(), { parked: true, busy: false, closing: false });
});

test('closing during parking drains that reader, shares restore, and retries a changed view before reveal', async () => {
  const f = fixture(); f.parkMapTargets();
  const close = f.restoreMapView(); assert.equal(f.restoreMapView(), close);
  f.readers.shift()(); await settle();
  assert.ok(!f.calls.includes('park-effects'), 'close supersedes uncommitted parking');
  assert.equal(f.calls.filter(c => c === 'render').length, 1);
  assert.equal(f.state().busy, true);
  f.change(); f.readers.shift()(); await settle();
  assert.equal(f.calls.filter(c => c === 'render').length, 2, 'changed view must complete another frame');
  f.readers.shift()(); assert.equal(await close, true);
  assert.deepEqual(f.state(), { parked: false, busy: false, closing: false });
});

test('restore waits for compile; hidden completion keeps map ownership until visible; terminal stop cancels reveal', async () => {
  const f = fixture(); let compiled;
  f.compile(new Promise(resolve => { compiled = resolve; }));
  const close = f.restoreMapView(); await settle(); assert.equal(f.calls.length, 0);
  compiled(); await settle(); assert.ok(f.calls.includes('render'));
  f.document.hidden = true; f.readers.shift()(); await settle();
  assert.equal(f.state().closing, true);
  f.stop(); assert.equal(await close, false);
  assert.equal(f.calls.filter(c => c === 'render').length, 1);
});
