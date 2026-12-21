// Valores do runtime do EEVL Scripts (fase 2). Módulo ESM puro, sem DOM e sem dependências.
// Referência: docs/SCRIPT-STUDIO.md seções 6.1 e 7; docs/SCRIPT-RUNTIME.md.
//
// Formas canônicas (todo resultado do runtime está numa delas):
//  - number   double real escalar (o caminho rápido do modo rápido depende disso);
//  - boolean  lógico escalar;
//  - string   texto (char), vetor linha; '' é 0×0, como no MATLAB;
//  - Matrix   {type:'matrix', rows, cols, dims, re, im, logical}, column-major.
//             `dims` vale sempre null na v1 (2-D; reservado para N-D, seção 7).
//             `im` é null para real. Lógicas nunca são complexas.
// Invariantes: uma matriz 1×1 real não lógica vira number; uma 1×1 lógica vira boolean; complexo
// 1×1 continua Matrix (não há escalar complexo nativo no JS). Complexo nunca volta a real sozinho.

import { fail } from './errors.js';

/** Limites padrão (seção 4, questão 6). Ajustáveis por setLimits. */
export const limits = { maxElements: 1e7 };

export function setLimits(opts = {}) {
  if (opts.maxElements !== undefined) {
    if (!(Number.isInteger(opts.maxElements) && opts.maxElements > 0)) throw new RangeError('maxElements deve ser inteiro > 0');
    limits.maxElements = opts.maxElements;
  }
  return { ...limits };
}

function checkSize(rows, cols) {
  const n = rows * cols;
  if (n > limits.maxElements) {
    fail('matrixTooLarge', { n, mb: Math.round((n * 8) / 1e6), limit: limits.maxElements });
  }
  return n;
}

/*
 * Alocação de vetores reais pequenos. No V8, um Float64Array com mais de 64 bytes (9 ou mais elementos) guarda os dados
 * fora do heap e custa ~1 µs para criar, contra ~0,04 µs até 8 elementos; em laços com matrizes pequenas (por exemplo
 * 12×1) isso dominava o tempo. Vetores de 9 a SMALL_MAX elementos são vistas de um bloco compartilhado de SLAB_LEN
 * elementos, sempre novos e zerados (o bloco só avança; nada é reaproveitado), com o mesmo comportamento de um
 * Float64Array próprio para leitura, escrita, slice, set e postMessage. Diferença: `.buffer` é o bloco inteiro;
 * use `.byteLength`, nunca `.buffer.byteLength`, e não transfira (`postMessage(..., [buffer])`) estes vetores.
 * Um vetor vivo mantém o bloco (16 KB) na memória.
 */
const SMALL_MAX = 256, SLAB_LEN = 2048;
let slab = null, slabUsed = SLAB_LEN;
/** Float64Array zerado de n elementos (n inteiro ≥ 0, já verificado pelo chamador). */
export function newReal(n) {
  if (n <= 8 || n > SMALL_MAX) return new Float64Array(n);
  if (slabUsed + n > SLAB_LEN) { slab = new ArrayBuffer(SLAB_LEN * 8); slabUsed = 0; }
  const a = new Float64Array(slab, slabUsed * 8, n);
  slabUsed += n;
  return a;
}

/** Cria uma matriz (sem normalizar). `re`/`im` podem ser omitidos (zeros). */
export function makeMatrix(rows, cols, re, im = null, logical = false) {
  const n = checkSize(rows, cols);
  return {
    type: 'matrix',
    rows,
    cols,
    dims: null,
    re: re || newReal(n),
    im: im === true ? newReal(n) : im || null, // true: aloca zerada depois de checar o limite
    logical: !!logical,
    owner: null, // posse exclusiva (escrita sem cópia, rt.subsasgnOwned); null = pode estar compartilhada
  };
}

export const isMatrix = (v) => v !== null && typeof v === 'object' && v.type === 'matrix';

/** Normaliza 1×1 para number/boolean (complexo 1×1 continua Matrix). */
export function canon(m) {
  if (!isMatrix(m)) return m;
  if (m.rows === 1 && m.cols === 1 && m.im === null) return m.logical ? m.re[0] !== 0 : m.re[0];
  return m;
}

/** Complexo escalar canônico. */
export function complexScalar(re, im) {
  return makeMatrix(1, 1, Float64Array.of(re), Float64Array.of(im));
}

// ---- classificação ---------------------------------------------------------------------------

export function classOf(v) {
  if (typeof v === 'number' || isMatrix(v) && !v.logical) return 'double';
  if (typeof v === 'boolean' || isMatrix(v) && v.logical) return 'logical';
  if (typeof v === 'string') return 'char';
  if (v && v.type === 'sys') return 'sys';
  if (v && v.type === 'function') return 'function';
  if (v && v.type === 'struct') return 'struct';
  if (v?.type === 'cell') return 'cell';
  if (v && v.type === 'table') return 'table';
  return 'unknown';
}

export const isComplex = (v) => isMatrix(v) && v.im !== null;
export const isNumericLike = (v) => typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string' || isMatrix(v);

