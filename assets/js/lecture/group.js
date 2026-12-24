// Groups of objects of a slide, and operations on several objects as one. No DOM here.
// An object in a group has `group`, a name that is only of its slide. There is no group inside another one: to group takes the objects
// out of the groups where they were. A member always has a layout, and is not in an area of the layout of the slide.
import { marqueeSelect, rectContains, unionBox } from '../editor/view/geometry.js?v=1.1.183';
import { isLecturePlaceholder } from './layouts.js';
import { lectureBounds } from './placement.js';
import { lectureLineEnds, lectureLineLayout } from './shape.js';

const round = value => Math.round(value * 100) / 100 || 0;
/** Smallest side that an object gets when its group is resized. A smaller one keeps its size. */
const SMALLEST = 8;
const rect = ({ x, y, width, height }) => ({ x, y, w: width, h: height });

/** Upright box around several layouts, or null. */
export function lectureUnion(layouts) {
  const box = unionBox(layouts.map(layout => rect(lectureBounds(layout))));
  return box && { x: box.x, y: box.y, width: box.w, height: box.h };
}

export const LECTURE_ALIGNMENTS = Object.freeze(['left', 'center', 'right', 'top', 'middle', 'bottom']);
export const LECTURE_DISTRIBUTIONS = Object.freeze(['distribute-x', 'distribute-y']);

/**
 * How far each object moves to be aligned with the others, or to have the same space between them. `items` are { id, unit, box }:
 * the box is upright (lectureBounds), and objects of one unit, a group, move together. Returns a Map of id to { x, y }, empty when
 * there are not two units to align, or three to distribute.
 */
export function alignLectureBoxes(items, where) {
  const units = new Map();
  for (const { unit, box } of items) {
    const before = units.get(unit)?.box;
    const x = Math.min(box.x, before?.x ?? box.x), y = Math.min(box.y, before?.y ?? box.y);
    units.set(unit, { unit, box: {
      x, y,
      width: Math.max(box.x + box.width, before ? before.x + before.width : -Infinity) - x,
      height: Math.max(box.y + box.height, before ? before.y + before.height : -Infinity) - y,
    } });
  }
  const distribute = LECTURE_DISTRIBUTIONS.includes(where);
  if (units.size < (distribute ? 3 : 2)) return new Map();
  const axis = ['left', 'center', 'right', 'distribute-x'].includes(where) ? 'x' : 'y';
  const size = axis === 'x' ? 'width' : 'height';
  const list = [...units.values()];
  const shifts = new Map();
  if (distribute) {
    // The first and the last stay, and what is between them is spread.
    list.sort((a, b) => a.box[axis] + a.box[size] / 2 - b.box[axis] - b.box[size] / 2);
    const [first, last] = [list[0].box, list.at(-1).box];
    const gap = (last[axis] + last[size] - first[axis] - list.reduce((sum, { box }) => sum + box[size], 0)) / (list.length - 1);
    let at = first[axis];
    for (const [index, { unit, box }] of list.entries()) {
      shifts.set(unit, index && index < list.length - 1 ? at - box[axis] : 0);
      at += box[size] + gap;
    }
  } else {
    const part = { left: 0, top: 0, center: 0.5, middle: 0.5, right: 1, bottom: 1 }[where];
    const start = Math.min(...list.map(({ box }) => box[axis]));
    const end = Math.max(...list.map(({ box }) => box[axis] + box[size]));
    for (const { unit, box } of list) shifts.set(unit, start + (end - start - box[size]) * part - box[axis]);
  }
  return new Map(items.map(({ id, unit }) => [id, { x: 0, y: 0, [axis]: shifts.get(unit) }]));
}

/** Problem of the group of an object in the format, or null. */
export function lectureGroupProblem({ group, layout, area, content, generated }) {
  if (typeof group !== 'string' || group.length > 80 || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(group)) return 'O nome de um grupo segue a regra dos identificadores, como grupo-1.';
  if (!layout) return 'Um objeto agrupado precisa dos cinco atributos de layout.';
  if (area !== undefined || generated || content.tag === 'aside') return 'Uma área do layout, a lista de referências e uma nota não entram em um grupo.';
  return null;
}

/** An empty area, a note and the list of references cannot be in a group. The content of an area can: it leaves the area. */
export const canGroupLecture = object => !!object?.id && !isLecturePlaceholder(object) && !object.generated && object.content.tag !== 'aside';

