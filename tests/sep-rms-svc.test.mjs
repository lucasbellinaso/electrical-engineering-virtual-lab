// Compensador estático (CER) na RMS (docs/SEP-RMS-ANATEM.md): susceptância controlada por tensão com inclinação (droop), limites e atraso.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../assets/js/fastsim/sep-rms.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {C, makeLoader, nearAbs as near} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-rmssvc-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k]));
const model = (parts) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}});
const WF = {Rs: 0.01, Ls: 8e-3, Ld: 8e-3, Lq: 8e-3, Maf: 0.05, Rf: 2, Lf: 1, p: 2, J: 3000, B: 0, flowPm: -3e6, flowExc: 'voltage', flowV: 13800};
const LINE = {lineModel: 'series', len: 10, R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3}, S = 10e6;
const parts = (fault = {}) => [C('EQ', 'equivalent_grid', {...abc('s'), n: '0'}, {Vn: 13800, Scc: 300e6, xr: 10}), C('L1', 'line', {...abc('s'), ...abc('x', '2')}, LINE),
  C('G', 'wfsm', {...abc('x'), shaft: 'sh', f: 'f', fn: '0'}, WF), C('L2', 'line', {...abc('x'), ...abc('l', '2')}, {...LINE, len: 30}),
  C('CP', 'cpl_ac3', {...abc('l'), theta: 'thCP'}, {pqmode: 'pq', P: 4e6, Q: 1e6, Imax: 1e5, Vmin: 100}), C('KCP', 'constant', {y: 'thCP'}, {}),
  C('F', 'fault', abc('x'), {control: 'time', faultType: 'abcg', grounding: 'solid', Rf: 1.5, Rg: 0.01, t_on: 0.2, t_off: 0.3, ...fault})];
const MEMBERS = ['EQ', 'L1', 'G', 'L2', 'CP', 'F'];
const run = async (o = {}, f = {}) => {
  const comps = await resolveComponents(model(parts(f)), {}, {loader});
  const region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: MEMBERS, Sbase: S, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics'}).region;
  return solveRegionRms(comps, region, {tStop: 3, step: 0.002, ...o});
};
const busOf = (r) => Object.keys(r.signals).find((k) => k.endsWith('.V') && k !== 'G.Vt' && r.signals[k.replace('.V', '.Pload')] === undefined && /l/.test(k) && !k.startsWith('s') && !k.startsWith('x'));

test('CER: parte em repouso (B = 0), respeita os limites na falta e injeta Q = B·V²; o afundamento fica menor', async () => {
  const plain = await run();
  assert.ok(plain.ok, JSON.stringify(plain.diagnostics));
  const bus = Object.keys(plain.signals).filter((k) => k.endsWith('.V')).find((k) => k !== 'G.Vt' && plain.signals[k][0] < plain.signals['G.Vt'][0] * 0.999999) ?? busOf(plain);
  const cfg = [{id: 'CER1', bus: bus.replace('.V', ''), qcap: 3e6, qind: 1e6, droop: 0.04, T: 0.05}];
  for (const m of [{}, {method: 'ode45', maxStep: 0.002}]) {
    const r = await run({svcs: cfg, ...m});
    assert.ok(r.ok, JSON.stringify(r.diagnostics));
    near(r.signals['CER1.B'][0], 0, 1e-12, 'repouso na partida');
    assert.ok(Math.max(...r.signals['CER1.B']) <= 3e6 / S + 1e-9 && Math.min(...r.signals['CER1.B']) >= -1e6 / S - 1e-9, 'limites');
    assert.ok(Math.max(...r.signals['CER1.B']) > 0.99 * 3e6 / S, 'o afundamento da falta leva o CER ao limite capacitivo');
    for (let k = 0; k < r.time.length; k += 25) near(r.signals['CER1.Q'][k], r.signals['CER1.B'][k] * (r.signals[bus][k] / 13800) ** 2 * S, 1e-6 * S, 'Q = B·V²');
    const lo = (q) => Math.min(...q.signals[bus].filter((_, k) => q.time[k] > 0.2 && q.time[k] < 0.3));
    assert.ok(lo(r) > lo(plain), `V mínimo com CER ${lo(r)} > sem ${lo(plain)}`);
  }
});

test('CER: em regime depois de um degrau de carga indutiva a susceptância segue a lei de inclinação B = (Vref − V)/droop · Bmax', async () => {
  const probe = await run();
  const bus = Object.keys(probe.signals).filter((k) => k.endsWith('.V')).find((k) => k !== 'G.Vt' && probe.signals[k][0] < probe.signals['G.Vt'][0] * 0.999999);
  const id = bus.replace('.V', ''), cfg = [{id: 'CER1', bus: id, qcap: 2e6, qind: 1e6, droop: 0.1, T: 0.05}];
  const events = [{time: 0.5, type: 'shunt', id, value: {re: 0.03, im: -0.04}}];
  for (const m of [{}, {method: 'ode45', maxStep: 0.002}]) {
    const r = await run({svcs: cfg, events, tStop: 4, ...m}, {t_on: 9, t_off: 9.1});
    assert.ok(r.ok, JSON.stringify(r.diagnostics));
    const v0 = r.signals[bus][0] / 13800, v = r.signals[bus].at(-1) / 13800, e = (v0 - v) / 0.1, expected = e >= 0 ? e * 2e6 / S : e * 1e6 / S;
    assert.ok(Math.abs(e) > 0.02, 'a carga muda a tensão');
    near(r.signals['CER1.B'].at(-1), expected, 5e-5, 'B segue a lei da inclinação (o atraso e a oscilação lenta do rotor deixam uma folga mínima)');
  }
});

test('CER: dados inválidos são recusados com o motivo e a região guarda rms.svcs', async () => {
  for (const bad of [{id: 'A', bus: 'zzz', qcap: 1e6}, {id: 'B', bus: 'EQ.a', qcap: 0, qind: 0}, {id: 'C', bus: 'EQ.a', qcap: 1e6, droop: 0}, 'x']) {
    const r = await run({svcs: [bad]});
    assert.ok(!r.ok && r.diagnostics.some((d) => d.code === 'rms-svc'), JSON.stringify([bad, r.diagnostics]));
  }
  const n = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: MEMBERS, Sbase: S, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics', rms: {svcs: [{id: 'CER1', bus: 'x', qcap: 1e6}, 3]}});
  assert.deepEqual(n.region.rms.svcs, [{id: 'CER1', bus: 'x', qcap: 1e6}]);
});
