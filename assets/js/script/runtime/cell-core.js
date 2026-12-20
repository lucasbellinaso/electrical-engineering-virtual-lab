// Células do EEVL Scripts: {type: 'cell', rows, cols, items}, com `items` coluna a coluna (como os números de uma matriz) e qualquer
// valor em cada posição. Módulo sem dependência das operações de índice (cell.js), para que indexing.js, table.js e format.js o usem.
// Referência: docs/SCRIPT-RUNTIME.md, "Células".
import { fail } from './errors.js';
import { limits } from './value.js';

export const isCell = (v) => v !== null && typeof v === 'object' && v.type === 'cell';

/** Confere, antes de alocar, a quantidade de posições de uma célula (o mesmo teto das matrizes). */
export function checkCellSize(n) {
  if (!(Number.isSafeInteger(n) && n >= 0 && n <= limits.maxElements)) fail('matrixTooLarge', { n, mb: Math.round((n * 8) / 1e6), limit: limits.maxElements });
  return n;
}

export function makeCell(rows, cols, items) {
  checkCellSize(rows * cols);
  if (items.length !== rows * cols) throw new RangeError('cell: tamanho e itens diferentes');
  return { type: 'cell', rows, cols, items };
}

/** Célula vazia 0×0 (`{}`). */
export const emptyCell = () => makeCell(0, 0, []);

/** Uma célula r×c com [] em cada posição: cell(r, c). */
export function blankCell(rows, cols, empty) {
  checkCellSize(rows * cols);
  return makeCell(rows, cols, Array.from({ length: rows * cols }, empty));
}

/** O texto em cada posição, ou null se alguma não for texto (iscellstr). */
export function cellTexts(c) {
  return isCell(c) && c.items.every((x) => typeof x === 'string') ? c.items : null;
}

/** [a, b] e [a; b] de células: todas têm de ser células, com a mesma altura (lado a lado) ou largura (uma sobre a outra); {} (0×0) é ignorada. */
export function cellConcat(values, dir) {
  if (!values.every(isCell)) fail('cellConcat');
  const parts = values.filter((c) => c.rows > 0 || c.cols > 0); // só a 0×0 não conta: 2×0 e 3×0 somam 5×0
  if (!parts.length) return values[0];
  const h = dir === 'h', common = h ? parts[0].rows : parts[0].cols;
  for (const p of parts) if ((h ? p.rows : p.cols) !== common) fail('concatMismatch', { dir, a: common, b: h ? p.rows : p.cols });
  const total = parts.reduce((n, p) => n + (h ? p.cols : p.rows), 0);
  const rows = h ? common : total, cols = h ? total : common;
  checkCellSize(rows * cols);
  if (h) return makeCell(rows, cols, parts.flatMap((p) => p.items));
  const items = new Array(rows * cols);
  let off = 0;
  for (const p of parts) {
    for (let j = 0; j < cols; j++) for (let i = 0; i < p.rows; i++) items[j * rows + off + i] = p.items[j * p.rows + i];
    off += p.rows;
  }
  return makeCell(rows, cols, items);
}

/** c' e c.': a mesma célula transposta (os itens não mudam). */
export function cellTranspose(c) {
  const items = new Array(c.items.length);
  for (let i = 0; i < c.rows; i++) for (let j = 0; j < c.cols; j++) items[i * c.cols + j] = c.items[j * c.rows + i];
  return makeCell(c.cols, c.rows, items);
}
