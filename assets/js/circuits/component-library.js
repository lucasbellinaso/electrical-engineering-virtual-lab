/**
 * Os componentes das bibliotecas `.evlib` no EEVL Spice (docs/EVLIB.md, seção 4): o modelo Spice de um componente é uma cerca ```spice com um
 * `.subckt ... .ends`. A biblioteca só alimenta a paleta: o circuito recebe uma cópia da definição, dentro do netlist, e não depende mais dela.
 *
 *   readSpiceComponent(text)                               -> {ok, name, definition, pins, sparams, sha256, problems}
 *   placeSpiceComponent(component, {blocks, taken, origin}) -> os parâmetros do bloco `spice_subckt` a colocar
 *   updateSpiceComponent(params, component, origin)        -> {params} da cópia atualizada, ou {missing}
 *   componentFromSubckt({name, title, source, subckt, files, pins})  -> o texto do componente, de um `.subckt` do circuito ou da pasta
 *   componentFromCircuit({name, title, netlist, pins, files})        -> o texto do componente, do circuito inteiro com os rótulos como pinos
 * @module circuits/component-library
 */
import { splitTokens, expandNetlistText } from './netlist-expand.js';
import { parseNetlist } from './nonlinear-netlist.js';
import { componentHash, componentInfo, spiceFences, withNameAndTitle } from '../component-library/format.js';
import { DEFINITION_MAX, SUBCKT_MAX_PINS, defaultPins, isDefinition, normalizeSparams, parsePins, pinNames, pinsText } from '../editor/domains/analog-subckt-block.js?v=1.1.183';

export class SpiceComponentError extends Error { constructor(kind, params = {}) { super(kind); this.kind = kind; this.params = params; } }
/** O que uma definição pode trazer. Arquivos, análises e comandos são do circuito, não do componente. */
const ALLOWED = new Set(['.subckt', '.ends', '.model', '.param', '.params', '.func', '.ic', '.nodeset']);
const PINS_LINE = /^\s*\*\s*@pins\s+(\S+)\s*$/im;
const lc = (s) => String(s).toLowerCase();

/** Os cartões de um texto: continuações juntas, sem comentários. */
function cardsOf(text) {
  const out = [];
  String(text).replace(/\r\n?/g, '\n').split('\n').forEach((raw, i) => {
    const t = raw.trim();
    if (!t || t[0] === '*' || t[0] === ';') return;
    const body = t.replace(/\s;.*$/, '').trim();
    if (body[0] === '+') { const more = body.slice(1).trim(); if (out.length && more) out.at(-1).text += ` ${more}`; return; }
    out.push({ line: i + 1, text: body });
  });
  return out;
}
const headOf = (card) => lc(splitTokens(card)[0] ?? '');
function header(card) {
  const w = splitTokens(card), ports = [], params = [];
  let inParams = false;
  for (const t of w.slice(2)) {
    if (/^params:?$/i.test(t)) { inParams = true; continue; }
    if (t.includes('=')) { inParams = true; params.push(t); } else if (!inParams) ports.push(t);
  }
  return { name: w[1] ?? '', ports, params };
}
/** A definição com outro nome (a primeira linha e o `.ends` dela). */
export function renameDefinition(definition, name) {
  const lines = definition.split('\n');
  lines[0] = lines[0].replace(/^(\S+\s+)\S+/, (_, a) => a + name);
  lines[lines.length - 1] = `.ends ${name}`;
  return lines.join('\n');
}

