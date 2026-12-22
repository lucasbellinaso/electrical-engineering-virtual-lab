// Etapa C5 (parte 1): rede equivalente de Thévenin (`equivalent_grid`). Os valores saem do módulo puro e são conferidos por uma solução INDEPENDENTE: a matriz de impedâncias de fase
// 3×3 (própria Zs e mútua Zm) resolvida por eliminação em complexos para cada tipo de falta, sem usar as fórmulas de sequência do módulo.
import test from 'node:test';
import assert from 'node:assert/strict';
import {gridImpedances, faultCurrents, GridError} from '../assets/js/editor/grid-equivalent.js';

const near = (a, b, rel, msg = '') => assert.ok(Math.abs(a - b) <= rel * Math.max(Math.abs(a), Math.abs(b)), `${msg} ${a} vs ${b}`);
const G = {Vn: 13800, Scc: 250e6, xr: 8, fn: 60};

test('Z1 = Vn²/Scc com a relação X/R pedida; Z0 pela relação z0z1 e pelo X/R próprio; L = X/ω', () => {
  const g = gridImpedances(G), w = 2 * Math.PI * 60;
  near(Math.hypot(g.Z1.R, g.Z1.X), 13800 ** 2 / 250e6, 1e-14);
  near(g.Z1.X / g.Z1.R, 8, 1e-14); near(g.Z1.L, g.Z1.X / w, 1e-14);
  near(g.Isc3, 250e6 / (Math.sqrt(3) * 13800), 1e-14); near(g.VphPeak, 13800 * Math.sqrt(2 / 3), 1e-14);
  const h = gridImpedances({...G, z0z1: 3, xr0: 4});
  near(Math.hypot(h.Z0.R, h.Z0.X), 3 * Math.hypot(h.Z1.R, h.Z1.X), 1e-14); near(h.Z0.X / h.Z0.R, 4, 1e-14);
  // referência (13,8 kV, 250 MVA): |Z1| = 0,76176 Ω
  near(Math.hypot(g.Z1.R, g.Z1.X), 0.76176, 1e-5);
  near(g.Z1.R, 0.76176 / Math.sqrt(65), 1e-5); near(g.Z1.X, 8 * 0.76176 / Math.sqrt(65), 1e-5);
});
test('padrão (z0z1 = 1, xr0 = xr): a mútua é nula e a própria é Z1; com Z0 ≠ Z1 vale Zs = (Z0 + 2 Z1)/3 e Zm = (Z0 − Z1)/3', () => {
  const g = gridImpedances(G);
  assert.ok(Math.abs(g.mutual.R) < 1e-15 && Math.abs(g.mutual.X) < 1e-15);
  near(g.self.R, g.Z1.R, 1e-14); near(g.self.X, g.Z1.X, 1e-14);
  const h = gridImpedances({...G, z0z1: 2.5, xr0: 3});
  near(h.self.R, (h.Z0.R + 2 * h.Z1.R) / 3, 1e-14); near(h.mutual.X, (h.Z0.X - h.Z1.X) / 3, 1e-14);
  near(h.self.L, h.self.X / (2 * Math.PI * 60), 1e-14);
});

