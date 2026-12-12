// A bridge rectifier fed by a floating source: with the diodes off the common mode of the source is fixed only by GMIN across the junctions,
// Newton scattered between solutions and the step control shrank the step to nothing ("timestep-too-small" / "newton-failed").
// Nodes with no conducting path to ground get a small shunt (options.gshunt) and are not time-step controlled unless they store charge.
import test from 'node:test';
import assert from 'node:assert/strict';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';

const bridge = (model, extra = '') => `bridge
V1 N001 N002 SIN(0 311 60 0 0 0)
C1 N003 0 1m
R1 N003 0 1k
${extra}
D6 N001 N003 M
D7 0 N002 M
D8 0 N001 M
D9 N002 N003 M
.model M D(${model})
.tran 1u 40m
.end
`;
const run = (nl) => { const r = runCircuitAnalysis({kind: 'tran', netlist: nl}); assert.ok(r.result, r.error?.message); return r.result; };

for (const [name, model] of [['piecewise diode (VF 0.7 V, RON 1 ohm)', 'EEVLSIMPLE=1 VF=700m RON=1'], ['piecewise diode (RON 0.1 ohm)', 'EEVLSIMPLE=1 VF=700m RON=100m'], ['Shockley diode', 'IS=1e-14']]) {
  test(`bridge rectifier with a floating source finishes the transient: ${name}`, () => {
    const x = run(bridge(model));
    assert.equal(x.converged, true, x.reason);
    assert.ok(Math.abs(x.time.at(-1) - 40e-3) < 1e-9);
    const v = x.nodeVoltages.n003, peak = Math.max(...v);
    assert.ok(peak > 295 && peak < 311, `peak of the rectified voltage ${peak}`);   // 311 V minus two diode drops and the charging current through RON
    assert.ok(Math.min(...v.slice(Math.floor(v.length / 2))) > 250, 'the capacitor holds the voltage between the peaks');
  });
}

test('the 1 TOhm voltmeter resistor on the output does not change the result', () => {
  const a = run(bridge('EEVLSIMPLE=1 VF=700m RON=1')), b = run(bridge('EEVLSIMPLE=1 VF=700m RON=1', 'RVM1 N003 0 1t'));
  assert.equal(b.converged, true, b.reason);
  assert.ok(Math.abs(Math.max(...a.nodeVoltages.n003) - Math.max(...b.nodeVoltages.n003)) < 1e-3);
});

test('a circuit with a ground path is not touched by the shunt', () => {
  const nl = `half
V1 N001 0 SIN(0 311 60 0 0 0)
C1 N003 0 1m
R1 N003 0 1k
D6 N001 N003 M
.model M D(EEVLSIMPLE=1 VF=700m RON=1)
.tran 1u 40m
.end
`;
  const withShunt = run(nl);
  const without = runCircuitAnalysis({kind: 'tran', netlist: nl, options: {gshunt: 0}}).result;
  assert.deepEqual(withShunt.time, without.time);
});
