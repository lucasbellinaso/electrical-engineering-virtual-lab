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
test('compilação: Rf é a resistência do caminho de cada fase envolvida; Rg só nos tipos com terra; par de SCRs por fase só com t_off > t_on', () => {
  const count = (o, t) => o.filter((c) => c.type === t).length, kinds = (o) => ['switch', 'thyristor', 'resistor', 'step', 'sum'].map((t) => count(o, t));
  const base = {Rf: 0.05, Rg: 0.1, t_on: 0.1, t_off: -1};
  let o = faultBank(flt({...base, faultType: 'ag'}));
  assert.deepEqual(kinds(o), [1, 0, 1, 1, 0]);
  const sw = o.find((c) => c.type === 'switch'); assert.deepEqual([sw.params.Ron, sw.ports.p, sw.ports.n], ['0.05', 'ta', 'F1.f'], 'sem resistência escondida em série com Rf');
  assert.deepEqual(kinds(faultBank(flt({...base, faultType: 'ag', t_off: 0.1}))), [1, 0, 1, 1, 0], 't_off = t_on: nunca eliminada');
  o = faultBank(flt({...base, faultType: 'bc', t_off: 0.2}));
  assert.deepEqual(kinds(o), [2, 4, 0, 3, 2], 'fase–fase não toca a terra');
  assert.equal(o.some((c) => Object.values(c.ports).includes('0')), false);
  assert.deepEqual(kinds(faultBank(flt({...base, faultType: 'abcg', t_off: 0.2}))), [3, 6, 1, 3, 2]);
  o = faultBank(flt({...base, faultType: 'ag', Rg: 0}));
  assert.deepEqual([kinds(o), o.find((c) => c.type === 'switch').ports.n], [[1, 0, 0, 1, 0], '0'], 'Rg = 0: o nó de falta é o pino n');
  assert.equal(faultBank({id: 'X', type: 'resistor', params: {}, ports: {}}).length, 1, 'outro tipo passa direto');
  for (const t of ['zz', 'a', 'ba']) assert.throws(() => faultBank(flt({faultType: t})), /faultType inválido/);
  assert.throws(() => faultBank(flt({faultType: 'ag', Rg: -1})), /Rg deve ser ≥ 0/);
  assert.throws(() => faultBank(flt({Rf: 0})), /Rf deve ser > 0/);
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

test('perfil unifilar da rede e da falta: com Sn aterrado a falta fase–terra circula; com Sn aberto só restam as fugas', async () => {
  const p = {faultType: 'ag', Rf: '0.02', Rg: '0.03', t_on: '0.05', t_off: '-1'};
  const mk = (grounded) => [C('E', 'equivalent_grid', {S: 'BS', ...(grounded ? {Sn: '0'} : {})}, {view: 'uni'}), C('SG', 'demux', {u: 'BS', y1: 'sa', y2: 'sb', y3: 'sc'}, {n: 3, as: 'bundle', conductors: 'ABC'}),
    ...model(p, true).filter((c) => c.id !== 'E')];
  const e = Vf / Math.hypot(g.self.R + 0.05, g.self.X), of = async (on) => rms(win((await run(diagramOf(reg, mk(on)))).signals.ia, 0.3));
  near(await of(true), e, 4e-3, 'Sn aterrado');
  const open = await of(false); assert.ok(open < 1e-4 * e, `Sn aberto: ${open}`);
});
test('falta com terra sem o retorno (n ou Fn aberto) é recusada com o nome da falta; sem terra o pino é opcional', async () => {
  const cut = (parts) => parts.map((c) => (c.id === 'F1' ? {...c, ports: Object.fromEntries(Object.entries(c.ports).filter(([k]) => k !== 'n' && k !== 'Fn'))} : c));
  for (const uni of [false, true]) {
    for (const faultType of ['ag', 'abcg', 'bcg']) for (const Rg of ['0', '0.05']) await assert.rejects(() => run(diagramOf(reg, cut(model({faultType, Rg}, uni)))), new RegExp('F1\\.n: porta não conectada'));
    for (const faultType of ['bc', 'abc']) {
      const S = (await run(diagramOf(reg, cut(model({faultType, Rf: '0.05', t_on: '0.05'}, uni))))).signals;
      near(rms(win(S.ib, 0.3)), faultType === 'bc' ? 13800 / Math.hypot(2 * (g.Z1.R + 0.05), 2 * g.Z1.X) : Vf / Math.hypot(g.Z1.R + 0.05, g.Z1.X), 4e-3, faultType);
    }
  }
});

test('parâmetros por expressão (variável e conta) valem como o número', async () => {
  const num = {faultType: 'ag', Rf: '0.02', Rg: '0.03', t_on: '0.05', t_off: '-1'}, exp = {...num, Rf: 'Rfalta/2', t_on: '3/60'};
  const go = (p, vars) => runModel({format: 'eevl-fastsim-model', version: 1, diagram: diagramOf(reg, model(p)), simulation: {...SIM, tStop: 0.1}, ...(vars ? {scripts: {init: 'Rfalta = 0.04;'}} : {})}, {}, {loader});
  const a = (await go(num)).signals.ia, b = (await go(exp, true)).signals.ia;
  assert.ok(Math.max(...a.map(Math.abs)) > 1e4);
  for (let k = 0; k < a.length; k++) assert.ok(Math.abs(a[k] - b[k]) <= 1e-6 * 3e4, `ia[${k}]`);
});

// Eliminação no zero de corrente: a carga de 100 Ω por fase mede a sobretensão; cortar a corrente em t_off (indutância de 2 mH) dava 4,8e5 V nesta rede de 11,3 kV de pico por fase.
const loaded = (faultType) => [C('E', 'equivalent_grid', {a: 'sa', b: 'sb', c: 'sc', n: '0'}, {}), C('F1', 'fault', {a: 'ta', b: 'tb', c: 'tc', n: '0'}, {faultType, t_on: '0.05', t_off: '0.114', Rf: '0.02', Rg: '0.02'}),
  ...['a', 'b', 'c'].flatMap((k) => [C('VM' + k, 'voltmeter', {p: 't' + k, v: 'v' + k}, {output: true}), C('AF' + k, 'ammeter', {p: 's' + k, n: 't' + k, i: 'i' + k}, {output: true}), C('RL' + k, 'resistor', {p: 't' + k, n: '0'}, {R: '100'}),
    C('Pv' + k, 'probe', {u: 'v' + k}, {name: 'v' + k}), C('Pi' + k, 'probe', {u: 'i' + k}, {name: 'i' + k})])];
for (const events of [{}, {switchingEvents: true}, {switchingEvents: true, diodeLocalization: 'precise'}]) for (const type of ['ag', 'bc', 'bcg', 'abc', 'abcg']) {
  test(`eliminação da falta ${type} no zero de corrente, sem sobretensão artificial (${JSON.stringify(events)})`, async () => {
    const S = (await runModel({format: 'eevl-fastsim-model', version: 1, diagram: diagramOf(reg, loaded(type)), simulation: {tStop: 0.2, dt: 2e-5, decimation: 1, ...events}}, {}, {loader})).signals;
    const peak = (a, t0, t1) => a.slice(Math.round(t0 / SIM.dt), Math.round(t1 / SIM.dt)).reduce((m, x) => Math.max(m, Math.abs(x)), 0), Vpk = Vf * Math.SQRT2;
    for (const k of ['a', 'b', 'c']) {
      assert.ok(peak(S['v' + k], 0.1, 0.2) < 1.05 * Vpk, `v${k}: ${peak(S['v' + k], 0.1, 0.2)}`);
      near(peak(S['i' + k], 0.17, 0.2), Vpk / 100, 0.02, `i${k} volta à carga`);
    }
    const inFault = type[0] === 'b' ? 'b' : 'a';
    assert.ok(peak(S['i' + inFault], 0.1141, 0.1143) > 1e3, 'a corrente de falta segue depois de t_off, até o zero');
  });
}
