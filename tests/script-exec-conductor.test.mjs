import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { Conductor, errorToMessage, wsEntry, summarizeValue, makeSender } from '../assets/js/script/exec/conductor.js';
import { createSession, truncationNotice, MAX_CONSOLE_LINES } from '../assets/js/script/exec/host.js';
import { ScriptError } from '../assets/js/script/runtime/errors.js';
import { makeMatrix, rowVector } from '../assets/js/script/runtime/value.js';

// Relógio falso: cada consulta avança 1 ms (determinístico).
function clock(step = 1) { let t = 0; return () => (t += step); }

function setup(opts = {}) {
  const msgs = [];
  const env = Object.create(null);
  const decls = Object.create(null);
  const c = new Conductor({
    post: (m) => msgs.push(m), env, decls, now: clock(opts.step ?? 1), yieldFn: opts.yieldFn || (async () => {}),
    sliceMs: opts.sliceMs ?? 10, checkEvery: opts.checkEvery ?? 4, ...opts.extra,
  });
  return { c, msgs, env, decls, io: c.io };
}
const types = (msgs) => msgs.map((m) => m.type);
const ofType = (msgs, t) => msgs.filter((m) => m.type === t);

test('linhas, estatísticas, snapshot e done; seq crescente', async () => {
  const { c, msgs, env } = setup();
  function* main(rt, e, io) {
    let ln;
    yield (ln = 1); e.x = 1; io.display('x', 1);
    yield (ln = 2); e.y = 2; io.display('y', 2);
    yield (ln = 5);
  }
  await c.run(main(null, env, c.io));
  const seqs = msgs.map((m) => m.seq);
  assert.deepEqual(seqs, seqs.map((_, i) => i + 1));
  assert.equal(ofType(msgs, 'out')[0].text, 'x = 1\ny = 2\n');
  assert.deepEqual(ofType(msgs, 'ws')[0].vars.map((v) => [v.name, v.value]), [['x', 1], ['y', 2]]);
  assert.equal(ofType(msgs, 'line').at(-1).line, 5);
  const snap = ofType(msgs, 'snapshot')[0];
  assert.deepEqual({ ...snap.env }, { x: 1, y: 2 });
  assert.equal(Object.getPrototypeOf(snap.env), null); // __proto__ como variável não some do snapshot
  assert.equal(types(msgs).at(-1), 'done');
  assert.equal(msgs.at(-1).stats.statements, 3);
  assert.equal(msgs.at(-1).stats.ok, true);
});

test('publicações repetidas no lote são agrupadas e são snapshots', async () => {
  const { c, msgs, env } = setup();
  const m = rowVector([1, 2, 3]);
  function* main(rt, e, io) {
    yield 1; io.publish('v', m);
    m.re[0] = 99; // alteração posterior não afeta o valor já publicado
    yield 2; io.publish('w', 5); io.publish('v', rowVector([7, 8]));
    yield 3;
  }
  await c.run(main(null, env, c.io));
  const ws = ofType(msgs, 'ws');
  assert.equal(ws.length, 1);
  assert.deepEqual(ws[0].vars.map((v) => v.name), ['w', 'v']);
  assert.deepEqual(Array.from(ws[0].vars[1].value.re), [7, 8]);
  // snapshot de verdade: valor publicado, depois alterado
  const { c: c2, msgs: m2, env: e2 } = setup();
  const m3 = rowVector([1, 2, 3]);
  function* g(rt, e, io) { yield 1; io.publish('v', m3); m3.re[0] = 99; yield 2; }
  await c2.run(g(null, e2, c2.io));
  assert.equal(ofType(m2, 'ws')[0].vars[0].value.re[0], 1);
});

test('valores acima de 1e6 elementos vão como resumo', () => {
  const n = 1e6 + 1;
  const re = new Float64Array(n); re[5] = -3; re[7] = 9;
  const big = makeMatrix(1, n, re);
  const e = wsEntry('big', big);
  assert.equal(e.value, null);
  assert.deepEqual(e.summary.size, [1, n]);
  assert.equal(e.summary.min, -3);
  assert.equal(e.summary.max, 9);
  assert.equal(e.summary.class, 'double');
  assert.equal(e.summary.complex, false);
  assert.equal(e.summary.first.length, 10);
  assert.equal(wsEntry('s', 3).summary, null);
  assert.equal(summarizeValue(true).class, 'logical');
});

