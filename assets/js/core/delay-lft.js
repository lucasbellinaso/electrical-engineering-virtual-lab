/*
 * EEVL · Sistemas SISO contínuos com atrasos internos (representação LFT) · núcleo puro (ESM, sem DOM).
 *
 * Modelo (como os "internal delays" do MATLAB):
 *   ẋ = A x + B1 u + B2 w,   y = C1 x + D11 u + D12·w,   z = C2 x + D21 u + D22 w,   w_i(t) = z_i(t − τ_i).
 * u e y escalares; x com n estados; w e z com k canais de atraso (τ_i > 0). Matrizes por linhas; vetores como arrays.
 * Objeto: { A (n×n), B1 (n), B2 (n×k), C1 (n), C2 (k×n), D11, D12 (k), D21 (k), D22 (k×k), tau (k) }.
 *
 * Por que: série, paralelo e realimentação de sistemas com atraso de entrada/saída não são, em geral,
 * representáveis por um único atraso de entrada (por exemplo, feedback(e^{−sτ}G, 1) tem infinitos polos).
 * Nesta forma, as interconexões são algébricas nas matrizes e o atraso fica isolado nos canais w/z.
 *
 * Operações: fromIODelay (sistema próprio com atraso de entrada), series, parallel, feedback (com laço
 * algébrico escalar 1 − s·D11g·D11h ≠ 0), evaluate (resposta em frequência exata em um ponto s complexo),
 * dcgain, pade (substitui cada atraso pela aproximação de Padé e devolve ss racional) e simulate.
 *
 * Simulação (passo uniforme h da grade pedida): entrada u retida (ZOH) entre amostras, como em timeresp.js;
 * os sinais atrasados w, lidos da história de z por interpolação linear (com limites laterais, para não
 * suavizar os saltos de u), entram como rampa (FOH) dentro de cada subpasso. O subpasso interno é h/m com m ≥ 1 tal que h/m ≤ min τ / 2, para que w no fim do subpasso
 * só dependa do passado. Erro O(h_s²) nos trechos em que w não é linear; exato quando w é afim por partes
 * nos subpassos (por exemplo, malha com integrador e degrau, antes do segundo atraso). Não é exato em geral.
 *
 * Erros: TypeError/RangeError para dados inválidos; RangeError('ill-posed') para laço algébrico singular.
 */
import { c2d, pade as padeCoeffs, tf2ss } from './control.js';
import { csolve } from './cmatrix.js';

const zerosV = (n) => new Array(n).fill(0);
const zerosM = (r, c) => Array.from({ length: r }, () => zerosV(c));

function check(L) {
  const n = L.A.length, k = L.tau.length;
  if (L.B1.length !== n || L.C1.length !== n || L.B2.length !== n || L.C2.length !== k) throw new RangeError('dimensões LFT inconsistentes');
  for (const t of L.tau) if (!(Number.isFinite(t) && t > 0)) throw new RangeError('atrasos internos devem ser finitos e > 0');
  return L;
}

/** Sistema próprio {A, B, C, D} (SISO, D escalar ou [[d]]) com atraso de entrada τ ≥ 0. τ = 0: k = 0. */
export function fromIODelay(ss, tau = 0) {
  const n = ss.A.length, D = typeof ss.D === 'number' ? ss.D : ss.D[0][0];
  const b = ss.B.map((r) => r[0]), c = n ? ss.C[0].slice() : [];
  if (!(tau > 0)) return check({ A: ss.A.map((r) => r.slice()), B1: b, B2: zerosM(n, 0), C1: c, C2: [], D11: D, D12: [], D21: [], D22: [], tau: [] });
  // u atrasado vira w: z = u, w = z(t − τ); a planta recebe w.
  return check({ A: ss.A.map((r) => r.slice()), B1: zerosV(n), B2: b.map((v) => [v]), C1: c, C2: [zerosV(n)], D11: 0, D12: [D], D21: [1], D22: [[0]], tau: [tau] });
}

