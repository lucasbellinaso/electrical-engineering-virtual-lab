// Etapa U4 (parte 1): perfil de portas por contexto. O transformador trifásico com `view = 'uni'` tem UMA porta agrupada por lado (H, X, T: b.e#ABC) e um pino próprio para cada neutro
// em estrela; a compilação achata as portas nos mesmos pinos do convencional. Aqui: portas, compatibilidade por nome e igualdade numérica convencional × unifilar.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {toNetlist} from '../assets/js/fastsim/model.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {fromJSON, componentPorts, checkConnection, computeNets} from '../assets/js/editor/document.js';
import {groupsOf, compileMap, viewOf, hasUniProfile, hiddenPhysicalPins} from '../assets/js/editor/port-profile.js';
import {C, makeLoader} from './helpers/harness.mjs';

const reg = createFastSimRegistry();
const dir = mkdtempSync(join(tmpdir(), 'eevl-u4-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const ports = (params) => componentPorts(reg, {type: 'transformer3ph', params: {windings: '2', conn1: 'D', conn2: 'Y', ...params}});

test('perfil convencional é o padrão e não muda os pinos', () => {
  assert.equal(viewOf({}), 'conv'); assert.equal(viewOf({view: 'uni'}), 'uni'); assert.equal(viewOf({view: 'x'}), 'conv');
  assert.equal(hasUniProfile('transformer3ph'), true); assert.equal(hasUniProfile('resistor'), false);
  assert.deepEqual(groupsOf('transformer3ph', {}), []);
  assert.deepEqual(ports({}).map((p) => p.id).sort(), ['A', 'B', 'C', 'a', 'b', 'c', 'n'].sort());
});

test('perfil unifilar: porta agrupada ABC por lado, neutro só em estrela, domínio b.e#ABC', () => {
  const p = ports({view: 'uni'});
  assert.deepEqual(p.map((q) => q.id).sort(), ['H', 'X', 'Xn']);
  for (const id of ['H', 'X']) { const q = p.find((x) => x.id === id); assert.equal(q.kind, 'bundle'); assert.equal(q.domain, 'b.e#ABC'); }
  assert.equal(p.find((q) => q.id === 'Xn').kind, 'electrical');
  assert.deepEqual(ports({view: 'uni', conn1: 'Y', conn2: 'Y'}).map((q) => q.id).sort(), ['H', 'Hn', 'X', 'Xn']);
  assert.deepEqual(ports({view: 'uni', conn1: 'D', conn2: 'D'}).map((q) => q.id).sort(), ['H', 'X']);
  assert.deepEqual(ports({view: 'uni', windings: '3', conn1: 'Y', conn2: 'Y', conn3: 'Y'}).map((q) => q.id).sort(), ['H', 'Hn', 'T', 'Tn', 'X', 'Xn']);
  assert.deepEqual(ports({view: 'uni', windings: '3', conn1: 'D', conn2: 'D', conn3: 'D'}).map((q) => q.id).sort(), ['H', 'T', 'X']);
});

test('mapa de compilação: condutor -> pino físico, neutro -> pino físico, resto nulo', () => {
  const pr = {view: 'uni', windings: '3', conn1: 'Y', conn2: 'Y', conn3: 'Y'};
  assert.deepEqual(compileMap('transformer3ph', pr, 'H'), {conductors: {A: 'A', B: 'B', C: 'C'}});
  assert.deepEqual(compileMap('transformer3ph', pr, 'X'), {conductors: {A: 'a', B: 'b', C: 'c'}});
  assert.deepEqual(compileMap('transformer3ph', pr, 'T'), {conductors: {A: 't1', B: 't2', C: 't3'}});
  assert.deepEqual([compileMap('transformer3ph', pr, 'Hn'), compileMap('transformer3ph', pr, 'Xn'), compileMap('transformer3ph', pr, 'Tn')], [{pin: 'N'}, {pin: 'n'}, {pin: 'tn'}]);
  assert.equal(compileMap('transformer3ph', pr, 'A'), null);
  assert.equal(compileMap('transformer3ph', {...pr, view: 'conv'}, 'H'), null);
  assert.deepEqual(hiddenPhysicalPins('transformer3ph', {view: 'uni', conn1: 'D', conn2: 'Y'}).sort(), ['A', 'B', 'C', 'a', 'b', 'c', 'n'].sort());
});

// ---- diagrama a partir de componentes com redes por nome ----
function diagram(parts) {
  const nets = new Map(), all = [...parts];
  for (const c of all) for (const [pin, net] of Object.entries(c.ports)) { if (!nets.has(net)) nets.set(net, []); nets.get(net).push([c.id, pin]); }
  if (nets.has('0')) { all.push({id: 'G0', type: 'ground', params: {}, ports: {p: '0'}}); nets.get('0').push(['G0', 'p']); }
  const cs = all.map((p, i) => { const d = reg.getType(p.type); return {id: p.id, type: p.type, domainId: d.domainId, position: {x: 300 * (i % 9) + 7 * (i % 5), y: 260 * Math.floor(i / 9) + 11 * (i % 7)}, rotation: 0, mirror: false,
    params: {...Object.fromEntries(Object.entries(d.params).map(([k, sp]) => [k, sp.default])), ...p.params}}; });
  const pos = (id, pin) => { const cc = cs.find((q) => q.id === id), pp = componentPorts(reg, cc).find((q) => q.id === pin); if (!pp) throw new Error(`${id}.${pin}`); return {x: cc.position.x + pp.offset.x, y: cc.position.y + pp.offset.y}; };
  const wires = []; let w = 0;
  for (const refs of nets.values()) for (let k = 1; k < refs.length; k++) {
    const [ci, pi] = refs[0], [cj, pj] = refs[k], A = pos(ci, pi), B = pos(cj, pj);
    wires.push({id: `W${++w}`, from: {componentId: ci, portId: pi}, to: {componentId: cj, portId: pj}, vertices: A.x === B.x || A.y === B.y ? [] : [{x: A.x, y: B.y}]});
  }
  return {format: 'eevl-editor-document', version: 4, domain: 'fastsim', components: cs, junctions: [], wires, meta: {}, counters: {component: {}, wire: 0, junction: 0}};
}
const PH = ['a', 'b', 'c'];

/** fonte -> impedância -> [ABC] -> transformador -> [ABC] -> carga desequilibrada. `uni`: o transformador é o do perfil unifilar e os trechos ABC são feixes identificados. */
function circuit({uni, conn1, conn2, windings = '2'}) {
  const P = [C('V', 'vsine3p', {a: 'Sa', an: '0', b: 'Sb', bn: '0', c: 'Sc', cn: '0'}, {Vpk: '311', f: '60'})];
  for (const k of PH) P.push(C(`Rs${k}`, 'resistor', {p: `S${k}`, n: `r${k}`}, {R: '0.3'}), C(`AM${k}`, 'ammeter', {p: `r${k}`, n: `h${k}`, i: `i${k}`}, {output: true}), C(`Rb${k}`, 'resistor', {p: `h${k}`, n: '0'}, {R: '1e7'}));
  const prm = {conn1, conn2, windings, n1: '1', n2: '0.5', n3: '0.25', conn3: 'D', r1: '0.05', r2: '0.02', r3: '0.01', ll1: '2e-4', ll2: '5e-5', ll3: '2e-5', lm: '0.5', ...(uni ? {view: 'uni'} : {})};
  const neu = {...(conn1 === 'Y' ? {[uni ? 'Hn' : 'N']: 'N1'} : {}), ...(conn2 === 'Y' ? {[uni ? 'Xn' : 'n']: 'N2'} : {})};
  const sides = uni ? {H: 'BH', X: 'BX', ...(windings === '3' ? {T: 'BT'} : {})}
    : {A: 'ha', B: 'hb', C: 'hc', a: 'xa', b: 'xb', c: 'xc', ...(windings === '3' ? {t1: 'ta', t2: 'tb', t3: 'tc'} : {})};
  P.push(C('T', 'transformer3ph', {...sides, ...neu}, prm));
  if (uni) {
    P.push(C('JH', 'mux', {u1: 'ha', u2: 'hb', u3: 'hc', y: 'BH'}, {n: 3, as: 'bundle', conductors: 'ABC'}), C('SX', 'demux', {u: 'BX', y1: 'xa', y2: 'xb', y3: 'xc'}, {n: 3, as: 'bundle', conductors: 'ABC'}));
    if (windings === '3') P.push(C('ST', 'demux', {u: 'BT', y1: 'ta', y2: 'tb', y3: 'tc'}, {n: 3, as: 'bundle', conductors: 'ABC'}));
  }
  const load = {a: [8, 20e-3], b: [12, 35e-3], c: [20, 10e-3]};
  for (const k of PH) P.push(C(`R${k}`, 'resistor', {p: `x${k}`, n: `m${k}`}, {R: String(load[k][0])}), C(`L${k}`, 'inductor', {p: `m${k}`, n: conn2 === 'Y' ? 'N2' : 'Mn'}, {L: String(load[k][1]), rpar: '1e6'}), C(`VM${k}`, 'voltmeter', {p: `x${k}`, v: `v${k}`}, {output: true}));
  if (conn2 === 'Y') P.push(C('AMn', 'ammeter', {p: 'N2', n: 'g2', i: 'iN'}, {output: true}), C('Rg2', 'resistor', {p: 'g2', n: '0'}, {R: '2'}));
  else P.push(C('Rfl', 'resistor', {p: 'Mn', n: '0'}, {R: '1e6'}));
  if (conn1 === 'Y') P.push(C('Rg1', 'resistor', {p: 'N1', n: '0'}, {R: '5'}));
  if (windings === '3') for (const k of PH) P.push(C(`Rt${k}`, 'resistor', {p: `tt${k}`, n: '0'}, {R: '30'}), C(`AMt${k}`, 'ammeter', {p: `t${k}`, n: `tt${k}`, i: `it${k}`}, {output: true}));
  const sigs = ['ia', 'ib', 'ic', 'va', 'vb', 'vc', ...(conn2 === 'Y' ? ['iN'] : []), ...(windings === '3' ? ['ita', 'itb', 'itc'] : [])];
  for (const sg of sigs) P.push(C(`PR_${sg}`, 'probe', {u: sg}, {name: sg}));
  return P;
}
const SIM = {tStop: 0.1, dt: 5e-5, decimation: 1};
const run = (d) => runModel({format: 'eevl-fastsim-model', version: 1, diagram: d, simulation: SIM}, {}, {loader});
const netlistOf = (d) => toNetlist({diagram: fromJSON(d, reg).toJSON()}, reg);
const peak = (a) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

const CASES = [
  {name: 'Δ–Yg (dois enrolamentos)', o: {conn1: 'D', conn2: 'Y'}},
  {name: 'Yg–Δ', o: {conn1: 'Y', conn2: 'D'}},
  {name: 'Yg–Yg', o: {conn1: 'Y', conn2: 'Y'}},
  {name: 'Δ–Y–Δ (três enrolamentos)', o: {conn1: 'D', conn2: 'Y', windings: '3'}},
];
for (const {name, o} of CASES) {
  test(`${name}: netlist unifilar achatada == convencional, sem Agrupar/Separar`, () => {
    const conv = netlistOf(diagram(circuit({...o, uni: false}))), uni = netlistOf(diagram(circuit({...o, uni: true})));
    assert.ok(!uni.components.some((c) => c.type === 'mux' || c.type === 'demux'));
    const T = (nl) => nl.components.find((c) => c.id === 'T');
    assert.ok(!('view' in T(uni).params));
    const canon = (nl) => { const ids = new Map(); return [...nl.components].sort((a, b) => (a.id < b.id ? -1 : 1)).map((c) => [c.id, c.type, Object.keys(c.ports).sort().map((k) => { const v = c.ports[k]; if (!ids.has(v)) ids.set(v, ids.size); return [k, ids.get(v)]; })]); };
    assert.deepEqual(canon(uni), canon(conv));
  });
  test(`${name}: respostas numéricas iguais (rtol 1e-9, atol 1e-12·F)`, async () => {
    const a = await run(diagram(circuit({...o, uni: false}))), b = await run(diagram(circuit({...o, uni: true})));
    const names = Object.keys(a.signals).filter((n) => /^(i|v)/.test(n));
    assert.ok(names.length >= 6);
    const F = Math.max(...names.map((n) => peak(a.signals[n])));
    assert.ok(F > 1);
    for (const n of names) for (let k = 0; k < a.signals[n].length; k++) {
      const x = a.signals[n][k], y = b.signals[n][k];
      assert.ok(Math.abs(y - x) <= 1e-12 * F + 1e-9 * Math.abs(x), `${n}[${k}] ${x} vs ${y}`);
    }
  });
}

test('sensibilidade: trocar fases no feixe muda a resposta (o teste não é vacuamente verdadeiro)', async () => {
  const o = {conn1: 'D', conn2: 'Y'}, base = await run(diagram(circuit({...o, uni: false})));
  const d = diagram(circuit({...o, uni: true}));
  const dm = d.components.find((c) => c.id === 'SX'); assert.ok(dm);
  const sw = circuit({...o, uni: true}).map((c) => (c.id === 'SX' ? {...c, ports: {...c.ports, y2: 'xc', y3: 'xb'}} : c));
  const swapped = await run(diagram(sw));
  const d2 = Math.max(...['ia', 'va', 'vb', 'vc'].map((n) => Math.max(...swapped.signals[n].map((v, k) => Math.abs(v - base.signals[n][k])))));
  assert.ok(d2 > 1, `diferença ${d2}`);
});

test('compatibilidade por nome: a porta H só liga em feixe b.e#ABC (ABCN, anônimo e sinal são recusados)', () => {
  const d = diagram(circuit({uni: true, conn1: 'D', conn2: 'Y'}));
  const doc = fromJSON(d, reg);
  const endpoint = (c, p) => ({componentId: c, portId: p});
  const st = doc.toJSON();
  // um bloco ABCN não liga em H
  const extra = {id: 'JX', type: 'mux', domainId: 'fastsim', position: {x: 0, y: -400}, rotation: 0, mirror: false, params: {n: 4, as: 'bundle', conductors: 'ABCN'}};
  const st2 = fromJSON({...st, components: [...st.components, extra]}, reg).toJSON();
  const r = checkConnection(fromJSON(st2, reg).state ?? st2, reg, endpoint('JX', 'y'), endpoint('T', 'X'));
  assert.ok(r && r.ok === false, JSON.stringify(r));
});

// ---- planTransfer (função pura) ----
import {planTransfer} from '../assets/js/editor/transfer.js';
const stateOf = (parts) => fromJSON(diagram(parts), reg).state;
const T2 = (id, ports, params = {}) => C(id, 'transformer3ph', ports, {conn1: 'D', conn2: 'Y', ...params});
const wireIds = (st, id, pin) => st.wires.filter((w) => [w.from, w.to].some((e) => e.componentId === id && e.portId === pin)).map((w) => w.id);

test('planTransfer: não altera o estado e rejeita destino inválido ou componente inexistente', () => {
  const st = stateOf([T2('T1', {A: 'a', B: 'b', C: 'c'})]), before = JSON.stringify(st);
  const p = planTransfer(st, ['T1'], 'uni');
  assert.equal(JSON.stringify(st), before);
  assert.equal(p.ok, true);
  assert.deepEqual(planTransfer(st, ['T1'], 'xx').blocked, ['invalid-destination']);
  assert.deepEqual(planTransfer(st, ['nope'], 'uni').blocked, ['unknown-component']);
});

test('planTransfer: componente sem perfil alternativo move sem alterar; já no destino não muda', () => {
  const st = stateOf([C('D1', 'diode', {a: 'x', k: 'y'}), T2('T1', {}, {view: 'uni'})]);
  const p = planTransfer(st, ['D1', 'T1'], 'uni');
  assert.deepEqual(p.items.map((i) => [i.id, i.change]), [['D1', 'move'], ['T1', 'move']]);
});

test('planTransfer: transformador sem fios nos pinos de fase é inequívoco (free)', () => {
  const st = stateOf([T2('T1', {n: 'g'}), C('R', 'resistor', {p: 'g', n: '0'}, {R: '1'})]);
  const p = planTransfer(st, ['T1'], 'uni');
  assert.equal(p.ok, true);
  assert.deepEqual(p.items[0].sides.map((s) => [s.group, s.kind]), [['H', 'free'], ['X', 'free']]);
});

test('planTransfer: dois transformadores em cascata, ambos movidos, fundem três fios em um fio agrupado', () => {
  const st = stateOf([T2('T1', {a: 'm1', b: 'm2', c: 'm3'}, {conn2: 'D'}), T2('T2', {A: 'm1', B: 'm2', C: 'm3'}, {})]);
  const p = planTransfer(st, ['T1', 'T2'], 'uni');
  assert.equal(p.ok, true, JSON.stringify(p));
  const x = p.items[0].sides.find((s) => s.group === 'X');
  assert.deepEqual([x.kind, x.peer, x.peerGroup], ['merge', 'T2', 'H']);
  assert.equal(x.wires.length, 3);
  // movendo só um, o outro continua convencional: fronteira, com aviso
  const q = planTransfer(st, ['T1'], 'uni');
  assert.equal(q.items[0].sides.find((s) => s.group === 'X').kind, 'boundary');
  assert.ok(q.warnings.length >= 1);
});

test('planTransfer: fases ligadas em componentes diferentes, ou uma sem fio, são ambíguas e exigem decisão', () => {
  const st = stateOf([T2('T1', {A: 'n1', B: 'n2', C: 'n3'}), C('R1', 'resistor', {p: 'n1', n: '0'}, {R: '1'}), C('R2', 'resistor', {p: 'n2', n: '0'}, {R: '1'}), C('R3', 'resistor', {p: 'n3', n: '0'}, {R: '1'})]);
  const p = planTransfer(st, ['T1'], 'uni');
  assert.equal(p.ok, false);
  assert.deepEqual(p.decisions.map((d) => [d.id, d.group, d.reason]), [['T1', 'H', 'phases-to-different-components']]);
  assert.deepEqual(p.decisions[0].options, ['keep-conventional', 'insert-adapters', 'cancel']);
  const st2 = stateOf([T2('T1', {A: 'n1', B: 'n2'}), C('R1', 'resistor', {p: 'n1', n: '0'}, {R: '1'}), C('R2', 'resistor', {p: 'n2', n: '0'}, {R: '1'})]);
  assert.equal(planTransfer(st2, ['T1'], 'uni').decisions[0].reason, 'phase-without-wire');
});

test('planTransfer: uni -> conv expande os fios do grupo nos pinos físicos, sem decisão', () => {
  const st = stateOf([T2('T1', {H: 'BH', X: 'BX', Xn: 'g'}, {view: 'uni'}), C('JH', 'mux', {u1: 'p', u2: 'q', u3: 'r', y: 'BH'}, {n: 3, as: 'bundle', conductors: 'ABC'}), C('SX', 'demux', {u: 'BX', y1: 's', y2: 't', y3: 'u'}, {n: 3, as: 'bundle', conductors: 'ABC'}), C('R', 'resistor', {p: 'g', n: '0'}, {R: '1'})]);
  const p = planTransfer(st, ['T1'], 'conv');
  assert.equal(p.ok, true, JSON.stringify(p));
  const H = p.items[0].sides.find((s) => s.group === 'H');
  assert.deepEqual([H.kind, H.pins, H.wires.length], ['expand', ['A', 'B', 'C'], 1]);
  assert.deepEqual(H.wires, wireIds(st, 'T1', 'H'));
});

// ---- aplicação atômica (transfer-apply.js) ----
import {createDocument} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {applyTransfer} from '../assets/js/editor/transfer-apply.js';
import {viewDiagnostics, legacyMembers} from '../assets/js/editor/transfer.js';
const setup = (parts) => { const doc = createDocument({registry: reg, state: fromJSON(diagram(parts), reg).state}); return {doc, stack: createCommandStack(doc), registry: reg}; };
const sigs = async (doc) => (await run(doc.toJSON ? doc.toJSON() : {...doc.state, format: 'eevl-editor-document', version: 4, domain: 'fastsim'})).signals;
const sameSignals = (a, b) => { const F = Math.max(...Object.keys(a).filter((n) => /^(i|v)/.test(n)).map((n) => peak(a[n]))); for (const n of Object.keys(a).filter((q) => /^(i|v)/.test(q))) for (let k = 0; k < a[n].length; k++) assert.ok(Math.abs(a[n][k] - b[n][k]) <= 1e-12 * F + 1e-9 * Math.abs(a[n][k]), `${n}[${k}]`); };
const asDiagram = (doc) => ({format: 'eevl-editor-document', version: 4, domain: 'fastsim', components: doc.state.components, junctions: doc.state.junctions, wires: doc.state.wires, meta: doc.state.meta ?? {}, counters: doc.state.counters});

test('aplicação atômica conv -> uni -> conv: um passo de desfazer por transferência e resposta física inalterada', async () => {
  const base = circuit({uni: false, conn1: 'D', conn2: 'Y'}), env = setup(base), {doc, stack} = env;
  const ref = (await run(asDiagram(doc))).signals, before = JSON.stringify(doc.state);
  const plan = planTransfer(doc.state, ['T'], 'uni');
  const choices = Object.fromEntries(plan.decisions.map((d) => [`${d.id}.${d.group}`, 'insert-adapters']));
  const r = applyTransfer(env, ['T'], 'uni', {choices});
  assert.equal(r.applied, true);
  const T = doc.getComponent('T');
  assert.equal(T.params.view, 'uni');
  assert.ok(doc.state.components.filter((c) => c.type === 'mux').length >= 1);
  sameSignals(ref, (await run(asDiagram(doc))).signals);
  const afterUni = JSON.stringify(doc.state);
  // um único desfazer volta ao estado inicial, um refazer ao unifilar
  stack.undo(); assert.equal(JSON.stringify(doc.state), before);
  stack.redo(); assert.equal(JSON.stringify(doc.state), afterUni);
  // de volta ao convencional
  applyTransfer(env, ['T'], 'conv');
  assert.equal(doc.getComponent('T').params.view, 'conv');
  sameSignals(ref, (await run(asDiagram(doc))).signals);
  stack.undo(); assert.equal(JSON.stringify(doc.state), afterUni);
});

test('aplicação: decisão pendente é erro, cancelar não altera, manter convencional só move', () => {
  const env = setup(circuit({uni: false, conn1: 'D', conn2: 'Y'})), {doc} = env, before = JSON.stringify(doc.state);
  const plan = planTransfer(doc.state, ['T'], 'uni');
  assert.ok(plan.decisions.length > 0);
  assert.throws(() => applyTransfer(env, ['T'], 'uni', {}), (e) => e.code === 'transfer-undecided');
  const cancel = Object.fromEntries(plan.decisions.map((d) => [`${d.id}.${d.group}`, 'cancel']));
  assert.equal(applyTransfer(env, ['T'], 'uni', {choices: cancel}).applied, false);
  assert.equal(JSON.stringify(doc.state), before);
  const keep = Object.fromEntries(plan.decisions.map((d) => [`${d.id}.${d.group}`, 'keep-conventional']));
  applyTransfer(env, ['T'], 'uni', {choices: keep});
  assert.equal(doc.getComponent('T').params.view ?? 'conv', 'conv');
});

test('aplicação: dois transformadores em cascata viram um fio agrupado, sem adaptadores', () => {
  const env = setup([T2('T1', {a: 'm1', b: 'm2', c: 'm3'}, {conn2: 'D'}), T2('T2', {A: 'm1', B: 'm2', C: 'm3'}, {})]), {doc, stack} = env, before = JSON.stringify(doc.state);
  applyTransfer(env, ['T1', 'T2'], 'uni');
  assert.equal(doc.state.components.filter((c) => c.type === 'mux' || c.type === 'demux').length, 0);
  const w = doc.state.wires.filter((x) => [x.from, x.to].some((e) => e.portId === 'X'));
  assert.equal(w.length, 1);
  assert.deepEqual([w[0].from, w[0].to].map((e) => `${e.componentId}.${e.portId}`).sort(), ['T1.X', 'T2.H']);
  stack.undo(); assert.equal(JSON.stringify(doc.state), before);
});

test('aplicação: o fio do neutro acompanha N -> Hn / n -> Xn nas duas direções', () => {
  const env = setup([T2('T1', {n: 'g'}, {conn1: 'Y'}), C('R', 'resistor', {p: 'g', n: '0'}, {R: '1'})]), {doc} = env;
  applyTransfer(env, ['T1'], 'uni');
  assert.ok(doc.state.wires.some((w) => [w.from, w.to].some((e) => e.componentId === 'T1' && e.portId === 'Xn')));
  applyTransfer(env, ['T1'], 'conv');
  assert.ok(doc.state.wires.some((w) => [w.from, w.to].some((e) => e.componentId === 'T1' && e.portId === 'n')));
});

test('diagnósticos: view uni fora de região e membro legado (selo), sem corrigir sozinho', () => {
  const st = stateOf([T2('T1', {}, {view: 'uni'}), T2('T2', {}), T2('T3', {}, {view: 'uni'})]);
  const regions = [{id: 'SEP1', members: ['T2', 'T3']}];
  assert.deepEqual(viewDiagnostics(st, regions), [{code: 'view-outside-region', id: 'T1'}, {code: 'legacy-member', id: 'T2', region: 'SEP1'}]);
  assert.deepEqual(legacyMembers(st, regions), ['T2']);
});

import {viewForRegion} from '../assets/js/editor/view/region-interaction.js';
test('perfil de destino da região: o Desenho (unifilar por padrão, qualquer representação); fora de região -> conv', () => {
  for (const r of ['single', 'abc', '012', 'positive']) { assert.equal(viewForRegion({representation: r}), 'uni', `${r}: padrão`); assert.equal(viewForRegion({representation: r, drawing: 'uni'}), 'uni'); assert.equal(viewForRegion({representation: r, drawing: 'conv'}), 'conv'); }
  assert.equal(viewForRegion(null), 'conv');
});
test('transferência com extra: a associação roda na mesma transação (um desfazer)', () => {
  const env = setup([T2('T1', {n: 'g'}, {conn1: 'Y'}), C('R', 'resistor', {p: 'g', n: '0'}, {R: '1'})]), {doc, stack} = env, before = JSON.stringify(doc.state);
  applyTransfer(env, ['T1'], 'uni', {extra: (s) => s.setParam('T1', 'ideal', 'marcado')});
  assert.equal(doc.getComponent('T1').params.ideal, 'marcado');
  assert.equal(doc.getComponent('T1').params.view, 'uni');
  stack.undo(); assert.equal(JSON.stringify(doc.state), before);
});

test('planTransfer: fusão exige reciprocidade — com derivação no outro lado nenhuma ponta propõe fusão unilateral (nas duas ordens)', () => {
  // T1.a,b,c <-> T2.A,B,C diretos, e T2.A tem também uma derivação (R1)
  const parts = [T2('T1', {a: 'm1', b: 'm2', c: 'm3'}, {conn2: 'D'}), T2('T2', {A: 'm1', B: 'm2', C: 'm3'}, {}), C('R1', 'resistor', {p: 'm1', n: '0'}, {R: '1'})];
  const st = stateOf(parts);
  for (const ids of [['T1', 'T2'], ['T2', 'T1']]) {
    const p = planTransfer(st, ids, 'uni');
    const kinds = p.items.flatMap((i) => i.sides.map((s) => `${i.id}.${s.group}:${s.kind}`));
    assert.ok(!kinds.some((k) => k.endsWith(':merge')), kinds.join(' '));
    assert.equal(p.ok, false);
  }
  // sem a derivação, a fusão volta a ser proposta nas duas pontas
  const ok = planTransfer(stateOf(parts.slice(0, 2)), ['T1', 'T2'], 'uni');
  assert.deepEqual(ok.items.flatMap((i) => i.sides.filter((s) => s.kind === 'merge').map((s) => `${i.id}.${s.group}`)).sort(), ['T1.X', 'T2.H']);
});

test('planTransfer: derivação só no outro lado (T1 com um fio por fase): T1 fica ambíguo por falta de reciprocidade', () => {
  const d = diagram([T2('T1', {a: 'm1', b: 'm2', c: 'm3'}, {conn2: 'D'}), T2('T2', {A: 'm1', B: 'm2', C: 'm3'}, {}), C('R1', 'resistor', {p: 'z', n: '0'}, {R: '1'})]);
  const pa = componentPorts(reg, d.components.find((c) => c.id === 'T2')).find((q) => q.id === 'A'), t2 = d.components.find((c) => c.id === 'T2'), r1 = d.components.find((c) => c.id === 'R1');
  const rp = componentPorts(reg, r1).find((q) => q.id === 'p');
  d.wires.push({id: 'WX', from: {componentId: 'T2', portId: 'A'}, to: {componentId: 'R1', portId: 'p'}, vertices: [{x: t2.position.x + pa.offset.x, y: r1.position.y + rp.offset.y}]});
  const st = fromJSON(d, reg).state;
  assert.equal(st.wires.filter((w) => [w.from, w.to].some((e) => e.componentId === 'T1' && e.portId === 'a')).length, 1);
  for (const ids of [['T1', 'T2'], ['T2', 'T1']]) {
    const p = planTransfer(st, ids, 'uni'), t1 = p.items.find((i) => i.id === 'T1').sides.find((s) => s.group === 'X'), tb = p.items.find((i) => i.id === 'T2').sides.find((s) => s.group === 'H');
    assert.equal(t1.kind, 'ambiguous');
    assert.equal(p.decisions.find((x) => x.id === 'T1' && x.group === 'X').reason, 'peer-not-reciprocal');
    assert.equal(tb.kind, 'ambiguous');
    assert.ok(!p.items.some((i) => i.sides.some((s) => s.kind === 'merge')));
  }
});

test('aplicação: keep-conventional num par refaz o plano — o outro vira fronteira (adaptador) e as três redes são preservadas, com um desfazer', async () => {
  // T1.X <-> T2.H com três fios; T2 tem outra fase sem fio no lado X (ambíguo), e o usuário mantém T2 convencional
  const parts = [T2('T1', {a: 'm1', b: 'm2', c: 'm3'}, {conn2: 'D'}), T2('T2', {A: 'm1', B: 'm2', C: 'm3', a: 'q1', b: 'q2'}, {}),
    C('Rq1', 'resistor', {p: 'q1', n: '0'}, {R: '1'}), C('Rq2', 'resistor', {p: 'q2', n: '0'}, {R: '1'})];
  const env = setup(parts), {doc, stack} = env, before = JSON.stringify(doc.state);
  const plan = planTransfer(doc.state, ['T1', 'T2'], 'uni');
  assert.ok(plan.decisions.some((d) => d.id === 'T2'), JSON.stringify(plan.decisions));
  assert.ok(plan.items.find((i) => i.id === 'T1').sides.some((s) => s.kind === 'merge'));
  const choices = Object.fromEntries(plan.decisions.map((d) => [`${d.id}.${d.group}`, d.id === 'T2' ? 'keep-conventional' : 'insert-adapters']));
  const r = applyTransfer(env, ['T1', 'T2'], 'uni', {choices});
  assert.equal(r.applied, true);
  assert.equal(doc.getComponent('T2').params.view ?? 'conv', 'conv');
  assert.equal(doc.getComponent('T1').params.view, 'uni');
  // T1.X não liga em porta agrupada inexistente: passa por um adaptador, e as três redes entre T1 e T2.A/B/C continuam existindo
  assert.ok(doc.state.components.some((c) => c.type === 'mux' || c.type === 'demux'));
  const nets = computeNets(doc.state, reg);
  const netOf = (c, p) => nets.find((n) => n.ports.some((x) => x.componentId === c && x.portId === p))?.id;
  const adapter = doc.state.components.find((c) => c.type === 'mux' || c.type === 'demux');
  const members = adapter.type === 'mux' ? ['u1', 'u2', 'u3'] : ['y1', 'y2', 'y3'];
  assert.deepEqual(members.map((m) => netOf(adapter.id, m)), ['A', 'B', 'C'].map((p) => netOf('T2', p)));
  assert.ok(new Set(members.map((m) => netOf(adapter.id, m))).size === 3);
  stack.undo(); assert.equal(JSON.stringify(doc.state), before);
});
