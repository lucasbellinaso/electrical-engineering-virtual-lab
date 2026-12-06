import test from 'node:test';
import assert from 'node:assert/strict';
import {diodeEval, limitDiodeVoltage, DIODE_DEFAULTS} from '../assets/js/circuits/diode-model.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {netlistLines, validateParams} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';

const NVT = DIODE_DEFAULTS.Vt;
// independent reference: reverse magnitude of the diode current at reverse voltage z (cathode above anode by z), gmin included
const iRev = (z, {Is = 1e-14, bv, ibv, gmin = 1e-12}) => -Is * (Math.exp(-z / NVT) - 1) + ibv * Math.exp((z - bv) / NVT) + gmin * z;
const bisect = (f, lo, hi) => { for (let k = 0; k < 200; k++) { const m = (lo + hi) / 2; if (f(lo) * f(m) <= 0) hi = m; else lo = m; } return (lo + hi) / 2; };
const ZNET = (extra = '') => `zener\nV1 N001 0 DC 12\nR1 N001 N002 1k\nD1 0 N002 DZ\n.model DZ D(IS=1e-14 N=1 BV=5.1 IBV=5m${extra})\n.end\n`;

test('model: BV adds a smooth reverse exponential; BV = 0 leaves the diode unchanged', () => {
  const plain = diodeEval(0.6), same = diodeEval(0.6, {bv: 0});
  assert.deepEqual(plain, same);
  const z = diodeEval(-5.1, {bv: 5.1, ibv: 5e-3});
  assert.ok(Math.abs(z.i + 5e-3) < 2e-8, 'about -IBV at v = -BV');
  assert.ok(Math.abs(diodeEval(0.5, {bv: 5.1}).i - diodeEval(0.5).i) < 1e-30, 'negligible in forward bias');
  // derivative matches a central difference, also in the linear continuation beyond the exponent cap
  for (const v of [-5.0, -5.2, -6.5, -9]) {
    const h = 1e-6, num = (diodeEval(v + h, {bv: 5.1}).i - diodeEval(v - h, {bv: 5.1}).i) / (2 * h);
    assert.ok(Math.abs(num - diodeEval(v, {bv: 5.1}).g) <= 1e-4 * Math.max(Math.abs(num), 1e-9) + 1e-12, `g at ${v}`);
  }
  assert.throws(() => diodeEval(0, {bv: -1}), RangeError); assert.throws(() => diodeEval(0, {bv: 5, ibv: 0}), RangeError);
  const r = limitDiodeVoltage(-40, -5.2, {nVt: NVT, vcrit: 0.6, bv: 5.1, vcritRev: 0.5}); assert.ok(r.limited && r.v > -40 && r.v < -5.2, 'reverse step compressed');
});
test('Zener clamp (OP) matches the bisection solution of the circuit equation', () => {
  const par = {bv: 5.1, ibv: 5e-3};
  const ref = bisect((z) => (12 - z) / 1000 - iRev(z, par), 0, 12);
  const sol = runCircuitAnalysis({kind: 'op', netlist: ZNET()}).result.nodeVoltages;
  assert.ok(Math.abs(sol.n002 - ref) < 2e-4, `${sol.n002} vs ${ref}`);
  assert.ok(sol.n002 > 5.1 && sol.n002 < 5.2);
  // far in the clamp: 100 V source still sits near BV
  const hi = runCircuitAnalysis({kind: 'op', netlist: ZNET().replace('DC 12', 'DC 100')}).result.nodeVoltages;
  assert.ok(Math.abs(hi.n002 - bisect((z) => (100 - z) / 1000 - iRev(z, par), 0, 100)) < 2e-3);   // Newton stops at reltol 1e-3 on the voltage step; on this steep exponential that leaves a sub-millivolt error
  // forward direction is untouched: a normal diode drop
  const fwd = runCircuitAnalysis({kind: 'op', netlist: 'f\nV1 N001 0 DC 5\nR1 N001 N002 1k\nD1 N002 0 DZ\n.model DZ D(BV=5.1 IBV=5m)\n.end\n'}).result.nodeVoltages;
  assert.ok(fwd.n002 > 0.6 && fwd.n002 < 0.8);
});
test('DC sweep through the knee is monotonic and clamps; transient settles at the OP value', () => {
  const sw = runCircuitAnalysis({kind: 'dc', netlist: ZNET().replace('.end', '.dc V1 0 12 1\n.end')}).result;
  assert.equal(sw.converged, true);
  const v = Object.values(sw.nodeVoltages.n002);
  assert.equal(v.length, 13); assert.ok(Math.abs(v[3] - 3) < 1e-6, 'follows the source below the knee');
  assert.ok(v.every((x, i) => !i || x >= v[i - 1] - 1e-9), 'monotonic'); assert.ok(v[12] > 5.1 && v[12] < 5.12, 'clamped above BV');
  const tr = runCircuitAnalysis({kind: 'tran', netlist: ZNET().replace('V1 N001 0 DC 12', 'V1 N001 0 PULSE(0 12 0 1u 1u 1 2)').replace('.end', '.tran 10u 2m\n.end')}).result;
  const op = runCircuitAnalysis({kind: 'op', netlist: ZNET()}).result.nodeVoltages.n002;
  const sig = tr.signals?.n002 ?? tr.nodeVoltages?.n002 ?? tr.voltages?.n002;
  assert.ok(sig, 'transient has node n002: ' + Object.keys(tr).join());
  assert.ok(Math.abs(sig.at(-1) - op) < 1e-4);
});
test('editor: BV/IBV are model parameters of the diode card, a Zener round-trips through text', () => {
  const lines = netlistLines('diode', 'D1', ['0', 'a'], {is: 1e-14, n: 1, bv: 5.1, ibv: 5e-3});
  assert.equal(lines[1], '.model D1_m D(IS=10f N=1 BV=5.1 IBV=5m)');
  assert.ok(!netlistLines('diode', 'D1', ['a', '0'], {is: 1e-14, n: 1})[1].includes('BV'));
  const r = parseNetlistText(ZNET());
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const d = r.state.components.find((c) => c.type === 'diode');
  assert.ok(Math.abs(d.params.bv - 5.1) < 1e-12); assert.equal(d.params.ibv, 5e-3);
  assert.equal(validateParams('diode', {bv: -2}).ok, false);
});
