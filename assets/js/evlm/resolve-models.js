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
 *   elaborateModels(tree, {values, add, engine, evaluate, files, path}) -> troca as instâncias na árvore, confere pins= e o contrato de
 *                                                portas, lê os arquivos .evlm de `files`; os problemas vão
 *                                                por `add(kind, nó, params)`
 *   findCycles(tree, add)                      -> submodelos em ciclo, direto ou por um parâmetro de modelo (E120)
 *   duplicateModels(root)                      -> submodelos de mesmo nome no mesmo modelo, no texto como escrito (E105)
 *   uniqueModelNames(root)                     -> um nome próprio para cada submodelo de mesmo nome em modelos diferentes (o texto não muda)
 *   literalOf(nó)                              -> o valor literal de um nó, ou undefined
 * @module evlm/resolve-models
 */
import { component as catalogComponent, componentTypes, closest, portsOf as catalogPorts } from './catalog.js';
import { parseEvlm } from './parser.js';
import { sha256Text } from './sha256.js';
import { canonicalSet, defaultConductors } from './conductors.js';
import { FILE_LIMITS, dirOf, joinPath, splitFileRef } from './files.js';
export { collectFiles, joinPath, dirOf } from './files.js';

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
  const params = Object.fromEntries(d.params.map((k) => { const x = literalOf(k.value); return [k.name, x === undefined ? { expr: format(k.value) } : x]; }));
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
const identity = (d) => (d.source === 'file' ? `file:${joinPath('', splitFileRef(d.ref).path) ?? d.ref}#${splitFileRef(d.ref).sub ?? ''}` : `${d.source}:${d.ref}`);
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

/** Como um modelo escolhido aparece nas mensagens: o tipo do catálogo, `#submodelo` ou o arquivo como foi escrito. */
const labelOf = (t) => t.label ?? (t.kind === 'catalog' ? t.type : `#${t.type}`);

/** O tipo que um descritor escolhe, sem diagnóstico (para achar a interface que o modelo padrão define). */
const targetOf = (d, submodel) => (d.error ? null : d.resolved !== undefined ? d.resolved : d.source === 'catalog' ? (catalogComponent(d.ref) ? { kind: 'catalog', type: d.ref } : null)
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
  return { name: dflt.resolved?.label ?? shown(dflt), ports: [...new Set([...Object.keys(dflt.pins), ...portsOf(t, submodel).filter((x) => !targeted.has(x))])] };
}

/**
 * O mapeamento efetivo de um descritor: cada porta da interface vai para a porta que o `pins=` diz ou, sem entrada, para a de mesmo nome.
 * Confere que cada porta citada existe no modelo, que cada chave é porta da interface e que o mapeamento inteiro (explícito e implícito)
 * é um para um. Domínio, direção e dimensão de cada par ficam para a etapa B.
 */
