import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeVars, summarizeSignals, signalSeries} from '../assets/js/fastsim/workspace-summary.js';

test('init workspace rows: scalars, matrices, user names resembling temporaries and non-numeric values', () => {
  const rows = summarizeVars({b: 2, a: [[1, 2], [3, 4]], fsp_0: 9, s: 'x', z: {re: 1}, v: [1, 5, 3]});
  assert.deepEqual(rows.map((r) => r.name), ['a', 'b', 'fsp_0', 'v']);
  assert.deepEqual(rows[0], {name: 'a', kind: 'var', rows: 2, cols: 2, min: 1, max: 4, last: 4, data: [[1, 2], [3, 4]]});
  assert.equal(rows[1].value, 2);
  assert.equal(rows[2].value, 9);
  assert.deepEqual([rows[3].rows, rows[3].cols, rows[3].min, rows[3].max, rows[3].last], [1, 3, 1, 5, 3]);
});
test('signal rows and series', () => {
  const t = new Float64Array(3), y = Float64Array.of(-1, 0, 2);
  const rows = summarizeSignals(t, {y, w: [Float64Array.of(1, 2, 3), Float64Array.of(4, 5, 6)]});
  assert.deepEqual(rows[0], {name: 'y', kind: 'signal', rows: 3, cols: 1, min: -1, max: 2, last: 2});
  assert.deepEqual([rows[1].cols, rows[1].min, rows[1].max], [2, 1, 6]);
  assert.deepEqual(signalSeries('w', [y, y]).map((s) => s.label), ['w(1)', 'w(2)']);
  assert.equal(signalSeries('y', y)[0].label, 'y');
});
