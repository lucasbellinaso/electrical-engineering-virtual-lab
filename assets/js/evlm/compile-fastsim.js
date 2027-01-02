/**
 * The .evlm compiler for the FastSim (docs/evlm/PLANO.md, PR 6c): IR -> FastSim model, with no drawing.
 *
 *   compileEvlm(text, {lang, values, engine}) -> {ok, ir, model, sources, ids, placeholders, problems, canSimulate}
 *   compileIr(ir, {lang, engine}) -> {model, sources, ids, placeholders, engine}
 *   classifyChange(before, after) -> {kind: 'none'|'graphic'|'numeric'|'structural', numeric: [...]}
 *
 * One path for the editor, the text and the AI: the editor's view (fastsim-view.js) adds only the drawing (layout, wires, drawings) to what
 * this module gives, and Simulate, the command line and the AI tools run what it gives. The module knows nothing of the page or of the
 * drawing: the engine's own knowledge (its component descriptors, its port rules, its literals) comes in as `engine`
 * (fastsim-engine.js gives the FastSim's).
 *
 * What the FastSim does not run yet is one list, ENGINE_LIMITS: each case is drawn as a box with the pins of its line and stops Simulate
 * with E116 and the line (library instances, bus, c_function, blackbox, a second enable or trigger port, phasor ports, physical ports with
 * size > 1, system, analysis). An unknown type stops Simulate too.
 * @module evlm/compile-fastsim
 */
import { expandEvlm } from './expand.js';
import { component } from './catalog.js';
import { REFERENCE_NETS } from './language.js';
import { checkSignalNames } from './checks.js';

/** What the FastSim does not run yet: the kinds of E116 this compiler gives, each with its message. */
export const ENGINE_LIMITS = Object.freeze(['library', 'language', 'unknown', 'phasor', 'size', 'port', 'system', 'analysis']);

const PORT_KIND = { e: 'e', m: 'm', th: 'th', in: 'in', out: 'out' };
/** Pin of a port component by its kind (port_in writes `y` inside the model, port_out reads `u`). */
const PORT_PIN = { e: 'p', m: 'p', th: 'p', in: 'y', out: 'u' };
const SIDE_CODE = { left: 'l', right: 'r', top: 't', bottom: 'b' };
const SUB_INSTANCE_ARGS = ['symbolCols', 'symbolRows'];
/** How a pin the FastSim cannot see is drawn on a placeholder: physical pins keep their domain (a phasor pin is drawn electrical). */
const DRAW_KIND = { e: 'e', m: 'm', th: 'th', ph: 'e', in: 'in', out: 'out', '?': 'in' };

const MESSAGES = {
  'pt-BR': {
    library: '{name}: bibliotecas ainda não são simuladas pelo FastSim ({type}).', language: '{name}: {type} ainda não é simulado pelo FastSim.',
    unknown: '{name}: {type} não pôde ser lido; corrija a linha para simular.', phasor: 'porta {name}: o domínio fasorial ainda não é simulado pelo FastSim.',
    size: 'porta {name}: size={size} ainda não é simulado pelo FastSim.', port: 'porta {name}: {kind} ainda não é simulada pelo FastSim.',
    system: 'system (domínio fasorial) ainda não é lido pelo FastSim.', analysis: 'analysis ainda não é lida pelo FastSim.',
  },
  en: {
    library: '{name}: libraries are not simulated by the FastSim yet ({type}).', language: '{name}: {type} is not simulated by the FastSim yet.',
    unknown: '{name}: {type} could not be read; fix the line to simulate.', phasor: 'port {name}: the phasor domain is not simulated by the FastSim yet.',
    size: 'port {name}: size={size} is not simulated by the FastSim yet.', port: 'port {name}: {kind} is not simulated by the FastSim yet.',
    system: 'system (phasor domain) is not read by the FastSim yet.', analysis: 'analysis is not read by the FastSim yet.',
  },
  es: {
    library: '{name}: las bibliotecas todavía no se simulan en el FastSim ({type}).', language: '{name}: {type} todavía no se simula en el FastSim.',
    unknown: '{name}: {type} no se pudo leer; corrija la línea para simular.', phasor: 'puerto {name}: el dominio fasorial todavía no se simula en el FastSim.',
    size: 'puerto {name}: size={size} todavía no se simula en el FastSim.', port: 'puerto {name}: {kind} todavía no se simula en el FastSim.',
    system: 'system (dominio fasorial) todavía no lo lee el FastSim.', analysis: 'analysis todavía no la lee el FastSim.',
  },
};
const say = (lang, kind, params) => (MESSAGES[lang] ?? MESSAGES.en)[kind].replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));

