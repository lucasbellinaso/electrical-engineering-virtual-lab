import test from 'node:test';
import assert from 'node:assert/strict';
import * as ops from '../assets/js/script/runtime/ops.js';
import { fromRows, makeMatrix, complexScalar, rowVector, colVector, isMatrix, toRows } from '../assets/js/script/runtime/value.js';
import { ScriptError } from '../assets/js/script/runtime/errors.js';

const near = (a, b, tol = 1e-12) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
const nearRows = (v, expected, tol = 1e-12) => {
  const rows = toRows(v);
  assert.equal(rows.length, expected.length);
  rows.forEach((r, i) => r.forEach((x, j) => near(x, expected[i][j], tol)));
};
const raises = (fn, code, params) => assert.throws(fn, (e) => {
  assert.ok(e instanceof ScriptError, String(e));
  assert.equal(e.code, code);
  if (params) for (const [k, v] of Object.entries(params)) assert.deepEqual(e.params[k], v, k);
  return true;
});
const cx = (v) => { assert.ok(isMatrix(v) && v.im !== null, 'esperado complexo'); return v; };
const A = () => fromRows([[1, 2], [3, 4]]);

test('export list: todas as funções existem', () => {
  for (const n of ['plus', 'minus', 'times', 'rdivide', 'ldivide', 'power', 'complexpower', 'eq', 'ne', 'lt', 'le', 'gt', 'ge',
    'and', 'or', 'xor', 'not', 'uminus', 'uplus', 'transpose', 'ctranspose', 'mtimes', 'mldivide', 'mrdivide', 'mpower']) {
    assert.equal(typeof ops[n], 'function', n);
  }
});

test('aritmética escalar e formas canônicas', () => {
  assert.equal(ops.plus(1, 2), 3);
  assert.equal(ops.minus(1, 2), -1);
  assert.equal(ops.times(3, 4), 12);
  assert.equal(ops.rdivide(1, 4), 0.25);
  assert.equal(ops.ldivide(4, 1), 0.25);
  assert.equal(ops.rdivide(1, 0), Infinity);
  assert.ok(Number.isNaN(ops.rdivide(0, 0)));
  assert.equal(typeof ops.plus(fromRows([[1]]), 1), 'number');
  assert.equal(ops.plus(A(), 1).rows, 2);
});

test('broadcasting: escalar, linha×coluna, incompatível', () => {
  assert.deepEqual(toRows(ops.plus(A(), 10)), [[11, 12], [13, 14]]);
  assert.deepEqual(toRows(ops.minus(10, A())), [[9, 8], [7, 6]]);
  const t = ops.times(rowVector([1, 2, 3]), colVector([10, 20]));
  assert.deepEqual(toRows(t), [[10, 20, 30], [20, 40, 60]]);
  assert.deepEqual(toRows(ops.plus(colVector([1, 2]), rowVector([10, 20, 30]))), [[11, 21, 31], [12, 22, 32]]);
  assert.deepEqual(toRows(ops.rdivide(rowVector([2, 4]), A())), [[2, 2], [2 / 3, 1]]);
  assert.deepEqual(toRows(ops.plus(A(), rowVector([10, 20]))), [[11, 22], [13, 24]]);
  raises(() => ops.plus(rowVector([1, 2, 3]), rowVector([1, 2])), 'dimMismatch', { op: '+', r1: 1, c1: 3, r2: 1, c2: 2 });
  raises(() => ops.times(fromRows([[1, 2], [3, 4], [5, 6]]), A()), 'dimMismatch', { op: '.*', r1: 3, c1: 2, r2: 2, c2: 2 });
});

test('ldivide e rdivide elemento a elemento', () => {
  assert.deepEqual(toRows(ops.ldivide(rowVector([2, 4]), rowVector([4, 8]))), [[2, 2]]);
  assert.deepEqual(toRows(ops.ldivide(2, rowVector([4, 8]))), [[2, 4]]);
});

