import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkerTaskManager } from '../assets/js/workers/task-manager.js';
import { createCircuitExecution } from '../simulators/electrical-circuits/shared/execution.js';

class FakeWorker {
  listeners = new Map(); sent = []; terminated = 0;
  addEventListener(type, handler) { this.listeners.set(type, handler); }
  removeEventListener(type) { this.listeners.delete(type); }
  terminate() { this.terminated++; }
  postMessage(...args) { this.sent.push(args); }
  say(data) { this.listeners.get('message')?.({ data }); }
}
const tick = () => new Promise(resolve => queueMicrotask(resolve));
function fixture(options = {}) {
  const workers = [];
  const createWorker = () => { const worker = new FakeWorker(); workers.push(worker); return worker; };
  const manager = createWorkerTaskManager({ createWorker, decode: (data, id) => data.id === id ? data : null, ...options });
  return { manager, workers };
}

test('FIFO lane starts one Worker at a time, bounds waiting tasks and releases listeners', async () => {
  const { manager, workers } = fixture({ maxQueue: 1 });
  const first = manager.submit('first'), second = manager.submit('second');
  await assert.rejects(manager.submit('excess'), { code: 'queue-full' });
  assert.deepEqual(manager.snapshot(), { running: 1, queued: 1, disposed: false });
  workers[0].say({ id: 1, type: 'result', result: 3 });
  assert.equal(await first, 3); await tick();
  assert.equal(workers[0].terminated, 1); assert.equal(workers[0].listeners.size, 0);
  assert.deepEqual(workers[1].sent[0][0], { id: 2, payload: 'second' });
  workers[1].say({ id: 2, type: 'result', result: 4 });
  assert.equal(await second, 4); manager.dispose();
});

test('AbortSignal cancels queued and running tasks; stale messages cannot settle the next task', async () => {
  const { manager, workers } = fixture();
  const running = new AbortController(), waiting = new AbortController();
  const first = manager.submit(1, { signal: running.signal }), second = manager.submit(2, { signal: waiting.signal });
  const rejectedFirst = assert.rejects(first, { name: 'AbortError' }), rejectedSecond = assert.rejects(second, { name: 'AbortError' });
  const late = workers[0].listeners.get('message');
  waiting.abort(); running.abort(); await Promise.all([rejectedFirst, rejectedSecond]);
  assert.equal(workers.length, 1); assert.equal(workers[0].terminated, 1);
  const next = manager.submit(3);
  late({ data: { id: 1, type: 'result', result: 'stale' } });
  workers[1].say({ id: 3, type: 'result', result: 'current' });
  assert.equal(await next, 'current'); manager.dispose();
});

test('cancelAll and detached dispose reject every task and prevent reopening', async () => {
  const { manager, workers } = fixture();
  const tasks = [manager.submit(1), manager.submit(2), manager.submit(3)];
  const rejections = tasks.map(task => assert.rejects(task, { name: 'AbortError' }));
  const { dispose } = manager; dispose(); dispose();
  await Promise.all(rejections); await tick();
  assert.equal(workers.length, 1); assert.equal(workers[0].terminated, 1);
  await assert.rejects(manager.submit(4), { code: 'disposed' });
});

test('execution timeout terminates the Worker and lets the queue continue', async () => {
  const { manager, workers } = fixture({ timeoutMs: 20 });
  const first = manager.submit(1), second = manager.submit(2);
  await assert.rejects(first, { code: 'timeout' }); await tick();
  workers[1].say({ id: 2, type: 'result', result: 'ok' });
  assert.equal(await second, 'ok'); assert.equal(workers[0].terminated, 1); manager.dispose();
});

test('progress stays separate from completion, ignores wrong IDs and forwards transfer lists', async () => {
  const { manager, workers } = fixture();
  const progress = [], buffer = new ArrayBuffer(4);
  const task = manager.submit({ buffer }, { transfer: [buffer], onProgress: p => progress.push(p) });
  workers[0].say({ id: 999, type: 'result', result: 'wrong' });
  workers[0].say({ id: 1, type: 'progress', progress: { completed: 1, total: 2 } });
  assert.equal(manager.snapshot().running, 1); assert.deepEqual(progress, [{ completed: 1, total: 2 }]);
  assert.deepEqual(workers[0].sent[0][1], [buffer]);
  workers[0].say({ id: 1, type: 'result', result: 'done' }); assert.equal(await task, 'done'); manager.dispose();
});

for (const mode of ['error', 'messageerror', 'post', 'factory', 'invalid-worker', 'decode', 'decode-null']) {
  test(`failure ${mode} rejects, cleans resources and does not strand the lane`, async () => {
    const { manager, workers } = fixture({ ...(mode === 'factory' ? { createWorker() { throw Error('factory'); } } : {}),
      ...(mode === 'invalid-worker' ? { createWorker: () => ({}) } : {}), ...(mode === 'decode' ? { decode() { throw Error('decode'); } } : {}),
      ...(mode === 'decode-null' ? { decode() { throw null; } } : {}) });
    if (mode === 'post') manager.dispose();
    if (mode === 'post') {
      const { manager: broken, workers: ws } = fixture({ encode() { throw new DOMException('not clonable', 'DataCloneError'); } });
      await assert.rejects(broken.submit(1), { name: 'DataCloneError' }); assert.equal(ws[0].terminated, 1); broken.dispose(); return;
    }
    const task = manager.submit(1), rejected = assert.rejects(task);
    if (mode.startsWith('decode')) workers[0].say({});
    else workers[0]?.listeners.get(mode)?.({});
    await rejected; assert.equal(manager.snapshot().running, 0); manager.dispose();
  });
}

test('already-aborted jobs never create Workers; zero pending capacity remains usable', async () => {
  const { manager, workers } = fixture({ maxQueue: 0 });
  await assert.rejects(manager.submit(0, { signal: AbortSignal.abort() }), { name: 'AbortError' });
  assert.equal(workers.length, 0);
  const task = manager.submit(1); await assert.rejects(manager.submit(2), { code: 'queue-full' });
  workers[0].say({ id: 1, type: 'result', result: 1 }); await task; manager.dispose();
});

test('circuit adapter preserves request ID and domain errors without importing a numerical model into the manager', async () => {
  const worker = new FakeWorker(), execution = createCircuitExecution({ createWorker: () => worker });
  const parameters = { topology: 'rc' }, task = execution.submit(parameters);
  assert.deepEqual(worker.sent[0][0], { id: 1, parameters });
  worker.say({ id: 1, error: 'resolution' }); await assert.rejects(task, { code: 'resolution' });
  execution.dispose();
});
