// Bases da Região SEP sobre a rede de uma região (Etapa B2): extrai barras, ligações e transformadores dos componentes-membros e aplica `formZones`
// (editor/bases.js). Puro: o chamador (editor ou validador EVLM) entrega os componentes com os pinos já ligados a redes. Os diagnósticos têm
// códigos estáveis e nomeiam as barras por pino (`Comp.pino`), o mesmo nome usado em `anchor`, `bases` e `decisions`.
import {formZones} from './bases.js?v=1.1.183';

/** Elementos de dois terminais em série: ligam duas barras da mesma zona (linhas e impedâncias). Em derivação (um terminal na referência) não ligam nada. */
export const TIE_TYPES = Object.freeze(['resistor', 'inductor', 'capacitor']);
const TIE_PINS = Object.freeze(['p', 'n']);
/** Enrolamentos do transformador trifásico: pinos de fase de cada um e os parâmetros de espiras e ligação. */
export const TRANSFORMER_WINDINGS = Object.freeze([
  {k: 1, phases: ['A', 'B', 'C']}, {k: 2, phases: ['a', 'b', 'c']}, {k: 3, phases: ['t1', 't2', 't3']},
]);
/** Fator tensão de linha / tensão de fase da ligação: Y vale √3, D vale 1 (a tensão de fase do triângulo já é a de linha). */
export const LINE_FACTOR = Object.freeze({Y: Math.sqrt(3), D: 1});

const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
const diag = (code, severity, details = {}) => ({code, severity, ...details});

/**
 * Tensões nominais de linha RELATIVAS dos enrolamentos de um `transformer3ph` (o primeiro vale 1): Vn_k ∝ n_k · fator(ligação k). Só a razão entra na
 * propagação das bases. Devolve `{windings: [{pins, Vn}], unknown}`; `unknown` é true se alguma espira ou ligação não é um número ou Y/D.
 */
export function transformerWindings(params = {}) {
  const count = String(params.windings ?? '2') === '3' ? 3 : 2, out = [];
  let unknown = false;
  for (const w of TRANSFORMER_WINDINGS.slice(0, count)) {
    const n = num(params[`n${w.k}`] ?? 1), f = LINE_FACTOR[params[`conn${w.k}`] ?? 'Y'];
    if (n === null || f === undefined) { unknown = true; continue; }
    out.push({k: w.k, phases: w.phases, Vn: n * f});
  }
  if (out.length) { const v1 = out[0].Vn; for (const w of out) w.Vn /= v1; }
  return {windings: out, unknown};
}

/**
 * Zonas de base de uma região. `region`: região normalizada (`base`, `Vbase`, `Sbase`, `members`). `comps`: `[{id, type, params, pins: {pino: rede}}]`
 * com os pinos elétricos de potência já ligados a redes; `reference`: conjunto das redes de referência (terra), que não são barras.
 * Sem âncora nem bases manuais declaradas não há o que conferir (`declared: false`), como nos arquivos legados.
 */
