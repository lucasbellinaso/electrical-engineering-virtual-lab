// Interação da Região SEP no Canvas: o que o editor genérico precisa saber da região sem conhecer o domínio. Funções sobre o documento e a pilha de
// comandos (nada de DOM): membros que acompanham a região, nesting proibido, associação ao inserir e redimensionamento pela alça.
import {EditorError} from '../document.js?v=1.1.183';
import {SEP_REGION_TYPE, resizeRegion, resolveDropTarget, checkTransfer, validateRegionSet, assignMembers, regionOfComponent, compatibility} from '../regions.js?v=1.1.183';
import {isDrawingType} from '../drawing.js?v=1.1.183';
import {hasUniProfile} from '../port-profile.js?v=1.1.183';
import {applyTransfer} from '../transfer-apply.js?v=1.1.183';
import {regionsOfState, componentFromRegion} from '../region-component.js?v=1.1.183';
import {regionMessage} from '../region-messages.js?v=1.1.183';

const langOf = () => globalThis.document?.documentElement?.lang || 'pt-BR';
/**
 * Parâmetros com que um tipo nasce numa região quando diferem do padrão, que é o dos desenhos já salvos. Linha, rede equivalente, falta e estrelas do transformador nascem aterradas por dentro, sem
 * pino nem símbolo de terra. Os valores formam um caso coerente: rede de 69 kV, transformador de 69/13,8 kV (10 MVA, 8 %, X/R = 10, sem magnetização) e carga de 1 MW.
 */
export const INSERT_DEFAULTS = Object.freeze({
  line: {grounding: 'solid'}, fault: {grounding: 'solid'}, equivalent_grid: {grounding: 'solid', Vn: '69000'},
  transformer3ph: {grounding1: 'solid', grounding2: 'solid', grounding3: 'solid', n1: '69000', n2: '13800', r1: '1.895', ll1: '0.05027', r2: '0.0758', ll2: '2.011e-3', lm: '0'},
  voltage_regulator: {grounding: 'solid'},
  switch: {symbolStyle: 'timed', opening: 'zero'}, switch_nc: {symbolStyle: 'timed', opening: 'zero'},
  induction_motor: {Rs: '1.9', Rr: '1.9', Ls: '0.05', Lr: '0.05', Lm: '1.5', J: '56', B: '0', flowPm: '8e5'},
  wfsm: {Rs: '0.19', Ls: '0.121', Ld: '0.121', Lq: '0.0808', Maf: '0.299', Rf: '0.295', Lf: '1.473', p: '2', J: '844', B: '0', flowPm: '-3e6', flowExc: 'voltage', flowV: '13800', flowQmin: '-2e6', flowQmax: '3e6'},
  cpl_ac3: {angle: 'int', P: '1e6', Q: '3e5', Imax: '1e4'},
});
/** Parâmetro de frequência dos tipos que a leem: nasce com a frequência nominal da região. */
const FREQUENCY = Object.freeze({equivalent_grid: 'f', voltage_regulator: 'f', vsine3p: 'f', vsine3pc: 'f', cpl_ac3: 'f', transformer3ph: 'fn', line: 'fX', capacitor3ph: 'fnom', inductor3ph: 'fnom'});
const insertDefaults = (type, region) => ({...INSERT_DEFAULTS[type], ...(FREQUENCY[type] && region.fNom !== 60 ? {[FREQUENCY[type]]: String(region.fNom)} : {})});
/** Perfil de portas dos componentes que nascem na região: o Desenho dela (`uni` por padrão). */
export const viewForRegion = (region) => (region ? (region.drawing ?? 'uni') : 'conv');
export const isRegion = (c) => c?.type === SEP_REGION_TYPE;
/** O banco trifásico que a paleta insere no lugar do elemento monofásico numa região unifilar. */
export const BANK_OF = Object.freeze({resistor: 'resistor3ph', inductor: 'inductor3ph', capacitor: 'capacitor3ph'});
/** Parâmetros de um tipo inserido no perfil unifilar: a chave só tem as portas agrupadas com três polos ou mais. */
export const uniParams = (type) => (type === 'switch' || type === 'switch_nc' ? {view: 'uni', poles: '3'} : {view: 'uni'});

