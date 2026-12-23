import { lectureNodeAt } from '../../assets/js/lecture/editor-state.js';
import { lectureLoneEquation, lectureTextFields, setLectureTextField } from '../../assets/js/lecture/text-box.js';
import { readLectureStyle, writeLectureStyle } from '../../assets/js/lecture/font.js';
import { richLinesOf, richPlainText, setRichLines } from '../../assets/js/lecture/rich-text.js';
import { setLectureTitle } from '../../assets/js/lecture/slide-layout.js';
import { makeElement } from './canvas.js';
import { alignOfKey } from './font-choice.js';
import { createRichEdit } from './rich-edit.js';

/**
 * Editing over the slide, opened by a double click or Enter. Text boxes, cells and labels are edited as they look. A title, a block of code and an equation alone use a text field. With an equation, the field stays below the
 * object, so the drawing can be followed while typing.
 */
export function createInlineEdit({ sheet, label, math, edit, endGroup, find, onClose, onState, onAlign }) {
  const field = document.createElement('textarea');
  field.className = 'inline-edit';
  field.hidden = true;
  const rich = createRichEdit({ label, math, onChange: writeRich, onMove: () => { if (target) place(); }, onState });
  const layer = makeElement('div', 'rich-layer object-content');
  layer.append(rich.host);
  layer.hidden = rich.bar.hidden = true;
  sheet.append(field, layer, rich.bar);
  let target = null;
  let closing = false;
  // An equation is drawn after the text changes, and the object grows or shrinks then.
  let observed = null;
  // The double click that opens the text says which word is wanted.
  let point = null;
  sheet.addEventListener('dblclick', event => {
    point = { x: event.clientX, y: event.clientY };
    setTimeout(() => { point = null; });
  }, true);
  const observer = new ResizeObserver(() => { if (target) place(); });

  const elementOf = () => target.id === null ? sheet.querySelector('.sheet-title') : sheet.querySelector(target.cell
    ? `[data-object="${target.id}"] [data-cell='${JSON.stringify(target.cell)}']` : `[data-object="${target.id}"]`);
  const scaleOf = () => sheet.getBoundingClientRect().width / sheet.offsetWidth;

  function watch(element) {
    if (observed === element) return;
    observer.disconnect();
    observer.observe(observed = element);
  }

  function place() {
    const element = elementOf();
    if (!element) return;
    if (target.rich) { placeRich(element); return; }
    watch(element);
    const scale = scaleOf();
    const [box, origin] = [element.getBoundingClientRect(), sheet.getBoundingClientRect()];
    const style = getComputedStyle(element);
    const width = Math.max(180, box.width / scale);
    field.style.setProperty('left', `${Math.min((box.x - origin.x) / scale, 950 - width)}px`);
    field.style.setProperty('top', `${((target.below ? box.bottom : box.y) - origin.y) / scale + (target.below ? 4 : 0)}px`);
    field.style.setProperty('width', `${width}px`);
    field.style.setProperty('font-size', target.below || target.kind === 'code' ? '18px' : style.fontSize);
    field.style.setProperty('font-weight', target.id === null ? '700' : '400');
    if (target.id === null) field.style.setProperty('font-family', style.fontFamily);
    else field.style.removeProperty('font-family');
    field.style.setProperty('text-align', style.textAlign);
    field.style.setProperty('padding-top', '3px');
    field.style.setProperty('height', '0');
    // The text of a title stays at the height where the title shows it.
    const room = target.id === null ? box.height / scale - field.scrollHeight - 4 : 0;
    if (room > 0) field.style.setProperty('padding-top', `${3 + room * ({ center: .5, end: 1 }[style.alignContent] ?? 0)}px`);
    field.style.setProperty('height', `${Math.max(target.below ? 40 : box.height / scale, field.scrollHeight + 4)}px`);
  }

  /** The text on the slide is hidden, and the one being edited takes its place with the same look. */
  function placeRich(object) {
    const content = object.matches('[data-cell]') ? object : object.querySelector(':scope > .object-content').firstElementChild;
    const text = target.cell ? content : target.path.reduce((node, index) => node.childNodes[index], content);
    const shape = text.hasAttribute('data-shape');
    const inked = shape ? text.querySelector(':scope > .shape-label') ?? text : text;
    const element = shape ? inked : text;
    if (observed !== text) observed?.removeAttribute('data-editing');
    watch(text);
    for (const old of sheet.querySelectorAll('[data-editing]')) old.removeAttribute('data-editing');
    const scale = scaleOf();
    const [box, origin] = [text.getBoundingClientRect(), sheet.getBoundingClientRect()];
    const style = getComputedStyle(text);
    const set = (name, value) => layer.style.setProperty(name, value);
    // A turned object keeps its center: the editor takes the size before the rotation and turns with it.
    const turn = text.closest('.stage-object')?.style.rotate ?? '';
    const boxWidth = turn ? text.offsetWidth : box.width / scale;
    const boxHeight = turn ? text.offsetHeight : box.height / scale;
    set('left', `${(box.x + box.width / 2 - origin.x) / scale - boxWidth / 2}px`);
    set('top', `${(box.y + box.height / 2 - origin.y) / scale - boxHeight / 2}px`);
    set('width', `${boxWidth}px`);
    set('min-height', `${boxHeight}px`);
    set('rotate', turn || 'none');
    set('color', getComputedStyle(inked).color);
    for (const name of ['font-family', 'font-size', 'font-weight', 'font-style', 'text-align']) set(name, style.getPropertyValue(name));
    set('line-height', String(parseFloat(style.lineHeight) / parseFloat(style.fontSize) || 1.4));
    for (const side of ['top', 'right', 'bottom', 'left']) {
      set(`padding-${side}`, `${parseFloat(style.getPropertyValue(`padding-${side}`)) + parseFloat(style.getPropertyValue(`border-${side}-width`))}px`);
    }
    layer.toggleAttribute('data-middle', shape || !!target.cell);
    element.setAttribute('data-editing', '');
    // The buttons keep the size of the window, whatever the scale of the slide.
    const zoom = Math.max(1, 1 / scale);
    const { bar } = rich;
    bar.style.setProperty('scale', String(zoom));
    bar.style.setProperty('max-width', `${960 / zoom}px`);
    const [width, height] = [bar.offsetWidth * zoom, bar.offsetHeight * zoom];
    const top = (box.y - origin.y) / scale - height - 10;
    bar.style.setProperty('left', `${Math.max(0, Math.min((box.x - origin.x) / scale, 960 - width))}px`);
    bar.style.setProperty('top', `${top >= 0 ? top : layer.offsetTop + layer.offsetHeight + 10}px`);
  }

  function writeRich(lines, box) {
    if (!target?.rich) return;
    const { id, path } = target;
    edit(draft => {
      const content = lectureNodeAt(find(draft, id).content, [...(target.cell ?? []), ...path]);
      setRichLines(content, lines);
      writeLectureStyle(content, box);
    },
      { group: `inline:${id}:${JSON.stringify(target.cell)}` });
    place();
  }

  function close(refocus) {
    if (!target || closing) return;
    closing = true;
    const { id } = target;
    if (target.rich) rich.close();
    target = null;
    observer.disconnect();
    observed = null;
    for (const element of sheet.querySelectorAll('[data-editing]')) element.removeAttribute('data-editing');
    field.hidden = layer.hidden = rich.bar.hidden = true;
    endGroup();
    onClose(id, refocus);
    onState();
    closing = false;
  }

  field.addEventListener('input', () => {
    const { id, item, sign } = target;
    const value = sign + field.value + sign;
    // A title in the flow is never empty. In a layout, without text, its area is shown again.
    if (id !== null || value.trim() || target.clears) edit(draft => {
      if (id === null) setLectureTitle(find(draft), value);
      else setLectureTextField(find(draft, id).content, item, value);
    }, { group: `inline:${id ?? 'title'}:${item?.path.join('.') ?? ''}` });
    place();
  });

  function keydown(event) {
    // Presenting closes the text first. The other keys of the slide and of the editor do not apply while typing.
    if (event.key === 'F5') return;
    event.stopPropagation();
    if (event.isComposing) return;
    const command = event.ctrlKey || event.metaKey;
    const side = target.id === null && alignOfKey(event);
    if (side) { event.preventDefault(); onAlign(side); place(); return; }
    if (event.key === 'Escape' || (event.key === 'Enter' && (target.id === null || command))) { event.preventDefault(); close(true); }
    else if (command && !event.altKey && event.key.toLowerCase() === 's') {
      event.preventDefault();
      close(true);
      document.getElementById('save-lesson').click();
    } else if (event.currentTarget === rich.host && rich.key(event)) event.preventDefault();
  }
  const leave = event => {
    if (![layer, rich.bar].some(part => part.contains(event.relatedTarget))) close(false);
  };
  for (const part of [field, rich.host, rich.bar]) {
    part.addEventListener('keydown', keydown);
    part.addEventListener('focusout', leave);
    for (const type of ['click', 'dblclick', 'pointerdown']) part.addEventListener(type, event => event.stopPropagation());
  }
  layer.addEventListener('mousedown', event => {
    if (event.target === layer) { event.preventDefault(); rich.host.focus({ preventScroll: true }); }
  });

  return {
    get open() { return !!target; },
    /** Type of the chosen lines of the box that is open, null for a mixture, undefined without a box. */
    get listType() { return target?.rich ? rich.type : undefined; },
    list: type => rich.list(type),
    title(value, clears = false) {
      target = { id: null, below: false, sign: '', clears };
      field.setAttribute('aria-label', label('slide-title'));
      show(value);
    },
    /** Returns false when the content has more than one text, which are edited in the side panel. */
    object(object, cell) {
      if (object.content.tag === 'table' && !cell) return false;
      const base = cell ?? [];
      const node = lectureNodeAt(object.content, base);
      const fields = lectureTextFields(node, base);
      const [item] = fields;
      const equation = lectureLoneEquation(node);
      const sign = { inline: '$', display: '$$' }[equation?.attrs?.['data-math']] ?? '';
      if (!sign && item?.kind !== 'code') {
        const at = richLinesOf(node) || fields.length !== 1 ? base : item.path;
        const text = lectureNodeAt(object.content, at);
        const lines = richLinesOf(text);
        if (!lines) return false;
        openRich(object.id, cell, at.slice(base.length), lines, readLectureStyle(text));
        return true;
      }
      if (fields.length !== 1) return false;
      target = { id: object.id, cell, item, sign, kind: item.kind, below: !!sign };
      field.setAttribute('aria-label', sign ? 'LaTeX' : label('code'));
      field.classList.add('is-code');
      show(sign ? equation.children.join('') : item.value);
      return true;
    },
    place: () => { if (target) place(); },
  };

  function openRich(id, cell, path, lines, box) {
    const wanted = point;
    target = { id, cell, path, rich: true };
    rich.host.setAttribute('aria-label', label(cell ? 'cell' : 'text'));
    layer.hidden = rich.bar.hidden = false;
    rich.open(lines, box);
    place();
    // The sample text of a new object is there to be replaced.
    const text = richPlainText({ lines, start: { line: 0, offset: 0 }, end: { line: lines.length - 1, offset: undefined } });
    rich.select([label('added-text'), label('added-item')].includes(text) ? null : wanted);
  }

  function show(value) {
    field.hidden = false;
    field.value = value;
    if (target.id === null) field.classList.remove('is-code');
    place();
    field.focus({ preventScroll: true });
    field.select();
  }
}
