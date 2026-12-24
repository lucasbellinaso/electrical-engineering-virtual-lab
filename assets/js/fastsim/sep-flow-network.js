/**
 * Região SEP desenhada -> rede do fluxo de potência (Etapa D de docs/evlm/PROPOSTA-REGIAO-SEP.md; docs/SEP-FLOW-CANVAS.md).
 * Recebe os componentes achatados com os parâmetros já avaliados (runner.js, `resolveModel`) e a região normalizada (editor/regions.js) e devolve a entrada de
 * `runSepRegion` (modo `flow`), a lista de elementos com os seus terminais e os diagnósticos. Puro: sem DOM e sem resolver nada.
 *
 * O fluxo usa os MESMOS dados físicos da simulação temporal, na frequência nominal da região: uma barra são as redes das fases a, b, c de um terminal, todas ou, num ramal, só as que ele tem.
 * A posição na lista é sempre a da fase: `nets[1]` é a fase b, e uma fase ausente é `undefined`.
 * Os diagnósticos têm códigos estáveis (`flow-*`), traduzidos em editor/region-messages.js.
 * @module fastsim/sep-flow-network
 */
import * as c from '../core/complex.js';
import { cadd, ceye, cinv, cmmul, cscale, csub } from '../core/cmatrix.js';
import { gridImpedances } from '../editor/grid-equivalent.js?v=1.1.183';
import { isIdealLine, lineMatrices, lineNeutral, phaseToSequence } from '../editor/line-parameters.js?v=1.1.183';
import { regulatorParams } from './voltage-regulator.js';
import { timedSwitch } from '../editor/controlled-source-symbols.js?v=1.1.183';
import { returnPin } from '../editor/port-profile.js?v=1.1.183';
import { isLateral, phaseList, switchPoles, windingPhases } from '../editor/phase-sets.js?v=1.1.183';
import { clockPlan } from './clock.js';
import { cplAc3Params, cplAc3Split, loadBranches, requestedPowers } from './cpl-ac.js';
import { shuntBank } from './model.js';
import { harmonicMeterInput, powerMeterInput } from './measure-pins.js';
import { machineCurrent, phasorMachine } from './sep-machine.js';
import { zipConfig } from './zip.js';

const SQRT3 = Math.sqrt(3), TAU = 2 * Math.PI;
/** Impedância série mínima (pu): um elemento ideal (transformador ideal, banco de valor nulo) vira esta impedância em vez de uma divisão por zero. */
export const MIN_Z = 1e-7;
const ABC = Object.freeze(['a', 'b', 'c']), ABC2 = Object.freeze(['a2', 'b2', 'c2']);
const WINDINGS = Object.freeze([['A', 'B', 'C'], ['a', 'b', 'c'], ['t1', 't2', 't3']]);

/** Terminais trifásicos dos tipos que o fluxo representa: os pinos das fases a, b, c de cada lado, com `undefined` na fase que um ramal não tem (docs/SEP-LATERALS.md). */
export function flowTerminals(type, params = {}) {
  const sides = fullTerminals(type, params);
  return sides && isLateral(params) ? sides.map((pins, side) => pins.map((pin, k) => ((type === 'transformer3ph' ? windingPhases(params, side).includes('ABC'[k]) : phaseList(params).includes(k)) ? pin : undefined))) : sides;
}
function fullTerminals(type, params) {
  switch (type) {
    case 'equivalent_grid': case 'vsine3': case 'vsine3p': case 'cpl_ac3': case 'fault': case 'induction_motor': case 'pmsm': case 'wfsm': case 'sep_shunt_current': case 'sep_shunt_voltage': case 'sep_phasor_meter': return [ABC];
    case 'line': case 'voltage_regulator': return [ABC, ABC2];
    case 'resistor3ph': case 'inductor3ph': case 'capacitor3ph': return String(params.role) === 'series' ? [ABC, ABC2] : [ABC];
    case 'switch': case 'switch_nc': return Number(params.poles) >= 3 ? [['p', 'p2', 'p3'], ['n', 'n2', 'n3']] : null;
    case 'transformer3ph': return WINDINGS.slice(0, String(params.windings ?? '2') === '3' ? 3 : 2);
    default: return null;
  }
}
/** Linha de impedância zero: não é um ramo, os dois lados são a mesma barra, sem impedância artificial (o resultado não depende de Sbase). */
const idealLine = (x) => x.type === 'line' && isIdealLine(x.params);
/** Medidores em série, linha ideal e derivação de fases: os dois pinos são o mesmo nó. Os demais pinos dos medidores não conduzem. */
function meterTies(x) {
  if (idealLine(x) || x.type === 'phase_tap') return phaseList(x.params).map((k) => [ABC[k], ABC2[k]]);
  if (x.type === 'ammeter') return [['p', 'n']];
  if (x.type === 'power_meter' || x.type === 'power_split') return powerMeterInput(x.params) === 'electrical' ? [['ip', 'in']] : [];
  if (x.type === 'harmonic_meter') return harmonicMeterInput(x.params) === 'current' ? [['p', 'n']] : [];
  return [];
}
/** Elementos monofásicos aceitos em ABC e 012, entre fases, neutros e a referência. */
export const SINGLE_PHASE = new Set(['resistor', 'inductor', 'capacitor']);
/** Chave de um polo: em ABC e 012, um elemento monofásico (o contato de um neutro ou de um aterramento). */
const isSwitch = (x) => x.type === 'switch' || x.type === 'switch_nc';
export const singlePole = (x) => isSwitch(x) && !(Number(x.params?.poles) > 1);
/** Contatos das fases de uma chave (sem o do neutro), a partir dos de `switchPoles`. */
const phaseContacts = (e) => e.closed.filter((_, i) => e.poles[i] < 3);
/** Pinos de neutro e de retorno e o lado (terminal trifásico) a que pertencem; o `n` do transformador é do lado 2. */
const NEUTRAL_PINS = Object.freeze([['N', 0], ['tn', 2], ['n', 1], ['n', 0], ['g', 0], ['an', 0], ['p4', 0], ['n4', 1], ['pn', 0], ['qn', 1]]);
export const METERS = new Set(['voltmeter', 'ammeter', 'power_meter', 'power_split', 'harmonic_meter', 'probe', 'pll']);
const topId = (id) => String(id).split('/')[0];
const on = (v) => v === true || v === 1 || v === 'true' || v === '1';
const phaseOf = (k) => c.fromPolar(1, -TAU * k / 3);

