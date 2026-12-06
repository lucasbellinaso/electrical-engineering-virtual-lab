import test from 'node:test';
import assert from 'node:assert/strict';
import { lookup, callFunction } from '../assets/js/script/runtime/registry.js';
import { ScriptError } from '../assets/js/script/runtime/errors.js';
import {
  fromRows, toRows, complexScalar, makeMatrix, isMatrix, classOf, sizeOf,
} from '../assets/js/script/runtime/value.js';

const call = (name, ...args) => callFunction(name, args)[0];
const err = (fn) => { try { fn(); } catch (e) { assert.ok(e instanceof ScriptError, String(e)); return e; } return assert.fail('esperava ScriptError'); };
const near = (a, b, tol = 1e-13) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)) || (Number.isNaN(a) && Number.isNaN(b)), `${a} != ${b}`);
const cplx = (v) => { assert.ok(isMatrix(v) && v.im, 'esperava complexo'); return [v.re[0], v.im[0]]; };
const nearC = (v, re, im, tol) => { const [a, b] = cplx(v); near(a, re, tol); near(b, im, tol); };
const c = (re, im) => complexScalar(re, im);
const row = (...xs) => fromRows([xs]);

function assertCanonical(v) {
  if (isMatrix(v)) {
    assert.equal(v.dims, null);
    if (v.rows === 1 && v.cols === 1) assert.ok(v.im !== null);
    assert.equal(v.re.length, v.rows * v.cols);
    if (v.im) assert.equal(v.im.length, v.re.length);
  }
}

const REAL_DOUBLE = ['tan', 'atan', 'sinh', 'cosh', 'tanh', 'asinh', 'floor', 'ceil', 'fix', 'sign'];
const REAL_TO_REAL = ['asin', 'acos', 'acosh', 'atanh', 'log10', 'log2', 'nthroot'];
const VARIANTS = ['complexasin', 'complexacos', 'complexacosh', 'complexatanh', 'complexlog10', 'complexlog2'];

test('metadados', () => {
  for (const n of REAL_DOUBLE) { const e = lookup(n); assert.equal(e.retClass, 'alwaysReal', n); assert.equal(e.onComplex, 'sameAsInput', n); assert.equal(e.minIn, 1); assert.equal(e.maxIn, 1); assert.ok(e.pure); }
  for (const n of REAL_TO_REAL) assert.equal(lookup(n).retClass, 'realToReal', n);
  for (const n of VARIANTS) { const e = lookup(n); assert.equal(e.retClass, 'complexVariant'); assert.equal(e.onComplex, 'complex'); assert.equal(e.maxIn, 1); }
  for (const n of ['atan2', 'rem', 'hypot', 'nthroot']) { const e = lookup(n); assert.equal(e.minIn, 2); assert.equal(e.maxIn, 2); }
  assert.equal(lookup('hypot').onComplex, 'real');
  for (const n of ['atan2', 'rem', 'nthroot']) assert.equal(lookup(n).onComplex, 'error');
  assert.equal(lookup('log2').maxOut, 2);
  for (const n of [...REAL_DOUBLE, ...REAL_TO_REAL, ...VARIANTS, 'atan2', 'rem', 'hypot']) {
    const e = lookup(n);
    assert.ok(e, n);
    assert.equal(e.retKind, 'double');
    assert.ok(e.doc.length > 10 && e.example.length > 2, n);
    assert.ok(Object.isFrozen(e));
  }
});

test('aridade', () => {
  assert.equal(err(() => callFunction('tan', [])).code, 'tooFewInputs');
  assert.equal(err(() => callFunction('tan', [1, 2])).code, 'tooManyInputs');
  assert.equal(err(() => callFunction('rem', [1])).code, 'tooFewInputs');
  assert.equal(err(() => callFunction('hypot', [1, 2, 3])).code, 'tooManyInputs');
  assert.equal(err(() => callFunction('tan', [1], 2)).code, 'tooManyOutputs');
  assert.equal(err(() => callFunction('log2', [1], 3)).code, 'tooManyOutputs');
});

