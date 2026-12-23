// Shared controlled sources of EEVL Spice and FastSim (docs/SHARED-COMPONENTS.md, section 3.1 "Fontes controladas por sinal").
// Pure geometry and drawing data, without DOM, domain or engine (same pattern as meter-symbols.js, whose renderer appendMeterDrawing draws
// these too): each workspace decides what the control signal is (a node voltage referred to ground in the Spice, a real signal in FastSim).
//
// Two types, the same drawing as the FastSim always had: `vcontrolled` (voltage, + and - inside the diamond) and `icontrolled` (current,
// open arrow p -> n inside). Two styles (`symbolStyle`):
//  - `pin`:  the control signal enters through the signal pin `u` on top (filled square);
//  - `name`: no signal pin; the signal is written outside, above the diamond (`signal` parameter), after the gain when it is not 1 ("2.5 i_L2", a
//            space only; no k / m / M prefixes: large or small gains are written 5·10³): a signal name (named meter, net label) or, in the Spice, the measurement of a component with that measurement turned
//            on, I(R1) / V(C1).
// Coordinates: px, y down, local frame, editor grid of 10 px; every pin is a multiple of 10 (p (0,20), n (60,20), u (30,0)), so the pins stay on
// the grid in the 8 orientations. Port ids are stable across styles: switching from `pin` to `name` only removes `u`.
import {isSignalName, bboxOf, splitSignalName} from './meter-symbols.js?v=1.1.183';

export const CONTROLLED_SOURCE_TYPES = Object.freeze(['vcontrolled', 'icontrolled']);
/** Styles of a controlled source (parameter `symbolStyle`); the first one is the default. */
export const CONTROLLED_STYLES = Object.freeze(['pin', 'name']);
/** Contact switches also take `timed`: no pin and no signal; the contacts start as `contact0` and change at the instants `tFlip` and `tBack`. */
export const SWITCH_STYLES = Object.freeze([...CONTROLLED_STYLES, 'timed']);
export const timedSwitch = (params) => params?.symbolStyle === 'timed';
/** Styles in which each parameter is active (`when` of the schemas). */
export const CONTROLLED_PARAM_STYLES = Object.freeze({signal: ['name']});
const MEASURE_RE = /^([IV])\(([A-Za-z][A-Za-z0-9_.$:-]{0,63})\)$/i;

/**
 * Control signal written in a `name`-style source -> {kind:'signal', name} (a signal name: named meter or net label), {kind:'current', component}
 * (I(R1): the current measured in R1) or {kind:'voltage', component} (V(C1): the voltage measured across C1). Null when the text is none of them.
 * The current / voltage forms only exist in the Spice (the components' V / I measurements); FastSim takes signal names.
 */
export function parseControlSignal(text) {
  const s = String(text ?? '').trim();
  const m = MEASURE_RE.exec(s);
  if (m) return {kind: m[1].toUpperCase() === 'I' ? 'current' : 'voltage', component: m[2]};
  return isSignalName(s) ? {kind: 'signal', name: s} : null;
}
export const isControlSignal = (s) => parseControlSignal(s) !== null;
/** Effective style of a controlled source. */
export const controlledStyle = (params) => (CONTROLLED_STYLES.includes(params?.symbolStyle) ? params.symbolStyle : CONTROLLED_STYLES[0]);
/**
 * Cross-field rule (inspector before Apply, netlist): the `name` style needs a control signal that parses. `measures` (default true) allows I()/V().
 * Returns null or {param, key, message}.
 */
export function validateControlledParams(params = {}, {measures = true} = {}) {
  if (controlledStyle(params) !== 'name') return null;
  const s = params.signal;
  if (typeof s !== 'string' || s.trim() === '') return {param: 'signal', pending: true, key: 'inspector.err.controlSignalRequired', message: 'A control signal is required: a signal name, I(component) or V(component).'};
  const c = parseControlSignal(s);
  if (!c || (!measures && c.kind !== 'signal')) return {param: 'signal', key: measures ? 'inspector.err.controlSignalInvalid' : 'inspector.err.controlSignalName', message: measures
    ? `Invalid control signal "${s}": a signal name (letter, then letters, digits or _), I(component) or V(component).`
    : `Invalid control signal "${s}": a signal name (letter, then letters, digits or _).`};
  return null;
}

