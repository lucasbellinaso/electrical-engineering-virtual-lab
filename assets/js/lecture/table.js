// Tables of the native format: format attributes, rows, columns and drawing. A cell is given by its path in the table: [section, row, cell].
import { isLectureColor, LECTURE_FILL_COLORS, lectureInkOver } from './fill.js';
import { LECTURE_STYLE_ATTRIBUTES } from './font.js';

export const LECTURE_TABLE_OPTIONS = Object.freeze({
  borders: Object.freeze(['all', 'outer', 'inner', 'horizontal', 'rules', 'none']),
  'stroke-width': Object.freeze(['1', '2', '3', '4', '6']),
});
export const LECTURE_TABLE_DEFAULTS = Object.freeze({ borders: 'all', stroke: 'line', 'stroke-width': '1' });
export const LECTURE_TABLE_ATTRIBUTES = Object.freeze([...Object.keys(LECTURE_TABLE_DEFAULTS).map(name => `data-${name}`), 'data-columns']);
/** Color behind a cell. */
export const LECTURE_CELL_ATTRIBUTES = Object.freeze(['data-fill']);
/** The narrowest column, in units of the slide. */
export const LECTURE_COLUMN_MIN = 24;

const empty = (tag = 'td', attrs = {}) => ({ tag, attrs: { ...attrs }, children: [] });
/** A new cell beside another one has its look, but not its role as a heading. */
const looks = ({ attrs }) => Object.fromEntries([...LECTURE_STYLE_ATTRIBUTES, ...LECTURE_CELL_ATTRIBUTES].filter(name => attrs[name]).map(name => [name, attrs[name]]));
const isHeader = row => row.children.length > 0 && row.children.every(({ tag }) => tag === 'th');
const rowsOf = table => table.children.filter(({ tag }) => tag !== 'caption').flatMap(section => section.children);
const columnsOf = table => Math.max(0, ...rowsOf(table).map(row => row.children.length));
const round = value => Math.round(value * 100) / 100;

/** Returns null or { name, message } for the first invalid attribute of a table or of a cell. */
export function lectureTableProblem({ tag, attrs, children }) {
  const colors = `Use uma cor do tema (${LECTURE_FILL_COLORS.join(', ')})`;
  if (tag !== 'table') {
    const fill = attrs['data-fill'];
    return fill === undefined || fill === 'none' || isLectureColor(fill) ? null : { name: 'data-fill', message: `${colors}, none ou #rrggbb.` };
  }
  for (const [name, values] of Object.entries(LECTURE_TABLE_OPTIONS)) {
    if (Object.hasOwn(attrs, `data-${name}`) && !values.includes(attrs[`data-${name}`])) return { name: `data-${name}`, message: `Use ${values.join(', ')}.` };
  }
  if (Object.hasOwn(attrs, 'data-stroke') && !isLectureColor(attrs['data-stroke'])) return { name: 'data-stroke', message: `${colors} ou #rrggbb.` };
  if (Object.hasOwn(attrs, 'data-columns')) {
    const parts = attrs['data-columns'].split(' ');
    const count = columnsOf({ children });
    if (parts.length !== count || parts.some(part => !/^\d{1,4}(?:\.\d{1,4})?$/.test(part) || !Number(part))) {
      return { name: 'data-columns', message: `Informe ${count} larguras relativas positivas, uma por coluna, separadas por espaço.` };
    }
  }
  return null;
}

/** Relative widths written in the table, or null when the content decides. */
export const lectureColumns = ({ attrs }) => attrs['data-columns']?.split(' ').map(Number) ?? null;
/** Writes widths of any unit as percentages. null gives the choice back to the content. */
export function setLectureColumns(table, sizes) {
  if (!sizes) { delete table.attrs['data-columns']; return; }
  const total = sizes.reduce((sum, size) => sum + size, 0);
  table.attrs['data-columns'] = sizes.map(size => Math.max(.01, round(size / total * 100))).join(' ');
}
/** Moves the line between the column `index` and the next one. The others stay, and none gets narrower than `least`. */
export function moveLectureColumn(sizes, index, shift, least) {
  const [left, right] = [sizes[index], sizes[index + 1]];
  const [low, high] = [Math.min(0, least - left), Math.max(0, right - least)];
  const moved = Math.max(low, Math.min(high, shift));
  return sizes.with(index, left + moved).with(index + 1, right - moved);
}
/**
 * Gives a column a part of the table, in percent. The others share the rest as before. Returns null when it does not fit,
 * or when a column would get narrower than `least`, in the units of `sizes`. One that is narrower already can stay so.
 */