test('complexos: soma, produto, divisão, resultado 1×1 continua Matrix', () => {
  const z = ops.plus(complexScalar(1, 2), 3);
  assert.ok(isMatrix(z));
  assert.deepEqual([z.re[0], z.im[0]], [4, 2]);
  const p = cx(ops.times(complexScalar(1, 2), complexScalar(3, -1)));
  assert.deepEqual([p.re[0], p.im[0]], [5, 5]);
  const d = cx(ops.rdivide(complexScalar(1, 2), complexScalar(3, 4)));
  near(d.re[0], 11 / 25); near(d.im[0], 2 / 25);
  const m = cx(ops.minus(complexScalar(1, 2), complexScalar(1, 2)));
  assert.deepEqual([m.re[0], m.im[0]], [0, 0]); // complexo nunca volta a real sozinho
  const v = cx(ops.times(rowVector([1, 2]), complexScalar(0, 1)));
  assert.deepEqual([...v.re], [0, 0]); assert.deepEqual([...v.im], [1, 2]);
  const dd = cx(ops.rdivide(1, complexScalar(0, 1)));
  near(dd.re[0], 0); near(dd.im[0], -1);
  const r = cx(ops.rdivide(complexScalar(1, 1), complexScalar(1, 1e300)));
  assert.ok(Number.isFinite(r.re[0]) && Number.isFinite(r.im[0])); // Smith evita overflow
});

test('regra real por padrão: power', () => {
  assert.equal(ops.power(-2, 3), -8);
  assert.equal(ops.power(2, 0.5), Math.SQRT2);
  assert.equal(ops.power(-8, 2), 64);
  assert.equal(ops.power(0, 0), 1);
  raises(() => ops.power(-8, 1 / 3), 'domainError', { suggestion: 'complexpower(a, b)' });
  raises(() => ops.power(rowVector([4, -4]), 0.5), 'domainError', { suggestion: 'complexpower(a, b)', index: 2 });
  raises(() => ops.power(-1, rowVector([1, 0.5])), 'domainError', { suggestion: 'complexpower(a, b)' });
  assert.deepEqual(toRows(ops.power(rowVector([-2, 3]), 2)), [[4, 9]]);
  assert.deepEqual(toRows(ops.power(rowVector([-2, 3]), rowVector([3, 2]))), [[-8, 9]]);
  assert.equal(ops.power(-8, Infinity), Infinity);
  const c = cx(ops.power(complexScalar(1, 2), 2));
  near(c.re[0], -3); near(c.im[0], 4);
  const n = cx(ops.power(complexScalar(1, 2), -2));
  near(n.re[0], -3 / 25); near(n.im[0], -4 / 25);
  const h = cx(ops.power(complexScalar(-8, 0), 1 / 3));
  near(h.re[0], 1); near(h.im[0], Math.sqrt(3));
  const z = cx(ops.power(complexScalar(0, 0), 2));
  assert.deepEqual([z.re[0], z.im[0]], [0, 0]);
});

test('complexpower: sempre complexo', () => {
  const a = cx(ops.complexpower(-8, 1 / 3));
  near(a.re[0], 1); near(a.im[0], Math.sqrt(3));
  const b = cx(ops.complexpower(-2, 3)); // real na prática, mas tipo complexo
  near(b.re[0], -8); near(b.im[0], 0, 1e-12);
  const c = cx(ops.complexpower(2, 3));
  near(c.re[0], 8);
  const v = cx(ops.complexpower(rowVector([4, -4]), 0.5));
  near(v.re[0], 2); near(v.im[0], 0); near(v.re[1], 0, 1e-12); near(v.im[1], 2);
  raises(() => ops.complexpower({ type: 'sys' }, 2), 'typeError');
});