/** Literal value of an IR entry for parameters and constants: number, matrix, true/false or text; an expression stays text. */
/** A text written in quotes stays an expression in quotes ('srf'): the run evaluates a parameter's value, and a bare srf would be a name. */
const quotedText = (entry) => typeof entry?.value === 'string' && typeof entry.expr === 'string' && /^'.*'$/s.test(entry.expr.trim());
function literalOf(E, entry) {
  // the value, not the text as written: a value given for the run (compileEvlm `values`, a variant chosen by the AI or the command line)
  // replaces the default and keeps the quotes
  if (quotedText(entry)) return `'${entry.value.replace(/'/g, "''")}'`;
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

/** A text an instance passes on from a parameter of the model above (`tipo=t0`): its value, quoted; a word (`inherit`) or an expression stays as written. */
const textArg = (e) => (typeof e.value === 'string' && e.value !== e.expr && !['inherit', 'continuous'].includes(e.value) ? `'${e.value.replace(/'/g, "''")}'` : String(e.value ?? e.expr));
class Compiler {
  constructor(lang, E) { Object.assign(this, { lang, E, engine: [], placeholders: {} }); }
  block(source, kind, params) { this.engine.push({ code: 'E116', line: source?.line ?? 1, col: 1, kind, params, message: say(this.lang, kind, params), source }); }

  /** A box with the pins of a line the FastSim cannot draw or run: an empty submodel, so the diagram keeps it and its wires. */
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
    const out = { format: this.E.format, version: 1, name: m.name, title: m.title ?? {}, description: m.description ?? {}, ...(m.references ? { references: [...m.references] } : {}), ...(m.provenance ? { provenance: { ...m.provenance } } : {}), ...(m.tested ? { tested: { ...m.tested } } : {}), ...(m.work ? { work: structuredClone(m.work) } : {}) };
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
    // what the parameter window needs (docs/evlm/README.md, `parameters`): the control comes from the value, then range, choices, group, condition
    // um parâmetro de modelo já foi resolvido na elaboração (resolve-models.js): não vai para o init da simulação
    out.parameters = Object.fromEntries(Object.entries(m.parameters).filter(([, p]) => p.kind !== 'model').map(([k, p]) => [k, { value: literalOf(this.E, p), ...(p.unit ? { unit: p.unit } : {}), ...(p.label ? { description: p.label } : {}),
      ...(typeof p.min === 'number' ? { min: p.min } : {}), ...(typeof p.max === 'number' ? { max: p.max } : {}), ...(Array.isArray(p.choices) ? { choices: p.choices.map(String), ...(p.labels ? { labels: { ...p.labels } } : {}), ...(typeof p.role === 'string' ? { role: p.role } : {}) } : {}),
      ...(typeof p.group === 'string' && p.group ? { group: p.group } : {}), ...(typeof p.when === 'string' && p.when ? { when: p.when } : {}), ...(p.structural ? { structural: true } : {}), ...(p.open ? { open: true } : {}) }]));
    out.states = { ...m.states };
    if (m.scenarios) out.scenarios = structuredClone(m.scenarios);
    if (m.tables) out.files = { ...m.tables };
    // checks are read after the run (evlm/checks.js); an argument written as an expression goes as its text, evaluated in the run's workspace
    // `at`: a net a check or a probe reads, as a pin on it (a drawn model has no net names; for a check the runner records that pin with a hidden probe)
    const pinOfNet = (name) => {
      const head = name.split('.')[0];
      if (name.includes('.')) return idOfName.has(head) && idOfName.get(head) !== head ? `${idOfName.get(head)}.${name.slice(head.length + 1)}` : undefined;
      if (REFERENCE_NETS.includes(name)) return undefined;
      const ends = (m.nets?.[name]?.endpoints ?? []).filter((x) => x.component && x.pin), e = ends.find((x) => m.components.find((c) => c.name === x.component)?.origin === 'catalog') ?? ends[0];
      return e ? `${idOfName.get(e.component)}.${e.pin}` : undefined;
    };
    const pinOn = (name) => (!name.includes('.') && m.probes.some((p) => p.name === name) ? undefined : pinOfNet(name));   // a check of a probe reads the probe
    if (m.probes.length) out.probes = m.probes.map((p) => { const at = pinOfNet(p.net); return { name: p.name, net: p.net, ...(at ? { at } : {}), ...(p.vars ? { vars: p.vars } : {}) }; });
    if (m.checks?.length) {
      out.checks = m.checks.map(({ source, ...c }) => {
        const at = Object.fromEntries(checkSignalNames(c).map((n) => [n, pinOn(n)]).filter(([, v]) => v));
        return { ...mapValues(c, (v) => (isObj(v) && 'expr' in v ? v.expr : v)), ...(Object.keys(at).length ? { at } : {}), ...(source?.line ? { line: source.line } : {}) };
      });
    }
    const script = (t) => (t ? `${t.replace(/\s+$/, '')}\n` : '');
    out.scripts = { init: script(m.code.init), functions: script(m.code.functions), post: script(m.code.post) };
    if (m.simulation) { const { type, ...rest } = m.simulation; void type; out.simulation = rest; } else out.simulation = {};
    const comps = [];
    for (const c of m.components) {
      const id = idOfName.get(c.name);
      sources[id] = c.source;
      // a grouped pin (`bus=g`, a port with conductors) stays one pin on the bundle net `g`, as the grouped port of a native component (D12); the netlist joins `bus.A` with `g.A`, ... (fastsim/model.js)
      const ports = Object.fromEntries(Object.entries(c.pins).map(([p, x]) => [p, x.net]));
      if (c.origin === 'submodel') {
        comps.push({ id, type: this.E.subTypeName(c.type), params: Object.fromEntries(Object.entries(c.params).map(([k, e]) => [k, SUB_INSTANCE_ARGS.includes(k) ? Number(e.value ?? e.expr) : quotedText(e) || (e.value !== undefined && typeof e.value !== 'string') ? e.expr : textArg(e)])), ports });
        continue;
      }
      const desc = c.origin === 'catalog' ? this.E.types[c.type] : null;
      if (!desc) {
        if (!c.unresolved) this.block(c.source, c.origin === 'library' ? 'library' : c.origin === 'language' ? 'language' : 'unknown', { name: c.name, type: c.type });
        const ph = this.placeholder(c, taken, m.nets);
        subsOut[ph.key] = ph.model;
        comps.push({ id, type: this.E.subTypeName(ph.key), params: {}, ports });
        continue;
      }
      const params = {};
      for (const [k, e] of Object.entries(c.params)) if (desc.params?.[k]) params[k] = engineParam(this.E, desc.params[k], k, e);
      if (c.type === 'carrier' && ports.sync !== undefined) params.tickOut = true;   // `sync=tick` (C8c): the pin of the pulse at the start of each period
      if (c.fn) params.fn = c.fn;
      if (c.code !== undefined && desc.params?.cSource) params.cSource = c.code;
      // c_function: the main file is the fence of the block, the others are ```c Name file=x.h; `main='name.c'` names the main file (default main.c)
      if ((c.type === 'c_function' || c.type === 'sim_dsp') && (c.code !== undefined || c.codeFiles)) {
        const mainName = String(c.params?.cMain?.value ?? c.params?.cMain ?? params.cMain ?? 'main.c');
        params.cMain = mainName;
        params.cFiles = JSON.stringify(Object.fromEntries(Object.entries({ ...(c.codeFiles ?? {}), ...(c.code !== undefined ? { [mainName]: c.code } : {}) }).sort(([a], [b]) => (a < b ? -1 : 1))));
      }
      // inputs=[...] / outputs=[...] of programmable blocks -> numbered pins and counts (names in the code for Simple C)
      for (const [list, pre, count, names] of [['inputs', 'u', 'nin', 'inNames'], ['outputs', 'y', 'nout', 'outNames']]) {
        const items = c.lists?.[list];
        if (!items) continue;
        items.forEach((x, i) => { ports[`${pre}${i + 1}`] = x.net; });
        params[count] = desc.params?.[count]?.type === 'integer' ? items.length : String(items.length);
        if (desc.params?.[names] && items.every((x) => x.name)) params[names] = items.map((x) => x.name).join(', ');
      }
      // Simulated DSP: pwm=[ga, gb] are the gate nets of its PWM channels (pins g1, g2…) and pwmn=[gan, gbn] their complements (gn1…); the PWM channels are the last outputs of the program
      if (c.type === 'sim_dsp' && c.lists?.pwm) {
        const g = c.lists.pwm, dac = c.lists.outputs ?? [];
        g.forEach((x, i) => { ports[`g${i + 1}`] = x.net; });
        (c.lists.pwmn ?? []).forEach((x, i) => { ports[`gn${i + 1}`] = x.net; });
        params.npwm = desc.params?.npwm?.type === 'integer' ? g.length : String(g.length);
        params.nout = desc.params?.nout?.type === 'integer' ? dac.length + g.length : String(dac.length + g.length);
        if ([...dac, ...g].every((x) => x.name)) params.outNames = [...dac, ...g].map((x) => x.name).join(', ');
      }
      // parameters={Kp: Kp} of a Simple C block: the names the C code uses, with the expressions their values come from (in order)
      const named = c.params?.parameters;
      if ((c.type === 'simple_c' || c.type === 'c_function' || c.type === 'blackbox' || c.type === 'sim_dsp') && named && typeof named === 'object' && !Array.isArray(named) && Object.keys(named).length) {
        params.parNames = Object.keys(named).join(', ');
        params.args = Object.values(named).map((e) => (e?.expr !== undefined ? e.expr : String(e?.value ?? e))).join(', ');
      }
      const highest = (pre) => Math.max(0, ...Object.keys(ports).map((p) => new RegExp(`^${pre}(\\d+)$`).exec(p)).filter(Boolean).map((x) => Number(x[1])));
      if (['script', 'expression', 'simple_c', 'c_function', 'blackbox', 'sim_dsp', 'nlss'].includes(c.type)) {
        if (!('nin' in params) && highest('u')) params.nin = desc.params.nin?.type === 'integer' ? highest('u') : String(highest('u'));
        if (!('nout' in params) && highest('y')) params.nout = desc.params.nout?.type === 'integer' ? highest('y') : String(highest('y'));
      }
      if (params.Ts === 'inherit') params.Ts = '-1';
      comps.push({ id, type: c.type, params, ports });
    }
    // disabled=true: in the model, to be drawn and written, and out of the circuit that runs (toNetlist `live`)
    { const off = new Set(m.components.filter((c) => c.disabled).map((c) => idOfName.get(c.name))); for (const c of comps) if (off.has(c.id)) c.disabled = true; }
    // bypass=true: in the model, drawn and written; in the circuit that runs, the output is the input (toNetlist `live`)
    { const through = new Set(m.components.filter((c) => c.bypass).map((c) => idOfName.get(c.name))); for (const c of comps) if (through.has(c.id)) c.bypass = true; }
    { const of = new Map(m.components.filter((c) => c.group).map((c) => [idOfName.get(c.name), c.group])); for (const c of comps) if (of.has(c.id)) c.group = of.get(c.id); }
    const portKinds = {}, controls = {}, extra = {};
    for (const p of m.ports) {
      let kind = PORT_KIND[p.kind];
      if (p.kind === 'ph') { this.block(p.source, 'phasor', { name: p.name }); kind = 'e'; }
      else if (p.kind === 'enable' && !controls.enable) {   // runs while the pin is on (fastsim/model.js flattenModel); drawn and joined like an input, with its settings on the port (fastsim/sub-controls.js)
        kind = 'in';
        controls.enable = { control: 'enable', outputs: p.outputs ?? 'hold', states: p.states ?? 'hold' }; extra[p.name] = controls.enable;
      } else if (p.kind === 'trigger' && !controls.trigger) {   // runs once at each edge of the pin (fastsim/model.js flattenModel)
        kind = 'in';
        controls.trigger = { control: 'trigger', edge: p.edge ?? 'rising', ...(p.runAtStart === true || p.runAtStart === 'true' ? { runAtStart: true } : {}) }; extra[p.name] = controls.trigger;
      } else if (!kind) { this.block(p.source, 'port', { name: p.name, kind: p.kind }); kind = 'in'; }   // a second enable or trigger: drawn as an input
      else if (typeof p.size === 'number' && p.size > 1 && p.kind === 'e' && p.conductors && p.conductors.length === p.size) {
        // a grouped port with named conductors: one port component with `conductors` on the bundle net `hv` (D12); its conductors are the nets `hv.A`, ... (the names `hv.A` gives a pin inside the model)
        portKinds[p.name] = kind;
        sources[`PORT_${p.name}`] = p.source;
        comps.push({ id: `PORT_${p.name}`, type: 'port', params: { name: p.name, portKind: kind, conductors: [...p.conductors].join('') }, ports: { [PORT_PIN[kind]]: p.net } });
        continue;
      } else if (typeof p.size === 'number' && p.size > 1 && ['e', 'm', 'th'].includes(p.kind)) this.block(p.source, 'size', { name: p.name, size: p.size });
      portKinds[p.name] = kind;
      sources[`PORT_${p.name}`] = p.source;
      comps.push({ id: `PORT_${p.name}`, type: 'port', params: { name: p.name, portKind: kind, ...(extra[p.name] ?? {}) }, ports: { [PORT_PIN[kind]]: p.net } });
    }
    { const when = m.ports.filter((p) => p.when).flatMap((p) => Object.keys(portKinds).filter((n) => n === p.name || n.startsWith(`${p.name}.`)).map((n) => [n, p.when])); if (when.length) {
      out.portWhen = Object.fromEntries(when);
      // what the conditions may read that no field shows as written: a default that depends on other names (its value now is in the field), and the constants
      const depends = (e) => typeof e.expr === 'string' && !/^'(?:[^']|'')*'$/s.test(e.expr) && /[A-Za-z_]/.test(e.expr) && !['true', 'false', 'inherit', 'continuous'].includes(e.expr);
      const derived = [...Object.entries(m.parameters).filter(([, p]) => p.kind !== 'model' && depends(p)).map(([k, p]) => [k, { expr: p.expr, value: literalOf(this.E, p) }]), ...Object.entries(m.constants).map(([k, e]) => [k, { expr: e.expr }])];
      if (derived.length) out.portNames = Object.fromEntries(derived);
    } }
    const idOf = (n) => (n in portKinds ? `PORT_${n}` : idOfName.get(n) ?? n);
    // values in pu or % written in the field of an R, L or C of a SEP region member become SI here (the text and the drawing keep what was written)
    out.netlist = { components: comps };
    // a value in pu or % in the field of an R, L or C needs the region of its member to become SI when the model runs: the compiled model carries the regions (text names as ids)
    const regions = this.E.runRegions?.(comps, m.drawings, idOf) ?? [];
    if (regions.length) out.drawings = regions;
    const sym = this.E.symbolOf(m.external);
    out.external = { ports: [], symbol: sym.symbol };
    for (const e of m.external ?? []) {
      if (e.type === 'pin') {
        const side = SIDE_CODE[e.side] ?? 'l', at = sym.pins?.[e.name];   // `x=` / `y=`: the place along the side (px from the corner), when it is a good one
        out.external.ports.push({ id: e.name, side, ...(typeof e.order === 'number' ? { order: e.order - 1 } : {}), ...(at !== undefined ? { at } : {}) });
      }
    }
    // perfil SEP declarado (`sep = sep_profile(analyses="a b", representations="c d")` em `external`): as listas voltam como no editor
    const sep = (m.external ?? []).find((e) => e.type === 'sep_profile' && e.name === 'sep');
    if (sep) { const words = (v) => (typeof v === 'string' ? v.split(/\s+/).filter(Boolean) : []); out.sep = { analyses: words(sep.analyses), representations: words(sep.representations) }; }
    out.submodels = {};
    return { model: out, sources, ids, idOf, portKinds };
  }
}


