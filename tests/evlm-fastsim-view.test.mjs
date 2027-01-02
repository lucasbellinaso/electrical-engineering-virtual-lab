// The FastSim editor's view of an .evlm text (assets/js/evlm/fastsim-view.js, docs/evlm/PLANO.md PR 6b.2): every example is drawn, the
// stored drawing (layout and wires, also of array instances) comes back exactly, a syntax error keeps the last valid diagram, a model with
// errors of meaning is still drawn and edited, and what the FastSim does not run only blocks Simulate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { evlmView, checkRevision } from '../assets/js/evlm/fastsim-view.js';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { sourceText } from '../assets/js/evlm/source.js';

const EX = new URL('../docs/evlm/examples/', import.meta.url);
const examples = readdirSync(EX).filter((n) => n.endsWith('.evlm')).map((n) => [n, readFileSync(new URL(n, EX), 'utf8')]);
const read = (n) => examples.find(([f]) => f === n)[1];
const port = (c) => c.type === 'port';

/** Writes the drawing of a view back as layout and wires lines (the editor does this in PR 6b.3): names as in the text, S_2 -> S(2). */
function drawingText(view) {
  const d = view.model.diagram, names = view.ids[view.root] ?? {};
  const byId = new Map(d.components.map((c) => [c.id, c]));
  const nameOf = (id) => { const c = byId.get(id); return port(c) ? c.params.name : names[id] ?? id; };
  const end = (e) => {
    if (e.junctionId !== undefined) return e.junctionId;
    if (e.point) return `[${e.point.x} ${e.point.y}]`;
    const c = byId.get(e.componentId);
    if (port(c)) return c.params.name;
    if (c.type === 'label') return `${c.id}.${e.portId}`;
    return `${nameOf(e.componentId)}.${e.portId}`;
  };
  const place = (c) => `x=${c.position.x}, y=${c.position.y}${c.rotation ? `, rot=${c.rotation}` : ''}${c.mirror ? ', mirror=true' : ''}`;
  // ground symbols the auto-layout drew become netlist lines, as the editor writes them
  const grounds = d.components.filter((c) => c.type === 'ground');
  const L = grounds.length ? ['  netlist', ...grounds.map((c) => `    ${c.id} = ground(p=gnd)`), '  end', '  layout'] : ['  layout'];
  for (const c of d.components) if (c.type !== 'label') L.push(`    ${nameOf(c.id)} = place(${place(c)})`);
  L.push('  end', '  wires');
  for (const c of d.components) if (c.type === 'label') L.push(`    ${c.id} = net_label('${c.params.name}', ${place(c)})`);
  for (const j of d.junctions ?? []) L.push(`    ${j.id} = junction(x=${j.position.x}, y=${j.position.y})`);
  for (const w of d.wires) L.push(`    ${w.id} = wire(${end(w.from)}, ${end(w.to)}${w.vertices?.length ? `, via=[${w.vertices.map((v) => `${v.x} ${v.y}`).join('; ')}]` : ''})`);
  L.push('  end');
  return L.join('\n') + '\n';
}
const geometry = (d) => ({
  components: d.components.map((c) => `${c.id}:${c.type}@${c.position.x},${c.position.y},${c.rotation ?? 0},${!!c.mirror}`).sort(),
  wires: d.wires.map((w) => JSON.stringify([w.from, w.to, w.vertices ?? []])).sort(),
});

