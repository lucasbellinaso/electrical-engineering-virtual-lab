// Audit #543, item 2: conventional IGBT (reverse-blocking channel + antiparallel diode) against analytic values, an independently assembled
// reference network, the complete current x gate x diode matrix, the MOSFET as control, and a switching leg with dead time (continuity,
// energy balance, losses per device and per conduction path).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createNetwork} from '../assets/js/fastsim/network.js';
import {igbtConductionLoss} from '../assets/js/fastsim/devices.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-audit543-i-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const RON = 0.01, VF = 0.7;
const P = {Vce0: 0, rce: RON, Vf: VF, rf: RON};   // loss parameters equal to the electrical ones in this audit (Vce0 = 0)

// ---- the device under test, and a reference assembled from primitives only: switch + ideal one-way diode in series, antiparallel diode (nothing of the IGBT code is reused)
const dut = (extra = {}) => createNetwork({elements: [{id: 'I1', kind: 'I', a: '0', b: 'c', input: 0}, {id: 'T1', kind: 'IGBTD', a: 'c', b: '0', ron: RON, roff: 1e9, vf: VF, reverseBlock: true, ...extra}]});
const reference = () => createNetwork({elements: [{id: 'I1', kind: 'I', a: '0', b: 'c', input: 0},
  {id: 'S', kind: 'SW', a: 'c', b: 'm', ron: RON - 1e-6, roff: 1e9}, {id: 'Dch', kind: 'D', a: 'm', b: '0', ron: 1e-6, roff: 1e18, vf: 0},
  {id: 'Dap', kind: 'D', a: '0', b: 'c', ron: RON, roff: 1e9, vf: VF}]});
const settle = (net, i, gate, name = 'T1', probes = []) => {
  const st = net.stepper(1e-6), x = net.x0(), y = new Float64Array(net.ny);
  for (let k = 0; k < 6; k++) st.step(x, [i], [gate], y);
  const o = (n) => (net.outputIndex(n) >= 0 ? y[net.outputIndex(n)] : undefined);
  return {v: o(`${name}.v`), i: o(`${name}.i`), ich: o('T1_ch.i'), probes: Object.fromEntries(probes.map((n) => [n, o(n)]))};
};

test('reference network assembled from a switch and two diodes: same Vce, channel current and diode current as the IGBT element for -10, -1, 0, 1, 10 A and both gate states', (t) => {
  let worstV = 0, worstA = 0;
  const probed = (net) => { net.addProbe({id: 'vce', type: 'v', a: 'c', b: '0'}); return net; };
  for (const gate of [0, 1]) for (const i of [-10, -1, 0, 1, 10]) {
    if (!gate && i > 0) continue;   // a forced forward current through a blocking device is not a physical circuit (see the voltage-driven test below)
    const d = settle(probed(dut()), i, gate, 'T1', ['vce']), r = settle(probed(reference()), i, gate, 'Dap', ['vce']), s = settle(reference(), i, gate, 'S');
    const diodeRef = -r.i;   // the antiparallel diode of the reference runs 0 -> c: its current is minus the current into the device
    // the explicit network is the reference for every current; the analytic value below is an additional check
    worstV = Math.max(worstV, Math.abs(d.probes.vce - r.probes.vce)); worstA = Math.max(worstA, Math.abs(d.ich - s.i), Math.abs((d.i - d.ich) - diodeRef));
    assert.ok(Math.abs(d.probes.vce - r.probes.vce) < 1e-6, `i=${i} gate=${gate}: Vce ${d.probes.vce} vs reference network ${r.probes.vce}`);
    assert.ok(Math.abs(d.ich - s.i) < 1e-6, `i=${i} gate=${gate}: channel ${d.ich} vs reference switch ${s.i}`);
    assert.ok(Math.abs((d.i - d.ich) - diodeRef) < 1e-6, `i=${i} gate=${gate}: diode current ${d.i - d.ich} vs reference ${diodeRef}`);
    const vAnalytic = i < 0 ? -(VF + RON * -i) : (gate ? RON * i : 0);
    assert.ok(Math.abs(d.probes.vce - vAnalytic) < 1e-3, `i=${i} gate=${gate}: Vce ${d.probes.vce} vs analytic ${vAnalytic}`);
    assert.ok(Math.abs(d.i - i) < 1e-6, `i=${i} gate=${gate}: i ${d.i}`);
  }
  t.diagnostic(`audit543 IGBT vs explicit switch+diode network (9 operating points): worst |dVce| ${worstV.toExponential(2)} V, worst |dI| ${worstA.toExponential(2)} A (tolerance 1e-6)`);
});

