// Analog adapter for the generic editor view: symbol renderer (spice-ts symbols for R/C/L/V/I/D/ground, tscircuit
// images for visual-only types), SPICE number parser/formatter and mode-dependent parameter visibility.
// Builds SVG nodes with createElementNS; element names/attributes are checked against the whitelist of
// schematic/render.js. tscircuit SVG files are only referenced as <image href> resources, never inlined.
import {getSymbol, groundSymbol} from '../../../vendor/spice-ts/schematic/symbols.js';
import {SYMBOL_TAGS, SYMBOL_ATTRS} from '../../schematic/render.js?v=1.1.183';
import {transformVector} from '../document.js?v=1.1.183';
import {getDescriptor, isParameterActive, symbolImagePath, parseEngineeringNumber, formatEngineeringNumber, wavePairs, TSCIRCUIT_UNIT_PX, TSCIRCUIT_PINS, waveShape, transformerLayout} from './analog.js?v=1.1.183';
import {formatEngineeringQuantity, parseEngineeringQuantity} from '../../engineering-notation.js?v=1.1.183';
import {vectorElements} from './analog-vector.js?v=1.1.183';
import {renderCanvasDrawing} from '../view/canvas-drawing.js?v=1.1.183';
import {renderCanvasNote} from '../view/canvas-note.js?v=1.1.183';
export {canvasNoteBox as noteBox} from '../view/canvas-note.js?v=1.1.183';
import {blockSymbol, effectiveBlockStyle} from '../block-symbols.js?v=1.1.183';
import {blockGlyph, blockInputCount, blockTypeOf, blockValueText} from './analog-blocks.js?v=1.1.183';
import {isSequentialType, sequentialBlockSymbol, sequentialValueText} from './analog-sequential.js?v=1.1.183';

const NS = 'http://www.w3.org/2000/svg';

