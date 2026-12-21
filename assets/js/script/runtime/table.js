// Column-oriented table primitives. Numeric variables retain their full width. Since stage B (docs/PROPOSTA-SCRIPTS-TABLE.md) a
// variable may also be a cell N×w (texts as a cell of texts, matrices of any size per row) or a struct array with N records, kept in
// the public 1×N orientation of the Scripts: T.S gives the 1×N array, T(k,:).S one record.
import { KEYWORDS, isIdentChar, isIdentStart, GREEK_LOOKALIKES, GREEK_VARIANTS } from '../lexer.js';
import { fail } from './errors.js';
import { isMatrix, limits, makeMatrix, sizeOf, toMatrix, canon } from './value.js';
import { isCell, makeCell, cellConcat, cellTexts } from './cell-core.js';
import { isStruct, makeStruct } from './struct.js';

// Keep only canonical spellings that the lexer can read back after a dot.
export function validName(name) {
  return typeof name === 'string' && name.length > 0 && name.length <= 63 &&
    isIdentStart(name[0]) && !KEYWORDS.has(name) && name !== 'Properties' &&
    [...name].every(c => isIdentChar(c) && !GREEK_LOOKALIKES[c] && !GREEK_VARIANTS[c]);
}

/**
 * Nome de variável válido (até 63 caracteres) e livre em `taken` (que ganha o nome): base + sufixo, com a base cortada para caber; se
 * já existir, base + sufixo + _1, _2... (com a base mais curta quando preciso). Termina em no máximo taken.size + 1 tentativas.
 */
export function uniqueName(base, taken, suffix = '') {
  const cut = (room) => { let out = ''; for (const ch of base) { if (out.length + ch.length > room) break; out += ch; } return out; };
  for (let k = 0; k <= taken.size; k++) {
    const tail = k === 0 ? '' : `_${k}`;
    const name = cut(Math.max(1, 63 - suffix.length - tail.length)) + suffix + tail;
    if (!taken.has(name)) { taken.add(name); return name; }
  }
  throw new Error('uniqueName: sem candidato livre'); // inalcançável: há mais candidatos distintos que nomes usados
}

export const isTable = (value) => value !== null && typeof value === 'object' && value.type === 'table';

// Timetable (etapa H, fn-timetable.js): uma tabela cuja PRIMEIRA variável é o tempo, em segundos (real, uma coluna, finito), marcada
// com `timetable: true`. Seleção, troca de variável, junção horizontal e empilhamento mantêm a marca enquanto o tempo continua
// sendo a primeira variável.
export const isTimetable = (value) => isTable(value) && value.timetable === true;
/** Marca a tabela como timetable, conferindo o tempo; devolve a mesma tabela. */
export function asTimetable(t) {
  const time = t.cols ? t.columns[0] : null;
  const m = typeof time === 'number' ? null : time;
  const ok = time !== null && (typeof time === 'number' ? Number.isFinite(time) : isMatrix(m) && !m.im && !m.logical && m.cols === 1 && m.re.every(Number.isFinite));
  if (!ok) fail('timetableTime', { name: t.names[0] ?? '' });
  t.timetable = true;
  return t;
}

export function nameList(items) {
  checkCount(items.length);
  if (items.some(x => typeof x !== 'string')) fail('tableNames');
  return { type: 'cell', rows: 1, cols: items.length, items: items.slice() };
}

export function tableFromArgs(args, hints = []) {
  if (args.at(-2) === 'VariableNames') {
    const names = cellTexts(args.at(-1));
    if (!names) fail('tableNames');
    return makeTable(names, args.slice(0, -2));
  }
  return makeTable(args.map((_, i) => hints[i] || 'Var' + (i + 1)), args);
}



function checkCount(n) {
  if (!Number.isSafeInteger(n) || n > limits.maxElements) {
    fail('matrixTooLarge', { n, mb: Math.round(n * 8 / 1e6), limit: limits.maxElements });
  }
}

// ---- kinds of variable ------------------------------------------------------------------------------------------------------------
const isRecords = (v) => isStruct(v) && (v.rows === 1 || v.cols === 1 || v.elems.length === 0);
/** Rows of a variable: a struct array counts its records (1×N or N×1), everything else its first dimension. */
export function columnHeight(v) { return isStruct(v) ? v.elems.length : sizeOf(v)[0]; }
export function columnKind(v) {
  if (typeof v === 'number' || typeof v === 'boolean' || isMatrix(v)) return 'num';
  if (isCell(v)) return 'cell';
  if (isRecords(v)) return 'struct';
  return null;
}
export function columnCost(v) {
  if (isCell(v)) return v.items.length;
  if (isStruct(v)) return v.elems.length * Math.max(1, v.fields.length);
  const [r, c] = sizeOf(v);
  return r * c * (isMatrix(v) && v.im ? 2 : 1);
}

/** Variables named by a text or a cell of texts (T(:, 'L'), T(:, {'L','C'})): zero-based positions, or null for other subscripts. */
export function tableVariables(table, sub) {
  const names = typeof sub === 'string' ? [sub] : cellTexts(sub);
  if (!names) return null;
  return names.map((name) => { const i = table.names.indexOf(name); if (i < 0) fail('tableNames', { name }); return i; });
}

