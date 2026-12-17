import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { createNetwork } from '../assets/js/fastsim/network.js';
import { BLOCKS } from '../assets/js/fastsim/blocks.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsev-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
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

test('análise por período registra comando aplicado e integra sensor sem depender da decimação', async () => {
  const make = (analysisPeriod, decimation) => model([
    C('Vs', 'vdc', {p: 'a', n: '0'}, {V: 10}),
    C('Ramp', 'ramp', {y: 'r'}, {slope: 1, t0: 0}),
    C('Threshold', 'constant', {y: 'threshold'}, {value: 0.25}),
    C('Cmp', 'compare', {a: 'r', b: 'threshold', y: 'gate'}, {op: '>'}),
    C('S1', 'switch', {p: 'a', n: 'b', g: 'gate'}, {Ron: 1e-3, Roff: 1e9, ...(analysisPeriod > 0 ? {analysisSwitch: true} : {})}),
    C('R1', 'resistor', {p: 'b', n: '0'}, {R: 10}),
    C('VM1', 'voltmeter', {p: 'b', n: '0', v: 'v'}, analysisPeriod > 0 ? {analysisMean: true, analysisRms: true, analysisIntegral: true, analysisPeriod: String(analysisPeriod)} : {}),
    C('Probe', 'probe', {u: 'v'}, {name: 'v'})
  ], {dt: 0.2, tStop: 0.6, switchingEvents: true, eventQuant: 1/64, decimation});
  const postModel = make(0.3, 1);
  postModel.scripts = {post: 'analysis_result = analysis_VM1_mean(1); analysis_time = analysis_VM1_mean_t(1);'};
  const post = await runModel(postModel, {}, {loader});
  assert.ok(Math.abs(post.vars.analysis_time - 0.3) < 1e-12);
  assert.ok(post.vars.analysis_result > 1 && post.vars.analysis_result < 2);
  const normal = await runModel(make(0, 1), {}, {loader});
  const withAnalysis = await runModel(make(0.3, 1), {}, {loader});
  const sparse = await runModel(make(0.3, 3), {}, {loader});
  assert.deepEqual(Array.from(withAnalysis.signals.v), Array.from(normal.signals.v), 'não altera a simulação');
  assert.deepEqual(Array.from(withAnalysis.signals.analysis_VM1_mean), Array.from(sparse.signals.analysis_VM1_mean));
  assert.deepEqual(Array.from(withAnalysis.times.analysis_S1_switch), [0, 0.25]);
  assert.deepEqual(Array.from(withAnalysis.signals.analysis_S1_switch), [0, 1]);
  const hi = 10 * 10 / (10 + 0.001), lo = 10 * 10 / (10 + 1e9);
  const firstMean = (0.25 * lo + 0.05 * hi) / 0.3;
  const firstRms = Math.sqrt((0.25 * lo * lo + 0.05 * hi * hi) / 0.3);
  assert.ok(Math.abs(withAnalysis.signals.analysis_VM1_mean[0] - firstMean) < 1e-9, `${withAnalysis.signals.analysis_VM1_mean[0]} vs ${firstMean}`);
  assert.ok(Math.abs(withAnalysis.signals.analysis_VM1_rms[0] - firstRms) < 1e-9);
  assert.ok(Math.abs(withAnalysis.signals.analysis_VM1_integral[0] - firstMean * 0.3) < 1e-9);
  assert.ok(Math.abs(withAnalysis.signals.analysis_VM1_mean[1] - hi) < 1e-9);
  assert.deepEqual(Array.from(withAnalysis.times.analysis_VM1_mean), [0.3, 0.6]);
});

test('análise por período valida configuração e limite antes de simular', async () => {
  const components = (period) => [C('V', 'vdc', {p: 'a', n: '0'}, {V: 10}),
    C('R', 'resistor', {p: 'a', n: '0'}, {R: 10}), C('VM', 'voltmeter', {p: 'a', n: '0', v: 'v'}, {analysisMean: true, analysisPeriod: String(period)}),
    C('P', 'probe', {u: 'v'}, {name: 'v'})];
  await assert.rejects(() => runModel(model(components(0.001), {switchingEvents: false}), {}, {loader}), /exige eventos/);
  await assert.rejects(() => runModel(model(components(1e-6), {switchingEvents: true, tStop: 1, dt: 0.001}), {}, {loader}), /10000/);
  await assert.rejects(() => runModel(model(components(0), {switchingEvents: true}), {}, {loader}), /período de análise/);
});

