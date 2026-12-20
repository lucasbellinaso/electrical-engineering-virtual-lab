// Function Registry do EEVL Scripts: testes lógicos (is*, isequal, ismember), constantes, números aleatórios e tempo (tic/toc).
// Módulo ESM puro. Formato das entradas e utilitários em fnlib.js; ver o comentário inicial de registry.js.
// (error, warning e assert pertencem ao módulo de texto, fn-text.js.)
//
// Divergências deliberadas em relação ao MATLAB (e ao Octave 8.4, quando citado):
//  1. rand, randn e randi usam um gerador próprio (mulberry32 + Box–Muller, core/random.js), não o
//     Mersenne Twister: com a mesma semente os números NÃO coincidem com os do MATLAB nem do Octave.
//     O estado inicial é a semente 0 (reprodutível, como o MATLAB ao abrir). Os valores são sorteados
//     em ordem column-major. rand/randn/randi só aceitam argumentos de tamanho (sem 'like', classes,
//     'seed'/'state' do Octave nem terceira dimensão ≠ 1).
//  2. rng(semente) exige inteiro real em [0, 2^32−1] e devolve a semente ANTERIOR (como `s = rng(5)`);
//     rng sem argumentos devolve a semente atual como número (o MATLAB devolve uma struct). rng('default')
//     usa a semente 0 e rng('shuffle') uma semente tirada do relógio. Não há segundo argumento (gerador).
//     Como o registro sempre recebe nargout ≥ 1, o executor deve ocultar o resultado de `rng(5)` como instrução.
//  3. tic devolve um id double (microssegundos do relógio performance.now()) e também zera o cronômetro
//     global, mesmo em `t = tic` (o MATLAB só zera o global quando tic não tem saída). toc devolve os
//     segundos decorridos como double; a mensagem "Elapsed time is X seconds." de toc sem saída precisa ser
//     impressa pelo executor (ver io.js writeOutput). toc sem tic anterior é erro `ticNotCalled`.
//  3b. randperm(n[, k]) usa o mesmo gerador (reprodutível por rng); a permutação para uma dada semente NÃO coincide com a do MATLAB.
//  4. Constantes e rand* aceitam só 2 dimensões (zeros-style, via parseDims); não há classes
//     ('single', 'int32', ...). intmax aceita int8, int16, int32 (padrão), uint8, uint16 e uint32 e devolve
//     double (não há tipos inteiros); int64/uint64 não são suportados. eps('single') não é suportado.
//  5. eps(x) é a distância ao próximo double maior em módulo; eps(0) = 2^-1074, eps(Inf/NaN) = NaN.
//     eps de valor complexo é erro. Com mais de um argumento, eps não aceita tamanhos (use eps*ones(m,n)).
//  6. isequal compara só valores (números, texto, lógicos e complexos, qualquer classe); NaN ≠ NaN; valores
//     que não são matrizes (sistemas, funções) são iguais só se forem o mesmo objeto. Comparar texto com
//     número usa os códigos de caractere, como no MATLAB.
//  7. ismember só aceita números, lógicos e texto (sem células, 'rows' nem 'stable'); texto contra texto
//     compara caracteres. loc é o MENOR índice de S (linear, column-major); NaN nunca é membro.
//  8. isreal é falso para qualquer valor guardado como complexo, mesmo com parte imaginária toda zero
//     (o runtime nunca colapsa complexo para real; o MATLAB colapsa o resultado de operações, não o literal).
//  9. isvector é verdadeiro para 1×N e N×1 com N ≥ 0 (como o MATLAB atual: isvector(zeros(1,0)) é 1);
//     '' (0×0) não é vetor. ismatrix é sempre verdadeiro (só existem valores 2-D).
// 10. isnumeric é verdadeiro só para double (não para lógico nem texto); isfloat idem.

import { isStruct, structEqual } from './struct.js';
import { isCell, cellTexts } from './cell-core.js';
import { fail } from './errors.js';
import { makeMatrix, canon, complexScalar, classOf, sizeOf, isMatrix, isNumericLike, toMatrix, toRealScalar } from './value.js';
import { numeric, bad, parseDims, entry } from './fnlib.js';
import { createRandom } from '../../core/random.js';
import { xor as opXor } from './ops.js';

export const ENTRIES = [];
const add = (e) => ENTRIES.push(entry(e));

const logicalMatrix = (rows, cols, re) => canon(makeMatrix(rows, cols, re, null, true));

