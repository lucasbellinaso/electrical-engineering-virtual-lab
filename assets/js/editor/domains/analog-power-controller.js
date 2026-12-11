// Power converter controller block of the analog package (EEVL Spice): ONE palette item whose `kind` (buck, boost, PFC boost)
// chooses the averaged controller model and its pins (docs/VISUAL-EDITOR.md, "Controlador de conversor de potência"). No DOM,
// no eval/Function. The model text comes from circuits/power-controller-model.js (shared with the LTspice importer).
//
// Netlist: like the Latch / Flip-flop blocks (analog-sequential.js), ONE instance `X<name> <port nodes> <subckt>` plus the text of
// the generated `.subckt` (written once per parameter set; stable name EEVL_PWRCTRL_<KIND>_<8 hex digits of FNV-1a of its cards).
// The parameters are numbers inside the cards, so the text alone says what simulates. Internal nodes are `eevl_*` (hidden in the
// result lists by internal-nodes.js). Round trip: `* @block <X> power_controller k=v …` (defaults omitted) + the X card + its
// `.subckt`; text -> diagram recognises the block only when the definition is, card by card, the generated one.
import {parseNumber} from '../../../vendor/spice-ts/solver/dist/parser/tokenizer.js';
import {POWER_CONTROLLER_KINDS, POWER_CONTROLLER_DEFAULTS, POWER_CONTROLLER_PARAMS, powerControllerPorts,
  powerControllerSubcktLines, powerControllerSubcktName} from '../../circuits/power-controller-model.js';
import {chipSymbol, CHIP_WIDTH} from '../block-symbols.js?v=1.1.183';

export const POWER_CONTROLLER_TYPE = 'power_controller';
export const isPowerControllerType = (id) => id === POWER_CONTROLLER_TYPE;
export const POWER_COMP_MODES = Object.freeze(['internal', 'external']);
export const POWER_AUX_MODES = Object.freeze(['none', 'ic']);
const DOMAIN = 'analog';
const LABELS = Object.freeze({vin: 'VIN', in: 'IN', lin: 'LIN', sw: 'SW', out: 'OUT', ret: 'RET', aux: 'AUX', fb: 'FB', vsense: 'VSENSE', gnd: 'GND', comp: 'COMP',
  en: 'EN', ovp: 'OVP', vref: 'VREF', vcc: 'VCC', vreg: 'VREG', gate: 'GATE', cs: 'CS', zcd: 'ZCD'});
const TITLES = Object.freeze({buck: 'BUCK', boost: 'BOOST', pfc_boost: 'PFC BOOST', flyback: 'FLYBACK', pfc_flyback: 'PFC FLYBACK'});
const RIGHT = new Set(['sw', 'out', 'ret', 'aux', 'vref', 'vreg', 'gate', 'cs', 'zcd']);
/** Units of the numeric parameters (Inspector). */
const UNITS = Object.freeze({Vref: 'V', gm: 'S', Rea: 'Ω', Rc: 'Ω', Cc: 'F', Gcs: 'A/V', Voff: 'V', Ilim: 'A', Rs: 'Ω', Vlim: 'V',
  Ivmax: 'A', Kmul: 'V', Vc0: 'V', Vcspan: 'V', Vcmax: 'V', Ven: 'V', Vrefo: 'V', Vvreg: 'V', Vshunt: 'V', Nps: '', Naux: '', Vfo: 'V'});
const POSITIVE = new Set(['gm', 'Rea', 'Rc', 'Cc', 'Gcs', 'Ilim', 'Rs', 'Vlim', 'Ivmax', 'Kmul', 'Vcspan', 'Vcmax', 'Vvreg', 'Vshunt', 'Nps', 'Naux']);

