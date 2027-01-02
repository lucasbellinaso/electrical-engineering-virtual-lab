/**
 * A new .evlm document from a FastSim model (docs/evlm/PLANO.md, PR 6b.4):
 *
 *   printEvlmModel(model) -> {text, notes}   FastSim model (diagram or netlist form) -> .evlm text, formatted, with layout, wires,
 *                                            labels and drawings
 *
 * Only for a model that has no text yet: one opened from a .json file, a new model, the conversion of an example. A model opened from
 * an .evlm file is never printed again; its changes are written into its own text (fastsim-sync.js, edit.js), so comments, formatting
 * and expressions stay as written.
 * @module evlm/fastsim-print
 */
import { tableText } from '../fastsim/signal-file.js?v=1.1.183';
import { parseEvlm } from './parser.js';
import { formatEvlm, formatExpr } from './format.js';
import { MODEL_LINES } from './language.js';
import { workLines } from './work.js';
import { portSpecs, toNetlist, STRING_PARAMS } from '../fastsim/model.js';
import { FASTSIM_MODEL_TYPES, LABEL_TYPES } from '../editor/domains/fastsim.js?v=1.1.183';
import { fromJSON, computeNets } from '../editor/document.js?v=1.1.183';
import { createFastSimRegistry, subKeyOf, fmtValue } from '../fastsim/submodel.js';
import { isVisualBlock } from '../fastsim/visual-blocks.js?v=1.1.183';
import { portConductors } from '../editor/port-profile.js?v=1.1.183';
import { DRAWING_NOTE_TYPE, canvasDrawingDescriptor, canvasNoteDescriptor, isDrawingType } from '../editor/drawing.js?v=1.1.183';
import { subControls, controlConflicts, conflictText, legacyControlFields } from '../fastsim/sub-controls.js';
import { SEP_REGION_TYPE } from '../editor/regions.js?v=1.1.183';
import { SEP_REGION_PARAMS, regionParamDefaults } from '../editor/region-component.js?v=1.1.183';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RESERVED = new Set(['true', 'false', 'inf', 'pi', 'none', 'inherit', 'continuous', 'auto', 'end', 'model', 'for', 'variants', 'case']);
/** Simulation settings in the order they are written. */
export const SIM_KEYS = Object.freeze(['tStop', 'dt', 'decimation', 'recordInterval', 'mechDecimation', 'thermalDecimation', 'maxSwitchIter', 'cacheLimit',
  'switchingEvents', 'autoDecimation', 'eventQuant', 'eventCacheLimit', 'integration', 'diodeLocalization', 'physicalCoupling', 'autoEventQuant', 'steadyStart']);
const PORT_WORD = { e: 'electrical', m: 'mechanical', th: 'thermal', in: 'input', out: 'output' };
const PORT_PIN = { e: 'p', m: 'p', th: 'p', in: 'y', out: 'u' };
export const SIDE_WORD = { l: 'left', r: 'right', t: 'top', b: 'bottom' };
/** A parameter named like a pin takes another name in the text. */
const PARAM_ALIAS = { points: { y: 'values' }, harmonic_meter: { f1: 'f1nom' } };
const SUB_INSTANCE_ARGS = ['symbolCols', 'symbolRows'];
const LANGS = { 'pt-BR': 'pt_BR', en: 'en', es: 'es' };
const GROUND_TYPES = new Set(['ground', 'mech_ground', 'thermal_ground']);

/* ======================================================================================================
 *  FastSim model -> .evlm
 * ==================================================================================================== */
export const quote = (s) => `'${String(s).replace(/'/g, "''")}'`;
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
export function exprText(text) {
  const s = String(text).trim();
  if (!s) return "''";
  if (/^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?\s*(?:pu|%)$/i.test(s)) return quote(s);   // a value in pu or % (B5) stays text: `8%` would be read as the number 8
  const r = parseEvlm(`x = ${s}`, { fragment: true });
  const st = r.items?.[0];
  return !r.errors.length && r.items?.length === 1 && st?.type === 'statement' && st.endLine === 1 ? formatExpr(st.value) : quote(s);
}
const num = (v) => (v === Infinity ? 'inf' : v === -Infinity ? '-inf' : String(v));
export const literalText = (v) => (typeof v === 'boolean' ? String(v) : typeof v === 'number' ? num(v) : Array.isArray(v) ? exprText(fmtValue(v)) : exprText(v));
export const textMap = (o) => Object.entries(o ?? {}).filter(([l, t]) => LANGS[l] && typeof t === 'string' && t).map(([l, t]) => `${LANGS[l]}=${quote(t.replace(/\s*\n\s*/g, ' '))}`).join(', ');
const defaultsOf = (type) => Object.fromEntries(Object.entries(FASTSIM_MODEL_TYPES[type]?.params ?? {}).map(([k, s]) => [k, s.default]));
const sameValue = (a, b) => String(a) === String(b) || (a !== '' && b !== '' && !Number.isNaN(Number(a)) && Number(a) === Number(b));
const place = (p) => [`x=${num(p.x)}`, `y=${num(p.y)}`, ...(p.rotation ? [`rot=${p.rotation}`] : []), ...(p.mirror ? ['mirror=true'] : [])].join(', ');

