import {gainBoxSize, gainDisplayArea, fitGainDisplay, GAIN_MAX_LABEL_WIDTH} from './fastsim-display-areas.js?v=1.1.183';
// Domain package "fastsim" of the generic visual editor: components of the fast switched-systems simulator (docs/FAST-SIM.md, section 4).
// Pure data, no DOM. Numeric parameters are TEXT (type 'string'): the editor's 'number' type rejects strings, and FAST-SIM.md allows every
// parameter to be a number or an expression of the EEVL Scripts language evaluated after `init` ('Vdc/2', '[1 2; 3 4]', '1e-3').
// Port kinds: electrical/mechanical/thermal ports are kind 'electrical' with domain 'electrical'|'mechanical'|'thermal' (so the editor only
// joins ports of the same physical domain); signals are 'signal-in'/'signal-out' with domain 'signal'.
//
// Variable port counts come from parameters (descriptor `ports` as a function of the params, docs/VISUAL-EDITOR.md): sum (`signs`: one input per
// sign), product and mux/demux (`n`), script (`nin`, `nout`). The old editor types of each count (sum3, sum4, mux3..6, demux3..6, script1/3/4/6)
// survive only as package aliases (FASTSIM_ALIASES) that fromJSON migrates to the base type with the matching params, so old files still open.
// The submodel connection is ONE editor type, `port`, whose parameter `portKind` (e|m|th|in|out) decides its pin; the old port_e, port_m, ... are package aliases too.
import {anySet, bundleDomain, parseBundleDomain} from '../conductors.js?v=1.1.183';
import {neutralCarry, portConductors, returnPin, dcLinePins, DC_LINE_SETS} from '../port-profile.js?v=1.1.183';
import {PHASE_SETS, bankConnection, loadWye, phaseSet, presentPins, switchPoles, windingPhases} from '../phase-sets.js?v=1.1.183';
import {lineGroundPin, lineHasShunt, lineNeutral} from '../line-parameters.js?v=1.1.183';
import {evalConstant} from '../../fastsim/sample-rate.js';
import {plateModelParams} from '../transformer-nameplate.js?v=1.1.183';
import {cplAc1Inputs, cplAc3Inputs} from '../../fastsim/cpl-ac.js';
import {dynamicLabelLayout, fitDynamicLabel} from './fastsim-dynamic-label-size.js?v=1.1.183';
import {formatSig} from '../../util.js?v=1.1.183';
import {circleStyleFor} from '../block-symbols.js?v=1.1.183';
import {transformerLayout, transformerPortIds} from '../transformer-symbol.js?v=1.1.183';
import {canvasDrawingDescriptor, canvasNoteDescriptor} from '../drawing.js?v=1.1.183';
import {sepRegionDescriptor} from '../region-component.js?v=1.1.183';
import {SEP_REGION_TYPE} from '../regions.js?v=1.1.183';
import {PU_FIELD_PARAMS} from '../region-conversions.js?v=1.1.183';
import {parsePuField, regionOfMember} from '../region-pu-fields.js?v=1.1.183';
import {regionMessage} from '../region-messages.js?v=1.1.183';
import {CONTROLLED_STYLES, SWITCH_STYLES, timedSwitch, CONTROLLED_PARAM_STYLES, controlledSourceSymbol, validateControlledParams, controlledStyle} from '../controlled-source-symbols.js?v=1.1.183';
import {FASTSIM_WIDGET_TYPES, fastSimWidgetSpec, checkFastSimWidget} from './fastsim-widgets.js?v=1.1.183';
import {VOLTMETER_STYLES, VOLTMETER_PARAM_STYLES, SIGN_HEIGHT, SIGN_GAP, voltmeterSymbol, voltmeterTraits, validateVoltmeterParams, AMMETER_STYLES, AMMETER_PARAM_STYLES, ammeterSymbol, ammeterTraits, validateAmmeterParams} from '../meter-symbols.js?v=1.1.183';
import {rateReadout} from '../../fastsim/sample-rate.js';
import {POWER_METER_OUTPUTS, powerMeterOutputs, powerMeterInput, powerMeterShownByDefault, powerSplitOutputs, powerSplitShownByDefault, POWER_SPLIT_ALL_OUTPUTS, harmonicMeterOutputs, harmonicMeterInput, harmonicMeterF1Pin, harmonicMeterShownByDefault, HARMONIC_METER_OUTPUTS, HARMONIC_METER_HMAX_LIST, RMS_MEAN_CHOICES, rmsMeanOutputs, rmsMeanPortCarry, pllOutputs, pllInputPin, pllShownByDefault, PLL_OUTPUTS, showParam} from '../../fastsim/measure-pins.js';
import {TF_FORMS, TF_FIELD_DEFAULTS, convertTfLayout} from '../../fastsim/tf-layouts.js';
import {labelBoxParams} from './fastsim-label-size.js?v=1.1.183';
export const FASTSIM_DOMAIN_ID = 'fastsim';
export const SIGNAL_DOMAIN = 'signal';
export const DOMAINS = Object.freeze({e: 'electrical', m: 'mechanical', th: 'thermal', in: SIGNAL_DOMAIN, out: SIGNAL_DOMAIN, any: 'any'});

const KIND = {e: 'electrical', m: 'electrical', th: 'electrical', in: 'signal-in', out: 'signal-out', any: 'any'};
const port = (k, id, x, y, label, relay) => ({id, kind: KIND[k], domain: DOMAINS[k], offset: {x, y}, ...(label ? {label} : {}), ...(relay ? {relay: true} : {})});
/** Port list helper for signal blocks: inputs on the left (x=0), outputs on the right (x=W); centred when there is one on that side of a taller block. */
function blockPorts(ins, outs, W, centre) {
  const H = Math.max(40, 20 * Math.max(ins.length, outs.length) + 20);
  const y = (i, n) => (centre && n === 1 && H > 40 ? H / 2 : 20 + 20 * i);
  return {W, H, ports: [...ins.map((id, i) => port('in', id, 0, y(i, ins.length))), ...outs.map((id, i) => port('out', id, W, y(i, outs.length)))]};
}
const num = (def, unit) => ({type: 'string', default: def, ...(unit ? {unit} : {})});
const sineStartParams = () => ({startTime: num('0', 's'), beforeStart: {type: 'enum', options: ['initial', 'offset'], default: 'initial'}});
/** Sampling offset of a sampled block (first sample at t = offset, then every Ts; docs/FAST-SIM.md, "Tempo discreto e múltiplas taxas"). */
// Instant of the first sample (s). Only the zero-order hold and the sampler show it: they set when the sampling happens. The other sampled
// blocks keep the parameter, hidden, so saved models simulate the same.
const SAMPLE_OFFSET = {...num('0', 's'), since: true};
const OFFSET = {...SAMPLE_OFFSET, hidden: true};
const txt = (def) => ({type: 'string', default: def});
const OPS = ['>', '<', '>=', '<='];

/** SPECS[type] = {prefix, cat, sym, W, H, ports, params, val:[param, unit]} (W,H = body box of the symbol, used by fastsim-view.js). */
const SPECS = {};
/** Measurement option (like the SPICE editor's V/I probes in the properties): pure physical-domain components (no signal pins) can record their own
 *  voltage across (`v`), current through (`i`, an inline 0 V ammeter, first to second terminal) or both (`vi`); mechanical: speed (`w`); thermal: temperature (`T`) of the first terminal. */
/** Inductors add `l` (and `il`): the internal current of the inductive branch `iL` (signal `<id>.iL`), apart from `i`, the terminal current (`I_<id>`), which differs when `rpar` > 0. */
const INDUCTOR_MEASURES = ['', 'v', 'i', 'vi', 'l', 'il'];
const MEASURE = {electrical: [['', 'v', 'i', 'vi'], 2], mechanical: [['', 'w'], 1], thermal: [['', 'T'], 1]};
function def(type, o) {
  const box = o.W ? {W: o.W, H: o.H} : {W: 60, H: 40};
  const ports = o.ports ?? [], dom = ports[0]?.domain, m = MEASURE[dom];
  const measurable = m && !['mux', 'demux'].includes(type) && (dom === 'electrical' ? ports.length === m[1] : ports.length >= 1) && ports.every((q) => q.domain === dom) && !['ground', 'thermal_ground', 'mech_ground', 'voltmeter', 'ammeter'].includes(type);   // a meter measures by itself
  const params = measurable ? {...(o.params ?? {}), measure: {type: 'enum', options: o.measureOptions ?? m[0], default: '', since: true}} : (o.params ?? {});
  SPECS[type] = {sym: type, ...box, ...o, params};
}
/** Parasitic resistances (`rser`, `rpar`) must be finite and ≥ 0 (docs/validation/fastsim-componentes.md). Only a literal number is judged here; an expression
 *  or a variable is evaluated by the model, whose compiler refuses the same values. Returns the descriptor `check` (inspector, before anything is applied). */
const passiveCheck = (...keys) => (params) => {
  for (const k of keys) {
    const s = typeof params[k] === 'string' ? params[k].trim() : params[k];
    if (s === undefined || s === '') continue;
    const v = typeof s === 'number' ? s : (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$|^[+-]?(Infinity|NaN)$/.test(s) ? Number(s) : null);
    if (v !== null && !(Number.isFinite(v) && v >= 0)) return {param: k, key: 'inspector.err.passiveResistance', args: {name: k, value: String(s)}, message: `${k} must be finite and ≥ 0 (value: ${s}).`};
  }
  return null;
};
/** Transformer `rpar` is read only at level equivalent: an inactive field is not judged (as for the other level-dependent fields). */
const equivalentPassiveCheck = (params) => ((params.level ?? 'equivalent') === 'equivalent' ? passiveCheck('rpar')(params) : null);
/** Structural integer parameter (a port count): added after documents existed (`since`), so older files take the default. */
const count = (def, min, max) => ({type: 'integer', default: def, min, max, since: true});
/** Whole number kept as text, so it may still be a script expression or variable (e.g. p = np): the inspector gives it − / +, the engine checks the integer. */
const intTxt = (def, min, max) => ({type: 'string', default: def, integer: true, ...(min !== undefined ? {min} : {}), ...(max !== undefined ? {max} : {})});
/** Signal block whose pins depend on its parameters: layout(params) -> {ins:[ids], outs:[ids]}; the symbol box follows (grows with the pin count). */
function dynBlock(type, layout, o = {}) {
  const lay = (p) => { const {ins, outs} = layout(p); return blockPorts(ins, outs, o.W ?? 80, o.centre); };
  const named = ['expression', 'script', 'simple_c', 'c_function', 'blackbox', 'sim_dsp'].includes(type);
  const sizedLayout = named ? (p) => dynamicLabelLayout(p, lay) : lay;
  const params = named ? {...o.params, cols: count(5, 5, 20), rows: count(2, 2, 24)} : o.params;
  const first = sizedLayout(Object.fromEntries(Object.entries(params ?? {}).map(([k, s]) => [k, s.default])));
  def(type, {...o, params, ...(named ? {fitDisplay: fitDynamicLabel} : {}), layout: sizedLayout, W: first.W, H: first.H, ports: first.ports});
}
/**
 * Blocks whose box the person can enlarge (long coefficients or matrices that do not fit): `cols` x `rows` cells of 20 px, the default (4 x 2) being the usual 80 x 40.
 * The pins stay in the middle of their sides (on the 10 px grid, as `rows` >= 2 makes H a multiple of 40/2). Added after documents existed (`since`): older files take the default.
 */
const BOX_COLS = {min: 4, max: 20}, BOX_ROWS = {min: 2, max: 12};
const boxCells = (p, k, d, {min, max}) => { const n = Number(p[k] ?? d); return Number.isInteger(n) && n >= min && n <= max ? n : d; };
export const boxSize = (p) => ({W: 20 * boxCells(p, 'cols', 4, BOX_COLS), H: 20 * boxCells(p, 'rows', 2, BOX_ROWS)});
function resizableBlock(type, ins, outs, o = {}) {
  const defaults = type === 'ss' || type === 'dss' ? {cols: 8, rows: 3} : {cols: 4, rows: 2};
  const lay = (p) => { const {W, H} = boxSize({...defaults, ...p}); return {W, H, ports: [...ins.map((id) => port('in', id, 0, H / 2)), ...outs.map((id) => port('out', id, W, H / 2))]}; };
  const first = lay(defaults);
  def(type, {...o, ...(['tf', 'ss'].includes(type) ? {fitDisplay: (params, text, metrics) => labelBoxParams(type, params, text, metrics)} : {}), layout: lay, W: first.W, H: first.H, ports: first.ports,
    params: {...(o.params ?? {}), cols: count(defaults.cols, BOX_COLS.min, BOX_COLS.max), rows: count(defaults.rows, BOX_ROWS.min, BOX_ROWS.max)}});
}
const seqIds = (pre, n) => Array.from({length: n}, (_, i) => pre + (i + 1));
const MAXN = 16;
/** Number of inputs of a sum: one per sign in `signs` ('+-+'); throws on text that is not 1..16 signs + / - (setParam / validateState report it). */
const signsCount = (p) => { const t = p.signs; if (typeof t !== 'string' || !/^[+-]+$/.test(t) || t.length > MAXN) throw new Error(`signs: 1–${MAXN} signs, each + or −`); return t.length; };
/** Structural count of a mux / demux / script param (number or numeric text, as netlists may carry it); throws outside 1..16. */
const countOf = (p, k) => { const n = Number(p[k]); if (!Number.isInteger(n) || n < 1 || n > MAXN) throw new Error(`${k}: inteiro 1–${MAXN}`); return n; };
const E2 = (n1 = 'p', n2 = 'n', k = 'e') => [port(k, n1, 0, 20), port(k, n2, 60, 20)];

/** Families: one item in the palette; the other kinds (category `variant`, not listed) are chosen in the properties. Same designator prefix, so the
 *  inspector converts between them keeping the wires (port by index). */
const family = (param, entries) => ({param, options: entries.map(([value, type, labelKey]) => ({value, type, ...(labelKey ? {labelKey} : {})}))});
const AC_V = family('phases', [['1', 'vsine', 'variant.ac1'], ['2', 'vsine2p', 'variant.ac2'], ['3', 'vsine3p', 'variant.ac3'], ['1c', 'vsinec', 'variant.ac1c'], ['2c', 'vsine2pc', 'variant.ac2c'], ['3c', 'vsine3pc', 'variant.ac3c']]);
const AC_I = family('phases', [['1', 'isine', 'variant.ac1'], ['2', 'isine2p', 'variant.ac2'], ['3', 'isine3p', 'variant.ac3'], ['1c', 'isinec', 'variant.ac1c'], ['2c', 'isine2pc', 'variant.ac2c'], ['3c', 'isine3pc', 'variant.ac3c']]);
const SIGNAL = family('signal', ['constant', 'step', 'pulse', 'sine', 'ramp', 'carrier', 'points', 'random'].map((t) => [t, t, 'variant.signal.' + t]));
// Synchronous machine: one palette item; the excitation (internal permanent magnets | external field winding) is picked in the properties, keeping the wires (ports by index).
const SYNC = family('excitation', [['magnets', 'pmsm', 'variant.sync.magnets'], ['field', 'wfsm', 'variant.sync.field']]);
// PV generator: one palette item; the irradiance and the temperature are properties (`internal`) or two signal inputs (`inputs`), picked in the properties keeping the wires (ports by index).
const PV_SOURCE = family('conditions', [['internal', 'pv_generator', 'variant.pv.internal'], ['inputs', 'pv_generatorc', 'variant.pv.inputs']]);
// Conversores (plano 6.4): Agrupar / Separar are the two types validated so far; the SEP palette item "Conversores" inserts an identified ABC bundle and the inspector's Type menu swaps between them.
// the pin of one side is the other side's counterpart: element i (u<i> of Agrupar, y<i> of Separar) and the joined line / bundle (y of Agrupar, u of Separar), so converting never swaps A, B and C
const CONVERTERS = {...family('conv', [['join', 'mux', 'variant.conv.join'], ['split', 'demux', 'variant.conv.split'], ['order', 'phase_order', 'variant.conv.order'], ['select', 'phase_select', 'variant.conv.select']]),
  role: (id, type) => (/^[uy]\d+$/.test(id) ? `m${id.slice(1)}` : type === 'phase_order' || type === 'phase_select' ? (id === 'u' ? 'line' : 'out') : id === 'y' || id === 'u' ? 'line' : id)};
const WINDINGS = family('windings', [...[2, 3, 4, 5, 6].map((n) => [String(n), n === 2 ? 'transformer' : 'transformer' + n]), ['coupled', 'cinductor', 'variant.coupled']]);

