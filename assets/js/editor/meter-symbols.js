// Shared meter symbols of EEVL Spice and Fast Sim (docs/SHARED-COMPONENTS.md, section 3.4 "Medidores").
// Pure geometry and drawing data, without DOM, domain or engine (same pattern as block-symbols.js): a workspace adapter turns
// the strokes and texts into SVG nodes and decides what each port means in its engine. Nothing here is evaluated.
//
// Coordinates: px, y down, local frame of the component, editor grid of 10 px. EVERY pin is a multiple of 10 for every style
// and parameter value, so the pins stay on the grid in the 8 orientations (4 rotations x mirror): rotation and mirror map
// multiples of 10 to multiples of 10. Port ids are stable across styles: `p` (+), `n` (-), `out` (signal). A port that exists
// in two styles keeps its id, so switching style keeps its wires (commands.setParam follows them).
//
// Texts never rotate or mirror: the adapter draws each one upright at its (rotated) anchor point with uprightTransform and
// picks text-anchor / dominant-baseline from `prefer` with labelAnchor (editor/upright-text.js).

export const METER_GRID = 10;
/**
 * How the palette (component catalog) draws a meter, whatever its default style once placed: the voltmeter shows the circle with V (`differential`
 * style), with its two connections on top and below (rotated 90 degrees). Only the miniature changes, the placed component keeps its default.
 */
export const METER_PALETTE_PREVIEW = Object.freeze({voltmeter: Object.freeze({params: Object.freeze({symbolStyle: 'differential'}), rotation: 90})});
/** Voltage meter styles (parameter `symbolStyle`); the first one is the default. */
export const VOLTMETER_STYLES = Object.freeze(['circle', 'differential', 'amplifier', 'name', 'signs']);
/** Current meter styles (parameter `symbolStyle` of the ammeter); the first one is the default. */
/** Rows of the voltmeter's symbol picker (inspector): referred to ground, then differential (see voltmeterTraits). */
export const VOLTMETER_STYLE_ROWS = Object.freeze([Object.freeze(['circle', 'name']), Object.freeze(['differential', 'amplifier', 'signs'])]);
export const AMMETER_STYLES = Object.freeze(['circle', 'arrow', 'hall']);
/** Layout of the `signs` style: vertical distance from the name to the + / - signs and horizontal gap from the connection points to the signs (px). */
export const SIGN_HEIGHT = Object.freeze({min: 12, max: 40, step: 2, default: 30});
export const SIGN_GAP = Object.freeze({min: 6, max: 30, step: 2, default: 20});
/** Signal names: an identifier (letter, then letters, digits or _), up to 24 characters; `v_C1` is drawn v with subscript C1. */
export const SIGNAL_NAME_PATTERN = '^[A-Za-z][A-Za-z0-9_]{0,23}$';
const SIGNAL_RE = new RegExp(SIGNAL_NAME_PATTERN);
/** True for a usable signal name: an identifier that is not ground ("0", "gnd") nor an automatic node name (N001, n2). */
export const isSignalName = (s) => typeof s === 'string' && SIGNAL_RE.test(s) && !/^n\d+$/i.test(s) && !/^gnd$/i.test(s);

const isOn = (v) => v === true || v === 1 || v === '1' || v === 'true';
const styleOf = (p) => (VOLTMETER_STYLES.includes(p?.symbolStyle) ? p.symbolStyle : VOLTMETER_STYLES[0]);
const clampStep = (v, s) => { const x = Number(v); if (!Number.isFinite(x)) return s.default; return Math.min(s.max, Math.max(s.min, x)); };

/**
 * Effective meaning of the parameters of a voltage meter: {style, grounded, output, named}. `circle` is referred to ground and `differential` has
 * the - pin, both with the signal output of `output`; `amplifier` is differential with a signal output; `name` is referred to ground; `signs` is differential; `name` and `signs` have no separate signal
 * pin: the name IS the measured signal.
 */
export function voltmeterTraits(params = {}) {
  const style = styleOf(params);
  if (style === 'amplifier') return {style, grounded: false, output: true, named: false};
  if (style === 'name') return {style, grounded: true, output: false, named: true};
  if (style === 'signs') return {style, grounded: false, output: false, named: true};
  return {style, grounded: style === 'circle', output: isOn(params.output), named: false};
}
/**
 * Parameters of a voltage meter that are active (shown, validated) for the current style.
 */
