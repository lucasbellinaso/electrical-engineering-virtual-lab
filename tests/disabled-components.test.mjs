// Components disabled in the simulation (docs/VISUAL-EDITOR.md, "Desabilitar um componente"): out of the circuit in both simulators, kept in the drawing and in the file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRegistry, createDocument, fromJSON } from '../assets/js/editor/document.js';
import { createCommandStack } from '../assets/js/editor/commands.js';
import { buildContextMenu } from '../assets/js/editor/view/context-menu-model.js';
import { analogDomain, buildNetlist } from '../assets/js/editor/domains/analog.js';
import { parseNetlistText, applyNetlistText } from '../assets/js/editor/domains/analog-sync.js';
import { createFastSimRegistry } from '../assets/js/fastsim/submodel.js';
import { flattenModel, toNetlist } from '../assets/js/fastsim/model.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { evlmView } from '../assets/js/evlm/fastsim-view.js';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { applyDiagram } from '../assets/js/evlm/fastsim-sync.js';
import { printEvlmModel } from '../assets/js/evlm/fastsim-print.js';
import { classifyChange, compileEvlm } from '../assets/js/evlm/compile-fastsim.js';
import { FASTSIM_ENGINE } from '../assets/js/evlm/fastsim-engine.js';
import { buildSimpleC } from '../assets/js/fastsim/simple-c-build.js';
import { makeLoader } from './helpers/harness.mjs';

const loader = makeLoader(mkdtempSync(join(tmpdir(), 'fs-off-')));
const EVLM = `evlm 1\nmodel t\nnetlist\nG = ground(p=gnd)\nV1 = vdc(p=a, n=gnd, V=10)\nR1 = resistor(p=a, n=o, R=1)\nR2 = resistor(p=o, n=gnd, R=1)   % carga\nR3 = resistor(p=o, n=gnd, R=1)\nVM = voltmeter(p=o, n=gnd, v=vo)\nPB = probe(u=vo, name='vo')\nend\nsimulation = transient(tStop=1e-3, dt=1e-5)\nend\n`;
const ids = (m) => flattenModel(m).components.map((c) => c.id).sort();
const end = async (m) => (await runModel(m, {}, { loader })).signals.vo.at(-1);

test('the menu offers what applies to the selection: disable, enable, or both when it is mixed', () => {
  const of = (o) => buildContextMenu({ kind: 'component', components: 2, wires: 0, ...o }).map((x) => x.id).filter((x) => /able$/.test(x));
  assert.deepEqual([of({ enabled: 2, disabled: 0 }), of({ enabled: 0, disabled: 2 }), of({ enabled: 1, disabled: 1 }), of({ enabled: 0, disabled: 0 }), of({})], [['disable'], ['enable'], ['disable', 'enable'], [], []]);
});

test('one step of undo, no change to wires or parameters, and only parts of the circuit', () => {
  const doc = fromJSON(evlmView(EVLM).model.diagram, createFastSimRegistry()), stack = createCommandStack(doc), before = doc.toJSON();
  const ground = doc.state.components.find((c) => c.type === 'ground').id;
  assert.equal(stack.setDisabled(['R2', 'R3', ground], true), true);
  assert.deepEqual(doc.state.components.filter((c) => c.disabled).map((c) => c.id), ['R2', 'R3']); assert.equal(stack.undoDepth, 1);
  assert.deepEqual(doc.state.wires, before.wires); assert.equal(stack.setDisabled(['R2'], true), false, 'already out');
  assert.deepEqual(fromJSON(doc.toJSON(), createFastSimRegistry()).state.components, doc.state.components, 'kept in the JSON');
  stack.setDisabled(['R2', 'R3'], false); stack.undo(); stack.undo();
  assert.deepEqual(doc.toJSON(), before);
  const bad = structuredClone(before); bad.components.find((c) => c.id === ground).disabled = true;
  assert.throws(() => fromJSON(bad, createFastSimRegistry()), /disabled/);
});

