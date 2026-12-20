// Operadores do runtime do EEVL Scripts (fase 2): aritmética elemento a elemento com broadcasting,
// operações matriciais, comparações, lógicas e transpostas. Módulo ESM puro.
// Referência: docs/SCRIPT-STUDIO.md seções 6.1 (real por padrão) e 8; docs/SCRIPT-RUNTIME.md.
//
// Regras:
//  - Broadcasting implícito, como no MATLAB R2016b+ e no Octave: cada dimensão deve ser igual ou 1.
//  - O tipo do resultado depende só dos tipos dos operandos (requisito 2): real com real dá real,
//    e um resultado que exigiria complexo é erro com sugestão (complexpower), nunca NaN.
//  - Complexo nunca volta a real sozinho (questão 4).
//  - Lógico e texto viram double na aritmética (true + true = 2; 'a' + 1 = 98).
//  - Os argumentos nunca são alterados.

import { fail } from './errors.js';
import {
  makeMatrix, canon, isMatrix, toMatrix, isComplex, describe, classOf,
  newReal,
} from './value.js';
import { msolve, lstsq } from '../../core/matrix.js';
import { activeKernels } from '../../core/wasm-kernels.js';
import { isSys, sysOp } from './sys.js';
import { isCell, cellTranspose } from './cell-core.js';

const SYMBOL = {
  plus: '+', minus: '-', times: '.*', rdivide: './', ldivide: '.\\', power: '.^',
  eq: '==', ne: '~=', lt: '<', le: '<=', gt: '>', ge: '>=', and: '&', or: '|',
  mtimes: '*', mrdivide: '/', mldivide: '\\', mpower: '^',
};

function assertOperand(v, op) {
  const c = classOf(v);
  if (c === 'double' || c === 'logical' || c === 'char') return;
  fail('typeError', { op: SYMBOL[op] || op, type: describe(v) });
}

// ---- núcleo do broadcasting -------------------------------------------------------------------

/** Dimensões do resultado de A op B com broadcasting; erro se incompatíveis. */
function broadcastShape(A, B, op) {
  const dim = (a, b) => (a === b ? a : a === 1 ? b : b === 1 ? a : -1);
  const r = dim(A.rows, B.rows);
  const c = dim(A.cols, B.cols);
  if (r < 0 || c < 0) fail('dimMismatch', { op: SYMBOL[op] || op, r1: A.rows, c1: A.cols, r2: B.rows, c2: B.cols });
  return [r, c];
}

/**
 * Aplica um kernel elemento a elemento com broadcasting.
 * kernel(ar, ai, br, bi, outRe, outIm, k): escreve outRe[k] (e outIm[k] se complexo).
 * opts.complexOut: o resultado é complexo (decidido pelos tipos, não pelos valores).
 * opts.logical: resultado lógico.
 */
function elementwise(a, b, op, kernel, opts) {
  const A = toMatrix(a);
  const B = toMatrix(b);
  const [rows, cols] = broadcastShape(A, B, op);
  const n = rows * cols;
  const out = makeMatrix(rows, cols, null, opts.complexOut ? true : null, opts.logical);
  const are = A.re, aim = A.im, bre = B.re, bim = B.im;
  const ore = out.re, oim = out.im;
  const sameA = A.rows === rows && A.cols === cols;
  const sameB = B.rows === rows && B.cols === cols;
  // + - .* ./ reais: mesmo laço e mesma conta do kernel, sem chamar uma função por elemento (a chamada do kernel é
  // polimórfica, compartilhada por todos os operadores, e o V8 não a embute). Resultado idêntico bit a bit.
  if (opts.realOp !== undefined && !aim && !bim && !oim) {
    realKernel(opts.realOp, are, bre, ore, rows, cols, sameA, sameB, A, B);
    return canon(out);
  }
  if (sameA && sameB) {
    for (let k = 0; k < n; k++) kernel(are[k], aim ? aim[k] : 0, bre[k], bim ? bim[k] : 0, ore, oim, k);
  } else {
    const ar1 = A.rows === 1, ac1 = A.cols === 1, br1 = B.rows === 1, bc1 = B.cols === 1;
    let k = 0;
    for (let j = 0; j < cols; j++) {
      const ja = ac1 ? 0 : j * A.rows;
      const jb = bc1 ? 0 : j * B.rows;
      for (let i = 0; i < rows; i++, k++) {
        const ka = ja + (ar1 ? 0 : i);
        const kb = jb + (br1 ? 0 : i);
        kernel(are[ka], aim ? aim[ka] : 0, bre[kb], bim ? bim[kb] : 0, ore, oim, k);
      }
    }
  }
  return canon(out);
}

