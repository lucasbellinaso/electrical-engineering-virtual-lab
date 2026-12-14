import test from 'node:test';
import assert from 'node:assert/strict';
import {runDcSweep, runAcSweep} from '../assets/js/fastsim/analysis.js';

test('varreduras AC/DC não executam análise transitória por período', async () => {
  const model = {simulation: {dt: 0.01, tStop: 1, decimation: 1, analysisPeriod: 0.1, switchingEvents: true}};
  const seen = [];
  const run = async m => {
    seen.push(m.simulation.analysisPeriod);
    const t = Float64Array.from({length: 201}, (_, k) => k * 0.01);
    return {t, signals: {y: Float64Array.from(t, t => Math.sin(2 * Math.PI * t))}};
  };
  await runDcSweep(model, {param: 'p', start: 0, stop: 1, points: 2, out: ['y']}, {run});
  await runAcSweep(model, {input: 'src.y', amp: 1, fstart: 1, fstop: 1, points: 1, settle: 1, measure: 1, out: ['y']}, {run});
  assert.deepEqual(seen, [0, 0, 0]);
  assert.equal(model.simulation.analysisPeriod, 0.1);
});
