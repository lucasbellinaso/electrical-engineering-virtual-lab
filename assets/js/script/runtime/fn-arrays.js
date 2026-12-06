// Function Registry do Script Studio: forma e reduções de matrizes (concatenação, flips, circshift, tril/triu, find, any/all, sort, unique, cumsum/cumprod, dot, cross).
// Módulo ESM puro. Formato das entradas e utilitários em fnlib.js; ver o comentário inicial de registry.js.
//
// Divergências deliberadas / decisões (seguimos o MATLAB onde o Octave difere):
//  1. Só 2-D. cat(dim, ...) com dim > 2 só é aceito quando no máximo um argumento não é vazio 0×0; senão `tooManyDims`.
//     A classe e a complexidade do resultado seguem a mesma promoção de dim 1 e 2 (um 0×0 complexo torna o resultado complexo).
//     Para `dim` > 2, any/all/cumsum/cumprod/sort/dot atuam sobre dimensões singleton, como no MATLAB.
//  2. Sem opções 'all', 'omitnan', vecdim, 'reverse', 'ComparisonMethod', 'linear' etc.: texto no lugar de dim/modo
//     que não seja 'ascend'/'descend' (sort) ou 'first'/'last' (find) dá `badArgument`.
//  3. find(0) e find([]) dão 0×0; find(zeros(1,0)) dá 1×0; vetor linha dá saída linha, o resto dá coluna
//     (find(zeros(0,3)) e find(zeros(3,3)) dão 0×1), como no MATLAB. Complexo é "não nulo" se parte real ou imaginária ≠ 0.
//  4. sort: estável; NaN por último em 'ascend' e primeiro em 'descend' (MATLAB). Complexos por abs e depois ângulo em (-π, π].
//     Texto devolve texto; lógico devolve lógico. O nome do modo não diferencia maiúsculas.
//  5. any/all: NaN conta como verdadeiro; any([]) = false e all([]) = true (0×0 sem dim dá escalar, como em sum).
//     any(zeros(1,0)) = false, all(zeros(1,0)) = true, any(zeros(3,0)) é 1×0.
//  6. cumsum/cumprod de lógico ou texto devolvem double. Complexo suportado.
//  7. dot conjuga o primeiro argumento. Dois vetores (qualquer orientação) de mesmo comprimento dão escalar; sem isso os
//     tamanhos precisam ser iguais (dimMismatch). cross com dois vetores de 3 elementos de orientações diferentes
//     devolve coluna (o Octave também, com aviso; aqui sem aviso). Sem dim, cross usa a primeira dimensão de tamanho 3.
//  8. tril/triu e circshift preservam lógico e texto (o preenchimento de tril/triu em texto é o caractere de código 0).
//     circshift(A, [kr kc]) ignora deslocamentos além da 2ª posição (dimensões singleton); circshift(A, k, dim) exige k escalar.
//  9. Texto com várias linhas não existe: resultados de texto com mais de uma linha dão `charRows`.
// 10. unique(A[, 'first' | 'last' | 'stable' | 'sorted']) com [C, ia, ic] (semântica do MATLAB): C é o conjunto dos valores
//     de A sem repetição, em ordem crescente ('stable': na ordem da primeira ocorrência); ia indexa A(:) de modo que
//     C = A(ia) (primeira ocorrência por padrão e com 'first'; última com 'last') e ic reconstrói A(:) = C(ic).
//     ia e ic são SEMPRE colunas (no MATLAB desde R2013a; o Octave 8 também por padrão). C é linha só se A é um vetor linha;
//     matriz e coluna dão coluna (A(:) em ordem de coluna). Vazio: 0×0 dá 0×0, 1×0 dá 1×0, os demais 0×1; ia e ic vazios são 0×1.
//     Cada NaN é distinto (unique([NaN NaN]) = [NaN NaN]) e fica no fim; -0 e 0 são iguais (vale o da ocorrência escolhida).
//     Complexos: ordem por módulo e depois ângulo em (-π, π] (como sort), iguais se parte real e imaginária forem iguais.
//     Texto devolve texto; lógico devolve lógico. NÃO suportados: 'rows', 'legacy', 'R2012a', saídas de células e a tolerância
//     de `uniquetol`; 'stable' com 'last' é `badArgument` (como no MATLAB). Os formatos dos casos vazios não foram conferidos no Octave.

