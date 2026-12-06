// Function Registry do Script Studio: álgebra linear sobre o core (matrix.js, eigen.js, cmatrix.js): det, inv, pinv, rank, trace, norm, cond, lu, qr, chol, svd, eig, expm, logm, sqrtm, null, orth, kron, diag, reshape.
// Módulo ESM puro. Formato das entradas e utilitários em fnlib.js; ver o comentário inicial de registry.js.
//
// Os adaptadores convertem a Matrix column-major do runtime em linhas (core) e de volta; o core não é reescrito.
// Complexo: det, inv, trace, kron, diag, reshape e as normas 1, Inf e 'fro' usam cmatrix.js ou código próprio; pinv, rank,
// normas e cond em 2, svd (só os valores singulares), expm, logm e sqrtm usam o sistema real equivalente
// E = [Re −Im; Im Re] (f(E) = embutida de f(A) para as funções de matriz e σ(E) = σ(A) duplicados).
//
// Divergências deliberadas / decisões (seguimos o MATLAB onde o Octave difere):
//  1. Sem complexo em lu, qr, chol, null, orth, eig e em [U,S,V] = svd: `badArgument` (o core só tem essas rotinas reais).
//     svd(A) com uma saída aceita complexo (valores singulares). Autovalores de matriz complexa não são suportados.
//  2. Tipo depende só dos tipos: eig devolve sempre complexo (autovetores e D também, mesmo com autovalores reais);
//     det, inv, trace e as funções de matriz com entrada real dão real. sqrtm e logm de real são "realToReal": se a raiz
//     ou o logaritmo principal exigisse complexo (autovalor real negativo), é `badArgument`, não complexo. Para complexo,
//     autovalor real negativo também não é suportado (os algoritmos exigem o espectro fora do eixo real negativo).
//  3. NaN/Inf: det, inv e expm devolvem NaN (como o MATLAB); norm, trace, kron, diag e reshape calculam normalmente;
//     as demais funções dão `nonFiniteMatrix` (o MATLAB também dá erro em svd, eig, lu etc. com NaN/Inf).
//  4. inv: matriz singular (pivô exatamente nulo) devolve Inf em todos os elementos e emite o aviso "Matriz singular ...";
//     rcond < eps emite o aviso com RCOND. Identificadores 'MATLAB:singularMatrix' e 'MATLAB:nearlySingularMatrix'.
//  5. Tolerância padrão de rank, pinv, null e orth: max(size(A))·eps(σmax) com eps(x) o espaçamento de ponto flutuante em x,
//     como o MATLAB. norm(A,2) e cond(A) de matriz usam o SVD do core (Jacobi unilateral).
//  6. Sinais e fases: os de svd, eig (vetor com o maior componente real e positivo), null e orth dependem da implementação
//     (no MATLAB também); só as propriedades (A*V = V*D, U*S*V' = A, A*N = 0...) são garantidas. qr usa refletores de
//     Householder como o LAPACK: a diagonal de R pode ser negativa.
//  7. qr: [Q,R,P] = qr(A) dá P matriz e qr(A,0) dá P vetor linha; qr(A,'econ') dá P matriz (o MATLAB dá vetor); aceita também 'vector'/'matrix'.
//     R = qr(A) com uma saída devolve a R triangular, não a forma compacta antiga.
//  8. lu: [L,U] = lu(A) devolve L permutada (P'*L); Y = lu(A) devolve U+L−I (L sem permutar); sem opção 'vector'.
//  9. chol(A) lê só o triângulo superior (o inferior é presumido o conjugado), como o MATLAB; aceita 'lower'/'upper'.
//     Sem segunda saída, matriz não definida positiva é erro `notPositiveDefinite`.
// 10. svd(A,0) é econômico só se linhas > colunas (como o MATLAB); svd(A,'econ') é sempre econômico.
// 11. sqrtm usa a decomposição espectral para real simétrico (aceita semidefinida singular) e Denman–Beavers (forma produto)
//     nos demais casos; matriz singular não simétrica não tem solução aqui (o MATLAB avisa e tenta). Não há 'logm' de
//     matriz com autovalor real ≤ 0 nem com autovalor complexo no eixo real negativo (o MATLAB devolve complexo).
// 12. Texto vira códigos de caractere; diag e reshape devolvem texto se o resultado é 1 linha (charRows se tem mais).
//     trace, kron e as demais devolvem double. Sem N-D: reshape com dimensões extras diferentes de 1 dá `tooManyDims`.
// 13. norm: p de vetor real positivo qualquer, Inf, -Inf, 'fro' (= 2) e 'inf'; p de matriz só 1, 2, Inf, 'fro' (senão badArgument).
//     cond(A,p) com p ≠ 2 exige matriz quadrada e dá Inf para singular exata.

import { fail } from './errors.js';
import { makeMatrix, canon, isMatrix, toRealScalar, complexScalar } from './value.js';
import { emitWarning } from './io.js';
import * as MX from '../../core/matrix.js';
import { eig as coreEig } from '../../core/eigen.js';
import { cdet, cinv, cnorm1, cnormInf, cnormFro } from '../../core/cmatrix.js';
import { numeric, build, bad, isEmptyArg, EPS, entry, guardCore } from './fnlib.js';

export const ENTRIES = [];

/** Argumentos de exemplo para o teste de fumaça do registro (tests/script-runtime-registry.test.mjs), por nome. */
export const SAMPLES = {};

// ---- adaptadores runtime <-> core -----------------------------------------------------------------

