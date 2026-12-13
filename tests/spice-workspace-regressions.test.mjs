import test from 'node:test';
import assert from 'node:assert/strict';
import {diodeStepRows, signalIdentifierCollisions} from '../assets/js/circuits/circuit-workspace.js';

test('Spice detects sanitized signal collisions, step parameters, and reserved axes', () => {
  assert.deepEqual(signalIdentifierCollisions(['out-a', 'out_a', 'out.a']), [
    {identifier: 'out_a', names: ['out-a', 'out_a']},
    {identifier: 'out_a', names: ['out-a', 'out.a']},
  ]);
  assert.equal(signalIdentifierCollisions([], ['t', 't']).length, 1);
  assert.deepEqual(signalIdentifierCollisions(['gain', 'sweep'], ['t', 'x']), []);
  assert.deepEqual(signalIdentifierCollisions(['out-a', 'out_a', 't'], ['t']), [
    {identifier: 'out_a', names: ['out-a', 'out_a']},
    {identifier: 't', names: ['t', 't']},
  ]);
  assert.deepEqual(signalIdentifierCollisions(['bias'], ['bias']), [{identifier: 'bias', names: ['bias', 'bias']}]);
});

test('.op diode workspace rows retain Vd and Id for every .step run', () => {
  const runs = [0.6, 0.65, 0.7].map((v) => ({result: {diodes: [{name: 'D1', v, i: v * 0.01}]}}));
  const rows = diodeStepRows(runs, runs[0].result.diodes, (x) => x.toFixed(3));
  assert.deepEqual(rows, [
    {name: 'Vd(D1)', values: ['0.600', '0.650', '0.700'], size: '1×1', cls: 'double'},
    {name: 'Id(D1)', values: ['0.006', '0.007', '0.007'], size: '1×1', cls: 'double'},
  ]);
});
