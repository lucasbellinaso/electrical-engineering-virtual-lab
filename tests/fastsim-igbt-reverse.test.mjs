// Reverse conduction of the conventional IGBT (docs/validation/fastsim-componentes.md, item 2): with the gate high the channel does not conduct
// reverse current, the antiparallel diode does in both gate states; the MOSFET keeps a channel that conducts both ways.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createNetwork } from '../assets/js/fastsim/network.js';
import { igbtConductionLoss } from '../assets/js/fastsim/devices.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { C, makeLoader } from './helpers/harness.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Current forced through the device: I < 0 flows emitter -> collector. Vf = 0.7 V, rf = Ron = 10 mΩ.
const device = (extra) => createNetwork({ elements: [
  { id: 'I1', kind: 'I', a: '0', b: 'c', input: 0 },
  { id: 'T1', kind: 'IGBTD', a: 'c', b: '0', ron: 1e-2, roff: 1e9, vf: 0.7, ...extra }] });
const at = (net, i, gate) => {
  const st = net.stepper(1e-6), x = net.x0(), y = new Float64Array(net.ny);
  for (let k = 0; k < 4; k++) st.step(x, [i], [gate], y);
  const o = (n) => y[net.outputIndex(n)];
  return { i: o('T1.i'), v: o('T1.v'), ich: net.outputIndex('T1_ch.i') >= 0 ? o('T1_ch.i') : undefined };
};

test('conventional IGBT, -10 A: Vce = -(Vf + rf·|i|) = -0.8 V in the diode, whatever the gate; the channel carries nothing', () => {
  for (const gate of [0, 1]) {
    const r = at(device({ reverseBlock: true }), -10, gate);
    assert.ok(Math.abs(r.v + 0.8) < 1e-3, `gate=${gate}: Vce ${r.v}`);
    assert.ok(Math.abs(r.i + 10) < 1e-6, `gate=${gate}: i ${r.i}`);
    assert.ok(Math.abs(r.ich) < 1e-6, `gate=${gate}: channel ${r.ich}`);
  }
});
test('conventional IGBT, forward: the channel carries the current with Ron; the MOSFET (no reverseBlock) still conducts reverse in the channel', () => {
  const f = at(device({ reverseBlock: true }), 10, 1);
  assert.ok(Math.abs(f.v - 0.1) < 1e-4 && Math.abs(f.ich - 10) < 1e-6, `${f.v} ${f.ich}`);
  const m = at(device({}), -10, 1);
  assert.ok(Math.abs(m.v + 0.1) < 1e-4 && Math.abs(m.i + 10) < 1e-6, `MOSFET: ${m.v} ${m.i}`);
  const mOff = at(device({}), -10, 0);
  assert.ok(Math.abs(mOff.v + 0.8) < 1e-3, `MOSFET gate off: ${mOff.v}`);
});
test('loss split: conventional IGBT, -10 A with the gate high is 8 W in the diode and none in the channel; the MOSFET keeps i²·rce in the channel', () => {
  const p = { Vce0: 0.7, rce: 0.01, Vf: 0.7, rf: 0.01 };
  for (const gate of [false, true]) {
    const l = igbtConductionLoss(-10, p, gate);
    assert.ok(Math.abs(l.diode - 8) < 1e-12 && l.igbt === 0, `gate=${gate}: ${JSON.stringify(l)}`);
  }
  const mos = igbtConductionLoss(-10, { Vce0: 0, rce: 0.01, Vf: 0.7, rf: 0.01, mos: true }, true);
  assert.ok(Math.abs(mos.igbt - 1) < 1e-12 && mos.diode === 0);
});

