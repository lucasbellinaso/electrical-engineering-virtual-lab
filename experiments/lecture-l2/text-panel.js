import { isLectureTextBox, LECTURE_MARK_SIGNS, LECTURE_TEXT_BLOCKS, toggleLectureMark } from '../../assets/js/lecture/text.js';
import { lectureBoxType, lectureLinePrefix, lectureTextFields, setBoxType, setLectureTextField } from '../../assets/js/lecture/text-box.js';
import { richLinesOf } from '../../assets/js/lecture/rich-text.js';
import { lectureNodeAt } from '../../assets/js/lecture/editor-state.js';
import { lectureEquations } from '../../assets/js/lecture/math.js';
import { strokeIcon } from '../../assets/js/ui/icons.js?v=1.1.183';
import { makeElement } from './canvas.js';
import { applyListAction, createListKeys } from './list-keys.js';
import { LIST_ACTIONS, markOfKey, RICH_MARKS } from './rich-edit.js';

const FORMATS = [
  ...RICH_MARKS.map(name => [name]), ['code', '</>', '`', '`'], ['sub', 'x₂'], ['sup', 'x²'], ['math', '∑', '$', '$'], ['link', '🔗', '[', '](https://)', 'k'],
];

/** Text fields of the selected object: Markdown with buttons, over the nodes of the native format. */
export function createTextPanel({ label, math, edit, endGroup, labeledInput, bindLive }) {
  function apply(field, [name, , before, after]) {
    const { selectionStart: start, selectionEnd: end, value } = field;
    if (Object.hasOwn(LECTURE_MARK_SIGNS, name)) {
      const next = toggleLectureMark(value, start, end, name, { ...(field.dataset.kind === 'box' ? { prefix: lectureLinePrefix } : {}), word: label('format-word') });
      field.focus();
      field.value = next.value;
      field.setSelectionRange(next.start, next.end);
      endGroup();
      field.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    const chosen = value.slice(start, end) || label('format-word');
    field.focus();
    field.setRangeText(before + chosen + after, start, end);
    // The address is what is missing in a link. In the others, the text.
    const from = name === 'link' ? start + before.length + chosen.length + 2 : start + before.length;
    field.setSelectionRange(from, name === 'link' ? from + 8 : from + chosen.length);
    endGroup();
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function mathStatus(panel, content) {
    const box = makeElement('p', 'math-error');
    box.setAttribute('role', 'status');
    box.hidden = true;
    panel.append(box);
    let version = 0;
    return async next => {
      const current = ++version;
      const results = await Promise.all(lectureEquations({ slides: [{ objects: [{ content: next ?? content }] }] }).map(math.request));
      if (current !== version) return;
      const failed = results.find(({ error }) => error);
      box.hidden = !failed;
      box.textContent = failed ? `${label('math-error')} ${failed.error}` : '';
    };
  }

  return (panel, object, cellPath, find) => {
    const { content } = object;
    const isTable = content.tag === 'table';
    if (isTable && cellPath === null) {
      panel.append(makeElement('p', 'hint', label('table-hint')));
      return;
    }
    if (isLectureTextBox(content) && richLinesOf(content)) {
      // The type of all the lines. The buttons below change some of them.
      const field = makeElement('label');
      const select = makeElement('select');
      select.dataset.field = 'kind';
      const now = lectureBoxType(content);
      if (!now) select.add(new Option(label('kind-mixed'), '', true, true));
      for (const type of LECTURE_TEXT_BLOCKS) select.add(new Option(label(`kind-${type}`), type, false, type === now));
      select.addEventListener('change', () => { if (select.value) edit(draft => setBoxType(find(draft, object.id).content, select.value)); });
      field.append(makeElement('span', '', label('kind')), select);
      panel.append(field);
    }

    const path = cellPath ?? [];
    const fields = lectureTextFields(lectureNodeAt(content, path), path);
    let last = null;
    const formatted = fields.some(({ kind }) => kind === 'inline' || kind === 'box');
    if (formatted) {
      const tools = makeElement('div', 'text-tools');
      tools.setAttribute('role', 'group');
      tools.setAttribute('aria-label', label('format'));
      for (const format of FORMATS) {
        const button = makeElement('button', '', format[1] ?? '');
        if (!format[1]) button.append(makeElement(format[0], '', label(`sign-${format[0]}`)));
        button.type = 'button';
        button.dataset.format = format[0];
        button.title = label(`format-${format[0]}`);
        button.setAttribute('aria-label', button.title);
        button.addEventListener('pointerdown', event => event.preventDefault());
        button.addEventListener('click', () => { if (last) apply(last, format); });
        tools.append(button);
      }
      panel.append(tools);
    }
    let lastList = null;
    if (fields.some(({ kind }) => kind === 'box')) {
      const tools = makeElement('div', 'text-tools');
      tools.setAttribute('role', 'group');
      tools.setAttribute('aria-label', label('list-tools'));
      for (const [action, icon] of LIST_ACTIONS) {
        const button = makeElement('button');
        button.type = 'button';
        button.dataset.list = action;
        button.title = label(`list-${action}`);
        button.setAttribute('aria-label', button.title);
        button.append(strokeIcon(icon, { className: 'tool-icon' }));
        button.addEventListener('pointerdown', event => event.preventDefault());
        button.addEventListener('click', () => {
          if (!lastList) return;
          lastList.focus();
          applyListAction(lastList, action);
          endGroup();
        });
        tools.append(button);
      }
      panel.append(tools);
    }
    const inputs = [];
    let report;
    fields.forEach((item, index) => {
      const name = label(isTable ? 'cell' : item.kind === 'code' ? 'code' : 'text');
      const { field, element } = labeledInput(fields.length > 1 ? `${name} ${index + 1}` : name, item.value,
        { key: `text-${index + 1}`, rows: Math.min(12, Math.max(item.kind === 'box' ? 4 : 2, item.value.split('\n').length + 1, Math.ceil(item.value.length / 32))) });
      element.dataset.kind = item.kind;
      if (item.kind === 'box') {
        lastList ??= element;
        element.addEventListener('focus', () => { lastList = element; });
        element.addEventListener('keydown', createListKeys(element));
      }
      if (isTable) element.dataset.cellInput = '';
      if (item.kind === 'code') element.spellcheck = false;
      if (item.kind === 'inline' || item.kind === 'box') {
        last ??= element;
        element.addEventListener('focus', () => { last = element; });
        element.addEventListener('keydown', event => {
          const mark = markOfKey(event);
          const command = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey;
          const format = FORMATS.find(([name, , , , shortcut]) => name === mark || (command && shortcut === event.key.toLowerCase()));
          if (!format) return;
          event.preventDefault();
          apply(element, format);
        });
      }
      bindLive(element, `${object.id}:${item.path.join('.')}`, (draft, next) => {
        const target = find(draft, object.id).content;
        setLectureTextField(target, item, next);
        void report(target);
      });
      inputs.push(field);
    });
    panel.append(...inputs);
    report = mathStatus(panel, content);
    void report();
    if (lastList) panel.append(makeElement('p', 'hint', label('list-hint')));
    if (formatted) panel.append(makeElement('p', 'hint', label('format-hint')));
  };
}
