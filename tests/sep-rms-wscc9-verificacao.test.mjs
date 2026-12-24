// Verificação do motor RMS (não é validação contra a literatura): WSCC 9 barras, modelo clássico, falta trifásica na barra 7 e abertura da linha 5–7.
// O integrador independente abaixo (Kron + RK4 de passo fixo) não usa nenhum código do motor, só os mesmos dados e o mesmo ponto de operação do fluxo
// (o fluxo em si já é verificado contra SciPy em tests/sep-case9.test.mjs).
// Numeração: o case9 do MATPOWER renumera o WSCC de Anderson & Fouad (A→M: 5→9, 6→5, 7→8, 8→7, 9→6; barras 1–4 iguais), então a barra 7 e a linha 5–7 do
// texto original são aqui a barra 8 e a linha 8–9.
// Dados da rede: MATPOWER case9 (BSD-3), a rede do WSCC. Máquinas (Anderson & Fouad, "Power System Control and Stability", como reproduzidas em
// textos de estabilidade): X′d = 0,0608; 0,1198; 0,1813 pu (base 100 MVA); H = 23,64; 6,4; 3,01 s lidos na base do sistema (leitura principal);
// tensões 1,04; 1,025; 1,025; D = 0; cargas de impedância constante. Esses valores de máquina vêm da memória do livro, não de um artigo aberto
// que os traga: por isso o teste só compara o motor com o integrador, e trata o 161 ms de um repositório MIT de terceiros como contexto.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {solveLoadFlow} from '../assets/js/power-systems/load-flow.js';
import {simulateRms} from '../assets/js/power-systems/rms-simulation.js';
const data = JSON.parse(readFileSync(new URL('./fixtures/sep-case9.json', import.meta.url), 'utf8'));
const z = (re, im = 0) => ({re, im});
const XD = [0.0608, 0.1198, 0.1813], H_BOOK = [23.64, 6.4, 3.01], RATING = [2.475, 1.92, 1.28], VM = [1.04, 1.025, 1.025];
const ZREF = 1, T_FAULT = 0.1, YF = 1e6, F0 = 60, TSTOP = 2.0;

// ponto de operação (fluxo padrão, barra 1 como referência) e potência da barra 1 para a versão com máquina na barra 1
const mkBuses = (p1) => data.p.map((p, i) => i === 0 ? (p1 === undefined ? {id: '1', type: 'slack', voltage: z(VM[0])} : {id: '1', type: 'pv', p: p1, vm: VM[0]}) :
  i < 3 ? {id: String(i + 1), type: 'pv', p, vm: VM[i], qMin: -9, qMax: 9} : {id: String(i + 1), type: 'pq', p, q: data.q[i]});
const branches = data.branches.map(([f, t, r, x, b]) => ({id: `${f}-${t}`, from: String(f), to: String(t), z: z(r, x), yShunt: z(0, b)}));
const flow = solveLoadFlow({buses: mkBuses(), branches}, {method: 'newton-raphson', tolerance: 1e-12, maxIter: 50});
assert.ok(flow.converged);
const V0 = flow.buses.map((b) => b.voltage), P1 = flow.buses[0].power.re;

