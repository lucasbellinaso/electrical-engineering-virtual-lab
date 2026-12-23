import { LECTURE_STAGE_RULES } from '../../assets/js/lecture/stage-style.js';
import { cropLectureImage, LECTURE_CROP_ATTRIBUTES } from '../../assets/js/lecture/crop.js';
import { placeLectureMath } from '../../assets/js/lecture/math.js';
import { isLectureLine, isLectureShape, lectureLineEnds, lectureLineLayout, paintLectureShape } from '../../assets/js/lecture/shape.js';
import { lectureThemeProperties } from '../../assets/js/lecture/theme.js';
import { clientToWorld, snapPoint } from '../../assets/js/editor/view/geometry.js?v=1.1.183';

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

export function contentView(node, label, path = []) {
  if (typeof node === 'string') return document.createTextNode(node);
  if (node.tag === 'img' && !node.attrs.src.startsWith('data:')) {
    const placeholder = makeElement('span', '', node.attrs.alt || label('linked-image'));
    placeholder.dataset.imagePlaceholder = '';
    return placeholder;
  }
  const element = makeElement(node.tag === 'a' ? 'span' : node.tag);
  if (node.tag === 'a') element.dataset.link = '';
  if (node.tag === 'img') {
    element.alt = node.attrs.alt;
    element.src = node.attrs.src;
    for (const name of LECTURE_CROP_ATTRIBUTES) if (node.attrs[name]) element.setAttribute(name, node.attrs[name]);
  }
  if (isLectureShape(node)) for (const [name, value] of Object.entries(node.attrs)) element.setAttribute(name, value);
  if (node.attrs['data-math']) element.dataset.math = node.attrs['data-math'];
  if (node.tag === 'th' && node.attrs.scope) element.scope = node.attrs.scope;
  if (node.tag === 'td' || node.tag === 'th') element.dataset.cell = JSON.stringify(path);
  node.children.forEach((child, index) => element.append(contentView(child, label, [...path, index])));
  return element;
}