const rowsOf = (M) => {
  const out = new Array(M.rows);
  for (let i = 0; i < M.rows; i++) {
    const r = new Array(M.cols);
    for (let j = 0; j < M.cols; j++) r[j] = M.re[j * M.rows + i];
    out[i] = r;
  }
  return out;
};

const cRowsOf = (M) => {
  const out = new Array(M.rows);
  for (let i = 0; i < M.rows; i++) {
    const r = new Array(M.cols);
    for (let j = 0; j < M.cols; j++) r[j] = { re: M.re[j * M.rows + i], im: M.im ? M.im[j * M.rows + i] : 0 };
    out[i] = r;
  }
  return out;
};

/** Matrix r×c (sem normalizar) a partir de linhas reais; dimensões explícitas (linhas vazias perdem a largura). */
function fromRealRows(rows, r, c) {
  const m = makeMatrix(r, c);
  for (let i = 0; i < r; i++) for (let j = 0; j < c; j++) m.re[j * r + i] = rows[i][j];
  return m;
}

function fromCRows(rows, r, c) {
  const m = makeMatrix(r, c, null, new Float64Array(r * c));
  for (let i = 0; i < r; i++) for (let j = 0; j < c; j++) { m.re[j * r + i] = rows[i][j].re; m.im[j * r + i] = rows[i][j].im; }
  return m;
}

/** Sistema real equivalente [Re −Im; Im Re] (2r × 2c) de uma matriz r×c. */
function embedRows(M) {
  const r = M.rows, c = M.cols;
  const out = [];
  for (let i = 0; i < 2 * r; i++) out.push(new Array(2 * c).fill(0));
  for (let i = 0; i < r; i++) {
    for (let j = 0; j < c; j++) {
      const re = M.re[j * r + i], im = M.im ? M.im[j * r + i] : 0;
      out[i][j] = re; out[i][j + c] = -im; out[i + r][j] = im; out[i + r][j + c] = re;
    }
  }
  return out;
}

/** Inverso de embedRows: bloco esquerdo (Re em cima, Im embaixo) de um sistema 2r × 2c. */
function unembed(rows, r, c) {
  const m = makeMatrix(r, c, null, new Float64Array(r * c));
  for (let i = 0; i < r; i++) for (let j = 0; j < c; j++) { m.re[j * r + i] = rows[i][j]; m.im[j * r + i] = rows[i + r][j]; }
  return m;
}

const allFinite = (M) => M.re.every(Number.isFinite) && (!M.im || M.im.every(Number.isFinite));
const mustFinite = (M, op) => { if (!allFinite(M)) fail('nonFiniteMatrix', { op }); };
const mustSquare = (M, op) => { if (M.rows !== M.cols) fail('notSquare', { op, r: M.rows, c: M.cols }); };
const mustReal = (M, name, why = 'não suporta entrada complexa nesta versão.') => { if (M.im) bad(name, why); };
const nanMatrix = (r, c) => { const m = makeMatrix(r, c); m.re.fill(NaN); return m; };

/** eps(x) do MATLAB: espaçamento entre x e o próximo double maior em módulo. */
function epsOf(x) {
  x = Math.abs(x);
  if (!Number.isFinite(x)) return NaN;
  if (x < 2.2250738585072014e-308) return 5e-324;
  let e = Math.floor(Math.log2(x));
  const p = 2 ** e;
  if (p > x) e--; else if (2 * p <= x) e++;
  return Math.max(2 ** (e - 52), 5e-324);
}

const identityRows = (n) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
const zerosRows = (r, c) => Array.from({ length: r }, () => new Array(c).fill(0));
const transposeRows = (A, r, c) => Array.from({ length: c }, (_, j) => Array.from({ length: r }, (_, i) => A[i][j]));

/** Valores singulares (decrescentes) de qualquer matriz r×c não vazia e finita; complexo pelo sistema real equivalente. */
function singularValues(M) {
  if (!M.im) return MX.svd(rowsOf(M)).s;
  const s2 = MX.svd(embedRows(M)).s;
  const k = Math.min(M.rows, M.cols);
  return Array.from({ length: k }, (_, i) => s2[2 * i]);
}

/** Completa as colunas ortonormais `cols` (cada uma de comprimento dim) até uma base ortonormal de dim vetores. */
function completeBasis(cols, dim) {
  if (cols.length >= dim) return cols.slice(0, dim);
  if (cols.length === 0) return identityRows(dim);
  const rows = Array.from({ length: dim }, (_, i) => cols.map((c) => c[i]));
  const { Q } = MX.qr(rows);
  const out = cols.slice();
  for (let j = cols.length; j < dim; j++) out.push(Q.map((r) => r[j]));
  return out;
}

/**
 * Colunas U (m) e V (n) do SVD do core, com as associadas a valores singulares no nível do ruído (≤ 10·max(m,n)·eps·σmax)
 * refeitas como complemento ortonormal: o Jacobi do core normaliza ruído em matriz de posto deficiente, e essas colunas
 * não saem ortogonais. U*S*V' não muda (os σ correspondentes são ~0).
 */
function svdColumns(A, m, n) {
  const k = Math.min(m, n);
  if (k === 0) return { Ucols: [], Vcols: [], s: [] };
  const r = MX.svd(A);
  const s = r.s;
  let Ucols = Array.from({ length: k }, (_, j) => r.U.map((row) => row[j]));
  let Vcols = r.Vh.map((row) => row.slice());
  const cut = 10 * Math.max(m, n) * EPS * s[0];
  let good = 0;
  while (good < k && s[good] > cut) good++;
  if (good < k) {
    Ucols = completeBasis(Ucols.slice(0, good), m).slice(0, k);
    Vcols = completeBasis(Vcols.slice(0, good), n).slice(0, k);
  }
  return { Ucols, Vcols, s };
}

