/**
 * The Fast Sim and .evlm 1.0 (docs/evlm/PLANO.md, PRs 6b and 6c):
 *
 *   printEvlmModel(model)        Fast Sim model (diagram or netlist form) -> .evlm text, formatted, with layout, wires, labels and drawings
 *   parseEvlmModel(text, {lang}) .evlm text -> {ok, model, errors, warnings, notes}: the model in netlist form with `layout`, `wiring` and
 *                                `drawings`, the shape mergeTextIntoModel (text-model.js) turns into a diagram
 *
 * Reading goes through the simulator-independent IR (expand.js): validation, `for`, `variants` and periods are resolved there, and this module
 * only maps the IR onto the Fast Sim model. What the Fast Sim does not simulate yet (library instances, bus, c_function, blackbox, enable and
 * trigger ports) is an error with its line, so that nothing is dropped silently.
 * @module evlm/fastsim
 */
import { parseEvlm } from './parser.js';
import { formatEvlm, formatExpr } from './format.js';
import { expandEvlm } from './expand.js';
import { portSpecs, optionalPorts, toNetlist, parseLiteral, MODEL_FORMAT, STRING_PARAMS } from '../fastsim/model.js';
import { FASTSIM_MODEL_TYPES, LABEL_TYPES } from '../editor/domains/fastsim.js?v=1.1.183';
import { fromJSON, computeNets } from '../editor/document.js?v=1.1.183';
import { createFastsimRegistry, subKeyOf, subTypeName, fmtValue } from '../fastsim/submodel.js';
import { DRAWING_TYPE, DRAWING_NOTE_TYPE, canvasDrawingDescriptor, canvasNoteDescriptor, isDrawingType } from '../editor/drawing.js?v=1.1.183';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RESERVED = new Set(['true', 'false', 'inf', 'pi', 'none', 'inherit', 'continuous', 'auto', 'end', 'model', 'for', 'variants', 'case']);
/** Simulation settings in the order they are written. */
export const SIM_KEYS = Object.freeze(['tStop', 'dt', 'decimation', 'recordInterval', 'mechDecimation', 'thermalDecimation', 'maxSwitchIter', 'cacheLimit',
  'switchingEvents', 'autoDecimation', 'eventQuant', 'eventCacheLimit', 'integration', 'diodeLocalization', 'physicalCoupling', 'autoEventQuant']);
const PORT_WORD = { e: 'electrical', m: 'mechanical', th: 'thermal', in: 'input', out: 'output' };
const PORT_KIND = { electrical: 'e', mechanical: 'm', thermal: 'th', in: 'in', out: 'out', e: 'e', m: 'm', th: 'th' };
const PORT_PIN = { e: 'p', m: 'p', th: 'p', in: 'y', out: 'u' };
const SIDE_WORD = { l: 'left', r: 'right', t: 'top', b: 'bottom' };
const SIDE_CODE = Object.fromEntries(Object.entries(SIDE_WORD).map(([k, w]) => [w, k]));
/** A parameter named like a pin takes another name in the text. */
const PARAM_ALIAS = { points: { y: 'values' }, harmonic_meter: { f1: 'f1nom' } };
const SUB_INSTANCE_ARGS = ['symbolCols', 'symbolRows'];
const LANGS = { 'pt-BR': 'pt_BR', en: 'en', es: 'es' };
const GROUND_TYPES = new Set(['ground', 'mech_ground', 'thermal_ground']);

/* ======================================================================================================
 *  Fast Sim model -> .evlm
 * ==================================================================================================== */