// ---- predicados de forma e classe ----------------------------------------------------------------

const shapePred = (name, test, doc, example) => add({
  name, fn: (a) => [test(...sizeOf(a[0]))], onComplex: 'real', retKind: 'logical', doc, example,
});
shapePred('isscalar', (r, c) => r === 1 && c === 1, 'Verdadeiro se o valor tem exatamente um elemento (1×1).', 'isscalar(5)');
shapePred('isvector', (r, c) => (r === 1 && c >= 0) || (c === 1 && r >= 0), 'Verdadeiro para vetores linha 1×N ou coluna N×1 (N ≥ 0).', 'isvector([1 2 3])');
shapePred('isrow', (r) => r === 1, 'Verdadeiro para vetor linha (1×N).', 'isrow([1 2 3])');
shapePred('iscolumn', (r, c) => c === 1, 'Verdadeiro para vetor coluna (N×1).', 'iscolumn([1; 2; 3])');
shapePred('ismatrix', () => true, 'Verdadeiro para qualquer valor 2-D (todos os valores desta versão).', 'ismatrix(ones(2,3))');

const classPred = (name, test, doc, example) => add({
  name, fn: (a) => [test(classOf(a[0]))], onComplex: 'real', retKind: 'logical', doc, example,
});
classPred('islogical', (c) => c === 'logical', 'Verdadeiro se o valor é lógico.', 'islogical(true)');
classPred('ischar', (c) => c === 'char', 'Verdadeiro se o valor é texto (char).', "ischar('abc')");
classPred('isnumeric', (c) => c === 'double', 'Verdadeiro se o valor é numérico (double, real ou complexo); lógico e texto não são.', 'isnumeric(3)');
classPred('isfloat', (c) => c === 'double', 'Verdadeiro se o valor é de ponto flutuante (double).', 'isfloat(3)');

add({
  name: 'isreal',
  fn: (a) => {
    const c = classOf(a[0]);
    if (c === 'double') return [!(isMatrix(a[0]) && a[0].im !== null)];
    return [c === 'logical' || c === 'char'];
  },
  onComplex: 'real', retKind: 'logical',
  doc: 'Verdadeiro se o valor não é guardado como complexo (complexo com parte imaginária zero continua complexo).',
  example: 'isreal(3+4i)',
});

// ---- conversões de tipo: logical e complex ---------------------------------------------------------
// logical(x): números e lógicos; texto e complexo são erro (como o MATLAB); NaN é erro (logicalNaN).
// complex(a) e complex(a, b): resultado SEMPRE complexo, mesmo com parte imaginária zero (seção 6.1:
// complex é a forma explícita de pedir complexo); a e b reais, do mesmo tamanho ou um deles escalar.

add({
  name: 'logical',
  fn: (a) => {
    const c = classOf(a[0]);
    if (c === 'logical') return [a[0]];
    if (c !== 'double' || (isMatrix(a[0]) && a[0].im !== null)) bad('logical', 'só converte números reais e lógicos para lógico.');
    const M = toMatrix(a[0]);
    const out = makeMatrix(M.rows, M.cols, null, null, true);
    for (let k = 0; k < M.re.length; k++) {
      if (Number.isNaN(M.re[k])) fail('logicalNaN');
      out.re[k] = M.re[k] !== 0 ? 1 : 0;
    }
    return [canon(out)];
  },
  onComplex: 'error', retKind: 'logical',
  doc: 'Converte números em lógicos: diferente de zero vira verdadeiro. NaN é erro.',
  example: 'logical([2 0 -1])',
});

add({
  name: 'complex',
  fn: (a) => {
    const parts = a.map((v) => {
      if (isMatrix(v) && v.im !== null) bad('complex', 'as partes real e imaginária devem ser reais.');
      return numeric(v, 'complex');
    });
    const A = parts[0];
    const B = parts[1] || makeMatrix(1, 1);
    const scalarA = A.rows * A.cols === 1, scalarB = B.rows * B.cols === 1;
    if (!scalarA && !scalarB && (A.rows !== B.rows || A.cols !== B.cols)) {
      fail('dimMismatch', { op: 'complex', r1: A.rows, c1: A.cols, r2: B.rows, c2: B.cols });
    }
    const R = scalarA && !scalarB ? B : A;
    const out = makeMatrix(R.rows, R.cols, null, true);
    for (let k = 0; k < out.re.length; k++) {
      out.re[k] = A.re[scalarA ? 0 : k];
      out.im[k] = B.re[scalarB ? 0 : k];
    }
    return [canon(out)];
  },
  maxIn: 2, retClass: 'alwaysComplex', onComplex: 'error',
  doc: 'Monta um valor complexo a partir das partes real e imaginária; o resultado é sempre complexo.',
  example: 'complex(3, 4)',
});

