// Operations with the layouts of the catalog on the slides of a lesson. No DOM here.
// A slide with a layout has `layout` (the id in the catalog) and, for the title, `titleLayout`. An object in an area has `area`.
import { LECTURE_VERSION } from './document.js';
import { nextLectureId } from './editor-state.js';
import {
  isLecturePlaceholder, LECTURE_AREA_ROLES, LECTURE_LAYOUT_ORIGIN, LECTURE_LAYOUTS, LECTURE_TITLE_BOX, lectureLayoutBox,
} from './layouts.js';
import { isLectureOnSlide } from './reading.js';
import { isLectureShape } from './shape.js';
import { isPlainTextBox, lectureTextBox } from './text.js';

const GAP = 10;
const MIN_HEIGHT = 8;
const SLIDE_CENTER = 480;
const round = value => Math.round(value * 100) / 100 || 0;
/** Text box with one empty block, of the type of the area. */
export const emptyLectureArea = role => lectureTextBox([{ tag: LECTURE_AREA_ROLES[role].tag, attrs: {}, children: [] }]);
/** A text box with blocks of one type only. */
const isOnly = (content, tag) => isPlainTextBox(content) && content.children.every(block => block.tag === tag);

function addArea(lesson, slide, { role, box }) {
  const object = { id: nextLectureId(lesson, LECTURE_AREA_ROLES[role].prefix), content: emptyLectureArea(role), area: role, layout: lectureLayoutBox(box) };
  slide.objects.push(object);
  return object;
}

/** Adds a slide with the empty areas of a layout, at `index` or at the end. Returns its id. */
export function addLectureSlide(lesson, layoutId, index = lesson.slides.length) {
  const layout = LECTURE_LAYOUTS[layoutId];
  const slide = { id: nextLectureId(lesson, 'slide'), title: '', objects: [], layout: layoutId };
  if (layout.title) slide.titleLayout = lectureLayoutBox(layout.title);
  lesson.slides.splice(index, 0, slide);
  for (const area of layout.areas) addArea(lesson, slide, area);
  return slide.id;
}

/** A new lesson starts with a cover. */
export function newLecture(lang, title) {
  const lesson = { version: LECTURE_VERSION, lang, title, slides: [] };
  addLectureSlide(lesson, 'cover');
  return lesson;
}

/**
 * Slides made before the layouts have the title in the flow, and their objects start below it, at `originY` in the slide.
 * With a layout they start at a fixed place. The objects move the difference, so nothing changes on the slide.
 */
function leaveFlow(slide, layoutId, originY) {
  if (slide.layout) return 0;
  slide.layout = layoutId;
  const shift = round(originY - LECTURE_LAYOUT_ORIGIN.y);
  for (const { layout } of slide.objects) if (layout) layout.y = round(layout.y + shift);
  return shift;
}

/** Moves or resizes the title. `layout` is measured from the present origin of the objects. */
export function placeLectureTitle(slide, layout, originY = LECTURE_LAYOUT_ORIGIN.y) {
  const shift = leaveFlow(slide, 'title-only', originY);
  slide.titleLayout = { ...layout, y: round(layout.y + shift) };
}

/** Text of the title. In a slide without a title it appears at the place that the layout gives. */
export function setLectureTitle(slide, value) {
  slide.title = value.trim() ? value : slide.layout ? '' : slide.title;
  if (slide.title && slide.layout && !slide.titleLayout) {
    slide.titleLayout = lectureLayoutBox(LECTURE_LAYOUTS[slide.layout].title ?? LECTURE_TITLE_BOX);
  }
}

export function removeLectureTitle(slide, originY = LECTURE_LAYOUT_ORIGIN.y) {
  leaveFlow(slide, 'blank', originY);
  slide.title = '';
  delete slide.titleLayout;
  delete slide.titleAttrs;
}

/** Place that the layout of the slide gives to an object in an area, or null. */
export function lectureAreaLayout(slide, id) {
  const object = slide.objects.find(item => item.id === id);
  if (!object?.area || !slide.layout) return null;
  const peers = slide.objects.filter(({ area }) => area === object.area);
  const areas = LECTURE_LAYOUTS[slide.layout].areas.filter(({ role }) => role === object.area);
  // Contents that share an area have no place of their own.
  return peers.length > areas.length ? null : lectureLayoutBox(areas[peers.indexOf(object)].box, object.layout?.layer);
}

