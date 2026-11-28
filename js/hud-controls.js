// SF Spin-off: EUC Thrills — © 2026 VibezZzCoder — MIT.
// UI-only adaptation of NYC main.js @9c4cfc9: active-device hints and native select focus.
// No input polling, preparation, persistence or lifecycle ownership; main supplies its owned listener registry.
// bindSecondFingerTaps gives HUD, menu and map buttons the tap a phone browser drops for a second finger (SF's own
// version of the San Juan edition's rule).
const CONTROL_HINTS = {
  keyboard: [[['W', 'S'], 'Lean forward / back'], [['A', 'D'], 'Carve'], [['Space'], 'Hop'], [['Shift'], 'Crouch'],
    [['R'], 'Get up'], [['C'], 'Change rider'], [['P'], 'Menu'], [['M'], 'Map'], [['Drag'], 'Orbit']],
  gamepad: [[['RT', 'LT'], 'Lean forward / back'], [['LS'], 'Ride / steer'], [['A'], 'Hop'], [['X'], 'Crouch'],
    [['B'], 'Get up'], [['LB', 'RB'], 'Change rider'], [['View'], 'Menu'], [['Start'], 'Map'], [['RS'], 'Orbit'], [['Y'], 'Camera']],
  touch: []
};

/** Called only on startup / active-device changes, never per-frame. */
export function renderHudControls(doc, device) {
  if (!Object.hasOwn(CONTROL_HINTS, device)) return;
  const pad = device === 'gamepad', touch = device === 'touch';
  for (const key of doc.querySelectorAll('kbd[data-keyboard][data-gamepad]')) {
    const text = pad ? key.dataset.gamepad : key.dataset.keyboard;
    key.textContent = text;
    key.hidden = touch || !text;
    if (pad) key.dataset.pad = text; else delete key.dataset.pad;
  }
  for (const [id, title] of Object.entries({
    'btn-open-map': `Full San Francisco street map${touch ? '' : ` [${pad ? 'Start' : 'M'}]`}`,
    'minimap-card': `Open the full San Francisco street map${touch ? '' : ` [${pad ? 'Start' : 'M'}]`}`,
    'btn-rider': `Change rider${touch ? '' : ` [${pad ? 'LB / RB' : 'C'}]`}`,
    'btn-game-menu': `Pause / menu${touch ? '' : ` [${pad ? 'View' : 'P / Escape'}]`}`,
    'cam-menu-btn': `Camera${touch ? '' : ` [${pad ? 'Y' : 'V'} to cycle]`}`,
    'cam-next': `Next camera${touch ? '' : ` [${pad ? 'Y' : 'V'}]`}`,
    'cam-prev': !pad && !touch ? 'Previous camera [Shift+V]' : 'Previous camera',
    'close-fullmap-btn': `Close map${touch ? '' : ` [${pad ? 'B / Start' : 'M / Esc'}]`}`,
    'map-zoom-in': pad ? 'Zoom in [RT]' : 'Zoom in',
    'map-zoom-out': pad ? 'Zoom out [LT]' : 'Zoom out',
    'map-center-player': pad ? 'Center on player [X]' : 'Street view around you',
    'map-view-all': pad ? 'All of San Francisco [Y]' : 'All of San Francisco'
  })) {
    const button = doc.getElementById(id);
    if (button) button.title = title;
  }
  const guide = doc.getElementById('hud-controls-hint');
  if (!guide) return;
  guide.replaceChildren(...CONTROL_HINTS[device].map(([keys, action]) => {
    const item = doc.createElement('span');
    item.className = 'hint';
    for (const key of keys) {
      const cap = doc.createElement('kbd');
      cap.textContent = key;
      if (pad) cap.dataset.pad = key;
      item.appendChild(cap);
    }
    const label = doc.createElement('span');
    label.className = 'hint-label'; label.textContent = action;
    item.appendChild(label);
    return item;
  }));
}

/** Preserve native selects: release riding holds on focus, return pointer choices to riding,
 * but retain keyboard focus. `listen` is main's disposal-owned addEventListener wrapper. */
export function bindHudSelectFocus(control, resetInput, listen) {
  let pointerSelection = false;
  listen(control, 'focus', resetInput);
  listen(control, 'pointerdown', () => { pointerSelection = true; });
  listen(control, 'keydown', () => { pointerSelection = false; });
  listen(control, 'blur', () => { pointerSelection = false; });
  listen(control, 'change', () => {
    if (pointerSelection) control.blur();
    pointerSelection = false;
  });
}

// Buttons a second finger may tap; the booking (deliberate Skip / Back to riding rules) and touch controls never.
const SECOND_FINGER_SCOPE = '.hud, .popover, #game-menu, #fullmap-modal';
const SECOND_FINGER_SURFACE = '#game-menu, #fullmap-modal';
const SECOND_FINGER_EXCLUDED = '#booking-overlay, #touch-controls';