// ---- predicados elemento a elemento ----------------------------------------------------------------

function elementwiseTest(fname, v, f) {
  if (typeof v === 'number') return f(v, 0);
  if (typeof v === 'boolean') return f(v ? 1 : 0, 0);
  const M = numeric(v, fname);
  const n = M.rows * M.cols;
  const re = new Float64Array(n);
  for (let k = 0; k < n; k++) re[k] = f(M.re[k], M.im ? M.im[k] : 0) ? 1 : 0;
  return logicalMatrix(M.rows, M.cols, re);
}
const elemPred = (name, f, doc, example) => add({
  name, fn: (a) => [elementwiseTest(name, a[0], f)], onComplex: 'real', retKind: 'logical', doc, example,
});
elemPred('isnan', (a, b) => Number.isNaN(a) || Number.isNaN(b), 'Elemento a elemento: verdadeiro onde há NaN (em qualquer parte, se complexo).', 'isnan([1 NaN 3])');
elemPred('isinf', (a, b) => Math.abs(a) === Infinity || Math.abs(b) === Infinity, 'Elemento a elemento: verdadeiro onde há Inf ou -Inf (em qualquer parte, se complexo).', 'isinf([1 Inf -Inf])');
elemPred('isfinite', (a, b) => Number.isFinite(a) && Number.isFinite(b), 'Elemento a elemento: verdadeiro onde o valor é finito (NaN e Inf dão falso).', 'isfinite([1 Inf NaN])');

// ---- isequal, ismember, xor ------------------------------------------------------------------------

function equalPair(x, y) {
  if (x?.type === 'table' || y?.type === 'table') {
    return x?.type === y?.type && x.rows === y.rows && x.cols === y.cols &&
      x.names.every((n, i) => n === y.names[i] && equalPair(x.columns[i], y.columns[i]));
  }
  if (x?.type === 'cell' || y?.type === 'cell') {
    return x?.type === y?.type && x.rows === y.rows && x.cols === y.cols && x.items.every((n, i) => equalPair(n, y.items[i]));
  }
  if (isStruct(x) || isStruct(y)) return structEqual(x, y, equalPair);
  if (!isNumericLike(x) || !isNumericLike(y)) return x === y;
  const [r1, c1] = sizeOf(x);
  const [r2, c2] = sizeOf(y);
  if (r1 !== r2 || c1 !== c2) return false;
  const X = toMatrix(x);
  const Y = toMatrix(y);
  const n = r1 * c1;
  for (let k = 0; k < n; k++) {
    if (X.re[k] !== Y.re[k]) return false;
    if ((X.im ? X.im[k] : 0) !== (Y.im ? Y.im[k] : 0)) return false;
  }
  return true;
}

add({
  name: 'isequal',
  fn: (a) => {
    for (let k = 1; k < a.length; k++) if (!equalPair(a[0], a[k])) return [false];
    return [true];
  },
  minIn: 2, maxIn: Infinity, onComplex: 'real', retKind: 'logical',
  doc: 'Verdadeiro se todos os argumentos têm o mesmo tamanho e valores iguais (qualquer classe numérica, texto ou lógico; estruturas com os mesmos campos, em qualquer ordem); NaN ≠ NaN.',
  example: 'isequal([1 2 3], [1 2 3])',
});

/** ismember com textos: 'a' em {'a','b'} (um lógico) ou a célula A posição a posição; loc é o primeiro índice em S (0 se ausente). */
function ismemberText(a, S) {
  const set = typeof S === 'string' ? [S] : cellTexts(S);
  if (!set || !(typeof a === 'string' || cellTexts(a))) fail('typeError', { op: 'ismember', type: 'textos misturados com outros valores' });
  const first = new Map();
  set.forEach((x, k) => { if (!first.has(x)) first.set(x, k + 1); });
  if (typeof a === 'string') return [first.has(a), first.get(a) ?? 0];
  const tf = Float64Array.from(a.items, (x) => (first.has(x) ? 1 : 0)), loc = Float64Array.from(a.items, (x) => first.get(x) ?? 0);
  return [logicalMatrix(a.rows, a.cols, tf), canon(makeMatrix(a.rows, a.cols, loc))];
}

