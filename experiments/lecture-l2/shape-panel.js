import {
  isLectureLine, LECTURE_SHAPE_COLORS, LECTURE_SHAPE_DEFAULTS, LECTURE_SHAPE_OPTIONS, LECTURE_SHAPE_RANGES,
} from '../../assets/js/lecture/shape.js';
import { makeElement } from './canvas.js';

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

    function color(name) {
      const value = read(name);
      const custom = value[0] === '#';
      const field = choice(name, [
        ...(name === 'fill' ? [['none', label('shape-none')]] : []),
        ...LECTURE_SHAPE_COLORS.map(id => [id, `${label('theme')}: ${label(`theme-${id}`)}`]), ['custom', label('shape-custom')],
      ], custom ? 'custom' : value, next => write(name, next === 'custom' ? '#d9480f' : next));
      if (!custom) return [field];
      const picker = makeElement('input');
      picker.type = 'color';
      picker.value = value.toLowerCase();
      picker.dataset.field = `${name}-custom`;
      picker.setAttribute('aria-label', `${label(`shape-${name}`)} · ${label('shape-custom')}`);
      picker.addEventListener('input', () => write(name, picker.value, { group: `${object.id}:${name}`, preserveFields: true }));
      picker.addEventListener('change', endGroup);
      field.append(picker);
      return [field];
    }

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

    const kinds = line ? ['arrow', 'line'] : ['box', 'ellipse'];
    panel.append(plain('shape', kinds), ...color('stroke'), ...(line ? [] : color('fill')),
      plain('stroke-style', LECTURE_SHAPE_OPTIONS['stroke-style'].filter(id => !line || id !== 'none')));
    const numbers = makeElement('div', 'dimensions');
    numbers.append(number('stroke-width', '0.5'), number('opacity', '0.05'));
    if (attrs['data-shape'] === 'box') numbers.append(number('corner-radius', '1'));
    if (attrs['data-shape'] === 'arrow') numbers.append(plain('arrow-start'), plain('arrow-end'));
    panel.append(numbers);
    const { field, element } = labeledInput(label('shape-description'), attrs['aria-label'] ?? '', { key: 'description' });
    bindLive(element, `${object.id}:description`, (draft, value) => {
      const target = find(draft, object.id).content.attrs;
      if (value.trim()) target['aria-label'] = value;
      else delete target['aria-label'];
    });
    panel.append(field);
  };
}