test('half bridge with inductive load and dead time: the high diode clamps the node at Vdc + Vf + Ron·|i| with the gate low or high, and the load current is continuous', () => {
  // Vdc = 100 V; load L = 1 mH from the midpoint to a 50 V source with i0 = -5 A (the current flows into the midpoint: it reverses in the high device).
  const mk = () => createNetwork({ elements: [
    { id: 'Vd', kind: 'V', a: 'p', b: '0', input: 0 }, { id: 'Vm', kind: 'V', a: 'o', b: '0', input: 1 },
    { id: 'QH', kind: 'IGBTD', a: 'p', b: 'sw', ron: 1e-2, roff: 1e9, vf: 0.7, reverseBlock: true },
    { id: 'QL', kind: 'IGBTD', a: 'sw', b: '0', ron: 1e-2, roff: 1e9, vf: 0.7, reverseBlock: true },
    { id: 'L1', kind: 'L', a: 'sw', b: 'o', value: 1e-3, i0: -5 }] });
  const run = (gates) => {
    const net = mk(), st = net.stepper(1e-7), x = net.x0(), y = new Float64Array(net.ny), v = [];
    const iv = net.outputIndex('QH.v'), ii = net.outputIndex('QH.i'), il = [];
    for (let k = 0; k < gates.length; k++) { st.step(x, [100, 50], gates[k], y); v.push(y[iv]); il.push(x[0]); if (k === 0) assert.ok(Math.abs(y[ii] + 5) < 0.05, `QH.i ${y[ii]}`); }
    return { v, il };
  };
  const off = run(Array(20).fill([0, 0])), on = run(Array(20).fill([1, 0]));
  for (let k = 1; k < 20; k++) {
    assert.ok(Math.abs(off.v[k] - on.v[k]) < 1e-6, `Vce(QH) step ${k}: gate low ${off.v[k]} vs gate high ${on.v[k]}`);
    assert.ok(Math.abs(off.il[k] - on.il[k]) < 1e-9, `iL step ${k}`);
    assert.ok(Math.abs(off.il[k] - off.il[k - 1]) < 0.5, 'continuous current');
  }
  assert.ok(Math.abs(on.v[10] + 0.7 + 0.05) < 2e-3, `Vce ${on.v[10]}`);   // QH sits at Vce = -(Vf + Ron·5)
});