test('comparações: real, ==/~= usam parte imaginária, < usa só parte real', () => {
  assert.equal(ops.eq(1, 1), true);
  assert.equal(ops.ne(1, 2), true);
  assert.equal(ops.lt(1, 2), true);
  assert.equal(ops.le(2, 2), true);
  assert.equal(ops.gt(2, 1), true);
  assert.equal(ops.ge(1, 2), false);
  assert.equal(ops.eq(complexScalar(1, 2), complexScalar(1, 3)), false);
  assert.equal(ops.eq(complexScalar(1, 2), complexScalar(1, 2)), true);
  assert.equal(ops.ne(complexScalar(1, 2), 1), true);
  assert.equal(ops.lt(complexScalar(1, 9), complexScalar(2, -9)), true);
  assert.equal(ops.gt(complexScalar(1, 9), complexScalar(1, -9)), false);
  assert.equal(ops.eq(NaN, NaN), false);
  assert.equal(ops.ne(NaN, NaN), true);
  const r = ops.gt(rowVector([1, 5, 3]), 2);
  assert.ok(isMatrix(r) && r.logical);
  assert.deepEqual([...r.re], [0, 1, 1]);
  assert.deepEqual(toRows(ops.eq(A(), rowVector([1, 4]))), [[1, 0], [0, 1]]);
  assert.equal(ops.eq('a', 97), true);
  assert.equal(ops.eq(true, 1), true);
  raises(() => ops.lt(rowVector([1, 2, 3]), rowVector([1, 2])), 'dimMismatch');
});

test('lógicas: &, |, xor, not, NaN e complexo', () => {
  assert.equal(ops.and(true, false), false);
  assert.equal(ops.and(2, 3), true);
  assert.equal(ops.or(0, 0), false);
  assert.equal(ops.or(0, 5), true);
  assert.equal(ops.xor(1, 1), false);
  assert.equal(ops.xor(1, 0), true);
  const r = ops.and(rowVector([1, 0, 2]), rowVector([1, 1, 0]));
  assert.ok(r.logical); assert.deepEqual([...r.re], [1, 0, 0]);
  assert.deepEqual([...ops.or(rowVector([1, 0]), colVector([0, 0])).re], [1, 1, 0, 0]);
  assert.equal(ops.not(0), true);
  assert.equal(ops.not(3), false);
  assert.equal(ops.not(true), false);
  const n = ops.not(rowVector([0, 1, 2]));
  assert.ok(n.logical); assert.deepEqual([...n.re], [1, 0, 0]);
  raises(() => ops.not(NaN), 'logicalNaN');
  raises(() => ops.not(rowVector([1, NaN])), 'logicalNaN');
  raises(() => ops.and(NaN, 1), 'logicalNaN');
  raises(() => ops.or(1, rowVector([0, NaN])), 'logicalNaN');
  raises(() => ops.xor(NaN, 1), 'logicalNaN');
  raises(() => ops.and(complexScalar(1, 1), 1), 'typeError');
  raises(() => ops.or(1, complexScalar(0, 1)), 'typeError');
  raises(() => ops.not(complexScalar(1, 1)), 'typeError');
  raises(() => ops.and(rowVector([1, 2, 3]), rowVector([1, 2])), 'dimMismatch');
});

test('char e lógico na aritmética; tipos inválidos', () => {
  assert.equal(ops.plus('a', 1), 98);
  assert.equal(ops.plus(true, true), 2);
  assert.equal(ops.times(true, 3), 3);
  const c = ops.plus('ab', 1);
  assert.deepEqual([...c.re], [98, 99]);
  const l = ops.plus(makeMatrix(1, 2, Float64Array.of(1, 0), null, true), makeMatrix(1, 2, Float64Array.of(1, 1), null, true));
  assert.equal(l.logical, false); assert.deepEqual([...l.re], [2, 1]);
  raises(() => ops.plus({ type: 'sys' }, 1), 'typeError');
  raises(() => ops.times(1, { type: 'function' }), 'typeError');
});

test('unários: uminus, uplus', () => {
  assert.equal(ops.uminus(3), -3);
  assert.deepEqual(toRows(ops.uminus(A())), [[-1, -2], [-3, -4]]);
  const u = cx(ops.uminus(complexScalar(1, -2)));
  assert.deepEqual([u.re[0], u.im[0]], [-1, 2]);
  assert.equal(ops.uminus(true), -1);
  assert.equal(ops.uplus(3), 3);
  assert.equal(ops.uplus(true), 1);
  assert.equal(ops.uplus('a'), 97);
  const lm = makeMatrix(1, 2, Float64Array.of(1, 0), null, true);
  const up = ops.uplus(lm);
  assert.equal(up.logical, false); assert.deepEqual([...up.re], [1, 0]);
  const a = A();
  assert.equal(ops.uplus(a), a);
});

