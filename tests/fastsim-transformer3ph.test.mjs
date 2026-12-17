import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {runModel} from '../assets/js/fastsim/runner.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fs3t-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));

const secondary = (conn1, conn2) => runModel({
  format: 'eevl-fastsim-model', version: 1,
  netlist: {components: [
    C('V', 'vsine3p', {a: 'A', an: '0', b: 'B', bn: '0', c: 'C', cn: '0'}, {Vpk: '100', f: '50'}),
    C('T', 'transformer3ph', {A: 'A', B: 'B', C: 'C', a: 'a', b: 'b', c: 'c', ...(conn1 === 'Y' ? {N: '0'} : {}), ...(conn2 === 'Y' ? {n: '0'} : {})}, {conn1, conn2, n1: '2', n2: '1'}),
    ...['a', 'b', 'c'].map((n) => C('R' + n, 'resistor', {p: n, n: '0'}, {R: '1000'})),
    ...['a', 'b', 'c'].map((n) => C('VM' + n, 'voltmeter', {p: n, v: 's' + n}, {grounded: '1'})),
    ...['a', 'b', 'c'].map((n) => C('P' + n, 'probe', {u: 's' + n}, {name: 'u' + n})),
  ]},
  simulation: {tStop: 0.02, dt: 1e-5, decimation: 1},
}, {}, {loader});
const peak = (y) => y.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const phase = (res, name) => { const w = 2 * Math.PI * 50; let s = 0, c = 0; res.t.forEach((t, k) => { if (k) { s += res.signals[name][k] * Math.sin(w * t); c += res.signals[name][k] * Math.cos(w * t); } }); return Math.atan2(c, s) * 180 / Math.PI; };
const near = (a, b, tol, m) => assert.ok(Math.abs(a - b) < tol, `${m}: ${a} != ${b}`);

test('Y-Y halves the phase voltage with no phase shift', async () => {
  const res = await secondary('Y', 'Y');
  for (const n of ['ua', 'ub', 'uc']) near(peak(res.signals[n]), 50, 0.5, n);
  near(phase(res, 'ua'), 0, 0.5, 'phase a');
  near(phase(res, 'ub'), -120, 0.5, 'phase b');
});

test('delta primary, star secondary: sqrt(3) larger and shifted by 30 degrees', async () => {
  const res = await secondary('D', 'Y');
  near(peak(res.signals.ua), 50 * Math.sqrt(3), 1, 'peak');
  near(phase(res, 'ua'), 30, 0.5, 'phase a');
});

test('star side with the neutral pin (N / n) left open: floating neutral, same result as a grounded one with balanced loads', async () => {
  const open = (conn1, conn2) => runModel({
    format: 'eevl-fastsim-model', version: 1,
    netlist: {components: [
      C('V', 'vsine3p', {a: 'A', an: '0', b: 'B', bn: '0', c: 'C', cn: '0'}, {Vpk: '100', f: '50'}),
      C('T', 'transformer3ph', {A: 'A', B: 'B', C: 'C', a: 'a', b: 'b', c: 'c'}, {conn1, conn2, n1: '2', n2: '1'}),
      ...['a', 'b', 'c'].map((n) => C('R' + n, 'resistor', {p: n, n: '0'}, {R: '1000'})),
      ...['a', 'b', 'c'].map((n) => C('VM' + n, 'voltmeter', {p: n, v: 's' + n}, {grounded: '1'})),
      ...['a', 'b', 'c'].map((n) => C('P' + n, 'probe', {u: 's' + n}, {name: 'u' + n})),
    ]},
    simulation: {tStop: 0.02, dt: 1e-5, decimation: 1},
  }, {}, {loader});
  const yy = await open('Y', 'Y'), yd = await open('Y', 'D');
  for (const n of ['ua', 'ub', 'uc']) { near(peak(yy.signals[n]), 50, 0.5, 'Y-Y ' + n); near(peak(yd.signals[n]), 50 / Math.sqrt(3), 0.5, 'Y-D ' + n); }
});

