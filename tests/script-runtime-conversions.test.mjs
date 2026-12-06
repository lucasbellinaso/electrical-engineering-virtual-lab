// logical() e complex() (fn-env.js): acrescentados na integração da fase 3, quando a comparação de
// ponta a ponta com o Octave mostrou que faltavam no registro.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as rt from '../assets/js/script/runtime/runtime.js';

const call = (n, a) => rt.callFunction(n, a, 1)[0];
const code = (fn) => { try { fn(); } catch (e) { return e.code; } return 'sem erro'; };

test('logical: diferente de zero vira verdadeiro; NaN, texto e complexo são erro', () => {
  assert.equal(call('logical', [2]), true);
  assert.equal(call('logical', [0]), false);
  const m = call('logical', [rt.fromRows([[2, 0], [-1, 0.5]])]);
  assert.equal(m.logical, true);
  assert.deepEqual(rt.toRows(m), [[1, 0], [1, 1]]);
  assert.equal(call('logical', [true]), true);
  assert.equal(code(() => call('logical', [NaN])), 'logicalNaN');
  assert.equal(code(() => call('logical', ['a'])), 'badArgument');
  assert.equal(code(() => call('logical', [rt.complexScalar(1, 1)])), 'badArgument');
});

test('complex: sempre complexo, com broadcasting de escalar; partes complexas são erro', () => {
  const z = call('complex', [5]);
  assert.ok(rt.isComplex(z));
  assert.deepEqual(rt.toRows(z, { im: true }), { re: [[5]], im: [[0]] });
  assert.deepEqual(rt.toRows(call('complex', [rt.fromRows([[1, 2]]), 3]), { im: true }), { re: [[1, 2]], im: [[3, 3]] });
  assert.deepEqual(rt.toRows(call('complex', [0, rt.fromRows([[1], [2]])]), { im: true }), { re: [[0], [0]], im: [[1], [2]] });
  assert.equal(code(() => call('complex', [rt.fromRows([[1, 2]]), rt.fromRows([[1, 2, 3]])])), 'dimMismatch');
  assert.equal(code(() => call('complex', [rt.complexScalar(1, 1), 1])), 'badArgument');
  assert.equal(rt.lookup('complex').retClass, 'alwaysComplex');
});
