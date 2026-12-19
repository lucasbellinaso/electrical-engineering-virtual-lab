/**
 * The .evlm compiler for the Fast Sim (docs/evlm/PLANO.md, PR 6c): IR -> Fast Sim model, with no drawing.
 *
 *   compileEvlm(text, {lang, values, engine}) -> {ok, ir, model, sources, ids, placeholders, problems, canSimulate}
 *   compileIr(ir, {lang, engine}) -> {model, sources, ids, placeholders, engine}
 *   classifyChange(before, after) -> {kind: 'none'|'graphic'|'numeric'|'structural', numeric: [...]}
 *
 * One path for the editor, the text and the AI: the editor's view (fastsim-view.js) adds only the drawing (layout, wires, drawings) to what
 * this module gives, and Simulate, the command line and the AI tools run what it gives. The module knows nothing of the page or of the
 * drawing: the engine's own knowledge (its component descriptors, its port rules, its literals) comes in as `engine`
 * (fastsim-engine.js gives the Fast Sim's).
 *
 * What the Fast Sim does not run yet is one list, ENGINE_LIMITS: each case is drawn as a box with the pins of its line and stops Simulate
 * with E116 and the line (library instances, bus, c_function, blackbox, enable and trigger ports, phasor ports, physical ports with
 * size > 1, system, analysis). An unknown type stops Simulate too.
 * @module evlm/compile-fastsim
 */
import { expandEvlm } from './expand.js';

/** What the Fast Sim does not run yet: the kinds of E116 this compiler gives, each with its message. */
export const ENGINE_LIMITS = Object.freeze(['library', 'language', 'unknown', 'phasor', 'size', 'port', 'system', 'analysis']);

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
function literalOf(E, entry) {
  if (entry.value !== undefined) return entry.value;
  try { return E.parseLiteral(entry.expr); } catch { return entry.expr; }
}
/** Engine value of a component parameter from its IR entry, by the descriptor's type: the expression as written, not its value. */
function engineParam(E, spec, name, entry) {
  if (entry.items) return entry.items.map((x) => x.expr).join(', ');
  if (spec.type === 'boolean') return entry.value === true || entry.value === 1 || entry.expr === 'true';
  if (spec.type === 'integer') return typeof entry.value === 'number' ? entry.value : entry.expr;
  if (spec.type === 'enum') return String(entry.value ?? entry.expr);
  if (E.stringParams.has(name)) return String(entry.value ?? entry.expr);
  return /^'.*'$/s.test(entry.expr) ? String(entry.value) : entry.expr;
}

class Compiler {
  constructor(lang, E) { Object.assign(this, { lang, E, engine: [], placeholders: {} }); }
  block(source, kind, params) { this.engine.push({ code: 'E116', line: source?.line ?? 1, col: 1, kind, params, message: say(this.lang, kind, params), source }); }

  /** A box with the pins of a line the Fast Sim cannot draw or run: an empty submodel, so the diagram keeps it and its wires. */
  placeholder(c, taken, nets) {
    let key = `evlm_${String(c.name).replace(/[^A-Za-z0-9_]+/g, '_')}`.replace(/_+$/, '');
    if (!this.E.keyRe.test(key)) key = 'evlm_block';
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
    return { key, model: { format: this.E.format, version: 1, name: key, title: {}, description: {}, constants: {}, parameters: {}, states: {},
      scripts: { init: '', functions: '', post: '' }, simulation: {}, netlist: { components: ports }, external: { ports: [], symbol: { label: String(c.type) } }, submodels: {} } };
  }

