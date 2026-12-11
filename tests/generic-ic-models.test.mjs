import test from 'node:test';
import assert from 'node:assert/strict';
import {genericIcSubckt, GENERIC_IC_MODELS, GENERIC_IC_PORTS, mapIcPins, icModelFor} from '../assets/js/circuits/generic-ic-models.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';

const deck = (body) => ['generic IC test', ...[...new Set([...body.matchAll(/EEVL_[A-Z_]+/g)].map((m) => m[0]))].map(genericIcSubckt), body, '.end'].join('\n');
const run = (kind, body) => {
  const r = runCircuitAnalysis({kind, netlist: deck(body)});
  assert.ok(r.result, r.error?.message);
  if (kind === 'op') assert.equal(r.result.converged, true, 'operating point converged');
  return r.result;
};

test('every model is a .subckt the editor accepts and draws as one block', () => {
  for (const name of GENERIC_IC_MODELS) {
    const ports = GENERIC_IC_PORTS[name].map((p, k) => (p === 'gnd' ? '0' : `n${k}`));
    const parsed = parseNetlistText(deck(`X1 ${ports.join(' ')} ${name}\n${ports.filter((p) => p !== '0').map((p) => `R${p} ${p} 0 1k`).join('\n')}`), {keepNodeNames: true});
    assert.ok(parsed.ok, `${name}: ${JSON.stringify(parsed.diagnostics)}`);
  }
  assert.throws(() => genericIcSubckt('EEVL_NOPE'), RangeError);
});

test('EEVL_OPAMP: closed-loop gain with finite Aol, rail clamp, slew rate and the one-pole bandwidth', () => {
  const inv = run('op', 'X1 0 a vcc vee o EEVL_OPAMP Aol=1e5 Vsat=0.01\nVcc vcc 0 5\nVee vee 0 -5\nV1 i 0 0.2\nR1 i a 1k\nR2 a o 10k');
  assert.ok(Math.abs(inv.nodeVoltages.o + 2 / (1 + 11 / 1e5)) < 1e-4, `${inv.nodeVoltages.o}`);
  const sat = run('op', 'X1 0 a vcc vee o EEVL_OPAMP Vsat=1\nVcc vcc 0 5\nVee vee 0 -5\nV1 i 0 1\nR1 i a 1k\nR2 a o 10k');
  assert.ok(Math.abs(sat.nodeVoltages.o + 4) < 2e-3, `clamped at vee + Vsat: ${sat.nodeVoltages.o}`);
  // Output current comes from the rails: the supply power equals the load power plus the dissipation inside.
  const tr = run('tran', 'X1 i o vcc vee o EEVL_OPAMP SR=1Meg GBW=10Meg Vsat=0\nVcc vcc 0 15\nVee vee 0 -15\nV1 i 0 PULSE(-5 5 1u 1n 1n 20u 40u)\n.tran 10n 15u');
  const t = [...tr.time], v = [...tr.nodeVoltages.o], at = (x) => t[v.findIndex((y) => y >= x)];
  const slew = 8 / (at(4) - at(-4));
  assert.ok(Math.abs(slew / 1e6 - 1) < 0.01, `slew ${slew} V/s, SR = 1 V/us`);
  assert.ok(Math.abs(v.at(-1) - 5) < 1e-3);
  const ac = run('ac', 'X1 0 a vcc vee o EEVL_OPAMP GBW=1Meg Aol=1e5\nVcc vcc 0 15\nVee vee 0 -15\nV1 i 0 AC 1\nR1 i a 1k\nR2 a o 99k\n.ac dec 100 100 1Meg');
  const f = [...ac.frequencies], m = [...ac.magnitude.o], k = m.findIndex((x) => x < m[0] / Math.SQRT2);
  // Noise gain 100 and GBW 1 MHz: closed-loop pole at GBW/100 (1 + 100/Aol correction) = 9.99 kHz.
  assert.ok(Math.abs(f[k] / 9990 - 1) < 0.03, `-3 dB at ${f[k]} Hz`);
});

test('EEVL_OPAMP draws its output current from vcc or vee', () => {
  const r = run('op', 'X1 i o vcc vee o EEVL_OPAMP\nVcc vcc 0 15\nVee vee 0 -15\nV1 i 0 2\nRl o 0 100');
  const iv = (name) => r.branchCurrents[name] ?? r.branchCurrents[name.toLowerCase()];
  const ivcc = iv('Vcc'), ivee = iv('Vee');
  assert.ok(Math.abs(Math.abs(ivcc) - 0.02) < 1e-4, `Vcc supplies the 20 mA load: ${ivcc}`);
  assert.ok(Math.abs(ivee) < 1e-6, `Vee carries no current: ${ivee}`);
});

