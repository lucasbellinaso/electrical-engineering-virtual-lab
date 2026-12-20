/**
 * Modelos substituíveis do .evlm (docs/evlm/PROPOSTA-MODELOS-SUBSTITUIVEIS.md): parâmetros cujo valor é um modelo inteiro, escrito com o
 * descritor `component(...)`, e instâncias da netlist que usam esse parâmetro no lugar do tipo (`Z1 = Load(p=a, n=gnd)`).
 *
 * A elaboração acontece na árvore lida (antes do validador e da expansão, que continuam os mesmos): cada instância que chama um parâmetro
 * de modelo passa a chamar o tipo escolhido (do catálogo ou um submodelo local), com as portas renomeadas por `pins=` e os parâmetros do
 * descritor por cima dos que o modelo pai escreveu na instância. A chamada guarda o nome do parâmetro em `via`, para as mensagens, o IR e o
 * editor. Nada é texto substituído: os nós continuam apontando para onde foram escritos, então um erro num parâmetro do descritor sai na
 * linha do `param`, e um erro de ligação sai na linha da instância.
 *
 * Origem pelo primeiro argumento, sem ordem de busca: texto terminado em `.evlm` (com `#submodelo` opcional) é arquivo; texto começando
 * por `#` é submodelo local; outro texto é tipo do catálogo; nome sem aspas é submodelo local; `lib.nome` é de uma `library(...)`.
 * Arquivos e bibliotecas entram numa etapa seguinte (PR C da proposta): aqui são um erro claro.
 *
 *   isDescriptorCall(node)                     -> o nó é `component(...)`?
 *   descriptorFromCall(call)                   -> {source, ref, params: [{name, value}], pins: {porta da interface: porta do modelo}} | {error}
 *   descriptorFromValue(value, at)             -> o mesmo, de um valor dado de fora ({source, ref, params, pins}, como o EEVL Scripts manda)
 *   canonicalDescriptor(d, format)             -> {source, ref, params: {nome: texto}, pins} (para o IR e para comparar)
 *   withChoicePins(d, paramCall)               -> o descritor com o pins= do candidato de `choices` quando não traz o seu
 *   elaborateModels(tree, {values, add})       -> troca as instâncias na árvore; os problemas vão por `add(kind, nó, params)`
 * @module evlm/resolve-models
 */
import { component as catalogComponent, componentTypes, closest } from './catalog.js';

/** Nome do descritor nos dois lados (.evlm e EEVL Scripts). */
export const DESCRIPTOR = 'component';
/** Marcador do envelope que o EEVL Scripts manda (campo `evlm`). */
export const DESCRIPTOR_TAG = 'model/1';

export const isDescriptorCall = (n) => n?.type === 'call' && n.callee === DESCRIPTOR;

