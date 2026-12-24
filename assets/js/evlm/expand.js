/**
 * Structural expansion of .evlm into a flat intermediate representation (IR) that does not depend on any simulator (docs/evlm/PLANO.md, PR 6).
 *
 *   expandEvlm(text, {lang, engine, values}) -> {ok, ir, errors, issues}
 *
 * The model is validated first (validate.js); with no error it is expanded:
 *   - `for` loops unrolled with the structural parameters (S(1), S(2), ... and nets sw(1), sw(2), ...);
 *   - `variants` replaced by the `case` of the parameter's value (its default, or `values`);
 *   - parameters and constants evaluated where they can be (expression kept as text, value when known);
 *   - every pin mapped to a net, every net listing its endpoints with the pin kind (e, m, th, in, out);
 *   - the sample period of each block resolved: continuous, discrete (with its value), inherited from its discrete sources, or triggered;
 *   - each instance that changes how its submodel is built gets its own version of it (`instances`, elaborateInstances);
 *   - library instances kept as references (the library is read in PR 14).
 * The IR is plain JSON: a simulator compiles it (the FastSim in PR 8), the editor draws from it, an AI can read it.
 * @module evlm/expand
 */
import { readWork } from './work.js';
import { parseSignalText } from './csv-table.js';
import { validateEvlm, validateMessage, scenarioLiteral, tryEval, namesOf, codeOf, conditionHolds, instanceHasPort } from './validate.js';
import { formatExpr } from './format.js';
import { canonicalSet, defaultConductors } from './conductors.js';
import { isDescriptorCall, descriptorFromCall, descriptorFromValue, canonicalDescriptor, externalDescriptor, withChoicePins } from './resolve-models.js';
import { component, portsOf } from './catalog.js';
import { SECTION_CALLS, NETLIST_EXTENSIONS, NETLIST_LANGUAGE_COMPONENTS, UNIVERSAL_ARGS, SUBMODEL_INSTANCE_ARGS, REFERENCE_NETS } from './language.js';

/** The texts of `'a'` or `['a', 'b']`; [] for anything else. */
const textsOf = (n) => (n?.type === 'string' ? [n.value] : n?.type === 'list' ? n.rows.flat().filter((x) => x.type === 'string').map((x) => x.value) : []).filter((t) => t.trim());
/** What each option is called: `labels={a: 'Two levels', b: text(pt_BR='...', en='...')}` -> {a: 'Two levels', b: {'pt-BR': ..., en: ...}}, or null. */
export function optionLabels(node) {
  if (node?.type !== 'map') return null;
  const out = {};
  for (const { key, value: v } of node.entries) {
    if (v.type === 'string') out[key] = v.value;
    else if (v.type === 'call' && v.callee === 'text') out[key] = Object.fromEntries(v.kwargs.filter((k) => k.value.type === 'string').map((k) => [k.name.replace('_', '-'), k.value.value]));
  }
  return out;
}
export const IR_FORMAT = 'evlm-ir';
export const IR_VERSION = 1;
const PHYSICAL = new Set(['e', 'm', 'th', 'ph']);
/** Domain of a net from the kinds of its pins: e, m, th, ph (phasor) or signal. */
const DOMAIN = { e: 'e', m: 'm', th: 'th', ph: 'ph', in: 'signal', out: 'signal' };
const plain = (n) => (n?.type === 'name' ? n.name : null);
/** Canonical conductor set of an `electrical(...)` port: the written `conductors` (any order), else 3 -> ABC and 4 -> ABCN; null when there is none or it is invalid (the validator reports it). */
function conductorsOf(call, size) {
  const k = call.kwargs.find((x) => x.name === 'conductors')?.value;
  if (k) { const c = k.type === 'string' ? canonicalSet(k.value) : { ok: false }; return c.ok ? c.set : null; }
  return typeof size === 'number' ? defaultConductors(size) : null;
}
const calls = (list) => list.filter((s) => s.type === 'statement' && s.value?.type === 'call');
const kwOf = (call, name) => call.kwargs.find((k) => k.name === name)?.value;
const json = (v) => (v === undefined || (typeof v === 'number' && !Number.isFinite(v)) ? undefined : v);

/** Replace loop variables by their values (a new tree; the original is untouched). */
function substitute(node, env) {
  if (!node || typeof node !== 'object' || !Object.keys(env).length) return node;
  if (Array.isArray(node)) return node.map((n) => substitute(n, env));
  if (node.type === 'name' && Object.hasOwn(env, node.name)) return { type: 'number', value: env[node.name], raw: String(env[node.name]), line: node.line, col: node.col };
  const out = { ...node };
  for (const k of ['args', 'left', 'right', 'value', 'rows', 'start', 'step', 'stop', 'object']) if (out[k] && typeof out[k] === 'object') out[k] = substitute(out[k], env);
  if (out.kwargs) out.kwargs = out.kwargs.map((a) => ({ ...a, value: substitute(a.value, env) }));
  if (out.entries) out.entries = out.entries.map((e) => ({ ...e, value: substitute(e.value, env) }));
  return out;
}
/** Literal JSON value of a constant expression (number, matrix as rows, true/false, text), or undefined. */
function valueOf(node, env) {
  if (!node) return undefined;
  if (node.type === 'string') return node.value;
  if (node.type === 'list') {
    const rows = node.rows.map((r) => r.map((x) => valueOf(x, env)));
    if (rows.flat().some((x) => typeof x !== 'number')) return undefined;
    return rows.length === 1 ? rows[0] : rows;
  }
  const v = tryEval(node, env);
  return typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string' ? json(v) : undefined;
}
const exprEntry = (node, env) => { const value = valueOf(node, env); return value === undefined ? { expr: formatExpr(node) } : { expr: formatExpr(node), value }; };

