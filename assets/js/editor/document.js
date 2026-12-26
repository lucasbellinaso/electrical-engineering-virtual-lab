// Domain-agnostic document model of the generic visual editor (experimental, no app consumer yet).
// Pure logic, no DOM. See docs/VISUAL-EDITOR.md (sections 2.1, 3, 6) and docs/API.md.
import {indexNets} from '../schematic/connectivity.js?v=1.1.183';
import {checkBundleDomains, isIdentifiedBundle} from './conductors.js?v=1.1.183';
import {followEnds, isOrthogonalPath, orthogonalizePath} from './wire-geometry.js?v=1.1.183';

export const FORMAT = 'eevl-editor-document';
export const FORMAT_VERSION = 6;
/**
 * Older versions accepted by fromJSON and migrated on load: v1 -> v2 wires made orthogonal; v2 -> v3 symbol geometry
 * changed (longer leads: the package's `legacy` table gives the old pins, components are shifted so bodies stay put and
 * wires attached to them follow rubber-band style). v3 also allows the optional component `display` flags. v3 -> v4: the net
 * label symbol got a one-grid lead between its pin and the flag (package.legacy[3].netlabel, same mechanism as v2 -> v3). v4 -> v5: the FastSim
 * transformers took the pin layout of the EEVL Spice ones (package.legacy[4].transformer*, same mechanism).
 */
export const MIGRATABLE_VERSIONS = Object.freeze([1, 2, 3, 4, 5]);
/** `any` = wildcard port of a net label: it adopts the kind/domain of whatever its net connects (never counted in kind, domain or driver rules). */
export const PORT_KINDS = Object.freeze(['electrical', 'signal-in', 'signal-out', 'any', 'bundle']);
/** Net class of a port kind: `bundle` ports (a bundle of N lines of one kind, domain "<domain>-<N>") only join bundles of the same domain. */
const portClass = (k) => (k === 'electrical' ? 'electrical' : k === 'bundle' ? 'bundle' : 'signal');
export const ROTATIONS = Object.freeze([0, 90, 180, 270]);
/**
 * Types that accept a 45° tilt (component field `tilt: true`: the body is drawn 45° further clockwise about the pivot): the two-terminal
 * R, L and C of both simulators. The pins stay on the 10 px grid: each pin is the pivot plus its tilted offset with every coordinate rounded
 * to the nearest multiple of 10 (symmetric about the pivot), and the symbol's leads are stretched or shortened to reach it.
 */
export const TILTABLE = Object.freeze(new Set(['resistor', 'capacitor', 'inductor', 'diode']));
const TILT_GRID = 10;
// nearest multiple of 10, symmetric about the pivot, but never more than TILT_SLACK short of the exact tilted pin: a pin that lands INSIDE the symbol's own lead would
// leave the lead sticking out past the connection node (it looks unconnected), so those pins go one grid step outward and the lead is stretched instead
const TILT_SLACK = 0.01;   // the lead must end EXACTLY on the grid pin: never any overshoot
// Resistor and inductor (60 px long): the pin goes one grid step CLOSER (rounded down) on both sides, because stretching the lead to the outer pin made them too long;
// the lead of the symbol that would then stick out past the pin is cut exactly at the pin (editor-view: tiltLeads). Capacitor and diode keep the outward rule above.
const ROUND_DOWN = new Set(['resistor', 'inductor']);
const snapSym = (v, down = false) => { const a = Math.abs(v); if (down) return Math.sign(v) * Math.floor(a / TILT_GRID + 1e-9) * TILT_GRID; let r = Math.round(a / TILT_GRID + 1e-9) * TILT_GRID; if (r < a - TILT_SLACK) r += TILT_GRID; return Math.sign(v) * r; };
/** World position of a local offset of a TILTED component (mirror, rotation, then +45° about the pivot, snapped to the grid, symmetric about the pivot). */
export function tiltedPoint(descriptor, component, offset) {
  const pv = pivotOf(descriptor), rel = {x: offset.x - pv.x, y: offset.y - pv.y};
  const c = transformPoint(pv, component.rotation, component.mirror, component.position);
  const q = transformPoint(rel, (component.rotation + 45), component.mirror, {x: 0, y: 0});
  const down = ROUND_DOWN.has(descriptor.type);
  return {x: c.x + snapSym(q.x, down) + 0, y: c.y + snapSym(q.y, down) + 0};
}
export const PARAM_TYPES = Object.freeze(['number', 'integer', 'string', 'boolean', 'enum']);

/** Explicit error with a stable machine-readable `code`. */
// Brand checked by instanceof, so errors stay recognisable when the module is loaded under two URLs
// (e.g. with and without the ?v= cache-busting tag).
const EDITOR_ERROR = Symbol.for('eevl.editor.EditorError');
export class EditorError extends Error {
  static [Symbol.hasInstance](x) { return x?.[EDITOR_ERROR] === true; }
  constructor(code, message, details) {
    super(message);
    Object.defineProperty(this, EDITOR_ERROR, {value: true});
    this.name = 'EditorError';
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}
const fail = (code, message, details) => { throw new EditorError(code, message, details); };

const NAME_RE = /^[A-Za-z][A-Za-z0-9_]*$/;            // params, ports, prefixes
const TYPE_RE = /^[A-Za-z][A-Za-z0-9_.-]*$/;          // type names and domain ids
const ID_RE = /^[A-Za-z][A-Za-z0-9_]*$/;              // component ids
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isInt = Number.isSafeInteger;
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

export function deepFreeze(v) {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const k of Object.keys(v)) deepFreeze(v[k]);
  }
  return v;
}
export function clone(v) { return v === undefined ? v : JSON.parse(JSON.stringify(v)); }

/** Per-component label visibility {name?:boolean, value?:boolean}; missing keys mean true. Throws 'invalid-display'. */
/** Longest free text a component may show in place of its automatic value text (`display.text`; `$...$` is LaTeX). */
export const DISPLAY_TEXT_MAX = 200;
export const LABEL_POSITIONS = Object.freeze(['auto', 'right', 'left', 'top', 'bottom']);
export function checkDisplay(display, what = 'componente') {
  const okParams = (v) => isObj(v) && Object.entries(v).every(([k, on]) => NAME_RE.test(k) && typeof on === 'boolean');
  if (!isObj(display) || Object.keys(display).some((k) => k !== 'name' && k !== 'value' && k !== 'params' && k !== 'pos' && k !== 'text') ||
      Object.entries(display).some(([k, v]) => (k === 'params' ? !okParams(v) : k === 'pos' ? !LABEL_POSITIONS.includes(v) || v === 'auto' : k === 'text' ? typeof v !== 'string' || !v || v.length > DISPLAY_TEXT_MAX : typeof v !== 'boolean'))) {
    fail('invalid-display', `${what}: display deve ser {name?: boolean, value?: boolean, params?: {parametro: boolean}, pos?: right|left|top|bottom, text?: texto de até ${DISPLAY_TEXT_MAX} caracteres}.`, {display});
  }
  return display;
}
/** Effective display flags of a component: name and value default to true; `params` lists the parameters shown beside the symbol (default none); `pos` is the side of the labels ('auto' = best free side). */
export const displayOf = (c) => ({name: c.display?.name !== false, value: c.display?.value !== false, params: {...(c.display?.params ?? {})}, pos: c.display?.pos ?? 'auto', text: c.display?.text ?? ''});

/** Validate a point on the integer grid; returns a clean copy. */
export function checkPoint(p, what = 'ponto') {
  if (!isObj(p) || !isInt(p.x) || !isInt(p.y)) fail('invalid-point', `${what} deve ter coordenadas inteiras x e y (grade).`, p);
  return {x: p.x, y: p.y};
}

// ---------- parameter schema ----------

function normalizeParamSchema(name, s, where) {
  if (!NAME_RE.test(name)) fail('invalid-descriptor', `${where}: nome de parâmetro inválido "${name}".`);
  if (!isObj(s)) fail('invalid-descriptor', `${where}.${name}: esquema deve ser objeto.`);
  if (!PARAM_TYPES.includes(s.type)) fail('invalid-descriptor', `${where}.${name}: tipo "${s.type}" inválido (${PARAM_TYPES.join('|')}).`);
  const out = {type: s.type};
  if (s.hidden === true) out.hidden = true;   // set by the domain itself (e.g. detected from the connections): not shown in the inspector
  if (typeof s.validate === 'function') out.validate = s.validate;
  if (s.unit !== undefined) {
    if (typeof s.unit !== 'string') fail('invalid-descriptor', `${where}.${name}: unit deve ser texto.`);
    out.unit = s.unit;
  }
  if (s.type === 'number' || s.type === 'integer') {
    for (const k of ['min', 'max']) {
      if (s[k] !== undefined) {
        if (typeof s[k] !== 'number' || !Number.isFinite(s[k])) fail('invalid-descriptor', `${where}.${name}: ${k} deve ser finito.`);
        out[k] = s[k];
      }
    }
    if (out.min !== undefined && out.max !== undefined && out.min > out.max) fail('invalid-descriptor', `${where}.${name}: min > max.`);
  }
  // presentation given by the host for a type it builds (a submodel instance's window, fastsim/param-window.js): the field's label, the title
  // of its group, a condition the host evaluates (paramActive), the text of each option, and the range of a number written as text
  if (typeof s.label === 'string' && s.label) out.label = s.label;
  if (typeof s.group === 'string' && s.group) out.group = s.group;
  if (typeof s.whenExpr === 'string' && s.whenExpr) out.whenExpr = s.whenExpr;
  if (s.type === 'enum' && isObj(s.optionLabels)) out.optionLabels = Object.freeze(Object.fromEntries(Object.entries(s.optionLabels).filter(([, v]) => typeof v === 'string' || isObj(v)).map(([k, v]) => [k, isObj(v) ? Object.freeze({...v}) : v])));   // a text, or one per language
  if (s.type === 'string' && isObj(s.range)) {
    const r = {};
    for (const k of ['min', 'max']) if (s.range[k] !== undefined) { if (typeof s.range[k] !== 'number' || !Number.isFinite(s.range[k])) fail('invalid-descriptor', `${where}.${name}: range.${k} deve ser finito.`); r[k] = s.range[k]; }
    if (r.min !== undefined && r.max !== undefined && r.min > r.max) fail('invalid-descriptor', `${where}.${name}: range min > max.`);
    out.range = Object.freeze(r);
  }
  if (s.type === 'string' && s.integer === true) {   // whole number written as text (may be an expression): − / + in the inspector, limits only for the steps
    out.integer = true;
    for (const k of ['min', 'max']) {
      if (s[k] !== undefined) {
        if (typeof s[k] !== 'number' || !Number.isFinite(s[k])) fail('invalid-descriptor', `${where}.${name}: ${k} deve ser finito.`);
        out[k] = s[k];
      }
    }
  }
  if (s.type === 'enum') {
    if (!Array.isArray(s.options) || !s.options.length || !s.options.every((o) => typeof o === 'string') || new Set(s.options).size !== s.options.length) {
      fail('invalid-descriptor', `${where}.${name}: enum exige options (textos únicos, não vazio).`);
    }
    out.options = [...s.options];
  }
  if (s.default === undefined) fail('invalid-descriptor', `${where}.${name}: default obrigatório.`);
  out.default = s.default;
  checkParamValue(out, name, s.default, 'invalid-descriptor');
  if (s.multiline === true && s.type === 'string') out.multiline = true;
  if (s.since === true) out.since = true;   // added after documents existed: older files take the default (fillMissingParams)
  if (s.segmented === true && s.type === 'enum') out.segmented = true;
  if (s.pictures === true && s.type === 'enum') out.pictures = true;   // the inspector draws each option as the miniature of the symbol it gives (a submodel's role='topology' or 'symbol')   // the inspector draws the options as one bar of buttons (segmented control) instead of a list
  if (Array.isArray(s.sameSymbol) && s.type === 'enum') out.sameSymbol = s.sameSymbol.map((g) => [...g].filter((o) => out.options.includes(o)));   // enum options drawn alike: the inspector shows one icon per group
  if (s.unique === true) out.unique = true;   // text that must differ (case-insensitive) from the same parameter of the other components that use it (checked by the inspector)
  if (s.step !== undefined) {
    if (typeof s.step !== 'number' || !(s.step > 0)) fail('invalid-descriptor', `${where}.${name}: step deve ser positivo.`);
    out.step = s.step;
  }
  // when: {param: [values]}: the parameter is active (shown, applied) only while those parameters have one of the values (used by the
  // inspector when the host gives no paramActive)
  if (s.when !== undefined) {
    if (!isObj(s.when) || Object.values(s.when).some((v) => !Array.isArray(v))) fail('invalid-descriptor', `${where}.${name}: when deve ser {parâmetro: [valores]}.`);
    out.when = Object.freeze(Object.fromEntries(Object.entries(s.when).map(([k, v]) => [k, Object.freeze([...v])])));
  }
  return out;
}
/** Whether parameter `name` of descriptor `d` is active for `params` (schema `when`); parameters without `when` are always active. */
export function paramActiveByWhen(d, params, name) {
  const w = d?.params?.[name]?.when;
  return !w || Object.entries(w).every(([k, vs]) => vs.includes(params?.[k]));
}

