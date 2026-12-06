// Casos de borda do runtime do Script Studio encontrados na revisão independente da fase 2:
// semântica IEEE (Inf, NaN), complexos com operando real, sistemas lineares vazios ou não finitos,
// limites de tamanho para texto e a regra "complexo nunca volta a real".
import test from 'node:test';
import assert from 'node:assert/strict';
import * as rt from '../assets/js/script/runtime/runtime.js';

const M = rt.fromRows;
const parts = (v) => { const m = rt.toMatrix(v); return [Array.from(m.re), m.im ? Array.from(m.im) : null]; };
const code = (fn) => { try { fn(); } catch (e) { return e.code; } return 'sem erro'; };

test('mtimes propaga Inf·0 e NaN·0 como NaN', () => {
  assert.ok(Number.isNaN(rt.mtimes(M([[Infinity, 1]]), M([[0], [1]]))));
  assert.ok(Number.isNaN(rt.mtimes(M([[NaN, 1]]), M([[0], [1]]))));
  const r = parts(rt.mtimes(M([[-Infinity], [7]]), M([[0, -1]])));
  assert.ok(Number.isNaN(r[0][0]));
  assert.deepEqual(r[0].slice(1), [0, Infinity, -7]);
});

test('operando real não vira x + 0i no produto com complexo', () => {
  assert.deepEqual(parts(rt.times(2, rt.complexScalar(Infinity, 1))), [[Infinity], [2]]);
  assert.deepEqual(parts(rt.mtimes(rt.complexScalar(Infinity, 1), 2)), [[Infinity], [2]]);
  assert.deepEqual(parts(rt.times(rt.complexScalar(Infinity, 1), M([[2, 3]]))), [[Infinity, Infinity], [2, 3]]);
  assert.deepEqual(parts(rt.mtimes(M([[Infinity, 1]]), M([[1], [0]], [[1], [1]]))), [[Infinity], [Infinity]]);
});

test('1^y = 1 para qualquer y, inclusive Inf e NaN', () => {
  assert.equal(rt.power(1, Infinity), 1);
  assert.equal(rt.power(1, NaN), 1);
  assert.deepEqual(parts(rt.power(M([[1, 2]]), Infinity))[0], [1, Infinity]);
  assert.equal(rt.mpower(1, NaN), 1);
});

test('A\\b: vazio dá zeros na forma certa; NaN ou Inf é erro com código', () => {
  assert.deepEqual(rt.sizeOf(rt.mldivide(rt.empty(), rt.empty())), [0, 0]);
  assert.deepEqual(rt.sizeOf(rt.mldivide(rt.makeMatrix(0, 3), rt.makeMatrix(0, 1))), [3, 1]);
  assert.equal(code(() => rt.mldivide(M([[1, 0], [0, 1]]), M([[NaN], [1]]))), 'nonFiniteSystem');
  assert.equal(code(() => rt.mldivide(M([[Infinity, 0], [0, 1]]), M([[1], [1]]))), 'nonFiniteSystem');
});

test('A\\b retangular dá a solução básica, como o MATLAB (não a de norma mínima do Octave)', () => {
  assert.deepEqual(rt.toRows(rt.mldivide(M([[1, 1]]), 5)), [[5], [0]]);
});

test('sqrt complexo não estoura perto do limite do double; log complexo preciso perto de |z| = 1', () => {
  const [re, im] = parts(rt.callFunction('sqrt', [rt.complexScalar(1e308, 1e308)])[0]);
  assert.ok(Math.abs(re[0] / 1.0986841134678099e154 - 1) < 1e-14, String(re[0]));
  assert.ok(Math.abs(im[0] / 4.5508986056222733e153 - 1) < 1e-14, String(im[0]));
  const [lre] = parts(rt.callFunction('log', [rt.complexScalar(1, 1e-9)])[0]);
  assert.ok(Math.abs(lre[0] / 5e-19 - 1) < 1e-12, String(lre[0]));
});

test('texto com complexo na concatenação é erro (sem descartar a parte imaginária)', () => {
  assert.equal(code(() => rt.horzcat('a', rt.complexScalar(1, 2))), 'typeError');
});

test('texto respeita o limite de elementos (repmat e concatenação)', () => {
  const old = rt.setLimits().maxElements;
  try {
    rt.setLimits({ maxElements: 100 });
    assert.equal(code(() => rt.callFunction('repmat', ['ab', 1, 51])), 'matrixTooLarge');
    assert.equal(code(() => rt.horzcat('a'.repeat(60), 'b'.repeat(60))), 'matrixTooLarge');
    assert.equal(rt.callFunction('repmat', ['ab', 1, 50])[0].length, 100);
  } finally {
    rt.setLimits({ maxElements: old });
  }
});

test('remover todos os elementos de um complexo mantém o tipo complexo', () => {
  const r = rt.subsasgn(M([[1, 2]], [[1, 0]]), [rt.COLON], rt.empty());
  assert.deepEqual(rt.sizeOf(r), [0, 0]);
  assert.ok(rt.isComplex(r));
});

test('intervalo com passo infinito dá só o início', () => {
  assert.equal(rt.colon(1, Infinity, 5), 1);
  assert.deepEqual(rt.sizeOf(rt.colon(1, Infinity, -5)), [1, 0]);
});

test('power e complexpower no registro, com os aliases realpow e complexpow', () => {
  assert.equal(rt.callFunction('realpow', [2, 10])[0], 1024);
  assert.equal(rt.lookup('complexpow'), rt.lookup('complexpower'));
  assert.equal(rt.lookup('complexpower').retClass, 'complexVariant');
  assert.equal(rt.lookup('power').retClass, 'realToReal');
  assert.equal(code(() => rt.callFunction('power', [-8, 1 / 3])), 'domainError');
  assert.ok(rt.isComplex(rt.callFunction('complexpow', [4, 0.5])[0]));
});