test('transpose e ctranspose', () => {
  const M = fromRows([[1, 2, 3], [4, 5, 6]]);
  assert.deepEqual(toRows(ops.transpose(M)), [[1, 4], [2, 5], [3, 6]]);
  assert.equal(ops.transpose(5), 5);
  assert.equal(ops.ctranspose(true), true);
  assert.equal(ops.transpose('abc'.slice(0, 1)), 'a');
  raises(() => ops.transpose('abc'), 'charRows');
  const z = fromRows([[1, 3]], [[2, -4]]);
  const ct = ops.ctranspose(z);
  assert.deepEqual([...ct.re], [1, 3]); assert.deepEqual([...ct.im], [-2, 4]);
  const t = ops.transpose(z);
  assert.deepEqual([...t.re], [1, 3]); assert.deepEqual([...t.im], [2, -4]);
  assert.equal(ct.rows, 2); assert.equal(ct.cols, 1);
  const lg = ops.transpose(makeMatrix(1, 2, Float64Array.of(1, 0), null, true));
  assert.ok(lg.logical && lg.rows === 2);
  const zs = ops.ctranspose(complexScalar(1, 2)); // escalar complexo continua Matrix
  assert.ok(isMatrix(zs)); assert.equal(zs.im[0], -2);
});

test('mtimes: produto, escalar, erro de dimensões internas, complexo', () => {
  assert.deepEqual(toRows(ops.mtimes(A(), A())), [[7, 10], [15, 22]]);
  assert.equal(ops.mtimes(rowVector([1, 2, 3]), colVector([4, 5, 6])), 32);
  const outer = ops.mtimes(colVector([1, 2]), rowVector([3, 4]));
  assert.deepEqual(toRows(outer), [[3, 4], [6, 8]]);
  assert.deepEqual(toRows(ops.mtimes(2, A())), [[2, 4], [6, 8]]);
  assert.deepEqual(toRows(ops.mtimes(A(), 2)), [[2, 4], [6, 8]]);
  assert.equal(ops.mtimes(3, 4), 12);
  raises(() => ops.mtimes(fromRows([[1, 2, 3]]), fromRows([[1, 2, 3]])), 'innerDimMismatch', { op: '*', r1: 1, c1: 3, r2: 1, c2: 3 });
  const Z = fromRows([[1, 2], [0, 1]], [[1, 0], [0, 0]]);
  const W = fromRows([[1, 0], [2, 1]], [[0, 1], [0, 0]]);
  const P = cx(ops.mtimes(Z, W)); // Octave: [5+1i 1+1i; 2 1]
  assert.deepEqual([...P.re], [5, 2, 1, 1]); assert.deepEqual([...P.im], [1, 0, 1, 0]);
  const mixed = cx(ops.mtimes(A(), fromRows([[1], [1]], [[0], [1]])));
  assert.deepEqual([...mixed.re], [3, 7]); assert.deepEqual([...mixed.im], [2, 4]);
});

test('mldivide: quadrada, retangular (mínimos quadrados), complexa, singular', () => {
  nearRows(ops.mldivide(fromRows([[2, 1], [1, 3]]), colVector([3, 5])), [[0.8], [1.4]]);
  nearRows(ops.mldivide(fromRows([[1, 2], [3, 4], [5, 6]]), colVector([1, 2, 3])), [[0], [0.5]], 1e-10);
  assert.equal(ops.mldivide(2, 6), 3);
  assert.deepEqual(toRows(ops.mldivide(2, rowVector([2, 4]))), [[1, 2]]);
  const X = ops.mldivide(fromRows([[1, 2], [0, 1]], [[1, 0], [0, -1]]), fromRows([[1], [0]], [[0], [1]]));
  const sol = cx(X); // Octave: [0.5-1.5i; -0.5+0.5i]
  near(sol.re[0], 0.5); near(sol.im[0], -1.5); near(sol.re[1], -0.5); near(sol.im[1], 0.5);
  raises(() => ops.mldivide(fromRows([[1, 2], [2, 4]]), colVector([1, 2])), 'singularMatrix');
  raises(() => ops.mldivide(A(), colVector([1, 2, 3])), 'dimMismatch', { op: '\\' });
  const m2 = ops.mldivide(A(), fromRows([[1, 0], [0, 1]]));
  nearRows(m2, [[-2, 1], [1.5, -0.5]]);
});