export function readSpiceComponent(text) {
  const problems = [], fail = (kind, params = {}, line) => { problems.push({ kind, params, ...(line ? { line } : {}) }); return { ok: false, name: '', definition: '', pins: '', sparams: '', sha256: '', problems }; };
  let info, fences;
  try { info = componentInfo(text); fences = spiceFences(text); } catch (e) { problems.push({ message: String(e?.message ?? e) }); return { ok: false, problems }; }
  if (!fences.length) return fail('noSpice');
  if (fences.length > 1) return fail('manySpice');
  const cards = cardsOf(fences[0]), body = cards.map((c) => c.text);
  if (fences[0].length > DEFINITION_MAX) return fail('spiceTooBig', { kb: DEFINITION_MAX / 1024 });
  for (const c of cards) { const h = headOf(c.text); if (h[0] === '.' && !ALLOWED.has(h)) return fail('spiceDirective', { name: h }); }
  const definition = body.join('\n');
  if (!isDefinition(definition)) return fail('oneSubckt');
  const { ports, params } = header(body[0]);
  if (!ports.length) return fail('subcktNoPins');
  if (ports.length > SUBCKT_MAX_PINS) return fail('subcktPins', { max: SUBCKT_MAX_PINS });
  const names = pinNames(ports), wanted = parsePins(PINS_LINE.exec(fences[0])?.[1] ?? '').pins;
  const sides = wanted?.length === names.length && wanted.every((p, i) => p.name === names[i]) ? wanted : defaultPins(names);
  const own = renameDefinition(definition, info.name);
  try {
    const x = expandNetlistText(['component', `X1 ${ports.map((_, i) => `n${i + 1}`).join(' ')} ${info.name}`, own, '.end', ''].join('\n'), { files: {} });
    const bad = x.diagnostics.find((d) => d.severity === 'error');
    if (bad) { problems.push({ message: bad.message }); return { ok: false, problems }; }
    parseNetlist(x.text);
  } catch (e) { problems.push({ message: String(e?.message ?? e) }); return { ok: false, problems }; }
  return { ok: true, name: info.name, definition: own, pins: pinsText(sides), sparams: normalizeSparams(params.join(' ')) ?? '', sha256: componentHash(text), problems };
}

/**
 * Os parâmetros do bloco que leva o componente. `blocks`: os parâmetros dos blocos `spice_subckt` do circuito; `taken`: os outros nomes de
 * subcircuito em uso. A mesma definição reaproveita o nome que já tem; outra, com o mesmo nome, entra com nome próprio (`buck_2`).
 */
export function placeSpiceComponent(component, { blocks = [], taken = [], origin = null } = {}) {
  const params = (name) => ({ subckt: name, pins: component.pins, sparams: component.sparams, libraryFile: '', definition: renameDefinition(component.definition, name), origin: origin ? JSON.stringify(origin) : '' });
  const base = lc(component.name), variant = (n) => lc(n) === base || (lc(n).startsWith(`${base}_`) && /^\d+$/.test(n.slice(base.length + 1)));
  const same = blocks.find((b) => b.definition && variant(b.subckt) && b.definition === renameDefinition(component.definition, b.subckt));
  if (same) return params(same.subckt);
  const used = new Set([...blocks.map((b) => b.subckt), ...taken].map(lc));
  let n = component.name;
  for (let i = 2; used.has(lc(n)); i++) n = `${component.name}_${i}`;
  return params(n);
}
/**
 * Os parâmetros novos de um bloco cuja cópia passa a ser a do componente, com o mesmo nome no circuito, ou {missing: [pinos]}. Os pinos que o bloco
 * tinha precisam continuar, na mesma ordem (os fios estão ligados a eles); os novos vêm depois. Ficam o lado de cada pino e o valor dos parâmetros.
 */
export function updateSpiceComponent(params, component, origin) {
  const old = parsePins(params.pins).pins ?? [], now = parsePins(component.pins).pins;
  const missing = old.filter((p, i) => now[i]?.name !== p.name).map((p) => p.name);
  if (missing.length) return { missing };
  const pairs = (t) => new Map(String(t ?? '').split(/\s+/).filter(Boolean).map((x) => [x.slice(0, x.indexOf('=')), x])), mine = pairs(params.sparams);
  const pins = now.map((p, i) => (old[i] ? { ...p, side: old[i].side } : { ...p, side: p.side === 'b' && old.some((q) => q.side === 'b') ? 'l' : p.side }));
  return { params: { pins: pinsText(pins), sparams: [...pairs(component.sparams)].map(([k, x]) => mine.get(k) ?? x).join(' '), definition: renameDefinition(component.definition, params.subckt), origin: JSON.stringify(origin) } };
}
/** De onde veio o componente de um bloco, ou null. */
export function originOf(params) {
  try { const o = JSON.parse(params?.origin || 'null'); return o && typeof o === 'object' && !Array.isArray(o) ? o : null; } catch { return null; }
}

