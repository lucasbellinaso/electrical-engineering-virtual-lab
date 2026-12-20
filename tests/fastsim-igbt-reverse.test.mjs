// Reverse conduction of the conventional IGBT (docs/validation/fastsim-componentes.md, item 2): with the gate high the channel does not conduct
// reverse current, the antiparallel diode does in both gate states; the MOSFET keeps a channel that conducts both ways.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createNetwork } from '../assets/js/fastsim/network.js';
import { igbtConductionLoss } from '../assets/js/fastsim/devices.js';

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
