// Sequential Logic blocks of the analog package (EEVL Spice): Latch (SR, D) and Flip-flop (D, JK, T; rising / falling edge;
// optional asynchronous PRE / CLR, active low). docs/SHARED-COMPONENTS.md 3.3 and docs/VISUAL-EDITOR.md. No DOM, no eval/Function.
//
// ONE palette item per block (as the transformer is one component whose configuration changes its form, but here without virtual
// types: one descriptor per block, ports computed from the parameters with stable ids, like the `inputs` of the gates). The kind
// (`kind`), the edge, PRE / CLR and the Q̄ output change the port list; ports that stay keep their wires (commands.setParam).
//
// Netlist (the decision for portability): the block is ONE instance `X<name> <port nodes> <subckt>` plus the text of the generated
// `.subckt` (written once per parameter set; stable name `EEVL_<KIND>_<8 hex digits of FNV-1a of the parameters>`). Inside: the
// smooth behavioural gates of block-expressions.js (`E … VALUE`, exactly the cards of the gate blocks) each followed by a Delay `lag1`
// (`E … LAPLACE`, τ = tpd/ln 2: one gate delay tpd per stage, 50 % crossing), so operating point, DC sweep, AC and transient run
// through the existing engines (netlist-expand.js flattens the instance; cards `E<k>_<X>`, internal nodes `<X>_eevl_*`, hidden in
// the result lists by internal-nodes.js). The initial state Q0 is a `.nodeset` INSIDE the subcircuit (a feedback latch does not
// converge from 0 V: measured); ngspice-41 accepts `.nodeset` inside `.subckt` (checked by running it). `.nodeset` is only the
// starting point of the operating point (EEVL: first Newton iterate; ngspice: nodes held, then released): inputs that force a state
// at t = 0 win over Q0.
//
// Round trip: `* @block <X> logic_latch|logic_flipflop k=v …` (defaults omitted) + the X card + its `.subckt`. Text -> diagram
// recognises the block only when the instance names the subcircuit generated for those parameters AND that definition is, card by
// card, exactly the generated text (whitespace and letter case aside; comments are not compared). If only Q0 differs, the text wins
// (the block takes the Q0 of the definition, with a warning), like the Integrator's y0. Otherwise the instance is flattened as any
// `X` (simulated as written, never dropped) with a `block-mismatch` warning.
import {parseNumber} from '../../../vendor/spice-ts/solver/dist/parser/tokenizer.js';
import {VS_MIN, VS_MAX} from '../../circuits/block-expressions.js';
import {blockCard} from './analog-blocks.js?v=1.1.178';
import {sequentialSymbol, sequentialGeometry, Q_BAR, SEQ_CENTER, SEQ_WIDTH} from '../block-symbols.js?v=1.1.178';

export const LATCH_TYPE = 'logic_latch';
export const FLIPFLOP_TYPE = 'logic_flipflop';
export const SEQUENTIAL_TYPES = Object.freeze([LATCH_TYPE, FLIPFLOP_TYPE]);
export const isSequentialType = (id) => SEQUENTIAL_TYPES.includes(id);
export const LATCH_KINDS = Object.freeze(['sr', 'd']);
export const FLIPFLOP_KINDS = Object.freeze(['d', 'jk', 't']);
export const FLIPFLOP_EDGES = Object.freeze(['rising', 'falling']);
export const Q0_VALUES = Object.freeze(['low', 'high']);
const DOMAIN = 'analog';
/** Data / clock inputs (left side, top to bottom) of each kind. */
const LEFT = Object.freeze({
  [LATCH_TYPE]: {sr: ['s', 'r'], d: ['d', 'en']},
  [FLIPFLOP_TYPE]: {d: ['d', 'clk'], jk: ['j', 'clk', 'k'], t: ['t', 'clk']}
});
const LABELS = Object.freeze({s: 'S', r: 'R', d: 'D', en: 'EN', j: 'J', k: 'K', t: 'T', clk: 'CLK', pre: 'PRE', clr: 'CLR', q: 'Q', qn: Q_BAR});
const SUBCKT_TAG = Object.freeze({[LATCH_TYPE]: {sr: 'SRLATCH', d: 'DLATCH'}, [FLIPFLOP_TYPE]: {d: 'DFF', jk: 'JKFF', t: 'TFF'}});