// ---- shared core: coupling of the three legs through the zero-sequence magnetizing inductance lm0 ----
const W50 = 2 * Math.PI * 50;
const pp2 = (y) => (Math.max(...y) - Math.min(...y)) / 2;
/** Primary Y (neutral grounded) with the three phases tied to ONE source (zero-sequence excitation), secondary open (huge loads): amplitude of the source current. */
const zeroSeq = async (params) => {
  const res = await runModel({
    format: 'eevl-fastsim-model', version: 1,
    netlist: {components: [
      C('V', 'vsine', {p: 'x', n: '0'}, {Vpk: '100', f: '50'}),
      C('AM', 'ammeter', {p: 'x', n: 'A', i: 'im'}, {output: '1'}),
      C('T', 'transformer3ph', {A: 'A', B: 'A', C: 'A', N: '0', a: 'a', b: 'b', c: 'c'}, {conn1: 'Y', conn2: 'Y', n1: '1', n2: '1', ...params}),
      ...['a', 'b', 'c'].map((n) => C('R' + n, 'resistor', {p: n, n: '0'}, {R: '1e9'})),
      C('P', 'probe', {u: 'im'}, {name: 'i'}),
    ]},
    simulation: {tStop: 0.06, dt: 1e-5, decimation: 1},
  }, {}, {loader});
  const k = Math.floor(res.signals.i.length / 3);   // skip the first cycle(s): the start offset of an inductive current
  return pp2(res.signals.i.slice(k));
};
test('lm0 couples the legs: zero-sequence magnetizing current is 3 V / (w lm0); lm0 = 0 or lm0 = lm keep the independent legs', async () => {
  const bank = await zeroSeq({}), off = await zeroSeq({lm0: '0'}), same = await zeroSeq({lm0: '0.1'}), shared = await zeroSeq({lm0: '0.02'}), big = await zeroSeq({lm0: '1'});
  near(bank, 3 * 100 / (W50 * 0.1), 0.15, 'independent legs: 3 V / (w lm)');
  near(off, bank, 1e-9, 'lm0 = 0 is the default'); near(same, bank, 1e-6, 'lm0 = lm gives no mutual');
  near(shared, 3 * 100 / (W50 * 0.02), 0.5, 'three-limb core: 3 V / (w lm0)');
  near(big, 3 * 100 / (W50 * 1), 0.05, 'lm0 > lm');
});
test('lm0 leaves the positive sequence unchanged (balanced Y-Y, both ideal and with leakage)', async () => {
  const run = (extra) => runModel({
    format: 'eevl-fastsim-model', version: 1,
    netlist: {components: [
      C('V', 'vsine3p', {a: 'A', an: '0', b: 'B', bn: '0', c: 'C', cn: '0'}, {Vpk: '100', f: '50'}),
      C('T', 'transformer3ph', {A: 'A', B: 'B', C: 'C', N: '0', a: 'a', b: 'b', c: 'c', n: '0'}, {conn1: 'Y', conn2: 'Y', n1: '2', n2: '1', ...extra}),
      ...['a', 'b', 'c'].map((n) => C('R' + n, 'resistor', {p: n, n: '0'}, {R: '1000'})),
      ...['a', 'b', 'c'].map((n) => C('VM' + n, 'voltmeter', {p: n, v: 's' + n}, {grounded: '1'})),
      ...['a', 'b', 'c'].map((n) => C('P' + n, 'probe', {u: 's' + n}, {name: 'u' + n})),
    ]},
    simulation: {tStop: 0.02, dt: 1e-5, decimation: 1},
  }, {}, {loader});
  for (const extra of [{}, {ll1: '1e-3', ll2: '2.5e-4'}]) {
    const a = await run(extra), b = await run({...extra, lm0: '0.01'});
    for (const n of ['ua', 'ub', 'uc']) near(peak(b.signals[n]), peak(a.signals[n]), 0.05, `${n} ${JSON.stringify(extra)}`);
  }
});
test('lm0 with the leakage form: the zero-sequence current also follows lm0', async () => {
  const bank = await zeroSeq({ll1: '1e-4', ll2: '1e-4'}), shared = await zeroSeq({ll1: '1e-4', ll2: '1e-4', lm0: '0.02'});
  assert.ok(shared > 3.5 * bank && shared < 5.5 * bank, `${shared} vs ${bank}`);   // lm / lm0 = 5 (the leakage and the loads are small)
});
test('lm0 must be positive with lm > 0; Δ-Δ ideal without series impedance explains the indeterminate circulating current', async () => {
  await assert.rejects(() => zeroSeq({lm0: '-1'}), /lm0/);
  await assert.rejects(() => zeroSeq({lm0: '0.02', lm: '0'}), /lm0/);
  await assert.rejects(() => secondary('D', 'D'), /triângulo-triângulo/);
});

