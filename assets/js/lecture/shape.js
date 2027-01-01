// Shapes and arrows of a lesson: <div data-shape="box" ...>label</div>, placed by the layout of the object.
// Names and defaults follow the drawings of the EEVL Canvas (editor/drawing.js).
import { annotationArrowHead } from '../annotations/geometry.js?v=1.1.183';
import { isLectureColor, LECTURE_FILL_COLORS, lectureInkOver } from './fill.js';

const ENDS = Object.freeze(['none', 'open', 'closed', 'dot']);
export const LECTURE_SHAPE_COLORS = LECTURE_FILL_COLORS;
const DIRECTIONS = Object.freeze(['right', 'left', 'down', 'up', 'right-down', 'right-up', 'left-down', 'left-up']);
export const LECTURE_SHAPE_OPTIONS = Object.freeze({
  shape: Object.freeze(['box', 'ellipse', 'diamond', 'parallelogram', 'trapezoid', 'triangle', 'right-triangle', 'block-arrow', 'double-arrow', 'quad-arrow', 'chevron', 'arrow', 'line']),
  direction: DIRECTIONS,
  'stroke-style': Object.freeze(['solid', 'dashed', 'dotted', 'none']),
  'arrow-start': ENDS,
  'arrow-end': ENDS,
});
export const LECTURE_SHAPE_RANGES = Object.freeze({
  'stroke-width': Object.freeze([1, 32]), 'corner-radius': Object.freeze([0, 256]), opacity: Object.freeze([0, 1]),
  shaft: Object.freeze([.05, 1]), head: Object.freeze([.05, 2]),
});
/** The proportions of a block arrow that can be changed. Without the attribute each shape keeps its own. */
export const LECTURE_SHAPE_ADJUSTMENTS = Object.freeze({
  'block-arrow': Object.freeze(['shaft', 'head']), 'double-arrow': Object.freeze(['shaft', 'head']),
  'quad-arrow': Object.freeze(['shaft', 'head']), chevron: Object.freeze(['head']),
});
export const LECTURE_SHAPE_DEFAULTS = Object.freeze({
  direction: 'right', stroke: 'accent', fill: 'none', 'stroke-width': '3', 'stroke-style': 'solid',
  'arrow-start': 'none', 'arrow-end': 'open', 'corner-radius': '8', opacity: '1',
});
export const LECTURE_SHAPE_ATTRIBUTES = Object.freeze(['shape', 'shaft', 'head', ...Object.keys(LECTURE_SHAPE_DEFAULTS)].map(name => `data-${name}`));

/**
 * Where each shape can point to. The first one is what it does without data-direction. In a right triangle it is the corner of the
 * right angle, in a double arrow 'right' is horizontal and 'down' is vertical, in a parallelogram it is the side to which it leans, and in
 * a trapezoid it is the side of the short base.
 */
export const LECTURE_SHAPE_DIRECTIONS = Object.freeze({
  arrow: DIRECTIONS, line: DIRECTIONS, 'block-arrow': DIRECTIONS,
  triangle: Object.freeze(['up', 'right', 'down', 'left']),
  'right-triangle': Object.freeze(['left-down', 'right-down', 'left-up', 'right-up']),
  'double-arrow': Object.freeze(['right', 'down']),
  parallelogram: Object.freeze(['right', 'left']),
  trapezoid: Object.freeze(['up', 'down', 'left', 'right']),
  chevron: Object.freeze(['right', 'left', 'up', 'down']),
});
export const lectureShapeDirection = attrs => attrs['data-direction'] ?? LECTURE_SHAPE_DIRECTIONS[attrs['data-shape']]?.[0] ?? 'right';

/** Another shape in the same place, with the same colors. A direction that it does not have is left out. */
export function changeLectureShape(attrs, shape) {
  attrs['data-shape'] = shape;
  // The same number means another proportion in another shape.
  delete attrs['data-shaft'];
  delete attrs['data-head'];
  // Only lines and arrows hold on to objects.
  if (!isLectureLine(shape)) { delete attrs['data-from']; delete attrs['data-to']; }
  if (attrs['data-direction'] && !LECTURE_SHAPE_DIRECTIONS[shape]?.includes(attrs['data-direction'])) delete attrs['data-direction'];
}

export const isLectureShape = node => typeof node === 'object' && Object.hasOwn(node.attrs, 'data-shape');
export const isLectureLine = shape => shape === 'line' || shape === 'arrow';