test('FastSim: out of the circuit that runs, in the netlist that is written', async () => {
  const model = evlmView(EVLM).model, off = structuredClone(model);
  off.diagram.components.find((c) => c.id === 'R3').disabled = true;
  assert.ok(Math.abs(await end(model) - 10 / 3) < 1e-6); assert.ok(Math.abs(await end(off) - 5) < 1e-6);
  assert.deepEqual(ids(off), ids(model).filter((x) => x !== 'R3'));
  assert.equal(toNetlist(off).components.find((c) => c.id === 'R3').disabled, true);
  const text = evlmView(EVLM.replace('R3 = resistor(p=o, n=gnd, R=1)', 'R3 = resistor(p=o, n=gnd, R=1, disabled=true)')).model;
  assert.equal(text.diagram.components.find((c) => c.id === 'R3').disabled, true); assert.ok(Math.abs(await end(text) - 5) < 1e-6);
});

test('FastSim text: disabled=true goes to the component\'s own line and comes out of it', () => {
  const doc = createEvlmDocument(EVLM), edit = (f) => { const m = structuredClone(doc.view.model); f(m.diagram.components.find((c) => c.id === 'R2')); applyDiagram(doc, m, doc.view.viewRevision); };
  edit((c) => { c.disabled = true; });
  assert.match(doc.text, /R2 = resistor\(p=o, n=gnd, R=1, disabled=true\) {3}% carga/); assert.equal(doc.text.replace(', disabled=true', ''), EVLM);
  assert.equal(doc.view.model.diagram.components.find((c) => c.id === 'R2').disabled, true);
  const printed = printEvlmModel(doc.view.model).text;
  assert.match(printed, /R2 = resistor\([^)]*disabled=true\)/); assert.deepEqual(ids(evlmView(printed).model), ids(doc.view.model));
  edit((c) => { delete c.disabled; }); assert.equal(doc.text, EVLM); assert.equal(doc.view.model.diagram.components.some((c) => c.disabled), false);
  const ir = (t) => compileEvlm(t, { engine: FASTSIM_ENGINE }).ir;
  assert.equal(classifyChange(ir(EVLM), ir(EVLM.replace('R=1)   %', 'R=1, disabled=true)   %'))).kind, 'structural', 'Simulate builds the run again');
});

test('FastSim: a disabled submodel instance leaves with all that is inside it', () => {
  const t = 'evlm 1\nmodel t\nnetlist\nG = ground(p=gnd)\nV1 = vdc(p=a, n=gnd, V=10)\nX = z(p=a, n=gnd)\nY = z(p=a, n=gnd, disabled=true)\nend\nmodel z\nports\np = electrical()\nn = electrical()\nend\nnetlist\nR1 = resistor(p=p, n=n, R=1)\nend\nend\nend\n';
  const m = evlmView(t).model; assert.deepEqual(ids(m).filter((x) => /R1/.test(x)), ['X/R1']);
  assert.match(printEvlmModel(m).text, /Y = z\([^)]*disabled=true\)/);
});

test('a disabled signal source gives its net to another one, and comes back only when the net is free', () => {
  const t = 'evlm 1\nmodel t\nnetlist\nK1 = constant(y=u, value=1, disabled=true)\nK2 = constant(y=u, value=2)\nPB = probe(u=u, name=\'u\')\nend\nsimulation = transient(tStop=1e-3, dt=1e-5)\nend\n', v = evlmView(t);
  assert.ok(v.model.diagram, 'drawn'); assert.deepEqual(ids(v.model), ['K2', 'PB']);
  const doc = fromJSON(v.model.diagram, createFastSimRegistry()), stack = createCommandStack(doc);
  assert.throws(() => stack.setDisabled(['K1'], false), /driver/); assert.equal(doc.getComponent('K1').disabled, true);
  stack.setDisabled(['K2'], true); assert.equal(stack.setDisabled(['K1'], false), true);
});

const reg = createRegistry([analogDomain]);
const spice = (text) => { const r = parseNetlistText(text, { registry: reg }); assert.ok(r.ok ?? r.state, JSON.stringify(r.diagnostics)); return createDocument({ registry: reg, state: r.state }); };
const cards = (doc, o) => buildNetlist(doc, o).text.split('\n').filter((l) => /^[A-Za-z]/.test(l)).slice(1);