test('IGBT with diode, -10 A (Vf 0.7 V, Ron = rf = rce = 10 mΩ): Vce = -0.8 V ± 1 mV, 8 W ± 0.02 W in the diode and 0 W in the channel, in both gate states', (t) => {
  for (const gate of [0, 1]) {
    const d = settle(dut(), -10, gate);
    assert.ok(Math.abs(d.v + 0.8) < 1e-3, `gate ${gate}: ${d.v}`);
    const l = igbtConductionLoss(d.i, P, !!gate);
    t.diagnostic(`audit543 IGBT -10 A gate ${gate}: Vce ${d.v.toFixed(9)} V (expected -0.8), diode loss ${l.diode.toFixed(6)} W (expected 8), channel loss ${l.igbt} W, channel current ${d.ich.toExponential(2)} A`);
    assert.ok(Math.abs(l.diode - 8) < 0.02 && l.igbt === 0, `gate ${gate}: ${JSON.stringify(l)}`);
    assert.ok(Math.abs(d.ich) < 1e-6, `channel current ${d.ich}`);
  }
});

test('matrix, zero current: nothing flows, no loss, in every gate state, with the IGBT and the MOSFET', () => {
  for (const reverseBlock of [true, false]) for (const gate of [0, 1]) {
    const d = settle(dut({reverseBlock}), 0, gate);
    assert.ok(Math.abs(d.i) < 1e-9 && Math.abs(d.v) < 1e-3, `reverseBlock=${reverseBlock} gate=${gate}: ${JSON.stringify(d)}`);
    const l = igbtConductionLoss(0, {...P, mos: !reverseBlock}, !!gate);
    assert.equal(l.igbt + l.diode, 0);
  }
});

test('matrix, positive current with the gate high: the channel carries it (Vce = I·Ron, loss I²·rce in the channel, none in the diode), IGBT and MOSFET alike', () => {
  for (const reverseBlock of [true, false]) {
    const d = settle(dut({reverseBlock}), 10, 1);
    assert.ok(Math.abs(d.v - 0.1) < 1e-3, `Vce ${d.v}`);
    const l = igbtConductionLoss(d.i, {...P, mos: !reverseBlock}, true);
    assert.ok(Math.abs(l.igbt - 1) < 0.02 && l.diode === 0, JSON.stringify(l));
    if (reverseBlock) assert.ok(Math.abs(d.ich - 10) < 1e-6);
  }
});

test('MOSFET as control: -10 A conducts in the channel with the gate high (-0.1 V, 1 W) and in the body diode with the gate low (-0.8 V, 8 W)', () => {
  const high = settle(dut({reverseBlock: false}), -10, 1), low = settle(dut({reverseBlock: false}), -10, 0);
  assert.ok(Math.abs(high.v + 0.1) < 1e-3 && Math.abs(low.v + 0.8) < 1e-3, `${high.v} ${low.v}`);
  const lh = igbtConductionLoss(high.i, {...P, mos: true}, true), ll = igbtConductionLoss(low.i, {...P, mos: true}, false);
  assert.ok(Math.abs(lh.igbt - 1) < 0.02 && lh.diode === 0 && Math.abs(ll.diode - 8) < 0.02 && ll.igbt === 0);
});

// ---- model level, voltage source and a limiting resistor: no current incompatible with the circuit is imposed
const sim = {dt: 1e-6, tStop: 1e-4, decimation: 1};
const bridge = (type, vs, gate, style) => [C('V1', 'vdc', {p: 'a', n: '0'}, {V: vs}), C('R1', 'resistor', {p: 'a2', n: 'n1'}, {R: 10}), C('G', 'constant', {y: 'g'}, {value: gate}),
  C('Q', type, type === 'igbt' ? {c: 'n1', e: '0', g: 'g'} : {d: 'n1', s: '0', g: 'g'}, {Ron: RON, Roff: 1e9, Vf: VF, rf: RON, Vce0: 0, rce: RON, Eon: 0, Eoff: 0, Err: 0, Vref: 1, Iref: 1, ...(style ? {symbolStyle: style} : {})}),
  C('AM', 'ammeter', {p: 'a', n: 'a2', i: 'iq'}), C('VM', 'voltmeter', {p: 'n1', n: '0', v: 'vq'}), C('G0', 'ground', {p: '0'})];
