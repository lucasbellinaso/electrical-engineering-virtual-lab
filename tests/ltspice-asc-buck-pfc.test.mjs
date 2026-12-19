import test from 'node:test';
import assert from 'node:assert/strict';
import {convertLtspiceAscToNetlist} from '../assets/js/editor/domains/ltspice-asc.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {asyOf, op} from './helpers/ltspice-asc.mjs';

// Split from ltspice-asc.test.mjs so that its slowest transient runs can go to different CI groups.

// ---------- Analog Devices parts through EEVL's own simplified models (generic-ic-models.js) ----------
// The .asy texts below are written for these tests (pin names from the datasheets, positions invented); the importer
// reads the real ones from the user's LTspice installation.
const LT8610_PINS = ['SYNC', 'TR/SS', 'RT', 'EN/UV', 'VIN', 'PGND', 'SW', 'BST', 'INTVCC', 'BIAS', 'PG', 'FB', 'GND'].map((name, k) => [0, 16 * k, name]);

test('LT8610 demo-style buck: the user .asy gives the pins and the generic power converter controller (buck) regulates FB to 0.970 V', () => {
  const flags = ['NSYNC', 'ss', 'rt', 'vin', 'vin', '0', 'sw', 'bst', 'intvcc', 'out', 'pg', 'fb', '0'];
  const asc = ['Version 4', 'SHEET 1 880 680', 'SYMBOL PowerProducts\\\\LT8610 0 0 R0', 'SYMATTR InstName U1', 'SYMATTR Value LT8610',
    ...flags.map((f, k) => `FLAG 0 ${16 * k} ${f}`),
    'FLAG 200 0 vin', 'FLAG 200 80 0', 'SYMBOL voltage 200 -16 R0', 'SYMATTR InstName V1', 'SYMATTR Value 12',
    'TEXT 0 400 Left 2 !L1 sw out 4.7u\\nC1 out 0 47u\\nRload out 0 2\\nR1 out fb 1Meg\\nR2 fb 0 412k\\nCss ss 0 10n\\nRrt rt 0 18.2k\\nCb bst sw 0.1u\\nCi intvcc 0 1u',
    'TEXT 0 500 Left 2 !.lib LT8610.sub', 'TEXT 0 530 Left 2 !.tran 1m startup', ''].join('\n');
  assert.throws(() => convertLtspiceAscToNetlist(asc), /simplified model for LT8610.*LT8610\.asy/);
  const converted = convertLtspiceAscToNetlist(asc, {symbols: {'lt8610.asy': asyOf(LT8610_PINS)}});
  assert.match(converted.netlist, /^\* @block XU1 power_controller Vref=0\.97 Ilim=4\.8$/m);
  assert.match(converted.netlist, /^XU1 vin sw fb 0 EEVL_PWRCTRL_BUCK_[0-9A-F]{8}$/m);
  assert.match(converted.netlist, /^\.subckt EEVL_PWRCTRL_BUCK_[0-9A-F]{8} vin sw fb gnd$/m);
  assert.match(converted.netlist, /^RXU1_BST bst 0 1G$/m);
  assert.doesNotMatch(converted.netlist, /LT8610\.sub/);
  assert.ok(converted.warnings.some((w) => /not the manufacturer's model/.test(w)));
  const parsed = parseNetlistText(converted.netlist, {keepNodeNames: true});
  assert.ok(parsed.ok, JSON.stringify(parsed.diagnostics));
  assert.deepEqual(parsed.state.components.filter((c) => c.type === 'power_controller').map((c) => [c.id, c.params.kind, c.params.Vref]), [['XU1', 'buck', 0.97]]);
  const v = op(converted.netlist), target = 0.97 * (1 + 1e6 / 412e3);
  assert.ok(Math.abs(v.out - target) / target < 2e-3, `v(out) = ${v.out}, divider target ${target}`);
  assert.ok(Math.abs(v.fb - 0.97) < 2e-3);
});

// A boost PFC stage drawn around a controller with the LT8312 pin names. The symbol (pin positions) is made up here; the
// circuit values are this test's own, sized like a 80 W universal-input stage.
const PFC_PINS = ['EN/UVLO', 'VIN_SENSE', 'VREF', 'OVP', 'VC', 'FB', 'DCM', 'VIN', 'INTVCC', 'GATE', 'SENSE', 'GND'].map((name, k) => [0, 16 * k, name]);
const pfcAsc = (extra = '') => {
  const nets = ['en', 'vs', 'vref', 'ovp', 'vc', 'fb', 'dcm', 'vin', 'intvcc', 'gate', 'sense', '0'];
  return ['Version 4', 'SHEET 1 880 680', 'SYMBOL LT8312 0 0 R0', 'SYMATTR InstName U1', ...nets.map((f, k) => `FLAG 0 ${16 * k} ${f}`),
    'FLAG 448 0 sw', 'FLAG 400 80 g', 'FLAG 448 96 src', 'SYMBOL nmos 400 0 R0', 'SYMATTR InstName Q1', 'SYMATTR Value IPB65R420CFD',
    'FLAG 616 0 dcm', 'FLAG 616 64 0', 'SYMBOL diode 600 0 R0', 'SYMATTR InstName D9', 'SYMATTR Value 1N4148',
    'TEXT 0 400 Left 2 !V1 pin nin SIN(0 167 600)\\nD5 pin lin DB\\nD6 0 nin DB\\nD7 0 pin DB\\nD8 nin lin DB\\nC6 lin 0 0.1u\\nR3 lin vs 1Meg\\nL1 lin sw 450u\\nL2 0 aux 4.5u\\nK1 L1 L2 1\\nRaux aux dcm 2k\\nR13 g gate 10\\nR1 src 0 .015\\nR14 src sense 100\\nD2 sw out DF\\nC5 out 0 10u\\nRload out 0 2k\\nR6 out fb 3Meg\\nR5 fb 0 9.53k\\nR2 vc vcz 4.7k\\nC2 vcz 0 470n\\nC7 vc 0 68n\\nR7 vref ovp 11.8k\\nR10 ovp 0 24.9k\\nVaux vin 0 20\\nR11 vin en 2.4Meg\\nR9 en 0 301k\\nC1 intvcc 0 4.7u',
    'TEXT 0 600 Left 2 !.model DB D(Is=90p Rs=40m Cjo=30p N=1.4 TT=5u)', 'TEXT 0 630 Left 2 !.model DF D(Is=10n Rs=50m N=1.5 Cjo=30p TT=25n)',
    'TEXT 0 660 Left 2 !.lib LT8312.sub', 'TEXT 0 690 Left 2 !.tran 0 120m 80m', extra, ''].join('\n');
};

test('LT8312 PFC boost: generic controller (PFC boost) on the stage found from GATE, unity power factor at 394.7 V', () => {
  assert.throws(() => convertLtspiceAscToNetlist(pfcAsc()), /simplified model for LT8312.*LT8312\.asy/);
  const converted = convertLtspiceAscToNetlist(pfcAsc(), {symbols: {'LT8312.asy': asyOf(PFC_PINS)}});
  const {netlist, warnings} = converted;
  assert.match(netlist, /^\* @block XU1 power_controller kind=pfc_boost comp=external aux=ic gm=0\.00017 Rea=1060000 Rs=0\.015$/m);
  assert.match(netlist, /^XU1 lin sw out fb vs 0 vc en ovp vref vin intvcc gate sense dcm EEVL_PWRCTRL_PFC_BOOST_[0-9A-F]{8}$/m);
  assert.doesNotMatch(netlist, /LT8312/, 'the IC name stays in the warnings only');
  assert.doesNotMatch(netlist, /^K1 /m);
  assert.match(netlist, /^RV1_gnd nin 0 100Meg$/m);
  assert.match(netlist, /^\.model IPB65R420CFD NMOS/m);
  assert.match(netlist, /^\.tran 0\.0000333333333333 120m 80m$/m);
  for (const re of [/power converter controller \(pfc_boost/, /Critical conduction: average current = peak \/ 2/, /K1 \(coupling of L1\) dropped/, /V1 feeds only diodes/, /1\/50 of the period/])
    assert.ok(warnings.some((w) => re.test(w)), String(re));
  const parsed = parseNetlistText(netlist, {keepNodeNames: true});
  assert.ok(parsed.ok, JSON.stringify(parsed.diagnostics));
  assert.equal(parsed.state.components.filter((c) => c.type === 'power_controller').length, 1);
  const run = runCircuitAnalysis({kind: 'tran', netlist});
  assert.ok(run.result?.converged, run.error?.message ?? run.result?.reason);
  const R = run.result, t = [...R.time], out = R.nodeVoltages.out, line = t.map((_, i) => R.nodeVoltages.pin[i] - R.nodeVoltages.nin[i]);
  const iline = R.branchCurrents.V1, i0 = t.findIndex((x) => x >= t.at(-1) - 10 / 600);
  let p = 0, v2 = 0, i2 = 0, vo = 0, il = 0, ia = 0;
  for (let i = i0 + 1; i < t.length; i++) {
    const dt = t[i] - t[i - 1]; p -= line[i] * iline[i] * dt; v2 += line[i] ** 2 * dt; i2 += iline[i] ** 2 * dt; vo += out[i] * dt;
    il += R.branchCurrents.L1[i] * dt; ia += Math.abs(iline[i]) * dt;
  }
  // The averaged inductor carries the rectified line current (C6 = 0.1 µF draws little at 600 Hz).
  assert.ok(Math.abs(il / ia - 1) < 0.05, `mean I(L1) ${il / (t.at(-1) - t[i0])} A, mean |I(V1)| ${ia / (t.at(-1) - t[i0])} A`);
  const span = t.at(-1) - t[i0], pf = p / Math.sqrt(v2 * i2), vout = vo / span, pout = vout ** 2 / 2000;
  assert.ok(Math.abs(vout / (1.25 * (1 + 3e6 / 9.53e3)) - 1) < 0.01, `average output ${vout} V`);
  assert.ok(pf > 0.99, `power factor ${pf}`);
  assert.ok(p / span > pout && pout / (p / span) > 0.97, `input ${p / span} W, output ${pout} W`);
});

test('LT8312: an averaged model needs the MOSFET on GATE, the boost diode and the sense resistor', () => {
  const symbols = {'LT8312.asy': asyOf(PFC_PINS)};
  assert.throws(() => convertLtspiceAscToNetlist(pfcAsc().replace('R13 g gate 10', 'R13 g 0 10'), {symbols}), /exactly one MOSFET whose gate is driven by GATE/);
  assert.throws(() => convertLtspiceAscToNetlist(pfcAsc().replace('D2 sw out DF', 'D2 out sw DF'), {symbols}), /one boost diode/);
  assert.throws(() => convertLtspiceAscToNetlist(pfcAsc().replace('R1 src 0 .015', 'R1 src 0 {Rs}'), {symbols}), /current-sense resistor/);
});
