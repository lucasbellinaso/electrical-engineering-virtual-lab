// Shared symbols of the Math functions and Logic blocks (docs/SHARED-COMPONENTS.md, sections 3.2, 3.3 and 8).
// Pure geometry and drawing data, without DOM, domain or engine: a workspace adapter (EEVL Spice today, Fast Sim later)
// turns the elements into SVG nodes and decides what the ports mean. Nothing here is evaluated.
//
// Frame (px, y down, grid 10): N inputs on the left at x = 0, 20 px apart and centred on y = 0; the output on the right
// at (60, 0); the body between x = 10 and x = 50, at least 40 px high (BLOCK_WIDTH x blockHeight(N)). Every pin is on
// the 10 px grid for any N, and the output and the centre (30, 0) do not move when N changes, so rotation stays on the grid.

import {openArrow, hasInputArrows} from './arrow-symbols.js?v=1.1.183';
export const BLOCK_WIDTH = 60;
export const BLOCK_PITCH = 20;
/** Shapes drawn by blockSymbol. */
export const BLOCK_SHAPES = Object.freeze(['gain', 'sum', 'product', 'divide', 'min', 'max', 'function', 'limiter', 'table',
  'comparator', 'and', 'nand', 'or', 'nor', 'xor', 'xnor', 'not', 'expression', 'integrator', 'derivative', 'transfer', 'delay']);
const INVERTED = new Set(['nand', 'nor', 'xnor', 'not']);

/** Body height of a block with `n` inputs: 20 px per input, at least 40 px. */
export const blockHeight = (n) => Math.max(40, BLOCK_PITCH * n);
/** y of each of the `n` inputs (pitch 20, centred on the output). n = 1 gives [0]. */
export function blockInputOffsets(n) {
  if (!Number.isInteger(n) || n < 0) throw new RangeError('Input count must be a non-negative integer');
  return Array.from({length: n}, (_, i) => (i - (n - 1) / 2) * BLOCK_PITCH + 0);
}
/** Ground-referenced output pin; `expression` blocks also have a reference pin (bottom) for the negative side. */
export const BLOCK_OUTPUT = Object.freeze({x: BLOCK_WIDTH, y: 0});
export const blockReferencePin = (n) => ({x: BLOCK_WIDTH / 2, y: blockHeight(n) / 2 + 10});

/**
 * Graphic variants (`symbolStyle`) of the shapes that have them; the first one is the default. Purely graphic: same block,
 * same ports (ids), same expression. gain: triangle | square (body 10..50 x -20..20, pins unchanged). sum: box (Σ) | circle
 * (summing junction without Σ: in1 from the left, in2 from below, in3 from above, at most SUM_CIRCLE_MAX_INPUTS inputs).
 */
export const BLOCK_SYMBOL_STYLES = Object.freeze({gain: Object.freeze(['triangle', 'square']), sum: Object.freeze(['box', 'circle', 'circle-tb', 'circle3'])});
export const SUM_CIRCLE_MAX_INPUTS = 3;
const CIRCLE_R = 12;
/**
 * Four layouts of the summing block (icons of the Inspector): `circle` (2 inputs: left and below), `circle-tb` (2 inputs: above and
 * below), `circle3` (3 inputs: left, below, above) and `box` (box with Σ, 4 or more inputs; also any count in older files). The layout
 * defines the count, so a style and a count that do not match are normalized (circleStyleFor).
 */
const CIRCLE_PINS = {
  circle: [{x: 0, y: 0, side: 'l'}, {x: 30, y: 30, side: 'b'}],
  'circle-tb': [{x: 30, y: -30, side: 't'}, {x: 30, y: 30, side: 'b'}],
  circle3: [{x: 0, y: 0, side: 'l'}, {x: 30, y: 30, side: 'b'}, {x: 30, y: -30, side: 't'}],
};
/** Circle layout that fits `n` inputs: 3 always circle3, 4 or more the box, 2 keeps circle / circle-tb (circle3 becomes circle), 1 is circle. */
export function circleStyleFor(style, n) {
  if (n > SUM_CIRCLE_MAX_INPUTS) return 'box';
  if (n === 3) return 'circle3';
  return style === 'circle-tb' && n === 2 ? 'circle-tb' : 'circle';
}
/**
 * Style actually drawn for `shape` with `n` inputs: an unknown or missing style is the default one; a circular sum whose count does not
 * match its layout (older files: `circle` with 3 inputs; hand-edited files) is drawn with the layout of that count, 4 or more as the box.
 */
