// Etapa C5 (parte 3): componente `fault` (falta trifásica comandada no tempo). Portas por perfil, compilação (chaves, resistências, terra) e conferência EMT contra
// as correntes de falta analíticas de grid-equivalent.js: trifásica, fase–terra, fase–fase, e a eliminação em t_off.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {faultBank} from '../assets/js/fastsim/model.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {componentPorts} from '../assets/js/editor/document.js';
import {compileMap, neutralCarry} from '../assets/js/editor/port-profile.js';
import {gridImpedances} from '../assets/js/editor/grid-equivalent.js';
import {C, makeLoader} from './helpers/harness.mjs';
import {diagramOf} from './helpers/diagram-builder.mjs';

const reg = createFastSimRegistry();
const dir = mkdtempSync(join(tmpdir(), 'eevl-flt-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const ids = (params) => componentPorts(reg, {type: 'fault', params}).map((p) => p.id).sort();

test('portas e mapas: convencional a b c n; unifilar F (b.e#ABC) e Fn', () => {
  assert.deepEqual(ids({}), ['a', 'b', 'c', 'n']);
  assert.deepEqual(ids({view: 'uni'}), ['F', 'Fn']);
  assert.deepEqual(compileMap('fault', {view: 'uni'}, 'F'), {conductors: {A: 'a', B: 'b', C: 'c'}});
  assert.deepEqual(compileMap('fault', {view: 'uni'}, 'Fn'), {pin: 'n'});
  assert.deepEqual(neutralCarry('fault', {}, {view: 'uni'}), {n: 'Fn'});
});

const flt = (params) => ({id: 'F1', type: 'fault', ports: {a: 'ta', b: 'tb', c: 'tc', n: '0'}, params});
test('compilação: uma chave e um resistor por fase envolvida; Rg só nos tipos com terra; chave de abertura só com t_off > t_on', () => {
  const count = (o, t) => o.filter((c) => c.type === t).length;
  let o = faultBank(flt({faultType: 'ag', Rf: 0.05, Rg: 0.1, t_on: 0.1, t_off: -1}));
  assert.deepEqual([count(o, 'switch'), count(o, 'switch_nc'), count(o, 'resistor'), count(o, 'step')], [1, 0, 2, 1]);
  o = faultBank(flt({faultType: 'bc', Rf: 0.05, Rg: 0.1, t_on: 0.1, t_off: 0.2}));
  assert.deepEqual([count(o, 'switch'), count(o, 'switch_nc'), count(o, 'resistor'), count(o, 'step')], [2, 2, 2, 2], 'fase–fase não toca a terra');
  o = faultBank(flt({faultType: 'abcg', Rf: 0.05, Rg: 0.1, t_on: 0.1, t_off: 0.2}));
  assert.equal(count(o, 'resistor'), 4);
  assert.equal(faultBank({id: 'X', type: 'resistor', params: {}, ports: {}}).length, 1, 'outro tipo passa direto');
  assert.throws(() => faultBank(flt({faultType: 'zz'})), /faultType inválido/);
  assert.throws(() => faultBank(flt({faultType: 'ag', Rg: 0})), /Rg > 0/);
  assert.throws(() => faultBank(flt({Rf: 'x'})), /Rf deve ser um número/);
});

// ---- EMT: rede equivalente 13,8 kV, 250 MVA, X/R 8 com falta em t_on, eliminada em t_off ----
const GI = {Vn: 13800, Scc: 250e6, xr: 8, fn: 60}, SIM = {tStop: 0.4, dt: 2e-5, decimation: 1};
const g = gridImpedances(GI), Vf = 13800 / Math.sqrt(3), CYC = Math.round(1 / 60 / SIM.dt);
const run = (d) => runModel({format: 'eevl-fastsim-model', version: 1, diagram: d, simulation: SIM}, {}, {loader});
const win = (a, t1) => a.slice(Math.round(t1 / SIM.dt) - CYC, Math.round(t1 / SIM.dt));
const rms = (a) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
const near = (a, b, rel, msg) => assert.ok(Math.abs(a - b) <= rel * Math.max(Math.abs(a), Math.abs(b)), `${msg}: ${a} vs ${b}`);
const model = (params, uni = false) => [
  C('E', 'equivalent_grid', {a: 'sa', b: 'sb', c: 'sc', n: '0'}, {Vn: '13800', Scc: '250e6', xr: '8', f: '60'}),
  ...(uni ? [C('AMa', 'ammeter', {p: 'sa', n: 'ta', i: 'ia'}, {output: true}), C('AMb', 'ammeter', {p: 'sb', n: 'tb', i: 'ib'}, {output: true}), C('AMc', 'ammeter', {p: 'sc', n: 'tc', i: 'ic'}, {output: true}),
    C('SX', 'mux', {u1: 'ta', u2: 'tb', u3: 'tc', y: 'BF'}, {n: 3, as: 'bundle', conductors: 'ABC'}), C('F1', 'fault', {F: 'BF', Fn: '0'}, {...params, view: 'uni'})]
    : [C('AMa', 'ammeter', {p: 'sa', n: 'ta', i: 'ia'}, {output: true}), C('AMb', 'ammeter', {p: 'sb', n: 'tb', i: 'ib'}, {output: true}), C('AMc', 'ammeter', {p: 'sc', n: 'tc', i: 'ic'}, {output: true}),
      C('F1', 'fault', {a: 'ta', b: 'tb', c: 'tc', n: '0'}, params)]),
  ...['a', 'b', 'c'].map((k) => C('Ld' + k, 'resistor', {p: 't' + k, n: '0'}, {R: '1e9'})),   // leakage: no phase is left floating while the fault is open
  ...['ia', 'ib', 'ic'].map((n) => C('PR' + n, 'probe', {u: n}, {name: n}))];
const cases = [
  ['abc', {Rf: '0.05'}, (S) => { const e = Vf / Math.hypot(g.Z1.R + 0.05, g.Z1.X); for (const k of ['ia', 'ib', 'ic']) near(rms(win(S[k], 0.3)), e, 4e-3, k); }],
  ['abcg', {Rf: '0.05', Rg: '1e-4'}, (S) => { const e = Vf / Math.hypot(g.Z1.R + 0.05, g.Z1.X); for (const k of ['ia', 'ib', 'ic']) near(rms(win(S[k], 0.3)), e, 5e-3, k); }],
  ['ag', {Rf: '0.02', Rg: '0.03'}, (S) => { near(rms(win(S.ia, 0.3)), Vf / Math.hypot(g.self.R + 0.05, g.self.X), 4e-3, 'ia'); assert.ok(rms(win(S.ib, 0.3)) < 1e-3 * rms(win(S.ia, 0.3)) + 1e-6); }],
  ['bc', {Rf: '0.05'}, (S) => { const e = 13800 / Math.hypot(2 * (g.Z1.R + 0.05), 2 * g.Z1.X); near(rms(win(S.ib, 0.3)), e, 4e-3, 'ib'); near(rms(win(S.ic, 0.3)), e, 4e-3, 'ic'); assert.ok(rms(win(S.ia, 0.3)) < 1e-3 * e); }],
];
for (const [type, extra, check] of cases) {
  test(`falta ${type} em t = 0,05 s, eliminada em 0,31 s: corrente de falta analítica no regime e corrente nula depois`, async () => {
    const S = (await run(diagramOf(reg, model({faultType: type, t_on: '0.05', t_off: '0.31', ...extra})))).signals;
    check(S);
    for (const k of ['ia', 'ib', 'ic']) assert.ok(rms(win(S[k], 0.4)) < 1e-3 * Vf / g.Z1.X + 1e-3, `${k} sem falta depois de t_off`);
    assert.ok(rms(win(S.ia, 0.04)) < 1e-3, 'sem falta antes de t_on');
  });
}
test('perfil unifilar = convencional (mesma falta fase–terra, mesmas correntes)', async () => {
  const p = {faultType: 'ag', Rf: '0.02', Rg: '0.03', t_on: '0.05', t_off: '-1'};
  const a = (await run(diagramOf(reg, model(p)))).signals, b = (await run(diagramOf(reg, model(p, true)))).signals;
  const F = Math.max(...a.ia.map(Math.abs));
  for (const n of ['ia', 'ib', 'ic']) for (let k = 0; k < a[n].length; k++) assert.ok(Math.abs(a[n][k] - b[n][k]) <= 1e-9 * F + 1e-9 * Math.abs(a[n][k]), `${n}[${k}]`);
});

test('perfil unifilar: com Fn aterrado a falta fase–terra circula pelo retorno; com Fn aberto a corrente de terra some (só fugas)', async () => {
  const p = {faultType: 'ag', Rf: '0.02', Rg: '0.03', t_on: '0.05', t_off: '-1'};
  const open = model(p, true).map((c) => (c.id === 'F1' ? {...c, ports: {F: 'BF'}} : c));
  const closed = (await run(diagramOf(reg, model(p, true)))).signals, opened = (await run(diagramOf(reg, open))).signals;
  const e = Vf / Math.hypot(g.self.R + 0.05, g.self.X);
  near(rms(win(closed.ia, 0.3)), e, 4e-3, 'Fn aterrado');
  assert.ok(rms(win(opened.ia, 0.3)) < 1e-4 * e, `Fn aberto: ${rms(win(opened.ia, 0.3))}`);
});