/* ----------------------------- do circuito ou da pasta para a biblioteca ----------------------------- */
/** As definições de primeiro nível de um texto: subcircuitos, modelos, parâmetros e funções, por nome. */
function definitions(text) {
  const subs = new Map(), models = new Map(), names = new Map(), cards = cardsOf(text).map((c) => c.text);
  for (let i = 0; i < cards.length; i++) {
    const h = headOf(cards[i]), w = splitTokens(cards[i]);
    if (h === '.subckt') {
      const from = i;
      for (let depth = 1; depth > 0 && ++i < cards.length;) { const k = headOf(cards[i]); if (k === '.subckt') depth++; else if (k === '.ends') depth--; }
      if (w[1] && !subs.has(lc(w[1]))) subs.set(lc(w[1]), cards.slice(from, i + 1));
    } else if (h === '.model' && w[1]) { if (!models.has(lc(w[1]))) models.set(lc(w[1]), [cards[i]]); }
    else if (/^\.(params?|func)$/.test(h)) for (const m of cards[i].replace(/^\S+\s+/, '').matchAll(/(?:^|[\s,])([A-Za-z_]\w*)\s*(?:=|\()/g)) names.set(lc(m[1]), [cards[i]]);
  }
  return { subs, models, names };
}
const subcktOf = (card) => { const w = splitTokens(card), eq = w.findIndex((t, i) => i > 0 && (t.includes('=') || /^params:?$/i.test(t))); return w[(eq < 0 ? w.length : eq) - 1]; };
/**
 * O corpo de um subcircuito com o que ele usa das fontes (`sources`, na ordem de busca) posto dentro dele, para a definição valer sozinha. O
 * escopo de um subcircuito não vê os parâmetros nem os modelos de quem o contém, então cada um leva os seus.
 */
function selfContained(body, sources, defs = sources.map(definitions), chain = []) {
  const own = definitions(body.join('\n')), added = new Map(), queue = [...body];
  const find = (kind, name) => {
    const k = lc(name), id = `${kind}:${k}`;
    if (own[kind].has(k) || added.has(id)) return;
    const d = defs.find((x) => x[kind].has(k))?.[kind].get(k);
    if (!d) return;
    if (kind !== 'subs') { added.set(id, d); queue.push(...d); return; }
    if (chain.includes(k)) throw new SpiceComponentError('cycle');
    added.set(id, [d[0], ...selfContained(d.slice(1, -1), sources, defs, [...chain, k]), d.at(-1)]);
  };
  while (queue.length) {
    const card = queue.shift(), h = headOf(card);
    if (h[0] === 'x') find('subs', subcktOf(card));
    else if (/^[dqmjsw]/.test(h)) for (const t of splitTokens(card).slice(3)) find('models', t);
    for (const m of card.matchAll(/[A-Za-z_]\w*/g)) find('names', m[0]);
  }
  return [...new Set([...added.values()].map((d) => d.join('\n'))), ...body];
}
function componentText({ name, title, ports, params = [], body, pins }) {
  const t = Object.fromEntries(Object.entries(title ?? {}).filter(([, v]) => v));
  const block = [`model ${name}`, '  ```spice', ...(pins ? [`  * @pins ${pins}`] : []), `  .subckt ${[name, ...ports, ...params].join(' ')}`, ...body.join('\n').split('\n').map((l) => `  ${l}`), `  .ends ${name}`, '  ```', 'end'].join('\n');
  const text = Object.keys(t).length ? withNameAndTitle(block, { name, title: t }) : block, r = readSpiceComponent(text);
  if (!r.ok) { const p = r.problems[0]; throw p.kind ? new SpiceComponentError(p.kind, p.params) : new SpiceComponentError('invalid', { message: p.message }); }
  return text;
}
export function componentFromSubckt({ name, title, source, subckt, files = null, pins = null }) {
  const def = definitions(source).subs.get(lc(subckt));
  if (!def) throw new SpiceComponentError('missingSubckt', { name: subckt });
  const { ports, params } = header(def[0]);
  return componentText({ name, title, ports, params, body: selfContained(def.slice(1, -1), [source, ...Object.values(files ?? {})]), pins });
}
/** `pins`: [{node, side}], os nós com rótulo que viram pinos, na ordem. */
export function componentFromCircuit({ name, title, netlist, pins, files = null }) {
  if (!pins.length) throw new SpiceComponentError('noLabels');
  const cards = cardsOf(netlist.slice(netlist.indexOf('\n') + 1)).map((c) => c.text);   // a primeira linha é o título
  const body = [];
  let depth = 0;
  for (const c of cards) {
    const h = headOf(c);
    if (h === '.subckt') depth++;
    if (h[0] !== '.' || ALLOWED.has(h) || depth > 0) body.push(c);   // análises, medidas e .include ficam no circuito
    if (h === '.ends') depth--;
  }
  if (!body.some((c) => c[0] !== '.')) throw new SpiceComponentError('emptyCircuit');
  const names = pinNames(pins.map((p) => p.node));
  return componentText({ name, title, ports: pins.map((p) => p.node), body: selfContained(body, Object.values(files ?? {})), pins: pinsText(pins.map((p, i) => ({ name: names[i], side: p.side }))) });
}
