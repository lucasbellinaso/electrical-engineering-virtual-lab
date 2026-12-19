// The Fast Sim editor's changes written back into the .evlm text (assets/js/evlm/fastsim-sync.js, docs/evlm/PLANO.md PR 6b.4): a move,
// a parameter changed in the inspector and a wire redrawn change only their lines, a component added, removed or reconnected becomes
// its netlist line with the nets of the text, all as one step of undo; what the text cannot hold is refused with the reason.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createEvlmDocument, EvlmEditError } from '../assets/js/evlm/edit.js';
import { applyDiagram, diagramSteps, evlmSaveText, simulateBlock } from '../assets/js/evlm/fastsim-sync.js';
import { printEvlmModel } from '../assets/js/evlm/fastsim-print.js';
import { endpointPosition } from '../assets/js/editor/document.js';
import { createFastsimRegistry } from '../assets/js/fastsim/submodel.js';

const read = (n) => readFileSync(new URL(`../docs/evlm/examples/${n}`, import.meta.url), 'utf8');
const editorCopy = (doc) => structuredClone(doc.view.model);
const comp = (m, id) => m.diagram.components.find((c) => c.id === id);

test('an untouched diagram writes nothing', () => {
  for (const n of ['buck_interleaved.evlm', 'pll_lab.evlm', 'buck_isr.evlm', 'inverter_bus.evlm', 'geracao_distribuida.evlm']) {
    const doc = createEvlmDocument(read(n));
    assert.deepEqual(diagramSteps(doc.view, editorCopy(doc)), { steps: [], refused: [], notes: [], redraw: false }, n);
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

const wiresOf = (m, id, pin) => m.diagram.wires.filter((w) => [w.from, w.to].some((e) => e?.componentId === id && (!pin || e.portId === pin)));
/** A wire between two pins, routed far below the drawing (the editor draws only horizontal and vertical segments, and a pin it crosses connects). */
const pinWire = (m, from, to, y0 = 6000 + 20 * m.diagram.wires.length) => {
  const a = endpointPosition(m.diagram, createFastsimRegistry(m.submodels ?? {}), { componentId: from[0], portId: from[1] });
  const b = endpointPosition(m.diagram, createFastsimRegistry(m.submodels ?? {}), { componentId: to[0], portId: to[1] });
  return { id: `Wt${m.diagram.wires.length + 1}`, from: { componentId: from[0], portId: from[1] }, to: { componentId: to[0], portId: to[1] }, vertices: [{ x: a.x, y: y0 }, { x: b.x, y: y0 }] };
};

test('a component added, removed or reconnected in the diagram becomes its netlist line, with the nets of the text', () => {
  const text = read('buck_interleaved.evlm');
  // added: a resistor wired to the pins of C1, so it takes the nets vo and gnd of the text
  let doc = createEvlmDocument(text), m = editorCopy(doc);
  m.diagram.components.push({ ...structuredClone(comp(m, 'R1')), id: 'R9', position: { x: 3000, y: 800 }, params: { ...comp(m, 'R1').params, R: '10' } });
  m.diagram.wires.push(pinWire(m, ['R9', 'p'], ['C1', 'p']));
  m.diagram.wires.push(pinWire(m, ['R9', 'n'], ['C1', 'n']));
  applyDiagram(doc, m, doc.viewRevision);
  assert.match(doc.text, /\n {4}R9 = resistor\(p=vo, n=gnd, R=10\)\n/);
  assert.match(doc.text, /R9 = place\(x=3000, y=800\)/);
  assert.ok(createEvlmDocument(doc.text).view.ok);
  doc.undo();
  assert.equal(doc.text, text, 'one undo');
  // removed: its line goes, and with it its layout line
  m = editorCopy(doc);
  m.diagram.wires = m.diagram.wires.filter((w) => !wiresOf(m, 'R1').includes(w));
  m.diagram.components = m.diagram.components.filter((c) => c.id !== 'R1');
  applyDiagram(doc, m, doc.viewRevision);
  assert.ok(!/R1 = resistor/.test(doc.text));
  assert.equal(doc.text.split('\n').length, text.split('\n').length + doc.text.split('\n').filter((l) => /= place\(|^\s*(layout|end)$/.test(l)).length - text.split('\n').filter((l) => /^\s*(layout|end)$/.test(l)).length - 1);
  doc.undo();
  // a text net split in two (a stored wire taken out): one side keeps the name, the other gets a new net
  const rl = readFileSync(new URL('../experiments/fast-sim/examples/rl-pi.evlm', import.meta.url), 'utf8'), d2 = createEvlmDocument(rl);
  m = editorCopy(d2);
  m.diagram.wires = m.diagram.wires.filter((w) => w.id !== 'W3');   // R1.n to AM1.p
  const r = applyDiagram(d2, m, d2.viewRevision);
  assert.deepEqual(r.steps.map(([op, a]) => [op, a.id ?? a.name, a.pin]).sort(), [['removeWire', 'W3', undefined], ['setPin', 'AM1', 'p']]);
  assert.match(d2.text, /\n {4}R1 = resistor\(p=n1, n=n2, R=R\)\n {4}AM1 = ammeter\(p=n6, n=n3, i=n4\)/);
  assert.ok(!/W3 = wire/.test(d2.text));
});

test('what the text cannot hold is refused with the reason and writes nothing', () => {
  const text = read('buck_interleaved.evlm'), doc = createEvlmDocument(text), v = doc.viewRevision;
  const refuse = (change, re) => {
    const m = editorCopy(doc); change(m);
    assert.throws(() => applyDiagram(doc, m, v), (e) => e instanceof EvlmEditError && re.test(e.message));
    assert.equal(doc.text, text);
  };
  // joining vin and vo moves the pins of an array's instances off their net, and those come from the line of the for
  refuse((m) => { m.diagram.wires.push(pinWire(m, ['V1', 'p'], ['C1', 'p'])); }, /S_\d: as ligações de uma instância de array/);
  refuse((m) => { comp(m, 'IND_2').type = 'resistor'; }, /IND_2: o tipo de uma instância de array/);
  // an instance of an array taken off its net: its connections come from the line of the for
  refuse((m) => { comp(m, 'IND_2').position.x += 4000; m.diagram.wires = m.diagram.wires.filter((w) => !wiresOf(m, 'IND_2').includes(w)); }, /IND_2: as ligações de uma instância de array/);
  refuse((m) => { comp(m, 'PWM_1').params.nin = 3; }, /PWM_1: nin|nin vem/);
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
        const r = diagramSteps(doc.view, m);
        if (!r.refused.length && r.steps.every(([op]) => op === 'move')) { moved.push(`${key}/${c.id}`); break; }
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
      const r = diagramSteps(doc.view, m);
      if (!r.refused.length && r.steps.every(([op]) => op === 'setWire')) { w = x; break; }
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

test('a component dropped in the diagram with no wire yet gets a net of its own on each pin', () => {
  const doc = createEvlmDocument(read('buck_interleaved.evlm')), m = editorCopy(doc);
  m.diagram.components.push({ ...structuredClone(comp(m, 'R1')), id: 'R7', position: { x: 3000, y: 900 } });
  applyDiagram(doc, m, doc.viewRevision);
  assert.match(doc.text, /\n {4}R7 = resistor\(p=n\d+, n=n\d+, R=R\)\n/);
  // a meaning problem, not a syntax one: the text still opens and draws, and the validator says why (E110, no reference)
  const v = createEvlmDocument(doc.text).view;
  assert.ok(v.model && !v.stale);
  assert.ok(v.problems.validation.some((e) => e.code === 'E110'));
});

test('saving: the unapplied text of the Text tab is what is saved, even with a syntax error; a generated document is printed again', () => {
  const create = (t) => createEvlmDocument(t), print = (m) => printEvlmModel(m).text;
  const text = read('buck_interleaved.evlm'), doc = createEvlmDocument(text);
  // a draft with a syntax error is saved as typed, and the diagram of before does not overwrite it
  const draft = text.replace('C1 = capacitor(p=vo, n=gnd, C=C)', 'C1 = capacitor(p=vo, n=gnd, C=');
  let r = evlmSaveText({ doc, dirtyText: draft, model: editorCopy(doc), create, print });
  assert.equal(r.text, draft);
  assert.equal(r.doc.text, draft);
  assert.equal(r.generated, false);
  // without the draft, a document with a syntax error is not rebuilt from the diagram: the save is refused with the reason
  assert.throws(() => evlmSaveText({ doc: r.doc, model: editorCopy(createEvlmDocument(text)), create, print }), (e) => e instanceof EvlmEditError && /sintaxe/.test(e.message));
  // a model with no text yet (a .json, a new model) becomes a generated document, printed again on every save while nobody writes in it,
  // so components can still be added, removed and reconnected
  const json = JSON.parse(readFileSync(new URL('../experiments/fast-sim/examples/buck-submodel.json', import.meta.url), 'utf8'));
  const model = json.model ?? json;
  r = evlmSaveText({ model, create, print });
  assert.equal(r.generated, true);
  assert.equal(r.text, print(model));
  const edited = structuredClone(model);
  const d = edited.diagram;
  d.components = d.components.filter((c) => c.id !== d.components.find((x) => x.type === 'resistor' || x.type === 'capacitor')?.id);
  d.wires = d.wires.filter((w) => [w.from, w.to].every((e) => !e?.componentId || d.components.some((c) => c.id === e.componentId)));
  const r2 = evlmSaveText({ doc: r.doc, generated: true, model: edited, create, print });
  assert.equal(r2.text, print(edited));
  assert.equal(r2.doc, r.doc, 'the same document, one more revision');
  r2.doc.undo();
  assert.equal(r2.doc.text, r.text);
  // once someone writes in it (the Text tab applied), its changes go into their own lines
  const r3 = evlmSaveText({ doc: r.doc, generated: false, dirtyText: `% notas\n${r.text}`, model, create, print });
  assert.equal(r3.generated, false);
  assert.ok(r3.text.startsWith('% notas\n'));
});

test('Simulate follows the current view: a meaning error, a line the Fast Sim does not run yet, a reserved section', () => {
  assert.equal(simulateBlock(createEvlmDocument(read('buck_interleaved.evlm')).view), null);
  assert.equal(simulateBlock(createEvlmDocument(read('buck_isr.evlm')).view).code, 'E116');
  const bad = createEvlmDocument(read('buck_interleaved.evlm').replace('C1 = capacitor(p=vo, n=gnd, C=C)', 'C1 = capacitor(p=vo, n=gnd, C=C, Q=1)'));
  assert.match(simulateBlock(bad.view).code, /^E1/);
  assert.equal(simulateBlock(undefined), null, 'a .json model with no text yet');
});
