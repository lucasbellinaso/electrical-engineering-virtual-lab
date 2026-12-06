import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { createNetwork } from '../assets/js/fastsim/network.js';
import { BLOCKS } from '../assets/js/fastsim/blocks.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsev-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
test.after(() => rmSync(dir, { recursive: true, force: true }));
const C = (id, type, ports, params = {}) => ({ id, type, ports, params });
const model = (components, simulation) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop: 0.01, dt: 1e-5, decimation: 1, ...simulation } });
const mean = (a, i0) => { let s = 0; for (let i = i0; i < a.length; i++) s += a[i]; return s / (a.length - i0); };

/** Buck: Vin 100 V, D = 0,4, 10 kHz, Ron = 10 mΩ, diodo de 10 mΩ, carga 5 Ω. dt = 40 µs (2,5 passos por período): as bordas caem fora da grade. */
const buck = (dt, switchingEvents) => model([
  C('Vin', 'vdc', { p: 'n1', n: '0' }, { V: 100 }), C('M', 'constant', { y: 'm' }, { value: 0.4 }),
  C('CR', 'carrier', { y: 'c' }, { f: 10000, min: 0, max: 1, phase: 0 }), C('PW', 'pwm', { m: 'm', c: 'c', g: 'g', gn: 'gn' }, { deadTime: 0 }),
  C('S', 'switch', { p: 'n1', n: 'sw', g: 'g' }, { Ron: 0.01, Roff: 1e7 }), C('Dd', 'diode', { a: '0', k: 'sw' }, { Ron: 0.01, Roff: 1e7, Vf: 0 }),
  C('L', 'inductor', { p: 'sw', n: 'o' }, { L: 1e-3 }), C('Cc', 'capacitor', { p: 'o', n: '0' }, { C: 100e-6 }), C('R', 'resistor', { p: 'o', n: '0' }, { R: 5 }),
  C('VM', 'voltmeter', { p: 'o', n: '0', v: 'vo' }), C('P', 'probe', { u: 'vo' }, { name: 'vo' }), C('G0', 'ground', { p: '0' })],
{ tStop: 0.06, dt, switchingEvents });

test('buck com dt que não divide o período: eventos reproduzem D·Vin (corrigido pelas Ron)', async () => {
  const D = 0.4, ideal = D * 100 * 5 / (5 + D * 0.01 + (1 - D) * 0.01);   // média do indutor nula, corrente quase constante
  const off = await runModel(buck(40e-6, false), {}, { loader });
  const on = await runModel(buck(40e-6, true), {}, { loader });
  const vOff = mean(off.signals.vo, off.t.length >> 1), vOn = mean(on.signals.vo, on.t.length >> 1);
  const eOff = Math.abs(vOff - ideal) / ideal, eOn = Math.abs(vOn - ideal) / ideal;
  assert.ok(eOn < 2e-3, `com eventos: ${vOn} vs ${ideal}`);
  assert.ok(eOff > 5 * eOn && eOff > 0.02, `sem eventos ${vOff} deveria errar muito mais (com eventos ${vOn})`);
  assert.ok(on.stats.switchingEvents && on.stats.events > 100);
  assert.equal(off.stats.switchingEvents, false);
});

test('buck com eventos: dt grosso (40 µs) concorda com a referência fina (1 µs, sem eventos)', async () => {
  const ref = await runModel(buck(1e-6, false), {}, { loader });
  const on = await runModel(buck(40e-6, true), {}, { loader });
  const a = mean(ref.signals.vo, ref.t.length >> 1), b = mean(on.signals.vo, on.t.length >> 1);
  assert.ok(Math.abs(a - b) / b < 0.01, `${a} vs ${b}`);
});

test('RL com um único evento fora da grade: corrente = solução analítica', async () => {
  // ramp > limiar liga a chave em t* = 2,37e-4 s (dt = 1e-4: não está na grade); i(t) = V/(R+Ron)·(1 − e^{−(t−t*)/τ})
  const V = 10, R = 1, Ron = 1e-3, L = 1e-3, thr = 2.37e-4, dt = 1e-4, tau = L / (R + Ron);
  const m = (ev) => model([
    C('Vs', 'vdc', { p: 'n1', n: '0' }, { V }), C('RP', 'ramp', { y: 'r' }, { slope: 1, t0: 0 }), C('K', 'constant', { y: 'k' }, { value: thr }),
    C('CMP', 'compare', { a: 'r', b: 'k', y: 'g' }, { op: '>' }), C('S', 'switch', { p: 'n1', n: 'n2', g: 'g' }, { Ron, Roff: 1e9 }),
    C('R1', 'resistor', { p: 'n2', n: 'n3' }, { R }), C('L1', 'inductor', { p: 'n3', n: 'n4' }, { L }), C('AM', 'ammeter', { p: 'n4', n: '0', i: 'i' }),
    C('P', 'probe', { u: 'i' }, { name: 'i' })], { tStop: 2e-3, dt, switchingEvents: ev });
  const on = await runModel(m(true), {}, { loader }), off = await runModel(m(false), {}, { loader });
  const exact = (t) => (t <= thr ? 0 : (V / (R + Ron)) * (1 - Math.exp(-(t - thr) / tau)));
  let eOn = 0, eOff = 0;
  for (let k = 0; k < on.t.length; k++) { eOn = Math.max(eOn, Math.abs(on.signals.i[k] - exact(on.t[k]))); eOff = Math.max(eOff, Math.abs(off.signals.i[k] - exact(off.t[k]))); }
  assert.ok(eOn < 1e-3 * V / R, `com eventos: erro ${eOn} A`);   // instante quantizado em dt/64 ⇒ ~1,6 ns
  assert.ok(eOff > 20 * eOn, `sem eventos ${eOff} A vs com ${eOn} A`);
});