const runCircuit = async (comps) => { const r = await runModel({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: comps}, simulation: sim}, {}, {loader}); return {i: r.signals.AM.at(-1), v: r.signals.VM.at(-1)}; };

test('with the antiparallel diode, -100 V through 10 Ω: the diode conducts for both gate states (Vce = -(Vf + Ron·|i|)); the MOSFET gate high uses the channel', async () => {
  for (const gate of [0, 1]) {
    const q = await runCircuit(bridge('igbt', -100, gate, 'with-diode'));
    assert.ok(Math.abs(q.i + (100 - VF) / (10 + RON)) < 1e-3, `igbt gate ${gate}: i ${q.i}`);
    assert.ok(Math.abs(q.v + (VF + RON * Math.abs(q.i))) < 1e-3, `igbt gate ${gate}: v ${q.v}`);
  }
  const m = await runCircuit(bridge('mosfet', -100, 1)), ml = await runCircuit(bridge('mosfet', -100, 0));
  assert.ok(Math.abs(m.v + RON * Math.abs(m.i)) < 1e-3 && Math.abs(m.i + 100 / (10 + RON)) < 1e-3, `mosfet gate high: ${JSON.stringify(m)}`);
  assert.ok(Math.abs(ml.v + (VF + RON * Math.abs(ml.i))) < 1e-3, `mosfet gate low: ${JSON.stringify(ml)}`);
});

test('without the antiparallel diode, -100 V through 10 Ω: no reverse current in either gate state; forward and gate high conducts; forward and gate low blocks', async () => {
  for (const gate of [0, 1]) {
    const q = await runCircuit(bridge('igbt', -100, gate, 'no-diode'));
    assert.ok(Math.abs(q.i) < 1e-6, `gate ${gate}: reverse current ${q.i}`);
    assert.ok(q.v < -99.9, `gate ${gate}: the whole voltage across the device ${q.v}`);
  }
  const on = await runCircuit(bridge('igbt', 100, 1, 'no-diode')), off = await runCircuit(bridge('igbt', 100, 0, 'no-diode'));
  assert.ok(Math.abs(on.i - 100 / (10 + RON)) < 0.01 && on.v < 0.2, `forward on: ${JSON.stringify(on)}`);
  assert.ok(Math.abs(off.i) < 1e-6 && off.v > 99.9, `forward off: ${JSON.stringify(off)}`);
});

