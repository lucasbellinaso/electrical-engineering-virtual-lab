// Rede monofilar com retorno por terra (docs/SEP-MRT.md): linha a partir do condutor e do solo, neutros e perdas no aterramento no fluxo, e o exemplo do menu.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import * as c from '../assets/js/core/complex.js';
import {lineMatrices} from '../assets/js/editor/line-parameters.js';
import {earthReturnDepth, earthReturnResistance, overheadMatrices} from '../assets/js/editor/line-geometry.js';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {resolveComponents, runModel} from '../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {regionsOfState} from '../assets/js/editor/region-component.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {flowTables} from '../assets/js/editor/region-flow-model.js';
import {EXAMPLES} from '../experiments/fast-sim/examples.js';
import {C, makeLoader, nearAbs as near} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-mrt-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const W = 2 * Math.PI * 60, S3 = Math.sqrt(3), MILE = 1.609344, FT = 0.3048;
const WIRE = {Rc: 1.6, gmr: 1.3, diam: 6.4, hc: 8, rho: 500, fg: 60};

test('linha pelo condutor e pelo solo: as matrizes primitivas publicadas por Kersting (Distribution System Modeling and Analysis, linha de três fases e neutro)', () => {
  near(earthReturnDepth(100, 60), 850.6, 0.1); near(earthReturnResistance(60) * MILE, 0.0953, 1e-4);
  // fases 336,4 kcmil 26/7 e neutro 4/0 6/1, em pés: posições (0, 29), (2,5, 29), (7, 29) e neutro (4, 25); 100 Ω·m, 60 Hz
  const phase = (x) => ({x: x * FT, h: 29 * FT, R: 0.306 / MILE, gmr: 0.0244 * FT, r: 0.721 / 24 * FT}), wires = [phase(0), phase(2.5), phase(7), {x: 4 * FT, h: 25 * FT, R: 0.592 / MILE, gmr: 0.00814 * FT, r: 0.563 / 24 * FT}];
  const {R, L, P} = overheadMatrices(wires, {rho: 100, f: 60, shunt: true}), z = (i, j) => [R[i][j] * MILE, W * L[i][j] * MILE];
  for (const [i, j, r, x] of [[0, 0, 0.4013, 1.4133], [0, 1, 0.0953, 0.8515], [0, 2, 0.0953, 0.7266], [0, 3, 0.0953, 0.7524], [1, 2, 0.0953, 0.7802], [1, 3, 0.0953, 0.7865], [2, 3, 0.0953, 0.7674], [3, 3, 0.6873, 1.5465]]) { near(z(i, j)[0], r, 2e-4, `R${i}${j}`); near(z(i, j)[1], x, 5e-4, `X${i}${j}`); }
  // coeficientes de potencial em milha/µF; o livro arredonda a constante para 11,17689 (com ε0 atual, 11,1695)
  for (const [i, j, p] of [[0, 0, 84.56], [0, 2, 23.7147], [3, 3, 85.6659]]) near(P[i][j] / 1e6 / MILE / p, 11.1695 / 11.17689, 1e-4, `P${i}${j}`);
});

test('um ramal calculado pelo condutor é a linha trifásica com os outros condutores fora do circuito; valores inválidos são recusados', () => {
  const p = {...WIRE, input: 'geometry', len: 3, xc: [-1.1, 0.2, 1.4], hc: [9, 10, 9]}, full = lineMatrices(p), cut = lineMatrices({...p, input: 'matrix', Rm: full.R, Lm: full.L, Cm: full.C, len: 1, phases: 'AC'}), own = lineMatrices({...p, phases: 'AC'});
  for (const k of ['R', 'L', 'C']) own[k].forEach((r, i) => r.forEach((v, j) => near(v / cut[k][0][0], cut[k][i][j] / cut[k][0][0], 1e-10, k)));
  assert.deepEqual(lineMatrices({...p, phases: 'AC', xc: [-1.1, 1.4], hc: 9}), own);   // um valor por fase presente vale o mesmo que os três
  const one = lineMatrices({...WIRE, input: 'geometry', phases: 'B', len: 10}); near(one.R[0][0], 10 * (1.6 + 0.059218), 1e-4); near(W * one.L[0][0], 10 * 0.0753982 * Math.log(658.87 * Math.sqrt(500 / 60) / 1.3e-3), 1e-3);
  assert.equal(lineMatrices({...WIRE, input: 'geometry', model: 'series', phases: 'B', len: 10}).C, null);
  const bad = (x) => () => lineMatrices({...p, ...x});
  for (const x of [{rho: 0}, {gmr: 0}, {fg: -1}, {diam: 0}, {len: 0}, {Rc: -1}]) assert.throws(bad(x), {code: 'line-invalid-input'}, JSON.stringify(x));
  for (const x of [{xc: [0, 0, 1], hc: 9}, {xc: 3}, {xc: [1, 2]}, {hc: [9, 9]}, {hc: 0}, {hc: 1e-3}]) assert.throws(bad(x), {code: 'line-invalid-geometry'}, JSON.stringify(x));
  assert.throws(bad({input: 'foo'}), {code: 'line-invalid-input'}); assert.throws(bad({model: 'foo'}), {code: 'line-invalid-input'});
});

