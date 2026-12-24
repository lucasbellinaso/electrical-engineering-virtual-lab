// Ramais de uma e duas fases na RMS (docs/SEP-RMS-CANVAS.md): equivalente trifásico equilibrado (mesma potência total, impedância 3/n vezes maior).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../assets/js/fastsim/sep-rms.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {C, makeLoader, nearAbs as near} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-rmslat-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const pick = (set, net, s = '') => Object.fromEntries([...set.toLowerCase()].map((k) => [k + s, net + k]));
const model = (parts) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}});
const WF = {Rs: 0.01, Ls: 8e-3, Ld: 8e-3, Lq: 8e-3, Maf: 0.05, Rf: 2, Lf: 1, p: 2, J: 3000, B: 0, flowPm: -3e6, flowExc: 'voltage', flowV: 13800};
const LINE = {lineModel: 'series', len: 10, R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3};
const base = [C('EQ', 'equivalent_grid', {...pick('ABC', 's'), n: '0'}, {Vn: 13800, Scc: 500e6, xr: 10}), C('L1', 'line', {...pick('ABC', 's'), ...pick('ABC', 'x', '2')}, LINE),
  C('G', 'wfsm', {...pick('ABC', 'x'), shaft: 'sh', f: 'f', fn: '0'}, WF),
  C('F', 'fault', pick('ABC', 'x'), {control: 'time', faultType: 'abcg', grounding: 'solid', Rf: 2, Rg: 0.01, t_on: 0.2, t_off: 0.3})];
const P = 1.5e6, Q = 4e5, LAT = {...LINE, len: 8};
// ramal de n fases: derivação, linha e carga com a potência total; o equivalente é a linha trifásica com a impedância 3/n maior e a mesma carga
const lateral = (set) => [C('DF', 'phase_tap', {...pick('ABC', 'x'), ...pick(set, 't', '2')}, {phases: set}), C('LA', 'line', {...pick(set, 't'), ...pick(set, 'lb', '2')}, {...LAT, phases: set, grounding: 'solid'}),
  C('CA', 'cpl_ac3', {...pick(set, 'lb'), ...(set.length === 1 ? {n: '0'} : {})}, {phases: set, angle: 'int', Vn: 13800, pqmode: 'pq', P, Q, Imax: 1e5, Vmin: 100})];
// a linha do ramal usa só os condutores presentes: um condutor tem a impedância própria (R0 + 2R1)/3, dois têm Z1 por condutor; o equivalente multiplica por 3/n
const zOf = (n, k) => (n === 1 ? (LAT[`${k}0`] + 2 * LAT[`${k}1`]) / 3 : LAT[`${k}1`]) * 3 / n;
const equivalent = (n) => [C('LA', 'line', {...pick('ABC', 'x'), ...pick('ABC', 'lb', '2')}, {...LAT, R1: zOf(n, 'R'), L1: zOf(n, 'L'), R0: zOf(n, 'R'), L0: zOf(n, 'L')}),
  C('CA', 'cpl_ac3', pick('ABC', 'lb'), {angle: 'int', Vn: 13800, pqmode: 'pq', P, Q, Imax: 1e5, Vmin: 100})];
const run = async (parts, o = {}, rep = 'positive') => {
  const comps = await resolveComponents(model(parts), {}, {loader});
  const region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: parts.map((p) => p.id), Sbase: 10e6, representation: rep, mode: 'rms', analysis: 'rms-dynamics'}).region;
  return solveRegionRms(comps, region, {tStop: 0.8, step: 0.002, ...o});
};

test('ramal monofásico e bifásico: o equivalente equilibrado dá a mesma dinâmica que a linha trifásica com a impedância por condutor × 3/n com a mesma carga', async () => {
  for (const [set, n] of [['B', 1], ['AB', 2]]) {
    const lat = await run([...base, ...lateral(set)]), eq = await run([...base, ...equivalent(n)]);
    assert.ok(lat.ok && eq.ok, JSON.stringify([lat.diagnostics, eq.diagnostics]));
    assert.ok(lat.diagnostics.some((d) => d.code === 'flow-lateral-balanced' && d.severity === 'warning'), 'o aviso diz que é o equivalente equilibrado');
    assert.equal(lat.time.length, eq.time.length);
    for (const k of ['G.delta', 'G.Pe', 'G.Vt']) for (let i = 0; i < eq.time.length; i++) near(lat.signals[k][i], eq.signals[k][i], 1e-7 * (1 + Math.abs(eq.signals[k][i])), `${set} ${k} ${eq.time[i]}`);
  }
});

test('ramal: o ramal pesa na máquina (tensão mais baixa que sem ramal) e a análise de fluxo sem a opção continua recusando', async () => {
  const none = await run(base), lat = await run([...base, ...lateral('A')]);
  assert.ok(none.ok && lat.ok, JSON.stringify([none.diagnostics, lat.diagnostics]));
  assert.ok(lat.signals['G.Pe'][0] !== none.signals['G.Pe'][0] || lat.signals['G.Vt'][0] !== none.signals['G.Vt'][0], 'a carga do ramal muda o ponto de operação');
  const comps = await resolveComponents(model([...base, ...lateral('A')]), {}, {loader});
  const region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: [...base, ...lateral('A')].map((p) => p.id), Sbase: 10e6, representation: 'positive', mode: 'steady', analysis: 'power-flow'}).region;
  assert.ok(solveRegionFlow(comps, region).diagnostics.some((d) => d.code === 'flow-lateral' && d.severity === 'error'));
});