/* ---------------- parameters (analog schema format of analog.js) ---------------- */
// Every field is new (no older netlists): all are omitted from `* @block` while they hold the default (omitDefault).
const num = (o) => ({type: 'number', omitDefault: true, ...o});
const enumOf = (values, def) => ({type: 'enum', values: [...values], default: def, omitDefault: true});
const bool = (def) => ({type: 'boolean', default: def, omitDefault: true});
/** Defaults: the 1 V logic of the gate blocks, vs = 0.02 V (2 % of the swing, the ratio of the validated examples 0.1 V / 5 V), tpd 1 µs (the Delay's T). */
export const SEQUENTIAL_DEFAULTS = Object.freeze({high: 1, low: 0, vs: 0.02, tpd: 1e-6});
const COMMON = () => ({
  high: num({unit: 'V', min: -1e9, max: 1e9, default: SEQUENTIAL_DEFAULTS.high}),
  low: num({unit: 'V', min: -1e9, max: 1e9, default: SEQUENTIAL_DEFAULTS.low}),
  vth: num({unit: 'V', min: -1e9, max: 1e9, optional: true}),
  vs: num({unit: 'V', min: 0, max: VS_MAX, default: SEQUENTIAL_DEFAULTS.vs}),
  tpd: num({unit: 's', min: 1e-15, max: 1e6, default: SEQUENTIAL_DEFAULTS.tpd}),
  q0: enumOf(Q0_VALUES, 'low'),
  qn: bool(true)
});
export function sequentialParamSchema(type) {
  if (type === LATCH_TYPE) return {kind: enumOf(LATCH_KINDS, 'sr'), ...COMMON()};
  if (type === FLIPFLOP_TYPE) return {kind: enumOf(FLIPFLOP_KINDS, 'd'), edge: enumOf(FLIPFLOP_EDGES, 'rising'), preset: bool(false), clear: bool(false), ...COMMON()};
  throw new RangeError('Not a sequential block: ' + type);
}
const defaultsOf = (type) => Object.fromEntries(Object.entries(sequentialParamSchema(type)).filter(([, s]) => s.default !== undefined).map(([k, s]) => [k, s.default]));
const numberOf = (x) => {
  if (typeof x === 'number') return Number.isFinite(x) ? x : undefined;
  if (typeof x !== 'string' || !x.trim() || x.includes('μ')) return undefined;
  try { const v = parseNumber(x.trim()); return Number.isFinite(v) ? v : undefined; } catch { return undefined; }
};
/** Parameters with defaults and numbers parsed (raw Inspector strings accepted). Throws RangeError on an invalid value. */
export function resolveSequentialParams(type, params = {}) {
  const p = {...defaultsOf(type), ...params};
  const kinds = type === LATCH_TYPE ? LATCH_KINDS : FLIPFLOP_KINDS;
  if (!kinds.includes(p.kind)) throw new RangeError(`kind must be one of ${kinds.join(', ')}`);
  const out = {kind: p.kind};
  for (const k of ['high', 'low', 'vs', 'tpd']) { const v = numberOf(p[k]); if (v === undefined) throw new RangeError(`${k} must be a number`); out[k] = v; }
  if (p.vth !== undefined && p.vth !== '' && p.vth !== null) { const v = numberOf(p.vth); if (v === undefined) throw new RangeError('vth must be a number'); out.vth = v; }
  if (!Q0_VALUES.includes(p.q0)) throw new RangeError('q0 must be low or high');
  out.q0 = p.q0; out.qn = p.qn !== false;
  if (type === FLIPFLOP_TYPE) {
    if (!FLIPFLOP_EDGES.includes(p.edge)) throw new RangeError('edge must be rising or falling');
    out.edge = p.edge; out.preset = p.preset === true; out.clear = p.clear === true;
  }
  return out;
}