/* ---- álgebra de sinais: cada sinal é um vetor de coeficientes sobre a base [x (n) | u | w (k)] ---- */
function makeBasis(blocks) {
  let n = 0, k = 0;
  const off = blocks.map((L) => { const o = { x: n, w: k }; n += L.A.length; k += L.tau.length; return o; });
  const N = n + 1 + k, U = n;   // índice de u
  const unit = (i) => { const v = zerosV(N); v[i] = 1; return v; };
  const xi = (b, i) => off[b].x + i, wi = (b, j) => n + 1 + off[b].w + j;
  return { n, k, N, U, off, unit, xi, wi };
}
const axpy = (a, x, y) => { for (let i = 0; i < y.length; i++) y[i] += a * x[i]; return y; };
const scaled = (a, x) => x.map((v) => a * v);

/** Sinais internos de um bloco, dado o vetor da sua entrada vin: {xdot[i], y, z[j]}. */
function blockSignals(B, L, b, vin, withVin = true) {
  const n = L.A.length, k = L.tau.length;
  const y = zerosV(B.N);
  for (let j = 0; j < n; j++) y[B.xi(b, j)] += L.C1[j];
  for (let j = 0; j < k; j++) y[B.wi(b, j)] += L.D12[j];
  if (withVin) axpy(L.D11, vin, y);
  const out = { y, xdot: [], z: [] };
  if (!withVin) return out;
  for (let i = 0; i < n; i++) {
    const r = zerosV(B.N);
    for (let j = 0; j < n; j++) r[B.xi(b, j)] += L.A[i][j];
    for (let j = 0; j < k; j++) r[B.wi(b, j)] += L.B2[i][j];
    out.xdot.push(axpy(L.B1[i], vin, r));
  }
  for (let i = 0; i < k; i++) {
    const r = zerosV(B.N);
    for (let j = 0; j < n; j++) r[B.xi(b, j)] += L.C2[i][j];
    for (let j = 0; j < k; j++) r[B.wi(b, j)] += L.D22[i][j];
    out.z.push(axpy(L.D21[i], vin, r));
  }
  return out;
}

/** Monta o LFT a partir das linhas de ẋ, do sinal y e dos sinais z, na base B. */
function assembleLFT(B, xdot, y, z, tau) {
  const { n, k, U } = B, w0 = n + 1;
  const part = (v) => ({ x: v.slice(0, n), u: v[U], w: v.slice(w0, w0 + k) });
  const X = xdot.map(part), Y = part(y), Z = z.map(part);
  return check({ A: X.map((r) => r.x), B1: X.map((r) => r.u), B2: X.map((r) => r.w), C1: Y.x, D11: Y.u, D12: Y.w,
    C2: Z.map((r) => r.x), D21: Z.map((r) => r.u), D22: Z.map((r) => r.w), tau: tau.slice() });
}

/** Série: a saída de L1 alimenta L2 (sistema resultante L2·L1). */
export function series(L1, L2) {
  const B = makeBasis([L1, L2]);
  const s1 = blockSignals(B, L1, 0, B.unit(B.U));
  const s2 = blockSignals(B, L2, 1, s1.y);
  return assembleLFT(B, [...s1.xdot, ...s2.xdot], s2.y, [...s1.z, ...s2.z], [...L1.tau, ...L2.tau]);
}

/** Paralelo: L1 + sign·L2 (sign = ±1). */
export function parallel(L1, L2, sign = 1) {
  const B = makeBasis([L1, L2]), U = B.unit(B.U);
  const s1 = blockSignals(B, L1, 0, U), s2 = blockSignals(B, L2, 1, U);
  return assembleLFT(B, [...s1.xdot, ...s2.xdot], axpy(sign, s2.y, s1.y.slice()), [...s1.z, ...s2.z], [...L1.tau, ...L2.tau]);
}

/** Realimentação: G no ramo direto, H no retorno, sign = −1 (negativa) ou +1. y = saída de G. */
export function feedback(G, H, sign = -1) {
  const B = makeBasis([G, H]), U = B.unit(B.U);
  const a = blockSignals(B, G, 0, null, false).y;   // y_G sem o termo D11g·u_G
  const b = blockSignals(B, H, 1, null, false).y;   // y_H sem o termo D11h·u_H
  const e = 1 - sign * G.D11 * H.D11;
  if (Math.abs(e) < 1e-12) throw new RangeError('ill-posed');
  // y_G = (a + D11g·U + s·D11g·b)/e;  u_G = U + s·(b + D11h·y_G);  u_H = y_G
  const yG = scaled(1 / e, axpy(sign * G.D11, b, axpy(G.D11, U, a.slice())));
  const uG = axpy(sign, axpy(H.D11, yG, b.slice()), U.slice());
  const sG = blockSignals(B, G, 0, uG), sH = blockSignals(B, H, 1, yG);
  return assembleLFT(B, [...sG.xdot, ...sH.xdot], yG, [...sG.z, ...sH.z], [...G.tau, ...H.tau]);
}

