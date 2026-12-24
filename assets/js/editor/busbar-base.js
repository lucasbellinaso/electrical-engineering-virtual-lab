// Tensão de base de uma barra do desenho unifilar (busbar). A barra é só desenho: o cálculo de bases nomeia cada barra por um pino `Comp.pino` da rede dela,
// e a lista `bases` da Região SEP guarda `pino=Vb`. Aqui a barra desenhada é traduzida para esse mesmo dado (os pinos de fase A dos componentes ligados a ela), para que
// as propriedades da barra e o painel "Bases e zonas" leiam e escrevam a MESMA lista e nunca divirjam. Puro: sem DOM.
import {computeNets} from './document.js?v=1.1.183';
import {groupsOf} from './port-profile.js?v=1.1.183';
import {formatPinValue} from './regions.js?v=1.1.183';

/**
 * Pinos (`Comp.pino`, fase de menor índice) dos componentes ligados direto à barra `busId` por portas de grupo do perfil unifilar. Vazio se a barra não existe
 * ou nada está ligado a ela.
 */
export function busbarPins(state, registry, busId) {
  const bus = state.components.find((c) => c.id === busId && c.type === 'busbar');
  if (!bus) return [];
  const byId = new Map(state.components.map((c) => [c.id, c]));
  const out = [];
  for (const net of computeNets(state, registry)) {
    if (!net.ports.some((p) => p.componentId === busId)) continue;
    for (const p of net.ports) {
      const c = byId.get(p.componentId);
      if (!c || c.id === busId) continue;
      const side = groupsOf(c.type, c.params).find((s) => s.group === p.portId);
      if (side?.pins?.length) out.push(`${c.id}.${side.pins[0]}`);
    }
  }
  return out;
}

/** `netlist` do FastSim -> mapa `Comp.pino` -> rede, no mesmo formato da análise de bases (terra fora). */
function netMap(netlist) {
  const out = new Map(), ground = new Set();
  for (const c of netlist?.components ?? []) if (c.type === 'ground') for (const n of Object.values(c.ports ?? {})) ground.add(n);
  for (const c of netlist?.components ?? []) if (c.type !== 'ground') for (const [pin, net] of Object.entries(c.ports ?? {})) if (!ground.has(net)) out.set(`${c.id}.${pin}`, net);
  return out;
}

/** Nome de barra desenhada de um pino (ou null): `busOf('EQ1.a') === 'BB1'`. Serve ao painel "Bases e zonas" para mostrar a barra pelo nome. */
export function busbarNamer(state, registry, netlist) {
  const nets = netMap(netlist), byNet = new Map();
  for (const c of state.components) if (c.type === 'busbar') for (const pin of busbarPins(state, registry, c.id)) { const n = nets.get(pin); if (n !== undefined && !byNet.has(n)) byNet.set(n, c.id); }
  return (pin) => { const n = nets.get(pin); return n === undefined ? null : byNet.get(n) ?? null; };
}

/**
 * Situação da tensão de base de uma barra: `{region, pin, manual, Vb, source}`. `region` é a região que tem a barra (um componente ligado a ela é membro) ou null;
 * `pin` é o pino que nomeia a barra nas bases; `manual` é a base manual escrita nela (V) ou null; `Vb` a base resolvida da zona (V) ou null; `source` a origem
 * (`manual`, `anchor`, `propagated`, `decision`) ou null. `report`: `basesReport(region, netlist, ...)` da região devolvida por `regionOf(pins)`.
 */
export function busbarBaseInfo(state, registry, busId, {regions, netlist, reportOf}) {
  const pins = busbarPins(state, registry, busId), nets = netMap(netlist);
  const region = regions.find((r) => pins.some((p) => r.members.includes(p.slice(0, p.indexOf('.'))))) ?? null;
  if (!region) return {region: null, pin: null, manual: null, Vb: null, source: null};
  const mine = pins.filter((p) => region.members.includes(p.slice(0, p.indexOf('.')))), netOfBus = new Set(mine.map((p) => nets.get(p)).filter((n) => n !== undefined));
  const pin = mine.find((p) => nets.has(p)) ?? mine[0], entry = region.base?.points.find((x) => netOfBus.has(nets.get(x.pin)));
  const report = reportOf(region), b = report?.pins?.get(pin);
  const zone = b ? report.zones.find((z) => z.id === b.zone) : null;
  return {region, pin, manual: entry ? entry.Vb : null, Vb: b?.Vb ?? null, source: zone?.status === 'resolved' ? zone.source : null};
}

/**
 * Lista `bases` da região (texto JSON, como o parâmetro `bases`) com a base manual desta barra trocada por `Vb` (V), ou retirada se `Vb` é null. Tira
 * qualquer entrada de outro pino da mesma rede, para a barra nunca ficar com duas bases.
 */
export function basesWithBusbar(region, info, netlist, Vb) {
  const nets = netMap(netlist), mine = nets.get(info.pin);
  const keep = (region.base?.points ?? []).filter((x) => x.pin !== info.pin && (mine === undefined || nets.get(x.pin) !== mine));
  return JSON.stringify([...keep, ...(Vb === null ? [] : [{pin: info.pin, Vb}])].map(formatPinValue));
}
