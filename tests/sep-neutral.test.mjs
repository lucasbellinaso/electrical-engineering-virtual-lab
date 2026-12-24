// Condutor de neutro na linha (docs/SEP-NEUTRAL.md): `neutral` = wire (quarto condutor, pinos pn e qn) e grounded (multiaterrado, reduzido por Kron), nos dados por matriz e por condutores.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import * as c from '../assets/js/core/complex.js';
import {lineMatrices} from '../assets/js/editor/line-parameters.js';
import {resolveComponents, runModel} from '../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {portSpecs} from '../assets/js/fastsim/model.js';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {portsOf} from '../assets/js/editor/document.js';
import {groupsOf} from '../assets/js/editor/port-profile.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {flowTables} from '../assets/js/editor/region-flow-model.js';
import {C, makeLoader, nearAbs as near} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-neutral-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const W = 2 * Math.PI * 60, S3 = Math.sqrt(3), MILE = 1.609344, FT = 0.3048;
// a linha de Kersting: fases 336,4 kcmil 26/7 e neutro 4/0 6/1, em (0, 2,5, 7; 29) e (4; 25) pés
const GEO = {input: 'geometry', Rc: 0.306 / MILE, gmr: 0.0244 * FT * 1e3, diam: 0.721 * 25.4, xc: [0, 2.5 * FT, 7 * FT], hc: 29 * FT, Rn: 0.592 / MILE, gmrn: 0.00814 * FT * 1e3, diamn: 0.563 * 25.4, xn: 4 * FT, hn: 25 * FT, rho: 100, fg: 60};
const pick = (set, net, s = '') => Object.fromEntries([...set.toLowerCase()].map((k) => [k + s, net + k])), model = (parts, extra = {}) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}, ...extra});
const flow = async (parts, o = {}) => {
  const n = normalizeRegion({id: 'S', rect: {x: 0, y: 0, w: 800, h: 400}, members: parts.map((p) => p.id), Sbase: 1e6, representation: 'abc', mode: 'steady', analysis: 'power-flow', ...o}); assert.deepEqual(n.diagnostics, []);
  const r = await solveRegionFlow(await resolveComponents(model(parts), {}, {loader}), n.region); return Object.assign(r, {of: n.region});
};
const ok = (r) => { assert.ok(r.ok, JSON.stringify(r.diagnostics)); const t = r.totals, S = Math.hypot(t.source.P, t.source.Q); for (const k of ['P', 'Q']) near((t.source[k] - t.load[k] - t.loss[k] - (t.ground?.[k] ?? 0) - (t.fault?.[k] ?? 0)) / S, 0, 1e-7, 'balanço'); return r; };
const bus = (r, pin) => r.buses.find((b) => b.pins.includes(pin)), neutral = (r, pin) => r.neutrals.find((q) => q.pins.includes(pin));
const VN = 4160, grid = (p = {}) => C('EQ', 'vsine3', {a: 'ga', b: 'gb', c: 'gc', n: '0'}, {Vll: VN, ...p});
const line = (set, neutralAt, p = {}) => C('L', 'line', {...pick(set, 'g'), ...pick(set, 'x', '2'), pn: neutralAt[0], qn: neutralAt[1]}, {lineModel: 'series', len: 3, ...GEO, neutral: 'wire', phases: set, ...p});
const Zp = (i, j, len = 3) => { const {R, L} = lineMatrices({...GEO, model: 'series', len, neutral: 'wire'}); return c.make(R[i][j], W * L[i][j]); };

