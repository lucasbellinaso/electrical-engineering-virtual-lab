// Math functions and Logic blocks of the analog package (EEVL Spice): descriptors, the `E VALUE` card and the `* @block`
// layout line that lets text -> diagram recognise a block (docs/SHARED-COMPONENTS.md 3.2, 3.3 and 8; docs/VISUAL-EDITOR.md).
// No DOM, no eval/Function. The expressions come from block-expressions.js (compileBlock) and are checked by the
// behavioral expression parser; the drawing data comes from the shared editor module block-symbols.js.
//
// Contract (implemented):
// - A block is ONE card `E<name> <out> 0 VALUE={<expression of v(node)>}`: the output is a voltage referred to ground, the
//   inputs are nodes only SENSED by the expression (no load). The card alone is valid SPICE (B-source style) and is what the
//   solver runs (operating point, DC sweep, transient and small-signal AC: nonlinear-ac.js linearises the expression at the operating
//   point; at an exact threshold or other non-differentiable point the AC is refused with AC_BEHAVIORAL_NONDIFFERENTIABLE).
// - `* @block <id> <type> key=value ...` (layout comment, written by buildNetlist(doc,{layout:true})) names the block type and
//   its parameters. Text -> diagram recognises the block ONLY when the card is exactly the expression compiled from that line
//   (whitespace and letter case aside); the input order is recovered by aligning the voltage references of the card with those
//   of the compiled template. Otherwise the card is imported as written, as a generic behavioral source (type
//   `behavioral_source`), with a warning; a card without `@block` is imported the same way without a warning.
// - Generic behavioral sources keep sensed nodes renamed to in1..inN (renameVoltageNodes preserves the rest).
//   Voltage uses `E<name> <out> <ref> VALUE={...}`; current uses `G<name> <out> <ref> VALUE={...}` and
//   flows from out to ref. The separate hidden G descriptor preserves SPICE designators while sharing this implementation.
// - Logic gates and the Comparator take `vs` (V, default 0): 0 is the hard `if` step; vs > 0 compiles the smooth tanh form of
//   block-expressions.js (written in `* @block` only when ≠ 0, so netlists without it are unchanged byte for byte).
// - Delay (`math_delay`, dynamic): H(s) = 1/(1 + sT/ln 2) (`lag1`, the step crosses 50 % at t = T, monotone), or the Padé
//   approximants of e^{-sT} of order 1 / 2 (`pade1`/`pade2`: all-pass, undershoot/feedthrough on edges; for smooth signals only).
//   DC gain 1; initial state = the operating point (as every LAPLACE card). Without `* @block` its card imports as Transfer Function.
// - Dynamic blocks (Integrator, Derivative, Transfer Function, Delay; `dynamic: true`) are ONE card
//   `E<name> <out> 0 LAPLACE {v(<in>)} = {<H(s)>}` (laplace-source.js: operating point, DC sweep, AC and transient). Integrator:
//   H = 1/s, optional initial output y0 (V) written as `.ic V(__eevl_lap_<name>_x1)=y0` (blockExtraLines; absorbed back into the
//   block on import only when its `* @block` declares the same y0). Derivative: the FILTERED derivative H = s/(1+s/ωf), ωf = 2π·ff with ff in Hz (never the pure s). Transfer Function:
//   H = N(s)/D(s) from the coefficient lists `num` and `den` (descending powers; proper, order <= 8). With `* @block` the card is
//   recognised only when its H(s) text and its single-ended input are exactly the compiled ones. A LAPLACE card without `* @block`
//   (or whose `@block` does not match, with a `block-mismatch` warning) is imported by inferLaplaceBlock: Integrator when its H(s)
//   text is exactly `1/s`, Derivative when it is exactly the text the block writes, `s/(1+s/<2π·ff>)`, otherwise Transfer Function
//   with num/den as the polynomials of H(s) (parseLaplaceRational: as written, D not normalized, so the rewritten card realizes the
//   same rational TF). Not imported (diagnostic `unsupported-laplace`): differential input V(a,b) with b ≠ 0, output not referred to
//   ground, coefficients that do not survive the text round trip exactly. Invalid H(s) (improper, order > 8, functions, V(), TEMP)
//   is already a parse error of the card.
import {parseNumber} from '../../../vendor/spice-ts/solver/dist/parser/tokenizer.js';
import {compileBlock, MATH_FUNCTIONS, VS_MIN, VS_MAX} from '../../circuits/block-expressions.js';
import {parseBehavioralExpression, renameVoltageNodes, voltageReferences} from '../../circuits/behavioral-expression.js';
import {parseLaplaceTransform, parseLaplaceRational, parseLaplaceCard, splitLaplaceCard, firstOrderInitialState} from '../../circuits/laplace-source.js';
import {blockInputPins, blockReferencePin, blockSymbol, BLOCK_OUTPUT, BLOCK_SYMBOL_STYLES, BLOCK_WIDTH, SUM_CIRCLE_MAX_INPUTS, circleStyleFor} from '../block-symbols.js?v=1.1.183';

export const BLOCK_CATEGORIES = Object.freeze(['math', 'logic']);
export const BEHAVIORAL_SOURCE_TYPE = 'behavioral_source';
export const BEHAVIORAL_CURRENT_TYPE = 'behavioral_current_source';
export const isGenericBehavioralType = id => id === BEHAVIORAL_SOURCE_TYPE || id === BEHAVIORAL_CURRENT_TYPE;
const DOMAIN = 'analog';
const MAX_INPUTS = 16, MAX_GENERIC_INPUTS = 32;
const LOGIC_KINDS = ['and', 'nand', 'or', 'nor', 'xor', 'xnor'];