/** Returns null or { name, message } for the first invalid attribute. */
export function lectureShapeProblem(attrs) {
  if (!Object.hasOwn(attrs, 'data-shape')) return { name: 'data-shape', message: 'O elemento div precisa de data-role="text" ou de data-shape.' };
  for (const [attribute, value] of Object.entries(attrs)) {
    if (!LECTURE_SHAPE_ATTRIBUTES.includes(attribute)) continue;
    const name = attribute.slice(5);
    const problem = message => ({ name: attribute, message });
    if (Object.hasOwn(LECTURE_SHAPE_OPTIONS, name)) {
      if (!LECTURE_SHAPE_OPTIONS[name].includes(value)) return problem(`Use ${LECTURE_SHAPE_OPTIONS[name].join(', ')}.`);
    } else if (Object.hasOwn(LECTURE_SHAPE_RANGES, name)) {
      const [low, high] = LECTURE_SHAPE_RANGES[name];
      if (!/^\d+(?:\.\d+)?$/.test(value) || Number(value) < low || Number(value) > high) return problem(`Use um número de ${low} a ${high}.`);
    } else if (!isLectureColor(value) && !(name === 'fill' && value === 'none')) {
      return problem(`Use uma cor do tema (${LECTURE_SHAPE_COLORS.join(', ')})${name === 'fill' ? ', none' : ''} ou #rrggbb.`);
    }
  }
  for (const name of ['data-from', 'data-to']) {
    if (!Object.hasOwn(attrs, name)) continue;
    if (!isLectureLine(attrs['data-shape']) || !/^\S+ (?:top|right|bottom|left)$/.test(attrs[name])) return { name, message: 'Só linhas e setas se prendem, a "objeto lado" (top, right, bottom ou left).' };
  }
  const directions = LECTURE_SHAPE_DIRECTIONS[attrs['data-shape']];
  if (directions && !directions.includes(lectureShapeDirection(attrs))) return { name: 'data-direction', message: `Use ${directions.join(', ')}.` };
  return null;
}

/** Ends of a line or arrow, in slide units. A straight line runs in the middle of its box. */
export function lectureLineEnds({ x, y, width, height }, direction = 'right') {
  const words = direction.split('-');
  const pair = (from, size, forward, backward) => words.includes(forward) ? [from, from + size]
    : words.includes(backward) ? [from + size, from] : [from + size / 2, from + size / 2];
  const [x1, x2] = pair(x, width, 'right', 'left');
  const [y1, y2] = pair(y, height, 'down', 'up');
  return [{ x: x1, y: y1 }, { x: x2, y: y2 }];
}

const THICKNESS = 16;
/** Box and direction of a line between two points. Returns null when they are the same. */
export function lectureLineLayout(start, end) {
  const axis = (from, to, forward, backward) => from === to
    ? { from: from - THICKNESS / 2, size: THICKNESS, word: '' }
    : { from: Math.min(from, to), size: Math.abs(to - from), word: to > from ? forward : backward };
  const horizontal = axis(start.x, end.x, 'right', 'left');
  const vertical = axis(start.y, end.y, 'down', 'up');
  const direction = [horizontal.word, vertical.word].filter(Boolean).join('-');
  return direction ? { box: { x: horizontal.from, y: vertical.from, width: horizontal.size, height: vertical.size }, direction } : null;
}

/**
 * Outline of a shape with straight sides, in a box of width x height: { points, text }, or null for the others.
 * `text` is the box of the label, [left, top, right, bottom]. `shaft` and `head` are the adjustments of a block arrow.
 * Its source is embedded in the saved file: it must not use anything outside its own body.
 */