/** Ids of the objects that are in one of the groups of `ids`, and `ids`, in the order of the slide. The ones that are not objects come first. */
export function withLectureGroups(objects, ids) {
  const groups = new Set(objects.filter(({ id, group }) => group && ids.includes(id)).map(({ group }) => group));
  return [...ids.filter(id => !objects.some(object => object.id === id)), ...objects.filter(({ id, group }) => ids.includes(id) || groups.has(group)).map(({ id }) => id)];
}

/** Name of the group that has exactly these objects, or null. */
export function lectureGroupOf(objects, ids) {
  const group = objects.find(({ id }) => id === ids[0])?.group;
  const members = group ? objects.filter(object => object.group === group) : [];
  return members.length > 0 && members.length === ids.length && members.every(({ id }) => ids.includes(id)) ? group : null;
}

/** A name for a new group of the slide. */
export function freeLectureGroup(objects, taken = []) {
  let number = 1;
  while (taken.includes(`grupo-${number}`) || objects.some(({ group }) => group === `grupo-${number}`)) number++;
  return `grupo-${number}`;
}

/** Puts the objects in a new group. `layoutOf(id)` gives a place to the ones in the flow, where they are. The order in depth does not change. */
export function groupLectureObjects(slide, ids, layoutOf) {
  const group = freeLectureGroup(slide.objects);
  for (const object of slide.objects) {
    if (!ids.includes(object.id)) continue;
    object.layout ??= layoutOf(object.id);
    delete object.area;
    delete object.column;
    object.group = group;
  }
}

/** Undoes the groups of these objects, as a whole. */
export function ungroupLectureObjects(slide, ids) {
  const members = withLectureGroups(slide.objects, ids);
  for (const object of slide.objects) if (members.includes(object.id)) delete object.group;
}

/** A group with only one object left is not a group. */
export function tidyLectureGroups(lesson) {
  for (const { objects } of lesson.slides) {
    const members = new Map();
    for (const { group } of objects) if (group) members.set(group, (members.get(group) ?? 0) + 1);
    for (const object of objects) if (object.group && members.get(object.group) < 2) delete object.group;
  }
}

/**
 * Objects chosen by a rectangle, as in the Canvas: the ones that it touches, and the lines with both ends inside.
 * `items`: [{ id, layout, direction? }], with the direction only in the lines. An object around the whole rectangle is what is behind: it is not chosen.
 */
export function lectureInRectangle(items, area) {
  const scene = { components: [], wires: [] };
  for (const { id, layout, direction } of items) {
    const bbox = rect(lectureBounds(layout));
    if (direction) scene.wires.push({ id, points: lectureLineEnds(layout, direction) });
    else if (!rectContains(bbox, area)) scene.components.push({ id, bbox });
  }
  const keys = new Set(marqueeSelect(scene, area).map(key => key.slice(2)));
  return items.map(({ id }) => id).filter(id => keys.has(id));
}

/**
 * Several objects in the proportion of their box, which goes from `from` to `to`: [{ layout, direction? }], in the same order.
 * The scale is one for both axes, so a rotated object keeps its form. A corner in `handle` moves, and the opposite one stays.
 */
export function scaleLectureLayouts(items, from, to, handle) {
  const least = Math.max(...items.flatMap(({ layout, direction }) => direction ? [Math.min(1, SMALLEST / Math.hypot(layout.width, layout.height))]
    : [layout.width, layout.height].map(size => Math.min(1, SMALLEST / size))));
  const scale = Math.max(to.width / from.width, least);
  const origin = { x: handle.includes('w') ? from.x + from.width : from.x, y: handle.includes('n') ? from.y + from.height : from.y };
  const at = ({ x, y }) => ({ x: round(origin.x + (x - origin.x) * scale), y: round(origin.y + (y - origin.y) * scale) });
  return items.map(({ layout, direction }) => {
    if (direction) {
      const next = lectureLineLayout(...lectureLineEnds(layout, direction).map(at));
      return next ? { layout: { ...layout, ...next.box }, direction: next.direction } : { layout, direction };
    }
    return { layout: { ...layout, ...at(layout), width: round(layout.width * scale), height: round(layout.height * scale) } };
  });
}
