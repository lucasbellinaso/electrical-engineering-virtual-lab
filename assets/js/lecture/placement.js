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
 * `square` makes the width equal to the height, led by the side that moves. `single` is for the keyboard: a change in one direction leads the other.
 */
export function resizeLectureLayout(layout, handle, dx, dy, { keep = false, square = false, frame = { width: 0, height: 0 }, grid = 1, single = false } = {}) {
  const sx = handle.includes('e') ? 1 : handle.includes('w') ? -1 : 0;
  const sy = handle.includes('s') ? 1 : handle.includes('n') ? -1 : 0;
  const local = rotateLecturePoint({ x: dx, y: dy }, -(layout.rotation ?? 0));
  // Without a grid, the pointer or a guide says exactly where the side goes.
  const step = value => grid ? snap(value, grid) : value;
  const [gx, gy] = [sx * step(local.x), sy * step(local.y)];
  const [low, lower] = [Math.min(MINIMUM.width, layout.width), Math.min(MINIMUM.height, layout.height)];
  let width = Math.max(low, layout.width + gx);
  let height = Math.max(lower, layout.height + gy);
  if (square) {
    const side = !sy || (single && gx) ? width : !sx || single ? height : Math.max(width, height);
    width = height = Math.max(low, lower, step(side));
  } else if (keep && sx && sy) {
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

/** Nearest guide for one of the positions `own`: { shift, at }, or null. */
function nearest(own, targets, tolerance) {
  let best = null;
  for (const at of targets) for (const from of own) {
    const shift = at - from;
    if (Math.abs(shift) <= tolerance && (!best || Math.abs(shift) < Math.abs(best.shift) - 1e-6)) best = { shift, at };
  }
  return best;
}

/** The place of the multiple of `grid` that is nearest to `value`, counted from `origin`. */
export const lectureGridPlace = (value, grid, origin = 0) => origin + snap(value - origin, grid);

/**
 * End of a line at one of the eight directions of 45 degrees from the other end, near `target`. It stops at a guide that it crosses near the
 * pointer, at a multiple of `grid` or at the top and left limits: { end, x, y }, with the guide of each axis or null.
 */
export function lockLectureEnd(from, target, { guides = { x: [], y: [] }, tolerance = 0, grid = 1, origin = null, limit = { x: -Infinity, y: -Infinity } } = {}) {
  const [dx, dy] = [target.x - from.x, target.y - from.y];
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
  const way = { x: Math.round(Math.cos(angle * Math.PI / 4)), y: Math.round(Math.sin(angle * Math.PI / 4)) };
  const free = (dx * way.x + dy * way.y) / (way.x ** 2 + way.y ** 2);
  const lead = way.x ? 'x' : 'y';
  let length = origin ? Math.abs(lectureGridPlace(from[lead] + way[lead] * free, grid, origin[lead]) - from[lead]) : snap(free, grid);
  const found = { x: null, y: null };
  let best = null;
  for (const axis of ['x', 'y']) {
    const near = way[axis] && nearest([from[axis] + way[axis] * free], guides[axis], tolerance);
    if (near && way[axis] * (near.at - from[axis]) > 0 && (!best || Math.abs(near.shift) < Math.abs(best.shift))) best = { ...near, axis };
  }
  if (best) { length = Math.abs(best.at - from[best.axis]); found[best.axis] = best; }
  for (const axis of ['x', 'y']) if (way[axis] < 0) length = Math.min(length, Math.max(0, from[axis] - limit[axis]));
  return { end: { x: round(from.x + way.x * length), y: round(from.y + way.y * length) }, ...found };
}

/** Nearest guide for a side or the center of a box: { shift, at } in each axis, or null. */
export const alignLectureBox = (box, guides, tolerance) => ({
  x: nearest(lines(box.x, box.width), guides.x, tolerance), y: nearest(lines(box.y, box.height), guides.y, tolerance),
});

/**
 * resizeLectureLayout with the side that moves on the nearest guide: { layout, x, y }, with the guide of each axis or null.
 * The sides of an object turned by another angle than 90 degrees are not parallel to the guides, and do not follow them.
 * With `origin`, the grid is of the slide, from that point, and not of the change in size.
 * With the proportion kept or a square, only one of the two sides can be on a guide: the nearest one.
 */
export function alignLectureResize(layout, handle, dx, dy, guides, tolerance, { grid = 1, origin = null, ...options } = {}) {
  const { rotation = 0 } = layout;
  if (rotation % 90) return { layout: resizeLectureLayout(layout, handle, dx, dy, { ...options, grid }), x: null, y: null };
  const way = rotateLecturePoint({ x: handle.includes('e') - handle.includes('w'), y: handle.includes('s') - handle.includes('n') }, rotation);
  const sideOf = (box, axis) => way[axis] > 0 ? box[axis] + box[axis === 'x' ? 'width' : 'height'] : box[axis];
  const [before, free] = [layout, resizeLectureLayout(layout, handle, dx, dy, { ...options, grid: 0 })].map(lectureBounds);
  const found = { x: null, y: null };
  for (const axis of ['x', 'y']) if (way[axis]) found[axis] = nearest([sideOf(free, axis)], guides[axis], tolerance);
  const single = !!(options.keep || options.square) && handle.length === 2;
  if (single && found.x && found.y) found[Math.abs(found.x.shift) <= Math.abs(found.y.shift) ? 'y' : 'x'] = null;
  const step = (value, axis) => found[axis] ? found[axis].at - sideOf(before, axis) : !grid ? value
    : origin && way[axis] ? lectureGridPlace(sideOf(before, axis) + value, grid, origin[axis]) - sideOf(before, axis) : snap(value, grid);
  let next;
  if (single && (found.x || found.y)) {
    next = resizeLectureLayout(layout, handle, found.x ? step(dx, 'x') : 0, found.y ? step(dy, 'y') : 0, { ...options, grid: 0, single: true });
  } else next = single ? resizeLectureLayout(layout, handle, dx, dy, { ...options, grid }) : resizeLectureLayout(layout, handle, step(dx, 'x'), step(dy, 'y'), { ...options, grid: 0 });
  // The smallest size can keep a side from the guide.
  const reached = lectureBounds(next);
  for (const axis of ['x', 'y']) if (found[axis] && Math.abs(sideOf(reached, axis) - found[axis].at) > .02) found[axis] = null;
  return { layout: next, ...found };
}