import { fail } from './errors.js';
import { makeMatrix, canon, toRealScalar, classOf, sizeOf, complexScalar } from './value.js';
import { horzcat, vertcat } from './indexing.js';
import { numeric, bad, dimArg, defaultDim, entry } from './fnlib.js';

// ---- utilidades locais ---------------------------------------------------------------------------

const alloc = (r, c, cplx = false) => makeMatrix(r, c, null, cplx ? true : null);

/** Fecha um resultado alocado com alloc() na classe pedida ('double' | 'logical' | 'char'). */
function finish(m, cls) {
  if (cls === 'char') {
    const n = m.rows * m.cols;
    if (n === 0) return '';
    if (m.rows !== 1) return fail('charRows');
    let s = '';
    for (let i = 0; i < n; i += 8192) s += String.fromCharCode(...m.re.subarray(i, Math.min(n, i + 8192)));
    return s;
  }
  if (cls === 'logical') m.logical = true;
  return canon(m);
}

/** Fatias ao longo de dim (dim > 2: fatias de tamanho 1, o que reproduz o MATLAB para 2-D). */
function slicing(M, dim) {
  const n = M.rows * M.cols;
  if (dim === 1) return { count: M.rows, slices: M.cols, off: (s) => s * M.rows, step: 1 };
  if (dim === 2) return { count: M.cols, slices: M.rows, off: (s) => s, step: M.rows };
  return { count: 1, slices: n, off: (s) => s, step: 1 };
}

const isNonzero = (M, k) => M.re[k] !== 0 || (M.im !== null && M.im[k] !== 0);

const intScalar = (v, fname, what) => {
  const x = toRealScalar(v, what);
  if (!Number.isInteger(x)) return bad(fname, `${what} deve ser um inteiro.`);
  return x;
};

const noText = (v, fname, what) => {
  if (typeof v === 'string') bad(fname, `${what} do tipo texto não é suportado nesta versão.`);
  return v;
};

/** Cópia de elementos: out(i,j) = M(src(i,j)) com src devolvendo o índice linear de origem. */
function gather(M, outR, outC, src, cls) {
  const out = alloc(outR, outC, !!M.im);
  let k = 0;
  for (let j = 0; j < outC; j++) {
    for (let i = 0; i < outR; i++, k++) {
      const s = src(i, j);
      out.re[k] = M.re[s];
      if (M.im) out.im[k] = M.im[s];
    }
  }
  return finish(out, cls);
}

// ---- concatenação --------------------------------------------------------------------------------

function cat(args) {
  const dim = dimArg(args[0], 'cat');
  const rest = args.slice(1);
  if (dim === 1) return [vertcat(...rest)];
  if (dim === 2) return [horzcat(...rest)];
  const nonEmpty = rest.filter((v) => { const [r, c] = sizeOf(v); return !(r === 0 && c === 0); });
  if (nonEmpty.length > 1) fail('tooManyDims');
  // Com no máximo um operando não vazio, horzcat devolve esse operando, mas aplica a promoção de classe e de
  // complexidade a TODOS os operandos (também aos 0×0), exatamente como dim 1 e 2 (requisito 2).
  return [horzcat(...rest)];
}

// ---- flips, circshift, tril, triu ----------------------------------------------------------------

const flip = (lr) => (args) => {
  const fname = lr ? 'fliplr' : 'flipud';
  const M = numeric(args[0], fname);
  const { rows: R, cols: C } = M;
  return [gather(M, R, C, lr ? (i, j) => (C - 1 - j) * R + i : (i, j) => j * R + (R - 1 - i), classOf(args[0]))];
};

const wrapMod = (x, n) => ((x % n) + n) % n;

function circshift(args) {
  const M = numeric(args[0], 'circshift');
  const K = numeric(noText(args[1], 'circshift', 'k'), 'circshift');
  if (K.im) return bad('circshift', 'k deve ser real.');
  for (const x of K.re) if (!Number.isInteger(x)) bad('circshift', 'k deve ser inteiro (ou vetor de inteiros).');
  let kr = 0;
  let kc = 0;
  if (args.length === 3) {
    if (K.re.length !== 1) return bad('circshift', 'com dim, k deve ser um escalar inteiro.');
    const dim = dimArg(noText(args[2], 'circshift', 'dim'), 'circshift');
    if (dim === 1) kr = K.re[0]; else if (dim === 2) kc = K.re[0];
  } else if (K.re.length === 1) {
    if (defaultDim(M) === 1) kr = K.re[0]; else kc = K.re[0];
  } else if (K.re.length >= 2) {
    kr = K.re[0]; kc = K.re[1];
  }
  const { rows: R, cols: C } = M;
  const sr = R > 0 ? wrapMod(kr, R) : 0;
  const sc = C > 0 ? wrapMod(kc, C) : 0;
  return [gather(M, R, C, (i, j) => wrapMod(j - sc, C) * R + wrapMod(i - sr, R), classOf(args[0]))];
}

