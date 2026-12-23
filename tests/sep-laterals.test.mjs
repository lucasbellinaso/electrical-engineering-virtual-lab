// Ramais monofásicos e bifásicos da Região SEP (docs/SEP-LATERALS.md): o parâmetro `phases` nos componentes trifásicos e a derivação de fases. Referências independentes: a eliminação dos condutores ausentes
// na linha de três condutores com corrente e carga nulas, soluções analíticas, o mesmo desenho em EMT e um circuito montado só com R, L e C monofásicos.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import * as c from '../assets/js/core/complex.js';
import {csolve} from '../assets/js/core/cmatrix.js';
import {resolveComponents, runModel} from '../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {portSpecs, shuntBank, transformerBank} from '../assets/js/fastsim/model.js';
import {lineMatrices} from '../assets/js/editor/line-parameters.js';
import {plateModelParams} from '../assets/js/editor/transformer-nameplate.js';
import {windingPhases} from '../assets/js/editor/phase-sets.js';
import {groupsOf} from '../assets/js/editor/port-profile.js';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {portsOf} from '../assets/js/editor/document.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {C, makeLoader, nearAbs as near} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-laterals-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const W = 2 * Math.PI * 60, S3 = Math.sqrt(3), DEG = 180 / Math.PI, SETS = ['ABC', 'AB', 'BC', 'AC', 'A', 'B', 'C'];
const pick = (set, net, s = '') => Object.fromEntries([...set.toLowerCase()].map((k) => [k + s, net + k]));
const model = (parts, extra = {}) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}, ...extra});
const flow = async (parts, {representation = 'abc', analysis = 'power-flow', ...o} = {}) => {
  const n = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: parts.map((p) => p.id), Sbase: 10e6, representation, mode: 'steady', analysis, ...o}); assert.deepEqual(n.diagnostics, []);
  return solveRegionFlow(await resolveComponents(model(parts), {}, {loader}), n.region);
};
const codes = (r) => r.diagnostics.map((d) => d.code), bus = (r, pin) => r.buses.find((b) => b.pins.includes(pin)), el = (r, id) => r.elements.find((e) => e.id === id), wrap = (d) => ((d + 540) % 360 + 360) % 360 - 180;
const V = (p) => c.fromPolar(p.V, p.angle / DEG);

const MATRICES = {input: 'matrix', len: 4, Rm: [[0.29, 0.097, 0.095], [0.097, 0.3, 0.098], [0.095, 0.098, 0.295]], Lm: [[1.8e-3, 0.8e-3, 0.65e-3], [0.8e-3, 1.75e-3, 0.7e-3], [0.65e-3, 0.7e-3, 1.78e-3]],
  Cm: [[9e-9, -1.7e-9, -0.7e-9], [-1.7e-9, 9.3e-9, -1.6e-9], [-0.7e-9, -1.6e-9, 8.9e-9]]};
const LINE = {lineModel: 'series', len: 5, R1: 0.12, L1: 1e-3, R0: 0.35, L0: 3e-3};
const grid = (net, p = {}) => C('EQ', 'equivalent_grid', {...pick('ABC', net), n: '0'}, {Vn: 13800, Scc: 200e6, xr: 10, ...p});
const line = (id, set, a, b, p = {}) => C(id, 'line', {...pick(set, a), ...pick(set, b, '2')}, {...LINE, ...(set === 'ABC' ? {} : {phases: set}), grounding: 'solid', ...p});
const load = (id, set, net, p = {}, n = '0') => C(id, 'cpl_ac3', {...pick(set, net), ...(p.conn === 'Y' || set.length === 1 ? {n} : {})}, {phases: set, angle: 'int', Vn: 13800, pqmode: 'pq', P: 6e5, Q: 2e5, Imax: 1e5, Vmin: 100, ...p});

