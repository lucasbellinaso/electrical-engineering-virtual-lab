// Carga/gerador de potência constante em CC (`cpl_dc`; docs/FASTSIM-PLANO-MELHORIAS.md, Item 3, seções 3.5 e 3.6): características por sentido, partida do
// gerador contra a solução analítica (seção 3.5.2), modo CV, estabilidade local pela Jacobiana (seção 3.5.3), potência externa e validações.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runModel } from '../assets/js/fastsim/runner.js';
import { cplDcCurve, cplCurrent, cplDerived, generatorStartup, cplStability, cplDcBank } from '../assets/js/fastsim/cpl.js';
import { getSpec } from '../assets/js/editor/domains/fastsim.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-cpl-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));

const model = (components, simulation) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop: 2e-3, dt: 1e-6, decimation: 1, ...simulation } });
const run = (components, simulation) => runModel(model(components, simulation), {}, { loader });
const rel = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol * Math.max(Math.abs(b), 1e-12), `${what} ${a} != ${b} (tol rel ${tol})`);
const base = { Imax: 50, Vmax: 48, Vmin: 1 };
const vm = (p = 'a') => C('VM', 'voltmeter', { p, v: 'vm' }, { grounded: 1 });

/* ------------------------------ características (núcleo) ------------------------------ */

test('carga: característica ímpar, i = P/v fora da região linear e limitada por Imax; absorve nas duas polaridades', () => {
  const c = cplDcCurve({ P: 1000, ...base });
  for (const v of [0.05, 0.3, 1, 5, 19.9, 20, 25, 48, 300, 5000]) {
    const e = Math.min(1000 * v / Math.max(v * v, Math.min(1, 20) ** 2), 50);
    rel(cplCurrent(c, v), e, 5e-4, `i(${v})`);
    rel(cplCurrent(c, -v), -e, 5e-4, `i(${-v})`);
    assert.ok(v * cplCurrent(c, v) >= 0 && -v * cplCurrent(c, -v) >= 0, 'a carga nunca fornece potência');
  }
  assert.equal(cplCurrent(c, 0), 0, 'sem potência a tensão nula');
  rel(cplCurrent(c, 20), 50, 1e-9, 'continua em Vtrans');
});

test('gerador: unilateral (CC, CP, CV, bloqueado), contínuo, não decrescente e nunca absorve potência', () => {
  const c = cplDcCurve({ P: -1000, ...base });
  rel(cplCurrent(c, 0), -50, 1e-12); rel(cplCurrent(c, 10), -50, 1e-12); rel(cplCurrent(c, 20), -50, 1e-9);
  for (const v of [21, 30, 40, 47.9]) rel(cplCurrent(c, v), -1000 / v, 5e-4, `CP v=${v}`);
  assert.equal(cplCurrent(c, -1), 0, 'bloqueado com v < 0');
  assert.ok(Math.abs(cplCurrent(c, 49)) < 1e-9, 'corrente nula acima da parede do CV');
  for (let k = 1; k < c.y.length; k++) if (c.x[k - 1] >= 0) assert.ok(c.y[k] >= c.y[k - 1] - 1e-12, 'não decrescente para v ≥ 0');
  for (let k = 0; k < c.x.length; k++) assert.ok(c.x[k] * c.y[k] <= 1e-9, 'p_abs ≤ 0');
  const cc = cplDcCurve({ P: -1000, ...base, vneg: 'cc' });
  rel(cplCurrent(cc, -3), -50, 1e-12, 'vneg = cc conduz com v < 0');
  const soft = cplDcCurve({ P: -1000, ...base, startup: 'soft' });
  assert.equal(cplCurrent(soft, 0), 0, 'startup = soft: i(0) = 0');
});

test('P = 0 e avisos de configuração (só aviso, nunca erro)', () => {
  const z = cplDcCurve({ P: 0, ...base });
  assert.ok(z.y.every((v) => v === 0));
  assert.deepEqual(cplDerived({ P: -1000, Imax: 10, Vmax: 48, Vmin: 1 }).warnings, ['power-unreachable']);   // Vtrans = 100 V ≥ Vmax
  assert.deepEqual(cplDerived({ P: 100, Imax: 50, Vmax: 48, Vmin: 5 }).warnings, ['vmin']);   // Vmin > P/Imax = 2 V
  assert.deepEqual(cplDerived({ P: 1000, Imax: 50, Vmax: 48, Vmin: 1 }).warnings, []);
  const g = cplDcCurve({ P: -1000, Imax: 10, Vmax: 48, Vmin: 1 });   // Vtrans ≥ Vmax: vai direto de CC para CV
  rel(cplCurrent(g, 47), -10, 1e-9);
});

