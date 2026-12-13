import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectorParamOrder} from '../assets/js/editor/view/inspector.js';

test('resistor inspector places value, topology, then measurement fields', () => {
  assert.deepEqual(inspectorParamOrder('resistor', ['measureI', 'modelLevel', 'value', 'showPolarity', 'symbolStyle', 'measureV']),
    ['value', 'symbolStyle', 'modelLevel', 'measureV', 'measureI', 'showPolarity']);
  // Fast Sim retains its single selector; the Spice schema retains separate measurement toggles.
  assert.deepEqual(inspectorParamOrder('resistor', ['measure', 'symbolStyle', 'R']), ['R', 'symbolStyle', 'measure']);
});

test('other component parameter order is unchanged', () => {
  const names = ['mode', 'value', 'measure'];
  assert.deepEqual(inspectorParamOrder('vsource', names), names);
});
