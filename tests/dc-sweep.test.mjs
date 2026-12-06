import test from 'node:test';
import assert from 'node:assert/strict';
import {solveDCSweep, dcSweepValues, extractDcCard} from '../assets/js/circuits/dc-sweep.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';

test('sweep values: inclusive, either direction, bad steps refused', () => {
  assert.deepEqual([...dcSweepValues({start: 0, stop: 1, step: 0.25})], [0, 0.25, 0.5, 0.75, 1]);
  assert.deepEqual([...dcSweepValues({start: 2, stop: 0, step: -1})], [2, 1, 0]);
  assert.equal(dcSweepValues({start: 3, stop: 3, step: 1}).length, 1);
  assert.equal(dcSweepValues({start: 0, stop: 1, step: 0.1}).length, 11);          // 0.1 steps reach 1 despite rounding
  assert.throws(() => dcSweepValues({start: 0, stop: 1, step: 0}), {code: 'DC_SWEEP_STEP'});
  assert.throws(() => dcSweepValues({start: 0, stop: 1, step: -1}), {code: 'DC_SWEEP_STEP'});
  assert.throws(() => dcSweepValues({start: 0, stop: 1e6, step: 1}), {code: 'DC_SWEEP_POINTS'});
});
test('.dc card is parsed and removed from the text', () => {
  const r = extractDcCard('t\nV1 a 0 DC 1\n.dc V1 0 5 1m\n.end\n');
  assert.deepEqual(r.spec, {source: 'V1', start: 0, stop: 5, step: 1e-3}); assert.ok(!/\.dc/i.test(r.text));
  assert.throws(() => extractDcCard('t\n.dc V1 0 5\n'), {code: 'DC_SWEEP_SYNTAX'});
});
test('resistive divider: V(mid) = V/2 and I = V/2k over the whole sweep', () => {
  const r = solveDCSweep('div\nV1 a 0 DC 0\nR1 a m 1k\nR2 m 0 1k\n.dc V1 0 10 1\n.end\n');
  assert.ok(r.converged && r.sweep.length === 11);
  r.sweep.forEach((v, k) => { assert.ok(Math.abs(r.nodeVoltages.m[k] - v / 2) < 1e-6); assert.ok(Math.abs(r.branchCurrents.V1[k] + v / 2000) < 1e-9); });
});
test('current-source sweep through a resistor: V = I R', () => {
  const r = solveDCSweep('isw\nI1 0 a DC 0\nR1 a 0 2k\n.dc I1 0 5m 1m\n.end\n');
  r.sweep.forEach((i, k) => assert.ok(Math.abs(r.nodeVoltages.a[k] - 2000 * i) < 1e-6));
});
test('diode + resistor: every point satisfies the diode equation (bisection reference)', () => {
  const R = 1000, Is = 1e-14, n = 1, Vt = 0.025852;
  const ref = (V) => { let lo = 0, hi = V; for (let i = 0; i < 200; i++) { const vd = (lo + hi) / 2; ((V - vd) / R > Is * (Math.exp(vd / (n * Vt)) - 1)) ? lo = vd : hi = vd; } return (lo + hi) / 2; };
  const r = solveDCSweep('dio\nV1 a 0 DC 0\nR1 a d 1k\nD1 d 0 DM\n.model DM D(IS=1e-14 N=1)\n.dc V1 0 5 0.5\n.end\n');
  assert.ok(r.converged);
  r.sweep.forEach((V, k) => { if (V > 0) assert.ok(Math.abs(r.nodeVoltages.d[k] - ref(V)) < 2e-3, `V=${V}: ${r.nodeVoltages.d[k]} vs ${ref(V)}`); });
});
test('errors: unknown source, wrong source kind', () => {
  assert.throws(() => solveDCSweep('t\nV1 a 0 DC 1\nR1 a 0 1k\n.dc V9 0 1 1\n'), {code: 'DC_SWEEP_SOURCE'});
  assert.throws(() => solveDCSweep('t\nV1 a 0 DC 1\nR1 a 0 1k\n.dc R1 0 1 1\n'), {code: 'DC_SWEEP_SOURCE'});
});
test('runCircuitAnalysis({kind:"dc"}) runs the sweep from the netlist card', () => {
  const {kind, result} = runCircuitAnalysis({kind: 'dc', netlist: 'div\nV1 a 0 DC 0\nR1 a m 1k\nR2 m 0 3k\n.dc V1 0 4 2\n.end\n'});
  assert.equal(kind, 'dc'); assert.deepEqual([...result.nodeVoltages.m], [0, 1.5, 3]);
});
test('editor text: .dc card round-trips through meta.analysis', async () => {
  const {parseNetlistText, analysisLines} = await import('../assets/js/editor/domains/analog-sync.js');
  const r = parseNetlistText('t\nV1 N001 0 DC 1\nR1 N001 0 1k\n.dc V1 0 5 100m\n.end\n');
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  assert.deepEqual(r.state.meta.analysis.dc, {source: 'V1', start: 0, stop: 5, step: 0.1});
  assert.deepEqual(analysisLines(r.state.meta.analysis), ['.dc V1 0 5 100m']);
  const bad = parseNetlistText('t\nV1 N001 0 DC 1\nR1 N001 0 1k\n.dc V1 0 5 -1\n.end\n');
  assert.ok(!bad.ok && bad.diagnostics.some((d) => d.code === 'invalid-analysis'));
});