// ---- net label (same name = same net, no wire needed; editor netLabel contract, names are case-sensitive) ----
// ONE label for every kind of net (electrical, mechanical, thermal, signal): its pin is a wildcard (`any`) that takes the kind of the net it touches.
// Labels with the same name join their nets; the editor refuses a wire or a name that would join different kinds/domains or two signal drivers, and
// the simulation checks that every name is used at least twice (model.js). The label is drawn as a flag whose pin side is the wire side.
const LABEL = {pattern: '^[A-Za-z_][A-Za-z0-9_]*$'};   // a net name written in the text is a valid label as long as it is an identifier, of any length
export const LABEL_TYPES = Object.freeze(['label']);
def('label', {prefix: 'NL', cat: 'routing', W: 70, H: 20, ports: [port('any', 'p', 0, 10)], params: {name: txt('Vbus')}, netLabel: {param: 'name', caseSensitive: true, ...LABEL}});
/** Former label types (one per kind): migrated on load to `label`; goto/from had their pin on `u`/`y`. */
/** Former submodel port types (one per kind): migrated on load to `port` + portKind (pin ids are unchanged). */
const PORT_ALIASES = {port_e: {type: 'port', params: {portKind: 'e'}}, port_m: {type: 'port', params: {portKind: 'm'}}, port_th: {type: 'port', params: {portKind: 'th'}}, port_in: {type: 'port', params: {portKind: 'in'}}, port_out: {type: 'port', params: {portKind: 'out'}}};
const LABEL_ALIASES = {net_label: {type: 'label'}, netlabel: {type: 'label'}, th_label: {type: 'label'}, goto: {type: 'label', portMap: {u: 'p'}}, from: {type: 'label', portMap: {y: 'p'}}};
// ---- electrical ----
// Model levels of R, L, C and D (the inspector's "model level" list): the nonlinear element is a level of the linear one, so choosing converts the type and keeps
// the wires. `set` = parameters written with the level (the diode's ideal and basic levels are one type).
// `carry(fromType, params)` = the parameters that keep the value of the previous level, so the converted element starts equivalent to it.
const level = (id, type, set, carry) => ({id, type, labelKey: 'opt.level.' + id, ...(set ? {set} : {}), ...(carry ? {carry} : {})});
const written = (v) => String(v ?? '').trim();
const positive = (s) => /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s) && Number(s) > 0;
const term = (s) => (positive(s) ? s : `(${s})`);
const bare = (s) => (s.startsWith('(') && s.endsWith(')') ? s.slice(1, -1) : s);
/** Linear value back from a table still as `carry` wrote it (null once edited). */
const carried = (text, re, make) => { const m = re.exec(written(text)); return m && written(text) === make(m[1]) ? bare(m[1]) : null; };
const ivLine = (x) => `[-1/${x} 0 1/${x}]`, qvLine = (x) => `[-10*${x} -5*${x} 5*${x} 10*${x}]`;
const toNlResistor = (from, p) => (from === 'resistor' && written(p.R) ? {mode: 'table', v: '[-1 0 1]', i: ivLine(term(written(p.R)))} : {});
const toResistor = (from, p) => { const R = from === 'nl_resistor' && p.mode === 'table' && written(p.v) === '[-1 0 1]' ? carried(p.i, /^\[-1\/(.+?) 0 1\//, ivLine) : null; return R ? {R} : {}; };
const toSatInductor = (from, p) => (from === 'inductor' && written(p.L) ? {mode: 'simple', Lunsat: written(p.L), Lsat: written(p.L)} : {});
const toInductor = (from, p) => (from === 'sat_inductor' && p.mode === 'simple' && written(p.Lunsat) ? {L: written(p.Lunsat)} : {});
const toNlCapacitor = (from, p) => (from === 'capacitor' && written(p.C) ? {mode: 'table', v: '[-10 -5 5 10]', q: qvLine(term(written(p.C)))} : {});
const toCapacitor = (from, p) => { const C = from === 'nl_capacitor' && p.mode === 'table' && written(p.v) === '[-10 -5 5 10]' ? carried(p.q, /^\[-10\*(.+?) -5\*/, qvLine) : null; return C ? {C} : {}; };
const NL_RESISTOR_LEVELS = [level('linear', 'resistor', null, toResistor), level('nonlinear', 'nl_resistor', null, toNlResistor)];
const SAT_INDUCTOR_LEVELS = [level('linear', 'inductor', null, toInductor), level('saturable', 'sat_inductor', null, toSatInductor)];
const NL_CAPACITOR_LEVELS = [level('linear', 'capacitor', null, toCapacitor), level('nonlinear', 'nl_capacitor', null, toNlCapacitor)];
const DIODE_CURVE_LEVELS = [level('ideal', 'diode', {level: 'ideal'}), level('basic', 'diode', {level: 'basic'}), level('curve', 'diode_curve')];
def('ground', {prefix: 'GND', cat: 'electrical', W: 40, H: 30, ports: [port('e', 'p', 20, 0)]});
// Same symbol styles as the EEVL Spice R, L, C (icons chosen in the inspector); the drawing is in fastsim-view.js.
const RLC_STYLES = {resistor: ['zigzag', 'rectangle'], capacitor: ['parallel-plates', 'polarized', 'series-rc'], inductor: ['air-core', 'iron-core', 'series-rl']};
/** IGBT drawing: with the antiparallel diode, or without it (the model then blocks emitter -> collector current). The MOSFET always keeps its body diode. */
const TRANSISTOR_STYLES = ['with-diode', 'no-diode'];
/** The parameters of the antiparallel diode (Vf, rf, Err and their values at the second temperature, the recovery exponent bRr, the Vf coefficient) only exist while the IGBT has it. */
const DIODE_PARAMS = ['Vf', 'rf', 'Err', 'Vf_2', 'rf_2', 'Err_2', 'bRr', 'kVf'];
const withDiodeOnly = (params) => Object.fromEntries(Object.entries(params).map(([k, spec]) => [k, DIODE_PARAMS.includes(k) ? {...spec, when: {...spec.when, symbolStyle: ['with-diode']}} : spec]));
const DIODE_STYLES = ['standard-diode', 'schottky', 'zener', 'tvs'];
const rlcStyle = (type) => ({symbolStyle: {type: 'enum', options: RLC_STYLES[type], default: RLC_STYLES[type][0], since: true}});
// External control of the value (`extR`, `extL`, `extC`; docs/FAST-SIM.md, "Valor por controle externo"): the value is the signal on pin `u`, at the foot of the diagonal arrow drawn
// across the symbol (bottom face, x = 10), and the written value is hidden. Off (the default, also for files saved before the option existed): the pins and the symbol are as before.
const extOn = (p, q) => p[`ext${q}`] === true || p[`ext${q}`] === 'true';
const rlcLayout = (q) => (p) => ({W: 60, H: 40, ports: [...E2(), ...(extOn(p, q) ? [port('in', 'u', 10, 40)] : [])]});
const extValue = (q, spec) => ({[q]: {...spec, when: {[`ext${q}`]: [false]}}, [`ext${q}`]: {type: 'boolean', default: false, since: true}});
def('resistor', {prefix: 'R', levels: NL_RESISTOR_LEVELS, cat: 'electrical', ports: E2(), layout: rlcLayout('R'), params: {...extValue('R', num('1', 'Ω')), ...rlcStyle('resistor')}, val: ['R', 'Ω']});
def('inductor', {measureOptions: INDUCTOR_MEASURES, prefix: 'L', levels: SAT_INDUCTOR_LEVELS, cat: 'electrical', ports: E2(), layout: rlcLayout('L'), params: {...extValue('L', num('1e-3', 'H')), i0: num('0', 'A'), rser: num('0', 'Ω'), rpar: num('0', 'Ω'), ...rlcStyle('inductor')}, val: ['L', 'H'], check: passiveCheck('rser', 'rpar')});
def('capacitor', {prefix: 'C', levels: NL_CAPACITOR_LEVELS, cat: 'electrical', ports: E2(), layout: rlcLayout('C'), params: {...extValue('C', num('1e-6', 'F')), v0: num('0', 'V'), rser: num('0', 'Ω'), ...rlcStyle('capacitor')}, val: ['C', 'F'], check: passiveCheck('rser')});
// the option last (after `measure`, which def appends): a document that gains it on opening (`since`) keeps the same order of parameters as a new one
for (const [type, q] of [['resistor', 'R'], ['inductor', 'L'], ['capacitor', 'C']]) { const {[`ext${q}`]: ext, ...rest} = SPECS[type].params; SPECS[type].params = {...rest, [`ext${q}`]: ext}; }

const VIEW = {view: {type: 'enum', options: ['conv', 'uni'], default: 'conv', since: true, hidden: true}};
// Phases present in a three-phase part of the SEP (docs/SEP-LATERALS.md): a single- or two-phase lateral has only the pins and the grouped ports of its phases, each keeping its name.
const PHASES = {phases: {type: 'enum', options: [...PHASE_SETS], default: 'ABC', since: true}};
const groupPort = (p, id, x, y, extra = {}) => ({id, kind: 'bundle', domain: bundleDomain(phaseSet(p)).domain, ...extra, offset: {x, y}});
// ---- three-phase R/L/C bank (Etapa C4, docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, section 9): three identical elements; `role` shunt (connection Y / Yg / D) or series. Conventional profile:
// pins a b c (+ n when grounded wye) and, in series, a2 b2 c2; `view` = 'uni': grouped port `P` (and `Q`), neutral `N` (Yg). The value is the ONE element (`input` = element) or comes from the
// nominal power, line voltage and frequency (`input` = power, shunt only; shunt-equivalents.js). Compiled by shuntBank (model.js) into three single-phase elements.
const bank3Layout = (p) => {
  const series = String(p.role) === 'series', yg = !series && bankConnection(p) === 'Yg', uni = p.view === 'uni', g = (id, x) => groupPort(p, id, x, 50);
  if (uni) return {W: 60, H: 100, ports: [g('P', 0), ...(series ? [g('Q', 60)] : yg ? [port('e', 'N', 30, 100)] : [])]};
  const left = presentPins(p, ['a', 'b', 'c'].map((id, k) => port('e', id, 0, 20 + 30 * k)));
  return {W: 60, H: 100, ports: [...left, ...(series ? presentPins(p, ['a2', 'b2', 'c2'].map((id, k) => port('e', id, 60, 20 + 30 * k))) : yg ? [port('e', 'n', 30, 100)] : [])]};
};
const bank3Params = (valueParams, powerParams) => ({
  role: {type: 'enum', options: ['shunt', 'series'], default: 'shunt', since: true},
  ...PHASES,
  connection: {type: 'enum', options: ['Y', 'Yg', 'D'], default: 'Y', since: true, when: {role: ['shunt'], phases: ['ABC', 'AB', 'BC', 'AC']}},
  input: {type: 'enum', options: ['element', 'power'], default: 'element', since: true, when: {role: ['shunt']}},
  ...Object.fromEntries(Object.entries(valueParams.element).map(([k, v]) => [k, {...v, since: true, when: {input: ['element']}}])),
  ...Object.fromEntries(Object.entries(powerParams).map(([k, v]) => [k, {...v, since: true, when: {role: ['shunt'], input: ['power']}}])),
  ...valueParams.other, ...VIEW,
});
for (const [type, prefix, val, element, power, other] of [
  ['capacitor3ph', 'C', ['C', 'F'], {C: num('1e-6', 'F')}, {Qn: num('1e6', 'var'), Vn: num('13800', 'V'), fnom: num('60', 'Hz')}, {v0: num('0', 'V'), rser: num('0', 'Ω')}],
  ['inductor3ph', 'L', ['L', 'H'], {L: num('1e-3', 'H')}, {Qn: num('1e6', 'var'), Vn: num('13800', 'V'), fnom: num('60', 'Hz')}, {i0: num('0', 'A'), rser: num('0', 'Ω'), rpar: num('0', 'Ω')}],
  ['resistor3ph', 'R', ['R', 'Ω'], {R: num('1', 'Ω')}, {Pn: num('1e6', 'W'), Vn: num('13800', 'V')}, {}],
]) def(type, {prefix, cat: 'variant', W: 60, H: 100, ports: bank3Layout({}).ports, layout: bank3Layout, portCarry: (b, a) => neutralCarry(type, b, a), params: bank3Params({element, other}, power), val,
  ...(type === 'capacitor3ph' ? {check: passiveCheck('rser')} : type === 'inductor3ph' ? {check: passiveCheck('rser', 'rpar')} : {})});
// Three-phase Thévenin equivalent network (Etapa C5, docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, section 7): a source of line voltage `Vn` behind Z1 = Vn²/Scc (X/R = `xr`) per phase;
// `z0z1` = |Z0|/|Z1| ≥ 1 (and `xr0`, negative = `xr`) puts the zero-sequence difference in a neutral impedance Zn = (Z0 − Z1)/3 between the source neutral and pin `n` (the reference/ground).
// Conventional pins a b c n; `view` = 'uni': grouped port `S` and the electrical pin `Sn`. Compiled by gridBank (model.js); numbers come from grid-equivalent.js.
const gridLayout = (p) => (p.view === 'uni'
  ? {W: 60, H: 80, ports: [{id: 'S', kind: 'bundle', domain: bundleDomain('ABC').domain, offset: {x: 60, y: 30}}, ...(returnPin(p) ? [port('e', 'Sn', 30, 80)] : [])]}
  : {W: 60, H: 80, ports: [...['a', 'b', 'c'].map((id, k) => port('e', id, 60, 15 + 25 * k)), ...(returnPin(p) ? [port('e', 'n', 30, 80)] : [])]});
// Role in the power flow only (docs/SEP-FLOW-CANVAS.md), the time simulation always uses the Thévenin source: `emf` = that same source, `slack` = terminal voltage Vset∠phase, `pv` = terminal
// magnitude Vset (pu of Vn) and delivered power Pg, with optional reactive limits (empty = none).
const GRID_HELD = {flowBus: ['slack', 'pv']}, GRID_PV = {flowBus: ['pv']};
const GRID_FLOW = {flowBus: {type: 'enum', options: ['emf', 'slack', 'pv'], default: 'emf', since: true}, Vset: {...num('1', 'pu'), since: true, when: GRID_HELD}, Pg: {...num('50e6', 'W'), since: true, when: GRID_PV},
  Qmin: {...num('', 'var'), since: true, when: GRID_PV}, Qmax: {...num('', 'var'), since: true, when: GRID_PV}};
def('equivalent_grid', {prefix: 'EQ', cat: 'variant', W: 60, H: 80, ports: gridLayout({}).ports, layout: gridLayout, portCarry: (b, a) => neutralCarry('equivalent_grid', b, a), val: ['Scc', 'VA'],
  params: {grounding: {type: 'enum', options: ['pin', 'solid'], default: 'pin', since: true}, Vn: num('13800', 'V'), Scc: num('250e6', 'VA'), xr: num('8', ''), f: num('60', 'Hz'), phase: num('0', '°'), z0z1: {...num('1', ''), since: true}, xr0: {...num('-1', ''), since: true}, ...GRID_FLOW, ...VIEW}});
// Three-phase line of lumped parameters (Etapa C5): `sections` π cells with full 3×3 R, L and C matrices, given by sequence values per km (`input` = sequence: transposed line) or as matrices per km
// (`input` = matrix: untransposed) or from the conductors and the soil (`input` = geometry: Carson, line-geometry.js). `lineModel` = series drops the capacitances and the pin `g`; impedance is the total R + jX (Ω or pu) without length, drawn as a continuous stretch of the wire, with the value below it, in the grouped profile:
// it is what "line impedance" of a grouped wire of a SEP region inserts (editor/series-insert.js). `grounding` = solid ties the return of the capacitances to ground inside the part (no pin); pin (default, older drawings) brings it out as `g`. Compiled by lineElements (model.js); matrices checked in line-parameters.js.
const lineLayout = (p) => {
  const pin = lineGroundPin(p), h = pin || !lineHasShunt(p) ? 50 : 20, g = (id, x, y = h) => groupPort(p, id, x, y);
  if (p.view === 'uni' && p.lineModel === 'impedance') return {W: 40, H: 20, ports: [g('P', 0, 10), g('Q', 40, 10)]};
  const own = lineNeutral(p), four = (ids, y) => (own ? ids.map((id, k) => port('e', id, 100 * k, y)) : []);   // the neutral conductor runs below the phases
  if (p.view === 'uni') return {W: 100, H: own ? Math.max(2 * h, h + 40) : 2 * h, ports: [g('P', 0), g('Q', 100), ...(pin ? [port('e', 'G', 50, 100)] : []), ...four(['Pn', 'Qn'], h + 30)]};
  return {W: 100, H: own ? 130 : 100, ports: [...presentPins(p, ['a', 'b', 'c'].map((id, k) => port('e', id, 0, 20 + 30 * k))), ...presentPins(p, ['a2', 'b2', 'c2'].map((id, k) => port('e', id, 100, 20 + 30 * k))), ...(pin ? [port('e', 'g', 50, 100)] : []), ...four(['pn', 'qn'], 110)]};
};
{
  const perKm = {lineModel: ['pi', 'series']}, seq = {input: ['sequence'], ...perKm}, mat = {input: ['matrix'], ...perKm}, geo = {input: ['geometry'], ...perKm}, own = {...geo, neutral: ['wire', 'grounded']}, total = {lineModel: ['impedance']}, pi = {lineModel: ['pi']}, by = (d, u, when) => ({...num(d, u), since: true, when});
  def('line', {prefix: 'LN', cat: 'variant', W: 100, H: 100, ports: lineLayout({}).ports, layout: lineLayout, portCarry: (b, a) => neutralCarry('line', b, a), val: ['len', 'km'],
    params: {lineModel: {type: 'enum', options: ['pi', 'series', 'impedance'], default: 'pi', since: true}, ...PHASES, grounding: {type: 'enum', options: ['pin', 'solid'], default: 'pin', since: true, when: {...pi, neutral: ['none', 'grounded']}}, input: {type: 'enum', options: ['sequence', 'matrix', 'geometry'], default: 'sequence', since: true, when: perKm}, neutral: {type: 'enum', options: ['none', 'wire', 'grounded'], default: 'none', since: true, when: perKm}, len: {...num('50', 'km'), since: true, when: perKm},
      R1t: by('', 'Ω', total), X1t: by('', 'Ω', total), R0t: by('', 'Ω', total), X0t: by('', 'Ω', total), fX: by('60', 'Hz', total),
      R1: by('0.1', 'Ω/km', seq), L1: by('1.2e-3', 'H/km', seq), C1: by('10e-9', 'F/km', {...seq, ...pi}), R0: by('0.35', 'Ω/km', seq), L0: by('3.6e-3', 'H/km', seq), C0: by('6e-9', 'F/km', {...seq, ...pi}),
      Rm: by('[0.18 0.08 0.08; 0.08 0.18 0.08; 0.08 0.08 0.18]', 'Ω/km', mat), Lm: by('[2e-3 0.9e-3 0.7e-3; 0.9e-3 2e-3 0.9e-3; 0.7e-3 0.9e-3 2e-3]', 'H/km', mat),
      Cm: by('[9e-9 -1.7e-9 -0.7e-9; -1.7e-9 9.3e-9 -1.7e-9; -0.7e-9 -1.7e-9 9e-9]', 'F/km', {...mat, ...pi}),
      Rc: by('0.19', 'Ω/km', geo), gmr: by('7.4', 'mm', geo), diam: by('18.3', 'mm', {...geo, ...pi}), xc: by('[-1.1 0 1.1]', 'm', {...geo, phases: ['ABC', 'AB', 'BC', 'AC']}), hc: by('10', 'm', geo),
      Rn: by('0.37', 'Ω/km', own), gmrn: by('2.5', 'mm', own), diamn: by('14.3', 'mm', {...own, ...pi}), xn: by('0', 'm', own), hn: by('8.5', 'm', own), rho: by('100', 'Ω·m', geo), fg: by('60', 'Hz', geo), sections: {...num('1', ''), since: true, when: perKm}, tau: {...num('1e-8', 's'), since: true, when: perKm}, ...VIEW}});
}
// DC line (HVDC, slice 2 of docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, section 12.1): lumped π line with one conductor per pin of the DC set `conductors` (PN bipolar, PR monopolar with return, PMN bipolar with metallic return).
// Conventional pins: p/m/n/r at the sending end and p2/m2/n2/r2 at the receiving end, `g` = ground return of the pole capacitances (π only). `view` = 'uni': grouped ports `P` and `Q` (`b.d#<set>`) and `G`.
// Compiled by dcLineElements (model.js); matrices and assumptions in editor/dc-line-parameters.js. Never joins the AC conductors: the DC system is part of the port domain.
const dcLineLayout = (p) => {
  const set = DC_LINE_SETS.includes(p.conductors) ? p.conductors : 'PN', pi = p.lineModel !== 'series', n = [...set].length, H = 40 + 30 * n;
  if (p.view === 'uni') {
    const g = (id, x) => ({id, kind: 'bundle', domain: bundleDomain(set, 'd').domain, offset: {x, y: H / 2}});
    return {W: 100, H, ports: [g('P', 0), g('Q', 100), ...(pi ? [port('e', 'G', 50, H)] : [])]};
  }
  const pins = dcLinePins({conductors: set, lineModel: p.lineModel});
  return {W: 100, H, ports: [...pins.end1.map((id, k) => port('e', id, 0, 20 + 30 * k)), ...pins.end2.map((id, k) => port('e', id, 100, 20 + 30 * k)), ...(pi ? [port('e', 'g', 50, H)] : [])]};
};
{
  const ret = {conductors: ['PR', 'PMN']}, pi = {lineModel: ['pi']}, by = (d, u, when) => ({...num(d, u), since: true, when});
  def('line_dc', {prefix: 'LD', cat: 'variant', ...dcLineLayout({}), layout: dcLineLayout, portCarry: (b, a) => neutralCarry('line_dc', b, a), val: ['len', 'km'],
    params: {conductors: {type: 'enum', options: [...DC_LINE_SETS], default: 'PN', since: true}, lineModel: {type: 'enum', options: ['pi', 'series'], default: 'pi', since: true}, len: {...num('100', 'km'), since: true},
      R: by('0.01', 'Ω/km'), L: by('1e-3', 'H/km'), Lm: by('0', 'H/km'), C: by('15e-9', 'F/km', pi), Rr: by('0.02', 'Ω/km', ret), Lr: by('1.5e-3', 'H/km', ret),
      sections: {...num('1', ''), since: true}, tau: {...num('1e-8', 's'), since: true}, ...VIEW}});
}
// Busbar (Etapa C5; `bus(...)` is a reserved word of the EVLM, the signal bus): one and the same node per conductor (descriptor flag `tie`: computeNets joins every pin). No equation and no element: toNetlist drops it.
// Like in power system programs, a wire lands anywhere ALONG the bar (on the 10 px grid), nothing is drawn but the bar and there is no number of connections to set. Every grid point of the bar has two hidden pins on its axis,
// `U<n>t` (leaves upwards) and `U<n>b` (downwards), `n` = x / 10; only the one under the pointer shows, as a ring, while a wire is being drawn. The pins that alternate (top at even n, bottom at odd n) are what the
// automatic layout and the text use; the others (`manual`) are only for wiring by hand and enter the net only when a wire ends on them. `length` (px, multiple of 10) is the length of the bar.
const BUS_SETS = ['ABC', 'ABCN', 'AB', 'BC', 'AC', 'A', 'B', 'C', 'PN', 'PR', 'PMN'];   // the last three are DC sets (domain b.d#...): a DC busbar never joins an AC conductor
const BUS_AXIS = 20, BUS_STEP = 10, BUS_MAX = 3000;
const busLayout = (p) => {
  const domain = bundleDomain(p.conductors ?? 'ABC', DC_LINE_SETS.includes(p.conductors) ? 'd' : 'e').domain, W = Number(p.length ?? 120), ports = [];
  for (let n = 1; n <= W / BUS_STEP - 1; n++) for (const side of ['t', 'b']) {
    const auto = (n % 2 === 0) === (side === 't');
    ports.push({id: `U${n}${side}`, kind: 'bundle', domain, side, hidden: true, ...(auto ? {} : {manual: true}), offset: {x: n * BUS_STEP, y: BUS_AXIS}});
  }
  return {W, H: 40, bodyY: BUS_AXIS, bodyH: 0, ports};   // the body is the bar itself (a line): the automatic layout routes to its axis
};
{
  const params = {conductors: {type: 'enum', options: BUS_SETS, default: 'ABC', since: true}, length: {...count(120, 40, BUS_MAX), unit: 'px', step: 10, validate: (v) => v % 10 === 0}};
  def('busbar', {prefix: 'BB', cat: 'variant', tie: true, ...busLayout({conductors: 'ABC', length: 120}), layout: busLayout, params});
}
// Phase tap (docs/SEP-LATERALS.md): the start of a single- or two-phase lateral. The grouped port `P` has the three phases and `Q` only those of `phases`, each tied to the one with its name: an ideal
// connection, like the zero-impedance line, so both sides are the same bus of the power flow. Drawn as a short lead with the ticks of the phases it takes.
const TAP_SETS = PHASE_SETS.filter((s) => s !== 'ABC');
const tapLayout = (p) => (p.view === 'uni'
  ? {W: 40, H: 40, ports: [groupPort({}, 'P', 0, 20), groupPort(p, 'Q', 40, 20)]}
  : {W: 60, H: 100, ports: [...['a', 'b', 'c'].map((id, k) => port('e', id, 0, 20 + 30 * k)), ...presentPins(p, ['a2', 'b2', 'c2'].map((id, k) => port('e', id, 60, 20 + 30 * k)))]});
def('phase_tap', {prefix: 'DF', cat: 'variant', ...tapLayout({phases: 'A'}), layout: tapLayout, params: {phases: {type: 'enum', options: TAP_SETS, default: 'A'}, ...VIEW}, val: ['phases', '']});
// Step voltage regulator (docs/SEP-VOLTAGE-REGULATOR.md): one autotransformer per phase present, line to neutral, whose ratio 1 + tap·range/steps follows a voltage relay with a dead band, two delays and line-drop compensation
// (`control` = auto; `gang`: one relay for all phases) or stays at the given taps (fixed). The same relay settles the taps in the power flow and moves them in the time simulation (fastsim/voltage-regulator.js).
const regulatorLayout = (p) => {
  const back = returnPin(p), h = back ? 40 : 30;
  if (p.view === 'uni') return {W: 80, H: back ? 80 : 60, ports: [groupPort(p, 'P', 0, h), groupPort(p, 'Q', 80, h), ...(back ? [port('e', 'N', 40, 80)] : [])]};
  return {W: 80, H: 100, ports: [...presentPins(p, ['a', 'b', 'c'].map((id, k) => port('e', id, 0, 20 + 30 * k))), ...presentPins(p, ['a2', 'b2', 'c2'].map((id, k) => port('e', id, 80, 20 + 30 * k))), ...(back ? [port('e', 'n', 40, 100)] : [])]};
};
{
  const auto = {control: ['auto']}, has = (k) => ({phases: PHASE_SETS.filter((s) => s.includes(k))}), tap = (k) => ({...num('0', ''), when: has(k)});
  def('voltage_regulator', {prefix: 'RV', cat: 'variant', ...regulatorLayout({}), layout: regulatorLayout, portCarry: (b, a) => neutralCarry('voltage_regulator', b, a), val: ['Vset', 'pu'],
    params: {...PHASES, grounding: {type: 'enum', options: ['pin', 'solid'], default: 'pin'}, control: {type: 'enum', options: ['auto', 'fixed'], default: 'auto'}, gang: {type: 'enum', options: ['independent', 'gang'], default: 'independent', when: auto},
      Vn: num('13800', 'V'), Vset: {...num('1', 'pu'), when: auto}, band: {...num('1.67', '%'), when: auto}, Rldc: {...num('0', 'Ω'), when: auto}, Xldc: {...num('0', 'Ω'), when: auto}, delay1: {...num('30', 's'), when: auto}, delay2: {...num('5', 's'), when: auto},
      range: num('10', '%'), steps: num('16', ''), tapA: tap('A'), tapB: tap('B'), tapC: tap('C'), Rs: num('0', 'Ω'), Ls: num('0', 'H'), f: num('60', 'Hz'), ...VIEW}});
}
// Three-phase fault (Etapa C5): a time-controlled short circuit, `faultType` = the phases involved and whether the fault touches the ground (pin `n`): abc, abcg, ag, bg, cg, ab, bc, ca, abg, bcg, cag.
// Each faulted phase goes through its own path of resistance `Rf` to a common fault node (closed at `t_on`; from `t_off` > t_on each phase clears at its next current zero; t_off < 0 = never); `Rg` joins that node to `n`
// in the grounded types. Compiled by faultBank (model.js).
const FAULT_TYPES = ['abc', 'abcg', 'ag', 'bg', 'cg', 'ab', 'bc', 'ca', 'abg', 'bcg', 'cag'];
// `control`: time (t_on, t_off), signal (pin `cmd`: the fault is applied while it is > 0.5) or vector (cmd = [A, B, C, ground], one command per path; `faultType` is not read).
const faultLayout = (p) => {
  const cmd = p.control === 'signal' || p.control === 'vector' ? [{...port('in', 'cmd', 30, 0), side: 't'}] : [];
  return p.view === 'uni'
    ? {W: 60, H: 80, ports: [groupPort(p, 'F', 0, 30), ...(returnPin(p) ? [port('e', 'Fn', 30, 80)] : []), ...cmd]}
    : {W: 60, H: 80, ports: [...presentPins(p, ['a', 'b', 'c'].map((id, k) => port('e', id, 0, 15 + 25 * k))), ...(returnPin(p) ? [port('e', 'n', 30, 80)] : []), ...cmd]};
};
// DC fault (HVDC, slice 4 of docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, section 12.1): `faultType` names the conductors that fault and whether the fault touches the ground (pin `g`):
// pole to ground (pg, ng, mg), pole to pole (pn, pm, nm), pole to return (pr) and both poles to ground (png). Each faulted conductor goes through its own path of resistance `Rf` to a common fault node,
// closed at `t_on` and kept (a DC fault has no current zero to clear at: removing it is the job of a DC breaker or of the converters); `Rg` joins that node to `g` in the grounded types. Compiled by faultDcBank (model.js).
const DC_FAULT_TYPES = ['pg', 'ng', 'mg', 'pn', 'pm', 'nm', 'pr', 'png'];
const dcFaultLayout = (p) => {
  const set = DC_LINE_SETS.includes(p.conductors) ? p.conductors : 'PN', n = [...set].length, H = Math.max(80, 30 + 25 * n);
  if (p.view === 'uni') return {W: 60, H, ports: [{id: 'F', kind: 'bundle', domain: bundleDomain(set, 'd').domain, offset: {x: 0, y: 30}}, port('e', 'G', 30, H)]};
  return {W: 60, H, ports: [...[...set].map((k, i) => port('e', k.toLowerCase(), 0, 15 + 25 * i)), port('e', 'g', 30, H)]};
};
def('fault_dc', {prefix: 'FDC', cat: 'variant', ...dcFaultLayout({}), layout: dcFaultLayout, portCarry: (b, a) => neutralCarry('fault_dc', b, a), val: ['faultType', ''],
  params: {conductors: {type: 'enum', options: [...DC_LINE_SETS], default: 'PN', since: true}, faultType: {type: 'enum', options: DC_FAULT_TYPES, default: 'pg', since: true},
    Rf: {...num('0.01', 'Ω'), since: true}, Rg: {...num('0.01', 'Ω'), since: true}, t_on: {...num('0.1', 's'), since: true}, ...VIEW}});
// DC breaker (HVDC, slice 5 of docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, section 12.1): one pole per conductor of the DC set, each a main switch (on-resistance `Ron`) in parallel with a surge arrester (a clamp at `Vc` with slope resistance `Rc`, and the leakage `Ileak` at Vc),
// the energy absorber of a hybrid or mechanical DC breaker. A DC current has no zero to open at: when the switch opens, the current goes into the arrester, whose voltage `Vc` (above the system voltage) drives it down to
// zero; after that only the leakage `Ileak` of the arrester flows. `control`: time (`t_open`) or signal (pin `cmd`: closed while > 0.5). Compiled by breakerDcBank (model.js).
const dcBreakerLayout = (p) => {
  const set = DC_LINE_SETS.includes(p.conductors) ? p.conductors : 'PN', n = [...set].length, H = Math.max(60, 20 + 30 * n), cmd = p.control === 'signal' ? [{...port('in', 'cmd', 40, 0), side: 't'}] : [];
  if (p.view === 'uni') { const g = (id, x) => ({id, kind: 'bundle', domain: bundleDomain(set, 'd').domain, offset: {x, y: H / 2}}); return {W: 80, H, ports: [g('P', 0), g('Q', 80), ...cmd]}; }
  return {W: 80, H, ports: [...[...set].map((k, i) => port('e', k.toLowerCase(), 0, 20 + 30 * i)), ...[...set].map((k, i) => port('e', `${k.toLowerCase()}2`, 80, 20 + 30 * i)), ...cmd]};
};
def('breaker_dc', {prefix: 'DJ', cat: 'variant', ...dcBreakerLayout({}), layout: dcBreakerLayout, portCarry: (b, a) => neutralCarry('breaker_dc', b, a), val: ['Vc', 'V'],
  params: {conductors: {type: 'enum', options: [...DC_LINE_SETS], default: 'PN', since: true}, control: {type: 'enum', options: ['time', 'signal'], default: 'time', since: true},
    t_open: {...num('0.1', 's'), since: true, when: {control: ['time']}}, Ron: {...num('1e-3', 'Ω'), since: true}, Vc: {...num('1.5e5', 'V'), since: true}, Rc: {...num('1', 'Ω'), since: true}, Ileak: {...num('1e-3', 'A'), since: true}, ...VIEW}});
// Converter station for the power flow (HVDC, delivery 3 of docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, section 12.1): the steady-state balance of converter-station.js
// (P_ac + P_dc = a + b·I + c·I², powers positive INTO the station) coupling the AC bus (pins a, b, c; port `S` single-line) to the DC bus (one pin per conductor of the DC set; port `D`).
// `control`: p (P_ac = Pref), vdc (holds Vdcref at its DC bus) or droop (DC injection P0 + k·(Vdcref − V)); Q_ac = Qref. Only in the power flow (positive sequence) of the SEP region; the EMT model is
// the `vsc_station` of the EEVL library `eevl.hvdc`. Solved by power-systems/hybrid-flow.js through sep-flow.js.
const STATION_CONTROLS = ['p', 'vdc', 'droop'];
const stationLayout = (p) => {
  const set = DC_LINE_SETS.includes(p.conductors) ? p.conductors : 'PN', n = [...set].length, H = Math.max(80, 20 + 30 * Math.max(3, n));
  if (p.view === 'uni') return {W: 80, H, ports: [{id: 'S', kind: 'bundle', domain: bundleDomain('ABC').domain, offset: {x: 0, y: H / 2}}, {id: 'D', kind: 'bundle', domain: bundleDomain(set, 'd').domain, offset: {x: 80, y: H / 2}}]};
  return {W: 80, H, ports: [...['a', 'b', 'c'].map((k, i) => port('e', k, 0, 20 + 30 * i)), ...[...set].map((k, i) => port('e', k.toLowerCase(), 80, 20 + 30 * i))]};
};
def('converter_station', {prefix: 'EC', cat: 'variant', ...stationLayout({}), layout: stationLayout, val: ['control', ''],
  params: {technology: {type: 'enum', options: ['vsc-2l', 'mmc'], default: 'mmc', since: true}, control: {type: 'enum', options: STATION_CONTROLS, default: 'p', since: true},
    Pref: {...num('100e6', 'W'), since: true, when: {control: ['p', 'droop']}}, Qref: {...num('0', 'var'), since: true}, Vdcref: {...num('640e3', 'V'), since: true, when: {control: ['vdc', 'droop']}},
    k: {...num('1e3', 'W/V'), since: true, when: {control: ['droop']}}, Smax: {...num('600e6', 'VA'), since: true},
    la: {...num('1e5', 'W'), since: true}, lb: {...num('20', 'V'), since: true}, lc: {...num('0.5', 'Ω'), since: true},
    conductors: {type: 'enum', options: [...DC_LINE_SETS], default: 'PN', since: true}, ...VIEW}});
// ---- Fontes shunt comandadas e medidor de fasor da RMS (docs/SEP-RMS-INVERTER.md): só na região SEP em análise de dinâmica RMS. Pinos elétricos a, b, c (ou a porta `S` no perfil unifilar), comandos
// em cima e medidas à direita, todos sinais reais ligados por fio aos blocos do FastSim fora da região. `frame` escolhe o referencial do comando (rede: ire/iim ou ere/eim; eixo da tensão: ip/iq ou ed/eq).
const SEP_MEASURE_OUT = ['itre', 'itim', 'ipt', 'iqt', 'P', 'Q'];
const SEP_SIGNALS = {
  sep_phasor_meter: () => ({ins: [], outs: ['vre', 'vim', 'vmag', 'vang']}),
  sep_shunt_current: (p) => ({ins: p.frame === 'voltage' ? ['ip', 'iq'] : ['ire', 'iim'], outs: SEP_MEASURE_OUT}),
  sep_shunt_voltage: (p) => ({ins: p.frame === 'voltage' ? ['ed', 'eq'] : ['ere', 'eim'], outs: SEP_MEASURE_OUT}),
};
const sepSourceLayout = (type) => (p) => {
  const {ins, outs} = SEP_SIGNALS[type](p), W = 80, H = Math.max(80, 24 + 18 * outs.length);
  const elec = p.view === 'uni' ? [groupPort(p, 'S', 0, H / 2)] : ['a', 'b', 'c'].map((id, k) => port('e', id, 0, H / 2 - 20 + 20 * k));
  return {W, H, ports: [...elec, ...ins.map((id, k) => ({...port('in', id, 20 + 30 * k, 0), side: 't'})), ...outs.map((id, k) => port('out', id, W, 20 + 18 * k))]};
};
for (const [type, prefix, params, val] of [
  ['sep_phasor_meter', 'FM', {}, null],
  ['sep_shunt_current', 'FSI', {frame: {type: 'enum', options: ['network', 'voltage'], default: 'network'}, P0: num('0', 'W'), Q0: num('0', 'var'), g: num('0', 'S'), b: num('0', 'S')}, ['P0', 'W']],
  ['sep_shunt_voltage', 'FSV', {frame: {type: 'enum', options: ['network', 'voltage'], default: 'network'}, P0: num('0', 'W'), Q0: num('0', 'var'), r: num('1', 'Ω'), x: num('5', 'Ω')}, ['P0', 'W']],
]) {
  const layout = sepSourceLayout(type), first = layout({});
  def(type, {prefix, cat: 'variant', W: first.W, H: first.H, ports: first.ports, layout, params: {...params, ...VIEW}, ...(val ? {val} : {})});
}
def('fault', {prefix: 'FLT', cat: 'variant', W: 60, H: 80, ports: faultLayout({}).ports, layout: faultLayout, portCarry: (b, a) => neutralCarry('fault', b, a), val: ['faultType', ''],
  params: {...PHASES, control: {type: 'enum', options: ['time', 'signal', 'vector'], default: 'time', since: true}, faultType: {type: 'enum', options: FAULT_TYPES, default: 'abcg', since: true, when: {control: ['time', 'signal']}}, grounding: {type: 'enum', options: ['pin', 'solid'], default: 'pin', since: true}, Rf: {...num('0.01', 'Ω'), since: true}, Rg: {...num('0.01', 'Ω'), since: true}, Lf: {...num('0', 'H'), since: true}, Lg: {...num('0', 'H'), since: true}, t_on: {...num('0.1', 's'), since: true, when: {control: ['time']}}, t_off: {...num('-1', 's'), since: true, when: {control: ['time']}}, ...VIEW}});

// ---- controlled sources: the shared drawing of EEVL Spice and FastSim (editor/controlled-source-symbols.js). `pin`: the control is the signal on the
// pin `u` (top); `name`: no pin, the signal is written inside (`signal`: the name of a signal of the diagram: a named meter or a net label, which
// model.js toNetlist connects to `u`). The engine always sees the canonical `vcontrolled` / `icontrolled` with `u`; style and signal are presentation.
const CONTROLLED_PARAMS = (unit) => ({symbolStyle: {type: 'enum', options: CONTROLLED_STYLES, default: CONTROLLED_STYLES[0], since: true},
  signal: {type: 'string', default: '', since: true, when: {symbolStyle: CONTROLLED_PARAM_STYLES.signal}, suggest: fastsimSignalChoices}, gain: num('1', unit)});
/** Signal names a controlled source can have written inside (Inspector suggestions): net label names and the names of the named meters. */
function fastsimSignalChoices(state) {
  const out = new Set();
  for (const c of state?.components ?? []) {
    const p = c.params ?? {};
    if (c.type === 'label' && typeof p.name === 'string' && p.name) out.add(p.name);
    if (((c.type === 'voltmeter' && voltmeterTraits(p).named) || (c.type === 'ammeter' && ammeterTraits(p).named)) && p.name) out.add(p.name);
  }
  return [...out].sort((a, b) => a.localeCompare(b));
}
for (const [type, prefix, unit] of [['vcontrolled', 'VC', 'V/V'], ['icontrolled', 'IC', 'A/V']]) {
  const layout = (p0) => {
    const geo = controlledSourceSymbol(type, p0);
    return {W: geo.body.w, H: geo.body.h, ports: geo.pins.map((q) => (q.kind === 'signal' ? port('in', q.id, q.x, q.y) : port('e', q.id, q.x, q.y))), geo, geoValue: true};
  };
  const first = layout({});
  def(type, {prefix, cat: 'electrical', layout, W: first.W, H: first.H, ports: first.ports, params: CONTROLLED_PARAMS(unit), val: ['gain', ''], check: (p) => validateControlledParams(p, {measures: false})});
}
// ---- nonlinear elements by piecewise-linear table (FAST-SIM.md section 8): `mode` = table | fn (sampled function of scripts.functions) | simple ----
const MODE = (options, d) => ({type: 'enum', options, default: d});
def('nl_resistor', {prefix: 'R', levels: NL_RESISTOR_LEVELS, cat: 'variant', ports: E2(), params: {mode: MODE(['table', 'fn'], 'table'), v: num('[-1 0 1]', 'V'), i: num('[-1 0 2]', 'A'), fn: txt('iv'), range: txt('[-1 1]'), n: intTxt('32', 1, 100000), gmin: num('0', 'S')}, val: ['mode', '']});
def('diode_curve', {prefix: 'D', levels: DIODE_CURVE_LEVELS, cat: 'variant', ports: E2('a', 'k'), params: {Is: num('1e-12', 'A'), n: txt('1'), Vt: num('25.85e-3', 'V'), range: txt('[-1 0.9]'), segments: intTxt('64', 1, 100000), gmin: num('1e-12', 'S')}, val: ['Is', 'A']});
def('sat_inductor', {measureOptions: INDUCTOR_MEASURES, prefix: 'L', levels: SAT_INDUCTOR_LEVELS, cat: 'variant', ports: E2(), params: {mode: MODE(['simple', 'table', 'fn'], 'simple'), Lunsat: num('10e-3', 'H'), Lsat: num('1e-3', 'H'), Isat: num('5', 'A'),
  i: num('[-10 -5 5 10]', 'A'), lambda: num('[-0.055 -0.05 0.05 0.055]', 'Wb'), fn: txt('lambda_i'), range: txt('[-10 10]'), n: intTxt('32', 1, 100000), i0: num('0', 'A'), rpar: num('0', 'Ω')}, val: ['Lunsat', 'H'], check: passiveCheck('rpar')});
def('nl_capacitor', {prefix: 'C', levels: NL_CAPACITOR_LEVELS, cat: 'variant', ports: E2(), params: {mode: MODE(['table', 'fn'], 'table'), v: num('[-10 -5 5 10]', 'V'), q: num('[-7.5e-6 -5e-6 5e-6 7.5e-6]', 'C'), fn: txt('q_v'), range: txt('[-10 10]'), n: intTxt('32', 1, 100000), v0: num('0', 'V'), rser: num('0', 'Ω')}, val: ['mode', ''], check: passiveCheck('rser')});
// ---- voltmeter: the shared meter of EEVL Spice and FastSim (editor/meter-symbols.js). FastSim keeps its signal pin id `v` (the shared `out`): a real
// SIGNAL (in EEVL Spice the output is a voltage node). The circle has it when `output` is on (default off); the amplifier always has it; `name` / `signs`
// have no pin: the meter publishes its reading under `name`, and every net label with that name receives it (a remote connection, model.js
// attachNamedMeters). Layout parameters are drawing only: normalizeComponent maps the editor voltmeter to the canonical `voltmeter` of the engine.
const METER_LAYOUT = ['symbolStyle', 'output', 'name', 'signHeight', 'signGap'];
const meterLayout = (p0) => {
  const geo = voltmeterSymbol({output: false, ...p0});
  const ports = geo.pins.map((q) => q.kind === 'signal' ? port('out', 'v', q.x, q.y) : port('e', q.id, q.x, q.y));
  return {W: geo.body.w, H: geo.body.h, ports, geo};   // W x H: the body box with every pin on its edges (auto-layout); the drawing's box is geo.bbox
};
/** Period analyses asked on a meter (voltmeter / ammeter), instead of one global simulation option: the series `analysis_<name>_mean | rms | integral | integral2`
 *  (one value per period) are recorded only for the meters that ask. They need source / PWM / clock events (simulation settings) and the non-continuous mode. */
const ANALYSIS_PARAMS = {
  analysisMean: {type: 'boolean', default: false, since: true}, analysisRms: {type: 'boolean', default: false, since: true},
  analysisIntegral: {type: 'boolean', default: false, since: true}, analysisIntegral2: {type: 'boolean', default: false, since: true},
  analysisPeriod: {...num('20e-6', 's'), since: true}};
const METER_PARAMS = {
  ...ANALYSIS_PARAMS,
  symbolStyle: {type: 'enum', options: VOLTMETER_STYLES, default: VOLTMETER_STYLES[0], since: true},
  output: {type: 'boolean', default: false, since: true, when: {symbolStyle: VOLTMETER_PARAM_STYLES.output}},
  name: {type: 'string', default: '', since: true, unique: true, when: {symbolStyle: VOLTMETER_PARAM_STYLES.name}},
  signHeight: {type: 'number', unit: 'px', min: SIGN_HEIGHT.min, max: SIGN_HEIGHT.max, step: SIGN_HEIGHT.step, default: SIGN_HEIGHT.default, since: true, when: {symbolStyle: VOLTMETER_PARAM_STYLES.signHeight}},
  signGap: {type: 'number', unit: 'px', min: SIGN_GAP.min, max: SIGN_GAP.max, step: SIGN_GAP.step, default: SIGN_GAP.default, since: true, when: {symbolStyle: VOLTMETER_PARAM_STYLES.signGap}},
};
{
  const first = meterLayout(Object.fromEntries(Object.entries(METER_PARAMS).map(([k, v]) => [k, v.default])));   // ports of a new voltmeter (palette)
  def('voltmeter', {prefix: 'VM', cat: 'measures', layout: meterLayout, W: first.W, H: first.H, ports: first.ports, params: METER_PARAMS, check: validateVoltmeterParams});
}
// ---- ammeter: the shared current meter of EEVL Spice and FastSim (editor/meter-symbols.js). FastSim keeps its signal pin id `i` (the shared `out`): a
// real SIGNAL, the current that enters p and leaves through n (in EEVL Spice the output is a node at 1 V per A). The circle has it when `output` is on
// (default off); the Hall sensor always has it; the arrow has no pin: it publishes its reading under `name` (required), and every net label with that
// name receives it (as the named voltmeter, model.js attachNamedMeters); a Hall with a name publishes on its pin's net, which takes the name.
const AMMETER_LAYOUT = ['symbolStyle', 'output', 'name'];
const ammeterLayout = (p0) => {
  const geo = ammeterSymbol({output: false, ...p0});
  const ports = geo.pins.map((q) => q.kind === 'signal' ? port('out', 'i', q.x, q.y) : port('e', q.id, q.x, q.y));
  return {W: geo.body.w, H: geo.body.h, ports, geo};
};
const AMMETER_PARAMS = {
  ...ANALYSIS_PARAMS,
  symbolStyle: {type: 'enum', options: AMMETER_STYLES, default: AMMETER_STYLES[0], since: true},
  output: {type: 'boolean', default: false, since: true, when: {symbolStyle: AMMETER_PARAM_STYLES.output}},
  name: {type: 'string', default: '', since: true, unique: true, when: {symbolStyle: AMMETER_PARAM_STYLES.name}},
};
{
  const first = ammeterLayout(Object.fromEntries(Object.entries(AMMETER_PARAMS).map(([k, v]) => [k, v.default])));
  def('ammeter', {prefix: 'AM', cat: 'measures', layout: ammeterLayout, W: first.W, H: first.H, ports: first.ports, params: AMMETER_PARAMS, check: validateAmmeterParams});
}
// ---- same names and port ids as the SPICE editor (analog.js): coupled inductor / transformers, probes (simplified models, FAST-SIM.md section 4) ----
def('cinductor', {prefix: 'TR', variants: WINDINGS, cat: 'variant', W: 60, H: 60, ports: [port('e', 'a1', 0, 10), port('e', 'b1', 60, 10), port('e', 'a2', 0, 50), port('e', 'b2', 60, 50)],
  params: {L1: num('1e-3', 'H'), L2: num('1e-3', 'H'), k: num('0.9'), i1: num('0', 'A'), i2: num('0', 'A'), rpar: num('0', 'Ω')}, check: passiveCheck('rpar')});
/** N-winding transformer: winding k = pins (a, b), laid out and drawn as in EEVL Spice (editor/transformer-symbol.js: primaries on the left, secondaries on the right,
 *  60 px per winding row, pins 40 px apart). Params: n_k (turns), r_k (Ω), ll_k (leakage, H), lm (magnetizing, referred to winding 1), rpar. */
function transformer(type, nw) {
  const lay = transformerLayout(nw), ports = [];
  for (const w of lay.windings) ports.push(port('e', w.ids[0], w.left ? 0 : 60, w.y), port('e', w.ids[1], w.left ? 0 : 60, w.y + 40));
  const levels = ['ideal', 'equivalent', ...(nw === 2 ? ['coupled'] : [])].map((id) => ({id, type, labelKey: 'opt.transformer.' + id, set: {level: id}}));
  const when = {level: ['equivalent']};
  const params = {level: {type: 'enum', options: levels.map((x) => x.id), default: 'equivalent', since: true},
    lm: {...num('0.1', 'H'), when}, rpar: {...num('1e8', 'Ω'), when}, ideal: {...txt('auto'), since: true, hidden: true},
    ...(nw === 2 ? {L1: {...num('0.1', 'H'), since: true, when: {level: ['coupled']}}, L2: {...num('0.1', 'H'), since: true, when: {level: ['coupled']}},
      k: {...num('0.99'), since: true, when: {level: ['coupled']}}, mut: {...num('0.099', 'H'), since: true, when: {level: ['coupled']}}} : {})};
  for (let k = 1; k <= nw; k++) Object.assign(params, {['n' + k]: {...num('1'), when: {level: ['ideal', 'equivalent']}}, ['r' + k]: {...num('0', 'Ω'), when: {level: ['equivalent', 'coupled']}}, ['ll' + k]: {...num('0', 'H'), when}});
  def(type, {prefix: 'TR', levels, variants: WINDINGS, cat: nw === 2 ? 'electrical' : 'variant', sym: 'transformer', W: 60, H: lay.height, ports, params, check: equivalentPassiveCheck});
}
transformer('transformer', 2);
for (const n of [3, 4, 5, 6]) transformer('transformer' + n, n);
/** Three-phase transformer (a bank of three; model.js transformerBank). The first four pins are A, N, a, n, so that converting from / to the two-winding
 *  transformer (port by index: p1, p2, s1, s2) keeps the wires of one phase. */
{
  const conn = () => ({type: 'enum', options: ['Y', 'D'], default: 'Y'});
  // Star neutral of a side (Etapa C2, `grounding`): `pin` = brought out to the neutral pin (to ground it, through an impedance or leave it floating, as before), `solid` = solidly
  // grounded (no pin, tied to ground), `open` = ungrounded (no pin, floating). A delta side has no neutral. Same rule in port-profile.js (unifilar) and model.js (compilation).
  const grounding = (k) => ({type: 'enum', options: ['pin', 'solid', 'open'], default: 'pin', since: true, when: {['conn' + k]: ['Y']}});
  const neutralPin = (p, k) => p['conn' + k] !== 'D' && (p['grounding' + k] ?? 'pin') === 'pin';
  const when = {level: ['equivalent']}, W3 = {windings: ['3']};
  // `input` = plate (SEP, windings = 2): the model is given by nameplate data (Snom, line voltages, z%, x/r, i0%, P0%) and the electrical parameters below are derived from them (plateDerive, in the same
  // setParam); with `input` = electrical (the default, as in every older file) the electrical parameters are typed directly and the plate fields are hidden.
  const ELEC = {inputMode: ['electrical']}, PLATE = {inputMode: ['plate'], view: ['uni']};   // the plate form belongs to the SEP (unifilar) transformer: the common one does not offer it
  const winding = (k, extra = {}) => Object.fromEntries(Object.entries({['n' + k]: {...num('1'), when: {level: ['ideal', 'equivalent'], ...(k === 3 ? {} : ELEC)}}, ['r' + k]: {...num('0', 'Ω'), when: {level: ['equivalent'], ...(k === 3 ? {} : ELEC)}}, ['ll' + k]: {...num('0', 'H'), when: {...when, ...(k === 3 ? {} : ELEC)}}})
    .map(([key, v]) => [key, {...v, ...extra, when: {...v.when, ...extra.when}}]));
  // two drawings with their own pin layout: `legs` (one leg per phase, 80 x 160) and `circles` (two overlapping circles, primary and secondary, 120 x 100). With three
  // windings (`windings` = 3: primary P, secondary S, tertiary T) there is only the circles drawing, three circles (130 x 130); the tertiary pins are t1 t2 t3 and tn.
  const legsPins = [port('e', 'A', 0, 20), port('e', 'N', 0, 140), port('e', 'a', 80, 20), port('e', 'n', 80, 140), port('e', 'B', 0, 60), port('e', 'C', 0, 100), port('e', 'b', 80, 60), port('e', 'c', 80, 100)];
  const circlePins = [port('e', 'A', 0, 20), port('e', 'N', 40, 100), port('e', 'a', 120, 20), port('e', 'n', 80, 100), port('e', 'B', 0, 50), port('e', 'C', 0, 80), port('e', 'b', 120, 50), port('e', 'c', 120, 80)];
  const threePins = [port('e', 'A', 0, 40), port('e', 'N', 50, 130), port('e', 'a', 130, 20), port('e', 'n', 90, 0), port('e', 'B', 0, 70), port('e', 'C', 0, 100), port('e', 'b', 130, 40), port('e', 'c', 130, 60),
    port('e', 't1', 130, 80), port('e', 't2', 130, 100), port('e', 't3', 130, 120), port('e', 'tn', 90, 130)];
  // a delta side has no neutral: its pin (N / n / tn) is not there (a wire on it is removed when the connection changes, as with the other pins that depend on parameters)
  // `view` = 'uni' (Etapa U4, port-profile.js): one grouped port per three-phase side (H, X, T: `b.e#ABC`) and a plain electrical pin for each star neutral (Hn, Xn, Tn); the
  // compiler flattens each group into the physical pins above, so the netlist is the conventional one.
  const uniPins = (p, three) => {
    const g = (id, x, y) => groupPort({phases: windingPhases(p, 'HXT'.indexOf(id))}, id, x, y);
    return three ? [g('H', 0, 65), g('X', 130, 35), g('T', 130, 95), port('e', 'Hn', 40, 130), port('e', 'Xn', 90, 0), port('e', 'Tn', 90, 130)]
      : [g('H', 0, 50), g('X', 120, 50), port('e', 'Hn', 40, 100), port('e', 'Xn', 80, 100)];
  };
  const layout3 = (p) => {
    if (p.view === 'uni') {
      const three = String(p.windings) === '3', pins = uniPins(p, three), noNeutral = (q) => (q.id === 'Hn' && !neutralPin(p, 1)) || (q.id === 'Xn' && !neutralPin(p, 2)) || (q.id === 'Tn' && !neutralPin(p, 3));
      return {W: three ? 130 : 120, H: three ? 130 : 100, ports: pins.filter((q) => !noNeutral(q))};
    }
    const three = String(p.windings) === '3', circles = three || p.symbolStyle === 'circles';
    const noNeutral = (q) => (q.id === 'N' && !neutralPin(p, 1)) || (q.id === 'n' && !neutralPin(p, 2)) || (q.id === 'tn' && !neutralPin(p, 3));
    const there = new Set(['N', 'n', 'tn', ...['ABC', 'abc', '123'].flatMap((names, side) => [...windingPhases(p, side)].map((x) => (side === 2 ? 't' : '') + names['ABC'.indexOf(x)]))]);
    return {W: three ? 130 : circles ? 120 : 80, H: three ? 130 : circles ? 100 : 160, ports: (three ? threePins : circles ? circlePins : legsPins).filter((q) => there.has(q.id) && !noNeutral(q))};
  };
  def('transformer3ph', {prefix: 'TR', cat: 'electrical', derive: plateDerive, layout: layout3, portCarry: (b, a) => neutralCarry('transformer3ph', b, a), W: 80, H: 160, levels: ['ideal', 'equivalent'].map((id) => ({id, type: 'transformer3ph', labelKey: 'opt.transformer.' + id, set: {level: id}})),
    ports: legsPins,
    params: {level: {type: 'enum', options: ['ideal', 'equivalent'], default: 'equivalent', since: true}, windings: {type: 'enum', options: ['2', '3'], default: '2', since: true}, ...PHASES, conn1: conn(), grounding1: grounding(1), conn2: conn(), grounding2: grounding(2), conn3: {...conn(), since: true, when: W3}, grounding3: {...grounding(3), when: {conn3: ['Y'], windings: ['3']}},
      view: {type: 'enum', options: ['conv', 'uni'], default: 'conv', since: true, hidden: true}, clock: {type: 'enum', options: ['auto', ...Array.from({length: 12}, (_, i) => String(i))], default: 'auto', since: true, when: {windings: ['2']}}, tap: {...num('1'), since: true}, symbolStyle: {type: 'enum', options: ['legs', 'circles'], default: 'legs', since: true, when: {windings: ['2']}}, connIcon: {type: 'enum', options: ['drawn', 'off'], default: 'drawn', since: true},
      inputMode: {type: 'enum', options: ['electrical', 'plate'], default: 'electrical', since: true, when: {windings: ['2'], view: ['uni']}},
      Snom: {...num('10e6', 'VA'), since: true, when: PLATE}, Vn1: {...num('69000', 'V'), since: true, when: PLATE}, Vn2: {...num('13800', 'V'), since: true, when: PLATE}, zpct: {...num('8', '%'), since: true, when: PLATE},
      xr: {...num('10'), since: true, when: PLATE}, i0pct: {...num('0', '%'), since: true, when: PLATE}, p0pct: {...num('0', '%'), since: true, when: PLATE}, fn: {...num('60', 'Hz'), since: true, when: PLATE},
      lm: {...num('0.1', 'H'), when: {...when, ...ELEC}}, lm0: {...num('0', 'H'), since: true, when: {...when, phases: ['ABC']}}, rpar: {...num('1e8', 'Ω'), when: {...when, ...ELEC}}, ideal: {...txt('auto'), since: true, hidden: true},
      ...winding(1), ...winding(2), ...winding(3, {since: true, when: W3})}, check: equivalentPassiveCheck});
}
// ---- electrical sources ----
const dcStyle = {symbolStyle: {type: 'enum', options: ['dc-circle', 'battery'], default: 'dc-circle', since: true}};
const sineParams = (amp, value, unit) => ({[amp]: num(value, unit), f: num('60', 'Hz'), phase: num('0', '°'), offset: num('0', unit), ...sineStartParams()});
def('vdc', {prefix: 'V', cat: 'electrical', ports: E2(), params: {V: num('12', 'V'), ...dcStyle}, val: ['V', 'V']});
def('vsine', {prefix: 'VS', variants: AC_V, cat: 'electrical', ports: E2(), params: sineParams('Vpk', '311', 'V'), val: ['Vpk', 'V']});
def('idc', {prefix: 'IS', cat: 'electrical', ports: E2(), params: {I: num('1', 'A')}, val: ['I', 'A']});
def('isine', {prefix: 'ISA', variants: AC_I, cat: 'electrical', ports: E2(), params: sineParams('Ipk', '1', 'A'), val: ['Ipk', 'A']});
/** Three independent sources drawn side by side (phases 0, -120 and +120 degrees), not connected to each other: each has its two pins. */
const THREE = () => ['a', 'b', 'c'].flatMap((p, k) => [port('e', p, 0, 10 + 40 * k), port('e', p + 'n', 60, 10 + 40 * k)]);
// `view` = 'uni' (Etapa C3, port-profile.js): one grouped port `S` (b.e#ABC) and the common neutral `Sn` replace the six pins; the compiler ties an, bn and cn to Sn.
const UNI3 = () => [{id: 'S', kind: 'bundle', domain: bundleDomain('ABC').domain, offset: {x: 60, y: 30}}, port('e', 'Sn', 60, 70)];
const layout3p = (p) => ({W: 60, H: 100, ports: p.view === 'uni' ? UNI3() : THREE()});
def('vsine3p', {prefix: 'VS', variants: AC_V, cat: 'variant', W: 60, H: 100, ports: THREE(), layout: layout3p, portCarry: (b, a) => neutralCarry('vsine3p', b, a), params: {...sineParams('Vpk', '311', 'V'), ...VIEW}, val: ['Vpk', 'V']});
def('isine3p', {prefix: 'ISA', variants: AC_I, cat: 'variant', W: 60, H: 100, ports: THREE(), layout: layout3p, portCarry: (b, a) => neutralCarry('isine3p', b, a), params: {...sineParams('Ipk', '1', 'A'), ...VIEW}, val: ['Ipk', 'A']});
/** AC sources with external control: signal inputs for the amplitude, the frequency (Hz) and the phase (degrees; common to the three phases). A pin
 *  left open takes the value of the property. */
const control = (y) => [port('in', 'amp', 10, y), port('in', 'f', 30, y), port('in', 'ph', 50, y)];
const ctrlParams = (amp, value, unit) => ({[amp]: num(value, unit), f: num('60', 'Hz'), phase: num('0', '°'), offset: num('0', unit)});
def('vsinec', {prefix: 'VS', variants: AC_V, cat: 'variant', W: 60, H: 60, ports: [...E2(), ...control(60)], params: ctrlParams('Vpk', '311', 'V'), val: ['Vpk', 'V']});
def('isinec', {prefix: 'ISA', variants: AC_I, cat: 'variant', W: 60, H: 60, ports: [...E2(), ...control(60)], params: ctrlParams('Ipk', '1', 'A'), val: ['Ipk', 'A']});
def('vsine3pc', {prefix: 'VS', variants: AC_V, cat: 'variant', W: 60, H: 130, ports: [...THREE(), ...control(130)], params: ctrlParams('Vpk', '311', 'V'), val: ['Vpk', 'V']});
def('isine3pc', {prefix: 'ISA', variants: AC_I, cat: 'variant', W: 60, H: 130, ports: [...THREE(), ...control(130)], params: ctrlParams('Ipk', '1', 'A'), val: ['Ipk', 'A']});
/** Two-phase sources: two drawings (pins a, an, b, bn); the second phase lags the first by `shift` degrees (90 = alpha-beta, 120, 180). */
const TWO = () => ['a', 'b'].flatMap((p, k) => [port('e', p, 0, 10 + 40 * k), port('e', p + 'n', 60, 10 + 40 * k)]);
const SHIFT = {shift: {type: 'enum', options: ['90', '120', '180'], default: '90'}};
def('vsine2p', {prefix: 'VS', variants: AC_V, cat: 'variant', W: 60, H: 60, ports: TWO(), params: {...sineParams('Vpk', '311', 'V'), ...SHIFT}, val: ['Vpk', 'V']});
def('isine2p', {prefix: 'ISA', variants: AC_I, cat: 'variant', W: 60, H: 60, ports: TWO(), params: {...sineParams('Ipk', '1', 'A'), ...SHIFT}, val: ['Ipk', 'A']});
def('vsine2pc', {prefix: 'VS', variants: AC_V, cat: 'variant', W: 60, H: 90, ports: [...TWO(), ...control(90)], params: {...ctrlParams('Vpk', '311', 'V'), ...SHIFT}, val: ['Vpk', 'V']});
def('isine2pc', {prefix: 'ISA', variants: AC_I, cat: 'variant', W: 60, H: 90, ports: [...TWO(), ...control(90)], params: {...ctrlParams('Ipk', '1', 'A'), ...SHIFT}, val: ['Ipk', 'A']});
// Former sources, no longer in the palette (category `legacy`): kept so that saved files, netlists and text models still open and run.
def('vgnd', {prefix: 'VG', cat: 'legacy', W: 40, H: 50, ports: [port('e', 'p', 20, 0)], params: {V: num('12', 'V')}, val: ['V', 'V']});   // source between the pin and ground
def('vsine3', {prefix: 'VT', cat: 'legacy', W: 60, H: 60, ports: [port('e', 'a', 0, 10), port('e', 'b', 0, 30), port('e', 'c', 0, 50), port('e', 'n', 60, 30)],
  params: {Vll: num('380', 'V'), f: num('60', 'Hz'), phase: num('0', '°'), ...sineStartParams()}, val: ['Vll', 'V']});
// ---- power semiconductors ----
// Switch: one control input only (a signal). `pin` (default): the signal enters the pin g on top; `name`: no pin, the signal is written beside the
// drawing (as the controlled sources: a named meter or net label, which model.js connects to g). Same Ron / Roff as before. tdOn / tdOff: turn-on / turn-off
// delay of the command (default 0 s = none).
// Contacts: normally open (`switch`), normally closed (`switch_nc`: command 0 = closed) or changeover (`switch_spdt`: `p` common, `n` the normally open output,
// `q` the normally closed one), chosen in the properties. Same Ron / Roff and command for all; tdOn / tdOff = delay to close / to open a contact.
const CONTACTS = {...family('contacts', [['no', 'switch', 'variant.switch.no'], ['nc', 'switch_nc', 'variant.switch.nc'], ['spdt', 'switch_spdt', 'variant.switch.spdt']]), byId: true};
// NO and NC have 1 to 4 poles (up to three phases and neutral): pole 1 is p / n, the others p2 / n2 ... 40 px apart. One command works all of them, or (`poleControl` = vector) the pin g is a
// vector with one command per pole. `opening` = zero: each pole opens at the next zero of its own current (switchBank, model.js).
// `symbolStyle` = timed: a breaker with its own command, state `contact0` and change instants `tFlip` / `tBack` (< 0 = never).
// `view` = 'uni' (port-profile.js), with three or four poles: grouped ports `P` and `Q` and, with four, the neutral pole `Pn` / `Qn`.
export const SWITCH_POLES = Object.freeze(['1', '2', '3', '4']);
const polePorts = (poles) => Array.from({length: Number(poles) - 1}, (_, k) => [port('e', `p${k + 2}`, 0, 60 + 40 * k), port('e', `n${k + 2}`, 60, 60 + 40 * k)]).flat();
const poleSwitch = (type, cat) => {
  const lay = (p) => {
    const n = Number(p.poles ?? 1), command = controlledStyle(p) === 'name' || timedSwitch(p) ? [] : [port('in', 'g', 30, 0)], g = (id, x) => groupPort(p, id, x, 20);
    if (p.view === 'uni' && n >= 3) return {W: 60, H: 40 * (n - 2), ports: [g('P', 0), g('Q', 60), ...command, ...(n === 4 ? [port('e', 'Pn', 0, 60), port('e', 'Qn', 60, 60)] : [])]};
    const there = switchPoles(p), pin = (q) => (q.id.length > 1 ? Number(q.id.slice(1)) - 1 : 0);
    return {W: 60, H: 40 * n, ports: [...E2().filter((q) => there.includes(pin(q))), ...command, ...polePorts(n).filter((q) => there.includes(pin(q)))]};
  };
  def(type, {prefix: 'SW', variants: CONTACTS, cat, layout: lay, ...lay({poles: '1'}), portCarry: (b, a) => neutralCarry(type, b, a), params: {...switchParams(SWITCH_STYLES), contact0: {type: 'enum', options: ['closed', 'open'], default: 'closed', since: true, when: {symbolStyle: ['timed']}}, tFlip: {...num('-1', 's'), since: true, when: {symbolStyle: ['timed']}}, tBack: {...num('-1', 's'), since: true, when: {symbolStyle: ['timed']}},
    poles: {type: 'enum', options: [...SWITCH_POLES], default: '1', since: true}, phases: {...PHASES.phases, when: {poles: ['3', '4']}},
    poleControl: {type: 'enum', options: ['common', 'vector'], default: 'common', since: true, when: {poles: ['2', '3', '4'], symbolStyle: ['pin', 'name']}}, opening: {type: 'enum', options: ['immediate', 'zero'], default: 'immediate', since: true},
    flowState: {type: 'enum', options: ['auto', 'closed', 'open'], default: 'auto', since: true}, ...VIEW},
    check: (p) => validateControlledParams(p, {measures: false})});
};
const ANALYSIS_SWITCH = {analysisSwitch: {type: 'boolean', default: false, since: true}};   // records the command (0 / 1) at its change instants: `analysis_<id>_switch`
const switchParams = (styles = CONTROLLED_STYLES) => ({...ANALYSIS_SWITCH, Ron: num('1e-3', 'Ω'), Roff: num('1e7', 'Ω'), tdOn: {...num('0', 's'), since: true}, tdOff: {...num('0', 's'), since: true}, symbolStyle: {type: 'enum', options: styles, default: CONTROLLED_STYLES[0], since: true},
  signal: {type: 'string', default: '', since: true, when: {symbolStyle: CONTROLLED_PARAM_STYLES.signal}, suggest: fastsimSignalChoices}});
const contactSwitch = (type, cat, W, H, pins, gate, extra = []) => def(type, {prefix: 'SW', variants: CONTACTS, cat, W, H,
  layout: (p0) => ({W, H, ports: controlledStyle(p0) === 'name' ? [...pins(), ...extra] : [...pins(), gate(), ...extra]}),
  ports: [...pins(), gate(), ...extra], params: switchParams(), check: (p) => validateControlledParams(p, {measures: false})});
poleSwitch('switch', 'electrical');
poleSwitch('switch_nc', 'variant');
contactSwitch('switch_spdt', 'variant', 60, 60, () => [port('e', 'p', 0, 30), port('e', 'n', 60, 50)], () => port('in', 'g', 30, 0), [port('e', 'q', 60, 10)]);
/** Model level of the semiconductors (docs/FAST-SIM.md section 8): 1 = Ideal (no voltage, no resistance, no losses; the parameters of level 2 are hidden), 2 = Basic (the parameters below). */
const LEVELS = ['basic', 'ideal'];
const levelParam = () => ({type: 'enum', options: LEVELS, default: 'basic', since: true});
/** Parameters that only mean something at level 2 (basic): they hide when the level is ideal. */
const atBasic = (params) => Object.fromEntries(Object.entries(params).map(([k, spec]) => [k, {...spec, when: {...spec.when, level: ['basic']}}]));
// Op-amp (levels 1 and 2 only; no saturation at the rails): out = Aol (+ − −). Level 1 = ideal (Aol 1e6, no pole, no output resistance); level 2 = basic
// (Aol, a single pole at GBW / Aol and Rout). Pins: + (p), − (n), o (output, referred to ground).
def('opamp', {prefix: 'OA', cat: 'electrical', W: 60, H: 40, ports: [port('e', 'p', 0, 10), port('e', 'n', 0, 30), port('e', 'o', 60, 20)],
  params: {level: {type: 'enum', options: LEVELS, default: 'ideal', since: true},
    ...atBasic({gain: num('1e5', 'V/V'), gbw: num('1e6', 'Hz'), rout: num('50', 'Ω')})}});
/** Temperature feedback (docs/FAST-SIM.md section 8): all optional, 0 = no dependence; `since`: files saved before take the default. */
// Replaced at level 2 by the values at two temperatures (T1, T2; below): the old coefficients stay valid in saved files (the engine still reads them) but are never shown
// (`when` never matches).
const THERMAL_FB = Object.fromEntries([['alphaR', '0', '1/K'], ['kVce0', '0', 'V/K'], ['kVf', '0', 'V/K'], ['alphaE', '0', '1/K'], ['Tref', '25', '°C']].map(([k, d, u]) => [k, {...num(d, u), since: true, when: {level: ['legacy']}}]));
/**
 * Second temperature of level 2 (docs/FAST-SIM.md section 8): the parameters above are the values at T1; `T2` (empty = no variation with the temperature) and the
 * values `<name>_2` are those at T2, interpolated (and extrapolated) linearly with the junction temperature. `bOn`, `bOff`, `bRr`: current exponent of each energy.
 * `second`: the values at T2, [name, default, unit].
 */
const atTwoTemperatures = (second, exponents = ['bOn', 'bOff', 'bRr']) => atBasic({T1: {...num('25', '°C'), when: ONLY_THERMAL}, T2: {type: 'string', default: '', since: true, when: ONLY_THERMAL},
  ...Object.fromEntries(second.map(([k, d, u]) => [k + '_2', {...num(d, u), since: true, when: ONLY_THERMAL}])),
  ...Object.fromEntries(exponents.map((k) => [k, {...num('1', ''), since: true}]))});
/**
 * How the junction is connected to the thermal network (docs/FAST-SIM.md section 8), independent of the model level: `pin` (default, as before: the pin j on the
 * symbol), `label` (no pin; the thermal net is written as `thermalNet`, like a label) or `none` (no thermal dynamics).
 */
const THERMAL = ['pin', 'label', 'none'];
const thermalLayout = (base) => (p0) => ({W: 60, H: 60, ports: p0?.thermal === 'pin' || p0?.thermal === undefined ? [...base, port('th', 'j', 60, 30)] : base});
const thermalParams = () => ({thermal: {type: 'enum', options: THERMAL, default: 'pin', since: true}, thermalNet: {type: 'string', default: '', since: true, when: {thermal: ['label']}}});
const ONLY_THERMAL = {thermal: ['pin', 'label']};
// Recording of the switch's own results, only with the thermal model (pin or label): `<id>.Ploss` (loss power) and `<id>.Tj` (junction temperature) are stored only when asked for
// (like the `measure` option of the other components), so that the run keeps in memory what is used.
const MEASURE_LOSSES = {measureP: {type: 'boolean', default: false, since: true, when: ONLY_THERMAL}, measureTj: {type: 'boolean', default: false, since: true, when: ONLY_THERMAL}};
// Diode: its own thermal connection (default `none`: no pin, no losses, as before). With `pin` / `label` the junction heats with the conduction (Vf·i + Ron·i²)
// and the reverse-recovery energy Err; the values at two temperatures work as in the transistors (docs/FAST-SIM.md section 8).
const diodeThermalLayout = (p0) => ({W: 60, H: 40, ports: p0?.thermal === 'pin' ? [...E2('a', 'k'), port('th', 'j', 30, 40)] : E2('a', 'k')});
def('diode', {prefix: 'D', levels: DIODE_CURVE_LEVELS, cat: 'electrical', W: 60, H: 40, layout: diodeThermalLayout, ports: E2('a', 'k'),
  params: {level: levelParam(), thermal: {type: 'enum', options: THERMAL, default: 'none', since: true}, thermalNet: {type: 'string', default: '', since: true, when: {thermal: ['label']}},
    ...atBasic({Ron: num('10e-3', 'Ω'), Roff: num('1e7', 'Ω'), Vf: num('0.7', 'V'),
      Err: {...num('1e-4', 'J'), since: true, when: ONLY_THERMAL}, Vref: {...num('400', 'V'), since: true, when: ONLY_THERMAL}, Iref: {...num('20', 'A'), since: true, when: ONLY_THERMAL},
      Rth_jc: {...num('1', 'K/W'), since: true, when: ONLY_THERMAL}, Cth_j: {...num('0', 'J/K'), since: true, when: ONLY_THERMAL}, Tj0: {...num('25', '°C'), since: true, when: ONLY_THERMAL}, ...MEASURE_LOSSES}),
    ...atTwoTemperatures([['Vf', '0.6', 'V'], ['Ron', '15e-3', 'Ω'], ['Err', '1.5e-4', 'J']], ['bRr']),
    // Same symbol styles as the EEVL Spice diode (icons in the inspector); only the drawing changes, never the model. The Spice 'automatic' style (zener when BV > 0) has no meaning here.
    symbolStyle: {type: 'enum', options: DIODE_STYLES, default: DIODE_STYLES[0], since: true}}});
def('igbt', {prefix: 'Q', cat: 'electrical', W: 60, H: 60, layout: thermalLayout([port('e', 'c', 30, 0), port('e', 'e', 30, 60), port('in', 'g', 0, 30)]),
  ports: [port('e', 'c', 30, 0), port('e', 'e', 30, 60), port('in', 'g', 0, 30), port('th', 'j', 60, 30)],
  params: withDiodeOnly({level: levelParam(), ...ANALYSIS_SWITCH, ...thermalParams(), ...atBasic({Ron: num('1e-3', 'Ω'), Roff: num('1e7', 'Ω'), Vce0: num('1', 'V'), rce: num('8e-3', 'Ω'), Vf: num('1', 'V'), rf: num('5e-3', 'Ω'),
    Eon: num('2.5e-3', 'J'), Eoff: num('1.5e-3', 'J'), Err: num('1e-3', 'J'), Vref: num('600', 'V'), Iref: num('50', 'A'), Rth_jc: {...num('0.3', 'K/W'), when: ONLY_THERMAL},
    Cth_j: {...num('0', 'J/K'), when: ONLY_THERMAL}, Tj0: {...num('25', '°C'), when: ONLY_THERMAL}, ...MEASURE_LOSSES}),
    ...atTwoTemperatures([['Vce0', '0.9', 'V'], ['rce', '12e-3', 'Ω'], ['Vf', '0.9', 'V'], ['rf', '8e-3', 'Ω'], ['Eon', '3.5e-3', 'J'], ['Eoff', '2.2e-3', 'J'], ['Err', '1.6e-3', 'J']]), ...THERMAL_FB, symbolStyle: {type: 'enum', options: TRANSISTOR_STYLES, default: TRANSISTOR_STYLES[0], since: true}})});
def('mosfet', {prefix: 'MQ', cat: 'electrical', W: 60, H: 60, layout: thermalLayout([port('e', 'd', 30, 0), port('e', 's', 30, 60), port('in', 'g', 0, 30)]),
  ports: [port('e', 'd', 30, 0), port('e', 's', 30, 60), port('in', 'g', 0, 30), port('th', 'j', 60, 30)],
  params: {level: levelParam(), ...ANALYSIS_SWITCH, ...thermalParams(), ...atBasic({Ron: num('10e-3', 'Ω'), Roff: num('1e7', 'Ω'), Vf: num('0.8', 'V'), rf: num('5e-3', 'Ω'),
    Eon: num('100e-6', 'J'), Eoff: num('60e-6', 'J'), Err: num('20e-6', 'J'), Vref: num('400', 'V'), Iref: num('20', 'A'), Rth_jc: {...num('0.5', 'K/W'), when: ONLY_THERMAL},
    Cth_j: {...num('0', 'J/K'), when: ONLY_THERMAL}, Tj0: {...num('25', '°C'), when: ONLY_THERMAL}, ...MEASURE_LOSSES}),
    ...atTwoTemperatures([['Ron', '18e-3', 'Ω'], ['Vf', '0.7', 'V'], ['rf', '8e-3', 'Ω'], ['Eon', '150e-6', 'J'], ['Eoff', '90e-6', 'J'], ['Err', '30e-6', 'J']]), ...THERMAL_FB}});
def('thyristor', {prefix: 'TH', cat: 'electrical', ports: [...E2('a', 'k'), port('in', 'g', 50, 40)], params: {Ron: num('1e-3', 'Ω'), Roff: num('1e7', 'Ω'), Vf: num('1', 'V'), Ih: num('0.01', 'A'), initialState: {type: 'enum', options: ['off', 'on'], default: 'off', since: true}}});
// ---- machines ----
// `view` = 'uni' (Etapa C3, port-profile.js): the three stator terminals become one grouped port `S` (b.e#ABC) at the middle one; shaft, theta and field stay where they are.
const UNI_S = () => ({id: 'S', kind: 'bundle', domain: bundleDomain('ABC').domain, offset: {x: 0, y: 30}});
const machineLayout = (conv) => (p) => ({W: 60, H: 60, ports: p.view === 'uni' ? conv.map((q) => (q.id === 'a' ? UNI_S() : q)).filter((q) => q.id !== 'b' && q.id !== 'c') : conv});
const IM_PORTS = [port('e', 'a', 0, 10), port('e', 'b', 0, 30), port('e', 'c', 0, 50), port('m', 'shaft', 60, 30)];
def('induction_motor', {prefix: 'M', cat: 'machines', W: 60, H: 60, ports: IM_PORTS, layout: machineLayout(IM_PORTS),
  params: {...VIEW, Rs: num('0.5', 'Ω'), Rr: num('0.4', 'Ω'), Ls: num('2e-3', 'H'), Lr: num('2e-3', 'H'), Lm: num('60e-3', 'H'), p: intTxt('2', 1), J: num('0.05', 'kg·m²'), B: num('0.005', 'N·m·s/rad'), Rc: {...num('0', 'Ω'), since: true}, flowPm: {...num('0', 'W'), since: true}}});   // Rc = 0: no iron loss; flowPm: shaft power in the SEP power flow
def('dc_machine', {prefix: 'MD', cat: 'machines', W: 60, H: 60, ports: [port('e', 'a', 0, 10), port('e', 'b', 0, 50), port('m', 'shaft', 60, 30)],
  params: {Ra: num('0.5', 'Ω'), La: num('5e-3', 'H'), k: num('0.5', 'V·s/rad'), J: num('0.01', 'kg·m²'), B: num('1e-3', 'N·m·s/rad'), w0: num('0', 'rad/s')}});
// ---- photovoltaic generator (docs/FAST-SIM.md): the module datasheet of the photovoltaic app (docs/PHOTOVOLTAIC.md), one of its two models, an array of Ns x Np modules.
// The terminal is a nonlinear resistor i(v) = -I_pv(v) that generates current out of p. Default values: an illustrative 540 W-class 72-cell module (not a product).
const pvParams = () => ({pvModel: {type: 'enum', options: ['desoto', 'iec'], default: 'desoto'}, Voc: num('49.5', 'V'), Isc: num('13.9', 'A'), Vmp: num('41.5', 'V'), Imp: num('13', 'A'),
  alpha: num('0.045', '%/°C'), beta: num('-0.275', '%/°C'), cells: intTxt('72', 1, 300), Ns: intTxt('1', 1, 100), Np: intTxt('1', 1, 100), Rd: {...num('1', 'Ω'), when: {pvModel: ['iec']}}});
const PV_PORTS = [port('e', 'p', 20, 0), port('e', 'n', 20, 80)];
def('pv_generator', {prefix: 'PV', variants: PV_SOURCE, cat: 'machines', W: 40, H: 80, ports: PV_PORTS, params: {...pvParams(), G: num('1000', 'W/m²'), T: num('25', '°C')}});
def('pv_generatorc', {prefix: 'PV', variants: PV_SOURCE, cat: 'variant', W: 40, H: 80, ports: [...PV_PORTS, port('in', 'G', 0, 40), port('in', 'T', 0, 60)], params: pvParams()});
// Constant-power load / generator: one palette item (drawn as the DC one); DC, single-phase AC and three-phase AC are picked by icon in the properties. The wires follow the
// pin with the same role: the terminals in order (p / a, n / an / b, c) and the signal pins by their own id (P, theta...). Each kind keeps its own type, so saved files need no migration.
const CPL_ROLE = {p: 'e1', a: 'e1', n: 'e2', an: 'e2', b: 'e2', c: 'e3'};
const CPL = {...family('kind', [['dc', 'cpl_dc', 'variant.cpl.dc'], ['ac1', 'cpl_ac1', 'variant.cpl.ac1'], ['ac3', 'cpl_ac3', 'variant.cpl.ac3']]), role: (id) => CPL_ROLE[id] ?? id};
// Constant-power load / generator, DC (docs/FASTSIM-PLANO-MELHORIAS.md, Item 3): vertical, `p` on top and `n` below; `pdir` = load (absorbs) | gen (delivers), P and Imax are magnitudes;
// with `extP` the power comes from the signal pin `P` (left, W, any sign: a negative value reverses the configured direction) and the field `P` is disabled.
function cplDcLayout(p) {
  return {W: 40, H: 80, ports: [port('e', 'p', 20, 0), port('e', 'n', 20, 80), ...(p.extP === true || p.extP === 'true' ? [port('in', 'P', 0, 40)] : [])]};
}
{
  const params = {
    pdir: {type: 'enum', options: ['load', 'gen'], default: 'load', since: true},
    extP: {type: 'boolean', default: false, since: true},
    P: {...num('1000', 'W'), since: true, when: {extP: [false]}},
    Imax: {...num('50', 'A'), since: true},
    Vmax: {...num('48', 'V'), since: true},
    Vmin: {...num('1', 'V'), since: true},
    vneg: {type: 'enum', options: ['block', 'cc'], default: 'block', since: true, when: {pdir: ['gen']}},
    startup: {type: 'enum', options: ['cc', 'soft'], default: 'cc', since: true, when: {pdir: ['gen']}},
  };
  const first = cplDcLayout(Object.fromEntries(Object.entries(params).map(([k, v]) => [k, v.default])));
  def('cpl_dc', {prefix: 'CP', variants: CPL, cat: 'machines', layout: cplDcLayout, W: first.W, H: first.H, ports: first.ports, params, val: ['P', 'W']});
}
// Constant-power load / generator, three-phase three-wire AC (Item 3): terminals a, b, c on the right; signal inputs on the left, from the top: `theta` (rad, external and
// always required: any synchronization algorithm), then `P`, `Q` or `FP` when their "external control" boxes are on and the reference form uses them. `pqmode` = pq | pf | ponly | qonly.
// The component is expanded before compiling (`expandCplAc`): two line voltmeters, the core block `cpl_ac3_core` and three controlled current sources in delta.
const on = (v) => v === true || v === 'true';
function cplAc3Layout(p) {
  const wye = loadWye(p), ins = cplAc3Inputs(p), H = Math.max(wye ? 180 : 140, 60 + 30 * ins.length);
  // Grouped profile without any signal input (`angle` = int, no external control): the load of a one-line diagram, an arrow hanging from the port `S`; the neutral `Sn` of a star on its side.
  if (p.view === 'uni' && !ins.length) return {W: 40, H: 60, ports: [groupPort(p, 'S', 20, 0, {side: 't'}), ...(wye ? [port('e', 'Sn', 40, 40)] : [])]};
  // `view` = 'uni' (Etapa C3, port-profile.js): the three terminals become the grouped port `S` (b.e#ABC) at the middle one; the signal inputs stay.
  const terminals = p.view === 'uni' ? [groupPort(p, 'S', 80, 70), ...(wye ? [port('e', 'Sn', 80, 150)] : [])] : presentPins(p, ['a', 'b', 'c'].map((id, k) => port('e', id, 80, 30 + 40 * k)));
  return {W: 80, H, ports: [...terminals, ...(wye && p.view !== 'uni' ? [port('e', 'n', 80, 150)] : []), ...ins.map((id, k) => port('in', id, 0, 30 + 30 * k))]};
}
// ZIP load model (fastsim/zip.js, Etapa Z1): P = P0·(zp·v² + ip·v + pp), Q = Q0·(zq·v² + iq·v + pq), v = V/V0 (V0 = peak phase voltage); the rest of zp + ip (zq + iq) is constant power.
const ZIP_PARAMS = {
  loadModel: {type: 'enum', options: ['constant-power', 'zip'], default: 'constant-power', since: true},
  V0: {...num('311', 'V'), since: true, when: {loadModel: ['zip']}},
  zp: {...num('0'), since: true, when: {loadModel: ['zip']}}, ip: {...num('0'), since: true, when: {loadModel: ['zip']}},
  zq: {...num('0'), since: true, when: {loadModel: ['zip']}}, iq: {...num('0'), since: true, when: {loadModel: ['zip']}},
};
const CPL_AC3_PARAMS = {
  ...VIEW, ...PHASES,
  pqmode: {type: 'enum', options: ['pq', 'pf', 'ponly', 'qonly'], default: 'pq', since: true},
  pdir: {type: 'enum', options: ['load', 'gen'], default: 'load', since: true, when: {pqmode: ['pq', 'pf', 'ponly']}},
  qdir: {type: 'enum', options: ['ind', 'cap'], default: 'ind', since: true, when: {pqmode: ['pq', 'pf', 'qonly']}},
  extP: {type: 'boolean', default: false, since: true, when: {pqmode: ['pq', 'pf', 'ponly'], conn: ['delta'], perphase: [false], phases: ['ABC']}},
  P: {...num('3000', 'W'), since: true, when: {pqmode: ['pq', 'pf', 'ponly'], extP: [false]}},
  extQ: {type: 'boolean', default: false, since: true, when: {pqmode: ['pq', 'qonly'], conn: ['delta'], perphase: [false], phases: ['ABC']}},
  Q: {...num('1000', 'var'), since: true, when: {pqmode: ['pq', 'qonly'], extQ: [false]}},
  extFP: {type: 'boolean', default: false, since: true, when: {pqmode: ['pf'], conn: ['delta'], perphase: [false], phases: ['ABC']}},
  FP: {...num('0.9'), since: true, when: {pqmode: ['pf'], extFP: [false]}},
  Imax: {...num('10', 'A'), since: true},
  Slim: {...num('', 'VA'), since: true},
  Vmin: {...num('10', 'V'), since: true},
  priority: {type: 'enum', options: ['auto', 'P', 'Q', 'FP'], default: 'auto', since: true, when: {pqmode: ['pq', 'pf']}},
  // `angle` = ext: the angle of phase a comes from the pin `theta` (a PLL or a ramp); int: no pin, the load follows the angle of the measured voltage itself (cpl-ac.js)
  // `Vn` (int): rated line voltage; reference of the ZIP model and of the resistance that the load is outside the fundamental
  angle: {type: 'enum', options: ['ext', 'int'], default: 'ext', since: true},
  Vn: {...num('13800', 'V'), since: true, when: {angle: ['int']}},
  pqform: {type: 'enum', options: ['aligned', 'exact'], default: 'aligned', since: true, when: {angle: ['ext']}},
  f: {...num('60', 'Hz'), since: true},
  ...ZIP_PARAMS, V0: {...ZIP_PARAMS.V0, when: {loadModel: ['zip'], angle: ['ext']}},
  // Etapa Z2 (R4): `conn = 'Y'` = three single-phase loads between each phase and the neutral pin `n` (expandCplAc); `perphase` gives each phase its own P and Q (unbalanced loads).
  // In delta, `perphase` = three single-phase loads ab, bc and ca (Pa/Qa is the one between a and b). Neither has external P/Q/FP controls (a delta load without `perphase` keeps them).
  conn: {type: 'enum', options: ['delta', 'Y'], default: 'delta', since: true, when: {phases: ['ABC', 'AB', 'BC', 'AC']}},
  perphase: {type: 'boolean', default: false, since: true},   // the per-phase fields follow the effective pqmode: P in pq, pf, ponly; Q in pq, qonly
  ...Object.fromEntries(['a', 'b', 'c'].flatMap((k) => [['P' + k, {...num('1000', 'W'), since: true, when: {perphase: [true], pqmode: ['pq', 'pf', 'ponly']}}], ['Q' + k, {...num('300', 'var'), since: true, when: {perphase: [true], pqmode: ['pq', 'qonly']}}]])),
};
{
  const first = cplAc3Layout(Object.fromEntries(Object.entries(CPL_AC3_PARAMS).map(([k, v]) => [k, v.default])));
  def('cpl_ac3', {prefix: 'CP', variants: CPL, cat: 'variant', layout: cplAc3Layout, W: first.W, H: first.H, ports: first.ports, params: CPL_AC3_PARAMS, val: ['pqmode', '']});
  const coreLayout = (p) => {
    const ins = ['vab', 'vbc', ...cplAc3Inputs(p)];
    return {W: 80, H: Math.max(100, 20 + 20 * ins.length), ports: [...ins.map((id, k) => port('in', id, 0, 20 + 20 * k)), ...['iab', 'ibc', 'ica'].map((id, k) => port('out', id, 80, 20 + 20 * k))]};
  };
  const c0 = coreLayout(Object.fromEntries(Object.entries(CPL_AC3_PARAMS).map(([k, v]) => [k, v.default])));
  def('cpl_ac3_core', {prefix: 'CPC', cat: 'variant', layout: coreLayout, W: c0.W, H: c0.H, ports: c0.ports, params: {...CPL_AC3_PARAMS, Slim: {...num('0', 'VA'), since: true}}});   // internal (expansion of cpl_ac3): 0 = no apparent-power limit
}
// Constant-power load / generator, single-phase AC (Item 3): terminals a, an on the right; inputs on the left: `theta` (rad, external and always required), `amp` (ampsrc = ext),
// `f` (extF, with ampsrc = internal) and then `P`, `Q`, `FP`. Expanded before compiling (`expandCplAc`): one voltmeter, the core block `cpl_ac1_core` and one controlled current source.
function cplAc1Layout(p) {
  const ins = cplAc1Inputs(p), H = Math.max(100, 40 + 30 * ins.length);
  return {W: 80, H, ports: [port('e', 'a', 80, 30), port('e', 'an', 80, H - 30), ...ins.map((id, k) => port('in', id, 0, 30 + 30 * k))]};
}
const CPL_AC1_PARAMS = {
  pqmode: CPL_AC3_PARAMS.pqmode, pdir: CPL_AC3_PARAMS.pdir, qdir: CPL_AC3_PARAMS.qdir, extP: {...CPL_AC3_PARAMS.extP, when: {pqmode: ['pq', 'pf', 'ponly']}}, P: {...CPL_AC3_PARAMS.P, ...num('1000', 'W'), since: true},
  extQ: {...CPL_AC3_PARAMS.extQ, when: {pqmode: ['pq', 'qonly']}}, Q: {...CPL_AC3_PARAMS.Q, ...num('500', 'var'), since: true}, extFP: {...CPL_AC3_PARAMS.extFP, when: {pqmode: ['pf']}}, FP: CPL_AC3_PARAMS.FP,
  Imax: {...num('10', 'A'), since: true}, Slim: CPL_AC3_PARAMS.Slim, Vmin: {...num('10', 'V'), since: true}, priority: CPL_AC3_PARAMS.priority,
  ampsrc: {type: 'enum', options: ['internal', 'ext', 'nominal'], default: 'internal', since: true},
  Vnom: {...num('311', 'V'), since: true, when: {ampsrc: ['nominal']}},
  extF: {type: 'boolean', default: false, since: true, when: {ampsrc: ['internal']}},
  f: {...num('60', 'Hz'), since: true, when: {ampsrc: ['internal']}},
  ...ZIP_PARAMS,
};
{
  const defaults = Object.fromEntries(Object.entries(CPL_AC1_PARAMS).map(([k, v]) => [k, v.default])), first = cplAc1Layout(defaults);
  def('cpl_ac1', {prefix: 'CP', variants: CPL, cat: 'variant', layout: cplAc1Layout, W: first.W, H: first.H, ports: first.ports, params: CPL_AC1_PARAMS, val: ['pqmode', '']});
  const coreLayout = (p) => {
    const ins = ['v', ...cplAc1Inputs(p)];
    return {W: 80, H: Math.max(100, 20 + 20 * ins.length), ports: [...ins.map((id, k) => port('in', id, 0, 20 + 20 * k)), port('out', 'i', 80, 20)]};
  };
  const c0 = coreLayout(defaults);
  def('cpl_ac1_core', {prefix: 'CPC', cat: 'variant', layout: coreLayout, W: c0.W, H: c0.H, ports: c0.ports, params: {...CPL_AC1_PARAMS, Slim: {...num('0', 'VA'), since: true}}});   // internal (expansion of cpl_ac1)
}
const PM_PORTS = [port('e', 'a', 0, 10), port('e', 'b', 0, 30), port('e', 'c', 0, 50), port('m', 'shaft', 60, 30), port('out', 'theta', 30, 60)];
def('pmsm', {prefix: 'MP', variants: SYNC, cat: 'machines', W: 60, H: 60, ports: PM_PORTS, layout: machineLayout(PM_PORTS),
  params: {...VIEW, Rs: num('0.5', 'Ω'), Ls: num('5e-3', 'H'), lambda: num('0.1', 'Wb'), p: intTxt('4', 1), theta0: num('0', '°'), J: num('0.01', 'kg·m²'), B: num('1e-3', 'N·m·s/rad'), w0: num('0', 'rad/s'),
    Ld: {...num('0', 'H'), since: true}, Lq: {...num('0', 'H'), since: true}, Rc: {...num('0', 'Ω'), since: true}, flowPm: {...num('0', 'W'), since: true}}});   // Ld/Lq = 0: use Ls; Rc = 0: no iron loss
// External field: the same stator, plus a field winding (f, fn) with resistance Rf, inductance Lf and mutual inductance Maf (peak, per stator phase) with the d axis.
// `lambda` (optional, 0 = none) adds permanent magnets to the field flux. First five ports as `pmsm` (the converter keeps wires by port index).
const WF_PORTS = [...PM_PORTS, port('e', 'f', 20, 0), port('e', 'fn', 40, 0)];
def('wfsm', {prefix: 'MP', variants: SYNC, cat: 'variant', W: 60, H: 60, ports: WF_PORTS, layout: machineLayout(WF_PORTS),
  params: {...VIEW, Rs: num('0.5', 'Ω'), Ls: num('5e-3', 'H'), Maf: num('0.08', 'H'), Rf: num('20', 'Ω'), Lf: num('3', 'H'), p: intTxt('2', 1), theta0: num('0', '°'), J: num('0.01', 'kg·m²'), B: num('1e-3', 'N·m·s/rad'), w0: num('0', 'rad/s'),
    lambda: {...num('0', 'Wb'), since: true}, Ld: {...num('0', 'H'), since: true}, Lq: {...num('0', 'H'), since: true}, Rc: {...num('0', 'Ω'), since: true}, flowPm: {...num('0', 'W'), since: true}, 
    // SEP power flow: the field current is given (`field`) or found so that the terminal bus keeps the line voltage `flowV` (`voltage`), within the delivered reactive power limits (blank = none)
    flowExc: {type: 'enum', options: ['field', 'voltage'], default: 'field', since: true}, flowIf: {...num('1.25', 'A'), since: true, when: {flowExc: ['field']}}, flowV: {...num('13800', 'V'), since: true, when: {flowExc: ['voltage']}},
    flowQmin: {...num('', 'var'), since: true, when: {flowExc: ['voltage']}}, flowQmax: {...num('', 'var'), since: true, when: {flowExc: ['voltage']}}}});   // lambda = 0: no magnets; Ld/Lq = 0: use Ls; Rc = 0: no iron loss
// ---- mechanical (rotational) ----
def('mech_ground', {prefix: 'MG', cat: 'mechanical', W: 40, H: 30, ports: [port('m', 'p', 20, 0)]});
def('inertia', {prefix: 'JM', cat: 'mechanical', W: 60, H: 40, ports: [port('m', 'p', 0, 20), port('m', 'p2', 60, 20)], params: {J: num('0.01', 'kg·m²'), w0: num('0', 'rad/s')}, val: ['J', 'kg·m²']});
// Viscous friction: a bearing on the shaft (casing grounded; `p` and `n` are the same shaft, one may be left open) or, as the other topology, a damper
// between two shafts (`friction`, the only one of older files; `n` open = grounded).
const FRICTION = family('mount', [['bearing', 'bearing', 'variant.friction.bearing'], ['between', 'friction', 'variant.friction.between']]);
def('bearing', {prefix: 'FR', variants: FRICTION, cat: 'mechanical', ports: E2('p', 'n', 'm'), params: {B: num('1e-3', 'N·m·s/rad')}, val: ['B', '']});
def('friction', {prefix: 'FR', variants: FRICTION, cat: 'variant', ports: E2('p', 'n', 'm'), params: {B: num('1e-3', 'N·m·s/rad')}, val: ['B', '']});
// External torque applied to a shaft (casing grounded; `p` and `p2` are the same shaft, either may be left open): positive `u` accelerates the shaft.
def('shaft_torque', {prefix: 'TQE', cat: 'mechanical', W: 60, H: 40, ports: [port('m', 'p', 60, 20), port('m', 'p2', 0, 20), port('in', 'u', 30, 0)], params: {gain: num('1', 'N·m')}, val: ['gain', '']});
def('torque_meter', {prefix: 'TQF', cat: 'mechanical', W: 60, H: 40, ports: [port('m', 'p', 0, 20), port('m', 'n', 60, 20), port('out', 'T', 30, 0)]});
// Ideal gearbox. `angle` is the topology (the name kept from the first version): two shafts in line or at 90 degrees (speed(p) = ratio x speed(n); `invert` = external
// gear pair), a three-shaft splitter (also speed(p) = ratio2 x speed(q)) or a planetary set / differential (p = sun, n = carrier, q = ring; rho = Zring / Zsun:
// w_p + rho w_q = (1 + rho) w_n). `B` = viscous friction on the shaft `p`.
{
  const lay = (p) => ({W: 60, H: 60, ports: [port('m', 'p', 0, 30), p.angle === '90' ? port('m', 'n', 30, 60) : port('m', 'n', 60, 30),
    ...(p.angle === 'planetary' || p.angle === 'split' ? [port('m', 'q', 30, 60)] : [])]});
  const PAIR = {angle: ['180', '90', 'split']};
  def('gearbox', {prefix: 'GB', cat: 'mechanical', gear: true, layout: lay, ...lay({angle: '180'}), params: {ratio: {...num('2', ''), when: PAIR}, B: {...num('0', 'N·m·s/rad'), since: true},
    angle: {type: 'enum', options: ['180', '90', 'planetary', 'split'], default: '180'}, invert: {type: 'enum', options: ['no', 'yes'], default: 'no', when: PAIR},
    ratio2: {...num('2', ''), since: true, when: {angle: ['split']}}, rho: {...num('2', ''), since: true, when: {angle: ['planetary']}}}, val: ['ratio', ':1']});
}
def('torque_source', {prefix: 'TQS', cat: 'legacy', ports: [...E2('p', 'n', 'm'), port('in', 'u', 30, 0)], params: {gain: num('1', 'N·m')}, val: ['gain', '']});
// Speed meter on the shaft (the far pin `p2` is the same shaft and may be left open), grounded on the other side; signal upwards.
def('speed_meter', {prefix: 'SPM', cat: 'mechanical', W: 60, H: 40, ports: [port('m', 'p', 0, 20), port('m', 'p2', 60, 20), port('out', 'w', 30, 0)]});
def('speed_sensor', {prefix: 'SPS', cat: 'legacy', ports: [port('m', 'p', 0, 20), port('out', 'w', 60, 20)]});
def('torque_sensor', {prefix: 'TQM', cat: 'legacy', ports: [...E2('p', 'n', 'm'), port('out', 'T', 30, 40)]});
// ---- thermal ----
def('thermal_ground', {prefix: 'TG', cat: 'thermal', W: 40, H: 30, ports: [port('th', 'p', 20, 0)]});
def('ambient', {prefix: 'AMB', cat: 'thermal', W: 40, H: 40, ports: [port('th', 'p', 20, 0)], params: {T: num('25', '°C')}, val: ['T', '°C']});
def('thermal_resistor', {prefix: 'RT', cat: 'thermal', ports: E2('p', 'n', 'th'), params: {R: num('1', 'K/W')}, val: ['R', 'K/W']});
def('thermal_capacitor', {prefix: 'CT', cat: 'thermal', W: 40, H: 40, ports: [port('th', 'p', 20, 0)], params: {C: num('10', 'J/K'), T0: num('25', '°C')}, val: ['C', 'J/K']});
def('heat_source', {prefix: 'HQS', cat: 'thermal', ports: [...E2('p', 'n', 'th'), port('in', 'u', 30, 0)], params: {gain: num('1', 'W')}, val: ['gain', 'W']});
def('heatsink', {prefix: 'HS', cat: 'thermal', W: 60, H: 50, ports: [port('th', 'p', 30, 0)], params: {Rth: num('0.1', 'K/W'), Cth: num('500', 'J/K'), Tamb: num('40', '°C')}, val: ['Rth', 'K/W']});
// Series heat-flow meter (not in the palette; the Probe uses it to record the heat flow `q` through a pin): `q` is the flow from p to n [W].
def('heat_meter', {prefix: 'HFM', cat: 'thermal', ports: [...E2('p', 'n', 'th'), port('out', 'q', 30, 40)]});
def('temp_sensor', {prefix: 'TSN', cat: 'thermal', ports: [port('th', 'p', 0, 20), port('out', 'T', 60, 20)]});
// ---- signal blocks ----
const block = (type, ins, outs, o = {}) => { const b = blockPorts(ins, outs, o.W ?? 80, o.centre); def(type, {...o, W: b.W, H: b.H, ports: b.ports}); };
block('constant', [], ['y'], {prefix: 'SRC', variants: SIGNAL, cat: 'io', params: {value: txt('1')}, val: ['value', '']});
block('step', [], ['y'], {prefix: 'SRC', variants: SIGNAL, cat: 'variant', params: {t0: num('0', 's'), before: txt('0'), after: txt('1')}});
block('sine', [], ['y'], {prefix: 'SRC', variants: SIGNAL, cat: 'variant', params: {amp: txt('1'), f: num('50', 'Hz'), phase: num('0', '°'), offset: txt('0'), ...sineStartParams()}});
block('ramp', [], ['y'], {prefix: 'SRC', variants: SIGNAL, cat: 'variant', params: {slope: txt('1'), t0: num('0', 's')}});
// The carrier is also listed in "logic and PWM" (where PWM is built), besides being a kind of the source block; `duty` chooses triangle (0.5) or sawtooth (1).
// `tickOut` adds the pin `tick` (C8c): a pulse of one step at the start of each period (the valley), also with duty 0 or 100 %; it is the origin of a triggered subsystem that runs once per PWM period.
dynBlock('carrier', (p) => ({ins: [], outs: ['y', ...(p.tickOut === true || p.tickOut === 'true' ? ['sync'] : [])]}), {prefix: 'SRC', variants: SIGNAL, cat: 'logic', params: {f: num('10e3', 'Hz'), min: txt('-1'), max: txt('1'), phase: num('0', '°'), duty: {...num('0.5', ''), since: true}, tickOut: {type: 'boolean', default: false, since: true, hidden: true}}, val: ['f', 'Hz']});
// As the SPICE pulse source: by frequency and duty cycle (a PWM signal) or by levels and times (PULSE).
const byTimes = (spec) => ({...spec, when: {timing: ['times']}}), byFreq = (spec) => ({...spec, when: {timing: ['freq']}});
block('pulse', [], ['y'], {prefix: 'SRC', variants: SIGNAL, cat: 'variant', params: {timing: {type: 'enum', options: ['freq', 'times'], default: 'freq'}, v1: txt('0'), v2: txt('1'), td: num('0', 's'),
  f: byFreq(num('10e3', 'Hz')), duty: byFreq(num('0.5', '')), tr: byTimes(num('0', 's')), tf: byTimes(num('0', 's')), pw: byTimes(num('5e-4', 's')), per: byTimes(num('1e-3', 's'))}});
block('points', [], ['y'], {prefix: 'SRC', variants: SIGNAL, cat: 'variant', params: {t: txt('[0 1e-3 2e-3]'), y: txt('[0 1 0]'), interp: {type: 'enum', options: ['linear', 'steps'], default: 'linear'}}});
block('random', [], ['y'], {prefix: 'SRC', variants: SIGNAL, cat: 'variant', params: {dist: {type: 'enum', options: ['gaussian', 'uniform'], default: 'gaussian'}, mean: {...num('0', ''), when: {dist: ['gaussian']}},
  sigma: {...num('1', ''), when: {dist: ['gaussian']}}, min: {...num('-1', ''), when: {dist: ['uniform']}}, max: {...num('1', ''), when: {dist: ['uniform']}}, period: num('1e-3', 's'), seed: num('1', '')}});
// Same graphic variants as the EEVL Spice blocks (block-symbols.js BLOCK_SYMBOL_STYLES): gain triangle | square, sum circle | box. Last in `params` (the first one is the positional value of the text model).
const blockStyle = (opts) => ({symbolStyle: {type: 'enum', options: opts, default: opts[0], since: true}});
{
  const layout = p => {
    const {W, H} = gainBoxSize(p);
    return {W, H, ports: [port('in', 'u', 0, H / 2), port('out', 'y', W, H / 2)]};
  };
  const base = layout({});
  def('gain', {prefix: 'G', cat: 'linear', sym: 'gain', ...base, layout,
    params: {K: txt('1'), ...blockStyle(['triangle', 'square']), cols: {...count(3, 3, 20), when: {symbolStyle: ['square']}}, rows: {...count(2, 2, 12), when: {symbolStyle: ['square']}}},
    val: ['K', ''], fitDisplay: fitGainDisplay,
    displayMaxWidth: p => p.symbolStyle === 'square' ? GAIN_MAX_LABEL_WIDTH : gainDisplayArea(p).width});
}
// Sum: five layouts (icons, `symbolStyle`): circle (2 inputs: left + below), circle-tb (2: above + below), circle3 (3: left, below, above), box (box with Σ,
// 4 or more inputs) and circle-sigma (FastSim only: ONE input with a vector, circle with Σ inside, y = the sum of its elements; same as over = elements).
// The layout defines the number of signs (inputs); choosing one or changing the signs keeps them linked (derive).
export const SUM_STYLES = Object.freeze(['circle', 'circle-tb', 'circle3', 'box', 'circle-sigma']);
/** Layout actually drawn / wired for a sum's parameters: over = elements is always the Σ circle; the others follow the number of signs. */
export function sumLayout(p) {
  if (p.over === 'elements') return 'circle-sigma';
  const n = signsCount(p);
  if (p.symbolStyle === 'box' || n > 3) return 'box';
  return circleStyleFor(p.symbolStyle, n);
}
function sumPorts(p) {
  const n = signsCount(p), lay = sumLayout(p), ins = seqIds('u', n);
  if (lay === 'box') return blockPorts(ins, ['y'], 60, true);
  // 60 x 60 frame, circle of diameter 30 (3 grid steps) centred on (30, 30): the pins stay on the 60 x 60 frame (leads of 15 px)
  const at = {circle: [[0, 30], [30, 60]], 'circle-tb': [[30, 0], [30, 60]], circle3: [[0, 30], [30, 60], [30, 0]], 'circle-sigma': [[0, 30]]}[lay];
  return {W: 60, H: 60, ports: [...ins.map((id, i) => port('in', id, ...at[i])), port('out', 'y', 60, 30)]};
}
const SUM_PARAMS = {signs: txt('+-'), over: {type: 'enum', options: ['ports', 'elements'], default: 'ports', since: true}, ...blockStyle(SUM_STYLES)};
{
  const first = sumPorts(Object.fromEntries(Object.entries(SUM_PARAMS).map(([k, s]) => [k, s.default])));
  def('sum', {prefix: 'SUM', cat: 'linear', centre: true, layout: sumPorts, W: first.W, H: first.H, ports: first.ports, params: SUM_PARAMS, val: ['signs', '']});
}
// Product and divide: rounded square or rectangle (never a circle), every lead one grid step (10 px). Layouts (icons, `symbolStyle`):
//  product: square (2 inputs: left + below), square3 (3: left, below, above), rect (rectangle, 2 or more inputs, all on the left side, the output on the right);
//  divide: square (N left, D below), rect (N and D both on the left). The layout of the product defines the number of inputs (derive); older files take the default.
export const PRODUCT_STYLES = Object.freeze(['square', 'square3', 'rect']);
export const DIVIDE_STYLES = Object.freeze(['square', 'rect']);
/** Layout actually drawn / wired for a product's parameters: 4 or more inputs are always the rectangle; 3 is square3 (or rect); 2 is square (or rect). */
export function productLayout(p) {
  const n = countOf(p, 'n');
  return n > 3 || p.symbolStyle === 'rect' ? 'rect' : n === 3 ? 'square3' : 'square';
}
/** Layout of a divide: the rectangle or (default, older files) the square. */
export const divideLayout = (p) => (p.symbolStyle === 'rect' ? 'rect' : 'square');
function productPorts(p) {
  const n = countOf(p, 'n'), lay = productLayout(p), ins = seqIds('u', n);
  if (lay === 'rect') { const H = Math.max(60, 20 * n + 20); return {W: 60, H, ports: [...ins.map((id, i) => port('in', id, 0, 20 + 20 * i)), port('out', 'y', 60, H / 2)]}; }
  const at = lay === 'square' ? [[0, 30], [30, 60]] : [[0, 30], [30, 60], [30, 0]];
  return {W: 60, H: 60, ports: [...ins.map((id, i) => port('in', id, ...at[i])), port('out', 'y', 60, 30)]};
}
const PRODUCT_PARAMS = {n: count(2, 2, MAXN), ...blockStyle(PRODUCT_STYLES)};
{
  const first = productPorts(Object.fromEntries(Object.entries(PRODUCT_PARAMS).map(([k, s]) => [k, s.default])));
  def('product', {prefix: 'PR', cat: 'math', centre: true, layout: productPorts, W: first.W, H: first.H, ports: first.ports, params: PRODUCT_PARAMS});
}
// Nonlinearity: one palette item (drawn as the saturation); the six kinds are chosen by icon in the properties (wires kept by pin id).
// `domain` of the stateful blocks that can run continuous (every solver step), discrete (Ts, or -1 = inherit) or automatic (discrete with the rate of the inputs when they share one)
const DOMAIN_AUTO = {type: 'enum', options: ['continuous', 'discrete', 'auto'], default: 'continuous', segmented: true, since: true};
const DISC = {domain: DOMAIN_AUTO, Ts: {...num('1e-4', 's'), when: {domain: ['discrete']}}, offset: {...OFFSET, when: {domain: ['discrete']}}};
const NONLINEAR = {...family('nonlinear', [...['saturation', 'dynamic_saturation', 'rate_limiter'].map((t) => [t, t, 'variant.limiter.' + t]),
  ...['deadzone', 'relay', 'backlash'].map((t) => [t, t, 'variant.nonlinear.' + t])]), byId: true};
block('saturation', ['u'], ['y'], {prefix: 'NLN', variants: NONLINEAR, cat: 'math', params: {lower: txt('-1'), upper: txt('1')}});
// Transport delay e^{-s tau}: circular buffer at the simulation step (blocks.js, tdelay).
block('tdelay', ['u'], ['y'], {prefix: 'TD', cat: 'math', params: {tau: txt('1e-3'), x0: txt('0')}, val: ['tau', 's']});
block('dynamic_saturation', ['u', 'up', 'lo'], ['y'], {prefix: 'NLN', variants: NONLINEAR, cat: 'variant'});
block('rate_limiter', ['u'], ['y'], {prefix: 'NLN', variants: NONLINEAR, cat: 'variant', params: {rising: txt('1e3'), falling: txt('-1e3'), y0: txt('0'), domain: DOMAIN_AUTO, Ts: {...num('1e-4', 's'), when: {domain: ['discrete']}}, offset: {...OFFSET, when: {domain: ['discrete']}}}});
block('deadzone', ['u'], ['y'], {prefix: 'NLN', variants: NONLINEAR, cat: 'variant', params: {start: txt('-0.5'), end: txt('0.5')}});
block('relay', ['u'], ['y'], {prefix: 'NLN', variants: NONLINEAR, cat: 'variant', params: {on: txt('0.5'), off: txt('-0.5'), yon: txt('1'), yoff: txt('0'), y0: txt('0'), ...DISC}});
block('backlash', ['u'], ['y'], {prefix: 'NLN', variants: NONLINEAR, cat: 'variant', params: {width: txt('0.2'), y0: txt('0'), ...DISC}});
// Time domain of the measurement blocks (rms_mean, power_meter, power_split, harmonic_meter, pll), chosen like the domain of tf / ss / integrator / nlss:
// continuous (default) = they read the input at every simulation step, as before; discrete = they read it only every Ts (the calculation of a digital processor)
// and hold the reading; Ts = -1 inherits the period of the block before (the Herdar box of the inspector). `domain` never reaches the engine (measureToEngine):
// only domain = discrete keeps Ts (a netlist or text model writes domain='discrete' too). The voltmeter and the ammeter stay raw continuous measurements.
// blocks.js, sampledMeasure.
const MEASURE_DISCRETE = {when: {domain: ['discrete']}};
const MEASURE_TS = {domain: {type: 'enum', options: ['continuous', 'discrete'], default: 'continuous', since: true, segmented: true}, Ts: {...num('1e-4', 's'), since: true, ...MEASURE_DISCRETE}, offset: {...OFFSET, since: true, ...MEASURE_DISCRETE}};
// ---- rms_mean (valor eficaz / média): component of the "Medidas elétricas" category (FastSim only). `method` picks the estimator (core/spectrum.js windows, docs/FAST-SIM.md):
// window (10 cycles of f1, 12 at 60 Hz; default), fullcycle / halfcycle (moving window on a circular buffer, every step or sampled every Ts), lowpass (time constant `tau`, 1st or 2nd order).
const RMS_METHOD_IDS = ['window', 'fullcycle', 'halfcycle', 'lowpass'];
const WINDOWED = ['window', 'fullcycle', 'halfcycle'];
// `outputs` chooses the pins: both (default; files saved before it have both), only the RMS value or only the mean. Switching between the two single ones moves the wire (portCarry).
dynBlock('rms_mean', (p) => ({ins: ['u'], outs: rmsMeanOutputs(p)}), {prefix: 'RMS', cat: 'measures', W: 90, portCarry: rmsMeanPortCarry, params: {
  outputs: {type: 'enum', options: [...RMS_MEAN_CHOICES], default: 'both', since: true},
  method: {type: 'enum', options: RMS_METHOD_IDS, default: 'window'},
  f1: {...num('60', 'Hz'), when: {method: WINDOWED}},
  window: {...num('0', 's'), when: {method: ['window']}},
  tau: {...num('0.05', 's'), when: {method: ['lowpass']}},
  order: {type: 'enum', options: ['1', '2'], default: '1', when: {method: ['lowpass']}},
  // Ts in every method (MEASURE_TS). fullcycle / halfcycle with Ts > 0: N = T/Ts samples in the circular buffer (discrete moving average); window and lowpass:
  // the same calculation on the samples taken every Ts (blocks.js, sampledMeasure)
  ...MEASURE_TS,
}});
// ---- power_meter (medidor de potência, WM): component of the "Medidas elétricas" category (FastSim only; the Spice gets no component). `input` picks 4 electrical pins
// (current in series ip/in, voltage in parallel vp/vn, like a wattmeter; the model expands it into an ammeter and a voltmeter: fastsim/meter-expand.js) or two signals `v`
// and `i`. `mode` ac | dc (in DC there are no Q, S, FP, cos φ, f1, harmonics or Q methods). Outputs are chosen by the `show_<output>` check boxes; every output is also
// recorded as the signal `<meter>_<output>`. Window: 200 ms by default (10 cycles at 50 Hz, 12 at 60 Hz), `cycles` or `window` seconds. docs/FAST-SIM.md, "Medidas elétricas".
const PM_AC = {when: {mode: ['ac']}};
const POWER_METER_SHOW_WHEN = {Q: PM_AC, S: PM_AC, FP: PM_AC, cosphi: PM_AC, Vrms: PM_AC, Irms: PM_AC, Vmean: {when: {mode: ['dc']}}, Imean: {when: {mode: ['dc']}}};
const powerMeterLayout = (p) => meterBoxLayout(powerMeterOutputs(p), p);
const powerSplitLayout = (p) => meterBoxLayout(powerSplitOutputs(p), p);
function meterBoxLayout(outs, p) {
  const W = 100, H = Math.max(100, 60 + 20 * outs.length);
  const ins = powerMeterInput(p) === 'electrical' ? [port('e', 'ip', 0, 20), port('e', 'in', W, 20), port('e', 'vp', 30, H), port('e', 'vn', 70, H)] : [port('in', 'v', 0, 40), port('in', 'i', 0, 60)];
  return {W, H, ports: [...ins, ...outs.map((id, k) => port('out', id, W, 40 + 20 * k))]};
}
{
  const allOutputs = [...new Set([...POWER_METER_OUTPUTS.ac, ...POWER_METER_OUTPUTS.dc])];
  const params = {
    input: {type: 'enum', options: ['electrical', 'signals'], default: 'electrical', since: true},
    mode: {type: 'enum', options: ['ac', 'dc'], default: 'ac', since: true},
    f1: {...num('60', 'Hz'), since: true, ...PM_AC},
    cycles: {...intTxt('0', 0, 1000), since: true, ...PM_AC},
    window: {...num('0', 's'), since: true},
    method: {type: 'enum', options: ['ieee1459', 'budeanu', 'fryze'], default: 'ieee1459', since: true, ...PM_AC},
    hmax: {...intTxt('50', 1, 200), since: true, ...PM_AC},
    unit: {type: 'enum', options: ['Wh', 'J', 'kWh'], default: 'Wh', since: true},
    E0: {...num('0'), since: true},
    econt: {type: 'boolean', default: false, since: true},
    ...MEASURE_TS,
    ...Object.fromEntries(allOutputs.map((id) => [showParam(id), {type: 'boolean', default: powerMeterShownByDefault(id), since: true, ...(POWER_METER_SHOW_WHEN[id] ?? {})}])),
  };
  const first = powerMeterLayout(Object.fromEntries(Object.entries(params).map(([k, v]) => [k, v.default])));
  def('power_meter', {prefix: 'WM', cat: 'measures', layout: powerMeterLayout, W: first.W, H: first.H, ports: first.ports, params});
}
// ---- power_split (separador de potências, PS): same pins as the power meter (4 electrical or v and i); `method` picks the theory: IEEE 1459 (default: P1, Q1, S1, PH, SN, DI, DV, DH, N,
// FP and cos φ), Fryze (P, S, N, FP, Ia, Iq) or Budeanu (P, S, Q, D, FP). AC only, same window as the power meter. docs/FAST-SIM.md, "Medidas elétricas".
{
  const params = {
    input: {type: 'enum', options: ['electrical', 'signals'], default: 'electrical', since: true},
    f1: {...num('60', 'Hz'), since: true},
    cycles: {...intTxt('0', 0, 1000), since: true},
    window: {...num('0', 's'), since: true},
    method: {type: 'enum', options: ['ieee1459', 'fryze', 'budeanu'], default: 'ieee1459', since: true},
    hmax: {...intTxt('50', 1, 200), since: true},
    ...MEASURE_TS,
    ...Object.fromEntries(POWER_SPLIT_ALL_OUTPUTS.map((id) => [showParam(id), {type: 'boolean', default: powerSplitShownByDefault(id), since: true}])),
  };
  const first = powerSplitLayout(Object.fromEntries(Object.entries(params).map(([k, v]) => [k, v.default])));
  def('power_split', {prefix: 'PS', cat: 'measures', layout: powerSplitLayout, W: first.W, H: first.H, ports: first.ports, params});
}
// ---- harmonic_meter (medidor de harmônicas e THD, HM): signal `u` (or `input` = voltage | current: pins p, n, read by a voltmeter / an ammeter in series; fastsim/meter-expand.js). Outputs:
// vectors `mag` and `fase` (width hmax + 1, index 0 = DC), `thd` (THD-F or total), `tdd` (needs `IL`), `rms`, `rms1`, `dc`, `f1`. Optional input pin `f1` (from a PLL). FFT of the 200 ms window
// (10 cycles at 50 Hz, 12 at 60 Hz). hmax: 25 | 33 | 40 | 50 (default) | custom. docs/FAST-SIM.md, "Medidas elétricas".
function harmonicMeterLayout(p) {
  const outs = harmonicMeterOutputs(p), elec = harmonicMeterInput(p) !== 'signal', W = 100, n = Math.max(outs.length, elec ? 3 : 2), H = Math.max(100, 60 + 20 * n);
  const ins = elec ? [port('e', 'p', 0, 40), port('e', 'n', 0, 60)] : [port('in', 'u', 0, 40)];
  if (harmonicMeterF1Pin(p)) ins.push(port('in', 'f1', 0, elec ? 80 : 60));
  return {W, H, ports: [...ins, ...outs.map((id, k) => port('out', id, W, 40 + 20 * k))]};
}
{
  const params = {
    input: {type: 'enum', options: ['signal', 'voltage', 'current'], default: 'signal', since: true},
    f1pin: {type: 'boolean', default: false, since: true},
    f1: {...num('60', 'Hz'), since: true},
    cycles: {...intTxt('0', 0, 1000), since: true},
    window: {...num('0', 's'), since: true},
    hmaxList: {type: 'enum', options: [...HARMONIC_METER_HMAX_LIST], default: '50', since: true},
    hmax: {...intTxt('50', 1, 200), since: true, when: {hmaxList: ['custom']}},
    scale: {type: 'enum', options: ['rms', 'peak'], default: 'rms', since: true},
    thdmethod: {type: 'enum', options: ['thdf', 'total'], default: 'thdf', since: true},
    IL: {...num('0', 'A'), since: true},
    ...MEASURE_TS,
    ...Object.fromEntries(HARMONIC_METER_OUTPUTS.map((id) => [showParam(id), {type: 'boolean', default: harmonicMeterShownByDefault(id), since: true}])),
  };
  const first = harmonicMeterLayout(Object.fromEntries(Object.entries(params).map(([k, v]) => [k, v.default])));
  def('harmonic_meter', {prefix: 'HM', cat: 'measures', layout: harmonicMeterLayout, W: first.W, H: first.H, ports: first.ports, params, vectorPins: ['mag', 'fase']});
}
// ---- pll (PLL, sincronismo com a rede): `fases` = 3 (vetor `abc`) | 1 (sinal `u`); `method` = srf (padrão) | dsogi (SOGI-PLL se fases = 1); ajuste do PI por `pi` = fnzeta | kpti. Saídas por
// `show_<saída>`: theta, f (padrão), w, vd, vq, amp, locked. Sem pino de entrada de f1: a saída `f` liga no pino `f1` do medidor de harmônicas. docs/FAST-SIM.md, "Medidas elétricas".
function pllLayout(p) {
  const outs = pllOutputs(p), W = 100, n = Math.max(outs.length, 2), H = Math.max(80, 50 + 20 * n);
  return {W, H, ports: [port('in', pllInputPin(p), 0, 40), ...outs.map((id, k) => port('out', id, W, 40 + 20 * k))]};
}
{
  const params = {
    fases: {type: 'enum', options: ['3', '1'], default: '3', since: true},
    method: {type: 'enum', options: ['srf', 'dsogi'], default: 'srf', since: true},
    quadratura: {type: 'enum', options: ['sogi', 'delay'], default: 'sogi', since: true, when: {fases: ['1'], method: ['srf']}},
    f1: {...num('60', 'Hz'), since: true},
    pi: {type: 'enum', options: ['fnzeta', 'kpti'], default: 'fnzeta', since: true},
    fnat: {...num('20', 'Hz'), since: true, when: {pi: ['fnzeta']}},
    zeta: {...num('0.707'), since: true, when: {pi: ['fnzeta']}},
    Kp: {...num('177.7', 'rad/s'), since: true, when: {pi: ['kpti']}},
    Ti: {...num('0.01125', 's'), since: true, when: {pi: ['kpti']}},
    k: {...num('1.41421356'), since: true},
    range: {...num('20', '%'), since: true},
    theta0: {...num('0', 'rad'), since: true},
    f0: {...num('0', 'Hz'), since: true},
    scaling: {type: 'enum', options: ['amplitude', 'power'], default: 'amplitude', since: true, when: {fases: ['3']}},
    lockvq: {...num('2', '%'), since: true},
    lockdf: {...num('0.5', 'Hz'), since: true},
    locktime: {...num('0.1', 's'), since: true},
    ...MEASURE_TS,
    ...Object.fromEntries(PLL_OUTPUTS.map((id) => [showParam(id), {type: 'boolean', default: pllShownByDefault(id), since: true}])),
  };
  const first = pllLayout(Object.fromEntries(Object.entries(params).map(([k, v]) => [k, v.default])));
  def('pll', {prefix: 'PLL', cat: 'measures', layout: pllLayout, W: first.W, H: first.H, ports: first.ports, params, vectorPins: ['abc']});
}
// Clarke / Park: one palette item, six transforms chosen by icon. Vector in, vector out; the Park angle enters from below. Converting keeps the wires by role
// (input, output, angle), whatever the pin is called.
const CP_TYPES = {abc2ab: ['abc', 'ab'], ab2abc: ['ab', 'abc'], abc2dq: ['abc', 'dq'], dq2abc: ['dq', 'abc'], ab2dq: ['ab', 'dq'], dq2ab: ['dq', 'ab']};
const CLARKE_PARK = {...family('transform', Object.keys(CP_TYPES).map((t) => [t, t, 'variant.clarkepark.' + t])), role: (id, type) => (id === 'theta' ? 'theta' : id === CP_TYPES[type]?.[0] ? 'in' : 'out')};
const CP_ENUM = (options) => ({type: 'enum', options, default: options[0], since: true});
for (const [type, [from, to]] of Object.entries(CP_TYPES)) {
  const park = from === 'dq' || to === 'dq', H = park ? 60 : 40, y = park ? 30 : 20;
  const ports = [port('in', from, 0, y), ...(park ? [port('in', 'theta', 40, H)] : []), port('out', to, 80, y)];
  def(type, {prefix: 'CPK', variants: CLARKE_PARK, cat: type === 'abc2dq' ? 'measures' : 'variant', W: 80, H, ports, vectorPins: [from, to],
    params: {...(from === 'abc' || to === 'abc' ? {scaling: CP_ENUM(['amplitude', 'power'])} : {}), zeroseq: CP_ENUM(['no', 'yes']),
      ...(park ? {refaxis: CP_ENUM(['d', 'q']), qaxis: CP_ENUM(['lead', 'lag'])} : {})}});
}
/** Pins of a block that always carry a vector (their wires are drawn thick even before a run). */
export const vectorPinsOf = (type) => SPECS[type]?.vectorPins ?? [];
// Transfer function, state space and integrator: ONE editor block each; `domain` = continuous | discretized | discrete.
//  - continuous: the model in s (the engine discretizes it exactly with the simulation step dt, or integrates it: `tf`, `ss`, `integrator`).
//  - discretized ("contínuo discretizado"): the person writes the CONTINUOUS model and the block is discretized with period Ts by `dmethod` (default Tustin),
//    with the methods of the EEVL Scripts (core/discretization.js, `c2d`); `wc` (rad/s) only for prewarp. The engine's `dtf` / `dss` / `dintegrator` with `dmethod`.
//  - discrete: the model already in z (`dtf` / `dss` / `dintegrator`, with Ts and offset). The integrator then picks its rule by `imethod`.
// (normalizeComponent maps it; the old editor types dtf / dss are package aliases that fromJSON migrates to `tf` / `ss` with domain=discrete.) Files saved with
// only continuous | discrete keep working: the values are the same.
export const BOX_DOMAINS = Object.freeze(['continuous', 'discretized', 'discrete']);
/** Discretization methods of the discretized domain: the ones of the EEVL Scripts `c2d` (core/discretization.js); `bilinear` is an alias of tustin there and is not listed. */
export const DISCRETIZATION_METHODS = Object.freeze(['tustin', 'zoh', 'euler', 'prewarp', 'matched']);
/** Rules of the discrete integrator (domain = discrete): forward y[k]=y[k-1]+u[k-1], backward y[k]=y[k-1]+u[k], trapezoidal usa a média das amostras; sem fator Ts. */
export const INTEGRATOR_RULES = Object.freeze(['forward', 'backward', 'trapezoidal']);
/** Discretização de 1/s: impulse usa u[k], Tustin usa u[k] e u[k-1], ZOH usa u[k-1]. */
export const INTEGRATOR_DISCRETIZATION_METHODS = Object.freeze(['impulse', 'tustin', 'zoh']);
const DOMAIN = {type: 'enum', options: [...BOX_DOMAINS], default: 'continuous', since: true, segmented: true};   // Contínuo | Discretizado | Discreto, one bar of buttons in the inspector
const SAMPLED = {when: {domain: ['discretized', 'discrete']}};
const DISCRETIZED = {when: {domain: ['discretized']}};
const TF_C = {num: txt('[1]'), den: txt('[1e-3 1]')};
const SS_C = {A: txt('[0 1; -100 -2]'), B: txt('[0; 1]'), C: txt('[1 0]'), D: txt('0'), x0: txt('0')};
const DMETHOD = {type: 'enum', options: [...DISCRETIZATION_METHODS], default: 'tustin', since: true, ...DISCRETIZED};
const WC = {...num('1', 'rad/s'), since: true, when: {domain: ['discretized'], dmethod: ['prewarp']}};
const TS_D = {Ts: {...num('1e-4', 's'), since: true, ...SAMPLED}, offset: {...OFFSET, ...SAMPLED}, dmethod: DMETHOD, wc: WC};
// Transfer function layouts (`form`): polynomial (num, den), series (zpk: zeros, poles, gain) and parallel (residues, poles, direct term). zpk and parallel are
// simulated by first and second order sections (core/tf-sections.js), NEVER expanded to polynomials. z, p and r take real or complex vectors in the Scripts syntax,
// e.g. [-5 -1+2j -1-2j] (what roots, residue and tf2zpk print); complex roots must come in conjugate pairs. The engine also accepts the older rows [re im] (zc, pc, rc).
const FORM = {type: 'enum', options: [...TF_FORMS], default: 'polynomial', since: true};
const onForm = (...forms) => ({when: {form: forms}});
const TF_FORM_PARAMS = {
  form: FORM,
  num: {...TF_C.num, ...onForm('polynomial')}, den: {...TF_C.den, ...onForm('polynomial')},
  z: {...txt(TF_FIELD_DEFAULTS.z), since: true, ...onForm('zpk')},
  p: {...txt(TF_FIELD_DEFAULTS.p), since: true, ...onForm('zpk', 'parallel')},
  k: {...txt(TF_FIELD_DEFAULTS.k), since: true, ...onForm('zpk')},
  r: {...txt(TF_FIELD_DEFAULTS.r), since: true, ...onForm('parallel')}, d: {...txt(TF_FIELD_DEFAULTS.d), since: true, ...onForm('parallel')},
  formSeen: {type: 'string', default: 'polynomial', since: true, when: {form: ['__hidden__']}},   // layout that the fields were last in (never shown): the source of the conversion
};
resizableBlock('tf', ['u'], ['y'], {prefix: 'TF', cat: 'linear', params: {domain: DOMAIN, ...TF_FORM_PARAMS, ...TS_D}});
resizableBlock('ss', ['u'], ['y'], {prefix: 'SS', cat: 'linear', params: {domain: DOMAIN, ...SS_C, ...TS_D}});
/**
 * Integrator layouts (`layout`): normal (u), reset (u + command below) and reset-pause (u + reset below + pause above). Commands are LEVELS (active = non zero):
 * reset takes the state back to the initial value x0 and keeps it there; pause holds the output. `wrap-pause`: u + pause only; the state wraps inside [lower, upper) (default [−π, π): choosing this layout sets lower/upper to -pi/pi while they are still -inf/inf), to integrate a speed into an angle. Reset wins over pause. They act through the state, without feedthrough
 * (one step later), so the integrator's own output may drive them (anti-windup). docs/FAST-SIM.md, `integrator`.
 */
export const INTEGRATOR_LAYOUTS = Object.freeze(['normal', 'reset', 'reset-pause', 'wrap-pause', 'ext-limits']);
// `ext-limits`: lower `lo` enters below the box, upper `hi` above it (signals read at every step; `lower` / `upper` are then ignored). No reset or pause.
// Command inputs are all below the box (which grows 20 px to make room): reset `r` and pause `h` side by side, one alone in the middle. u and y keep y = 20.
const integratorPorts = (p) => {
  const lay = p?.layout, rst = lay === 'reset' || lay === 'reset-pause', hold = lay === 'reset-pause' || lay === 'wrap-pause', ext = lay === 'ext-limits', H = rst || hold || ext ? 60 : 40;
  return {W: 80, H, ports: [port('in', 'u', 0, 20), ...(ext ? [port('in', 'hi', 40, 0), port('in', 'lo', 40, H)] : []), ...(rst ? [port('in', 'r', hold ? 30 : 40, H)] : []), ...(hold ? [port('in', 'h', rst ? 50 : 40, H)] : []), port('out', 'y', 80, 20)]};
};
const NOT_EXT = {layout: ['normal', 'reset', 'reset-pause', 'wrap-pause']};   // lower / upper only apply when the limits are not external
const INT_PARAMS = {ki: txt('1'), x0: txt('0'), lower: {...txt('-inf'), when: NOT_EXT}, upper: {...txt('inf'), when: NOT_EXT}, layout: {type: 'enum', options: [...INTEGRATOR_LAYOUTS], default: 'normal', since: true}};
{
  const first = integratorPorts({});
  def('integrator', {prefix: 'INT', cat: 'linear', layout: integratorPorts, W: first.W, H: first.H, ports: first.ports,
    params: {domain: DOMAIN, ...INT_PARAMS, imethod: {type: 'enum', options: [...INTEGRATOR_RULES], default: 'forward', since: true, when: {domain: ['discrete']}}, Ts: TS_D.Ts, offset: TS_D.offset, dmethod: {...DMETHOD, options: [...INTEGRATOR_DISCRETIZATION_METHODS]}}});
  // engine-only discrete form (see boxToEngine): same pins and parameters, with Ts / offset and `dmethod` (discretized) or `imethod` (discrete)
  def('dintegrator', {prefix: 'DINT', cat: '_engine', layout: integratorPorts, W: first.W, H: first.H, ports: first.ports,
    params: {...INT_PARAMS, Ts: num('1e-4', 's'), offset: OFFSET, dmethod: {type: 'string', default: '', since: true}, imethod: {type: 'string', default: '', since: true}, wc: {...num('1', 'rad/s'), since: true}}});
}
/**
 * Filtros (LPF, HPF, BPF, BSF): ONE editor block, the kind picked by icons; `domain` = continuous | discretized | discrete as in tf / ss / integrator
 * (docs/FAST-SIM.md, "Filtros"; math in core/filters.js). Frequencies in Hz; unit gain in the pass band. `lower` / `upper` limit the output (the LPF state too);
 * the LPF can have an external pause input `h` below the box: the `hold` checkbox (off by default) shows the pin (level: non zero pauses, as in the integrator). Engine: `filter` (continuous) and `dfilter` (Ts > 0; `dmethod` empty =
 * the "discrete" domain, designed with prewarp at the characteristic frequency, otherwise the chosen method).
 */
export const FILTER_KINDS = Object.freeze(['lpf', 'hpf', 'bpf', 'bsf']);
export const FILTER_POLES = Object.freeze(['real', 'complex', 'notch']);
const LPHP = {kind: ['lpf', 'hpf']}, BAND = {kind: ['bpf', 'bsf']}, LPHP_LOW = {kind: ['lpf']};
const FILTER_PARAMS = {
  kind: {type: 'enum', options: [...FILTER_KINDS], default: 'lpf', since: true, pictures: true},
  domain: DOMAIN,
  order: {type: 'enum', options: ['1', '2'], default: '1', since: true, segmented: true, when: LPHP},
  fc: {...num('100', 'Hz'), since: true, when: LPHP},
  zeta: {...num('0.707'), since: true, when: {...LPHP, order: ['2']}},
  pole: {type: 'enum', options: [...FILTER_POLES], default: 'complex', since: true, pictures: true, when: BAND, optionsFor: {param: 'kind', map: {bpf: ['real', 'complex']}}},
  f0: {...num('100', 'Hz'), since: true, when: {...BAND, pole: ['complex', 'notch']}},
  zetaB: {...num('0.1'), since: true, when: {...BAND, pole: ['complex']}},
  f1: {...num('20', 'Hz'), since: true, when: {...BAND, pole: ['real']}},
  f2: {...num('500', 'Hz'), since: true, when: {...BAND, pole: ['real']}},
  zetaP: {...num('0.5'), since: true, when: {kind: ['bsf'], pole: ['notch']}},
  zetaZ: {...num('0'), since: true, when: {kind: ['bsf'], pole: ['notch']}},
  hold: {type: 'boolean', default: false, since: true, when: LPHP_LOW},
  lower: {...txt('-inf'), since: true}, upper: {...txt('inf'), since: true},
  Ts: TS_D.Ts, offset: TS_D.offset, dmethod: {...DMETHOD, options: DISCRETIZATION_METHODS.filter((m) => m !== 'matched')},
};
/** Switching the filter kind away from the BSF takes a notch back to complex poles (the BPF has no notch). */
const filterDerive = (params, changed) => (changed === 'kind' && params.kind !== 'bsf' && params.pole === 'notch' ? {set: {pole: 'complex'}} : {});
/** "ω = … rad/s" under a frequency field (a constant): the inspector shows it small, as fs / ωs under Ts. */
/** What Ki, Kd and Kb mean in the domain (the units differ: 1/s and s in continuous and discretized, per sample in discrete), shown small under the field. */
function pidHint(name, raw, params) {
  const z = params.domain === 'discrete';
  if (name === 'Ki') return z ? 'Kᵢ/(1 − z⁻¹)' : 'Kᵢ/s  [1/s]';
  if (name === 'Kd') return z ? 'K_d(1 − z⁻¹)/(1 − p·z⁻¹)' : 'K_d·s/(T_f·s + 1)  [s]';
  if (name === 'Kb') return z ? 'K_b = 1/Tₜ  [1/n]' : 'K_b = 1/Tₜ  [1/s]';
  return periodHint(name, raw, params);
}
function filterHint(name, raw, params) {
  if (!['fc', 'f0', 'f1', 'f2'].includes(name)) return periodHint(name, raw, params);
  const v = evalConstant(raw);
  return v !== null && v > 0 ? `ω = ${fmtNum(Number((2 * Math.PI * v).toPrecision(6)))} rad/s` : null;
}
const filterPorts = (p) => {
  const pause = (p?.kind ?? 'lpf') === 'lpf' && (p?.hold === true || p?.hold === 'true'), H = pause ? 60 : 40;   // the external hold pin `h` is optional (off by default) and only on the LPF
  return {W: 80, H, ports: [port('in', 'u', 0, 20), ...(pause ? [port('in', 'h', 40, H)] : []), port('out', 'y', 80, 20)]};
};
{
  const first = filterPorts({});
  def('filter', {prefix: 'FLT', cat: 'linear', layout: filterPorts, W: first.W, H: first.H, ports: first.ports, params: FILTER_PARAMS});
  // engine-only discrete form (see boxToEngine): the same pins and parameters, with Ts / offset and `dmethod` (empty = designed with prewarp, "discrete" domain)
  def('dfilter', {prefix: 'DFLT', cat: '_engine', layout: filterPorts, W: first.W, H: first.H, ports: first.ports,
    params: {...Object.fromEntries(Object.entries(FILTER_PARAMS).filter(([k]) => !['domain'].includes(k))), Ts: num('1e-4', 's'), offset: OFFSET, dmethod: {type: 'string', default: '', since: true}}});
}
/**
 * Controlador PI / PID (docs/FAST-SIM.md, "Controlador PI / PID"; math in core/pid.js): ONE editor block, PI or PID picked by icons; `domain` = continuous | discretized | discrete.
 * Parallel form Kp + Ki/s + Kd·s/(Tf·s+1) (the filter acts only on the derivative) with an output saturator and anti-windup inside. In the discrete domain the gains are per sample
 * (no Ts, no Tustin): I = Ki/(1 − z⁻¹), D = Kd(1 − z⁻¹)/(1 − pf·z⁻¹) with the filter pole `pf` in place of Tf, and Kb / aw per sample. `entry` = gains | tf (num / den: the gains
 * come from the partial fractions; in z when the domain is discrete). Anti-windup (`awmode`): none, clamp (the integrator state is limited), backcalc (gain Kb, empty = 1/Tt) or conditional.
 * Optional pins: `aw` (external anti-windup, subtracted at the integrator input, checkbox `awin`) and `h` (hold, checkbox `hold`), both below the box. `derivOn` = measurement
 * replaces the error pin `e` by `r` and `m` (derivative on −m). Engine: the same type `pid`; Ts > 0 = sampled (Tustin, `dmethod` tustin | prewarp).
 */
export const PID_KINDS = Object.freeze(['pi', 'pid']);
export const PID_ENTRIES = Object.freeze(['gains', 'tf']);
export const PID_ANTIWINDUP = Object.freeze(['none', 'clamp', 'backcalc', 'conditional']);
export const PID_DISCRETIZATION_METHODS = Object.freeze(['tustin', 'prewarp']);
const G_ = {entry: ['gains']}, GPID = {entry: ['gains'], kind: ['pid']}, TF_ = {entry: ['tf']};
const PID_NUMDEN = {pi: {num: '[1 1]', den: '[1 0]'}, pid: {num: '[1e-3 1 1]', den: '[1e-3 1 0]'}};
const PID_PARAMS = {
  kind: {type: 'enum', options: [...PID_KINDS], default: 'pi', since: true, pictures: true},
  domain: DOMAIN,
  entry: {type: 'enum', options: [...PID_ENTRIES], default: 'gains', since: true, segmented: true},
  Kp: {...num('1'), since: true, when: G_}, Ki: {...num('1'), since: true, when: G_},
  Kd: {...num('0.01'), since: true, when: GPID}, Tf: {...txt(''), unit: 's', since: true, when: {...GPID, domain: ['continuous', 'discretized']}},
  pf: {...txt('0.5'), since: true, when: {...GPID, domain: ['discrete']}},
  num: {...txt(PID_NUMDEN.pi.num), since: true, when: TF_}, den: {...txt(PID_NUMDEN.pi.den), since: true, when: TF_},
  derivOn: {type: 'enum', options: ['error', 'measurement'], default: 'error', since: true, when: G_},
  awmode: {type: 'enum', options: [...PID_ANTIWINDUP], default: 'backcalc', since: true},
  lower: {...txt('-inf'), since: true}, upper: {...txt('inf'), since: true},
  ilower: {...txt('-inf'), since: true, when: {awmode: ['clamp']}}, iupper: {...txt('inf'), since: true, when: {awmode: ['clamp']}},
  Kb: {...txt(''), since: true, when: {awmode: ['backcalc']}},
  x0: {...txt('0'), since: true},
  awin: {type: 'boolean', default: false, since: true}, hold: {type: 'boolean', default: false, since: true},
  Ts: TS_D.Ts, offset: TS_D.offset, dmethod: {...DMETHOD, options: [...PID_DISCRETIZATION_METHODS]}, wc: {...txt(''), unit: 'rad/s', since: true, when: {domain: ['discretized'], dmethod: ['prewarp']}},
};
/** Switching PI <-> PID takes the default num / den of the other kind (only when they are still the default). */
const pidDerive = (params, changed) => {
  if (changed !== 'kind') return {};
  const from = params.kind === 'pid' ? 'pi' : 'pid', to = params.kind === 'pid' ? 'pid' : 'pi', set = {};
  if (String(params.num).trim() === PID_NUMDEN[from].num) set.num = PID_NUMDEN[to].num;
  if (String(params.den).trim() === PID_NUMDEN[from].den) set.den = PID_NUMDEN[to].den;
  return Object.keys(set).length ? {set} : {};
};
const pidOn = (v) => v === true || v === 'true';
const pidPorts = (p) => {
  const meas = p?.derivOn === 'measurement' && p?.entry !== 'tf', aw = pidOn(p?.awin), hold = pidOn(p?.hold), H = aw || hold ? 60 : 40;
  return {W: 80, H, ports: [...(meas ? [port('in', 'r', 0, 12), port('in', 'm', 0, 28)] : [port('in', 'e', 0, 20)]),
    ...(aw ? [port('in', 'aw', hold ? 30 : 40, H)] : []), ...(hold ? [port('in', 'h', aw ? 50 : 40, H)] : []), port('out', 'y', 80, 20)]};
};
{
  const first = pidPorts({});
  def('pid', {prefix: 'PID', cat: 'linear', layout: pidPorts, W: first.W, H: first.H, ports: first.ports, params: PID_PARAMS});
}
// Engine-only types (cat '_engine': not in the palette nor in the editor types): the discrete forms of tf / ss, as the engine and the text models know them.
// `dmethod` (empty = the coefficients are already in z) makes num / den (A, B, C, D) the CONTINUOUS model, discretized by Ts with that method (`wc`: prewarp).
const ENGINE_DISC = {dmethod: {type: 'string', default: '', since: true}, wc: {...num('1', 'rad/s'), since: true}};
resizableBlock('zpk', ['u'], ['y'], {prefix: 'ZPK', cat: '_engine', params: {z: txt('[]'), zc: txt('[]'), p: txt('[-1000]'), pc: txt('[]'), k: txt('1000'), Ts: num('0', 's'), offset: OFFSET, dmethod: {type: 'string', default: '', since: true}, wc: {...num('1', 'rad/s'), since: true}}});
resizableBlock('rpk', ['u'], ['y'], {prefix: 'RPK', cat: '_engine', params: {r: txt('[1000]'), rc: txt('[]'), p: txt('[-1000]'), pc: txt('[]'), d: txt('0'), Ts: num('0', 's'), offset: OFFSET, dmethod: {type: 'string', default: '', since: true}, wc: {...num('1', 'rad/s'), since: true}}});
resizableBlock('dtf', ['u'], ['y'], {prefix: 'DTF', cat: '_engine', params: {num: txt('[1]'), den: txt('[1 -0.5]'), Ts: num('1e-4', 's'), offset: OFFSET, ...ENGINE_DISC}});
resizableBlock('dss', ['u'], ['y'], {prefix: 'DSS', cat: '_engine', params: {A: txt('[0.9]'), B: txt('[1]'), C: txt('[1]'), D: txt('0'), x0: txt('0'), Ts: num('1e-4', 's'), offset: OFFSET, ...ENGINE_DISC}});
// Triggered Sample and Hold (C2): captures u on an edge of the scalar command `trigger`, holds until the next edge. Continuous or discrete (Ts or -1 = inherit).
block('sample_hold', ['u', 'trigger'], ['y'], {prefix: 'SH', cat: 'discrete', W: 80, params: {
  edge: {type: 'enum', options: ['rising', 'falling'], default: 'rising', segmented: true},
  domain: {type: 'enum', options: ['continuous', 'discrete', 'auto'], default: 'continuous', segmented: true},
  x0: txt('0'),
  Ts: {...num('1e-4', 's'), when: {domain: ['discrete']}}, offset: {...OFFSET, when: {domain: ['discrete']}},
}});
// Edge / zero-crossing detector (C5): an event (pulse or signed direction) when a logic level changes or a real signal changes sign. Continuous (accepted step; the step is cut at a traceable edge) or discrete (Ts or -1 = inherit, auto).
block('edge_detect', ['u'], ['y'], {prefix: 'EDG', cat: 'logic', W: 70, params: {
  kind: {type: 'enum', options: ['logic', 'zero'], default: 'logic', segmented: true},
  edge: {type: 'enum', options: ['rising', 'falling', 'both'], default: 'rising', segmented: true},
  dtype: {type: 'enum', options: ['bool', 'int'], default: 'bool', segmented: true},
  domain: {type: 'enum', options: ['continuous', 'discrete', 'auto'], default: 'continuous', segmented: true},
  Ts: {...num('1e-4', 's'), when: {domain: ['discrete']}}, offset: {...OFFSET, when: {domain: ['discrete']}},
}});
block('zoh', ['u'], ['y'], {prefix: 'ZOH', cat: 'discrete', params: {Ts: num('1e-4', 's'), offset: SAMPLE_OFFSET}, val: ['Ts', 's']});
// Sampler (amostrador): switch with an arrow and Tₛ above it. Ts (s) is the only editable rate (a number or an expression such as 1/fs or Ts/10); fs (Hz) and ωs (rad/s)
// are shown small under Ts in the inspector (fieldHint), not on the canvas. Old files may still carry fs, ws and show: they are ignored. Pins at y = 30 so the label fits above the switch.
def('sampler', {prefix: 'AMS', cat: 'discrete', W: 60, H: 40, ports: [port('in', 'u', 0, 30), port('out', 'y', 60, 30)],
  params: {Ts: num('1e-4', 's'), offset: SAMPLE_OFFSET}, obsoleteParams: ['fs', 'ws', 'show']});
block('delay', ['u'], ['y'], {prefix: 'DLY', cat: 'discrete', params: {Ts: num('1e-4', 's'), x0: txt('0'), offset: OFFSET}, val: ['Ts', 's']});
// delayn: atraso de N amostras (z^-N), campos Ts, N (inteiro ≥ 1) e x0; o símbolo mostra z^-N; fs e ωs aparecem só no inspetor, abaixo de Ts.
block('delayn', ['u'], ['y'], {prefix: 'DLN', cat: 'discrete', params: {Ts: num('1e-4', 's'), N: txt('2'), x0: txt('0'), offset: OFFSET}, val: ['N', '']});
// Quantizer: Ts (0 = no sampling of its own: follows the rate of its input; > 0 = samples, quantizes and holds), Number of bits <-> Number of levels (redundant: levels = 2^bits,
// the bits may be fractional; `quantizerDerive` fills one from the other), input range and output range. `q` is the fixed step of models saved before this layout: while q > 0 it
// is used as before (the inspector shows it as "legacy"), 0 (the default of new blocks) selects the bits / levels / range form. docs/FAST-SIM.md, `quantizer`.
const since = (spec) => ({...spec, since: true});
// circbuf (buffer circular): scalar in, vector out of `size` elements (most recent first). Fields: Ts, size. Ts / fs / ωs are not drawn on the canvas (fs and ωs: inspector hint under Ts).
block('circbuf', ['u'], ['y'], {prefix: 'BUF', cat: 'discrete', params: {Ts: num('1e-4', 's'), size: intTxt('8', 1), x0: txt('0'), offset: OFFSET}, val: ['size', '']});
block('quantizer', ['u'], ['y'], {prefix: 'QZ', cat: 'discrete', val: ['bits', ' bits'], params: {
  Ts: since(num('0', 's')), bits: since(txt('8')), levels: since(txt('256')), inMin: since(txt('-1')), inMax: since(txt('1')), outMin: since(txt('-1')), outMax: since(txt('1')), q: since(txt('0')),
}});
// Engine-only: the quantizer with Ts > 0 (see quantizerToEngine).
block('quantizer_s', ['u'], ['y'], {prefix: 'QZ', cat: '_engine', params: {Ts: num('1e-4', 's'), bits: txt('8'), levels: txt('256'), inMin: txt('-1'), inMax: txt('1'), outMin: txt('-1'), outMax: txt('1'), q: txt('0'), offset: OFFSET}});
block('compare', ['a', 'b'], ['y'], {prefix: 'CMP', cat: 'logic', centre: true, W: 60, params: {op: {type: 'enum', options: OPS, default: '>'}}});
// NOT: half the size of the other blocks (20 x 40, one pin on each side, leads of one grid step)
def('not', {prefix: 'NOT', cat: 'logic', W: 40, H: 20, ports: [port('in', 'u', 0, 10), port('out', 'y', 40, 10)]});
block('timer', ['u'], ['y'], {prefix: 'TM', cat: 'logic', W: 80, params: {
  mode: {type: 'enum', options: ['ton', 'tof', 'tp'], default: 'ton', pictures: true},
  domain: {type: 'enum', options: ['continuous', 'discrete'], default: 'continuous', segmented: true},
  T: num('50e-6', 's'), y0: {type: 'enum', options: ['0', '1'], default: '0'},
  Ts: {...num('10e-6', 's'), when: {domain: ['discrete']}}, offset: {...OFFSET, when: {domain: ['discrete']}},
}});
// Latch / flip-flop (C3): `mode` picks the pins (latch: S R; srff: S R CK; dff: D CK; jkff: J K CK), outputs Q and Q̄. Without `mode` a saved model is the SR latch it always was.
const LATCH_PINS = {latch: ['s', 'r'], srff: ['s', 'r', 'clk'], dff: ['d', 'clk'], jkff: ['j', 'k', 'clk']};
const latchPorts = (p) => {
  const ins = LATCH_PINS[p?.mode] ?? LATCH_PINS.latch, H = Math.max(40, 20 * ins.length + 20);
  return {W: 80, H, ports: [...ins.map((id, i) => port('in', id, 0, 20 + 20 * i)), port('out', 'q', 80, 20), port('out', 'qn', 80, ins.length === 3 ? 60 : 40)]};
};
{
  const first = latchPorts({});
  def('latch', {prefix: 'LAT', cat: 'logic', layout: latchPorts, W: first.W, H: first.H, ports: first.ports, params: {
    mode: {type: 'enum', options: ['latch', 'srff', 'dff', 'jkff'], default: 'latch', since: true},
    priority: {type: 'enum', options: ['reset', 'set'], default: 'reset', when: {mode: ['latch', 'srff']}},
    edge: {type: 'enum', options: ['rising', 'falling'], default: 'rising', segmented: true, since: true, when: {mode: ['srff', 'dff', 'jkff']}},
    q0: {type: 'enum', options: ['0', '1'], default: '0'},
    domain: {type: 'enum', options: ['continuous', 'discrete', 'auto'], default: 'continuous', segmented: true, since: true},
    Ts: {...num('1e-4', 's'), since: true, when: {domain: ['discrete']}}, offset: {...OFFSET, when: {domain: ['discrete']}}}});
}
// Counter (C6): an integer event counter with step, limits and reset. Pins by mode: up / down (reset, clk) or updown (reset, up, down); output y (int).
const COUNTER_PINS = {up: ['reset', 'clk'], down: ['reset', 'clk'], updown: ['reset', 'up', 'down']};
const counterPorts = (p) => {
  const ins = COUNTER_PINS[p?.mode] ?? COUNTER_PINS.up, H = Math.max(60, 20 * ins.length + 20);
  return {W: 80, H, ports: [...ins.map((id, i) => port('in', id, 0, 20 + 20 * i)), port('out', 'y', 80, 20 + 20 * (ins.length - 1) / 2 * 1)]};
};
{
  const first = counterPorts({});
  def('counter', {prefix: 'CNT', cat: 'logic', layout: counterPorts, W: first.W, H: first.H, ports: first.ports, params: {
    mode: {type: 'enum', options: ['up', 'down', 'updown'], default: 'up', since: true},
    edge: {type: 'enum', options: ['rising', 'falling'], default: 'rising', segmented: true, since: true},
    step: {...txt('1'), since: true}, min: {...txt('0'), since: true}, max: {...txt('255'), since: true}, y0: {...txt('0'), since: true},
    limit: {type: 'enum', options: ['saturate', 'wrap'], default: 'saturate', segmented: true, since: true},
    domain: {type: 'enum', options: ['continuous', 'discrete', 'auto'], default: 'continuous', segmented: true, since: true},
    Ts: {...num('1e-4', 's'), since: true, when: {domain: ['discrete']}}, offset: {...OFFSET, when: {domain: ['discrete']}}}});
}
// Sequencer / finite-state machine (C7): pins reset, c1..cN (levels) and st, y1..yM by `nin` / `nout`; the tables are text (never executed as code).
const fsmPorts = (p) => {
  const nin = Math.min(8, Math.max(1, Number.isInteger(Number(p?.nin)) ? Number(p.nin) : 2)), nout = Math.min(8, Math.max(0, p?.nout === undefined || p?.nout === '' || !Number.isInteger(Number(p.nout)) ? 1 : Number(p.nout)));
  const ins = ['reset', ...Array.from({length: nin}, (_, k) => `c${k + 1}`)], outs = ['st', ...Array.from({length: nout}, (_, k) => `y${k + 1}`)], H = Math.max(80, 20 * Math.max(ins.length, outs.length) + 20);
  return {W: 110, H, ports: [...ins.map((id, i) => port('in', id, 0, 20 + 20 * i)), ...outs.map((id, i) => port('out', id, 110, 20 + 20 * i))]};
};
{
  const first = fsmPorts({});
  def('fsm', {prefix: 'FSM', cat: 'logic', layout: fsmPorts, W: first.W, H: first.H, ports: first.ports, params: {
    nin: {...count(2, 1, 8)}, nout: {...count(1, 0, 8)},
    stateNames: {...txt('idle, run'), since: true}, stateInit: {...txt('idle'), since: true},
    stateTrans: {...txt('idle>run: c1; run>idle: c2'), since: true}, stateOut: {...txt('0; 1'), since: true},
    domain: {type: 'enum', options: ['continuous', 'discrete', 'auto'], default: 'continuous', segmented: true, since: true},
    Ts: {...num('1e-4', 's'), since: true, when: {domain: ['discrete']}}, offset: {...OFFSET, when: {domain: ['discrete']}}}});
}
const pairTiming = {timingMode: {...MODE(['dead', 'overlap'], 'dead'), since: true}, deadTime: num('0', 's')};
block('deadtime', ['u'], ['g', 'gn'], {prefix: 'DT', centre: true, cat: 'logic', params: {...pairTiming}});
// pwm: 1 to 3 modulating inputs (m, m2, m3) sharing one carrier, a complementary pair of outputs per input (g/gn, g2/g2n, g3/g3n). The carrier is
// external (pin `c`, the default, as saved models and texts have it) or internal (triangle / sawtooth).
export const PWM_CARRIERS = Object.freeze(['external', 'triangle', 'sawtooth']);
const PWM_INTERNAL = {when: {carrier: ['triangle', 'sawtooth']}};
export const pwmChannels = (p) => Array.from({length: Math.min(3, Math.max(1, Number(p.n ?? 1) || 1))}, (_, k) => ({m: k ? `m${k + 1}` : 'm', g: k ? `g${k + 1}` : 'g', gn: k ? `g${k + 1}n` : 'gn'}));
dynBlock('pwm', (p) => ({ins: [...pwmChannels(p).map((x) => x.m), ...(p.carrier === 'triangle' || p.carrier === 'sawtooth' ? [] : ['c'])], outs: pwmChannels(p).flatMap((x) => [x.g, x.gn])}),
  {prefix: 'PWM', cat: 'logic', params: {n: count(1, 1, 3), carrier: {...MODE(PWM_CARRIERS, 'external'), since: true},
    f: {...num('10e3', 'Hz'), since: true, ...PWM_INTERNAL}, min: {...txt('-1'), since: true, ...PWM_INTERNAL}, max: {...txt('1'), since: true, ...PWM_INTERNAL},
    phase: {...num('0', '°'), since: true, ...PWM_INTERNAL}, ...pairTiming}});
// Agrupar (mux) / Separar (demux). Only signals of one kind (and `as` = vector, the default) -> they join scalar signals into one numeric vector / extract its elements.
// Otherwise they carry a BUNDLE: N lines, each line its own kind (electrical / mechanical / thermal port or signal), in order, on one thick wire. A bundle is visual only: the simulator
// never sees it, toNetlist (model.js) merges line i of every bundle block on a bundle net. The hidden param `lines` holds one code per line (e m t s; missing = s), detected from the
// wiring (adaptToConnection below); the bundle pin's domain is "b.<codes>", so only bundles with the same lines in the same order connect. Same pin ids in both modes (u1..un/y, u/y1..yn).
const LINE_CODES = {e: ['e', 'electrical'], m: ['m', 'mechanical'], t: ['th', 'thermal'], s: [null, 'signal']};
const AGG_AS = {type: 'enum', options: ['vector', 'bundle'], default: 'vector', since: true};
const AGG_LINES = {type: 'string', default: '', since: true, hidden: true};
// Hidden `conductors` (U2, docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md 5.2): a canonical conductor set ("ABC", "ABCN", "AB"...). It turns the bundle into an IDENTIFIED one: every
// line is electrical, the bundle pin's domain is "b.e#<set>" and pin i (u<i>/y<i>) is the i-th conductor in canonical order. Only bundles of the same set connect (by name).
// An EXPLICIT set is never reinterpreted: an invalid one (ACB, AAB, ABX) is refused when set or loaded, and one whose size differs from `n` raises an explicit error; only the
// ABSENT parameter ('') keeps the legacy anonymous/vector behaviour. A block with an explicit set never adapts to what it is wired to (adaptToConnection): a mismatch is refused.
// A DC set (PR, PN, PMN: HVDC, plan 12.1) is accepted too; its bundle is b.d#<set>, never joined to an AC one.
const validConductors = (v) => { if (v === '') return true; const c = anySet(v); return c.ok && c.set === v; };
const AGG_CONDUCTORS = {type: 'string', default: '', since: true, hidden: true, validate: (v) => typeof v === 'string' && validConductors(v)};
/** Canonical conductor set of a join/split (e.g. 'ABC'), or null when the block has none (legacy). Throws when a set is present but its size is not `n`. */
export const aggConductors = (p) => {
  const t = String(p.conductors ?? '');
  if (t === '') return null;
  if (!validConductors(t)) throw new Error(`conductors '${t}': conjunto inválido (use A, B, C e N sem repetir, em ordem canônica, como ABC ou ABCN, ou um conjunto CC: PR, PN ou PMN)`);
  const n = countOf(p, 'n');
  if (t.length !== n) throw new Error(`conductors '${t}' tem ${t.length} condutores, mas n = ${n}: ajuste n ou conductors`);
  return t;
};
/** Line codes of a join/split (length n, missing = signal). An identified block is all electrical. */
export const aggLines = (p) => { const n = countOf(p, 'n'), t = String(p.lines ?? ''), id = aggConductors(p); return Array.from({length: n}, (_, i) => (id ? 'e' : LINE_CODES[t[i]] ? t[i] : 's')); };
/** True when the block carries a bundle (some physical line, or the person chose `bundle`), false when it makes/extracts a numeric vector. */
export const isBundleBlock = (p) => p.as === 'bundle' || aggConductors(p) !== null || aggLines(p).some((c) => c !== 's');
/** Width of join / split: the bar (10 px) and one grid step of lead on each side, like the other blocks (pins 10 px from the body). */
const AGG_W = 30;
function aggBlock(type, join, o) {
  const lay = (p) => {
    const n = countOf(p, 'n');
    if (!isBundleBlock(p)) { const {ins, outs} = join ? {ins: seqIds('u', n), outs: ['y']} : {ins: ['u'], outs: seqIds('y', n)}; return blockPorts(ins, outs, AGG_W, true); }
    const codes = aggLines(p), ids = aggConductors(p), H = Math.max(40, 20 * n + 20), W = AGG_W, bundle = {id: join ? 'y' : 'u', kind: 'bundle', domain: ids ? bundleDomain(ids).domain : `b.${codes.join('')}`, offset: {x: join ? W : 0, y: H / 2}};
    const members = seqIds(join ? 'u' : 'y', n).map((id, i) => port(LINE_CODES[codes[i]][0] ?? (join ? 'in' : 'out'), id, join ? 0 : W, 20 + 20 * i));
    return {W, H, ports: [...members, bundle]};
  };
  const first = lay(Object.fromEntries(Object.entries(o.params).map(([k, s]) => [k, s.default])));
  def(type, {...o, variants: CONVERTERS, layout: lay, W: first.W, H: first.H, ports: first.ports});
}
// n = 1 is the join/split of a single-phase lateral (conductors = 'B'): the grouped port of one conductor against its electrical pin.
aggBlock('mux', true, {prefix: 'JN', cat: 'routing', params: {n: count(2, 1, MAXN), as: AGG_AS, lines: AGG_LINES, conductors: AGG_CONDUCTORS}});
aggBlock('demux', false, {prefix: 'SP', cat: 'routing', params: {n: count(2, 1, MAXN), as: AGG_AS, lines: AGG_LINES, conductors: AGG_CONDUCTORS}});
// Ordem das fases (Conversores, plano 6.4): joins two identified bundles of the same set, conductor i of `u` with conductor `order[i]` of `y` (ACB swaps B and C). Drawing only, like
// Agrupar / Separar with a bundle: the simulator never sees it, toNetlist (model.js) merges the conductor nets through the permutation.
export const PHASE_ORDERS = Object.freeze(['ACB', 'BAC', 'BCA', 'CAB', 'CBA']);
def('phase_order', {prefix: 'PO', cat: 'routing', variants: CONVERTERS, W: AGG_W, H: 60, ports: [
  {id: 'u', kind: 'bundle', domain: bundleDomain('ABC').domain, offset: {x: 0, y: 30}},
  {id: 'y', kind: 'bundle', domain: bundleDomain('ABC').domain, offset: {x: AGG_W, y: 30}}],
  params: {order: {type: 'enum', options: [...PHASE_ORDERS], default: 'ACB', since: true}}});
// Seletor de fase (Conversores): takes conductor `phase` of the ABC bundle `u` into a one-conductor bundle `y` (`b.e#A`, `b.e#B` or `b.e#C`). Drawing only, like Ordem das fases: the conductor
// of `u` and the only conductor of `y` are one net (toNetlist, model.js); the other two conductors of `u` go nowhere through this block.
export const SELECT_PHASES = Object.freeze(['A', 'B', 'C']);
{
  const lay = (p) => ({W: AGG_W, H: 40, ports: [
    {id: 'u', kind: 'bundle', domain: bundleDomain('ABC').domain, offset: {x: 0, y: 20}},
    {id: 'y', kind: 'bundle', domain: bundleDomain(SELECT_PHASES.includes(p.phase) ? p.phase : 'A').domain, offset: {x: AGG_W, y: 20}}]});
  def('phase_select', {prefix: 'PS', cat: 'routing', variants: CONVERTERS, layout: lay, ...lay({phase: 'A'}),
    params: {phase: {type: 'enum', options: [...SELECT_PHASES], default: 'A', since: true}}});
}
// ---- signal utilities (selector / logic / minmax / mathfn / sigswitch): pins follow a parameter (mode, n, fn) ----
const LOGIC_OPS = ['and', 'or', 'xor', 'nand', 'nor'];
const MATH_FNS = ['abs', 'sqrt', 'exp', 'log', 'sin', 'cos', 'tan', 'atan', 'sign', 'floor', 'ceil', 'round', 'square', 'reciprocal', 'conj', 'atan2', 'mod'];
dynBlock('selector', (p) => ({ins: p.mode === 'port' ? ['u', 'idx'] : ['u'], outs: ['y']}), {prefix: 'SEL', cat: 'routing', params: {indices: txt('[1 2]'), mode: MODE(['fixed', 'port'], 'fixed')}});
dynBlock('logic', (p) => ({ins: seqIds('u', countOf(p, 'n')), outs: ['y']}), {prefix: 'LOG', cat: 'logic', centre: true, W: 60, params: {n: count(2, 1, MAXN), op: MODE(LOGIC_OPS, 'and')}});
dynBlock('minmax', (p) => ({ins: seqIds('u', countOf(p, 'n')), outs: ['y']}), {prefix: 'MM', cat: 'math', centre: true, params: {n: count(2, 1, MAXN), op: MODE(['min', 'max'], 'min')}});
// Equation: one line per output, yK = exprK(x1, ..., xN, t); the input pins are u1..uN, named x1..xN in the equations.
const equationLines = Object.fromEntries(Array.from({length: MAXN - 1}, (_, i) => [`expr${i + 2}`,
  {...txt(''), since: true, when: {nout: Array.from({length: MAXN - 1 - i}, (__, k) => i + 2 + k)}}]));
dynBlock('expression', (p) => ({ins: seqIds('u', countOf(p, 'nin')), outs: seqIds('y', countOf(p, 'nout'))}), {prefix: 'EQ', cat: 'math', W: 100,
  params: {nin: count(1, 1, MAXN), nout: count(1, 1, MAXN), expr: txt('x1'), ...equationLines, Ts: {...num('0', 's'), since: true}, offset: {...OFFSET, since: true}}});
dynBlock('mathfn', (p) => ({ins: p.fn === 'atan2' || p.fn === 'mod' ? ['u', 'v'] : ['u'], outs: ['y']}), {prefix: 'FN', cat: 'math', params: {fn: MODE(MATH_FNS, 'abs')}});
// divide: always two inputs, N (numerator) and D (denominator) (SHARED-COMPONENTS.md, 3.2); the zero-denominator policy is a parameter, not hidden in the symbol
function dividePorts(p) {
  if (divideLayout(p) === 'rect') return {W: 60, H: 60, ports: [port('in', 'n', 0, 20), port('in', 'd', 0, 40), port('out', 'y', 60, 30)]};
  return {W: 60, H: 60, ports: [port('in', 'n', 0, 30), port('in', 'd', 30, 60), port('out', 'y', 60, 30)]};
}
const DIVIDE_PARAMS = {zero: MODE(['error', 'clamp', 'zero'], 'error'), eps: num('1e-9'), ...blockStyle(DIVIDE_STYLES)};
{
  const first = dividePorts({});
  def('divide', {prefix: 'DIV', cat: 'math', centre: true, layout: dividePorts, W: first.W, H: first.H, ports: first.ports, params: DIVIDE_PARAMS});
}
// lut: 1-D table, one input and one output; xtab/ytab are the table vectors (text, literal or expression). Not named x/y: the text form rejects a parameter and a port with the same name
// Wrap / unwrap angle: `mode` unwrap (default) = continuous angle from a wrapped one (a PLL's phase detector); wrap = a continuous angle brought to [-period/2, period/2).
// `period` 2π (360 for degrees). The type keeps the name `unwrap` (saved files).
block('unwrap', ['u'], ['y'], {prefix: 'UW', cat: 'math', params: {mode: {...MODE(['unwrap', 'wrap'], 'unwrap'), since: true}, period: txt('2*pi'), domain: {...DOMAIN_AUTO, when: {mode: ['unwrap']}},
  Ts: {...num('1e-4', 's'), when: {mode: ['unwrap'], domain: ['discrete']}}, offset: {...OFFSET, when: {mode: ['unwrap'], domain: ['discrete']}}}});
// lut (C4): dimension 1 (u -> y, legacy) or 2 (u = X, v = Y -> y = Z); xtab / ytab are the axes in 2-D and ztab has ny rows by nx columns. Continuous (pure, legacy) or discrete (Ts or -1 = inherit).
dynBlock('lut', (p) => ({ins: String(p.dimension) === '2' ? ['u', 'v'] : ['u'], outs: ['y']}), {prefix: 'LUT', cat: 'math', params: {
  dimension: {...MODE(['1', '2'], '1'), segmented: true, since: true},
  xtab: txt('[0 1]'), ytab: txt('[0 1]'), ztab: {...txt('[0 0; 0 0]'), when: {dimension: ['2']}, since: true},
  method: MODE(['linear', 'nearest', 'previous'], 'linear'), extrapolation: MODE(['clamp', 'linear', 'error'], 'clamp'),
  domain: {...MODE(['continuous', 'discrete'], 'continuous'), segmented: true, since: true},
  Ts: {...num('1e-4', 's'), when: {domain: ['discrete']}, since: true}, offset: {...OFFSET, when: {domain: ['discrete']}}}});
// Signal switch: criterion >= / > / ~=0 compares `ctrl` with a threshold (two data inputs u1, u3: the old block); criterion `index` is a switch of n positions (2 to 16) whose
// integer command (0, 1, 2, ... or 1, 2, ... with `base`) picks the input u1..un. Icons (`symbolStyle`): `blade` (default: the small drawn switch, 2 or 3 inputs, all on the left,
// `ctrl` below) and `box` (rectangle, up to 16 inputs, `ctrl` below). With more than 3 inputs only the rectangle exists. The values of the first versions (`blade-lb`, `blade-tlb`,
// inputs on three sides) stay valid in saved files and are drawn as `blade`; the inspector shows them as the same icon (`sameSymbol`). Pin ids never change, so wires are kept.
// Pin order = engine input order (old: u1, ctrl, u3; index: u1..un, ctrl).
export const SIGSWITCH_STYLES = Object.freeze(['blade', 'box', 'blade-lb', 'blade-tlb']);
export const SIGSWITCH_MAX_BLADE = 3;
export const sigswitchCount = (p) => { const n = Number(p.n); return p.criterion === 'index' && Number.isInteger(n) && n >= 2 && n <= MAXN ? n : 2; };
/** Icon actually drawn / wired for the parameters: 'blade' or 'box' (more than 3 inputs, or `box` chosen). Any other stored value is the blade. */
export function sigswitchLayout(p) {
  return sigswitchCount(p) > SIGSWITCH_MAX_BLADE || p.symbolStyle === 'box' ? 'box' : 'blade';
}
function sigswitchPorts(p) {
  const index = p.criterion === 'index', n = sigswitchCount(p), lay = sigswitchLayout(p);
  const ids = index ? seqIds('u', n) : ['u1', 'u3'];
  const W = lay === 'blade' ? 60 : 80, H = Math.max(60, 20 * n + 20), at = ids.map((_, i) => [0, 20 + 20 * i]);   // inputs on the left, ctrl below
  const data = ids.map((id, i) => port('in', id, ...at[i])), cp = port('in', 'ctrl', W / 2, H);
  return {W, H, ports: [...(index ? [...data, cp] : [data[0], cp, data[1]]), port('out', 'y', W, H / 2)]};
}
{
  const INDEX = {criterion: ['index']};
  const params = {criterion: MODE(['>=', '>', '~=0', 'index'], '>='), threshold: num('0'), n: {...count(2, 2, MAXN), when: INDEX},
    base: {...MODE(['0', '1'], '0'), since: true, when: INDEX}, symbolStyle: {type: 'enum', options: SIGSWITCH_STYLES, default: 'blade', since: true, sameSymbol: [['blade', 'blade-lb', 'blade-tlb']]}};
  const first = sigswitchPorts({});
  def('sigswitch', {prefix: 'SWS', cat: 'routing', layout: sigswitchPorts, W: first.W, H: first.H, ports: first.ports, params});
}
// submodel connection ("Conexão de submodelo"): ONE editor type; `portKind` chooses what it is: e (electrical) | m (rotational mechanical) | th (thermal) | in (signal input of the
// submodel: drives the inside) | out (signal output). Pin ids as the simulator's `port` component: p for physical kinds, y for `in`, u for `out`.
const portName = {name: txt('p1')};
const PORT_KINDS_FS = ['e', 'm', 'th', 'in', 'out'];
{
  const lay = (p) => {
    const k = PORT_KINDS_FS.includes(p.portKind) ? p.portKind : 'e', set = portConductors(p);
    // a grouped port (`conductors`, D12): one bundle pin, as the grouped port of a native component; the instance gets the same bundle pin
    if (set) return {W: 60, H: 40, ports: [{id: 'p', kind: 'bundle', domain: bundleDomain(set).domain, offset: {x: 0, y: 20}}]};
    return {W: 60, H: 40, ports: [k === 'in' ? port('out', 'y', 60, 20) : k === 'out' ? port('in', 'u', 0, 20) : port(k, 'p', 0, 20)]};
  };
  const first = lay({portKind: 'e'});
  def('port', {prefix: 'P', cat: 'routing', W: 60, H: 40, sym: 'port', layout: lay, ports: first.ports, params: {...portName, portKind: {type: 'enum', options: PORT_KINDS_FS, default: 'e'},
    conductors: {type: 'enum', options: ['', 'ABC', 'ABCN', 'AB', 'BC', 'AC', ...DC_LINE_SETS], default: '', since: true, when: {portKind: ['e']}},
    // control pin (C8): a signal input that turns the submodel on (enable) or runs it once at each edge (trigger); drawn on the bottom face of the instance (fastsim/sub-controls.js)
    control: {type: 'enum', options: ['', 'enable', 'trigger'], default: '', since: true, when: {portKind: ['in']}},
    outputs: {type: 'enum', options: ['hold', 'reset'], default: 'hold', since: true, when: {portKind: ['in'], control: ['enable']}},
    states: {type: 'enum', options: ['hold', 'reset'], default: 'hold', since: true, when: {portKind: ['in'], control: ['enable']}},
    edge: {type: 'enum', options: ['rising', 'falling', 'both'], default: 'rising', since: true, when: {portKind: ['in'], control: ['trigger']}},
    runAtStart: {type: 'boolean', default: false, since: true, when: {portKind: ['in'], control: ['trigger']}}}, val: ['name', '']});
}
// scripts: fn(u1..unin, t, S) -> [y1..ynout, S]
dynBlock('script', (p) => ({ins: seqIds('u', countOf(p, 'nin')), outs: seqIds('y', countOf(p, 'nout'))}),
  {prefix: 'SCR', cat: 'scripts', W: 100, params: {fn: txt('myfn'), Ts: num('0', 's'), offset: OFFSET, state: txt(''), args: {...txt(''), since: true}, withTime: {...txt('1'), since: true}, nin: count(2, 1, MAXN), nout: count(2, 1, MAXN)}, val: ['fn', '']});
// C Code Block (docs/C-CONTROLLER-ABI.md): a C project (cFiles: JSON name -> text, cMain: the .c that is compiled; the .h go along). Ts: the fast task; slowRatio: the slow
// task runs every slowRatio fast ticks (0 = none). inNames / outNames take `name` or `name[width]` for vector pins; parNames and args as in the Simple C Function.
dynBlock('c_function', (p) => ({ins: seqIds('u', countOf(p, 'nin')), outs: seqIds('y', countOf(p, 'nout'))}),
  {prefix:'CC', cat:'scripts', W:100, params:{Ts:num('1e-4','s'), slowRatio:{...count(0,0,1000000),since:true}, nin:count(1,1,MAXN), nout:count(1,1,MAXN), inNames:{...txt(''),since:true}, outNames:{...txt(''),since:true}, parNames:{...txt(''),since:true}, args:{...txt(''),since:true}, file:{...txt(''),since:true}, cFrom:{...txt(''),since:true}, cMain:{...txt('main.c'),since:true}, cFiles:{...txt(''),multiline:true}, cWasm:{...txt(''),hidden:true}, cStamp:{...txt(''),hidden:true}}});
// BlackBox Controller: a compiled module (.wasm, ABI v2) imported into the block, with no source. The module's pins and parameter names are copied into nin / nout / inNames /
// outNames / parNames at import; cWasm holds the module (base64), bbName and bbHash (SHA-256) say which file it was. docs/C-CONTROLLER-ABI.md.
dynBlock('blackbox', (p) => ({ins: seqIds('u', countOf(p, 'nin')), outs: seqIds('y', countOf(p, 'nout'))}),
  {prefix:'BB', cat:'scripts', W:100, params:{Ts:num('1e-4','s'), slowRatio:{...count(0,0,1000000),since:true}, nin:count(1,1,MAXN), nout:count(1,1,MAXN), inNames:{...txt(''),since:true}, outNames:{...txt(''),since:true}, parNames:{...txt(''),since:true}, args:{...txt(''),since:true}, file:{...txt(''),since:true}, bbName:{...txt(''),since:true}, bbHash:{...txt(''),since:true}, cWasm:{...txt(''),hidden:true}}});
// Simulated DSP: ADC channels (inputs u1..) -> program -> DAC channels (outputs y1..), triggered every Ts. The program is the C project of the block (prog = c), an imported
// module (blackbox) or none. adc* / dac* take one value (all channels) or one per channel; adcPhys / dacPhys = 1 gives the program volts instead of integer codes. Generic on
// purpose: no chip presets. tConv + tComp is the delay from the trigger to the update of the outputs. docs/C-CONTROLLER-ABI.md, plano-blocos-c-blackbox-dsp.md.
dynBlock('sim_dsp', (p) => { const nout = countOf(p, 'nout'), k = Number(p.npwm ?? 0); if (!Number.isInteger(k) || k < 0 || k > nout) throw new Error(`npwm: 0–${nout}`); return {ins: seqIds('u', countOf(p, 'nin')), outs: [...seqIds('y', nout - k), ...Array.from({length: k}, (_, j) => [`g${j + 1}`, `gn${j + 1}`]).flat()]}; },
  {prefix:'DSP', cat:'scripts', W:110, params:{Ts:num('1e-4','s'), prog:{type:'enum', options:['c','blackbox','none'], default:'c', since:true}, tConv:{...num('0','s'),since:true}, tComp:{...num('0','s'),since:true},
    slowRatio:{...count(0,0,1000000),since:true}, nin:count(1,1,MAXN), nout:count(1,1,MAXN), inNames:{...txt(''),since:true}, outNames:{...txt(''),since:true}, parNames:{...txt(''),since:true}, args:{...txt(''),since:true},
    adcBits:{...num('12'),since:true}, adcMin:{...num('0','V'),since:true}, adcMax:{...num('3.3','V'),since:true}, adcRule:{type:'enum', options:['round','floor'], default:'round', since:true}, adcGain:{...num('1'),since:true}, adcOffset:{...num('0','V'),since:true}, adcPhys:{...num('0'),since:true},
    dacBits:{...num('12'),since:true}, dacMin:{...num('0','V'),since:true}, dacMax:{...num('3.3','V'),since:true}, dacRule:{type:'enum', options:['round','floor'], default:'round', since:true}, dacGain:{...num('1'),since:true}, dacOffset:{...num('0','V'),since:true}, dacPhys:{...num('0'),since:true},
    adcTrigger:{type:'enum', options:['valley','peak','offset'], default:'valley', since:true}, trigOffset:{...num('0','s'),since:true},
    npwm:{...count(0,0,8),since:true}, pwmFreq:{...num('10e3','Hz'),since:true}, pwmCounts:{...num('1000'),since:true}, pwmType:{type:'enum', options:['saw','triangle'], default:'saw', since:true}, pwmReload:{type:'enum', options:['valley','peak','both','immediate'], default:'valley', since:true}, pwmQuant:{type:'enum', options:['signal','carrier','none'], default:'signal', since:true},
    pwmActive:{type:'enum', options:['high','low'], default:'high', since:true}, pwmDead:{...num('0','s'),since:true}, pwmPhys:{...num('0'),since:true},
    file:{...txt(''),since:true}, cFrom:{...txt(''),since:true}, cMain:{...txt('main.c'),since:true}, cFiles:{...txt(''),multiline:true}, cWasm:{...txt(''),hidden:true}, cStamp:{...txt(''),hidden:true}, bbName:{...txt(''),since:true}, bbHash:{...txt(''),since:true}}});
dynBlock('simple_c', (p) => ({ins: seqIds('u', countOf(p, 'nin')), outs: seqIds('y', countOf(p, 'nout'))}),
  {prefix:'C', cat:'scripts', W:100, params:{Ts:num('1e-4','s'), nin:count(1,1,MAXN), nout:count(1,1,MAXN), inNames:{...txt(''),since:true}, outNames:{...txt(''),since:true}, parNames:{...txt(''),since:true}, args:{...txt(''),since:true}, cSource:{...txt('y1 = x1;'),multiline:true}, cWasm:{...txt(''),hidden:true}, cStamp:{...txt(''),hidden:true}}});
// Non-linear state space (S-Function style): dx/dt = f(x,u,t), y = g(x,u,t) (continuous, integrated by the solver) or x[k+1] = f(x,u,k), y = g(x,u,k) (discrete, every Ts).
// f and g (`fn`, `gn`) are functions of scripts.functions; the face of the block shows only the standard equation. nin / nout are the signal ports (u1.., y1..).
const NLSS_DISCRETE = {when: {domain: ['discrete']}}, NLSS_CONTINUOUS = {when: {domain: ['continuous']}};
dynBlock('nlss', (p) => ({ins: seqIds('u', countOf(p, 'nin')), outs: seqIds('y', countOf(p, 'nout'))}),
  {prefix: 'NLS', cat: 'scripts', W: 120, params: {domain: {...MODE(['continuous', 'discrete'], 'continuous'), segmented: true}, nin: count(1, 1, MAXN), nout: count(1, 1, MAXN), x0: txt('[0 0]'), fn: txt('f'), gn: txt('g'), args: txt(''),
    feedthrough: MODE(['no', 'yes'], 'no'), method: {...MODE(['rk4', 'heun', 'rosenbrock', 'euler'], 'rk4'), ...NLSS_CONTINUOUS}, Ts: {...num('1e-3', 's'), ...NLSS_DISCRETE}, offset: {...OFFSET, ...NLSS_DISCRETE}}});
block('probe', ['u'], [], {prefix: 'PRB', cat: 'io', W: 60, params: {name: txt('sig1')}, val: ['name', '']});
// Visualization widgets of the shared Canvas (assets/js/editor/widgets/, adapter fastsim-widgets.js): a sink of one signal that records it under its id.
for (const type of FASTSIM_WIDGET_TYPES) { const w = fastSimWidgetSpec(type); def(type, {prefix: w.prefix, cat: w.cat, sym: w.sym, W: w.W, H: w.H, params: w.params, check: (p) => checkFastSimWidget(type, p), ports: w.ports.map((q) => port(q.dir, q.id, q.offset.x, q.offset.y))}); }
// Channel of the commands of the widgets (W2): the engine block `input` reads, at each step, the value that a slider / switch / button commanded. Not in the palette: the command widgets (W3) are its editor faces.
block('input', [], ['y'], {prefix: 'IN', cat: null, W: 60, params: {initial: num('0')}});
// Signal files (assets/js/fastsim/signal-file.js): the table read is kept in the model (`fileData`, hidden; chosen with the button of the properties).
const choice = (options) => ({type: 'enum', options, default: options[0]});
block('from_file', [], ['y'], {prefix: 'FF', cat: 'io', W: 60, val: ['file', ''], params: {
  file: txt(''), fileData: {...txt(''), when: {timeColumn: ['never']}}, timeColumn: choice(['yes', 'no']), Ts: {...num('1e-4', 's'), when: {timeColumn: ['no']}}, interp: choice(['pwl', 'steps'])}});
block('to_file', ['u'], [], {prefix: 'TF', cat: 'io', W: 60, params: {file: txt('signals.csv'), save: choice(['on-run', 'button'])}, val: ['file', '']});
// ---- data types (appended): complex <-> real, magnitude/angle, explicit conversion to bool/int/real/complex ----
// Complex functions: one palette item, the four chosen by icon. Converting keeps the wires by position (1st input to 1st input, 1st output to 1st output).
const CX_PINS = {real2complex: ['re', 'im', 'z'], complex2real: ['z', 're', 'im'], abs_angle: ['z', 'abs', 'ang'], absval: ['u', 'y']};
const CX_INS = {real2complex: 2, complex2real: 1, abs_angle: 1, absval: 1};
const COMPLEX = {...family('complex', Object.keys(CX_PINS).map((t) => [t, t, 'variant.complex.' + t])),
  role: (id, type) => { const i = CX_PINS[type]?.indexOf(id), n = CX_INS[type]; return i < n ? 'in' + i : 'out' + (i - n); }};
block('real2complex', ['re', 'im'], ['z'], {prefix: 'CX', variants: COMPLEX, cat: 'math', W: 90});
block('complex2real', ['z'], ['re', 'im'], {prefix: 'CX', variants: COMPLEX, cat: 'variant', W: 90});
block('abs_angle', ['z'], ['abs', 'ang'], {prefix: 'CX', variants: COMPLEX, cat: 'variant', W: 90});
block('absval', ['u'], ['y'], {prefix: 'CX', variants: COMPLEX, cat: 'variant', W: 90});
// `round` (to = int only): how a real value becomes an integer (the engine's rounding rules: nearest, down, up or towards zero).
block('datatype', ['u'], ['y'], {prefix: 'DT', cat: 'math', params: {to: {type: 'enum', options: ['bool', 'int', 'real', 'complex'], default: 'real'},
  round: {type: 'enum', options: ['round', 'floor', 'ceil', 'trunc'], default: 'round', since: true, when: {to: ['int']}}}, val: ['to', '']});

/**
 * Editor type -> canonical FAST-SIM type and the params to add. Two kinds: (1) the former per-count types (sum3.., mux3.., script1..), registered as package aliases:
 * documents using them are migrated by fromJSON; (2) the submodel port kinds (port_e..), which stay editor types and map to `port` + `portKind`.
 */
const COUNT_ALIASES = {
  sum3: {type: 'sum'}, sum4: {type: 'sum'},
  mux3: {type: 'mux', params: {n: 3}}, mux4: {type: 'mux', params: {n: 4}}, mux6: {type: 'mux', params: {n: 6}},
  demux3: {type: 'demux', params: {n: 3}}, demux4: {type: 'demux', params: {n: 4}}, demux6: {type: 'demux', params: {n: 6}},
  script1: {type: 'script', params: {nin: 1, nout: 1}}, script3: {type: 'script', params: {nin: 3, nout: 3}},
  script4: {type: 'script', params: {nin: 4, nout: 4}}, script6: {type: 'script', params: {nin: 6, nout: 6}},
};
const BOX_ALIASES = {dtf: {type: 'tf', params: {domain: 'discrete'}}, dss: {type: 'ss', params: {domain: 'discrete'}}, dintegrator: {type: 'integrator', params: {domain: 'discrete'}}, dfilter: {type: 'filter', params: {domain: 'discrete'}}};
export const FASTSIM_ALIASES = Object.freeze({
  ...COUNT_ALIASES, ...PORT_ALIASES, ...BOX_ALIASES,
});
/** Editor tf / ss / integrator -> engine type: `domain=discrete` is `dtf` / `dss` / `dintegrator` (keeps Ts, offset); `discretized` is the same with `dmethod` (and `wc` for prewarp); continuous drops the sampled-only params. `domain` never reaches the engine. */
const DISCRETE_OF = {tf: 'dtf', ss: 'dss', integrator: 'dintegrator', filter: 'dfilter', pid: 'pid'};
export const isUnifiedBox = (type) => type in DISCRETE_OF;
const FORM_ENGINE = {zpk: 'zpk', parallel: 'rpk'};
const FORM_FIELDS_ALL = ['num', 'den', 'z', 'zc', 'p', 'pc', 'k', 'r', 'rc', 'd', 'form', 'formSeen'];   // zc, pc, rc: older [re im] rows, not editor fields any more
function boxToEngine(c) {
  if (!isUnifiedBox(c.type)) return c;
  const {domain, Ts, offset, dmethod, imethod, wc, ...rest} = c.params ?? {};
  if (c.type === 'pid' && domain === undefined) return c;   // already the engine form (netlist, text model): Ts > 0 with dmethod = discretized, Ts > 0 alone = discrete
  const integ = c.type === 'integrator', form = c.type === 'tf' ? (c.params?.form ?? 'polynomial') : 'polynomial';
  let type = DISCRETE_OF[c.type], keep = rest;
  if (c.type === 'tf') {   // layout: polynomial keeps num / den; zpk and parallel are their own engine types (sections, no polynomials)
    const fields = {polynomial: ['num', 'den'], zpk: ['z', 'p', 'k'], parallel: ['r', 'p', 'd']}[form] ?? ['num', 'den'];
    keep = Object.fromEntries(Object.entries(rest).filter(([k]) => !FORM_FIELDS_ALL.includes(k) || fields.includes(k)));
    if (FORM_ENGINE[form]) type = null;
  }
  const sampled = domain === 'discretized' || domain === 'discrete';
  if (sampled) {
    const out = {...keep, Ts: Ts ?? '1e-4', ...(offset !== undefined ? {offset} : {})};
    if (domain === 'discretized') { out.dmethod = dmethod || 'tustin'; if (out.dmethod === 'prewarp' && wc !== undefined) out.wc = wc; }
    else if (integ) out.imethod = imethod || 'forward';
    return {...c, type: FORM_ENGINE[form] ?? type, params: out};
  }
  return {...c, type: FORM_ENGINE[form] ?? c.type, params: keep};
}
/**
 * Engine form of an editor voltmeter: the canonical `voltmeter`, with `grounded=1` (ports p, v) when referred to ground (`circle`, `name`) and
 * without it (ports p, n, v) when differential. The drawing parameters stay in `params` as presentation data (ignored by the engine, STRING_PARAMS).
 * A canonical voltmeter (netlist, text model: no `symbolStyle`) passes unchanged.
 */
function meterToCanonical(c) {
  const p = c.params ?? {};
  if (c.type === 'ammeter' && 'symbolStyle' in p) return ammeterToCanonical(c);
  if (c.type !== 'voltmeter' || !('symbolStyle' in p)) return {...c};
  const t = voltmeterTraits(p), params = {...p};
  delete params.grounded; delete params.output;   // engine flag grounded=1 only when referred to ground; the output is whether `v` is connected ...
  // ... except a circle whose output is on: `output=1` keeps the pin when nothing is connected to v (toNetlist drops it when v is)
  if ((t.style === 'circle' || t.style === 'differential') && t.output) params.output = 1;
  if (!t.named) delete params.name;
  if (t.style !== 'signs') { delete params.signHeight; delete params.signGap; }
  if (t.grounded) params.grounded = 1;
  return {...c, type: 'voltmeter', params: trimAnalysis(params)};
}
/**
 * Engine form of an editor ammeter: the canonical `ammeter` (ports p, n, i always; `i` unconnected = no output). Presentation data kept: `symbolStyle`
 * (not circle), `name` (arrow, named hall), `output=1` (a circle whose output is on: keeps the pin with nothing on i; toNetlist drops it when i is).
 */
function ammeterToCanonical(c) {
  const t = ammeterTraits(c.params), params = {...c.params};
  delete params.output; if (!t.named) delete params.name;
  if (t.style === 'circle' && t.output) params.output = 1;
  return {...c, type: 'ammeter', params: trimAnalysis(params)};
}
/** Canonical (FAST-SIM.md section 4) form of one component: aliased types become the base type + params (counts already are params). Returns a new object. */
export function normalizeComponent(c) {
  let alias = FASTSIM_ALIASES[c.type];
  // engine dtf / dss / dintegrator written with `dmethod` (netlist, text model): the continuous model discretized by Ts, not coefficients already in z
  if (c.type in BOX_ALIASES && String(c.params?.dmethod ?? '').trim()) alias = {...alias, params: {domain: 'discretized'}};
  return measureToEngine(quantizerToEngine(boxToEngine(alias ? {...c, type: alias.type, params: {...c.params, ...(alias.params ?? {})}} : meterToCanonical(c))));
}
/** Measurement block -> engine: `domain` = discrete keeps Ts and offset; continuous (or no `domain`) drops them: the block reads every step. */
function measureToEngine(c) {
  if (!MEASURE_TYPES.includes(c.type)) return c;
  const {domain, ...params} = c.params ?? {};
  if (domain !== 'discrete') { delete params.Ts; delete params.offset; }
  return {...c, params};
}
/** quantizer with a sampling period (Ts other than 0 / empty) -> the engine's `quantizer_s` (sample, quantize and hold); without Ts it stays the pure `quantizer`. */
function quantizerToEngine(c) {
  if (c.type !== 'quantizer') return c;
  let params = {...c.params};
  // bits and levels are one setting (levels = 2^bits, the engine reads levels): a netlist that gives only bits must not get the default levels
  if (params.bits !== undefined && params.levels === undefined) { const b = evalConstant(params.bits); params.levels = b !== null ? fmtNum(2 ** b) : `2^(${params.bits})`; }
  const Ts = params.Ts;
  if (Ts === undefined || Ts === '' || Number(Ts) === 0) { delete params.Ts; return {...c, params}; }
  return {...c, type: 'quantizer_s', params};
}
/**
 * Canonical voltmeter / ammeter (netlist, text model) -> editor params: the layout parameters it carries (a plain circle by default). Other types: null.
 */
const meterAnalysisParams = (params) => {   // the period analyses asked on a meter (booleans) and their period, kept through the text model and the diagram
  const on = (v) => v === true || v === 1 || v === '1' || v === 'true', out = {};
  for (const k of ANALYSIS_FLAGS) if (on(params[k])) out[k] = true;   // only what is asked: a meter without analyses stays as before
  const period = params.analysisPeriod === undefined ? '' : String(params.analysisPeriod).trim();
  if (period !== '' && (Object.keys(out).length || period !== ANALYSIS_DEFAULT_PERIOD)) out.analysisPeriod = period;
  return out;
};
export function canonicalMeterParams(type, params = {}) {
  const base = canonicalMeterLayout(type, params);
  return base ? {...base, ...meterAnalysisParams(params)} : null;
}
function canonicalMeterLayout(type, params = {}) {
  if (type === 'ammeter') {
    const out = {symbolStyle: AMMETER_STYLES.includes(params.symbolStyle) ? params.symbolStyle : 'circle'};
    if (typeof params.name === 'string' && params.name !== '' && out.symbolStyle !== 'circle') out.name = params.name;
    if (out.symbolStyle === 'arrow' && !out.name) out.symbolStyle = 'circle';   // an arrow without its name cannot be drawn: plain circle
    out.output = out.symbolStyle === 'circle' && (params.output === true || Number(params.output) === 1);   // the caller also turns it on when `i` is connected
    return out;
  }
  if (type !== 'voltmeter') return null;
  const g = params.grounded, grounded = g === true || g === 1 || g === '1' || g === 'true', out = {symbolStyle: 'circle'};
  for (const k of METER_LAYOUT) if (params[k] !== undefined && params[k] !== '') out[k] = params[k];
  const style = VOLTMETER_STYLES.includes(out.symbolStyle) ? out.symbolStyle : 'circle', t = voltmeterTraits({...out, symbolStyle: style});
  if (t.grounded !== grounded) out.symbolStyle = grounded ? 'circle' : 'differential';   // a style that does not fit (e.g. signs with grounded=1): the plain circle of that reference
  out.output = out.output === true || Number(out.output) === 1;   // the caller (netlist-diagram.js) also turns it on when `v` is connected
  return out;
}
/** Editor document -> same document with every component in canonical form (used for the simulation payload). */
export function normalizeDiagram(diagram) {
  return diagram && Array.isArray(diagram.components) ? {...diagram, components: diagram.components.map(normalizeComponent)} : diagram;
}

export const FASTSIM_CATEGORIES = Object.freeze([
  'electrical', 'measures', 'io', 'widgets', 'math', 'linear', 'discrete', 'logic', 'routing', 'scripts', 'machines', 'mechanical', 'thermal',
].map((id) => Object.freeze({id, types: Object.freeze(Object.entries(SPECS).filter(([, s]) => s.cat === id).map(([t]) => t))})));

/**
 * Specification (symbol size, ports, params, category) of an editor type, for the symbol renderer. Types whose pins depend on their
 * parameters (sum, product, mux, demux, script) take the component's `params`: box and ports follow the count.
 */
export function getSpec(type, params) {
  const s = SPECS[type];
  if (!s?.layout || !params) return s;
  try { return {...s, ...s.layout(params)}; } catch { return s; }
}

// A sum's `signs` must be one + or - per input (1..16): the number of inputs is its length.
// The layout (symbolStyle) defines the number of signs: choosing a layout sets them, changing the signs or `over` picks the layout that fits.
const padSigns = (s, n) => (String(s ?? '').replace(/[^+-]/g, '') + '+'.repeat(n)).slice(0, n);
const sumDerive = (params, changed) => {
  try {
    if (changed === 'symbolStyle') {
      const st = params.symbolStyle, n = st === 'circle-sigma' ? 1 : st === 'circle' || st === 'circle-tb' ? 2 : st === 'circle3' ? 3 : Math.max(String(params.signs ?? '').length, 4);
      return {set: {signs: padSigns(params.signs, n), over: st === 'circle-sigma' ? 'elements' : 'ports'}};
    }
    if (changed === 'over') {
      return params.over === 'elements' ? {set: {signs: padSigns(params.signs, 1), symbolStyle: 'circle-sigma'}}
        : {set: {...(params.symbolStyle === 'circle-sigma' ? {symbolStyle: 'circle', signs: padSigns(params.signs, 2)} : {})}};
    }
    // typing several signs on a vector sum (over = elements) leaves the vector form: back to scalar inputs, whatever the order the inspector applies the fields in
    if (changed === 'signs' && params.over === 'elements' && signsCount(params) !== 1) {
      return {set: {over: 'ports', symbolStyle: circleStyleFor(params.symbolStyle === 'circle-sigma' ? 'circle' : params.symbolStyle, signsCount(params))}};
    }
    if (changed === 'signs' && params.over !== 'elements') {
      const n = signsCount(params);
      return {set: {symbolStyle: params.symbolStyle === 'box' ? 'box' : circleStyleFor(params.symbolStyle === 'circle-sigma' ? 'circle' : params.symbolStyle, n)}};
    }
    const n = signsCount(params);
    if (params.over === 'elements' && n !== 1) throw new Error('over=elements: a single sign');
    return {};
  } catch (e) { return {error: e.message}; }
};
/** Quantizer: bits and levels are the same setting (levels = 2^bits): changing one rewrites the other when the typed value is a constant (an expression with variables leaves the other alone). */
const fmtNum = (v) => formatSig(v, 12);   // 12 significant digits for editable fields (netlist-expand uses 15)
const quantizerDerive = (params, changed) => {
  if (changed === 'bits') { const b = evalConstant(params.bits); return b !== null && b >= 0 && b <= 64 ? {set: {levels: fmtNum(2 ** b)}} : {}; }
  if (changed === 'levels') { const l = evalConstant(params.levels); return l !== null && l > 1 ? {set: {bits: fmtNum(Math.log2(l))}} : {}; }
  return {};
};
/**
 * tf layout switch: converts the typed data to the new layout ONLY when that is numerically safe (polynomial -> zpk by roots; zpk -> parallel with distinct,
 * separated poles). Otherwise the new layout keeps its own fields; nothing of the old layout is erased, so going back restores it. `formSeen` is the layout
 * the fields were last in (hidden).
 */
const tfDerive = (params, changed) => {
  if (changed !== 'form') return {};
  const from = params.formSeen ?? 'polynomial', to = params.form;
  if (from === to) return {};
  const r = convertTfLayout(params, from, to, params.domain);
  return {set: {...(r?.set ?? {}), formSeen: to}};
};
/** Choosing `wrap-pause` turns the unset limits (-inf / inf) into -pi / pi (the turn of an angle); leaving it undoes that, if they were not edited. */
const integratorDerive = (params, changed) => {
  if (changed !== 'layout') return {};
  const lo = String(params.lower ?? '').trim(), hi = String(params.upper ?? '').trim();
  if (params.layout === 'wrap-pause') return /^-?inf$/i.test(lo) && /^\+?inf$/i.test(hi) ? {set: {lower: '-pi', upper: 'pi'}} : {};
  return lo === '-pi' && hi === 'pi' ? {set: {lower: '-inf', upper: 'inf'}} : {};
};
// A product's layout defines its number of inputs (square 2, square3 3; the rectangle keeps the count); changing the count picks the layout that fits.
const productDerive = (params, changed) => {
  try {
    const n = countOf(params, 'n');
    if (changed === 'symbolStyle') return params.symbolStyle === 'square' ? {set: {n: 2}} : params.symbolStyle === 'square3' ? {set: {n: 3}} : {};
    if (changed === 'n') return {set: {symbolStyle: productLayout(params)}};
    return n > 3 && params.symbolStyle !== 'rect' ? {set: {symbolStyle: 'rect'}} : {};
  } catch (e) { return {error: e.message}; }
};
// A signal switch with `criterion: index` and more than 3 inputs only has the rectangle: changing the count picks it.
const sigswitchDerive = (params, changed) => (changed === 'n' && params.criterion === 'index' && sigswitchLayout(params) === 'box' && params.symbolStyle !== 'box' ? {set: {symbolStyle: 'box'}} : {});
const transformerDerive = (p, changed) => {
  const a = evalConstant(p.L1), b = evalConstant(p.L2), root = Math.sqrt(a * b);
  if (!(a > 0 && b > 0)) return {};
  if (changed === 'mut') { const m = evalConstant(p.mut); return m !== null ? {set: {k: fmtNum(m / root)}} : {}; }
  if (['L1', 'L2', 'k'].includes(changed)) { const k = evalConstant(p.k); return k !== null ? {set: {mut: fmtNum(k * root)}} : {}; }
  return {};
};
// transformer3ph with `input` = plate: the nameplate data (line voltages, z%, x/r, i0%, P0%) are converted to n, r, ll, lm and rpar once, in the same edit (transformer-nameplate.js)
const PLATE_FIELDS = ['inputMode', 'Snom', 'Vn1', 'Vn2', 'zpct', 'xr', 'i0pct', 'p0pct', 'fn', 'conn1', 'conn2', 'phases'];
function plateDerive(p, changed) {
  // leaving the plate form (the user picks `electrical`, the view goes back to conventional or there are three windings): the physics must not change, so the values the plate gives are
  // written into the electrical fields now (a component that came from text may never have had them); a plate that is not plain numbers cannot be converted: an explicit error, never the defaults
  const leaving = (changed === 'inputMode' && p.inputMode === 'electrical') || (p.inputMode === 'plate' && ((changed === 'windings' && String(p.windings) === '3') || (changed === 'view' && p.view !== 'uni')));
  if (leaving) {
    const r = plateModelParams(p, fmtNum);   // windings 1 and 2 keep what the plate gave them when a third winding is added; the tertiary starts at its own defaults
    return r.ok ? {set: {...r.set, ...(p.inputMode === 'plate' ? {inputMode: 'electrical'} : {})}} : {error: `${r.error}; converta a placa em números antes de sair do modo de placa`};
  }
  if (p.inputMode !== 'plate' || !PLATE_FIELDS.includes(changed)) return {};
  const r = plateModelParams(p, fmtNum);   // the same conversion the model compiler applies to any plate-form component (transformer-nameplate.js)
  return r.ok ? {set: r.set} : {error: r.error};
}
const derive = (type) => type === 'transformer3ph' ? plateDerive : type === 'transformer' ? transformerDerive : type === 'sum' ? sumDerive : type === 'product' ? productDerive : type === 'sigswitch' ? sigswitchDerive : type === 'integrator' ? integratorDerive : type === 'quantizer' ? quantizerDerive : type === 'tf' ? tfDerive : type === 'filter' ? filterDerive : type === 'pid' ? pidDerive : undefined;

/** Measurement blocks with a sampling period (0 = continuous). */
export const MEASURE_TYPES = Object.freeze(['rms_mean', 'power_meter', 'power_split', 'harmonic_meter', 'pll']);
/** Blocks with a sampling period Ts (tf / ss only when `domain` is discrete). Ts is their only rate field: fs and ωs are results, shown under it in the inspector (fieldHint). */
export const hasPeriod = (c) => ['sampler', 'zoh', 'delay', 'delayn', 'circbuf', 'quantizer', 'script', 'simple_c', 'c_function', 'blackbox', 'sim_dsp', 'expression'].includes(c.type) || (MEASURE_TYPES.includes(c.type) && c.params?.domain !== 'continuous') || (['nlss', 'timer', 'sample_hold', 'latch', 'lut', 'edge_detect', 'counter', 'fsm', 'rate_limiter', 'relay', 'backlash'].includes(c.type) && c.params?.domain === 'discrete') || (c.type === 'unwrap' && c.params?.mode !== 'wrap' && c.params?.domain === 'discrete') || ((c.type === 'tf' || c.type === 'ss' || c.type === 'integrator' || c.type === 'pid') && (c.params?.domain === 'discrete' || c.params?.domain === 'discretized'));
/** Two small lines "fₛ = … Hz" and "ωₛ = … rad/s" for a constant Ts (an expression with model variables gives none: it is known only when the simulation runs). */
export function rateReadoutLines(component) {
  if (!hasPeriod(component)) return [];
  const r = rateReadout(component.params?.Ts);
  return r ? [`fₛ = ${r.fs}`, `ωₛ = ${r.ws}`] : [];
}
const PERIOD_TYPES = new Set(['sampler', 'zoh', 'delay', 'delayn', 'circbuf', 'quantizer', 'script', 'simple_c', 'c_function', 'blackbox', 'sim_dsp', 'expression', 'nlss', 'tf', 'ss', 'integrator', 'filter', 'pid', 'timer', 'sample_hold', 'latch', 'lut', 'edge_detect', 'counter', 'fsm', 'unwrap', 'rate_limiter', 'relay', 'backlash', ...MEASURE_TYPES]);
const periodHint = (name, raw, params) => {
  if (name !== 'Ts') return null;
  const r = rateReadout(raw);
  return r ? `fₛ = ${r.fs}   ·   ωₛ = ${r.ws}` : null;
};

export function integratorHint(name, raw, params) {
  if (name !== 'ki') return periodHint(name, raw, params);
  if (params.domain === 'discrete') return null;
  const text = String(raw ?? '').trim();
  const value = text === '' ? NaN : Number(text);
  if (!Number.isFinite(value)) return 'Tᵢ = 1 / Kᵢ';
  if (value === 0) return 'Tᵢ = ∞';
  return `Tᵢ = ${Number((1 / value).toPrecision(8))} s`;
}

/**
 * Pivot (centre of rotation / flip) of an editor type: the centre of its symbol box, rounded half-up to the 10 px grid so that rotating or flipping about it keeps
 * every pin on the grid (the Spice package does the same with `snapCenter`). Without it the document falls back to the local origin, the box's top-left corner,
 * and a resistor placed on the canvas swung around a corner instead of its middle.
 */
const PIVOT_GRID = 10;
export const pivotOfBox = (W, H) => ({x: Math.floor(W / 2 / PIVOT_GRID + 0.5) * PIVOT_GRID, y: Math.floor(H / 2 / PIVOT_GRID + 0.5) * PIVOT_GRID});
/**
 * Valores em pu ou % nos campos de `PU_FIELD_PARAMS` (R, L e C dos elementos e a impedância da falta; docs/SEP-BASES.md, B5): só dentro de uma Região SEP. O editor recusa a digitação fora dela; se a base da zona é válida quem confere é a regra
 * registrada por `fastsim/pu-guard.js` (precisa compilar a rede, o que este módulo não importa). Mover para fora ou apagar a região é sinalizado na hora (`puIssues`) e a simulação para.
 */
let puGuardRule = null;
export const setPuFieldGuard = (fn) => { puGuardRule = typeof fn === 'function' ? fn : null; };
const puLang = () => globalThis.document?.documentElement?.lang || 'pt-BR';
function puGuard(state, comp, name, value) {
  if (!PU_FIELD_PARAMS[comp.type]?.includes(name) || typeof value !== 'string' || !parsePuField(value)) return null;
  if (!regionOfMember(state.components, comp.id)) return regionMessage({code: 'pu-field-no-region', ref: `${comp.id}.${name}`, component: comp.id}, puLang());
  return puGuardRule ? puGuardRule(state, comp, name, value, puLang()) : null;
}
function descriptor(type, s) {
  if (s.fitDisplay) return {...descriptorWithoutFit(type, s), fitDisplay: s.fitDisplay, ...(s.displayMaxWidth ? {displayMaxWidth: s.displayMaxWidth} : {})};
  return descriptorWithoutFit(type, s);
}
function descriptorWithoutFit(type, s) {
  return {prefix: s.prefix, label: type, primaryValueParam: s.val?.[0] ?? ({sampler: 'Ts', delayn: 'N', quantizer: 'bits'}[type] ?? null), pivot: pivotOfBox(s.W ?? 60, s.H ?? 40), ...(PERIOD_TYPES.has(type) ? {fieldHint: type === 'integrator' ? integratorHint : type === 'filter' ? filterHint : type === 'pid' ? pidHint : periodHint} : {}), ...(s.obsoleteParams ? {obsoleteParams: s.obsoleteParams} : {}), ports: s.layout ? (params) => s.layout(params).ports : s.ports, params: s.params, ...(s.netLabel ? {netLabel: s.netLabel} : {}), ...(derive(type) ? {derive: derive(type)} : {}),
    ...(s.check ? {check: s.check} : {}), ...(PU_FIELD_PARAMS[type] ? {guardParam: puGuard} : {}), ...(s.portCarry ? {portCarry: s.portCarry} : {}), ...(type === 'line' ? {nameHidden: (p) => p.view === 'uni' && p.lineModel === 'impedance'} : {}), ...(s.variants ? {variants: s.variants} : {}), ...(s.levels ? {levels: s.levels} : {}), ...(s.tie ? {tie: true} : {}), ...(s.gear ? {gear: true} : {}), ...(type === 'voltmeter' ? {across: true} : {})};   // a voltmeter keeps a wire under it between its pins (joinPortsToWires)
}
/**
 * A three-phase part of the SEP that has no wire yet takes the phases of the lateral it is connected to (docs/SEP-LATERALS.md): a new line, load, switch or bank joined to a bundle `b.e#A` becomes a
 * phase-A one. Only from the default ABC: phases chosen by the person, and a wired part, are never changed, and a mismatch is then refused by the connection rule. A transformer takes the units whose winding
 * on that side gives exactly those phases, when only one choice does.
 */
function adaptPhases(c, portId, q, state) {
  const bundle = q.kind === 'bundle' ? parseBundleDomain(q.domain) : null;
  if (!bundle?.identified || !SPECS[c.type]?.params?.phases || state.wires.some((w) => [w.from, w.to].some((e) => e.componentId === c.id))) return null;
  const tap = c.type === 'phase_tap', set = bundle.set;
  if (!PHASE_SETS.includes(set) || set === 'ABC' || (tap ? portId !== 'Q' || c.params.phases !== 'A' : (c.params.phases ?? 'ABC') !== 'ABC')) return null;
  if (c.type !== 'transformer3ph') return {phases: set};
  const fits = PHASE_SETS.filter((s) => s !== 'ABC' && windingPhases({...c.params, phases: s}, 'HXT'.indexOf(portId)) === set);
  return 'HXT'.includes(portId) && fits.length === 1 ? {phases: fits[0]} : null;
}
/**
 * Join/split (mux/demux) detect their lines from the wiring, line by line. A member pin without a wire takes the kind of the port it is connected to (physical port -> that line
 * becomes e/m/t; signal -> s); a bundle pin connected to a bundle takes its whole line list (block still without wires). Turning a vector block into a bundle needs its
 * vector pin free. A pin that already has a wire never changes: the normal connection rule then refuses a mismatch (red X).
 */
function adaptToConnection({component: c, portId, otherPort: q, state}) {
  if (c.type !== 'mux' && c.type !== 'demux') return adaptPhases(c, portId, q, state);
  const join = c.type === 'mux', bundlePin = join ? 'y' : 'u', wired = (id) => state.wires.some((w) => [w.from, w.to].some((e) => e.componentId === c.id && e.portId === id));
  const n = Number(c.params.n), lines = aggLines(c.params);
  if (portId === bundlePin) {
    if (q.kind !== 'bundle' || state.wires.some((w) => [w.from, w.to].some((e) => e.componentId === c.id))) return null;
    if (aggConductors(c.params)) return null;   // explicit conductors are preserved: a different bundle is refused by the connection rule, never adopted
    const idb = parseBundleDomain(q.domain);
    if (idb?.identified && isBundleBlock(c.params)) return null;   // a block already configured as a (anonymous) bundle keeps it: only a NEW block (vector, no lines) adopts identified conductors
    if (idb?.identified) return idb.size <= MAXN && (idb.set !== aggConductors(c.params) || c.params.as !== 'bundle') ? {n: idb.size, conductors: idb.set, lines: '', as: 'bundle'} : null;
    const m = /^b\.([emts]+)$/.exec(q.domain);
    return m && m[1].length >= 2 && m[1].length <= MAXN && (m[1] !== lines.join('') || m[1].length !== n || c.params.as !== 'bundle') ? {n: m[1].length, lines: m[1], as: 'bundle'} : null;
  }
  if (aggConductors(c.params)) return null;   // identified bundle: every line is an electrical conductor, nothing to detect
  const i = Number(portId.slice(1)) - 1;
  if (!(i >= 0 && i < n) || wired(portId)) return null;
  const code = q.kind === 'electrical' ? ({electrical: 'e', mechanical: 'm', thermal: 't'})[q.domain] : q.kind === 'signal-in' || q.kind === 'signal-out' ? 's' : null;
  if (!code || code === lines[i]) return null;
  if (!isBundleBlock(c.params) && code !== 's' && wired(bundlePin)) return null;   // the vector pin is wired to a signal: keep it a vector (the connection is then refused)
  const next = lines.map((x, k) => (k === i ? code : x));
  return {lines: next.join(''), ...(next.some((x) => x !== 's') ? {as: 'bundle'} : {})};
}
/**
 * Engine (canonical, FAST-SIM.md section 4) descriptor of the voltage sensor: `voltmeter` (p, n, v), or (p, v) with `grounded=1` (reads V(p); model.js portSpecs).
 * Its other parameters are presentation only (the editor drawing, kept by text models): `name` (signal name of the `name` / `signs` styles, also
 * recorded as a signal name), `symbolStyle`, `signHeight`, `signGap`, `output` (1: a circle keeps its output pin with nothing connected to v; written
 * only then). Pin positions = the standard circle of the editor voltmeter (only ids and directions matter to the engine).
 */
const ANALYSIS_FLAGS = ['analysisMean', 'analysisRms', 'analysisIntegral', 'analysisIntegral2'], ANALYSIS_DEFAULT_PERIOD = '20e-6';
/** Engine form of the analysis properties of a meter: dropped when nothing is asked (and the period is the default), so plain meters keep their canonical form. */
const trimAnalysis = (params) => {
  const on = (v) => v === true || v === 1 || v === '1' || v === 'true', asked = ANALYSIS_FLAGS.some((k) => on(params[k]));
  for (const k of ANALYSIS_FLAGS) if (!on(params[k])) delete params[k]; else params[k] = 1;
  if (!asked && String(params.analysisPeriod ?? '').trim() === ANALYSIS_DEFAULT_PERIOD) delete params.analysisPeriod;
  else if (!asked && params.analysisPeriod === undefined) delete params.analysisPeriod;
  return params;
};
const ANALYSIS_CANONICAL = {analysisMean: num('0', ''), analysisRms: num('0', ''), analysisIntegral: num('0', ''), analysisIntegral2: num('0', ''), analysisPeriod: txt('20e-6')};
const canonicalMeter = (type, ports) => Object.freeze({prefix: 'VM', label: type, ports: Object.freeze(ports),
  params: Object.freeze({...ANALYSIS_CANONICAL, grounded: num('0', ''), name: txt(''), symbolStyle: txt('circle'), signHeight: num(String(SIGN_HEIGHT.default), 'px'), signGap: num(String(SIGN_GAP.default), 'px'), output: num('0', '')})});
const CANONICAL_METERS = Object.freeze({
  voltmeter: canonicalMeter('voltmeter', [port('e', 'p', 20, 0), port('e', 'n', 20, 60), port('out', 'v', 60, 30)]),
  // the current sensor: ports p, n, i always (the editor pins of the circle with output); presentation params symbolStyle, name, output (as above)
  ammeter: Object.freeze({prefix: 'AM', label: 'ammeter', ports: Object.freeze([port('e', 'p', 0, 10), port('e', 'n', 40, 10), port('out', 'i', 20, 30)]),
    params: Object.freeze({...ANALYSIS_CANONICAL, name: txt(''), symbolStyle: txt('circle'), output: num('0', '')})}),
});
/** Pins of the transformers before they took the EEVL Spice layout (format 4): odd windings on the left, even on the right, 40 px per row, pins 20 px apart.
 *  Documents of format 4 are migrated by document.js (geometryStep): the pins move, the wires follow. */
const OLD_TRANSFORMER_PINS = Object.freeze(Object.fromEntries([2, 3, 4, 5, 6].map((nw) => [nw === 2 ? 'transformer' : 'transformer' + nw, Object.freeze({shift: Object.freeze({x: 0, y: 0}), ports: Object.freeze(Object.fromEntries(
  Array.from({length: nw}, (_, i) => i + 1).flatMap((k) => { const x = k % 2 ? 0 : 60, y = 10 + 40 * ((k - 1) >> 1), [a, b] = transformerPortIds(nw, k); return [[a, {x, y}], [b, {x, y: y + 20}]]; })))})])));
export const fastsimDomain = Object.freeze({
  id: FASTSIM_DOMAIN_ID, adaptToConnection, legacy: Object.freeze({4: OLD_TRANSFORMER_PINS}),
  types: Object.freeze({...Object.fromEntries(Object.entries(SPECS).filter(([, s]) => s.cat !== '_engine').map(([t, s]) => [t, descriptor(t, s)])),
    drawing: canvasDrawingDescriptor, note: canvasNoteDescriptor, [SEP_REGION_TYPE]: sepRegionDescriptor}),
  aliases: Object.freeze(Object.fromEntries(Object.entries({...COUNT_ALIASES, ...LABEL_ALIASES, ...PORT_ALIASES, ...BOX_ALIASES}).map(([t, a]) => [t, Object.freeze({type: a.type, params: Object.freeze({...(a.params ?? {})}), ...(a.portMap ? {portMap: a.portMap} : {})})]))),
});
/** Types of the engine and of the text models: the editor types, with the canonical voltage and current sensors in place of the editor meters (see CANONICAL_METERS). */
// Engine descriptors of the boxes: tf / ss are continuous only (the discrete forms are dtf / dss, see boxToEngine).
const ENGINE_BOXES = {...Object.fromEntries([['tf', TF_C], ['ss', SS_C], ['dtf'], ['dss']].map(([t, base]) => [t,
  descriptor(t, base ? {...SPECS[t], params: {...base, cols: SPECS[t].params.cols, rows: SPECS[t].params.rows}} : SPECS[t])])),
  integrator: descriptor('integrator', {...SPECS.integrator, params: INT_PARAMS}), dintegrator: descriptor('dintegrator', SPECS.dintegrator),
  filter: descriptor('filter', {...SPECS.filter, params: Object.fromEntries(Object.entries(FILTER_PARAMS).filter(([k]) => !['domain', 'Ts', 'offset', 'dmethod'].includes(k)))}), dfilter: descriptor('dfilter', SPECS.dfilter),
  pid: descriptor('pid', {...SPECS.pid, params: {...Object.fromEntries(Object.entries(PID_PARAMS).filter(([k]) => k !== 'domain').map(([k, s]) => [k, s.when?.domain ? {...s, when: Object.fromEntries(Object.entries(s.when).filter(([w]) => w !== 'domain'))} : s])), Ts: num('0', 's'), offset: OFFSET, dmethod: {type: 'string', default: '', since: true}, wc: {...txt(''), unit: 'rad/s', since: true}}}),
  zpk: descriptor('zpk', SPECS.zpk), rpk: descriptor('rpk', SPECS.rpk)};
export const FASTSIM_MODEL_TYPES = Object.freeze({...fastsimDomain.types, ...CANONICAL_METERS, ...ENGINE_BOXES, quantizer_s: descriptor('quantizer_s', SPECS.quantizer_s)});