test('trigonométricas e hiperbólicas reais: valores', () => {
  near(call('tan', Math.PI / 4), 1);
  near(call('tan', 0), 0);
  near(call('asin', 1), Math.PI / 2);
  near(call('asin', -0.5), -Math.PI / 6);
  near(call('acos', 1), 0);
  near(call('acos', 0.5), Math.PI / 3);
  near(call('atan', 1), Math.PI / 4);
  near(call('atan', Infinity), Math.PI / 2);
  near(call('sinh', 1), 1.1752011936438014);
  near(call('cosh', 1), 1.5430806348152437);
  near(call('tanh', 1), 0.7615941559557649);
  near(call('asinh', 1), 0.881373587019543);
  near(call('acosh', 2), 1.3169578969248166);
  near(call('atanh', 0.5), 0.5493061443340548);
  assert.equal(call('acosh', 1), 0);
  assert.equal(call('atanh', 1), Infinity);
  assert.equal(call('atanh', -1), -Infinity);
  assert.equal(call('tanh', Infinity), 1);
  assert.equal(call('sinh', -Infinity), -Infinity);
  assert.ok(Number.isNaN(call('asin', NaN)));
  assert.ok(Number.isNaN(call('acosh', NaN)));
  assert.ok(Number.isNaN(call('tan', Infinity)));
});

test('atan2: quadrantes e broadcasting', () => {
  near(call('atan2', 1, 1), Math.PI / 4);
  near(call('atan2', 1, -1), 3 * Math.PI / 4);
  near(call('atan2', -1, -1), -3 * Math.PI / 4);
  assert.equal(call('atan2', 0, 1), 0);
  near(call('atan2', 0, -1), Math.PI);
  const r = call('atan2', fromRows([[1], [-1]]), row(1, -1));
  assert.deepEqual(sizeOf(r), [2, 2]);
  near(r.re[0], Math.PI / 4); near(r.re[1], -Math.PI / 4);
  near(r.re[2], 3 * Math.PI / 4); near(r.re[3], -3 * Math.PI / 4);
  assert.equal(err(() => call('atan2', row(1, 2), row(1, 2, 3))).code, 'dimMismatch');
  assert.equal(err(() => call('atan2', c(1, 1), 1)).code, 'badArgument');
  assert.equal(err(() => call('atan2', 1, c(1, 1))).code, 'badArgument');
  assert.deepEqual(sizeOf(call('atan2', makeMatrix(0, 0), 1)), [0, 0]);
});

test('erros de domínio reais com sugestão', () => {
  const cases = [['asin', 2, 'complexasin'], ['acos', -1.5, 'complexacos'], ['acosh', 0.5, 'complexacosh'],
    ['atanh', 1.0001, 'complexatanh'], ['atanh', -2, 'complexatanh'], ['log10', -1, 'complexlog10'], ['log2', -1, 'complexlog2']];
  for (const [n, x, sug] of cases) {
    const e = err(() => call(n, x));
    assert.equal(e.code, 'domainError', n);
    assert.ok(e.message.includes(sug), e.message);
  }
  assert.equal(err(() => call('asin', row(0, 0.5, 3, 4))).params.index, 3);
  assert.equal(err(() => call('log10', fromRows([[1, -1]]))).code, 'domainError');
  near(call('asin', -1), -Math.PI / 2);
  assert.equal(call('log10', 0), -Infinity);
  assert.equal(call('log2', 0), -Infinity);
  assert.equal(call('log10', Infinity), Infinity);
  assert.equal(call('acosh', Infinity), Infinity);
  assert.ok(Number.isNaN(call('log2', NaN)));
});

test('log10 e log2', () => {
  assert.equal(call('log10', 1000), 3);
  assert.equal(call('log10', 1), 0);
  assert.equal(call('log2', 8), 3);
  assert.equal(call('log2', 0.25), -2);
  nearC(call('log10', c(-1, 0)), 0, Math.PI / Math.LN10);
  nearC(call('log10', c(0, 10)), 1, Math.PI / 2 / Math.LN10);
  nearC(call('log2', c(0, 8)), 3, Math.PI / 2 / Math.LN2);
  nearC(call('complexlog10', -100), 2, Math.PI / Math.LN10);
  nearC(call('complexlog2', -8), 3, Math.PI / Math.LN2);
  nearC(call('complexlog10', 100), 2, 0);
  assert.equal(cplx(call('log10', c(1000, 0)))[0], 3);
  near(cplx(call('log10', c(1, 1e-9)))[0], 0.5e-18 / Math.LN10, 1e-6);
});