/** Role of an object in a change of layout. Objects placed by hand, shapes, notes and the reading text have none: they are not touched. */
function roleOf(object) {
  if (object.area) return object.area;
  if (object.layout || isLectureShape(object.content) || !isLectureOnSlide(object)) return null;
  return isOnly(object.content, 'h3') ? 'heading' : 'content';
}

/**
 * Several contents in one area: one below the other, each with its natural height while there is room. With many of them the gaps
 * and the heights shrink, and when not even the smallest height fits they overlap in cascade. A height is never zero or negative.
 */
function stack(items, box, heightOf) {
  const count = items.length;
  const gap = Math.min(GAP, box.height / 5 / (count - 1));
  const room = box.height - gap * (count - 1);
  const natural = items.map(({ id }) => heightOf(id, box.width));
  const known = natural.every(height => height > 0);
  const fits = known && natural.reduce((sum, height) => sum + Math.max(height, MIN_HEIGHT), 0) <= room;
  const weights = known ? natural : items.map(() => 1);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const crowded = room < MIN_HEIGHT * count;
  let y = box.y;
  items.forEach((object, index) => {
    if (crowded) y = box.y + index * (box.height - MIN_HEIGHT) / (count - 1);
    const height = crowded ? MIN_HEIGHT : index === count - 1 ? box.y + box.height - y
      : fits ? Math.max(natural[index], MIN_HEIGHT) : MIN_HEIGHT + (room - MIN_HEIGHT * count) * weights[index] / total;
    object.layout = lectureLayoutBox({ ...box, y: round(y), height: round(height) }, object.layout?.layer);
    object.layout.y = round(object.layout.y);
    y += height + gap;
  });
}

/** Position of an area among the areas of the same role: the column, in a layout with two of them. */
const columnOf = (list, index) => list.slice(0, index).filter(({ role }) => role === list[index].role).length;

/**
 * Column of each object of a slide, when it has one. In a layout with columns it is the side where the object is, so that an empty
 * area does not move the others. A layout without columns keeps it in `column`. Without that, the headings, in reading order,
 * keep the content that follows each one.
 */
function columnsOf(slide, contents) {
  const columns = new Map();
  const before = LECTURE_LAYOUTS[slide.layout]?.areas ?? [];
  if (before.some((_, index) => columnOf(before, index))) {
    for (const object of slide.objects) {
      if (!object.area || !object.layout) continue;
      const center = object.layout.x + LECTURE_LAYOUT_ORIGIN.x + object.layout.width / 2;
      // A content that fills the whole width has no side.
      if (Math.abs(center - SLIDE_CENTER) > 1) columns.set(object, center > SLIDE_CENTER ? 1 : 0);
    }
    return columns;
  }
  for (const object of contents) if (object.column !== undefined) columns.set(object, object.column);
  if (columns.size) return columns;
  // With more headings than columns their order says nothing about sides: the stacking of the excess applies.
  const headings = contents.filter(object => roleOf(object) === 'heading');
  if (headings.length > 2) return columns;
  headings.forEach((heading, column) => {
    columns.set(heading, column);
    const next = contents[contents.indexOf(heading) + 1];
    if (next && roleOf(next) === 'content') columns.set(next, column);
  });
  return columns;
}

/**
 * Changes the layout of a slide. No content is removed:
 * - the title goes to the place of the title, and stays where it is in a layout without one;
 * - each content goes to the next free area with the same role; a subtitle and a paragraph can take the place of each other;
 * - in two columns, a content stays in its column, and so with its heading, even when another area is empty;
 * - contents without an area share the content area of the next content (a heading) or the last one, in reading order;
 *   without a content area they go to the `rest` of the layout or stay where they are;
 * - objects that are not in an area stay where they are;
 * - empty areas of the old layout are removed, and the free areas of the new one become empty areas.
 * `originY`: top of the space of the objects in a slide still without a layout. `heightOf(id, width)`: natural height of an object, if known.
 */