const quote = (s) => `'${String(s).replace(/'/g, "''")}'`;
/** A free name as a .evlm identifier, unique in `used`. */
function identOf(name, used) {
  let base = String(name).replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'n';
  if (!/^[A-Za-z_]/.test(base)) base = `n${base}`;
  if (RESERVED.has(base)) base += '_';
  let out = base, k = 2;
  while (used?.has(out)) out = `${base}_${k++}`;
  used?.add(out);
  return out;
}
/** EEVL Scripts text as a .evlm expression: the text itself when .evlm reads it the same, else quoted. */
function exprText(text) {
  const s = String(text).trim();
  if (!s) return "''";
  const r = parseEvlm(`x = ${s}`, { fragment: true });
  const st = r.items?.[0];
  return !r.errors.length && r.items?.length === 1 && st?.type === 'statement' && st.endLine === 1 ? formatExpr(st.value) : quote(s);
}
const num = (v) => (v === Infinity ? 'inf' : v === -Infinity ? '-inf' : String(v));
const literalText = (v) => (typeof v === 'boolean' ? String(v) : typeof v === 'number' ? num(v) : Array.isArray(v) ? exprText(fmtValue(v)) : exprText(v));
const textMap = (o) => Object.entries(o ?? {}).filter(([l, t]) => LANGS[l] && typeof t === 'string' && t).map(([l, t]) => `${LANGS[l]}=${quote(t.replace(/\s*\n\s*/g, ' '))}`).join(', ');
const defaultsOf = (type) => Object.fromEntries(Object.entries(FASTSIM_MODEL_TYPES[type]?.params ?? {}).map(([k, s]) => [k, s.default]));
const sameValue = (a, b) => String(a) === String(b) || (a !== '' && b !== '' && !Number.isNaN(Number(a)) && Number(a) === Number(b));
const place = (p) => [`x=${num(p.x)}`, `y=${num(p.y)}`, ...(p.rotation ? [`rot=${p.rotation}`] : []), ...(p.mirror ? ['mirror=true'] : [])].join(', ');

