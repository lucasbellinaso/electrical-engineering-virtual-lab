// Bases da Região SEP sobre a rede de uma região (Etapa B2): extrai barras, ligações e transformadores dos componentes-membros e aplica `formZones`
// (editor/bases.js). Puro: o chamador (editor ou validador EVLM) entrega os componentes com os pinos já ligados a redes. Os diagnósticos têm
// códigos estáveis e nomeiam as barras por pino (`Comp.pino`), o mesmo nome usado em `anchor`, `bases` e `decisions`.
import {formZones, BASE_TOLERANCE} from './bases.js?v=1.1.183';

/** Elementos de dois terminais em série: ligam duas barras da mesma zona (linhas e impedâncias). Em derivação (um terminal na referência) não ligam nada. */
export const TIE_TYPES = Object.freeze(['resistor', 'inductor', 'capacitor']);
const TIE_PINS = Object.freeze(['p', 'n']);
const LINE_PINS = Object.freeze(['a', 'b', 'c', 'a2', 'b2', 'c2']);
/** Tipos com o mesmo papel da linha: as seis pontas estão na mesma zona. Na derivação de fases só há, do lado Q, as fases do ramal. */
const LINE_TYPES = Object.freeze(['line', 'phase_tap', 'voltage_regulator']);
/** Elementos em série sem queda de tensão nominal (amperímetro, polos das chaves NA e NF): os dois lados são a mesma zona, com o contato aberto ou fechado. A comutadora fica de fora: pode escolher entre tensões diferentes. */
export const SERIES_PAIRS = Object.freeze({ammeter: Object.freeze([['p', 'n']]), ...Object.fromEntries(['switch', 'switch_nc'].map((t) => [t, Object.freeze([['p', 'n'], ['p2', 'n2'], ['p3', 'n3'], ['p4', 'n4']])]))});
/** Pares de fases de um terminal: os três, para que um ramal sem uma das fases (docs/SEP-LATERALS.md) ainda junte as que tem. */
const PHASE_PAIRS = Object.freeze([['a', 'b'], ['a', 'c'], ['b', 'c']]);
/** Terminais trifásicos sem outro lado (rede equivalente, falta): as fases a, b, c são uma barra no unifilar. */
export const PHASE_TERMINALS = Object.freeze(['equivalent_grid', 'fault']);
/** Bancos trifásicos de R, L ou C: as fases a, b, c são uma barra no unifilar; em série (`role=series`) cada fase liga `a` a `a2` etc. e a zona continua do outro lado. */
export const BANK_TYPES = Object.freeze(['resistor3ph', 'inductor3ph', 'capacitor3ph']);
/** Enrolamentos do transformador trifásico: pinos de fase de cada um e os parâmetros de espiras e ligação. */
export const TRANSFORMER_WINDINGS = Object.freeze([
  {k: 1, phases: ['A', 'B', 'C']}, {k: 2, phases: ['a', 'b', 'c']}, {k: 3, phases: ['t1', 't2', 't3']},
]);
/** Fator tensão de linha / tensão de fase da ligação: Y vale √3, D vale 1 (a tensão de fase do triângulo já é a de linha). */
/** Pino de neutro -> número do enrolamento. */
const NEUTRAL_PINS = Object.freeze({N: 1, n: 2, tn: 3});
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
  const base = region.base ?? null, declared = !!(base && (base.anchor || base.points.length || base.decisions.length));
  if (!declared) return {declared: false, diagnostics: [], zones: [], pins: new Map()};
  const diagnostics = [], members = new Set(region.members), mine = comps.filter((c) => members.has(c.id));
  const netOf = new Map(), pinsOf = new Map();   // 'Comp.pino' -> rede; rede -> ['Comp.pino']
  // Neutros do transformador: condutor do enrolamento, não zona de tensão própria. Uma rede de neutro que só tem pinos de neutro (e não é a referência) fica
  // fora das barras e o pino de neutro vale a barra das fases do seu enrolamento (Y-Y com neutro comum ou flutuante não junta nem separa zonas).
  const isNeutral = (c, pin) => c.type === 'transformer3ph' && NEUTRAL_PINS[pin] !== undefined;
  const shuntToRef = (c) => TIE_TYPES.includes(c.type) && TIE_PINS.some((q) => reference.has(c.pins?.[q]));   // resistor de aterramento de neutro etc.
  const phaseNets = new Set();
  for (const c of mine) if (!shuntToRef(c)) for (const [pin, net] of Object.entries(c.pins ?? {})) if (!isNeutral(c, pin)) phaseNets.add(net);
  const neutralNet = new Map();   // rede só de neutro -> rede das fases do enrolamento dono do neutro
  const neutralOf = new Map();    // 'Comp.pino' do neutro de transformador -> rede das fases do seu enrolamento (vale também com neutro comum)
  for (const c of mine) for (const [pin, net] of Object.entries(c.pins ?? {})) {
    if (!isNeutral(c, pin) || reference.has(net) || phaseNets.has(net)) continue;
    const w = TRANSFORMER_WINDINGS[NEUTRAL_PINS[pin] - 1], own = w?.phases.map((q) => c.pins?.[q]).find((n) => n && !reference.has(n));
    if (own === undefined) continue;
    neutralOf.set(`${c.id}.${pin}`, own);
    if (!neutralNet.has(net)) neutralNet.set(net, own);
  }
  for (const c of mine) for (const [pin, net] of Object.entries(c.pins ?? {})) {
    const ref = `${c.id}.${pin}`;
    if (neutralOf.has(ref) || neutralNet.has(net)) { netOf.set(ref, neutralOf.get(ref) ?? neutralNet.get(net)); continue; }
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
    } else if (LINE_TYPES.includes(c.type)) {   // linha: as duas pontas estão na mesma zona, e as fases de cada ponta são uma barra
      const nets = LINE_PINS.map((p) => c.pins?.[p]).filter((n) => n && buses.has(n));
      for (const n of nets.slice(1)) if (n !== nets[0]) ties.push({id: c.id, a: nets[0], b: n});
    } else if (SERIES_PAIRS[c.type] || PHASE_TERMINALS.includes(c.type)) {
      for (const [x, y] of SERIES_PAIRS[c.type] ?? PHASE_PAIRS) { const a = c.pins?.[x], b = c.pins?.[y]; if (a && b && a !== b && buses.has(a) && buses.has(b)) ties.push({id: `${c.id}:${x}${y}`, a, b}); }
    } else if (BANK_TYPES.includes(c.type)) {
      const pairs = [...PHASE_PAIRS, ...(String(c.params?.role) === 'series' ? [['a', 'a2'], ['b', 'b2'], ['c', 'c2']] : [])];
      for (const [x, y] of pairs) { const a = c.pins?.[x], b = c.pins?.[y]; if (a && b && a !== b && buses.has(a) && buses.has(b)) ties.push({id: `${c.id}:${x}${y}`, a, b}); }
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
  const decided = new Map();   // zona -> {pin, Vb}; duas decisões diferentes na mesma zona são incompatíveis, qualquer que seja a ordem
  const clash = new Set();
  for (const {pin, Vb} of base.decisions) {
    const net = busOf(pin, 'decisions');
    if (net === null) continue;
    const z = zoneOfNet.get(net), cur = decided.get(z);
    if (!cur) decided.set(z, {pin, Vb});
    else if (Math.abs(cur.Vb - Vb) > BASE_TOLERANCE * Math.max(cur.Vb, Vb)) { clash.add(z); diagnostics.push(diag('base-incompatible-in-zone', 'error', {buses: [cur.pin, pin].sort(), pins: [cur.pin, pin].sort()})); }
  }
  for (const [z, d] of decided) if (!clash.has(z)) decisions[z] = d.Vb;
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
