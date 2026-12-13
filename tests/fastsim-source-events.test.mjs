import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { createNetwork } from '../assets/js/fastsim/network.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fssource-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
test.after(() => rmSync(dir, { recursive: true, force: true }));
const C = (id, type, ports, params = {}) => ({ id, type, ports, params });
const model = (components, switchingEvents = true) => ({
  format: 'eevl-fastsim-model', version: 1, name: 'source-event test', netlist: { components },
  simulation: { tStop: 40e-6, dt: 10e-6, decimation: 1, switchingEvents },
});
const rl = (source) => [
  source,
  C('R', 'resistor', { p: 'a', n: 'b' }, { R: 1 }),
  C('L', 'inductor', { p: 'b', n: 'c' }, { L: 1e-3 }),
  C('AM', 'ammeter', { p: 'c', n: '0', i: 'i' }),
  C('P', 'probe', { u: 'i' }, { name: 'i' }),
];
const sineCurrent = (t, start) => {
  const R = 1, L = 1e-3, w = 2 * Math.PI * 50;
  // For phase 90°, v = 10 cos(w·(t-start)); integrate L di/dt + Ri = v.
  const a = R / L, h = t - start;
  return 10 / L * (a * Math.cos(w * h) + w * Math.sin(w * h) - a * Math.exp(-a * h)) / (a * a + w * w);
};

test('vsine onset between grid points splits the electrical step at its exact start', async () => {
  const start = 7e-6, dt = 10e-6;
  const r = await runModel(model(rl(C('V', 'vsine', { p: 'a', n: '0' }, {
    Vpk: 10, f: 50, phase: 90, offset: 0, startTime: start, beforeStart: 'offset',
  }))), {}, { loader });
  assert.equal(r.stats.switchingEvents, true);
  assert.deepEqual(Array.from(r.t), [0, dt, 2 * dt, 3 * dt, 4 * dt]);
  const expected = sineCurrent(dt, start);
  assert.ok(Math.abs(r.signals.i[1] - expected) < 2e-8, `${r.signals.i[1]} vs ${expected}`);
  assert.ok(Math.abs(r.signals.i[1] - 0.02995504) < 1e-7);
  assert.equal(r.stats.sourceEvents, 1);
});

test('vcontrolled step edge is honored through gain without shifting the recorded clock', async () => {
  const start = 7e-6, dt = 10e-6;
  const r = await runModel(model([
    C('S', 'step', { y: 'u' }, { before: 0, after: 5, t0: start }),
    C('G', 'gain', { u: 'u', y: 'cmd' }, { K: 2 }),
    ...rl(C('V', 'vcontrolled', { p: 'a', n: '0', u: 'cmd' }, { gain: 1 })),
  ]), {}, { loader });
  const expected = 10 * (1 - Math.exp(-(dt - start) / 1e-3));
  assert.ok(Math.abs(r.signals.i[1] - expected) < 2e-8, `${r.signals.i[1]} vs ${expected}`);
  assert.deepEqual(Array.from(r.t, (t) => Math.round(t / dt)), [0, 1, 2, 3, 4]);
  assert.equal(r.stats.sourceEvents, 1);
});

test('a source onset exactly on a recorded boundary is included at that boundary', async () => {
  const start = 10e-6;
  const r = await runModel(model(rl(C('V', 'vsine', { p: 'a', n: '0' }, {
    Vpk: 10, f: 50, phase: 90, offset: 0, startTime: start, beforeStart: 'offset',
  }))), {}, { loader });
  assert.equal(r.t[1], start);
  assert.equal(r.signals.i[1], 0);
  assert.ok(Math.abs(r.signals.i[2] - sineCurrent(2e-5, start)) < 5e-8);
  assert.deepEqual(Array.from(r.t, (t) => Math.round(t / 1e-5)), [0, 1, 2, 3, 4]);
});

test('vsine3 phase onset between grid points is also treated as an event', async () => {
  const start = 7e-6, dt = 10e-6;
  const r = await runModel(model([
    C('V3', 'vsine3', { a: 'a', b: 'b', c: 'c', n: '0' }, { Vll: Math.sqrt(1.5) * 10, f: 50, phase: 90, startTime: start, beforeStart: 'offset' }),
    C('R', 'resistor', { p: 'a', n: '0' }, { R: 1 }),
    C('Rb', 'resistor', { p: 'b', n: '0' }, { R: 1 }),
    C('Rc', 'resistor', { p: 'c', n: '0' }, { R: 1 }),
    C('VM', 'voltmeter', { p: 'a', n: '0', v: 'v' }),
  ]), {}, { loader });
  assert.deepEqual(Array.from(r.t, (t) => Math.round(t / dt)), [0, 1, 2, 3, 4]);
  assert.equal(r.stats.sourceEvents, 1);
  assert.ok(Math.abs(r.signals.VM[1] - 10 * Math.cos(2 * Math.PI * 50 * (dt - start))) < 1e-8);
});

test('switchingEvents false leaves a smooth source onset unsplit', async () => {
  const r = await runModel(model(rl(C('V', 'vsine', { p: 'a', n: '0' }, {
    Vpk: 10, f: 50, phase: 90, offset: 0, startTime: 7e-6, beforeStart: 'offset',
  })), false), {}, { loader });
  assert.equal(r.stats.switchingEvents, false);
  assert.equal(r.stats.events, 0);
  assert.equal(r.signals.i[1], 0);
  assert.deepEqual(Array.from(r.t, (t) => Math.round(t / 1e-5)), [0, 1, 2, 3, 4]);
});

