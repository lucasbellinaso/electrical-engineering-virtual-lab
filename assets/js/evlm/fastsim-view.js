/**
 * The Fast Sim editor's view of an .evlm text (docs/evlm/README.md, "Texto e editor"; docs/evlm/PLANO.md, PR 6b.2).
 *
 *   evlmView(text, {lang, values, previous}) -> view
 *
 * The text is the document; the view is only what the editor draws. It comes from the IR (expand.js) and keeps, for every drawn item,
 * where it was written (`sources`), so the editor can write its changes back to those characters (PR 6b.3). It is never printed back.
 *
 * Revisions: every text the view is asked about is one revision of the document (`revision`, counted from `previous`). The tree, the IR,
 * the diagram and every span in `sources` belong to `drawnRevision`, the last revision that could be read, whose text is `drawnText`. The expanded view has its own
 * count, `viewRevision`, which also moves when only the values change (the view keeps its own copy of them, `values`) (N = 4 to N = 6, another variant): the topology can change with the
 * same text. A graphical edit carries the view revision it was made on and is refused when that is not the current one (spans and
 * instances of an older view point at the wrong things), and while the text has a syntax error the diagram can be zoomed, scrolled and
 * selected but not edited (`editable: false`).
 *
 * Errors come in three levels, and only the first stops the drawing:
 *   - syntax (E113): the view stays the last valid one (`stale: true`), so a half-typed line never erases the diagram;
 *   - meaning (validator errors): the model is still drawn and edited, with the problems listed;
 *   - engine (E116): what the Fast Sim does not simulate yet (library instances, bus, c_function, blackbox, enable, trigger, phasor ports,
 *     ports with size > 1, system, analysis) is drawn as a placeholder and only blocks Simulate (`canSimulate: false`).
 * @module evlm/fastsim-view
 */
import { expandEvlm } from './expand.js';
import { portSpecs, optionalPorts, parseLiteral, MODEL_FORMAT, STRING_PARAMS } from '../fastsim/model.js';
import { FASTSIM_MODEL_TYPES } from '../editor/domains/fastsim.js?v=1.1.183';
import { subTypeName, KEY_RE } from '../fastsim/submodel.js';
import { DRAWING_TYPE, DRAWING_NOTE_TYPE, canvasDrawingDescriptor, canvasNoteDescriptor } from '../editor/drawing.js?v=1.1.183';
import { mergeTextIntoModel } from '../fastsim/text-model.js?v=1.1.183';

const PORT_KIND = { e: 'e', m: 'm', th: 'th', in: 'in', out: 'out' };
/** Pin of a port component by its kind (port_in writes `y` inside the model, port_out reads `u`). */
const PORT_PIN = { e: 'p', m: 'p', th: 'p', in: 'y', out: 'u' };
const SIDE_CODE = { left: 'l', right: 'r', top: 't', bottom: 'b' };
const SUB_INSTANCE_ARGS = ['symbolCols', 'symbolRows'];
/** How a pin the Fast Sim cannot see is drawn on a placeholder: physical pins keep their domain (a phasor pin is drawn electrical). */
const DRAW_KIND = { e: 'e', m: 'm', th: 'th', ph: 'e', in: 'in', out: 'out', '?': 'in' };

