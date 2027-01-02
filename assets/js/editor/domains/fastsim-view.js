import {transformerSymbolGeometry} from '../transformer-symbol.js?v=1.1.183';
import {isInheritTs} from '../../fastsim/inherit-ts.js';
// Symbol renderer of the fastsim domain for the generic editor view (docs/FAST-SIM.md): Simulink-like rectangles for signal blocks,
// simple electrical / mechanical / thermal symbols, an IGBT with its antiparallel diode, an induction motor, a heatsink...
// Pins follow the descriptors of fastsim.js (getSpec); a coloured dot marks each pin by domain (classes fs-dom-*, painted by the app CSS:
// electrical blue, mechanical green, thermal orange, signal gray) and signal inputs get an arrow. No innerHTML; every node is created
// with createElementNS and text goes through textContent.
import {openArrow, hasInputArrows} from '../arrow-symbols.js?v=1.1.183';
import {blockSymbol, sequentialSymbol, Q_BAR} from '../block-symbols.js?v=1.1.183';
import {addLabel, rm, nameTex, exprTex, polyTex, displayTex} from './fastsim-tex.js?v=1.1.183';
import {returnPin} from '../port-profile.js?v=1.1.183';
import {lineGroundPin, lineHasShunt, lineNeutral} from '../line-parameters.js?v=1.1.183';
import {bankConnection, legTerminals, loadWye, phaseList, phaseSet} from '../phase-sets.js?v=1.1.183';
import {uprightTransform, uprightBoxTransform} from '../upright-text.js?v=1.1.183';
import {appendMeterDrawing} from '../view/meter-render.js?v=1.1.183';
import {transformVector} from '../document.js?v=1.1.183';
import {getSpec, sumLayout, productLayout, divideLayout, sigswitchLayout, rateReadoutLines, fastsimDomain} from './fastsim.js?v=1.1.183';
import {scriptPinLabels, scriptPinInfo} from './fastsim-script-pins.js?v=1.1.183';
import {getSubSpec} from '../../fastsim/submodel.js';
import {simpleCPortNames} from '../../fastsim/simple-c.js';
import {cFunctionPinLabels} from '../../fastsim/c-function.js';
// Pin names of a Simple C Function (custom list or x1.. / y1..); a block with unusable counts keeps the defaults.
const simpleCPortLabels = (p) => { try { return simpleCPortNames(p ?? {nin: 1, nout: 1}); } catch { return {ins: [], outs: []}; } };
import {getDisplayLabelLayout, measureDisplayLabel} from './display-label-layout.js?v=1.1.183';
import {gainDisplayArea, subDisplayArea, sizedSubSpec, subDisplayMaxWidth, GAIN_MAX_LABEL_WIDTH} from './fastsim-display-areas.js?v=1.1.183';
import {parseComplexVector} from '../../fastsim/tf-layouts.js';
import {renderCanvasDrawing} from '../view/canvas-drawing.js?v=1.1.183';
import {renderCanvasNote} from '../view/canvas-note.js?v=1.1.183';
import {renderSepRegion} from '../view/region-view.js?v=1.1.183';
import {contextualSymbol} from '../regions.js?v=1.1.183';
import {appendUnifilar, unifilarGeometry} from '../view/unifilar-symbol.js?v=1.1.183';
import {widgetSymbol} from '../widgets/symbols.js?v=1.1.183';
import {drawWidgetInto} from '../widgets/nodes.js?v=1.1.183';
import {widgetRunState} from '../widgets/run-state.js?v=1.1.183';
import {isFastSimWidget, isFastSimCommand, widgetParamsOf, contractTypeOf} from './fastsim-widgets.js?v=1.1.183';
import {isScope} from '../widgets/contract.js?v=1.1.183';

/** Control pins of the AC sources (amplitude, frequency, phase) on the bottom edge `y`. */
/** Rotational shaft inside a symbol: thick gray line with a dark core (as the mechanical wires). */
const shaft = ({path}, d) => { path(d, {stroke: '#9aa0a6', 'stroke-width': 6, 'stroke-linecap': 'butt'}); path(d, {'stroke-width': 1.4, 'stroke-linecap': 'butt'}); };

const controlPins = ({path, text}, y) => { path(`M10 ${y}v-8M30 ${y}v-8M50 ${y}v-8`); text('A', 10, y - 15, 9); text('f', 30, y - 15, 9); text('φ', 50, y - 15, 9); };

/** PV generator body (40 x 80): upright rounded rectangle 10..70 with a triangle pointing down inside it (its base is the top edge); terminals at the middle of the top (p, `+`)
 *  and bottom (n). The input variant adds the pins G and T on the left edge. */
const pvSymbol = ({path, add, text}, inputs) => {
  add('rect', {x: 0, y: 10, width: 40, height: 60, rx: BLOCK_RX});
  path('M20 0V10M20 70V80M3 13L20 34L37 13');
  text('+', 28, 6, 10);
  if (inputs) { path('M0 40H8M0 60H8'); text('G', 14, 40, 8); text('T', 14, 60, 8); }
};

const NS = 'http://www.w3.org/2000/svg';
const mk = (doc, tag, attrs = {}) => { const n = doc.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); return n; };

/** Corner radius (px) of every rectangular / square block body; the bars of join / split (10 px wide) keep their own 2. */
const BLOCK_RX = 5;
const short = (s, n = 11) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

/** Total impedance of a line as written, `R + jX unit` (positive sequence): one unit when both parts agree, a zero part is omitted. */
export function impedanceText(p = {}) {
  const part = (v) => { const s = String(v ?? '').trim() || '0', m = /^(.*?)\s*(pu|%)$/i.exec(s); return {s: m ? m[1] : s, unit: m ? m[2].toLowerCase() : 'Ω', zero: Number(m ? m[1] : s) === 0}; };
  const r = part(p.R1t), x = part(p.X1t), j = (q) => `j${/^[\d.]+(e[-+]?\d+)?$/i.test(q.s) ? q.s : `(${q.s})`}`;
  if (r.zero && x.zero) return '0 Ω';
  if (x.zero) return short(`${r.s} ${r.unit}`, 28);
  if (r.zero) return short(`${j(x)} ${x.unit}`, 28);
  return short(r.unit === x.unit ? `${r.s} + ${j(x)} ${x.unit}` : `${r.s} ${r.unit} + ${j(x)} ${x.unit}`, 28);
}
/** Text shown under the id: the main parameter with its unit. */
export function valueText(component) {
  if (component.type === 'sampler') { const v = component.params?.Ts; return v === undefined || v === '' ? '' : short(v + (/^[-+0-9.eE]+$/.test(String(v)) ? ' s' : ''), 24); }   // Ts only; fs and ωs are drawn under the block (rateReadoutLines)
  if (component.type === 'delayn') { const n = component.params?.N, t = component.params?.Ts; return short(`N = ${n ?? ''}${t === undefined || t === '' || isInheritTs(t) ? '' : `, Ts = ${t}${/^[-+0-9.eE]+$/.test(String(t)) ? ' s' : ''}`}`, 28); }
  if (component.type === 'quantizer') { const p = component.params ?? {}; if (Number(p.q) > 0) return short(`q = ${p.q}`, 18); const b = p.bits; return b === undefined || b === '' ? '' : short(`${b} bits`, 18); }
  const spec = getSpec(component.type);
  if (!spec?.val) return '';
  if (component.type === 'gearbox') {   // the value of the chosen topology
    const q = component.params ?? {};
    if (q.angle === 'planetary') return short(`ρ = ${q.rho ?? ''}`, 24);
    if (q.angle === 'split') return short(`${q.ratio ?? ''}:1 / ${q.ratio2 ?? ''}:1`, 24);
  }
  if (component.type === 'line' && component.params?.lineModel === 'impedance') return impedanceText(component.params);
  const [name, unit] = spec.val;
  if (['resistor', 'inductor', 'capacitor'].includes(component.type) && [true, 'true'].includes(component.params?.[`ext${name}`])) return '';   // the value comes from the signal on pin u: the hidden field is not the value
  const v = component.params?.[name];
  if (name === 'Ts' && isInheritTs(v)) return '';   // inherited period (the Herdar box): the value is shown, read-only, in the inspector; the stored -1 is never drawn
  return v === undefined || v === '' ? '' : short(v + (unit && /^[-+0-9.eE]+$/.test(String(v)) ? unit : ''), 18);
}

// Each drawer gets {g, doc, p (params), W, H, add(tag, attrs), path(d, attrs), text(str, x, y, size, anchor), lead(x1,y1,x2,y2)} and draws the body.
const dot = (c, r) => ({cx: c[0], cy: c[1], r});
/** Bundle join / split: a bar with a thin lead per member line and one thick lead for the bundle. */
const bundleDraw = ({path, add, spec, W, H}) => {
  const bar = [W / 2 - 5, W / 2 + 5], leads = [];
  for (const q of spec.ports) {
    if (q.kind === 'bundle') add('path', {d: `M${q.offset.x} ${q.offset.y}H${q.offset.x === 0 ? bar[0] : bar[1]}`, fill: 'none', class: 'fs-bundle-lead'});
    else leads.push(`M${q.offset.x} ${q.offset.y}H${q.offset.x === 0 ? bar[0] : bar[1]}`);
  }
  path(leads.join(''));
  add('rect', {x: bar[0], y: 5, width: bar[1] - bar[0], height: H - 10, rx: 2, fill: 'none', class: 'fs-bar'});
};
/** Thermal connection of the IGBT / MOSFET: the dashed pin j (`pin`, default), the net name written beside the symbol (`label`), or nothing (`none`). */
function thermalMark(path, text, p, canBeBare = false) {
  if (p.thermal === 'none') return;
  const bare = canBeBare && p.symbolStyle === 'no-diode';   // without the diode the body ends at x = 30: the dashed lead (or the name) comes in close to it
  if (p.thermal === 'label') { if (p.thermalNet) text(String(p.thermalNet).length > 8 ? String(p.thermalNet).slice(0, 7) + '…' : String(p.thermalNet), bare ? 46 : 52, 22, 9); return; }
  path(bare ? 'M60 30H34' : 'M60 30H52', {'stroke-dasharray': '2 2'});
}

export {rateReadoutLines};   // fs and ωs are shown by the inspector under the Ts field (fastsim.js fieldHint), not on the canvas
/** Switch symbols: leads, blade, command down to the blade (`tip`) or written above, and the contact dots. With poles the same contact repeats every 40 px,
 *  tied to the first one by the dashed mechanical link. */
/** Oblique ticks of a single-line diagram, one per conductor, from `x` on a lead at y = 20. */
const conductorTicks = (x, n) => Array.from({length: n}, (_, k) => `M${x + 3 * k} 25L${x + 4 + 3 * k} 15`).join('');
function contactDrawing({path, add, text, p, spec}, blade, tip, dots, leads) {
  if (p.symbolStyle === 'timed') blade = (p.contact0 ?? 'closed') === 'closed' ? 'M16 20H44' : 'M16 20L42 8';   // a breaker with its own command is drawn in its initial state
  const uni = spec.ports.some((q) => q.id === 'P'), poles = uni ? (spec.ports.some((q) => q.id === 'Pn') ? [0, 1] : [0]) : spec.ports.filter((q) => /^p\d?$/.test(q.id)).map((q) => Math.max(0, Number(q.id.slice(1)) - 1));   // rows of the poles drawn: a lateral skips the absent phases
  if (!poles.length) poles.push(0);
  if (uni) path(conductorTicks(5, phaseList(p).length) + conductorTicks(46, phaseList(p).length), {'stroke-width': 1});   // one per conductor
  const named = p.symbolStyle === 'name', timed = p.symbolStyle === 'timed';
  if (!named && !timed) path(`M30 0V${tip + 40 * poles[0]}`);
  for (const k of poles) {
    path(leads + blade, k ? {transform: `translate(0 ${40 * k})`} : {});
    for (const [x, y] of dots) add('circle', {...dot([x, y + 40 * k], 2), 'class': 'fs-fill'});
  }
  if (poles.length > 1) path(`M30 ${tip + 40 * poles[0]}V${tip + 40 * poles.at(-1)}`, {'stroke-dasharray': '3 3', 'stroke-width': 1});
  if (named && p.signal) text(String(p.signal).length > 10 ? String(p.signal).slice(0, 9) + '…' : String(p.signal), 30, 3, 10);
}
/** Clarke / Park: "from → to" with the axes of the signals (γ / 0 when the zero component is carried), thick leads on the vector pins, the angle from below. */
function clarkePark(from, to) {
  return ({add, path, text, W, H, p}) => {
    const park = from === 'dq' || to === 'dq', zero = p.zeroseq === 'yes', y = park ? 30 : 20, top = park ? 10 : 4, bottom = park ? 50 : 36;
    const name = (k) => (k === 'abc' ? 'abc' : k === 'dq' ? (zero ? 'dq0' : 'dq') : 'αβ' + (zero ? (park ? '0' : 'γ') : ''));
    const tex = (k) => (k === 'ab' ? '\\alpha\\beta' + (zero ? (park ? '0' : '\\gamma') : '') : '\\mathrm{' + name(k) + '}');
    add('rect', {x: 10, y: top, width: W - 20, height: bottom - top, rx: BLOCK_RX, fill: 'none'});
    add('path', {d: `M0 ${y}H10M${W - 10} ${y}H${W}`, fill: 'none', class: 'fs-bundle-lead'});
    if (park) { path(`M40 ${H}V${bottom}`); text('θ', 48, H - 5, 10, {tex: '\\theta'}); }
    text(`${name(from)}→${name(to)}`, W / 2, y, zero ? 10 : 11.5, {tex: tex(from) + '\\to ' + tex(to)});
  };
}

/** Power meter / power separator box (WM, PS): leads, the series coil across the box in the electrical version, the glyph and the outputs named at their pins. */
function powerMeterBody({add, path, text, W, H, spec}, glyph) {
    const elec = spec.ports.some((q) => q.id === 'ip'), outs = spec.ports.filter((q) => q.kind === 'signal-out'), sigIns = spec.ports.filter((q) => q.offset.x === 0 && q.id !== 'ip');   // left pins: signals v, i, u, f1 and the electrical p, n of the harmonic meter
    add('rect', {x: 10, y: 5, width: W - 20, height: H - 10, rx: BLOCK_RX, fill: 'none'});
    path([...outs.map((q) => `M${W - 10} ${q.offset.y}H${W}`), ...sigIns.map((q) => `M0 ${q.offset.y}H10`)].join(''));
    if (elec) path(`M0 20H${W}M30 ${H}V${H - 5}M70 ${H}V${H - 5}M30 ${H - 20}H70`, {'stroke-width': 1.4});
    text(glyph, W / 2, elec ? 44 : (H / 2) - 6, glyph.length > 1 ? 14 : 18, {tex: `\\mathrm{${glyph}}`});
    const tex = {theta: '\\theta', w: '\\omega', vd: 'v_d', vq: 'v_q', cosphi: '\\cos\\varphi', Ep: 'E_{+}', Em: 'E_{-}', Vrms: 'V_{rms}', Irms: 'I_{rms}', Vmean: 'V_{m}', Imean: 'I_{m}', P1: 'P_1', Q1: 'Q_1', S1: 'S_1', PH: 'P_H', SN: 'S_N', DI: 'D_I', DV: 'D_V', DH: 'D_H', Ia: 'I_a', Iq: 'I_q', mag: '|X_h|', fase: '\\angle X_h', thd: 'THD', tdd: 'TDD', rms1: 'X_{rms1}', dc: 'X_{dc}', f1out: 'f_1'},
      shown = {theta: 'θ', w: 'ω', amp: 'V⁺', locked: 'lock', mag: '|Xh|', fase: '∠Xh', thd: 'THD', tdd: 'TDD', rms: 'Xrms', rms1: 'Xrms1', dc: 'Xdc', f1out: 'f1', cosphi: 'cos φ', Ep: 'E+', Em: 'E−', Vrms: 'Vrms', Irms: 'Irms', Vmean: 'Vm', Imean: 'Im'};
    for (const q of outs) text(shown[q.id] ?? q.id, W - 13, q.offset.y, 9, {anchor: 'end', tex: tex[q.id] ?? q.id});
    for (const q of sigIns) text(q.id, 14, q.offset.y, 9, {anchor: 'start', tex: q.id});
    if (elec) { text('+', 8, 12, 9); text('+', 38, H - 26, 9); }
}

// Signal inputs of the constant-power AC load / generator, named inside the box at their pins (theta drawn as θ), as the other blocks do.
const CPL_PIN_TEX = {theta: '\\theta', amp: '\\mathrm{amp}', f: 'f', P: 'P', Q: 'Q', FP: '\\mathrm{FP}'};
const CPL_PIN_SHOWN = {theta: 'θ'};
function cplInputLabels({text, spec}) {
  for (const q of spec.ports) if (q.offset.x === 0) text(CPL_PIN_SHOWN[q.id] ?? q.id, 15, q.offset.y, 9, {anchor: 'start', tex: CPL_PIN_TEX[q.id] ?? q.id});
}