/** Validate a value against a normalized param schema entry. Throws EditorError. */
export function checkParamValue(schema, name, value, code = 'invalid-param') {
  const bad = (m) => fail(code, `Parâmetro "${name}": ${m}`, {name, value});
  switch (schema.type) {
    case 'number':
    case 'integer':
      if (typeof value !== 'number' || !Number.isFinite(value)) bad('esperado número finito.');
      if (schema.type === 'integer' && !Number.isInteger(value)) bad('esperado inteiro.');
      if (schema.min !== undefined && value < schema.min) bad(`${value} < mínimo ${schema.min}.`);
      if (schema.max !== undefined && value > schema.max) bad(`${value} > máximo ${schema.max}.`);
      break;
    case 'string': if (typeof value !== 'string') bad('esperado texto.'); break;
    case 'boolean': if (typeof value !== 'boolean') bad('esperado booleano.'); break;
    case 'enum': if (!schema.options.includes(value)) bad(`valor fora de [${schema.options.join(', ')}].`); break;
  }
  if (schema.validate && !schema.validate(value)) bad('valor inválido.');
  return value;
}

/** Fill defaults and validate a params object against a descriptor. Unknown names are rejected. */
export function resolveParams(descriptor, params = {}) {
  if (!isObj(params)) fail('invalid-param', 'params deve ser objeto.');
  for (const k of Object.keys(params)) {
    if (!own(descriptor.params, k)) fail('invalid-param', `Parâmetro desconhecido "${k}" para o tipo ${descriptor.type}.`, {name: k});
  }
  const out = {};
  for (const [name, schema] of Object.entries(descriptor.params)) {
    out[name] = own(params, name) ? checkParamValue(schema, name, params[name]) : schema.default;
  }
  if (descriptor.netLabel) checkLabelName(descriptor, out[descriptor.netLabel.param]);
  return out;
}

/**
 * Net label names (descriptor.netLabel = {param, caseSensitive, pattern}): non-empty text without any whitespace
 * (so " " and "a b" are refused; no silent trimming) and, when the descriptor gives a `pattern`, matching it.
 * Throws EditorError('invalid-label-name').
 */
export function checkLabelName(descriptor, value) {
  const nl = descriptor.netLabel;
  const bad = (m) => fail('invalid-label-name', `Nome de rótulo inválido ${JSON.stringify(value)}: ${m}`, {name: value});
  if (typeof value !== 'string' || !value.length) bad('vazio.');
  if (/\s/.test(value)) bad('não pode conter espaços.');
  if (nl?.pattern && !new RegExp(nl.pattern).test(value)) bad('caracteres/tamanho fora do permitido para o domínio.');
  return value;
}
/** Key under which labels with the same name merge: exact text, or lower-cased when the type is case-insensitive. */
export const labelKey = (descriptor, value) => descriptor.netLabel.caseSensitive ? value : value.toLowerCase();

// ---------- type descriptors and domain packages (registry contract) ----------

/** Validate and normalize a port list of a type descriptor (frozen copies). */
function normalizePorts(list, where) {
  if (!Array.isArray(list)) fail('invalid-descriptor', `${where}: ports deve ser array.`);
  const seen = new Set();
  return Object.freeze(list.map((p) => {
    if (!isObj(p) || typeof p.id !== 'string' || !NAME_RE.test(p.id)) fail('invalid-descriptor', `${where}: id de porta inválido.`);
    if (seen.has(p.id)) fail('invalid-descriptor', `${where}: porta duplicada "${p.id}".`);
    seen.add(p.id);
    if (!PORT_KINDS.includes(p.kind)) fail('invalid-descriptor', `${where}.${p.id}: kind deve ser ${PORT_KINDS.join('|')}.`);
    if (typeof p.domain !== 'string' || !(TYPE_RE.test(p.domain) || (p.kind === 'bundle' && isIdentifiedBundle(p.domain)))) fail('invalid-descriptor', `${where}.${p.id}: domain (texto) obrigatório.`);   // a bundle may carry identified conductors ("b.e#ABC")
    if (p.side !== undefined && !['l', 'r', 't', 'b'].includes(p.side)) fail('invalid-descriptor', `${where}.${p.id}: side deve ser l|r|t|b.`);
    if (p.label !== undefined && typeof p.label !== 'string') fail('invalid-descriptor', `${where}.${p.id}: label deve ser texto.`);
    const out = {id: p.id, kind: p.kind, domain: p.domain, offset: checkPoint(p.offset ?? {x: 0, y: 0}, `${where}.${p.id}.offset`)};
    if (p.side !== undefined) out.side = p.side;
    if (p.label !== undefined) out.label = p.label;
    if (p.manual === true) out.manual = true;   // a pin only for wiring by hand (a busbar has one at every grid point): the automatic layout and the text writers use the others
    if (p.hidden === true) out.hidden = true;   // a pin that is never drawn (a busbar has one at every grid point of the bar): it only shows while it is the target of a wire
    if (p.relay === true) out.relay = true;   // port of a net-label component that only relays a net (goto/from): not counted as a signal driver
    return Object.freeze(out);
  }));
}
/** Call a descriptor's ports function; a failure becomes an EditorError ('invalid-param' unless it already is one). */
function callPortsFn(fn, params, where, code = 'invalid-descriptor') {
  try { return fn(params); } catch (e) { if (e instanceof EditorError) throw e; return fail(code, `${where}: ${e.message}`); }
}
/** portsFor(params) of a dynamic descriptor: normalized, frozen and cached per params object (states are immutable, so identity is a sound key). */
function dynamicPortsFor(fn, where) {
  const cache = new WeakMap();
  return (params) => {
    if (isObj(params) && cache.has(params)) return cache.get(params);
    const out = normalizePorts(callPortsFn(fn, params, where, 'invalid-param'), where);
    if (isObj(params)) cache.set(params, out);
    return out;
  };
}
/** Ports of a component of descriptor `d` with parameters `params`: the descriptor's own list, or portsFor(params) when ports depend on parameters. */
export const descriptorPorts = (d, params) => d.dynamicPorts ? d.portsFor(params ?? {}) : d.ports;
/** Ports (without position) of a component: descriptorPorts of its type. */
export const componentPorts = (registry, c) => descriptorPorts(registry.getType(c.type), c.params);

/**
 * Validate and normalize a type descriptor.
 * {prefix, label?, interface?, status?, hiddenByDefault?, across?, ports:[{id,kind,domain,label?,side?,offset?}] | (params) => ports, params?:{name:{type,unit?,default,min?,max?,options?}}}
 */
