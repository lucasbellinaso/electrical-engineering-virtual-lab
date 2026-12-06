import test from 'node:test';
import assert from 'node:assert/strict';
import { lookup, callFunction } from '../assets/js/script/runtime/registry.js';
import { ScriptError } from '../assets/js/script/runtime/errors.js';
import { fromRows, toRows, complexScalar, makeMatrix, isMatrix, classOf, sizeOf } from '../assets/js/script/runtime/value.js';
import { ENTRIES, setClock, resetRandom, currentSeed } from '../assets/js/script/runtime/fn-env.js';

const call = (name, ...args) => callFunction(name, args)[0];
const err = (fn) => { try { fn(); } catch (e) { assert.ok(e instanceof ScriptError, String(e)); return e; } return assert.fail('esperava ScriptError'); };
const rows = (v) => toRows(v);
const cmat = (re, im) => fromRows(re, im);
const flat = (v) => (isMatrix(v) ? Array.from(v.re) : [v]);

test('metadados das entradas de fn-env', () => {
  assert.ok(ENTRIES.length > 30);
  for (const e of ENTRIES) {
    assert.ok(Object.isFrozen(e));
    assert.ok(e.doc.length > 5 && e.example.length > 1, e.name);
    assert.equal(lookup(e.name), e);
  }
  for (const n of ['isnan', 'isinf', 'isfinite', 'isequal', 'ismember', 'xor', 'isscalar', 'isvector', 'isrow', 'iscolumn', 'ismatrix', 'isreal', 'islogical', 'ischar', 'isnumeric', 'isfloat', 'true', 'false']) {
    assert.equal(lookup(n).retKind, 'logical', n);
  }
  for (const n of ['rand', 'randn', 'randi', 'rng', 'tic', 'toc']) assert.equal(lookup(n).pure, false, n);
  for (const n of ['pi', 'eps', 'isnan', 'xor']) assert.equal(lookup(n).pure, true, n);
  assert.equal(lookup('i').retClass, 'alwaysComplex');
  assert.equal(lookup('j').retClass, 'alwaysComplex');
  assert.equal(lookup('inf'), lookup('Inf'));
  assert.equal(lookup('nan'), lookup('NaN'));
  assert.equal(lookup('ismember').maxOut, 2);
  assert.equal(lookup('isequal').maxIn, Infinity);
  assert.equal(lookup('isequal').minIn, 2);
});

test('predicados de forma', () => {
  const M = fromRows([[1, 2, 3], [4, 5, 6]]);
  const E = makeMatrix(0, 0);
  assert.equal(call('isscalar', 5), true);
  assert.equal(call('isscalar', M), false);
  assert.equal(call('isscalar', 'a'), true);
  assert.equal(call('isscalar', ''), false);
  assert.equal(call('isscalar', complexScalar(1, 2)), true);
  assert.equal(call('isvector', fromRows([[1, 2, 3]])), true);
  assert.equal(call('isvector', fromRows([[1], [2]])), true);
  assert.equal(call('isvector', 5), true);
  assert.equal(call('isvector', M), false);
  assert.equal(call('isvector', E), false);
  assert.equal(call('isvector', makeMatrix(1, 0)), true);
  assert.equal(call('isvector', 'abc'), true);
  assert.equal(call('isrow', fromRows([[1, 2]])), true);
  assert.equal(call('isrow', fromRows([[1], [2]])), false);
  assert.equal(call('isrow', 3), true);
  assert.equal(call('isrow', E), false);
  assert.equal(call('iscolumn', fromRows([[1], [2]])), true);
  assert.equal(call('iscolumn', fromRows([[1, 2]])), false);
  assert.equal(call('iscolumn', 3), true);
  assert.equal(call('iscolumn', makeMatrix(0, 1)), true);
  assert.equal(call('ismatrix', M), true);
  assert.equal(call('ismatrix', E), true);
  assert.equal(call('ismatrix', 'abc'), true);
});