/** Append whitelisted symbol elements (from getSymbol) to `g`. */
export function appendSymbolElements(g, elements, doc = document) {
  for (const e of elements) {
    if (!SYMBOL_TAGS.has(e.tag)) throw new TypeError('Unsupported SVG element: ' + e.tag);
    const n = doc.createElementNS(NS, e.tag);
    for (const [k, v] of Object.entries(e.attrs ?? {})) {
      if (!SYMBOL_ATTRS.has(k) || /url\s*\(/i.test(String(v))) throw new TypeError('Unsupported SVG attribute: ' + k);
      n.setAttribute(k, String(v));
    }
    if (e.text) n.textContent = String(e.text);
    g.appendChild(n);
  }
  return g;
}
function symbolFor(d, component) {
  if (d.netlist?.kind === 'ground') return groundSymbol();
  const s = d.symbol;
  return getSymbol(s.type, '', s.horizontal, 0, 0, false);
}
/** Short value text shown under the id (formatted with the SPICE formatter). */
export function valueText(component) {
  const p = component.params;
  const f = (v) => { try { return formatEngineeringNumber(v); } catch { return String(v); } };
  const q = (v, unit) => formatEngineeringQuantity(f(v), unit);
  switch (component.type) {
    case 'resistor': return q(p.value,'Ω');
    case 'capacitor': return q(p.value,'F');
    case 'inductor': case 'cinductor': return q(p.value,'H');
    case 'vgnd':
    case 'vsource': return p.mode === 'dc' ? q(p.dc,'V') : '';   // the symbol shows the waveform: no mode name
    case 'vcvs': return f(p.gain);
    case 'diode': return p.bv > 0 ? 'BV ' + q(p.bv,'V') : '';
    case 'vccs': return q(p.gm,'S');
    case 'transformer': case 'transformer3': case 'transformer4': case 'transformer5': case 'transformer6':
      return p.mode === 'leakage' ? `Lm ${q(p.lm,'H')}` : component.type === 'transformer' ? `${q(p.l1,'H')}:${q(p.l2,'H')} k=${f(p.k)}` : `k=${f(p.k)}`;
    case 'switch': return `${q(p.ron,'Ω')}/${q(p.roff,'Ω')}`;
    case 'cccs': return `×${f(p.gain)}`;
    case 'ccvs': return q(p.r,'Ω');
    case 'isource': return p.mode === 'dc' ? q(p.dc,'A') : '';
    case 'n_channel_e_mosfet_transistor':
    case 'p_channel_e_mosfet_transistor': return `${f(p.w)}/${f(p.l)}`;
    default: return isSequentialType(component.type) ? sequentialValueText(component, f) : getDescriptor(component.type)?.netlist?.block ? blockValueText(component, f) : '';
  }
}
/** symbolRenderer(component) -> {node, bbox:{x,y,w,h} (local), valueText}. `node` is fresh and in local coordinates. */
export function analogSymbolRenderer(component, {document: doc = document} = {}) {
  const d = getDescriptor(component.type);
  if (!d) throw new RangeError('Unknown analog type: ' + component.type);
  const g = doc.createElementNS(NS, 'g');
  if (d.annotation) return renderCanvasNote(g, component, doc);
  if (d.drawing) return renderCanvasDrawing(g, component, doc);
  if (d.symbol.renderer === 'vgnd') return vgndSymbol(g, component, doc);
  if (d.symbol.renderer === 'meter') return meterSymbol(g, component, d, doc);
  if (d.symbol.renderer === 'dep') return depSymbol(g, component, d, doc);
  if (d.symbol.renderer === 'switch') return switchSymbol(g, component, doc);
  if (d.symbol.renderer === 'transformer') return transformerSymbol(g, component, doc);
  if (d.symbol.renderer === 'block') return blockSymbolNode(g, component, d, doc);
  if (d.symbol.renderer === 'cinductor') return cinductorSymbol(g, component, doc);
  if (d.symbol.renderer === 'vector') {
    // Simulatable op-amp/MOSFET: the tscircuit geometry drawn as numeric path/circle elements (analog-vector.js); leads reach the grid pins.
    const grid = Object.fromEntries(d.ports.map((q) => [q.id, q.offset]));
    let elements = vectorElements(d.symbol.vector, TSCIRCUIT_PINS[d.symbol.vector], grid);
    // The first six paths form the outline and leads; the following three are the + and - marks.
    if (component.type === 'opamp_no_power' && component.params.symbolStyle === 'opamp-unmarked') elements = [...elements.slice(0, 6), ...elements.slice(9)];
    if (component.params.symbolStyle === 'transistor-no-circle') elements = elements.filter((e) => e.tag !== 'circle');
    appendSymbolElements(g, elements, doc);
    return {node: g, bbox: {...d.symbol.bbox}, valueText: valueText(component)};
  }
  if (d.symbol.renderer === 'image') {
    // Visual-only: pins come from the tscircuit JSON (verified (x,-y) convention, see docs/SCHEMATIC.md); the image is
    // centred on the component origin and sized to cover its pins (placement of the artwork is approximate).
    const xs = d.ports.map((p) => Math.abs(p.offset.x)), ys = d.ports.map((p) => Math.abs(p.offset.y));
    const w = Math.max(60, 2 * Math.max(...xs) + 20), h = Math.max(40, 2 * Math.max(...ys) + 20);
    const img = doc.createElementNS(NS, 'image');
    const rel = symbolImagePath(d);
    img.setAttribute('href', new URL('../../../../' + rel, import.meta.url).href);
    img.setAttribute('x', String(-w / 2)); img.setAttribute('y', String(-h / 2));
    img.setAttribute('width', String(w)); img.setAttribute('height', String(h));
    img.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    img.setAttribute('class', 'eev-visual-image');
    g.appendChild(img);
    const r = doc.createElementNS(NS, 'rect');
    for (const [k, v] of Object.entries({x: -w / 2, y: -h / 2, width: w, height: h, fill: 'none', 'stroke-dasharray': '3 3', 'stroke-width': 0.8, opacity: 0.5})) r.setAttribute(k, String(v));
    g.appendChild(r);
    return {node: g, bbox: {x: -w / 2, y: -h / 2, w, h}, valueText: ''};
  }
  if (d.netlist?.kind === 'label') return netLabelSymbol(g, component, doc);
  const s = symbolFor(d, component);
  // Terminals longer than the spice-ts natural ones: the body is shifted inside the symbol and the extra lead lines are
  // drawn here (descriptor.symbol.shift / extend), so the pins sit on the editor grid with a visible lead.
  const sh = d.symbol.shift ?? {x: 0, y: 0};
  const body = (sh.x || sh.y) ? doc.createElementNS(NS, 'g') : g;
  if (body !== g) { body.setAttribute('transform', `translate(${sh.x} ${sh.y})`); g.appendChild(body); }
  const glyph = (component.type === 'vsource' || component.type === 'isource') ? sourceGlyph(component, doc) : null;
  // a source that is not constant keeps the leads and the circle of the spice-ts symbol; its inner drawing shows the waveform
  const elements = component.type === 'resistor' && component.params.symbolStyle === 'rectangle'
    ? [{tag: 'path', attrs: {d: 'M0,10 H5 M5,3 H35 V17 H5 Z M35,10 H40', fill: 'none'}}]
    : (glyph ? s.elements.slice(0, 3) : s.elements);
  appendSymbolElements(body, elements, doc);
  if (glyph) body.appendChild(glyph);
  appendSymbolElements(g, (d.symbol.extend ?? []).map(([x1, y1, x2, y2]) => ({tag: 'line', attrs: {x1, y1, x2, y2}})), doc);
  // In old documents automatic mode retains the historic BV-based symbol. Explicit styles never change the model.
  if (component.type === 'diode') {
    const style = component.params.symbolStyle ?? 'automatic-diode';
    if (style === 'zener' || style === 'tvs' || (style === 'automatic-diode' && component.params.bv > 0))
      g.appendChild(mkSvg(doc, 'path', {d: 'M18 0L21 3M21 17L24 20', fill: 'none'}));
    if (style === 'schottky') g.appendChild(mkSvg(doc, 'path', {d: 'M17 3H21M21 17H25', fill: 'none'}));
    if (style === 'tvs') g.appendChild(mkSvg(doc, 'path', {d: 'M9 3L6 0M9 17L12 20', fill: 'none'}));
  }
  if (component.type === 'capacitor' && component.params.symbolStyle === 'polarized')
    g.appendChild(mkSvg(doc, 'path', {d: 'M7 2V8M4 5H10', fill: 'none'}));
  if (component.type === 'inductor' && component.params.symbolStyle === 'iron-core')
    g.appendChild(mkSvg(doc, 'path', {d: 'M10 1H50', fill: 'none'}));
  if (POLARITY_TYPES.has(component.type)) g.appendChild(polarityDot(component, d, doc));
  return {node: g, bbox: {x: 0, y: 0, w: d.symbol.width + (glyph && component.type === 'isource' ? 12 : 0), h: d.symbol.height}, valueText: valueText(component)};
}
/** R, C, L have no obvious polarity: a small circle beside the 1st terminal (+ of V(id), where I(id) enters) shows it on hover or when asked for. */
const POLARITY_TYPES = new Set(['resistor', 'capacitor', 'inductor']);
function polarityDot(component, d, doc) {
  const a = d.ports[0].offset, b = d.ports[1].offset, len = Math.hypot(b.x - a.x, b.y - a.y) || 1, u = {x: (b.x - a.x) / len, y: (b.y - a.y) / len};
  return mkSvg(doc, 'circle', {class: 'eev-polarity', cx: a.x + u.x * 12 + u.y * 8, cy: a.y + u.y * 12 - u.x * 8, r: 1.5, fill: 'currentColor', stroke: 'none', 'data-on': component.params.showPolarity ? '1' : '0'});
}
/** Inner drawings of the circle of a source (spice-ts frame: centre (20,20), radius ~15), one per waveform shape of waveShape(). */
const WAVE_GLYPHS = {
  sin: 'M10.9,20 C15.4,13.9 24.6,26.1 29.1,20',
  ac: 'M10.9,20 C15.4,13.9 24.6,26.1 29.1,20',   // only the sine: AC analysis
  square: 'M10,25 H14 V15 H22 V25 H26',
  pulse: 'M10,25 H13 V15 H17 V25 H30',
  triangle: 'M10,20 L15,14 L25,26 L30,20',
  sawtooth: 'M10,26 L20,14 V26 L30,14',
  step: 'M10,25 H17 L21,15 H30',
  stairs: 'M10,27 H14 L16,22 H19 L21,17 H24 L26,13 H30',
  noise: 'M10,20 L12.5,14 L15,25 L17.5,17 L20,27 L22.5,15 L25,24 L27.5,16 L30,20',
  pwl: 'M10,25 L15,16 L19,22 L24,14 L30,20'
};
/** PWL drawing from the real points (time -> x in 10..30, value -> y in 27..13, flat -> middle); null when it cannot be drawn (the generic zigzag then shows). */
function pwlGlyph(points) {
  const pts = (Array.isArray(points) ? points : []).filter((q) => Array.isArray(q) && Number.isFinite(q[0]) && Number.isFinite(q[1]));
  if (pts.length < 2) return null;
  const t0 = pts[0][0], t1 = pts[pts.length - 1][0], vs = pts.map((q) => q[1]), lo = Math.min(...vs), hi = Math.max(...vs);
  const r = (n) => Math.round(n * 10) / 10;
  return pts.map((q, i) => `${i ? 'L' : 'M'}${r(t1 > t0 ? 10 + 20 * (q[0] - t0) / (t1 - t0) : 10 + 20 * i / (pts.length - 1))},${r(hi > lo ? 27 - 14 * (q[1] - lo) / (hi - lo) : 20)}`).join('');
}
/**
 * Waveform drawing of a source, centred on (cx, cy) of the local frame. Like the V/A of the meters it stays UPRIGHT (never rotated or
 * mirrored) whatever the placement of the component; `falling` flips it vertically (a descending step or sawtooth).
 */
function waveDrawing(component, cx, cy, doc) {
  const {shape, falling} = waveShape(component.params);
  const g = mkSvg(doc, 'g', {transform: uprightTransform(component, cx, cy), 'data-wave': shape + (falling ? '-falling' : '')});
  const inner = mkSvg(doc, 'g', {transform: 'translate(-20 -20)'});
  const path = mkSvg(doc, 'path', {d: (shape === 'pwl' && pwlGlyph(wavePairs(component.params.points))) || WAVE_GLYPHS[shape], fill: 'none'});
  if (falling) path.setAttribute('transform', 'translate(0 40) scale(1 -1)');
  inner.appendChild(path); g.appendChild(inner);
  return g;
}
/** Inner drawing + polarity cue of a vsource/isource (null for a constant voltage/current: the usual symbol is kept). */
function sourceGlyph(component, doc) {
  if (component.params.mode === 'dc') return null;
  const g = doc.createElementNS(NS, 'g');
  g.appendChild(waveDrawing(component, 20, 20, doc));
  if (component.type === 'isource') { // the current arrow moves out of the circle: beside it, two grid steps long, pointing to the - (upper) lead
    g.appendChild(mkSvg(doc, 'line', {x1: 45, y1: 30, x2: 45, y2: 10}));
    g.appendChild(mkSvg(doc, 'polyline', {points: '41.5,15 45,10 48.5,15', fill: 'none'}));
  } else { // voltage: small + beside the positive (upper) lead
    g.appendChild(mkSvg(doc, 'line', {x1: 28, y1: 3, x2: 32, y2: 3}));
    g.appendChild(mkSvg(doc, 'line', {x1: 30, y1: 1, x2: 30, y2: 5}));
  }
  return g;
}
const mkSvg = (doc, tag, attrs) => { const n = doc.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); return n; };
/** Readings shown next to the meters (id -> text), set by the app after a run and cleared on any edit. */
let METER_READINGS = new Map();
export function setMeterReadings(map) { METER_READINGS = new Map(map ?? []); }
export function meterReadings() { return METER_READINGS; }
/**
 * Transform that keeps text upright (never rotated or mirrored) at local point (cx, cy) whatever the placement of the component:
 * the inverse of the linear part of the placement.
 */
