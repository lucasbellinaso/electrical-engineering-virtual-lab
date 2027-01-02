import {subSizeKeys, sizedSubSpec, subDisplayMaxWidth, fitSubDisplay} from '../editor/domains/fastsim-display-areas.js?v=1.1.183';
/**
 * Submodelos do simulador rápido (docs/FAST-SIM.md seção 3): descritor de tipo do editor derivado de um submodelo, pacote de registro
 * dinâmico `fastsim-sub` (tipos `sub.<chave>`), reconciliação de instâncias e "criar submodelo a partir da seleção". Puro, sem DOM.
 * O nome do tipo é `sub.<chave>` (e não `sub:<chave>`): o registro do editor só aceita [A-Za-z0-9_.-] em nomes de tipo.
 * @module fastsim/submodel
 */
import { createRegistry, fromJSON, computeNets, portsOf, createDocument, endpointPosition, transformPoint, componentPorts, migrateAliases } from '../editor/document.js?v=1.1.183';
import { fastsimDomain } from '../editor/domains/fastsim.js?v=1.1.183';
import { isDrawingType } from '../editor/drawing.js?v=1.1.183';
import { portConductors } from '../editor/port-profile.js?v=1.1.183';
import { bundleDomain } from '../editor/conductors.js?v=1.1.183';
import { tokenize } from '../script/lexer.js';
import { paramControl, orderByGroup } from './param-window.js';
import { controlOf, controlConflicts, conflictText } from './sub-controls.js';

export const SUB_PACKAGE_ID = 'fastsim-sub';
export const SUB_PREFIX = 'sub.';
export const KEY_RE = /^[A-Za-z][A-Za-z0-9_]*$/;
const NAME_RE = KEY_RE;
/** Parâmetros de texto literal (não são expressões do EEVL Scripts); compartilhado por model.js e submodel.js. */
export const STRING_PARAMS = new Set(['limit', 'stateNames', 'stateInit', 'stateTrans', 'stateOut', 'caption', 'xlabel', 'ylabel', 'options', 'trigMode', 'trigEdge', 'color', 'orientation', 'inputMode', 'technology', 'kind', 'pole', 'flowState', 'flowExc', 'contact0', 'grounding', 'neutral', 'gang', 'grounding1', 'grounding2', 'grounding3', 'role', 'flowBus', 'connection', 'faultType', 'frame', 'control', 'poleControl', 'opening', 'lineModel', 'initialState', 'cSource', 'prog', 'adcRule', 'dacRule', 'pwmType', 'pwmReload', 'pwmQuant', 'pwmActive', 'adcTrigger', 'cFiles', 'cMain', 'cFrom', 'bbName', 'bbHash', 'inNames', 'outNames', 'parNames', 'cWasm', 'cStamp', 'beforeStart', 'timingMode', 'priority', 'carrier', 'signs', 'op', 'fn', 'gn', 'domain', 'edge', 'entry', 'derivOn', 'awmode', 'feedthrough', 'state', 'args', 'name', 'portKind', 'to', 'round', 'dtype', 'mode', 'ideal', 'criterion', 'method', 'dmethod', 'imethod', 'layout', 'measure', 'over', 'as', 'lines', 'conductors', 'phases', 'view', 'clock', 'zero', 'extrapolation', 'symbolStyle', 'signal', 'level', 'T2', 'thermal', 'thermalNet', 'show', 'file', 'fileData', 'timeColumn', 'interp', 'save', 'conn1', 'conn3', 'windings', 'connIcon', 'conn2', 'angle', 'invert', 'dist', 'timing', 'poles', 'scaling', 'input', 'unit', 'scale', 'outputs', 'thdmethod', 'hmaxList', 'quadratura', 'pi', 'zeroseq', 'pvModel', 'pdir', 'qdir', 'ampsrc', 'pqmode', 'pqform', 'loadModel', 'conn', 'vneg', 'startup', 'refaxis', 'qaxis', 'expr', ...Array.from({ length: 15 }, (_, i) => `expr${i + 2}`)]);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const clone = (v) => JSON.parse(JSON.stringify(v));

export const subTypeName = (key) => SUB_PREFIX + key;
/** `sub.<chave>` -> chave; null se não for tipo de submodelo. */
export const subKeyOf = (type) => (typeof type === 'string' && type.startsWith(SUB_PREFIX) ? type.slice(SUB_PREFIX.length) : null);

/** number | number[][] | string -> texto de tabela ("12", "[1 2; 3 4]"). */
export function fmtValue(v) {
  if (Array.isArray(v)) return '[' + v.map((r) => (Array.isArray(r) ? r.join(' ') : r)).join('; ') + ']';
  return String(v);
}

