import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { simulate } from '../assets/js/fastsim/engine.js';
import { createDocument, fromJSON } from '../assets/js/editor/document.js';
import { createCommandStack } from '../assets/js/editor/commands.js';
import { createFastSimRegistry } from '../assets/js/fastsim/submodel.js';
import { BLOCKS } from '../assets/js/fastsim/blocks.js';
import { DEFAULT_SIM } from '../assets/js/fastsim/model.js';
import { createNetwork } from '../assets/js/fastsim/network.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsd-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const model = (components, simulation, extra = {}) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { decimation: 1, ...simulation }, ...extra });

test('somente mecânica (sem rede elétrica): inércia + atrito + torque constante', async () => {
  const J = 0.01, B = 0.001, T = 1, dt = 1e-5, mechDecimation = 10;
  const r = await runModel(model([
    C('K', 'constant', { y: 'um' }, { value: T }),
    C('TQ', 'torque_source', { p: '0', n: 'w', u: 'um' }, { gain: 1 }),
    C('J', 'inertia', { p: 'w' }, { J }),
    C('F', 'friction', { p: 'w', n: '0' }, { B }),
    C('MG', 'mech_ground', { p: '0' }),
    C('SP', 'speed_sensor', { p: 'w', w: 'x' }),
  ], { tStop: 2, dt, mechDecimation }), {}, { loader });
  assert.equal(r.t.length, 200001);
  const w = r.signals.SP, tau = J / B;
  let checked = 0;
  for (let k = mechDecimation; k < w.length; k += 2000) {
    const wa = (T / B) * (1 - Math.exp(-r.t[k] / tau));
    assert.ok(Math.abs(w[k] - wa) <= 1e-6 * wa, `k=${k} w=${w[k]} analítico=${wa}`);
    checked++;
  }
  assert.ok(checked >= 10);
  assert.ok(Math.abs(w.at(-1) - (T / B) * (1 - Math.exp(-r.t.at(-1) / tau))) <= 1e-6 * (T / B));
});

test('somente térmica (sem rede elétrica): RC com heat_source (constant) → P = gain·u', async () => {
  const R = 2, Cth = 0.002, P = 10, T0 = 5, dt = 1e-5, thermalDecimation = 10, tStop = 0.02;
  const r = await runModel(model([
    C('K', 'constant', { y: 'pu' }, { value: P }),
    C('HS', 'heat_source', { p: 'a', n: '0', u: 'pu' }, { gain: 1 }),
    C('RT', 'thermal_resistor', { p: 'a', n: '0' }, { R }),
    C('CT', 'thermal_capacitor', { p: 'a' }, { C: Cth, T0 }),
    C('TG', 'thermal_ground', { p: '0' }),
    C('TS', 'temp_sensor', { p: 'a', T: 'x' }),
  ], { tStop, dt, thermalDecimation }), {}, { loader });
  const tau = R * Cth, Tinf = P * R;   // sem caminho para ambiente: T(∞) = P·R (referência 0)
  assert.equal(r.t.length, Math.round(tStop / dt) + 1);
  const T = r.signals.TS;
  let checked = 0;
  for (let k = thermalDecimation; k < r.t.length; k += 200) {
    const Ta = Tinf + (T0 - Tinf) * Math.exp(-r.t[k] / tau);
    assert.ok(Math.abs(T[k] - Ta) <= 1e-6 * Tinf, `k=${k} T=${T[k]} analítico=${Ta}`);
    checked++;
  }
  assert.ok(checked >= 10);
});