export function lectureShapeOutline(shape, direction, width, height, { shaft = null, head: tip = null } = {}) {
  const mirror = (points, back, over) => points.map(([x, y]) => [back ? width - x : x, over ? height - y : y]);
  const boxOf = ([[x1, y1], [x2, y2]]) => [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)];
  if (shape === 'diamond') {
    return { points: [[width / 2, 0], [width, height / 2], [width / 2, height], [0, height / 2]], text: [width / 4, height / 4, 3 * width / 4, 3 * height / 4] };
  }
  if (shape === 'quad-arrow') {
    const side = Math.min(width, height);
    const wing = side * .26;
    const half = shaft === null ? side * .14 : wing * shaft;
    const head = tip === null ? side * .22 : Math.max(0, Math.min(side / 2 - wing, side * .22 * tip / .6));
    const [x, y] = [width / 2, height / 2];
    return { points: [
      [x - half, y - half], [x - half, head], [x - wing, head], [x, 0], [x + wing, head], [x + half, head], [x + half, y - half],
      [width - head, y - half], [width - head, y - wing], [width, y], [width - head, y + wing], [width - head, y + half], [x + half, y + half],
      [x + half, height - head], [x + wing, height - head], [x, height], [x - wing, height - head], [x - half, height - head], [x - half, y + half],
      [head, y + half], [head, y + wing], [0, y], [head, y - wing], [head, y - half],
    ], text: [head, y - half, width - head, y + half] };
  }
  const words = direction.split('-');
  if (shape === 'parallelogram') {
    const lean = Math.min(height * .5, width * .3);
    return { points: mirror([[lean, 0], [width, 0], [width - lean, height], [0, height]], direction === 'left'), text: [lean, 0, width - lean, height] };
  }
  if (shape === 'right-triangle') {
    const turned = points => mirror(points, words.includes('right'), words.includes('up'));
    return { points: turned([[0, height], [0, 0], [width, height]]), text: boxOf(turned([[0, height / 2], [width / 2, height]])) };
  }
  if (shape === 'block-arrow' && words.length === 2) {
    // From one corner to the other: drawn to the right and down.
    const head = tip === null ? .62 : Math.min(.9, .62 * tip / .6);
    const half = Math.min(head / 2, shaft === null ? .14 : .28 * shaft);
    const points = [[1, 1 - head], [1, 1], [1 - head, 1], [1 - head / 2 - half, 1 - head / 2 + half], [0, 2 * half], [2 * half, 0], [1 - head / 2 + half, 1 - head / 2 - half]]
      .map(([x, y]) => [x * width, y * height]);
    return { points: mirror(points, words.includes('left'), words.includes('up')), text: [width / 4, height / 4, 3 * width / 4, 3 * height / 4] };
  }
  // The others are drawn to the right, along the length, and then turned.
  const upright = direction === 'up' || direction === 'down';
  const [length, breadth] = upright ? [height, width] : [width, height];
  const turn = points => mirror(points.map(([along, across]) => upright ? [across, along] : [along, across]), direction === 'left', direction === 'up');
  const half = breadth / 2;
  if (shape === 'triangle') return { points: turn([[0, 0], [length, half], [0, breadth]]), text: boxOf(turn([[0, breadth / 4], [length / 2, 3 * breadth / 4]])) };
  if (shape === 'trapezoid') {
    const slope = Math.min(length * .5, breadth * .25);
    return { points: turn([[0, 0], [length, slope], [length, breadth - slope], [0, breadth]]), text: boxOf(turn([[0, slope], [length, breadth - slope]])) };
  }
  if (shape === 'chevron') {
    const notch = tip === null ? Math.min(breadth, length) * .4 : Math.min(breadth * tip, length * .9);
    return { points: turn([[0, 0], [length - notch, 0], [length, half], [length - notch, breadth], [0, breadth], [notch, half]]), text: boxOf(turn([[notch, 0], [length - notch, breadth]])) };
  }
  if (shape === 'block-arrow') {
    const neck = length - (tip === null ? Math.min(breadth, length) * .6 : Math.min(breadth * tip, length));
    const side = shaft === null ? breadth / 4 : breadth * (1 - shaft) / 2;
    return { points: turn([[0, side], [neck, side], [neck, 0], [length, half], [neck, breadth], [neck, breadth - side], [0, breadth - side]]),
      text: boxOf(turn([[0, side], [(neck + length) / 2, breadth - side]])) };
  }
  if (shape === 'double-arrow') {
    const head = tip === null ? Math.min(breadth * .6, length * .35) : Math.min(breadth * tip, length / 2);
    const side = shaft === null ? breadth / 4 : breadth * (1 - shaft) / 2;
    return { points: turn([[0, half], [head, 0], [head, side], [length - head, side], [length - head, 0], [length, half],
      [length - head, breadth], [length - head, breadth - side], [head, breadth - side], [head, breadth]]), text: boxOf(turn([[head / 2, side], [length - head / 2, breadth - side]])) };
  }
  return null;
}

/**
 * The handles of the adjustments, in the box of the shape: [{ name, x, y, value(x, y) }].
 * `value` is the proportion that puts the handle at that point, and `max` the largest one that still changes the drawing.
 * A shape with no room inside of its stroke has no handles.
 */
