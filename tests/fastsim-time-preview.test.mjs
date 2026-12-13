import test from 'node:test';
import assert from 'node:assert/strict';
import {simulationTimes} from '../experiments/fast-sim/model-core.js';

test('effective stop and last recorded common-grid sample use distinct clocks', () => {
  for (const tStop of [0.001, 0.00096, 0.001 - Number.EPSILON]) {
    const {steps, stop, last} = simulationTimes({tStop, dt: 1e-4, decimation: 3});
    assert.equal(steps, 10);
    assert.equal(stop, 0.001);
    assert.equal(last, 9 * 1e-4);
  }
  assert.deepEqual(simulationTimes({tStop: 4e-5, dt: 1e-4, decimation: 1}), {steps: 0, stop: 0, last: 0});
});

test('recording interval preview matches the common grid used by the solver', () => {
  const times = simulationTimes({tStop: 1e-3, dt: 13e-6, decimation: 10, recordInterval: 200e-6});
  assert.equal(times.recordStep, 208e-6);
  assert.equal(times.last, 832e-6);
});