/**
 * Build a value from columns, dropping exclusive buffer ownership. `descriptions` (optional, one text per variable) are kept as
 * T.Properties.VariableDescriptions: readtable stores the original header of a renamed variable there.
 */
export function makeTable(names, columns, height = columns.length ? columnHeight(columns[0]) : 0, descriptions = null) {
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
    if (!columnKind(value)) fail('tableSchema');
    if (columnHeight(value) !== height) fail('tableHeight');
    total += columnCost(value);
    checkCount(total);
  }
  for (const value of columns) if (isMatrix(value)) value.owner = null;
  const t = { type: 'table', rows: height, cols: names.length, names: names.slice(), columns: columns.slice() };
  if (descriptions && descriptions.length === names.length && descriptions.some((d) => typeof d === 'string' && d !== '')) t.descriptions = descriptions.map((d) => (typeof d === 'string' ? d : ''));
  return t;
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
    count += table.rows ? Math.ceil(columnCost(column) / table.rows) * rows.length : 0;
    checkCount(count);
  }
  const columns = Array.from(variables, (j) => {
    const column = table.columns[j];
    if (isCell(column)) {
      const items = new Array(rows.length * column.cols);
      for (let c = 0; c < column.cols; c++) for (let r = 0; r < rows.length; r++) items[c * rows.length + r] = column.items[c * column.rows + rows[r]];
      return makeCell(rows.length, column.cols, items);
    }
    if (isStruct(column)) return makeStruct(column.fields, Array.from(rows, (r) => column.elems[r]), 1, rows.length);
    const src = toMatrix(column);
    const dst = makeMatrix(rows.length, src.cols, null, src.im ? true : null, src.logical);
    if (!rows.length) return dst;
    for (let c = 0; c < src.cols; c++) for (let r = 0; r < rows.length; r++) {
      const from = c * src.rows + rows[r], to = c * rows.length + r;
      dst.re[to] = src.re[from];
      if (src.im) dst.im[to] = src.im[from];
    }
    return canon(dst);
  });
  const out = makeTable(Array.from(variables, (j) => table.names[j]), columns, rows.length, table.descriptions ? Array.from(variables, (j) => table.descriptions[j]) : null);
  return table.timetable && variables[0] === 0 ? asTimetable(out) : out;
}

/** Return a table with one variable replaced or appended. */
export function withTableColumn(table, name, value) {
  const names = table.names.slice(), columns = table.columns.slice(), descriptions = table.descriptions?.slice() ?? null;
  const i = names.indexOf(name);
  if (i < 0) { names.push(name); columns.push(value); descriptions?.push(''); }
  else columns[i] = value;
  const out = makeTable(names, columns, table.rows, descriptions);
  return table.timetable ? asTimetable(out) : out;
}

/** Concatenate numeric tables, validating the full result before allocating buffers. */
export function concatTables(tables, direction) {
  if (!tables.length || tables.some((v) => !isTable(v))) fail('tableSchema');
  if (tables.length === 1) return tables[0];
  if (direction === 'h') {
    const height = tables[0].rows;
    if (tables.some((t) => t.rows !== height)) fail('tableHeight');
    const descriptions = tables.some((t) => t.descriptions) ? tables.flatMap((t) => t.descriptions ?? t.names.map(() => '')) : null;
    const out = makeTable(tables.flatMap((t) => t.names), tables.flatMap((t) => t.columns), height, descriptions);
    return tables[0].timetable ? asTimetable(out) : out;
  }
  if (direction !== 'v') fail('tableSchema');
  const first = tables[0];
  let height = 0, total = 0;
  for (const t of tables) {
    if (t.cols !== first.cols || t.names.some((n, i) => n !== first.names[i])) fail('tableSchema');
    height += t.rows;
    for (let i = 0; i < t.cols; i++) {
      const x = first.columns[i], y = t.columns[i], kind = columnKind(x);
      if (kind !== columnKind(y)) fail('tableSchema');
      if (kind === 'cell' && x.cols !== y.cols) fail('tableSchema');
      if (kind === 'struct' && (x.fields.length !== y.fields.length || x.fields.some((f, k) => f !== y.fields[k]))) fail('tableSchema');
      if (kind === 'num') {
        const a = toMatrix(x), b = toMatrix(y);
        if (a.cols !== b.cols || a.logical !== b.logical || !!a.im !== !!b.im) fail('tableSchema');
      }
      total += columnCost(y);
      checkCount(total);
    }
  }
  checkCount(height);
  const columns = first.columns.map((v, i) => {
    if (isCell(v)) return cellConcat(tables.map((t) => t.columns[i]), 'v');
    if (isStruct(v)) return makeStruct(v.fields, tables.flatMap((t) => t.columns[i].elems), 1, height);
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
  const out = makeTable(first.names, columns, height, first.descriptions ?? null);
  return tables.every((t) => t.timetable) ? asTimetable(out) : out;
}