test('pinos: o motor, o editor (convencional) e o perfil unifilar concordam em todos os conjuntos de fases', () => {
  const reg = createFastSimRegistry();
  const cases = [['line', {}], ['line', {lineModel: 'impedance'}], ['resistor3ph', {}], ['capacitor3ph', {connection: 'D'}], ['inductor3ph', {role: 'series'}], ['cpl_ac3', {angle: 'int'}], ['cpl_ac3', {conn: 'Y'}], ['fault', {}], ['switch', {poles: '3'}], ['switch_nc', {poles: '4'}],
    ['transformer3ph', {}], ['transformer3ph', {conn1: 'D'}], ['transformer3ph', {conn1: 'D', conn2: 'Y', clock: '5'}], ['transformer3ph', {windings: '3', conn3: 'D'}], ['phase_tap', {}]];
  for (const [type, extra] of cases) for (const phases of SETS) {
    if (type === 'phase_tap' && phases === 'ABC') continue;
    const params = {...Object.fromEntries(Object.entries(reg.getType(type).params).map(([k, s]) => [k, s.default])), ...extra, phases}, at = (view) => portsOf(reg, {id: 'X', type, params: {...params, view}, position: {x: 0, y: 0}, rotation: 0, mirror: false});
    const physical = portSpecs(type, params).filter((p) => p.dir === 'e').map((p) => p.id).filter((id) => !(['N', 'n', 'tn'].includes(id) && type === 'transformer3ph')).sort(), label = `${type} ${JSON.stringify(extra)} ${phases}`;
    const drawn = at('conv').filter((p) => p.kind === 'electrical').map((p) => p.id).filter((id) => !(['N', 'n', 'tn'].includes(id) && type === 'transformer3ph')).sort();
    assert.deepEqual(drawn, physical, label);
    const sides = groupsOf(type, {...params, view: 'uni'}), ports = at('uni');
    for (const s of sides) assert.equal(ports.find((p) => p.id === s.group).domain, `b.e#${s.set}`, label);
    assert.deepEqual(sides.flatMap((s) => [...s.pins, ...(s.neutral && type !== 'transformer3ph' ? s.neutral.pins : [])]).sort(), physical, label);
  }
});

test('linha: as matrizes do ramal são as da linha trifásica com corrente e carga nulas nos condutores ausentes', () => {
  const full = lineMatrices(MATRICES);
  for (const phases of ['AB', 'BC', 'AC', 'A', 'B', 'C']) {
    const idx = [...phases].map((x) => 'ABC'.indexOf(x)), out = [0, 1, 2].filter((k) => !idx.includes(k)), m = lineMatrices({...MATRICES, phases});
    assert.equal(m.R.length, idx.length);
    idx.forEach((i, p) => idx.forEach((j, q) => { near(m.R[p][q], full.R[i][j], 1e-15); near(m.L[p][q], full.L[i][j], 1e-18); }));
    // C: com 1 V na fase j e as cargas dos ausentes nulas, a tensão deles sai de C_oo·Vo = −C_oj; a carga da fase i é a linha i de C vezes todas as tensões
    idx.forEach((j, q) => {
      const x = csolve(out.map((a) => out.map((b) => c.make(full.C[a][b]))), out.map((a) => [c.make(-full.C[a][j])]));
      idx.forEach((i, p) => near(m.C[p][q] / full.C[0][0], (full.C[i][j] + out.reduce((s, b, k) => s + full.C[i][b] * x[k][0].re, 0)) / full.C[0][0], 1e-12));
    });
  }
  const one = lineMatrices({...LINE, model: 'series', phases: 'B'}); near(one.R[0][0], 5 * (0.35 + 0.24) / 3, 1e-12); near(one.L[0][0], 5 * (3e-3 + 2e-3) / 3, 1e-15);
});

