// Modos que nenhum teste simulava (docs/validation/COBERTURA-MODOS.md), lote das fases presentes e dos tipos de falta, pelo caminho completo do motor (modelo → compilação → simulação), contra soluções
// de circuito escritas aqui, à parte do motor (docs/SEP-LATERALS.md dá a semântica):
// - bancos R/L/C (`resistor3ph`, `capacitor3ph`, `inductor3ph`) com `phases` ≠ ABC: uma fase = um elemento fase–n; duas em Δ = um elemento entre elas; duas em Y = dois elementos até o ponto comum;
// - `fault` com phases BC, AC e C e `fault_dc` com faultType mg e nm: caminhos Rf até o nó da falta e Rg até a terra, fechados em t_on;
// - chaves (`switch`, `switch_nc`) de dois polos e de três polos com `phases`: um polo por fase presente, nos pinos da fase (p/n = A, p2/n2 = B, p3/n3 = C);
// - `transformer3ph` com unidades BC e AC (ligações Δ–Y e Y–Δ) e o neutro do terciário em estrela aberto (grounding3 = open);
// - `voltage_regulator` com phases AB, BC, AC, A e C, posições fixas: autotransformador ideal por fase, Vout − Vn = a·(Vin − Vn), a = 1 + tap·range/(100·steps);
// - `switch_nc` com flowState closed e open no fluxo de potência (solveRegionFlow), contra o divisor de tensão.
// O oráculo é uma análise nodal modificada (MNA) escrita neste arquivo: resistores, fontes com resistência série, admitâncias complexas (fasores) e transformadores ideais. Em CC a conta é exata (10⁻¹²);
// com capacitor e indutor, a amplitude e a fase em regime (mínimos quadrados em períodos inteiros) contra o fasor. Em cada modo as fases ausentes não recebem corrente do componente, o pino de uma fase
// ausente é recusado, e um parâmetro perturbado em 1 % (controle negativo) muda o resultado muito além da tolerância.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveComponents, runModel } from '../assets/js/fastsim/runner.js';
import { solveRegionFlow } from '../assets/js/fastsim/sep-flow.js';
import { normalizeRegion } from '../assets/js/editor/regions.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-modos-fases-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const model = (components, sim = {}) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { decimation: 1, ...sim } });
const run = (components, sim) => runModel(model(components, sim), {}, { loader });
// CC: a conta é exata; o maior desvio medido é ~1e-14 (relativo a max(1, |esperado|)), tolerância 1e-12.
const DC_SIM = { tStop: 3e-4, dt: 1e-4 }, EXACT = 1e-12;