const colsToMatrix = (cols, dim) => {
  const m = makeMatrix(dim, cols.length);
  cols.forEach((c, j) => { for (let i = 0; i < dim; i++) m.re[j * dim + i] = c[i]; });
  return m;
};

const colVec = (arr) => build(arr.length, 1, Float64Array.from(arr));

/** Resultado de texto: 0 elementos dá '', 1 linha dá string; mais de uma linha dá charRows. */
function charOut(m) {
  if (m.rows * m.cols === 0) return '';
  if (m.rows !== 1) return fail('charRows');
  let s = '';
  for (let k = 0; k < m.cols; k++) s += String.fromCharCode(m.re[k]);
  return s;
}

// ---- det, inv, trace --------------------------------------------------------------------------------

function det(args) {
  const A = numeric(args[0], 'det');
  mustSquare(A, 'det');
  if (A.rows === 0) return [A.im ? complexScalar(1, 0) : 1]; // det de vazio é 1; complexo continua complexo
  if (!allFinite(A)) return A.im ? [build(1, 1, Float64Array.of(NaN), Float64Array.of(NaN))] : [NaN];
  if (A.im) {
    const d = cdet(cRowsOf(A));
    return [build(1, 1, Float64Array.of(d.re), Float64Array.of(d.im))];
  }
  return [MX.det(rowsOf(A))];
}

const fmtRcond = (x) => (Number.isNaN(x) ? 'NaN' : x.toExponential(6));

function inv(args) {
  const A = numeric(args[0], 'inv');
  mustSquare(A, 'inv');
  const n = A.rows;
  if (n === 0) return [makeMatrix(0, 0, null, A.im ? true : null)]; // vazio complexo continua complexo
  if (!allFinite(A)) return [build(n, n, new Float64Array(n * n).fill(NaN), A.im ? new Float64Array(n * n).fill(NaN) : null)];
  const cplx = A.im !== null;
  let out, rcond;
  try {
    if (cplx) {
      const Ci = cinv(cRowsOf(A));
      out = fromCRows(Ci, n, n);
      rcond = 1 / (cnorm1(cRowsOf(A)) * cnorm1(Ci));
    } else {
      const R = rowsOf(A);
      const Ri = MX.inv(R);
      out = fromRealRows(Ri, n, n);
      rcond = 1 / (MX.norm1(R) * MX.norm1(Ri));
    }
  } catch (e) {
    if (e && e.code === 'SINGULAR_MATRIX') {
      emitWarning('Matriz singular com a precisão de trabalho.', 'MATLAB:singularMatrix');
      const inf = new Float64Array(n * n).fill(Infinity);
      return [build(n, n, inf, cplx ? new Float64Array(n * n) : null)];
    }
    if (e instanceof TypeError) { // overflow em complex.js
      emitWarning('Matriz singular com a precisão de trabalho.', 'MATLAB:singularMatrix');
      return [build(n, n, new Float64Array(n * n).fill(Infinity), cplx ? new Float64Array(n * n) : null)];
    }
    throw e;
  }
  if (Number.isNaN(rcond) || rcond < EPS) {
    emitWarning(`Matriz singular ou mal condicionada; os resultados podem ser imprecisos. RCOND = ${fmtRcond(rcond)}.`, 'MATLAB:nearlySingularMatrix', { rcond: fmtRcond(rcond) });
  }
  return [build(n, n, out.re, out.im)];
}

function trace(args) {
  const A = numeric(args[0], 'trace');
  mustSquare(A, 'trace');
  let re = 0, im = 0;
  for (let i = 0; i < A.rows; i++) { re += A.re[i * A.rows + i]; if (A.im) im += A.im[i * A.rows + i]; }
  return [A.im ? build(1, 1, Float64Array.of(re), Float64Array.of(im)) : re];
}

// ---- pinv, rank, null, orth -------------------------------------------------------------------------

function tolArg(v, name) {
  const t = toRealScalar(v, 'tol');
  if (Number.isNaN(t) || t < 0) bad(name, 'tol deve ser um escalar real não negativo.');
  return t;
}

function pinv(args) {
  const A = numeric(args[0], 'pinv');
  const m = A.rows, n = A.cols;
  const tol = args.length > 1 ? tolArg(args[1], 'pinv') : undefined;
  if (m === 0 || n === 0) return [makeMatrix(n, m, null, A.im ? true : null)];
  mustFinite(A, 'pinv');
  const E = A.im ? embedRows(A) : rowsOf(A);
  const { U, s, Vh } = MX.svd(E);
  const smax = s[0];
  const cut = tol !== undefined ? tol : Math.max(m, n) * epsOf(smax);
  const rr = E.length, cc = E[0].length;
  const P = zerosRows(cc, rr);
  for (let k = 0; k < s.length; k++) {
    if (!(s[k] > cut)) continue;
    const f = 1 / s[k];
    for (let i = 0; i < cc; i++) for (let j = 0; j < rr; j++) P[i][j] += Vh[k][i] * f * U[j][k];
  }
  const out = A.im ? unembed(P, n, m) : fromRealRows(P, n, m);
  return [canon(out)];
}

