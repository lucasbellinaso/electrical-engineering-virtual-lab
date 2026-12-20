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
 *   canonicalDescriptor(d, entry)              -> {source, ref, params: {nome: {expr, value?}}, pins} (a forma do IR)
 *   externalDescriptor(d, format)              -> {source, ref, params: {nome: valor | {expr}}, pins} (a forma de entrada e de saída)
 *   withChoicePins(d, paramCall)               -> o descritor com o pins= do candidato de `choices` quando não traz o seu
 *   elaborateModels(tree, {values, add})       -> troca as instâncias na árvore; os problemas vão por `add(kind, nó, params)`
 * @module evlm/resolve-models
 */
import { component as catalogComponent, componentTypes, closest } from './catalog.js';
import { parseEvlm } from './parser.js';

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

/** Limites de um descritor dado de fora (janela, linha de comando, AI Connection, EEVL Scripts): nada de percorrer o que não é dado. */
export const DESCRIPTOR_LIMITS = Object.freeze({ params: 64, pins: 64, text: 1000, ref: 256, elements: 65536, row: 4096 });
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const plainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
const finite = (x) => typeof x === 'number' && Number.isFinite(x);

/**
 * Nó de expressão para um valor dado de fora, na posição `at`, ou `null` quando o valor não é um dos tipos aceitos: número finito,
 * lógico, texto, vetor de números finitos ou matriz retangular de números finitos (no máximo duas dimensões), ou `{expr: 'texto'}`,
 * uma expressão do .evlm lida pelo leitor (nunca avaliada como código). Nunca devolve um nó com `null` dentro.
 */
function literalNode(v, at) {
  const pos = { line: at?.line ?? 1, col: at?.col ?? 1 };
  const num = (x) => (x < 0 ? { type: 'unary', op: '-', value: { type: 'number', value: -x, raw: String(-x), ...pos }, ...pos } : { type: 'number', value: x, raw: String(x), ...pos });
  if (finite(v)) return num(v);
  if (typeof v === 'boolean') return { type: 'name', name: String(v), ...pos };
  if (typeof v === 'string') return v.length <= DESCRIPTOR_LIMITS.text ? { type: 'string', value: v, ...pos } : null;
  if (Array.isArray(v)) {
    if (!v.length || v.length > DESCRIPTOR_LIMITS.row) return null;
    const matrix = Array.isArray(v[0]);
    const rows = matrix ? v : [v];
    if (matrix && !rows.every((r) => Array.isArray(r))) return null;   // misturar números e linhas: [[1, 2], 3]
    const width = rows[0].length;
    if (!width || width > DESCRIPTOR_LIMITS.row || rows.length * width > DESCRIPTOR_LIMITS.elements) return null;
    if (!rows.every((r) => r.length === width && r.every(finite))) return null;   // retangular, só números finitos (nada de [[1]] dentro de linha)
    return { type: 'list', rows: rows.map((r) => r.map(num)), ...pos };
  }
  if (plainObject(v) && Object.keys(v).length === 1 && typeof v.expr === 'string') return exprNode(v.expr, pos);
  return null;
}

/** Uma expressão em texto (`{expr: 'Rl*2'}`), lida pelo leitor do .evlm como o lado direito de uma linha; `null` se não for uma expressão. */
function exprNode(text, pos) {
  if (!text.trim() || text.length > DESCRIPTOR_LIMITS.text || /[\n\r]/.test(text)) return null;
  const r = parseEvlm(`__valor = ${text}\n`, { fragment: true });
  const items = r.items ?? [];
  if (r.errors.length || items.length !== 1 || items[0].type !== 'statement' || !items[0].value) return null;
  let bad = false;
  const place = (n) => {
    if (Array.isArray(n)) { n.forEach(place); return; }
    if (n === null || typeof n !== 'object') return;
    if (n.type === 'call' && n.callee === DESCRIPTOR) bad = true;
    if ('line' in n) { n.line = pos.line; n.col = pos.col; }
    delete n.span;
    for (const k of Object.keys(n)) if (n[k] && typeof n[k] === 'object') place(n[k]);
  };
  place(items[0].value);
  return bad ? null : items[0].value;
}