export function shareLectureColumn(sizes, index, percent, least = 0) {
  const total = sizes.reduce((sum, size) => sum + size, 0);
  const rest = total - sizes[index];
  if (sizes.length < 2 || !(percent >= 1 && percent <= 100 - (sizes.length - 1))) return null;
  const shares = sizes.map((size, at) => at === index ? percent : size / rest * (100 - percent));
  // The percentage of the field has one decimal place.
  return shares.some((share, at) => share * total / 100 < Math.min(least, sizes[at]) - total / 1000) ? null : shares;
}

/** An empty table. With more than one row, the first one is the heading. */
export function newLectureTable(rows, columns) {
  const line = make => ({ tag: 'tr', attrs: {}, children: Array.from({ length: columns }, make) });
  const heads = rows > 1 ? 1 : 0;
  return { tag: 'table', attrs: {}, children: [
    ...(heads ? [{ tag: 'thead', attrs: {}, children: [line(() => empty('th', { scope: 'col' }))] }] : []),
    { tag: 'tbody', attrs: {}, children: Array.from({ length: rows - heads }, () => line(() => empty())) },
  ] };
}

/** Paths of all the cells, in reading order. */
export const lectureCellPaths = table => table.children.flatMap(({ tag, children }, section) =>
  tag === 'caption' ? [] : children.flatMap((row, at) => row.children.map((_, cell) => [section, at, cell])));
/** The cell after or before another one, or null at the end of the table. */
export function nextLectureCell(table, path, step) {
  const paths = lectureCellPaths(table);
  return paths[paths.findIndex(item => item.join() === path.join()) + step] ?? null;
}
/** Cells of a part of the table: 'cell', 'row', 'column' or 'table'. */
export function lectureCellsIn(table, [section, row, cell], part) {
  return lectureCellPaths(table).filter(([a, b, c]) => part === 'table' || (part === 'column' ? c === cell : a === section && b === row && (part === 'row' || c === cell)))
    .map(([a, b, c]) => table.children[a].children[b].children[c]);
}

export const hasLectureHeading = table => isHeader(rowsOf(table)[0] ?? { children: [] });
/** Makes the first row the heading of the table, or an ordinary row again. Returns the new path of a cell. */
export function setLectureHeading(table, path, on) {
  if (on === hasLectureHeading(table)) return path;
  const place = path && lectureCellPaths(table).findIndex(item => item.join() === path.join());
  const [first] = rowsOf(table);
  for (const cell of first.children) {
    cell.tag = on ? 'th' : 'td';
    if (on) cell.attrs.scope = 'col';
    else delete cell.attrs.scope;
  }
  const captions = table.children.filter(({ tag }) => tag === 'caption');
  const [head, body] = ['thead', 'tbody'].map(name => table.children.filter(({ tag }) => tag === name).flatMap(({ children }) => children));
  const heads = on ? [first] : head.filter(row => row !== first);
  const rows = [...head, ...body].filter(row => !heads.includes(row));
  table.children = [...captions, ...(heads.length ? [{ tag: 'thead', attrs: {}, children: heads }] : []), ...(rows.length ? [{ tag: 'tbody', attrs: {}, children: rows }] : [])];
  return path && lectureCellPaths(table)[place];
}

export const LECTURE_TABLE_ACTIONS = Object.freeze(['row-above', 'row-below', 'column-left', 'column-right', 'row-delete', 'column-delete']);

/** False when the table would lose its last row or column, or get a row above its heading. */
export function canEditLectureTable(table, [section, row], action) {
  if (action === 'row-delete') return rowsOf(table).length > 1;
  if (action === 'column-delete') return columnsOf(table) > 1;
  return action !== 'row-above' || !(table.children[section].tag === 'thead' || (row === 0 && isHeader(table.children[section].children[0])));
}

