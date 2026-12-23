import {
  canEditLectureTable, hasLectureHeading, LECTURE_COLUMN_MIN, LECTURE_TABLE_ACTIONS, LECTURE_TABLE_DEFAULTS, LECTURE_TABLE_OPTIONS, lectureCellsIn, setLectureColumns, shareLectureColumn,
} from '../../assets/js/lecture/table.js';
import { strokeIcon } from '../../assets/js/ui/icons.js?v=1.1.183';
import { makeElement } from './canvas.js';
import { createColorField } from './color-field.js';

const PARTS = ['cell', 'row', 'column', 'table'];

/**
 * Fields of a table. What is of the cells goes to the part chosen in "Apply to". `refresh()` shows the fields again, `change(action)` inserts or deletes rows and columns,
 * `setHeading(on)` makes the first row a heading, and `widthsOf(id)` gives the columns as they are on the slide.
 */
export function createTablePanel({ label, edit, endGroup, labeledInput, say, refresh, change, setHeading, widthsOf }) {
  let part = 'cell';
  let owner = null;
  const partOf = path => path ? part : 'table';
  /** Cells of the draft that a change of format reaches. */
  const cells = (content, path) => lectureCellsIn(content, path ?? [0, 0, 0], partOf(path));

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

    if (path) {
      const actions = makeElement('div', 'text-tools');
      actions.setAttribute('role', 'group');
      actions.setAttribute('aria-label', label('table-structure'));
      actions.append(...LECTURE_TABLE_ACTIONS.map(action => button(`menu-${action}`, () => change(action), { icon: action, disabled: !canEditLectureTable(content, path, action) })));
      const parts = choice('part', PARTS.map(id => [id, label(`table-part-${id}`)]), part, value => { part = value; refresh(); });
      section(actions, parts);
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

    const widths = widthsOf(object.id);
    if (!widths || widths.length < 2) return;
    const total = widths.reduce((sum, size) => sum + size, 0);
    const setColumns = sizes => { endGroup(); edit(draft => setLectureColumns(table(draft), sizes)); };
    const row = makeElement('div', 'table-columns');
    row.append(button('table-equal', () => setColumns(widths.map(() => 1))), button('table-auto', () => setColumns(null), { disabled: !attrs['data-columns'] }));
    if (!path) { section(row); return; }
    const now = Math.round(widths[path[2]] / total * 1000) / 10;
    const { field, element } = labeledInput(label('table-width'), now, { type: 'number', key: 'table-width' });
    // The same narrowest column as with the drag of the lines.
    const narrowest = Math.ceil(Math.min(LECTURE_COLUMN_MIN, widths[path[2]]) / total * 1000) / 10;
    [element.min, element.max] = [narrowest, Math.round((100 - narrowest * (widths.length - 1)) * 10) / 10];
    element.addEventListener('change', () => {
      const next = shareLectureColumn(widths, path[2], element.valueAsNumber, LECTURE_COLUMN_MIN);
      if (next) { setColumns(next); reopen('table-width'); } else { say('error-layout', true); element.value = now; }
    });
    section(field, row);
  }
  return { panel, cells };
}
