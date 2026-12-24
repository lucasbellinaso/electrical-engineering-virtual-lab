/**
 * Fluxo de potência (docs/SEP-FLOW-CANVAS.md) e curto-circuito (docs/SEP-SHORT-CIRCUIT.md) de uma Região SEP desenhada: rede (sep-flow-network.js) -> solucionador (sep-region.js) -> resultados em unidades
 * físicas, por barra e por terminal de cada elemento. Uma solução que não converge não devolve valores.
 * @module fastsim/sep-flow
 */
import * as c from '../core/complex.js';
import { runSepRegion } from './sep-region.js';
import { findLoop, regionFlowNetwork } from './sep-flow-network.js';
import { solvePhaseFlow, toSequence } from './sep-flow-abc.js';
import { machineCurrent } from './sep-machine.js';
import { solveShortCircuit } from './sep-short-circuit.js';
import { regulateVoltage } from './sep-voltage-control.js';
import { settleTaps } from './voltage-regulator.js';

const DEG = 180 / Math.PI, wrap = (deg) => { const d = ((deg + 180) % 360 + 360) % 360 - 180; return d === -180 ? 180 : d; };
/** Queda de tensão que ainda não é diagnóstico: fora de [0,8; 1,2] pu da nominal a barra é apontada (heurística, não um limite de norma). */
export const VOLTAGE_RANGE = Object.freeze([0.8, 1.2]);

/**
 * @param {object[]} comps componentes achatados com parâmetros avaliados
 * @param {object} region região normalizada
 * @param {{maxIter?:number, tolerance?:number}} [options]
 * @returns {{ok:boolean, region:string, diagnostics:object[], islands:object[], buses:object[], elements:object[], limits:object[], totals:object|null, iterations:number, residual:number|null}}
 *   `buses`: `{id, pins, live, V (linha, V RMS), angle (graus, relativo à referência da ilha), Vnom}`; `elements`: `{id, type, kind, role, terminals:[{bus, P, Q, I}], loss}` (na chave, `closed`: o estado de cada polo; na máquina, `machine`: `{slip}` ou `{angle}` em graus, com `field` (A) na que controla a tensão, no curto-circuito só na pré-falta) com
 *   Em ABC e 012 cada barra traz também `phases` (tensão de fase à referência) e `sequence` (0, 1, 2), `[{V, angle}]`, e `unbalance` = |V2|/|V1|; `V` e `angle` são os de sequência positiva.
 *   Num ramal (docs/SEP-LATERALS.md) as fases ausentes são null em `phases`; sem as três fases na barra não há `sequence` nem `unbalance` (null), e `V` e `angle` saem da média das fases presentes, cada uma levada à fase a.
 *   Cada terminal traz `phases` e `sequence`, `[{P, Q, I}]`, e `I` nulo; um elemento monofásico só tem os totais e a sua corrente.
 *   No curto-circuito, `buses` e `elements` valem com as faltas aplicadas; há ainda `buses[].prefault`, `faults` e `levels` (sep-short-circuit.js).
 *   P e Q (W, var) positivos ENTRANDO no elemento e I a corrente de linha RMS (A). Nas fontes, a potência entregue é a oposta.
 */
