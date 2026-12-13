import test from 'node:test';
import assert from 'node:assert/strict';
import {sameStepAxes} from '../experiments/circuit-editor/simulation.js';

test('Spice .step aceita eixos iguais e diferenças de arredondamento estritas', () => {
  const first = {t: Float64Array.from({length: 66}, (_, i) => i * 2.5e-6), v: new Float64Array(66)};
  const rounded = {t: Float64Array.from({length: 66}, (_, i) => i * 2.5e-6 * (1 + Number.EPSILON)), v: new Float64Array(66)};
  assert.equal(sameStepAxes([first, rounded]), true);
  assert.equal(sameStepAxes([{f: [1, 10, 100]}, {f: [1, 10, 100]}]), true);
  assert.equal(sameStepAxes([{x: [0, 0.5, 1]}, {x: [0, 0.5, 1]}]), true);
});

test('Spice .step rejeita eixos com mesmo comprimento e amostras diferentes', () => {
  const first = {t: Float64Array.from({length: 66}, (_, i) => i * 2.5e-6), v: new Float64Array(66)};
  const second = {t: Float64Array.from({length: 66}, (_, i) => i * 3.125e-6), v: new Float64Array(66)};
  assert.equal(first.t.length, second.t.length);
  assert.equal(sameStepAxes([first, {t: first.t.slice(1)}]), false);
  assert.equal(first.t[16], 40e-6);
  assert.equal(second.t[16], 50e-6);
  assert.equal(sameStepAxes([first, second]), false); // divergência já no índice 1 (e também no 16)
  assert.equal(sameStepAxes([{f: [1, 10, 100]}, {f: [1, 10, 101]}]), false);
  assert.equal(sameStepAxes([{x: [0, 0.5, 1]}, {x: [0, 0.5, 1.01]}]), false);
});