test('network.stepEvents: sem eventos = step; dois eventos no passo = solução analítica por trechos', () => {
  const V = 10, R = 2, L = 1e-3, dt = 1e-4, Ron = 1e-9, Roff = 100;
  const mk = () => createNetwork({ elements: [{ id: 'V', kind: 'V', a: 'a', b: '0', input: 0 }, { id: 'S', kind: 'SW', a: 'a', b: 'b', ron: Ron, roff: Roff }, { id: 'R', kind: 'R', a: 'b', b: 'c', value: R }, { id: 'L', kind: 'L', a: 'c', b: '0', value: L }] });
  const A = mk(), B = mk(), Cn = mk();
  const sa = A.stepper(dt), sb = B.stepper(dt), sc = Cn.stepper(dt, { tauQuant: 1e-6 });
  const xa = A.x0(), xb = B.x0();
  sa.step(xa, [V, 1], [1]); sb.stepEvents(xb, [V, 1], [1], []);
  assert.deepEqual(Array.from(xa), Array.from(xb));
  // fechada → aberta em 0,37·dt → fechada em 0,81·dt (eventos fora de ordem na lista); aberta: V/(R+Roff)
  const x1 = Cn.x0(); x1[0] = 1;
  sc.stepEvents(x1, [V, 1], [1], [{ tau: 0.81 * dt, switchIndex: 0, newState: 1 }, { tau: 0.37 * dt, switchIndex: 0, newState: 0 }]);
  const seg = (i0, Rt, h) => V / Rt + (i0 - V / Rt) * Math.exp(-h * Rt / L);
  const i = seg(seg(seg(1, R + Ron, 0.37 * dt), R + Roff, 0.44 * dt), R + Ron, 0.19 * dt);
  assert.ok(Math.abs(x1[0] - i) < 1e-9, `${x1[0]} vs ${i}`);
  assert.ok(sc.stats().subSteps === 3 && sc.stats().tauMisses === 3);
});

test('pwm.events: cruzamento linear, tempo morto e ligação atrasada', () => {
  const B = BLOCKS.pwm, dt = 1e-5;
  const s = B.init({ deadTime: 2e-6 }, { dt, outW: [1], id: 'p' });
  const m = Float64Array.of(0.5), c0 = Float64Array.of(0.2), c1 = Float64Array.of(0.8);   // c sobe linearmente de 0,2 a 0,8; cruza 0,5 em dt/2
  const outs = [new Float64Array(1), new Float64Array(1)];
  B.output(s, [m, c0], outs, { t: 0, k: 0, dt, dry: false });
  assert.deepEqual([outs[0][0], outs[1][0]], [1, 0]);   // m > c: g ligado
  const ev = [];
  B.events(s, [{ tau: 0, ins: [m, c0] }, { tau: dt, ins: [m, c1] }], { t: 0, dt }, (port, elem, tau, v) => ev.push({ port, elem, tau, v }));
  assert.equal(ev.length, 2);
  assert.ok(ev[0].port === 0 && ev[0].elem === 0 && ev[0].v === 0 && Math.abs(ev[0].tau - 0.5 * dt) < 1e-15);                     // g desliga em dt/2
  assert.equal(ev[1].port, 1); assert.equal(ev[1].v, 1);                                   // gn liga após o tempo morto
  assert.ok(Math.abs(ev[1].tau - (0.5 * dt + 2e-6)) < 1e-15);
});

test('compare.events: cruzamento de senoide por limiar, por interpolação', () => {
  const B = BLOCKS.compare, s = B.init({ op: '>' }, { id: 'c' }), ev = [];
  B.events(s, [{ tau: 0, ins: [Float64Array.of(1), Float64Array.of(2)] }, { tau: 4, ins: [Float64Array.of(3), Float64Array.of(2)] }], { t: 0, dt: 4 }, (p, e, tau, v) => ev.push([p, e, tau, v]));
  assert.deepEqual(ev, [[0, 0, 2, 1]]);
});

test('mesmo modelo, eventos ligados mas sem chaves comandadas por pwm/compare: resultado idêntico', async () => {
  const m = (ev) => model([C('Vs', 'vdc', { p: 'n1', n: '0' }, { V: 5 }), C('R1', 'resistor', { p: 'n1', n: 'n2' }, { R: 1e3 }), C('C1', 'capacitor', { p: 'n2', n: '0' }, { C: 1e-6 }),
    C('VM', 'voltmeter', { p: 'n2', n: '0', v: 'v' }), C('P', 'probe', { u: 'v' }, { name: 'v' })], { switchingEvents: ev });
  const a = await runModel(m(false), {}, { loader }), b = await runModel(m(true), {}, { loader });
  assert.deepEqual(Array.from(a.signals.v), Array.from(b.signals.v));
});