export function solveRegionFlow(comps, region, options = {}) {
  if (region.analysis === 'short-circuit' && !['abc', '012'].includes(region.representation)) {
    return { ok: false, region: region.id, diagnostics: [{ code: 'region-fault-needs-abc-012', severity: 'error', region: region.id, id: region.id }], islands: [], buses: [], elements: [], limits: [], totals: null, iterations: 0, residual: null };
  }
  const net = regionFlowNetwork(comps, region), tapped = net.input ? net.elements.filter((e) => e.live && e.regulator?.p.auto) : [];
  if (!tapped.length) return solveExcited(net, region, options);
  // reguladores de tensão automáticos: as posições saem de fluxos sucessivos da mesma rede; o curto-circuito parte delas, porque o relé não age durante a falta
  const fault = region.analysis === 'short-circuit', { result, diagnostics, operations } = settleTaps(tapped, () => solveExcited(net, fault ? { ...region, analysis: 'power-flow', solver: undefined } : region, options));
  const extra = diagnostics.map((d) => ({ region: region.id, ...d })), stop = extra.some((d) => d.severity === 'error'), r = fault && result.ok && !stop ? solveExcited(net, region, options) : result;
  if (stop) return { ...r, ok: false, diagnostics: [...r.diagnostics, ...extra], buses: [], elements: [], limits: [], totals: null, neutrals: undefined };
  return { ...r, diagnostics: [...r.diagnostics, ...extra], tapOperations: operations };
}
/** Resolve a rede com as posições dos reguladores como estão. */
function solveExcited(net, region, options) {
  const regulated = net.input ? net.elements.filter((e) => e.live && e.machine?.regulator) : [];
  if (!regulated.length) return solveNetwork(net, region, options);
  // máquina síncrona com regulador: a corrente de campo que mantém a tensão sai de fluxos sucessivos da mesma rede; o curto-circuito parte dessa excitação
  const flowRegion = region.analysis === 'short-circuit' ? { ...region, analysis: 'power-flow', solver: undefined } : region;
  const { diagnostics, failed, passes } = regulateVoltage(regulated, () => solveNetwork(net, flowRegion, options));
  if (failed && !failed.ok) return failed;
  const r = failed ?? solveNetwork(net, region, options), extra = diagnostics.map((d) => ({ region: region.id, ...d }));
  if (extra.some((d) => d.severity === 'error')) return { ...r, ok: false, diagnostics: [...r.diagnostics, ...extra], buses: [], elements: [], limits: [], totals: null, faults: undefined, levels: undefined };
  return { ...r, diagnostics: [...r.diagnostics, ...extra], fieldPasses: passes };
}
/** Resolve a rede já montada, com a excitação das máquinas como está. */
function solveNetwork(net, region, options) {
  const diagnostics = [...net.diagnostics];
  const empty = (extra = {}) => ({ ok: false, region: region.id, diagnostics, islands: net.islands, buses: [], elements: [], limits: [], totals: null, iterations: 0, residual: null, ...extra });
  const say = (code, severity, details) => diagnostics.push({ code, severity, region: region.id, ...details });
  if (!net.input) return empty();
  const sweep = region.analysis === 'power-flow' && region.solver?.method === 'sweep';
  if (sweep) {
    const loop = findLoop(net.elements), held = net.elements.filter((e) => e.live && e.role === 'pv');
    if (loop) say('flow-sweep-loop', 'error', { components: loop });
    for (const e of held) say('flow-sweep-pv', 'error', { component: e.id });
    if (loop || held.length) return empty();
    options = { tolerance: region.solver.tolerance, maxIter: region.solver.maxIter, ...options, method: 'sweep' };
  }
  if (region.representation !== 'positive') return byPhase(net, region, options, { diagnostics, say, empty });
  let result;
  try { ({ result } = runSepRegion(net.input, { ...options, multipleReferences: true })); }
  catch (e) { say('flow-failed', 'error', { reason: e.message }); return empty(); }
  const iterations = result.passes.reduce((n, p) => n + p.iterations, 0);
  if (!result.converged) { say(options.method === 'sweep' ? 'flow-sweep-not-converged' : 'flow-not-converged', 'error', { iterations, reason: result.reason }); return empty({ iterations, residual: result.residual }); }

  const S = region.Sbase, info = new Map(net.input.buses.map((b) => [b.id, b])), at = new Map(result.buses.map((b) => [b.id, b])), byBranch = new Map(result.branches.map((b) => [b.id, b]));
  const load = new Map(result.loads.map((l) => [l.id, l])), atBus = new Map();
  for (const l of result.loads) atBus.set(l.bus, c.add(atBus.get(l.bus) ?? c.make(), l.power));
  const volts = (id) => c.abs(at.get(id).voltage) * info.get(id).Vbase;
  const buses = net.buses.map((b) => {
    if (!b.live) return { id: b.id, pins: b.pins, live: false, V: null, angle: null, Vnom: null };
    const ref = net.islands[b.island].phase;
    return { id: b.id, pins: b.pins, live: true, V: volts(b.id), angle: wrap((c.arg(at.get(b.id).voltage) - ref) * DEG), Vnom: b.Vnom };
  });
  const elements = net.elements.map((e) => {
    const out = { id: e.id, type: e.type, kind: e.kind, ...(e.role ? { role: e.role } : {}), ...(e.closed ? { closed: e.closed } : {}), live: e.live, terminals: [], loss: null };
    if (!e.live) return { ...out, terminals: e.terminals.map(({ bus }) => ({ bus, P: null, Q: null, I: null })) };
    if (e.open) return { ...out, terminals: e.terminals.map(({ bus }) => ({ bus, P: 0, Q: 0, I: 0 })), loss: { P: 0, Q: 0 } };
    out.terminals = e.terminals.map((t) => {
      let s;
      if (t.branch) s = byBranch.get(t.branch)[`${t.end}Power`];
      else if (t.load) s = load.get(t.load).power;
      else if (t.shunt) { const V = volts(t.bus); s = c.scale(c.conj(e.y), V * V / S); }
      else s = c.scale(c.add(at.get(t.bus).power, atBus.get(t.bus) ?? c.make()), -1);   // fonte que fixa a tensão da barra: o que a rede e as cargas da barra pedem
      const P = s.re * S, Q = s.im * S;
      return { bus: t.bus, P, Q, I: Math.hypot(P, Q) / (Math.sqrt(3) * volts(t.bus)) };
    });
    if (e.regulator) { const [, t] = out.terminals, v = c.make(volts(t.bus) / Math.sqrt(3)), i = c.scale(c.conj(c.make(t.P, t.Q)), 1 / (3 * v.re)), u = regulated(e.regulator.p, v, i); out.regulator = { taps: tapsOf(e.regulator), u: e.regulator.p.phases.reduce((a, k) => { a[k] = u; return a; }, [null, null, null]) }; }
    if (e.terminals.length > 1) out.loss = { P: out.terminals.reduce((n, t) => n + t.P, 0), Q: out.terminals.reduce((n, t) => n + t.Q, 0) };
    if (e.limits) {
      // na simulação temporal a carga satura a corrente, a potência ou cede abaixo de Vmin; o fluxo resolve a carga sem esses limites
      const [t] = out.terminals, hit = [t.I * Math.SQRT2 > e.limits.Imax * (1 + 1e-9) ? 'Imax' : '', volts(t.bus) * Math.sqrt(2 / 3) < e.limits.Vmin * (1 - 1e-9) ? 'Vmin' : '',
        e.limits.Slim > 0 && Math.hypot(t.P, t.Q) > e.limits.Slim * (1 + 1e-9) ? 'Slim' : ''].filter(Boolean);
      if (hit.length) say('flow-load-limit', 'warning', { component: e.id, param: hit.join(', ') });
    }
    return out;
  });
  for (const e of net.elements) if (e.live && e.kind === 'machine') { const at = machineCurrent(e.machine, c.make(volts(e.terminals[0].bus) / Math.sqrt(3))); if (at.stalled) say('flow-machine-overload', 'error', { component: e.id }); else elements.find((x) => x.id === e.id).machine = machineState(e.machine, at); }
  if (diagnostics.some((d) => d.severity === 'error')) return empty({ iterations });
  for (const b of buses) if (b.live) checkVoltage(b.id, b.V / b.Vnom, say);
  const limits = result.limits.map((l) => ({ bus: l.id, bound: l.bound, Q: l.q * S, element: net.elements.find((e) => e.kind === 'source' && e.terminals[0].source && e.terminals[0].bus === l.id)?.id ?? null }));
  for (const l of limits) say('flow-q-limit', 'warning', { component: l.element, param: l.bound === 'max' ? 'Qmax' : 'Qmin' });
  const sum = (kinds, sign = 1) => { let P = 0, Q = 0; for (const e of elements) if (e.live && kinds.includes(e.kind)) for (const t of e.terminals) { P += sign * t.P; Q += sign * t.Q; } return { P, Q }; };
  const totals = { source: sum(['source'], -1), load: sum(['load', 'shunt']), loss: sum(['line', 'transformer', 'series', 'switch']), ...(elements.some((e) => e.live && e.kind === 'machine') ? { machine: sum(['machine']) } : {}) };
  return { ok: true, region: region.id, method: sweep ? 'sweep' : 'newton', diagnostics, islands: net.islands, buses, elements, limits, totals, iterations, residual: result.residual };
}
/** Escorregamento, ou ângulo (graus) da tensão nos terminais em relação à fem: positivo consumindo potência. */
const machineState = (machine, { x }) => (machine.state === 'slip' ? { slip: x } : { angle: x * DEG, ...(machine.regulator ? { field: machine.field } : {}) });
/** Tensão que o relé de um regulador vê (pu da pedida): a de saída menos a queda até o ponto regulado. `i`: corrente que ENTRA pela saída. */
const regulated = (p, v, i) => c.abs(c.add(v, c.mul(c.make(p.Rc, p.Xc), i))) / p.Vref;
/** Posições em uso, por fase; null na fase ausente. */
const tapsOf = ({ p, taps }) => taps.map((tap, k) => (p.phases.includes(k) ? tap : null));
/** Tensão equivalente de uma barra sem as três fases: a média das presentes, cada uma girada para a fase a (numa barra completa seria a de sequência positiva). */
function meanPhase(v) {
  const there = v.flatMap((x, k) => (x === undefined ? [] : [c.mul(x, c.fromPolar(1, 2 * Math.PI * k / 3))]));
  return c.scale(there.reduce(c.add), 1 / there.length);
}
function checkVoltage(bus, pu, say) {
  if (pu < VOLTAGE_RANGE[0] || pu > VOLTAGE_RANGE[1]) say('flow-voltage-range', 'warning', { bus, value: `${Number(pu.toPrecision(3))} pu` });
}

