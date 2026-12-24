// Diagrams of an imported page: boxes joined by arrows, from what the page says to shapes on the slide. No DOM here.
// A diagram is { nodes: [{ children, kind: 'box' | 'label', small }], links: [{ text, start, end, label } | null], axis: 'x' | 'y' }.
// links[i] goes from node i to node i + 1, with a head at its start, at its end or at both. In a `small` node, what comes after the first line describes it.
import { validateLecture } from './document.js';
import { nextLectureId } from './editor-state.js';
import { LECTURE_FONT_SIZES } from './font.js';
import { freeLectureGroup } from './group.js';
import { isLectureOnSlide } from './reading.js';
import { lectureLineLayout } from './shape.js';
import { isPlainTextBox } from './text.js';

const node = (tag, children = [], attrs = {}) => ({ tag, attrs, children });
const round = value => Math.round(value * 100) / 100 || 0;
const sum = values => values.reduce((total, value) => total + value, 0);

const heads = (axis, start, end) => Object.freeze({ axis, start, end });
const SIGNS = [
  ['→⇒⟶⟹➔➜➝➞➡', heads('x', false, true)], ['←⇐⟵⟸⬅', heads('x', true, false)], ['↔⇔⟷⟺⇄⇆⬌', heads('x', true, true)],
  ['↓⇓⬇', heads('y', false, true)], ['↑⇑⬆', heads('y', true, false)], ['↕⇕⬍', heads('y', true, true)],
];
const DASHES = /^[-–—─━=]+|[-–—─━=]+$/g;

/** What a text that is only an arrow points to, as { axis, start, end }, or null. */
export function lectureArrowOf(text) {
  const sign = text.replace(/[\s\uFE0E\uFE0F]/g, '');
  if (/^<?[-–—=]{1,4}>?$/.test(sign) && /[<>]/.test(sign)) return heads('x', sign[0] === '<', sign.at(-1) === '>');
  const bare = sign.replace(DASHES, '');
  return SIGNS.find(([signs]) => bare && [...bare].every(character => signs.includes(character)))?.[1] ?? null;
}

/** An arrow with words, as in "HTTP →": { signs, label }. */
export function splitLectureArrow(text) {
  const isSign = character => character === '\uFE0F' || SIGNS.some(([signs]) => signs.includes(character));
  const signs = [...text].filter(isSign).join('');
  return { signs, label: [...text].map(character => isSign(character) ? ' ' : character).join('').replace(/\s+/g, ' ').trim() };
}

/** The parts of a node: its lines before and after the first line break. */
function linesOf({ children, small }) {
  const at = small ? children.findIndex(({ tag }) => tag === 'br') : -1;
  return at === -1 ? [children, []] : [children.slice(0, at), children.slice(at + 1)];
}

/** The diagram as one line of text: Computador A (mensagem) → Rede → Computador B. */
export function lectureDiagramLine({ nodes, links }) {
  const flat = children => children.map(child => child.tag === 'br' ? ' ' : child);
  const pieces = nodes.flatMap((item, index) => {
    const [first, rest] = linesOf(item);
    const link = links[index - 1];
    const before = !index ? [] : link ? [link.label ? ` ${link.label} ${link.text} ` : ` ${link.text} `] : [' · '];
    return [...before, ...flat(first), ...(rest.length ? [' (', ...flat(rest), ')'] : [])];
  });
  const line = [];
  for (const piece of pieces) {
    if (typeof piece === 'string' && typeof line.at(-1) === 'string') line.push((line.pop() + piece).replace(/\s+/g, ' '));
    else line.push(piece);
  }
  return line;
}

