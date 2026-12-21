// Function Registry do EEVL Scripts (fase 2): funções P1 escritas à mão, com metadados.
// Módulo ESM puro. Referência: docs/SCRIPT-STUDIO.md seções 6.1, 6.2, 7 e 7.1.
//
// Formato de uma entrada (todas congeladas):
//   name      nome da função;
//   aliases   outros nomes aceitos por lookup/callFunction (ex.: realsqrt → sqrt);
//   fn        fn(args, nargout) → ARRAY de saídas (convenção única: sempre array, mesmo com 1 saída).
//             args é um array de valores do runtime; nargout ≥ 1 (callFunction passa max(1, nargout));
//             fn devolve pelo menos nargout saídas, todas canônicas (canon()). Não altera os argumentos;
//   minIn, maxIn   aridade de entrada (maxIn = Infinity quando sem limite);
//   maxOut    número máximo de saídas (Infinity para `size`);
//   retClass  classe do retorno com entrada REAL, tabela da seção 6.1:
//             'alwaysReal' | 'realToReal' | 'complexVariant' | 'alwaysComplex';
//   onComplex o que acontece com entrada complexa: 'sameAsInput' (complexo → complexo),
//             'real' (resultado real), 'complex' (resultado sempre complexo), 'error', 'n/a';
//   retKind   classe do valor devolvido: 'double' | 'logical' | 'char' | 'sys' | 'sameAsInput' (a do primeiro argumento)
//             | 'promoted' (promoção sobre todos os argumentos de dados: char > double > logical; double sem argumentos:
//             horzcat, vertcat, cat);
//   outputs   (opcional) metadados por saída: array cujo elemento k (0-based) descreve a saída k+1; `null` ou ausente
//             significa "como a entrada principal" para a saída 1 e "double real" para as demais. Cada elemento é um
//             objeto {retClass, onComplex, retKind} com o mesmo significado dos campos acima (campo omitido = padrão de
//             entry()). Serve para funções cujas saídas têm tipos diferentes: [wn, zeta, p] = damp(sys) tem p complexo;
//             [s, m] = std(x) tem a média m complexa para x complexo; [r, c, v] = find(X) tem v com a classe de X.
//             Mesmo com `outputs`, o tipo de cada saída depende só dos tipos dos argumentos;
//   plotsWithoutOutput  (opcional) texto com um exemplo de chamada COM saída, para funções que no MATLAB desenham um gráfico
//             quando chamadas sem argumentos de saída (freqz, nyquist, rlocus, pzmap, nichols). Chamada como instrução
//             (`nyquist(G)`, rt.callStmt) DESENHA o gráfico (figures-auto.js, fase 7); `x = f(...)` e `[a, b] = f(...)`
//             calculam normalmente. Não afeta callFunction. Vale também para bode, step, impulse, lsim, initial, margin e hist;
//   pure      true se não tem efeitos (permite avaliação em tempo de compilação);
//   doc, example   texto curto em pt-BR e um exemplo.
// Tipo do resultado depende só dos tipos dos argumentos, nunca dos valores (requisito 2).
//
// API: lookup(name) → entrada ou null; callFunction(name, args, nargout = 1) → array de saídas
// (tamanho max(1, nargout)), com validação de aridade (undefinedFunction, tooFewInputs,
// tooManyInputs, tooManyOutputs); names() lista os nomes.
//
// Divergências deliberadas em relação ao Octave 8.4 / MATLAB (verificado com octave-cli):
//  1. sqrt/log de real negativo é erro `domainError` (seção 8), não complexo; use complexsqrt/complexlog.
//     log(0) = -Inf é permitido. Entrada complexa dá saída complexa (nunca volta a real).
//  2. max/min de lógico ou texto devolvem double (o Octave devolve lógico em max(true,false)); o
//     tipo é sempre double para a inferência.
//  3. max/min complexos comparam por abs e, em empate, por ângulo em (-π, π] (documentação do MATLAB).
//     min(-1+0i, 1) dá 1 aqui; o Octave dá -1 nesse caso de empate.
//  4. Sem opções 'all', 'omitnan', vecdim, 'like' ou classes inteiras; só 2-D (terceira dimensão ≠ 1
//     em zeros/ones/eye/repmat dá `tooManyDims`). `dim` > 2 devolve o próprio argumento (como o MATLAB).
//  5. linspace só aceita extremos escalares reais; n é truncado (floor) e n < 1 dá 1×0. Com extremo infinito
//     os extremos saem exatos e o meio usa a fórmula simples (linspace(-Inf,Inf,3) dá NaN no meio; o Octave dá 0).
//  6. mod só é definida para reais (complexo é erro badArgument). Usa o algoritmo do Octave: mod(x,0) = x,
//     mod(x, y não inteiro) arredonda a 0 quando x/y é inteiro dentro de eps, e y infinito dá NaN
//     (o MATLAB dá x; seguimos o Octave).
//  7. Texto vira códigos de caractere nas funções numéricas (abs('a') = 97); repmat preserva texto.
//  8. As rotinas complexas escalares reutilizam complex.js (exp, sqrt) quando as componentes são finitas;
//     com Inf/NaN, que complex.js rejeita, usam fórmulas próprias. sin, cos e log são próprias
//     (complex.js não tem), com Math.sinh/cosh/hypot/atan2.
//  9. max/min: NaN é ignorado; coluna toda NaN dá NaN com índice 1. Reduzir uma dimensão vazia dá
//     tamanho 0 nessa dimensão (max(zeros(0,3)) é 0×3) e sum/prod/mean dão 0, 1 e NaN.
//     sum([]) = 0, prod([]) = 1, mean([]) = NaN (0×0 sem dim dá escalar), como no Octave.