const triangle = (lower) => (args) => {
  const fname = lower ? 'tril' : 'triu';
  const M = numeric(args[0], fname);
  const k = args.length > 1 ? intScalar(noText(args[1], fname, 'k'), fname, 'k') : 0;
  const out = alloc(M.rows, M.cols, !!M.im);
  for (let j = 0; j < M.cols; j++) {
    for (let i = 0; i < M.rows; i++) {
      if (lower ? j - i <= k : j - i >= k) {
        const p = j * M.rows + i;
        out.re[p] = M.re[p];
        if (M.im) out.im[p] = M.im[p];
      }
    }
  }
  return [finish(out, classOf(args[0]))];
};

// ---- find, any, all, nnz -------------------------------------------------------------------------

function find(args, nargout) {
  const M = numeric(args[0], 'find');
  let limit = Infinity;
  let last = false;
  if (args.length > 1) {
    const n = toRealScalar(noText(args[1], 'find', 'n'), 'n');
    if (!Number.isInteger(n) || n < 1) return bad('find', 'n deve ser um inteiro positivo.');
    limit = n;
  }
  if (args.length > 2) {
    const d = typeof args[2] === 'string' ? args[2].toLowerCase() : '';
    if (d !== 'first' && d !== 'last') return bad('find', "a direção deve ser 'first' ou 'last'.");
    last = d === 'last';
  }
  const total = M.rows * M.cols;
  const idx = [];
  if (last) {
    for (let k = total - 1; k >= 0 && idx.length < limit; k--) if (isNonzero(M, k)) idx.push(k);
    idx.reverse();
  } else {
    for (let k = 0; k < total && idx.length < limit; k++) if (isNonzero(M, k)) idx.push(k);
  }
  const n = idx.length;
  let outR;
  let outC;
  if (n === 0 && (total === 1 || (M.rows === 0 && M.cols === 0))) { outR = 0; outC = 0; }
  else if (M.rows === 1 && M.cols !== 1) { outR = 1; outC = n; }
  else { outR = n; outC = 1; }
  const make = (fn, cls = 'double', withIm = false) => {
    const o = alloc(outR, outC, withIm);
    for (let t = 0; t < n; t++) fn(o, t, idx[t]);
    return finish(o, cls);
  };
  if (nargout <= 1) return [make((o, t, k) => { o.re[t] = k + 1; })];
  const rr = make((o, t, k) => { o.re[t] = (k % M.rows) + 1; });
  const cc = make((o, t, k) => { o.re[t] = Math.floor(k / M.rows) + 1; });
  if (nargout === 2) return [rr, cc];
  const vv = make((o, t, k) => { o.re[t] = M.re[k]; if (M.im) o.im[t] = M.im[k]; }, classOf(args[0]), !!M.im);
  return [rr, cc, vv];
}

const anyAll = (isAny) => (args) => {
  const fname = isAny ? 'any' : 'all';
  const M = numeric(args[0], fname);
  const explicit = args.length > 1;
  if (!explicit && M.rows === 0 && M.cols === 0) return [!isAny];
  const dim = explicit ? dimArg(noText(args[1], fname, 'dim'), fname) : defaultDim(M);
  const { count, slices, off, step } = slicing(M, dim);
  const outR = dim === 1 ? 1 : M.rows;
  const outC = dim === 2 ? 1 : M.cols;
  const out = alloc(outR, outC);
  for (let s = 0; s < slices; s++) {
    let acc = !isAny;
    const o = off(s);
    for (let p = 0; p < count; p++) {
      const nz = isNonzero(M, o + p * step);
      if (isAny ? nz : !nz) { acc = isAny; break; }
    }
    out.re[s] = acc ? 1 : 0;
  }
  return [finish(out, 'logical')];
};

