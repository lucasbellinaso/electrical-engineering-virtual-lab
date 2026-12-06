// Regressoes das correcoes do runtime apontadas pelo teste de tipos (tests/script-runtime-types.test.mjs):
// requisito 2 (tipo do resultado so depende dos tipos), metadados por saida e excecoes do JavaScript que
// viravam erro interno em vez de ScriptError. Ver "Achados do teste de tipos" em docs/SCRIPT-RUNTIME.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as rt from '../assets/js/script/runtime/runtime.js';
import { lookup, callFunction } from '../assets/js/script/runtime/registry.js';
import { ScriptError } from '../assets/js/script/runtime/errors.js';

const call = (name, ...args) => callFunction(name, args, 1)[0];
const row = (...xs) => rt.fromRows([xs]);
const cEmpty = () => rt.makeMatrix(0, 0, null, true); // complex([])
const cRow = (...xs) => rt.makeMatrix(1, xs.length, Float64Array.from(xs), new Float64Array(xs.length).fill(1));
const errCode = (fn) => {
  try { fn(); } catch (e) { assert.ok(e instanceof ScriptError, `esperava ScriptError, veio ${e && e.name}: ${e && e.message}`); return e.code; }
  return 'sem erro';
};

function withLimit(n, fn) {
  const old = rt.setLimits().maxElements;
  rt.setLimits({ maxElements: n });
  try { return fn(); } finally { rt.setLimits({ maxElements: old }); }
}

test('str2double: sempre real; texto complexo e erro, texto invalido e NaN', () => {
  assert.equal(call('str2double', '3.5'), 3.5);
  assert.ok(Number.isNaN(call('str2double', 'abc')));
  for (const t of ['1+2i', '2i', 'i', '3 - 4j']) assert.equal(errCode(() => call('str2double', t)), 'badArgument', t);
  assert.equal(lookup('str2double').retClass, 'alwaysReal');
});

test('cat com dim >= 3 aplica a mesma promocao de classe e complexidade de dim 1 e 2', () => {
  for (const d of [1, 2, 3, 4]) {
    const a = call('cat', d, true, cEmpty());
    assert.ok(rt.isComplex(a), `cat(${d}, true, complex([]))`);
    assert.equal(rt.classOf(a), 'double');
    const b = call('cat', d, true, '');
    assert.equal(rt.classOf(b), 'char', `cat(${d}, true, '')`);
    assert.equal(rt.classOf(call('cat', d, true, rt.makeMatrix(0, 0))), 'double', `cat(${d}, true, [])`); // como [true, []] no MATLAB
  }
  assert.equal(errCode(() => call('cat', 3, 1, 2)), 'tooManyDims');
});

test('vazio complexo continua complexo em concatenacao e nas funcoes de metadado sameAsInput', () => {
  const ce = cEmpty();
  const cx = (v, what) => assert.ok(rt.isComplex(v), what);
  cx(rt.horzcat(ce), '[complex([])]');
  cx(rt.vertcat(ce, ce), '[complex([]); complex([])]');
  cx(rt.horzcat(rt.makeMatrix(0, 0), ce), "[[] complex([])]");
  for (const f of ['det', 'inv', 'expm', 'logm', 'sqrtm', 'diag', 'poly', 'polyder', 'polyint', 'trapz']) cx(call(f, ce), `${f}(complex([]))`);
  cx(call('dot', rt.makeMatrix(0, 0), ce), 'dot([], complex([]))');
});

test('polyval e diff: argumento auxiliar complexo vazio e erro (nao e ignorado em silencio)', () => {
  assert.equal(errCode(() => call('polyval', row(1, 2), row(0, 0), cEmpty())), 'badArgument');
  assert.equal(errCode(() => call('diff', 1, cEmpty())), 'badArgument');
  assert.equal(errCode(() => call('unwrap', row(0, 1), cEmpty())), 'badArgument');
  assert.equal(errCode(() => call('std', row(1, 2, 3), cEmpty())), 'badArgument');
});

