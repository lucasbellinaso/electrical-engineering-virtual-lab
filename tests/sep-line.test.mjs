// Etapa C5 (parte 4): componente `line` (linha trifásica π com matrizes 3×3) e acoplamentos MR/MC da rede. Conferências independentes: matrizes por autovalores de sequência; regime EMT contra a
// solução fasorial trifásica de power-systems/three-phase.js (outra formulação, outro código); cosseno hiperbólico da linha distribuída em vazio; resposta exata de um circuito RL e de um RC acoplados.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {gridBank, lineElements} from '../assets/js/fastsim/model.js';
import {createNetwork} from '../assets/js/fastsim/network.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {componentPorts} from '../assets/js/editor/document.js';
import {compileMap, neutralCarry} from '../assets/js/editor/port-profile.js';
import {lineMatrices, phaseToSequence, sequenceToPhase, symmetricEigenvalues} from '../assets/js/editor/line-parameters.js';
import {gridImpedances} from '../assets/js/editor/grid-equivalent.js';
import {solveThreePhaseNetwork} from '../assets/js/power-systems/three-phase.js';
import * as cx from '../assets/js/core/complex.js';
import {C, makeLoader} from './helpers/harness.mjs';
import {diagramOf} from './helpers/diagram-builder.mjs';

const reg = createFastSimRegistry();
const dir = mkdtempSync(join(tmpdir(), 'eevl-line-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const near = (a, b, rel, msg = '') => assert.ok(Math.abs(a - b) <= rel * Math.max(Math.abs(a), Math.abs(b)), `${msg}: ${a} vs ${b}`);
const SEQ = {len: 50, R1: 0.1, L1: 1.2e-3, C1: 10e-9, R0: 0.35, L0: 3.6e-3, C0: 6e-9};
const MAT = {input: 'matrix', len: 40, Rm: [[0.18, 0.08, 0.07], [0.08, 0.19, 0.08], [0.07, 0.08, 0.18]], Lm: [[2e-3, 0.9e-3, 0.7e-3], [0.9e-3, 2e-3, 0.9e-3], [0.7e-3, 0.9e-3, 2e-3]], Cm: [[9e-9, -1.7e-9, -0.7e-9], [-1.7e-9, 9.3e-9, -1.7e-9], [-0.7e-9, -1.7e-9, 9e-9]]};

test('matrizes: os vetores de sequência são autovetores com autovalores X1 e X0, vezes o comprimento; ida e volta', () => {
  const m = lineMatrices(SEQ), mul = (M, v) => M.map((r) => r.reduce((s, x, j) => s + x * v[j], 0));
  for (const [M, x1, x0] of [[m.R, SEQ.R1, SEQ.R0], [m.L, SEQ.L1, SEQ.L0], [m.C, SEQ.C1, SEQ.C0]]) {
    mul(M, [1, 1, 1]).forEach((x) => near(x, 50 * x0, 1e-13));
    for (const v of [[1, -0.5, -0.5], [0, 1, -1]]) mul(M, v).forEach((x, i) => assert.ok(Math.abs(x - 50 * x1 * v[i]) <= 1e-13 * 50 * x0));
    const s = phaseToSequence(M); near(s.x1, 50 * x1, 1e-13); near(s.x0, 50 * x0, 1e-13);
  }
  assert.equal(lineMatrices({...SEQ, model: 'series', C1: undefined, C0: undefined}).C, null, 'linha curta não lê C');
  assert.deepEqual(sequenceToPhase(2, 2), [[2, 0, 0], [0, 2, 0], [0, 0, 2]]);
});
test('entradas recusadas: não simétrica, não passiva, C0 > C1, mútuo de C positivo, comprimento e formatos', () => {
  const bad = (o, re) => assert.throws(() => lineMatrices(o), re), M = (k, i, j, x) => ({...MAT, [k]: MAT[k].map((r, a) => r.map((v, b) => (a === i && b === j ? x : v)))});
  bad({...SEQ, len: 0}, /len deve ser/); bad({...SEQ, R1: -1}, /R1 deve ser/); bad({...SEQ, L0: 0}, /L0 deve ser/); bad({...SEQ, C0: 11e-9}, /C0 deve ser ≤ C1/); bad({...SEQ, L1: NaN}, /L1/);
  bad(M('Lm', 0, 1, 1e-3), /simétrica/); bad({...MAT, Lm: [[1, 2, 0], [2, 1, 0], [0, 0, 1]]}, /definida positiva/); bad({...MAT, Lm: [[0, 1, 0], [1, 1, 0], [0, 0, 1]]}, /definida positiva/);
  bad({...MAT, Rm: [[1, 2, 0], [2, 1, 0], [0, 0, 1]]}, /semidefinida/); bad({...MAT, Cm: [[9, 1, 0], [1, 9, 0], [0, 0, 9]]}, /≤ 0/); bad({...MAT, Cm: [[1, 2], [3, 4]]}, /3×3/); bad({...MAT, Cm: 5}, /3×3/);
  bad({...SEQ, input: 'x'}, /input/); bad({...SEQ, model: 'x'}, /model/);
  lineMatrices({...MAT, Rm: [[1, 1, 1], [1, 1, 1], [1, 1, 1]]});   // semidefinida: só o retorno tem perda
  lineMatrices({...MAT, Rm: [[0, 0, 0], [0, 0, 0], [0, 0, 0]]});
});

test('rede: MR e MC reproduzem as matrizes (dx/dt igual a L⁻¹(v − R·i) e a C⁻¹·i)', () => {
  const inv2 = ([[a, b], [c, d]], [x, y]) => { const D = a * d - b * c; return [(d * x - b * y) / D, (a * y - c * x) / D]; };
  const V = (id, a, input) => ({id, kind: 'V', a, b: '0', input});
  const rl = createNetwork({elements: [V('V1', 'p', 0), V('V2', 'q', 1), {id: 'L1', kind: 'L', a: 'p', b: '0', value: 2e-3, i0: 3}, {id: 'L2', kind: 'L', a: 'q', b: '0', value: 3e-3, i0: -4},
    {kind: 'M', l1: 'L1', l2: 'L2', value: 1e-3}, {kind: 'MR', l1: 'L1', l2: 'L2', value: 0.5}, {kind: 'MR', l1: 'L1', l2: 'L1', value: 2}, {kind: 'MR', l1: 'L2', l2: 'L2', value: 1}]});
  const {A, B} = rl.continuousModel();
  const x = [3, -4], u = [10, 20], drop = [2 * 3 + 0.5 * -4, 0.5 * 3 + 1 * -4], want = inv2([[2e-3, 1e-3], [1e-3, 3e-3]], [u[0] - drop[0], u[1] - drop[1]]);
  A.forEach((r, i) => near(r[0] * x[0] + r[1] * x[1] + B[i][0] * u[0] + B[i][1] * u[1], want[i], 1e-12, `di${i}`));
  // C⁻¹·i: dois capacitores acoplados alimentados por resistores a partir de fontes; i = (u − v)/R
  const rc = createNetwork({elements: [V('V1', 'p', 0), V('V2', 'q', 1), {id: 'R1', kind: 'R', a: 'p', b: 'x', value: 10}, {id: 'R2', kind: 'R', a: 'q', b: 'y', value: 20},
    {id: 'C1', kind: 'C', a: 'x', b: '0', value: 5e-6}, {id: 'C2', kind: 'C', a: 'y', b: '0', value: 4e-6}, {kind: 'MC', c1: 'C1', c2: 'C2', value: -1e-6}]}).continuousModel();
  const dv = inv2([[5e-6, -1e-6], [-1e-6, 4e-6]], [(u[0] - x[0]) / 10, (u[1] - x[1]) / 20]);
  rc.A.forEach((r, i) => near(r[0] * x[0] + r[1] * x[1] + rc.B[i][0] * u[0] + rc.B[i][1] * u[1], dv[i], 1e-12, `dv${i}`));
  assert.throws(() => createNetwork({elements: [{id: 'L1', kind: 'L', a: 'p', b: '0', value: 1}, {kind: 'MR', l1: 'L1', l2: 'X', value: 1}]}), /resistência mútua/);
  assert.throws(() => createNetwork({elements: [{id: 'C1', kind: 'C', a: 'p', b: '0', value: 1}, {kind: 'MC', c1: 'C1', c2: 'C1', value: 1}]}), /capacitância mútua/);
});

test('portas: π tem o pino g (G no unifilar); série não; perfil unifilar com P e Q', () => {
  const ids = (params) => componentPorts(reg, {type: 'line', params}).map((p) => p.id).sort();
  assert.deepEqual(ids({}), ['a', 'a2', 'b', 'b2', 'c', 'c2', 'g']);
  assert.deepEqual(ids({lineModel: 'series'}), ['a', 'a2', 'b', 'b2', 'c', 'c2']);
  assert.deepEqual(ids({view: 'uni'}), ['G', 'P', 'Q']); assert.deepEqual(ids({view: 'uni', lineModel: 'series'}), ['P', 'Q']);
  assert.deepEqual(compileMap('line', {view: 'uni'}, 'Q'), {conductors: {A: 'a2', B: 'b2', C: 'c2'}});
  assert.deepEqual(neutralCarry('line', {}, {view: 'uni'}), {g: 'G'});
});
test('compilação: N células, C/2N nas pontas e C/N no meio, somas iguais às matrizes totais', () => {
  const ports = {a: 'a', b: 'b', c: 'c', a2: 'x', b2: 'y', c2: 'z', g: '0'}, m = lineMatrices(SEQ);
  for (const N of [1, 3]) {
    const el = lineElements({id: 'T', params: {...SEQ, sections: N}, ports}), sum = (kind, f = () => true) => el.filter((e) => e.kind === kind && f(e)).reduce((s, e) => s + e.value, 0);
    assert.equal(el.filter((e) => e.kind === 'L').length, 3 * N); assert.equal(el.filter((e) => e.kind === 'C').length, 3 * (N + 1));
    near(sum('L'), 3 * m.L[0][0], 1e-12); near(sum('M'), 3 * m.L[0][1], 1e-12); near(sum('C'), 3 * m.C[0][0], 1e-12); near(sum('MC'), 3 * m.C[0][1], 1e-12); near(sum('MR', (e) => e.l1 === e.l2), 3 * m.R[0][0], 1e-12); near(sum('MR', (e) => e.l1 !== e.l2), 3 * m.R[0][1], 1e-12);
    assert.deepEqual([el[0].a, el.filter((e) => e.kind === 'L').at(-1).b], ['a', 'z']);
  }
  for (const [o, re] of [[{sections: 0}, /sections/], [{sections: 1.5}, /sections/], [{sections: 21}, /sections/], [{tau: -1}, /tau/], [{len: -1}, /T: len/]]) assert.throws(() => lineElements({id: 'T', params: {...SEQ, ...o}, ports}), re);
  assert.equal(lineElements({id: 'T', params: {...SEQ, tau: 0}, ports}).some((e) => e.rpar || e.rser), false);
});

const PERM = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]], permute = (M, p) => p.map((i) => p.map((j) => M[i][j]));
test('passividade (revisão da PR 641): R indefinida com pivô quase nulo é recusada em qualquer ordem das fases; R singular válida é aceita', () => {
  const go = (Rm, o = {}) => lineMatrices({input: 'matrix', model: 'series', len: 1, Lm: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], Rm, ...o}), refused = (f, msg) => assert.throws(f, (e) => e.code === 'line-not-passive', msg);
  for (const eps of [1e-7, 1e-10, 1e-13, 0, -1e-13, -1e-10]) for (const k of [1, 1e-6, 1e6]) {
    const M = [[1, 1, 0], [1, 1 - eps, 1], [0, 1, 1]].map((r) => r.map((x) => x * k));   // i = [1, −1, 1]: iᵀ·R·i ≈ −1
    for (const p of PERM) { refused(() => go(permute(M, p)), `Rm ${eps} ${k} ${p}`); refused(() => go([[1, 0, 0], [0, 1, 0], [0, 0, 1]], {Lm: permute(M, p)}), `Lm ${eps}`); }
  }
  const outer = (...vs) => [0, 1, 2].map((i) => [0, 1, 2].map((j) => vs.reduce((s, v) => s + v[i] * v[j], 0)));   // soma de v·vᵀ: semidefinida por construção
  for (const M of [outer([1, 1, 1]), outer([1, -1, 0]), outer([0.1, 0.7, -0.3], [0.2, 0.2, 0.9]), outer([1e-3, 1, 0]), outer([0, 0, 0]), [[0, 0, 0], [0, 0, 0], [0, 0, 1]]]) for (const p of PERM) { go(permute(M, p)); refused(() => go([[1, 0, 0], [0, 1, 0], [0, 0, 1]], {Lm: permute(M, p)}), 'Lm singular'); }
});
test('autovalores 3×3: traço, soma dos menores e determinante; casos exatos', () => {
  const tri = symmetricEigenvalues([[2, -1, 0], [-1, 2, -1], [0, -1, 2]]);
  [2 - Math.SQRT2, 2, 2 + Math.SQRT2].forEach((x, i) => near(tri[i], x, 1e-14, 'tridiagonal'));
  assert.deepEqual(symmetricEigenvalues([[3, 0, 0], [0, -1, 0], [0, 0, 2]]), [-1, 2, 3]);
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 * 2 - 1;
  for (let n = 0; n < 500; n++) {
    const [a, b, c, d, e, f] = Array.from({length: 6}, rnd), [x, y, z] = symmetricEigenvalues([[a, d, e], [d, b, f], [e, f, c]]), ok = (g, w) => assert.ok(Math.abs(g - w) < 1e-13, `${g} vs ${w}`);
    ok(x + y + z, a + b + c); ok(x * y + x * z + y * z, a * b + a * c + b * c - d * d - e * e - f * f); ok(x * y * z, a * (b * c - f * f) - d * (d * c - f * e) + e * (d * f - b * e));
  }
});

