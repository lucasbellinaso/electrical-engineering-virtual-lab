// Gerador dos dois exemplos irmãos "Motor de indução em afundamento de tensão": EMT trifásico e RMS fasorial (docs/SEP-VALIDACAO-RMS-EMT.md).
// O mesmo circuito (rede de 380 V e 2 MVA, linha de 1 km, motor de indução de 5 kW, falta trifásica) nos dois modos da Região SEP. A EMT leva o torque de carga no eixo e mede a velocidade
// com o nome M.speed que a RMS registra; a RMS usa a potência do fluxo e só precisa de um volante nominal para fechar o pino do eixo.
import {portsOf} from '../../assets/js/editor/document.js';
import {createFastSimRegistry} from '../../assets/js/fastsim/submodel.js';
export const W = 2 * Math.PI * 60, PM = 5000, TQ = 26.9566;   // TQ: torque que o fluxo pede na velocidade do ponto de partida (desvio de velocidade ω/ωs − 1 = −1,6%, escorregamento 1 − ω/ωs = +1,6% no motor)
export const IM = {Rs: 0.5, Rr: 0.4, Ls: 2e-3, Lr: 2e-3, Lm: 60e-3, p: 2, J: 1, B: 0};
const reg = createFastSimRegistry();
const comp = (id, type, x, y, params = {}, o = {}) => ({id, type, domainId: reg.getType(type).domainId, position: {x, y}, rotation: 0, mirror: false, ...o, params: {...Object.fromEntries(Object.entries(reg.getType(type).params).map(([k, v]) => [k, v.default])), ...('view' in reg.getType(type).params ? {view: 'uni'} : {}), ...params}});
const portAt = (c, id) => portsOf(reg, c).find((p) => p.id === id).position;
const fmt = (v) => (typeof v === 'string' && !/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(v) && !/^[A-Za-z_]\w*$/.test(v) ? `'${v}'` : String(v));
const rnd = (n) => Math.round(n / 10) * 10;
const LINE = {lineModel: 'series', len: 1, R1: 0.05, L1: 0.3e-3, R0: 0.15, L0: 0.9e-3};
export const SCEN = [['afundamento_curto', 'Afundamento curto: Rf 0,2 Ω por 0,1 s', 0.2, 0.3], ['afundamento_longo', 'Afundamento longo: Rf 0,05 Ω por 1 s, o motor reacelera', 0.05, 1.2], ['afundamento_longo_fundo', 'Afundamento profundo: Rf 0,02 Ω por 1,5 s', 0.02, 1.7]];
export function netlist(emt) {
  const e = [
    ['EQ1', 'equivalent_grid', {S: 'b1', Sn: 'gnd'}, {grounding: 'pin', Vn: 380, Scc: 2e6, xr: 5, z0z1: 2, flowBus: 'emf', Vset: 1}],
    ['GN1', 'ground', {p: 'gnd'}, {}],
    ['L1', 'line', {P: 'b1', Q: 'b2'}, LINE],
    ['F1', 'fault', {F: 'b2'}, {faultType: 'abc', grounding: 'solid', Rf: 'R_falta', Rg: 0.01, control: 'time', t_on: 0.2, t_off: 'T_fim'}],
    ['M', 'induction_motor', {S: 'b2', shaft: 'sh'}, emt ? IM : {...IM, flowPm: PM}],
  ];
  if (!emt) e.push(['JG', 'inertia', {p: 'sh'}, {J: 0.001}]);
  if (emt) e.push(['TQ', 'constant', {y: 'tq'}, {value: -TQ}], ['SH', 'shaft_torque', {p: 'sh2', u: 'tq'}, {gain: 1}],
    // M.speed = ω/ωs − 1 (pu), o nome e a unidade que a RMS registra
    ['SPM', 'speed_meter', {p: 'sh', p2: 'sh2', w: 'wm'}, {}], ['KW', 'gain', {u: 'wm', y: 'wpu'}, {K: +(1 / (W / IM.p)).toPrecision(8)}], ['C1', 'constant', {y: 'one'}, {value: 1}],
    ['SUM', 'sum', {u1: 'wpu', u2: 'one', y: 'spd'}, {signs: '+-'}], ['PSP', 'probe', {u: 'spd'}, {name: 'M.speed'}]);
  return e;
}
export function build(emt) {
  const els = netlist(emt), C = {}, wires = [], put = (c) => (C[c.id] = c);
  const BB1 = put(comp('BB1', 'busbar', 640, 130, {length: 200, conductors: 'ABC'}, {rotation: 90}));
  const PIN = {1: 'U2t', 2: 'U2b', 3: 'U18t', 4: 'U18b'};   // as derivações T1..T4 da forma antiga (passo 160): pino da barra no mesmo ponto
  const tap = (n) => { const p = portAt(BB1, PIN[n]); return {x: p.x, y: p.y}; };
  for (const [id, type, , params] of els) put(comp(id, type, 0, 0, params));
  const at = (id, pin, x, y) => { const p = portAt(C[id], pin); C[id].position = {x: rnd(x - p.x), y: rnd(y - p.y)}; };
  const mid = (id, pa, pb, x, y) => { const a = portAt(C[id], pa), b = portAt(C[id], pb); C[id].position = {x: rnd(x - (a.x + b.x) / 2), y: rnd(y - a.y)}; };
  const t1 = tap(1), t2 = tap(2), t3 = tap(3);
  at('EQ1', 'S', t2.x - 400, t2.y); { const n = portAt(C.EQ1, 'Sn'); at('GN1', 'p', n.x, n.y + 70); } mid('L1', 'P', 'Q', t2.x - 200, t2.y); at('M', 'S', t1.x + 120, t1.y); at('F1', 'F', t3.x + 120, t3.y);
  wires.push(['EQ1', 'Sn', 'GN1', 'p'], ['EQ1', 'S', 'L1', 'P'], ['L1', 'Q', 'BB1', PIN[2]], ['M', 'S', 'BB1', PIN[1]], ['F1', 'F', 'BB1', PIN[3]]);
  const msh = portAt(C.M, 'shaft');
  if (!emt) { at('JG', 'p', msh.x + 60, msh.y - 70); wires.push(['M', 'shaft', 'JG', 'p']); }
  else {
    at('SPM', 'p', msh.x + 60, msh.y); C.SH.mirror = true; at('SH', 'p', portAt(C.SPM, 'p2').x + 130, msh.y);
    at('TQ', 'y', portAt(C.SH, 'u').x + 120, portAt(C.SH, 'u').y - 80);
    wires.push(['M', 'shaft', 'SPM', 'p'], ['SPM', 'p2', 'SH', 'p'], ['TQ', 'y', 'SH', 'u']);
    const y0 = t3.y + 170, x0 = t3.x + 120, step = 130;
    at('KW', 'u', x0, y0 + 20); at('C1', 'y', x0 + step + 40, y0 + 90); at('SUM', 'u1', x0 + 2 * step, y0 + 20); at('PSP', 'u', x0 + 3 * step, y0 + 20);
    wires.push(['SPM', 'w', 'KW', 'u'], ['KW', 'y', 'SUM', 'u1'], ['C1', 'y', 'SUM', 'u2'], ['SUM', 'y', 'PSP', 'u']);
  }
  return {els, C, wires};
}
export function text(emt, meta) {
  const {els, C, wires} = build(emt), L = [], d = (k) => meta.desc[k].replace(/'/g, "\\'");
  L.push('evlm 1', `% EEVL FastSim: ${meta.comment}`, `model ${meta.name}`);
  L.push(`  title = text(en='${meta.title.en}', pt_BR='${meta.title.pt}', es='${meta.title.es}')`);
  L.push(`  description = text(en='${d('en')}', pt_BR='${d('pt')}', es='${d('es')}')`);
  L.push('  parameters', "    R_falta = param(0.2, unit='ohm', label='resistência da falta trifásica', open=true)", "    T_fim = param(0.3, unit='s', label='instante em que a falta é eliminada', open=true)", '  end');
  L.push('  scenarios', ...SCEN.map(([id, label, rf, tf]) => `    ${id} = scenario(label='${label}', values={R_falta: ${rf}, T_fim: ${tf}})`), '  end');
  L.push('  netlist', ...els.map(([id, type, ports, params]) => `    ${id} = ${type}(${[...Object.entries(ports).map(([k, v]) => `${k}=${v}`), ...Object.entries(params).map(([k, v]) => `${k}=${fmt(v)}`), ...(reg.getType(type).params.view ? ['view=uni'] : [])].join(', ')})`), '  end');
  L.push(emt ? '  simulation = transient(tStop=3, dt=0.00005, decimation=20, steadyStart=true)' : '  simulation = transient(tStop=3, dt=0.001, decimation=1)');
  const all = Object.values(C);
  L.push('  layout', ...all.filter((c) => c.type !== 'busbar').map((c) => `    ${c.id} = place(x=${c.position.x}, y=${c.position.y}${c.rotation ? `, rot=${c.rotation}` : ''}${c.mirror ? ', mirror=true' : ''})`), '  end');
  L.push('  wires', `    BB1 = busbar(length=200, x=${C.BB1.position.x}, y=${C.BB1.position.y}, rot=90)`, ...wires.map((w, i) => `    W${i + 1} = wire(${w[0]}.${w[1]}, ${w[2]}.${w[3]})`), '  end');
  const xs = all.map((c) => c.position.x), ys = all.map((c) => c.position.y), x0 = Math.min(...xs) - 120, y0 = Math.min(...ys) - 160, box = {x: rnd(x0), y: rnd(y0), w: rnd(Math.max(...xs) + 300 - x0), h: rnd(Math.max(...ys) + 260 - y0)};
  const common = `label='${emt ? 'EMT trifásico' : 'RMS fasorial'}', width=${box.w}, height=${box.h}, mode=${emt ? 'emt' : 'rms'}, drawing=uni, S_base=100000, V_base=380, anchor='EQ1.S'`;
  L.push('  drawings', `    SEP1 = sep_region(${common}${emt ? '' : ', rms_sync_model=transient, rms_t_stop=3, rms_step=0.001'}, members=[${Object.keys(C).map((m) => `'${m}'`).join(', ')}], x=${box.x}, y=${box.y})`, '  end', 'end');
  return L.join('\n');
}