function nnz(args) {
  const M = numeric(args[0], 'nnz');
  let c = 0;
  for (let k = 0; k < M.rows * M.cols; k++) if (isNonzero(M, k)) c++;
  return [c];
}

// ---- sort ----------------------------------------------------------------------------------------

function sort(args, nargout) {
  const M = numeric(args[0], 'sort');
  let dim = null;
  let desc = false;
  for (const a of args.slice(1)) {
    if (typeof a === 'string') {
      const m = a.toLowerCase();
      if (m !== 'ascend' && m !== 'descend') return bad('sort', "o modo deve ser 'ascend' ou 'descend'.");
      desc = m === 'descend';
    } else if (dim === null && a === args[1]) {
      dim = dimArg(a, 'sort');
    } else {
      return bad('sort', "use sort(A), sort(A, dim), sort(A, modo) ou sort(A, dim, modo).");
    }
  }
  if (dim === null) dim = defaultDim(M);
  const cls = classOf(args[0]);
  const { count, slices, off, step } = slicing(M, dim);
  const out = alloc(M.rows, M.cols, !!M.im);
  const idx = alloc(M.rows, M.cols);
  const ord = new Array(count);
  const key = new Float64Array(count);
  const ang = new Float64Array(count);
  const nan = new Uint8Array(count);
  const sgn = desc ? -1 : 1;
  const cmp = (a, b) => {
    if (nan[a] || nan[b]) return nan[a] && nan[b] ? 0 : (nan[a] ? 1 : -1) * sgn;
    if (key[a] !== key[b]) return (key[a] < key[b] ? -1 : 1) * sgn;
    if (M.im && ang[a] !== ang[b]) return (ang[a] < ang[b] ? -1 : 1) * sgn;
    return 0;
  };
  for (let s = 0; s < slices; s++) {
    const o = off(s);
    for (let p = 0; p < count; p++) {
      const k = o + p * step;
      ord[p] = p;
      if (M.im) {
        nan[p] = Number.isNaN(M.re[k]) || Number.isNaN(M.im[k]) ? 1 : 0;
        key[p] = Math.hypot(M.re[k], M.im[k]);
        ang[p] = Math.atan2(M.im[k], M.re[k]);
      } else {
        nan[p] = Number.isNaN(M.re[k]) ? 1 : 0;
        key[p] = M.re[k];
      }
    }
    ord.sort(cmp); // Array.prototype.sort é estável
    for (let p = 0; p < count; p++) {
      const src = o + ord[p] * step;
      const dst = o + p * step;
      out.re[dst] = M.re[src];
      if (M.im) out.im[dst] = M.im[src];
      idx.re[dst] = ord[p] + 1;
    }
  }
  const B = finish(out, cls);
  return nargout > 1 ? [B, finish(idx, 'double')] : [B];
}

// ---- unique --------------------------------------------------------------------------------------

