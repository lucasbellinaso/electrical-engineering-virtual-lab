// Declaração `int`: faixa exata (±2^53), exibição como inteiro, tipo no Workspace e idivide.
// Paridade depuração x Fast Run (docs/SCRIPT-STUDIO.md 6.1; SCRIPT-RUNTIME.md "Declarações").
import test from 'node:test';
import assert from 'node:assert/strict';
import { translate } from '../assets/js/script/translate/translate.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';
import { Conductor, wsEntry } from '../assets/js/script/exec/conductor.js';

const rt = { ...runtime, ...support };

async function run(src, mode) {
  const r = translate(src, { mode });
  assert.ok(r.ok, JSON.stringify(r.errors));
  const mod = await import(`data:text/javascript;base64,${Buffer.from(r.code).toString('base64')}`);
  const env = Object.create(null);
  const decls = Object.create(null);
  const msgs = [];
  const c = new Conductor({ post: (m) => msgs.push(m), env, decls, rt, yieldFn: async () => {} });
  rt.setSession({ format: () => 'short', setFormat() {}, lang: () => 'pt-BR', clc() {}, clearVars() {}, variableNames: () => Object.keys(env) });
  rt.setActiveIo(c.io);
  try {
    if (mode === 'fast') c.runFast(() => mod.main(rt, env, c.io));
    else await c.run(mod.main(rt, env, c.io), { executableLines: r.executableLines, name: 't' });
  } finally { rt.setSession(null); }
  const out = msgs.filter((m) => m.type === 'out').map((m) => m.text).join('');
  const error = (msgs.find((m) => m.type === 'error') || {}).error || null;
  const ws = new Map();
  for (const m of msgs) if (m.type === 'ws') for (const v of m.vars) ws.set(v.name, v);
  return { out, error, env, ws };
}

// `implicit`: o Fast Run não exibe nada sem `;` (seção 4); a comparação de saída então só vale com disp/print.
async function both(src, { implicit = false } = {}) {
  const d = await run(src, 'debug');
  const f = await run(src, 'fast');
  if (!implicit) assert.equal(f.out, d.out, `saída difere: ${src}`);
  assert.equal(f.error && f.error.code, d.error && d.error.code, `erro difere: ${src}`);
  assert.equal(f.error && f.error.line, d.error && d.error.line, `linha do erro difere: ${src}`);
  return d;
}

test('int: 2^53 - 1 é aceito; 2^53 (c + 1) é erro declClass com a linha, nos dois modos', async () => {
  const ok = await both('int c = 2^53 - 1;\nc', { implicit: true });
  assert.equal(ok.error, null);
  assert.equal(ok.out, 'c = 9007199254740991\n');
  assert.equal((await both('int c = 2^53;')).error.code, 'declClass');
  const bad = await both('int c = 2^53 - 1;\nc = c + 1;\n');
  assert.equal(bad.error.code, 'declClass');
  assert.equal(bad.error.line, 2);
  assert.match(bad.error.message, /fora da faixa exata de inteiros \(±2\^53\)/);
  assert.equal(bad.env.c, 2 ** 53 - 1); // a variável não mudou
});

test('int: -2^53 aceito, -2^53 - 1 (arredonda para -2^53 - 2) é erro; matriz e escrita indexada', async () => {
  assert.equal((await both('int c = -2^53 + 1;\nc', { implicit: true })).out, 'c = -9007199254740991\n');
  assert.equal((await both('int c = -2^53 + 1;\nc = c - 1;')).error.code, 'declClass');
  assert.equal((await both('int v = [1 2 3];\nv(2) = 2^60;')).error.code, 'declClass');
  assert.equal((await both('int v = [1 2 3];\nv(2) = 2^53;')).error.code, 'declClass');
  assert.equal((await both('varsize int v = [1 2 3];\nv(5) = 2^53 - 1;')).error, null);
  assert.equal((await both('int v = [1 2 2^54];')).error.code, 'declClass');
});

test('int: contadores em laço (depuração e Fast Run) e limite alcançado no laço', async () => {
  const r = await both('int n = 0;\nfor k = 1:1000\n  n = n + k;\nend\nn', { implicit: true });
  assert.equal(r.out, 'n = 500500\n');
  const e = await both('int n = 2^53 - 4;\nfor k = 1:10\n  n = n + 1;\nend');
  assert.equal(e.error.code, 'declClass');
  assert.equal(e.env.n, 2 ** 53 - 1);
});

