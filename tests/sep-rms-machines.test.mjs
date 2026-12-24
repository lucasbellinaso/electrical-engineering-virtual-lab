// Outras máquinas na RMS (docs/SEP-RMS-CANVAS.md): síncrona de ímãs (campo constante) e de indução (3ª ordem), com a partida no ponto do fluxo.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../assets/js/fastsim/sep-rms.js';
import {phasorMachine} from '../assets/js/fastsim/sep-machine.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {C, makeLoader, nearAbs as near} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-rmsmach-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k]));
const model = (parts) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}});
const IM = {Rs: 0.5, Rr: 0.4, Ls: 2e-3, Lr: 2e-3, Lm: 60e-3, p: 2, J: 1, B: 0, flowPm: 5000}, PM = {Rs: 0.2, Ls: 4e-3, Ld: 4e-3, Lq: 4e-3, lambda: 0.75, p: 2, J: 1, B: 0, flowPm: -8000};
const grid = C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, {Vn: 380, Scc: 2e6, xr: 5, z0z1: 2});
const line = C('L', 'line', {...abc('g'), ...abc('m', '2')}, {lineModel: 'series', len: 1, R1: 0.05, L1: 0.3e-3, R0: 0.15, L0: 1e-3});
const fault = (o = {}) => C('F', 'fault', abc('m'), {control: 'time', faultType: 'abcg', grounding: 'solid', Rf: 0.05, Rg: 0.01, t_on: 0.2, t_off: 0.3, ...o});
const mach = (type, params) => C('M', type, {...abc('m'), shaft: 'sh'}, params);
const run = async (type, params, o = {}, withFault = true) => {
  const parts = [grid, line, mach(type, params), ...(withFault ? [fault()] : [])], comps = await resolveComponents(model(parts), {}, {loader});
  const region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: parts.map((p) => p.id), Sbase: 1e5, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics'}).region;
  return solveRegionRms(comps, region, {tStop: 1, step: 0.002, ...o});
};
const flat = (r, keys) => { for (const k of keys) for (const v of r.signals[k]) near(v, r.signals[k][0], 1e-6 * (1 + Math.abs(r.signals[k][0])), `${k} plano`); };

test('indução: a partida é o ponto do fluxo (escorregamento, potência) e fica em equilíbrio nos dois métodos', async () => {
  for (const m of [{}, {method: 'ode45', maxStep: 0.002}]) {
    const r = await run('induction_motor', IM, {tStop: 1, ...m}, false);
    assert.ok(r.ok, JSON.stringify(r.diagnostics));
    flat(r, ['M.speed', 'M.Pe', 'M.Vt', 'M.Efd']);
    const Vph = r.signals['M.Vt'][0] / Math.sqrt(3), flowSlip = phasorMachine({type: 'induction_motor', params: IM}, 60).admittance(Vph).x;
    near(-r.signals['M.speed'][0], flowSlip, 2e-4 * Math.abs(flowSlip) + 1e-7, 'escorregamento do fluxo');
    assert.ok(r.signals['M.Pe'][0] < 0, 'motor: potência elétrica de gerador negativa');
  }
});

test('indução: afundamento por falta freia o motor (escorregamento sobe) e Tustin e ode45 concordam', async () => {
  const tu = await run('induction_motor', IM), od = await run('induction_motor', IM, {method: 'ode45', maxStep: 0.002, relTol: 1e-9, absTol: 1e-11});
  assert.ok(tu.ok && od.ok, JSON.stringify([tu.diagnostics, od.diagnostics]));
  const i2 = tu.time.findIndex((t, k) => t > 0.29 && t < 0.31 && tu.sides[k] !== 'after');
  assert.ok(tu.signals['M.speed'][i2] < tu.signals['M.speed'][0] - 1e-3, `escorregamento sobe: ${tu.signals['M.speed'][i2]} < ${tu.signals['M.speed'][0]}`);
  near(tu.signals['M.speed'].at(-1), od.signals['M.speed'].at(-1), 2e-3, 'velocidade final Tustin × ode45');
  near(tu.signals['M.Pe'].at(-1), od.signals['M.Pe'].at(-1), 0.02 * Math.abs(od.signals['M.Pe'][0]), 'Pe final');
});

test('indução: degrau de carga mecânica leva ao novo equilíbrio (Pe = Pm) e o motor desacelera', async () => {
  const r = await run('induction_motor', IM, {tStop: 6, events: [{time: 0.5, type: 'mechanicalPower', id: 'M', value: -1.3 * 5000 / 1e5}]}, false);
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  assert.ok(r.signals['M.speed'].at(-1) < r.signals['M.speed'][0] - 1e-3, 'mais carga, mais escorregamento');
  near(r.signals['M.Pe'].at(-1) / r.signals['M.Pm'].at(-1), 1, 5e-3, 'equilíbrio Pe = Pm');
});

test('ímãs permanentes: campo constante, equilíbrio sem evento e oscilação com a falta; métodos concordam', async () => {
  const eq = await run('pmsm', PM, {tStop: 1}, false);
  assert.ok(eq.ok, JSON.stringify(eq.diagnostics)); flat(eq, ['M.delta', 'M.speed', 'M.Pe', 'M.Vt']);
  const tu = await run('pmsm', PM), od = await run('pmsm', PM, {method: 'ode45', maxStep: 0.002, relTol: 1e-9, absTol: 1e-11});
  assert.ok(tu.ok && od.ok, JSON.stringify([tu.diagnostics, od.diagnostics]));
  flat({signals: {E: tu.signals['M.Efd']}}, ['E']);   // a fem do ímã não muda
  assert.ok(Math.max(...tu.signals['M.delta']) - Math.min(...tu.signals['M.delta']) > 1e-3, 'o ângulo oscila com a falta');
  near(tu.signals['M.delta'].at(-1), od.signals['M.delta'].at(-1), 5e-3, 'δ Tustin × ode45');
});

test('máquinas: parâmetros inválidos e núcleo (Rc) na indução são recusados com o parâmetro', async () => {
  const r = await run('induction_motor', {...IM, Rc: 300}, {}, false);
  assert.ok(!r.ok && r.diagnostics.some((d) => d.code === 'rms-parameter' && d.param === 'Rc'), JSON.stringify(r.diagnostics));
  const q = await run('pmsm', {...PM, J: 0}, {}, false);
  assert.ok(!q.ok && q.diagnostics.some((d) => d.code === 'rms-parameter' && d.param === 'J'), JSON.stringify(q.diagnostics));
});
