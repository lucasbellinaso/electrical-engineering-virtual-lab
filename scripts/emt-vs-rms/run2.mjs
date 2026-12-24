import {mkdtempSync, writeFileSync} from 'node:fs'; import {tmpdir} from 'node:os'; import {join} from 'node:path';
import {runModel, resolveComponents} from '../../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../../assets/js/fastsim/sep-rms.js';
import {normalizeRegion} from '../../assets/js/editor/regions.js';
import {C, makeLoader} from '../../tests/helpers/harness.mjs';
const loader = makeLoader(mkdtempSync(join(tmpdir(), 'emt-')));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k])), W = 2 * Math.PI * 60, T = 1 / 60;
const WF = {Rs: 0.01, Ls: 8e-3, Ld: 8e-3, Lq: +(process.env.LQ || 8e-3), Maf: +(process.env.MAF || 0.05), Rf: 2, Lf: +(process.env.LF || 1), p: 2, J: 3000, B: 0};
const P0 = 3e6, DT = 5e-5, TSTOP = +process.env.TSTOP || 2;
const FAULT = {control: 'time', faultType: 'abc', grounding: 'solid', Rf: +process.env.RF || 2, Rg: 0.01, Lf: 0, Lg: 0, t_on: 0.2, t_off: 0.26};
const net = (o = {}) => [
  C('EQ', 'equivalent_grid', {...abc('s'), n: '0'}, {Vn: 13800, Scc: 500e6, xr: 10}),
  C('LA', 'line', {...abc('s'), ...abc('x', '2')}, {lineModel: 'series', len: 10, R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3}),
  C('LB', 'line', {...abc('s'), ...abc('y', '2')}, {lineModel: 'series', len: 10, R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3}),
  C('SW', 'switch', {p: 'ya', n: 'xa', p2: 'yb', n2: 'xb', p3: 'yc', n3: 'xc'}, {poles: 3, symbolStyle: 'timed', opening: 'zero', contact0: 'closed', tFlip: o.open ? FAULT.t_off : -1}),
  ...(o.fault ? [C('F', 'fault', abc('x'), FAULT)] : []),
];
const emtExtra = (Vf) => [
  C('VF', 'vdc', {p: 'f', n: '0'}, {V: Vf}), C('T', 'constant', {y: 't'}, {value: P0 / (W / 2)}), C('Q', 'shaft_torque', {p: 'sh', u: 't'}, {gain: 1}),
  ...PH.map((k) => C('A' + k, 'ammeter', {p: 'm' + k, n: 'x' + k, i: 'i' + k})),
  ...PH.map((k) => C('V' + k, 'voltmeter', {p: 'x' + k, n: '0', v: 'v' + k})),
  ...PH.flatMap((k) => [C('PV' + k, 'probe', {u: 'v' + k}, {name: 'v' + k}), C('PI' + k, 'probe', {u: 'i' + k}, {name: 'i' + k})]),
  C('PS', 'probe', {u: 'th'}, {name: 'th'}),
  ...PH.map((k) => C('VS' + k, 'voltmeter', {p: 's' + k, n: '0', v: 'vs' + k})), ...PH.map((k) => C('PVS' + k, 'probe', {u: 'vs' + k}, {name: 'vs' + k})),
];
const gen = (emt) => C('M', 'wfsm', {...abc(emt ? 'm' : 'x'), shaft: 'sh', f: 'f', fn: '0', ...(emt ? {theta: 'th'} : {})}, WF);
const model = (parts, simulation) => ({format: 'eevl-fastsim-model', version: 1, name: 't', simulation, netlist: {components: parts}});
async function emt(o, Vf, tStop = TSTOP) { return runModel(model([...net(o), gen(true), ...emtExtra(Vf)], {tStop, dt: DT, decimation: 1, steadyStart: true}), {}, {loader}); }
// tensão de partida: acha Vf para que a tensão de linha do terminal seja 13800 V (a mesma condição do fluxo da RMS: flowV)
const lineRms = (r) => { const n = r.signals.va.length, N = Math.round(T / DT); let s = 0; for (let k = n - N; k < n; k++) s += r.signals.va[k] ** 2; return Math.sqrt(3 * s / N); };
let a = +process.env.VA || 700, fa = lineRms(await emt({}, a, 3 * T)) - 13800, b = (+process.env.VA || 700) * 1.05, fb = lineRms(await emt({}, b, 3 * T)) - 13800;
for (let i = 0; i < 6 && Math.abs(fb) > 0.5; i++) { if (fb === fa) break;   // denominador nulo: a secante não avança
  const c = b - fb * (b - a) / (fb - fa); a = b; fa = fb; b = c; fb = lineRms(await emt({}, b, 3 * T)) - 13800; }
console.log('Vf', b, 'erro de tensão', fb);
if (!Number.isFinite(fb) || Math.abs(fb) > 1) { console.log('a secante não convergiu: a EMT e a RMS partiriam de pontos diferentes'); process.exit(1); }
const out = {Vf: b};
const regionOf = (parts) => normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: parts.map((p) => p.id), Sbase: 10e6, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics'}).region;
for (const [name, o] of [['falta', {fault: true}]]) {
  const e = await emt(o, b);
  const parts = [...net(o), C('M', 'wfsm', {...abc('x'), shaft: 'sh', f: 'f', fn: '0'}, {...WF, flowPm: -P0, flowExc: 'voltage', flowV: 13800})];
  const rr = solveRegionRms(await resolveComponents(model(parts, {}), {}, {loader}), regionOf(parts), {tStop: TSTOP, step: 0.001});
  if (!rr.ok) { console.log('RMS falhou', JSON.stringify(rr.diagnostics)); process.exit(1); }
  out[name] = {emt: {t: e.t, signals: Object.fromEntries(['va', 'vb', 'vc', 'vsa', 'vsb', 'vsc', 'ia', 'ib', 'ic', 'M.theta', 'M.w', 'M.Te'].map((k) => [k, e.signals[k]]))}, rms: {time: rr.time, sides: rr.sides, signals: rr.signals}};
  console.log(name, 'EMT passos', e.t.length, 'RMS sinais', Object.keys(rr.signals).join(' '));
}
writeFileSync('' + (process.env.OUT || 'emt-rms.json') + '', JSON.stringify(out));