/* ---------------- ports and symbol ---------------- */
/** Port ids in netlist order: data / clock inputs, [pre], [clr], q, [qn]. */
export function sequentialPortIds(type, params = {}) {
  const p = resolveSequentialParams(type, params);
  return [...LEFT[type][p.kind], ...(p.preset ? ['pre'] : []), ...(p.clear ? ['clr'] : []), 'q', ...(p.qn ? ['qn'] : [])];
}
const symbolSpec = (type, p) => ({
  left: LEFT[type][p.kind].map((id) => ({id, label: LABELS[id], clock: id === 'clk', bubble: id === 'clk' && p.edge === 'falling'})),
  right: ['q', ...(p.qn ? ['qn'] : [])].map((id) => ({id, label: LABELS[id]})),
  top: p.preset ? {id: 'pre', label: LABELS.pre, bubble: true} : null,
  bottom: p.clear ? {id: 'clr', label: LABELS.clr, bubble: true} : null
});
/** Drawing of the block with these parameters ({elements, bbox, pins}; block-symbols.js sequentialSymbol). */
export function sequentialBlockSymbol(type, params = {}) {
  let p;
  try { p = resolveSequentialParams(type, params); } catch { p = resolveSequentialParams(type, {}); }
  return sequentialSymbol(symbolSpec(type, p));
}
export const sequentialLocalBox = (type, params = {}) => ({...sequentialBlockSymbol(type, params).bbox});
const port = (id, side, x, y) => ({id, kind: 'electrical', domain: DOMAIN, label: LABELS[id], side, offset: {x, y}});
/** Ports (netlist order) with their offsets: the left rows, PRE on top, CLR at the bottom, Q and Q̄ on the right. */
export function sequentialPorts(type, params = {}) {
  const p = resolveSequentialParams(type, params), s = symbolSpec(type, p);
  const g = sequentialGeometry({left: s.left.length, right: s.right.length, top: Boolean(s.top), bottom: Boolean(s.bottom)});
  const at = new Map();
  s.left.forEach((x, i) => at.set(x.id, g.pins.left[i]));
  s.right.forEach((x, i) => at.set(x.id, g.pins.right[i]));
  if (s.top) at.set('pre', g.pins.top);
  if (s.bottom) at.set('clr', g.pins.bottom);
  return sequentialPortIds(type, p).map((id) => { const q = at.get(id); return port(id, q.side, q.x, q.y); });
}

/* ---------------- realization: the generated .subckt ---------------- */
const fnv1a = (s) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).toUpperCase().padStart(8, '0'); };
const canonical = (type, p) => [type, p.kind, p.high, p.low, p.vth ?? '', p.vs, p.tpd, p.q0, p.qn ? 1 : 0, p.edge ?? '', p.preset ? 1 : 0, p.clear ? 1 : 0].map(String).join('|');
/** Name of the subcircuit generated for these parameters: EEVL_<SRLATCH|DLATCH|DFF|JKFF|TFF>_<8 hex>. */
export function sequentialSubcktName(type, params = {}) {
  const p = resolveSequentialParams(type, params);
  return `EEVL_${SUBCKT_TAG[type][p.kind]}_${fnv1a(canonical(type, p))}`;
}
const KIND_TEXT = {sr: 'SR latch', d: 'D latch', dff: 'D flip-flop', jk: 'JK flip-flop', t: 'T flip-flop'};
/**
 * Lines of the generated `.subckt` (definition, one comment, the cards, `.nodeset` of Q0, `.ends`). Stages (gate + lag1 delay):
 * SR latch: Q = NOR(R, Q̄), Q̄ = NOR(S, Q). D latch: S' = AND(D, EN), R' = AND(NOT D, EN) into the SR latch. D flip-flop: master D latch
 * enabled by the inverted clock and slave D latch enabled by the clock (11 gates, the `logic-d-flipflop` example; falling edge: the
 * two enables swapped). JK: D = J·Q̄ + K̄·Q = OR(AND(J, Q̄), NOR(K, Q̄)). T: D = XOR(T, Q). PRE / CLR (active low): NOT, then a third
 * input of the Q̄ (PRE) / Q (CLR) NOR of BOTH the master and the slave latch, and the raw input as a third input of the steering AND
 * that drives the other NOR of each latch (asynchronous: they act whatever the clock, Q in 3·tpd). PRE = CLR = 0 is forbidden: both
 * outputs HIGH while both are asserted (74x74 / CD4013 convention, one extra OR stage), no precedence; releasing them together is a race.
 * (The SR latch keeps both outputs low for S = R = 1, the NOR-latch convention.)
 */
