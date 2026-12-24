// Fonte shunt de tensão (fem constante atrás de R + jX, RMS da PR #796) contra a EMT trifásica no mesmo circuito: falta trifásica na barra da fonte,
// máquina de ímãs sem saliência. A EMT parte do regime (a partida em regime não vale com fonte comandada por sinal; por isso a fem é constante e o
// distúrbio é a falta). Uso: OUT=inv.json node scripts/emt-vs-rms/inverter.mjs   e   python3 scripts/emt-vs-rms/analyze_inverter.py inv.json inv.png
import {mkdtempSync, writeFileSync} from 'node:fs'; import {tmpdir} from 'node:os'; import {join} from 'node:path';
import {resolveComponents, runModel} from '../../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../../assets/js/fastsim/sep-rms.js';
import {normalizeRegion} from '../../assets/js/editor/regions.js';
import {C, makeLoader} from '../../tests/helpers/harness.mjs';
const loader = makeLoader(mkdtempSync(join(tmpdir(), 'inv-')));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k])), W = 2 * Math.PI * 60, T = 1 / 60, DT = 5e-5;
const Sb = 10e6, V = 13800, Zb = V * V / Sb, tF = 0.3, TSTOP = +process.env.TSTOP || 1.5;
const RF = 0.01 * Zb, XF = 0.12 * Zb, LF = XF / W;   // filtro do inversor: R = 0,01 pu, X = 0,12 pu
const GRID = {Vn: V, Scc: 300e6, xr: 8}, LINE = {lineModel: 'series', R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3};
const MP = {Rs: 0.01, Ls: 8e-3, Ld: 8e-3, Lq: 8e-3, lambda: 23, p: 2, B: 20, J: 800};
const FAULT = C('F', 'fault', abc('x'), {control: 'time', faultType: 'abc', grounding: 'solid', Rf: +process.env.RF || 5, Rg: 0.01, Lf: 0, Lg: 0, t_on: tF, t_off: tF + 0.06});
const net = (g) => [FAULT, C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, GRID), C('L1', 'line', {...abc('g'), ...abc('m', '2')}, {...LINE, len: 8}), C('L2', 'line', {...abc('x'), ...abc('m', '2')}, {...LINE, len: 5}), g];
const model = (parts, simulation = {}) => ({format: 'eevl-fastsim-model', version: 1, name: 't', simulation, netlist: {components: parts}});
// ---- RMS: fonte de tensão comandada por ere/eim constantes
const K = (id, y, value) => C(id, 'constant', {y}, {value});
const CFG = {kind: 'voltage', P: 1.5e6, Q: 0.3e6, r: RF, x: XF};
const rmsRun = async (blocks) => {
  const list = [...net(C('G', 'pmsm', {...abc('x'), shaft: 'sh'}, {...MP, flowPm: -1.8e6})), ...blocks];
  const region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: list.map((p) => p.id), Sbase: Sb, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics', rms: {tStop: TSTOP, step: 0.001}}).region;
  return solveRegionRms(await resolveComponents(model(list), {}, {loader}), region, {inverters: [{id: 'INV1', bus: 'L1.a2', ...CFG}]});
};
const v = {ere: 0, eim: 0};
for (let i = 0; i < 3; i++) { const r = await rmsRun(['ere', 'eim'].map((n, k) => K(`K${k}`, `INV1_${n}`, v[n]))), d = r.diagnostics.find((q) => q.code === 'rms-control-init-command'); if (!d) break; v[d.component.split('.')[1]] = d.expected; }
const rms = await rmsRun(['ere', 'eim'].map((n, k) => K(`K${k}`, `INV1_${n}`, v[n])));
if (!rms.ok) { console.log('RMS falhou', JSON.stringify(rms.diagnostics)); process.exit(1); }
console.log('RMS ok; fem de partida (pu)', v);
// ---- EMT: a fonte da rede dá a referência de fase (a RMS tem ângulo 0 na fem da rede); a fonte vsine3p é do tipo seno, então a fase própria é só arg(E)
const N = Math.round(T / DT);
const E = (re, im) => ({amp: Math.sqrt(2) * V / Math.sqrt(3) * Math.hypot(re, im), ph: Math.atan2(im, re) * 180 / Math.PI}), e0 = E(v.ere, v.eim);
const dft = (x, i0, n) => { let re = 0, im = 0; for (let k = 0; k < n; k++) { const t = (i0 + k) * DT; re += x[i0 + k] * Math.cos(W * t); im -= x[i0 + k] * Math.sin(W * t); } return {re: 2 * re / n, im: 2 * im / n}; };
const meas = [...PH.flatMap((k) => [C('V' + k, 'voltmeter', {p: 'm' + k, n: '0', v: 'v' + k}), C('PV' + k, 'probe', {u: 'v' + k}, {name: 'v' + k})])];
const filt = PH.flatMap((k) => [C('RF' + k, 'resistor', {p: 's' + k, n: 'r' + k}, {R: RF}), C('LF' + k, 'inductor', {p: 'r' + k, n: 'm' + k}, {L: LF})]);
const parts = [...net(C('G', 'pmsm', {...abc('x'), shaft: 'sh', theta: 'th'}, MP)), C('T', 'constant', {y: 't'}, {value: 1.8e6 / (W / 2)}), C('Q', 'shaft_torque', {p: 'sh', u: 't'}, {gain: 1}), ...filt,
  C('ES', 'vsine3p', {a: 'sa', an: '0', b: 'sb', bn: '0', c: 'sc', cn: '0'}, {Vpk: e0.amp, f: 60, phase: e0.ph, offset: 0}), ...meas, C('PS', 'probe', {u: 'th'}, {name: 'th'})];
const emt = await runModel(model(parts, {tStop: TSTOP, dt: DT, decimation: 1, steadyStart: true}), {}, {loader, onLog: (m) => /partida|regime/.test(m) && console.log('  log EMT:', m)});
// conferência do ponto de partida: tensão da barra na EMT (sequência positiva, referida à fonte da rede, seno) contra a RMS
const a1 = [-0.5, Math.sqrt(3) / 2], a2 = [-0.5, -Math.sqrt(3) / 2], cm = (x, y) => [x[0] * y[0] - x[1] * y[1], x[0] * y[1] + x[1] * y[0]];
const i0 = Math.round(0.2 / DT), z = [dft(emt.signals.va, i0, N), dft(emt.signals.vb, i0, N), dft(emt.signals.vc, i0, N)].map((q) => [q.re, q.im]);
const Vp = [0, 1].map((q) => (z[0][q] + cm(a1, z[1])[q] + cm(a2, z[2])[q]) / 3), tm = (i0 + N / 2) * DT;
console.log('V_M em 0,2 s: EMT', (Math.hypot(...Vp) * Math.sqrt(3 / 2) / V).toFixed(4), 'pu,', ((Math.atan2(Vp[1], Vp[0]) + Math.PI / 2) * 180 / Math.PI).toFixed(3), '° | RMS', rms.signals['INV1.vmag'][0].toFixed(4), 'pu,', (rms.signals['INV1.vang'][0] * 180 / Math.PI).toFixed(3), '°', tm);
writeFileSync(process.env.OUT || 'inv.json', JSON.stringify({e0, rms: {time: rms.time, signals: rms.signals}, emt: {t: emt.t, signals: Object.fromEntries(['va', 'vb', 'vc', 'G.theta', 'G.w', 'G.Te'].filter((k) => emt.signals[k]).map((k) => [k, emt.signals[k]]))}}));