/**
 * Descritor de um valor dado de fora: `{source?, ref, params?: {nome: valor}, pins?: {porta: porta}}` (o envelope do EEVL Scripts, com
 * `evlm: 'model/1'`, também serve). Confere a forma inteira antes de percorrer qualquer parte; um problema vira `{error: 'modelValue',
 * at, detail}`, com `detail` dizendo onde (`params.R`, `pins.p`, `ref`...).
 */
export function descriptorFromValue(v, at) {
  const fail = (detail) => ({ error: 'modelValue', at, detail });
  if (!plainObject(v)) return fail('{source, ref, params, pins}');
  for (const k of Object.keys(v)) if (!['evlm', 'source', 'ref', 'params', 'pins'].includes(k)) return fail(k);
  if (v.evlm !== undefined && v.evlm !== DESCRIPTOR_TAG) return fail('evlm');
  if (typeof v.ref !== 'string' || !v.ref.trim() || v.ref.length > DESCRIPTOR_LIMITS.ref) return fail('ref');
  if (v.source !== undefined && typeof v.source !== 'string') return fail('source');
  const source = v.source ?? originOf({ type: 'string', value: v.ref })?.source;
  if (!['catalog', 'local', 'file', 'library'].includes(source)) return fail('source');
  if (v.params !== undefined && !plainObject(v.params)) return fail('params');
  if (v.pins !== undefined && !plainObject(v.pins)) return fail('pins');
  const pe = Object.entries(v.params ?? {}), pp = Object.entries(v.pins ?? {});
  if (pe.length > DESCRIPTOR_LIMITS.params) return fail('params');
  if (pp.length > DESCRIPTOR_LIMITS.pins) return fail('pins');
  const params = [];
  for (const [name, x] of pe) {
    if (!IDENT.test(name)) return fail(`params.${name}`);
    const value = literalNode(x, at);
    if (!value) return fail(`params.${name}`);
    params.push({ name, value, line: at?.line ?? 1, col: at?.col ?? 1 });
  }
  const pins = {};
  for (const [a, b] of pp) {
    if (!IDENT.test(a) || typeof b !== 'string' || !IDENT.test(b)) return fail(`pins.${a}`);
    pins[a] = b;
  }
  return { source, ref: source === 'local' && v.ref.startsWith('#') ? v.ref.slice(1) : v.ref, params, pins, node: at };
}

/**
 * O descritor como valor externo, o mesmo formato que `descriptorFromValue` lê, para devolver a quem chamou (AI Connection, EEVL Scripts)
 * sem mudar tipo nem sentido: número, lógico, texto e matriz literais ficam como valores; qualquer outra coisa (um nome, uma conta) fica
 * `{expr: 'texto'}`, para continuar seguindo os parâmetros do modelo pai. O IR guarda outra forma, `{expr, value?}` (canonicalDescriptor).
 */
export function externalDescriptor(d, format) {
  const literal = (n) => {
    if (n.type === 'number') return n.value;
    if (n.type === 'unary' && n.op === '-' && n.value?.type === 'number') return -n.value.value;
    if (n.type === 'string') return n.value;
    if (n.type === 'name' && (n.name === 'true' || n.name === 'false')) return n.name === 'true';
    if (n.type === 'list' && n.rows.length && n.rows[0].length && n.rows.every((r) => r.length === n.rows[0].length)) {
      const rows = n.rows.map((r) => r.map(literal));
      if (rows.flat().every(finite)) return rows.length === 1 ? rows[0] : rows;
    }
    return undefined;
  };
  const params = Object.fromEntries(d.params.map((k) => { const x = literal(k.value); return [k.name, x === undefined ? { expr: format(k.value) } : x]; }));
  return { source: d.source, ref: d.ref, params, pins: { ...d.pins } };
}

/**
 * Forma do IR de um descritor: `{source, ref, params: {nome: {expr, value?}}, pins}`, como as outras expressões do IR (`expr` é o texto,
 * `value` o valor quando dá para calcular sem simular; `entry(nó)` faz essa conta). Não é o formato de entrada: para devolver um
 * descritor a quem chamou, use `externalDescriptor`.
 */