// ---- aritmética complexa e Gauss complexo, independentes ------------------------------------------------------------------------------------------------
const cm = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]], ca = (a, b) => [a[0] + b[0], a[1] + b[1]], cs = (a, b) => [a[0] - b[0], a[1] - b[1]];
const cd = (a, b) => { const d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; };
function solveC(A, B) {   // A x = B (matriz de colunas), Gauss com pivô parcial
  const n = A.length, m = B[0].length, M = A.map((r, i) => [...r, ...B[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.hypot(...M[r][c]) > Math.hypot(...M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = cd(M[r][c], M[c][c]); for (let k = c; k < n + m; k++) M[r][k] = cs(M[r][k], cm(f, M[c][k])); }
  }
  return M.map((r, i) => r.slice(n).map((v) => cd(v, r[i])));
}
// Y de barras (9) com cargas de impedância constante; ramos podem ser tirados; falta opcional na barra 7
function ybus({drop = null, fault = false, ref = true} = {}) {
  const n = 9, Y = Array.from({length: n}, () => Array.from({length: n}, () => [0, 0]));
  for (const [f, t, r, x, b] of data.branches) {
    if (drop && ((f === drop[0] && t === drop[1]) || (f === drop[1] && t === drop[0]))) continue;
    const y = cd([1, 0], [r, x]), i = f - 1, j = t - 1, h = [0, b / 2];
    Y[i][i] = ca(Y[i][i], ca(y, h)); Y[j][j] = ca(Y[j][j], ca(y, h)); Y[i][j] = cs(Y[i][j], y); Y[j][i] = cs(Y[j][i], y);
  }
  for (let i = 0; i < n; i++) if (data.p[i] < 0) { const S = [-data.p[i], -data.q[i]], m2 = V0[i].re ** 2 + V0[i].im ** 2; Y[i][i] = ca(Y[i][i], [S[0] / m2, -S[1] / m2]); }
  if (fault) Y[7][7] = ca(Y[7][7], [YF, 0]);
  if (ref) Y[0][0] = ca(Y[0][0], cd([1, 0], [0, ZREF]));   // referência fictícia ligada à barra 1, tensão fixa VM[0]∠0
  return Y;
}
// redução de Kron às 3 barras internas das máquinas (E′ atrás de jX′d)
function reduced(opts, x) {
  const Y = ybus(opts), n = 9, N = n + 3, G = Array.from({length: N}, () => Array.from({length: N}, () => [0, 0]));
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) G[i][j] = Y[i][j];
  [0, 1, 2].forEach((k) => { const y = cd([1, 0], [0, x[k]]); G[k][k] = ca(G[k][k], y); G[n + k][n + k] = y; G[k][n + k] = cs(G[k][n + k], y); G[n + k][k] = cs(G[n + k][k], y); });
  const keep = [9, 10, 11], drop = [...Array(n).keys()];
  const Ydd = drop.map((i) => drop.map((j) => G[i][j])), Ydk = drop.map((i) => keep.map((j) => G[i][j]));
  const Jd = drop.map((i) => (i === 0 && opts.ref !== false ? [cm(cd([1, 0], [0, ZREF]), [VM[0], 0])] : [[0, 0]]));
  const Xall = solveC(Ydd, Ydk.map((r, i) => [...r, ...Jd[i]])), X = Xall.map((r) => r.slice(0, 3)), W = Xall.map((r) => r[3]);
  const Yr = keep.map((i, a) => keep.map((j, b) => { let s = G[i][j]; drop.forEach((d, q) => { s = cs(s, cm(G[i][d], X[q][b])); }); return s; }));
  const Jr = keep.map((i) => { let s = [0, 0]; drop.forEach((d, q) => { s = ca(s, cm(G[i][d], W[q])); }); return s; });
  return {Y: Yr, J: Jr};
}
/** Integra o clássico (RK4, dt fixo). H em s na base do sistema. Devolve δ (rad) a cada dt e o critério de perda de sincronismo. */
function independent({tc, H, dt = 0.0005, ref = true}) {
  const x = XD;
  const Ibus = [0, 1, 2].map((k) => { const S = [flow.buses[k].power.re, flow.buses[k].power.im]; return cd([S[0], -S[1]], [V0[k].re, -V0[k].im]); });
  const Em = [0, 1, 2].map((k) => ca([V0[k].re, V0[k].im], cm([0, x[k]], Ibus[k])));
  const mag = Em.map((e) => Math.hypot(...e)), d0 = Em.map((e) => Math.atan2(e[1], e[0]));
  const Pm = [0, 1, 2].map((k) => { const e = Em[k]; const I = Ibus[k]; return e[0] * I[0] + e[1] * I[1]; });
  const Yp = reduced({ref}, x), Yf = reduced({fault: true, ref}, x), Ypost = reduced({drop: [8, 9], ref}, x);
  const pe = ({Y, J}, d) => [0, 1, 2].map((i) => { let I = J[i]; for (let j = 0; j < 3; j++) I = ca(I, cm(Y[i][j], [mag[j] * Math.cos(d[j]), mag[j] * Math.sin(d[j])])); const e = [mag[i] * Math.cos(d[i]), mag[i] * Math.sin(d[i])]; return e[0] * I[0] + e[1] * I[1]; });
  const w0 = 2 * Math.PI * F0, f = (t, s) => { const Y = t < T_FAULT ? Yp : t < T_FAULT + tc ? Yf : Ypost, d = s.slice(0, 3), P = pe(Y, d); return [...s.slice(3).map((w) => w0 * w), ...[0, 1, 2].map((k) => (Pm[k] - P[k]) / (2 * H[k]))]; };
  let s = [...d0, 0, 0, 0], t = 0; const out = [s.slice(0, 3)], steps = Math.round(TSTOP / dt); let lost = false;
  for (let n = 0; n < steps; n++) {
    const k1 = f(t, s), k2 = f(t + dt / 2, s.map((v, i) => v + dt / 2 * k1[i])), k3 = f(t + dt / 2, s.map((v, i) => v + dt / 2 * k2[i])), k4 = f(t + dt, s.map((v, i) => v + dt * k3[i]));
    s = s.map((v, i) => v + dt / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i])); t += dt; out.push(s.slice(0, 3));
    if (Math.max(...[0, 1, 2].map((a) => Math.max(...[0, 1, 2].map((b) => Math.abs(s[a] - s[b]))))) > Math.PI) lost = true;
  }
  return {delta: out, dt, lost};
}
/** O mesmo caso no motor RMS: a barra 1 vira PV (o motor não aceita máquina na referência) ligada a uma referência fictícia (j1 pu; com P1 exata do fluxo não passa corrente). */
function engine({tc, H, trapezoidal = true}) {
  const buses = [...mkBuses(P1), {id: '10', type: 'slack', voltage: z(VM[0])}];
  const net = {buses, branches: [...branches, {id: 'ref', from: '10', to: '1', z: z(0, ZREF)}]};
  const machines = [0, 1, 2].map((k) => ({id: `G${k + 1}`, bus: String(k + 1), x: XD[k], H: H[k], rating: 1, D: 0}));
  const events = [{time: T_FAULT, type: 'shunt', id: '8', value: z(YF, 0)}, {time: T_FAULT + tc, type: 'shunt', id: '8', value: z(0, 0)}, {time: T_FAULT + tc, type: 'branch', id: '8-9', enabled: false}];
  return simulateRms(net, {machines, tStop: TSTOP, events,  ...(trapezoidal ? {method: 'trapezoidal', step: 0.001} : {maxStep: 0.002, relTol: 1e-9, absTol: 1e-11})});
}
const engineLost = (r) => r.samples.some((s) => { const d = s.machines.map((m) => m.delta); return Math.max(...d) - Math.min(...d) > Math.PI; });
// Critério operacional (não é um CCT universal): perda de sincronismo = separação angular entre máquinas acima de 180° em algum instante de um horizonte de 2 s.
function cct(isLost, lo = 0.02, hi = 0.6) { assert.ok(!isLost(lo) && isLost(hi), 'o intervalo da bisseção precisa ter um extremo estável e outro instável'); while (hi - lo > 0.0005) { const mid = (lo + hi) / 2; if (isLost(mid)) hi = mid; else lo = mid; } return (lo + hi) / 2; }