export const negate = (L) => ({ ...L, C1: L.C1.map((v) => -v), D11: -L.D11, D12: L.D12.map((v) => -v) });

/* ---- resposta em frequência ---- */
// Complexos como {re, im}, o formato de complex.js/cmatrix.js.
const C = (re, im = 0) => ({ re, im });
const cmul = (a, b) => C(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const cadd = (a, b) => C(a.re + b.re, a.im + b.im);

/**
 * Valor de H(s) = G11 + G12·Δ·(I − G22·Δ)⁻¹·G21 em s = {re, im}, com Gij(s) = Ci(sI − A)⁻¹Bj + Dij e
 * Δ = diag(e^{−sτ_i}). Devolve {re, im}.
 */
export function evaluate(L, s) {
  const n = L.A.length, k = L.tau.length;
  let X = null;   // (sI − A)⁻¹[B1 B2]
  if (n) {
    const M = L.A.map((row, i) => row.map((v, j) => C((i === j ? s.re : 0) - v, i === j ? s.im : 0)));
    const R = L.B1.map((b1, i) => [C(b1), ...L.B2[i].map((v) => C(v))]);
    X = csolve(M, R);
  }
  const G = (cRow, dVal, col) => { let acc = C(dVal); for (let j = 0; j < n; j++) acc = cadd(acc, cmul(C(cRow[j]), X[j][col])); return acc; };
  const G11 = G(L.C1, L.D11, 0);
  if (!k) return G11;
  const G12 = Array.from({ length: k }, (_, j) => G(L.C1, L.D12[j], 1 + j));
  const G21 = Array.from({ length: k }, (_, i) => G(L.C2[i], L.D21[i], 0));
  const G22 = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => G(L.C2[i], L.D22[i][j], 1 + j)));
  const Dl = L.tau.map((t) => { const m = Math.exp(-s.re * t); return C(m * Math.cos(s.im * t), -m * Math.sin(s.im * t)); });
  // (I − G22 Δ) v = G21  →  H = G11 + G12 Δ v
  const M = G22.map((row, i) => row.map((g, j) => { const p = cmul(g, Dl[j]); return C((i === j ? 1 : 0) - p.re, -p.im); }));
  const v = csolve(M, G21.map((g) => [g])).map((r) => r[0]);
  let H = G11;
  for (let j = 0; j < k; j++) H = cadd(H, cmul(G12[j], cmul(Dl[j], v[j])));
  return H;
}
/** Ganho DC; se (sI − A) for singular em s = 0 (integradores internos cancelados pela malha), usa o limite em s → 0⁺. */
export function dcgain(L) {
  try { return evaluate(L, { re: 0, im: 0 }).re; } catch (e) {
    if (e.code !== 'SINGULAR_MATRIX') throw e;
    const a = evaluate(L, { re: 1e-7, im: 0 }).re, b = evaluate(L, { re: 2e-7, im: 0 }).re;
    return 2 * a - b;   // extrapolação linear para s = 0
  }
}