test('conversão de erros: ScriptError, linha do erro e exceção desconhecida', async () => {
  const se = new ScriptError('undefinedFunction', { name: 'q' });
  se.line = 7; se.func = 'f';
  assert.deepEqual(errorToMessage(se, 1), { code: 'undefinedFunction', params: { name: 'q' }, message: se.message, line: 7, func: 'f' });
  const other = errorToMessage(new TypeError('boom'), 4);
  assert.equal(other.code, 'internalError');
  assert.equal(other.line, 4);
  assert.match(other.message, /boom/);

  const { c, msgs, env } = setup();
  function* main(rt, e, io) { yield 3; io.write('antes'); throw new RangeError('x'); }
  await c.run(main(null, env, c.io));
  assert.deepEqual(types(msgs).slice(-3), ['error', 'snapshot', 'done']);
  assert.equal(ofType(msgs, 'out')[0].text, 'antes\n'); // saída antes do erro chega primeiro
  assert.equal(ofType(msgs, 'error')[0].error.line, 3);
  assert.equal(msgs.at(-1).stats.ok, false);
});

test('saída em lotes: acima de 200 itens envia sem esperar', async () => {
  const { c, msgs, env } = setup({ step: 0 });
  function* main(rt, e, io) { yield 1; for (let i = 0; i < 450; i++) io.write(`l${i}`); yield 2; }
  await c.run(main(null, env, c.io));
  const outs = ofType(msgs, 'out');
  assert.ok(outs.length >= 3);
  assert.equal(outs.map((o) => o.text).join('').split('\n').length - 1, 450);
});

test('saída em lotes por tempo (~50 ms) e linhas enviadas por lote', async () => {
  const { c, msgs, env } = setup({ step: 1, checkEvery: 1, sliceMs: 1000 });
  function* main(rt, e, io) { for (let i = 1; i <= 200; i++) { yield i; io.write(`n${i}`); } }
  await c.run(main(null, env, c.io));
  assert.ok(ofType(msgs, 'out').length > 1);
  assert.ok(ofType(msgs, 'out').length < 50);
  assert.ok(ofType(msgs, 'line').length >= 2);
});

test('io: setFormat, clc, clearVars, display com formato e idioma', async () => {
  const msgs = [];
  const env = Object.create(null);
  const decls = Object.create(null);
  const c = new Conductor({ post: (m) => msgs.push(m), env, decls, now: clock(), yieldFn: async () => {}, lang: 'en', format: 'short' });
  const io = c.io;
  function* main(rt, e, i) {
    yield 1; e.a = 1; e.b = 2; decls.a = { name: 'a', typeName: 'real', varsize: false, size: null };
    i.display('p', Math.PI);
    i.setFormat('long'); i.display('p', Math.PI);
    assert.equal(i.format, 'long');
    assert.equal(i.setFormat('bogus'), false);
    i.display('e', rowVector([]));
    yield 2; i.write('x'); i.clc(); i.write('y');
    i.clearVars(['a']);
    yield 3;
  }
  await c.run(main(null, env, io));
  // o clc apaga o que ainda não tinha sido enviado
  assert.equal(ofType(msgs, 'out').map((o) => o.text).join(''), 'y\n');
  assert.deepEqual(ofType(msgs, 'format'), [{ type: 'format', format: 'long', seq: ofType(msgs, 'format')[0].seq }]);
  assert.equal(ofType(msgs, 'clc').length, 1);
  assert.deepEqual(ofType(msgs, 'cleared')[0].names, ['a']);
  assert.ok(!('a' in env) && 'b' in env && !('a' in decls));
  assert.deepEqual(Object.keys(ofType(msgs, 'snapshot')[0].env), ['b']);
});

test('pause, step e continue com devolução de controle entre fatias', async () => {
  const hooks = [];
  const { c, msgs, env } = setup({ checkEvery: 1, sliceMs: 0, yieldFn: async () => { const h = hooks.shift(); if (h) h(); } });
  function* main(rt, e, io) { for (let i = 1; i <= 6; i++) { yield i; io.write(`s${i}`); } }
  hooks.push(() => c.handle('pause'));
  const p = c.run(main(null, env, c.io));
  await new Promise((r) => setTimeout(r, 5));
  const paused = ofType(msgs, 'paused');
  assert.equal(paused.length, 1);
  assert.equal(c.state, 'paused');
  const line0 = paused[0].line;
  c.handle('step');
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(ofType(msgs, 'paused').length, 2);
  assert.equal(ofType(msgs, 'paused')[1].line, line0 + 1); // exatamente uma instrução
  assert.equal(ofType(msgs, 'done').length, 0);
  c.handle('continue');
  await p;
  assert.equal(ofType(msgs, 'done').length, 1);
  assert.equal(ofType(msgs, 'out').map((o) => o.text).join(''), 's1\ns2\ns3\ns4\ns5\ns6\n');
});