test('every example is drawn, even when the FastSim cannot run it; what it cannot run only blocks Simulate', () => {
  for (const [name, text] of examples) {
    const v = evlmView(text);
    assert.equal(v.stale, false, name);
    assert.ok(v.model?.diagram?.components?.length > 0, `${name}: drawn`);
    assert.equal(v.mode, 'generated', name);
    for (const e of v.problems.engine) assert.ok(e.code === 'E116' && e.line >= 1 && e.message, `${name}: ${JSON.stringify(e)}`);
  }
  const isr = evlmView(read('buck_isr.evlm'));
  assert.equal(isr.ok, true);
  assert.equal(isr.canSimulate, false);
  assert.deepEqual(isr.problems.engine.map((e) => e.kind).sort(), ['analysis', 'library']);   // the trigger pin of the ISR runs now (C8b): what is left is the library and the analysis
  // the library instance is a box with its pins, drawn in the domain of its nets
  const X1 = isr.model.diagram.components.find((c) => c.id === 'X1');
  assert.match(X1.type, /^sub\.evlm_X1/);
  assert.equal(isr.placeholders[X1.type.slice(4)].type, 'conv.buck_stage');
  const gd = evlmView(read('geracao_distribuida.evlm'));
  assert.ok(gd.problems.engine.some((e) => e.kind === 'phasor') && gd.problems.engine.some((e) => e.kind === 'system'));
  assert.equal(gd.canSimulate, false);
  assert.equal(evlmView(read('buck_interleaved.evlm')).canSimulate, true);
});

test('array instances are drawn one by one and point back to the line of the for', () => {
  const text = read('buck_interleaved.evlm'), v = evlmView(text);
  const ids = v.ids[v.root];
  assert.equal(ids.S_2, 'S(2)');
  assert.ok(v.model.diagram.components.some((c) => c.id === 'S_2' && c.type === 'switch'));
  assert.equal(sourceText(text, { span: v.sources[v.root].S_2.span }), 'S(k) = switch(p=vin, n=sw(k), g=g(k))');
  assert.deepEqual(v.sources[v.root].S_2.index, { k: 2 });
  assert.equal(v.model.diagram.components.find((c) => c.id === 'IND_3').params.L, 'L', 'the expression, not its value');
});