const MESSAGES = {
  'pt-BR': {
    library: '{name}: bibliotecas ainda não são simuladas pelo Fast Sim ({type}).', language: '{name}: {type} ainda não é simulado pelo Fast Sim.',
    unknown: '{name}: {type} não pôde ser lido; corrija a linha para simular.', phasor: 'porta {name}: o domínio fasorial ainda não é simulado pelo Fast Sim.',
    size: 'porta {name}: size={size} ainda não é simulado pelo Fast Sim.', port: 'porta {name}: {kind} ainda não é simulada pelo Fast Sim.',
    system: 'system (domínio fasorial) ainda não é lido pelo Fast Sim.', analysis: 'analysis ainda não é lida pelo Fast Sim.',
  },
  en: {
    library: '{name}: libraries are not simulated by the Fast Sim yet ({type}).', language: '{name}: {type} is not simulated by the Fast Sim yet.',
    unknown: '{name}: {type} could not be read; fix the line to simulate.', phasor: 'port {name}: the phasor domain is not simulated by the Fast Sim yet.',
    size: 'port {name}: size={size} is not simulated by the Fast Sim yet.', port: 'port {name}: {kind} is not simulated by the Fast Sim yet.',
    system: 'system (phasor domain) is not read by the Fast Sim yet.', analysis: 'analysis is not read by the Fast Sim yet.',
  },
  es: {
    library: '{name}: las bibliotecas todavía no se simulan en el Fast Sim ({type}).', language: '{name}: {type} todavía no se simula en el Fast Sim.',
    unknown: '{name}: {type} no se pudo leer; corrija la línea para simular.', phasor: 'puerto {name}: el dominio fasorial todavía no se simula en el Fast Sim.',
    size: 'puerto {name}: size={size} todavía no se simula en el Fast Sim.', port: 'puerto {name}: {kind} todavía no se simula en el Fast Sim.',
    system: 'system (dominio fasorial) todavía no lo lee el Fast Sim.', analysis: 'analysis todavía no la lee el Fast Sim.',
  },
};
const say = (lang, kind, params) => (MESSAGES[lang] ?? MESSAGES.en)[kind].replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));

/** Literal value of an IR entry for parameters and constants: number, matrix, true/false or text; an expression stays text. */
function literalOf(entry) {
  if (entry.value !== undefined) return entry.value;
  try { return parseLiteral(entry.expr); } catch { return entry.expr; }
}
/** Engine value of a component parameter from its IR entry, by the descriptor's type: the expression as written, not its value. */
function engineParam(spec, name, entry) {
  if (entry.items) return entry.items.map((x) => x.expr).join(', ');
  if (spec.type === 'boolean') return entry.value === true || entry.value === 1 || entry.expr === 'true';
  if (spec.type === 'integer') return typeof entry.value === 'number' ? entry.value : entry.expr;
  if (spec.type === 'enum') return String(entry.value ?? entry.expr);
  if (STRING_PARAMS.has(name)) return String(entry.value ?? entry.expr);
  return /^'.*'$/s.test(entry.expr) ? String(entry.value) : entry.expr;
}

class ViewBuilder {
  constructor(lang) { Object.assign(this, { lang, engine: [], placeholders: {} }); }
  block(source, kind, params) { this.engine.push({ code: 'E116', line: source?.line ?? 1, col: 1, kind, params, message: say(this.lang, kind, params), source }); }

  /** A box with the pins of a line the Fast Sim cannot draw or run: an empty submodel, so the diagram keeps it and its wires. */
  placeholder(c, taken, nets) {
    let key = `evlm_${String(c.name).replace(/[^A-Za-z0-9_]+/g, '_')}`.replace(/_+$/, '');
    if (!KEY_RE.test(key)) key = 'evlm_block';
    while (taken.has(key)) key += '_';
    taken.add(key);
    // a pin only a library knows (?) takes the domain of its net: physical if the net is, else the opposite of who drives it
    const guess = (net) => {
      const kinds = (nets[net]?.endpoints ?? []).map((e) => e.kind).filter((k) => k && k !== '?');
      return kinds.find((k) => ['e', 'm', 'th', 'ph'].includes(k)) ?? (kinds.includes('out') ? 'in' : kinds.includes('in') ? 'out' : 'in');
    };
    const ports = Object.entries(c.pins ?? {}).map(([pin, x]) => {
      const kind = DRAW_KIND[x.kind === '?' ? guess(x.net) : x.kind] ?? 'in';
      return { id: `PORT_${pin}`, type: 'port', params: { name: pin, portKind: kind }, ports: { [PORT_PIN[kind]]: pin } };
    });
    this.placeholders[key] = { component: c.name, type: c.type };
    return { key, model: { format: MODEL_FORMAT, version: 1, name: key, title: {}, description: {}, constants: {}, parameters: {}, states: {},
      scripts: { init: '', functions: '', post: '' }, simulation: {}, netlist: { components: ports }, external: { ports: [], symbol: { label: String(c.type) } }, submodels: {} } };
  }