// --- números complexos e MNA escrita à parte -------------------------------------------------------------------------
const cx = (re, im = 0) => ({ re, im });
const add = (a, b) => cx(a.re + b.re, a.im + b.im), sub = (a, b) => cx(a.re - b.re, a.im - b.im), neg = (a) => cx(-a.re, -a.im);
const mul = (a, b) => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const div = (a, b) => { const d = b.re * b.re + b.im * b.im; return cx((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d); };
const abs = (a) => Math.hypot(a.re, a.im), polar = (m, deg) => cx(m * Math.cos(deg * Math.PI / 180), m * Math.sin(deg * Math.PI / 180));
const G = (R) => cx(1 / R), jwC = (Cap, w) => cx(0, w * Cap), jwL = (L, w) => cx(0, -1 / (w * L));   // admitâncias

/** Eliminação de Gauss com pivô parcial, em complexos. */
function solveDense(A, b) {
  const n = b.length, M = A.map((row, i) => [...row, b[i]]);
  for (let k = 0; k < n; k++) {
    let p = k; for (let i = k + 1; i < n; i++) if (abs(M[i][k]) > abs(M[p][k])) p = i;
    if (!(abs(M[p][k]) > 0)) throw new Error('oráculo: rede singular');
    [M[k], M[p]] = [M[p], M[k]];
    for (let i = k + 1; i < n; i++) { const f = div(M[i][k], M[k][k]); for (let j = k; j <= n; j++) M[i][j] = sub(M[i][j], mul(f, M[k][j])); }
  }
  const x = Array(n);
  for (let i = n - 1; i >= 0; i--) { let s = M[i][n]; for (let j = i + 1; j < n; j++) s = sub(s, mul(M[i][j], x[j])); x[i] = div(s, M[i][i]); }
  return x;
}
/**
 * MNA de uma rede passiva com fontes de Norton e transformadores ideais. `Y`: [a, b, y] (admitância y entre a e b); `S`: [a, E, y] (fonte E em série com 1/y, da terra ao nó a);
 * `X`: transformador ideal, lista de enrolamentos [p, q, n] (de p para q, n espiras): (v_p − v_q)/n é a mesma em todos e Σ n·i = 0. Nó '0' = terra. Devolve v(nó).
 */
function mna({ Y = [], S = [], X = [] }) {
  const nodes = new Map(), idx = (n) => { if (n === '0') return -1; if (!nodes.has(n)) nodes.set(n, nodes.size); return nodes.get(n); };
  Y.forEach(([a, b]) => { idx(a); idx(b); }); S.forEach(([a]) => idx(a)); X.forEach((w) => w.forEach(([p, q]) => { idx(p); idx(q); }));
  const nv = nodes.size, N = nv + X.reduce((s, w) => s + w.length - 1, 0), A = Array.from({ length: N }, () => Array.from({ length: N }, () => cx(0))), b = Array.from({ length: N }, () => cx(0));
  const put = (i, j, v) => { if (i >= 0 && j >= 0) A[i][j] = add(A[i][j], v); };
  for (const [p, q, y] of Y) { const i = idx(p), j = idx(q); put(i, i, y); put(j, j, y); put(i, j, neg(y)); put(j, i, neg(y)); }
  for (const [p, E, y] of S) { const i = idx(p); put(i, i, y); b[i] = add(b[i], mul(E, y)); }
  let k = nv;
  for (const w of X) {
    const [p1, q1, n1] = w[0], i1 = idx(p1), j1 = idx(q1);
    for (const [p, q, n] of w.slice(1)) {
      const r = cx(n / n1), i = idx(p), j = idx(q);
      // corrente do enrolamento (entra em p, sai em q) e a do primário, −(n/n1) vezes ela
      put(i, k, cx(1)); put(j, k, cx(-1)); put(i1, k, neg(r)); put(j1, k, r);
      // tensão: v_p − v_q = (n/n1)·(v_p1 − v_q1)
      put(k, i, cx(1)); put(k, j, cx(-1)); put(k, i1, neg(r)); put(k, j1, r);
      k++;
    }
  }
  const x = solveDense(A, b);
  return (n) => { if (n === '0') return cx(0); if (!nodes.has(n)) throw new Error(`oráculo: nó ${n} fora da rede`); return x[nodes.get(n)]; };
}

// --- alimentação e leitura -------------------------------------------------------------------------------------------
// Por condutor k: fonte E_k → amperímetro Ik → Rs_k → nó xk, com carga RL_k de xk à terra e voltímetro Vk em xk. O componente em teste liga-se aos nós xk das fases presentes; numa fase ausente
// a corrente Ik é só a da carga local, E/(Rs + RL).
const DC3 = { E: { a: 10, b: -4, c: 7 }, Rs: { a: 2, b: 3, c: 1.5 }, RL: { a: 20, b: 30, c: 25 } };
const F = 50, W = 2 * Math.PI * F, AC3 = { Vpk: 100, f: F, ph: { a: 0, b: -120, c: 120 }, Rs: { a: 10, b: 12, c: 8 }, RL: { a: 50, b: 40, c: 60 } };
const DCPMN = { E: { p: 100, m: 5, n: -100 }, Rs: { p: 2, m: 1, n: 2.5 }, RL: { p: 20, m: 15, n: 25 } };
function feed(keys, d) {
  const ac = d.f !== undefined, E = (k) => (ac ? polar(d.Vpk, d.ph[k]) : cx(d.E[k]));
  const parts = keys.flatMap((k) => [ac ? C('E' + k, 'vsine', { p: 's' + k, n: '0' }, { Vpk: d.Vpk, f: d.f, phase: d.ph[k] }) : C('E' + k, 'vdc', { p: 's' + k, n: '0' }, { V: d.E[k] }),
    C('I' + k, 'ammeter', { p: 's' + k, n: 'm' + k, i: 'i' + k }, {}), C('RS' + k, 'resistor', { p: 'm' + k, n: 'x' + k }, { R: d.Rs[k] }), C('RL' + k, 'resistor', { p: 'x' + k, n: '0' }, { R: d.RL[k] }),
    C('V' + k, 'voltmeter', { p: 'x' + k, v: 'v' + k }, { grounded: 1 })]);
  const S = keys.map((k) => ['x' + k, E(k), G(d.Rs[k])]), Y = keys.map((k) => ['x' + k, '0', G(d.RL[k])]);
  const read = (v) => Object.fromEntries(keys.flatMap((k) => [['V' + k, v('x' + k)], ['I' + k, div(sub(E(k), v('x' + k)), cx(d.Rs[k]))]]));
  const local = (k) => (ac ? null : d.E[k] / (d.Rs[k] + d.RL[k]));   // corrente de linha sem o componente (CC)
  return { parts, S, Y, read, local };
}
/** Cargas de saída: resistor de `net`+k à terra e voltímetro `meter`+k. */
function loads(keys, R, net = 'y', meter = 'W') {
  return { parts: keys.flatMap((k) => [C('RO' + net + k, 'resistor', { p: net + k, n: '0' }, { R: R[k] }), C(meter + k, 'voltmeter', { p: net + k, v: meter + k }, { grounded: 1 })]),
    Y: keys.map((k) => [net + k, '0', G(R[k])]), read: (v) => Object.fromEntries(keys.map((k) => [meter + k, v(net + k)])) };
}
const sig = (r, name) => { const s = r.signals[name]; assert.ok(s, `sinal ${name} ausente (há: ${Object.keys(r.signals).join(', ')})`); return s; };
/** CC: cada amostra em [t0, t1] de cada sinal de `want` (complexo, parte real) dentro de tol·max(1, |esperado|). Devolve o maior desvio relativo. */
function checkDC(r, want, tol, label, [t0, t1] = [-Infinity, Infinity]) {
  let worst = 0, n = 0;
  for (const [name, z] of Object.entries(want)) {
    const s = sig(r, name), exp = z.re ?? z;
    for (let i = 0; i < r.t.length; i++) {
      if (r.t[i] < t0 - 1e-12 || r.t[i] > t1 + 1e-12) continue;
      const e = Math.abs(s[i] - exp) / Math.max(1, Math.abs(exp)); worst = Math.max(worst, e); n++;
      assert.ok(e <= tol, `${label} ${name}(t=${r.t[i]}): ${s[i]} != ${exp} (tol ${tol})`);
    }
  }
  assert.ok(n > 0, `${label}: nenhuma amostra conferida`);
  return worst;
}
/** Maior desvio relativo entre os sinais e `want` em [t0, t1] (controle negativo). */
function gapDC(r, want, [t0, t1] = [-Infinity, Infinity]) {
  let g = 0;
  for (const [name, z] of Object.entries(want)) { const s = sig(r, name), exp = z.re ?? z; r.t.forEach((t, i) => { if (t >= t0 - 1e-12 && t <= t1 + 1e-12) g = Math.max(g, Math.abs(s[i] - exp) / Math.max(1, Math.abs(exp))); }); }
  return g;
}
/** Fasor (convenção y = Im{Y·e^{jωt}}, referência seno) por mínimos quadrados nos últimos `periods` períodos completos. */
function fit(t, y, periods = 5) {
  const T0 = 1 / F; let ss = 0, sc = 0, cc = 0, ys = 0, yc = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] < t[t.length - 1] - periods * T0 + 1e-12) continue;
    const s = Math.sin(W * t[i]), c = Math.cos(W * t[i]); ss += s * s; sc += s * c; cc += c * c; ys += y[i] * s; yc += y[i] * c;
  }
  const det = ss * cc - sc * sc; return cx((ys * cc - yc * sc) / det, (yc * ss - ys * sc) / det);   // y ≈ a·sen + b·cos = Im{(a + jb)·e^{jωt}}
}
/** CA em regime: |fasor ajustado − fasor do oráculo| ≤ tol·escala, com a escala = maior módulo entre os esperados do mesmo tipo (tensões V/W, correntes I). */
function checkAC(r, want, tol, label) {
  const scale = (name) => Math.max(...Object.entries(want).filter(([n]) => (n[0] === 'I') === (name[0] === 'I')).map(([, z]) => abs(z)));
  let worst = 0;
  for (const [name, z] of Object.entries(want)) {
    const got = fit(r.t, sig(r, name)), e = abs(sub(got, z)) / scale(name); worst = Math.max(worst, e);
    assert.ok(e <= tol, `${label} ${name}: |${got.re}+j${got.im} − (${z.re}+j${z.im})| / escala = ${e} (tol ${tol})`);
  }
  return worst;
}
const gapAC = (r, want) => Math.max(...Object.entries(want).map(([name, z]) => abs(sub(fit(r.t, sig(r, name)), z)) / Math.max(1, abs(z))));
const pick = (set, net, s = '') => Object.fromEntries([...set.toLowerCase()].map((k) => [k + s, net + k]));
const ABSENT = (set) => [...'abc'].filter((k) => !set.toLowerCase().includes(k));

