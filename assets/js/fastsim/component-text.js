/**
 * Componentes com escolhas (docs/EVLIB.md, seção 3): os que têm `variants`, um parâmetro estrutural ou um parâmetro de modelo (`component(...)`).
 * O editor desenha só a opção padrão deles, e um desenho não guarda as outras. Por isso eles vão e voltam da biblioteca pelo TEXTO: o bloco
 * `model ... end` como foi escrito, com todas as opções, entra no .evlm do circuito, e cada instância escolhe a sua (expand.js, `instances`).
 *
 *   choiceOf(ir, keys)                        -> {kind: 'variants' | 'structural' | 'replaceable', params: {name}} da primeira escolha, ou null
 *   blockFromView(view, key, {name, title, provenance}) -> o bloco do componente, tirado do texto da vista, com as peças de fora que ele usa
 *   placeText(doc, component, provenance)     -> {key, added, view} com o bloco no fim do modelo principal; o igual é reaproveitado
 *   updateText(doc, key, component, provenance) -> {view} com o bloco `key` trocado, no mesmo lugar e com o mesmo nome
 * `doc` é o documento .evlm (evlm/edit.js), já com as mudanças do diagrama escritas nele. Lança TextError; nada muda nesse caso.
 * @module fastsim/component-text
 */
import { parseEvlm } from '../evlm/parser.js';
import { isDescriptorCall, uniqueModelNames } from '../evlm/resolve-models.js';
import { provenanceLine } from '../evlm/fastsim-print.js';
import { componentHash, withTexts } from '../component-library/format.js';

export class TextError extends Error { constructor(kind, params = {}) { super(kind); this.kind = kind; this.params = params; } }

/** A primeira escolha que muda como o componente é montado, entre os modelos `keys` do IR. */
export function choiceOf(ir, keys) {
  for (const k of keys) {
    const m = ir?.models?.[k];
    if (!m) continue;
    if (m.variants) return { kind: 'variants', params: { name: Object.keys(m.variants)[0] } };
    for (const [name, p] of Object.entries(m.parameters ?? {})) {
      if (p.structural) return { kind: 'structural', params: { name } };
      if (p.kind === 'model') return { kind: 'replaceable', params: { name } };
    }
  }
  return null;
}