// ---- EMT × fasores ----
const F = 60, W = 2 * Math.PI * F, PER = 800, DT = 1 / F / PER;
const lit = (v) => (Array.isArray(v) ? `[${v.map((r) => r.join(' ')).join('; ')}]` : String(v));
const text = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, lit(v)]));
const run = async (parts, tStop = 0.6, extra = {}) => (await runModel({format: 'eevl-fastsim-model', version: 1, diagram: diagramOf(reg, parts), simulation: {tStop, dt: DT, decimation: 1, ...extra}}, {}, {loader})).signals;
const phasor = (a, per = PER) => { const w = a.slice(-per); let re = 0, im = 0; w.forEach((v, k) => { re += v * Math.cos(2 * Math.PI * k / per); im -= v * Math.sin(2 * Math.PI * k / per); }); return cx.make(re * Math.SQRT2 / per, im * Math.SQRT2 / per); };
const PH = ['a', 'b', 'c'], NX = {a: 'a2', b: 'b2', c: 'c2'};
const meters = (bus) => PH.flatMap((k) => [C(`V${bus}${k}`, 'voltmeter', {p: bus + k, v: `v${bus}${k}`}, {output: true}), C(`P${bus}${k}`, 'probe', {u: `v${bus}${k}`}, {name: `v${bus}${k}`})]);
const ammeters = (tag, from, to) => PH.flatMap((k) => [C(`A${tag}${k}`, 'ammeter', {p: from + k, n: to + k, i: `i${tag}${k}`}, {output: true}), C(`Q${tag}${k}`, 'probe', {u: `i${tag}${k}`}, {name: `i${tag}${k}`})]);
const grid = (bus, o = {}) => C('E', 'equivalent_grid', {a: bus + 'a', b: bus + 'b', c: bus + 'c', n: '0'}, text({Vn: 138000, Scc: 1e9, xr: 10, f: F, ...o}));
const line = (id, f, t, o) => C(id, 'line', {...Object.fromEntries(PH.flatMap((k) => [[k, f + k], [NX[k], t + k]])), ...(o.lineModel === 'series' ? {} : {g: '0'})}, text(o));
const zMat = (m) => m.R.map((r, i) => r.map((x, j) => cx.make(x, W * m.L[i][j]))), yMat = (m) => (m.C ?? [[0, 0, 0], [0, 0, 0], [0, 0, 0]]).map((r) => r.map((x) => cx.make(0, W * x)));
const LOAD = {a: [150, 0.2], b: [220, 0.1], c: [120, 0.35]};   // R, L por fase: desequilibrada, em Y aterrado
const loads = (bus) => PH.flatMap((k) => [C('RL' + k, 'resistor', {p: bus + k, n: 'm' + k}, {R: String(LOAD[k][0])}), C('LL' + k, 'inductor', {p: 'm' + k, n: '0'}, {L: String(LOAD[k][1])})]);
const loadY = PH.map((p, i) => PH.map((_, j) => (i === j ? cx.div(cx.make(1), cx.make(LOAD[p][0], W * LOAD[p][1])) : cx.make())));
const close = (got, want, rel, msg) => { const scale = Math.max(...want.map(cx.abs)); got.forEach((g, i) => assert.ok(cx.abs(cx.sub(g, want[i])) <= rel * scale, `${msg}[${i}]: ${JSON.stringify(g)} vs ${JSON.stringify(want[i])}`)); };