/**
 * What the run needs beyond the submodels as the text defines them (flattenModel and runner.js read it; the editor and the file never do):
 * `versions`, the submodels built with other values than the defaults; `use`, which instance of which model (or version; '' is the root) takes
 * which version; `constants`, the expressions of the constants and of the default values that read a parameter, by submodel, calculated again where an instance changes one.
 */
function elaborationOf(ir, b, subs, taken, levels) {
  const constants = {}, derived = (m) => Object.fromEntries([...Object.entries(m.parameters), ...Object.entries(m.constants)].filter(([, e]) => e.derived).map(([k, e]) => [k, e.expr]));
  for (const [k, m] of Object.entries(ir.models)) { const d = derived(m); if (Object.keys(d).length) constants[k === ir.root ? '' : k] = d; }
  const versions = {}, use = {}, seen = b.engine.length;
  for (const [id, v] of Object.entries(ir.instances?.versions ?? {})) {
    const s = b.model(v.model, subs, taken);
    s.model.name = v.of; versions[id] = s.model; levels[id] = s;
  }
  // the same line of the text in several versions is one problem
  b.engine = b.engine.filter((p, i) => i < seen || !b.engine.slice(0, i).some((q) => q.kind === p.kind && q.line === p.line && q.message === p.message));
  for (const [owner, list] of Object.entries(ir.instances?.use ?? {})) use[owner === ir.root ? '' : owner] = Object.fromEntries(Object.entries(list).map(([name, id]) => [levels[owner].idOf(name), id]));
  return Object.keys(versions).length || Object.keys(constants).length ? { versions, use, constants } : null;
}
/**
 * The FastSim model of an IR, in netlist form, with no drawing: `{model, sources, ids, placeholders, engine, levels}`. `sources[model][id]`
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
  const elaboration = elaborationOf(ir, b, subs, taken, { [ir.root]: root, ...Object.fromEntries(Object.entries(levels).filter(([k]) => k !== ir.root)) });
  if (elaboration) root.model.elaboration = elaboration;
  const top = ir.models[ir.root];
  if (top.system) b.block(null, 'system', {});
  if (top.analysis) b.block(null, 'analysis', {});
  return { model: root.model, sources, ids, placeholders: b.placeholders, engine: b.engine, levels };
}

/**
 * An .evlm text compiled for the FastSim: `{ok, ir, model, sources, ids, placeholders, problems: {syntax, validation, engine},
 * canSimulate, levels}`. With a syntax error there is no IR and no model. `canSimulate` is false with a meaning error, a line the Fast
 * Sim does not run yet or a reserved section.
 */
