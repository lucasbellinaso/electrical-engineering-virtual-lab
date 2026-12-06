import test from 'node:test';
import assert from 'node:assert/strict';
import { Conductor } from '../assets/js/script/exec/conductor.js';
import { createSession } from '../assets/js/script/exec/host.js';
import { ScriptError } from '../assets/js/script/runtime/errors.js';
import { rowVector } from '../assets/js/script/runtime/value.js';

// Módulos "rápidos" escritos à mão: `main(rt, env, io)` síncrono, sem yields.
function setup(opts = {}) {
  const msgs = [];
  let t = 0;
  const env = Object.create(null);
  const decls = Object.create(null);
  const c = new Conductor({ post: (m) => msgs.push(m), env, decls, now: () => (t += opts.step ?? 1), ...opts.extra });
  return { c, msgs, env };
}
const types = (msgs) => msgs.map((m) => m.type);

test('runFast: out, ws (só publicadas) e done; sem snapshot nem line; seq crescente', () => {
  const { c, msgs, env } = setup();
  function main(rt, e, io) {
    e.x = 3; e.hidden = 9; // atribuída mas não publicada: não vai ao ws
    io.write('oi');
    io.publish('x', 3);
    io.publish('v', rowVector([1, 2]));
  }
  c.runFast(() => main(null, env, c.io));
  assert.deepEqual(types(msgs), ['out', 'ws', 'done']);
  assert.equal(msgs[0].text, 'oi\n');
  assert.deepEqual(msgs[1].vars.map((v) => v.name), ['x', 'v']);
  assert.equal(msgs.at(-1).stats.ok, true);
  assert.deepEqual(msgs.map((m) => m.seq), [1, 2, 3]);
  assert.equal(env.hidden, 9);
});

test('runFast: saída em lotes por tempo, não por instrução', () => {
  const { c, msgs, env } = setup({ step: 1 }); // cada consulta ao relógio avança 1 ms
  function main(rt, e, io) { for (let i = 0; i < 400; i++) io.write(`l${i}`); }
  c.runFast(() => main(null, env, c.io));
  const outs = msgs.filter((m) => m.type === 'out');
  assert.ok(outs.length >= 2 && outs.length <= 12, `lotes: ${outs.length}`);
  assert.equal(outs.map((o) => o.text).join('').split('\n').length - 1, 400);
});

test('runFast: erro com linha e código; saída anterior chega antes; done ok=false', () => {
  const { c, msgs, env } = setup();
  function main(rt, e, io) {
    io.write('antes');
    io.publish('a', 1);
    const err = new ScriptError('undefinedFunction', { name: 'q' }); err.line = 4; err.func = null;
    throw err;
  }
  c.runFast(() => main(null, env, c.io));
  assert.deepEqual(types(msgs), ['out', 'ws', 'error', 'done']);
  assert.equal(msgs[2].error.code, 'undefinedFunction');
  assert.equal(msgs[2].error.line, 4);
  assert.equal(msgs.at(-1).stats.ok, false);
});

test('runFast: exceção desconhecida vira internalError e instala os canais do runtime', () => {
  const calls = [];
  const rt = { setOutputSink: (f) => { calls.push('sink'); rt.sink = f; }, resetWarningState: () => calls.push('reset') };
  const { c, msgs } = setup({ extra: { rt } });
  c.runFast(() => { rt.sink('via sink'); throw new RangeError('x'); });
  assert.deepEqual(calls, ['sink', 'reset']);
  assert.equal(msgs.find((m) => m.type === 'out').text, 'via sink\n');
  assert.equal(msgs.find((m) => m.type === 'error').error.code, 'internalError');
});

// ---- host: Worker novo por Fast Run ----
class FakeWorker {
  constructor() { this.sent = []; this.terminated = false; FakeWorker.all.push(this); }
  postMessage(m) { this.sent.push(m); }
  terminate() { this.terminated = true; }
  say(m) { if (this.onmessage) this.onmessage({ data: m }); }
}
FakeWorker.all = [];

test('host: Fast Run usa um Worker novo, não toca o de depuração; done o encerra', () => {
  FakeWorker.all = [];
  const got = [];
  const s = createSession({ onMessage: (m) => got.push(m), createWorker: () => new FakeWorker() });
  const dbg = FakeWorker.all[0];
  dbg.say({ type: 'ready' });
  assert.equal(s.run('x = 1;', { mode: 'fast', format: 'long', lang: 'en' }), true);
  assert.equal(FakeWorker.all.length, 2);
  const f = FakeWorker.all[1];
  assert.deepEqual(dbg.sent, []);
  assert.equal(s.isRunning(), true);
  assert.equal(s.run('y = 2;'), false); // já há execução em curso
  f.say({ type: 'ready' });
  assert.deepEqual(f.sent, [{ type: 'run', mode: 'fast', source: 'x = 1;', format: 'long', lang: 'en' }]);
  f.say({ type: 'out', text: 'a\n', seq: 1 });
  f.say({ type: 'snapshot', env: { x: 1 }, decls: {} }); // não entra na sessão
  f.say({ type: 'done', stats: { ok: true } });
  assert.deepEqual(got.map((m) => m.type), ['out', 'done']);
  assert.ok(f.terminated);
  assert.equal(dbg.terminated, false);
  assert.equal(s.isRunning(), false);
  // o snapshot rápido não vira o estado restaurado do Worker de depuração
  s.run('while true; end');
  s.stop();
  const dbg2 = FakeWorker.all[2];
  assert.ok(dbg.terminated && dbg2);
  dbg2.say({ type: 'ready' });
  assert.deepEqual(dbg2.sent[0].snapshot.env, {});
  s.dispose();
});

test('host: Stop em Fast Run termina só o Worker rápido e avisa stopped', () => {
  FakeWorker.all = [];
  const got = [];
  const s = createSession({ onMessage: (m) => got.push(m), createWorker: () => new FakeWorker() });
  const dbg = FakeWorker.all[0];
  s.run('while true; end', { mode: 'fast' });
  const f = FakeWorker.all[1];
  f.say({ type: 'ready' });
  s.stop();
  assert.ok(f.terminated);
  assert.equal(dbg.terminated, false);
  assert.equal(FakeWorker.all.length, 2); // nenhum Worker de depuração novo
  assert.equal(got.at(-1).type, 'stopped');
  f.say({ type: 'out', text: 'tarde\n' });
  assert.equal(got.some((m) => m.text === 'tarde\n'), false);
  assert.equal(s.run('x = 1;', { mode: 'fast' }), true); // pode rodar de novo
  s.dispose();
  assert.ok(FakeWorker.all[2].terminated);
});

test('host: erro de carga do Worker rápido vira workerFailed + done', () => {
  FakeWorker.all = [];
  const got = [];
  const s = createSession({ onMessage: (m) => got.push(m), createWorker: () => new FakeWorker() });
  s.run('x', { mode: 'fast' });
  FakeWorker.all[1].onerror({ message: 'boom' });
  assert.deepEqual(got.map((m) => m.type), ['error', 'done']);
  assert.equal(got[0].error.code, 'workerFailed');
  assert.equal(s.isRunning(), false);
  s.dispose();
});
