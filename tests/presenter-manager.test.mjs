import test from 'node:test';
import assert from 'node:assert/strict';
import { createPresenterManager } from '../assets/js/presenter/manager.js';
import { createPresenterHost, createPresenterClient } from '../assets/js/presenter/channel.js';

class FakeChannel {
  static all = new Set();
  constructor(name) { this.name = name; FakeChannel.all.add(this); }
  postMessage(data) {
    for (const other of FakeChannel.all) if (other !== this && other.name === this.name) {
      queueMicrotask(() => { if (FakeChannel.all.has(other)) other.onmessage?.({ data: structuredClone(data) }); });
    }
  }
  close() { FakeChannel.all.delete(this); }
}
const flush = () => new Promise(resolve => setImmediate(resolve));
// Deliberately no editor, console, figures, mirror or annotation fields.
const validateState = s => s && Object.keys(s).length === 1 && Number.isFinite(s.voltage);
const validateAction = a => a?.type === 'point' && Object.keys(a).length === 1;
const validators = { validateState, validateAction };

function harness(t, options = {}) {
  const original = globalThis.BroadcastChannel;
  globalThis.BroadcastChannel = FakeChannel;
  const timers = new Map(), calls = [], warnings = [], sync = [], received = [];
  const source = new EventTarget(), doc = new EventTarget();
  doc.documentElement = new EventTarget();
  let nextTimer = 0, reads = 0, state = { voltage: 12 };
  const popup = () => ({ closed: false, focus() { calls.push('focus'); }, close() { this.closed = true; calls.push('close'); },
    moveTo(...args) { calls.push(['move', ...args]); }, resizeTo(...args) { calls.push(['resize', ...args]); } });
  Object.assign(source, { document: doc, isSecureContext: true, screen: { isExtended: false },
    setInterval(fn, ms) { assert.equal(ms, 150); const id = ++nextTimer; timers.set(id, fn); return id; },
    clearInterval(id) { timers.delete(id); },
    open(...args) { calls.push(['open', ...args]); return popup(); },
  });
  const manager = createPresenterManager({ presentationUrl: new URL('https://example.test/eevl/presentation.html?v=1'),
    getState: () => { reads++; return state; }, ...validators, source,
    onWarning: value => warnings.push(value), onSync: value => sync.push(value), ...options });
  t.after(() => { manager.destroy(); globalThis.BroadcastChannel = original; });
  function connect(session = manager.snapshot().session) {
    const client = createPresenterClient({ session, ...validators, onState: s => received.push(s) });
    t.after(() => client.destroy());
    return client;
  }
  return { manager, source, calls, warnings, sync, received, connect, timers,
    tick: () => { for (const fn of timers.values()) fn(); },
    setState: value => { state = value; }, reads: () => reads };
}

test('shared manager requires application validators and transport never defaults to accepting content', () => {
  assert.throws(() => createPresenterManager({}), TypeError);
  assert.throws(() => createPresenterHost({}), TypeError);
  assert.throws(() => createPresenterClient({}), TypeError);
});

test('session starts lazily; preview and reopened projection share a session and preserve content', async t => {
  const h = harness(t);
  assert.equal(h.manager.snapshot().session, null);
  assert.equal(h.reads(), 0);
  assert.equal(h.manager.refresh(), false);
  const first = h.manager.open(), session = h.manager.snapshot().session;
  assert.match(session, /^[a-f0-9]{32}$/);
  const target = new URL(h.calls[0][1]);
  assert.equal(target.pathname, '/eevl/presentation.html');
  assert.equal(target.searchParams.get('v'), '1');
  assert.equal(target.searchParams.get('session'), session);
  assert.equal(target.searchParams.has('preview'), false);
  assert.equal(h.manager.previewUrl().searchParams.get('preview'), '1');
  assert.equal(h.manager.previewUrl().searchParams.get('session'), session);
  assert.equal(h.manager.open(), first);
  assert.equal(h.calls.filter(c => c[0] === 'open').length, 1);
  h.connect(); await flush();
  assert.deepEqual(h.received.at(-1), { voltage: 12 });
  h.manager.close();
  assert.equal(first.closed, true);
  const second = h.manager.open();
  assert.notEqual(second, first);
  assert.equal(h.manager.snapshot().session, session);
  assert.deepEqual(h.received.at(-1), { voltage: 12 });
});

test('connected refreshes coalesce unchanged content; invalid states preserve the client last view', async t => {
  const h = harness(t);
  h.manager.previewUrl();
  h.tick(); assert.equal(h.reads(), 0);
  h.connect(); await flush();
  h.tick(); await flush();
  const count = h.received.length;
  h.tick(); await flush(); assert.equal(h.received.length, count);
  h.setState({ voltage: 24 }); h.tick(); await flush();
  assert.deepEqual(h.received.at(-1), { voltage: 24 });
  h.setState({ voltage: 'invalid' }); h.tick(); await flush();
  assert.equal(h.sync.at(-1), false);
  assert.deepEqual(h.received.at(-1), { voltage: 24 });
  h.setState({ voltage: 48 }); h.tick(); await flush();
  assert.equal(h.sync.at(-1), true);
  assert.deepEqual(h.received.at(-1), { voltage: 48 });
});