test('the stored drawing comes back exactly, without re-routing, array instances included', () => {
  for (const name of ['buck_interleaved.evlm', 'inverter_bus.evlm', 'pll_lab.evlm']) {
    const text = read(name), first = evlmView(text);
    const withDrawing = text.replace(/\nend\n$/, `\n${drawingText(first)}end\n`);
    const again = evlmView(withDrawing);
    assert.equal(again.ok, true, `${name}: ${JSON.stringify(again.problems.validation.slice(0, 3).map((i) => i.message))}`);
    assert.equal(again.mode, 'generated');
    // the main level is restored from its layout and wires (submodels without a stored drawing are laid out on their own)
    if (!Object.keys(again.model.submodels ?? {}).length) assert.equal(again.layout.netsRouted, 0, `${name}: nothing re-routed`);
    assert.deepEqual(geometry(again.model.diagram), geometry(first.model.diagram), name);
    if (name === 'buck_interleaved.evlm') {
      assert.match(withDrawing, /^ {4}S\(2\) = place\(/m);
      assert.match(withDrawing, /wire\(S\(2\)\.\w+, /);
      assert.ok(sourceText(withDrawing, { span: again.sources[again.root]['layout:S_2'].span }).startsWith('S(2) = place('));
    }
  }
});

test('a syntax error keeps the last valid diagram; errors of meaning are drawn and listed', () => {
  const text = read('buck_interleaved.evlm'), v1 = evlmView(text);
  const broken = text.replace('C1 = capacitor(p=vo, n=gnd, C=C)', 'C1 = capacitor(p=vo, n=gnd, C=');
  const v2 = evlmView(broken, { previous: v1 });
  assert.equal(v2.stale, true);
  assert.equal(v2.text, broken);
  assert.equal(v2.model, v1.model, 'the diagram is the last valid one');
  assert.equal(v2.problems.syntax[0].code, 'E113');
  // revisions: the text moved on, the drawing (and its spans) is still the one of the last text that could be read; no graphical edit
  assert.deepEqual([v1.revision, v1.drawnRevision, v1.editable], [1, 1, true]);
  assert.deepEqual([v2.revision, v2.drawnRevision, v2.editable], [2, 1, false]);
  assert.throws(() => checkRevision(v2, 2), /syntax error/);
  assert.throws(() => checkRevision(v1, 0), /revision 0/);
  assert.doesNotThrow(() => checkRevision(v1, 1));
  assert.equal(v2.canSimulate, false);
  assert.equal(evlmView(broken).model, null, 'no previous view: nothing to draw yet');
  // fixed again: drawn from the text, on top of the last diagram
  const v3 = evlmView(text.replace('R = param(1,', 'R = param(2,'), { previous: v2 });
  assert.equal(v3.stale, false);
  assert.deepEqual([v3.revision, v3.drawnRevision, v3.editable], [3, 3, true]);
  assert.deepEqual([v3.layout.placed, v3.layout.netsRouted], [0, 0], 'same topology: nothing placed or re-routed');
  assert.deepEqual(geometry(v3.model.diagram), geometry(v1.model.diagram));
  // an unknown component and a missing pin: still drawn, listed, and Simulate is blocked
  const wrong = text.replace('R1 = resistor(p=vo, n=gnd, R=R)', 'R1 = resistr(p=vo, n=gnd, R=R)').replace('VM = voltmeter(p=vo, n=gnd, v=vout)', 'VM = voltmeter(p=vo, v=vout)');
  const v4 = evlmView(wrong);
  assert.equal(v4.stale, false);
  assert.equal(v4.ok, false);
  assert.deepEqual(v4.problems.validation.filter((i) => i.severity === 'error').map((i) => i.code).sort(), ['E101', 'E103']);
  assert.ok(v4.model.diagram.components.some((c) => c.id === 'R1'), 'the unknown component is a placeholder box');
  assert.equal(v4.canSimulate, false);
});

test('messages of what the FastSim does not run come in the page language', () => {
  const en = evlmView(read('pll_lab.evlm').replace('en = enable(outputs=hold, states=hold)', 'en = enable(outputs=hold, states=hold)\n    en2 = enable()'), { lang: 'en' });   // the enable and trigger pins run (C8); a second one of the same kind does not
  assert.match(en.problems.engine[0].message, /^port en2: enable is not simulated by the FastSim yet\.$/);
  assert.equal(en.problems.engine[0].line, 14);
});

const devExample = (name) => readFileSync(new URL('../experiments/fast-sim/examples/' + name + '.evlm', import.meta.url), 'utf8');
const withoutGeometry = (text) => text.replace(/^  (?:layout|wires)\n[\s\S]*?^  end\n/gm, '');

test('development hierarchy is opt-in per document and leaves stored geometry alone', () => {
  const stored = devExample('buck-live'), bare = withoutGeometry(stored);
  assert.notEqual(bare, stored);
  const baseline = createEvlmDocument(bare), chosen = createEvlmDocument(bare, {hierarchy: true});
  assert.equal(baseline.view.layout.hierarchyTrials, undefined);
  assert.ok(chosen.view.layout.hierarchyTrials.some(({trial}) => trial?.selected));
  assert.notDeepEqual(geometry(chosen.view.model.diagram), geometry(baseline.view.model.diagram));
  assert.equal(chosen.text, bare);
  const before = geometry(chosen.view.model.diagram);
  chosen.setText(bare + '\n% development trial\n');
  assert.equal(chosen.hierarchy, true);
  assert.deepEqual(geometry(chosen.view.model.diagram), before);
  chosen.undo();
  assert.equal(chosen.text, bare);
  assert.deepEqual(geometry(chosen.view.model.diagram), before);
  assert.deepEqual(geometry(evlmView(stored, {hierarchy: true}).model.diagram), geometry(evlmView(stored).model.diagram));
});

test('development hierarchy keeps the conventional drawing if its candidate is rejected', () => {
  const bare = withoutGeometry(devExample('widgets-xy'));
  const baseline = evlmView(bare), trial = evlmView(bare, {hierarchy: true});
  assert.ok(trial.layout.hierarchyTrials.some(({trial}) => trial?.selected === false));
  assert.deepEqual(geometry(trial.model.diagram), geometry(baseline.model.diagram));
});