function uprightTransform(component, cx, cy) {
  const u = transformVector({x: 1, y: 0}, component.rotation ?? 0, !!component.mirror), v = transformVector({x: 0, y: 1}, component.rotation ?? 0, !!component.mirror);
  const det = u.x * v.y - v.x * u.y;
  const T = [v.y / det, -u.y / det, -v.x / det, u.x / det].map((n) => (Object.is(n, -0) ? 0 : Math.round(n * 1e6) / 1e6));
  return `translate(${cx} ${cy}) matrix(${T.join(' ')} 0 0)`;
}
/**
 * Grounded DC source: one terminal (local (10,30), at the bottom); the other side of the source is ground. The figure is the `style`
 * parameter: a T (a bar across the lead, the default) or a circle. The value is the label (as in PSIM), not a separate name.
 */
/** Dependent source: diamond, output leads on top (+) and bottom (-), control leads on the left (+ above, - below); VCCS draws the current arrow o+ -> o-. */
function depSymbol(g, component, d, doc) {
  const {width: w, height: h, current} = d.symbol, cx = w / 2, cy = h / 2, r = 20;
  g.appendChild(mkSvg(doc, 'path', {d: `M${cx} ${cy - r}L${cx + r} ${cy}L${cx} ${cy + r}L${cx - r} ${cy}Z`}));
  const four = d.ports.length === 4;
  g.appendChild(mkSvg(doc, 'path', {d: `M${cx} 0V${cy - r}M${cx} ${cy + r}V${h}` + (four ? `M0 20H${cx - r}M0 40H${cx - r}` : '')}));
  const text = (t, x, y, size) => { const n = mkSvg(doc, 'text', {x: 0, y: 0, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': size, 'font-weight': 600,
    fill: 'currentColor', stroke: 'none', transform: uprightTransform(component, x, y)}); n.textContent = t; g.appendChild(n); };
  if (current) g.appendChild(mkSvg(doc, 'path', {d: `M${cx} ${cy - 10}V${cy + 8}M${cx - 5} ${cy + 3}L${cx} ${cy + 9}L${cx + 5} ${cy + 3}`}));
  else { text('+', cx, cy - 9, 11); text('−', cx, cy + 9, 11); }
  if (d.symbol.sense) g.appendChild(mkSvg(doc, 'path', {d: 'M8 23V37M4 32L8 37L12 32'}));   // sensing branch c+ -> c-: the controlling current flows down through it
  else if (four) { text('+', 8, 12, 9); text('−', 8, 32, 9); }
  return {node: g, bbox: {x: 0, y: 0, w, h}, valueText: valueText(component)};
}
/**
 * Math functions / Logic block (shared drawing of block-symbols.js): the body grows with the number of inputs, the glyphs stay upright.
 * Divide labels its inputs N and D; the comparator shows + and -; a Sum shows the sign of each input.
 */
