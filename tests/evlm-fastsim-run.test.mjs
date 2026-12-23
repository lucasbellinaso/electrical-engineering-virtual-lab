// Simulate from the .evlm document in memory (assets/js/evlm/fastsim-run.js, docs/evlm/PLANO.md PR 6c.3): the diagram's pending changes go
// into the document first and nothing else changes it; text not applied, a change that cannot be written and an error stop the run with the
// reason; a change of numbers only keeps the last run's model and takes in just those numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { prepareDocumentRun } from '../assets/js/evlm/fastsim-run.js';
import { printEvlmModel } from '../assets/js/evlm/fastsim-print.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const RL = 'experiments/fast-sim/examples/rl-pi.evlm';
const opts = { create: (t) => createEvlmDocument(t), print: (m) => printEvlmModel(m).text };
const state = (d) => ({ text: d.text, revision: d.revision, viewRevision: d.viewRevision, canUndo: d.canUndo, canRedo: d.canRedo });
const comp = (m, id) => m.diagram.components.find((c) => c.id === id);

test('with nothing pending, Simulate leaves the document as it is: text, revisions, undo and redo', () => {
  for (const generated of [false, true]) {
    const doc = createEvlmDocument(generated ? printEvlmModel(createEvlmDocument(read(RL)).view.model).text : read(RL));
    doc.setText(doc.text.replace('Iref = param(5,', 'Iref = param(6,')); doc.undo();   // one step to redo
    const before = state(doc);
    for (let i = 0; i < 2; i++) {
      const r = prepareDocumentRun({ doc, generated, model: structuredClone(doc.view.model), ...opts, last: null });
      assert.equal(r.ok, true, JSON.stringify(r.reason));
      assert.deepEqual(state(r.doc), before, generated ? 'generated' : 'written');
    }
  }
});

test('text not applied, a diagram change the text cannot hold and an error stop Simulate with the reason, and change nothing', () => {
  const doc = createEvlmDocument(read(RL)), before = state(doc);
  let r = prepareDocumentRun({ doc, textDirty: true, model: structuredClone(doc.view.model), ...opts });
  assert.equal(r.ok, false); assert.equal(r.reason.code, 'dirty'); assert.match(r.reason.message, /não foram aplicadas/);
  // a programmable block's pin count is derived from its text: the diagram cannot change it
  const m = structuredClone(doc.view.model); comp(m, 'CTL').params.nout = 2;
  r = prepareDocumentRun({ doc, model: m, ...opts });
  assert.equal(r.ok, false); assert.match(r.reason.message, /nada foi simulado/);
  assert.deepEqual(state(doc), before);
  // an error in the text (an undefined name): the line comes with the reason
  const bad = createEvlmDocument(read(RL).replace('R1 = resistor(p=n1, n=n2, R=R)', 'R1 = resistor(p=n1, n=n2, R=Rxyz)'));
  r = prepareDocumentRun({ doc: bad, model: structuredClone(bad.view.model), ...opts });
  assert.equal(r.ok, false); assert.ok(r.reason.line > 1); assert.match(r.reason.message, /Rxyz/);
  // what the FastSim does not run yet (E116)
  const isr = createEvlmDocument(read('docs/evlm/examples/buck_isr.evlm'));
  r = prepareDocumentRun({ doc: isr, model: structuredClone(isr.view.model), ...opts });
  assert.equal(r.ok, false); assert.equal(r.reason.code, 'E116');
});

test('a pending diagram change goes into the document (one step of undo) and is what runs', () => {
  const text = read(RL), doc = createEvlmDocument(text), m = structuredClone(doc.view.model);
  comp(m, 'R1').params.R = '2*R';
  const r = prepareDocumentRun({ doc, model: m, ...opts });
  assert.equal(r.ok, true);
  assert.match(doc.text, /R1 = resistor\(p=n1, n=n2, R=2\*R\)/);
  assert.equal(comp(r.model, 'R1').params.R, '2*R');
  doc.undo();
  assert.equal(doc.text, text);
});

const ALL = [
  ...readdirSync(new URL('../experiments/fast-sim/examples/', import.meta.url)).filter((f) => f.endsWith('.evlm')).map((n) => `experiments/fast-sim/examples/${n}`),
  ...['buck_interleaved.evlm', 'pll_lab.evlm', 'inverter_bus.evlm'].map((n) => `docs/evlm/examples/${n}`),
];
const NUM = /^(\s+)(\w+) = param\(([-+]?\d+\.?\d*(?:[eE][-+]?\d+)?)(,|\))/m;

test('a change of numbers only: the last run\'s model with just those numbers, equal to the model the new text compiles to', () => {
  let checked = 0;
  for (const p of ALL) {
    const doc = createEvlmDocument(read(p));
    if (!doc.view.canSimulate) continue;
    const first = prepareDocumentRun({ doc, model: structuredClone(doc.view.model), ...opts });
    assert.equal(first.ok, true, p);
    assert.equal(first.kind, 'structural', 'the first run builds the model');
    const last = { ir: first.ir, model: first.model };
    // the same model again: the last model runs
    const again = prepareDocumentRun({ doc, model: structuredClone(doc.view.model), ...opts, last });
    assert.equal(again.kind, 'none'); assert.equal(again.model, last.model);
    // the first parameter written as a number, scaled (a structural one, a count, changes the structure instead), and the end time
    const hit = NUM.exec(doc.text);
    if (!hit) continue;
    const scaled = String(Number(hit[3]) * 1.25 || 0.5);
    let next = doc.text.replace(NUM, `${hit[1]}${hit[2]} = param(${scaled}${hit[4]}`);
    next = next.replace(/(transient\([^)]*?tStop=)([\d.eE+-]+)/, (_, a, t) => `${a}${Number(t) * 2}`);   // not the one of a scenario
    doc.setText(next);
    const r = prepareDocumentRun({ doc, model: structuredClone(doc.view.model), ...opts, last });
    assert.equal(r.ok, true, p);
    if (r.kind !== 'numeric') { assert.equal(r.kind, 'structural', p); assert.equal(r.model, doc.view.model); continue; }
    assert.ok(r.numeric.some((n) => n.path.join('.') === `parameters.${hit[2]}`), p);
    assert.notEqual(r.model, last.model, 'the last model is not changed in place');
    const strip = (x) => JSON.parse(JSON.stringify(x, (k, v) => (['diagram', 'layout', 'wiring', 'drawings'].includes(k) ? undefined : v)));
    assert.deepEqual(strip(r.model), strip(doc.view.model), p);
    checked++;
  }
  assert.ok(checked >= 4, `numeric updates checked on ${checked} examples`);
});

test('a structural change runs the new model', () => {
  const doc = createEvlmDocument(read(RL));
  const first = prepareDocumentRun({ doc, model: structuredClone(doc.view.model), ...opts });
  doc.setText(doc.text.replace('Iref = param(5,', 'Iref = param(Kp/4,'));   // an expression where a number was: the model is built again
  const r = prepareDocumentRun({ doc, model: structuredClone(doc.view.model), ...opts, last: { ir: first.ir, model: first.model } });
  assert.equal(r.kind, 'structural'); assert.equal(r.model, doc.view.model);
});