// `tol`: numa barra só com indutâncias a tensão é algébrica e mistura a fonte (retida no passo, ZOH) com as correntes de estado: erro O(ω·dt/2) = 4e-3 sobre a queda na linha; com capacitância ela é estado.
for (const [name, p1, p2, tol] of [
  ['matriz não transposta + π transposta de 3 células', MAT, {...SEQ, sections: 3}, 2e-4],
  ['π + linha curta em série', SEQ, {...SEQ, len: 10, lineModel: 'series'}, 2e-4],
  ['duas linhas curtas (barra só com indutâncias)', {...MAT, lineModel: 'series'}, {...SEQ, lineModel: 'series'}, 3e-3],
]) test(`duas linhas em cascata com carga desequilibrada (${name}): tensões e correntes iguais às da solução fasorial trifásica`, async () => {
  const S = await run([grid('s'), ...ammeters('1', 's', 't'), line('LN1', 't', 'u', p1), ...ammeters('2', 'u', 'v'), line('LN2', 'v', 'r', p2), ...loads('r'), ...['t', 'u', 'r'].flatMap(meters)]);
  const of = (bus) => PH.map((k) => phasor(S[`v${bus}${k}`])), cur = (t) => PH.map((k) => phasor(S[`i${t}${k}`]));
  const N2 = p2.sections ?? 1, m1 = lineMatrices({model: p1.lineModel, ...p1}), m2 = lineMatrices({model: p2.lineModel, ...p2}), part = (M) => M.map((r) => r.map((x) => cx.scale(x, 1 / N2)));
  const chain = Array.from({length: N2}, (_, s) => ({id: `c${s}`, from: s === 0 ? 'u' : `x${s}`, to: s === N2 - 1 ? 'r' : `x${s + 1}`, z: part(zMat(m2)), yShunt: part(yMat(m2))}));
  const sol = solveThreePhaseNetwork({buses: ['t', 'u', ...Array.from({length: N2 - 1}, (_, s) => `x${s + 1}`)].map((id) => ({id})).concat({id: 'r', shunt: loadY}), branches: [{id: 'l1', from: 't', to: 'u', z: zMat(m1), yShunt: yMat(m1)}, ...chain]}, {voltages: new Map([['t', of('t')]])});
  const bus = (id) => sol.buses.find((b) => b.id === id).voltage, br = (id) => sol.branches.find((b) => b.id === id);
  close(of('u'), bus('u'), tol, 'V barra do meio'); close(of('r'), bus('r'), tol, 'V receptor'); close(cur('1'), br('l1').fromCurrent, Math.max(tol, 1e-3), 'I emissor'); close(cur('2'), br('c0').fromCurrent, Math.max(tol, 1e-3), 'I segunda linha');
  // sensibilidade: sem os acoplamentos a solução fasorial é outra (o teste percebe a falta das mútuas)
  const diag = (M) => M.map((r, i) => r.map((x, j) => (i === j ? x : cx.make())));
  const wrong = solveThreePhaseNetwork({buses: [{id: 't'}, {id: 'u'}, {id: 'r', shunt: loadY}], branches: [{id: 'l1', from: 't', to: 'u', z: diag(zMat(m1)), yShunt: yMat(m1)}, {id: 'l2', from: 'u', to: 'r', z: diag(zMat(m2)), yShunt: yMat(m2)}]}, {voltages: new Map([['t', of('t')]])});
  assert.ok(cx.abs(cx.sub(of('r')[1], wrong.buses[2].voltage[1])) > 5e-3 * cx.abs(of('r')[1]), 'a mútua muda o resultado');
});

