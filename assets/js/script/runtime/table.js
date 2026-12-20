// Column-oriented numeric table primitives. Integration with the Scripts language is pending.
import { fail } from './errors.js';
import { isMatrix, limits, makeMatrix, sizeOf, toMatrix, canon } from './value.js';
import { isFieldName } from './struct.js';

export const isTable = (value) => value !== null && typeof value === 'object' && value.type === 'table';

function bad(detail) { return fail('badArgument', { name: 'table', detail }); }

function checkCount(n) {
  if (!Number.isSafeInteger(n) || n > limits.maxElements) {
    fail('matrixTooLarge', { n, mb: Math.round(n * 8 / 1e6), limit: limits.maxElements });
  }
}

/** Build a value from numeric columns, dropping exclusive buffer ownership. */
export function makeTable(names, columns, height = columns.length ? sizeOf(columns[0])[0] : 0) {
  if (!Array.isArray(names) || !Array.isArray(columns) || names.length !== columns.length) bad('nomes e colunas devem ter o mesmo tamanho.');
  if (!Number.isSafeInteger(height) || height < 0) bad('altura inválida.');
  checkCount(height);
  const seen = new Set();
  let total = 0;
  for (let i = 0; i < columns.length; i++) {
    const name = names[i], value = columns[i];
    if (!isFieldName(name) || name === 'Properties' || seen.has(name)) bad('nomes de variáveis devem ser válidos, únicos e diferentes de Properties.');
    seen.add(name);
    if (!(typeof value === 'number' || typeof value === 'boolean' || isMatrix(value))) bad('a coluna deve ser numérica ou lógica.');
    const [rows, cols] = sizeOf(value);
    if (rows !== height) bad('todas as colunas devem ter a mesma altura.');
    total += rows * cols * (isMatrix(value) && value.im ? 2 : 1);
    checkCount(total);
  }
  for (const value of columns) if (isMatrix(value)) value.owner = null;
  return { type: 'table', rows: height, cols: names.length, names: names.slice(), columns: columns.slice() };
}

/** Select zero-based rows and variables, preserving order, type and variable widths. */
export function selectTable(table, rows, variables) {
  if (!isTable(table)) bad('o argumento deve ser uma tabela.');
  for (const i of rows) if (!Number.isInteger(i) || i < 0 || i >= table.rows) fail('indexOutOfBounds', { index: i + 1, dim: 1, size: table.rows });
  for (const j of variables) if (!Number.isInteger(j) || j < 0 || j >= table.cols) fail('indexOutOfBounds', { index: j + 1, dim: 2, size: table.cols });
  let count = 0;
  for (const j of variables) {
    const column = table.columns[j];
    count += rows.length * sizeOf(column)[1] * (isMatrix(column) && column.im ? 2 : 1);
    checkCount(count);
  }
  const columns = Array.from(variables, (j) => {
    const src = toMatrix(table.columns[j]);
    const dst = makeMatrix(rows.length, src.cols, null, !!src.im, src.logical);
    for (let c = 0; c < src.cols; c++) for (let r = 0; r < rows.length; r++) {
      const from = c * src.rows + rows[r], to = c * rows.length + r;
      dst.re[to] = src.re[from];
      if (src.im) dst.im[to] = src.im[from];
    }
    return canon(dst);
  });
  return makeTable(Array.from(variables, (j) => table.names[j]), columns, rows.length);
}

/** Return a table with one variable replaced or appended. */
export function withTableColumn(table, name, value) {
  const names = table.names.slice(), columns = table.columns.slice();
  const i = names.indexOf(name);
  if (i < 0) { names.push(name); columns.push(value); }
  else columns[i] = value;
  return makeTable(names, columns, table.rows);
}

/** Concatenate numeric tables, validating the full result before allocating buffers. */
export function concatTables(tables, direction) {
  if (!tables.length || tables.some((v) => !isTable(v))) bad('a concatenação exige tabelas.');
  if (direction === 'h') {
    const height = tables[0].rows;
    if (tables.some((t) => t.rows !== height)) bad('a concatenação horizontal exige alturas iguais.');
    return makeTable(tables.flatMap((t) => t.names), tables.flatMap((t) => t.columns), height);
  }
  if (direction !== 'v') bad('direção de concatenação inválida.');
  const first = tables[0];
  let height = 0, total = 0;
  for (const t of tables) {
    if (t.cols !== first.cols || t.names.some((n, i) => n !== first.names[i])) bad('a concatenação vertical exige nomes na mesma ordem.');
    height += t.rows;
    for (let i = 0; i < t.cols; i++) {
      const a = toMatrix(first.columns[i]), b = toMatrix(t.columns[i]);
      if (a.cols !== b.cols || a.logical !== b.logical || !!a.im !== !!b.im) bad('as variáveis devem ter largura e tipo iguais.');
      total += b.rows * b.cols * (b.im ? 2 : 1);
      checkCount(total);
    }
  }
  checkCount(height);
  const columns = first.columns.map((v, i) => {
    const prototype = toMatrix(v);
    const dst = makeMatrix(height, prototype.cols, null, !!prototype.im, prototype.logical);
    let offset = 0;
    for (const t of tables) {
      const src = toMatrix(t.columns[i]);
      for (let j = 0; j < src.cols; j++) {
        dst.re.set(src.re.subarray(j * src.rows, (j + 1) * src.rows), j * height + offset);
        if (src.im) dst.im.set(src.im.subarray(j * src.rows, (j + 1) * src.rows), j * height + offset);
      }
      offset += src.rows;
    }
    return canon(dst);
  });
  return makeTable(first.names, columns, height);
}