test('EEVL_LDO and EEVL_LDO_ADJ: regulation, dropout and input current = output current', () => {
  const reg = run('op', 'X1 in out 0 EEVL_LDO Vout=3.3 Vdo=0.3\nV1 in 0 5\nRl out 0 33');
  assert.ok(Math.abs(reg.nodeVoltages.out - 3.3) < 1e-9);
  const iin = Object.entries(reg.branchCurrents).find(([k]) => /^v1$/i.test(k))[1];
  assert.ok(Math.abs(Math.abs(iin) - 0.1) < 1e-9, `input current ${iin}`);
  assert.ok(Math.abs(run('op', 'X1 in out 0 EEVL_LDO Vout=3.3 Vdo=0.3\nV1 in 0 3\nRl out 0 33').nodeVoltages.out - 2.7) < 1e-9);
  const adj = run('op', 'X1 in out adj 0 EEVL_LDO_ADJ Vref=1.22\nV1 in 0 5\nR1 out adj 20k\nR2 adj 0 10k\nRl out 0 100');
  assert.ok(Math.abs(adj.nodeVoltages.out - 3.66) / 3.66 < 1e-3, `${adj.nodeVoltages.out}`);
});

test('EEVL_BUCK / EEVL_BUCK_IC: regulation, power balance and a damped 1 A load step', () => {
  for (const [x, extra] of [['X1 in sw fb 0 EEVL_BUCK_IC Vref=0.8', ''], ['X1 in sw fb 0 vc EEVL_BUCK Vref=0.8', 'Rc vc cz 20k\nCc cz 0 2.2n']]) {
    const body = `${x}\n${extra}\nV1 in 0 12\nL1 sw out 10u\nC1 out 0 22u\nRl out 0 5\nR1 out fb 31.25k\nR2 fb 0 10k`;
    const o = run('op', body), vout = o.nodeVoltages.out;
    assert.ok(Math.abs(vout - 3.3) < 0.01, `${x}: ${vout}`);
    const iin = Math.abs(Object.entries(o.branchCurrents).find(([k]) => /^v1$/i.test(k))[1]);
    const pout = vout * vout / 5 + vout * vout / 41.25e3;
    assert.ok(Math.abs(12 * iin - pout) / pout < 1e-3, `lossless averaged switch: Pin ${12 * iin}, Pout ${pout}`);
    const tr = run('tran', `${body}\nIload out 0 PULSE(0 1 0.5m 1u 1u 1m 2m)\n.tran 1u 2m`);
    const t = [...tr.time], v = [...tr.nodeVoltages.out], near = (T) => v[t.findIndex((y) => y >= T)];
    assert.ok(Math.abs(near(1.49e-3) - vout) < 0.01, 'recovers within the 1 ms load step');
    assert.ok(Math.abs(v.at(-1) - vout) < 0.01, 'recovers after the step');
    assert.ok(Math.min(...v) > 0.85 * vout && Math.max(...v) < 1.15 * vout, 'bounded deviation');
  }
});

test('pin mapping by datasheet names, aliases tied together, and the op amp fallback', () => {
  const lt8610 = ['SYNC', 'TR/SS', 'RT', 'EN/UV', 'VIN', 'PGND', 'SW', 'BST', 'INTVCC', 'BIAS', 'PG', 'FB', 'GND'];
  assert.deepEqual(mapIcPins('EEVL_BUCK_IC', lt8610), {ports: [[4], [6], [11], [5, 12]], extra: [0, 1, 2, 3, 7, 8, 9, 10]});
  assert.equal(mapIcPins('EEVL_BUCK_IC', ['VIN', 'SW', 'GND']), null);
  assert.equal(icModelFor('lt8610', lt8610).model, 'EEVL_BUCK_IC');
  assert.equal(icModelFor('ADA4000', ['+IN', '-IN', 'V+', 'V-', 'OUT']).model, 'EEVL_OPAMP');
  assert.equal(icModelFor('ADA4000', ['+IN', '-IN', 'V+', 'V-', 'OUT', 'SHDN']), null);
  // EEVL_PFC_CRM: the IC pins map to the first 12 ports; lin, sw and out are stage nodes the importer finds.
  const lt8312 = ['GND', 'VREF', 'OVP', 'VC', 'FB', 'DCM', 'VIN', 'EN/UVLO', 'INTVCC', 'GATE', 'SENSE', 'VIN_SENSE'];
  assert.deepEqual(mapIcPins('EEVL_PFC_CRM', lt8312), {ports: [[7], [11], [1], [2], [3], [4], [5], [6], [8], [9], [10], [0]], extra: []});
  assert.deepEqual(GENERIC_IC_PORTS.EEVL_PFC_CRM.slice(-3), ['lin', 'sw', 'out']);
  assert.equal(icModelFor('LT8312', lt8312).model, 'EEVL_PFC_CRM');
});