test('matrizes: primitiva 4×4 e redução de Kron iguais às publicadas por Kersting; ramal, matrizes informadas e recusas', () => {
  const one = {...GEO, len: MILE}, four = lineMatrices({...one, neutral: 'wire'}), kron = lineMatrices({...one, neutral: 'grounded'});
  assert.deepEqual([four.R.length, four.L.length, four.C.length, kron.R.length, kron.C.length], [4, 4, 4, 3, 3]);
  for (const [i, j, r, x] of [[0, 0, 0.4576, 1.0780], [0, 1, 0.1560, 0.5017], [0, 2, 0.1535, 0.3849], [1, 1, 0.4666, 1.0482], [1, 2, 0.1580, 0.4236], [2, 2, 0.4615, 1.0651]]) { near(kron.R[i][j], r, 2e-4, `R${i}${j}`); near(W * kron.L[i][j], x, 5e-4, `X${i}${j}`); near(kron.R[i][j], kron.R[j][i], 1e-12); }
  for (const i of [0, 1, 2]) for (const j of [0, 1, 2]) near(kron.C[i][j], four.C[i][j], 1e-20);
  // ramal com neutro: linhas e colunas presentes; matrizes 4×4 informadas dão o mesmo
  const lat = lineMatrices({...one, phases: 'AC', neutral: 'wire'}); [0, 2, 3].forEach((i, p) => [0, 2, 3].forEach((j, q) => { near(lat.R[p][q], four.R[i][j], 1e-12); near(lat.L[p][q], four.L[i][j], 1e-15); }));
  const given = lineMatrices({input: 'matrix', len: 1, neutral: 'wire', phases: 'AC', Rm: four.R, Lm: four.L, Cm: four.C}); lat.C.forEach((r, p) => r.forEach((v, q) => near(given.C[p][q] / four.C[0][0], v / four.C[0][0], 1e-10)));
  assert.throws(() => lineMatrices({...one, neutral: 'x'}), {code: 'line-invalid-input'}); assert.throws(() => lineMatrices({input: 'sequence', len: 1, neutral: 'wire'}), {code: 'line-neutral-data'}); assert.throws(() => lineMatrices({input: 'matrix', len: 1, neutral: 'grounded'}), {code: 'line-neutral-data'});
  assert.throws(() => lineMatrices({input: 'matrix', len: 1, neutral: 'wire', Rm: kron.R, Lm: kron.L, Cm: kron.C}), /4×4/); assert.throws(() => lineMatrices({...one, neutral: 'wire', xn: 0, hn: 29 * FT}), {code: 'line-invalid-geometry'});
  assert.equal(lineMatrices({model: 'impedance', R1t: 1, X1t: 1, neutral: 'wire'}).R.length, 3);   // a impedância total não tem neutro
});

test('pinos: motor, desenho por fase e unifilar concordam, com e sem neutro', () => {
  const reg = createFastSimRegistry(), dflt = Object.fromEntries(Object.entries(reg.getType('line').params).map(([k, s]) => [k, s.default]));
  for (const phases of ['ABC', 'AB', 'C']) for (const lineModel of ['pi', 'series', 'impedance']) for (const n of ['none', 'wire', 'grounded']) for (const grounding of ['pin', 'solid']) {
    const p = {...dflt, phases, lineModel, neutral: n, grounding, input: 'geometry'}, at = (view) => portsOf(reg, {id: 'X', type: 'line', params: {...p, view}, position: {x: 0, y: 0}, rotation: 0, mirror: false}), label = JSON.stringify([phases, lineModel, n, grounding]);
    const physical = portSpecs('line', p).map((q) => q.id).sort(); assert.deepEqual(at('conv').map((q) => q.id).sort(), physical, label);
    const sides = groupsOf('line', {...p, view: 'uni'}); assert.deepEqual(sides.flatMap((s) => [...s.pins, ...(s.neutral?.pins ?? [])]).sort(), physical, label);
    assert.deepEqual(at('uni').map((q) => q.id).sort(), sides.flatMap((s) => [s.group, ...(s.neutral ? [s.neutral.id] : [])]).sort(), label);
    assert.equal(physical.includes('pn'), n === 'wire' && lineModel !== 'impedance', label);
  }
});

const loadA = (n, p = {}) => C('CP', 'cpl_ac3', {a: 'xa', n}, {phases: 'A', conn: 'Y', angle: 'int', pqmode: 'pq', P: 3e5, Q: 1e5, Vn: VN, Imax: 1e5, Vmin: 10, ...p}), Zload = (n, R) => C('RL', 'resistor3ph', {a: 'xa', n}, {phases: 'A', connection: 'Yg', R});
const SWEEP = {solver: {method: 'sweep'}};

