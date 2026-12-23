// Crop of a lesson image. The image stays whole in the file: attributes say which part appears.
//   data-crop="x y width height"   percentages of the image
//   data-crop-shape="box | ellipse | polygon"
//   data-crop-points="x y, x y, x y"   percentages of the cropped area, for a polygon

import { LECTURE_IMAGE_FRAME, placeLectureBox } from './placement.js';

export const LECTURE_CROP_SHAPES = Object.freeze(['box', 'ellipse', 'polygon']);
export const LECTURE_CROP_ATTRIBUTES = Object.freeze(['data-crop', 'data-crop-shape', 'data-crop-points']);
export const LECTURE_CROP_HANDLES = Object.freeze(['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']);
const MINIMUM = 1;
const MAX_POINTS = 60;
const NUMBER = /^\d+(?:\.\d+)?$/;
const round = value => Math.round(value * 100) / 100;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

const numbers = (text, count) => {
  const parts = text.trim().split(/\s+/);
  return parts.length === count && parts.every(part => NUMBER.test(part)) ? parts.map(Number) : null;
};

/** Returns null or { name, message } for the first invalid attribute. */
export function lectureCropProblem(attrs) {
  const [area, shape, points] = LECTURE_CROP_ATTRIBUTES.map(name => attrs[name]);
  if (area === undefined) {
    return shape === undefined && points === undefined ? null : { name: 'data-crop', message: 'O formato do recorte precisa de data-crop.' };
  }
  const box = numbers(area, 4);
  if (!box || box[2] < MINIMUM || box[3] < MINIMUM || box[0] + box[2] > 100.001 || box[1] + box[3] > 100.001) {
    return { name: 'data-crop', message: 'Use "x y largura altura" em porcentagem, dentro da imagem.' };
  }
  if (shape !== undefined && !LECTURE_CROP_SHAPES.includes(shape)) {
    return { name: 'data-crop-shape', message: `Use ${LECTURE_CROP_SHAPES.join(', ')}.` };
  }
  if ((shape === 'polygon') !== (points !== undefined)) {
    return { name: 'data-crop-points', message: 'Os pontos e o formato polygon são usados juntos.' };
  }
  if (points !== undefined) {
    const list = points.split(',').map(pair => numbers(pair, 2));
    if (list.length < 3 || list.length > MAX_POINTS || list.some(pair => !pair || pair[0] > 100 || pair[1] > 100)) {
      return { name: 'data-crop-points', message: `Use de 3 a ${MAX_POINTS} pontos "x y" de 0 a 100, separados por vírgula.` };
    }
  }
  return null;
}

/** Crop for editing, in percentages of the whole image. Polygon points are absolute too. */
export function readLectureCrop(attrs) {
  const [x, y, width, height] = attrs['data-crop'] ? numbers(attrs['data-crop'], 4) : [0, 0, 100, 100];
  const shape = attrs['data-crop-shape'] ?? 'box';
  const points = shape === 'polygon' ? attrs['data-crop-points'].split(',').map(pair => {
    const [px, py] = numbers(pair, 2);
    return { x: x + px * width / 100, y: y + py * height / 100 };
  }) : null;
  return { x, y, width, height, shape, points };
}

const boundsOf = points => {
  const [xs, ys] = [points.map(point => point.x), points.map(point => point.y)];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
};

/** Attributes for a crop. The whole image needs none. Returns null when the area is too small. */
export function lectureCropAttributes(crop) {
  const box = crop.shape === 'polygon' ? boundsOf(crop.points) : crop;
  const x = round(clamp(box.x, 0, 100));
  const y = round(clamp(box.y, 0, 100));
  const width = round(Math.min(box.width, 100 - x));
  const height = round(Math.min(box.height, 100 - y));
  if (!(width >= MINIMUM && height >= MINIMUM)) return null;
  if (crop.shape === 'box' && x === 0 && y === 0 && width === 100 && height === 100) return {};
  const attrs = { 'data-crop': [x, y, width, height].join(' ') };
  if (crop.shape !== 'box') attrs['data-crop-shape'] = crop.shape;
  if (crop.shape === 'polygon') {
    attrs['data-crop-points'] = crop.points.map(point =>
      `${round(clamp((point.x - box.x) / box.width * 100, 0, 100))} ${round(clamp((point.y - box.y) / box.height * 100, 0, 100))}`).join(', ');
  }
  return attrs;
}

export function changeLectureCropShape(crop, shape) {
  if (shape === crop.shape) return crop;
  const box = crop.shape === 'polygon' ? boundsOf(crop.points) : { x: crop.x, y: crop.y, width: crop.width, height: crop.height };
  const { x, y, width, height } = box;
  return { ...box, shape, points: shape === 'polygon'
    ? [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }] : null };
}

/** Moves the area ('move'), one of its sides or corners, or a polygon point (its index). */
export function moveLectureCrop(crop, handle, dx, dy) {
  if (typeof handle === 'number') {
    return { ...crop, points: crop.points.map((point, index) => index === handle
      ? { x: clamp(point.x + dx, 0, 100), y: clamp(point.y + dy, 0, 100) } : point) };
  }
  const box = crop.shape === 'polygon' ? boundsOf(crop.points) : crop;
  if (handle === 'move') {
    const mx = clamp(dx, -box.x, 100 - box.x - box.width);
    const my = clamp(dy, -box.y, 100 - box.y - box.height);
    return { ...crop, x: box.x + mx, y: box.y + my, points: crop.points?.map(point => ({ x: point.x + mx, y: point.y + my })) ?? null };
  }
  let [left, top, right, bottom] = [box.x, box.y, box.x + box.width, box.y + box.height];
  if (handle.includes('w')) left = clamp(left + dx, 0, right - MINIMUM);
  if (handle.includes('e')) right = clamp(right + dx, left + MINIMUM, 100);
  if (handle.includes('n')) top = clamp(top + dy, 0, bottom - MINIMUM);
  if (handle.includes('s')) bottom = clamp(bottom + dy, top + MINIMUM, 100);
  return { ...crop, x: left, y: top, width: right - left, height: bottom - top };
}

