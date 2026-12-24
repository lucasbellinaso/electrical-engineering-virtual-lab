// Dinâmica RMS de uma Região SEP desenhada (docs/SEP-RMS-CANVAS.md): partida igual ao fluxo, falta por tempo, ode45 contra Tustin.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {solveRegionRms} from '../assets/js/fastsim/sep-rms.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {C, makeLoader, nearAbs as near} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-rms-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k]));
const model = (parts) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}});
const regionOf = (parts, o = {}) => { const r = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: parts.map((p) => p.id), Sbase: 10e6, representation: 'positive', mode: 'steady', analysis: 'power-flow', ...o}); assert.deepEqual(r.diagnostics, []); return r.region; };
const WF = {Rs: 0.01, Ls: 8e-3, Ld: 8e-3, Lq: 8e-3, Maf: 0.05, Rf: 2, Lf: 1, p: 2, J: 3000, B: 0, flowPm: -3e6, flowExc: 'voltage', flowV: 13800};
const GRID = C('EQ', 'equivalent_grid', {...abc('s'), n: '0'}, {Vn: 13800, Scc: 500e6, xr: 10});
const LINE = C('L', 'line', {...abc('s'), ...abc('x', '2')}, {lineModel: 'series', len: 10, R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3});
const GEN = C('G', 'wfsm', {...abc('x'), shaft: 'sh', f: 'f', fn: '0'}, WF);
const FAULT = C('F', 'fault', {...abc('x')}, {control: 'time', faultType: 'abc', grounding: 'solid', Rf: 2, Rg: 0.01, Lf: 0, Lg: 0, t_on: 0.2, t_off: 0.26});
const comps = async (parts) => resolveComponents(model(parts), {}, {loader});
const run = async (parts, o = {}, region = {}) => solveRegionRms(await comps(parts), regionOf(parts, {...region, mode: 'rms', analysis: 'rms-dynamics'}), o);

test('partida: sem perturbação a RMS fica no ponto do fluxo (tensão, ângulo e potência)', async () => {
  const parts = [GRID, LINE, GEN], r = await run(parts, {tStop: 1, step: 0.01}), f = solveRegionFlow(await comps(parts), regionOf(parts));
  assert.ok(r.ok, JSON.stringify(r.diagnostics)); assert.ok(f.ok);
  const gen = f.buses.find((b) => b.pins.includes('G.a')), P = -f.elements.find((e) => e.id === 'G').terminals[0].P;
  for (let k = 0; k < r.time.length; k++) {
    near(r.signals['G.speed'][k], 0, 1e-9); near(r.signals['G.Pe'][k] / P, 1, 1e-3); near(r.signals['G.Vt'][k] / gen.V, 1, 1e-6);
  }
  assert.ok(r.time.at(-1) === 1);
});

test('falta trifásica por tempo: a tensão cai e o rotor responde; Tustin e ode45 concordam', async () => {
  const parts = [GRID, LINE, GEN, FAULT];
  const tu = await run(parts, {tStop: 2, step: 0.002}), ref = await run(parts, {tStop: 2, method: 'ode45', maxStep: 0.002, relTol: 1e-9, absTol: 1e-11});
  assert.ok(tu.ok && ref.ok, JSON.stringify([tu.diagnostics, ref.diagnostics]));
  const vt = tu.signals['G.Vt'], t = tu.time, V0 = vt[0], during = vt.filter((_, k) => t[k] > 0.21 && t[k] < 0.25);
  assert.ok(Math.max(...during) < 0.9 * V0, 'tensão cai na falta');
  const after = tu.sides.indexOf('after'); assert.ok(after > 0);
  assert.ok(Math.max(...tu.signals['G.speed'].map(Math.abs)) > 1e-4, 'o rotor sai do sincronismo de referência');
  const last = (r, k) => r.signals[k].at(-1);
  near(last(tu, 'G.delta'), last(ref, 'G.delta'), 5e-3, 'δ'); near(last(tu, 'G.speed'), last(ref, 'G.speed'), 5e-4, 'Δω');
  // eventos no instante exato, com os dois lados
  for (const e of [0.2, 0.26]) assert.ok(tu.time.some((x, k) => x === e && tu.sides[k] === 'before') && tu.time.some((x, k) => x === e && tu.sides[k] === 'after'), 'evento ' + e);
});

