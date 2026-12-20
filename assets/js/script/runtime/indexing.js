// Indexação, atribuição indexada, intervalos e concatenação do runtime do EEVL Scripts (fase 2).
// Módulo ESM puro, sem DOM e sem dependências. Referência: docs/SCRIPT-STUDIO.md seções 6.1, 7 e 8.
//
// Comportamento verificado com o Octave 8.4 (formas do resultado, crescimento, remoção, classes).
// Divergências deliberadas do Octave:
//  - Mais de 2 subscritos é erro (`tooManyDims`), conforme a seção 7 (N-D fica para depois).
//  - Remoção linear numa matriz (A(idx) = []) devolve vetor LINHA, como o MATLAB; o Octave devolve coluna
//    quando o índice é um vetor com mais de um elemento.
//  - Remoção com dois subscritos aceita "faixa completa" (índices que cobrem toda a dimensão), como o
//    MATLAB; o Octave só aceita o ':' literal.
//  - Um índice lógico maior que o arranjo, com `true` além do fim, é `indexOutOfBounds` na leitura e
//    cresce o arranjo na atribuição (como o MATLAB e o Octave); `logicalIndexTooLong` não é usado.
//  - Argumentos de a:b:c complexos ou não escalares são erro (`scalarRequired`); o Octave ignora a parte
//    imaginária / usa o primeiro elemento. NaN é `rangeStep`; contagem infinita ou acima do limite é
//    `rangeTooLong`.
//  - Atribuir texto a um arranjo lógico é `typeError`, como no Octave. Quando A não existe (undefined) a
//    classe do resultado é a do valor atribuído (x(3) = true cria um lógico), como no Octave; quando A é
//    `[]` (double 0×0) o resultado continua double.
//  - Matrizes de texto com mais de uma linha estão fora da v1 (`charRows`), inclusive quando uma
//    atribuição indexada as criaria.
//  - Em concatenações, só 0×0 é ignorado; outros vazios (0×3, 1×0) participam da checagem de dimensões.
//    O Octave ignora 1×0 em vertcat.
//  - Em A(i,j) = V com dimensão de tamanho 0 indexada por ':', o tamanho do ':' vem de V (A = []; A(:,1) = [1 2 3]
//    produz 3×1), como no Octave. `assignCountMismatch` recebe contagens (indexação linear) ou textos
//    'l×c' (dois subscritos).
//
// Todos os resultados passam por canon(); os argumentos nunca são alterados (semântica de valor).

import { fail } from './errors.js';
import {
  makeMatrix, canon, isMatrix, toMatrix, COLON, sizeOf, limits, describe,
  newReal,
} from './value.js';
import { isStruct, makeStruct, blankElement, sameFields, alignElems, checkStructSize } from './struct.js';
import { isTable, selectTable, concatTables, tableVariables } from './table.js';
import { isCell, cellConcat } from './cell-core.js';
import { cellSubsref, cellSubsasgn } from './cell.js';

// ---- utilidades internas ---------------------------------------------------------------------

/** Visão uniforme {rows, cols, re, im, cls} de um valor; cls é 'double', 'logical' ou 'char'. */
function view(v, op = 'indexação') {
  if (typeof v === 'string') {
    const m = toMatrix(v);
    return { rows: m.rows, cols: m.cols, re: m.re, im: null, cls: 'char' };
  }
  if (typeof v === 'number' || typeof v === 'boolean' || isMatrix(v)) {
    const m = toMatrix(v);
    return { rows: m.rows, cols: m.cols, re: m.re, im: m.im, cls: m.logical ? 'logical' : 'double' };
  }
  return fail('typeError', { op, type: describe(v) });
}

const emptyView = () => ({ rows: 0, cols: 0, re: new Float64Array(0), im: null, cls: 'double' });

/** Aloca (checando maxElements antes) uma matriz zerada rows×cols, com parte imaginária opcional. */
function alloc(rows, cols, complex) {
  const m = makeMatrix(rows, cols);
  if (complex) m.im = newReal(rows * cols);
  return m;
}

function charString(re) {
  let s = '';
  for (let i = 0; i < re.length; i += 8192) {
    s += String.fromCharCode(...Array.from(re.subarray(i, i + 8192), (x) => (x >= 0 ? x : 0)));
  }
  return s;
}

