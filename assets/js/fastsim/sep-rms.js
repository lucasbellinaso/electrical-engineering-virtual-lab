/**
 * Dinâmica RMS (estabilidade eletromecânica) de uma Região SEP desenhada (docs/SEP-RMS-CANVAS.md): rede (sep-flow-network.js) -> fluxo de partida
 * (sep-flow.js) -> máquinas, faltas e controle -> simulateRms (power-systems/rms-simulation.js) -> sinais no tempo em unidades físicas.
 * @module fastsim/sep-rms
 */
import * as c from '../core/complex.js';
import { runSepRegion } from './sep-region.js';
import { regionFlowNetwork, MIN_Z } from './sep-flow-network.js';
import { solveRegionFlow } from './sep-flow.js';
import { useTaps } from './voltage-regulator.js';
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
 *   `<máquina>.delta` (rad), `.speed` (pu), `.f` (Hz), `.Pe` e `.Pm` (W), `.Vt` (V de linha), `.Efd` (pu de E′); `<barra>.V` (V de linha) e `.angle` (graus). Ângulos e fasores no referencial
 *   da ilha: zero na fonte de referência do fluxo de partida, qualquer que seja o `phase` dela (docs/SEP-RMS-INVERTER.md, decisão 1).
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
  // máquina de referência (sem barra infinita): no fluxo de partida ela é a fonte que fixa tensão e ângulo; na dinâmica fica livre como as outras (docs/SEP-RMS-ANATEM.md)
  const refId = typeof opt.reference === 'string' && opt.reference ? opt.reference : null, refComp = refId ? comps.find((x) => x.id === refId) : null;
  if (refId && (!refComp || !['wfsm', 'pmsm'].includes(refComp.type))) { say('rms-reference', 'error', { component: refId, reason: 'machine' }); return fail(); }
  const asSlack = (list) => (refComp ? list.map((x) => (x === refComp ? { ...x, type: 'equivalent_grid', params: { Vn: Number(x.params.flowV ?? 13800), Vset: 1, flowBus: 'slack', f: region.fNom, phase: 0 } } : x)) : list);
  if (refComp && refComp.type === 'wfsm' && String(refComp.params.flowExc ?? 'field') !== 'voltage') { say('rms-reference', 'error', { component: refId, reason: 'flowExc' }); return fail(); }
  // fontes shunt comandadas (docs/SEP-RMS-INVERTER.md): no fluxo de partida cada uma é uma geração P + jQ na barra (carga trifásica sintética); a dinâmica a trata como injeção comandada
  const invCfg = Array.isArray(opt.inverters) ? opt.inverters : [];
  let flowComps = asSlack(comps), flowRegion = region;
  if (invCfg.length) {
    const probe = regionFlowNetwork(flowComps, { ...region, analysis: 'short-circuit', lateral: 'balanced' }), synth = [];
    for (const [k, q] of invCfg.entries()) {
      const id = String(q?.id ?? `inv${k + 1}`), bus = probe.buses?.find((b) => b.live && b.id === q?.bus), P = Number(q?.P ?? 0), Q = Number(q?.Q ?? 0);
      if (!bus || !Array.isArray(bus.nets) || bus.nets.length < 3) { say('rms-inverter', 'error', { inverter: id, reason: `bus ${q?.bus}` }); continue; }
      if (!Number.isFinite(P) || !Number.isFinite(Q)) { say('rms-inverter', 'error', { inverter: id, reason: 'P/Q' }); continue; }
      synth.push({ id: `__inv:${id}`, type: 'cpl_ac3', ports: { a: bus.nets[0], b: bus.nets[1], c: bus.nets[2] }, params: { pqmode: 'pq', P: Math.abs(P), Q: Math.abs(Q), pdir: P >= 0 ? 'gen' : 'load', qdir: Q >= 0 ? 'cap' : 'ind', Imax: 1e12, Vmin: 0 } });
    }
    if (diagnostics.some((d) => d.severity === 'error')) return fail();
    flowComps = [...flowComps, ...synth]; flowRegion = { ...region, members: [...region.members, ...synth.map((x) => x.id)] };
  }
  const net = regionFlowNetwork(flowComps, { ...flowRegion, analysis: 'short-circuit', lateral: 'balanced' });
  diagnostics.push(...net.diagnostics.filter((d) => d.code !== 'flow-fault-ignored'));
  if (!net.input || diagnostics.some((d) => d.severity === 'error')) return fail();
  for (const e of net.elements) if (e.live && e.kind === 'machine' && !['wfsm', 'pmsm', 'induction_motor'].includes(e.type)) say('rms-machine-type', 'error', { component: e.id, type: e.type });
  if (diagnostics.some((d) => d.severity === 'error')) return fail();
  const flow = solveRegionFlow(flowComps, { ...flowRegion, analysis: 'power-flow', lateral: 'balanced' });
  if (!flow.ok) { diagnostics.push(...flow.diagnostics.filter((d) => d.severity === 'error')); say('rms-flow-failed', 'error'); return fail(); }
  const at = new Map(flow.buses.map((b) => [b.id, b])), flowEl = new Map(flow.elements.map((e) => [e.id, e]));

  const invComp = new Set(net.elements.filter((e) => e.live && e.inverter).map((e) => e.id)), isInvLoad = (l) => invComp.has(l.id) || String(l.id).startsWith('__inv:');
  useTaps(net, flow);   // reguladores de tensão: as posições do fluxo, fixas durante a simulação
  const input = cloneInput(net.input), byId = new Map(input.buses.map((b) => [b.id, b]));
  const zipBuses = new Set(), machines = [], held = new Set(), info = new Map(), Zb = (id) => byId.get(id).Vbase ** 2 / S;
  /** Máquina síncrona de ímãs (campo constante: fem fixa atrás de Ld, sem Tdo) ou de indução (3ª ordem: fem E′ atrás de Rs + jX′, com o escorregamento como estado). */
  const machineOther = (e, x, bus) => {
    const p = num(x, 'p', 1), J = num(x, 'J'), B = num(x, 'B'), Rs = num(x, 'Rs'), wm = W / p, f = flowEl.get(e.id).terminals[0], V = at.get(bus).V;
    const bad = (k) => say('rms-parameter', 'error', { component: e.id, param: k, value: x.params[k] });
    for (const [k, ok] of [['p', p > 0], ['J', J > 0], ['B', B >= 0], ['Rs', Rs >= 0]]) if (!ok) bad(k);
    let m;
    if (e.type === 'pmsm') {
      const Ld = num(x, 'Ld') || num(x, 'Ls');
      if (!(Ld > 0)) bad('Ld');
      m = { x: W * Ld / Zb(bus) };
    } else {
      const Ls = num(x, 'Ls'), Lr = num(x, 'Lr'), Lm = num(x, 'Lm'), Rr = num(x, 'Rr');
      for (const [k, ok] of [['Ls', Ls >= 0], ['Lr', Lr >= 0], ['Lm', Lm > 0], ['Rr', Rr > 0], ['Rc', !(num(x, 'Rc') > 0)]]) if (!ok) bad(k);
      if (!(Lr + Lm > 0) || !(Lm > 0)) return;
      m = { kind: 'induction', r: Rs / Zb(bus), x: W * (Ls + Lr * Lm / (Lr + Lm)) / Zb(bus), X: W * (Ls + Lm) / Zb(bus), T0: (Lr + Lm) / Rr };
    }
    held.add(bus);
    if (e.id !== refId) Object.assign(byId.get(bus), { type: 'pv', p: { value: -f.P, unit: 'W' }, vm: { value: V, unit: 'Vline' } });
    if ((byId.get(bus).loads ?? []).some((l) => l.id !== e.id)) say('rms-load-on-machine-bus', 'error', { component: e.id, bus });
    delete byId.get(bus).loads; delete byId.get(bus).q;
    if (e.type === 'pmsm') info.set(e.id, { shaft: net.node(x, 'shaft'), f: null, fn: null, W, wm, Maf: 0, Rf: 0, Vphase: byId.get(bus).Vbase / Math.sqrt(3), S, bus });
    machines.push({ id: e.id, bus, H: 0.5 * J * wm * wm / S, rating: 1, D: B * wm * wm / S, ...m });
  };
  // a máquina de referência aparece na rede como fonte; aqui volta a ser máquina, no mesmo barramento
  const refEl = refComp ? net.elements.find((e) => e.id === refId && e.live) : null;
  for (const e of refEl ? [...net.elements, { id: refId, type: refComp.type, kind: 'machine', live: true, terminals: refEl.terminals }] : net.elements) {
    if (!e.live) continue;
    if (e.kind === 'machine') {
      const x = e.id === refId ? refComp : net.members.find((m) => m.id === e.id), bus = e.terminals[0].bus;
      if (e.type !== 'wfsm') { machineOther(e, x, bus); continue; }
      const Ld = num(x, 'Ld') || num(x, 'Ls'), Lf = num(x, 'Lf'), Rf = num(x, 'Rf'), Maf = num(x, 'Maf'), p = num(x, 'p', 1), J = num(x, 'J'), B = num(x, 'B'), Lt = Ld - 1.5 * Maf ** 2 / Lf;
      for (const [k, ok] of [['Ld', Lt > 0], ['Lf', Lf > 0], ['Rf', Rf > 0], ['p', p > 0], ['J', J > 0], ['B', B >= 0]]) if (!ok) say('rms-parameter', 'error', { component: e.id, param: k, value: x.params[k] });
      const wm = W / p, f = flowEl.get(e.id).terminals[0], V = at.get(bus).V;
      held.add(bus);
      // a máquina injeta na barra o que o fluxo calculou: PV com a potência ativa entregue e a tensão obtida
      if (e.id !== refId) Object.assign(byId.get(bus), { type: 'pv', p: { value: -f.P, unit: 'W' }, vm: { value: V, unit: 'Vline' } });
      if ((byId.get(bus).loads ?? []).some((l) => l.id !== e.id)) say('rms-load-on-machine-bus', 'error', { component: e.id, bus });
      delete byId.get(bus).loads; delete byId.get(bus).q;
      info.set(e.id, { shaft: net.node(x, 'shaft'), f: net.node(x, 'f'), fn: net.node(x, 'fn'), W, wm, Maf, Rf, Vphase: byId.get(bus).Vbase / Math.sqrt(3), S, bus });
      const Lq = num(x, 'Lq') || Ld;
      if (opt.syncModel !== 'classic' && !(Lq > 0)) say('rms-parameter', 'error', { component: e.id, param: 'Lq', value: x.params.Lq });
      machines.push({ id: e.id, bus, x: W * Lt / Zb(bus), Xd: W * Ld / Zb(bus), Xq: W * Lq / Zb(bus), model: opt.syncModel === 'classic' ? 'classic' : 'transient', H: 0.5 * J * wm * wm / S, rating: 1, D: B * wm * wm / S, Tdo: Lf / Rf });
    }
  }
  for (const b of input.buses) {
    if (held.has(b.id) || b.type === 'slack') { if (b.type === 'slack') delete b.loads; continue; }
    const loads = b.loads ?? [];
    if (loads.some((l) => l.law)) { say('rms-load-model', 'error', { bus: b.id }); continue; }
    if (loads.some(isInvLoad) && loads.some((l) => !isInvLoad(l))) { say('rms-inverter', 'error', { inverter: String(loads.find(isInvLoad).id).replace(/^__inv:/, ''), reason: 'load on bus' }); continue; }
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
    // carga que segue a frequência: P e Q ganham o fator 1 + k·(f/fNom − 1), f = frequência do sistema (média dos rotores pela inércia); coeficientes por carga ou da região
    //   opt.loadFreq = { kpf, kqf, loads: { <id da carga>: { kpf, kqf } } }; vários na barra: média ponderada por |P| (kpf) e por |Q| (kqf)
    const lf = opt.loadFreq, coef = (l, key) => { if (isInvLoad(l)) return 0; const own = lf?.loads?.[l.id]?.[key], v = Number(own ?? lf?.[key] ?? 0); return Number.isFinite(v) ? v : NaN; };
    if (lf && typeof lf === 'object') {
      const avg = (key, w) => { const tot = loads.reduce((a, l) => a + Math.abs(w(l)), 0) || 1; return loads.reduce((a, l) => a + coef(l, key) * Math.abs(w(l)), 0) / tot; };
      const kp = avg('kpf', (l) => l.p.value), kq = avg('kqf', (l) => l.q.value);
      if (!Number.isFinite(kp) || !Number.isFinite(kq)) { say('rms-load-freq', 'error', { bus: b.id }); continue; }
      if (kp || kq) {
        b.freq = { kp, kq };
        if (!b.zip) { b.zip = { p: [0, 0, 1], q: [0, 0, 1] }; b.V0 = { value: at.get(b.id).V, unit: 'Vline' }; zipBuses.add(b.id); }
      }
    }
    delete b.loads;
  }
  if (!machines.length) say('rms-no-machine', 'error');
  // referência dos ângulos de saída: vazio = absolutos; 'coi' = centro de inércia (média dos rotores ponderada por H·potência nominal); ou o id de uma máquina
  const angleRef = typeof opt.angleRef === 'string' ? opt.angleRef.trim() : '', coiSet = machines.filter((m) => m.kind !== 'induction');
  if (angleRef && angleRef !== 'coi' && !coiSet.some((m) => m.id === angleRef)) say('rms-angle-ref', 'error', { param: angleRef });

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
  // relés de proteção (docs/SEP-RMS-ANATEM.md): `opt.relays` = [{type:'trip', machine, quantity:'frequency'|'voltage', below?, above?, delay?} | {type:'shed', loads:[ids], fraction, below?, above?, delay?, machines?}]
  // limites em Hz e V de linha; o motor trabalha em pu
  const relays = [];
  (Array.isArray(opt.relays) ? opt.relays : []).forEach((r, k) => {
    const id = String(r?.id ?? `relay${k + 1}`), bad = (reason) => say('rms-relay', 'error', { relay: id, reason }), mach = (m) => machines.find((q) => q.id === m);
    if (!r || typeof r !== 'object') return bad('format');
    const lim = (key, to) => (r[key] === undefined || r[key] === '' ? {} : { [key]: Number(r[key]) / to });
    if (r.type === 'trip') {
      const m = mach(r.machine);
      if (!m) return bad(`machine ${r.machine}`);
      if (!['frequency', 'voltage'].includes(r.quantity)) return bad(`quantity ${r.quantity}`);
      const to = r.quantity === 'frequency' ? region.fNom : byId.get(m.bus).Vbase;
      relays.push({ id, kind: 'trip', machine: r.machine, quantity: r.quantity, ...lim('below', to), ...lim('above', to), delay: Number(r.delay ?? 0) });
    } else if (r.type === 'shed') {
      const buses = (r.loads ?? []).map((l) => net.elements.find((e) => e.id === l && e.kind === 'load' && e.live)?.terminals[0].bus);
      if (!buses.length || buses.some((b) => !b)) return bad(`loads ${(r.loads ?? []).join(',')}`);
      if (r.machines !== undefined && (!Array.isArray(r.machines) || r.machines.some((m) => !mach(m)))) return bad('machines');
      relays.push({ id, kind: 'shed', buses: [...new Set(buses)], fraction: Number(r.fraction), ...(r.machines ? { machines: r.machines } : {}), ...lim('below', region.fNom), ...lim('above', region.fNom), delay: Number(r.delay ?? 0) });
    } else bad(`type ${r.type}`);
  });
  // compensadores estáticos (CER, docs/SEP-RMS-ANATEM.md): `opt.svcs` = [{id, bus, qcap, qind, droop?, T?}], bus = id da barra (o dos sinais `<barra>.V`), Q em var na tensão nominal
  const svcs = [];
  (Array.isArray(opt.svcs) ? opt.svcs : []).forEach((q, k) => {
    const id = String(q?.id ?? `svc${k + 1}`), bad = (reason) => say('rms-svc', 'error', { svc: id, reason }), cap = Number(q?.qcap ?? 0), ind = Number(q?.qind ?? 0);
    if (!q || typeof q !== 'object') return bad('format');
    if (!byId.has(q.bus)) return bad(`bus ${q.bus}`);
    if (!(cap >= 0) || !(ind >= 0) || !(cap > 0 || ind > 0)) return bad('qcap/qind');
    if (q.droop !== undefined && !(Number(q.droop) > 0) || q.T !== undefined && !(Number(q.T) > 0)) return bad('droop/T');
    svcs.push({ id, bus: q.bus, bmax: cap / S, bmin: -ind / S, ...(q.droop !== undefined ? { droop: Number(q.droop) } : {}), ...(q.T !== undefined ? { T: Number(q.T) } : {}) });
  });
  // comutadores de tap sob carga (OLTC, docs/SEP-RMS-ANATEM.md): `opt.oltcs` = [{id, transformer, vref?, deadband?, step?, steps?, delay?, tapDelay?}]; regula a barra do lado 2 do transformador
  const oltcs = [];
  (Array.isArray(opt.oltcs) ? opt.oltcs : []).forEach((q, k) => {
    const id = String(q?.id ?? `oltc${k + 1}`), bad = (reason) => say('rms-oltc', 'error', { oltc: id, reason });
    if (!q || typeof q !== 'object') return bad('format');
    const el = net.elements.find((e) => e.id === q.transformer && e.kind === 'transformer' && e.live), br = el && el.terminals.length === 2 ? input.branches.find((b) => b.id === el.terminals[1].branch) : null;
    if (!br) return bad(`transformer ${q.transformer}`);
    const num_ = (v, d) => (v === undefined || v === '' ? d : Number(v)), step = num_(q.step, 0.0125), steps = num_(q.steps, 8), db = num_(q.deadband, 0.01);
    if (!(step > 0) || !(Number.isInteger(steps) && steps > 0) || !(db >= step / 2)) return bad(!(db >= step / 2) ? 'deadband < step/2' : 'step/steps');
    for (const key of ['vref', 'delay', 'tapDelay']) if (q[key] !== undefined && !(Number(q[key]) >= 0 && (key !== 'vref' || Number(q[key]) > 0))) return bad(key);
    oltcs.push({ id, branch: br.id, bus: br.to, ...(q.vref !== undefined ? { vref: Number(q.vref) } : {}), deadband: db, step, nmin: -steps, nmax: steps, ...(q.delay !== undefined ? { delay: Number(q.delay) } : {}), ...(q.tapDelay !== undefined ? { tapDelay: Number(q.tapDelay) } : {}) });
  });
  if (diagnostics.some((d) => d.severity === 'error')) return fail();

  // referencial dos ângulos de saída e dos comandos (docs/SEP-RMS-INVERTER.md, decisão 1): em cada ilha, o zero é a fonte de referência do fluxo de partida. O motor trabalha no
  // referencial em que essa fonte está no seu `phase` (φ da ilha); ângulos e fasores saem girados de −φ e os comandos de fasor entram girados de +φ. Barras internas (a fem do
  // equivalente de rede) herdam a ilha da barra a que estão ligadas.
  const phaseOf = new Map(net.buses.filter((b) => b.live).map((b) => [b.id, net.islands[b.island]?.phase ?? 0]));
  for (let grew = true; grew;) {
    grew = false;
    for (const br of input.branches) if (br.enabled !== false) for (const [a, z] of [[br.from, br.to], [br.to, br.from]]) if (phaseOf.has(a) && !phaseOf.has(z)) { phaseOf.set(z, phaseOf.get(a)); grew = true; }
  }
  const toRef = (z, phi) => (phi ? { re: z.re * Math.cos(phi) + z.im * Math.sin(phi), im: z.im * Math.cos(phi) - z.re * Math.sin(phi) } : z);   // z·e^{−jφ}
  // fontes shunt comandadas: `opt.inverters` = [{id, bus, kind: 'current'|'voltage', P, Q, g?, b? (S, corrente) | r, x (Ω, tensão)}]; o motor recebe pu do sistema
  const inverters = [];
  invCfg.forEach((q, k) => {
    const id = String(q?.id ?? `inv${k + 1}`), bad = (reason) => say('rms-inverter', 'error', { inverter: id, reason });
    if (!q || typeof q !== 'object' || !byId.has(q.bus)) return bad(`bus ${q?.bus}`);
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(id)) return bad('id');
    if (!['current', 'voltage'].includes(q.kind)) return bad(`kind ${q.kind}`);
    if (machines.some((m) => m.bus === q.bus)) return bad('machine bus');
    const Zb_ = Zb(q.bus), n_ = (v) => (v === undefined || v === '' ? 0 : Number(v));
    if (q.kind === 'voltage') {
      const r = n_(q.r), x = n_(q.x);
      if (![r, x].every(Number.isFinite) || !(r >= 0) || !(Math.hypot(r, x) > 0)) return bad('r/x');
      inverters.push({ id, bus: q.bus, kind: 'voltage', z: { re: r / Zb_, im: x / Zb_ }, S: [Number(q.P ?? 0), Number(q.Q ?? 0)] });
    } else {
      const g = n_(q.g), b = n_(q.b);
      if (![g, b].every(Number.isFinite) || g < 0) return bad('g/b');
      inverters.push({ id, bus: q.bus, kind: 'current', y: { re: g * Zb_, im: b * Zb_ }, S: [Number(q.P ?? 0), Number(q.Q ?? 0)] });
    }
  });
  // fontes shunt e medidores de fasor desenhados na região (`sep_shunt_current`, `sep_shunt_voltage`, `sep_phasor_meter`): os pinos de sinal levam as redes ao controle
  const drawn = [];
  for (const e of net.elements) {
    if (!e.live || !['sep_shunt_current', 'sep_shunt_voltage', 'sep_phasor_meter'].includes(e.type)) continue;
    const x = net.members.find((m) => m.id === e.id), bus = e.terminals[0].bus, id = e.id, bad = (reason) => say('rms-inverter', 'error', { inverter: id, reason }), n_ = (k) => num(x, k, 0);
    if (e.type === 'sep_phasor_meter') { inverters.push({ id, bus, kind: 'meter' }); drawn.push({ id, kind: 'meter', ports: x.ports }); continue; }
    if (machines.some((m) => m.bus === bus)) { bad('machine bus'); continue; }
    const Zb_ = Zb(bus), frame = String(x.params.frame ?? 'network');
    if (!['network', 'voltage'].includes(frame)) { bad(`frame ${frame}`); continue; }
    if (e.type === 'sep_shunt_voltage') {
      if (![n_('r'), n_('x')].every(Number.isFinite) || !(n_('r') >= 0) || !(Math.hypot(n_('r'), n_('x')) > 0)) { bad('r/x'); continue; }
      inverters.push({ id, bus, kind: 'voltage', z: { re: n_('r') / Zb_, im: n_('x') / Zb_ }, S: [n_('P0'), n_('Q0')] });
      drawn.push({ id, kind: 'voltage', ports: x.ports, frame });
    } else {
      if (![n_('g'), n_('b')].every(Number.isFinite) || n_('g') < 0) { bad('g/b'); continue; }
      inverters.push({ id, bus, kind: 'current', y: { re: n_('g') * Zb_, im: n_('b') * Zb_ }, S: [n_('P0'), n_('Q0')] });
      drawn.push({ id, kind: 'current', ports: x.ports, frame });
    }
  }
  // várias fontes na mesma barra: como S = V·conj(I), a fração da CORRENTE de cada fonte é conj(S_k / ΣS) (razão complexa de P + jQ, conjugada); o motor recebe essa fração em `share`.
  // Se a soma é nula (ou quase) com potências individuais não nulas a injeção do fluxo não carrega a divisão: o erro é explícito, em vez de uma divisão uniforme que trocaria as potências.
  for (const bus of new Set(inverters.filter((v) => v.kind !== 'meter').map((v) => v.bus))) {
    const list = inverters.filter((v) => v.kind !== 'meter' && v.bus === bus), top = Math.max(...list.map((w) => Math.hypot(w.S[0], w.S[1])));
    if (list.length < 2) continue;
    const sum = list.reduce((a, v) => [a[0] + v.S[0], a[1] + v.S[1]], [0, 0]), d = sum[0] ** 2 + sum[1] ** 2;
    if (top === 0) { for (const v of list) v.share = 1 / list.length; continue; }
    if (!(Math.sqrt(d) > 1e-6 * top)) { say('rms-inverter', 'error', { inverter: list[0].id, reason: `P+jQ sum at bus ${bus} is zero` }); continue; }
    for (const v of list) v.share = { re: (v.S[0] * sum[0] + v.S[1] * sum[1]) / d, im: -(v.S[1] * sum[0] - v.S[0] * sum[1]) / d };
  }
  for (const v of inverters) delete v.S;
  if (diagnostics.some((d) => d.severity === 'error')) return fail();

  // controladores desenhados fora da região (sep-rms-control.js): blocos de sinal, sensores e atuadores ligados às máquinas
  const control = compileRmsControl(comps, net, info, { others: new Set(opt.otherMembers ?? []), multi: !!opt.multi, dt: opt.controlDt ?? opt.step, scriptHost: opt.scriptHost ?? null, inverters: inverters.map((q) => ({ id: q.id, kind: q.kind, phase: phaseOf.get(q.bus) ?? 0, ...(drawn.find((d) => d.id === q.id) ?? {}) })) });
  diagnostics.push(...control.diagnostics.map((d) => ({ region: region.id, ...d })));
  const reported = control.diagnostics.length; groups = control.groups;
  if (opt.controlDt && opt.controlDt < opt.step) diagnostics.push({ code: 'rms-control-fast', severity: 'warning', region: region.id, dt: opt.controlDt, step: opt.step });
  if (diagnostics.some((d) => d.severity === 'error')) return fail();

  let out;
  try {
    ({ result: out } = runSepRegion({ ...input, mode: 'rms' }, { machines, controllers: control.controllers, events: [...events, ...(opt.events ?? [])], tStop: opt.tStop, method: opt.method, step: opt.step, zipVmin: opt.zipVmin, relays, relayDt: opt.relayDt ?? opt.step, svcs, oltcs, oltcDt: opt.oltcDt, inverters, maxStep: opt.maxStep, relTol: opt.relTol, absTol: opt.absTol, strictControl: !!opt.controlStrict, networkCache: opt.networkCache, reuseJacobian: opt.reuseJacobian, maxNewton: opt.maxNewton }));
  } catch (e) {
    const later = control.diagnostics.slice(reported);   // a inicialização do controlador diz por quê (sep-rms-control.js)
    if (later.length) diagnostics.push(...later.map((d) => ({ region: region.id, ...d })));
    else say('rms-failed', 'error', { reason: e.message });
    return fail();
  }

  for (const w of out.controlWarnings ?? []) diagnostics.push({ code: w.code, severity: 'warning', region: region.id, time: w.time, residual: w.residual, count: out.controlFailures });   // controle e rede não fecharam no mesmo instante: o resultado não é confiável
  const time = [], sides = [], signals = {}, push = (k, v) => (signals[k] ??= []).push(v), machineBus = new Map(machines.map((m) => [m.id, m.bus])), invBus = new Map(inverters.map((q) => [q.id, q.bus]));
  const meters = new Set(inverters.filter((q) => q.kind === 'meter').map((q) => q.id));
  const weight = new Map(coiSet.map((m) => [m.id, m.H * m.rating]));
  for (const s of out.samples) {
    time.push(s.time); sides.push(s.side);
    // ângulo do rotor no referencial da ilha (zero na fonte de referência do fluxo), como as barras; com `angleRef`, `shift` (rad) é o ângulo de referência da amostra, subtraído de todos
    const delta = new Map(s.machines.map((m) => [m.id, m.delta - (phaseOf.get(machineBus.get(m.id)) ?? 0)]));
    let shift = 0;
    if (angleRef === 'coi') { let hw = 0, dw = 0; for (const m of s.machines) { const w = weight.get(m.id); if (w) { hw += w; dw += w * delta.get(m.id); } } shift = dw / hw; }
    else if (angleRef) shift = delta.get(angleRef);
    for (const m of s.machines) {
      push(`${m.id}.delta`, delta.get(m.id) - shift); push(`${m.id}.speed`, m.speed); push(`${m.id}.f`, m.frequency); push(`${m.id}.Pe`, m.pe * S); push(`${m.id}.Pm`, (m.pmMech ?? m.pm) * S);
      push(`${m.id}.Vt`, m.vt * byId.get(machines.find((q) => q.id === m.id).bus).Vbase); push(`${m.id}.Efd`, m.efd ?? m.emf);
    }
    for (const q of s.inverters ?? []) {   // fasores em pu do sistema (referencial da ilha, rad, sem o `angleRef`: são os mesmos que o controle lê), potências em W e var, corrente e Ip/Iq no eixo da tensão
      const phi = phaseOf.get(invBus.get(q.id)) ?? 0, V = toRef(q.V, phi), I = toRef(q.I, phi);
      const th = Math.atan2(V.im, V.re), it = { re: I.re * Math.cos(th) + I.im * Math.sin(th), im: I.im * Math.cos(th) - I.re * Math.sin(th) };
      push(`${q.id}.vre`, V.re); push(`${q.id}.vim`, V.im); push(`${q.id}.vmag`, Math.hypot(V.re, V.im)); push(`${q.id}.vang`, th);
      if (meters.has(q.id)) continue;
      push(`${q.id}.itre`, I.re); push(`${q.id}.itim`, I.im); push(`${q.id}.ipt`, it.re); push(`${q.id}.iqt`, -it.im); push(`${q.id}.P`, q.S.re * S); push(`${q.id}.Q`, q.S.im * S);
    }
    for (const q of s.oltcs ?? []) { push(`${q.id}.tap`, q.n); push(`${q.id}.ratio`, q.ratio); }   // posição do tap (passos) e relação do lado regulado em relação à nominal
    for (const q of s.svcs ?? []) { push(`${q.id}.Q`, q.q * S); push(`${q.id}.B`, q.b); }   // potência reativa injetada (var, + = capacitivo) e susceptância (pu da base)
    for (const l of s.loads ?? []) { push(`${l.bus}.Pload`, l.p * S); push(`${l.bus}.Qload`, l.q * S); }   // potência absorvida pela carga ZIP (W, var)
    for (const b of s.buses) {
      const Vb = byId.get(b.id)?.Vbase ?? 1;
      push(`${b.id}.V`, c.abs(b.voltage) * Vb); push(`${b.id}.angle`, ((c.arg(b.voltage) - (phaseOf.get(b.id) ?? 0) - shift) * 180 / Math.PI + 540) % 360 - 180);
    }
  }
  return { groups, ok: true, region: region.id, diagnostics, method: opt.method, time, signals, sides, machines, stats: out.stats, controlUnreliable: !!out.controlUnreliable, relays: out.relays ?? [], taps: out.taps ?? [] };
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