export function analyzeRegionBases(region, comps, {reference = new Set()} = {}) {
  const base = region.base ?? null, declared = !!(base && (base.anchor || base.points.length));
  if (!declared) return {declared: false, diagnostics: [], zones: [], pins: new Map()};
  const diagnostics = [], members = new Set(region.members), mine = comps.filter((c) => members.has(c.id));
  const netOf = new Map(), pinsOf = new Map();   // 'Comp.pino' -> rede; rede -> ['Comp.pino']
  for (const c of mine) for (const [pin, net] of Object.entries(c.pins ?? {})) {
    const ref = `${c.id}.${pin}`;
    netOf.set(ref, net);
    if (reference.has(net)) continue;
    if (!pinsOf.has(net)) pinsOf.set(net, []);
    pinsOf.get(net).push(ref);
  }
  const label = (net) => [...(pinsOf.get(net) ?? [net])].sort()[0];
  const buses = new Map([...pinsOf.keys()].sort().map((net) => [net, {id: net}]));
  const ties = [], transformers = [];
  for (const c of mine) {
    if (TIE_TYPES.includes(c.type)) {
      const [a, b] = TIE_PINS.map((p) => c.pins?.[p]);
      if (a && b && a !== b && buses.has(a) && buses.has(b)) ties.push({id: c.id, a, b});
    } else if (c.type === 'transformer3ph') {
      const {windings, unknown} = transformerWindings(c.params);
      if (unknown) diagnostics.push(diag('base-transformer-ratio-unknown', 'warning', {transformer: c.id}));
      const ws = [];
      for (const w of windings) {
        const nets = w.phases.map((p) => c.pins?.[p]).filter((n) => n && buses.has(n));
        if (!nets.length) continue;
        for (const n of nets.slice(1)) if (n !== nets[0]) ties.push({id: `${c.id}:${w.k}`, a: nets[0], b: n});   // as fases do mesmo enrolamento são uma barra no unifilar
        ws.push({bus: nets[0], Vn: w.Vn});
      }
      if (!unknown && ws.length > 1) transformers.push({id: c.id, windings: ws});
    }
  }
  const busOf = (pin, field) => {
    const net = netOf.get(pin);
    if (net === undefined) { diagnostics.push(diag('base-pin-unknown', 'error', {pin, field})); return null; }
    if (reference.has(net)) { diagnostics.push(diag('base-pin-on-reference', 'error', {pin, field})); return null; }
    return net;
  };
  // âncora e bases manuais; duas bases diferentes no mesmo pino/rede são incompatíveis
  let anchor;
  if (base.anchor) {
    const net = busOf(base.anchor, 'anchor');
    if (net !== null) { if (region.Vbase) anchor = {bus: net, Vb: region.Vbase}; else diagnostics.push(diag('base-anchor-without-vbase', 'error', {pin: base.anchor})); }
  }
  const manual = new Map();
  for (const {pin, Vb} of base.points) {
    const net = busOf(pin, 'bases');
    if (net === null) continue;
    if (manual.has(net) && manual.get(net).Vb !== Vb) diagnostics.push(diag('base-incompatible-in-zone', 'error', {buses: [manual.get(net).pin, pin].sort(), pins: [manual.get(net).pin, pin].sort()}));
    else if (!manual.has(net)) manual.set(net, {pin, Vb});
  }
  const net0 = {buses: [...buses.values()].map((b) => (manual.has(b.id) ? {id: b.id, Vb: manual.get(b.id).Vb} : b)), ties, transformers};
  const opts = {Sb: region.Sbase, phases: base.phases, ...(anchor ? {anchor} : {})};
  // decisões: o pino nomeia a zona (a primeira passada dá o mapa barra -> zona)
  const first = formZones(net0, opts), zoneOfNet = new Map(first.zones.flatMap((z) => z.buses.map((b) => [b, z.id]))), decisions = {};
  for (const {pin, Vb} of base.decisions) { const net = busOf(pin, 'decisions'); if (net !== null) decisions[zoneOfNet.get(net)] = Vb; }
  const r = Object.keys(decisions).length ? formZones(net0, {...opts, decisions}) : first;
  const zoneLabel = (zid) => label(r.zones.find((z) => z.id === zid)?.buses[0] ?? zid);
  const named = (list) => list.map((b) => label(b));
  for (const d of r.diagnostics) {
    switch (d.code) {
      case 'base-incompatible-in-zone': diagnostics.push(diag(d.code, d.severity, {buses: named(d.buses), voltages: d.voltages.map((v) => ({pin: label(v.bus), Vb: v.Vb}))})); break;
      case 'base-loop-inconsistent': diagnostics.push(diag(d.code, d.severity, {zones: d.zones.map(zoneLabel), buses: named(d.buses), edges: d.edges.map((e) => ({transformer: e.transformer, from: zoneLabel(e.from), to: zoneLabel(e.to), nominalRatio: e.nominalRatio}))})); break;
      case 'base-unanchored': diagnostics.push(diag(d.code, d.severity, {zone: zoneLabel(d.zone), buses: named(d.buses)})); break;
      case 'base-residual-ratio': diagnostics.push(diag(d.code, d.severity, {transformer: d.transformer, residual: Number(d.residual.toPrecision(5)), nominalRatio: d.nominalRatio, from: zoneLabel(d.from), to: zoneLabel(d.to)})); break;
      case 'bus-unknown': case 'transformer-same-zone': break;   // pinos desconhecidos já saíram como base-pin-unknown; transformer-same-zone abaixo
      default: diagnostics.push(diag(d.code, d.severity, {...d}));
    }
    if (d.code === 'transformer-same-zone') diagnostics.push(diag(d.code, d.severity, {transformer: d.transformer, buses: named(d.buses)}));
  }
  const pins = new Map();
  for (const [ref, net] of netOf) { const b = r.busBase.get(net); if (b && b.Vb !== null) pins.set(ref, {zone: zoneLabel(b.zone), Vb: b.Vb, Zb: b.Zb, Ib: b.Ib}); }
  return {declared: true, diagnostics, zones: r.zones.map((z) => ({id: zoneLabel(z.id), buses: named(z.buses), Vb: z.Vb, source: z.source, status: z.status})), pins};
}