test('retKind promoted (horzcat/vertcat/cat) e metadados por saida (outputs)', () => {
  for (const n of ['horzcat', 'vertcat', 'cat']) assert.equal(lookup(n).retKind, 'promoted', n);
  assert.equal(rt.classOf(call('horzcat')), 'double');
  const cxOut = { retClass: 'alwaysComplex', onComplex: 'n/a' };
  for (const [n, k] of [['damp', 2], ['care', 1], ['dare', 1], ['lqr', 2], ['dlqr', 2], ['zpkdata', 1]]) {
    assert.equal(lookup(n).outputs[k].retClass, cxOut.retClass, `${n} saida ${k + 1}`);
  }
  assert.equal(lookup('damp').retClass, 'alwaysReal');
  assert.equal(lookup('find').outputs[2].retKind, 'sameAsInput');
  assert.equal(lookup('std').outputs[1].onComplex, 'sameAsInput');
  assert.ok(Object.isFrozen(lookup('std').outputs) && Object.isFrozen(lookup('std').outputs[1]));
  // find: terceira saida com a classe e a complexidade de A
  const [, , v] = callFunction('find', [cRow(1, 2)], 3);
  assert.ok(rt.isComplex(v));
  const [, , w] = callFunction('find', [rt.fromRows([[1, 0, 1]], undefined)], 3);
  assert.ok(!rt.isComplex(w));
  // std/var: media complexa para entrada complexa
  assert.ok(rt.isComplex(callFunction('std', [cRow(1, 2, 3)], 2)[1]));
  assert.ok(!rt.isComplex(callFunction('std', [cRow(1, 2, 3)], 2)[0]));
});

test('repmat e diag complexos enormes: matrixTooLarge antes de alocar a parte imaginaria', () => {
  const big = rt.complexScalar(1, 1);
  assert.equal(errCode(() => call('repmat', big, 1e5, 1e5)), 'matrixTooLarge');
  assert.equal(errCode(() => call('diag', big, 1e5)), 'matrixTooLarge');
  assert.equal(errCode(() => call('diag', big, 1e300)), 'matrixTooLarge');
  withLimit(100, () => {
    assert.equal(errCode(() => call('repmat', cRow(1, 2), 1, 51)), 'matrixTooLarge');
    assert.equal(errCode(() => call('diag', cRow(1, 2, 3), 20)), 'matrixTooLarge');
    assert.equal(errCode(() => call('kron', rt.complexScalar(1, 1), rt.makeMatrix(11, 11))), 'matrixTooLarge');
  });
});

test('step, impulse e initial discretos com tempo final enorme: matrixTooLarge', () => {
  const G = call('tf', row(1, 0.5), row(1, -1.5, 0.7), 1);
  const Z = call('zpk', row(0.5), row(0.2, 0.3), 1, 0.2);
  const S = call('ss', rt.fromRows([[0.5, 0], [0, 0.2]]), rt.fromRows([[1], [1]]), row(1, 0), 0, 0.1);
  assert.equal(errCode(() => call('step', G, 1e300)), 'matrixTooLarge');
  assert.equal(errCode(() => call('impulse', Z, 1e300)), 'matrixTooLarge');
  assert.equal(errCode(() => call('initial', S, rt.fromRows([[1], [0]]), 1e300)), 'matrixTooLarge');
  assert.equal(errCode(() => call('step', G, Infinity)), 'matrixTooLarge');
  // dentro do limite continua funcionando
  assert.equal(rt.sizeOf(call('step', G, 10))[0], 11);
  withLimit(50, () => assert.equal(errCode(() => call('step', G, 100)), 'matrixTooLarge'));
});

test('lsim de ganho estatico: u escalar com t vetor e badArgument; u com o tamanho de t funciona', () => {
  const G = call('tf', 3, 1);
  assert.equal(errCode(() => call('lsim', G, -1.84, row(-0.4, -4.9, 4.9))), 'badArgument');
  const y = call('lsim', G, row(1, 2, 3), row(0, 1, 2));
  assert.deepEqual(Array.from(rt.toMatrix(y).re), [3, 6, 9]);
});

test('cond, poly e polyder com valores perto do limite do double: ScriptError (badArgument)', () => {
  assert.equal(errCode(() => call('cond', rt.fromRows([[5e-324, -10], [5e-324, 1e300]]), true)), 'badArgument');
  assert.equal(errCode(() => call('poly', rt.fromRows([[0, -0], [1.7976931348623157e308, -1e298]]))), 'badArgument');
  assert.equal(errCode(() => call('polyder', 1e300, row(1e259, -1e223, 1e-163))), 'badArgument');
  // valores normais seguem funcionando
  assert.equal(call('cond', rt.fromRows([[1, 0], [0, 2]]), 1), 2);
  assert.deepEqual(Array.from(rt.toMatrix(call('polyder', row(1, -3, 2))).re), [2, -3]);
});

test('trapz(y, dim) le o escalar como dimensao; trapz(x, y) com y nao escalar e x, y', () => {
  const Y = rt.fromRows([[1, 2], [3, 4]]);
  assert.deepEqual(Array.from(rt.toMatrix(call('trapz', Y, 1)).re), [2, 3]);
  assert.deepEqual(Array.from(rt.toMatrix(call('trapz', Y, 2)).re), [1.5, 3.5]);
  assert.equal(call('trapz', row(0, 1, 2), row(0, 1, 4)), 3);
});