class ModelExpander {
  constructor(model, { lib, engine, values, top, lang, issues }) {
    Object.assign(this, { model, lib, engine, values: values ?? {}, top, lang, issues });
    this.errors = [];
  }
  warn(kind, line, params) {
    const code = codeOf(kind);
    this.issues.push({ code, kind, severity: 'warning', line: line ?? 1, col: 1, params, message: validateMessage(kind, params, this.lang) });
  }
  /** Items of the model with the variant cases chosen by the parameter values. */
  items() {
    const out = [], chosen = {};
    this.caseOf = new Map();   // statement -> the variants case it was written in ({param, value})
    const mark = (node, where) => {
      if (!node || typeof node !== 'object') return;
      if (node.type === 'statement' || node.type === 'fence') this.caseOf.set(node, where);
      for (const k of ['items', 'statements']) for (const x of node[k] ?? []) mark(x, where);
    };
    for (const it of this.model.items) {
      if (it.type !== 'variants') { out.push(it); continue; }
      const v = this.lookup(it.param);
      const c = it.cases.find((x) => (x.value.type === 'string' ? x.value.value : plain(x.value)) === v);
      chosen[it.param] = v;
      if (c) { c.items.forEach((x) => mark(x, { param: it.param, value: v })); out.push(...c.items); }
    }
    this.chosen = chosen;
    return out;
  }
  /** Does a constant read a parameter, directly or through another constant? Its value then depends on the instance. */
  readsParameter(node, seen = new Set()) {
    return [...namesOf(node)].some((n) => this.paramNodes.has(n) || (this.constNodes.has(n) && !seen.has(n) && this.readsParameter(this.constNodes.get(n).value.args[0], seen.add(n))));
  }
  section(items, name) { return items.filter((i) => i.type === 'section' && i.name === name).flatMap((s) => s.statements); }

