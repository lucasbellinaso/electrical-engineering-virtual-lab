// Bases e zonas da Região SEP para a interface (Etapa B3): pega a rede do editor (netlist do FastSim), aplica `analyzeRegionBases` e devolve o que a
// interface mostra: zonas com Vb, Zb e Ib já em texto, mensagens traduzidas e as barras (pinos) que podem ser âncora, base manual ou decisão. Sem DOM.
import {analyzeRegionBases} from './region-bases.js?v=1.1.183';
import {regionMessage} from './region-messages.js?v=1.1.183';

const NUM_PARAMS = /^(n[123]|windings)$/;

/** Componentes da netlist do FastSim no formato da análise: pinos -> redes e parâmetros numéricos (espiras). `reference`: redes com `ground`. */
export function netlistForBases(netlist) {
  const comps = [], reference = new Set();
  for (const c of netlist?.components ?? []) {
    if (c.type === 'ground') { for (const net of Object.values(c.ports ?? {})) reference.add(net); continue; }
    const params = {};
    for (const [k, v] of Object.entries(c.params ?? {})) params[k] = NUM_PARAMS.test(k) && k !== 'windings' ? Number(v) : v;
    comps.push({id: c.id, type: c.type, pins: {...(c.ports ?? {})}, params});
  }
  return {comps, reference};
}

/** Tensão em V como texto na unidade da região (`pu` mostra kV: a base em si é uma grandeza física). */
export function formatVoltage(v, unit = 'kV') { return unit === 'V' ? `${Number(v.toPrecision(6))} V` : `${Number((v / 1e3).toPrecision(6))} kV`; }
export const formatImpedance = (z) => `${Number(z.toPrecision(5))} Ω`;
export const formatCurrent = (i) => (i >= 1e4 ? `${Number((i / 1e3).toPrecision(5))} kA` : `${Number(i.toPrecision(5))} A`);

/**
 * Relatório de bases de uma região: `{declared, zones: [{id, buses, source, status, Vb, Zb, Ib, text}], messages: [{severity, code, text}], choices: [pino]}`.
 * `isElectrical(type, pin, params)` diz se o pino é elétrico de potência na configuração da instância; sem ele todo pino vale.
 */
export function basesReport(region, netlist, {lang = 'pt-BR', isElectrical = () => true} = {}) {
  const {comps: all, reference} = netlistForBases(netlist), members = new Set(region.members);
  // só pinos elétricos de potência entram no cálculo (eixo mecânico, sinais de controle e ligações térmicas não são barras); a pergunta usa os
  // parâmetros da instância, pois os pinos de alguns componentes dependem deles (terceiro enrolamento, neutros de ligação Δ)
  const comps = all.map((c) => ({...c, pins: Object.fromEntries(Object.entries(c.pins).filter(([pin]) => isElectrical(c.type, pin, c.params)))}));
  const byNet = new Map();   // uma barra por rede: o menor pino representa as ligadas a ela
  for (const c of comps) if (members.has(c.id)) for (const [pin, net] of Object.entries(c.pins)) {
    if (reference.has(net)) continue;
    const ref = `${c.id}.${pin}`;
    if (!byNet.has(net) || ref < byNet.get(net)) byNet.set(net, ref);
  }
  const choices = [...byNet.values()].sort();
  const a = analyzeRegionBases(region, comps, {reference}), unit = region.units?.voltage === 'V' ? 'V' : 'kV';
  const byZone = new Map();
  for (const [pin, b] of a.pins) if (!byZone.has(b.zone)) byZone.set(b.zone, b);
  const zones = a.zones.map((z) => {
    const b = byZone.get(z.id), row = {id: z.id, buses: z.buses, source: z.source, status: z.status, Vb: z.Vb ?? null, Zb: b?.Zb ?? null, Ib: b?.Ib ?? null};
    row.text = row.Vb === null ? {Vb: '—', Zb: '—', Ib: '—'} : {Vb: formatVoltage(row.Vb, unit), Zb: formatImpedance(row.Zb), Ib: formatCurrent(row.Ib)};
    return row;
  });
  const messages = a.diagnostics.map((d) => ({severity: d.severity === 'error' ? 'error' : 'warning', code: d.code, text: regionMessage(d, lang)}));
  return {declared: a.declared, zones, messages, choices, pins: a.pins};
}

/**
 * Rótulos de Vb sobre as barras de uma região: um por barra (a rede de cada pino representante), no ponto do pino. `positionOf(componentId, pin)`
 * devolve a posição do pino no desenho (ou null). Só barras com base resolvida têm rótulo; zona sem base fica sem rótulo e o painel explica o motivo.
 */
export function baseLabelPlan(region, report, positionOf) {
  const unit = region.units?.voltage === 'V' ? 'V' : 'kV', out = [];
  for (const pin of report?.choices ?? []) {
    const b = report.pins.get(pin);
    if (!b || b.Vb === null || b.Vb === undefined) continue;
    const at = pin.indexOf('.'), p = positionOf(pin.slice(0, at), pin.slice(at + 1));
    if (p) out.push({pin, zone: b.zone, x: p.x, y: p.y, text: formatVoltage(b.Vb, unit)});
  }
  return out;
}