function rank(args) {
  const A = numeric(args[0], 'rank');
  const m = A.rows, n = A.cols;
  const tol = args.length > 1 ? tolArg(args[1], 'rank') : undefined;
  if (m === 0 || n === 0) return [0];
  mustFinite(A, 'rank');
  const s = singularValues(A);
  const cut = tol !== undefined ? tol : Math.max(m, n) * epsOf(s[0]);
  let r = 0;
  for (const x of s) if (x > cut) r++;
  return [r];
}

/** Base ortonormal do espaço nulo (null) ou da imagem (orth) pelo SVD. */
function nullOrth(isNull) {
  const name = isNull ? 'null' : 'orth';
  return (args) => {
    const A = numeric(args[0], name);
    mustReal(A, name);
    const m = A.rows, n = A.cols;
    if (m === 0 || n === 0) return [isNull ? canon(colsToMatrix(identityRows(n), n)) : makeMatrix(m, 0)];
    mustFinite(A, name);
    const { Ucols: Uc, Vcols: Vc, s } = svdColumns(rowsOf(A), m, n);
    const cut = Math.max(m, n) * epsOf(s[0]);
    let r = 0;
    for (const x of s) if (x > cut) r++;
    if (isNull) {
      const Vcols = completeBasis(Vc, n);
      return [canon(colsToMatrix(Vcols.slice(r), n))];
    }
    return [canon(colsToMatrix(Uc.slice(0, r), m))];
  };
}

// ---- norm, cond -------------------------------------------------------------------------------------

function parseP(v, name, allowed) {
  if (typeof v === 'string') {
    const t = v.toLowerCase();
    if (t === 'fro') return 'fro';
    if (t === 'inf') return Infinity;
    return bad(name, `tipo de norma "${v}" desconhecido; use 'fro' ou 'inf'.`);
  }
  const p = toRealScalar(v, 'p');
  if (Number.isNaN(p)) return bad(name, 'p não pode ser NaN.');
  return allowed(p);
}

function vectorNorm(M, p) {
  const n = M.rows * M.cols;
  if (n === 0) return 0;
  const a = new Float64Array(n);
  for (let k = 0; k < n; k++) a[k] = M.im ? Math.hypot(M.re[k], M.im[k]) : Math.abs(M.re[k]);
  if (p === 'fro' || p === 2) { let s = 0; for (let k = 0; k < n; k++) s = Math.hypot(s, a[k]); return s; }
  if (p === 1) { let s = 0; for (let k = 0; k < n; k++) s += a[k]; return s; }
  if (p === Infinity || p === -Infinity) {
    let best = a[0];
    for (let k = 0; k < n; k++) {
      if (Number.isNaN(a[k])) return NaN;
      if (p === Infinity ? a[k] > best : a[k] < best) best = a[k];
    }
    return best;
  }
  let mx = 0;
  for (let k = 0; k < n; k++) { if (Number.isNaN(a[k])) return NaN; if (a[k] > mx) mx = a[k]; }
  if (mx === 0 || mx === Infinity) return mx;
  let s = 0;
  for (let k = 0; k < n; k++) s += (a[k] / mx) ** p;
  return mx * s ** (1 / p);
}

function matrixNorm(M, p) {
  const r = M.rows, c = M.cols;
  if (r === 0 || c === 0) return 0;
  const abs = (k) => (M.im ? Math.hypot(M.re[k], M.im[k]) : Math.abs(M.re[k]));
  if (p === 1 || p === Infinity) {
    let best = 0;
    const outer = p === 1 ? c : r, inner = p === 1 ? r : c;
    for (let o = 0; o < outer; o++) {
      let s = 0;
      for (let i = 0; i < inner; i++) s += abs(p === 1 ? o * r + i : i * r + o);
      if (Number.isNaN(s)) return NaN;
      if (s > best) best = s;
    }
    return best;
  }
  if (p === 'fro') { let s = 0; for (let k = 0; k < r * c; k++) s = Math.hypot(s, abs(k)); return s; }
  if (!allFinite(M)) return NaN;
  return singularValues(M)[0];
}

function norm(args) {
  const A = numeric(args[0], 'norm');
  const vec = A.rows === 1 || A.cols === 1;
  if (vec) {
    const p = args.length > 1 ? parseP(args[1], 'norm', (x) => (x > 0 || x === -Infinity ? x : bad('norm', 'p deve ser positivo, Inf ou -Inf.'))) : 2;
    return [vectorNorm(A, p)];
  }
  const p = args.length > 1 ? parseP(args[1], 'norm', (x) => (x === 1 || x === 2 || x === Infinity ? x : bad('norm', "para matrizes, p deve ser 1, 2, Inf ou 'fro'."))) : 2;
  return [matrixNorm(A, p)];
}

function cond(args) {
  const A = numeric(args[0], 'cond');
  const p = args.length > 1 ? parseP(args[1], 'cond', (x) => (x === 1 || x === 2 || x === Infinity ? x : bad('cond', "p deve ser 1, 2, Inf ou 'fro'."))) : 2;
  if (A.rows === 0 || A.cols === 0) return [0];
  mustFinite(A, 'cond');
  if (p === 2) {
    const s = singularValues(A);
    const smin = s[s.length - 1];
    return [smin === 0 ? Infinity : s[0] / smin];
  }
  mustSquare(A, 'cond');
  if (!A.im) return [guardCore('cond', () => MX.cond(rowsOf(A), p))];
  return guardCore('cond', () => {
    let Ci;
    try { Ci = cinv(cRowsOf(A)); } catch (e) { if (e && e.code === 'SINGULAR_MATRIX') return [Infinity]; throw e; }
    const nrm = p === 1 ? cnorm1 : p === Infinity ? cnormInf : cnormFro;
    return [nrm(cRowsOf(A)) * nrm(Ci)];
  });
}

