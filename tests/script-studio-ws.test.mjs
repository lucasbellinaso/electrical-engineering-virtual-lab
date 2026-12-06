// Workspace do Script Studio (parte 5): literal de valor com ida e volta pelo tradutor/runtime, validação de
// nome, comandos e regras de ativação do menu (experiments/script-studio/ws-core.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { runScript } from './helpers/run-script.mjs';
import {
  valueLiteral, validateVarName, menuPlan, varInfo, plotKind, cmdRename, cmdPlot, cmdClear, cmdClearAll, cmdDisplay, MAX_LITERAL_ELEMENTS,
} from '../experiments/script-studio/ws-core.js';

const same = (a, b) => Object.is(a, b);
function assertSameValue(a, b, msg) {
  if (a && a.type === 'matrix') {
    assert.ok(b && b.type === 'matrix', `${msg}: esperava matriz, veio ${JSON.stringify(b)}`);
    assert.equal(b.rows, a.rows, `${msg}: linhas`);
    assert.equal(b.cols, a.cols, `${msg}: colunas`);
    assert.equal(!!b.logical, !!a.logical, `${msg}: logical`);
    assert.equal(!!b.im, !!a.im, `${msg}: complexo`);
    for (let k = 0; k < a.re.length; k++) {
      assert.ok(same(a.re[k], b.re[k]), `${msg}: re[${k}] ${a.re[k]} != ${b.re[k]}`);
      if (a.im) assert.ok(same(a.im[k], b.im[k]), `${msg}: im[${k}] ${a.im[k]} != ${b.im[k]}`);
    }
  } else {
    assert.equal(typeof b, typeof a, `${msg}: tipo`);
    assert.ok(typeof a === 'number' ? same(a, b) : a === b, `${msg}: ${a} != ${b}`);
  }
}

// Cada fonte cria `x`; o literal gerado, lido de volta como `y = <literal>;`, deve dar o mesmo valor.
const CASES = [
  'x = 5;', 'x = -3.25;', 'x = 0.1;', 'x = 1/3;', 'x = pi;', 'x = 1e21;', 'x = 1.5e-300;', 'x = 5e-324;', 'x = 1.7976931348623157e308;',
  'x = -0;', 'x = NaN;', 'x = Inf;', 'x = -Inf;',
  'x = [1 2 3];', 'x = [1; 2; 3];', 'x = [1 2; 3 4];', 'x = [1.1 -2.2; 3.3e10 NaN; Inf -Inf];', 'x = [];', 'x = zeros(0,3);', 'x = zeros(2,0);',
  'x = 1:5;', 'x = 0:0.1:1;', 'x = [0.1+0.2 1/7 sqrt(2)];',
  'x = 1+2i;', 'x = 1-2i;', 'x = -1.5-0.25i;', 'x = 3i;', 'x = complex(3, 0);', 'x = [1+2i 3-4i; -5i 6];', 'x = complex(NaN, 1);', 'x = complex(1, Inf);',
  'x = [complex(NaN,-Inf) 2+1i];', 'x = complex(zeros(0,3), zeros(0,3));', 'x = 1e-7+2e20i;',
  'x = true;', 'x = false;', 'x = [true false true];', 'x = logical([1 0; 0 1]);', 'x = logical(zeros(0,3));', 'x = [1 2 3] > 2;',
  "x = 'abc';", "x = '';", "x = 'it''s';", 'x = "aspas";', "x = ['a' 10 'b'];", "x = ['tab' 9 'x' 13];", "x = 'ação π';",
  'int x = 7;', 'int x = [1 2; 3 4];', 'int x = 2^53 - 1;', 'int x = -2^53 + 1;', 'varsize int x = [];',
  'x = ones(10, 100) / 3;',
];
for (const src of CASES) {
  test(`literal: ida e volta de ${src}`, async () => {
    const a = await runScript(src);
    assert.equal(a.error, null, src);
    const lit = valueLiteral(a.env.x);
    assert.ok(lit.ok, `${src}: ${JSON.stringify(lit)}`);
    const b = await runScript(`y = ${lit.text};`);
    assert.equal(b.error, null, `${src} -> ${lit.text}: ${b.error && b.error.message}`);
    assertSameValue(a.env.x, b.env.y, `${src} -> ${lit.text}`);
  });
}

test('literal: formas legíveis', () => {
  const lit = (v) => valueLiteral(v).text;
  assert.equal(lit(5), '5');
  assert.equal(lit(NaN), 'NaN');
  assert.equal(lit(-Infinity), '-Inf');
  assert.equal(lit(true), 'true');
  assert.equal(lit('it\'s'), "'it''s'");
  const m = { type: 'matrix', rows: 2, cols: 2, re: Float64Array.of(1, 3, 2, 4), im: null, logical: false };
  assert.equal(lit(m), '[1 2; 3 4]');
  const c = { type: 'matrix', rows: 1, cols: 1, re: Float64Array.of(1), im: Float64Array.of(2), logical: false };
  assert.equal(lit(c), '1+2i');
  assert.equal(lit({ ...c, im: Float64Array.of(-2) }), '1-2i');
  const col = { type: 'matrix', rows: 3, cols: 1, re: Float64Array.of(1, 2, 3), im: null, logical: false };
  assert.equal(lit(col), '[1; 2; 3]');
  assert.equal(lit({ ...col, logical: true }), 'logical([1; 1; 1])');
});