/** Symbol of a three-phase R/L/C bank: `glyph(y)` is the path of one element centred on row y. Conventional: three rows (pins a, b, c), the common bus on the right for a shunt bank (neutral n
 *  when grounded) and the pins a2 b2 c2 for a series one; uni: a single row on the grouped port. */
function bank3Symbol({path, text, p}, glyph) {
  const series = String(p.role) === 'series', conn = bankConnection(p), yg = !series && conn === 'Yg', set = phaseSet(p), rows = phaseList(p).map((k) => 20 + 30 * k), [y0, y1] = [rows[0], rows.at(-1)];
  const mark = set.length === 1 || (series && set !== 'ABC') ? set : series ? '3~' : conn === 'D' ? 'Δ' : 'Y';   // a lateral names its phases where the three-phase bank says 3~
  if (p.view === 'uni') { path(glyph(50) + (yg ? 'M30 50V100' : '')); text(mark, 30, 28, 10); return; }
  if (!series && conn === 'D' && rows.length === 2) path(`${glyph(y0)}M60 ${y0}V${y1}H0`);   // two phases in delta: one element between them
  else path(rows.map(glyph).join('') + (series ? '' : conn === 'D' ? 'M60 20V80' : `M60 ${y0}V${y1}${yg ? `M60 ${y1}V90H30V100` : ''}`));
  text(mark, 30, 3, 9);
}
// Componentes exclusivos da Região SEP: no perfil unifilar, uma ligação por porta agrupada; no convencional, uma por fase.
/**
 * The two windings of the legs present in a transformer with fewer than three units (docs/SEP-LATERALS.md), in the 80×160 box of the three-legged drawing: each coil goes from its phase terminal to the
 * other phase (delta) or to the neutral bus (star), as the model connects it (`legTerminals`, clock included). Returns the path data and the dots. A lead that crosses another hops over it.
 */