test('[f,e] = log2(x)', () => {
  const [f, e] = callFunction('log2', [8], 2);
  assert.equal(f, 0.5); assert.equal(e, 4);
  const [f2, e2] = callFunction('log2', [row(1, -3, 0, 0.1, Infinity, NaN, 5e-324)], 2);
  assert.deepEqual(Array.from(f2.re.slice(0, 3)), [0.5, -0.75, 0]);
  assert.deepEqual(Array.from(e2.re.slice(0, 3)), [1, 2, 0]);
  near(f2.re[3], 0.8); assert.equal(e2.re[3], -3);
  assert.equal(f2.re[4], Infinity); assert.equal(e2.re[4], 0);
  assert.ok(Number.isNaN(f2.re[5]));
  assert.equal(f2.re[6], 0.5); assert.equal(e2.re[6], -1073);
  for (const x of [1e300, 1e-300, 123.456, -0.001]) {
    const [m, k] = callFunction('log2', [x], 2);
    assert.ok(Math.abs(m) >= 0.5 && Math.abs(m) < 1);
    assert.equal(m * 2 ** k, x);
  }
  const [fe] = callFunction('log2', [makeMatrix(0, 0)], 2);
  assert.deepEqual(sizeOf(fe), [0, 0]);
  assert.equal(err(() => callFunction('log2', [c(1, 1)], 2)).code, 'badArgument');
  assert.equal(callFunction('log2', [-8], 2)[0], -0.5);
});

test('variantes complex*: sempre complexas, com os cortes do MATLAB', () => {
  nearC(call('complexasin', 2), Math.PI / 2, -1.3169578969248166);
  nearC(call('complexasin', -2), -Math.PI / 2, 1.3169578969248166);
  nearC(call('complexasin', 0.5), Math.PI / 6, 0);
  nearC(call('complexacos', 2), 0, 1.3169578969248166);
  nearC(call('complexacos', -2), Math.PI, -1.3169578969248166);
  nearC(call('complexacos', 0.5), Math.PI / 3, 0);
  nearC(call('complexacosh', 0), 0, Math.PI / 2);
  nearC(call('complexacosh', -2), 1.3169578969248166, Math.PI);
  nearC(call('complexacosh', 2), 1.3169578969248166, 0);
  nearC(call('complexatanh', 2), 0.5493061443340548, Math.PI / 2);
  nearC(call('complexatanh', -2), -0.5493061443340548, Math.PI / 2);
  nearC(call('complexatanh', 0.5), 0.5493061443340548, 0);
  const m = call('complexasin', row(0, 2));
  assert.ok(m.im);
  assert.equal(call('complexasin', 0.5).im[0], 0);
  assertCanonical(m);
  const e = call('complexacos', makeMatrix(0, 3));
  assert.deepEqual(sizeOf(e), [0, 3]);
  assert.ok(e.im);
});

test('asin/acos complexos: valores conhecidos e simetrias', () => {
  nearC(call('asin', c(0.5, 0.5)), 0.4522784471511907, 0.5306375309525178);
  nearC(call('acos', c(0.5, 0.5)), 1.118517879643706, -0.5306375309525178);
  nearC(call('asin', c(0, 1)), 0, 0.881373587019543);
  nearC(call('asin', c(0, 100)), 0, Math.asinh(100));
  nearC(call('asin', c(1e-10, 0)), 1e-10, 0);
  const r = call('asin', c(0.5, 0));
  assert.ok(r.im); near(r.re[0], Math.PI / 6);
  nearC(call('asin', c(2, 0)), Math.PI / 2, -1.3169578969248166);
  nearC(call('acos', c(2, 0)), 0, 1.3169578969248166);
  nearC(call('asin', c(-2, 0)), -Math.PI / 2, 1.3169578969248166);
  nearC(call('acos', c(-2, 0)), Math.PI, -1.3169578969248166);
  for (const [a, b] of [[0.3, 0.7], [-2, 1], [5, -3], [1e-3, 1e-3]]) {
    const s = cplx(call('asin', c(a, b))), q = cplx(call('acos', c(a, b)));
    near(s[0] + q[0], Math.PI / 2); near(s[1] + q[1], 0, 1e-12);
  }
  nearC(call('asin', c(1 + 1e-12, 0)), Math.PI / 2, -Math.acosh(1 + 1e-12), 1e-12);
  nearC(call('asin', c(1e10, 1e10)), 0.7853981633974483, Math.log(2 * Math.SQRT2 * 1e10), 1e-12);
});