function checkPins(d, target, iface, name, call, add, submodel) {
  const at = d.node ?? call, ports = portsOf(target, submodel), value = labelOf(target);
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

/* ------------------------------------------------ arquivos .evlm (etapa C): files.js ------------------------------------------------ */
const ROOT_ONLY = new Set(['analysis', 'system', 'simulation']);

/* ------------------------------------------------ contrato de portas (etapa B) ------------------------------------------------ */
const ROLE = { input: 'in', output: 'out', electrical: 'e', mechanical: 'm', thermal: 'th', phasor: 'ph', enable: 'enable', trigger: 'trigger' };
const CALLEE = Object.fromEntries(Object.entries(ROLE).map(([k, v]) => [v, k]));
const wordOf = (n) => (n?.type === 'name' ? n.name : n?.type === 'string' ? n.value : undefined);

/** Valor literal de um nó (número, texto, lógico, matriz de números), ou undefined: o que dá para usar sem avaliar nada. */
export function literalOf(n) {
  if (!n) return undefined;
  if (n.type === 'number') return n.value;
  if (n.type === 'unary' && n.op === '-' && n.value?.type === 'number') return -n.value.value;
  if (n.type === 'string') return n.value;
  if (n.type === 'name' && (n.name === 'true' || n.name === 'false')) return n.name === 'true';
  if (n.type === 'list' && n.rows.length && n.rows[0].length && n.rows.every((r) => r.length === n.rows[0].length)) {
    const rows = n.rows.map((r) => r.map(literalOf));
    if (rows.flat().every(finite)) return rows.length === 1 ? rows[0] : rows;
  }
  return undefined;
}

/** Um valor que a elaboração não sabe (o índice de um `for`, uma variável do `init`): quem depende dele fica sem conferir. */
const UNKNOWN = Symbol('unknown');
const noEval = () => undefined;

/**
 * Os valores dos parâmetros (e constantes) de um modelo, calculados como o validador calcula (`evaluate`, o avaliador de validate.js):
 * `overrides` vem primeiro (o que a instância e o descritor dão, ou os valores da simulação no modelo principal), depois o padrão de
 * cada `param`, que pode ser uma conta sobre os outros. Devolve `nome -> valor | undefined`.
 */
function modelEnv(model, overrides = new Map(), evaluate = noEval) {
  const decl = new Map();
  for (const sec of ['parameters', 'constants']) for (const st of statementsOf(model, sec)) if (st.value?.type === 'call') decl.set(st.name, st.value.args[0]);
  const cache = new Map(), busy = new Set();
  const env = (name) => {
    if (overrides.has(name)) { const v = overrides.get(name); return v === UNKNOWN ? undefined : v; }
    if (cache.has(name)) return cache.get(name);
    const a = decl.get(name);
    if (!a || busy.has(name) || isDescriptorCall(a)) return undefined;
    busy.add(name);
    const v = evaluate(a, env);
    busy.delete(name);
    cache.set(name, v);
    return v;
  };
  return env;
}
/** Os parâmetros de um descritor (e, por baixo, os que a instância escreve), calculados no modelo pai: `nome -> valor | UNKNOWN`. */
function overridesOf(kwargs, parentEnv, evaluate) {
  const out = new Map();
  for (const k of kwargs) { const v = evaluate(k.value, parentEnv); out.set(k.name, v === undefined ? UNKNOWN : v); }
  return out;
}

/**
 * Assinatura de cada porta de um modelo: `{name, kind, size, type?, representation?, optional, conditional}`. `optional`: pode ficar
 * sem ligar por fora (saídas, enable, `when=`); `conditional`: pode nem existir (`when=`). `size` é null quando depende de algo que só a
 * simulação sabe. Devolve null quando a lista de portas inteira depende de parâmetros que não dá para ler (catálogo com `portsFrom`).
 */
function signaturesOf(target, overrides, submodel, engine, evaluate) {
  if (target.kind === 'catalog') {
    const literals = Object.fromEntries([...overrides].filter(([, v]) => v !== UNKNOWN && (finite(v) || typeof v === 'string' || typeof v === 'boolean')));
    const ports = catalogPorts(target.type, literals, engine);
    if (!ports) return null;
    let optional = null;
    try { optional = engine?.optionalPorts?.(target.type, literals) ?? null; } catch { optional = null; }
    return ports.map((x) => ({ name: x.id, kind: x.kind, size: x.vector ? null : 1, optional: !!x.optional || !!optional?.has?.(x.id) || x.kind === 'out' || x.kind === 'th', conditional: false }));
  }
  const model = submodel(target.type);
  return model ? modelSignatures(model, modelEnv(model, overrides, evaluate), evaluate) : null;
}
function modelSignatures(model, env, evaluate) {
  return statementsOf(model, 'ports').filter((st) => st.value?.type === 'call' && ROLE[st.value.callee]).map((st) => {
    const c = st.value, kw = (n) => c.kwargs.find((k) => k.name === n)?.value, kind = ROLE[c.callee];
    const sz = kw('size'), v = sz ? evaluate(sz, env) : 1, size = finite(v) ? v : null;
    const type = wordOf(kw('type')), representation = kind === 'ph' ? wordOf(kw('representation')) ?? 'positive' : undefined;
    const conditional = !!kw('when');
    const cw = kw('conductors'), cs = cw?.type === 'string' ? canonicalSet(cw.value) : null, conductors = kind === 'e' ? (cs?.ok ? cs.set : cw ? undefined : size !== null ? defaultConductors(size) ?? undefined : undefined) : undefined;
    return { name: st.name, kind, size, ...(conductors ? { conductors } : {}), ...(type ? { type } : {}), ...(representation ? { representation } : {}), optional: kind === 'out' || kind === 'enable' || conditional, conditional };
  });
}
/** Uma porta como se escreve no .evlm (`electrical(size=3)`, `input(type=bool)`), para as mensagens nos três idiomas. */
const describe = (x) => {
  const args = [...(x.size !== 1 && x.size !== null ? [`size=${x.size}`] : []), ...(x.conductors && x.conductors !== defaultConductors(x.size) ? [`conductors='${x.conductors}'`] : []), ...(x.type ? [`type=${x.type}`] : []),
    ...(x.representation && x.representation !== 'positive' ? [`representation=${x.representation}`] : [])];
  return `${CALLEE[x.kind] ?? x.kind}(${args.join(', ')})`;
};

/**
 * As assinaturas da interface: as portas do submodelo de `interface=` (com os parâmetros dele, e por cima os que a instância lhe passa)
 * ou, sem ele, as do modelo padrão com o nome que o `pins=` do padrão lhes dá. `{name, ports}`, `{name, unknown: true}` quando o padrão
 * existe mas as portas dependem do que só a simulação sabe, ou null quando não há padrão para olhar.
 */
function interfaceSignatures(contract, dflt, dfltOverrides, submodel, engine, evaluate, instanceOverrides = new Map()) {
  if (contract) {
    const ports = modelSignatures(contract, modelEnv(contract, instanceOverrides, evaluate), evaluate);
    return ports.some((x) => x.size === null) ? { name: contract.name, unknown: true } : { name: contract.name, ports };
  }
  const t = targetOf(dflt, submodel);
  if (!t) return null;
  const sigs = signaturesOf(t, dfltOverrides, submodel, engine, evaluate);
  if (!sigs || sigs.some((x) => x.size === null)) return { name: labelOf(t), unknown: true };
  const back = new Map(Object.entries(dflt.pins).map(([a, b]) => [b, a]));
  return { name: labelOf(t), ports: sigs.map((x) => ({ ...x, name: back.get(x.name) ?? x.name })) };
}

/**
 * O contrato de portas (seção 5 da proposta): cada porta da interface chega, pelo `pins=` ou pelo mesmo nome, a uma porta do modelo com o
 * mesmo domínio e direção, o mesmo `size`, o mesmo `type` e a mesma `representation`; cada porta obrigatória do modelo é alcançada por
 * alguma da interface. Uma porta da interface só pode faltar no modelo quando tem `when=` (pode não existir); uma saída da interface
 * tem de existir no modelo, mesmo que por fora fique sem ligar. Nada de dentro do modelo é comparado. Os problemas saem juntos, um por tipo.
 */
function checkContract(d, target, iface, name, at, add, ctx, overrides) {
  if (!iface || iface.unknown) return;
  const sigs = signaturesOf(target, overrides, ctx.submodel, ctx.engine, ctx.evaluate);
  if (!sigs) return;
  const value = labelOf(target);
  const byName = new Map(sigs.map((x) => [x.name, x])), reached = new Set(), missing = [], wrong = [];
  for (const want of iface.ports) {
    const to = Object.hasOwn(d.pins, want.name) ? d.pins[want.name] : want.name, got = byName.get(to);
    if (!got) { if (!want.conditional) missing.push(to === want.name ? want.name : `${want.name} → ${to}`); continue; }
    reached.add(to);
    const differ = want.kind !== got.kind || (want.size !== null && got.size !== null && want.size !== got.size)
      || (want.conductors && got.conductors && want.conductors !== got.conductors) || (want.type && got.type && want.type !== got.type) || (want.representation && got.representation && want.representation !== got.representation);
    if (differ) wrong.push(`${want.name}${to === want.name ? '' : ` → ${to}`}: ${describe(want)} / ${describe(got)}`);
  }
  const extra = sigs.filter((x) => !reached.has(x.name) && !x.optional).map((x) => x.name);
  if (missing.length) add('modelPortMissing', at, { name, value, iface: iface.name, ports: missing.join(', ') });
  if (wrong.length) add('modelPortMismatch', at, { name, value, iface: iface.name, ports: wrong.join('; ') });
  if (extra.length) add('modelPortExtra', at, { name, value, iface: iface.name, ports: extra.join(', ') });
}

/* ------------------------------------------------ ciclos de submodelos (etapa B) ------------------------------------------------ */
/**
 * Submodelos em ciclo, direto (`laco` com uma instância de `laco`) ou por um parâmetro de modelo (`M = param(component(laco))` dentro de
 * `laco`): um erro na instância que fecha o ciclo, com a cadeia inteira (`laco > M: laco`). Roda depois da elaboração, quando cada
 * instância já chama o modelo escolhido.
 */
export function findCycles(tree, add) {
  if (!tree?.model) return;
  const edges = new Map();
  const walk = (m, parents) => {
    const scope = [m, ...parents];
    const submodel = (n) => { for (const x of scope) { const y = x.items.find((i) => i.type === 'model' && i.name === n); if (y) return y; } return null; };
    edges.set(m, statementsOf(m, 'netlist').filter((st) => st.value?.type === 'call').map((st) => ({ to: submodel(st.value.callee), call: st.value, via: st.value.via })).filter((e) => e.to));
    for (const child of m.items.filter((i) => i.type === 'model')) walk(child, scope);
  };
  walk(tree.model, []);
  const state = new Map(), stack = [], reported = new Set();
  const nameOf = (x) => x.displayName ?? x.name;
  const label = (e) => (e.via ? `${e.via}: ${nameOf(e.to)}` : nameOf(e.to));
  const dfs = (m) => {
    state.set(m, 'open');
    for (const e of edges.get(m) ?? []) {
      if (state.get(e.to) === 'open') {
        const from = stack.findIndex((x) => x.from === e.to);
        const path = [...(from >= 0 ? stack.slice(from) : []), { from: m, edge: e }];
        const chain = [nameOf(e.to), ...path.map((x) => label(x.edge))].join(' > ');
        if (!reported.has(chain)) { reported.add(chain); add('submodelCycle', e.call, { chain }); }
        continue;
      }
      if (state.get(e.to) === 'done') continue;
      stack.push({ from: m, edge: e });
      dfs(e.to);
      stack.pop();
    }
    state.set(m, 'done');
  };
  dfs(tree.model);
}

/**
 * Os submodelos com o nome de outro do **mesmo** modelo (`[{node, name, line}]`, `line` a do primeiro): não há como saber qual a instância
 * quer. É conferido na árvore como foi escrita, antes de uniqueModelNames e de os modelos de um arquivo ficarem lado a lado no principal.
 */
export function duplicateModels(root) {
  const out = [];
  const visit = (m) => {
    const first = new Map();
    for (const c of m.items.filter((i) => i.type === 'model')) {
      if (first.has(c.name)) out.push({ node: c, name: c.name, line: first.get(c.name).line }); else first.set(c.name, c);
      visit(c);
    }
  };
  visit(root);
  return out;
}
/**
 * Dá um nome próprio a cada submodelo cujo nome se repete em outro lugar do arquivo. Um nome vale no modelo que o contém e nos que estão
 * dentro dele (o mais interno ganha), mas o IR e o FastSim têm um espaço de nomes só: sem isto, `celula` de `buck` e `celula` de `boost`
 * seriam a mesma peça. Fica com o nome escrito o que está mais perto do modelo principal (o primeiro, no mesmo nível); os outros viram
 * `boost_celula`, com o nome do texto em `sourceName`. As referências (instâncias, `component(...)`, `interface=`) seguem o escopo. Só a
 * árvore lida muda; sem nomes repetidos, nada muda.
 */
export function uniqueModelNames(root) {
  const childrenOf = (m) => m.items.filter((i) => i.type === 'model');
  const order = [{ m: root, parent: null }];   // em largura: o mais perto do principal primeiro
  for (let i = 0; i < order.length; i++) for (const c of childrenOf(order[i].m)) order.push({ m: c, parent: order[i].m });
  const written = new Set(order.map((x) => x.m.name));
  if (written.size === order.length) return root;
  const taken = new Set(), textName = new Map(order.map((x) => [x.m, x.m.name]));
  for (const { m, parent } of order) {
    const name = m.name;
    if (taken.has(name)) {
      const base = `${parent.name}_${name}`;
      let n = base;
      for (let k = 2; taken.has(n) || written.has(n); k++) n = `${base}_${k}`;
      m.sourceName = name; m.name = n;
    }
    taken.add(m.name);
  }
  const visit = (m, parents) => {
    const scope = [m, ...parents];
    const target = (n) => { for (const s of scope) { const x = childrenOf(s).find((c) => textName.get(c) === n); if (x) return x.name; } return n; };
    const params = statementsOf(m, 'parameters'), own = new Set(params.map((s) => s.name));
    // uma instância que chama um parâmetro de modelo não é uma referência a submodelo
    for (const s of statementsOf(m, 'netlist')) if (s.value?.type === 'call' && !own.has(s.value.callee)) s.value.callee = target(s.value.callee);
    const refs = (n) => {
      if (Array.isArray(n)) { n.forEach(refs); return; }
      if (n === null || typeof n !== 'object') return;
      if (isDescriptorCall(n)) {
        const a = n.args[0];
        if (a?.type === 'name') a.name = target(a.name);
        else if (a?.type === 'string' && a.value.trim().startsWith('#')) a.value = `#${target(a.value.trim().slice(1))}`;
      }
      if (n.type === 'call' && n.callee === 'param') { const k = n.kwargs.find((x) => x.name === 'interface'); if (k?.value?.type === 'name') k.value.name = target(k.value.name); }
      for (const k of Object.keys(n)) if (k !== 'span' && n[k] && typeof n[k] === 'object') refs(n[k]);
    };
    params.forEach((s) => refs(s.value));
    for (const c of childrenOf(m)) visit(c, scope);
  };
  visit(root, []);
  return root;
}

/**
 * Elabora os parâmetros de modelo de `tree.model` e de todos os submodelos: para cada `P = param(component(...))`, escolhe o descritor
 * (o valor dado de fora em `values[P]`, só no modelo principal, ou o padrão), confere `choices`, e troca as instâncias `X = P(...)`.
 * Devolve `{models: Map(nó do modelo -> Map(nome -> {descriptor, call, target}))}` para o validador e a expansão.
 */
export function elaborateModels(tree, { values = {}, add = () => {}, engine = null, evaluate = noEval, files = null, path = '' } = {}) {
  const info = new Map();
  if (!tree?.model) return { models: info };
  // arquivos .evlm: cada um lido uma vez, posto como submodelo do modelo principal com nomes próprios (o IR tem um espaço de nomes só)
  const loaded = new Map(), taken = new Set(), injected = new Map();
  const allModels = (m) => [m, ...m.items.filter((i) => i.type === 'model').flatMap(allModels)];
  allModels(tree.model).forEach((x) => taken.add(x.name));
  tree.dependencies = [];
  const loadFile = (p, at) => {
    if (loaded.has(p)) return loaded.get(p);
    const text = files[p];
    if (text && typeof text === 'object' && text.skipped) { loaded.set(p, { limit: text.skipped }); return loaded.get(p); }   // a pré-passagem não leu: um limite
    if (typeof text !== 'string') { loaded.set(p, { missing: true }); return loaded.get(p); }
    if ([...loaded.values()].filter((x) => x.root).length >= FILE_LIMITS.files) { loaded.set(p, { limit: 'count' }); return loaded.get(p); }
    if (text.length > FILE_LIMITS.chars) { loaded.set(p, { limit: 'size' }); return loaded.get(p); }
    const parsed = parseEvlm(text);
    if (!parsed.model || parsed.errors.length) { loaded.set(p, { syntax: parsed.errors[0] ?? { line: 1, message: '?' } }); return loaded.get(p); }
    const root = parsed.model, twice = duplicateModels(root);
    uniqueModelNames(root);   // duas peças de mesmo nome em modelos diferentes do arquivo são duas peças
    const inner = allModels(root), rename = new Map();
    const base = `f_${p.replace(/\.evlm$/i, '').replace(/[^A-Za-z0-9]/g, '_')}`;
    for (const x of inner) {
      let n = x === root ? base : `${base}__${x.name}`, k = 2;
      while (taken.has(n)) n = `${x === root ? base : `${base}__${x.name}`}_${k++}`;
      taken.add(n); rename.set(x, n);
    }
    const byOld = new Map(inner.map((x) => [x.name, rename.get(x)]));
    // as referências de dentro do arquivo seguem os nomes novos: instâncias, component(nome), '#nome' e interface=
    const fix = (n) => {
      if (Array.isArray(n)) { n.forEach(fix); return; }
      if (n === null || typeof n !== 'object') return;
      if (n.type === 'call' && byOld.has(n.callee)) n.callee = byOld.get(n.callee);
      if (isDescriptorCall(n) && n.args[0]?.type === 'name' && byOld.has(n.args[0].name)) n.args[0].name = byOld.get(n.args[0].name);
      if (isDescriptorCall(n) && n.args[0]?.type === 'string' && n.args[0].value.startsWith('#') && byOld.has(n.args[0].value.slice(1))) n.args[0].value = `#${byOld.get(n.args[0].value.slice(1))}`;
      if (n.type === 'call' && n.callee === 'param') { const k = n.kwargs.find((x) => x.name === 'interface'); if (k?.value?.type === 'name' && byOld.has(k.value.name)) k.value.name = byOld.get(k.value.name); }
      for (const k of Object.keys(n)) if (k !== 'span' && n[k] && typeof n[k] === 'object') fix(n[k]);
    };
    fix(root);
    for (const x of inner) { x.displayName = x === root ? p : `${p}#${x.sourceName ?? x.name}`; x.name = rename.get(x); x.evlmFile = p; }
    // as posições são do outro arquivo: cada nó guarda o arquivo e a linha dele, e passa a apontar o component(...) que o pediu, para
    // uma mensagem sair como "cargas/rl.evlm:12: ..." na linha certa do texto principal; sem `span`, o editor não grava nada ali
    const place = (n) => {
      if (Array.isArray(n)) { n.forEach(place); return; }
      if (n === null || typeof n !== 'object') return;
      if ('line' in n) { n.evlmFile = p; n.evlmLine = n.line; n.line = at?.line ?? 1; n.col = at?.col ?? 1; }
      delete n.span;
      for (const k of Object.keys(n)) if (n[k] && typeof n[k] === 'object') place(n[k]);
    };
    place(root);
    for (const d of twice) add('duplicateName', d.node, { name: d.name, line: d.line });   // no escopo do arquivo, com a linha dele
    // o modelo principal do arquivo vira submodelo: o que só vale no principal (simulação, análise, sistema, checks) fica de fora
    root.items = root.items.filter((i) => !(i.type === 'statement' && ROOT_ONLY.has(i.name)) && !(i.type === 'section' && i.name === 'checks'));
    // sem posições do outro arquivo nas mensagens deste: um erro dentro do arquivo aponta a linha do component(...) que o pediu
    // todos os modelos do arquivo (o principal e os de dentro) ficam lado a lado sob o modelo principal: com os nomes próprios, o validador e
    // a expansão os acham como qualquer submodelo, e um `x.evlm#sub` não depende de onde o sub estava no arquivo
    for (const x of inner) for (const y of inner) y.items = y.items.filter((i) => !(i.type === 'model' && inner.includes(i)));
    tree.model.items.push(...inner);
    const own = new Map(inner.map((x) => [x.name, x]));
    for (const x of inner) injected.set(x.name, x);
    for (const x of inner) markInterfaces(x, [tree.model]);
    tree.dependencies.push({ path: p, sha256: sha256Text(text) });
    const entry = { root, inner, rename, own };
    loaded.set(p, entry);
    return entry;
  };
  /** O alvo de um descritor de arquivo (`d.resolved`), com o problema em `report` quando é para dizer. */
  const resolveFile = (d, from, name, at, report) => {
    if (d.resolved) return d.resolved;   // só o sucesso fica guardado: um erro é dito quando quem pede quer dizê-lo
    const { path: rel, sub } = splitFileRef(d.ref);
    if (files === null) { if (report) add('modelSourceLater', at, { name, value: d.ref }); return null; }
    const p = joinPath(dirOf(from), rel);
    if (!p) { if (report) add('modelFileOutside', at, { name, value: d.ref }); return null; }
    const f = loadFile(p, at);
    if (f.missing) { if (report) add('modelFileMissing', at, { name, value: p }); return null; }
    if (f.limit) { if (report) add(f.limit === 'depth' ? 'modelFileDepth' : f.limit === 'size' ? 'modelFileSize' : 'modelFileLimit', at, { name, value: p, max: f.limit === 'depth' ? FILE_LIMITS.depth : f.limit === 'size' ? FILE_LIMITS.chars : FILE_LIMITS.files }); return null; }
    if (f.syntax) { if (report) add('modelFileSyntax', at, { name, value: p, line: f.syntax.line ?? 1, detail: f.syntax.message ?? '' }); return null; }
    const node = sub ? f.inner.find((x) => x !== f.root && x.name === `${f.rename.get(f.root)}__${sub}`) : f.root;
    if (!node) {
      const subs = f.inner.filter((x) => x !== f.root).map((x) => x.name.slice(f.rename.get(f.root).length + 2));
      if (report) add('unknownModel', at, { name, value: `${p}#${sub}`, did: closest(sub, subs) ? `${p}#${closest(sub, subs)}` : undefined });
      return null;
    }
    d.resolved = { kind: 'submodel', type: node.name, label: sub ? `${p}#${sub}` : p, file: p };
    return d.resolved;
  };
  const fileOf = (scope) => scope.find((x) => x.evlmFile)?.evlmFile ?? path;
  // as interfaces (submodelos apontados por interface=) primeiro: são contratos, não implementações (seção 5 da proposta)
  const markInterfaces = (m, parents) => {
    const scope = [m, ...parents];
    for (const st of statementsOf(m, 'parameters')) {
      const k = st.value?.type === 'call' && st.value.callee === 'param' && isDescriptorCall(st.value.args[0]) ? st.value.kwargs.find((x) => x.name === 'interface') : null;
      if (k?.value?.type !== 'name') continue;
      for (const sc of scope) { const x = sc.items.find((i) => i.type === 'model' && i.name === k.value.name); if (x) { if (!statementsOf(x, 'netlist').length) x.isInterface = true; break; } }
    }
    for (const child of m.items.filter((i) => i.type === 'model')) markInterfaces(child, scope);
  };
  markInterfaces(tree.model, []);
  const visit = (m, parents, top, own = null) => {
    const scope = [m, ...parents];
    // um modelo de arquivo só vê os modelos do próprio arquivo; o texto principal vê os seus e os que leu
    const submodel = (name) => { if (own) return own.get(name) ?? injected.get(name) ?? null; for (const s of scope) { const x = s.items.find((i) => i.type === 'model' && i.name === name); if (x) return x; } return null; };
    const visibleSubmodels = () => [...new Set(scope.flatMap((s) => s.items.filter((i) => i.type === 'model').map((i) => i.name)))];
    // os parâmetros deste modelo (com os valores da simulação, no principal): onde os parâmetros dos descritores e das instâncias são calculados
    const given = new Map(top ? Object.entries(values).filter(([, v]) => finite(v) || typeof v === 'string' || typeof v === 'boolean' || Array.isArray(v)) : []);
    const parentEnv = modelEnv(m, given, evaluate);
    const ctx = { submodel, engine, evaluate };
    /** O modelo que um descritor escolhe, com o problema dito na posição `at` (um candidato não escolhido também é conferido). */
    const resolve = (d, name, at) => {
      if (d.source === 'catalog') {
        if (catalogComponent(d.ref)) return { kind: 'catalog', type: d.ref };
        add('unknownModel', at, { name, value: d.ref, did: closest(d.ref, [...componentTypes(), ...visibleSubmodels().map((n) => `#${n}`)]) ?? undefined });
        return null;
      }
      if (d.source === 'local') {
        const x = submodel(d.ref);
        if (!x) { add('unknownModel', at, { name, value: `#${d.ref}`, did: closest(d.ref, visibleSubmodels()) ?? undefined }); return null; }
        if (x.isInterface) { add('modelInterfaceUsed', at, { name, value: d.ref }); return null; }
        return { kind: 'submodel', type: d.ref };
      }
      if (d.source === 'file') {
        const t = resolveFile(d, fileOf(scope), name, at, true);
        if (t && submodel(t.type)?.isInterface) { add('modelInterfaceUsed', at, { name, value: t.label }); return null; }
        return t;
      }
      add('modelSourceLater', at, { name, value: d.ref });
      return null;
    };
    /** Os parâmetros internos que um descritor escreve têm de existir no modelo escolhido, mesmo num candidato que ninguém escolheu. */
    const checkParamNames = (d, target, at) => {
      const known = target.kind === 'catalog' ? Object.keys(catalogComponent(target.type)?.params ?? {}) : statementsOf(submodel(target.type), 'parameters').map((x) => x.name);
      for (const k of d.params) if (!known.includes(k.name)) add('unknownArg', k.value?.line ? k : at, { arg: k.name, type: labelOf(target), did: closest(k.name, known) ?? undefined, available: known.join(', ') || '-' });
    };
    const params = new Map();
    for (const s of statementsOf(m, 'parameters')) {
      const call = s.value;
      if (call?.type !== 'call' || call.callee !== 'param' || !isDescriptorCall(call.args[0])) continue;
      if (catalogComponent(s.name) || submodel(s.name) || scope.some((x) => x.items.some((i) => i.type === 'model' && i.sourceName === s.name))) add('modelParamShadows', s, { name: s.name });
      const isGiven = top && Object.hasOwn(values, s.name);
      const d = isGiven ? descriptorFromValue(values[s.name], call.args[0]) : descriptorFromCall(call.args[0]);
      if (d.error) { add(d.error, d.at, { name: s.name, detail: d.detail ?? '-' }); continue; }
      // choices (seção 3.4 da proposta): vale a identidade da implementação (origem e referência resolvida); os parâmetros internos podem
      // mudar, e um valor sem pins= usa o pins= do candidato de mesma identidade. Dois candidatos da mesma implementação são um erro, e um
      // pins= diferente do candidato também: nada de fusão porta a porta nem de escolha em silêncio.
      const ch = call.kwargs.find((k) => k.name === 'choices')?.value;
      const candidates = ch?.type === 'list' ? ch.rows.flat().filter(isDescriptorCall) : [];
      if (candidates.length) {
        const opts = [];
        for (const c of candidates) {
          const o = descriptorFromCall(c);
          if (o.error) { add(o.error, o.at, { name: s.name, detail: '-' }); continue; }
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
        else if (statementsOf(contract, 'netlist').length) { add('modelInterfaceBody', iface, { name: s.name, value: iface.name }); contract = null; }
      }
      const target = resolve(d, s.name, d.node ?? call);
      const dflt = withChoicePins(descriptorFromCall(call.args[0]), call);
      if (!dflt.error && dflt.source === 'file') resolveFile(dflt, fileOf(scope), s.name, call.args[0], false);
      const dfltTarget = dflt.error ? null : isGiven ? resolve(dflt, s.name, call.args[0]) : target;
      const dfltOverrides = overridesOf(dflt.error ? [] : dflt.params, parentEnv, evaluate);
      const sigs = interfaceSignatures(contract, dflt, dfltOverrides, submodel, engine, evaluate);
      const ifacePorts = sigs && !sigs.unknown ? { name: sigs.name, ports: sigs.ports.map((x) => x.name) } : interfacePorts(contract, dflt, submodel);
      // o escolhido, o padrão (quando é outro) e cada candidato de choices, escolhido ou não: modelo existente, parâmetros que ele tem,
      // pins= válido e o contrato de portas, com os parâmetros que o descritor dá, calculados no modelo pai
      const confer = (x, t, at) => {
        checkParamNames(x, t, at);
        checkPins(x, t, ifacePorts, s.name, at, add, submodel);
        checkContract(x, t, sigs, s.name, at, add, ctx, overridesOf(x.params, parentEnv, evaluate));
      };
      if (target) confer(d, target, d.node ?? call);
      if (isGiven && dfltTarget && identity(dflt) !== identity(d)) confer(dflt, dfltTarget, call.args[0]);
      for (const c of candidates) {
        if (c === call.args[0] && !isGiven) continue;
        const o = withChoicePins(descriptorFromCall(c), call);
        if (o.error) continue;
        const t = resolve(o, s.name, c);
        if (t) confer(o, t, c);
      }
      if (sigs?.unknown && !contract && target && identity(dflt) !== identity(d)) add('modelInterfaceNeeded', d.node ?? call, { name: s.name, value: sigs.name });
      params.set(s.name, { descriptor: d, call, statement: s, target, contract, given: isGiven, dflt, dfltOverrides });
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
        const written = call.kwargs;
        call.kwargs = [
          ...written.filter((k) => !own.has(k.name)).map((k) => (Object.hasOwn(p.descriptor.pins, k.name) ? { ...k, name: p.descriptor.pins[k.name], iface: k.name } : k)),
          ...p.descriptor.params.map((k) => ({ ...k, fromDescriptor: true })),
        ];
        // na instância, o mapeamento efetivo também é um para um: dois argumentos que chegam ao mesmo pino (um renomeado por pins= e
        // outro pelo próprio nome) são erro aqui, mesmo quando a interface não diz quais portas existem
        const byName = new Map();
        for (const k of call.kwargs) byName.set(k.name, [...(byName.get(k.name) ?? []), k]);
        for (const [to, list] of byName) {
          if (list.length > 1 && list.some((k) => k.iface)) add('modelPinsTwice', call, { name: p.statement.name, value: labelOf(p.target), port: to, from: list.map((k) => k.iface ?? k.name).join(', ') });
        }
        // o contrato também por instância: com os parâmetros que o pai escreve nela (N=3 muda o size= de uma porta), por baixo dos do
        // descritor. Só quando a instância escreve algum parâmetro; sem isso, vale a conferência da declaração
        const portNames = new Set([...(signaturesOf(p.target, new Map(), submodel, engine, evaluate) ?? []).map((x) => x.name), ...Object.keys(p.descriptor.pins)]);
        const instParams = written.filter((k) => !own.has(k.name) && !portNames.has(k.name) && !Object.hasOwn(p.descriptor.pins, k.name) && !k.iface);
        if (instParams.length) {
          const iParams = overridesOf(instParams, parentEnv, evaluate);
          const eff = new Map([...iParams, ...overridesOf(p.descriptor.params, parentEnv, evaluate)]);
          const iSigs = p.contract ? interfaceSignatures(p.contract, p.dflt, p.dfltOverrides, submodel, engine, evaluate, iParams)
            : interfaceSignatures(null, p.dflt, p.dfltOverrides, submodel, engine, evaluate);
          checkContract(p.descriptor, p.target, iSigs, p.statement.name, call, add, ctx, eff);
        }
      }
    }
    // uma interface não é implementação: instanciá-la direto na netlist é erro
    for (const s of statementsOf(m, 'netlist')) {
      const x = s.value?.type === 'call' && !s.value.via ? submodel(s.value.callee) : null;
      if (x?.isInterface) add('interfaceInstance', s.value, { value: x.name });
    }
    for (const child of m.items.filter((i) => i.type === 'model' && !i.evlmFile)) visit(child, scope, false);
  };
  visit(tree.model, [], true);
  // os arquivos lidos (também os que um arquivo pede): cada um elaborado no seu próprio escopo, sem ver os submodelos do texto principal
  const done = new Set();
  for (let more = true; more;) {
    more = false;
    for (const f of [...loaded.values()]) if (f.root && !done.has(f.root)) { done.add(f.root); for (const x of f.inner) visit(x, [], false, f.own); more = true; }
  }
  return { models: info };
}