test('banco R/L/C: elementos presentes por ligação, e a potência nominal deles à tensão nominal', () => {
  const list = (phases, connection, extra = {}) => shuntBank({id: 'B', type: 'resistor3ph', params: {phases, connection, R: 7, ...extra}, ports: {a: 'a', b: 'b', c: 'c', n: 'n', a2: 'x', b2: 'y', c2: 'z'}}).map((q) => [q.ports.p, q.ports.n].join('-'));
  assert.deepEqual(list('AB', 'Yg'), ['a-n', 'b-n']); assert.deepEqual(list('AC', 'D'), ['c-a']); assert.deepEqual(list('BC', 'D'), ['b-c']); assert.deepEqual(list('B', 'D'), ['b-n']); assert.deepEqual(list('BC', 'Y', {role: 'series'}), ['b-y', 'c-z']);
  const VL = 13800, v = (k) => c.fromPolar(VL / S3, -k * 2 * Math.PI / 3);
  for (const [phases, connection] of [['ABC', 'Y'], ['ABC', 'D'], ['AB', 'Yg'], ['AC', 'D'], ['AB', 'Y'], ['C', 'Y']]) {
    const parts = shuntBank({id: 'B', type: 'resistor3ph', params: {phases, connection, input: 'power', Pn: 3e5, Vn: VL}, ports: {a: 'a', b: 'b', c: 'c', n: 'n'}}), at = {a: v(0), b: v(1), c: v(2)};
    // potência com fontes ideais nas fases; na estrela isolada o ponto comum fica na média das tensões
    const common = connection === 'Y' && phases.length > 1 ? c.scale([...phases.toLowerCase()].map((k) => at[k]).reduce(c.add), 1 / phases.length) : c.make();
    near(parts.reduce((s, q) => s + c.abs(c.sub(at[q.ports.p], at[q.ports.n] ?? common)) ** 2 / q.params.R, 0) / 3e5, 1, 1e-12, `${phases} ${connection}`);
  }
});

test('transformador: as pernas presentes dão as fases de cada lado, e a placa divide-se pelas unidades', () => {
  assert.deepEqual([windingPhases({phases: 'A', conn1: 'D', conn2: 'Y'}, 0), windingPhases({phases: 'A', conn1: 'D', conn2: 'Y'}, 1)], ['AB', 'A']);
  assert.deepEqual([windingPhases({phases: 'AB', conn1: 'Y', conn2: 'D'}, 0), windingPhases({phases: 'AB', conn1: 'Y', conn2: 'D'}, 1)], ['AB', 'ABC']);
  assert.equal(windingPhases({phases: 'C', conn1: 'D'}, 0), 'AC');
  assert.equal(transformerBank({id: 'T', type: 'transformer3ph', params: {phases: 'AC'}, ports: {}}).length, 2);
  const plate = {Snom: 75e3, Vn1: 13800, Vn2: 220, zpct: 3, xr: 2, i0pct: 0, p0pct: 0, fn: 60, conn1: 'Y', conn2: 'Y'}, three = plateModelParams(plate, (v) => v).set, one = plateModelParams({...plate, Snom: 25e3, phases: 'B'}, (v) => v).set;
  for (const k of Object.keys(three)) near(one[k], three[k], 1e-12 * Math.abs(three[k]) + 1e-30, k);   // três unidades de 25 kVA são um banco de 75 kVA
});

