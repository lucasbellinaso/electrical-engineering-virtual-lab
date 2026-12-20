import test from 'node:test';
import assert from 'node:assert/strict';
import { lookup, callFunction, names, registry } from '../assets/js/script/runtime/registry.js';
import { ScriptError } from '../assets/js/script/runtime/errors.js';
import { setSession, takeOutput, setFileSession, resetFileSession } from '../assets/js/script/runtime/io.js';
import {
  fromRows, toRows, complexScalar, makeMatrix, isMatrix, isComplex, classOf, sizeOf,
} from '../assets/js/script/runtime/value.js';
import { SAMPLES as LINALG_SAMPLES } from '../assets/js/script/runtime/fn-linalg.js';
import { SAMPLES as SIGNAL_SAMPLES } from '../assets/js/script/runtime/fn-signal.js';
import { SAMPLES as CONTROL_SAMPLES } from '../assets/js/script/runtime/fn-control.js';
import { SAMPLES as STATS_SAMPLES } from '../assets/js/script/runtime/fn-stats.js';
import { SAMPLES as SPECIAL_SAMPLES } from '../assets/js/script/runtime/fn-special.js';
import { SAMPLES as FILEIO_SAMPLES } from '../assets/js/script/runtime/fn-fileio.js';
import { SAMPLES as ANALYSIS_SAMPLES } from '../assets/js/script/runtime/fn-analysis.js';
import { SAMPLES as DSP_SAMPLES } from '../assets/js/script/runtime/fn-dsp.js';
import { SAMPLES as STRUCT_SAMPLES } from '../assets/js/script/runtime/fn-struct.js';
import { SAMPLES as TABLE_SAMPLES } from '../assets/js/script/runtime/fn-table.js';
import { SAMPLES as TABLE_OPS_SAMPLES } from '../assets/js/script/runtime/fn-table-ops.js';
import { SAMPLES as TABLE_GROUP_SAMPLES } from '../assets/js/script/runtime/fn-table-group.js';
import { SAMPLES as TIMETABLE_SAMPLES } from '../assets/js/script/runtime/fn-timetable.js';

