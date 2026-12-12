import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument, displayOf, fromJSON, FORMAT} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';

const setup = () => { const registry = createRegistry([analogDomain]), doc = createDocument({domain: 'analog', registry}); return {registry, doc, stack: createCommandStack(doc)}; };

test('display.text: set, clear, undo; default is empty', () => {
  const {doc, stack} = setup();
  const id = stack.addComponent({type: 'resistor', position: {x: 0, y: 0}});
  assert.equal(displayOf(doc.getComponent(id)).text, '');
  assert.equal(stack.setDisplay(id, {text: '$R_{load}$'}), true);
  assert.equal(doc.getComponent(id).display.text, '$R_{load}$');
  assert.equal(stack.setDisplay(id, {text: '$R_{load}$'}), false, 'same text: nothing changes');
  assert.equal(stack.setDisplay(id, {text: ''}), true);
  assert.equal(doc.getComponent(id).display, undefined, 'cleared: default JSON shape');
  stack.undo();
  assert.equal(doc.getComponent(id).display.text, '$R_{load}$');
  assert.throws(() => stack.setDisplay(id, {text: 'x'.repeat(201)}), {code: 'invalid-display'});
});

test('display.text: round trip in JSON and in the Spice layout comment', () => {
  const {registry, doc, stack} = setup();
  const id = stack.addComponent({type: 'resistor', position: {x: 0, y: 0}});
  stack.setDisplay(id, {text: 'carga $\\frac{V}{I}$', name: false});
  assert.equal(fromJSON({format: FORMAT, ...doc.toJSON()}, registry).state.components[0].display.text, 'carga $\\frac{V}{I}$');
  const text = buildNetlist(doc, {layout: true}).text;
  assert.match(text, /^\* @display R1 name=0 value=1 text=\S+$/m);
  const r = parseNetlistText(text);
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  assert.equal(r.state.components.find((c) => c.id === 'R1').display.text, 'carga $\\frac{V}{I}$');
});
