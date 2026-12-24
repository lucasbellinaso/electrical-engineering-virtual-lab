// Resultados do fluxo de potência de uma Região SEP para a interface (Etapa D, docs/SEP-FLOW-CANVAS.md): textos nas unidades da região, tabelas de barras e de ramos,
// posição das anotações sobre o desenho e a assinatura que diz se o resultado ainda vale. Sem DOM e sem resolver nada: mudar unidade ou visibilidade só refaz os textos.
import {portsOf, wirePoints} from './document.js?v=1.1.183';
import {rectsIntersect} from './view/geometry.js?v=1.1.183';

/** Portas desenhadas de cada lado de um elemento: `conv` (a da fase a; num ramal sem a fase a, a da primeira presente) e `uni` (a porta agrupada), na ordem dos terminais de `flowTerminals` (fastsim/sep-flow-network.js). */
const DRAWN = Object.freeze({
  line: [['a', 'b', 'c', 'P'], ['a2', 'b2', 'c2', 'Q']], resistor3ph: [['a', 'b', 'c', 'P'], ['a2', 'b2', 'c2', 'Q']], inductor3ph: [['a', 'b', 'c', 'P'], ['a2', 'b2', 'c2', 'Q']], capacitor3ph: [['a', 'b', 'c', 'P'], ['a2', 'b2', 'c2', 'Q']],
  transformer3ph: [['A', 'B', 'C', 'H'], ['a', 'b', 'c', 'X'], ['t1', 't2', 't3', 'T']], fault: [['a', 'b', 'c', 'F']],
  voltage_regulator: [['a', 'b', 'c', 'P'], ['a2', 'b2', 'c2', 'Q']],
  switch: [['p', 'p2', 'p3', 'P'], ['n', 'n2', 'n3', 'Q']], switch_nc: [['p', 'p2', 'p3', 'P'], ['n', 'n2', 'n3', 'Q']],
});
const drawnPins = (type, side) => (DRAWN[type] ?? [['a', 'b', 'c', 'S']])[side] ?? [];

/** Uma região que o tipo de simulação Ponto de operação resolve: fluxo de potência ou curto-circuito. */
export const isFlowRegion = (region) => region.mode === 'steady' && ['power-flow', 'short-circuit'].includes(region.analysis);
export const isFaultStudy = (region) => region.analysis === 'short-circuit';

const minus = (s) => s.replace('-', '−');
const digits = (v, n) => { if (Math.abs(v) < 1e-9) return '0'; const s = Number(v.toPrecision(n)); return minus(Math.abs(s) >= 1e6 || Math.abs(s) < 1e-4 ? s.toExponential() : String(s)); };
/** Tensão de linha (V) na unidade da região; em pu usa `Vb`, a base da zona declarada na região ou, sem ela, a tensão nominal levada da fonte. */
export function formatFlowVoltage(V, unit, Vb) {
  if (unit === 'pu' && Vb > 0) return `${minus((V / Vb).toFixed(3))} pu`;
  return unit === 'V' ? `${digits(V, 5)} V` : `${digits(V / 1e3, 4)} kV`;
}
export const formatFlowAngle = (deg) => { const t = deg.toFixed(1); return `${minus(t === '-0.0' ? '0.0' : t)}°`; };
const POWER = Object.freeze({VA: [1, 'W', 'var'], kVA: [1e3, 'kW', 'kvar'], MVA: [1e6, 'MW', 'Mvar']});
/** `{P, Q}` como texto na unidade de potência da região. `floor`: abaixo dela o valor é resíduo numérico e aparece como 0. */
export function formatFlowPower({P, Q}, unit, Sbase) {
  const v = powerValues({P, Q}, unit, Sbase), u = powerUnits(unit);
  return {P: `${v.P} ${u.P}`, Q: `${v.Q} ${u.Q}`};
}
/** Os mesmos textos sem a unidade, para as tabelas (a unidade vai no cabeçalho). */
function powerValues({P, Q}, unit, Sbase) {
  const k = POWER[unit]?.[0] ?? Sbase, floor = 1e-6 * Math.max(Math.abs(P), Math.abs(Q), 1e-9 * Sbase), t = (v) => (Math.abs(v) <= floor ? '0' : digits(v / k, 4));
  return {P: t(P), Q: t(Q)};
}
/** Corrente (A) em kA, com quatro algarismos. */
export const formatFaultCurrent = (I) => (I === Infinity ? '∞' : I < 1e-3 ? '0' : digits(I / 1e3, 4));
const powerUnits = (unit) => ({P: POWER[unit]?.[1] ?? 'pu', Q: POWER[unit]?.[2] ?? 'pu'});

