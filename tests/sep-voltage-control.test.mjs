// Máquina síncrona de campo externo que controla a tensão da barra no fluxo da Região SEP (docs/SEP-MACHINES.md, "Controle de tensão"): contra a barra PV da rede equivalente, entre representações e métodos, nos
// limites de potência reativa, com várias máquinas, no curto-circuito e contra o mesmo desenho em EMT com a corrente de campo achada.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents, runModel} from '../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {flowTables} from '../assets/js/editor/region-flow-model.js';
import {INSERT_DEFAULTS} from '../assets/js/editor/view/region-interaction.js';
import {C, makeLoader, nearAbs as near} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-avr-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k])), W = 2 * Math.PI * 60;
const model = (parts, extra = {}) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}, ...extra});
const regionOf = (parts, o) => normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: parts.map((p) => p.id), Sbase: 1e7, representation: 'abc', mode: 'steady', analysis: 'power-flow', ...o}).region;
const study = async (parts, o = {}) => solveRegionFlow(await resolveComponents(model(parts), {}, {loader}), regionOf(parts, o));
const el = (r, id) => r.elements.find((e) => e.id === id), bus = (r, pin) => r.buses.find((b) => b.pins.includes(pin)), codes = (r) => r.diagnostics.map((d) => d.code), Q = (r, id) => -el(r, id).terminals[0].Q;
const GRID = C('EQ', 'equivalent_grid', abc('g'), {Vn: 13800, Scc: 60e6, xr: 8, grounding: 'solid'}), LINE = C('LN', 'line', {...abc('g'), ...abc('x', '2')}, {lineModel: 'series', len: 10, R1: 0.1, L1: 1.2e-3, R0: 0.35, L0: 3.6e-3});
const LOAD = C('LD', 'resistor3ph', abc('x'), {R: 60}), FREE = {...INSERT_DEFAULTS.wfsm, flowQmin: '', flowQmax: ''};
const SM = (p = {}, id = 'M', net = 'x') => C(id, 'wfsm', abc(net), {...FREE, ...p});

test('tensão da barra igual à pedida e mesma solução que a barra PV, em todas as representações e métodos', async () => {
  for (const [flowV, flowPm] of [[13800, -3e6], [14100, -3e6], [13500, -1e6], [13800, 2e6], [13800, 0]]) {
    const r = await study([GRID, LINE, LOAD, SM({flowV, flowPm})]); assert.ok(r.ok, JSON.stringify(r.diagnostics)); assert.deepEqual(r.diagnostics, []); near(bus(r, 'M.a').V / flowV, 1, 1e-7);
    const m = el(r, 'M').terminals[0], pv = await study([GRID, LINE, LOAD, C('G', 'equivalent_grid', abc('x'), {Vn: 13800, grounding: 'solid', flowBus: 'pv', Vset: flowV / 13800, Pg: -m.P})], {representation: 'positive'}); assert.ok(pv.ok, JSON.stringify(pv.diagnostics));
    near(-m.Q, -el(pv, 'G').terminals[0].Q, 20, `${flowV} ${flowPm}`); near(bus(r, 'M.a').angle, bus(pv, 'G.a').angle, 1e-4);
    const field = el(r, 'M').machine.field, fixed = await study([GRID, LINE, LOAD, SM({flowExc: 'field', flowIf: field, flowPm})]); near(bus(fixed, 'M.a').V / flowV, 1, 1e-7, 'a corrente de campo achada, dada como fixa, repete a solução');
    for (const o of [{representation: 'positive'}, {representation: '012'}, {solver: {method: 'sweep'}}, {representation: 'positive', solver: {method: 'sweep'}}]) { const q = await study([GRID, LINE, LOAD, SM({flowV, flowPm})], o); assert.ok(q.ok, JSON.stringify(q.diagnostics)); near(el(q, 'M').machine.field / field, 1, 1e-5, JSON.stringify(o)); }
  }
});

test('desequilíbrio: a tensão controlada é a de sequência positiva', async () => {
  const r = await study([GRID, LINE, SM(), C('R1', 'resistor', {p: 'xa', n: '0'}, {R: 40})]); assert.ok(r.ok, JSON.stringify(r.diagnostics)); near(bus(r, 'M.a').V / 13800, 1, 1e-7); assert.ok(bus(r, 'M.a').unbalance > 0.01);
});