function blockSymbolNode(g, component, d, doc) {
  let n = 1, elements, bbox;
  if (isSequentialType(component.type)) ({elements, bbox} = sequentialBlockSymbol(component.type, component.params));   // Latch / Flip-flop (IEEE rectangle)
  else {
    try { n = blockInputCount(component.type, component.params); } catch { n = 1; }
    const t = blockTypeOf(component.type), labels = t?.kind === 'divide' ? ['N', 'D'] : null;
    ({elements, bbox} = blockSymbol(d.symbol.shape, {inputs: n, signs: String(component.params.signs ?? ''), labels, style: component.params.symbolStyle, glyph: blockGlyph(component.type, component.params)}));
  }
  for (const e of elements) {
    if (e.tag !== 'text') { g.appendChild(mkSvg(doc, e.tag, e.attrs)); continue; }
    const node = mkSvg(doc, 'text', {x: 0, y: 0, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': e.size, 'font-weight': 600,
      ...(e.italic ? {'font-style': 'italic'} : {}), fill: 'currentColor', stroke: 'none', transform: uprightTransform(component, e.x, e.y)});
    node.textContent = e.text;
    g.appendChild(node);
  }
  g.setAttribute('data-block', d.symbol.shape);
  if (component.params.symbolStyle) g.setAttribute('data-symbol-style', component.params.symbolStyle);
  // circular Sum with 3 inputs: wires arrive on the left, top and bottom and leave on the right, so with the automatic position the
  // name (and the parameters shown) go to the free lower-right quadrant, below the output lead
  if (d.symbol.shape === 'sum' && n === 3 && effectiveBlockStyle('sum', component.params.symbolStyle, n) === 'circle') {
    const labelSlots = (disp, fmt) => {
      const items = [...(disp.name ? [component.id] : []), ...Object.keys(disp.params ?? {}).filter((k) => disp.params[k] && k in component.params).map((k) => `${k}=${fmt ? fmt(component.params[k]) : component.params[k]}`)];
      return items.length ? [{key: 'name', side: 'right', at: {x: 44, y: 22}, items}] : [];
    };
    return {node: g, bbox, valueText: valueText(component), labelSlots};
  }
  return {node: g, bbox, valueText: valueText(component)};
}
/** Two coupled coils with a core between them; dots at the first terminal (p1 / s1) of each winding. Pins at (0,10) (0,50) (60,10) (60,50). */
function switchSymbol(g, component, doc) {
  // contacts at (30,18) and (30,42); the blade lies open towards the right; the control pins end at a small coil box linked by a dashed line
  g.appendChild(mkSvg(doc, 'path', {d: 'M30 0V16M30 44V60M30 42L42 24M0 20H14M0 40H14M14 20H24V40H14Z'}));
  g.appendChild(mkSvg(doc, 'path', {d: 'M24 30H36', 'stroke-dasharray': '2 2'}));
  for (const y of [18, 42]) g.appendChild(mkSvg(doc, 'circle', {cx: 30, cy: y, r: 2, fill: 'currentColor', stroke: 'none'}));
  return {node: g, bbox: {x: 0, y: 0, w: 60, h: 60}, valueText: valueText(component)};
}
function transformerSymbol(g, component, doc) {
  const N = getDescriptor(component.type).symbol.windings, lay = transformerLayout(N);
  const arcs = (sweep) => `a3.5 3.5 0 0 ${sweep} 0 7`.repeat(4);   // four half-turns downwards (right-bulging with sweep 1, left with 0)
  let d = '';
  for (const w of lay.windings) d += w.left ? `M0 ${w.y}H20V${w.y + 6}${arcs(1)}V${w.y + 40}H0` : `M60 ${w.y}H40V${w.y + 6}${arcs(0)}V${w.y + 40}H60`;
  g.appendChild(mkSvg(doc, 'path', {d}));
  if (N === 2 && component.params.core === 'z') {
    // common-mode choke: a Z between the windings. The symbol is rotated 90 degrees to lie the windings horizontally, so the Z is drawn in the
    // inverse of the placement (rotation / mirror) and appears upright on the sheet, as in the usual EMI-filter drawings.
    const u = transformVector({x: 1, y: 0}, component.rotation ?? 0, !!component.mirror), v = transformVector({x: 0, y: 1}, component.rotation ?? 0, !!component.mirror);
    const pt = ([zx, zy]) => `${+(30 + u.x * zx + u.y * zy).toFixed(3)} ${+(lay.height / 2 + v.x * zx + v.y * zy).toFixed(3)}`;
    g.appendChild(mkSvg(doc, 'path', {d: `M${pt([-16, -5])}L${pt([16, -5])}L${pt([-16, 5])}L${pt([16, 5])}`}));
  } else g.appendChild(mkSvg(doc, 'path', {d: `M28 14V${lay.height - 14}M32 14V${lay.height - 14}`}));
  if (component.params.showDots !== false) for (const w of lay.windings) {   // dot at the first (dotted) terminal of every winding; "invert polarity" moves the secondary's to its other end
    const flipped = N === 2 && w.j === 2 && component.params.invert === true;
    g.appendChild(mkSvg(doc, 'circle', {cx: w.left ? 14 : 46, cy: w.y + (flipped ? 35 : 5), r: 1.8, fill: 'currentColor', stroke: 'none'}));
  }
  return {node: g, bbox: {x: 0, y: 0, w: 60, h: lay.height}, valueText: valueText(component), labelSlots: (disp, fmt) => transformerLabelSlots(component, disp, fmt)};
}
/**
 * Labels of a transformer by place: the information of each winding goes beside that winding, the coupling (k), the magnetizing
 * inductance and the turns ratios go above the two vertical bars, the name below. Pure: returns local-coordinate slots
 * [{key, side:'left'|'right'|'top'|'bottom', at:{x,y}, items:[text]}] (empty ones left out). `disp` = displayOf(component),
 * `fmt` formats a number (default: SPICE suffixes). The view uses them only while the label position is "auto".
 */