export function voltmeterParamActive(name, params = {}) {
  const style = styleOf(params);
  switch (name) {
    case 'symbolStyle': return true;
    case 'output': return style === 'circle' || style === 'differential';
    case 'name': return style === 'name' || style === 'signs';
    case 'signHeight': case 'signGap': return style === 'signs';
    default: return true;
  }
}
/** Styles in which each layout parameter is active (`when` of the schemas: {symbolStyle:[...]}). */
export const VOLTMETER_PARAM_STYLES = Object.freeze({output: ['circle', 'differential'], name: ['name', 'signs'], signHeight: ['signs'], signGap: ['signs']});
/**
 * Cross-field rule of a voltage meter (run by the inspector before Apply and by the netlist): the `name` and `signs` styles need a
 * signal name. Returns null or {param, key, message}. Uniqueness among the document's signals is checked by the caller (it needs the document).
 */
export function validateVoltmeterParams(params = {}) {
  const t = voltmeterTraits(params);
  if (!t.named) return null;
  const s = params.name;
  if (typeof s !== 'string' || s === '') return {param: 'name', pending: true, key: 'inspector.err.meterNameRequired', message: 'A signal name is required for this meter type.'};
  if (!isSignalName(s)) return {param: 'name', key: 'inspector.err.meterNameInvalid', message: `Invalid signal name "${s}": a letter, then letters, digits or _ (up to 24), not an automatic node name (N001) nor gnd.`};
  return null;
}

/** Pin position (y) of the `signs` connection points: the sign height rounded to the 10 px grid (at least one step). */
export const signsPinOffset = (h) => METER_GRID * Math.max(1, Math.round(clampStep(h, SIGN_HEIGHT) / METER_GRID));

const R = 15;                                   // circle radius of the circle style
const path = (d, extra = {}) => ({tag: 'path', attrs: {d, fill: 'none', ...extra}});
const dot = (cx, cy, r, role) => ({tag: 'circle', role, attrs: {cx, cy, r, fill: 'currentColor', stroke: 'none'}});
/** Filled square signal pin (6 x 6) centred on the pin. */
const signalPin = (x, y) => ({tag: 'rect', role: 'signal-pin', attrs: {x: x - 3, y: y - 3, width: 6, height: 6, fill: 'currentColor', stroke: 'none'}});
const pin = (id, x, y, kind = 'electrical', side) => ({id, x, y, kind, side});
const text = (t, x, y, size, extra = {}) => ({text: t, x, y, size, weight: 600, italic: false, prefer: 'center', ...extra});
/** Name text, `v_C1` -> base `v` with subscript `C1` (as nameTex of the Fast Sim). */
export function splitSignalName(s) {
  const m = /^([A-Za-z]+)_([A-Za-z0-9]+)$/.exec(String(s ?? ''));
  return m ? {base: m[1], sub: m[2]} : {base: String(s ?? ''), sub: ''};
}
/** Rough width (px) of a text of `size` (0.6 em per character; a subscript at 0.75 of the size): only for bounding boxes. */
export const textWidth = (t, size, sub = '', lead = '', leadExp = '') => 0.6 * size * ((lead ? String(lead).length + 1 : 0) + String(t).length + 0.75 * (String(sub).length + String(leadExp).length));
/** Linear part of a placement (mirror x, then clockwise rotation, y down), as document.js transformVector: kept here so the module has no import. */
const ORIENT = (rot, mirror) => ([x, y]) => { const u = mirror ? -x : x; return rot === 90 ? [-y, u] : rot === 180 ? [-u, -y] : rot === 270 ? [y, -u] : [u, y]; };
const INVERSE = (rot, mirror) => ([x, y]) => { const [a, b] = rot === 90 ? [y, -x] : rot === 180 ? [-x, -y] : rot === 270 ? [-y, x] : [x, y]; return [mirror ? -a : a, b]; };
/** The 8 placements of a component: 4 rotations x mirror. */
export const ORIENTATIONS = Object.freeze([0, 90, 180, 270].flatMap((rotation) => [false, true].map((mirror) => Object.freeze({rotation, mirror}))));
/**
 * Local box {x0, y0, x1, y1} that holds one text in all 8 orientations: the text is upright on the screen, so for each placement its screen
 * box (side of the anchor chosen by the turned preference, as labelAnchor does) is mapped back to the local frame.
 */