export function applyLectureLayout(lesson, slideId, layoutId, { originY = LECTURE_LAYOUT_ORIGIN.y, heightOf = () => null } = {}) {
  const slide = lesson.slides.find(({ id }) => id === slideId);
  const target = LECTURE_LAYOUTS[layoutId];
  // Taken before the change, with the places of the layout that the slide has now.
  const columns = columnsOf(slide, slide.objects.filter(object => roleOf(object) && !isLecturePlaceholder(object)));
  leaveFlow(slide, layoutId, originY);
  slide.layout = layoutId;
  if (target.title) slide.titleLayout = lectureLayoutBox(target.title, slide.titleLayout?.layer);
  else if (slide.title) slide.titleLayout ??= lectureLayoutBox(LECTURE_TITLE_BOX);
  else delete slide.titleLayout;

  const empty = slide.objects.filter(isLecturePlaceholder);
  const contents = slide.objects.filter(object => roleOf(object) && !empty.includes(object));
  const paired = target.areas.some((_, index) => columnOf(target.areas, index));
  const slots = target.areas.map((area, index) => ({ ...area, column: paired ? columnOf(target.areas, index) : null, items: [] }));
  const inColumn = (object, { column }) => column === null || (columns.get(object) ?? column) === column;
  const rest = new Set(contents);
  const fill = (slot, fits) => {
    const found = slot.items.length ? null : [...rest].find(object => fits(object) && inColumn(object, slot));
    if (!found) return;
    rest.delete(found);
    slot.items.push(found);
    found.area = slot.role;
  };
  // Without an area for it, a subtitle is one more content, in its place in the reading order.
  const as = slots.some(({ role }) => role === 'subtitle') ? roleOf : object => roleOf(object) === 'subtitle' ? 'content' : roleOf(object);
  for (const slot of slots) fill(slot, object => as(object) === slot.role);
  for (const slot of slots) if (slot.role === 'subtitle') fill(slot, object => roleOf(object) === 'content' && isOnly(object.content, 'p'));

  const places = slots.filter(({ role }) => role === 'content');
  if (!places.length && target.rest) places.push({ box: target.rest, items: [] });
  if (places.length) {
    const placeOf = object => places.find(({ items }) => items.includes(object));
    const wait = [...rest].sort((a, b) => (roleOf(a) === 'heading') - (roleOf(b) === 'heading'));
    for (const object of wait) {
      const next = roleOf(object) === 'heading' && contents.slice(contents.indexOf(object) + 1).find(item => item.area !== 'heading' && placeOf(item));
      const own = places.length > 1 ? places[columns.get(object)] : null;
      (own ?? (next ? placeOf(next) : places.at(-1))).items.push(object);
      object.area = roleOf(object);
    }
  }

  // An empty area that is the target of a link stays: without it the lesson would have a broken link.
  const text = JSON.stringify(lesson.slides);
  const spare = [];
  for (const object of empty) {
    const slot = slots.find(item => item.role === object.area && !item.items.length && inColumn(object, item));
    if (slot) {
      slot.items.push(object);
      object.content = emptyLectureArea(slot.role);
    } else if (!text.includes(`"#${object.id}"`)) spare.push(object);
  }
  slide.objects = slide.objects.filter(object => !spare.includes(object));
  const added = new Set();
  for (const slot of slots) {
    if (slot.items.length) continue;
    const object = addArea(lesson, slide, slot);
    slot.items.push(object);
    added.add(object);
  }

  const used = new Set([...slots, ...places]);
  for (const { box, items } of used) {
    items.sort((a, b) => contents.indexOf(a) - contents.indexOf(b));
    if (items.length === 1) items[0].layout = lectureLayoutBox(box, items[0].layout?.layer);
    else stack(items, box, heightOf);
  }
  // In a layout with columns the place says the column; elsewhere it is written, for the next change of layout.
  for (const object of slide.objects) {
    const column = columns.get(object);
    delete object.column;
    if (!paired && column !== undefined && object.area) object.column = column;
  }
  // Reading order: the areas as in the catalog. The other objects keep their place in the order.
  const order = [...used].flatMap(({ items }) => items);
  const kept = order.filter(object => !added.has(object));
  const settled = new Set(kept);
  slide.objects = slide.objects.filter(object => !added.has(object)).map(object => settled.has(object) ? kept.shift() : object);
  // A new area goes next to the one before it, or to the one after it when it is the first.
  order.forEach((object, index) => {
    if (!added.has(object)) return;
    const before = slide.objects.indexOf(order[index - 1]);
    const after = slide.objects.indexOf(order.slice(index).find(item => !added.has(item)));
    slide.objects.splice(before !== -1 ? before + 1 : after !== -1 ? after : slide.objects.length, 0, object);
  });
}
