// The picker's rider portraits: the generated chooser drawings (js/euc/ui/riderPortraits.js), the three supplied marks,
// the module's place outside the start-up graph, the page helper (js/rider-portraits.js) and the picker's wiring
// (js/game-menu.js), against stand-in documents. Rendering and native layout are checked in Chromium separately.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { PORTRAITS, MARKS, MARK_IMAGES, PORTRAIT_VIEWBOX } from '../js/euc/ui/riderPortraits.js';
import { PLAYABLE_RIDERS, RIDERS } from '../js/euc-roster.js';
import { createRiderPortraits, base64Bytes } from '../js/rider-portraits.js';
import { GameMenu } from '../js/game-menu.js';

const read = rel => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const manifest = JSON.parse(read('js/euc/MANIFEST.json'));
const tick = () => new Promise(resolve => setImmediate(resolve));
const walk = (rows, visit) => { for (const row of rows) { visit(row); if (row[2]) walk(row[2], visit); } };
const TAGS = new Set(['path', 'g', 'rect', 'circle', 'ellipse', 'mark']);
const ATTRIBUTES = new Set(['d', 'fill', 'opacity', 'stroke', 'stroke-width', 'stroke-linecap', 'x', 'y', 'width', 'height',
  'rx', 'ry', 'cx', 'cy', 'r']);
// Elements of each original drawing, its root svg included (src/ui/menus.ts at the pinned base commit).
const ELEMENTS = { 'cool-rider': 7, trollina: 18, 'red-rider': 10, adonisb2: 11, 'maribel-vargas': 15, 'wheel-in-motion': 16,
  drunkard: 21, 'flo-with-zo': 10, 'seal-on-a-wheel': 15, wyldist: 17, gnarwheel: 17 };

test('eleven playable riders, each the original chooser drawing element for element; the officer has none', () => {
  assert.deepEqual(Object.keys(PORTRAITS), [...PLAYABLE_RIDERS]);
  assert.equal(PORTRAIT_VIEWBOX, '0 0 96 96');
  for (const id of PLAYABLE_RIDERS) {
    let count = 1;
    walk(PORTRAITS[id], ([tag, attributes, children]) => {
      count++;
      assert.ok(TAGS.has(tag), `${id}: ${tag}`);
      for (const [name, value] of Object.entries(attributes)) {
        assert.ok(ATTRIBUTES.has(name), `${id}: ${name}`);
        if (typeof value === 'string') assert.doesNotMatch(value, /[:()<>]|url|style/i, `${id}: ${name}`);
      }
      if (children) assert.equal(tag, 'g');
    });
    assert.equal(count, ELEMENTS[id], id);
  }
  assert.ok(!('cop' in PORTRAITS));
});