// --- bancos R/L/C ----------------------------------------------------------------------------------------------------
/** Elementos do banco no oráculo: [de, para]. Uma fase: fase–n; Δ: entre as duas fases (o elemento k vai da fase k à seguinte); Y: cada fase até o ponto comum flutuante; Yg: até n. */
function bankPairs(set, connection, n = '0') {
  const ph = [...set.toLowerCase()];
  if (ph.length === 1) return [['x' + ph[0], n]];
  if (connection === 'D') return [['x' + ph[0], 'x' + ph[1]]];   // duas fases em Δ: um elemento só, entre elas
  return ph.map((k) => ['x' + k, connection === 'Y' ? 'NB' : n]);
}

test('resistor3ph com phases AB e BC (Δ, Y e Yg): elementos das fases presentes contra a MNA em CC, 1e-12; a fase ausente só alimenta a carga local; pino ausente recusado', async () => {
  const R = 5, f = feed(['a', 'b', 'c'], DC3);
  for (const set of ['AB', 'BC']) for (const connection of ['D', 'Y', 'Yg']) {
    const label = `resistor3ph ${set} ${connection}`, grounded = connection === 'Yg';
    const bank = C('B', 'resistor3ph', { ...pick(set, 'x'), ...(grounded ? { n: 'nn' } : {}) }, { phases: set, connection, R });
    const r = await run([...f.parts, bank, ...(grounded ? [C('IN', 'ammeter', { p: 'nn', n: '0', i: 'in' }, {})] : [])], DC_SIM);
    const oracle = (Rx) => { const v = mna({ S: f.S, Y: [...f.Y, ...bankPairs(set, connection).map(([p, q]) => [p, q, G(Rx)])] }); return { v, want: f.read(v) }; };
    const { v, want } = oracle(R);
    // Yg: a corrente de neutro é a soma das correntes das fases presentes até a terra
    if (grounded) want.IN = [...set.toLowerCase()].reduce((s, k) => s + v('x' + k).re / R, 0);
    checkDC(r, want, EXACT, label);
    for (const k of ABSENT(set)) assert.ok(Math.abs(sig(r, 'I' + k)[0] - f.local(k)) <= 1e-12, `${label}: fase ${k} ausente`);
    // Δ e Y isolada: o que entra por uma fase sai pela outra
    if (!grounded) { const into = (k) => sig(r, 'I' + k)[0] - sig(r, 'V' + k)[0] / DC3.RL[k], [p, q] = [...set.toLowerCase()]; assert.ok(Math.abs(into(p) + into(q)) <= EXACT, `${label}: soma ${into(p)} + ${into(q)}`); }
    assert.ok(gapDC(r, oracle(1.01 * R).want) > 1e-5, `${label}: controle negativo (R + 1 %)`);
  }
  await assert.rejects(run([...f.parts, C('B', 'resistor3ph', { a: 'xa', b: 'xb', c: 'xc' }, { phases: 'BC', connection: 'D', R })], DC_SIM), /porta desconhecida 'a'/);
  await assert.rejects(run([...f.parts, C('B', 'resistor3ph', { a: 'xa', b: 'xb', c: 'xc' }, { phases: 'AB', connection: 'D', R })], DC_SIM), /porta desconhecida 'c'/);
});