export function lectureShapeGrips(attrs, width, height) {
  const shape = attrs['data-shape'];
  const names = LECTURE_SHAPE_ADJUSTMENTS[shape];
  if (!names) return [];
  const read = name => attrs[`data-${name}`] === undefined ? null : Number(attrs[`data-${name}`]);
  const direction = lectureShapeDirection(attrs);
  const words = direction.split('-');
  const inset = (attrs['data-stroke-style'] === 'none') ? 0 : Math.min(Number(attrs['data-stroke-width'] ?? 3) / 2, width / 2, height / 2);
  const [w, h] = [width - 2 * inset, height - 2 * inset];
  // Nothing to measure from: the proportions would be 0/0.
  if (!(w >= 1 && h >= 1)) return [];
  const { points } = lectureShapeOutline(shape, direction, w, h, { shaft: read('shaft'), head: read('head') });
  const grip = (name, [x, y], value, limit = Infinity) => {
    const [low, high] = LECTURE_SHAPE_RANGES[name];
    const max = Math.max(low, Math.ceil(Math.min(high, limit) * 100 - 1e-6) / 100);
    return { name, x: x + inset, y: y + inset, max,
      value: (atX, atY) => Math.round(Math.max(low, Math.min(max, value(atX - inset, atY - inset))) * 100) / 100 };
  };
  if (shape === 'quad-arrow') {
    const side = Math.min(w, h);
    return [grip('shaft', points[1], x => Math.abs(w / 2 - x) / (side * .26)), grip('head', points[2], (x, y) => y * .6 / (side * .22), (side / 2 - side * .26) * .6 / (side * .22))];
  }
  if (shape === 'block-arrow' && words.length === 2) {
    const down = y => words.includes('up') ? h - y : y;
    // The shaft is at most as wide as the head is long.
    const drawn = Math.min(.9, read('head') === null ? .62 : .62 * read('head') / .6);
    return [grip('shaft', points[4], (x, y) => down(y) / h / .56, drawn / .56), grip('head', points[0], (x, y) => (1 - down(y) / h) * .6 / .62, .9 * .6 / .62)];
  }
  // Back to the drawing to the right: the length from where it starts, and the breadth.
  const upright = direction === 'up' || direction === 'down';
  const [length, breadth] = upright ? [h, w] : [w, h];
  const along = (x, y) => direction === 'left' ? w - x : direction === 'up' ? h - y : upright ? y : x;
  const across = (x, y) => upright ? x : y;
  const thickness = (x, y) => Math.abs(breadth / 2 - across(x, y)) * 2 / breadth;
  if (shape === 'chevron') return [grip('head', points[1], (x, y) => (length - along(x, y)) / breadth, .9 * length / breadth)];
  if (shape === 'double-arrow') {
    const middle = [(points[2][0] + points[3][0]) / 2, (points[2][1] + points[3][1]) / 2];
    return [grip('shaft', middle, thickness), grip('head', points[1], (x, y) => along(x, y) / breadth, length / 2 / breadth)];
  }
  return [grip('shaft', points[0], thickness), grip('head', points[2], (x, y) => (length - along(x, y)) / breadth, length / breadth)];
}

/**
 * Draws a shape inside its element, for a box of width x height. Can be called again after a change of size.
 * `parts` are the functions of this drawing that are also used elsewhere: { arrowHead, outlineOf, inkOver }.
 * Its source is embedded in the saved file: it must not use anything outside its own body.
 */