// ---- switching leg: inductive load, dead time, continuity, energy balance, losses per device and per path
test('half bridge, inductive load, dead time: continuous load current, Tellegen energy balance, channel and diode losses integrated per device without double counting', (t) => {
  const Vd = 100, Vm = 40, L = 1e-3, R = 0.5, f = 20e3, T = 1 / f, dead = 1e-6, dt = 5e-8, steps = 100000;   // 5 ms = 100 periods
  const net = createNetwork({elements: [
    {id: 'Vd', kind: 'V', a: 'p', b: '0', input: 0}, {id: 'Vm', kind: 'V', a: 'o', b: '0', input: 1},
    {id: 'QH', kind: 'IGBTD', a: 'p', b: 'sw', ron: RON, roff: 1e9, vf: VF, reverseBlock: true}, {id: 'QL', kind: 'IGBTD', a: 'sw', b: '0', ron: RON, roff: 1e9, vf: VF, reverseBlock: true},
    {id: 'R1', kind: 'R', a: 'sw', b: 'm', value: R}, {id: 'L1', kind: 'L', a: 'm', b: 'o', value: L, i0: -2}]});
  for (const [id, el] of [['iVd', 'Vd'], ['iVm', 'Vm'], ['iR', 'R1']]) net.addProbe({id, type: 'i', element: el});
  net.addProbe({id: 'vVd', type: 'v', a: 'p', b: '0'}); net.addProbe({id: 'vVm', type: 'v', a: 'o', b: '0'}); net.addProbe({id: 'vR', type: 'v', a: 'sw', b: 'm'});
  const st = net.stepper(dt), x = net.x0(), y = new Float64Array(net.ny), o = (n) => net.outputIndex(n);
  const E = {ichPos: {QH: 0, QL: 0}, lossVce0: {QH: 0, QL: 0}, sources: 0, R: 0, QH: 0, QL: 0, ch: {QH: 0, QL: 0}, di: {QH: 0, QL: 0}, loss: {QH: 0, QL: 0}, lossRef: {QH: 0, QL: 0}};
  const prev = {i: x[0], P: null}; let maxJump = 0, iMin = Infinity, iMax = -Infinity, e0 = 0.5 * L * x[0] ** 2, overlap = 0;
  const pw = () => ({vd: y[o('vVd')] * y[o('iVd')], vm: y[o('vVm')] * y[o('iVm')], r: y[o('vR')] * y[o('iR')], h: y[o('QH.v')] * y[o('QH.i')], l: y[o('QL.v')] * y[o('QL.i')]});
  for (let k = 0; k < steps; k++) {
    const ph = (k * dt) % T, gH = ph < 0.5 * T - dead ? 1 : 0, gL = ph >= 0.5 * T && ph < T - dead ? 1 : 0;
    st.step(x, [Vd, Vm], [gH, gL], y);
    const p = pw();
    E.sources += (p.vd + p.vm) * dt; E.R += p.r * dt; E.QH += p.h * dt; E.QL += p.l * dt;
    for (const q of ['QH', 'QL']) {
      const i = y[o(`${q}.i`)], v = y[o(`${q}.v`)], ich = y[o(`${q}_ch.i`)], idi = i - ich, gate = q === 'QH' ? gH : gL;
      E.ch[q] += v * ich * dt; E.di[q] += v * idi * dt;
      const l = igbtConductionLoss(i, P, !!gate); E.loss[q] += (l.igbt + l.diode) * dt; { const l8 = igbtConductionLoss(i, {...P, Vce0: 0.8}, !!gate); E.lossVce0[q] += (l8.igbt + l8.diode) * dt; E.ichPos[q] += Math.max(0, i) * dt; } E.lossRef[q] += (Math.abs(ich) > 1e-9 ? ich * ich * RON : 0) * dt + (idi < -1e-9 ? -idi * (VF + RON * -idi) : 0) * dt;
      if (Math.abs(ich) > 1e-6 && idi < -1e-6) overlap++;
    }
    maxJump = Math.max(maxJump, Math.abs(x[0] - prev.i)); prev.i = x[0]; iMin = Math.min(iMin, x[0]); iMax = Math.max(iMax, x[0]);
  }
  assert.ok(iMin < 0 && iMax > 0, `the load current crosses zero: [${iMin}, ${iMax}]`);   // reverse conduction occurs in both devices
  assert.ok(maxJump < 1e-2, `continuous current: largest step ${maxJump} A`);
  assert.equal(overlap, 0, 'channel and diode never conduct against each other');
  // Tellegen: sum of v·i over all elements is 0; inductor power is dE/dt
  const dEL = 0.5 * L * x[0] ** 2 - e0, total = E.sources + E.R + E.QH + E.QL + dEL;
  // the residue is the first-order quadrature error of the rectangle rule at the switching edges (measured: 6.3e-4 J at dt 1e-7, 3.1e-4 at 5e-8, 1.4e-4 at 2e-8)
  t.diagnostic(`audit543 half bridge (dt ${dt} s, ${steps} steps): load current in [${iMin.toFixed(3)}, ${iMax.toFixed(3)}] A, largest step ${maxJump.toExponential(2)} A, energy residue ${total.toExponential(2)} J of ${(Math.abs(E.sources)).toFixed(4)} J supplied (${(100 * Math.abs(total) / Math.abs(E.sources)).toFixed(3)} %)`);
  assert.ok(Math.abs(total) < 1e-3 * (Math.abs(E.QH) + Math.abs(E.QL) + Math.abs(E.R) + Math.abs(dEL)), `energy balance residue ${total}`);
  // per path: the electrical dissipation of the channel is ∫ Ron ich², of the diode ∫ |i|(Vf + Ron|i|): no double counting between the two
  for (const q of ['QH', 'QL']) {
    assert.ok(Math.abs(E.ch[q] + E.di[q] - E[q]) <= 1e-9 * Math.abs(E[q]) + 1e-12, `${q}: channel + diode = device`);
    assert.ok(Math.abs(E.ch[q] + E.di[q] - E.lossRef[q]) < 2e-3 * E.lossRef[q], `${q}: electrical ${E.ch[q] + E.di[q]} vs path integral ${E.lossRef[q]}`);
    assert.ok(Math.abs(E.loss[q] - E.lossRef[q]) < 2e-3 * E.lossRef[q], `${q}: thermal-model conduction loss ${E.loss[q]} vs paths ${E.lossRef[q]}`);
    t.diagnostic(`audit543 half bridge ${q}: channel ${E.ch[q].toFixed(6)} J, diode ${E.di[q].toFixed(6)} J, device ${E[q].toFixed(6)} J, igbtConductionLoss integral ${E.loss[q].toFixed(6)} J, path reference ${E.lossRef[q].toFixed(6)} J`);
    assert.ok(E.ch[q] > 0 && E.di[q] > 0, `${q}: both paths conduct during the run`);
  }
  // the electrical model and the loss curves are distinct: raising Vce0 to 0.8 V in the loss curves adds exactly Vce0·∫i⁺ dt to each device's conduction loss, and the
  // electrical balance above (which does not use Vce0) is unchanged
  for (const q of ['QH', 'QL']) {
    const extra = E.lossVce0[q] - E.loss[q], expected = 0.8 * E.ichPos[q];
    assert.ok(E.ichPos[q] > 0 && Math.abs(extra - expected) <= 1e-9 * expected, `${q}: Vce0 adds ${extra} J, expected ${expected} J`);
  }
});

