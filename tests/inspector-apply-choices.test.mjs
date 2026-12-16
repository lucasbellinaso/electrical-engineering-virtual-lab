// The inspector applies a CHOICE (icon, list, checkbox, stepped integer) at once, as ONE undo step, through the same commands as OK / Apply
// (view/inspector.js, applyChoices). The DOM side is checked in the browser (scripts/check-circuit-editor-browser.mjs, check-canvas-parity-browser.mjs);
// here, the model contract that the inspector relies on, in both apps.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument, EditorError} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {analogDomain} from '../assets/js/editor/domains/analog.js';

const setup = (domain) => { const registry = createRegistry([domain]), doc = createDocument({domain: domain.id, registry}); return {registry, doc, stack: createCommandStack(doc)}; };
const apply = (stack, id, changes, label = 'choice') => stack.transaction(label, (s) => { for (const [n, v] of changes) s.setParam(id, n, v); });

test('Fast Sim integrator: choosing a layout applies it and what `derive` links to it in ONE undo step', () => {
  const {doc, stack} = setup(fastsimDomain);
  const id = stack.addComponent({type: 'integrator', position: {x: 100, y: 100}});
  const id1 = typeof id === 'string' ? id : doc.state.components.at(-1).id, d0 = stack.undoDepth;
  apply(stack, id1, [['layout', 'wrap-pause']]);
  assert.equal(stack.undoDepth, d0 + 1);
  assert.deepEqual([doc.getComponent(id1).params.lower, doc.getComponent(id1).params.upper], ['-pi', 'pi'], 'the turn of an angle, in the same step');
  stack.undo();
  assert.deepEqual([doc.getComponent(id1).params.layout, doc.getComponent(id1).params.lower, doc.getComponent(id1).params.upper], ['normal', '-inf', 'inf']);
});

test('Fast Sim integrator: a layout with fewer pins removes the wires of the pins that go away, and one undo brings them back', () => {
  const {doc, stack} = setup(fastsimDomain);
  stack.addComponent({type: 'integrator', position: {x: 300, y: 200}}); stack.addComponent({type: 'gain', position: {x: 200, y: 300}});
  const [iid, gid] = ['integrator', 'gain'].map((t) => doc.state.components.find((c) => c.type === t).id);
  apply(stack, iid, [['layout', 'reset']]);
  stack.addWire({from: {componentId: gid, portId: 'y'}, to: {componentId: iid, portId: 'r'}});
  assert.equal(doc.state.wires.length, 1);
  apply(stack, iid, [['layout', 'normal']]);
  assert.equal(doc.state.wires.length, 0, 'no pin r any more: its wire goes with it');
  stack.undo();
  assert.equal(doc.getComponent(iid).params.layout, 'reset'); assert.equal(doc.state.wires.length, 1);
});

test('Spice sum: a stepped number of inputs without the matching signs is refused by the type\'s check; inputs and signs together are one accepted step', () => {
  const {registry, doc, stack} = setup(analogDomain);
  stack.addComponent({type: 'math_sum', position: {x: 100, y: 100}});
  const id = doc.state.components.find((c) => c.type === 'math_sum').id, d = registry.getType('math_sum'), p = doc.getComponent(id).params, depth = stack.undoDepth;
  const refusal = d.check({...p, inputs: p.inputs + 1});
  assert.ok(refusal, 'the type refuses 3 inputs with 2 signs (the inspector shows the reason and keeps the stepped value for Apply)');
  // inputs and signs together (Apply) are accepted, in one step
  assert.equal(d.check({...p, inputs: p.inputs + 1, signs: p.signs + '+'}), null);
  apply(stack, id, [['inputs', p.inputs + 1], ['signs', p.signs + '+']]);
  assert.equal(stack.undoDepth, depth + 1);
});

test('a choice outside the schema is an EditorError and does not enter the history (the inspector then returns to the stored value)', () => {
  const {doc, stack} = setup(analogDomain);
  stack.addComponent({type: 'resistor', position: {x: 100, y: 100}});
  const id = doc.state.components[0].id, depth = stack.undoDepth;
  assert.throws(() => apply(stack, id, [['symbolStyle', 'not-a-style']]), EditorError);
  assert.equal(stack.undoDepth, depth); assert.equal(doc.getComponent(id).params.symbolStyle, 'zigzag');
  apply(stack, id, [['symbolStyle', 'rectangle']]);
  assert.equal(stack.undoDepth, depth + 1);
});