/** Valor canônico a partir de buffers (o texto vira string; mais de uma linha de texto é erro). */
function build(rows, cols, re, im, cls) {
  if (cls === 'char') {
    if (rows * cols === 0) return '';
    if (rows !== 1) fail('charRows');
    return charString(re);
  }
  return canon(makeMatrix(rows, cols, re, im, cls === 'logical'));
}

/** Código de `end` usado no k-ésimo de n índices (1-base). */
export function endValue(A, k, n) {
  const [r, c] = sizeOf(A);
  if (n === 1) return r * c;
  if (k === 1) return r;
  if (k === 2) return c;
  return 1;
}

// ---- resolução de índices ---------------------------------------------------------------------

const fmtBad = (v) => (typeof v === 'number' ? v : String(v));

/**
 * Resolve um índice para posições 0-base.
 * Devolve {list, k, rows, cols (forma do índice), colon, max}. `grow` permite posições além de `extent`.
 */
function resolveIndex(ix, extent, dim, grow) {
  if (ix === COLON) {
    const list = newReal(extent);
    for (let i = 0; i < extent; i++) list[i] = i;
    return { list, k: extent, rows: extent, cols: 1, colon: true, max: extent - 1 };
  }
  if (typeof ix === 'string') fail('badIndex', { value: `'${ix}'` });
  if (!(typeof ix === 'number' || typeof ix === 'boolean' || isMatrix(ix))) fail('badIndex', { value: describe(ix) });
  const m = toMatrix(ix);
  if (m.im) fail('badIndex', { value: 'complexo' });
  const n = m.rows * m.cols;
  let list;
  let rows;
  let cols;
  let max = -1;
  if (m.logical) {
    let k = 0;
    for (let i = 0; i < n; i++) if (m.re[i] !== 0) k++;
    list = newReal(k);
    k = 0;
    for (let i = 0; i < n; i++) if (m.re[i] !== 0) list[k++] = i;
    if (k) max = list[k - 1];
    if (n === 1) { rows = k; cols = k; } else if (m.rows === 1) { rows = 1; cols = k; } else { rows = k; cols = 1; }
    if (!grow && max >= extent) fail('indexOutOfBounds', { index: max + 1, dim, size: extent });
  } else {
    list = newReal(n);
    for (let i = 0; i < n; i++) {
      const v = m.re[i];
      if (!(Number.isInteger(v) && v >= 1)) fail('badIndex', { value: fmtBad(v) });
      if (!grow && v > extent) fail('indexOutOfBounds', { index: v, dim, size: extent });
      list[i] = v - 1;
      if (v - 1 > max) max = v - 1;
    }
    rows = m.rows;
    cols = m.cols;
  }
  return { list, k: list.length, rows, cols, colon: false, max };
}

/** Forma do resultado de A(idx) com um só índice (regras do Octave). */
function linearShape(aRows, aCols, idx) {
  if (idx.colon) return [idx.k, 1];
  const aVec = (aRows === 1) !== (aCols === 1);
  const iVec = idx.rows === 1 || idx.cols === 1;
  if (aVec && iVec) return aRows === 1 ? [1, idx.k] : [idx.k, 1];
  return [idx.rows, idx.cols];
}

// ---- subsref ------------------------------------------------------------------------------------

