// Bar above the slide with what belongs to the selected object, as the properties bar of the EEVL Canvas: each button shows the
// present value by a drawing and opens the others, also drawn. The properties at the side keep the same fields, and more.
import { LECTURE_CODE_LANGUAGES } from '../../assets/js/lecture/code.js';
import { LECTURE_FILL_COLORS } from '../../assets/js/lecture/fill.js';
import { LECTURE_FONT_KEYS, LECTURE_SPACINGS, LECTURE_VERTICAL_PLACES } from '../../assets/js/lecture/font.js';
import { LECTURE_ALIGNMENTS, LECTURE_DISTRIBUTIONS } from '../../assets/js/lecture/group.js';
import { lectureAlignOf, lectureFontOf } from '../../assets/js/lecture/rich-text.js';
import { isLectureLine, LECTURE_SHAPE_DEFAULTS, LECTURE_SHAPE_OPTIONS } from '../../assets/js/lecture/shape.js';
import { strokeIcon } from '../../assets/js/ui/icons.js?v=1.1.183';
import { makeElement } from './canvas.js';
import { closeFloating, isFloatingOf, openFloating } from './floating.js';
import { colorOptions, colorSample, createAlignChoice, createFontChoice } from './font-choice.js';
import { LECTURE_STROKE_WIDTHS, shapeSample } from './shape-panel.js';

const ORDER = Object.freeze(['front', 'forward', 'backward', 'back']);
const OPACITIES = Object.freeze(['1', '0.75', '0.5', '0.25']);
const CUSTOM = '#d9480f';

/** Drawings of the alignments: the edge or middle line, and two objects against it; for the spacing, three of them. */
const ALIGN_PATHS = Object.freeze({
  left: 'M4 3v18M7 6h13v4H7zM7 14h8v4H7z',
  center: 'M12 3v3M12 10v4M12 18v3M5 6h14v4H5zM8 14h8v4H8z',
  right: 'M20 3v18M4 6h13v4H4zM9 14h8v4H9z',
  top: 'M3 4h18M6 7v13h4V7zM14 7v8h4V7z',
  middle: 'M3 12h3M10 12h4M18 12h3M6 5v14h4V5zM14 8v8h4V8z',
  bottom: 'M3 20h18M6 4v13h4V4zM14 9v8h4V9z',
  'distribute-x': 'M4 3v18M20 3v18M10 7h4v10h-4z',
  'distribute-y': 'M3 4h18M3 20h18M7 10h10v4H7z',
});
const SPACING_PATH = 'M11 6h9M11 12h9M11 18h9M5 4v16M2.5 6.5 5 4l2.5 2.5M2.5 17.5 5 20l2.5-2.5';
/** Drawings of how an object comes: at once, at a click, or line by line. */
const APPEAR_PATHS = Object.freeze({
  none: 'M4 6h16v12H4z',
  object: 'M4 4h12v7M4 4v10h5M13 12l8 4-3.5 1L20 21l-2 1-2.5-4-2.5 2.5z',
  items: 'M4 6h2M10 6h10M4 12h2M10 12h10M4 18h2M10 18h3M15 18h1M18 18h2',
});
const alignIcon = name => lineIcon(ALIGN_PATHS[name]);
function lineIcon(drawing) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [key, value] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8', 'aria-hidden': 'true', class: 'tool-icon' })) svg.setAttribute(key, value);
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', drawing);
  svg.append(path);
  return svg;
}

/**
 * `colorOf(name)` is a color of the theme of the slide. `actions`: shape(name, value), font(key, value), align(value),
 * language(value), box(name, value), order(where), painter(), appear(value), arrange(where) to align or distribute, and crop().
 */
