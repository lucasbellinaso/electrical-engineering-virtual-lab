import { paintLectureCode } from '../../assets/js/lecture/code.js';
import { followLectureLine, LECTURE_LINE_LINKS, lectureAnchors, readLectureLink } from '../../assets/js/lecture/connect.js';
import { LECTURE_STAGE_RULES } from '../../assets/js/lecture/stage-style.js';
import { cropLectureImage, LECTURE_CROP_ATTRIBUTES } from '../../assets/js/lecture/crop.js';
import { isLecturePlaceholder, LECTURE_AREA_ROLES, lectureHasFlow } from '../../assets/js/lecture/layouts.js';
import { isLectureReference } from '../../assets/js/lecture/numbering.js';
import { isLectureOnSlide } from '../../assets/js/lecture/reading.js';
import { placeLectureMath } from '../../assets/js/lecture/math.js';
import { isLectureApp } from '../../assets/js/lecture/app.js';
import { isLectureLine, lectureShapeGrips, isLectureShape, lectureLineEnds, lectureLineLayout, paintLectureShape } from '../../assets/js/lecture/shape.js';
import { LECTURE_BOX_ATTRIBUTES, LECTURE_STYLE_ATTRIBUTES } from '../../assets/js/lecture/font.js';
import { LECTURE_CELL_ATTRIBUTES, LECTURE_ROW_ATTRIBUTES, LECTURE_TABLE_ATTRIBUTES, lectureArea, lectureCellBeside, paintLectureTable } from '../../assets/js/lecture/table.js';
import { lectureThemeProperties } from '../../assets/js/lecture/theme.js';
import { lectureInRectangle, lectureUnion, scaleLectureLayouts } from '../../assets/js/lecture/group.js';
import { createTableGrips } from './table-grips.js';
import {
  alignLectureBox, alignLectureResize, LECTURE_IMAGE_FRAME, LECTURE_RESIZE_HANDLES, lectureBounds, lectureCenter, lectureGridPlace, lectureGuides, lockLectureEnd, resizeLectureLayout,
  rotateLecturePoint, turnLectureLayout,
} from '../../assets/js/lecture/placement.js';
import { strokeIcon } from '../../assets/js/ui/icons.js?v=1.1.183';
import { clientToWorld, rectFromPoints, snap } from '../../assets/js/editor/view/geometry.js?v=1.1.183';

/** The title is not an object of the lesson, but on the stage it is selected, moved and resized as one. No id has this form. */
export const TITLE = '@title';
/** Step of the grid that Ctrl turns on, in units of the slide. */
const SLIDE_GRID = 10;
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
  for (const name of ['data-role', ...LECTURE_STYLE_ATTRIBUTES, ...LECTURE_BOX_ATTRIBUTES]) if (node.attrs[name]) element.setAttribute(name, node.attrs[name]);
  if (isLectureApp(node)) {
    element.dataset.app = node.attrs['data-app'];
    element.dataset.hint = label('app-hint');
  }
  if (node.attrs['data-math']) element.dataset.math = node.attrs['data-math'];
  if (node.attrs['data-number']) element.dataset.number = node.attrs['data-number'];
  if (node.tag === 'th' && node.attrs.scope) element.scope = node.attrs.scope;
  if (node.tag === 'td' || node.tag === 'th') element.dataset.cell = JSON.stringify(path);
  const own = { table: LECTURE_TABLE_ATTRIBUTES, tr: LECTURE_ROW_ATTRIBUTES, td: LECTURE_CELL_ATTRIBUTES, th: LECTURE_CELL_ATTRIBUTES }[node.tag] ?? [];
  for (const name of own) if (node.attrs[name]) element.setAttribute(name, node.attrs[name]);
  node.children.forEach((child, index) => element.append(contentView(child, label, [...path, index])));
  if (node.tag === 'table') paintLectureTable(element);
  if (node.attrs['data-language']) {
    element.dataset.language = node.attrs['data-language'];
    paintLectureCode(element);
  }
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

const ADJUSTMENTS = Object.freeze(['shaft', 'head']);

/** Steps of the zoom, as parts of the 960 units of the slide in pixels. */
const LECTURE_ZOOMS = Object.freeze([.25, .5, .75, 1, 1.25, 1.5, 2, 3]);