/** Width of the objects of a slide, and the sizes of a drawing, in its units. */
const WIDTH = 874;
const LINK = 50;
const STEP = 44;
const DOWN = 36;
const SPACE = 14;
const CLEAR = 6;
const BOX = Object.freeze({ least: 120, most: 280, tall: 520, limit: 132 });
/** Space inside of a box, its smallest height and the space between two lines of boxes: as usual, and to fit in what is left of a slide. */
const LOOSE = Object.freeze({ pad: 12, height: 52, step: STEP });
const TIGHT = Object.freeze({ pad: 4, height: 36, step: DOWN });
/** Space above and below a drawing. The reading takes what is closer than this for a part of it. */
const APART = 20;
const LINE = 28;

const smaller = size => LECTURE_FONT_SIZES.findLast(value => value <= size * .8 && value >= 12) ?? 12;

/** The shapes of a diagram without their places. `size`: font size, or null for the one of the theme, which is `base`. */
function shapesOf({ nodes, links }, size, base) {
  const own = size ? { 'data-size': String(size) } : {};
  const small = smaller(size ?? base);
  return {
    nodes: nodes.map(item => {
      const [first, rest] = linesOf(item);
      const children = [...first, ...(rest.length ? [node('br'), node('span', rest, { 'data-size': String(small) })] : [])];
      return node('div', children, item.kind === 'label'
        ? { 'data-shape': 'box', 'data-fill': 'surface', 'data-stroke-style': 'none', 'data-size': String(small) }
        : { 'data-shape': 'box', 'data-fill': 'surface', 'data-stroke-width': '2', ...own });
    }),
    links: links.map(link => link && node('div', link.label ? [link.label] : [], {
      ...(link.label ? { 'data-size': String(small) } : { 'aria-label': link.text }), 'data-shape': 'arrow',
      ...(link.start ? { 'data-arrow-start': 'open' } : {}), ...(link.end ? {} : { 'data-arrow-end': 'none' }),
    })),
  };
}

const arrowBetween = (content, from, to) => {
  const { box, direction } = lectureLineLayout(from, to);
  return { content: node('div', content.children, { ...content.attrs, ...(direction === 'right' ? {} : { 'data-direction': direction }) }), layout: box };
};

/**
 * The words of a vertical arrow, which go beside it: over the line there is no room for them. `side`: where they are, 'left' or 'right'.
 * Returns { content, width, height }, or null when a word is wider than `most`.
 */
async function wordsBeside(link, side, most, measure) {
  const content = node('div', link.children, { 'data-align': side === 'right' ? 'left' : 'right', 'data-shape': 'box', 'data-stroke-style': 'none', 'data-size': link.attrs['data-size'] });
  const [[natural], [least]] = [await measure([content], 'max-content'), await measure([content], 'min-content')];
  if (least.width > most) return null;
  const width = Math.min(most, Math.ceil(natural.width));
  return { content, width, height: Math.ceil((await measure([content], width))[0].height), side };
}
/** An arrow at `x`, from `top` to `top + length`, with its words. */
const dropArrow = (link, words, x, top, length) => [
  arrowBetween(words ? { ...link, children: [] } : link, { x, y: top + CLEAR }, { x, y: top + length - CLEAR }),
  ...(words ? [{ content: words.content, layout: { x: words.side === 'right' ? x + SPACE : x - SPACE - words.width, y: top + (length - words.height) / 2, width: words.width, height: words.height } }] : []),
];
const lengthFor = (words, least) => Math.max(least, words ? words.height + 2 * CLEAR : 0);