test('EEVL Spice: the card becomes a comment in the text and is not in the netlist that is solved', () => {
  const doc = spice('t\nV1 a 0 DC 10\nR1 a o 1\nR2 o 0 1\nR3 o 0 1\nD1 o 0 DM\n.model DM D(IS=1e-14)\n.end\n'), stack = createCommandStack(doc), all = cards(doc);
  stack.setDisabled(['R3', 'D1'], true);
  assert.deepEqual(cards(doc), all.filter((l) => !/^(R3|D1) /.test(l)), 'the others keep their nodes');
  const text = buildNetlist(doc, { layout: true }).text;
  assert.match(text, /^\* @off R3 N002 0 1$/m); assert.match(text, /^\* @off D1 N002 0 /m); assert.ok(!/^(R3|D1) /m.test(text));
  const back = spice(text);
  assert.deepEqual(back.state.components, doc.state.components); assert.equal(buildNetlist(back, { layout: true }).text, text);
  // enabled and disabled in the text
  assert.equal(applyNetlistText(stack, text.replace('* @off R3', 'R3')).ok, true); assert.equal(doc.getComponent('R3').disabled, undefined); assert.equal(doc.getComponent('D1').disabled, true);
});

test('EEVL Spice: every type that can be placed keeps its parameters and its state in the text', () => {
  const skipped = new Set(), done = [];
  for (const { type } of reg.listTypes ? reg.listTypes().map((x) => (typeof x === 'string' ? { type: x } : x)) : Object.keys(analogDomain.types).map((type) => ({ type }))) {
    const doc = createDocument({ domain: 'analog', registry: reg }), stack = createCommandStack(doc);
    let id; try { id = stack.addComponent({ type, position: { x: 100, y: 100 } }); } catch { skipped.add(type); continue; }
    if (!stack.setDisabled([id], true)) { skipped.add(type); continue; }
    assert.deepEqual(cards(doc), [], type);
    const text = buildNetlist(doc, { layout: true }).text, back = spice(text);
    assert.deepEqual(back.state.components.map((c) => [c.id, c.type, c.disabled, c.params]), doc.state.components.map((c) => [c.id, c.type, c.disabled, c.params]), `${type}\n${text}`);
    done.push(type);
  }
  assert.ok(done.length > 20, `${done.length}; not: ${[...skipped]}`);
});

test('EEVL Spice: a coupling leaves with its inductor, and a source that reads a disabled part says so', () => {
  const doc = createDocument({ domain: 'analog', registry: reg }), stack = createCommandStack(doc), add = (type, x, params, id) => stack.addComponent({ type, position: { x, y: 100 }, params, id });
  add('cinductor', 100, { partner: 'LB', k: 0.9 }, 'LA'); add('cinductor', 200, { k: 0.9 }, 'LB');
  assert.ok(cards(doc).some((l) => /^K/.test(l)));
  stack.setDisabled(['LB'], true);
  assert.deepEqual(cards(doc).map((l) => l.split(' ')[0]), ['LA']); const text = buildNetlist(doc, { layout: true }).text; assert.match(text, /^\* @off K/m);
  assert.deepEqual(spice(text).state.components, doc.state.components);
  add('resistor', 300, { measureI: true }, 'R1'); add('icontrolled', 400, { symbolStyle: 'name', signal: 'I(R1)' }, 'F1');
  assert.ok(buildNetlist(doc).text);
  stack.setDisabled(['F1'], true); stack.setDisabled(['R1'], true);
  const both = buildNetlist(doc, { layout: true }).text; assert.deepEqual(spice(both).state.components, doc.state.components, both);
  stack.setDisabled(['F1'], false); assert.throws(() => buildNetlist(doc), /desabilitado/);
});

test('two meters with one name: the disabled one does not count', () => {
  const t = EVLM.replace("v=vo)", "v=vo)\nR9 = resistor(p=o, n=gnd, R=1)"), m = evlmView(t).model, reg2 = createFastSimRegistry();
  const doc = fromJSON(m.diagram, reg2), stack = createCommandStack(doc);
  const mk = (id, x) => stack.addComponent({ type: 'voltmeter', id, position: { x, y: 600 }, params: { symbolStyle: 'name', name: 'vsig' } });
  mk('VA', 400); mk('VB', 600);
  assert.throws(() => toNetlist({ diagram: doc.toJSON() }), /mesmo sinal/); stack.setDisabled(['VB'], true);
  assert.equal(toNetlist({ diagram: doc.toJSON() }, null, { live: true }).components.some((c) => c.id === 'VB'), false); assert.ok(toNetlist({ diagram: doc.toJSON() }));
});