const anyComplex = (a, b) => isComplex(a) || isComplex(b);

const R_PLUS = 0, R_MINUS = 1, R_TIMES = 2, R_RDIV = 3;
/** Laços reais de elementwise (mesma ordem de índices e mesmas operações dos kernels reais). */
function realKernel(op, are, bre, ore, rows, cols, sameA, sameB, A, B) {
  const n = rows * cols;
  if (sameA && sameB) {
    switch (op) {
      case R_PLUS: for (let k = 0; k < n; k++) ore[k] = are[k] + bre[k]; return;
      case R_MINUS: for (let k = 0; k < n; k++) ore[k] = are[k] - bre[k]; return;
      case R_TIMES: for (let k = 0; k < n; k++) ore[k] = are[k] * bre[k]; return;
      default: for (let k = 0; k < n; k++) ore[k] = are[k] / bre[k]; return;
    }
  }
  if (B.rows * B.cols === 1 && sameA) {   // matriz op escalar
    const b = bre[0];
    switch (op) {
      case R_PLUS: for (let k = 0; k < n; k++) ore[k] = are[k] + b; return;
      case R_MINUS: for (let k = 0; k < n; k++) ore[k] = are[k] - b; return;
      case R_TIMES: for (let k = 0; k < n; k++) ore[k] = are[k] * b; return;
      default: for (let k = 0; k < n; k++) ore[k] = are[k] / b; return;
    }
  }
  if (A.rows * A.cols === 1 && sameB) {   // escalar op matriz
    const a = are[0];
    switch (op) {
      case R_PLUS: for (let k = 0; k < n; k++) ore[k] = a + bre[k]; return;
      case R_MINUS: for (let k = 0; k < n; k++) ore[k] = a - bre[k]; return;
      case R_TIMES: for (let k = 0; k < n; k++) ore[k] = a * bre[k]; return;
      default: for (let k = 0; k < n; k++) ore[k] = a / bre[k]; return;
    }
  }
  const ar1 = A.rows === 1, ac1 = A.cols === 1, br1 = B.rows === 1, bc1 = B.cols === 1;
  let k = 0;
  for (let j = 0; j < cols; j++) {
    const ja = ac1 ? 0 : j * A.rows, jb = bc1 ? 0 : j * B.rows;
    for (let i = 0; i < rows; i++, k++) {
      const x = are[ja + (ar1 ? 0 : i)], y = bre[jb + (br1 ? 0 : i)];
      ore[k] = op === R_PLUS ? x + y : op === R_MINUS ? x - y : op === R_TIMES ? x * y : x / y;
    }
  }
}

// ---- aritmética complexa escalar --------------------------------------------------------------

/** Divisão complexa de Smith (evita overflow intermediário). Escreve em out[k]. */
function cdiv(ar, ai, br, bi, ore, oim, k) {
  if (bi === 0) { ore[k] = ar / br; oim[k] = ai / br; return; }
  if (br === 0) { ore[k] = ai / bi; oim[k] = -ar / bi; return; }
  if (Math.abs(br) >= Math.abs(bi)) {
    const r = bi / br, d = br + bi * r;
    ore[k] = (ar + ai * r) / d; oim[k] = (ai - ar * r) / d;
  } else {
    const r = br / bi, d = br * r + bi;
    ore[k] = (ar * r + ai) / d; oim[k] = (ai * r - ar) / d;
  }
}

