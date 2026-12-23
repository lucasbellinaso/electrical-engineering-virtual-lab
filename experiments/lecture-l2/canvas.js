import { LECTURE_STAGE_RULES } from '../../assets/js/lecture/stage-style.js';
import { cropLectureImage, LECTURE_CROP_ATTRIBUTES } from '../../assets/js/lecture/crop.js';
import { isLecturePlaceholder, LECTURE_AREA_ROLES, lectureHasFlow } from '../../assets/js/lecture/layouts.js';
import { isLectureReference } from '../../assets/js/lecture/numbering.js';
import { isLectureNote } from '../../assets/js/lecture/notes.js';
import { placeLectureMath } from '../../assets/js/lecture/math.js';
import { isLectureApp } from '../../assets/js/lecture/app.js';
import { isLectureLine, isLectureShape, lectureLineEnds, lectureLineLayout, paintLectureShape } from '../../assets/js/lecture/shape.js';
import { LECTURE_STYLE_ATTRIBUTES } from '../../assets/js/lecture/font.js';
import { LECTURE_CELL_ATTRIBUTES, LECTURE_COLUMN_MIN, LECTURE_TABLE_ATTRIBUTES, moveLectureColumn, paintLectureTable } from '../../assets/js/lecture/table.js';
import { lectureThemeProperties } from '../../assets/js/lecture/theme.js';
import {
  alignLectureBox, alignLectureResize, LECTURE_IMAGE_FRAME, LECTURE_RESIZE_HANDLES, lectureBounds, lectureCenter, lectureGuides, resizeLectureLayout,
  rotateLecturePoint, turnLectureLayout,
} from '../../assets/js/lecture/placement.js';
import { strokeIcon } from '../../assets/js/ui/icons.js?v=1.1.183';
import { clientToWorld, snap } from '../../assets/js/editor/view/geometry.js?v=1.1.183';

/** The title is not an object of the lesson, but on the stage it is selected, moved and resized as one. No id has this form. */
export const TITLE = '@title';
const OFFER_ICONS = { text: 'text', list: 'list-ul', equation: 'sigma', code: 'code', image: 'image', app: 'app' };

const stageStyle = new CSSStyleSheet();
stageStyle.replaceSync(LECTURE_STAGE_RULES);
document.adoptedStyleSheets = [...document.adoptedStyleSheets, stageStyle];

export function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

export function paintTheme(element, theme) {
  for (const [name, value] of Object.entries(lectureThemeProperties(theme))) element.style.setProperty(name, value);
}

/** The image behind the slide. A linked file cannot be read by the editor: only the color is shown. */
export function paintBackground(sheet, src) {
  if (src?.startsWith('data:')) sheet.style.setProperty('background-image', `url("${src}")`);
  else sheet.style.removeProperty('background-image');
}

export function contentView(node, label, path = []) {
  if (typeof node === 'string') return document.createTextNode(node);
  if (node.tag === 'img' && !node.attrs.src.startsWith('data:')) {
    const placeholder = makeElement('span', '', node.attrs.alt || label('linked-image'));
    placeholder.dataset.imagePlaceholder = '';
    return placeholder;
  }
  const element = makeElement(node.tag === 'a' ? 'span' : node.tag);
  if (isLectureReference(node)) {
    element.dataset.ref = node.attrs['data-ref'];
    if (Object.hasOwn(node.attrs, 'data-missing')) {
      element.dataset.missing = '';
      element.title = label('ref-missing');
    }
  } else if (node.tag === 'a') element.dataset.link = '';
  if (node.tag === 'img') {
    element.alt = node.attrs.alt;
    element.src = node.attrs.src;
    element.draggable = false;
    for (const name of LECTURE_CROP_ATTRIBUTES) if (node.attrs[name]) element.setAttribute(name, node.attrs[name]);
  }
  if (isLectureShape(node)) for (const [name, value] of Object.entries(node.attrs)) element.setAttribute(name, value);
  for (const name of ['data-role', ...LECTURE_STYLE_ATTRIBUTES]) if (node.attrs[name]) element.setAttribute(name, node.attrs[name]);
  if (isLectureApp(node)) {
    element.dataset.app = node.attrs['data-app'];
    element.dataset.hint = label('app-hint');
  }
  if (node.attrs['data-math']) element.dataset.math = node.attrs['data-math'];
  if (node.attrs['data-number']) element.dataset.number = node.attrs['data-number'];
  if (node.tag === 'th' && node.attrs.scope) element.scope = node.attrs.scope;
  if (node.tag === 'td' || node.tag === 'th') element.dataset.cell = JSON.stringify(path);
  const own = { table: LECTURE_TABLE_ATTRIBUTES, td: LECTURE_CELL_ATTRIBUTES, th: LECTURE_CELL_ATTRIBUTES }[node.tag] ?? [];
  for (const name of own) if (node.attrs[name]) element.setAttribute(name, node.attrs[name]);
  node.children.forEach((child, index) => element.append(contentView(child, label, [...path, index])));
  if (node.tag === 'table') paintLectureTable(element);
  return element;
}