const pick = (set, net, s = '') => Object.fromEntries([...set.toLowerCase()].map((k) => [k + s, net + k]));
const flow = async (parts, o = {}) => {
  const n = normalizeRegion({id: 'S', rect: {x: 0, y: 0, w: 800, h: 400}, members: parts.map((p) => p.id), Sbase: 1e5, representation: 'abc', mode: 'steady', analysis: 'power-flow', ...o}); assert.deepEqual(n.diagnostics, []);
  return {region: n.region, r: await solveRegionFlow(await resolveComponents({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}}, {}, {loader}), n.region)};
};
const LEN = 20, RT = 5, RC = 20, plate = (p) => ({inputMode: 'plate', phases: 'A', view: 'uni', ...p});
const NET = [C('EQ', 'equivalent_grid', {...pick('ABC', 'g'), n: '0'}, {Vn: 13800, Scc: 100e6, xr: 8}),
  C('TI', 'transformer3ph', {A: 'ga', B: 'gb', a: 'ma', n: 'nt'}, plate({conn1: 'D', conn2: 'Y', Snom: 5e4, Vn1: 13800, Vn2: 34500, zpct: 4, xr: 3})), C('RT', 'resistor', {p: 'nt', n: '0'}, {R: RT}),
  C('L', 'line', {a: 'ma', a2: 'xa'}, {...WIRE, phases: 'A', grounding: 'solid', lineModel: 'series', input: 'geometry', len: LEN}),
  C('TD', 'transformer3ph', {A: 'xa', N: 'nc', a: 'la', n: '0'}, plate({conn1: 'Y', conn2: 'Y', Snom: 15e3, Vn1: 34500, Vn2: 380, zpct: 3, xr: 1.5})), C('RC', 'resistor', {p: '0', n: 'nc'}, {R: RC})];
const LOAD = C('CP', 'cpl_ac3', {a: 'la', n: '0'}, {phases: 'A', conn: 'Y', angle: 'int', pqmode: 'pq', P: 8e3, Q: 3e3, Vn: 380, Imax: 1e4, Vmin: 20});

test('fluxo de uma MRT: o laço escrito à mão, a tensão de cada neutro e a perda no aterramento fora da carga, em cada método e representação', async () => {
  // laço único referido a 19,9 kV: rede (duas fases), isolamento, linha com retorno pela terra, consumidor e os dois aterramentos
  const V0 = 34500 / S3, k = V0 / 13800, z = (S, pct, xr) => { const m = pct / 100 * V0 * V0 / S, R = m / Math.hypot(1, xr); return c.make(R, R * xr); }, zs = 13800 ** 2 / 100e6 / Math.hypot(1, 8);
  const Z = [c.scale(c.make(zs, 8 * zs), 2 * k * k), z(5e4, 4, 3), c.make(LEN * (1.6 + earthReturnResistance(60)) + RT + RC, LEN * W * 2e-4 * Math.log(earthReturnDepth(500, 60) / 1.3e-3)), z(15e3, 3, 1.5)].reduce(c.add);
  let V = c.make(V0), I; for (let n = 0; n < 60; n++) { I = c.div(c.make(8e3, -3e3), c.conj(V)); V = c.sub(c.make(V0), c.mul(Z, I)); }
  for (const o of [{}, {solver: {method: 'sweep'}}, {representation: '012'}]) {
    const {r, region} = await flow([...NET, LOAD], o); assert.ok(r.ok, JSON.stringify(r.diagnostics));
    near(r.buses.find((b) => b.pins.includes('CP.a')).phases[0].V / (c.abs(V) * 380 / 34500), 1, 1e-6);
    assert.deepEqual(r.neutrals.map((q) => [q.id, q.bus]), [['TI.n', 'TI.a'], ['TD.N', 'L.a2']]);
    for (const [q, R] of [[r.neutrals[0], RT], [r.neutrals[1], RC]]) { near(q.I / c.abs(I), 1, 1e-4); near(q.V / q.I / R, 1, 1e-9); }
    const t = r.totals; near(t.ground.P / ((RT + RC) * c.abs(I) ** 2), 1, 2e-4); near(t.load.P, 8e3, 1e-6);
    for (const x of ['P', 'Q']) near((t.source[x] - t.load[x] - t.loss[x] - t.ground[x]) / 8e3, 0, 1e-7);
    const table = flowTables(region, r); assert.deepEqual(table.neutrals.map((q) => q.name), ['TI.n', 'TD.N']); assert.equal(table.units.Vn, 'V'); near(Number(table.neutrals[1].Vn), RC * c.abs(I), 1e-2);
  }
});

