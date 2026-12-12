import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument, TILTABLE, fromJSON, FORMAT} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';

const setup = () => {
  const registry = createRegistry([analogDomain]), doc = createDocument({domain: 'analog', registry}), stack = createCommandStack(doc);
  return {registry, doc, stack};
};
const ports = (doc, id) => doc.ports(id).map((p) => [p.position.x, p.position.y]);

test('45°: only R, L, C and diode are tiltable', () => {
  assert.deepEqual([...TILTABLE].sort(), ['capacitor', 'diode', 'inductor', 'resistor']);
  const {stack} = setup();
  const v = stack.addComponent({type: 'vsource', position: {x: 0, y: 0}});
  assert.equal(stack.rotate45([v]), false);
});

test('45°: pins stay on the 10 px grid, symmetric about the pivot; eight steps return to the start', () => {
  const {doc, stack} = setup();
  const id = stack.addComponent({type: 'resistor', position: {x: 100, y: 100}});
  const start = ports(doc, id);
  for (let i = 0; i < 8; i++) {
    stack.rotate45([id]);
    for (const [x, y] of ports(doc, id)) { assert.equal(x % 10, 0); assert.equal(y % 10, 0); }
  }
  assert.deepEqual(ports(doc, id), start);
  assert.equal(doc.getComponent(id).tilt ?? false, false);
});

test('45°: mirror and flip keep a tilted component tilted; undo restores', () => {
  const {doc, stack} = setup();
  const id = stack.addComponent({type: 'inductor', position: {x: 100, y: 100}});
  stack.rotate45([id]);
  const tilted = ports(doc, id);
  stack.mirror([id]);
  assert.equal(doc.getComponent(id).tilt, true);
  stack.mirror([id]);
  assert.deepEqual(ports(doc, id), tilted);
  stack.flipVertical([id]); stack.flipVertical([id]);
  assert.deepEqual(ports(doc, id), tilted);
  for (let i = 0; i < 5; i++) stack.undo();
  assert.equal(doc.getComponent(id).tilt, undefined);
});

test('45°: JSON and Spice layout comment round trip (R, L, C and diode)', () => {
  const {registry, doc, stack} = setup();
  for (const type of ['resistor', 'capacitor', 'inductor', 'diode']) {
    const id = stack.addComponent({type, position: {x: 100, y: 100}});
    stack.rotate45([id]);
  }
  const back = fromJSON({format: FORMAT, ...doc.toJSON()}, registry);
  assert.ok(back.state.components.every((c) => c.tilt === true));
  const text = buildNetlist(doc, {layout: true}).text;
  assert.equal([...text.matchAll(/^\* @pos \S+ -?\d+ -?\d+ r\d+( m)? t$/gm)].length, 4, text);
  const parsed = parseNetlistText(text);
  assert.ok(parsed.ok, JSON.stringify(parsed.diagnostics));
  assert.equal(parsed.state.components.filter((c) => c.tilt === true).length, 4);
  assert.equal(buildNetlist(fromJSON({format: FORMAT, ...parsed.state}, registry), {layout: true}).text.match(/ t$/gm)?.length, 4);
});