test('two source edges preserve pulse area in three domains without resampling the controller', async () => {
  const m = model([
    C('A', 'step', { y: 'a' }, { before: 0, after: 1, t0: 2e-6 }),
    C('B', 'step', { y: 'b' }, { before: 0, after: -1, t0: 7e-6 }),
    C('U', 'sum', { u1: 'a', u2: 'b', y: 'u' }, { signs: '++' }),
    C('Z', 'zoh', { u: 'u', y: 'z' }, { Ts: 20e-6 }),
    C('P', 'probe', { u: 'z' }, { name: 'held' }),
    C('I', 'icontrolled', { p: '0', n: 'v', u: 'u' }, { gain: 1 }),
    C('C1', 'capacitor', { p: 'v', n: '0' }, { C: 1, v0: 0 }),
    C('VM', 'voltmeter', { p: 'v', n: '0', v: 'vv' }),
    C('TQ', 'torque_source', { p: '0', n: 'w', u: 'u' }, { gain: 1 }),
    C('J', 'inertia', { p: 'w' }, { J: 1 }),
    C('SP', 'speed_sensor', { p: 'w', w: 'ww' }),
    C('HS', 'heat_source', { p: 'h', n: '0', u: 'u' }, { gain: 1 }),
    C('CT', 'thermal_capacitor', { p: 'h' }, { C: 1, T0: 0 }),
    C('TS', 'temp_sensor', { p: 'h', T: 'tt' }),
  ]);
  Object.assign(m.simulation, { physicalCoupling: 'predictive', mechDecimation: 2, thermalDecimation: 4 });
  const r = await runModel(m, {}, { loader });
  assert.equal(r.stats.sourceEvents, 2);
  assert.ok(r.signals.held.every(x => x === 0));
  for (const [id, stride] of [['VM', 1], ['SP', 2], ['TS', 4]]) {
    assert.equal(r.signals[id][stride - 1], 0);
    assert.ok(Math.abs(r.signals[id][stride] - 5e-6) < 1e-12, id);
  }
});

test('a comparator sees both sides of a step without interpolating across the jump', async () => {
  const r = await runModel(model([
    C('V', 'vdc', { p: 'src', n: '0' }, { V: 10 }),
    C('A', 'step', { y: 'cmdA' }, { before: 0, after: 1, t0: 7.5e-6 }),
    C('B', 'constant', { y: 'cmdB' }, { value: 0.5 }),
    C('CMP', 'compare', { a: 'cmdA', b: 'cmdB', y: 'g' }, { op: '>' }),
    ...rl(C('SW', 'switch', { p: 'src', n: 'a', g: 'g' }, { Ron: 1e-3, Roff: 1e9 })),
  ]), {}, { loader });
  assert.ok(Math.abs(r.signals.i[1] - 10 / 1.001 * (1 - Math.exp(-1.001 * 0.0025))) < 2e-8);
});

for (const kind of ['D', 'THY']) test(kind + ' turn-on follows a rising source inside a step', () => {
  const net = createNetwork({ elements: [
    { id: 'V', kind: 'V', a: 'a', b: '0', input: 0 },
    { id: 'D', kind, a: 'a', b: 'b', ron: 0.001, roff: 1e9, vf: 0.3 },
    { id: 'R', kind: 'R', a: 'b', b: '0', value: 1 },
  ] });
  const st = net.stepper(1, { locateDiodes: true, tauQuant: 1 / 256 }), u = [0];
  let on = 0, total = 0;
  st.setSubStepHook(h => { total += h; if (st.diodeStates[0]) on += h; });
  st.stepEvents(net.x0(), u, [1], [], null, tau => { u[0] = tau; });
  assert.ok(0.7 - on >= 0 && 0.7 - on < 1 / 256);
  assert.equal(total, 1);
  assert.equal(st.stats().diodeSplits, 1);
});

test('coincident source and PWM edges preserve loss intervals and update the midpoint voltage', () => {
  const net = createNetwork({ elements: [
    {id: 'V', kind: 'V', a: 'a', b: '0', input: 0},
    {id: 'S', kind: 'SW', a: 'a', b: 'b', ron: 1, roff: 1e6},
    {id: 'L', kind: 'L', a: 'b', b: '0', value: 1},
  ] });
  const st = net.stepper(1, {tauQuant: 1 / 64}), x = net.x0(), u = [0], intervals = [];
  st.setSubStepHook((h, y0, y1, sw) => intervals.push([h, sw[0]]));
  st.stepEvents(x, u, [0], [{tau: 0.25, source: true}, {tau: 0.25, switchIndex: 0, newState: 1},
    {tau: 0.7, source: true}], null, (t, left) => { u[0] = (left ? t > 0.25 && t <= 0.7 : t >= 0.25 && t < 0.7) ? 1 : 0; });
  assert.deepEqual(intervals, [[0.25, 0], [0.7 - 0.25, 1], [1 - 0.7, 1]]);
  assert.ok(Math.abs(x[0] - (1 - Math.exp(-0.45)) * Math.exp(-0.3)) < 1e-11);
});