export function drawLectureShape(element, width, height, { arrowHead, outlineOf, inkOver }) {
  const document = element.ownerDocument;
  const data = name => element.getAttribute(`data-${name}`);
  const color = value => value[0] === '#' ? value : `var(--lecture-${value})`;
  const make = (tag, attributes) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
    return node;
  };
  const shape = data('shape');
  const stroke = color(data('stroke') ?? 'accent');
  const fill = data('fill') ?? 'none';
  const weight = Number(data('stroke-width') ?? 3);
  const pattern = data('stroke-style') ?? 'solid';
  const opacity = Number(data('opacity') ?? 1);
  const svg = make('svg', { width, height, viewBox: `0 0 ${width} ${height}`, 'aria-hidden': 'true' });
  svg.style.setProperty('opacity', String(opacity));
  const paint = (node, inside, dashed = true) => {
    node.style.setProperty('fill', inside);
    node.style.setProperty('stroke', pattern === 'none' ? 'none' : stroke);
    for (const [name, value] of [['stroke-width', weight], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round']]) node.setAttribute(name, String(value));
    if (dashed && pattern === 'dashed') node.setAttribute('stroke-dasharray', `${3 * weight} ${2 * weight}`);
    if (dashed && pattern === 'dotted') node.setAttribute('stroke-dasharray', `0 ${2 * weight}`);
    svg.append(node);
  };
  const solid = shape !== 'arrow' && shape !== 'line';
  // The label stays inside the shape.
  let room = null;
  if (solid) {
    const inset = pattern === 'none' ? 0 : Math.min(weight / 2, width / 2, height / 2);
    const [w, h] = [width - 2 * inset, height - 2 * inset];
    const radius = Math.min(Number(data('corner-radius') ?? 8), w / 2, h / 2);
    // The shapes that do not point to the right by themselves.
    const adjust = name => data(name) === null ? null : Number(data(name));
    const drawn = outlineOf(shape, data('direction') ?? ({ triangle: 'up', trapezoid: 'up', 'right-triangle': 'left-down' }[shape] ?? 'right'), w, h,
      { shaft: adjust('shaft'), head: adjust('head') });
    room = drawn && [drawn.text[1] + inset, width - inset - drawn.text[2], height - inset - drawn.text[3], drawn.text[0] + inset];
    const path = drawn && `M ${drawn.points.map(point => point.map(value => Math.round((value + inset) * 100) / 100).join(' ')).join(' L ')} Z`;
    const outline = attributes => drawn ? make('path', { d: path, ...attributes }) : shape === 'box' ? make('rect', { x: inset, y: inset, width: w, height: h, rx: radius, ...attributes })
      : make('ellipse', { cx: width / 2, cy: height / 2, rx: w / 2, ry: h / 2, ...attributes });
    paint(outline({}), fill === 'none' ? 'none' : color(fill));
    // A thin line is hard to press: this one is wider and is not painted.
    svg.append(outline({ 'stroke-width': Math.max(16, weight), 'data-hit': '' }));
  } else {
    const words = (data('direction') ?? 'right').split('-');
    const pair = (size, forward, backward) => words.includes(forward) ? [0, size] : words.includes(backward) ? [size, 0] : [size / 2, size / 2];
    const [x1, x2] = pair(width, 'right', 'left');
    const [y1, y2] = pair(height, 'down', 'up');
    const start = { x: x1, y: y1 };
    const end = { x: x2, y: y2 };
    const hit = make('line', { x1, y1, x2, y2, 'stroke-width': Math.max(18, weight), 'data-hit': '' });
    svg.append(hit);
    paint(make('line', { x1, y1, x2, y2 }), 'none');
    const size = Math.min(Math.hypot(x2 - x1, y2 - y1) * .35, Math.max(12, 4 * weight));
    if (shape === 'arrow') for (const [from, tip, style] of [[end, start, data('arrow-start') ?? 'none'], [start, end, data('arrow-end') ?? 'open']]) {
      if (style === 'none') continue;
      if (style === 'dot') paint(make('circle', { cx: tip.x, cy: tip.y, r: Math.max(3, weight * 1.5) }), stroke, false);
      else {
        const [a, b] = arrowHead(from, tip, size);
        paint(make('path', { d: `M ${a.x} ${a.y} L ${tip.x} ${tip.y} L ${b.x} ${b.y}${style === 'closed' ? ' Z' : ''}` }), style === 'closed' ? stroke : 'none', false);
      }
    }
  }
  if (room) element.style.setProperty('padding', room.map(value => `${Math.round((value + 3) * 100) / 100}px`).join(' '));
  else element.style.removeProperty('padding');
  let label = element.querySelector(':scope > .shape-label');
  // Paragraphs and lists make the label a block.
  const blocks = !!element.querySelector(':scope > :is(p, h3, h4, h5, ul, ol)');
  if (!label && (blocks || element.textContent.trim())) {
    label = document.createElement(blocks ? 'div' : 'span');
    label.className = 'shape-label';
    label.append(...element.childNodes);
    element.append(label);
  }
  if (label) {
    // A colour chosen for the text wins over the one that goes with the fill.
    label.style.setProperty('color', element.hasAttribute('data-color') ? 'inherit' : solid && fill !== 'none' && opacity >= .6 ? inkOver(fill) : 'var(--lecture-text)');
  }
  element.querySelector(':scope > svg')?.remove();
  element.prepend(svg);
}

export const paintLectureShape = (element, width, height) => drawLectureShape(element, width, height,
  { arrowHead: annotationArrowHead, outlineOf: lectureShapeOutline, inkOver: lectureInkOver });

/** Source of a function (element, width, height) for the presentation engine. */
export const lectureShapeSource = () => `(element, width, height) => (${drawLectureShape})(element, width, height, { arrowHead: ${annotationArrowHead}, outlineOf: ${lectureShapeOutline}, inkOver: ${lectureInkOver} })`;