/** Base de tensão de uma barra para mostrar em pu: a da zona (painel Bases e zonas) ou a nominal calculada. */
function baseOf(bus, report) {
  for (const pin of bus.pins) { const b = report?.declared ? report.pins.get(pin) : null; if (b?.Vb) return b.Vb; }
  return bus.Vnom;
}

/** Nome de cada barra: o do componente Barra ligado a ela, senão o do primeiro terminal. `Map` id da barra -> `{name, busbar}`. */
export function busNames(result, state, registry, nets) {
  const byPort = new Map(), comps = new Map(state.components.map((c) => [c.id, c])), out = new Map();
  for (const n of nets) { const bar = n.ports.map((p) => comps.get(p.componentId)).filter((c) => c?.type === 'busbar').sort((a, b) => (a.id < b.id ? -1 : 1))[0]; if (bar) for (const p of n.ports) byPort.set(`${p.componentId}.${p.portId}`, bar.id); }
  for (const b of result.buses) {
    const bar = terminalsOfBus(result, b.id).map(({element, side}) => portOf(comps.get(element.id), registry, side)).filter(Boolean).map((p) => byPort.get(`${p.componentId}.${p.id}`)).find(Boolean) ?? null;
    out.set(b.id, {name: bar ?? b.id, busbar: bar});
  }
  return out;
}
const terminalsOfBus = (result, bus) => result.elements.flatMap((element) => element.terminals.map((t, side) => ({element, side, t}))).filter((x) => x.t.bus === bus);
function portOf(component, registry, side) {
  if (!component || !registry.hasType(component.type)) return null;
  const names = drawnPins(component.type, side);
  try { return portsOf(registry, component).find((p) => names.includes(p.id)) ?? null; } catch { return null; }
}