test('int: escrita direta A(i) em laço (fase 5) também verifica a faixa e a integralidade', async () => {
  const ok = await both('int A = zeros(1, 50);\nfor i = 1:50\n  A(i) = i * i;\nend\ndisp(A(50))');
  assert.equal(ok.out, '2500\n');
  assert.equal((await both('int A = zeros(1, 5);\nfor i = 1:5\n  A(i) = 2^53 * i;\nend')).error.code, 'declClass');
  assert.equal((await both('int A = zeros(1, 5);\nfor i = 1:5\n  A(i) = i / 2;\nend')).error.code, 'declClass');
});

test('int: exibição sem notação científica em x, disp(x) e print; double comum não muda', async () => {
  const r = await both('int c = 2^53 - 1;\ndisp(c)\nprint("c =", c)\nint v = [1 2^52];\nv\nd = 2^53\ndisp(d)\nx = 123456', { implicit: true });
  assert.equal(r.out, [
    '9007199254740991', 'c = 9007199254740991',
    'v =', '                  1   4503599627370496', 'd = 9.0072e+15', '9.0072e+15', 'x = 123456', '',
  ].join('\n'));
});

test('int: exibição em função (variável local declarada int)', async () => {
  const r = await both('f();\nfunction f()\n  int a = 2^53 - 1\n  disp(a)\nend', { implicit: true });
  assert.equal(r.out, 'a = 9007199254740991\n9007199254740991\n');
  assert.equal((await run('f();\nfunction f()\n  int a = 2^53 - 1;\n  disp(a)\nend', 'fast')).out, '9007199254740991\n');
});

test('Workspace: entrada informa decl "int"; class(x) continua double', async () => {
  const r = await both('int c = 2^53 - 1\nz = 3\nk = class(c)', { implicit: true });
  assert.equal(r.ws.get('c').decl, 'int');
  assert.equal(r.ws.get('z').decl, undefined);
  assert.equal(r.env.k, 'double');
  assert.equal(wsEntry('a', 1, { typeName: 'real' }).decl, undefined);
  assert.equal(wsEntry('a', 1, { typeName: 'int' }).decl, 'int');
});

test('idivide: fix, floor, ceil, round, sinais e broadcasting (nos dois modos)', async () => {
  const r = await both([
    'a = [7 -7 7 -7 8 -9 0];', 'b = [2 2 -2 -2 4 3 5];',
    "disp(idivide(a, b))", "disp(idivide(a, b, 'fix'))", "disp(idivide(a, b, 'floor'))",
    "disp(idivide(a, b, 'ceil'))", "disp(idivide(a, b, 'round'))",
    "disp(idivide([10; 20], [3 4]))", 'disp(idivide(5, 2, "round"))',
  ].join('\n'));
  assert.equal(r.error, null);
  assert.equal(r.out, [
    '     3    -3    -3     3     2    -3     0', '     3    -3    -3     3     2    -3     0',
    '     3    -4    -4     3     2    -3     0', '     4    -3    -3     4     2    -3     0',
    '     4    -4    -4     4     2    -3     0', '     3     2\n     6     5', '3',
  ].join('\n') + '\n');
});

test('idivide: bordas (2^53, sem -0, erros)', () => {
  const f = (a, b, o) => runtime.callFunction('idivide', o ? [a, b, o] : [a, b])[0];
  assert.equal(f(2 ** 53, 3), 3002399751580330);
  assert.equal(f(2 ** 53 - 1, 2, 'floor'), 4503599627370495);
  assert.equal(f(2 ** 53 - 1, 2, 'round'), 4503599627370496);
  assert.ok(Object.is(f(0, -3), 0));
  assert.ok(Object.is(f(1, -3, 'ceil'), 0) || f(1, -3, 'ceil') === 0);
  for (const bad of [[1, 0], [1.5, 2], [1, NaN], [Infinity, 2], [1, 2, 'x'], [1, 2, 'Floor']]) {
    assert.throws(() => f(...bad), (e) => typeof e.code === 'string', JSON.stringify(bad));
  }
  assert.throws(() => runtime.callFunction('idivide', [runtime.complexScalar(1, 1), 2]));
});
