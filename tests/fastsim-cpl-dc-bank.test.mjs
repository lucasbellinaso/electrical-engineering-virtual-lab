// Validação sistemática do controle externo de potência (`cpl_dc` com extP): o banco de curvas (`cplDcBank`) deve reproduzir a característica do modelo de
// potência constante (`cplDcCurve`) — estática (varreduras lineares e logarítmicas, em torno de cada vértice) e dinâmica (simulações completas, P constante ×
// P por bloco Constant). O erro tem duas partes independentes: quantização da potência (≤ 0,05 %, intervalo de 0,1 %) e interpolação linear por partes (tol = 2e-5).
//
// Tolerâncias (justificadas):
//  • banco × curva para a MESMA potência quantizada: 1e-12·Imax (as tabelas são idênticas por construção; só a aritmética de ponto flutuante difere).
//  • banco × curva para a potência pedida (quantização): 5,5e-4·Imax = meio intervalo (5e-4) + margem; a corrente máxima é Imax, a variação relativa de P/v é ≤ 5e-4.
//  • potência na região CP, relativa à potência quantizada: 5e-5 (interpolação, 2e-5 de tolerância do vão + 2× de margem); relativa à pedida: 5,5e-4.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runModel } from '../assets/js/fastsim/runner.js';
import { cplDcCurve, cplCurrent, cplDerived, cplDcBank, generatorStartup, CPL_P_BIN } from '../assets/js/fastsim/cpl.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-cplb-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const model = (components, simulation) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop: 2e-3, dt: 1e-6, decimation: 1, ...simulation } });
const run = (components, simulation) => runModel(model(components, simulation), {}, { loader });
const vm = (p = 'a') => C('VM', 'voltmeter', { p, v: 'vm' }, { grounded: 1 });

const TOL_SAME = 1e-12, TOL_QUANT = 5.5e-4, TOL_CP_Q = 5e-5, TOL_CP_P = 5.5e-4;
const lin = (a, b, n) => Array.from({ length: n }, (_, k) => a + (b - a) * k / (n - 1));
const geo = (a, b, n) => Array.from({ length: n }, (_, k) => a * (b / a) ** (k / (n - 1)));
/** Varredura: logarítmica (±1e-5·Vmax a 200·Vmax) + linear (±1,2·Vmax) + vértices da tabela ± 1e-7 (antes e depois de cada vértice). */
const sweep = (Vmax, tbl) => {
  const g = geo(1e-5 * Vmax, 200 * Vmax, 200), pts = [...g.map((v) => -v).reverse(), 0, ...g, ...lin(-1.2 * Vmax, 1.2 * Vmax, 1201)];
  for (const xk of tbl.x) for (const d of [-1e-7, 0, 1e-7]) pts.push(xk + d * Math.max(1, Math.abs(xk)));
  return pts;
};
const grid = [];
for (const pdir of ['load', 'gen']) for (const Imax of [5, 50]) for (const Vmax of [12, 48]) for (const Vmin of [0, 1])
  for (const vneg of pdir === 'gen' ? ['block', 'cc'] : ['block']) for (const startup of pdir === 'gen' ? ['cc', 'soft'] : ['cc'])
    for (const f of [1e-4, 1e-2, 0.3, 0.99, 1, 3, 20]) grid.push({ pdir, Imax, Vmax, Vmin, vneg, startup, P: (pdir === 'gen' ? -1 : 1) * f * Imax * Vmax * (f === 0.3 ? 1.00037 : 1) });