for (const pulse of [false, true]) test('acoplamento físico sem máquina em três redes com ' + (pulse ? 'pulso curto' : 'rampa'), async () => {
  const r = await runModel(model([
    pulse ? C('U', 'step', { y: 'u' }, { before: 1, after: 0, t0: 0.02 }) : C('U', 'ramp', { y: 'u' }, { slope: 1 }),
    C('G', 'gain', { u: 'u', y: 'cmd' }, { K: 2 }),
    C('I', 'icontrolled', { p: '0', n: 'v', u: 'cmd' }, { gain: 1 }),
    C('C1', 'capacitor', { p: 'v', n: '0' }, { C: 1, v0: 0 }),
    C('VM', 'voltmeter', { p: 'v', n: '0', v: 'vv' }),
    C('TQ', 'torque_source', { p: '0', n: 'w', u: 'cmd' }, { gain: 1 }),
    C('J', 'inertia', { p: 'w' }, { J: 1 }),
    C('SP', 'speed_sensor', { p: 'w', w: 'ww' }),
    C('HS', 'heat_source', { p: 'a', n: '0', u: 'cmd' }, { gain: 1 }),
    C('CT', 'thermal_capacitor', { p: 'a' }, { C: 1, T0: 0 }),
    C('TS', 'temp_sensor', { p: 'a', T: 'tt' }),
  ], { physicalCoupling: 'predictive', dt: 0.01, tStop: 1, mechDecimation: 10, thermalDecimation: 20 }), {}, { loader });
  for (const [name, stride] of [['VM', 1], ['SP', 10], ['TS', 20]]) {
    for (let k = 0; k < r.t.length; k++) {
      const t = Math.floor(k / stride) * stride * 0.01;
      const expected = pulse ? 2 * Math.min(t, 0.02) : t * t;
      assert.ok(Math.abs(r.signals[name][k] - expected) < 1e-10, name + ' at ' + k);
    }
  }
});

test('rede senoidal registra a tensão no instante do sensor', async () => {
  const r = await runModel(model([
    C('V', 'vsine', { p: 'a', n: '0' }, { Vpk: 10, f: 50, phase: 0, offset: 0 }),
    C('R', 'resistor', { p: 'a', n: '0' }, { R: 1 }),
    C('VM', 'voltmeter', { p: 'a', n: '0', v: 'v' }),
  ], { physicalCoupling: 'predictive', dt: 0.001, tStop: 0.02 }), {}, { loader });
  r.t.forEach((t, i) => assert.ok(Math.abs(r.signals.VM[i] - 10 * Math.sin(100 * Math.PI * t)) < 1e-10));
});

test('máquina CC transfere torque médio ao eixo no primeiro passo', async () => {
  const dt = 0.01;
  const r = await runModel(model([
    C('V', 'vdc', { p: 'a', n: '0' }, { V: 1 }),
    C('M', 'dc_machine', { a: 'a', b: '0', shaft: 'sh' }, { Ra: 1, La: 1, k: 1, J: 1, B: 0 }),
  ], { physicalCoupling: 'predictive', dt, tStop: dt, mechDecimation: 1 }), {}, { loader });
  assert.ok(Math.abs(r.signals['M.w'][1] - dt * (1 - Math.exp(-dt)) / 2) < 1e-10);
});

test('velocidade prevista acompanha a corrente analítica de máquina CC em aceleração', async () => {
  const components = [
    C('V', 'vdc', { p: 'a', n: '0' }, { V: 1 }),
    C('AM', 'ammeter', { p: 'a', n: 'b', i: 'i' }),
    C('M', 'dc_machine', { a: 'b', b: '0', shaft: 'sh' }, { Ra: 1, La: 1, k: 1, J: 1, B: 0 }),
  ];
  const run = mechDecimation => runModel(model(components, { dt: 0.001, tStop: 1, mechDecimation, physicalCoupling: 'predictive' }), {}, { loader });
  const slow = await run(100), fine = await run(1);
  const analytical = Math.exp(-0.5) * 2 / Math.sqrt(3) * Math.sin(Math.sqrt(3) / 2);
  assert.ok(Math.abs(slow.signals.AM.at(-1) - analytical) < 0.003);
  assert.ok(Math.abs(fine.signals.AM.at(-1) - analytical) < 0.0001);
});