function unique(args, nargout) {
  const M = numeric(args[0], 'unique');
  const cls = classOf(args[0]);
  let occ = null;
  let stable = false;
  for (const a of args.slice(1)) {
    if (typeof a !== 'string') return bad('unique', "as opções devem ser texto: 'first', 'last', 'stable' ou 'sorted'.");
    const m = a.toLowerCase();
    if (m === 'first' || m === 'last') {
      if (occ !== null && occ !== m) return bad('unique', "'first' e 'last' não podem ser usados juntos.");
      occ = m;
    } else if (m === 'stable') stable = true;
    else if (m === 'sorted') stable = false;
    else return bad('unique', `a opção '${a}' não é suportada (use 'first', 'last', 'stable' ou 'sorted'; 'rows' e 'legacy' não existem nesta versão).`);
  }
  if (stable && occ === 'last') return bad('unique', "'stable' não pode ser combinado com 'last'.");
  const last = occ === 'last';
  const n = M.rows * M.cols;
  const key = new Float64Array(n);
  const ang = new Float64Array(n);
  const nan = new Uint8Array(n);
  for (let k = 0; k < n; k++) {
    if (M.im) {
      nan[k] = Number.isNaN(M.re[k]) || Number.isNaN(M.im[k]) ? 1 : 0;
      key[k] = Math.hypot(M.re[k], M.im[k]);
      ang[k] = Math.atan2(M.im[k] + 0, M.re[k] + 0); // + 0: -0 vira +0 (valores iguais têm o mesmo ângulo)
    } else {
      nan[k] = Number.isNaN(M.re[k]) ? 1 : 0;
      key[k] = M.re[k] + 0;
    }
  }
  const ord = Array.from({ length: n }, (_, k) => k);
  ord.sort((a, b) => { // estável (Array.prototype.sort): empates ficam na ordem original
    if (nan[a] || nan[b]) return nan[a] && nan[b] ? 0 : nan[a] ? 1 : -1;
    if (key[a] !== key[b]) return key[a] < key[b] ? -1 : 1;
    if (M.im && ang[a] !== ang[b]) return ang[a] < ang[b] ? -1 : 1;
    return 0;
  });
  const same = (a, b) => !nan[a] && !nan[b] && key[a] === key[b] && (!M.im || ang[a] === ang[b]);
  // grupos de iguais consecutivos em ord: cada NaN é um grupo
  const groups = []; // {first, last} (índices 0-based de A(:)); como o sort é estável, first/last = extremos do grupo
  const groupOf = new Int32Array(n);
  for (let p = 0; p < n; p++) {
    if (p > 0 && same(ord[p - 1], ord[p])) {
      const g = groups[groups.length - 1];
      g.last = ord[p];
      groupOf[ord[p]] = groups.length - 1;
    } else {
      groups.push({ first: ord[p], last: ord[p] });
      groupOf[ord[p]] = groups.length - 1;
    }
  }
  let order = groups.map((_, g) => g);
  if (stable) order = order.sort((a, b) => groups[a].first - groups[b].first); // pela primeira ocorrência
  const rank = new Int32Array(groups.length);
  order.forEach((g, r) => { rank[g] = r; });
  const m = groups.length;
  let r;
  let c;
  if (n === 0) { [r, c] = M.rows === 0 && M.cols === 0 ? [0, 0] : M.rows === 1 ? [1, 0] : [0, 1]; } else if (M.rows === 1) { [r, c] = [1, m]; } else { [r, c] = [m, 1]; }
  const out = alloc(r, c, !!M.im);
  const ia = alloc(m, 1);
  const ic = alloc(n, 1);
  order.forEach((g, rk) => {
    const src = last ? groups[g].last : groups[g].first;
    out.re[rk] = M.re[src];
    if (M.im) out.im[rk] = M.im[src];
    ia.re[rk] = src + 1;
  });
  for (let k = 0; k < n; k++) ic.re[k] = rank[groupOf[k]] + 1;
  const C = finish(out, cls);
  if (nargout <= 1) return [C];
  return [C, finish(ia, 'double'), finish(ic, 'double')];
}

// ---- cumsum, cumprod -----------------------------------------------------------------------------

const cumulative = (isSum) => (args) => {
  const fname = isSum ? 'cumsum' : 'cumprod';
  const M = numeric(args[0], fname);
  const dim = args.length > 1 ? dimArg(noText(args[1], fname, 'dim'), fname) : defaultDim(M);
  const { count, slices, off, step } = slicing(M, dim);
  const out = alloc(M.rows, M.cols, !!M.im);
  for (let s = 0; s < slices; s++) {
    const o = off(s);
    let ar = isSum ? 0 : 1;
    let ai = 0;
    for (let p = 0; p < count; p++) {
      const k = o + p * step;
      const x = M.re[k];
      const y = M.im ? M.im[k] : 0;
      if (isSum) { ar += x; ai += y; }
      else if (M.im) { const t = ar * x - ai * y; ai = ar * y + ai * x; ar = t; }
      else ar *= x;
      out.re[k] = ar;
      if (M.im) out.im[k] = ai;
    }
  }
  return [canon(out)];
};

// ---- dot, cross ----------------------------------------------------------------------------------

const isVec = (M) => M.rows === 1 || M.cols === 1;

