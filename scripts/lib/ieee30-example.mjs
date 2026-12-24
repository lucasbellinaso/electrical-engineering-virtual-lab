// Gerador do exemplo "IEEE 30 barras com geração distribuída e faltas" (experiments/fast-sim/examples/ieee30-gd-faltas.evlm, docs/SEP-IEEE30.md).
// Dados: scripts/lib/ieee30-data.mjs. Daqui saem a netlist (`elements`), a disposição do desenho (barras verticais, taps e fios) e o texto EVLM (`exampleText`).
// Os fios entre cada pino e a derivação da barra são roteados pelo roteador do editor ao abrir o texto; `node scripts/build-ieee30-example.mjs` grava o texto já com as vias.
import {portsOf} from '../../assets/js/editor/document.js';
import {createFastSimRegistry} from '../../assets/js/fastsim/submodel.js';
import {BUS, GEN, BR, SBASE} from './ieee30-data.mjs';
export {BUS, GEN, BR};
export const SB = SBASE, W = 2 * Math.PI * 60;
const kv = (b) => (b === 9 || b === 11 || b === 13 ? 11 : [1, 2, 3, 4, 5, 6, 7, 8, 28].includes(b) ? 132 : 33);
export const VBUS = (b) => kv(b) * 1e3;
export const g = (x) => Number(x.toPrecision(7)).toString();
const TRAFOS = [[6, 9], [6, 10], [9, 10], [4, 12], [12, 13], [28, 27]];
/** @returns {{id,type,ports,params,role,buses}[]} ports: pin -> net */
export function elements(o = {}) {
  const out = [], add = (id, type, ports, params, role, extra = {}) => out.push({id, type, ports, params, role, buses: Object.values(ports).filter((n) => /^b\d+$/.test(n)).map((n) => +n.slice(1)), ...extra});
  const chg = new Map();
  BR.forEach((r) => {
    const [f, t, rr, xx, bb] = r;
    if (TRAFOS.some(([a, b]) => a === f && b === t) || (f === 9 && t === 11)) return;
    const Zb = VBUS(f) ** 2 / SB;
    add(`LN${f}_${t}`, 'line', {P: `b${f}`, Q: `b${t}`}, {lineModel: 'impedance', view: 'uni', R1t: g(rr * Zb), X1t: g(xx * Zb), fX: 60}, 'line');
    if (bb) { chg.set(f, (chg.get(f) ?? 0) + bb / 2); chg.set(t, (chg.get(t) ?? 0) + bb / 2); }
  });
  for (const [f, t] of TRAFOS) {
    const r = BR.find((x) => x[0] === f && x[1] === t), tau = r[5] || 1, Zb = VBUS(t) ** 2 / SB, k = o.z1 ?? 1e-3;
    add(`TR${f}_${t}`, 'transformer3ph', {H: `b${f}`, X: `b${t}`}, {view: 'uni', grounding1: 'solid', grounding2: 'solid', n1: 1, n2: (VBUS(t) / VBUS(f)).toPrecision(14).replace(/0+$/, ''), r1: 0, ll1: g(k * r[3] * VBUS(f) ** 2 / SB / W), r2: 0, ll2: g((1 - k) * r[3] * Zb / W), lm: 0, rpar: 0, tap: g(1 / tau)}, 'trafo');
  }
  { const r = BR.find((x) => x[0] === 9 && x[1] === 11), Zb = 11e3 ** 2 / SB; add('LN9_11', 'line', {P: 'b9', Q: 'b11'}, {lineModel: 'impedance', view: 'uni', R1t: 0, X1t: g(r[3] * Zb), fX: 60}, 'line'); }
  for (const [b, q] of chg) add(`CH${b}`, 'capacitor3ph', {P: `b${b}`}, {view: 'uni', input: 'power', Qn: g(q * SB), Vn: VBUS(b), fnom: 60}, 'shunt');
  for (const r of BUS) if (r[5]) add(`SH${r[0]}`, 'capacitor3ph', {P: `b${r[0]}`}, {view: 'uni', input: 'power', Qn: g(r[5] * 1e6), Vn: VBUS(r[0]), fnom: 60}, 'shunt');
  for (const r of BUS) if (r[2] || r[3]) add(`LD${r[0]}`, 'cpl_ac3', {S: `b${r[0]}`}, {view: 'uni', P: g(r[2] * 1e6), Q: g(r[3] * 1e6), Imax: 1e4, Vn: VBUS(r[0]), angle: 'int'}, 'load');
  const dispatch = o.dispatch ?? {};   // bus -> MW override
  GEN.forEach((r, i) => {
    const b = r[0], V = VBUS(b), P = (dispatch[b] ?? r[1]) * 1e6;
    if (i === 0) add(`EQ${b}`, 'equivalent_grid', {S: `b${b}`}, {grounding: 'solid', view: 'uni', Vn: V, Scc: o.Scc ?? 600e6, xr: 10, flowBus: 'slack', Vset: r[5]}, 'slack');
    else {
      const S = {2: 60e6, 5: 50e6, 8: 50e6, 11: 30e6, 13: 30e6}[b], Zb = V * V / S, Lb = Zb / W, Ld = 1.6 * Lb, Lq = 1.5 * Lb, Lf = 1.7 * Lb, Ldp = 0.3 * Lb, Maf = Math.sqrt((Ld - Ldp) * Lf / 1.5), Rs = (o.rs ?? 0.002) * Zb;
      add(`GS${b}`, 'wfsm', {S: `b${b}`, shaft: `sh${b}`, f: `fd${b}`, fn: 'gnd'}, {view: 'uni', Rs: g(Rs), Ls: g(Ld), Ld: g(Ld), Lq: g(Lq), Maf: g(Maf), Rf: g(0.3 * Zb), Lf: g(Lf), p: 2, flowPm: -P, flowExc: 'voltage', flowV: g(r[5] * V), flowQmin: g(r[4] * 1e6), flowQmax: g(r[3] * 1e6)}, 'gen');
      add(`JG${b}`, 'inertia', {p: `sh${b}`}, {J: 1e3}, 'aux', {host: `GS${b}`});
      add(`IF${b}`, 'idc', {p: 'gnd', n: `fd${b}`}, {I: 100}, 'aux', {host: `GS${b}`});
    }
  });
  for (const [b, p] of Object.entries(o.dg ?? {})) add(`DG${b}`, 'cpl_ac3', {S: `b${b}`}, {view: 'uni', pdir: 'gen', P: p, Q: 0, Imax: 1e4, Vn: VBUS(+b), angle: 'int'}, 'dg');
  for (const b of o.faults ?? []) add(`FLT${b}`, 'fault', {F: `b${b}`}, {view: 'uni', grounding: 'solid', faultType: 'abc', Rf: 0.001, Rg: 0.001, ...(o.faultOn && !o.faultOn.includes(b) ? {disabled: true} : {})}, 'fault');
  return out;
}
const fmt = (v) => (typeof v === 'string' && !/^[-+0-9.e]+$/i.test(v) && !/^[A-Za-z_]\w*$/.test(v) ? `'${v}'` : String(v));
export const line = (e) => `    ${e.id} = ${e.type}(${[...Object.entries(e.ports).map(([k, v]) => `${k}=${v}`), ...Object.entries(e.params).map(([k, v]) => `${k}=${fmt(v)}`)].join(', ')})`;