test('step além do fim termina; step em execução pausa na próxima linha', async () => {
  const { c, msgs, env } = setup({ checkEvery: 1, sliceMs: 0 });
  function* main() { yield 1; yield 2; }
  c.handle('step'); // ocioso: ignorado
  const p = c.run(main());
  c.handle('step'); // em execução: pede pausa
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(ofType(msgs, 'paused').length, 1);
  c.handle('step'); // executa a linha 1 e para na 2
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(ofType(msgs, 'paused').at(-1).line, 2);
  c.handle('step'); // executa a 2 e chega ao fim
  await p;
  assert.equal(msgs.at(-1).type, 'done');
});

test('pontos de parada pausam antes da linha', async () => {
  const { c, msgs } = setup({ checkEvery: 1 });
  function* main() { yield 1; yield 2; yield 3; yield 4; }
  c.setBreakpoints(new Set([3]));
  const p = c.run(main());
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(ofType(msgs, 'paused')[0].line, 3);
  c.handle('continue');
  await p;
  assert.equal(ofType(msgs, 'paused').length, 1);
  assert.equal(msgs.at(-1).stats.statements, 4);
});

test('laço longo devolve o controle ao laço de eventos', async () => {
  let yields = 0;
  const { c, env } = setup({ step: 1, checkEvery: 4, sliceMs: 10, yieldFn: async () => { yields++; } });
  function* main() { for (let i = 0; i < 1000; i++) yield 1; }
  await c.run(main(env));
  assert.ok(yields >= 10, `yields=${yields}`);
});

test('sessão persiste: segunda execução vê env e decls da primeira', async () => {
  const env = Object.create(null);
  const decls = Object.create(null);
  const run = async (gen) => { const msgs = []; const c = new Conductor({ post: (m) => msgs.push(m), env, decls, now: clock(), yieldFn: async () => {} }); await c.run(gen(c.io)); return msgs; };
  await run(function* (io) { yield 1; io.env.x = 41; });
  const m2 = await run(function* (io) { yield 1; io.env.x += 1; io.display('x', io.env.x); });
  assert.equal(ofType(m2, 'out')[0].text, 'x = 42\n');
});

test('makeSender numera mensagens', () => {
  const out = []; const s = makeSender((m) => out.push(m));
  s({ type: 'a' }); s({ type: 'b' });
  assert.deepEqual(out.map((m) => m.seq), [1, 2]);
});

// ---- host (Worker simulado) ----

class FakeWorker {
  constructor() { this.sent = []; this.terminated = false; FakeWorker.all.push(this); }
  postMessage(m) { this.sent.push(m); }
  terminate() { this.terminated = true; }
  say(m) { if (this.onmessage) this.onmessage({ data: m }); }
}
FakeWorker.all = [];

test('host: Stop = terminate + novo Worker + restore do último snapshot; aviso stopped', () => {
  FakeWorker.all = [];
  const got = [];
  const s = createSession({ workerUrl: 'http://x/runtime-worker.js', onMessage: (m) => got.push(m), createWorker: () => new FakeWorker() });
  const w1 = FakeWorker.all[0];
  s.run('x = 1', { format: 'long', lang: 'en' });
  assert.deepEqual(w1.sent, []); // aguarda `ready`
  w1.say({ type: 'ready' });
  assert.equal(w1.sent[0].type, 'run');
  assert.equal(w1.sent[0].format, 'long');
  w1.say({ type: 'snapshot', env: { x: 1 }, decls: {} });
  w1.say({ type: 'done', stats: {} });
  assert.equal(got.some((m) => m.type === 'ready'), false);
  s.run('while true; end');
  s.stop();
  assert.ok(w1.terminated);
  assert.equal(FakeWorker.all.length, 2);
  const w2 = FakeWorker.all[1];
  w2.say({ type: 'ready' });
  assert.deepEqual(w2.sent[0], { type: 'restore', snapshot: { env: { x: 1 }, decls: {}, format: 'long' } });
  assert.equal(got.at(-1).type, 'stopped');
  w1.say({ type: 'out', text: 'tarde\n' }); // mensagem do Worker antigo é descartada
  assert.equal(got.some((m) => m.text === 'tarde\n'), false);
  s.dispose();
  assert.ok(w2.terminated);
});