test('fluxo: um ramal monofásico com carga de impedância constante, contra o divisor de tensão', async () => {
  // fonte ideal de 13,8 kV; ramal B de impedância Zs = (Z0 + 2·Z1)/3 e carga Z entre a fase b e a terra
  const P = 5e5, Q = 1.5e5, V0 = 13800 * Math.sqrt(2 / 3), r = await flow([grid('g', {flowBus: 'slack'}), C('DF', 'phase_tap', {...pick('ABC', 'g'), b2: 'tb'}, {phases: 'B'}), line('L', 'B', 't', 'x'), load('CP', 'B', 'x', {P, Q, loadModel: 'zip', zp: 1, zq: 1, V0})]);
  assert.ok(r.ok, JSON.stringify(r.diagnostics)); assert.deepEqual(r.diagnostics, []);
  assert.ok(bus(r, 'EQ.a').pins.includes('L.b'), 'os dois lados da derivação são a mesma barra');
  const zl = c.make(5 * (0.35 + 0.24) / 3, W * 5 * 5e-3 / 3), y = c.scale(c.make(P, -Q), 3 / 13800 ** 2), zc = c.div(c.make(1), y), E = c.fromPolar(13800 / S3, -2 * Math.PI / 3), v = c.mul(E, c.div(zc, c.add(zc, zl))), b = bus(r, 'L.b2');
  assert.deepEqual(b.phases.map((x) => x === null), [true, false, true]); assert.equal(b.sequence, null); assert.equal(b.unbalance, null);
  near(b.phases[1].V / c.abs(v), 1, 1e-9); near(wrap(b.phases[1].angle - c.arg(v) * DEG), 0, 1e-7); near(b.V / (S3 * c.abs(v)), 1, 1e-9); near(wrap(b.angle - c.arg(v) * DEG - 120), 0, 1e-7);
  const t = el(r, 'L').terminals[0]; assert.equal(t.phases[0], null); near(t.phases[1].I / c.abs(c.div(v, zc)), 1, 1e-8);
  const source = el(r, 'EQ').terminals[0].phases; near(source[0].I, 0, 1e-9); near(source[2].I, 0, 1e-9);
});

const phasor = (x, dt) => { const N = Math.round(1 / 60 / dt); let re = 0, im = 0; for (let j = x.length - N; j < x.length; j++) { re += x[j] * Math.sin(W * j * dt); im += x[j] * Math.cos(W * j * dt); } return c.make(Math.SQRT2 * re / N, Math.SQRT2 * im / N); };
/** O mesmo desenho em EMT; `points`: [rede, pino que nomeia a barra, fases]. */
async function sameAsEmt(parts, points, {tol = 2e-3, deg = 0.15, tStop = 0.4, dt = 1e-5, phase = 0} = {}) {
  const r = await flow(parts); assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const t = r.totals, S = Math.hypot(t.source.P, t.source.Q); for (const k of ['P', 'Q']) near((t.source[k] - t.load[k] - t.loss[k]) / S, 0, 1e-7, `balanço de ${k}`);
  const list = points.flatMap(([net, pin, set]) => [...set.toLowerCase()].map((k) => [net + k, pin, 'abc'.indexOf(k)]));
  const {signals} = await runModel(model([...parts, ...list.flatMap(([n]) => [C(`VM${n}`, 'voltmeter', {p: n, n: '0', v: `v${n}`}), C(`PR${n}`, 'probe', {u: `v${n}`}, {name: `v${n}`})])], {simulation: {decimation: 1, tStop, dt, steadyStart: true}}), {}, {loader});
  for (const [n, pin, k] of list) { const e = phasor(signals[`v${n}`], dt), f = bus(r, pin).phases[k]; near(c.abs(e) / f.V, 1, tol, `|V| ${n}: EMT ${c.abs(e)}, fluxo ${f.V}`); near(wrap(c.arg(e) * DEG - phase - f.angle), 0, deg, `ângulo ${n}`); }
  return r;
}
const TR = {n1: 13800 / S3, n2: 380 / S3, r1: 5, ll1: 0.06, r2: 0.004, ll2: 5e-5, lm: 300};
/** Alimentador com neutro aterrado: tronco trifásico não transposto, ramal bifásico AB em π com carga entre fases e capacitor, ramal monofásico C com transformador e carga de impedância. */
const FEEDER = () => [grid('g'), line('L1', 'ABC', 'g', 's', {...MATRICES, lineModel: 'pi', sections: 2}), load('CP', 'ABC', 's', {P: 1.5e6, Q: 5e5}),
  C('D1', 'phase_tap', {...pick('ABC', 's'), ...pick('AB', 'q', '2')}, {phases: 'AB'}), line('L2', 'AB', 'q', 'x', {...MATRICES, lineModel: 'pi'}), load('C2', 'AB', 'x', {P: 4e5, Q: 1e5, conn: 'delta'}), load('C3', 'AB', 'x', {P: 3e5, Q: 1e5, conn: 'Y'}),
  C('CB', 'capacitor3ph', {...pick('AB', 'x'), n: '0'}, {phases: 'AB', connection: 'Yg', C: 2e-6}),
  C('D2', 'phase_tap', {...pick('ABC', 's'), c2: 'rc'}, {phases: 'C'}), line('L3', 'C', 'r', 'y', MATRICES),
  C('T', 'transformer3ph', {C: 'yc', c: 'zc'}, {...TR, phases: 'C', grounding1: 'solid', grounding2: 'solid'}), C('RL', 'resistor3ph', {c: 'zc', n: '0'}, {phases: 'C', R: 1.2})];