export function validateTypeDescriptor(type, domainId, d) {
  const where = `tipo ${type}`;
  if (!TYPE_RE.test(type)) fail('invalid-descriptor', `Nome de tipo inválido "${type}".`);
  if (!isObj(d)) fail('invalid-descriptor', `${where}: descritor deve ser objeto.`);
  if (typeof d.prefix !== 'string' || !/^[A-Za-z][A-Za-z0-9]*$/.test(d.prefix)) fail('invalid-descriptor', `${where}: prefix de id obrigatório (letras/dígitos, sem "_").`);
  const portsFn = typeof d.ports === 'function' ? d.ports : null;
  if (!portsFn && !Array.isArray(d.ports)) fail('invalid-descriptor', `${where}: ports deve ser array ou função (params) => array.`);
  const params = {};
  if (d.params !== undefined && !isObj(d.params)) fail('invalid-descriptor', `${where}: params deve ser objeto.`);
  for (const [n, s] of Object.entries(d.params ?? {})) params[n] = Object.freeze(normalizeParamSchema(n, s, where));
  // Parameter-dependent ports (docs/VISUAL-EDITOR.md "Portas dependentes de parâmetros"): `ports` may be a pure function (params) => port list.
  // `ports` of the normalized descriptor is then the list for the DEFAULT parameters (palette, thumbnails, legacy consumers) and `portsFor(params)`
  // gives the ports of a component. Port ids must be stable between counts (a port that exists in both lists keeps its id).
  const ports = normalizePorts(portsFn ? callPortsFn(portsFn, Object.fromEntries(Object.entries(params).map(([n, sc]) => [n, sc.default])), where) : d.ports, where);
  const portsFor = portsFn ? dynamicPortsFor(portsFn, where) : null;
  if (d.label !== undefined && typeof d.label !== 'string') fail('invalid-descriptor', `${where}: label deve ser texto.`);
  if (d.interface !== undefined && typeof d.interface !== 'boolean') fail('invalid-descriptor', `${where}: interface deve ser booleano.`);
  if (d.obsoleteParams !== undefined && (!Array.isArray(d.obsoleteParams) || d.obsoleteParams.some((k) => typeof k !== 'string' || own(params, k)))) fail('invalid-descriptor', `${where}: obsoleteParams deve ser lista de nomes que não são parâmetros atuais.`);
  if (d.status !== undefined && (typeof d.status !== 'string' || !d.status)) fail('invalid-descriptor', `${where}: status deve ser texto não vazio.`);
  if (d.hiddenByDefault !== undefined && typeof d.hiddenByDefault !== 'boolean') fail('invalid-descriptor', `${where}: hiddenByDefault deve ser booleano.`);
  let variants;
  if (d.variants !== undefined) {   // sibling types selectable from one dropdown of the inspector: {param, options:[{value, type}]}
    const v = d.variants;
    if (!isObj(v) || typeof v.param !== 'string' || !Array.isArray(v.options) || v.options.some((o) => !isObj(o) || typeof o.value !== 'string' || typeof o.type !== 'string')) fail('invalid-descriptor', `${where}: variants deve ser {param, options:[{value, type}]}.`);
    const sp = v.split;   // optional: the component can also be replaced by `counts` separate components of another type: {type, counts:[n..], make(params, count) -> [{...params, partnerIndexes?}]}
    if (sp !== undefined && (!isObj(sp) || typeof sp.type !== 'string' || !Array.isArray(sp.counts) || sp.counts.some((n) => !Number.isInteger(n) || n < 2) || typeof sp.make !== 'function')) fail('invalid-descriptor', `${where}: variants.split inválido.`);
    variants = Object.freeze({param: v.param, options: Object.freeze(v.options.map((o) => Object.freeze({value: o.value, type: o.type, ...(o.labelKey ? {labelKey: o.labelKey} : {})}))), ...(v.byId === true ? {byId: true} : {}), ...(typeof v.role === 'function' ? {role: v.role} : {}), ...(sp ? {split: Object.freeze({type: sp.type, counts: Object.freeze([...sp.counts]), make: sp.make})} : {})});
  }
  if (d.tie !== undefined && typeof d.tie !== 'boolean') fail('invalid-descriptor', `${where}: tie deve ser booleano.`);
  if (d.tie && (!ports.length || ports.some((p) => p.kind !== ports[0].kind || p.domain !== ports[0].domain))) fail('invalid-descriptor', `${where}: tie exige pinos do mesmo tipo e domínio.`);
  const pivot = Object.freeze(checkPoint(d.pivot ?? {x: 0, y: 0}, `${where}.pivot`));
  let netLabel;
  if (d.netLabel !== undefined) {
    const nl = d.netLabel;
    if (!isObj(nl) || typeof nl.param !== 'string' || params[nl.param]?.type !== 'string') fail('invalid-descriptor', `${where}: netLabel.param deve nomear um parâmetro de texto.`);
    if (ports.length !== 1) fail('invalid-descriptor', `${where}: tipo com netLabel deve ter exatamente 1 porta.`);
    if (nl.caseSensitive !== undefined && typeof nl.caseSensitive !== 'boolean') fail('invalid-descriptor', `${where}: netLabel.caseSensitive deve ser booleano.`);
    if (nl.pattern !== undefined) { try { new RegExp(nl.pattern); } catch { fail('invalid-descriptor', `${where}: netLabel.pattern inválido.`); } }
    netLabel = Object.freeze({param: nl.param, caseSensitive: nl.caseSensitive !== false, pattern: nl.pattern ?? null});
    try { checkLabelName({netLabel}, params[nl.param].default); } catch { fail('invalid-descriptor', `${where}: default do parâmetro "${nl.param}" não é um nome de rótulo válido.`); }
  }
  return Object.freeze({
    type, domainId, prefix: d.prefix, label: d.label ?? type, interface: d.interface === true,
    ...(d.obsoleteParams?.length ? {obsoleteParams: Object.freeze([...d.obsoleteParams])} : {}),   // params of older files that no longer exist: dropped on load (fillMissingParams)
    status: d.status ?? 'ready', hiddenByDefault: d.hiddenByDefault === true,
    ...(Object.prototype.hasOwnProperty.call(d, 'primaryValueParam') ? {primaryValueParam: d.primaryValueParam} : {}),
    ...(d.drawing === true ? {drawing: true} : {}),
    ...(d.region === true ? {region: true} : {}),   // Região SEP (editor/region-component.js): retângulo sem portas, com membros explícitos
    // across: the component reads the voltage across its pins (a voltmeter) and carries no current between them, so a wire it is dropped on is
    // kept between its pins (joinPortsToWires); other components take the place of the piece of wire between two of their pins
    ...(d.across === true ? {across: true} : {}),
    // tie: all the pins are one and the same node (a busbar): computeNets joins them and the component has no equation of its own
    ...(d.tie === true ? {tie: true} : {}),
    ports, ...(portsFor ? {dynamicPorts: true, portsFor} : {}), params: Object.freeze(params), pivot, ...(netLabel ? {netLabel} : {}), ...(variants ? {variants} : {}), ...(Array.isArray(d.levels) ? {levels: d.levels} : {}), ...(d.annotation === true ? {annotation: true} : {}), ...(d.fixedLabel === true ? {fixedLabel: true} : {}), ...(Array.isArray(d.modeGroups) ? {modeGroups: d.modeGroups} : {}),
    // linked parameters: derive(paramsAfterChange, changedName) -> {set:{name:value}} | {error:message} | {} (pure; applied by setParam)
    // computed read-only text under a field: fieldHint(paramName, rawText, params) -> string | null (pure; drawn by the inspector, redrawn as the field changes)
    ...(typeof d.fieldHint === 'function' ? {fieldHint: d.fieldHint} : {}),
    ...(typeof d.derive === 'function' ? {derive: d.derive} : {}),
    // guardParam(state, component, name, value) -> message | null: a rule over the whole document that a value must obey when it is typed (setParam refuses with the message)
    ...(typeof d.guardParam === 'function' ? {guardParam: d.guardParam} : {}),
    // finalize(paramsBefore, changes) -> {name: value}: hidden parameters that must change together with the edited ones (applied in the same history entry)
    ...(typeof d.finalize === 'function' ? {finalize: d.finalize} : {}),
    ...(typeof d.portCarry === 'function' ? {portCarry: d.portCarry} : {}),
    ...(typeof d.nameHidden === 'function' ? {nameHidden: d.nameHidden} : {}),   // nameHidden(params): the id is never written beside the symbol
    ...(typeof d.fitDisplay === 'function' ? {fitDisplay: d.fitDisplay} : {}),
    ...(typeof d.displayMaxWidth === 'function' ? {displayMaxWidth: d.displayMaxWidth} : {}),
    // cross-field rules: check(params) -> null | {param, key, args?, message} (pure; run by the inspector before Apply, with key translated)
    ...(typeof d.check === 'function' ? {check: d.check} : {}),
    // palette group of the type (e.g. 'math', 'logic'); types without one keep the domain's plain list
    ...(typeof d.category === 'string' && d.category ? {category: d.category} : {}),
    // partner link drawn by the view between two components of this type: {param: name of the parameter holding the partner's id, label: name of the parameter shown on the link}
    ...(isObj(d.link) && typeof d.link.param === 'string' ? {link: Object.freeze({param: d.link.param, label: typeof d.link.label === 'string' ? d.link.label : undefined,
      ...(isObj(d.link.group) && typeof d.link.group.typeFor === 'function' && typeof d.link.group.toVirtual === 'function' && typeof d.link.group.fromVirtual === 'function' ? {group: Object.freeze({typeFor: d.link.group.typeFor, toVirtual: d.link.group.toVirtual, fromVirtual: d.link.group.fromVirtual})} : {})})} : {})
  });
}

/**
 * Validate a DomainPackage: {id, types:{[type]:descriptor}, connectionRules?:(a,b)=>{ok,reason?},
 * serialize?:fn, parse?:fn}. Optional functions are only checked to be functions (not called here).
 */
export function validateDomainPackage(pkg) {
  if (!isObj(pkg)) fail('invalid-package', 'Pacote de domínio deve ser objeto.');
  if (typeof pkg.id !== 'string' || !TYPE_RE.test(pkg.id)) fail('invalid-package', 'Pacote: id obrigatório.');
  if (!isObj(pkg.types) || !Object.keys(pkg.types).length) fail('invalid-package', `Pacote ${pkg.id}: types deve ser objeto não vazio.`);
  for (const k of ['connectionRules', 'serialize', 'parse', 'validateComponentName']) {
    if (pkg[k] !== undefined && typeof pkg[k] !== 'function') fail('invalid-package', `Pacote ${pkg.id}: ${k} deve ser função.`);
  }
  if (pkg.legacy !== undefined && !isObj(pkg.legacy)) fail('invalid-package', `Pacote ${pkg.id}: legacy deve ser objeto.`);
  const types = {};
  for (const [name, d] of Object.entries(pkg.types)) {
    const nd = validateTypeDescriptor(name, pkg.id, d);
    types[name] = nd;
  }
  // aliases: {oldType: {type, params?}}: names of types that no longer exist as such; documents that use them are migrated on load (fromJSON) to
  // `type` with `params` overriding the saved ones. The alias is not a registered type (hidden from palettes and typeNames).
  const aliases = {};
  if (pkg.aliases !== undefined && !isObj(pkg.aliases)) fail('invalid-package', `Pacote ${pkg.id}: aliases deve ser objeto.`);
  for (const [name, a] of Object.entries(pkg.aliases ?? {})) {
    if (!TYPE_RE.test(name) || own(types, name)) fail('invalid-package', `Pacote ${pkg.id}: alias "${name}" inválido ou igual a um tipo.`);
    if (!isObj(a) || !own(types, a.type)) fail('invalid-package', `Pacote ${pkg.id}: alias "${name}" deve apontar para um tipo do pacote.`);
    const params = a.params ?? {};
    if (!isObj(params)) fail('invalid-package', `Pacote ${pkg.id}: alias "${name}": params deve ser objeto.`);
    for (const [k, v] of Object.entries(params)) {
      if (!own(types[a.type].params, k)) fail('invalid-package', `Pacote ${pkg.id}: alias "${name}": parâmetro desconhecido "${k}".`);
      checkParamValue(types[a.type].params[k], k, v, 'invalid-package');
    }
    const portMap = a.portMap ?? {};
    if (!isObj(portMap)) fail('invalid-package', `Pacote ${pkg.id}: alias "${name}": portMap deve ser objeto.`);
    aliases[name] = Object.freeze({type: a.type, params: Object.freeze({...params}), ...(Object.keys(portMap).length ? {portMap: Object.freeze({...portMap})} : {})});
  }
  return {id: pkg.id, types, connectionRules: pkg.connectionRules, serialize: pkg.serialize, parse: pkg.parse,
    validateComponentName: pkg.validateComponentName, legacy: pkg.legacy, aliases, adaptToConnection: pkg.adaptToConnection};
}