/* ------------------------------ regressões da revisão da PR ------------------------------ */

test('P externo: a tabela do banco contém Vmax e a parede do CV (gerador de 1000 W, 50 A, 48 V entrega −20,83 A em 48 V)', () => {
  const b = cplDcBank({ Imax: 50, Vmax: 48, Vmin: 1 });
  const t = b.curveOfBin(b.binOf(-1000));
  assert.ok([...t.x].every((v, k, a) => k === 0 || v > a[k - 1]), 'x estritamente crescente');
  assert.ok(t.x.includes(48), 'Vmax é vértice');
  rel(cplCurrent(t, 48), -1000 / 48, 1e-3, 'corrente em Vmax');
  rel(48 * -cplCurrent(t, 48), 1000, 1e-3, 'potência fornecida');
  for (const P of [-1000, -5, 800]) { const c = b.curveOfBin(b.binOf(P)), e = cplDcCurve({ P: b.powerOfBin(b.binOf(P)), Imax: 50, Vmax: 48, Vmin: 1 }); assert.deepEqual([...c.x], [...e.x]); assert.deepEqual([...c.y], [...e.y]); }
});

test('potências pequenas: P = 1, 0,1 e 0,01 W absorvem P/v em 48 V (sem truncar a curva nem criar corrente constante artificial)', () => {
  for (const P of [1, 0.1, 0.01, 1e-4]) {
    const c = cplDcCurve({ P, ...base });
    rel(cplCurrent(c, 48) * 48, P, 1e-3, `P=${P} carga`);
    const g = cplDcCurve({ P: -P, ...base });
    rel(cplCurrent(g, 40) * 40, -P, 2e-3, `P=${P} gerador`);
    for (const v of [5, 100, 4000]) rel(cplCurrent(c, v) * v, P, 1e-3, `P=${P} em ${v} V`);
  }
  const b = cplDcBank({ ...base });
  rel(cplCurrent(b.curveOfBin(b.binOf(0.01)), 48) * 48, 0.01, 2e-3, 'banco com P = 0,01 W');
});

test('Vmin = 0: a carga de 1000 W / 50 A nunca fornece potência (v·i ≥ 0) e é ímpar; sem vértices coincidentes', () => {
  const c = cplDcCurve({ P: 1000, Imax: 50, Vmax: 48, Vmin: 0 });
  for (let k = 1; k < c.x.length; k++) assert.ok(c.x[k] > c.x[k - 1], 'x estritamente crescente');
  assert.equal(cplCurrent(c, 0), 0);
  rel(cplCurrent(c, 1), 50, 1e-9, 'i(+1)'); rel(cplCurrent(c, -1), -50, 1e-9, 'i(−1)');
  for (const v of [-100, -30, -5, -0.01, 0.01, 0.5, 3, 25, 60]) assert.ok(v * cplCurrent(c, v) >= -1e-9, `absorve em ${v} V`);
  const g = cplDcCurve({ P: -1000, Imax: 50, Vmax: 48, Vmin: 0 });
  for (const v of [-5, 0.001, 3, 25, 40]) assert.ok(v * cplCurrent(g, v) <= 1e-9, `gerador não absorve em ${v} V`);
});

test('precedência: com v < 0 vale vneg também com startup = soft (block: corrente zero; cc: −Imax); em v ≥ 0 a partida suave dá i(0) = 0', () => {
  const soft = cplDcCurve({ P: -1000, ...base, startup: 'soft', vneg: 'block' });
  assert.equal(cplCurrent(soft, -10), 0, 'soft + block não conduz em −10 V');
  assert.equal(cplCurrent(soft, 0), 0);
  const softCc = cplDcCurve({ P: -1000, ...base, startup: 'soft', vneg: 'cc' });
  rel(cplCurrent(softCc, -10), -50, 1e-12, 'soft + cc conduz −Imax');
  assert.equal(cplCurrent(softCc, 0), 0);
  for (const v of [-10, -1, 0.5, 5, 30, 47]) assert.ok(v * cplCurrent(soft, v) <= 1e-9, `soft nunca absorve (${v} V)`);
  const cc = cplDcCurve({ P: -1000, ...base, startup: 'cc', vneg: 'block' });
  assert.equal(cplCurrent(cc, -10), 0); rel(cplCurrent(cc, 0), -50, 1e-12);
});

