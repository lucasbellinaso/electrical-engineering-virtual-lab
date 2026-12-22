// Etapa C3 (parte 1): fontes trifásicas no perfil unifilar. vsine3p / isine3p com view='uni' têm a porta agrupada S (b.e#ABC) e o neutro comum Sn, que amarra os três retornos
// (an, bn, cn). Verifica portas, compilação (mesma resposta física do convencional) e a transferência atômica com o adaptador de neutro.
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
const dir = mkdtempSync(join(tmpdir(), 'eevl-c3-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const ids = (type, params) => componentPorts(reg, {type, params}).map((p) => p.id).sort();

for (const type of ['vsine3p', 'isine3p']) {
  test(`${type}: perfil convencional intacto; unifilar tem S (b.e#ABC) e Sn`, () => {
    assert.deepEqual(ids(type, {}), ['a', 'an', 'b', 'bn', 'c', 'cn']);
    assert.deepEqual(ids(type, {view: 'uni'}), ['S', 'Sn']);
    const p = componentPorts(reg, {type, params: {view: 'uni'}});
    assert.deepEqual([p[0].kind, p[0].domain, p[1].kind], ['bundle', 'b.e#ABC', 'electrical']);
    assert.deepEqual(compileMap(type, {view: 'uni'}, 'S'), {conductors: {A: 'a', B: 'b', C: 'c'}});
    assert.deepEqual(compileMap(type, {view: 'uni'}, 'Sn'), {pins: ['an', 'bn', 'cn']});
  });
}

const SIM = {tStop: 0.1, dt: 5e-5, decimation: 1};
const run = (d) => runModel({format: 'eevl-fastsim-model', version: 1, diagram: d, simulation: SIM}, {}, {loader});
const load = (k) => ({a: [8, 20e-3], b: [12, 35e-3], c: [20, 10e-3]}[k]);
const SIGS = ['ia', 'ib', 'ic', 'iN', 'vn'];
const probes = () => SIGS.map((sg) => C(`PR_${sg}`, 'probe', {u: sg}, {name: sg}));
/** fonte de tensão 3φ -> amperímetros -> carga RL desequilibrada em Y; o neutro da carga volta pelo neutro da fonte, aterrado por 3 Ω. */
function vcircuit(uni) {
  const P = [];
  if (uni) P.push(C('V', 'vsine3p', {S: 'BS', Sn: 'N'}, {Vpk: '311', f: '60', view: 'uni'}), C('SX', 'demux', {u: 'BS', y1: 'sa', y2: 'sb', y3: 'sc'}, {n: 3, as: 'bundle', conductors: 'ABC'}));
  else P.push(C('V', 'vsine3p', {a: 'sa', b: 'sb', c: 'sc', an: 'N', bn: 'N', cn: 'N'}, {Vpk: '311', f: '60'}));
  P.push(C('Rg', 'resistor', {p: 'N', n: '0'}, {R: '3'}), C('AMn', 'ammeter', {p: 'Mn', n: 'N', i: 'iN'}, {output: true}), C('VMn', 'voltmeter', {p: 'Mn', v: 'vn'}, {output: true}));
  for (const k of ['a', 'b', 'c']) P.push(C(`AM${k}`, 'ammeter', {p: `s${k}`, n: `x${k}`, i: `i${k}`}, {output: true}), C(`R${k}`, 'resistor', {p: `x${k}`, n: `m${k}`}, {R: String(load(k)[0])}), C(`L${k}`, 'inductor', {p: `m${k}`, n: 'Mn'}, {L: String(load(k)[1]), rpar: '1e6'}));
  return [...P, ...probes()];
}
/** fonte de corrente 3φ (retornos ao terra) -> resistências em estrela aterrada. */
function icircuit(uni) {
  const P = [];
  if (uni) P.push(C('I', 'isine3p', {S: 'BS', Sn: '0'}, {Ipk: '2', f: '60', view: 'uni'}), C('SX', 'demux', {u: 'BS', y1: 'sa', y2: 'sb', y3: 'sc'}, {n: 3, as: 'bundle', conductors: 'ABC'}));
  else P.push(C('I', 'isine3p', {a: 'sa', b: 'sb', c: 'sc', an: '0', bn: '0', cn: '0'}, {Ipk: '2', f: '60'}));
  for (const k of ['a', 'b', 'c']) P.push(C(`R${k}`, 'resistor', {p: `s${k}`, n: '0'}, {R: String(load(k)[0])}), C(`VM${k}`, 'voltmeter', {p: `s${k}`, v: `v${k}`}, {output: true}));
  return [...P, ...['va', 'vb', 'vc'].map((sg) => C(`PR_${sg}`, 'probe', {u: sg}, {name: sg}))];
}
const peak = (a) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
function same(a, b, names) {
  const F = Math.max(...names.map((n) => peak(a.signals[n])));
  assert.ok(F > 0.1, `F=${F}`);
  for (const n of names) for (let k = 0; k < a.signals[n].length; k++) assert.ok(Math.abs(a.signals[n][k] - b.signals[n][k]) <= 1e-12 * F + 1e-9 * Math.abs(a.signals[n][k]), `${n}[${k}]`);
}
const canon = (nl) => { const m = new Map(); return [...nl.components].sort((x, y) => (x.id < y.id ? -1 : 1)).map((c) => [c.id, c.type, Object.keys(c.ports).sort().map((k) => { const v = c.ports[k]; if (!m.has(v)) m.set(v, m.size); return [k, m.get(v)]; })]); };
const netlist = (parts) => toNetlist({diagram: fromJSON(diagramOf(reg, parts), reg).toJSON()}, reg);

test('fonte de tensão: netlist unifilar achatada == convencional (retornos amarrados) e respostas iguais', async () => {
  const conv = netlist(vcircuit(false)), uni = netlist(vcircuit(true));
  assert.ok(!uni.components.some((c) => c.type === 'mux' || c.type === 'demux'));
  assert.ok(!('view' in uni.components.find((c) => c.id === 'V').params));
  assert.deepEqual(canon(uni), canon(conv));
  same(await run(diagramOf(reg, vcircuit(false))), await run(diagramOf(reg, vcircuit(true))), SIGS);
});
test('fonte de corrente: netlist e respostas iguais', async () => {
  assert.deepEqual(canon(netlist(icircuit(true))), canon(netlist(icircuit(false))));
  same(await run(diagramOf(reg, icircuit(false))), await run(diagramOf(reg, icircuit(true))), ['va', 'vb', 'vc']);
});
test('sensibilidade: trocar duas fases no Separar muda a resposta da fonte de tensão', async () => {
  const swapped = vcircuit(true).map((c) => (c.id === 'SX' ? {...c, ports: {...c.ports, y2: 'sc', y3: 'sb'}} : c));
  const a = await run(diagramOf(reg, vcircuit(false))), b = await run(diagramOf(reg, swapped));
  assert.ok(Math.max(...a.signals.ia.map((v, k) => Math.abs(v - b.signals.ia[k])), ...a.signals.ib.map((v, k) => Math.abs(v - b.signals.ib[k]))) > 0.5);
});

// ---- transferência ----
const setup = (parts) => { const doc = createDocument({registry: reg, state: fromJSON(diagramOf(reg, parts), reg).state}); return {doc, stack: createCommandStack(doc), registry: reg}; };
const asDiagram = (doc) => ({format: 'eevl-editor-document', version: 4, domain: 'fastsim', components: doc.state.components, junctions: doc.state.junctions, wires: doc.state.wires, meta: {}, counters: doc.state.counters});

test('transferência conv -> uni da fonte: retornos na mesma rede convertem, a resposta física é a mesma, um desfazer', async () => {
  const env = setup(vcircuit(false)), {doc, stack} = env, before = JSON.stringify(doc.state), ref = await run(asDiagram(doc));
  const plan = planTransfer(doc.state, ['V'], 'uni', {registry: reg});
  assert.deepEqual(plan.decisions.filter((d) => d.reason === 'neutral-not-common'), []);
  const choices = Object.fromEntries(plan.decisions.map((d) => [`${d.id}.${d.group}`, 'insert-adapters']));
  applyTransfer(env, ['V'], 'uni', {choices});
  assert.equal(doc.getComponent('V').params.view, 'uni');
  // os três fios dos retornos seguem na porta Sn
  assert.ok(doc.state.wires.filter((w) => [w.from, w.to].some((e) => e.componentId === 'V' && e.portId === 'Sn')).length >= 1);
  same(ref, await run(asDiagram(doc)), SIGS);
  stack.undo(); assert.equal(JSON.stringify(doc.state), before);
});
test('transferência uni -> conv: o neutro comum vira três retornos amarrados por fios, sem nada flutuando', async () => {
  const env = setup(vcircuit(true)), {doc, stack} = env, before = JSON.stringify(doc.state), ref = await run(asDiagram(doc));
  applyTransfer(env, ['V'], 'conv');
  assert.equal(doc.getComponent('V').params.view, 'conv');
  const at = (pin) => doc.state.wires.filter((w) => [w.from, w.to].some((e) => e.componentId === 'V' && e.portId === pin)).length;
  assert.ok(at('an') >= 1 && at('bn') >= 1 && at('cn') >= 1, `${at('an')} ${at('bn')} ${at('cn')}`);
  same(ref, await run(asDiagram(doc)), SIGS);
  stack.undo(); assert.equal(JSON.stringify(doc.state), before);
});
test('retornos em redes diferentes: conv -> uni muda o circuito, então pede decisão (neutral-not-common) e não converte sozinho', () => {
  const P = vcircuit(false).map((c) => (c.id === 'V' ? {...c, ports: {...c.ports, bn: 'N2', cn: 'N3'}} : c)).concat(C('Rx2', 'resistor', {p: 'N2', n: '0'}, {R: '1'}), C('Rx3', 'resistor', {p: 'N3', n: '0'}, {R: '1'}));
  const st = fromJSON(diagramOf(reg, P), reg).state, plan = planTransfer(st, ['V'], 'uni', {registry: reg});
  assert.equal(plan.ok, false);
  assert.ok(plan.decisions.some((d) => d.id === 'V' && d.reason === 'neutral-not-common' && !d.options.includes('insert-adapters')));
  const env = setup(P);
  assert.throws(() => applyTransfer(env, ['V'], 'uni', {}), (e) => e.code === 'transfer-undecided');
  assert.throws(() => applyTransfer(env, ['V'], 'uni', {choices: {'V.S': 'insert-adapters'}}), (e) => e.code === 'transfer-undecided');
  applyTransfer(env, ['V'], 'uni', {choices: {'V.S': 'keep-conventional'}});
  assert.equal(env.doc.getComponent('V').params.view ?? 'conv', 'conv');
});
test('grupos do perfil: um lado S com neutro de três pinos', () => {
  const g = groupsOf('vsine3p', {view: 'uni'});
  assert.deepEqual(g.map((s) => [s.group, s.pins, s.neutral.id, s.neutral.pins]), [['S', ['a', 'b', 'c'], 'Sn', ['an', 'bn', 'cn']]]);
});

// ---- revisão da #627: "mesma rede" é a conectividade efetiva do editor (computeNets), não a união ingênua de fios ----
const onlyVd = () => diagramOf(reg, [C('V', 'vsine3p', {}, {Vpk: '311', f: '60'})]);   // documento mutável, sem fios
const stateOf = (d) => fromJSON(d, reg).state;
const wire = (id, from, to) => ({id, from, to, vertices: []});
const neutralDecisions = (st, withReg = true) => planTransfer(st, ['V'], 'uni', withReg ? {registry: reg} : {}).decisions.filter((d) => d.reason === 'neutral-not-common');
test('três fios com pontas livres distintas NÃO são uma rede: pede decisão e o documento fica intacto', () => {
  const d = onlyVd();
  d.wires.push(wire('F1', {componentId: 'V', portId: 'an'}, {point: {x: -50, y: -10}}), wire('F2', {componentId: 'V', portId: 'bn'}, {point: {x: -50, y: -30}}), wire('F3', {componentId: 'V', portId: 'cn'}, {point: {x: -50, y: -50}}));
  const st = stateOf(d), before = JSON.stringify(st);
  assert.equal(neutralDecisions(st).length, 1);
  assert.equal(JSON.stringify(st), before, 'o plano não altera o estado');
  const env = {doc: createDocument({registry: reg, state: stateOf(d)}), registry: reg};
  env.stack = createCommandStack(env.doc);
  const doc0 = JSON.stringify(env.doc.state);
  assert.throws(() => applyTransfer(env, ['V'], 'uni', {}), (e) => e.code === 'transfer-undecided');
  assert.equal(JSON.stringify(env.doc.state), doc0);
});
test('três contatos por coincidência de pinos, cada um em uma rede: pede decisão (antes passava como "sem fio")', () => {
  const d = onlyVd(), v = d.components.find((c) => c.id === 'V'), at = (pin) => componentPorts(reg, v).find((p) => p.id === pin).offset;
  ['an', 'bn', 'cn'].forEach((pin, k) => {
    const r = diagramOf(reg, [C(`R${k}`, 'resistor', {}, {R: '1'})]).components[0], po = componentPorts(reg, r).find((p) => p.id === 'p').offset;
    d.components.push({...r, position: {x: v.position.x + at(pin).x - po.x, y: v.position.y + at(pin).y - po.y}});
  });
  const st = stateOf(d);
  assert.equal(neutralDecisions(st).length, 1);
  assert.equal(neutralDecisions(st, false).length, 1, 'sem registry não há como saber: pede decisão');
});
test('junção comum liga os três retornos: converte sem decisão; retornos todos sem ligação também', () => {
  const d = onlyVd();
  d.junctions.push({id: 'J1', position: {x: -80, y: 0}});
  d.wires.push(wire('F1', {componentId: 'V', portId: 'an'}, {junctionId: 'J1'}), wire('F2', {componentId: 'V', portId: 'bn'}, {junctionId: 'J1'}), wire('F3', {componentId: 'V', portId: 'cn'}, {junctionId: 'J1'}));
  assert.deepEqual(neutralDecisions(stateOf(d)), []);
  assert.deepEqual(neutralDecisions(stateOf(onlyVd())), []);
});
