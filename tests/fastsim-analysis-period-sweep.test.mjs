import test from 'node:test';
import assert from 'node:assert/strict';
import {runDcSweep, runAcSweep} from '../assets/js/fastsim/analysis.js';

test('varreduras AC/DC não executam análise transitória por período dos medidores', async () => {
  const model = {simulation: {dt: 0.01, tStop: 1, decimation: 1, switchingEvents: true}, netlist: {components: [{id: 'VM', type: 'voltmeter', params: {analysisMean: true, analysisPeriod: '0.1'}, ports: {p: 'a', n: '0'}}, {id: 'S', type: 'switch', params: {analysisSwitch: true}, ports: {}}]}};
  const seen = [];
  const run = async m => {
    seen.push(m.netlist.components.some(c => c.params.analysisMean || c.params.analysisSwitch));
    const t = Float64Array.from({length: 201}, (_, k) => k * 0.01);
    return {t, signals: {y: Float64Array.from(t, t => Math.sin(2 * Math.PI * t))}};
  };
  await runDcSweep(model, {param: 'p', start: 0, stop: 1, points: 2, out: ['y']}, {run});
  await runAcSweep(model, {input: 'src.y', amp: 1, fstart: 1, fstop: 1, points: 1, settle: 1, measure: 1, out: ['y']}, {run});
  assert.deepEqual(seen, [false, false, false]);
  assert.equal(model.netlist.components[0].params.analysisMean, true);
});