export function effectiveBlockStyle(shape, style, n) {
  const list = BLOCK_SYMBOL_STYLES[shape];
  if (!list) return null;
  const st = list.includes(style) ? style : list[0];
  return st === 'box' || shape !== 'sum' ? st : circleStyleFor(st, n);
}
/** Input pins {x, y, side} (side l | b | t) of a block with `n` inputs drawn with `style`; every pin on the 10 px grid. */
export function blockInputPins(shape, n, style = null) {
  const st = effectiveBlockStyle(shape, style, n);
  if (st in CIRCLE_PINS) return CIRCLE_PINS[st].slice(0, n).map((p) => ({...p}));
  return blockInputOffsets(n).map((y) => ({x: 0, y, side: 'l'}));
}

const path = (d, extra = {}) => ({tag: 'path', attrs: {d, fill: 'none', ...extra}});
const text = (t, x, y, size, extra = {}) => ({tag: 'text', text: t, x, y, size, ...extra});
const r = (v) => Math.round(v * 100) / 100;
/** Open arrowhead pointing right (+x) with its tip at (x, y): 6 px long, 7 px wide, two strokes (arrow-symbols.js, shared with Fast Sim). */
const arrowRight = (x, y) => ({...path(openArrow(x, y)), arrow: true});   // `arrow`: marks the head, so Fast Sim can class it (fs-arrow) when it reuses the drawing
/**
 * Signal direction: an OPEN arrowhead at the end of every input lead (tip on the body, x = 10) and none on the output (arrow-symbols.js, the same
 * rule as Fast Sim). The gain triangle and the comparator get the input arrowheads too; NOT and the IEEE logic gates get none.
 */
export const blockHasArrows = (shape) => BLOCK_SHAPES.includes(shape) && hasInputArrows(shape);
/** x of the quadratic back curve of an OR body (from (x0,-h) through control (x0+14, 0) to (x0, h)) at height y; x0 outside |y| <= h. */
const backCurveX = (x0, y, h = 20) => { if (Math.abs(y) >= h) return x0; const t = (y + h) / (2 * h); return r(x0 + 28 * t * (1 - t)); };

/**
 * Drawing of a block: {elements, bbox}. Elements are `{tag:'path'|'circle', attrs}` (fill none: the stroke follows the
 * theme colour) or `{tag:'text', text, x, y, size, italic?}`; text is meant to be drawn upright by the adapter.
 * @param {string} shape one of BLOCK_SHAPES
 * @param {{inputs?:number, signs?:string, labels?:string[], glyph?:string}} options inputs = number of input pins;
 *   signs = one '+' or '-' per input (sum); labels = text beside each input inside the body (divide: N, D); glyph overrides the centre text;
 *   style = graphic variant of BLOCK_SYMBOL_STYLES[shape] (gain: triangle | square; sum: box | circle), see effectiveBlockStyle.
 */