export function createLectureCanvas({ workspace, frame, sheet, blocks, title, label, math, onSelect, onLayout, onEdit }) {
  let views = new Map();
  let selected;
  let cell;
  let gesture;

  function fit() {
    if (!workspace.clientWidth) return;
    const style = getComputedStyle(workspace);
    const width = workspace.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const height = workspace.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    // The 960 x 540 area fits whole. A taller slide scrolls.
    const scale = Math.max(.3, Math.min(1, width / 960, height / 540));
    // Handles keep a usable size when the slide is small.
    sheet.style.setProperty('--grip-scale', String(Math.max(1, .8 / scale)));
    sheet.style.transform = `scale(${scale})`;
    frame.style.width = `${sheet.offsetWidth * scale}px`;
    frame.style.height = `${sheet.offsetHeight * scale}px`;
  }
  const observer = new ResizeObserver(fit);
  observer.observe(workspace);
  observer.observe(sheet);

  function extent() {
    const bottom = Math.max(0, ...Array.from(views.values(), view => {
      const rect = view.live;
      return rect ? rect.y + rect.height : 0;
    }));
    blocks.style.minHeight = `${bottom}px`;
  }

  function layoutOf(id) {
    const view = views.get(id);
    if (!view) return null;
    const element = view.element;
    return view.live ?? {
      x: element.offsetLeft, y: element.offsetTop, width: element.offsetWidth, height: element.offsetHeight, layer: 0,
    };
  }

  function paint(view, layout) {
    const element = view.element;
    view.live = layout;
    if (layout && !view.ghost && !view.shape) {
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
      for (const key of ['left', 'top', 'width', 'height', 'z-index']) element.style.removeProperty(key);
      return;
    }
    element.style.left = `${layout.x}px`;
    element.style.top = `${layout.y}px`;
    element.style.width = `${layout.width}px`;
    element.style.height = `${layout.height}px`;
    element.style.zIndex = String(layout.layer);
    if (!view.shape) return;
    if (view.direction) view.shape.setAttribute('data-direction', view.direction);
    paintLectureShape(view.shape, layout.width, layout.height);
    if (!view.ends) return;
    const ends = lectureLineEnds({ x: -2, y: -2, width: layout.width, height: layout.height }, view.direction);
    ends.forEach(({ x, y }, index) => {
      view.ends[index].style.left = `${x}px`;
      view.ends[index].style.top = `${y}px`;
    });
  }

  // A line also stores its direction, which changes when an end crosses the other one.
  const stateOf = (view, id) => view.ends ? { ...layoutOf(id), direction: view.direction } : layoutOf(id);
  function apply(view, { direction, ...layout }) {
    if (direction) view.direction = direction;
    paint(view, layout);
  }
  const commit = (id, { direction, ...layout }, focus) => onLayout(id, layout, focus, direction);

  const point = event => clientToWorld(
    { x: 0, y: 0, w: blocks.offsetWidth, h: Math.max(1, blocks.offsetHeight) },
    blocks.getBoundingClientRect(), event.clientX, event.clientY,
  );
  function moved(original, dx, dy, kind, view) {
    if (kind === 'start' || kind === 'end') {
      const ends = lectureLineEnds(original, original.direction);
      const target = ends[kind === 'start' ? 0 : 1];
      target.x = Math.max(0, target.x + dx);
      target.y = Math.max(0, target.y + dy);
      const next = lectureLineLayout(...ends);
      return next ? { ...next.box, layer: original.layer, direction: next.direction } : { ...view.live, direction: view.direction };
    }
    return kind === 'resize'
      ? { ...original, width: Math.max(40, original.width + dx), height: Math.max(32, original.height + dy) }
      : { ...original, x: Math.max(0, original.x + dx), y: Math.max(0, original.y + dy) };
  }

  function attachGrip(button, view, id, kind) {
    button.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0 || gesture) return;
      const starting = point(event);
      gesture = { pointer: event.pointerId, starting, original: stateOf(view, id), before: view.live, changed: false };
      button.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    button.addEventListener('pointermove', event => {
      if (gesture?.pointer !== event.pointerId) return;
      const current = point(event);
      const delta = snapPoint({ x: current.x - gesture.starting.x, y: current.y - gesture.starting.y }, 4);
      if (delta.x === 0 && delta.y === 0 && !gesture.changed) return;
      gesture.changed = true;
      apply(view, moved(gesture.original, delta.x, delta.y, kind, view));
      extent();
    });
    function finish(event, keep) {
      if (gesture?.pointer !== event.pointerId) return;
      const { original, before, changed } = gesture;
      gesture = null;
      if (keep && changed && JSON.stringify(stateOf(view, id)) !== JSON.stringify(original)) {
        commit(id, stateOf(view, id), false);
      } else if (changed) {
        if (before) apply(view, { ...before, direction: original.direction });
        else paint(view, before);
        extent();
      }
    }
    button.addEventListener('pointerup', event => finish(event, true));
    button.addEventListener('pointercancel', event => finish(event, false));
    button.addEventListener('lostpointercapture', event => finish(event, false));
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
    body.append(contentView(content, label));
    if (content.tag === 'aside') slot.dataset.note = '';
    const view = { slot, element, live: null, ghost: null };
    let grips = [['move', '↔'], ['resize', '↘']];
    if (isLectureShape(content)) {
      element.dataset.free = '';
      view.shape = body.firstElementChild;
      if (isLectureLine(content.attrs['data-shape'])) {
        view.ends = [];
        view.direction = content.attrs['data-direction'] ?? 'right';
        grips = [['move', '↔'], ['start', ''], ['end', '']];
      }
    }
    element.append(body);
    for (const [kind, icon] of grips) {
      const grip = makeElement('button', 'grip', icon);
      grip.type = 'button';
      grip.dataset[kind] = '';
      grip.title = label(kind);
      grip.setAttribute('aria-label', label(kind));
      if (kind === 'start' || kind === 'end') view.ends.push(grip);
      attachGrip(grip, view, id, kind);
      element.append(grip);
    }
    element.addEventListener('click', event => {
      if (event.target.closest('.grip')) return;
      const target = event.target.closest('[data-cell]');
      onSelect(id, target ? JSON.parse(target.dataset.cell) : null);
    });
    element.addEventListener('dblclick', event => {
      if (event.target.closest('.grip')) return;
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
      const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (!Object.hasOwn(directions, event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
      const kind = ['resize', 'start', 'end'].find(name => event.target.hasAttribute(`data-${name}`)) ?? 'move';
      if (event.target !== element && !event.target.closest('.grip')) return;
      event.preventDefault();
      const step = event.shiftKey ? 12 : 1;
      const [x, y] = directions[event.key];
      commit(id, moved(stateOf(view, id), x * step, y * step, kind, view), event.target === element ? 'object' : kind);
    });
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
  }

  return {
    fit,
    layoutOf,
    /** Box of a cropped image in the flow, without the empty space beside it. */
    imageLayout(id) {
      const frame = views.get(id)?.element.querySelector(':scope > .object-content > .crop-frame');
      return frame ? { ...layoutOf(id), width: frame.offsetWidth + 20, height: frame.offsetHeight + 10 } : null;
    },
    select,
    render(slide, id, path, theme) {
      gesture = null;
      paintTheme(sheet, theme);
      title.textContent = slide.title;
      views = new Map(slide.objects.map(object => [object.id, makeView(object)]));
      blocks.replaceChildren(...Array.from(views.values(), view => view.slot));
      for (const object of slide.objects) if (object.layout) paint(views.get(object.id), object.layout);
      for (const image of blocks.querySelectorAll('img[data-crop]')) cropLectureImage(image);
      drawMath();
      select(id, path);
      extent();
      fit();
    },
    focus(id, where = 'object') {
      const target = views.get(id)?.element;
      if (where === 'object') target?.focus({ preventScroll: true });
      else target?.querySelector(`[data-${where}]`)?.focus({ preventScroll: true });
    },
  };
}