/** Registry of domain packages; type names are unique across the registry. */
export function createRegistry(packages = []) {
  const pkgs = new Map(), types = new Map(), aliases = new Map();
  const registry = {
    register(pkg) {
      const v = validateDomainPackage(pkg);
      if (pkgs.has(v.id)) fail('duplicate-package', `Pacote "${v.id}" já registrado.`);
      for (const t of Object.keys(v.types)) if (types.has(t)) fail('duplicate-type', `Tipo "${t}" já registrado por "${types.get(t).domainId}".`);
      for (const a of Object.keys(v.aliases)) if (types.has(a) || aliases.has(a)) fail('duplicate-type', `Alias "${a}" já registrado.`);
      for (const t of Object.keys(v.types)) if (aliases.has(t)) fail('duplicate-type', `Tipo "${t}" já é alias de outro pacote.`);
      pkgs.set(v.id, v);
      for (const [t, d] of Object.entries(v.types)) types.set(t, d);
      for (const [a, x] of Object.entries(v.aliases)) aliases.set(a, x);
      return registry;
    },
    hasType: (t) => types.has(t),
    /** {type, params} an old type name migrates to on load, or null. */
    resolveAlias: (t) => aliases.get(t) ?? null,
    getType(t) {
      const d = types.get(t);
      if (!d) fail('unknown-type', `Tipo desconhecido "${t}".`, {type: t});
      return d;
    },
    getPackage(id) {
      const p = pkgs.get(id);
      if (!p) fail('unknown-domain', `Domínio desconhecido "${id}".`, {domain: id});
      return p;
    },
    hasPackage: (id) => pkgs.has(id),
    packageIds: () => [...pkgs.keys()],
    /** Nomes de tipo; tipos marcados hiddenByDefault (ex.: somente visuais) só com includeHidden. */
    typeNames: ({includeHidden = true} = {}) => [...types].filter(([, d]) => includeHidden || !d.hiddenByDefault).map(([t]) => t)
  };
  for (const p of packages) registry.register(p);
  return registry;
}

// ---------- geometry of ports ----------

/** Offset of a port in document coordinates: mirror (x -> -x), then rotate clockwise (y down), then translate. */
export function transformPoint(offset, rotation, mirror, position) {
  let {x, y} = offset;
  if (mirror) x = -x;
  let rx, ry;
  switch (rotation) {
    case 0: rx = x; ry = y; break;
    case 90: rx = -y; ry = x; break;
    case 180: rx = -x; ry = -y; break;
    case 270: rx = y; ry = -x; break;
    case 45: case 135: case 225: case 315: {   // only used by tiltedPoint (clockwise, y down): the exact rotation by 45° steps
      const k = Math.SQRT1_2; const t = rotation - 45;
      const [ux, uy] = t === 0 ? [x, y] : t === 90 ? [-y, x] : t === 180 ? [-x, -y] : [y, -x];
      rx = (ux - uy) * k; ry = (ux + uy) * k; break;
    }
    default: fail('invalid-rotation', `Rotação ${rotation} inválida (0, 90, 180, 270).`);
  }
  return {x: position.x + rx + 0, y: position.y + ry + 0}; // +0 normalizes -0
}

// ---------- port compatibility ----------

/**
 * Pure two-port rule (docs/VISUAL-EDITOR.md §6). Returns {ok:true} or {ok:false, code, reason}.
 * electrical<->electrical only within the same domain; signal-out<->signal-in (either argument order);
 * everything else is refused. Signal domains may differ (signals cross domain boundaries).
 */
export function checkPortCompatibility(a, b) {
  const no = (code, reason) => ({ok: false, code, reason});
  if (a.kind === 'any' || b.kind === 'any') return {ok: true};
  if (a.kind === 'bundle' || b.kind === 'bundle') {
    if (a.kind !== b.kind) return no('kind-mismatch', `Feixe só liga a feixe (${a.kind} ↔ ${b.kind}); use Separar feixe para acessar cada condutor.`);
    if (a.domain === b.domain) return {ok: true};
    return no('bundle-mismatch', bundleMismatchReason(a.domain, b.domain));
  }
  if (a.kind === 'electrical' && b.kind === 'electrical') {
    return a.domain === b.domain ? {ok: true}
      : no('domain-mismatch', `Portas elétricas de domínios diferentes (${a.domain} ≠ ${b.domain}); use um componente de interface.`);
  }
  if (a.kind === 'electrical' || b.kind === 'electrical') {
    return no('kind-mismatch', `Porta elétrica não conecta a sinal (${a.kind} ↔ ${b.kind}); use um componente de interface (sensor, fonte controlada, modulador).`);
  }
  if (a.kind === b.kind) {
    return no('signal-direction', a.kind === 'signal-out' ? 'Duas saídas de sinal não podem ser ligadas.' : 'Duas entradas de sinal não podem ser ligadas diretamente; ligue-as a uma saída.');
  }
  return {ok: true};
}

/** Message of a refused bundle connection. Identified bundles (b.e#ABC, conductors A/B/C/N) name the expected set and the adapter that would connect them (docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, 5.2). */
function bundleMismatchReason(a, b) {
  if (isIdentifiedBundle(a) || isIdentifiedBundle(b)) {
    const r = checkBundleDomains(a, b);
    if (r.expected) {
      const hint = {neutral: ' Separe ou agrupe o neutro com um Agrupar/Separar.', select: ' Selecione as fases com um Separar e um Agrupar.'}[r.adapter] ?? '';
      return `Condutores diferentes (${r.expected} ≠ ${r.found}): as fases são ligadas pelo nome e os conjuntos devem ser iguais.${hint}`;
    }
    return `Feixe com condutores identificados não liga a feixe anônimo (${a} ≠ ${b}); use Separar para acessar cada condutor.`;
  }
  return `Feixes diferentes (${a} ≠ ${b}): o tipo de porta e o número de condutores devem ser iguais.`;
}

/**
 * A component can be disabled (component field `disabled: true`): it stays in the drawing, with its wires and parameters, and is out of the circuit that
 * is simulated, as if it had been removed. What is not a part of the circuit itself has nothing to disable: drawings, texts, net labels, ground symbols,
 * bars that only join pins, bundles and the ports of a submodel.
 */
const NOT_DISABLED = new Set(['ground', 'mech_ground', 'thermal_ground', 'port']);
export const canDisable = (d, c = null) => !!d && !d.drawing && !d.annotation && !d.region && !d.netLabel && !d.tie && d.status !== 'visual-only' && !NOT_DISABLED.has(d.type) && !(c && (d.type === 'mux' || d.type === 'demux') && c.params?.as === 'bundle');
/**
 * A component can be in one group (component field `group: 'MRAC'`): parts that go in and out of the simulation together (docs/FAST-SIM.md, "Grupos de
 * componentes"). Only what can be disabled can be in one. The group itself has no state: it is on or off as its components are.
 */
export const MAX_GROUP_NAME = 60;
export const isGroupName = (v) => typeof v === 'string' && v.trim() === v && v !== '' && v.length <= MAX_GROUP_NAME && !/[\n\r]/.test(v);
/** Ports of a net that count for its rule: a disabled component drives nothing, so another source can take its place while it is out. */
const disabledIds = (state) => new Set(state.components.filter((c) => c.disabled === true).map((c) => c.id));
const livePorts = (nets, n, off) => (off.size ? n.ports.filter((p) => !off.has(p.componentId)) : n.ports).map((p) => nets._portDescriptors.get(p.componentId).get(p.portId));
/** Net-level rule applied to all ports of a (merged) net. */
export function checkNetPorts(all) {
  const ports = all.filter((p) => p.kind !== 'any');
  const kinds = new Set(ports.map((p) => portClass(p.kind)));
  if (kinds.size > 1) return {ok: false, code: 'kind-mismatch', reason: kinds.has('bundle') ? 'A rede mistura feixes com portas simples.' : 'A rede mistura portas elétricas e de sinal.'};
  if (kinds.has('bundle')) {
    const doms = new Set(ports.map((p) => p.domain));
    const list = [...doms];
    return doms.size > 1 ? {ok: false, code: 'bundle-mismatch', reason: list.some(isIdentifiedBundle) ? `A rede mistura feixes com condutores diferentes (${list.join(', ')}).` : `A rede mistura feixes diferentes (${list.join(', ')}).`} : {ok: true};
  }
  if (kinds.has('electrical')) {
    const doms = new Set(ports.map((p) => p.domain));
    if (doms.size > 1) return {ok: false, code: 'domain-mismatch', reason: `A rede mistura domínios elétricos (${[...doms].join(', ')}).`};
  } else if (ports.filter((p) => p.kind === 'signal-out' && !p.relay).length > 1) {
    return {ok: false, code: 'multiple-drivers', reason: 'Uma rede de sinal admite um único driver (signal-out); fan-out é permitido.'};
  }
  return {ok: true};
}

// ---------- state: ids, validation ----------

export function emptyState(domain = null, meta = {}) {
  return deepFreeze({
    version: FORMAT_VERSION, domain, components: [], junctions: [], wires: [], meta: clone(meta),
    counters: {component: {}, wire: 0, junction: 0}
  });
}

/** Next free id with deterministic counter. Returns {id, n}. */
export function nextId(state, kind, prefix) {
  const taken = kind === 'component' ? new Set([...state.components.map((c) => c.id), ...state.components.map((c) => c.group).filter(Boolean)])
    : kind === 'wire' ? new Set(state.wires.map((w) => w.id)) : new Set(state.junctions.map((j) => j.id));
  let n = kind === 'component' ? (state.counters.component[prefix] ?? 0) : state.counters[kind];
  do n++; while (taken.has(prefix + n));
  return {id: prefix + n, n};
}
export const WIRE_PREFIX = 'W', JUNCTION_PREFIX = 'J';

export function checkComponentId(id) {
  if (typeof id !== 'string' || !ID_RE.test(id)) fail('invalid-id', `Id inválido "${id}" (letra seguida de letras, dígitos ou "_").`, {id});
  if (id.includes('__')) fail('invalid-id', `Id "${id}" usa "__", reservado para nomes internos.`, {id});
  return id;
}

const SIDE_DIR = {l: {x: -1, y: 0}, r: {x: 1, y: 0}, t: {x: 0, y: -1}, b: {x: 0, y: 1}};
/** Local outward direction (unit vector) of a port: from its `side`, else from the pivot towards the pin (dominant axis). */
export function localPortDir(descriptor, port) {
  if (port.side) return SIDE_DIR[port.side];
  const dx = port.offset.x - descriptor.pivot.x, dy = port.offset.y - descriptor.pivot.y;
  if (dx === 0 && dy === 0) return {x: 0, y: 0};
  return Math.abs(dx) >= Math.abs(dy) ? {x: Math.sign(dx), y: 0} : {x: 0, y: Math.sign(dy)};
}
/** Linear part of the placement transform (mirror, then clockwise rotation) applied to a vector. */
export const transformVector = (v, rotation, mirror) => transformPoint(v, rotation, mirror, {x: 0, y: 0});

export function portsOf(registry, component) {
  const d = registry.getType(component.type);
  return descriptorPorts(d, component.params).map((p) => ({...p, componentId: component.id,
    position: component.tilt === true && TILTABLE.has(d.type) ? tiltedPoint(d, component, p.offset) : transformPoint(p.offset, component.rotation, component.mirror, component.position),
    dir: transformVector(localPortDir(d, p), component.rotation, component.mirror)}));
}

/** Local pivot (centre of rotation/flip) of a type descriptor. */
export const pivotOf = (descriptor) => descriptor.pivot ?? {x: 0, y: 0};
/**
 * Centre of the bounding box of a descriptor's ports rounded to multiples of `grid` (helper for packages that do not
 * declare an explicit `pivot`). Rounding is half-up, so the result is deterministic.
 */