/** Valores por fase (ABC) ou por sequência (012) de uma barra ou de um terminal: `[[rótulo, valor]]`, ou null em sequência positiva e nos elementos monofásicos. Num ramal só há as fases presentes, e em 012 também se mostram as fases: sem as três não há componentes de sequência. */
function perPhase(region, x) {
  if (!x.phases) return null;
  return region.representation === '012' && x.sequence ? x.sequence.map((v, k) => [String(k), v]) : x.phases.map((v, k) => ['abc'[k], v]).filter(([, v]) => v);
}
/** Tabelas do painel: em ABC e 012 cada barra e cada terminal traz `rows`, uma linha por fase ou sequência (tensões de fase à referência), e a barra o desequilíbrio |V2|/|V1|. Barras (nome, tensão, ângulo, carregamento em relação à nominal) e terminais (elemento, barra, P, Q, I) e os totais, com as unidades à parte. */
export function flowTables(region, result, {report = null, names = new Map()} = {}) {
  const u = region.units ?? {}, name = (id) => names.get(id)?.name ?? id, S = region.Sbase;
  const phaseRows = (b) => { const rows = perPhase(region, b), Vb = baseOf(b, report) / Math.sqrt(3); return rows ? {unbalance: (b.unbalance ?? null) === null ? '—' : `${digits(100 * (b.unbalance < 1e-6 ? 0 : b.unbalance), 3)} %`, rows: rows.map(([phase, v], k) => ({phase, ...(b.prefault ? {pre: formatFlowVoltage(perPhase(region, b.prefault)[k][1].V, u.voltage, Vb)} : {}), V: formatFlowVoltage(v.V, u.voltage, Vb), pu: formatFlowVoltage(v.V, 'pu', Vb), angle: formatFlowAngle(v.angle)}))} : {}; };
  const buses = result.buses.map((b) => (b.live ? {id: b.id, name: name(b.id), live: true, ...phaseRows(b), V: formatFlowVoltage(b.V, u.voltage, baseOf(b, report)), pu: formatFlowVoltage(b.V, 'pu', baseOf(b, report)), angle: formatFlowAngle(b.angle)}
    : {id: b.id, name: name(b.id), live: false, V: '—', pu: '—', angle: '—'}));
  const terminals = result.elements.filter((e) => e.live).flatMap((e) => e.terminals.map((t) => {
    const out = e.kind === 'source' ? -1 : 1, texts = (v) => ({...powerValues({P: out * v.P, Q: out * v.Q}, u.power, S), I: v.I === null ? '' : digits(v.I, 4)}), rows = perPhase(region, t)?.concat(t.neutral ? [['n', t.neutral]] : []).map(([phase, v]) => ({phase, ...texts(v)}));
    return {element: e.id, kind: e.kind, ...(e.closed ? {state: e.closed.every(Boolean) ? 'closed' : e.closed.some(Boolean) ? 'partial' : 'open'} : {}), ...(e.machine ? {machine: e.machine.slip === undefined ? [e.machine.field === undefined ? 'angle' : 'field', formatFlowAngle(e.machine.angle), ...(e.machine.field === undefined ? [] : [`${digits(e.machine.field, 4)} A`])] : ['slip', `${digits(100 * e.machine.slip, 3)} %`]} : {}), bus: name(t.bus), ...texts(t), ...(rows ? {rows} : {})};
  }));
  const totals = result.totals && Object.fromEntries(Object.entries(result.totals).map(([k, v]) => [k, powerValues(v, u.power, S)]));
  // a tensão de um neutro é pequena e interessa em volts, em qualquer unidade da região
  const neutrals = (result.neutrals ?? []).map((q) => ({name: q.pins.join(', '), bus: name(q.bus), Vn: q.V < 1e-6 ? '0' : digits(q.V, 4), angle: q.V < 1e-6 ? '—' : formatFlowAngle(q.angle), I: q.I < 1e-9 ? '0' : digits(q.I, 4)}));
  const regulators = result.elements.filter((e) => e.live && e.regulator).map(({id, regulator: {taps, u}}) => ({name: id, rows: taps.flatMap((tap, k) => (tap === null ? [] : [{phase: 'abc'[k], tap: tap > 0 ? `+${tap}` : minus(String(tap)), u: u[k].toFixed(4)}]))}));
  return {buses, terminals, totals, neutrals, regulators, byPhase: buses.some((b) => b.rows), units: {...powerUnits(u.power), I: 'A', ...(neutrals.length ? {Vn: 'V'} : {})}, ...(result.levels ? faultTables(region, result, name) : {})};
}
/** Tabelas do curto-circuito, em kA: `faults` (uma linha por fase ou sequência e a corrente de terra) e `levels` (Scc na unidade de potência da região; ∞ na barra de fonte ideal). */
function faultTables(region, {faults, levels}, name) {
  const unit = region.units?.power, k = {VA: 1, kVA: 1e3, MVA: 1e6}[unit] ?? region.Sbase, I = (v) => ((v ?? null) === null ? '—' : formatFaultCurrent(v));   // null: a barra do ramal não tem as fases desse tipo de falta
  return {faultUnits: {I: 'kA', ground: 'kA', three: 'kA', single: 'kA', pair: 'kA', pairGround: 'kA', Scc: unit ?? 'pu'},
    faults: faults.map((f) => ({id: f.id, type: f.type, bus: name(f.bus), rows: [...perPhase(region, f).map(([phase, v]) => ({phase, I: I(v.I), angle: v.I > 1e-3 ? formatFlowAngle(v.angle) : '—'})), {phase: 'ground', I: I(f.ground.I), angle: f.ground.I > 1e-3 ? formatFlowAngle(f.ground.angle) : '—'}]})),
    levels: levels.map((l) => ({bus: name(l.bus), Scc: l.ideal ? '∞' : l.Scc === null ? '—' : digits(l.Scc / k, 4), three: I(l.three), single: I(l.single), pair: I(l.pair), pairGround: I(l.pairGround),
      xr: l.ideal || !l.Z1 ? '—' : l.Z1.re > 1e-9 * Math.abs(l.Z1.im) ? digits(l.Z1.im / l.Z1.re, 3) : '∞'}))};
}

