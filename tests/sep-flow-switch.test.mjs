// Chave no fluxo de potência e no curto-circuito da Região SEP (docs/SEP-FLOW-CANVAS.md): estado pelo comando constante ou escolhido, contra o mesmo desenho em EMT e contra a rede sem a chave.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents, runModel} from '../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {flowTables, flowSignature} from '../assets/js/editor/region-flow-model.js';
import {C, makeLoader, nearAbs as near} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-flow-abc-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const W = 2 * Math.PI * 60, S3 = Math.sqrt(3), PH = ['a', 'b', 'c'], DEG = 180 / Math.PI;
const abc = (net, suffix = '') => Object.fromEntries(PH.map((k) => [k + suffix, net + k])), upper = (net) => ({A: net + 'a', B: net + 'b', C: net + 'c'});
const model = (parts, extra = {}) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}, ...extra});
const flow = async (parts, representation = 'abc', members = parts.map((p) => p.id)) => {
  const n = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members, Sbase: 10e6, representation, mode: 'steady', analysis: 'power-flow'}); assert.deepEqual(n.diagnostics, []);
  return solveRegionFlow(await resolveComponents(model(parts), {}, {loader}), n.region);
};
const codes = (r) => r.diagnostics.map((d) => d.code), bus = (r, pin) => r.buses.find((b) => b.pins.includes(pin)), el = (r, id) => r.elements.find((e) => e.id === id);
const wrap = (d) => ((d + 540) % 360 + 360) % 360 - 180;
const balance = (r) => { const t = r.totals, S = Math.hypot(t.source.P, t.source.Q) || 1, g = t.ground ?? {P: 0, Q: 0}; near((t.source.P - t.load.P - t.loss.P - g.P) / S, 0, 1e-7); near((t.source.Q - t.load.Q - t.loss.Q - g.Q) / S, 0, 1e-7); };

const GRID = {Vn: 69000, Scc: 1e9, xr: 10}, LINE = {lineModel: 'series', len: 5, R1: 0.12, L1: 1e-3, R0: 0.35, L0: 3e-3};
const grid = (id, net, p = {}, n = '0') => C(id, 'equivalent_grid', {...abc(net), ...(n ? {n} : {})}, {Vn: 13800, Scc: 200e6, xr: 10, ...p});
const line = (id, a, b, p = {}) => C(id, 'line', {...abc(a), ...abc(b, '2'), ...(p.lineModel === 'pi' ? {g: '0'} : {})}, {...LINE, ...p});
const TH = C('TH', 'constant', {y: 'th'}, {});   // o ângulo externo não entra no fluxo
const load = (id, net, p = {}, n) => C(id, 'cpl_ac3', {...abc(net), theta: 'th', ...(n ? {n} : {})}, {pqmode: 'pq', P: 3e6, Q: 1e6, Imax: 1e5, Vmin: 100, ...p});
const PER = {perphase: true, Pa: 0.6e6, Qa: 0.2e6, Pb: 1.2e6, Qb: 0.5e6, Pc: 1.5e6, Qc: 0.1e6};
const ZW1 = 69000 ** 2 / (10e6 / 3), ZW2 = (13800 / S3) ** 2 / (10e6 / 3);
const TR = {conn1: 'D', conn2: 'Y', n1: 69000, n2: 13800 / S3, r1: 0.0025 * ZW1, ll1: 0.03 * ZW1 / W, r2: 0.0025 * ZW2, ll2: 0.03 * ZW2 / W, lm: 50 * ZW1 / W};