export function centerOfPorts(ports, grid = 1) {
  const xs = ports.map((p) => p.offset.x), ys = ports.map((p) => p.offset.y);
  const r = (a) => Math.floor(((Math.min(...a) + Math.max(...a)) / 2) / grid + 0.5) * grid;
  return {x: r(xs) + 0, y: r(ys) + 0};
}
/** Position (origin) that puts the descriptor's pivot at the world point `center` for the given rotation/mirror. */
export function positionForPivot(descriptor, center, rotation = 0, mirror = false) {
  const v = transformPoint(pivotOf(descriptor), rotation, mirror, {x: 0, y: 0});
  return {x: center.x - v.x + 0, y: center.y - v.y + 0};
}
/**
 * Placement after an operation about the pivot: the world position of the pivot stays fixed. `op` is
 * {rotate: degrees (multiple of 90, clockwise)} | 'mirror' (flip left-right on screen) | 'flipV' (flip top-bottom on screen).
 * Flips act in the SCREEN frame. Transform = rotation after mirror, so with M = x-reflection: M.R(t) = R(-t).M gives
 * mirror -> rotation' = -rotation, mirror' = !mirror; flipV = R(180).M -> rotation' = 180 - rotation, mirror' = !mirror
 * (no extra format field). Returns {position, rotation, mirror}.
 */
export function placementAfter(descriptor, placement, op) {
  const {position, rotation, mirror} = placement, tilted = placement.tilt === true;
  let r, m = mirror, tilt = tilted;
  // `tilt` (45° more, clockwise, applied after the placement about the pivot) only exists on TILTABLE types. Mirror and flipV act on the total angle
  // rotation + 45: mirror -> -(rotation + 45) = (270 - rotation) + 45; flipV -> 180 - (rotation + 45) = (90 - rotation) + 45.
  if (op === 'mirror') { r = ((tilted ? 270 : 360) - rotation) % 360; m = !mirror; }
  else if (op === 'flipV') { r = (((tilted ? 90 : 180) - rotation) % 360 + 360) % 360; m = !mirror; }
  else if (op === 'rotate45') {
    if (!TILTABLE.has(descriptor.type)) return fail('invalid-rotation', `Girar 45° só vale para ${[...TILTABLE].join(', ')} (${descriptor.type}).`);
    r = tilted ? (rotation + 90) % 360 : rotation; tilt = !tilted;
  }
  else if (op && Number.isSafeInteger(op.rotate) && op.rotate % 90 === 0) r = (((rotation + op.rotate) % 360) + 360) % 360;
  else return fail('invalid-rotation', 'Operação inválida (rotate múltiplo de 90, "rotate45", "mirror" ou "flipV").');
  const c = pivotOf(descriptor);
  const a = transformPoint(c, rotation, mirror, position), b = transformPoint(c, r, m, {x: 0, y: 0});
  const out = {position: {x: a.x - b.x + 0, y: a.y - b.y + 0}, rotation: r, mirror: m};
  if (tilt) out.tilt = true; else if (tilted) out.tilt = false;
  return out;
}

/** Normalize and validate a wire endpoint against a state. */
export function normalizeEndpoint(state, registry, e) {
  if (!isObj(e)) fail('invalid-endpoint', 'Endpoint deve ser objeto.', e);
  if ('componentId' in e || 'portId' in e) {
    const c = state.components.find((x) => x.id === e.componentId);
    if (!c) fail('unknown-component', `Componente "${e.componentId}" inexistente.`, e);
    if (!componentPorts(registry, c).some((p) => p.id === e.portId)) fail('unknown-port', `Porta "${e.portId}" inexistente em ${c.id} (${c.type}).`, e);
    return {componentId: e.componentId, portId: e.portId};
  }
  if ('junctionId' in e) {
    if (!state.junctions.some((j) => j.id === e.junctionId)) fail('unknown-junction', `Junção "${e.junctionId}" inexistente.`, e);
    return {junctionId: e.junctionId};
  }
  if ('point' in e) return {point: checkPoint(e.point, 'endpoint.point')};
  return fail('invalid-endpoint', 'Endpoint deve ser {componentId,portId}, {junctionId} ou {point:{x,y}}.', e);
}
/** Absolute position of a normalized endpoint (port, junction or free point), or null if it cannot be resolved. */
export function endpointPosition(state, registry, e) {
  if (e.componentId !== undefined) {
    const c = state.components.find((x) => x.id === e.componentId);
    let p = null;
    try { p = c && registry.hasType(c.type) ? componentPorts(registry, c).find((q) => q.id === e.portId) : null; } catch { p = null; }
    if (!p) return null;
    const d = c.tilt === true ? registry.getType(c.type) : null;
    return d && TILTABLE.has(d.type) ? tiltedPoint(d, c, p.offset) : transformPoint(p.offset, c.rotation, c.mirror, c.position);
  }
  if (e.junctionId !== undefined) { const j = state.junctions.find((x) => x.id === e.junctionId); return j ? {x: j.position.x, y: j.position.y} : null; }
  return e.point ? {x: e.point.x, y: e.point.y} : null;
}
/** Full polyline of a wire [from, ...vertices, to] in document coordinates (null when an end cannot be resolved). */
export function wirePoints(state, registry, w) {
  const a = endpointPosition(state, registry, w.from), b = endpointPosition(state, registry, w.to);
  return a && b ? [a, ...w.vertices.map((v) => ({x: v.x, y: v.y})), b] : null;
}
export const endpointKey = (e) => epKey(e);
const epKey = (e) => e.componentId !== undefined ? `p:${e.componentId}.${e.portId}` : e.junctionId !== undefined ? `j:${e.junctionId}` : null;


const posKey = (pt) => `${pt.x},${pt.y}`;
/**
 * Coincidence rule (domain-agnostic): ports of DIFFERENT components that sit at exactly the same point are connected
 * without a wire when both are electrical, in the same domain and the domain's connectionRules accept the pair; a wire end
 * ({point} or {junctionId}) that lands exactly on a port is connected to it. `comps` = [{c, ports}] (ports with position).
 * Returns {pairs:[[portKey,portKey]], links:[[wireKey,portKey]], groups: Map(posKey -> [{key, c, p}])}.
 */
function coincidences(state, registry, comps) {
  const groups = new Map();
  for (const {c, ports} of comps) for (const p of ports) { const k = posKey(p.position); if (!groups.has(k)) groups.set(k, []); groups.get(k).push({key: `p:${c.id}.${p.id}`, c, p}); }
  const ok = (a, b) => {
    if (a.c.id === b.c.id) return false;
    // signal pins (FastSim): an output touching an input is connected, as with a wire (same pair rule; two inputs or two outputs are not)
    const sig = (q) => q.kind === 'signal-in' || q.kind === 'signal-out';
    if (sig(a.p) && sig(b.p)) return checkPortCompatibility(a.p, b.p).ok;
    if (a.p.kind !== 'electrical' || b.p.kind !== 'electrical' || a.p.domain !== b.p.domain) return false;
    if (registry.hasPackage?.(a.p.domain)) { const rule = registry.getPackage(a.p.domain).connectionRules; if (rule) { const r = rule(a.p, b.p); if (!r || r.ok !== true) return false; } }
    return true;
  };
  const pairs = [], links = [];
  for (const g of groups.values()) for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) if (ok(g[i], g[j])) pairs.push([g[i].key, g[j].key]);
  for (const w of state.wires) for (const e of [w.from, w.to]) {
    if (e.componentId !== undefined) continue;
    const pos = endpointPosition(state, registry, e), g = pos && groups.get(posKey(pos));
    if (g) links.push([`w:${w.id}`, g[0].key]);
  }
  return {pairs, links, groups};
}

/**
 * Pairs of ports of different components that are connected only because their pins coincide (no wire between them):
 * [{a:{componentId,portId}, b:{componentId,portId}}]. Used to keep such a connection when the components are moved apart.
 */
export function coincidentPortPairs(state, registry) {
  const comps = state.components.map((c) => ({c, ports: portsOf(registry, c)}));
  const split = (k) => { const i = k.indexOf('.'); return {componentId: k.slice(2, i), portId: k.slice(i + 1)}; };
  return coincidences(state, registry, comps).pairs.map(([a, b]) => ({a: split(a), b: split(b)}));
}

/**
 * Derive nets: union-find over ports, junctions and wires (free-point ends join only their wire).
 * Reuses schematic/connectivity.js `indexNets` to group port refs per net.
 * Returns [{id:'N1', ports:[{componentId,portId}], wires:[id], junctions:[id], kind, domain}];
 * single unconnected ports (no wire) are omitted. Order is deterministic (component/port order, then wires).
 */
