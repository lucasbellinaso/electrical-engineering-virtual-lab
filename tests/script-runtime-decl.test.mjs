import test from 'node:test';
import assert from 'node:assert/strict';
import { declare, checkAssign, redeclare, TYPE_NAMES } from '../assets/js/script/runtime/decl.js';
import { ScriptError } from '../assets/js/script/runtime/errors.js';
import { fromRows, toRows, complexScalar, makeMatrix, isComplex, empty } from '../assets/js/script/runtime/value.js';

const code = (fn) => { try { fn(); } catch (e) { assert.ok(e instanceof ScriptError, String(e)); return e; } assert.fail('esperava ScriptError'); };
const sys = { type: 'sys', kind: 'tf' };
const lg = makeMatrix(1, 2, Float64Array.of(1, 0), null, true);

test('declare cria o registro', () => {
  assert.deepEqual(declare('x', 'real'), { name: 'x', typeName: 'real', varsize: false, size: null });
  assert.equal(declare('x', 'int', { varsize: true }).varsize, true);
  assert.throws(() => declare('x', 'float'), RangeError);
  assert.deepEqual(TYPE_NAMES, ['int', 'real', 'complex', 'bool', 'char', 'sys']);
});

test('real: aceita double real, rejeita o resto', () => {
  const d = declare('x', 'real', { varsize: true });
  assert.equal(checkAssign(d, 2.5), 2.5);
  const m = fromRows([[1, NaN], [Infinity, 4]]);
  assert.equal(checkAssign(d, m), m);
  for (const bad of [true, lg, 'abc', complexScalar(1, 2), sys]) {
    const e = code(() => checkAssign(d, bad));
    assert.equal(e.code, 'declClass');
    assert.equal(e.params.name, 'x');
    assert.match(e.params.decl, /^real/);
  }
  assert.match(code(() => checkAssign(d, complexScalar(1, 2))).params.got, /complexo/);
});

test('int: só inteiros finitos', () => {
  const d = declare('k', 'int', { varsize: true });
  assert.equal(checkAssign(d, 3), 3);
  assert.equal(checkAssign(d, -0), -0);
  const m = fromRows([[1, 2], [3, 4]]);
  assert.equal(checkAssign(d, m), m);
  assert.equal(checkAssign(d, empty()).rows, 0);
  for (const bad of [2.5, NaN, Infinity, -Infinity, fromRows([[1, 2.5]]), fromRows([[1, NaN]]), true, 'a', complexScalar(1, 0)]) {
    assert.equal(code(() => checkAssign(d, bad)).code, 'declClass');
  }
  assert.match(code(() => checkAssign(d, 2.5)).params.got, /não inteiro/);
  assert.match(code(() => checkAssign(d, NaN)).message, /NaN/);
});

test('complex: real vira complexo com imaginário zero, sem alterar o original', () => {
  const d = declare('z', 'complex', { varsize: true });
  const a = checkAssign(d, 3);
  assert.ok(isComplex(a));
  assert.deepEqual(toRows(a, { im: true }), { re: [[3]], im: [[0]] });
  const src = fromRows([[1, 2], [3, 4]]);
  const b = checkAssign(d, src);
  assert.ok(isComplex(b));
  assert.deepEqual(toRows(b, { im: true }).im, [[0, 0], [0, 0]]);
  assert.equal(src.im, null);
  assert.notEqual(b.re, src.re);
  const c = complexScalar(1, 2);
  assert.equal(checkAssign(d, c), c);
  for (const bad of [true, lg, 'x', sys]) assert.equal(code(() => checkAssign(d, bad)).code, 'declClass');
});

test('bool, char e sys', () => {
  const b = declare('b', 'bool', { varsize: true });
  assert.equal(checkAssign(b, true), true);
  assert.equal(checkAssign(b, lg), lg);
  for (const bad of [1, fromRows([[1, 0]]), 'a', sys]) assert.equal(code(() => checkAssign(b, bad)).code, 'declClass');
  const c = declare('c', 'char', { varsize: true });
  assert.equal(checkAssign(c, 'abc'), 'abc');
  assert.equal(checkAssign(c, ''), '');
  for (const bad of [1, true, empty()]) assert.equal(code(() => checkAssign(c, bad)).code, 'declClass');
  const s = declare('s', 'sys');
  assert.equal(checkAssign(s, sys), sys);
  assert.equal(code(() => checkAssign(s, 1)).code, 'declClass');
  assert.equal(code(() => checkAssign(s, { type: 'function' })).code, 'declClass');
});

