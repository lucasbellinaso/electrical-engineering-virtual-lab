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
test('figuras por região: ids próprios, base de tempo de cada uma e resultado com falha ignorado', async () => {
  const {planRmsFigures} = await import('../assets/js/fastsim/sep-rms-plots.js');
  const sig = (n) => ({'G.delta': Array(n).fill(0), 'G.f': Array(n).fill(60)});
  const A = {ok: true, region: 'A', time: [0, 1, 2], signals: sig(3)}, B = {ok: true, region: 'B', time: [0, 5], signals: sig(2)}, X = {ok: false, region: 'X', time: [], signals: {}};
  const plan = planRmsFigures([A, X, B], 5);
  assert.deepEqual(plan.map((p) => [p.id, p.region, p.key]), [[5, 'A', 'delta'], [6, 'A', 'frequency'], [7, 'B', 'delta'], [8, 'B', 'frequency']]);
  assert.equal(plan[0].time.length, 3); assert.equal(plan[2].time.length, 2);
  assert.deepEqual(planRmsFigures([A, B], 1).map((p) => p.id), planRmsFigures([A, B], 1).map((p) => p.id));
});