test('curto fase-terra no fim da MRT: V/Z, e a elevação de potencial dos aterramentos', async () => {
  const {r} = await flow([...NET, C('F', 'fault', {a: 'xa', n: 'nc'}, {phases: 'A', faultType: 'ag', Rf: 1e-3, Rg: 0})], {analysis: 'short-circuit'}); assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const V0 = 34500 / S3, k = V0 / 13800, m = 0.04 * V0 * V0 / 5e4 / Math.hypot(1, 3), zs = 13800 ** 2 / 100e6 / Math.hypot(1, 8);
  const Z = [c.scale(c.make(zs, 8 * zs), 2 * k * k), c.make(m, 3 * m), c.make(LEN * (1.6 + earthReturnResistance(60)) + RT + RC, LEN * W * 2e-4 * Math.log(earthReturnDepth(500, 60) / 1.3e-3))].reduce(c.add), I = V0 / c.abs(Z);
  near(r.faults[0].phases[0].I / I, 1, 1e-4); near(r.neutrals.find((q) => q.id.startsWith('TD')).V / (RC * I), 1, 1e-4);
});

test('o que é aterramento: só entre neutro e terra; o resistor de uma fase à terra continua carga, e sem neutros não há tabela', async () => {
  const grid = NET[0], {r} = await flow([grid, C('R', 'resistor', {p: 'ga', n: 'x'}, {R: 1e3}), C('R2', 'resistor', {p: 'x', n: '0'}, {R: 1e3})]); assert.ok(r.ok, JSON.stringify(r.diagnostics));
  assert.equal(r.neutrals, undefined); assert.equal(r.totals.ground, undefined); near(r.totals.load.P / ((13800 / S3) ** 2 / 2e3), 1, 1e-3);
  // dois elementos em série no aterramento, e um neutro sem corrente
  const chain = [...NET.slice(0, 2), C('RT', 'resistor', {p: 'nt', n: 'm'}, {R: 3}), C('LT', 'inductor', {p: 'm', n: '0'}, {L: 0.01, rpar: 0}), C('Z', 'resistor', {p: 'ma', n: '0'}, {R: 4e4})], s = (await flow(chain)).r; assert.ok(s.ok, JSON.stringify(s.diagnostics));
  const I = s.neutrals[0].I; near(s.neutrals[0].V / I, Math.hypot(3, W * 0.01), 1e-6); near(s.totals.ground.P / (3 * I * I), 1, 1e-6); near(s.totals.ground.Q / (W * 0.01 * I * I), 1, 1e-6); near(s.totals.load.P / (4e4 * I * I), 1, 1e-6);
});

const text = readFileSync(new URL('../experiments/fast-sim/examples/swer-line.evlm', import.meta.url), 'utf8');
test('exemplo da MRT: registrado nos três idiomas, sem avisos, e no tempo o neutro chega ao valor do fluxo', async () => {
  assert.ok(EXAMPLES.some((e) => e.id === 'swer-line' && e.format === 'text'));
  const loc = JSON.parse(readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8')); for (const l of ['pt-BR', 'en', 'es']) assert.ok(loc[l]['example.name.swer-line'], l);
  const {view} = createEvlmDocument(text), model = view.model; assert.deepEqual(view.problems, {syntax: [], validation: [], engine: []});
  const r = await solveRegionFlow(await resolveComponents(model, {}, {loader}), regionsOfState(model.diagram).regions[0]); assert.ok(r.ok); assert.deepEqual(r.diagnostics, []);
  const {t, signals} = await runModel(model, {}, {loader}), n = Math.round(3 / 60 / (t[1] - t[0])), v = signals.v_neutro_2.slice(-n);
  near(Math.sqrt(v.reduce((s, x) => s + x * x, 0) / n) / r.neutrals.find((q) => q.id === 'TD2.N').V, 1, 6e-3);
});