test('tamanho fixo: a primeira atribuição fixa, outras são verificadas', () => {
  const d = declare('A', 'real');
  assert.equal(d.size, null);
  checkAssign(d, fromRows([[1, 2], [3, 4]]));
  assert.deepEqual(d.size, [2, 2]);
  checkAssign(d, fromRows([[5, 6], [7, 8]]));
  const e = code(() => checkAssign(d, 1));
  assert.equal(e.code, 'declSize');
  assert.deepEqual(e.params, { name: 'A', r: 2, c: 2, r2: 1, c2: 1 });
  assert.equal(code(() => checkAssign(d, fromRows([[1, 2, 3]]))).code, 'declSize');
  assert.deepEqual(d.size, [2, 2]);
});

test('escalar fixo rejeita vetor; erro de classe tem prioridade e não fixa o tamanho', () => {
  const d = declare('x', 'real');
  assert.equal(code(() => checkAssign(d, 'abc')).code, 'declClass');
  assert.equal(d.size, null);
  checkAssign(d, 1);
  assert.deepEqual(d.size, [1, 1]);
  assert.equal(code(() => checkAssign(d, fromRows([[1, 2]]))).code, 'declSize');
  const t = declare('t', 'char');
  checkAssign(t, 'abc');
  assert.deepEqual(t.size, [1, 3]);
  assert.equal(code(() => checkAssign(t, 'abcd')).code, 'declSize');
});

test('tamanho fixo é verificado depois da conversão complexa (mesmo tamanho)', () => {
  const d = declare('z', 'complex');
  checkAssign(d, fromRows([[1, 2]]));
  assert.equal(code(() => checkAssign(d, 1)).code, 'declSize');
  assert.ok(isComplex(checkAssign(d, fromRows([[3, 4]]))));
});

test('varsize aceita qualquer tamanho, mas continua verificando a classe', () => {
  const d = declare('v', 'real', { varsize: true });
  checkAssign(d, 1);
  checkAssign(d, fromRows([[1, 2, 3]]));
  checkAssign(d, empty());
  assert.equal(d.size, null);
  assert.equal(code(() => checkAssign(d, true)).code, 'declClass');
});

test('inicializar com [] torna a variável varsize; 0×3 fixa o tamanho', () => {
  const d = declare('x', 'real');
  checkAssign(d, empty());
  assert.equal(d.varsize, true);
  checkAssign(d, fromRows([[1, 2, 3]]));
  const e = declare('e', 'real');
  checkAssign(e, makeMatrix(0, 3));
  assert.equal(e.varsize, false);
  assert.deepEqual(e.size, [0, 3]);
  assert.equal(code(() => checkAssign(e, 1)).code, 'declSize');
  const c = declare('c', 'char');
  checkAssign(c, '');
  assert.equal(c.varsize, true);
});

test('checkAssign não altera o valor recebido', () => {
  const d = declare('A', 'complex', { varsize: true });
  const m = fromRows([[1, 2]]);
  const copy = { ...m, re: m.re.slice() };
  checkAssign(d, m);
  assert.deepEqual(m, copy);
});

test('redeclare', () => {
  const d = declare('x', 'real');
  assert.equal(redeclare(d, 'real'), d);
  const e = code(() => redeclare(d, 'int'));
  assert.equal(e.code, 'declRedeclared');
  assert.deepEqual(e.params, { name: 'x', old: 'real', decl: 'int' });
  assert.throws(() => redeclare(d, 'foo'), RangeError);
});

test('mensagens em pt-BR', () => {
  const d = declare('x', 'real');
  assert.match(code(() => checkAssign(d, true)).message, /'x' foi declarada real.*recebeu um valor lógico/);
  checkAssign(d, 1);
  assert.match(code(() => checkAssign(d, fromRows([[1, 2]]))).message, /tamanho fixo 1×1.*1×2.*varsize/);
});