function textBox(t) {
  const w = textWidth(t.text, t.size, t.sub, t.lead, t.leadExp), h = t.size, d = PREFER_VECTORS[t.prefer] ?? [0, 0];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const {rotation, mirror} of ORIENTATIONS) {
    const [wx, wy] = ORIENT(rotation, mirror)(d), inv = INVERSE(rotation, mirror), at = textAnchorAt(t, rotation, mirror);
    const xs = wx > 0 ? [0, w] : wx < 0 ? [-w, 0] : [-w / 2, w / 2], ys = wy > 0 ? [0, h] : wy < 0 ? [-h, 0] : [-h / 2, h / 2];
    for (const X of xs) for (const Y of ys) { const [lx, ly] = inv([X, Y]); x0 = Math.min(x0, at.x + lx); y0 = Math.min(y0, at.y + ly); x1 = Math.max(x1, at.x + lx); y1 = Math.max(y1, at.y + ly); }
  }
  return {x0, y0, x1, y1};
}
/**
 * Local anchor point of a text for one placement. A text with `stack: [dx, dy]` moves by that local offset when its preferred direction
 * turns VERTICAL on the screen (rotation 90 / 270 for 'right'): texts that were one above the other then stand in one row, and the shift
 * puts this one on the next line instead of over its neighbours (the name of the `signs` style, between + and -).
 */
export function textAnchorAt(t, rotation = 0, mirror = false) {
  if (!t.stack) return {x: t.x, y: t.y};
  const [wx] = ORIENT(rotation, mirror)(PREFER_VECTORS[t.prefer] ?? [0, 0]);
  return wx === 0 && (PREFER_VECTORS[t.prefer] ?? [0, 0]).some((v) => v !== 0) ? {x: t.x + t.stack[0], y: t.y + t.stack[1]} : {x: t.x, y: t.y};
}
/** Unit-ish local vectors of the text preferences (see labelAnchor). */
export const PREFER_VECTORS = Object.freeze({center: [0, 0], up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0], 'up-right': [1, -1], 'up-left': [-1, -1], 'down-right': [1, 1], 'down-left': [-1, 1]});

export function bboxOf(strokes, texts, pins) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (a, b, c, d) => { x0 = Math.min(x0, a); y0 = Math.min(y0, b); x1 = Math.max(x1, c); y1 = Math.max(y1, d); };
  for (const p of pins) add(p.x - 3, p.y - 3, p.x + 3, p.y + 3);
  for (const s of strokes) {
    const a = s.attrs;
    if (s.tag === 'circle') add(a.cx - a.r, a.cy - a.r, a.cx + a.r, a.cy + a.r);
    else if (s.tag === 'ellipse') add(a.cx - a.rx, a.cy - a.ry, a.cx + a.rx, a.cy + a.ry);
    else if (s.tag === 'rect') add(a.x, a.y, a.x + a.width, a.y + a.height);
    else { const n = String(a.d ?? a.points ?? '').match(/-?\d+(\.\d+)?/g)?.map(Number) ?? []; for (let i = 0; i + 1 < n.length; i += 2) add(n[i], n[i + 1], n[i], n[i + 1]); }
  }
  for (const t of texts) { const b = textBox(t); add(b.x0, b.y0, b.x1, b.y1); }
  // rounded OUTWARD to 0.1 px, so the box never cuts a text edge (e.g. -9.65 -> -9.7)
  const lo = (v) => Math.floor(v * 10 + 1e-9) / 10, hi = (v) => Math.ceil(v * 10 - 1e-9) / 10, X0 = lo(x0), Y0 = lo(y0);
  return {x: X0, y: Y0, w: Math.round((hi(x1) - X0) * 10) / 10, h: Math.round((hi(y1) - Y0) * 10) / 10};
}

/**
 * Ports of a voltage meter: [{id, kind:'electrical'|'signal', x, y, side}] (local, multiples of 10).
 */
export function voltmeterPorts(params = {}) { return voltmeterSymbol(params).pins; }

/**
 * Drawing of a voltage meter: {pins, strokes, texts, bbox}.
 *  - pins: [{id, x, y, kind:'electrical'|'signal', side}]
 *  - strokes: [{tag:'path'|'circle'|'rect', attrs, role?}] (fill 'none' -> stroke in the component colour; fill 'currentColor' -> filled
 *    in the component colour: polarity dot, signal pin, connection points). No colour is fixed here.
 *  - texts: [{text, sub?, lead?, x, y, size, weight, italic, prefer, role}] drawn upright (`lead`: an upright prefix and a space, as the gain of a controlled source, with `leadExp` as its superscript); `prefer` is the local direction from the anchor point
 *    towards the text ('center' = centred on the point), turned with the component by labelAnchor.
 *  - bbox: {x, y, w, h} containing strokes, pins and texts in every orientation.
 *  - body: {w, h} box from the origin with every pin on its edges (automatic layout).
 * + pin at (20, 0). circle: circle centre (20, 30) r 15 (leads of 15 px so the centre and the signal pin are on the grid),
 * - pin at (20, 60), signal pin at (60, 30); amplifier: inputs (0, 20) and (0, 40), signal pin (80, 30); name: the point (20, 0); signs:
 * points (20, 0) and (20, 2P) with P = the sign height rounded to the grid.
 */
