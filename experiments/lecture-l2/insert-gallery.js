import { LECTURE_SHAPE_DIRECTIONS, lectureShapeDirection, paintLectureShape } from '../../assets/js/lecture/shape.js';
import { LECTURE_SHAPE_CATALOG } from '../../assets/js/lecture/shape-catalog.js';
import { makeElement } from './canvas.js';
import { closeFloating, openFloating } from './floating.js';

const ICON = 26;
const [COLUMNS, ROWS] = [10, 8];

/** Name of a direction, which is another thing in some shapes. */
export const shapeDirectionLabel = (label, shape, direction) =>
  label(`${{ 'right-triangle': 'corner', 'double-arrow': 'axis', parallelogram: 'lean', trapezoid: 'short' }[shape] ?? 'direction'}-${direction}`);

function shapeName(label, { id, attrs }) {
  const shape = attrs['data-shape'];
  if (shape === 'box' || shape === 'ellipse' || shape === 'arrow' || shape === 'line' || !LECTURE_SHAPE_DIRECTIONS[shape]) return label(`choice-${id}`);
  return `${label(`shape-${shape}`)}: ${shapeDirectionLabel(label, shape, lectureShapeDirection(attrs))}`;
}

/** The same drawing of the slide, small. */
function shapeIcon({ width, height, attrs }) {
  const scale = ICON / Math.max(width, height);
  const icon = makeElement('span', 'shape-icon');
  for (const [name, value] of Object.entries(attrs)) icon.setAttribute(name, value);
  icon.setAttribute('data-stroke-width', '1.6');
  if (attrs['data-corner-radius'] > 0) icon.setAttribute('data-corner-radius', '4');
  paintLectureShape(icon, width * scale, Math.max(12, height * scale));
  icon.setAttribute('aria-hidden', 'true');
  return icon;
}

/** Gallery with the shapes in groups. `onChoose` receives the item of the catalog. */
export function openShapeGallery({ label, onChoose, ...place }) {
  const buttons = [];
  const content = LECTURE_SHAPE_CATALOG.flatMap(({ id, items }) => {
    const row = makeElement('div', 'shape-row');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', label(`shapes-${id}`));
    for (const item of items) {
      const button = makeElement('button', 'shape-choice');
      button.type = 'button';
      button.dataset.choice = item.id;
      button.setAttribute('role', 'menuitem');
      button.tabIndex = -1;
      button.title = shapeName(label, item);
      button.setAttribute('aria-label', button.title);
      button.append(shapeIcon(item));
      button.addEventListener('click', () => { closeFloating(); onChoose(item); });
      buttons.push(button);
      row.append(button);
    }
    const heading = makeElement('div', 'shape-group', label(`shapes-${id}`));
    heading.setAttribute('aria-hidden', 'true');
    return [heading, row];
  });
  openFloating({ ...place, title: label('choose-shape'), className: 'shape-gallery', content, buttons });
}

/** Grid that chooses the size of a table: with the mouse, dragging a finger or with the arrows and Enter. */
export function openTableGrid({ label, onChoose, ...place }) {
  const grid = makeElement('div', 'table-grid');
  grid.setAttribute('role', 'group');
  let heading = null;
  const nameOf = (rows, columns) => label('table-size').replace('{rows}', String(rows)).replace('{columns}', String(columns));
  const show = button => {
    const { rows, columns } = button.dataset;
    for (const item of buttons) item.toggleAttribute('data-inside', Number(item.dataset.rows) <= rows && Number(item.dataset.columns) <= columns);
    if (heading) heading.textContent = button.title;
  };
  const choose = ({ dataset }) => { closeFloating(); onChoose(Number(dataset.rows), Number(dataset.columns)); };
  const buttons = Array.from({ length: ROWS * COLUMNS }, (_, at) => {
    const button = makeElement('button');
    button.type = 'button';
    button.tabIndex = -1;
    button.setAttribute('role', 'menuitem');
    button.dataset.rows = String(Math.floor(at / COLUMNS) + 1);
    button.dataset.columns = String(at % COLUMNS + 1);
    button.title = nameOf(button.dataset.rows, button.dataset.columns);
    button.setAttribute('aria-label', button.title);
    for (const type of ['pointerenter', 'focus']) button.addEventListener(type, () => show(button));
    button.addEventListener('click', () => choose(button));
    return button;
  });
  grid.append(...buttons);
  // A finger is captured by the cell that it touched: the one below it is looked for, and is chosen when the finger goes up.
  let under = null;
  grid.addEventListener('pointermove', event => {
    if (event.pointerType === 'mouse') return;
    under = document.elementFromPoint(event.clientX, event.clientY)?.closest('.table-grid > button') ?? null;
    if (under) show(under);
  });
  grid.addEventListener('pointerup', event => {
    const at = document.elementFromPoint(event.clientX, event.clientY)?.closest('.table-grid > button');
    if (event.pointerType !== 'mouse' && under && at === under && event.target !== at) choose(at);
    under = null;
  });
  ({ heading } = openFloating({ ...place, title: label('choose-table'), className: 'table-size', content: [grid], buttons }));
  show(buttons[0]);
}
