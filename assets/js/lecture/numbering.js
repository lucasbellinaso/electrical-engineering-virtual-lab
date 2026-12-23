// Numbers of the slides, sections, equations and citations of a lesson. They are never stored: a reference keeps only the id of
// its target, and everything here is worked out again from the lesson. No DOM, and no change to the lesson.
//
// lesson.numbering = { slides?, cover?, equations?, references? }, with the values below.
// lesson.sources   = [{ id, authors?, title, venue?, year?, link? }] (sources.js).
// slide.section    = { id, title }: a section starts at this slide.
// An equation in display with `data-number` is numbered and has an `id`. A reference is an `a` with `data-ref` and no content.
// object.generated: the list of references, written by numbering-edit.js.

export const LECTURE_NUMBERING = Object.freeze({
  slides: Object.freeze(['n', 'n/total']), cover: Object.freeze(['hidden']),
  equations: Object.freeze(['section']), references: Object.freeze(['hidden']),
});
export const LECTURE_MISSING = '??';

export const isLectureReference = node => node?.tag === 'a' && Object.hasOwn(node.attrs, 'data-ref');
export const lectureReference = id => ({ tag: 'a', attrs: { 'data-ref': id }, children: [] });

export function visitLecture(node, visit) {
  if (typeof node === 'string') return;
  visit(node);
  for (const child of node.children) visitLecture(child, visit);
}
const nodesOf = (content, test) => {
  const found = [];
  visitLecture(content, node => { if (test(node)) found.push(node); });
  return found;
};
export const lectureReferencesIn = content => nodesOf(content, isLectureReference);
export const lectureEquationsIn = content => nodesOf(content, ({ tag, attrs }) => tag === 'code' && Object.hasOwn(attrs, 'id'));

/** Every id defined in the lesson. */
export const lectureIds = lesson => [
  ...(lesson.images ?? []).map(({ id }) => id), ...(lesson.sources ?? []).map(({ id }) => id),
  ...lesson.slides.flatMap(slide => [slide.id, ...(slide.section ? [slide.section.id] : []),
    ...slide.objects.flatMap(({ id, content }) => [id, ...lectureEquationsIn(content).map(({ attrs }) => attrs.id)])]),
];
/** Every id that a reference points to, also those that are not in the lesson any more. */
export const lectureReferenced = lesson => lesson.slides.flatMap(({ objects }) => objects.flatMap(({ content }) => lectureReferencesIn(content).map(({ attrs }) => attrs['data-ref'])));

/**
 * The objects as they are read on the slide: from top to bottom and, side by side, from left to right. An object still in the flow
 * has no known place, and then the order of the file is used. Notes are not on the slide.
 */
function onSlide({ objects }) {
  const shown = objects.filter(({ content }) => content.tag !== 'aside');
  if (shown.some(({ layout }) => !layout)) return shown;
  const rows = [];
  for (const object of shown.toSorted((a, b) => a.layout.y - b.layout.y)) {
    const first = rows.at(-1)?.[0].layout;
    if (first && object.layout.y < first.y + first.height / 2) rows.at(-1).push(object);
    else rows.push([object]);
  }
  return rows.flatMap(row => row.toSorted((a, b) => a.layout.x - b.layout.x || a.layout.y - b.layout.y));
}

/**
 * All the numbers of a lesson:
 * - `targets`: Map of id to { kind, text, href }, for the slides, sections, numbered equations and sources. `href` can be null;
 * - `sections`: { id, title, number, slideId }; `equations`: { id, text, latex, slideId }; `cited`: sources in the order of the first citation;
 * - `broken`: { id, slideId, objectId } of each reference without a target.
 */