/* ---- Padé ---- */
/** Substitui cada atraso pela aproximação de Padé de ordem N e devolve {A, B, C, D} racional (SISO). */
export function pade(L, N) {
  const blocks = L.tau.map((t) => { const p = padeCoeffs(t, N); return tf2ss(p.num, p.den); });
  const n = L.A.length, k = L.tau.length;
  const np = blocks.reduce((s, b) => s + b.n, 0);
  const N2 = n + np + 1;   // base [x | xp | u]
  // Δ: w_i = Cp_i xp_i + Dp_i z_i;  z = C2 x + D21 u + D22 w  →  (I − D22 Dp) w = C2 x + D21 u + D22 Cp xp
  const offs = []; let o = n; for (const b of blocks) { offs.push(o); o += b.n; }
  const vecZ = (i) => { const v = zerosV(N2); for (let j = 0; j < n; j++) v[j] = L.C2[i][j]; v[N2 - 1] = L.D21[i]; return v; };
  const M = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => (i === j ? 1 : 0) - L.D22[i][j] * blocks[j].D));
  const rhs = Array.from({ length: k }, (_, i) => {
    const v = vecZ(i);
    for (let j = 0; j < k; j++) for (let q = 0; q < blocks[j].n; q++) v[offs[j] + q] += L.D22[i][j] * blocks[j].C[0][q];
    // w_i = Dp_i z_i + Cp_i xp_i  ⇒ montamos z (sistema) e depois w
    return v;
  });
  // resolve (I − D22 Dp) z = rhs  (z como sinais na base); w_j = Dp_j z_j + Cp_j xp_j
  const zSig = solveReal(M, rhs);
  const wSig = zSig.map((z, j) => { const v = scaled(blocks[j].D, z); for (let q = 0; q < blocks[j].n; q++) v[offs[j] + q] += blocks[j].C[0][q]; return v; });
  const A = [], Bv = [];
  for (let i = 0; i < n; i++) {
    const r = zerosV(N2);
    for (let j = 0; j < n; j++) r[j] += L.A[i][j];
    r[N2 - 1] += L.B1[i];
    for (let j = 0; j < k; j++) axpy(L.B2[i][j], wSig[j], r);
    A.push(r.slice(0, N2 - 1)); Bv.push([r[N2 - 1]]);
  }
  blocks.forEach((b, j) => {
    for (let q = 0; q < b.n; q++) {
      const r = zerosV(N2);
      for (let p = 0; p < b.n; p++) r[offs[j] + p] += b.A[q][p];
      axpy(b.B[q][0], zSig[j], r);
      A.push(r.slice(0, N2 - 1)); Bv.push([r[N2 - 1]]);
    }
  });
  const y = zerosV(N2);
  for (let j = 0; j < n; j++) y[j] += L.C1[j];
  y[N2 - 1] += L.D11;
  for (let j = 0; j < k; j++) axpy(L.D12[j], wSig[j], y);
  return { A, B: Bv, C: [y.slice(0, N2 - 1)], D: [[y[N2 - 1]]] };
}
function solveReal(M, rhs) {   // Gauss com pivotamento; rhs: k vetores (linhas)
  const k = M.length, A = M.map((r) => r.slice()), Bm = rhs.map((r) => r.slice());
  for (let c = 0; c < k; c++) {
    let p = c; for (let r = c + 1; r < k; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-14) throw new RangeError('ill-posed');
    [A[c], A[p]] = [A[p], A[c]]; [Bm[c], Bm[p]] = [Bm[p], Bm[c]];
    for (let r = 0; r < k; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let j = c; j < k; j++) A[r][j] -= f * A[c][j]; axpy(-f, Bm[c], Bm[r]); }
  }
  return Bm.map((r, i) => scaled(1 / A[i][i], r));
}

/* ---- simulação ---- */
/**
 * Resposta a uma entrada u (N amostras, ZOH) nos instantes uniformes t (t[0] = 0), estado inicial nulo.
 * opts.impulse = true: impulso em u (x(0⁺) recebe B1 e a história de z recebe o impulso de D21 como uma
 * entrada de área unitária concentrada no primeiro subpasso). Devolve {t, y}.
 */