/** Adds a point in the middle of the longest side. `size` is the image size in pixels. */
export function addLectureCropPoint(crop, size) {
  if (crop.points.length >= MAX_POINTS) return crop;
  const next = index => crop.points[(index + 1) % crop.points.length];
  const lengths = crop.points.map((point, index) => Math.hypot((next(index).x - point.x) * size.width, (next(index).y - point.y) * size.height));
  const at = lengths.indexOf(Math.max(...lengths));
  const middle = { x: (crop.points[at].x + next(at).x) / 2, y: (crop.points[at].y + next(at).y) / 2 };
  return { ...crop, points: crop.points.toSpliced(at + 1, 0, middle) };
}

export function removeLectureCropPoint(crop, index) {
  return crop.points.length > 3 ? { ...crop, points: crop.points.toSpliced(index, 1) } : crop;
}

const FRAME = LECTURE_IMAGE_FRAME;
/** Layout that keeps the visible part of an image at the same place and scale after a new crop. */
export function lectureRecropLayout(layout, before, after, size) {
  const width = part => part.width / 100 * size.width;
  const height = part => part.height / 100 * size.height;
  const inner = { width: Math.max(1, layout.width - FRAME.width), height: Math.max(1, layout.height - FRAME.height) };
  const scale = Math.min(inner.width / width(before), inner.height / height(before));
  const left = (inner.width - width(before) * scale) / 2 + (after.x - before.x) / 100 * size.width * scale;
  const top = (inner.height - height(before) * scale) / 2 + (after.y - before.y) / 100 * size.height * scale;
  const box = { width: Math.max(24, width(after) * scale + FRAME.width), height: Math.max(14, height(after) * scale + FRAME.height) };
  return placeLectureBox(layout, { x: left + (box.width - layout.width) / 2, y: top + (box.height - layout.height) / 2 }, box.width, box.height);
}

/**
 * Shows only the cropped area of an image, inside a frame with its proportion. Can be called again on the same image.
 * Its source is embedded in the saved file: it must not use anything outside its own body.
 */
export function cropLectureImage(image) {
  const [x, y, width, height] = image.dataset.crop.trim().split(/\s+/).map(Number);
  const shape = image.dataset.cropShape;
  let frame = image.parentElement;
  if (!frame?.classList.contains('crop-frame')) {
    frame = image.ownerDocument.createElement('span');
    frame.className = 'crop-frame';
    image.replaceWith(frame);
    frame.append(image);
  }
  for (const [name, value] of [['width', 10000 / width], ['height', 10000 / height], ['left', -100 * x / width], ['top', -100 * y / height]]) {
    image.style.setProperty(name, `${value}%`);
  }
  if (shape === 'ellipse') frame.style.setProperty('clip-path', 'ellipse(50% 50% at 50% 50%)');
  else if (shape === 'polygon') {
    const points = image.dataset.cropPoints.split(',').map(pair => pair.trim().split(/\s+/).map(value => `${Number(value)}%`).join(' '));
    frame.style.setProperty('clip-path', `polygon(${points.join(', ')})`);
  } else frame.style.removeProperty('clip-path');
  const fit = () => {
    if (!image.naturalWidth) return;
    const pixels = image.naturalWidth * width / 100;
    frame.style.setProperty('--crop-ratio', String(pixels / (image.naturalHeight * height / 100)));
    frame.style.setProperty('--crop-width', `${pixels}px`);
  };
  if (image.complete) fit();
  else image.addEventListener('load', fit, { once: true });
  return frame;
}

/** Copy of an image with the cropped area only. The rest is not in the result, nor the metadata of the photo. */
export async function flattenLectureCrop({ src, attrs }, window = globalThis) {
  const image = new window.Image();
  image.src = src;
  await image.decode();
  const crop = readLectureCrop(attrs);
  const box = attrs['data-crop'].split(' ').map(Number);
  const vector = src.startsWith('data:image/svg+xml');
  const [w, h] = [image.naturalWidth * box[2] / 100, image.naturalHeight * box[3] / 100];
  // A vector image becomes pixels: use enough of them for a large screen.
  const scale = vector ? Math.min(8, Math.max(1, 1920 / Math.max(w, h))) : 1;
  const canvas = window.document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const context = canvas.getContext('2d');
  context.beginPath();
  if (crop.shape === 'ellipse') context.ellipse(canvas.width / 2, canvas.height / 2, canvas.width / 2, canvas.height / 2, 0, 0, 2 * Math.PI);
  else if (crop.shape === 'polygon') {
    for (const point of crop.points) context.lineTo((point.x - box[0]) / box[2] * canvas.width, (point.y - box[1]) / box[3] * canvas.height);
    context.closePath();
  } else context.rect(0, 0, canvas.width, canvas.height);
  context.clip();
  context.drawImage(image, -box[0] / box[2] * canvas.width, -box[1] / box[3] * canvas.height, canvas.width * 100 / box[2], canvas.height * 100 / box[3]);
  // Only a rectangle of an opaque photo can stay as JPEG.
  const type = crop.shape === 'box' && src.startsWith('data:image/jpeg') ? 'image/jpeg' : 'image/png';
  const result = canvas.toDataURL(type, .92);
  if (!result.startsWith(`data:${type};base64,`)) throw new Error('Imagem grande demais para este navegador.');
  return { src: result, vector };
}