test('limites de potência reativa: no máximo e no mínimo a tensão deixa de ser a pedida; dentro deles, não há aviso', async () => {
  const free = await study([GRID, LINE, LOAD, SM({flowV: 14100})]), q0 = Q(free, 'M'); assert.ok(q0 > 1e5);
  const top = await study([GRID, LINE, LOAD, SM({flowV: 14100, flowQmax: q0 / 2})]); assert.ok(top.ok); near(Q(top, 'M'), q0 / 2, 5); assert.ok(bus(top, 'M.a').V < 14100); assert.deepEqual(top.diagnostics.map((d) => [d.code, d.param]), [['flow-machine-q-limit', 'flowQmax']]);
  const low = await study([GRID, LINE, LOAD, SM({flowV: 13000, flowQmin: 0})]); assert.ok(low.ok, JSON.stringify(low.diagnostics)); near(Q(low, 'M'), 0, 5); assert.ok(bus(low, 'M.a').V > 13000); assert.deepEqual(low.diagnostics.map((d) => d.param), ['flowQmin']);
  assert.deepEqual((await study([GRID, LINE, LOAD, SM({flowV: 14100, flowQmax: 2 * q0, flowQmin: 0})])).diagnostics, []);
});

test('várias máquinas: em barras diferentes cada uma mantém a sua; na mesma barra dividem a potência reativa; pedidos em conflito são recusados', async () => {
  const L2 = {...LINE, id: 'L2', ports: {...abc('x'), ...abc('y', '2')}}, r = await study([GRID, LINE, LOAD, L2, SM({flowV: 13900}), SM({flowV: 13700, flowPm: -2e6}, 'N', 'y')]); assert.ok(r.ok, JSON.stringify(r.diagnostics)); near(bus(r, 'M.a').V / 13900, 1, 1e-7); near(bus(r, 'N.a').V / 13700, 1, 1e-7);
  const lim = await study([GRID, LINE, LOAD, L2, SM({flowV: 13900, flowQmax: Q(r, 'M') / 2}), SM({flowV: 13700, flowPm: -2e6}, 'N', 'y')]); assert.ok(lim.ok, JSON.stringify(lim.diagnostics)); near(Q(lim, 'M'), Q(r, 'M') / 2, 5); near(bus(lim, 'N.a').V / 13700, 1, 1e-7);
  const same = await study([GRID, LINE, LOAD, SM({flowV: 14000}), SM({flowV: 14000, flowPm: -1e6}, 'N')]); assert.ok(same.ok, JSON.stringify(same.diagnostics)); near(bus(same, 'M.a').V / 14000, 1, 1e-7); near(Q(same, 'M'), Q(same, 'N'), 5);
  assert.deepEqual([codes(await study([GRID, LINE, LOAD, SM(), SM({flowV: 14000}, 'N')])), (await study([GRID, LINE, LOAD, SM(), SM({flowV: 14000}, 'N')])).ok], [['flow-machine-setpoints'], false]);
  const held = await study([C('VS', 'vsine3p', {...abc('x'), an: '0', bn: '0', cn: '0'}, {Vpk: 11268, f: 60}), LOAD, SM()]); assert.equal(held.ok, false); assert.ok(codes(held).includes('flow-machine-held'), codes(held).join());
  const bad = await study([GRID, LINE, SM({flowV: 0})]); assert.deepEqual([bad.ok, bad.diagnostics[0].code, bad.diagnostics[0].param], [false, 'flow-parameter', 'flowV']);
  const weak = await study([GRID, LINE, LOAD, SM({flowPm: -8e7})]); assert.equal(weak.ok, false); assert.ok(weak.diagnostics.length);
});

