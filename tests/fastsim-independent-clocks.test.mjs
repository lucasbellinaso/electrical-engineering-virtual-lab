import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { createNetwork } from '../assets/js/fastsim/network.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsic-'));
let seq = 0;
const loader = (code) => {
  const file = join(dir, `m${seq++}.mjs`);
  writeFileSync(file, code);
  return import(pathToFileURL(file).href);
};
test.after(() => rmSync(dir, { recursive: true, force: true }));

const C = (id, type, ports, params = {}) => ({ id, type, ports, params });
const P = (sig, name = sig) => C(`P_${name}`, 'probe', { u: sig }, { name });
const model = (components, simulation) => ({
  format: 'eevl-fastsim-model', version: 1, name: 'independent-clocks',
  netlist: { components },
  simulation: { tStop: 1.04e-3, dt: 13e-6, decimation: 1, switchingEvents: true, ...simulation },
});
const run = (m) => runModel(m, {}, { loader });
const close = (a, b, tol = 2e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
const assertTimes = (actual, expected, name) => {
  assert.equal(actual.length, expected.length, `${name}: amostras`);
  actual.forEach((t, i) => assert.ok(close(t, expected[i], 1e-11), `${name} t[${i}]=${t}; esperado ${expected[i]}`));
};

test('switchingEvents agenda samplers independentes fora e abaixo da grade dt', async () => {
  const dt = 13e-6, TsFast = 50e-6, TsSlow = 1e-3, TsTiny = 5e-6, offTiny = 2e-6;
  const tStop = 1.04e-3;
  const r = await run(model([
    C('R', 'ramp', { y: 'u' }, { slope: 1 }),
    C('A', 'sampler', { u: 'u', y: 'a' }, { Ts: TsFast }),
    C('B', 'sampler', { u: 'u', y: 'b' }, { Ts: TsSlow }),
    C('C', 'sampler', { u: 'u', y: 'c' }, { Ts: TsTiny, offset: offTiny }),
    P('a'), P('b'), P('c'),
  ], { dt, tStop }));

  const timesA = Array.from({ length: Math.floor(tStop / TsFast) + 1 }, (_, n) => n * TsFast);
  const timesB = [0, TsSlow];
  const timesC = Array.from({ length: Math.floor((tStop - offTiny) / TsTiny) + 1 }, (_, n) => offTiny + n * TsTiny);
  assert.deepEqual(r.rates.a, { Ts: TsFast, offset: 0 });
  assert.deepEqual(r.rates.b, { Ts: TsSlow, offset: 0 });
  assert.deepEqual(r.rates.c, { Ts: TsTiny, offset: offTiny });
  assertTimes(r.times.a, timesA, '50 us');
  assertTimes(r.times.b, timesB, '1 ms');
  assertTimes(r.times.c, timesC, '5 us + 2 us');
  for (const name of ['a', 'b', 'c']) {
    r.times[name].forEach((t, i) => assert.ok(close(r.signals[name][i], t, 1e-10), `${name}[${i}]`));
  }

  // 1 ms é coincidência exata dos dois relógios longos, embora não seja
  // múltiplo de dt; a coincidência não deve eliminar nem duplicar amostras.
  const coincidentA = Array.from(r.times.a).filter((t) => close(t, TsSlow, 1e-11));
  const coincidentB = Array.from(r.times.b).filter((t) => close(t, TsSlow, 1e-11));
  assert.equal(coincidentA.length, 1);
  assert.equal(coincidentB.length, 1);
  assert.equal(Array.from(r.times.a).filter((t) => close(t, 0.5e-3, 1e-11)).length, 1);
  assert.ok(Math.abs(TsFast / dt - Math.round(TsFast / dt)) > 1e-3);
  assert.ok(TsTiny < dt && offTiny < dt);
});

test('ZOH de rampa controla corrente em capacitor e a carga equivale à soma exata das retenções', async () => {
  const dt = 13e-6, Ts = 50e-6, offset = 7e-6, tStop = 1.04e-3;
  const r = await run(model([
    C('R', 'ramp', { y: 'u' }, { slope: 1 }),
    C('Z', 'zoh', { u: 'u', y: 'held' }, { Ts, offset }),
    C('I', 'icontrolled', { p: '0', n: 'v', u: 'held' }, { gain: 1 }),
    C('C1', 'capacitor', { p: 'v', n: '0' }, { C: 1, v0: 0 }),
    C('VM', 'voltmeter', { p: 'v', n: '0', v: 'measured' }),
  ], { dt, tStop }));

  // C=1 F e I(t)=u(t), logo Δv é a área do sinal ZOH. Antes da primeira
  // amostra a retenção é zero; em cada borda o valor amostrado vale no
  // intervalo seguinte.
  r.t.forEach((t, k) => {
    let charge = 0;
    for (let n = 0; offset + n * Ts < t; n++) {
      const start = offset + n * Ts;
      charge += start * Math.min(Ts, t - start);
    }
    assert.ok(Math.abs(r.signals.VM[k] - charge) < 1e-16, `v(${t})=${r.signals.VM[k]}, carga ZOH=${charge}`);
  });
});

test('taxas 50 e 30 µs coincidentes usam a amostra nova em ordem topológica', async () => {
  const r = await run(model([
    C('B', 'sampler', { u: 'a', y: 'b' }, { Ts: 30e-6 }),
    C('A', 'sampler', { u: 'u', y: 'a' }, { Ts: 50e-6 }),
    C('R', 'ramp', { y: 'u' }, { slope: 1 }), P('b'),
  ], { tStop: 156e-6 }));
  assertTimes(r.signals.b, [0, 0, 50e-6, 50e-6, 100e-6, 150e-6], 'b');
  assert.equal(r.stats.clockCuts, 7);
  assert.equal(r.stats.switchingEvents, true);
});

test('amostragem no salto de fonte lê o limite direito uma única vez', async () => {
  const r = await run(model([
    C('S', 'step', { y: 'cmd' }, { before: 0, after: 5, t0: 50e-6 }),
    C('V', 'vcontrolled', { p: 'v', n: '0', u: 'cmd' }, { gain: 1 }),
    C('R', 'resistor', { p: 'v', n: '0' }, { R: 1 }),
    C('VM', 'voltmeter', { p: 'v', n: '0', v: 'measured' }),
    C('A', 'sampler', { u: 'measured', y: 'a' }, { Ts: 50e-6 }), P('a'),
  ], { tStop: 104e-6 }));
  assertTimes(r.signals.a, [0, 5, 5], 'a');
  assert.equal(r.stats.sourceEvents, 1);
});

test('duas chaves no fim de um intervalo resolvem o diodo sem reintegrar', () => {
  const net = createNetwork({ elements: [
    { id: 'V', kind: 'V', a: '1', b: '0', input: 0 },
    { id: 'S1', kind: 'SW', a: '1', b: '2', ron: 1, roff: 1e9 },
    { id: 'S2', kind: 'SW', a: '2', b: '3', ron: 1, roff: 1e9 },
    { id: 'D', kind: 'D', a: '3', b: '0', ron: 1, roff: 1e6, vf: 1 },
  ] });
  for (const order of [[0, 1], [1, 0]]) {
    const st = net.stepper(13e-6), y = new Float64Array(net.ny);
    let calls = 0;
    st.setSubStepHook(() => calls++);
    const events = order.map(switchIndex => ({ tau: 7e-6, switchIndex, newState: 1 }));
    st.stepEvents(net.x0(), [10], [0, 0], events, y, null, 7e-6);
    assert.ok(close(y[net.outputIndex('D.i')], 3));
    assert.equal(calls, 1);
  }
});

test('controle vetorial com PWM de 10 kHz e passo de 13 µs', async () => {
  const m = JSON.parse(readFileSync(new URL('../experiments/fast-sim/examples/inverter-motor.json', import.meta.url)));
  m.scripts.post = '';
  for (const b of m.diagram.components) if (b.type === 'pwm') b.params.deadTime = '1.5e-6';
  Object.assign(m.simulation, { tStop: 0.013, dt: 13e-6, switchingEvents: true, physicalCoupling: 'predictive' });
  const r = await run(m);
  assert.equal(r.stats.scriptCalls, 131);
  assert.equal(r.stats.clockCuts, 120);
  assert.ok(r.signals.AM1.every(Number.isFinite));
});

test('recordInterval subsamples each grid without changing continuous or digital state', async () => {
  const m = model([
    C('R', 'ramp', { y: 'u' }, { slope: 1 }),
    C('D', 'delay', { u: 'u', y: 'd' }, { Ts: 50e-6, offset: 7e-6 }),
    C('A', 'sampler', { u: 'd', y: 'a' }, { Ts: 1e-3 }),
    P('u'), P('d'), P('a'),
  ]);
  const full = await run(m);
  m.simulation.recordInterval = 200e-6;
  const reduced = await run(m);
  assertTimes(reduced.t, [0, 208e-6, 416e-6, 624e-6, 832e-6, 1040e-6], 'continuous');
  assertTimes(reduced.times.d, [7e-6, 207e-6, 407e-6, 607e-6, 807e-6, 1007e-6], '50 µs with offset');
  assertTimes(reduced.times.a, [0, 1e-3], '1 ms');
  assert.deepEqual(reduced.signals.d, full.signals.d.filter((_, i) => i % 4 === 0));
  assert.deepEqual(reduced.signals.a, full.signals.a);
  assert.deepEqual(reduced.rates, full.rates);
  assert.equal(reduced.stats.clockCuts, full.stats.clockCuts);
  assert.equal(reduced.stats.recordingDecimation, 16);
});
