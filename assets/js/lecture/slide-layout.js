// Operations with the layouts of the catalog on the slides of a lesson. No DOM here.
// A slide with a layout has `layout` (the id in the catalog) and, for the title, `titleLayout`. An object in an area has `area`.
import { LECTURE_VERSION } from './document.js';
import { nextLectureId } from './editor-state.js';
import {
  isLecturePlaceholder, LECTURE_AREA_ROLES, LECTURE_LAYOUT_ORIGIN, LECTURE_LAYOUTS, LECTURE_TITLE_BOX, lectureLayoutBox,
} from './layouts.js';
import { isLectureShape } from './shape.js';

const GAP = 10;
const round = value => Math.round(value * 100) / 100 || 0;
const emptyContent = role => ({ tag: LECTURE_AREA_ROLES[role].tag, attrs: {}, children: [] });

function addArea(lesson, slide, { role, box }) {
  const object = { id: nextLectureId(lesson, LECTURE_AREA_ROLES[role].prefix), content: emptyContent(role), area: role, layout: lectureLayoutBox(box) };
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

/** Role of an object in a change of layout. Objects placed by hand, shapes and notes have none: they are not touched. */
function roleOf(object) {
  if (object.area) return object.area;
  if (object.layout || isLectureShape(object.content) || object.content.tag === 'aside') return null;
  return object.content.tag === 'h3' ? 'heading' : 'content';
}

/** Several contents in one area: one below the other, each with its natural height while there is room. */
function stack(items, box, heightOf) {
  const room = box.height - GAP * (items.length - 1);
  const natural = items.map(({ id }) => heightOf(id, box.width));
  const known = natural.every(height => height > 0);
  const total = known ? natural.reduce((sum, height) => sum + height, 0) : items.length;
  const scale = known && total <= room ? 1 : room / total;
  let y = box.y;
  items.forEach((object, index) => {
    const last = index === items.length - 1;
    const height = last ? box.y + box.height - y : (known ? natural[index] : 1) * scale;
    object.layout = lectureLayoutBox({ ...box, y: round(y), height: round(height) }, object.layout?.layer);
    object.layout.y = round(object.layout.y);
    y += height + GAP;
  });
}

/**
 * Changes the layout of a slide. No content is removed:
 * - the title goes to the place of the title, and stays where it is in a layout without one;
 * - each content goes to the next free area with the same role; a subtitle and a paragraph can take the place of each other;
 * - contents without an area share the content area of the next content (a heading) or the last one, in reading order;
 *   without a content area they go to the `rest` of the layout or stay where they are;
 * - objects that are not in an area stay where they are;
 * - empty areas of the old layout are removed, and the free areas of the new one become empty areas.
 * `originY`: top of the space of the objects in a slide still without a layout. `heightOf(id, width)`: natural height of an object, if known.
 */
export function applyLectureLayout(lesson, slideId, layoutId, { originY = LECTURE_LAYOUT_ORIGIN.y, heightOf = () => null } = {}) {
  const slide = lesson.slides.find(({ id }) => id === slideId);
  const target = LECTURE_LAYOUTS[layoutId];
  leaveFlow(slide, layoutId, originY);
  slide.layout = layoutId;
  if (target.title) slide.titleLayout = lectureLayoutBox(target.title, slide.titleLayout?.layer);
  else if (slide.title) slide.titleLayout ??= lectureLayoutBox(LECTURE_TITLE_BOX);
  else delete slide.titleLayout;

  const empty = slide.objects.filter(isLecturePlaceholder);
  const contents = slide.objects.filter(object => roleOf(object) && !empty.includes(object));
  const slots = target.areas.map(area => ({ ...area, items: [] }));
  const rest = new Set(contents);
  const fill = (slot, fits) => {
    const found = slot.items.length ? null : [...rest].find(fits);
    if (!found) return;
    rest.delete(found);
    slot.items.push(found);
    found.area = slot.role;
  };
  // Without an area for it, a subtitle is one more content, in its place in the reading order.
  const as = slots.some(({ role }) => role === 'subtitle') ? roleOf : object => roleOf(object) === 'subtitle' ? 'content' : roleOf(object);
  for (const slot of slots) fill(slot, object => as(object) === slot.role);
  for (const slot of slots) if (slot.role === 'subtitle') fill(slot, object => roleOf(object) === 'content' && object.content.tag === 'p');

  const places = slots.filter(({ role }) => role === 'content');
  if (!places.length && target.rest) places.push({ box: target.rest, items: [] });
  if (places.length) {
    const placeOf = object => places.find(({ items }) => items.includes(object));
    const wait = [...rest].sort((a, b) => (roleOf(a) === 'heading') - (roleOf(b) === 'heading'));
    for (const object of wait) {
      const next = roleOf(object) === 'heading' && contents.slice(contents.indexOf(object) + 1).find(item => item.area !== 'heading' && placeOf(item));
      (next ? placeOf(next) : places.at(-1)).items.push(object);
      object.area = roleOf(object);
    }
  }

  // An empty area that is the target of a link stays: without it the lesson would have a broken link.
  const text = JSON.stringify(lesson.slides);
  const spare = [];
  for (const object of empty) {
    const slot = slots.find(({ role, items }) => role === object.area && !items.length);
    if (slot) {
      slot.items.push(object);
      object.content = emptyContent(slot.role);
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