test('application actions use its own schema; malformed and foreign-session actions are rejected', async t => {
  const actions = [], h = harness(t, { onAction: a => actions.push(a) });
  h.manager.previewUrl();
  const client = h.connect(), foreign = h.connect('f'.repeat(32));
  await flush();
  assert.equal(client.sendAction({ type: 'execute', code: 'x' }), false);
  assert.equal(client.sendAction({ type: 'point', code: 'x' }), false);
  assert.equal(client.sendAction({ type: 'point' }), true);
  foreign.sendAction({ type: 'point' });
  await flush();
  assert.deepEqual(actions, [{ type: 'point' }]);
  const inject = new FakeChannel(`eevl-presenter-v1:${h.manager.snapshot().session}`);
  t.after(() => inject.close());
  const envelope = { version: 1, session: h.manager.snapshot().session, seq: 999 };
  inject.postMessage({ ...envelope, type: 'action', client: 'e'.repeat(32), action: { type: 'execute', code: 'x' } });
  inject.postMessage({ ...envelope, type: 'state', state: { voltage: 'invalid' } });
  await flush();
  assert.deepEqual(actions, [{ type: 'point' }]);
  assert.deepEqual(h.received.at(-1), { voltage: 12 });
});

test('blocked popup can be retried; screen permission precedes opening and moves only the current popup', async t => {
  const h = harness(t), current = {}, projector = { availLeft: -1920, availTop: 0, availWidth: 1920, availHeight: 1040 };
  const permissions = [];
  h.source.screen.isExtended = true;
  h.source.getScreenDetails = () => { h.calls.push('permission'); return new Promise(resolve => permissions.push(resolve)); };
  const originalOpen = h.source.open;
  h.source.open = () => { h.calls.push('blocked-open'); return null; };
  assert.equal(h.manager.open(), null);
  assert.equal(h.warnings.at(-1), 'blocked');
  assert.deepEqual(h.calls.slice(0, 2), ['permission', 'blocked-open']);
  const session = h.manager.snapshot().session;
  h.source.open = originalOpen;
  const first = h.manager.open();
  assert.equal(h.manager.snapshot().session, session);
  assert.equal(h.warnings.at(-1), '');
  h.manager.close();
  h.manager.open();
  permissions[1]({ currentScreen: current, screens: [current, projector] });
  await flush();
  assert.equal(first.closed, true);
  assert.equal(h.calls.some(c => c[0] === 'move'), false);
  permissions[2]({ currentScreen: current, screens: [current, projector] });
  await flush();
  assert.ok(h.calls.some(c => JSON.stringify(c) === JSON.stringify(['move', -1920, 0])));
  permissions[0](null);
});

test('visibility publishes the latest state after same-event listeners; pagehide ends the session', async t => {
  const h = harness(t);
  h.manager.previewUrl(); h.connect(); await flush();
  h.source.addEventListener('blur', () => h.setState({ voltage: 36 }));
  h.source.dispatchEvent(new Event('blur')); await flush();
  assert.deepEqual(h.received.at(-1), { voltage: 36 });
  h.source.dispatchEvent(new Event('pagehide')); await flush();
  assert.equal(h.manager.snapshot().session, null);
  assert.equal(h.timers.size, 0);
});

test('destroy is idempotent, closes the popup and prevents reopening or queued publications', async t => {
  const h = harness(t), popup = h.manager.open();
  h.source.document.dispatchEvent(new Event('visibilitychange'));
  const reads = h.reads();
  h.manager.destroy(); h.manager.destroy(); await flush();
  assert.equal(popup.closed, true);
  assert.equal(h.timers.size, 0);
  assert.equal(h.reads(), reads);
  assert.equal(h.manager.open(), null);
  assert.equal(h.manager.previewUrl(), null);
  h.source.document.documentElement.dispatchEvent(new Event('pointerleave'));
  await flush();
  assert.equal(h.reads(), reads);
});

test('missing communication reports unsupported without opening a window or starting a timer', t => {
  const h = harness(t);
  globalThis.BroadcastChannel = undefined;
  assert.equal(h.manager.open(), null);
  assert.equal(h.manager.previewUrl(), null);
  assert.deepEqual(h.warnings, ['unsupported', 'unsupported']);
  assert.equal(h.manager.snapshot().session, null);
  assert.equal(h.timers.size, 0);
  assert.equal(h.calls.length, 0);
});
