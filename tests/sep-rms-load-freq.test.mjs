// Cargas que seguem a frequência na RMS (docs/SEP-RMS-ANATEM.md): P e Q × (1 + k·(f/fNom − 1)), f = frequência do sistema.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../assets/js/fastsim/sep-rms.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {C, makeLoader, nearAbs as near} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-rmslf-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k]));
const model = (parts) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}});
const WF = {Rs: 0.01, Ls: 8e-3, Ld: 8e-3, Lq: 8e-3, Maf: 0.05, Rf: 2, Lf: 1, p: 2, J: 3000, B: 0, flowPm: -3e6, flowExc: 'voltage', flowV: 13800};
const LINE = {lineModel: 'series', len: 10, R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3};
const V0 = 13800 * Math.SQRT2 / Math.sqrt(3), P0 = 3.4e6, Q0 = 5e5;
const parts = (load = {}) => [C('EQ', 'equivalent_grid', {...abc('s'), n: '0'}, {Vn: 13800, Scc: 500e6, xr: 10}), C('L1', 'line', {...abc('s'), ...abc('x', '2')}, LINE),
  C('G', 'wfsm', {...abc('x'), shaft: 'sh', f: 'f', fn: '0'}, WF), C('L2', 'line', {...abc('x'), ...abc('l', '2')}, LINE),
  C('CP', 'cpl_ac3', {...abc('l'), theta: 'thCP'}, {pqmode: 'pq', P: P0, Q: Q0, Imax: 1e5, Vmin: 100, ...load}), C('KCP', 'constant', {y: 'thCP'}, {})];
const MEMBERS = ['EQ', 'L1', 'G', 'L2', 'CP'], isle = [{time: 0.2, type: 'branch', id: 'L1', enabled: false}];
const run = async (load, o = {}) => {
  const comps = await resolveComponents(model(parts(load)), {}, {loader});
  const region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: MEMBERS, Sbase: 10e6, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics'}).region;
  return solveRegionRms(comps, region, {tStop: 3, step: 0.002, events: isle, ...o});
};
const key = (r) => Object.keys(r.signals).find((k) => k.endsWith('.Pload'));

test('carga de potência constante com kpf e kqf: P e Q seguem 1 + k·(f − 1) em todas as amostras e a queda de frequência é menor', async () => {
  const none = await run({}), lf = {kpf: 2, kqf: -1.5};
  for (const m of [{}, {method: 'ode45', maxStep: 0.002}]) {
    const r = await run({}, {loadFreq: lf, ...m});
    assert.ok(r.ok, JSON.stringify(r.diagnostics));
    const kp = key(r), kq = kp.replace('.Pload', '.Qload');
    for (let k = 0; k < r.time.length; k++) {
      const f = r.signals['G.f'][k] / 60;
      near(r.signals[kp][k] / (P0 * (1 + 2 * (f - 1))), 1, 1e-6, `P ${r.time[k]}`);
      near(r.signals[kq][k] / (Q0 * (1 - 1.5 * (f - 1))), 1, 1e-6, `Q ${r.time[k]}`);
    }
    assert.ok(Math.min(...r.signals['G.f']) > Math.min(...none.signals['G.f']) + 0.02, 'a carga que cai com a frequência amortece o afundamento');
  }
});

test('carga com frequência: sem perturbação não muda nada (f = fNom) e coeficientes por carga valem sobre os da região', async () => {
  const flat = await run({}, {events: [], loadFreq: {kpf: 1, kqf: 1}}), ref = await run({}, {events: []});
  assert.ok(flat.ok && ref.ok, JSON.stringify([flat.diagnostics, ref.diagnostics]));
  for (const k of ['G.delta', 'G.Pe', 'G.Vt']) near(flat.signals[k].at(-1), ref.signals[k].at(-1), 1e-6 * (1 + Math.abs(ref.signals[k].at(-1))), k);
  const own = await run({}, {loadFreq: {kpf: 0, kqf: 0, loads: {CP: {kpf: 2}}}}), kp = key(own);
  const f = own.signals['G.f'].at(-1) / 60;
  near(own.signals[kp].at(-1) / (P0 * (1 + 2 * (f - 1))), 1, 1e-6, 'kpf da carga');
  near(own.signals[kp.replace('.Pload', '.Qload')].at(-1) / Q0, 1, 1e-6, 'Q sem coeficiente fica constante');
});

test('carga com frequência: coeficiente inválido é recusado e a região guarda loadFreq', async () => {
  const r = await run({}, {loadFreq: {kpf: 'x'}});
  assert.ok(!r.ok && r.diagnostics.some((d) => d.code === 'rms-load-freq'), JSON.stringify(r.diagnostics));
  const n = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: MEMBERS, Sbase: 10e6, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics', rms: {loadFreq: {kpf: 1.5, kqf: 'x', loads: {CP: {kqf: -1}, bad: 3}}}});
  assert.deepEqual(n.region.rms.loadFreq, {kpf: 1.5, loads: {CP: {kqf: -1}}});
});