export function transformerLabelSlots(component, disp, fmt) {
  const p = component.params, N = getDescriptor(component.type).symbol.windings, lay = transformerLayout(N);
  const f = fmt ?? ((v) => { try { return formatEngineeringNumber(v); } catch { return String(v); } });
  const shown = (k) => disp.params?.[k] === true && k in p;
  const leak = p.mode === 'leakage';
  const top = [], windings = lay.windings.map((w) => ({w, items: []}));
  if (disp.value) top.push(leak ? `Lm=${formatEngineeringQuantity(f(p.lm),'H')}` : `k=${f(p.k)}`);
  for (const k of ['k', 'mut', 'lm']) if (shown(k) && !(k === 'k' && disp.value && !leak) && !(k === 'lm' && disp.value && leak)) top.push(`${k === 'k' ? 'k' : k === 'mut' ? 'M' : 'Lm'}=${k === 'k' ? f(p[k]) : formatEngineeringQuantity(f(p[k]),'H')}`);
  windings.forEach(({w, items}) => {
    const j = w.j;
    if (disp.value) items.push(leak ? `Ld${j}=${formatEngineeringQuantity(f(p['ll' + j]),'H')}` : `L${j}=${formatEngineeringQuantity(f(p['l' + j]),'H')}`);
    for (const k of ['l' + j, 'r' + j, 'll' + j, ...(j === 1 ? ['n1'] : [])]) if (shown(k) && !(disp.value && k === (leak ? 'll' + j : 'l' + j))) items.push(`${k === 'll' + j ? 'Ld' + j : k === 'l' + j ? 'L' + j : k}=${f(p[k])}`);
    if (j > 1 && shown('n' + j)) top.push(`n${j}/n1=${f(p['n' + j])}`);
  });
  const slots = [{key: 'top', side: 'top', at: {x: 30, y: -4}, items: top}];
  for (const {w, items} of windings) slots.push({key: 'w' + w.j, side: w.left ? 'left' : 'right', at: {x: w.left ? -4 : 64, y: w.y + 20}, items});
  slots.push({key: 'name', side: 'bottom', at: {x: 30, y: lay.height + 4}, items: disp.name ? [component.id] : []});
  return slots.filter((x) => x.items.length);
}
/**
 * Coupled inductor, one winding drawn vertically (pins a at the top, b at the bottom; three half-turns bulging to the right), the core bar right next to
 * the turns and the polarity dot just above the bar. Rotate / mirror it like any component: the bar always faces the partner you turn it towards.
 */
