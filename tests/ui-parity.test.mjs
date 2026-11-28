// CPU/DOM-contract regressions only: these do not establish rendered layout or native browser focus behavior.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EucHud, formatSpeed } from '../js/euc-hud.js';
import { frameRateHealth } from '../js/frame-rate.js';
import { renderHudControls, bindHudSelectFocus, bindSecondFingerTaps } from '../js/hud-controls.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../css/style.css', import.meta.url), 'utf8');
const declarations = selector => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`${escaped}\\s*\\{([^}]+)\\}`));
  assert.ok(match, `CSS selector exists: ${selector}`);
  return match[1];
};

function element() {
  return { dataset: {}, children: [], textContent: '', hidden: false,
    style: { setProperty(key, value) { this[key] = value; } },
    appendChild(child) { this.children.push(child); },
    replaceChildren(...children) { this.children = children; } };
}
function documentFixture() {
  const nodes = new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => [id, element()]));
  const keys = [...html.matchAll(/<kbd[^>]*data-keyboard="([^"]*)"[^>]*data-gamepad="([^"]*)"[^>]*>/g)]
    .map(([, keyboard, gamepad]) => ({ ...element(), dataset: { keyboard, gamepad } }));
  return { nodes, keys, getElementById: id => nodes.get(id), querySelectorAll: () => keys,
    createElement: element, body: { classList: { toggle() {} } } };
}

test('both speed conversions and measured FPS health retain native telemetry semantics', () => {
  for (const speed of [10, -10]) {
    assert.equal(formatSpeed(speed, 'mph'), '22');
    assert.equal(formatSpeed(speed, 'kmh'), '36');
  }
  for (const speed of [-0, -0.1, NaN, Infinity]) {
    assert.equal(formatSpeed(speed, 'mph'), '0');
    assert.equal(formatSpeed(speed, 'kmh'), '0');
  }
  assert.equal(frameRateHealth(28, '30'), 'fps-ok');
  assert.equal(frameRateHealth(28, '60'), 'fps-bad');
  assert.equal(frameRateHealth(42, '120'), 'fps-warn');
});

test('real HUD model levels reach matching warning styles; crash clears tricks and names each get-up input', () => {
  const doc = documentFixture(), hud = new EucHud(doc);
  const node = id => doc.getElementById(`hud-${id}`);
  for (const [powerWarning, factor, level] of [['notice', .1, 'notice'], ['warn', .5, 'warn'], ['tiltBack', .9, 'critical']]) {
    hud.update({ powerWarning, overspeed: factor }, 1, 'keyboard', '180 → Fakie');
    assert.equal(node('warning').dataset.level, powerWarning);
    assert.equal(node('warning').hidden, false);
    assert.equal(node('overspeed').dataset.level, level);
    assert.match(declarations(`.overspeed-cue[data-level='${level}']`), /color:/);
    assert.match(css, new RegExp(`\\.power-cue\\[data-level='${powerWarning}'\\]`));
    assert.ok(parseFloat(node('overspeed').style['--beep-period']) > 0);
  }
  assert.equal(node('trick').textContent, 'Landed · 180 → Fakie');
  hud.update({ crashed: true, crashTime: .79 }, 2, 'keyboard');
  assert.equal(node('getup').hidden, true);
  for (const [device, key] of [['keyboard', 'R'], ['gamepad', 'B'], ['touch', 'GET UP']]) {
    hud.update({ crashed: true, crashTime: .8 }, 2, device);
    assert.equal(node('warning').hidden, true);
    assert.equal(node('overspeed').hidden, true);
    assert.equal(node('trick').hidden, true);
    assert.equal(node('getup').hidden, false);
    assert.equal(node('getup-key').textContent, key);
  }
  assert.equal(node('getup-key').dataset.pad, undefined, 'touch does not retain pad decoration');
  hud.update({}, 3, 'touch');
  assert.equal(node('getup').hidden, true);
});