/** Potência complexa (a + ai i)^(b + bi i). Expoente inteiro real pequeno: quadrados sucessivos. */
function cpow(ar, ai, br, bi, ore, oim, k) {
  if (bi === 0 && Number.isInteger(br) && Math.abs(br) <= 1024) {
    let n = Math.abs(br), xr = ar, xi = ai, rr = 1, ri = 0;
    while (n > 0) {
      if (n & 1) { const t = rr * xr - ri * xi; ri = rr * xi + ri * xr; rr = t; }
      const t = xr * xr - xi * xi; xi = 2 * xr * xi; xr = t;
      n = Math.floor(n / 2);
    }
    if (br < 0) { cdiv(1, 0, rr, ri, ore, oim, k); return; }
    ore[k] = rr; oim[k] = ri; return;
  }
  if (ar === 0 && ai === 0) {
    if (br > 0) { ore[k] = 0; oim[k] = 0; return; }
    if (br === 0 && bi === 0) { ore[k] = 1; oim[k] = 0; return; }
  }
  // exp(b·log a)
  const lr = Math.log(Math.hypot(ar, ai)), li = Math.atan2(ai, ar);
  const er = br * lr - bi * li, ei = br * li + bi * lr;
  const m = Math.exp(er);
  ore[k] = m * Math.cos(ei); oim[k] = m * Math.sin(ei);
}

// ---- operadores elemento a elemento -----------------------------------------------------------

export function plus(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a + b;
  if (isSys(a) || isSys(b)) return sysOp('plus', a, b);
  assertOperand(a, 'plus'); assertOperand(b, 'plus');
  const c = anyComplex(a, b);
  return elementwise(a, b, 'plus', c
    ? (ar, ai, br, bi, ore, oim, k) => { ore[k] = ar + br; oim[k] = ai + bi; }
    : (ar, ai, br, bi, ore, oim, k) => { ore[k] = ar + br; }, { complexOut: c, realOp: R_PLUS });
}

export function minus(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (isSys(a) || isSys(b)) return sysOp('minus', a, b);
  assertOperand(a, 'minus'); assertOperand(b, 'minus');
  const c = anyComplex(a, b);
  return elementwise(a, b, 'minus', c
    ? (ar, ai, br, bi, ore, oim, k) => { ore[k] = ar - br; oim[k] = ai - bi; }
    : (ar, ai, br, bi, ore, oim, k) => { ore[k] = ar - br; }, { complexOut: c, realOp: R_MINUS });
}

// Produto complexo conforme quais operandos são complexos. Um operando real NÃO é tratado como x + 0i:
// (Inf + 1i)·2 deve dar Inf + 2i, e não Inf + NaN·i (Inf·0 do termo fantasma), como no Octave/MATLAB.
const timesKernel = (ca, cb) => (ca && cb
  ? (ar, ai, br, bi, ore, oim, k) => { ore[k] = ar * br - ai * bi; oim[k] = ar * bi + ai * br; }
  : ca
    ? (ar, ai, br, bi, ore, oim, k) => { ore[k] = ar * br; oim[k] = ai * br; }
    : cb
      ? (ar, ai, br, bi, ore, oim, k) => { ore[k] = ar * br; oim[k] = ar * bi; }
      : (ar, ai, br, bi, ore, oim, k) => { ore[k] = ar * br; });

export function times(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a * b;
  if (isSys(a) || isSys(b)) return sysOp('times', a, b);
  assertOperand(a, 'times'); assertOperand(b, 'times');
  return elementwise(a, b, 'times', timesKernel(isComplex(a), isComplex(b)), { complexOut: anyComplex(a, b), realOp: R_TIMES });
}

export function rdivide(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a / b;
  if (isSys(a) || isSys(b)) return sysOp('rdivide', a, b);
  assertOperand(a, 'rdivide'); assertOperand(b, 'rdivide');
  const c = anyComplex(a, b);
  return elementwise(a, b, 'rdivide', c ? cdiv
    : (ar, ai, br, bi, ore, oim, k) => { ore[k] = ar / br; }, { complexOut: c, realOp: R_RDIV });
}