function cinductorSymbol(g, component, doc) {
  g.appendChild(mkSvg(doc, 'path', {d: 'M10 0v12a6 6 0 0 1 0 12a6 6 0 0 1 0 12a6 6 0 0 1 0 12v12'}));
  g.appendChild(mkSvg(doc, 'path', {d: 'M20 14V46'}));
  if (component.params.showDots !== false) g.appendChild(mkSvg(doc, 'circle', {cx: 20, cy: 8, r: 2, fill: 'currentColor', stroke: 'none'}));
  return {node: g, bbox: {x: 0, y: 0, w: 30, h: 60}, valueText: valueText(component), barAt: {x: 20, y: 30}};
}
function vgndSymbol(g, component, doc) {
  if (component.params.mode !== 'dc') {
    // not constant: a circle as big as the one of the common source (centre (10,5), the pin stays at (10,30)) with the waveform inside
    g.appendChild(mkSvg(doc, 'circle', {cx: 10, cy: 5, r: 15.2}));
    g.appendChild(mkSvg(doc, 'path', {d: 'M10 20.2V30'}));
    g.appendChild(waveDrawing(component, 10, 5, doc));
    g.appendChild(mkSvg(doc, 'line', {x1: 13, y1: 26, x2: 17, y2: 26})); g.appendChild(mkSvg(doc, 'line', {x1: 15, y1: 24, x2: 15, y2: 28}));
    return {node: g, bbox: {x: -5, y: -10, w: 30, h: 40}, valueText: valueText(component)};
  }
  const circle = component.params.style === 'circle';
  if (circle) { g.appendChild(mkSvg(doc, 'circle', {cx: 10, cy: 10, r: 9})); g.appendChild(mkSvg(doc, 'path', {d: 'M10 30V19'})); }
  else g.appendChild(mkSvg(doc, 'path', {d: 'M10 30V10M0 10H20'}));
  return {node: g, bbox: {x: 0, y: 0, w: 20, h: 30}, valueText: valueText(component)};
}
/**
 * PSIM-style meter: a circle with V or A, a RED lead on the + terminal (and a small +), the other lead plain. A voltmeter reads
 * V(+) - V(-); the voltmeter to ground reads V(+); the ammeter reads the current that enters + and leaves through - (the arrow of the
 * SPICE convention). The reading (after a run) is the label.
 */