test('recorded with origins and hashes; 108 modules, 42 eager / 66 deferred; the portraits are deferred and unreachable from start-up', () => {
  assert.equal(Object.keys(manifest.files).length, 108);
  assert.equal(manifest.eager.length, 42);
  assert.equal(manifest.deferred.length, 66);
  const entry = manifest.files['ui/riderPortraits.js'];
  assert.equal(entry.outputSha256, sha(readFileSync(new URL('../js/euc/ui/riderPortraits.js', import.meta.url))));
  assert.equal(entry.source, null);
  assert.deepEqual(entry.derivedFrom.map(origin => origin.source),
    ['src/ui/menus.ts', 'src/data/mvLogoAsset.ts', 'src/data/wimLogoAsset.ts', 'src/data/gnarwheelLogoAsset.ts']);
  assert.equal(entry.derivedFrom[0].sourceSha256, 'a5adad37dafbf8fc3b807e4778b6546b00e22e79b47ed3f0c3b1a34b963e0d8f');
  assert.match(read('js/euc/ui/riderPortraits.js'), /^\/\/ Vendored by tools\/vendor-euc\.mjs from VibezZzCoder\/EUC-thrills@5f45fff generated boundary/);
  assert.ok(manifest.deferred.includes('ui/riderPortraits.js') && !manifest.eager.includes('ui/riderPortraits.js'));
  // Walk the eager generated graph's static imports: the portraits and the logo modules stay out of it; no eager module
  // names the portraits at all (so no lazy import of them either).
  const seen = new Set(), queue = [...manifest.eager];
  while (queue.length) {
    const file = queue.shift();
    if (seen.has(file)) continue;
    seen.add(file);
    for (const [, spec] of read(`js/euc/${file}`).matchAll(/(?:^(?:import|export)\b[^;'"]*?\bfrom\s*|^import\s*)(['"])([^'"\n]+)\1/gm).map(m => [m[1], m[2]])) {
      if (!spec.startsWith('.')) continue;
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), spec));
      if (!target.startsWith('..')) queue.push(target);
    }
  }
  for (const file of ['ui/riderPortraits.js', 'data/mvLogoAsset.js', 'data/wimLogoAsset.js', 'data/gnarwheelLogoAsset.js']) {
    assert.ok(!seen.has(file), `${file} is outside the static eager closure`);
  }
  for (const file of manifest.eager) assert.doesNotMatch(read(`js/euc/${file}`), /riderPortraits/, file);
  assert.doesNotMatch(read('index.html'), /riderPortraits|rider-portraits\.js|LogoAsset/, 'never preloaded');
  const main = read('js/main.js'), menu = read('js/game-menu.js');
  assert.match(main, /portraits: \(\) => import\('\.\/rider-portraits\.js'\)/, 'the host reaches it only by import()');
  for (const source of [main, menu]) assert.doesNotMatch(source, /^\s*import\b[^(]*['"][^'"]*(?:rider-portraits|riderPortraits)/m);
});

test('three marks at the original rectangles, each the reviewed PNG at its own pixel size', async () => {
  assert.deepEqual(Object.keys(MARKS), ['maribel-vargas', 'wheel-in-motion', 'gnarwheel']);
  assert.deepEqual(MARKS['maribel-vargas'], { x: 39.5, y: 75, width: 17, height: 14.2 });
  assert.deepEqual(MARKS['wheel-in-motion'], { x: 35, y: 79, width: 26, height: 11.46 });
  assert.deepEqual(MARKS.gnarwheel, { x: 33, y: 67, width: 30, height: 30 / (1499 / 375) });
  for (const [id, rect] of Object.entries(MARKS)) {
    let rows = 0;
    walk(PORTRAITS[id], ([tag, attributes]) => { if (tag === 'mark') { rows++; assert.deepEqual(attributes, rect); } });
    assert.equal(rows, 1, id);
    const image = await MARK_IMAGES[id]();
    const bytes = base64Bytes(image.base64);
    assert.equal(sha(bytes), image.sha256, id);
    const view = new DataView(bytes.buffer, bytes.byteOffset);
    assert.deepEqual([view.getUint32(16), view.getUint32(20)], [image.width, image.height], id);
  }
});

function svgDocument() {
  const made = [];
  const element = (ns, tag) => {
    const node = { ns, tag, attributes: {}, children: [], dataset: {}, style: {}, className: '', isConnected: true, width: 300, height: 150,
      setAttribute(name, value) { this.attributes[name] = String(value); }, append(...c) { this.children.push(...c); },
      querySelectorAll(selector) { return selector === 'canvas' ? this.children.filter(c => c.tag === 'canvas') : []; },
      getBoundingClientRect: () => ({ width: 20, height: 10 }),
      getContext() { return { drawImage: (...args) => { node.drawn = args; } }; } };
    made.push(node);
    return node;
  };
  return { made, createElement: tag => element('html', tag), createElementNS: (ns, tag) => element(ns, tag) };
}

test('the helper builds SVG elements from the data, no markup or URL; marks decoded once, placed and sized; release frees', async t => {
  const doc = svgDocument();
  globalThis.document = doc;
  t.after(() => { delete globalThis.document; });
  let decodes = 0;
  const art = createRiderPortraits({ pixelRatio: () => 2, decode: async () => { decodes++; return { source: {}, width: 100, height: 50 }; } });
  assert.equal(art.build('gnarwheel'), null);
  assert.equal(await art.ready(), true);
  const boxes = Object.fromEntries(PLAYABLE_RIDERS.map(id => [id, art.build(id)]));
  for (const [id, box] of Object.entries(boxes)) {
    assert.equal(box.attributes['aria-hidden'], 'true');
    assert.equal(box.children[0].ns, 'http://www.w3.org/2000/svg');
    assert.equal(box.children[0].attributes.viewBox, '0 0 96 96');
    assert.equal(box.children.length, MARKS[id] ? 2 : 1, id);
  }
  await tick();
  const canvas = boxes['wheel-in-motion'].children[1];
  assert.equal(canvas.style.top, `${79 / 96 * 100}%`);
  assert.equal(canvas.style.width, `${26 / 96 * 100}%`);
  assert.deepEqual([canvas.width, canvas.height], [40, 20]);
  assert.deepEqual(canvas.drawn.slice(1), [0, 0, 40, 20]);
  for (const node of doc.made) for (const [name, value] of Object.entries(node.attributes)) {
    assert.ok(!['style', 'id', 'href', 'class'].includes(name), name);
    assert.doesNotMatch(value, /data:|blob:|javascript:/);
  }
  assert.equal(decodes, 3);
  art.build('maribel-vargas'); await tick();
  assert.equal(decodes, 3, 'a later build reuses the decoded mark');
  const shown = art.stats.canvases;
  art.release(boxes.gnarwheel);
  assert.equal(art.stats.canvases, shown - 1);
  assert.deepEqual([boxes.gnarwheel.children[1].width, boxes.gnarwheel.children[1].height], [0, 0]);
});

test('a failed import is quiet: no throw, no portraits', async t => {
  const warn = console.warn; console.warn = () => {};
  t.after(() => { console.warn = warn; });
  const art = createRiderPortraits({ load: () => Promise.reject(new Error('offline')) });
  assert.equal(await art.ready(), false);
  assert.equal(art.build('cool-rider'), null);
});

// ---- the picker's wiring, with a small stand-in document
function pickerFixture(t, portraits) {
  const saved = Object.fromEntries(['window', 'document', 'navigator'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  class Node {
    constructor(tag = 'DIV', id = '') {
      Object.assign(this, { tagName: tag, id, className: '', dataset: {}, children: [], hidden: false, disabled: false, textContent: '' });
      this.style = { setProperty() {} }; this.classList = { add() {}, remove() {} };
    }
    addEventListener() {} removeEventListener() {}
    append(...nodes) { for (const node of nodes) { node.parentElement = this; this.children.push(node); } }
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    setAttribute(name, value) { (this.attributes ??= {})[name] = value; }
    getAttribute(name) { return this.attributes?.[name]; }
    all() { return this.children.flatMap(child => [child, ...child.all()]); }
    querySelectorAll(selector) {
      return this.all().filter(node => selector.startsWith('#') ? node.id === selector.slice(1)
        : selector.startsWith('.') ? node.className === selector.slice(1) : false);
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
    focus() { document.activeElement = this; }
    contains(node) { return node === this || this.children.some(child => child.contains(node)); }
    showModal() { this.open = true; } close() { this.open = false; }
  }
  const body = new Node('BODY'), root = new Node('DIALOG', 'game-menu');
  body.append(root);
  for (const id of ['menu-resume', 'menu-rider', 'menu-return', 'rider-heading', 'game-menu-heading', 'rider-options', 'rider-status',
    'rider-current', 'rider-confirm', 'rider-retry', 'rider-cancel', 'rider-count', 'rider-detail-name', 'rider-detail-state',
    'rider-detail-blurb', 'rider-wheel-name', 'rider-wheel-blurb', 'rider-style-note']) root.append(new Node(/confirm|retry|cancel|resume|menu-/.test(id) ? 'BUTTON' : 'DIV', id));
  const detail = new Node(); detail.className = 'rider-detail'; root.append(detail);
  const slot = new Node('DIV', 'rider-detail-portrait'); slot.hidden = true; detail.append(slot);
  const doc = { body, hidden: false, hasFocus: () => true, addEventListener() {}, removeEventListener() {},
    createElement: tag => new Node(tag.toUpperCase()), getElementById: id => body.querySelector(`#${id}`) };
  Object.defineProperties(globalThis, { window: { configurable: true, value: { addEventListener() {}, removeEventListener() {} } },
    document: { configurable: true, value: doc }, navigator: { configurable: true, value: { getGamepads: () => [] } } });
  t.after(() => { for (const [key, descriptor] of Object.entries(saved)) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
  } });
  const riders = ['cool-rider', 'trollina', 'gnarwheel'], prepared = [];
  const menu = new GameMenu({ root, riders, specs: Object.fromEntries(riders.map(id => [id, RIDERS[id]])), getRider: () => 'cool-rider',
    canOpen: () => true, onChange() {}, onCancel() {}, onReload() {}, onLeave() {},
    onConfirm(id) { prepared.push(id); return new Promise(() => {}); }, portraits });
  return { menu, root, slot, prepared, options: () => root.querySelectorAll('.rider-option') };
}

test('the picker asks for portraits on its first opening only, shows one per entry and one profile portrait', async t => {
  let requests = 0; const released = [];
  const art = { ready: async () => true, repaint() { art.repaints = (art.repaints ?? 0) + 1; },
    build: id => { const node = document.createElement('span'); node.className = 'rider-portrait'; node.rider = id; return node; },
    release: node => { if (node) released.push(node.rider); } };
  const f = pickerFixture(t, () => { requests++; return Promise.resolve(art); });
  assert.equal(requests, 0, 'nothing at construction (start-up)');
  f.menu.openPause(); f.menu.close();
  assert.equal(requests, 0, 'nothing for the pause view');
  f.menu.openPicker(); await tick(); await tick();
  assert.equal(requests, 1);
  for (const button of f.options()) {
    assert.equal(button.dataset.portrait, 'true');
    assert.equal(button.querySelector('.rider-face').children.at(-1).rider, button.dataset.riderOption);
  }
  assert.equal(f.slot.hidden, false);
  assert.deepEqual(f.slot.children.map(node => node.rider), ['cool-rider']);
  f.menu.browse(1);
  assert.deepEqual(f.slot.children.map(node => node.rider), ['trollina']);
  assert.deepEqual(released, ['cool-rider'], 'the previous profile portrait is released');
  assert.deepEqual(f.prepared, [], 'highlighting prepares nothing');
  f.menu.cancel(); f.menu.openPicker(); await tick();
  assert.equal(requests, 1, 'imported once');
  assert.ok(art.repaints >= 1);
});

test('a failed portrait import leaves the swatch picker working', async t => {
  let requests = 0;
  const f = pickerFixture(t, () => { requests++; return Promise.reject(new Error('offline')); });
  f.menu.openPicker(); await tick(); await tick();
  f.menu.cancel(); f.menu.openPicker(); await tick();
  assert.equal(requests, 1);
  assert.ok(f.options().every(button => !button.dataset.portrait && button.querySelector('.rider-face').children.length === 1));
  assert.equal(f.slot.hidden, true);
  f.menu.browse(1); f.menu.prepare();
  assert.deepEqual(f.prepared, ['trollina']);
});