test('predicados de classe e isreal', () => {
  assert.equal(call('islogical', true), true);
  assert.equal(call('islogical', 1), false);
  assert.equal(call('islogical', call('isnan', fromRows([[1, NaN]]))), true);
  assert.equal(call('ischar', 'a'), true);
  assert.equal(call('ischar', ''), true);
  assert.equal(call('ischar', 97), false);
  assert.equal(call('isnumeric', 3), true);
  assert.equal(call('isnumeric', complexScalar(1, 1)), true);
  assert.equal(call('isnumeric', true), false);
  assert.equal(call('isnumeric', 'a'), false);
  assert.equal(call('isfloat', 3), true);
  assert.equal(call('isfloat', true), false);
  assert.equal(call('isfloat', 'a'), false);
  assert.equal(call('isreal', 3), true);
  assert.equal(call('isreal', true), true);
  assert.equal(call('isreal', 'a'), true);
  assert.equal(call('isreal', complexScalar(3, 4)), false);
  assert.equal(call('isreal', complexScalar(3, 0)), false);
  assert.equal(call('isreal', cmat([[1, 2]], [[0, 0]])), false);
  assert.equal(call('isreal', fromRows([[1, 2]])), true);
  assert.equal(call('isreal', { type: 'function' }), false);
  assert.equal(call('isnumeric', { type: 'function' }), false);
});

test('isnan, isinf, isfinite', () => {
  const v = fromRows([[1, NaN, Infinity, -Infinity]]);
  assert.deepEqual(flat(call('isnan', v)), [0, 1, 0, 0]);
  assert.deepEqual(flat(call('isinf', v)), [0, 0, 1, 1]);
  assert.deepEqual(flat(call('isfinite', v)), [1, 0, 0, 0]);
  assert.equal(call('isnan', NaN), true);
  assert.equal(call('isnan', 1), false);
  assert.equal(call('isinf', -Infinity), true);
  assert.equal(call('isfinite', 3), true);
  assert.equal(call('isfinite', NaN), false);
  assert.equal(call('isnan', true), false);
  assert.equal(call('isfinite', true), true);
  assert.deepEqual(flat(call('isnan', 'ab')), [0, 0]);
  assert.equal(call('isnan', v).logical, true);
  assert.deepEqual(sizeOf(call('isnan', fromRows([[1, NaN], [3, 4]]))), [2, 2]);
  const e = call('isnan', makeMatrix(0, 3));
  assert.deepEqual([e.rows, e.cols, e.logical], [0, 3, true]);
  const z = cmat([[1, NaN, 1, Infinity]], [[NaN, 0, 2, 1]]);
  assert.deepEqual(flat(call('isnan', z)), [1, 1, 0, 0]);
  assert.deepEqual(flat(call('isinf', z)), [0, 0, 0, 1]);
  assert.deepEqual(flat(call('isfinite', z)), [0, 0, 1, 0]);
  assert.equal(err(() => call('isnan', { type: 'function' })).code, 'typeError');
});