import { fail } from './errors.js';
import { makeMatrix, canon, isMatrix, toMatrix, toRealScalar, sizeOf, numelOf, limits } from './value.js';
import { linspace as coreLinspace } from '../../core/numeric.js';
import { power as opPower, complexpower as opComplexPower } from './ops.js';
import {
  numeric, build, bad, parseDims, dimArg, defaultDim, isEmptyArg, EPS, csqrt, cexp, clog, csin, ccos,
  roundHalfAway, unary, domain, zip, entry,
} from './fnlib.js';
import { ENTRIES as ELEMENTARY } from './fn-elementary.js';
import { isSys, expSys } from './sys.js';
import { ENTRIES as ARRAYS } from './fn-arrays.js';
import { ENTRIES as PREDICATES_ENV } from './fn-env.js';
import { ENTRIES as TEXT } from './fn-text.js';
import { ENTRIES as LINALG } from './fn-linalg.js';
import { ENTRIES as SIGNAL } from './fn-signal.js';
import { ENTRIES as STATS } from './fn-stats.js';
import { ENTRIES as SPECIAL } from './fn-special.js';
import { ENTRIES as CONTROL } from './fn-control.js';
import { ENTRIES as SESSION } from './fn-session.js';
import { ENTRIES as HANDLES } from './fn-handles.js';
import { ENTRIES as GRAPHICS } from './fn-graphics.js';
import { ENTRIES as GRAPHICS_MORE } from './fn-graphics-more.js';
import { ENTRIES as FILEIO } from './fn-fileio.js';
import { ENTRIES as ANALYSIS } from './fn-analysis.js';
import { ENTRIES as DSP } from './fn-dsp.js';
import { ENTRIES as GRAPHICS_3D } from './fn-graphics3d.js';
import { tableFromArgs, isTable } from './table.js';
import { ENTRIES as STRUCTS } from './fn-struct.js';
import { ENTRIES as CELLS } from './fn-cell.js';
import { ENTRIES as TABLES } from './fn-table.js';
import { ENTRIES as TABLE_OPS } from './fn-table-ops.js';
import { ENTRIES as TABLE_GROUP } from './fn-table-group.js';
import { ENTRIES as TIMETABLES } from './fn-timetable.js';
import { ENTRIES as EVLM } from './fn-evlm.js';

// ---- construção e forma ------------------------------------------------------------------------