export function voltmeterSymbol(params = {}) {
  const t = voltmeterTraits(params), pins = [], strokes = [], texts = [];
  if (t.style === 'circle' || t.style === 'differential') {
    pins.push(pin('p', 20, 0, 'electrical', 't'));
    strokes.push(path(`M20 0V${30 - R}`), {tag: 'circle', role: 'body', attrs: {cx: 20, cy: 30, r: R, fill: 'none'}}, dot(27, 5, 1.8, 'polarity'));
    if (!t.grounded) { pins.push(pin('n', 20, 60, 'electrical', 'b')); strokes.push(path(`M20 ${30 + R}V60`)); }
    if (t.output) { pins.push(pin('out', 60, 30, 'signal', 'r')); strokes.push(path(`M${20 + R} 30H57`), signalPin(60, 30)); }
    texts.push(text('V', 20, 30, 16, {role: 'letter'}));
  } else if (t.style === 'amplifier') {
    // narrow trapezoid (no text inside), separate output triangle (8 px gap, no line between them), lead to the signal pin
    pins.push(pin('p', 0, 20, 'electrical', 'l'), pin('n', 0, 40, 'electrical', 'l'), pin('out', 80, 30, 'signal', 'r'));
    strokes.push(path('M0 20H20M0 40H20'), path('M20 10L34 18V42L20 50Z', {'data-part': 'trapezoid'}), path('M42 22V38L56 30Z', {'data-part': 'triangle'}),
      path('M56 30H77'), signalPin(80, 30), dot(8, 13, 1.8, 'polarity'));
  } else if (t.style === 'name') {
    // ground-referred: only a point of the wire's thickness with the signal name beside it (the point is the connection point)
    pins.push(pin('p', 20, 0, 'electrical', 'l'));
    strokes.push(dot(20, 0, 0.9, 'point'));
    const {base, sub} = splitSignalName(params.name);
    texts.push(text(base, 26, -5, 13, {sub, italic: true, prefer: 'up-right', role: 'name'}));
  } else {
    // signs: name in the middle, + above and - below it, left-aligned on one column; the two connection points to the left of the signs, on the grid
    const h = clampStep(params.signHeight, SIGN_HEIGHT), g = clampStep(params.signGap, SIGN_GAP), P = signsPinOffset(h);
    pins.push(pin('p', 20, 0, 'electrical', 'l'), pin('n', 20, 2 * P, 'electrical', 'l'));
    strokes.push(dot(20, 0, 0.9, 'point'), dot(20, 2 * P, 0.9, 'point'));
    const {base, sub} = splitSignalName(params.name);
    // the three texts start at the column x = 20 + g and grow AWAY from the points (prefer 'right'), so in no orientation they reach the wires
    texts.push(text('+', 20 + g, P - h, 12, {role: 'plus', prefer: 'right'}), text('−', 20 + g, P + h, 12, {role: 'minus', prefer: 'right'}), text(base, 20 + g, P, 13, {sub, italic: true, prefer: 'right', role: 'name', stack: [15, 0]}));
  }
  return {pins, strokes, texts, bbox: bboxOf(strokes, texts, pins), body: bodyOf(t.style, params)};
}
/**
 * Body box {w, h} from the local origin with EVERY pin on one of its edges (what the automatic layout of Fast Sim requires: pins are entered from
 * outside the box). The drawing may pass it (texts, the circle of a grounded meter); `bbox` is the full drawing.
 */
function bodyOf(style, params) {
  if (style === 'circle' || style === 'differential') return {w: 60, h: 60};
  if (style === 'amplifier') return {w: 80, h: 60};
  if (style === 'name') return {w: 40, h: 20};
  return {w: 40, h: 2 * signsPinOffset(params.signHeight)};
}

/**
 * Effective meaning of the parameters of a current meter: {style, output, named}. `circle`: signal pin when `output` is on; `arrow`: no
 * signal pin, the (required) name IS the measured signal; `hall`: signal pin always, the name is optional (when given it is also the signal).
 */