export function computeNets(state, registry) {
  const parent = new Map();
  const find = (k) => { let r = k; while (parent.get(r) !== r) r = parent.get(r); while (parent.get(k) !== r) { const n = parent.get(k); parent.set(k, r); k = n; } return r; };
  const add = (k) => { if (!parent.has(k)) parent.set(k, k); };
  const union = (a, b) => { add(a); add(b); const ra = find(a), rb = find(b); if (ra !== rb) parent.set(rb, ra); };
  const comps = state.components.map((c) => ({c, ports: portsOf(registry, c)}));
  for (const {c, ports} of comps) for (const p of ports) add(`p:${c.id}.${p.id}`);
  for (const j of state.junctions) add(`j:${j.id}`);
  for (const w of state.wires) {
    add(`w:${w.id}`);
    for (const e of [w.from, w.to]) { const k = epKey(e); if (k) union(`w:${w.id}`, k); }
  }
  // net labels: same-named label components (same domain) share one net, even across disconnected islands
  for (const {c} of comps) {
    const d = registry.getType(c.type);
    if (!d.netLabel) continue;
    const name = c.params[d.netLabel.param];
    if (typeof name !== 'string' || !name) continue;
    const lk = `L:${d.domainId}:${labelKey(d, name)}`;
    union(lk, `p:${c.id}.${d.ports[0].id}`);
  }
  // tie components (descriptor.tie, a busbar): every pin is the same node, so its wires are one net
  for (const {c, ports} of comps) if (registry.getType(c.type).tie) for (const p of ports.slice(1)) union(`p:${c.id}.${ports[0].id}`, `p:${c.id}.${p.id}`);
  // coincidence (see coincidences()): applied last and only when it cannot mix electrical and signal ports in one net
  const co = coincidences(state, registry, comps), touched = new Set();
  {
    const kindOf = new Map();
    for (const {c, ports} of comps) for (const p of ports) { if (p.kind !== 'any') kindOf.set(`p:${c.id}.${p.id}`, p.kind === 'electrical' ? 'e' : p.kind === 'bundle' ? 'b' : 's'); }
    const kinds = new Map();
    const kindsOf = (k) => { const r = find(k); if (!kinds.has(r)) { const set = new Set(); for (const [pk, kd] of kindOf) if (find(pk) === r) set.add(kd); kinds.set(r, set); } return kinds.get(r); };
    const drivers = new Set();   // signal outputs that drive their net (a relay output does not count): two of them must not end up in one net
    for (const {c, ports} of comps) for (const p of ports) if (p.kind === 'signal-out' && !p.relay) drivers.add(`p:${c.id}.${p.id}`);
    const driversIn = (...roots) => { let n = 0; for (const d of drivers) if (roots.includes(find(d))) n++; return n; };
    const tryUnion = (a, b, single = false) => {
      if (find(a) === find(b)) return true;
      const merged = new Set([...kindsOf(a), ...kindsOf(b)]);
      if (merged.size > 1) return false;
      if (single && merged.has('s') && driversIn(find(a), find(b)) > 1) return false;   // touching pins only (a wire end on a pin keeps its former behaviour)
      union(a, b); kinds.clear(); return true;
    };
    for (const [a, b] of co.pairs) if (tryUnion(a, b, true)) { touched.add(a); touched.add(b); }
    for (const [w, pk] of co.links) if (tryUnion(w, pk)) touched.add(pk);
  }
  const coRoots = new Set([...touched].map(find));
  const portIndex = indexNets(comps.map(({c, ports}) => ({id: c.id, ports: ports.map((p) => ({id: p.id, net: find(`p:${c.id}.${p.id}`)}))})));
  const byRoot = new Map();
  const get = (root) => { if (!byRoot.has(root)) byRoot.set(root, {ports: [], wires: [], junctions: []}); return byRoot.get(root); };
  // a pin only for wiring by hand (`manual`, a busbar's grid) is listed in its net only when a wire ends on it: the others are not part of any net of the drawing
  const wiredPins = new Set(state.wires.flatMap((w) => [w.from, w.to].map((e) => epKey(e))));
  const manualPin = (c, p) => !!p.manual && !wiredPins.has(`p:${c.id}.${p.id}`);
  const hiddenPins = new Set(comps.flatMap(({c, ports}) => ports.filter((p) => manualPin(c, p)).map((p) => `${c.id}.${p.id}`)));
  for (const [root, refs] of portIndex) get(root).ports.push(...(hiddenPins.size ? refs.filter((r) => !hiddenPins.has(`${r.componentId}.${r.portId}`)) : refs));
  for (const w of state.wires) get(find(`w:${w.id}`)).wires.push(w.id);
  for (const j of state.junctions) get(find(`j:${j.id}`)).junctions.push(j.id);
  const desc = new Map(comps.map(({c, ports}) => [c.id, new Map(ports.map((p) => [p.id, p]))]));
  const nets = [];
  const labelComps = new Map(state.components.filter((c) => registry.getType(c.type).netLabel).map((c) => [c.id, c.params[registry.getType(c.type).netLabel.param]]));
  const rootOf = new Map([...byRoot].map(([r, n]) => [n, r]));
  for (const n of byRoot.values()) {
    if (!n.wires.length && !coRoots.has(rootOf.get(n))) continue;
    const pd = n.ports.map((r) => desc.get(r.componentId).get(r.portId)).filter((p) => p.kind !== 'any');
    const kinds = new Set(pd.map((p) => portClass(p.kind)));
    const labels = n.ports.filter((r) => labelComps.has(r.componentId)).map((r) => ({componentId: r.componentId, name: labelComps.get(r.componentId)}));
    nets.push({id: `N${nets.length + 1}`, ports: n.ports, wires: n.wires, junctions: n.junctions, labels,
      kind: kinds.size === 0 ? null : kinds.size > 1 ? 'mixed' : [...kinds][0],
      domain: kinds.size === 1 && (kinds.has('electrical') || kinds.has('bundle')) ? pd[0].domain : null});
  }
  nets._portDescriptors = desc;
  return nets;
}

/** Full structural + semantic validation of a state. Throws EditorError; returns the state. */
export function validateState(state, registry) {
  if (!isObj(state)) fail('invalid-document', 'Documento deve ser objeto.');
  if (state.version !== FORMAT_VERSION) fail('unsupported-version', `Versão ${state.version} não suportada (esperado ${FORMAT_VERSION}).`);
  if (state.domain !== null && (typeof state.domain !== 'string' || !TYPE_RE.test(state.domain))) fail('invalid-document', 'domain deve ser texto ou null.');
  for (const k of ['components', 'junctions', 'wires']) if (!Array.isArray(state[k])) fail('invalid-document', `${k} deve ser array.`);
  if (!isObj(state.meta)) fail('invalid-document', 'meta deve ser objeto.');
  const ct = state.counters;
  if (!isObj(ct) || !isObj(ct.component) || !isInt(ct.wire) || ct.wire < 0 || !isInt(ct.junction) || ct.junction < 0) fail('invalid-document', 'counters inválido.');
  for (const [k, v] of Object.entries(ct.component)) if (!/^[A-Za-z][A-Za-z0-9]*$/.test(k) || !isInt(v) || v < 0) fail('invalid-document', `counters.component.${k} inválido.`);
  const ids = new Set();
  for (const c of state.components) {
    if (!isObj(c)) fail('invalid-component', 'Componente deve ser objeto.');
    checkComponentId(c.id);
    if (ids.has(c.id)) fail('duplicate-id', `Id de componente duplicado "${c.id}".`, {id: c.id});
    ids.add(c.id);
    const d = registry.getType(c.type);
    if (c.domainId !== d.domainId) fail('invalid-component', `${c.id}: domainId "${c.domainId}" ≠ domínio do tipo "${d.domainId}".`);
    if (state.domain !== null && d.domainId !== state.domain && !d.interface) fail('domain-mismatch', `${c.id}: tipo do domínio "${d.domainId}" em documento "${state.domain}".`);
    checkPoint(c.position, `${c.id}.position`);
    if (!ROTATIONS.includes(c.rotation)) fail('invalid-rotation', `${c.id}: rotação inválida.`);
    if (typeof c.mirror !== 'boolean') fail('invalid-component', `${c.id}: mirror deve ser booleano.`);
    if (own(c, 'tilt') && (typeof c.tilt !== 'boolean' || (c.tilt && !TILTABLE.has(d.type)))) fail('invalid-component', `${c.id}: tilt (45°) só vale para ${[...TILTABLE].join(', ')}.`);
    if (own(c, 'disabled') && (typeof c.disabled !== 'boolean' || (c.disabled && !canDisable(d, c)))) fail('invalid-component', `${c.id}: disabled só vale para componentes do circuito.`);
    if (own(c, 'group') && (!isGroupName(c.group) || !canDisable(d, c))) fail('invalid-component', `${c.id}: grupo inválido.`);
    if (!isObj(c.params)) fail('invalid-param', `${c.id}: params deve ser objeto.`);
    if (own(c, 'display')) checkDisplay(c.display, c.id);
    const full = resolveParams(d, c.params);
    for (const k of Object.keys(full)) if (!own(c.params, k)) fail('invalid-param', `${c.id}: parâmetro "${k}" ausente.`);
    if (d.dynamicPorts) try { d.portsFor(c.params); } catch (e) { fail('invalid-param', `${c.id}: ${e.message}`, {id: c.id}); }
  }
  const jids = new Set();
  for (const j of state.junctions) {
    if (!isObj(j) || typeof j.id !== 'string' || jids.has(j.id)) fail('invalid-junction', 'Junção inválida ou id duplicado.', j);
    jids.add(j.id);
    checkPoint(j.position, `${j.id}.position`);
  }
  const wids = new Set();
  const pairs = new Set();
  for (const w of state.wires) {
    if (!isObj(w) || typeof w.id !== 'string' || wids.has(w.id)) fail('invalid-wire', 'Fio inválido ou id duplicado.', w);
    wids.add(w.id);
    const from = normalizeEndpoint(state, registry, w.from), to = normalizeEndpoint(state, registry, w.to);
    if (!Array.isArray(w.vertices)) fail('invalid-wire', `${w.id}: vertices deve ser array.`);
    w.vertices.forEach((v, i) => checkPoint(v, `${w.id}.vertices[${i}]`));
    const ka = epKey(from), kb = epKey(to);
    if (ka && ka === kb) fail('invalid-wire', `${w.id}: extremidades idênticas.`);
    if (!isOrthogonalPath([endpointPosition(state, registry, from), ...w.vertices, endpointPosition(state, registry, to)])) {
      fail('wire-not-orthogonal', `${w.id}: o traçado do fio deve ser ortogonal (segmentos horizontais/verticais).`, {id: w.id});
    }
    if (ka && kb) {
      const pk = [ka, kb].sort().join('|');
      if (pairs.has(pk)) fail('duplicate-wire', `${w.id}: fio duplicado entre ${ka} e ${kb}.`);
      pairs.add(pk);
    }
  }
  const nets = computeNets(state, registry), off = disabledIds(state);
  for (const n of nets) {
    const r = checkNetPorts(livePorts(nets, n, off));
    if (!r.ok) fail(r.code, `Rede ${n.id}${n.labels.length ? ` (rótulo ${[...new Set(n.labels.map((l) => `"${l.name}"`))].join(', ')})` : ''}: ${r.reason}`, {net: n.id});
  }
  return state;
}

/**
 * Domain hook `package.adaptToConnection({component, portId, otherPort, state}) -> params patch | null`: lets a component whose ports depend on what it is wired to
 * (FastSim join/split) take the kind of the port it is being connected to, before the connection rule runs. Returns `state`, with the patches applied (no wires move:
 * the hook only adapts components that have no wires yet).
 */
export function adaptConnection(state, registry, a, b) {
  if (a?.componentId === undefined || b?.componentId === undefined) return state;
  let s = state;
  for (const [mine, other] of [[a, b], [b, a]]) {
    const c = s.components.find((x) => x.id === mine.componentId), o = s.components.find((x) => x.id === other.componentId);
    if (!c || !o) continue;
    const hook = registry.getPackage(registry.getType(c.type).domainId).adaptToConnection;
    if (typeof hook !== 'function') continue;
    const otherPort = componentPorts(registry, o).find((q) => q.id === other.portId);
    if (!otherPort) continue;
    const patch = hook({component: c, portId: mine.portId, otherPort, state: s});
    if (patch && Object.keys(patch).length) s = {...s, components: s.components.map((x) => (x.id === c.id ? {...x, params: {...x.params, ...patch}} : x))};
  }
  return s;
}

/**
 * Check whether `a` and `b` (endpoints) may be wired, in `state`. Returns {ok:true} or {ok:false, code, reason}.
 * Applies core rules, the net-level rule on the merged net, and the optional package `connectionRules`.
 */