// ---- solução independente: matriz de fase Z = [[Zs,Zm,Zm],[Zm,Zs,Zm],[Zm,Zm,Zs]] ----
const cx = (re, im = 0) => ({re, im}), add = (a, b) => cx(a.re + b.re, a.im + b.im), sub = (a, b) => cx(a.re - b.re, a.im - b.im), mul = (a, b) => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const div = (a, b) => { const d = b.re ** 2 + b.im ** 2; return cx((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d); };
const abs = (a) => Math.hypot(a.re, a.im);
/** Resolve A x = b (3×3 complexo) por eliminação de Gauss com pivô parcial. */
function solve(A, b) {
  const n = b.length, M = A.map((r, i) => [...r.map((z) => ({...z})), {...b[i]}]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (abs(M[r][c]) > abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) { const f = div(M[r][c], M[c][c]); for (let k = c; k <= n; k++) M[r][k] = sub(M[r][k], mul(f, M[c][k])); }
  }
  const x = Array(n).fill(null);
  for (let r = n - 1; r >= 0; r--) { let s = M[r][n]; for (let k = r + 1; k < n; k++) s = sub(s, mul(M[r][k], x[k])); x[r] = div(s, M[r][r]); }
  return x;
}
const phaseMatrix = (g) => { const zs = cx(g.self.R, g.self.X), zm = cx(g.mutual.R, g.mutual.X); return [[zs, zm, zm], [zm, zs, zm], [zm, zm, zs]]; };
const a = (deg) => cx(Math.cos(deg * Math.PI / 180), Math.sin(deg * Math.PI / 180));
/** Falta com um conjunto de fases F ligado à barra de falta: as fases em F têm tensão 0 (ou iguais entre si, `joined`); as demais, corrente 0. Devolve as correntes de fase. */
function fault(g, kind) {
  const Vf = 13800 / Math.sqrt(3), V = [cx(Vf), mul(cx(Vf), a(-120)), mul(cx(Vf), a(120))], Z = phaseMatrix(g), one = cx(1), zero = cx(0);
  // sistema em (I_a, I_b, I_c): V_k − Σ_j Z_kj I_j = v_k na barra de falta
  const A = Z.map((r) => r.map((z) => ({...z}))), b = V.map((v) => ({...v}));
  const rowOpen = (k) => { for (let j = 0; j < 3; j++) A[k][j] = j === k ? one : zero; b[k] = zero; };   // corrente nula
  if (kind === 'ag') { rowOpen(1); rowOpen(2); }                                                      // fase a à terra: v_a = 0
  else if (kind === 'bc') {   // fase–fase: I_a = 0, I_b + I_c = 0 e v_b = v_c, isto é, (V_b − Z_b·I) − (V_c − Z_c·I) = 0
    rowOpen(0); A[1] = [0, 1, 2].map((j) => sub(Z[1][j], Z[2][j])); b[1] = sub(V[1], V[2]); A[2] = [zero, one, one]; b[2] = zero;
  }
  else if (kind === '3') { /* v = 0 nas três: A = Z, b = V */ }
  else if (kind === 'bcg') { rowOpen(0); }                                                           // b e c à terra, a aberta
  return solve(A, b);
}
test('falta trifásica: |I| = Vf/|Z1| e coincide com a solução da matriz de fase', () => {
  const g = gridImpedances({...G, z0z1: 2.5, xr0: 3}), i = fault(g, '3'), f = faultCurrents(g, 13800);
  for (const k of [0, 1, 2]) near(abs(i[k]), f.three, 1e-12, `fase ${k}`);
});
test('falta fase–terra: Ia = Vf/Zs = 3Vf/(2Z1 + Z0), conferida pela matriz', () => {
  for (const opts of [{}, {z0z1: 2.5, xr0: 3}, {z0z1: 0.4, xr0: 12}]) {
    const g = gridImpedances({...G, ...opts}), i = fault(g, 'ag'), f = faultCurrents(g, 13800);
    near(abs(i[0]), f.lineGround, 1e-12, JSON.stringify(opts)); assert.ok(abs(i[1]) < 1e-9 && abs(i[2]) < 1e-9);
  }
});
test('falta fase–fase: |I| = √3 Vf/(2|Z1|), independente de Z0, conferida pela matriz', () => {
  const g = gridImpedances({...G, z0z1: 5, xr0: 2}), i = fault(g, 'bc'), f = faultCurrents(g, 13800);
  near(abs(i[1]), f.lineLine, 1e-12); near(abs(i[2]), f.lineLine, 1e-12); assert.ok(abs(i[0]) < 1e-9);
  near(f.lineLine, faultCurrents(gridImpedances({...G, z0z1: 1}), 13800).lineLine, 1e-12, 'Z0 não afeta a falta fase–fase');
});
test('falta fase–fase–terra: a corrente de terra bate com a matriz (I_b + I_c)', () => {
  const g = gridImpedances({...G, z0z1: 2.5, xr0: 3}), i = fault(g, 'bcg'), f = faultCurrents(g, 13800);
  near(abs(add(i[1], i[2])), f.doubleLineGroundEarth, 1e-12);
});
test('entradas inválidas são recusadas com o nome do campo', () => {
  for (const [k, v] of [['Vn', 0], ['Scc', -1], ['fn', NaN], ['z0z1', 0], ['xr', -1], ['Vn', '13800']]) assert.throws(() => gridImpedances({...G, [k]: v}), (e) => e instanceof GridError && e.details.name === k, k);
  assert.doesNotThrow(() => gridImpedances({...G, xr: 0}));   // rede puramente resistiva é válida
});