function dot(args) {
  let A = numeric(args[0], 'dot');
  let B = numeric(args[1], 'dot');
  const explicit = args.length > 2;
  if (!explicit && isVec(A) && isVec(B) && A.rows * A.cols === B.rows * B.cols) {
    A = { ...A, rows: A.rows * A.cols, cols: 1 };
    B = { ...B, rows: B.rows * B.cols, cols: 1 };
  }
  if (A.rows !== B.rows || A.cols !== B.cols) fail('dimMismatch', { op: 'dot', r1: A.rows, c1: A.cols, r2: B.rows, c2: B.cols });
  if (!explicit && A.rows === 0 && A.cols === 0) return [A.im || B.im ? complexScalar(0, 0) : 0]; // o tipo segue a complexidade dos argumentos
  const dim = explicit ? dimArg(noText(args[2], 'dot', 'dim'), 'dot') : defaultDim(A);
  const cplx = !!(A.im || B.im);
  const { count, slices, off, step } = slicing(A, dim);
  const out = alloc(dim === 1 ? 1 : A.rows, dim === 2 ? 1 : A.cols, cplx);
  for (let s = 0; s < slices; s++) {
    const o = off(s);
    let sr = 0;
    let si = 0;
    for (let p = 0; p < count; p++) {
      const k = o + p * step;
      if (!cplx) { sr += A.re[k] * B.re[k]; continue; }
      const ar = A.re[k], ai = A.im ? A.im[k] : 0, br = B.re[k], bi = B.im ? B.im[k] : 0;
      sr += ar * br + ai * bi; // conj(a) * b
      si += ar * bi - ai * br;
    }
    out.re[s] = sr;
    if (cplx) out.im[s] = si;
  }
  return [canon(out)];
}

function cross(args) {
  let A = numeric(args[0], 'cross');
  let B = numeric(args[1], 'cross');
  const explicit = args.length > 2;
  if (!explicit && isVec(A) && isVec(B) && A.rows * A.cols === 3 && B.rows * B.cols === 3 && A.rows !== B.rows) {
    A = { ...A, rows: 3, cols: 1 };
    B = { ...B, rows: 3, cols: 1 };
  }
  if (A.rows !== B.rows || A.cols !== B.cols) fail('dimMismatch', { op: 'cross', r1: A.rows, c1: A.cols, r2: B.rows, c2: B.cols });
  let dim;
  if (explicit) {
    dim = dimArg(noText(args[2], 'cross', 'dim'), 'cross');
    if ((dim === 1 ? A.rows : dim === 2 ? A.cols : 1) !== 3) return bad('cross', 'A e B devem ter tamanho 3 na dimensão dim.');
  } else if (A.rows === 3) dim = 1;
  else if (A.cols === 3) dim = 2;
  else return bad('cross', 'A e B devem ter pelo menos uma dimensão de tamanho 3.');
  const cplx = !!(A.im || B.im);
  const { slices, off, step } = slicing(A, dim);
  const out = alloc(A.rows, A.cols, cplx);
  const get = (M, k) => [M.re[k], M.im ? M.im[k] : 0];
  for (let s = 0; s < slices; s++) {
    const o = off(s);
    for (let c = 0; c < 3; c++) {
      const p = (c + 1) % 3;
      const q = (c + 2) % 3;
      const kp = o + p * step;
      const kq = o + q * step;
      if (!cplx) {
        out.re[o + c * step] = A.re[kp] * B.re[kq] - A.re[kq] * B.re[kp];
      } else {
        const [apr, api] = get(A, kp), [aqr, aqi] = get(A, kq), [bpr, bpi] = get(B, kp), [bqr, bqi] = get(B, kq);
        out.re[o + c * step] = (apr * bqr - api * bqi) - (aqr * bpr - aqi * bpi);
        out.im[o + c * step] = (apr * bqi + api * bqr) - (aqr * bpi + aqi * bpr);
      }
    }
  }
  return [canon(out)];
}

// ---- tabela --------------------------------------------------------------------------------------

