// Etapa C5 (parte 2): componente `equivalent_grid` (rede equivalente de Thévenin). Portas por perfil, compilação (fonte + R/L por fase + impedância de neutro para Z0 ≥ Z1) e
// conferência por simulação EMT contra as impedâncias de grid-equivalent.js: queda de tensão com carga, corrente de curto fase–terra por Zs e corrente de curto trifásica.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {gridBank} from '../assets/js/fastsim/model.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {componentPorts} from '../assets/js/editor/document.js';
import {compileMap, groupsOf, neutralCarry} from '../assets/js/editor/port-profile.js';
import {gridImpedances} from '../assets/js/editor/grid-equivalent.js';
import {C, makeLoader} from './helpers/harness.mjs';
import {diagramOf} from './helpers/diagram-builder.mjs';

const reg = createFastSimRegistry();
const dir = mkdtempSync(join(tmpdir(), 'eevl-c5b-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const ids = (params) => componentPorts(reg, {type: 'equivalent_grid', params}).map((p) => p.id).sort();

test('portas e mapas: convencional a b c n; unifilar S (b.e#ABC) e Sn', () => {
  assert.deepEqual(ids({}), ['a', 'b', 'c', 'n']);
  assert.deepEqual(ids({view: 'uni'}), ['S', 'Sn']);
  const p = componentPorts(reg, {type: 'equivalent_grid', params: {view: 'uni'}});
  assert.deepEqual([p[0].kind, p[0].domain, p[1].kind], ['bundle', 'b.e#ABC', 'electrical']);
  assert.deepEqual(compileMap('equivalent_grid', {view: 'uni'}, 'S'), {conductors: {A: 'a', B: 'b', C: 'c'}});
  assert.deepEqual(compileMap('equivalent_grid', {view: 'uni'}, 'Sn'), {pin: 'n'});
  assert.deepEqual(neutralCarry('equivalent_grid', {}, {view: 'uni'}), {n: 'Sn'});
  assert.equal(groupsOf('equivalent_grid', {view: 'uni'})[0].neutral.id, 'Sn');
});

const G = {Vn: 13800, Scc: 250e6, xr: 8, f: 60}, GI = {Vn: 13800, Scc: 250e6, xr: 8, fn: 60};
const comp = (extra = {}) => ({id: 'E', type: 'equivalent_grid', ports: {a: 'ta', b: 'tb', c: 'tc', n: '0'}, params: {...G, ...extra}});
test('compilação: fonte vsine3 e R, L por fase; Z0 = Z1 liga o neutro direto, Z0 > Z1 põe Zn entre o neutro interno e n', () => {
  const sym = gridBank(comp()), g = gridImpedances(GI);
  assert.deepEqual(sym.map((c) => c.type), ['vsine3', 'resistor', 'inductor', 'resistor', 'inductor', 'resistor', 'inductor']);
  assert.equal(sym[0].ports.n, '0'); assert.equal(sym[0].params.Vll, 13800);
  assert.ok(Math.abs(sym[1].params.R - g.Z1.R) < 1e-15 && Math.abs(sym[2].params.L - g.Z1.L) < 1e-15);
  const h = gridImpedances({...GI, z0z1: 3, xr0: 4}), out = gridBank(comp({z0z1: 3, xr0: 4}));
  assert.equal(out.length, 9, 'mais R e L de neutro');
  assert.equal(out[0].ports.n, 'E.nn'); const rn = out.find((c) => c.id === 'E_Rn'), ln = out.find((c) => c.id === 'E_Ln');
  assert.ok(Math.abs(rn.params.R - (h.Z0.R - h.Z1.R) / 3) < 1e-12 && Math.abs(ln.params.L - (h.Z0.L - h.Z1.L) / 3) < 1e-12);
  assert.equal(ln.ports.n, '0');
  assert.equal(gridBank(comp({xr: 0})).filter((c) => c.type === 'inductor').length, 0, 'rede resistiva: sem indutor');
});
test('erros: Z0 menor que Z1 (pede mútua), entradas inválidas e texto', () => {
  assert.throws(() => gridBank(comp({z0z1: 0.5})), /Z0 menor que Z1/);
  assert.throws(() => gridBank(comp({Scc: 0})), /Scc deve ser/);
  assert.throws(() => gridBank(comp({Vn: 'x'})), /Vn deve ser um número/);
});

// ---- EMT ----
const SIM = {tStop: 0.3, dt: 2e-5, decimation: 1};
const run = (d) => runModel({format: 'eevl-fastsim-model', version: 1, diagram: d, simulation: SIM}, {}, {loader});
const CYC = Math.round(1 / 60 / SIM.dt);
const rms = (a) => Math.sqrt(a.slice(-CYC).reduce((s, v) => s + v * v, 0) / CYC);
const str = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)]));
const meters = (names) => names.flatMap((n) => [C('PR' + n, 'probe', {u: n}, {name: n})]);