test('varredura: banco = cplDcCurve da mesma potência quantizada; erro pela potência pedida = só quantização; invariantes físicos', () => {
  let worstSame = 0, worstQuant = 0, worstCpQ = 0, worstCpP = 0, pts = 0;
  for (const c of grid) {
    const { pdir, P, ...o } = c, b = cplDcBank(o), bin = b.binOf(P), Pq = b.powerOfBin(bin);
    const t = b.curveOfBin(bin), refQ = cplDcCurve({ P: Pq, ...o }), refP = cplDcCurve({ P, ...o }), d = cplDerived({ P, ...o }), Pa = Math.abs(P);
    assert.ok(Math.abs(Pq / P - 1) <= (CPL_P_BIN - 1) / 2 + 1e-12, 'quantização ≤ meio intervalo');
    for (let k = 1; k < t.x.length; k++) assert.ok(t.x[k] > t.x[k - 1], 'x estritamente crescente');
    const blockV = -1e-3 * o.Vmax;   // eps ≤ 1e-3·Vmax: abaixo disto o gerador com vneg = block não conduz
    for (const v of sweep(o.Vmax, t)) {
      pts++;
      const i = cplCurrent(t, v), iq = cplCurrent(refQ, v), ip = cplCurrent(refP, v);
      assert.ok(Number.isFinite(i), `finito em ${v}`);
      worstSame = Math.max(worstSame, Math.abs(i - iq) / o.Imax);
      worstQuant = Math.max(worstQuant, Math.abs(i - ip) / o.Imax);
      assert.ok(Math.abs(i) <= o.Imax * (1 + 1e-9), `limite de corrente em ${v} V (${JSON.stringify(c)})`);
      if (pdir === 'load') assert.ok(v * i >= -1e-12 * o.Imax * o.Vmax, `carga absorve em ${v} V (${JSON.stringify(c)})`);
      else {
        if (v >= 0) assert.ok(v * i <= 1e-12 * o.Imax * o.Vmax, `gerador não absorve em ${v} V (${JSON.stringify(c)})`);
        if (o.vneg === 'block' && v <= blockV && v >= -200 * o.Vmax) assert.ok(Math.abs(i) <= 1e-12, `gerador bloqueado em ${v} V (${JSON.stringify(c)})`);
      }
      if (pdir === 'load') assert.ok(Math.abs(i + cplCurrent(t, -v)) <= 1e-12 * o.Imax, `simetria ímpar em ±${v} (${JSON.stringify(c)})`);
      const inCP = v <= 200 * o.Vmax && d.Vtrans < 0.99 * o.Vmax && v >= 1.01 * d.Vtrans && (pdir === 'load' || v <= o.Vmax * (1 - 1e-3));
      if (inCP) {
        worstCpQ = Math.max(worstCpQ, Math.abs(Math.abs(v * i) / Math.abs(Pq) - 1));
        worstCpP = Math.max(worstCpP, Math.abs(Math.abs(v * i) / Pa - 1));
      }
    }
  }
  assert.ok(pts > 5e5, `${pts} pontos`);
  assert.ok(worstSame <= TOL_SAME, `banco × curva (mesma potência): ${worstSame}`);
  assert.ok(worstQuant <= TOL_QUANT, `quantização: ${worstQuant}`);
  assert.ok(worstCpQ <= TOL_CP_Q, `potência CP × quantizada: ${worstCpQ}`);
  assert.ok(worstCpP <= TOL_CP_P, `potência CP × pedida: ${worstCpP}`);
});

test('casos da revisão: carga com P externo é simétrica em ±0,01 V; gerador bloqueado reproduz a região de bloqueio do modelo constante', () => {
  const at = (o, P, v) => { const b = cplDcBank(o), t = b.curveOfBin(b.binOf(P)), e = cplDcCurve({ P: b.powerOfBin(b.binOf(P)), ...o }); return [cplCurrent(t, v), cplCurrent(e, v)]; };
  for (const v of [-0.01, 0, 0.01]) { const [a, e] = at({ Imax: 50, Vmax: 48, Vmin: 0 }, 1000, v); assert.ok(Math.abs(a - e) < 1e-9, `carga em ${v}`); assert.equal(Math.sign(a), Math.sign(v)); }
  assert.ok(Math.abs(at({ Imax: 50, Vmax: 48, Vmin: 0 }, 1000, 0.01)[0] - 50) < 1e-9);
  const g = { Imax: 50, Vmax: 48, Vmin: 1, vneg: 'block', startup: 'cc' };
  for (const v of [-0.03, -0.01]) { const [a, e] = at(g, -1000, v); assert.ok(Math.abs(a - e) < 1e-9, `gerador em ${v}: ${a} × ${e}`); }
  assert.equal(at(g, -1000, -0.03)[0], 0);
  assert.ok(Math.abs(at(g, -1000, -0.01)[0] + 25.0122) < 1e-3);
});