/* ---------------- parameters ---------------- */
const enumOf = (values, def) => ({type: 'enum', values: [...values], default: def, omitDefault: true});
const kindsUsing = (k) => POWER_CONTROLLER_KINDS.filter((kind) => POWER_CONTROLLER_PARAMS[kind].includes(k));
export function powerControllerParamSchema() {
  const s = {kind: enumOf(POWER_CONTROLLER_KINDS, 'buck'), comp: enumOf(POWER_COMP_MODES, 'internal'), aux: enumOf(POWER_AUX_MODES, 'none')};
  const numOf = (k, when) => ({type: 'number', unit: UNITS[k], default: POWER_CONTROLLER_DEFAULTS[k], min: POSITIVE.has(k) ? 0 : -1e6, max: 1e12, omitDefault: true, ...(when ? {when} : {})});
  for (const k of POWER_CONTROLLER_PARAMS.common) s[k] = numOf(k);
  for (const k of POWER_CONTROLLER_PARAMS.comp) s[k] = numOf(k, {comp: ['internal']});
  for (const k of new Set(POWER_CONTROLLER_KINDS.flatMap((kind) => POWER_CONTROLLER_PARAMS[kind]))) s[k] = numOf(k, {kind: kindsUsing(k)});
  for (const k of POWER_CONTROLLER_PARAMS.aux) s[k] = numOf(k, {aux: ['ic']});
  return s;
}
const numberOf = (x) => {
  if (typeof x === 'number') return Number.isFinite(x) ? x : undefined;
  if (typeof x !== 'string' || !x.trim() || x.includes('μ')) return undefined;
  try { const v = parseNumber(x.trim()); return Number.isFinite(v) ? v : undefined; } catch { return undefined; }
};
/** {config: {kind, comp, aux}, values: {numeric parameters the configuration uses}}. Throws RangeError on an invalid value. */
export function resolvePowerControllerParams(params = {}) {
  const kind = params.kind ?? 'buck', comp = params.comp ?? 'internal', aux = params.aux ?? 'none';
  if (!POWER_CONTROLLER_KINDS.includes(kind)) throw new RangeError(`kind must be one of ${POWER_CONTROLLER_KINDS.join(', ')}`);
  if (!POWER_COMP_MODES.includes(comp)) throw new RangeError('comp must be internal or external');
  if (!POWER_AUX_MODES.includes(aux)) throw new RangeError('aux must be none or ic');
  const keys = [...POWER_CONTROLLER_PARAMS.common, ...(comp === 'internal' ? POWER_CONTROLLER_PARAMS.comp : []),
    ...POWER_CONTROLLER_PARAMS[kind], ...(aux === 'ic' ? POWER_CONTROLLER_PARAMS.aux : [])];
  const values = {};
  for (const k of keys) {
    const v = numberOf(params[k] ?? POWER_CONTROLLER_DEFAULTS[k]);
    if (v === undefined) throw new RangeError(`${k} must be a number`);
    values[k] = v;
  }
  return {config: {kind, comp, aux}, values};
}

/* ---------------- ports and symbol ---------------- */
export const powerControllerPortIds = (params = {}) => powerControllerPorts(resolvePowerControllerParams(params).config);
const layout = (params) => {
  let r;
  try { r = resolvePowerControllerParams(params); } catch { r = resolvePowerControllerParams({}); }
  const ids = powerControllerPorts(r.config), left = ids.filter((id) => id !== 'gnd' && !RIGHT.has(id)), right = ids.filter((id) => RIGHT.has(id));
  return {ids, left, right, kind: r.config.kind};
};
/** Drawing ({elements, bbox, pins}; block-symbols.js chipSymbol): stage and sense pins on the left, SW / OUT and outputs on the right, GND below. */
export function powerControllerSymbol(params = {}) {
  const {left, right, kind} = layout(params);
  return chipSymbol({title: TITLES[kind], left: left.map((id) => LABELS[id]), right: right.map((id) => LABELS[id]), bottom: LABELS.gnd});
}
export const powerControllerLocalBox = (params = {}) => ({...powerControllerSymbol(params).bbox});
const port = (id, side, x, y) => ({id, kind: 'electrical', domain: DOMAIN, label: LABELS[id], side, offset: {x, y}});
/** Ports in netlist order with their offsets. */
export function powerControllerPortsOf(params = {}) {
  const {ids, left, right} = layout(params), g = powerControllerSymbol(params).pins, at = new Map();
  left.forEach((id, i) => at.set(id, g.left[i]));
  right.forEach((id, i) => at.set(id, g.right[i]));
  at.set('gnd', g.bottom);
  return ids.map((id) => { const q = at.get(id); return port(id, q.side, q.x, q.y); });
}