test('sem corrente de campo a tensão ainda fica acima da pedida: aviso, com campo nulo', async () => {
  const r = await study([{...GRID, params: {...GRID.params, Scc: 2e9}}, SM({flowPm: 0, flowV: 13000, lambda: 5}, 'M', 'g')]); assert.ok(r.ok, JSON.stringify(r.diagnostics)); assert.deepEqual(codes(r), ['flow-machine-no-field']); assert.equal(el(r, 'M').machine.field, 0);
  // com campo nulo os limites de potência reativa continuam valendo
  const strong = {...GRID, params: {...GRID.params, Scc: 2e9}}, zero = {flowPm: 0, flowV: 13000, lambda: 5}, run = (p, o) => study([strong, SM({...zero, ...p}, 'M', 'g')], o), q0 = Q(r, 'M'); assert.ok(q0 < -3e6);
  for (const o of [{}, {representation: 'positive'}, {solver: {method: 'sweep'}}]) { const m = await run({flowQmin: 0}, o); assert.ok(m.ok, JSON.stringify(m.diagnostics)); near(Q(m, 'M'), 0, 5); near(el(m, 'M').machine.field, 83.239, 0.01); assert.deepEqual(m.diagnostics.map((d) => [d.code, d.param]), [['flow-machine-q-limit', 'flowQmin']]); }
  assert.deepEqual(codes(await run({flowQmin: q0 - 1e5, flowQmax: 0})), ['flow-machine-no-field']);
  for (const p of [{flowQmin: 2 * q0, flowQmax: 1.5 * q0}, {flowQmax: 1.5 * q0}, {flowV: 14500, flowQmax: 1.5 * q0}]) { const bad = await run(p); assert.equal(bad.ok, false, JSON.stringify(p)); assert.deepEqual([codes(bad), bad.buses], [['flow-machine-q-infeasible'], []]); }
});

test('curto-circuito parte da excitação achada; o painel mostra o campo', async () => {
  const F = C('F', 'fault', abc('x'), {faultType: 'ag', Rf: 0.01, Rg: 0, grounding: 'solid'}), parts = [GRID, LINE, LOAD, SM({flowV: 14000})], r = await study([...parts, F], {analysis: 'short-circuit'}), p = await study(parts); assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const {field} = el(p, 'M').machine, fixed = await study([GRID, LINE, LOAD, SM({flowExc: 'field', flowIf: field}), F], {analysis: 'short-circuit'}); near(r.faults[0].phases[0].I / fixed.faults[0].phases[0].I, 1, 1e-6); near(r.levels[0].three / fixed.levels[0].three, 1, 1e-6);
  const row = flowTables(regionOf(parts), p).terminals.find((t) => t.element === 'M').machine; assert.equal(row[0], 'field'); assert.match(row[2], /^\d+([.,]\d+)? A$/);
});

test('EMT com a corrente de campo achada: tensão e correntes iguais às do fluxo', async () => {
  const parts = [GRID, LINE, LOAD, SM({flowV: 14000})], r = await study(parts), m = el(r, 'M').machine, dt = 2e-5, tStop = 0.4, b = bus(r, 'M.a');
  const params = {...FREE, theta0: b.phases[0].angle - m.angle - 180, w0: W / 2}, {signals} = await runModel(model([GRID, LINE, LOAD, C('M', 'wfsm', {...abc('x'), shaft: 'sh', f: 'f', fn: '0'}, params), C('J', 'inertia', {p: 'sh'}, {J: 1e9, w0: W / 2}), C('IF', 'idc', {p: '0', n: 'f'}, {I: m.field}),
    ...PH.flatMap((k) => [C(`V${k}`, 'voltmeter', {p: `x${k}`, n: '0', v: `v${k}`}), C(`P${k}`, 'probe', {u: `v${k}`}, {name: `v${k}`})])], {simulation: {decimation: 1, tStop, dt}}), {}, {loader});
  for (const k of PH) { const x = signals[`v${k}`], N = Math.round(1 / 60 / dt); let re = 0, im = 0; for (let j = x.length - N; j < x.length; j++) { re += x[j] * Math.sin(W * j * dt); im += x[j] * Math.cos(W * j * dt); } near(Math.SQRT2 * Math.hypot(re, im) / N * Math.sqrt(3) / 14000, 1, 2e-3, k); }
});

