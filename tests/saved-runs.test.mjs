import test from 'node:test';
import assert from 'node:assert/strict';
import {createSavedRuns, overlayRuns, snapshotRun} from '../assets/js/ui/saved-runs.js';
import {tranWaveformSpec} from '../assets/js/circuits/analysis-figures.js';

const ramp = (n) => Float64Array.from({length: n}, (_, i) => i);
const data = (y, label = 'v') => ({series: [{label, x: ramp(y.length), y}], workspace: [{name: 'R', kind: 'var', last: 10}], params: {R: 10}});

test('saving copies: a later run that reuses the buffer does not change the saved one', () => {
  const y = Float64Array.from([1, 2, 3]), store = createSavedRuns();
  const {run} = store.save(data(y));
  y[0] = 99;
  assert.deepEqual([...run.series[0].y], [1, 2, 3]);
  assert.equal(run.name, 'Run 1');
});

test('long curves are decimated keeping the min/max envelope', () => {
  const n = 200000, y = new Float64Array(n); for (let i = 0; i < n; i++) y[i] = Math.sin(i / 1000);
  y[123457] = 5; y[54321] = -5;
  const rec = snapshotRun(data(y), 20000);
  const s = rec.series[0];
  assert.ok(s.y.length <= 20010 && rec.decimated);
  assert.equal(Math.max(...s.y), 5); assert.equal(Math.min(...s.y), -5);
  assert.equal(s.x[0], 0); assert.equal(s.x.at(-1), n - 1);
});

test('limits drop the oldest run that is not the reference; rename, remove and state round trip', () => {
  const store = createSavedRuns({limits: {maxRuns: 3}});
  const ids = [1, 2, 3].map((k) => store.save(data(Float64Array.of(k, k))).run.id);
  store.setReference(ids[0]);
  const {dropped} = store.save(data(Float64Array.of(4, 4)));
  assert.deepEqual(dropped, ['Run 2']);
  assert.deepEqual(store.list().map((r) => r.id), [ids[0], ids[2], 4]);
  store.rename(4, ' Rápida ');
  assert.equal(store.get(4).name, 'Rápida');
  const copy = structuredClone(store.exportState()), other = createSavedRuns();
  other.importState(copy);
  assert.equal(other.list().length, 3); assert.equal(other.reference(), ids[0]);
  assert.equal(other.save(data(Float64Array.of(5, 5))).run.id, 5);
  store.remove(ids[0]); assert.equal(store.reference(), null);
  other.importState(null); assert.equal(other.list().length, 0);
});

test('a run bigger than the byte limit is refused', () => {
  const store = createSavedRuns({limits: {maxBytes: 100}});
  assert.equal(store.save(data(ramp(1000))).run, null);
  assert.equal(store.list().length, 0);
});

test('overlay adds a dashed, same-colour curve named "label [Run]" that survives removing the run', () => {
  const t = ramp(5), a = Float64Array.from([0, 1, 2, 3, 4]), b = Float64Array.from([0, 2, 4, 6, 8]);
  const store = createSavedRuns(), {run} = store.save({series: [{label: 'v', x: t, y: a}, {label: 'other', x: t, y: a}]}, 'base');
  const {spec} = tranWaveformSpec({nodes: ['v'], time: t, nodeVoltages: {v: b}});
  assert.equal(overlayRuns(spec, [run]), 1);
  const [cur, ref] = spec.axes[0].traces;
  assert.equal(ref.name, 'v [base]'); assert.equal(ref.lineStyle, '--'); assert.equal(ref.colorIndex, cur.colorIndex);
  assert.deepEqual(ref.y, [0, 1, 2, 3, 4]); assert.deepEqual(cur.y, [0, 2, 4, 6, 8]);
  assert.equal(spec.axes[0].legend.show, true);
  store.remove(run.id);
  assert.equal(spec.axes[0].traces.length, 2);
  assert.equal(overlayRuns(spec, []), 0);
});