export const ENTRIES = [
  entry({
    name: 'horzcat', fn: (a) => [horzcat(...a)], minIn: 0, maxIn: Infinity, retKind: 'promoted',
    doc: 'Concatenação horizontal, equivalente a [A, B, ...].', example: 'horzcat([1 2], [3 4])',
  }),
  entry({
    name: 'vertcat', fn: (a) => [vertcat(...a)], minIn: 0, maxIn: Infinity, retKind: 'promoted',
    doc: 'Concatenação vertical, equivalente a [A; B; ...].', example: 'vertcat([1 2], [3 4])',
  }),
  entry({
    name: 'cat', fn: cat, minIn: 1, maxIn: Infinity, retKind: 'promoted',
    doc: 'cat(dim, A, B, ...): dim = 1 é vertical, dim = 2 é horizontal. dim > 2 não é suportado (só 2-D).', example: 'cat(1, [1 2], [3 4])',
  }),
  entry({
    name: 'fliplr', fn: flip(true), retKind: 'sameAsInput',
    doc: 'Inverte a ordem das colunas (espelho esquerda-direita).', example: 'fliplr([1 2 3])',
  }),
  entry({
    name: 'flipud', fn: flip(false), retKind: 'sameAsInput',
    doc: 'Inverte a ordem das linhas (espelho cima-baixo).', example: 'flipud([1; 2; 3])',
  }),
  entry({
    name: 'circshift', fn: circshift, minIn: 2, maxIn: 3, retKind: 'sameAsInput',
    doc: 'Desloca circularmente: circshift(A, k) (primeira dimensão não singleton), circshift(A, k, dim) ou circshift(A, [kr kc]).',
    example: 'circshift([1 2 3 4], 1)',
  }),
  entry({
    name: 'tril', fn: triangle(true), maxIn: 2, retKind: 'sameAsInput',
    doc: 'Parte triangular inferior: tril(A) ou tril(A, k) (k > 0 inclui diagonais acima da principal).', example: 'tril(ones(3))',
  }),
  entry({
    name: 'triu', fn: triangle(false), maxIn: 2, retKind: 'sameAsInput',
    doc: 'Parte triangular superior: triu(A) ou triu(A, k) (k < 0 inclui diagonais abaixo da principal).', example: 'triu(ones(3))',
  }),
  entry({
    name: 'find', fn: find, maxIn: 3, maxOut: 3, onComplex: 'real',
    outputs: [null, null, { retClass: 'alwaysReal', onComplex: 'sameAsInput', retKind: 'sameAsInput' }], // v = valores de X (classe e complexidade de X)
    doc: 'Índices dos elementos não nulos: find(X), find(X, n), find(X, n, \'last\'), [r, c] = find(X), [r, c, v] = find(X).',
    example: '[r, c] = find([0 1; 1 0])',
  }),
  entry({
    name: 'any', fn: anyAll(true), maxIn: 2, onComplex: 'real', retKind: 'logical',
    doc: 'Verdadeiro se algum elemento é não nulo (por coluna ou ao longo de dim); any([]) é falso.', example: 'any([0 0 1])',
  }),
  entry({
    name: 'all', fn: anyAll(false), maxIn: 2, onComplex: 'real', retKind: 'logical',
    doc: 'Verdadeiro se todos os elementos são não nulos (por coluna ou ao longo de dim); all([]) é verdadeiro.', example: 'all([1 2 3])',
  }),
  entry({
    name: 'nnz', fn: nnz, onComplex: 'real',
    doc: 'Número de elementos não nulos.', example: 'nnz([1 0 2 0])',
  }),
  entry({
    name: 'sort', fn: sort, maxIn: 3, maxOut: 2, retKind: 'sameAsInput',
    doc: 'Ordena (estável): sort(A), sort(A, dim), sort(A, \'descend\'), [B, I] = sort(A). NaN fica por último (primeiro em descend).',
    example: '[b, i] = sort([3 1 2], \'descend\')',
  }),
  entry({
    name: 'unique', fn: unique, minIn: 1, maxIn: 3, maxOut: 3, retClass: 'realToReal', retKind: 'sameAsInput',
    doc: "Valores sem repetição, ordenados: C = unique(A), [C, ia, ic] = unique(A) com C = A(ia) e A(:) = C(ic); opções 'first' (padrão), 'last', 'stable'. Cada NaN é distinto. Sem 'rows'.",
    example: '[c, ia, ic] = unique([3 1 3 2 1])',
  }),
  entry({
    name: 'cumsum', fn: cumulative(true), maxIn: 2,
    doc: 'Soma acumulada por coluna (ou ao longo de dim).', example: 'cumsum([1 2 3 4])',
  }),
  entry({
    name: 'cumprod', fn: cumulative(false), maxIn: 2,
    doc: 'Produto acumulado por coluna (ou ao longo de dim).', example: 'cumprod([1 2 3 4])',
  }),
  entry({
    name: 'dot', fn: dot, minIn: 2, maxIn: 3,
    doc: 'Produto escalar (conjuga o primeiro argumento): dot(A, B) ou dot(A, B, dim).', example: 'dot([1 2 3], [4 5 6])',
  }),
  entry({
    name: 'cross', fn: cross, minIn: 2, maxIn: 3,
    doc: 'Produto vetorial de vetores com 3 elementos (ou 3×N / N×3 ao longo da dimensão de tamanho 3).', example: 'cross([1 0 0], [0 1 0])',
  }),
];