function fill(value) {
  return (args, nargout, fname) => {
    const [r, c] = parseDims(args, fname);
    const m = makeMatrix(r, c);
    if (value !== 0) m.re.fill(value);
    return [canon(m)];
  };
}

function eye(args) {
  const [r, c] = parseDims(args, 'eye');
  const m = makeMatrix(r, c);
  for (let k = 0; k < Math.min(r, c); k++) m.re[k * r + k] = 1;
  return [canon(m)];
}

function size(args, nargout) {
  const [r, c] = sizeOf(args[0]);
  if (args.length === 2) {
    if (nargout > 1) fail('tooManyOutputs', { name: 'size', max: 1 });
    const D = numeric(args[1], 'size');
    if (D.im) return bad('size', 'dim deve ser um inteiro positivo.');
    const out = Float64Array.from(D.re, (d) => {
      if (!Number.isInteger(d) || d < 1) bad('size', 'dim deve ser um inteiro positivo.');
      return d === 1 ? r : d === 2 ? c : 1;
    });
    return [build(1, out.length, out)];
  }
  if (nargout <= 1) return [build(1, 2, Float64Array.of(r, c))];
  const outs = [r, c];
  while (outs.length < nargout) outs.push(1);
  return outs;
}

function linspace(args) {
  const a = toRealScalar(args[0], 'a');
  const b = toRealScalar(args[1], 'b');
  let n = args.length > 2 ? toRealScalar(args[2], 'n') : 100;
  if (Number.isNaN(n)) return bad('linspace', 'n não pode ser NaN.');
  n = Math.floor(n);
  if (n < 1) return [makeMatrix(1, 0)];
  const m = makeMatrix(1, n); // verifica o limite de tamanho antes de calcular
  if (Number.isFinite(a) && Number.isFinite(b)) {
    m.re.set(coreLinspace(a, b, n));
  } else if (n === 1) {
    m.re[0] = b;
  } else {
    for (let i = 1; i < n - 1; i++) m.re[i] = a + (b - a) * i / (n - 1);
    m.re[0] = a;
    m.re[n - 1] = b;
  }
  return [canon(m)];
}

function repmat(args) {
  const A = args[0];
  const [m, n] = parseDims(args.slice(1), 'repmat');
  if (typeof A === 'string') {
    if (A.length === 0 || m === 0 || n === 0) return [''];
    if (m > 1) fail('charRows');
    if (A.length * n > limits.maxElements) fail('matrixTooLarge', { n: A.length * n, mb: Math.round((A.length * n * 8) / 1e6), limit: limits.maxElements });
    return [A.repeat(n)];
  }
  const M = numeric(A, 'repmat');
  const rows = M.rows * m;
  const cols = M.cols * n;
  const out = makeMatrix(rows, cols, null, M.im ? true : null, M.logical);
  for (let jb = 0; jb < n; jb++) {
    for (let j = 0; j < M.cols; j++) {
      const src = j * M.rows;
      for (let ib = 0; ib < m; ib++) {
        const dst = (jb * M.cols + j) * rows + ib * M.rows;
        for (let i = 0; i < M.rows; i++) {
          out.re[dst + i] = M.re[src + i];
          if (M.im) out.im[dst + i] = M.im[src + i];
        }
      }
    }
  }
  return [canon(out)];
}

// ---- funções elementares -----------------------------------------------------------------------

const SPECS = {
  abs: { real: Math.abs, cplxReal: Math.hypot },
  sqrt: {
    real: (x, idx) => (x < 0 ? domain('Raiz quadrada de número negativo', 'complexsqrt(x)')(x, idx) : Math.sqrt(x)),
    cplx: csqrt,
  },
  complexsqrt: { forceComplex: true, cplx: csqrt },
  exp: { real: Math.exp, cplx: cexp },
  log: {
    real: (x, idx) => (x < 0 ? domain('Logaritmo de número negativo', 'complexlog(x)')(x, idx) : Math.log(x)),
    cplx: clog,
  },
  complexlog: { forceComplex: true, cplx: clog },
  sin: { real: Math.sin, cplx: csin },
  cos: { real: Math.cos, cplx: ccos },
  real: { real: (x) => x, cplxReal: (a) => a },
  imag: { real: () => 0, cplxReal: (a, b) => b },
  conj: { real: (x) => x, cplx: (a, b, out) => { out.re = a; out.im = -b; } },
  angle: { real: (x) => (x < 0 ? Math.PI : Number.isNaN(x) ? NaN : 0), cplxReal: (a, b) => Math.atan2(b, a) },
  round: { real: roundHalfAway, cplx: (a, b, out) => { out.re = roundHalfAway(a); out.im = roundHalfAway(b); } },
};