  expand() {
    const m = this.model;
    // parameters and constants first: everything else is evaluated with them
    this.paramNodes = new Map(calls(m.items.filter((i) => i.type === 'section' && i.name === 'parameters').flatMap((s) => s.statements)).map((s) => [s.name, s]));
    this.constNodes = new Map(calls(m.items.filter((i) => i.type === 'section' && i.name === 'constants').flatMap((s) => s.statements)).map((s) => [s.name, s]));
    const cache = new Map(), busy = new Set();
    this.lookup = (name) => {
      if (Object.hasOwn(this.values, name)) return this.values[name];   // of the run (the root model) or of one instance (elaborateInstances)
      if (cache.has(name)) return cache.get(name);
      const s = this.paramNodes.get(name) ?? this.constNodes.get(name);
      if (!s?.value.args[0] || busy.has(name)) return undefined;
      busy.add(name);
      const a = s.value.args[0];
      const v = a.type === 'string' ? a.value : a.type === 'name' && (a.name === 'inherit' || a.name === 'continuous') ? a.name : a.type === 'list' ? valueOf(a, this.lookup) : tryEval(a, this.lookup);
      busy.delete(name);
      cache.set(name, v);
      return v;
    };
    const items = this.items();
    const ir = { name: m.name };
    if (Object.keys(this.chosen).length) ir.variants = this.chosen;
    for (const f of ['title', 'description']) {
      const t = m.items.find((i) => i.type === 'statement' && i.name === f)?.value;
      if (t?.type === 'call') ir[f] = Object.fromEntries(t.kwargs.filter((k) => k.value.type === 'string').map((k) => [k.name.replace('_', '-'), k.value.value]));
    }
    // de que biblioteca o modelo foi copiado: só informação, nenhum efeito na simulação
    const from = m.items.find((i) => i.type === 'statement' && i.name === 'provenance')?.value;
    if (from?.type === 'call') ir.provenance = Object.fromEntries(from.kwargs.filter((k) => k.value.type === 'string').map((k) => [k.name, k.value.value]));
    const tested = m.items.find((i) => i.type === 'statement' && i.name === 'tested')?.value;
    if (tested?.type === 'call') ir.tested = Object.fromEntries(tested.kwargs.filter((k) => k.value.type === 'string').map((k) => [k.name, k.value.value]));
    const works = m.items.find((i) => i.type === 'statement' && i.name === 'references')?.value, cited = works?.type === 'call' ? works.args.filter((a) => a.type === 'string' && a.value.trim()).map((a) => a.value) : [];
    if (cited.length) ir.references = cited;
    const work = readWork(m.items);
    if (work) ir.work = work;
    ir.parameters = {};
    for (const [name, s] of this.paramNodes) {
      const c = s.value, p = { expr: c.args[0] ? formatExpr(c.args[0]) : '' };
      if (isDescriptorCall(c.args[0])) {
        // parâmetro de modelo: o descritor padrão e o escolhido (o dado de fora, no modelo principal), em forma canônica
        const dflt = withChoicePins(descriptorFromCall(c.args[0]), c);
        const chosen = this.top && Object.hasOwn(this.values, name) ? withChoicePins(descriptorFromValue(this.values[name], c.args[0]), c) : dflt;
        p.kind = 'model';
        // IR: cada parâmetro interno como as outras expressões do IR, {expr, value?}; `descriptor` é o escolhido na forma de entrada
        // (valores literais com o seu tipo, {expr} para o resto), para quem chamou poder mandá-lo de volta sem mudar nada
        const entry = (n) => exprEntry(n, this.lookup);
        if (!dflt.error) p.model = canonicalDescriptor(dflt, entry);
        if (!chosen.error) { p.value = canonicalDescriptor(chosen, entry); p.descriptor = externalDescriptor(chosen, formatExpr); }
        const iface = kwOf(c, 'interface');
        if (iface?.type === 'name') p.interface = iface.name;
        const ch = kwOf(c, 'choices');
        if (ch?.type === 'list') p.choices = ch.rows.flat().filter(isDescriptorCall).map((x) => descriptorFromCall(x)).filter((x) => !x.error).map((x) => canonicalDescriptor(x, (n) => exprEntry(n, this.lookup)));
        for (const k of ['label', 'group']) { const x = kwOf(c, k); if (x?.type === 'string') p[k] = x.value; }
        p.source = this.source(s);
        ir.parameters[name] = p;
        continue;
      }
      const v = this.lookup(name);
      if (json(v) !== undefined) p.value = v;
      if (typeof v !== 'string' && this.readsParameter(s.value.args[0])) p.derived = true;   // `b = param(a)`: it follows the `a` of each instance
      for (const k of ['unit', 'label', 'group']) { const x = kwOf(c, k); if (x?.type === 'string') p[k] = x.value; }
      for (const k of ['min', 'max']) { const x = kwOf(c, k); if (x) Object.assign(p, { [k]: valueOf(x, this.lookup) ?? formatExpr(x) }); }
      const ch = kwOf(c, 'choices');
      if (ch?.type === 'list') p.choices = ch.rows.flat().map((x) => (x.type === 'string' ? x.value : formatExpr(x)));
      const names = optionLabels(kwOf(c, 'labels'));
      if (names) p.labels = names;
      const when = kwOf(c, 'when');
      if (when) p.when = formatExpr(when);
      for (const k of ['structural', 'open']) if (plain(kwOf(c, k)) === 'true') p[k] = true;
      p.source = this.source(s);
      ir.parameters[name] = p;
    }
    ir.constants = {};
    for (const [name, s] of this.constNodes) ir.constants[name] = { ...exprEntry(s.value.args[0], this.lookup), ...(this.readsParameter(s.value.args[0]) ? { derived: true } : {}), ...(kwOf(s.value, 'unit')?.type === 'string' ? { unit: kwOf(s.value, 'unit').value } : {}), source: this.source(s) };
    // ports
    ir.ports = [];
    for (const s of calls(this.section(items, 'ports'))) {
      const c = s.value, role = SECTION_CALLS.ports[c.callee]?.role;
      if (!role) continue;
      const port = { name: s.name, kind: role, net: plain(kwOf(c, 'net')) ?? s.name };
      const size = valueOf(kwOf(c, 'size'), this.lookup);
      if (typeof size === 'number') port.size = size;
      const cset = conductorsOf(c, size);
      if (cset) port.conductors = cset;
      for (const k of ['type', 'edge', 'outputs', 'states']) { const x = kwOf(c, k); if (x) port[k] = x.type === 'string' ? x.value : formatExpr(x); }
      if (role === 'ph') {
        const r = kwOf(c, 'representation');
        port.representation = r ? (r.type === 'string' ? r.value : r.type === 'name' ? r.name : formatExpr(r)) : 'positive';
        const vb = kwOf(c, 'V_base');
        if (vb) port.V_base = valueOf(vb, this.lookup) ?? formatExpr(vb);
      }
      for (const k of ['initial', 'runAtStart']) { const x = kwOf(c, k); if (x) port[k] = valueOf(x, this.lookup) ?? formatExpr(x); }
      const when = kwOf(c, 'when');
      if (when) { port.when = formatExpr(when); const w = tryEval(when, this.lookup); if (w !== undefined) port.active = conditionHolds(w); }
      port.source = this.source(s);
      ir.ports.push(port);
    }
    this.triggered = ir.ports.some((p) => p.kind === 'trigger');
    // code in fences: EEVL Scripts by role, C by target block or file
    ir.code = { init: '', functions: '', post: '', c: {}, files: {} };
    const tables = {};   // ```csv file=name: the tables a from_file reads
    for (const f of items.filter((i) => i.type === 'fence')) {
      if (f.lang === 'evls') { const k = ['init', 'functions', 'post'].includes(f.target) ? f.target : 'init'; ir.code[k] += (ir.code[k] ? '\n' : '') + f.text; }
      else if (f.lang === 'csv' && f.attrs?.file) { try { tables[String(f.attrs.file)] = parseSignalText(f.text).data; } catch { /* the validator says it */ } }
      else if (f.attrs?.file) ir.code.files[String(f.attrs.file)] = f.text;
      else if (f.target) ir.code.c[f.target] = f.text;
    }
    if (Object.keys(tables).length) ir.tables = tables;
    ir.states = Object.fromEntries(calls(this.section(items, 'states')).map((s) => [s.name, formatExpr(s.value.args[0])]));
    const scenarios = calls(this.section(items, 'scenarios')).map((s) => {
      const values = kwOf(s.value, 'values'), label = kwOf(s.value, 'label'), settings = Object.fromEntries(['tStop', 'dt', 'decimation'].map((k) => [k, kwOf(s.value, k) ? scenarioLiteral(kwOf(s.value, k)) : undefined]).filter(([, v]) => v !== undefined));
      return { name: s.name, label: label?.type === 'string' && label.value.trim() ? label.value : s.name, ...settings, ...(kwOf(s.value, 'disabled')?.type === 'list' ? { disabled: kwOf(s.value, 'disabled').rows.flat().map((x) => (x.type === 'string' ? x.value : x.type === 'name' ? x.name : null)).filter(Boolean) } : {}), ...(scenarioLiteral(kwOf(s.value, 'save')) === true ? { save: true } : {}), ...(textsOf(kwOf(s.value, 'shows')).length ? { shows: textsOf(kwOf(s.value, 'shows')) } : {}),
        values: Object.fromEntries((values?.type === 'map' ? values.entries : []).map((e) => [e.key, scenarioLiteral(e.value)]).filter(([, v]) => v !== undefined)) };
    });
    if (scenarios.length) ir.scenarios = scenarios;
    ir.probes = calls(this.section(items, 'probes')).map((s) => {
      const vars = kwOf(s.value, 'vars');
      return { name: s.name, net: formatExpr(kwOf(s.value, 'net') ?? { type: 'name', name: s.name }), ...(vars?.type === 'list' ? { vars: vars.rows.flat().map((v) => (v.type === 'string' ? v.value : formatExpr(v))) } : {}) };
    });
    ir.files = calls(this.section(items, 'files')).map((s) => ({ name: s.name, source: s.value.args[0]?.type === 'string' ? s.value.args[0].value : s.value.args[0] ? formatExpr(s.value.args[0]) : '',
      ...Object.fromEntries(s.value.kwargs.map((k) => [k.name, k.value.type === 'string' ? k.value.value : formatExpr(k.value)])) }));
    ir.libraries = Object.fromEntries(m.items.filter((i) => i.type === 'statement' && i.value?.callee === 'library').map((s) => [s.name, s.value.args[0]?.type === 'string' ? s.value.args[0].value : formatExpr(s.value.args[0])]));
    // netlist
    ir.components = [];
    const take = (list, env, loops = []) => list.forEach((s) => {
      if (s.type === 'for') {
        const at = (x) => (x ? tryEval(substitute(x, env), this.lookup) : undefined);
        const a = at(s.range.start), st = s.range.step ? at(s.range.step) : 1, b = at(s.range.stop);
        if (![a, st, b].every((v) => Number.isInteger(v)) || st === 0) return;   // the validator already reported it
        for (let v = a, n = 0; (st > 0 ? v <= b : v >= b) && n < 10000; v += st, n++) take(s.statements, { ...env, [s.variable]: v }, [...loops, s]);
        return;
      }
      if (s.type !== 'statement' || s.value?.type !== 'call') return;
      const name = s.index ? `${s.name}(${s.index.map((i) => tryEval(substitute(i, env), this.lookup)).join(',')})` : s.name;
      let c;
      try { c = this.component(name, substitute(s.value, env), s.name); } catch (e) {
        // only with errors of meaning (tolerant expansion): keep the line, with the pins it names, so the editor can still draw it
        const call = s.value, pins = {};
        for (const k of call.kwargs ?? []) if (k.value.type === 'name') pins[k.name] = { net: k.value.name, kind: '?' };
        c = { name, type: call.callee, origin: 'unknown', pins, params: {} };
      }
      ir.components.push({ ...c, line: s.line, source: this.source(s, env, loops) });
    });
    take(this.section(items, 'netlist'), {});
    ir.nets = this.nets(ir);
    this.resolvePeriods(ir);
    // the rest, as plain values
    const simLine = (n) => m.items.find((i) => i.type === 'statement' && i.name === n)?.value;
    const args = (c) => Object.fromEntries(c.kwargs.map((k) => [k.name, k.value.type === 'name' && !['true', 'false', 'inf'].includes(k.value.name) ? k.value.name : valueOf(k.value, this.lookup) ?? formatExpr(k.value)]));
    if (simLine('simulation')?.type === 'call') ir.simulation = { type: simLine('simulation').callee, ...args(simLine('simulation')) };
    if (simLine('system')?.type === 'call') ir.system = { type: simLine('system').callee, frame: 'synchronous', ...args(simLine('system')) };
    if (simLine('analysis')?.type === 'call') ir.analysis = { type: simLine('analysis').callee, ...args(simLine('analysis')) };
    ir.requirements = calls(this.section(items, 'requirements')).map((s) => {
      const v = s.value.args[0] ? tryEval(s.value.args[0], this.lookup) : undefined, msg = kwOf(s.value, 'message');
      return { name: s.name, expr: s.value.args[0] ? formatExpr(s.value.args[0]) : '', ok: typeof v === 'boolean' ? v : null, ...(msg?.type === 'string' ? { message: msg.value } : {}) };
    });
    ir.checks = calls(this.section(items, 'checks')).map((s) => ({ name: s.name, type: s.value.callee, ...(s.value.args[0] ? { signal: formatExpr(s.value.args[0]) } : {}),
      ...Object.fromEntries(s.value.kwargs.map((k) => [k.name, k.value.type === 'string' ? k.value.value : k.name === 'scenario' ? textsOf(k.value) : k.value.type === 'number' || (k.value.type === 'unary' && k.value.value.type === 'number')
        ? valueOf(k.value, this.lookup) : exprEntry(k.value, this.lookup)])), source: this.source(s) }));   // an expression keeps its text: the window may change the parameters
    const layout = calls(this.section(items, 'layout')).filter((s) => s.value.callee === 'place');
    // S(2) = place(...): the position of one instance of an array
    const instance = (name, index) => (index ? `${name}(${index.map((i) => tryEval(i, this.lookup) ?? formatExpr(i)).join(',')})` : name);
    if (layout.length) ir.layout = Object.fromEntries(layout.map((s) => [instance(s.name, s.index), { ...args(s.value), source: this.source(s) }]));
    // drawing of the diagram: wires, junctions, net labels and free drawings, as plain values
    const plainValue = (v) => {
      if (v.type === 'string') return v.value;
      if (v.type === 'list') { const rows = v.rows.map((r) => r.map(plainValue)); return rows.length === 1 && v.rows[0].every((x) => x.type === 'string') ? rows[0] : rows.length === 1 && rows[0].length !== 2 ? rows[0] : rows; }
      if (v.type === 'name') return v.name === 'true' ? true : v.name === 'false' ? false : v.name;
      return valueOf(v, this.lookup) ?? formatExpr(v);
    };
    const end = (v) => {
      if (v.type === 'list') { const [x, y] = v.rows[0].map((n) => valueOf(n, this.lookup)); return { point: { x, y } }; }
      if (v.type === 'member' && v.object?.type === 'call') return { component: instance(v.object.callee, v.object.args), pin: v.name };
      const [head, pin] = (plain(v) ?? formatExpr(v)).split('.');
      return pin === undefined ? { junction: head } : { component: head, pin };
    };
    const wires = calls(this.section(items, 'wires'));
    if (wires.length) {
      ir.wires = wires.map((s) => {
        const c = s.value, a = Object.fromEntries(c.kwargs.map((k) => [k.name, plainValue(k.value)]));
        if (c.callee === 'wire') {
          const via = kwOf(c, 'via');
          return { name: s.name, type: 'wire', from: c.args[0] ? end(c.args[0]) : null, to: c.args[1] ? end(c.args[1]) : null, via: via?.type === 'list' ? via.rows.map((r) => r.map((n) => valueOf(n, this.lookup))) : [], source: this.source(s) };
        }
        if (c.callee === 'net_label') return { name: s.name, type: 'net_label', label: c.args[0] ? plainValue(c.args[0]) : '', ...a, source: this.source(s) };
        return { name: s.name, type: c.callee, ...a, source: this.source(s) };
      });
    }
    const drawings = calls(this.section(items, 'drawings'));
    if (drawings.length) ir.drawings = drawings.map((s) => ({ name: s.name, type: s.value.callee, ...Object.fromEntries(s.value.kwargs.map((k) => [k.name, k.name === 'points' && k.value.type === 'list' ? k.value.rows.map((r) => r.map((n) => valueOf(n, this.lookup))) : plainValue(k.value)])), source: this.source(s) }));
    const ext = calls(this.section(items, 'external'));
    if (ext.length) ir.external = ext.map((s) => ({ name: s.name, type: s.value.callee, ...args(s.value) }));
    const lost = this.engine?.symbolOf?.(ir.external).lost;
    if (lost?.length) this.warn('symbolIgnored', ext.find((s) => lost.includes(s.name))?.line ?? ext[0].line, { names: lost.join(', ') });
    return ir;
  }

