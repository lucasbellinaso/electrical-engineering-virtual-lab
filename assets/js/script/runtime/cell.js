// Índices de células: c(i) (outra célula), c{i} (o conteúdo de uma posição), c(i) = {v}, c(i) = [] e c{i} = v, e T{linhas, variáveis}
// de uma tabela. As posições saem das mesmas regras de índice das matrizes (indexing.js): indexa-se uma matriz com o número de
// cada posição (1..n), e o resultado diz quais itens ficam, em que forma, e onde entram os novos. Referência: docs/SCRIPT-RUNTIME.md,
// "Células".
import { fail } from './errors.js';
import { makeMatrix, isMatrix, empty, describe, COLON } from './value.js';
import { subsref, subsasgn, horzcat } from './indexing.js';
import { isCell, makeCell, emptyCell } from './cell-core.js';
import { isTable, tableVariables } from './table.js';

const isEmptyDouble = (v) => isMatrix(v) && v.rows === 0 && v.cols === 0 && !v.logical;

/** A matriz das posições 1..n de uma célula, na forma dela. */
function positions(c) {
  const n = c.rows * c.cols, re = new Float64Array(n);
  for (let i = 0; i < n; i++) re[i] = i + 1;
  return makeMatrix(c.rows, c.cols, re);
}
const asMatrix = (m) => (isMatrix(m) ? m : makeMatrix(1, 1, Float64Array.of(Number(m))));

/** c(i): a célula com as posições escolhidas, na forma que o índice dá. */
export function cellSubsref(c, subs) {
  if (subs.length === 0) return c;
  const m = asMatrix(subsref(positions(c), subs));
  return makeCell(m.rows, m.cols, Array.from(m.re, (p) => c.items[p - 1]));
}

/** Monta a célula depois de uma atribuição nas posições: 0 é uma posição nova ([]), 1..n as antigas, n+1.. as de `extra`. */
function rebuild(c, m, extra) {
  const n = c.rows * c.cols, r = asMatrix(m);
  return makeCell(r.rows, r.cols, Array.from(r.re, (p) => (p === 0 ? empty() : p <= n ? c.items[p - 1] : extra[p - n - 1])));
}

/** c(i) = {v} (uma célula do tamanho certo, ou 1×1 para todas) e c(i) = [] (apaga). */
export function cellSubsasgn(c, subs, v) {
  const base = c === undefined || isEmptyDouble(c) ? emptyCell() : c;
  if (!isCell(base)) fail('cellAssign', { type: describe(base) });
  const n = base.rows * base.cols;
  if (isEmptyDouble(v)) return rebuild(base, subsasgn(positions(base), subs, v), []);
  if (!isCell(v)) fail('cellAssign', { type: describe(v) });
  const marks = v.items.length === 1 ? n + 1 : makeMatrix(v.rows, v.cols, Float64Array.from(v.items, (_, k) => n + 1 + k));
  return rebuild(base, subsasgn(positions(base), subs, marks), v.items);
}

/** c{i}: o conteúdo de exatamente uma posição (c{:} com várias não vira lista de argumentos aqui). */
export function braceRef(c, subs) {
  if (isTable(c)) return tableBrace(c, subs);
  if (!isCell(c)) fail('braceNotCell', { type: describe(c) });
  const m = asMatrix(subsref(positions(c), subs));
  if (m.re.length !== 1) fail('cellMultiple', { n: m.re.length });
  return c.items[m.re[0] - 1];
}

/** Conteúdo em c{i}, ou undefined se a posição ainda não existe (c{3}(2) = v numa célula 1×2). */
export function braceContent(c, subs) {
  if (c === undefined || isEmptyDouble(c)) return undefined;
  try { return braceRef(c, subs); } catch (e) { if (e?.code === 'indexOutOfBounds') return undefined; throw e; }
}

/** c{i} = v: v vai inteiro para uma posição (que pode ser nova: a célula cresce, com [] nas posições do meio). */
export function braceAsgn(c, subs, v) {
  if (isTable(c)) fail('tableBraceAssign');
  const base = c === undefined || isEmptyDouble(c) ? emptyCell() : c;
  if (!isCell(base)) fail('braceNotCell', { type: describe(base) });
  const n = base.rows * base.cols;
  const m = asMatrix(subsasgn(positions(base), subs, n + 1));
  const count = m.re.reduce((k, p) => k + (p === n + 1 ? 1 : 0), 0);
  if (count !== 1) fail('cellMultiple', { n: count });
  return rebuild(base, m, [v]);
}

/** T{linhas, variáveis}: o valor da variável escolhida, ou as variáveis lado a lado ([a b]) quando são várias. */
function tableBrace(T, subs) {
  if (subs.length !== 2) fail('tableIndex');
  const t = subsref(T, [subs[0], COLON]);   // as linhas; as variáveis podem repetir aqui (T{:, {'L','L'}})
  const named = tableVariables(T, subs[1]);
  const vars = named ?? Array.from(asMatrix(subsref(makeMatrix(1, T.cols, Float64Array.from({ length: T.cols }, (_, j) => j)), [1, subs[1]])).re);
  if (!vars.length) return makeMatrix(t.rows, 0);
  const columns = vars.map((j) => t.columns[j]);
  return columns.length === 1 ? columns[0] : horzcat(...columns);
}

/** {a, b; c, d}: cada valor numa posição (uma célula dentro vira item, não se junta); linhas do mesmo tamanho. */
export function cellLiteral(rows) {
  const filled = rows.filter((r) => r.length);
  if (!filled.length) return emptyCell();
  const cols = filled[0].length;
  for (const r of filled) if (r.length !== cols) fail('concatMismatch', { dir: 'v', a: cols, b: r.length });
  const items = new Array(filled.length * cols);
  filled.forEach((r, i) => r.forEach((v, j) => { items[j * filled.length + i] = v; }));
  return makeCell(filled.length, cols, items);
}
