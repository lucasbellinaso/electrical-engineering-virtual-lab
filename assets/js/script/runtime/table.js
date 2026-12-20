// Column-oriented numeric table primitives. Numeric variables retain their full width.
import { KEYWORDS, isIdentChar, isIdentStart, GREEK_LOOKALIKES, GREEK_VARIANTS } from '../lexer.js';
import { fail } from './errors.js';
import { isMatrix, limits, makeMatrix, sizeOf, toMatrix, canon } from './value.js';

// Keep only canonical spellings that the lexer can read back after a dot.
function validName(name) {
  return typeof name === 'string' && name.length > 0 && name.length <= 63 &&
    isIdentStart(name[0]) && !KEYWORDS.has(name) && name !== 'Properties' &&
    [...name].every(c => isIdentChar(c) && !GREEK_LOOKALIKES[c] && !GREEK_VARIANTS[c]);
}

export const isTable = (value) => value !== null && typeof value === 'object' && value.type === 'table';

export function nameList(items) {
  checkCount(items.length);
  if (items.some(x => typeof x !== 'string')) fail('tableNames');
  return { type: 'cell', rows: 1, cols: items.length, items: items.slice() };
}

export function tableFromArgs(args, hints = []) {
  if (args.at(-2) === 'VariableNames') {
    const names = args.at(-1);
    if (names?.type !== 'cell') fail('tableNames');
    return makeTable(names.items, args.slice(0, -2));
  }
  return makeTable(args.map((_, i) => hints[i] || 'Var' + (i + 1)), args);
}



function checkCount(n) {
  if (!Number.isSafeInteger(n) || n > limits.maxElements) {
    fail('matrixTooLarge', { n, mb: Math.round(n * 8 / 1e6), limit: limits.maxElements });
  }
}

/** Build a value from numeric columns, dropping exclusive buffer ownership. */
export function makeTable(names, columns, height = columns.length ? sizeOf(columns[0])[0] : 0) {
  if (!Array.isArray(names) || !Array.isArray(columns) || names.length !== columns.length) fail('tableNames');
  if (!Number.isSafeInteger(height) || height < 0) fail('tableHeight');
  checkCount(height);
  checkCount(names.length);
  const seen = new Set();
  let total = 0;
  for (let i = 0; i < columns.length; i++) {
    const name = names[i], value = columns[i];
    if (!validName(name) || seen.has(name)) fail('tableNames');
    seen.add(name);
    if (!(typeof value === 'number' || typeof value === 'boolean' || isMatrix(value))) fail('tableSchema');
    const [rows, cols] = sizeOf(value);
    if (rows !== height) fail('tableHeight');
    total += rows * cols * (isMatrix(value) && value.im ? 2 : 1);
    checkCount(total);
  }
  for (const value of columns) if (isMatrix(value)) value.owner = null;
  return { type: 'table', rows: height, cols: names.length, names: names.slice(), columns: columns.slice() };
}

/** Select zero-based rows and variables, preserving order, type and variable widths. */
export function selectTable(table, rows, variables) {
  if (!isTable(table)) fail('tableSchema');
  for (const i of rows) if (!Number.isInteger(i) || i < 0 || i >= table.rows) fail('indexOutOfBounds', { index: i + 1, dim: 1, size: table.rows });
  for (const j of variables) if (!Number.isInteger(j) || j < 0 || j >= table.cols) fail('indexOutOfBounds', { index: j + 1, dim: 2, size: table.cols });
  if (variables.length > table.cols || new Set(variables).size !== variables.length) fail('tableNames');
  let count = 0;
  for (const j of variables) {
    const column = table.columns[j];
    count += rows.length * sizeOf(column)[1] * (isMatrix(column) && column.im ? 2 : 1);
    checkCount(count);
  }
  const columns = Array.from(variables, (j) => {
    const src = toMatrix(table.columns[j]);
    const dst = makeMatrix(rows.length, src.cols, null, src.im ? true : null, src.logical);
    if (!rows.length) return dst;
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
  if (!tables.length || tables.some((v) => !isTable(v))) fail('tableSchema');
  if (tables.length === 1) return tables[0];
  if (direction === 'h') {
    const height = tables[0].rows;
    if (tables.some((t) => t.rows !== height)) fail('tableHeight');
    return makeTable(tables.flatMap((t) => t.names), tables.flatMap((t) => t.columns), height);
  }
  if (direction !== 'v') fail('tableSchema');
  const first = tables[0];
  let height = 0, total = 0;
  for (const t of tables) {
    if (t.cols !== first.cols || t.names.some((n, i) => n !== first.names[i])) fail('tableSchema');
    height += t.rows;
    for (let i = 0; i < t.cols; i++) {
      const a = toMatrix(first.columns[i]), b = toMatrix(t.columns[i]);
      if (a.cols !== b.cols || a.logical !== b.logical || !!a.im !== !!b.im) fail('tableSchema');
      total += b.rows * b.cols * (b.im ? 2 : 1);
      checkCount(total);
    }
  }
  checkCount(height);
  const columns = first.columns.map((v, i) => {
    const prototype = toMatrix(v);
    const dst = makeMatrix(height, prototype.cols, null, prototype.im ? true : null, prototype.logical);
    if (!height) return dst;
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
