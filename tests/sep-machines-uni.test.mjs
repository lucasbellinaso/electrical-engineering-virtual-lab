// Etapa C3 (parte 2): máquinas trifásicas no perfil unifilar. induction_motor, pmsm e wfsm com view='uni' têm a porta agrupada S (b.e#ABC) no lugar de a, b, c (sem neutro: o ponto de
// estrela é interno); eixo, theta e campo seguem iguais. A compilação achata S em a, b, c, então a netlist e a resposta física são as do convencional.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {toNetlist} from '../assets/js/fastsim/model.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {fromJSON, componentPorts, createDocument} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {compileMap, groupsOf} from '../assets/js/editor/port-profile.js';
import {planTransfer} from '../assets/js/editor/transfer.js';
import {applyTransfer} from '../assets/js/editor/transfer-apply.js';
import {C, makeLoader} from './helpers/harness.mjs';
import {diagramOf} from './helpers/diagram-builder.mjs';

const reg = createFastSimRegistry();
const dir = mkdtempSync(join(tmpdir(), 'eevl-c3m-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const ids = (type, params) => componentPorts(reg, {type, params}).map((p) => p.id).sort();
const str = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)]));
const IM = str({Rs: 1.405, Rr: 1.395, Ls: 5.839e-3, Lr: 5.839e-3, Lm: 0.1722, p: 2, J: 0.05, B: 0.005});
const PM = str({Rs: 0.5, Ls: 5e-3, lambda: 0.1, p: 4, J: 0.01, B: 1e-3, w0: 100});

test('portas: convencional intacto; unifilar troca a, b, c por S (b.e#ABC) e mantém eixo, theta, campo', () => {
  assert.deepEqual(ids('induction_motor', {}), ['a', 'b', 'c', 'shaft']);
  assert.deepEqual(ids('induction_motor', {view: 'uni'}), ['S', 'shaft']);
  assert.deepEqual(ids('pmsm', {view: 'uni'}), ['S', 'shaft', 'theta']);
  assert.deepEqual(ids('wfsm', {view: 'uni'}), ['S', 'f', 'fn', 'shaft', 'theta']);
  assert.deepEqual(ids('wfsm', {}), ['a', 'b', 'c', 'f', 'fn', 'shaft', 'theta']);
  for (const t of ['induction_motor', 'pmsm', 'wfsm']) {
    const s = componentPorts(reg, {type: t, params: {view: 'uni'}}).find((p) => p.id === 'S');
    assert.deepEqual([s.kind, s.domain], ['bundle', 'b.e#ABC']);
    assert.deepEqual(compileMap(t, {view: 'uni'}, 'S'), {conductors: {A: 'a', B: 'b', C: 'c'}});
    assert.equal(groupsOf(t, {view: 'uni'})[0].neutral, null);
  }
});

const src = [C('Vs', 'vsine3', {a: 'na', b: 'nb', c: 'nc', n: '0'}, {Vll: '380', f: '60', phase: '0'}), ...['a', 'b', 'c'].map((x) => C(`A${x}`, 'ammeter', {p: `n${x}`, n: `m${x}`, i: `i${x}`}, {output: true}))];
const sensors = [C('SP', 'speed_sensor', {p: 'sh', w: 'w'}), C('PRw', 'probe', {u: 'w'}, {name: 'w'}), ...['a', 'b', 'c'].map((x) => C(`PR${x}`, 'probe', {u: `i${x}`}, {name: `i${x}`}))];
const SIGS = ['ia', 'ib', 'ic', 'w'];
function circuit(type, params, uni) {
  const P = [...src, ...sensors];
  if (uni) P.push(C('JM', 'mux', {u1: 'ma', u2: 'mb', u3: 'mc', y: 'BM'}, {n: 3, as: 'bundle', conductors: 'ABC'}), C('M', type, {S: 'BM', shaft: 'sh', ...(type === 'pmsm' ? {theta: 'th'} : {})}, {...params, view: 'uni'}));
  else P.push(C('M', type, {a: 'ma', b: 'mb', c: 'mc', shaft: 'sh', ...(type === 'pmsm' ? {theta: 'th'} : {})}, params));
  return P;
}
const SIM = {tStop: 0.15, dt: 5e-5, decimation: 1};
const run = (d) => runModel({format: 'eevl-fastsim-model', version: 1, diagram: d, simulation: SIM}, {}, {loader});
const peak = (a) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
function same(a, b, names) {
  for (const n of names) {
    const F = peak(a.signals[n]);
    assert.ok(F > 0.1, `${n}: F=${F}`);
    for (let k = 0; k < a.signals[n].length; k++) assert.ok(Math.abs(a.signals[n][k] - b.signals[n][k]) <= 1e-12 * F + 1e-9 * Math.abs(a.signals[n][k]), `${n}[${k}]`);
  }
}
const canon = (nl) => { const m = new Map(); return [...nl.components].sort((x, y) => (x.id < y.id ? -1 : 1)).map((c) => [c.id, c.type, Object.keys(c.ports).sort().map((k) => { const v = c.ports[k]; if (!m.has(v)) m.set(v, m.size); return [k, m.get(v)]; })]); };
const netlist = (parts) => toNetlist({diagram: fromJSON(diagramOf(reg, parts), reg).toJSON()}, reg);