test('alimentador com ramais AB e C: o fluxo é igual à simulação temporal do mesmo desenho, no Newton e na varredura', async () => {
  const parts = FEEDER(), r = await sameAsEmt(parts, [['s', 'L1.a2', 'ABC'], ['x', 'L2.a2', 'AB'], ['y', 'L3.c2', 'C'], ['z', 'T.c', 'C']]), s = await flow(parts, {solver: {method: 'sweep'}});
  assert.ok(s.ok, JSON.stringify(s.diagnostics)); assert.equal(s.method, 'sweep');
  for (const b of r.buses) b.phases.forEach((f, k) => { const g = s.buses.find((q) => q.id === b.id).phases[k]; if (f === null) return assert.equal(g, null); near(g.V / f.V, 1, 1e-7); near(wrap(g.angle - f.angle), 0, 1e-5); });
  const seq = await flow(parts, {representation: '012'}); assert.ok(seq.ok); assert.equal(bus(seq, 'L2.a2').sequence, null); assert.equal(bus(seq, 'L1.a2').sequence.length, 3);
});

test('uma unidade entre duas fases (Δ–Y) e o triângulo aberto (estrela aberta – triângulo aberto): fluxo igual ao EMT', async () => {
  const D = {...TR, n1: 13800, ll1: 0.15, r1: 12, lm: 900};
  await sameAsEmt([grid('g'), C('D1', 'phase_tap', {...pick('ABC', 'g'), ...pick('BC', 'q', '2')}, {phases: 'BC'}), line('L2', 'BC', 'q', 'x'), C('T', 'transformer3ph', {B: 'xb', C: 'xc', b: 'zb'}, {...D, phases: 'B', conn1: 'D', conn2: 'Y', grounding2: 'solid'}),
    C('RL', 'resistor3ph', {b: 'zb', n: '0'}, {phases: 'B', R: 1})], [['x', 'L2.b2', 'BC'], ['z', 'T.b', 'B']]);
  const open = {...TR, n2: 380, phases: 'AB', conn1: 'Y', conn2: 'D', grounding1: 'solid', ll2: 1.5e-4, r2: 0.012};
  // sem terra no secundário, a referência é a fase c do triângulo aberto
  const r = await sameAsEmt([grid('g'), C('D1', 'phase_tap', {...pick('ABC', 'g'), ...pick('AB', 'q', '2')}, {phases: 'AB'}), line('L2', 'AB', 'q', 'x'), C('T', 'transformer3ph', {...{A: 'xa', B: 'xb'}, ...pick('ABC', 'z')}, open),
    C('RL', 'resistor3ph', pick('ABC', 'z'), {R: 2, connection: 'D'}), ...['a', 'b', 'c'].map((k) => C(`RT${k}`, 'resistor', {p: 'z' + k, n: '0'}, {R: 500}))], [['x', 'L2.a2', 'AB'], ['z', 'T.a', 'ABC']]);
  assert.ok(bus(r, 'T.a').phases.every(Boolean));
});