// ---- three windings per leg (P, S, T): pins t1 t2 t3 tn, each leg a three-winding transformer ----
const three = (conn1, conn2, conn3, extra = {}, open = {}) => runModel({
  format: 'eevl-fastsim-model', version: 1,
  netlist: {components: [
    C('V', 'vsine3p', {a: 'A', an: '0', b: 'B', bn: '0', c: 'C', cn: '0'}, {Vpk: '100', f: '50'}),
    C('T', 'transformer3ph', {A: 'A', B: 'B', C: 'C', a: 'a', b: 'b', c: 'c', t1: 'x', t2: 'y', t3: 'z', ...(conn1 === 'Y' && !open.N ? {N: '0'} : {}), ...(conn2 === 'Y' ? {n: '0'} : {}), ...(conn3 === 'Y' ? {tn: '0'} : {})},
      {windings: '3', conn1, conn2, conn3, n1: '2', n2: '1', n3: '1', ...extra}),
    ...['a', 'b', 'c', 'x', 'y', 'z'].map((n) => C('R' + n, 'resistor', {p: n, n: '0'}, {R: '1000'})),
    ...['a', 'x'].map((n) => C('VM' + n, 'voltmeter', {p: n, v: 's' + n}, {grounded: '1'})),
    ...['a', 'x'].map((n) => C('P' + n, 'probe', {u: 's' + n}, {name: 'u' + n})),
  ]},
  simulation: {tStop: 0.02, dt: 1e-5, decimation: 1},
}, {}, {loader});
test('three windings: Y-Y-Y gives 1:2 on both secondaries; a delta tertiary gives its winding voltage over sqrt(3) to ground', async () => {
  const yyy = await three('Y', 'Y', 'Y');
  near(peak(yyy.signals.ua), 50, 0.5, 'S'); near(peak(yyy.signals.ux), 50, 0.5, 'T');
  const yyd = await three('Y', 'Y', 'D', {}, {N: true});   // a delta winding needs the zero sequence of the others to be fixed: here the primary neutral is left open
  near(peak(yyd.signals.ua), 50, 0.5, 'S (Y)'); near(peak(yyd.signals.ux), 50 / Math.sqrt(3), 0.5, 'T (delta)');
  const dyy = await three('D', 'Y', 'Y');
  near(peak(dyy.signals.ua), 50 * Math.sqrt(3), 1, 'S from a delta primary');
});
test('three windings: two delta sides with ideal windings and no resistance are refused; a resistance fixes it; the shared core (lm0) works too', async () => {
  await assert.rejects(() => three('Y', 'D', 'D'), /triângulo/);
  const ok = await three('Y', 'D', 'D', {r2: '1'}, {N: true});
  assert.ok(peak(ok.signals.ux) > 10);
  const shared = await three('Y', 'Y', 'Y', {lm0: '0.02'});
  near(peak(shared.signals.ua), 50, 0.5, 'positive sequence unchanged by lm0');
});

// ---- leakage on a Y with an open neutral: the network used to be declared singular (1 TΩ shunt below the solver's pivot tolerance) ----
const dio = (id, a, k) => C(id, 'diode', {a, k}, {level: 'basic', Ron: '10e-3', Roff: '1e7', Vf: '0.7'});
const rectifier = (extra) => runModel({
  format: 'eevl-fastsim-model', version: 1,
  netlist: {components: [
    C('V', 'vsine3p', {a: 'A', an: '0', b: 'B', bn: '0', c: 'C', cn: '0'}, {Vpk: '311', f: '60'}),
    C('T', 'transformer3ph', {A: 'A', B: 'B', C: 'C', N: '0', a: 'a', b: 'b', c: 'c'}, {conn1: 'Y', conn2: 'Y', n1: '2', n2: '1', ...extra}),
    dio('D1', 'a', 'p'), dio('D3', 'b', 'p'), dio('D5', 'c', 'p'), dio('D2', 'm', 'a'), dio('D4', 'm', 'b'), dio('D6', 'm', 'c'),
    C('C1', 'capacitor', {p: 'p', n: 'm'}, {C: '1e-3', v0: '0'}), C('R1', 'resistor', {p: 'p', n: 'm'}, {R: '10'}),
    C('VM', 'voltmeter', {p: 'p', n: 'm', v: 'vo'}, {}), C('PP', 'probe', {u: 'vo'}, {name: 'vo'}), C('G', 'ground', {p: 'm'}, {}),
  ]},
  simulation: {tStop: 0.05, dt: 1e-6, decimation: 10},
}, {}, {loader});
test('leakage on a Y secondary with an open neutral and a diode bridge runs (no singular network)', async () => {
  for (const extra of [{ll2: '1e-4'}, {ll1: '1e-4', ll2: '1e-4'}]) {
    const v = (await rectifier(extra)).signals.vo, last = v[v.length - 1];
    assert.ok(last > 0.8 * 267 && last < 1.2 * 267, `Vo final ${last} should sit near the line peak of 267 V (${JSON.stringify(extra)})`);
  }
});