// ---- o mesmo desenho em EMT, fase a fase ----
const phasor = (x, dt) => { const N = Math.round(1 / 60 / dt); let re = 0, im = 0; for (let j = x.length - N; j < x.length; j++) { re += x[j] * Math.sin(W * j * dt); im += x[j] * Math.cos(W * j * dt); } return {re: Math.SQRT2 * re / N, im: Math.SQRT2 * im / N}; };
async function compare(parts, points, {tol = 2e-3, deg = 0.15, tStop = 0.4, dt = 1e-5, phase = 0, flowParts = parts} = {}) {
  const r = await flow(flowParts); assert.ok(r.ok, JSON.stringify(r.diagnostics)); balance(r);
  const meters = points.flatMap(([net]) => PH.flatMap((k) => [C(`VM${net}${k}`, 'voltmeter', {p: net + k, n: '0', v: `v${net}${k}`}), C(`PR${net}${k}`, 'probe', {u: `v${net}${k}`}, {name: `v${net}${k}`})]));
  const {signals} = await runModel(model([...parts, ...meters], {simulation: {decimation: 1, tStop, dt}}), {}, {loader});
  for (const [net, pin, only = 'abc'] of points) PH.forEach((k, j) => {
    if (!only.includes(k)) return;
    const e = phasor(signals[`v${net}${k}`], dt), f = bus(r, pin).phases[j], V = Math.hypot(e.re, e.im);
    near(V / f.V, 1, tol, `|V| ${net}${k}: EMT ${V}, fluxo ${f.V}`); near(wrap(Math.atan2(e.im, e.re) * DEG - phase - f.angle), 0, deg, `ângulo ${net}${k}`);
  });
  return r;
}
const Rs = (id, net, R) => PH.filter((_, k) => R[k]).map((k, j) => C(`${id}${j}`, 'resistor', {p: net + k, n: '0'}, {R: R[PH.indexOf(k)]}));
const feeder = (tr, extra, ports = {n: '0'}) => [C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, GRID), C('T', 'transformer3ph', {...upper('g'), ...abc('s'), ...ports}, {...TR, ...tr}), line('L', 's', 'x'), ...extra];


const SW = (id, a, b, p = {}, type = 'switch', extra = {}) => C(id, type, {p: a + 'a', n: b + 'a', p2: a + 'b', n2: b + 'b', p3: a + 'c', n3: b + 'c', g: 'cmd', ...extra}, {poles: '3', ...p}), K = (value, y = 'cmd') => C('K' + y, 'constant', {y}, {value});
const BASE = [grid('EQ', 's'), line('L', 'y', 'x'), C('RL', 'resistor3ph', {...abc('x'), n: '0'}, {R: 60, connection: 'Yg'}), ...Rs('RD', 'x', [150, 0, 80])];
const study = async (parts, o = {}) => solveRegionFlow(await resolveComponents(model(parts), {}, {loader}), normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: parts.map((p) => p.id), Sbase: 10e6, representation: 'abc', mode: 'steady', analysis: 'power-flow', ...o}).region);

test('fechada pelo comando constante: igual ao EMT, e NA e NF são opostas', async () => {
  const parts = [...BASE, SW('S1', 's', 'y', {Ron: 0.5}), K('1')], r = await compare(parts, [['s', 'EQ.a'], ['y', 'L.a'], ['x', 'L.a2']]);
  assert.deepEqual(el(r, 'S1').closed, [true, true, true]); near(el(r, 'S1').loss.P, 0.5 * el(r, 'S1').terminals[0].phases.reduce((s, p) => s + p.I ** 2, 0), 1e-3);
  const nc = await flow([...BASE, SW('S1', 's', 'y', {Ron: 0.5}, 'switch_nc'), K('0')]); near(bus(nc, 'L.a2').phases[1].V, bus(r, 'L.a2').phases[1].V, 1e-6);
  for (const representation of ['positive', '012']) for (const solver of [undefined, {method: 'sweep'}]) { const q = await study([grid('EQ', 's'), SW('S1', 's', 'y'), K('1'), line('L', 'y', 'x'), load('CP', 'x'), TH], {representation, ...(solver ? {solver} : {})}), w = await study([grid('EQ', 's'), line('L', 's', 'x'), load('CP', 'x'), TH], {representation}); assert.ok(q.ok, JSON.stringify(q.diagnostics)); near(bus(q, 'L.a2').V / bus(w, 'L.a2').V, 1, 1e-4); }
});