/** Border and handles of the selected object, or of several ones together, above all the others. */
function createSelection(label) {
  const element = makeElement('div', 'selection');
  const edge = makeElement('div', 'selection-edge');
  // With several objects, the outline of each one. The box around them has the handles.
  const members = [];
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
  // The proportions of a block arrow, by handles inside of it.
  for (const name of ADJUSTMENTS) {
    const grip = makeElement('button', 'grip');
    grip.type = 'button';
    grip.dataset.adjust = name;
    grip.hidden = true;
    grips.set(name, grip);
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
        const text = grip.dataset.resize ? `${label('resize')}${kind === 'se' ? '' : ` · ${label(`crop-${kind}`)}`}` : label(grip.dataset.adjust ? `adjust-${kind}` : kind);
        grip.title = text;
        grip.setAttribute('aria-label', text);
      }
    },
    /** `outlines`: layouts of the objects, when there are several. Together they are only moved and resized by a corner. */
    place(layout, { line = false, scale, area, turning, outlines = [], adjust = [] }) {
      const several = outlines.length > 0;
      while (members.length > outlines.length) members.pop().remove();
      while (members.length < outlines.length) { const outline = makeElement('div', 'member-edge'); edge.after(outline); members.push(outline); }
      outlines.forEach((item, index) => {
        const { style } = members[index];
        for (const [name, value] of [['left', item.x - layout.x], ['top', item.y - layout.y], ['width', item.width], ['height', item.height]]) style[name] = `${value}px`;
        style.rotate = `${item.rotation ?? 0}deg`;
      });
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
        if (grip.dataset.adjust) {
          const found = adjust.find(item => item.name === kind);
          grip.hidden = !found;
          if (found) { grip.style.left = `${found.x}px`; grip.style.top = `${found.y}px`; }
          continue;
        }
        grip.hidden = kind === 'start' || kind === 'end' ? !line : line || (several && !(side && kind.length === 2) && kind !== 'move') || (kind.length === 1 && small[/[ns]/.test(kind) ? 'width' : 'height']);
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

export function createLectureCanvas({ workspace, frame, sheet, blocks, title, label, math, guides, onSelect, onLayout, onAdjust, onColumns, onRows, onEdit, onOffer, onView, onScale }) {
  let views = new Map();
  // Ids of the selection, in the order of the slide, and the only one of them, or null when there are none or several.
  let chosen = [];
  let selected = null;
  // The selection when the pointer went down: the focus that comes with it already changes the present one.
  let earlier = null;
  let holding = false;
  // With a finger there is no Shift: from the menu, the next touches add objects.
  let adding = false;
  let marquee = null;
  const band = makeElement('div', 'marquee');
  const groupEdge = makeElement('div', 'group-edge');
  let cell;
  // The other end of the chosen cells, or null for one cell.
  let cellEnd = null;
  let background = null;
  let flow = true;
  let gesture;
  let pressed = null;
  const selection = createSelection(label);
  const guideLines = ['x', 'y'].map(axis => { const line = makeElement('div', 'guide'); line.dataset.axis = axis; return line; });

  // Without a choice of its own, the slide fits the window.
  let zoom = null;
  function fit() {
    if (!workspace.clientWidth) return;
    const style = getComputedStyle(workspace);
    const width = workspace.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const height = workspace.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    // The 960 x 540 area fits whole. A taller slide scrolls.
    const scale = zoom ?? Math.max(.3, Math.min(1, width / 960, height / 540));
    // Handles keep a usable size when the slide is small.
    sheet.style.setProperty('--grip-scale', String(Math.max(1, .8 / scale)));
    // One pixel of the screen, for the lines of the guides.
    sheet.style.setProperty('--pixel', `${1 / scale}px`);
    sheet.style.transform = `scale(${scale})`;
    frame.style.width = `${sheet.offsetWidth * scale}px`;
    frame.style.height = `${sheet.offsetHeight * scale}px`;
    placeSelection();
    onScale?.(scale, zoom === null);
  }
  /** A scale of the slide, or null to fit the window. What is in the middle of the window stays there. */
  function setZoom(value) {
    // The point of the slide that is in the middle, in units of the slide: margins and centering change with the scale.
    const view = workspace.getBoundingClientRect();
    const [x, y] = [view.left + workspace.clientLeft + workspace.clientWidth / 2, view.top + workspace.clientTop + workspace.clientHeight / 2];
    const before = sheet.getBoundingClientRect();
    const scale = scaleOf();
    const [u, v] = [(x - before.left) / scale, (y - before.top) / scale];
    zoom = value === null ? null : Math.min(LECTURE_ZOOMS.at(-1), Math.max(LECTURE_ZOOMS[0], value));
    fit();
    const after = sheet.getBoundingClientRect();
    const next = scaleOf();
    workspace.scrollLeft += after.left + u * next - x;
    workspace.scrollTop += after.top + v * next - y;
  }
  /** The next step above or below what is seen now. */
  function stepZoom(way) {
    const now = scaleOf();
    setZoom((way > 0 ? LECTURE_ZOOMS.find(step => step > now + .005) : LECTURE_ZOOMS.findLast(step => step < now - .005)) ?? (way > 0 ? LECTURE_ZOOMS.at(-1) : LECTURE_ZOOMS[0]));
  }
  const observer = new ResizeObserver(fit);
  observer.observe(workspace);
  observer.observe(sheet);
  // An equation or an image that arrives later changes the size of its object, and the place of the next ones.
  const follower = new ResizeObserver(() => placeSelection());

  function extent() {
    const bottom = Math.max(0, ...Array.from(views, ([id, view]) => {
      const rect = view.live && lectureBounds(layoutOf(id));
      return rect ? rect.y + rect.height : 0;
    }));
    blocks.style.minHeight = `${bottom}px`;
  }

  function layoutOf(id) {
    const view = views.get(id);
    if (!view) return null;
    const element = view.element;
    // The height of a table is the one of its rows, whatever the box in the file.
    if (view.live) return view.table ? { ...view.live, height: element.offsetHeight } : view.live;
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
  /** `items`: [{ id, state, rows }], in one step of the history. `focus`: part of the object `id` that keeps the focus. */
  const commit = (items, id, focus) => onLayout(items.map(({ id: at, state: { direction, ...layout }, rows, links }) => ({ id: at, layout, direction, rows, links })), id, focus);

  const membersOf = group => [...views.keys()].filter(id => views.get(id).group === group);
  /** The group where some objects, and not all of them, are selected. A click in it goes from one object to another. */
  function insideOf(ids) {
    const group = views.get(ids[0])?.group;
    return group && ids.every(id => views.get(id)?.group === group) && ids.length < membersOf(group).length ? group : null;
  }
  /** What a click on an object selects: its group, or only the object. */
  function unitOf(id, ids = chosen) {
    const group = views.get(id)?.group;
    return group && group !== insideOf(ids) ? membersOf(group) : [id];
  }
  const wholeGroups = ids => ids.flatMap(id => views.get(id)?.group ? membersOf(views.get(id).group) : [id]);
  /** A click on an object: `before` is the selection that it found. In the group that was selected, it goes to the object. */
  function choose(id, path, before, add) {
    const unit = unitOf(id, before);
    if (add) {
      const base = insideOf(before) && insideOf(before) === views.get(id).group ? before : wholeGroups(before);
      onSelect(base.includes(id) ? base.filter(at => !unit.includes(at)) : [...base, ...unit], null);
      return;
    }
    if (unit.length > 1 && before.length === unit.length && unit.every(at => before.includes(at))) onSelect([id], path);
    else onSelect(unit, unit.length === 1 ? path : null);
  }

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

  const adjustGrips = (view, id) => {
    const layout = view.shape && !view.line ? layoutOf(id) : null;
    return layout ? lectureShapeGrips(Object.fromEntries(Array.from(view.shape.attributes, ({ name, value }) => [name, value])), layout.width, layout.height) : [];
  };
  /** Puts the handle `name` at a point of the slide, and gives the proportion that this makes. */
  function adjusted(view, id, name, at, shift = null) {
    const layout = layoutOf(id);
    const grip = adjustGrips(view, id).find(item => item.name === name);
    if (!grip) return null;
    const center = lectureCenter(layout);
    // Back to the sides of the object, which can be rotated.
    const local = at && rotateLecturePoint({ x: at.x - center.x, y: at.y - center.y }, -(layout.rotation ?? 0));
    const value = local ? grip.value(local.x + layout.width / 2, local.y + layout.height / 2) : grip.value(grip.x + shift.x, grip.y + shift.y);
    view.shape.setAttribute(`data-${name}`, String(value));
    paintLectureShape(view.shape, layout.width, layout.height);
    return String(value);
  }

  function placeSelection() {
    const view = views.get(selected);
    tableGrips.place(view);
    if (view) selection.place(stateOf(view, selected), { line: view.line, scale: scaleOf(), area: slideArea(), turning: gesture?.kind === 'rotate', adjust: adjustGrips(view, selected) });
    else if (chosen.length) {
      const outlines = chosen.map(layoutOf);
      selection.place(lectureUnion(outlines), { scale: scaleOf(), area: slideArea(), outlines });
    }
    const inside = insideOf(chosen);
    groupEdge.hidden = !inside;
    if (inside) {
      const box = lectureUnion(membersOf(inside).map(layoutOf));
      for (const [name, value] of [['left', box.x], ['top', box.y], ['width', box.width], ['height', box.height]]) groupEdge.style[name] = `${value}px`;
    }
    onView();
  }

  const tableGrips = createTableGrips({
    label, selection: selection.element, point, skipClick, find: () => views.get(selected), busy: () => !!gesture, onMove: () => { placeSelection(); extent(); },
    area: view => cell && lectureArea(view.table, cell, cellEnd ?? cell),
    onColumns: sizes => onColumns(selected, sizes), onRows: heights => onRows(selected, heights),
    onExtend: event => startCells(event, selected, cell),
  });
  // Cells are chosen with the mouse from one to another, or with a finger by the handle of the chosen ones.
  let cells = null;
  function startCells(event, id, from) {
    if (!event.isPrimary || event.button !== 0 || gesture) return;
    cells = { pointer: event.pointerId, id, from, last: null };
  }
  window.addEventListener('pointermove', event => {
    if (cells?.pointer !== event.pointerId) return;
    if (event.pointerType === 'mouse' && !event.buttons) { cells = null; return; }
    const element = views.get(cells.id)?.element;
    const target = document.elementsFromPoint(event.clientX, event.clientY).map(item => item.closest('[data-cell]')).find(item => item && element?.contains(item));
    if (!target) return;
    const path = target.dataset.cell;
    if (path === (cells.last ?? JSON.stringify(cells.from))) return;
    cells.last = path;
    onSelect([cells.id], cells.from, JSON.parse(path));
  });
  for (const name of ['pointerup', 'pointercancel']) window.addEventListener(name, event => {
    if (cells?.pointer !== event.pointerId) return;
    if (cells.last) skipClick();
    cells = null;
  });

  function showSelection() {
    follower.disconnect();
    const view = views.get(chosen.at(-1));
    if (!view) { selection.element.remove(); groupEdge.remove(); onView(); return; }
    // After its object in the page, so that Tab goes from the object to its handles.
    if (view.title && chosen.length === 1) blocks.prepend(selection.element);
    else if (view.title) blocks.append(selection.element);
    else if (view.slot.nextSibling !== selection.element) view.slot.after(selection.element);
    blocks.append(groupEdge);
    selection.name();
    placeSelection();
    for (const id of chosen) follower.observe(views.get(id).element);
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
  function targetsOf(ids, line = null) {
    const area = slideArea();
    const slide = { x: area.x, y: area.y, width: area.width, height: 540 };
    const targets = lectureGuides([slide, ...(line ? [line] : []), ...Array.from(views.keys()).filter(at => !ids.includes(at)).map(at => lectureBounds(layoutOf(at)))]);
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

  /** Ctrl, or Cmd, puts what moves on the grid of the slide, as in the Canvas. Without it there is only a small step, that Alt takes away. */
  function gridOf(event) {
    if (!event.ctrlKey && !event.metaKey) return { step: event.altKey ? 1 : 4, origin: null };
    const { x, y } = slideArea();
    return { step: SLIDE_GRID, origin: { x, y } };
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
    const grid = gridOf(event);
    const step = (value, axis) => grid.origin ? lectureGridPlace(box[axis] + value, grid.step, grid.origin[axis]) - box[axis] : snap(value, grid.step);
    const next = shifted(original, guide.x ? dx + guide.x.shift : free ? step(dx, 'x') : 0, guide.y ? dy + guide.y.shift : across ? step(dy, 'y') : 0);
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
    // With Shift a shape is as wide as it is tall. The others keep their proportion.
    const options = view.shape ? { square: event.shiftKey } : resizing(view, kind, event.shiftKey);
    const { step, origin } = gridOf(event);
    const { layout, x, y } = alignLectureResize(original, kind, dx, dy, event.altKey ? { x: [], y: [] } : targets, 6 / scaleOf(), { ...options, grid: step, origin });
    showGuides({ x, y });
    return layout;
  }
  function stretched({ view, original, kind, guides: targets }, dx, dy, event) {
    const ends = lectureLineEnds(original, original.direction);
    const [end, other] = kind === 'start' ? ends : ends.toReversed();
    const [free, tolerance, { step, origin }] = [{ x: end.x + dx, y: end.y + dy }, 6 / scaleOf(), gridOf(event)];
    if (event.shiftKey) {
      gesture.link = null;
      showAnchors();
      // The other end is a target too, and in one of the eight directions it says nothing.
      const own = axis => event.altKey ? [] : targets[axis].filter(at => Math.abs(at - other[axis]) > .01);
      const { end: next, x, y } = lockLectureEnd(other, free, { guides: { x: own('x'), y: own('y') }, tolerance, grid: step, origin, limit: slideArea() });
      showGuides({ x, y });
      return lineEnd(view, original, kind, next.x - end.x, next.y - end.y);
    }
    // An end that comes to the middle of a side of an object holds on to it. Alt leaves it free.
    const held = event.altKey ? null : anchorNear(free);
    gesture.link = held ? `${held.id} ${held.side}` : null;
    if (held) { showGuides(); return lineEnd(view, original, kind, held.at.x - end.x, held.at.y - end.y); }
    const guide = event.altKey ? {} : alignLectureBox({ ...free, width: 0, height: 0 }, targets, tolerance);
    showGuides(guide);
    const place = (delta, axis) => guide[axis] ? guide[axis].at - end[axis] : origin ? lectureGridPlace(free[axis], step, origin[axis]) - end[axis] : snap(delta, step);
    return lineEnd(view, original, kind, place(dx, 'x'), place(dy, 'y'));
  }

  const holds = view => !view.line && !view.area;
  const dots = [];
  /** The places of the objects near `point` where an end can hold on, and the one that it takes. */
  function showAnchors(places = [], taken = null) {
    for (const dot of dots.splice(0)) dot.remove();
    for (const at of places) {
      const dot = makeElement('div', 'anchor-dot');
      dot.style.left = `${at.x}px`;
      dot.style.top = `${at.y}px`;
      dot.toggleAttribute('data-taken', at === taken);
      blocks.append(dot);
      dots.push(dot);
    }
  }
  function anchorNear(at) {
    const [reach, around] = [14 / scaleOf(), 24 / scaleOf()];
    const places = [];
    let best = null;
    for (const [id, view] of views) {
      if (!holds(view)) continue;
      const box = lectureBounds(layoutOf(id));
      if (at.x < box.x - around || at.x > box.x + box.width + around || at.y < box.y - around || at.y > box.y + box.height + around) continue;
      for (const [side, place] of Object.entries(lectureAnchors(layoutOf(id)))) {
        places.push(place);
        const distance = Math.hypot(place.x - at.x, place.y - at.y);
        if (distance <= reach && (!best || distance < best.distance)) best = { id, side, at: place, distance };
      }
    }
    showAnchors(places, best?.at);
    return best;
  }
  /** While objects move, the arrows that hold on to them go along. */
  function follow(items) {
    const moving = new Set(items.map(item => item.id));
    for (const [id, view] of views) {
      if (!view.line || moving.has(id) || !view.links.some(link => moving.has(link?.id))) continue;
      if (!gesture.followers.has(id)) gesture.followers.set(id, { view, state: stateOf(view, id), before: view.live });
      const next = followLectureLine(gesture.followers.get(id).state, view.links, link => views.has(link.id) ? lectureAnchors(layoutOf(link.id))[link.side] : null);
      apply(view, next ?? gesture.followers.get(id).state);
    }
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
  const itemsOf = ids => ids.map(id => { const view = views.get(id); return { id, view, original: stateOf(view, id), before: view.live, rows: null }; });
  function begin() {
    const { target, pointer, view, id, clientX, clientY } = gesture;
    if (!chosen.includes(id)) onSelect(unitOf(id), null);
    const items = itemsOf(chosen);
    // The scale can change after the press, when the properties open. Read the first point again.
    Object.assign(gesture, { followers: new Map(), started: true, start: point({ clientX, clientY }), items, original: items.length > 1 ? lectureUnion(items.map(item => item.original)) : items[0].original });
    const { kind, original } = gesture;
    if (ADJUSTMENTS.includes(kind)) gesture.initial = items[0].view.shape.getAttribute(`data-${kind}`);
    const other = kind === 'start' || kind === 'end' ? lectureLineEnds(original, original.direction)[kind === 'start' ? 1 : 0] : null;
    if (kind !== 'rotate') gesture.guides = targetsOf(chosen, other && { ...other, width: 0, height: 0 });
    if (kind.length < 3 && /[ns]/.test(kind)) for (const item of items) if (item.view.table) item.rows = tableGrips.measure(item.view);
    target.setPointerCapture(pointer);
  }
  /** Gives a table the height of a layout, by its rows. The side that is not dragged stays, also when the text needs more room. */
  function fitRows(view, rows, layout, kind) {
    const heights = tableGrips.fit(view, rows, layout.height);
    if (!kind.includes('n') || layout.rotation) return heights;
    apply(view, { ...layout, y: Math.round((layout.y + layout.height - view.element.offsetHeight) * 100) / 100 });
    return heights;
  }
  const moveTogether = (items, from, to) => {
    const place = value => Math.round(value * 100) / 100 || 0;
    for (const { view, original } of items) apply(view, { ...original, x: place(original.x + to.x - from.x), y: place(original.y + to.y - from.y) });
  };
  /** The objects follow their box in proportion. The height of a table is the one of its rows, which can need more room. */
  function resizeTogether(items, from, to, handle) {
    scaleLectureLayouts(items.map(({ original: { direction, ...layout } }) => ({ layout, direction })), from, to, handle).forEach(({ layout, direction }, index) => {
      const item = items[index];
      apply(item.view, { ...layout, direction });
      if (item.rows) item.heights = fitRows(item.view, item.rows, layout, '');
    });
  }
  function dragTogether({ items, original, kind, guides: targets }, dx, dy, event) {
    if (kind === 'move') { moveTogether(items, original, dragged(gesture, dx, dy, event)); return; }
    const { step, origin } = gridOf(event);
    const { layout, x, y } = alignLectureResize(original, kind, dx, dy, event.altKey ? { x: [], y: [] } : targets, 6 / scaleOf(), { keep: true, grid: step, origin });
    showGuides({ x, y });
    resizeTogether(items, original, layout, kind);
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
    if (ADJUSTMENTS.includes(kind)) {
      gesture.value = adjusted(view, gesture.id, kind, current) ?? gesture.value;
      placeSelection();
      return;
    }
    const [dx, dy] = [current.x - start.x, current.y - start.y];
    const [item] = gesture.items;
    if (gesture.items.length > 1) dragTogether(gesture, dx, dy, event);
    else apply(view, kind === 'move' ? dragged(gesture, dx, dy, event)
      : kind === 'rotate' ? turned(gesture, current, event)
        : kind === 'start' || kind === 'end' ? stretched(gesture, dx, dy, event)
          : resized(gesture, dx, dy, event));
    if (gesture.items.length === 1 && item.rows) item.heights = fitRows(view, item.rows, view.live, kind);
    follow(gesture.items);
    placeSelection();
    extent();
  }
  function finish(keep) {
    if (!gesture) return;
    const { started, id, items, kind, value, initial, link, followers } = gesture;
    gesture = null;
    if (!started) return;
    showGuides();
    showAnchors();
    skipClick();
    if (ADJUSTMENTS.includes(kind)) {
      if (keep && value !== undefined && value !== initial) { onAdjust(id, kind, value); return; }
      const { view } = items[0];
      if (initial === null) view.shape.removeAttribute(`data-${kind}`);
      else view.shape.setAttribute(`data-${kind}`, initial);
      paint(view, view.live);
      placeSelection();
      return;
    }
    const states = items.map(item => ({ id: item.id, state: stateOf(item.view, item.id), rows: item.heights }));
    const end = kind === 'start' ? 0 : kind === 'end' ? 1 : -1;
    const held = items[0].view.links?.[end];
    let relinked = false;
    if (end >= 0 && link !== undefined && link !== (held ? `${held.id} ${held.side}` : null)) {
      states[0].links = { [LECTURE_LINE_LINKS[end]]: link };
      relinked = true;
    }
    if (keep && (relinked || states.some(({ state }, index) => JSON.stringify(state) !== JSON.stringify(items[index].original)))) {
      commit(states, id, 'object');
      return;
    }
    for (const { view, state, before } of followers.values()) {
      if (before) apply(view, { ...before, direction: state.direction });
      else paint(view, before);
    }
    for (const { view, original, before, heights } of items) {
      if (heights) tableGrips.restore(view);
      if (before) apply(view, { ...before, direction: original.direction });
      else paint(view, before);
    }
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
    holding = false;
    if (event.key === 'Escape' && (marquee || adding)) {
      event.preventDefault();
      event.stopPropagation();
      endMarquee(null);
      adding = false;
      return;
    }
    if (event.key !== 'Escape' || (!gesture?.started && !tableGrips.dragging)) return;
    event.preventDefault();
    event.stopPropagation();
    finish(false);
    tableGrips.cancel();
  }, { capture: true });
  window.addEventListener('pointerdown', event => {
    pressed = event.target;
    earlier = chosen;
    // The focus of a press that adds to the selection does not replace it.
    holding = event.shiftKey || adding;
  }, { capture: true });
  window.addEventListener('click', () => { holding = false; }, { capture: true });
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
    onSelect([id], null);
    onEdit(id, null);
  }, { capture: true });
  workspace.addEventListener('click', event => {
    const keeps = '.stage-object, .selection, .sheet-title, .inline-edit, .slide-guide';
    if (chosen.length && !event.shiftKey && !event.target.closest(keeps) && !pressed?.closest?.(keeps)) onSelect([], null);
  });

  // A rectangle from an empty place, as in the Canvas. A finger scrolls the page there.
  workspace.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'mouse' || !event.isPrimary || event.button !== 0 || gesture || event.ctrlKey) return;
    if (event.target.closest('.stage-object, .selection, .sheet-title, .inline-edit, .slide-guide, .rich-layer, .rich-bar, button, input, select, textarea')) return;
    // The scrollbars are not an empty place.
    const box = workspace.getBoundingClientRect();
    if (event.clientX - box.x > workspace.clientLeft + workspace.clientWidth || event.clientY - box.y > workspace.clientTop + workspace.clientHeight) return;
    marquee = { pointer: event.pointerId, clientX: event.clientX, clientY: event.clientY, before: event.shiftKey ? chosen : [], start: null };
  });
  function endMarquee(event) {
    if (!marquee) return;
    const { start, before } = marquee;
    marquee = null;
    band.remove();
    if (!start) return;
    skipClick();
    if (!event) return;
    const items = [...views].filter(([, view]) => !view.area).map(([id, view]) => ({ id, layout: layoutOf(id), direction: view.line ? view.direction : undefined }));
    onSelect([...before, ...wholeGroups(lectureInRectangle(items, rectFromPoints(start, point(event))))], null);
    // The arrows and the other keys act on what was chosen.
    if (chosen.length) views.get(chosen[0]).element.focus({ preventScroll: true });
  }
  window.addEventListener('pointermove', event => {
    if (marquee?.pointer !== event.pointerId) return;
    if (!event.buttons) { endMarquee(null); return; }
    if (!marquee.start) {
      if (Math.hypot(event.clientX - marquee.clientX, event.clientY - marquee.clientY) < 4) return;
      marquee.start = point(marquee);
      blocks.append(band);
    }
    const { x, y, w, h } = rectFromPoints(marquee.start, point(event));
    for (const [name, value] of [['left', x], ['top', y], ['width', w], ['height', h]]) band.style[name] = `${value}px`;
  });
  for (const [name, keep] of [['pointerup', true], ['pointercancel', false]]) window.addEventListener(name, event => {
    if (marquee?.pointer === event.pointerId) endMarquee(keep ? event : null);
  });

  for (const [kind, grip] of selection.grips) {
    grip.addEventListener('pointerdown', event => {
      press(event, grip, chosen[0], kind);
      event.preventDefault();
    });
    if (kind !== 'move') grip.addEventListener('keydown', event => onArrow(event, chosen[0], kind));
  }

  function onArrow(event, id, kind) {
    const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (!Object.hasOwn(directions, event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    if (gesture) return;
    const view = views.get(id);
    const step = event.shiftKey ? 12 : 1;
    const [x, y] = directions[event.key].map(value => value * step);
    if (chosen.length > 1 && chosen.includes(id)) {
      const items = itemsOf(chosen);
      const from = lectureUnion(items.map(item => item.original));
      if (kind === 'move') moveTogether(items, from, shifted(from, x, y));
      else {
        for (const item of items) if (item.view.table) item.rows = tableGrips.measure(item.view);
        resizeTogether(items, from, resizeLectureLayout(from, kind, x, y, { keep: true, single: true }), kind);
      }
      commit(items.map(item => ({ id: item.id, state: stateOf(item.view, item.id), rows: item.heights })), id, kind === 'move' ? 'object' : kind);
      return;
    }
    if (ADJUSTMENTS.includes(kind)) {
      const value = adjusted(view, id, kind, null, { x, y });
      if (value !== null) onAdjust(id, kind, value);
      return;
    }
    const original = stateOf(view, id);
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
      if (view.table && next.height !== original.height) {
        const rows = tableGrips.measure(view);
        apply(view, next);
        const heights = fitRows(view, rows, next, kind);
        commit([{ id, state: stateOf(view, id), rows: heights }], id, kind);
        return;
      }
    }
    commit([{ id, state: next }], id, kind === 'move' ? 'object' : kind);
  }

  /** With a cell chosen, the arrows go to the ones beside it, Shift takes them too, and Escape goes back to the whole table. */
  function onCellKey(event, id) {
    if (event.altKey || event.ctrlKey || event.metaKey) return false;
    if (event.key === 'Escape') { event.stopPropagation(); onSelect([id], null); return true; }
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!way) return false;
    const next = lectureCellBeside(views.get(id).table, cellEnd ?? cell, ...way);
    if (next && event.shiftKey) onSelect([id], cell, next);
    else if (next) onSelect([id], next);
    return true;
  }

  /** The parts that the title and the objects have in common: select, drag, edit and the arrows. */
  function bindObject(element, id, isEmpty) {
    element.addEventListener('dragstart', event => event.preventDefault());
    element.addEventListener('click', event => {
      const target = event.target.closest('[data-cell]');
      const path = target ? JSON.parse(target.dataset.cell) : null;
      const add = event.shiftKey || adding;
      if (path && event.shiftKey && selected === id && cell) onSelect([id], cell, path);
      else choose(id, path, event.detail && earlier ? earlier : chosen, add);
      // An empty area is ready for typing with one click.
      if (!add && isEmpty()) onEdit(id, null);
    });
    element.addEventListener('dblclick', event => {
      if (adding || (event.shiftKey && !cell)) return;
      const target = event.target.closest('[data-cell]');
      const path = target ? JSON.parse(target.dataset.cell) : null;
      if (selected !== id) onSelect([id], path);
      onEdit(id, path);
    });
    element.addEventListener('focus', () => { if (!holding && !chosen.includes(id)) onSelect(unitOf(id), null); });
    element.addEventListener('keydown', event => {
      if (event.key === 'Enter' && event.target === element) {
        event.preventDefault();
        if (selected !== id) onSelect([id], null);
        onEdit(id, cell);
        return;
      }
      if (event.target !== element) return;
      if (event.key === 'Escape' && !cell && insideOf(chosen)) {
        event.preventDefault();
        onSelect(membersOf(insideOf(chosen)), null);
        return;
      }
      if (selected === id && cell && onCellKey(event, id)) event.preventDefault();
      else onArrow(event, id, 'move');
    });
  }

  title.dataset.object = TITLE;
  title.tabIndex = 0;
  title.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' || chosen.includes(TITLE)) press(event, title, TITLE, 'move');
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
    const view = { slot, element, group: object.group, links: LECTURE_LINE_LINKS.map(name => readLectureLink(content.attrs?.[name])), live: null, ghost: null, line: false, picture: content.tag === 'img', table: content.tag === 'table' ? content : null, area: isLecturePlaceholder(object) };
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
      if (event.pointerType !== 'mouse' && !chosen.includes(id)) return;
      // The scrollbar of a long text is not a place to drag.
      if (event.target === body && (event.offsetX > body.clientWidth || event.offsetY > body.clientHeight)) return;
      // The mouse chooses cells. The table is moved by its border or, with a finger, by any part of it.
      // One that is selected with others, or in its group, is dragged by any part too.
      const alone = unitOf(id).length === 1 && !(chosen.length > 1 && chosen.includes(id));
      const from = alone && event.pointerType === 'mouse' && event.target.closest('[data-cell]');
      if (from) { if (!event.shiftKey) startCells(event, id, JSON.parse(from.dataset.cell)); } else press(event, element, id, 'move');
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

  function select(ids, path, end = null) {
    chosen = [...views.keys()].filter(id => ids.includes(id));
    selected = chosen.length === 1 ? chosen[0] : null;
    if (!chosen.length) adding = false;
    cell = path;
    cellEnd = end;
    const area = path && views.get(selected)?.table ? lectureArea(views.get(selected).table, path, end ?? path) : null;
    const marked = new Set(area?.cells.map(item => JSON.stringify(item.path)));
    for (const [at, view] of views) {
      view.element.toggleAttribute('data-selected', chosen.includes(at));
      for (const candidate of view.element.querySelectorAll('[data-cell]')) {
        candidate.toggleAttribute('data-cell-selected', at === selected && marked.has(candidate.dataset.cell));
      }
    }
    showSelection();
  }

  return {
    fit,
    setZoom,
    stepZoom,
    layoutOf,
    widthsOf: id => tableGrips.widths(views.get(id)),
    heightsOf: id => tableGrips.measure(views.get(id)).heights,
    /** Heights of the rows for another height of the whole table. */
    rowsFor(id, height) { const view = views.get(id); return tableGrips.plan(view, tableGrips.measure(view), height); },
    slideArea,
    unitOf: id => unitOf(id),
    /** The next touches, or clicks, add objects to the selection. */
    pickMore() { adding = true; },
    get picking() { return adding; },
    /** Upright box around the selection, in the units of the slide. */
    selectedBounds() {
      if (!chosen.length) return null;
      const [area, box] = [slideArea(), lectureUnion(chosen.map(layoutOf))];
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
    render(slide, ids, path, theme, image, end) {
      gesture = null;
      adding = false;
      endMarquee(null);
      paintTheme(sheet, theme);
      numberSheet(sheet, slide);
      if (image !== background) paintBackground(sheet, background = image);
      flow = lectureHasFlow(slide);
      // The notes of the presenter and the reading text have their field below the slide.
      const objects = slide.objects.filter(object => isLectureOnSlide(object));
      views = new Map(objects.map(object => [object.id, makeView(object)]));
      blocks.replaceChildren(...Array.from(views.values(), view => view.slot));
      showTitle(slide);
      for (const object of objects) if (object.layout) paint(views.get(object.id), object.layout);
      for (const image of blocks.querySelectorAll('img[data-crop]')) cropLectureImage(image);
      for (const image of blocks.querySelectorAll('img')) if (!image.complete) image.addEventListener('load', placeSelection, { once: true });
      drawMath();
      select(ids, path, end);
      extent();
      fit();
    },
    focus(id, where = 'object') {
      if (where === 'object') views.get(id)?.element.focus({ preventScroll: true });
      else selection.grips.get(where)?.focus({ preventScroll: true });
    },
  };
}