/** From top to bottom. Returns { parts, width, height }, with the parts in the order in which they are read, or null when some word does not fit. */
async function drawDown(diagram, { base, measure }) {
  const { nodes, links } = shapesOf(diagram, null, base);
  const [natural, least] = [await measure(nodes, 'max-content'), await measure(nodes, 'min-content')];
  const width = Math.min(BOX.tall, Math.max(BOX.least * 1.5, ...natural.map(item => Math.ceil(item.width) + 2 * LOOSE.pad)));
  if (least.some(item => item.width > width)) return null;
  const heights = (await measure(nodes, width)).map((item, index) => Math.ceil(item.height) + (diagram.nodes[index].kind === 'box' ? LOOSE.pad : 0));
  const parts = [];
  let y = 0;
  for (const [index, content] of nodes.entries()) {
    const height = Math.max(heights[index], diagram.nodes[index].kind === 'box' ? LOOSE.height : 0);
    parts.push({ content, layout: { x: 0, y, width, height } });
    y += height;
    if (index === nodes.length - 1) break;
    const link = links[index];
    const words = link?.children.length ? await wordsBeside(link, 'right', WIDTH / 2 - SPACE, measure) : null;
    if (link?.children.length && !words) return null;
    const length = link ? lengthFor(words, DOWN) : SPACE;
    if (link) parts.push(...dropArrow(link, words, width / 2, y, length));
    y += length;
  }
  return { parts, width, height: y };
}

/**
 * From left to right in one line. A sequence that does not fit comes back in the next line, from right to left, so that every arrow joins two neighbors.
 * `wanted`: width of the boxes, to repeat the one of another diagram. `tight`: the lowest drawing, with small letters and little space.
 * Returns { parts, width, height, box }, or null when some word does not fit.
 */
async function drawAcross(diagram, { base, measure }, { wanted = 0, tight = false } = {}) {
  const count = diagram.nodes.length;
  const { pad, height: lowest, step } = tight ? TIGHT : LOOSE;
  const sizes = [...(tight ? [] : [null]), ...[18, 16, 14].slice(tight ? 1 : 0).filter(size => size < base)];
  const columnsOf = [...new Set(Array.from({ length: count }, (_, index) => Math.ceil(count / (index + 1))))].filter(columns => columns > 1);
  const known = new Map();
  let best = null;
  for (const columns of columnsOf) for (const size of sizes) {
    if (!known.has(size)) {
      const shapes = shapesOf(diagram, size, base);
      const drawn = shapes.links.filter(Boolean);
      const [natural, least, named] = await Promise.all([measure(shapes.nodes, 'max-content'), measure(shapes.nodes, 'min-content'), measure(drawn, 'max-content')]);
      const lengths = shapes.links.map(link => !link ? SPACE : link.children.length ? Math.max(LINK, Math.ceil(named[drawn.indexOf(link)].width) + LINK - 2 * CLEAR) : LINK);
      known.set(size, { shapes, natural: natural.map(item => Math.ceil(item.width)), least: Math.max(...least.map(item => Math.ceil(item.width))), lengths });
    }
    const { shapes, natural, least, lengths } = known.get(size);
    const single = columns === count;
    // The arrow after the last box of a line goes down.
    const turns = index => !single && (index + 1) % columns === 0;
    const gap = Math.max(...lengths.filter((_, index) => !turns(index)));
    // In one line, a label is only as wide as its text. In several lines everything is in columns.
    const labels = natural.map((width, index) => single && diagram.nodes[index].kind === 'label' ? width : null);
    const boxes = single ? labels.filter(width => width === null).length : columns;
    const room = Math.floor((WIDTH - sum(labels.map(width => width ?? 0)) - (single ? sum(lengths) : gap * (columns - 1))) / boxes);
    const box = Math.min(room, BOX.most, Math.max(BOX.least, wanted, ...natural.map((width, index) => labels[index] === null ? width + pad : 0)));
    if (box < least) continue;
    const widths = labels.map(width => width ?? box);
    const width = single ? sum(widths) + sum(lengths) : columns * box + (columns - 1) * gap;
    const measured = await Promise.all(shapes.nodes.map(async (content, index) => (await measure([content], widths[index]))[0]));
    const heights = measured.map((item, index) => diagram.nodes[index].kind === 'label' ? Math.ceil(item.height) : Math.max(lowest, Math.ceil(item.height) + pad));
    if (Math.max(...heights) > BOX.limit && (columns > 2 || size !== sizes.at(-1))) continue;
    const words = await Promise.all(shapes.links.map((link, index) => link?.children.length && turns(index)
      ? wordsBeside(link, Math.floor(index / columns) % 2 ? 'right' : 'left', width - box / 2 - SPACE, measure) : null));
    if (words.some((item, index) => !item && turns(index) && shapes.links[index]?.children.length)) continue;

    const places = [];
    let y = 0;
    for (let start = 0; start < count; start += columns) {
      const row = Array.from({ length: Math.min(columns, count - start) }, (_, index) => start + index);
      const tall = Math.max(...row.map(index => heights[index]));
      let x = 0;
      for (const index of row) {
        // The boxes of a line have the same height.
        const height = diagram.nodes[index].kind === 'label' ? heights[index] : tall;
        places[index] = { x, y: y + (tall - height) / 2, width: widths[index], height, row: start / columns };
        x += widths[index] + (single ? lengths[index] : gap);
      }
      y += tall + (start + columns < count ? lengthFor(words[start + columns - 1], step) : 0);
    }
    if (best && best.height <= y) continue;
    for (const place of places) if (place.row % 2) place.x = width - place.x - place.width;
    const parts = places.flatMap(({ row, ...layout }, index) => {
      const own = { content: shapes.nodes[index], layout };
      const [link, next] = [shapes.links[index], places[index + 1]];
      if (!link) return [own];
      if (next.row !== row) return [own, ...dropArrow(link, words[index], layout.x + layout.width / 2, layout.y + layout.height, next.y - layout.y - layout.height)];
      const middle = layout.y + layout.height / 2;
      const [from, to] = next.x > layout.x ? [layout.x + layout.width + CLEAR, next.x - CLEAR] : [layout.x - CLEAR, next.x + next.width + CLEAR];
      return [own, arrowBetween(link, { x: from, y: middle }, { x: to, y: middle })];
    });
    best = { parts, width, height: y, box };
    if (!tight) return best;
  }
  return best;
}

