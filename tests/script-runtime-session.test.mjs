import test from 'node:test';
import assert from 'node:assert/strict';
import { lookup, callFunction, names } from '../assets/js/script/runtime/registry.js';
import { setSession, getSession, setOutputSink, takeOutput } from '../assets/js/script/runtime/io.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import { ScriptError, RUNTIME_MESSAGES_PT } from '../assets/js/script/runtime/errors.js';
import { printText } from '../assets/js/script/runtime/fn-session.js';
import { fromRows, toRows, complexScalar, makeMatrix, empty } from '../assets/js/script/runtime/value.js';

// ---- utilidades -------------------------------------------------------------------------------

/** Sessão falsa: registra as chamadas aos ganchos. */
function fakeSession(over = {}) {
  const s = {
    calls: [], fmt: 'short', language: 'pt-BR', vars: [],
    format() { return s.fmt; },
    setFormat(f) { s.calls.push(['setFormat', f]); s.fmt = f; },
    lang() { return s.language; },
    clc() { s.calls.push(['clc']); },
    clearVars(n) { s.calls.push(['clearVars', n]); },
    variableNames() { return s.vars; },
    ...over,
  };
  return s;
}
/** Chama a função do registro como o executor faz para instruções: direto na entrada (maxOut 0 → []). */
const run = (name, ...args) => lookup(name).fn(args, 1);
const err = (fn) => { try { fn(); } catch (e) { assert.ok(e instanceof ScriptError, String(e)); return e; } return assert.fail('esperava ScriptError'); };
const withSession = (s, body) => { setSession(s); takeOutput(); try { return body(); } finally { setSession(null); } };
const R = (rows) => fromRows(rows);

test('setSession/getSession e exportação pelo runtime', () => {
  assert.equal(getSession(), null);
  const s = fakeSession();
  setSession(s);
  assert.equal(getSession(), s);
  assert.equal(runtime.getSession(), s);
  setSession(null);
  assert.equal(getSession(), null);
  setSession(42); // valor inválido volta a null
  assert.equal(getSession(), null);
  assert.equal(typeof runtime.setSession, 'function');
});

test('metadados: maxOut 0 para as de ambiente, class e π puras, nomes únicos', () => {
  for (const n of ['disp', 'print', 'clc', 'clear', 'format', 'who']) {
    const e = lookup(n);
    assert.equal(e.maxOut, 0, n);
    assert.equal(e.pure, false, n);
    assert.ok(Object.isFrozen(e) && e.doc.length > 5 && e.example.length > 1, n);
  }
  assert.equal(lookup('class').pure, true);
  assert.equal(lookup('class').retKind, 'char');
  assert.equal(lookup('π').pure, true);
  assert.equal(new Set(names()).size, names().length);
  for (const k of ['noEnvironment', 'badFormat', 'noOutput']) assert.ok(RUNTIME_MESSAGES_PT[k], k);
});

test('sem sessão: noEnvironment (menos class e π)', () => {
  for (const [n, a] of [['disp', [1]], ['print', [1]], ['clc', []], ['clear', []], ['format', []], ['who', []]]) {
    const e = err(() => run(n, ...a));
    assert.equal(e.code, 'noEnvironment', n);
    assert.deepEqual(e.params, { name: n });
  }
  assert.equal(callFunction('class', [1])[0], 'double');
  assert.equal(callFunction('π', [])[0], Math.PI);
});

test('disp/print: regras de várias entradas', () => {
  const s = fakeSession();
  withSession(s, () => {
    assert.deepEqual(run('disp', 5), []);
    run('print', 'x =', 5, 'fim');
    run('print', 'M:', R([[1, 2]]));
    run('disp', R([[1, 2], [3, 4]]));
    run('disp', 'a', empty(), 'b');
    run('disp', empty());
    assert.equal(takeOutput(), '5\nx = 5 fim\nM:\n     1     2\n     1     2\n     3     4\na b\n\n');
  });
});

test('disp usa o formato e o idioma da sessão', () => {
  const s = fakeSession({ fmt: 'long' });
  withSession(s, () => {
    run('disp', Math.PI);
    assert.equal(takeOutput(), '3.141592653589793\n');
    s.fmt = 'shortEng';
    run('disp', 12345.678);
    assert.match(takeOutput(), /12\.3457e\+03|12\.346e\+03|12\.3457e3/);
  });
  const en = fakeSession({ language: 'en' });
  withSession(en, () => {
    run('disp', makeMatrix(0, 3));
    assert.match(takeOutput(), /0×3 empty/);
  });
});

