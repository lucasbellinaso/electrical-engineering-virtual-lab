// Notes of the presenter: at most one `aside` with data-role="speaker-note" in each slide, written as Markdown, one block per line,
// like any other text box (text-box.js). They are never part of the slide that is presented. No DOM here.
import { nextLectureId } from './editor-state.js';
import { visitLecture } from './numbering.js';
import { unitsOfInline } from './rich-text.js';
import { boxToMarkdown, linesToMarkdown, setBoxMarkdown } from './text-box.js';

export const isLectureNote = ({ content }) => content.tag === 'aside';
export const lectureNote = slide => slide.objects.find(isLectureNote);

const plain = node => typeof node === 'string' ? node : node.tag === 'br' ? '\n' : node.children.map(plain).join('');
const BLOCKS = new Set(['p', 'h3', 'ul', 'ol', 'li']);
/** The text of each block in a line of its own, with what is directly in an item before the blocks inside of it. */
function plainLines(node) {
  const text = node.children.filter(child => !BLOCKS.has(child.tag)).map(plain).join('');
  return [...(text.trim() ? text.split('\n').map(line => line.trim()) : []), ...node.children.filter(child => BLOCKS.has(child.tag)).flatMap(plainLines)];
}

/** { text, faithful }. A note with a structure that the marks do not have is given as plain text, and writing it would lose that. */
export function readLectureNote(slide) {
  const note = lectureNote(slide);
  const text = note ? boxToMarkdown(note.content) : '';
  if (text !== null) return { text, faithful: true };
  return { text: linesToMarkdown(plainLines(note.content).map(line => ({ type: 'p', depth: 0, units: unitsOfInline([line]) }))) ?? '', faithful: false };
}

/** Is there a link to it? The reference would be broken without the note. */
const isTarget = (lesson, id) => lesson.slides.some(({ objects }) => objects.some(({ content }) => {
  let found = false;
  visitLecture(content, ({ attrs }) => { if (attrs.href === `#${id}` || attrs['data-ref'] === id) found = true; });
  return found;
}));

export function writeLectureNote(lesson, slideId, source) {
  const slide = lesson.slides.find(({ id }) => id === slideId);
  let note = lectureNote(slide);
  if (!source.trim() && !(note && isTarget(lesson, note.id))) {
    slide.objects = slide.objects.filter(object => object !== note);
    return;
  }
  if (!note) slide.objects.push(note = { id: nextLectureId(lesson, 'nota'), content: { tag: 'aside', attrs: { 'data-role': 'speaker-note' }, children: [] } });
  setBoxMarkdown(note.content, source);
}

/** A file written elsewhere can have several notes in a slide, or a place for one: they become one note, in reading order. */
export function joinLectureNotes(lesson) {
  const moved = new Map();
  for (const slide of lesson.slides) {
    const [first, ...others] = slide.objects.filter(isLectureNote);
    if (!first) continue;
    delete first.layout;
    for (const { id, content } of others) {
      first.content.children.push(...content.children);
      moved.set(id, first.id);
    }
    if (others.length) slide.objects = slide.objects.filter(object => !others.includes(object));
  }
  if (!moved.size) return;
  for (const { objects } of lesson.slides) for (const { content } of objects) visitLecture(content, ({ attrs }) => {
    if (moved.has(attrs.href?.slice(1))) attrs.href = `#${moved.get(attrs.href.slice(1))}`;
    if (moved.has(attrs['data-ref'])) attrs['data-ref'] = moved.get(attrs['data-ref']);
  });
}