test('asinh/acosh/atanh/atan complexos', () => {
  nearC(call('asinh', c(0.5, 0.5)), 0.5306375309525178, 0.4522784471511907);
  nearC(call('asinh', c(0, 2)), 1.3169578969248166, Math.PI / 2);
  nearC(call('asinh', c(0, -2)), 1.3169578969248166, -Math.PI / 2);
  nearC(call('asinh', c(1e-10, 1e-10)), 1e-10, 1e-10);
  nearC(call('acosh', c(0.5, 0.5)), 0.5306375309525178, 1.118517879643706);
  nearC(call('acosh', c(0.5, 0)), 0, Math.PI / 3);
  nearC(call('acosh', c(2, 0)), 1.3169578969248166, 0);
  nearC(call('acosh', c(1, 0)), 0, 0);
  nearC(call('acosh', c(-2, 0)), 1.3169578969248166, Math.PI);
  nearC(call('acosh', c(-2, -0)), 1.3169578969248166, -Math.PI);
  nearC(call('atanh', c(0.5, 0.5)), 0.4023594781085251, 0.5535743588970452);
  nearC(call('atanh', c(2, 0)), 0.5493061443340548, Math.PI / 2);
  nearC(call('atanh', c(2, -0)), 0.5493061443340548, -Math.PI / 2);
  nearC(call('atanh', c(0, 1)), 0, Math.PI / 4);
  nearC(call('atanh', c(1e-10, 0)), 1e-10, 0);
  nearC(call('atanh', c(1e200, 1e200)), 0, Math.PI / 2, 1e-12);
  nearC(call('atan', c(0.5, 0.5)), 0.5535743588970452, 0.4023594781085251);
  nearC(call('atan', c(0, 2)), Math.PI / 2, 0.5493061443340548);
  nearC(call('atan', c(0, -2)), Math.PI / 2, -0.5493061443340548); // conj(atan(2i)): corte contínuo pela direita
  nearC(call('atan', c(-0, -2)), -Math.PI / 2, -0.5493061443340548);
  nearC(call('atan', c(1, 0)), Math.PI / 4, 0);
});

test('tan, sinh, cosh, tanh complexos', () => {
  nearC(call('tan', c(0.5, 0.5)), 0.4038964553160258, 0.5640831412674986);
  nearC(call('tanh', c(0.5, 0.5)), 0.5640831412674986, 0.4038964553160258);
  nearC(call('sinh', c(0.5, 0.5)), Math.sinh(0.5) * Math.cos(0.5), Math.cosh(0.5) * Math.sin(0.5));
  nearC(call('cosh', c(0.5, 0.5)), Math.cosh(0.5) * Math.cos(0.5), Math.sinh(0.5) * Math.sin(0.5));
  nearC(call('sinh', c(0, Math.PI / 2)), 0, 1);
  nearC(call('cosh', c(0, Math.PI)), -1, 0);
  nearC(call('tan', c(0, 1)), 0, Math.tanh(1));
  nearC(call('tan', c(1, 1000)), 0, 1);
  nearC(call('tan', c(1, -1000)), 0, -1);
  nearC(call('tanh', c(1000, 1)), 1, 0);
  nearC(call('tanh', c(-1000, 1)), -1, 0);
  nearC(call('tan', c(1e-8, 1e-8)), 1e-8, 1e-8);
  near(cplx(call('sinh', c(710, 0)))[0] / 1e308, 1.1169973830808557, 1e-12);
  const z = [0.7, -1.3];
  const s = cplx(call('sinh', c(...z))), q = cplx(call('cosh', c(...z))), t = cplx(call('tanh', c(...z)));
  const den = q[0] * q[0] + q[1] * q[1];
  near(t[0], (s[0] * q[0] + s[1] * q[1]) / den);
  near(t[1], (s[1] * q[0] - s[0] * q[1]) / den);
  near(q[0] * q[0] - q[1] * q[1] - (s[0] * s[0] - s[1] * s[1]), 1);
});