test('aberta: o trecho depois dela fica sem tensão, com aviso, e ela aparece com corrente nula', async () => {
  for (const representation of ['positive', 'abc', '012']) for (const [type, value] of [['switch', '0'], ['switch_nc', '1']]) {
    const r = await study([...BASE.slice(0, 3), SW('S1', 's', 'y', {}, type), K(value)], {representation}); assert.ok(r.ok, JSON.stringify(r.diagnostics)); assert.deepEqual(codes(r), ['flow-no-reference']);
    assert.equal(bus(r, 'L.a').live, false); assert.equal(bus(r, 'EQ.a').live, true); assert.ok(el(r, 'S1').closed.every((x) => !x)); assert.equal(el(r, 'S1').terminals[0].P, 0); near(r.totals.source.P, 0, 1e-3);
    const t = flowTables({representation, Sbase: 10e6, units: {}}, r).terminals.find((x) => x.element === 'S1'); assert.equal(t.state, 'open');
  }
});

test('malha com a chave aberta é radial; fechada, não', async () => {
  const parts = (v) => [grid('EQ', 's'), line('L1', 's', 'x'), line('L2', 's', 'y'), SW('S1', 'x', 'y'), K(v), load('CP', 'x'), load('CQ', 'y', {P: 1e6}), TH], solver = {method: 'sweep'};
  const open = await study(parts('0'), {solver}); assert.ok(open.ok, JSON.stringify(open.diagnostics)); assert.deepEqual(codes(await study(parts('1'), {solver})), ['flow-sweep-loop']);
  const shut = await study(parts('1')); near(bus(shut, 'S1.p').V, bus(shut, 'S1.n').V, 1); assert.ok(Math.abs(bus(open, 'S1.p').V - bus(open, 'S1.n').V) > 10);
});

test('comando por polo: uma fase aberta, contra o EMT; em sequência positiva é erro', async () => {
  const parts = [...BASE, SW('S1', 's', 'y', {Ron: 1e-2, poleControl: 'vector'}), K('[1 0 1]')], r = await compare(parts, [['s', 'EQ.a'], ['x', 'L.a2', 'ac']]);
  assert.deepEqual(el(r, 'S1').closed, [true, false, true]); near(el(r, 'S1').terminals[0].phases[1].I, 0, 1e-9); near(bus(r, 'L.a2').phases[1].V, 0, 200); assert.equal(flowTables({representation: 'abc', Sbase: 10e6, units: {}}, r).terminals.find((x) => x.element === 'S1').state, 'partial');
  assert.deepEqual(codes(await study(parts.filter((p) => !p.id.startsWith('RD')), {representation: 'positive'})), ['flow-switch-poles']);
});

test('comando que varia: o estado tem de ser escolhido; o escolhido vale mais que o comando', async () => {
  const step = C('ST', 'step', {y: 'cmd'}, {}), parts = (p, k = step) => [...BASE, SW('S1', 's', 'y', p), k];
  assert.deepEqual(codes(await flow(parts({}))), ['flow-switch-command']); assert.ok(el(await flow(parts({flowState: 'closed'})), 'S1').closed.every(Boolean)); assert.ok(el(await flow(parts({flowState: 'open'}, K('1'))), 'S1').closed.every((x) => !x));
  const sign = (p) => flowSignature({members: []}, {components: parts(p)}); assert.notEqual(sign({flowState: 'open'}), sign({flowState: 'closed'}));
  assert.deepEqual(codes(await flow([...BASE, SW('S1', 's', 'y', {Ron: 0}), K('1')])), ['flow-parameter']);
});