/** Caixa das portas de um componente: sem a tela, é o que se sabe do tamanho do símbolo. */
function portsBox(registry, c) {
  const ps = portsOf(registry, c).map((p) => p.position);
  if (!ps.length) return null;
  const x = Math.min(...ps.map((p) => p.x)), y = Math.min(...ps.map((p) => p.y));
  return {x, y, w: Math.max(...ps.map((p) => p.x)) - x, h: Math.max(...ps.map((p) => p.y)) - y};
}
const CHAR = 5.9, LINE = 12, GAP = 5, JOG = 20;
const ARROWS = Object.freeze({'1,0': '→', '-1,0': '←', '0,1': '↓', '0,-1': '↑'});

/**
 * Anotações de um resultado sobre o desenho: `[{kind:'bus'|'branch', key, x, y, w, h, lines}]` (canto superior esquerdo da caixa). Barra: módulo e ângulo (em ABC e 012, um por fase ou sequência). Terminal de elemento: seta no sentido
 * da potência ativa (da reativa, se a ativa é nula), P total sem sinal e Q com sinal em relação à seta; no curto-circuito, a corrente de cada fase ou sequência. As caixas desviam dos símbolos, das outras caixas e, se couber, dos fios; não mudam o desenho.
 * `taken`: caixas ocupadas no desenho (símbolos e textos), medidas na tela; sem elas valem as caixas das portas.
 */