/** An image of another file has no known size here. */
const isLinkedImage = content => typeof content !== 'string' && ((content.tag === 'img' && !content.attrs.src.startsWith('data:')) || content.children.some(isLinkedImage));

/**
 * The drawing of each diagram of a slide and the size of its other objects, one below the other: { places, tall }, or null to keep the lines.
 * A drawing is never what makes a slide taller than the screen. `tall`: the texts already do that, also with the diagrams as lines.
 */
async function planSlide(objects, diagrams, ruler) {
  const { spacing, room } = ruler;
  const measured = await ruler.measure(objects.map(({ content }) => content), WIDTH);
  const sizes = new Map(objects.map(({ id }, index) => [id, { width: measured[index].width, height: Math.ceil(measured[index].height) }]));
  const others = objects.filter(({ id }) => !diagrams.has(id));
  const drawn = objects.filter(({ id }) => diagrams.has(id));
  const gapAfter = (index, plan) => plan.has(objects[index].id) || plan.has(objects[index + 1].id) ? APART : spacing;
  const heightOf = plan => sum(objects.map(({ id }, index) => (plan.get(id) ?? sizes.get(id)).height + (index < objects.length - 1 ? gapAfter(index, plan) : 0)));

  const planOf = async ({ across = false, tight = false }) => {
    const draw = (id, wanted) => diagrams.get(id).axis === 'y' && !across ? drawDown(diagrams.get(id), ruler) : drawAcross(diagrams.get(id), ruler, { wanted, tight });
    const plan = new Map();
    for (const { id } of drawn) plan.set(id, await draw(id));
    if (![...plan.values()].every(Boolean)) return null;
    // Diagrams with the same number of boxes, one below the other, are in line.
    for (const { id } of drawn) {
      const alike = drawn.filter(other => plan.get(other.id).box && diagrams.get(other.id).nodes.length === diagrams.get(id).nodes.length);
      const box = Math.max(...alike.map(other => plan.get(other.id).box));
      if (plan.get(id).box < box) plan.set(id, await draw(id, box) ?? plan.get(id));
    }
    return plan;
  };
  // As the page has it, then from left to right, because a slide is wider than it is tall, and at last with small letters.
  const ways = [{}, ...(drawn.some(({ id }) => diagrams.get(id).axis === 'y') ? [{ across: true }] : []), { across: true, tight: true }];
  let plan = null;
  const over = [];
  for (const way of ways) {
    const next = await planOf(way);
    if (next && heightOf(next) <= room) { plan = next; break; }
    if (next && [...next.values()].every(({ height }) => height <= room)) over.push({ plan: next, height: heightOf(next), tight: !!way.tight });
  }
  const tall = !plan;
  if (tall) {
    if (heightOf(new Map()) <= room || !over.length) return null;
    ({ plan } = over.sort((a, b) => a.tight - b.tight || a.height - b.height)[0]);
  }
  // What is left at the end of the slide is shared among the texts: on another computer the same text can need one more line.
  const texts = others.filter(({ content }) => isPlainTextBox(content) || content.tag === 'blockquote');
  const spare = Math.min(LINE, Math.max(0, Math.floor((room - heightOf(plan)) / texts.length)));
  if (texts.length) for (const { id } of texts) sizes.get(id).height += spare;
  let y = 0;
  const places = objects.map(({ id }, index) => {
    const at = { id, y, drawing: plan.get(id), size: sizes.get(id) };
    y += (at.drawing ?? at.size).height + (index < objects.length - 1 ? gapAfter(index, plan) : 0);
    return at;
  });
  return { places, tall };
}