  /** One netlist line as an IR component. */
  /**
   * Where an IR item was written (docs/evlm/IR.md, "Origem no texto"): the exact characters of its statement in the file (`span`), its line,
   * the values of the `for` variables that made this instance (`index`, with the span of each `for`) and the variants case it belongs to.
   * The editor writes its changes back to these characters; the IR itself is never printed back into the file.
   */
  source(s, env = {}, loops = []) {
    const out = { model: this.model.name, span: s.span, line: s.line };
    if (loops.length) out.index = Object.fromEntries(loops.map((l) => [l.variable, env[l.variable]])), out.loops = loops.map((l) => ({ variable: l.variable, span: l.span, line: l.line }));
    const c = this.caseOf?.get(s);
    if (c) out.case = c;
    return out;
  }
  component(name, call, base) {
    const c = { name, type: call.callee };
    if (call.via) c.via = call.via;   // instância de um parâmetro de modelo: o tipo é o do modelo escolhido (resolve-models.js)
    if (call.unresolved) c.unresolved = true;   // o modelo escolhido não existe: o erro E119 já está na linha do parâmetro
    if (base !== name) c.array = base;
    const pins = {}, params = {}, lists = {};
    const net = (v) => {
      if (v.type === 'name') return v.name;
      if (v.type === 'call' && !v.kwargs.length) return `${v.callee}(${v.args.map((a) => tryEval(a, this.lookup) ?? formatExpr(a)).join(',')})`;
      return null;
    };
    const ownGroup = !!this.lib[call.callee]?.items.some((i) => i.type === 'section' && i.name === 'parameters' && calls(i.statements).some((p) => p.name === 'group'));   // a submodel's parameter of that name comes first
    const flag = (k) => {
      if (!Object.hasOwn(UNIVERSAL_ARGS, k.name) || (k.name === 'group' && ownGroup)) return false;
      if (k.name === 'group') { if (k.value.type === 'string' && k.value.value.trim()) c.group = k.value.value.trim(); } else if (plain(k.value) === 'true') c[k.name] = true;
      return true;
    };
    const head = call.callee.split('.')[0];
    if (call.callee.includes('.') && this.libraryNames().has(head)) {
      c.origin = 'library'; c.library = head;
      for (const k of call.kwargs) if (!flag(k)) { const n = net(k.value); if (n && !this.isValueName(k.value)) pins[k.name] = { net: n, kind: '?' }; else params[k.name] = exprEntry(k.value, this.lookup); }
    } else if (NETLIST_LANGUAGE_COMPONENTS[call.callee]?.reserved) {
      c.origin = 'language';
      for (const k of call.kwargs) { const n = net(k.value); if (n) pins[k.name] = { net: n, kind: '?' }; }
    } else if (this.lib[call.callee]) {
      c.origin = 'submodel';
      const sub = this.lib[call.callee], ports = new Map(), names = new Set();
      for (const it of sub.items.filter((i) => i.type === 'section')) {
        if (it.name === 'ports') for (const p of calls(it.statements)) ports.set(p.name, p);
        if (it.name === 'parameters') for (const p of calls(it.statements)) names.add(p.name);
      }
      for (const k of call.kwargs) {
        if (flag(k)) continue;
        const p = ports.get(k.name);
        if (p && !instanceHasPort(p, call, sub, this.lookup)) continue;   // W213: this instance has no such port, so what the line says of it connects nothing
        if (p) {
          const role = SECTION_CALLS.ports[p.value.callee]?.role;
          const isBus = plain(kwOf(p.value, 'type')) === 'bus';
          pins[k.name] = { net: net(k.value), kind: isBus ? '?' : role === 'out' ? 'out' : PHYSICAL.has(role) ? role : 'in' };
          if (PHYSICAL.has(role) && !isBus) {
            const size = valueOf(kwOf(p.value, 'size'), () => undefined);
            if (typeof size === 'number' && size !== 1) pins[k.name].size = size;
            const cset = role === 'e' ? conductorsOf(p.value, size) : null;
            if (cset) pins[k.name].conductors = cset;
            if (role === 'ph') { const r = kwOf(p.value, 'representation'); pins[k.name].representation = r ? (r.type === 'string' ? r.value : r.name ?? formatExpr(r)) : 'positive'; }
          }
        } else if (names.has(k.name) || SUBMODEL_INSTANCE_ARGS.includes(k.name)) params[k.name] = exprEntry(k.value, this.lookup);
      }
    } else {
      const cat = component(call.callee), ext = cat ? NETLIST_EXTENSIONS[call.callee] ?? {} : NETLIST_LANGUAGE_COMPONENTS[call.callee] ?? {};
      c.origin = cat ? 'catalog' : 'language';
      if (!cat && !NETLIST_LANGUAGE_COMPONENTS[call.callee]) {
        // a type nobody knows (only with tolerant expansion, the validator reported E101): the names it is given are taken as its pins
        c.origin = 'unknown';
        for (const k of call.kwargs) if (!flag(k) && k.value.type === 'name' && !this.isValueName(k.value)) pins[k.name] = { net: net(k.value), kind: '?' };
        return Object.assign(c, { pins, params });
      }
      const literals = {};
      if (cat) for (const k of call.kwargs) if (Object.hasOwn(cat.params, k.name)) { const v = k.value.type === 'name' && !this.isValueName(k.value) ? k.value.name : valueOf(k.value, this.lookup); if (v !== undefined) literals[k.name] = v; }
      const ports = cat ? portsOf(call.callee, literals, this.engine) ?? cat.ports : [];
      const byId = new Map(ports.map((p) => [p.id, p]));
      for (const k of call.kwargs) {
        if (flag(k)) continue;
        if (byId.has(k.name)) {
          const p = byId.get(k.name), g = cat ? this.engine?.groupsOf?.(call.callee, literals)?.find((x) => x.group === k.name) : null;   // a group port (S=bus): the set of conductors it carries
          pins[k.name] = { net: net(k.value), kind: p.kind, ...(p.vector ? { vector: true } : {}), ...(g ? { size: g.set.length, conductors: g.set } : {}) };
          continue;
        }
        if (ext.pins?.[k.name]) { pins[k.name] = { net: net(k.value), kind: ext.pins[k.name] }; continue; }
        if (ext.nets?.[k.name]) {
          const items = k.value.type === 'list' ? k.value.rows.flat().map((x) => ({ net: net(x) })) : k.value.type === 'map' ? k.value.entries.map((e) => ({ name: e.key, net: net(e.value) })) : [{ net: net(k.value) }];
          lists[k.name] = items.map((x) => ({ ...x, kind: ext.nets[k.name] }));
          continue;
        }
        if (k.name === 'fn' || (k.name === 'file' && !Object.hasOwn(cat?.params ?? {}, 'file'))) { c[k.name] = k.value.type === 'string' ? k.value.value : formatExpr(k.value); continue; }
        if (ext.params?.includes(k.name) && k.value.type === 'map') { params[k.name] = Object.fromEntries(k.value.entries.map((e) => [e.key, exprEntry(e.value, this.lookup)])); continue; }
        const pname = ext.aliases?.[k.name] ?? k.name;
        const spec = cat?.params[pname];
        if (k.value.type === 'list' && spec?.kind === 'text') { params[pname] = { expr: formatExpr(k.value), items: k.value.rows.flat().map((x) => exprEntry(x, this.lookup)) }; continue; }   // args=[Kp, Ki, Ts]
        if (spec?.kind === 'choice' || spec?.kind === 'text') params[pname] = { expr: formatExpr(k.value), value: k.value.type === 'string' ? k.value.value : k.value.type === 'name' ? k.value.name : formatExpr(k.value) };
        else params[pname] = exprEntry(k.value, this.lookup);
      }
      this.cCode ??= this.fenceTargets();
      const code = this.cCode[name] ?? (c.array ? this.cCode[c.array] : undefined);
      if (code !== undefined) c.code = code;
    }
    c.pins = pins;
    if (Object.keys(lists).length) c.lists = lists;
    c.params = params;
    return c;
  }
  fenceTargets() { return Object.fromEntries(this.model.items.filter((i) => i.type === 'fence' && i.lang === 'c' && i.target && !i.attrs?.file).map((f) => [f.target, f.text])); }
  libraryNames() { return new Set(this.model.items.filter((i) => i.type === 'statement' && i.value?.callee === 'library').map((s) => s.name)); }
  isValueName(node) { return node.type === 'name' && (this.paramNodes.has(node.name) || this.constNodes.has(node.name) || ['true', 'false', 'inf', 'pi', 'inherit', 'continuous', 'auto', 'none'].includes(node.name)); }

