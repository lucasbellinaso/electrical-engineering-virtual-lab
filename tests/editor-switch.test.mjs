import test from 'node:test';
import assert from 'node:assert/strict';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {parseNetlist} from '../assets/js/circuits/nonlinear-netlist.js';
import {switchEval} from '../assets/js/circuits/switch-model.js';
import {getDescriptor, netlistLines, validateParams} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';

const SW = (vc, extra = '') => `t\nV1 a 0 5\nV2 c 0 ${vc}\nS1 a b c 0 sw1\nR1 b 0 1k\n.model sw1 SW(VT=2.5 VH=0.1 RON=1 ROFF=1e6)\n${extra}.end\n`;

test('switchEval: log-interpolated conductance, analytic derivative', () => {
  const p = {vt: 2.5, vh: 0.1, ron: 1, roff: 1e6};
  assert.ok(Math.abs(switchEval(2.5, p).g - 1e-3) < 1e-12);
  assert.ok(switchEval(10, p).g > 0.999 && switchEval(-10, p).g < 1.1e-6);
  const h = 1e-6, num = (switchEval(2.6 + h, p).g - switchEval(2.6 - h, p).g) / (2 * h);
  assert.ok(Math.abs(num - switchEval(2.6, p).dg) / Math.abs(num) < 1e-5);
});
test('engine: DC operating point follows the control voltage and KCL holds', () => {
  const vb = (vc) => runCircuitAnalysis({kind: 'op', netlist: SW(vc)}).result;
  assert.ok(vb(0).nodeVoltages.b < 0.01);
  assert.ok(Math.abs(vb(2.5).nodeVoltages.b - 2.5) < 1e-6);
  const on = vb(5);
  assert.ok(Math.abs(on.nodeVoltages.b - 5 * 1000 / 1001) < 1e-3 && on.switches[0].state > 0.999 && on.maxKclResidual < 1e-9);
});
test('engine: model validation', () => {
  const bad = (m) => { try { parseNetlist(`t\nV1 a 0 5\nS1 a b a 0 s\nR1 b 0 1\n${m}\n.end\n`); return null; } catch (e) { return e.code; } };
  assert.equal(bad('.model s SW(RON=0)'), 'PARSE_ERROR');
  assert.equal(bad('.model s SW(FOO=1)'), 'NETLIST_UNSUPPORTED');
  assert.equal(bad('.model s D(IS=1e-14)'), 'PARSE_ERROR');
  assert.equal(bad('.model s SW(VT=1)'), null);
});
test('engine: small-signal AC gain through the switch (gc / (g + 1/R))', () => {
  const r = runCircuitAnalysis({kind: 'ac', netlist: SW('2.5').replace('V2 c 0 2.5', 'V2 c 0 DC 2.5 AC 1'), options: {frequencies: [100]}}).result;
  assert.ok(Math.abs(r.magnitude.b[0] - 86.35) < 0.1);
});
test('engine: buck converter (switch + diode + LC) reaches about D*Vin minus the diode drop', () => {
  const net = `buck\nVin in 0 DC 12\nVg g 0 PULSE(0 5 0 100n 100n 9.9u 20u)\nS1 in sw g 0 swm\nD1 0 sw dm\nL1 sw out 100u\nC1 out 0 100u\nR1 out 0 5\n.model swm SW(VT=2.5 VH=0.1 RON=0.05 ROFF=1meg)\n.model dm D(IS=1e-14 N=1 CJO=50p)\n.tran 100n 3m\n.end\n`;
  const r = runCircuitAnalysis({kind: 'tran', netlist: net}).result;
  assert.ok(r.converged);
  let s = 0, n = 0; r.time.forEach((t, i) => { if (t > 2.5e-3) { s += r.nodeVoltages.out[i]; n++; } });
  assert.ok(s / n > 5.2 && s / n < 5.9, `avg ${s / n}`);
});
test('editor: descriptor, netlist lines and text round trip', () => {
  const d = getDescriptor('switch');
  assert.deepEqual(d.ports.map((p) => p.id), ['p', 'n', 'cp', 'cn']);
  assert.equal(validateParams('switch', {vt: 1, vh: 0, ron: 0.1, roff: 1e6}).ok, true);
  assert.equal(validateParams('switch', {vt: 1, vh: -1, ron: 0.1, roff: 1e6}).ok, false);
  const lines = netlistLines('switch', 'S1', ['a', 'b', 'c', '0'], {vt: 2, vh: 0.1, ron: 0.5, roff: 1e6});
  assert.deepEqual(lines, ['S1 a b c 0 S1_m', '.model S1_m SW(VT=2 VH=100m RON=500m ROFF=1meg)']);
  const r = parseNetlistText(`t\nV1 a 0 5\nV2 c 0 5\n${lines.join('\n')}\nR1 b 0 1k\n.end\n`);
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const sw = r.state.components.find((c) => c.type === 'switch');
  assert.ok(sw);
  assert.deepEqual(sw.params, {control: 'two', signal: '', vt: 2, vh: 0.1, ron: 0.5, roff: 1e6});
});