  model(m, subsOut, taken) {
    const out = { format: this.E.format, version: 1, name: m.name, title: m.title ?? {}, description: m.description ?? {} };
    const sources = {}, ids = {};
    // editor ids are plain names: an instance of an array, S(2), is drawn as S_2 (ids maps the editor id back to the name in the text)
    const used = new Set(m.components.map((c) => c.name).filter((n) => this.E.keyRe.test(n)));
    const eid = (name) => {
      if (this.E.keyRe.test(name)) return name;
      let base = String(name).replace(/[^A-Za-z0-9_]+/g, '_').replace(/_+$/, '');
      if (!/^[A-Za-z]/.test(base)) base = `c${base}`;
      let id = base;
      while (used.has(id)) id += '_';
      used.add(id);
      ids[id] = name;
      return id;
    };
    const idOfName = new Map(m.components.map((c) => [c.name, eid(c.name)]));
    out.constants = Object.fromEntries(Object.entries(m.constants).map(([k, e]) => [k, literalOf(this.E, e)]));
    out.parameters = Object.fromEntries(Object.entries(m.parameters).map(([k, p]) => [k, { value: literalOf(this.E, p), ...(p.unit ? { unit: p.unit } : {}), ...(p.label ? { description: p.label } : {}) }]));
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
        comps.push({ id, type: this.E.subTypeName(c.type), params: Object.fromEntries(Object.entries(c.params).map(([k, e]) => [k, SUB_INSTANCE_ARGS.includes(k) ? Number(e.value ?? e.expr) : e.value !== undefined && typeof e.value !== 'string' ? e.expr : String(e.value ?? e.expr)])), ports });
        continue;
      }
      const desc = c.origin === 'catalog' ? this.E.types[c.type] : null;
      if (!desc) {
        this.block(c.source, c.origin === 'library' ? 'library' : c.origin === 'language' ? 'language' : 'unknown', { name: c.name, type: c.type });
        const ph = this.placeholder(c, taken, m.nets);
        subsOut[ph.key] = ph.model;
        comps.push({ id, type: this.E.subTypeName(ph.key), params: {}, ports });
        continue;
      }
      const params = {};
      for (const [k, e] of Object.entries(c.params)) if (desc.params?.[k]) params[k] = engineParam(this.E, desc.params[k], k, e);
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
    out.submodels = {};
    return { model: out, sources, ids, idOf, portKinds };
  }
}


/**
 * The Fast Sim model of an IR, in netlist form, with no drawing: `{model, sources, ids, placeholders, engine, levels}`. `sources[model][id]`
 * is where each component and port was written, `ids[model][editorId]` the name in the text of an editor id (S(2) is S_2), `levels[model]`
 * what the view needs to add the drawing of that level (idOf, portKinds).
 */
export function compileIr(ir, { lang = 'pt-BR', engine } = {}) {
  if (!engine) throw new Error('evlm: compileIr needs the engine (fastsim-engine.js)');
  const b = new Compiler(lang, engine), subs = {}, taken = new Set(Object.keys(ir.models)), sources = {}, ids = {}, levels = {};
  const root = b.model(ir.models[ir.root], subs, taken);
  sources[ir.root] = root.sources; ids[ir.root] = root.ids; levels[ir.root] = { model: root.model, idOf: root.idOf, portKinds: root.portKinds };
  for (const [k, m] of Object.entries(ir.models)) {
    if (k === ir.root) continue;
    const s = b.model(m, subs, taken);
    s.model.name = k; subs[k] = s.model; sources[k] = s.sources; ids[k] = s.ids; levels[k] = { model: s.model, idOf: s.idOf, portKinds: s.portKinds };
  }
  root.model.submodels = subs;
  const top = ir.models[ir.root];
  if (top.system) b.block(null, 'system', {});
  if (top.analysis) b.block(null, 'analysis', {});
  return { model: root.model, sources, ids, placeholders: b.placeholders, engine: b.engine, levels };
}

/**
 * An .evlm text compiled for the Fast Sim: `{ok, ir, model, sources, ids, placeholders, problems: {syntax, validation, engine},
 * canSimulate, levels}`. With a syntax error there is no IR and no model. `canSimulate` is false with a meaning error, a line the Fast
 * Sim does not run yet or a reserved section.
 */
export function compileEvlm(text, { lang = 'pt-BR', values, engine } = {}) {
  const x = expandEvlm(String(text), { lang, engine: { portSpecs: engine.portSpecs, optionalPorts: engine.optionalPorts }, values, tolerant: true });
  const syntax = x.issues.filter((i) => i.code === 'E113');
  if (!x.ir) return { ok: false, ir: null, model: null, sources: {}, ids: {}, placeholders: {}, levels: {}, problems: { syntax: syntax.length ? syntax : x.errors, validation: [], engine: [] }, canSimulate: false };
  const validation = x.issues.filter((i) => i.code !== 'E113');
  const c = compileIr(x.ir, { lang, engine });
  const errors = validation.filter((i) => i.severity === 'error' && i.code !== 'E114');
  return {
    ok: !errors.length, ir: x.ir, model: c.model, sources: c.sources, ids: c.ids, placeholders: c.placeholders, levels: c.levels,
    problems: { syntax: [], validation, engine: c.engine }, canSimulate: !errors.length && !c.engine.length && !x.ir.reserved,
  };
}