export function canonicalDescriptor(d, entry = (n) => ({ expr: JSON.stringify(n) })) {
  return { source: d.source, ref: d.ref, params: Object.fromEntries(d.params.map((k) => [k.name, entry(k.value)])), pins: { ...d.pins } };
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

/** O tipo que um descritor escolhe, sem diagnóstico (para achar a interface que o modelo padrão define). */
const targetOf = (d, submodel) => (d.error ? null : d.source === 'catalog' ? (catalogComponent(d.ref) ? { kind: 'catalog', type: d.ref } : null)
  : d.source === 'local' ? (submodel(d.ref) ? { kind: 'submodel', type: d.ref } : null) : null);

/**
 * As portas da interface: as do submodelo de `interface=` ou, sem ele, as que o modelo padrão mostra (as suas portas, com o nome que o
 * `pins=` do padrão lhes dá). `null` quando não dá para saber (o padrão não existe ou vem de arquivo).
 */
function interfacePorts(contract, dflt, submodel) {
  if (contract) return { name: contract.name, ports: statementsOf(contract, 'ports').map((x) => x.name) };
  const t = targetOf(dflt, submodel);
  if (!t) return null;
  // as portas que o pins= do padrão cita, com o nome da interface, e as outras pelo próprio nome
  const targeted = new Set(Object.values(dflt.pins));
  return { name: shown(dflt), ports: [...new Set([...Object.keys(dflt.pins), ...portsOf(t, submodel).filter((x) => !targeted.has(x))])] };
}

/**
 * O mapeamento efetivo de um descritor: cada porta da interface vai para a porta que o `pins=` diz ou, sem entrada, para a de mesmo nome.
 * Confere que cada porta citada existe no modelo, que cada chave é porta da interface e que o mapeamento inteiro (explícito e implícito)
 * é um para um. Domínio, direção e dimensão de cada par ficam para a etapa B.
 */
function checkPins(d, target, iface, name, call, add, submodel) {
  const at = d.node ?? call, ports = portsOf(target, submodel), value = shown({ source: target.kind === 'catalog' ? 'catalog' : 'local', ref: target.type });
  for (const [from, to] of Object.entries(d.pins)) {
    if (iface && !iface.ports.includes(from)) add('modelPinsKey', at, { name, port: from, iface: iface.name, ports: iface.ports.join(', '), did: closest(from, iface.ports) ?? undefined });
    if (!ports.includes(to)) add('modelPinsTarget', at, { name, value, port: to, ports: ports.join(', '), did: closest(to, ports) ?? undefined });
  }
  // explícito + implícito: as portas da interface que o pins= não cita vão pelo mesmo nome (uma que o modelo não tem é assunto da etapa B)
  const from = iface ? [...new Set([...iface.ports, ...Object.keys(d.pins)])] : Object.keys(d.pins);
  const reach = new Map();
  for (const f of from) {
    const to = Object.hasOwn(d.pins, f) ? d.pins[f] : f;
    if (!ports.includes(to)) continue;
    reach.set(to, [...(reach.get(to) ?? []), f]);
  }
  for (const [to, list] of reach) if (list.length > 1) add('modelPinsTwice', at, { name, value, port: to, from: list.join(', ') });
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
      if (d.error) { add(d.error, d.at, { name: s.name, detail: d.detail ?? '-' }); continue; }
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
      if (target) checkPins(d, target, interfacePorts(contract, withChoicePins(descriptorFromCall(call.args[0]), call), submodel), s.name, call, add, submodel);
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
        // na instância, o mapeamento efetivo também é um para um: dois argumentos que chegam ao mesmo pino (um renomeado por pins= e
        // outro pelo próprio nome) são erro aqui, mesmo quando a interface não diz quais portas existem
        const byName = new Map();
        for (const k of call.kwargs) byName.set(k.name, [...(byName.get(k.name) ?? []), k]);
        for (const [to, list] of byName) {
          if (list.length > 1 && list.some((k) => k.iface)) add('modelPinsTwice', call, { name: p.statement.name, value: shown({ source: p.target.kind === 'catalog' ? 'catalog' : 'local', ref: p.target.type }), port: to, from: list.map((k) => k.iface ?? k.name).join(', ') });
        }
      }
    }
    for (const child of m.items.filter((i) => i.type === 'model')) visit(child, scope, false);
  };
  visit(tree.model, [], true);
  return { models: info };
}