/* ----------------------------- portas do submodelo ----------------------------- */
const PORT_TYPE_DIR = { port_e: 'e', port_m: 'm', port_th: 'th', port_in: 'in', port_out: 'out' };
const INSTANCE_KIND = { e: ['electrical', 'electrical'], m: ['electrical', 'mechanical'], th: ['electrical', 'thermal'], in: ['signal-in', 'signal'], out: ['signal-out', 'signal'] };
/** Direção ('e'|'m'|'th'|'in'|'out') de um componente `port`/`port_*`, ou null. */
export function portDirOf(c) {
  if (PORT_TYPE_DIR[c.type]) return PORT_TYPE_DIR[c.type];
  if (c.type === 'port') return ['e', 'm', 'th', 'in', 'out'].includes(c.params?.portKind) ? c.params.portKind : 'e';
  return null;
}
/**
 * Portas que dependem de uma escolha (`o = electrical(when=tipo == 'b')`): a condição de cada uma vem do texto, em `sub.portWhen` ({nome: expressão}).
 * Quem lê o .evlm (evlm/fastsim-view.js) traz o avaliador; sem ele, como no Worker da simulação, todas as portas existem, e uma porta sem fio não muda nada.
 */
let portActive = () => true;
export const setPortCondition = (fn) => { portActive = fn; };
/** Portas externas de um submodelo (componentes `port_*` do diagrama ou `port` do netlist): `{ports:[{name,dir,componentId}], issues:[string]}`. */
export function listSubPorts(sub) {
  const comps = sub?.diagram?.components ?? sub?.netlist?.components ?? [];
  const ports = [], issues = controlConflicts(sub).map((x) => `porta de controle: ${conflictText(x)}`), seen = new Set();
  for (const c of comps) {
    const dir = portDirOf(c);
    if (!dir) continue;
    const name = String(c.params?.name ?? '');
    if (!NAME_RE.test(name)) { issues.push(`porta '${c.id}': nome inválido '${name}'`); continue; }
    if (seen.has(name)) { issues.push(`porta '${c.id}': nome duplicado '${name}'`); continue; }
    seen.add(name);
    const set = dir === 'e' && c.type === 'port' ? portConductors(c.params) : null;   // a grouped port (D12): one bundle pin on the instance
    const control = controlOf(sub, c);   // the enable or trigger pin of the submodel (C8): drawn on the bottom face
    ports.push({ name, dir, componentId: c.id, ...(set ? { conductors: set } : {}), ...(control ? { control } : {}) });
  }
  return { ports, issues };
}

/* ----------------------------- layout externo e descritor ----------------------------- */
/**
 * Especificação do símbolo externo de um submodelo: portas com lado e posição, tamanho, título e parâmetros.
 * `external.ports` (`[{id: nome, side:'l'|'r'|'t'|'b', order}]`) define lado e ordem; sem ele, entradas à esquerda, saídas à direita e
 * portas físicas alternando esquerda/direita. `external.symbol.label` é o título (padrão: `name`, depois a chave).
 * Passo de 20 px (portas na grade de 10 px): H = max(40, 20·n+20) para n portas na maior lateral vertical; W idem para topo/base (mínimo 80).
 * Uma porta com lugar escrito (`at`: `pin(side='right', y=50)`, na grade de 10 px) fica nele, e o bloco cresce até ele; as outras do lado ocupam, pela
 * ordem, os lugares de 20 em 20 px que não esbarram nela. `drawn(values)`: os desenhos do símbolo cujo `when=` vale com os valores de uma instância.
 * `icon` ({W, H, drawings}): a moldura do ícone da paleta e os desenhos com `view='icon'`, quando o texto a escreve; esses desenhos não estão em `drawings`.
 * `single` (D13): a moldura unifilar (`single = box(...)`) com os desenhos de `view='single'`, nos mesmos campos da principal (W, H, ports, drawings, title...);
 * uma instância com `view='uni'` usa essa moldura (fastsim-display-areas.js sizedSubSpec).
 */