// ---- temperature dependence (tvar): the electrical Ron of the one-way channel follows the junction like the diode's; the channel Vf stays 0
const dir = mkdtempSync(join(tmpdir(), 'eevl-igbt-rev-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const thermal = (extra = {}) => device({ reverseBlock: true, tvar: true, ...extra });
const vceAt = (net, st, x, y, i, gate) => { for (let k = 0; k < 3; k++) st.step(x, [i], [gate], y); return y[net.outputIndex('T1.v')]; };
const setup = (extra) => { const net = thermal(extra), st = net.stepper(1e-6), x = net.x0(), y = new Float64Array(net.ny); return { net, st, x, y }; };

test('thermal Ron, +10 A, gate high: Vce = I·Ron·(1 + 0.01·rBin) with the channel, back to the start value after A -> B -> A', () => {
  const { net, st, x, y } = setup();
  const v = (g) => vceAt(net, st, x, y, 10, g);
  assert.ok(Math.abs(v(1) - 0.10) < 1e-9);
  assert.equal(st.setDeviceBins('T1', 20, 0), true);   assert.ok(Math.abs(v(1) - 0.12) < 1e-9, `hot ${v(1)}`);
  assert.equal(st.setDeviceBins('T1', -20, 0), true);  assert.ok(Math.abs(v(1) - 0.08) < 1e-9, `cold ${v(1)}`);
  const before = st.stats().topologies;   // bin 0 (channel still off, then on), +20 and -20
  assert.equal(st.setDeviceBins('T1', 0, 0), true);    assert.ok(Math.abs(v(1) - 0.10) < 1e-9, `back ${v(1)}`);
  assert.equal(before, 4); assert.equal(st.stats().topologies, 4, 'bin 0 with the channel on comes back from the cache: no new topology');
  assert.ok(Math.abs(net.outputIndex('T1_ch.i') >= 0 ? y[net.outputIndex('T1_ch.i')] - 10 : NaN) < 1e-6, 'the channel carries the current');
});
test('thermal Ron and Vf, -10 A: only the diode conducts (gate high or low); Vf of the channel stays 0 and does not move with vBin', () => {
  for (const gate of [0, 1]) {
    const { net, st, x, y } = setup();
    const v = () => vceAt(net, st, x, y, -10, gate);
    assert.ok(Math.abs(v() + 0.80) < 1e-6, `gate ${gate} nominal ${v()}`);
    st.setDeviceBins('T1', 20, 0);  assert.ok(Math.abs(v() + 0.82) < 1e-6, `gate ${gate} Ron +20 % ${v()}`);                  // 0.7 + 10·0.012
    st.setDeviceBins('T1', 20, 10); assert.ok(Math.abs(v() + (0.7 * 1.1 + 0.12)) < 1e-6, `gate ${gate} Ron +20 %, Vf +10 % ${v()}`);
    st.setDeviceBins('T1', 0, 0);   assert.ok(Math.abs(v() + 0.80) < 1e-6, `gate ${gate} back ${v()}`);
    assert.ok(Math.abs(y[net.outputIndex('T1_ch.i')]) < 1e-6, 'the channel carries nothing in reverse');
  }
  // forward, gate high: a vBin only moves the diode, never the channel
  const { net, st, x, y } = setup();
  st.setDeviceBins('T1', 0, 30); assert.ok(Math.abs(vceAt(net, st, x, y, 10, 1) - 0.10) < 1e-9);
});
test('thermal bins: the MOSFET (no reverseBlock) keeps its bidirectional channel and follows Ron; there is no hidden channel element', () => {
  const net = device({ tvar: true }), st = net.stepper(1e-6), x = net.x0(), y = new Float64Array(net.ny);
  assert.equal(net.outputIndex('T1_ch.i'), -1);
  st.setDeviceBins('T1', 20, 10);
  assert.ok(Math.abs(vceAt(net, st, x, y, -10, 1) + 0.12) < 1e-9);          // gate high: channel only, Vf irrelevant
  assert.ok(Math.abs(vceAt(net, st, x, y, -10, 0) + (0.77 + 0.12)) < 1e-6);  // gate low: body diode
});
test('half bridge with the junction hot: the diode clamp follows the thermal Ron and Vf in both gate states', () => {
  const mk = () => createNetwork({ elements: [
    { id: 'Vd', kind: 'V', a: 'p', b: '0', input: 0 }, { id: 'Vm', kind: 'V', a: 'o', b: '0', input: 1 },
    { id: 'QH', kind: 'IGBTD', a: 'p', b: 'sw', ron: 1e-2, roff: 1e9, vf: 0.7, reverseBlock: true, tvar: true },
    { id: 'QL', kind: 'IGBTD', a: 'sw', b: '0', ron: 1e-2, roff: 1e9, vf: 0.7, reverseBlock: true, tvar: true },
    { id: 'L1', kind: 'L', a: 'sw', b: 'o', value: 1e-3, i0: -5 }] });
  const out = [];
  for (const gate of [0, 1]) {
    const net = mk(), st = net.stepper(1e-7), x = net.x0(), y = new Float64Array(net.ny);
    st.setDeviceBins('QH', 30, 10);
    for (let k = 0; k < 10; k++) st.step(x, [100, 50], [gate, 0], y);
    out.push({ v: y[net.outputIndex('QH.v')], i: y[net.outputIndex('QH.i')] });
    const expected = -(0.7 * 1.1 + 0.01 * 1.3 * Math.abs(out.at(-1).i));
    assert.ok(Math.abs(out.at(-1).v - expected) < 1e-6, `gate ${gate}: ${out.at(-1).v} vs ${expected}`);
  }
  assert.ok(Math.abs(out[0].v - out[1].v) < 1e-9 && Math.abs(out[0].i - out[1].i) < 1e-9);
});

const model = (components, simulation) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop: 0.4, dt: 1e-4, decimation: 10, thermalDecimation: 10, ...simulation } });
const igbtModel = (I, th, { type = 'igbt' } = {}) => model([
  C('I1', 'idc', { p: '0', n: 'n1' }, { I }), C('G', 'constant', { y: 'g' }, { value: 1 }),
  C('Q', type, type === 'igbt' ? { c: 'n1', e: '0', g: 'g', j: 'tj' } : { d: 'n1', s: '0', g: 'g', j: 'tj' },
    { Ron: 0.05, Roff: 1e7, Vce0: 1, rce: 0.01, Vf: 0.7, rf: 0.005, Eon: 0, Eoff: 0, Err: 0, Vref: 1, Iref: 1, measureP: true, measureTj: true, Rth_jc: 1, Cth_j: 0.02, Tj0: 25, ...th }),
  C('Amb', 'ambient', { p: 'tj' }, { T: 25 }), C('VM', 'voltmeter', { p: 'n1', n: '0', v: 'v' }), C('P', 'probe', { u: 'v' }, { name: 'v' }), C('G0', 'ground', { p: '0' })]);