const call = (name, ...args) => callFunction(name, args)[0];
const err = (fn) => { try { fn(); } catch (e) { assert.ok(e instanceof ScriptError, String(e)); return e; } return assert.fail('esperava ScriptError'); };
const rows = (v) => toRows(v);
const cx = (v) => toRows(v, { im: true });
const near = (a, b, tol = 1e-14) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} != ${b}`);
const NaNs = (r, c) => makeMatrix(r, c, new Float64Array(r * c).fill(NaN));
const E = (r, c) => makeMatrix(r, c); // vazio/zeros r×c
const A = () => fromRows([[1, 2, 3], [4, 5, 6]]);
const Z = fromRows([[1, 2], [3, 4]]);

function assertCanonical(v) {
  if (isMatrix(v)) {
    assert.equal(v.dims, null);
    if (v.rows === 1 && v.cols === 1) assert.ok(v.im !== null, 'matriz 1×1 real deveria ser escalar');
    if (v.im) assert.equal(v.logical, false);
    assert.equal(v.re.length, v.rows * v.cols);
  } else {
    assert.ok(['number', 'boolean', 'string'].includes(typeof v) || (v && (v.type === 'sys' || v.type === 'struct' || v.type === 'table' || v.type === 'cell')));
  }
}

test('registro: metadados completos e congelados', () => {
  const classes = ['alwaysReal', 'realToReal', 'complexVariant', 'alwaysComplex'];
  assert.ok(names().length >= 20);
  for (const n of names()) {
    const e = lookup(n);
    assert.equal(e.name, n);
    assert.equal(typeof e.fn, 'function');
    assert.ok(classes.includes(e.retClass), n);
    assert.equal(typeof e.pure, 'boolean');
    assert.ok(e.doc.length > 5 && e.example.length > 2, n);
    assert.ok(e.minIn <= e.maxIn && e.maxOut >= 0);
    assert.ok(Object.isFrozen(e));
  }
  assert.equal(lookup('naoexiste'), null);
  assert.equal(registry.get('sqrt'), lookup('realsqrt'));
  assert.equal(lookup('reallog').name, 'log');
});

test('classes de retorno (seção 6.1)', () => {
  for (const n of ['abs', 'exp', 'sin', 'cos', 'real', 'imag', 'conj', 'angle', 'sum', 'max', 'zeros', 'linspace']) {
    assert.equal(lookup(n).retClass, 'alwaysReal', n);
  }
  assert.equal(lookup('sqrt').retClass, 'realToReal');
  assert.equal(lookup('log').retClass, 'realToReal');
  assert.equal(lookup('complexsqrt').retClass, 'complexVariant');
  assert.equal(lookup('complexlog').retClass, 'complexVariant');
  assert.equal(lookup('isempty').retKind, 'logical');
});

test('callFunction: aridade e nargout', () => {
  assert.equal(err(() => callFunction('xyz', [1])).code, 'undefinedFunction');
  assert.equal(err(() => callFunction('abs', [])).code, 'tooFewInputs');
  assert.equal(err(() => callFunction('abs', [1, 2])).code, 'tooManyInputs');
  assert.equal(err(() => callFunction('mod', [1])).code, 'tooFewInputs');
  assert.equal(err(() => callFunction('sum', [1, 1, 1])).code, 'tooManyInputs');
  assert.equal(err(() => callFunction('max', [1, 2, 3, 4])).code, 'tooManyInputs');
  assert.equal(err(() => callFunction('linspace', [1])).code, 'tooFewInputs');
  assert.equal(err(() => callFunction('linspace', [1, 2, 3, 4])).code, 'tooManyInputs');
  assert.equal(err(() => callFunction('repmat', [1])).code, 'tooFewInputs');
  assert.equal(err(() => callFunction('abs', [1], 2)).code, 'tooManyOutputs');
  assert.equal(err(() => callFunction('sum', [1], 2)).code, 'tooManyOutputs');
  assert.equal(err(() => callFunction('max', [1], 3)).code, 'tooManyOutputs');
  assert.equal(err(() => callFunction('max', [1, 2], 2)).code, 'tooManyOutputs');
  assert.equal(err(() => callFunction('size', [1, 1], 2)).code, 'tooManyOutputs');
  assert.deepEqual(err(() => callFunction('abs', [1, 2])).params, { name: 'abs', max: 1 });
  assert.equal(callFunction('abs', [-1], 0).length, 1);
  assert.equal(callFunction('abs', [-1], 1).length, 1);
  assert.equal(callFunction('max', [5], 2).length, 2);
  assert.equal(callFunction('sqrt', [4])[0], 2);
});

test('callFunction: argumento de tipo inválido (sys, função)', () => {
  assert.equal(err(() => call('abs', { type: 'sys' })).code, 'typeError');
  assert.equal(err(() => call('sum', { type: 'function' })).code, 'typeError');
  assert.equal(call('numel', { type: 'sys' }), 1);
});

test('zeros / ones / eye', () => {
  assert.equal(call('zeros'), 0);
  assert.equal(call('ones'), 1);
  assert.equal(call('eye'), 1);
  assert.deepEqual(rows(call('zeros', 2)), [[0, 0], [0, 0]]);
  assert.deepEqual(rows(call('ones', 2, 3)), [[1, 1, 1], [1, 1, 1]]);
  assert.deepEqual(rows(call('zeros', fromRows([[2, 3]]))), [[0, 0, 0], [0, 0, 0]]);
  assert.deepEqual(rows(call('zeros', fromRows([[2], [1]]))), [[0], [0]]);
  assert.deepEqual(rows(call('eye', 2, 3)), [[1, 0, 0], [0, 1, 0]]);
  assert.deepEqual(rows(call('eye', 3, 2)), [[1, 0], [0, 1], [0, 0]]);
  assert.deepEqual(rows(call('eye', fromRows([[2, 2]]))), [[1, 0], [0, 1]]);
  assert.deepEqual(sizeOf(call('zeros', 0)), [0, 0]);
  assert.deepEqual(sizeOf(call('zeros', -1, 2)), [0, 2]);
  assert.deepEqual(sizeOf(call('ones', 3, 0)), [3, 0]);
  assert.deepEqual(sizeOf(call('eye', 0)), [0, 0]);
  assert.deepEqual(sizeOf(call('zeros', fromRows([[]]))), [0, 0]);
  assert.deepEqual(sizeOf(call('zeros', 2, 3, 1)), [2, 3]);
  assert.deepEqual(sizeOf(call('zeros', fromRows([[2, 3, 1]]))), [2, 3]);
  assert.equal(err(() => call('zeros', 2, 3, 4)).code, 'tooManyDims');
  assert.equal(err(() => call('ones', fromRows([[2, 3, 4]]))).code, 'tooManyDims');
  assert.equal(err(() => call('eye', 2, 2, 0)).code, 'tooManyDims');
  assert.equal(err(() => call('zeros', 2.5)).code, 'badArgument');
  assert.equal(err(() => call('zeros', NaN)).code, 'badArgument');
  assert.equal(err(() => call('zeros', 2, 'like')).code, 'badArgument');
  assert.equal(err(() => call('zeros', fromRows([[1, 2], [3, 4]]))).code, 'badArgument');
  assert.equal(err(() => call('zeros', 1e6, 1e6)).code, 'matrixTooLarge');
  const z = call('zeros', 2, 2);
  assert.equal(z.logical, false);
  assertCanonical(z);
});

test('size', () => {
  assert.deepEqual(rows(call('size', A())), [[2, 3]]);
  assert.deepEqual(callFunction('size', [A()], 2), [2, 3]);
  assert.deepEqual(callFunction('size', [A()], 3), [2, 3, 1]);
  assert.deepEqual(callFunction('size', [A()], 4), [2, 3, 1, 1]);
  assert.equal(call('size', A(), 1), 2);
  assert.equal(call('size', A(), 2), 3);
  assert.equal(call('size', A(), 3), 1);
  assert.equal(call('size', A(), 10), 1);
  assert.deepEqual(rows(call('size', A(), fromRows([[2, 1, 3]]))), [[3, 2, 1]]);
  assert.deepEqual(rows(call('size', E(3, 0))), [[3, 0]]);
  assert.deepEqual(rows(call('size', '')), [[0, 0]]);
  assert.deepEqual(rows(call('size', 'abc')), [[1, 3]]);
  assert.deepEqual(rows(call('size', 5)), [[1, 1]]);
  assert.deepEqual(rows(call('size', true)), [[1, 1]]);
  assert.deepEqual(rows(call('size', { type: 'sys' })), [[1, 1]]);
  assert.equal(err(() => call('size', A(), 0)).code, 'badArgument');
  assert.equal(err(() => call('size', A(), 1.5)).code, 'badArgument');
  assert.equal(err(() => call('size', A(), -1)).code, 'badArgument');
  assert.equal(err(() => call('size', A(), fromRows([[1, 0]]))).code, 'badArgument');
});

test('numel, length, isempty', () => {
  assert.equal(call('numel', A()), 6);
  assert.equal(call('numel', 'abc'), 3);
  assert.equal(call('numel', E(0, 0)), 0);
  assert.equal(call('numel', 7), 1);
  assert.equal(call('length', A()), 3);
  assert.equal(call('length', E(3, 0)), 0);
  assert.equal(call('length', E(0, 0)), 0);
  assert.equal(call('length', 5), 1);
  assert.equal(call('length', fromRows([[1], [2], [3], [4]])), 4);
  assert.equal(call('isempty', E(0, 0)), true);
  assert.equal(call('isempty', E(0, 3)), true);
  assert.equal(call('isempty', ''), true);
  assert.equal(call('isempty', 'a'), false);
  assert.equal(call('isempty', 0), false);
  assert.equal(call('isempty', A()), false);
  assert.equal(typeof call('isempty', 1), 'boolean');
});

test('linspace', () => {
  assert.deepEqual(rows(call('linspace', 0, 1, 5)), [[0, 0.25, 0.5, 0.75, 1]]);
  assert.equal(sizeOf(call('linspace', 0, 1))[1], 100);
  assert.equal(call('linspace', 0, 1, 1), 1);
  assert.equal(call('linspace', 5, 2, 1), 2);
  assert.deepEqual(sizeOf(call('linspace', 0, 1, 0)), [1, 0]);
  assert.deepEqual(sizeOf(call('linspace', 0, 1, -3)), [1, 0]);
  assert.deepEqual(sizeOf(call('linspace', 1, 2, 2.9)), [1, 2]);
  assert.deepEqual(rows(call('linspace', 1, 0, 3)), [[1, 0.5, 0]]);
  assert.equal(call('linspace', 0, 1, 11).re[10], 1);
  assert.deepEqual(rows(call('linspace', 0, Infinity, 3)), [[0, Infinity, Infinity]]);
  assert.equal(call('linspace', 2, 2, 3).re[1], 2);
  assert.equal(err(() => call('linspace', A(), 1, 3)).code, 'scalarRequired');
  assert.equal(err(() => call('linspace', complexScalar(1, 1), 1, 3)).code, 'scalarRequired');
  assert.equal(err(() => call('linspace', 0, 1, NaN)).code, 'badArgument');
  assert.equal(err(() => call('linspace', 0, 1, 1e9)).code, 'matrixTooLarge');
});

test('repmat', () => {
  assert.deepEqual(rows(call('repmat', fromRows([[1, 2]]), 2, 3)), [[1, 2, 1, 2, 1, 2], [1, 2, 1, 2, 1, 2]]);
  assert.deepEqual(rows(call('repmat', fromRows([[1, 2], [3, 4]]), 1, 2)), [[1, 2, 1, 2], [3, 4, 3, 4]]);
  assert.deepEqual(rows(call('repmat', fromRows([[1, 2], [3, 4]]), 2, 1)), [[1, 2], [3, 4], [1, 2], [3, 4]]);
  assert.deepEqual(rows(call('repmat', fromRows([[1, 2]]), fromRows([[2, 2]]))), [[1, 2, 1, 2], [1, 2, 1, 2]]);
  assert.deepEqual(rows(call('repmat', fromRows([[1, 2]]), 2)), [[1, 2, 1, 2], [1, 2, 1, 2]]);
  assert.deepEqual(rows(call('repmat', 7, 2, 2)), [[7, 7], [7, 7]]);
  assert.deepEqual(sizeOf(call('repmat', fromRows([[1, 2]]), 0, 3)), [0, 6]);
  assert.deepEqual(sizeOf(call('repmat', fromRows([[1, 2]]), -1, 2)), [0, 4]);
  assert.deepEqual(sizeOf(call('repmat', E(0, 0), 3, 3)), [0, 0]);
  assert.equal(call('repmat', 'ab', 1, 2), 'abab');
  assert.equal(call('repmat', 'ab', 1, 0), '');
  assert.equal(call('repmat', '', 2, 2), '');
  assert.equal(err(() => call('repmat', 'ab', 2, 1)).code, 'charRows');
  assert.equal(err(() => call('repmat', 1, 2, 2, 2)).code, 'tooManyDims');
  const c = call('repmat', complexScalar(1, 2), 1, 2);
  assert.deepEqual(cx(c), { re: [[1, 1]], im: [[2, 2]] });
  const l = call('repmat', makeMatrix(1, 2, Float64Array.of(1, 0), null, true), 2, 1);
  assert.equal(l.logical, true);
  assert.equal(call('repmat', true, 1, 1), true);
  const src = A();
  call('repmat', src, 2, 2);
  assert.deepEqual(rows(src), [[1, 2, 3], [4, 5, 6]]);
});

test('abs, real, imag, conj, angle', () => {
  assert.equal(call('abs', -3), 3);
  assert.deepEqual(rows(call('abs', fromRows([[-1, 2], [NaN, -Infinity]]))), [[1, 2], [NaN, Infinity]]);
  const z = complexScalar(3, 4);
  assert.equal(call('abs', z), 5);
  assert.equal(isComplex(call('abs', fromRows([[3, 0]], [[4, 1]]))), false);
  assert.deepEqual(rows(call('abs', fromRows([[3, 0]], [[4, 1]]))), [[5, 1]]);
  assert.equal(call('abs', true), 1);
  assert.equal(call('abs', 'a'), 97);
  assert.equal(call('abs', makeMatrix(1, 2, Float64Array.of(1, 0), null, true)).logical, false);
  assert.equal(call('real', 5), 5);
  assert.equal(call('real', z), 3);
  assert.equal(call('real', 'a'), 97);
  assert.equal(call('imag', 5), 0);
  assert.equal(call('imag', z), 4);
  assert.deepEqual(rows(call('imag', fromRows([[1, 2]]))), [[0, 0]]);
  assert.equal(call('conj', 5), 5);
  assert.deepEqual(cx(call('conj', z)), { re: [[3]], im: [[-4]] });
  assert.equal(isComplex(call('conj', fromRows([[1, 2]], [[0, 0]]))), true);
  near(call('angle', -1), Math.PI);
  assert.equal(call('angle', 0), 0);
  assert.equal(call('angle', 2), 0);
  assert.ok(Number.isNaN(call('angle', NaN)));
  near(call('angle', complexScalar(0, 1)), Math.PI / 2);
  near(call('angle', complexScalar(-1, -0)), -Math.PI);
  assert.deepEqual(sizeOf(call('abs', E(0, 3))), [0, 3]);
  assert.deepEqual(sizeOf(call('abs', '')), [0, 0]);
});

test('sqrt e complexsqrt', () => {
  assert.equal(call('sqrt', 16), 4);
  assert.equal(call('sqrt', 0), 0);
  assert.ok(Number.isNaN(call('sqrt', NaN)));
  assert.equal(call('sqrt', Infinity), Infinity);
  assert.deepEqual(rows(call('sqrt', fromRows([[1, 4], [9, 16]]))), [[1, 2], [3, 4]]);
  let e = err(() => call('sqrt', -4));
  assert.equal(e.code, 'domainError');
  assert.deepEqual(e.params, { what: 'Raiz quadrada de número negativo', index: 0, value: -4, suggestion: 'complexsqrt(x)' });
  assert.match(e.message, /complexsqrt/);
  e = err(() => call('sqrt', fromRows([[4, 9, -1, -2]])));
  assert.equal(e.params.index, 3);
  assert.equal(e.params.value, -1);
  e = err(() => call('sqrt', fromRows([[-4, 2], [3, 4]])));
  assert.equal(e.params.index, 1);
  e = err(() => call('sqrt', fromRows([[1, 2], [3, -4]])));
  assert.equal(e.params.index, 4);
  assert.equal(call('sqrt', -0), -0);
  const w = call('sqrt', complexScalar(-4, 0));
  assert.deepEqual(cx(w), { re: [[0]], im: [[2]] });
  assert.deepEqual(cx(call('sqrt', complexScalar(-4, -0))), { re: [[0]], im: [[-2]] });
  const s = cx(call('sqrt', fromRows([[3, 0]], [[4, 1]])));
  near(s.re[0][0], 2); near(s.im[0][0], 1);
  assert.ok(isComplex(call('sqrt', complexScalar(4, 0))));
  assert.equal(call('sqrt', complexScalar(Infinity, 0)).re[0], Infinity);
  // complexsqrt
  assert.deepEqual(cx(call('complexsqrt', -4)), { re: [[0]], im: [[2]] });
  const p = call('complexsqrt', 4);
  assert.ok(isComplex(p));
  assert.deepEqual(cx(p), { re: [[2]], im: [[0]] });
  const q = call('complexsqrt', fromRows([[4, -9]]));
  assert.deepEqual(cx(q), { re: [[2, 0]], im: [[0, 3]] });
  assert.ok(isComplex(call('complexsqrt', complexScalar(3, 4))));
  assert.equal(lookup('realsqrt').fn, lookup('sqrt').fn);
});

test('exp, log, complexlog', () => {
  near(call('exp', 1), Math.E);
  assert.equal(call('exp', 1000), Infinity);
  assert.equal(call('exp', -Infinity), 0);
  assert.ok(Number.isNaN(call('exp', NaN)));
  const ej = cx(call('exp', complexScalar(0, Math.PI)));
  near(ej.re[0][0], -1); near(ej.im[0][0], 0, 1e-15);
  assert.ok(isComplex(call('exp', complexScalar(1, 0))));
  const eInf = call('exp', complexScalar(0, Infinity));
  assert.ok(Number.isNaN(eInf.re[0]) && Number.isNaN(eInf.im[0]));
  assert.equal(call('exp', complexScalar(Infinity, 0)).re[0], Infinity);
  near(call('log', 10), Math.LN10);
  assert.equal(call('log', 0), -Infinity);
  assert.equal(call('log', -0), -Infinity);
  assert.equal(call('log', Infinity), Infinity);
  assert.ok(Number.isNaN(call('log', NaN)));
  const e = err(() => call('log', fromRows([[1, 2, -3]])));
  assert.deepEqual(e.params, { what: 'Logaritmo de número negativo', index: 3, value: -3, suggestion: 'complexlog(x)' });
  assert.equal(err(() => call('log', -1)).params.index, 0);
  const lc = cx(call('log', complexScalar(-1, 0)));
  near(lc.re[0][0], 0); near(lc.im[0][0], Math.PI);
  const l0 = call('log', complexScalar(0, 0));
  assert.equal(l0.re[0], -Infinity);
  assert.equal(l0.im[0], 0);
  const cl = call('complexlog', -1);
  assert.ok(isComplex(cl));
  near(cl.im[0], Math.PI);
  assert.ok(isComplex(call('complexlog', 1)));
  assert.equal(call('complexlog', fromRows([[1, -1]])).re[0], 0);
  assert.equal(lookup('reallog').fn, lookup('log').fn);
});

test('sin e cos', () => {
  near(call('sin', Math.PI / 2), 1);
  assert.equal(call('cos', 0), 1);
  assert.ok(Number.isNaN(call('sin', Infinity)));
  assert.deepEqual(rows(call('cos', fromRows([[0, 0]]))), [[1, 1]]);
  const s = cx(call('sin', complexScalar(1, 1)));
  near(s.re[0][0], 1.2984575814159773); near(s.im[0][0], 0.6349639147847361);
  const c = cx(call('cos', complexScalar(1, 1)));
  near(c.re[0][0], 0.8337300251311491); near(c.im[0][0], -0.9888977057628651);
  assert.ok(isComplex(call('sin', complexScalar(1, 0))));
});

test('mod', () => {
  assert.equal(call('mod', -1, 3), 2);
  assert.equal(call('mod', 5, 3), 2);
  assert.equal(call('mod', 5, 0), 5);
  assert.equal(call('mod', 5.5, -2), -0.5);
  assert.equal(call('mod', 5, -3), -1);
  assert.equal(call('mod', -3, 3), 0);
  assert.ok(Object.is(call('mod', 3, -3), -0));
  assert.equal(call('mod', 0.3, 0.1), 0);
  assert.equal(call('mod', 1, 0.1), 0);
  assert.equal(call('mod', 5, 1 / 3), 0);
  assert.ok(Number.isNaN(call('mod', Infinity, 3)));
  assert.ok(Number.isNaN(call('mod', 3, Infinity)));
  assert.ok(Number.isNaN(call('mod', NaN, 3)));
  assert.ok(Number.isNaN(call('mod', Infinity, Infinity)));
  assert.equal(call('mod', 0, 0), 0);
  assert.deepEqual(rows(call('mod', fromRows([[1, 2, 3]]), fromRows([[1], [2]]))), [[0, 0, 0], [1, 0, 1]]);
  assert.deepEqual(rows(call('mod', fromRows([[5, 6]]), 4)), [[1, 2]]);
  assert.deepEqual(rows(call('mod', 10, fromRows([[3, 4]]))), [[1, 2]]);
  assert.equal(err(() => call('mod', fromRows([[1, 2]]), fromRows([[1, 2, 3]]))).code, 'dimMismatch');
  assert.equal(err(() => call('mod', complexScalar(5, 0), 3)).code, 'badArgument');
  assert.equal(err(() => call('mod', 3, complexScalar(5, 1))).code, 'badArgument');
});

test('round', () => {
  assert.equal(call('round', -2.5), -3);
  assert.equal(call('round', 2.5), 3);
  assert.equal(call('round', 0.5), 1);
  assert.equal(call('round', -0.5), -1);
  assert.equal(call('round', 0.49999999999999994), 0);
  assert.equal(call('round', 1.4), 1);
  assert.equal(call('round', Infinity), Infinity);
  assert.ok(Number.isNaN(call('round', NaN)));
  assert.deepEqual(rows(call('round', fromRows([[1.5, -1.5, 2.4]]))), [[2, -2, 2]]);
  assert.deepEqual(cx(call('round', complexScalar(2.5, -0.5))), { re: [[3]], im: [[-1]] });
  assert.equal(call('round', true), 1);
});

test('sum', () => {
  assert.deepEqual(rows(call('sum', A())), [[5, 7, 9]]);
  assert.deepEqual(rows(call('sum', A(), 2)), [[6], [15]]);
  assert.deepEqual(rows(call('sum', A(), 1)), [[5, 7, 9]]);
  assert.deepEqual(rows(call('sum', A(), 3)), rows(A()));
  assert.equal(call('sum', fromRows([[1, 2, 3]])), 6);
  assert.equal(call('sum', fromRows([[1], [2], [3]])), 6);
  assert.equal(call('sum', 5), 5);
  assert.equal(call('sum', 5, 2), 5);
  assert.equal(call('sum', E(0, 0)), 0);
  assert.deepEqual(rows(call('sum', E(0, 3))), [[0, 0, 0]]);
  assert.deepEqual(sizeOf(call('sum', E(0, 3))), [1, 3]);
  assert.deepEqual(sizeOf(call('sum', E(3, 0))), [1, 0]);
  assert.deepEqual(rows(call('sum', E(3, 0), 2)), [[0], [0], [0]]);
  assert.equal(call('sum', E(1, 0)), 0);
  assert.deepEqual(sizeOf(call('sum', E(0, 0), 1)), [1, 0]);
  assert.deepEqual(sizeOf(call('sum', E(0, 0), 2)), [0, 1]);
  assert.deepEqual(sizeOf(call('sum', E(0, 3), 2)), [0, 1]);
  assert.ok(Number.isNaN(call('sum', fromRows([[1, NaN]]))));
  assert.equal(call('sum', fromRows([[1, Infinity]])), Infinity);
  assert.equal(call('sum', true), 1);
  assert.equal(call('sum', 'ab'), 195);
  const lg = makeMatrix(1, 2, Float64Array.of(1, 1), null, true);
  assert.equal(call('sum', lg), 2);
  assert.equal(call('sum', makeMatrix(2, 2, Float64Array.of(1, 1, 1, 1), null, true), 3).logical, false);
  assert.deepEqual(cx(call('sum', fromRows([[1, 3]], [[2, -1]]))), { re: [[4]], im: [[1]] });
  assert.ok(isComplex(call('sum', fromRows([[1, 2]], [[0, 0]]))));
  assert.deepEqual(cx(call('sum', fromRows([[1, 2], [3, 4]], [[1, 1], [1, 1]]))), { re: [[4, 6]], im: [[2, 2]] });
  assert.equal(err(() => call('sum', A(), 0)).code, 'badArgument');
  assert.equal(err(() => call('sum', A(), 1.5)).code, 'badArgument');
  assert.equal(err(() => call('sum', A(), A())).code, 'scalarRequired');
});

test('prod', () => {
  assert.equal(call('prod', fromRows([[1, 2, 3, 4]])), 24);
  assert.deepEqual(rows(call('prod', Z)), [[3, 8]]);
  assert.deepEqual(rows(call('prod', Z, 2)), [[2], [12]]);
  assert.equal(call('prod', E(0, 0)), 1);
  assert.deepEqual(rows(call('prod', E(0, 3))), [[1, 1, 1]]);
  assert.deepEqual(sizeOf(call('prod', E(3, 0))), [1, 0]);
  assert.deepEqual(rows(call('prod', Z, 3)), rows(Z));
  assert.ok(Number.isNaN(call('prod', fromRows([[2, NaN]]))));
  assert.deepEqual(cx(call('prod', fromRows([[1, 3]], [[2, -1]]))), { re: [[5]], im: [[5]] });
  assert.equal(call('prod', 7), 7);
});

test('mean', () => {
  assert.deepEqual(rows(call('mean', Z)), [[2, 3]]);
  assert.deepEqual(rows(call('mean', Z, 2)), [[1.5], [3.5]]);
  assert.equal(call('mean', fromRows([[1, 2, 3, 4]])), 2.5);
  assert.ok(Number.isNaN(call('mean', E(0, 0))));
  assert.deepEqual(rows(call('mean', E(0, 3))), [[NaN, NaN, NaN]]);
  assert.deepEqual(sizeOf(call('mean', E(3, 0))), [1, 0]);
  assert.deepEqual(sizeOf(call('mean', E(3, 0), 2)), [3, 1]);
  assert.ok(Number.isNaN(call('mean', E(3, 0), 2).re[0]));
  assert.deepEqual(rows(call('mean', Z, 3)), rows(Z));
  assert.ok(Number.isNaN(call('mean', fromRows([[1, NaN, 3]]))));
  assert.equal(call('mean', makeMatrix(2, 2, Float64Array.of(1, 1, 1, 1), null, true)).re[0], 1);
  const m = cx(call('mean', fromRows([[1, 3]], [[2, -1]])));
  near(m.re[0][0], 2); near(m.im[0][0], 0.5);
  assert.equal(call('mean', 4), 4);
});

test('max e min: forma de um argumento e índice', () => {
  assert.equal(call('max', fromRows([[1, 9, 2]])), 9);
  assert.equal(call('min', fromRows([[3, 1, 2]])), 1);
  let [m, i] = callFunction('max', [fromRows([[3, 9, 2, 9]])], 2);
  assert.equal(m, 9); assert.equal(i, 2); // primeiro máximo
  [m, i] = callFunction('min', [fromRows([[3, 1, 2, 1]])], 2);
  assert.equal(m, 1); assert.equal(i, 2);
  assert.deepEqual(rows(call('max', A())), [[4, 5, 6]]);
  assert.deepEqual(rows(call('max', A(), E(0, 0), 2)), [[3], [6]]);
  assert.deepEqual(rows(call('min', A(), E(0, 0), 1)), [[1, 2, 3]]);
  [m, i] = callFunction('max', [fromRows([[1, 5], [7, 2]]), E(0, 0), 2], 2);
  assert.deepEqual(rows(m), [[5], [7]]);
  assert.deepEqual(rows(i), [[2], [1]]);
  [m, i] = callFunction('max', [fromRows([[1, NaN, 3], [NaN, NaN, 2]])], 2);
  assert.deepEqual(rows(m), [[1, NaN, 3]]);
  assert.deepEqual(rows(i), [[1, 1, 1]]);
  [m, i] = callFunction('max', [fromRows([[NaN, NaN]])], 2);
  assert.ok(Number.isNaN(m)); assert.equal(i, 1);
  assert.equal(call('max', fromRows([[NaN, 2, NaN, 1]])), 2);
  assert.equal(call('min', fromRows([[NaN, 2, NaN, 1]])), 1);
  assert.equal(call('max', fromRows([[-Infinity, -5]])), -5);
  assert.deepEqual(rows(call('max', A(), E(0, 0), 3)), rows(A()));
  [m, i] = callFunction('max', [A(), E(0, 0), 3], 2);
  assert.deepEqual(rows(i), [[1, 1, 1], [1, 1, 1]]);
  assert.equal(call('max', 4), 4);
  assert.equal(call('max', true), 1);
  assert.equal(call('max', makeMatrix(1, 2, Float64Array.of(0, 1), null, true)), 1);
  assert.equal(err(() => call('max', A(), 1, 1)).code, 'badArgument');
  assert.equal(err(() => call('max', A(), E(0, 0), 0)).code, 'badArgument');
});

test('max e min: vazios (Octave)', () => {
  assert.deepEqual(sizeOf(call('max', E(0, 0))), [0, 0]);
  const [m, i] = callFunction('max', [E(0, 0)], 2);
  assert.deepEqual(sizeOf(m), [0, 0]);
  assert.deepEqual(sizeOf(i), [0, 0]);
  assert.deepEqual(sizeOf(call('max', E(0, 3))), [0, 3]);
  assert.deepEqual(sizeOf(call('max', E(3, 0))), [1, 0]);
  assert.deepEqual(sizeOf(call('min', E(3, 0))), [1, 0]);
  assert.deepEqual(sizeOf(call('max', E(0, 3), E(0, 0), 2)), [0, 1]);
  assert.deepEqual(sizeOf(call('max', E(1, 0))), [1, 0]);
});

test('max e min: duas matrizes com broadcasting', () => {
  assert.deepEqual(rows(call('max', 3, fromRows([[1, 5, 2]]))), [[3, 5, 3]]);
  assert.deepEqual(rows(call('min', fromRows([[1, 5, 2]]), 3)), [[1, 3, 2]]);
  assert.deepEqual(rows(call('max', fromRows([[1, NaN]]), fromRows([[NaN, NaN]]))), [[1, NaN]]);
  assert.deepEqual(rows(call('min', fromRows([[NaN, 4]]), fromRows([[2, NaN]]))), [[2, 4]]);
  assert.deepEqual(rows(call('max', A(), fromRows([[2], [9]]))), [[2, 2, 3], [9, 9, 9]]);
  assert.deepEqual(rows(call('max', fromRows([[1, 2, 3]]), fromRows([[1], [5]]))), [[1, 2, 3], [5, 5, 5]]);
  assert.deepEqual(sizeOf(call('max', 5, E(0, 0))), [0, 0]);
  assert.deepEqual(sizeOf(call('max', E(0, 3), 1)), [0, 3]);
  assert.equal(err(() => call('max', fromRows([[1, 2]]), fromRows([[1, 2, 3]]))).code, 'dimMismatch');
  assert.equal(err(() => call('min', A(), E(0, 0))).code, 'dimMismatch');
  assert.equal(call('max', true, false), 1);
  assert.equal(classOf(call('max', true, false)), 'double');
  assert.equal(call('max', 2, 7), 7);
  assert.equal(call('min', 2, 7), 2);
});

test('max e min: complexos (abs e depois ângulo)', () => {
  const z = fromRows([[1, 1, -2]], [[1, -1, 0]]);
  let [m, i] = callFunction('max', [z], 2);
  assert.deepEqual(cx(m), { re: [[-2]], im: [[0]] });
  assert.equal(i, 3);
  [m, i] = callFunction('min', [z], 2);
  assert.deepEqual(cx(m), { re: [[1]], im: [[-1]] }); // |1-i| = |1+i| e ângulo menor
  assert.equal(i, 2);
  assert.ok(isComplex(m));
  assert.deepEqual(cx(call('max', complexScalar(1, 1), complexScalar(1, -1))), { re: [[1]], im: [[1]] });
  assert.deepEqual(cx(call('min', complexScalar(1, 1), complexScalar(1, -1))), { re: [[1]], im: [[-1]] });
  assert.deepEqual(cx(call('max', complexScalar(0, 1), fromRows([[NaN, 2]]))), { re: [[0, 2]], im: [[1, 0]] });
  const mixed = call('max', fromRows([[1, 5]]), complexScalar(0, 3));
  assert.ok(isComplex(mixed));
  assert.deepEqual(cx(mixed), { re: [[0, 5]], im: [[3, 0]] });
  assert.deepEqual(cx(call('max', fromRows([[1, 2]], [[1, 0]]), E(0, 0), 2)), { re: [[2]], im: [[0]] });
  assert.ok(isComplex(call('max', fromRows([[1, 2]], [[0, 0]]))));
});

test('não altera os argumentos e devolve formas canônicas', () => {
  const inputs = {
    A: fromRows([[1, -2, 3], [4, 5, -6]]),
    C: fromRows([[1, 2], [-3, 4]], [[1, -1], [0, 2]]),
  };
  const snap = (v) => JSON.stringify({ re: Array.from(v.re), im: v.im ? Array.from(v.im) : null, l: v.logical, r: v.rows, c: v.cols });
  const before = { A: snap(inputs.A), C: snap(inputs.C) };
  const tests = [
    ['abs', 1], ['exp', 1], ['sin', 1], ['cos', 1], ['real', 1], ['imag', 1], ['conj', 1], ['angle', 1], ['round', 1],
    ['complexsqrt', 1], ['complexlog', 1], ['sum', 1], ['prod', 1], ['mean', 1], ['max', 1], ['min', 1],
    ['sum', 2], ['max', 3], ['repmat', 2], ['size', 1], ['numel', 1],
  ];
  for (const k of ['A', 'C']) {
    for (const [name, nin] of tests) {
      const args = nin === 1 ? [inputs[k]] : name === 'max' ? [inputs[k], E(0, 0), 3] : name === 'sum' ? [inputs[k], 3] : [inputs[k], 2, 2];
      const outs = callFunction(name, args, name === 'max' ? 2 : 1);
      outs.forEach(assertCanonical);
      assert.equal(snap(inputs[k]), before[k], `${name} alterou o argumento`);
    }
  }
  // saídas não compartilham memória com a entrada
  const s3 = call('sum', inputs.A, 3);
  s3.re[0] = 999;
  assert.equal(inputs.A.re[0], 1);
  const m3 = call('max', inputs.A, E(0, 0), 3);
  m3.re[0] = 999;
  assert.equal(inputs.A.re[0], 1);
  const r = call('real', inputs.A);
  r.re[0] = 999;
  assert.equal(inputs.A.re[0], 1);
  const re2 = call('conj', inputs.A);
  re2.re[0] = 999;
  assert.equal(inputs.A.re[0], 1);
});

test('o tipo do resultado depende só do tipo da entrada', () => {
  // real → real, qualquer valor (inclusive os que dão 0, NaN, Inf)
  for (const x of [0, 4, NaN, Infinity, -0, 1e300]) {
    for (const n of ['sqrt', 'log', 'exp', 'sin', 'cos', 'abs', 'round', 'angle', 'conj', 'real']) {
      assert.equal(typeof call(n, x), 'number', `${n}(${x})`);
    }
    for (const n of ['complexsqrt', 'complexlog']) assert.ok(isComplex(call(n, x)), `${n}(${x})`);
  }
  // complexo → complexo, mesmo com imaginário zero
  const c0 = complexScalar(4, 0);
  for (const n of ['sqrt', 'log', 'exp', 'sin', 'cos', 'conj', 'round']) assert.ok(isComplex(call(n, c0)), n);
  for (const n of ['abs', 'angle', 'real', 'imag']) assert.equal(typeof call(n, c0), 'number', n);
  for (const n of ['sum', 'prod', 'mean', 'max', 'min']) assert.ok(isComplex(call(n, fromRows([[4, 1]], [[0, 0]]))), n);
});

test('todas as entradas funcionam via callFunction com valores básicos', () => {
  const HF = { type: 'function', callSync: (a) => [a.length === 2 ? -a[1] : a[0] - 0.7] }; // y' = -y; x - 0.7

  const sample = {
    zeros: [2], ones: [2], eye: [2], size: [Z], numel: [Z], length: [Z], isempty: [Z], linspace: [0, 1, 3],
    repmat: [Z, 1, 2], abs: [-1], sqrt: [4], complexsqrt: [4], exp: [0], log: [1], complexlog: [1], sin: [0], cos: [0],
    real: [1], imag: [1], conj: [1], angle: [1], mod: [5, 3], round: [1.4], sum: [Z], prod: [Z], max: [Z], min: [Z], mean: [Z],
    power: [2, 3], complexpower: [-8, 1 / 3],
    // pacotes fn-*.js: só as que não aceitam o argumento padrão [2]
    asin: [0.5], acos: [0.5], atanh: [0.5], atan2: [1, 2], rem: [5, 3], idivide: [7, 2], hypot: [3, 4], nthroot: [27, 3],
    circshift: [Z, 1], dot: [Z, Z], cross: [fromRows([[1, 0, 0]]), fromRows([[0, 1, 0]])],
    isequal: [Z, Z], ismember: [2, Z], xor: [true, false],
    fminbnd: [HF, 0, 1], ode45: [HF, fromRows([[0, 1]]), 1], ode23: [HF, fromRows([[0, 1]]), 1], fzero: [HF, 0.5], fsolve: [HF, 0], integral: [HF, 0, 1], fminsearch: [HF, 0],
    clc: [], clear: [], format: [], who: [], class: [Z], π: [],
    i: [], j: [], intmax: [], realmax: [], realmin: [], flintmax: [], tic: [],
    sprintf: ['%d', 1], fprintf: ['x'], strcmp: ['a', 'a'], strcmpi: ['a', 'a'], strncmp: ['a', 'a', 1],
    strncmpi: ['a', 'a', 1], strrep: ['a', 'a', 'b'], str2double: ['1'], warning: ['x'], assert: [1], strcat: ['a', 'b'], strtrim: [' a '],
  };
  Object.assign(sample, {
    figure: [], gcf: [], groot: [], latexname: ['A','auto'], get: [0, 'DefaultFigurePlotStyle'], set: [0, 'DefaultFigurePlotStyle', 'default'], exportgraphics: [1, 'test.svg'], clf: [], cla: [], close: ['all'], hold: ['on'], subplot: [2, 1, 1], scatter: [1, 2], title: ['t'], xlabel: ['x'],
    ylabel: ['y'], sgtitle: ['s'], legend: ['show'], grid: ['on'], axis: [fromRows([[0, 1, 0, 1]])], xlim: [fromRows([[0, 1]])],
    ylim: [fromRows([[0, 1]])], text: [1, 2, 'a'], drawnow: [],
    errorbar: [1, 0.1], yyaxis: ['left'], polar: [0, 1], fill: [fromRows([[0, 1, 1]]), fromRows([[0, 0, 1]]), 'r'],
    contour: [fromRows([[1, 2], [3, 4]])], contourf: [fromRows([[1, 2], [3, 4]])],
    plot3: [1, 2, 3], scatter3: [1, 2, 3], surf: [fromRows([[1, 2], [3, 4]])], mesh: [fromRows([[1, 2], [3, 4]])], shading: ['flat'], zlabel: ['z'],
    zlim: [fromRows([[0, 1]])], view: [2], colorbar: [], colormap: ['jet'],
    component: ['resistor'], ismodel: [2], cell2mat: [{ type: 'cell', rows: 1, cols: 2, items: [1, 2] }],
  });
  Object.assign(sample, LINALG_SAMPLES, SIGNAL_SAMPLES, CONTROL_SAMPLES, STATS_SAMPLES, SPECIAL_SAMPLES, FILEIO_SAMPLES, ANALYSIS_SAMPLES, DSP_SAMPLES, STRUCT_SAMPLES, TABLE_SAMPLES, TABLE_OPS_SAMPLES, TABLE_GROUP_SAMPLES, TIMETABLE_SAMPLES);
  setFileSession({ files: { 't.csv': '1,2\n3,4\n' } });
  for (const n of names()) {
    if (n === 'error') continue; // sempre lança; coberto em script-runtime-fn-text.test.mjs
    if (lookup(n).waits) { assert.throws(() => callFunction(n, ['m.evlm'], 1), (e) => e.code === 'asyncOnly'); continue; } // simulate/validate: tests/script-evlm.test.mjs
    const args = sample[n] || [2];
    if (n === 'exportgraphics') { args[0] = call('gcf'); }
    if (n === 'exist') { // consulta a sessão
      setSession({ format: () => 'short', setFormat() {}, lang: () => 'pt-BR', clc() {}, clearVars() {}, variableNames: () => ['x'] });
      try { assert.deepEqual(callFunction(n, ['x', 'var'], 1), [1]); } finally { setSession(null); }
      continue;
    }
    if (lookup(n).maxOut === 0) { // sem saída (disp, clc...): precisam da sessão e devolvem []
      setSession({ format: () => 'short', setFormat() {}, lang: () => 'pt-BR', clc() {}, clearVars() {}, variableNames: () => [] });
      try { assert.deepEqual(callFunction(n, args, 1), [], n); } finally { setSession(null); takeOutput(); }
      continue;
    }
    const outs = callFunction(n, args, 1);
    assert.equal(outs.length, 1);
    assertCanonical(outs[0]);
  }
  resetFileSession();
});
