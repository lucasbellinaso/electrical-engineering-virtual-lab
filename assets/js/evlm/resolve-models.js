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
      // choices: a lista de descritores permitidos; vale a origem e a referência (os parâmetros internos podem mudar)
      const ch = call.kwargs.find((k) => k.name === 'choices')?.value;
      if (ch?.type === 'list') {
        const opts = ch.rows.flat().filter(isDescriptorCall).map((c) => descriptorFromCall(c)).filter((x) => !x.error);
        const key = (x) => `${x.source}:${x.ref}`;
        if (opts.length && !opts.some((o) => key(o) === key(d))) add('badChoice', d.node ?? call, { value: d.ref, arg: s.name, choices: opts.map((o) => o.ref).join(', '), did: closest(d.ref, opts.map((o) => o.ref)) ?? undefined });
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
      params.set(s.name, { descriptor: d, call, statement: s, target, contract, given });
    }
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
