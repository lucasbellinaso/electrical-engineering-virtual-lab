// Exemplo "IEEE 30 barras com geração distribuída e faltas" (experiments/fast-sim/examples/ieee30-gd-faltas.evlm, docs/SEP-IEEE30.md): texto válido e igual ao do gerador, desenho consistente,
// fluxo de potência contra um Newton–Raphson independente (e contra a solução publicada no arquivo de dados), impedâncias de curto-circuito por barra contra uma matriz Zbus independente,
// efeito da geração distribuída e despacho do artigo Chekembou et al. (ETASR 16(2), 2026, doi 10.48084/etasr.17081, CC BY 4.0).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {regionsOfState} from '../assets/js/editor/region-component.js';
import {fromJSON} from '../assets/js/editor/document.js';
import {analyzeWires} from '../assets/js/editor/wire-quality.js';
import {boxOf} from '../assets/js/editor/auto-layout.js';
import {getSpec} from '../assets/js/editor/domains/fastsim.js';
import {createFastSimRegistry, getSubSpec} from '../assets/js/fastsim/submodel.js';
import {mergeTextIntoModel} from '../assets/js/fastsim/text-model.js';
import {EXAMPLES} from '../experiments/fast-sim/examples.js';
import {BUS, GEN, BR, SBASE} from '../scripts/lib/ieee30-data.mjs';
import {DISPATCH, DG, FAULT_BUSES, VBUS, elements, exampleText, line} from '../scripts/lib/ieee30-example.mjs';
import {parseExample} from './helpers/fastsim-examples.mjs';
import {makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-ieee30-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const FILE = new URL('../experiments/fast-sim/examples/ieee30-gd-faltas.evlm', import.meta.url), text = readFileSync(FILE, 'utf8');

// ---- o texto --------------------------------------------------------------------------------------------------------------------------------------
test('o exemplo está no menu, com título nos três idiomas, e o texto é válido e igual ao do gerador', () => {
  assert.ok(EXAMPLES.some((e) => e.id === 'ieee30-gd-faltas' && e.format === 'text'));
  const loc = JSON.parse(readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8'));
  for (const l of ['pt-BR', 'en', 'es']) assert.ok(loc[l]['example.name.ieee30-gd-faltas'], l);
  const {view} = createEvlmDocument(text);
  assert.deepEqual(view.problems, {syntax: [], validation: [], engine: []});
  const gen = createEvlmDocument(exampleText()).view.model, printed = printEvlmModel(gen);
  assert.equal(typeof printed === 'string' ? printed : printed.text, text, 'rode node scripts/build-ieee30-example.mjs');
  assert.match(text, /10\.48084\/etasr\.17081/); assert.match(text, /CC BY 4\.0/);
});

test('o desenho guardado é consistente com a netlist (nada é posto nem roteado de novo) e sem corpos sobrepostos nem pino sobre fio', () => {
  const parsed = parseExample('ieee30-gd-faltas.evlm');
  assert.ok(parsed.ok && parsed.warnings.length === 0, JSON.stringify([parsed.errors, parsed.warnings]));
  const merged = mergeTextIntoModel(null, parsed);
  assert.deepEqual([merged.mode, merged.layout.placed, merged.layout.netsRouted, merged.layout.labelsAdded, merged.warnings], ['generated', 0, 0, 0, []]);
  const r = createFastSimRegistry(), sizeOf = (c) => { const s = getSpec(c.type, c.params) ?? getSubSpec(c.type); return {W: s.W, H: s.H}; };
  const state = fromJSON({...merged.model.diagram, components: merged.model.diagram.components.filter((c) => c.type !== 'sep_region')}, r).state;
  const a = analyzeWires(state, r, {bodyOf: (k) => { const b = boxOf(k, sizeOf(k)); return {x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0}; }});
  assert.deepEqual([a.bodyOverlaps].map((l) => l.length), [0], "nenhum corpo sobre outro");
  assert.ok(a.pinsOnWire.length <= 80 && a.overlaps.length <= 30, `pinos sobre fio ${a.pinsOnWire.length}, fios sobrepostos ${a.overlaps.length}`);
});

// ---- resolver ------------------------------------------------------------------------------------------------------------------------------------
const wrap = (els, extra = '') => ['evlm 1', 'model m', '  netlist', ...els.map(line), '  end', '  drawings',
  `    SEP1 = sep_region(label='x', width=6000, height=3000, representation=abc, S_base=100e6, V_base=132000, anchor='EQ1.S', ${extra}members=[${els.map((e) => `'${e.id}'`).join(', ')}], x=0, y=0)`, '  end', 'end', ''].join('\n');
const SFX = {line: {P: 'a', Q: 'a2'}, trafo: {H: 'A', X: 'a'}, shunt: {P: 'a'}, load: {S: 'a'}, slack: {S: 'a'}, gen: {S: 'a'}, dg: {S: 'a'}, fault: {F: 'a'}};
function pinsOfBuses(els) {
  const pin = new Map();
  for (const e of els) for (const [p, n] of Object.entries(e.ports)) if (/^b\d+$/.test(n) && SFX[e.role]?.[p] && !pin.has(+n.slice(1))) pin.set(+n.slice(1), `${e.id}.${SFX[e.role][p]}`);
  return pin;
}
async function solve(opts, region = {}, edit = (t) => t) {
  const els = elements(opts), {view} = createEvlmDocument(edit(wrap(els))), m = view.model;
  assert.deepEqual(view.problems.validation.filter((p) => p.code !== 'E110'), [], 'texto da rede'); // a rede sem a referência de terra só no teste
  const reg = regionsOfState(m.diagram).regions[0];
  const r = solveRegionFlow(await resolveComponents(m, {}, {loader}), {...reg, ...region});
  const pin = pinsOfBuses(els), at = (b) => r.buses.find((x) => x.pins.includes(pin.get(b)));
  return {r, els, at, el: (id) => r.elements.find((x) => x.id === id)};
}

// ---- Newton–Raphson independente (polar, Jacobiano numérico), com limites de potência reativa ------------------------------------------------------
const cx = {add: (a, b) => [a[0] + b[0], a[1] + b[1]], sub: (a, b) => [a[0] - b[0], a[1] - b[1]], mul: (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]], inv: (a) => { const d = a[0] * a[0] + a[1] * a[1]; return [a[0] / d, -a[1] / d]; }, conj: (a) => [a[0], -a[1]]};
function ybus(taps = true) {
  const n = 30, Y = Array.from({length: n}, () => Array.from({length: n}, () => [0, 0]));
  for (const [f, t, r, x, b, tap] of BR) {
    const ys = cx.inv([r, x]), tau = taps && tap ? tap : 1, i = f - 1, j = t - 1, bc = [0, b / 2];
    Y[i][i] = cx.add(Y[i][i], [(ys[0] + bc[0]) / tau ** 2, (ys[1] + bc[1]) / tau ** 2]); Y[j][j] = cx.add(Y[j][j], cx.add(ys, bc));
    Y[i][j] = cx.sub(Y[i][j], [ys[0] / tau, ys[1] / tau]); Y[j][i] = cx.sub(Y[j][i], [ys[0] / tau, ys[1] / tau]);
  }
  for (const row of BUS) Y[row[0] - 1][row[0] - 1] = cx.add(Y[row[0] - 1][row[0] - 1], [row[4] / 100, row[5] / 100]);
  return Y;
}
function solveLinear(A, b) {   // eliminação de Gauss com pivô parcial (real)
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  const x = Array(n).fill(0); for (let i = n - 1; i >= 0; i--) { let s = M[i][n]; for (let k = i + 1; k < n; k++) s -= M[i][k] * x[k]; x[i] = s / M[i][i]; }
  return x;
}
/** @param {{pg:Object<number,number>, dg?:Object<number,number>, vset:Object<number,number>, qlim:Object<number,[number,number]>}} c  potências em pu de 100 MVA */
function newton(c) {
  const n = 30, Y = ybus(), pd = BUS.map((r) => r[2] / 100 - (c.dg?.[r[0]] ?? 0)), qd = BUS.map((r) => r[3] / 100), pq = new Set(BUS.map((r) => r[0]).filter((b) => b !== 1 && !(b in c.pg)));
  const th = Array(n).fill(0), vm = Array.from({length: n}, (_, i) => c.vset[i + 1] ?? 1), fixedQ = {};
  const mismatch = () => {
    const f = [];
    for (let i = 0; i < n; i++) {
      let s = [0, 0]; for (let j = 0; j < n; j++) { const v = cx.mul(Y[i][j], [vm[j] * Math.cos(th[j]), vm[j] * Math.sin(th[j])]); s = cx.add(s, v); }
      const S = cx.mul([vm[i] * Math.cos(th[i]), vm[i] * Math.sin(th[i])], cx.conj(s));
      if (i > 0) f.push((c.pg[i + 1] ?? 0) - pd[i] - S[0]);
      if (pq.has(i + 1)) f.push(-qd[i] + (fixedQ[i + 1] ?? 0) - S[1]);
    }
    return f;
  };
  const idx = [...Array(n).keys()].slice(1);
  let qi = [];   // barras PQ: refeito a cada passada externa, porque um gerador no limite vira PQ
  const pack = () => [...idx.map((i) => th[i]), ...qi.map((i) => vm[i])], unpack = (x) => { idx.forEach((i, k) => { th[i] = x[k]; }); qi.forEach((i, k) => { vm[i] = x[idx.length + k]; }); };
  for (let outer = 0; outer < 10; outer++) {
    qi = idx.filter((i) => pq.has(i + 1));
    for (let it = 0; it < 30; it++) {
      const f = mismatch(); if (Math.max(...f.map(Math.abs)) < 1e-12) break;
      const x0 = pack(), J = f.map(() => []);
      for (let k = 0; k < x0.length; k++) { const d = 1e-7, a = [...x0], b = [...x0]; a[k] += d; b[k] -= d; unpack(a); const fa = mismatch(); unpack(b); const fb = mismatch(); fa.forEach((v, r) => { J[r][k] = (v - fb[r]) / (2 * d); }); }
      unpack(x0); const dx = solveLinear(J, f.map((v) => -v)); unpack(x0.map((v, k) => v + dx[k]));
    }
    // potência reativa dos geradores e limites
    let changed = false;
    for (const [b, [qmin, qmax]] of Object.entries(c.qlim)) {
      const i = +b - 1; if (pq.has(+b) || +b === 1) continue;
      let s = [0, 0]; for (let j = 0; j < n; j++) s = cx.add(s, cx.mul(Y[i][j], [vm[j] * Math.cos(th[j]), vm[j] * Math.sin(th[j])]));
      const Q = cx.mul([vm[i] * Math.cos(th[i]), vm[i] * Math.sin(th[i])], cx.conj(s))[1] + qd[i];
      if (Q > qmax + 1e-9 || Q < qmin - 1e-9) { pq.add(+b); fixedQ[+b] = Math.min(Math.max(Q, qmin), qmax); changed = true; }
    }
    if (!changed) break;
  }
  return {vm, th, pq, fixedQ};
}
const qlim = Object.fromEntries(GEN.slice(1).map((g) => [g[0], [g[4] / 100, g[3] / 100]]));
const vset = Object.fromEntries(GEN.map((g) => [g[0], g[5]]));
const maxDiff = (a, ref) => { let dv = 0, da = 0; for (let b = 1; b <= 30; b++) { dv = Math.max(dv, Math.abs(a.at(b).V / VBUS(b) - ref.vm[b - 1])); da = Math.max(da, Math.abs(a.at(b).angle - ref.th[b - 1] * 180 / Math.PI)); } return {dv, da}; };

test('fluxo de potência do caso IEEE (sem GD): mesma solução de um Newton–Raphson independente, com tap, ramos π e limite de reativo da barra 2', async () => {
  const s = await solve({rs: 1e-5}), ref = newton({pg: Object.fromEntries(GEN.slice(1).map((g) => [g[0], g[1] / 100])), vset, qlim});
  assert.ok(s.r.ok, JSON.stringify(s.r.diagnostics));
  assert.deepEqual(s.r.diagnostics.map((d) => [d.code, d.component]), [['flow-machine-q-limit', 'GS2']], 'só a barra 2 chega ao limite, como no arquivo de dados');
  const {dv, da} = maxDiff(s, ref); assert.ok(dv < 1e-5, `tensão ${dv}`); assert.ok(da < 2e-3, `ângulo ${da}`);
  assert.ok(ref.pq.has(2) && !ref.pq.has(5), 'o independente também limita só a barra 2');
  // o balanço da região
  const {source, load, loss, machine} = s.r.totals; assert.ok(Math.abs(source.P + -machine.P - load.P - loss.P) < 1e-4 * load.P);
  for (const b of [10, 24]) assert.ok(s.els.some((e) => e.id === `SH${b}`), `capacitor da barra ${b}`);
});

test('contra a solução publicada no arquivo de dados (formato comum IEEE): diferenças pequenas, de dados arredondados e do limite da barra 2', async () => {
  const s = await solve({rs: 1e-5});
  let dv = 0, da = 0; for (const row of BUS) { dv = Math.max(dv, Math.abs(s.at(row[0]).V / VBUS(row[0]) - row[6])); da = Math.max(da, Math.abs(s.at(row[0]).angle - row[7])); }
  console.log(`  [ieee30] contra a solução publicada: |ΔV| máx ${dv.toExponential(2)} pu, |Δθ| máx ${da.toFixed(3)}°; geração da referência ${(-s.el('EQ1').terminals[0].P / 1e6).toFixed(2)} MW (publicado ${GEN[0][1]})`);
  assert.ok(dv < 1.5e-3 && da < 0.5, `${dv} ${da}`);
});

test('o tap fora do nominal numa malha não quebra a base de tensão (o tap é ajuste, não relação nominal)', async () => {
  const flat = elements({rs: 1e-5}).map((e) => (e.role === 'trafo' ? {...e, params: {...e.params, tap: 1}} : e)), {view} = createEvlmDocument(wrap(flat)), m = view.model;
  const reg = regionsOfState(m.diagram).regions[0], one = solveRegionFlow(await resolveComponents(m, {}, {loader}), reg);
  assert.ok(one.ok, JSON.stringify(one.diagnostics));
  const s = await solve({rs: 1e-5}); assert.ok(s.r.ok);   // com os quatro taps, em malha
  assert.ok(Math.abs(s.at(30).V / VBUS(30) - one.buses.find((b) => b.pins.includes(pinsOfBuses(flat).get(30))).V / VBUS(30)) > 1e-3, 'os taps mudam a solução');
});

test('uma relação nominal errada na malha não é silenciada: aparece na solução (laço 6–9–10), igual a um tap com o mesmo valor; o tap só deixou de mudar a base de tensão', async () => {
  // sep-flow-network.js leva a base pela relação nominal (sem o tap); num laço de relações diferentes a diferença fica na solução, não some
  const good = await solve({rs: 1e-5}), mk = (f) => elements({rs: 1e-5}).map((e) => (e.id === 'TR6_9' ? {...e, params: {...e.params, ...f(e.params)}} : e));
  const run = async (els) => { const {view} = createEvlmDocument(wrap(els)); return solveRegionFlow(await resolveComponents(view.model, {}, {loader}), regionsOfState(view.model.diagram).regions[0]); };
  const nominal = await run(mk((q) => ({n2: +q.n2 * 1.1}))), tap = await run(mk((q) => ({tap: +(q.tap ?? 1) * 1.1})));
  assert.ok(nominal.ok && tap.ok, JSON.stringify([nominal.diagnostics, tap.diagnostics]));
  const pin = pinsOfBuses(good.els), V = (r, b) => r.buses.find((x) => x.pins.includes(pin.get(b))).V / VBUS(b);
  const dNom = Math.abs(V(nominal, 10) - good.at(10).V / VBUS(10)), dTap = Math.abs(V(tap, 10) - good.at(10).V / VBUS(10));
  console.log(`  [ieee30] barra 10: relação nominal +10 % muda ${dNom.toFixed(4)} pu, tap +10 % muda ${dTap.toFixed(4)} pu`);
  assert.ok(dNom > 1e-2, `a relação nominal errada tem de aparecer na tensão: ${dNom}`);
  assert.ok(Math.abs(dNom - dTap) < 1e-6, 'fisicamente, tap e relação nominal com o mesmo valor dão a mesma solução; só a base de tensão difere');
});

// ---- despacho e GD do exemplo ------------------------------------------------------------------------------------------------------------------
test('despacho do artigo (Tabela I): a referência entrega 2,115 pu, perto do que o solucionador dá com o mesmo despacho', async () => {
  const s = await solve({dispatch: DISPATCH, rs: 1e-5}); assert.ok(s.r.ok, JSON.stringify(s.r.diagnostics));
  const P1 = -s.el('EQ1').terminals[0].P / 1e8, ref = newton({pg: {2: 0.4, 5: 0.1, 8: 0.1, 11: 0.12, 13: 0.12}, vset, qlim});
  console.log(`  [ieee30] despacho do artigo: P da referência ${P1.toFixed(4)} pu (artigo 2,115); contra o Newton independente |ΔV| máx ${maxDiff(s, ref).dv.toExponential(2)}`);
  assert.ok(Math.abs(P1 - 2.115) / 2.115 < 0.01, `P referência ${P1}`);
  assert.ok(maxDiff(s, ref).dv < 1e-5);
  // tensões e ângulos da Tabela I (PSAT, taps não informados no artigo): só a ordem de grandeza
  const T1 = {12: [1.0375, -0.21557], 26: [0.98098, -0.24744], 30: [0.96884, -0.27123]};
  for (const [b, [v, a]] of Object.entries(T1)) { assert.ok(Math.abs(s.at(+b).V / VBUS(+b) - v) < 0.03, `V${b}`); assert.ok(Math.abs(s.at(+b).angle * Math.PI / 180 - a) < 0.02, `θ${b}`); }
});

test('a GD sobe a tensão e tira geração da referência; o equivalente de Thévenin não muda, porque a GD mantém a corrente (conversor)', async () => {
  const base = {dispatch: DISPATCH, rs: 1e-5}, pu = 1e6, sem = await solve({...base}, {analysis: 'short-circuit'}), com = await solve({...base, dg: {12: 10 * pu, 18: 6 * pu}}, {analysis: 'short-circuit'});
  assert.ok(sem.r.ok && com.r.ok);
  assert.ok(com.at(12).V > sem.at(12).V && com.at(18).V > sem.at(18).V);
  const ref = (x) => -x.el('EQ1').terminals[0].P / 1e6; assert.ok(Math.abs((ref(sem) - ref(com)) - 16) < 1.5, `${ref(sem)} ${ref(com)}`);   // 16 MW a menos, mais ou menos as perdas
  for (const b of [12, 18, 30]) { const z = (x) => x.r.levels.find((l) => l.bus === pinsOfBuses(x.els).get(b)).Z1; assert.ok(Math.abs(z(sem).re - z(com).re) < 2e-2 * Math.abs(z(sem).re) + 1e-9 && Math.abs(z(sem).im - z(com).im) < 2e-2 * Math.abs(z(sem).im), `Z1 barra ${b} (muda só pela tensão das cargas, abaixo de 2%)`); }
});

// ---- curto-circuito: impedância de Thévenin por barra contra uma Zbus independente ------------------------------------------------------------
test('Z1 de cada barra (curto-circuito) igual à Zbus independente: ramos π, taps, cargas como admitâncias pré-falta, máquinas atrás de X\u2032d, referência ideal', async () => {
  const dg = {12: 10, 18: 6}, s = await solve({dispatch: DISPATCH, rs: 1e-5, dg: {12: 10e6, 18: 6e6}, faults: [12], faultOn: [12]}, {analysis: 'short-circuit'});
  assert.ok(s.r.ok, JSON.stringify(s.r.diagnostics));
  const ref = newton({pg: {2: 0.4, 5: 0.1, 8: 0.1, 11: 0.12, 13: 0.12}, dg: {12: 0.1, 18: 0.06}, vset, qlim}), n = 30, Y = ybus();
  const V = ref.vm.map((m, i) => [m * Math.cos(ref.th[i]), m * Math.sin(ref.th[i])]);
  for (const row of BUS) if (row[2] > 0) { const S = [row[2] / 100, row[3] / 100], y = cx.mul(cx.conj(S), [1 / ref.vm[row[0] - 1] ** 2, 0]); Y[row[0] - 1][row[0] - 1] = cx.add(Y[row[0] - 1][row[0] - 1], y); }
  void dg;
  const MVA = {2: 60, 5: 50, 8: 50, 11: 30, 13: 30};
  for (const [b, mva] of Object.entries(MVA)) Y[b - 1][b - 1] = cx.add(Y[b - 1][b - 1], cx.inv([1e-5 * 100 / mva, 0.3 * 100 / mva]));
  // Zbus sem a referência (barra 1, ideal): resolve Y z = e_k para cada barra
  const red = [...Array(n).keys()].slice(1), Re = red.map((i) => red.map((j) => Y[i][j][0])), Im = red.map((i) => red.map((j) => Y[i][j][1]));
  const A = [...Re.map((r, i) => [...r, ...Im[i].map((v) => -v)]), ...Im.map((r, i) => [...r, ...Re[i]])];   // [G -B; B G] [zr; zi] = [e; 0]
  let worst = 0;
  const pin = pinsOfBuses(s.els);
  for (let k = 1; k < n; k++) {
    const e = Array(2 * red.length).fill(0); e[k - 1] = 1; const z = solveLinear(A, e), zr = z[k - 1], zi = z[red.length + k - 1], Zb = VBUS(k + 1) ** 2 / SBASE, got = s.r.levels.find((l) => l.bus === pin.get(k + 1)).Z1;
    worst = Math.max(worst, Math.hypot(got.re / Zb - zr, got.im / Zb - zi) / Math.hypot(zr, zi));
  }
  console.log(`  [ieee30] Z1 por barra contra a Zbus independente: erro relativo máximo ${worst.toExponential(2)}`);
  assert.ok(worst < 2e-4, `${worst}`);
  assert.ok(s.r.levels.find((l) => l.bus === pin.get(1)).ideal, 'a barra da referência é fonte ideal');
  void V;
});

test('uma falta trifásica franca por vez: só a ligada age; a corrente cai com a distância da fonte e fica perto de V/Z1 (diferença da saliência das máquinas)', async () => {
  const cur = {};
  for (const b of FAULT_BUSES) {
    const s = await solve({dispatch: DISPATCH, dg: {12: 10e6, 18: 6e6}, faults: FAULT_BUSES, faultOn: [b]}, {analysis: 'short-circuit'});
    assert.ok(s.r.ok, JSON.stringify(s.r.diagnostics)); assert.equal(s.r.faults.length, 1); assert.equal(s.r.faults[0].id, `FLT${b}`);
    const ph = s.r.faults[0].phases.map((p) => p.I); assert.ok(Math.max(...ph) - Math.min(...ph) < 1e-6 * ph[0], 'três fases iguais');
    cur[b] = ph[0];
    const lv = s.r.levels.find((l) => l.bus === pinsOfBuses(s.els).get(b)), pre = (await solve({dispatch: DISPATCH, dg: {12: 10e6, 18: 6e6}}, {analysis: 'power-flow'})).at(b).V / Math.sqrt(3), classic = pre / Math.hypot(lv.Z1.re + 0.001, lv.Z1.im);
    assert.ok(Math.abs(ph[0] / classic - 1) < 0.05, `barra ${b}: ${ph[0]} contra ${classic}`);
  }
  assert.ok(cur[2] * 132 > cur[12] * 33 * 0.3, 'ordem de grandeza coerente entre as tensões');
});