export function deriveSubSpec(key, sub) {
  const { ports, issues } = listSubPorts(sub);
  const ext = new Map((sub?.external?.ports ?? []).filter((p) => isObj(p) && typeof p.id === 'string').map((p) => [p.id, p]));
  let alt = 0;
  const placed = ports.map((p, i) => {
    const e = ext.get(p.name);
    const side = ['l', 'r', 't', 'b'].includes(e?.side) ? e.side : p.control ? 'b' : p.dir === 'in' ? 'l' : p.dir === 'out' ? 'r' : (alt++ % 2 === 0 ? 'l' : 'r');
    return { ...p, side, order: Number.isFinite(e?.order) ? e.order : p.control ? (p.control === 'enable' ? -2 : -1) : i, index: i, ...(Number.isFinite(e?.at) ? { at: e.at } : {}) };
  });
  const bySide = { l: [], r: [], t: [], b: [] };
  for (const p of placed) bySide[p.side].push(p);
  for (const s of Object.values(bySide)) s.sort((a, b) => a.order - b.order || a.index - b.index);
  // the size written in `external` (rounded up to 20 px, so both sides stay on the grid), never smaller than its ports need
  // the drawings of the symbol; the ones of another view (`view='icon'`) go with that view only
  const symbol = sub?.external?.symbol, all = Array.isArray(symbol?.drawings) ? symbol.drawings : [], drawings = all.filter((d) => !d.view);
  const icon = symbol?.icon ? { W: symbol.icon.width, H: symbol.icon.height, drawings: all.filter((d) => d.view === 'icon') } : null;
  const size = (v, auto, least) => (Number.isFinite(v) && v > 0 ? Math.max(least, 20 * Math.ceil(Math.min(v, 1000) / 20)) : Math.max(auto, least));
  // the place of each pin along its side: the written ones first, then the others in order on the free places of 20 px
  const along = new Map();
  for (const list of Object.values(bySide)) {
    const taken = new Set(list.filter((p) => p.at !== undefined).map((p) => p.at));
    let next = 20;
    for (const p of list) {
      if (p.at !== undefined) { along.set(p, p.at); continue; }
      while ([...taken].some((t) => Math.abs(t - next) < 20)) next += 20;
      along.set(p, next); taken.add(next); next += 20;
    }
  }
  const reach = (a, b) => Math.max(0, ...[...a, ...b].map((p) => along.get(p) + 20));   // the size the pins of two opposite sides need
  // the instance's window (param-window.js): the control from the value (checkbox, list of choices, text with unit and range), the label,
  // the group and the condition of each `param`; the parameters without a group first, then each group together
  const specs = {};
  for (const [k, p] of Object.entries(sub?.parameters ?? {})) {
    if (!NAME_RE.test(k)) { issues.push(`parâmetro '${k}': nome inválido para instância`); continue; }
    specs[k] = { ...paramControl(p), since: true };
  }
  const params = Object.fromEntries(orderByGroup(Object.keys(specs), specs).map((k) => [k, specs[k]]));
  // a port whose condition is false for the values of an instance is not there; the others keep their places, so no wire moves
  const conditions = isObj(sub?.portWhen) ? sub.portWhen : {}, defaults = Object.fromEntries(Object.entries(params).map(([k, s]) => [k, s.default]));
  // a default that follows another parameter (`on = param(a)`): its field has the value it had, and counts as given only when it was changed
  const derived = Object.fromEntries(Object.entries(isObj(sub?.portNames) ? sub.portNames : {}).map(([k, e]) => [k, { expr: e.expr, field: params[k]?.default }]));
  // one frame of the block: its size, the pins on its edges (same sides and order), its drawings and title. The symbol is one; the one-line frame
  // (`single = box(...)`, P2 and D13) is another, with the drawings of `view='single'`, for an instance in the one-line representation (`view='uni'`)
  const frameOf = (box, drawings) => {
    const W = size(box?.width, 80, Math.max(40, 20 * Math.ceil(reach(bySide.t, bySide.b) / 20)));
    const H = size(box?.height, 40, Math.max(40, 20 * Math.ceil(reach(bySide.l, bySide.r) / 20)));
    const out = [];
    for (const [side, list] of Object.entries(bySide)) {
      list.forEach((p) => {
        const a = along.get(p), offset = side === 'l' ? { x: 0, y: a } : side === 'r' ? { x: W, y: a } : side === 't' ? { x: a, y: 0 } : { x: a, y: H };
        const [kind, domain] = p.conductors ? ['bundle', bundleDomain(p.conductors).domain] : INSTANCE_KIND[p.dir];
        out.push({ id: p.name, kind, domain, side, offset, label: p.name, dir: p.dir, ...(p.control ? { control: p.control } : {}), ...(p.conductors ? { conductors: p.conductors } : {}) });
      });
    }
    const order = new Map(ports.map((p, i) => [p.name, i]));
    out.sort((a, b) => order.get(a.id) - order.get(b.id));
    const label = typeof box?.label === 'string' ? box.label : '';
    const shown = out.some((p) => conditions[p.id]) ? (values = {}) => { const v = { ...defaults, ...values }; return out.filter((p) => portActive(conditions[p.id], v, derived)); } : null;
    const title = String(label || (drawings.length ? '' : sub?.name || key));   // a drawn symbol has a title only when the author writes one
    const drawn = drawings.some((d) => d.when) ? (values = {}) => { const v = { ...defaults, ...values }; return drawings.filter((d) => portActive(d.when, v, derived)); } : null;
    return { title, W, H, drawings, base: { W, H }, ports: out, ...(shown ? { shown } : {}), ...(drawn ? { drawn } : {}), sizeKeys: subSizeKeys(params, out.map(p => p.id)) };
  };
  const main = frameOf(symbol, drawings);
  // a parameter or a port of the model named `view` keeps its meaning: the frame is not used, since the instance's `view` would be that name (W211 in the text)
  const taken = Object.hasOwn(specs, 'view') || ports.some((p) => p.name === 'view');
  if (symbol?.single && taken) issues.push("moldura 'single' ignorada: o modelo tem um parâmetro ou uma porta 'view'");
  const single = symbol?.single && !taken ? frameOf(symbol.single, all.filter((d) => d.view === 'single')) : null;
  return { type: subTypeName(key), key, ...main, ...(single ? { single } : {}), ...(icon ? { icon } : {}), params, issues };
}