export function checkConnection(state0, registry, a, b) {
  try {
    const from0 = normalizeEndpoint(state0, registry, a), to0 = normalizeEndpoint(state0, registry, b);
    const state = adaptConnection(state0, registry, from0, to0), from = normalizeEndpoint(state, registry, a), to = normalizeEndpoint(state, registry, b);
    const ka = epKey(from), kb = epKey(to);
    if (ka && ka === kb) return {ok: false, code: 'same-endpoint', reason: 'As duas extremidades são o mesmo ponto de conexão.'};
    if (ka && kb) {
      const pk = [ka, kb].sort().join('|');
      for (const w of state.wires) {
        const x = epKey(w.from), y = epKey(w.to);
        if (x && y && [x, y].sort().join('|') === pk) return {ok: false, code: 'duplicate-wire', reason: 'Já existe fio entre estes dois pontos.'};
      }
    }
    const pd = (e) => { const c = state.components.find((x) => x.id === e.componentId); return {c, p: componentPorts(registry, c).find((q) => q.id === e.portId)}; };
    if (from.componentId !== undefined && to.componentId !== undefined) {
      const A = pd(from), B = pd(to);
      const r = checkPortCompatibility(A.p, B.p);
      if (!r.ok) return r;
      for (const dom of new Set([A.c, B.c].map((c) => registry.getType(c.type).domainId))) {
        const rule = registry.getPackage(dom).connectionRules;
        if (rule) { const rr = rule(A.p, B.p); if (!rr || rr.ok !== true) return {ok: false, code: 'domain-rule', reason: rr?.reason ?? `Recusado pelas regras do domínio ${dom}.`}; }
      }
    }
    const cand = {...state, wires: [...state.wires, {id: '__candidate', from, to, vertices: []}]};
    const nets = computeNets(cand, registry);
    const n = nets.find((x) => x.wires.includes('__candidate'));
    const r = checkNetPorts(livePorts(nets, n, disabledIds(state)));
    return r.ok ? {ok: true} : r;
  } catch (e) {
    if (e instanceof EditorError) return {ok: false, code: e.code, reason: e.message};
    throw e;
  }
}

// ---------- document object ----------

/**
 * createDocument({domain?, registry, meta?}) -> document handle holding one immutable (deep-frozen) state.
 * Only commands.js (via replaceState) should change the state; views read `state`, `nets()`, `portsOf()`.
 */
export function createDocument({domain = null, registry, meta = {}, state} = {}) {
  if (!registry || typeof registry.getType !== 'function') fail('invalid-registry', 'createDocument exige um registry (createRegistry).');
  if (domain !== null && !registry.hasPackage(domain)) fail('unknown-domain', `Domínio desconhecido "${domain}".`);
  let current = state ? deepFreeze(validateState(state, registry)) : emptyState(domain, meta);
  const netCache = new WeakMap(), coCache = new WeakMap();
  const coincidenceOf = (st) => {
    let r = coCache.get(st);
    if (!r) { r = coincidences(st, registry, st.components.map((c) => ({c, ports: portsOf(registry, c)}))); coCache.set(st, r); }
    return r;
  };
  /** "comp.port" keys connected only by coincidence (another port / a wire end on the same point). */
  const coincidentPorts = () => {
    const co = coincidenceOf(current), set = new Set();
    for (const [a, b] of co.pairs) { set.add(a.slice(2)); set.add(b.slice(2)); }
    for (const [, k] of co.links) set.add(k.slice(2));
    return set;
  };
  const doc = {
    registry,
    get domain() { return current.domain; },
    get state() { return current; },
    /** Replace the state (used by commands). Validates unless `{validate:false}`. */
    replaceState(next, {validate = true} = {}) {
      if (validate) validateState(next, registry);
      current = deepFreeze(next);
      return current;
    },
    getComponent: (id) => current.components.find((c) => c.id === id) ?? null,
    /** Ports of a component with absolute positions (derived from the type descriptor). */
    ports(componentId) {
      const c = doc.getComponent(componentId);
      if (!c) fail('unknown-component', `Componente "${componentId}" inexistente.`);
      return portsOf(registry, c);
    },
    nets() {
      let n = netCache.get(current);
      if (!n) { n = computeNets(current, registry); netCache.set(current, n); }
      return n;
    },
    netOf(componentId, portId) {
      return doc.nets().find((n) => n.ports.some((p) => p.componentId === componentId && p.portId === portId)) ?? null;
    },
    checkConnection: (a, b) => checkConnection(current, registry, a, b),
    /** Full polyline [from, ...vertices, to] of a wire (document coordinates). */
    wirePoints(wireId) {
      const w = current.wires.find((x) => x.id === wireId);
      if (!w) fail('unknown-wire', `Fio "${wireId}" inexistente.`, {id: wireId});
      return wirePoints(current, registry, w);
    },
    /** True when at least one wire end is attached to the port (views hide connected pins). */
    isPortConnected: (componentId, portId) => current.wires.some((w) => [w.from, w.to].some((e) => e.componentId === componentId && e.portId === portId)) || coincidentPorts().has(componentId + '.' + portId),
    /** Set of "componentId.portId" keys that have at least one wire attached. */
    connectedPorts() {
      const set = new Set();
      for (const w of current.wires) for (const e of [w.from, w.to]) if (e.componentId !== undefined) set.add(e.componentId + '.' + e.portId);
      for (const k of coincidentPorts()) set.add(k);
      return set;
    },
    /** Number of wire ends attached to a junction. */
    junctionDegree: (junctionId) => current.wires.reduce((n, w) => n + (w.from.junctionId === junctionId) + (w.to.junctionId === junctionId), 0),
    /**
     * Visible connection dots: junctions with >= 3 wire ends (T / cross junction) and ports with >= 2 wire ends.
     * Returns [{kind:'junction'|'port', id, x, y, degree}] (id = junction id or "comp.port"). Wires that merely cross
     * are never connected (no dot).
     */
    connectionDots() {
      const out = [], groups = coincidenceOf(current).groups;
      for (const j of current.junctions) {
        const degree = doc.junctionDegree(j.id);
        if (degree >= 3) out.push({kind: 'junction', id: j.id, x: j.position.x, y: j.position.y, degree});
      }
      // One dot per point where >= 3 connections meet: ports there (coincident ones count) + wire ends attached to / landing on them.
      const deg = new Map(), at = (k) => k.slice(2);
      // A wire whose two ends sit on the same point (e.g. the pins it joined were brought together) is redundant: it is no extra connection, so it
      // must not turn "two pins touching" into a junction dot (a dot marks three or more connections at one point).
      const looped = (w) => { const a = endpointPosition(current, registry, w.from), b = endpointPosition(current, registry, w.to); return a && b && a.x === b.x && a.y === b.y; };
      const live = current.wires.filter((w) => !looped(w));
      for (const w of live) for (const e of [w.from, w.to]) if (e.componentId !== undefined) { const k = e.componentId + '.' + e.portId; deg.set(k, (deg.get(k) ?? 0) + 1); }
      for (const w of live) for (const e of [w.from, w.to]) {
        if (e.componentId !== undefined) continue;
        const pos = endpointPosition(current, registry, e), g = pos && groups.get(posKey(pos));
        if (g) deg.set(at(g[0].key), (deg.get(at(g[0].key)) ?? 0) + 1);
      }
      const done = new Set();
      for (const g of groups.values()) {
        const keys = g.map((m) => at(m.key)), first = keys.find((k) => deg.has(k)) ?? keys[0];
        const wireEnds = keys.reduce((n, k) => n + (deg.get(k) ?? 0), 0), degree = wireEnds + (g.length - 1);
        if (degree < 2 || done.has(first)) continue;
        done.add(first);
        const p = doc.ports(g[0].c.id).find((q) => q.id === g[0].p.id);
        out.push({kind: 'port', id: first, x: p.position.x, y: p.position.y, degree});
      }
      return out;
    },
    toJSON() { return {format: FORMAT, ...clone(current)}; }
  };
  return doc;
}

/** Registry view whose port offsets are the legacy ones of `key` (formats <= key) where a package declares them. */
function legacyRegistry(registry, key) {
  const view = (d) => {
    const lg = registry.hasPackage(d.domainId) ? registry.getPackage(d.domainId).legacy?.[key]?.[d.type] : undefined;
    if (!lg) return d;
    return {...d, ports: d.ports.map((p) => lg.ports?.[p.id] ? {...p, offset: lg.ports[p.id]} : p)};
  };
  return {hasType: (t) => registry.hasType(t), getType: (t) => view(registry.getType(t)), hasPackage: (i) => registry.hasPackage(i), getPackage: (i) => registry.getPackage(i)};
}
const wireStillAnchored = (pts) => pts.every((p) => p && Number.isSafeInteger(p.x) && Number.isSafeInteger(p.y));

// Before v6 the default state-space box was 80 x 40. Resolve old endpoints
// with that geometry even when the saved component uses the dss alias.
function isFastSimStateSpace(c, domain, registry) {
  return (c.type === 'ss' || c.type === 'dss') && (domain === 'fastsim' ||
    (domain == null && registry.hasType(c.type) && registry.getType(c.type).domainId === 'fastsim'));
}
function preV6Geometry(components, domain, registry) {
  return components.map((c) => isFastSimStateSpace(c, domain, registry)
    ? {...c, type: 'ss', params: {cols: 4, rows: 2, ...(c.params ?? {})}} : c);
}

/**
 * Geometry step `key` -> key + 1. For every component whose type has a `package.legacy[key][type]` entry
 * ({shift:{x,y}, ports:{id:{x,y}}}), the local origin moves by `shift` (position -= transform(shift)), so the BODY stays
 * where it was and only the pins move outward; wires follow with followEnds (rubber-band, one elbow per end).
 * Connectivity (wire endpoints are ids) and the netlist are unchanged.
 */
function geometryStep(data, registry, key) {
  const old = legacyRegistry(registry, key);
  const probe = {components: preV6Geometry(data.components, data.domain, registry), junctions: Array.isArray(data.junctions) ? data.junctions : []};
  let components = data.components;
  try {
    components = data.components.map((c) => {
      const lg = registry.hasType(c.type) && registry.hasPackage(registry.getType(c.type).domainId)
        ? registry.getPackage(registry.getType(c.type).domainId).legacy?.[key]?.[c.type] : undefined;
      if (!lg?.shift || !isObj(c.position) || ![0, 90, 180, 270].includes(c.rotation)) return c;
      const v = transformPoint(lg.shift, c.rotation, c.mirror === true, {x: 0, y: 0});
      return {...c, position: {x: c.position.x - v.x + 0, y: c.position.y - v.y + 0}};
    });
  } catch { components = data.components; }
  const next = {components: preV6Geometry(components, data.domain, registry), junctions: probe.junctions};
  const wires = data.wires.map((w) => {
    try {
      const oldPts = [endpointPosition(probe, old, w.from), ...w.vertices, endpointPosition(probe, old, w.to)];
      const a = endpointPosition(next, registry, w.from), b = endpointPosition(next, registry, w.to);
      if (!wireStillAnchored([...oldPts, a, b])) return w;
      const pts = orthogonalizePath(followEnds(oldPts, a, b));
      return {...w, vertices: pts.slice(1, -1)};
    } catch { return w; }
  });
  return {...data, version: key + 1, components, wires};
}

/**
 * v1 -> v2: v1 stored wire vertices as a routing hint and the view re-routed non-orthogonal paths when drawing.
 * v2 stores the authoritative orthogonal polyline, so each non-orthogonal wire gets one elbow per diagonal pair
 * (orthogonalizePath, horizontal first) and collinear/zero-length points are removed. Unresolvable wires are left
 * untouched so validation reports the original error.
 * v2 -> v3, v3 -> v4 and v4 -> v5: geometryStep (longer leads; net label lead; FastSim transformer pins).
 */