/** Origem e referência a partir do primeiro argumento do descritor. */
function originOf(a) {
  if (a?.type === 'string') {
    const t = a.value.trim();
    if (/\.evlm(#[^#]*)?$/i.test(t)) return { source: 'file', ref: t };
    if (t.startsWith('#')) return { source: 'local', ref: t.slice(1) };
    return { source: 'catalog', ref: t };
  }
  if (a?.type === 'name') return a.name.includes('.') ? { source: 'library', ref: a.name } : { source: 'local', ref: a.name };
  return null;
}

/** Descritor de uma chamada `component(...)` escrita no .evlm. */
export function descriptorFromCall(call) {
  const o = originOf(call.args[0]);
  if (!o) return { error: 'modelRef', at: call.args[0] ?? call };
  if (call.args.length > 1) return { error: 'modelPositional', at: call.args[1] };
  const params = [], pins = {};
  for (const k of call.kwargs) {
    if (k.name !== 'pins') { params.push(k); continue; }
    if (k.value.type !== 'map') return { error: 'modelPins', at: k.value };
    for (const e of k.value.entries) {
      const to = e.value.type === 'name' ? e.value.name : e.value.type === 'string' ? e.value.value : null;
      if (!to) return { error: 'modelPins', at: e.value };
      pins[e.key] = to;
    }
  }
  return { ...o, params, pins, node: call };
}

/** Nó de expressão para um valor dado de fora (número, texto, lógico, vetor ou matriz), na posição `at`. */
function literalNode(v, at) {
  const pos = { line: at?.line ?? 1, col: at?.col ?? 1 };
  if (typeof v === 'number') return v < 0 ? { type: 'unary', op: '-', value: { type: 'number', value: -v, raw: String(-v), ...pos }, ...pos } : { type: 'number', value: v, raw: String(v), ...pos };
  if (typeof v === 'string') return { type: 'string', value: v, ...pos };
  if (typeof v === 'boolean') return { type: 'name', name: String(v), ...pos };
  if (Array.isArray(v)) {
    const rows = v.length && Array.isArray(v[0]) ? v : [v];
    return { type: 'list', rows: rows.map((r) => r.map((x) => literalNode(x, at))), ...pos };
  }
  return null;
}

/** Descritor de um valor dado de fora: `{source, ref, params?: {nome: valor}, pins?: {porta: porta}}` (o envelope do EEVL Scripts serve). */
export function descriptorFromValue(v, at) {
  if (v === null || typeof v !== 'object' || Array.isArray(v) || typeof v.ref !== 'string') return { error: 'modelValue', at };
  const source = v.source ?? originOf({ type: 'string', value: v.ref })?.source;
  if (!['catalog', 'local', 'file', 'library'].includes(source)) return { error: 'modelValue', at };
  const params = [];
  for (const [name, x] of Object.entries(v.params ?? {})) {
    const value = literalNode(x, at);
    if (!value) return { error: 'modelValue', at };
    params.push({ name, value, line: at?.line ?? 1, col: at?.col ?? 1 });
  }
  const pins = {};
  for (const [a, b] of Object.entries(v.pins ?? {})) { if (typeof b !== 'string') return { error: 'modelValue', at }; pins[a] = b; }
  return { source, ref: source === 'local' && v.ref.startsWith('#') ? v.ref.slice(1) : v.ref, params, pins, node: at };
}

/** Forma canônica (só dados) de um descritor: para o IR, para `choices` e para a chave de cache futura. */
export function canonicalDescriptor(d, format = (n) => JSON.stringify(n)) {
  return { source: d.source, ref: d.ref, params: Object.fromEntries(d.params.map((k) => [k.name, format(k.value)])), pins: { ...d.pins } };
}

const sectionsOf = (m) => [
  ...m.items.filter((i) => i.type === 'section'),
  ...m.items.filter((i) => i.type === 'variants').flatMap((v) => v.cases.flatMap((c) => c.items.filter((i) => i.type === 'section'))),
];
const statementsOf = (m, name) => {
  const out = [];
  const take = (list) => list.forEach((s) => { if (s.type === 'for') take(s.statements); else out.push(s); });
  sectionsOf(m).filter((s) => s.name === name).forEach((s) => take(s.statements));
  return out;
};

/** Identidade da implementação (para `choices`): origem e referência resolvida; os parâmetros e o pins= não entram. */
const identity = (d) => `${d.source}:${d.ref}`;
const shown = (d) => (d.source === 'local' ? `#${d.ref}` : d.ref);
const samePins = (a, b) => Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, v]) => b[k] === v);
const pinsText = (p) => `{${Object.entries(p).map(([a, b]) => `${a}: ${b}`).join(', ')}}`;
const portsOf = (target, submodel) => (target.kind === 'catalog' ? (catalogComponent(target.type)?.ports ?? []).map((x) => x.id)
  : statementsOf(submodel(target.type), 'ports').map((x) => x.name));

/** O descritor com o pins= do candidato de mesma identidade em `choices` quando ele não traz o seu (para o IR, igual à elaboração). */
export function withChoicePins(d, paramCall) {
  if (d.error || Object.keys(d.pins).length) return d;
  const ch = paramCall.kwargs.find((k) => k.name === 'choices')?.value;
  if (ch?.type !== 'list') return d;
  const cand = ch.rows.flat().filter(isDescriptorCall).map((c) => descriptorFromCall(c)).find((o) => !o.error && identity(o) === identity(d));
  return cand && Object.keys(cand.pins).length ? { ...d, pins: { ...cand.pins } } : d;
}

/** O pins= de um descritor: cada porta do modelo existe, o mapeamento é um para um e, com `interface=`, cada chave é porta da interface. */
function checkPins(d, target, contract, name, call, add, submodel) {
  const entries = Object.entries(d.pins);
  if (!entries.length) return;
  const at = d.node ?? call, ports = portsOf(target, submodel), seen = new Set();
  const iface = contract ? statementsOf(contract, 'ports').map((x) => x.name) : null;
  for (const [from, to] of entries) {
    if (iface && !iface.includes(from)) add('modelPinsKey', at, { name, port: from, iface: contract.name, ports: iface.join(', '), did: closest(from, iface) ?? undefined });
    if (!ports.includes(to)) add('modelPinsTarget', at, { name, value: shown({ source: target.kind === 'catalog' ? 'catalog' : 'local', ref: target.type }), port: to, ports: ports.join(', '), did: closest(to, ports) ?? undefined });
    else if (seen.has(to)) add('modelPinsTwice', at, { name, value: target.type, port: to });
    seen.add(to);
  }
}

/**
 * Elabora os parâmetros de modelo de `tree.model` e de todos os submodelos: para cada `P = param(component(...))`, escolhe o descritor
 * (o valor dado de fora em `values[P]`, só no modelo principal, ou o padrão), confere `choices`, e troca as instâncias `X = P(...)`.
 * Devolve `{models: Map(nó do modelo -> Map(nome -> {descriptor, call, target}))}` para o validador e a expansão.
 */
