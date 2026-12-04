// Title-time audio buffer preparation (js/audio-prepare.js): the prepared buffers are exactly the ones the first
// gesture used to synthesise (every sample of every buffer), partly prepared sets are completed, and another sample
// rate falls back to synthesising everything.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createSynthResources } from '../js/audio-synthesis.js';
import { createEventResources } from '../js/audio-events.js';
import { createAudioPreparation } from '../js/audio-prepare.js';

class FakeBuffer {
  constructor({ numberOfChannels = 1, length, sampleRate }) {
    this.numberOfChannels = numberOfChannels; this.length = length; this.sampleRate = sampleRate;
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  getChannelData(i) { return this.channels[i]; }
}
const context = rate => ({
  sampleRate: rate,
  created: 0,
  createBuffer(numberOfChannels, length, sampleRate) { this.created++; return new FakeBuffer({ numberOfChannels, length, sampleRate }); },
  createPeriodicWave: (real, imag) => ({ real: [...real], imag: [...imag] })
});
function digest(resources) {
  const h = createHash('sha256'); let buffers = 0;
  const walk = (value, path) => {
    if (value instanceof FakeBuffer) {
      buffers++; h.update(`${path}:${value.sampleRate}:${value.length}:`);
      for (const c of value.channels) h.update(Buffer.from(c.buffer, c.byteOffset, c.byteLength));
    } else if (value && typeof value === 'object') for (const k of Object.keys(value).sort()) walk(value[k], `${path}.${k}`);
    else h.update(`${path}=${value};`);
  };
  walk(resources, '');
  return { hash: h.digest('hex'), buffers };
}
const build = (ctx, hook) => createEventResources(ctx, createSynthResources(ctx, hook), hook);

test('prepared buffers equal the ones made at the first gesture, sample for sample', () => {
  const saved = globalThis.AudioBuffer; globalThis.AudioBuffer = FakeBuffer;
  try {
    const direct = digest(build(context(48000)));
    assert.ok(direct.buffers >= 45, `${direct.buffers} buffers`);
    const full = createAudioPreparation(48000);
    while (full.step());
    const ctx = context(48000), adopted = build(ctx, full.bufferHook(ctx));
    assert.equal(ctx.created, 0, 'no buffer made at the gesture when everything was prepared');
    assert.deepEqual(digest(adopted), direct);
    const part = createAudioPreparation(48000);
    for (let i = 0; i < 7; i++) part.step();
    const ctx2 = context(48000);
    assert.deepEqual(digest(build(ctx2, part.bufferHook(ctx2))), direct, 'partly prepared, completed at the gesture');
    assert.ok(ctx2.created > 0);
    const other = createAudioPreparation(48000); while (other.step());
    const ctx3 = context(44100);
    assert.equal(other.bufferHook(ctx3), undefined, 'another rate uses nothing prepared');
    assert.deepEqual(digest(build(ctx3, other.bufferHook(ctx3))), digest(build(context(44100))));
    full.release(); assert.equal(full.prepared, 0);
  } finally { globalThis.AudioBuffer = saved; }
});
