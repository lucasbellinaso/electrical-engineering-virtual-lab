// Impedância de falta RL (revisão da PR 635): Rf + Lf por fase e Rg + Lg no retorno comum. Regime contra a solução fasorial; transitório contra a resposta exata de um circuito RL; eliminação no zero de
// corrente sem sobretensão artificial, nos três modos de eventos; Lf = Lg = 0 não acrescenta elemento algum.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {faultBank} from '../assets/js/fastsim/model.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {gridImpedances} from '../assets/js/editor/grid-equivalent.js';
import {C, makeLoader} from './helpers/harness.mjs';
import {diagramOf} from './helpers/diagram-builder.mjs';

const reg = createFastSimRegistry(), dir = mkdtempSync(join(tmpdir(), 'eevl-frl-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const DT = 2e-5, W = 2 * Math.PI * 60, CYC = Math.round(1 / 60 / DT), g = gridImpedances({Vn: 13800, Scc: 250e6, xr: 8, fn: 60}), Vf = 13800 / Math.sqrt(3), Vpk = Vf * Math.SQRT2, PH = ['a', 'b', 'c'];
const run = async (parts, tStop, ev = {}) => (await runModel({format: 'eevl-fastsim-model', version: 1, diagram: diagramOf(reg, parts), simulation: {tStop, dt: DT, decimation: 1, ...ev}}, {}, {loader})).signals;
const net = (fault, extra = [], load = '1e9') => [C('E', 'equivalent_grid', {a: 'sa', b: 'sb', c: 'sc', n: '0'}, {Vn: '13800', Scc: '250e6', xr: '8', f: '60'}), C('F1', 'fault', {a: 'ta', b: 'tb', c: 'tc', n: '0', ...(fault.control ? {cmd: 'cmd'} : {})}, fault), ...extra,
  ...PH.flatMap((k) => [C('A' + k, 'ammeter', {p: 's' + k, n: 't' + k, i: 'i' + k}, {output: true}), C('V' + k, 'voltmeter', {p: 't' + k, v: 'v' + k}, {output: true}), C('R' + k, 'resistor', {p: 't' + k, n: '0'}, {R: load}), C('Pi' + k, 'probe', {u: 'i' + k}, {name: 'i' + k}), C('Pv' + k, 'probe', {u: 'v' + k}, {name: 'v' + k})])];
const rms = (a, t1) => { const w = a.slice(Math.round(t1 / DT) - CYC, Math.round(t1 / DT)); return Math.sqrt(w.reduce((s, v) => s + v * v, 0) / w.length); };
const peak = (a, t0, t1) => a.slice(Math.round(t0 / DT), Math.round(t1 / DT)).reduce((m, x) => Math.max(m, Math.abs(x)), 0);
const near = (a, b, rel, msg) => assert.ok(Math.abs(a - b) <= rel * Math.max(Math.abs(a), Math.abs(b)), `${msg}: ${a} vs ${b}`);
const Z = {Rf: 0.3, Lf: 1.5e-3, Rg: 0.2, Lg: 2.5e-3}, P = Object.fromEntries(Object.entries(Z).map(([k, v]) => [k, String(v)]));

test('compilação: um indutor por caminho com L > 0; zero não acrescenta elemento; negativo é recusado', () => {
  const bank = (params) => faultBank({id: 'F', type: 'fault', params, ports: {a: 'a', b: 'b', c: 'c', n: 'z', cmd: 'u'}}), L = (o) => o.filter((c) => c.type === 'inductor').map((c) => c.id);
  assert.deepEqual(bank({Lf: 0, Lg: 0}), bank({}));
  assert.deepEqual(L(bank({faultType: 'bcg', ...Z})).sort(), ['F_Lb', 'F_Lc', 'F_Lg']); assert.deepEqual(L(bank({faultType: 'bc', ...Z})), ['F_Lb', 'F_Lc']);
  assert.deepEqual(L(bank({control: 'vector', ...Z})).sort(), ['F_La', 'F_Lb', 'F_Lc', 'F_Lg']);
  const o = bank({faultType: 'ag', Rg: 0, Lg: 1e-3}), lg = o.find((c) => c.id === 'F_Lg'); assert.deepEqual([lg.ports.p, lg.ports.n], ['F.f', 'z'], 'Rg = 0: só Lg no retorno');
  for (const k of ['Lf', 'Lg']) assert.throws(() => bank({[k]: -1e-3}), new RegExp(`${k} deve ser ≥ 0`));
});

const mag = (R, X) => Math.hypot(R, X), xf = W * Z.Lf, xg = W * Z.Lg;
for (const [faultType, phase, want] of [
  ['ag', 'ia', Vf / mag(g.self.R + Z.Rf + Z.Rg, g.self.X + xf + xg)],
  ['bc', 'ib', 13800 / mag(2 * (g.Z1.R + Z.Rf), 2 * (g.Z1.X + xf))],
  ['abc', 'ic', Vf / mag(g.Z1.R + Z.Rf, g.Z1.X + xf)],
  ['abcg', 'ib', Vf / mag(g.Z1.R + Z.Rf, g.Z1.X + xf)],   // equilibrada: Rg e Lg não conduzem
]) test(`regime da falta ${faultType} com Rf + jωLf e Rg + jωLg = solução fasorial, por tempo e por comando vetorial`, async () => {
  near(rms((await run(net({...P, faultType, t_on: '0.02'}), 0.3))[phase], 0.3), want, 4e-3, faultType);
  const on = ['a', 'b', 'c'].map((k) => (faultType.replace(/g$/, '').includes(k) ? '1' : '0')).concat(/g$/.test(faultType) ? '1' : '0');
  const cmd = [...on.map((v, k) => C(`K${k}`, 'constant', {y: `q${k}`}, {value: v})), C('CV', 'mux', {u1: 'q0', u2: 'q1', u3: 'q2', u4: 'q3', y: 'cmd'}, {n: 4})];
  near(rms((await run(net({...P, control: 'vector'}, cmd), 0.3))[phase], 0.3), want, 4e-3, `${faultType} vetorial`);
});

test('transitório: falta fase–terra numa fonte CC ideal = V/R·(1 − e^(−tR/L)) com R = Rf + Rg e L = Lf + Lg', async () => {
  const S = await run([C('E', 'vdc', {p: 'x', n: '0'}, {V: '100'}), C('A', 'ammeter', {p: 'x', n: 'a', i: 'i'}, {output: true}), C('P', 'probe', {u: 'i'}, {name: 'i'}), C('Rb', 'resistor', {p: 'b', n: '0'}, {R: '1e9'}), C('Rc', 'resistor', {p: 'c', n: '0'}, {R: '1e9'}),
    C('F', 'fault', {a: 'a', b: 'b', c: 'c', n: '0'}, {...P, faultType: 'ag', t_on: '0'})], 0.04);
  const R = Z.Rf + Z.Rg, L = Z.Lf + Z.Lg, k0 = S.i.findIndex((x) => x > 1e-3) - 1;   // a amostra em que a falta fecha
  assert.ok(k0 <= 1); for (const k of [10, 100, 400, 1000, 1900]) near(S.i[k0 + k], 100 / R * (1 - Math.exp(-k * DT * R / L)), 1e-4, `k = ${k}`);
});

for (const ev of [{}, {switchingEvents: true}, {switchingEvents: true, diodeLocalization: 'precise'}]) test(`eliminação com Lf e Lg no zero de corrente, sem sobretensão artificial (${JSON.stringify(ev)})`, async () => {
  for (const faultType of ['ag', 'bc', 'bcg', 'abcg']) {
    const S = await run(net({...P, faultType, t_on: '0.03', t_off: '0.094'}, [], '100'), 0.18, ev), k = faultType[0] === 'b' ? 'b' : 'a';
    assert.ok(Math.abs(S['i' + k][Math.round(0.09404 / DT)]) > 100, 'a corrente segue depois de t_off');
    for (const q of PH) { assert.ok(peak(S['v' + q], 0.09, 0.18) < 1.15 * Vpk, `${faultType} v${q}: ${peak(S['v' + q], 0.09, 0.18) / Vpk}`); near(peak(S['i' + q], 0.15, 0.18), Vpk / 100, 0.02, `${faultType} i${q}`); }
  }
});