export function elaborateModels(tree, { values = {}, add = () => {} } = {}) {
  const info = new Map();
  if (!tree?.model) return { models: info };
  const visit = (m, parents, top) => {
    const scope = [m, ...parents];
    const submodel = (name) => { for (const s of scope) { const x = s.items.find((i) => i.type === 'model' && i.name === name); if (x) return x; } return null; };
    const visibleSubmodels = () => [...new Set(scope.flatMap((s) => s.items.filter((i) => i.type === 'model').map((i) => i.name)))];
    const params = new Map();
    for (const s of statementsOf(m, 'parameters')) {
      const call = s.value;
      if (call?.type !== 'call' || call.callee !== 'param' || !isDescriptorCall(call.args[0])) continue;
      if (catalogComponent(s.name) || submodel(s.name)) add('modelParamShadows', s, { name: s.name });
      const given = top && Object.hasOwn(values, s.name);
      const d = given ? descriptorFromValue(values[s.name], call.args[0]) : descriptorFromCall(call.args[0]);
      if (d.error) { add(d.error, d.at, { name: s.name }); continue; }
      // choices (seção 3.4 da proposta): vale a identidade da implementação (origem e referência resolvida); os parâmetros internos podem
      // mudar, e um valor sem pins= usa o pins= do candidato de mesma identidade. Dois candidatos da mesma implementação são um erro, e um
      // pins= diferente do candidato também: nada de fusão porta a porta nem de escolha em silêncio.
      const ch = call.kwargs.find((k) => k.name === 'choices')?.value;
      if (ch?.type === 'list') {
        const opts = [];
        for (const c of ch.rows.flat().filter(isDescriptorCall)) {
          const o = descriptorFromCall(c);
          if (o.error) continue;
          if (opts.some((x) => identity(x) === identity(o))) add('modelChoiceTwice', c, { name: s.name, value: shown(o) });
          else opts.push(o);
        }
        const cand = opts.find((o) => identity(o) === identity(d));
        if (opts.length && !cand) add('badChoice', d.node ?? call, { value: shown(d), arg: s.name, choices: opts.map(shown).join(', '), did: closest(shown(d), opts.map(shown)) ?? undefined });
        else if (cand && Object.keys(cand.pins).length) {
          if (!Object.keys(d.pins).length) d.pins = { ...cand.pins };
          else if (!samePins(d.pins, cand.pins)) add('modelPinsConflict', d.node ?? call, { name: s.name, value: shown(d), given: pinsText(d.pins), other: pinsText(cand.pins) });
        }
      }
      // interface=: um submodelo local, só com portas (o contrato); sem ele, o contrato é o do modelo padrão
      const iface = call.kwargs.find((k) => k.name === 'interface')?.value;
      let contract = null;
      if (iface) {
        contract = iface.type === 'name' ? submodel(iface.name) : null;
        if (!contract) add('modelInterface', iface, { name: s.name, value: iface.name ?? '?', did: iface.name ? closest(iface.name, visibleSubmodels()) ?? undefined : undefined });
        else if (statementsOf(contract, 'netlist').length) add('modelInterfaceBody', iface, { name: s.name, value: iface.name });
      }
      let target = null;
      if (d.source === 'catalog') {
        if (catalogComponent(d.ref)) target = { kind: 'catalog', type: d.ref };
        else add('unknownModel', d.node ?? call, { name: s.name, value: d.ref, did: closest(d.ref, [...componentTypes(), ...visibleSubmodels().map((n) => `#${n}`)]) ?? undefined });
      } else if (d.source === 'local') {
        if (submodel(d.ref)) target = { kind: 'submodel', type: d.ref };
        else add('unknownModel', d.node ?? call, { name: s.name, value: `#${d.ref}`, did: closest(d.ref, visibleSubmodels()) ?? undefined });
      } else add('modelSourceLater', d.node ?? call, { name: s.name, value: d.ref });
      if (target) checkPins(d, target, contract, s.name, call, add, submodel);
      params.set(s.name, { descriptor: d, call, statement: s, target, contract, given });
    }
    if (parents.length && statementsOf(m, 'parameters').some((x) => x.name === 'pins')) add('modelPinsReserved', statementsOf(m, 'parameters').find((x) => x.name === 'pins'), { value: m.name });
    info.set(m, params);
    if (params.size) {
      for (const s of statementsOf(m, 'netlist')) {
        const call = s.value;
        if (call?.type !== 'call' || !params.has(call.callee)) continue;
        const p = params.get(call.callee);
        call.via = call.callee;
        if (!p.target) { call.unresolved = true; continue; }
        call.callee = p.target.type;
        // precedência (decisão 2): padrão do modelo < o que o pai escreve na instância < o que o descritor traz
        const own = new Set(p.descriptor.params.map((k) => k.name));
        call.kwargs = [
          ...call.kwargs.filter((k) => !own.has(k.name)).map((k) => (Object.hasOwn(p.descriptor.pins, k.name) ? { ...k, name: p.descriptor.pins[k.name], iface: k.name } : k)),
          ...p.descriptor.params.map((k) => ({ ...k, fromDescriptor: true })),
        ];
      }
    }
    for (const child of m.items.filter((i) => i.type === 'model')) visit(child, scope, false);
  };
  visit(tree.model, [], true);
  return { models: info };
}
