// Operations on whole objects and slides: copies, order in depth and place on the slide. No DOM here.
import { nextLectureId } from './editor-state.js';
import { freeLectureGroup } from './group.js';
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
 * Contents that arrive in the lesson together, with ids that are of nothing else. What was cut keeps the ids of its equations, and so the
 * references to them. From another lesson (`foreign`) the same ids are of other things, and its references are left without a target.
 */
function adoptLectureContents(lesson, sources, targetOf, { foreign = false } = {}) {
  const used = new Set(lectureIds(lesson));
  const ids = new Map();
  const contents = structuredClone(sources);
  for (const content of contents) renameEquations(lesson, content, ids, id => !foreign && !used.has(id) && ![...ids.values()].includes(id));
  return contents.map(content => relink(content, targetOf, target => {
    if (foreign && !ids.has(target)) ids.set(target, nextLectureId(lesson, 'ausente', ids.values()));
    return ids.get(target) ?? target;
  })[0]);
}
export const adoptLectureContent = (lesson, source, ...rest) => adoptLectureContents(lesson, [source], ...rest)[0];

/**
 * Adds copies of `sources`, a list of { id, content, layout?, area?, group? }, to a slide, after the object `after` or at the end, and
 * returns their ids. They keep the places among them and, when a whole group is copied, a group of their own. A copy never covers
 * exactly another object. The sources may come from another lesson (`foreign`).
 */
export function addLectureCopies(lesson, slideId, sources, after = null, options = {}) {
  const { objects } = lesson.slides.find(slide => slide.id === slideId);
  const ids = new Map();
  for (const source of sources) ids.set(source.id, nextLectureId(lesson, prefixOf(source.id), ids.values()));
  const known = new Set(lesson.slides.flatMap(slide => [slide.id, ...slide.objects.map(object => object.id)]));
  const contents = adoptLectureContents(lesson, sources.map(({ content }) => content), target => ids.get(target) ?? (known.has(target) ? target : null), options);
  const groups = new Map();
  const copies = sources.map((source, index) => {
    const copy = { id: ids.get(source.id), content: contents[index], ...(source.area === undefined ? {} : { area: source.area }), ...(source.file ? { file: { ...source.file } } : {}) };
    if (source.group !== undefined && sources.filter(({ group }) => group === source.group).length > 1) {
      if (!groups.has(source.group)) groups.set(source.group, freeLectureGroup(objects, [...groups.values()]));
      copy.group = groups.get(source.group);
    }
    if (source.layout) {
      copy.layout = { ...source.layout };
      // Far beyond the slide a step is lost in the precision of the numbers, and the search below would never end.
      for (const axis of ['x', 'y']) if (Math.abs(copy.layout[axis]) > 1e9) copy.layout[axis] = 0;
    }
    return copy;
  });
  const placed = copies.filter(({ layout }) => layout);
  while (placed.some(copy => objects.some(({ layout }) => layout?.x === copy.layout.x && layout.y === copy.layout.y))) {
    for (const { layout } of placed) {
      layout.x = round(layout.x + COPY_STEP);
      layout.y = round(layout.y + COPY_STEP);
    }
  }
  const at = objects.findIndex(object => object.id === after);
  objects.splice(at === -1 ? objects.length : at + 1, 0, ...copies);
  return copies.map(({ id }) => id);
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
 * New layers to bring objects, one id or a list, to another depth: a map of id to layer, only with what changes, or null when they are
 * there already. `where`: 'front', 'forward', 'backward' or 'back'. One step passes the next object that they touch, or simply the next one,
 * and with it the rest of its group. Several objects keep their order and end together.
 * `touches(id)` says whether an object overlaps the ones that move. An object without a layout is painted as layer 0,
 * in the order of the slide: when it needs another layer, the caller also gives it a layout.
 */
export function arrangeLectureObjects(objects, ids, where, touches = () => true) {
  const moving = [ids].flat();
  const entries = objects.map((object, index) => ({ id: object.id, group: object.group, index, layer: object.layout?.layer ?? 0 }))
    .sort((a, b) => a.layer - b.layer || a.index - b.index);
  const movers = entries.filter(entry => moving.includes(entry.id));
  if (!movers.length) return null;
  const others = entries.filter(entry => !movers.includes(entry));
  // How many of the others are below the lowest and below the highest of the ones that move.
  const low = entries.indexOf(movers[0]);
  const high = entries.indexOf(movers.at(-1)) - movers.length + 1;
  const together = index => ({ group }) => group === others[index].group && !!group && !movers.some(entry => entry.group === group);
  let target = where === 'front' ? others.length : 0;
  if (where === 'forward') {
    const next = others.findIndex((entry, index) => index >= high && touches(entry.id));
    const passed = next === -1 ? high : next;
    target = passed < others.length ? Math.max(passed, others.findLastIndex(together(passed))) + 1 : others.length;
  } else if (where === 'backward') {
    const next = others.findLastIndex((entry, index) => index < low && touches(entry.id));
    const passed = next === -1 ? low - 1 : next;
    const first = passed < 0 ? 0 : others.findIndex(together(passed));
    target = Math.max(0, first === -1 ? passed : Math.min(passed, first));
  }
  if (low === high && target === low) return null;
  others.splice(target, 0, ...movers.map(entry => ({ ...entry, layer: 0 })));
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
