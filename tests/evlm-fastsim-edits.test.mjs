// The rest of what the Fast Sim diagram edits, written into the .evlm text (assets/js/evlm/fastsim-sync.js, docs/evlm/PLANO.md PR 6c.2):
// two nets joined by a wire, a junction and a net label of a stored drawing, a component of another type, a component and a submodel
// renamed. Each becomes the lines it touches; the text read again has the connections of the diagram.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createEvlmDocument, EvlmEditError } from '../assets/js/evlm/edit.js';
import { applyDiagram } from '../assets/js/evlm/fastsim-sync.js';
import { endpointPosition } from '../assets/js/editor/document.js';
import { createFastsimRegistry, renameSubmodel, extractSubmodel } from '../assets/js/fastsim/submodel.js';
import { FASTSIM_MODEL_TYPES } from '../assets/js/editor/domains/fastsim.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const lines = (t) => t.split('\n');
const diff = (before, after) => ({ gone: lines(before).filter((l) => !lines(after).includes(l)), added: lines(after).filter((l) => !lines(before).includes(l)) });
const comp = (m, id) => m.diagram.components.find((c) => c.id === id);
const pinAt = (m, id, pin) => endpointPosition(m.diagram, createFastsimRegistry(m.submodels ?? {}), { componentId: id, portId: pin });
/** A wire between two pins, routed far below the drawing (only horizontal and vertical segments; a pin it crosses connects). */
const pinWire = (m, from, to, y0 = 6000 + 20 * m.diagram.wires.length) => {
  const a = pinAt(m, ...from), b = pinAt(m, ...to);
  return { id: `Wt${m.diagram.wires.length + 1}`, from: { componentId: from[0], portId: from[1] }, to: { componentId: to[0], portId: to[1] }, vertices: [{ x: a.x, y: y0 }, { x: b.x, y: y0 }] };
};
/** What the editor's renameComponent does: the component and the ends of its wires take the new id. */
const renameIn = (m, from, to) => {
  comp(m, from).id = to;
  for (const w of m.diagram.wires ?? []) for (const e of [w.from, w.to]) if (e?.componentId === from) e.componentId = to;
};
const meaning = (doc) => JSON.stringify(doc.view.ir, (k, v) => (['source', 'span', 'line', 'layout', 'wires'].includes(k) ? undefined : v));
const SMALL = `evlm 1
model small
  netlist
    V1 = vdc(p=a, n=gnd, V=1)
    R1 = resistor(p=a, n=b, R=1)
    R2 = resistor(p=b, n=c, R=2)   % a comment that stays
    R3 = resistor(p=c, n=gnd, R=3)
  end
  probes
    vb = probe(net=b)
  end
  simulation = transient(tStop=0.001, dt=1e-6)
end
`;

test('two nets joined by a wire: the net the text names elsewhere (or the one with more pins) stays, the pins of the other take it', () => {
  const doc = createEvlmDocument(SMALL), m = structuredClone(doc.view.model);
  m.diagram.wires.push(pinWire(m, ['R1', 'p'], ['R2', 'n']));   // a joins c
  let r = applyDiagram(doc, m, doc.viewRevision);
  assert.deepEqual(r.steps.filter(([op]) => op === 'setPin').map(([, a]) => `${a.id}.${a.pin}=${a.net}`).sort(), ['R2.n=a', 'R3.p=a']);
  assert.match(doc.text, /R2 = resistor\(p=b, n=a, R=2\)   % a comment that stays/);
  doc.undo();
  // the probe's net b keeps its name: the pins of a move to b
  const m2 = structuredClone(doc.view.model);
  m2.diagram.wires.push(pinWire(m2, ['R1', 'p'], ['R1', 'n']));
  r = applyDiagram(doc, m2, doc.viewRevision);
  assert.deepEqual(r.steps.filter(([op]) => op === 'setPin').map(([, a]) => `${a.id}.${a.pin}=${a.net}`).sort(), ['R1.p=b', 'V1.p=b']);
  assert.match(doc.text, /vb = probe\(net=b\)/);
  doc.undo();
  // the ground and the probe's net are both named by the text: that join is refused with the reason, and nothing is written
  const m3 = structuredClone(doc.view.model);
  m3.diagram.wires.push(pinWire(m3, ['R2', 'p'], ['R3', 'n']));
  assert.throws(() => applyDiagram(doc, m3, doc.viewRevision), (e) => e instanceof EvlmEditError && /junta (gnd e b|b e gnd)/.test(e.message));
  assert.equal(doc.text, SMALL);
});

test('a component of another type: its line is written again with its nets and the arguments the editor keeps', () => {
  const doc = createEvlmDocument(SMALL), m = structuredClone(doc.view.model);
  // what the editor's type change leaves: the new type's parameters, with its defaults
  const defaults = Object.fromEntries(Object.entries(FASTSIM_MODEL_TYPES.capacitor.params).map(([k, s]) => [k, s.default]));
  Object.assign(comp(m, 'R2'), { type: 'capacitor', params: { ...defaults, C: '2e-6' } });
  applyDiagram(doc, m, doc.viewRevision);
  assert.match(doc.text, /\n {4}R2 = capacitor\(p=b, n=c, C=2e-6\)   % a comment that stays\n/);
  assert.ok(createEvlmDocument(doc.text).view.ok);
});