test('mrdivide: A/B = transposta de (B.\' \\ A.\')', () => {
  nearRows(ops.mrdivide(A(), fromRows([[5, 6], [7, 8]])), [[3, -2], [2, -1]]);
  assert.equal(ops.mrdivide(6, 2), 3);
  assert.deepEqual(toRows(ops.mrdivide(rowVector([2, 4]), 2)), [[1, 2]]);
  nearRows(ops.mrdivide(rowVector([3, 5]), fromRows([[2, 1], [1, 3]])), [[0.8, 1.4]]);
  raises(() => ops.mrdivide(rowVector([1, 2, 3]), A()), 'dimMismatch', { op: '/' });
  raises(() => ops.mrdivide(rowVector([1, 2]), fromRows([[1, 2], [2, 4]])), 'singularMatrix');
});

test('mpower: potências inteiras, negativa, zero, erros', () => {
  assert.deepEqual(toRows(ops.mpower(A(), 3)), [[37, 54], [81, 118]]);
  assert.deepEqual(toRows(ops.mpower(A(), 1)), [[1, 2], [3, 4]]);
  assert.deepEqual(toRows(ops.mpower(A(), 0)), [[1, 0], [0, 1]]);
  nearRows(ops.mpower(A(), -2), [[5.5, -2.5], [-3.75, 1.75]]);
  assert.equal(ops.mpower(2, 3), 8);
  assert.equal(ops.mpower(-2, 3), -8);
  raises(() => ops.mpower(-8, 1 / 3), 'domainError');
  raises(() => ops.mpower(fromRows([[1, 2, 3], [4, 5, 6]]), 2), 'notSquare', { r: 2, c: 3 });
  raises(() => ops.mpower(A(), 0.5), 'matrixPowerExponent');
  raises(() => ops.mpower(2, A()), 'matrixPowerExponent');
  raises(() => ops.mpower(A(), complexScalar(1, 1)), 'matrixPowerExponent');
  raises(() => ops.mpower(fromRows([[1, 2], [2, 4]]), -1), 'singularMatrix');
  const Z = fromRows([[0, 1], [-1, 0]], [[0, 0], [0, 0]]);
  const Zc = ops.mpower(Z, 2); // complexo permanece complexo
  assert.ok(isMatrix(Zc) && Zc.im !== null);
  assert.deepEqual([...Zc.re], [-1, 0, 0, -1]);
});

test('não mutação dos argumentos', () => {
  const a = fromRows([[1, 2], [3, 4]], [[1, 0], [0, 1]]);
  const b = fromRows([[5, 6], [7, 8]]);
  const snap = (m) => JSON.stringify([m.rows, m.cols, [...m.re], m.im ? [...m.im] : null, m.logical]);
  const sa = snap(a); const sb = snap(b);
  for (const f of ['plus', 'minus', 'times', 'rdivide', 'ldivide', 'power', 'complexpower', 'eq', 'ne', 'lt', 'le', 'gt', 'ge',
    'mtimes', 'mrdivide']) {
    try { ops[f](a, b); } catch { /* erros são aceitáveis aqui */ }
  }
  for (const f of ['uminus', 'uplus', 'transpose', 'ctranspose']) ops[f](a);
  ops.mldivide(b, b); ops.mpower(b, 2); ops.mpower(b, -1);
  assert.equal(snap(a), sa); assert.equal(snap(b), sb);
});

test('formas canônicas dos resultados', () => {
  assert.equal(typeof ops.plus(fromRows([[1]]), 2), 'number');
  assert.equal(typeof ops.gt(rowVector([3]), 2), 'boolean');
  assert.equal(typeof ops.mtimes(rowVector([1, 2]), colVector([1, 1])), 'number');
  assert.equal(typeof ops.not(0), 'boolean');
  assert.equal(typeof ops.eq(1, 1), 'boolean');
  assert.ok(isMatrix(ops.plus(complexScalar(1, 1), 1)));
  assert.equal(typeof ops.transpose(3), 'number');
});