/* ----------------------------- a árvore ----------------------------- */
const childrenOf = (m) => m.items.filter((i) => i.type === 'model');
const within = (m) => [m, ...childrenOf(m).flatMap(within)];
/** A árvore do texto com os nomes próprios da vista (`m.name`; o escrito fica em `m.sourceName`), e o pai de cada modelo. */
function treeOf(text) {
  const { model, errors } = parseEvlm(text);
  if (!model || errors.length) throw new TextError('invalid', { message: errors[0]?.message ?? '' });
  uniqueModelNames(model);
  const all = new Map(within(model).map((m) => [m.name, m])), parent = new Map();
  for (const m of all.values()) for (const c of childrenOf(m)) parent.set(c, m);
  return { root: model, all, parent };
}
/** Os modelos do arquivo que as linhas de `m` citam, em qualquer opção: instâncias, `component(...)` e `interface=`. As de dentro dele não contam. */
function citedBy(m, all) {
  const out = new Set(), cite = (n) => { if (all.has(n)) out.add(all.get(n)); };
  const visit = (n) => {
    if (Array.isArray(n)) { n.forEach(visit); return; }
    if (n === null || typeof n !== 'object' || n.type === 'model') return;
    if (n.type === 'call') cite(n.callee);
    if (isDescriptorCall(n)) {
      const a = n.args[0], ref = a?.type === 'name' ? a.name : a?.type === 'string' ? a.value.trim() : '';
      if (a?.type === 'string' && /\.evlm(#|$)/i.test(ref)) throw new TextError('file', { name: ref });   // a biblioteca é um arquivo só
      cite(ref.replace(/^#/, ''));
    }
    if (n.type === 'call' && n.callee === 'param') { const i = n.kwargs.find((k) => k.name === 'interface')?.value; if (i?.type === 'name') cite(i.name); }
    for (const [k, v] of Object.entries(n)) if (k !== 'span' && v && typeof v === 'object') visit(v);
  };
  m.items.filter((i) => i.type !== 'model').forEach(visit);
  return out;
}
/** Tudo o que os modelos de `start` citam, direta ou indiretamente (eles incluídos). */
function reached(start, all) {
  const seen = new Set(), queue = [...start];
  while (queue.length) { const m = queue.pop(); if (seen.has(m)) continue; seen.add(m); queue.push(...citedBy(m, all)); }
  return seen;
}
const lineStart = (text, at) => text.lastIndexOf('\n', at - 1) + 1;
/** O bloco de um modelo sem o recuo que ele tem no arquivo; `cuts` são os trechos (linhas inteiras) que ficam de fora. */
function blockText(text, m, cuts = []) {
  let [a, b] = m.span, s = text.slice(a, b);
  for (const [from, to] of cuts.map((i) => i.span).sort((x, y) => y[0] - x[0])) {
    const end = text.indexOf('\n', to);
    s = s.slice(0, lineStart(text, from) - a) + s.slice((end < 0 ? b : end + 1) - a);
  }
  const pad = a - lineStart(text, a), lines = s.replace(/\r\n?/g, '\n').split('\n');
  return lines.map((l, i) => (i ? l.slice(Math.min(pad, /^[ \t]*/.exec(l)[0].length)) : l)).join('\n');   // o resto como escrito: um espaço ou uma linha em branco pode estar no código de uma cerca
}
const indented = (block) => block.split('\n').map((l) => (l ? `  ${l}` : l));
const beforeEnd = (block, blocks) => { const L = block.split('\n'), end = L.pop(); return [...L, ...blocks.flatMap((b) => ['', ...indented(b)]), end].join('\n'); };
/** O bloco com outra linha de procedência (ou sem nenhuma), logo depois do nome. */
function withProvenance(block, provenance) {
  const head = 'evlm 1\nmodel w\n', src = `${head}${block}\nend\n`, node = parseEvlm(src).model.items.find((i) => i.type === 'model');
  const clean = blockText(src, node, node.items.filter((i) => i.type === 'statement' && i.name === 'provenance')), line = provenanceLine(provenance);
  if (!line) return clean;
  const at = clean.indexOf('\n');
  return `${clean.slice(0, at)}\n  ${line}${clean.slice(at)}`;
}

/* ----------------------------- do circuito para a biblioteca ----------------------------- */
/** O que é do circuito, e não do componente. */
const OF_CIRCUIT = new Set(['simulation', 'analysis', 'system', 'probes', 'checks', 'scenarios']);
const ofCircuit = (i) => ((i.type === 'statement' || i.type === 'section') && OF_CIRCUIT.has(i.name)) || (i.type === 'fence' && i.lang === 'evls' && i.target === 'post');

export function blockFromView(view, key, { name, title, provenance } = {}) {
  const { all, parent } = treeOf(view.text), top = all.get(key);
  if (!top) throw new TextError('missing', { name: key });
  const own = new Set(within(top)), used = reached([top], all), isRoot = !parent.has(top);
  if ([...used].some((m) => m !== top && citedBy(m, all).has(top)) || citedBy(top, all).has(top)) throw new TextError('cycle');
  // as peças de fora entram no bloco; do modelo principal saem os submodelos que ele não usa
  const outer = [...used].filter((m) => !own.has(m) && ![...used].some((o) => o !== m && !own.has(o) && within(o).includes(m)));
  const unused = isRoot ? childrenOf(top).filter((c) => !within(c).some((m) => used.has(m))) : [];
  const written = (m) => m.sourceName ?? m.name, names = new Set(childrenOf(top).map(written));
  for (const m of outer) { if (names.has(written(m))) throw new TextError('twice', { name: written(m) }); names.add(written(m)); }
  const block = beforeEnd(blockText(view.text, top, [...top.items.filter(ofCircuit), ...unused]), outer.map((m) => blockText(view.text, m, m.items.filter(ofCircuit))));
  return withTexts(withProvenance(block, provenance), { name, ...(title ? { title } : {}) });
}

/* ----------------------------- da biblioteca para o circuito ----------------------------- */
/** O conteúdo de um bloco, sem o nome que ele tem. */
const identity = (block) => componentHash(withTexts(block, { name: 'c' }));
/** Os submodelos que a vista já tinha têm de continuar iguais na nova: um nome repetido poderia trocar um pelo outro. */
function keepsTheRest(before, after, except = new Set()) {
  for (const [k, m] of Object.entries(before.model.submodels ?? {})) if (!except.has(k) && JSON.stringify(after.model.submodels?.[k]) !== JSON.stringify(m)) throw new TextError('twice', { name: k });
}
const errorsOf = (v) => [...v.problems.syntax, ...v.problems.validation.filter((p) => p.severity === 'error'), ...v.problems.engine];
/**
 * A vista do texto novo só serve sem erros que o de antes não tinha: uma instância pode ter escolhido um tipo que a versão nova não tem, ou um valor
 * fora dos limites dela. Uma porta nova por ligar não impede: ela se liga no diagrama, como nos outros componentes.
 */
const checked = (before, except) => (after) => {
  if (after.stale || !after.model) throw new TextError('invalid', { message: after.problems.syntax[0]?.message ?? '' });
  const had = new Set(errorsOf(before).map((p) => p.message)), fresh = errorsOf(after).find((p) => p.kind !== 'missingPin' && !had.has(p.message));
  if (fresh) throw new TextError('conflict', { message: fresh.message });
  keepsTheRest(before, after, except);
};

export function placeText(doc, component, provenance = null) {
  const before = doc.view, { root, all } = treeOf(before.text), wanted = identity(component.text), base = component.key;
  const mine = (n) => n === base || (n.startsWith(`${base}_`) && /^\d+$/.test(n.slice(base.length + 1)));
  const same = childrenOf(root).find((m) => mine(m.name) && !m.sourceName && identity(blockText(before.text, m)) === wanted);
  if (same) return { key: same.name, added: [], view: before };
  const taken = new Set([...all.values()].flatMap((m) => [m.name, m.sourceName]));
  for (const m of within(parseEvlm(`evlm 1\nmodel w\n${component.text}\nend\n`).model).slice(2)) taken.add(m.name);
  let key = base;
  for (let i = 2; taken.has(key); i++) key = `${base}_${i}`;
  const lines = withTexts(withProvenance(component.text, provenance), { name: key }).split('\n');
  const { view } = doc.transaction([['addModel', { model: before.root, lines }]], doc.viewRevision, { accept: checked(before) });
  return { key, added: Object.keys(view.model.submodels).filter((k) => !Object.hasOwn(before.model.submodels ?? {}, k)), view };
}

/** Os nomes dos parâmetros de um bloco. */
const componentParameters = (block) => parseEvlm(`evlm 1\nmodel w\n${block}\nend\n`).model.items.find((i) => i.type === 'model').items.filter((i) => i.type === 'section' && i.name === 'parameters').flatMap((s) => s.statements.map((x) => x.name));
export function updateText(doc, key, component, provenance = null) {
  const before = doc.view, { root, all } = treeOf(before.text), old = all.get(key);
  if (!old || old === root) throw new TextError('missing', { name: key });
  const lines = withTexts(withProvenance(component.text, provenance), { name: old.sourceName ?? key }).split('\n');
  // as peças que só a cópia antiga usava saem com ela
  const inside = within(old), others = reached([...all.values()].filter((m) => !inside.includes(m) && !reached([old], all).has(m)).concat(root), new Map([...all].filter(([k]) => k !== key)));
  const orphans = childrenOf(root).filter((m) => m !== old && reached([old], all).has(m) && !others.has(m));
  const except = new Set([...inside, ...orphans.flatMap(within)].map((m) => m.name));
  // os valores que as instâncias dão a parâmetros que a versão nova não tem saem das linhas delas
  const still = new Set(componentParameters(component.text)), dropped = [], seen = new Set();
  for (const [model, ir] of Object.entries(before.ir.models)) if (!except.has(model)) for (const c of ir.components) {
    if (c.type !== key || seen.has(c.source.span[0])) continue;
    seen.add(c.source.span[0]);
    const id = Object.entries(before.ids[model] ?? {}).find(([, name]) => name === c.name)?.[0] ?? c.name;
    for (const name of Object.keys(before.ir.models[key].parameters)) if (!still.has(name) && c.params[name]) dropped.push(['setFlag', { id, model, name, on: false, all: true }]);
  }
  const { view } = doc.transaction([...dropped, ['setModel', { model: key, lines }], ...orphans.map((m) => ['removeModel', { model: m.name }])], doc.viewRevision, { accept: checked(before, except) });
  return { view };
}