test('chave de um polo no neutro e o quarto polo: aterram ou isolam a estrela', async () => {
  const Y = (n) => C('TY', 'transformer3ph', {...upper('g'), ...abc('s'), n}, TR), src = C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, GRID), r1 = Rs('R', 's', [60, 150, 90]), one = (p = {}) => C('SN', 'switch', {p: 'nn', n: '0', g: 'cmd'}, p);
  const solid = await flow([src, Y('0'), ...r1]), open = await flow([src, Y('ni'), ...r1]), at = (r) => bus(r, 'TY.a').phases.map((p) => p.V);
  const shut = await flow([src, Y('nn'), ...r1, one({Ron: 1e-6}), K('1')]), off = await flow([src, Y('nn'), ...r1, one(), K('0')]);
  at(solid).forEach((v, k) => near(at(shut)[k], v, 1e-2)); at(open).forEach((v, k) => near(at(off)[k], v, 1e-2)); assert.ok(Math.abs(at(open)[0] - at(solid)[0]) > 100); assert.deepEqual([el(shut, 'SN').closed, el(off, 'SN').closed], [[true], [false]]);
  await compare([src, Y('nn'), ...r1, one({Ron: 2}), K('1')], [['s', 'TY.a']]);
  const four = (v) => [src, Y('nn'), SW('S4', 's', 'y', {poles: '4'}, 'switch', {p4: 'nn', n4: 'ny'}), K(v), C('RG', 'resistor', {p: 'ny', n: '0'}, {R: 1e-3}), ...Rs('R', 'y', [60, 150, 90])], f = await flow(four('1')); assert.ok(f.ok, JSON.stringify(f.diagnostics)); at(solid).forEach((v, k) => near(at(f)[k], v, 1)); assert.equal(el(f, 'S4').closed.length, 4);
});

test('quatro polos com só o neutro fechado: uma e duas fontes, em cada representação, método e análise', async () => {
  const src = C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, GRID), T1 = C('TY', 'transformer3ph', {...upper('g'), ...abc('s'), n: 'nn'}, TR), r1 = Rs('R', 's', [60, 150, 90]), S4 = (n4) => SW('S4', 's', 'y', {poles: '4', poleControl: 'vector', Ron: 1e-3}, 'switch', {p4: 'nn', n4}), only = K('[0 0 0 1]');
  const at = (r, pin = 'TY.a') => bus(r, pin).phases.map((p) => p.V), same = (a, b, tol = 1e-2) => a.forEach((v, k) => near(v, b[k], tol)), left = [src, T1, ...r1];
  const wye = C('RY', 'resistor3ph', {...abc('y'), n: 'ny'}, {R: 80, connection: 'Yg'}), isolated = await flow(left), solid = await flow([src, {...T1, ports: {...T1.ports, n: '0'}}, ...r1]);
  assert.ok(Math.abs(at(isolated)[0] - at(solid)[0]) > 100);
  // uma fonte: o outro lado sem tensão. Sem caminho à terra o neutro não conduz; ligado direto à terra, aterra; por outro elemento, é recusado
  for (const solver of [undefined, {method: 'sweep'}]) for (const representation of ['abc', '012']) {
    const dead = await study([...left, S4('ny'), only, wye], {representation, solver}); assert.ok(dead.ok, JSON.stringify(dead.diagnostics)); balance(dead); same(at(dead), at(isolated)); assert.equal(bus(dead, 'RY.a').live, false); assert.deepEqual(codes(dead).filter((k) => k !== 'flow-voltage-range'), ['flow-no-reference']);
    const earth = await study([...left, S4('0'), only, {...wye, ports: {...wye.ports, n: '0'}}], {representation, solver}); assert.ok(earth.ok, JSON.stringify(earth.diagnostics)); balance(earth); same(at(earth), at(solid), 1);
    assert.deepEqual(el(earth, 'S4').closed, [false, false, false, true]); el(earth, 'S4').terminals.forEach((t) => near(t.P, 0, 1e-9));
    const through = await study([...left, S4('ny'), only, wye, C('RG', 'resistor', {p: 'ny', n: '0'}, {R: 5})], {representation, solver}); assert.ok(!through.ok && codes(through).includes('flow-switch-neutral'), JSON.stringify(through.diagnostics));
  }
  // duas fontes: o contato une os neutros
  const right = [C('E2', 'equivalent_grid', {...abc('h'), n: '0'}, {...GRID, phase: 20}), C('T2', 'transformer3ph', {...upper('h'), ...abc('y'), n: 'ny'}, TR), ...Rs('Q', 'y', [90, 40, 70]), C('RG', 'resistor', {p: 'ny', n: '0'}, {R: 5})];
  const both = [...left, ...right, S4('ny'), only], ref = await flow(both);
  assert.ok(ref.ok, JSON.stringify(ref.diagnostics)); balance(ref); assert.ok(Math.abs(at(ref)[0] - at(isolated)[0]) > 10);
  for (const o of [{representation: '012'}, {solver: {method: 'sweep'}}]) { const r = await study(both, o); assert.ok(r.ok, JSON.stringify(r.diagnostics)); same(at(r), at(ref)); same(at(r, 'T2.a'), at(ref, 'T2.a')); }
  await compare(both.map((c) => (c.id === 'E2' ? {...c, params: {...c.params, phase: 0}} : c)), [['s', 'TY.a'], ['y', 'T2.a']]);   // o ângulo de cada ilha é relativo à fonte dela
  const sc = await study([...both, C('F', 'fault', {...abc('s'), n: '0'}, {faultType: 'ag', Rf: 1e-3, Rg: 0, t_on: 0.05})], {analysis: 'short-circuit'}); assert.ok(sc.ok, JSON.stringify(sc.diagnostics)); assert.ok(sc.faults[0].phases[0].I > 100);
  const deadShort = await study([...left, S4('ny'), only, wye], {analysis: 'short-circuit'}); assert.ok(deadShort.ok, JSON.stringify(deadShort.diagnostics)); const lone = await study(left, {analysis: 'short-circuit'}), single = (r) => r.levels.find((l) => l.bus === bus(r, 'TY.a').id).single; near(single(deadShort), single(lone), 1e-3);
  // sequência positiva: as três fases abertas
  for (const parts of [[grid('E1', 's'), S4('ny'), only, wye], [grid('E1', 's'), grid('E2', 'y'), S4('ny'), only]]) for (const solver of [undefined, {method: 'sweep'}]) { const r = await study(parts, {representation: 'positive', solver}); assert.ok(r.ok, JSON.stringify(r.diagnostics)); el(r, 'S4').terminals.forEach((t) => assert.deepEqual([t.P, t.Q, t.I], [0, 0, 0])); }
});