function ismember(args) {
  if (isCell(args[0]) || isCell(args[1])) return ismemberText(args[0], args[1]);
  const A = numeric(args[0], 'ismember');
  const S = numeric(args[1], 'ismember');
  const cplx = A.im !== null || S.im !== null;
  const key = (M, k) => (cplx ? `${M.re[k] + 0}|${M.im ? M.im[k] + 0 : 0}` : M.re[k] + 0);
  const ns = S.rows * S.cols;
  const table = new Map();
  for (let k = 0; k < ns; k++) {
    if (Number.isNaN(S.re[k]) || (S.im && Number.isNaN(S.im[k]))) continue;
    const kk = key(S, k);
    if (!table.has(kk)) table.set(kk, k + 1);
  }
  const n = A.rows * A.cols;
  const tf = new Float64Array(n);
  const loc = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    if (Number.isNaN(A.re[k]) || (A.im && Number.isNaN(A.im[k]))) continue;
    const p = table.get(key(A, k));
    if (p !== undefined) { tf[k] = 1; loc[k] = p; }
  }
  return [logicalMatrix(A.rows, A.cols, tf), canon(makeMatrix(A.rows, A.cols, loc))];
}

add({
  name: 'ismember', fn: ismember, minIn: 2, maxIn: 2, maxOut: 2, onComplex: 'real', retKind: 'logical',
  doc: 'tf = ismember(A, S): verdadeiro onde o elemento de A está em S. [tf, loc] também dá o menor índice em S (0 se ausente).',
  example: '[tf, loc] = ismember([1 5 2], [2 1 7])',
});

add({
  name: 'xor', fn: (a) => [opXor(a[0], a[1])], minIn: 2, maxIn: 2, onComplex: 'error', retKind: 'logical',
  doc: 'OU exclusivo elemento a elemento, com broadcasting.', example: 'xor(true, [true false])',
});

// ---- constantes ------------------------------------------------------------------------------------

function constant(name, value, doc, example, opts = {}) {
  add({
    name, aliases: opts.aliases, minIn: 0, maxIn: Infinity, onComplex: 'error',
    retKind: opts.logical ? 'logical' : 'double',
    fn: (args) => {
      const [r, c] = parseDims(args, name);
      const m = makeMatrix(r, c, null, null, !!opts.logical);
      if (value !== 0) m.re.fill(value);
      return [canon(m)];
    },
    doc, example,
  });
}
constant('pi', Math.PI, 'π = 3,14159...; pi(m,n) dá uma matriz m×n de π.', '2*pi');
constant('Inf', Infinity, 'Infinito; Inf(m,n) dá uma matriz m×n de Inf.', 'Inf(2,2)', { aliases: ['inf'] });
constant('NaN', NaN, 'Not-a-Number; NaN(m,n) dá uma matriz m×n de NaN.', 'NaN(1,3)', { aliases: ['nan'] });
constant('true', 1, 'Lógico verdadeiro; true(m,n) dá uma matriz lógica m×n de verdadeiros.', 'true(2,2)', { logical: true });
constant('false', 0, 'Lógico falso; false(m,n) dá uma matriz lógica m×n de falsos.', 'false(1,3)', { logical: true });

for (const name of ['i', 'j']) {
  add({
    name, fn: () => [complexScalar(0, 1)], minIn: 0, maxIn: 0, retClass: 'alwaysComplex', onComplex: 'n/a',
    doc: 'Unidade imaginária 0+1i.', example: `3 + 4*${name}`,
  });
}

const TWO_POW = (k) => 2 ** k;
function epsOf(x) {
  if (Number.isNaN(x) || !Number.isFinite(x)) return NaN;
  const ax = Math.abs(x);
  if (ax < 2.2250738585072014e-308) return TWO_POW(-1074);
  const e = Math.floor(Math.log2(ax));
  // Math.log2 pode errar por 1 perto de potências de 2: corrige comparando com a potência exata.
  let ex = e;
  if (TWO_POW(ex + 1) <= ax) ex += 1; else if (TWO_POW(ex) > ax) ex -= 1;
  return TWO_POW(Math.max(ex - 52, -1074));
}