  /** Nets with their endpoints; ports of the model are endpoints too (`component` empty). */
  nets(ir) {
    const nets = {};
    const add = (netName, e) => { if (netName === null || netName === undefined) return; (nets[netName] ??= []).push(e); };
    for (const c of ir.components) {
      if (c.disabled) continue;
      for (const [pin, p] of Object.entries(c.pins)) add(p.net, { component: c.name, pin, kind: p.kind });
      for (const [list, items] of Object.entries(c.lists ?? {})) items.forEach((x, i) => add(x.net, { component: c.name, pin: `${list}[${i + 1}]`, kind: x.kind }));
    }
    for (const p of ir.ports) {
      const kind = p.kind === 'in' || p.kind === 'enable' || p.kind === 'trigger' ? 'out' : p.kind === 'out' ? 'in' : p.kind;
      add(p.net, { port: p.name, kind });
    }
    const domainOf = (eps) => { const d = [...new Set(eps.map((e) => DOMAIN[e.kind]).filter(Boolean))]; return d.length === 1 ? d[0] : undefined; };
    return Object.fromEntries(Object.entries(nets).map(([k, v]) => [k, { endpoints: [...v], ...(domainOf(v) ? { domain: domainOf(v) } : {}), ...(REFERENCE_NETS.includes(k) ? { reference: true } : {}) }]));
  }

