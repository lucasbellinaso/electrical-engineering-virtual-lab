// Gerador dos dois exemplos irmãos "Máquina síncrona, rede forte e falta: EMT trifásico" e "... fasorial RMS" (docs/SEP-EMT-VS-RMS.md).
// O mesmo circuito (rede de 13,8 kV, duas linhas em paralelo, máquina síncrona de 3 MW, falta trifásica de 60 ms e abertura de uma linha) em dois modos da Região SEP.
// A EMT leva a fonte de campo e o torque no eixo; a RMS não aceita componentes de fora da região (usa a excitação e a potência do fluxo de potência), por isso são dois arquivos.
import {portsOf} from '../../assets/js/editor/document.js';
import {createFastSimRegistry} from '../../assets/js/fastsim/submodel.js';
export const W = 2 * Math.PI * 60, P0 = 3e6;
/** Máquina típica (Xq = Xd): Rs 0,01 Ω, Ld = Lq = 8 mH, Maf 0,05 H, campo Rf 2 Ω / Lf 1 H, 4 polos, J 3000 kg·m². */
export const WF = {Rs: 0.01, Ls: 0.008, Ld: 0.008, Lq: 0.008, Maf: 0.05, Rf: 2, Lf: 1, p: 2, J: 3000, B: 0};
export const VF = 1185.05;   // tensão de campo (V) que dá 13,8 kV no terminal na EMT (secante de scripts/emt-vs-rms/run2.mjs)
const reg = createFastSimRegistry();
const comp = (id, type, x, y, params = {}, o = {}) => ({id, type, domainId: reg.getType(type).domainId, position: {x, y}, rotation: 0, mirror: false, ...o, params: {...Object.fromEntries(Object.entries(reg.getType(type).params).map(([k, v]) => [k, v.default])), ...('view' in reg.getType(type).params ? {view: 'uni'} : {}), ...params}});
const portAt = (c, id) => portsOf(reg, c).find((p) => p.id === id).position;
const fmt = (v) => (typeof v === 'string' && !/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(v) && !/^[A-Za-z_]\w*$/.test(v) ? `'${v}'` : String(v));
const rnd = (n) => Math.round(n / 10) * 10;
const LINE = {lineModel: 'series', len: 10, R1: 0.1, L1: 0.0012, R0: 0.3, L0: 0.003};
const FAULT = {faultType: 'abc', grounding: 'solid', Rf: 2, Rg: 0.01, control: 'time', t_on: 0.2, t_off: 0.26};
/** Netlist: [id, type, ports, params]. */
export function netlist(emt) {
  const e = [
    ['EQ1', 'equivalent_grid', {S: 'b1'}, {grounding: 'solid', Vn: 13800, Scc: 500e6, xr: 10, flowBus: 'emf', Vset: 1}],
    ['LA', 'line', {P: 'b1', Q: 'b2'}, LINE],
    ['LB', 'line', {P: 'b1', Q: 'y'}, LINE],
    ['SW', 'switch', {P: 'y', Q: 'b2'}, {poles: '3', symbolStyle: 'timed', opening: 'zero', contact0: 'closed', tFlip: 'T_abre'}],
    ['F1', 'fault', {F: 'b2'}, FAULT],
    ['M', 'wfsm', {S: 'b2', shaft: 'sh', f: 'fd', fn: 'gnd'}, {...WF, flowPm: -P0, flowExc: 'voltage', flowV: 13800}],
  ];
  if (!emt) e.push(['JG', 'inertia', {p: 'sh'}, {J: 0.001}], ['IF1', 'idc', {p: 'gnd', n: 'fd'}, {I: 100}]);   // só fecham os pinos: a RMS usa o J da máquina e a excitação do fluxo de potência
  if (emt) e.push(['VF1', 'vdc', {p: 'fd', n: 'gnd'}, {V: VF}], ['TQ', 'constant', {y: 'tq'}, {value: +(P0 / (W / 2)).toPrecision(8)}], ['SH', 'shaft_torque', {p: 'sh2', u: 'tq'}, {gain: 1}],
    // medição com os nomes que a RMS registra: M.speed = ω/ωs − 1 (pu) e M.d_delta = ∫ ω₀·(ω/ωs − 1) dt (rad), a variação do ângulo do rotor desde o regime
    ['SPM', 'speed_meter', {p: 'sh', p2: 'sh2', w: 'wm'}, {}], ['KW', 'gain', {u: 'wm', y: 'wpu'}, {K: +(1 / (W / 2)).toPrecision(8)}], ['C1', 'constant', {y: 'one'}, {value: 1}],
    ['SUM', 'sum', {u1: 'wpu', u2: 'one', y: 'spd'}, {signs: '+-'}], ['PSP', 'probe', {u: 'spd'}, {name: 'M.speed'}],
    ['KD', 'gain', {u: 'spd', y: 'dw'}, {K: +W.toPrecision(8)}], ['INT', 'integrator', {u: 'dw', y: 'dd'}, {ki: 1, x0: 0}], ['PDD', 'probe', {u: 'dd'}, {name: 'M.d_delta'}]);
  return e;
}
export function build(emt) {
  const els = netlist(emt), C = {}, wires = [], put = (c) => (C[c.id] = c);
  const bar = (id, x, y) => put(comp(id, 'busbar', x, y, {length: 200, conductors: 'ABC'}, {rotation: 90}));
  const BB1 = bar('BB1', 460, 130), BB2 = bar('BB2', 1160, 130);
  const tap = (b, n) => { const p = portAt(b, `U${(20 + 160 * ((n - 1) >> 1)) / 10}${n % 2 ? 't' : 'b'}`); return {x: p.x, y: p.y}; };   // coordenada absoluta do pino da barra
  for (const [id, type, , params] of els) put(comp(id, type, 0, 0, params));
  const at = (id, pin, x, y) => { const p = portAt(C[id], pin); C[id].position = {x: rnd(x - p.x), y: rnd(y - p.y)}; };
  const mid = (id, pa, pb, x, y) => { const a = portAt(C[id], pa), b = portAt(C[id], pb); C[id].position = {x: rnd(x - (a.x + b.x) / 2), y: rnd(y - a.y)}; };   // centra o componente entre dois x
  // barra 1: rede à esquerda (T2), linha A na linha 0 à direita (T1), linha B na linha 1 à direita (T3); barra 2: T2 e T4 à esquerda, T1 (máquina) e T3 (falta) à direita
  const t1 = tap(BB1, 1), t2 = tap(BB1, 2), t3 = tap(BB1, 3), s1 = tap(BB2, 2), s2 = tap(BB2, 4), r1 = tap(BB2, 1), r3 = tap(BB2, 3);
  at('EQ1', 'S', t2.x - 120, t2.y);
  mid('LA', 'P', 'Q', (t1.x + s1.x) / 2, t1.y);
  mid('LB', 'P', 'Q', t3.x + (s2.x - t3.x) / 3, t3.y);
  mid('SW', 'P', 'Q', t3.x + 2 * (s2.x - t3.x) / 3, t3.y);
  C.M.rotation = 180; C.M.mirror = true;   // os pinos do campo (f, fn) ficam embaixo: a fonte de campo e os terras pendem da máquina (docs/SEP-DESENHO-UNIFILAR.md)
  at('M', 'S', r1.x + 120, r1.y);
  at('F1', 'F', r3.x + 120, r3.y);
  wires.push(['EQ1', 'S', 'BB1', 'T2'], ['LA', 'P', 'BB1', 'T1'], ['LA', 'Q', 'BB2', 'T2'], ['LB', 'P', 'BB1', 'T3'], ['LB', 'Q', 'SW', 'P'], ['SW', 'Q', 'BB2', 'T4'], ['M', 'S', 'BB2', 'T1'], ['F1', 'F', 'BB2', 'T3']);
  const grounds = [], gw = [];
  const gnd = (id, pin, dx, dy) => { const p = portAt(C[id], pin), g = comp('GN' + (grounds.length + 1), 'ground', 0, 0), gp = portAt(g, 'p'); g.position = {x: rnd(p.x + dx - gp.x), y: rnd(p.y + dy - gp.y)}; grounds.push(g); gw.push([id, pin, g.id, 'p']); };
  const mf = portAt(C.M, 'f'), msh = portAt(C.M, 'shaft');
  if (!emt) {
    at('JG', 'p', msh.x + 60, msh.y - 70); wires.push(['M', 'shaft', 'JG', 'p']);
    at('IF1', 'n', mf.x - 20, mf.y + 30); wires.push(['IF1', 'n', 'M', 'f', [[mf.x, mf.y + 30]]]); gnd('IF1', 'p', -20, 30); gnd('M', 'fn', 0, 50);
  } else {
    at('SPM', 'p', msh.x + 60, msh.y); C.SPM.mirror = false;
    C.SH.mirror = true; at('SH', 'p', portAt(C.SPM, 'p2').x + 130, msh.y);
    at('TQ', 'y', portAt(C.SH, 'u').x + 120, portAt(C.SH, 'u').y - 80);
    wires.push(['M', 'shaft', 'SPM', 'p'], ['SPM', 'p2', 'SH', 'p'], ['TQ', 'y', 'SH', 'u']);
    // cadeia de medição abaixo da falta, da esquerda para a direita
    const y0 = r3.y + 170, x0 = r3.x + 120, step = 130;
    at('KW', 'u', x0, y0 + 20); at('C1', 'y', x0 + step + 40, y0 + 90); at('SUM', 'u1', x0 + 2 * step, y0 + 20); at('PSP', 'u', x0 + 3 * step, y0 - 40);
    at('KD', 'u', x0 + 3 * step, y0 + 40); at('INT', 'u', x0 + 4 * step, y0 + 40); at('PDD', 'u', x0 + 5 * step, y0 + 40);
    wires.push(['SPM', 'w', 'KW', 'u'], ['KW', 'y', 'SUM', 'u1'], ['C1', 'y', 'SUM', 'u2'], ['SUM', 'y', 'PSP', 'u'], ['SUM', 'y', 'KD', 'u'], ['KD', 'y', 'INT', 'u'], ['INT', 'y', 'PDD', 'u']);
    C.VF1.mirror = true; at('VF1', 'p', mf.x - 20, mf.y + 30); wires.push(['M', 'f', 'VF1', 'p', [[mf.x, mf.y + 30]]]); gnd('VF1', 'n', -20, 30); gnd('M', 'fn', 0, 50);
  }
  return {els, C, grounds, wires: [...wires, ...gw], bars: [BB1, BB2]};
}
function regionLine(mode, members, box) {
  const common = `label='${mode === 'emt' ? 'EMT trifásico' : 'RMS fasorial'}', width=${box.w}, height=${box.h}, mode=${mode}, drawing=uni, S_base=10000000, V_base=13800, anchor='EQ1.S'`;
  return `    SEP1 = sep_region(${common}${mode === 'rms' ? ", rms_sync_model=transient, rms_t_stop=2, rms_step=0.001" : ''}, members=[${members.map((m) => `'${m}'`).join(', ')}], x=${box.x}, y=${box.y})`;
}
export function text(emt, meta) {
  const {els, C, grounds, wires, bars} = build(emt), L = [];
  const d = (k) => meta.desc[k].replace(/'/g, "\\'");
  L.push('evlm 1', `% EEVL FastSim: ${meta.comment}`, `model ${meta.name}`);
  L.push(`  title = text(en='${meta.title.en}', pt_BR='${meta.title.pt}', es='${meta.title.es}')`);
  L.push(`  description = text(en='${d('en')}', pt_BR='${d('pt')}', es='${d('es')}')`);
  L.push('  parameters', "    T_abre = param(-1, unit='s', label='instante em que a linha B abre (−1: não abre)', open=true)", '  end');
  L.push('  scenarios', "    so_falta = scenario(label='Falta de 60 ms, as duas linhas ficam', values={T_abre: -1})", "    falta_abre_linha = scenario(label='Falta de 60 ms e a linha B abre ao eliminá-la', values={T_abre: 0.26})", '  end');
  L.push('  netlist', ...els.map(([id, type, ports, params]) => `    ${id} = ${type}(${[...Object.entries(ports).map(([k, v]) => `${k}=${v}`), ...Object.entries(params).map(([k, v]) => `${k}=${fmt(v)}`), ...(reg.getType(type).params.view ? ['view=uni'] : [])].join(', ')})`), ...grounds.map((g) => `    ${g.id} = ground(p=gnd)`), '  end');
  L.push(emt ? '  simulation = transient(tStop=2, dt=0.00005, decimation=20, steadyStart=true)' : '  simulation = transient(tStop=2, dt=0.001, decimation=1)');
  const all = [...Object.values(C), ...grounds];
  L.push('  layout', ...all.filter((c) => c.type !== 'busbar').map((c) => `    ${c.id} = place(x=${c.position.x}, y=${c.position.y}${c.rotation ? `, rot=${c.rotation}` : ''}${c.mirror ? ', mirror=true' : ''})`), '  end');
  L.push('  wires', ...bars.map((b) => `    ${b.id} = busbar(length=200, x=${b.position.x}, y=${b.position.y}, rot=90)`), ...wires.map((w, i) => `    W${i + 1} = wire(${w[0]}.${w[1]}, ${w[2]}.${w[3]}${w[4] ? `, via=[${w[4].map((q) => `${q[0]} ${q[1]}`).join('; ')}]` : ''})`), '  end');
  const xs = all.map((c) => c.position.x), ys = all.map((c) => c.position.y), x0 = Math.min(...xs) - 120, y0 = Math.min(...ys) - 160;
  const box = {x: rnd(x0), y: rnd(y0), w: rnd(Math.max(...xs) + 300 - x0), h: rnd(Math.max(...ys) + 260 - y0)};
  L.push('  drawings', regionLine(emt ? 'emt' : 'rms', [...Object.keys(C), ...grounds.map((g) => g.id)], box), '  end');
  L.push('end');
  return L.join('\n');
}