add({
  name: 'eps', minIn: 0, maxIn: 1, onComplex: 'error',
  fn: (args) => {
    if (args.length === 0) return [2 ** -52];
    const v = args[0];
    if (typeof v === 'string') return v === 'double' ? [2 ** -52] : bad('eps', "só a classe 'double' é suportada.");
    const M = numeric(v, 'eps');
    if (M.im) return bad('eps', 'o argumento deve ser real.');
    const n = M.rows * M.cols;
    const re = new Float64Array(n);
    for (let k = 0; k < n; k++) re[k] = epsOf(M.re[k]);
    return [canon(makeMatrix(M.rows, M.cols, re))];
  },
  doc: 'eps = 2^-52; eps(x) é o espaçamento entre x e o próximo double (eps(0) = 2^-1074, eps(Inf) = NaN).', example: 'eps(1000)',
});

const INT_RANGES = {
  int8: [-128, 127], int16: [-32768, 32767], int32: [-2147483648, 2147483647],
  uint8: [0, 255], uint16: [0, 65535], uint32: [0, 4294967295],
};
add({
  name: 'intmax', minIn: 0, maxIn: 1, onComplex: 'error',
  fn: (args) => {
    const cls = args.length ? args[0] : 'int32';
    if (typeof cls !== 'string' || !INT_RANGES[cls]) return bad('intmax', 'classe inteira não suportada (use int8, int16, int32, uint8, uint16 ou uint32).');
    return [INT_RANGES[cls][1]];
  },
  doc: 'Maior inteiro da classe (padrão int32), devolvido como double.', example: "intmax('int16')",
});
const scalarConst = (name, v, doc, example) => add({ name, fn: () => [v], minIn: 0, maxIn: 0, onComplex: 'n/a', doc, example });
scalarConst('realmax', Number.MAX_VALUE, 'Maior double finito (1,7977e+308).', 'realmax');
scalarConst('realmin', 2.2250738585072014e-308, 'Menor double normalizado positivo (2,2251e-308).', 'realmin');
scalarConst('flintmax', 2 ** 53, 'Maior inteiro consecutivo exato em double (2^53).', 'flintmax');

// ---- números aleatórios ---------------------------------------------------------------------------

let clockFn = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
let seed = 0;
let gen = createRandom(0);