/** Font, size and alignment of a title. */
export function styleTitle(element, { titleAttrs = {} }) {
  for (const name of LECTURE_STYLE_ATTRIBUTES) {
    if (titleAttrs[name]) element.setAttribute(name, titleAttrs[name]);
    else element.removeAttribute(name);
  }
}

/** Number of the slide, given with the slide to be shown. */
export function numberSheet(sheet, { number }) {
  if (number) sheet.dataset.slideNumber = number;
  else delete sheet.dataset.slideNumber;
}

/** Content of an object, with the role of its area, which the theme can style. */
export function objectView({ content, area, generated }, label) {
  const element = contentView(content, label);
  if (generated) element.dataset.generated = 'references';
  if (area) element.dataset.area = area;
  return element;
}

/** Border and handles of the selected object, above all the others. */
function createSelection(label) {
  const element = makeElement('div', 'selection');
  const edge = makeElement('div', 'selection-edge');
  const grips = new Map([['move', edge]]);
  element.append(edge);
  for (const kind of [...LECTURE_RESIZE_HANDLES, 'rotate', 'start', 'end']) {
    const grip = makeElement('button', 'grip');
    grip.type = 'button';
    const side = LECTURE_RESIZE_HANDLES.includes(kind);
    if (side) {
      grip.dataset.resize = kind;
      grip.style.left = `${kind.includes('w') ? 0 : kind.includes('e') ? 100 : 50}%`;
      grip.style.top = `${kind.includes('n') ? 0 : kind.includes('s') ? 100 : 50}%`;
      // One corner is enough for the keyboard. The others would only add stops.
      if (kind !== 'se') grip.tabIndex = -1;
    } else grip.dataset[kind] = '';
    grips.set(kind, grip);
    element.append(grip);
  }
  const ANGLES = { e: 0, se: 45, s: 90, sw: 135, w: 180, nw: 225, n: 270, ne: 315 };
  const CURSORS = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'];
  return {
    element,
    grips,
    name() {
      for (const [kind, grip] of grips) {
        if (kind === 'move') continue;
        const text = grip.dataset.resize ? `${label('resize')}${kind === 'se' ? '' : ` · ${label(`crop-${kind}`)}`}` : label(kind);
        grip.title = text;
        grip.setAttribute('aria-label', text);
      }
    },
    place(layout, { line, scale, area, turning }) {
      const rotation = layout.rotation ?? 0;
      for (const [name, value] of [['left', layout.x], ['top', layout.y], ['width', layout.width], ['height', layout.height]]) {
        element.style[name] = `${value}px`;
      }
      element.style.rotate = `${rotation}deg`;
      element.toggleAttribute('data-line', line);
      // In a small object the handles in the middle of the sides would cover the corners.
      const small = { width: layout.width * scale < 40, height: layout.height * scale < 40 };
      for (const [kind, grip] of grips) {
        const side = grip.dataset.resize;
        grip.hidden = kind === 'start' || kind === 'end' ? !line : line || (kind.length === 1 && small[/[ns]/.test(kind) ? 'width' : 'height']);
        if (side) grip.style.cursor = CURSORS[Math.round((ANGLES[side] + rotation) / 45) % 4];
      }
      if (line) {
        lectureLineEnds({ x: 0, y: 0, width: layout.width, height: layout.height }, layout.direction).forEach(({ x, y }, index) => {
          const grip = grips.get(index ? 'end' : 'start');
          grip.style.left = `${x}px`;
          grip.style.top = `${y}px`;
        });
      } else if (!turning) {
        // At the top of the slide there is no room above the object: the handle to rotate goes below it.
        const top = lectureCenter(layout).y + rotateLecturePoint({ x: 0, y: -layout.height / 2 - 40 * Math.max(1, .8 / scale) }, rotation).y;
        grips.get('rotate').toggleAttribute('data-below', top < area.y);
      }
    },
  };
}