test('HUD markup exposes one measured reading outside hidden branding and both speed units without flight-only CSS', () => {
  assert.equal([...html.matchAll(/id="hud-fps"/g)].length, 1);
  const fpsPanel = html.match(/<label class="panel fps-control"[\s\S]*?<\/label>/)[0];
  assert.match(fpsPanel, /Measured frame rate:[\s\S]*id="hud-fps"/);
  assert.match(fpsPanel, /aria-label="Frame rate"/);
  assert.doesNotMatch(html.match(/<div class="brand-subtitle">[^\n]+/)[0], /hud-fps/);
  assert.match(html, /id="hud-speed">0<\/span>[\s\S]*?mph[\s\S]*?id="hud-speed-kmh">0<\/span> km\/h/);
  assert.doesNotMatch(declarations('.gauge-alt'), /opacity:\s*0|display:\s*none|visibility:\s*hidden/);
  assert.doesNotMatch(css, /body\[data-mode='helicopter'\] \.gauge-alt/);
  assert.match(declarations('.gauge-alt'), /white-space:\s*nowrap/);
  assert.match(declarations('.fps-reading'), /line-height:\s*14px/);
  assert.match(declarations('body.hud-minimized .hud:not(.hud-top-right)'), /visibility:\s*hidden/);
  assert.match(declarations("body[data-input='touch'] .getup-prompt kbd"), /display:\s*inline-flex/);
  assert.match(declarations('.overspeed-cue'), /var\(--beep-period, 1s\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
});

test('active-device hints round-trip through SF map, camera, menu and radar bindings', () => {
  const doc = documentFixture();
  const guideText = () => doc.nodes.get('hud-controls-hint').children
    .map(item => item.children.map(child => child.textContent).join(' ')).join(' | ');
  renderHudControls(doc, 'gamepad');
  assert.match(doc.nodes.get('btn-open-map').title, /San Francisco.*Start/);
  assert.match(doc.nodes.get('cam-next').title, /Y/);
  assert.match(doc.nodes.get('btn-game-menu').title, /View/);
  assert.match(guideText(), /LB RB Change rider.*View Menu.*Start Map.*RS Orbit/);
  assert.ok(doc.keys.some(key => key.textContent === 'B / Start'));
  assert.ok(doc.keys.filter(key => key.dataset.keyboard === 'M').every(key => key.textContent === 'Start'));
  assert.ok(doc.keys.every(key => key.dataset.pad && !key.hidden));
  renderHudControls(doc, 'keyboard');
  assert.match(doc.nodes.get('cam-prev').title, /Shift\+V/);
  assert.match(guideText(), /C Change rider.*P Menu.*M Map.*Drag Orbit/);
  assert.ok(doc.keys.every(key => key.textContent === key.dataset.keyboard && !key.dataset.pad));
  renderHudControls(doc, 'touch');
  assert.equal(guideText(), '');
  assert.ok(doc.keys.every(key => key.hidden));
  assert.equal(doc.nodes.get('cam-next').title, 'Next camera');
  assert.equal(doc.nodes.get('btn-open-map').title, 'Full San Francisco street map');
});

test('select pointer changes release focus; keyboard changes and cancelled pointer sessions retain it', () => {
  const callbacks = new Map(); let resets = 0, blurs = 0;
  const dispatch = name => callbacks.get(name)?.();
  const control = { blur() { blurs++; dispatch('blur'); } };
  const listen = (target, name, callback) => { assert.equal(target, control); callbacks.set(name, callback); };
  bindHudSelectFocus(control, () => resets++, listen);
  dispatch('focus'); assert.equal(resets, 1);
  dispatch('pointerdown'); dispatch('change'); assert.equal(blurs, 1);
  dispatch('focus'); dispatch('keydown'); dispatch('change'); assert.equal(blurs, 1);
  dispatch('pointerdown'); dispatch('keydown'); dispatch('change'); assert.equal(blurs, 1);
  dispatch('pointerdown'); dispatch('blur'); dispatch('focus'); dispatch('change'); assert.equal(blurs, 1);
  // All registrations are owned by the host: removing them leaves no global/per-frame work behind.
  callbacks.clear(); dispatch('focus'); dispatch('change'); assert.equal(resets, 3);
});

// Second-finger taps: DOM fixture only. Real independent fingers are checked by the workspace Chromium tools.
function secondFingerFixture() {
  const handlers = new Map(), removed = [];
  let clock = 0;
  const doc = { activeElement: null, under: null, elementFromPoint() { return this.under; } };
  const listen = (target, name, callback) => { assert.equal(target, doc); handlers.set(name, callback); removed.push(name); };
  const fire = (name, event) => handlers.get(name)(event);
  // place: 'hud', 'popover', 'menu' (game menu <dialog>), 'map' (full map <dialog>), 'booking' (booking <dialog>),
  // 'touch' (touch controls), 'page' (anywhere else)
  const within = { hud: ['.hud'], popover: ['.popover'], menu: ['#game-menu', 'dialog'], map: ['#fullmap-modal', 'dialog'],
    booking: ['#booking-overlay', 'dialog'], touch: ['#touch-controls'], page: [] };
  const matches = (place, selector) => selector.split(',').some(part => within[place].includes(part.trim()));
  const button = (place = 'hud', name = place) => {
    const node = { nodeType: 1, name, disabled: false, clicks: 0, popover: null, open: false, focusedAtClick: null,
      click() { this.clicks++; this.focusedAtClick = doc.activeElement === this; if (this.popover) this.open = !this.open; },
      isConnected: true, getClientRects: () => [{}], contains: other => other === node,
      focus() { doc.activeElement = this; handlers.get('focusin')?.({ target: this }); },
      blur() { if (doc.activeElement === this) doc.activeElement = null; },
      closest(selector) { return selector === 'button' ? node : matches(place, selector) ? {} : null; } };
    return node;
  };
  const surface = place => ({ nodeType: 1, closest: selector => (selector === 'button' ? null : matches(place, selector) ? {} : null) });
  const stick = { nodeType: 1, closest: () => null };
  const touch = (id, target, x = 100, y = 100, pointerType = 'touch') => ({ pointerId: id, target, clientX: x, clientY: y, pointerType });
  let cancelled = 0;
  const click = (x, y) => ({ isTrusted: true, clientX: x, clientY: y, preventDefault() { cancelled++; }, stopImmediatePropagation() {} });
  const taps = bindSecondFingerTaps(doc, listen, { now: () => clock });
  const tap = (id, b, x = 300, y = 40) => { doc.under = b; fire('pointerdown', touch(id, b, x, y)); fire('pointerup', touch(id, b, x, y)); };
  return { doc, fire, button, surface, stick, touch, click, taps, tap, removed, cancelled: () => cancelled, at: t => { clock = t; }, now: () => clock };
}

test('a second finger\'s HUD tap acts once on release; a lone finger keeps its native click', () => {
  const f = secondFingerFixture(), menu = f.button('hud', 'menu');
  assert.deepEqual(f.removed.sort(), ['click', 'contextmenu', 'focusin', 'pointercancel', 'pointerdown', 'pointermove', 'pointerup'],
    'every listener goes through main\'s disposal-owned registry');
  f.tap(1, menu); assert.equal(menu.clicks, 0, 'a lone finger: the browser clicks');
  f.fire('pointerdown', f.touch(2, f.stick)); f.tap(3, menu);
  assert.equal(menu.clicks, 1); assert.equal(f.doc.activeElement, null, 'focus returns to riding');
  f.at(40); f.fire('click', f.click(300, 40)); assert.equal(f.cancelled(), 1, 'its late native click is cancelled once');
  f.fire('click', f.click(300, 40)); assert.equal(f.cancelled(), 1);
  // stick lifted before the button finger; button finger first and the stick joining during the press
  f.fire('pointerdown', f.touch(4, menu, 300, 40)); f.fire('pointerup', f.touch(2, f.stick));
  f.doc.under = menu; f.fire('pointerup', f.touch(4, menu, 300, 40)); assert.equal(menu.clicks, 2);
  f.fire('pointerdown', f.touch(5, menu, 300, 40)); f.fire('pointerdown', f.touch(6, f.stick));
  f.fire('pointerup', f.touch(5, menu, 300, 40)); assert.equal(menu.clicks, 3);
  f.at(1000); f.fire('click', f.click(300, 40)); assert.equal(f.cancelled(), 1, 'a click long after is intended');
  // mouse and pen; cancelled; released elsewhere; dragged off
  for (const type of ['mouse', 'pen']) { f.fire('pointerdown', f.touch(7, menu, 300, 40, type)); f.fire('pointerup', f.touch(7, menu, 300, 40, type)); }
  f.fire('pointerdown', f.touch(8, menu, 300, 40)); f.fire('pointercancel', f.touch(8, menu, 300, 40));
  f.fire('pointerdown', f.touch(9, menu, 300, 40)); f.doc.under = f.stick; f.fire('pointerup', f.touch(9, menu, 301, 40)); f.doc.under = menu;
  f.fire('pointerdown', f.touch(10, menu, 300, 40)); f.fire('pointerup', f.touch(10, menu, 340, 40));
  assert.equal(menu.clicks, 3);
  // after reset (blur, rotation, page hide) a lone tap is single again
  f.taps.reset(); f.tap(11, menu); assert.equal(menu.clicks, 3);
});

test('second-finger taps: quick repeats act, resting fingers, long presses and drags back do not', () => {
  const f = secondFingerFixture(), camera = f.button('hud', 'camera'), sound = f.button('hud', 'sound');
  f.fire('pointerdown', f.touch(1, f.stick));
  f.tap(2, camera); f.at(120); f.tap(3, camera); assert.equal(camera.clicks, 2, 'two quick taps while steering act twice');
  f.fire('pointerup', f.touch(1, f.stick)); f.at(200);
  f.tap(4, camera); f.fire('click', f.click(300, 40)); assert.equal(f.cancelled(), 0, 'a new contact keeps its own click');
  assert.equal(camera.clicks, 2);
  // a finger resting on Sound while Camera is tapped presses nothing when it lifts
  f.taps.reset(); f.fire('pointerdown', f.touch(5, sound, 200, 100)); f.tap(6, camera);
  f.doc.under = sound; f.fire('pointerup', f.touch(5, sound, 200, 100));
  assert.equal(camera.clicks, 3); assert.equal(sound.clicks, 0);
  // long-press menu; long hold; a drag away and back, also inside coalesced points; a small wobble still counts
  f.taps.reset(); f.fire('pointerdown', f.touch(7, f.stick)); f.doc.under = sound;
  f.fire('pointerdown', f.touch(8, sound, 200, 100)); f.fire('contextmenu', { pointerId: 8, target: sound }); f.fire('pointerup', f.touch(8, sound, 200, 100));
  // the stick finger's own context menu, raised as it lifts mid-tap, leaves the button press armed
  f.fire('pointerdown', f.touch(13, sound, 200, 100)); f.fire('contextmenu', { pointerId: 7, target: f.stick });
  f.fire('pointerup', f.touch(7, f.stick)); f.fire('pointerup', f.touch(13, sound, 200, 100));
  assert.equal(sound.clicks, 1, 'stick lifted first: still a tap');
  f.fire('pointerdown', f.touch(14, f.stick));
  f.fire('pointerdown', f.touch(9, sound, 200, 100)); f.at(f.now() + 1200); f.fire('pointerup', f.touch(9, sound, 200, 100));
  f.fire('pointerdown', f.touch(10, sound, 200, 100)); f.fire('pointermove', f.touch(10, sound, 150, 100));
  f.fire('pointermove', f.touch(10, sound, 200, 100)); f.fire('pointerup', f.touch(10, sound, 200, 100));
  f.fire('pointerdown', f.touch(11, sound, 200, 100));
  f.fire('pointermove', { ...f.touch(11, sound, 201, 100), getCoalescedEvents: () => [f.touch(11, sound, 230, 100)] });
  f.fire('pointerup', f.touch(11, sound, 201, 100));
  assert.equal(sound.clicks, 1);
  f.fire('pointerdown', f.touch(12, sound, 200, 100)); f.fire('pointermove', f.touch(12, sound, 204, 103));
  f.fire('pointerup', f.touch(12, sound, 204, 103)); assert.equal(sound.clicks, 2);
});

test('second-finger taps reach popovers, the game menu and the map; never the booking or the touch controls', () => {
  const f = secondFingerFixture(), teleport = f.button('hud', 'teleport');
  teleport.popover = 'teleport-popover';
  f.fire('pointerdown', f.touch(1, f.stick));
  f.tap(2, teleport); assert.equal(teleport.open, true, 'click() runs the native popover activation');
  assert.equal(f.doc.activeElement, null, 'HUD buttons end unfocused, as main leaves them after a tap');
  let id = 3;
  for (const place of ['popover', 'menu', 'map']) {
    const b = f.button(place); f.tap(id++, b);
    assert.equal(b.clicks, 1, `${place} acts`); assert.equal(b.focusedAtClick, true, `${place} focused before its click`);
    assert.equal(f.doc.activeElement === b, place !== 'popover', `${place}: focus afterwards as after a native tap`);
  }
  for (const place of ['booking', 'touch', 'page']) { const other = f.button(place); f.tap(id++, other); assert.equal(other.clicks, 0, place); }
  const off = f.button('menu', 'disabled'); off.disabled = true; f.tap(id++, off); assert.equal(off.clicks, 0);
  // The booking's Skip and Back to riding live in its own <dialog>, which is excluded by id.
  assert.match(html, /<dialog id="booking-overlay"[^>]*>\s*<button id="booking-skip"/);
});

test('second-finger taps: Resume with the stick down, the stick lifting afterwards, the next HUD tap and map gestures', () => {
  const f = secondFingerFixture(), menu = f.button('hud', 'menu'), resume = f.button('menu', 'resume');
  const sound = f.button('hud', 'sound'), entry = f.button('menu', 'entry'), close = f.button('map', 'close');
  f.fire('pointerdown', f.touch(1, f.stick));
  f.tap(2, menu, 244, 765); f.at(150); f.tap(3, resume, 195, 540);
  assert.equal(menu.clicks, 1); assert.equal(resume.clicks, 1);
  f.doc.under = sound; f.fire('pointerup', f.touch(1, f.stick)); assert.equal(sound.clicks, 0, 'the stick thumb lifting presses nothing');
  f.at(260); f.tap(4, sound, 300, 40); f.fire('click', f.click(300, 40));
  assert.equal(f.cancelled(), 0, 'the next lone HUD tap keeps its own click'); assert.equal(sound.clicks, 0);
  // a finger on a HUD button when the menu opened over it presses nothing in the menu
  f.fire('pointerdown', f.touch(5, f.stick)); f.doc.under = sound; f.fire('pointerdown', f.touch(6, sound, 195, 540));
  f.doc.under = resume; f.fire('pointerup', f.touch(6, sound, 195, 540)); assert.equal(resume.clicks, 1); assert.equal(sound.clicks, 0);
  f.tap(7, entry); f.tap(8, close); assert.equal(entry.clicks, 1); assert.equal(close.clicks, 1);
  // a pan or pinch on the map's surface voids a finger resting on a map button; the stick thumb wiggling does not
  const zoom = f.button('map', 'zoom'), chart = f.surface('map');
  f.fire('pointerdown', f.touch(9, zoom, 360, 400)); f.fire('pointerdown', f.touch(10, chart, 200, 400));
  f.fire('pointermove', f.touch(10, chart, 240, 420)); f.doc.under = zoom; f.fire('pointerup', f.touch(9, zoom, 360, 400));
  assert.equal(zoom.clicks, 0); f.fire('pointerup', f.touch(10, chart, 240, 420));
  f.fire('pointermove', f.touch(5, f.stick, 140, 140)); f.tap(11, zoom, 360, 400); assert.equal(zoom.clicks, 1);
});

test('second-finger taps: a pan on the map owns the gesture until it lifts; a resting chart finger or the stick does not', () => {
  const f = secondFingerFixture(), result = f.button('map', 'result'), zoom = f.button('map', 'zoom'), chart = f.surface('map');
  const pan = (id, x) => f.fire('pointermove', f.touch(id, chart, x, 400));
  // the critic's order: pan under way, result pressed, pan goes on, result lifted before the panning finger
  f.fire('pointerdown', f.touch(1, chart, 200, 400)); pan(1, 225); f.tap(2, result, 200, 100); pan(1, 250); f.fire('pointerup', f.touch(1, chart, 250, 400));
  f.fire('pointerdown', f.touch(3, chart, 200, 400)); pan(3, 225); f.tap(4, zoom, 360, 400); f.fire('pointerup', f.touch(3, chart));
  assert.equal(result.clicks, 0); assert.equal(zoom.clicks, 0);
  // result first then the pan; the panning finger lifting before the result finger
  f.fire('pointerdown', f.touch(5, result, 200, 100)); f.fire('pointerdown', f.touch(6, chart, 200, 400)); pan(6, 240);
  f.fire('pointerup', f.touch(6, chart, 240, 400)); f.doc.under = result; f.fire('pointerup', f.touch(5, result, 200, 100));
  assert.equal(result.clicks, 0);
  // a chart finger voided by an earlier tap that pans afterwards still owns the gesture
  f.fire('pointerdown', f.touch(7, chart, 200, 400)); f.tap(8, zoom, 360, 400); assert.equal(zoom.clicks, 1);
  pan(7, 240); f.tap(9, result, 200, 100); f.fire('pointerup', f.touch(7, chart, 240, 400)); assert.equal(result.clicks, 0);
  // a resting chart finger is just another finger; the stick moving does not void HUD or menu taps
  f.fire('pointerdown', f.touch(10, chart, 200, 400)); f.tap(11, result, 200, 100); f.fire('pointerup', f.touch(10, chart));
  assert.equal(result.clicks, 1);
  const menu = f.button('hud', 'menu'), resume = f.button('menu', 'resume');
  f.fire('pointerdown', f.touch(12, f.stick, 100, 600)); f.fire('pointermove', f.touch(12, f.stick, 100, 560));
  f.tap(13, menu, 244, 765); f.fire('pointermove', f.touch(12, f.stick, 130, 540)); f.tap(14, resume, 195, 540);
  assert.equal(menu.clicks, 1); assert.equal(resume.clicks, 1);
});

test('second-finger taps: a resting finger cannot pull the focus (picker highlight) back from the tapped button', () => {
  const f = secondFingerFixture(), cool = f.button('menu', 'cool'), red = f.button('menu', 'red');
  const longPress = (b, id) => { b.focus(); f.fire('contextmenu', { pointerId: id, target: b }); };
  f.fire('pointerdown', f.touch(1, cool, 100, 300)); f.tap(2, red, 100, 400);
  assert.equal(f.doc.activeElement, red); longPress(cool, 1); assert.equal(f.doc.activeElement, red, 'focus back on the tapped entry');
  f.doc.under = cool; f.fire('pointerup', f.touch(1, cool, 100, 300)); assert.equal(cool.clicks, 0);
  f.fire('pointerdown', f.touch(3, cool, 100, 300)); longPress(cool, 3); f.fire('pointerup', f.touch(3, cool, 100, 300));
  assert.equal(f.doc.activeElement, cool, 'a lone long press keeps today\'s highlight');
  const sound = f.button('hud', 'sound'), cam = f.button('hud', 'cam');
  f.fire('pointerdown', f.touch(4, sound, 200, 100)); f.tap(5, cam);
  assert.equal(f.doc.activeElement, null); longPress(sound, 4); assert.equal(f.doc.activeElement, null);
  f.fire('pointerup', f.touch(4, sound, 200, 100)); assert.equal(sound.clicks, 0);
});

test('main binds second-finger taps once through its registry and resets them on blur, resize and page hide', () => {
  const main = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
  assert.equal(main.split('bindSecondFingerTaps(document, listen)').length, 2);
  assert.match(main, /for \(const type of \['blur', 'resize', 'pagehide'\]\) listen\(window, type, \(\) => secondFingerTaps\.reset\(\)\);/);
});