/** Phone browsers send pointerdown/pointerup but no click for a tap made while another finger is down (the stick
 * thumb), so the HUD, then Resume, the picker and the map's buttons ignored a second thumb. Such a touch tap on a
 * button in the HUD, its popovers, the game menu or the full map (never the booking or the touch controls) is
 * activated on release, exactly once, when it is a tap: within `hold` ms, never beyond `slop` px of its landing point
 * (coalesced points included), released over the button it landed on (a finger already down when a menu or the map
 * opened over it presses nothing there), no long-press menu on it. A finger landing on the menu's or map's own surface
 * that drags (pan, pinch, list scroll) owns the gesture until it lifts: every press down then or landing meanwhile is
 * void, as the map cancels a gesture a second finger joins; a surface finger at rest does not. Taking
 * one voids every other live press, so a resting finger presses nothing when it lifts and cannot take the focus (a
 * picker entry's highlight) back from the tapped button. A lone finger keeps the native
 * click. A trusted click within `echo` ms and 2 × `slop` px of an activated release, with no new contact since, is
 * that tap's late native click and is cancelled. Focus follows a native tap: focused, clicked, and blurred again
 * outside a `<dialog>` (as main does for pointer-clicked HUD buttons). State: one entry per live touch. `listen` is
 * main's disposal-owned addEventListener wrapper; main calls `reset()` on blur, resize, page hide. */
export function bindSecondFingerTaps(doc, listen, { slop = 12, echo = 400, hold = 1000, now = () => performance.now() } = {}) {
  const live = new Map(); // pointerId -> { button|null, surface, dragged, x, y, t, shared, void }
  let last = null; // activated release awaiting a possible native click
  const element = node => (node?.nodeType === 1 ? node : node?.parentElement) ?? null;
  const tappable = node => {
    const button = element(node)?.closest?.('button');
    return button && !button.disabled && button.closest(SECOND_FINGER_SCOPE) && !button.closest(SECOND_FINGER_EXCLUDED) ? button : null;
  };
  listen(doc, 'pointerdown', event => {
    last = null;
    if (event.pointerType !== 'touch') return;
    for (const press of live.values()) press.shared = true;
    const button = tappable(event.target);
    // A press landing while a surface drag is under way is void from the start: the pan or pinch owns the gesture.
    const dragging = [...live.values()].some(other => other.dragged);
    live.set(event.pointerId, { button, surface: !button && !!element(event.target)?.closest?.(SECOND_FINGER_SURFACE),
      dragged: false, x: event.clientX, y: event.clientY, t: now(), shared: live.size > 0, void: dragging });
  }, { capture: true, passive: true });
  listen(doc, 'pointermove', event => {
    const press = live.get(event.pointerId);
    if (!press || (!press.button && !press.surface) || (press.surface ? press.dragged : press.void)) return;
    const points = event.getCoalescedEvents?.() ?? [];
    if (![event, ...points].some(point => Math.hypot(point.clientX - press.x, point.clientY - press.y) > slop)) return;
    if (!press.surface) { press.void = true; return; }
    press.dragged = true; // until this finger lifts no press acts, whether already down or landing meanwhile
    for (const other of live.values()) other.void = true;
  }, { capture: true, passive: true });
  // Chromium focuses the element under a finger when it raises that finger's long-press menu, also for a finger only
  // resting while the other tapped; in the picker focus is the highlight. Track the focus before the latest change.
  let current = null, previous = null, taken = false;
  listen(doc, 'focusin', event => { previous = current; current = event.target; }, true);
  // A long-press menu voids only its own press: Chromium also raises one for the stick finger lifting mid-tap. After a
  // tap was taken in this gesture, focus that menu pulled to the element under its finger is put back.
  listen(doc, 'contextmenu', event => {
    const own = tappable(event.target);
    for (const [id, press] of live) if (id === event.pointerId || (own && press.button === own)) press.void = true;
    const pulled = doc.activeElement;
    if (!taken || !pulled || pulled !== current || !pulled.contains?.(element(event.target))) return;
    if (previous?.isConnected && !previous.disabled && previous.getClientRects?.().length) previous.focus({ preventScroll: true });
    else pulled.blur?.();
  }, true);
  const release = (event, completed) => {
    if (event.pointerType !== 'touch') return;
    const press = live.get(event.pointerId);
    live.delete(event.pointerId);
    if (!live.size) taken = false;
    if (!completed || !press?.button || !press.shared || press.void || now() - press.t > hold) return;
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > slop) return;
    if (tappable(doc.elementFromPoint?.(event.clientX, event.clientY)) !== press.button) return;
    for (const other of live.values()) other.void = true;
    taken = live.size > 0;
    last = { t: now(), x: event.clientX, y: event.clientY };
    const { button } = press;
    if (doc.activeElement !== button) button.focus?.({ preventScroll: true });
    button.click();
    if (!button.closest('dialog') && doc.activeElement === button) { button.blur(); current = null; }
  };
  listen(doc, 'pointerup', event => release(event, true), true);
  listen(doc, 'pointercancel', event => release(event, false), true);
  listen(doc, 'click', event => {
    if (!event.isTrusted || !last) return;
    const late = now() - last.t < echo && Math.hypot(event.clientX - last.x, event.clientY - last.y) <= 2 * slop;
    last = null;
    if (late) { event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);
  return { reset() { live.clear(); last = null; taken = false; current = previous = null; } };
}