/** Posição (x, y) do centro de cada barra no desenho, em px; as colunas seguem, em linhas gerais, o diagrama clássico do sistema nos artigos. */
const POS0 = {
  1: [200, 700], 2: [600, 260], 3: [600, 1020], 4: [1000, 760], 5: [1000, 200], 7: [1400, 200], 6: [1800, 520],
  8: [2200, 20], 28: [2600, 650], 9: [2200, 1000], 11: [1800, 1320], 10: [2600, 1150], 12: [1400, 1150], 13: [1000, 1400],
  14: [1800, 1600], 15: [2200, 1700], 16: [1800, 1950], 17: [2200, 1950], 18: [2600, 1750], 19: [3000, 1750], 20: [3300, 1450],
  21: [3000, 1100], 22: [3400, 1100], 23: [2600, 2100], 24: [3660, 1600], 25: [3900, 1500], 26: [4350, 1650], 27: [4300, 1000],
  29: [4700, 650], 30: [4900, 1000],
};

const reg = createFastSimRegistry();
const comp = (id, type, x, y, params = {}, o = {}) => ({id, type, domainId: reg.getType(type).domainId, position: {x, y}, rotation: 0, mirror: false, ...o, params: {...Object.fromEntries(Object.entries(reg.getType(type).params).map(([k, p]) => [k, p.default])), ...params}});
const portAt = (c, id) => portsOf(reg, c).find((p) => p.id === id).position;
const POS = Object.fromEntries(Object.entries(POS0).map(([k, [x, y]]) => [k, [Math.round(x * 1.3), y]]));
export function build(opts) {
  const els = elements(opts);
  const conns = new Map(BUS.map((b) => [b[0], []]));   // bus -> [{el, pin, other:(x,y)}]
  const ofType = (e) => e;
  // side of each connection: toward the other end of a branch; injections: the side with fewer connections
  const branches = els.filter((e) => e.role === 'line' || e.role === 'trafo'), inj = els.filter((e) => ['shunt', 'load', 'slack', 'gen', 'dg', 'fault'].includes(e.role));
  for (const e of branches) { const [pa, pb] = Object.keys(e.ports); const a = +e.ports[pa].slice(1), b = +e.ports[pb].slice(1); conns.get(a).push({e, pin: pa, to: b}); conns.get(b).push({e, pin: pb, to: a}); }
  for (const b of conns.keys()) for (const c of conns.get(b)) c.side = POS[c.to][0] > POS[b][0] ? 'R' : POS[c.to][0] < POS[b][0] ? 'L' : 'R';
  for (const e of inj) { const b = +Object.values(e.ports)[0].slice(1); const L = conns.get(b).filter((c) => c.side === 'L' && !c.inj).length, Rr = conns.get(b).filter((c) => c.side === 'R' && !c.inj).length; conns.get(b).push({e, pin: Object.keys(e.ports)[0], inj: true, side: opts.injSide?.[b] ?? (L < Rr ? 'L' : L > Rr ? 'R' : (e.role === 'gen' || e.role === 'slack' ? 'L' : 'R'))}); }
  // bars
  const bars = {};
  for (const [b, list] of conns) {
    const hasGen = list.some((c) => c.inj && ['gen'].includes(c.e.role)), PITCH = hasGen ? 150 : 110, rows = Math.max(1, list.filter((c) => c.side === 'L').length, list.filter((c) => c.side === 'R').length), H = rows * PITCH;
    bars[b] = {pitch: PITCH, rows, H, x: POS[b][0], y: POS[b][1] - H / 2 + 0, id: `BB${b}`};
    for (const side of ['L', 'R']) {
      const RANK = {gen: -2e4, slack: -2e4, dg: 1e4, load: 1.1e4, shunt: 1.2e4, fault: 1.3e4}, key = (p) => (p.inj ? POS[b][1] + RANK[p.e.role] : POS[p.to][1]), mine = list.filter((c) => c.side === side).sort((p, q) => key(p) - key(q));
      mine.forEach((c, i) => { c.row = i; });
    }
  }
  const bar = (b) => comp(bars[b].id, 'busbar', bars[b].x, bars[b].y, {taps: bars[b].rows * 2, pitch: bars[b].pitch, conductors: 'ABC'}, {rotation: 90});
  const barComps = Object.fromEntries(Object.keys(bars).map((b) => [b, bar(b)]));
  const tapPos = (b, side, row) => { const bc = barComps[b], n = row * 2 + (side === 'R' ? 1 : 2); return {pos: portAt(bc, 'T' + n), tap: 'T' + n}; };
  const placed = new Map(), wires = [], comps = [], grounds = [];
  const put = (c) => { comps.push(c); placed.set(c.id, c); return c; };
  // branches: placed between the two taps
  for (const e of branches) {
    const [pa, pb] = Object.keys(e.ports), A = +e.ports[pa].slice(1), B = +e.ports[pb].slice(1);
    const ca = conns.get(A).find((c) => c.e === e), cb = conns.get(B).find((c) => c.e === e);
    const ta = tapPos(A, ca.side, ca.row), tb = tapPos(B, cb.side, cb.row);
    const leftIsA = ta.pos.x < tb.pos.x, left = leftIsA ? ta : tb, right = leftIsA ? tb : ta, leftPin = leftIsA ? pa : pb;
    const c = comp(e.id, e.type, 0, 0, e.params);
    const lp = portAt(c, leftPin), rp = portAt(c, leftPin === pa ? pb : pa);
    c.mirror = false;
    const w = rp.x - lp.x, mx = (left.pos.x + right.pos.x) / 2 - w / 2 - lp.x;
    const hit = (x) => Object.values(bars).some((q) => x + w + 20 > q.x - 60 && x - 20 < q.x + 20 && left.pos.y - lp.y + 120 > q.y && left.pos.y - lp.y - 40 < q.y + q.H);
    let px = Math.round(mx / 10) * 10;
    if (hit(px)) for (const alt of [left.pos.x + 90, right.pos.x - 90 - w, left.pos.x + 160, right.pos.x - 160 - w]) if (!hit(Math.round(alt / 10) * 10)) { px = Math.round(alt / 10) * 10; break; }
    c.position = {x: px, y: Math.round((left.pos.y - lp.y) / 10) * 10};
    // transformer H must be on the pin side that its bus is
    put(c); wires.push([e.id, pa, bars[A].id, ta.tap], [e.id, pb, bars[B].id, tb.tap]);
  }
  // injections beside the bar
  for (const b of conns.keys()) for (const cn of conns.get(b).filter((c) => c.inj)) {
    const e = cn.e, t = tapPos(b, cn.side, cn.row), c = comp(e.id, e.type, 0, 0, e.params), p = portAt(c, cn.pin);
    if (cn.side === 'R') c.mirror = true;
    const p2 = portAt(c, cn.pin), dx = cn.side === 'R' ? 160 : -160;
    c.position = {x: Math.round((t.pos.x + dx - p2.x) / 10) * 10, y: Math.round((t.pos.y - p2.y) / 10) * 10};
    put(c); wires.push([e.id, cn.pin, bars[b].id, t.tap]);
  }
  // generator auxiliaries and grounds
  for (const e of els.filter((x) => x.role === 'aux')) {
    const host = placed.get(e.host), hp = host.position, c = comp(e.id, e.type, 0, 0, e.params);
    const dx = host.mirror ? -200 : 200; // beyond the shaft
    if (e.type === 'inertia') { c.position = {x: hp.x + (host.mirror ? -150 : 130), y: hp.y - 70}; put(c); wires.push([e.host, 'shaft', e.id, 'p']); }
    else { c.position = {x: hp.x + (host.mirror ? -10 : 10), y: hp.y - 150}; put(c); wires.push([e.id, 'n', e.host, 'f']); }
  }
  return {els, comps, barComps, bars, wires, conns};
}

