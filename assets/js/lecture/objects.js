// Operations on whole objects and slides: copies, order in depth and place on the slide. No DOM here.
import { nextLectureId } from './editor-state.js';
import { isLectureReference, lectureEquationsIn, lectureIds } from './numbering.js';

const COPY_STEP = 16;
const round = value => Math.round(value * 100) / 100 || 0;
const prefixOf = id => String(id).replace(/-\d+$/, '').slice(0, 60).replace(/-+$/, '');

/** Rewrites the links to places of the lesson. A link without a target becomes its text; a numbered reference stays, and shows it. */
function relink(node, targetOf, referenceOf) {
  if (typeof node === 'string') return [node];
  if (isLectureReference(node)) return [{ ...node, attrs: { 'data-ref': referenceOf(node.attrs['data-ref']) } }];
  const children = node.children.flatMap(child => relink(child, targetOf, referenceOf));
  const { href } = node.attrs;
  if (node.tag !== 'a' || href[0] !== '#') return [{ ...node, children }];
  const target = targetOf(href.slice(1));
  return target ? [{ ...node, attrs: { ...node.attrs, href: `#${target}` }, children }] : children;
}

/** Gives the equations of a copy ids of their own. Adds each change to `ids`, a map from the old one. `keeps(id)`: it can stay. */
function renameEquations(lesson, content, ids, keeps = () => false) {
  for (const { attrs } of lectureEquationsIn(content)) {
    const next = keeps(attrs.id) ? attrs.id : nextLectureId(lesson, 'eq', ids.values());
    ids.set(attrs.id, next);
    attrs.id = next;
  }
}

/**
 * Content that arrives in the lesson, with ids that are of nothing else. What was cut keeps the ids of its equations, and so the
 * references to them. From another lesson (`foreign`) the same ids are of other things, and its references are left without a target.
 */
export function adoptLectureContent(lesson, source, targetOf, { foreign = false } = {}) {
  const used = new Set(lectureIds(lesson));
  const ids = new Map();
  const content = structuredClone(source);
  renameEquations(lesson, content, ids, id => !foreign && !used.has(id) && ![...ids.values()].includes(id));
  return relink(content, targetOf, target => {
    if (foreign && !ids.has(target)) ids.set(target, nextLectureId(lesson, 'ausente', ids.values()));
    return ids.get(target) ?? target;
  })[0];
}

/**
 * Adds a copy of `source` ({ id, content, layout?, area? }) to a slide, after the object `after` or at the end, and returns its id.
 * A copy never covers exactly another object. The source may come from another lesson (`foreign`).
 */
export function addLectureCopy(lesson, slideId, source, after = null, { foreign = false } = {}) {
  const { objects } = lesson.slides.find(slide => slide.id === slideId);
  const id = nextLectureId(lesson, prefixOf(source.id));
  const known = new Set(lesson.slides.flatMap(slide => [slide.id, ...slide.objects.map(object => object.id)]));
  const content = adoptLectureContent(lesson, source.content, target => target === source.id ? id : known.has(target) ? target : null, { foreign });
  const copy = { id, content, ...(source.area === undefined ? {} : { area: source.area }), ...(source.file ? { file: { ...source.file } } : {}) };
  if (source.layout) {
    copy.layout = { ...source.layout };
    // Far beyond the slide a step is lost in the precision of the numbers, and the search below would never end.
    for (const axis of ['x', 'y']) if (Math.abs(copy.layout[axis]) > 1e9) copy.layout[axis] = 0;
    while (objects.some(({ layout }) => layout?.x === copy.layout.x && layout.y === copy.layout.y)) {
      copy.layout.x = round(copy.layout.x + COPY_STEP);
      copy.layout.y = round(copy.layout.y + COPY_STEP);
    }
  }
  const at = objects.findIndex(object => object.id === after);
  objects.splice(at === -1 ? objects.length : at + 1, 0, copy);
  return id;
}

/** Copies a slide after itself. The links between its objects point to the copies. Returns the id of the new slide. */
export function duplicateLectureSlide(lesson, id) {
  const index = lesson.slides.findIndex(slide => slide.id === id);
  const copy = structuredClone(lesson.slides[index]);
  // The section goes on, and the copy of a list of references is ordinary text.
  delete copy.section;
  const ids = new Map([[id, copy.id = nextLectureId(lesson, 'slide')]]);
  lesson.slides.splice(index + 1, 0, { ...copy, objects: [] });
  const target = lesson.slides[index + 1];
  for (const { generated, ...object } of copy.objects) {
    renameEquations(lesson, object.content, ids);
    const next = nextLectureId(lesson, prefixOf(object.id));
    ids.set(object.id, next);
    target.objects.push({ ...object, id: next });
  }
  for (const object of target.objects) [object.content] = relink(object.content, name => ids.get(name) ?? name, name => ids.get(name) ?? name);
  return copy.id;
}

/**
 * New layers to bring an object to another depth: a map of id to layer, only with what changes, or null when it is there already.
 * `where`: 'front', 'forward', 'backward' or 'back'. One step passes the next object that it touches, or simply the next one.
 * `touches(id)` says whether an object overlaps the one that moves. An object without a layout is painted as layer 0,
 * in the order of the slide: when it needs another layer, the caller also gives it a layout.
 */
export function arrangeLectureObjects(objects, id, where, touches = () => true) {
  const entries = objects.map((object, index) => ({ id: object.id, index, layer: object.layout?.layer ?? 0 }))
    .sort((a, b) => a.layer - b.layer || a.index - b.index);
  const at = entries.findIndex(entry => entry.id === id);
  const others = entries.filter(entry => entry.id !== id);
  let target = where === 'front' ? others.length : 0;
  if (where === 'forward') {
    const next = others.findIndex((entry, index) => index >= at && touches(entry.id));
    target = Math.min(others.length, (next === -1 ? at : next) + 1);
  } else if (where === 'backward') {
    const next = others.findLastIndex((entry, index) => index < at && touches(entry.id));
    target = Math.max(0, next === -1 ? at - 1 : next);
  }
  if (at === -1 || target === at) return null;
  others.splice(target, 0, { ...entries[at], layer: 0 });
  const result = new Map();
  let before = { index: -1, layer: 0 };
  for (const entry of others) {
    const layer = Math.max(entry.layer, before.layer + (entry.index > before.index ? 0 : 1));
    if (layer !== (objects[entry.index].layout?.layer ?? 0)) result.set(entry.id, layer);
    before = { index: entry.index, layer };
  }
  return result;
}

/** The same layout with its center on the center of `area`, in one axis: 'x' or 'y'. The rotation does not move the center. */
export function centerLectureLayout(layout, area, axis) {
  const size = axis === 'x' ? 'width' : 'height';
  return { ...layout, [axis]: round(area[axis] + (area[size] - layout[size]) / 2) };
}
