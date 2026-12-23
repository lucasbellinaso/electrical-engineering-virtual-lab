// Ramais no Canvas (docs/SEP-LATERALS.md): um componente novo adota as fases da porta a que é ligado, os textos do resultado mostram só as fases que existem, as bases atravessam a derivação de fases, a transferência
// entre os desenhos unifilar e por fase usa os condutores do ramal, o texto EVLM volta igual e os símbolos têm as pernas presentes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {computeNets, createDocument, createRegistry} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {createRegionTools} from '../assets/js/editor/view/region-interaction.js';
import {analyzeRegionBases} from '../assets/js/editor/region-bases.js';
import {busNames, flowLabelPlan, flowTables} from '../assets/js/editor/region-flow-model.js';
import {regionMessage} from '../assets/js/editor/region-messages.js';
import {regionsOfState} from '../assets/js/editor/region-component.js';
import {applyTransfer} from '../assets/js/editor/transfer-apply.js';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {sameTopology} from '../assets/js/fastsim/text-model.js';
import {toNetlist} from '../assets/js/fastsim/model.js';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
import {makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-lat-canvas-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const reg = createRegistry([fastsimDomain]);
function scene() {
  const doc = createDocument({registry: reg, domain: 'fastsim'}), stack = createCommandStack(doc); let y = 0;
  stack.addComponent({type: 'sep_region', id: 'SEP1', position: {x: -200, y: -200}, params: {width: 3000, height: 6000, representation: 'abc', analysis: 'short-circuit'}});
  const tools = createRegionTools(doc, stack), add = (type, params = {}, id) => { y += 200; return stack.transaction('i', (s) => { const c = s.addComponent({...(id ? {id} : {}), type, position: {x: 0, y}, params: {...tools.insertParams(type, {x: 0, y}), ...params}}); tools.assignOnInsert(s, c, {x: 0, y}); return c; }); };
  const wire = (a, b) => { const [A, B] = [a, b].map((t) => { const [componentId, portId] = t.split('.'); return {componentId, portId}; }); stack.addWire({from: A, to: B, vertices: [{x: 1000, y: doc.ports(A.componentId).find((p) => p.id === A.portId).position.y}, {x: 1000, y: doc.ports(B.componentId).find((p) => p.id === B.portId)?.position.y ?? 0}]}); };
  return {doc, stack, add, wire, phases: (id) => doc.getComponent(id).params.phases};
}

test('ligação: um componente novo adota as fases do ramal; um já ligado ou com fases escolhidas, não', () => {
  const k = scene(), tap = k.add('phase_tap', {phases: 'BC'}), line = k.add('line'), load = k.add('cpl_ac3');
  assert.equal(k.phases(line), 'ABC'); k.wire(`${tap}.Q`, `${line}.P`); assert.equal(k.phases(line), 'BC');
  k.wire(`${load}.S`, `${line}.Q`); assert.equal(k.phases(load), 'BC');
  for (const type of ['switch', 'resistor3ph', 'fault']) { const id = k.add(type), t = k.add('phase_tap', {phases: 'C'}); k.wire(`${t}.Q`, `${id}.${type === 'fault' ? 'F' : 'P'}`); assert.equal(k.phases(id), 'C', type); }
  const chosen = k.add('line', {phases: 'A'}); assert.throws(() => k.wire(`${tap}.Q`, `${chosen}.P`), /BC/); assert.equal(k.phases(chosen), 'A');
  const used = k.add('line'), eq = k.add('equivalent_grid'); k.wire(`${eq}.S`, `${used}.P`); assert.throws(() => k.wire(`${tap}.Q`, `${used}.Q`), /BC/); assert.equal(k.phases(used), 'ABC');
  // transformador: as unidades cujo enrolamento desse lado tem exatamente essas fases
  const yy = k.add('transformer3ph', {conn1: 'Y'}); k.wire(`${tap}.Q`, `${yy}.H`); assert.equal(k.phases(yy), 'BC');
  const dy = k.add('transformer3ph', {conn1: 'D', conn2: 'Y'}); k.wire(`${tap}.Q`, `${dy}.H`); assert.equal(k.phases(dy), 'B');
  // desfazer devolve o componente trifásico
  k.stack.undo(); assert.equal(k.phases(dy), 'ABC');
});

test('Separar de um condutor: mede a fase do ramal', () => {
  const k = scene(), tap = k.add('phase_tap', {phases: 'B'}), sp = k.add('demux'), eq = k.add('equivalent_grid');
  k.wire(`${tap}.Q`, `${sp}.u`); assert.deepEqual([k.doc.getComponent(sp).params.n, k.doc.getComponent(sp).params.conductors], [1, 'B']); assert.deepEqual(k.doc.ports(sp).map((p) => p.id), ['y1', 'u']);
  k.wire(`${eq}.S`, `${tap}.P`); const r = k.add('resistor'), g = k.add('ground'); k.wire(`${sp}.y1`, `${r}.p`); k.wire(`${r}.n`, `${g}.p`);
  const parts = toNetlist({netlist: undefined, diagram: k.doc.toJSON()}, createFastSimRegistry()).components, of = (id) => parts.find((c) => c.id === id).ports;
  assert.equal(of(r).p, of(tap).b2); assert.notEqual(of(r).p, undefined); assert.equal(of(tap).a2, undefined);
});

const text = readFileSync(new URL('../experiments/fast-sim/examples/distribution-feeder.evlm', import.meta.url), 'utf8'), model = createEvlmDocument(text).view.model, region = regionsOfState(model.diagram).regions[0];
const parts = await resolveComponents(model, {}, {loader}), freg = createFastSimRegistry(), state = model.diagram;

test('tabelas e rótulos: só as fases presentes, também em 012; níveis impossíveis com travessão', () => {
  for (const representation of ['abc', '012']) {
    const own = {...region, representation}, r = solveRegionFlow(parts, own), names = busNames(r, state, freg, computeNets(state, freg)), t = flowTables(own, r, {names});
    const rows = (name) => t.buses.find((b) => b.name === name).rows.map((x) => x.phase), full = representation === 'abc' ? ['a', 'b', 'c'] : ['0', '1', '2'];
    assert.deepEqual([rows('BB1'), rows('BB2'), rows('BB3')], [full, ['a'], ['a']]); assert.equal(t.buses.find((b) => b.name === 'BB2').unbalance, '—');
    assert.deepEqual(t.terminals.find((x) => x.element === 'LBC').rows.map((x) => x.phase), ['b', 'c']);
    const labels = flowLabelPlan(own, r, {state, registry: freg, names}), of = (key) => labels.find((l) => l.key === key).lines;
    assert.equal(labels.filter((l) => l.kind === 'bus').length, 5); assert.ok(labels.some((l) => l.key === 'LBC.2') && labels.some((l) => l.key === 'CP3.1')); assert.equal(of(r.buses.find((b) => names.get(b.id).name === 'BB3').id).length, 1);
  }
  const own = {...region, analysis: 'short-circuit'}, r = solveRegionFlow(parts, own), t = flowTables(own, r, {}); assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const level = t.levels.find((l) => l.bus.startsWith('LA.')), pair = t.levels.find((l) => l.bus.startsWith('LBC.'));
  assert.deepEqual([level.Scc, level.three, level.pair, level.pairGround, level.xr], ['—', '—', '—', '—', '—']); assert.match(level.single, /^\d/); assert.match(pair.pair, /^\d/); assert.equal(pair.three, '—');
});

test('bases: a zona atravessa a derivação e a linha de um ramal sem a fase a', () => {
  const pins = (set, net, s = '') => Object.fromEntries([...set].map((k) => [k + s, net + k])), comps = [{id: 'E', type: 'equivalent_grid', params: {}, pins: pins('abc', 's')}, {id: 'D', type: 'phase_tap', params: {phases: 'BC'}, pins: {...pins('abc', 's'), ...pins('bc', 'r', '2')}},
    {id: 'F', type: 'fault', params: {phases: 'BC'}, pins: pins('bc', 'r')}, {id: 'C', type: 'capacitor3ph', params: {phases: 'BC'}, pins: pins('bc', 'x')}, {id: 'S', type: 'switch', params: {phases: 'BC'}, pins: {p2: 'rb', p3: 'rc', n2: 'xb', n3: 'xc'}}];
  const r = analyzeRegionBases({id: 'SEP1', members: comps.map((c) => c.id), Sbase: 1e6, Vbase: 13800, base: {phases: 'three', anchor: 'E.a', points: [], decisions: []}}, comps, {reference: new Set(['0'])});
  assert.deepEqual(r.diagnostics, []); assert.equal(r.zones.length, 1); for (const pin of ['D.c2', 'F.b', 'C.c']) assert.equal(r.pins.get(pin).Vb, 13800, pin);
});

test('desenho por fase e unifilar: a transferência usa um Separar ou Agrupar com as fases do ramal', () => {
  const k = scene(), tap = k.add('phase_tap', {phases: 'B'}), line = k.add('line'); k.wire(`${tap}.Q`, `${line}.P`);
  assert.ok(applyTransfer({doc: k.doc, stack: k.stack, registry: reg}, [line], 'conv').applied);
  const sp = k.doc.state.components.filter((c) => c.type === 'demux'); assert.deepEqual(sp.map((c) => [c.params.n, c.params.conductors]), [[1, 'B']]); assert.ok(k.doc.ports(line).some((p) => p.id === 'b') && !k.doc.ports(line).some((p) => p.id === 'a'));
  assert.ok(applyTransfer({doc: k.doc, stack: k.stack, registry: reg}, [line], 'uni').applied); assert.ok(k.doc.ports(line).some((p) => p.id === 'P' && p.domain === 'b.e#B'));
});

test('texto EVLM: o desenho com ramais volta igual, e as mensagens novas existem nos três idiomas', () => {
  const again = createEvlmDocument(printEvlmModel(model).text), net = (m) => toNetlist({...m, netlist: undefined}, freg);
  assert.deepEqual(again.view.problems, {syntax: [], validation: [], engine: []}); assert.ok(sameTopology(net(again.view.model), net(model)));
  assert.equal(new Set(['pt-BR', 'en', 'es'].map((l) => regionMessage({code: 'flow-lateral', components: ['LA', 'CP1']}, l))).size, 3);
  for (const l of ['pt-BR', 'en', 'es']) assert.match(regionMessage({code: 'flow-fault-phases', component: 'FL1', value: 'bcg'}, l), /FL1.*bcg/);
});