// ---- fatorações -------------------------------------------------------------------------------------

function lu(args, nargout) {
  const A = numeric(args[0], 'lu');
  mustReal(A, 'lu');
  const m = A.rows, n = A.cols, k = Math.min(m, n);
  mustFinite(A, 'lu');
  let L, U, P, perm;
  if (m === 0 || n === 0) {
    L = zerosRows(m, k); U = zerosRows(k, n); perm = Array.from({ length: m }, (_, i) => i);
  } else ({ L, U, perm } = MX.lu(rowsOf(A)));
  if (nargout <= 1) {
    const Y = makeMatrix(m, n);
    for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) Y.re[j * m + i] = i <= j ? U[i][j] : L[i][j];
    return [canon(Y)];
  }
  if (nargout === 2) {
    const Lp = zerosRows(m, k);
    for (let i = 0; i < m; i++) Lp[perm[i]] = L[i];
    return [canon(fromRealRows(Lp, m, k)), canon(fromRealRows(U, k, n))];
  }
  P = makeMatrix(m, m);
  for (let i = 0; i < m; i++) P.re[perm[i] * m + i] = 1;
  return [canon(fromRealRows(L, m, k)), canon(fromRealRows(U, k, n)), canon(P)];
}

function qr(args, nargout) {
  const A = numeric(args[0], 'qr');
  mustReal(A, 'qr');
  const m = A.rows, n = A.cols, k = Math.min(m, n);
  let econ = false, zeroOpt = false, permVec = null;
  for (const o of args.slice(1)) {
    if (o === 'econ') econ = true;
    else if (o === 'vector') permVec = true;
    else if (o === 'matrix') permVec = false;
    else if (typeof o !== 'string' && toRealScalar(o, 'opção') === 0) { econ = true; zeroOpt = true; } else bad('qr', "opção inválida; use 0, 'econ', 'vector' ou 'matrix'.");
  }
  if (permVec === null) permVec = zeroOpt;
  mustFinite(A, 'qr');
  const pivot = nargout >= 3;
  let Q, R, perm;
  if (m === 0 || n === 0) {
    const qc = econ ? k : m;
    Q = identityRows(m).map((r) => r.slice(0, qc));
    R = zerosRows(econ ? k : m, n);
    perm = Array.from({ length: n }, (_, j) => j);
  } else ({ Q, R, perm } = MX.qr(rowsOf(A), { econ, pivot }));
  const qc = econ ? k : m, rr = econ ? k : m;
  if (nargout <= 1) return [canon(fromRealRows(R, rr, n))];
  const outs = [canon(fromRealRows(Q, m, qc)), canon(fromRealRows(R, rr, n))];
  if (pivot) {
    if (permVec) outs.push(build(1, n, Float64Array.from(perm, (x) => x + 1)));
    else {
      const P = makeMatrix(n, n);
      for (let j = 0; j < n; j++) P.re[j * n + perm[j]] = 1;
      outs.push(canon(P));
    }
  }
  return outs;
}

function chol(args, nargout) {
  const A = numeric(args[0], 'chol');
  mustReal(A, 'chol');
  mustSquare(A, 'chol');
  let lower = false;
  if (args.length > 1) {
    const o = typeof args[1] === 'string' ? args[1].toLowerCase() : '';
    if (o === 'lower') lower = true; else if (o !== 'upper') bad('chol', "a opção deve ser 'lower' ou 'upper'.");
  }
  const n = A.rows;
  if (n === 0) return [makeMatrix(0, 0), 0];
  mustFinite(A, 'chol');
  // Só o triângulo (superior, ou inferior com 'lower') é lido: o outro é presumido o espelho.
  const S = zerosRows(n, n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const useUpper = lower ? i >= j : i <= j;
      S[i][j] = useUpper ? A.re[j * n + i] : A.re[i * n + j];
    }
  }
  const { R, p } = MX.cholp(S);
  if (p !== 0 && nargout < 2) fail('notPositiveDefinite');
  const q = p === 0 ? n : p - 1;
  const F = lower ? transposeRows(R, q, q) : R;
  return [canon(fromRealRows(F, q, q)), p];
}

function svd(args, nargout) {
  const A = numeric(args[0], 'svd');
  const m = A.rows, n = A.cols, k = Math.min(m, n);
  let econ = false;
  if (args.length > 1) {
    const o = args[1];
    if (o === 'econ') econ = true;
    else if (typeof o !== 'string' && toRealScalar(o, 'opção') === 0) econ = m > n;
    else bad('svd', "a opção deve ser 0 ou 'econ'.");
  }
  if (nargout <= 1) {
    if (k === 0) return [makeMatrix(0, 1)];
    mustFinite(A, 'svd');
    return [colVec(singularValues(A))];
  }
  mustReal(A, 'svd', '[U,S,V] = svd(A) não suporta entrada complexa nesta versão (svd(A) só com os valores singulares).');
  mustFinite(A, 'svd');
  const uc = econ ? k : m, vc = econ ? k : n;
  let { Ucols, Vcols, s } = svdColumns(rowsOf(A), m, n);
  if (!econ) { Ucols = completeBasis(Ucols, m); Vcols = completeBasis(Vcols, n); }
  const S = makeMatrix(uc, vc);
  for (let i = 0; i < k; i++) S.re[i * uc + i] = s[i];
  return [canon(colsToMatrix(Ucols, m)), canon(S), canon(colsToMatrix(Vcols, n))];
}