test('isequal', () => {
  const A = fromRows([[1, 2], [3, 4]]);
  assert.equal(call('isequal', A, fromRows([[1, 2], [3, 4]])), true);
  assert.equal(call('isequal', A, fromRows([[1, 2], [3, 5]])), false);
  assert.equal(call('isequal', A, fromRows([[1, 2, 3, 4]])), false);
  assert.equal(call('isequal', 1, true), true);
  assert.equal(call('isequal', 97, 'a'), true);
  assert.equal(call('isequal', 'abc', 'abc'), true);
  assert.equal(call('isequal', 'abc', 'abd'), false);
  assert.equal(call('isequal', 'abc', 'ab'), false);
  assert.equal(call('isequal', '', makeMatrix(0, 0)), true);
  assert.equal(call('isequal', makeMatrix(0, 3), makeMatrix(3, 0)), false);
  assert.equal(call('isequal', makeMatrix(0, 3), makeMatrix(0, 3)), true);
  assert.equal(call('isequal', NaN, NaN), false);
  assert.equal(call('isequal', fromRows([[1, NaN]]), fromRows([[1, NaN]])), false);
  assert.equal(call('isequal', Infinity, Infinity), true);
  assert.equal(call('isequal', 0, -0), true);
  assert.equal(call('isequal', 1, 1, 1), true);
  assert.equal(call('isequal', 1, 1, 2), false);
  assert.equal(call('isequal', 1, 2, 1), false);
  assert.equal(call('isequal', complexScalar(3, 0), 3), true);
  assert.equal(call('isequal', 3, complexScalar(3, 0)), true);
  assert.equal(call('isequal', complexScalar(3, 1), 3), false);
  assert.equal(call('isequal', complexScalar(3, 1), complexScalar(3, 1)), true);
  const f = { type: 'function' };
  assert.equal(call('isequal', f, f), true);
  assert.equal(call('isequal', f, { type: 'function' }), false);
  assert.equal(call('isequal', f, 1), false);
  assert.equal(err(() => callFunction('isequal', [1])).code, 'tooFewInputs');
});

test('ismember', () => {
  const [tf, loc] = callFunction('ismember', [fromRows([[1, 5, 2]]), fromRows([[2, 1, 7]])], 2);
  assert.deepEqual(flat(tf), [1, 0, 1]);
  assert.equal(tf.logical, true);
  assert.deepEqual(flat(loc), [2, 0, 1]);
  assert.equal(loc.logical, false);
  assert.equal(call('ismember', 3, fromRows([[1, 2, 3]])), true);
  assert.equal(call('ismember', 4, fromRows([[1, 2, 3]])), false);
  const [t2, l2] = callFunction('ismember', [3, fromRows([[3, 3, 1]])], 2);
  assert.deepEqual([t2, l2], [true, 1]);
  const [t3, l3] = callFunction('ismember', [fromRows([[1, 4], [3, 9]]), fromRows([[1, 2], [3, 4]])], 2);
  assert.deepEqual(rows(t3), [[1, 1], [1, 0]]);
  assert.deepEqual(rows(l3), [[1, 4], [2, 0]]);
  assert.equal(call('ismember', 1, makeMatrix(0, 0)), false);
  const em = call('ismember', makeMatrix(0, 0), fromRows([[1]]));
  assert.deepEqual([em.rows, em.cols, em.logical], [0, 0, true]);
  assert.equal(call('ismember', NaN, fromRows([[NaN, 1]])), false);
  assert.equal(call('ismember', Infinity, fromRows([[Infinity]])), true);
  assert.deepEqual(flat(call('ismember', 'abc', 'cb')), [0, 1, 1]);
  assert.equal(call('ismember', 'a', 'abc'), true);
  assert.equal(call('ismember', 97, 'abc'), true);
  assert.equal(call('ismember', true, fromRows([[0, 1]])), true);
  assert.equal(call('ismember', complexScalar(1, 2), cmat([[1, 3]], [[2, 0]])), true);
  assert.equal(call('ismember', complexScalar(1, 2), fromRows([[1, 2]])), false);
  assert.equal(call('ismember', 3, cmat([[3]], [[0]])), true);
  assert.equal(call('ismember', 0, fromRows([[-0, 1]])), true);
  assert.equal(err(() => call('ismember', { type: 'function' }, 1)).code, 'typeError');
  assert.equal(err(() => callFunction('ismember', [1, 2], 3)).code, 'tooManyOutputs');
  assert.equal(err(() => callFunction('ismember', [1])).code, 'tooFewInputs');
});