test('o banco guarda poucos vértices e poucas curvas (desempenho): tabelas ≤ 1300 vértices, cache limitado, geração < 2 ms', () => {
  const b = cplDcBank({ Imax: 50, Vmax: 48, Vmin: 0, maxCurves: 8 });
  const t0 = performance.now();
  for (let k = 0; k < 100; k++) { const t = b.curveOfBin(b.binOf(1000 * (1 + 0.01 * k))); assert.ok(t.x.length <= 1300); }
  assert.ok((performance.now() - t0) / 100 < 2, 'ms por curva');
  assert.ok(b.size() <= 8);
});

/* ------------------------------ dinâmica: P constante × P por bloco Constant ------------------------------ */

const cpl = (extra, ext) => C('CP1', 'cpl_dc', { p: 'a', n: '0', ...(ext ? { P: 'ps' } : {}) }, { ...extra, ...(ext ? { extP: true } : {}) });
const pair = async (cfg, rest, sim, Pmag = cfg.P, ps = Pmag) => {
  const { P, ...o } = cfg;
  const a = await run([cpl({ ...o, P }, false), ...rest, vm()], sim);
  const b = await run([cpl(o, true), C('S1', 'constant', { y: 'ps' }, { value: ps }), ...rest, vm()], sim);
  return { a: a.signals.VM, b: b.signals.VM, t: a.time ?? a.signals.t };
};
const maxDiff = (a, b) => { const d = a.reduce((m, x, k) => Math.max(m, Math.abs(x - b[k])), 0); if (process.env.CPL_VERBOSE) console.log('maxDiff', d); return d; };
const cap = (v0, Cv = 1e-3) => C('C1', 'capacitor', { p: 'a', n: '0' }, { C: Cv, v0 });

test('gerador carregando capacitor descarregado: CC → CP → CV, P constante × P externo (diferença ≤ 1e-3·Vmax) e solução analítica', async () => {
  const cfg = { pdir: 'gen', P: 1000, Imax: 50, Vmax: 48, Vmin: 1 }, dt = 2e-6;
  const { a, b } = await pair(cfg, [cap(0)], { tStop: 4e-3, dt });
  assert.ok(maxDiff(a, b) <= 1e-3 * 48, `diferença ${maxDiff(a, b)}`);
  const s = generatorStartup({ C: 1e-3, Pg: 1000, Imax: 50, Vmax: 48 });
  let err = 0; for (let k = 0; k < b.length; k++) err = Math.max(err, Math.abs(b[k] - s.v(k * dt)));
  assert.ok(err <= 1.5e-2 * 48, `erro × analítico ${err}`);   // o canto CC→CP e CP→CV é arredondado pelo passo; mesma ordem do modelo constante
  assert.ok(Math.abs(maxDiff(a, Array.from(a, (_, k) => s.v(k * dt))) - err) <= 1.5e-2 * 48);
});

test('carga com P externo × constante: carregando de 0 V a partir de uma fonte com resistência série (CC → CP, passando por zero)', async () => {
  const cfg = { pdir: 'load', P: 800, Imax: 50, Vmax: 48, Vmin: 1 };
  const rest = [C('V1', 'vdc', { p: 's', n: '0' }, { V: 48 }), C('R1', 'resistor', { p: 's', n: 'a' }, { R: 0.5 }), cap(0)];
  const { a, b } = await pair(cfg, rest, { tStop: 20e-3, dt: 5e-6 });
  assert.ok(maxDiff(a, b) <= 1e-3 * 48, `diferença ${maxDiff(a, b)}`);
});

test('tensão inicial negativa: vneg = block mantém v; vneg = cc cruza zero; ambos iguais nos dois modelos', async () => {
  for (const vneg of ['block', 'cc']) {
    const { a, b } = await pair({ pdir: 'gen', P: 1000, Imax: 50, Vmax: 48, Vmin: 1, vneg }, [cap(-5)], { tStop: 3e-3, dt: 2e-6 });
    assert.ok(maxDiff(a, b) <= 1e-3 * 48, `${vneg}: diferença ${maxDiff(a, b)}`);
    if (vneg === 'block') assert.ok(b.every((x) => Math.abs(x + 5) < 1e-6)); else assert.ok(b.at(-1) > 20);
  }
});