/** `parts`: the components a scenario takes out of the circuit, as `outByScenario` reads them (validate.js). */
export function compileEvlm(text, { lang = 'pt-BR', values, engine, files = null, path = '', parts = null } = {}) {
  const x = expandEvlm(String(text), { lang, engine: { portSpecs: engine.portSpecs, optionalPorts: engine.optionalPorts, symbolOf: engine.symbolOf, groupsOf: engine.groupsOf, checkParams: engine.checkParams }, values, tolerant: true, files, path, parts });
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
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** Where something was written ({model, span, line, …}): the shape a `source` of the text has; a file's `source` is an address (a string). */
const isTextSource = (v) => isObj(v) && Array.isArray(v.span) && typeof v.model === 'string';
const dropAt = (o, keys) => { if (!isObj(o)) return o; const c = { ...o }; for (const k of keys) delete c[k]; if (isTextSource(o.source)) delete c.source; return c; };
const mapValues = (o, f) => (isObj(o) ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v, k)])) : o);
/**
 * What a model means, without how it is drawn or where it is written, taken off by its place in the IR and not by the name of a key:
 * the `layout`, `wires` and `drawings` of each model, and the position in the text (`source` of the text, `line`) of components, ports,
 * parameters and constants. Everything else stays, an external file's `source` (its address) and any name a person chose included.
 */