/** Gancho de teste: substitui o relógio (função que devolve milissegundos) ou restaura o padrão com null. */
export function setClock(fn) {
  clockFn = fn || (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
  ticStart = null;
}

/** Gancho de teste e implementação de rng: reinicia o gerador com a semente dada. */
export function resetRandom(s = 0) {
  seed = s;
  gen = createRandom(s);
  return seed;
}

/** Semente atual do gerador. */
export const currentSeed = () => seed;

function randomFill(name, args, draw) {
  const [r, c] = parseDims(args, name);
  const m = makeMatrix(r, c);
  for (let k = 0; k < m.re.length; k++) m.re[k] = draw();
  return [canon(m)];
}

add({
  name: 'rand', minIn: 0, maxIn: Infinity, onComplex: 'error', pure: false,
  fn: (args) => randomFill('rand', args, () => gen.uniform()),
  doc: 'Números pseudoaleatórios uniformes em (0,1); rand(m,n) dá matriz m×n. Gerador próprio (não coincide com o do MATLAB).', example: 'rand(2,3)',
});
add({
  name: 'randn', minIn: 0, maxIn: Infinity, onComplex: 'error', pure: false,
  fn: (args) => randomFill('randn', args, () => gen.normal()),
  doc: 'Números pseudoaleatórios normais (média 0, desvio 1); randn(m,n) dá matriz m×n. Gerador próprio.', example: 'randn(1,5)',
});

function limitInt(v, what) {
  const x = toRealScalar(v, what);
  if (!Number.isInteger(x)) return bad('randi', 'os limites devem ser inteiros.');
  return x;
}
add({
  name: 'randi', minIn: 1, maxIn: Infinity, onComplex: 'error', pure: false,
  fn: (args) => {
    const lim = args[0];
    let lo = 1;
    let hi;
    if (isMatrix(lim) && lim.rows * lim.cols !== 1) {
      if (lim.im || lim.rows * lim.cols !== 2) return bad('randi', 'o limite deve ser imax ou [imin imax].');
      lo = limitInt(lim.re[0], 'imin');
      hi = limitInt(lim.re[1], 'imax');
    } else {
      hi = limitInt(lim, 'imax');
    }
    if (hi < lo) return bad('randi', 'imax deve ser maior ou igual a imin.');
    const span = hi - lo + 1;
    return randomFill('randi', args.slice(1), () => lo + Math.floor(gen.uniform() * span));
  },
  doc: 'Inteiros aleatórios uniformes: randi(imax, m, n) em 1..imax, randi([imin imax], m, n) em imin..imax.', example: 'randi([1 6], 1, 10)',
});

// randperm(n), randperm(n, k): permutação aleatória (ou k elementos sem reposição) de 1..n, como linha. Embaralhamento parcial de
// Fisher–Yates com o MESMO gerador de rand/randi (reprodutível por rng). Até n = 4e6 usa um vetor de n posições; acima disso (k
// pequeno, n enorme) guarda só as trocas feitas num Map. n deve ser um inteiro em [0, 2^32] (resolução do gerador uniforme).
const PERM_DENSE_LIMIT = 4e6;
function permArg(v, what, max) {
  const x = toRealScalar(v, what);
  if (!Number.isInteger(x) || x < 0 || x > max) return bad('randperm', `${what} deve ser um inteiro entre 0 e ${max}.`);
  return x;
}
add({
  name: 'randperm', minIn: 1, maxIn: 2, onComplex: 'error', pure: false,
  fn: (args) => {
    const n = permArg(args[0], 'n', 4294967296);
    const k = args.length > 1 ? permArg(args[1], 'k', n) : n;
    const out = makeMatrix(1, k); // confere o limite de tamanho antes de alocar o resto
    if (n <= PERM_DENSE_LIMIT) {
      const a = new Float64Array(n);
      for (let i = 0; i < n; i++) a[i] = i + 1;
      for (let i = 0; i < k; i++) {
        const j = i + Math.floor(gen.uniform() * (n - i));
        const t = a[i]; a[i] = a[j]; a[j] = t;
        out.re[i] = a[i];
      }
    } else {
      const moved = new Map();
      const at = (i) => (moved.has(i) ? moved.get(i) : i + 1);
      for (let i = 0; i < k; i++) {
        const j = i + Math.floor(gen.uniform() * (n - i));
        const vi = at(i), vj = at(j);
        moved.set(j, vi);
        moved.set(i, vj);
        out.re[i] = vj;
      }
    }
    return [canon(out)];
  },
  doc: 'Permutação aleatória de 1..n em linha: randperm(n), ou k valores sem repetição: randperm(n, k). Mesmo gerador de rand (rng a reproduz).', example: 'randperm(5)',
});

add({
  name: 'rng', minIn: 0, maxIn: 1, onComplex: 'error', pure: false,
  fn: (args) => {
    const prev = seed;
    if (args.length === 0) return [prev];
    const a = args[0];
    let s;
    if (typeof a === 'string') {
      if (a === 'default') s = 0;
      else if (a === 'shuffle') s = Math.floor(Date.now() + clockFn() * 1000) % 4294967296;
      else return bad('rng', "use um inteiro não negativo, 'default' ou 'shuffle'.");
    } else {
      s = toRealScalar(a, 'semente');
      if (!Number.isInteger(s) || s < 0 || s > 4294967295) return bad('rng', 'a semente deve ser um inteiro entre 0 e 2^32-1.');
    }
    resetRandom(s);
    return [prev];
  },
  doc: "rng(semente), rng('default') ou rng('shuffle') reinicia o gerador; s = rng devolve a semente atual (rng(x) devolve a anterior).", example: 'rng(42)',
});

// ---- tempo -----------------------------------------------------------------------------------------

let ticStart = null;

add({
  name: 'tic', minIn: 0, maxIn: 0, pure: false, onComplex: 'n/a',
  fn: () => {
    const now = clockFn();
    ticStart = now;
    return [Math.round(now * 1000)];
  },
  doc: 'Inicia o cronômetro; t = tic devolve um id (microssegundos) para usar em toc(t).', example: 't = tic',
});

add({
  name: 'toc', minIn: 0, maxIn: 1, pure: false, onComplex: 'error',
  fn: (args) => {
    const now = clockFn();
    if (args.length === 0) {
      if (ticStart === null) fail('ticNotCalled');
      return [(now - ticStart) / 1000];
    }
    const id = toRealScalar(args[0], 'id');
    if (!Number.isFinite(id)) return bad('toc', 'o id deve vir de tic.');
    return [(now * 1000 - id) / 1e6];
  },
  doc: 'Segundos decorridos desde o último tic (ou desde toc(id) com o id de t = tic).', example: 'toc',
});