/**
 * Draws the diagrams of an imported lesson, given by the importer as { lesson, report, diagrams }, with `diagrams` from the id of the object
 * that has the line of text to the diagram. Returns the same result with shapes in the place of the lines.
 *
 * A shape takes no space in the flow of a slide, so all the objects of a slide with a diagram get a place. `openRuler(slide)` gives
 * { base, spacing, room, measure(contents, width) }: the font size and the spacing of the theme, the height below the title, and the sizes that
 * contents have in a width, in the units of the slide. A slide keeps the lines when it has an image of another file, when a word does not fit in
 * its box and when only the drawing would make it taller than the screen.
 */
export async function drawLectureDiagrams({ lesson, report, diagrams, ...rest }, openRuler) {
  const next = structuredClone(lesson);
  const done = new Map();
  for (const [at, slide] of next.slides.entries()) {
    const objects = slide.objects.filter(isLectureOnSlide);
    if (!objects.some(({ id }) => diagrams.has(id)) || objects.some(({ content }) => isLinkedImage(content))) continue;
    const ruler = await openRuler(slide);
    let plan;
    try { plan = await planSlide(objects, diagrams, ruler); } finally { ruler.close?.(); }
    if (!plan) continue;
    for (const { id, y, drawing, size } of plan.places) {
      const index = slide.objects.findIndex(object => object.id === id);
      const object = slide.objects[index];
      if (!drawing) {
        object.layout = { x: 0, y: round(y), width: Math.ceil(size.width), height: size.height, layer: 0 };
        continue;
      }
      const group = freeLectureGroup(slide.objects);
      const left = (WIDTH - drawing.width) / 2;
      const ids = [id];
      const shapes = structuredClone(drawing.parts).map(({ content, layout }, part) => {
        // The first one keeps the id, which a link can point to.
        if (part) ids.push(nextLectureId(next, content.attrs['data-shape'] === 'arrow' ? 'seta' : 'forma', ids));
        return { id: ids[part], content, group, layout: { x: round(left + layout.x), y: round(y + layout.y), width: round(layout.width), height: round(layout.height), layer: 0 } };
      });
      slide.objects.splice(index, 1, ...shapes);
    }
    done.set(at, plan.tall ? 'diagram-tall' : 'diagram');
  }
  return {
    ...rest, lesson: validateLecture(next), diagrams,
    report: report.map(item => item.code === 'diagram-line' && done.has(item.slide) ? { ...item, code: done.get(item.slide) } : item),
  };
}