// ---- conduction and switching losses are separate terms of the same loss signal: no double counting
test('chopper on a resistor, 10 kHz, D = 0.5: mean loss = conduction + fsw (Eon + Eoff)(v/Vref)(i/Iref); the conduction part does not change when the switching energies are added', async (t) => {
  const fsw = 1e4, D = 0.5, R = 10, V = 100, Eon = 1e-3, Eoff = 1e-3, Vce0 = 1, rce = 0.05;
  const model = (E) => ({format: 'eevl-fastsim-model', version: 1, name: 'chopper', netlist: {components: [
    C('V1', 'vdc', {p: 'a', n: '0'}, {V}), C('R1', 'resistor', {p: 'a', n: 'c'}, {R}),
    C('CAR', 'carrier', {y: 'car'}, {f: fsw, min: 0, max: 1}), C('REF', 'constant', {y: 'ref'}, {value: D}), C('PWM', 'pwm', {m: 'ref', c: 'car', g: 'g', gn: 'gn'}, {}),
    C('Q', 'igbt', {c: 'c', e: '0', g: 'g', j: 'tj'}, {Ron: rce, Roff: 1e9, Vce0, rce, Vf: 0.7, rf: 0.02, Eon: E * Eon, Eoff: E * Eoff, Err: 0, Vref: V, Iref: 10, measureP: true, Rth_jc: 0.5, Cth_j: 1, Tj0: 25}),
    C('Amb', 'ambient', {p: 'tj'}, {T: 25}), C('G0', 'ground', {p: '0'})]}, simulation: {dt: 1e-7, tStop: 20 / fsw, decimation: 1, thermalDecimation: 1}});
  const mean = async (E) => { const P = (await runModel(model(E), {}, {loader})).signals['Q.Ploss']; let s = 0, c = 0; for (let k = P.length >> 1; k < P.length; k++) { s += P[k]; c++; } return s / c; };
  const cond = await mean(0), both = await mean(1);
  const i = V / (R + rce), condRef = D * i * (Vce0 + rce * i), swRef = fsw * (Eon + Eoff) * (V / V) * (i / 10);   // electrical channel resistance is Ron = rce here; Vce0 enters only the loss
  t.diagnostic(`audit543 chopper (dt 1e-7 s, 10 periods averaged): conduction ${cond.toFixed(5)} W vs ${condRef.toFixed(5)} W (${(100 * Math.abs(cond - condRef) / condRef).toFixed(3)} %); switching ${(both - cond).toFixed(5)} W vs ${swRef.toFixed(5)} W (${(100 * Math.abs(both - cond - swRef) / swRef).toFixed(3)} %)`);
  assert.ok(Math.abs(cond - condRef) < 5e-3 * condRef, `conduction ${cond} vs ${condRef}`);
  assert.ok(Math.abs((both - cond) - swRef) < 2e-3 * swRef, `switching ${both - cond} vs ${swRef}`);
});
