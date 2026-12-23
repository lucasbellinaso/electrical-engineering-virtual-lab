import {
  addLectureCropPoint, changeLectureCropShape, LECTURE_CROP_HANDLES, lectureCropAttributes, moveLectureCrop, readLectureCrop,
  removeLectureCropPoint,
} from '../../assets/js/lecture/crop.js';
import { makeElement } from './canvas.js';

const get = id => document.getElementById(id);

/** Crop window: the whole image, with handles for the area or for the polygon points. */
export function createCropDialog({ label }) {
  const dialog = get('crop-dialog');
  const stage = get('crop-stage');
  const [base, visible] = [get('crop-base'), get('crop-visible')];
  const fields = Object.fromEntries(['x', 'y', 'width', 'height'].map(name => [name, get(`crop-${name}`)]));
  let crop;
  let done;
  let gesture = null;

  const at = (element, x, y) => {
    element.style.setProperty('left', `${x}%`);
    element.style.setProperty('top', `${y}%`);
  };
  const areaOf = () => {
    if (crop.shape !== 'polygon') return crop;
    const [xs, ys] = [crop.points.map(point => point.x), crop.points.map(point => point.y)];
    return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
  };

  function handles() {
    const names = crop.shape === 'polygon' ? crop.points.map((_, index) => index) : LECTURE_CROP_HANDLES;
    const current = [...stage.querySelectorAll('[data-handle]:not([data-handle="move"])')];
    if (current.length === names.length && current.every((element, index) => element.dataset.handle === String(names[index]))) return;
    for (const element of current) element.remove();
    for (const name of names) {
      const button = makeElement('button', 'crop-handle');
      button.type = 'button';
      button.dataset.handle = String(name);
      const text = typeof name === 'number' ? `${label('crop-point')} ${name + 1}` : label(`crop-${name}`);
      button.setAttribute('aria-label', text);
      button.title = text;
      stage.append(button);
    }
  }

  function paint() {
    const area = areaOf();
    const { x, y, width, height } = area;
    handles();
    visible.style.setProperty('clip-path', crop.shape === 'polygon'
      ? `polygon(${crop.points.map(point => `${point.x}% ${point.y}%`).join(', ')})`
      : crop.shape === 'ellipse' ? `ellipse(${width / 2}% ${height / 2}% at ${x + width / 2}% ${y + height / 2}%)`
        : `inset(${y}% ${100 - x - width}% ${100 - y - height}% ${x}%)`);
    const move = stage.querySelector('[data-handle="move"]');
    at(move, x, y);
    move.style.setProperty('width', `${width}%`);
    move.style.setProperty('height', `${height}%`);
    for (const button of stage.querySelectorAll('.crop-handle')) {
      const name = button.dataset.handle;
      if (crop.shape === 'polygon') at(button, crop.points[name].x, crop.points[name].y);
      else at(button, x + width * (name.includes('w') ? 0 : name.includes('e') ? 1 : .5), y + height * (name.includes('n') ? 0 : name.includes('s') ? 1 : .5));
    }
    get('crop-shape').value = crop.shape;
    get('crop-numbers').hidden = crop.shape === 'polygon';
    get('crop-points').hidden = crop.shape !== 'polygon';
    for (const [name, input] of Object.entries(fields)) input.value = String(Math.round(area[name] * 100) / 100);
    get('crop-apply').disabled = !lectureCropAttributes(crop);
  }

  const handleOf = target => {
    const name = target.closest?.('[data-handle]')?.dataset.handle;
    return name === undefined ? null : /^\d+$/.test(name) ? Number(name) : name;
  };
  stage.addEventListener('pointerdown', event => {
    const handle = handleOf(event.target);
    if (handle === null || !event.isPrimary || event.button !== 0) return;
    gesture = { pointer: event.pointerId, handle, from: crop, x: event.clientX, y: event.clientY };
    stage.setPointerCapture(event.pointerId);
    event.target.closest('[data-handle]').focus();
    event.preventDefault();
  });
  stage.addEventListener('pointermove', event => {
    if (gesture?.pointer !== event.pointerId) return;
    const box = base.getBoundingClientRect();
    crop = moveLectureCrop(gesture.from, gesture.handle, (event.clientX - gesture.x) / box.width * 100, (event.clientY - gesture.y) / box.height * 100);
    paint();
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) stage.addEventListener(type, event => {
    if (gesture?.pointer !== event.pointerId) return;
    if (type === 'pointercancel') { crop = gesture.from; paint(); }
    gesture = null;
  });
  stage.addEventListener('keydown', event => {
    const handle = handleOf(event.target);
    if (handle === null || event.altKey || event.ctrlKey || event.metaKey) return;
    const step = event.shiftKey ? 5 : .5;
    const direction = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    if (direction) crop = moveLectureCrop(crop, handle, ...direction);
    else if ((event.key === 'Delete' || event.key === 'Backspace') && typeof handle === 'number') crop = removeLectureCropPoint(crop, handle);
    else return;
    event.preventDefault();
    paint();
    stage.querySelector(`[data-handle="${typeof handle === 'number' ? Math.min(handle, crop.points.length - 1) : handle}"]`)?.focus();
  });

  get('crop-shape').addEventListener('change', event => { crop = changeLectureCropShape(crop, event.target.value); paint(); });
  get('crop-add-point').addEventListener('click', () => {
    crop = addLectureCropPoint(crop, { width: base.naturalWidth, height: base.naturalHeight });
    paint();
  });
  get('crop-reset').addEventListener('click', () => { crop = readLectureCrop({}); paint(); });
  for (const [name, input] of Object.entries(fields)) input.addEventListener('change', () => {
    const value = input.valueAsNumber;
    if (Number.isFinite(value)) {
      const delta = value - crop[name];
      crop = name === 'x' ? moveLectureCrop(crop, 'move', delta, 0) : name === 'y' ? moveLectureCrop(crop, 'move', 0, delta)
        : name === 'width' ? moveLectureCrop(crop, 'e', delta, 0) : moveLectureCrop(crop, 's', 0, delta);
    }
    paint();
  });
  get('crop-apply').addEventListener('click', () => {
    const attrs = lectureCropAttributes(crop);
    if (!attrs) return;
    const finish = done;
    const size = { width: base.naturalWidth, height: base.naturalHeight };
    dialog.close();
    finish(attrs, size);
  });
  get('crop-cancel').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    gesture = null;
    for (const image of [base, visible]) image.removeAttribute('src');
  });

  return {
    open(attrs, finish) {
      crop = readLectureCrop(attrs);
      done = finish;
      for (const image of [base, visible]) image.src = attrs.src;
      for (const button of stage.querySelectorAll('.crop-handle')) button.remove();
      stage.querySelector('[data-handle="move"]').setAttribute('aria-label', label('crop-move'));
      paint();
      dialog.showModal();
      get('crop-shape').focus();
    },
  };
}
