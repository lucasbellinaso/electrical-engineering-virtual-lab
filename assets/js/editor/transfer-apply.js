// Etapa U4 (parte 2): aplicação ATÔMICA de um plano de `planTransfer` sobre a pilha de comandos. Tudo corre numa transação: um único passo de desfazer/refazer.
//  conv -> uni: cada lado `merge` troca três fios por um fio agrupado; cada lado de fronteira (ou ambíguo com a decisão `insert-adapters`) ganha um Agrupar (ABC, ou as fases do ramal) ao lado do
//               transformador (os fios reaproveitados, sem tocar na outra ponta); em seguida `view` muda e o neutro mantém o fio (portCarry).
//  uni -> conv: cada fio de grupo passa por um Separar junto do transformador, ligado aos pinos físicos; `view` muda. Nada se descarta.
import {EditorError, portsOf} from './document.js?v=1.1.183';
import {groupsOf, uniSides} from './port-profile.js?v=1.1.183';
import {planTransfer} from './transfer.js?v=1.1.183';

/** Agrupar ou Separar com os condutores do lado: ABC, ou só as fases de um ramal (docs/SEP-LATERALS.md). */
const adapterFor = (side) => ({n: side.set.length, as: 'bundle', conductors: side.set});
const wiresAt = (doc, id, pin) => doc.state.wires.filter((w) => [w.from, w.to].some((e) => e.componentId === id && e.portId === pin));
const endAt = (w, id, pin) => (w.from.componentId === id && w.from.portId === pin ? 'from' : 'to');

/**
 * @param {{doc, stack, registry}} ctx
 * @param {string[]} ids componentes
 * @param {'uni'|'conv'} destino
 * @param {{choices?: Object<string,'keep-conventional'|'insert-adapters'|'cancel'>, extra?: (s)=>void}} opts `choices` responde às decisões do plano (chave `id.grupo`); `extra(s)` roda na MESMA
 *   transação (por exemplo, associar à região), para que associação, `view` e fios sejam um só passo de desfazer.
 * @returns {{applied:boolean, plan:object}} `applied=false` quando cancelado
 */