const SPECS = new Map();
/** Especificação do símbolo (para o renderizador) de um tipo `sub.*` registrado por buildSubPackage; undefined caso contrário. */
export const getSubSpec = (type) => SPECS.get(type);

/** Pacote de domínio `fastsim-sub` com um tipo por submodelo válido (chave inválida é ignorada); null se não houver nenhum. */
export function buildSubPackage(submodels = {}) {
  const types = {};
  for (const [key, sub] of Object.entries(submodels ?? {})) {
    if (!KEY_RE.test(key) || !isObj(sub)) continue;
    const s = deriveSubSpec(key, sub);
    SPECS.set(s.type, s);
    types[s.type] = {
      prefix: 'X', label: key, interface: true,
      groups: s.ports.filter((p) => p.conductors).map((p) => ({ name: p.id, set: p.conductors })),
      ...(s.single ? { singleFrame: true } : {}),   // the instances have the hidden `view` of their frame (D13): the marker the editor reads, never a parameter of the model   // grouped pins (D12): port-profile.js groupsOf reads them from this registry
      displayMaxWidth: () => subDisplayMaxWidth(s),
      fitDisplay: (params, text, metrics) => fitSubDisplay(s, params, text, metrics),
      ports: params => sizedSubSpec(s, params).ports.map(({ id, kind, domain, side, offset, label, control }) => ({ id, kind, domain, side, offset, label, ...(control ? { control } : {}) })),
      params: {...s.params,
        // the representation of the instance (D13), only for a submodel with a one-line frame: 'uni' draws `single = box(...)`, as `view` does for a native component
        ...(s.single ? { view: {type:'enum', options:['conv','uni'], default:'conv', hidden:true, since:true} } : {}),
        [s.sizeKeys.cols]: {type:'integer', default:0, min:0, max:Math.max(20, Math.ceil(s.W / 20)), hidden:true, since:true},
        [s.sizeKeys.rows]: {type:'integer', default:0, min:0, max:Math.max(12, Math.ceil(s.H / 20)), hidden:true, since:true}},
    };
  }
  return Object.keys(types).length ? { id: SUB_PACKAGE_ID, types } : null;
}

/**
 * Registro do editor (mesma API de createRegistry) com os tipos do domínio `fastsim` e um tipo `sub.<chave>` por submodelo.
 * `setSubmodels(subs)` reconstrói o pacote dinâmico (o registro do editor não aceita redefinir tipos).
 */
export function createFastSimRegistry(submodels = {}, extraPackages = []) {
  let inner, subs = submodels;
  const rebuild = () => { const pkg = buildSubPackage(subs); inner = createRegistry([fastsimDomain, ...(pkg ? [pkg] : []), ...extraPackages]); };
  rebuild();
  const reg = {
    register(pkg) { extraPackages = [...extraPackages, pkg]; rebuild(); return reg; },
    hasType: (t) => inner.hasType(t), resolveAlias: (t) => inner.resolveAlias(t), getType: (t) => inner.getType(t), getPackage: (id) => inner.getPackage(id), hasPackage: (id) => inner.hasPackage(id),
    packageIds: () => inner.packageIds(), typeNames: (o) => inner.typeNames(o),
    setSubmodels(next) { subs = next ?? {}; rebuild(); return reg; },
    get submodels() { return subs; },
    /** Editor hook ("name node"): every net gets the single net label; mechanical nets none (null: no label needed there). */
    nodeLabel(net, doc) {
      const doms = new Set();
      for (const p of net?.ports ?? []) {
        const comp = doc?.getComponent(p.componentId), pd = comp && inner.hasType(comp.type) ? componentPorts(inner, comp).find((q) => q.id === p.portId) : null;
        if (pd && pd.kind !== 'any') doms.add(pd.kind === 'electrical' ? pd.domain : pd.kind === 'bundle' ? 'bundle' : 'signal');
      }
      if (doms.has('bundle')) return {type: 'label', prefix: 'B'};
      if (doms.has('signal')) return {type: 'label', prefix: 'sig'};
      if (doms.has('thermal')) return {type: 'label', prefix: 'T'};
      if (doms.has('mechanical')) return null;
      return {type: 'label', prefix: 'N'};
    },
  };
  return reg;
}

/* ----------------------------- geometria / roteamento ----------------------------- */
const snap = (v) => Math.round(v / 10) * 10;
/** Vértices de um fio ortogonal de a até b (reto ou em L). */
function lroute(a, b) { return a.x === b.x || a.y === b.y ? [] : [{ x: a.x, y: b.y }]; }
const orthogonal = (pts) => pts.every((p, i) => i === 0 || p.x === pts[i - 1].x || p.y === pts[i - 1].y);