// Regime senoidal: 50 Hz, dt = 10 µs (2000 amostras por período), 0,2 s (constantes de tempo ≤ 2,4 ms: o transitório cai abaixo de e⁻⁸⁰), ajuste nos últimos 5 períodos. A rede linear é discretizada
// pela exponencial da matriz, então o regime amostrado coincide com o fasor: o maior desvio medido é 2,4e-12 da escala; tolerância 2e-11.
const AC_SIM = { tStop: 0.2, dt: 1e-5 }, AC_TOL = 2e-11;
/** Fase ausente em CA: a linha alimenta só a carga local, I/V = 1/RL (real), sem parcela do banco; medido 7e-15 relativo, tolerância 1e-12. */
const onlyLocalAC = (r, k, label) => { const iv = div(fit(r.t, sig(r, 'I' + k)), fit(r.t, sig(r, 'V' + k))); assert.ok(abs(sub(iv, G(AC3.RL[k]))) * AC3.RL[k] <= EXACT, `${label}: fase ${k} ausente (I/V = ${iv.re}+j${iv.im})`); };

test('capacitor3ph com phases BC, AC, A, B e C: fasores de tensão e corrente em regime contra a MNA, 2e-11 da escala; fase ausente sem corrente do banco', async () => {
  const Cap = 100e-6, f = feed(['a', 'b', 'c'], AC3);
  for (const [set, connection] of [['BC', 'D'], ['BC', 'Yg'], ['AC', 'Y'], ['AC', 'D'], ['A'], ['B'], ['C']]) {
    const label = `capacitor3ph ${set} ${connection ?? ''}`, grounded = set.length === 1 || connection === 'Yg';
    const r = await run([...f.parts, C('B', 'capacitor3ph', { ...pick(set, 'x'), ...(grounded ? { n: 'nn' } : {}) }, { phases: set, ...(connection ? { connection } : {}), C: Cap }),
      ...(grounded ? [C('IN', 'ammeter', { p: 'nn', n: '0', i: 'in' }, {})] : [])], AC_SIM);
    const oracle = (Cx) => { const v = mna({ S: f.S, Y: [...f.Y, ...bankPairs(set, connection).map(([p, q]) => [p, q, jwC(Cx, W)])] }), want = f.read(v);
      if (grounded) want.IN = [...set.toLowerCase()].reduce((s, k) => add(s, mul(v('x' + k), jwC(Cx, W))), cx(0)); return want; };
    checkAC(r, oracle(Cap), AC_TOL, label);
    // a fase ausente tem só a carga local: corrente em fase com a tensão, I = V/RL + nada do banco
    for (const k of ABSENT(set)) onlyLocalAC(r, k, label);
    assert.ok(gapAC(r, oracle(1.01 * Cap)) > 50 * AC_TOL, `${label}: controle negativo (C + 1 %)`);
  }
  await assert.rejects(run([...f.parts, C('B', 'capacitor3ph', { a: 'xa', b: 'xb', n: '0' }, { phases: 'B', C: Cap })], AC_SIM), /porta desconhecida 'a'/);
});

test('inductor3ph com phases A: um indutor fase a–n; fasores em regime contra a MNA, 2e-11 da escala; B e C sem corrente do banco', async () => {
  const L = 20e-3, f = feed(['a', 'b', 'c'], AC3);
  const r = await run([...f.parts, C('B', 'inductor3ph', { a: 'xa', n: 'nn' }, { phases: 'A', L }), C('IN', 'ammeter', { p: 'nn', n: '0', i: 'in' }, {})], AC_SIM);
  const oracle = (Lx) => { const v = mna({ S: f.S, Y: [...f.Y, ['xa', '0', jwL(Lx, W)]] }), want = f.read(v); want.IN = mul(v('xa'), jwL(Lx, W)); return want; };
  checkAC(r, oracle(L), AC_TOL, 'inductor3ph A');
  for (const k of ['b', 'c']) onlyLocalAC(r, k, 'inductor3ph A');
  assert.ok(gapAC(r, oracle(1.01 * L)) > 50 * AC_TOL, 'controle negativo (L + 1 %)');
  await assert.rejects(run([...f.parts, C('B', 'inductor3ph', { a: 'xa', b: 'xb', n: '0' }, { phases: 'A', L })], AC_SIM), /porta desconhecida 'b'/);
});