/** Font size of the Transfer Function text: 12 px while it fits the 60 px body (about 0.6 em a character), at least 6 px. */
const transferTextSize = (s) => Math.max(6, Math.min(12, Math.floor(52 / (0.6 * s.length))));
export function blockSymbol(shape, {inputs = 1, signs = '', labels = null, glyph = null, style = null} = {}) {
  if (!BLOCK_SHAPES.includes(shape)) throw new RangeError(`Unknown block shape "${shape}"`);
  const n = inputs, ys = blockInputOffsets(n), H = blockHeight(n), top = -H / 2, bottom = H / 2;
  const el = [], st = effectiveBlockStyle(shape, style, n);
  if (st in CIRCLE_PINS) return sumCircle(n, signs, st);
  const inverted = INVERTED.has(shape), tip = inverted ? 42 : 50;
  let leadEnd = () => 10;
  const rect = () => el.push(path(`M10 ${top}H50V${bottom}H10Z`));
  const center = (t, size, extra) => el.push(text(glyph ?? t, 30, 0, size, extra));
  switch (shape) {
    case 'gain':
      if (st === 'square') { rect(); el.push(text(glyph ?? 'K', 30, 0, 14, {italic: true})); }
      else { el.push(path('M10 -20L50 0L10 20Z')); el.push(text(glyph ?? 'K', 23, 0, 14, {italic: true})); }
      break;
    case 'sum': rect(); el.push(text(glyph ?? 'Σ', 33, 0, 17)); break;
    case 'product': rect(); center('×', 20); break;
    case 'divide': rect(); el.push(text(glyph ?? '÷', 34, 0, 18)); break;
    case 'min': case 'max': rect(); center(shape, 12); break;
    case 'function': rect(); center('f(x)', 12, {italic: true}); break;
    case 'expression': rect(); center('f(v)', 12, {italic: true}); el.push(path(`M30 ${bottom}V${bottom + 10}`)); el.push(text('+', 55, -10, 9)); el.push(text('−', 37, bottom + 5, 9)); break;
    // dynamic blocks (H(s)): integrator 1/s, filtered derivative d/dt, transfer function H(s), delay e^{-sT}
    case 'integrator': rect(); el.push(text(glyph ?? '1', 30, -8, 12)); el.push(path('M20 0H40')); el.push(text('s', 30, 9, 12, {italic: true})); break;
    case 'derivative': rect(); center('d/dt', 12, {italic: true}); break;
    case 'transfer': { const g = glyph ?? 'H(s)'; rect(); el.push(text(g, 30, 0, transferTextSize(g), {italic: true})); } break;
    // delay e^{-sT} as ONE upright text with Unicode superscripts (separate base/exponent texts would drift apart when the block is
    // rotated, because texts are drawn upright at rotated anchor points); the same symbol for every approximation of the delay
    case 'delay': rect(); center('e⁻ˢᵀ', 14, {italic: true}); break;
    case 'limiter': rect(); el.push(path('M15 10H23L37 -10H45')); break;
    case 'table': rect(); el.push(path('M16 -12H44V12H16ZM28 -12V12M16 -4H44M16 4H44')); break;
    case 'comparator':
      el.push(path('M10 -20L50 0L10 20Z'));
      el.push(path('M25 5H31V-5H37'));
      break;
    case 'not': el.push(path(`M10 -20L${tip} 0L10 20Z`)); break;
    // the body of a gate grows with the number of inputs: half height h = blockHeight(n) / 2 (20 for up to 2 inputs, 10 px per input
    // beyond), so every input pin (|y| <= h - 10) stays inside the body; AND: half ellipse of radius 20 x h; OR family: curves scaled to h
    case 'and': case 'nand': {
      const h = H / 2;
      el.push(path(`M10 ${-h}H${tip - 20}A20 ${h} 0 0 1 ${tip - 20} ${h}H10Z`));
      break;
    }
    case 'or': case 'nor': case 'xor': case 'xnor': {
      const xor = shape === 'xor' || shape === 'xnor', x0 = xor ? 14 : 10, back = xor ? 8 : 10, h = H / 2;
      el.push(path(`M${x0} ${-h}Q${x0 + 24} ${-h} ${tip} 0Q${x0 + 24} ${h} ${x0} ${h}Q${x0 + 14} 0 ${x0} ${-h}Z`));
      if (xor) el.push(path(`M${back} ${-h}Q${back + 14} 0 ${back} ${h}`));
      leadEnd = (y) => backCurveX(back, y, h);
      break;
    }
  }
  if (inverted) el.push({tag: 'circle', attrs: {cx: 46, cy: 0, r: 4, fill: 'none'}});
  // leads: inputs from x = 0 to the body, output from the body (or the inversion bubble) to x = 60
  const gainLike = shape === 'gain' || shape === 'comparator' || shape === 'not';
  el.push(path(ys.map((y) => `M0 ${y}H${gainLike ? 10 : leadEnd(y)}`).join('') + `M${inverted ? 50 : 50} 0H60`));
  if (blockHasArrows(shape)) ys.forEach((y) => el.push(arrowRight(10, y)));
  if (shape === 'comparator') { el.push(text('+', 15.5, -10, 11)); el.push(text('−', 15.5, 10, 11)); }
  if (shape === 'sum') ys.forEach((y, i) => el.push(text(signs[i] === '-' ? '−' : '+', 16, y, 10)));
  if (Array.isArray(labels)) ys.forEach((y, i) => { if (labels[i]) el.push(text(labels[i], 16, y, 9)); });
  const extra = shape === 'expression' ? 10 : 0;
  return {elements: el, bbox: {x: 0, y: top, w: BLOCK_WIDTH, h: H + extra}};
}
/**
 * Circular summing junction (sum, style circle): circle of radius 12 centred on (30, 0), output lead to (60, 0); each input is
 * a lead with an open arrowhead touching the circle (in1 from the left pin (0, 0), in2 from below (30, 30), in3 from above
 * (30, -30)) and its sign (+ or −) beside the arrowhead. No Σ inside; no arrowhead on the output.
 */