export function ldivide(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return b / a;
  if (isSys(a) || isSys(b)) return sysOp('ldivide', a, b);
  return rdivide(b, a);
}

/** Potência real com a semântica do pow do C (IEEE 754): 1^y = 1 para todo y, inclusive Inf e NaN.
 *  O operador ** do JavaScript dá NaN em 1 ** Infinity e 1 ** NaN. */
// Expoente 2: a*a, o valor corretamente arredondado (como o pow da glibc usado pelo Octave); o ** do V8 pode
// errar o último dígito. Vale nos dois modos (mesma rotina), então a regra de exatidão da seção 6.3 continua.
const realPow = (a, b) => (a === 1 ? 1 : b === 2 ? a * a : a ** b);

/** Erro de domínio da potência real: base negativa com expoente não inteiro. */
function powerDomain(index, base, expo) {
  return fail('domainError', {
    what: 'Potência de base negativa com expoente não inteiro',
    index, value: `(${base})^(${expo})`, suggestion: 'complexpower(a, b)',
  });
}

export function power(a, b) {
  if (typeof a === 'number' && typeof b === 'number') {
    if (a < 0 && !Number.isInteger(b) && Number.isFinite(b)) powerDomain(0, a, b);
    return realPow(a, b);
  }
  if (isSys(a) || isSys(b)) return sysOp('power', a, b);
  assertOperand(a, 'power'); assertOperand(b, 'power');
  if (anyComplex(a, b)) return elementwise(a, b, 'power', cpow, { complexOut: true });
  return elementwise(a, b, 'power', (ar, ai, br, bi, ore, oim, k) => {
    if (ar < 0 && !Number.isInteger(br) && Number.isFinite(br)) powerDomain(k + 1, ar, br);
    ore[k] = realPow(ar, br);
  }, { complexOut: false });
}

/** Potência que pode produzir complexo (complexpower / complexpow): resultado sempre complexo. */
export function complexpower(a, b) {
  assertOperand(a, 'power'); assertOperand(b, 'power');
  return elementwise(a, b, 'power', cpow, { complexOut: true, keepComplex: true });
}

// ---- comparações e lógicas --------------------------------------------------------------------

function compare(a, b, op, test, useIm) {
  if (typeof a === 'number' && typeof b === 'number') return test(a, b);
  assertOperand(a, op); assertOperand(b, op);
  return elementwise(a, b, op, useIm
    ? (ar, ai, br, bi, ore, oim, k) => { ore[k] = test(ar, br, ai, bi) ? 1 : 0; }
    : (ar, ai, br, bi, ore, oim, k) => { ore[k] = test(ar, br) ? 1 : 0; }, { logical: true });
}

// == e ~= comparam real e imaginário; <, <=, >, >= comparam só a parte real, como no MATLAB.
export const eq = (a, b) => (isSys(a) || isSys(b) ? sysOp('eq', a, b) : compare(a, b, 'eq', (x, y, xi = 0, yi = 0) => x === y && xi === yi, true));
export const ne = (a, b) => (isSys(a) || isSys(b) ? sysOp('ne', a, b) : compare(a, b, 'ne', (x, y, xi = 0, yi = 0) => x !== y || xi !== yi, true));
export const lt = (a, b) => compare(a, b, 'lt', (x, y) => x < y, false);
export const le = (a, b) => compare(a, b, 'le', (x, y) => x <= y, false);
export const gt = (a, b) => compare(a, b, 'gt', (x, y) => x > y, false);
export const ge = (a, b) => compare(a, b, 'ge', (x, y) => x >= y, false);

function logicalOperand(v, op) {
  assertOperand(v, op);
  if (isComplex(v)) fail('typeError', { op: SYMBOL[op] || op, type: 'valores complexos' });
}