/** Block types: id (stable type id), compileBlock kind, symbol shape, palette category, English name, fixed input pins. */
export const BLOCK_TYPES = Object.freeze([
  {id: 'math_gain', kind: 'gain', shape: 'gain', category: 'math', name: 'Gain'},
  {id: 'math_sum', kind: 'sum', shape: 'sum', category: 'math', name: 'Sum', variadic: true},
  {id: 'math_product', kind: 'product', shape: 'product', category: 'math', name: 'Product', variadic: true},
  {id: 'math_divide', kind: 'divide', shape: 'divide', category: 'math', name: 'Divide', pins: [['n', 'N'], ['d', 'D']]},
  {id: 'math_min', kind: 'min', shape: 'min', category: 'math', name: 'Min', variadic: true},
  {id: 'math_max', kind: 'max', shape: 'max', category: 'math', name: 'Max', variadic: true},
  {id: 'math_function', kind: 'mathFunction', shape: 'function', category: 'math', name: 'Math Function'},
  {id: 'math_limiter', kind: 'limiter', shape: 'limiter', category: 'math', name: 'Limiter'},
  {id: 'math_table', kind: 'table', shape: 'table', category: 'math', name: 'Table'},
  {id: 'math_integrator', kind: 'integrator', shape: 'integrator', category: 'math', name: 'Integrator', dynamic: true},
  {id: 'math_derivative', kind: 'derivative', shape: 'derivative', category: 'math', name: 'Derivative', dynamic: true},
  {id: 'math_transfer_function', kind: 'transferFunction', shape: 'transfer', category: 'math', name: 'Transfer Function', dynamic: true},
  {id: 'math_delay', kind: 'delay', shape: 'delay', category: 'math', name: 'Delay', dynamic: true},
  {id: 'logic_comparator', kind: 'comparator', shape: 'comparator', category: 'logic', name: 'Comparator', pins: [['inp', '+'], ['inn', '-']]},
  ...LOGIC_KINDS.map((k) => ({id: 'logic_' + k, kind: k, shape: k, category: 'logic', name: k.toUpperCase(), variadic: true})),
  {id: 'logic_not', kind: 'not', shape: 'not', category: 'logic', name: 'NOT'},
].map((t) => Object.freeze(t)));
const BY_ID = new Map(BLOCK_TYPES.map((t) => [t.id, t]));
export const isBlockType = (id) => BY_ID.has(id);
/** Sequential blocks (Latch, Flip-flop; analog-sequential.js): an `X` instance of a generated `.subckt`, described by the same `* @block` line. */
export const SEQUENTIAL_BLOCK_TYPES = Object.freeze(['logic_latch', 'logic_flipflop']);
/** Power converter controller (analog-power-controller.js): also an `X` instance of a generated `.subckt` with a `* @block` line. */
export const SUBCKT_BLOCK_TYPES = Object.freeze([...SEQUENTIAL_BLOCK_TYPES, 'power_controller', 'spice_subckt']);   // spice_subckt: analog-subckt-block.js
const ENCODED_KEYS = Object.freeze(['expr', 'libraryFile', 'sparams', 'origin']);   // values written URI-encoded in `* @block` (they hold spaces, `=` or `/`)
const hasLayoutLine = (id) => BY_ID.has(id) || isGenericBehavioralType(id) || SUBCKT_BLOCK_TYPES.includes(id);
export const blockTypeOf = (id) => BY_ID.get(id) ?? null;

/* ---------------- numbers ---------------- */
const spiceNumber = (x) => {
  if (typeof x === 'number') return Number.isFinite(x) ? x : undefined;
  if (typeof x !== 'string' || !x.trim() || x.includes('μ')) return undefined;
  const v = parseNumber(x.trim());
  return Number.isFinite(v) ? v : undefined;
};
/** Table text "x1 y1 x2 y2 ..." (spaces or commas; SPICE suffixes allowed) -> [[x, y], ...] or null when it is not 2 to 64 pairs with x strictly increasing. */
export function parseTableText(text) {
  if (typeof text !== 'string') return null;
  const t = text.trim().split(/[\s,;]+/).filter(Boolean);
  if (t.length < 4 || t.length > 128 || t.length % 2) return null;
  const v = t.map(spiceNumber);
  if (v.some((x) => x === undefined)) return null;
  const pts = Array.from({length: t.length / 2}, (_, i) => [v[2 * i], v[2 * i + 1]]);
  return pts.every((p, i) => i === 0 || p[0] > pts[i - 1][0]) ? pts : null;
}
/** Coefficient list "1 2.5 1k" (spaces, commas or semicolons; SPICE suffixes) -> numbers, or null. */
export function parseCoefficientText(text) {
  if (typeof text !== 'string') return null;
  const t = text.trim().split(/[\s,;]+/).filter(Boolean);
  if (!t.length || t.length > 9) return null;
  let v;
  try { v = t.map(spiceNumber); } catch { return null; }
  return v.some((x) => x === undefined) ? null : v;
}
const exprOk = (s) => { if (typeof s !== 'string' || !s.trim() || /[{}]/.test(s)) return false; try { parseBehavioralExpression(s); return true; } catch { return false; } };

