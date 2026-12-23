import {
  changeLectureShape, isLectureLine, LECTURE_SHAPE_DEFAULTS, LECTURE_SHAPE_DIRECTIONS, LECTURE_SHAPE_OPTIONS, LECTURE_SHAPE_RANGES, lectureShapeDirection,
} from '../../assets/js/lecture/shape.js';
import { makeElement } from './canvas.js';
import { createColorField } from './color-field.js';
import { shapeDirectionLabel } from './insert-gallery.js';

/** Fields of a shape or arrow. Defaults are not written to the file. */
export function createShapePanel({ label, edit, endGroup, labeledInput, bindLive, say }) {
  return (panel, object, find) => {
    const { attrs } = object.content;
    const read = name => attrs[`data-${name}`] ?? LECTURE_SHAPE_DEFAULTS[name];
    const line = isLectureLine(attrs['data-shape']);
    const write = (name, value, options) => edit(draft => {
      const target = find(draft, object.id).content.attrs;
      if (value === LECTURE_SHAPE_DEFAULTS[name]) delete target[`data-${name}`];
      else target[`data-${name}`] = value;
    }, options);
    const reopen = name => panel.querySelector(`[data-field="${name}"]`)?.focus();

    function choice(name, options, value, change) {
      const field = makeElement('label');
      const select = makeElement('select');
      select.dataset.field = name;
      for (const [id, text] of options) select.add(new Option(text, id, false, id === value));
      select.addEventListener('change', () => { change(select.value); reopen(name); });
      field.append(makeElement('span', '', label(`shape-${name}`)), select);
      return field;
    }
    const plain = (name, options = LECTURE_SHAPE_OPTIONS[name]) => choice(name,
      options.map(id => [id, label(`${name.startsWith('arrow') ? 'end' : name}-${id}`)]), read(name), value => write(name, value));

    const color = name => createColorField({
      label, name, title: label(`shape-${name}`), value: read(name), endGroup, reopen, extra: name === 'fill' ? [['none', label('shape-none')]] : [],
      write: (value, live) => write(name, value, live ? { group: `${object.id}:${name}`, preserveFields: true } : undefined),
    });

    function number(name, step) {
      const { field, element } = labeledInput(label(`shape-${name}`), read(name), { type: 'number', key: name });
      [element.min, element.max] = LECTURE_SHAPE_RANGES[name];
      element.step = step;
      element.addEventListener('change', () => {
        if (element.value && element.checkValidity()) write(name, String(element.valueAsNumber), { preserveFields: true });
        else { say('error-layout', true); element.value = read(name); }
      });
      return field;
    }

    // Dragged from 0 to 100%, as in the Canvas. The whole drag is one step of the history.
    function opacity() {
      const stored = () => Math.round(Number(read('opacity') ?? 1) * 100);
      const { field, element } = labeledInput(label('shape-opacity'), stored(), { type: 'range', key: 'opacity' });
      [element.min, element.max, element.step] = [0, 100, 1];
      element.value = stored();
      const shown = makeElement('output', 'range-value', `${element.value}%`);
      element.addEventListener('input', () => {
        shown.textContent = `${element.value}%`;
        element.setAttribute('aria-valuetext', shown.textContent);
        write('opacity', String(element.valueAsNumber / 100), { group: `${object.id}:opacity`, preserveFields: true });
      });
      element.addEventListener('change', endGroup);
      element.setAttribute('aria-valuetext', shown.textContent);
      field.classList.add('range-field');
      field.append(shown);
      return field;
    }

    const shape = attrs['data-shape'];
    const kinds = LECTURE_SHAPE_OPTIONS.shape.filter(id => isLectureLine(id) === line);
    const kind = choice('shape', kinds.map(id => [id, label(`shape-${id}`)]), shape, value => edit(draft => changeLectureShape(find(draft, object.id).content.attrs, value)));
    // The ends of a line are moved on the slide.
    const directions = line ? [] : LECTURE_SHAPE_DIRECTIONS[shape] ?? [];
    const pointing = directions.length ? [choice('direction', directions.map(id => [id, shapeDirectionLabel(label, shape, id)]), lectureShapeDirection(attrs), value => edit(draft => {
      const target = find(draft, object.id).content.attrs;
      if (value === directions[0]) delete target['data-direction'];
      else target['data-direction'] = value;
    }))] : [];
    panel.append(kind, ...pointing, color('stroke'), ...(line ? [] : [color('fill')]),
      plain('stroke-style', LECTURE_SHAPE_OPTIONS['stroke-style'].filter(id => !line || id !== 'none')));
    const numbers = makeElement('div', 'dimensions');
    numbers.append(number('stroke-width', '0.5'));
    if (attrs['data-shape'] === 'box') numbers.append(number('corner-radius', '1'));
    if (attrs['data-shape'] === 'arrow') numbers.append(plain('arrow-start'), plain('arrow-end'));
    panel.append(numbers, opacity());
    const { field, element } = labeledInput(label('shape-description'), attrs['aria-label'] ?? '', { key: 'description' });
    bindLive(element, `${object.id}:description`, (draft, value) => {
      const target = find(draft, object.id).content.attrs;
      if (value.trim()) target['aria-label'] = value;
      else delete target['aria-label'];
    });
    panel.append(field);
  };
}