const elementary = (name) => (args) => [unary(name, args[0], SPECS[name])];

/** Resto com o sinal do divisor, como o mod do Octave (liboctave). */
function modScalar(x, y) {
  if (y === 0) return x;
  const q = x / y;
  let r;
  const nq = Math.floor(q + 0.5);
  if (Math.floor(y + 0.5) !== y && Math.abs((q - nq) / nq) < EPS) {
    r = 0;
  } else {
    r = x - y * Math.floor(q);
  }
  if (x !== y && !Number.isNaN(r)) r = Math.abs(r) * (y < 0 ? -1 : 1);
  return r;
}

function mod(args) {
  const [a, b] = args;
  if (typeof a === 'number' && typeof b === 'number') return [modScalar(a, b)];
  const A = numeric(a, 'mod');
  const B = numeric(b, 'mod');
  if (A.im || B.im) return bad('mod', 'não é definida para argumentos complexos.');
  return [zip(A, B, 'mod', false, (ka, kb, k, out) => { out.re[k] = modScalar(A.re[ka], B.re[kb]); })];
}

// ---- reduções ----------------------------------------------------------------------------------

/** sum, prod e mean por dimensão. */
function fold(kind, args) {
  const fname = kind;
  const M = numeric(args[0], fname);
  const explicit = args.length > 1;
  const dim = explicit ? dimArg(args[1], fname) : defaultDim(M);
  const init = kind === 'prod' ? 1 : kind === 'mean' ? NaN : 0;
  if (!explicit && M.rows === 0 && M.cols === 0) {
    return build(1, 1, Float64Array.of(init), M.im ? new Float64Array(1) : null);
  }
  if (dim > 2) {
    return build(M.rows, M.cols, M.re.slice(), M.im ? M.im.slice() : null);
  }
  const outR = dim === 1 ? 1 : M.rows;
  const outC = dim === 1 ? M.cols : 1;
  const count = dim === 1 ? M.rows : M.cols;
  const slices = dim === 1 ? M.cols : M.rows;
  const re = new Float64Array(outR * outC);
  const im = M.im ? new Float64Array(outR * outC) : null;
  for (let s = 0; s < slices; s++) {
    const offset = dim === 1 ? s * M.rows : s;
    const step = dim === 1 ? 1 : M.rows;
    let ar = kind === 'prod' ? 1 : 0;
    let ai = 0;
    for (let p = 0; p < count; p++) {
      const x = M.re[offset + p * step];
      const y = M.im ? M.im[offset + p * step] : 0;
      if (kind === 'prod') {
        if (M.im) { const t = ar * x - ai * y; ai = ar * y + ai * x; ar = t; } else ar *= x;
      } else { ar += x; ai += y; }
    }
    if (kind === 'mean') { ar /= count; ai /= count; }
    re[s] = ar;
    if (im) im[s] = ai;
  }
  return build(outR, outC, re, im);
}