export function applyTransfer({doc, stack, registry}, ids, destino, {choices = {}, extra = null} = {}) {
  let plan = planTransfer(doc.state, ids, destino, {registry});
  if (plan.blocked.length) throw new EditorError('transfer-blocked', `Transferência recusada: ${plan.blocked.join(', ')}`, plan);
  const pending = (p) => p.decisions.filter((d) => !choices[`${d.id}.${d.group}`] || !d.options.includes(choices[`${d.id}.${d.group}`]));
  if (pending(plan).length) throw new EditorError('transfer-undecided', `Decisão pendente: ${pending(plan).map((d) => `${d.id}.${d.group}`).join(', ')}`, {decisions: pending(plan)});
  if (plan.decisions.some((d) => choices[`${d.id}.${d.group}`] === 'cancel')) return {applied: false, plan};
  // `keep-conventional` tira o componente INTEIRO da conversão; o plano é refeito com a seleção efetiva, de modo que um par que contava com ele passa a ter fronteira (adaptador)
  // em vez de uma fusão para uma porta agrupada que não vai existir. Decisões novas que surgirem ainda precisam de resposta.
  const keep = new Set(plan.decisions.filter((d) => choices[`${d.id}.${d.group}`] === 'keep-conventional').map((d) => d.id));
  if (keep.size) {
    plan = planTransfer(doc.state, ids, destino, {keep, registry});
    if (pending(plan).length) throw new EditorError('transfer-undecided', `Decisão pendente: ${pending(plan).map((d) => `${d.id}.${d.group}`).join(', ')}`, {decisions: pending(plan)});
    if (plan.decisions.some((d) => choices[`${d.id}.${d.group}`] === 'cancel')) return {applied: false, plan};
  }
  stack.transaction('transferir contexto', (s) => {
    const items = plan.items.filter((i) => i.change === 'set-view');
    const adapters = [], joins = new Map();   // adaptadores a ligar depois da troca de `view`; fios agrupados a criar (sem duplicar o par)
    for (const it of items) {
      const c = doc.getComponent(it.id), sides = groupsOf(it.type, {...c.params, view: 'uni'});
      for (const side of it.sides) {
        const phys = sides.find((x) => x.group === side.group);
        const wantAdapter = destino === 'uni' ? (side.kind === 'boundary' || (side.kind === 'ambiguous' && choices[`${it.id}.${side.group}`] === 'insert-adapters')) : side.kind === 'expand' && side.wires.length > 0;
        if (side.kind === 'merge') {
          const key = [`${it.id}.${side.group}`, `${side.peer}.${side.peerGroup}`].sort().join('|');
          if (!joins.has(key)) joins.set(key, {a: {componentId: it.id, portId: side.group}, b: {componentId: side.peer, portId: side.peerGroup}, remove: side.wires});
        } else if (wantAdapter) {
          const comp = doc.getComponent(it.id), ports = portsOf(registry, destino === 'uni' ? comp : {...comp, params: {...comp.params, view: 'uni'}});
          const pin = ports.find((p) => p.id === (destino === 'uni' ? phys.pins[0] : side.group)) ?? ports[0], d = pin.dir;
          const at = {x: pin.position.x + (d.x || -1) * 60, y: pin.position.y + (d.y || 0) * 60 - 20};
          const type = destino === 'uni' ? 'mux' : 'demux';
          const id = s.addComponent({type, position: {x: Math.round(at.x / 10) * 10, y: Math.round(at.y / 10) * 10}, params: adapterFor(phys)});
          if (destino === 'uni') {
            phys.pins.forEach((p, k) => { for (const w of wiresAt(doc, it.id, p)) s.connectWireEnd(w.id, endAt(w, it.id, p), {componentId: id, portId: `u${k + 1}`}); });
            adapters.push({id, bundlePin: 'y', to: {componentId: it.id, portId: side.group}});
          } else {
            for (const w of wiresAt(doc, it.id, side.group)) s.connectWireEnd(w.id, endAt(w, it.id, side.group), {componentId: id, portId: 'u'});
            adapters.push({id, members: phys.pins.map((p, k) => ({from: {componentId: id, portId: `y${k + 1}`}, to: {componentId: it.id, portId: p}}))});
          }
        }
      }
    }
    for (const j of joins.values()) for (const w of j.remove) if (doc.state.wires.some((x) => x.id === w)) s.removeWire(w);
    // uni -> conv: the common neutral (`Sn`) wire moves to the first return pin (portCarry); the other return pins are tied to it with wires, so nothing is left floating
    const ties = destino === 'conv' ? items.flatMap((it) => uniSides(it.type, doc.getComponent(it.id).params).filter((x) => x.neutral?.pins.length > 1 && wiresAt(doc, it.id, x.neutral.id).length > 0).map((x) => ({id: it.id, pins: x.neutral.pins}))) : [];
    // conv -> uni: a wire joining two return pins of the same component (an–bn) becomes a wire from Sn to Sn: it is redundant once they are one port, so it goes first (nothing is lost)
    if (destino === 'uni') for (const it of items) for (const x of uniSides(it.type, doc.getComponent(it.id).params).filter((q) => q.neutral?.pins.length > 1)) {
      const mine = new Set(x.neutral.pins);
      for (const w of doc.state.wires.filter((q) => [q.from, q.to].every((e) => e.componentId === it.id && mine.has(e.portId)))) s.removeWire(w.id);
    }
    for (const it of items) s.setParam(it.id, 'view', destino);
    for (const t of ties) for (const p of t.pins.slice(1)) s.addWire({from: {componentId: t.id, portId: t.pins[0]}, to: {componentId: t.id, portId: p}});
    for (const j of joins.values()) s.addWire({from: j.a, to: j.b});
    for (const a of adapters) {
      if (a.members) for (const m of a.members) s.addWire(m);
      else s.addWire({from: {componentId: a.id, portId: a.bundlePin}, to: a.to});
    }
    extra?.(s);
  });
  return {applied: true, plan};
}