test('xor como função', () => {
  assert.equal(call('xor', true, false), true);
  assert.equal(call('xor', 1, 1), false);
  const r = call('xor', fromRows([[1, 0, 1]]), fromRows([[1, 1, 0]]));
  assert.deepEqual(flat(r), [0, 1, 1]);
  assert.equal(r.logical, true);
  assert.equal(call('xor', true, fromRows([[1, 0]])).logical, true);
  assert.equal(err(() => call('xor', NaN, 1)).code, 'logicalNaN');
  assert.equal(err(() => callFunction('xor', [1])).code, 'tooFewInputs');
  assert.equal(err(() => callFunction('xor', [1, 1, 1])).code, 'tooManyInputs');
});

test('constantes: pi, Inf, NaN', () => {
  assert.equal(call('pi'), Math.PI);
  assert.equal(call('Inf'), Infinity);
  assert.equal(call('inf'), Infinity);
  assert.ok(Number.isNaN(call('NaN')));
  assert.ok(Number.isNaN(call('nan')));
  const m = call('pi', 2, 3);
  assert.deepEqual([m.rows, m.cols], [2, 3]);
  assert.ok(Array.from(m.re).every((x) => x === Math.PI));
  assert.deepEqual(sizeOf(call('Inf', 3)), [3, 3]);
  assert.deepEqual(sizeOf(call('NaN', fromRows([[2, 4]]))), [2, 4]);
  assert.deepEqual(sizeOf(call('pi', 0, 3)), [0, 3]);
  assert.deepEqual(sizeOf(call('pi', -2)), [0, 0]);
  assert.equal(err(() => call('pi', 1.5)).code, 'badArgument');
  assert.equal(err(() => call('pi', 2, 2, 2)).code, 'tooManyDims');
  assert.equal(err(() => call('pi', 'like')).code, 'badArgument');
  assert.equal(err(() => call('pi', complexScalar(1, 1))).code, 'scalarRequired');
  assert.equal(err(() => call('pi', 1e5, 1e5)).code, 'matrixTooLarge');
});

test('constantes: true, false, i, j', () => {
  assert.equal(call('true'), true);
  assert.equal(call('false'), false);
  const t = call('true', 2, 2);
  assert.equal(t.logical, true);
  assert.deepEqual(flat(t), [1, 1, 1, 1]);
  const f = call('false', 1, 3);
  assert.equal(f.logical, true);
  assert.deepEqual(flat(f), [0, 0, 0]);
  const e = call('true', 0, 2);
  assert.deepEqual([e.rows, e.cols, e.logical], [0, 2, true]);
  assert.equal(classOf(call('true', 2)), 'logical');
  for (const n of ['i', 'j']) {
    const z = call(n);
    assert.ok(isMatrix(z));
    assert.deepEqual([z.rows, z.cols, z.re[0], z.im[0]], [1, 1, 0, 1]);
    assert.equal(err(() => call(n, 2)).code, 'tooManyInputs');
  }
});

test('eps, intmax, realmax, realmin, flintmax', () => {
  assert.equal(call('eps'), 2.220446049250313e-16);
  assert.equal(call('eps', 1), 2.220446049250313e-16);
  assert.equal(call('eps', 0), 5e-324);
  assert.equal(call('eps', 1000), 2 ** -43);
  assert.equal(call('eps', -1000), 2 ** -43);
  assert.equal(call('eps', 2), 2 ** -51);
  assert.equal(call('eps', 1.999999), 2 ** -52);
  assert.equal(call('eps', 0.5), 2 ** -53);
  assert.equal(call('eps', 2 ** -1022), 5e-324);
  assert.equal(call('eps', 1e-320), 5e-324);
  assert.equal(call('eps', Number.MAX_VALUE), 2 ** 971);
  assert.ok(Number.isNaN(call('eps', Infinity)));
  assert.ok(Number.isNaN(call('eps', NaN)));
  const r = call('eps', fromRows([[1, 2], [4, Infinity]]));
  assert.equal(r.re[0], 2 ** -52);
  assert.equal(r.re[1], 2 ** -50);
  assert.equal(r.re[2], 2 ** -51);
  assert.ok(Number.isNaN(r.re[3]));
  assert.deepEqual(sizeOf(call('eps', makeMatrix(0, 3))), [0, 3]);
  assert.equal(call('eps', 'double'), 2 ** -52);
  assert.equal(err(() => call('eps', 'single')).code, 'badArgument');
  assert.equal(err(() => call('eps', complexScalar(1, 1))).code, 'badArgument');
  assert.equal(err(() => callFunction('eps', [1, 2])).code, 'tooManyInputs');
  assert.equal(call('intmax'), 2147483647);
  assert.equal(call('intmax', 'int8'), 127);
  assert.equal(call('intmax', 'uint32'), 4294967295);
  assert.equal(err(() => call('intmax', 'int64')).code, 'badArgument');
  assert.equal(err(() => call('intmax', 3)).code, 'badArgument');
  assert.equal(call('realmax'), Number.MAX_VALUE);
  assert.equal(call('realmin'), 2.2250738585072014e-308);
  assert.equal(call('flintmax'), 9007199254740992);
  assert.equal(err(() => call('realmax', 1)).code, 'tooManyInputs');
});