// ---- the 12-pulse rectifier example: runs, has the expected DC level, and survives the text round trip (the t1 t2 t3 pins of the third winding) ----
import {readFileSync} from 'node:fs';
import {printModelText, parseModelText} from '../assets/js/fastsim/text-model.js';
const twelvePulse = () => JSON.parse(readFileSync(new URL('../experiments/fast-sim/examples/rectifier-12-pulse.json', import.meta.url), 'utf8'));
test('12-pulse rectifier example: two series bridges (Y with n2 = 1/sqrt(3), delta) give 2 x 1.35 x line voltage', async () => {
  const m = twelvePulse();
  m.simulation.tStop = 0.08;
  const r = await runModel(m, {}, {loader});
  const v = r.signals.VM1, tail = v.slice(Math.floor(v.length * 0.6));
  const mean = tail.reduce((s, x) => s + x, 0) / tail.length, expected = 2 * 3 * 311 * Math.sqrt(3) / Math.PI;   // two bridges in series, each 3 Vpk_line / pi, minus the diode drops
  near(mean, expected, expected * 0.04, 'mean output voltage');
  assert.ok(Math.max(...tail) - Math.min(...tail) < 0.05 * expected, 'twelve-pulse ripple is small');
});
test('12-pulse rectifier example: the text form keeps the three-winding pins (parse after print has no errors)', () => {
  const parsed = parseModelText(printModelText(twelvePulse()));
  assert.deepEqual(parsed.errors ?? [], []);
  assert.ok(parsed.model);
});

test('12-pulse SCR: digital PI tracks both ramps, limits firing angle and resets on restart', async () => {
  const m = JSON.parse(readFileSync(new URL('../experiments/fast-sim/examples/rectifier-12-pulse-scr.json', import.meta.url), 'utf8'));
  const parsed = parseModelText(printModelText(m));
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.model.netlist.components.find(c => c.id === 'Vref').params.y, '[Vmin Vmin Vmax Vmax Vmin Vmin]');
  const r = await runModel(m, {}, {loader});
  const {VM1, Vcmd, alphaDeg} = r.signals;
  assert.equal(r.figures.length, 1);
  assert.ok(Math.max(...VM1.slice(0, 2500)) < 440, "initial overshoot below 10%");
  assert.ok(alphaDeg.length >= 3000 && alphaDeg.every(a => a >= 10 && a <= 80));
  assert.ok(alphaDeg[450] > alphaDeg[1950] && alphaDeg[2950] > alphaDeg[1950]);
  const mean = (v, a, b) => {
    const values = v.filter((_, i) => r.t[i] >= a && r.t[i] < b);
    return values.reduce((s, x) => s + x, 0) / values.length;
  };
  for (const [end, target] of [[0.05, 400], [0.2, 800], [0.3, 400]]) {
    near(mean(Vcmd, end - 0.01, end), target, 1e-6, 'reference plateau');
    near(mean(VM1, end - 0.01, end), target, 5, 'last 10 ms mean (V)');
  }
  const squared = VM1.map((v, i) => (v - Vcmd[i]) ** 2);
  assert.ok(Math.sqrt(mean(squared, 0.05, 0.15)) < 10);
  assert.ok(Math.sqrt(mean(squared, 0.20, 0.25)) < 15);
  m.simulation.tStop = 0.01;
  const again = await runModel(m, {}, {loader});
  assert.deepEqual(again.signals.alphaDeg, alphaDeg.slice(0, again.signals.alphaDeg.length));
});
