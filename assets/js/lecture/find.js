/**
 * Find and replace in the texts of a lesson: titles, sections and what is written in the objects. Equations (LaTeX), numbered references and
 * the generated list of sources are not text of the author, and stay out. A word with a part in bold is found as one.
 */
import { isLectureReference } from './numbering.js';

export const LECTURE_INLINE_TAGS = new Set(['a', 'code', 'em', 's', 'span', 'strong', 'sub', 'sup', 'u']);
const opaque = node => isLectureReference(node) || (node.tag === 'code' && Object.hasOwn(node.attrs, 'data-math'));

/** The runs of text of a node, each one a list of places `{ list, at }` with a string: a line, a cell, a shape. */
function runsOf(root) {
  const runs = [[]];
  const cut = () => { if (runs.at(-1).length) runs.push([]); };
  const walk = node => node.children.forEach((child, at) => {
    if (typeof child === 'string') { runs.at(-1).push({ list: node.children, at }); return; }
    const inside = LECTURE_INLINE_TAGS.has(child.tag) && !opaque(child);
    if (!inside) cut();
    if (!opaque(child)) walk(child);
    if (!inside) cut();
  });
  walk(root);
  return runs.filter(run => run.length);
}

/** Every place with text, in the order of reading: `{ slide, object, parts }`. `object` is null in titles. */
function textsOf(lesson) {
  return lesson.slides.flatMap(slide => [
    ...(slide.section ? [{ slide: slide.id, object: null, field: 'section', parts: [{ list: slide.section, at: 'title' }] }] : []),
    { slide: slide.id, object: null, field: 'title', parts: [{ list: slide, at: 'title' }] },
    ...slide.objects.filter(object => !object.generated && !opaque(object.content))
      .flatMap(object => runsOf(object.content).map(parts => ({ slide: slide.id, object: object.id, field: 'object', parts }))),
  ]);
}

export const lectureFindPattern = (query, { matchCase = false } = {}) =>
  new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), matchCase ? 'gu' : 'giu');

/** The occurrences of `query`. `nth` counts them within the title, the section or the object, as they are read on the page. */
export function findLecture(lesson, query, options) {
  if (!query) return [];
  const pattern = lectureFindPattern(query, options);
  const seen = new Map();
  return textsOf(lesson).flatMap(({ slide, object, field, parts }) => {
    const text = parts.map(({ list, at }) => list[at]).join('');
    return [...text.matchAll(pattern)].map(match => {
      const key = `${slide} ${object ?? ''} ${field}`;
      const nth = seen.get(key) ?? 0;
      seen.set(key, nth + 1);
      return { slide, object, field, nth, parts, start: match.index, end: match.index + match[0].length };
    });
  });
}

/** The replacement takes the format of where the occurrence starts. */
function splice({ parts, start, end }, replacement) {
  let before = 0;
  let pending = replacement;
  for (const { list, at } of parts) {
    const text = list[at];
    const [from, to] = [Math.max(0, start - before), Math.min(text.length, end - before)];
    before += text.length;
    if (from > text.length || to < 0 || from > to || (from === to && !pending) || from === text.length) continue;
    list[at] = text.slice(0, from) + pending + text.slice(to);
    pending = '';
  }
}

/** What was emptied goes away: a string, or a format around nothing. */
function prune(node) {
  node.children = node.children.filter(child => {
    if (typeof child === 'string') return child !== '';
    if (opaque(child)) return true;
    const had = child.children.length;
    prune(child);
    return !(had && !child.children.length && LECTURE_INLINE_TAGS.has(child.tag));
  });
}

/** Replaces every occurrence, or only the one at `index` of `findLecture`. Changes `lesson`, and returns how many. */
export function replaceLecture(lesson, query, replacement, options, index = null) {
  const matches = findLecture(lesson, query, options);
  const chosen = index === null ? matches : matches.slice(index, index + 1);
  // From the last one, so that the places of the others stay.
  for (const match of [...chosen].reverse()) splice(match, replacement);
  for (const id of new Set(chosen.map(({ object }) => object).filter(Boolean))) {
    for (const slide of lesson.slides) for (const object of slide.objects) if (object.id === id) prune(object.content);
  }
  return chosen.length;
}