test('rand e randn', () => {
  resetRandom(0);
  const a = call('rand', 3, 4);
  resetRandom(0);
  const b = call('rand', 3, 4);
  assert.deepEqual(Array.from(a.re), Array.from(b.re));
  assert.deepEqual([a.rows, a.cols], [3, 4]);
  assert.ok(Array.from(a.re).every((x) => x >= 0 && x < 1));
  assert.equal(typeof call('rand'), 'number');
  assert.deepEqual(sizeOf(call('rand', 2)), [2, 2]);
  assert.deepEqual(sizeOf(call('rand', fromRows([[2, 5]]))), [2, 5]);
  assert.deepEqual(sizeOf(call('rand', 0, 3)), [0, 3]);
  assert.equal(err(() => call('rand', 1.5)).code, 'badArgument');
  assert.equal(err(() => call('rand', 'seed')).code, 'badArgument');
  assert.equal(err(() => call('rand', 2, 2, 3)).code, 'tooManyDims');
  resetRandom(0);
  assert.notEqual(call('rand'), call('rand'));
  resetRandom(1);
  const big = call('rand', 200, 200);
  const mean = Array.from(big.re).reduce((s, x) => s + x, 0) / big.re.length;
  assert.ok(Math.abs(mean - 0.5) < 0.01);
  resetRandom(7);
  const c = call('randn', 1, 5);
  resetRandom(7);
  assert.deepEqual(Array.from(call('randn', 1, 5).re), Array.from(c.re));
  resetRandom(3);
  const g = call('randn', 300, 300);
  const n = g.re.length;
  const gm = Array.from(g.re).reduce((s, x) => s + x, 0) / n;
  const gv = Array.from(g.re).reduce((s, x) => s + (x - gm) ** 2, 0) / n;
  assert.ok(Math.abs(gm) < 0.02);
  assert.ok(Math.abs(gv - 1) < 0.03);
  assert.equal(typeof call('randn'), 'number');
  assert.deepEqual(sizeOf(call('randn', 0)), [0, 0]);
});

test('randi', () => {
  resetRandom(0);
  const a = call('randi', 6, 1, 500);
  assert.deepEqual([...new Set(a.re)].sort(), [1, 2, 3, 4, 5, 6]);
  const b = call('randi', fromRows([[-2, 2]]), 1, 500);
  assert.deepEqual([...new Set(b.re)].sort((x, y) => x - y), [-2, -1, 0, 1, 2]);
  assert.equal(call('randi', 1), 1);
  assert.equal(call('randi', fromRows([[5, 5]])), 5);
  assert.deepEqual(sizeOf(call('randi', 10, 3)), [3, 3]);
  assert.deepEqual(sizeOf(call('randi', 10, 0, 2)), [0, 2]);
  resetRandom(9);
  const c = call('randi', 100, 1, 5);
  resetRandom(9);
  assert.deepEqual(Array.from(call('randi', 100, 1, 5).re), Array.from(c.re));
  assert.equal(err(() => call('randi', 0)).code, 'badArgument');
  assert.equal(err(() => call('randi', fromRows([[5, 1]]))).code, 'badArgument');
  assert.equal(err(() => call('randi', fromRows([[1, 2, 3]]))).code, 'badArgument');
  assert.equal(err(() => call('randi', 2.5)).code, 'badArgument');
  assert.equal(err(() => call('randi', complexScalar(2, 1))).code, 'scalarRequired');
  assert.equal(err(() => call('randi', 'a')).code, 'scalarRequired');
  assert.equal(err(() => callFunction('randi', [])).code, 'tooFewInputs');
});