const fixed = (n) => Math.round(n / 10) * 10;
export function emit(opts) {
  const r = build(opts), {els, comps} = r;
  const grounds = [], extraWires = [];
  // pinos em gnd: wfsm.fn and idc.p
  const gndPins = [];
  for (const e of els) for (const [pin, net] of Object.entries(e.ports)) if (net === 'gnd') gndPins.push([e.id, pin]);
  for (const [id, pin] of gndPins) {
    const c = comps.find((x) => x.id === id), pp = portAt(c, pin), gid = `GN${grounds.length + 1}`, gc = comp(gid, 'ground', 0, 0), gp = portAt(gc, 'p');
    const aux = id.startsWith('IF');   // wfsm: pinos do campo no alto -> terra acima; fonte de campo: terra ao lado
    gc.position = {x: pp.x + (aux ? -70 : 0) - gp.x, y: pp.y + (aux ? 30 : -70) - gp.y};
    gc.position = {x: fixed(gc.position.x), y: fixed(gc.position.y)};
    grounds.push(gc); extraWires.push([id, pin, gid, 'p']);
  }
  return {...r, grounds, extraWires};
}
export function text(opts, meta) {
  const r = emit(opts), {els, comps, bars, wires, grounds, extraWires} = r;
  const L = [];
  L.push('evlm 1', ...(meta.comment ?? []).map((c) => `% ${c}`), `model ${meta.name}`);
  L.push(`  title = text(en='${meta.title.en}', pt_BR='${meta.title.pt}', es='${meta.title.es}')`);
  L.push(`  description = text(en='${meta.desc.en}', pt_BR='${meta.desc.pt}', es='${meta.desc.es}')`);
  if (meta.references) L.push(`  references = works(${meta.references.map((r) => `'${r}'`).join(', ')})`);
  if (meta.parameters) L.push('  parameters', ...meta.parameters.map((p) => `    ${p}`), '  end');
  if (meta.scenarios) L.push('  scenarios', ...meta.scenarios.map((x) => `    ${x}`), '  end');
  L.push('  netlist', ...els.map(line), ...grounds.map((g) => `    ${g.id} = ground(p=gnd)`), '  end');
  L.push(`  simulation = transient(tStop=0.1, dt=0.0001, decimation=1)`);
  L.push('  layout', ...[...comps, ...grounds].map((c) => `    ${c.id} = place(x=${c.position.x}, y=${c.position.y}${c.rotation ? `, rot=${c.rotation}` : ''}${c.mirror ? ', mirror=true' : ''})`), '  end');
  L.push('  wires');
  for (const b of Object.values(bars)) L.push(`    ${b.id} = busbar(taps=${b.rows * 2}, pitch=${b.pitch}, x=${b.x}, y=${b.y}, rot=90)`);
  [...wires, ...extraWires].forEach((w, i) => L.push(`    W${i + 1} = wire(${w[0]}.${w[1]}, ${w[2]}.${w[3]})`));
  L.push('  end');
  const members = [...els.map((e) => e.id), ...grounds.map((g) => g.id), ...Object.values(bars).map((b) => b.id)];
  const xs = [...comps, ...grounds].map((c) => c.position.x), ys = [...comps, ...grounds].map((c) => c.position.y);
  const x0 = Math.min(...xs, ...Object.values(bars).map((b) => b.x)) - 120, y0 = Math.min(...ys, ...Object.values(bars).map((b) => b.y)) - 140, x1 = Math.max(...xs, ...Object.values(bars).map((b) => b.x)) + 400, y1 = Math.max(...ys, ...Object.values(bars).map((b) => b.y + b.H)) + 200;
  L.push('  drawings', `    SEP1 = sep_region(label='${meta.label}', width=${fixed(x1 - x0)}, height=${fixed(y1 - y0)}, representation=abc, S_base=100000000, V_base=132000, anchor='EQ1.S', ${meta.regionExtra ?? ''}members=[${members.map((m) => `'${m}'`).join(', ')}], x=${fixed(x0)}, y=${fixed(y0)})`, '  end', 'end', '');
  return L.join('\n');
}

