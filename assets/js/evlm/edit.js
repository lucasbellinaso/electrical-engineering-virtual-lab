/**
 * Editing an .evlm document from the diagram (docs/evlm/README.md, "Texto e editor"; docs/evlm/PLANO.md, PR 6b.3).
 *
 *   const doc = createEvlmDocument(text)
 *   doc.view                        the editor's view of the current text (fastsim-view.js)
 *   doc.setText(text)               an edit made in the text
 *   doc.setValues(values)           values of the run (N = 6, another variant): a new view of the same text, with a new view revision
 *   doc.edit(op, args, viewRev)     an edit made in the diagram: move, setParam, setPin, add, remove, rename, addWire, removeWire, setWire,
 *                                   addLine, setLine, removeLine, setFlag, setStatementArgs, setStatement, removeStatement, setTop, setTopArgs, setFence,
 *                                   addModel, removeModel, renameModel
 *   doc.transaction(steps, viewRev) several diagram edits as one: all or none, one step of undo
 *   doc.inspect(id)                 what the inspector shows: each argument as written and its value for this instance, array and case
 *   doc.undo(), doc.redo()          the same history for both kinds of edit, byte for byte
 *
 * The text is the document. A diagram edit changes only the characters of what it touches, found by the spans of the current revision
 * (`view.sources`), and is refused when it was made on another revision or while the text has a syntax error. Everything else in the file,
 * comments, blank lines and the order of the lines included, stays as it was. The IR is never printed back.
 * @module evlm/edit
 */
import { parseEvlm } from './parser.js';
import { uniqueModelNames } from './resolve-models.js';
import { formatExpr } from './format.js';
import { applyEdits, lineRange, indentAt, lineBreakOf, argumentOf } from './source.js';
import { evlmView, checkRevision, snapshotValues } from './fastsim-view.js';

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** A net, or one conductor of a grouped one (`bus.A`). */
const NET = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Z])?$/;

/** Error of an edit the editor cannot make, with a reason the page can show. */
export class EvlmEditError extends Error {
  constructor(kind, message) { super(message); this.kind = kind; }
}
const refuse = (kind, message) => { throw new EvlmEditError(kind, message); };