test('inversão dinâmica carga ↔ gerador por P externo: regimes iguais aos dos modelos constantes e sem NaN', async () => {
  const net = (extra) => [C('V1', 'vdc', { p: 's', n: '0' }, { V: 48 }), C('R1', 'resistor', { p: 's', n: 'a' }, { R: 0.5 }), cap(47), ...extra, vm()];
  const o = { Imax: 200, Vmax: 100, Vmin: 0.5 }, sim = { tStop: 50e-3, dt: 5e-6 };
  const ext = await run(net([cpl({ pdir: 'load', ...o }, true), C('S1', 'step', { y: 'ps' }, { t0: 25e-3, before: 500, after: -500 })]), sim);
  const load = await run(net([cpl({ pdir: 'load', P: 500, ...o }, false)]), sim), gen = await run(net([cpl({ pdir: 'gen', P: 500, ...o }, false)]), sim);
  assert.ok(ext.signals.VM.every(Number.isFinite));
  const i1 = Math.round(24.9e-3 / 5e-6);
  assert.ok(Math.abs(ext.signals.VM[i1] - load.signals.VM[i1]) <= 1e-3 * 48, 'antes da inversão = carga constante');
  assert.ok(Math.abs(ext.signals.VM.at(-1) - gen.signals.VM.at(-1)) <= 1e-3 * 48, 'depois da inversão = gerador constante');
});

test('referência cruzando zero (rampa de +300 W a −300 W): sem NaN, tensão contínua e acompanha o regime quase estático', async () => {
  const r = await run([C('V1', 'vdc', { p: 's', n: '0' }, { V: 48 }), C('R1', 'resistor', { p: 's', n: 'a' }, { R: 0.5 }), cap(47, 5e-3),
    cpl({ pdir: 'load', Imax: 200, Vmax: 100, Vmin: 0.5 }, true), C('S1', 'ramp', { y: 'ps' }, { slope: -3000, t0: 0 }), vm()], { tStop: 0.2, dt: 1e-5 });
  const v = r.signals.VM, root = (P) => (48 + Math.sqrt(48 * 48 - 4 * 0.5 * P)) / 2;
  assert.ok(v.every(Number.isFinite));
  for (let k = 1; k < v.length; k++) assert.ok(Math.abs(v[k] - v[k - 1]) < 0.2, `salto em ${k}`);
  // P(t) = −3000·t cruza zero em t = 0 e chega a −600 W; a carga parte de P = 0 (v = 48 V) e vira gerador: v segue a raiz estável com atraso de C·dv/dt
  for (const t of [0.05, 0.1, 0.15, 0.2 - 1e-5]) assert.ok(Math.abs(v[Math.round(t / 1e-5)] - root(-3000 * t)) <= 0.03 * 48, `regime quase estático em ${t}`);
});

test('convergência em dt: a diferença entre P constante e P externo não cresce ao reduzir o passo', async () => {
  const cfg = { pdir: 'gen', P: 1000, Imax: 50, Vmax: 48, Vmin: 1 }, s = generatorStartup({ C: 1e-3, Pg: 1000, Imax: 50, Vmax: 48 });
  const errs = [];
  for (const dt of [8e-6, 4e-6, 2e-6, 1e-6]) {
    const { a, b } = await pair(cfg, [cap(0)], { tStop: 3e-3, dt });
    assert.ok(maxDiff(a, b) <= 1e-3 * 48, `dt ${dt}: ${maxDiff(a, b)}`);
    let e = 0; for (let k = 0; k < b.length; k++) e = Math.max(e, Math.abs(b[k] - s.v(k * dt)));
    errs.push(e);
  }
  for (let k = 1; k < errs.length; k++) assert.ok(errs[k] <= errs[k - 1] * 1.05 + 1e-9, `erro × analítico não cresce: ${errs}`);
});
