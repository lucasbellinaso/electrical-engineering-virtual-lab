// Changes that go with the numbering: sections, ids of the equations and the slides of the references. No DOM here.
import { nextLectureId } from './editor-state.js';
import { LECTURE_FONT_ATTRIBUTES } from './font.js';
import { isLecturePlaceholder, LECTURE_LAYOUTS } from './layouts.js';
import { lectureEquationsIn, lectureNumbers, lectureReferenced } from './numbering.js';
import { lectureAlignOf } from './rich-text.js';
import { addLectureSlide } from './slide-layout.js';
import { lectureSourceNodes, lectureWords } from './sources.js';
import { lectureTextBox } from './text.js';
import { resolveLectureTheme } from './theme.js';

/** Sets a choice of LECTURE_NUMBERING, or takes it away with null. */
export function setLectureNumbering(lesson, key, value) {
  const { [key]: _, ...rest } = lesson.numbering ?? {};
  const next = value ? { ...rest, [key]: value } : rest;
  if (Object.keys(next).length) lesson.numbering = next;
  else delete lesson.numbering;
}

/** Starts a section at a slide, which cannot start another one. Returns its id. */
export function addLectureSection(lesson, slideId, title) {
  const slide = lesson.slides.find(({ id }) => id === slideId);
  slide.section = { id: nextLectureId(lesson, 'secao'), title };
  return slide.section.id;
}
export function moveLectureSection(lesson, id, slideId) {
  const from = lesson.slides.find(({ section }) => section?.id === id);
  const to = lesson.slides.find(slide => slide.id === slideId);
  if (to.section) return;
  to.section = from.section;
  delete from.section;
}

export const isReferencesSlide = slide => slide.objects.some(({ generated }) => generated);

/** Removes a slide. The section that starts there goes on from the next slide. Without the references, they are turned off. */
export function removeLectureSlide(lesson, id) {
  const index = lesson.slides.findIndex(slide => slide.id === id);
  const [slide] = lesson.slides.splice(index, 1);
  const next = lesson.slides[index];
  if (slide.section && next && !next.section && !isReferencesSlide(next)) next.section = slide.section;
  if (isReferencesSlide(slide)) setLectureNumbering(lesson, 'references', 'hidden');
}

/** An id is of one equation only, whatever was typed or pasted. One that nothing uses is not kept. */
export function repairLectureEquations(lesson) {
  const equations = lesson.slides.flatMap(({ objects }) => objects.flatMap(({ content }) => lectureEquationsIn(content)));
  if (!equations.length) return;
  const referenced = new Set(lectureReferenced(lesson));
  const seen = new Set();
  const other = new Set([...(lesson.images ?? []), ...(lesson.sources ?? []), ...lesson.slides.flatMap(slide => [slide, slide.section, ...slide.objects])].map(item => item?.id));
  for (const { attrs } of equations) {
    const numbered = Object.hasOwn(attrs, 'data-number');
    if (seen.has(attrs.id) || other.has(attrs.id)) {
      if (numbered) attrs.id = nextLectureId(lesson, 'eq');
      else delete attrs.id;
    } else if (!numbered && !referenced.has(attrs.id)) delete attrs.id;
    if (attrs.id) seen.add(attrs.id);
  }
}

const REFERENCE_SIZE = '16';
/** Width of a letter in parts of the size. Above the average: a page with some space left is better than one that overflows. */
const WIDE = { mono: .64, verdana: .64, 'courier-new': .64 };
const FREE_BOX = { width: 874, height: 340 };
const lengthOf = nodes => nodes.reduce((sum, node) => sum + (typeof node === 'string' ? node.length : lengthOf(node.children)), 0);

/** Estimated height of an entry of the list. An address can start in a line of its own. */
function heightOf(nodes, width, size, letter) {
  const lines = part => part.length ? Math.ceil(lengthOf(part) * size * letter / Math.max(40, width - 20 - 2.2 * size)) : 0;
  const isLink = node => node.tag === 'a';
  return (lines(nodes.filter(node => !isLink(node))) + lines(nodes.filter(isLink))) * size * 1.4 + .45 * size;
}

/**
 * Writes the list of the sources that are cited in the slides made for it. They appear at the end of the lesson with the first
 * citation, follow it in number of pages and go away with the last one. Their place, title, layout and font are of the person.
 */
export function syncLectureReferences(lesson) {
  const pages = () => lesson.slides.filter(isReferencesSlide);
  const { cited } = lectureNumbers(lesson);
  const rest = lesson.numbering?.references ? [] : cited.map((source, index) => [`[${index + 1}] `, ...lectureSourceNodes(source, lesson.lang)]);
  const existing = pages();
  const used = new Set();
  let page = null;
  for (let at = 0; rest.length; at++) {
    const model = page ?? existing.at(-1);
    page = existing[at];
    if (!page) {
      // Another page follows the last one and looks like it.
      const layout = LECTURE_LAYOUTS[model?.layout]?.areas.some(({ role }) => role === 'content') ? model.layout : 'title-content';
      const id = addLectureSlide(lesson, layout, model ? lesson.slides.indexOf(model) + 1 : lesson.slides.length);
      page = lesson.slides.find(slide => slide.id === id);
      page.title = model ? model.title : lectureWords(lesson.lang).references;
      if (!page.title) delete page.titleLayout;
      for (const key of ['theme', 'titleAttrs']) if (model?.[key]) page[key] = structuredClone(model[key]);
      const list = page.objects.find(({ area }) => area === 'content');
      list.generated = true;
      const style = model?.objects.find(({ generated }) => generated).content.attrs ?? { 'data-size': REFERENCE_SIZE };
      list.content = lectureTextBox([]);
      for (const name of LECTURE_FONT_ATTRIBUTES) if (style[name]) list.content.attrs[name] = style[name];
    }
    const list = page.objects.find(({ generated }) => generated);
    const { attrs } = list.content;
    const theme = resolveLectureTheme([lesson.theme, page.theme]);
    const size = Number(attrs['data-size'] ?? theme.size);
    const { width, height } = list.layout ?? FREE_BOX;
    const align = list.content.children.length ? lectureAlignOf(list.content) : null;
    let room = height - 10;
    let count = 0;
    while (count < rest.length) {
      room -= heightOf(rest[count], width, size, WIDE[attrs['data-font'] ?? theme.font] ?? .52);
      if (room < 0 && count) break;
      count++;
    }
    list.content.children = rest.splice(0, count).map(([first, second, ...others]) => ({
      tag: 'p', attrs: align ? { 'data-align': align } : {}, children: [first + second, ...others],
    }));
    if (!existing.includes(page)) existing.push(page);
    page.objects.forEach(object => { if (object !== list) delete object.generated; });
    used.add(page);
  }
  for (const slide of pages()) {
    if (used.has(slide)) continue;
    const others = slide.objects.filter(object => !object.generated && !isLecturePlaceholder(object));
    if (others.length || lesson.slides.length === 1) slide.objects = slide.objects.filter(({ generated }) => !generated);
    else {
      const at = lesson.slides.indexOf(slide);
      lesson.slides.splice(at, 1);
      if (slide.section && lesson.slides[at] && !lesson.slides[at].section) lesson.slides[at].section = slide.section;
    }
  }
}