// ---- eig e funções de matriz ------------------------------------------------------------------------

function eig(args, nargout) {
  const A = numeric(args[0], 'eig');
  mustReal(A, 'eig', 'não suporta matriz complexa nesta versão.');
  mustSquare(A, 'eig');
  const n = A.rows;
  mustFinite(A, 'eig');
  if (n === 0) return [build(0, 1, new Float64Array(0), new Float64Array(0)), build(0, 0, new Float64Array(0), new Float64Array(0))].slice(0, Math.max(1, nargout));
  const { values, vectors } = coreEig(rowsOf(A));
  const E = makeMatrix(n, 1, null, new Float64Array(n));
  values.forEach((z, i) => { E.re[i] = z[0]; E.im[i] = z[1]; });
  if (nargout <= 1) return [canon(E)];
  const V = makeMatrix(n, n, null, new Float64Array(n * n));
  const D = makeMatrix(n, n, null, new Float64Array(n * n));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) { V.re[j * n + i] = vectors[i][j][0]; V.im[j * n + i] = vectors[i][j][1]; }
    D.re[i * n + i] = values[i][0]; D.im[i * n + i] = values[i][1];
  }
  return [canon(V), canon(D)];
}

function expm(args) {
  const A = numeric(args[0], 'expm');
  mustSquare(A, 'expm');
  const n = A.rows;
  if (n === 0) return [makeMatrix(0, 0, null, A.im ? true : null)]; // vazio complexo continua complexo
  if (!allFinite(A)) return [build(n, n, new Float64Array(n * n).fill(NaN), A.im ? new Float64Array(n * n).fill(NaN) : null)];
  if (!A.im) return [canon(fromRealRows(MX.expm(rowsOf(A)), n, n))];
  return [canon(unembed(MX.expm(embedRows(A)), n, n))];
}

const symmetricExact = (R) => R.every((row, i) => row.every((v, j) => v === R[j][i]));

function sqrtmRealRows(R, n) {
  const fnErr = () => bad('sqrtm', 'a matriz não tem raiz quadrada principal real (autovalor real negativo, ou matriz singular não simétrica).');
  if (symmetricExact(R)) {
    const { values, vectors } = coreEig(R);
    const mx = Math.max(...values.map((z) => Math.abs(z[0])));
    const tol = n * EPS * mx;
    const sq = values.map((z) => { if (z[0] < -tol) fnErr(); return Math.sqrt(Math.max(z[0], 0)); });
    const out = zerosRows(n, n);
    for (let i = 0; i < n; i++) {
      for (let j = i; j < n; j++) {
        let s = 0;
        for (let l = 0; l < n; l++) s += vectors[i][l][0] * sq[l] * vectors[j][l][0];
        out[i][j] = s; out[j][i] = s;
      }
    }
    return out;
  }
  const I = identityRows(n);
  let Mk = R.map((r) => r.slice()), Y = R.map((r) => r.slice());
  let done = false;
  for (let it = 0; it < 100 && !done; it++) {
    let Mi;
    try { Mi = MX.inv(Mk); } catch (e) { if (e && e.code === 'SINGULAR_MATRIX') return fnErr(); throw e; }
    const Yn = MX.mscale(MX.mmul(Y, MX.madd(I, Mi)), 0.5);
    const Mn = MX.mscale(MX.madd(I, MX.mscale(MX.madd(Mk, Mi), 0.5)), 0.5);
    const finite = Yn.every((r) => r.every(Number.isFinite)) && Mn.every((r) => r.every(Number.isFinite));
    if (!finite) return fnErr();
    const delta = MX.norm1(MX.madd(Mn, Mk, -1));
    Y = Yn; Mk = Mn;
    if (delta <= 4 * n * EPS) done = true;
  }
  if (!done) return fnErr();
  const err = MX.norm1(MX.madd(MX.mmul(Y, Y), R, -1));
  if (!(err <= 1e-8 * Math.max(1, MX.norm1(R)))) return fnErr();
  return Y;
}

function sqrtm(args) {
  const A = numeric(args[0], 'sqrtm');
  mustSquare(A, 'sqrtm');
  const n = A.rows;
  if (n === 0) return [makeMatrix(0, 0, null, A.im ? true : null)]; // vazio complexo continua complexo
  mustFinite(A, 'sqrtm');
  if (!A.im) return [canon(fromRealRows(sqrtmRealRows(rowsOf(A), n), n, n))];
  return [canon(unembed(sqrtmRealRows(embedRows(A), 2 * n), n, n))];
}

function logm(args) {
  const A = numeric(args[0], 'logm');
  mustSquare(A, 'logm');
  const n = A.rows;
  if (n === 0) return [makeMatrix(0, 0, null, A.im ? true : null)]; // vazio complexo continua complexo
  mustFinite(A, 'logm');
  const wrap = (R) => {
    try { return MX.logm(R); } catch (e) {
      if (e instanceof RangeError) return bad('logm', 'o logaritmo principal real não existe (autovalor real ≤ 0) ou o cálculo não convergiu.');
      throw e;
    }
  };
  if (!A.im) return [canon(fromRealRows(wrap(rowsOf(A)), n, n))];
  return [canon(unembed(wrap(embedRows(A)), n, n))];
}

// ---- kron, diag, reshape ----------------------------------------------------------------------------