// --- faltas --------------------------------------------------------------------------------------------------------
// Cada caminho da falta é uma chave de Rf fechada a partir de t_on; aberta, a chave é uma fuga de 1 GΩ (FAULT_ROFF, a "falta extinta tem 1 GΩ" de tests/sep-switch-poles.test.mjs), que entra no oráculo
// de antes. Com Rg até a terra nas faltas à terra. MNA exata nos dois trechos (EXACT).
const T_ON = 1.05e-3, FAULT_SIM = { tStop: 2.5e-3, dt: 1e-4 }, BEFORE = [0, T_ON - 1e-4], AFTER = [T_ON + 2e-4, Infinity], ROFF = 1e9;

test('fault com phases BC, AC e C: caminhos das fases do tipo de falta (abc = todas as do ramal), Rf e Rg contra a MNA em CC, 1e-12; sem terra, nenhuma corrente no retorno', async () => {
  const Rf = 0.5, Rg = 0.8, f = feed(['a', 'b', 'c'], DC3);
  const cases = { BC: ['bcg', 'bc', 'abc', 'bg'], AC: ['cag', 'ca', 'abcg', 'ag'], C: ['cg', 'abcg'] };
  for (const [set, types] of Object.entries(cases)) for (const faultType of types) {
    // fases do tipo: as letras antes do g final; abc = todas as fases do ramal
    const label = `fault ${set} ${faultType}`, core = faultType.replace(/g$/, ''), grounded = core !== faultType, phases = core === 'abc' ? [...set.toLowerCase()] : [...core];
    const r = await run([...f.parts, C('F', 'fault', { ...pick(set, 'x'), n: 'fn' }, { phases: set, faultType, Rf, Rg, t_on: T_ON }), C('IG', 'ammeter', { p: 'fn', n: '0', i: 'ig' }, {})], FAULT_SIM);
    const oracle = (Rfx) => { const v = mna({ S: f.S, Y: [...f.Y, ...phases.map((k) => ['x' + k, 'NF', G(Rfx)]), ...(grounded ? [['NF', '0', G(Rg)]] : [])] }), want = f.read(v); want.IG = grounded ? v('NF').re / Rg : 0; return want; };
    checkDC(r, oracle(ROFF), EXACT, label + ' antes', BEFORE);
    checkDC(r, oracle(Rf), EXACT, label + ' depois', AFTER);
    for (const k of ABSENT(set)) assert.ok(Math.abs(sig(r, 'I' + k).at(-1) - f.local(k)) <= 1e-12, `${label}: fase ${k} ausente`);
    assert.ok(gapDC(r, oracle(1.01 * Rf), AFTER) > 1e-5, `${label}: controle negativo (Rf + 1 %)`);
  }
  // tipos que pedem fases que o ramal não tem, e a falta de uma fase só sem terra
  await assert.rejects(run([...f.parts, C('F', 'fault', { c: 'xc', n: '0' }, { phases: 'C', faultType: 'bc' })], FAULT_SIM), /envolve fases que o ramal não tem/);
  await assert.rejects(run([...f.parts, C('F', 'fault', { b: 'xb', c: 'xc', n: '0' }, { phases: 'BC', faultType: 'ag' })], FAULT_SIM), /envolve fases que o ramal não tem/);
  await assert.rejects(run([...f.parts, C('F', 'fault', { c: 'xc', n: '0' }, { phases: 'C', faultType: 'abc' })], FAULT_SIM), /sem terra precisa de duas fases/);
  await assert.rejects(run([...f.parts, C('F', 'fault', { a: 'xa', c: 'xc', n: '0' }, { phases: 'C', faultType: 'cg' })], FAULT_SIM), /porta desconhecida 'a'/);
});

test('fault_dc com faultType mg e nm (condutores PMN): m–Rf–f–Rg–terra e n–Rf–f–Rf–m contra a MNA em CC, 1e-12; nm não usa a terra', async () => {
  const Rf = 0.5, Rg = 0.8, f = feed(['p', 'm', 'n'], DCPMN);
  for (const [faultType, who, grounded] of [['mg', ['m'], true], ['nm', ['n', 'm'], false]]) {
    const label = `fault_dc ${faultType}`;
    const r = await run([...f.parts, C('F', 'fault_dc', { p: 'xp', m: 'xm', n: 'xn', g: 'fg' }, { conductors: 'PMN', faultType, Rf, Rg, t_on: T_ON }), C('IG', 'ammeter', { p: 'fg', n: '0', i: 'ig' }, {})], FAULT_SIM);
    const oracle = (Rfx) => { const v = mna({ S: f.S, Y: [...f.Y, ...who.map((k) => ['x' + k, 'NF', G(Rfx)]), ...(grounded ? [['NF', '0', G(Rg)]] : [])] }), want = f.read(v); want.IG = grounded ? v('NF').re / Rg : 0; return want; };
    checkDC(r, oracle(ROFF), EXACT, label + ' antes', BEFORE);
    checkDC(r, oracle(Rf), EXACT, label + ' depois', AFTER);
    // p não participa: a corrente dele é só a da carga local
    assert.ok(Math.abs(sig(r, 'Ip').at(-1) - f.local('p')) <= 1e-12, `${label}: p fora da falta`);
    assert.ok(gapDC(r, oracle(1.01 * Rf), AFTER) > 1e-5, `${label}: controle negativo (Rf + 1 %)`);
  }
  await assert.rejects(run([...f.parts, C('F', 'fault_dc', { p: 'xp', n: 'xn', g: '0' }, { conductors: 'PN', faultType: 'mg' })], FAULT_SIM), /envolve condutores que o conjunto PN não tem/);
});

