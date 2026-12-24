// Varredura radial (docs/SEP-RADIAL-SWEEP.md): as mesmas redes resolvidas por Newton-Raphson, a varredura do livro-texto escrita aqui à parte, malhas, limites e a configuração da região.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import * as c from '../assets/js/core/complex.js';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {findLoop} from '../assets/js/fastsim/sep-flow-network.js';
import {radialSweep} from '../assets/js/power-systems/radial-sweep.js';
import {solveNodalFlow} from '../assets/js/power-systems/nodal-flow.js';
import {solveLoadFlow} from '../assets/js/power-systems/load-flow.js';
import {fromJSON} from '../assets/js/editor/document.js';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {componentFromRegion, regionFromComponent} from '../assets/js/editor/region-component.js';
import {flowSignature} from '../assets/js/editor/region-flow-model.js';
import {C, makeLoader, nearAbs as near} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-sweep-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const W = 2 * Math.PI * 60, S3 = Math.sqrt(3), PH = ['a', 'b', 'c'];
const abc = (net, suffix = '') => Object.fromEntries(PH.map((k) => [k + suffix, net + k])), upper = (net) => ({A: net + 'a', B: net + 'b', C: net + 'c'});
const flow = async (parts, representation, solver) => {
  const n = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: parts.map((p) => p.id), Sbase: 10e6, representation, solver}); assert.deepEqual(n.diagnostics, []);
  return solveRegionFlow(await resolveComponents({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}}, {}, {loader}), n.region);
};
const codes = (r) => r.diagnostics.map((d) => d.code), SWEEP = {method: 'sweep'};
/** Os dois métodos na mesma rede: tensões, potências de cada terminal e totais iguais. */
async function same(parts, representation) {
  const r = await flow(parts, representation, SWEEP), q = await flow(parts, representation); assert.ok(q.ok, JSON.stringify(q.diagnostics)); assert.ok(r.ok, JSON.stringify(r.diagnostics));
  assert.deepEqual([r.method, q.method], ['sweep', 'newton']); assert.deepEqual(codes(r), codes(q));
  const S = Math.hypot(q.totals.source.P, q.totals.source.Q), wrap = (d) => ((d + 540) % 360 + 360) % 360 - 180;
  r.buses.forEach((b, k) => { const p = q.buses[k]; near(b.V / p.V, 1, 1e-7, b.id); near(wrap(b.angle - p.angle), 0, 1e-5); (b.phases ?? []).forEach((f, j) => near(f.V / p.Vnom, p.phases[j].V / p.Vnom, 1e-7)); });
  r.elements.forEach((e, k) => e.terminals.forEach((t, j) => { near(t.P / S, q.elements[k].terminals[j].P / S, 1e-6, e.id); near(t.Q / S, q.elements[k].terminals[j].Q / S, 1e-6, e.id); }));
  for (const k of ['P', 'Q']) near((r.totals.source[k] - r.totals.load[k] - r.totals.loss[k] - (r.totals.ground?.[k] ?? 0)) / S, 0, 1e-7);
  return r;
}
const LINE = {lineModel: 'series', len: 5, R1: 0.12, L1: 1e-3, R0: 0.35, L0: 3e-3}, ZW1 = 69000 ** 2 / (10e6 / 3), ZW2 = (13800 / S3) ** 2 / (10e6 / 3);
const TR = {conn1: 'D', conn2: 'Y', n1: 69000, n2: 13800 / S3, r1: 0.0025 * ZW1, ll1: 0.03 * ZW1 / W, r2: 0.0025 * ZW2, ll2: 0.03 * ZW2 / W, lm: 50 * ZW1 / W}, SUB = {Vn: 69000, Scc: 1e9, xr: 10};
const grid = (id, net, p = SUB, n = '0') => C(id, 'equivalent_grid', {...abc(net), ...(n ? {n} : {})}, p), line = (id, a, b, p = {}) => C(id, 'line', {...abc(a), ...abc(b, '2'), ...(p.lineModel === 'pi' ? {g: '0'} : {})}, {...LINE, ...p});
const load = (id, net, p = {}, n) => C(id, 'cpl_ac3', {...abc(net), theta: 'th', ...(n ? {n} : {})}, {pqmode: 'pq', P: 8e5, Q: 3e5, Imax: 1e5, Vmin: 100, ...p}), TH = C('TH', 'constant', {y: 'th'}, {});
const PER = {perphase: true, Pa: 1e5, Qa: 4e4, Pb: 5e5, Qb: 2e5, Pc: 3e5, Qc: 1e5}, ZIP = {loadModel: 'zip', V0: 13800 * Math.SQRT2 / S3, zp: 0.4, ip: 0.3, zq: 0.5, iq: 0.2};
const feeder = (tr = {}, ports = {n: '0'}) => [grid('EQ', 'g'), C('T', 'transformer3ph', {...upper('g'), ...abc('s'), ...ports}, {...TR, ...tr}), line('L1', 's', 'x'), line('L2', 'x', 'y', {lineModel: 'pi', C1: 3e-7, C0: 2e-7, sections: 2}), line('L3', 'x', 'z', {len: 3}),
  C('CB', 'capacitor3ph', abc('y'), {C: 5e-6, connection: 'D'}), load('CY', 'y'), TH];