/** Tensão do enrolamento da fase a em função da tensão de fase a do terminal, em sequência positiva (complexo; |λ|² leva a impedância do enrolamento à estrela equivalente). */
function windingFactor(conn, { d = 1, rot = 0, pol = 0 } = {}) {
  const v = conn === 'D' ? c.sub(phaseOf(rot % 3), phaseOf((rot + d) % 3)) : phaseOf(rot % 3);
  return pol ? c.scale(v, -1) : v;
}
/** π equivalente exato de `n` células π iguais em cascata (z série e y em derivação de UMA célula, matrizes 1×1 ou 3×3): `{z, y}`, com y total. */
export function cascadePi(z, y, n) {
  if (n === 1 || !y) return { z: cscale(z, n), y };
  const I = ceye(z.length), half = cscale(y, 0.5), A = cadd(I, cmmul(z, half)), D = cadd(I, cmmul(half, z)), C = cadd(y, cmmul(cmmul(half, z), half));
  let [a, b, cc, d] = [A, z, C, D];
  for (let k = 1; k < n; k++) [a, b, cc, d] = [cadd(cmmul(a, A), cmmul(b, C)), cadd(cmmul(a, z), cmmul(b, D)), cadd(cmmul(cc, A), cmmul(d, C)), cadd(cmmul(cc, z), cmmul(d, D))];
  return { z: b, y: cscale(cmmul(cinv(b), csub(a, I)), 2) };
}

/**
 * @param {object[]} comps componentes achatados com parâmetros avaliados (`{id, type, params, ports}`)
 * @param {object} region  região normalizada (`members`, `representation`, `fNom`, `Sbase`)
 * @returns {{input: object|null, buses: object[], elements: object[], islands: object[], diagnostics: object[], node?: Function, members?: object[]}}
 *   Em ABC e 012 a mesma entrada dá barras, ilhas e bases (os circuitos por fase são de sep-flow-abc.js); `node(x, pino)` é a rede de um pino (`null` = referência) e `members` os componentes.
 */