test('disp escreve pelo setOutputSink quando instalado', () => {
  const got = [];
  setOutputSink((t) => got.push(t));
  try { withSession(fakeSession(), () => run('disp', 1)); } finally { setOutputSink(null); }
  assert.deepEqual(got, ['1\n']);
});

test('printText', () => {
  assert.equal(printText([], { format: 'short', lang: 'pt-BR' }), '\n');
  assert.equal(printText(['a', 1, true], { format: 'short', lang: 'pt-BR' }), 'a 1 1\n');
});

test('clc, clear, format, who', () => {
  const s = fakeSession({ vars: ['b', 'a', 'c'] });
  withSession(s, () => {
    assert.deepEqual(run('clc'), []);
    run('clear');
    run('clear', 'x', 'y');
    run('clear', 'all');
    run('format', 'long');
    run('format', 'LONGENG');
    run('format', 'shortEng');
    run('format');
    run('format', 'compact');
    assert.deepEqual(s.calls, [
      ['clc'], ['clearVars', null], ['clearVars', ['x', 'y']], ['clearVars', null],
      ['setFormat', 'long'], ['setFormat', 'longEng'], ['setFormat', 'shortEng'], ['setFormat', 'short'],
    ]);
    assert.equal(err(() => run('format', 'rat')).code, 'badFormat');
    assert.equal(err(() => run('format', 3)).code, 'badArgument');
    assert.equal(err(() => run('clear', 3)).code, 'badArgument');
    run('who');
    assert.equal(takeOutput(), 'Variáveis no workspace:\na  b  c\n');
    s.vars = [];
    s.language = 'en';
    run('who');
    assert.equal(takeOutput(), 'No variables in the workspace.\n');
    s.language = 'es';
    run('who');
    assert.equal(takeOutput(), 'No hay variables en el espacio de trabajo.\n');
  });
});

test('callFunction com maxOut 0: nargout 1 devolve [], 2 recusa', () => {
  withSession(fakeSession(), () => {
    assert.deepEqual(callFunction('disp', [1], 1), []);
    assert.deepEqual(callFunction('disp', [1], 0), []);
    assert.equal(err(() => callFunction('disp', [1], 2)).code, 'tooManyOutputs');
    assert.equal(takeOutput(), '1\n1\n');
  });
  assert.equal(err(() => callFunction('disp', [1], 1)).code, 'noEnvironment');
});

test('aridade pelo registro', () => {
  assert.equal(err(() => callFunction('disp', [])).code, 'tooFewInputs');
  assert.equal(err(() => callFunction('clc', [1])).code, 'tooManyInputs');
  assert.equal(err(() => callFunction('format', ['a', 'b'])).code, 'tooManyInputs');
  assert.equal(err(() => callFunction('who', [1])).code, 'tooManyInputs');
});

test('class', () => {
  const c = (v) => callFunction('class', [v])[0];
  assert.equal(c(1), 'double');
  assert.equal(c(R([[1, 2]])), 'double');
  assert.equal(c(complexScalar(1, 2)), 'double');
  assert.equal(c(true), 'logical');
  assert.equal(c(makeMatrix(1, 2, Float64Array.of(1, 0), null, true)), 'logical');
  assert.equal(c('abc'), 'char');
  assert.equal(c({ type: 'function', callSync: () => [] }), 'function_handle');
  assert.equal(c({ type: 'sys', kind: 'tf' }), 'tf');
  assert.equal(err(() => callFunction('class', [])).code, 'tooFewInputs');
});

test('π', () => {
  assert.equal(callFunction('π', [])[0], Math.PI);
  assert.equal(callFunction('π', [])[0], callFunction('pi', [])[0]);
  const M = callFunction('π', [2, 3])[0];
  assert.deepEqual([M.rows, M.cols], [2, 3]);
  assert.deepEqual(toRows(M), [[Math.PI, Math.PI, Math.PI], [Math.PI, Math.PI, Math.PI]]);
  assert.equal(lookup('π').retClass, 'alwaysReal');
});

test("exist(nome, 'var'): consulta as variáveis da sessão (inclusive ocultas) e recusa outras formas", () => {
  const s = fakeSession({ vars: ['a', 'oculta'] });
  withSession(s, () => {
    assert.deepEqual(run('exist', 'a', 'var'), [1]);
    assert.deepEqual(run('exist', 'oculta', 'var'), [1]);
    assert.deepEqual(run('exist', 'zz', 'var'), [0]);
    assert.equal(err(() => run('exist', 'a', 'file')).code, 'badArgument');
    assert.equal(err(() => run('exist', 5, 'var')).code, 'badArgument');
  });
  assert.equal(err(() => run('exist', 'a', 'var')).code, 'noEnvironment');
});
