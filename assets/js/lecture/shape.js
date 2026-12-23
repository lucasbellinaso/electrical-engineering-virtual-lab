// Shapes and arrows of a lesson: <div data-shape="box" ...>label</div>, placed by the layout of the object.
// Names and defaults follow the drawings of the EEVL Canvas (editor/drawing.js).
import { annotationArrowHead } from '../annotations/geometry.js?v=1.1.183';
import { LECTURE_THEME_COLORS } from './theme.js';

const ENDS = Object.freeze(['none', 'open', 'closed', 'dot']);
export const LECTURE_SHAPE_COLORS = LECTURE_THEME_COLORS;
export const LECTURE_SHAPE_OPTIONS = Object.freeze({
  shape: Object.freeze(['box', 'ellipse', 'arrow', 'line']),
  direction: Object.freeze(['right', 'left', 'down', 'up', 'right-down', 'right-up', 'left-down', 'left-up']),
  'stroke-style': Object.freeze(['solid', 'dashed', 'dotted', 'none']),
  'arrow-start': ENDS,
  'arrow-end': ENDS,
});
export const LECTURE_SHAPE_RANGES = Object.freeze({
  'stroke-width': Object.freeze([1, 32]), 'corner-radius': Object.freeze([0, 256]), opacity: Object.freeze([0, 1]),
});
export const LECTURE_SHAPE_DEFAULTS = Object.freeze({
  direction: 'right', stroke: 'accent', fill: 'none', 'stroke-width': '3', 'stroke-style': 'solid',
  'arrow-start': 'none', 'arrow-end': 'open', 'corner-radius': '8', opacity: '1',
});
export const LECTURE_SHAPE_ATTRIBUTES = Object.freeze(['shape', ...Object.keys(LECTURE_SHAPE_DEFAULTS)].map(name => `data-${name}`));

const isColor = value => LECTURE_SHAPE_COLORS.includes(value) || /^#[0-9a-f]{6}$/i.test(value);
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
    } else if (!isColor(value) && !(name === 'fill' && value === 'none')) {
      return problem(`Use uma cor do tema (${LECTURE_SHAPE_COLORS.join(', ')})${name === 'fill' ? ', none' : ''} ou #rrggbb.`);
    }
  }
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
 * Draws a shape inside its element, for a box of width x height. Can be called again after a change of size.
 * Its source is embedded in the saved file: it must not use anything outside its own body.
 */
export function drawLectureShape(element, width, height, arrowHead) {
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
  if (shape === 'box' || shape === 'ellipse') {
    const inset = pattern === 'none' ? 0 : Math.min(weight / 2, width / 2, height / 2);
    const [w, h] = [width - 2 * inset, height - 2 * inset];
    const radius = Math.min(Number(data('corner-radius') ?? 8), w / 2, h / 2);
    const outline = attributes => shape === 'box' ? make('rect', { x: inset, y: inset, width: w, height: h, rx: radius, ...attributes })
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
  let label = element.querySelector(':scope > .shape-label');
  // Paragraphs and lists make the label a block.
  const blocks = !!element.querySelector(':scope > :is(p, h3, ul, ol)');
  if (!label && (blocks || element.textContent.trim())) {
    label = document.createElement(blocks ? 'div' : 'span');
    label.className = 'shape-label';
    label.append(...element.childNodes);
    element.append(label);
  }
  if (label) {
    // Readable text over a solid fill. A light or absent fill keeps the color of the theme.
    let ink = 'var(--lecture-text)';
    if ((shape === 'box' || shape === 'ellipse') && fill !== 'none' && opacity >= .6) {
      if (['accent', 'text', 'heading', 'muted'].includes(fill)) ink = 'var(--lecture-background)';
      else if (fill[0] === '#') {
        const [r, g, b] = [1, 3, 5].map(at => (parseInt(fill.slice(at, at + 2), 16) / 255) ** 2.2);
        ink = .2126 * r + .7152 * g + .0722 * b > .18 ? '#111111' : '#ffffff';
      }
    }
    label.style.setProperty('color', ink);
  }
  element.querySelector(':scope > svg')?.remove();
  element.prepend(svg);
}

export const paintLectureShape = (element, width, height) => drawLectureShape(element, width, height, annotationArrowHead);

/** Source of a function (element, width, height) for the presentation engine. */
export const lectureShapeSource = () => `(element, width, height) => (${drawLectureShape})(element, width, height, ${annotationArrowHead})`;