export function sequentialSubcktLines(type, params = {}) {
  const p = resolveSequentialParams(type, params), name = sequentialSubcktName(type, p), ports = sequentialPortIds(type, p);
  const lv = {high: p.high, low: p.low, vs: p.vs, ...(p.vth !== undefined ? {vth: p.vth} : {})};
  const qn = p.qn ? 'qn' : 'eevl_qn', cards = [];
  let k = 0;
  const gate = (gateType, out, ins) => {
    const g = `E${++k}`, d = `E${++k}`, gOut = `eevl_${out.replace(/^eevl_/, '')}_g`;
    cards.push(blockCard(gateType, g, [gOut, ...ins], gateType === 'logic_not' ? lv : {inputs: ins.length, ...lv}),
      blockCard('math_delay', d, [out, gOut], {T: p.tpd, form: 'lag1'}));
  };
  const latches = [];   // [q, q̄] pairs whose state Q0 sets
  if (type === LATCH_TYPE && p.kind === 'sr') {
    gate('logic_nor', 'q', ['r', qn]); gate('logic_nor', qn, ['s', 'q']);
    latches.push(['q', qn]);
  } else if (type === LATCH_TYPE) {
    gate('logic_not', 'eevl_dn', ['d']); gate('logic_and', 'eevl_sx', ['d', 'en']); gate('logic_and', 'eevl_rx', ['eevl_dn', 'en']);
    gate('logic_nor', 'q', ['eevl_rx', qn]); gate('logic_nor', qn, ['eevl_sx', 'q']);
    latches.push(['q', qn]);
  } else {
    // PRE = CLR = 0 (74x74, CD4013 convention): both outputs high, no precedence. The NOR core then has internal Q / Q̄ nodes and two
    // OR stages (one more tpd) add the "both asserted" term, only when both asynchronous inputs exist.
    const both = p.preset && p.clear, cq = both ? 'eevl_qc' : 'q', cqn = both ? 'eevl_qnc' : qn;
    let d = 'd';
    if (p.kind === 'jk') { gate('logic_and', 'eevl_ja', ['j', cqn]); gate('logic_nor', 'eevl_kb', ['k', cqn]); gate('logic_or', 'eevl_d', ['eevl_ja', 'eevl_kb']); d = 'eevl_d'; }
    if (p.kind === 't') { gate('logic_xor', 'eevl_d', ['t', cq]); d = 'eevl_d'; }
    gate('logic_not', 'eevl_clkn', ['clk']);
    const [men, sen] = p.edge === 'falling' ? ['clk', 'eevl_clkn'] : ['eevl_clkn', 'clk'];
    if (p.preset) gate('logic_not', 'eevl_pa', ['pre']);
    if (p.clear) gate('logic_not', 'eevl_ca', ['clr']);
    // asserted (low) PRE / CLR: a third input of the NOR they force (through NOT) and of the steering AND that would fight it
    // (the raw active-low input: 0 blocks the AND), in both latches, so Q answers in 3·tpd whatever the clock
    const ca = p.clear ? ['eevl_ca'] : [], pa = p.preset ? ['eevl_pa'] : [], noClr = p.clear ? ['clr'] : [], noPre = p.preset ? ['pre'] : [];
    gate('logic_not', 'eevl_mdn', [d]); gate('logic_and', 'eevl_ms', [d, men, ...noClr]); gate('logic_and', 'eevl_mr', ['eevl_mdn', men, ...noPre]);
    gate('logic_nor', 'eevl_qm', ['eevl_mr', 'eevl_qmb', ...ca]); gate('logic_nor', 'eevl_qmb', ['eevl_ms', 'eevl_qm', ...pa]);
    gate('logic_not', 'eevl_sdn', ['eevl_qm']); gate('logic_and', 'eevl_ss', ['eevl_qm', sen, ...noClr]); gate('logic_and', 'eevl_sr', ['eevl_sdn', sen, ...noPre]);
    gate('logic_nor', cq, ['eevl_sr', cqn, ...ca]); gate('logic_nor', cqn, ['eevl_ss', cq, ...pa]);
    if (both) { gate('logic_and', 'eevl_both', ['eevl_pa', 'eevl_ca']); gate('logic_or', 'q', [cq, 'eevl_both']); gate('logic_or', qn, [cqn, 'eevl_both']); }
    latches.push(['eevl_qm', 'eevl_qmb'], [cq, cqn]);
  }
  const [hi, lo] = p.q0 === 'high' ? [p.high, p.low] : [p.low, p.high];
  const gOf = (n) => `eevl_${n.replace(/^eevl_/, '')}_g`;
  // the asynchronous inputs are guessed inactive (high): at the 0 V start an active-low PRE / CLR reads "asserted" in the first Newton
  // iteration and pulls the latches away from Q0 (measured: EEVL and ngspice-41 then end on the metastable point Q = Q̄ = (high+low)/2)
  const inactive = [...(p.preset ? [['pre', p.high]] : []), ...(p.clear ? [['clr', p.high]] : [])];
  const nodeset = [...latches.flatMap(([a, b]) => [[a, hi], [b, lo], [gOf(a), hi], [gOf(b), lo]]), ...inactive].map(([n, v]) => `V(${n})=${String(v)}`).join(' ');
  const what = type === LATCH_TYPE ? KIND_TEXT[p.kind] : KIND_TEXT[p.kind === 'd' ? 'dff' : p.kind] + (p.edge === 'falling' ? ', falling edge' : ', rising edge');
  return [`.subckt ${name} ${ports.join(' ')}`,
    `* EEVL ${what}: smooth gates (vs=${String(p.vs)} V) + lag1 delay tpd=${String(p.tpd)} s per stage; Q0=${p.q0}. Generated from the editor block: edit the block, not this text.`,
    ...cards, `.nodeset ${nodeset}`, `.ends ${name}`];
}
/** SPICE lines of a sequential block: [X card, the `.subckt` text (one string with newlines; written once per parameter set)]. */
export function sequentialLines(type, name, nodes, params = {}) {
  const ids = sequentialPortIds(type, params);
  if (!Array.isArray(nodes) || nodes.length !== ids.length) throw new TypeError('Invalid node list');
  return [`${name} ${nodes.join(' ')} ${sequentialSubcktName(type, params)}`, sequentialSubcktLines(type, params).join('\n')];
}