/** A(subs...): `subs` é um array com 0, 1 ou 2 índices (number, boolean, Matrix, COLON). */
export function subsref(A, subs) {
  if (isStruct(A)) return structSubsref(A, subs);
  if (isCell(A)) return cellSubsref(A, subs);
  if (isTable(A)) {
    if (subs.length !== 2) return fail('tableIndex');
    const rows = resolveIndex(subs[0], A.rows, 1, false);
    // variáveis por número, máscara, ':' ou nome ('L', {'L','C'})
    const cols = tableVariables(A, subs[1]) ?? resolveIndex(subs[1], A.cols, 2, false).list;
    return selectTable(A, rows.list, cols);
  }
  const a = view(A, '()');
  if (subs.length === 0) return A;
  if (subs.length > 2) fail('tooManyDims');
  const { rows, cols } = a;
  const complex = !!a.im;
  if (subs.length === 1) {
    const idx = resolveIndex(subs[0], rows * cols, 0, false);
    const [or, oc] = linearShape(rows, cols, idx);
    const out = makeMatrix(or, oc);
    const k = idx.k;
    for (let t = 0; t < k; t++) out.re[t] = a.re[idx.list[t]];
    if (complex) {
      out.im = newReal(k);
      for (let t = 0; t < k; t++) out.im[t] = a.im[idx.list[t]];
    }
    return build(or, oc, out.re, out.im, a.cls);
  }
  const I = resolveIndex(subs[0], rows, 1, false);
  const J = resolveIndex(subs[1], cols, 2, false);
  const out = alloc(I.k, J.k, complex);
  for (let j = 0; j < J.k; j++) {
    const base = J.list[j] * rows;
    for (let i = 0; i < I.k; i++) {
      const src = base + I.list[i];
      const dst = j * I.k + i;
      out.re[dst] = a.re[src];
      if (complex) out.im[dst] = a.im[src];
    }
  }
  return build(I.k, J.k, out.re, out.im, a.cls);
}

// ---- subsasgn -----------------------------------------------------------------------------------

/** Classe do resultado de A(idx) = V (a === null: A não existia). */
function resultClass(a, v) {
  if (!a) return v.im ? 'double' : v.cls;
  if (a.cls === 'char') return v.im ? 'double' : 'char';
  if (a.cls === 'logical') {
    if (v.im) return 'double';
    if (v.cls === 'char') fail('typeError', { op: 'atribuição', type: 'um texto' });
    return 'logical';
  }
  return 'double';
}

/** Valores de V como Float64Array pronto para a classe cls (lógico: não nulo → 1; NaN é erro). */
function valuesFor(v, cls) {
  if (cls !== 'logical' || v.cls === 'logical') return v.re;
  const n = v.rows * v.cols;
  const out = newReal(n);
  for (let i = 0; i < n; i++) {
    if (Number.isNaN(v.re[i])) fail('logicalNaN');
    out[i] = v.re[i] !== 0 ? 1 : 0;
  }
  return out;
}

const isDeleteValue = (V) => isMatrix(V) && V.rows === 0 && V.cols === 0 && !V.logical;

/** Dimensões não unitárias, em ordem. */
const nonSingleton = (r, c) => [r, c].filter((d) => d !== 1);

/**
 * A(subs...) = V, devolvendo o novo valor (A nunca é alterado). A pode ser undefined (variável nova).
 * V igual a [] (double 0×0, não texto) remove elementos.
 */