test('a component renamed: its line, its layout line and the wires drawn on it take the new name; the rest stays', () => {
  const p = 'experiments/fast-sim/examples/rl-pi.evlm', text = read(p), doc = createEvlmDocument(text), m = structuredClone(doc.view.model);
  const c = comp(m, 'R1');
  c.id = 'Rload';
  for (const w of m.diagram.wires) for (const e of [w.from, w.to]) if (e?.componentId === 'R1') e.componentId = 'Rload';
  applyDiagram(doc, m, doc.viewRevision);
  const d = diff(text, doc.text);
  assert.deepEqual(d.added.map((l) => l.trim()).sort(), ['Rload = place(x=240, y=80)', 'Rload = resistor(p=n1, n=n2, R=R)', 'W3 = wire(Rload.n, AM1.p, via=[320 100; 320 90])', 'W5 = wire(Vs.p, Rload.p, via=[80 100])']);
  assert.equal(d.gone.length, 4);
  assert.equal(meaning(doc).replaceAll('Rload', 'R1'), meaning(createEvlmDocument(text)));
  doc.undo();
  assert.equal(doc.text, text);
});

test('junctions and net labels of a stored drawing: one line each in wires, added, moved or taken out', () => {
  const p = 'experiments/fast-sim/examples/rl-pi.evlm', text = read(p);
  // J1 replaced by J3 at the same place, its three wires ending on J3
  let doc = createEvlmDocument(text), m = structuredClone(doc.view.model);
  const j1 = m.diagram.junctions.find((j) => j.id === 'J1');
  m.diagram.junctions = m.diagram.junctions.filter((j) => j !== j1).concat({ id: 'J3', position: { ...j1.position } });
  for (const w of m.diagram.wires) for (const e of [w.from, w.to]) if (e?.junctionId === 'J1') e.junctionId = 'J3';
  applyDiagram(doc, m, doc.viewRevision);
  let d = diff(text, doc.text);
  assert.ok(d.gone.some((l) => /J1 = junction/.test(l)) && d.added.some((l) => /^\s+J3 = junction\(x=590, y=20\)$/.test(l)));
  assert.deepEqual(d.added.filter((l) => /wire\(/.test(l)).map((l) => l.trim().split(' ')[0]).sort(), ['W6', 'W7', 'W8']);
  assert.equal(meaning(doc), meaning(createEvlmDocument(text)));
  // a net label added far away (it joins nothing yet), and NL5 taken out with its wire: P3.u leaves the net vcmd
  doc = createEvlmDocument(text); m = structuredClone(doc.view.model);
  const nl5 = comp(m, 'NL5');
  m.diagram.components = m.diagram.components.filter((c) => c !== nl5).concat({ ...structuredClone(nl5), id: 'NL6', position: { x: 3000, y: 3000 } });
  m.diagram.wires = m.diagram.wires.filter((w) => w.id !== 'W16');
  const r = applyDiagram(doc, m, doc.viewRevision);
  d = diff(text, doc.text);
  assert.ok(d.added.some((l) => /^\s+NL6 = net_label\('vcmd', x=3000, y=3000, mirror=true\)$/.test(l)));
  assert.ok(d.gone.some((l) => /NL5 = net_label/.test(l)) && d.gone.some((l) => /W16 = wire/.test(l)));
  assert.deepEqual(r.steps.filter(([op]) => op === 'setPin').map(([, a]) => `${a.id}.${a.pin}`), ['P3.u']);
});

test('a submodel renamed in the page: its model line and its instances take the new name, its text stays as written', () => {
  const p = 'docs/evlm/examples/inverter_bus.evlm', text = read(p), doc = createEvlmDocument(text);
  const m = renameSubmodel(structuredClone(doc.view.model), 'controller', 'ctl');
  const r = applyDiagram(doc, m, doc.viewRevision);
  assert.deepEqual([...new Set(r.steps.map(([op]) => op))], ['renameModel']);
  const d = diff(text, doc.text);
  assert.ok(d.added.some((l) => /^\s+model ctl$/.test(l)));
  assert.ok(d.added.every((l) => /\bctl\b/.test(l)), d.added.join('\n'));
  assert.equal(meaning(doc).replaceAll('"ctl"', '"controller"'), meaning(createEvlmDocument(text)));
});

test('a submodel made from a selection: its block, the instance in place of the components, and the wires that ended on them', () => {
  const p = 'experiments/fast-sim/examples/rl-pi.evlm', text = read(p), doc = createEvlmDocument(text), m = structuredClone(doc.view.model);
  const r = extractSubmodel({ diagram: m.diagram, selection: ['AM1', 'L1'], key: 'load', parent: m, submodels: m.submodels });
  m.submodels = { ...m.submodels, load: { ...r.submodel, name: 'load' } };
  m.diagram = r.diagram;
  applyDiagram(doc, m, doc.viewRevision);   // throws when the text read again does not have the connections of the diagram
  const v = createEvlmDocument(doc.text).view;
  assert.ok(v.ok, JSON.stringify(v.problems));
  assert.ok(!/^\s+(AM1|L1) = (ammeter|inductor)/m.test(doc.text.slice(0, doc.text.indexOf('model load'))), 'the components left the root netlist');
  assert.match(doc.text, new RegExp(`\\n {4}${r.instanceId} = load\\(`));
  assert.match(doc.text, /\n {2}model load\n[^]*AM1 = ammeter\(p=AM1_p, n=n1, i=AM1_i\)/);
  doc.undo();
  assert.equal(doc.text, text);
});

test('a renamed component keeps every association by name: its C fence, a Name.pin in the analysis; a name it cannot follow refuses the rename', () => {
  const p = 'docs/evlm/examples/buck_isr.evlm', text = read(p);
  // PI1, the simple_c block of the submodel isr, and its fence ```c PI1
  let doc = createEvlmDocument(text), m = structuredClone(doc.view.model);
  renameIn(m.submodels.isr, 'PI1', 'PIctl');
  applyDiagram(doc, m, doc.viewRevision);
  let d = diff(text, doc.text);
  assert.deepEqual(d.added.map((l) => l.trim()), ['PIctl = simple_c(', '```c PIctl']);
  assert.equal(d.gone.length, 2);
  const after = createEvlmDocument(doc.text).view;
  assert.ok(after.ir.models.isr.components.some((c) => c.name === 'PIctl'));
  assert.equal(meaning(createEvlmDocument(doc.text)).replaceAll('PIctl', 'PI1'), meaning(createEvlmDocument(text)), 'the same model, with the code still on its block');
  // REF, cited by the analysis as REF.y
  doc = createEvlmDocument(text); m = structuredClone(doc.view.model);
  renameIn(m, 'REF', 'VREF');
  applyDiagram(doc, m, doc.viewRevision);
  d = diff(text, doc.text);
  assert.ok(d.added.some((l) => /^\s+analysis = ac\(input=VREF\.y,/.test(l)) && d.added.some((l) => /^\s+VREF = constant\(y=vr, value=Vref\)$/.test(l)));
  // a script that mentions the old name: the rename is refused and nothing changes
  const small = SMALL.replace('  simulation =', '  ```evls post\n  disp(R2)\n  ```\n  simulation =');
  doc = createEvlmDocument(small); m = structuredClone(doc.view.model);
  renameIn(m, 'R2', 'Rmid');
  assert.throws(() => applyDiagram(doc, m, doc.viewRevision), (e) => e instanceof EvlmEditError && /R2 é citado/.test(e.message));
  assert.equal(doc.text, small);
});

test('an edit refused after it was written (its connections differ) leaves the text, the revisions, undo and redo as they were', () => {
  const doc = createEvlmDocument(SMALL);
  doc.setText(SMALL.replace('R=3', 'R=4'));
  doc.setText(SMALL.replace('R=3', 'R=5'));
  doc.undo();   // one step to redo
  const before = { text: doc.text, revision: doc.revision, viewRevision: doc.viewRevision, view: doc.view, canUndo: doc.canUndo, canRedo: doc.canRedo };
  const m = structuredClone(doc.view.model);
  comp(m, 'R2').position.x += 4000;
  // the check sees the new view and refuses it
  assert.throws(() => doc.transaction([['move', { id: 'R2', x: 4000, y: 0 }]], doc.viewRevision, { accept: () => { throw new EvlmEditError('diagram', 'refused'); } }), /refused/);
  // a rename the text cannot follow is refused inside the transaction
  const s2 = createEvlmDocument(SMALL.replace('  simulation =', '  ```evls post\n  disp(R2)\n  ```\n  simulation ='));
  const h2 = { text: s2.text, revision: s2.revision, canUndo: s2.canUndo, canRedo: s2.canRedo };
  const m2 = structuredClone(s2.view.model); renameIn(m2, 'R2', 'Rmid');
  assert.throws(() => applyDiagram(s2, m2, s2.viewRevision));
  assert.deepEqual({ text: s2.text, revision: s2.revision, canUndo: s2.canUndo, canRedo: s2.canRedo }, h2);
  assert.deepEqual({ text: doc.text, revision: doc.revision, viewRevision: doc.viewRevision, view: doc.view, canUndo: doc.canUndo, canRedo: doc.canRedo }, before);
  doc.redo();
  assert.equal(doc.text, SMALL.replace('R=3', 'R=5'), 'the redo history is still there');
  doc.undo(); doc.undo();
  assert.equal(doc.text, SMALL);
});