test('arredondamento: reais, complexos e vazios', () => {
  assert.equal(call('floor', -2.5), -3);
  assert.equal(call('ceil', -2.5), -2);
  assert.equal(call('fix', -2.5), -2);
  assert.equal(call('fix', 2.5), 2);
  assert.equal(call('floor', Infinity), Infinity);
  assert.ok(Number.isNaN(call('ceil', NaN)));
  assert.equal(call('floor', true), 1);
  assert.equal(call('floor', 'a'), 97);
  assert.deepEqual(toRows(call('floor', fromRows([[1.5, -1.5], [2.99, -0.01]]))), [[1, -2], [2, -1]]);
  const z = c(-1.5, 2.5);
  assert.deepEqual(cplx(call('floor', z)), [-2, 2]);
  assert.deepEqual(cplx(call('ceil', z)), [-1, 3]);
  assert.deepEqual(cplx(call('fix', z)), [-1, 2]);
  assert.deepEqual(cplx(call('fix', c(3, 0.5))), [3, 0]);
  assert.deepEqual(sizeOf(call('ceil', makeMatrix(0, 0))), [0, 0]);
  assert.deepEqual(sizeOf(call('fix', makeMatrix(3, 0))), [3, 0]);
  const orig = row(1.5, 2.5);
  call('floor', orig);
  assert.deepEqual(Array.from(orig.re), [1.5, 2.5]);
});

test('sign', () => {
  assert.equal(call('sign', -3), -1);
  assert.equal(call('sign', 7), 1);
  assert.equal(call('sign', 0), 0);
  assert.equal(call('sign', -Infinity), -1);
  assert.ok(Number.isNaN(call('sign', NaN)));
  assert.deepEqual(toRows(call('sign', row(-2, 0, 5))), [[-1, 0, 1]]);
  nearC(call('sign', c(3, 4)), 0.6, 0.8);
  assert.deepEqual(cplx(call('sign', c(0, 0))), [0, 0]);
  assert.deepEqual(cplx(call('sign', c(-2, 0))), [-1, 0]);
  nearC(call('sign', c(0, -5)), 0, -1);
});

test('rem', () => {
  assert.equal(call('rem', 7, 3), 1);
  assert.equal(call('rem', -7, 3), -1);
  assert.equal(call('rem', 7, -3), 1);
  assert.equal(call('rem', -7, -3), -1);
  assert.equal(call('rem', 5.5, 2), 1.5);
  assert.equal(call('rem', 6, 3), 0);
  assert.ok(Object.is(call('rem', -6, 3), 0));
  assert.ok(Number.isNaN(call('rem', 5, 0)));
  assert.ok(Number.isNaN(call('rem', Infinity, 3)));
  assert.equal(call('rem', 5, Infinity), 5);
  assert.equal(call('rem', -5, Infinity), -5);
  assert.ok(Number.isNaN(call('rem', NaN, 3)));
  assert.equal(call('rem', 0.3, 0.1), 0);
  assert.equal(call('rem', 1e20, 3), 1e20 % 3);
  assert.equal(call('mod', -7, 3), 2);
  assert.equal(call('rem', -7, 3), -1);
  assert.deepEqual(toRows(call('rem', fromRows([[5], [-5]]), row(3, 2))), [[2, 1], [-2, -1]]);
  assert.deepEqual(toRows(call('rem', row(10, 11, 12), 4)), [[2, 3, 0]]);
  assert.deepEqual(sizeOf(call('rem', makeMatrix(0, 0), 3)), [0, 0]);
  assert.equal(err(() => call('rem', row(1, 2), row(1, 2, 3))).code, 'dimMismatch');
  assert.equal(err(() => call('rem', c(1, 1), 2)).code, 'badArgument');
  assert.equal(call('rem', true, 'b'), 1);
});

test('hypot', () => {
  assert.equal(call('hypot', 3, 4), 5);
  assert.equal(call('hypot', -3, -4), 5);
  near(call('hypot', 1e200, 1e200) / 1e200, Math.SQRT2);
  assert.equal(call('hypot', Infinity, NaN), Infinity);
  assert.ok(Number.isNaN(call('hypot', NaN, 1)));
  assert.equal(call('hypot', 0, 0), 0);
  assert.equal(call('hypot', c(3, 4), 12), 13);
  assert.equal(call('hypot', c(0, 3), c(0, 4)), 5);
  const m = call('hypot', fromRows([[3], [5]]), row(4, 12));
  assert.deepEqual(toRows(m), [[5, 12.36931687685298 * 0 + Math.hypot(3, 12)], [Math.hypot(5, 4), 13]]);
  assert.equal(err(() => call('hypot', row(1, 2), row(1, 2, 3))).code, 'dimMismatch');
  assert.deepEqual(sizeOf(call('hypot', makeMatrix(2, 0), 1)), [2, 0]);
});