/* ---------------- parameters (analog schema format of analog.js) ---------------- */
const num = (o) => ({type: 'number', ...o});
const volts = (def, extra = {}) => num({unit: 'V', min: -1e9, max: 1e9, default: def, ...extra});
const inputsParam = (min, max, def) => num({unit: '', min, max, default: def, integer: true});
/** Graphic variant of a block symbol (as the resistor's symbolStyle): enum of block-symbols.js BLOCK_SYMBOL_STYLES, `since` (older files: default). */
const styleParam = (shape) => ({type: 'enum', values: [...BLOCK_SYMBOL_STYLES[shape]], default: BLOCK_SYMBOL_STYLES[shape][0], since: true});
/** Parameters that only change the drawing (written by `* @params`, not by `* @block`). */
const LAYOUT_PARAMS = Object.freeze(['symbolStyle']);
// vs: transition width of the smooth gate (V; 0 = the hard step, written in `* @block` only when ≠ 0 so older netlists stay byte for byte)
const VS_SPEC = num({unit: 'V', min: 0, max: VS_MAX, default: 0, since: true, omitDefault: true});
const LOGIC_LEVELS = {high: volts(1), low: volts(0), vth: num({unit: 'V', min: -1e9, max: 1e9, optional: true}), vs: VS_SPEC};
function paramsOf(t) {
  switch (t.kind) {
    // symbolStyle: graphic variant only (layout parameter, `* @params`; never in the card nor in `* @block`). Sum: last, so that
    // the Inspector applies a new input count before the style (circle <= 3 inputs) in one transaction.
    case 'gain': return {symbolStyle: styleParam('gain'), gainK: num({unit: 'V/V', min: -1e12, max: 1e12, default: 1})};
    case 'sum': return {inputs: inputsParam(2, MAX_INPUTS, 2), signs: {type: 'string', default: '++', validate: (s) => typeof s === 'string' && /^[+-]{2,16}$/.test(s)}, symbolStyle: styleParam('sum')};
    case 'product': case 'min': case 'max': return {inputs: inputsParam(2, MAX_INPUTS, 2)};
    case 'divide': return {zeroPolicy: {type: 'enum', values: ['error', 'clamp'], default: 'error'}, eps: num({unit: 'V', min: 1e-15, max: 1e3, default: 1e-9, when: {zeroPolicy: ['clamp']}})};
    case 'mathFunction': return {fn: {type: 'enum', values: Object.keys(MATH_FUNCTIONS), default: 'sqrt'}};
    case 'limiter': return {lo: volts(-1), hi: volts(1)};
    case 'table': return {xy: {type: 'string', default: '-1 -1 1 1', validate: (s) => parseTableText(s) !== null}};
    case 'comparator': return {high: volts(1), low: volts(0), threshold: volts(0), vs: VS_SPEC};
    case 'not': return {...LOGIC_LEVELS};
    // y0: output at t = 0 of the transient (V; written as `.ic` on the state node by blockExtraLines, omitted from `* @block` when 0)
    case 'integrator': return {y0: volts(0, {since: true, omitDefault: true})};
    case 'derivative': return {ff: num({unit: 'Hz', min: 1e-6, max: 1e12, default: DERIVATIVE_DEFAULT_FF})};
    // name: first field; omitDefault = not written in `* @block` while it is the default (existing netlists unchanged)
    case 'transferFunction': return {name: {type: 'string', default: TRANSFER_NAME_DEFAULT, omitDefault: true, validate: (x) => transferNameOf(x) !== null},
      num: {type: 'string', default: '1', validate: (x) => parseCoefficientText(x) !== null},
      den: {type: 'string', default: '1 1', validate: (x) => parseCoefficientText(x) !== null}};
    // T: the delay (s); form: lag1 = first-order lag with τ = T/ln 2 (50 % crossing of the step at t = T), pade1/pade2 = Padé of e^{-sT}
    case 'delay': return {T: num({unit: 's', min: 1e-15, max: 1e6, default: DELAY_DEFAULT_T}), form: {type: 'enum', values: [...DELAY_FORMS], default: 'lag1'}};
    default: return {inputs: inputsParam(2, MAX_INPUTS, 2), ...LOGIC_LEVELS};
  }
}
/** Default derivative filter bandwidth ff (Hz) of the Derivative block: ωf = 2π·ff. */
export const DERIVATIVE_DEFAULT_FF = 1e5;
/** Default delay T (s) of the Delay block and its forms (docs/SHARED-COMPONENTS.md 3.2). */
export const DELAY_DEFAULT_T = 1e-6;
export const DELAY_FORMS = Object.freeze(['lag1', 'pade1', 'pade2']);
/** Name of a Transfer Function (drawn as `<name>(s)`; presentation only): default G, a letter, then letters, digits or _, at most 12. */
export const TRANSFER_NAME_DEFAULT = 'G';
const TRANSFER_NAME_RE = /^[A-Za-z][A-Za-z0-9_]{0,11}$/;
/** Name kept for a typed Transfer Function name (a trailing "(s)" is removed), or null when it is not a valid name. Missing: default. */
export function transferNameOf(text) {
  if (text === undefined || text === null) return TRANSFER_NAME_DEFAULT;
  const s = String(text).trim().replace(/\(s\)$/, '').trim();
  return TRANSFER_NAME_RE.test(s) ? s : null;
}
const GENERIC_PARAMS = {inputs: inputsParam(0, MAX_GENERIC_INPUTS, 1), expr: {type: 'string', default: 'v(in1)', validate: exprOk}};

/** Number of input pins of a block type with these parameters. */
export function blockInputCount(typeId, params = {}) {
  if (isGenericBehavioralType(typeId)) return Number(params.inputs ?? GENERIC_PARAMS.inputs.default);
  const t = BY_ID.get(typeId);
  if (!t) throw new RangeError('Not a block type: ' + typeId);
  if (t.pins) return t.pins.length;
  if (t.variadic) return Number(params.inputs ?? 2);
  if (t.kind === 'mathFunction') { const a = MATH_FUNCTIONS[params.fn ?? 'sqrt']; if (!a) throw new RangeError(`Unsupported math function "${params.fn}"`); return a; }
  return 1;
}
const inputIds = (typeId, n) => BY_ID.get(typeId)?.pins?.map((p) => p[0]) ?? Array.from({length: n}, (_, i) => 'in' + (i + 1));
const port = (id, label, side, x, y) => ({id, kind: 'electrical', domain: DOMAIN, label, side, offset: {x, y}});
/** Ports in netlist order: out, [ref,] inputs. Input ids are stable between counts (in1..inN), so setParam keeps the wires of the pins that stay. */
export function blockPorts(typeId, params = {}) {
  const n = blockInputCount(typeId, params);
  const lim = isGenericBehavioralType(typeId) ? MAX_GENERIC_INPUTS : MAX_INPUTS;
  if (!Number.isInteger(n) || n < 0 || n > lim) throw new RangeError(`Input count must be an integer from ${isGenericBehavioralType(typeId) ? 0 : 1} to ${lim}`);
  const pins = blockInputPins(BY_ID.get(typeId)?.shape ?? 'expression', n, params.symbolStyle), labels = BY_ID.get(typeId)?.pins?.map((p) => p[1]);
  const out = [port('out', 'out', 'r', BLOCK_OUTPUT.x, BLOCK_OUTPUT.y)];
  if (isGenericBehavioralType(typeId)) { const r = blockReferencePin(n); out.push(port('ref', 'ref', 'b', r.x, r.y)); }
  inputIds(typeId, n).forEach((id, i) => out.push(port(id, labels?.[i] ?? id, pins[i].side, pins[i].x, pins[i].y)));
  return out;
}
/** Local box (origin = position, before rotation) of a block drawn with these parameters: the bbox of its shared symbol. */
export function blockLocalBox(typeId, params = {}) {
  let n = 1;
  try { n = blockInputCount(typeId, params); } catch { /* default size */ }
  const shape = isGenericBehavioralType(typeId) ? 'expression' : BY_ID.get(typeId)?.shape;
  if (!shape) throw new RangeError('Not a block type: ' + typeId);
  return {...blockSymbol(shape, {inputs: n, signs: String(params.signs ?? ''), style: params.symbolStyle}).bbox};
}