for (const [switchingEvents, clockCuts] of [[false, false], [true, false], [true, true]]) test(`predição mecânica e térmica alimenta rede elétrica (eventos=${switchingEvents}, relógio fracionário=${clockCuts})`, async () => {
  const components = [
    C('K', 'constant', { y: 'one' }, { value: 1 }),
    C('TQ', 'torque_source', { p: '0', n: 'w', u: 'one' }, { gain: 1 }),
    C('J', 'inertia', { p: 'w' }, { J: 1 }), C('SP', 'speed_sensor', { p: 'w', w: 'speed' }),
    C('HS', 'heat_source', { p: 'a', n: '0', u: 'one' }, { gain: 1 }),
    C('CT', 'thermal_capacitor', { p: 'a' }, { C: 1, T0: 0 }), C('TS', 'temp_sensor', { p: 'a', T: 'temp' }),
    C('S', 'sum', { u1: 'speed', u2: 'temp', y: 'both' }, { signs: '++' }),
    C('R', 'ramp', { y: 'ramp' }, { slope: 1 }),
    C('S2', 'sum', { u1: 'both', u2: 'ramp', y: 'current' }, { signs: '++' }),
    C('I', 'icontrolled', { p: '0', n: 'v', u: 'current' }, { gain: 1 }),
    C('C1', 'capacitor', { p: 'v', n: '0' }, { C: 1, v0: 0 }), C('VM', 'voltmeter', { p: 'v', n: '0', v: 'vv' }),
  ];
  if (clockCuts) components.push(C('D', 'delay', { u: 'one', y: 'sampled' }, { Ts: 0.015 }), C('P', 'probe', { u: 'sampled' }, { name: 'sampled' }));
  const opts = { dt: 0.01, tStop: 0.4, mechDecimation: 10, thermalDecimation: 20, switchingEvents };
  const pred = await runModel(model(components, { ...opts, physicalCoupling: 'predictive' }), {}, { loader });
  const explicit = await runModel(model(components, { ...opts, physicalCoupling: 'explicit' }), {}, { loader });
  // w=T=t; each slow network holds its initial value for its first interval.
  const expected = (0.4 ** 2 - 0.1 ** 2) / 2 + (0.4 ** 2 - 0.2 ** 2) / 2 + 0.4 ** 2 / 2;
  assert.ok(Math.abs(pred.signals.VM.at(-1) - expected) < 1e-10, `${pred.signals.VM.at(-1)} vs ${expected}`);
  assert.ok(Math.abs(explicit.signals.VM.at(-1) - expected) > 0.02);
  assert.ok(Math.abs(pred.signals.SP[15] - 0.1) < 1e-12); // recording stays on the actual mechanical clock
  assert.ok(Math.abs(pred.signals.TS[30] - 0.2) < 1e-12);
});

test('rede térmica integra a velocidade prevista em seus próprios intervalos', async () => {
  const components = [
    C('K', 'constant', { y: 'one' }, { value: 1 }),
    C('TQ', 'torque_source', { p: '0', n: 'w', u: 'one' }, { gain: 1 }),
    C('J', 'inertia', { p: 'w' }, { J: 1 }), C('SP', 'speed_sensor', { p: 'w', w: 'speed' }),
    C('HS', 'heat_source', { p: 'a', n: '0', u: 'speed' }, { gain: 1 }),
    C('CT', 'thermal_capacitor', { p: 'a' }, { C: 1, T0: 0 }), C('TS', 'temp_sensor', { p: 'a', T: 'temp' }),
  ];
  const r = await runModel(model(components, { dt: 0.01, tStop: 0.4, mechDecimation: 10, thermalDecimation: 20, physicalCoupling: 'predictive' }), {}, { loader });
  assert.ok(Math.abs(r.signals.TS.at(-1) - (0.4 ** 2 - 0.1 ** 2) / 2) < 1e-12);
});

test('medições senoidais de tensão e corrente no instante registrado, inclusive t=0', async () => {
  for (const dt of [1e-4, 5e-5]) {
    const r = await runModel(model([
      C('V', 'vsine', { p: 'a', n: '0' }, { Vpk: 1, f: 1000, phase: 0, offset: 0 }),
      C('AM', 'ammeter', { p: 'a', n: 'b', i: 'i' }),
      C('R', 'resistor', { p: 'b', n: '0' }, { R: 1000 }),
      C('VM', 'voltmeter', { p: 'b', n: '0', v: 'v' }),
    ], { dt, tStop: 0.001 }), {}, { loader });
    r.t.forEach((t, i) => {
      const expected = Math.sin(2000 * Math.PI * t);
      assert.ok(Math.abs(r.signals.VM[i] - expected) < 1e-10);
      assert.ok(Math.abs(1000 * r.signals.AM[i] - expected) < 1e-10);
    });
  }
});

test('runModel rejeita falha de convergência com instante e dispositivo', async () => {
  const m = model([
    C('U', 'step', { y: 'u' }, { before: 0, after: 10, t0: 0.002 }),
    C('V', 'vcontrolled', { p: 'a', n: '0', u: 'u' }, { gain: 1 }),
    C('D1', 'diode', { a: 'a', k: 'b' }, { Ron: 0.001, Roff: 1e7, Vf: 0.7 }),
    C('R', 'resistor', { p: 'b', n: '0' }, { R: 100 }),
  ], { dt: 0.001, tStop: 0.005, maxSwitchIter: 1 });
  await assert.rejects(runModel(m, {}, { loader }), e =>
    e.code === 'FASTSIM_CONVERGENCE' && e.time === 0.002 && /D1/.test(e.message) && /t=0.002 s/.test(e.message));
});