/* ---------------- realization ---------------- */
export function powerControllerName(params = {}) {
  const {config, values} = resolvePowerControllerParams(params);
  return powerControllerSubcktName(config, values);
}
export function powerControllerDefinition(params = {}) {
  const {config, values} = resolvePowerControllerParams(params);
  return powerControllerSubcktLines(powerControllerSubcktName(config, values), config, values);
}
/** SPICE lines: [X card, the `.subckt` text (one string with newlines; written once per parameter set)]. */
export function powerControllerLines(name, nodes, params = {}) {
  const ids = powerControllerPortIds(params);
  if (!Array.isArray(nodes) || nodes.length !== ids.length) throw new TypeError('Invalid node list');
  return [`${name} ${nodes.join(' ')} ${powerControllerName(params)}`, powerControllerDefinition(params).join('\n')];
}

/* ---------------- Inspector ---------------- */
export function checkPowerControllerParams(params) {
  const fail = (param, key, args, message) => ({param, key, args: args ?? {}, message});
  let r;
  try { r = resolvePowerControllerParams(params); } catch (e) { return fail(null, 'block.err.compile', {message: e.message}, e.message); }
  for (const [k, v] of Object.entries(r.values)) if (POSITIVE.has(k) && !(v > 0)) return fail(k, 'block.err.positive', {name: k}, `${k} must be greater than zero.`);
  return null;
}
/** Short text under the symbol: the reference voltage. */
export function powerControllerValueText(c, fmt) {
  return `Vref=${fmt(c.params?.Vref ?? POWER_CONTROLLER_DEFAULTS.Vref)}V`;
}
export function powerControllerDescriptorSpec() {
  const box = powerControllerLocalBox({});
  return {
    id: POWER_CONTROLLER_TYPE, nameKey: 'editor.analog.' + POWER_CONTROLLER_TYPE, name: 'Power converter controller', category: 'power',
    netlist: {kind: 'card', prefix: 'X', letter: 'X', block: true, subckt: true},
    ports: powerControllerPortsOf({}), portsFor: (params) => powerControllerPortsOf(params), center: {x: CHIP_WIDTH / 2, y: 0},
    symbol: {renderer: 'block', shape: 'controller', bbox: box, width: CHIP_WIDTH},
    parameterSchema: powerControllerParamSchema(), check: (params) => checkPowerControllerParams(params),
    solver: {analyses: Object.freeze(['dc', 'ac', 'tran'])}
  };
}

/* ---------------- text -> diagram ---------------- */
const norm = (s) => s.replace(/\s+/g, ' ').trim().toLowerCase();
/** Recognise an instance described by `* @block`: {params, nodes} or {reason} (as matchSequentialInstance). */
export function matchPowerControllerInstance(params, tokens, defOf) {
  let ids;
  try { ids = powerControllerPortIds(params); } catch (e) { return {reason: e.message}; }
  if (tokens.length !== ids.length + 2) return {reason: `the instance has ${tokens.length - 2} nodes; the block with these parameters has ${ids.length} ports`};
  const sub = tokens.at(-1), nodes = tokens.slice(1, -1), want = powerControllerName(params);
  if (norm(sub) !== norm(want)) return {reason: `the instance names "${sub}", not the subcircuit generated for these parameters (${want})`};
  const def = defOf(sub);
  if (!def) return {reason: `the subcircuit "${sub}" is not defined in the netlist`};
  const lines = powerControllerDefinition(params).filter((l) => !l.startsWith('*')).map(norm), got = def.map(norm);
  if (lines.length !== got.length || lines.some((w, i) => w !== got[i])) return {reason: `the definition of "${sub}" differs from the one generated for these parameters (edited by hand?)`};
  return {params, nodes};
}
