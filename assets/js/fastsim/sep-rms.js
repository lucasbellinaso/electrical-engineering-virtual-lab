/**
 * Dinâmica RMS (estabilidade eletromecânica) de uma Região SEP desenhada (docs/SEP-RMS-CANVAS.md): rede (sep-flow-network.js) -> fluxo de partida
 * (sep-flow.js) -> máquinas, faltas e controle -> simulateRms (power-systems/rms-simulation.js) -> sinais no tempo em unidades físicas.
 * @module fastsim/sep-rms
 */
import * as c from '../core/complex.js';
import { runSepRegion } from './sep-region.js';
import { regionFlowNetwork, MIN_Z } from './sep-flow-network.js';
import { solveRegionFlow } from './sep-flow.js';
import { compileRmsControl } from './sep-rms-control.js';
import { timedSwitch } from '../editor/controlled-source-symbols.js?v=1.1.183';

const TAU = 2 * Math.PI, num = (x, k, d = 0) => (x.params[k] === undefined || x.params[k] === '' ? d : Number(x.params[k]));
/** Métodos de integração aceitos e seus valores padrão: o Tustin implícito (passo fixo) é o padrão do editor. */
export const RMS_METHODS = Object.freeze(['trapezoidal', 'ode45']);
export const RMS_DEFAULTS = Object.freeze({ method: 'trapezoidal', step: 0.005, tStop: 5, maxStep: 0.01, relTol: 1e-6, absTol: 1e-9, zipVmin: 0.7 });

/**
 * @param {object[]} comps componentes achatados com parâmetros avaliados
 * @param {object} region região normalizada (sequência positiva)
 * @param {{method?:'trapezoidal'|'ode45', step?:number, tStop?:number, maxStep?:number, relTol?:number, absTol?:number, events?:object[]}} [options]
 * @returns {{ok:boolean, region:string, diagnostics:object[], method:string, time:number[], signals:Object<string,number[]>, sides:string[], machines:object[], stats:object|null}}
 *   `signals`, alinhado a `time` (os instantes de evento aparecem duas vezes: `sides` diz 'before', 'after' ou 'normal'):
 *   `<máquina>.delta` (rad), `.speed` (pu), `.f` (Hz), `.Pe` e `.Pm` (W), `.Vt` (V de linha), `.Efd` (pu de E′); `<barra>.V` (V de linha) e `.angle` (graus, sobre a referência da ilha).
 *   Só a síncrona de campo externo (`wfsm`) é máquina da RMS; faltas trifásicas por tempo (`t_on`, `t_off`) são os eventos. Ver docs/SEP-RMS-CANVAS.md.
 */