const last = (a) => a[a.length - 1];

test('integrated electrothermal run, +20 A forward: voltage follows the electrical Ron(Tj), losses follow Vce0/rce, Tj reaches the analytic fixed point', async () => {
  // P = I (Vce0 + rce (1 + a ΔT) I), ΔT = Rth P  =>  ΔT = 24 + 0.04 ΔT  =>  ΔT = 25 K (Tj = 50 °C); Vce = I Ron (1 + a ΔT) = 1.25 V (Ron = 50 mΩ != rce)
  const r = await runModel(igbtModel(20, { alphaR: 0.01, Tref: 25 }), {}, { loader });
  const Tj = last(r.signals['Q.Tj']), P = last(r.signals['Q.Ploss']), v = last(r.signals.v);
  assert.ok(Math.abs(Tj - 50) < 1, `Tj ${Tj}`);
  assert.ok(Math.abs(v - 20 * 0.05 * (1 + 0.01 * (Tj - 25))) < 0.012 * 1.25, `Vce ${v} at Tj ${Tj}`);
  assert.ok(Math.abs(P - 20 * (1 + 0.01 * (1 + 0.01 * (Tj - 25)) * 20)) / P < 0.02, `P ${P}`);
  const cold = await runModel(igbtModel(20, {}), {}, { loader });
  assert.ok(Math.abs(last(cold.signals.v) - 1.0) < 1e-6 && last(r.signals.v) > 1.15, 'with alphaR = 0 the voltage stays at I·Ron');
});
test('integrated electrothermal run, -20 A with the gate high: the diode carries it, Vce = -(Vf(Tj) + Ron(Tj)·|i|) and the losses are the diode\'s', async () => {
  const th = { alphaR: 0.01, kVf: -0.002, Tref: 25 };
  const r = await runModel(igbtModel(-20, th), {}, { loader });
  const Tj = last(r.signals['Q.Tj']), v = last(r.signals.v), dT = Tj - 25;
  assert.ok(Tj > 26, `Tj ${Tj}`);
  const expected = -((0.7 + th.kVf * dT) + 0.05 * (1 + 0.01 * dT) * 20);
  assert.ok(Math.abs(v - expected) < 0.02, `Vce ${v} vs ${expected} (Tj ${Tj})`);
  const P = last(r.signals['Q.Ploss']), pd = 20 * ((0.7 + th.kVf * dT) + 0.005 * (1 + 0.01 * dT) * 20);
  assert.ok(Math.abs(P - pd) / pd < 0.03, `P ${P} vs diode ${pd}`);
});
test('integrated electrothermal run, MOSFET as control: -20 A with the gate high conducts in the channel with the thermal Ron', async () => {
  const r = await runModel(igbtModel(-20, { alphaR: 0.01, Tref: 25 }, { type: 'mosfet' }), {}, { loader });
  const Tj = last(r.signals['Q.Tj']), v = last(r.signals.v);
  assert.ok(Math.abs(v + 20 * 0.05 * (1 + 0.01 * (Tj - 25))) < 0.012 * 1.25, `Vds ${v} at Tj ${Tj}`);
});