export function regionFlowNetwork(comps, region) {
  // retorno da rede equivalente, da falta e do regulador ligado à terra por dentro (`grounding` = solid): o pino `n` é a referência
  comps = comps.map((x) => (['equivalent_grid', 'fault', 'voltage_regulator'].includes(x.type) && !returnPin(x.params) ? { ...x, ports: { ...x.ports, n: '0' } } : x));
  const diagnostics = [], say = (code, severity, details = {}) => { diagnostics.push({ code, severity, region: region.id, ...details }); };
  const fail = () => ({ input: null, buses: [], elements: [], islands: [], diagnostics });
  if (region.base?.phases === 'single') { say('flow-single-phase', 'error'); return fail(); }
  const members = new Set(region.members), mine = comps.filter((x) => members.has(topId(x.id))), W = TAU * region.fNom, byPhase = region.representation !== 'positive', shortCircuit = region.analysis === 'short-circuit';

  /* redes: referência e medidores em série */
  const parent = new Map(), find = (n) => { while (parent.has(n)) n = parent.get(n); return n; };
  const reference = new Set(['0', 'gnd', 'GND']);
  for (const x of comps) {
    if (x.type === 'ground') for (const n of Object.values(x.ports)) reference.add(n);
    for (const [p, q] of meterTies(x)) { const a = x.ports[p], b = x.ports[q]; if (a !== undefined && b !== undefined && find(a) !== find(b)) parent.set(find(a), find(b)); }
  }
  const refRoots = new Set([...reference].map(find)), net = (x, pin) => (x.ports[pin] === undefined ? undefined : find(x.ports[pin]));

  /**
   * Estado de cada contato de uma chave (true = fechado), na ordem dos polos: o escolhido em "Estado no fluxo" ou, em automático, o que o comando constante impõe. Um comando que varia no tempo não define um
   * ponto de operação: é erro, e o estado tem de ser escolhido.
   */
  const contacts = (x) => {
    const n = switchPoles(x.params).length, chosen = String(x.params.flowState ?? 'auto');
    if (chosen !== 'auto') return Array(n).fill(chosen === 'closed');
    if (timedSwitch(x.params)) return Array(n).fill(String(x.params.contact0 ?? 'closed') === 'closed');   // comando próprio: o estado inicial
    const from = x.ports.g === undefined ? null : comps.find((q) => q.type === 'constant' && q.ports.y !== undefined && find(q.ports.y) === find(x.ports.g)), vector = n > 1 && String(x.params.poleControl) === 'vector';
    const value = from ? from.params.value ?? 1 : null, list = value === null ? [] : typeof value === 'object' && !ArrayBuffer.isView(value) && !Array.isArray(value) ? Array.from(value.re ?? value.data ?? []) : typeof value === 'object' ? Array.from(value).flat() : [value];
    const command = (vector ? list : list.length === 1 ? Array(n).fill(list[0]) : []).map(Number);
    if (command.length !== n || !command.every(Number.isFinite)) return null;
    return command.map((g) => (g > 0.5) !== (x.type === 'switch_nc'));
  };
  const state = new Map(mine.filter((x) => isSwitch(x) && Number(x.params.poles) !== 2).map((x) => [x.id, contacts(x)]));
  for (const x of mine) if (state.get(x.id) === null && !singlePole(x)) say('flow-switch-command', 'error', { component: x.id });

  const laterals = byPhase ? [] : mine.filter((x) => (x.type === 'phase_tap' || flowTerminals(x.type, x.params)) && isLateral(x.params) && !(isSwitch(x) && Number(x.params.poles) < 3)).map((x) => x.id);
  // `region.lateral = 'balanced'` (dinâmica RMS, sequência positiva): o ramal vira o equivalente trifásico equilibrado, com a mesma potência total; as linhas e os transformadores de n fases
  // ficam com impedância 3/n vezes maior (as mesmas perdas e a mesma queda de tensão) e a capacitância n/3. É uma aproximação: não há desequilíbrio nem retorno pelo neutro.
  const equiv = region.lateral === 'balanced';
  if (laterals.length) say(equiv ? 'flow-lateral-balanced' : 'flow-lateral', equiv ? 'warning' : 'error', { component: laterals[0], components: laterals });
  const share = (x, n) => (equiv && isLateral(x.params) && !byPhase ? n(x.params) / 3 : 1);   // fração dos condutores que o componente tem

  /* barras: as redes das fases de cada terminal, na posição da fase; terminais que têm uma rede em comum são a mesma barra, mesmo que cada um tenha só parte das fases */
  const busOfNet = new Map(), found = new Map(), sides = new Map(), last = (b) => { while (b.into) b = b.into; return b; };
  for (const x of mine) {
    const terminals = idealLine(x) ? null : flowTerminals(x.type, x.params);
    if (!terminals) continue;
    sides.set(x.id, terminals.map((pins) => {
      const nets = pins.map((p) => (p === undefined ? undefined : net(x, p))), own = nets.filter((n) => n !== undefined), first = pins.find((p) => p !== undefined);
      const missing = pins.filter((p, k) => p !== undefined && nets[k] === undefined);
      if (missing.length) { say('flow-open-phase', 'error', { component: x.id, pins: missing.map((p) => `${x.id}.${p}`) }); return null; }
      if (own.some((n) => refRoots.has(n))) { say('flow-phase-grounded', 'error', { component: x.id }); return null; }
      if (new Set(own).size < own.length) { say('flow-phase-short', 'error', { component: x.id }); return null; }
      const known = [...new Set(own.map((n) => busOfNet.get(n)).filter(Boolean).map((v) => last(v.bus)))];
      // cada rede tem de estar na mesma fase dos dois lados, e a barra que resulta tem uma rede só por fase
      const swapped = nets.some((n, k) => n !== undefined && busOfNet.has(n) && busOfNet.get(n).k !== k), all = ABC.map((_, k) => new Set([nets[k], ...known.map((b) => b.nets[k])].filter((n) => n !== undefined)));
      if (swapped || all.some((s) => s.size > 1)) { say('flow-phase-order', 'error', { component: x.id, other: known[0].pins[0] }); return null; }
      const bus = known[0] ?? { id: `${x.id}.${first}`, pins: [] };
      for (const b of known.slice(1)) { b.into = bus; bus.pins.push(...b.pins); found.delete(b.id); }
      bus.nets = all.map((s) => [...s][0]);
      found.set(bus.id, bus); nets.forEach((n, k) => { if (n !== undefined) busOfNet.set(n, { bus, k }); });
      bus.pins.push(`${x.id}.${first}`);
      return bus;
    }));
  }
  const buses = found;
  for (const [id, list] of sides) sides.set(id, list.map((b) => b && last(b).id));
  for (const [n, v] of busOfNet) busOfNet.set(n, { ...v, bus: last(v.bus) });
  /* por fase também valem os neutros e os elementos monofásicos: `circuit` leva cada rede do circuito à barra a que ela pertence */
  const circuit = new Map([...busOfNet].map(([n, v]) => [n, v.bus.id])), single = [], neutrals = new Map(), earthing = new Set();
  if (byPhase) {
    const own = (n, bus) => { if (n !== undefined && !refRoots.has(n) && !circuit.has(n)) { circuit.set(n, bus); return true; } return false; };
    for (const x of mine) for (const [pin, side] of NEUTRAL_PINS) {
      const bus = pin === 'g' && isSwitch(x) ? null : sides.get(x.id)?.[side], n = net(x, pin);
      if (!bus) continue;
      own(n, bus);
      if (n !== undefined && !refRoots.has(n) && !busOfNet.has(n)) { if (!neutrals.has(n)) neutrals.set(n, { net: n, bus: circuit.get(n), pins: [] }); const q = neutrals.get(n), name = `${x.id}.${pin}`; if (!q.pins.includes(name)) q.pins.push(name); }
    }
    const rest = mine.filter((x) => SINGLE_PHASE.has(x.type) || (singlePole(x) && state.get(x.id)?.[0]));
    for (let more = true; more;) {   // cadeias de elementos em série até o neutro ou a terra
      more = false;
      for (const x of rest) { const [p, n] = [net(x, 'p'), net(x, 'n')], bus = circuit.get(p) ?? circuit.get(n); if (bus && !single.includes(x)) { single.push(x); own(p, bus); own(n, bus); more = true; } }
    }
    /* aterramento: elementos monofásicos entre um neutro e a terra (ou outro neutro), sem tocar numa fase; a perda deles não é carga */
    const reached = new Set(neutrals.keys());
    for (let more = true; more;) {
      more = false;
      for (const x of single) { const ends = [net(x, 'p'), net(x, 'n')]; if (!earthing.has(x.id) && !ends.some((n) => busOfNet.has(n)) && ends.some((n) => reached.has(n))) { earthing.add(x.id); for (const n of ends) if (n !== undefined && !refRoots.has(n)) reached.add(n); more = true; } }
    }
  }
  /* o que está ligado às barras e o fluxo não representa: membro sem modelo, ou componente de fora da região */
  for (const x of comps) {
    if (x.type === 'ground' || METERS.has(x.type)) continue;
    const touches = Object.values(x.ports).some((n) => circuit.has(find(n)));
    if (!touches) continue;
    if (!members.has(topId(x.id))) say('flow-boundary', 'error', { component: topId(x.id) });
    else if (byPhase && singlePole(x) && !state.get(x.id)) say('flow-switch-command', 'error', { component: x.id });
    else if (!sides.has(x.id) && !idealLine(x) && x.type !== 'phase_tap' && !(byPhase && (SINGLE_PHASE.has(x.type) || singlePole(x)))) say('flow-unsupported', 'error', { component: x.id, type: x.type });
  }
  if (!buses.size) say('flow-empty', 'error');
  if (diagnostics.some((d) => d.severity === 'error')) return fail();

  /* elementos: ramos, derivações, cargas e fontes, em ohm, siemens, W e var */
  const spec = new Map([...buses.keys()].map((id) => [id, { id, shunt: c.make(), loads: [], source: null }])), branches = [], elements = [];
  const inner = (id, near) => { spec.set(id, { id, near, shunt: c.make(), loads: [], source: null, internal: true }); return id; };
  const num = (x, k, dflt) => { const v = x.params[k] === undefined || x.params[k] === '' ? dflt : Number(x.params[k]); if (!Number.isFinite(v)) throw Object.assign(new RangeError(k), { diag: { component: x.id, param: k, value: x.params[k] } }); return v; };
  const addShunt = (bus, y) => { const b = spec.get(bus); b.shunt = c.add(b.shunt, y); };
  const frequency = (x) => { const f = num(x, 'f', 60); if (Math.abs(f - region.fNom) > 1e-9 * region.fNom) say('flow-frequency', 'error', { component: x.id, value: f, expected: region.fNom }); };
  const hold = (x, bus, s) => {
    const b = spec.get(bus);
    if (b.source) say('flow-two-sources', 'error', { bus, components: [b.source.element, x.id] });
    else b.source = { element: x.id, ...s };
  };
  const build = {
    equivalent_grid(x, [bus]) {
      frequency(x);
      const Vn = num(x, 'Vn', 13800), xr = num(x, 'xr', 8), role = String(x.params.flowBus ?? 'emf'), phase = num(x, 'phase', 0) * Math.PI / 180;
      if (role === 'emf') {
        const x0 = num(x, 'xr0', -1), g = gridImpedances({ Vn, Scc: num(x, 'Scc', 250e6), xr, fn: region.fNom, z0z1: num(x, 'z0z1', 1), xr0: x0 < 0 ? xr : x0 }), e = inner(`${x.id}.e`, bus);
        spec.get(e).source = { element: x.id, type: 'slack', V: c.fromPolar(Vn, phase) };
        branches.push({ id: x.id, kind: 'line', from: e, to: bus, z: c.make(g.Z1.R, g.Z1.X) });
        elements.push({ id: x.id, type: x.type, kind: 'source', role, terminals: [{ bus, branch: x.id, end: 'to' }] });
        return;
      }
      const V = Vn * num(x, 'Vset', 1);
      if (!(V > 0)) return say('flow-parameter', 'error', { component: x.id, param: 'Vset', value: x.params.Vset });
      if (role === 'pv' && byPhase) return say('flow-pv-abc', 'error', { component: x.id });
      if (role === 'slack') hold(x, bus, { type: 'slack', V: c.fromPolar(V, phase) });
      else {
        const lim = (k) => (String(x.params[k] ?? '').trim() === '' ? undefined : num(x, k)), qMin = lim('Qmin'), qMax = lim('Qmax');
        if (qMin !== undefined && qMax !== undefined && qMin > qMax) return say('flow-parameter', 'error', { component: x.id, param: 'Qmin', value: qMin });
        hold(x, bus, { type: 'pv', V, p: num(x, 'Pg', 0), qMin, qMax });
      }
      elements.push({ id: x.id, type: x.type, kind: 'source', role, terminals: [{ bus, source: true }] });
    },
    vsine3p(x, [bus]) {
      frequency(x);
      const n = new Set(['an', 'bn', 'cn'].map((p) => net(x, p)));
      if (n.size !== 1 || n.has(undefined)) return say('flow-source-neutral', 'error', { component: x.id });
      hold(x, bus, { type: 'slack', V: c.fromPolar(num(x, 'Vpk', 311) * Math.sqrt(1.5), num(x, 'phase', 0) * Math.PI / 180) });
      elements.push({ id: x.id, type: x.type, kind: 'source', role: 'slack', terminals: [{ bus, source: true }] });
    },
    vsine3(x, [bus]) {
      frequency(x);
      hold(x, bus, { type: 'slack', V: c.fromPolar(num(x, 'Vll', 380), num(x, 'phase', 0) * Math.PI / 180) });
      elements.push({ id: x.id, type: x.type, kind: 'source', role: 'slack', terminals: [{ bus, source: true }] });
    },
    line(x, [from, to]) {
      const p = x.params, N = num(x, 'sections', 1);
      if (!(Number.isInteger(N) && N >= 1)) return say('flow-parameter', 'error', { component: x.id, param: 'sections', value: p.sections });
      // sequência positiva: só os condutores das fases; a soma das correntes é nula e o neutro fica sem corrente numa linha transposta
      const m = lineMatrices({ ...p, model: String(p.lineModel ?? 'pi'), input: String(p.input ?? 'sequence') });
      if (lineNeutral(p)) for (const k of ['R', 'L', 'C']) if (m[k]) m[k] = m[k].slice(0, -1).map((r) => r.slice(0, -1));
      if (!byPhase && [m.R, m.L, m.C].some((M) => M && !balanced(M))) say('flow-untransposed', 'warning', { component: x.id });
      const pos = (M) => (M.length === 3 ? phaseToSequence(M).x1 : M[0][0] - (M[0][1] ?? 0)) / N, r = cascadePi([[c.make(pos(m.R), W * pos(m.L))]], m.C ? [[c.make(0, W * pos(m.C))]] : null, N);
      const f = share(x, (q) => phaseList(q).length);
      branches.push({ id: x.id, kind: 'line', from, to, z: c.scale(r.z[0][0], 1 / f), ...(r.y ? { yShunt: c.scale(r.y[0][0], f) } : {}) });
      elements.push({ id: x.id, type: x.type, kind: 'line', terminals: [{ bus: from, branch: x.id, end: 'from' }, { bus: to, branch: x.id, end: 'to' }] });
    },
    bank(x, [from, to]) {
      const e = shuntBank(x)[0], q = e.params, v = (k) => { const n = Number(q[k] ?? 0); return Number.isFinite(n) && n > 0 ? n : 0; };
      let z;
      if (e.type === 'resistor') z = c.make(Number(q.R), 0);
      else if (e.type === 'capacitor') z = c.make(v('rser'), -1 / (W * Number(q.C)));
      else { const l = c.make(0, W * Number(q.L)); z = c.add(c.make(v('rser'), 0), v('rpar') ? c.div(c.scale(l, v('rpar')), c.add(l, c.make(v('rpar'), 0))) : l); }
      if (!Number.isFinite(z.re) || !Number.isFinite(z.im)) return say('flow-parameter', 'error', { component: x.id, param: { resistor: 'R', capacitor: 'C', inductor: 'L' }[e.type], value: String(q.R ?? q.C ?? q.L) });
      if (to !== undefined) {
        branches.push({ id: x.id, kind: 'line', from, to, z });
        elements.push({ id: x.id, type: x.type, kind: 'series', terminals: [{ bus: from, branch: x.id, end: 'from' }, { bus: to, branch: x.id, end: 'to' }] });
        return;
      }
      if (!(c.abs(z) > 0)) return say('flow-parameter', 'error', { component: x.id, param: 'R', value: 0 });
      const y = c.scale(c.div(c.make(1, 0), z), String(x.params.connection) === 'D' ? 3 : 1);
      addShunt(from, y);
      elements.push({ id: x.id, type: x.type, kind: 'shunt', y, terminals: [{ bus: from, shunt: true }] });
    },
    transformer3ph(x, ends) {
      // modelo T do enrolamento de cada fase, com o ponto interno no lado 1: r1 + jωll1 | lm e rpar em derivação | relação e defasagem | rk + jωllk
      const p = x.params, ideal = String(p.level ?? 'equivalent') === 'ideal', three = ends.length === 3, conn = (k) => String(p[`conn${k}`] ?? 'Y'), hour = String(p.clock ?? 'auto');
      const plan = !three && hour !== 'auto' ? clockPlan(conn(1), conn(2), hour) : null;
      if (!three && hour !== 'auto' && !plan) return say('flow-parameter', 'error', { component: x.id, param: 'clock', value: hour });
      const lambda = ends.map((_, k) => windingFactor(conn(k + 1), plan && k === 0 ? { d: plan.flip1 ? 2 : 1 } : plan ? { d: plan.flip2 ? 2 : 1, rot: plan.rot, pol: plan.pol } : {}));
      const turns = ends.map((_, k) => num(x, `n${k + 1}`, 1) * (k === 1 ? num(x, 'tap', 1) : 1)), wye = lambda.map((l) => c.abs(l) ** 2);
      if (turns.some((n) => !(n > 0))) return say('flow-parameter', 'error', { component: x.id, param: 'n1', value: turns.join(' : ') });
      const z = ends.map((_, k) => (ideal ? c.make() : c.make(num(x, `r${k + 1}`, 0) / wye[k], W * num(x, `ll${k + 1}`, 0) / wye[k]))), m = inner(`${x.id}.m`, ends[0]);
      if (byPhase && num(x, 'lm0', 0) !== 0 && !(num(x, 'lm0', 0) > 0 && !ideal && num(x, 'lm', 0.1) > 0)) return say('flow-parameter', 'error', { component: x.id, param: 'lm0', value: x.params.lm0 });
      const f = share(x, (q) => windingPhases(q, 0).length), lm = ideal ? 0 : num(x, 'lm', 0.1), rp = ideal ? 0 : num(x, 'rpar', 1e8);   // f < 1: o ramal tem menos unidades
      if (lm > 0) addShunt(m, c.make(0, -wye[0] * f / (W * lm)));
      if (rp > 0) addShunt(m, c.make(wye[0] * f / rp, 0));
      branches.push({ id: `${x.id}#1`, kind: 'line', from: ends[0], to: m, z: c.scale(z[0], 1 / f) });
      for (let k = 1; k < ends.length; k++) branches.push({ id: `${x.id}#${k + 1}`, kind: 'transformer', from: m, to: ends[k], z: c.scale(z[k], 1 / f), ratio: c.scale(c.div(lambda[0], lambda[k]), turns[k] / turns[0]), nominal: c.scale(c.div(lambda[0], lambda[k]), (turns[k] / (k === 1 ? num(x, 'tap', 1) : 1)) / turns[0]) });
      elements.push({ id: x.id, type: x.type, kind: 'transformer', terminals: ends.map((bus, k) => ({ bus, branch: `${x.id}#${k + 1}`, end: k === 0 ? 'from' : 'to' })) });
    },
    voltage_regulator(x, [from, to]) {
      frequency(x);
      let p; try { p = regulatorParams(x.params); } catch (e) { return say('flow-parameter', 'error', { component: x.id, ...e.diag }); }
      // posições em uso: o fluxo as muda (settleTaps); em sequência positiva há uma relação só, a média das fases
      const taps = [...p.taps], regulator = { p, taps, single: !byPhase, set(now) { now.forEach((v, k) => { taps[k] = v; }); regulator.changed?.(regulator.mean()); }, mean: () => p.phases.reduce((s, k) => s + p.ratio(taps[k]), 0) / p.phases.length };
      if (!byPhase && !p.auto && new Set(taps).size > 1) say('flow-regulator-taps', 'warning', { component: x.id });
      branches.push({ id: x.id, kind: 'transformer', from, to, z: c.make(p.R, W * p.L), ratio: c.make(regulator.mean()), nominal: c.make(1), regulator });
      elements.push({ id: x.id, type: x.type, kind: 'transformer', regulator, terminals: [{ bus: from, branch: x.id, end: 'from' }, { bus: to, branch: x.id, end: 'to' }] });
    },
    cpl_ac3(x, [bus]) {
      const p = cplAc3Params(x.params), mode = String(p.pqmode ?? 'pq'), cfg = { pqmode: mode, sigmaP: p.pdir === 'gen' ? -1 : 1, sigmaQ: p.qdir === 'cap' ? -1 : 1 };
      const ext = cplAc3Split(p) ? [] : [['extP', mode !== 'qonly'], ['extQ', mode === 'pq' || mode === 'qonly'], ['extFP', mode === 'pf']].filter(([k, used]) => used && on(p[k])).map(([k]) => k);
      if (ext.length) return say('flow-load-external', 'error', { component: x.id, param: ext.join(', ') });
      const FP = mode === 'pf' ? num(x, 'FP', 1) : 1, per = on(p.perphase);
      const parts = per ? loadBranches(p).map(([k]) => requestedPowers(cfg, { P: num(x, `P${k}`, 0), Q: num(x, `Q${k}`, 0), FP })) : [requestedPowers(cfg, { P: num(x, 'P', 0), Q: num(x, 'Q', 0), FP })];
      if (!byPhase && per && parts.some(([P, Q]) => Math.abs(P - parts[0][0]) + Math.abs(Q - parts[0][1]) > 1e-9 * (Math.abs(P) + Math.abs(Q)))) say('flow-unbalanced-load', 'warning', { component: x.id });
      const [P, Q] = parts.reduce((s, q) => [s[0] + q[0], s[1] + q[1]], [0, 0]), zip = zipConfig(p, x.id), frac = (a, b) => [a, b, Math.max(0, 1 - a - b)];
      spec.get(bus).loads.push({ id: x.id, P, Q, ...(zip ? { V0: zip.V0 * Math.sqrt(1.5), zip: { p: frac(zip.zp, zip.ip), q: frac(zip.zq, zip.iq) } } : {}) });
      elements.push({ id: x.id, type: x.type, kind: 'load', terminals: [{ bus, load: x.id }], load: { parts, zip, per }, limits: { Imax: num(x, 'Imax', Infinity), Vmin: num(x, 'Vmin', 0), Slim: num(x, 'Slim', 0) } });
    },
    // fontes shunt comandadas e medidor de fasor da RMS (docs/SEP-RMS-INVERTER.md): no fluxo a fonte é a geração P + jQ de partida (carga negativa, marcada `inverter`) e o medidor não conduz
    inverter(x, [bus]) {
      const P = num(x, 'P0', 0), Q = num(x, 'Q0', 0);
      if (!Number.isFinite(P) || !Number.isFinite(Q)) return say('flow-parameter', 'error', { component: x.id, param: 'P0', value: x.params.P0 });
      spec.get(bus).loads.push({ id: x.id, P: -P, Q: -Q, inverter: true });
      elements.push({ id: x.id, type: x.type, kind: 'load', inverter: true, terminals: [{ bus, load: x.id }], load: { parts: [[-P, -Q]], zip: null, per: false }, limits: { Imax: Infinity, Vmin: 0, Slim: 0 } });
    },
    phasorMeter(x, [bus]) { elements.push({ id: x.id, type: x.type, kind: 'shunt', y: c.make(), meter: true, terminals: [{ bus, shunt: true }] }); },
    machine(x, [bus]) {
      const machine = phasorMachine(x, region.fNom);
      /** P e Q trifásicas (W, var) com a tensão de linha V, e as derivadas em relação a ela. */
      const law = (V) => {
        const v = V / SQRT3, { i, J } = machineCurrent(machine, c.make(v));   // com v real: P = 3·v·Re i, Q = −3·v·Im i
        return { P: 3 * v * i.re, Q: -3 * v * i.im, dP: SQRT3 * (i.re + v * J[0][0]), dQ: -SQRT3 * (i.im + v * J[1][0]) };
      };
      spec.get(bus).loads.push({ id: x.id, P: 0, Q: 0, law });
      elements.push({ id: x.id, type: x.type, kind: 'machine', machine, terminals: [{ bus, load: x.id }] });
    },
    switch(x, [from, to]) {
      const closed = state.get(x.id), poles = switchPoles(x.params), phases = phaseContacts({ closed, poles }), ron = num(x, 'Ron', 1e-3), some = phases.some(Boolean);
      if (!(ron > 0)) return say('flow-parameter', 'error', { component: x.id, param: 'Ron', value: x.params.Ron });
      if (!byPhase && new Set(phases).size > 1) return say('flow-switch-poles', 'error', { component: x.id });
      if (some) branches.push({ id: x.id, kind: 'line', from, to, z: c.make(ron, 0) });
      elements.push({ id: x.id, type: x.type, kind: 'switch', closed, poles, open: !(byPhase ? closed : phases).some(Boolean), terminals: [{ bus: from, branch: x.id, end: 'from' }, { bus: to, branch: x.id, end: 'to' }] });
    },
    fault(x, [bus]) {
      if (!shortCircuit) return say('flow-fault-ignored', 'warning', { component: x.id });
      const p = x.params, m = /^(?:(abc|ab|bc|ca)(g?)|([abc])g)$/.exec(String(p.faultType ?? 'abcg')), bad = (k) => say('flow-parameter', 'error', { component: x.id, param: k, value: p[k] });
      if (String(p.control ?? 'time') === 'vector') return say('flow-fault-vector', 'error', { component: x.id });
      if (!m) return bad('faultType');
      const v = { Rf: num(x, 'Rf', 0.01), Rg: num(x, 'Rg', 0.01), Lf: num(x, 'Lf', 0), Lg: num(x, 'Lg', 0) }, wrong = Object.keys(v).find((k) => (k === 'Rf' ? !(v[k] > 0) : !(v[k] >= 0)));
      if (wrong) return bad(wrong);
      const grounded = Boolean(m[2] || m[3]), there = phaseList(p).map((k) => ABC[k]), phases = m[1] === 'abc' ? there : [...(m[1] ?? m[3])];   // num ramal, `abc` são todas as fases que ele tem
      if (phases.some((k) => !there.includes(k)) || (phases.length < 2 && !grounded)) return say('flow-fault-phases', 'error', { component: x.id, value: m[0] });
      elements.push({ id: x.id, type: x.type, kind: 'fault', terminals: [{ bus }], fault: { type: m[0], phases, grounded, path: c.make(v.Rf, W * v.Lf), ground: c.make(v.Rg, W * v.Lg) } });
    },
  };
  build.switch_nc = build.switch;
  build.induction_motor = build.pmsm = build.wfsm = build.machine;
  build.sep_shunt_current = build.sep_shunt_voltage = build.inverter; build.sep_phasor_meter = build.phasorMeter;
  for (const x of mine) {
    const ends = sides.get(x.id);
    if (!ends) continue;
    try { (build[x.type] ?? build.bank)(x, ends); }
    catch (e) { say('flow-parameter', 'error', { component: x.id, param: e.diag?.param ?? '', value: e.diag?.value ?? e.message }); }
  }
  for (const e of elements) { const held = e.machine?.regulator && spec.get(e.terminals[0].bus).source; if (held) say('flow-machine-held', 'error', { component: e.id, other: held.element }); }
  if (diagnostics.some((d) => d.severity === 'error')) return fail();

  for (const e of elements) { const x = mine.find((q) => q.id === e.id); if (isLateral(x.params)) e.phases = phaseList(x.params); }
  for (const x of single) {
    const on = ['p', 'n'].map((p) => busOfNet.get(net(x, p))?.bus.id).filter(Boolean), home = on[0] ?? circuit.get(net(x, 'p')) ?? circuit.get(net(x, 'n'));
    if (net(x, 'p') === undefined || net(x, 'n') === undefined) say('flow-open-phase', 'error', { component: x.id, pins: ['p', 'n'].filter((p) => net(x, p) === undefined).map((p) => `${x.id}.${p}`) });
    else if (new Set(on).size > 1) say('flow-unsupported', 'error', { component: x.id, type: x.type });   // um condutor só entre duas barras não é um ramo trifásico
    else elements.push({ id: x.id, type: x.type, kind: isSwitch(x) ? 'switch' : 'shunt', ...(isSwitch(x) ? { closed: [true], open: false } : {}), single: true, ...(earthing.has(x.id) ? { earthing: true } : {}), terminals: [{ bus: home }] });
  }
  if (byPhase) for (const x of mine) {   // chave de um polo aberta: não conduz, mas aparece com o seu estado
    const bus = singlePole(x) && state.get(x.id)?.[0] === false ? ['p', 'n'].map((p) => circuit.get(net(x, p))).find(Boolean) : null;
    if (bus) elements.push({ id: x.id, type: x.type, kind: 'switch', closed: [false], open: true, terminals: [{ bus }] });
  }
  if (diagnostics.some((d) => d.severity === 'error')) return fail();

  /* ilhas: as sem referência de tensão ficam fora do cálculo, com aviso */
  const near = new Map([...spec.keys()].map((id) => [id, []]));
  for (const b of branches) { near.get(b.from).push(b); near.get(b.to).push(b); }
  const Vbase = new Map(), islands = [], dead = new Set();
  for (const id of [...spec.keys()].sort()) {
    if (Vbase.has(id) || dead.has(id)) continue;
    const list = [id], seen = new Set(list);
    for (const at of list) for (const b of near.get(at)) for (const next of [b.from, b.to]) if (!seen.has(next)) { seen.add(next); list.push(next); }
    const held = list.map((k) => spec.get(k)).filter((b) => b.source).sort((p, q) => (p.source.element < q.source.element ? -1 : 1)), slack = held.find((b) => b.source.type === 'slack');
    const names = list.filter((k) => !spec.get(k).internal).sort();
    if (!slack) { for (const k of list) dead.add(k); say('flow-no-reference', 'warning', { buses: names }); islands.push({ buses: names, reference: null }); continue; }
    // base de tensão de cada barra: a da fonte de referência, levada pelas relações nominais (sem o tap, que é ajuste e não muda a base); num laço de relações diferentes, a diferença fica no tap do ramo
    Vbase.set(slack.id, c.abs(slack.source.V));
    for (const queue = [slack.id]; queue.length;) { const at = queue.shift(); for (const b of near.get(at)) { const to = b.from === at ? b.to : b.from, k = b.ratio ? c.abs(b.nominal ?? b.ratio) : 1; if (!Vbase.has(to)) { Vbase.set(to, Vbase.get(at) * (b.from === at ? k : 1 / k)); queue.push(to); } } }
    islands.push({ buses: names, reference: slack.source.element, phase: c.arg(slack.source.V) });
  }
  if (islands.every((i) => i.reference === null)) { diagnostics.length = 0; say('flow-no-source', 'error', { buses: islands.flatMap((i) => i.buses) }); return fail(); }

  const live = (id) => !dead.has(id);
  /* só o neutro fechado, com um dos lados sem tensão: sem caminho até a terra o contato não conduz; com ele, esse lado aterra o neutro da rede viva, e o circuito dele não faz parte do cálculo */
  for (const e of elements) {
    if (e.kind !== 'switch' || e.open || e.single || phaseContacts(e).some(Boolean) || e.terminals.every((t) => live(t.bus)) || !e.terminals.some((t) => live(t.bus))) continue;
    const x = mine.find((q) => q.id === e.id), start = net(x, live(e.terminals[0].bus) ? 'n4' : 'p4');
    if (refRoots.has(start)) continue;   // aterrado direto: o contato é a ligação à terra
    const seen = new Set([start]), out = (n) => refRoots.has(n) || (circuit.has(n) && live(circuit.get(n)));
    for (const at of seen) if (!out(at)) for (const q of comps) { if (q.id === x.id || METERS.has(q.type)) continue; const nets = Object.values(q.ports).map(find); if (nets.includes(at)) nets.forEach((n) => seen.add(n)); }
    if ([...seen].some(out)) { say('flow-switch-neutral', 'error', { component: x.id }); return fail(); }
    e.open = true;
  }

  /* entrada do adaptador puro (sep-region.js) */
  const Zb = (id) => Vbase.get(id) ** 2 / region.Sbase;
  const input = { id: region.id, mode: 'flow', representation: 'positive', fNom: region.fNom, Sbase: region.Sbase,
    buses: [...spec.values()].filter((b) => live(b.id)).map((b) => {
      const s = b.source, out = { id: b.id, Vbase: Vbase.get(b.id), shunt: { value: b.shunt, unit: 'S' } };
      if (b.loads.length) out.loads = b.loads.map((l) => ({ id: l.id, p: { value: l.P, unit: 'W' }, q: { value: l.Q, unit: 'var' }, ...(l.law ? { law: l.law } : {}), ...(l.zip ? { zip: l.zip, V0: { value: l.V0, unit: 'Vline' } } : {}) }));
      if (s?.type === 'slack') return { ...out, type: 'slack', voltage: { value: s.V, unit: 'Vline' } };
      if (s?.type === 'pv') return { ...out, type: 'pv', p: { value: s.p, unit: 'W' }, vm: { value: s.V, unit: 'Vline' }, ...(s.qMin === undefined ? {} : { qMin: { value: s.qMin, unit: 'var' } }), ...(s.qMax === undefined ? {} : { qMax: { value: s.qMax, unit: 'var' } }) };
      return { ...out, type: 'pq', p: { value: 0, unit: 'W' }, q: { value: 0, unit: 'var' } };
    }),
    branches: branches.filter((b) => live(b.from)).map((b) => {
      const floor = (b.regulator ? 10 : 1) * MIN_Z * Zb(b.to),   // o regulador sem impedância série é resolvido muitas vezes, com taps: um piso maior o afasta do arredondamento
        z = c.abs(b.z) > floor ? b.z : c.make(0, floor), out = { id: b.id, kind: b.kind, from: b.from, to: b.to, z: { value: z, unit: 'ohm' } };
      if (b.yShunt) out.yShunt = { value: b.yShunt, unit: 'S' };
      if (b.ratio) { const vf = Vbase.get(b.from), vt = Vbase.get(b.to); Object.assign(out, { VnomFrom: vf, VnomTo: vt, tap: c.div(c.make(vt / vf, 0), b.ratio) }); if (b.regulator) b.regulator.changed = (ratio) => { b.ratio = c.make(ratio); out.tap = c.make(vt / vf / ratio, 0); startVoltages(input, branches, spec); }; }
      return out;
    }) };
  startVoltages(input, branches, spec);
  /** Fases (0, 1, 2) do terminal `k` de um elemento. */
  const sidesOf = new Map(mine.map((x) => [x.id, flowTerminals(x.type, x.params)?.map((pins) => pins.flatMap((p, q) => (p === undefined ? [] : [q])))])), whole = [0, 1, 2];
  return { input, islands, diagnostics, members: mine, sides: (id, k) => sidesOf.get(id)?.[k] ?? whole, node: (x, pin) => { const n = net(x, pin); return n === undefined ? undefined : refRoots.has(n) ? null : n; },
    buses: [...buses.values()].map((b) => ({ id: b.id, pins: b.pins, nets: b.nets, live: live(b.id), Vnom: Vbase.get(b.id) ?? null, island: islands.findIndex((i) => i.buses.includes(b.id)) })),
    neutrals: [...neutrals.values()].map((q) => ({ ...q, live: live(q.bus) })),
    elements: elements.map((e) => ({ ...e, live: e.kind === 'switch' ? e.terminals.some((t) => live(t.bus)) : live(e.terminals[0].bus) })) };
}
/**
 * Primeira malha da rede desenhada: os elementos que a formam, ou null se a rede é radial. Cada elemento de vários terminais liga as suas barras; dois em paralelo já são uma malha, a menos que não tenham
 * nenhuma fase em comum (uma linha por fase entre as mesmas barras).
 */