export function createRegionTools(doc, stack) {
  const regions = () => regionsOfState(doc.state).regions;
  /** `ids` mais os membros de cada região entre eles: mover a região desloca seus membros (redimensionar não). */
  function withMembers(ids) {
    const out = new Set(ids);
    for (const r of regions()) if (out.has(r.id)) for (const m of r.members) if (doc.getComponent(m)) out.add(m);
    return [...out];
  }
  /** Lança `EditorError` (a pilha desfaz a transação) quando o conjunto de regiões deixou de ser válido: região dentro de outra. */
  function assertNoNesting() {
    const bad = validateRegionSet(regions()).find((d) => d.code === 'region-nested');
    if (bad) throw new EditorError('region-nested', regionMessage(bad, langOf()), bad);
  }
  /**
   * Associa o componente recém-inserido à região sob `point`, se houver destino único e compatível. Devolve
   * `{region, reason}`: região associada (ou null) e o motivo de não ter associado (`ambiguous`). Destino único INCOMPATÍVEL lança `EditorError`
   * com o código da incompatibilidade (a pilha desfaz a transação de inserção: nada é inserido nem alterado).
   */
  function assignOnInsert(s, id, point) {
    const c = doc.getComponent(id);
    if (!c || isRegion(c)) return {region: null};
    const list = regions(), target = resolveDropTarget(list, point);
    if (target.status === 'none') return {region: null};
    if (target.status === 'ambiguous') return {region: null, reason: 'ambiguous'};
    const region = list.find((r) => r.id === target.id), t = checkTransfer([{id, type: c.type}], region);
    if (!t.ok) { const bad = t.issues[0]; throw new EditorError(bad.code, regionMessage(bad, langOf()), bad); }   // recusa: a transação inteira é desfeita e o documento não muda
    const next = assignMembers(list, [id], region.id).regions.find((r) => r.id === region.id);
    s.setParam(region.id, 'members', JSON.stringify(next.members));
    return {region: region.id};
  }
  const exclusive = (type) => compatibility(type, null).reason === 'needs-region';
  const targetRegion = (point) => {
    const list = regions(), target = resolveDropTarget(list, point);
    return target.status === 'none' || target.status === 'ambiguous' ? null : list.find((r) => r.id === target.id);
  };
  /**
   * Tipo que a paleta insere em `point`: numa região unifilar, o resistor, o indutor e o capacitor nascem como o banco trifásico (a variante `phases=3` da biblioteca, `BANK_OF`);
   * em qualquer outro contexto, o próprio tipo. Só a região de destino único decide: fora de região, ou em sobreposição, o tipo não muda.
   */
  function insertTypeFor(type, point) {
    return BANK_OF[type] && viewForRegion(targetRegion(point)) === 'uni' ? BANK_OF[type] : type;
  }
  /**
   * Parâmetros de inserção do tipo `type` (já o de `insertTypeFor`) em `point`: um item exclusivo da região nasce no perfil de portas dela (unifilar ou por fase), igual ao da prévia;
   * um item compartilhado com perfil unifilar (transformador, fontes, máquinas, bancos) nasce `uni` dentro de uma região unifilar e fica como estava (sem `view`) nos demais contextos. Soma os `INSERT_DEFAULTS` do tipo.
   */
  function insertParams(type, point, preset = null) {
    if (!hasUniProfile(type)) return {};
    const region = targetRegion(point);
    if (!region) return {};
    const view = viewForRegion(region);
    // `preset` (a SEP library item that starts a shared type with its own form, e.g. the SEP transformer with `inputMode = plate`) only applies inside a unifilar region
    return view === 'uni' ? {...uniParams(type), ...insertDefaults(type, region), ...preset} : exclusive(type) ? {view, ...insertDefaults(type, region)} : {};
  }
  /** Item de biblioteca com `preset` (Transformador de SEP) solto onde o preset não se aplica (fora de região ou em região de desenho convencional): recusado em vez de virar, em silêncio, o componente comum. */
  function assertPreset(type, preset, params) {
    if (!preset || Object.keys(preset).every((k) => params?.[k] !== undefined)) return;
    throw new EditorError('needs-region', regionMessage({code: 'needs-region'}, langOf()), {type, insertion: true});
  }
  /** Item exclusivo (barra, linha, falta, rede equivalente) que não ficou em região alguma: lança `EditorError` e a inserção é desfeita. */
  function assertInserted(type, assigned) {
    if (assigned?.region || !exclusive(type)) return;
    const code = assigned?.reason ?? 'needs-region';
    throw new EditorError(code, regionMessage({code: code === 'ambiguous' ? 'insert-ambiguous' : code}, langOf()), {type, insertion: true});
  }
  /** Redimensiona pela alça a partir da região `start` (o estado ao começar o gesto): move a posição se a borda é a oeste ou norte; os membros ficam. */
  function applyResize(id, start, handle, dx, dy) {
    const {region} = resizeRegion(start, handle, dx, dy), cur = doc.getComponent(id), c = componentFromRegion(region);
    const mx = c.position.x - cur.position.x, my = c.position.y - cur.position.y;
    if (mx || my) stack.moveComponents([id], mx, my);
    for (const k of ['width', 'height']) if (doc.getComponent(id).params[k] !== c.params[k]) stack.setParam(id, k, c.params[k]);
  }
  /**
   * Plano de soltar `ids` em `point` (arraste de componentes, sem regiões entre eles). `status`: `none` (nenhuma mudança de contexto: fora de
   * região e já fora), `unchanged` (já pertencem ao destino), `transfer` (`to`: id da região, ou null para sair da região), `refused`
   * (incompatível: `issues`, `to`) ou `ambiguous` (regiões sobrepostas no ponto: nada é decidido pela ordem de percurso).
   */
  function dropPlan(ids, point) {
    const list = regions(), comps = ids.map((id) => doc.getComponent(id)).filter((c) => c && !isDrawingType(c.type));
    if (!comps.length) return {status: 'none', ids: []};
    const moved = comps.map((c) => c.id), target = resolveDropTarget(list, point);
    if (target.status === 'ambiguous') return {status: 'ambiguous', ids: moved, candidates: target.candidates};
    const to = target.id ? list.find((r) => r.id === target.id) : null;
    const t = checkTransfer(comps.map((c) => ({id: c.id, type: c.type})), to);
    if (!t.ok) return {status: 'refused', ids: moved, to: to?.id ?? null, issues: t.issues};
    const same = moved.every((id) => (regionOfComponent(list, id) ?? null) === (to?.id ?? null));
    if (same) return {status: to ? 'unchanged' : 'none', ids: moved, to: to?.id ?? null};
    return {status: 'transfer', ids: moved, to: to?.id ?? null};
  }
  /** Aplica um plano `transfer` pelo `stack` (ou transação aberta `s`): tira os componentes das regiões atuais e os põe em `to` (ou em nenhuma). */
  function applyDrop(s, plan) {
    const moving = new Set(plan.ids), list = regions();
    const next = plan.to ? assignMembers(list, plan.ids, plan.to).regions : list.map((r) => ({...r, members: r.members.filter((m) => !moving.has(m))}));
    for (const r of next) {
      const before = list.find((x) => x.id === r.id);
      if (before && (before.members.length !== r.members.length || before.members.some((m, i) => m !== r.members[i]))) s.setParam(r.id, 'members', JSON.stringify(r.members));
    }
  }
  /**
   * Transferência atômica de um `dropPlan` `transfer`: associação à região, `view` dos componentes com perfil alternativo, fios e adaptadores num ÚNICO passo de desfazer.
   * O perfil de destino é o da região (`viewForRegion`); fora de região, convencional. `registry`: o do documento.
   */
  function applyDropWithProfile(registry, plan, {choices = {}} = {}) {
    const to = plan.to ? regions().find((r) => r.id === plan.to) : null;
    return applyTransfer({doc, stack, registry}, plan.ids, viewForRegion(to), {choices, extra: (s) => applyDrop(s, plan)});
  }
  return {regions, withMembers, assertNoNesting, assignOnInsert, insertParams, assertInserted, assertPreset, applyResize, dropPlan, applyDrop, applyDropWithProfile, insertTypeFor};
}
