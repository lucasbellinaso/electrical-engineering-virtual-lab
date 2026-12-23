// Font, size and alignment of a text: closed lists, kept as data in the lesson. The CSS is written here and nowhere else.
// Only fonts of the computer are used. Each name brings free fonts with the same measures, common in Linux, and a generic one.
import { LECTURE_THEME_FONTS } from './theme.js';

export const LECTURE_FONTS = Object.freeze({
  ...LECTURE_THEME_FONTS,
  arial: 'Arial, "Liberation Sans", Arimo, Helvetica, sans-serif',
  calibri: 'Calibri, Carlito, "Segoe UI", "Liberation Sans", sans-serif',
  verdana: 'Verdana, "DejaVu Sans", Geneva, sans-serif',
  'trebuchet-ms': '"Trebuchet MS", "Fira Sans", "Liberation Sans", sans-serif',
  'times-new-roman': '"Times New Roman", "Liberation Serif", Tinos, Times, serif',
  georgia: 'Georgia, Gelasio, "DejaVu Serif", serif',
  cambria: 'Cambria, Caladea, "Liberation Serif", serif',
  'courier-new': '"Courier New", "Liberation Mono", Cousine, Courier, monospace',
});
/** Units of the 960 x 540 slide, which are the points of a widescreen slide in PowerPoint. */
export const LECTURE_FONT_SIZES = Object.freeze([10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 66, 72, 80, 88, 96]);
export const LECTURE_FONT_KEYS = Object.freeze(['font', 'size']);
export const LECTURE_FONT_ATTRIBUTES = Object.freeze(LECTURE_FONT_KEYS.map(key => `data-${key}`));
export const LECTURE_ALIGNMENTS = Object.freeze(['left', 'center', 'right', 'justify']);
export const LECTURE_STYLE_ATTRIBUTES = Object.freeze([...LECTURE_FONT_ATTRIBUTES, 'data-align']);
/** A font of its own, for all the text inside: in an object, a cell, a caption or the title. `span` is for a part of a line. */
const FONT_OWNERS = ['aside', 'blockquote', 'caption', 'div', 'figcaption', 'figure', 'h2', 'span', 'table', 'td', 'th'];
/** The alignment is of each block or cell. In a `div` it is the label of a shape: a text box aligns its blocks. */
const ALIGNED = ['caption', 'div', 'figcaption', 'h2', 'h3', 'li', 'p', 'td', 'th'];
export const lectureStyleAttributes = tag => [...(FONT_OWNERS.includes(tag) ? LECTURE_FONT_ATTRIBUTES : []), ...(ALIGNED.includes(tag) ? ['data-align'] : [])];

const VALUES = { font: Object.keys(LECTURE_FONTS), size: LECTURE_FONT_SIZES.map(String), align: LECTURE_ALIGNMENTS };
export const isLectureStyleValue = (key, value) => VALUES[key].includes(value);

/** Returns null or { name, message } for the first invalid attribute. */
export function lectureStyleProblem(attrs) {
  for (const [key, values] of Object.entries(VALUES)) {
    const name = `data-${key}`;
    if (Object.hasOwn(attrs, name) && !values.includes(attrs[name])) return { name, message: `Use ${values.join(', ')}.` };
  }
  return null;
}

/** Style of a node, as { font?, size?, align? }. */
export const readLectureStyle = ({ attrs }) => Object.fromEntries(Object.keys(VALUES).filter(key => attrs[`data-${key}`]).map(key => [key, attrs[`data-${key}`]]));
export function writeLectureStyle(content, values) {
  for (const key of Object.keys(VALUES)) {
    if (values[key]) content.attrs[`data-${key}`] = values[key];
    else delete content.attrs[`data-${key}`];
  }
}

export const LECTURE_STYLE_RULES = [
  ...Object.entries(LECTURE_FONTS).map(([name, family]) => `:is(.sheet, main) [data-font="${name}"] { font-family: ${family} !important; }`),
  ...LECTURE_FONT_SIZES.map(size => `:is(.sheet, main) [data-size="${size}"] { font-size: ${size}px !important; }`),
  ...LECTURE_ALIGNMENTS.map(align => `:is(.sheet, main) [data-align="${align}"] { text-align: ${align} !important; }`),
  // The markers go with the text.
  '.object-content li:is([data-align="center"], [data-align="right"]) { list-style-position: inside; }',
  '.object-content li:is([data-align="left"], [data-align="justify"]) { list-style-position: outside; }',
  '.object-content [data-shape][data-align] > .shape-label { flex: 1; }',
].join('\n');