// --- chaves ----------------------------------------------------------------------------------------------------------
// Polo k da chave entre xk e yk, com carga RO de yk à terra; o comando vai de 0 a 1 em t0. Aberta, cada polo é Roff; fechada, Ron (valores escritos, não os padrões).
const SW = { Ron: 0.05, Roff: 2e4 }, RO = { a: 4, b: 6, c: 5 };
/** Pinos do polo de cada fase: com 1 ou 2 polos, p/n e p2/n2 na ordem; com 3 ou 4, a fase A é p/n, B p2/n2, C p3/n3. */
const POLE_PIN = { a: ['p', 'n'], b: ['p2', 'n2'], c: ['p3', 'n3'] };

test('switch e switch_nc de dois polos e de três polos com phases: cada polo presente é Ron fechado e Roff aberto, pelo comando comum, contra a MNA em CC, 1e-12; fase ausente sem polo', async () => {
  const f = feed(['a', 'b', 'c'], DC3), out = loads(['a', 'b', 'c'], RO);
  const cases = [['switch', '2', 'AB'], ...['AB', 'BC', 'A', 'B', 'C'].map((s) => ['switch', '3', s]), ['switch_nc', '2', 'AB'], ...['AB', 'BC', 'AC', 'A', 'B', 'C'].map((s) => ['switch_nc', '3', s])];
  for (const [type, poles, set] of cases) {
    // dois polos não têm fase: ficam nas fases a e b deste circuito, pelos pinos p/n e p2/n2
    const label = `${type} ${poles} polos ${poles === '3' ? set : ''}`, ph = [...set.toLowerCase()];
    const ports = Object.fromEntries(ph.flatMap((k) => { const [p, n] = POLE_PIN[k]; return [[p, 'x' + k], [n, 'y' + k]]; }));
    const r = await run([...f.parts, ...out.parts, C('ST', 'step', { y: 'cmd' }, { t0: T_ON, before: 0, after: 1 }), C('S', type, { ...ports, g: 'cmd' }, { poles, ...(poles === '3' ? { phases: set } : {}), ...SW })], FAULT_SIM);
    const oracle = (R) => { const v = mna({ S: f.S, Y: [...f.Y, ...out.Y, ...ph.map((k) => ['x' + k, 'y' + k, G(R)])] }); return { ...f.read(v), ...out.read(v) }; };
    const [before, after] = type === 'switch' ? [SW.Roff, SW.Ron] : [SW.Ron, SW.Roff];   // NF: fechada com o comando em 0
    checkDC(r, oracle(before), EXACT, label + ' antes', BEFORE);
    checkDC(r, oracle(after), EXACT, label + ' depois', AFTER);
    for (const k of ABSENT(set)) { assert.equal(sig(r, 'W' + k).at(-1), 0, `${label}: saída ${k} sem polo`); assert.ok(Math.abs(sig(r, 'I' + k).at(-1) - f.local(k)) <= 1e-12, `${label}: fase ${k} ausente`); }
    assert.ok(gapDC(r, oracle(1.01 * SW.Ron), type === 'switch' ? AFTER : BEFORE) > 1e-6, `${label}: controle negativo (Ron + 1 %)`);
  }
  // com três polos e phases = B, o polo da fase A (p/n) não existe
  await assert.rejects(run([...f.parts, ...out.parts, C('K', 'constant', { y: 'cmd' }, { value: 1 }), C('S', 'switch', { p: 'xa', n: 'ya', p2: 'xb', n2: 'yb', g: 'cmd' }, { poles: '3', phases: 'B', ...SW })], FAULT_SIM), /porta desconhecida 'p'/);
});

test('switch_nc no fluxo de potência: flowState closed fecha os polos contra o comando e dá o divisor E·R/(R + Ron); open deixa a carga sem tensão', async () => {
  const VLL = 13800, E = VLL / Math.sqrt(3), R = 60, Ron = 0.5, parts = (flowState, value) => [C('EQ', 'vsine3', { ...pick('ABC', 'g'), n: '0' }, { Vll: VLL }),
    C('S1', 'switch_nc', { ...Object.fromEntries(['a', 'b', 'c'].flatMap((k) => { const [p, n] = POLE_PIN[k]; return [[p, 'g' + k], [n, 'y' + k]]; })), g: 'cmd' }, { poles: '3', Ron, flowState }),
    C('K', 'constant', { y: 'cmd' }, { value }), C('RL', 'resistor3ph', { ...pick('ABC', 'y'), n: '0' }, { R, connection: 'Yg' })];
  const flow = async (p) => { const n = normalizeRegion({ id: 'SEP1', rect: { x: 0, y: 0, w: 800, h: 400 }, members: p.map((q) => q.id), Sbase: 1e6, representation: 'abc', mode: 'steady', analysis: 'power-flow' }); assert.deepEqual(n.diagnostics, []); return solveRegionFlow(await resolveComponents(model(p), {}, { loader }), n.region); };
  const bus = (r, pin) => r.buses.find((b) => b.pins.includes(pin)), el = (r, id) => r.elements.find((e) => e.id === id);
  // comando 1: a NF estaria aberta; flowState = closed manda fechar
  const closed = await flow(parts('closed', 1)); assert.ok(closed.ok, JSON.stringify(closed.diagnostics));
  assert.deepEqual(el(closed, 'S1').closed, [true, true, true]);
  const want = E * R / (R + Ron);
  // rede linear: o Newton acerta na primeira iteração; medido 2e-16, tolerância 1e-12 no módulo e 1e-9° no ângulo (a fase k atrasada de 120°·k)
  bus(closed, 'RL.a').phases.forEach((p, k) => { assert.ok(Math.abs(p.V / want - 1) <= EXACT, `fase ${k}: ${p.V} != ${want}`); assert.ok(Math.abs(((p.angle + 120 * k + 540) % 360) - 180) <= 1e-9, `ângulo ${k}: ${p.angle}`); });
  // controle negativo: com Ron = 0 (a fonte direto na carga) a tensão seria E, longe da tolerância
  assert.ok(Math.abs(bus(closed, 'RL.a').phases[0].V / E - 1) > 1e-3);
  // comando 0: a NF estaria fechada; flowState = open manda abrir
  const open = await flow(parts('open', 0));
  assert.deepEqual(el(open, 'S1').closed, [false, false, false]);
  assert.equal(bus(open, 'RL.a').live, false); assert.deepEqual(open.diagnostics.map((d) => d.code), ['flow-no-reference']);
});