/**
 * Analog descriptor fields of every block type (merged into analog.js descriptors): netlist E card with `block`, dynamic ports,
 * symbol `block`, category, params and the cross-field check. Input/output pins of the default parameters are `ports`.
 */
export function blockDescriptorSpecs() {
  // Min / Max: one palette item, the function is chosen by icon in the properties
  const minmax = {param: 'fn', options: ['min', 'max'].map((fn) => ({value: fn, type: 'math_' + fn, labelKey: 'variant.minmax.' + fn}))};
  const spec = (id, name, category, shape, parameterSchema, hidden = false) => ({
    id, nameKey: 'editor.analog.' + id, name, category, netlist: {kind: 'card', prefix: id === BEHAVIORAL_CURRENT_TYPE ? 'G' : 'E', letter: id === BEHAVIORAL_CURRENT_TYPE ? 'G' : 'E', block: true},
    ...(parameterSchema.symbolStyle ? {layoutParams: LAYOUT_PARAMS.filter((k) => k in parameterSchema)} : {}),
    ports: blockPorts(id, defaults(parameterSchema)), portsFor: (params) => blockPorts(id, params), center: {x: BLOCK_WIDTH / 2, y: 0},
    symbol: {renderer: 'block', shape, bbox: {x: 0, y: -20, w: BLOCK_WIDTH, h: isGenericBehavioralType(id) ? 50 : 40}},
    ...(id === 'math_min' || id === 'math_max' ? {variants: minmax} : {}),
    parameterSchema, check: (params) => checkBlockParams(id, params), derive: (values, changed) => deriveBlockParams(id, values, changed),
    solver: {analyses: Object.freeze(['dc', 'ac', 'tran'])}, ...(hidden ? {hiddenByDefault: true} : {})
  });
  return [...BLOCK_TYPES.map((t) => spec(t.id, t.name, t.category, t.shape, paramsOf(t))),
    spec(BEHAVIORAL_SOURCE_TYPE, 'Behavioral source (expression)', 'math', 'expression', GENERIC_PARAMS),
    spec(BEHAVIORAL_CURRENT_TYPE, 'Behavioral current source', 'math', 'expression', GENERIC_PARAMS, true)];
}
const defaults = (schema) => Object.fromEntries(Object.entries(schema).filter(([, s]) => s.default !== undefined).map(([k, s]) => [k, s.default]));

/* ---------------- compilation ---------------- */
/** compileBlock configuration of a block from its (validated or raw) parameters: {kind, params}. Throws on invalid values. */
function blockConfig(t, v) {
  const n = (k) => { const x = spiceNumber(v[k]); if (x === undefined) throw new RangeError(`${k} must be a number`); return x; };
  // vs = 0 (or absent: documents written before vs existed) is not passed, so the compiled text is exactly the old one
  const smooth = (out) => { if (v.vs !== undefined && v.vs !== '' && n('vs') !== 0) out.vs = n('vs'); return out; };
  const levels = () => {
    const out = {high: n('high'), low: n('low')};
    if (v.vth !== undefined && v.vth !== '') out.threshold = n('vth');
    return smooth(out);
  };
  switch (t.kind) {
    case 'gain': return {k: n('gainK')};
    case 'sum': return {signs: v.signs};
    case 'divide': return v.zeroPolicy === 'clamp' ? {zeroPolicy: 'clamp', eps: n('eps')} : {zeroPolicy: 'error'};
    case 'mathFunction': return {fn: v.fn};
    case 'limiter': return {lo: n('lo'), hi: n('hi')};
    case 'table': { const points = parseTableText(v.xy); if (!points) throw new RangeError('table points'); return {points}; }
    case 'comparator': return smooth({high: n('high'), low: n('low'), threshold: n('threshold')});
    case 'not': return levels();
    default: return LOGIC_KINDS.includes(t.kind) ? levels() : {};
  }
}
/* ---------------- dynamic blocks: H(s) ---------------- */
const polyText = (c) => {
  const n = c.length - 1, terms = [];
  c.forEach((v, i) => {
    if (v === 0) return;
    const k = n - i, mag = Math.abs(v), pow = k === 0 ? '' : k === 1 ? 's' : `s^${k}`;
    const body = pow ? (mag === 1 ? pow : `${String(mag)}*${pow}`) : String(mag);
    terms.push(terms.length ? `${v < 0 ? '-' : '+'}${body}` : `${v < 0 ? '-' : ''}${body}`);
  });
  return terms.length ? terms.join('') : '0';
};
/** {num, den} (descending powers, as written) of a dynamic block. Throws on invalid parameters. */
export function blockTransfer(typeId, params = {}) {
  const t = BY_ID.get(typeId);
  if (!t?.dynamic) throw new RangeError('Not a dynamic block: ' + typeId);
  if (t.kind === 'integrator') return {num: [1], den: [1, 0]};
  if (t.kind === 'derivative') {
    const ff = spiceNumber(params.ff ?? DERIVATIVE_DEFAULT_FF);
    if (!(ff > 0) || !Number.isFinite(2 * Math.PI * ff)) throw new RangeError('ff must be a positive number of hertz');
    return {num: [1, 0], den: [1 / (2 * Math.PI * ff), 1]};
  }
  if (t.kind === 'delay') {
    const T = spiceNumber(params.T ?? DELAY_DEFAULT_T), form = params.form ?? 'lag1';
    if (!(T > 0) || !Number.isFinite(T * T)) throw new RangeError('T must be a positive number of seconds');
    if (form === 'lag1') return {num: [1], den: [T / Math.LN2, 1]};               // 1/(1 + sτ), τ = T/ln 2
    if (form === 'pade1') return {num: [-T / 2, 1], den: [T / 2, 1]};             // (1 - sT/2)/(1 + sT/2)
    if (form === 'pade2') return {num: [T * T / 12, -T / 2, 1], den: [T * T / 12, T / 2, 1]};   // (1 - sT/2 + (sT)²/12)/(1 + sT/2 + (sT)²/12)
    throw new RangeError(`form must be one of ${DELAY_FORMS.join(', ')}`);
  }
  const num = parseCoefficientText(String(params.num ?? '')), den = parseCoefficientText(String(params.den ?? ''));
  if (!num) throw new RangeError('num: coefficient list (descending powers of s)');
  if (!den) throw new RangeError('den: coefficient list (descending powers of s)');
  return {num, den};
}
/** H(s) text of a dynamic block, as written in its LAPLACE card. Validated by parseLaplaceTransform (proper, order <= 8). */
export function blockTransferText(typeId, params = {}) {
  const t = BY_ID.get(typeId);
  if (t?.kind === 'integrator') return '1/s';
  if (t?.kind === 'derivative') { blockTransfer(typeId, params); return `s/(1+s/${String(2 * Math.PI * spiceNumber(params.ff ?? DERIVATIVE_DEFAULT_FF))})`; }
  const {num, den} = blockTransfer(typeId, params);
  const text = `(${polyText(num)})/(${polyText(den)})`;
  parseLaplaceTransform(text);
  return text;
}
export const isDynamicBlockType = (id) => Boolean(BY_ID.get(id)?.dynamic);
/**
 * Lines a block adds after the cards (besides its card). Integrator with initial output y0 ≠ 0: `.ic V(__eevl_lap_<name>_x1)=<x1>`,
 * the state of its LAPLACE realization (laplace-source.js); for 1/s the output is exactly the state, x1 = y0
 * (firstOrderInitialState). Without UIC the `.ic` holds the state in the t = 0 operating point; with UIC it becomes the IC= of the
 * state capacitor (analysis-core.js). y0 = 0 (default): no line, the netlist is unchanged.
 */
