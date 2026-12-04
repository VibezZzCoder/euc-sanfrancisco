// SF Spin-off: EUC Thrills — © 2026 VibezZzCoder — MIT.
// The city's procedural sound buffers (engines, wind noise, reverb, footsteps, speech, horns, crashes, signals) used to
// be synthesised inside the audio context's creation, which waits for the player's first gesture: pressing Ride froze
// the page for about 0.75 s. They depend only on the sample rate and fixed seeds, so they are synthesised here first,
// one buffer per task while the title is showing (after the start-up memory peak), into standalone AudioBuffers
// (`new AudioBuffer`, no context, no autoplay warning). When the context is created its sample rate is compared: if
// it is the prepared rate, the prepared buffers are used as they are (same code, same rate: the same samples);
// anything not prepared yet, or every buffer at another rate, is made then as before. Periodic waves stay with the
// context. Nothing is played or decoded here.
import { createSynthResources } from './audio-synthesis.js';
import { createEventResources } from './audio-events.js';

export const PREPARED_SAMPLE_RATE = 48000; // the usual hardware output rate (desktop Chrome, iPhone)

export function createAudioPreparation(sampleRate = PREPARED_SAMPLE_RATE) {
  if (typeof AudioBuffer !== 'function') return null;
  const shim = {
    sampleRate,
    createBuffer: (numberOfChannels, length, rate) => new AudioBuffer({ numberOfChannels, length, sampleRate: rate }),
    createPeriodicWave: () => null
  };
  let tasks = [];
  const record = (key, make) => { tasks.push([key, make]); return null; };
  try { createEventResources(shim, createSynthResources(shim, record), record); } catch { return null; }
  const done = new Map();
  let next = 0;
  return {
    sampleRate,
    get pending() { return next < tasks.length; },
    get prepared() { return done.size; },
    /** Synthesises the next buffer; returns whether any remain. */
    step() {
      if (next < tasks.length) { const [key, make] = tasks[next++]; done.set(key, make()); }
      return next < tasks.length;
    },
    /** The buffer hook for createSynthResources/createEventResources, or undefined when the rates differ. */
    bufferHook(context) {
      if (context.sampleRate !== sampleRate) return undefined;
      return (key, make) => done.has(key) ? done.get(key) : make();
    },
    release() { done.clear(); tasks = []; next = 0; }
  };
}