/** Maior (isMax) ou menor elemento; NaN ignorado; complexos por abs e depois ângulo. */
function extremum(M, dim, isMax, wantIdx) {
  if (dim > 2) {
    const copy = build(M.rows, M.cols, M.re.slice(), M.im ? M.im.slice() : null);
    return [copy, wantIdx ? build(M.rows, M.cols, new Float64Array(M.rows * M.cols).fill(1)) : null];
  }
  const count = dim === 1 ? M.rows : M.cols;
  const slices = dim === 1 ? M.cols : M.rows;
  const outR = dim === 1 ? (count === 0 ? 0 : 1) : M.rows;
  const outC = dim === 1 ? M.cols : (count === 0 ? 0 : 1);
  const n = outR * outC;
  const re = new Float64Array(n);
  const im = M.im ? new Float64Array(n) : null;
  const idx = wantIdx ? new Float64Array(n) : null;
  const better = M.im ? complexBetter(M, isMax) : (x, y) => (isMax ? M.re[x] > M.re[y] : M.re[x] < M.re[y]);
  const isNaNAt = M.im ? (k) => Number.isNaN(M.re[k]) || Number.isNaN(M.im[k]) : (k) => Number.isNaN(M.re[k]);
  if (count > 0) {
    for (let s = 0; s < slices; s++) {
      const offset = dim === 1 ? s * M.rows : s;
      const step = dim === 1 ? 1 : M.rows;
      let best = -1;
      let bestP = 0;
      for (let p = 0; p < count; p++) {
        const k = offset + p * step;
        if (isNaNAt(k)) continue;
        if (best < 0 || better(k, best)) { best = k; bestP = p; }
      }
      if (best < 0) { best = offset; bestP = 0; }
      re[s] = M.re[best];
      if (im) im[s] = M.im[best];
      if (idx) idx[s] = bestP + 1;
    }
  }
  return [build(outR, outC, re, im), idx ? build(outR, outC, idx) : null];
}

function complexBetter(M, isMax) {
  return (x, y) => {
    const ax = Math.hypot(M.re[x], M.im[x]);
    const ay = Math.hypot(M.re[y], M.im[y]);
    if (ax !== ay) return isMax ? ax > ay : ax < ay;
    const gx = Math.atan2(M.im[x], M.re[x]);
    const gy = Math.atan2(M.im[y], M.re[y]);
    return isMax ? gx > gy : gx < gy;
  };
}

function pairwiseExtremum(A, B, fname, isMax) {
  const cplx = !!(A.im || B.im);
  const take = (ka, kb) => { // true se B vence A
    const ar = A.re[ka], ai = A.im ? A.im[ka] : 0;
    const br = B.re[kb], bi = B.im ? B.im[kb] : 0;
    const aN = Number.isNaN(ar) || Number.isNaN(ai);
    const bN = Number.isNaN(br) || Number.isNaN(bi);
    if (aN) return !bN;
    if (bN) return false;
    if (!cplx) return isMax ? br > ar : br < ar;
    const ma = Math.hypot(ar, ai), mb = Math.hypot(br, bi);
    if (ma !== mb) return isMax ? mb > ma : mb < ma;
    const ga = Math.atan2(ai, ar), gb = Math.atan2(bi, br);
    return isMax ? gb > ga : gb < ga;
  };
  return zip(A, B, fname, cplx, (ka, kb, k, out) => {
    const useB = take(ka, kb);
    out.re[k] = useB ? B.re[kb] : A.re[ka];
    if (cplx) out.im[k] = useB ? (B.im ? B.im[kb] : 0) : (A.im ? A.im[ka] : 0);
  });
}

// max/min de dois argumentos reais: matriz×matriz de mesmo tamanho, ou matriz×número (qualquer ordem). Mesma regra de
// escolha de pairwiseExtremum (NaN perde; empate fica com A), sem criar a matriz 1×1 do número nem chamar o kernel por
// elemento. Devolve null nos demais casos (o caminho genérico trata).
function realPairExtremum(a, b, isMax) {
  const am = a !== null && typeof a === 'object' && a.type === 'matrix';
  const bm = b !== null && typeof b === 'object' && b.type === 'matrix';
  if (!am && !bm) return null;
  if (!am && typeof a !== 'number') return null;
  if (!bm && typeof b !== 'number') return null;
  if ((am && (a.im !== null || a.dims !== null)) || (bm && (b.im !== null || b.dims !== null))) return null;
  if (am && bm && (a.rows !== b.rows || a.cols !== b.cols)) return null;
  const M = am ? a : b;
  const n = M.rows * M.cols;
  if (n <= 1) return null;
  const out = makeMatrix(M.rows, M.cols, null);
  const ore = out.re;
  if (am && bm) {
    const x = a.re, y = b.re;
    for (let k = 0; k < n; k++) {
      const ar = x[k], br = y[k];
      const useB = ar !== ar ? br === br : br !== br ? false : (isMax ? br > ar : br < ar);
      ore[k] = useB ? br : ar;
    }
  } else if (am) {
    const x = a.re;
    for (let k = 0; k < n; k++) {
      const ar = x[k];
      const useB = ar !== ar ? b === b : b !== b ? false : (isMax ? b > ar : b < ar);
      ore[k] = useB ? b : ar;
    }
  } else {
    const y = b.re;
    for (let k = 0; k < n; k++) {
      const br = y[k];
      const useB = a !== a ? br === br : br !== br ? false : (isMax ? br > a : br < a);
      ore[k] = useB ? br : a;
    }
  }
  return out;
}