function sumCircle(n, signs, style = 'circle') {
  if (n > SUM_CIRCLE_MAX_INPUTS) throw new RangeError(`The circular sum takes at most ${SUM_CIRCLE_MAX_INPUTS} inputs`);
  const R = CIRCLE_R, el = [{tag: 'circle', attrs: {cx: 30, cy: 0, r: R, fill: 'none'}}];
  // lead + arrowhead (6 px long, 7 px wide) ending on the circle, and the sign position beside the arrowhead (outside the circle)
  const by = {
    l: {lead: `M0 0H${30 - R}`, head: openArrow(30 - R, 0), sign: [10, -8]},
    b: {lead: `M30 30V${R}`, head: openArrow(30, R, 0, -1), sign: [21, 22]},
    t: {lead: `M30 -30V${-R}`, head: openArrow(30, -R, 0, 1), sign: [21, -22]},
  };
  const inputs = CIRCLE_PINS[style].slice(0, n).map((p) => by[p.side]);
  el.push(path(inputs.map((i) => i.lead).join('') + `M${30 + R} 0H60`));
  inputs.forEach((i) => el.push({...path(i.head), arrow: true}));
  inputs.forEach((i, k) => el.push(text(signs[k] === '-' ? '−' : '+', i.sign[0], i.sign[1], 12)));
  const top = inputs.includes(by.t) ? -30 : -20, bottom = inputs.includes(by.b) ? 30 : 20;
  return {elements: el, bbox: {x: 0, y: top, w: BLOCK_WIDTH, h: bottom - top}};
}

/* ---------------- sequential blocks: Latch and Flip-flop (IEEE rectangle) ---------------- */
// Frame (px, y down, grid 10): body from x = 10 to 70, inputs on the left at x = 0 (rows 20 px apart, centred on y = 0, as the
// blocks above), outputs on the right at x = 80 (Q on the first row, Q̄ on the last one), the optional asynchronous inputs on top
// (PRE) and bottom (CLR) at x = 40. Every pin is on the 10 px grid and the centre (40, 0) does not move with the configuration, so
// any rotation / mirror keeps the pins on the grid. Labels are upright texts (the adapter keeps them upright), so the bar of Q̄ is
// the combining macron U+0304 inside the same text (a separate bar path would drift away from the letter when the block rotates).
export const SEQ_WIDTH = 80;
export const SEQ_CENTER = Object.freeze({x: SEQ_WIDTH / 2, y: 0});
/** Label of the complementary output (Q with a combining macron). */
export const Q_BAR = 'Q̄';
/**
 * Geometry of a sequential block: {top, bottom} of the body and the pins {left:[{x,y}], right:[{x,y}], top?, bottom?}.
 * @param {{left:number, right:number, top?:boolean, bottom?:boolean}} counts left = number of input rows (>= 1), right = 1 or 2
 */
export function sequentialGeometry({left, right, top = false, bottom = false}) {
  if (!Number.isInteger(left) || left < 1 || left > 4 || !(right === 1 || right === 2)) throw new RangeError('Sequential block: 1 to 4 input rows and 1 or 2 outputs');
  const ys = blockInputOffsets(Math.max(2, left)), rows = left === 1 ? [ys[0]] : ys;
  const bodyTop = ys[0] - 20 - (top ? 10 : 0), bodyBottom = ys.at(-1) + 20 + (bottom ? 10 : 0);
  return {
    top: bodyTop, bottom: bodyBottom,
    pins: {
      left: rows.map((y) => ({x: 0, y, side: 'l'})),
      right: (right === 1 ? [ys[0]] : [ys[0], ys.at(-1)]).map((y) => ({x: SEQ_WIDTH, y, side: 'r'})),
      ...(top ? {top: {x: SEQ_CENTER.x, y: bodyTop - 10, side: 't'}} : {}),
      ...(bottom ? {bottom: {x: SEQ_CENTER.x, y: bodyBottom + 10, side: 'b'}} : {})
    }
  };
}
/** Approximate width (px) of a label in the block font (about 0.62 em per character; the bar of Q̄ takes no width). */
const labelWidth = (s, size) => 0.62 * size * [...s.normalize('NFC').replace(/̄/g, '')].length;
/**
 * Drawing of a Latch / Flip-flop: {elements, bbox, pins} in the element format of blockSymbol.
 * @param {{left:{label:string, clock?:boolean, bubble?:boolean}[], right:{label:string}[], top?:{label:string, bubble?:boolean}|null,
 *   bottom?:{label:string, bubble?:boolean}|null}} spec clock = edge triangle inside the body; bubble = inversion circle on the lead
 *   (active-low input, or falling-edge clock). Inputs without a bubble get the arrowhead of the other rectangular blocks.
 */
