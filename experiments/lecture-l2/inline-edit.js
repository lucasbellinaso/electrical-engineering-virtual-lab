import { lectureNodeAt } from '../../assets/js/lecture/editor-state.js';
import { lectureTextFields, setLectureTextField } from '../../assets/js/lecture/text.js';
import { createListKeys } from './list-keys.js';

/**
 * Text field over the slide, opened by a double click or Enter. It writes the same Markdown of the side panel.
 * With an equation, the field stays below the object, so the drawing can be followed while typing.
 */
export function createInlineEdit({ sheet, label, edit, endGroup, find, onClose }) {
  const field = document.createElement('textarea');
  field.className = 'inline-edit';
  field.hidden = true;
  sheet.append(field);
  let target = null;
  let closing = false;
  // An equation is drawn after the text changes, and the object grows or shrinks then.
  let observed = null;
  let listKeys = null;
  const observer = new ResizeObserver(() => { if (target) place(); });

  const elementOf = () => target.id === null ? sheet.querySelector('.sheet-title') : sheet.querySelector(target.cell
    ? `[data-object="${target.id}"] [data-cell='${JSON.stringify(target.cell)}']` : `[data-object="${target.id}"]`);

  function place() {
    const element = elementOf();
    if (!element) return;
    if (observed !== element) {
      observer.disconnect();
      observer.observe(observed = element);
    }
    const scale = sheet.getBoundingClientRect().width / sheet.offsetWidth;
    const [box, origin] = [element.getBoundingClientRect(), sheet.getBoundingClientRect()];
    const style = getComputedStyle(element);
    const width = Math.max(180, box.width / scale);
    field.style.setProperty('left', `${Math.min((box.x - origin.x) / scale, 950 - width)}px`);
    field.style.setProperty('top', `${((target.below ? box.bottom : box.y) - origin.y) / scale + (target.below ? 4 : 0)}px`);
    field.style.setProperty('width', `${width}px`);
    field.style.setProperty('font-size', target.below || target.kind === 'code' ? '18px' : style.fontSize);
    field.style.setProperty('font-weight', target.id === null ? '700' : '400');
    field.style.setProperty('height', '0');
    field.style.setProperty('height', `${Math.max(target.below ? 40 : box.height / scale, field.scrollHeight + 4)}px`);
  }

  function close(refocus) {
    if (!target || closing) return;
    closing = true;
    const { id } = target;
    target = null;
    observer.disconnect();
    observed = null;
    field.hidden = true;
    endGroup();
    onClose(id, refocus);
    closing = false;
  }

  field.addEventListener('input', () => {
    const { id, item, wrap } = target;
    const value = wrap ? `$$${field.value}$$` : field.value;
    if (id !== null || value.trim()) edit(draft => {
      if (id === null) find(draft).title = value;
      else setLectureTextField(find(draft, id).content, item, value);
    }, { group: `inline:${id ?? 'title'}:${item?.path.join('.') ?? ''}` });
    place();
  });
  field.addEventListener('keydown', event => {
    // The keys of the slide and of the editor do not apply while typing.
    event.stopPropagation();
    // Here Esc closes the field, so Tab only changes the level of a list.
    if (target.kind === 'list' && event.key !== 'Escape' && listKeys(event)) return;
    const enter = event.key === 'Enter' && (target.id === null || event.ctrlKey || event.metaKey);
    if (event.key === 'Escape' || enter) { event.preventDefault(); close(true); }
    else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); close(true); document.getElementById('save-lesson').click(); }
  });
  field.addEventListener('blur', () => close(false));
  for (const type of ['click', 'dblclick', 'pointerdown']) field.addEventListener(type, event => event.stopPropagation());

  return {
    get open() { return !!target; },
    title(value) {
      target = { id: null, below: false };
      field.setAttribute('aria-label', label('slide-title'));
      show(value);
    },
    /** Returns false when the content has more than one text field, which are edited in the side panel. */
    object(object, cell) {
      const path = cell ?? [];
      const fields = lectureTextFields(lectureNodeAt(object.content, path), path);
      if (fields.length !== 1 || (object.content.tag === 'table' && !cell)) return false;
      const [item] = fields;
      const equation = /^\$\$([\s\S]+)\$\$$/.exec(item.value);
      const wrap = item.kind === 'inline' && !!equation && !equation[1].includes('$$');
      target = { id: object.id, cell, item, wrap, kind: item.kind, below: item.kind !== 'code' && item.value.includes('$') };
      field.setAttribute('aria-label', wrap ? 'LaTeX' : label(item.kind === 'code' ? 'code' : 'text'));
      field.classList.toggle('is-code', wrap || item.kind === 'code');
      show(wrap ? equation[1] : item.value);
      return true;
    },
    place: () => { if (target) place(); },
  };

  function show(value) {
    listKeys = createListKeys(field);
    field.hidden = false;
    field.value = value;
    if (target.id === null) field.classList.remove('is-code');
    place();
    field.focus({ preventScroll: true });
    field.select();
  }
}
