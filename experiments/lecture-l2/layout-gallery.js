import { LECTURE_LAYOUTS } from '../../assets/js/lecture/layouts.js';
import { placeMenu } from '../../assets/js/ui/figures/context-menu.js?v=1.1.57';
import { makeElement } from './canvas.js';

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
  let opened = null;

  function close(refocus = true) {
    if (!opened) return;
    const { panel, anchor, returnFocus, stop } = opened;
    opened = null;
    stop();
    panel.remove();
    anchor?.setAttribute('aria-expanded', 'false');
    if (refocus) returnFocus?.focus({ preventScroll: true });
  }

  function open({ anchor = null, x = 0, y = 0, title, current = null, returnFocus = anchor, onChoose }) {
    close(false);
    const panel = makeElement('div', 'layout-gallery');
    panel.setAttribute('role', 'menu');
    panel.setAttribute('aria-label', title);
    const heading = makeElement('div', 'layout-gallery-title', title);
    heading.setAttribute('aria-hidden', 'true');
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
      button.addEventListener('click', () => { close(); onChoose(id); });
      return button;
    });
    grid.append(...buttons);
    panel.append(heading, grid);
    document.body.append(panel);
    const { width, height } = panel.getBoundingClientRect();
    const place = placeMenu({ x, y, w: width, h: height, vw: document.documentElement.clientWidth, vh: document.documentElement.clientHeight,
      anchorRect: anchor?.getBoundingClientRect() ?? null });
    panel.style.left = `${place.left}px`;
    panel.style.top = `${place.top}px`;
    anchor?.setAttribute('aria-expanded', 'true');

    panel.addEventListener('keydown', event => {
      event.stopPropagation();
      if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); close(); return; }
      const at = buttons.indexOf(document.activeElement);
      const columns = buttons.filter(({ offsetTop }) => offsetTop === buttons[0].offsetTop).length;
      const next = { ArrowLeft: at - 1, ArrowRight: at + 1, ArrowUp: at - columns, ArrowDown: at + columns, Home: 0, End: buttons.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      buttons[next]?.focus();
    });
    panel.addEventListener('contextmenu', event => event.preventDefault());
    const outside = event => { if (!panel.contains(event.target) && !anchor?.contains(event.target)) close(false); };
    const resize = () => close(false);
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('resize', resize);
    opened = { panel, anchor, returnFocus, stop() {
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('resize', resize);
    } };
    (buttons.find(({ dataset }) => dataset.layout === current) ?? buttons[0]).focus({ preventScroll: true });
  }

  return { open, close, get opened() { return !!opened; } };
}