function meaning(ir) {
  const of = (m) => {
    const { layout, wires, drawings, tested, work, scenarios, ...rest } = m;   // the record of a test, who made it and the scenarios are not the model that runs
    void layout; void wires; void drawings; void tested; void work; void scenarios;
    return {
      ...rest,
      parameters: mapValues(m.parameters, (e) => dropAt(e, [])),
      constants: mapValues(m.constants, (e) => dropAt(e, [])),
      ...(m.checks ? { checks: m.checks.map((x) => dropAt(x, [])) } : {}),
      ports: (m.ports ?? []).map((x) => dropAt(x, ['line'])),
      components: (m.components ?? []).map((c) => { const { group, ...x } = dropAt(c, ['line']); void group; return x; }),
    };
  };
  const models = mapValues(ir.models, of), instances = ir.instances && { ...ir.instances, versions: mapValues(ir.instances.versions, (v) => ({ ...v, model: of(v.model) })) };
  return { ...ir, models, ...(instances ? { instances } : {}) };
}
/** A value's shape: a scalar, or the size of a vector or a matrix (a change of shape changes coefficient matrices: structure). */
const shapeOf = (v) => (Array.isArray(v) ? [v.length, ...(Array.isArray(v[0]) ? [v[0].length] : [])].join('x') : typeof v);
const literalExpr = (e) => e === undefined || /^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$/.test(e) || /^\s*\[[\d\s.,;eE+-]*\]\s*$/.test(e);
/** Run settings a value change may take in place; any other setting (step, method, recording…) builds the run again. */
const NUMERIC_SIMULATION = new Set(['tStop']);
/**
 * What changed between two IRs (`compileEvlm(...).ir`), for Simulate and parametric runs:
 *   - 'none': the same model;
 *   - 'graphic': only the drawing (positions, wires, drawings) or where things are written; nothing to compile again;
 *   - 'numeric': only numbers that take values in place: a parameter or constant that is not structural, keeps its shape and is written
 *     as a literal (or keeps its expression, its value following what it uses), a component's numeric argument likewise, the end time;
 *     `numeric` lists them ({model, path, from, to});
 *   - 'structural': anything else, and anything in doubt: components, nets, pins, types, expressions, code, files, a structural
 *     parameter, a vector or matrix that changes size, an integer, choice or text argument (port counts, sizes, modes), other settings.
 */