/** Port ids of a component (empty when its parameters do not give a valid port list yet). */
const portIds = (registry, c) => { try { return componentPorts(registry, c).map((p) => p.id); } catch { return []; } };

/** As portas com fio que instâncias de submodelos perderam ao mudar de valores (`when=`), entre dois estados do diagrama: `['X1.o']`. */
export function portsLost(before, after, registry) {
  const old = new Map((before?.components ?? []).map((c) => [c.id, c])), out = new Set();
  for (const c of after?.components ?? []) {
    const b = old.get(c.id);
    if (!b || b === c || b.type !== c.type || b.params === c.params || subKeyOf(c.type) === null || !registry.hasType(c.type)) continue;
    const now = new Set(portIds(registry, c));
    for (const w of before.wires ?? []) for (const e of [w.from, w.to]) if (e.componentId === c.id && !now.has(e.portId)) out.add(`${c.id}.${e.portId}`);
  }
  return [...out];
}

/**
 * Ajusta um diagrama (JSON do editor) às interfaces atuais dos submodelos: instâncias de tipos removidos saem (com seus fios),
 * parâmetros inexistentes caem e os novos recebem o valor padrão, fios em portas inexistentes são removidos e fios que deixariam de ser
 * ortogonais (porta mudou de lugar) são refeitos em L. Devolve novo JSON; `registry` já deve conhecer os submodelos atuais.
 */
export function reconcileDiagram(diagram, registry) {
  if (!isObj(diagram) || !Array.isArray(diagram.components)) return diagram;
  const d = migrateAliases(clone(diagram), registry);
  const dropped = new Set();
  d.components = d.components.filter((c) => {
    if (!subKeyOf(c.type) && registry.hasType(c.type)) return true;
    if (!registry.hasType(c.type)) { dropped.add(c.id); return false; }
    const t = registry.getType(c.type);
    c.params = Object.fromEntries(Object.entries(t.params).map(([k, s]) => [k, Object.hasOwn(c.params ?? {}, k) ? c.params[k] : s.default]));
    return true;
  });
  const hasPort = (e) => e.componentId === undefined || (!dropped.has(e.componentId) && d.components.some((c) => c.id === e.componentId && portIds(registry, c).includes(e.portId)));
  d.wires = (d.wires ?? []).filter((w) => hasPort(w.from) && hasPort(w.to));
  const st = { ...d, domain: d.domain ?? 'fastsim' };
  for (const w of d.wires) {
    const a = endpointPosition(st, registry, w.from), b = endpointPosition(st, registry, w.to);
    if (a && b && !orthogonal([a, ...(w.vertices ?? []), b])) w.vertices = lroute(a, b);
  }
  return d;
}
/** reconcileDiagram aplicado ao diagrama do modelo e ao de cada submodelo, recursivamente (cada submodelo vê a sua biblioteca, depois a dos pais; modifica `model` in place). */
export function reconcileModel(model, outer = {}) {
  const lib = { ...outer, ...(model.submodels ?? {}) };
  const registry = createFastSimRegistry(lib);
  if (model.diagram) model.diagram = reconcileDiagram(model.diagram, registry);
  for (const sub of Object.values(model.submodels ?? {})) {
    if (sub.submodels && Object.keys(sub.submodels).length) reconcileModel(sub, lib);
    else if (sub.diagram) sub.diagram = reconcileDiagram(sub.diagram, registry);
  }
  return model;
}

/** Quais submodelos (chaves) usam o submodelo `key` (instâncias no diagrama de outros submodelos ou do modelo) — `''` representa o modelo raiz. */
export function submodelUsers(model, key) {
  const t = subTypeName(key), users = [];
  const uses = (d) => (d?.components ?? []).some((c) => c.type === t) || (d?.netlist?.components ?? []).some((c) => c.type === t || c.type === key);
  if (uses(model.diagram) || uses(model)) users.push('');
  for (const [k, s] of Object.entries(model.submodels ?? {})) if (k !== key && (uses(s.diagram) || uses(s))) users.push(k);
  return users;
}

/* ----------------------------- submodelo novo ----------------------------- */
/** Submodelo vazio (diagrama vazio do domínio `fastsim`). */
export function newSubmodel(name) {
  const doc = createDocument({ domain: 'fastsim', registry: createRegistry([fastsimDomain]) });
  return {
    format: 'eevl-fastsim-model', version: 1, name, title: {}, description: {}, constants: {}, parameters: {}, states: {},
    scripts: { init: '', functions: '', post: '' }, diagram: doc.toJSON(), external: { ports: [], symbol: {} }, submodels: {},
  };
}

/* ----------------------------- submodelo a partir da seleção ----------------------------- */
const IDENT_RE = /(?<![\w.])[A-Za-z_]\w*/g;
const PORT_COMP = { e: 'PE', m: 'PM', th: 'PH', in: 'PI', out: 'PO' };