test('barra só com indutâncias: o erro contra a solução fasorial cai à metade com metade do passo (é do passo, não do modelo)', async () => {
  const p = {...MAT, lineModel: 'series'}, m = lineMatrices({model: 'series', ...p}), err = [];
  for (const per of [400, 800, 1600]) {
    const S = await run([grid('t'), line('LN', 't', 'r', p), ...loads('r'), ...meters('t'), ...meters('r')], 0.6, {dt: 1 / F / per}), of = (b) => PH.map((k) => phasor(S[`v${b}${k}`], per));
    const sol = solveThreePhaseNetwork({buses: [{id: 't'}, {id: 'r', shunt: loadY}], branches: [{id: 'l', from: 't', to: 'r', z: zMat(m)}]}, {voltages: new Map([['t', of('t')]])}).buses[1].voltage;
    err.push(Math.max(...of('r').map((v, i) => cx.abs(cx.sub(v, sol[i])))) / cx.abs(sol[0]));
  }
  for (const k of [1, 2]) assert.ok(err[k] < 0.55 * err[k - 1], `erros ${err}`);
});

test('linha em vazio de 300 km: |V2/V1| da sequência positiva converge a 1/|cosh(γl)| com o número de células (efeito Ferranti)', async () => {
  const o = {...SEQ, len: 300}, g = cx.make(SEQ.R1, W * SEQ.L1), y = cx.make(0, W * SEQ.C1), gl = cx.scale(cx.sqrt(cx.mul(g, y)), 300);
  const exact = 1 / cx.abs(cx.scale(cx.add(cx.exp(gl), cx.exp(cx.scale(gl, -1))), 0.5)), err = [];
  for (const sections of [1, 2, 4]) {
    const S = await run([grid('s', {Scc: 5e9}), line('LN', 's', 'r', {...o, sections}), ...meters('s'), ...meters('r')], 0.7);
    err.push(Math.abs(cx.abs(phasor(S.vra)) / cx.abs(phasor(S.vsa)) - exact));
  }
  assert.ok(exact > 1.05, 'há elevação de tensão'); assert.ok(err[1] < err[0] / 3 && err[2] < err[1] / 3, `erro O(1/N²): ${err}`); assert.ok(err[2] < 2e-4);
});

