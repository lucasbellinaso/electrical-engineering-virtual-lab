import test from 'node:test';
import assert from 'node:assert/strict';
import { recordingLayout } from '../assets/js/fastsim/engine.js';

const records = [
  { names: ['x'], width: 1, dtype: 'real' },
  { names: ['z'], width: 2, dtype: 'complex' },
  { names: ['sampledA'], width: 1, dtype: 'real', rate: { Ts: 0.2, offset: 0 } },
  { names: ['sampledB'], width: 2, dtype: 'complex', rate: { Ts: 0.2, offset: 0 } },
];
const options = { N: 10, dt: 0.1, decimation: 2 };

test('record layout checks below, at, and above its cap before buffer allocation', () => {
  const below = recordingLayout(records, { ...options, maxRecorded: 73 });
  assert.equal(below.total, 72);
  assert.equal(below.groups.length, 1); // discrete channels share one time axis
  assert.equal(below.discreteCount, 36); // 5 data columns × 6 samples + shared timestamps

  const atLimit = recordingLayout(records, { ...options, maxRecorded: 72 });
  assert.equal(atLimit.total, 72);
  assert.throws(() => recordingLayout(records, { ...options, maxRecorded: 71 }), /excede o limite/);
});

test('discrete-only overage explains that decimation cannot reduce discrete samples', () => {
  const discreteOnly = records.filter((r) => r.rate);
  assert.throws(
    () => recordingLayout(discreteOnly, { ...options, maxRecorded: 35 }),
    /reduza a duração ou a quantidade\/largura dos sinais discretos gravados; decimation não reduz as amostras discretas/,
  );
});

test('recording memory is allocated only for points selected on each grid', () => {
  const layout = recordingLayout(records, { ...options, recordInterval: 0.4, maxRecorded: 36 });
  assert.equal(layout.nrec, 3);
  assert.equal(layout.groups[0].stride, 2);
  assert.equal(layout.groups[0].len, 3);
  assert.equal(layout.total, 36);
});