function kron2(A, B) {
  const rows = A.rows * B.rows, cols = A.cols * B.cols;
  const cplx = A.im !== null || B.im !== null;
  const out = makeMatrix(rows, cols, null, cplx ? true : null);
  for (let ja = 0; ja < A.cols; ja++) {
    for (let ia = 0; ia < A.rows; ia++) {
      const ar = A.re[ja * A.rows + ia], ai = A.im ? A.im[ja * A.rows + ia] : 0;
      for (let jb = 0; jb < B.cols; jb++) {
        for (let ib = 0; ib < B.rows; ib++) {
          const br = B.re[jb * B.rows + ib], bi = B.im ? B.im[jb * B.rows + ib] : 0;
          const k = (ja * B.cols + jb) * rows + ia * B.rows + ib;
          if (!cplx) out.re[k] = ar * br;
          else { out.re[k] = ar * br - (A.im && B.im ? ai * bi : 0); out.im[k] = (B.im ? ar * bi : 0) + (A.im ? ai * br : 0); }
        }
      }
    }
  }
  return out;
}

function kron(args) {
  let acc = numeric(args[0], 'kron');
  for (let k = 1; k < args.length; k++) acc = kron2(acc, numeric(args[k], 'kron'));
  return [canon(acc)];
}

function intArg(v, name, what) {
  const x = toRealScalar(v, what);
  if (!Number.isInteger(x)) bad(name, `${what} deve ser um inteiro.`);
  return x;
}

function diag(args) {
  const isChar = typeof args[0] === 'string';
  const A = numeric(args[0], 'diag');
  const k = args.length > 1 ? intArg(args[1], 'diag', 'k') : 0;
  const cplx = A.im !== null;
  let out;
  if (A.rows === 1 || A.cols === 1) {
    const len = A.rows * A.cols;
    const n = len + Math.abs(k);
    out = makeMatrix(n, n, null, cplx ? true : null, A.logical);
    const r0 = k < 0 ? -k : 0, c0 = k > 0 ? k : 0;
    for (let i = 0; i < len; i++) {
      const dst = (c0 + i) * n + r0 + i;
      out.re[dst] = A.re[i];
      if (cplx) out.im[dst] = A.im[i];
    }
  } else {
    const r = A.rows, c = A.cols;
    const i0 = Math.max(0, -k), j0 = Math.max(0, k);
    const len = Math.max(0, Math.min(r - i0, c - j0));
    out = makeMatrix(len, 1, null, cplx ? true : null, A.logical);
    for (let t = 0; t < len; t++) {
      const src = (j0 + t) * r + i0 + t;
      out.re[t] = A.re[src];
      if (cplx) out.im[t] = A.im[src];
    }
    if (r === 0 && c === 0) out = makeMatrix(Math.abs(k), Math.abs(k), null, cplx ? true : null);
  }
  if (isChar) return [charOut(out)];
  return [canon(out)];
}

function reshape(args) {
  const isChar = typeof args[0] === 'string';
  const A = numeric(args[0], 'reshape');
  const total = A.rows * A.cols;
  let dims = [];
  let hole = -1;
  const rest = args.slice(1);
  const dimOf = (v, idx) => {
    const x = toRealScalar(v, 'dimensão');
    if (!Number.isInteger(x) || x < 0) bad('reshape', 'as dimensões devem ser inteiros não negativos.');
    return x;
  };
  if (rest.length === 1) {
    const D = numeric(rest[0], 'reshape');
    if (D.im || D.re.length < 2 || !(D.rows === 1 || D.cols === 1)) bad('reshape', 'o vetor de dimensões deve ser real com pelo menos 2 elementos.');
    dims = Array.from(D.re, (x) => dimOf(x));
  } else {
    rest.forEach((v, idx) => {
      if (isEmptyArg(v)) {
        if (hole >= 0) bad('reshape', "só um argumento de tamanho pode ser '[]'.");
        hole = idx; dims.push(1);
      } else dims.push(dimOf(v, idx));
    });
  }
  if (dims.length < 2) bad('reshape', 'informe pelo menos duas dimensões.');
  if (hole >= 0) {
    const known = dims.reduce((p, d, i) => (i === hole ? p : p * d), 1);
    if (known === 0 || total % known !== 0) bad('reshape', `o produto das dimensões conhecidas (${known}) não divide o número de elementos (${total}).`);
    dims[hole] = total / known;
  }
  for (let t = 2; t < dims.length; t++) if (dims[t] !== 1) fail('tooManyDims');
  const prod = dims[0] * dims[1];
  if (prod !== total) bad('reshape', `o número de elementos não pode mudar (de ${total} para ${prod}).`);
  const out = makeMatrix(dims[0], dims[1], A.re.slice(), A.im ? A.im.slice() : null, A.logical);
  return [isChar ? charOut(out) : canon(out)];
}

// ---- registro ---------------------------------------------------------------------------------------

const alt = (o) => ({ minIn: 1, maxIn: 1, ...o });