test('perfil unifilar = convencional, com falta fase–terra no fim da linha; B e C trocadas mudam o resultado', async () => {
  const fault = (ports, v = {}) => C('F1', 'fault', ports, {faultType: 'bg', Rf: '1', Rg: '5', t_on: '0.05', t_off: '-1', ...v});
  const mk = (uni, swap = false) => [grid('s'), ...loads('r'), ...meters('r'), ...(uni ? [
    C('SX', 'mux', {u1: 'sa', u2: 'sb', u3: 'sc', y: 'BS'}, {n: 3, as: 'bundle', conductors: 'ABC'}), C('LN', 'line', {P: 'BS', Q: 'BR', G: '0'}, {...text(MAT), view: 'uni'}), fault({F: 'BR', Fn: '0'}, {view: 'uni'}),
    C('SY', 'demux', {u: 'BR', y1: 'ra', y2: swap ? 'rc' : 'rb', y3: swap ? 'rb' : 'rc'}, {n: 3, as: 'bundle', conductors: 'ABC'})] : [line('LN', 's', 'r', MAT), fault({a: 'ra', b: 'rb', c: 'rc', n: '0'})])];
  const a = await run(mk(false), 0.12), b = await run(mk(true), 0.12), w = await run(mk(true, true), 0.12), top = Math.max(...a.vra.map(Math.abs));
  for (const n of ['vra', 'vrb', 'vrc']) for (let k = 0; k < a[n].length; k++) assert.ok(Math.abs(a[n][k] - b[n][k]) <= 1e-9 * top, `${n}[${k}]`);
  assert.ok(a.vrb.some((v, k) => Math.abs(v - w.vrb[k]) > 0.1 * top));
});