function lateralLegs(p) {
  const Y = [20, 60, 100], legs = phaseList(p), d = [], dots = [], polarity = [];
  for (const side of [0, 1]) {
    const X = (x) => (side ? 80 - x : x), sweep = side ? 0 : 1, wires = legs.map((leg) => ({leg, y: Y[leg], t: legTerminals(p, side, leg)}));
    const lines = [], leads = new Map(), touch = (row, x) => leads.set(row, Math.max(leads.get(row) ?? 0, x));   // vertical wires [x, y0, y1]; how far each phase lead goes in
    const star = wires.some(({t}) => t[1] === null);
    for (const {y, t: [m, o, flip]} of wires) {
      const [top, bottom] = [y - 14, y + 14], own = flip ? bottom : top, far = flip ? top : bottom;
      d.push(`M${X(26)} ${top}${`a3.5 3.5 0 0 ${sweep} 0 7`.repeat(4)}M${X(16)} ${Y[m]}V${own}H${X(26)}`); touch(m, 16);
      polarity.push([X(21), own - 4]);
      if (o === null) d.push(`M${X(26)} ${far}H${X(10)}`);
      else { const x = Math.abs(Y[o] - y) > 40 ? 6 : 12; d.push(`M${X(26)} ${far}H${X(x)}V${Y[o]}`); lines.push([x, Math.min(far, Y[o]), Math.max(far, Y[o])]); touch(o, x); dots.push([X(x), Y[o]]); }
    }
    if (star) { const y0 = Math.min(...wires.map(({y, t}) => (t[2] ? y - 14 : y + 14))); d.push(`M${X(10)} ${y0}V126`); lines.push([10, y0, 126]); }
    for (const [row, end] of leads) {
      const hops = lines.filter(([x, a, b]) => x < end && a < Y[row] && Y[row] < b).map(([x]) => x).sort((a, b) => a - b);
      d.push(`M${X(0)} ${Y[row]}${hops.map((x) => `H${X(x - 3)}a3 3 0 0 ${sweep} ${side ? -6 : 6} 0`).join('')}H${X(end)}`);
    }
  }
  for (const leg of legs) d.push(`M38 ${Y[leg] - 16}V${Y[leg] + 16}M42 ${Y[leg] - 16}V${Y[leg] + 16}`);
  return {d: d.join(''), dots, polarity};
}
const phaseLeads = (spec, x) => spec.ports.filter((q) => q.offset.x === 0 || q.offset.x === spec.W).map(({offset: q}) => `M${q.x} ${q.y}H${q.x === 0 ? x : spec.W - x}`).join('');
function sepSourceBody({path, spec, text}, kind) {
  const y = spec.H / 2;
  path(`${phaseLeads(spec, 14)}M14 ${y - 20}V${y + 20}M14 ${y}H22`);
  path(`M22 ${y}m0 0a22 22 0 1 0 44 0a22 22 0 1 0 -44 0`);
  if (kind === 'I') { path(`M30 ${y}H58M52 ${y - 5}L58 ${y}L52 ${y + 5}`); path(`M44 ${y - 22}V${y - 30}`); } else { path(`M28 ${y}q4 -8 8 0t8 0t8 0`); text('E', 44, y - 12, 10); }
  path(`${spec.ports.filter((q) => q.offset.x === spec.W).map(({offset: o}) => `M${o.x} ${o.y}H${o.x - 8}`).join('')}${spec.ports.filter((q) => q.offset.y === 0).map(({offset: o}) => `M${o.x} 0V8`).join('')}`);
}
/** The transformer has a variable ratio: `tap` is not 1 (an expression counts, its value is only known in a run), or an on-load tap changer of its region names it (`rms_oltcs`). */
export function variableTap(p, region, id) {
  const tap = String(p.tap ?? '').trim();
  return (tap !== '' && Number(tap) !== 1) || !!region?.rms?.oltcs?.some((q) => q.transformer === id);
}
/** Arrow of the variable ratio across a symbol, over the windings: from (x1, y1) to the tip of its solid head at (x2, y2). Thicker than the windings and in the ink colour, so that it stands out. */
function arrowAcross(path, x1, y1, x2, y2, head = 11) {
  const a = Math.atan2(y2 - y1, x2 - x1), at = (d, s) => `${(x2 - d * Math.cos(a) - s * Math.sin(a)).toFixed(1)} ${(y2 - d * Math.sin(a) + s * Math.cos(a)).toFixed(1)}`, w = 0.42 * head;
  path(`M${x1} ${y1}L${at(head, 0)}M${x2} ${y2}L${at(head, w)}L${at(head, -w)}Z`, {class: 'fs-tap-arrow'});
}
/** R, L or C with the value from a control signal (`extR`, `extL`, `extC`): the solid diagonal arrow of a variable element across the symbol, from the signal pin `u` at its foot (10, 40). */
function controlArrow(path, p, q) {
  const on = p[`ext${q}`];
  if (on === true || on === 'true') arrowAcross(path, 10, 40, 48, 4, 9);
}
const DRAW = {
  phase_select: ({path, add, text, spec, W, H, p}) => {   // Seletor de fase: a barra do feixe com a letra da fase tirada dele
    const bar = [W / 2 - 5, W / 2 + 5];
    for (const q of spec.ports) add('path', {d: `M${q.offset.x} ${q.offset.y}H${q.offset.x === 0 ? bar[0] : bar[1]}`, fill: 'none', class: 'fs-bundle-lead'});
    add('rect', {x: bar[0], y: 5, width: bar[1] - bar[0], height: H - 10, rx: 2, fill: 'none', class: 'fs-bar'});
    text(String(p?.phase ?? 'A'), W / 2, 4, 9);
  },
  phase_order: ({path, add, spec, W, H}) => {   // Ordem das fases: a barra do feixe com as fases cruzadas dentro
    const bar = [W / 2 - 5, W / 2 + 5], y = H / 2;
    for (const q of spec.ports) add('path', {d: `M${q.offset.x} ${q.offset.y}H${q.offset.x === 0 ? bar[0] : bar[1]}`, fill: 'none', class: 'fs-bundle-lead'});
    add('rect', {x: bar[0], y: 5, width: bar[1] - bar[0], height: H - 10, rx: 2, fill: 'none', class: 'fs-bar'});
    path(`M${bar[0]} ${y - 10}L${bar[1]} ${y + 10}M${bar[0]} ${y + 10}L${bar[1]} ${y - 10}`);
  },
  equivalent_grid: ({path, spec, p}) => {   // quadrado hachurado: o sistema externo
    const y0 = p.view === 'uni' ? 12 : 6, y1 = p.view === 'uni' ? 48 : 70;
    let hatch = '';
    for (let k = 12; k < 36 + y1 - y0; k += 12) {   // diagonais nos dois sentidos, cortadas no retângulo
      const a = [Math.min(k, 36), Math.max(0, k - 36)], b = [Math.max(0, k - (y1 - y0)), Math.min(k, y1 - y0)];
      hatch += `M${8 + a[0]} ${y0 + a[1]}L${8 + b[0]} ${y0 + b[1]}M${44 - a[0]} ${y0 + a[1]}L${44 - b[0]} ${y0 + b[1]}`;
    }
    path(`M8 ${y0}H44V${y1}H8Z`); path(hatch, {'stroke-width': 0.8}); path(`${phaseLeads(spec, 16)}${returnPin(p) ? `M30 ${y1}V80` : ''}`);
  },
  // medidor de fasor (círculo com φ) e fontes shunt comandadas (círculo com seta de corrente, ou com ~ para a de tensão); as fases entram à esquerda, os comandos por cima e as medidas à direita
  sep_phasor_meter: ({path, spec, text, p}) => { const y = spec.H / 2; path(`${phaseLeads(spec, 14)}M14 ${y - 20}V${y + 20}`); path(`M14 ${y}H40`, {'stroke-width': 0}); path(`M60 ${y}m-26 0a26 26 0 1 0 52 0a26 26 0 1 0 -52 0`); text('φ', 47, y, 18); path(`${spec.ports.filter((q) => q.offset.x === spec.W).map(({offset: o}) => `M${o.x} ${o.y}H${o.x - 8}`).join('')}`); void p; },
  sep_shunt_current: (a) => sepSourceBody(a, 'I'),
  sep_shunt_voltage: (a) => sepSourceBody(a, 'V'),
  fault: ({path, spec, p}) => {   // raio: curto-circuito
    const uni = p.view === 'uni';
    if (!uni) path('M14 6V70');
    path(`${phaseLeads(spec, uni ? 24 : 14)}${uni ? '' : 'M14 38H24'}${returnPin(p) ? 'M30 60V80' : ''}`);
    path(uni ? 'M36 8L22 34H36L26 58' : 'M40 12L24 38H40L30 60'); path(uni ? 'M24 48L26 58L34 52M26 58H30V60' : 'M27 50L30 60L38 53');
  },
  line: ({path, spec, p, text}) => {   // unifilar: a linha é um traço cheio, com a derivação só quando há pino de terra; convencional: caixa com a letra do modelo
    if (p.lineModel === 'impedance' && p.view === 'uni') { path('M0 10H40', {class: 'fs-line-run', 'stroke-width': 5, 'stroke-linecap': 'round'}); return; }   // o traço continua o do fio agrupado, sem caixa; o valor fica no rótulo, embaixo
    const pin = lineGroundPin(p);
    if (p.view === 'uni') { const {y} = spec.ports[0].offset; path(`${phaseLeads(spec, 12)}${pin ? `M50 ${y}V${spec.H}` : ''}`); path(`M12 ${y}H88`, {'stroke-width': 3.5}); if (lineNeutral(p)) path(`M12 ${y + 30}H88`, {'stroke-dasharray': '7 4'}); return; }   // o neutro, tracejado, abaixo das fases
    path(`${phaseLeads(spec, 20)}M20 10H80V${spec.H - 10}H20Z${pin ? 'M50 90V100' : ''}`);
    text(!lineHasShunt(p) ? 'Z' : 'π', 50, 54, 14);
  },
  voltage_regulator: ({path, spec, p, W}) => {   // the winding of an autotransformer crossed by the arrow of the variable ratio
    const uni = p.view === 'uni', y = uni ? spec.ports[0].offset.y : 50;
    if (!uni) path('M16 8H64V92H16Z');
    path(`${phaseLeads(spec, 16)}${returnPin(p) ? `M${W / 2} ${uni ? y + 18 : 92}V${spec.H}` : ''}`);
    path(`M16 ${y}H22a4.5 4.5 0 0 1 9 0a4.5 4.5 0 0 1 9 0a4.5 4.5 0 0 1 9 0a4.5 4.5 0 0 1 9 0H64`);
    arrowAcross(path, 25, y + 17, 56, y - 18, 9);
    if (uni) path(returnPin(p) ? `M40 ${y}V${y + 18}` : `M40 ${y}V${y + 20}M32 ${y + 20}H48M35 ${y + 24}H45M38 ${y + 28}H42`);
  },
  phase_tap: ({path, add, p}) => {   // the three phases on the left; only those of the lateral go on to the right
    if (p.view === 'uni') { path('M0 20H40'); path(conductorTicks(4, 3) + conductorTicks(26, phaseList(p).length), {'stroke-width': 1}); add('circle', {...dot([20, 20], 3), class: 'fs-fill'}); return; }
    path('M20 8H40V92H20Z', {'stroke-dasharray': '4 3', 'stroke-width': 1});
    path([0, 1, 2].map((k) => `M0 ${20 + 30 * k}H${phaseList(p).includes(k) ? 60 : 24}`).join(''));
  },
  busbar: ({path, W}) => { path(`M8 20H${W - 8}`, {'stroke-width': 6, 'stroke-linecap': 'round', class: 'fs-bus-bar'}); },   // only the bar: its pins are hidden on its axis
  abc2ab: clarkePark('abc', 'ab'), ab2abc: clarkePark('ab', 'abc'), abc2dq: clarkePark('abc', 'dq'), dq2abc: clarkePark('dq', 'abc'), ab2dq: clarkePark('ab', 'dq'), dq2ab: clarkePark('dq', 'ab'),
  // power meter (WM): box with the series (current) coil drawn across it in the electrical version; outputs named at their pins
  power_meter: (g) => powerMeterBody(g, 'W'),
  power_split: (g) => powerMeterBody(g, 'PS'),
  pll: (g) => powerMeterBody(g, 'PLL'),
  harmonic_meter: (g) => powerMeterBody(g, 'HM'),  // sampler: open switch with a curved arrow across the blade (pins at y = 30) and Tₛ above it
  sampler: ({path, text, p}) => {
    path('M0 30H22L37 19M40 30H60');
    path('M20 21Q29 14 38 26', {class: 'fs-arrow'});
    path('M34.5 22.5L38.5 26.5L39 21', {class: 'fs-arrow'});
    text('Tₛ', 30, 8, 12, {tex: 'T_s'});
  },
  ground: ({path}) => path('M20 0V12M8 12H32M13 18H27M18 24H22'),
  mech_ground: (g) => { shaft(g, 'M20 0V12'); g.path('M8 12H32M10 12L6 20M18 12L14 20M26 12L22 20M34 12L30 20'); },
  thermal_ground: ({path}) => path('M20 0V12M8 12H32M13 18H27M18 24H22'),
  // styles shared with the EEVL Spice R, L, C (symbolStyle): rectangle resistor, polarized capacitor (curved plate and +), inductor with core line
  resistor: ({path, p}) => { path(p.symbolStyle === 'rectangle' ? 'M0 20H15M15 12H45V28H15ZM45 20H60' : 'M0 20H15L19 12L26 28L33 12L40 28L45 20H60'); controlArrow(path, p, 'R'); },
  // `series-rl` / `series-rc`: the element with a small zigzag for its series resistance (parameter `rser`)
  inductor: ({path, p}) => { path(p.symbolStyle === 'series-rl' ? 'M0 20H6a3.5 3.5 0 0 1 7 0a3.5 3.5 0 0 1 7 0a3.5 3.5 0 0 1 7 0a3.5 3.5 0 0 1 7 0H36L38 15L42 25L46 15L50 25L52 20H60' : 'M0 20H12a4.5 4.5 0 0 1 9 0a4.5 4.5 0 0 1 9 0a4.5 4.5 0 0 1 9 0a4.5 4.5 0 0 1 9 0H60' + (p.symbolStyle === 'iron-core' ? 'M12 10H48' : '')); controlArrow(path, p, 'L'); },
  capacitor: ({path, p}) => { path(p.symbolStyle === 'series-rc' ? 'M0 20H14M14 8V32M22 8V32M22 20H30L33 15L37 25L41 15L45 25L48 20H60' : p.symbolStyle === 'polarized' ? 'M0 20H26M26 8V32M34 8Q29 20 34 32M34 20H60M16 12V18M13 15H19' : 'M0 20H26M26 8V32M34 8V32M34 20H60'); controlArrow(path, p, 'C'); },
  // nonlinear elements: linear symbol crossed by a diagonal arrow (resistor, capacitor), diode with a curve mark, inductor with a core line saturating at the ends
  nl_resistor: ({path}) => path('M0 20H15L19 12L26 28L33 12L40 28L45 20H60M14 36L46 4M40 4H46V10'),
  nl_capacitor: ({path}) => path('M0 20H26M26 8V32M34 8V32M34 20H60M18 36L42 4M36 4H42V10'),
  diode_curve: ({path}) => path('M0 20H22M38 20H60M22 10L38 20L22 30ZM38 10V30M18 36L42 4M36 4H42V10'),
  sat_inductor: ({path}) => path('M0 20H12a4.5 4.5 0 0 1 9 0a4.5 4.5 0 0 1 9 0a4.5 4.5 0 0 1 9 0a4.5 4.5 0 0 1 9 0H60M10 8H50M10 12H50M14 34H24L28 28L32 28L36 34H46'),
  vdc: ({path, add, text, p}) => {
    if (p.symbolStyle === 'battery') { path('M0 20H22M22 8V32M28 14V26M32 8V32M38 14V26M38 20H60'); text('+', 14, 11, 11); return; }
    path('M0 20H16M44 20H60'); add('circle', {...dot([30, 20], 14)}); text('+', 22, 20, 11); text('−', 38, 20, 11);
  },
  vsine: ({path, add, text}) => { path('M0 20H16M44 20H60M22 20c2-8 6-8 8 0s6 8 8 0'); add('circle', {...dot([30, 20], 14)}); text('+', 9, 12, 9); },
  // three-phase R/L/C bank (C4): one element glyph per phase (conventional) or a single one on the grouped port (uni); `3~` and the wiring letter say what it is
  capacitor3ph: (g) => bank3Symbol(g, (y) => `M0 ${y}H26M26 ${y - 12}V${y + 12}M34 ${y - 12}V${y + 12}M34 ${y}H60`),
  inductor3ph: (g) => bank3Symbol(g, (y) => `M0 ${y}H12a4.5 4.5 0 0 1 9 0a4.5 4.5 0 0 1 9 0a4.5 4.5 0 0 1 9 0a4.5 4.5 0 0 1 9 0H60`),
  resistor3ph: (g) => bank3Symbol(g, (y) => `M0 ${y}H15M15 ${y - 8}H45V${y + 8}H15ZM45 ${y}H60`),
  vsine3p: ({path, add, text, p}) => { if (p.view === 'uni') { path('M30 36V30H60M30 64V70H60M22 50c2-8 6-8 8 0s6 8 8 0'); add('circle', {...dot([30, 50], 14)}); text('+', 24, 41, 9); return; } for (const y of [20, 60, 100]) { const c = y - 10; path(`M0 ${c}H16M44 ${c}H60M22 ${c}c2-8 6-8 8 0s6 8 8 0`); add('circle', {...dot([30, c], 14)}); text('+', 9, c - 8, 9); } },
  vsinec: (g) => { g.path('M0 20H16M44 20H60M22 20c2-8 6-8 8 0s6 8 8 0'); g.add('circle', {...dot([30, 20], 14)}); g.text('+', 9, 12, 9); controlPins(g, 60); },
  isinec: (g) => { g.path('M0 20H16M44 20H60M22 17c2-7 6-7 8 0s6 7 8 0M23 27H37M33 24L37 27L33 30'); g.add('circle', {...dot([30, 20], 14)}); controlPins(g, 60); },
  vsine3pc: (g) => { for (const y of [20, 60, 100]) { const c = y - 10; g.path(`M0 ${c}H16M44 ${c}H60M22 ${c}c2-8 6-8 8 0s6 8 8 0`); g.add('circle', {...dot([30, c], 14)}); g.text('+', 9, c - 8, 9); } controlPins(g, 130); },
  isine3pc: (g) => { for (const c of [10, 50, 90]) { g.path(`M0 ${c}H16M44 ${c}H60M22 ${c-3}c2-7 6-7 8 0s6 7 8 0M23 ${c+7}H37M33 ${c+4}L37 ${c+7}L33 ${c+10}`); g.add('circle', {...dot([30, c], 14)}); } controlPins(g, 130); },
  vsine2p: (g) => { for (const c of [10, 50]) { g.path(`M0 ${c}H16M44 ${c}H60M22 ${c}c2-8 6-8 8 0s6 8 8 0`); g.add('circle', {...dot([30, c], 14)}); g.text('+', 9, c - 8, 9); } },
  isine2p: ({path, add}) => { for (const c of [10, 50]) { path(`M0 ${c}H16M44 ${c}H60M22 ${c-3}c2-7 6-7 8 0s6 7 8 0M23 ${c+7}H37M33 ${c+4}L37 ${c+7}L33 ${c+10}`); add('circle', {...dot([30, c], 14)}); } },
  vsine2pc: (g) => { for (const c of [10, 50]) { g.path(`M0 ${c}H16M44 ${c}H60M22 ${c}c2-8 6-8 8 0s6 8 8 0`); g.add('circle', {...dot([30, c], 14)}); g.text('+', 9, c - 8, 9); } controlPins(g, 90); },
  isine2pc: (g) => { for (const c of [10, 50]) { g.path(`M0 ${c}H16M44 ${c}H60M22 ${c-3}c2-7 6-7 8 0s6 7 8 0M23 ${c+7}H37M33 ${c+4}L37 ${c+7}L33 ${c+10}`); g.add('circle', {...dot([30, c], 14)}); } controlPins(g, 90); },
  idc: ({path, add}) => { path('M0 20H16M44 20H60M23 20H37M32 15L37 20L32 25'); add('circle', {...dot([30, 20], 14)}); },
  // AC current source: a sine inside the circle and the reference arrow below it
  isine: ({path, add}) => { path('M0 20H16M44 20H60M22 17c2-7 6-7 8 0s6 7 8 0M23 27H37M33 24L37 27L33 30'); add('circle', {...dot([30, 20], 14)}); },
  isine3p: ({path, add, p}) => { if (p.view === 'uni') { path('M30 36V30H60M30 64V70H60M22 47c2-7 6-7 8 0s6 7 8 0M23 57H37M33 54L37 57L33 60'); add('circle', {...dot([30, 50], 14)}); return; } for (const c of [10, 50, 90]) { path(`M0 ${c}H16M44 ${c}H60M22 ${c-3}c2-7 6-7 8 0s6 7 8 0M23 ${c+7}H37M33 ${c+4}L37 ${c+7}L33 ${c+10}`); add('circle', {...dot([30, c], 14)}); } },
  // control signal on the pin g (top), or (symbolStyle name) written above the blade, no pin
  switch: (g) => contactDrawing(g, 'M16 20L42 8', 13.5, [[16, 20], [44, 20]], 'M0 20H16M44 20H60'),
  // normally closed: the blade rests on the contact (its small stop above)
  switch_nc: (g) => contactDrawing(g, 'M16 20L47 15M44 20V11', 17.7, [[16, 20], [44, 20]], 'M0 20H16M44 20H60'),
  // changeover: common on the left, the normally closed output above (touched by the blade) and the normally open one below
  switch_spdt: (g) => contactDrawing(g, 'M16 30L47 11', 20, [[16, 30], [44, 10], [44, 50]], 'M0 30H16M44 10H60M44 50H60'),
  opamp: ({path, text}) => { path('M0 10H12M0 30H12M48 20H60M12 2L48 20L12 38Z'); text('+', 18, 11, 9); text('−', 18, 29, 9); },
  diode: ({path, text, p}) => {
    path('M0 20H22M38 20H60M22 10L38 20L22 30ZM38 10V30');
    if (p.symbolStyle === 'schottky') path('M34 10H38M38 30H42');                                   // bent ends of the bar, as the EEVL Spice styles
    if (p.symbolStyle === 'zener' || p.symbolStyle === 'tvs') path('M35 8L38 10M38 30L41 32');
    if (p.symbolStyle === 'tvs') path('M22 10L19 8M22 30L25 32');
    if (p.thermal === 'pin') path('M30 25V40', {'stroke-dasharray': '2 2'});
    else if (p.thermal === 'label' && p.thermalNet) text(String(p.thermalNet).length > 8 ? String(p.thermalNet).slice(0, 7) + '…' : String(p.thermalNet), 30, 36, 9);
  },
  igbt: ({path, text, p}) => {
    path('M0 30H12M12 20V40M18 14V46M18 24L30 14V0M18 36L30 46V60M27.4 40.6L30 46L24.2 44.5');   // gate lead and plate, collector/emitter plate, slanted collector and emitter (arrow on the emitter)
    if (p.symbolStyle !== 'no-diode') path('M30 12H44V24M44 36V48H30M38 36H50L44 24ZM38 24H50');   // antiparallel diode (cathode up); `no-diode` leaves it out
    thermalMark(path, text, p, true);
  },
  induction_motor: (g) => {
    const {path, add, text} = g;
    const r = 22, cx = 30, cy = 30, edge = (y) => +(cx - Math.sqrt(r * r - (y - cy) ** 2)).toFixed(1);
    shaft(g, 'M52 30H60'); path(g.p?.view === 'uni' ? `M0 30H${edge(30)}` : `M0 10H${edge(10)}M0 30H${edge(30)}M0 50H${edge(50)}`); add('circle', {...dot([cx, cy], r)});
    text('M', cx, cy - 6, 13); text('3~', cx, cy + 8, 11);
  },
  vgnd: ({path, add, text}) => { path('M20 0V4M20 32V38M8 38H32M13 43H27M18 48H22'); add('circle', {...dot([20, 18], 14)}); text('+', 20, 12, 10); text('−', 20, 25, 10); },
  cinductor: ({path}) => {
    const coil = (y) => `M0 ${y}H12a4.5 4.5 0 0 1 9 0a4.5 4.5 0 0 1 9 0a4.5 4.5 0 0 1 9 0a4.5 4.5 0 0 1 9 0H60`;
    path(coil(10) + coil(50) + 'M12 29H48M12 33H48');
  },
  // the drawing of EEVL Spice (editor/transformer-symbol.js): four half-turns per winding, two core bars, polarity dot at the first terminal (p1 / s1, w<k>a) of each winding
  transformer: ({path, add, spec}) => {
    const geo = transformerSymbolGeometry(spec.ports.length / 2);
    for (const d of geo.paths) path(d);
    for (const c of geo.dots) add('circle', {...c, class: 'fs-fill'});
  },
  // three legs (one per phase), each with a coil on both sides and two core bars between them, the coils in the style of the transformer above (four half-turns,
  // polarity dot at the phase terminal). A star side ties the coil ends to a neutral bus leading to the N / n pin; a delta side joins the end of each coil to the
  // terminal of the next phase (the last one back to the first). A wire that only crosses another hops over it with a small arc; a dot marks a connection.
  // The connection of each side is also drawn below the legs as a small star or triangle.
  transformer3ph: ({path, add, p, spec, region, id}) => {
    const tapped = variableTap(p, region, id), tapArrow = (...at) => { if (tapped) arrowAcross(path, ...at); };   // the arrow of the variable ratio
    const there = new Set(spec.ports.map((q) => q.id)), leads = (o) => path(Object.entries(o).filter(([id]) => there.has(id)).map(([, d]) => d).join(''));   // leads of the phases present
    // the connection mark of a side (`connIcon`): the star or the upright triangle drawn with the symbol's own strokes, or none
    const mark = (conn, star, delta) => { if (p.connIcon !== 'off') path(conn === 'D' ? delta : star); };
    // neutral of a star side: a lead to the pin (`pin`), a lead ending in the ground symbol (`solid`, Y aterrado) or none (`open`, Y isolado)
    const gnd = (k) => (p['conn' + k] === 'D' ? 'none' : (p['grounding' + k] ?? 'pin'));
    const earth = (x, y, up = false) => { const d = up ? -1 : 1; return `M${x} ${y}V${y + 6 * d}M${x - 7} ${y + 6 * d}H${x + 7}M${x - 4.5} ${y + 9 * d}H${x + 4.5}M${x - 2} ${y + 12 * d}H${x + 2}`; };   // `up`: the ground hangs upward (a neutral that leaves the winding upward)
    if (p.view === 'uni') {
      // unifilar profile (Etapa U4): one lead per three-phase side (the grouped port H / X / T) and one for each star neutral (Hn / Xn / Tn); no phase pins, no bus
      const r = 22, Ystar = ([cx, cy]) => `M${cx - 6} ${cy - 8}L${cx} ${cy}L${cx + 6} ${cy - 8}M${cx} ${cy}V${cy + 9}`, Dtri = ([cx, cy]) => `M${cx} ${cy - 9}L${cx + 8} ${cy + 7}H${cx - 8}Z`;
      const ring = ([cx, cy]) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
      if (String(p.windings) === '3') {
        const P = [52, 70], S = [90, 50], T = [90, 90];
        path(`${ring(P)}${ring(S)}${ring(T)}M0 65H31M130 35H106M130 95H106`);
        if (gnd(1) === 'pin') path('M52 92V112H40V130'); else if (gnd(1) === 'solid') path('M52 92V112' + earth(52, 112));
        if (gnd(2) === 'pin') path('M90 28V0'); else if (gnd(2) === 'solid') path('M90 28V14' + earth(90, 14, true));
        if (gnd(3) === 'pin') path('M90 112V130'); else if (gnd(3) === 'solid') path('M90 112V118' + earth(90, 118));
        mark(p.conn1, Ystar(P), Dtri(P)); mark(p.conn2, Ystar(S), Dtri(S)); mark(p.conn3, Ystar(T), Dtri(T));
        tapArrow(57, 107, 80, 8);
      } else {
        path(`${ring([40, 50])}${ring([80, 50])}M0 50H18M120 50H102`);
        if (gnd(1) === 'pin') path('M40 72V100'); else if (gnd(1) === 'solid') path('M40 72V82' + earth(40, 82));
        if (gnd(2) === 'pin') path('M80 72V100'); else if (gnd(2) === 'solid') path('M80 72V82' + earth(80, 82));
        mark(p.conn1, Ystar([40, 50]), Dtri([40, 50])); mark(p.conn2, Ystar([80, 50]), Dtri([80, 50]));
        tapArrow(50, 95, 82, 5);
      }
      return;
    }
    if (String(p.windings) === '3') {
      // three windings per leg (primary P, secondary S, tertiary T): three overlapping circles, P on the left, S above and T below on the right; the outer phase leads are
      // square elbows, the neutral of a star side goes straight out (P and T down, S up)
      const r = 22, P = [52, 70], S = [90, 50], T = [90, 90], dx = 18, dy = Math.sqrt(r * r - dx * dx).toFixed(2);
      const ring = ([cx, cy]) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
      const edge = (cy, off) => (90 + Math.sqrt(r * r - (cy - off) ** 2)).toFixed(1);   // x where a horizontal lead at height `off` meets a circle of the right column centred at y = cy
      path(`${ring(P)}${ring(S)}${ring(T)}`);
      leads({A: `M0 40H${P[0] - dx}V${(P[1] - dy).toFixed(2)}`, B: `M0 70H${P[0] - r + 0}`, C: `M0 100H${P[0] - dx}V${(P[1] + +dy).toFixed(2)}`});
      leads({a: `M130 20H${S[0] + dx}V${(S[1] - dy).toFixed(2)}`, b: `M130 40H${edge(50, 40)}`, c: `M130 60H${edge(50, 60)}`});
      leads({t1: `M130 80H${edge(90, 80)}`, t2: `M130 100H${edge(90, 100)}`, t3: `M130 120H${T[0] + dx}V${(T[1] + +dy).toFixed(2)}`});
      if (gnd(1) === 'pin') path('M50 91.9V130'); else if (gnd(1) === 'solid') path('M50 91.9V112' + earth(50, 112));
      if (gnd(2) === 'pin') path('M90 28V0'); else if (gnd(2) === 'solid') path('M90 28V14' + earth(90, 14, true));
      if (gnd(3) === 'pin') path('M90 112V130'); else if (gnd(3) === 'solid') path('M90 112V118' + earth(90, 118));
      const Ystar = ([cx, cy]) => `M${cx - 6} ${cy - 8}L${cx} ${cy}L${cx + 6} ${cy - 8}M${cx} ${cy}V${cy + 9}`, Dtri = ([cx, cy]) => `M${cx} ${cy - 9}L${cx + 8} ${cy + 7}H${cx - 8}Z`;
      mark(p.conn1, Ystar(P), Dtri(P)); mark(p.conn2, Ystar(S), Dtri(S)); mark(p.conn3, Ystar(T), Dtri(T));
      tapArrow(57, 107, 80, 8);
      return;
    }
    if (p.symbolStyle === 'circles') {
      // two overlapping circles, primary on the left and secondary on the right, with the connection mark inside; the outer phase leads are square elbows, the neutral
      // of a star side goes straight down. (The shared core `lm0` has no mark in this drawing.)
      const r = 22, cy = 50, ring = (cx) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
      path(`${ring(40)}${ring(80)}`);
      leads({A: 'M0 20H24V34.9', B: 'M0 50H18', C: 'M0 80H24V65.1', a: 'M120 20H96V34.9', b: 'M120 50H102', c: 'M120 80H96V65.1'});
      if (gnd(1) === 'pin') path('M40 72V100'); else if (gnd(1) === 'solid') path('M40 72V82' + earth(40, 82));
      if (gnd(2) === 'pin') path('M80 72V100'); else if (gnd(2) === 'solid') path('M80 72V82' + earth(80, 82));
      const Ystar = (cx) => `M${cx - 6} 42L${cx} 50L${cx + 6} 42M${cx} 50V59`, Dtri = (cx) => `M${cx} 41L${cx + 8} 57H${cx - 8}Z`;   // an upright Δ
      mark(p.conn1, Ystar(40), Dtri(40)); mark(p.conn2, Ystar(80), Dtri(80));
      tapArrow(50, 95, 82, 5);
      return;
    }
    const turns = (sweep) => `a3.5 3.5 0 0 ${sweep} 0 7`.repeat(4), star = (x) => `M${x - 6} 120L${x} 128L${x + 6} 120M${x} 128V138`, delta = (x) => `M${x} 120L${x + 7} 134H${x - 7}Z`;
    const side1 = p.conn1 !== 'D', side2 = p.conn2 !== 'D', Y = [20, 60, 100];
    const shared = Number(p.lm0) > 0;   // lm0 > 0: the three legs share one core (zero-sequence coupling), drawn as one pair of continuous bars
    const dot = (cx, cy) => add('circle', {cx, cy, r: 2, class: 'fs-fill'});
    const few = phaseSet(p) !== 'ABC' ? lateralLegs(p) : null;
    if (few) { path(few.d); few.dots.forEach(([x, y]) => dot(x, y)); for (const [cx, cy] of few.polarity) add('circle', {cx, cy, r: 1.8, class: 'fs-fill'}); }
    else Y.forEach((y, i) => {
      const next = Y[(i + 1) % 3], wrap = i === 2;
      // pin leads: the one of phases B and C crosses the neutral bus (star, x = 10 / 70) or the wrap-around wire of the delta (x = 6 / 74)
      const hop1 = i > 0 ? `H${side1 ? 7 : 3}a3 3 0 0 1 6 0H16` : 'H16', hop2 = i > 0 ? `H${side2 ? 73 : 77}a3 3 0 0 0 -6 0H64` : 'H64';
      const end1 = side1 ? 'H10' : wrap ? `H6V${next}` : `H12V${next}`, end2 = side2 ? 'H70' : wrap ? `H74V${next}` : `H68V${next}`;
      path(`M0 ${y}${hop1}V${y - 14}H26${turns(1)}${end1}M80 ${y}${hop2}V${y - 14}H54${turns(0)}${end2}${shared ? '' : `M38 ${y - 16}V${y + 16}M42 ${y - 16}V${y + 16}`}`);
      add('circle', {cx: 21, cy: y - 18, r: 1.8, class: 'fs-fill'}); add('circle', {cx: 59, cy: y - 18, r: 1.8, class: 'fs-fill'});
      if (side1) { if (i > 0) dot(10, y + 14); } else dot(wrap ? 6 : 12, next);
      if (side2) { if (i > 0) dot(70, y + 14); } else dot(wrap ? 74 : 68, next);
    });
    if (shared && !few) path('M38 4V116M42 4V116');
    if (side1 && gnd(1) === 'pin') path(`M10 ${few ? 126 : 34}V140H0`); else if (side1 && gnd(1) === 'solid') path((few ? '' : 'M10 34V126') + earth(10, 126));
    if (side2 && gnd(2) === 'pin') path(`M70 ${few ? 126 : 34}V140H80`); else if (side2 && gnd(2) === 'solid') path((few ? '' : 'M70 34V126') + earth(70, 126));
    mark(p.conn1, star(27), delta(27)); mark(p.conn2, star(53), delta(53));
    for (const k of phaseList(p)) tapArrow(31, Y[k] + 18, 48, Y[k] - 19, 8);
  },
  mosfet: ({path, text, p}) => {
    path('M0 30H12M12 18V42M18 14V22M18 28V32M18 38V46M18 18H30V0M18 42H30V60M18 30H30V42M24 30L28 27M24 30L28 33');   // gate, plate, channel (enhancement), drain, source
    path('M30 12H44V24M44 36V48H30M38 36H50L44 24ZM38 24H50');                                                       // body diode (always present)
    thermalMark(path, text, p);
  },
  thyristor: ({path}) => path('M0 20H22M38 20H60M22 10L38 20L22 30ZM38 10V30M38 26L50 40'),
  dc_machine: (g) => {
    const {path, add, text} = g;
    const r = 22, cx = 30, cy = 30, edge = (y) => +(cx - Math.sqrt(r * r - (y - cy) ** 2)).toFixed(1);
    shaft(g, 'M52 30H60'); path(`M0 10H${edge(10)}M0 50H${edge(50)}`); add('circle', {...dot([cx, cy], r)});
    text('M', cx, cy - 6, 13); text('DC', cx, cy + 9, 10);
  },
  // PV generator: a rectangle (the module) with a triangle on top (the sun's roof); terminals on the sides, `+` on the pin p. With inputs (G, T) two pins leave the bottom edge.
  // constant-power load / generator (DC): circle with P and an arrow beside it: toward the component = load (absorbs), away from it = generator (delivers)
  cpl_dc: ({path, add, text, p}) => {
    path('M2 40a18 18 0 1 0 36 0a18 18 0 1 0 -36 0M20 0V22M20 58V80');   // the circle as a path: the picker's miniature fills every <circle>
    text('P', 20, 40, 14); text('=', 20, 52, 10);
    path(p.pdir === 'gen' ? 'M35 18V4M32 8L35 4L38 8' : 'M35 4V18M32 14L35 18L38 14');
  },
  // constant-power load / generator (three-phase AC): rectangle with P and 3~; the arrow beside it shows the configured active-power direction (toward = load, away = generator)
  cpl_ac3: ({path, add, text, plain, p, W, H, spec}) => {
    if (p.view === 'uni') {   // carga do unifilar: seta para fora da barra (gerador: para a barra), com a marca ZIP quando P e Q dependem da tensão
      const gen = p.pdir === 'gen', ins = spec.ports.filter((q) => q.kind !== 'bundle' && q.domain !== 'electrical'), zip = p.loadModel === 'zip';
      if (!ins.length && W === 40) {
        path(`M20 0V${gen ? 60 : 44}${loadWye(p) ? 'M20 40H40' : ''}`); path(gen ? 'M12 26L20 10L28 26Z' : 'M12 42H28L20 58Z', {fill: 'currentColor'});
        if (zip) plain('ZIP', 8, 33);
        return;
      }
      // com entradas de sinal (ângulo externo ou P, Q e FP por fio): a mesma seta, com as entradas numa barra fina à esquerda (na rede fasorial θ não aparece)
      cplInputLabels({text, spec});
      const last = Math.max(98, ins.at(-1)?.offset.y ?? 0);
      path(`M${W} 70H56V${gen ? 118 : 90}${loadWye(p) ? `M56 106V114H68V150H${W}` : ''}`); path(gen ? 'M48 102L56 86L64 102Z' : 'M48 90H64L56 106Z', {fill: 'currentColor'});
      if (ins.length) path(`${ins.map(({offset: {y}}) => `M32 ${y}H36`).join('')}M36 ${ins[0].offset.y}V${last}M36 98H44M41 95L44 98L41 101`, {class: 'fs-arrow'});
      if (zip) plain('ZIP', 56, 126);
      return;
    }
    cplInputLabels({text, spec});
    const cy = H / 2;
    add('rect', {x: 0, y: 10, width: W, height: H - 20, rx: 8, fill: 'none'});   // rounded corners; the terminals a, b, c (right) and the inputs (left) touch the edges
    text('P', W / 2 + 2, cy - 8, 16); text(`${phaseSet(p).length}~`, W / 2 + 2, cy + 12, 11);
    path(p.pdir === 'gen' ? `M${W / 2 + 26} ${cy + 10}V${cy - 10}M${W / 2 + 23} ${cy - 6}L${W / 2 + 26} ${cy - 10}L${W / 2 + 29} ${cy - 6}` : `M${W / 2 + 26} ${cy - 10}V${cy + 10}M${W / 2 + 23} ${cy + 6}L${W / 2 + 26} ${cy + 10}L${W / 2 + 29} ${cy + 6}`);
  },  // constant-power load / generator (single-phase AC): same rectangle with 1~ and the two terminals a, an
  cpl_ac1: ({path, add, text, p, W, H, spec}) => {
    cplInputLabels({text, spec});
    const cy = H / 2;
    add('rect', {x: 0, y: 10, width: W, height: H - 20, rx: 8, fill: 'none'});   // rounded corners; the terminals a, an (right) and the inputs (left) touch the edges
    text('P', W / 2 + 2, cy - 8, 16); text('1~', W / 2 + 2, cy + 12, 11);
    path(p.pdir === 'gen' ? `M${W / 2 + 26} ${cy + 10}V${cy - 10}M${W / 2 + 23} ${cy - 6}L${W / 2 + 26} ${cy - 10}L${W / 2 + 29} ${cy - 6}` : `M${W / 2 + 26} ${cy - 10}V${cy + 10}M${W / 2 + 23} ${cy + 6}L${W / 2 + 26} ${cy + 10}L${W / 2 + 29} ${cy + 6}`);
  },
  pv_generator: (g) => pvSymbol(g, false),
  pv_generatorc: (g) => pvSymbol(g, true),
  pmsm: (g) => {
    const {path, add, text} = g;
    const r = 22, cx = 30, cy = 30, edge = (y) => +(cx - Math.sqrt(r * r - (y - cy) ** 2)).toFixed(1);
    shaft(g, 'M52 30H60'); path(`${g.p?.view === 'uni' ? `M0 30H${edge(30)}` : `M0 10H${edge(10)}M0 30H${edge(30)}M0 50H${edge(50)}`}M30 52V60`); add('circle', {...dot([cx, cy], r)});
    text('PM', cx, cy - 6, 12); text('3~', cx, cy + 8, 10);
  },
  // wound-field synchronous machine: as the PM one, the field winding enters from the top (f, fn) through a coil to the rotor
  wfsm: (g) => {
    const {path, add, text} = g;
    const r = 22, cx = 30, cy = 30, edge = (y) => +(cx - Math.sqrt(r * r - (y - cy) ** 2)).toFixed(1), top = (x) => +(cy - Math.sqrt(r * r - (x - cx) ** 2)).toFixed(1);
    shaft(g, 'M52 30H60'); path(`${g.p?.view === 'uni' ? `M0 30H${edge(30)}` : `M0 10H${edge(10)}M0 30H${edge(30)}M0 50H${edge(50)}`}M30 52V60`); add('circle', {...dot([cx, cy], r)});
    path(`M20 0V${top(20)}M40 0V${top(40)}`);
    text('SM', cx, cy - 4, 12); text('3~', cx, cy + 10, 10);
  },
  // a wheel (seen from the side) on the shaft
  inertia: (g) => { shaft(g, 'M0 20H24M36 20H60'); g.add('rect', {x: 24, y: 2, width: 12, height: 36, rx: 3}); g.path('M30 2V38', {'stroke-width': 0.8}); },
  // external torque: turning arrow around the shaft, which goes through; its casing is grounded below, at 90 degrees to the shaft
  shaft_torque: (g) => { shaft(g, 'M0 20H60'); g.path('M30 0V8M24 28A10 10 0 1 1 36 28M36 28L38 22M36 28L30 27M30 31V35M20 35H40M22 35L19 40M29 35L26 40M36 35L33 40'); },
  // flange that cuts the shaft, signal output upwards
  torque_meter: (g) => { shaft(g, 'M0 20H24M36 20H60'); g.path('M24 8V32M36 8V32M30 0V12'); g.add('circle', {...dot([30, 20], 8)}); g.text('T', 30, 20, 11); },
  // two gears on the shaft line, bevel pair at 90 degrees, three gears (splitter) or planetary set (S = sun, C = carrier, R = ring)
  gearbox: (g) => {
    const kind = g.p.angle, bent = kind === '90', three = kind === 'planetary' || kind === 'split';
    shaft(g, bent ? 'M0 30H14M30 46V60' : three ? 'M0 30H14M46 30H60M30 46V60' : 'M0 30H14M46 30H60');
    g.add('rect', {x: 12, y: 12, width: 36, height: 36, rx: 4});
    if (bent) g.path('M18 20L24 24V36L18 40ZM20 46L24 40H36L40 46Z');
    else {   // rings as paths: the picker's miniature fills every <circle>
      const ring = (x, y, r) => g.path(`M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`);
      if (kind === 'planetary') {
        ring(30, 30, 15); ring(30, 30, 5); ring(30, 20, 5); ring(21.3, 35, 5); ring(38.7, 35, 5);
        g.text('S', 6, 19, 9); g.text('C', 54, 19, 9); g.text('R', 40, 55, 9);
      } else if (kind === 'split') { ring(22, 24, 7); ring(38, 24, 9); ring(30, 38, 7); }
      else { ring(23, 30, 7); ring(39, 30, 9); }
    }
  },
  friction: (g) => { shaft(g, 'M0 20H16M28 20H60'); g.path('M16 10V30M16 10H40M16 30H40M28 14V26'); },
  // bearing: the shaft goes through, held by a grounded casing
  bearing: (g) => { shaft(g, 'M0 20H60'); g.path('M22 9H38V16H22ZM22 9L38 16M38 9L22 16M22 24H38V31H22ZM22 24L38 31M38 24L22 31M30 31V34M20 34H40M22 34L19 39M29 34L26 39M36 34L33 39'); },
  torque_source: ({path, add}) => { path('M0 20H16M44 20H60M30 0V6'); add('circle', {...dot([30, 20], 14)}); path('M23 24A8 8 0 1 1 37 24M37 24L38 18M37 24L32 22'); },
  // meter on the shaft, grounded on the other side
  speed_meter: (g) => { shaft(g, 'M0 20H18M42 20H60'); g.add('circle', {...dot([30, 20], 12)}); g.text('ω', 30, 20, 13); g.path('M30 0V8M30 32V34M20 34H40M22 34L19 39M29 34L26 39M36 34L33 39'); },
  speed_sensor: (g) => { shaft(g, 'M0 20H18'); g.add('circle', {...dot([30, 20], 12)}); g.text('ω', 30, 20, 13); g.path('M42 20H60M30 32V34M20 34H40M22 34L19 39M29 34L26 39M36 34L33 39'); },
  heat_meter: ({path, add, text}) => { path('M0 20H15M45 20H60M30 35V40'); add('circle', {...dot([30, 20], 15)}); text('q', 30, 20, 14); },
  torque_sensor: ({path, add, text}) => { path('M0 20H15M45 20H60M30 35V40'); add('circle', {...dot([30, 20], 15)}); text('T', 30, 20, 14); },
  temp_sensor: ({path, add, text}) => { path('M0 20H10M50 20H60'); add('rect', {x: 10, y: 6, width: 40, height: 28, rx: BLOCK_RX}); text('T °C', 30, 20, 11); },
  ambient: ({path, add, text}) => { path('M20 0V16'); add('circle', {...dot([20, 26], 10)}); text('T', 20, 26, 10); },
  thermal_resistor: ({path, add}) => { path('M0 20H14M46 20H60'); add('rect', {x: 14, y: 10, width: 32, height: 20, rx: BLOCK_RX}); path('M20 30L26 10M28 30L34 10M36 30L42 10M44 30L46 26M14 14L18 10'); },
  thermal_capacitor: ({path}) => path('M20 0V14M8 14H32M8 22H32M20 22V30M12 30H28M15 34H25'),
  heat_source: ({path, add, text}) => { path('M0 20H16M44 20H60M30 0V6'); add('circle', {...dot([30, 20], 14)}); text('P', 30, 20, 13); },
  heatsink: ({path, add}) => { path('M30 0V10M12 20V46M21 20V46M30 20V46M39 20V46M48 20V46'); add('rect', {x: 6, y: 10, width: 48, height: 10, rx: BLOCK_RX}); path('M9 12L13 18M19 12L23 18M29 12L33 18M39 12L43 18M49 12L53 18'); },
};
/** Label of a PWM pin (g1, gn1…) of a Simulated DSP: the name of the program output that drives it ("gn" for the complement), or null for the other pins. */
function dspPinName(p, id, names) {
  const m = /^(gn|g)(\d+)$/.exec(id);
  if (!m) return null;
  const nout = names.outs.length, k = Math.max(0, Number(p?.npwm ?? 0) || 0), name = names.outs[nout - k + Number(m[2]) - 1] ?? 'pwm' + m[2];
  return m[1] === 'gn' ? `${name}n` : name;
}
// ---- signal blocks: body rectangle x in [10, W-10], y in [5, H-5], leads from the pins ----
const BLOCK = {
  constant: ({text, p}) => text(short(p.value, 9), 40, 'mid', 12, {tex: exprTex(short(p.value, 14))}),
  step: ({path}) => path('M16 {H-12}H38V12H64'),
  sine: ({path}) => path('M16 20c6-14 12-14 24 0s18 14 24 0'),
  ramp: ({path}) => path('M16 {H-12}H30L62 12'),
  carrier: ({path, p}) => { const v = Number(p.duty), d = 24 * (Number.isFinite(v) && v >= 0 && v <= 1 ? v : 0.5); path(`M14 {H-12}L${14 + d} 12L38 {H-12}L${38 + d} 12L62 {H-12}`); },   // the drawing follows the duty cycle
  pulse: ({path}) => path('M14 {H-12}H24V12H36V{H-12}H48V12H60V{H-12}H66'),
  points: ({path}) => path('M14 {H-12}L26 18L40 24L52 12H64'),
  random: ({path}) => path('M14 22L19 14L24 28L30 10L36 24L42 16L48 30L54 12L60 20L66 16'),
  gain: null, sum: null, product: null,
  saturation: ({path}) => path('M20 {H-12}H28L52 12H60'),
  dynamic_saturation: ({path, text}) => { path('M20 {H-14}H28L52 14H60'); text('lim', 'mid', 'mid', 8, {tex: rm('lim')}); },
  rate_limiter: ({path, text}) => { path('M18 {H-8}H30L52 {H-24}H62'); text('du/dt', 'mid', 14, 10, {tex: '\\frac{d}{dt}'}); },
  deadzone: ({path}) => path('M18 {H-8}L30 {H-20}H46L58 8'),
  relay: ({path}) => path('M16 {H-10}H46V10H62M46 10H30V{H-10}M43 22L46 18L49 22M27 18L30 22L33 18'),
  backlash: ({path}) => path('M17 {H-9}L35 9H60L42 {H-9}ZM23 20.5L27.5 18L28 23M54 19.5L49.5 22L49 17'),
  // RMS / mean: the outputs are named at their pins (the pins in use: `outputs` = both | rms | mean), language-independent notation
  rms_mean: ({text, spec}) => {
    for (const q of spec.ports) {
      if (q.kind === 'signal-in') text('u', 14, q.offset.y, 9, {anchor: 'start', tex: 'u'});
      else text(q.id === 'rms' ? 'RMS' : 'avg', spec.W - 14, q.offset.y, 9, {anchor: 'end', tex: q.id === 'rms' ? '\\mathrm{RMS}' : '\\bar{x}'});
    }
  },
  quantizer: ({path}) => path('M20 {H-12}H28V{H-18}H36V{H-24}H44V12H52'),
  // wrap / unwrap angle: sawtooth -> ramp (unwrap) or ramp -> sawtooth (wrap)
  unwrap: ({path, p}) => path(p.mode === 'wrap' ? 'M15 {H-10}L31 12M39 20H47M44.5 17L47 20L44.5 23M51 {H-12}L57 12V{H-12}L63 12V{H-12}L69 12' : 'M17 {H-12}L23 12V{H-12}L29 12V{H-12}L35 12M39 20H47M44.5 17L47 20L44.5 23M51 {H-12}L65 12'),
  lut: ({path, p}) => (String(p.dimension) === '2'
    ? path('M14 {H-16}L34 {H-28}L60 {H-16}L40 {H-4}ZM24 {H-22}L50 {H-10}M44 {H-22}L30 {H-10}')   // tabela 2-D: malha (superfície)
    : path('M16 {H-12}L30 {H-22}L40 {H-16}L52 12H62')),   // tabela 1-D: curva por trechos
  integrator: ({text, p, W, H}) => {
    const rule = p.domain === 'discrete' ? p.imethod : null;
    // External limits have a top and bottom lead; center the function between their labels.
    const ext = p.layout === 'ext-limits', fy = ext ? H / 2 : 20;
    const rst = p.layout === 'reset' || p.layout === 'reset-pause', hold = p.layout === 'reset-pause' || p.layout === 'wrap-pause', bottom = rst || hold || p.layout === 'ext-limits' ? H - 10 : H - 5;
    if (rule === 'backward') text('1/(1−z⁻¹)', 'mid', fy, 11, {tex: '\\frac{1}{1-z^{-1}}'});
    else if (rule === 'trapezoidal') text('(z+1)/2(z−1)', 'mid', fy, 10, {tex: '\\frac{z+1}{2(z-1)}'});
    else if (p.domain === 'discrete') text('1/(z−1)', 'mid', fy, 12, {tex: '\\frac{1}{z-1}'});
    else text('1/s', 'mid', fy, 14, {tex: '\\frac{1}{s}'});
    if (p.domain === 'discretized') text(short(p.dmethod || 'tustin', 8), ext ? 14 : W - 14, rst || hold ? 38 : bottom - 4, 7.5, {tex: rm(short(p.dmethod || 'tustin', 8)), anchor: ext ? 'start' : 'end'});
    if (rst) text('rst', hold ? 30 : 40, bottom - 7, 8, {tex: rm('rst')});
    if (hold) text('hold', rst ? 50 : 40, bottom - 7, 8, {tex: rm('hold')});
    if (ext) { text('hi', W / 2 + 13, 16, 8, {tex: rm('hi')}); text('lo', W / 2 + 13, H - 16, 8, {tex: rm('lo')}); }
    if (p.layout === 'wrap-pause') text('mod', 56, 12, 8, {tex: rm('mod')});
  },
  // Filters: a sketch of the gain curve |H| (low-pass, high-pass, band-pass, band-stop; the band ones differ by their poles) and the characteristic frequency under it.
  filter: ({path, text, p, W, H}) => {
    const kind = p.kind ?? 'lpf', pole = p.pole ?? 'complex', hold = kind === 'lpf' && (p.hold === true || p.hold === 'true');
    const curve = {
      lpf: 'M16 11H26C38 11 40 23 52 23H64',
      hpf: 'M16 23H28C40 23 42 11 54 11H64',
      bpf: pole === 'real' ? 'M16 24H24C31 24 33 12 40 12C47 12 49 24 56 24H64' : 'M16 24H30C36 24 37 9 40 9C43 9 44 24 50 24H64',
      bsf: pole === 'real' ? 'M16 11H24C31 11 33 23 40 23C47 23 49 11 56 11H64' : pole === 'notch' ? 'M16 11H35C38 11 38 25 40 25C42 25 42 11 45 11H64' : 'M16 11H30C36 11 37 25 40 25C43 25 44 11 50 11H64',
    }[kind] ?? 'M16 11H64';
    path(curve);
    if ((kind === 'lpf' || kind === 'hpf') && String(p.order) === '2') text('2', kind === 'lpf' ? 60 : 20, 17, 8, {tex: '2'});
    const f = kind === 'lpf' || kind === 'hpf' ? p.fc : pole === 'real' ? `${short(String(p.f1 ?? ''), 4)}–${short(String(p.f2 ?? ''), 4)}` : p.f0;
    const label = `${short(String(f ?? '').trim(), 9)} Hz${p.domain === 'discretized' || p.domain === 'discrete' ? ' · z' : ''}`;
    text(label, 'mid', 31, 8, {tex: rm(label)});
    if (hold) text('hold', 40, H - 16, 8, {tex: rm('hold')});
  },
  // PI / PID: the name, a small saturation curve (the output limiter) and, under the box, the labels of the optional pins aw (external anti-windup) and hold
  pid: ({path, text, p, W, H}) => {
    const name = p.kind === 'pid' ? 'PID' : 'PI', on = (v) => v === true || v === 'true', aw = on(p.awin), hold = on(p.hold), bottom = aw || hold ? H - 10 : H - 5;
    text(name, 'mid', 17, 14, {tex: rm(name)});
    const y = bottom - 7;
    path(`M28 ${y}H34L46 ${y - 8}H52`);
    if (p.domain === 'discretized' || p.domain === 'discrete') text('z', W - 14, 15, 8, {tex: 'z'});
    if (aw) text('aw', hold ? 30 : 40, bottom - 7, 8, {tex: rm('aw')});
    if (hold) text('hold', aw ? 50 : 40, bottom - 7, 8, {tex: rm('hold')});
  },
  zoh: ({text}) => text('ZOH', 'mid', 'mid', 12, {tex: rm('ZOH')}),
  delay: ({text}) => text('z⁻¹', 'mid', 'mid', 14, {tex: 'z^{-1}'}),
  // circular buffer: ring of 6 cells (arcs), write pointer (arrow onto the ring) and N (the size) at the centre
  circbuf: ({path, text, H}) => {
    const cx = 40, cy = H / 2, r = 9, pt = (a, rr = r) => `${(cx + rr * Math.cos(a * Math.PI / 180)).toFixed(2)} ${(cy + rr * Math.sin(a * Math.PI / 180)).toFixed(2)}`;
    for (let k = 0; k < 6; k++) path(`M${pt(k * 60 + 9)}A${r} ${r} 0 0 1 ${pt(k * 60 + 51)}`, {'stroke-width': 3});
    path(`M${cx} ${cy - r - 9}V${cy - r - 3}M${cx - 2.5} ${cy - r - 5.5}L${cx} ${cy - r - 2.5}L${cx + 2.5} ${cy - r - 5.5}`, {class: 'fs-arrow'});
    text('N', 'mid', 'mid', 8, {tex: 'N'});
  },
  tdelay: ({text}) => text('e⁻ˢᵗ', 'mid', 'mid', 14, {tex: 'e^{-s\\tau_d}'}),
  delayn: ({text}) => text('z⁻ᴺ', 'mid', 'mid', 14, {tex: 'z^{-N}'}),
  sample_hold: ({path, text, p, W}) => {
    text('S/H', 'mid', 14, 12);
    // switch (arm closed on the edge) feeding the hold capacitor, and the selected edge of the trigger near its pin
    path(`M${W / 2 - 22} 26h14l14-8M${W / 2 + 6} 26h16M${W / 2 + 22} 26v8M${W / 2 + 14} 34h16`);
    path(p.edge === 'falling' ? 'M8 36h8v10h8' : 'M8 46h8v-10h8');
  },
  fsm: ({path, text, W, H}) => {
    text('FSM', 'mid', 14, 13);
    // three states in a row joined by arrows
    const y = H / 2 + 6, x = W / 2 - 30;
    path(`M${x} ${y}h10m-4-3l4 3l-4 3M${x + 20} ${y}h10m-4-3l4 3l-4 3M${x + 40} ${y}h10`);
    path(`M${x - 6} ${y - 5}h4v10h-4zM${x + 14} ${y - 5}h4v10h-4zM${x + 34} ${y - 5}h4v10h-4z`);
  },
  counter: ({path, text, p, W}) => {
    const mode = p.mode ?? 'up', mark = mode === 'down' ? '−1' : mode === 'updown' ? '±1' : '+1';
    text('CNT', 'mid', 14, 12);
    text(mark, 'mid', 28, 11);
    // staircase going up, down, or both ways
    const x = W / 2 - 16;
    path(mode === 'down' ? `M${x} 40h8v4h8v4h8v4h8` : mode === 'updown' ? `M${x} 50h8v-4h8v-4h8v4h8v4` : `M${x} 52h8v-4h8v-4h8v-4h8`);
  },
  edge_detect: ({path, text, p, W}) => {
    text(p.kind === 'zero' ? '0×' : '⇅', 'mid', 14, 13);
    const x = W / 2 - 22, up = p.edge !== 'falling', down = p.edge !== 'rising';
    // the signal (a square wave, or a line through zero) above the event marks: an up arrow for the rising edge, a down arrow for the falling one
    path(p.kind === 'zero' ? `M${x} 40Q${x + 11} 28 ${x + 22} 40T${x + 44} 40` : `M${x} 40h10v-8h14v8h20`);
    if (up) path(`M${W / 2 - 6} 52v-8m-3 3l3-3l3 3`);
    if (down) path(`M${W / 2 + 8} 44v8m-3-3l3 3l3-3`);
  },
  timer: ({path, text, p, W}) => {
    text(String(p.mode ?? 'ton').toUpperCase(), 'mid', 12, 10);
    const x = W / 2 - 24;
    path(`M${x} 24h10v-6h18v6h20`);
    const mode = p.mode ?? 'ton', on = mode === 'ton' ? 20 : 10, off = mode === 'tof' ? 38 : mode === 'tp' ? 24 : 28;
    path(`M${x} 35h${on}v-6h${off-on}v6h${48-off}`);
  },
  deadtime: ({path, p}) => {
    const shift = p.timingMode === 'overlap' ? -5 : 5;
    path(`M16 25H${26+shift}V15H${54-shift}V25H64M16 35H${26-shift}V45H${54+shift}V35H64`);
  },
  // PWM with the carrier drawn under the name (none when it comes from the pin `c`); with several inputs the pins are numbered
  pwm: ({text, path, p, W, H}) => {
    const cx = W / 2, n = p.n > 1 ? Number(p.n) : 1, internal = p.carrier === 'triangle' || p.carrier === 'sawtooth';
    text('PWM', cx, internal ? H / 2 - 7 : H / 2, 12, {tex: rm('PWM')});
    if (internal) path(p.carrier === 'sawtooth' ? `M${cx - 14} ${H / 2 + 12}L${cx} ${H / 2 + 3}V${H / 2 + 12}L${cx + 14} ${H / 2 + 3}V${H / 2 + 12}` : `M${cx - 14} ${H / 2 + 12}L${cx - 7} ${H / 2 + 3}L${cx} ${H / 2 + 12}L${cx + 7} ${H / 2 + 3}L${cx + 14} ${H / 2 + 12}`);
    // external carrier: a little triangle wave inside the body beside the carrier pin `c` (the last input), so it is told apart from the modulating ones
    if (!internal) { const cy = 20 * (n + 1); path(`M14 ${cy + 4}L18 ${cy - 4}L22 ${cy + 4}L26 ${cy - 4}L30 ${cy + 4}`); }
    if (n > 1) for (let k = 0; k < n; k++) { text(String(k + 1), 16, 20 + 20 * k, 9.5); text(String(k + 1), W - 16, 20 + 40 * k, 9.5); text(`${k + 1}′`, W - 16, 40 + 40 * k, 9.5); }
  },
  real2complex: ({text}) => text('re + j·im', 'mid', 'mid', 10.5, {tex: '\\mathrm{re}+j\\,\\mathrm{im}'}),
  complex2real: ({text}) => text('z → re, im', 'mid', 'mid', 10.5, {tex: 'z\\to\\mathrm{re},\\mathrm{im}'}),
  absval: ({text}) => text('|z|', 'mid', 'mid', 14, {tex: '|z|'}),
  abs_angle: ({text}) => text('|z|  ∠z', 'mid', 'mid', 11.5, {tex: '|z|\\;\\angle z'}),
  datatype: ({text, p}) => text('→ ' + short(p.to, 7), 'mid', 'mid', 11, {tex: '\\to ' + rm(short(p.to, 7))}),
  selector: ({text, p}) => text(p.mode === 'port' ? 'u(idx)' : 'u(' + short(p.indices, 5) + ')', 'mid', 'mid', 11, {tex: p.mode === 'port' ? 'u(\\mathrm{idx})' : 'u(' + exprTex(short(p.indices, 8)) + ')'}),
  minmax: ({text, p}) => text(p.op === 'max' ? 'max' : 'min', 'mid', 'mid', 13, {tex: p.op === 'max' ? '\\max' : '\\min'}),
  mathfn: ({text, p}) => text(short(p.fn, 9) + '(u)', 'mid', 'mid', 12, {tex: '\\operatorname{' + String(short(p.fn, 9)).replace(/[^A-Za-z0-9]/g, '') + '}(u)'}),
  // signal switch, rectangle: every data input is written beside its pin (index mode: the command value that picks it, 0, 1, 2... or 1..n with base 1; threshold mode: 1 for u1, the condition true, and 0 for u3) and the
  // command pin is named `ctrl` (the pin id, the same sigla in pt, en and es, like `rst` / `hold` of the integrator). The command is below in both modes.
  sigswitch: ({text, p, W, H, spec}) => {
    const index = p.criterion === 'index', base = p.base === '1' || p.base === 1 ? 1 : 0;
    if (!index) {   // the condition, written with the pin's name and the configured threshold (never `t`: in a simulator it is time)
      const thr = short(String(p.threshold ?? '0').trim() || '0', 3), op = p.criterion === '>' ? '>' : '≥';
      if (p.criterion === '~=0') text('ctrl ≠ 0', 25, 'mid', 9, {anchor: 'start', tex: rm('ctrl') + '\\neq 0'});
      else text(`ctrl ${op} ${thr}`, 25, 'mid', 9, {anchor: 'start', tex: rm('ctrl') + (op === '>' ? '>' : '\\geq ') + exprTex(thr)});
    }
    spec.ports.filter((q) => q.kind === 'in' || q.id === 'ctrl' || /^u\d+$/.test(q.id)).forEach((q, k) => {
      if (q.id === 'ctrl') { if (q.offset.y >= H) text('ctrl', W / 2, H - 17, 8, {tex: rm('ctrl')}); else text('ctrl', 14, q.offset.y, 8, {anchor: 'start', tex: rm('ctrl')}); }
      else if (index) text(String(base + k), 14, q.offset.y, 9, {anchor: 'start'});
      else text(q.id === 'u1' ? '1' : '0', 14, q.offset.y, 9, {anchor: 'start'});   // threshold: 1 = condition true (u1), 0 = false (u3)
    });
  },
  simple_c: ({text, W, H, spec, p}) => {
    const names=simpleCPortLabels(p);
    for (const q of spec.ports) { const input=q.id.startsWith('u'); const n=Number(q.id.slice(1))-1; text(short((input?names.ins:names.outs)[n] ?? (input?'x':'y')+(n+1),7),input?12:W-12,q.offset.y,9,{anchor:input?'start':'end'}); }
    text('C',W/2,H/2,13,{tex:'C'});
  },
  blackbox: (a) => BLOCK.c_function({...a, label: 'BB'}),
  sim_dsp: (a) => BLOCK.c_function({...a, label: 'DSP'}),
  c_function: ({text, W, H, spec, p, label = 'C'}) => {
    const names=cFunctionPinLabels(p);
    for (const q of spec.ports) { const input=q.id.startsWith('u'); const n=Number(q.id.slice(1))-1; text(short(dspPinName(p,q.id,names) ?? (input?names.ins:names.outs)[n] ?? (input?'x':'y')+(n+1),9),input?12:W-12,q.offset.y,9,{anchor:input?'start':'end'}); }
    text(label,W/2,H/2,13,{tex:label});
  },
  script: ({text, p, W, spec, component}) => {
    // names of the inputs / outputs from the function signature, beside the pins (bold = vector signal); without a readable signature: f(u)
    const info = component && scriptPinInfo(component), lab = info ? scriptPinLabels(p, info.functions, info.widths) : {ins: [], outs: []};
    if (!lab.ins.length && !lab.outs.length) { text('f(u)', 'mid', 'mid', 13, {tex: 'f(u)'}); return; }
    const put = (l, x, anchor) => { const q = spec.ports.find((r) => r.id === l.id); if (!q) return;
      const nm = short(l.name, 7), tex = l.vector ? '\\mathbf{' + nm.replace(/[^A-Za-z0-9]/g, '') + '}' : nameTex(nm);
      text(nm, x, q.offset.y, 9.5, {tex, anchor, weight: l.vector ? 800 : 400}); };
    lab.ins.forEach((l) => put(l, 16, 'start'));
    lab.outs.forEach((l) => put(l, W - 16, 'end'));
  },
  // Non-linear state space: the standard equation on the face (two lines); f and g are defined in scripts.functions
  nlss: ({text, p, W, H}) => {
    const d = p.domain === 'discrete', cx = W / 2;
    text(d ? 'x[k+1]=f(x,u,k)' : 'x\u0307=f(x,u,t)', cx, H / 2 - 9, 10, {tex: d ? 'x[k{+}1]=f(x,u,k)' : '\\dot{x}=f(x,u,t)', maxWidth: W - 36, maxHeight: 16});
    text('y=g(x,u,' + (d ? 'k' : 't') + ')', cx, H / 2 + 9, 10, {tex: 'y=g(x,u,' + (d ? 'k' : 't') + ')', maxWidth: W - 36, maxHeight: 16});
  },
  // the equation itself (one output) or f(x); with several inputs / outputs, their names x1.. / y1.. beside the pins
  expression: ({text, p, W, H, spec}) => {
    const ins = spec.ports.filter((q) => q.id.startsWith('u')), outs = spec.ports.filter((q) => q.id.startsWith('y'));
    const many = ins.length > 1, several = outs.length > 1, e = String(p.expr ?? '').trim();
    if (many) ins.forEach((q, i) => text('x' + (i + 1), 14, q.offset.y, 9, {anchor: 'start', tex: 'x_{' + (i + 1) + '}'}));
    if (several) { outs.forEach((q, i) => text('y' + (i + 1), W - 14, q.offset.y, 9, {anchor: 'end', tex: 'y_{' + (i + 1) + '}'})); text('f(x)', W / 2, H / 2, 12, {tex: 'f(x)'}); return; }
    const cx = many ? (W + 18) / 2 : W / 2;
    text(e || 'f(x)', cx, H / 2, 10, {tex: exprTex(e || 'f(x)'), maxWidth: many ? W - 48 : W - 32, maxHeight: 20});
  },
  // a sheet with the arrow coming out (read) or going in (write)
  from_file: ({path}) => path('M17 8H28L33 13V32H17ZM28 8V13H33M25 22H44M39 18L44 22L39 26'),
  to_file: ({path}) => path('M27 8H38L43 13V32H27ZM38 8V13H43M16 22H35M30 18L35 22L30 26'),
  probe: ({path, add}) => { add('rect', {x: 16, y: 11, width: 28, height: 18, rx: BLOCK_RX}); path('M19 24L25 16L31 22L37 14L41 18'); },
};
const fraction = (disc) => ({text, add, p, W, H}) => {
  const cx = W / 2, y = H / 2, v = disc ? 'z' : 's';
  const n = Math.max(12, Math.floor((W - 8) / 6));   // characters that fit (12 in the usual 80 px box)
  text(short(p.num, n), cx, y - 8, 10, {tex: polyTex(p.num, v), maxWidth: W - 36, maxHeight: 15}); add('line', {x1: 18, y1: y, x2: W - 18, y2: y}); text(short(p.den, n), cx, y + 9, 10, {tex: polyTex(p.den, v), maxWidth: W - 36, maxHeight: 15});
};
function stateSpace(disc) {
  return ({text, W, H}) => {
    const cx = W / 2;
    const x = '\\mathbf{x}', y = '\\mathbf{y}', u = '\\mathbf{u}';
    const A = '\\mathbf{A}', B = '\\mathbf{B}', C = '\\mathbf{C}', D = '\\mathbf{D}';
    const first = disc ? `${x}[k{+}1]=${A}${x}[k]+${B}${u}[k]` : `\\dot{${x}}=${A}${x}+${B}${u}`;
    const second = disc ? `${y}[k]=${C}${x}[k]+${D}${u}[k]` : `${y}=${C}${x}+${D}${u}`;
    text(disc ? 'x[k+1]=Ax[k]+Bu[k]' : "x'=Ax+Bu", cx, H / 2 - 9, 10, {tex: first, maxWidth: W - 32, maxHeight: 16});
    text(disc ? 'y[k]=Cx[k]+Du[k]' : 'y=Cx+Du', cx, H / 2 + 9, 10, {tex: second, maxWidth: W - 32, maxHeight: 16});
  };
}
BLOCK.dss = stateSpace(true); BLOCK.dtf = fraction(true);
// one editor block, three domains: discretized shows the CONTINUOUS model (s) with the method written small in the corner
const methodTag = ({text, p, W, H}) => { if (p.domain === 'discretized') text(short(p.dmethod || 'tustin', 8), W - 14, H - 6, 7.5, {tex: rm(short(p.dmethod || 'tustin', 8)), anchor: 'end'}); };
BLOCK.ss = (a) => { stateSpace(a.p.domain === 'discrete')(a); methodTag(a); };
// transfer function layouts: polynomial = fraction of polynomials; zpk = k∏(s−zᵢ) over ∏(s−pᵢ) (roots as typed); parallel = Σ rᵢ/(s−pᵢ) + d
const rootList = (v) => parseComplexVector(v) ?? [];
const num3 = (x) => Math.abs(Number(x.toPrecision(3)));
const factor = (c, v) => (c[1] !== 0 ? `(${v}²…)` : c[0] === 0 ? v : `(${v}${c[0] > 0 ? '−' : '+'}${num3(c[0])})`);
/** Factors of a root list: real roots one by one, each conjugate pair as one second order factor. */
const factors = (list, v) => {
  const real = list.filter((c) => c[1] === 0).map((c) => factor(c, v)), pairs = list.filter((c) => c[1] > 0).map((c) => factor(c, v));
  return [...real, ...pairs].join('') || '1';
};
const factorTex = (list, v) => {
  const real = list.filter((c) => c[1] === 0).map((c) => (c[0] === 0 ? v : `(${v}${c[0] > 0 ? '-' : '+'}${num3(c[0])})`));
  const pairs = list.filter((c) => c[1] > 0).map((c) => `(${v}^2${c[0] > 0 ? '-' : '+'}${num3(2 * c[0])}${v}+${num3(c[0] * c[0] + c[1] * c[1])})`.replace('+-', '-'));
  return [...real, ...pairs].join('') || '1';
};
function zpkSymbol(disc) {
  return ({text, add, p, W, H}) => {
    const v = disc ? 'z' : 's', cx = W / 2, y = H / 2, n = Math.max(12, Math.floor((W - 8) / 6));
    const z = rootList(p.z), pl = rootList(p.p);
    text(short(`${short(p.k, 6)}${factors(z, v)}`, n), cx, y - 8, 10, {tex: `${short(p.k, 6)}\\,${factorTex(z, v)}`});
    add('line', {x1: 18, y1: y, x2: W - 18, y2: y});
    text(short(factors(pl, v), n), cx, y + 9, 10, {tex: factorTex(pl, v)});
  };
}
function parallelSymbol(disc) {
  return ({text, p, W}) => {
    const v = disc ? 'z' : 's', n = Math.max(12, Math.floor((W - 8) / 6)), r = rootList(p.r), pl = rootList(p.p);
    const term = (rr, pp) => (disc ? `${num3(rr[0])}/(1${pp[0] > 0 ? '−' : '+'}${num3(pp[0])}z⁻¹)` : `${num3(rr[0])}/(s${pp[0] > 0 ? '−' : '+'}${num3(pp[0])})`);
    const terms = r.map((rr, i) => (pl[i] && pl[i][1] === 0 && rr[1] === 0 ? term(rr, pl[i]) : null)).filter(Boolean);
    if (pl.some((c) => c[1] > 0)) terms.push(`Σ(${v}²…)`);
    if (Number(p.d) !== 0 && String(p.d).trim() !== '') terms.push(short(p.d, 5));
    text(short(terms.join(' + ') || '0', n), 'mid', 'mid', 10, {tex: `\\sum_i \\frac{r_i}{${disc ? '1-p_i z^{-1}' : `${v}-p_i`}}${Number(p.d) !== 0 ? '+d' : ''}`});
  };
}
BLOCK.tf = (a) => {
  const disc = a.p.domain === 'discrete', form = a.p.form;
  if (form === 'zpk') zpkSymbol(disc)(a); else if (form === 'parallel') parallelSymbol(disc)(a); else fraction(disc)(a);
  methodTag(a);
};