/**
 * Move os componentes selecionados de `diagram` para um novo submodelo `key` e os substitui por uma instância, preservando a conectividade.
 * Para cada rede que cruza a fronteira cria-se um componente `port_*` no submodelo (ligado por fios em L aos pinos internos) e um pino na
 * instância (ligado por fios em L aos pinos externos); fios das redes que cruzam são refeitos, os de redes internas migram intactos.
 * Constantes/parâmetros do modelo pai usados em expressões dos componentes movidos viram parâmetros do submodelo, repassados pela instância
 * (`params[nome] = nome`, avaliado no escopo do pai); `states` citados por blocos script movidos são copiados. Variáveis definidas só no
 * `init` do pai não podem ser detectadas (ficam sem definição no submodelo).
 * @param {{diagram:object, selection:string[], key:string, parent?:{constants?:object, parameters?:object, states?:object},
 *   submodels?:Record<string,object>}} o
 * @returns {{diagram:object, submodel:object, instanceId:string, type:string, autoParams:string[]}} diagrama pai novo (JSON do editor) e o submodelo
 */
export function extractSubmodel({ diagram, selection, key, parent = {}, submodels = {} }) {
  if (!KEY_RE.test(key)) throw new Error(`chave de submodelo inválida '${key}'`);
  if (submodels[key]) throw new Error(`submodelo '${key}' já existe`);
  const regOld = createFastSimRegistry(submodels);
  const st = clone(fromJSON(diagram, regOld).state);
  const S = new Set(selection);
  const inComps = st.components.filter((c) => S.has(c.id));
  if (!inComps.length) throw new Error('seleção vazia');
  if (inComps.some((c) => subKeyOf(c.type) === key)) throw new Error('um submodelo não pode conter a si mesmo');
  const nets = computeNets(st, regOld);
  const insideNets = [], crossing = [];
  for (const n of nets) {
    const ins = n.ports.filter((p) => S.has(p.componentId)), outs = n.ports.filter((p) => !S.has(p.componentId));
    if (!ins.length) continue;
    (outs.length ? crossing : insideNets).push({ net: n, ins, outs });
  }
  const moveWires = new Set(insideNets.flatMap((x) => x.net.wires)), moveJunc = new Set(insideNets.flatMap((x) => x.net.junctions));
  const dropWires = new Set([...moveWires, ...crossing.flatMap((x) => x.net.wires)]), dropJunc = new Set([...moveJunc, ...crossing.flatMap((x) => x.net.junctions)]);
  const compOf = new Map(st.components.map((c) => [c.id, c]));
  const posOf = (ref) => portsOf(regOld, compOf.get(ref.componentId)).find((p) => p.id === ref.portId);

  /* identificadores do pai usados pelos componentes movidos */
  const pars = parent.parameters ?? {}, consts = parent.constants ?? {}, pstates = parent.states ?? {};
  const used = new Set(), subStates = {};
  const scan = (expr) => { if (typeof expr === 'string') for (const m of expr.match(IDENT_RE) ?? []) if (Object.hasOwn(pars, m) || Object.hasOwn(consts, m)) used.add(m); };
  for (const c of inComps.filter((c) => !isDrawingType(c.type))) for (const [k, v] of Object.entries(c.params)) {
    if (k === 'state' && typeof v === 'string' && Object.hasOwn(pstates, v)) { subStates[v] = pstates[v]; scan(pstates[v]); }
    else if (!STRING_PARAMS.has(k) || subKeyOf(c.type) !== null) scan(v);   // the names of the parameters of a submodel are the person's: `options` may be a number there
  }
  const subParams = {}, instParams = {};
  for (const m of [...used].sort()) {
    subParams[m] = Object.hasOwn(pars, m) ? clone(isObj(pars[m]) ? pars[m] : { value: pars[m] }) : { value: clone(consts[m]) };
    if (!isObj(subParams[m]) || subParams[m].value === undefined) subParams[m] = { value: 0 };
    instParams[m] = m;
  }

  /* nomes das portas */
  const taken = new Set(), names = [];
  for (const x of crossing) {
    const lab = x.net.labels?.[0]?.name;
    let base = (lab && NAME_RE.test(lab) ? lab : `${x.ins[0].componentId}_${x.ins[0].portId}`).replace(/[^A-Za-z0-9_]/g, '_');
    if (!/^[A-Za-z]/.test(base)) base = 'p' + base;
    let name = base, i = 1;
    while (taken.has(name)) name = `${base}_${++i}`;
    taken.add(name); names.push(name);
  }

  /* submodelo: componentes movidos + portas */
  const subComps = inComps.map(clone), subWires = st.wires.filter((w) => moveWires.has(w.id)).map(clone), subJunc = st.junctions.filter((j) => moveJunc.has(j.id)).map(clone);
  const cp = inComps.flatMap((c) => portsOf(regOld, c).map((p) => p.position));
  const minX = Math.min(...cp.map((p) => p.x)), maxX = Math.max(...cp.map((p) => p.x)), minY = Math.min(...cp.map((p) => p.y)), maxY = Math.max(...cp.map((p) => p.y));
  const ids = new Set(subComps.map((c) => c.id));
  const newId = (prefix) => { let n = 1; while (ids.has(prefix + n)) n++; ids.add(prefix + n); return prefix + n; };
  let wn = 0, jn = 0;
  const wireIds = new Set(subWires.map((w) => w.id));
  const newWire = (from, to, a, b) => { do wn++; while (wireIds.has('W' + wn)); wireIds.add('W' + wn); return { id: 'W' + wn, from, to, vertices: lroute(a, b) }; };
  void jn;
  let leftY = snap(minY), rightY = snap(minY);
  const portDefs = crossing.map((x, i) => {
    const insidePorts = x.ins.map((r) => componentPorts(regOld, compOf.get(r.componentId)).find((p) => p.id === r.portId));
    const net = x.net;
    let dir;
    if (net.kind === 'electrical') dir = net.domain === 'mechanical' ? 'm' : net.domain === 'thermal' ? 'th' : 'e';
    else dir = insidePorts.some((p) => p.kind === 'signal-out' && !p.relay) ? 'out' : 'in';
    return { name: names[i], dir, x };
  });
  for (const pd of portDefs) {
    const prefix = PORT_COMP[pd.dir], type = 'port', t = (regOld.hasType(type) ? regOld : createFastSimRegistry()).getType(type), params = { name: pd.name, portKind: pd.dir };
    const pinPorts = componentPorts(regOld, { type, params }), id = newId(prefix), pinOff = pinPorts[0].offset;
    const onRight = pd.dir === 'out';
    // pino do componente de porta no lado de fora do circuito: esquerda (entradas e físicas, espelhadas) ou direita (saídas)
    const mirror = !onRight && pinOff.x === 0;
    const pos = onRight ? { x: snap(maxX) + 80, y: rightY } : { x: snap(minX) - 80 + (pinOff.x === 0 ? 0 : -pinOff.x), y: leftY };
    if (onRight) rightY += 40; else leftY += 40;
    const comp = { id, type, domainId: t.domainId, position: pos, rotation: 0, mirror, params };
    subComps.push(comp);
    const pin = transformPoint(pinOff, 0, mirror, pos);
    pd.compId = id; pd.pinPort = pinPorts[0].id;
    for (const r of pd.x.ins) {
      const q = posOf(r);
      subWires.push(newWire({ componentId: id, portId: pinPorts[0].id }, { componentId: r.componentId, portId: r.portId }, pin, q.position));
    }
  }
  const external = { ports: [], symbol: {} };
  const subDiagram = {
    format: 'eevl-editor-document', version: st.version, domain: 'fastsim', components: subComps, junctions: subJunc, wires: subWires, meta: {},
    counters: { component: {}, wire: 0, junction: 0 },
  };

  /* lados da instância: onde estão, em média, os pinos externos de cada rede */
  const cx = snap(inComps.reduce((s, c) => s + c.position.x, 0) / inComps.length), cy = snap(inComps.reduce((s, c) => s + c.position.y, 0) / inComps.length);
  portDefs.forEach((pd) => {
    const o = pd.x.outs.map((r) => posOf(r).position);
    const ax = o.reduce((s, p) => s + p.x, 0) / o.length, ay = o.reduce((s, p) => s + p.y, 0) / o.length;
    pd.side = pd.dir === 'in' ? 'l' : pd.dir === 'out' ? 'r' : ax < cx ? 'l' : 'r';
    pd.order = ay;
  });
  for (const side of ['l', 'r']) portDefs.filter((p) => p.side === side).sort((a, b) => a.order - b.order).forEach((p, i) => external.ports.push({ id: p.name, side, order: i }));

  const submodel = {
    format: 'eevl-fastsim-model', version: 1, name: key, title: {}, description: {}, constants: {}, parameters: subParams, states: subStates,
    scripts: { init: '', functions: '', post: '' }, diagram: subDiagram, external, submodels: {},
  };
  /* instância no pai */
  const regNew = createFastSimRegistry({ ...submodels, [key]: submodel });
  const type = subTypeName(key), td = regNew.getType(type);
  const instId = (() => { let n = 1; const taken2 = new Set(st.components.map((c) => c.id)); while (taken2.has('X' + n)) n++; return 'X' + n; })();
  const inst = { id: instId, type, domainId: td.domainId, position: { x: cx, y: cy }, rotation: 0, mirror: false, params: { ...Object.fromEntries(Object.entries(td.params).map(([k, s]) => [k, s.default])), ...instParams } };
  const newParent = {
    ...st, components: [...st.components.filter((c) => !S.has(c.id)), inst],
    wires: st.wires.filter((w) => !dropWires.has(w.id)), junctions: st.junctions.filter((j) => !dropJunc.has(j.id)),
  };
  const wid = new Set(newParent.wires.map((w) => w.id));
  const nw = () => { let n = 1; while (wid.has('W' + n)) n++; wid.add('W' + n); return 'W' + n; };
  for (const pd of portDefs) {
    const ip = portsOf(regNew, inst).find((p) => p.id === pd.name).position;
    for (const r of pd.x.outs) {
      const q = posOf(r).position;
      newParent.wires.push({ id: nw(), from: { componentId: instId, portId: pd.name }, to: { componentId: r.componentId, portId: r.portId }, vertices: lroute(ip, q) });
    }
  }
  /* normaliza contadores passando por fromJSON/toJSON */
  const fin = (d) => { d.counters = { component: {}, wire: 0, junction: 0 }; return fromJSON(d, regNew).toJSON(); };
  submodel.diagram = fin(subDiagram);
  const parentJson = fin({ format: 'eevl-editor-document', ...newParent });
  return { diagram: parentJson, submodel, instanceId: instId, type, autoParams: Object.keys(subParams) };
}