function meterSymbol(g, component, d, doc) {
  const {width: w, height: h, letter, horizontal, single} = d.symbol, plus = d.ports[0].offset, minus = d.ports[1]?.offset;
  const cx = horizontal ? w / 2 : w / 2, cy = horizontal ? h / 2 : single ? 25 : h / 2, r = horizontal ? 10 : 15;
  g.appendChild(mkSvg(doc, 'circle', {cx, cy, r}));
  const lead = (a, b, cls) => g.appendChild(mkSvg(doc, 'line', {x1: a.x, y1: a.y, x2: b.x, y2: b.y, ...(cls ? {class: cls} : {})}));
  if (horizontal) { lead(plus, {x: cx - r, y: cy}, 'eev-meter-plus'); lead({x: cx + r, y: cy}, minus); }
  else { lead(plus, {x: cx, y: cy - r}, 'eev-meter-plus'); if (minus) lead({x: cx, y: cy + r}, minus); }
  const text = (t, x, y, size, cls) => { const n = mkSvg(doc, 'text', {x: 0, y: 0, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': size, 'font-weight': 600,
    fill: 'currentColor', stroke: 'none', transform: uprightTransform(component, x, y), ...(cls ? {class: cls} : {})}); n.textContent = t; g.appendChild(n); };
  text(letter, cx, cy, horizontal ? 12 : 16);
  if (horizontal) text('+', plus.x + 6, plus.y - 6, 10, 'eev-meter-sign');
  else { text('+', plus.x + 8, plus.y + 6, 10, 'eev-meter-sign'); if (minus) text('−', minus.x + 8, minus.y - 6, 10); }
  return {node: g, bbox: {x: 0, y: 0, w, h}, valueText: '', labelText: METER_READINGS.get(component.id) ?? ''};
}

