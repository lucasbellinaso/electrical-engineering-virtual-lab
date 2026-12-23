// Controladores desenhados fora da região na dinâmica RMS (docs/SEP-RMS-CONTROL.md): AVR e regulador de velocidade de blocos de sinal contra os
// controladores internos do motor (mesmas equações), recusas com motivo e inicialização do regime.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../assets/js/fastsim/sep-rms.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {C, makeLoader, nearAbs as near} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-rmsctl-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k]));
const model = (parts) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}});
const WF = {Rs: 0.01, Ls: 8e-3, Ld: 8e-3, Lq: 8e-3, Maf: 0.05, Rf: 2, Lf: 1, p: 2, J: 3000, B: 0, flowPm: -3e6, flowExc: 'voltage', flowV: 13800};
const REGION = [C('EQ', 'equivalent_grid', {...abc('s'), n: '0'}, {Vn: 13800, Scc: 500e6, xr: 10}),
  C('L', 'line', {...abc('s'), ...abc('x', '2')}, {lineModel: 'series', len: 10, R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3}),
  C('G', 'wfsm', {...abc('x'), shaft: 'sh', f: 'f1', fn: '0'}, WF),
  C('F', 'fault', {...abc('x')}, {control: 'time', faultType: 'abc', grounding: 'solid', Rf: 2, Rg: 0.01, t_on: 0.2, t_off: 0.3})];
const MEMBERS = ['EQ', 'L', 'G', 'F'];
const run = async (parts, o = {}) => {
  const comps = await resolveComponents(model(parts), {}, {loader});
  const region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: MEMBERS, Sbase: 10e6, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics'}).region;
  return solveRegionRms(comps, region, o);
};
const W = 2 * Math.PI * 60, Vph = 13800 / Math.sqrt(3);
// AVR desenhado: Efd = Efd0 + Ka (Vref − Vt), tudo em volts de campo. Vf0 = Rf·If0 vem do regime do gerador.
const avr = (vf0, vref, extra = {}) => [C('VM', 'voltmeter', {p: 'xa', n: '0', v: 'vt'}), C('VR', 'constant', {y: 'vref'}, {value: vref}),
  C('E', 'sum', {u1: 'vref', u2: 'vt', y: 'err'}, {signs: '+-'}), C('KA', 'gain', {u: 'err', y: 'ka'}, {K: extra.Ka ?? 0.05}),
  C('F0', 'constant', {y: 'vf0'}, {value: vf0}), C('S', 'sum', {u1: 'vf0', u2: 'ka', y: 'vf'}, {signs: '++'}),
  C('VC', 'vcontrolled', {p: 'f1', n: '0', u: 'vf'}, {gain: 1})];

