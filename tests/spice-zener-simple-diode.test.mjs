// Zener (reverse breakdown) of the piecewise diode of EEVL Spice (levels 1 and 2): `VZ` in `.model D(EEVLSIMPLE=1 ...)`.
import test from 'node:test';
import assert from 'node:assert/strict';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {diodeEval} from '../assets/js/circuits/diode-model.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';

const circuit = (model) => `* zener shunt\nV1 in 0 DC 10\nR1 in out 1k\nD1 0 out Dz\n.model Dz D(${model})\n.op\n.end\n`;
const out = (model) => {
  const r = runCircuitAnalysis({kind: 'op', netlist: circuit(model)});
  assert.ok(r.result, r.error?.message);
  return r.result.nodeVoltages.out;
};

test('diodeEval: reverse breakdown only with VZ > 0, same slope as the forward branch', () => {
  const p = {diodeModel: 'simple', vf: 0.7, ron: 2, vz: 5.1};
  assert.equal(diodeEval(-5, p).i, 0);
  assert.ok(Math.abs(diodeEval(-6.1, p).i - (-1 / 2)) < 1e-12);   // (v + vz)/ron = -1/2
  assert.equal(diodeEval(-6.1, p).g, 0.5);
  assert.equal(diodeEval(-6.1, {...p, vz: 0}).i, 0);
});

test('Zener at level 1 (ideal) and 2 (VF/RON) clamps the reverse voltage near VZ', () => {
  const v1 = out('EEVLSIMPLE=1 VF=0 RON=1u VZ=5.1');
  assert.ok(Math.abs(v1 - 5.1) < 1e-3, `ideal: ${v1}`);
  const v2 = out('EEVLSIMPLE=1 VF=0.7 RON=10 VZ=5.1');
  // anode at 0 V, cathode 'out': I = (10 - 5.1)/(1000+10) ; V(out) = 5.1 + 10*I
  assert.ok(Math.abs(v2 - (5.1 + 10 * 4.9 / 1010)) < 1e-3, `simple: ${v2}`);
  assert.ok(Math.abs(out('EEVLSIMPLE=1 VF=0 RON=1u') - 10) < 1e-6);   // without VZ it blocks
});

test('VZ is read back by the text importer and rejected without EEVLSIMPLE', () => {
  const ok = parseNetlistText(circuit('EEVLSIMPLE=1 VF=0 RON=1e-6 VZ=5.1'));
  const d = ok.state.components.find((c) => c.type === 'diode');
  assert.ok(d);
  assert.equal(d.params.modelLevel, 'ideal-diode');
  assert.ok(Math.abs(d.params.vz - 5.1) < 1e-9);
  assert.throws(() => runCircuitAnalysis({kind: 'op', netlist: circuit('VZ=5.1')}), /require EEVLSIMPLE/);
});
