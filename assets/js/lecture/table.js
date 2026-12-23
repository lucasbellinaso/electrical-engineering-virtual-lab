// Tables of the native format: format attributes, rows, columns and drawing. A cell is given by its path in the table: [section, row, cell].
import { isLectureColor, LECTURE_FILL_COLORS, lectureInkOver } from './fill.js';
import { LECTURE_STYLE_ATTRIBUTES } from './font.js';

export const LECTURE_TABLE_OPTIONS = Object.freeze({
  borders: Object.freeze(['all', 'outer', 'inner', 'horizontal', 'rules', 'none']),
  'stroke-width': Object.freeze(['1', '2', '3', '4', '6']),
});
export const LECTURE_TABLE_DEFAULTS = Object.freeze({ borders: 'all', stroke: 'line', 'stroke-width': '1' });
export const LECTURE_TABLE_ATTRIBUTES = Object.freeze([...Object.keys(LECTURE_TABLE_DEFAULTS).map(name => `data-${name}`), 'data-columns']);
const SPANS = Object.freeze(['colspan', 'rowspan']);
export const LECTURE_VERTICAL = Object.freeze(['top', 'middle', 'bottom']);
/** Color behind a cell, place of its text in the height and what it joins. */
export const LECTURE_CELL_ATTRIBUTES = Object.freeze(['data-fill', 'data-valign', ...SPANS]);
export const LECTURE_ROW_ATTRIBUTES = Object.freeze(['data-height']);
/** A joined cell takes at most this number of columns or rows. */
export const LECTURE_SPAN_MAX = 100;
/** The narrowest column and the limits of a row, in units of the slide. A row is never lower than its text. */
export const LECTURE_COLUMN_MIN = 24;
export const LECTURE_ROW_RANGE = Object.freeze([1, 2000]);

const empty = (tag = 'td', attrs = {}) => ({ tag, attrs: { ...attrs }, children: [] });
/** A new cell beside another one has its look, but not its role as a heading. */
const looks = ({ attrs }) => Object.fromEntries([...LECTURE_STYLE_ATTRIBUTES, 'data-fill', 'data-valign'].filter(name => attrs[name]).map(name => [name, attrs[name]]));
const isHeader = row => row.children.length > 0 && row.children.every(({ tag }) => tag === 'th');
const rowsOf = table => table.children.filter(({ tag }) => tag !== 'caption').flatMap(section => section.children);
const round = value => Math.round(value * 100) / 100;
const spanOf = (node, name) => { const value = Number(node.attrs[name] ?? 1); return Number.isInteger(value) && value > 0 ? Math.min(value, LECTURE_SPAN_MAX) : 1; };

/**
 * Places of the cells, as the browser gives them: { rows, columns, cells, slots, problem }. `slots[row][column]` is the cell that is there,
 * { node, path, row, column, rows, columns }, or nothing after the end of a short row. `problem` is a joined cell that does not fit.
 */
export function lectureGrid(table) {
  const [rows, cells, slots] = [[], [], []];
  let [columns, problem] = [0, null];
  table.children.forEach((owner, section) => {
    if (owner.tag === 'caption') return;
    const end = rows.length + owner.children.length;
    owner.children.forEach((node, at) => {
      const row = rows.push({ node, owner }) - 1;
      const line = slots[row] ??= [];
      let column = 0;
      node.children.forEach((item, index) => {
        while (line[column]) column++;
        const cell = { node: item, path: [section, at, index], row, column, rows: spanOf(item, 'rowspan'), columns: spanOf(item, 'colspan') };
        if (row + cell.rows > end) { problem ??= { name: 'rowspan', message: 'Uma célula mesclada não passa do cabeçalho para o corpo nem do fim da tabela.' }; cell.rows = end - row; }
        for (let x = 1; x < cell.columns; x++) if (line[column + x]) { problem ??= { name: 'colspan', message: 'Duas células mescladas ocupam o mesmo lugar.' }; cell.columns = x; }
        for (let y = 0; y < cell.rows; y++) for (let x = 0; x < cell.columns; x++) (slots[row + y] ??= [])[column + x] = cell;
        cells.push(cell);
        column += cell.columns;
        columns = Math.max(columns, column);
      });
    });
  });
  return { rows, columns, cells, slots, problem };
}
const columnsOf = table => lectureGrid(table).columns;