test('AVR desenhado: a partida pede o regime e o diagnóstico traz o valor esperado', async () => {
  const wrong = await run([...REGION, ...avr(1, Vph)]);
  assert.equal(wrong.ok, false);
  const d = wrong.diagnostics.find((x) => x.code === 'rms-control-init-command');
  assert.ok(d, JSON.stringify(wrong.diagnostics)); assert.equal(d.unit, 'V'); assert.ok(d.expected > 0 && d.value === 1 + 0.05 * (Vph - Vph) || Math.abs(d.value - 1) < 1e-6, JSON.stringify(d));
});
test('AVR desenhado: a tensão de campo sobe na falta e Tustin concorda com ode45', async () => {
  const probe = await run([...REGION, ...avr(1, Vph)]);
  const vf0 = probe.diagnostics.find((x) => x.code === 'rms-control-init-command').expected;
  const drawn = await run([...REGION, ...avr(vf0, Vph)], {tStop: 1.5, step: 0.002});
  assert.ok(drawn.ok, JSON.stringify(drawn.diagnostics));
  // sem AVR a fem fica constante
  const plain = await run(REGION, {tStop: 1.5, step: 0.002});
  const peakE = (r) => Math.max(...r.signals['G.Efd']), e0 = drawn.signals['G.Efd'][0];
  assert.ok(peakE(drawn) > e0 + 1e-4, 'a tensão de campo sobe na falta');
  assert.ok(Math.abs(plain.signals['G.Efd'].at(-1) - plain.signals['G.Efd'][0]) < 1e-9, 'sem AVR a fem fica constante');
  // a corrente de campo nominal reproduz o fluxo: Efd inicial igual à fem do fluxo
  near(drawn.signals['G.Efd'][0], plain.signals['G.Efd'][0], 1e-9);
  // ode45 concorda com o Tustin com o controlador desenhado
  const ref = await run([...REGION, ...avr(vf0, Vph)], {tStop: 1.5, method: 'ode45', maxStep: 0.002, relTol: 1e-9, absTol: 1e-11});
  near(drawn.signals['G.delta'].at(-1), ref.signals['G.delta'].at(-1), 5e-3, 'δ'); near(drawn.signals['G.Efd'].at(-1), ref.signals['G.Efd'].at(-1), 5e-3, 'Efd');
});
test('integrador no AVR: o regime fixa a saída do integrador e a referência precisa zerar a entrada', async () => {
  const pi = (vref) => [C('VM', 'voltmeter', {p: 'xa', n: '0', v: 'vt'}), C('VR', 'constant', {y: 'vref'}, {value: vref}), C('E', 'sum', {u1: 'vref', u2: 'vt', y: 'err'}, {signs: '+-'}),
    C('KP', 'gain', {u: 'err', y: 'kp'}, {K: 0.05}), C('I', 'integrator', {u: 'err', y: 'ki'}, {ki: 0.2}), C('S', 'sum', {u1: 'kp', u2: 'ki', y: 'vf'}, {signs: '++'}),
    C('VC', 'vcontrolled', {p: 'f1', n: '0', u: 'vf'}, {gain: 1})];
  const good = await run([...REGION, ...pi(Vph)], {tStop: 1, step: 0.005});
  assert.ok(good.ok, JSON.stringify(good.diagnostics));
  near(good.signals['G.Efd'].at(0), good.signals['G.Efd'].at(1), 1e-9);   // sem transitório de partida
  const bad = await run([...REGION, ...pi(Vph * 1.02)]);
  assert.ok(bad.diagnostics.some((d) => d.code === 'rms-control-reference'), JSON.stringify(bad.diagnostics));
});
test('recusas com o motivo: bloco sem modelo, elétrico fora da região, sensor fora da região', async () => {
  const codes = async (extra) => { const r = await run([...REGION, ...extra]); if (process.env.DBG) console.log(JSON.stringify(r.diagnostics)); return r.diagnostics.map((d) => d.code); };
  assert.ok((await codes([C('K', 'constant', {y: 'k'}, {value: 1}), C('DZ', 'deadzone', {u: 'k', y: 'z'}, {})])).includes('rms-control-unsupported'));
  assert.ok((await codes([C('R1', 'resistor', {p: 'xa', n: '0'}, {R: 10})])).includes('flow-boundary'), 'elétrico ligado à região, fora dela');
  assert.ok((await codes([C('R1', 'resistor', {p: 'q', n: '0'}, {R: 10})])).includes('rms-control-unsupported'), 'elétrico solto fora da região');
  assert.ok((await codes([C('VM', 'voltmeter', {p: 'zz', n: '0', v: 'v'}, {}), C('VC', 'vcontrolled', {p: 'f1', n: '0', u: 'v'}, {gain: 1})])).includes('rms-control-sensor'));
});

test('regulador de velocidade desenhado (queda e atraso da turbina em tf, torque no eixo): resposta e concordância Tustin × ode45', async () => {
  const w0 = 2 * Math.PI * 60 / 2;
  const gov = (T0, extra = []) => [C('SP', 'speed_sensor', {p: 'sh', w: 'w'}, {}), C('W0', 'constant', {y: 'wref'}, {value: w0}), C('E', 'sum', {u1: 'wref', u2: 'w', y: 'dw'}, {signs: '+-'}),
    C('KG', 'gain', {u: 'dw', y: 'kg'}, {K: 4000}), C('TB', 'tf', {u: 'kg', y: 'tb'}, {num: '[1]', den: '[0.5 1]'}), C('T0', 'constant', {y: 't0'}, {value: T0}),
    C('S', 'sum', {u1: 't0', u2: 'tb', y: 'tq'}, {signs: '++'}), C('TQ', 'shaft_torque', {p: 'sh', u: 'tq'}, {gain: 1}), ...extra];
  const probe = await run([...REGION, ...gov(1)]);
  const d = probe.diagnostics.find((x) => x.code === 'rms-control-init-command');
  assert.ok(d && d.unit === 'N·m', JSON.stringify(probe.diagnostics));
  const opts = {tStop: 1.5, step: 0.002};
  const r = await run([...REGION, ...gov(d.expected)], opts);
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  near(r.signals['G.Pm'][0], -WF.flowPm, 2e3, 'Pm inicial = potência do fluxo');
  assert.ok(Math.max(...r.signals['G.Pm'].map((v) => Math.abs(v - r.signals['G.Pm'][0]))) > 1e3, 'o regulador move a potência mecânica');
  const ref = await run([...REGION, ...gov(d.expected)], {tStop: 1.5, method: 'ode45', maxStep: 0.002, relTol: 1e-9, absTol: 1e-11});
  near(r.signals['G.delta'].at(-1), ref.signals['G.delta'].at(-1), 5e-3, 'δ'); near(r.signals['G.Pm'].at(-1) / 1e6, ref.signals['G.Pm'].at(-1) / 1e6, 5e-3, 'Pm');
});