/**
 * Gain written before the signal: {lead, exp}. Plain decimal (up to 4 significant digits) for 0.01 <= |g| < 1000; otherwise mantissa·10 with the
 * exponent `exp` drawn as a superscript (5000 -> {lead: '5·10', exp: '3'}; 0.002 -> {lead: '2·10', exp: '−3'}). No SI prefixes. A gain that is not a
 * finite number (a FastSim expression) is written as given. Null when the gain is 1 (not shown).
 */
export function gainLead(gain) {
  if (gain === undefined || gain === '') return null;
  const g = Number(gain);
  if (!Number.isFinite(g)) return {lead: String(gain).trim(), exp: ''};
  if (g === 1) return null;
  const minus = (s) => s.replace('-', '−'), trim = (x) => String(Number(x.toPrecision(4)));
  const a = Math.abs(g);
  if (a === 0 || (a >= 0.01 && a < 1000)) return {lead: minus(trim(g)), exp: ''};
  let e = Math.floor(Math.log10(a)), m = g / 10 ** e;
  if (Math.abs(Number(m.toPrecision(4))) >= 10) { e += 1; m = g / 10 ** e; }
  const ms = trim(m);
  return {lead: minus(ms === '1' ? '' : ms === '-1' ? '-' : ms + '·') + '10', exp: minus(String(e))};
}

const path = (d, extra = {}) => ({tag: 'path', attrs: {d, fill: 'none', ...extra}});
const signalPin = (x, y) => ({tag: 'rect', role: 'signal-pin', attrs: {x: x - 3, y: y - 3, width: 6, height: 6, fill: 'currentColor', stroke: 'none'}});
const text = (t, x, y, size, extra = {}) => ({text: t, x, y, size, weight: 600, italic: false, prefer: 'center', ...extra});

/**
 * Drawing of a controlled source: {pins, strokes, texts, bbox, body} (shape of meter-symbols.js, drawn by view/meter-render.js appendMeterDrawing).
 * `type` = vcontrolled | icontrolled. Leads p (0,20) and n (60,20), diamond centred at (30,20) with half-diagonal 14, + and - (or the open arrow)
 * inside; `pin` adds the signal pin u at (30,0); `name` writes the signal above the diamond, after the gain (gainLead) when it is not 1.
 */
export function controlledSourceSymbol(type, params = {}) {
  const current = type === 'icontrolled', style = controlledStyle(params), pins = [], strokes = [], texts = [];
  pins.push({id: 'p', x: 0, y: 20, kind: 'electrical', side: 'l'}, {id: 'n', x: 60, y: 20, kind: 'electrical', side: 'r'});
  strokes.push(path('M0 20H16M44 20H60'), path('M30 6L44 20L30 34L16 20Z', {'data-part': 'diamond'}));
  if (style === 'pin') {
    pins.push({id: 'u', x: 30, y: 0, kind: 'signal', side: 't'});
    strokes.push(path('M30 3V6'), signalPin(30, 0));
  } else {
    const s = String(params.signal ?? '').trim();
    if (s) {
      const named = parseControlSignal(s)?.kind === 'signal', {base, sub} = named ? splitSignalName(s) : {base: s, sub: ''}, g = gainLead(params.gain);
      texts.push(text(base, 30, 3, 12, {sub, lead: g?.lead ?? '', leadExp: g?.exp ?? '', italic: named, prefer: 'up', role: 'name'}));
    }
  }
  if (current) strokes.push(path('M22 20H37'), path('M32 16L37 20L32 24', {'data-part': 'arrow'}));
  else texts.push(text('+', 23, 20, 10, {role: 'plus'}), text('−', 37, 20, 10, {role: 'minus'}));
  return {pins, strokes, texts, bbox: bboxOf(strokes, texts, pins), body: {w: 60, h: 40}};
}
/** Ports of a controlled source: [{id, kind, x, y, side}] (local, multiples of 10). */
export const controlledSourcePorts = (type, params = {}) => controlledSourceSymbol(type, params).pins;