/* ----------------------------- the tree of the current text ----------------------------- */
function modelNode(tree, name) {
  const find = (m) => (m.name === name ? m : m.items.filter((i) => i.type === 'model').map(find).find(Boolean) ?? null);
  return tree.model ? find(tree.model) : null;
}
/** The statement whose characters start at `start` (a source span of the current revision). */
function statementAt(tree, start) {
  let hit = null;
  const walk = (n) => {
    if (hit || !n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (n.type === 'statement' && n.span?.[0] === start) { hit = n; return; }
    for (const k of ['items', 'statements', 'cases']) if (n[k]) walk(n[k]);
  };
  walk(tree.model);
  return hit;
}
/** Sections of a model (or of a variants case) by name; the last one is where new lines go. */
const sectionsOf = (items, name) => items.filter((i) => i.type === 'section' && i.name === name);
/** Offset of the start of the line holding `offset`. */
function lineStartOf(text, offset) {
  let a = offset;
  while (a > 0 && text[a - 1] !== '\n' && text[a - 1] !== '\r') a--;
  return a;
}
/** An expression as the text will hold it: must read as one expression. */
function expression(src, what) {
  const s = String(src).trim();
  const t = parseEvlm(`x = ${s}`, { fragment: true });
  if (!s || t.errors.length || t.items?.length !== 1) refuse('expression', `${what}: ${s || '(vazio)'} não é uma expressão do .evlm.`);
  return s;
}
const num = (v) => (v === Infinity ? 'inf' : String(v));
const placeText = (p) => `place(${[`x=${num(p.x)}`, `y=${num(p.y)}`, ...(p.rotation ? [`rot=${p.rotation}`] : []), ...(p.mirror ? ['mirror=true'] : [])].join(', ')})`;

/**
 * Edit that adds `lines` at the end of the section `name` of a model (or of a variants case), creating the section before the `end`
 * of the model (or of the case) when there is none.
 */
function appendToSection(text, holder, name, lines) {
  const br = lineBreakOf(text);
  const secs = sectionsOf(holder.items, name);
  if (secs.length) {
    const sec = secs[secs.length - 1], endAt = lineStartOf(text, sec.span[1] - 3);
    const ind = sec.statements.length ? indentAt(text, sec.statements[sec.statements.length - 1].span[0]) : indentAt(text, sec.span[0]) + '  ';
    return { span: [endAt, endAt], text: lines.map((l) => ind + l + br).join('') };
  }
  // no such section: a new one, before the end of the model (a case ends where the next case or the end of variants starts)
  const at = holder.type === 'model' ? lineStartOf(text, holder.span[1] - 3) : lineStartOf(text, holder.span[1]) === holder.span[1] ? holder.span[1] : nextLine(text, holder.span[1]);
  const first = holder.items.find((i) => i.span);
  const ind = first ? indentAt(text, first.span[0]) : indentAt(text, holder.span[0]) + '  ';
  return { span: [at, at], text: [`${ind}${name}`, ...lines.map((l) => `${ind}  ${l}`), `${ind}end`].map((l) => l + br).join('') };
}
function nextLine(text, offset) {
  const m = /\r\n|\r|\n/.exec(text.slice(offset));
  return m ? offset + m.index + m[0].length : text.length;
}

/** The holder (model or variants case) where a statement of the current view lives. */
function holderOf(tree, source) {
  const m = modelNode(tree, source.model);
  if (!source.case) return m;
  const v = m.items.find((i) => i.type === 'variants' && i.param === source.case.param);
  return v?.cases.find((c) => (c.value.type === 'string' ? c.value.value : c.value.name) === source.case.value) ?? m;
}

/** Edit that sets the argument `name` of a call to `value` (text), replacing it or adding it before the closing parenthesis. */
function setArgument(text, call, name, value) {
  const k = argumentOf(call, name);
  if (k) return { span: k.value.span, text: value };
  const close = call.span[1] - 1, args = [...call.args, ...call.kwargs];
  if (!args.length) return { span: [close, close], text: `${name}=${value}` };
  const last = args[args.length - 1], between = text.slice(last.span[1], close);
  if (/[\r\n]/.test(between)) {   // a call of one argument per line: a new line, in the same style (trailing comma or not)
    const br = lineBreakOf(text), ind = indentAt(text, last.span[0]), trailing = between.trimStart().startsWith(',');
    const at = lineStartOf(text, close);
    return trailing ? { span: [at, at], text: `${ind}${name}=${value},${br}` } : { span: [last.span[1], last.span[1]], text: `,${br}${ind}${name}=${value}` };
  }
  return { span: [last.span[1], last.span[1]], text: `, ${name}=${value}` };
}

/* ----------------------------- operations ----------------------------- */
/** What an editor id stands for in the current view: the name in the text, its source, the IR item. */
function target(view, id, model = view.root) {
  const src = view.sources[model]?.[id];
  if (!src) refuse('unknown', `${id} não está no texto desta revisão.`);
  const name = id.startsWith('PORT_') ? id.slice(5) : view.ids[model]?.[id] ?? id;
  const ir = view.ir.models[model].components.find((c) => c.name === name) ?? null;
  return { src, name, ir, model };
}
const arrayCount = (view, t) => view.ir.models[t.model].components.filter((c) => c.source?.span?.[0] === t.src.span[0]).length;

const OPS = {
  /** Position, rotation and mirror of one component or port: its own layout line (also for one instance of an array). */
  move(view, tree, text, { id, model = view.root, x, y, rotation = 0, mirror = false }) {
    const t = target(view, id, model), line = view.sources[model][`layout:${id}`], call = placeText({ x, y, rotation, mirror });
    if (line) return { edits: [{ span: statementAt(tree, line.span[0]).value.span, text: call }] };
    return { edits: [appendToSection(text, modelNode(tree, model), 'layout', [`${t.name} = ${call}`])] };
  },
  /** An argument of a component, as an expression: written in its line, never as its value. On an array, the line of the for. */
  setParam(view, tree, text, { id, model = view.root, name, value }) {
    const t = target(view, id, model), st = statementAt(tree, t.src.span[0]);
    if (!IDENT.test(name)) refuse('name', `${name} não é um nome de argumento.`);
    const info = t.src.index ? { scope: 'array', count: arrayCount(view, t), template: st.name, index: t.src.index } : { scope: 'instance' };
    return { edits: [setArgument(text, st.value, name, expression(value, name))], info };
  },
  /** A mark of a component (`disabled`, `group`): written as `name=true` or with the `value` given, or taken out. One instance of an array has no line of its own: `all` marks every one. */
  setFlag(view, tree, text, { id, model = view.root, name, on, value = 'true', all = false }) {
    const t = target(view, id, model), call = statementAt(tree, t.src.span[0]).value;
    if (t.src.index && !all) refuse('array', `${t.name} é uma instância de um for: a marca ${name} valeria para todas.`);
    const a = argumentOf(call, name);
    return { edits: on ? [setArgument(text, call, name, expression(value, name))] : a ? [dropArgument(text, call, a)] : [] };
  },
  /** The net of one pin. One instance of an array cannot be wired on its own: its nets come from the line of the for. */
  setPin(view, tree, text, { id, model = view.root, pin, net }) {
    const t = target(view, id, model);
    if (t.src.index) refuse('array', `${t.name} é uma instância de ${statementAt(tree, t.src.span[0]).name}(${Object.keys(t.src.index).join(', ')}): as ligações vêm da linha do for e valem para todas as instâncias. Edite a linha do for no texto.`);
    if (!NET.test(net)) refuse('net', `${net} não é um nome de rede.`);
    return { edits: [setArgument(text, statementAt(tree, t.src.span[0]).value, pin, net)] };
  },
  /** A new component: its netlist line (in the active case of a variants when `inCase`) and its layout line. */
  add(view, tree, text, { model = view.root, name, type, args = {}, at = null, inCase = null }) {
    if (!IDENT.test(name) || !IDENT.test(type)) refuse('name', `${name} = ${type}(...) não é uma linha válida.`);
    if (view.ir.models[model].components.some((c) => c.name === name || c.array === name)) refuse('duplicate', `${name} já existe.`);
    const list = Object.entries(args).map(([k, v]) => `${k}=${expression(v, k)}`).join(', ');
    const m = modelNode(tree, model), holder = caseHolder(m, inCase);
    const edits = [appendToSection(text, holder, 'netlist', [`${name} = ${type}(${list})`])];
    if (at) edits.push(appendToSection(text, m, 'layout', [`${name} = ${placeText(at)}`]));
    return { edits: mergeInserts(edits) };
  },
  /** A component with its layout line and the wires that end on it. One instance of an array cannot be removed on its own. */
  remove(view, tree, text, { id, model = view.root }) {
    const t = target(view, id, model);
    if (t.src.index) refuse('array', `${t.name} é uma instância de um for: para ter menos instâncias, mude o parâmetro que conta o for.`);
    const spans = [t.src.span, view.sources[model][`layout:${id}`]?.span];
    const wires = view.ir.models[model].wires ?? [];
    for (const w of wires) if ([w.from, w.to].some((e) => e?.component === t.name || (id.startsWith('PORT_') && e?.junction === t.name))) spans.push(w.source.span);
    return { edits: spans.filter(Boolean).map((s) => ({ span: lineRange(text, s) ?? s, text: '' })) };
  },
  /**
   * A component's new name, and every place of its model that names it: its line, its layout line, the ends of the wires drawn on it,
   * each `Name.pin` in an expression (an analysis, a check, a state, a requirement) and the C fence of its block (```c Name). A name the
   * text uses in a way that cannot be told apart (a bare name that is not a net, a parameter, a constant or a state; a script or another
   * block's code that mentions it) refuses the rename, so no association is lost. One instance of an array is named by its for.
   */
  rename(view, tree, text, { id, model = view.root, name }) {
    const t = target(view, id, model);
    if (t.src.index) refuse('array', `${t.name} é uma instância de um for: o nome vem da linha do for.`);
    if (!IDENT.test(name)) refuse('name', `${name} não é um nome de componente.`);
    if (name === t.name) return { edits: [] };
    const ir = view.ir.models[model], old = t.name;
    if (ir.components.some((c) => c.name === name || c.array === name)) refuse('duplicate', `${name} já existe.`);
    const other = new Set([...Object.keys(ir.nets ?? {}), ...Object.keys(ir.parameters ?? {}), ...Object.keys(ir.constants ?? {}), ...Object.keys(ir.states ?? {}),
      ...(ir.ports ?? []).map((p) => p.name), ...(ir.wires ?? []).map((w) => w.name)]);
    const word = new RegExp(`(^|[^A-Za-z0-9_])${old}(?![A-Za-z0-9_])`);
    const edits = [], where = [];
    const own = statementAt(tree, t.src.span[0]);
    edits.push({ span: [own.span[0], own.span[0] + old.length], text: name });
    const lay = view.sources[model][`layout:${id}`];
    if (lay) { const st = statementAt(tree, lay.span[0]); edits.push({ span: [st.span[0], st.span[0] + old.length], text: name }); }
    const walk = (n, inSt) => {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) { n.forEach((x) => walk(x, inSt)); return; }
      if (n.type === 'model' && n !== modelNode(tree, model)) return;   // another model: its names are its own
      if (n.type === 'fence') {
        if (n.lang === 'c' && n.target === old) {
          const head = text.slice(n.span[0], text.indexOf('\n', n.span[0]) < 0 ? text.length : text.indexOf('\n', n.span[0]));
          const m = new RegExp(`^(\`+\\s*\\S+\\s+(?:\\S+\\s+)*?)${old}(?=\\s|$)`).exec(head);
          if (m) edits.push({ span: [n.span[0] + m[1].length, n.span[0] + m[1].length + old.length], text: name });
          else where.push(`\`\`\`${n.info}`);
        } else if (word.test(n.text ?? '')) where.push(`\`\`\`${n.info}`);
        return;
      }
      if (n.type === 'member' && n.object?.type === 'name' && n.object.name === old) {
        edits.push({ span: [n.object.span[0], n.object.span[0] + old.length], text: name });
        return;
      }
      // a dotted name (REF.y, a wire's end R1.n) is one name node
      if (n.type === 'name' && n.name.startsWith(`${old}.`)) { edits.push({ span: [n.span[0], n.span[0] + old.length], text: name }); return; }
      if (n.type === 'name' && n.name === old && !other.has(old)) { where.push(`${text.slice(...lineRange(text, n.span) ?? n.span).trim()}`); return; }
      for (const [k, v] of Object.entries(n)) if (k !== 'span' && v && typeof v === 'object') walk(v);
    };
    walk(modelNode(tree, model).items);
    if (where.length) refuse('reference', `${old} é citado onde o nome não pode ser trocado com segurança (${[...new Set(where)].slice(0, 3).join('; ')}); renomeie no texto.`);
    return { edits };
  },
  /** A submodel's new name: its `model` line and every instance of it (the name its lines are called by), in every model of the file. */
  renameModel(view, tree, text, { from, to }) {
    const m = modelNode(tree, from) ?? refuse('unknown', `o modelo ${from} não está no texto.`);
    if (m === tree.model) refuse('unknown', 'o modelo principal não é renomeado aqui.');
    if (!IDENT.test(to)) refuse('name', `${to} não é um nome de modelo.`);
    if (from === to) return { edits: [] };
    if (modelNode(tree, to)) refuse('duplicate', `${to} já existe.`);
    const head = /^model\s+/.exec(text.slice(m.span[0])), old = m.sourceName ?? from;   // o nome escrito no texto
    const edits = [{ span: [m.span[0] + head[0].length, m.span[0] + head[0].length + old.length], text: to }];
    const walk = (n) => {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) { n.forEach(walk); return; }
      if (n.type === 'call' && n.callee === from && text.startsWith(old, n.span[0])) edits.push({ span: [n.span[0], n.span[0] + old.length], text: to });
      for (const [k, v] of Object.entries(n)) if (k !== 'span' && v && typeof v === 'object') walk(v);
    };
    walk(tree.model);
    return { edits };
  },
  /** A wire between two ends ({component, pin} with the name in the text, {junction}, {port} or {point: {x, y}}), with its vertices. */
  addWire(view, tree, text, { model = view.root, name, from, to, via = [] }) {
    const used = new Set((view.ir.models[model].wires ?? []).map((w) => w.name));
    let n = name;
    if (!n) { let k = 1; while (used.has(`W${k}`)) k++; n = `W${k}`; }
    if (used.has(n)) refuse('duplicate', `${n} já existe.`);
    return { edits: [appendToSection(text, modelNode(tree, model), 'wires', [`${n} = ${wireCall(from, to, via)}`])], info: { name: n } };
  },
  setWire(view, tree, text, { model = view.root, name, from, to, via = [] }) {
    const src = view.sources[model][`wire:${name}`] ?? refuse('unknown', `${name} não está no texto desta revisão.`);
    return { edits: [{ span: statementAt(tree, src.span[0]).value.span, text: wireCall(from, to, via) }] };
  },
  /** A whole line the editor wrote (a drawing, a component with its nets), at the end of a section of the model or of the active case. */
  addLine(view, tree, text, { model = view.root, section, line, inCase = null }) {
    if (!IDENT.test(section)) refuse('name', `${section} não é uma seção.`);
    const st = parseEvlm(String(line), { fragment: true });
    if (st.errors.length || st.items?.length !== 1) refuse('expression', `${line} não é uma linha do .evlm.`);
    return { edits: [appendToSection(text, caseHolder(modelNode(tree, model), inCase), section, [String(line).trim()])] };
  },
  /** The value of one statement (what follows its `=`), by its key in `sources` (a component id, 'drawing:NAME'). */
  setLine(view, tree, text, { model = view.root, key, value }) {
    const src = view.sources[model]?.[key] ?? refuse('unknown', `${key} não está no texto desta revisão.`);
    return { edits: [{ span: statementAt(tree, src.span[0]).value.span, text: expression(value, key) }] };
  },
  /** One statement and its line, by its key in `sources`. */
  removeLine(view, tree, text, { model = view.root, key }) {
    const src = view.sources[model]?.[key] ?? refuse('unknown', `${key} não está no texto desta revisão.`);
    return { edits: [{ span: lineRange(text, src.span) ?? src.span, text: '' }] };
  },
  /**
   * Arguments of a statement of a section (a parameter, a constant, a state): `args` maps a position ('0') or a name to its new text;
   * `drop` names arguments to take out. The rest of the line (other arguments, comments, layout) stays as written.
   */
  setStatementArgs(view, tree, text, { model = view.root, section, name, args = {}, drop = [] }) {
    const st = namedStatement(tree, model, section, name) ?? refuse('unknown', `${name} não está em ${section} desta revisão.`);
    const call = st.value;
    if (call?.type !== 'call') refuse('expression', `${name}: a linha não é uma chamada.`);
    const edits = [];
    for (const [k, v] of Object.entries(args)) {
      if (/^\d+$/.test(k)) { const a = call.args[Number(k)] ?? refuse('expression', `${name}: falta o argumento ${Number(k) + 1}.`); edits.push({ span: a.span, text: expression(v, name) }); }
      else edits.push(setArgument(text, call, k, expression(v, k)));
    }
    for (const k of drop) { const a = argumentOf(call, k); if (a) edits.push(dropArgument(text, call, a)); }
    return { edits: mergeInserts(edits) };
  },
  /** The whole value of one statement of a section, by its name (a drawing of `external`). */
  setStatement(view, tree, text, { model = view.root, section, name, value }) {
    const st = namedStatement(tree, model, section, name) ?? refuse('unknown', `${name} não está em ${section} desta revisão.`);
    return { edits: [{ span: st.value.span, text: expression(value, name) }] };
  },
  /** One statement of a section, by its name, with its line. */
  removeStatement(view, tree, text, { model = view.root, section, name }) {
    const st = namedStatement(tree, model, section, name) ?? refuse('unknown', `${name} não está em ${section} desta revisão.`);
    return { edits: [{ span: lineRange(text, st.span) ?? st.span, text: '' }] };
  },
  /** A statement written directly in a model (title, description, simulation): its value replaced, or a new line before the model's end; an empty value takes the line out. */
  setTop(view, tree, text, { model = view.root, name, value }) {
    const st = topStatement(tree, model, name);
    if (value === '') return { edits: st ? [{ span: lineRange(text, st.span) ?? st.span, text: '' }] : [] };
    if (st) return { edits: [{ span: st.value.span, text: expression(value, name) }] };
    return { edits: [beforeModelEnd(text, modelNode(tree, model), [`${name} = ${expression(value, name)}`])] };
  },
  /** Arguments of a statement written directly in a model (the run settings): as setStatementArgs. */
  setTopArgs(view, tree, text, { model = view.root, name, args = {}, drop = [] }) {
    const st = topStatement(tree, model, name) ?? refuse('unknown', `${name} não está no texto desta revisão.`);
    const call = st.value, edits = [];
    for (const [k, v] of Object.entries(args)) edits.push(setArgument(text, call, k, expression(v, k)));
    for (const k of drop) { const a = argumentOf(call, k); if (a) edits.push(dropArgument(text, call, a)); }
    return { edits: mergeInserts(edits) };
  },
  /** The code of a fence (```evls init, functions, post), or the lines of a file (```csv file=name): replaced, written before the model's end when there is none, taken out when empty. */
  setFence(view, tree, text, { model = view.root, lang = 'evls', target, file, code }) {
    const m = modelNode(tree, model) ?? refuse('unknown', `o modelo ${model} não está no texto.`);
    const f = m.items.find((i) => i.type === 'fence' && i.lang === lang && (file ? i.attrs?.file === file : i.target === target));
    const body = String(code ?? '').replace(/\r\n?/g, '\n').replace(/\s+$/, '');
    const br = lineBreakOf(text);
    if (f) {
      if (!body) return { edits: [{ span: lineRange(text, f.span) ?? f.span, text: '' }] };
      const pad = indentAt(text, f.span[0]), ticks = '`'.repeat(Math.max(f.ticks ?? 3, ...[...body.matchAll(/`{3,}/g)].map((x) => x[0].length + 1)));
      const head = text.slice(f.span[0], text.indexOf('\n', f.span[0]) < 0 ? f.span[1] : text.indexOf('\n', f.span[0])).replace(/\r$/, '').replace(/^`+/, ticks);
      return { edits: [{ span: f.span, text: [head, ...body.split('\n').map((l) => (l.trim() ? pad + l : '')), pad + ticks].join(br) }] };
    }
    if (!body) return { edits: [] };
    const ticks = '`'.repeat(Math.max(3, ...[...body.matchAll(/`{3,}/g)].map((x) => x[0].length + 1)));
    return { edits: [beforeModelEnd(text, m, ['', `${ticks}${lang} ${file ? `file=${file}` : target}`, ...body.split('\n'), ticks])] };
  },
  /** A submodel's whole block changed for another one, in the same place. */
  setModel(view, tree, text, { model, lines }) {
    const m = modelNode(tree, model) ?? refuse('unknown', `o modelo ${model} não está no texto.`), pad = indentAt(text, m.span[0]);
    if (m === tree.model) refuse('unknown', 'o modelo principal não é trocado aqui.');
    return { edits: [{ span: m.span, text: lines.map((l, i) => (l && i ? pad + l : l)).join(lineBreakOf(text)) }] };
  },
  /** A submodel's whole block, taken out (the page deleted it; its instances were taken out of the diagram first). `optional`: it may have gone with the block it was written in. */
  removeModel(view, tree, text, { model, optional = false }) {
    if (optional && !modelNode(tree, model)) return { edits: [] };
    const m = modelNode(tree, model) ?? refuse('unknown', `o modelo ${model} não está no texto.`);
    if (m === tree.model) refuse('unknown', 'o modelo principal não pode ser apagado.');
    const [a, b] = lineRange(text, m.span) ?? m.span;
    // the blank line that separated the block from what came before goes with it
    const before = text.slice(0, a), blank = /(?:\r\n|\n|\r)[ \t]*(?:\r\n|\n|\r)$/.exec(before);
    return { edits: [{ span: [blank ? a - blank[0].length + (/^(\r\n|\n|\r)/.exec(blank[0])[0].length) : a, b], text: '' }] };
  },
  /** A whole model block written by the editor (a new submodel), before the end of the model that holds it. */
  addModel(view, tree, text, { model = view.root, lines }) {
    return { edits: [beforeModelEnd(text, modelNode(tree, model), ['', ...lines])] };
  },
  removeWire(view, tree, text, { model = view.root, name }) {
    const src = view.sources[model][`wire:${name}`] ?? refuse('unknown', `${name} não está no texto desta revisão.`);
    return { edits: [{ span: lineRange(text, src.span) ?? src.span, text: '' }] };
  },
};
/** The statement `name` of the section `section` of a model (a parameter, a constant, a state, a pin of external), or null. */
function namedStatement(tree, model, section, name) {
  const m = modelNode(tree, model) ?? refuse('unknown', `o modelo ${model} não está no texto.`);
  for (const sec of sectionsOf(m.items, section)) for (const st of sec.statements ?? []) if (st.type === 'statement' && st.name === name) return st;
  return null;
}
/** A statement written directly in a model (title, description, simulation), or null. */
const topStatement = (tree, model, name) => (modelNode(tree, model)?.items ?? []).find((i) => i.type === 'statement' && i.name === name) ?? null;
/** The edit that takes one argument out of a call, with the comma and space that separate it from its neighbour. */
function dropArgument(text, call, arg) {
  const all = [...call.args, ...call.kwargs].sort((a, b) => a.span[0] - b.span[0]), i = all.indexOf(arg);
  if (i > 0) return { span: [all[i - 1].span[1], arg.span[1]], text: '' };
  if (all.length > 1) return { span: [arg.span[0], all[1].span[0]], text: '' };
  return { span: arg.span, text: '' };
}
/** Lines to add before the `end` of a model, indented like its items. */
function beforeModelEnd(text, m, lines) {
  const br = lineBreakOf(text), at = lineStartOf(text, m.span[1] - 3), first = m.items.find((i) => i.span);
  const ind = first ? indentAt(text, first.span[0]) : indentAt(text, m.span[0]) + '  ';
  return { span: [at, at], text: lines.map((l) => (l ? ind + l : '') + br).join('') };
}

/** The model, or the case of its variants that `inCase` ({param, value}) names. */
function caseHolder(m, inCase) {
  if (!inCase) return m;
  const v = m.items.find((i) => i.type === 'variants' && i.param === inCase.param);
  return v?.cases.find((c) => (c.value.type === 'string' ? c.value.value : c.value.name) === inCase.value) ?? refuse('case', `case ${inCase.value} de ${inCase.param} não existe.`);
}
/** Two insertions at the same offset (a new section and its layout, say) become one edit, in order. */
function mergeInserts(edits) {
  const out = [];
  for (const e of edits) {
    const same = out.find((o) => o.span[0] === e.span[0] && o.span[1] === e.span[1] && o.span[0] === o.span[1]);
    if (same) same.text += e.text; else out.push({ ...e });
  }
  return out;
}
function endText(e) {
  if (e.point) return `[${num(e.point.x)} ${num(e.point.y)}]`;
  if (e.junction !== undefined) return e.junction;
  if (e.port !== undefined) return e.port;
  return `${e.component}.${e.pin}`;
}
const wireCall = (from, to, via) => `wire(${endText(from)}, ${endText(to)}${via.length ? `, via=[${via.map((p) => `${num(p.x)} ${num(p.y)}`).join('; ')}]` : ''})`;

/* ----------------------------- the document ----------------------------- */
/**
 * A document: the text, its view and one history for edits made in the text and in the diagram. Undo and redo restore the text byte for
 * byte; every change, undo and redo included, is a new revision, so spans of an older view never point into a newer text.
 */
export function createEvlmDocument(text, { lang = 'pt-BR', values, viewer = evlmView } = {}) {
  values = snapshotValues(values);
  let view = viewer(String(text), { lang, values });
  const past = [], future = [];
  const go = (next) => { view = viewer(next, { lang, values, previous: view }); return view; };
  /** Applies diagram edits one after the other, each on the view of the text the previous one left; nothing is committed here. */
  const run = (steps) => {
    let v = view, info = {};
    for (const [op, args] of steps) {
      const fn = OPS[op] ?? refuse('op', `operação desconhecida: ${op}`);
      if (!v.editable) refuse('syntax', 'o texto ficou com erro de sintaxe no meio da operação.');
      const tree = parseEvlm(v.text, { lang });
      if (tree.model) uniqueModelNames(tree.model);   // os mesmos nomes da vista (view.ir.models)
      const r = fn(v, tree, v.text, args);
      info = { ...info, ...(r.info ?? {}) };
      const next = applyEdits(v.text, r.edits);
      v = next === v.text ? v : viewer(next, { lang, values, previous: v });
    }
    return { text: v.text, info };
  };
  const commit = (next) => {
    if (next === view.text) return view;
    past.push(view.text); future.length = 0;
    return go(next);
  };
  return {
    get view() { return view; },
    get text() { return view.text; },
    get revision() { return view.revision; },
    get viewRevision() { return view.viewRevision; },
    get values() { return values; },
    /** Values of the run (structural counts, the chosen variant): same text, another expanded view; diagram edits of the old one are refused. */
    setValues(v) { values = snapshotValues(v); return go(view.text); },
    get canUndo() { return past.length > 0; },
    get canRedo() { return future.length > 0; },
    /** An edit made in the text: always accepted (a syntax error keeps the last diagram, read-only). */
    setText(t) { return commit(String(t)); },
    /** An edit made in the diagram, on `revision`: `{view, ...info}`; throws EvlmEditError or the revision error, changing nothing. */
    edit(op, args, viewRevision) {
      checkRevision(view, viewRevision);
      const r = run([[op, args]]);
      return { ...r.info, view: commit(r.text) };
    },
    /** A composed diagram edit (place a component and wire it, say): all steps or none, and one step of undo and redo. */
    transaction(steps, viewRevision, { accept } = {}) {
      checkRevision(view, viewRevision);
      const r = run(steps);
      // `accept(view)` sees the view of the new text before anything is kept: when it throws, the document, its revisions and both
      // histories stay exactly as they were
      if (accept && r.text !== view.text) accept(viewer(r.text, { lang, values, previous: view }));
      return { ...r.info, view: commit(r.text) };
    },
    undo() { if (!past.length) return view; future.push(view.text); return go(past.pop()); },
    redo() { if (!future.length) return view; past.push(view.text); return go(future.pop()); },
    /**
     * The inspector of a component: each argument as written in its line and its value for this instance; for an instance of an array,
     * the template and how many instances an edit changes (the permanent notice); the variants case it belongs to. While the text has a
     * syntax error the diagram is the last one that could be read, so the inspector reads that revision's text (`stale: true`), never the
     * current one with spans that point at other characters.
     */
    inspect(id, model = view.root) {
      const text = view.drawnText;
      if (text === null || text === undefined) refuse('syntax', 'o texto tem erro de sintaxe e ainda não há diagrama para inspecionar.');
      const t = target(view, id, model), tree = parseEvlm(text, { lang }), st = statementAt(tree, t.src.span[0]);
      const args = (st.value.kwargs ?? []).map((k) => ({ name: k.name, expr: text.slice(...k.value.span), value: t.ir?.params?.[k.name]?.value }));
      return {
        name: t.name, revision: view.drawnRevision, stale: !!view.stale, type: st.value.callee, line: t.src.line, args, ...(t.src.case ? { case: t.src.case } : {}),
        ...(t.src.index ? { array: { template: `${st.name}(${(st.index ?? []).map(formatExpr).join(', ')})`, index: t.src.index, count: arrayCount(view, t) } } : {}),
      };
    },
  };
}
export { OPS as EVLM_EDIT_OPS };
