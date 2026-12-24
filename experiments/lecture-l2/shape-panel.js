import {
  changeLectureShape, isLectureLine, LECTURE_SHAPE_DEFAULTS, LECTURE_SHAPE_DIRECTIONS, LECTURE_SHAPE_OPTIONS, LECTURE_SHAPE_RANGES, lectureShapeDirection,
  lectureShapeGrips,
} from '../../assets/js/lecture/shape.js';
import { makeElement } from './canvas.js';
import { createColorField } from './color-field.js';
import { shapeDirectionLabel } from './insert-gallery.js';

const WIDTHS = Object.freeze(['1', '2', '3', '5', '8', '12']);
const svg = (tag, attributes, ...children) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
};
const stroke = (d, extra = {}) => svg('path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': '2.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', ...extra });
/** The drawing of an option, as in the Canvas: the line, its width, or the end of the arrow. */
function sample(name, value) {
  let parts;
  if (name === 'stroke-style') {
    parts = value === 'none' ? [stroke('M14 6 L26 18 M26 6 L14 18')]
      : [stroke('M4 12 H36', value === 'solid' ? {} : { 'stroke-dasharray': value === 'dashed' ? '7 5' : '0 6' })];
  } else if (name === 'stroke-width') parts = [stroke('M4 12 H36', { 'stroke-width': value })];
  else {
    const start = name === 'arrow-start';
    const [tip, back, other] = start ? [6, 15, 36] : [34, 25, 4];
    parts = [stroke(`M${value === 'none' ? (start ? 4 : 36) : tip} 12 H${other}`)];
    if (value === 'open' || value === 'closed') parts.push(stroke(`M${back} 6 L${tip} 12 L${back} 18${value === 'closed' ? ' Z' : ''}`, value === 'closed' ? { fill: 'currentColor' } : {}));
    if (value === 'dot') parts.push(svg('circle', { cx: tip, cy: '12', r: '5', fill: 'currentColor' }));
  }
  return svg('svg', { viewBox: '0 0 40 24', width: '40', height: '24', 'aria-hidden': 'true' }, ...parts);
}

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
    // The options are drawn, not named.
    function visual(name, options, text) {
      const group = makeElement('div', 'visual-choice');
      group.dataset.choice = name;
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', label(`shape-${name}`));
      const buttons = makeElement('div');
      for (const value of options) {
        const button = makeElement('button');
        button.type = 'button';
        button.dataset.value = value;
        button.title = text(value);
        button.setAttribute('aria-label', text(value));
        button.setAttribute('aria-pressed', String(value === read(name)));
        button.append(sample(name, value));
        button.addEventListener('click', () => {
          write(name, value);
          panel.querySelector(`[data-choice="${name}"] [data-value="${value}"]`)?.focus();
        });
        buttons.append(button);
      }
      group.append(makeElement('span', '', label(`shape-${name}`)), buttons);
      return group;
    }
    const plain = (name, options = LECTURE_SHAPE_OPTIONS[name]) => visual(name, options, value => label(`${name.startsWith('arrow') ? 'end' : name}-${value}`));

    const color = name => createColorField({
      label, name, title: label(`shape-${name}`), value: read(name), endGroup, reopen, extra: name === 'fill' ? [['none', label('shape-none')]] : [],
      write: (value, live) => write(name, value, live ? { group: `${object.id}:${name}`, preserveFields: true } : undefined),
    });

    function number(name, step, title = `shape-${name}`) {
      const { field, element } = labeledInput(label(title), read(name), { type: 'number', key: name });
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

    // How thick the shaft is and how long the head, in a block arrow. The handles on the slide change the same.
    function adjustment(grip) {
      const { name } = grip;
      const { field, element } = labeledInput(label(`shape-${name}`), '', { type: 'range', key: name });
      // Past `max` the drawing no longer changes.
      [element.min, element.max] = [LECTURE_SHAPE_RANGES[name][0], grip.max].map(value => Math.round(value * 100));
      element.step = 1;
      element.value = Math.round(grip.value(grip.x, grip.y) * 100);
      const shown = makeElement('output', 'range-value', `${element.value}%`);
      element.addEventListener('input', () => {
        shown.textContent = `${element.value}%`;
        element.setAttribute('aria-valuetext', shown.textContent);
        edit(draft => { find(draft, object.id).content.attrs[`data-${name}`] = String(element.valueAsNumber / 100); }, { group: `${object.id}:${name}`, preserveFields: true });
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
    const adjustments = object.layout ? lectureShapeGrips(attrs, object.layout.width, object.layout.height).map(adjustment) : [];
    panel.append(kind, ...pointing, ...adjustments, color('stroke'), ...(line ? [] : [color('fill')]),
      plain('stroke-style', LECTURE_SHAPE_OPTIONS['stroke-style'].filter(id => !line || id !== 'none')),
      visual('stroke-width', WIDTHS, value => `${label('shape-stroke-width')}: ${value}`));
    const numbers = makeElement('div', 'dimensions');
    numbers.append(number('stroke-width', '0.5', 'shape-exact-width'));
    if (shape === 'box') numbers.append(number('corner-radius', '1'));
    panel.append(numbers, ...(shape === 'arrow' ? [plain('arrow-start'), plain('arrow-end')] : []), opacity());
    const { field, element } = labeledInput(label('shape-description'), attrs['aria-label'] ?? '', { key: 'description' });
    bindLive(element, `${object.id}:description`, (draft, value) => {
      const target = find(draft, object.id).content.attrs;
      if (value.trim()) target['aria-label'] = value;
      else delete target['aria-label'];
    });
    panel.append(field);
  };
}