/** Returns null or { name, message } for the first invalid attribute of a table, of a row or of a cell. The cells of a table are checked before it. */
export function lectureTableProblem({ tag, attrs, children }) {
  const colors = `Use uma cor do tema (${LECTURE_FILL_COLORS.join(', ')})`;
  if (tag === 'tr') {
    const height = attrs['data-height'];
    const [low, high] = LECTURE_ROW_RANGE;
    return height === undefined || (/^\d{1,4}(?:\.\d{1,2})?$/.test(height) && height >= low && height <= high) ? null : { name: 'data-height', message: `Use um número de ${low} a ${high}.` };
  }
  if (tag !== 'table') {
    const { 'data-fill': fill, 'data-valign': valign } = attrs;
    if (fill !== undefined && fill !== 'none' && !isLectureColor(fill)) return { name: 'data-fill', message: `${colors}, none ou #rrggbb.` };
    if (valign !== undefined && !LECTURE_VERTICAL.includes(valign)) return { name: 'data-valign', message: `Use ${LECTURE_VERTICAL.join(', ')}.` };
    const span = SPANS.find(name => Object.hasOwn(attrs, name) && !(/^[1-9]\d{0,2}$/.test(attrs[name]) && attrs[name] <= LECTURE_SPAN_MAX));
    return span ? { name: span, message: `Use um número inteiro de 1 a ${LECTURE_SPAN_MAX}.` } : null;
  }
  for (const [name, values] of Object.entries(LECTURE_TABLE_OPTIONS)) {
    if (Object.hasOwn(attrs, `data-${name}`) && !values.includes(attrs[`data-${name}`])) return { name: `data-${name}`, message: `Use ${values.join(', ')}.` };
  }
  if (Object.hasOwn(attrs, 'data-stroke') && !isLectureColor(attrs['data-stroke'])) return { name: 'data-stroke', message: `${colors} ou #rrggbb.` };
  const { columns: count, problem } = lectureGrid({ children });
  if (problem) return problem;
  if (Object.hasOwn(attrs, 'data-columns')) {
    const parts = attrs['data-columns'].split(' ');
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

const writeHeight = ({ attrs }, height) => {
  if (height === null) delete attrs['data-height'];
  else attrs['data-height'] = String(round(Math.max(LECTURE_ROW_RANGE[0], Math.min(LECTURE_ROW_RANGE[1], height))));
};
/** Heights written in the rows, or null for the ones that follow their text. */
export const lectureRowHeights = table => rowsOf(table).map(({ attrs }) => attrs['data-height'] === undefined ? null : Number(attrs['data-height']));
/** Writes heights in slide units. A missing one is not changed, and null gives the choice back to the text. */
export function setLectureRows(table, heights) {
  rowsOf(table).forEach((row, at) => { if (heights[at] !== undefined) writeHeight(row, heights[at]); });
}
/** Heights that add up to `total` in the same proportion. A row that would be lower than its text keeps the height of the text. */
export function scaleLectureRows(heights, least, total) {
  const fixed = new Set();
  for (;;) {
    const free = heights.map((_, at) => at).filter(at => !fixed.has(at));
    const room = total - [...fixed].reduce((sum, at) => sum + least[at], 0);
    const sum = free.reduce((all, at) => all + heights[at], 0);
    const share = at => sum ? heights[at] / sum * room : 0;
    const tight = free.filter(at => share(at) < least[at]);
    if (!tight.length) return heights.map((_, at) => fixed.has(at) ? least[at] : share(at));
    for (const at of tight) fixed.add(at);
  }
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

const same = (a, b) => a.join() === b.join();
const pathAt = (table, node) => lectureGrid(table).cells.find(cell => cell.node === node)?.path ?? null;
/** Path of the cell in a place of the grid, or of the nearest one. */
function pathIn(table, row, column) {
  const { slots } = lectureGrid(table);
  const line = slots[Math.max(0, Math.min(row, slots.length - 1))];
  return (line[column] ?? line.findLast(cell => cell))?.path ?? null;
}

/**
 * Rectangle between two cells, both inside: { top, left, bottom, right, cells, grid }. A joined cell that is partly in it comes whole,
 * so the rectangle can be larger than what was asked.
 */
export function lectureArea(table, from, to = from, grid = lectureGrid(table)) {
  const ends = [from, to].map(path => grid.cells.find(cell => same(cell.path, path)));
  if (!ends[0] || !ends[1]) return null;
  const area = { top: Infinity, left: Infinity, bottom: -1, right: -1 };
  let cells = ends;
  for (let before = 0; cells.length !== before;) {
    before = cells.length;
    for (const cell of cells) {
      area.top = Math.min(area.top, cell.row); area.left = Math.min(area.left, cell.column);
      area.bottom = Math.max(area.bottom, cell.row + cell.rows - 1); area.right = Math.max(area.right, cell.column + cell.columns - 1);
    }
    cells = grid.cells.filter(cell => cell.row <= area.bottom && cell.row + cell.rows > area.top && cell.column <= area.right && cell.column + cell.columns > area.left);
  }
  return { ...area, cells, grid };
}
/** Cells of a part of the table: the chosen ones ('cell'), their whole rows or columns ('row', 'column') or all ('table'). */
export function lectureCellsIn(table, from, part, to = from) {
  const { top, left, bottom, right, cells, grid } = lectureArea(table, from, to);
  return (part === 'cell' ? cells : grid.cells.filter(cell => part === 'table'
    || (part === 'row' ? cell.row <= bottom && cell.row + cell.rows > top : cell.column <= right && cell.column + cell.columns > left))).map(({ node }) => node);
}
/** The cell beside another one, in the way of an arrow key, or null at the edge. */
export function lectureCellBeside(table, path, dx, dy) {
  const { slots, cells } = lectureGrid(table);
  const cell = cells.find(item => same(item.path, path));
  const [row, column] = [cell.row + (dy > 0 ? cell.rows : dy), cell.column + (dx > 0 ? cell.columns : dx)];
  return slots[row]?.[column]?.path ?? null;
}

/** The same grid with an ordinary cell in each empty place, ready to be changed. */
function fullGrid(table) {
  const grid = lectureGrid(table);
  grid.rows.forEach((_, row) => {
    for (let column = 0; column < grid.columns; column++) {
      if (grid.slots[row][column]) continue;
      const cell = { node: empty(), row, column, rows: 1, columns: 1 };
      grid.slots[row][column] = cell;
      grid.cells.push(cell);
    }
  });
  return grid;
}
/** Writes the rows and the cells back in the table, in their places. */
function writeGrid(table, { rows, cells }) {
  for (const owner of table.children) if (owner.tag !== 'caption') owner.children = rows.filter(row => row.owner === owner).map(({ node }) => node);
  rows.forEach(({ node }, at) => {
    node.children = cells.filter(({ row }) => row === at).sort((a, b) => a.column - b.column).map(cell => {
      for (const [name, value] of [['colspan', cell.columns], ['rowspan', cell.rows]]) {
        if (value > 1) cell.node.attrs[name] = String(value);
        else delete cell.node.attrs[name];
      }
      return cell.node;
    });
  });
  table.children = table.children.filter(({ tag, children }) => tag !== 'thead' || children.length);
}

const hasContent = ({ children }) => children.some(child => typeof child === 'string' ? child.trim() : true);
/** 'one' when there is nothing to join, 'heading' when the cells are in the heading and in the body, 'limit' when the joined cell would be too large, or null when they can be joined. */
export function lectureMergeProblem(table, from, to = from) {
  const { cells, top, bottom, grid } = lectureArea(table, from, to);
  const { left, right } = lectureArea(table, from, to, grid);
  return cells.length < 2 ? 'one' : grid.rows[top].owner !== grid.rows[bottom].owner ? 'heading'
    : Math.max(bottom - top, right - left) >= LECTURE_SPAN_MAX ? 'limit' : null;
}
/**
 * Joins the cells between two others. The texts are kept, one below the other in reading order, with the look of the first cell.
 * `heights` are the rows as they are now: a row that is left without cells of its own keeps its height.
 */
export function mergeLectureCells(table, from, to, heights = []) {
  if (lectureMergeProblem(table, from, to)) return from;
  const grid = fullGrid(table);
  const { top, left, bottom, right, cells } = lectureArea(table, from, to);
  const [first, ...others] = cells.map(({ node }) => grid.cells.find(cell => cell.node === node)).sort((a, b) => a.row - b.row || a.column - b.column);
  const texts = [first, ...others].map(({ node }) => node).filter(hasContent).map(({ children }) => children);
  first.node.children = texts.flatMap((children, at) => at ? [{ tag: 'br', attrs: {}, children: [] }, ...children] : children);
  Object.assign(first, { rows: bottom - top + 1, columns: right - left + 1 });
  // A short row had empty places here.
  grid.cells = grid.cells.filter(cell => cell === first || cell.row > bottom || cell.row < top || cell.column > right || cell.column < left);
  writeGrid(table, grid);
  for (let row = top; row <= bottom; row++) {
    if (heights[row] && !grid.cells.some(cell => cell.row === row && cell.rows === 1)) writeHeight(grid.rows[row].node, heights[row]);
  }
  return pathAt(table, first.node);
}
export const canSplitLectureCells = (table, from, to = from) => lectureArea(table, from, to).cells.some(({ rows, columns }) => rows * columns > 1);
/** Gives the joined cells of an area their places back. The text stays in the first one, and the others have its look. */
export function splitLectureCells(table, from, to = from) {
  const grid = fullGrid(table);
  const chosen = lectureArea(table, from, to).cells.map(({ node }) => node);
  const anchor = lectureArea(table, from).cells[0].node;
  for (const cell of grid.cells.filter(({ node }) => chosen.includes(node))) {
    const { node: { tag, attrs }, row, column, rows, columns } = cell;
    for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) {
      if (x || y) grid.cells.push({ node: empty(tag, { ...looks({ attrs }), ...(attrs.scope ? { scope: attrs.scope } : {}) }), row: row + y, column: column + x, rows: 1, columns: 1 });
    }
    Object.assign(cell, { rows: 1, columns: 1 });
  }
  writeGrid(table, grid);
  return pathAt(table, anchor);
}

export const hasLectureHeading = table => isHeader(rowsOf(table)[0] ?? { children: [] });
/** Makes the first row the heading of the table, with the rows that a joined cell ties to it, or ordinary rows again. Returns the new path of a cell. */
export function setLectureHeading(table, path, on) {
  if (on === hasLectureHeading(table)) return path;
  const { rows, cells } = lectureGrid(table);
  const chosen = path && cells.find(cell => same(cell.path, path)).node;
  let end = on ? 1 : Math.max(1, rows.filter(({ owner }) => owner.tag === 'thead').length);
  for (const cell of cells) if (cell.row < end) end = Math.max(end, cell.row + cell.rows);
  for (const { row, node } of cells) if (row < end) {
    node.tag = on ? 'th' : 'td';
    if (on) node.attrs.scope = 'col';
    else delete node.attrs.scope;
  }
  const lines = rows.map(({ node }) => node);
  const [head, body] = on ? [lines.slice(0, end), lines.slice(end)] : [[], lines];
  const part = (tag, children) => children.length ? [{ tag, attrs: {}, children }] : [];
  table.children = [...table.children.filter(({ tag }) => tag === 'caption'), ...part('thead', head), ...part('tbody', body)];
  return path && pathAt(table, chosen);
}

export const LECTURE_TABLE_ACTIONS = Object.freeze(['row-above', 'row-below', 'column-left', 'column-right', 'row-delete', 'column-delete']);

/** True when a new row or column would go inside a joined cell that already has the largest size. */
function growsTooMuch({ rows, cells }, { top, bottom, left, right }, action) {
  const [line, size] = action.startsWith('row') ? ['row', 'rows'] : ['column', 'columns'];
  let at = { 'row-above': top, 'row-below': bottom + 1, 'column-left': left, 'column-right': right + 1 }[action];
  // Below the heading, the new row is the first one of the body.
  if (line === 'row' && rows[action === 'row-below' ? bottom : top].owner.tag === 'thead') at = rows.filter(row => row.owner.tag === 'thead').length;
  return cells.some(cell => cell[line] < at && cell[line] + cell[size] > at && cell[size] >= LECTURE_SPAN_MAX);
}

/** False when the table would lose all its rows or columns, get a row above its heading or a joined cell over the largest size. */
export function canEditLectureTable(table, from, action, to = from) {
  const { top, bottom, left, right, grid } = lectureArea(table, from, to);
  if (action === 'row-delete') return bottom - top + 1 < grid.rows.length;
  if (action === 'column-delete') return right - left + 1 < grid.columns;
  if (!action.endsWith('delete') && growsTooMuch(grid, { top, bottom, left, right }, action)) return false;
  return action !== 'row-above' || !(grid.rows[top].owner.tag === 'thead' || (top === 0 && isHeader(grid.rows[0].node)));
}

/** What is left of the lines `start` to `start + size` without the ones from `low` to `high`: the new start and size. */
function without(start, size, low, high) {
  const gone = (from, to) => Math.max(0, Math.min(to, high + 1) - Math.max(from, low));
  return [start - gone(0, start), size - gone(start, start + size)];
}

/**
 * Inserts a row or a column beside the chosen cells, or deletes the ones where they are. A joined cell that is crossed grows or shrinks.
 * Returns the path of the cell to select.
 */
export function editLectureTable(table, from, action, to = from) {
  const grid = fullGrid(table);
  const { top, left, bottom, right } = lectureArea(table, from, to);
  const { rows, columns, slots } = grid;
  if (!action.endsWith('delete') && growsTooMuch(grid, { top, bottom, left, right }, action)) return from;
  const sizes = lectureColumns(table);
  if (action === 'column-delete') {
    for (const cell of grid.cells) [cell.column, cell.columns] = without(cell.column, cell.columns, left, right);
    grid.cells = grid.cells.filter(cell => cell.columns);
    if (sizes) setLectureColumns(table, sizes.filter((_, at) => at < left || at > right));
    writeGrid(table, grid);
    return pathIn(table, top, Math.min(left, columns - (right - left + 1) - 1));
  }
  if (action === 'row-delete') {
    for (const cell of grid.cells) [cell.row, cell.rows] = without(cell.row, cell.rows, top, bottom);
    grid.cells = grid.cells.filter(cell => cell.rows);
    const { owner } = rows[top];
    grid.rows = rows.filter((_, at) => at < top || at > bottom);
    writeGrid(table, grid);
    // The next row or, at the end of the same part, the one before.
    const after = grid.rows[top]?.owner === owner || !grid.rows[top - 1] || owner.tag === 'thead' ? top : top - 1;
    return pathIn(table, after, left);
  }
  if (action === 'column-left' || action === 'column-right') {
    const [at, near] = action === 'column-left' ? [left, left] : [right + 1, right];
    if (sizes) setLectureColumns(table, sizes.toSpliced(at, 0, sizes[near]));
    const crossed = grid.cells.filter(cell => cell.column < at && cell.column + cell.columns > at);
    const added = rows.map(({ node }, row) => {
      const { node: like } = slots[row][near];
      return { node: isHeader(node) || (!node.children.length && like.tag === 'th') ? empty('th', { ...looks(like), ...(like.attrs.scope ? { scope: like.attrs.scope } : {}) }) : empty('td', like.tag === 'td' ? looks(like) : {}), row, column: at, rows: 1, columns: 1 };
    }).filter(({ row }) => !crossed.includes(slots[row][at]));
    for (const cell of grid.cells) if (cell.column >= at) cell.column++;
    for (const cell of crossed) cell.columns++;
    grid.cells.push(...added);
    writeGrid(table, grid);
    return pathIn(table, top, at);
  }
  // A row below the heading is the first one of the body, with the cells of a common row.
  let { owner } = rows[action === 'row-below' ? bottom : top];
  let at = action === 'row-below' ? bottom + 1 : top;
  if (owner.tag === 'thead') {
    at = rows.filter(row => row.owner.tag === 'thead').length;
    owner = table.children.find(({ tag }) => tag === 'tbody');
    if (!owner) table.children.push(owner = { tag: 'tbody', attrs: {}, children: [] });
  }
  const heading = row => rows[row].owner.tag === 'thead' || isHeader(rows[row].node);
  const near = action === 'row-below' ? bottom : top;
  const model = heading(near) ? rows.findIndex((row, index) => row.owner === owner && !heading(index)) : near;
  const crossed = new Set(grid.cells.filter(cell => cell.row < at && cell.row + cell.rows > at));
  const added = [];
  for (let column = 0; column < columns; column++) {
    if (crossed.has(slots[at]?.[column])) continue;
    const like = slots[model]?.[column]?.node;
    added.push({ node: like ? empty(like.tag, { ...looks(like), ...(like.attrs.scope ? { scope: like.attrs.scope } : {}) }) : empty(), row: at, column, rows: 1, columns: 1 });
  }
  for (const cell of grid.cells) if (cell.row >= at) cell.row++;
  for (const cell of crossed) cell.rows++;
  const height = rows[model]?.node.attrs['data-height'];
  grid.rows = rows.toSpliced(at, 0, { node: { tag: 'tr', attrs: height ? { 'data-height': height } : {}, children: [] }, owner });
  grid.cells.push(...added);
  writeGrid(table, grid);
  return pathIn(table, at, left);
}

/**
 * Draws what the attributes of a table ask for: columns, rows, lines and colors. Can be called again after a change.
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
  for (const row of table.querySelectorAll('tr')) {
    const height = row.getAttribute('data-height');
    if (height) row.style.setProperty('height', `${height}px`);
    else row.style.removeProperty('height');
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