export function sequentialSymbol({left, right, top = null, bottom = null}) {
  const g = sequentialGeometry({left: left.length, right: right.length, top: Boolean(top), bottom: Boolean(bottom)});
  const el = [], leads = [], X0 = 10, X1 = SEQ_WIDTH - 10, size = 12, small = 10;
  el.push(path(`M${X0} ${g.top}H${X1}V${g.bottom}H${X0}Z`));
  left.forEach((s, i) => {
    const {y} = g.pins.left[i];
    if (s.bubble) { leads.push(`M0 ${y}H2`); el.push({tag: 'circle', attrs: {cx: 6, cy: y, r: 4, fill: 'none'}}); }
    else { leads.push(`M0 ${y}H${X0}`); el.push(arrowRight(X0, y)); }
    let x = X0 + 4;
    if (s.clock) { el.push(path(`M${X0} ${y - 6}L${X0 + 8} ${y}L${X0} ${y + 6}`)); x = X0 + 11; }
    el.push(text(s.label, r(x + labelWidth(s.label, size) / 2), y, size));
  });
  right.forEach((s, i) => {
    const {y} = g.pins.right[i];
    leads.push(`M${X1} ${y}H${SEQ_WIDTH}`);   // outputs: no arrowhead
    el.push(text(s.label, r(X1 - 4 - labelWidth(s.label, size) / 2), y, size));
  });
  for (const [s, p, dir] of [[top, g.pins.top, 1], [bottom, g.pins.bottom, -1]]) {
    if (!s) continue;
    const edge = p.y + 10 * dir;   // body edge
    if (s.bubble) { leads.push(`M${p.x} ${p.y}V${p.y + 2 * dir}`); el.push({tag: 'circle', attrs: {cx: p.x, cy: edge - 4 * dir, r: 4, fill: 'none'}}); }
    else leads.push(`M${p.x} ${p.y}V${edge}`);
    el.push(text(s.label, p.x, edge + 9 * dir, small));
  }
  el.push(path(leads.join('')));
  const y0 = g.pins.top ? g.pins.top.y : g.top, y1 = g.pins.bottom ? g.pins.bottom.y : g.bottom;
  return {elements: el, bbox: {x: 0, y: y0, w: SEQ_WIDTH, h: y1 - y0}, pins: g.pins};
}

/* ---------------- controller chip (power converter controller block) ---------------- */
export const CHIP_WIDTH = 100;
/**
 * Drawing of a rectangular controller block: pins on the left and right (20 px apart, the first row at y = 0), an optional pin
 * at the bottom centre, a title inside the top of the body. {elements, bbox, pins: {left, right, bottom}} (pins on the 10 px grid).
 * @param {{title:string, left:string[], right:string[], bottom?:string|null}} spec labels of the pins, top to bottom
 */
export function chipSymbol({title, left, right, bottom = null}) {
  const n = Math.max(left.length, right.length, 1), X0 = 10, X1 = CHIP_WIDTH - 10, size = 10, top = -30, bot = 20 * (n - 1) + 20;
  const el = [path(`M${X0} ${top}H${X1}V${bot}H${X0}Z`)], leads = [];
  el.push(text(title, CHIP_WIDTH / 2, top + 10, size, {bold: true}));
  const pins = {left: [], right: [], bottom: null};
  left.forEach((label, i) => { const y = 20 * i; pins.left.push({x: 0, y, side: 'l'}); leads.push(`M0 ${y}H${X0}`); el.push(text(label, r(X0 + 3 + labelWidth(label, size) / 2), y, size)); });
  right.forEach((label, i) => { const y = 20 * i; pins.right.push({x: CHIP_WIDTH, y, side: 'r'}); leads.push(`M${X1} ${y}H${CHIP_WIDTH}`); el.push(text(label, r(X1 - 3 - labelWidth(label, size) / 2), y, size)); });
  if (bottom) { pins.bottom = {x: CHIP_WIDTH / 2, y: bot + 10, side: 'b'}; leads.push(`M${CHIP_WIDTH / 2} ${bot}V${bot + 10}`); el.push(text(bottom, CHIP_WIDTH / 2, bot - 7, size)); }
  el.push(path(leads.join('')));
  return {elements: el, bbox: {x: 0, y: top, w: CHIP_WIDTH, h: (bottom ? bot + 10 : bot) - top}, pins};
}