ENTRIES.push(
  entry(alt({
    name: 'det', fn: det, doc: 'Determinante de matriz quadrada (eliminação de Gauss com pivotamento parcial). det([]) = 1.', example: 'det([1 2; 3 4])',
  })),
  entry(alt({
    name: 'inv', fn: inv, doc: 'Inversa de matriz quadrada. Singular devolve Inf e avisa; quase singular avisa com RCOND.', example: 'inv([1 2; 3 4])',
  })),
  entry(alt({
    name: 'pinv', fn: pinv, maxIn: 2, doc: 'Pseudoinversa de Moore–Penrose pelo SVD; pinv(A, tol) descarta valores singulares ≤ tol.', example: 'pinv([1 2; 3 4; 5 6])',
  })),
  entry(alt({
    name: 'rank', fn: rank, maxIn: 2, onComplex: 'real', doc: 'Posto numérico (valores singulares > tol; padrão max(size(A))*eps(norm(A))).', example: 'rank([1 2; 2 4])',
  })),
  entry(alt({
    name: 'trace', fn: trace, retKind: 'double', doc: 'Traço (soma da diagonal) de matriz quadrada.', example: 'trace([1 2; 3 4])',
  })),
  entry(alt({
    name: 'norm', fn: norm, maxIn: 2, onComplex: 'real',
    doc: "Norma: vetores com p = 1, 2 (padrão), Inf, -Inf, 'fro' ou p > 0; matrizes com 1, 2 (padrão), Inf ou 'fro'.", example: "norm([3 4])",
  })),
  entry(alt({
    name: 'cond', fn: cond, maxIn: 2, onComplex: 'real', doc: "Número de condição: cond(A) pela norma 2 (SVD); cond(A, p) com p = 1, Inf ou 'fro' para matriz quadrada.", example: 'cond([1 2; 3 4])',
  })),
  entry(alt({
    name: 'lu', fn: lu, maxOut: 3, onComplex: 'error',
    doc: '[L,U,P] = lu(A): P*A = L*U; [L,U] = lu(A) devolve L permutada; Y = lu(A) devolve U+L-I.', example: '[L, U, P] = lu([1 2; 3 4])',
  })),
  entry(alt({
    name: 'qr', fn: qr, maxIn: 3, maxOut: 3, onComplex: 'error',
    doc: "[Q,R] = qr(A) com Q*R = A; qr(A,0) ou qr(A,'econ') é econômico; [Q,R,P] = qr(A) com pivotamento de colunas (A*P = Q*R); R = qr(A).", example: '[Q, R] = qr([1 2; 3 4])',
  })),
  entry(alt({
    name: 'chol', fn: chol, maxIn: 2, maxOut: 2, onComplex: 'error',
    doc: "R = chol(A): R superior com R'*R = A (A simétrica definida positiva). [R,p] = chol(A) não dá erro (p > 0 se falhar). 'lower' devolve L com L*L' = A.", example: 'chol([4 2; 2 3])',
  })),
  entry(alt({
    name: 'svd', fn: svd, maxIn: 2, maxOut: 3, onComplex: 'real',
    doc: "s = svd(A) (coluna de valores singulares); [U,S,V] = svd(A) com U*S*V' = A; svd(A,'econ') ou svd(A,0) econômico.", example: '[U, S, V] = svd([1 2; 3 4])',
  })),
  entry(alt({
    name: 'eig', fn: eig, maxOut: 2, retClass: 'alwaysComplex', onComplex: 'error',
    doc: 'e = eig(A) (coluna complexa de autovalores); [V,D] = eig(A) com A*V = V*D. O resultado é sempre complexo (use real(...)).', example: 'eig([2 0; 0 3])',
  })),
  entry(alt({
    name: 'expm', fn: expm, doc: 'Exponencial de matriz quadrada (escalonamento e quadratura com Padé).', example: 'expm([0 1; -1 0])',
  })),
  entry(alt({
    name: 'logm', fn: logm, retClass: 'realToReal', doc: 'Logaritmo principal de matriz; erro se o resultado real não existe (autovalor real ≤ 0).', example: 'logm([2 1; 0 2])',
  })),
  entry(alt({
    name: 'sqrtm', fn: sqrtm, retClass: 'realToReal', doc: 'Raiz quadrada principal de matriz; erro se a raiz real não existe (autovalor real negativo).', example: 'sqrtm([4 0; 0 9])',
  })),
  entry(alt({
    name: 'null', fn: nullOrth(true), onComplex: 'error', doc: 'Base ortonormal do espaço nulo de A (pelo SVD); A*null(A) ≈ 0.', example: 'null([1 1; 1 1])',
  })),
  entry(alt({
    name: 'orth', fn: nullOrth(false), onComplex: 'error', doc: 'Base ortonormal da imagem de A (pelo SVD).', example: 'orth([1 1; 1 1])',
  })),
  entry(alt({
    name: 'kron', fn: kron, minIn: 2, maxIn: Infinity, doc: 'Produto de Kronecker de duas ou mais matrizes.', example: 'kron([1 2], [1; 1])',
  })),
  entry(alt({
    name: 'diag', fn: diag, maxIn: 2, retKind: 'sameAsInput',
    doc: 'diag(v) monta matriz diagonal; diag(v, k) usa a k-ésima diagonal; diag(M) extrai a diagonal como coluna.', example: 'diag([1 2 3])',
  })),
  entry(alt({
    name: 'reshape', fn: reshape, minIn: 2, maxIn: Infinity, retKind: 'sameAsInput',
    doc: 'Reorganiza os elementos (ordem por colunas): reshape(A, m, n), reshape(A, [m n]) ou com um [] no lugar de uma dimensão.', example: 'reshape(1:6, 2, 3)',
  })),
);

const Z = makeMatrix(2, 2, Float64Array.of(2, 1, 1, 3));
Object.assign(SAMPLES, {
  det: [Z], inv: [Z], pinv: [Z], rank: [Z], trace: [Z], norm: [Z], cond: [Z], lu: [Z], qr: [Z], chol: [Z], svd: [Z], eig: [Z],
  expm: [Z], logm: [Z], sqrtm: [Z], null: [Z], orth: [Z], kron: [Z, Z], diag: [Z], reshape: [Z, 1, 4],
});
