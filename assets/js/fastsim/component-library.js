/**
 * Os componentes das bibliotecas `.evlib` no FastSim (docs/EVLIB.md, seção 4): um submodelo do editor vira o bloco `model ... end` de uma
 * biblioteca, e o bloco de uma biblioteca vira submodelos do circuito. A biblioteca só alimenta a paleta: o circuito recebe uma cópia do
 * componente e das peças que estão dentro dele, e não depende mais dela.
 *
 *   componentFromModel(model, key, {name, title, view}) -> o texto do bloco (`key` null: o próprio modelo, que precisa ter portas)
 *   readComponent(text, {lang})                         -> {ok, key, submodels, problems, sha256, text, choices}; com `choices`, vai para o circuito pelo texto (component-text.js)
 *   placeComponent(submodels, component, provenance)    -> {submodels, key, added}
 *   updateComponent(model, key, component, provenance)  -> {submodels} com a cópia `key` trocada pela do componente, ou {missing: [portas]}
 *   usedSubmodels(submodels, key)                       -> as peças que `key` usa, direta ou indiretamente
 * @module fastsim/component-library
 */
import { evlmView } from '../evlm/fastsim-view.js';
import { modelLines, printEvlmModel } from '../evlm/fastsim-print.js';
import { sha256Text } from '../evlm/sha256.js';
import { componentHash, normalizedText } from '../component-library/format.js';
import { blockFromView, choiceOf } from './component-text.js';
import { subKeyOf, subTypeName, listSubPorts } from './submodel.js';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const ROOT = 'evlib_component';
export class ComponentError extends Error { constructor(kind, params = {}) { super(kind); this.kind = kind; this.params = params; } }

/** As chaves dos submodelos que um nível usa, na ordem em que aparecem (diagrama e forma de netlist). */
function uses(m, submodels) {
  const out = [];
  for (const c of [...(m.diagram?.components ?? []), ...(m.netlist?.components ?? [])]) {
    const k = subKeyOf(c.type) ?? (Object.hasOwn(submodels, c.type) ? c.type : null);
    if (k !== null && Object.hasOwn(submodels, k) && !out.includes(k)) out.push(k);
  }
  return out;
}
export function usedSubmodels(submodels, key, start = submodels[key]) {
  const out = [];
  const visit = (m) => { for (const k of uses(m, submodels)) if (k !== key && !out.includes(k)) { out.push(k); visit(submodels[k]); } };
  if (start) visit(start);
  return out;
}
/** Uma cópia do nível com os submodelos chamados pelos nomes de `names` (Map chave -> nome). */
function renamed(m, names) {
  const out = structuredClone(m);
  const type = (t) => { const k = subKeyOf(t); return k !== null && names.has(k) ? subTypeName(names.get(k)) : names.has(t) ? names.get(t) : t; };
  for (const list of [out.diagram?.components, out.netlist?.components]) for (const c of list ?? []) c.type = type(c.type);
  return out;
}
const blockOf = (m, name, parts, title) => {
  const { simulation, probes, checks, submodels, ...rest } = m;
  void simulation; void probes; void checks; void submodels;
  if (rest.scripts) rest.scripts = { ...rest.scripts, post: '' };   // o script final é do circuito, não do componente
  return modelLines({ ...rest, ...(title ? { title } : {}), submodels: parts }, { key: name, isRoot: false, subs: {}, notes: [], depth: 0 }).join('\n');
};
/** O conteúdo de um componente sem os nomes que ele e as suas peças têm no circuito: a mesma peça com outro nome tem o mesmo valor. */
function identity(submodels, key) {
  const parts = usedSubmodels(submodels, key), names = new Map([[key, 'c'], ...parts.map((k, i) => [k, `c${i + 1}`])]);
  const level = (k) => { const { name, title, ...rest } = renamed(submodels[k], names); void name; void title; return rest; };
  return sha256Text(normalizedText(blockOf(level(key), 'c', Object.fromEntries(parts.map((k) => [names.get(k), { ...level(k), provenance: undefined }])))));
}

/**
 * O bloco de biblioteca de um submodelo do circuito (ou do próprio modelo, com `key` null). As peças que ele usa vão dentro dele. `view` é
 * a vista do texto .evlm aberto, quando há, com as mudanças do diagrama já escritas: um componente com escolhas (`variants`...) sai desse texto. Lança ComponentError com o motivo.
 */
export function componentFromModel(model, key, { name, title, view = null } = {}) {
  const choices = choiceOf(view?.ir, [key ?? view?.root, ...usedSubmodels(model.submodels ?? {}, key, key === null ? model : model.submodels?.[key])]);
  if (choices) {   // o desenho só tem a opção padrão: o bloco sai do texto, com todas
    const text = blockFromView(view, key ?? view.root, { name, title, provenance: (key === null ? model : model.submodels[key]).provenance }), r = readComponent(text);
    if (!r.ok) throw new ComponentError(r.problems[0].kind ?? 'invalid', r.problems[0].params ?? { message: r.problems[0].message });
    return text;
  }
  let subs = model.submodels ?? {}, top = key === null ? model : subs[key];
  if (!top) throw new ComponentError('missing', { name: key });
  if (Object.values(subs).some((s) => isObj(s.submodels) && Object.keys(s.submodels).length)) {   // peças dentro de peças: a vista do texto as põe lado a lado, com nomes próprios
    const flat = evlmView(printEvlmModel(model).text).model;
    subs = flat.submodels; top = key === null ? flat : subs[key];
  }
  if (!listSubPorts(top).ports.length) throw new ComponentError('noPorts');
  const parts = usedSubmodels(subs, key, top);
  if (key !== null && uses(top, subs).includes(key)) throw new ComponentError('cycle');
  // as peças voltam ao nome do texto (`celula`, não `boost_celula`) quando ele não se repete dentro do componente
  const names = new Map(), taken = new Set();
  for (const k of parts) { const own = view?.ir?.models?.[k]?.sourceName; let n = own && !taken.has(own) && !parts.includes(own) ? own : k; for (let i = 2; taken.has(n); i++) n = `${k}_${i}`; taken.add(n); names.set(k, n); }
  const text = blockOf(renamed(top, names), name, Object.fromEntries(parts.map((k) => [names.get(k), { ...renamed(subs[k], names), name: names.get(k) }])), title);
  const r = readComponent(text);
  if (!r.ok) throw new ComponentError('invalid', { message: r.problems[0]?.message ?? '' });
  return text;
}