test('regularização: tau de 1 ns a 100 ns não altera o regime (< 1e-4); o pino g aberto é recusado no modelo π', async () => {
  const go = async (tau) => phasor((await run([grid('s'), line('LN', 's', 'r', {...SEQ, tau}), ...loads('r'), ...meters('r')], 0.4)).vra), ref = await go(1e-8);
  for (const tau of [1e-9, 1e-7]) assert.ok(cx.abs(cx.sub(await go(tau), ref)) < 1e-4 * cx.abs(ref), `tau ${tau}`);
  const open = [grid('s'), line('LN', 's', 'r', SEQ), ...loads('r')].map((c) => (c.id === 'LN' ? {...c, ports: Object.fromEntries(Object.entries(c.ports).filter(([k]) => k !== 'g'))} : c));
  await assert.rejects(() => run(open, 0.01), /LN\.g: porta não conectada/);
});

test('linha ligada direto a uma fonte ideal e a outra linha em paralelo: sem laço singular de capacitores', async () => {
  const S = await run([C('V', 'vsine3p', {a: 'sa', b: 'sb', c: 'sc', an: '0', bn: '0', cn: '0'}, {Vpk: '1e5', f: '60'}), line('L1', 's', 'r', SEQ), line('L2', 's', 'r', SEQ), ...loads('r'), ...meters('r')], 0.3);
  assert.ok(cx.abs(phasor(S.vra)) > 6e4);
});

