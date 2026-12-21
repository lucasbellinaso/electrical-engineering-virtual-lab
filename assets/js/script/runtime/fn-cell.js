// Funções de células do Function Registry: cell, iscell, iscellstr, num2cell e cell2mat (docs/SCRIPT-RUNTIME.md, "Células").
// Os índices (c(i), c{i}) estão em cell.js; strcmp, ismember e isequal aceitam células nos seus módulos.
import { fail } from './errors.js';
import { entry, parseDims } from './fnlib.js';
import { toMatrix, empty, describe, isNumericLike, complexScalar } from './value.js';
import { isCell, makeCell, blankCell, cellTexts } from './cell-core.js';
import { horzcat, vertcat } from './indexing.js';

/** cell(n) é n×n, cell(m, n) e cell([m n]): [] em cada posição. */
function cell(args) {
  const [r, c] = args.length ? parseDims(args, 'cell') : [0, 0];
  return [blankCell(r, c, empty)];
}

/** num2cell(A): cada elemento numa posição, na forma de A (texto: cada posição do texto, como size). */
function num2cell(args) {
  const A = args[0];
  if (typeof A === 'string') return [makeCell(1, A.length, A.split(''))]; // unidades UTF-16, como size/numel/índices do texto
  if (!isNumericLike(A)) fail('typeError', { op: 'num2cell', type: describe(A) });
  const m = toMatrix(A);
  const items = Array.from(m.re, (x, k) => (m.im ? complexScalar(x, m.im[k]) : m.logical ? x !== 0 : x));
  return [makeCell(m.rows, m.cols, items)];
}

/** Junta muitos valores sem espalhar todos como argumentos (200 mil argumentos estouram a pilha): em blocos, em árvore. */
function joinAll(join, values) {
  const CHUNK = 1024;
  let level = values;
  while (level.length > CHUNK) {
    const next = [];
    for (let k = 0; k < level.length; k += CHUNK) next.push(join(...level.slice(k, k + CHUNK)));
    level = next;
  }
  return join(...level);
}

/** cell2mat(c): junta o conteúdo como [c{1,1} c{1,2}; c{2,1} c{2,2}] (cada linha lado a lado, depois uma sobre a outra). */
function cell2mat(args) {
  const c = args[0];
  if (!isCell(c)) fail('typeError', { op: 'cell2mat', type: describe(c) });
  if (!c.items.length) return [empty()];
  if (c.items.some((x) => isCell(x))) fail('typeError', { op: 'cell2mat', type: 'células dentro da célula' });
  const rows = Array.from({ length: c.rows }, (_, i) => joinAll(horzcat, Array.from({ length: c.cols }, (_, j) => c.items[j * c.rows + i])));
  return [joinAll(vertcat, rows)];
}

export const ENTRIES = [
  entry({
    name: 'cell', fn: cell, minIn: 0, maxIn: 2, onComplex: 'n/a', retKind: 'cell',
    doc: 'Célula com [] em cada posição: cell(n) é n×n, cell(m, n) é m×n. Guarde um valor com c{k} = valor.',
    example: 'c = cell(2, 3)',
  }),
  entry({
    name: 'iscell', fn: (a) => [isCell(a[0])], onComplex: 'n/a', retKind: 'logical',
    doc: 'Verdadeiro se o valor é uma célula.', example: "iscell({1, 'a'})",
  }),
  entry({
    name: 'iscellstr', fn: (a) => [cellTexts(a[0]) !== null], onComplex: 'n/a', retKind: 'logical',
    doc: 'Verdadeiro se o valor é uma célula em que toda posição é texto.', example: "iscellstr({'a', 'bc'})",
  }),
  entry({
    name: 'num2cell', fn: num2cell, onComplex: 'n/a', retKind: 'cell',
    doc: 'Cada elemento de uma matriz numa posição de uma célula da mesma forma.', example: 'c = num2cell([1 2 3])',
  }),
  entry({
    name: 'cell2mat', fn: cell2mat, onComplex: 'n/a', retKind: 'double',
    doc: 'Junta o conteúdo de uma célula numa matriz: cada linha lado a lado, depois uma sobre a outra.', example: 'A = cell2mat({1 2; 3 4})',
  }),
];