/* ------------------------------ partida do gerador (seção 3.5.2) ------------------------------ */

test('partida: capacitor descarregado energizado por um gerador, contra a solução analítica (1 mF, 1000 W, 50 A, 48 V)', async () => {
  const a = generatorStartup({ C: 1e-3, Pg: 1000, Imax: 50, Vmax: 48 });
  rel(a.ttr, 0.4e-3, 1e-12); rel(a.tV, 1.352e-3, 1e-12);
  const r = await run([C('CP1', 'cpl_dc', { p: 'a', n: '0' }, { pdir: 'gen', P: 1000, ...base }), C('C1', 'capacitor', { p: 'a', n: '0' }, { C: 1e-3, v0: 0 }), vm()], { tStop: 2e-3 });
  const v = r.signals.VM;
  for (const t of [0.1e-3, 0.4e-3, 0.7e-3, 1.0e-3, 1.3e-3]) rel(v[Math.round(t / 1e-6)], a.v(t), 4e-3, `v(${t})`);
  for (const t of [1.5e-3, 2e-3]) rel(v[Math.round(t / 1e-6)], 48, 2e-3, 'regula em Vmax (erro ≤ 0,1 %)');
  assert.ok(v.every((x) => x <= 48.05), 'nunca ultrapassa Vmax por mais que a regulação');
  // conferência de energia: ½ C Vmax²
  rel(0.5 * 1e-3 * v[2000] ** 2, 0.5 * 1e-3 * 48 ** 2, 5e-3, 'energia');
});

test('partida com Vtrans ≥ Vmax: sem região de potência constante, sobe a Imax/C até Vmax em C·Vmax/Imax (4,8 ms com 10 A)', async () => {
  const a = generatorStartup({ C: 1e-3, Pg: 1000, Imax: 10, Vmax: 48 });
  rel(a.tV, 4.8e-3, 1e-12);
  const r = await run([C('CP1', 'cpl_dc', { p: 'a', n: '0' }, { pdir: 'gen', P: 1000, Imax: 10, Vmax: 48, Vmin: 1 }), C('C1', 'capacitor', { p: 'a', n: '0' }, { C: 1e-3, v0: 0 }), vm()], { tStop: 6e-3, dt: 2e-6 });
  const v = r.signals.VM, at = (t) => v[Math.round(t / 2e-6)];
  rel(at(2.4e-3), 24, 4e-3, 'rampa de corrente constante'); rel(at(4.7e-3), 47, 6e-3); rel(at(5.9e-3), 48, 2e-3);
});

test('startup = soft não energiza o barramento descarregado; vneg: block mantém v < 0, cc conduz e cruza zero', async () => {
  const soft = await run([C('CP1', 'cpl_dc', { p: 'a', n: '0' }, { pdir: 'gen', P: 1000, ...base, startup: 'soft' }), C('C1', 'capacitor', { p: 'a', n: '0' }, { C: 1e-3, v0: 0 }), vm()], { tStop: 1e-3 });
  assert.ok(soft.signals.VM.every((x) => Math.abs(x) < 1e-9), 'v permanece 0');
  const blocked = await run([C('CP1', 'cpl_dc', { p: 'a', n: '0' }, { pdir: 'gen', P: 1000, ...base, vneg: 'block' }), C('C1', 'capacitor', { p: 'a', n: '0' }, { C: 1e-3, v0: -5 }), vm()], { tStop: 1e-3 });
  assert.ok(blocked.signals.VM.every((x) => Math.abs(x + 5) < 1e-6), 'bloqueado: v inalterado');
  const cc = await run([C('CP1', 'cpl_dc', { p: 'a', n: '0' }, { pdir: 'gen', P: 1000, ...base, vneg: 'cc' }), C('C1', 'capacitor', { p: 'a', n: '0' }, { C: 1e-3, v0: -5 }), vm()], { tStop: 1e-3 });
  rel(cc.signals.VM[200], -5 + 50 * 0.2, 2e-3, 'sobe a 50 V/ms'); assert.ok(cc.signals.VM[1000] > 10);
});