test('carga equilibrada R de 5 Ω: tensão de terminal = Vn/√3 · R/|R + Z1| (rms por fase), conferida pela simulação', async () => {
  const g = gridImpedances(GI), RL = 5, expect = (13800 / Math.sqrt(3)) * RL / Math.hypot(RL + g.Z1.R, g.Z1.X);
  const mk = (uni) => [C('E', 'equivalent_grid', uni ? {S: 'BS', Sn: '0'} : {a: 'ta', b: 'tb', c: 'tc', n: '0'}, {...str(G), ...(uni ? {view: 'uni'} : {})}),
    ...(uni ? [C('SX', 'demux', {u: 'BS', y1: 'ta', y2: 'tb', y3: 'tc'}, {n: 3, as: 'bundle', conductors: 'ABC'})] : []),
    ...['a', 'b', 'c'].flatMap((k) => [C('RL' + k, 'resistor', {p: 't' + k, n: 'q'}, {R: String(RL)}), C('VM' + k, 'voltmeter', {p: 't' + k, v: 'v' + k}, {output: true})]),
    C('RN', 'resistor', {p: 'q', n: '0'}, {R: '1e-3'}), ...meters(['va', 'vb', 'vc'])];
  const conv = (await run(diagramOf(reg, mk(false)))).signals, uni = (await run(diagramOf(reg, mk(true)))).signals;
  for (const k of ['va', 'vb', 'vc']) near(rms(conv[k]), expect, 2e-3, k);
  const F = Math.max(...conv.va.map(Math.abs));
  for (const n of ['va', 'vb', 'vc']) for (let k = 0; k < conv[n].length; k++) assert.ok(Math.abs(conv[n][k] - uni[n][k]) <= 1e-12 * F + 1e-9 * Math.abs(conv[n][k]), `${n}[${k}] uni × conv`);
});
function near(a, b, rel, msg = '') { assert.ok(Math.abs(a - b) <= rel * Math.max(Math.abs(a), Math.abs(b)), `${msg} ${a} vs ${b}`); }

for (const [name, extra] of [['Z0 = Z1', {}], ['Z0 = 3·Z1, X/R0 = 4', {z0z1: 3, xr0: 4}]]) {
  test(`falta fase–terra com Rf = 0,05 Ω (${name}): |Ia| = Vf/|Zs + Rf| com Zs = (Z0 + 2·Z1)/3`, async () => {
    const g = gridImpedances({...GI, ...extra}), Vf = 13800 / Math.sqrt(3), expect = Vf / Math.hypot(g.self.R + 0.05, g.self.X);
    const parts = [C('E', 'equivalent_grid', {a: 'ta', b: 'tb', c: 'tc', n: '0'}, str({...G, ...extra})), C('Rf', 'resistor', {p: 'f', n: '0'}, {R: '0.05'}), C('AM', 'ammeter', {p: 'ta', n: 'f', i: 'ia'}, {output: true}), C('Ob', 'resistor', {p: 'tb', n: '0'}, {R: '1e9'}), C('Oc', 'resistor', {p: 'tc', n: '0'}, {R: '1e9'}), ...meters(['ia'])];
    const S = (await run(diagramOf(reg, parts))).signals;
    near(rms(S.ia), expect, 3e-3, 'I de falta');
  });
}
test('falta trifásica com Rf = 0,05 Ω por fase (neutro de falta isolado): |I| = Vf/|Z1 + Rf|', async () => {
  const g = gridImpedances(GI), Vf = 13800 / Math.sqrt(3), expect = Vf / Math.hypot(g.Z1.R + 0.05, g.Z1.X);
  const parts = [C('E', 'equivalent_grid', {a: 'ta', b: 'tb', c: 'tc', n: '0'}, str(G)), ...['a', 'b', 'c'].flatMap((k) => [C('Rf' + k, 'resistor', {p: 'f' + k, n: 'q'}, {R: '0.05'}), C('AM' + k, 'ammeter', {p: 't' + k, n: 'f' + k, i: 'i' + k}, {output: true})]),
    C('RQ', 'resistor', {p: 'q', n: '0'}, {R: '1e6'}), ...meters(['ia', 'ib', 'ic'])];
  const S = (await run(diagramOf(reg, parts))).signals;
  for (const k of ['ia', 'ib', 'ic']) near(rms(S[k]), expect, 3e-3, k);
});