/* ------------------------------------------------- kinds of change ------------------------------------------------- */
/** What only draws: positions, wires and drawings, and the lines and characters where things were written. */
const GRAPHIC_KEYS = new Set(['layout', 'wires', 'drawings', 'source', 'span', 'line']);
/** What a number of the run can change without another structure: values of parameters and constants, and the settings of a run. */
const NUMERIC_KEYS = new Set(['value', 'values']);
const strip = (x, keys) => JSON.stringify(x, (k, v) => (keys.has(k) ? undefined : v));
/** Values that change in place: [{model, path, from, to}], where path is like ['parameters', 'R'] or ['components', 'C1', 'C']. */
function numericChanges(a, b) {
  const out = [];
  for (const [name, m] of Object.entries(b.models)) {
    const p = a.models[name];
    if (!p) continue;
    for (const [k, e] of Object.entries(m.parameters ?? {})) if (JSON.stringify(e.value) !== JSON.stringify(p.parameters?.[k]?.value)) out.push({ model: name, path: ['parameters', k], from: p.parameters?.[k]?.value, to: e.value });
    for (const [k, e] of Object.entries(m.constants ?? {})) if (JSON.stringify(e.value) !== JSON.stringify(p.constants?.[k]?.value)) out.push({ model: name, path: ['constants', k], from: p.constants?.[k]?.value, to: e.value });
    for (const c of m.components ?? []) {
      const q = p.components?.find((x) => x.name === c.name);
      for (const [k, e] of Object.entries(c.params ?? {})) if (JSON.stringify(e?.value) !== JSON.stringify(q?.params?.[k]?.value)) out.push({ model: name, path: ['components', c.name, k], from: q?.params?.[k]?.value, to: e?.value });
    }
    if (JSON.stringify(m.simulation) !== JSON.stringify(p.simulation)) out.push({ model: name, path: ['simulation'], from: p.simulation, to: m.simulation });
  }
  return out;
}
/**
 * What changed between two IRs (`compileEvlm(...).ir`), for Simulate and parametric runs:
 *   - 'none': the same model;
 *   - 'graphic': only the drawing (positions, wires, drawings) or where things are written; nothing to compile again;
 *   - 'numeric': only values (parameters, constants, component arguments, run settings), with the same components, nets, expressions
 *     and code; `numeric` lists them, so the engine can update values, coefficients and matrices in place;
 *   - 'structural': anything else (components, nets, types, expressions, code, submodels, structural counts): compile again.
 */
export function classifyChange(before, after) {
  if (!before || !after) return { kind: 'structural', numeric: [] };
  if (strip(before, new Set()) === strip(after, new Set())) return { kind: 'none', numeric: [] };
  if (strip(before, GRAPHIC_KEYS) === strip(after, GRAPHIC_KEYS)) return { kind: 'graphic', numeric: [] };
  // the same structure: equal once values (and where things are written) are left out, and expressions equal where values are not literals
  const noValues = new Set([...GRAPHIC_KEYS, ...NUMERIC_KEYS, 'expr', 'simulation']);
  if (strip(before, noValues) !== strip(after, noValues)) return { kind: 'structural', numeric: [] };
  // an expression that changed only as a literal (R = 10 to R = 12) is a value; one that changed its form (R = Rb to R = 2*Rb) is structure
  const literal = (e) => e === undefined || /^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$/.test(e) || /^\s*\[[\d\s.,;eE+-]*\]\s*$/.test(e) || /^\s*'.*'\s*$/.test(e) || /^(true|false)$/.test(e);
  const exprs = (ir) => { const out = []; JSON.stringify(ir, (k, v) => { if (GRAPHIC_KEYS.has(k)) return undefined; if (k === 'expr' && typeof v === 'string' && !literal(v)) out.push(v); return v; }); return out.join('\u0000'); };
  if (exprs(before) !== exprs(after)) return { kind: 'structural', numeric: [] };
  return { kind: 'numeric', numeric: numericChanges(before, after) };
}
