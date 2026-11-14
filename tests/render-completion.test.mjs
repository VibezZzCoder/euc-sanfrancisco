// Real transition-fence behavior with controlled backend completion/error states.
import test from 'node:test';
import assert from 'node:assert/strict';
import { waitForRenderCompletion } from '../js/render-completion.js';

test('WebGPU waits for the submitted queue and propagates device rejection', async () => {
  let release, finished = false;
  const queue = { onSubmittedWorkDone: () => new Promise(resolve => { release = resolve; }) };
  const work = waitForRenderCompletion({ backend: { device: { queue } } }).then(() => { finished = true; });
  await Promise.resolve(); assert.equal(finished, false);
  release(); await work; assert.equal(finished, true);
  queue.onSubmittedWorkDone = () => Promise.reject(Error('lost'));
  await assert.rejects(waitForRenderCompletion({ backend: { device: { queue } } }), /lost/);
});

function fixture(statuses) {
  const fence = {}, calls = [];
  const gl = { SYNC_GPU_COMMANDS_COMPLETE: 1, ALREADY_SIGNALED: 2, CONDITION_SATISFIED: 3, WAIT_FAILED: 4,
    isContextLost: () => false, fenceSync: () => fence, flush: () => calls.push('flush'),
    clientWaitSync: token => { assert.equal(token, fence); return statuses.shift(); },
    deleteSync: token => { assert.equal(token, fence); calls.push('delete'); } };
  return { gl, calls, renderer: { backend: { gl } } };
}

test('WebGL2 flushes a fence, yields while pending, and deletes it after completion', async () => {
  const f = fixture([0, 0, 3]);
  await waitForRenderCompletion(f.renderer);
  assert.deepEqual(f.calls, ['flush', 'delete']);
});

test('WebGL2 failed waits/context loss delete their fence and reject; missing fence rejects', async () => {
  const failed = fixture([4]);
  await assert.rejects(waitForRenderCompletion(failed.renderer), /completion failed/);
  assert.deepEqual(failed.calls, ['flush', 'delete']);
  const lost = fixture([0]);
  lost.gl.flush = () => { lost.gl.isContextLost = () => true; };
  await assert.rejects(waitForRenderCompletion(lost.renderer), /context lost/);
  assert.deepEqual(lost.calls, ['delete']);
  const missing = fixture([]); missing.gl.fenceSync = () => null;
  await assert.rejects(waitForRenderCompletion(missing.renderer), /Could not fence/);
});