/** Netlist of a model with readable nets: ground nets are gnd, then port names, labels and named meters; the rest n1, n2... */
function readableNetlist(model, subs) {
  const reg = createFastSimRegistry(subs);
  let nl = toNetlist(model, reg, { keepGroups: true });
  if (nl.ambiguous) nl = toNetlist(model, reg);   // two groups share a scalar net: the group names could not say so, so the conventional pins are written (same circuit)
  // otherwise the pins of the unifilar profile are written as they are (`S=bus, view=uni`); the other pins on a conductor of that net are `bus.A`
  const wanted = new Map(), grounds = new Set();
  for (const c of nl.components) if (GROUND_TYPES.has(c.type)) for (const n of Object.values(c.ports)) grounds.add(String(n));
  for (const c of nl.components) if (c.type === 'port' && IDENT.test(String(c.params?.name ?? ''))) for (const n of Object.values(c.ports)) if (!wanted.has(n)) wanted.set(n, String(c.params.name));
  if (isObj(model.diagram)) {
    const { state } = fromJSON(model.diagram, reg);
    for (const n of computeNets(state, reg)) for (const l of n.labels ?? []) if (!wanted.has(n.id) && l.name) wanted.set(n.id, String(l.name));
    for (const n of computeNets(state, reg)) for (const name of n.names ?? []) if (!wanted.has(n.id) && name) wanted.set(n.id, String(name));   // names kept apart from the drawing (`netNames`)
  }
  const used = new Set(['gnd']), names = new Map();
  let k = 1;
  const nameOf = (net) => {
    const key = String(net);
    if (names.has(key)) return names.get(key);
    let v;
    const grp = nl.groupNets?.get(key);
    if (grp) { v = `${nameOf(grp.net)}.${grp.cond}`; names.set(key, v); return v; }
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
/** `file` of a from_file: a parameter that holds the name goes without quotes, as any other parameter; a file name has a point. */
export const fileText = (value) => (IDENT.test(String(value)) && !RESERVED.has(String(value)) ? String(value) : quote(value));
function paramText(type, name, value) {
  const spec = FASTSIM_MODEL_TYPES[type]?.params?.[name];
  if (name === 'Ts' && String(value).trim() === '-1') return 'inherit';   // the engine's -1 is the language's inherit
  if (typeof value === 'boolean') return String(value);
  if (spec?.type === 'enum') return IDENT.test(String(value)) && !RESERVED.has(String(value)) ? String(value) : quote(value);
  if (spec?.type === 'integer' || spec?.type === 'number') return literalText(value);
  if (type === 'from_file' && name === 'file') return fileText(value);
  if (STRING_PARAMS.has(name)) return (name === 'fn' || name === 'to') && IDENT.test(String(value)) && !RESERVED.has(String(value)) ? String(value) : quote(value);
  return literalText(value);
}
/** Entries of `params` in the order of `keys` (the type's declaration), the rest after: the same text whatever order the editor kept. */
const ordered = (params, keys) => {
  const at = new Map(keys.map((k, i) => [k, i])), e = Object.entries(params ?? {});
  return e.map((x, i) => [x, i]).sort((a, b) => ((at.get(a[0][0]) ?? Infinity) - (at.get(b[0][0]) ?? Infinity)) || (a[1] - b[1])).map(([x]) => x);
};
export function instanceLine(c, id, subs, fences) {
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
      if (k === 'view' && !Object.hasOwn(declared, 'view')) { if (v === 'uni') args.push('view=uni'); continue; }   // the representation (D13): only the one-line one is written
      const d = declared[k];
      if (d !== undefined && sameValue(isObj(d) ? d.value : d, v)) continue;
      args.push(`${k}=${literalText(v)}`);
    }
    if (c.disabled) args.push('disabled=true');
    if (c.bypass) args.push('bypass=true');
    if (c.group && !Object.hasOwn(declared, 'group')) args.push(`group=${quote(c.group)}`);
    return `${id} = ${key}(${args.join(', ')})`;
  }
  const dflt = defaultsOf(c.type);
  for (const [k, v] of ordered(c.params, Object.keys(dflt))) {
    if (v === undefined) continue;
    if (c.type === 'carrier' && k === 'tickOut') continue;   // the pin `sync=` says it (C8c)
    const fromFolder = String(c.params.file ?? '').trim() !== '';   // the code or the module lives in the project folder: the text names the file and carries nothing else
    if ((c.type === 'c_function' || c.type === 'sim_dsp' || c.type === 'blackbox') && fromFolder && (k === 'cFiles' || k === 'cStamp' || k === 'cWasm' || k === 'cMain')) continue;
    if ((c.type === 'c_function' || c.type === 'sim_dsp') && (k === 'cFiles' || k === 'cStamp' || k === 'cWasm')) {
      if (k === 'cWasm') continue;   // a module lives only in the project folder (file=): the text never carries it
      if (k !== 'cFiles') continue;   // the compiled module and its stamp are derived: the text carries the code only
      let files = {}; try { files = JSON.parse(String(v)); } catch { /* unreadable: nothing to print */ }
      const mainName = String(c.params.cMain || 'main.c');
      for (const [name, text] of Object.entries(files).sort(([a], [b]) => (a === mainName ? -1 : b === mainName ? 1 : a < b ? -1 : 1))) if (String(text).trim()) fences.push(name === mainName ? { lang: 'c', target: id, text: String(text) } : { lang: 'c', target: `${id} file=${name}`, text: String(text) });
      continue;
    }
    if ((c.type === 'blackbox' || c.type === 'sim_dsp') && k === 'cWasm') continue;   // a module lives only in the project folder (file=): the text never carries it
    if (c.type === 'simple_c' && k === 'cSource') { if (String(v).trim()) fences.push({ lang: 'c', target: id, text: String(v) }); continue; }
    if (k in dflt && sameValue(dflt[k], v)) continue;
    const name = PARAM_ALIAS[c.type]?.[k] && (pins.includes(k) || c.type === 'points') ? PARAM_ALIAS[c.type][k] : k;
    args.push(`${name}=${paramText(c.type, k, v)}`);
  }
  if (c.disabled) args.push('disabled=true');
  if (c.bypass) args.push('bypass=true');
  if (c.group) args.push(`group=${quote(c.group)}`);
  return `${id} = ${c.type}(${args.join(', ')})`;
}
/** A drawing or note of the diagram as one .evlm line. */
/** The value of a junction's or a net label's line of the `wires` section, from the editor (a junction, or a label component). */
export const junctionValue = (j) => `junction(x=${num(j.position.x)}, y=${num(j.position.y)})`;
export const labelValue = (c) => `net_label(${quote(c.params?.name ?? '')}, ${place({ x: c.position.x, y: c.position.y, rotation: c.rotation, mirror: c.mirror })})`;
/** The value of the line of an Agrupar, a Separar or a busbar in the `wires` section: the parameters that are not the default, and the place. */
export function blockValue(c) {
  const dflt = defaultsOf(c.type), args = Object.entries(c.params ?? {}).filter(([k, v]) => k in dflt && !sameValue(dflt[k], v)).map(([k, v]) => `${k}=${paramText(c.type, k, v)}`);
  return `${c.type}(${[...args, place({ x: c.position.x, y: c.position.y, rotation: c.rotation, mirror: c.mirror })].join(', ')})`;
}
/** A Região SEP: `id = sep_region(...)`; membros pelo nome que cada componente tem no texto (`nameOf`), parâmetros iguais aos padrão omitidos. */
function regionLine(c, id, nameOf) {
  const args = [], defaults = regionParamDefaults(c.params?.mode);   // omitido = o padrão do modo da região
  for (const [k, s] of Object.entries(SEP_REGION_PARAMS)) {
    if (!(k in (c.params ?? {}))) continue;
    const v = c.params[k];
    if (v === (k === 'mode' ? s.default : defaults[k])) continue;
    if (k === 'members') {
      let list = []; try { list = JSON.parse(v); } catch { list = []; }
      if (list.length) args.push(`members=[${list.map((m) => quote(nameOf(m))).join(', ')}]`);
      continue;
    }
    if (k === 'bases' || k === 'base_decisions' || k === 'conversions') {   // lista de 'Comp.pino=Vb': a parte do componente leva o nome que ele tem no texto
      let list = []; try { list = JSON.parse(v); } catch { list = []; }
      if (list.length) args.push(`${k}=[${list.map((t) => quote(String(t).replace(/^([^.=\s]+)\./, (m, c) => `${nameOf(c)}.`))).join(', ')}]`);
      continue;
    }
    if (k === 'anchor') { if (v !== '') args.push(`anchor=${quote(String(v).replace(/^([^.=\s]+)\./, (m, c) => `${nameOf(c)}.`))}`); continue; }
    if (k === 'extra' && v === '') continue;
    if (typeof v === 'number' || typeof v === 'boolean') { args.push(`${k}=${v}`); continue; }
    const t = String(v);
    args.push(`${k}=${s.type === 'enum' && IDENT.test(t) && !RESERVED.has(t) ? t : quote(t)}`);
  }
  args.push(place({ x: c.position?.x ?? 0, y: c.position?.y ?? 0 }));
  return `${id} = sep_region(${args.join(', ')})`;
}
/** `symbol`: a drawing of a block's symbol, where no colour or width means the ink and line of the symbol: the ones it has are written even when they are the default. */
export function drawingLine(c, id, nameOf = (m) => m, { symbol = false } = {}) {
  if (c.type === SEP_REGION_TYPE) return regionLine(c, id, nameOf);
  if (c.type === 'glyph') {   // the symbol of a catalog component inside a block's symbol (evlm/symbol-drawings.js)
    const a = [quote(c.glyph), ...(c.position?.x ? [`x=${num(c.position.x)}`] : []), ...(c.position?.y ? [`y=${num(c.position.y)}`] : []), ...(c.rotation ? [`rot=${c.rotation}`] : []), ...(c.mirror ? ['mirror=true'] : []),
      ...(c.tone ? [`color=${quote(c.tone)}`] : c.color ? [`color=${quote(c.color)}`] : []), ...(c.when ? [`when=${c.when}`] : [])];
    if (c.view) a.push(`view=${quote(c.view)}`);
    return `${id} = glyph(${a.join(', ')})`;
  }
  const note = c.type === DRAWING_NOTE_TYPE, spec = (note ? canvasNoteDescriptor : canvasDrawingDescriptor).params;
  const kind = note ? 'note' : c.params?.kind ?? 'line', args = [];
  for (const [k, s] of Object.entries(spec)) {
    if (k === 'kind' || !(k in (c.params ?? {}))) continue;
    const v = c.params[k];
    if (v === s.default && !(symbol && !note && (k === 'color' || k === 'strokeWidth'))) continue;
    if (symbol && note && k === 'color' && c.tone) continue;   // the role is written below
    if (k === 'points' && !note) {
      let pts = null; try { pts = JSON.parse(v); } catch { pts = null; }
      if (Array.isArray(pts) && pts.length && pts.every((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y))) { args.push(`points=[${pts.map((p) => `${num(p.x)} ${num(p.y)}`).join('; ')}]`); continue; }
    }
    if (typeof v === 'number' || typeof v === 'boolean') { args.push(`${k}=${v}`); continue; }
    const t = String(v);
    args.push(`${k}=${t.includes('\n') ? `[${t.split('\n').map(quote).join(', ')}]` : quote(t)}`);
  }
  if (symbol && c.tone) args.push(`color=${quote(c.tone)}`);   // colours by role and the condition of a drawing of a symbol (evlm/symbol-drawings.js)
  if (symbol && c.fillTone) args.push("fill='fill'");
  args.push(place({ x: c.position?.x ?? 0, y: c.position?.y ?? 0, rotation: c.rotation, mirror: c.mirror }));
  if (symbol && typeof c.when === 'string' && c.when) args.push(`when=${c.when}`);
  if (symbol && c.view) args.push(`view=${quote(c.view)}`);
  return `${id} = ${kind}(${args.join(', ')})`;
}
const fence = (f, pad) => {
  const ticks = '`'.repeat(Math.max(3, ...[...f.text.matchAll(/`{3,}/g)].map((m) => m[0].length + 1)));
  return [`${pad}${ticks}${f.lang} ${f.target}`, ...String(f.text).replace(/\r\n?/g, '\n').replace(/\s+$/, '').split('\n').map((l) => (l.trim() ? pad + l : '')), `${pad}${ticks}`];
};

/** One scenario: `scenario(label='Sombra', values={G: 50, ctrl: 'pi'}, tStop=0.2)`. */
export const scenarioCall = (s) => `scenario(label=${quote(String(s.label ?? s.name).replace(/\s*\n\s*/g, ' '))}, values={${Object.entries(s.values ?? {}).map(([k, v]) => `${k}: ${literalText(v)}`).join(', ')}}${['tStop', 'dt', 'decimation'].filter((k) => s[k] !== undefined).map((k) => `, ${k}=${num(s[k])}`).join('')}${s.disabled?.length ? `, disabled=[${s.disabled.map(quote).join(', ')}]` : ''}${s.save ? ', save=true' : ''}${s.shows?.length ? `, shows=[${s.shows.map(quote).join(', ')}]` : ''}${s.commands?.length ? `, commands=[${s.commands.map(([t, id, v]) => `${num(t)}, ${quote(id)}, ${num(v)}`).join('; ')}]` : ''})`;
/** `eevl(version='1.0.0', date='2026-12-23')`, or '' when nothing was recorded. */
export const testedCall = (t) => { const args = MODEL_LINES.tested.eevl.kw.filter((k) => typeof t?.[k] === 'string' && t[k]).map((k) => `${k}=${quote(t[k].replace(/\s*\n\s*/g, ' '))}`); return args.length ? `eevl(${args.join(', ')})` : ''; };
const PROVENANCE_KEYS = MODEL_LINES.provenance.source.kw;
/** `provenance = source(library=..., ...)`, or '' when there is none. */
export function provenanceLine(p) {
  const from = isObj(p) ? PROVENANCE_KEYS.filter((k) => typeof p[k] === 'string' && p[k]) : [];
  return from.length ? `provenance = source(${from.map((k) => `${k}=${quote(p[k].replace(/\s*\n\s*/g, ' '))}`).join(', ')})` : '';
}
export function modelLines(model, { key, isRoot, subs: outer, notes, depth }) {
  // a submodel's own library (`submodels` inside it) is written inside its block: the same scope, the inner name first
  const own = isObj(model.submodels) ? model.submodels : {}, subs = isRoot ? outer : { ...outer, ...own };
  const pad = '  '.repeat(depth), I = (n) => '  '.repeat(depth + n), L = [];
  const name = isRoot ? identOf(model.name || 'model') : key;
  L.push(`${pad}model ${name}`);
  for (const f of ['title', 'description']) { const t = textMap(model[f]); if (t) L.push(`${I(1)}${f} = text(${t})`); }
  for (const [f, text] of Object.entries(workLines(model.work))) if (text) L.push(`${I(1)}${f} = ${text}`);
  const works = (Array.isArray(model.references) ? model.references : []).filter((t) => typeof t === 'string' && t.trim());
  if (works.length) L.push(`${I(1)}references = works(${works.map((t) => quote(t.replace(/\s*\n\s*/g, ' '))).join(', ')})`);
  const from = provenanceLine(model.provenance);
  if (from) L.push(I(1) + from);
  const tested = testedCall(model.tested);
  if (tested) L.push(`${I(1)}tested = ${tested}`);
  const comps = readableNetlist(model, subs);
  const used = new Set(), ids = new Map(), portName = new Map();
  for (const c of comps) if (c.type === 'port') portName.set(c.id, identOf(c.params?.name ?? c.id, used));
  for (const c of comps) if (c.type !== 'port') {
    const id = IDENT.test(c.id) && !RESERVED.has(c.id) && !used.has(c.id) ? (used.add(c.id), c.id) : identOf(c.id, used);
    ids.set(c.id, id);
    if (id !== c.id) notes.push(`${name}: ${c.id} -> ${id}`);
  }
  const ports = comps.filter((c) => c.type === 'port');
  // a control that the text cannot say the same way is not written as something else: the export stops with the reason (the same ones the engine gives)
  { const old = legacyControlFields(model); if (old.length) throw new Error(`evlm: ${old.join(' e ')} não é mais campo do submodelo: use a porta de entrada com control = ${old[0]}`); const bad = controlConflicts(model)[0]; if (bad) throw new Error(`evlm: ${conflictText(bad)}`); }
  if (ports.length) {
    L.push(`${I(1)}ports`);
    for (const p of ports) {
      const kind = PORT_WORD[p.params?.portKind] ? p.params.portKind : 'e', pn = portName.get(p.id), net = p.ports[PORT_PIN[kind]];
      const set = portConductors(p.params);   // a grouped port (D12): `size=3, conductors='ABC'`
      const ctl = subControls(model), gate = kind === 'in' && ctl.enable?.port === p.params?.name ? ctl.enable : null;   // the enable pin of the subsystem (C8a): `enable(outputs=, states=)`
      const trig = kind === 'in' && ctl.trigger?.port === p.params?.name ? ctl.trigger : null;   // the trigger pin (C8b): `trigger(edge=, runAtStart=)`
      L.push(`${I(2)}${pn} = ${gate ? 'enable' : trig ? 'trigger' : PORT_WORD[kind]}(${[...(gate ? [`outputs=${gate.outputs ?? 'hold'}`, `states=${gate.states ?? 'hold'}`] : []), ...(trig ? [`edge=${trig.edge ?? 'rising'}`, ...(trig.runAtStart ? ['runAtStart=true'] : [])] : []), ...(set ? [`size=${set.length}`, `conductors=${quote(set)}`] : []), ...(net && net !== pn ? [`net=${net}`] : []), ...(model.portWhen?.[p.params?.name] ? [`when=${model.portWhen[p.params.name]}`] : [])].join(', ')})`);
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
      // what the parameter window needs, as the text had it (`structural` stays out: the loops it counts are already unrolled here)
      for (const w of ['min', 'max']) if (isObj(p) && typeof p[w] === 'number') extra.push(`${w}=${num(p[w])}`);
      if (isObj(p) && Array.isArray(p.choices) && p.choices.length) extra.push(`choices=[${p.choices.map(quote).join(', ')}]`);
      const names = isObj(p) && isObj(p.labels) ? Object.entries(p.labels).filter(([o]) => IDENT.test(o)) : [];
      if (names.length) extra.push(`labels={${names.map(([o, t]) => `${o}: ${typeof t === 'string' ? quote(t) : `text(${textMap(t)})`}`).join(', ')}}`);
      if (isObj(p) && Array.isArray(p.choices) && typeof p.role === 'string' && p.role) extra.push(`role=${quote(p.role)}`);
      if (isObj(p) && typeof p.group === 'string' && p.group) extra.push(`group=${quote(p.group)}`);
      if (isObj(p) && typeof p.when === 'string' && p.when) extra.push(`when=${p.when}`);
      if (isObj(p) && p.open === true) extra.push('open=true');
      L.push(`${I(2)}${k} = param(${[literalText(v), ...extra].join(', ')})`);
    }
    L.push(`${I(1)}end`);
  }
  const sts = Object.entries(model.states ?? {});
  if (sts.length) { L.push(`${I(1)}states`); for (const [k, e] of sts) L.push(`${I(2)}${k} = state(${exprText(e)})`); L.push(`${I(1)}end`); }
  if (isRoot && Array.isArray(model.scenarios) && model.scenarios.length) { L.push(`${I(1)}scenarios`); for (const s of model.scenarios) L.push(`${I(2)}${s.name} = ${scenarioCall(s)}`); L.push(`${I(1)}end`); }
  const prs = Array.isArray(model.probes) ? model.probes : [];
  if (prs.length) {
    const netRef = (n) => (/^[A-Za-z_]\w*\.[A-Za-z_]\w*$/.test(String(n)) ? String(n) : identOf(n));
    L.push(`${I(1)}probes`);
    for (const p of prs) L.push(`${I(2)}${identOf(p.name)} = probe(net=${netRef(p.at ?? p.net)}${Array.isArray(p.vars) && p.vars.length ? `, vars=[${p.vars.map(quote).join(', ')}]` : ''})`);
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
    for (const b of wiring?.blocks ?? []) { const n = identOf(b.id, drawn); ids.set(b.id, n); W.push(`${n} = ${blockValue({ ...b, position: b })}`); }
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
    for (const c of d.components ?? []) if (LABEL_TYPES.includes(c.type)) W.push(`${identOf(c.id, drawn)} = ${labelValue(c)}`);
    for (const c of d.components ?? []) if (isVisualBlock(c)) { const n = identOf(c.id, drawn); ids.set(c.id, n); W.push(`${n} = ${blockValue(c)}`); }
    for (const j of d.junctions ?? []) W.push(`${identOf(j.id, drawn)} = ${junctionValue(j)}`);
    for (const w of d.wires ?? []) W.push(`${identOf(w.id, drawn)} = wire(${end(w.from)}, ${end(w.to)}${w.vertices?.length ? `, via=[${w.vertices.map((p) => `${num(p.x)} ${num(p.y)}`).join('; ')}]` : ''})`);
    if (W.length) { L.push(`${I(1)}wires`); L.push(...W.map((x) => I(2) + x)); L.push(`${I(1)}end`); }
    const textName = (m) => ids.get(m) ?? portName.get(m) ?? m;
    const D = (d.components ?? []).filter((c) => isDrawingType(c.type)).map((c) => drawingLine(c, identOf(c.id, drawn), textName));
    if (D.length) { L.push(`${I(1)}drawings`); L.push(...D.map((x) => I(2) + x)); L.push(`${I(1)}end`); }
  }
  const ext = model.external ?? {}, sepLine = model.sep && (model.sep.analyses?.length || model.sep.representations?.length) ? `sep = sep_profile(analyses=${quote((model.sep.analyses ?? []).join(' '))}, representations=${quote((model.sep.representations ?? []).join(' '))})` : '';
  if (isObj(ext) && (sepLine || (ext.ports ?? []).length || ['label', 'width', 'height', 'drawings', 'icon', 'single'].some((k) => ext.symbol?.[k]))) {
    L.push(`${I(1)}external`);
    const box = [...['width', 'height'].filter((k) => ext.symbol?.[k]).map((k) => `${k}=${num(ext.symbol[k])}`), ...(ext.symbol?.label ? [`label=${quote(ext.symbol.label)}`] : [])];
    if (box.length) L.push(`${I(2)}symbol = box(${box.join(', ')})`);
    if (ext.symbol?.icon) L.push(`${I(2)}icon = box(width=${num(ext.symbol.icon.width)}, height=${num(ext.symbol.icon.height)})`);
    if (isObj(ext.symbol?.single)) { const s1 = ext.symbol.single; L.push(`${I(2)}single = box(${[...['width', 'height'].filter((k) => s1[k]).map((k) => `${k}=${num(s1[k])}`), ...(s1.label ? [`label=${quote(s1.label)}`] : [])].join(', ')})`); }   // the one-line frame (D13)
    for (const p of ext.ports ?? []) if (SIDE_WORD[p.side]) L.push(`${I(2)}${identOf(p.id)} = pin(side=${SIDE_WORD[p.side]}${Number.isInteger(p.order) ? `, order=${p.order + 1}` : ''}${Number.isFinite(p.at) ? `, ${p.side === 'l' || p.side === 'r' ? 'y' : 'x'}=${p.at}` : ''})`);
    for (const c of ext.symbol?.drawings ?? []) L.push(I(2) + drawingLine(c, identOf(c.id), undefined, { symbol: true }));
    if (sepLine) L.push(I(2) + sepLine);
    L.push(`${I(1)}end`);
  }
  for (const w of ['init', 'functions', 'post']) { const t = String(model.scripts?.[w] ?? ''); if (t.trim()) fences.push({ lang: 'evls', target: w, text: t }); }
  if (isRoot) for (const [name, data] of Object.entries(model.files ?? {})) fences.push({ lang: 'csv', target: `file=${name}`, text: tableText(data) });
  for (const f of fences) { L.push(''); L.push(...fence(f, I(1))); }
  for (const [k, s] of Object.entries(isRoot ? subs : own)) { L.push(''); L.push(...modelLines(s, { key: k, isRoot: false, subs, notes, depth: depth + 1 })); }
  L.push(`${pad}end`);
  return L;
}

/** FastSim model -> .evlm text. Returns {text, notes} (`notes`: names changed to fit the language). */
export function printEvlmModel(model) {
  const notes = [];
  const subs = isObj(model.submodels) ? model.submodels : {};
  const raw = ['evlm 1', ...modelLines(model, { key: null, isRoot: true, subs, notes, depth: 0 })].join('\n') + '\n';
  const f = formatEvlm(raw);
  if (f.errors.length) throw new Error(`evlm: ${f.errors[0].message} (linha ${f.errors[0].line})`);
  return { text: f.text, notes };
}