export function subsasgn(A, subs, V) {
  if (subs.length === 0) fail('badArgument', { name: 'atribuição', detail: 'índice ausente.' });
  if (subs.length > 2) fail('tooManyDims');
  if (isStruct(A) || (isStruct(V) && (A === undefined || (isMatrix(A) && A.rows === 0 && A.cols === 0)))) return structSubsasgn(A, subs, V);
  if (isCell(A) || (isCell(V) && (A === undefined || (isMatrix(A) && A.rows === 0 && A.cols === 0)))) return cellSubsasgn(A, subs, V);
  if (isTable(A)) fail('tableIndexAssign');
  const a = A === undefined ? null : view(A, '()');
  const v = view(V, 'atribuição');
  const src = a || emptyView();
  if (isDeleteValue(V)) return deleteElements(A, src, subs);

  const cls = resultClass(a, v);
  const complex = !!(src.im || v.im);
  const vre = valuesFor(v, cls);
  const vim = v.im;
  const nV = v.rows * v.cols;
  const vScalar = nV === 1;
  const { rows, cols } = src;
  const N = rows * cols;

  let outR = rows;
  let outC = cols;
  let writes; // [posição de destino][...] preenchido abaixo
  let dstList;
  let srcOf;

  if (subs.length === 1) {
    const idx = resolveIndex(subs[0], N, 0, true);
    if (!vScalar && nV !== idx.k) fail('assignCountMismatch', { left: idx.k, right: nV });
    const need = idx.k ? idx.max + 1 : 0;
    if (need > N) {
      if (N === 0) { outR = 1; outC = need; } else if (rows === 1) { outR = 1; outC = need; } else if (cols === 1) { outR = need; outC = 1; } else fail('linearGrowthMatrix');
    }
    dstList = idx.list;
    srcOf = (t) => t;
    writes = idx.k;
  } else {
    const ci = subs[0] === COLON;
    const cj = subs[1] === COLON;
    const I = ci ? null : resolveIndex(subs[0], rows, 1, true);
    const J = cj ? null : resolveIndex(subs[1], cols, 2, true);
    let L1 = ci ? (rows > 0 ? rows : null) : I.k;
    let L2 = cj ? (cols > 0 ? cols : null) : J.k;
    if (L1 === null && L2 === null) { L1 = vScalar ? 1 : v.rows; L2 = vScalar ? 1 : v.cols; } else if (L1 === null) L1 = vScalar ? 1 : (L2 > 0 ? Math.floor(nV / L2) : v.rows);
    else if (L2 === null) L2 = vScalar ? 1 : (L1 > 0 ? Math.floor(nV / L1) : v.cols);
    if (!vScalar) {
      const lhs = nonSingleton(L1, L2);
      const rhs = nonSingleton(v.rows, v.cols);
      if (lhs.length !== rhs.length || lhs.some((d, i) => d !== rhs[i])) {
        fail('assignCountMismatch', { left: `${L1}×${L2}`, right: `${v.rows}×${v.cols}` });
      }
    }
    const iList = I ? I.list : Float64Array.from({ length: L1 }, (_, i) => i);
    const jList = J ? J.list : Float64Array.from({ length: L2 }, (_, i) => i);
    if (L1 > 0 && L2 > 0) {
      outR = Math.max(rows, (I ? I.max : L1 - 1) + 1);
      outC = Math.max(cols, (J ? J.max : L2 - 1) + 1);
    }
    dstList = newReal(L1 * L2);
    for (let j = 0; j < L2; j++) for (let i = 0; i < L1; i++) dstList[j * L1 + i] = jList[j] * outR + iList[i];
    srcOf = (t) => t;
    writes = L1 * L2;
  }

  const out = alloc(outR, outC, complex);
  if (outR === rows) {
    out.re.set(src.re);
    if (src.im) out.im.set(src.im);
  } else {
    for (let j = 0; j < cols; j++) {
      for (let i = 0; i < rows; i++) {
        out.re[j * outR + i] = src.re[j * rows + i];
        if (src.im) out.im[j * outR + i] = src.im[j * rows + i];
      }
    }
  }
  for (let t = 0; t < writes; t++) {
    const s = vScalar ? 0 : srcOf(t);
    const d = dstList[t];
    out.re[d] = vre[s];
    if (complex) out.im[d] = vim ? vim[s] : 0;
  }
  return build(outR, outC, out.re, out.im, cls);
}

/** A(subs...) = []: remove elementos. */
function deleteElements(A, a, subs) {
  const { rows, cols } = a;
  const same = () => (A === undefined ? makeMatrix(0, 0) : A);
  const keep = (list, extent) => {
    const gone = new Uint8Array(extent);
    for (let t = 0; t < list.length; t++) gone[list[t]] = 1;
    const kept = [];
    for (let i = 0; i < extent; i++) if (!gone[i]) kept.push(i);
    return { kept, removed: extent - kept.length };
  };
  if (subs.length === 1) {
    const N = rows * cols;
    const idx = resolveIndex(subs[0], N, 0, false);
    if (idx.colon) return build(0, 0, new Float64Array(0), a.im ? new Float64Array(0) : null, a.cls === 'char' ? 'char' : a.cls);
    if (idx.k === 0) return same();
    const { kept } = keep(idx.list, N);
    const n = kept.length;
    const column = cols === 1 && rows !== 1;
    const [or, oc] = column ? [n, 1] : [1, n];
    const re = newReal(n);
    const im = a.im ? newReal(n) : null;
    for (let t = 0; t < n; t++) { re[t] = a.re[kept[t]]; if (im) im[t] = a.im[kept[t]]; }
    return build(or, oc, re, im, a.cls);
  }
  const I = resolveIndex(subs[0], rows, 1, false);
  const J = resolveIndex(subs[1], cols, 2, false);
  if (I.k === 0 || J.k === 0) return same();
  const full = (idx, extent) => idx.colon || keep(idx.list, extent).removed === extent;
  const fullI = full(I, rows);
  const fullJ = full(J, cols);
  if (!fullI && !fullJ) fail('deleteShape');
  // Remove colunas quando só I é completo, ou quando ambos são completos e só J é um índice explícito
  // (A(:,1:3) = [] dá 2×0; A(:,:) = [] e A(1:2,:) = [] dão 0×c, como no Octave).
  const delCols = fullI && (!fullJ || (I.colon && !J.colon));
  const kr = delCols ? null : keep(I.list, rows).kept;
  const kc = delCols ? keep(J.list, cols).kept : null;
  const outR = delCols ? rows : kr.length;
  const outC = delCols ? kc.length : cols;
  const out = alloc(outR, outC, !!a.im);
  for (let j = 0; j < outC; j++) {
    const sj = delCols ? kc[j] : j;
    for (let i = 0; i < outR; i++) {
      const si = delCols ? i : kr[i];
      out.re[j * outR + i] = a.re[sj * rows + si];
      if (a.im) out.im[j * outR + i] = a.im[sj * rows + si];
    }
  }
  return build(outR, outC, out.re, out.im, a.cls);
}