function logicalBinary(a, b, op, f) {
  logicalOperand(a, op); logicalOperand(b, op);
  return elementwise(a, b, op, (ar, ai, br, bi, ore, oim, k) => {
    if (Number.isNaN(ar) || Number.isNaN(br)) fail('logicalNaN');
    ore[k] = f(ar !== 0, br !== 0) ? 1 : 0;
  }, { logical: true });
}

export const and = (a, b) => logicalBinary(a, b, 'and', (x, y) => x && y);
export const or = (a, b) => logicalBinary(a, b, 'or', (x, y) => x || y);
export const xor = (a, b) => logicalBinary(a, b, 'xor', (x, y) => x !== y);

export function not(a) {
  if (typeof a === 'boolean') return !a;
  if (typeof a === 'number') { if (Number.isNaN(a)) fail('logicalNaN'); return a === 0; }
  logicalOperand(a, '~');
  const A = toMatrix(a);
  const out = makeMatrix(A.rows, A.cols, null, null, true);
  for (let k = 0; k < A.re.length; k++) {
    if (Number.isNaN(A.re[k])) fail('logicalNaN');
    out.re[k] = A.re[k] === 0 ? 1 : 0;
  }
  return canon(out);
}

// ---- unários e transpostas --------------------------------------------------------------------

export function uminus(a) {
  if (typeof a === 'number') return -a;
  if (isSys(a)) return sysOp('uminus', a);
  assertOperand(a, '-');
  const A = toMatrix(a);
  const out = makeMatrix(A.rows, A.cols, null, A.im ? true : null);
  for (let k = 0; k < A.re.length; k++) { out.re[k] = -A.re[k]; if (A.im) out.im[k] = -A.im[k]; }
  return canon(out);
}

/** +a: lógico e texto viram double, como no MATLAB. */
export function uplus(a) {
  if (typeof a === 'number') return a;
  if (isSys(a)) return a;
  assertOperand(a, '+');
  const A = toMatrix(a);
  if (!A.logical && A !== a) return canon(A);
  if (!A.logical) return a;
  return canon(makeMatrix(A.rows, A.cols, A.re.slice(), null));
}

function transposeImpl(a, conjugate) {
  if (isCell(a)) return cellTranspose(a);   // c': a mesma célula de lado (os itens não mudam)
  if (typeof a === 'number' || typeof a === 'boolean') return a;
  if (typeof a === 'string') {
    if (a.length <= 1) return a;
    return fail('charRows');
  }
  assertOperand(a, conjugate ? "'" : ".'");
  const A = a;
  if (A.im === null && A.dims === null && (A.rows === 1 || A.cols === 1)) {
    // Vetor real: a transposta tem os mesmos elementos na mesma ordem (só troca linhas por colunas).
    const re = newReal(A.re.length);
    re.set(A.re);
    return canon(makeMatrix(A.cols, A.rows, re, null, A.logical));
  }
  const out = makeMatrix(A.cols, A.rows, null, A.im ? true : null, A.logical);
  for (let j = 0; j < A.cols; j++) {
    for (let i = 0; i < A.rows; i++) {
      const src = j * A.rows + i, dst = i * A.cols + j;
      out.re[dst] = A.re[src];
      if (A.im) out.im[dst] = conjugate ? -A.im[src] : A.im[src];
    }
  }
  return canon(out);
}

/** A.' (sem conjugar). */
export const transpose = (a) => transposeImpl(a, false);
/** A' (transposta conjugada). */
export const ctranspose = (a) => transposeImpl(a, true);

// ---- operações matriciais ---------------------------------------------------------------------

const isScalarLike = (v) => typeof v === 'number' || typeof v === 'boolean' || (isMatrix(v) && v.rows * v.cols === 1) || (typeof v === 'string' && v.length === 1);

// Produtos reais com pelo menos este número de multiplicações vão para o WebAssembly quando ele está ativo (mesmo resultado).
const MM_WASM_MIN = 64;

