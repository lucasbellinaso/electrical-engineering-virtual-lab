import test from 'node:test';
import assert from 'node:assert/strict';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {analysisLines, parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {parseSettings, settingsToForm, sameSettings} from '../experiments/circuit-editor/simulation.js';

const rc = (cards) => `RC\nV1 in 0 PULSE(0 1 33u 1n 1n 1 2)\nR1 in out 1k\nC1 out 0 1u\n${cards}\n.end\n`;
const rect = (cards) => `rectifier\nV1 in 0 SIN(0 10 1k)\nD1 in out DX\nC1 out 0 1u\nR1 out 0 1k\n.model DX D\n${cards}\n.end\n`;
const close = (a, b) => assert.ok(Math.abs(a - b) <= 1e-12, `${a} != ${b}`);
const run = (text) => runCircuitAnalysis({kind: 'tran', netlist: text}).result;

for (const [name, circuit] of [['linear', rc], ['nonlinear', rect]]) {
  test(`${name}: tsave records a uniform subset of the same solution`, () => {
    const full = run(circuit('.tran 10u 2m'));
    const less = run(circuit('.tran 10u 2m\n.options tsave=100u'));
    assert.equal(less.converged, true);
    assert.equal(less.time.length, 21);
    less.time.forEach((t, i) => close(t, i * 100e-6));
    assert.equal(less.stats.accepted, full.stats.accepted);
    less.time.forEach((t, i) => {
      const k = full.time.findIndex((u) => Math.abs(u - t) <= 1e-12);
      assert.equal(less.nodeVoltages.out[i], full.nodeVoltages.out[k]);
    });
  });
}

test('tsave is rounded up to a multiple of tstep and counts from tstart', () => {
  const r = run(rc('.tran 13u 1m 130u\n.options tsave=30u'));
  r.time.forEach((t, i) => close(t, 130e-6 + i * 39e-6));
});

test('netlist round trip and settings form', () => {
  const form = {tstop: '10m', tstep: '10u', tsave: '200', tstart: '0', tmax: '0', uic: false};
  const r = parseSettings('tran', form);
  close(r.value.tsave, 200e-6);
  close(parseSettings('tran', {...form, tsave: '0.2m'}).value.tsave, 200e-6);
  assert.equal(parseSettings('tran', {...form, tsave: ''}).value.tsave, undefined);
  assert.equal(parseSettings('tran', {...form, tsave: '-1'}).ok, false);
  assert.ok(sameSettings(parseSettings('tran', settingsToForm('tran', r.value)).value, r.value));
  const lines = analysisLines({tran: r.value});
  assert.equal(lines[1], '.options tsave=200u');
  for (const order of [lines, [...lines].reverse()]) {
    const p = parseNetlistText(rc(order.join('\n')));
    close(p.state.meta.analysis.tran.tsave, 200e-6);
  }
});