// ---- intervalos ---------------------------------------------------------------------------------

const EPS = Number.EPSILON;

/** Piso tolerante (Hagerty FL5), como o xtfloor do Octave. */
function tfloor(x, ct) {
  const q = 1;
  const rmax = q / (2 - ct);
  let t1 = 1 + Math.floor(x);
  t1 = (ct / q) * (t1 < 0 ? -t1 : t1);
  t1 = rmax < t1 ? rmax : t1;
  t1 = ct > t1 ? ct : t1;
  t1 = Math.floor(x + t1);
  return (x <= 0 || (t1 - x) < rmax) ? t1 : t1 - 1;
}

const teq = (u, v, ct = 3 * EPS) => {
  const tu = Math.abs(u);
  const tv = Math.abs(v);
  return Math.abs(u - v) < (tu > tv ? tu : tv) * ct;
};

function rangeArg(v, what) {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (isMatrix(v) && v.rows * v.cols === 1 && v.im === null) return v.re[0];
  return fail('scalarRequired', { what });
}

/** Intervalo a:b (passo 1) ou a:passo:b, vetor linha double; algoritmo do Octave (contagem tolerante). */
/**
 * Descrição de a:b ou a:s:b sem alocar: {n, base, inc, last}. Elemento i (0 ≤ i < n) vale base + i·inc, exceto
 * o último, que vale `last` (nunca passa do fim; com n === 1 vale base). n pode ser Infinity (quem usa decide o
 * limite). Mesmas validações e mensagens de colon; usada também pelo laço for (support.js forRange).
 */
export function rangeSpec(a, b, c) {
  const hasStep = c !== undefined;
  const base = rangeArg(a, 'início do intervalo');
  const inc = hasStep ? rangeArg(b, 'passo do intervalo') : 1;
  const limit = rangeArg(hasStep ? c : b, 'fim do intervalo');
  if (Number.isNaN(base) || Number.isNaN(inc) || Number.isNaN(limit)) fail('rangeStep');
  if (inc === 0 || (limit > base && inc < 0) || (limit < base && inc > 0)) return { n: 0, base, inc, last: base };
  // Passo infinito com início finito no sentido certo: só o início (1:Inf:5 é 1, como no MATLAB/Octave).
  if (!Number.isFinite(inc) && Number.isFinite(base)) return { n: 1, base, inc, last: base };
  const ct = 3 * EPS;
  let n = Math.max(tfloor((limit - base + inc) / inc, ct), 0);
  if (Number.isFinite(n)) {
    if (!teq(base + (n - 1) * inc, limit)) {
      if (teq(base + (n - 2) * inc, limit)) n--;
      else if (teq(base + n * inc, limit)) n++;
    }
  }
  let last = base;
  if (n > 1) {
    // Último elemento nunca passa de `limit` (clamp).
    last = base + (n - 1) * inc;
    if ((inc > 0 && last >= limit) || (inc < 0 && last <= limit)) last = limit;
  }
  return { n, base, inc, last };
}