/** Mesmo resultado com uma tensão, uma corrente e uma potência por fase e por sequência; no curto-circuito, os valores com as faltas aplicadas e os dados próprios dele. */
function byPhase(net, region, options, { diagnostics, say, empty }) {
  let r, fault = null;
  try { r = solvePhaseFlow(net, region, options); if (region.analysis === 'short-circuit' && r.converged) fault = solveShortCircuit(net, region, r, options); }
  catch (e) { if (e.diag) say('flow-parameter', 'error', e.diag); else say('flow-failed', 'error', { reason: e.message }); return empty(); }
  const { iterations, residual } = r;
  if (!r.converged) { if (r.singular) say(options.method === 'sweep' ? 'flow-sweep-singular' : 'flow-singular', 'error', {}); else say(options.method === 'sweep' ? 'flow-sweep-not-converged' : 'flow-not-converged', 'error', { iterations, reason: r.reason }); return empty({ iterations, residual }); }
  for (const [component, m] of r.machines ?? []) if (m.stalled) say('flow-machine-overload', 'error', { component });
  if (diagnostics.some((d) => d.severity === 'error')) return empty({ iterations });
  if (fault?.singular) { say('flow-singular', 'error', {}); return empty({ iterations, residual }); }
  const base = { ok: true, region: region.id, method: options.method === 'sweep' ? 'sweep' : 'newton', representation: region.representation, diagnostics, islands: net.islands, limits: [], iterations, residual }, before = phaseReport(net, region, r, say);
  for (const [id, m] of r.machines ?? []) before.elements.find((e) => e.id === id).machine = machineState(net.elements.find((e) => e.id === id).machine, m);
  if (!fault) return { ...base, ...before };
  if (!fault.solution) say('flow-no-fault', 'warning', {});
  const after = fault.solution ? phaseReport(net, region, fault.solution) : before, was = new Map(before.buses.map((b) => [b.id, b]));
  return { ...base, analysis: 'short-circuit', ...after, buses: after.buses.map((b) => (b.live ? { ...b, prefault: { phases: was.get(b.id).phases, sequence: was.get(b.id).sequence } } : b)),
    faults: fault.faults.map((f) => { const angle = net.islands[net.buses.find((b) => b.id === f.bus).island].phase, polar = (i) => ({ I: c.abs(i), angle: c.abs(i) > 1e-9 * Math.max(...f.currents.map(c.abs)) ? wrap((c.arg(i) - angle) * DEG) : 0 });
      return { id: f.id, bus: f.bus, type: f.type, phases: f.currents.map((i, k) => (net.sides(f.id, 0).includes(k) ? polar(i) : null)), sequence: net.sides(f.id, 0).length < 3 ? null : toSequence(f.currents).map(polar), ground: polar(f.currents.reduce(c.add)) }; }),
    levels: fault.levels };
}
/** Barras, elementos e totais de uma solução por fase (`solvePhaseFlow`). `say`: recebe os avisos de tensão e de limite de carga; sem ele, não há avisos. */
function phaseReport(net, region, r, say = null) {
  const volts = new Map(net.buses.filter((b) => b.live).map((b) => [b.id, r.bus(b.nets)]));
  const list = (v, i, k = 1) => v.map((x, j) => { if (x === undefined) return null; const s = c.scale(c.mul(x, c.conj(i[j])), k); return { P: s.re, Q: s.im, I: c.abs(i[j]) }; });
  const buses = net.buses.map((b) => {
    if (!b.live) return { id: b.id, pins: b.pins, live: false, V: null, angle: null, Vnom: null };
    const v = volts.get(b.id), whole = !v.includes(undefined), s = whole ? toSequence(v) : null, V1 = s ? s[1] : meanPhase(v), ref = net.islands[b.island].phase, polar = (x) => ({ V: c.abs(x), angle: c.abs(x) > 1e-6 * b.Vnom ? wrap((c.arg(x) - ref) * DEG) : 0 });
    const worst = v.filter((x) => x !== undefined).map((x) => c.abs(x) * Math.sqrt(3) / b.Vnom).reduce((p, q) => (Math.abs(q - 1) > Math.abs(p - 1) ? q : p));
    if (say) checkVoltage(b.id, worst, say);
    return { id: b.id, pins: b.pins, live: true, V: c.abs(V1) * Math.sqrt(3), angle: polar(V1).angle, Vnom: b.Vnom, phases: v.map((x) => (x === undefined ? null : polar(x))), sequence: s && s.map(polar), unbalance: s && c.abs(s[1]) > 0 ? c.abs(s[2]) / c.abs(s[1]) : null };
  });
  const elements = net.elements.filter((e) => e.kind !== 'fault' || !say).map((e) => {
    const out = { id: e.id, type: e.type, kind: e.kind, ...(e.role ? { role: e.role } : {}), ...(e.closed ? { closed: e.closed } : {}), live: e.live, terminals: [], loss: null };
    if (!e.live) return { ...out, terminals: e.terminals.map(({ bus }) => ({ bus, P: null, Q: null, I: null })) };
    if (e.open) { const none = () => [0, 1, 2].map((k) => (!e.phases || e.phases.includes(k) ? { P: 0, Q: 0, I: 0 } : null)); return { ...out, terminals: e.terminals.map(({ bus }) => ({ bus, P: 0, Q: 0, ...(e.terminals.length > 1 ? { I: null, phases: none(), sequence: e.phases ? null : none() } : { I: 0 }) })), power: { P: 0, Q: 0 }, loss: { P: 0, Q: 0 } }; }
    const s = r.element(e.id);
    out.power = { P: s.power.re, Q: s.power.im };
    if (s.single) return { ...out, ...(e.earthing ? { earthing: true } : {}), terminals: [{ bus: e.terminals[0].bus, ...out.power, I: c.abs(s.single) }] };
    out.terminals = s.currents.map((i, k) => {
      const { bus } = e.terminals[k], v = volts.get(bus) ?? i.map(() => c.make()), mine = net.sides(e.id, k), phases = list(v.map((x, q) => (mine.includes(q) ? x : undefined)), i), sequence = mine.length < 3 || v.includes(undefined) ? null : list(toSequence(v), toSequence(i), 3), some = phases.filter(Boolean);
      return { bus, P: some.reduce((n, x) => n + x.P, 0), Q: some.reduce((n, x) => n + x.Q, 0), I: null, phases, sequence, ...(s.neutral ? { neutral: list([s.neutral[k].v], [s.neutral[k].i])[0] } : {}) };
    });
    if (e.regulator) { const { p } = e.regulator, x = net.members.find((q) => q.id === e.id), at = net.node(x, 'n'), [n] = r.bus([at === undefined ? `${e.id}.n` : at]), v = volts.get(e.terminals[1].bus); out.regulator = { taps: tapsOf(e.regulator), u: [0, 1, 2].map((k) => (p.phases.includes(k) ? regulated(p, c.sub(v[k], n), s.currents[1][k]) : null)) }; }
    if (out.terminals.length > 1) out.loss = { ...out.power };
    if (e.limits && say) {
      const hit = new Set(), { Imax, Vmin, Slim } = e.limits, over = 1 + 1e-9;
      r.loads.get(e.id).parts.forEach((p, k) => {
        const { v, i } = r.parts.get(e.id)[k], V = c.abs(v), I = c.abs(i);
        if (I * Math.SQRT2 * p.ratio > Imax * over) hit.add('Imax');
        if (V * Math.SQRT2 * over < Vmin * p.ratio) hit.add('Vmin');
        if (Slim > 0 && p.m * V * I * p.limit > Slim * over) hit.add('Slim');
      });
      if (hit.size) say('flow-load-limit', 'warning', { component: e.id, param: [...hit].join(', ') });
    }
    return out;
  });
  // neutros fora da terra: a tensão deles à referência e a corrente que o aterramento leva dali (a soma, com sinal, dos elementos de aterramento ligados ao nó)
  const members = new Map(net.members.map((x) => [x.id, x])), earthing = net.elements.filter((e) => e.live && !e.open && e.single && e.earthing);
  const neutrals = net.neutrals.filter((q) => q.live).map((q) => {
    const [v] = r.bus([q.net]), ref = net.islands[net.buses.find((b) => b.id === q.bus).island].phase, V = c.abs(v), Vnom = net.buses.find((b) => b.id === q.bus).Vnom;
    const i = earthing.reduce((s, e) => ['p', 'n'].reduce((t, pin, k) => (net.node(members.get(e.id), pin) === q.net ? c.add(t, c.scale(r.element(e.id).single, k ? -1 : 1)) : t), s), c.make());
    return { id: q.pins[0], pins: q.pins, bus: q.bus, V, angle: V > 1e-9 * Vnom ? wrap((c.arg(v) - ref) * DEG) : 0, I: c.abs(i) };
  });
  const sum = (kinds, sign = 1, earth = false) => elements.filter((e) => e.live && kinds.includes(e.kind) && Boolean(e.earthing) === earth).reduce((t, e) => ({ P: t.P + sign * e.power.P, Q: t.Q + sign * e.power.Q }), { P: 0, Q: 0 });
  return { buses, elements, ...(neutrals.length ? { neutrals } : {}), totals: { source: sum(['source'], -1), load: sum(['load', 'shunt']), loss: sum(['line', 'transformer', 'series', 'switch']), ...(elements.some((e) => e.earthing) ? { ground: sum(['shunt', 'switch'], 1, true) } : {}), ...(elements.some((e) => e.live && e.kind === 'machine') ? { machine: sum(['machine']) } : {}), ...(elements.some((e) => e.kind === 'fault') ? { fault: sum(['fault']) } : {}) } };
}