// ---- rede equivalente com Z0 < Z1 ----
test('equivalent_grid com Z0 < Z1: ramo acoplado com Zs e Zm; correntes de falta fase–terra e trifásica analíticas', async () => {
  for (const o of [{z0z1: 0.4}, {z0z1: 1, xr0: 2}, {z0z1: 0.6, xr0: 30}]) {
    const GI = {Vn: 138000, Scc: 1e9, xr: 10, fn: F, ...o, xr0: o.xr0 ?? 10}, g = gridImpedances(GI), Vf = 138000 / Math.sqrt(3);
    const S = async (type) => run([grid('s', o), ...ammeters('1', 's', 't'), C('F1', 'fault', {a: 'ta', b: 'tb', c: 'tc', n: '0'}, {faultType: type, Rf: '0.5', Rg: '0', t_on: '0.01', t_off: '-1'}), ...PH.map((k) => C('RO' + k, 'resistor', {p: 't' + k, n: '0'}, {R: '1e7'}))], 0.5);
    near(cx.abs(phasor((await S('ag')).i1a)), Vf / Math.hypot(g.self.R + 0.5, g.self.X), 1e-3, `ag ${JSON.stringify(o)}`);
    near(cx.abs(phasor((await S('abc')).i1b)), Vf / Math.hypot(g.Z1.R + 0.5, g.Z1.X), 1e-3, `abc ${JSON.stringify(o)}`);
  }
});
test('equivalent_grid: Z0 ≥ Z1 continua com impedância de neutro; Z0 < Z1 sem reatância de sequência zero é recusado', () => {
  const comp = (extra) => ({id: 'E', type: 'equivalent_grid', ports: {a: 'ta', b: 'tb', c: 'tc', n: '0'}, params: {Vn: 13800, Scc: 250e6, xr: 8, f: 60, ...extra}});
  assert.equal(gridBank(comp({z0z1: 3})).some((c) => c.type === 'coupled_series'), false);
  assert.deepEqual(gridBank(comp({z0z1: 0.5})).map((c) => c.type), ['vsine3', 'coupled_series']);
  assert.throws(() => gridBank(comp({z0z1: 0.5, xr0: 0})), /X0 > 0/); assert.throws(() => gridBank(comp({z0z1: 0.5, xr: 0})), /X0 > 0/);
});
test('equivalent_grid com carga RL ligada direto (corte só de indutâncias): corrente analítica', async () => {
  for (const o of [{}, {z0z1: 3}, {z0z1: 0.5}]) {
    const S = await run([grid('s', o), ...ammeters('1', 's', 't'), ...PH.flatMap((k) => [C('RL' + k, 'resistor', {p: 't' + k, n: 'm' + k}, {R: '150'}), C('LL' + k, 'inductor', {p: 'm' + k, n: '0'}, {L: '0.2'})])], 0.3), g = gridImpedances({Vn: 138000, Scc: 1e9, xr: 10, fn: F});
    near(cx.abs(phasor(S.i1c)), 138000 / Math.sqrt(3) / Math.hypot(150 + g.Z1.R, W * 0.2 + g.Z1.X), 2e-4, JSON.stringify(o));
  }
});