/**
 * Compara a conectividade de dois modelos achatados (flattenModel) antes/depois de extrair uma instância: cada rede vira o conjunto de pinos
 * `componente.porta`; os ids do depois perdem o prefixo `<instanceId>/`. Retorna `{ok, missing:[], extra:[]}`.
 */
export function sameConnectivity(flatBefore, flatAfter, instanceId) {
  const strip = (id) => (instanceId && id.startsWith(`${instanceId}/`) ? id.slice(instanceId.length + 1) : id);
  const sets = (flat, f) => new Set(flat.nets.map((n) => n.ports.map((p) => `${f(p.componentId)}.${p.portId}`).sort().join(' ')).filter((s) => s.includes(' ')));
  const a = sets(flatBefore, (x) => x), b = sets(flatAfter, strip);
  const missing = [...a].filter((x) => !b.has(x)), extra = [...b].filter((x) => !a.has(x));
  return { ok: !missing.length && !extra.length, missing, extra };
}

/** Nomes das funções definidas por um texto de `scripts.functions` (`function [y, S] = nome(...)`, `function y = nome(...)`, `function nome(...)`). */
export function functionNames(text) {
  const out = [];
  for (const m of String(text ?? '').matchAll(/^[ \t]*function\b[^\n=(]*=?\s*([A-Za-z_]\w*)\s*\(/gm)) out.push(m[1]);
  return out;
}

/**
 * Renomeia, no código-fonte de um texto de funções, as **chamadas, definições e referências `@nome`** de funções (`map`: nome antigo -> novo), usando o
 * lexer do EEVL Scripts: só tokens de identificador mudam, então strings, comentários, números e a posição das linhas ficam intactos. Não renomeia campos
 * (`s.nome`, token logo após um ponto sem espaço). Texto com erro léxico volta inalterado (o compilador relata o erro depois). Limitação: nomes citados
 * dentro de strings (p. ex. `feval('nome', ...)`) não são reescritos.
 * @param {string} text @param {Map<string,string>|Record<string,string>} map @returns {string}
 */
export function renameFunctions(text, map) {
  const m = map instanceof Map ? map : new Map(Object.entries(map));
  const src = String(text ?? '');
  if (!m.size || !src) return src;
  const { tokens, errors } = tokenize(src);
  if (errors?.length) return src;
  let out = '', pos = 0;
  tokens.forEach((t, i) => {
    if (t.type !== 'ident' || !m.has(t.value)) return;
    const prev = tokens[i - 1];
    if (prev && prev.type === 'op' && prev.value === '.' && !prev.virtual && prev.end === t.start && !(tokens[i - 2]?.type === 'num')) return;   // campo de estrutura
    out += src.slice(pos, t.start) + m.get(t.value);
    pos = t.end;
  });
  return out + src.slice(pos);
}

/**
 * Renomeia a chave de um submodelo: tipos das instâncias (`sub.<antiga>` no diagrama, chave antiga no netlist) no modelo e nos demais submodelos,
 * `submodels` e o `name` (se igual à chave antiga). Modifica `model` in place; erro se a nova chave for inválida ou já existir.
 */
export function renameSubmodel(model, from, to) {
  const subs = model.submodels ?? {};
  if (!subs[from]) throw new Error(`submodelo '${from}' inexistente`);
  if (!KEY_RE.test(to)) throw new Error(`chave de submodelo inválida '${to}'`);
  if (from !== to && subs[to]) throw new Error(`submodelo '${to}' já existe`);
  if (from === to) return model;
  const oldT = subTypeName(from), newT = subTypeName(to);
  const fix = (m) => {
    for (const c of m.diagram?.components ?? []) if (c.type === oldT) c.type = newT;
    for (const c of m.netlist?.components ?? []) if (c.type === from || c.type === oldT) c.type = c.type === from ? to : newT;
  };
  fix(model);
  for (const s of Object.values(subs)) fix(s);
  model.submodels = Object.fromEntries(Object.entries(subs).map(([k, s]) => [k === from ? to : k, k === from && s.name === from ? { ...s, name: to } : s]));
  return model;
}

