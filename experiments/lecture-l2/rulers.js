import {
  clearLectureGuides, freeLectureGuide, LECTURE_SLIDE_SIZE, lectureGuidesOf, lectureRulerMarks, placeLectureGuide, removeLectureGuide,
} from '../../assets/js/lecture/guides.js';
import { makeElement } from './canvas.js';

const SVG = 'http://www.w3.org/2000/svg';
const THICKNESS = 20;
/** How far from the slide, in pixels, a guide is still kept at its edge instead of being removed. */
const REACH = 8;
const NEAR = 4;
const AXES = ['x', 'y'];

/**
 * Rulers beside the slide and guides over it. Both count from the top left corner of the slide, in its units (960 x 540).
 * The ruler above gives the horizontal guides and the one on the left the vertical guides. Each guide has a mark in the ruler of
 * its position, which stays within reach when an object covers the guide.
 * `guides()` are the ones of the lesson; every change goes through `edit`, one step of the history for each gesture or key.
 */
export function createRulers({ stage, workspace, sheet, rulers, label, guides, edit, bounds, onReveal }) {
  const parts = Object.fromEntries(AXES.map(axis => {
    const drawing = document.createElementNS(SVG, 'svg');
    drawing.setAttribute('class', 'ruler-scale');
    const [range, pointer, marks] = ['ruler-range', 'ruler-pointer', 'ruler-marks'].map(name => makeElement('div', name));
    rulers[axis].append(range, drawing, marks, pointer);
    return [axis, { drawing, range, pointer, marks, drawn: '' }];
  }));
  const tip = makeElement('div', 'guide-tip');
  tip.hidden = true;
  document.body.append(tip);
  let [showRulers, showGuides] = [true, true];
  let views = [];
  let drag = null;
  let waiting = 0;
  let last = null;

  const size = axis => axis === 'x' ? sheet.offsetWidth : sheet.offsetHeight;
  function scaleOf() {
    const box = sheet.getBoundingClientRect();
    return { x: box.x, y: box.y, scale: box.width / LECTURE_SLIDE_SIZE.x || 1 };
  }
  const say = (element, axis, at) => {
    element.setAttribute('aria-label', label(axis === 'x' ? 'guide-vertical' : 'guide-horizontal'));
    element.setAttribute('aria-valuenow', String(Math.round(at)));
    element.setAttribute('aria-valuetext', String(at));
  };

  function draw(axis, length, scale) {
    const part = parts[axis];
    const key = `${length} ${scale.toFixed(4)}`;
    if (part.drawn === key) return;
    part.drawn = key;
    const point = (along, across) => axis === 'x' ? `${along} ${across}` : `${across} ${along}`;
    const path = document.createElementNS(SVG, 'path');
    const marks = lectureRulerMarks(length, scale);
    path.setAttribute('d', marks.map(({ at, size: long }) => {
      const along = Math.round(at * scale) + .5;
      return `M${point(along, THICKNESS - [4, 7, 10][long])}L${point(along, THICKNESS)}`;
    }).join(''));
    const texts = marks.filter(({ text }) => text).map(({ at, text }) => {
      const element = document.createElementNS(SVG, 'text');
      const along = Math.round(at * scale) + 3;
      if (axis === 'x') { element.setAttribute('x', String(along)); element.setAttribute('y', '10'); }
      else element.setAttribute('transform', `translate(10 ${along}) rotate(-90)`);
      element.setAttribute('text-anchor', axis === 'x' ? 'start' : 'end');
      element.textContent = text;
      return element;
    });
    part.drawing.setAttribute('width', String(axis === 'x' ? length * scale + 1 : THICKNESS));
    part.drawing.setAttribute('height', String(axis === 'x' ? THICKNESS : length * scale + 1));
    part.drawing.replaceChildren(path, ...texts);
  }

  /** Everything follows the slide on the screen, whatever moved it: the size of the window, a scroll, another slide or the notes. */
  function place() {
    waiting = 0;
    const origin = scaleOf();
    for (const view of views) {
      view.band.style[view.axis === 'x' ? 'left' : 'top'] = `${view.at}px`;
      view.line.style[view.axis === 'x' ? 'left' : 'top'] = `${view.at}px`;
    }
    if (!showRulers) return;
    const box = bounds();
    for (const axis of AXES) {
      const { drawing, range, marks } = parts[axis];
      const own = rulers[axis].getBoundingClientRect();
      const start = origin[axis] - own[axis];
      const translate = value => axis === 'x' ? `${value}px 0` : `0 ${value}px`;
      draw(axis, size(axis), origin.scale);
      drawing.style.translate = translate(Math.round(start));
      range.hidden = !box;
      if (box) {
        range.style.translate = translate(start + box[axis] * origin.scale);
        range.style[axis === 'x' ? 'width' : 'height'] = `${box[axis === 'x' ? 'width' : 'height'] * origin.scale}px`;
      }
      marks.style.translate = translate(start);
      for (const view of views) if (view.axis === axis) view.mark.style.translate = translate(view.at * origin.scale);
    }
    point();
  }
  function update() { waiting ||= requestAnimationFrame(place); }

  function point(event = last) {
    last = event;
    const { scale, ...origin } = scaleOf();
    for (const axis of AXES) {
      const { pointer } = parts[axis];
      const at = event && Math.round((event[axis] - origin[axis]) / scale);
      pointer.hidden = !event || at < 0 || at > size(axis);
      if (pointer.hidden) continue;
      const own = rulers[axis].getBoundingClientRect();
      pointer.style.translate = axis === 'x' ? `${event.x - own.x}px 0` : `0 ${event.y - own.y}px`;
      pointer.dataset.at = String(at);
    }
  }
  stage.addEventListener('pointermove', event => { if (showRulers && event.pointerType !== 'touch') point({ x: event.clientX, y: event.clientY }); });
  stage.addEventListener('pointerleave', () => point(null));
  workspace.addEventListener('scroll', update);
  new ResizeObserver(update).observe(stage);

  function makeView(axis, at) {
    const band = makeElement('div', 'slide-guide');
    const line = makeElement('div', 'slide-guide-line');
    const mark = makeElement('div', 'ruler-guide');
    for (const element of [band, line, mark]) element.dataset.guide = axis;
    band.tabIndex = 0;
    band.setAttribute('role', 'separator');
    band.setAttribute('aria-orientation', axis === 'x' ? 'vertical' : 'horizontal');
    band.setAttribute('aria-valuemin', '0');
    band.setAttribute('aria-valuemax', String(LECTURE_SLIDE_SIZE[axis]));
    say(band, axis, at);
    const view = { axis, at, band, line, mark };
    for (const element of [band, mark]) element.addEventListener('pointerdown', event => press(event, element, axis, view));
    band.addEventListener('keydown', event => onKey(event, view));
    sheet.append(band, line);
    parts[axis].marks.append(mark);
    return view;
  }
  function removeView({ band, line, mark }) { for (const element of [band, line, mark]) element.remove(); }

  function render() {
    if (drag) finish(false);
    const wanted = showGuides ? guides() : { x: [], y: [] };
    const key = list => list.map(({ axis, at }) => `${axis}${at}`).join();
    const next = AXES.flatMap(axis => wanted[axis].map(at => ({ axis, at })));
    if (key(next) !== key(views)) {
      views.forEach(removeView);
      views = next.map(({ axis, at }) => makeView(axis, at));
    } else for (const { band, axis, at } of views) say(band, axis, at);
    update();
  }
  const focus = (axis, at) => views.find(view => view.axis === axis && view.at === at)?.band.focus({ preventScroll: true });

  /** The guide that is dragged follows the pointer. Over a ruler or away from the slide it would be removed. */
  function press(event, target, axis, view = null) {
    if (!event.isPrimary || event.button !== 0 || drag) return;
    event.preventDefault();
    event.stopPropagation();
    target.setPointerCapture(event.pointerId);
    drag = { pointer: event.pointerId, target, axis, view, from: view?.at ?? null, at: view?.at ?? null, clientX: event.clientX, clientY: event.clientY, moved: false };
    view?.band.focus({ preventScroll: true });
  }
  function follow(event) {
    if (drag?.pointer !== event.pointerId) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.clientX, event.clientY - drag.clientY) < 3) return;
    drag.moved = true;
    const { axis } = drag;
    const { scale, ...origin } = scaleOf();
    const client = axis === 'x' ? event.clientX : event.clientY;
    const area = workspace.getBoundingClientRect();
    const place = (client - origin[axis]) / scale;
    const [start, end] = axis === 'x' ? [area.left, area.right] : [area.top, area.bottom];
    const away = client < start || client > end || place < -REACH / scale || place > LECTURE_SLIDE_SIZE[axis] + REACH / scale;
    const middle = LECTURE_SLIDE_SIZE[axis] / 2;
    drag.at = away ? null : !event.altKey && Math.abs(place - middle) <= NEAR / scale ? middle : Math.max(0, Math.min(LECTURE_SLIDE_SIZE[axis], Math.round(place)));
    if (!drag.view && drag.at !== null) views.push(drag.view = makeView(axis, drag.at));
    if (drag.view) {
      drag.view.at = drag.at ?? Math.round(place);
      for (const part of ['band', 'line', 'mark']) drag.view[part].toggleAttribute('data-away', away);
    }
    tip.hidden = !drag.view;
    tip.textContent = away ? label('guide-release') : String(drag.at);
    const [width, height] = [tip.offsetWidth, tip.offsetHeight];
    tip.style.left = `${Math.min(innerWidth - width - 4, event.clientX + 12)}px`;
    tip.style.top = `${Math.min(innerHeight - height - 4, event.clientY + 14)}px`;
    stage.dataset.guideDrag = axis;
    update();
  }
  function finish(keep) {
    const { target, pointer, axis, from, at, moved, view } = drag;
    drag = null;
    tip.hidden = true;
    delete stage.dataset.guideDrag;
    if (target.hasPointerCapture(pointer)) target.releasePointerCapture(pointer);
    if (!moved || !view) return;
    // What was drawn during the gesture is made again from the lesson.
    views.forEach(removeView);
    views = [];
    if (keep && at !== from) {
      edit(draft => { if (at === null) removeLectureGuide(draft, axis, from); else placeLectureGuide(draft, axis, at, from); });
    }
    if (keep && at !== null) reveal();
    render();
    if (keep && at !== null) focus(axis, at);
    else if (keep) workspace.focus({ preventScroll: true });
    else focus(axis, from);
  }
  window.addEventListener('pointermove', follow);
  for (const [name, keep] of [['pointerup', true], ['pointercancel', false], ['lostpointercapture', false]]) {
    window.addEventListener(name, event => { if (drag?.pointer === event.pointerId) finish(keep); });
  }
  window.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !drag) return;
    event.preventDefault();
    event.stopPropagation();
    finish(false);
  }, { capture: true });
  // The guides of a ruler are parallel to it.
  for (const [axis, other] of [['x', 'y'], ['y', 'x']]) rulers[axis].addEventListener('pointerdown', event => press(event, rulers[axis], other));

  function reveal() { if (!showGuides) onReveal(); }
  function remove(axis, at) {
    edit(draft => removeLectureGuide(draft, axis, at));
    workspace.focus({ preventScroll: true });
  }
  function onKey(event, { axis, at }) {
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      event.stopPropagation();
      remove(axis, at);
      return;
    }
    const way = { ArrowLeft: ['x', -1], ArrowRight: ['x', 1], ArrowUp: ['y', -1], ArrowDown: ['y', 1] }[event.key];
    if (!way || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    if (way[0] !== axis) return;
    const taken = guides()[axis];
    let next = at + way[1] * (event.shiftKey ? 12 : 1);
    // It passes another guide instead of becoming the same one.
    while (taken.includes(next)) next += way[1];
    if (next < 0 || next > LECTURE_SLIDE_SIZE[axis]) return;
    edit(draft => placeLectureGuide(draft, axis, next, at));
    focus(axis, next);
  }

  return {
    render,
    update,
    remove,
    /** Shows or hides them in this browser. The guides stay in the lesson. */
    show({ rulers: withRulers = showRulers, guides: withGuides = showGuides }) {
      [showRulers, showGuides] = [withRulers, withGuides];
      stage.toggleAttribute('data-rulers', showRulers);
      render();
    },
    add(axis) {
      reveal();
      let at;
      if (edit(draft => { at = freeLectureGuide(draft, axis); placeLectureGuide(draft, axis, at); })) focus(axis, at);
    },
    clear() { edit(clearLectureGuides); },
    /** Guide of an element under the menu: { axis, at }, or null. */
    guideAt(element) {
      const view = views.find(({ band, mark }) => band === element || mark === element);
      return view ? { axis: view.axis, at: view.at } : null;
    },
    get any() { const own = lectureGuidesOf({ guides: guides() }); return own.x.length + own.y.length > 0; },
  };
}