// --- transformador trifásico -----------------------------------------------------------------------------------------
// Nível ideal (relação n1:n2 por unidade, sem perdas nem magnetização): vale em CC, e a MNA com transformadores ideais é exata. A unidade k liga, em cada lado, a fase k ao neutro (Y) ou à fase seguinte (Δ).
const N1 = 3, N2 = 1.2;
const unitEnds = (k, conn, side, neutral) => { const nx = 'abc'['abc'.indexOf(k) + 1] ?? 'a'; return conn === 'D' ? [side + k, side + nx] : [side + k, neutral]; };

test('transformer3ph com phases BC e AC (Δ–Y e Y–Δ, ideal): unidades presentes contra a MNA com transformadores ideais em CC, 1e-12; a fase do primário sem unidade só alimenta a carga local', async () => {
  const f = feed(['a', 'b', 'c'], DC3), up = { a: 'A', b: 'B', c: 'C' };
  for (const set of ['BC', 'AC']) for (const [conn1, conn2] of [['D', 'Y'], ['Y', 'D']]) {
    const label = `transformer3ph ${set} ${conn1}–${conn2}`, units = [...set.toLowerCase()];
    // fases tocadas em cada lado: as das pontas das unidades
    const side1 = [...new Set(units.flatMap((k) => unitEnds(k, conn1, '', null)).filter(Boolean))].sort(), side2 = [...new Set(units.flatMap((k) => unitEnds(k, conn2, '', null)).filter(Boolean))].sort();
    const out = loads(side2, RO);
    const T = C('T', 'transformer3ph', { ...Object.fromEntries(side1.map((k) => [up[k], 'x' + k])), ...Object.fromEntries(side2.map((k) => [k, 'y' + k])) },
      { phases: set, level: 'ideal', conn1, conn2, grounding1: 'solid', grounding2: 'solid', n1: N1, n2: N2 });
    const r = await run([...f.parts, ...out.parts, T], DC_SIM);
    const oracle = (n2) => { const v = mna({ S: f.S, Y: [...f.Y, ...out.Y], X: units.map((k) => [[...unitEnds(k, conn1, 'x', '0'), N1], [...unitEnds(k, conn2, 'y', '0'), n2]]) }); return { ...f.read(v), ...out.read(v) }; };
    checkDC(r, oracle(N2), EXACT, label);
    for (const k of ABSENT(side1.join(''))) assert.ok(Math.abs(sig(r, 'I' + k)[0] - f.local(k)) <= 1e-12, `${label}: fase ${k} do primário sem unidade`);
    assert.ok(gapDC(r, oracle(1.01 * N2)) > 1e-5, `${label}: controle negativo (n2 + 1 %)`);
    // o pino de uma fase que nenhuma unidade toca não existe
    const missing = ABSENT(side2.join(''));
    if (missing.length) await assert.rejects(run([...f.parts, ...out.parts, { ...T, ports: { ...T.ports, [missing[0]]: 'y' + missing[0] } }], DC_SIM), new RegExp(`porta desconhecida '${missing[0]}'`));
  }
});