export function mtimes(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a * b;
  if (isSys(a) || isSys(b)) return sysOp('mtimes', a, b);
  assertOperand(a, 'mtimes'); assertOperand(b, 'mtimes');
  if (isScalarLike(a) || isScalarLike(b)) return times(a, b);
  const A = toMatrix(a), B = toMatrix(b);
  if (A.cols !== B.rows) fail('innerDimMismatch', { op: '*', r1: A.rows, c1: A.cols, r2: B.rows, c2: B.cols });
  const m = A.rows, n = B.cols, p = A.cols;
  const ca = A.im !== null, cb = B.im !== null;
  const out = makeMatrix(m, n, null, ca || cb ? true : null);
  // Sem pular termos nulos: Inf·0 e NaN·0 precisam propagar NaN (IEEE), como no MATLAB/Octave.
  // Operando real não vira x + 0i (ver timesKernel).
  if (!ca && !cb) {   // real × real: mesma ordem de laços e de somas do caso geral, sem os testes por elemento
    const are = A.re, bre = B.re, ore = out.re;
    const wk = activeKernels();
    if (wk !== null && m * p * n >= MM_WASM_MIN) { wk.matmulReal(are, bre, m, p, n, ore); return canon(out); }
    for (let j = 0; j < n; j++) {
      const dst = j * m;
      for (let l = 0; l < p; l++) {
        const br = bre[j * p + l], col = l * m;
        for (let i = 0; i < m; i++) ore[dst + i] += are[col + i] * br;
      }
    }
    return canon(out);
  }
  for (let j = 0; j < n; j++) {
    for (let l = 0; l < p; l++) {
      const br = B.re[j * p + l], bi = cb ? B.im[j * p + l] : 0;
      const col = l * m, dst = j * m;
      for (let i = 0; i < m; i++) {
        const ar = A.re[col + i];
        if (ca && cb) {
          const ai = A.im[col + i];
          out.re[dst + i] += ar * br - ai * bi;
          out.im[dst + i] += ar * bi + ai * br;
        } else if (ca) {
          out.re[dst + i] += ar * br;
          out.im[dst + i] += A.im[col + i] * br;
        } else if (cb) {
          out.re[dst + i] += ar * br;
          out.im[dst + i] += ar * bi;
        } else out.re[dst + i] += ar * br;
      }
    }
  }
  return canon(out);
}

/** Linhas base 0 de uma Matrix real (adaptador para o core). */
function realRows(M) {
  const rows = new Array(M.rows);
  for (let i = 0; i < M.rows; i++) {
    const r = new Array(M.cols);
    for (let j = 0; j < M.cols; j++) r[j] = M.re[j * M.rows + i];
    rows[i] = r;
  }
  return rows;
}

function fromRealRows(rows, r, c) {
  const out = makeMatrix(r, c);
  for (let i = 0; i < r; i++) for (let j = 0; j < c; j++) out.re[j * r + i] = rows[i][j];
  return out;
}

/** Sistema real equivalente a um complexo: [Ar −Ai; Ai Ar]·[xr; xi] = [br; bi]. */
function embedComplex(M) {
  const r = M.rows, c = M.cols;
  const rows = [];
  for (let i = 0; i < 2 * r; i++) rows.push(new Array(2 * c).fill(0));
  for (let i = 0; i < r; i++) {
    for (let j = 0; j < c; j++) {
      const re = M.re[j * r + i], im = M.im ? M.im[j * r + i] : 0;
      rows[i][j] = re; rows[i][j + c] = -im;
      rows[i + r][j] = im; rows[i + r][j + c] = re;
    }
  }
  return rows;
}

function embedRhs(M) {
  const r = M.rows, c = M.cols;
  const rows = [];
  for (let i = 0; i < 2 * r; i++) rows.push(new Array(c).fill(0));
  for (let i = 0; i < r; i++) {
    for (let j = 0; j < c; j++) {
      rows[i][j] = M.re[j * r + i];
      rows[i + r][j] = M.im ? M.im[j * r + i] : 0;
    }
  }
  return rows;
}