test('sequência positiva: alimentador com ramais, relógio e tap, carga ZIP e geração', async () => {
  const r = await same([...feeder({clock: '5', tap: 1.03}), load('CZ', 'z', ZIP), load('GD', 'z', {pdir: 'gen', P: 4e5, Q: 0})], 'positive'); assert.ok(r.iterations >= 3 && r.iterations < 40, String(r.iterations));
});
for (const rep of ['abc', '012']) test(`${rep}: cargas por fase em Y, Δ e ZIP, resistor monofásico e neutro por resistor`, async () => {
  const r = await same([...feeder({}, {n: 'nn'}), C('RN', 'resistor', {p: 'nn', n: '0'}, {R: 5}), load('C1', 'z', {...PER, conn: 'Y'}, '0'), load('C2', 'y', PER), load('C3', 'x', {...PER, ...ZIP, conn: 'Y', Pa: 2.6e5, Pb: 3.2e5, Qa: 1e5, Qb: 1.2e5}, 'cn'), C('R1', 'resistor', {p: 'za', n: '0'}, {R: 300})], rep);
  assert.ok(r.buses.some((b) => b.unbalance > 1e-3));
});
test('ABC: neutro isolado de cargas só de potência constante não fixa a tensão', async () => {
  const r = await flow([...feeder(), load('C3', 'x', {...PER, conn: 'Y'}, 'cn')], 'abc', SWEEP); assert.equal(r.ok, false); assert.deepEqual(codes(r), ['flow-sweep-singular']);
});
test('geração que cancela a admitância nominal da rede: os dois métodos acham a raiz física', async () => {
  // V − 1 − p/V = 0 em pu, com R = 1 pu; com p = 1 a rede com a carga linearizada é singular, mas a solução existe
  for (const p of [0.5, 0.99, 1, 1.01, 2, 3]) for (const method of ['sweep', 'newton-raphson']) {
    const y = c.make(1), m = c.make(-1), one = [c.make(1), c.make(-1)], nodes = ['s', 'x'].map((id) => ({id, V: 100}));
    const r = solveNodalFlow({Sbase: 1e4, nodes, fixed: new Map([['s', c.make(100)]]), elements: [{id: 'R', nodes: ['s', 'x'], Y: [[y, m], [m, y]], links: [[0, 1]]}], loads: [{id: 'G', nodes: ['x', null], parts: [{t: one, u: one, m: 1, P: -1e4 * p, Q: 0, vn: 100, zip: null}]}]}, {method, maxIter: 100});
    assert.ok(r.converged, `${method} ${p}: ${r.reason}`); near(r.voltage.get('x').re / 100, (1 + Math.sqrt(1 + 4 * p)) / 2, 1e-8); near(r.voltage.get('x').im, 0, 1e-8);
  }
  // o mesmo nas três fases de uma região desenhada
  const Vn = 1000, R = 10, parts = (P) => [grid('EQ', 's', {Vn, Scc: 1e11, flowBus: 'slack'}), C('RS', 'resistor3ph', {...abc('s'), ...abc('x', '2')}, {role: 'series', R}), load('GD', 'x', {pdir: 'gen', perphase: true, conn: 'Y', ...Object.fromEntries(PH.flatMap((k) => [['P' + k, P], ['Q' + k, 0]]))}, '0'), TH];
  for (const rep of ['abc', '012']) for (const k of [1, 0.999]) for (const solver of [SWEEP, undefined]) {
    const r = await flow(parts(k * Vn ** 2 / 3 / R), rep, solver); assert.ok(r.ok, JSON.stringify(r.diagnostics)); near(r.buses.find((b) => b.pins.includes('GD.a')).V / Vn, (1 + Math.sqrt(1 + 4 * k)) / 2, 1e-6);
  }
});
test('ABC: secundário em Δ sem terra, com capacitâncias à terra a jusante', async () => { await same([...feeder({conn1: 'Y', conn2: 'D', n1: 69000 / S3, n2: 13800}, {N: '0'}), load('C2', 'z', PER)], 'abc'); });
test('ABC: três enrolamentos com terciário em Δ e linha não transposta', async () => {
  const ZW3 = 4160 ** 2 / (10e6 / 3), Rm = [[0.25, 0.09, 0.08], [0.09, 0.26, 0.09], [0.08, 0.09, 0.25]], Lm = [[2.2e-3, 1.0e-3, 0.8e-3], [1.0e-3, 2.1e-3, 1.0e-3], [0.8e-3, 1.0e-3, 2.2e-3]];
  await same([grid('EQ', 'g'), C('T', 'transformer3ph', {...upper('g'), ...abc('s'), N: '0', n: '0', t1: 'ta', t2: 'tb', t3: 'tc'}, {...TR, windings: '3', conn1: 'Y', n1: 69000 / S3, conn3: 'D', n3: 4160, r3: 0.0025 * ZW3, ll3: 0.03 * ZW3 / W}),
    C('L', 'line', {...abc('s'), ...abc('x', '2')}, {lineModel: 'series', input: 'matrix', len: 4, Rm, Lm}), load('C1', 'x', {...PER, conn: 'Y'}, '0'), C('RT', 'resistor3ph', abc('t'), {R: 60, connection: 'Y'}), TH], 'abc');
});
test('fontes de tensão fixa e duas ilhas', async () => {
  const slack = {...SUB, Vn: 13800, flowBus: 'slack'}; for (const rep of ['positive', 'abc']) await same([grid('E1', 's', slack), line('L1', 's', 'x'), line('L2', 's', 'y'), load('C1', 'x'), load('C2', 'y'), grid('E2', 'p', slack), line('L3', 'p', 'q'), load('C3', 'q'), TH], rep);
});

