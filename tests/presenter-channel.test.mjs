import test from 'node:test';
import assert from 'node:assert/strict';
import { createPresenterHost, createPresenterClient } from '../experiments/script-studio/presenter-channel.js';
import { validState } from '../experiments/script-studio/presenter-core.js';

class FakeChannel {
  static all = new Set();
  constructor(name) { this.name = name; FakeChannel.all.add(this); }
  postMessage(data) { for (const other of FakeChannel.all) if (other !== this && other.name === this.name) queueMicrotask(() => { if (FakeChannel.all.has(other)) other.onmessage?.({ data: structuredClone(data) }); }); }
  close() { FakeChannel.all.delete(this); }
}
const original = globalThis.BroadcastChannel;
globalThis.BroadcastChannel = FakeChannel;
const flush = () => new Promise(resolve => setImmediate(resolve));
const session = 'a'.repeat(32);
const state = () => ({ document: { id: '1', name: 'a.m', text: 'a=1;', selections: [{ anchor: 0, head: 0 }], scroll: { anchor: 0, offset: 0, left: 0 }, revision: 0 }, figure: null, console: { text: '', revision: 0 }, lang: 'pt-BR', theme: 'light', options: { layout: 'split', showConsole: true, fontSize: 18 }, annotations: {}, annotationContext: 'doc:1' });
const opts = { type: 'options', options: { layout: 'figure', showConsole: false, fontSize: 22 } };

test('handshake, session isolation, ordered messages, validation and disposal', async () => {
  const received = [], actions = [], statuses = [];
  const host = createPresenterHost({ session, getState: state, onAction: a => actions.push(a) });
  const client = createPresenterClient({ session, onState: s => received.push(s), onStatus: s => statuses.push(s) });
  const other = createPresenterClient({ session: 'b'.repeat(32), onState: () => assert.fail('different session') });
  await flush(); await flush();
  assert.equal(received.length, 1);
  assert.deepEqual(statuses, ['waiting', 'connected']);
  assert.equal(client.sendAction({ type: 'execute', code: 'x' }), false);
  assert.equal(client.sendAction({ ...opts, code: 'x' }), false);
  assert.equal(client.sendAction(opts), true);
  await flush(); await flush();
  assert.deepEqual(actions, [opts]);
  const inject = new FakeChannel(`eevl-presenter-v1:${session}`);
  const message = { version: 1, session, type: 'state', seq: 1, state: state() };
  inject.postMessage(message);
  inject.postMessage({ ...message, version: 2, seq: 999 });
  inject.postMessage({ ...message, session: 'b'.repeat(32), seq: 999 });
  await flush();
  assert.equal(received.length, 2);
  client.destroy();
  assert.equal(client.sendAction(opts), false);
  host.dispose();
  other.destroy();
  inject.close();
  assert.equal(FakeChannel.all.size, 0);
});

test('a refreshed client reconnects and host closure signals disconnection', async () => {
  const host = createPresenterHost({ session, getState: state });
  const first = createPresenterClient({ session });
  await flush(); await flush();
  first.destroy();
  let count = 0;
  const statuses = [];
  const second = createPresenterClient({ session, onState: () => count++, onStatus: s => statuses.push(s) });
  await flush(); await flush();
  assert.equal(count, 1);
  assert.equal(second.requestState(), true);
  await flush(); await flush();
  assert.equal(count, 2);
  host.dispose();
  await flush();
  assert.deepEqual(statuses, ['waiting', 'connected', 'disconnected']);
  second.destroy();
});

test('state limits and malformed figure are rejected rather than truncated', () => {
  const s = state();
  s.document.text = 'x'.repeat(1000001);
  assert.equal(validState(s), false);
  s.document.text = '';
  s.figure = { id: 1, revision: 1, spec: { axes: [{}] }, gridOverride: null, legendOverride: null };
  assert.equal(validState(s), false);
  s.figure.spec.axes[0].traces = [];
  assert.equal(validState(s), true);
  s.console.text = 'x'.repeat(2 * 1024 * 1024 + 1);
  assert.equal(validState(s), false);
});

test.after(() => { globalThis.BroadcastChannel = original; });

test('replayed and malformed actions are ignored by the host', async () => {
  const actions = [];
  const host = createPresenterHost({ session, getState: state, onAction: action => actions.push(action) });
  const inject = new FakeChannel(`eevl-presenter-v1:${session}`);
  const action = { version: 1, session, client: 'c'.repeat(32), seq: 1, type: 'action', action: opts };
  inject.postMessage(action);
  inject.postMessage(action);
  inject.postMessage({ ...action, seq: 2, action: { type: 'options', options: { ...opts.options, command: 'run' } } });
  inject.postMessage({ ...action, seq: 3, action: { type: 'annotations', context: 'x', items: [{ type: 'execute', code: 'x' }] } });
  await flush();
  assert.deepEqual(actions, [opts]);
  inject.close(); host.dispose();
});

test('annotation undo is delivered and malformed undo is rejected', async () => {
  const actions = [];
  const host = createPresenterHost({ session, getState: state, onAction: action => actions.push(action) });
  const client = createPresenterClient({ session });
  await flush(); await flush();
  assert.equal(client.sendAction({ type: 'annotation-undo', context: 'doc:1' }), true);
  assert.equal(client.sendAction({ type: 'annotation-undo', context: 'doc:1', command: 'run' }), false);
  await flush();
  assert.deepEqual(actions, [{ type: 'annotation-undo', context: 'doc:1' }]);
  client.destroy(); host.dispose();
});

test('limits annotation contexts and aggregate points', async () => {
  const { validItems } = await import('../experiments/script-studio/presenter-core.js');
  const item = { type: 'pen', color: '#facc15', points: Array.from({ length: 10000 }, () => ({ x: 0.5, y: 0.5 })) };
  assert.equal(validItems(Array(10).fill(item)), true);
  assert.equal(validItems([...Array(10).fill(item), { ...item, points: [item.points[0]] }]), false);
  const s = state();
  s.annotations = Object.fromEntries(Array.from({ length: 33 }, (_, i) => [`doc:${i}`, []]));
  assert.equal(validState(s), false);
});