// Render measured lines at the minimum readable size. Before measurement is ready,
// retain the complete text in the available area.
function displayLines(doc, g, component, value, x, y, width, height, measureWidth = width) {
  const holder = mk(doc, 'g');
  g.appendChild(holder);
  const draw = layout => {
    if (!layout?.lines?.length) return;
    holder.replaceChildren();
    let top = y - layout.height / 2;
    for (const line of layout.lines) {
      if (line.tex) addLabel(doc, holder, {text: value, tex: line.tex, size: 8,
        transform: uprightTransform(component, x, top + line.height / 2), maxWidth: width, maxHeight: line.height});
      top += line.height + layout.gap;
    }
  };
  const layout = getDisplayLabelLayout(value, {maxWidth: measureWidth});
  if (layout?.lines?.length && holder.replaceChildren) { draw(layout); return; }
  addLabel(doc, holder, {text: value, tex: displayTex(value), size: 8,
    transform: uprightTransform(component, x, y), maxWidth: width, maxHeight: height});
  if (holder.replaceChildren && doc.defaultView) {
    measureDisplayLabel(value, {maxWidth: measureWidth, document: doc}).then(draw).catch(() => {});
  }
}

/** A colour no drawing uses, so the fill by role can be found after the drawing is made. */
const FILL_MARK = '#010203';
/**
 * One drawing of a submodel's symbol (evlm/symbol-drawings.js), stretched with the instance; a text keeps its size and stays upright, about its centre.
 * A colour by role (`tone`: muted, accent) is a class that follows the theme.
 */
