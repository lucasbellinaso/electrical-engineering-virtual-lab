// Placement of an object on the slide: rotation, resize with a fixed opposite side and alignment guides.
// A layout is { x, y, width, height, layer, rotation? }. The box is given before the rotation, which is
// clockwise, in degrees, around its center. No DOM here.
import { snap } from '../editor/view/geometry.js?v=1.1.183';

export const LECTURE_RESIZE_HANDLES = Object.freeze(['se', 'nw', 'n', 'ne', 'e', 's', 'sw', 'w']);
/** Border and padding of an object around its image, in slide units. */
export const LECTURE_IMAGE_FRAME = Object.freeze({ width: 20, height: 10 });
const MINIMUM = Object.freeze({ width: 40, height: 32 });
const round = value => Math.round(value * 100) / 100 || 0;

export function rotateLecturePoint({ x, y }, degrees) {
  // Exact at right angles, so a box turned by 90 degrees has no rounding tails.
  const [sin, cos] = degrees % 90 === 0
    ? [[0, 1], [1, 0], [0, -1], [-1, 0]][((degrees / 90) % 4 + 4) % 4]
    : [Math.sin(degrees * Math.PI / 180), Math.cos(degrees * Math.PI / 180)];
  return { x: x * cos - y * sin, y: x * sin + y * cos };
}

export const lectureCenter = ({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 });

/** The same layout with another rotation, from 0 to 360. No rotation is written as no field. */
export function turnLectureLayout({ rotation, ...layout }, degrees) {
  const value = round((degrees % 360 + 360) % 360) % 360;
  return value ? { ...layout, rotation: value } : layout;
}

/** Upright box around a layout, after its rotation. */
export function lectureBounds(layout) {
  const center = lectureCenter(layout);
  const a = rotateLecturePoint({ x: layout.width / 2, y: layout.height / 2 }, layout.rotation ?? 0);
  const b = rotateLecturePoint({ x: layout.width / 2, y: -layout.height / 2 }, layout.rotation ?? 0);
  const [w, h] = [Math.max(Math.abs(a.x), Math.abs(b.x)), Math.max(Math.abs(a.y), Math.abs(b.y))];
  return { x: center.x - w, y: center.y - h, width: 2 * w, height: 2 * h };
}

/** Moves a box of another size to where `offset`, from the center of `layout` before its rotation, is on the slide. */
export function placeLectureBox(layout, offset, width, height) {
  const center = lectureCenter(layout);
  const shift = rotateLecturePoint(offset, layout.rotation ?? 0);
  return { ...layout, x: round(center.x + shift.x - width / 2), y: round(center.y + shift.y - height / 2), width: round(width), height: round(height) };
}

/**
 * Resizes by a side or corner. The opposite side stays where it is on the slide, also in a rotated object.
 * dx and dy are slide units. `keep` preserves the proportion of the box without `frame`, in a corner.
 * `single` is for the keyboard: a change in one direction leads the other.
 */
export function resizeLectureLayout(layout, handle, dx, dy, { keep = false, frame = { width: 0, height: 0 }, grid = 1, single = false } = {}) {
  const sx = handle.includes('e') ? 1 : handle.includes('w') ? -1 : 0;
  const sy = handle.includes('s') ? 1 : handle.includes('n') ? -1 : 0;
  const local = rotateLecturePoint({ x: dx, y: dy }, -(layout.rotation ?? 0));
  const [gx, gy] = [sx * snap(local.x, grid), sy * snap(local.y, grid)];
  const [low, lower] = [Math.min(MINIMUM.width, layout.width), Math.min(MINIMUM.height, layout.height)];
  let width = Math.max(low, layout.width + gx);
  let height = Math.max(lower, layout.height + gy);
  if (keep && sx && sy) {
    const [w, h] = [Math.max(1, layout.width - frame.width), Math.max(1, layout.height - frame.height)];
    const wanted = single ? 1 + (gx ? gx / w : gy / h) : 1 + (gx * w + gy * h) / (w * w + h * h);
    const scale = Math.max(wanted, (low - frame.width) / w, (lower - frame.height) / h);
    width = layout.width + w * (scale - 1);
    height = layout.height + h * (scale - 1);
  }
  return placeLectureBox(layout, { x: sx * (width - layout.width) / 2, y: sy * (height - layout.height) / 2 }, width, height);
}

const lines = (start, size) => [start, start + size / 2, start + size];
/** Sides and centers of the boxes, as positions of guides. */
export const lectureGuides = boxes => ({
  x: boxes.flatMap(({ x, width }) => lines(x, width)), y: boxes.flatMap(({ y, height }) => lines(y, height)),
});

/** Nearest guide for a side or the center of a box: { shift, at } in each axis, or null. */
export function alignLectureBox(box, guides, tolerance) {
  const nearest = (own, targets) => {
    let best = null;
    for (const at of targets) for (const from of own) {
      const shift = at - from;
      if (Math.abs(shift) <= tolerance && (!best || Math.abs(shift) < Math.abs(best.shift) - 1e-6)) best = { shift, at };
    }
    return best;
  };
  return { x: nearest(lines(box.x, box.width), guides.x), y: nearest(lines(box.y, box.height), guides.y) };
}