test('host: onLongRun após 10 s, uma vez', () => {
  FakeWorker.all = [];
  const timers = []; const calls = [];
  const s = createSession({ onMessage() {}, onLongRun: (sec) => calls.push(sec), createWorker: () => new FakeWorker(), setTimer: (fn, ms) => timers.push({ fn, ms }) - 0 || timers.length, clearTimer() {} });
  s.run('x');
  assert.equal(timers[0].ms, 10000);
  timers[0].fn();
  assert.deepEqual(calls, [10]);
  s.dispose();
});

test('host: console limitado a 10 000 linhas com aviso traduzido', () => {
  FakeWorker.all = [];
  const got = [];
  const s = createSession({ onMessage: (m) => got.push(m), createWorker: () => new FakeWorker() });
  const w = FakeWorker.all[0];
  w.say({ type: 'ready' });
  s.run('x', { lang: 'es' });
  const chunk = (a, b) => `${Array.from({ length: b - a }, (_, i) => `l${a + i}`).join('\n')}\n`;
  w.say({ type: 'out', text: chunk(0, 9000) });
  assert.equal(got.at(-1).dropped, 0);
  w.say({ type: 'out', text: chunk(9000, 12000) });
  const last = got.at(-1);
  assert.equal(last.dropped, 2000);
  assert.match(last.notice, /salida anterior truncada/);
  const con = s.getConsole();
  assert.equal(con.lines.length, MAX_CONSOLE_LINES);
  assert.equal(con.lines[0], 'l2000');
  assert.match(truncationNotice('pt-BR', 5), /truncada/);
  assert.match(truncationNotice('en-US', 5), /truncated/);
  w.say({ type: 'clc' });
  assert.equal(s.getConsole().lines.length, 0);
  s.dispose();
});

// ---- ponta a ponta com o tradutor (se já existir) ----

const translatorPath = new URL('../assets/js/script/translate/translate.js', import.meta.url);
const supportPath = new URL('../assets/js/script/translate/support.js', import.meta.url);
if (existsSync(translatorPath) && existsSync(supportPath)) {
  const runtime = await import('../assets/js/script/runtime/runtime.js');
  const translator = await import(translatorPath.href);
  const support = await import(supportPath.href);
  const rt = Object.freeze({ ...runtime, ...support });
  const tr = translator.translate || translator.default;

  const e2e = async (src, env = Object.create(null), decls = Object.create(null)) => {
    const r = tr(src, { mode: 'debug', knownVariables: Object.keys(env) });
    const code = typeof r === 'string' ? r : r.code ?? r.js ?? r.text ?? r.source ?? r.module;
    if (typeof code !== 'string') return { translateErrors: r.errors, msgs: [] };
    const mod = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
    const msgs = [];
    const c = new Conductor({ post: (m) => msgs.push(m), env, decls, now: clock(), yieldFn: async () => {} });
    await c.run(mod.main(rt, env, c.io));
    return { msgs, env, decls };
  };

  test('e2e: script traduzido exibe, publica e persiste o workspace', async () => {
    const env = Object.create(null); const decls = Object.create(null);
    const a = await e2e('x = 3\ny = x * 2;\nz = y + 1', env, decls);
    assert.equal(ofType(a.msgs, 'out').map((o) => o.text).join(''), 'x = 3\nz = 7\n');
    assert.equal(ofType(a.msgs, 'ws')[0].vars.map((v) => v.name).join(), 'x,z');
    const b = await e2e('x + z', env, decls); // lê variáveis da execução anterior
    assert.equal(ofType(b.msgs, 'out').map((o) => o.text).join(''), 'ans = 10\n');
  });

  test('e2e: erro de execução leva linha e código', async () => {
    const r = await e2e('a = 1;\nb = naoExiste + 1;');
    const err = ofType(r.msgs, 'error')[0].error;
    assert.equal(err.code, 'undefinedFunction');
    assert.equal(err.line, 2);
    assert.equal(r.msgs.at(-1).type, 'done');
  });
}