export function createLectureCanvas({ workspace, frame, sheet, blocks, title, label, math, guides, onSelect, onLayout, onColumns, onEdit, onOffer, onView }) {
  let views = new Map();
  let selected;
  let cell;
  let background = null;
  let flow = true;
  let gesture;
  let pressed = null;
  const selection = createSelection(label);
  const guideLines = ['x', 'y'].map(axis => { const line = makeElement('div', 'guide'); line.dataset.axis = axis; return line; });

  function fit() {
    if (!workspace.clientWidth) return;
    const style = getComputedStyle(workspace);
    const width = workspace.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const height = workspace.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    // The 960 x 540 area fits whole. A taller slide scrolls.
    const scale = Math.max(.3, Math.min(1, width / 960, height / 540));
    // Handles keep a usable size when the slide is small.
    sheet.style.setProperty('--grip-scale', String(Math.max(1, .8 / scale)));
    // One pixel of the screen, for the lines of the guides.
    sheet.style.setProperty('--pixel', `${1 / scale}px`);
    sheet.style.transform = `scale(${scale})`;
    frame.style.width = `${sheet.offsetWidth * scale}px`;
    frame.style.height = `${sheet.offsetHeight * scale}px`;
    placeSelection();
  }
  const observer = new ResizeObserver(fit);
  observer.observe(workspace);
  observer.observe(sheet);
  // An equation or an image that arrives later changes the size of its object, and the place of the next ones.
  const follower = new ResizeObserver(() => placeSelection());

  function extent() {
    const bottom = Math.max(0, ...Array.from(views.values(), view => {
      const rect = view.live && lectureBounds(view.live);
      return rect ? rect.y + rect.height : 0;
    }));
    blocks.style.minHeight = `${bottom}px`;
  }

  function layoutOf(id) {
    const view = views.get(id);
    if (!view) return null;
    const element = view.element;
    if (view.live) return view.live;
    if (view.title) return { x: element.offsetLeft - blocks.offsetLeft, y: element.offsetTop - blocks.offsetTop, width: element.offsetWidth, height: element.offsetHeight, layer: 0 };
    // An image in the flow has its own size, without the empty space beside it.
    const image = element.querySelector(':scope > .object-content > :is(img, .crop-frame)');
    const box = image?.offsetWidth && image.offsetHeight
      ? { width: image.offsetWidth + LECTURE_IMAGE_FRAME.width, height: image.offsetHeight + LECTURE_IMAGE_FRAME.height }
      : { width: element.offsetWidth, height: element.offsetHeight };
    return { x: element.offsetLeft, y: element.offsetTop, ...box, layer: 0 };
  }

  function paint(view, layout) {
    const element = view.element;
    view.live = layout;
    if (view.title) {
      // The title stays outside of the objects in the page. Its natural space is kept while it is somewhere else.
      if (layout && !view.ghost) {
        view.ghost = makeElement('div', 'title-ghost', view.text || '\u200b');
        styleTitle(view.ghost, view.slide);
        view.ghost.setAttribute('aria-hidden', 'true');
        if (view.flow) {
          view.ghost.style.marginBottom = '22px';
          title.after(view.ghost);
        } else blocks.prepend(view.ghost);
      } else if (!layout) { view.ghost?.remove(); view.ghost = null; }
    }
    if (layout && !view.ghost && !view.shape && !view.title && !view.area && flow) {
      // An invisible copy keeps the natural space of a positioned object in the flow, as in the presentation.
      view.ghost = makeElement('div', 'stage-object object-ghost');
      view.ghost.setAttribute('aria-hidden', 'true');
      view.ghost.append(element.querySelector('.object-content').cloneNode(true));
      view.slot.prepend(view.ghost);
    }
    element.toggleAttribute('data-positioned', !!layout);
    if (!layout) {
      view.ghost?.remove();
      view.ghost = null;
      for (const key of ['left', 'top', 'width', 'height', 'z-index', 'rotate']) element.style.removeProperty(key);
      return;
    }
    const [left, top] = view.title ? [blocks.offsetLeft, blocks.offsetTop] : [0, 0];
    element.style.left = `${left + layout.x}px`;
    element.style.top = `${top + layout.y}px`;
    element.style.width = `${layout.width}px`;
    element.style.height = `${layout.height}px`;
    element.style.zIndex = String(layout.layer);
    if (layout.rotation) element.style.rotate = `${layout.rotation}deg`;
    else element.style.removeProperty('rotate');
    if (!view.shape) return;
    if (view.direction) view.shape.setAttribute('data-direction', view.direction);
    paintLectureShape(view.shape, layout.width, layout.height);
  }

  // A line also stores its direction, which changes when an end crosses the other one.
  const stateOf = (view, id) => view.line ? { ...layoutOf(id), direction: view.direction } : layoutOf(id);
  function apply(view, { direction, ...layout }) {
    if (direction) view.direction = direction;
    paint(view, layout);
  }
  const commit = (id, { direction, ...layout }, focus) => onLayout(id, layout, focus, direction);

  const point = event => clientToWorld(
    { x: 0, y: 0, w: blocks.offsetWidth, h: Math.max(1, blocks.offsetHeight) },
    blocks.getBoundingClientRect(), event.clientX, event.clientY,
  );
  const scaleOf = () => sheet.getBoundingClientRect().width / 960;
  /** The slide in the coordinates of the objects, which start below the title. */
  function slideArea() {
    const [area, own] = [sheet.getBoundingClientRect(), blocks.getBoundingClientRect()];
    const scale = area.width / 960;
    return { x: (area.x - own.x) / scale, y: (area.y - own.y) / scale, width: 960, height: area.height / scale };
  }

  function placeSelection() {
    const view = views.get(selected);
    placeColumns(view);
    if (view) selection.place(stateOf(view, selected), { line: view.line, scale: scaleOf(), area: slideArea(), turning: gesture?.kind === 'rotate' });
    onView();
  }

  // The lines between the columns of the selected table are dragged. The keyboard has the width of the column in the properties.
  let columns = null;
  const columnGrips = [];
  const tableOf = view => view?.element.querySelector(':scope > .object-content > table') ?? null;
  /** Widths of the columns as they are, in units of the slide, or null. */
  function widthsOf(id) {
    const table = tableOf(views.get(id));
    const row = table && [...table.rows].reduce((most, line) => line.cells.length > (most?.cells.length ?? 0) ? line : most, null);
    return row ? [...row.cells].map(cell => cell.offsetWidth) : null;
  }
  function placeColumns(view) {
    const table = tableOf(view);
    const sizes = table && widthsOf(selected);
    const count = sizes ? sizes.length - 1 : 0;
    while (columnGrips.length > count) columnGrips.pop().remove();
    while (columnGrips.length < count) {
      const grip = makeElement('div', 'column-grip');
      const index = columnGrips.push(grip) - 1;
      grip.addEventListener('pointerdown', event => {
        if (!event.isPrimary || event.button !== 0 || gesture || columns) return;
        event.preventDefault();
        columns = { index, grip, pointer: event.pointerId, start: point(event), id: selected, sizes: null };
        grip.setPointerCapture(event.pointerId);
      });
      // The open text keeps the focus.
      grip.addEventListener('mousedown', event => event.preventDefault());
      grip.addEventListener('pointermove', dragColumn);
      grip.addEventListener('pointerup', () => finishColumn(true));
      for (const name of ['pointercancel', 'lostpointercapture']) grip.addEventListener(name, () => finishColumn(false));
      grip.title = label('table-drag');
      selection.element.append(grip);
    }
    if (!count) return;
    const body = view.element.querySelector(':scope > .object-content');
    let left = view.element.clientLeft + table.offsetLeft - body.scrollLeft;
    const top = Math.max(0, view.element.clientTop + table.offsetTop - body.scrollTop);
    const caption = table.caption?.offsetHeight ?? 0;
    columnGrips.forEach((grip, index) => {
      left += sizes[index];
      grip.style.left = `${left}px`;
      grip.style.top = `${top + caption}px`;
      grip.style.height = `${Math.max(0, Math.min(view.element.offsetHeight - top, table.offsetHeight) - caption)}px`;
    });
  }
  function dragColumn(event) {
    if (columns?.pointer !== event.pointerId) return;
    const view = views.get(columns.id);
    const { start, index } = columns;
    const now = point(event);
    const { x } = rotateLecturePoint({ x: now.x - start.x, y: now.y - start.y }, -(view.live?.rotation ?? 0));
    if (!columns.sizes && Math.abs(x) < 2) return;
    columns.sizes ??= widthsOf(columns.id);
    columns.next = moveLectureColumn(columns.sizes, index, event.altKey ? x : snap(x, 4), LECTURE_COLUMN_MIN);
    const table = tableOf(view);
    columns.before ??= [table.getAttribute('data-columns')];
    table.setAttribute('data-columns', columns.next.join(' '));
    paintLectureTable(table);
    columns.grip.toggleAttribute('data-active', true);
    placeSelection();
  }
  function finishColumn(keep) {
    if (!columns) return;
    const { id, sizes, next, before, grip } = columns;
    columns = null;
    grip.removeAttribute('data-active');
    if (!sizes) return;
    skipClick();
    if (keep && next.some((size, at) => size !== sizes[at])) { onColumns(id, next); return; }
    const table = tableOf(views.get(id));
    if (!table) return;
    if (before[0] === null) table.removeAttribute('data-columns');
    else table.setAttribute('data-columns', before[0]);
    paintLectureTable(table);
    placeSelection();
  }

  function showSelection() {
    follower.disconnect();
    const view = views.get(selected);
    if (!view) { selection.element.remove(); onView(); return; }
    // After its object in the page, so that Tab goes from the object to its handles.
    if (view.title) blocks.prepend(selection.element);
    else if (view.slot.nextSibling !== selection.element) view.slot.after(selection.element);
    selection.name();
    placeSelection();
    follower.observe(view.element);
    follower.observe(blocks);
  }

  // The top left of the slide is a limit. An object from a file that is already beyond it is not pulled back.
  function shifted(original, dx, dy) {
    const [area, box] = [slideArea(), lectureBounds(original)];
    const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
    const round = value => Math.round(value * 100) / 100 || 0;
    return {
      ...original,
      x: round(original.x + clamp(dx, Math.min(0, area.x - box.x), Math.max(0, area.x + area.width - 20 - box.x))),
      y: round(original.y + Math.max(dy, Math.min(0, area.y - box.y))),
    };
  }
  function lineEnd(view, original, kind, dx, dy) {
    const ends = lectureLineEnds(original, original.direction);
    const target = ends[kind === 'start' ? 0 : 1];
    const area = slideArea();
    target.x = Math.max(Math.min(area.x, target.x), target.x + dx);
    target.y = Math.max(Math.min(area.y, target.y), target.y + dy);
    const next = lectureLineLayout(...ends);
    return next ? { ...next.box, layer: original.layer, direction: next.direction } : { ...view.live, direction: view.direction };
  }

  /**
   * What the moved object can align with: the edges and the center of the slide, the guides of the lesson and the other objects.
   * An end of a line also follows the other end, to stay horizontal or vertical.
   */
  function targetsOf(id, line = null) {
    const area = slideArea();
    const slide = { x: area.x, y: area.y, width: area.width, height: 540 };
    const targets = lectureGuides([slide, ...(line ? [line] : []), ...Array.from(views.keys()).filter(at => at !== id).map(at => lectureBounds(layoutOf(at)))]);
    // A slide with a lot of content is taller, and its lower edge is further down.
    targets.y[2] = area.y + area.height;
    const own = guides();
    targets.x.splice(3, 0, ...own.x.map(at => area.x + at));
    targets.y.splice(3, 0, ...own.y.map(at => area.y + at));
    return targets;
  }

  function showGuides({ x = null, y = null } = {}) {
    [x, y].forEach((guide, index) => {
      const line = guideLines[index];
      if (!guide) { line.remove(); return; }
      const area = slideArea();
      line.style.left = `${index ? area.x : guide.at}px`;
      line.style.top = `${index ? guide.at : area.y}px`;
      line.style[index ? 'width' : 'height'] = `${index ? area.width : area.height}px`;
      if (!line.isConnected) blocks.append(line);
    });
  }

  function dragged({ original, guides }, dx, dy, event) {
    let [free, across] = [true, true];
    if (event.shiftKey) {
      [free, across] = Math.abs(dx) >= Math.abs(dy) ? [true, false] : [false, true];
      if (!free) dx = 0;
      if (!across) dy = 0;
    }
    const box = lectureBounds(original);
    const found = event.altKey ? {} : alignLectureBox({ ...box, x: box.x + dx, y: box.y + dy }, guides, 6 / scaleOf());
    const guide = { x: free ? found.x : null, y: across ? found.y : null };
    const step = event.altKey ? 1 : 4;
    const next = shifted(original, guide.x ? dx + guide.x.shift : snap(dx, step), guide.y ? dy + guide.y.shift : snap(dy, step));
    const reached = lectureBounds(next);
    // A limit of the slide can keep the object from the guide.
    for (const [axis, size] of [['x', 'width'], ['y', 'height']]) {
      if (guide[axis] && ![0, .5, 1].some(part => Math.abs(reached[axis] + part * reached[size] - guide[axis].at) < .02)) guide[axis] = null;
    }
    showGuides(guide);
    return next;
  }

  const resizing = (view, handle, invert) => ({ keep: (view.picture !== invert) && handle.length === 2, ...(view.picture ? { frame: LECTURE_IMAGE_FRAME } : {}) });
  function resized({ view, original, kind, guides: targets }, dx, dy, event) {
    const options = resizing(view, kind, event.shiftKey);
    if (event.altKey) {
      showGuides();
      return resizeLectureLayout(original, kind, dx, dy, { ...options, grid: 1 });
    }
    const { layout, x, y } = alignLectureResize(original, kind, dx, dy, targets, 6 / scaleOf(), { ...options, grid: 4 });
    showGuides({ x, y });
    return layout;
  }
  function stretched({ view, original, kind, guides: targets }, dx, dy, event) {
    const end = lectureLineEnds(original, original.direction)[kind === 'start' ? 0 : 1];
    const guide = event.altKey ? {} : alignLectureBox({ x: end.x + dx, y: end.y + dy, width: 0, height: 0 }, targets, 6 / scaleOf());
    const step = event.altKey ? 1 : 4;
    showGuides(guide);
    return lineEnd(view, original, kind, guide.x ? guide.x.at - end.x : snap(dx, step), guide.y ? guide.y.at - end.y : snap(dy, step));
  }

  function turned({ original, start }, current, event) {
    const center = lectureCenter(original);
    const angle = at => Math.atan2(at.y - center.y, at.x - center.x) * 180 / Math.PI;
    const value = (original.rotation ?? 0) + angle(current) - angle(start);
    if (event.shiftKey) return turnLectureLayout(original, snap(value, 15));
    // Upright is easy to find again.
    const right = snap(value, 90);
    return turnLectureLayout(original, !event.altKey && Math.abs(value - right) < 3 ? right : Math.round(value));
  }

  // The click that ends a drag must not select a cell or clear the selection.
  function skipClick() {
    const stop = event => { if (event.isTrusted) event.stopPropagation(); };
    window.addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', stop, { capture: true }));
  }

  function press(event, target, id, kind) {
    if (!event.isPrimary || event.button !== 0 || gesture) return;
    gesture = { pointer: event.pointerId, target, id, view: views.get(id), kind, clientX: event.clientX, clientY: event.clientY, started: false };
  }
  function begin() {
    const { target, pointer, view, id, clientX, clientY } = gesture;
    // The scale can change after the press, when the properties open. Read the first point again.
    Object.assign(gesture, { started: true, start: point({ clientX, clientY }), original: stateOf(view, id), before: view.live });
    const { kind, original } = gesture;
    const other = kind === 'start' || kind === 'end' ? lectureLineEnds(original, original.direction)[kind === 'start' ? 1 : 0] : null;
    if (kind !== 'rotate') gesture.guides = targetsOf(id, other && { ...other, width: 0, height: 0 });
    target.setPointerCapture(pointer);
  }
  function drag(event) {
    if (gesture?.pointer !== event.pointerId) return;
    if (!gesture.started) {
      const limit = gesture.kind !== 'move' ? 1 : event.pointerType === 'mouse' ? 4 : 8;
      if (Math.hypot(event.clientX - gesture.clientX, event.clientY - gesture.clientY) < limit) return;
      begin();
    }
    const { view, start, kind } = gesture;
    const current = point(event);
    const [dx, dy] = [current.x - start.x, current.y - start.y];
    apply(view, kind === 'move' ? dragged(gesture, dx, dy, event)
      : kind === 'rotate' ? turned(gesture, current, event)
        : kind === 'start' || kind === 'end' ? stretched(gesture, dx, dy, event)
          : resized(gesture, dx, dy, event));
    placeSelection();
    extent();
  }
  function finish(keep) {
    if (!gesture) return;
    const { started, view, id, original, before } = gesture;
    gesture = null;
    if (!started) return;
    showGuides();
    skipClick();
    if (keep && JSON.stringify(stateOf(view, id)) !== JSON.stringify(original)) {
      commit(id, stateOf(view, id), 'object');
      return;
    }
    if (before) apply(view, { ...before, direction: original.direction });
    else paint(view, before);
    extent();
    placeSelection();
  }
  window.addEventListener('pointermove', drag);
  for (const [name, keep] of [['pointerup', true], ['pointercancel', false], ['lostpointercapture', false]]) {
    window.addEventListener(name, event => {
      // A finger is captured by the part that it touched until the object takes it.
      if (gesture?.pointer === event.pointerId && (name !== 'lostpointercapture' || event.target === gesture.target)) finish(keep);
    });
  }
  window.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || (!gesture?.started && !columns)) return;
    event.preventDefault();
    event.stopPropagation();
    finish(false);
    finishColumn(false);
  }, { capture: true });
  window.addEventListener('pointerdown', event => { pressed = event.target; }, { capture: true });
  // The edge of the selection is over the border of the object: a double click there writes, as in the rest of the object.
  selection.grips.get('move').addEventListener('dblclick', () => { if (selected) onEdit(selected, null); });
  // An empty shape lets the click through to what is below, but a double click inside the shape that was selected writes in it.
  const insideShape = (view, { clientX, clientY }) => {
    const outline = view?.shape && !view.line ? view.shape.querySelector(':scope > svg > [data-hit]') : null;
    const matrix = outline?.getScreenCTM();
    return !!matrix && outline.isPointInFill(new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse()));
  };
  let chosenShape = null;
  sheet.addEventListener('click', event => {
    if (insideShape(views.get(selected), event)) chosenShape = { id: selected, at: event.timeStamp };
    else if (chosenShape && event.timeStamp - chosenShape.at > 600) chosenShape = null;
  }, { capture: true });
  sheet.addEventListener('dblclick', event => {
    if (!chosenShape || event.timeStamp - chosenShape.at > 800 || !insideShape(views.get(chosenShape.id), event)) return;
    const { id } = chosenShape;
    chosenShape = null;
    event.stopPropagation();
    onSelect(id, null);
    onEdit(id, null);
  }, { capture: true });
  workspace.addEventListener('click', event => {
    const keeps = '.stage-object, .selection, .sheet-title, .inline-edit, .slide-guide';
    if (selected && !event.target.closest(keeps) && !pressed?.closest?.(keeps)) onSelect(null, null);
  });

  for (const [kind, grip] of selection.grips) {
    grip.addEventListener('pointerdown', event => {
      press(event, grip, selected, kind);
      event.preventDefault();
    });
    if (kind !== 'move') grip.addEventListener('keydown', event => onArrow(event, selected, kind));
  }

  function onArrow(event, id, kind) {
    const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (!Object.hasOwn(directions, event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    if (gesture) return;
    const view = views.get(id);
    const original = stateOf(view, id);
    const step = event.shiftKey ? 12 : 1;
    const [x, y] = directions[event.key].map(value => value * step);
    let next;
    if (kind === 'rotate') {
      const way = Math.sign(x + y);
      const value = original.rotation ?? 0;
      next = turnLectureLayout(original, !event.shiftKey ? value + way : (way > 0 ? Math.floor(value / 15) + 1 : Math.ceil(value / 15) - 1) * 15);
    } else if (kind === 'start' || kind === 'end') next = lineEnd(view, original, kind, x, y);
    else if (kind === 'move') next = shifted(original, x, y);
    else {
      // In a rotated object the arrows follow its own sides.
      const along = rotateLecturePoint({ x, y }, original.rotation ?? 0);
      next = resizeLectureLayout(original, kind, along.x, along.y, { ...resizing(view, kind, false), single: true });
    }
    commit(id, next, kind === 'move' ? 'object' : kind);
  }

  /** The parts that the title and the objects have in common: select, drag, edit and the arrows. */
  function bindObject(element, id, isEmpty) {
    element.addEventListener('dragstart', event => event.preventDefault());
    element.addEventListener('click', event => {
      const target = event.target.closest('[data-cell]');
      onSelect(id, target ? JSON.parse(target.dataset.cell) : null);
      // An empty area is ready for typing with one click.
      if (isEmpty()) onEdit(id, null);
    });
    element.addEventListener('dblclick', event => {
      const target = event.target.closest('[data-cell]');
      onEdit(id, target ? JSON.parse(target.dataset.cell) : null);
    });
    element.addEventListener('focus', () => { if (selected !== id) onSelect(id, null); });
    element.addEventListener('keydown', event => {
      if (event.key === 'Enter' && event.target === element) {
        event.preventDefault();
        onEdit(id, selected === id ? cell : null);
        return;
      }
      if (event.target === element) onArrow(event, id, 'move');
    });
  }

  title.dataset.object = TITLE;
  title.tabIndex = 0;
  title.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' || selected === TITLE) press(event, title, TITLE, 'move');
  });
  bindObject(title, TITLE, () => !title.textContent);

  function showTitle(slide) {
    const { titleLayout } = slide;
    styleTitle(title, slide);
    title.textContent = slide.title;
    title.hidden = !slide.title && !titleLayout;
    if (slide.title) delete title.dataset.prompt;
    else title.dataset.prompt = label('prompt-title');
    if (slide.layout) sheet.dataset.layout = slide.layout;
    else delete sheet.dataset.layout;
    for (const ghost of sheet.querySelectorAll('.title-ghost')) ghost.remove();
    if (title.hidden) return;
    const view = { title: true, element: title, live: null, ghost: null, flow: !slide.layout, text: slide.title, slide };
    views.set(TITLE, view);
    paint(view, titleLayout ?? null);
  }

  /** An empty area says what it is for. The text is not in the page as content: the lesson never has it. */
  function showArea(element, id, role) {
    element.dataset.placeholder = role;
    element.dataset.prompt = label(`prompt-${role}`);
    element.setAttribute('aria-label', `${label(`area-${role}`)} · ${element.dataset.prompt}`);
    const { offers } = LECTURE_AREA_ROLES[role];
    if (!offers.length) return;
    const group = makeElement('div', 'area-offers');
    for (const kind of offers) {
      const button = makeElement('button');
      button.type = 'button';
      button.dataset.offer = kind;
      button.title = label(`menu-${kind}`);
      button.setAttribute('aria-label', button.title);
      button.append(strokeIcon(OFFER_ICONS[kind], { className: 'tool-icon' }));
      for (const type of ['pointerdown', 'dblclick']) button.addEventListener(type, event => event.stopPropagation());
      button.addEventListener('click', event => { event.stopPropagation(); onOffer(id, kind); });
      group.append(button);
    }
    element.append(group);
  }

  function makeView(object) {
    const { id, content } = object;
    const slot = makeElement('div', 'object-slot');
    const element = makeElement('div', 'stage-object');
    element.dataset.object = id;
    element.tabIndex = 0;
    element.setAttribute('role', 'group');
    element.setAttribute('aria-label', `${label('object')} ${id}`);
    const body = makeElement('div', 'object-content');
    body.append(objectView(object, label));
    const view = { slot, element, live: null, ghost: null, line: false, picture: content.tag === 'img', area: isLecturePlaceholder(object) };
    if (isLectureShape(content)) {
      element.dataset.free = '';
      view.shape = body.firstElementChild;
      if (isLectureLine(content.attrs['data-shape'])) {
        view.line = true;
        view.direction = content.attrs['data-direction'] ?? 'right';
      }
    }
    element.append(body);
    if (view.area) {
      showArea(element, id, object.area);
      if (object.layout) slot.dataset.empty = '';
    }
    element.addEventListener('pointerdown', event => {
      if (event.target.closest('input, textarea, [contenteditable]')) return;
      // A finger scrolls the page over an object that is not selected yet.
      if (event.pointerType !== 'mouse' && selected !== id) return;
      // The scrollbar of a long text is not a place to drag.
      if (event.target === body && (event.offsetX > body.clientWidth || event.offsetY > body.clientHeight)) return;
      press(event, element, id, 'move');
    });
    bindObject(element, id, () => view.area);
    if (view.shape) view.slot = element;
    else slot.append(element);
    return view;
  }

  // Equations arrive later on the first use. The copies that keep the space of moved objects need them too.
  function drawMath() {
    for (const element of blocks.querySelectorAll('code[data-math]:not([data-drawn], [data-math-error])')) {
      const equation = { latex: element.textContent, mode: element.dataset.math };
      if (!equation.latex.trim()) continue;
      const show = result => {
        if (result.svg) placeLectureMath(element, result);
        else element.dataset.mathError = '';
      };
      const ready = math.get(equation.latex, equation.mode);
      if (ready) show(ready);
      else void math.request(equation).then(result => { if (element.isConnected) show(result); });
    }
  }

  function select(id, path) {
    selected = id;
    cell = path;
    for (const [at, view] of views) {
      view.element.toggleAttribute('data-selected', at === selected);
      for (const candidate of view.element.querySelectorAll('[data-cell]')) {
        candidate.toggleAttribute('data-cell-selected', at === selected && cell !== null && candidate.dataset.cell === JSON.stringify(cell));
      }
    }
    showSelection();
  }

  return {
    fit,
    layoutOf,
    widthsOf,
    slideArea,
    /** Upright box around the selected object, in the units of the slide. */
    selectedBounds() {
      if (!views.has(selected)) return null;
      const [area, box] = [slideArea(), lectureBounds(layoutOf(selected))];
      return { ...box, x: box.x - area.x, y: box.y - area.y };
    },
    /** Top of the space of the objects in the slide. */
    originY: () => -slideArea().y,
    /** Height that the content of an object needs in a width. */
    naturalHeight(id, width) {
      const probe = makeElement('div', 'stage-object object-ghost');
      probe.style.position = 'absolute';
      probe.style.width = `${width}px`;
      probe.append(views.get(id).element.querySelector('.object-content').cloneNode(true));
      blocks.append(probe);
      const height = probe.offsetHeight;
      probe.remove();
      return height;
    },
    select,
    /** A menu opened by a long press: the finger that is down does not drag. */
    release() { if (!gesture?.started) gesture = null; },
    render(slide, id, path, theme, image) {
      gesture = null;
      paintTheme(sheet, theme);
      numberSheet(sheet, slide);
      if (image !== background) paintBackground(sheet, background = image);
      flow = lectureHasFlow(slide);
      // The notes of the presenter have their field below the slide.
      const objects = slide.objects.filter(object => !isLectureNote(object));
      views = new Map(objects.map(object => [object.id, makeView(object)]));
      blocks.replaceChildren(...Array.from(views.values(), view => view.slot));
      showTitle(slide);
      for (const object of objects) if (object.layout) paint(views.get(object.id), object.layout);
      for (const image of blocks.querySelectorAll('img[data-crop]')) cropLectureImage(image);
      for (const image of blocks.querySelectorAll('img')) if (!image.complete) image.addEventListener('load', placeSelection, { once: true });
      drawMath();
      select(id, path);
      extent();
      fit();
    },
    focus(id, where = 'object') {
      if (where === 'object') views.get(id)?.element.focus({ preventScroll: true });
      else selection.grips.get(where)?.focus({ preventScroll: true });
    },
  };
}