test('mesma sequência de tensões da varredura do livro-texto (correntes para trás, quedas para a frente)', () => {
  // 1 –z– 2 –z– 3, com 4 derivada de 2; cargas PQ em 2, 3 e 4
  const z = {2: c.make(0.02, 0.05), 3: c.make(0.03, 0.04), 4: c.make(0.04, 0.03)}, up = {2: 1, 3: 2, 4: 2}, S = {2: c.make(0.4, 0.2), 3: c.make(0.3, 0.1), 4: c.make(0.2, 0.1)}, V = {1: c.make(1), 2: c.make(1), 3: c.make(1), 4: c.make(1)};
  const net = {buses: [{id: '1', type: 'slack', voltage: c.make(1)}, ...[2, 3, 4].map((k) => ({id: String(k), type: 'pq', p: -S[k].re, q: -S[k].im}))], branches: [2, 3, 4].map((k) => ({id: 'b' + k, from: String(up[k]), to: String(k), z: z[k]}))};
  const all = solveLoadFlow(net, {method: 'sweep'}); assert.ok(all.converged);
  for (let n = 1; n <= all.passes[0].iterations; n++) {
    const I = Object.fromEntries([2, 3, 4].map((k) => [k, c.conj(c.div(S[k], V[k]))])); for (const k of [4, 3]) I[2] = c.add(I[2], I[k]);
    for (const k of [2, 3, 4]) V[k] = c.sub(V[up[k]], c.mul(z[k], I[k]));
    const r = solveLoadFlow(net, {method: 'sweep', maxIter: n}); for (const b of r.buses) near(c.abs(c.sub(b.voltage, V[b.id])), 0, 1e-13, `iteração ${n}, barra ${b.id}`);
  }
  const nr = solveLoadFlow(net); all.buses.forEach((b, k) => near(c.abs(c.sub(b.voltage, nr.buses[k].voltage)), 0, 1e-8)); assert.ok(all.passes[0].iterations > nr.passes[0].iterations);
  assert.throws(() => solveLoadFlow({...net, branches: [...net.branches, {id: 'x', from: '3', to: '4', z: z[2]}]}, {method: 'sweep'}), /radial/);
  assert.throws(() => solveLoadFlow({...net, buses: [...net.buses.slice(0, 3), {id: '4', type: 'pv', p: 0.1, vm: 1}]}, {method: 'sweep'}), /PV/);
});
test('radialSweep: solução exata do sistema linear em qualquer ordem de blocos', () => {
  const n = 5, Y = Array.from({length: n}, (_, i) => Array.from({length: n}, (_q, j) => (i === j ? c.make(4 + i, -9) : [[0, 1], [1, 2], [1, 3], [3, 4]].some(([p, q]) => (p === i && q === j) || (p === j && q === i)) ? c.make(-1, 2 + i + j) : c.make())));
  const x = Array.from({length: n}, (_, i) => c.make(i - 2, 1 / (i + 1))), b = Y.map((r) => r.reduce((s, y, j) => c.add(s, c.mul(y, x[j])), c.make()));
  for (const [blocks, roots] of [[[[0], [1], [2], [3], [4]], [0]], [[[2, 0], [1], [4, 3]], [1]], [[[4], [3], [2], [1], [0]], []]]) radialSweep(Y, blocks, roots).solve(b).forEach((v, i) => near(c.abs(c.sub(v, x[i])), 0, 1e-12));
});