for (const [type, params] of [['induction_motor', IM], ['pmsm', PM]]) {
  test(`${type}: netlist achatada sem mux nem view e resposta igual à do convencional`, async () => {
    const uni = netlist(circuit(type, params, true)), conv = netlist(circuit(type, params, false));
    assert.ok(!uni.components.some((c) => c.type === 'mux'));
    assert.ok(!('view' in uni.components.find((c) => c.id === 'M').params));
    assert.deepEqual(canon(uni), canon(conv));
    same(await run(diagramOf(reg, circuit(type, params, false))), await run(diagramOf(reg, circuit(type, params, true))), type === 'pmsm' ? ['ia', 'ib', 'ic'] : SIGS);
  });
}
test('sensibilidade: trocar duas fases na porta S inverte o sentido de giro do motor', async () => {
  const swapped = circuit('induction_motor', IM, true).map((c) => (c.id === 'JM' ? {...c, ports: {...c.ports, u2: 'mc', u3: 'mb'}} : c));
  const a = await run(diagramOf(reg, circuit('induction_motor', IM, false))), b = await run(diagramOf(reg, swapped));
  assert.ok(a.signals.w.at(-1) > 10 && b.signals.w.at(-1) < -10, `${a.signals.w.at(-1)} ${b.signals.w.at(-1)}`);
});

const setup = (parts) => { const doc = createDocument({registry: reg, state: fromJSON(diagramOf(reg, parts), reg).state}); return {doc, stack: createCommandStack(doc), registry: reg}; };
const asDiagram = (doc) => ({format: 'eevl-editor-document', version: 4, domain: 'fastsim', components: doc.state.components, junctions: doc.state.junctions, wires: doc.state.wires, meta: {}, counters: doc.state.counters});

test('transferência conv -> uni -> conv do motor: um desfazer cada e a resposta física não muda', async () => {
  const env = setup(circuit('induction_motor', IM, false)), {doc, stack} = env, before = JSON.stringify(doc.state), ref = await run(asDiagram(doc));
  const plan = planTransfer(doc.state, ['M'], 'uni');
  applyTransfer(env, ['M'], 'uni', {choices: Object.fromEntries(plan.decisions.map((d) => [`${d.id}.${d.group}`, 'insert-adapters']))});
  assert.equal(doc.getComponent('M').params.view, 'uni');
  assert.ok(doc.state.components.some((c) => c.type === 'mux'), 'a porta S ganha um adaptador (Juntar) das três redes');
  same(ref, await run(asDiagram(doc)), SIGS);
  const mid = JSON.stringify(doc.state);
  applyTransfer(env, ['M'], 'conv');
  assert.equal(doc.getComponent('M').params.view, 'conv');
  same(ref, await run(asDiagram(doc)), SIGS);
  stack.undo(); assert.equal(JSON.stringify(doc.state), mid);
  stack.undo(); assert.equal(JSON.stringify(doc.state), before);
});

// ---- WFSM com excitação não nula (sugestão da revisão da #628): corrente de campo, velocidade e correntes de estator nos dois perfis ----
const WM = 2 * Math.PI * 60 / 2;
const WF = str({Rs: 0.1, Ls: 0.0128, Maf: 0.1, Rf: 10, Lf: 4, p: 2, J: 1e6, B: 0, w0: WM});
function wfsmCircuit(uni) {
  const P = [C('F', 'vdc', {p: 'fs', n: '0'}, {V: '48'}), C('Af', 'ammeter', {p: 'fs', n: 'f', i: 'iff'}, {output: true}), C('PRf', 'probe', {u: 'iff'}, {name: 'iff'}),
    ...['a', 'b', 'c'].flatMap((x) => [C('R' + x, 'resistor', {p: 'm' + x, n: 'n0'}, {R: '5'}), C('A' + x, 'ammeter', {p: 'n' + x, n: 'm' + x, i: 'i' + x}, {output: true}), C('PR' + x, 'probe', {u: 'i' + x}, {name: 'i' + x})]),
    C('G', 'ground', {p: 'n0'}), C('SP', 'speed_sensor', {p: 'sh', w: 'w'}), C('PRw', 'probe', {u: 'w'}, {name: 'w'}), C('PRt', 'probe', {u: 'th'}, {name: 'th'})];
  if (uni) P.push(C('JM', 'mux', {u1: 'na', u2: 'nb', u3: 'nc', y: 'BM'}, {n: 3, as: 'bundle', conductors: 'ABC'}), C('M', 'wfsm', {S: 'BM', shaft: 'sh', theta: 'th', f: 'f', fn: '0'}, {...WF, view: 'uni'}));
  else P.push(C('M', 'wfsm', {a: 'na', b: 'nb', c: 'nc', shaft: 'sh', theta: 'th', f: 'f', fn: '0'}, WF));
  return P;
}
test('wfsm: gerador com campo em 48 V — correntes de campo e de estator e velocidade iguais nos dois perfis', async () => {
  const sim = (d) => runModel({format: 'eevl-fastsim-model', version: 1, diagram: d, simulation: {tStop: 0.5, dt: 1e-4, decimation: 4}}, {}, {loader});
  const a = await sim(diagramOf(reg, wfsmCircuit(false))), b = await sim(diagramOf(reg, wfsmCircuit(true)));
  assert.ok(peak(a.signals.iff) > 1 && peak(a.signals.ia) > 1 && peak(a.signals.w) > 10, 'excitação e carga não triviais');
  same(a, b, ['iff', 'ia', 'ib', 'ic', 'w']);
});