test('EMT da máquina de polos salientes (Lq < Ld − L\'d) com carga nos terminais: estável em qualquer passo e igual às equações dq', async () => {
  const p = {Rs: 0.19, Ld: 0.121, Lq: 0.0808, Maf: 0.299, Rf: 0.295, Lf: 1.473}, Vf = 40.9, Rg = 2, Vm = 13800 * Math.sqrt(2 / 3), T = 0.05; assert.ok(p.Lq < 1.5 * p.Maf ** 2 / p.Lf);
  const step = (x, h) => {   // referência independente: Park com ângulo θ = ωt e a barra infinita atrás de Rg
    const f = ([id, iq, i, t]) => {
      const vq = -Vm, R = p.Rs + Rg;   // va = Vm·sen(ωt): vd = 0, vq = −Vm
      const vD = -R * id + W * p.Lq * iq, vF = Vf - p.Rf * i, det = p.Ld * p.Lf - 1.5 * p.Maf ** 2;
      return [(p.Lf * vD - p.Maf * vF) / det, (vq - R * iq - W * (p.Ld * id + p.Maf * i)) / p.Lq, (p.Ld * vF - 1.5 * p.Maf * vD) / det, 1 + 0 * t];
    };
    const add = (a, b, k) => a.map((v, j) => v + k * b[j]), k1 = f(x), k2 = f(add(x, k1, h / 2)), k3 = f(add(x, k2, h / 2)), k4 = f(add(x, k3, h)); return x.map((v, j) => v + h / 6 * (k1[j] + 2 * k2[j] + 2 * k3[j] + k4[j]));
  };
  const reference = []; let x = [0, 0, 0, 0]; const h = 1e-5; for (let k = 0; k * h <= T + h / 2; k++) { reference.push(x[0] * Math.cos(W * k * h) - x[1] * Math.sin(W * k * h)); x = step(x, h); }
  const emt = async (dt, extra = [], sim = {}) => (await runModel(model([C('E', 'vsine3p', {a: 'ea', b: 'eb', c: 'ec', an: '0', bn: '0', cn: '0'}, {Vpk: Vm, f: 60}), ...PH.map((k) => C(`R${k}`, 'resistor', {p: `e${k}`, n: `x${k}`}, {R: Rg})), ...extra,
    C('M', 'wfsm', {...abc('x'), shaft: 'sh', f: 'f', fn: '0'}, {...p, p: 2, J: 1, B: 0, theta0: 0, w0: W / 2}), C('J', 'inertia', {p: 'sh'}, {J: 1e9, w0: W / 2}), C('VF', 'vdc', {p: 'f', n: '0'}, {V: Vf}), C('A', 'ammeter', {p: 'xa', n: 'z', i: 'ii'}), C('Z', 'resistor', {p: 'z', n: '0'}, {R: 1e7}),
    ...PH.flatMap((k) => [C(`V${k}`, 'voltmeter', {p: `x${k}`, n: '0', v: `v${k}`}), C(`P${k}`, 'probe', {u: `v${k}`}, {name: `v${k}`})])], {simulation: {decimation: 1, tStop: T, dt, ...sim}}), {}, {loader})).signals.va;
  const top = Math.max(...reference.map(Math.abs)), worst = async (dt, sim) => { const v = await emt(dt, [], sim), n = Math.round(dt / h); let e = 0; for (let k = 0; k < v.length; k++) { const i = (Vm * Math.sin(W * k * dt) - v[k]) / Rg; e = Math.max(e, Math.abs(i - reference[k * n])); } return e / top; };
  for (const [dt, sim] of [[4e-5], [1e-5], [4e-5, {switchingEvents: true}], [4e-5, {physicalCoupling: 'predictive'}]]) { const e = await worst(dt, sim); assert.ok(e < 1e-4, `${dt} ${JSON.stringify(sim)}: ${e}`); }
  // capacitância nos terminais, com e sem carga: a ressonância com a máquina não cresce
  for (const [dt, extra] of [[1e-5, []], [1e-4, []], [1e-5, [C('RL', 'resistor3ph', abc('x'), {R: 200})]]]) { const v = await emt(dt, [C('CC', 'capacitor3ph', abc('x'), {C: 1e-7}), ...extra], {tStop: 0.3}); assert.ok(v.every((q) => Math.abs(q) < 2 * Vm), `dt = ${dt}`); }
});