test('transformer3ph com três enrolamentos e grounding3 = open: o neutro do terciário em Y fica num nó próprio, flutuante, mesmo com o pino tn na terra; pin com tn na terra aterra-o (MNA, 1e-12)', async () => {
  const f = feed(['a', 'b', 'c'], DC3), sec = loads(['a', 'b', 'c'], RO), RT = { a: 3, b: 5, c: 8 }, ter = loads(['a', 'b', 'c'], RT, 't', 'U'), n2 = 1.5, n3 = 1;
  const T = (grounding3) => C('T', 'transformer3ph', { A: 'xa', B: 'xb', C: 'xc', a: 'ya', b: 'yb', c: 'yc', n: '0', t1: 'ta', t2: 'tb', t3: 'tc', tn: '0' },
    { windings: '3', level: 'ideal', conn1: 'Y', grounding1: 'solid', conn2: 'Y', conn3: 'Y', grounding3, n1: N1, n2, n3 });
  const oracle = (tn, n3x = n3) => { const v = mna({ S: f.S, Y: [...f.Y, ...sec.Y, ...ter.Y], X: ['a', 'b', 'c'].map((k) => [['x' + k, '0', N1], ['y' + k, '0', n2], ['t' + k, tn, n3x]]) }); return { ...f.read(v), ...sec.read(v), ...ter.read(v) }; };
  const open = await run([...f.parts, ...sec.parts, ...ter.parts, T('open')], DC_SIM);
  checkDC(open, oracle('TN'), EXACT, 'grounding3 open');
  // controle negativo: o mesmo com o neutro aterrado (outra solução, pois as cargas do terciário são desiguais) e com n3 + 1 %
  assert.ok(gapDC(open, oracle('0')) > 1e-2, 'open ≠ neutro aterrado');
  assert.ok(gapDC(open, oracle('TN', 1.01 * n3)) > 1e-5, 'controle negativo (n3 + 1 %)');
  // o terciário flutuante: as correntes das três cargas do terciário somam zero
  const sum = ['a', 'b', 'c'].reduce((s, k) => s + sig(open, 'U' + k)[0] / RT[k], 0); assert.ok(Math.abs(sum) <= EXACT, `Σ i terciário = ${sum}`);
  checkDC(await run([...f.parts, ...sec.parts, ...ter.parts, T('pin')], DC_SIM), oracle('0'), EXACT, 'grounding3 pin (tn na terra)');
});

// --- regulador de tensão ---------------------------------------------------------------------------------------------
// Posições fixas (control = fixed): por fase presente, autotransformador ideal entre fase e ponto comum, Vout − Vn = a·(Vin − Vn), Iin = a·Iout, a = 1 + tap·range/(100·steps) (docs/SEP-VOLTAGE-REGULATOR.md),
// com Rs do lado da saída. Vale em CC. Com grounding = pin e o ponto comum num nó próprio (aqui, um amperímetro até a terra), o motor põe 1 GΩ entre cada entrada e o ponto comum (model.js), que entra no oráculo.
const TAPS = { a: 8, b: -5, c: 16 }, RANGE = 10, STEPS = 16, ratio = (tap) => 1 + tap * RANGE / (100 * STEPS);

test('voltage_regulator com phases AB, BC, AC, A e C (posições fixas): Vout = a·Vin por fase presente, com e sem Rs, ponto comum na terra ou no pino, contra a MNA em CC', async () => {
  const f = feed(['a', 'b', 'c'], DC3), out = loads(['a', 'b', 'c'], RO);
  const cases = [['AB', 'solid', 0], ['BC', 'pin', 0.5], ['AC', 'solid', 0.5], ['A', 'pin', 0], ['C', 'solid', 0.3], ['AB', 'pin', 0.3]];
  for (const [set, grounding, Rs] of cases) {
    const label = `voltage_regulator ${set} ${grounding} Rs=${Rs}`, ph = [...set.toLowerCase()], pin = grounding === 'pin';
    const taps = Object.fromEntries(ph.map((k) => ['tap' + k.toUpperCase(), TAPS[k]]));
    const r = await run([...f.parts, ...out.parts, C('RV', 'voltage_regulator', { ...pick(set, 'x'), ...pick(set, 'y', '2'), ...(pin ? { n: 'nn' } : {}) }, { phases: set, grounding, control: 'fixed', range: RANGE, steps: STEPS, Rs, ...taps }),
      ...(pin ? [C('IN', 'ammeter', { p: 'nn', n: '0', i: 'in' }, {})] : [])], DC_SIM);
    const oracle = (shift = 0) => {
      const inner = (k) => (Rs > 0 ? 'r' + k : 'y' + k), leak = pin ? ph.map((k) => ['x' + k, '0', G(ROFF)]) : [];
      const v = mna({ S: f.S, Y: [...f.Y, ...out.Y, ...leak, ...(Rs > 0 ? ph.map((k) => ['r' + k, 'y' + k, G(Rs)]) : [])], X: ph.map((k) => [['x' + k, '0', 1], [inner(k), '0', ratio(TAPS[k] + shift)]]) });
      const want = { ...f.read(v), ...out.read(v) };
      // o que entra (a·Iout) menos o que sai (Iout) volta pelo ponto comum, com a fuga
      if (pin) want.IN = ph.reduce((s, k) => s + (ratio(TAPS[k] + shift) - 1) * v('y' + k).re / RO[k] + v('x' + k).re / ROFF, 0);
      return want;
    };
    checkDC(r, oracle(), EXACT, label);
    for (const k of ABSENT(set)) { assert.equal(sig(r, 'W' + k).at(-1), 0, `${label}: saída ${k} ausente`); assert.ok(Math.abs(sig(r, 'I' + k).at(-1) - f.local(k)) <= 1e-12, `${label}: fase ${k} ausente`); assert.equal(r.signals['RV.tap' + k.toUpperCase()], undefined); }
    for (const k of ph) assert.equal(sig(r, 'RV.tap' + k.toUpperCase()).at(-1), TAPS[k], `${label}: posição ${k}`);
    assert.ok(gapDC(r, oracle(1)) > 1e-4, `${label}: controle negativo (uma posição acima)`);
  }
  await assert.rejects(run([...f.parts, ...out.parts, C('RV', 'voltage_regulator', { a: 'xa', c: 'xc', a2: 'ya', c2: 'yc', b: 'xb' }, { phases: 'AC', grounding: 'solid', control: 'fixed' })], DC_SIM), /porta desconhecida 'b'/);
});