test('ramal fase–neutro: tensão, neutro e correntes iguais ao circuito escrito à mão, isolado e com haste na carga', async () => {
  const E = VN / S3, R = 40, za = Zp(0, 0), zn = Zp(3, 3), m = Zp(0, 3);
  for (const o of [{}, SWEEP, {representation: '012'}]) {
    // neutro aterrado só na fonte: I = E/(Zaa + Znn − 2Zan + R), e o neutro da carga sobe I·(Znn − Zan)
    const r = ok(await flow([grid(), line('A', ['0', 'n']), Zload('n', R)], o)), I = c.div(c.make(E), c.add(c.add(za, zn), c.sub(c.make(R), c.scale(m, 2)))), Vn = c.mul(I, c.sub(zn, m));
    near(neutral(r, 'L.qn').V / c.abs(Vn), 1, 1e-6); near(bus(r, 'L.a2').phases[0].V / c.abs(c.add(Vn, c.scale(I, R))), 1, 1e-6);
    const t = r.elements.find((e) => e.id === 'L').terminals; near(t[0].neutral.I / c.abs(I), 1, 1e-6); near(t[0].phases[0].I / t[0].neutral.I, 1, 1e-9);
    assert.deepEqual(flowTables(r.of, r).terminals.find((x) => x.element === 'L').rows.map((x) => x.phase), ['a', 'n']);
    // com uma haste de 25 Ω no neutro da carga, parte da corrente volta pelo solo: malhas de fase e de neutro
    const g = ok(await flow([grid(), line('A', ['0', 'n']), Zload('n', R), C('H', 'resistor', {p: 'n', n: '0'}, {R: 25})], o)), Ig = neutral(g, 'L.qn').V / 25, h = c.make(25);
    // E = Zaa·Ia − Zan·In + R·Ia + Vn; Vn = Znn·In − Zan·Ia (In volta pelo neutro); Ia = In + Vn/h
    const k = c.div(c.add(c.make(1), c.div(m, h)), c.add(c.make(1), c.div(zn, h))), Ia = c.div(c.make(E), c.add(c.sub(c.add(za, c.make(R)), c.mul(m, k)), c.sub(c.mul(zn, k), m))), V2 = c.mul(Ia, c.sub(c.mul(zn, k), m));
    near(neutral(g, 'L.qn').V / c.abs(V2), 1, 1e-6); near(neutral(g, 'L.qn').I, Ig, 1e-9); near(g.totals.ground.P / (Ig * Ig * 25), 1, 1e-9); assert.ok(neutral(g, 'L.qn').V < neutral(r, 'L.qn').V);
  }
});

test('trifásico desequilibrado: com o neutro aterrado nas duas pontas, a linha de quatro condutores é a reduzida por Kron', async () => {
  const load = (n, k = 1) => C('CP', 'cpl_ac3', {a: 'xa', b: 'xb', c: 'xc', n}, {conn: 'Y', angle: 'int', pqmode: 'pq', perphase: 1, Pa: 5e5 * k, Pb: 2e5 * k, Pc: 7e5 * k, Qa: 2e5 * k, Qb: 0, Qc: 3e5 * k, Vn: VN, Imax: 1e5, Vmin: 10});
  for (const lineModel of ['series', 'pi']) for (const o of [{}, SWEEP]) {
    const four = ok(await flow([grid(), line('ABC', ['0', '0'], {lineModel}), load('0')], o)), kron = ok(await flow([grid(), C('L', 'line', {...pick('ABC', 'g'), ...pick('ABC', 'x', '2')}, {len: 3, ...GEO, lineModel, neutral: 'grounded', grounding: 'solid'}), load('0')], o));
    for (const k of [0, 1, 2]) { near(bus(four, 'L.a2').phases[k].V / bus(kron, 'L.a2').phases[k].V, 1, 1e-9); near(bus(four, 'L.a2').phases[k].angle, bus(kron, 'L.a2').phases[k].angle, 1e-7); }
    near(four.totals.loss.P / kron.totals.loss.P, 1, 1e-7); assert.equal(kron.elements.find((e) => e.id === 'L').terminals[0].neutral, undefined);
  }
  // neutro só na fonte: o da carga desloca (perto de 0,75 da carga acima a tensão já colapsa, em Newton e na varredura), e a sequência positiva despreza-o
  const iso = ok(await flow([grid(), line('ABC', ['0', 'n']), load('n', 0.5)])); assert.ok(neutral(iso, 'CP.n').V > 1);
  const pos = await flow([grid(), line('ABC', ['0', 'n']), C('CP', 'cpl_ac3', {a: 'xa', b: 'xb', c: 'xc', n: 'n'}, {conn: 'Y', angle: 'int', P: 1e6, Q: 2e5, Vn: VN, Imax: 1e5, Vmin: 10})], {representation: 'positive'}); assert.ok(pos.ok, JSON.stringify(pos.diagnostics)); assert.equal(pos.neutrals, undefined);
});