/* ---------------- Inspector ---------------- */
/** Cross-field check (raw Inspector values or stored ones): null or {param, key, args, message} as checkBlockParams. */
export function checkSequentialParams(type, params) {
  const fail = (param, key, args, message) => ({param, key, args: args ?? {}, message});
  let p;
  try { p = resolveSequentialParams(type, params); } catch (e) { return fail(/vth/.test(e.message) ? 'vth' : null, 'block.err.compile', {message: e.message}, e.message); }
  if (!(p.vs === 0 || (p.vs >= VS_MIN && p.vs <= VS_MAX))) return fail('vs', 'block.err.vs', {min: VS_MIN, max: VS_MAX}, `The transition width vs must be 0 (hard step) or between ${VS_MIN} and ${VS_MAX} V.`);
  if (!(p.tpd > 0)) return fail('tpd', 'block.err.tpd', {}, 'The propagation delay tpd must be a positive number of seconds.');
  if (!(p.high > p.low)) return fail('high', 'block.err.seqLevels', {}, 'The high level must be greater than the low level.');
  if (p.vth !== undefined && !(p.vth > p.low && p.vth < p.high)) return fail('vth', 'block.err.seqVth', {}, 'The threshold vth must lie between the low and the high level.');
  return null;
}
/** Short text under the symbol: tpd (and the edge of a falling-edge flip-flop). */
export function sequentialValueText(c, fmt) {
  const p = c.params ?? {};
  return `${p.edge === 'falling' ? '↓ ' : ''}tpd=${fmt(p.tpd ?? SEQUENTIAL_DEFAULTS.tpd)}s`;
}
/** Analog descriptor fields of the two blocks (merged into analog.js descriptors like blockDescriptorSpecs). */
export function sequentialDescriptorSpecs() {
  return SEQUENTIAL_TYPES.map((id) => {
    const schema = sequentialParamSchema(id), box = sequentialLocalBox(id, {});
    return {
      id, nameKey: 'editor.analog.' + id, name: id === LATCH_TYPE ? 'Latch' : 'Flip-flop', category: 'logic',
      netlist: {kind: 'card', prefix: 'X', letter: 'X', block: true, subckt: true},
      ports: sequentialPorts(id, {}), portsFor: (params) => sequentialPorts(id, params), center: {...SEQ_CENTER},
      symbol: {renderer: 'block', shape: id === LATCH_TYPE ? 'latch' : 'flipflop', bbox: box, width: SEQ_WIDTH},
      parameterSchema: schema, check: (params) => checkSequentialParams(id, params),
      solver: {analyses: Object.freeze(['dc', 'ac', 'tran'])}
    };
  });
}