test('gancho da rede informa estados depois de bordas simultâneas e limites unilaterais de todos os medidores', () => {
  const net = createNetwork({elements: [
    {id: 'V', kind: 'V', a: 'a', b: '0', input: 0},
    {id: 'S', kind: 'SW', a: 'a', b: 'b', ron: 1e-3, roff: 1e9},
    {id: 'R', kind: 'R', a: 'b', b: '0', value: 10}
  ]});
  net.addProbe({id: 'out', type: 'v', a: 'b', b: '0'});
  const st = net.stepper(1, {tauQuant: 1/10}), x = net.x0(), i = net.outputIndex('out'), segments = [], transitions = [];
  st.setSubStepHook((h, y0, y1, sw, offset) => segments.push([offset, h, y0[i], y1[i]]), {allOutputs: true});
  st.setSwitchHook((offset, sw) => transitions.push([offset, ...sw]));
  st.stepEvents(x, [10], [0], [{tau: 0.25, switchIndex: 0, newState: 1}], undefined, undefined, 1);
  assert.deepEqual(transitions, [[0, 0], [0.3, 1]]);
  assert.equal(segments.length, 2);
  assert.ok(segments[0][2] < 1e-6 && segments[0][3] < 1e-6);
  assert.ok(segments[1][2] > 9.9 && segments[1][3] > 9.9);
  assert.ok(Math.abs(segments[1][0] - 0.3) < 1e-14);
});

test('observação de eventos no Buck preserva estados e formas de onda', async () => {
  const a = buck(40e-6, true); a.simulation.tStop = 0.003;
  const b = structuredClone(a);
  for (const c of b.netlist.components) {   // the analyses are asked on the meter and on the switch themselves
    if (c.id === 'VM') c.params = {...c.params, analysisMean: true, analysisRms: true, analysisPeriod: '100e-6'};
    if (c.id === 'S') c.params = {...c.params, analysisSwitch: true};
  }
  const without = await runModel(a, {}, {loader});
  const observed = await runModel(b, {}, {loader});
  assert.deepEqual(Array.from(observed.signals.vo), Array.from(without.signals.vo));
  assert.equal(observed.stats.events, without.stats.events);
  assert.equal(observed.signals.analysis_VM_mean.length, 30);
  assert.ok(observed.times.analysis_S_switch.length > 20);
  assert.ok(Array.from(observed.signals.analysis_VM_rms).every(Number.isFinite));
});

test('análise aceita 10000 períodos mais cauda parcial sem arredondar para cima', async () => {
  const m = model([C('V', 'vdc', {p: 'a', n: '0'}, {V: 1}), C('R', 'resistor', {p: 'a', n: '0'}, {R: 1}), C('VM', 'voltmeter', {p: 'a', n: '0', v: 'v'}, {analysisMean: true, analysisPeriod: String(1 / (10001 - 5e-11))})],
    {dt: 1, tStop: 1, switchingEvents: true});
  const r = await runModel(m, {}, {loader});
  assert.equal(r.signals.analysis_VM_mean.length, 10000);
});

test('estado inicial da chave é registrado mesmo sem passos completos', async () => {
  const m = model([C('V', 'vdc', {p: 'a', n: '0'}, {V: 1}), C('K', 'constant', {y: 'g'}, {value: 1}),
    C('S', 'switch', {p: 'a', n: 'b', g: 'g'}, {Ron: 1e-3, Roff: 1e9, analysisSwitch: true}), C('R', 'resistor', {p: 'b', n: '0'}, {R: 1})],
    {dt: 1, tStop: 0.1, switchingEvents: true});
  const r = await runModel(m, {}, {loader});
  assert.deepEqual(Array.from(r.times.analysis_S_switch), [0]);
  assert.deepEqual(Array.from(r.signals.analysis_S_switch), [1]);
});

test('análise por medidor: só quem pede grava; períodos diferentes coexistem; texto e diagrama preservam o pedido', async () => {
  const comps = (a, b) => [C('Vs', 'vdc', {p: 'a', n: '0'}, {V: 4}), C('R1', 'resistor', {p: 'a', n: 'c'}, {R: 1}), C('AM1', 'ammeter', {p: 'c', n: 'b', i: 'i1'}), C('R2', 'resistor', {p: 'b', n: '0'}, {R: 3}),
    C('VM1', 'voltmeter', {p: 'a', n: '0', v: 'v1'}, a), C('VM2', 'voltmeter', {p: 'b', n: '0', v: 'v2'}, b)];
  const none = await runModel(model(comps({}, {}), {switchingEvents: true, dt: 0.01, tStop: 1}), {}, {loader});
  assert.deepEqual(Object.keys(none.signals).filter((n) => n.startsWith('analysis_')), []);   // nobody asked: nothing recorded
  const r = await runModel(model(comps({analysisMean: true, analysisPeriod: '0.1'}, {analysisRms: true, analysisIntegral: true, analysisPeriod: '0.25'}), {switchingEvents: true, dt: 0.01, tStop: 1}), {}, {loader});
  const names = Object.keys(r.signals).filter((n) => n.startsWith('analysis_') && !n.endsWith('_t')).sort();
  assert.deepEqual(names, ['analysis_VM1_mean', 'analysis_VM2_integral', 'analysis_VM2_rms']);
  assert.equal(r.signals.analysis_VM1_mean.length, 10); assert.equal(r.signals.analysis_VM2_rms.length, 4);   // 0.1 s and 0.25 s windows
  assert.ok(Math.abs(r.signals.analysis_VM1_mean[0] - 4) < 1e-6 && Math.abs(r.signals.analysis_VM2_rms[0] - 3) < 1e-6, `${r.signals.analysis_VM1_mean[0]} ${r.signals.analysis_VM2_rms[0]}`);
  assert.ok(Math.abs(r.signals.analysis_VM2_integral[0] - 3 * 0.25) < 1e-6);
});