function symbolDrawing(component, d, sx, sy, doc) {
  const x = d.position.x * sx, y = d.position.y * sy, g = mk(doc, 'g', {'data-symbol-drawing': d.id, ...(d.tone ? {class: `fs-sym-${d.tone}`} : {})});
  if (d.type === 'glyph') {   // a catalog component as the Canvas draws it, with its default values and without its pins (the block's are the pins)
    const desc = fastsimDomain.types[d.glyph];
    if (!desc) return g;
    const params = Object.fromEntries(Object.entries(desc.params ?? {}).map(([k, s]) => [k, s.default]));
    let out;
    try { out = fastsimSymbolRenderer({id: '', type: d.glyph, params, position: {x: 0, y: 0}, rotation: 0, mirror: false}, {document: doc}); } catch { return g; }
    for (const pin of out.node.querySelectorAll('.fs-port, [data-pin]')) pin.remove();
    const {w, h} = out.bbox, c = {x: out.bbox.x + w / 2, y: out.bbox.y + h / 2};
    g.setAttribute('transform', `translate(${x} ${y}) rotate(${d.rotation} ${c.x} ${c.y})${d.mirror ? ` translate(${2 * c.x} 0) scale(-1 1)` : ''}`);
    if (d.color) g.setAttribute('style', `color:${d.color}`);
    g.appendChild(out.node);
    return g;
  }
  if (d.type === 'note') {
    // `{name}`: the value this instance gives the parameter `name` (a text without its quotes), outside `$...$` (where braces are the formula's); a name that
    // is not a parameter stays as written
    const said = (v) => { const s = String(v ?? ''), m = /^'((?:[^']|'')*)'$/s.exec(s.trim()); return m ? m[1].replace(/''/g, "'") : s; };
    const shown = String(d.params.text ?? '').split('$').map((part, i) => (i % 2 ? part : part.replace(/\{([A-Za-z_]\w*)\}/g, (all, k) => (Object.hasOwn(component.params ?? {}, k) ? said(component.params[k]) : all)))).join('$');
    if (shown !== d.params.text) d = {...d, params: {...d.params, text: shown}};
    const out = renderCanvasNote(mk(doc, 'g'), {...d, mirror: false}, doc), cx = out.bbox.x + out.bbox.w / 2, cy = out.bbox.y + out.bbox.h / 2;
    out.node.setAttribute('transform', `translate(${-cx} ${-cy})`);
    g.setAttribute('transform', `${uprightTransform(component, x + cx, y + cy)}`);
    g.appendChild(out.node);
    return g;
  }
  const points = JSON.stringify(JSON.parse(d.params.points).map((p) => ({x: p.x * sx, y: p.y * sy})));
  const scaled = {...d, params: {...d.params, points, x: d.params.x * sx, y: d.params.y * sy, width: d.params.width * sx, height: d.params.height * sy}};
  g.setAttribute('transform', `translate(${x} ${y}) rotate(${d.rotation}) scale(${d.mirror ? -1 : 1} 1)`);
  if (d.fillTone) scaled.params.fill = FILL_MARK;
  const node = renderCanvasDrawing(mk(doc, 'g'), scaled, doc, {ink: 'currentColor', line: 1.5}).node;
  // `fill='fill'`: a light fill of the colour of the line, in both themes
  const lineColour = /^#[0-9a-f]{6}$/i.test(d.params.color ?? '') ? d.params.color : 'currentColor';   // the colour the line has: its own, or the one of the theme (ink or role)
  if (d.fillTone) for (const el of [node, ...node.querySelectorAll('*')]) if (el.getAttribute?.('fill') === FILL_MARK) { el.setAttribute('fill', lineColour); el.setAttribute('fill-opacity', '0.15'); }
  g.appendChild(node);
  return g;
}
/** Submodel instance (type `sub.<key>`): rectangle with the external layout's title and the port names beside each pin (docs/FAST-SIM.md section 3). */
/** The frame, pins and title of a block, without its drawings (`spec` of deriveSubSpec): what stays under them in the symbol view. */
export const renderSubFrame = (spec, doc = document) => subSymbol({id: '', params: {}, rotation: 0, mirror: false}, {...spec, shown: null, drawn: null}, doc, {drawings: false}).node;   // every pin has its place in the symbol, also the ones of another choice; every glyph too, whatever its condition
function subSymbol(component, baseSpec, doc, {drawings = true} = {}) {
  const spec = sizedSubSpec(baseSpec, component.params);
  const {W, H} = spec, g = mk(doc, 'g', {'data-sym': 'submodel'});
  g.appendChild(mk(doc, 'rect', {x: 8, y: 6, width: W - 16, height: H - 12, rx: BLOCK_RX, fill: 'none', 'class': 'fs-submodel'}));
  const txt = (str, x, y, size, anchor = 'middle', weight = 600) => addLabel(doc, g, {text: str, tex: rm(str), size, transform: uprightTransform(component, x, y), anchor, weight});
  // without drawings (the frame of the symbol view): only the glyphs, which the Canvas does not edit
  for (const d of spec.drawings) if (drawings || d.type === 'glyph') g.appendChild(symbolDrawing(component, d, W / spec.base.W, H / spec.base.H, doc));
  const custom = String(component.display?.text ?? '').trim();
  if (custom) {
    const area = subDisplayArea(spec);
    displayLines(doc, g, component, custom, area.x, area.y, area.width, area.height, subDisplayMaxWidth(baseSpec));
  } else if (spec.title) txt(short(spec.title, Math.max(6, Math.floor((W - 24) / 7))), W / 2, spec.drawings.length ? 16 : H / 2, 12);
  for (const q of spec.ports) {
    const {x, y} = q.offset, inward = q.side === 'l' ? [1, 0] : q.side === 'r' ? [-1, 0] : q.side === 't' ? [0, 1] : [0, -1];
    g.appendChild(mk(doc, 'path', {d: `M${x} ${y}L${x + inward[0] * 8} ${y + inward[1] * 8}`, fill: 'none'}));
    // the control pins of a conditioned submodel (C8): a square for enable and a triangle for trigger, each with its tag, so they never pass for data pins
    if (q.control === 'enable') g.appendChild(mk(doc, 'rect', {x: x - 3.4, y: y - 3.4, width: 6.8, height: 6.8, class: `fs-port fs-ctl fs-dom-${q.domain}`, 'data-pin': q.id, 'data-control': 'enable'}));
    else if (q.control === 'trigger') g.appendChild(mk(doc, 'path', {d: `M${x - 3.6} ${y + 3} L${x + 3.6} ${y + 3} L${x} ${y - 3.6} Z`, class: `fs-port fs-ctl fs-dom-${q.domain}`, 'data-pin': q.id, 'data-control': 'trigger'}));
    else g.appendChild(mk(doc, 'circle', {cx: x, cy: y, r: 2.6, class: `fs-port fs-dom-${q.domain}`, 'data-pin': q.id}));
    const lx = x + inward[0] * 11, ly = y + inward[1] * 11;
    txt(q.control === 'enable' ? 'EN' : q.control === 'trigger' ? 'TRIG' : short(q.label ?? q.id, 5), lx, ly, 8.5, q.side === 'l' ? 'start' : q.side === 'r' ? 'end' : 'middle', 500);
  }
  return {node: g, bbox: {x: 0, y: 0, w: W, h: H}, valueText: '', internalDisplayText: !!custom};
}

