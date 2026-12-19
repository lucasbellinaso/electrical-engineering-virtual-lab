// The Fast Sim editor's changes written back into the .evlm text (assets/js/evlm/fastsim-sync.js, docs/evlm/PLANO.md PR 6b.4): a move,
// a parameter changed in the inspector and a wire redrawn change only their lines, as one step of undo; adding, removing or reconnecting
// components in the diagram is refused with the reason and writes nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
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
  // the text had no layout: the first move fixes every component where the editor shows it, so reading it again draws the same
  assert.equal(r.steps.filter(([op]) => op === 'setParam').length, 1);
  assert.equal(r.steps.filter(([op]) => op === 'move').length, Object.keys(doc.view.sources[doc.view.root]).filter((k) => !k.includes(':')).length);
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

/** Every .evlm example of the language and of the Fast Sim, with what each one exercises. */
const ALL = [
  ...['buck_interleaved.evlm', 'pll_lab.evlm', 'buck_isr.evlm', 'inverter_bus.evlm', 'geracao_distribuida.evlm', 'supervisor_futuro.evlm'].map((n) => ['docs/evlm/examples/', n]),
  ...readdirSync(new URL('../experiments/fast-sim/examples/', import.meta.url)).filter((f) => f.endsWith('.evlm')).map((n) => ['experiments/fast-sim/examples/', n]),
];
const readAt = (dir, n) => readFileSync(new URL(`../${dir}${n}`, import.meta.url), 'utf8');
/** The IR of a text without where each item was written: what the model means, to compare two texts. */
const meaning = (doc) => JSON.stringify(doc.view.ir, (k, v) => (['source', 'span', 'line', 'layout'].includes(k) ? undefined : v));
/** Where each component is drawn. When the text does not hold the whole drawing, the automatic layout draws the missing wires, ground
 *  symbols and net labels again, so only the components written in the text are compared; a whole stored drawing is compared whole. */
const positions = (m, view, whole) => [[view.root, m], ...Object.entries(m.submodels ?? {})].flatMap(([key, x]) => {
  const src = view.sources[key] ?? {};
  return (x.diagram?.components ?? []).filter((c) => whole || src[c.id]).map((c) => `${key}/${c.id}@${c.position.x},${c.position.y},${c.rotation ?? 0}`);
}).sort();

test('round trip of every example, at every level: a component moved in the diagram changes only its layout line, and the reopened text means the same and draws the same', () => {
  const kinds = new Set();
  for (const [dir, n] of ALL) {
    const text = readAt(dir, n), doc = createEvlmDocument(text);
    if (!doc.view.model) continue;   // a text whose meaning the editor cannot draw yet
    const ir = doc.view.ir;
    if (Object.keys(ir.models).length > 1) kinds.add('hierarchy');
    if (/\bvariants\b/.test(text)) kinds.add('variants');
    if (/\bfor \w+ =/.test(text)) kinds.add('arrays');
    if (/```c\b/.test(text)) kinds.add('C code');
    if (/=\s*[A-Za-z_]\w*\s*[*/+-]/.test(text)) kinds.add('calculated parameters');
    if (/phasor\(/.test(text)) kinds.add('phasor ports');
    const before = meaning(doc);
    // one component of each level whose move keeps every connection (a pin that touches another one connects)
    const m = structuredClone(doc.view.model), moved = [];
    for (const [key, lvl] of [[doc.view.root, m], ...Object.entries(m.submodels ?? {})]) {
      if (!doc.view.sources[key] || !lvl.diagram) continue;
      const order = [...lvl.diagram.components].sort((a, b) => a.id.startsWith('PORT_') - b.id.startsWith('PORT_'));   // a port when nothing else
      for (const c of order) {
        if (!doc.view.sources[key][c.id]) continue;
        const was = { ...c.position };
        c.position = { x: was.x + 4000, y: was.y };
        if (!diagramSteps(doc.view, m).refused.length) { moved.push(`${key}/${c.id}`); break; }
        c.position = was;
      }
    }
    assert.ok(moved.length, `${n}: nothing could be moved`);
    applyDiagram(doc, m, doc.viewRevision);
    const changed = doc.text.split('\n').filter((l) => !text.split('\n').includes(l));
    assert.ok(changed.every((l) => /= place\(|^\s*layout$|^\s*end$/.test(l)), `${n}: only layout lines change: ${changed.join(' | ')}`);
    assert.ok(text.split('\n').every((l) => doc.text.split('\n').includes(l) || /= place\(/.test(l)), `${n}: no other line is lost`);
    const again = createEvlmDocument(doc.text);
    assert.equal(meaning(again), before, `${n}: the reopened text means the same`);
    const whole = dir.startsWith('experiments/');   // the Fast Sim examples store their whole drawing
    assert.deepEqual(positions(again.view.model, doc.view, whole), positions(m, doc.view, whole), `${n}: and draws the same`);
    if (whole) assert.deepEqual(again.view.model.diagram.wires, m.diagram.wires, `${n}: with the same wires`);
    assert.equal(again.text, doc.text, `${n}: and saves back byte for byte`);
  }
  for (const k of ['hierarchy', 'variants', 'arrays', 'C code', 'calculated parameters', 'phasor ports']) assert.ok(kinds.has(k), `the examples cover ${k}`);
});

test('a stored wire redrawn in the editor changes only its line', () => {
  const text = readAt('experiments/fast-sim/examples/', 'rl-pi.evlm'), doc = createEvlmDocument(text), m = structuredClone(doc.view.model);
  // a wire whose vertices can move without touching another pin or wire (a contact connects)
  let w = null;
  for (const x of m.diagram.wires.filter((y) => (y.vertices ?? []).length && doc.view.sources[doc.view.root][`wire:${y.id}`])) {
    const was = x.vertices;
    for (const d of [10, -10, 20, -20]) {
      x.vertices = was.map((p) => ({ x: p.x + d, y: p.y }));
      if (!diagramSteps(doc.view, m).refused.length) { w = x; break; }
      x.vertices = was;
    }
    if (w) break;
  }
  assert.ok(w, 'a stored wire with vertices that can move');
  const r = applyDiagram(doc, m, doc.viewRevision);
  assert.deepEqual(r.steps.map(([op]) => op), ['setWire']);
  const gone = text.split('\n').filter((l) => !doc.text.split('\n').includes(l)), added = doc.text.split('\n').filter((l) => !text.split('\n').includes(l));
  assert.equal(gone.length, 1); assert.equal(added.length, 1);
  assert.match(added[0], new RegExp(`^\\s*${w.id} = wire\\(`));
  assert.deepEqual(createEvlmDocument(doc.text).view.model.diagram.wires.find((x) => x.id === w.id).vertices, w.vertices);
});
