import { fontLectureSelection, isLectureTextBox, LECTURE_MARK_SIGNS, LECTURE_TEXT_BLOCKS, toggleLectureMark } from '../../assets/js/lecture/text.js';
import { lectureBoxType, lectureLineBounds, lectureTextFields, setBoxType, setLectureTextField, toggleBoxList } from '../../assets/js/lecture/text-box.js';
import { lectureAlignOf, lectureFontOf, richLinesOf, setLectureAlign, setLectureFont } from '../../assets/js/lecture/rich-text.js';
import { lectureNodeAt } from '../../assets/js/lecture/editor-state.js';
import { lectureEquations } from '../../assets/js/lecture/math.js';
import { strokeIcon } from '../../assets/js/ui/icons.js?v=1.1.183';
import { makeElement } from './canvas.js';
import { LECTURE_FONT_KEYS } from '../../assets/js/lecture/font.js';
import { createAlignChoice, createFontChoice } from './font-choice.js';
import { applyListAction, createListKeys } from './list-keys.js';
import { LIST_ACTIONS, markOfKey, RICH_MARKS } from './rich-edit.js';

const FORMATS = [
  ...RICH_MARKS.map(name => [name]), ['code', '</>', '`', '`'], ['sub', 'x₂'], ['sup', 'x²'], ['math', '∑', '$', '$'], ['link', '🔗', '[', '](https://)', 'k'],
];

/** Text fields of the selected object: Markdown with buttons, over the nodes of the native format. */
export function createTextPanel({ label, cells, math, edit, editSources, endGroup, labeledInput, bindLive }) {
  function apply(field, [name, , before, after]) {
    const { selectionStart: start, selectionEnd: end, value } = field;
    if (Object.hasOwn(LECTURE_MARK_SIGNS, name)) {
      const next = toggleLectureMark(value, start, end, name, { ...(field.dataset.kind === 'box' ? { bounds: lectureLineBounds } : {}), word: label('format-word') });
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

  /** Font, size and alignment of a text. `alignment` is what it has without a choice of its own. */
  function styleTools(content, alignment, { font, align }) {
    const tools = makeElement('div');
    const fonts = createFontChoice({ label, onChoose: font });
    fonts.show(Object.fromEntries(LECTURE_FONT_KEYS.map(key => [key, lectureFontOf(content, key)])));
    const row = makeElement('div', 'font-tools');
    row.append(...fonts.elements);
    const sides = createAlignChoice({ label, onChoose(value) { align(value); sides.show(value); } });
    const now = lectureAlignOf(content);
    sides.show(now === undefined ? alignment : now);
    const buttons = makeElement('div', 'text-tools');
    buttons.setAttribute('role', 'group');
    buttons.setAttribute('aria-label', label('align'));
    buttons.append(...sides.elements);
    tools.append(row, buttons);
    return tools;
  }

  /** Shortcuts of the marks in a field written with them. */
  function bindMarks(element) {
    element.addEventListener('keydown', event => {
      const mark = markOfKey(event);
      const command = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey;
      const format = FORMATS.find(([name, , , , shortcut]) => name === mark || (command && shortcut === event.key.toLowerCase()));
      if (!format || element.readOnly) return;
      event.preventDefault();
      apply(element, format);
    });
  }

  return { styleTools, bindMarks, panel: (panel, object, cellPath, find, alignment, several = false) => {
    const { content, generated } = object;
    const isTable = content.tag === 'table';
    const path = cellPath ?? [];
    // The font and the alignment reach the part of the table that was chosen.
    const targets = draft => { const target = find(draft, object.id).content; return cellPath && isTable ? cells(target, cellPath) : [lectureNodeAt(target, path)]; };
    let last = null;
    // A list or an alignment is of the lines of the field that is in use or, before that, of the whole object.
    let used = null;
    const onField = action => {
      if (!used) return false;
      used.focus();
      applyListAction(used, action);
      endGroup();
      return true;
    };
    if (content.tag !== 'pre') {
      panel.append(styleTools(lectureNodeAt(content, path), alignment, {
        font(key, value) {
          // On the selected part of the field or, without one, on the whole object.
          const [start, end] = [used?.selectionStart, used?.selectionEnd];
          const part = used && start !== end && (end < used.value.length || start > (used.dataset.kind === 'box' ? lectureLineBounds(used.value)[0] : 0));
          endGroup();
          if (!part) { edit(draft => { for (const target of targets(draft)) setLectureFont(target, key, value); }); return; }
          const next = fontLectureSelection(used.value, start, end, key, value, used.dataset.kind === 'box' ? lectureLineBounds : undefined);
          used.focus();
          used.value = next.value;
          used.setSelectionRange(next.start, next.end);
          used.dispatchEvent(new Event('input', { bubbles: true }));
          endGroup();
        },
        align(value) {
          endGroup();
          if (used?.dataset.kind !== 'box' || !onField(value)) edit(draft => { for (const target of targets(draft)) setLectureAlign(target, value); });
        },
      }));
    }
    if (generated) {
      const button = makeElement('button', '', label('edit-sources'));
      button.type = 'button';
      button.dataset.sources = '';
      button.addEventListener('click', editSources);
      panel.append(makeElement('p', 'hint', label('generated-hint')), button);
      return;
    }
    // Several cells have a format in common, and not a text.
    if (isTable && (cellPath === null || several)) return;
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

    const fields = lectureTextFields(lectureNodeAt(content, path), path);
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
    let hasBox = false;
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
          if (onField(action)) return;
          if (action === 'ul' || action === 'ol') edit(draft => { toggleBoxList(lectureNodeAt(find(draft, object.id).content, path), action); });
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
      element.addEventListener('focus', () => { used = element; });
      if (item.kind === 'box') {
        hasBox = true;
        element.addEventListener('keydown', createListKeys(element));
      }
      if (isTable) element.dataset.cellInput = '';
      if (item.kind === 'code') element.spellcheck = false;
      if (item.kind === 'inline' || item.kind === 'box') {
        last ??= element;
        element.addEventListener('focus', () => { last = element; });
        bindMarks(element);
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
    if (hasBox) panel.append(makeElement('p', 'hint', label('list-hint')));
    if (formatted) panel.append(makeElement('p', 'hint', label('format-hint')));
  } };
}