/* ---------------- text -> diagram ---------------- */
const norm = (s) => s.replace(/\s+/g, ' ').trim().toLowerCase();
/**
 * Recognise an instance of a sequential block described by `* @block`. `tokens`: the X card words; `defOf(name)`: the definition
 * cards (texts, `.subckt` … `.ends`, comments excluded) or null. Returns {params, nodes, q0Adopted?} or {reason}. Q0 differing
 * between `@block` and the definition: the definition (the text, which is what simulates) wins.
 */
export function matchSequentialInstance(type, params, tokens, defOf) {
  let ids;
  try { ids = sequentialPortIds(type, params); } catch (e) { return {reason: e.message}; }
  if (tokens.length !== ids.length + 2) return {reason: `the instance has ${tokens.length - 2} nodes; the block with these parameters has ${ids.length} ports`};
  const sub = tokens.at(-1), nodes = tokens.slice(1, -1);
  const tryWith = (q) => {
    const pp = {...params, q0: q};
    if (norm(sub) !== norm(sequentialSubcktName(type, pp))) return 'name';
    const def = defOf(sub);
    if (!def) return 'missing';
    const want = sequentialSubcktLines(type, pp).filter((l) => !l.startsWith('*')).map(norm), got = def.map(norm);
    return want.length === got.length && want.every((w, i) => w === got[i]) ? null : 'text';
  };
  const q0 = resolveSequentialParams(type, params).q0, other = q0 === 'low' ? 'high' : 'low';
  const first = tryWith(q0);
  if (first === null) return {params, nodes};
  if (tryWith(other) === null) return {params: {...params, q0: other}, nodes, q0Adopted: other};
  if (first === 'missing') return {reason: `the subcircuit "${sub}" is not defined in the netlist`};
  if (first === 'name') return {reason: `the instance names "${sub}", not the subcircuit generated for these parameters (${sequentialSubcktName(type, params)})`};
  return {reason: `the definition of "${sub}" differs from the one generated for these parameters (edited by hand?)`};
}