  /** Sample period of each block: continuous, discrete with its value, inherited from its discrete sources, or triggered. */
  resolvePeriods(ir) {
    const byName = new Map(ir.components.map((c) => [c.name, c]));
    for (const c of ir.components) {
      const cat = c.origin === 'catalog' ? component(c.type) : null;
      if (!cat || !Object.hasOwn(cat.params, 'Ts')) continue;
      const given = c.params.Ts, raw = given ? given.value ?? given.expr : cat.params.Ts.default;
      const word = typeof raw === 'string' ? raw : null, num = typeof raw === 'number' ? raw : Number(raw);
      const viaParam = word && this.lookup(word) !== undefined ? this.lookup(word) : undefined;
      const v = viaParam ?? (word === 'inherit' || word === 'continuous' ? word : num);
      c.period = v === 'inherit' || v === -1 ? { kind: 'inherit' } : v === 'continuous' || v === 0 ? { kind: 'continuous' } : typeof v === 'number' && v > 0 ? { kind: 'discrete', Ts: v } : { kind: 'unknown', expr: String(raw) };
      if (this.triggered && c.period.kind === 'inherit') c.period = { kind: 'triggered' };
    }
    let changed = true;
    while (changed) {
      changed = false;
      for (const c of ir.components) {
        if (c.period?.kind !== 'inherit') continue;
        const ins = Object.values(c.pins).filter((p) => p.kind === 'in').map((p) => p.net).concat((c.lists?.inputs ?? []).map((x) => x.net));
        const sources = ins.flatMap((n) => (ir.nets[n]?.endpoints ?? []).filter((e) => e.kind === 'out' && e.component)).map((e) => byName.get(e.component)?.period).filter(Boolean);
        const periods = [...new Set(sources.filter((p) => p.kind === 'discrete').map((p) => p.Ts))].sort((a, b) => a - b);
        if (!periods.length) continue;
        // rule: the smallest period of the discrete sources; different periods give a warning, stronger when they are not whole multiples
        c.period = { kind: 'discrete', Ts: periods[0], inherited: true };
        changed = true;
        if (periods.length > 1) {
          const multiples = periods.every((p) => Math.abs(p / periods[0] - Math.round(p / periods[0])) < 1e-9);
          c.period.from = periods;
          this.warn(multiples ? 'mixedRates' : 'mixedRatesNotMultiple', c.line, { name: c.name, periods: periods.map((p) => `${p} s`).join(', ') });
        }
      }
    }
  }
}

