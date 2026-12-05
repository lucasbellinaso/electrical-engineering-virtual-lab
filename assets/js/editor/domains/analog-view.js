// Analog adapter for the generic editor view: symbol renderer (spice-ts symbols for R/C/L/V/I/D/ground, tscircuit
// images for visual-only types), SPICE number parser/formatter and mode-dependent parameter visibility.
// Builds SVG nodes with createElementNS; element names/attributes are checked against the whitelist of
// schematic/render.js. tscircuit SVG files are only referenced as <image href> resources, never inlined.
import {getSymbol, groundSymbol} from '../../../vendor/spice-ts/schematic/symbols.js';
import {SYMBOL_TAGS, SYMBOL_ATTRS} from '../../schematic/render.js?v=1.1.113';
import {transformVector} from '../document.js?v=1.1.113';
import {getDescriptor, symbolImagePath, parseSpiceNumber, formatSpiceNumber, TSCIRCUIT_UNIT_PX, TSCIRCUIT_PINS} from './analog.js?v=1.1.113';
import {vectorElements} from './analog-vector.js?v=1.1.113';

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
  const f = (v) => { try { return formatSpiceNumber(v); } catch { return String(v); } };
  switch (component.type) {
    case 'resistor': return f(p.value) + 'Ω';
    case 'capacitor': return f(p.value) + 'F';
    case 'inductor': return f(p.value) + 'H';
    case 'vgnd':
    case 'vsource': return p.mode === 'dc' ? f(p.dc) + 'V' : p.mode.toUpperCase();
    case 'isource': return p.mode === 'dc' ? f(p.dc) + 'A' : p.mode.toUpperCase();
    case 'n_channel_e_mosfet_transistor':
    case 'p_channel_e_mosfet_transistor': return `${f(p.w)}/${f(p.l)}`;
    default: return '';
  }
}
/** symbolRenderer(component) -> {node, bbox:{x,y,w,h} (local), valueText}. `node` is fresh and in local coordinates. */
export function analogSymbolRenderer(component, {document: doc = document} = {}) {
  const d = getDescriptor(component.type);
  if (!d) throw new RangeError('Unknown analog type: ' + component.type);
  const g = doc.createElementNS(NS, 'g');
  if (d.annotation) return noteSymbol(g, component, doc);
  if (d.symbol.renderer === 'vgnd') return vgndSymbol(g, component, doc);
  if (d.symbol.renderer === 'meter') return meterSymbol(g, component, d, doc);
  if (d.symbol.renderer === 'vector') {
    // Simulatable op-amp/MOSFET: the tscircuit geometry drawn as numeric path/circle elements (analog-vector.js); leads reach the grid pins.
    const grid = Object.fromEntries(d.ports.map((q) => [q.id, q.offset]));
    appendSymbolElements(g, vectorElements(d.symbol.vector, TSCIRCUIT_PINS[d.symbol.vector], grid), doc);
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
  appendSymbolElements(body, s.elements, doc);
  appendSymbolElements(g, (d.symbol.extend ?? []).map(([x1, y1, x2, y2]) => ({tag: 'line', attrs: {x1, y1, x2, y2}})), doc);
  return {node: g, bbox: {x: 0, y: 0, w: d.symbol.width, h: d.symbol.height}, valueText: valueText(component)};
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
function vgndSymbol(g, component, doc) {
  const circle = component.params.style === 'circle';
  if (circle) { g.appendChild(mkSvg(doc, 'circle', {cx: 10, cy: 10, r: 9})); g.appendChild(mkSvg(doc, 'path', {d: 'M10 30V19'})); }
  else g.appendChild(mkSvg(doc, 'path', {d: 'M10 30V10M0 10H20'}));
  return {node: g, bbox: {x: 0, y: 0, w: 20, h: 30}, valueText: valueText(component), labelText: valueText(component)};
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

/**
 * Text note: free text with its top-left corner at the component origin. It turns with the component (vertical notes are fine) but is
 * never mirrored. Several lines are allowed (`\n`); the box is an estimate from the font size (average glyph 0.6 em) used for picking.
 */
export function noteBox(text, size) {
  const lines = String(text ?? '').split('\n'), longest = Math.max(1, ...lines.map((l) => l.length));
  return {x: 0, y: 0, w: Math.ceil(longest * size * 0.6 + 8), h: Math.ceil(lines.length * size * 1.25 + 6)};
}
function noteSymbol(g, component, doc) {
  const size = Number(component.params.size) || 16, text = String(component.params.text ?? ''), lines = text.split('\n');
  const box = noteBox(text, size);
  const mk = (tag, attrs) => { const n = doc.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); return n; };
  const t = mk('text', {x: 4, y: 3 + size, 'font-size': size, fill: 'currentColor', stroke: 'none', class: 'eev-note-text'});
  if (component.mirror) t.setAttribute('transform', `translate(${box.w / 2} 0) scale(-1 1) translate(${-box.w / 2} 0)`);
  lines.forEach((ln, i) => { const sp = mk('tspan', {x: 4, dy: i === 0 ? 0 : size * 1.25}); sp.textContent = ln === '' ? ' ' : ln; sp.setAttribute('xml:space', 'preserve'); t.appendChild(sp); });
  g.appendChild(mk('rect', {x: 0, y: 0, width: box.w, height: box.h, fill: 'none', stroke: 'none', class: 'eev-note-hit', 'pointer-events': 'all'}));
  g.appendChild(t);
  return {node: g, bbox: box, valueText: '', hideLabel: true};
}

/** Parameters of other source modes are hidden (analog parameterSchema.modes). */
export function analogParamActive(component, name) {
  const spec = getDescriptor(component.type)?.parameterSchema?.[name];
  return !spec?.modes || spec.modes.includes(component.params.mode);
}
export const analogViewAdapter = Object.freeze({
  symbolRenderer: analogSymbolRenderer,
  numbers: Object.freeze({parse: parseSpiceNumber, format: formatSpiceNumber}),
  paramActive: analogParamActive,
  unitPx: TSCIRCUIT_UNIT_PX
});
