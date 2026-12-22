// Etapa C4 (parte 2): banco trifásico R/L/C (capacitor3ph, inductor3ph, resistor3ph). Portas por perfil, compilação em três elementos monofásicos (derivação Y/Yg/Δ e série), valor por elemento
// vindo da potência nominal (Qn/Pn, Vn de linha, fnom) e conferência por simulação EMT: o banco entrega a potência nominal na tensão nominal.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {toNetlist, shuntBank} from '../assets/js/fastsim/model.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {fromJSON, componentPorts, createDocument} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {applyTransfer} from '../assets/js/editor/transfer-apply.js';
import {compileMap, groupsOf, neutralCarry} from '../assets/js/editor/port-profile.js';
import {capacitanceFromQ, resistanceFromP} from '../assets/js/editor/shunt-equivalents.js';
import {C, makeLoader} from './helpers/harness.mjs';
import {diagramOf} from './helpers/diagram-builder.mjs';

const reg = createFastSimRegistry();
const dir = mkdtempSync(join(tmpdir(), 'eevl-c4b-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const ids = (type, params) => componentPorts(reg, {type, params}).map((p) => p.id).sort();
const TYPES = ['capacitor3ph', 'inductor3ph', 'resistor3ph'];

for (const type of TYPES) {
  test(`${type}: portas por papel, ligação e perfil`, () => {
    assert.deepEqual(ids(type, {}), ['a', 'b', 'c']);
    assert.deepEqual(ids(type, {connection: 'D'}), ['a', 'b', 'c']);
    assert.deepEqual(ids(type, {connection: 'Yg'}), ['a', 'b', 'c', 'n']);
    assert.deepEqual(ids(type, {role: 'series'}), ['a', 'a2', 'b', 'b2', 'c', 'c2']);
    assert.deepEqual(ids(type, {view: 'uni'}), ['P']);
    assert.deepEqual(ids(type, {view: 'uni', connection: 'Yg'}), ['N', 'P']);
    assert.deepEqual(ids(type, {view: 'uni', role: 'series'}), ['P', 'Q']);
    const p = componentPorts(reg, {type, params: {view: 'uni', role: 'series'}});
    assert.deepEqual(p.map((q) => [q.kind, q.domain]), [['bundle', 'b.e#ABC'], ['bundle', 'b.e#ABC']]);
    assert.deepEqual(compileMap(type, {view: 'uni'}, 'P'), {conductors: {A: 'a', B: 'b', C: 'c'}});
    assert.deepEqual(compileMap(type, {view: 'uni', role: 'series'}, 'Q'), {conductors: {A: 'a2', B: 'b2', C: 'c2'}});
    assert.deepEqual(compileMap(type, {view: 'uni', connection: 'Yg'}, 'N'), {pin: 'n'});
    assert.equal(groupsOf(type, {view: 'uni'})[0].neutral, null);
  });
}

const netlist = (parts) => toNetlist({diagram: fromJSON(diagramOf(reg, parts), reg).toJSON()}, reg);
const bank = (type, ports, params) => shuntBank({id: 'B', type, ports, params});   // o que a compilação faz com o componente, sem simular

test('compilação em derivação: Y (neutro isolado), Yg (pino n) e Δ viram três elementos com os valores do elemento', () => {
  const y = bank('capacitor3ph', {a: 'a', b: 'b', c: 'c'}, {C: '2e-6', v0: '5', rser: '0.1'});
  assert.deepEqual(y.map((c) => [c.id, c.type, c.params.C, c.params.v0, c.params.rser]), ['a', 'b', 'c'].map((k) => [`B_${k}`, 'capacitor', '2e-6', '5', '0.1']));
  assert.ok(y.every((c) => c.ports.n === 'B.n'), 'neutro comum, nó próprio (isolado)');
  assert.ok(y.every((c) => !('role' in c.params) && !('connection' in c.params) && !('view' in c.params)));
  const yg = bank('inductor3ph', {a: 'a', b: 'b', c: 'c', n: '0'}, {connection: 'Yg', L: '3e-3'});
  assert.ok(yg.every((c) => c.type === 'inductor' && c.params.L === '3e-3' && c.ports.n === '0'));
  const d = bank('resistor3ph', {a: 'a', b: 'b', c: 'c'}, {connection: 'D', R: '7'});
  assert.deepEqual(d.map((c) => [c.ports.p, c.ports.n]), [['a', 'b'], ['b', 'c'], ['c', 'a']]);
  const ser = bank('resistor3ph', {a: 'a', b: 'b', c: 'c', a2: 'x', b2: 'y', c2: 'z'}, {role: 'series', R: '2'});
  assert.deepEqual(ser.map((c) => [c.ports.p, c.ports.n]), [['a', 'x'], ['b', 'y'], ['c', 'z']]);
});
test('entrada por potência: o valor por elemento sai do shunt-equivalents; entradas inválidas dão erro com o nome do campo', () => {
  const pw = {input: 'power', Qn: '1.2e6', Vn: '13800', fnom: '60'};
  for (const [connection, c] of [['Y', capacitanceFromQ({Qn: 1.2e6, VL: 13800, fn: 60})], ['D', capacitanceFromQ({Qn: 1.2e6, VL: 13800, fn: 60, connection: 'D'})]]) {
    const els = bank('capacitor3ph', {a: 'a', b: 'b', c: 'c'}, {...pw, connection});
    assert.ok(els.every((e) => Math.abs(Number(e.params.C) - c) <= 1e-12 * c), connection);
  }
  const r = bank('resistor3ph', {a: 'a', b: 'b', c: 'c'}, {input: 'power', Pn: '1.2e6', Vn: '13800', connection: 'D'});
  assert.ok(Math.abs(Number(r[0].params.R) - resistanceFromP({Pn: 1.2e6, VL: 13800, connection: 'D'})) < 1e-9);
  assert.throws(() => bank('capacitor3ph', {a: 'a', b: 'b', c: 'c'}, {...pw, Qn: '0'}), /Qn deve ser um número positivo/);
  assert.throws(() => bank('capacitor3ph', {a: 'a', b: 'b', c: 'c'}, {...pw, fnom: 'x'}), /fnom/);
  assert.throws(() => bank('capacitor3ph', {a: 'a', b: 'b', c: 'c'}, {...pw, role: 'series'}), /só para o banco em derivação/);
});

// ---- EMT: o banco entrega a potência nominal na tensão nominal ----
const SIM = {tStop: 0.12, dt: 5e-6, decimation: 1};
const run = (d) => runModel({format: 'eevl-fastsim-model', version: 1, diagram: d, simulation: SIM}, {}, {loader});
const grid = (load) => [C('VS', 'vsine3', {a: 'sa', b: 'sb', c: 'sc', n: '0'}, {Vll: '13800', f: '60', phase: '0'}),
  ...['a', 'b', 'c'].flatMap((k) => [C('Rl' + k, 'resistor', {p: 's' + k, n: 'q' + k}, {R: '0.5'}), C('Ll' + k, 'inductor', {p: 'q' + k, n: 'm' + k}, {L: '1e-3', rpar: '1e7'}), C('AM' + k, 'ammeter', {p: 'm' + k, n: 't' + k, i: 'i' + k}, {output: true}), C('VM' + k, 'voltmeter', {p: 't' + k, v: 'v' + k}, {output: true}), C('PRi' + k, 'probe', {u: 'i' + k}, {name: 'i' + k}), C('PRv' + k, 'probe', {u: 'v' + k}, {name: 'v' + k})]),
  ...load];
function powers(S, cyc) {
  const n = S.va.length, from = n - cyc;
  let P = 0, Q = 0;
  for (let k = from; k < n; k++) { P += S.va[k] * S.ia[k] + S.vb[k] * S.ib[k] + S.vc[k] * S.ic[k]; Q += ((S.vb[k] - S.vc[k]) * S.ia[k] + (S.vc[k] - S.va[k]) * S.ib[k] + (S.va[k] - S.vb[k]) * S.ic[k]) / Math.sqrt(3); }
  return {P: P / cyc, Q: Q / cyc};
}
const CYC = Math.round(2 / 60 / SIM.dt);
for (const connection of ['Y', 'Yg', 'D']) {
  test(`capacitor3ph ${connection}: 1,2 Mvar a 13,8 kV e 60 Hz entregue na simulação EMT`, async () => {
    // laço de capacitores em Δ: rser regulariza o DC, e a conta de C o inclui
    const ports = {a: 'ta', b: 'tb', c: 'tc', ...(connection === 'Yg' ? {n: '0'} : {})};
    const S = (await run(diagramOf(reg, grid([C('B', 'capacitor3ph', ports, {connection, input: 'power', Qn: '1.2e6', Vn: '13800', fnom: '60', ...(connection === 'D' ? {rser: '0.05'} : {})})])))).signals;
    const {P, Q} = powers(S, CYC);
    assert.ok(Math.abs(-Q - 1.2e6) / 1.2e6 < 1.5e-2, `Q=${Q}`);   // capacitivo: absorve Q negativo (a impedância da fonte, 0,5 Ω + 1 mH, explica o resto)
    assert.ok(Math.abs(P) < 1.5e-2 * 1.2e6, `P=${P}`);
  });
}
test('resistor3ph Δ: 1,2 MW na tensão nominal; e o banco no perfil uni é a mesma resposta do convencional', async () => {
  const conv = grid([C('B', 'resistor3ph', {a: 'ta', b: 'tb', c: 'tc'}, {connection: 'D', input: 'power', Pn: '1.2e6', Vn: '13800'})]);
  const uni = grid([C('JM', 'mux', {u1: 'ta', u2: 'tb', u3: 'tc', y: 'BT'}, {n: 3, as: 'bundle', conductors: 'ABC'}), C('B', 'resistor3ph', {P: 'BT'}, {connection: 'D', input: 'power', Pn: '1.2e6', Vn: '13800', view: 'uni'})]);
  const a = (await run(diagramOf(reg, conv))).signals, b = (await run(diagramOf(reg, uni))).signals;
  const {P, Q} = powers(a, CYC);
  assert.ok(Math.abs(P - 1.2e6) / 1.2e6 < 1.5e-2 && Math.abs(Q) < 1.5e-2 * 1.2e6, `P=${P} Q=${Q}`);
  const F = Math.max(...a.ia.map(Math.abs));
  for (const n of ['ia', 'ib', 'ic', 'va']) for (let k = 0; k < a[n].length; k++) assert.ok(Math.abs(a[n][k] - b[n][k]) <= 1e-12 * Math.max(F, 1e4) + 1e-9 * Math.abs(a[n][k]), `${n}[${k}]`);
});
test('série: três resistores de 2 Ω entre fonte e carga derrubam a tensão por fase (queda = R·I)', async () => {
  const parts = [C('VS', 'vsine3', {a: 'sa', b: 'sb', c: 'sc', n: '0'}, {Vll: '380', f: '60', phase: '0'}), C('B', 'resistor3ph', {a: 'sa', b: 'sb', c: 'sc', a2: 'xa', b2: 'xb', c2: 'xc'}, {role: 'series', R: '2'}),
    ...['a', 'b', 'c'].flatMap((k) => [C('RL' + k, 'resistor', {p: 'x' + k, n: '0'}, {R: '8'}), C('VM' + k, 'voltmeter', {p: 'x' + k, v: 'v' + k}, {output: true}), C('PRv' + k, 'probe', {u: 'v' + k}, {name: 'v' + k})])];
  const S = (await run(diagramOf(reg, parts))).signals, pk = Math.max(...S.va.map(Math.abs));
  assert.ok(Math.abs(pk - 380 * Math.sqrt(2 / 3) * 8 / 10) / pk < 1e-3, `pico ${pk}`);   // divisor 8/(8+2)
});

test('neutro do Yg acompanha a troca de perfil; Y e Δ não têm neutro para levar', () => {
  assert.deepEqual(neutralCarry('capacitor3ph', {connection: 'Yg'}, {connection: 'Yg', view: 'uni'}), {n: 'N'});
  assert.deepEqual(neutralCarry('resistor3ph', {connection: 'Yg', view: 'uni'}, {connection: 'Yg'}), {N: 'n'});
  assert.deepEqual(neutralCarry('inductor3ph', {connection: 'Y'}, {connection: 'Y', view: 'uni'}), {});
});
test('transferência conv -> uni -> conv do banco Yg: o fio do neutro vai para N e volta, a resposta não muda, um desfazer por passo', async () => {
  const parts = grid([C('B', 'capacitor3ph', {a: 'ta', b: 'tb', c: 'tc', n: '0'}, {connection: 'Yg', input: 'power', Qn: '1.2e6', Vn: '13800', fnom: '60'})]);
  const doc = createDocument({registry: reg, state: fromJSON(diagramOf(reg, parts), reg).state}), stack = createCommandStack(doc), env = {doc, stack, registry: reg};
  const asDiagram = () => ({format: 'eevl-editor-document', version: 4, domain: 'fastsim', components: doc.state.components, junctions: doc.state.junctions, wires: doc.state.wires, meta: {}, counters: doc.state.counters});
  const ref = (await run(asDiagram())).signals, before = JSON.stringify(doc.state);
  const at = (pin) => doc.state.wires.filter((w) => [w.from, w.to].some((e) => e.componentId === 'B' && e.portId === pin)).length;
  applyTransfer(env, ['B'], 'uni', {choices: {'B.P': 'insert-adapters'}});
  assert.equal(doc.getComponent('B').params.view, 'uni');
  assert.ok(at('N') >= 1 && at('P') >= 1 && at('n') === 0);
  const F = ref.ia.reduce((m, v) => Math.max(m, Math.abs(v)), 1);
  const same = (b) => { for (const n of ['ia', 'ib', 'ic', 'va']) for (let k = 0; k < ref[n].length; k++) assert.ok(Math.abs(ref[n][k] - b[n][k]) <= 1e-9 * F + 1e-9 * Math.abs(ref[n][k]), `${n}[${k}]`); };
  same((await run(asDiagram())).signals);
  const mid = JSON.stringify(doc.state);
  applyTransfer(env, ['B'], 'conv');
  assert.equal(doc.getComponent('B').params.view, 'conv');
  assert.ok(at('n') >= 1 && at('a') >= 1);
  same((await run(asDiagram())).signals);
  stack.undo(); assert.equal(JSON.stringify(doc.state), mid);
  stack.undo(); assert.equal(JSON.stringify(doc.state), before);
});
