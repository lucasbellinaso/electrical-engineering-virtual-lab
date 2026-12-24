// Operations on whole objects and slides: copies, order in depth and place on the slide. No DOM here.
import { LECTURE_LINE_LINKS, readLectureLink } from './connect.js';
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
 * A copied line holds on to the copy of the object, when it came along. From another lesson (`foreign`), an object that stayed behind is let
 * go: the same id may be of another thing here.
 */
function relinkLines(content, ids, foreign = false) {
  for (const name of LECTURE_LINE_LINKS) {
    const link = readLectureLink(content.attrs?.[name]);
    if (link && ids.has(link.id)) content.attrs[name] = `${ids.get(link.id)} ${link.side}`;
    else if (link && foreign) delete content.attrs[name];
  }
}

/**
 * Adds copies of `sources`, a list of { id, content, layout?, area?, group?, show? }, to a slide, after the object `after` or at the end, and
 * returns their ids. They keep the places among them and, when a whole group is copied, a group of their own. A copy never covers
 * exactly another object. The sources may come from another lesson (`foreign`).
 */
export function addLectureCopies(lesson, slideId, sources, after = null, options = {}) {
  const { objects } = lesson.slides.find(slide => slide.id === slideId);
  const ids = new Map();
  for (const source of sources) ids.set(source.id, nextLectureId(lesson, prefixOf(source.id), ids.values()));
  const known = new Set(lesson.slides.flatMap(slide => [slide.id, ...slide.objects.map(object => object.id)]));
  const contents = adoptLectureContents(lesson, sources.map(({ content }) => content), target => ids.get(target) ?? (known.has(target) ? target : null), options);
  for (const content of contents) relinkLines(content, ids, options.foreign);
  const groups = new Map();
  const copies = sources.map((source, index) => {
    const copy = { id: ids.get(source.id), content: contents[index], ...(source.area === undefined ? {} : { area: source.area }), ...(source.file ? { file: { ...source.file } } : {}), ...(source.show === undefined ? {} : { show: source.show }), ...(source.appear === undefined ? {} : { appear: source.appear }) };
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

/**
 * Adds copies of the slides `sources` before the slide at `index` and returns their ids. The links among them point to the copies.
 * What was cut keeps its ids, and so the links to it; so does its section. From another lesson (`foreign`), the same ids are of other
 * things, and `images`, the background images of that lesson, come with the slides that use them.
 */
export function addLectureSlides(lesson, sources, index, { foreign = false, images = [] } = {}) {
  const used = new Set(lectureIds(lesson));
  const ids = new Map();
  const free = id => !foreign && typeof id === 'string' && !used.has(id) && ![...ids.values()].includes(id);
  const take = (old, prefix) => { const next = free(old) ? old : nextLectureId(lesson, prefix, ids.values()); ids.set(old, next); return next; };
  const slides = structuredClone(sources);
  for (const slide of slides) slide.id = take(slide.id, 'slide');
  for (const slide of slides) {
    // A section of a copy would be there twice.
    if (slide.section && !free(slide.section.id)) delete slide.section;
    else if (slide.section) ids.set(slide.section.id, slide.section.id);
    for (const object of slide.objects) {
      // The copy of a list of references is ordinary text.
      if (!free(object.id)) delete object.generated;
      renameEquations(lesson, object.content, ids, free);
      object.id = take(object.id, prefixOf(object.id));
    }
    const src = images.find(({ id }) => id === slide.theme?.image)?.src;
    if (src === undefined) continue;
    let known = lesson.images?.find(image => image.src === src);
    if (!known) {
      known = { id: nextLectureId(lesson, 'fundo', ids.values()), src };
      lesson.images = [...(lesson.images ?? []), known];
    }
    slide.theme = { ...slide.theme, image: known.id };
  }
  const targetOf = target => ids.get(target) ?? (!foreign && used.has(target) ? target : null);
  const referenceOf = target => {
    if (foreign && !ids.has(target)) ids.set(target, nextLectureId(lesson, 'ausente', ids.values()));
    return ids.get(target) ?? target;
  };
  for (const slide of slides) for (const object of slide.objects) {
    [object.content] = relink(object.content, targetOf, referenceOf);
    relinkLines(object.content, ids, foreign);
  }
  lesson.slides.splice(index, 0, ...slides);
  return slides.map(({ id }) => id);
}

/** Copies a slide after itself. Returns the id of the new slide. */
export const duplicateLectureSlide = (lesson, id) => duplicateLectureSlides(lesson, [id])[0];

/** Copies several slides, together, after the last of them. */
export function duplicateLectureSlides(lesson, ids) {
  const sources = lesson.slides.filter(slide => ids.includes(slide.id));
  return addLectureSlides(lesson, sources, lesson.slides.indexOf(sources.at(-1)) + 1);
}

/** Moves several slides, together and in their order, to before the slide now at `index`. */
export function moveLectureSlides(lesson, ids, index) {
  const moving = lesson.slides.filter(slide => ids.includes(slide.id));
  const before = lesson.slides.slice(0, index).filter(slide => !ids.includes(slide.id)).length;
  lesson.slides = lesson.slides.filter(slide => !ids.includes(slide.id));
  lesson.slides.splice(before, 0, ...moving);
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