test('malha, paralelo, PV e falta de convergência são diagnosticados sem valores', async () => {
  const base = [grid('EQ', 's', {...SUB, Vn: 13800, Scc: 2e8}), line('L1', 's', 'x'), line('L2', 'x', 'y'), load('C1', 'y'), TH];
  for (const rep of ['positive', 'abc']) {
    const ring = await flow([...base, line('L3', 'y', 's'), line('L4', 'y', 'w')], rep, SWEEP); assert.equal(ring.ok, false); assert.deepEqual(ring.buses, []); assert.deepEqual(ring.diagnostics.map((d) => [d.code, d.components]), [['flow-sweep-loop', ['L1', 'L2', 'L3']]]);
    const twin = await flow([...base, line('L3', 'x', 'y')], rep, SWEEP); assert.deepEqual(twin.diagnostics[0].components, ['L2', 'L3']);
    assert.ok((await flow([...base, line('L3', 'y', 's')], rep)).ok);
    const short = await flow(base, rep, {method: 'sweep', maxIter: 2}); assert.equal(short.ok, false); assert.deepEqual(codes(short), ['flow-sweep-not-converged']); assert.equal(short.iterations, 2);
    assert.ok((await flow(base, rep, {method: 'sweep', tolerance: 1e-3})).iterations < (await flow(base, rep, SWEEP)).iterations);
    const over = await flow([...base, load('C2', 'y', {P: 9e8, Q: 0})], rep, SWEEP); assert.equal(over.ok, false); assert.deepEqual([over.buses, over.totals], [[], null]);
  }
  assert.deepEqual(codes(await flow([...base, grid('G', 'y', {...SUB, Vn: 13800, flowBus: 'pv', Pg: 1e5})], 'positive', SWEEP)), ['flow-sweep-pv']);
  assert.equal(findLoop([{id: 'A', live: true, terminals: [{bus: 'p'}, {bus: 'q'}, {bus: 'r'}]}]), null); assert.deepEqual(findLoop([{id: 'A', live: true, terminals: [{bus: 'p'}, {bus: 'q'}, {bus: 'r'}]}, {id: 'B', live: true, terminals: [{bus: 'q'}, {bus: 'r'}]}]), ['A', 'B']);
});

test('um arquivo salvo antes do método existir abre com Newton', () => {
  const reg = createFastSimRegistry(), params = {...componentFromRegion(normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 400, h: 300}, members: []}).region).params}; for (const k of ['flow_method', 'flow_tolerance', 'flow_iterations']) delete params[k];
  const doc = fromJSON({format: 'eevl-editor-document', version: 4, domain: 'fastsim', components: [{id: 'SEP1', type: 'sep_region', domainId: 'fastsim', position: {x: 0, y: 0}, rotation: 0, mirror: false, params}], junctions: [], wires: [], meta: {}, counters: {component: {}, wire: 0, junction: 0}}, reg);
  assert.equal(doc.state.components[0].params.flow_method, 'newton'); assert.equal(regionFromComponent(doc.state.components[0]).region.solver, undefined);
});
test('região: o método só é guardado quando difere do padrão, vai e volta pelo componente e muda a assinatura', () => {
  const raw = {id: 'SEP1', rect: {x: 0, y: 0, w: 400, h: 300}, members: []}, plain = normalizeRegion(raw).region; assert.equal(plain.solver, undefined);
  const {region, diagnostics} = normalizeRegion({...raw, solver: {method: 'sweep', maxIter: 40}}); assert.deepEqual(diagnostics, []); assert.deepEqual(region.solver, {method: 'sweep', tolerance: 1e-9, maxIter: 40});
  assert.deepEqual(regionFromComponent({id: 'SEP1', ...componentFromRegion(region)}).region, region); assert.deepEqual(regionFromComponent({id: 'SEP1', ...componentFromRegion(plain)}).region, plain);
  assert.notEqual(flowSignature(region, {components: []}), flowSignature(plain, {components: []}));
  assert.deepEqual(normalizeRegion({...raw, solver: {method: 'x', tolerance: 0}}).diagnostics.map((d) => d.code), ['region-method-invalid', 'region-tolerance-invalid']); assert.deepEqual(normalizeRegion({...raw, solver: {method: 'sweep', maxIter: 1.5}}).diagnostics.map((d) => d.code), ['region-iterations-invalid']);
});