test('recusas: máquina sem modelo RMS, método inválido, falta de outro tipo e representação ABC', async () => {
  const pm = C('G', 'pmsm', {...abc('x'), shaft: 'sh'}, {Rs: 0.2, Ls: 4e-3, lambda: 0.75, p: 2, J: 1, B: 0, flowPm: -3e6});
  assert.ok(!(await run([GRID, LINE, pm])).diagnostics.some((d) => d.code === 'rms-machine-type'), 'a síncrona de ímãs tem modelo RMS');
  assert.ok((await run([GRID, LINE, GEN], {method: 'euler'})).diagnostics.some((d) => d.code === 'rms-method'));
  assert.ok((await run([GRID, LINE, GEN, {...FAULT, params: {...FAULT.params, faultType: 'ag'}}])).diagnostics.some((d) => d.code === 'rms-fault-type'));
  const parts = [GRID, LINE, GEN];
  assert.ok(solveRegionRms(await comps(parts), regionOf(parts, {representation: 'abc'})).diagnostics.some((d) => d.code === 'rms-needs-positive'));
});

test('falta trifásica abc e abcg dão a mesma curva (sequência positiva), nos dois métodos', async () => {
  const mk = (type) => [GRID, LINE, GEN, {...FAULT, params: {...FAULT.params, faultType: type}}];
  for (const o of [{tStop: 0.5, step: 0.002}, {tStop: 0.5, method: 'ode45', maxStep: 0.002}]) {
    const a = await run(mk('abc'), o), g = await run(mk('abcg'), o);
    assert.ok(a.ok && g.ok, JSON.stringify([a.diagnostics, g.diagnostics]));
    assert.equal(a.time.length, g.time.length);
    for (const e of [0.2, 0.26]) for (const side of ['before', 'after']) {
      const ia = a.time.findIndex((x, k) => x === e && a.sides[k] === side), ig = g.time.findIndex((x, k) => x === e && g.sides[k] === side);
      assert.ok(ia >= 0 && ig >= 0, `amostra ${side} ${e}`);
      near(g.signals['G.Vt'][ig], a.signals['G.Vt'][ia], 1e-6, `Vt ${side} ${e}`);
    }
    near(g.signals['G.delta'].at(-1), a.signals['G.delta'].at(-1), 1e-6, 'δ final');
    const during = g.signals['G.Vt'].filter((_, k) => g.time[k] > 0.21 && g.time[k] < 0.25);
    assert.ok(Math.max(...during) < 0.9 * g.signals['G.Vt'][0]);
  }
});

test('ramais de uma ou duas fases: a RMS (sequência positiva) os trata como equivalente equilibrado e avisa', async () => {
  for (const phases of ['AB', 'B']) {
    const lateral = C('LT', 'line', {...Object.fromEntries([...phases].map((k) => [k.toLowerCase(), 'x' + k.toLowerCase()])), ...Object.fromEntries([...phases].map((k) => [k.toLowerCase() + '2', 'y' + k.toLowerCase()]))}, {lineModel: 'series', len: 1, R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3, phases, grounding: 'solid'});
    const parts = [GRID, LINE, GEN, lateral], r = await run(parts, {tStop: 0.1});
    assert.ok(r.diagnostics.some((d) => d.code === 'flow-lateral-balanced' && d.severity === 'warning'), phases + ' ' + JSON.stringify(r.diagnostics));
    assert.ok(!r.diagnostics.some((d) => d.code === 'flow-lateral'), 'não recusa mais pelo ramal');
  }
});