/* ------------------------------ modos CP e CV com carga resistiva ------------------------------ */

test('gerador sobre resistor: CP quando P·R < Vmax² (v = √(P R)); CV quando P·R > Vmax² (v ≈ Vmax, potência menor que a configurada)', async () => {
  const cp = await run([C('CP1', 'cpl_dc', { p: 'a', n: '0' }, { pdir: 'gen', P: 1000, ...base }), C('R1', 'resistor', { p: 'a', n: '0' }, { R: 1 }), C('C1', 'capacitor', { p: 'a', n: '0' }, { C: 1e-3, v0: 0 }), vm()], { tStop: 6e-3 });
  rel(cp.signals.VM.at(-1), Math.sqrt(1000), 2e-3, 'CP');
  const cv = await run([C('CP1', 'cpl_dc', { p: 'a', n: '0' }, { pdir: 'gen', P: 1000, ...base }), C('R1', 'resistor', { p: 'a', n: '0' }, { R: 3 }), C('C1', 'capacitor', { p: 'a', n: '0' }, { C: 1e-3, v0: 0 }), vm()], { tStop: 6e-3 });
  const v = cv.signals.VM.at(-1);
  rel(v, 48, 1.5e-3, 'CV'); assert.ok(v * v / 3 < 1000, 'a potência configurada não é atingida');
});

/* ------------------------------ estabilidade (seção 3.5.3) ------------------------------ */

const supply = (Rs, Cc, extra = {}, load = {}, eps = 0.01) => {
  const V = cplStability({ Vs: 48, Rs, L: 1e-4, C: Cc, P: 1000 }).equilibria[0].V;
  return [V, [C('V1', 'vdc', { p: 's', n: '0' }, { V: 48 }), C('R1', 'resistor', { p: 's', n: 'm' }, { R: Rs }), C('L1', 'inductor', { p: 'm', n: 'a' }, { L: 1e-4, i0: 1000 / V }),
    C('C1', 'capacitor', { p: 'a', n: '0' }, { C: Cc, v0: V * (1 + eps) }), C('CP1', 'cpl_dc', { p: 'a', n: '0' }, { pdir: 'load', P: 1000, Imax: 500, Vmax: 1000, Vmin: 0.5, ...load }), vm()]];
};
/** Taxa de variação do envelope do desvio (1/s): razão entre dois valores de |v − V| separados por n períodos exatos (mesma fase), de pico em diante. */
function envelopeRate(v, V, dt, omega, n = 2) {
  const d = v.map((x) => x - V), T = 2 * Math.PI / omega, steps = Math.round(n * T / dt);
  let k0 = 1; while (k0 < d.length - 2 && !(Math.abs(d[k0]) >= Math.abs(d[k0 - 1]) && Math.abs(d[k0]) > Math.abs(d[k0 + 1]) && k0 * dt > 0.25 * T)) k0++;
  return Math.log(Math.abs(d[k0 + steps]) / Math.abs(d[k0])) / (steps * dt);
}

