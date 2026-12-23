// Rows and columns of a table of the native format. A cell is given by its path in the table: [section, row, cell].
const empty = (tag = 'td', attrs = {}) => ({ tag, attrs: { ...attrs }, children: [] });
const isHeader = row => row.children.length > 0 && row.children.every(({ tag }) => tag === 'th');
const rowsOf = table => table.children.filter(({ tag }) => tag !== 'caption').flatMap(section => section.children);
const columnsOf = table => Math.max(...rowsOf(table).map(row => row.children.length));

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
    for (const line of rowsOf(table)) {
      const model = line.children[Math.min(cell, line.children.length - 1)];
      line.children.splice(at, 0, isHeader(line) ? empty('th', model.attrs) : empty());
    }
    return [section, row, Math.min(at, part.children[row].children.length - 1)];
  }
  if (action === 'column-delete') {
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