test('chave de um ramal: pinos e contatos das fases presentes; aberta, o ramal fica sem tensão', async () => {
  const at = (flowState) => [grid('g'), C('SW', 'switch', {...pick('ABC', 'g', ''), p: 'ga', p3: 'gc', n: 'ta', n3: 'tc', a: undefined, b: undefined, c: undefined, g: 'cmd'}, {poles: '3', phases: 'AC', Ron: 0.01, flowState}), C('K', 'constant', {y: 'cmd'}, {value: flowState === 'open' ? 0 : 1}),
    line('L', 'AC', 't', 'x'), load('CP', 'AC', 'x', {conn: 'Y'}), load('C0', 'ABC', 'g')].map((q) => ({...q, ports: Object.fromEntries(Object.entries(q.ports).filter(([, n]) => n !== undefined))}));
  const r = await sameAsEmt(at('auto'), [['x', 'L.a2', 'AC']]); assert.deepEqual(el(r, 'SW').closed, [true, true]);
  const o = await flow(at('open')); assert.ok(o.ok); assert.equal(bus(o, 'L.a2').live, false); assert.deepEqual(codes(o), ['flow-no-reference']);
});

test('curto-circuito: níveis só dos tipos possíveis no ramal, e a falta desenhada igual a V/Z', async () => {
  const base = [grid('g', {flowBus: 'slack'}), C('D1', 'phase_tap', {...pick('ABC', 'g'), ...pick('AB', 'q', '2')}, {phases: 'AB'}), line('L', 'AB', 'q', 'x')];
  const Zs = c.make(5 * (0.35 + 0.24) / 3, W * 5 * 5e-3 / 3), Zm = c.make(5 * (0.35 - 0.12) / 3, W * 5 * 2e-3 / 3), E = 13800 / S3, Rf = 0.5;
  const ag = await flow([...base, C('F', 'fault', {...pick('AB', 'x'), n: '0'}, {phases: 'AB', faultType: 'ag', Rf, Rg: 0})], {analysis: 'short-circuit'}); assert.ok(ag.ok, JSON.stringify(ag.diagnostics));
  near(ag.faults[0].phases[0].I / (E / c.abs(c.add(Zs, c.make(Rf)))), 1, 1e-7); assert.equal(ag.faults[0].phases[2], null); assert.equal(ag.faults[0].sequence, null);
  const level = ag.levels.find((l) => l.bus === bus(ag, 'L.a2').id);
  near(level.single / (E / c.abs(Zs)), 1, 1e-7); near(level.pair / (13800 / c.abs(c.scale(c.sub(Zs, Zm), 2))), 1, 1e-7); assert.equal(level.three, null); assert.equal(level.Scc, null); assert.equal(level.Z1, null);
  // `abc` são todas as fases do ramal: a falta entre as duas
  const ab = await flow([...base, C('F', 'fault', {...pick('AB', 'x'), n: '0'}, {phases: 'AB', faultType: 'abc', Rf})], {analysis: 'short-circuit'}); near(ab.faults[0].phases[1].I / (13800 / c.abs(c.add(c.scale(c.sub(Zs, Zm), 2), c.make(2 * Rf)))), 1, 1e-7);
  const bad = await flow([...base, C('F', 'fault', {...pick('AB', 'x'), n: '0'}, {phases: 'AB', faultType: 'bc'})], {analysis: 'short-circuit'}); assert.deepEqual(codes(bad), ['flow-fault-phases']);
});

