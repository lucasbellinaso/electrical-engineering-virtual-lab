// Shared controlled sources of EEVL Spice and Fast Sim (docs/SHARED-COMPONENTS.md, section 3.1 "Fontes controladas por sinal").
// Pure geometry and drawing data, without DOM, domain or engine (same pattern as meter-symbols.js, whose renderer appendMeterDrawing draws
// these too): each workspace decides what the control signal is (a node voltage referred to ground in the Spice, a real signal in Fast Sim).
//
// Two types, the same drawing as the Fast Sim always had: `vcontrolled` (voltage, + and - inside the diamond) and `icontrolled` (current,
// arrow p -> n inside). Two styles (`symbolStyle`):
//  - `pin`:  the control signal enters through the signal pin `u` on top (filled square);
//  - `name`: no signal pin; the signal is written inside the diamond (`signal` parameter): a signal name (named meter, net label) or, in the Spice,
//            the measurement of a component with that measurement turned on, I(R1) / V(C1).
// Coordinates: px, y down, local frame, editor grid of 10 px; every pin is a multiple of 10 (p (0,20), n (60,20), u (30,0)), so the pins stay on
// the grid in the 8 orientations. Port ids are stable across styles: switching from `pin` to `name` only removes `u`.
import {isSignalName, bboxOf} from './meter-symbols.js?v=1.1.183';

export const CONTROLLED_SOURCE_TYPES = Object.freeze(['vcontrolled', 'icontrolled']);
/** Styles of a controlled source (parameter `symbolStyle`); the first one is the default. */
export const CONTROLLED_STYLES = Object.freeze(['pin', 'name']);
/** Styles in which each parameter is active (`when` of the schemas). */
export const CONTROLLED_PARAM_STYLES = Object.freeze({signal: ['name']});
const MEASURE_RE = /^([IV])\(([A-Za-z][A-Za-z0-9_.$:-]{0,63})\)$/i;

/**
 * Control signal written in a `name`-style source -> {kind:'signal', name} (a signal name: named meter or net label), {kind:'current', component}
 * (I(R1): the current measured in R1) or {kind:'voltage', component} (V(C1): the voltage measured across C1). Null when the text is none of them.
 * The current / voltage forms only exist in the Spice (the components' V / I measurements); Fast Sim takes signal names.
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
  if (typeof s !== 'string' || s.trim() === '') return {param: 'signal', key: 'inspector.err.controlSignalRequired', message: 'A control signal is required: a signal name, I(component) or V(component).'};
  const c = parseControlSignal(s);
  if (!c || (!measures && c.kind !== 'signal')) return {param: 'signal', key: measures ? 'inspector.err.controlSignalInvalid' : 'inspector.err.controlSignalName', message: measures
    ? `Invalid control signal "${s}": a signal name (letter, then letters, digits or _), I(component) or V(component).`
    : `Invalid control signal "${s}": a signal name (letter, then letters, digits or _).`};
  return null;
}

const path = (d, extra = {}) => ({tag: 'path', attrs: {d, fill: 'none', ...extra}});
const signalPin = (x, y) => ({tag: 'rect', role: 'signal-pin', attrs: {x: x - 3, y: y - 3, width: 6, height: 6, fill: 'currentColor', stroke: 'none'}});
const text = (t, x, y, size, extra = {}) => ({text: t, x, y, size, weight: 600, italic: false, prefer: 'center', ...extra});
/** Font size of the signal written inside the diamond: fits about 24 px (0.6 em per character), between 6 and 11 px. */
export const signalTextSize = (s) => Math.max(6, Math.min(11, Math.floor(24 / (0.6 * Math.max(1, String(s).length)) * 2) / 2));

/**
 * Drawing of a controlled source: {pins, strokes, texts, bbox, body} (shape of meter-symbols.js, drawn by view/meter-render.js appendMeterDrawing).
 * `type` = vcontrolled | icontrolled. Leads p (0,20) and n (60,20), diamond centred at (30,20) with half-diagonal 14; `pin` adds the signal pin u
 * at (30,0); `name` writes `signal` inside the diamond and moves the + / - (or the arrow) above the leads.
 */
export function controlledSourceSymbol(type, params = {}) {
  const current = type === 'icontrolled', style = controlledStyle(params), pins = [], strokes = [], texts = [];
  pins.push({id: 'p', x: 0, y: 20, kind: 'electrical', side: 'l'}, {id: 'n', x: 60, y: 20, kind: 'electrical', side: 'r'});
  strokes.push(path('M0 20H16M44 20H60'), path('M30 6L44 20L30 34L16 20Z', {'data-part': 'diamond'}));
  if (style === 'pin') {
    pins.push({id: 'u', x: 30, y: 0, kind: 'signal', side: 't'});
    strokes.push(path('M30 3V6'), signalPin(30, 0));
    if (current) strokes.push(path('M22 20H33'), path('M38 20L32 16.5V23.5Z', {fill: 'currentColor', 'data-part': 'arrow'}));
    else texts.push(text('+', 23, 20, 10, {role: 'plus'}), text('−', 37, 20, 10, {role: 'minus'}));
  } else {
    const s = String(params.signal ?? '');
    if (s) texts.push(text(s, 30, 20, signalTextSize(s), {italic: true, role: 'name'}));
    if (current) strokes.push(path('M3 12H9'), path('M14 12L8 9V15Z', {fill: 'currentColor', 'data-part': 'arrow'}));
    else texts.push(text('+', 8, 12, 10, {role: 'plus'}), text('−', 52, 12, 10, {role: 'minus'}));
  }
  return {pins, strokes, texts, bbox: bboxOf(strokes, texts, pins), body: {w: 60, h: 40}};
}
/** Ports of a controlled source: [{id, kind, x, y, side}] (local, multiples of 10). */
export const controlledSourcePorts = (type, params = {}) => controlledSourceSymbol(type, params).pins;