export function ammeterTraits(params = {}) {
  const style = AMMETER_STYLES.includes(params?.symbolStyle) ? params.symbolStyle : AMMETER_STYLES[0];
  if (style === 'arrow') return {style, output: false, named: true};
  if (style === 'hall') return {style, output: true, named: typeof params.name === 'string' && params.name !== ''};
  return {style, output: isOn(params.output), named: false};
}
/** Styles in which each layout parameter of the current meter is active (`when` of the schemas). */
export const AMMETER_PARAM_STYLES = Object.freeze({output: ['circle'], name: ['arrow', 'hall']});
/**
 * Cross-field rule of a current meter: the `arrow` style needs a signal name; a name given to `hall` must be valid. Returns null or {param, key, message}
 * (same keys as the voltmeter). Uniqueness among the document's signals is checked by the caller.
 */
export function validateAmmeterParams(params = {}) {
  const style = AMMETER_STYLES.includes(params?.symbolStyle) ? params.symbolStyle : AMMETER_STYLES[0];
  if (style === 'circle') return null;
  const s = params.name;
  if (style === 'arrow' && (typeof s !== 'string' || s === '')) return {param: 'name', pending: true, key: 'inspector.err.meterNameRequired', message: 'A signal name is required for this meter type.'};
  if (typeof s === 'string' && s !== '' && !isSignalName(s)) return {param: 'name', key: 'inspector.err.meterNameInvalid', message: `Invalid signal name "${s}": a letter, then letters, digits or _ (up to 24), not an automatic node name (N001) nor gnd.`};
  return null;
}
/**
 * Drawing of a current meter: {pins, strokes, texts, bbox, body} (as voltmeterSymbol). The current enters `p` and leaves through `n`; the
 * circle has a polarity dot by `p` (the arrow of the other two already gives the direction); leads of one grid step; no red; open arrows.
 * The three styles are 40 px between the connection points.
 *  - circle: circle r 10 with A, p (0, 10), n (40, 10), signal pin (20, 30) when `output` is on;
 *  - arrow: only the arrow on the wire and the (required) name above it, p (0, 10), n (40, 10), no signal pin;
 *  - hall: small oval around the wire with the arrow after it (on the wire), p (0, 10), n (40, 10), signal pin (20, 30) always; optional name.
 */
export function ammeterSymbol(params = {}) {
  const t = ammeterTraits(params), pins = [], strokes = [], texts = [];
  const {base, sub} = splitSignalName(params.name);
  if (t.style === 'circle') {
    pins.push(pin('p', 0, 10, 'electrical', 'l'), pin('n', 40, 10, 'electrical', 'r'));
    strokes.push(path('M0 10L10 10M30 10L40 10'), {tag: 'circle', role: 'body', attrs: {cx: 20, cy: 10, r: 10, fill: 'none'}}, dot(8, 3, 1.8, 'polarity'));
    if (t.output) { pins.push(pin('out', 20, 30, 'signal', 'b')); strokes.push(path('M20 20L20 27'), signalPin(20, 30)); }
    texts.push(text('A', 20, 10, 12, {role: 'letter'}));
  } else if (t.style === 'arrow') {
    pins.push(pin('p', 0, 10, 'electrical', 'l'), pin('n', 40, 10, 'electrical', 'r'));
    strokes.push(path('M0 10L40 10'), path('M18 5L26 10L18 15', {'data-part': 'arrow'}));
    if (base) texts.push(text(base, 24, -2, 13, {sub, italic: true, prefer: 'up', role: 'name'}));   // above the arrow, clear of the polarity dot and the wire
  } else {
    pins.push(pin('p', 0, 10, 'electrical', 'l'), pin('n', 40, 10, 'electrical', 'r'), pin('out', 20, 30, 'signal', 'b'));
    strokes.push(path('M0 10L40 10'), {tag: 'ellipse', role: 'body', attrs: {cx: 20, cy: 10, rx: 4, ry: 9, fill: 'none'}}, path('M28 6L34 10L28 14', {'data-part': 'arrow'}),
      path('M20 19L20 27'), signalPin(20, 30));
    if (base) texts.push(text(base, 26, -2, 13, {sub, italic: true, prefer: 'up-right', role: 'name'}));   // beside the top of the oval, growing away from it
  }
  const body = {w: 40, h: t.output ? 30 : 20};
  return {pins, strokes, texts, bbox: bboxOf(strokes, texts, pins), body};
}
/** Ports of a current meter: [{id, kind, x, y, side}] (local, multiples of 10). */
export function ammeterPorts(params = {}) { return ammeterSymbol(params).pins; }