test('o ponto de operação do motor coincide com o do fluxo e com E′ do integrador independente', () => {
  const r = engine({tc: 0.1, H: H_BOOK});
  assert.ok(r.initialResidual < 1e-8);
  const s0 = r.samples[0].machines.map((m) => m.delta), ind = independent({tc: 0.1, H: H_BOOK}).delta[0];
  // o motor mede δ no referencial da barra 10 (referência = barra 1 sem ângulo); o independente, no referencial do fluxo da barra 1 com ângulo 0: mesma coisa
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(s0[k] - ind[k]) < 1e-6, `δ0 máquina ${k + 1}: ${s0[k]} contra ${ind[k]}`);
});

for (const [nome, tc] of [['estável (100 ms)', 0.1], ['quase crítico (150 ms)', 0.15], ['instável (250 ms)', 0.25]]) {
  test(`curvas de ângulo do rotor, ${nome}: motor RMS (Tustin) contra o integrador independente`, () => {
    const r = engine({tc: tc, H: H_BOOK}), ind = independent({tc, H: H_BOOK}), rel = (d) => [d[0] - d[0], d[1] - d[0], d[2] - d[0]];
    let worst = 0;
    for (const s of r.samples) {
      const i = Math.round(s.time / ind.dt), d = s.machines.map((m) => m.delta), e = ind.delta[Math.min(i, ind.delta.length - 1)];
      worst = Math.max(worst, ...[0, 1, 2].map((k) => Math.abs(d[k] - e[k])));
    }
    void rel;
    console.log(`  [wscc9] ${nome}: maior |Δδ| motor × independente = ${(worst * 180 / Math.PI).toFixed(3)}°, perdeu sincronismo motor=${engineLost(r)} independente=${ind.lost}`);
    assert.equal(engineLost(r), ind.lost);
    assert.ok(worst * 180 / Math.PI < (tc > 0.2 ? 3 : 0.3), `Δδ ${worst * 180 / Math.PI}°`);
  });
}