export function blockExtraLines(typeId, name, params = {}) {
  if (BY_ID.get(typeId)?.kind !== 'integrator') return [];
  const y0 = spiceNumber(params.y0 ?? 0);
  if (y0 === undefined) throw new RangeError('y0 must be a number of volts');
  if (y0 === 0) return [];
  return [`.ic V(__eevl_lap_${String(name).toLowerCase()}_x1)=${String(firstOrderInitialState(parseLaplaceTransform('1/s'), y0))}`];
}

/** Expression of a block (or of the generic source) with the given input node names, in port order. */
export function blockExpression(typeId, params, inputs) {
  if (isGenericBehavioralType(typeId)) {
    const map = new Map(inputs.map((node, i) => ['in' + (i + 1), node]));
    return renameVoltageNodes(String(params.expr), (node) => { if (node === '0') return '0'; const m = map.get(node); if (m === undefined) throw new RangeError(`v(${node}) is not an input of the source`); return m; });
  }
  const t = BY_ID.get(typeId);
  if (!t) throw new RangeError('Not a block type: ' + typeId);
  if (t.dynamic) throw new RangeError(`${typeId} is a dynamic block: its card is E … LAPLACE (blockCard)`);
  return compileBlock(t.kind, {inputs, params: blockConfig(t, params)});
}
/** SPICE line of a block: E voltage output; a generic E/G source uses the given name and independent out/ref nodes. */
export function blockCard(typeId, name, nodes, params) {
  if (isDynamicBlockType(typeId)) return `${name} ${nodes[0]} 0 LAPLACE {v(${nodes[1]})} = {${blockTransferText(typeId, params)}}`;
  const generic = isGenericBehavioralType(typeId), first = generic ? 2 : 1;
  return `${name} ${nodes[0]} ${generic ? nodes[1] : '0'} VALUE={${blockExpression(typeId, params, nodes.slice(first))}}`;
}

/* ---------------- Inspector support ---------------- */
/** Inputs referenced by a generic expression (in<k> numbers), or null when it does not parse. */
function genericRefs(expr) {
  try { parseBehavioralExpression(String(expr)); } catch { return null; }
  const refs = voltageReferences(String(expr)).flatMap(({a, b}) => (b ? [a, b] : [a]).map((x) => x.node));
  return refs;
}
/**
 * Cross-field validation of a block's parameters (raw Inspector values or stored ones). null when valid, otherwise
 * {param, key, args, message}: `key` is a locale key (block.err.*) with `args`, `message` an English fallback.
 */
