// Catalog of slide layouts: only data. A layout says where the areas of a slide are and what each one is for.
// Colors, fonts and backgrounds belong to the theme (theme.js), which never appears here: any theme works with any layout.
// The boxes are in units of the 960 x 540 slide. A new layout is one more entry, without code of its own.

/** Top left of the space of the objects in a slide with a layout: the padding of the sheet (stage-style.js). */
export const LECTURE_LAYOUT_ORIGIN = Object.freeze({ x: 43, y: 38 });

/** What an area is for: prefix of the ids, block of the empty text box and contents that it offers when empty. */
export const LECTURE_AREA_ROLES = Object.freeze({
  subtitle: Object.freeze({ prefix: 'subtitulo', tag: 'p', offers: Object.freeze([]) }),
  heading: Object.freeze({ prefix: 'cabecalho', tag: 'h3', offers: Object.freeze([]) }),
  // Tables and charts join this list when the editor can insert them.
  content: Object.freeze({ prefix: 'conteudo', tag: 'p', offers: Object.freeze(['text', 'list', 'equation', 'code', 'image', 'app']) }),
});

const box = (x, y, width, height) => Object.freeze({ x, y, width, height });
const area = (role, ...place) => Object.freeze({ role, box: box(...place) });
const layout = (title, areas = [], extra = {}) => Object.freeze({ title, areas: Object.freeze(areas), ...extra });
const TOP = box(43, 20, 874, 92);

/**
 * `title`: box of the title, or null. `areas`: in reading order.
 * `rest`: place for contents that have no area, in a layout without a content area. Without it they stay where they are.
 */
export const LECTURE_LAYOUTS = Object.freeze({
  cover: layout(box(80, 96, 800, 150), [area('subtitle', 130, 258, 700, 84)], { rest: box(130, 352, 700, 148) }),
  'title-only': layout(TOP),
  'title-content': layout(TOP, [area('content', 43, 124, 874, 376)]),
  'two-columns': layout(TOP, [area('content', 43, 124, 425, 376), area('content', 492, 124, 425, 376)]),
  comparison: layout(TOP, [
    area('heading', 43, 124, 425, 44), area('content', 43, 176, 425, 324),
    area('heading', 492, 124, 425, 44), area('content', 492, 176, 425, 324),
  ]),
  blank: layout(null),
});
/** Place of a title in a layout without one. */
export const LECTURE_TITLE_BOX = TOP;

const canBeEmpty = ({ tag, attrs }) => tag === 'pre' || tag === 'blockquote' || (tag === 'div' && attrs['data-role'] === 'text');
// A reference has no children: its text is worked out, and it is content of the area.
const hasText = node => typeof node === 'string' ? !!node.trim() : Object.hasOwn(node.attrs, 'data-ref') || node.children.some(hasText);

/** An area without content. It is only a help of the editor: the lesson never shows it. */
export function isLecturePlaceholder({ area: role, content }) {
  return role !== undefined && canBeEmpty(content) && !hasText(content);
}

/**
 * True when some object of the slide is in the flow. Then the placed objects also keep their natural space there, as in a slide
 * without a layout. With everything placed nobody needs that space, and it would only make the slide taller.
 */
export function lectureHasFlow({ layout, objects }) {
  return !layout || objects.some(object => !object.layout && object.content.tag !== 'aside' && object.show !== 'reading' && !isLecturePlaceholder(object));
}

/** A box of the catalog as the layout of an object or of the title. */
export function lectureLayoutBox({ x, y, width, height }, layer = 0) {
  return { x: x - LECTURE_LAYOUT_ORIGIN.x, y: y - LECTURE_LAYOUT_ORIGIN.y, width, height, layer };
}