/** Versions of one submodel a model may need: more than this is a mistake (or a cycle being drawn), and would only fill the memory. */
export const MAX_VERSIONS = 64;
/**
 * Parameters that change how a submodel is built, by submodel: the structural ones, those that choose a `case` of `variants`, those a port's `when=` reads,
 * and those whose value reaches one of these: through a default (`on = param(a)`), a constant, or an instance inside it (`X1 = conv(..., topology=t)`).
 */
function buildParams(lib) {
  const known = new Map(), sectionOf = (items, name) => items.filter((i) => i.type === 'section' && i.name === name).flatMap((s) => s.statements);
  const itemsOf = (m) => m.items.flatMap((i) => (i.type === 'variants' ? i.cases.flatMap((c) => c.items) : [i]));
  const flat = (list) => list.flatMap((s) => (s.type === 'for' ? flat(s.statements ?? []) : [s]));
  const of = (name) => {
    if (known.has(name)) return known.get(name);
    const m = lib[name], out = new Set();
    known.set(name, out);   // a submodel that contains itself is an error said elsewhere
    const params = new Map(calls(sectionOf(m.items, 'parameters')).map((s) => [s.name, s.value])), consts = new Map(calls(sectionOf(m.items, 'constants')).map((s) => [s.name, s.value.args[0]]));
    const seen = new Set();
    const take = (n) => {
      if (seen.has(n) || (!params.has(n) && !consts.has(n))) return;
      seen.add(n);
      if (params.has(n)) out.add(n);
      const from = params.has(n) ? params.get(n).args[0] : consts.get(n);
      if (from) namesOf(from).forEach(take);
    };
    for (const [n, c] of params) if (plain(kwOf(c, 'structural')) === 'true') take(n);
    for (const v of m.items) if (v.type === 'variants') take(v.param);
    for (const p of calls(sectionOf(m.items, 'ports'))) { const w = kwOf(p.value, 'when'); if (w) namesOf(w).forEach(take); }
    for (const s of calls(flat(sectionOf(itemsOf(m), 'netlist')))) if (Object.hasOwn(lib, s.value.callee)) {
      const inner = of(s.value.callee);
      for (const k of s.value.kwargs) if (inner.has(k.name)) namesOf(k.value).forEach(take);
    }
    return out;
  };
  return of;
}
/**
 * The submodels as each instance builds them. `models` keeps one definition per submodel, with its default values: what the text says and the
 * editor draws. An instance that gives another value to a parameter that changes the netlist (`X = conv(..., topology='npc')`, `N=3`) uses a
 * version of it, expanded with those values: `{versions: {'conv#1': {of, values, model}}, use: {<model or version>: {<instance>: 'conv#1'}}}`,
 * or null when every instance uses the defaults. Instances with the same values share the version, and the submodels inside a version are
 * elaborated with its values too. Only the values that change the netlist make a version: the others stay parameters of the run.
 */
