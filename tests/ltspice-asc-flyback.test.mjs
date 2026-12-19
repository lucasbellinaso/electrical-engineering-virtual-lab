import test from 'node:test';
import assert from 'node:assert/strict';
import {convertLtspiceAscToNetlist} from '../assets/js/editor/domains/ltspice-asc.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {asyOf} from './helpers/ltspice-asc.mjs';

// Split from ltspice-asc.test.mjs so that its slowest transient runs can go to different CI groups.

// An isolated PFC flyback with primary-side regulation drawn around a controller with the LT3798 pin names (symbol made up
// here; circuit values this test's own, sized like a 24 V / 2 A universal-input supply): primary, auxiliary and secondary
// windings coupled by K, the auxiliary winding feeding FB and the bias supply, and an RCD clamp with 4 zeners in series.
const FLY_PINS = ['CTRL1', 'CTRL2', 'CTRL3', 'VREF', 'OVP', 'VC', 'COMP+', 'COMP-', 'FB', 'DCM', 'VIN', 'EN/UVLO', 'INTVCC', 'GATE', 'SENSE', 'VIN_SENSE', 'GND'].map((name, k) => [0, 16 * k, name]);
const flyAsc = () => {
  const nets = ['ctrl1', 'vref', 'vref', 'vref', 'ovp', 'vc', 'cp', 'cn', 'fb', 'dcm', 'vin', 'en', 'intvcc', 'gate', 'sense', 'vs', '0'];
  return ['Version 4', 'SHEET 1 880 680', 'SYMBOL PowerProducts\\\\LT3798 0 0 R0', 'SYMATTR InstName U1', ...nets.map((f, k) => `FLAG 0 ${16 * k} ${f}`),
    'FLAG 448 0 sw', 'FLAG 400 80 gate', 'FLAG 448 96 sense', 'SYMBOL nmos 400 0 R0', 'SYMATTR InstName Q1', 'SYMATTR Value BSC42DN25NS3',
    'FLAG 616 0 lin', 'FLAG 616 64 clamp', 'SYMBOL zener 600 0 R0', 'SYMATTR InstName D3', 'SYMATTR Value DFLZ33', 'SYMATTR Value2 N=4',
    'TEXT 0 400 Left 2 !V1 pin nin SIN(0 167 600)\\nD5 pin lin DB\\nD6 0 nin DB\\nD7 0 pin DB\\nD8 nin lin DB\\nC6 lin 0 0.22u\\nR3 lin vs 1Meg\\nL1 lin sw 300u\\nL2 0 aux 19u\\nL3 0 s 19u\\nK1 L1 L2 L3 1\\nD2 sw clamp DB\\nR1 sense 0 .03\\nD4 s out DS\\nC5 out 0 200u\\nRload out 0 12\\nR6 aux fb 100k\\nR5 fb 0 5.49k\\nR8 aux vb 20\\nD1 vb vin DB\\nC4 vin 0 10u\\nR4 lin vin 200k\\nR11 vin en 2.4Meg\\nR9 en 0 249k\\nC1 intvcc 0 4.7u\\nC7 vc 0 0.22u\\nC2 cp cn 0.1u\\nR2 vref ctrl1 40.2k\\nR12 ctrl1 0 31.6k\\nR7 vref ovp 10k\\nR10 ovp 0 24.9k\\nC3 dcm aux 22p\\nIk 0 vin PWL(0 0 10u 38 20u 0)',
    'TEXT 0 600 Left 2 !.model DB D(Is=90p Rs=40m Cjo=30p N=1.4 TT=5u)', 'TEXT 0 630 Left 2 !.model DS D(Is=1u N=1.3 Rs=0.25)',
    'TEXT 0 690 Left 2 !.tran 0 60m 30m', ''].join('\n');
};

test('LT3798 PFC flyback: generic controller (PFC flyback) from GATE and K, auxiliary winding as AUX, 4 zeners in series', () => {
  assert.throws(() => convertLtspiceAscToNetlist(flyAsc()), /simplified model for LT3798.*LT3798\.asy/);
  const {netlist, warnings} = convertLtspiceAscToNetlist(flyAsc(), {symbols: {'LT3798.asy': asyOf(FLY_PINS)}});
  assert.match(netlist, /^\* @block XU1 power_controller kind=pfc_flyback comp=external aux=ic Rs=0\.03 Nps=3\.9736$/m);
  assert.match(netlist, /^XU1 lin sw out 0 aux fb vs 0 vc en ovp vref vin intvcc gate sense dcm EEVL_PWRCTRL_PFC_FLYBACK_[0-9A-F]{8}$/m);
  assert.doesNotMatch(netlist, /^(?:K1|L2) /m);
  assert.match(netlist, /^L3 0 s 19u$/m);
  assert.match(netlist, /^D3 lin clamp DFLZ33_S4$/m);
  assert.match(netlist, /^\.model DFLZ33_S4 D\(IS=1n N=6 RS=2 BV=132 IBV=1m\)$/m);
  assert.match(netlist, /^\.model BSC42DN25NS3 NMOS\(VTO=3 KP=0\.36\)$/m);
  assert.doesNotMatch(netlist, /LT3798/);
  for (const re of [/power converter controller \(pfc_flyback/, /K1 \(coupling of L1, L2, L3\) dropped/, /L2 is replaced by the controller's AUX pin/, /4 diodes DFLZ33 in series/, /pins CTRL1, CTRL2, CTRL3, COMP\+, COMP- are not modeled/])
    assert.ok(warnings.some((w) => re.test(w)), String(re));
  const parsed = parseNetlistText(netlist, {keepNodeNames: true});
  assert.ok(parsed.ok, JSON.stringify(parsed.diagnostics));
  assert.equal(parsed.state.components.filter((c) => c.type === 'power_controller').length, 1);
  const run = runCircuitAnalysis({kind: 'tran', netlist});
  assert.ok(run.result?.converged, run.error?.message ?? run.result?.reason);
  const R = run.result, t = [...R.time], i0 = t.findIndex((x) => x >= t.at(-1) - 6 / 600), line = (i) => R.nodeVoltages.pin[i] - R.nodeVoltages.nin[i];
  let p = 0, v2 = 0, i2 = 0, vo = 0;
  for (let i = i0 + 1; i < t.length; i++) { const dt = t[i] - t[i - 1], il = R.branchCurrents.V1[i]; p -= line(i) * il * dt; v2 += line(i) ** 2 * dt; i2 += il ** 2 * dt; vo += R.nodeVoltages.out[i] * dt; }
  const span = t.at(-1) - t[i0], vout = vo / span, target = 1.25 * (1 + 100 / 5.49) - 0.5;
  assert.ok(Math.abs(vout / target - 1) < 0.01, `average output ${vout} V, AUX divider target ${target} V`);
  assert.ok(p / Math.sqrt(v2 * i2) > 0.95, `power factor ${p / Math.sqrt(v2 * i2)}`);
  assert.ok(R.nodeVoltages.vin.at(-1) > 13.3, 'the bias supply keeps EN above its threshold');
});