test('inspector source: choices (and only choices) are wired to apply at once', async () => {
  const {readFile} = await import('node:fs/promises');
  const src = await readFile(new URL('../assets/js/editor/view/inspector.js', import.meta.url), 'utf8');
  assert.match(src, /input\.addEventListener\('change', \(\) => \{ updateVisibility\(\); const linked = linkFields\(name\); if \(!isGroup\) applyChoices\(linked\); \}\)/, 'enum and boolean fields');
  assert.match(src, /applyChoices\(\[name\], true\)/, 'the − / + of an integer (soft refusal)');
  assert.doesNotMatch(src, /input\.addEventListener\('input', \(\) => \{[^}]*applyChoices/, 'typing never applies');
});

test('a required signal name that is still empty is `pending`: a style choice is stored with it empty, only OK refuses (voltmeter, ammeter, controlled sources, switch)', async () => {
  for (const domain of [fastsimDomain, analogDomain]) {
    const {registry, doc, stack} = setup(domain);
    for (const [type, style] of [['voltmeter', 'name'], ['voltmeter', 'signs'], ['ammeter', 'arrow']]) {
      stack.addComponent({type, position: {x: 100, y: 100}});
      const c = doc.state.components.at(-1), d = registry.getType(type);
      apply(stack, c.id, [['symbolStyle', style]]);   // the choice itself is never refused by the model
      assert.equal(doc.getComponent(c.id).params.symbolStyle, style);
      const e = d.check(doc.getComponent(c.id).params);
      assert.equal(e?.pending, true, `${domain.id} ${type} ${style}: empty name is pending`);
      assert.equal(e.param, 'name');
      apply(stack, c.id, [['name', 'sig1']]);
      assert.equal(d.check(doc.getComponent(c.id).params), null);
    }
    // an invalid (not empty) name is a real error, not pending
    const d = registry.getType('voltmeter');
    assert.equal(d.check({symbolStyle: 'name', name: 'N001'}).pending, undefined);
  }
  const {registry} = setup(analogDomain);
  const sw = registry.getType('switch').check({control: 'name', signal: ''});
  assert.equal(sw.pending, true); assert.equal(sw.param, 'signal');
  assert.equal(registry.getType('switch').check({control: 'name', signal: '1x'}).pending, undefined);
});

test('inspector source: pending results block only OK (closing), never a choice or Apply', async () => {
  const {readFile} = await import('node:fs/promises');
  const src = await readFile(new URL('../assets/js/editor/view/inspector.js', import.meta.url), 'utf8');
  assert.match(src, /e\.pending && !\(closing && !now\)/);
  assert.match(src, /const closing = e\.submitter !== apply; if \(await applyMeasured\(closing\) && closing\) closeInspector\(\)/);
  assert.match(src, /return applyAll\(null, false, closing, metrics\)/);
  assert.match(src, /return applyAll\(only, soft\)/);
});

test('Fast Sim identifies whether a component actually supplies an automatic value', () => {
  const {registry} = setup(fastsimDomain);
  assert.equal(registry.getType('ss').primaryValueParam, null);
  assert.equal(registry.getType('tf').primaryValueParam, null);
  assert.equal(registry.getType('resistor').primaryValueParam, 'R');
  assert.equal(registry.getType('sampler').primaryValueParam, 'Ts');
});

test('inspector preserves unapplied display text when a choice rebuilds the form', async () => {
  const {readFile} = await import('node:fs/promises');
  const src = await readFile(new URL('../assets/js/editor/view/inspector.js', import.meta.url), 'utf8');
  assert.match(src, /kept\.push\(\['field:display-text', textField\.value\]\)/);
  assert.match(src, /tin\.dataset\.field = 'display-text'/);
});
test('Fast Sim matrices have no automatic value and retain individual parameter display flags', () => {
  const {registry, doc, stack} = setup(fastsimDomain);
  for (const type of ['tf', 'ss', 'nlss']) {
    const d = registry.getType(type);
    assert.equal(d.primaryValueParam, null, type);
    const id = stack.addComponent({type, position: {x: 0, y: 0}});
    const param = Object.keys(d.params).find((n) => !d.params[n].hidden && !['enum', 'boolean'].includes(d.params[n].type));
    assert.ok(param, type);
    stack.setDisplay(id, {params: {[param]: true}});
    assert.equal(doc.getComponent(id).display.params[param], true);
    assert.notEqual(doc.getComponent(id).display.value, true);
    stack.undo();
    assert.equal(doc.getComponent(id).display?.params?.[param], undefined);
  }
});
