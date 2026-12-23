import test from 'node:test';
import assert from 'node:assert/strict';
import {rmsPlotGroups} from '../assets/js/fastsim/sep-rms-plots.js';
test('sinais da RMS agrupados por grandeza, sem repetir nenhum', () => {
  const s = {'G.delta': [0], 'G.speed': [0], 'G.f': [60], 'G.Pe': [1], 'G.Pm': [1], 'G.Vt': [1], 'B1.V': [1], 'B1.angle': [0], 'G.Efd': [1]};
  const groups = rmsPlotGroups(s);
  assert.deepEqual(groups.map((g) => g.key), ['delta', 'frequency', 'power', 'voltage']);
  assert.deepEqual(groups.find((g) => g.key === 'voltage').names, ['G.Vt', 'B1.V']);
  assert.equal(new Set(groups.flatMap((g) => g.names)).size, groups.flatMap((g) => g.names).length);
  assert.deepEqual(rmsPlotGroups({}), []);
});