test('núcleo analítico: equilíbrios V±, Jacobiana, fronteiras (Hopf em Rs = L P/(C V²), dobra em Vs² = 4 Rs P) e a janela de estabilidade', () => {
  const s1 = cplStability({ Vs: 48, Rs: 0.1, L: 1e-4, C: 1e-3, P: 1000 });
  rel(s1.equilibria[0].V, 45.817, 1e-4); rel(s1.equilibria[1].V, 2.1826, 1e-3);
  assert.ok(s1.equilibria[0].stable && !s1.equilibria[1].stable, 'V+ estável, V− sela');
  assert.ok(s1.equilibria[1].det < 0, 'sela: det < 0');
  rel(s1.equilibria[0].eigenvalues[0].re, -262, 2e-3); rel(Math.abs(s1.equilibria[0].eigenvalues[0].im), 3075, 2e-3);
  const cases = [[0.1, 1e-3, true], [0.1, 1e-4, false], [0.5, 1e-4, false], [0.02, 1e-3, false]];
  for (const [Rs, Cc, ok] of cases) { const e = cplStability({ Vs: 48, Rs, L: 1e-4, C: Cc, P: 1000 }).equilibria[0]; assert.equal(e.stable, ok, `Rs=${Rs} C=${Cc}`); assert.equal(e.stable, 1e-4 * 1000 / (Cc * e.V ** 2) < Rs && Rs < e.V ** 2 / 1000); }
  assert.equal(cplStability({ Vs: 48, Rs: 2.5, L: 1e-4, C: 1e-3, P: 1000 }).exists, false, 'sem equilíbrio (colapso)');
  // Hopf: traço nulo em Rs = L P / (C V²), com V no equilíbrio correspondente
  let lo = 0.02, hi = 0.3;
  for (let k = 0; k < 80; k++) { const mid = (lo + hi) / 2, e = cplStability({ Vs: 48, Rs: mid, L: 1e-4, C: 1e-3, P: 1000 }).equilibria[0]; if (e.trace > 0) lo = mid; else hi = mid; }
  const e = cplStability({ Vs: 48, Rs: lo, L: 1e-4, C: 1e-3, P: 1000 }).equilibria[0];
  rel(lo, 1e-4 * 1000 / (1e-3 * e.V ** 2), 1e-6, 'Hopf');
});

test('simulação: a taxa de decaimento/crescimento do desvio coincide com Re λ da Jacobiana (casos estável e instáveis)', async () => {
  for (const [Rs, Cc, tStop, eps] of [[0.1, 1e-3, 8e-3, 0.01], [0.1, 1e-4, 2.5e-3, 1e-4], [0.5, 1e-4, 3e-3, 1e-4]]) {
    const [V, comps] = supply(Rs, Cc, {}, {}, eps), ev = cplStability({ Vs: 48, Rs, L: 1e-4, C: Cc, P: 1000 }).equilibria[0].eigenvalues[0], re = ev.re;
    const r = await run(comps, { tStop });
    const rate = envelopeRate(r.signals.VM, V, 1e-6, ev.im);
    rel(rate, re, 0.05, `Rs=${Rs} C=${Cc}`);
    assert.equal(Math.sign(rate), Math.sign(re));
  }
});

test('sem equilíbrio (Vs² < 4 Rs P) a tensão colapsa; em equilíbrio estável a tensão de regime é a raiz V+ de v² − Vs v + Rs P = 0', async () => {
  const [V, comps] = supply(0.1, 1e-3);
  const r = await run(comps, { tStop: 0.1, dt: 2e-5 });
  rel(r.signals.VM.at(-1), V, 1e-3, 'regime');
  const collapse = await run([C('V1', 'vdc', { p: 's', n: '0' }, { V: 48 }), C('R1', 'resistor', { p: 's', n: 'm' }, { R: 2.5 }), C('L1', 'inductor', { p: 'm', n: 'a' }, { L: 1e-4, i0: 20 }),
    C('C1', 'capacitor', { p: 'a', n: '0' }, { C: 1e-3, v0: 24 }), C('CP1', 'cpl_dc', { p: 'a', n: '0' }, { pdir: 'load', P: 1000, Imax: 40, Vmax: 1000, Vmin: 0.5 }), vm()], { tStop: 0.05, dt: 1e-5 });
  assert.ok(collapse.signals.VM.at(-1) < 10, 'colapso de tensão');
});

test('com o limite de corrente ativo a tensão não diverge: o mesmo circuito instável fica contido por Imax (CC)', async () => {
  const [, comps] = supply(0.1, 1e-4, {}, { Imax: 50 });
  const r = await run(comps, { tStop: 3e-3 });
  assert.ok(r.signals.VM.every((x) => Number.isFinite(x) && x < 200 && x > -200));
});

/* ------------------------------ potência externa, inversão e sentido ------------------------------ */