/** Netlist of a model with readable nets: ground nets are gnd, then port names, labels and named meters; the rest n1, n2... */
function readableNetlist(model, subs) {
  const reg = createFastsimRegistry(subs);
  const nl = toNetlist(model, reg);
  const wanted = new Map(), grounds = new Set();
  for (const c of nl.components) if (GROUND_TYPES.has(c.type)) for (const n of Object.values(c.ports)) grounds.add(String(n));
  for (const c of nl.components) if (c.type === 'port' && IDENT.test(String(c.params?.name ?? ''))) for (const n of Object.values(c.ports)) if (!wanted.has(n)) wanted.set(n, String(c.params.name));
  if (isObj(model.diagram)) {
    const { state } = fromJSON(model.diagram, reg);
    for (const n of computeNets(state, reg)) for (const l of n.labels ?? []) if (!wanted.has(n.id) && l.name) wanted.set(n.id, String(l.name));
  }
  const used = new Set(['gnd']), names = new Map();
  let k = 1;
  const nameOf = (net) => {
    const key = String(net);
    if (names.has(key)) return names.get(key);
    let v;
    // only a ground symbol or the engine's reference names make a net gnd: a port called gnd is a pin like any other
    if (key === '0' || key.toLowerCase() === 'gnd' || grounds.has(key)) v = 'gnd';
    else if (wanted.has(key)) v = identOf(wanted.get(key), used);
    else if (IDENT.test(key) && !/^N\d+$/.test(key) && !used.has(key) && !RESERVED.has(key)) { v = key; used.add(v); }
    else { do { v = `n${k++}`; } while (used.has(v)); used.add(v); }
    names.set(key, v);
    return v;
  };
  return nl.components.map((c) => ({ ...c, ports: Object.fromEntries(Object.entries(c.ports).map(([p, n]) => [p, nameOf(n)])) }));
}
/** Value of one component parameter as .evlm. */
function paramText(type, name, value) {
  const spec = FASTSIM_MODEL_TYPES[type]?.params?.[name];
  if (name === 'Ts' && String(value).trim() === '-1') return 'inherit';   // the engine's -1 is the language's inherit
  if (typeof value === 'boolean') return String(value);
  if (spec?.type === 'enum') return IDENT.test(String(value)) && !RESERVED.has(String(value)) ? String(value) : quote(value);
  if (spec?.type === 'integer' || spec?.type === 'number') return literalText(value);
  if (STRING_PARAMS.has(name)) return (name === 'fn' || name === 'to') && IDENT.test(String(value)) && !RESERVED.has(String(value)) ? String(value) : quote(value);
  return literalText(value);
}
/** Entries of `params` in the order of `keys` (the type's declaration), the rest after: the same text whatever order the editor kept. */
const ordered = (params, keys) => {
  const at = new Map(keys.map((k, i) => [k, i])), e = Object.entries(params ?? {});
  return e.map((x, i) => [x, i]).sort((a, b) => ((at.get(a[0][0]) ?? Infinity) - (at.get(b[0][0]) ?? Infinity)) || (a[1] - b[1])).map(([x]) => x);
};
function instanceLine(c, id, subs, fences) {
  const key = subKeyOf(c.type);
  const args = [];
  let pins;
  if (key !== null) pins = Object.keys(c.ports);
  else { try { pins = portSpecs(c.type, { ...defaultsOf(c.type), ...c.params }).map((p) => p.id); } catch { pins = Object.keys(c.ports); } }
  for (const p of [...pins, ...Object.keys(c.ports).filter((p) => !pins.includes(p))]) if (c.ports[p] !== undefined) args.push(`${p}=${c.ports[p]}`);
  if (key !== null) {
    const declared = subs[key]?.parameters ?? {};
    for (const [k, v] of ordered(c.params, [...Object.keys(declared), ...SUB_INSTANCE_ARGS])) {
      if (SUB_INSTANCE_ARGS.includes(k) && !v) continue;
      const d = declared[k];
      if (d !== undefined && sameValue(isObj(d) ? d.value : d, v)) continue;
      args.push(`${k}=${literalText(v)}`);
    }
    return `${id} = ${key}(${args.join(', ')})`;
  }
  const dflt = defaultsOf(c.type);
  for (const [k, v] of ordered(c.params, Object.keys(dflt))) {
    if (v === undefined) continue;
    if (c.type === 'simple_c' && k === 'cSource') { if (String(v).trim()) fences.push({ lang: 'c', target: id, text: String(v) }); continue; }
    if (k in dflt && sameValue(dflt[k], v)) continue;
    const name = PARAM_ALIAS[c.type]?.[k] && (pins.includes(k) || c.type === 'points') ? PARAM_ALIAS[c.type][k] : k;
    args.push(`${name}=${paramText(c.type, k, v)}`);
  }
  return `${id} = ${c.type}(${args.join(', ')})`;
}
/** A drawing or note of the diagram as one .evlm line. */
function drawingLine(c, id) {
  const note = c.type === DRAWING_NOTE_TYPE, spec = (note ? canvasNoteDescriptor : canvasDrawingDescriptor).params;
  const kind = note ? 'note' : c.params?.kind ?? 'line', args = [];
  for (const [k, s] of Object.entries(spec)) {
    if (k === 'kind' || !(k in (c.params ?? {}))) continue;
    const v = c.params[k];
    if (v === s.default) continue;
    if (k === 'points' && !note) {
      let pts = null; try { pts = JSON.parse(v); } catch { pts = null; }
      if (Array.isArray(pts) && pts.length && pts.every((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y))) { args.push(`points=[${pts.map((p) => `${num(p.x)} ${num(p.y)}`).join('; ')}]`); continue; }
    }
    if (typeof v === 'number' || typeof v === 'boolean') { args.push(`${k}=${v}`); continue; }
    const t = String(v);
    args.push(`${k}=${t.includes('\n') ? `[${t.split('\n').map(quote).join(', ')}]` : quote(t)}`);
  }
  args.push(place({ x: c.position?.x ?? 0, y: c.position?.y ?? 0, rotation: c.rotation, mirror: c.mirror }));
  return `${id} = ${kind}(${args.join(', ')})`;
}
const fence = (f, pad) => {
  const ticks = '`'.repeat(Math.max(3, ...[...f.text.matchAll(/`{3,}/g)].map((m) => m[0].length + 1)));
  return [`${pad}${ticks}${f.lang} ${f.target}`, ...String(f.text).replace(/\r\n?/g, '\n').replace(/\s+$/, '').split('\n').map((l) => (l.trim() ? pad + l : '')), `${pad}${ticks}`];
};

function modelLines(model, { key, isRoot, subs, notes, depth }) {
  const pad = '  '.repeat(depth), I = (n) => '  '.repeat(depth + n), L = [];
  const name = isRoot ? identOf(model.name || 'model') : key;
  L.push(`${pad}model ${name}`);
  for (const f of ['title', 'description']) { const t = textMap(model[f]); if (t) L.push(`${I(1)}${f} = text(${t})`); }
  const comps = readableNetlist(model, subs);
  const used = new Set(), ids = new Map(), portName = new Map();
  for (const c of comps) if (c.type === 'port') portName.set(c.id, identOf(c.params?.name ?? c.id, used));
  for (const c of comps) if (c.type !== 'port') {
    const id = IDENT.test(c.id) && !RESERVED.has(c.id) && !used.has(c.id) ? (used.add(c.id), c.id) : identOf(c.id, used);
    ids.set(c.id, id);
    if (id !== c.id) notes.push(`${name}: ${c.id} -> ${id}`);
  }
  const ports = comps.filter((c) => c.type === 'port');
  if (ports.length) {
    L.push(`${I(1)}ports`);
    for (const p of ports) {
      const kind = PORT_WORD[p.params?.portKind] ? p.params.portKind : 'e', pn = portName.get(p.id), net = p.ports[PORT_PIN[kind]];
      L.push(`${I(2)}${pn} = ${PORT_WORD[kind]}(${net && net !== pn ? `net=${net}` : ''})`);
    }
    L.push(`${I(1)}end`);
  }
  const cons = Object.entries(model.constants ?? {});
  if (cons.length) { L.push(`${I(1)}constants`); for (const [k, v] of cons) L.push(`${I(2)}${k} = const(${literalText(isObj(v) ? v.value : v)})`); L.push(`${I(1)}end`); }
  const pars = Object.entries(model.parameters ?? {});
  if (pars.length) {
    L.push(`${I(1)}parameters`);
    for (const [k, p] of pars) {
      const v = isObj(p) ? p.value : p, extra = [];
      if (isObj(p) && p.unit) extra.push(`unit=${quote(p.unit)}`);
      if (isObj(p) && p.description) extra.push(`label=${quote(String(p.description).replace(/\s*\n\s*/g, ' '))}`);
      L.push(`${I(2)}${k} = param(${[literalText(v), ...extra].join(', ')})`);
    }
    L.push(`${I(1)}end`);
  }
  const sts = Object.entries(model.states ?? {});
  if (sts.length) { L.push(`${I(1)}states`); for (const [k, e] of sts) L.push(`${I(2)}${k} = state(${exprText(e)})`); L.push(`${I(1)}end`); }
  const prs = Array.isArray(model.probes) ? model.probes : [];
  if (prs.length) {
    const netRef = (n) => (/^[A-Za-z_]\w*\.[A-Za-z_]\w*$/.test(String(n)) ? String(n) : identOf(n));
    L.push(`${I(1)}probes`);
    for (const p of prs) L.push(`${I(2)}${identOf(p.name)} = probe(net=${netRef(p.net)}${Array.isArray(p.vars) && p.vars.length ? `, vars=[${p.vars.map(quote).join(', ')}]` : ''})`);
    L.push(`${I(1)}end`);
  }
  const fences = [];
  const inst = comps.filter((c) => c.type !== 'port');
  if (inst.length) { L.push(`${I(1)}netlist`); for (const c of inst) L.push(`${I(2)}${instanceLine(c, ids.get(c.id), subs, fences)}`); L.push(`${I(1)}end`); }
  if (isObj(model.simulation) && Object.keys(model.simulation).length) {
    const keys = [...SIM_KEYS.filter((k) => k in model.simulation), ...Object.keys(model.simulation).filter((k) => !SIM_KEYS.includes(k) && k !== 'analysisPeriod')];
    const val = (v) => (typeof v === 'string' ? (IDENT.test(v) && !RESERVED.has(v) ? v : quote(v)) : literalText(v));
    L.push(`${I(1)}simulation = transient(${keys.map((k) => `${k}=${val(model.simulation[k])}`).join(', ')})`);
  }
  // drawing: positions, wires, labels, junctions, free drawings
  const d = isObj(model.diagram) ? model.diagram : null;
  const layout = [];
  if (d) {
    for (const c of d.components ?? []) {
      if (!c.position) continue;
      if (ids.has(c.id)) layout.push([ids.get(c.id), { x: c.position.x, y: c.position.y, rotation: c.rotation, mirror: c.mirror }]);
      else if (portName.has(c.id)) layout.push([portName.get(c.id), { x: c.position.x, y: c.position.y, rotation: c.rotation, mirror: c.mirror }]);
    }
  } else if (isObj(model.layout)) {
    const byOld = new Map([...ids, ...[...portName].map(([id, n]) => [`PORT_${n}`, n])]);
    for (const [id, p] of Object.entries(model.layout)) if (byOld.has(id) || portName.has(id)) layout.push([byOld.get(id) ?? portName.get(id), p]);
  }
  // ports after the components, in the order of the ports section: the order the text gives them back when it is read again
  const portOrder = new Map(ports.map((p, i) => [portName.get(p.id), i])), isPort = (id) => portOrder.has(id);
  layout.sort((a, b) => (isPort(a[0]) - isPort(b[0])) || (isPort(a[0]) ? portOrder.get(a[0]) - portOrder.get(b[0]) : 0));
  if (layout.length) { L.push(`${I(1)}layout`); for (const [id, p] of layout) L.push(`${I(2)}${id} = place(${place(p)})`); L.push(`${I(1)}end`); }
  // a model read from text (netlist form) keeps its drawing in `wiring` and `drawings`: written back the same way
  const wiring = !d && isObj(model.wiring) ? model.wiring : null;
  if (wiring || (!d && Array.isArray(model.drawings) && model.drawings.length)) {
    const W = [], drawn = new Set(used);
    const portOf = new Map([...portName.values()].map((n) => [`PORT_${n}`, n]));
    const end = (e) => {
      if (e.componentId !== undefined) return portOf.has(e.componentId) ? portOf.get(e.componentId) : `${ids.get(e.componentId) ?? e.componentId}.${e.portId}`;
      if (e.junctionId !== undefined) return e.junctionId;
      return `[${num(e.point.x)} ${num(e.point.y)}]`;
    };
    for (const l of wiring?.labels ?? []) W.push(`${identOf(l.id, drawn)} = net_label(${quote(l.name ?? '')}, ${place(l)})`);
    for (const j of wiring?.junctions ?? []) W.push(`${identOf(j.id, drawn)} = junction(x=${num(j.x)}, y=${num(j.y)})`);
    for (const w of wiring?.wires ?? []) W.push(`${identOf(w.id, drawn)} = wire(${end(w.from)}, ${end(w.to)}${w.via?.length ? `, via=[${w.via.map((p) => `${num(p.x)} ${num(p.y)}`).join('; ')}]` : ''})`);
    if (W.length) { L.push(`${I(1)}wires`); L.push(...W.map((x) => I(2) + x)); L.push(`${I(1)}end`); }
    const D = (model.drawings ?? []).filter((c) => isDrawingType(c.type)).map((c) => drawingLine(c, identOf(c.id, drawn)));
    if (D.length) { L.push(`${I(1)}drawings`); L.push(...D.map((x) => I(2) + x)); L.push(`${I(1)}end`); }
  }
  if (d) {
    const W = [], drawn = new Set(used);
    const end = (e) => {
      if (e.componentId !== undefined) return portName.has(e.componentId) ? portName.get(e.componentId) : `${ids.get(e.componentId) ?? e.componentId}.${e.portId}`;
      if (e.junctionId !== undefined) return e.junctionId;
      return `[${num(e.point.x)} ${num(e.point.y)}]`;
    };
    for (const c of d.components ?? []) if (LABEL_TYPES.includes(c.type)) W.push(`${identOf(c.id, drawn)} = net_label(${quote(c.params?.name ?? '')}, ${place({ x: c.position.x, y: c.position.y, rotation: c.rotation, mirror: c.mirror })})`);
    for (const j of d.junctions ?? []) W.push(`${identOf(j.id, drawn)} = junction(x=${num(j.position.x)}, y=${num(j.position.y)})`);
    for (const w of d.wires ?? []) W.push(`${identOf(w.id, drawn)} = wire(${end(w.from)}, ${end(w.to)}${w.vertices?.length ? `, via=[${w.vertices.map((p) => `${num(p.x)} ${num(p.y)}`).join('; ')}]` : ''})`);
    if (W.length) { L.push(`${I(1)}wires`); L.push(...W.map((x) => I(2) + x)); L.push(`${I(1)}end`); }
    const D = (d.components ?? []).filter((c) => isDrawingType(c.type)).map((c) => drawingLine(c, identOf(c.id, drawn)));
    if (D.length) { L.push(`${I(1)}drawings`); L.push(...D.map((x) => I(2) + x)); L.push(`${I(1)}end`); }
  }
  const ext = model.external;
  if (isObj(ext) && ((ext.ports ?? []).length || ext.symbol?.label)) {
    L.push(`${I(1)}external`);
    if (ext.symbol?.label) L.push(`${I(2)}symbol = box(label=${quote(ext.symbol.label)})`);
    for (const p of ext.ports ?? []) if (SIDE_WORD[p.side]) L.push(`${I(2)}${identOf(p.id)} = pin(side=${SIDE_WORD[p.side]}${Number.isInteger(p.order) ? `, order=${p.order + 1}` : ''})`);
    L.push(`${I(1)}end`);
  }
  for (const w of ['init', 'functions', 'post']) { const t = String(model.scripts?.[w] ?? ''); if (t.trim()) fences.push({ lang: 'evls', target: w, text: t }); }
  for (const f of fences) { L.push(''); L.push(...fence(f, I(1))); }
  if (isRoot) for (const [k, s] of Object.entries(subs)) { L.push(''); L.push(...modelLines(s, { key: k, isRoot: false, subs, notes, depth: depth + 1 })); }
  L.push(`${pad}end`);
  return L;
}

/** Fast Sim model -> .evlm text. Returns {text, notes} (`notes`: names changed to fit the language). */
export function printEvlmModel(model) {
  const notes = [];
  const subs = isObj(model.submodels) ? model.submodels : {};
  const raw = ['evlm 1', ...modelLines(model, { key: null, isRoot: true, subs, notes, depth: 0 })].join('\n') + '\n';
  const f = formatEvlm(raw);
  if (f.errors.length) throw new Error(`evlm: ${f.errors[0].message} (linha ${f.errors[0].line})`);
  return { text: f.text, notes };
}

/* ======================================================================================================
 *  .evlm -> Fast Sim model (through the IR)
 * ==================================================================================================== */
/** Literal value of an IR entry for parameters and constants: number, matrix, true/false or text; an expression stays text. */
function literalOf(entry) {
  if (entry.value !== undefined) {
    if (typeof entry.value === 'string' && !/^'/.test(entry.expr)) return entry.value;
    return entry.value;
  }
  try { return parseLiteral(entry.expr); } catch { return entry.expr; }
}
/** Engine value of a component parameter from its IR entry, by the descriptor's type. */
function engineParam(spec, name, entry) {
  if (entry.items) return entry.items.map((x) => x.expr).join(', ');
  if (spec.type === 'boolean') return entry.value === true || entry.value === 1 || entry.expr === 'true';
  if (spec.type === 'integer') return typeof entry.value === 'number' ? entry.value : entry.expr;
  if (spec.type === 'enum') return String(entry.value ?? entry.expr);
  if (STRING_PARAMS.has(name)) return String(entry.value ?? entry.expr);
  return /^'.*'$/s.test(entry.expr) ? String(entry.value) : entry.expr;
}

class Compiler {
  constructor() { this.errors = []; }
  error(line, message) { this.errors.push({ code: 'E116', line: line ?? 1, col: 1, message }); }

  model(m, ir, lines) {
    const out = { format: MODEL_FORMAT, version: 1, name: m.name, title: m.title ?? {}, description: m.description ?? {} };
    out.constants = Object.fromEntries(Object.entries(m.constants).map(([k, e]) => [k, literalOf(e)]));
    out.parameters = Object.fromEntries(Object.entries(m.parameters).map(([k, p]) => [k, { value: literalOf(p), ...(p.unit ? { unit: p.unit } : {}), ...(p.label ? { description: p.label } : {}) }]));
    out.states = { ...m.states };
    if (m.probes.length) out.probes = m.probes.map((p) => ({ name: p.name, net: p.net, ...(p.vars ? { vars: p.vars } : {}) }));
    const script = (t) => (t ? `${t.replace(/\s+$/, '')}\n` : '');
    out.scripts = { init: script(m.code.init), functions: script(m.code.functions), post: script(m.code.post) };
    if (m.simulation) { const { type, ...rest } = m.simulation; void type; out.simulation = rest; } else out.simulation = {};
    const comps = [], line = (name) => lines.get(`${m.name}/${name}`);
    for (const c of m.components) {
      const where = line(c.array ?? c.name);
      if (c.origin === 'library') { this.error(where, `${c.name}: bibliotecas ainda não são lidas pelo Fast Sim (${c.type}).`); continue; }
      if (c.origin === 'language') { this.error(where, `${c.name}: ${c.type} ainda não é simulado pelo Fast Sim.`); continue; }
      const ports = Object.fromEntries(Object.entries(c.pins).map(([p, x]) => [p, x.net]));
      if (c.origin === 'submodel') {
        comps.push({ id: c.name, type: subTypeName(c.type), params: Object.fromEntries(Object.entries(c.params).map(([k, e]) => [k, SUB_INSTANCE_ARGS.includes(k) ? Number(e.value ?? e.expr) : e.value !== undefined && typeof e.value !== 'string' ? e.expr : String(e.value ?? e.expr)])), ports });
        continue;
      }
      const desc = FASTSIM_MODEL_TYPES[c.type], params = {};
      for (const [k, e] of Object.entries(c.params)) if (desc.params?.[k]) params[k] = engineParam(desc.params[k], k, e);
      if (c.fn) params.fn = c.fn;
      if (c.code !== undefined && desc.params?.cSource) params.cSource = c.code;
      // inputs=[...] / outputs=[...] of programmable blocks -> numbered pins and counts (names in the code for Simple C)
      for (const [list, pre, count, names] of [['inputs', 'u', 'nin', 'inNames'], ['outputs', 'y', 'nout', 'outNames']]) {
        const items = c.lists?.[list];
        if (!items) continue;
        items.forEach((x, i) => { ports[`${pre}${i + 1}`] = x.net; });
        params[count] = desc.params?.[count]?.type === 'integer' ? items.length : String(items.length);
        if (desc.params?.[names] && items.every((x) => x.name)) params[names] = items.map((x) => x.name).join(', ');
      }
      // counts written only as numbered pins
      const highest = (pre) => Math.max(0, ...Object.keys(ports).map((p) => new RegExp(`^${pre}(\\d+)$`).exec(p)).filter(Boolean).map((x) => Number(x[1])));
      if (['script', 'expression', 'simple_c', 'nlss'].includes(c.type)) {
        if (!('nin' in params) && highest('u')) params.nin = desc.params.nin?.type === 'integer' ? highest('u') : String(highest('u'));
        if (!('nout' in params) && highest('y')) params.nout = desc.params.nout?.type === 'integer' ? highest('y') : String(highest('y'));
      }
      if (params.Ts === 'inherit') params.Ts = '-1';
      comps.push({ id: c.name, type: c.type, params, ports });
    }
    for (const p of m.ports) {
      const kind = PORT_KIND[p.kind];
      if (p.kind === 'ph') { this.error(line(p.name), `porta ${p.name}: o domínio fasorial ainda não é simulado pelo Fast Sim.`); continue; }
      if (!kind) { this.error(line(p.name), `porta ${p.name}: ${p.kind} ainda não é simulada pelo Fast Sim.`); continue; }
      if (typeof p.size === 'number' && p.size > 1 && ['e', 'm', 'th'].includes(p.kind)) { this.error(line(p.name), `porta ${p.name}: size=${p.size} ainda não é simulado pelo Fast Sim.`); continue; }
      comps.push({ id: `PORT_${p.name}`, type: 'port', params: { name: p.name, portKind: kind }, ports: { [PORT_PIN[kind]]: p.net } });
    }
    out.netlist = { components: comps };
    out.external = { ports: [], symbol: {} };
    for (const e of m.external ?? []) {
      if (e.type === 'box' && e.name === 'symbol' && typeof e.label === 'string') out.external.symbol.label = e.label;
      if (e.type === 'pin') out.external.ports.push({ id: e.name, side: SIDE_CODE[e.side] ?? 'l', ...(typeof e.order === 'number' ? { order: e.order - 1 } : {}) });
    }
    const portIds = new Set(m.ports.map((p) => p.name));
    const idOf = (n) => (portIds.has(n) ? `PORT_${n}` : n);
    if (m.layout) out.layout = Object.fromEntries(Object.entries(m.layout).map(([n, p]) => [idOf(n), { x: p.x ?? 0, y: p.y ?? 0, rotation: p.rot ?? 0, mirror: p.mirror === true }]));
    if (m.wires) {
      const end = (e) => (e.component !== undefined ? { componentId: e.component, portId: e.pin } : e.junction !== undefined
        ? (portIds.has(e.junction) ? { componentId: `PORT_${e.junction}`, portId: PORT_PIN[PORT_KIND[m.ports.find((p) => p.name === e.junction).kind]] } : { junctionId: e.junction })
        : { point: e.point });
      out.wiring = {
        labels: m.wires.filter((w) => w.type === 'net_label').map((w) => ({ id: w.name, type: 'label', name: String(w.label), x: w.x ?? 0, y: w.y ?? 0, rotation: w.rot ?? 0, mirror: w.mirror === true })),
        junctions: m.wires.filter((w) => w.type === 'junction').map((w) => ({ id: w.name, x: w.x ?? 0, y: w.y ?? 0 })),
        wires: m.wires.filter((w) => w.type === 'wire').map((w) => ({ id: w.name, from: end(w.from), to: end(w.to), via: (w.via ?? []).map(([x, y]) => ({ x, y })) })),
      };
    }
    if (m.drawings) {
      out.drawings = m.drawings.map((x) => {
        const note = x.type === 'note', spec = (note ? canvasNoteDescriptor : canvasDrawingDescriptor).params;
        const params = Object.fromEntries(Object.entries(spec).map(([k, s]) => [k, s.default]));
        if (!note) params.kind = x.type;
        for (const [k, v] of Object.entries(x)) {
          if (['name', 'type', 'x', 'y', 'rot', 'mirror'].includes(k) || !(k in spec)) continue;
          params[k] = k === 'points' && Array.isArray(v) ? JSON.stringify(v.map(([px, py]) => ({ x: px, y: py }))) : Array.isArray(v) ? v.join('\n') : v;
        }
        return { id: x.name, type: note ? DRAWING_NOTE_TYPE : DRAWING_TYPE, domainId: 'fastsim', position: { x: x.x ?? 0, y: x.y ?? 0 }, rotation: x.rot ?? 0, mirror: x.mirror === true, params };
      });
    }
    out.submodels = {};
    void ir;
    return out;
  }
}

/**
 * .evlm text -> Fast Sim model in netlist form, with `layout`, `wiring` and `drawings` (mergeTextIntoModel builds the diagram).
 * Same result shape as the old parseModelText: {ok, model, errors:[{line, col, code, message}], warnings}.
 */
export function parseEvlmModel(text, { lang = 'pt-BR', values } = {}) {
  const x = expandEvlm(text, { lang, engine: { portSpecs, optionalPorts }, values });
  const warnings = x.issues.filter((i) => i.severity === 'warning' || i.code === 'E114');
  if (!x.ok) return { ok: false, model: null, errors: x.errors, warnings, notes: [] };
  // statement lines, for the errors of what the Fast Sim does not simulate yet
  const lines = new Map();
  const visit = (m) => { for (const it of m.items) { if (it.type === 'model') visit(it); if (it.type === 'section') for (const s of it.statements) lines.set(`${m.name}/${s.name}`, s.line); } };
  const tree = parseEvlm(text, { lang });
  if (tree.model) visit(tree.model);
  const c = new Compiler();
  const root = c.model(x.ir.models[x.ir.root], x.ir, lines);
  for (const [k, m] of Object.entries(x.ir.models)) if (k !== x.ir.root) { const s = c.model(m, x.ir, lines); s.name = k; root.submodels[k] = s; }
  if (x.ir.models[x.ir.root].system) warnings.push({ code: 'E116', line: 1, col: 1, message: 'system (domínio fasorial) ainda não é lido pelo Fast Sim.' });
  if (x.ir.models[x.ir.root].analysis) warnings.push({ code: 'E116', line: 1, col: 1, message: 'analysis ainda não é lida pelo Fast Sim.' });
  const errors = c.errors.sort((a, b) => a.line - b.line);
  return { ok: !errors.length, model: errors.length ? null : root, errors, warnings, notes: [] };
}
