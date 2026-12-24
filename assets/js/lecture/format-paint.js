// Format painter: what an object looks like, taken to another one. Only looks: never its text, shape, size or place.
import { setLectureAlign, lectureAlignOf, setLectureFont, lectureFontOf } from './rich-text.js';
import { isLectureLine, isLectureShape, lectureShapeProblem } from './shape.js';

const SHAPE_LOOKS = ['stroke', 'fill', 'stroke-width', 'stroke-style', 'opacity', 'arrow-start', 'arrow-end'];
const TEXT_LOOKS = ['font', 'size', 'color'];
const BOX_LOOKS = ['spacing', 'valign'];

// Where the text stays when the object does not say: the default of a shape is not the one of a text box.
const plainValign = content => isLectureShape(content) ? 'middle' : 'top';

const takesText = content => !['img', 'pre'].includes(content.tag) && !content.attrs['data-app'];
const takesBox = content => content.tag === 'div' && (isLectureShape(content) || content.attrs['data-role'] === 'text');

/** The looks of an object, a cell or a title, as { shape, text }, or null when there is nothing to take from it. */
export function pickLectureFormat(content) {
  const shape = isLectureShape(content) ? Object.fromEntries(SHAPE_LOOKS.map(name => [name, content.attrs[`data-${name}`] ?? null])) : null;
  // A shape without words has no text to copy.
  const text = takesText(content) && (!shape || content.children.length) ? {
    ...Object.fromEntries(TEXT_LOOKS.map(key => [key, lectureFontOf(content, key)])),
    align: lectureAlignOf(content) ?? null,
    box: takesBox(content) ? Object.fromEntries(BOX_LOOKS.map(name => [name, content.attrs[`data-${name}`] ?? (name === 'valign' ? plainValign(content) : null)])) : null,
  } : null;
  return shape || text ? { shape, text } : null;
}

/** Gives to `content` what it can take of a copied format. A mixture in the source (null) leaves the target as it is. */
export function paintLectureFormat(content, { shape, text }) {
  if (shape && isLectureShape(content)) {
    for (const [name, value] of Object.entries(shape)) {
      const key = `data-${name}`;
      // A line has no fill.
      if (name === 'fill' && isLectureLine(content.attrs['data-shape'])) continue;
      const before = content.attrs[key];
      if (value === null) delete content.attrs[key];
      else content.attrs[key] = value;
      // A box has no arrow ends: what the shape does not take stays as it was.
      if (lectureShapeProblem(content.attrs)) {
        if (before === undefined) delete content.attrs[key];
        else content.attrs[key] = before;
      }
    }
  }
  if (!text || !takesText(content)) return;
  for (const key of TEXT_LOOKS) if (text[key] !== null) setLectureFont(content, key, text[key]);
  if (text.align) setLectureAlign(content, text.align);
  if (text.box && takesBox(content)) for (const [name, value] of Object.entries(text.box)) {
    if (value === null || (name === 'valign' && value === plainValign(content))) delete content.attrs[`data-${name}`];
    else content.attrs[`data-${name}`] = value;
  }
}