function elaborateInstances({ root, models, lib, expand, tooMany, failed, warned }) {
  const follow = (type, name) => { const d = calls(lib[type].items.filter((i) => i.type === 'section' && i.name === 'parameters').flatMap((s) => s.statements)).find((s) => s.name === name)?.value.args[0]; return !!d && d.type !== 'string' && [...namesOf(d)].some((n) => !['true', 'false', 'inf', 'pi', 'inherit', 'continuous', 'auto', 'none'].includes(n)); };
  const building = buildParams(lib), versions = {}, use = {}, byValues = new Map(), count = new Map();
  const queue = [[root.name, root], ...Object.entries(models)];
  for (let i = 0; i < queue.length; i++) {
    const [owner, ir] = queue[i];
    for (const c of ir.components) {
      const base = c.origin === 'submodel' ? models[c.type] : null;
      if (!base) continue;
      const values = {};
      for (const name of [...building(c.type)].sort()) {
        const v = c.params[name]?.value;
        if (v === undefined || !base.parameters[name]) continue;
        // the same value as the default still counts when the default follows another parameter, that this instance may give too (`a=3, on=0` with `on = param(a)`)
        const follows = follow(c.type, name);
        if (follows || JSON.stringify(v) !== JSON.stringify(base.parameters[name].value)) values[name] = v;
      }
      if (!Object.keys(values).length) continue;
      const key = `${c.type} ${JSON.stringify(values)}`;
      let id = byValues.get(key);
      if (!id) {
        const n = (count.get(c.type) ?? 0) + 1;
        if (n > MAX_VERSIONS) { tooMany(c); continue; }
        count.set(c.type, n);
        id = `${c.type}#${n}`;
        const own = [], model = expand(lib[c.type], values, own);
        byValues.set(key, id); versions[id] = { of: c.type, values, model };
        for (const r of model.requirements) if (r.ok === false) failed(c, r);
        for (const w of own) warned(c, w);
        queue.push([id, model]);
      }
      (use[owner] ??= {})[c.name] = id;
    }
  }
  return Object.keys(versions).length ? { versions, use } : null;
}

/**
 * Expand an .evlm text into the IR. `values` overrides root parameter values (a variant, a structural count). Errors of the validator stop
 * the expansion; warnings come in `issues`.
 */
export function expandEvlm(text, { lang = 'pt-BR', engine = null, values = {}, tolerant = false, files = null, path = '' } = {}) {
  const v = validateEvlm(text, { lang, engine, values, files, path });   // validated with the values actually used: limits, types, structural counts, requirements, variants
  const errors = v.issues.filter((i) => i.severity === 'error' && i.code !== 'E114');
  // tolerant (the editor): a model with errors of meaning still expands, so it can be drawn and edited; only a syntax error stops
  const syntax = v.tree.errors?.some((e) => e.code === 'E113');
  if (!v.tree.model || syntax || (errors.length && !tolerant)) return { ok: false, ir: null, errors, issues: v.issues };
  const lib = {};
  const collect = (m) => m.items.filter((i) => i.type === 'model').forEach((s) => { lib[s.name] ??= s; collect(s); });
  collect(v.tree.model);
  const models = {};
  const issues = [...v.issues];
  const root = new ModelExpander(v.tree.model, { lib, engine, values, top: true, lang, issues }).expand();
  for (const [name, s] of Object.entries(lib)) models[name] = new ModelExpander(s, { lib, engine, top: false, lang, issues }).expand();
  for (const [name, s] of Object.entries(lib)) if (s.sourceName) models[name].sourceName = s.sourceName;   // o nome no texto, quando se repete
  const report = (kind, c, params) => { const i = { code: codeOf(kind), kind, severity: 'error', line: c.line ?? 1, col: 1, params, message: validateMessage(kind, params, lang) }; issues.push(i); errors.push(i); };
  const seen = new Set(issues.map((w) => `${w.line} ${w.message}`));
  const instances = elaborateInstances({ root, models, lib, expand: (node, values, own) => new ModelExpander(node, { lib, engine, values, top: false, lang, issues: own }).expand(),
    // a warning only this version has (periods that do not match in the chosen `case`): said once, with the instance that brings it
    warned: (c, w) => { const key = `${w.line} ${w.message}`; if (seen.has(key)) return; seen.add(key); issues.push({ ...w, params: { ...w.params, instance: c.name }, message: `${c.name} (${lib[c.type].sourceName ?? c.type}): ${w.message}` }); },
    tooMany: (c) => { if (!errors.some((e) => e.kind === 'tooManyVersions')) report('tooManyVersions', c, { type: c.type, max: MAX_VERSIONS }); },
    failed: (c, r) => report('requirementFailed', c, { message: `${c.name}: ${r.message ?? r.expr}` }) });
  if (errors.length && !tolerant) return { ok: false, ir: null, errors, issues };
  const reserved = v.tree.model.items.filter((i) => i.type === 'reserved').map((r) => r.name);
  // modelos que vieram de arquivos .evlm (component('x.evlm')): de onde cada um veio, e a impressão digital de cada arquivo lido
  for (const [name, s] of Object.entries(lib)) if (s.evlmFile) models[name].file = s.displayName ?? s.evlmFile;
  const dependencies = v.tree.dependencies ?? [];
  const ir = { format: IR_FORMAT, version: IR_VERSION, root: root.name, models: { [root.name]: root, ...models }, ...(instances ? { instances } : {}), ...(reserved.length ? { reserved } : {}), ...(dependencies.length ? { dependencies } : {}) };
  return { ok: !errors.length, ir, errors, issues: issues.sort((a, b) => a.line - b.line || a.col - b.col) };
}