test('rng', () => {
  resetRandom(0);
  assert.equal(call('rng'), 0);
  call('rng', 42);
  assert.equal(call('rng'), 42);
  assert.equal(currentSeed(), 42);
  const x = call('rand', 1, 3);
  call('rng', 42);
  assert.deepEqual(Array.from(call('rand', 1, 3).re), Array.from(x.re));
  assert.equal(call('rng', 5), 42);
  call('rng', 'default');
  assert.equal(call('rng'), 0);
  resetRandom(0);
  const d1 = call('rand');
  call('rng', 7);
  call('rng', 'default');
  assert.equal(call('rand'), d1);
  call('rng', 'shuffle');
  const s = call('rng');
  assert.ok(Number.isInteger(s) && s >= 0 && s <= 4294967295);
  call('rng', 4294967295);
  assert.equal(call('rng'), 4294967295);
  assert.equal(err(() => call('rng', -1)).code, 'badArgument');
  assert.equal(err(() => call('rng', 1.5)).code, 'badArgument');
  assert.equal(err(() => call('rng', 4294967296)).code, 'badArgument');
  assert.equal(err(() => call('rng', NaN)).code, 'badArgument');
  assert.equal(err(() => call('rng', 'foo')).code, 'badArgument');
  assert.equal(err(() => call('rng', fromRows([[1, 2]]))).code, 'scalarRequired');
  assert.equal(err(() => callFunction('rng', [1, 2])).code, 'tooManyInputs');
  resetRandom(0);
});

test('tic e toc com relógio falso', () => {
  let t = 1000;
  setClock(() => t);
  assert.equal(err(() => call('toc')).code, 'ticNotCalled');
  const id = call('tic');
  assert.equal(id, 1000 * 1000);
  t = 3500;
  assert.equal(call('toc'), 2.5);
  assert.equal(call('toc', id), 2.5);
  t = 4000;
  assert.equal(call('toc'), 3);
  const id2 = call('tic');
  t = 4250;
  assert.equal(call('toc', id2), 0.25);
  assert.equal(call('toc', id), 3.25);
  assert.equal(err(() => call('toc', NaN)).code, 'badArgument');
  assert.equal(err(() => call('toc', 'a')).code, 'scalarRequired');
  assert.equal(err(() => callFunction('tic', [1])).code, 'tooManyInputs');
  assert.equal(err(() => callFunction('toc', [1, 2])).code, 'tooManyInputs');
  setClock(null);
  const real = call('tic');
  assert.equal(typeof real, 'number');
  const el = call('toc');
  assert.ok(el >= 0 && el < 5);
  assert.ok(call('toc', real) >= 0);
});

test('sem mutação de argumentos e saídas canônicas', () => {
  const A = fromRows([[1, NaN], [3, 4]]);
  const snap = Array.from(A.re);
  call('isnan', A); call('ismember', A, A); call('isequal', A, A); call('eps', A);
  assert.deepEqual(Array.from(A.re), snap);
  for (const v of [call('isnan', A), call('true', 2), call('rand', 2), call('pi', 2, 2), call('ismember', A, A)]) {
    assert.equal(v.dims, null);
    assert.ok(!(v.rows === 1 && v.cols === 1 && v.im === null));
  }
});
