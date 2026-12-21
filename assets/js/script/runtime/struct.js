// Estruturas do EEVL Scripts: valores com campos nomeados (`r.t`, `r.signals.vo`) e arrays de estruturas 1×N.
// Módulo ESM puro, sem DOM. Referência: docs/SCRIPT-RUNTIME.md "Estruturas".
//
// Forma: {type: 'struct', rows, cols, fields, elems}
//  - `fields`: nomes dos campos, na ordem de criação (a exibição segue esta ordem);
//  - `elems`: um Map por elemento (coluna a coluna), cada um com exatamente os nomes de `fields`.
// Uma estrutura 1×1 é um array 1×1 (não há forma escalar separada). Os valores nunca são alterados depois de
// criados (semântica de valor): toda atribuição monta objetos novos no caminho que muda e reaproveita o resto.
// Nesta versão os arrays de estruturas são vetores linha (1×N) ou vazios (0×0, 1×0).

import { fail } from './errors.js';
import { isMatrix, makeMatrix, limits } from './value.js';

export const isStruct = (v) => v !== null && typeof v === 'object' && v.type === 'struct';

/** Nome de campo válido: como um nome de variável (letra seguida de letras, dígitos ou _), até 63 caracteres. */
export const isFieldName = (name) => typeof name === 'string' && /^\p{L}[\p{L}\p{N}_]{0,62}$/u.test(name);

/**
 * Confere, ANTES de alocar, o número de elementos de um array de estruturas que vai ser criado: acima de `limits.maxElements` é
 * `matrixTooLarge`, como numa matriz. Quem cresce ou junta arrays (s(k) = t, s(k).a = v, [s, t]) chama isto com o tamanho final.
 */
export function checkStructSize(n) {
  if (!(Number.isSafeInteger(n) && n <= limits.maxElements)) fail('matrixTooLarge', { n, mb: Math.round((n * 8) / 1e6), limit: limits.maxElements });
  return n;
}

/** Array de estruturas a partir dos campos e dos elementos (Maps já completos). */
export function makeStruct(fields, elems, rows = 1, cols = elems.length) {
  if (rows * cols !== elems.length) throw new RangeError('struct: tamanho e elementos diferentes');
  checkStructSize(elems.length);
  return { type: 'struct', rows, cols, fields, elems };
}

/** Estrutura 1×1 a partir de pares [nome, valor] (na ordem dada). */
export function scalarStruct(entries) {
  const m = new Map(entries);
  return makeStruct([...m.keys()], [m]);
}

/** Estrutura 1×1 sem campos (`struct()`). */
export const emptyScalarStruct = () => makeStruct([], [new Map()]);

/** Elemento k (0-base) como estrutura 1×1. */
export function elementAt(s, k) {
  return makeStruct(s.fields, [s.elems[k]]);
}

/** Elemento novo com todos os campos vazios ([]), para crescer um array de estruturas. */
export function blankElement(fields) {
  const m = new Map();
  for (const f of fields) m.set(f, makeMatrix(0, 0));
  return m;
}

/** Mesmos campos, em qualquer ordem? */
export function sameFields(a, b) {
  if (a.length !== b.length) return false;
  const s = new Set(a);
  return b.every((f) => s.has(f));
}

/** Elementos de `t` (array de estruturas) reordenados para os campos `fields` (que têm os mesmos nomes). */
export function alignElems(t, fields) {
  if (t.fields.length === fields.length && t.fields.every((f, i) => f === fields[i])) return t.elems;
  return t.elems.map((m) => new Map(fields.map((f) => [f, m.get(f)])));
}

/** Campos de `a` seguidos dos de `b` que `a` não tem (para juntar arrays com campos diferentes, se permitido). */
export function unionFields(a, b) {
  const s = new Set(a);
  return [...a, ...b.filter((f) => !s.has(f))];
}

/**
 * Valor do campo `name` de uma estrutura 1×1. Array com outro número de elementos: erro que aponta `s(k).campo`
 * (o MATLAB devolveria uma lista de valores, que não existe nesta versão).
 */
export function fieldOf(s, name) {
  if (s.elems.length !== 1) fail('structArrayField', { name, size: `${s.rows}×${s.cols}` });
  const m = s.elems[0];
  if (!m.has(name)) fail('noSuchField', { name, fields: s.fields.join(', ') });
  return m.get(name);
}

/** Estrutura 1×1 com o campo `name` igual a `value` (cria o campo no fim, se não existe). */
export function withField(s, name, value) {
  if (s.elems.length !== 1) fail('structArrayField', { name, size: `${s.rows}×${s.cols}` });
  if (!isFieldName(name)) fail('badFieldName', { name });
  const m = new Map(s.elems[0]);
  const fields = m.has(name) ? s.fields : [...s.fields, name];
  m.set(name, value);
  return makeStruct(fields, [m]);
}

/** Níveis de estruturas aninhadas que o workspace e o snapshot guardam; mais fundo, a variável fica só no resumo (como uma grande). */
export const MAX_SNAPSHOT_DEPTH = 64;

/**
 * Elementos de um valor contando as estruturas por dentro: cada elemento de uma estrutura conta 1, mais o conteúdo dos campos (uma
 * matriz conta rows·cols, um texto o comprimento, o resto 1). Sem recursão: uma pilha própria, para qualquer profundidade. Para assim
 * que passa de `cap` (devolve um número maior que `cap`, não o total). Com `maxDepth`, uma estrutura no nível `maxDepth` ou abaixo
 * (a de fora é o nível 0) faz a conta devolver Infinity: quem guarda o valor trata isso como acima do limite.
 */
export function deepElementCount(v, cap = Infinity, maxDepth = Infinity) {
  let n = 0;
  const stack = [v], depths = [0];
  while (stack.length) {
    const x = stack.pop(), d = depths.pop();
    if (isMatrix(x)) n += x.rows * x.cols;
    else if (typeof x === 'string') n += x.length;
    else if (x?.type === 'cell') {
      n += x.items.length;
      if (d >= maxDepth) return Infinity;
      for (const item of x.items) { stack.push(item); depths.push(d + 1); }
    }
    else if (x && x.type === 'table') {
      n += x.names.reduce((s, name) => s + name.length, 0);
      if (d >= maxDepth) return Infinity;
      for (const column of x.columns) {
        stack.push(column); depths.push(d + 1);
        if (isMatrix(column) && column.im) n += column.rows * column.cols;
      }
    }
    else if (isStruct(x)) {
      if (d >= maxDepth) return Infinity;
      n += x.elems.length;
      if (n > cap) return n;
      for (const m of x.elems) for (const y of m.values()) { stack.push(y); depths.push(d + 1); }
    } else n += 1;
    if (n > cap) return n;
  }
  return n;
}

/** Igualdade de estruturas: mesmo tamanho, mesmos campos (em qualquer ordem) e valores iguais por `equal`. */
export function structEqual(a, b, equal) {
  // sem recursão (uma pilha de pares), para qualquer profundidade; `equal` só compara valores que não são estruturas
  const stack = [a, b];
  while (stack.length) {
    const y = stack.pop(), x = stack.pop();
    if (!isStruct(x) || !isStruct(y)) {
      if (isStruct(x) || isStruct(y) || !equal(x, y)) return false;
      continue;
    }
    if (x.rows !== y.rows || x.cols !== y.cols || !sameFields(x.fields, y.fields)) return false;
    for (let k = 0; k < x.elems.length; k++) for (const f of x.fields) stack.push(x.elems[k].get(f), y.elems[k].get(f));
  }
  return true;
}
