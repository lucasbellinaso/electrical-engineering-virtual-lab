// The Fast Sim editor's changes written back into the .evlm text (assets/js/evlm/fastsim-sync.js, docs/evlm/PLANO.md PR 6b.4): a move,
// a parameter changed in the inspector and a wire redrawn change only their lines, as one step of undo; adding, removing or reconnecting
// components in the diagram is refused with the reason and writes nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createEvlmDocument, EvlmEditError } from '../assets/js/evlm/edit.js';
import { applyDiagram, diagramSteps } from '../assets/js/evlm/fastsim-sync.js';

const read = (n) => readFileSync(new URL(`../docs/evlm/examples/${n}`, import.meta.url), 'utf8');
const editorCopy = (doc) => structuredClone(doc.view.model);
const comp = (m, id) => m.diagram.components.find((c) => c.id === id);

test('an untouched diagram writes nothing', () => {
  for (const n of ['buck_interleaved.evlm', 'pll_lab.evlm', 'buck_isr.evlm', 'inverter_bus.evlm', 'geracao_distribuida.evlm']) {
    const doc = createEvlmDocument(read(n));
    assert.deepEqual(diagramSteps(doc.view, editorCopy(doc)), { steps: [], refused: [] }, n);
  }
});

test('a move and a parameter changed in the editor become their lines, in one step of undo', () => {
  const text = read('buck_interleaved.evlm'), doc = createEvlmDocument(text), m = editorCopy(doc);
  comp(m, 'C1').position.x += 1000;
  comp(m, 'C1').params.C = '2*C';
  const am = comp(m, 'AM_2').position; am.x += 1000;   // away from every other pin: a pin that touches another one connects
  const r = applyDiagram(doc, m, doc.viewRevision);
  assert.equal(r.steps.length, 3);
  assert.match(doc.text, /C1 = capacitor\(p=vo, n=gnd, C=2\*C\)/);
  assert.match(doc.text, /C1 = place\(x=2130, y=820\)/);
  assert.match(doc.text, new RegExp(`AM\\(2\\) = place\\(x=${am.x}, y=${am.y}\\)`));
  assert.equal(comp(doc.view.model, 'C1').position.x, 2130);
  doc.undo();
  assert.equal(doc.text, text);
});

test('adding, removing or reconnecting in the diagram is refused with the reason and writes nothing', () => {
  const text = read('buck_interleaved.evlm'), doc = createEvlmDocument(text), v = doc.viewRevision;
  const refuse = (change, re) => {
    const m = editorCopy(doc); change(m);
    assert.throws(() => applyDiagram(doc, m, v), (e) => e instanceof EvlmEditError && re.test(e.message));
    assert.equal(doc.text, text);
  };
  refuse((m) => { m.diagram.components.push({ ...structuredClone(comp(m, 'C1')), id: 'C9' }); }, /C9: componentes novos/);
  refuse((m) => { m.diagram.components = m.diagram.components.filter((c) => c.id !== 'C1'); }, /C1: para tirar/);
  refuse((m) => { const w = m.diagram.wires.find((x) => x.from.componentId === 'C1' || x.to.componentId === 'C1'); m.diagram.wires = m.diagram.wires.filter((x) => x !== w); }, /ligações mudaram/);
  refuse((m) => { comp(m, 'GND1').position = { x: 1, y: 1 }; }, /posicionamento automático/);
});