  model(m, subsOut, taken) {
    const out = { format: MODEL_FORMAT, version: 1, name: m.name, title: m.title ?? {}, description: m.description ?? {} };
    const sources = {}, ids = {};
    // editor ids are plain names: an instance of an array, S(2), is drawn as S_2 (ids maps the editor id back to the name in the text)
    const used = new Set(m.components.map((c) => c.name).filter((n) => KEY_RE.test(n)));
    const eid = (name) => {
      if (KEY_RE.test(name)) return name;
      let base = String(name).replace(/[^A-Za-z0-9_]+/g, '_').replace(/_+$/, '');
      if (!/^[A-Za-z]/.test(base)) base = `c${base}`;
      let id = base;
      while (used.has(id)) id += '_';
      used.add(id);
      ids[id] = name;
      return id;
    };
    const idOfName = new Map(m.components.map((c) => [c.name, eid(c.name)]));
    out.constants = Object.fromEntries(Object.entries(m.constants).map(([k, e]) => [k, literalOf(e)]));
    out.parameters = Object.fromEntries(Object.entries(m.parameters).map(([k, p]) => [k, { value: literalOf(p), ...(p.unit ? { unit: p.unit } : {}), ...(p.label ? { description: p.label } : {}) }]));
    out.states = { ...m.states };
    if (m.probes.length) out.probes = m.probes.map((p) => ({ name: p.name, net: p.net, ...(p.vars ? { vars: p.vars } : {}) }));
    const script = (t) => (t ? `${t.replace(/\s+$/, '')}\n` : '');
    out.scripts = { init: script(m.code.init), functions: script(m.code.functions), post: script(m.code.post) };
    if (m.simulation) { const { type, ...rest } = m.simulation; void type; out.simulation = rest; } else out.simulation = {};
    const comps = [];
    for (const c of m.components) {
      const id = idOfName.get(c.name);
      sources[id] = c.source;
      const ports = Object.fromEntries(Object.entries(c.pins).map(([p, x]) => [p, x.net]));
      if (c.origin === 'submodel') {
        comps.push({ id, type: subTypeName(c.type), params: Object.fromEntries(Object.entries(c.params).map(([k, e]) => [k, SUB_INSTANCE_ARGS.includes(k) ? Number(e.value ?? e.expr) : e.value !== undefined && typeof e.value !== 'string' ? e.expr : String(e.value ?? e.expr)])), ports });
        continue;
      }
      const desc = c.origin === 'catalog' ? FASTSIM_MODEL_TYPES[c.type] : null;
      if (!desc) {
        this.block(c.source, c.origin === 'library' ? 'library' : c.origin === 'language' ? 'language' : 'unknown', { name: c.name, type: c.type });
        const ph = this.placeholder(c, taken, m.nets);
        subsOut[ph.key] = ph.model;
        comps.push({ id, type: subTypeName(ph.key), params: {}, ports });
        continue;
      }
      const params = {};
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
      const highest = (pre) => Math.max(0, ...Object.keys(ports).map((p) => new RegExp(`^${pre}(\\d+)$`).exec(p)).filter(Boolean).map((x) => Number(x[1])));
      if (['script', 'expression', 'simple_c', 'nlss'].includes(c.type)) {
        if (!('nin' in params) && highest('u')) params.nin = desc.params.nin?.type === 'integer' ? highest('u') : String(highest('u'));
        if (!('nout' in params) && highest('y')) params.nout = desc.params.nout?.type === 'integer' ? highest('y') : String(highest('y'));
      }
      if (params.Ts === 'inherit') params.Ts = '-1';
      comps.push({ id, type: c.type, params, ports });
    }
    const portKinds = {};
    for (const p of m.ports) {
      let kind = PORT_KIND[p.kind];
      if (p.kind === 'ph') { this.block(p.source, 'phasor', { name: p.name }); kind = 'e'; }
      else if (!kind) { this.block(p.source, 'port', { name: p.name, kind: p.kind }); kind = 'in'; }   // enable, trigger: drawn as an input
      else if (typeof p.size === 'number' && p.size > 1 && ['e', 'm', 'th'].includes(p.kind)) this.block(p.source, 'size', { name: p.name, size: p.size });
      portKinds[p.name] = kind;
      sources[`PORT_${p.name}`] = p.source;
      comps.push({ id: `PORT_${p.name}`, type: 'port', params: { name: p.name, portKind: kind }, ports: { [PORT_PIN[kind]]: p.net } });
    }
    out.netlist = { components: comps };
    out.external = { ports: [], symbol: {} };
    for (const e of m.external ?? []) {
      if (e.type === 'box' && e.name === 'symbol' && typeof e.label === 'string') out.external.symbol.label = e.label;
      if (e.type === 'pin') out.external.ports.push({ id: e.name, side: SIDE_CODE[e.side] ?? 'l', ...(typeof e.order === 'number' ? { order: e.order - 1 } : {}) });
    }
    const idOf = (n) => (n in portKinds ? `PORT_${n}` : idOfName.get(n) ?? n);
    if (m.layout) {
      out.layout = {};
      for (const [n, p] of Object.entries(m.layout)) { out.layout[idOf(n)] = { x: p.x ?? 0, y: p.y ?? 0, rotation: p.rot ?? 0, mirror: p.mirror === true }; sources[`layout:${idOf(n)}`] = p.source; }
    }
    if (m.wires) {
      const end = (e) => (!e ? null : e.component !== undefined ? { componentId: idOf(e.component), portId: e.pin } : e.junction !== undefined
        ? (e.junction in portKinds ? { componentId: `PORT_${e.junction}`, portId: PORT_PIN[portKinds[e.junction]] } : { junctionId: e.junction })
        : { point: e.point });
      for (const w of m.wires) sources[`wire:${w.name}`] = w.source;
      out.wiring = {
        labels: m.wires.filter((w) => w.type === 'net_label').map((w) => ({ id: w.name, type: 'label', name: String(w.label), x: w.x ?? 0, y: w.y ?? 0, rotation: w.rot ?? 0, mirror: w.mirror === true })),
        junctions: m.wires.filter((w) => w.type === 'junction').map((w) => ({ id: w.name, x: w.x ?? 0, y: w.y ?? 0 })),
        wires: m.wires.filter((w) => w.type === 'wire' && w.from && w.to).map((w) => ({ id: w.name, from: end(w.from), to: end(w.to), via: (w.via ?? []).map(([x, y]) => ({ x, y })) })),
      };
    }
    if (m.drawings) {
      out.drawings = m.drawings.map((x) => {
        sources[`drawing:${x.name}`] = x.source;
        const note = x.type === 'note', spec = (note ? canvasNoteDescriptor : canvasDrawingDescriptor).params;
        const params = Object.fromEntries(Object.entries(spec).map(([k, s]) => [k, s.default]));
        if (!note) params.kind = x.type;
        for (const [k, v] of Object.entries(x)) {
          if (['name', 'type', 'x', 'y', 'rot', 'mirror', 'source'].includes(k) || !(k in spec)) continue;
          params[k] = k === 'points' && Array.isArray(v) ? JSON.stringify(v.map(([px, py]) => ({ x: px, y: py }))) : Array.isArray(v) ? v.join('\n') : v;
        }
        return { id: x.name, type: note ? DRAWING_NOTE_TYPE : DRAWING_TYPE, domainId: 'fastsim', position: { x: x.x ?? 0, y: x.y ?? 0 }, rotation: x.rot ?? 0, mirror: x.mirror === true, params };
      });
    }
    out.submodels = {};
    return { model: out, sources, ids };
  }
}