test('no tempo: o mesmo ramal com neutro, haste e capacitâncias chega ao fluxo, com uma e com várias células', async () => {
  for (const sections of [1, 3]) {
    const parts = [C('EQ', 'equivalent_grid', {...pick('ABC', 'g'), n: '0'}, {Vn: VN, Scc: 50e6, xr: 5}), line('A', ['0', 'n'], {lineModel: 'pi', sections}), Zload('n', 40), C('H', 'resistor', {p: 'n', n: '0'}, {R: 25})];
    const r = ok(await flow(parts)), meters = [['xa', 'v'], ['n', 'vn']].flatMap(([p, s]) => [C('V' + s, 'voltmeter', {p, n: '0', v: s}), C('P' + s, 'probe', {u: s}, {name: s})]);
    const {t, signals} = await runModel(model([...parts, ...meters], {simulation: {decimation: 1, tStop: 0.2, dt: 2e-5}}), {}, {loader}), n = Math.round(3 / 60 / (t[1] - t[0])), rms = (k) => Math.sqrt(signals[k].slice(-n).reduce((s, x) => s + x * x, 0) / n);
    near(rms('v') / bus(r, 'L.a2').phases[0].V, 1, 2e-3); near(rms('vn') / neutral(r, 'L.qn').V, 1, 3e-3);
  }
});

test('curto entre fase e neutro no fim do ramal: E/(Zaa + Znn − 2Zan + Rf); a falta à terra volta pelo solo: E/(Zaa + Rf)', async () => {
  const za = Zp(0, 0), zn = Zp(3, 3), m = Zp(0, 3), E = VN / S3, base = [grid(), line('A', ['0', 'n']), C('H', 'resistor', {p: 'n', n: '0'}, {R: 1e9})], F = (n) => C('F', 'fault', {a: 'xa', n}, {phases: 'A', faultType: 'ag', Rf: 0.1, Rg: 0});
  const r = await flow([...base, F('n')], {analysis: 'short-circuit'}); ok(r); near(r.faults[0].phases[0].I / (E / c.abs(c.add(c.add(za, zn), c.sub(c.make(0.1), c.scale(m, 2))))), 1, 1e-6);
  const g = await flow([...base, F('0')], {analysis: 'short-circuit'}); ok(g); near(g.faults[0].phases[0].I / (E / c.abs(c.add(za, c.make(0.1)))), 1, 1e-6);   // só o retorno pelo solo, sem corrente no neutro
});

/** Resolve A·x = b (complexos) por eliminação com pivô, para as conferências à parte do motor. */
function solve(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let k = 0; k < n; k++) {
    const p = M.slice(k).reduce((best, r, i) => (c.abs(r[k]) > c.abs(M[best][k]) ? k + i : best), k); [M[k], M[p]] = [M[p], M[k]];
    for (let i = 0; i < n; i++) if (i !== k) { const f = c.div(M[i][k], M[k][k]); M[i] = M[i].map((x, j) => c.sub(x, c.mul(f, M[k][j]))); }
  }
  return M.map((r, i) => c.div(r[n], r[i]));
}
const polar = (V, deg) => c.make(V * Math.cos(deg * Math.PI / 180), V * Math.sin(deg * Math.PI / 180)), total = (list) => list.reduce(c.add, c.make(0)), E3 = [0, -120, 120].map((a) => polar(VN / S3, a));
/** Corrente que entra no terminal, com ângulo, por S = V·I*; no neutro, pelo resto da soma. */
const current = (t, V, k) => { const {P, Q} = t.phases[k]; return c.conj(c.div(c.make(P, Q), V)); };

test('ramal bifásico com neutro e haste: tensões e correntes complexas do sistema de malhas, soma no nó e perdas de Joule', async () => {
  const len = 3, own = [0, 2, 3], R = [30, 0, 55], Rg = 25, Z = own.map((i) => own.map((j) => Zp(i, j, len)));
  const r = ok(await flow([grid(), line('AC', ['0', 'n']), C('RL', 'resistor3ph', {a: 'xa', c: 'xc', n: 'n'}, {phases: 'AC', connection: 'Yg', R: 30}), C('RX', 'resistor3ph', {c: 'xc', n: 'n'}, {phases: 'C', connection: 'Yg', R: 66}), C('H', 'resistor', {p: 'n', n: '0'}, {R: Rg})]));
  const Rc = 30 * 66 / 96, load = [30, Rc];
  // incógnitas Ia, Ic, In (todas da fonte para a carga): E − Z·I = V no fim da linha; Va = Vn + R·Ia; Vn = Rg·(Ia + Ic + In)
  const A = own.map((_, p) => own.map((_, q) => total([Z[p][q], c.make(Rg), c.make(p === q && p < 2 ? load[p] : 0)]))), I = solve(A, [E3[0], E3[2], c.make(0)]), Vn = c.scale(total(I), Rg), V = [0, 1].map((p) => c.add(Vn, c.scale(I[p], load[p])));
  const b = bus(r, 'L.a2'), [from] = r.elements.find((e) => e.id === 'L').terminals;
  [0, 2].forEach((k, p) => { near(b.phases[k].V / c.abs(V[p]), 1, 1e-6); near(b.phases[k].angle, Math.atan2(V[p].im, V[p].re) * 180 / Math.PI, 1e-4); near(c.abs(c.sub(current(from, E3[k], k), I[p])) / c.abs(I[p]), 0, 1e-6, `I${k}`); });
  near(neutral(r, 'L.qn').V / c.abs(Vn), 1, 1e-6); near(from.neutral.I / c.abs(I[2]), 1, 1e-6); near(neutral(r, 'L.qn').I / c.abs(total(I)), 1, 1e-6);
  const joule = I.reduce((s, x, p) => s + I.reduce((q, y, j) => q + Z[p][j].re * (x.re * y.re + x.im * y.im), 0), 0); near(r.totals.loss.P / joule, 1, 1e-6);
});