// ---- o exemplo --------------------------------------------------------------------------------------------------------------------------------------
/** Despacho do estudo de Chekembou et al. (Tabela I): barra 2 com 40 MW e as barras 5, 8, 11 e 13 com 10, 10, 12 e 12 MW; a barra 1 é a referência. */
export const DISPATCH = Object.freeze({5: 10, 8: 10, 11: 12, 13: 12});
export const FAULT_BUSES = Object.freeze([2, 4, 5, 8, 12, 18]);
export const DG = Object.freeze({12: 'P_gd12', 18: 'P_gd18'});
const NAME = {
  title: {en: 'IEEE 30-bus system with distributed generation and faults (SEP region)', pt: 'Sistema IEEE de 30 barras com geração distribuída e faltas (Região SEP)', es: 'Sistema IEEE de 30 barras con generación distribuida y fallas (Región SEP)'},
  desc: {
    en: 'The classic IEEE 30-bus test system drawn as a one-line diagram in a SEP region: 41 branches (6 transformers with taps), 21 loads, shunt capacitors, a reference source at bus 1 and synchronous machines at buses 2, 5, 8, 11 and 13 that hold the bus voltage. Two distributed generators (constant-power sources, as inverters with fixed current in a fault) feed buses 12 and 18, and six three-phase bolted faults are drawn at buses 2, 4, 5, 8, 12 and 18. The region runs the Short-circuit analysis: with no fault it gives the power flow, and a scenario turns on one fault at a time (the others are out of the simulation). Choose Power flow in the region analysis to see only the flow. This is an adaptation for teaching, not a reproduction of a paper. Network data: IEEE 30-bus test case of the University of Washington archive, as converted by MATPOWER (BSD license). Dispatch and fault buses follow Chekembou et al., Engineering, Technology and Applied Science Research 16(2), 2026, doi 10.48084/etasr.17081 (open access, CC BY 4.0); the paper uses a 50 MW photovoltaic unit in PSAT, here the distributed generation is 10 MW at bus 12 and 6 MW at bus 18. Simplifications: zero-sequence impedance equal to the positive one, illustrative machine data (transient reactance 0.3 pu, no dynamics), bus 9 taken as 11 kV. Checks against an independent solver: docs/SEP-IEEE30.md.',
    pt: 'O sistema de teste clássico IEEE de 30 barras, desenhado como diagrama unifilar numa região SEP: 41 ramos (6 transformadores com taps), 21 cargas, bancos de capacitores, uma fonte de referência na barra 1 e máquinas síncronas nas barras 2, 5, 8, 11 e 13 que mantêm a tensão da barra. Duas gerações distribuídas (fontes de potência constante, como inversores de corrente fixa na falta) alimentam as barras 12 e 18, e seis faltas trifásicas francas estão desenhadas nas barras 2, 4, 5, 8, 12 e 18. A região roda a análise de Curto-circuito: sem falta ela dá o fluxo de potência, e um cenário liga uma falta de cada vez (as outras ficam fora da simulação). Escolha Fluxo de potência na análise da região para ver só o fluxo. É uma adaptação didática, não a reprodução de um artigo. Dados da rede: caso IEEE de 30 barras do arquivo da Universidade de Washington, na conversão do MATPOWER (licença BSD). O despacho e as barras de falta seguem Chekembou et al., Engineering, Technology and Applied Science Research 16(2), 2026, doi 10.48084/etasr.17081 (acesso aberto, CC BY 4.0); o artigo usa uma usina fotovoltaica de 50 MW no PSAT, aqui a geração distribuída é de 10 MW na barra 12 e 6 MW na barra 18. Simplificações: impedância de sequência zero igual à positiva, dados de máquina ilustrativos (reatância transitória de 0,3 pu, sem dinâmica), barra 9 tomada como 11 kV. Conferências com um solucionador independente: docs/SEP-IEEE30.md.',
    es: 'El sistema de prueba clásico IEEE de 30 barras, dibujado como diagrama unifilar en una región SEP: 41 ramas (6 transformadores con taps), 21 cargas, bancos de condensadores, una fuente de referencia en la barra 1 y máquinas síncronas en las barras 2, 5, 8, 11 y 13 que mantienen la tensión de la barra. Dos generaciones distribuidas (fuentes de potencia constante, como inversores de corriente fija en la falla) alimentan las barras 12 y 18, y hay seis fallas trifásicas francas dibujadas en las barras 2, 4, 5, 8, 12 y 18. La región ejecuta el análisis de Cortocircuito: sin falla da el flujo de potencia, y un escenario enciende una falla cada vez (las demás quedan fuera de la simulación). Elija Flujo de potencia en el análisis de la región para ver solo el flujo. Es una adaptación didáctica, no la reproducción de un artículo. Datos de la red: caso IEEE de 30 barras del archivo de la Universidad de Washington, en la conversión de MATPOWER (licencia BSD). El despacho y las barras de falla siguen a Chekembou et al., Engineering, Technology and Applied Science Research 16(2), 2026, doi 10.48084/etasr.17081 (acceso abierto, CC BY 4.0); el artículo usa una planta fotovoltaica de 50 MW en PSAT, aquí la generación distribuida es de 10 MW en la barra 12 y 6 MW en la barra 18. Simplificaciones: impedancia de secuencia cero igual a la positiva, datos de máquina ilustrativos (reactancia transitoria de 0,3 pu, sin dinámica), barra 9 tomada como 11 kV. Comprobaciones con un solucionador independiente: docs/SEP-IEEE30.md.',
  },
};
/** Texto EVLM do exemplo. */
export function exampleText() {
  const sc = [
    `sem_falta = scenario(label='Fluxo de potência, sem falta', values={P_gd12: 10e6, P_gd18: 6e6}, disabled=[${FAULT_BUSES.map((b) => `'FLT${b}'`).join(', ')}])`,
    `sem_gd = scenario(label='Fluxo de potência, sem geração distribuída', values={P_gd12: 0, P_gd18: 0}, disabled=[${FAULT_BUSES.map((b) => `'FLT${b}'`).join(', ')}])`,
    ...FAULT_BUSES.map((b) => `falta${b} = scenario(label='Falta trifásica na barra ${b}, com GD', values={P_gd12: 10e6, P_gd18: 6e6}, disabled=[${FAULT_BUSES.filter((x) => x !== b).map((x) => `'FLT${x}'`).join(', ')}])`),
    `falta12_sem_gd = scenario(label='Falta trifásica na barra 12, sem GD', values={P_gd12: 0, P_gd18: 0}, disabled=[${FAULT_BUSES.filter((x) => x !== 12).map((x) => `'FLT${x}'`).join(', ')}])`,
  ];
  return text({dispatch: DISPATCH, dg: DG, rs: undefined, faults: FAULT_BUSES, faultOn: [12]}, {
    name: 'ieee30_gd_faltas', label: 'IEEE 30 barras', comment: ['EEVL FastSim: sistema IEEE de 30 barras com geração distribuída e faltas, na Região SEP (docs/SEP-IEEE30.md).', 'Gerado por scripts/build-ieee30-example.mjs.'],
    title: NAME.title, desc: NAME.desc,
    references: ['CHEKEMBOU, M. S. et al. An Analysis of the Effect of Fault Location on the Transient Stability of a PV-Integrated IEEE 30 Bus System with FACTS Devices. Engineering, Technology & Applied Science Research, v. 16, n. 2, 2026. DOI: 10.48084/etasr.17081 (CC BY 4.0). Exemplo adaptado, não reproduz os resultados do artigo.', 'ZIMMERMAN, R. D.; MURILLO-SÁNCHEZ, C. E.; THOMAS, R. J. MATPOWER: Steady-State Operations, Planning and Analysis Tools for Power Systems Research and Education. IEEE Trans. Power Systems, v. 26, n. 1, 2011. DOI: 10.1109/TPWRS.2010.2051168 (dados do caso IEEE de 30 barras).'],
    parameters: ["P_gd12 = param(10e6, unit='W', label='geração distribuída na barra 12', open=true)", "P_gd18 = param(6e6, unit='W', label='geração distribuída na barra 18', open=true)"],
    scenarios: sc, regionExtra: "analysis='short-circuit', show_flow=true, ",
  });
}