test('literal: precisão completa (17 dígitos) sem perda', () => {
  for (const x of [0.1 + 0.2, 1 / 3, Math.PI, 2 ** -1074, Number.MAX_VALUE, 123456789.123456789]) {
    assert.equal(Number(valueLiteral(x).text), x);
  }
});

test('literal: limite de 10 000 elementos, resumo e tipos sem literal', () => {
  const big = (n) => ({ type: 'matrix', rows: 1, cols: n, re: new Float64Array(n), im: null, logical: false });
  assert.equal(MAX_LITERAL_ELEMENTS, 10000);
  assert.ok(valueLiteral(big(10000)).ok);
  assert.deepEqual(valueLiteral(big(10001)), { ok: false, reason: 'large' });
  assert.deepEqual(valueLiteral(null), { ok: false, reason: 'large' });
  assert.deepEqual(valueLiteral({ type: 'sys', kind: 'tf', core: {} }), { ok: false, reason: 'none' });
  assert.deepEqual(valueLiteral({ type: 'function' }), { ok: false, reason: 'none' });
  assert.deepEqual(valueLiteral('x'.repeat(10001)), { ok: false, reason: 'large' });
  assert.ok(valueLiteral('x'.repeat(10000)).ok);
});

test('literal: valores do workspace real (clone estruturado, sistemas e funções)', async () => {
  const r = await runScript('G = tf([1], [1 2 1]);\nf = @(t) t.^2;\nx = 4;');
  assert.equal(valueLiteral(r.env.G).ok, false);
  assert.equal(valueLiteral(r.env.f).ok, false);
  assert.equal(valueLiteral(r.env.x).text, '4');
});

test('nome: identificadores válidos', () => {
  for (const n of ['x', 'Vout', 'x_1', '_a', 'α', 'τ2', 'pi', 'sin', 'ans']) assert.equal(validateVarName(n).ok, true, n);
  assert.equal(validateVarName('  novo  ').name, 'novo');
});
test('nome: inválidos, reservados, existentes', () => {
  assert.equal(validateVarName('').code, 'empty');
  assert.equal(validateVarName('   ').code, 'empty');
  assert.equal(validateVarName(null).code, 'empty');
  for (const n of ['1x', 'a b', 'a-b', 'x+1', "a'", 'x(1)', 'é', 'a.b', 'ΑΒ', '3']) assert.equal(validateVarName(n).code, 'invalid', n);
  for (const n of ['end', 'for', 'if', 'while', 'function', 'return', 'int', 'real', 'complex', 'bool', 'char', 'sys', 'varsize', 'model', 'π']) assert.equal(validateVarName(n).code, 'reserved', n);
  assert.equal(validateVarName('y', { existing: ['x', 'y'] }).code, 'exists');
  assert.equal(validateVarName('y', { existing: new Set(['y']) }).code, 'exists');
  assert.equal(validateVarName('x', { existing: ['x'], current: 'x' }).code, 'same');
  assert.equal(validateVarName('z', { existing: ['x'], current: 'x' }).ok, true);
});

test('comandos', () => {
  assert.equal(cmdDisplay('x'), 'x');
  assert.equal(cmdClear('x'), "clear('x')");
  assert.equal(cmdClearAll(), 'clear');
  assert.equal(cmdPlot('x', 'numeric'), 'figure; plot(x)');
  assert.equal(cmdPlot('G', 'sys'), 'step(G)');
  assert.equal(cmdRename('x', 'y'), "y = x; clear('x')");
  assert.equal(cmdRename('x', 'y', 'int'), "int y = x; clear('x')");
});

test('comandos: renomear e apagar funcionam no runtime, inclusive int', async () => {
  const env = Object.create(null);
  let r = await runScript('x = [1 2 3]; k = 2;', { env });
  r = await runScript(`${cmdRename('x', 'y')}\n`, { env });
  assert.equal(r.error, null);
  assert.deepEqual(Object.keys(env).sort(), ['k', 'y']);
  r = await runScript(`${cmdRename('k', 'm', 'int')}\n`, { env });
  assert.equal(r.error, null);
  assert.deepEqual(Object.keys(env).sort(), ['m', 'y']);
  r = await runScript(`${cmdClear('y')}\n`, { env });
  assert.deepEqual(Object.keys(env), ['m']);
  r = await runScript(`${cmdClearAll()}\n`, { env });
  assert.deepEqual(Object.keys(env), []);
});