test('valor de função (opaco) vai ao workspace como resumo e fica fora do snapshot', async () => {
  const { c, msgs, env } = setup();
  const fh = Object.freeze({ type: 'function', kind: 'handle', name: 'f', text: '@f', * call() { return []; } });
  function* main(rt, e, io) { yield 1; e.f = fh; e.k = 2; io.publish('f', fh); }
  await c.run(main(null, env, c.io));
  const v = ofType(msgs, 'ws')[0].vars[0];
  assert.equal(v.value, null);
  assert.equal(v.summary.class, 'function');
  assert.equal(v.summary.text, '@f');
  const snap = ofType(msgs, 'snapshot')[0];
  assert.deepEqual(Object.keys(snap.env), ['k']);
  assert.deepEqual(snap.skipped, ['f']);
});

// ---- instalação do runtime a cada execução (contrato v2, seção 3) ----

function fakeRt(withSession = true) {
  const rt = { calls: [], sinks: {} };
  rt.setOutputSink = (f) => { rt.sinks.out = f; };
  rt.setWarningSink = (f) => { rt.sinks.warn = f; };
  rt.resetWarningState = () => { rt.calls.push('reset'); };
  if (withSession) rt.setSession = (h) => { rt.hooks = h; };
  return rt;
}

test('installRuntime: saída, avisos traduzidos, reset e ganchos de sessão a cada execução', async () => {
  const rt = fakeRt();
  const { c, msgs, env } = setup({ extra: { rt, lang: 'en' } });
  env.a = 1;
  function* main() {
    rt.sinks.out('via sink');
    rt.sinks.warn({ identifier: '', message: 'cuidado' });
    rt.hooks.setFormat('long');
    env.b = 2;
    rt.hooks.clearVars(['a']);
    yield 1;
    rt.hooks.clc();
  }
  await c.run(main());
  assert.deepEqual(rt.calls, ['reset']);
  const outs = ofType(msgs, 'out');
  assert.equal(outs[0].text, 'via sink\n');
  assert.equal(outs[1].text, 'Warning: cuidado\n');
  assert.equal(outs[1].kind, 'warning');
  assert.equal(rt.hooks.format(), 'long');
  assert.equal(rt.hooks.lang(), 'en');
  assert.deepEqual(rt.hooks.variableNames(), ['b']);
  assert.equal(ofType(msgs, 'format')[0].format, 'long');
  assert.deepEqual(ofType(msgs, 'cleared')[0].names, ['a']);
  assert.equal(ofType(msgs, 'clc').length, 1);
  await c.run((function* () { yield 1; })());
  assert.deepEqual(rt.calls, ['reset', 'reset']);
});

test('installRuntime: prefixo de aviso por idioma e runtime sem setSession', async () => {
  for (const [lang, pre] of [['pt-BR', 'Aviso: '], ['es', 'Advertencia: ']]) {
    const rt = fakeRt(false);
    const { c, msgs } = setup({ extra: { rt, lang } });
    await c.run((function* () { yield 1; rt.sinks.warn({ message: 'x' }); })());
    assert.equal(ofType(msgs, 'out')[0].text, `${pre}x\n`);
  }
});

test('erro do usuário (userError) mantém a mensagem exata, sem prefixo', async () => {
  const { c, msgs } = setup();
  await c.run((function* () { yield 1; throw new ScriptError('userError', { identifier: '', message: 'minha mensagem' }); })());
  const e = ofType(msgs, 'error')[0].error;
  assert.equal(e.code, 'userError');
  assert.equal(e.message, 'minha mensagem');
});

test('saída por execução é limitada em bytes, com aviso de truncamento; o snapshot omite variáveis grandes demais', async () => {
  const { Conductor } = await import('../assets/js/script/exec/conductor.js');
  const msgs = [];
  const c = new Conductor({ post: (m) => msgs.push(m), env: Object.create(null), decls: Object.create(null), format: 'short', lang: 'pt-BR', maxRunOutput: 1000, yieldFn: async () => {} });
  function* gen(rt, env, io) { for (let i = 0; i < 100; i++) { yield 1; io.write('x'.repeat(50)); } }
  await c.run(gen(null, c.env, c.io));
  const text = msgs.filter((m) => m.type === 'out').map((m) => m.text).join('');
  assert.ok(text.length < 1200, String(text.length));
  assert.match(text, /saída truncada/);
});
