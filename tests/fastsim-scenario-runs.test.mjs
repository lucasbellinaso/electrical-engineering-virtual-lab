// Scenarios at the same time (experiments/fast-sim/scenario-runs.js): how many Workers, what is answered for each, stop and pause.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runScenarios, workerLimit } from '../experiments/fast-sim/scenario-runs.js';

const tick = () => new Promise((r) => setTimeout(r, 0));
/** Workers that answer when told to. */
function lab() {
  const all = []; let most = 0;
  const makeWorker = () => { const w = { sent: [], dead: false, postMessage(m) { this.sent.push(m); }, terminate() { this.dead = true; }, say(data) { this.onmessage({ data }); } }; all.push(w); most = Math.max(most, all.filter((x) => !x.dead).length); return w; };
  return { all, makeWorker, get most() { return most; } };
}
const jobs = (n) => Array.from({ length: n }, (_, i) => ({ scenario: { name: `s${i}` }, message: { type: 'run', i } }));

test('as many Workers as cores, up to 8, fewer with little memory', () => {
  assert.deepEqual([workerLimit({ hardwareConcurrency: 4 }), workerLimit({ hardwareConcurrency: 32 }), workerLimit({ hardwareConcurrency: 8, deviceMemory: 2 }), workerLimit({ hardwareConcurrency: 8, deviceMemory: 4 }), workerLimit({}), workerLimit({ hardwareConcurrency: 1 })], [4, 8, 2, 4, 2, 1]);
});

test('never more than the limit; a failure and a handler that throws leave the others going; each is answered once', async () => {
  const l = lab(), got = [], bad = [], progress = [], logs = [];
  const r = runScenarios(jobs(4), { makeWorker: l.makeWorker, limit: 2, onResult: (s, m) => { got.push([s.name, m.v]); if (m.v === 'throws') throw new Error('page'); }, onError: (s, m) => bad.push([s.name, m.message]), onLog: (s, t) => logs.push([s.name, t]), onProgress: (p) => progress.push(p) });
  await tick(); assert.equal(l.all.length, 2);
  l.all[0].say({ type: 'progress', fraction: 0.5 }); assert.deepEqual(progress.at(-1), { done: 0, fraction: 0.125 });
  l.all[1].say({ type: 'log', text: 'oi' });
  l.all[1].say({ type: 'error', message: 'singular' }); l.all[1].say({ type: 'result', v: 'late' }); assert.equal(l.all[1].dead, true);
  assert.equal(l.all.length, 3); l.all[0].say({ type: 'result', v: 1 }); l.all[2].say({ type: 'result', v: 'throws' });
  l.all[3].onerror({ message: 'load' }); await r.finished;
  assert.equal(l.most, 2); assert.deepEqual(got, [['s0', 1], ['s2', 'throws']]); assert.deepEqual(bad, [['s1', 'singular'], ['s2', 'page'], ['s3', 'load']]); assert.deepEqual(logs, [['s1', 'oi']]);
  assert.deepEqual(progress.at(-1), { done: 4, fraction: 1 }); assert.deepEqual(l.all.map((w) => w.sent[0].i), [0, 1, 2, 3]);
});

test('stop ends them all and answers no more; pause reaches the ones that start later', async () => {
  const l = lab(), got = [], r = runScenarios(jobs(3), { makeWorker: l.makeWorker, limit: 1, onResult: (s) => got.push(s.name), onError: () => assert.fail('none') });
  await tick(); r.postMessage({ type: 'pause' }); assert.deepEqual(l.all[0].sent.at(-1), { type: 'pause' });
  l.all[0].say({ type: 'result' }); assert.deepEqual(l.all[1].sent.map((m) => m.type), ['run', 'pause']); r.postMessage({ type: 'resume' });
  r.terminate(); await r.finished; assert.equal(l.all[1].dead, true); l.all[1].say({ type: 'result' }); assert.deepEqual(got, ['s0']); assert.equal(l.all.length, 2);
});

test('no Worker at all: each job says why, and it ends', async () => {
  const bad = [], r = runScenarios(jobs(2), { makeWorker: () => { throw new Error('blocked'); }, limit: 2, onResult: () => {}, onError: (s, m) => bad.push(m.message) });
  await r.finished; assert.deepEqual(bad, ['blocked', 'blocked']);
});
