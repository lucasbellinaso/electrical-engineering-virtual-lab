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
/** Colors of a text: the ones of the theme, which follow it, and fixed ones that are legible in light and in dark themes. */
export const LECTURE_TEXT_COLORS = Object.freeze({
  accent: 'var(--lecture-accent)', heading: 'var(--lecture-heading)', muted: 'var(--lecture-muted)', red: '#d32f2f', orange: '#d9680b',
  green: '#2e8b45', teal: '#00838f', blue: '#1e6fd0', purple: '#8e44ad', gray: '#777777', black: '#111111', white: '#ffffff',
});
/** Highlighters. They are light, so the text over them is dark also in a dark theme. */
export const LECTURE_HIGHLIGHTS = Object.freeze({ yellow: '#fff176', green: '#b9f6ca', cyan: '#b2ebf2', pink: '#ffc1dd', orange: '#ffd59e', gray: '#dddddd' });
/** Lists of the font and size; the colors are chosen by swatches. */
export const LECTURE_FONT_LISTS = Object.freeze(['font', 'size']);
export const LECTURE_FONT_KEYS = Object.freeze([...LECTURE_FONT_LISTS, 'color', 'highlight']);
export const LECTURE_FONT_ATTRIBUTES = Object.freeze(LECTURE_FONT_KEYS.map(key => `data-${key}`));
export const LECTURE_ALIGNMENTS = Object.freeze(['left', 'center', 'right', 'justify']);
export const LECTURE_STYLE_ATTRIBUTES = Object.freeze([...LECTURE_FONT_ATTRIBUTES, 'data-align']);
/** A font of its own, for all the text inside: in an object, a cell, a caption or the title. `span` is for a part of a line. */
const FONT_OWNERS = ['aside', 'blockquote', 'caption', 'div', 'figcaption', 'figure', 'h2', 'span', 'table', 'td', 'th'];
/** The alignment is of each block or cell. In a `div` it is the label of a shape: a text box aligns its blocks. */
const ALIGNED = ['caption', 'div', 'figcaption', 'h2', 'h3', 'li', 'p', 'td', 'th'];
/** Space between the lines, and where the text is in the height of its box: of a text box or of the text of a shape. */
export const LECTURE_SPACINGS = Object.freeze(['1', '1.15', '1.5', '2']);
export const LECTURE_VERTICAL_PLACES = Object.freeze(['top', 'middle', 'bottom']);
const BOX_VALUES = { spacing: LECTURE_SPACINGS, valign: LECTURE_VERTICAL_PLACES };
export const LECTURE_BOX_ATTRIBUTES = Object.keys(BOX_VALUES).map(key => `data-${key}`);
// A highlighter marks a part of a line, never a whole box.
export const lectureStyleAttributes = tag => [...(FONT_OWNERS.includes(tag) ? LECTURE_FONT_ATTRIBUTES.filter(name => tag === 'span' || name !== 'data-highlight') : []), ...(ALIGNED.includes(tag) ? ['data-align'] : []), ...(tag === 'div' ? LECTURE_BOX_ATTRIBUTES : [])];

const VALUES = {
  font: Object.keys(LECTURE_FONTS), size: LECTURE_FONT_SIZES.map(String), color: Object.keys(LECTURE_TEXT_COLORS),
  highlight: Object.keys(LECTURE_HIGHLIGHTS), align: LECTURE_ALIGNMENTS,
};
export const isLectureStyleValue = (key, value) => VALUES[key].includes(value);

/** Returns null or { name, message } for the first invalid attribute. */
export function lectureStyleProblem(attrs, tag) {
  // A cell has a data-valign of its own, which the table checks.
  for (const [key, values] of Object.entries(tag === 'div' ? { ...VALUES, ...BOX_VALUES } : VALUES)) {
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
  ...Object.entries(LECTURE_TEXT_COLORS).map(([name, color]) => `:is(.sheet, main) [data-color="${name}"] { color: ${color} !important; }`),
  ...Object.entries(LECTURE_HIGHLIGHTS).map(([name, color]) => `:is(.sheet, main) span[data-highlight="${name}"] { background-color: ${color}; }`),
  // A link takes the color of the nearest text around it that has one, so the order of the rules above does not matter.
  ':is(.sheet, main) :is([data-color], [data-highlight]) a:not([data-color]) { color: inherit !important; }',
  // Over a highlighter the text is dark, unless a color was chosen for it.
  ':is(.sheet, main) span[data-highlight]:not([data-color]) { color: #111111; }',
  ...LECTURE_ALIGNMENTS.map(align => `:is(.sheet, main) [data-align="${align}"] { text-align: ${align} !important; }`),
  ...LECTURE_SPACINGS.map(value => `:is(.sheet, main) [data-spacing="${value}"], :is(.sheet, main) [data-spacing="${value}"] :is(p, li, h3) { line-height: ${value} !important; }`),
  // A box lower than its text keeps the start of it in view.
  '.object-content > [data-role="text"]:is([data-valign="middle"], [data-valign="bottom"]) { display: flex; flex-direction: column; height: 100%; justify-content: safe center; }',
  '.object-content > [data-role="text"][data-valign="bottom"] { justify-content: safe flex-end; }',
  '.object-content [data-shape][data-valign="top"] { align-items: flex-start; }',
  '.object-content [data-shape][data-valign="bottom"] { align-items: flex-end; }',
  // The markers go with the text.
  '.object-content li:is([data-align="center"], [data-align="right"]) { list-style-position: inside; }',
  '.object-content li:is([data-align="left"], [data-align="justify"]) { list-style-position: outside; }',
  '.object-content [data-shape][data-align] > .shape-label { flex: 1; }',
].join('\n');