test('EEVL Spice: a control does not find the signal of a disabled meter, and finds the one of a meter that takes its place', () => {
  const doc = createDocument({ domain: 'analog', registry: reg }), stack = createCommandStack(doc);
  const meter = (x) => stack.addComponent({ type: 'voltmeter', position: { x, y: 400 }, params: { symbolStyle: 'name', name: 'cmd' } });
  const first = meter(100); stack.addComponent({ type: 'switch', id: 'S1', position: { x: 100, y: 100 }, params: { control: 'name', signal: 'cmd' } });
  stack.addComponent({ type: 'vcontrolled', id: 'E1', position: { x: 300, y: 100 }, params: { symbolStyle: 'name', signal: 'cmd' } });
  assert.ok(buildNetlist(doc).text); stack.setDisabled([first], true);
  assert.throws(() => buildNetlist(doc), (e) => e.code === 'unknown-signal' && /cmd/.test(e.message));
  const second = meter(300); assert.match(buildNetlist(doc).text, / cmd /); assert.deepEqual(spice(buildNetlist(doc, { layout: true }).text).state.components, doc.state.components);
  // a named Hall sensor has its own pin: its net does not publish the name either
  stack.removeComponent([first, second]); const hall = stack.addComponent({ type: 'ammeter', position: { x: 100, y: 600 }, params: { symbolStyle: 'hall', name: 'cmd' } });
  const out = doc.ports(hall).find((q) => q.id === 'out').position; stack.addComponent({ type: 'resistor', id: 'R1', position: { x: 600, y: 600 } });
  stack.addWire({ from: { componentId: hall, portId: 'out' }, to: { point: { x: out.x + 100, y: out.y } }, vertices: [] });
  assert.ok(buildNetlist(doc).text); stack.setDisabled([hall], true); assert.throws(() => buildNetlist(doc), (e) => e.code === 'unknown-signal');
});

test('FastSim: C code that only disabled parts use is not compiled; an active instance or an inner scope compiles it', async () => {
  const c = (id, src) => ({ id, type: 'simple_c', params: { cSource: src, nin: 1, nout: 1 } }), sub = (key, id, off) => ({ id, type: `sub.${key}`, params: {}, ...(off ? { disabled: true } : {}) });
  const level = (components, submodels = {}) => ({ diagram: { components }, submodels });
  const built = async (m) => { const seen = []; await buildSimpleC(m, async ({ files }) => { const s = files['controller.c']; seen.push(/bad\w*/.exec(s)?.[0] ?? /ok\w*/.exec(s)[0]); return { exitCode: 0, wasm: new Uint8Array([1]) }; }); return seen.sort(); };
  const ctrl = (tag) => level([c('C1', `y1 = 0; /* ${tag} */`)]);
  assert.deepEqual(await built(level([sub('ctrl', 'X', true)], { ctrl: ctrl('badA') })), [], 'the only instance is out');
  assert.deepEqual(await built(level([sub('ctrl', 'X', true), sub('ctrl', 'Y')], { ctrl: ctrl('okB') })), ['okB'], 'one of two is in');
  assert.deepEqual(await built(level([sub('box', 'X')], { box: level([sub('ctrl', 'U', true)], {}), ctrl: ctrl('badC') })), [], 'out inside a submodel');
  assert.deepEqual(await built(level([sub('box', 'X', true)], { box: level([sub('ctrl', 'U')]), ctrl: ctrl('badD') })), [], 'inside one that is out');
  assert.deepEqual(await built(level([sub('box', 'X')], { box: level([sub('ctrl', 'U')], { ctrl: ctrl('okInner') }), ctrl: ctrl('badOuter') })), ['okInner'], 'the inner definition wins, as in the engine');
  assert.deepEqual(await built(level([sub('a', 'X')], { a: level([sub('b', 'Y')]), b: level([sub('a', 'Z'), c('C1', 'y1 = 0; /* okLoop */')]) })), ['okLoop'], 'a cycle ends here; the engine reports it');
  await assert.rejects(buildSimpleC(level([sub('ctrl', 'Y')], { ctrl: ctrl('badE') }), async () => ({ exitCode: 1, stderr: 'x' })), /C1/);
});
