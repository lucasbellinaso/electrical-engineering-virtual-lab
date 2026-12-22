// Etapa U4: plano de transferência de contexto (docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, seção 13). Módulo PURO: lê o estado, NÃO o altera e não toca no DOM.
// `planTransfer(state, ids, destino)` devolve o plano completo para visualização, decisão e aplicação atômica (a aplicação, um único passo de desfazer, vem na etapa seguinte).
// Hoje o único perfil alternativo é o do transformador trifásico (conv <-> uni). Componentes sem perfil alternativo "movem sem alterar".
import {groupsOf, hasUniProfile, viewOf} from './port-profile.js?v=1.1.183';

const PHYSICAL = {transformer3ph: (params) => groupsOf('transformer3ph', {...params, view: 'uni'})};   // lados e pinos físicos, qualquer que seja o perfil atual

const endpointKey = (e) => (e.componentId !== undefined ? `${e.componentId}.${e.portId}` : e.junctionId !== undefined ? `junction:${e.junctionId}` : 'point');
const wiresAt = (state, id, pin) => state.wires.filter((w) => [w.from, w.to].some((e) => e.componentId === id && e.portId === pin));
const otherEnd = (w, id, pin) => (w.from.componentId === id && w.from.portId === pin ? w.to : w.from);

/**
 * Classifica os três pinos de fase de um lado:
 *  - `free`      nenhum fio: nada a refazer;
 *  - `merge`     um fio por fase, cada um indo ao pino do MESMO condutor de um lado trifásico (A→A, B→B, C→C) de outro componente que também vai a `uni`: viram um fio agrupado;
 *  - `boundary`  um fio por fase, indo a pinos que ficam convencionais (fora da seleção ou sem perfil): exige adaptador Agrupar na fronteira;
 *  - `ambiguous` qualquer outro caso (fase sem fio, fio em junção, vários fios no pino, fases em lados diferentes): decisão do usuário.
 */
function classifySide(state, id, side, moving, destinationOf) {
  const per = side.pins.map((pin) => wiresAt(state, id, pin));
  if (per.every((w) => w.length === 0)) return {kind: 'free'};
  if (per.some((w) => w.length !== 1)) return {kind: 'ambiguous', reason: per.some((w) => w.length > 1) ? 'several-wires-on-pin' : 'phase-without-wire'};
  const ends = per.map((w, k) => otherEnd(w[0], id, side.pins[k]));
  if (ends.some((e) => e.componentId === undefined)) return {kind: 'ambiguous', reason: 'junction-or-point'};
  const comps = new Set(ends.map((e) => e.componentId));
  if (comps.size !== 1) return {kind: 'ambiguous', reason: 'phases-to-different-components'};
  const [peerId] = comps, peer = state.components.find((c) => c.id === peerId);
  if (!peer) return {kind: 'ambiguous', reason: 'unknown-peer'};
  // o par vira feixe se o outro componente também vai (ou já está) em `uni` e os três fios chegam aos pinos A, B, C do MESMO lado dele, na mesma ordem
  const peerView = moving.has(peerId) ? destinationOf(peer) : viewOf(peer.params);
  const peerSides = PHYSICAL[peer.type]?.(peer.params) ?? [];
  const peerSide = peerSides.find((s) => ends.every((e, k) => e.portId === s.pins[k]));
  if (peerSide && peerView === 'uni') {
    // reciprocidade: o outro lado também tem UM fio por fase, e cada um é o mesmo fio que chega aqui. Sem isso (derivação, fio a mais, fase solta) a fusão é unilateral e
    // removeria fios de que o outro lado precisa: o lado fica ambíguo e pede decisão.
    const mine = per.map((w) => w[0].id);
    const reciprocal = peerSide.pins.every((pin, k) => { const ws = wiresAt(state, peerId, pin); return ws.length === 1 && ws[0].id === mine[k]; });
    if (!reciprocal) return {kind: 'ambiguous', reason: 'peer-not-reciprocal', wires: mine};
    return {kind: 'merge', peer: peerId, peerGroup: peerSide.group, wires: mine};
  }
  return {kind: 'boundary', peers: [...comps], wires: per.map((w) => w[0].id), ends: ends.map(endpointKey)};
}

/**
 * Plano de transferência de `ids` para o contexto `destino` ('uni' | 'conv').
 * @returns {{ok:boolean, items:object[], decisions:object[], warnings:string[], blocked:string[]}}
 *  - items: {id, type, change:'move'|'set-view', from, to, sides:[{group, kind, ...}]}
 *  - decisions: o que o usuário precisa escolher (lados ambíguos); enquanto houver, `ok` é false
 *  - blocked: motivos que impedem a operação (ex.: destino inválido, componente inexistente)
 *  `uni -> conv` não precisa de decisão: cada fio agrupado se expande em um fio por condutor, nos pinos físicos (`expand`).
 */
export function planTransfer(state, ids, destino) {
  const plan = {ok: true, items: [], decisions: [], warnings: [], blocked: []};
  if (destino !== 'uni' && destino !== 'conv') { plan.blocked.push('invalid-destination'); plan.ok = false; return plan; }
  const comps = ids.map((id) => state.components.find((c) => c.id === id));
  if (comps.some((c) => !c)) { plan.blocked.push('unknown-component'); plan.ok = false; return plan; }
  const moving = new Set(ids);
  const destinationOf = (c) => (hasUniProfile(c.type) ? destino : viewOf(c.params));
  for (const c of comps) {
    if (!hasUniProfile(c.type)) { plan.items.push({id: c.id, type: c.type, change: 'move', from: null, to: null, sides: []}); continue; }
    const from = viewOf(c.params);
    if (from === destino) { plan.items.push({id: c.id, type: c.type, change: 'move', from, to: destino, sides: []}); continue; }
    const sides = PHYSICAL[c.type](c.params).map((s) => {
      if (destino === 'conv') {
        // grupo -> N fios: cada fio da porta agrupada vira um por condutor, nos pinos físicos
        return {group: s.group, kind: 'expand', wires: wiresAt(state, c.id, s.group).map((w) => w.id), pins: s.pins};
      }
      const r = classifySide(state, c.id, s, moving, destinationOf);
      if (r.kind === 'ambiguous') plan.decisions.push({id: c.id, group: s.group, reason: r.reason, options: ['keep-conventional', 'insert-adapters', 'cancel']});
      if (r.kind === 'boundary') plan.warnings.push(`${c.id}.${s.group}: fios de fronteira; será inserido um adaptador Agrupar (ABC) por lado`);
      return {group: s.group, ...r};
    });
    plan.items.push({id: c.id, type: c.type, change: 'set-view', from, to: destino, sides});
  }
  if (plan.decisions.length) plan.ok = false;
  return plan;
}
