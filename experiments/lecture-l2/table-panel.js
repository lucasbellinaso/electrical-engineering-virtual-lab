import {
  canEditLectureTable, canSplitLectureCells, hasLectureHeading, LECTURE_COLUMN_MIN, LECTURE_ROW_RANGE, LECTURE_TABLE_ACTIONS, LECTURE_TABLE_DEFAULTS, LECTURE_TABLE_OPTIONS, LECTURE_VERTICAL, lectureArea,
  lectureCellPaths, lectureCellsIn, lectureMergeProblem, lectureRowHeights, setLectureColumns, setLectureRows, shareLectureColumn,
} from '../../assets/js/lecture/table.js';
import { strokeIcon } from '../../assets/js/ui/icons.js?v=1.1.183';
import { makeElement } from './canvas.js';
import { createColorField } from './color-field.js';

const PARTS = ['cell', 'row', 'column', 'table'];

/**
 * Fields of a table. What is of the cells goes to the part chosen in "Apply to". `refresh()` shows the fields again, `change(action)` inserts or deletes rows and columns,
 * `setHeading(on)` makes the first row a heading, `join()` and `split()` change the chosen cells, and `widthsOf(id)` and `heightsOf(id)` give the
 * columns and the rows as they are on the slide. `end()` is the other end of several chosen cells, or null.
 */