export function createContextBar({ bar, label, colorOf, actions }) {
  const group = (name, ...items) => {
    const element = makeElement('div', 'context-group');
    element.setAttribute('role', 'group');
    element.setAttribute('aria-label', name);
    element.append(...items);
    return element;
  };
  const button = (context, title, ...content) => {
    const element = makeElement('button');
    element.type = 'button';
    element.dataset.context = context;
    element.title = title;
    element.setAttribute('aria-label', title);
    element.append(...content);
    return element;
  };
  const swatch = value => {
    const element = makeElement('span', `context-swatch${value === 'none' ? ' is-none' : ''}`);
    if (value !== 'none') element.style.setProperty('background-color', value[0] === '#' ? value : colorOf(value));
    return element;
  };

  // A bar narrower than its buttons rolls with the wheel. It has no scroll bar, which would take the height of the buttons.
  bar.addEventListener('wheel', event => {
    if (event.deltaX || bar.scrollWidth <= bar.clientWidth) return;
    event.preventDefault();
    bar.scrollLeft += event.deltaY;
  }, { passive: false });

  // The browser leaves where it is a button that shows in part.
  bar.addEventListener('focusin', event => event.target.scrollIntoView({ block: 'nearest', inline: 'nearest' }));

  /** A button that opens its options. `choices` are [value, title, drawing], and `current` names the value in use. */
  function menu(context, title, shown, now, current, choices, choose, extra) {
    // The drawing says the value to who sees it, also when it is none of the options. The name says it to who does not.
    const opener = button(context, `${title}: ${current}`, shown);
    opener.setAttribute('aria-haspopup', 'menu');
    opener.setAttribute('aria-expanded', 'false');
    const pick = value => {
      closeFloating();
      choose(value);
    };
    opener.addEventListener('click', () => {
      if (isFloatingOf(opener)) { closeFloating(); return; }
      const items = choices.map(([value, name, drawing]) => {
        const item = button(context, name, drawing);
        delete item.dataset.context;
        item.dataset.value = value;
        item.setAttribute('role', 'menuitemradio');
        item.setAttribute('aria-checked', String(value === now));
        item.tabIndex = -1;
        item.addEventListener('click', () => pick(value));
        return item;
      });
      const row = makeElement('div', 'context-choices');
      row.append(...items);
      const more = extra?.(pick);
      // The free color is one more stop of the arrows: Tab closes the menu.
      openFloating({ anchor: opener, title, className: 'context-menu', content: more ? [row, more.field] : [row],
        buttons: more ? [...items, more.input] : items, first: items.find(item => item.getAttribute('aria-checked') === 'true') ?? items[0] });
    });
    return opener;
  }

  function color(name, value) {
    const title = label(`shape-${name}`);
    const choices = [...(name === 'fill' ? [['none', label('shape-none'), swatch('none')]] : []),
      ...LECTURE_FILL_COLORS.map(id => [id, label(`theme-${id}`), swatch(id)])];
    const free = pick => {
      const field = makeElement('label', 'context-free', label('shape-custom'));
      const input = makeElement('input');
      input.type = 'color';
      input.value = value[0] === '#' ? value.toLowerCase() : CUSTOM;
      input.addEventListener('change', () => pick(input.value));
      field.append(input);
      return { field, input };
    };
    // The line color is a frame, and the fill a full square.
    const shown = makeElement('span', `context-color is-${name}`);
    shown.append(swatch(value));
    const current = value === 'none' ? label('shape-none') : value[0] === '#' ? value : label(`theme-${value}`);
    return menu(name, title, shown, value, current, choices, chosen => actions.shape(name, chosen), free);
  }

  function shapeTools(attrs) {
    const read = name => attrs[`data-${name}`] ?? LECTURE_SHAPE_DEFAULTS[name];
    const shape = attrs['data-shape'];
    const line = isLectureLine(shape);
    const drawn = (name, values, title, current = title(read(name))) => menu(name, label(`shape-${name}`), shapeSample(name, read(name)), read(name), current,
      values.map(value => [value, title(value), shapeSample(name, value)]), value => actions.shape(name, value));
    const items = [color('stroke', read('stroke')), ...(line ? [] : [color('fill', read('fill'))]),
      drawn('stroke-width', LECTURE_STROKE_WIDTHS, value => `${label('shape-stroke-width')}: ${value}`, read('stroke-width')),
      drawn('stroke-style', LECTURE_SHAPE_OPTIONS['stroke-style'].filter(id => !line || id !== 'none'), value => label(`stroke-style-${value}`))];
    if (shape === 'arrow') for (const name of ['arrow-start', 'arrow-end']) items.push(drawn(name, LECTURE_SHAPE_OPTIONS[name], value => label(`end-${value}`)));
    const percent = value => `${Math.round(value * 100)}%`;
    items.push(menu('opacity', label('shape-opacity'), makeElement('span', 'context-text', percent(read('opacity'))), read('opacity'), percent(read('opacity')),
      OPACITIES.map(value => [value, percent(value), makeElement('span', 'context-text', percent(value))]), value => actions.shape('opacity', value)));
    return group(label('format'), ...items);
  }

  function textTools(content, alignment) {
    const fonts = createFontChoice({ label, onChoose: actions.font });
    fonts.show(Object.fromEntries(LECTURE_FONT_KEYS.map(key => [key, lectureFontOf(content, key)])));
    // The same lists and buttons of the properties, under other names.
    for (const select of fonts.elements) { select.dataset.context = select.dataset.fontChoice; delete select.dataset.fontChoice; }
    const sides = createAlignChoice({ label, onChoose: actions.align });
    const now = lectureAlignOf(content);
    sides.show(now === undefined ? alignment : now);
    for (const item of sides.elements) { item.dataset.context = `align-${item.dataset.alignChoice}`; delete item.dataset.alignChoice; }
    const color = lectureFontOf(content, 'color');
    const names = colorOptions(label, 'color');
    const ink = menu('text-color', label('text-color'), colorSample('color', color), color, names.find(([value]) => value === color)?.[1] ?? '—',
      names.map(([value, name]) => [value, name, colorSample('color', value)]), value => actions.font('color', value));
    return group(label('format'), ...fonts.elements, ink, ...sides.elements);
  }

  /** The space between the lines and the place of the text in the height of the box. */
  function boxTools({ spacing, valign }) {
    const spacingName = value => value === 'theme' ? label('text-theme') : new Intl.NumberFormat(document.documentElement.lang).format(Number(value));
    const spaced = menu('spacing', label('line-spacing'), lineIcon(SPACING_PATH), spacing, spacingName(spacing),
      ['theme', ...LECTURE_SPACINGS].map(value => [value, spacingName(value), makeElement('span', 'context-text', spacingName(value))]), value => actions.box('spacing', value));
    const placed = menu('valign', label('text-valign'), strokeIcon(`valign-${valign}`, { className: 'tool-icon' }), valign, label(`valign-${valign}`),
      LECTURE_VERTICAL_PLACES.map(value => [value, label(`valign-${value}`), strokeIcon(`valign-${value}`, { className: 'tool-icon' })]), value => actions.box('valign', value));
    return group(label('text-valign'), spaced, placed);
  }

  /** The brush: takes the looks of the selection, and the next press on an object gives them to it. */
  function painterTools({ armed }) {
    const item = button('painter', label('format-painter'), lineIcon('M7 3h10v7H7zM6 10h12v3H6zM10 13v5a2 2 0 0 0 4 0v-5'));
    item.setAttribute('aria-pressed', String(armed));
    item.addEventListener('click', actions.painter);
    return group(label('format-painter'), item);
  }

  /** How the object comes in the presentation. */
  function appearTools({ value, items }) {
    const drawing = name => lineIcon(APPEAR_PATHS[name]);
    const name = choice => label(`appear-${choice}`);
    return group(label('appear'), menu('appear', label('appear'), drawing(value), value, name(value),
      ['none', 'object', ...(items ? ['items'] : [])].map(choice => [choice, name(choice), drawing(choice)]), actions.appear));
  }

  function codeTools(language) {
    const select = makeElement('select');
    select.dataset.context = 'language';
    select.title = label('code-language');
    select.setAttribute('aria-label', select.title);
    for (const [value, name] of [['', label('code-plain')], ...Object.entries(LECTURE_CODE_LANGUAGES)]) select.add(new Option(name, value, false, value === language));
    select.addEventListener('change', () => actions.language(select.value));
    return group(label('code-language'), select);
  }

  /** Panel with the alignments, and the spacing when there are three objects or more. They are actions: none of them stays chosen. */
  function openAlign({ distribute, ...place }) {
    const items = [...LECTURE_ALIGNMENTS, ...(distribute ? LECTURE_DISTRIBUTIONS : [])].map(where => {
      const name = label(where.startsWith('distribute') ? where : `align-objects-${where}`);
      const item = button(where, name, alignIcon(where));
      delete item.dataset.context;
      item.dataset.value = where;
      item.setAttribute('role', 'menuitem');
      item.tabIndex = -1;
      item.addEventListener('click', () => {
        closeFloating();
        actions.arrange(where);
        bar.querySelector('[data-context="align"]')?.focus();
      });
      return item;
    });
    const row = makeElement('div', 'context-choices');
    row.append(...items);
    openFloating({ ...place, title: label('align-objects'), className: 'context-menu', content: [row], buttons: items, first: items[0] });
  }
  function alignTools({ distribute }) {
    const title = label('align-objects');
    const opener = button('align', title, alignIcon('left'));
    opener.setAttribute('aria-haspopup', 'menu');
    opener.setAttribute('aria-expanded', 'false');
    opener.addEventListener('click', () => {
      if (isFloatingOf(opener)) closeFloating();
      else openAlign({ anchor: opener, distribute });
    });
    return group(title, opener);
  }

  function orderTools(possible) {
    return group(label('layer'), ...ORDER.map(where => {
      const item = button(`order-${where}`, label(`menu-${where}`), strokeIcon(`layer-${where}`, { className: 'tool-icon' }));
      item.disabled = !possible[where];
      item.addEventListener('click', () => {
        actions.order(where);
        // The order gives the focus to the object. It comes back to the bar, to go on from there.
        const same = bar.querySelector(`[data-context="order-${where}"]:not(:disabled)`);
        (same ?? bar.querySelector('[data-context^="order-"]:not(:disabled)'))?.focus();
      });
      return item;
    }));
  }

  return {
    openAlign,
    /**
     * What is selected: { attrs } of a shape, { text, alignment } of what takes a font, { language } of a code, `crop` for an image
     * `align` ({ distribute }) for several of them and `order` ({ front, forward, backward, back }) for objects. Nothing shows the hint.
     */
    show({ attrs, text, alignment, language, box, crop, align, order, painter, appear } = {}) {
      const groups = [];
      if (painter) groups.push(painterTools(painter));
      if (attrs) groups.push(shapeTools(attrs));
      if (text) groups.push(textTools(text, alignment));
      if (box) groups.push(boxTools(box));
      if (language !== undefined) groups.push(codeTools(language));
      if (crop) {
        const item = button('crop', label('crop-open'), strokeIcon('crop', { className: 'tool-icon' }), label('crop'));
        item.addEventListener('click', actions.crop);
        groups.push(group(label('crop'), item));
      }
      if (appear) groups.push(appearTools(appear));
      if (align) groups.push(alignTools(align));
      if (order && Object.values(order).some(Boolean)) groups.push(orderTools(order));
      if (!groups.length) groups.push(makeElement('p', 'hint', label('selection-hint')));
      // The bar is made again at each change. Who was using one of its controls stays on it, or on the next one that serves.
      const used = bar.contains(document.activeElement) ? document.activeElement.dataset.context : null;
      bar.replaceChildren(...groups);
      if (!used) return;
      const same = bar.querySelector(`[data-context="${used}"]`);
      (same && !same.disabled ? same : bar.querySelector('[data-context^="order-"]:not(:disabled)'))?.focus();
    },
  };
}