export function classifyChange(before, after) {
  const structural = { kind: 'structural', numeric: [] };
  if (!before || !after) return structural;
  if (JSON.stringify(before) === JSON.stringify(after)) return { kind: 'none', numeric: [] };
  const A = meaning(before), B = meaning(after);
  if (JSON.stringify(A) === JSON.stringify(B)) return { kind: 'graphic', numeric: [] };
  const numeric = [];
  // with the numbers that may change in place taken out, the two must be the same; each number taken out is checked on its own
  const strip = (ir, other, record) => ({ ...ir, models: mapValues(ir.models, (m, name) => {
    const o = other.models[name];
    if (!o) return m;
    const take = (e, oe, path) => {
      if (!isObj(e) || !isObj(oe) || JSON.stringify(e.value) === JSON.stringify(oe.value)) return e;
      // a number written as a literal that changed, or the same expression whose value changed because what it uses changed
      const written = (literalExpr(e.expr) && literalExpr(oe.expr)) || (e.expr !== undefined && e.expr === oe.expr);
      const ok = written && !e.structural && !oe.structural && shapeOf(e.value) === shapeOf(oe.value) && typeof e.value !== 'string' && typeof e.value !== 'boolean';
      if (!ok) return e;
      if (record) numeric.push({ model: name, path, from: oe.value, to: e.value });
      const { value, expr, ...rest } = e; void value; void expr;
      return rest;
    };
    const comp = (c) => {
      const oc = o.components?.find((x) => x.name === c.name);
      if (!oc || oc.type !== c.type) return c;
      const spec = component(c.type);
      const params = mapValues(c.params, (e, k) => (spec?.params?.[k]?.kind === 'number' ? take(e, oc.params?.[k], ['components', c.name, k]) : e));
      return { ...c, params };
    };
    const sim = isObj(m.simulation) && isObj(o.simulation) ? Object.fromEntries(Object.entries(m.simulation).filter(([k, v]) => {
      if (!NUMERIC_SIMULATION.has(k) || JSON.stringify(v) === JSON.stringify(o.simulation[k]) || typeof v !== 'number' || typeof o.simulation[k] !== 'number') return true;
      if (record) numeric.push({ model: name, path: ['simulation', k], from: o.simulation[k], to: v });
      return false;
    })) : m.simulation;
    // checks and requirements are read after the run: an expression kept as written there only changes its result
    const results = (x, ox) => {
      if (Array.isArray(x)) return x.map((v, i) => results(v, ox?.[i]));
      if (!isObj(x)) return x;
      if (typeof x.expr === 'string' && x.expr === ox?.expr) { const { value, ok, ...rest } = x; void value; void ok; return mapValues(rest, (v, k) => results(v, ox?.[k])); }
      return mapValues(x, (v, k) => results(v, ox?.[k]));
    };
    return {
      ...m,
      checks: results(m.checks, o.checks),
      requirements: results(m.requirements, o.requirements),
      parameters: mapValues(m.parameters, (e, k) => take(e, o.parameters?.[k], ['parameters', k])),
      constants: mapValues(m.constants, (e, k) => take(e, o.constants?.[k], ['constants', k])),
      components: (m.components ?? []).map(comp),
      simulation: sim,
    };
  }) });
  const sb = strip(B, A, true), sa = strip(A, B, false);
  // a parameter's change reaches the components that use it: their resolved values are taken out the same way, so an equal remainder
  // means only those numbers changed
  if (JSON.stringify(sa) !== JSON.stringify(sb)) return structural;
  return { kind: 'numeric', numeric };
}
