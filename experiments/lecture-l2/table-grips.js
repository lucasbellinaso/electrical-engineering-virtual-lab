import { LECTURE_COLUMN_MIN, lectureGrid, moveLectureColumn, paintLectureTable, scaleLectureRows } from '../../assets/js/lecture/table.js';
import { rotateLecturePoint } from '../../assets/js/lecture/placement.js';
import { snap } from '../../assets/js/editor/view/geometry.js?v=1.1.183';
import { makeElement } from './canvas.js';

/**
 * Lines between the columns and below the rows of the selected table, to be dragged, and the handle that takes more cells with a finger.
 * The keyboard has the width, the height and Shift with the arrows. `find()` is the view of the selected table, `area(view)` the chosen cells.
 * Sizes are in units of the slide.
 */
export function createTableGrips({ label, selection, point, skipClick, find, busy, area, onMove, onColumns, onRows, onExtend }) {
  const tableOf = view => view.element.querySelector(':scope > .object-content > table');
  const grips = [];
  let drag = null;
  const handle = makeElement('div', 'cell-handle');
  handle.hidden = true;
  handle.addEventListener('pointerdown', event => { event.preventDefault(); event.stopPropagation(); onExtend(event); });

  /** Positions of the lines between the columns, from the left of the table. A line that joined cells hide everywhere is put between its neighbors. */
  function edgesOf(view) {
    const table = tableOf(view);
    const { cells, columns } = lectureGrid(view.table);
    const elements = new Map([...table.querySelectorAll('[data-cell]')].map(element => [element.dataset.cell, element]));
    const edges = Array(columns + 1);
    for (const { path, column, columns: size } of cells) {
      const element = elements.get(JSON.stringify(path));
      edges[column] ??= element.offsetLeft;
      edges[column + size] ??= element.offsetLeft + element.offsetWidth;
    }
    for (let at = 1; at < columns; at++) {
      if (edges[at] !== undefined) continue;
      const next = edges.findIndex((edge, index) => index > at && edge !== undefined);
      edges[at] = edges[at - 1] + (edges[next] - edges[at - 1]) / (next - at + 1);
    }
    return edges;
  }
  function widths(view) {
    if (!view?.table) return null;
    const edges = edgesOf(view);
    return edges.slice(1).map((edge, at) => edge - edges[at]);
  }
  /** Rows as they are, the least that their text needs and what the object has beside them. */
  function measure(view) {
    const table = tableOf(view);
    const rows = [...table.rows];
    const read = () => rows.map(row => row.offsetHeight);
    const heights = read();
    const frame = view.element.offsetHeight - heights.reduce((sum, height) => sum + height, 0);
    const kept = rows.map(row => row.style.height);
    for (const row of rows) row.style.removeProperty('height');
    const least = read();
    rows.forEach((row, at) => { row.style.height = kept[at]; });
    return { heights, least, frame };
  }
  const plan = (view, { heights, least, frame }, height) => scaleLectureRows(heights, least, height - frame).map(value => Math.round(value * 100) / 100);
  function fit(view, rows, height) {
    const heights = plan(view, rows, height);
    [...tableOf(view).rows].forEach((row, at) => { row.style.height = `${heights[at]}px`; });
    return heights;
  }
  const restore = view => paintLectureTable(tableOf(view));

  /** Parts of the lines that are not inside a joined cell: { axis, index, from, to }, in columns and rows. */
  function partsOf({ slots, rows, columns }) {
    const parts = [];
    const add = (axis, index, count, open) => {
      for (let at = 0; at < count; at++) {
        if (!open(at)) continue;
        const from = at;
        while (at + 1 < count && open(at + 1)) at++;
        parts.push({ axis, index, from, to: at + 1 });
      }
    };
    for (let index = 0; index < columns - 1; index++) add('x', index, rows.length, row => !slots[row][index] || slots[row][index] !== slots[row][index + 1]);
    for (let index = 0; index < rows.length; index++) add('y', index, columns, column => !slots[index][column] || slots[index][column] !== slots[index + 1]?.[column]);
    return parts;
  }

  function place(view) {
    const grid = view?.table ? lectureGrid(view.table) : null;
    const parts = grid ? partsOf(grid) : [];
    while (grips.length > parts.length) grips.pop().remove();
    while (grips.length < parts.length) grips.push(makeGrip());
    handle.hidden = !grid;
    if (!grid) return;
    if (!handle.isConnected) selection.append(handle);
    const table = tableOf(view);
    const [left, top] = [view.element.clientLeft + table.offsetLeft, view.element.clientTop + table.offsetTop];
    const edges = edgesOf(view);
    const lines = [...table.rows];
    const topOf = row => row < lines.length ? lines[row].offsetTop : lines.at(-1).offsetTop + lines.at(-1).offsetHeight;
    parts.forEach(({ axis, index, from, to }, at) => {
      const grip = grips[at];
      Object.assign(grip.dataset, { axis, index });
      grip.title = label(axis === 'x' ? 'table-drag' : 'table-drag-row');
      const across = axis === 'x';
      grip.style.left = `${left + edges[across ? index + 1 : from]}px`;
      grip.style.top = `${top + topOf(across ? from : index + 1)}px`;
      grip.style.width = across ? '' : `${edges[to] - edges[from]}px`;
      grip.style.height = across ? `${topOf(to) - topOf(from)}px` : '';
      grip.toggleAttribute('data-active', drag?.axis === axis && drag.index === index);
    });
    const chosen = area(view);
    handle.hidden = !chosen;
    if (!chosen) return;
    handle.style.left = `${left + edges[chosen.right + 1]}px`;
    handle.style.top = `${top + topOf(chosen.bottom + 1)}px`;
  }

  function makeGrip() {
    const grip = makeElement('div', 'table-grip');
    grip.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0 || busy() || drag) return;
      event.preventDefault();
      event.stopPropagation();
      drag = { axis: grip.dataset.axis, index: Number(grip.dataset.index), pointer: event.pointerId, start: point(event), next: null };
      grip.setPointerCapture(event.pointerId);
    });
    // The open text keeps the focus.
    grip.addEventListener('mousedown', event => event.preventDefault());
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', event => { if (drag?.pointer === event.pointerId) finish(true); });
    for (const name of ['pointercancel', 'lostpointercapture']) grip.addEventListener(name, event => { if (drag?.pointer === event.pointerId) finish(false); });
    // Below the handles of the object, which are on the same border.
    selection.querySelector('.grip').before(grip);
    return grip;
  }
  function move(event) {
    if (drag?.pointer !== event.pointerId) return;
    const view = find();
    const now = point(event);
    const { [drag.axis]: way } = rotateLecturePoint({ x: now.x - drag.start.x, y: now.y - drag.start.y }, -(view.live?.rotation ?? 0));
    if (!drag.next && Math.abs(way) < 2) return;
    const shift = event.altKey ? way : snap(way, 4);
    const table = tableOf(view);
    if (drag.axis === 'x') {
      drag.sizes ??= widths(view);
      drag.next = moveLectureColumn(drag.sizes, drag.index, shift, LECTURE_COLUMN_MIN);
      table.setAttribute('data-columns', drag.next.join(' '));
      paintLectureTable(table);
    } else {
      drag.sizes ??= measure(view).heights;
      const row = table.rows[drag.index];
      row.style.height = `${Math.max(1, drag.sizes[drag.index] + shift)}px`;
      // The text can need more than what was asked.
      drag.next = drag.sizes.with(drag.index, row.offsetHeight);
    }
    onMove();
  }
  function finish(keep) {
    if (!drag) return;
    const { axis, index, sizes, next } = drag;
    drag = null;
    if (!next) return;
    skipClick();
    if (keep && next.some((size, at) => size !== sizes[at])) {
      if (axis === 'x') onColumns(next);
      else onRows(Object.assign([], { [index]: next[index] }));
      return;
    }
    const view = find();
    if (!view?.table) return;
    const table = tableOf(view);
    const written = view.table.attrs['data-columns'];
    if (written) table.setAttribute('data-columns', written);
    else table.removeAttribute('data-columns');
    paintLectureTable(table);
    onMove();
  }

  return { place, widths, measure, plan, fit, restore, cancel: () => finish(false), get dragging() { return !!drag; } };
}