function minmax(isMax) {
  const fname = isMax ? 'max' : 'min';
  return (args, nargout) => {
    if (args.length === 2 && nargout <= 1) {
      const r = realPairExtremum(args[0], args[1], isMax);
      if (r !== null) return [r];
    }
    const A = numeric(args[0], fname);
    if (args.length === 2) {
      if (nargout > 1) fail('tooManyOutputs', { name: fname, max: 1 });
      return [pairwiseExtremum(A, numeric(args[1], fname), fname, isMax)];
    }
    if (args.length === 3 && !isEmptyArg(args[1])) {
      return bad(fname, 'com três argumentos, o segundo deve ser [] (use max(A, [], dim)).');
    }
    const dim = args.length === 3 ? dimArg(args[2], fname) : defaultDim(A);
    const [val, idx] = extremum(A, dim, isMax, nargout > 1);
    return nargout > 1 ? [val, idx] : [val];
  };
}

// ---- tabela ------------------------------------------------------------------------------------

const shapeCtor = (name, doc, example, fn) => entry({
  name, fn: (args, nargout) => fn(args, nargout, name), minIn: 0, maxIn: Infinity, onComplex: 'n/a', doc, example,
});

const ENTRIES = [
  entry({ name: "table", fn: (a, n, hints) => [tableFromArgs(a, hints)], minIn: 0, maxIn: Infinity, retKind: "table", onComplex: "n/a", nameHints: true,
    doc: "Agrupa variáveis de mesma altura. Use table(L,C) ou table(L,C,'VariableNames',{'x','y'}). Consulte T.Properties.VariableNames e filtre com T(T.x>0,:).", example: "T = table([1;2], [3;4])" }),
  entry({ name: "height", fn: a => [sizeOf(a[0])[0]], onComplex: "n/a",
    doc: "Número de linhas.", example: "n = height(table([1;2]))" }),
  entry({ name: "width", fn: a => [sizeOf(a[0])[1]], onComplex: "n/a",
    doc: "Número de variáveis da tabela ou colunas da matriz.", example: "n = width(table([1 2]))" }),
  entry({ name: "istable", fn: a => [isTable(a[0])], retKind: "logical", onComplex: "n/a",
    doc: "Verdadeiro se o valor é uma tabela.", example: "flag = istable(table(1))" }),
  shapeCtor('zeros', 'Matriz de zeros: zeros(n), zeros(m,n) ou zeros([m n]).', 'zeros(2,3)', fill(0)),
  shapeCtor('ones', 'Matriz de uns: ones(n), ones(m,n) ou ones([m n]).', 'ones(2,3)', fill(1)),
  shapeCtor('eye', 'Matriz identidade: eye(n), eye(m,n) ou eye([m n]).', 'eye(3)', (a) => eye(a)),
  entry({
    name: 'size', fn: size, maxIn: 2, maxOut: Infinity, onComplex: 'real', retKind: 'double',
    doc: 'Tamanho: size(A) dá [linhas colunas]; size(A,k) dá uma dimensão; [r,c] = size(A).', example: '[r, c] = size(A)',
  }),
  entry({ name: 'numel', fn: (a) => [numelOf(a[0])], onComplex: 'real', doc: 'Número de elementos.', example: 'numel(zeros(3,4))' }),
  entry({
    name: 'length', fn: (a) => { const [r, c] = sizeOf(a[0]); return [r === 0 || c === 0 ? 0 : Math.max(r, c)]; },
    onComplex: 'real', doc: 'Maior dimensão (0 se vazio).', example: 'length([1 2 3])',
  }),
  entry({
    name: 'isempty', fn: (a) => [numelOf(a[0]) === 0], onComplex: 'real', retKind: 'logical',
    doc: 'Verdadeiro se o valor não tem elementos.', example: 'isempty([])',
  }),
  entry({
    name: 'linspace', fn: linspace, minIn: 2, maxIn: 3, onComplex: 'error',
    doc: 'n pontos igualmente espaçados de a até b (n = 100 por padrão).', example: 'linspace(0, 1, 5)',
  }),
  entry({
    name: 'repmat', fn: repmat, minIn: 2, maxIn: Infinity, retKind: 'sameAsInput',
    doc: 'Repete a matriz: repmat(A, m, n) ou repmat(A, [m n]).', example: 'repmat([1 2], 2, 3)',
  }),
  entry({ name: 'abs', fn: elementary('abs'), onComplex: 'real', doc: 'Valor absoluto (módulo, se complexo). Sempre real.', example: 'abs(3+4i)' }),
  entry({
    name: 'sqrt', fn: elementary('sqrt'), aliases: ['realsqrt'], retClass: 'realToReal',
    doc: 'Raiz quadrada. Real negativo é erro (use complexsqrt); complexo dá complexo.', example: 'sqrt(16)',
  }),
  entry({
    name: 'complexsqrt', fn: elementary('complexsqrt'), retClass: 'complexVariant', onComplex: 'complex',
    doc: 'Raiz quadrada com resultado sempre complexo.', example: 'complexsqrt(-4)',
  }),
  // exp(-T*s) com s = tf('s') é o atraso puro (sys.js expSys); os demais argumentos seguem a exponencial elemento a elemento.
  entry({ name: 'exp', fn: (a) => (isSys(a[0]) ? [expSys(a[0])] : elementary('exp')(a)), doc: 'Exponencial elemento a elemento; exp(-T*s), com s = tf(\'s\'), é o atraso puro de T segundos.', example: 'exp(1)' }),
  entry({
    name: 'log', fn: elementary('log'), aliases: ['reallog'], retClass: 'realToReal',
    doc: 'Logaritmo natural. Real negativo é erro (use complexlog); log(0) = -Inf.', example: 'log(10)',
  }),
  entry({
    name: 'complexlog', fn: elementary('complexlog'), retClass: 'complexVariant', onComplex: 'complex',
    doc: 'Logaritmo natural com resultado sempre complexo.', example: 'complexlog(-1)',
  }),
  entry({
    name: 'power', fn: (a) => [opPower(a[0], a[1])], aliases: ['realpow'], minIn: 2, maxIn: 2, retClass: 'realToReal',
    doc: 'Potência elemento a elemento (a.^b). Base negativa com expoente não inteiro é erro (use complexpower).', example: 'power(2, 10)',
  }),
  entry({
    name: 'complexpower', fn: (a) => [opComplexPower(a[0], a[1])], aliases: ['complexpow'], minIn: 2, maxIn: 2,
    retClass: 'complexVariant', onComplex: 'complex',
    doc: 'Potência elemento a elemento com resultado sempre complexo.', example: 'complexpower(-8, 1/3)',
  }),
  entry({ name: 'sin', fn: elementary('sin'), doc: 'Seno (radianos).', example: 'sin(pi/2)' }),
  entry({ name: 'cos', fn: elementary('cos'), doc: 'Cosseno (radianos).', example: 'cos(0)' }),
  entry({ name: 'real', fn: elementary('real'), onComplex: 'real', doc: 'Parte real.', example: 'real(3+4i)' }),
  entry({ name: 'imag', fn: elementary('imag'), onComplex: 'real', doc: 'Parte imaginária.', example: 'imag(3+4i)' }),
  entry({ name: 'conj', fn: elementary('conj'), doc: 'Complexo conjugado.', example: 'conj(3+4i)' }),
  entry({ name: 'angle', fn: elementary('angle'), onComplex: 'real', doc: 'Argumento em radianos, em (-π, π].', example: 'angle(-1)' }),
  entry({ name: 'round', fn: elementary('round'), doc: 'Arredonda para o inteiro mais próximo; metades se afastam de zero.', example: 'round(-2.5)' }),
  entry({
    name: 'mod', fn: mod, minIn: 2, maxIn: 2, onComplex: 'error',
    doc: 'Resto da divisão com o sinal do divisor; mod(x, 0) = x.', example: 'mod(-1, 3)',
  }),
  entry({
    name: 'sum', fn: (a) => [fold('sum', a)], maxIn: 2, minIn: 1,
    doc: 'Soma por coluna (ou ao longo de dim).', example: 'sum([1 2; 3 4], 2)',
  }),
  entry({
    name: 'prod', fn: (a) => [fold('prod', a)], maxIn: 2,
    doc: 'Produto por coluna (ou ao longo de dim).', example: 'prod([1 2 3 4])',
  }),
  entry({
    name: 'mean', fn: (a) => [fold('mean', a)], maxIn: 2,
    doc: 'Média por coluna (ou ao longo de dim); mean([]) = NaN.', example: 'mean([1 2; 3 4])',
  }),
  entry({
    name: 'max', fn: minmax(true), maxIn: 3, maxOut: 2,
    doc: 'Máximo: max(A), [m,i] = max(A), max(A,[],dim) e max(A,B) com broadcasting. NaN é ignorado.', example: '[m, i] = max([3 9 2])',
  }),
  entry({
    name: 'min', fn: minmax(false), maxIn: 3, maxOut: 2,
    doc: 'Mínimo: min(A), [m,i] = min(A), min(A,[],dim) e min(A,B) com broadcasting. NaN é ignorado.', example: '[m, i] = min([3 9 2])',
  }),
];