export function colon(a, b, c) {
  const { n, base, inc, last } = rangeSpec(a, b, c);
  if (n === 1 && !Number.isFinite(inc)) return base;
  if (!Number.isFinite(n) || n > limits.maxElements) fail('rangeTooLong', { n, limit: limits.maxElements });
  const out = makeMatrix(1, n);
  const re = out.re;
  for (let i = 0; i < n; i++) re[i] = base + i * inc;
  if (n > 1) re[n - 1] = last;
  return canon(out);
}

// ---- concatenação -------------------------------------------------------------------------------

function concat(values, dir) {
  if (values.length === 0) return makeMatrix(0, 0);
  if (values.some(isTable)) return concatTables(values, dir);
  if (values.some(isCell)) return cellConcat(values.filter((v) => !(isMatrix(v) && v.rows === 0 && v.cols === 0)), dir);
  if (values.some(isStruct)) return structConcat(values, dir);
  if (values.every((x) => typeof x === 'string')) {
    const total = values.reduce((t, x) => t + x.length, 0);
    if (total > limits.maxElements) fail('matrixTooLarge', { n: total, mb: Math.round((total * 8) / 1e6), limit: limits.maxElements });
    if (dir === 'h') return values.join('');
    const ne = values.filter((x) => x.length > 0);
    if (ne.length === 0) return '';
    if (ne.length === 1) return ne[0];
    const l0 = ne[0].length;
    const bad = ne.find((x) => x.length !== l0);
    if (bad) fail('concatMismatch', { dir, a: l0, b: bad.length });
    return fail('charRows');
  }
  const vs = values.map((x) => view(x, 'concatenação'));
  const anyChar = vs.some((x) => x.cls === 'char');
  const anyDouble = vs.some((x) => x.cls === 'double');
  const cls = anyChar ? 'char' : anyDouble ? 'double' : 'logical';
  const complex = vs.some((x) => x.im);
  // Texto com complexo: o Octave dá erro; descartar a parte imaginária seria resultado silencioso (requisito 6).
  if (anyChar && complex) fail('typeError', { op: 'concatenação de texto', type: 'valores complexos' });
  const parts = vs.filter((x) => !(x.rows === 0 && x.cols === 0));
  if (parts.length === 0) return build(0, 0, new Float64Array(0), complex ? new Float64Array(0) : null, cls); // vazio complexo continua complexo
  const h = dir === 'h';
  const common = h ? parts[0].rows : parts[0].cols;
  for (const p of parts) {
    const d = h ? p.rows : p.cols;
    if (d !== common) fail('concatMismatch', { dir, a: common, b: d });
  }
  let total = 0;
  for (const p of parts) total += h ? p.cols : p.rows;
  const outR = h ? common : total;
  const outC = h ? total : common;
  const out = alloc(outR, outC, complex);
  let off = 0;
  for (const p of parts) {
    if (h) {
      out.re.set(p.re, off * outR);
      if (p.im) out.im.set(p.im, off * outR);
      off += p.cols;
    } else {
      for (let j = 0; j < p.cols; j++) {
        for (let i = 0; i < p.rows; i++) {
          out.re[j * outR + off + i] = p.re[j * p.rows + i];
          if (p.im) out.im[j * outR + off + i] = p.im[j * p.rows + i];
        }
      }
      off += p.rows;
    }
  }
  return build(outR, outC, out.re, out.im, cls);
}

/** [a, b, ...]: concatenação horizontal. */
export function horzcat(...values) { return concat(values, 'h'); }

/** [a; b; ...]: concatenação vertical. */
export function vertcat(...values) { return concat(values, 'v'); }

// ---- arrays de estruturas (struct.js) ----------------------------------------------------------------
// Vetores linha 1×N (ou vazios): s(k), s(1, k), s(i:j), s(end+1) = t, s(k) = [] e [s, t]. Os elementos são os Maps de
// struct.js, nunca alterados: cada operação monta um array novo que reaproveita os Maps que não mudam.

const isEmptyDouble = (v) => isMatrix(v) && v.rows === 0 && v.cols === 0;