test('renomear para nome de variável oculta (criada com ;) é recusado pelo runtime e preserva a original', async () => {
  const env = Object.create(null);
  await runScript('x = [1 2 3]; oculta = 99;', { env }); // `;` não publica: a página não conhece `oculta`
  const msg = 'Já existe uma variável chamada oculta; nada foi renomeado.';
  const cmd = cmdRename('x', 'oculta', undefined, msg);
  assert.match(cmd, /^if exist\('oculta', 'var'\), error\(/);
  const r = await runScript(`${cmd}\n`, { env });
  assert.ok(r.error, 'esperava erro');
  assert.ok(r.error.message.includes(msg), r.error.message);
  assert.deepEqual(Object.keys(env).sort(), ['oculta', 'x']);
  assert.equal(env.oculta, 99, 'a variável oculta não pode ser sobrescrita');
  assert.equal(env.x.rows * env.x.cols, 3, 'x continua intacta');
  // com nome livre, o mesmo comando renomeia normalmente (também com int)
  const ok = await runScript(`${cmdRename('x', 'novo', undefined, msg)}\n`, { env });
  assert.equal(ok.error, null);
  assert.deepEqual(Object.keys(env).sort(), ['novo', 'oculta']);
  await runScript('int k = 3;', { env });
  const okInt = await runScript(`${cmdRename('k', 'm', 'int', msg)}\n`, { env });
  assert.equal(okInt.error, null);
  assert.ok('m' in env && !('k' in env));
  // mensagem com apóstrofo e % não quebra o comando
  const r2 = await runScript(`${cmdRename('m', 'oculta', 'int', "can't 100%")}\n`, { env });
  assert.ok(r2.error && r2.error.message.includes("can't 100%"), JSON.stringify(r2.error));
  assert.ok('m' in env);
});

test('comandos: plot(x) e step(G) rodam sem erro', async () => {
  const env = Object.create(null);
  await runScript('x = [1 4 9]; G = tf([1], [1 2 1]);', { env });
  assert.equal((await runScript('figure; plot(x)', { env })).error, null);
  assert.equal((await runScript('step(G)', { env })).error, null);
});

test('info e plotar', () => {
  const m = (rows, cols, extra = {}) => ({ type: 'matrix', rows, cols, re: new Float64Array(rows * cols), im: null, logical: false, ...extra });
  assert.equal(plotKind(varInfo({ value: m(1, 100) })), 'numeric');
  assert.equal(plotKind(varInfo({ value: m(3, 3) })), 'numeric');
  assert.equal(plotKind(varInfo({ value: 5 })), null);
  assert.equal(plotKind(varInfo({ value: m(1, 3, { im: new Float64Array(3) }) })), null);
  assert.equal(plotKind(varInfo({ value: m(1, 3, { logical: true }) })), null);
  assert.equal(plotKind(varInfo({ value: 'abc' })), null);
  assert.equal(plotKind(varInfo({ value: { type: 'sys', kind: 'tf', core: {} } })), 'sys');
  assert.equal(plotKind(varInfo({ value: null, summary: { size: [1, 2000000], class: 'double', complex: false } })), 'numeric');
  assert.equal(plotKind(varInfo({ value: null, summary: { size: [1, 1], class: 'function' } })), null);
});

test('regras de ativação do menu', () => {
  const vec = { value: { type: 'matrix', rows: 1, cols: 5, re: new Float64Array(5), im: null, logical: false } };
  const on = menuPlan(vec, {});
  for (const k of ['display', 'plot', 'copyName', 'copyValue', 'rename', 'clear', 'clearAll']) assert.equal(on[k].enabled, true, k);
  assert.equal(on.editor.enabled, false);
  assert.equal(on.editor.reason, 'soon');
  const only = (p) => Object.entries(p).filter(([k, v]) => k !== 'info' && v.enabled).map(([k]) => k).sort();
  for (const [ctx, reason] of [[{ running: true }, 'busy'], [{ paused: true }, 'busy'], [{ fastPanel: true }, 'fast'], [{ frame: true }, 'frame']]) {
    const p = menuPlan(vec, ctx);
    assert.deepEqual(only(p), ['copyName', 'copyValue'], JSON.stringify(ctx));
    assert.equal(p.display.reason, reason);
  }
  assert.equal(menuPlan({ value: 5 }, {}).plot.reason, 'noPlot');
  const sys = menuPlan({ value: { type: 'sys', kind: 'ss', core: {} } }, {});
  assert.equal(sys.plot.enabled, true);
  assert.equal(sys.copyValue.reason, 'noLiteral');
  assert.equal(menuPlan({ value: null, summary: { size: [1, 2e6], class: 'double' } }, {}).copyValue.reason, 'tooLarge');
  assert.equal(menuPlan({ value: null, summary: { size: [1, 1], class: 'function' } }, {}).copyValue.enabled, false);
});