/** Lê o bloco de um componente: os submodelos com diagrama, prontos para o editor, e o que impede de usá-lo no FastSim. */
export function readComponent(text, { lang = 'pt-BR' } = {}) {
  const v = evlmView(`evlm 1\nmodel ${ROOT}\n${text}\nend\n`, { lang });
  const problems = [...v.problems.syntax, ...v.problems.validation.filter((p) => p.severity === 'error'), ...v.problems.engine]
    .map((p) => ({ line: Math.max(1, (p.line ?? 3) - 2), message: p.message, code: p.code }));
  const submodels = v.model?.submodels ?? {}, at = Object.entries(v.ir?.models ?? {}).find(([k]) => k !== v.ir.root)?.[0] ?? null;
  if (!problems.length && at && v.ir.reserved) problems.push({ line: 1, kind: 'unusable', params: {} });
  if (!problems.length && !listSubPorts(submodels[at]).ports.length) problems.push({ line: 1, kind: 'noPorts', params: {} });
  return { ok: !problems.length && !!at, key: at, submodels, problems, sha256: problems.length ? '' : componentHash(text), text, choices: choiceOf(v.ir, Object.keys(v.ir?.models ?? {})) };
}

/**
 * Põe a cópia de um componente entre os submodelos do circuito. Cada peça com o mesmo nome e conteúdo de uma que já está lá é reaproveitada; com o
 * mesmo nome e outro conteúdo (outra versão, uma cópia modificada) entra com nome próprio (`buck_2`), e as duas convivem.
 * `submodels` não muda: a resposta traz a biblioteca nova, a chave do componente e as chaves acrescentadas.
 */
export function placeComponent(submodels, component, provenance = null) {
  const from = component.submodels, order = [...usedSubmodels(from, component.key).reverse(), component.key];
  const next = { ...submodels }, names = new Map(), added = [];
  const known = new Map();
  for (const k of Object.keys(submodels)) { try { const id = identity(submodels, k); known.set(id, [...(known.get(id) ?? []), k]); } catch { /* um submodelo que não se escreve não é igual a nenhum */ } }
  for (const k of order) {
    const same = known.get(identity(from, k))?.find((x) => x === k || (x.startsWith(`${k}_`) && /^\d+$/.test(x.slice(k.length + 1))));
    if (same !== undefined) { names.set(k, same); continue; }
    let n = k;
    for (let i = 2; Object.hasOwn(next, n); i++) n = `${k}_${i}`;
    names.set(k, n); next[n] = null; added.push(n);
  }
  for (const k of order) {
    const n = names.get(k);
    if (!added.includes(n) || next[n] !== null) continue;
    next[n] = { ...renamed(from[k], names), name: n };
    if (k === component.key && provenance && !next[n].provenance) next[n].provenance = { ...provenance };
  }
  return { submodels: next, key: names.get(component.key), added };
}

/** As portas da cópia `sub` que o componente não tem mais, ou tem com outro sentido. */
export function missingPorts(sub, component) {
  const ports = (s) => new Map(listSubPorts(s).ports.map((p) => [p.name, p.dir])), now = ports(component.submodels[component.key]);
  return [...ports(sub)].filter(([n, dir]) => now.get(n) !== dir).map(([n]) => n);
}

/**
 * Troca a cópia `key` pelo conteúdo atual do componente, com o mesmo nome no circuito: as instâncias e os fios ficam. As portas que a cópia tinha
 * precisam existir no componente novo (`missing` diz quais faltam, e nada muda). As peças que só a cópia antiga usava saem.
 */
export function updateComponent(model, key, component, provenance = null) {
  const old = model.submodels, missing = missingPorts(old[key], component);
  if (missing.length) return { missing };
  const { [key]: before, ...rest } = old, parts = usedSubmodels(old, key, before);
  // o nome da cópia continua ocupado enquanto as peças novas recebem os seus: uma delas pode chamar-se assim, e a cópia passaria a conter a si mesma
  const p = placeComponent({ ...rest, [key]: {} }, component, provenance), next = { ...p.submodels }, top = next[p.key];
  if (p.added.includes(p.key)) delete next[p.key];
  next[key] = { ...top, name: key, ...(provenance ? { provenance: { ...provenance } } : {}) };
  const used = new Set([...usedSubmodels(next, null, model), ...Object.keys(next).filter((k) => !parts.includes(k)).flatMap((k) => [k, ...usedSubmodels(next, k)])]);
  for (const k of parts) if (!used.has(k)) delete next[k];
  return { submodels: next };
}