export function checkBlockParams(typeId, p) {
  const fail = (param, key, args, message) => ({param, key, args: args ?? {}, message});
  if (isGenericBehavioralType(typeId)) {
    const n = Number(p.inputs), refs = genericRefs(p.expr);
    if (refs === null) return fail('expr', 'block.err.expr', {}, 'The expression is not a valid behavioral expression.');
    const want = Array.from({length: n}, (_, i) => 'in' + (i + 1)), used = new Set(refs.filter((r) => r !== '0'));
    if ([...used].some((r) => !want.includes(r)) || want.some((w) => !used.has(w))) return fail('expr', 'block.err.exprInputs', {n}, `The expression must use v(in1) ... v(in${n}), each at least once, and no other node.`);
    return null;
  }
  const t = BY_ID.get(typeId);
  if (!t) return null;
  let n;
  try { n = blockInputCount(typeId, p); } catch (e) { return fail(t.kind === 'mathFunction' ? 'fn' : 'inputs', 'block.err.compile', {message: e.message}, e.message); }
  if (t.kind === 'sum' && ((p.symbolStyle === 'circle' && n > SUM_CIRCLE_MAX_INPUTS) || (p.symbolStyle === 'circle-tb' && n !== 2) || (p.symbolStyle === 'circle3' && n !== 3))) return fail('symbolStyle', 'block.err.circleInputs', {max: SUM_CIRCLE_MAX_INPUTS, n}, `The circular summing junction takes at most ${SUM_CIRCLE_MAX_INPUTS} inputs (${n}); use the box symbol for more inputs.`);
  if (t.kind === 'sum' && (typeof p.signs !== 'string' || p.signs.length !== n || !/^[+-]+$/.test(p.signs))) return fail('signs', 'block.err.signs', {n}, `Signs need one + or - per input (${n}).`);
  if (t.kind === 'limiter') { const lo = spiceNumber(p.lo), hi = spiceNumber(p.hi); if (lo !== undefined && hi !== undefined && !(lo < hi)) return fail('hi', 'block.err.limits', {}, 'The lower limit must be less than the upper limit.'); }
  if (t.kind === 'table' && parseTableText(p.xy) === null) return fail('xy', 'block.err.table', {}, 'Table: 2 to 64 pairs "x y" with x strictly increasing.');
  if (t.dynamic) {
    if (t.kind === 'derivative' && !(spiceNumber(p.ff) > 0)) return fail('ff', 'block.err.ff', {}, 'The filter bandwidth ff must be a positive number of hertz.');
    if (t.kind === 'delay') {
      const T = (() => { try { return spiceNumber(p.T); } catch { return undefined; } })();
      if (!(T > 0)) return fail('T', 'block.err.delayT', {}, 'The delay T must be a positive number of seconds.');
      if (p.form !== undefined && !DELAY_FORMS.includes(p.form)) return fail('form', 'block.err.compile', {message: 'form'}, 'Unknown delay form.');
      try { blockTransferText(typeId, p); } catch (e) { return fail('T', 'block.err.compile', {message: e.message}, e.message); }
    }
    if (t.kind === 'integrator' && p.y0 !== undefined && p.y0 !== '' && (() => { try { return spiceNumber(p.y0) === undefined; } catch { return true; } })()) return fail('y0', 'block.err.y0', {}, 'The initial output y0 must be a finite number of volts.');
    if (t.kind === 'transferFunction') {
      if (transferNameOf(p.name) === null) return fail('name', 'block.err.name', {}, 'The name starts with a letter, then letters, digits or _ (up to 12 characters), without "(s)".');
      for (const k of ['num', 'den']) if (parseCoefficientText(String(p[k] ?? '')) === null) return fail(k, 'block.err.coefficients', {}, 'Coefficients: 1 to 9 numbers, highest power of s first.');
      try { blockTransferText(typeId, p); }
      catch (e) { return fail('den', e.code === 'TF_IMPROPER' ? 'block.err.improper' : e.code === 'TF_ORDER' ? 'block.err.order' : 'block.err.compile', {message: e.message, max: 8}, e.message); }
    }
    return null;
  }
  if ((t.kind === 'not' || LOGIC_KINDS.includes(t.kind)) && p.vth !== undefined && p.vth !== '' && spiceNumber(p.vth) === undefined) return fail('vth', 'block.err.number', {}, 'Invalid number.');
  if ((t.kind === 'not' || t.kind === 'comparator' || LOGIC_KINDS.includes(t.kind)) && p.vs !== undefined && p.vs !== '') {
    const vs = (() => { try { return spiceNumber(p.vs); } catch { return undefined; } })();
    if (!(vs === 0 || (vs >= VS_MIN && vs <= VS_MAX))) return fail('vs', 'block.err.vs', {min: VS_MIN, max: VS_MAX}, `The transition width vs must be 0 (hard step) or between ${VS_MIN} and ${VS_MAX} V.`);
  }
  try { blockExpression(typeId, p, Array.from({length: n}, (_, i) => 'p' + (i + 1))); }
  catch (e) { return fail(null, 'block.err.compile', {message: e.message}, e.message); }
  return null;
}
/** Linked Inspector fields: Sum keeps one sign per input; the generic source takes its input count from the expression. */
export function deriveBlockParams(typeId, values, changed) {
  if (typeId === 'math_sum') {
    // four layouts (icons): circle / circle-tb 2 inputs, circle3 3 inputs, box 4 or more. The layout defines the count: choosing a layout sets the
    // inputs (the box keeps the count, at least 4 when coming from a circle); changing the count (inputs or signs) picks the layout of that count
    const signsFor = (s0, n) => (String(s0 ?? '').replace(/[^+-]/g, '') + '+'.repeat(n)).slice(0, n);
    if (changed === 'symbolStyle') {
      const st = values.symbolStyle, cur = Number(values.inputs);
      const n = st === 'circle' || st === 'circle-tb' ? 2 : st === 'circle3' ? 3 : Math.max(cur, 4);
      if (Number.isInteger(n) && n !== cur) return {set: {inputs: n, signs: signsFor(values.signs, n)}};
      return {set: {}};
    }
    const style = (n) => (values.symbolStyle === 'box' ? 'box' : circleStyleFor(values.symbolStyle, n));
    if (changed === 'inputs' && Number.isInteger(values.inputs) && values.inputs >= 2 && values.inputs <= MAX_INPUTS) {
      return {set: {signs: signsFor(values.signs, values.inputs), symbolStyle: style(values.inputs)}};
    }
    if (changed === 'signs' && typeof values.signs === 'string' && /^[+-]{2,16}$/.test(values.signs)) return {set: {inputs: values.signs.length, symbolStyle: style(values.signs.length)}};
  }
  // typed "G_1(s)": the program keeps "G_1" (the "(s)" is drawn by the symbol); an invalid name is reported by checkBlockParams
  if (typeId === 'math_transfer_function' && changed === 'name') {
    const n = transferNameOf(values.name);
    if (n !== null && n !== values.name) return {set: {name: n}};
  }
  if (isGenericBehavioralType(typeId) && changed === 'expr') {
    const refs = genericRefs(values.expr);
    if (refs) {
      const k = refs.map((r) => /^in(\d+)$/.exec(r)).filter(Boolean).map((m) => Number(m[1]));
      const n = k.length ? Math.max(...k) : 0;
      if (n <= MAX_GENERIC_INPUTS) return {set: {inputs: n}};
    }
  }
  return {};
}
/** Centre text of a block symbol: transfer-function name or the generic current-source label. */
export function blockGlyph(typeId, params = {}) {
  if (typeId === BEHAVIORAL_CURRENT_TYPE) return 'i=f(v)';
  if (typeId !== 'math_transfer_function') return null;
  return `${transferNameOf(params.name) ?? TRANSFER_NAME_DEFAULT}(s)`;
}
/** Short text under a block (value label). */
export function blockValueText(c, fmt) {
  const p = c.params;
  switch (c.type) {
    case 'math_gain': return 'K=' + fmt(p.gainK);
    case 'math_function': return String(p.fn);
    case 'math_limiter': return `[${fmt(p.lo)}, ${fmt(p.hi)}]`;
    case 'math_derivative': return `ff=${fmt(p.ff)}Hz`;
    case 'math_delay': return `${p.form === 'pade1' ? 'Padé 1 ' : p.form === 'pade2' ? 'Padé 2 ' : ''}T=${fmt(p.T)}s`;
    case 'math_integrator': return p.y0 ? `y0=${fmt(p.y0)}V` : '';
    case 'math_transfer_function': { const e = `[${String(p.num ?? '').trim()}]/[${String(p.den ?? '').trim()}]`; return e.length > 28 ? e.slice(0, 27) + '…' : e; }
    case BEHAVIORAL_CURRENT_TYPE:
    case BEHAVIORAL_SOURCE_TYPE: { const e = String(p.expr ?? ''); return e.length > 28 ? e.slice(0, 27) + '…' : e; }
    default: return p.vs ? `vs=${fmt(p.vs)}V` : '';   // smooth logic gate / Comparator
  }
}