/** Changes `table` and returns the path of the cell to select. */
export function editLectureTable(table, [section, row, cell], action) {
  const part = table.children[section];
  if (action === 'column-left' || action === 'column-right') {
    const at = cell + (action === 'column-right' ? 1 : 0);
    const sizes = lectureColumns(table);
    if (sizes) setLectureColumns(table, sizes.toSpliced(at, 0, sizes[cell]));
    for (const line of rowsOf(table)) {
      const model = line.children[Math.min(cell, line.children.length - 1)];
      // A file written by hand can have a row without cells: there is no neighbor to copy.
      line.children.splice(at, 0, isHeader(line) ? empty('th', model.attrs) : empty('td', model?.tag === 'td' ? looks(model) : {}));
    }
    return [section, row, Math.min(at, part.children[row].children.length - 1)];
  }
  if (action === 'column-delete') {
    const sizes = lectureColumns(table);
    if (sizes) setLectureColumns(table, sizes.toSpliced(cell, 1));
    for (const line of rowsOf(table)) line.children.splice(cell, 1);
    return [section, row, Math.max(0, Math.min(cell, part.children[row].children.length - 1))];
  }
  if (action === 'row-delete') {
    part.children.splice(row, 1);
    if (part.children.length) return [section, Math.min(row, part.children.length - 1), cell];
    if (part.tag === 'thead') table.children.splice(section, 1);
    const next = table.children.findIndex(item => item.tag !== 'caption' && item.children.length);
    return [next, 0, Math.min(cell, table.children[next].children[0].children.length - 1)];
  }
  // A row below the heading is the first one of the body, with the cells of a common row.
  if (part.tag === 'thead' && !table.children.some(({ tag }) => tag === 'tbody')) table.children.push({ tag: 'tbody', attrs: {}, children: [] });
  const body = part.tag === 'thead' ? table.children.findIndex(({ tag }) => tag === 'tbody') : section;
  const [target, at] = body !== section && body !== -1 ? [body, 0] : [section, row + (action === 'row-below' ? 1 : 0)];
  const origin = part.children[row];
  const model = isHeader(origin) ? table.children[target].children.find(line => !isHeader(line)) : origin;
  const cells = Array.from({ length: origin.children.length }, (_, index) => {
    const like = model?.children[index];
    return like ? empty(like.tag, like.attrs) : empty();
  });
  table.children[target].children.splice(at, 0, { tag: 'tr', attrs: {}, children: cells });
  return [target, at, cell];
}

/**
 * Draws what the attributes of a table ask for: columns, lines and colors. Can be called again after a change.
 * Its source is embedded in the saved file: it must not use anything outside its own body.
 */
export function drawLectureTable(table, inkOver) {
  const color = value => value[0] === '#' ? value : `var(--lecture-${value})`;
  table.querySelector(':scope > colgroup')?.remove();
  const columns = table.getAttribute('data-columns')?.split(' ').map(Number);
  if (columns) {
    const total = columns.reduce((sum, size) => sum + size, 0);
    const group = table.ownerDocument.createElement('colgroup');
    for (const size of columns) {
      const column = table.ownerDocument.createElement('col');
      column.style.setProperty('width', `${size / total * 100}%`);
      group.append(column);
    }
    const caption = table.querySelector(':scope > caption');
    if (caption) caption.after(group);
    else table.prepend(group);
  }
  const [stroke, weight] = ['data-stroke', 'data-stroke-width'].map(name => table.getAttribute(name));
  if (stroke) table.style.setProperty('--table-stroke', color(stroke));
  if (weight) table.style.setProperty('--table-weight', `${weight}px`);
  for (const cell of table.querySelectorAll(':is(th, td)[data-fill]')) {
    const fill = cell.getAttribute('data-fill');
    cell.style.setProperty('background-color', fill === 'none' ? 'transparent' : color(fill));
    if (fill !== 'none') cell.style.setProperty('color', inkOver(fill));
  }
}
export const paintLectureTable = table => drawLectureTable(table, lectureInkOver);
/** Source of a function (table) for the presentation engine. */
export const lectureTableSource = () => `table => (${drawLectureTable})(table, ${lectureInkOver})`;