// ---- convergence: the one-way channel is one more state (diode-like) per IGBT; no cycle, no residual, in every localisation mode of the diodes
test('switching half bridge with dead time and inductive load: converges in every diode mode and the modes agree', () => {
  const Vd = 100, f = 20e3, T = 1 / f, dead = 1e-6, duty = 0.5, dt = 1e-7;
  const mk = () => createNetwork({ elements: [
    { id: 'Vd', kind: 'V', a: 'p', b: '0', input: 0 },
    { id: 'QH', kind: 'IGBTD', a: 'p', b: 'sw', ron: 1e-2, roff: 1e9, vf: 0.7, reverseBlock: true },
    { id: 'QL', kind: 'IGBTD', a: 'sw', b: '0', ron: 1e-2, roff: 1e9, vf: 0.7, reverseBlock: true },
    { id: 'R1', kind: 'R', a: 'sw', b: 'm', value: 0.5 }, { id: 'L1', kind: 'L', a: 'm', b: 'o', value: 1e-3, i0: 0 }, { id: 'Vm', kind: 'V', a: 'o', b: '0', input: 1 }] });
  const finals = [];
  for (const opts of [{}, { locateDiodes: true }, { locateDiodes: true, preciseDiodes: true }]) {
    const net = mk(), st = net.stepper(dt, opts), x = net.x0(), y = new Float64Array(net.ny);
    let minI = Infinity, maxI = -Infinity;
    for (let k = 0; k < 100000; k++) {                       // 10 ms = 200 periods
      const ph = (k * dt) % T, gH = ph < duty * T - dead ? 1 : 0, gL = ph >= duty * T && ph < T - dead ? 1 : 0;
      st.step(x, [Vd, 20], [gH, gL], y);                     // a 20 V load source: the current crosses zero in every period (ripple above the mean)
      minI = Math.min(minI, x[0]); maxI = Math.max(maxI, x[0]);
    }
    assert.ok(Number.isFinite(x[0]) && maxI > 0.5 && minI < maxI, `iL range [${minI}, ${maxI}]`);
    finals.push({ mean: (maxI + minI) / 2, minI, maxI });
  }
  for (const r of finals.slice(1)) assert.ok(Math.abs(r.maxI - finals[0].maxI) < 0.02 * Math.abs(finals[0].maxI) + 0.02 && Math.abs(r.minI - finals[0].minI) < 0.02 * Math.abs(finals[0].maxI) + 0.02, JSON.stringify(finals));
});
test('current swept through zero in small steps with the gate high and low: no exception, the channel and the diode are never both carrying current', () => {
  for (const gate of [0, 1]) {
    const net = device({ reverseBlock: true }), st = net.stepper(1e-6), x = net.x0(), y = new Float64Array(net.ny);
    const ich = net.outputIndex('T1_ch.i'), it = net.outputIndex('T1.i');
    for (let n = -60; n <= 60; n++) {
      const i = n * 0.05; st.step(x, [i], [gate], y); st.step(x, [i], [gate], y);
      const idi = y[it] - y[ich];
      assert.ok(!(y[ich] > 1e-6 && idi < -1e-6), `i=${i} gate ${gate}: channel ${y[ich]} and diode ${idi}`);
      assert.ok(Math.abs(y[it] - i) < 1e-3, `i=${i}: ${y[it]}`);
    }
  }
});