/* ---------------- `* @block` layout line ---------------- */
const isActive = (spec, params) => !spec.when || Object.entries(spec.when).every(([k, vs]) => vs.includes(params[k]));
const TOKEN_RE = /^[^\s=]+$/;
/** `* @block <id> <type> key=value ...` for a block component (null for other types). Numbers are written with String() (exact round trip). */
export function blockLayoutLine(c, schema) {
  if (!hasLayoutLine(c.type)) return null;
  const items = [];
  for (const [k, spec] of Object.entries(schema)) {
    if (!isActive(spec, c.params) || LAYOUT_PARAMS.includes(k) || spec.notInBlock) continue;   // the symbol style goes to `* @params` (as the resistor's)
    const v = c.params[k];
    if (v === undefined || v === '') continue;
    if (spec.omitDefault && v === spec.default) continue;   // the default name is not written (netlists without it stay byte for byte)
    if (ENCODED_KEYS.includes(k)) items.push(`${k}=${encodeURIComponent(v)}`);
    else if (k === 'xy' || k === 'num' || k === 'den') items.push(`${k}=${String(v).trim().split(/[\s,;]+/).join(',')}`);
    else items.push(`${k}=${typeof v === 'number' ? String(v) : v}`);
  }
  return `* @block ${c.id} ${c.type}${items.length ? ' ' + items.join(' ') : ''}`;
}
/** Parse the arguments of a `* @block` line: {id, type, params} or {error}. Values are typed by the schema of `type`. */
export function parseBlockLayout(args, schemaOf) {
  const [id, type, ...rest] = args;
  if (!id || !type) return {error: '@block: expected <id> <type> key=value ...'};
  const schema = hasLayoutLine(type) ? schemaOf(type) : null;
  if (!schema) return {error: `@block ${id}: unknown block type "${type}".`};
  const params = {};
  for (const a of rest) {
    const m = /^([A-Za-z][A-Za-z0-9]*)=(\S+)$/.exec(a);
    if (!m || !Object.hasOwn(schema, m[1]) || schema[m[1]].notInBlock || m[1] in params) return {error: `@block ${id}: unexpected "${a}".`};
    const [, k, raw] = m, spec = schema[k];
    let v;
    if (ENCODED_KEYS.includes(k)) { try { v = decodeURIComponent(raw); } catch { return {error: `@block ${id}: invalid encoding for "${k}".`}; } }
    else if (k === 'xy' || k === 'num' || k === 'den') v = raw.split(',').join(' ');
    else if (spec.type === 'boolean') { if (!/^(true|false|1|0)$/.test(raw)) return {error: `@block ${id}: invalid value for "${k}" (true or false).`}; v = raw === 'true' || raw === '1'; }
    else if (spec.type === 'number' && !spec.optional) { v = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(raw) ? Number(raw) : spiceNumber(raw); if (v === undefined) return {error: `@block ${id}: invalid number for "${k}".`}; }
    else if (!TOKEN_RE.test(raw)) return {error: `@block ${id}: invalid value for "${k}".`};
    else v = raw;
    params[k] = v;
  }
  return {id, type, params};
}

/* ---------------- text -> diagram ---------------- */
const BEHAVIORAL_RE = /^([Ee]\S*)\s+(\S+)\s+(\S+)\s+value\s*=\s*\{([^{}]*)\}\s*$/i;
/** `E<name> n+ n- VALUE={expr}` -> {name, plus, minus, expression} or null (G VALUE and other cards: null). */
export function matchBehavioralCard(text) {
  const m = BEHAVIORAL_RE.exec(text);
  return m ? {name: m[1], plus: m[2], minus: m[3], expression: m[4].trim()} : null;
}
const BEHAVIORAL_CURRENT_RE = /^([Gg]\S*)\s+(\S+)\s+(\S+)\s+value\s*=\s*\{([^{}]*)\}\s*$/i;
export function matchBehavioralCurrentCard(text) {
  const m = BEHAVIORAL_CURRENT_RE.exec(text);
  return m ? {name: m[1], plus: m[2], minus: m[3], expression: m[4].trim()} : null;
}
const norm = (s) => s.replace(/\s+/g, '').toLowerCase();
/**
 * Input nodes of a block card described by `@block` (type + params): aligns the voltage references of the card with those of
 * the expression compiled with placeholder inputs, then recompiles with the nodes found and compares the texts (whitespace and
 * case aside). Returns {inputs:[node], spelling:[text]} or {reason} when the card is not exactly that block.
 */