test('chave de um polo desligada do circuito, com comando que não é constante: não impede o fluxo', async () => {
  const lone = C('SX', 'switch', {p: 'z1', n: 'z2', g: 'w'}, {}), step = C('ST', 'step', {y: 'w'}, {});
  for (const o of [{}, {representation: '012'}, {representation: 'positive'}, {analysis: 'short-circuit'}]) { const r = await study([grid('EQ', 's'), line('L', 's', 'x'), lone, step], o); assert.ok(r.ok, JSON.stringify(r.diagnostics)); assert.equal(el(r, 'SX'), undefined); }
  const touching = await flow([...BASE.slice(0, 1), line('L', 's', 'x'), {...lone, ports: {...lone.ports, p: 'xa'}}, step]); assert.deepEqual(codes(touching), ['flow-switch-command']);
});

test('curto-circuito: a chave aberta tira a contribuição de uma fonte; a fechada entra com Ron', async () => {
  const parts = (v) => [grid('E1', 's'), grid('E2', 'y'), SW('S1', 's', 'y', {Ron: 1e-3}), K(v), C('F', 'fault', {...abc('s'), n: '0'}, {faultType: 'abc', Rf: 1e-3, t_on: 0.05})], run = (v) => study(parts(v), {analysis: 'short-circuit'});
  const a = await run('0'), b = await run('1'); assert.ok(a.ok && b.ok, JSON.stringify([a.diagnostics, b.diagnostics])); const I = (r) => r.levels.find((l) => l.bus === bus(r, 'E1.a').id).three;
  near(I(a) / (200e6 / 13800 / S3), 1, 1e-9); near(I(b) / I(a), 2, 5e-3); near(el(b, 'S1').terminals[1].phases[0].I / b.faults[0].phases[0].I, 0.5, 5e-3); assert.equal(el(a, 'S1').terminals[1].phases[0].I, 0);
});