function expandStateSpaceBoxes(data, registry) {
  const before = {components: preV6Geometry(data.components, data.domain, registry), junctions: data.junctions ?? []};
  const components = data.components.map((c) => {
    if (!isFastSimStateSpace(c, data.domain, registry)) return c;
    const params = c.params ?? {};
    return {...c, params: {...params, cols: Math.max(8, Number(params.cols) || 4), rows: Math.max(3, Number(params.rows) || 2)}};
  });
  const after = {components: preV6Geometry(components, data.domain, registry), junctions: before.junctions};
  // Coincident pins and free ends have no explicit port reference to move.
  // Refuse a migration that would separate them, so the original file remains
  // available for repair instead of silently changing its netlist.
  if (data.components.some(c => isFastSimStateSpace(c, data.domain, registry))) {
    const knownPorts = cs => cs.flatMap(c => {
      try { return registry.hasType(c.type) ? portsOf(registry, c) : []; } catch { return []; }
    });
    const oldPorts = knownPorts(before.components);
    const newPorts = new Map(knownPorts(after.components).map(p => [`${p.componentId}.${p.id}`, p.position]));
    const at = new Map();
    for (const p of oldPorts) {
      const key = posKey(p.position);
      if (!at.has(key)) at.set(key, []);
      at.get(key).push(p);
    }
    const same = (a, b) => a && b && a.x === b.x && a.y === b.y;
    const freeEnds = new Map();
    for (const w of data.wires) for (const e of [w.from, w.to]) {
      if (e.componentId !== undefined) continue;
      const p = endpointPosition(before, registry, e);
      if (p) freeEnds.set(posKey(p), w.id);
    }
    for (const [key, group] of at) {
      for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) {
        const a = group[i], b = group[j];
        if (a.componentId === b.componentId || !checkPortCompatibility(a, b).ok) continue;
        if (!same(newPorts.get(`${a.componentId}.${a.id}`), newPorts.get(`${b.componentId}.${b.id}`)))
          fail('migration-coincident-ports', 'A migração separaria pinos coincidentes. Reabra a versão anterior e conecte os pinos por um fio explícito.', {ports: [a, b]});
      }
      if (freeEnds.has(key)) for (const p of group) if (!same(p.position, newPorts.get(`${p.componentId}.${p.id}`)))
        fail('migration-coincident-end', 'A migração separaria um fio de um pino coincidente. Reabra a versão anterior e conecte o fio ao pino.', {wireId: freeEnds.get(key)});
    }
  }
  const wires = data.wires.map((w) => {
    const oldPoints = [endpointPosition(before, registry, w.from), ...w.vertices, endpointPosition(before, registry, w.to)];
    const a = endpointPosition(after, registry, w.from), b = endpointPosition(after, registry, w.to);
    if (!wireStillAnchored([...oldPoints, a, b])) return w;
    return {...w, vertices: orthogonalizePath(followEnds(oldPoints, a, b)).slice(1, -1)};
  });
  const migrated = {...data, components, wires, version: 6};
  if (data.components.some(c => isFastSimStateSpace(c, data.domain, registry))) {
    // Expansion can also make a previously unrelated pin touch a port, wire
    // end or junction. Compare complete net membership in both directions.
    const netSignature = state => JSON.stringify(computeNets(migrateAliases(state, registry), registry)
      .map(n => JSON.stringify({ports: n.ports.map(p => `${p.componentId}.${p.portId}`).sort(),
        wires: [...n.wires].sort(), junctions: [...n.junctions].sort()})).sort());
    if (netSignature({...data, ...before}) !== netSignature(migrated))
      fail('migration-connectivity', 'A migração alteraria conexões existentes. Reabra a versão anterior e ajuste a posição dos blocos antes de tentar novamente.');
  }
  return migrated;
}

export function migrateToCurrent(data, registry) {
  if (!isObj(data) || !Array.isArray(data.wires) || !Array.isArray(data.components)) return data;
  let d = data;
  if (d.version === 1) {
    const old = legacyRegistry(registry, 2);
    const probe = {components: preV6Geometry(d.components, d.domain, registry), junctions: Array.isArray(d.junctions) ? d.junctions : []};
    const wires = d.wires.map((w) => {
      try {
        const pts = [endpointPosition(probe, old, w.from), ...w.vertices, endpointPosition(probe, old, w.to)];
        if (!wireStillAnchored(pts)) return w;
        return {...w, vertices: orthogonalizePath(pts, 'h').slice(1, -1)};
      } catch { return w; }
    });
    d = {...d, version: 2, wires};
  }
  if (d.version === 2) d = geometryStep(d, registry, 2);
  if (d.version === 3) d = geometryStep(d, registry, 3);
  if (d.version === 4) d = geometryStep(d, registry, 4);
  if (d.version === 5) d = expandStateSpaceBoxes(d, registry);
  return d;
}

/**
 * Documents saved before a parameter existed lack it: parameters the type marks `since` (added later, e.g. the staircase of a
 * source) take the schema default, so older files keep opening; any other missing parameter is still a validation error. Unknown types are left for the validation to report.
 */
function fillMissingParams(data, registry) {
  if (!Array.isArray(data.components)) return data;
  const components = data.components.map((c) => {
    if (!isObj(c) || !isObj(c.params) || typeof c.type !== 'string') return c;
    let d; try { d = registry.getType(c.type); } catch { return c; }
    if (!d) return c;
    const obsolete = (d.obsoleteParams ?? []).filter((k) => own(c.params, k));
    if (obsolete.length) c = {...c, params: Object.fromEntries(Object.entries(c.params).filter(([k]) => !obsolete.includes(k)))};
    const missing = Object.entries(d.params ?? {}).filter(([k, spec]) => !own(c.params, k) && spec.since === true && spec.default !== undefined);
    // integer parameters saved by older versions as text ('32') or as a real (a seed of 2.7, used floored): the integer they meant
    const ints = Object.entries(d.params ?? {}).filter(([k, spec]) => spec.type === 'integer' && own(c.params, k)).map(([k]) => [k, c.params[k]])
      .filter(([, v]) => (typeof v === 'string' && /^\s*[+-]?\d+\s*$/.test(v)) || (typeof v === 'number' && Number.isFinite(v) && !Number.isInteger(v)))
      .map(([k, v]) => [k, typeof v === 'string' ? Number(v) : Math.floor(v)]);
    return missing.length || ints.length || obsolete.length ? {...c, params: {...c.params, ...Object.fromEntries(missing.map(([k, spec]) => [k, spec.default])), ...Object.fromEntries(ints)}} : c;
  });
  return {...data, components};
}
/**
 * Components whose type is a package alias (package.aliases) become the base type, with the alias params over the saved ones
 * (e.g. `mux4` -> `mux` {n: 4}). Port ids are unchanged by the alias contract, so wires need no rewrite. Returns `data` itself when nothing changes.
 */
export function migrateAliases(data, registry) {
  if (!isObj(data) || !Array.isArray(data.components) || typeof registry.resolveAlias !== 'function') return data;
  let changed = false;
  const remap = new Map();   // component id -> {oldPort: newPort} (aliases that rename ports)
  const components = data.components.map((c) => {
    const a = isObj(c) && typeof c.type === 'string' && !registry.hasType(c.type) ? registry.resolveAlias(c.type) : null;
    if (!a) return c;
    changed = true;
    if (a.portMap) remap.set(c.id, a.portMap);
    return {...c, type: a.type, params: {...(isObj(c.params) ? c.params : {}), ...a.params}};
  });
  if (!changed) return data;
  const fix = (e) => (isObj(e) && remap.has(e.componentId) && remap.get(e.componentId)[e.portId] ? {...e, portId: remap.get(e.componentId)[e.portId]} : e);
  return {...data, components, ...(remap.size && Array.isArray(data.wires) ? {wires: data.wires.map((w) => (isObj(w) ? {...w, from: fix(w.from), to: fix(w.to)} : w))} : {})};
}
/** Parse (string or object), validate and build a document. Throws EditorError with explicit reasons. */
export function fromJSON(input, registry) {
  let data = input;
  if (typeof input === 'string') {
    try { data = JSON.parse(input); } catch (e) { fail('invalid-json', `JSON inválido: ${e.message}`); }
  }
  if (!isObj(data)) fail('invalid-document', 'Documento deve ser objeto.');
  if (data.format !== FORMAT) fail('invalid-document', `format deve ser "${FORMAT}".`);
  if (data.version === undefined) fail('missing-version', 'Campo version ausente.');
  if (!registry || typeof registry.getType !== 'function') fail('invalid-registry', 'registry obrigatório.');
  if (MIGRATABLE_VERSIONS.includes(data.version)) data = migrateToCurrent(data, registry);
  data = fillMissingParams(migrateAliases(data, registry), registry);
  const {format, ...rest} = data;
  const state = {version: rest.version, domain: rest.domain ?? null, components: rest.components, junctions: rest.junctions ?? [],
    wires: rest.wires, meta: rest.meta ?? {}, counters: rest.counters ?? {component: {}, wire: 0, junction: 0}};
  if (state.version !== FORMAT_VERSION) fail('unsupported-version', `Versão ${state.version} não suportada (esperado ${FORMAT_VERSION}).`);
  if (state.domain !== null && !registry.hasPackage(state.domain)) fail('unknown-domain', `Domínio desconhecido "${state.domain}".`);
  validateState(clone(state), registry);
  // counters must not collide with existing ids
  const s = clone(state);
  for (const c of s.components) {
    const d = registry.getType(c.type);
    const m = new RegExp(`^${d.prefix}(\\d+)$`).exec(c.id);
    if (m) s.counters.component[d.prefix] = Math.max(s.counters.component[d.prefix] ?? 0, Number(m[1]));
  }
  for (const [k, pre] of [['wire', WIRE_PREFIX], ['junction', JUNCTION_PREFIX]]) {
    for (const x of s[k === 'wire' ? 'wires' : 'junctions']) {
      const m = new RegExp(`^${pre}(\\d+)$`).exec(x.id);
      if (m) s.counters[k] = Math.max(s.counters[k], Number(m[1]));
    }
  }
  return createDocument({registry, state: s});
}

/**
 * The components tied to `id` through the type's partner link (descriptor.link.param: names separated by spaces/commas), in document order: the group of
 * coupled inductors that the one clicked belongs to. [id] alone when it has no partners.
 */
export function linkedGroup(state, id, registry) {
  const c0 = state.components.find((c) => c.id === id), d0 = c0 && registry.getType(c0.type), param = d0?.link?.param;
  if (!param) return c0 ? [id] : [];
  const same = state.components.filter((c) => c.type === c0.type), byName = new Map(same.map((c) => [c.id.toLowerCase(), c.id]));
  const adj = new Map(same.map((c) => [c.id, new Set()]));
  for (const c of same) for (const n of String(c.params[param] ?? '').split(/[\s,;]+/).filter(Boolean)) { const o = byName.get(n.toLowerCase()); if (o && o !== c.id) { adj.get(c.id).add(o); adj.get(o).add(c.id); } }
  const seen = new Set([id]), todo = [id];
  while (todo.length) for (const o of adj.get(todo.pop())) if (!seen.has(o)) { seen.add(o); todo.push(o); }
  return state.components.filter((c) => seen.has(c.id)).map((c) => c.id);
}