export function findLoop(elements) {
  const near = new Map(), join = (p, q, id) => { for (const [a, b] of [[p, q], [q, p]]) near.set(a, [...(near.get(a) ?? []), { to: b, id }]); };
  const path = (from, to) => {
    const via = new Map([[from, null]]);
    for (const at of via.keys()) { if (at === to) break; for (const e of near.get(at) ?? []) if (!via.has(e.to)) via.set(e.to, { from: at, id: e.id }); }
    if (!via.has(to)) return null;
    const ids = new Set(); for (let at = to; via.get(at); at = via.get(at).from) ids.add(via.get(at).id);
    return [...ids];
  };
  const direct = new Map(), pair = (p, q) => [p, q].sort().join('\n');   // fases já ligadas diretamente entre duas barras
  for (const e of elements) {
    if (!e.live || e.open || e.terminals.length < 2) continue;
    for (const { bus } of e.terminals.slice(1)) { 
      const from = e.terminals[0].bus, key = pair(from, bus), used = direct.get(key), phases = e.phases ?? [0, 1, 2];
      if (used && !phases.some((k) => used.has(k))) { phases.forEach((k) => used.add(k)); continue; }
      const loop = from === bus ? [] : path(from, bus);
      if (loop) return [...new Set([...loop, e.id])].sort();
      join(from, bus, e.id); direct.set(key, new Set(phases));
    }
  }
  return null;
}
/** Matriz de linha transposta: próprios iguais entre si e mútuos iguais entre si. */
function balanced(M) {
  const tol = 1e-9 * Math.max(...M.flat().map(Math.abs)), d = M[0][0], m = M[0][1];
  return M.every((row, i) => row.every((v, j) => Math.abs(v - (i === j ? d : m)) <= tol));
}
/** Partida do Newton: a tensão da fonte levada pelas relações dos transformadores, com a defasagem (sem ela um Δ–Y partiria 30° fora) e o tap (sem ele, num ramo de impedância quase nula, a partida teria uma corrente enorme e o Newton poderia ir à solução de tensão colapsada). */
function startVoltages(input, branches, spec) {
  const angle = new Map(), size = new Map(), near = new Map(input.buses.map((b) => [b.id, []]));
  for (const b of branches) if (near.has(b.from)) { near.get(b.from).push(b); near.get(b.to).push(b); }
  const queue = input.buses.filter((b) => b.type === 'slack').map((b) => { angle.set(b.id, c.arg(spec.get(b.id).source.V)); size.set(b.id, 1); return b.id; });
  for (const at of queue) for (const b of near.get(at)) {
    const forward = b.from === at, to = forward ? b.to : b.from, shift = b.ratio ? c.arg(b.ratio) : 0, off = b.ratio && b.nominal ? c.abs(b.ratio) / c.abs(b.nominal) : 1;
    if (!angle.has(to)) { angle.set(to, angle.get(at) + (forward ? shift : -shift)); size.set(to, size.get(at) * (forward ? off : 1 / off)); queue.push(to); }
  }
  for (const b of input.buses) if (b.type !== 'slack') b.initial = { value: c.fromPolar(b.type === 'pv' ? b.vm.value : b.Vbase * size.get(b.id), angle.get(b.id)), unit: 'Vline' };
}
