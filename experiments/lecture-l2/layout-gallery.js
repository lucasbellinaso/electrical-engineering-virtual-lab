import { LECTURE_LAYOUTS } from '../../assets/js/lecture/layouts.js';
import { makeElement } from './canvas.js';
import { closeFloating, openFloating } from './floating.js';

const SVG = 'http://www.w3.org/2000/svg';
const LINES = { title: 1, subtitle: 1, heading: 1, content: 4 };

function shape(className, attributes) {
  const element = document.createElementNS(SVG, 'rect');
  element.setAttribute('class', className);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  return element;
}

/** Schematic miniature of a layout, drawn from its boxes in the catalog, so it always matches the slide that is created. */
export function layoutPreview(id) {
  const { title, areas } = LECTURE_LAYOUTS[id];
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 960 540');
  svg.setAttribute('class', 'layout-preview');
  svg.setAttribute('aria-hidden', 'true');
  for (const { role, box } of [...(title ? [{ role: 'title', box: title }] : []), ...areas]) {
    svg.append(shape('layout-area', { ...box, rx: 8 }));
    const centered = role === 'subtitle' || (role === 'title' && id === 'cover');
    const [height, step] = role === 'title' ? [34, 0] : [18, 62];
    for (let line = 0; line < LINES[role]; line++) {
      const width = (box.width - 48) * (centered ? .62 : [.72, .9, .8, .5][line]);
      const x = centered ? box.x + (box.width - width) / 2 : box.x + 24;
      const y = LINES[role] === 1 ? box.y + (box.height - height) / 2 : box.y + 40 + line * step;
      svg.append(shape(`layout-line is-${role}`, { x, y, width, height, rx: 5 }));
    }
  }
  return svg;
}

/**
 * Gallery of the layouts, below a button or at a point: to insert a slide or to change the current one.
 * open({ anchor | x, y, title, current, returnFocus, onChoose(id) })
 */
export function createLayoutGallery({ label }) {
  return {
    open({ current = null, onChoose, ...place }) {
      const grid = makeElement('div', 'layout-grid');
      grid.setAttribute('role', 'none');
      const buttons = Object.keys(LECTURE_LAYOUTS).map(id => {
        const button = makeElement('button', 'layout-choice');
        button.type = 'button';
        button.dataset.layout = id;
        button.setAttribute('role', current === null ? 'menuitem' : 'menuitemradio');
        if (current !== null) button.setAttribute('aria-checked', String(id === current));
        button.tabIndex = -1;
        button.append(layoutPreview(id), makeElement('span', '', label(`layout-${id}`)));
        button.addEventListener('click', () => { closeFloating(); onChoose(id); });
        return button;
      });
      grid.append(...buttons);
      openFloating({ ...place, className: 'layout-gallery', content: [grid], buttons, first: buttons.find(({ dataset }) => dataset.layout === current) });
    },
  };
}