export function lectureNumbers(lesson) {
  const { numbering = {}, slides, sources = [] } = lesson;
  const targets = new Map();
  const sections = [];
  const equations = [];
  const references = [];
  let count = 0;
  slides.forEach((slide, index) => {
    targets.set(slide.id, { kind: 'slide', text: String(index + 1), href: `#${slide.id}` });
    if (slide.section) {
      const number = sections.push({ ...slide.section, slideId: slide.id });
      sections.at(-1).number = number;
      targets.set(slide.section.id, { kind: 'section', text: String(number), href: `#${slide.id}` });
      if (numbering.equations) count = 0;
    }
    const prefix = numbering.equations && sections.length ? `${sections.length}.` : '';
    for (const { id: objectId, content, generated } of onSlide(slide)) {
      if (generated) continue;
      visitLecture(content, node => {
        const { id } = node.attrs;
        if (isLectureReference(node)) references.push({ id: node.attrs['data-ref'], slideId: slide.id, objectId });
        else if (Object.hasOwn(node.attrs, 'data-number') && id) {
          const text = `(${prefix}${++count})`;
          equations.push({ id, text, latex: node.children.join(''), slideId: slide.id });
          targets.set(id, { kind: 'equation', text, href: `#${id}` });
        }
      });
    }
    // The text of a note is not presented: it follows the numbers, and does not make any.
    for (const { id: objectId, content } of slide.objects) {
      if (content.tag === 'aside') references.push(...lectureReferencesIn(content).map(({ attrs }) => ({ id: attrs['data-ref'], slideId: slide.id, objectId, note: true })));
    }
  });
  const known = new Map(sources.map(source => [source.id, source]));
  const cited = [...new Set(references.filter(({ note }) => !note).map(({ id }) => known.get(id)).filter(Boolean))];
  const pages = slides.flatMap(({ objects }) => objects.filter(({ generated }) => generated).flatMap(({ id, content }) => content.children.map(() => id)));
  cited.forEach((source, index) => targets.set(source.id, { kind: 'source', text: `[${index + 1}]`, href: source.link ?? (pages[index] ? `#${pages[index]}` : null) }));
  // A source that only a note cites is not in the list: it has no number, and it is not missing either.
  for (const { id, note } of references) {
    if (note && known.has(id) && !targets.has(id)) targets.set(id, { kind: 'source', text: '[ ]', href: known.get(id).link ?? null });
  }
  return { targets, sections, equations, cited, broken: references.filter(({ id }) => !targets.has(id)).map(({ note: _, ...item }) => item) };
}

/** Number shown on a slide, or null. */
export function lectureSlideNumber({ numbering, slides }, index) {
  if (!numbering?.slides || (numbering.cover && slides[index].layout === 'cover')) return null;
  return numbering.slides === 'n' ? String(index + 1) : `${index + 1}/${slides.length}`;
}

/** Attributes and text that a reference shows. */
export function readLectureReference(id, { targets }) {
  const target = targets.get(id);
  return target ? { text: target.text, attrs: target.href ? { href: target.href } : {} } : { text: LECTURE_MISSING, attrs: { 'data-missing': '' } };
}

/** The same content with the numbers written: what the page shows and what goes to the file. */
export function resolveLectureNode(node, numbers) {
  if (typeof node === 'string') return node;
  if (isLectureReference(node)) {
    const { text, attrs } = readLectureReference(node.attrs['data-ref'], numbers);
    return { ...node, attrs: { ...node.attrs, ...attrs }, children: [text] };
  }
  if (Object.hasOwn(node.attrs, 'data-number')) {
    return { ...node, attrs: { ...node.attrs, 'data-number': numbers.targets.get(node.attrs.id)?.text ?? '' } };
  }
  return node.children.length ? { ...node, children: node.children.map(child => resolveLectureNode(child, numbers)) } : node;
}

/** A slide to be shown: its content with the numbers written and its own `number`. Never part of the lesson. */
export const resolveLectureSlide = (lesson, index, numbers) => ({
  ...lesson.slides[index], number: lectureSlideNumber(lesson, index),
  objects: lesson.slides[index].objects.map(object => ({ ...object, content: resolveLectureNode(object.content, numbers) })),
});