/** [linhas, colunas]. '' é 0×0, como no MATLAB. */
export function sizeOf(v) {
  if (typeof v === 'number' || typeof v === 'boolean') return [1, 1];
  if (typeof v === 'string') return v.length === 0 ? [0, 0] : [1, v.length];
  if (isMatrix(v)) return [v.rows, v.cols];
  if (v && v.type === 'sys' && Number.isInteger(v.nout) && Number.isInteger(v.nin)) return [v.nout, v.nin]; // como size(G) do MATLAB
  if (v && v.type === 'struct') return [v.rows, v.cols]; // array de estruturas (struct.js)
  if (v?.type === 'cell' || v?.type === 'table') return [v.rows, v.cols];
  return [1, 1];
}

export const numelOf = (v) => { const [r, c] = sizeOf(v); return r * c; };

/** Descrição curta para mensagens: "double real", "double complexo", "lógico", "texto". */
export function describe(v) {
  const c = classOf(v);
  if (c === 'double') return isComplex(v) ? 'um valor complexo' : 'um valor real';
  if (c === 'logical') return 'um valor lógico';
  if (c === 'char') return 'um texto';
  if (c === 'sys') return 'um sistema';
  if (c === 'function') return 'uma função';
  if (c === 'struct') return 'uma estrutura';
  if (c === 'cell') return 'uma célula';
  if (c === 'table') return 'uma tabela';
  return 'um valor desconhecido';
}

// ---- conversões ------------------------------------------------------------------------------

/**
 * Converte qualquer valor numérico-like em Matrix (sem normalizar), para as rotinas genéricas.
 * Texto vira os códigos de caractere (double), como na aritmética do MATLAB ('a' + 1 = 98).
 */
export function toMatrix(v) {
  if (isMatrix(v)) return v;
  if (typeof v === 'number') return makeMatrix(1, 1, Float64Array.of(v));
  if (typeof v === 'boolean') return makeMatrix(1, 1, Float64Array.of(v ? 1 : 0), null, true);
  if (typeof v === 'string') {
    const re = newReal(v.length);
    for (let i = 0; i < v.length; i++) re[i] = v.charCodeAt(i);
    return makeMatrix(v.length === 0 ? 0 : 1, v.length, re);
  }
  return fail('typeError', { op: 'conversão numérica', type: describe(v) });
}

/** Escalar real (number) a partir de number, boolean ou matriz 1×1 real; senão erro. */
export function toRealScalar(v, what = 'argumento') {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (isMatrix(v) && v.rows * v.cols === 1 && v.im === null) return v.re[0];
  return fail('scalarRequired', { what });
}

/** Matriz real a partir de linhas (array de arrays), para testes e adaptadores. Normaliza. */
export function fromRows(rows, imRows = null) {
  const r = rows.length;
  const c = r ? rows[0].length : 0;
  const m = makeMatrix(r, c, null, imRows ? true : null);
  for (let i = 0; i < r; i++) {
    if (rows[i].length !== c) throw new RangeError('fromRows: linhas de tamanhos diferentes');
    for (let j = 0; j < c; j++) {
      m.re[j * r + i] = rows[i][j];
      if (imRows) m.im[j * r + i] = imRows[i][j];
    }
  }
  return canon(m);
}

/** Linhas (base 0) da parte real; com `{im:true}` devolve {re, im}. */
export function toRows(v, opts = {}) {
  const m = toMatrix(v);
  const re = [];
  const im = [];
  for (let i = 0; i < m.rows; i++) {
    re.push([]);
    im.push([]);
    for (let j = 0; j < m.cols; j++) {
      re[i].push(m.re[j * m.rows + i]);
      im[i].push(m.im ? m.im[j * m.rows + i] : 0);
    }
  }
  return opts.im ? { re, im } : re;
}

/** Vetor linha real a partir de array JS. */
export function rowVector(arr) {
  return canon(makeMatrix(1, arr.length, Float64Array.from(arr)));
}

/** Vetor coluna real a partir de array JS. */
export function colVector(arr) {
  return canon(makeMatrix(arr.length, 1, Float64Array.from(arr)));
}

/** Matriz vazia 0×0 (double). */
export const empty = () => makeMatrix(0, 0);

/** Cópia profunda (semântica de valor: o runtime nunca altera argumentos). */
export function copyValue(v) {
  if (!isMatrix(v)) return v;
  return makeMatrix(v.rows, v.cols, v.re.slice(), v.im ? v.im.slice() : null, v.logical);
}

/** Valor lógico de uma condição (if/while): todos os elementos não nulos e não vazio, como no MATLAB. */
export function truthy(v) {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') {
    if (Number.isNaN(v)) fail('logicalNaN');
    return v !== 0;
  }
  const m = toMatrix(v);
  const n = m.rows * m.cols;
  if (n === 0) return false;
  for (let k = 0; k < n; k++) {
    if (Number.isNaN(m.re[k]) || (m.im && Number.isNaN(m.im[k]))) fail('logicalNaN');
    if (m.re[k] === 0 && (!m.im || m.im[k] === 0)) return false;
  }
  return true;
}

/** Marcador do ':' sozinho num índice (A(:), A(:,j)). O tradutor emite rt.COLON. */
export const COLON = Object.freeze({ type: 'colon' });