test('nthroot', () => {
  assert.equal(call('nthroot', 27, 3), 3);
  assert.equal(call('nthroot', 125, 3), 5);
  assert.equal(call('nthroot', -8, 3), -2);
  assert.equal(call('nthroot', 16, 4), 2);
  assert.equal(call('nthroot', 0, 3), 0);
  assert.equal(call('nthroot', 10, 1), 10);
  assert.equal(call('nthroot', 8, -3), 0.5);
  assert.equal(call('nthroot', Infinity, 3), Infinity);
  assert.equal(call('nthroot', -Infinity, 3), -Infinity);
  assert.equal(call('nthroot', 0, -1), Infinity);
  near(call('nthroot', 2, 0.5), 4);
  assert.ok(Number.isNaN(call('nthroot', NaN, 3)));
  assert.deepEqual(toRows(call('nthroot', row(8, -27, 64), 3)), [[2, -3, 4]]);
  const b = call('nthroot', row(16, 81), row(4, 2));
  near(b.re[0], 2); near(b.re[1], 9);
  assert.deepEqual(toRows(call('nthroot', fromRows([[8], [27]]), row(3, 1))), [[2, 8], [3, 27]]);
  assert.deepEqual(sizeOf(call('nthroot', makeMatrix(0, 0), 3)), [0, 0]);
  assert.equal(err(() => call('nthroot', -16, 4)).code, 'domainError');
  assert.equal(err(() => call('nthroot', -8, 2.5)).code, 'domainError');
  assert.equal(err(() => call('nthroot', row(1, -4), 2)).params.index, 2);
  assert.equal(err(() => call('nthroot', 8, 0)).code, 'badArgument');
  assert.equal(err(() => call('nthroot', c(1, 1), 2)).code, 'badArgument');
  assert.equal(err(() => call('nthroot', row(1, 2), row(1, 2, 3))).code, 'dimMismatch');
});

test('formas, vazios, texto e lógico nas funções unárias', () => {
  const unaries = ['tan', 'atan', 'sinh', 'cosh', 'tanh', 'asinh', 'floor', 'ceil', 'fix', 'sign', 'asin', 'acos', 'atanh', 'log10', 'log2', 'acosh'];
  for (const n of unaries) {
    assert.deepEqual(sizeOf(call(n, makeMatrix(0, 0))), [0, 0], n);
    assert.deepEqual(sizeOf(call(n, makeMatrix(2, 0))), [2, 0], n);
    assert.deepEqual(sizeOf(call(n, '')), [0, 0], n);
  }
  near(call('tan', 'a'), Math.tan(97));
  near(call('atan', true), Math.PI / 4);
  const m = call('tanh', fromRows([[0, 1], [2, 3]]));
  assert.deepEqual(sizeOf(m), [2, 2]);
  near(m.re[1], Math.tanh(2));
  near(m.re[2], Math.tanh(1));
  assert.equal(err(() => call('tan', { type: 'function' })).code, 'typeError');
  const z = makeMatrix(1, 2, Float64Array.of(0.5, 2), Float64Array.of(0.5, 0));
  const r = call('asin', z);
  assertCanonical(r);
  near(r.re[0], 0.4522784471511907); near(r.im[0], 0.5306375309525178);
  near(r.re[1], Math.PI / 2); near(r.im[1], -1.3169578969248166);
});

test('tipo do resultado não depende dos valores; argumentos não são alterados', () => {
  for (const n of VARIANTS) {
    for (const x of [0.5, 2, -2, 0]) assert.ok(isMatrix(call(n, x)) && call(n, x).im, `${n}(${x})`);
  }
  for (const n of ['asin', 'acos', 'atanh']) {
    assert.equal(classOf(call(n, 0.3)), 'double');
    assert.equal(typeof call(n, 0.3), 'number');
  }
  const z = c(2, 0);
  const copy = [z.re[0], z.im[0]];
  for (const n of ['asin', 'acos', 'acosh', 'atanh', 'tan', 'sinh', 'cosh', 'tanh', 'asinh', 'atan', 'floor', 'sign', 'log10', 'log2']) call(n, z);
  assert.deepEqual([z.re[0], z.im[0]], copy);
  for (const n of ['tan', 'asin', 'floor', 'sign']) for (const x of [0.2, row(0.1, 0.2)]) assertCanonical(call(n, x));
});

test('broadcasting grande respeita o limite de tamanho', () => {
  assert.deepEqual(sizeOf(call('hypot', makeMatrix(1, 300), makeMatrix(300, 1))), [300, 300]);
});