/** A \ B. Quadrada: eliminação de Gauss (msolve do core); retangular: mínimos quadrados (lstsq). */
export function mldivide(a, b) {
  if (isSys(a) || isSys(b)) return sysOp('mldivide', a, b);
  assertOperand(a, 'mldivide'); assertOperand(b, 'mldivide');
  if (isScalarLike(a)) return ldivide(a, b);
  const A = toMatrix(a), B = toMatrix(b);
  if (A.rows !== B.rows) fail('dimMismatch', { op: '\\', r1: A.rows, c1: A.cols, r2: B.rows, c2: B.cols });
  // Sistema vazio: X é A.cols × B.cols de zeros, como no MATLAB.
  if (A.rows === 0 || A.cols === 0 || B.cols === 0) {
    const z = makeMatrix(A.cols, B.cols, null, A.im || B.im ? true : null);
    return canon(z);
  }
  // O core (msolve/lstsq) exige valores finitos: NaN ou Inf no sistema é erro com código, não NaN silencioso.
  const finite = (M) => M.re.every(Number.isFinite) && (!M.im || M.im.every(Number.isFinite));
  if (!finite(A) || !finite(B)) fail('nonFiniteSystem');
  // Quadrada: eliminação de Gauss (msolve). Retangular: mínimos quadrados com QR pivotado (lstsq), solução
  // BÁSICA como o operador \ do MATLAB (o Octave devolve a de norma mínima; ver docs/SCRIPT-RUNTIME.md).
  const solve = (Arows, Brows) => {
    try {
      return Arows.length === Arows[0].length ? msolve(Arows, Brows) : lstsq(Arows, Brows).X;
    } catch (e) {
      if (e && e.code === 'SINGULAR_MATRIX') fail('singularMatrix');
      throw e;
    }
  };
  if (A.im === null && B.im === null) {
    const X = solve(realRows(A), realRows(B));
    return canon(fromRealRows(X, A.cols, B.cols));
  }
  const X = solve(embedComplex(A), embedRhs(B));
  const n = A.cols, q = B.cols;
  const out = makeMatrix(n, q, null, newReal(n * q));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < q; j++) { out.re[j * n + i] = X[i][j]; out.im[j * n + i] = X[i + n][j]; }
  }
  return canon(out);
}

/** A / B = (B.' \ A.').' */
export function mrdivide(a, b) {
  if (isSys(a) || isSys(b)) return sysOp('mrdivide', a, b);
  assertOperand(a, 'mrdivide'); assertOperand(b, 'mrdivide');
  if (isScalarLike(b)) return rdivide(a, b);
  const A = toMatrix(a), B = toMatrix(b);
  if (A.cols !== B.cols) fail('dimMismatch', { op: '/', r1: A.rows, c1: A.cols, r2: B.rows, c2: B.cols });
  return transpose(mldivide(transpose(B), transpose(A)));
}

function identity(n, complex) {
  const out = makeMatrix(n, n, null, complex ? true : null);
  for (let i = 0; i < n; i++) out.re[i * n + i] = 1;
  return out;
}

/** A ^ p: escalares como power; matriz quadrada com p escalar inteiro (quadrados sucessivos). */
export function mpower(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return power(a, b);
  if (isSys(a) || isSys(b)) return sysOp('mpower', a, b);
  assertOperand(a, 'mpower'); assertOperand(b, 'mpower');
  if (isScalarLike(a) && isScalarLike(b)) return power(a, b);
  if (!isScalarLike(b) || isComplex(b)) return fail('matrixPowerExponent');
  const A = toMatrix(a);
  const p = toMatrix(b).re[0];
  if (!Number.isInteger(p)) return fail('matrixPowerExponent');
  if (A.rows !== A.cols) return fail('notSquare', { op: '^', r: A.rows, c: A.cols });
  let base = p < 0 ? mldivide(A, canon(identity(A.rows, false))) : canon(A);
  let n = Math.abs(p);
  let result = canon(identity(A.rows, isComplex(a)));
  while (n > 0) {
    if (n & 1) result = mtimes(result, base);
    n = Math.floor(n / 2);
    if (n > 0) base = mtimes(base, base);
  }
  return result;
}