test('senoides de sinal e de tensão respeitam a mesma fase e o início, inclusive no passo da transição', async () => {
  for (const beforeStart of ['initial', 'offset']) for (const phase of [-90, 0, 90]) {
    const options = { f: 10, phase, offset: 1, startTime: 0.1, beforeStart };
    const r = await runModel(model([
      C('S', 'sine', { y: 'y' }, { amp: 2, ...options }),
      C('P', 'probe', { u: 'y' }, { name: 's' }),
      C('V', 'vsine', { p: 'a', n: '0' }, { Vpk: 2, ...options }),
      C('R', 'resistor', { p: 'a', n: '0' }, { R: 1000 }),
      C('VM', 'voltmeter', { p: 'a', n: '0', v: 'v' }),
    ], { dt: 0.01, tStop: 0.13 }), {}, { loader });
    r.t.forEach((t, k) => {
      const expected = k < 10 && beforeStart === 'offset' ? 1 :
        1 + 2 * Math.sin(20 * Math.PI * Math.max(0, t - 0.1) + phase * Math.PI / 180);
      for (const name of ['s', 'VM']) assert.ok(Math.abs(r.signals[name][k] - expected) < 1e-10, name + ' @ ' + t);
    });
  }
});

test('fonte trifásica mantém cada fase ou zero até o início', async () => {
  for (const beforeStart of ['initial', 'offset']) {
    const phases = ['a', 'b', 'c'];
    const r = await runModel(model([
      C('V', 'vsine3', { a: 'a', b: 'b', c: 'c', n: '0' }, { Vll: Math.sqrt(1.5), f: 50, phase: 90, startTime: 0.002, beforeStart }),
      ...phases.flatMap(p => [
        C('R' + p, 'resistor', { p, n: '0' }, { R: 1 }),
        C('VM' + p, 'voltmeter', { p, n: '0', v: 'v' + p }),
      ]),
    ], { dt: 0.001, tStop: 0.004, physicalCoupling: 'predictive' }), {}, { loader });
    phases.forEach((p, j) => r.t.forEach((t, k) => {
      const expected = k < 2 && beforeStart === 'offset' ? 0 : Math.cos(100 * Math.PI * Math.max(0, t - 0.002) - j * 2 * Math.PI / 3);
      assert.ok(Math.abs(r.signals['VM' + p][k] - expected) < 1e-10);
    }));
  }
});

test('seno vetorial mantém o offset de cada canal e rejeita configurações inválidas', () => {
  const init = params => BLOCKS.sine.init({ amp: [2, 3], offset: [1, -2], f: 10, phase: 90, startTime: 0, beforeStart: 'initial', ...params }, { id: 'S' });
  const s = init({ startTime: 0.1, beforeStart: 'offset' }), y = new Float64Array(2);
  BLOCKS.sine.output(s, [], [y], { t: 0 });
  assert.deepEqual([...y], [1, -2]);
  BLOCKS.sine.output(s, [], [y], { t: 0.1 });
  assert.deepEqual([...y], [3, 1]);
  assert.throws(() => init({ startTime: -1 }), /startTime/);
  assert.throws(() => init({ beforeStart: 'other' }), /beforeStart/);
});

test('o editor grava a configuração completa das três fontes senoidais', () => {
  const registry = createFastSimRegistry();
  const doc = createDocument({ registry, domain: 'fastsim' });
  const stack = createCommandStack(doc);
  for (const type of ['sine', 'vsine', 'vsine3']) stack.addComponent({ type });
  const saved = doc.toJSON();
  for (const c of fromJSON(saved, registry).state.components) {
    assert.equal(c.params.startTime, '0');
    assert.equal(c.params.beforeStart, 'initial');
  }
  for (const [i] of saved.components.entries()) for (const key of ['startTime', 'beforeStart']) {
    const incomplete = structuredClone(saved);
    delete incomplete.components[i].params[key];
    assert.throws(() => fromJSON(incomplete, registry), new RegExp(key));
  }
});