test('P externo: o sinal da entrada inverte o sentido configurado (carga → gerador) e o regime segue v² − Vs v + Rs P = 0', async () => {
  const comps = (steps) => [C('V1', 'vdc', { p: 's', n: '0' }, { V: 48 }), C('R1', 'resistor', { p: 's', n: 'a' }, { R: 0.5 }), C('C1', 'capacitor', { p: 'a', n: '0' }, { C: 1e-3, v0: 47 }),
    C('CP1', 'cpl_dc', { p: 'a', n: '0', P: 'ps' }, { pdir: 'load', extP: true, Imax: 200, Vmax: 100, Vmin: 0.5 }), C('S1', 'step', { y: 'ps' }, steps), vm()];
  const r = await run(comps({ t0: 20e-3, before: 500, after: -500 }), { tStop: 40e-3, dt: 5e-6 });
  const v = r.signals.VM, root = (P) => (48 + Math.sqrt(48 * 48 - 4 * 0.5 * P)) / 2;
  rel(v[Math.round(19.9e-3 / 5e-6)], root(500), 2e-3, 'carga de 500 W');
  rel(v.at(-1), root(-500), 3e-3, 'gerador de 500 W (P < 0)');
  const g = await run([C('V1', 'vdc', { p: 's', n: '0' }, { V: 48 }), C('R1', 'resistor', { p: 's', n: 'a' }, { R: 0.5 }), C('C1', 'capacitor', { p: 'a', n: '0' }, { C: 1e-3, v0: 47 }),
    C('CP1', 'cpl_dc', { p: 'a', n: '0', P: 'ps' }, { pdir: 'gen', extP: true, Imax: 200, Vmax: 100, Vmin: 0.5 }), C('S1', 'constant', { y: 'ps' }, { value: 500 }), vm()], { tStop: 30e-3, dt: 5e-6 });
  rel(g.signals.VM.at(-1), root(-500), 3e-3, 'pdir = gen com entrada positiva fornece');
});

test('banco de curvas da potência externa: quantização de 0,1 %, P = 0 inativo e tabela idêntica à do modelo constante', () => {
  const b = cplDcBank({ Imax: 50, Vmax: 48, Vmin: 1 });
  assert.equal(b.binOf(0), 0);
  assert.ok(b.curveOfBin(0).y.every((y) => y === 0));
  assert.equal(b.binOf(1000), b.binOf(1000.4)); assert.notEqual(b.binOf(1000), b.binOf(1003));
  rel(b.powerOfBin(b.binOf(1000)), 1000, 1.1e-3);
  assert.equal(b.binOf(-1000), -b.binOf(1000));
  const t = b.curveOfBin(b.binOf(1000)), e = cplDcCurve({ P: b.powerOfBin(b.binOf(1000)), Imax: 50, Vmax: 48, Vmin: 1 });
  assert.deepEqual([...t.x], [...e.x]);
});

/* ------------------------------ editor e validações ------------------------------ */

test('descritor do editor: pinos p/n, pino P só com extP, campos condicionais e categoria machines', () => {
  const spec = getSpec('cpl_dc', {});
  assert.equal(spec.cat, 'machines');
  assert.deepEqual(spec.ports.map((p) => p.id), ['p', 'n']);
  const ext = getSpec('cpl_dc', { extP: true });
  assert.deepEqual(ext.ports.map((p) => p.id), ['p', 'n', 'P']);
  assert.ok(ext.ports.find((p) => p.id === 'P').offset.x === 0, 'entrada de sinal à esquerda');
  assert.deepEqual(spec.params.P.when, { extP: [false] });
  assert.deepEqual(spec.params.vneg.when, { pdir: ['gen'] });
});

test('validações: P negativo, Imax, Vmax, vneg e startup inválidos são erros do modelo', async () => {
  const bad = (params) => run([C('CP1', 'cpl_dc', { p: 'a', n: '0' }, { pdir: 'load', P: 100, ...base, ...params }), C('R1', 'resistor', { p: 'a', n: '0' }, { R: 1 })], { tStop: 1e-4 });
  await assert.rejects(bad({ P: -5 }), /P deve ser/);
  await assert.rejects(bad({ Imax: 0 }), /Imax/);
  await assert.rejects(bad({ Vmax: -1 }), /Vmax/);
  await assert.rejects(bad({ vneg: 'x' }), /vneg/);
  await assert.rejects(bad({ startup: 'x' }), /startup/);
});
