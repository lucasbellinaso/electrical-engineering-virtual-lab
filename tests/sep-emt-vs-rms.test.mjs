// EMT trifásica × RMS fasorial no mesmo circuito (rede de 13,8 kV, duas linhas, máquina de campo externo): a partida e o regime batem.
// A comparação completa (falta e abertura de linha, 2 s de EMT) está em scripts/emt-vs-rms/ e em docs/SEP-EMT-VS-RMS.md; aqui só o trecho rápido.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents, runModel} from '../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../assets/js/fastsim/sep-rms.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-emtrms-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k])), W = 2 * Math.PI * 60, T = 1 / 60, DT = 5e-5, P0 = 3e6;
const WF = {Rs: 0.01, Ls: 8e-3, Ld: 8e-3, Lq: 8e-3, Maf: 0.05, Rf: 2, Lf: 1, p: 2, J: 3000, B: 0};
const net = () => [C('EQ', 'equivalent_grid', {...abc('s'), n: '0'}, {Vn: 13800, Scc: 500e6, xr: 10}),
  C('LA', 'line', {...abc('s'), ...abc('x', '2')}, {lineModel: 'series', len: 10, R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3}),
  C('LB', 'line', {...abc('s'), ...abc('x', '2')}, {lineModel: 'series', len: 10, R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3})];
const model = (parts, simulation) => ({format: 'eevl-fastsim-model', version: 1, name: 't', simulation, netlist: {components: parts}});
const emt = (Vf) => runModel(model([...net(), C('M', 'wfsm', {...abc('m'), shaft: 'sh', f: 'f', fn: '0'}, WF), C('VF', 'vdc', {p: 'f', n: '0'}, {V: Vf}),
  C('T', 'constant', {y: 't'}, {value: P0 / (W / 2)}), C('Q', 'shaft_torque', {p: 'sh', u: 't'}, {gain: 1}),
  ...PH.map((k) => C('A' + k, 'ammeter', {p: 'm' + k, n: 'x' + k, i: 'i' + k})), ...PH.flatMap((k) => [C('V' + k, 'voltmeter', {p: 'x' + k, n: '0', v: 'v' + k}), C('PV' + k, 'probe', {u: 'v' + k}, {name: 'v' + k}), C('PI' + k, 'probe', {u: 'i' + k}, {name: 'i' + k})])],
  {tStop: 3 * T, dt: DT, decimation: 1, steadyStart: true}), {}, {loader});
const lastCycle = (r) => { const n = r.signals.va.length, N = Math.round(T / DT), at = (k) => (s) => r.signals[s][n - N + k]; return {N, at}; };
const lineRms = (r) => { const {N, at} = lastCycle(r); let s = 0; for (let k = 0; k < N; k++) s += at(k)('va') ** 2; return Math.sqrt(3 * s / N); };
const power = (r) => { const {N, at} = lastCycle(r); let s = 0; for (let k = 0; k < N; k++) s += ['a', 'b', 'c'].reduce((q, p) => q + at(k)('v' + p) * at(k)('i' + p), 0); return s / N; };

test('regime antes da falta: tensão eficaz do terminal, potência ativa trifásica e velocidade síncrona da EMT iguais aos da RMS', async () => {
  // a excitação da EMT é escolhida para dar 13,8 kV no terminal, a mesma condição do fluxo da RMS (flowV); não se ajusta nada depois
  let a = 700, fa = lineRms(await emt(a)) - 13800, b = 760, fb = lineRms(await emt(b)) - 13800;
  for (let i = 0; i < 8 && Math.abs(fb) > 0.5 && fb !== fa; i++) { const c = b - fb * (b - a) / (fb - fa); a = b; fa = fb; b = c; fb = lineRms(await emt(b)) - 13800; }
  assert.ok(Number.isFinite(fb) && Math.abs(fb) < 1, `excitação não convergiu: ${fb}`);
  const e = await emt(b), P = power(e);
  const parts = [...net(), C('M', 'wfsm', {...abc('x'), shaft: 'sh', f: 'f', fn: '0'}, {...WF, flowPm: -P0, flowExc: 'voltage', flowV: 13800})];
  const region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: parts.map((p) => p.id), Sbase: 10e6, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics'}).region;
  const r = solveRegionRms(await resolveComponents(model(parts, {}), {}, {loader}), region, {tStop: 0.1, step: 0.01});
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  console.log(`  [emt×rms] regime: Vt EMT ${lineRms(e).toFixed(1)} V, RMS ${r.signals['M.Vt'][0].toFixed(1)} V; P EMT ${(P / 1e6).toFixed(4)} MW, RMS ${(r.signals['M.Pe'][0] / 1e6).toFixed(4)} MW`);
  assert.ok(Math.abs(r.signals['M.Vt'][0] - lineRms(e)) < 2e-3 * 13800, 'tensão do terminal');
  assert.ok(Math.abs(r.signals['M.Pe'][0] - P) < 5e-3 * P0, 'potência ativa (a diferença é a perda na resistência do estator, fora do modelo RMS)');
  assert.ok(Math.abs(e.signals['M.w'].at(-1) - W / 2) < 1e-6 * W, 'velocidade síncrona');
});