export function flowLabelPlan(region, result, {state, registry, report = null, names, taken = null}) {
  const show = region.showFlow;
  if (!result?.ok || !show?.enabled) return [];
  const comps = new Map(state.components.map((c) => [c.id, c])), solid = [...(taken ?? [])], wires = [], out = [], u = region.units ?? {};
  if (!taken) for (const c of state.components) if (c.type !== 'sep_region' && registry.hasType(c.type)) { const b = portsBox(registry, c); if (b) solid.push(b); }
  for (const w of state.wires) { const pts = wirePoints(state, registry, w) ?? []; for (let i = 1; i < pts.length; i++) { const [a, b] = [pts[i - 1], pts[i]]; wires.push({x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y)}); } }
  const inner = (b) => ({x: b.x + 1, y: b.y + 1, w: b.w - 2, h: b.h - 2});
  const put = (kind, key, lines, spots) => {
    const w = Math.ceil(Math.max(...lines.map((l) => l.length)) * CHAR), h = lines.length * LINE, boxes = spots(w, h).map(([x, y]) => ({x, y, w, h}));
    const free = (list) => boxes.find((b) => !list.some((o) => rectsIntersect(inner(b), o)));
    const at = free([...solid, ...out, ...wires]) ?? free([...solid, ...out]) ?? free(out) ?? boxes[0];
    out.push({kind, key, lines, ...at});
  };
  /** Sentido de saída de uma porta: o do fio ligado a ela, sem contar um desvio curto junto ao pino; sem fio, o da própria porta. */
  const outward = (p) => {
    for (const w of state.wires) for (const [e, near] of [[w.from, (pts) => pts], [w.to, (pts) => [...pts].reverse()]]) {
      if (e.componentId !== p.componentId || e.portId !== p.id) continue;
      const pts = near(wirePoints(state, registry, w) ?? [p.position, p.position]), far = (k) => Math.hypot(pts[k + 1].x - pts[k].x, pts[k + 1].y - pts[k].y);
      const at = Math.max(0, pts.slice(1).findIndex((_, k) => far(k) > JOG)), [a, b] = [pts[at], pts[at + 1]], dx = b.x - a.x, dy = b.y - a.y;
      if (dx || dy) return Math.abs(dx) >= Math.abs(dy) ? {x: Math.sign(dx), y: 0} : {x: 0, y: Math.sign(dy)};
    }
    return p.dir;
  };
  /** Pontos em volta de `p`, primeiro do lado de fora do símbolo (`d`), depois subindo e descendo. */
  const around = (p, d) => (w, h) => {
    const xs = d.x > 0 ? [p.x + GAP, p.x - w - GAP] : d.x < 0 ? [p.x - w - GAP, p.x + GAP] : [p.x + GAP, p.x - w - GAP], list = [];
    for (const k of [0, 1, 2, 3]) for (const x of xs) list.push([x, p.y - h - GAP - k * LINE], [x, p.y + GAP + k * LINE]);
    return list;
  };
  if (show.buses) for (const b of result.buses) {
    if (!b.live) continue;
    const Vb = baseOf(b, report), polar = (v, base) => `${formatFlowVoltage(v.V, u.voltage, base)} ∠ ${formatFlowAngle(v.angle)}`, bar = comps.get(names?.get(b.id)?.busbar);
    const text = perPhase(region, b)?.map(([k, v]) => `${k}: ${polar(v, Vb / Math.sqrt(3))}`) ?? [polar(b, Vb)];
    if (bar) {
      const r = portsBox(registry, bar), mid = r.x + r.w / 2;
      put('bus', b.id, text, (w, h) => [1, 2, 3, 4].flatMap((k) => [[mid - w / 2, r.y - h - k * LINE], [mid - w / 2, r.y + r.h + k * LINE], [r.x + r.w + GAP, r.y - h - k * LINE], [r.x - w - GAP, r.y - h - k * LINE]]));
      continue;
    }
    const p = terminalsOfBus(result, b.id).map(({element, side}) => portOf(comps.get(element.id), registry, side)).find(Boolean);
    if (p) put('bus', b.id, text, around(p.position, outward(p)));
  }
  if (show.branches) for (const e of result.elements) {
    if (!e.live || e.closed?.every((x) => !x)) continue;   // a chave aberta não tem potência para mostrar
    e.terminals.forEach((t, side) => {
      const p = portOf(comps.get(e.id), registry, side);
      if (!p) return;
      const d = outward(p), amps = isFaultStudy(region) && perPhase(region, t);
      if (amps) return put('branch', `${e.id}.${side + 1}`, amps.map(([k, v]) => `${k}: ${formatFaultCurrent(v.I)} kA`), around(p.position, d));
      const lead = Math.abs(t.P) > 1e-6 * Math.abs(t.Q) ? t.P : t.Q, sign = lead < 0 ? -1 : 1, s = formatFlowPower({P: sign * t.P, Q: sign * t.Q}, u.power, region.Sbase);
      // potência positiva entra no elemento: sentido oposto ao da saída do pino
      put('branch', `${e.id}.${side + 1}`, [`${ARROWS[[0 - sign * d.x, 0 - sign * d.y].map((v) => v + 0).join(',')] ?? '→'} ${s.P}`, s.Q], around(p.position, d));
    });
  }
  return out;
}

const VISUAL = new Set(['view', 'symbolStyle', 'connIcon', 'layout', 'show']);
/**
 * Tudo de que o resultado depende: a rede (componentes, parâmetros e ligações), os valores do modelo e os ajustes elétricos da região. Posição, unidades e visibilidade ficam de fora, e
 * desfazer uma mudança devolve a assinatura anterior.
 */
export function flowSignature(region, netlist, model = {}) {
  const comps = (netlist?.components ?? []).map((c) => [c.id, c.type, Object.entries(c.params ?? {}).filter(([k]) => !VISUAL.has(k)), c.ports]);
  return JSON.stringify([[region.mode, region.representation, region.analysis, region.fNom, region.Sbase, region.Vbase, region.base ?? null, region.members, ...(region.solver ? [region.solver] : [])], comps,
    model.constants ?? {}, model.parameters ?? {}, model.scripts?.init ?? '', model.scripts?.functions ?? '', model.submodels ?? {}]);
}