test('tempo crítico de abertura (falta na barra 7, abre a linha 5–7): motor RMS contra o integrador independente, com a incerteza da leitura de H', () => {
  const res = {};
  for (const [nome, H] of [['H na base do sistema', H_BOOK], ['H na base de cada máquina', H_BOOK.map((h, k) => h * RATING[k])]]) {
    const a = cct((tc) => engineLost(engine({tc, H})), 0.02, 0.6), b = cct((tc) => independent({tc, H, dt: 0.001}).lost, 0.02, 0.6);
    res[nome] = [a, b];
    console.log(`  [wscc9] CCT, ${nome}: motor ${(a * 1000).toFixed(1)} ms, independente ${(b * 1000).toFixed(1)} ms`);
    assert.ok(Math.abs(a - b) < 0.002, `${nome}: ${a} contra ${b}`);
    if (nome === 'H na base do sistema') { const ode = cct((tc) => engineLost(engine({tc, H, trapezoidal: false})), 0.02, 0.6); assert.ok(Math.abs(ode - a) < 0.001, `motor: ode45 ${ode} contra Tustin ${a}`); }   // convergência do motor: outro integrador, tolerância apertada
    const fino = cct((tc) => independent({tc, H, dt: 0.00025}).lost, 0.02, 0.6);   // convergência com o passo: reduzir o passo do RK4 mexe menos de 1 ms
    assert.ok(Math.abs(fino - b) < 0.001, `${nome}: passo fino ${fino} contra ${b}`);
  }
});

test('contexto: o mesmo integrador sem a referência fictícia (WSCC puro) dá o CCT de um repositório MIT de terceiros (161 ms) com o H na base do sistema; só informativo', () => {
  const t = cct((tc) => independent({tc, H: H_BOOK, dt: 0.001, ref: false}).lost, 0.02, 0.6);
  console.log(`  [wscc9] integrador independente sem a referência fictícia: CCT ${(t * 1000).toFixed(1)} ms (repositório de terceiros ferserna95/power-system-stability: 161 ms, MIT, mesma falta e mesma linha; não é artigo)`);
  assert.ok(t > 0.1 && t < 0.3);
});