export function matchBlockExpression(typeId, params, expression) {
  let n;
  try { n = blockInputCount(typeId, params); } catch (e) { return {reason: e.message}; }
  const holders = Array.from({length: n}, (_, i) => `eevlin${i + 1}`);
  let template, cardRefs;
  try { template = blockExpression(typeId, params, holders); cardRefs = voltageReferences(expression); } catch (e) { return {reason: e.message}; }
  const tRefs = voltageReferences(template);
  if (tRefs.length !== cardRefs.length) return {reason: 'the expression has a different shape'};
  const map = new Map(), spelled = new Map();
  for (let i = 0; i < tRefs.length; i++) {
    const t = tRefs[i], c = cardRefs[i];
    if (!t.b !== !c.b) return {reason: 'the expression has a different shape'};
    for (const [ta, ca] of t.b ? [[t.a, c.a], [t.b, c.b]] : [[t.a, c.a]]) {
      if (ta.node === '0') { if (ca.node !== '0') return {reason: 'the expression has a different shape'}; continue; }
      if (map.has(ta.node) && map.get(ta.node) !== ca.node) return {reason: 'an input is used with two different nodes'};
      map.set(ta.node, ca.node); if (!spelled.has(ta.node)) spelled.set(ta.node, ca.text);
    }
  }
  if (holders.some((h) => !map.has(h))) return {reason: 'an input does not appear in the expression'};
  const inputs = holders.map((h) => map.get(h));
  let again;
  try { again = blockExpression(typeId, params, inputs); } catch (e) { return {reason: e.message}; }
  if (norm(again) !== norm(expression)) return {reason: 'the expression differs from the one compiled for these parameters'};
  return {inputs, spelling: holders.map((h) => spelled.get(h))};
}
/** `E<name> n+ n- LAPLACE {...} = {...}` -> {name, plus, minus, inputText, transform} or null. */
export function matchLaplaceBlockCard(text) {
  const m = splitLaplaceCard(text);
  return m ? {name: m.name, plus: m.p, minus: m.n, inputText: m.inputText, transform: m.transform} : null;
}
/**
 * Input node of a dynamic block card described by `@block`: the card must be valid, its input single-ended (V(a) or V(a,0))
 * and its H(s) text exactly the compiled one for these parameters (whitespace and case aside). {inputs, spelling} or {reason}.
 */
export function matchLaplaceBlock(typeId, params, cardText) {
  if (!isDynamicBlockType(typeId)) return {reason: `${typeId} is not an Integrator / Derivative / Transfer Function / Delay block`};
  let card, want;
  try { card = parseLaplaceCard(cardText); want = blockTransferText(typeId, params); } catch (e) { return {reason: e.message}; }
  if (card.input.b !== '0') return {reason: 'the input of a block is single-ended (V(a))'};
  if (norm(card.transform) !== norm(want)) return {reason: 'H(s) differs from the one compiled for these parameters'};
  const ref = voltageReferences(card.inputText)[0];
  return {inputs: [card.input.a], spelling: [ref?.a?.text ?? card.input.a]};
}
const sameNumbers = (a, b) => a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
/**
 * Block of a LAPLACE card with no (matching) `* @block` line: {type, params, inputs, spelling} or {reason}. Never guesses: the
 * Integrator and the Derivative only for their exact block text; otherwise a Transfer Function whose num/den reproduce exactly
 * the polynomials of H(s) (checked by writing the block card and reading it back). The output node is checked by the importer.
 */
export function inferLaplaceBlock(cardText) {
  let card;
  try { card = parseLaplaceCard(cardText); } catch (e) { return {reason: e.message}; }
  if (card.input.b !== '0') return {reason: 'the input of a block is single-ended (V(a) or V(a,0)); a differential input V(a,b) has no block'};
  const ref = voltageReferences(card.inputText)[0];
  const io = {inputs: [card.input.a], spelling: [ref?.a?.text ?? card.input.a]};
  const h = norm(card.transform);
  if (h === '1/s') return {type: 'math_integrator', params: {}, ...io};
  const d = /^s\/\(1\+s\/([^()]+)\)$/.exec(h), w = d ? spiceNumber(d[1]) : undefined;
  const ffSpec = paramsOf(BY_ID.get('math_derivative')).ff, ff0 = w / (2 * Math.PI);
  if (w > 0 && ff0 >= ffSpec.min && ff0 <= ffSpec.max) {
    // several ff print the same 2π·ff: keep the one with fewest significant digits that writes back exactly this text
    for (let p = 1; p <= 17; p++) {
      const ff = Number(ff0.toPrecision(p));
      try { if (ff >= ffSpec.min && ff <= ffSpec.max && norm(blockTransferText('math_derivative', {ff})) === h) return {type: 'math_derivative', params: {ff}, ...io}; } catch { /* not this ff */ }
    }
  }
  let raw;
  try { raw = parseLaplaceRational(card.transform); } catch (e) { return {reason: e.message}; }
  // the polynomials as written; if a coefficient does not survive the text round trip (the SPICE number reader is not always
  // exact for 16+ digits), the normalized model (D monic), which realizes the same H(s) bit for bit
  for (const [n, dd] of [[raw.num, raw.den], [raw.tf.num, raw.tf.den]]) {
    const params = {num: n.map(String).join(' '), den: dd.map(String).join(' ')};
    try {
      const back = parseLaplaceRational(blockTransferText('math_transfer_function', params));
      if (sameNumbers(back.num, n) && sameNumbers(back.den, dd)) return {type: 'math_transfer_function', params, ...io};
    } catch { /* try the next form */ }
  }
  return {reason: 'the coefficients of H(s) do not survive the text round trip exactly'};
}
/** Generic import of an expression: distinct sensed nodes (ground aside) in order of first appearance become in1..inN. */
export function genericFromExpression(expression) {
  parseBehavioralExpression(expression);
  const order = [], spelling = [];
  for (const {a, b} of voltageReferences(expression)) for (const x of b ? [a, b] : [a]) if (x.node !== '0' && !order.includes(x.node)) { order.push(x.node); spelling.push(x.text); }
  if (order.length > MAX_GENERIC_INPUTS) throw new RangeError(`the expression senses ${order.length} nodes; the diagram supports at most ${MAX_GENERIC_INPUTS}`);
  const expr = renameVoltageNodes(expression, (node) => (node === '0' ? '0' : 'in' + (order.indexOf(node) + 1)));
  return {inputs: order, spelling, params: {inputs: order.length, expr}};
}
/** Node signature of a behavioral card for the rename policy of the importer: out, ref and the distinct sensed nodes. */
export function behavioralSignature(card) {
  const m = matchBehavioralCard(card) ?? matchBehavioralCurrentCard(card) ?? (() => { const l = matchLaplaceBlockCard(card); return l ? {plus: l.plus, minus: l.minus, expression: l.inputText} : null; })();
  if (!m) return null;
  let refs = [];
  try { refs = voltageReferences(m.expression).flatMap(({a, b}) => (b ? [a, b] : [a]).map((x) => x.node)); } catch { /* malformed: nodes only */ }
  const lcn = (x) => (x === '0' ? '0' : x.toLowerCase());
  return [lcn(m.plus), lcn(m.minus), ...[...new Set(refs.filter((r) => r !== '0'))]].join(' ');
}