export function createTablePanel({ label, edit, endGroup, labeledInput, say, refresh, change, setHeading, join, split, end, widthsOf, heightsOf }) {
  let part = 'cell';
  let owner = null;
  /** Cells of the draft that a change of format reaches. */
  const cells = (content, path) => path ? lectureCellsIn(content, path, part, end() ?? path) : lectureCellPaths(content).map(([section, row, cell]) => content.children[section].children[row].children[cell]);

  function panel(box, object, path, find) {
    if (owner !== object.id) [owner, part] = [object.id, 'cell'];
    const { content } = object;
    const { attrs } = content;
    const table = draft => find(draft, object.id).content;
    const reopen = name => box.querySelector(`[data-field="${name}"]`)?.focus();
    const section = (...parts) => { const element = makeElement('div', 'table-tools'); element.append(...parts); box.append(element); return element; };
    const choice = (name, options, value, write) => {
      const field = makeElement('label');
      const select = makeElement('select');
      select.dataset.field = `table-${name}`;
      for (const [id, text] of options) select.add(new Option(text, id, false, id === value));
      select.addEventListener('change', () => { write(select.value); reopen(`table-${name}`); });
      field.append(makeElement('span', '', label(`table-${name}`)), select);
      return field;
    };
    const button = (key, run, { icon, disabled = false } = {}) => {
      const element = makeElement('button', '', icon ? undefined : label(key));
      element.type = 'button';
      element.dataset.table = key;
      element.disabled = disabled;
      if (icon) {
        element.title = label(key);
        element.setAttribute('aria-label', element.title);
        element.append(strokeIcon(icon, { className: 'tool-icon' }));
      }
      element.addEventListener('click', () => { run(); box.querySelector(`[data-table="${key}"]:not(:disabled)`)?.focus(); });
      return element;
    };
    const attribute = (name, value, live) => {
      if (!live) endGroup();
      return edit(draft => {
        const { attrs: target } = table(draft);
        if (value === LECTURE_TABLE_DEFAULTS[name]) delete target[`data-${name}`];
        else target[`data-${name}`] = value;
      }, live ? { group: `${object.id}:table-${name}`, preserveFields: true } : {});
    };

    const to = path && (end() ?? path);
    if (path) {
      const problem = lectureMergeProblem(content, path, to);
      const actions = makeElement('div', 'text-tools');
      actions.setAttribute('role', 'group');
      actions.setAttribute('aria-label', label('table-structure'));
      actions.append(...LECTURE_TABLE_ACTIONS.map(action => button(`menu-${action}`, () => change(action), { icon: action, disabled: !canEditLectureTable(content, path, action, to) })));
      const joins = makeElement('div', 'table-columns');
      joins.append(button('menu-cells-join', join, { disabled: !!problem }), button('menu-cells-split', split, { disabled: !canSplitLectureCells(content, path, to) }));
      if (problem) joins.firstElementChild.title = label(`table-join-${problem}`);
      const parts = choice('part', PARTS.map(id => [id, label(`table-part-${id}`)].map((text, at) => at && id === 'cell' && end() ? label('table-part-cells').replace('{n}', String(lectureArea(content, path, to).cells.length)) : text)), part, value => { part = value; refresh(); });
      section(actions, joins, parts);
      if (problem === 'heading') section(makeElement('p', 'hint', label('table-join-heading')));
    } else section(makeElement('p', 'hint', label('table-hint')));

    const fills = new Set(cells(content, path).map(({ attrs: { 'data-fill': fill = 'theme' } }) => fill));
    section(createColorField({
      label, name: 'table-fill', title: label('table-fill'), value: fills.size > 1 ? null : [...fills][0], endGroup, reopen,
      extra: [['theme', label('text-theme')], ['none', label('shape-none')]],
      write(value, live) {
        if (!live) endGroup();
        edit(draft => {
          for (const cell of cells(table(draft), path)) {
            if (value === 'theme') delete cell.attrs['data-fill'];
            else cell.attrs['data-fill'] = value;
          }
        }, live ? { group: `${object.id}:table-fill`, preserveFields: true } : {});
      },
    }));

    const places = new Set(cells(content, path).map(({ attrs: { 'data-valign': place = 'middle' } }) => place));
    const vertical = makeElement('div', 'text-tools');
    vertical.setAttribute('role', 'group');
    vertical.setAttribute('aria-label', label('table-valign'));
    vertical.append(...LECTURE_VERTICAL.map(place => {
      const element = button(`valign-${place}`, () => {
        endGroup();
        edit(draft => {
          for (const { attrs: target } of cells(table(draft), path)) {
            if (place === 'middle') delete target['data-valign'];
            else target['data-valign'] = place;
          }
        });
      }, { icon: `valign-${place}` });
      element.setAttribute('aria-pressed', String(places.size === 1 && places.has(place)));
      return element;
    }));
    box.append(vertical);

    const heading = makeElement('label', 'check');
    const check = makeElement('input');
    check.type = 'checkbox';
    check.dataset.field = 'table-heading';
    check.checked = hasLectureHeading(content);
    check.addEventListener('change', () => { setHeading(check.checked); reopen('table-heading'); });
    heading.append(check, ` ${label('table-heading')}`);
    const lines = makeElement('div', 'dimensions');
    lines.append(createColorField({ label, name: 'table-stroke', title: label('table-stroke'), value: attrs['data-stroke'] ?? LECTURE_TABLE_DEFAULTS.stroke, endGroup, reopen,
      write: (value, live) => attribute('stroke', value, live) }),
    choice('stroke-width', LECTURE_TABLE_OPTIONS['stroke-width'].map(value => [value, value]), attrs['data-stroke-width'] ?? LECTURE_TABLE_DEFAULTS['stroke-width'], value => attribute('stroke-width', value)));
    section(heading, choice('borders', LECTURE_TABLE_OPTIONS.borders.map(id => [id, label(`borders-${id}`)]), attrs['data-borders'] ?? LECTURE_TABLE_DEFAULTS.borders, value => attribute('borders', value)), lines);

    // Sizes: of the column and of the row of the chosen cells, or of all of them.
    const widths = widthsOf(object.id);
    const heights = heightsOf(object.id);
    const total = widths.reduce((sum, size) => sum + size, 0);
    const chosen = path && lectureArea(content, path, to);
    const setColumns = sizes => { endGroup(); edit(draft => setLectureColumns(table(draft), sizes)); };
    const setRows = sizes => { endGroup(); edit(draft => setLectureRows(table(draft), sizes)); };
    const fields = makeElement('div', 'dimensions');
    const number = (name, now, low, high, read, write) => {
      const { field, element } = labeledInput(label(name), now, { type: 'number', key: name });
      [element.min, element.max] = [low, high];
      element.addEventListener('change', () => {
        const value = element.valueAsNumber;
        const next = value >= low && value <= high ? read(value) : null;
        if (next) { write(next); reopen(name); } else { say('error-layout', true); element.value = now; }
      });
      fields.append(field);
    };
    if (chosen && widths.length > 1) {
      // The same narrowest column as with the drag of the lines.
      const narrowest = Math.ceil(Math.min(LECTURE_COLUMN_MIN, widths[chosen.left]) / total * 1000) / 10;
      const widest = Math.round((100 - narrowest * (widths.length - 1)) * 10) / 10;
      number('table-width', Math.round(widths[chosen.left] / total * 1000) / 10, narrowest, widest, value => shareLectureColumn(widths, chosen.left, value, LECTURE_COLUMN_MIN), setColumns);
    }
    if (chosen) number('table-height', heights[chosen.top], ...LECTURE_ROW_RANGE, value => heights.map((_, at) => at >= chosen.top && at <= chosen.bottom ? value : undefined), setRows);
    const row = makeElement('div', 'table-columns');
    row.append(button('table-equal', () => setColumns(widths.map(() => 1)), { disabled: widths.length < 2 }), button('table-auto', () => setColumns(null), { disabled: !attrs['data-columns'] }),
      button('table-equal-rows', () => setRows(heights.map(() => Math.max(...heights))), { disabled: heights.length < 2 }),
      button('table-auto-rows', () => setRows(heights.map(() => null)), { disabled: lectureRowHeights(content).every(height => height === null) }));
    section(fields, row);
  }
  return { panel, cells };
}