/**
 * The editor's view of an .evlm text: `{text, stale, ok, ir, model, sources, problems: {syntax, validation, engine}, canSimulate, mode}`.
 * `model` is the Fast Sim model with its diagram (drawn from the stored `layout` and `wires`, or by the auto-layout); `sources[model][id]`
 * is where each component, port, layout line, wire (`wire:<name>`) and drawing (`drawing:<name>`) was written. With a syntax error the
 * view is `previous`, marked stale, with the new syntax problems; with no previous view, `model` is null.
 */
/** Throws when a graphical edit was made on another revision than the view's, or while the text cannot be read. */
export function checkRevision(view, viewRevision) {
  if (!view?.editable) throw new Error('evlm: the text has a syntax error; fix it before editing the diagram');
  if (viewRevision !== view.viewRevision || view.drawnRevision !== view.revision) throw new Error(`evlm: edit made on view revision ${viewRevision}, the view is at revision ${view.viewRevision}`);
}
const sameValues = (a, b) => JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});
/** A copy of the values of the run that the caller cannot change afterwards (vectors and matrices included). */
export const snapshotValues = (v) => (v === undefined || v === null ? v : Object.freeze(structuredClone(v)));

export function evlmView(text, { lang = 'pt-BR', values, previous = null, revision, merge = true } = {}) {
  values = snapshotValues(values);
  const rev = revision ?? (previous ? (previous.text === text ? previous.revision : previous.revision + 1) : 1);
  const viewRev = previous ? (previous.text === text && sameValues(previous.values, values) ? previous.viewRevision : previous.viewRevision + 1) : 1;
  const x = expandEvlm(text, { lang, engine: { portSpecs, optionalPorts }, values, tolerant: true });
  const syntax = x.issues.filter((i) => i.code === 'E113');
  if (!x.ir) {
    const empty = { syntax: [], validation: [], engine: [] };
    return { ...(previous ?? { ir: null, model: null, sources: {}, ids: {}, mode: null, drawnRevision: null }), text, values, revision: rev, viewRevision: viewRev, drawnText: previous?.drawnText ?? null, stale: true, editable: false, ok: false,
      problems: { ...(previous?.problems ?? empty), syntax: syntax.length ? syntax : x.errors }, canSimulate: false };
  }
  const validation = x.issues.filter((i) => i.code !== 'E113');
  const b = new ViewBuilder(lang), subs = {}, taken = new Set(Object.keys(x.ir.models)), sources = {}, ids = {};
  const root = b.model(x.ir.models[x.ir.root], subs, taken);
  sources[x.ir.root] = root.sources; ids[x.ir.root] = root.ids;
  for (const [k, m] of Object.entries(x.ir.models)) {
    if (k === x.ir.root) continue;
    const s = b.model(m, subs, taken);
    s.model.name = k; subs[k] = s.model; sources[k] = s.sources; ids[k] = s.ids;
  }
  root.model.submodels = subs;
  const top = x.ir.models[x.ir.root];
  if (top.system) b.block(null, 'system', {});
  if (top.analysis) b.block(null, 'analysis', {});
  const parsed = { ok: true, model: root.model, errors: [], warnings: [] };
  const merged = merge ? mergeTextIntoModel(previous?.model ?? null, parsed) : { model: root.model, mode: 'netlist', layout: null };
  const errors = validation.filter((i) => i.severity === 'error' && i.code !== 'E114');
  return {
    text, values, revision: rev, viewRevision: viewRev, drawnRevision: rev, drawnText: text, stale: false, editable: true, ok: !errors.length, ir: x.ir, model: merged.model, mode: merged.mode, layout: merged.layout, root: x.ir.root, sources, ids,
    placeholders: b.placeholders, problems: { syntax: [], validation, engine: b.engine }, canSimulate: !errors.length && !b.engine.length && !x.ir.reserved,
  };
}

/**
 * The Fast Sim model of an .evlm text in netlist form, with its `layout`, `wiring` and `drawings` (the form mergeTextIntoModel draws):
 * `{ok, model, errors, warnings}`. What the Fast Sim does not run yet (E116) is an error here, with its line, so a caller that simulates
 * the text never drops a line silently. The editor uses evlmView; this is for code that only reads or runs a text (tests, the examples).
 */
export function parseEvlmModel(text, { lang = 'pt-BR', values } = {}) {
  const v = evlmView(String(text), { lang, values, merge: false });
  const p = v.problems, errors = [...p.syntax, ...p.validation.filter((i) => i.severity === 'error'), ...p.engine];
  return { ok: !!v.model && !errors.length, model: v.model, errors, warnings: p.validation.filter((i) => i.severity !== 'error') };
}