/** Posições 0-base de s(subs) num array de estruturas (A undefined: array vazio); `grow` aceita posições novas. */
export function structPositionsOf(A, subs, grow) {
  if (subs.length > 2) fail('tooManyDims');
  return isStruct(A) ? structPositions(A.rows, A.cols, subs, grow) : structPositions(0, 0, subs, grow);
}

/** Posições 0-base (array de números) de s(subs) num array de estruturas com n elementos. */
function structPositions(rows, cols, subs, grow) {
  const n = rows * cols;
  if (rows > 1) fail('structShape');
  if (subs.length === 1) {
    const idx = resolveIndex(subs[0], n, 0, grow);
    return Array.from(idx.list.subarray(0, idx.k));
  }
  const I = resolveIndex(subs[0], 1, 1, false);
  if (I.k !== 1 || I.list[0] !== 0) fail('structShape');
  const J = resolveIndex(subs[1], n, 2, grow);
  return Array.from(J.list.subarray(0, J.k));
}

/** s(subs...): array 1×k com os elementos escolhidos (1×1 para um índice só). */
function structSubsref(s, subs) {
  if (subs.length === 0) return s;
  if (subs.length > 2) fail('tooManyDims');
  const list = structPositions(s.rows, s.cols, subs, false);
  return makeStruct(s.fields, list.map((k) => s.elems[k]), 1, list.length);
}

/** s(subs...) = V: V é uma estrutura (1×1, ou 1×k com k igual ao número de posições) ou [] para remover. */
function structSubsasgn(A, subs, V) {
  const s = isStruct(A) ? A : null;
  const rows = s ? s.rows : 0, cols = s ? s.cols : 0, n = rows * cols;
  if (s && isEmptyDouble(V)) {
    const gone = new Set(structPositions(rows, cols, subs, false));
    const kept = s.elems.filter((_, k) => !gone.has(k));
    return makeStruct(s.fields, kept, 1, kept.length);
  }
  if (!isStruct(V)) fail('structAssignValue', { type: describe(V) });
  // sem elementos, o array recebe os campos de V; com elementos, V precisa dos mesmos campos (em qualquer ordem)
  const fields = s && n > 0 ? s.fields : V.fields;
  if (s && n > 0 && !sameFields(fields, V.fields)) fail('structMismatch', { a: fields.join(', '), b: V.fields.join(', ') });
  const list = structPositions(rows, cols, subs, true);
  const vElems = alignElems(V, fields);
  if (vElems.length !== 1 && vElems.length !== list.length) fail('assignCountMismatch', { left: list.length, right: vElems.length });
  let size = n;
  for (const k of list) if (k + 1 > size) size = k + 1;
  checkStructSize(size); // antes de alocar: s(1e9) = t é erro de tamanho, não um array enorme
  const elems = new Array(size);
  for (let k = 0; k < size; k++) elems[k] = k < n ? s.elems[k] : blankElement(fields);
  list.forEach((k, t) => { elems[k] = vElems.length === 1 ? vElems[0] : vElems[t]; });
  return makeStruct(fields, elems, 1, size);
}

/** [s, t, ...] com estruturas: só concatenação horizontal de arrays com os mesmos campos; [] é ignorado. */
function structConcat(values, dir) {
  const parts = values.filter((x) => !isEmptyDouble(x));
  for (const x of parts) if (!isStruct(x)) fail('typeError', { op: 'concatenação', type: describe(x) });
  const nonEmpty = parts.filter((x) => x.elems.length > 0);
  if (nonEmpty.length === 0) return parts[0];
  if (nonEmpty.length === 1) return nonEmpty[0];
  if (dir === 'v') fail('structShape');
  const fields = nonEmpty[0].fields;
  let total = 0;
  for (const x of nonEmpty) {
    if (!sameFields(fields, x.fields)) fail('structMismatch', { a: fields.join(', '), b: x.fields.join(', ') });
    total += x.elems.length;
  }
  checkStructSize(total); // antes de alocar
  const elems = new Array(total);
  let k = 0;
  for (const x of nonEmpty) for (const m of alignElems(x, fields)) elems[k++] = m; // um a um: sem espalhar milhões de argumentos numa chamada
  return makeStruct(fields, elems, 1, total);
}