/**
 * Net label (PSIM / KiCad global-label style): an elongated pentagon whose FLAT short side is joined to the pin (local
 * (0,0), outward direction -x) by a 10 px (one grid) lead line, the far end chamfered at 45 degrees into a blunt point; the name is drawn inside, centred.
 * Height 20 (two grid steps), width grows with the name (minimum 30). The outline rotates with the component but the text
 * is counter-rotated so it always reads left-to-right (horizontal box) or bottom-to-top (vertical box), never mirrored.
 */
function netLabelSymbol(g, component, doc) {
  const name = String(component.params.name ?? ''), h = 20, c = 6, w = Math.max(30, Math.ceil((7 * name.length + 18) / 10) * 10);
  const mk = (tag, attrs) => { const n = doc.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); return n; };
  const lead = 10;   // one grid step of terminal between the pin (0,0) and the flat side of the flag
  g.appendChild(mk('path', {d: `M0 0H${lead}`, fill: 'none'}));
  g.appendChild(mk('path', {d: `M${lead} ${-h / 2}H${lead + w - c}L${lead + w} ${-h / 2 + c}V${h / 2 - c}L${lead + w - c} ${h / 2}H${lead}Z`, fill: 'none'}));
  const u = transformVector({x: 1, y: 0}, component.rotation ?? 0, !!component.mirror), v = transformVector({x: 0, y: 1}, component.rotation ?? 0, !!component.mirror);
  const det = u.x * v.y - v.x * u.y, vertical = Math.abs(u.y) > Math.abs(u.x);
  // local matrix T = M^-1 . W, W = identity (horizontal box) or a quarter turn counter-clockwise (vertical box)
  const W = vertical ? [0, -1, 1, 0] : [1, 0, 0, 1];                       // [a b c d] of x' = a x + c y, y' = b x + d y
  const inv = [v.y / det, -u.y / det, -v.x / det, u.x / det];              // M^-1 as [a b c d]
  const mul = (A, B) => [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3]];
  const T = mul(inv, W).map((n) => (Object.is(n, -0) ? 0 : Math.round(n * 1e6) / 1e6));
  const cx = lead + (w - c / 2) / 2, cy = 0;
  const text = mk('text', {x: 0, y: 0, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': 11, 'font-weight': 600, fill: 'currentColor', stroke: 'none',
    transform: `translate(${cx} ${cy}) matrix(${T.join(' ')} 0 0)`});
  text.textContent = name;
  g.appendChild(text);
  return {node: g, bbox: {x: 0, y: -h / 2, w: w + lead, h}, valueText: '', hideLabel: true};   // the internal id (LBLn) is never drawn
}

/** Hide parameters that belong to a different waveform or BJT model. */
export function analogParamActive(component, name) {
  const spec = getDescriptor(component.type)?.parameterSchema?.[name];
  return isParameterActive(spec, component.params);
}
export const analogViewAdapter = Object.freeze({
  symbolRenderer: analogSymbolRenderer,
  numbers: Object.freeze({parse: (text, unit) => { try { return parseEngineeringQuantity(text, unit); } catch (error) { if (!/\s/.test(text) && (!unit || /^[+-]?\d+[a-zA-Z??]\d+$/.test(text))) return parseEngineeringNumber(text); throw error; } }, format: formatEngineeringNumber, hintKey:'spice.unitsHint'}),
  paramActive: analogParamActive,
  unitPx: TSCIRCUIT_UNIT_PX
});