test('neutro interrompido na fonte: o neutro da carga flutua no potencial que anula a soma das correntes das fases', async () => {
  const R = [20, 60, 35], parts = (rod) => [grid(), line('ABC', ['k', 'n']), ...['a', 'b', 'c'].map((k, i) => C('R' + k, 'resistor3ph', {[k]: 'x' + k, n: 'n'}, {phases: k.toUpperCase(), connection: 'Yg', R: R[i]})), ...rod];
  const Z = [0, 1, 2].map((i) => [0, 1, 2].map((j) => Zp(i, j)));
  // Ia + Ib + Ic = 0 e E − Z·I − R·I = Vn em cada fase
  const x = solve([...[0, 1, 2].map((i) => [...[0, 1, 2].map((j) => c.add(Z[i][j], c.make(i === j ? R[i] : 0))), c.make(1)]), [1, 1, 1, 0].map((v) => c.make(v))], [...E3, c.make(0)]), Vn = c.abs(x[3]);
  for (const o of [{}, SWEEP]) {
    const r = ok(await flow(parts([]), o)); near(neutral(r, 'L.qn').V / Vn, 1, 1e-5); assert.ok(Vn > 0.2 * VN / S3); near(r.elements.find((e) => e.id === 'L').terminals[0].neutral.I / c.abs(x[0]), 0, 1e-6);
    [0, 1, 2].forEach((k) => near(r.elements.find((e) => e.id === 'L').terminals[0].phases[k].I / c.abs(x[k]), 1, 1e-5));
  }
});

test('matrizes 4×4 informadas: assimétrica, ativa ou não finita é recusada com o nome da matriz, também no fluxo', async () => {
  const M = lineMatrices({...GEO, len: 1, neutral: 'wire'}), p = {input: 'matrix', len: 1, neutral: 'wire', Rm: M.R, Lm: M.L, Cm: M.C}, change = (A, i, j, v) => A.map((r, a) => r.map((x, b) => (a === i && b === j ? v(x) : x)));
  for (const [k, A] of [['Rm', M.R], ['Lm', M.L], ['Cm', M.C]]) {
    assert.throws(() => lineMatrices({...p, [k]: change(A, 0, 3, (x) => 1.01 * x)}), (e) => e.code === 'line-not-symmetric' && e.details.name === k, k);
    assert.throws(() => lineMatrices({...p, [k]: change(A, 3, 3, () => NaN)}), (e) => e.code === 'line-invalid-matrix' && e.details.name === k, k); assert.throws(() => lineMatrices({...p, [k]: change(A, 3, 3, (x) => -x)}), {code: 'line-not-passive'}, k);
  }
  const {input, len, neutral: _, ...given} = p, parts = (over) => [grid(), C('L', 'line', {...pick('ABC', 'g'), ...pick('ABC', 'x', '2'), pn: '0', qn: 'n'}, {lineModel: 'series', input, len, neutral: 'wire', ...given, ...over}), Zload('n', 40)];
  ok(await flow(parts({})));
  await assert.rejects(async () => { const r = await flow(parts({Lm: change(M.L, 0, 3, (x) => 1.01 * x)})); if (!r.ok) throw Object.assign(new Error(JSON.stringify(r.diagnostics)), {refused: true}); }, (e) => /sim[ée]tric|symmetric/i.test(`${e.code} ${e.message}`));
});