/** The icon of a submodel in the palette (`icon = box(...)` and the drawings with `view='icon'`): its frame and drawings, without pins or title. */
function subIcon(component, icon, doc) {
  const g = mk(doc, 'g', {'data-sym': 'submodel-icon'});
  g.appendChild(mk(doc, 'rect', {x: 1, y: 1, width: icon.W - 2, height: icon.H - 2, rx: BLOCK_RX, fill: 'none', 'class': 'fs-submodel'}));
  for (const d of icon.drawings) if (!d.when) g.appendChild(symbolDrawing(component, d, 1, 1, doc));   // the icon is one picture: a drawing of one type only is left out
  return {node: g, bbox: {x: 0, y: 0, w: icon.W, h: icon.H}, valueText: '', internalDisplayText: false};
}

/** Pinos que a análise da região não lê: na rede fasorial (regime e dinâmica RMS) o ângulo é o da própria tensão, então a carga não precisa do sinal θ. Só o desenho os esconde, e só sem fio; o modelo salvo não muda. */
const idlePins = (type, region) => (type === 'cpl_ac3' && region && region.mode !== 'emt' ? ['theta'] : []);

/** `connected(id)`: o pino tem fio? (sem a função, nenhum tem). O resultado traz em `hidePorts` os pinos que não aparecem (`idlePins`). `region`: a Região SEP de que o componente é membro (ou null). Dentro dela o corpo é o símbolo unifilar do catálogo SEP; fora, o convencional. */
export function fastsimSymbolRenderer(component, {document: doc = document, region = null, connected = null, icon = false} = {}) {
  if (component.type === 'drawing') return renderCanvasDrawing(mk(doc, 'g'), component, doc);
  if (component.type === 'note') return renderCanvasNote(mk(doc, 'g'), component, doc);
  if (component.type === 'sep_region') return renderSepRegion(mk(doc, 'g'), component, doc);
  const sub = getSubSpec(component.type);
  if (sub && icon && sub.icon) return subIcon(component, sub.icon, doc);   // `icon`: the palette's picture, when the submodel writes one
  if (sub) return subSymbol(component, sub, doc);
  const full = getSpec(component.type, component.params);
  if (!full) throw new RangeError('Unknown fastsim type: ' + component.type);
  const hidePorts = idlePins(component.type, region).filter((id) => !connected?.(id) && full.ports.some((q) => q.id === id)), spec = hidePorts.length ? {...full, ports: full.ports.filter((q) => !hidePorts.includes(q.id))} : full;
  if (spec.netLabel) return labelSymbol(component, spec, doc);
  const {W, H} = spec, p = component.params ?? {}, g = mk(doc, 'g', {'data-sym': spec.sym});
  const add = (tag, attrs) => g.appendChild(mk(doc, tag, attrs));
  if (isFastSimWidget(component.type)) {   // visualization widget of the shared Canvas: the face is redrawn in place while a run feeds it (refreshWidgetFaces)
    const turned = uprightBoxTransform(component, W, H);   // the pins follow the placement; the instrument stays readable
    const face = add('g', {'data-widget-face': component.id, ...(turned ? {transform: turned} : {}), ...(isFastSimCommand(component.type) ? {tabindex: '0', role: {cmd_slider: 'slider', cmd_numeric: 'spinbutton', cmd_switch: 'switch', cmd_button: 'button', cmd_knob: 'slider', cmd_selector: 'spinbutton', cmd_xy: 'group'}[component.type]} : isScope(component.type) ? {tabindex: '0', role: 'button'} : {})});
    drawWidgetInto(face, widgetFace(component, doc), doc); pinDots(add, spec, W);
    if (spec.ports.length > 1) for (const q of spec.ports) {   // which pin is x and which is y
      add('text', {x: 0, y: 0, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': 8, 'font-weight': 700, fill: 'currentColor', stroke: 'none', 'data-pin-name': q.id, transform: uprightTransform(component, q.offset.x ? q.offset.x - 9 : 13, q.offset.y)}).textContent = q.id;
    }
    return {node: g, bbox: {x: 0, y: 0, w: W, h: H}, valueText: ''};
  }
  const path = (d, attrs = {}) => add('path', {d: d.replace(/\{H-(\d+)\}/g, (_, n) => H - Number(n)), fill: 'none', ...attrs});
  const text = (str, x, y, size, extra = {}) => {
    const cx = x === 'mid' ? W / 2 : x, cy = y === 'mid' ? H / 2 : y;
    const transform = uprightTransform(component, cx, cy);
    addLabel(doc, g, {text: String(str), tex: extra.tex, size, transform, anchor: extra.anchor, weight: extra.weight, maxWidth: extra.maxWidth, maxHeight: extra.maxHeight});
  };
  const plain = (str, x, y, size = 9) => { add('text', {x: 0, y: 0, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': size, 'font-weight': 700, fill: 'currentColor', stroke: 'none', class: 'fs-text', transform: uprightTransform(component, x, y)}).textContent = str; };   // a word, not mathematics
  const ctx = {g, doc, p, W, H, add, path, text, plain, spec, region, id: component.id};
  // the voltmeter, the ammeter and the controlled sources are shared drawings of EEVL Spice and FastSim (editor/meter-symbols.js, controlled-source-symbols.js,
  // via fastsim.js getSpec): their box is the drawing's
  if (spec.geo) {
    appendMeterDrawing(g, component, spec.geo, doc); pinDots(add, spec, W);
    if (spec.geoValue) return {node: g, bbox: spec.geo.bbox, valueText: component.params?.symbolStyle === 'name' ? '' : valueText(component)};   // controlled source: id and gain (with the written signal the gain goes before it)
    return {node: g, bbox: spec.geo.bbox, valueText: '', ...(spec.geo.texts.some((t) => t.role === 'name') ? {hideLabel: true} : {})};   // a named meter shows its signal name, not its id
  }
  const uni = region ? contextualSymbol(component.type, region) : null;
  if (uni?.context === 'unifilar' && spec.ports.every((q) => q.kind !== 'bundle')) {
    appendUnifilar(g, doc, {key: uni.key, W, H, ports: spec.ports, label: component.type === 'induction_motor' ? 'M' : 'SM'});
    if (uni.key === 'transformer' && variableTap(p, region, component.id)) { const {center: {x, y}, r} = unifilarGeometry({W, H, ports: spec.ports}); arrowAcross(path, x - 0.8 * r, y + 1.9 * r, x + 0.8 * r, y - 1.9 * r); }
    if (uni.key === 'load' && p.loadModel === 'zip') { const {center: {x, y}, r} = unifilarGeometry({W, H, ports: spec.ports}); plain('ZIP', x, y + 1.3 * r + 6); }
    pinDots(add, spec, W);
    return {node: g, bbox: {x: 0, y: 0, w: W, h: H}, valueText: valueText(component), hidePorts};
  }
  const run = component.type === 'line' && p.lineModel === 'impedance' && p.view === 'uni';   // só um traço: o valor fica junto dele (embaixo; ao lado, na vertical) e também serve para clicar e arrastar
  const drawn = (spec.sym === 'mux' || spec.sym === 'demux') && spec.ports.some((q) => q.kind === 'bundle') ? bundleDraw : DRAW[spec.sym];
  if (drawn) drawn(ctx);
  else blockBody(ctx, spec, component);
  pinDots(add, spec, W);
  measureArrow(add, spec, p);
  return {node: g, bbox: {x: 0, y: 0, w: W, h: H}, valueText: valueText(component), hidePorts, ...(run ? {labelSides: ['bottom', 'top'], labelHit: true} : {}), ...(isInheritTs(component.params?.Ts) ? {hideParams: ['Ts']} : {}), internalDisplayText: ['gain', 'tf', 'ss', 'nlss', 'constant', 'mathfn', 'script', 'simple_c', 'expression'].includes(component.type) && !!component.display?.text};
}
/** Symbol of a visualization widget with the run state the page last gave it (widgetRunState), in the language of the page. */
const widgetFace = (component, doc) => widgetSymbol(contractTypeOf(component.type), widgetParamsOf(component, widgetRunState.paramsOf(component.id)), {...(isFastSimCommand(component.type) ? {enabled: false} : {}), ...(widgetRunState.get(component.id) ?? {})}, doc.documentElement?.lang || 'en');
/**
 * Redraw, in place, the face of the visualization widgets that are on the Canvas (`root`): called after a run changed the run state of some of them.
 * `components` are the components of the document (to read each one's parameters); `ids` limits the redraw to those ids (default: every widget).
 */
export function refreshWidgetFaces(root, components, ids = null, doc = root.ownerDocument) {
  const byId = new Map(components.filter((c) => isFastSimWidget(c.type)).map((c) => [c.id, c]));
  for (const face of root.querySelectorAll('[data-widget-face]')) {
    const id = face.getAttribute('data-widget-face'), c = byId.get(id);
    if (c && (!ids || ids.includes(id))) drawWidgetInto(face, widgetFace(c, doc), doc);
  }
}
/**
 * Reference direction of a measured current (`measure` = i or vi): a small arrow beside the body, along the line from the first terminal to the second,
 * the direction of the inline 0 V ammeter (a positive current enters by the first terminal). It turns with the component. Pure geometry: `measureArrowGeometry`.
 */
export function measureArrowGeometry(ports) {
  const [a, b] = ports ?? [];
  if (!a || !b) return null;
  const vx = b.offset.x - a.offset.x, vy = b.offset.y - a.offset.y, len = Math.hypot(vx, vy);
  if (!(len > 24)) return null;
  const ux = vx / len, uy = vy / len, nx = uy, ny = -ux;   // normal: to the upper side for a component drawn left to right
  const k = 0.5 * len, off = 11;
  const tx = a.offset.x + ux * (k + 6) + nx * off, ty = a.offset.y + uy * (k + 6) + ny * off;   // tip
  return {tip: {x: tx, y: ty}, tail: {x: tx - ux * 14, y: ty - uy * 14}, dir: {x: ux, y: uy}};
}
function measureArrow(add, spec, params) {
  if (!/i/.test(String(params?.measure ?? '')) || spec.ports.length !== 2 || spec.ports.some((q) => q.domain !== 'electrical')) return;
  const g = measureArrowGeometry(spec.ports);
  if (!g) return;
  add('path', {d: `M${g.tail.x} ${g.tail.y}L${g.tip.x} ${g.tip.y}${openArrow(g.tip.x, g.tip.y, g.dir.x, g.dir.y)}`, class: 'fs-arrow fs-measure-arrow', fill: 'none'});
}
/** Blocks that draw their own input arrowheads on the body (sum / product / divide). */
const OWN_ARROWS = new Set(['gain', 'sum', 'product', 'divide', 'compare', 'latch']);
/** Distance (px) from a signal input pin to the body edge where its arrowhead tip goes, when it is not the usual 10: bar of join / split, switch blade, and so on. */
const ARROW_TIP = {mux: 35, demux: 35, sampler: 22, torque_source: 6, fault: 7, heat_source: 6, switch: 12, switch_nc: 10, switch_spdt: 16, igbt: 12, mosfet: 12};
/** Pins: coloured dot by domain, open arrow on signal inputs pointing into the symbol (none on NOT and logic gates). */
function pinDots(add, spec, W) {
  for (const q of spec.ports) {
    if (q.hidden) continue;   // a hidden pin (a busbar's) has no dot
    const {x, y} = q.offset;
    add('circle', {cx: x, cy: y, r: 2.6, class: `fs-port fs-dom-${q.kind === 'bundle' ? 'any' : q.domain}`, 'data-pin': q.id});
    if (q.kind === 'signal-in' && hasInputArrows(spec.sym) && !OWN_ARROWS.has(spec.sym)) {   // open head, inputs only (arrow-symbols.js, shared with EEVL Spice)
      const d = x <= 0 ? [1, 0] : x >= W ? [-1, 0] : y <= 0 ? [0, 1] : [0, -1];
      const tip = d[0] !== 0 ? (spec.sym === 'mux' || spec.sym === 'demux' ? W / 2 - 5 : ARROW_TIP[spec.sym] ?? 10) : ARROW_TIP[spec.sym] ?? 10;   // tip ON the body edge (a bar, a rectangle at 10, ...), never short of it
      add('path', {d: openArrow(x + d[0] * tip, y + d[1] * tip, d[0], d[1]), class: 'fs-arrow', fill: 'none'});
    }
  }
}

/**
 * Draws an EEVL Spice block symbol (block-symbols.js: elements around its own origin) in the FastSim box, moved by (dx, dy), so both simulators show the same figure.
 * `extra` = path data of the leads that join the FastSim pins to the Spice drawing (its pins are narrower); `glyph` replaces the text of the drawing.
 */
function spiceBlock({g, doc, text, add}, {elements}, dx, dy, extra = '', glyph = null) {
  const grp = mk(doc, 'g', {transform: `translate(${dx} ${dy})`});
  for (const e of elements) {
    if (e.tag === 'text') continue;
    const d = e.attrs?.d, closed = e.tag === 'path' && typeof d === 'string' && d.endsWith('Z') && !e.arrow;
    const box = closed && /^M(-?[\d.]+) (-?[\d.]+)H(-?[\d.]+)V(-?[\d.]+)Z$/.exec(d.replace(/H-?[\d.]+Z$/, 'Z'));
    if (box) { const [x0, y0, x1, y1] = box.slice(1).map(Number); grp.appendChild(mk(doc, 'rect', {x: Math.min(x0, x1), y: Math.min(y0, y1), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0), rx: BLOCK_RX, fill: 'none'})); continue; }   // square gain, Σ box: rounded like the other blocks
    grp.appendChild(mk(doc, e.tag, {...e.attrs, ...(e.arrow ? {class: 'fs-arrow'} : {})}));
  }
  g.appendChild(grp);
  if (extra) add('path', {d: extra, fill: 'none'});
  for (const e of elements) {
    if (e.tag !== 'text') continue;
    if (glyph && e.italic && glyph.render) glyph.render(e.x + dx, e.y + dy);
    else if (glyph && e.italic) text(glyph.text ?? e.text, e.x + dx, e.y + dy, glyph.size, {tex: glyph.tex}); else text(e.text, e.x + dx, e.y + dy, e.size, {tex: e.tex ?? (e.text === '−' ? '-' : e.text === '+' ? '+' : undefined)});
  }
}

/** Simulink-like block: gain triangle, sum/product circle, or a rectangle with its drawing/text; leads join the pins to the body. */
function blockBody(ctx, spec, component) {
  const {add, path, text, W, H} = ctx, ins = spec.ports.filter((q) => q.kind === 'signal-in'), outs = spec.ports.filter((q) => q.kind === 'signal-out');
  const sym = spec.sym;
  if (sym === 'port') {
    const right = spec.ports[0].offset.x > 0;
    path(right ? 'M50 20H60M18 10H50V30H18L8 20Z' : 'M0 20H10M10 10H42L52 20L42 30H10Z');
    text(short(ctx.p.name, 6), right ? 31 : 26, 20, 11, {tex: nameTex(short(ctx.p.name, 6))});
    return;
  }
  if (sym === 'gain') {
    // the EEVL Spice symbol (block-symbols.js blockSymbol), body 10..50 x -20..20 moved to the 80 x 40 box; the gain value replaces the K glyph
    const k = short(ctx.p.K, 6), tex = exprTex(short(ctx.p.K, 10));
    const custom = String(component.display?.text ?? '').trim();
    const area = gainDisplayArea(ctx.p);
    if (ctx.p.symbolStyle === 'square' && (W !== 60 || H !== 40)) {
      path(`M0 ${H / 2}H10M${W - 10} ${H / 2}H${W}`);
      add('rect', {x: 10, y: 0, width: W - 20, height: H, rx: BLOCK_RX, fill: 'none'});
      if (custom) displayLines(ctx.doc, ctx.g, component, custom, area.x, area.y, area.width, area.height, GAIN_MAX_LABEL_WIDTH);
      else text(k, W / 2, H / 2, k.length > 3 ? 10 : 13, {tex});
      return;
    }
    const label = custom ? {render: () => displayLines(ctx.doc, ctx.g, component, custom, area.x, area.y, area.width, area.height,
      ctx.p.symbolStyle === 'square' ? GAIN_MAX_LABEL_WIDTH : area.width)}
      : {tex, size: k.length > 3 ? 10 : 13};
    spiceBlock(ctx, blockSymbol('gain', {inputs: 1, style: ctx.p.symbolStyle, glyph: k}), 0, 20, '', label);   // 60 x 40 frame: leads of one grid step
    return;
  }
  if (sym === 'logic') {
    // the EEVL Spice gates (IEEE) as they are: 60 px wide, leads of one grid step (10 px); no arrowheads
    spiceBlock(ctx, blockSymbol(String(ctx.p.op ?? 'and'), {inputs: ins.length}), 0, H / 2);
    return;
  }
  if (sym === 'not') {   // half-size NOT (triangle 16 x 20 and the inversion bubble), leads of 10 px
    path('M0 10H10M10 0L26 10L10 20ZM30.5 10H40'); add('circle', {cx: 28, cy: 10, r: 2.5, fill: 'none'});
    return;
  }
  if (sym === 'latch') {
    // the EEVL Spice SR latch (rectangle with S, R, Q and Q̄), same pin rows
    const ck = {label: 'CK', clock: true, bubble: ctx.p.edge === 'falling'};
    const left = {latch: [{label: 'S'}, {label: 'R'}], srff: [{label: 'S'}, {label: 'R'}, ck], dff: [{label: 'D'}, ck], jkff: [{label: 'J'}, {label: 'K'}, ck]}[ctx.p.mode] ?? [{label: 'S'}, {label: 'R'}];
    const {elements} = sequentialSymbol({left, right: [{label: 'Q'}, {label: Q_BAR}]});
    spiceBlock(ctx, {elements: elements.map((e) => (e.text === Q_BAR ? {...e, tex: '\\bar{Q}'} : e))}, 0, H / 2);
    return;
  }
  if (sym === 'compare') {
    // the EEVL Spice comparator (triangle), 60 px wide, leads of one grid step, no arrowheads. + marks the larger input: a for > and >=, b for < and <=.
    const less = String(ctx.p.op).startsWith('<');
    const elements = blockSymbol('comparator', {inputs: 2}).elements.filter((e) => !e.arrow);
    const swap = (t) => (t === '+' ? '−' : t === '−' ? '+' : t);
    spiceBlock(ctx, {elements: less ? elements.map((e) => (e.tag === 'text' ? {...e, text: swap(e.text)} : e)) : elements}, 0, 30);   // the output pin is on the apex row (y = 30, centred between a and b), straight lead of one grid step
    return;
  }
  if (sym === 'sum' && sumLayout(ctx.p) !== 'box') {
    // circle layouts (60 x 60): circle of diameter 30 (r = 15) centred on (30, 30), inputs from the left (0, 30), from below (30, 60) and from above (30, 0), leads of 15 px,
    // signs beside the arrowheads; circle-sigma (FastSim only, one vector input) is the same circle with the Σ inside and writes the sign only when it is −
    const lay = sumLayout(ctx.p), sigma = lay === 'circle-sigma', signs = String(ctx.p.signs ?? '+');
    const sides = sigma || lay === 'circle' ? ['l', 'b'] : lay === 'circle-tb' ? ['t', 'b'] : ['l', 'b', 't'];
    add('circle', {cx: 30, cy: 30, r: 15, fill: 'none'});
    path('M45 30H60');
    const put = {l: ['M0 30H15', openArrow(15, 30), [9, 21]], b: ['M30 60V45', openArrow(30, 45, 0, -1), [38, 53]], t: ['M30 0V15', openArrow(30, 15, 0, 1), [38, 7]]};
    for (const [i, side] of sides.slice(0, sigma ? 1 : signs.length).entries()) {
      const [lead, head, [sx, sy]] = put[side], minus = signs[i] === '-';
      path(lead); add('path', {d: head, class: 'fs-arrow', fill: 'none'});
      if (!sigma || minus) text(minus ? '−' : '+', sx, sy, 11, {tex: minus ? '-' : '+'});
    }
    if (sigma) text('Σ', W / 2, H / 2, 14, {tex: '\\Sigma'});
    return;
  }
  if (sym === 'sum') {   // box layout (4 or more inputs): the EEVL Spice box with Σ and a sign beside each input, leads of one grid step
    spiceBlock(ctx, blockSymbol('sum', {inputs: ins.length, signs: String(ctx.p.signs ?? ''), style: 'box'}), 0, H / 2);
    return;
  }
  if (sym === 'sigswitch' && sigswitchLayout(ctx.p) !== 'box') {
    // small switch: one contact per data input, 12 px inside the edge the pin is on; the blade pivots on the output (W - 12, H / 2) and rests on the first input's contact;
    // the command pin gets only a lead. Index mode writes the command value that picks each input beside its contact.
    const ctrlPin = ins.find((q) => q.id === 'ctrl'), data = ins.filter((q) => q.id !== 'ctrl'), py = outs[0].offset.y, index = ctx.p.criterion === 'index';
    const base = ctx.p.base === '1' || ctx.p.base === 1 ? 1 : 0;
    const inward = ({x, y}) => (x <= 0 ? [12, y] : y >= H ? [x, H - 12] : [x, 12]);
    path(`M${W - 12} ${py}H${W}`);
    for (const [k, q] of data.entries()) {
      const [cx, cy] = inward(q.offset);
      path(`M${q.offset.x} ${q.offset.y}L${cx} ${cy}`);
      add('circle', {cx, cy, r: 2, class: 'fs-fill'});
      const name = index ? String(base + k) : (q.id === 'u1' ? '1' : '0');   // index: the command value that picks the input; threshold: 1 = condition true (u1), 0 = false (u3)
      text(name, 6, cy - 7, 9);
    }
    add('circle', {cx: W - 12, cy: py, r: 2, class: 'fs-fill'});
    const [bx0, by0] = inward(data[0].offset);
    path(`M${W - 12} ${py}L${bx0} ${by0 + (bx0 === 12 ? 1.5 : 0)}`);
    const [kx, ky] = inward(ctrlPin.offset);
    path(`M${ctrlPin.offset.x} ${ctrlPin.offset.y}L${kx} ${ky}`);
    // the command acts on the blade: a dotted line goes from the end of the command lead to the middle of the blade and 3 px past it, crossing it
    const mx = (W - 12 + bx0) / 2, my = (py + by0 + (bx0 === 12 ? 1.5 : 0)) / 2, len = Math.hypot(mx - kx, my - ky) || 1;
    path(`M${kx} ${ky}L${mx + 3 * (mx - kx) / len} ${my + 3 * (my - ky) / len}`, {'stroke-dasharray': '2 2', 'stroke-width': 1});
    // the command pin is named: beside its lead (bottom or top pin) or below it (left pin, where the lead is only 12 px long)
    if (ctrlPin.offset.x <= 0) text('ctrl', 2, ctrlPin.offset.y + 6, 8, {anchor: 'start', tex: rm('ctrl')});
    else text('ctrl', ctrlPin.offset.x + 4, ctrlPin.offset.y >= H ? H - 6 : 6, 8, {anchor: 'start', tex: rm('ctrl')});
    return;
  }
  if (sym === 'product' || sym === 'divide') {
    // rounded square (body 10..50 x 10..50 of a 60 x 60 frame) or rounded rectangle (rect: 4 grid steps wide, same 10..50 body of a 60 wide frame, 5 px above the first row and below the last); leads of one grid step.
    // product: inputs left + below (+ above) or all on the left (rectangle); divide: N left, D below, or both on the left.
    const lay = sym === 'product' ? productLayout(ctx.p) : divideLayout(ctx.p), rect = lay === 'rect';
    const x0 = 10, x1 = W - 10, y0 = rect ? 5 : 10, y1 = rect ? H - 5 : H - 10;   // rectangle: 5 px above the first and below the last row, like the other boxes
    add('rect', {x: x0, y: y0, width: x1 - x0, height: y1 - y0, rx: BLOCK_RX, fill: 'none'});
    for (const [i, q] of ins.entries()) {
      const {x, y} = q.offset, dx = x <= 0 ? 1 : x >= W ? -1 : 0, dy = dx ? 0 : y <= 0 ? 1 : -1;   // direction the signal travels into the body
      const tip = [x + dx * 10, y + dy * 10];
      path(`M${x} ${y}L${tip[0]} ${tip[1]}`); add('path', {d: openArrow(tip[0], tip[1], dx, dy), class: 'fs-arrow', fill: 'none'});
      if (sym === 'divide') text(i === 0 ? 'N' : 'D', x + dx * 18 + (dy ? 8 : 0), y + dy * 18 + (dx ? -8 : 0), 9, {tex: i === 0 ? 'N' : 'D'});   // numerator and denominator pins are labelled on the drawing
    }
    const out = outs[0].offset;
    path(`M${x1} ${out.y}H${out.x}`);
    text(sym === 'product' ? '×' : '÷', (x0 + x1) / 2, (y0 + y1) / 2, 16, {tex: sym === 'product' ? '\\times' : '\\div'});
    return;
  }
  const bx = sym === 'mux' || sym === 'demux' ? [W / 2 - 5, W / 2 + 5] : [10, W - 10];
  // Command pins are vertical leads to the body. The external-limit integrator also has a top command pin.
  const top = sym === 'integrator' && ctx.p.layout === 'ext-limits' ? 10 : 5;
  const cmd = (sym === 'integrator' || sym === 'filter') ? ins.filter((q) => q.id !== 'u') : sym === 'pid' ? ins.filter((q) => q.id === 'aw' || q.id === 'h') : sym === 'sigswitch' ? ins.filter((q) => q.offset.y >= H) : [], side = (sym === 'integrator' || sym === 'filter') ? ins.filter((q) => q.id === 'u') : sym === 'pid' ? ins.filter((q) => q.id !== 'aw' && q.id !== 'h') : sym === 'sigswitch' ? ins.filter((q) => q.offset.y < H) : ins, bottom = cmd.length ? H - 10 : H - 5;
  const leads = [...side.map((q) => `M0 ${q.offset.y}H${bx[0]}`), ...cmd.map((q) => `M${q.offset.x} ${q.offset.y}V${q.offset.y <= 0 ? top : bottom}`), ...outs.map((q) => `M${bx[1]} ${q.offset.y}H${W}`)].join('');
  if (leads) path(leads);
  add('rect', {x: bx[0], y: top, width: bx[1] - bx[0], height: bottom - top, rx: sym.includes('mux') ? 2 : BLOCK_RX, fill: 'none', 'class': sym.includes('mux') ? 'fs-bar' : ''});
  const inner = BLOCK[sym];
  const customTypes = new Set(['tf', 'ss', 'nlss', 'constant', 'mathfn', 'script', 'simple_c', 'c_function', 'blackbox', 'sim_dsp', 'expression']);
  const custom = customTypes.has(component.type) ? String(component.display?.text ?? '').trim() : '';
  if (custom) {
    if (['script', 'simple_c', 'c_function', 'blackbox', 'sim_dsp', 'expression'].includes(component.type)) {
      const info = component.type === 'script' ? scriptPinInfo(component) : null;
      const labels = info ? scriptPinLabels(ctx.p, info.functions, info.widths) : {ins: [], outs: []};
      for (const q of spec.ports) {
        const input = q.id.startsWith('u');
        const named = [...labels.ins, ...labels.outs].find(l => l.id === q.id);
        const n = q.id.slice(1);
        const fallback = component.type === 'simple_c' ? (simpleCPortLabels(ctx.p)[input ? 'ins' : 'outs'][Number(n) - 1] ?? (input ? 'x' : 'y') + n) : (component.type === 'c_function' || component.type === 'blackbox' || component.type === 'sim_dsp') ? (cFunctionPinLabels(ctx.p)[input ? 'ins' : 'outs'][Number(n) - 1] ?? (input ? 'x' : 'y') + n) : (input ? (component.type === 'script' ? 'u' : 'x') : 'y') + n;
        const nm = short(named?.name || (component.type === 'sim_dsp' ? dspPinName(ctx.p, q.id, cFunctionPinLabels(ctx.p)) : null) || fallback, 7);
        text(nm, input ? 14 : W - 14, q.offset.y, 9, {
          anchor: input ? 'start' : 'end',
          tex: named?.vector ? '\\mathbf{' + nm.replace(/[^A-Za-z0-9]/g, '') + '}' : nameTex(nm),
          weight: named?.vector ? 800 : 400
        });
      }
    }
    const hasPins = ['script', 'simple_c', 'c_function', 'blackbox', 'sim_dsp', 'expression'].includes(component.type);
    if (['tf', 'ss'].includes(component.type)) {
      displayLines(ctx.doc, ctx.g, component, custom, W / 2, H / 2, W - 32, H - 20, 368);
    } else text(custom, (bx[0] + bx[1]) / 2, H / 2, 10, {tex: displayTex(custom), maxWidth: hasPins ? W - 112 : W - 32, maxHeight: H - 20});
  } else if (typeof inner === 'function') inner({...ctx, component, text: (s, x, y, size, extra) => text(s, x === 'mid' ? (bx[0] + bx[1]) / 2 : x, y, size, extra)});
  else if (sym.includes('mux')) { /* bar only */ }
  void component;
}

/** Net label flag (net_label / goto / from, 70 x 20): lead from the pin to a flat-sided pentagon pointing away from the wire; the name is the text, the id is never drawn. */
function labelSymbol(component, spec, doc) {
  const g = mk(doc, 'g', {'data-sym': spec.sym}), {W, H} = spec, right = spec.ports[0].offset.x > 0, c = 6, lead = 10;
  const d = right ? `M${W} 10H${W - lead}M${W - lead} 0H${c}L0 ${c}V${H - c}L${c} ${H}H${W - lead}Z` : `M0 10H${lead}M${lead} 0H${W - c}L${W} ${c}V${H - c}L${W - c} ${H}H${lead}Z`;
  g.appendChild(mk(doc, 'path', {d, fill: 'none'}));
  const q = spec.ports[0], dom = q.domain;
  g.appendChild(mk(doc, 'circle', {cx: q.offset.x, cy: q.offset.y, r: 2.6, class: `fs-port fs-dom-${dom}`, 'data-pin': q.id}));
  const cx = right ? (W - lead + c) / 2 : (lead + W - c) / 2, nm = short(component.params?.name, 9);
  addLabel(doc, g, {text: nm, tex: nameTex(nm), size: 10.5, transform: uprightTransform(component, cx, H / 2)});
  return {node: g, bbox: {x: 0, y: 0, w: W, h: H}, valueText: '', hideLabel: true};
}