export function simulate(L, u, t, opts = {}) {
  const N = t.length, h = t[1] - t[0];
  if (!(h > 0)) throw new RangeError('t deve ser crescente e uniforme');
  const n = L.A.length, k = L.tau.length;
  const tmin = k ? Math.min(...L.tau) : Infinity;
  const m = k ? Math.max(1, Math.ceil(h / (tmin / 2))) : 1, hs = h / m;
  // ZOH para u, FOH para w: x+ = Φx + Γ0·[u; w0] + Γ1·([0; w1 − w0]/hs), com Γ0 = ∫₀^hs e^{Aσ}dσ·B, Γ1 = ∫₀^hs e^{Aσ}(hs − σ)dσ·B
  const Bfull = L.A.map((_, i) => [L.B1[i], ...L.B2[i]]), q = 1 + k;
  let Phi = [], G0 = [], G1 = [];
  if (n) {
    // matriz aumentada [[A B 0],[0 0 I],[0 0 0]]·hs → blocos Φ, Γ0, Γ1 (Γ1 = ∫ e^{Aσ}(hs−σ)dσ B / hs após a divisão abaixo)
    const Aa = zerosM(n + 2 * q, n + 2 * q);
    for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) Aa[i][j] = L.A[i][j]; for (let j = 0; j < q; j++) Aa[i][n + j] = Bfull[i][j]; }
    for (let j = 0; j < q; j++) Aa[n + j][n + q + j] = 1;
    const E = c2d(Aa, zerosM(n + 2 * q, 1), hs).Ad;
    Phi = E.slice(0, n).map((r) => r.slice(0, n));
    G0 = E.slice(0, n).map((r) => r.slice(n, n + q));
    G1 = E.slice(0, n).map((r) => r.slice(n + q, n + 2 * q).map((v) => v / hs));   // ∫∫ … B / hs  (coeficiente da rampa por unidade de incremento)
  }
  // história de z na grade interna (índice j ↔ tempo j·hs), com limites à esquerda (zL) e à direita (zR):
  // em cada intervalo [j, j+1] z é interpolado de zR[j] a zL[j+1], o que preserva os saltos de u (ZOH).
  const M = (N - 1) * m + 1;
  const zR = Array.from({ length: k }, () => new Float64Array(M)), zL = Array.from({ length: k }, () => new Float64Array(M));
  const wAt = (i, j, right) => {   // w_i no instante j·hs = z_i(j·hs − τ_i)
    let p = j - L.tau[i] / hs;
    const pr = Math.round(p); if (Math.abs(p - pr) < 1e-9) p = pr;   // evita perder o degrau por arredondamento
    if (p < 0 || (p === 0 && !right)) return 0;
    const a = Math.floor(p), f = p - a;
    if (f === 0) return right ? zR[i][a] : zL[i][a];
    return zR[i][a] * (1 - f) + zL[i][a + 1] * f;
  };
  let x = zerosV(n);
  if (opts.impulse) x = L.B1.slice();
  const y = new Float64Array(N);
  const zval = (xx, uu, ww) => L.C2.map((row, i) => row.reduce((s, c, j) => s + c * xx[j], 0) + L.D21[i] * uu + L.D22[i].reduce((s, d, j) => s + d * ww[j], 0));
  const impulseZ = opts.impulse ? L.D21.map((d) => 2 * d / hs) : null;   // impulso em u visto por z: meio chapéu com área D21
  const uAt = (j) => (opts.impulse || j < 0 ? 0 : u[Math.min(Math.floor(j / m), N - 1)]);
  for (let j = 0; j < M; j++) {
    const uu = uAt(j);
    const w0 = Array.from({ length: k }, (_, i) => wAt(i, j, true));
    const wl = Array.from({ length: k }, (_, i) => wAt(i, j, false));
    const zr = zval(x, uu, w0), zl = zval(x, uAt(j - 1), wl);
    for (let i = 0; i < k; i++) { zR[i][j] = zr[i] + (impulseZ && j === 0 ? impulseZ[i] : 0); zL[i][j] = zl[i]; }
    if (j % m === 0) y[j / m] = L.C1.reduce((s, c, i) => s + c * x[i], 0) + L.D11 * uu + L.D12.reduce((s, d, i) => s + d * w0[i], 0);
    if (j === M - 1) break;
    // w no fim do subpasso (limite à esquerda): só usa história anterior, pois hs ≤ τ/2
    const w1 = Array.from({ length: k }, (_, i) => wAt(i, j + 1, false));
    const v0 = [uu, ...w0], dv = [0, ...w1.map((v, i) => v - w0[i])];
    const xn = zerosV(n);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let p = 0; p < n; p++) s += Phi[i][p] * x[p];
      for (let p = 0; p < q; p++) s += G0[i][p] * v0[p] + G1[i][p] * dv[p];
      xn[i] = s;
    }
    x = xn;
  }
  return { t: Array.from(t), y: Array.from(y) };
}