test('recusas: sequência positiva, fase trocada, malha na varredura; duas linhas de fases diferentes em paralelo são radiais', async () => {
  const p = await flow(FEEDER(), {representation: 'positive'}); assert.equal(p.ok, false); assert.deepEqual(codes(p), ['flow-lateral']);
  const swap = await flow([grid('g'), C('L', 'line', {b: 'ga', b2: 'xa'}, {...LINE, phases: 'B', grounding: 'solid'}), load('CP', 'ABC', 'g')]); assert.deepEqual(codes(swap), ['flow-phase-order']);
  const two = (set) => [grid('g'), line('L1', 'A', 'g', 'x'), line('L2', set, 'g', 'x'), line('L3', 'C', 'g', 'x'), load('CP', 'ABC', 'x', {conn: 'Y'})];
  const sw = {solver: {method: 'sweep'}}, ok = await flow(two('B'), sw), newton = await flow(two('B')); assert.ok(ok.ok, JSON.stringify(ok.diagnostics)); near(bus(ok, 'CP.a').V / bus(newton, 'CP.a').V, 1, 1e-8);
  assert.deepEqual(codes(await flow(two('AB'), sw)), ['flow-sweep-loop']);
});

test('EMT: as faltas de um ramal e as mensagens de fase ausente', async () => {
  const base = [grid('g'), C('D1', 'phase_tap', {...pick('ABC', 'g'), b2: 'qb'}, {phases: 'B'}), line('L', 'B', 'q', 'x'), C('R', 'resistor3ph', {b: 'xb', n: '0'}, {phases: 'B', R: 400})];
  const run = (F) => runModel(model([...base, F, C('VM', 'voltmeter', {p: 'xb', n: '0', v: 'v'}), C('PR', 'probe', {u: 'v'}, {name: 'v'})], {simulation: {decimation: 1, tStop: 0.1, dt: 2e-5}}), {}, {loader});
  const {signals} = await run(C('F', 'fault', {b: 'xb', n: '0'}, {phases: 'B', faultType: 'abcg', Rf: 0.01, Rg: 0, t_on: 0.05})), half = signals.v.length / 2;
  assert.ok(Math.max(...signals.v.slice(0, half - 5).map(Math.abs)) > 1e4); assert.ok(Math.max(...signals.v.slice(half + 200).map(Math.abs)) < 60);
  await assert.rejects(run(C('F', 'fault', {b: 'xb', n: '0'}, {phases: 'B', faultType: 'ag'})), /fases que o ramal não tem/);
  await assert.rejects(run(C('F', 'fault', {b: 'xb', n: '0'}, {phases: 'B', faultType: 'abc'})), /precisa de duas fases/);
  await assert.rejects(run(C('F', 'fault', {b: 'xb', n: '0'}, {phases: 'BA', faultType: 'abcg'})), /phases inválido/);
});

test('EMT: no comando vetorial de um ramal o faultType escondido não conta; nos outros modos a fase ausente é recusada', async () => {
  const base = [grid('g'), C('D1', 'phase_tap', {...pick('ABC', 'g'), b2: 'qb'}, {phases: 'B'}), line('L', 'B', 'q', 'x'), C('R', 'resistor3ph', {b: 'xb', n: '0'}, {phases: 'B', R: 400}), C('ON', 'constant', {y: 'on'}, {value: '[1 1]'}), C('S', 'constant', {y: 's'}, {value: 1})];
  const run = (params, cmd = 'on') => runModel(model([...base, C('F', 'fault', {b: 'xb', n: '0', ...(cmd && {cmd})}, {phases: 'B', Rf: 0.01, Rg: 0.01, ...params}), C('VM', 'voltmeter', {p: 'xb', n: '0', v: 'v'}), C('PR', 'probe', {u: 'v'}, {name: 'v'})], {simulation: {decimation: 1, tStop: 0.01, dt: 2e-5}}), {}, {loader});
  const [bg, ...others] = await Promise.all(['bg', 'abcg', 'ag', 'ca'].map((faultType) => run({control: 'vector', faultType})));
  assert.ok(Math.max(...bg.signals.v.map(Math.abs)) < 100);
  for (const o of others) assert.deepEqual(Array.from(o.signals.v), Array.from(bg.signals.v));
  await assert.rejects(run({control: 'time', faultType: 'ag', t_on: 0}, null), /fases que o ramal não tem/);
  await assert.rejects(run({control: 'signal', faultType: 'ag'}, 's'), /fases que o ramal não tem/);
});