const ALL_ENTRIES = [...ENTRIES, ...ELEMENTARY, ...ARRAYS, ...PREDICATES_ENV, ...TEXT, ...LINALG, ...SIGNAL, ...STATS, ...SPECIAL, ...CONTROL, ...SESSION, ...HANDLES, ...GRAPHICS, ...GRAPHICS_MORE, ...GRAPHICS_3D, ...FILEIO, ...ANALYSIS, ...DSP, ...STRUCTS, ...CELLS, ...TABLES, ...TABLE_OPS, ...TABLE_GROUP, ...TIMETABLES, ...EVLM];

export const registry = new Map();
for (const e of ALL_ENTRIES) {
  for (const n of [e.name, ...e.aliases]) {
    if (registry.has(n)) throw new Error(`Function Registry: nome repetido '${n}'`);
    registry.set(n, e);
  }
}

export const names = () => ALL_ENTRIES.map((e) => e.name);

export function lookup(name) {
  return registry.get(name) || null;
}

/** Chama uma função do registro validando a aridade. Devolve array com max(1, nargout) saídas. */
export function callFunction(name, args, nargout = 1, hints) {
  const e = lookup(name);
  if (!e) return fail('undefinedFunction', { name });
  if (args.length < e.minIn) fail('tooFewInputs', { name: e.name, min: e.minIn });
  if (args.length > e.maxIn) fail('tooManyInputs', { name: e.name, max: e.maxIn });
  const want = Math.max(1, nargout);
  // Entradas com maxOut 0 (disp, clc...) aceitam nargout ≤ 1 (o chamador sempre passa ≥ 1) e devolvem [];
  // pedir um valor delas (x = disp(1)) é erro `noOutput` do executor.
  if (want > Math.max(1, e.maxOut)) fail('tooManyOutputs', { name: e.name, max: e.maxOut });
  const res = e.nameHints ? e.fn(args, want, hints) : e.fn(args, want);
  if (e.maxOut === 0) return [];
  const outs = Array.isArray(res) ? res : [res];
  return outs.slice(0, want);
}