export function solveRegionRms(comps, region, options = {}) {
  const opt = { ...RMS_DEFAULTS, ...(region.rms ?? {}), ...options }, diagnostics = [];
  const say = (code, severity, details = {}) => diagnostics.push({ code, severity, region: region.id, ...details });
  let groups = null;   // grupos de controle vistos por esta região (ver claimOrphanControls)
  const fail = (extra = {}) => ({ groups, ok: false, region: region.id, diagnostics, method: opt.method, time: [], signals: {}, sides: [], machines: [], stats: null, ...extra });
  if (!RMS_METHODS.includes(opt.method)) { say('rms-method', 'error', { param: opt.method }); return fail(); }
  if (region.representation !== 'positive') { say('rms-needs-positive', 'error'); return fail(); }
  const W = TAU * region.fNom, S = region.Sbase;
  // a rede com faltas (elementos `fault`) só existe na análise de curto-circuito; a das cargas e máquinas é a mesma
  const net = regionFlowNetwork(comps, { ...region, analysis: 'short-circuit' });
  diagnostics.push(...net.diagnostics.filter((d) => d.code !== 'flow-fault-ignored'));
  if (!net.input || diagnostics.some((d) => d.severity === 'error')) return fail();
  for (const e of net.elements) if (e.live && e.kind === 'machine' && e.type !== 'wfsm') say('rms-machine-type', 'error', { component: e.id, type: e.type });
  if (diagnostics.some((d) => d.severity === 'error')) return fail();
  const flow = solveRegionFlow(comps, { ...region, analysis: 'power-flow' });
  if (!flow.ok) { diagnostics.push(...flow.diagnostics.filter((d) => d.severity === 'error')); say('rms-flow-failed', 'error'); return fail(); }
  const at = new Map(flow.buses.map((b) => [b.id, b])), flowEl = new Map(flow.elements.map((e) => [e.id, e]));

  const input = cloneInput(net.input), byId = new Map(input.buses.map((b) => [b.id, b]));
  const zipBuses = new Set(), machines = [], held = new Set(), info = new Map(), Zb = (id) => byId.get(id).Vbase ** 2 / S;
  for (const e of net.elements) {
    if (!e.live) continue;
    if (e.kind === 'machine') {
      const x = net.members.find((m) => m.id === e.id), bus = e.terminals[0].bus;
      const Ld = num(x, 'Ld') || num(x, 'Ls'), Lf = num(x, 'Lf'), Rf = num(x, 'Rf'), Maf = num(x, 'Maf'), p = num(x, 'p', 1), J = num(x, 'J'), B = num(x, 'B'), Lt = Ld - 1.5 * Maf ** 2 / Lf;
      for (const [k, ok] of [['Ld', Lt > 0], ['Lf', Lf > 0], ['Rf', Rf > 0], ['p', p > 0], ['J', J > 0], ['B', B >= 0]]) if (!ok) say('rms-parameter', 'error', { component: e.id, param: k, value: x.params[k] });
      const wm = W / p, f = flowEl.get(e.id).terminals[0], V = at.get(bus).V;
      held.add(bus);
      // a máquina injeta na barra o que o fluxo calculou: PV com a potência ativa entregue e a tensão obtida
      Object.assign(byId.get(bus), { type: 'pv', p: { value: -f.P, unit: 'W' }, vm: { value: V, unit: 'Vline' } });
      if ((byId.get(bus).loads ?? []).some((l) => l.id !== e.id)) say('rms-load-on-machine-bus', 'error', { component: e.id, bus });
      delete byId.get(bus).loads; delete byId.get(bus).q;
      info.set(e.id, { shaft: net.node(x, 'shaft'), f: net.node(x, 'f'), fn: net.node(x, 'fn'), W, wm, Maf, Rf, Vphase: byId.get(bus).Vbase / Math.sqrt(3), S, bus });
      machines.push({ id: e.id, bus, x: W * Lt / Zb(bus), H: 0.5 * J * wm * wm / S, rating: 1, D: B * wm * wm / S, Tdo: Lf / Rf });
    }
  }
  for (const b of input.buses) {
    if (held.has(b.id) || b.type === 'slack') { if (b.type === 'slack') delete b.loads; continue; }
    const loads = b.loads ?? [];
    if (loads.some((l) => l.law)) { say('rms-load-model', 'error', { bus: b.id }); continue; }
    // as cargas da barra viram uma só injeção PQ; a parte ZIP (Z, I e potência constante em P e em Q) vira o ZIP da barra, ponderado pela potência de cada carga
    b.p = { value: -loads.reduce((s, l) => s + l.p.value, 0), unit: 'W' }; b.q = { value: -loads.reduce((s, l) => s + l.q.value, 0), unit: 'var' };
    if (loads.some((l) => l.zip)) {
      const v0 = loads.filter((l) => l.zip).map((l) => l.V0.value), P = loads.reduce((s, l) => s + l.p.value, 0), Q = loads.reduce((s, l) => s + l.q.value, 0);
      if (v0.some((v) => Math.abs(v - v0[0]) > 1e-9 * v0[0])) { say('rms-load-zip-v0', 'error', { bus: b.id }); continue; }
      const mix = (k, T) => [0, 1, 2].map((j) => (T === 0 ? (j === 2 ? 1 : 0) : loads.reduce((s, l) => s + l[k].value * (l.zip ? l.zip[k][j] : j === 2 ? 1 : 0), 0) / T));
      // cargas que se cancelam na tensão nominal (indutiva e capacitiva) com partes que dependem da tensão: sem coeficientes absolutos o ZIP da barra perderia essa potência
      const cancels = (k, T) => Math.abs(T) <= 1e-9 * loads.reduce((s, l) => s + Math.abs(l[k].value), 0) && loads.some((l) => l.zip && l.zip[k][2] < 1 - 1e-12 && l[k].value !== 0);
      if (cancels('p', P) || cancels('q', Q)) { say('rms-load-zip-mix', 'error', { bus: b.id }); continue; }
      const zp = mix('p', P), zq = mix('q', Q);
      if ([...zp, ...zq].some((f) => f < -1e-12 || f > 1 + 1e-12)) { say('rms-load-zip-mix', 'error', { bus: b.id }); continue; }
      b.zip = { p: zp.map((f) => Math.max(0, f)), q: zq.map((f) => Math.max(0, f)) }; b.V0 = { value: v0[0], unit: 'Vline' };
      zipBuses.add(b.id);
    }
    delete b.loads;
  }
  if (!machines.length) say('rms-no-machine', 'error');

  // faltas trifásicas por tempo: admitância Y = 1/(Rf + jωLf) na barra durante [t_on, t_off)
  const events = [], faultBus = new Set();
  for (const e of net.elements) {
    if (e.kind !== 'fault' || !e.live) continue;
    const x = net.members.find((m) => m.id === e.id), bus = e.terminals[0].bus;
    if (String(x.params.control ?? 'time') !== 'time') { say('rms-fault-control', 'error', { component: e.id }); continue; }
    if (!['abc', 'abcg'].includes(e.fault.type)) { say('rms-fault-type', 'error', { component: e.id, param: e.fault.type }); continue; }
    if (faultBus.has(bus)) { say('rms-fault-overlap', 'error', { component: e.id, bus }); continue; }
    faultBus.add(bus);
    const y = c.scale(c.div(c.make(1), e.fault.path), Zb(bus)), on = num(x, 't_on', 0.1), off = num(x, 't_off', -1);
    if (on <= opt.tStop) events.push({ time: on, type: 'shunt', id: bus, value: { re: y.re, im: y.im } });
    if (off > on && off <= opt.tStop) events.push({ time: off, type: 'shunt', id: bus, value: { re: 0, im: 0 } });
  }
  // chaves com comando próprio (estilo "timed"): contatos em `contact0`, mudam em `tFlip` e voltam em `tBack`; cada mudança é um evento de ramo (abre ou fecha a impedância Ron)
  for (const e of net.elements) {
    if (e.kind !== 'switch' || !e.live || e.single || e.terminals.length !== 2) continue;
    const x = net.members.find((m) => m.id === e.id);
    if (!x || !timedSwitch(x.params)) continue;   // chave de comando constante: o estado do fluxo vale a simulação toda
    let r;
    const [from, to] = [e.terminals[0].bus, e.terminals[1].bus], closed0 = String(x.params.contact0 ?? 'closed') === 'closed';
    if (from === to) continue;
    if (e.open && !input.branches.some((b) => b.id === e.id)) input.branches.push({ id: e.id, kind: 'line', from, to, z: { value: (r = num(x, 'Ron', 1e-3)) > MIN_Z * Zb(to) ? c.make(r, 0) : c.make(0, MIN_Z * Zb(to)), unit: 'ohm' }, enabled: false });   // aberta no início: o ramo existe, desligado
    const at = (k) => { const v = x.params[k]; return v === undefined || v === '' ? -1 : Number(v); };
    const flip = at('tFlip'), back = at('tBack');
    if (!Number.isFinite(flip) || !Number.isFinite(back)) { say('rms-switch-time', 'error', { component: e.id }); continue; }
    if (flip >= 0 && flip <= opt.tStop) events.push({ time: flip, type: 'branch', id: e.id, enabled: !closed0 });
    if (flip >= 0 && back > flip && back <= opt.tStop) events.push({ time: back, type: 'branch', id: e.id, enabled: closed0 });
  }
  // controladores desenhados fora da região (sep-rms-control.js): blocos de sinal, sensores e atuadores ligados às máquinas
  const control = compileRmsControl(comps, net, info, { others: new Set(opt.otherMembers ?? []), multi: !!opt.multi, dt: opt.step });
  diagnostics.push(...control.diagnostics.map((d) => ({ region: region.id, ...d })));
  const reported = control.diagnostics.length; groups = control.groups;
  if (diagnostics.some((d) => d.severity === 'error')) return fail();

  let out;
  try {
    ({ result: out } = runSepRegion({ ...input, mode: 'rms' }, { machines, controllers: control.controllers, events: [...events, ...(opt.events ?? [])], tStop: opt.tStop, method: opt.method, step: opt.step, zipVmin: opt.zipVmin, maxStep: opt.maxStep, relTol: opt.relTol, absTol: opt.absTol }));
  } catch (e) {
    const later = control.diagnostics.slice(reported);   // a inicialização do controlador diz por quê (sep-rms-control.js)
    if (later.length) diagnostics.push(...later.map((d) => ({ region: region.id, ...d })));
    else say('rms-failed', 'error', { reason: e.message });
    return fail();
  }

  const time = [], sides = [], signals = {}, push = (k, v) => (signals[k] ??= []).push(v), ref = new Map(net.buses.filter((b) => b.live).map((b) => [b.id, net.islands[b.island]?.phase ?? 0]));
  for (const s of out.samples) {
    time.push(s.time); sides.push(s.side);
    for (const m of s.machines) {
      push(`${m.id}.delta`, m.delta); push(`${m.id}.speed`, m.speed); push(`${m.id}.f`, m.frequency); push(`${m.id}.Pe`, m.pe * S); push(`${m.id}.Pm`, (m.pmMech ?? m.pm) * S);
      push(`${m.id}.Vt`, m.vt * byId.get(machines.find((q) => q.id === m.id).bus).Vbase); push(`${m.id}.Efd`, m.efd ?? m.emf);
    }
    for (const l of s.loads ?? []) { push(`${l.bus}.Pload`, l.p * S); push(`${l.bus}.Qload`, l.q * S); }   // potência absorvida pela carga ZIP (W, var)
    for (const b of s.buses) {
      const Vb = byId.get(b.id)?.Vbase ?? 1;
      push(`${b.id}.V`, c.abs(b.voltage) * Vb); push(`${b.id}.angle`, ((c.arg(b.voltage) - (ref.get(b.id) ?? 0)) * 180 / Math.PI + 540) % 360 - 180);
    }
  }
  return { groups, ok: true, region: region.id, diagnostics, method: opt.method, time, signals, sides, machines, stats: out.stats };
}
/**
 * Com várias regiões no modelo, cada uma descarta os grupos de controle que não tocam as suas máquinas. Um grupo que nenhuma região reivindicou
 * (por exemplo, um atuador com os terminais invertidos) não pode sumir em silêncio: vira erro `rms-control-unattached` em todas as regiões.
 * Tira o campo interno `groups` dos resultados. Só confere se todas as regiões chegaram a ler os controles.
 */
export function claimOrphanControls(results) {
  const key = (g) => g.join('|');
  if (results.length > 1 && results.every((r) => r.groups)) {
    const owned = new Set(results.flatMap((r) => r.groups.owned.map(key))), seen = new Set();
    for (const g of results[0].groups.all) {
      if (owned.has(key(g)) || seen.has(key(g))) continue;
      seen.add(key(g));
      for (const r of results) { r.ok = false; r.diagnostics.push({ code: 'rms-control-unattached', severity: 'error', region: r.region, component: g[0], components: g.join(', ') }); }
    }
  }
  for (const r of results) delete r.groups;
  return results;
}
/** Cópia da entrada do adaptador: os objetos complexos e as funções (`law`) são preservados por referência, só a estrutura é nova. */
function cloneInput(input) {
  return { ...input, buses: input.buses.map((b) => ({ ...b, ...(b.loads ? { loads: b.loads.map((l) => ({ ...l })) } : {}) })), branches: input.branches.map((b) => ({ ...b })) };
}
