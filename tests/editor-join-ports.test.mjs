import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain} from '../assets/js/editor/domains/analog.js';

const registry = createRegistry([analogDomain]);
const setup = () => { const doc = createDocument({domain: 'analog', registry}); return {doc, cs: createCommandStack(doc)}; };
const P = (componentId, portId) => ({componentId, portId});
/** Two resistors joined by a horizontal wire R1.b -> R2.a at y = 110 (R1 at (100,100), R2 at (300,100)). */
function wired() {
  const {doc, cs} = setup();
  const r1 = cs.addComponent({type: 'resistor', position: {x: 100, y: 100}}), r2 = cs.addComponent({type: 'resistor', position: {x: 300, y: 100}});
  const pb = doc.ports(r1).find((p) => p.id === 'b').position, pa = doc.ports(r2).find((p) => p.id === 'a').position;
  const w = cs.addWire({from: P(r1, 'b'), to: P(r2, 'a')});
  return {doc, cs, r1, r2, w, pb, pa};
}
const sameNet = (doc, a, b) => doc.nets().some((n) => n.ports.some((p) => p.componentId === a[0] && p.portId === a[1]) && n.ports.some((p) => p.componentId === b[0] && p.portId === b[1]));

test('a pin dropped on the interior of a wire joins it: the wire is split at the pin, no extra wire', () => {
  const {doc, cs, r1, r2, pb, pa} = wired();
  const mid = {x: Math.round((pb.x + pa.x) / 2 / 10) * 10, y: pb.y};
  // a resistor whose pin "a" is at the middle of the wire: position = mid minus the pin offset
  const probe = cs.addComponent({type: 'resistor', position: {x: 0, y: 0}, rotation: 90});
  const off = doc.ports(probe).find((p) => p.id === 'a').position; cs.undo();
  const depth = cs.undoDepth;
  const id = cs.transaction('inserir', (s) => { const c = s.addComponent({type: 'resistor', position: {x: mid.x - off.x, y: mid.y - off.y}, rotation: 90}); const n = s.joinPortsToWires([c]); assert.equal(n, 1); return c; });
  assert.equal(cs.undoDepth, depth + 1, 'one history entry');
  assert.equal(doc.state.junctions.length, 1);
  assert.equal(doc.state.wires.length, 2, 'the wire was cut in two; no wire was added for the new component');
  assert.ok(sameNet(doc, [r1, 'b'], [id, 'a']) && sameNet(doc, [id, 'a'], [r2, 'a']), 'pin, R1.b and R2.a are one net');
  cs.undo();
  assert.equal(doc.state.junctions.length, 0); assert.equal(doc.state.wires.length, 1); assert.equal(doc.state.components.length, 2);
});

test('a component dragged so that a pin ends on a wire joins it (merged into the move entry); pins on the wire ends or elsewhere do not', () => {
  const {doc, cs, w} = wired();
  const id = cs.addComponent({type: 'resistor', position: {x: 200, y: 300}, rotation: 90});
  const off = doc.ports(id).find((p) => p.id === 'a').position, target = {x: 200, y: 110};
  const depth = cs.undoDepth;
  cs.moveComponents([id], target.x - off.x - 0, target.y - off.y - 0 + 0);
  assert.equal(cs.joinPortsToWires([id]), 1);
  assert.equal(cs.undoDepth, depth + 1, 'move + join are one undo entry');
  assert.equal(doc.state.wires.length, 2);
  assert.equal(cs.joinPortsToWires([id]), 0, 'idempotent: the pin is already attached to the junction');
  // a pin that merely touches the END of a wire is handled by coincidence, not split
  const {doc: d2, cs: c2, pb} = wired();
  const o = c2.addComponent({type: 'resistor', position: {x: 0, y: 400}, rotation: 90}), oa = d2.ports(o).find((p) => p.id === 'a').position;
  c2.moveComponents([o], pb.x - oa.x, pb.y - oa.y);
  assert.equal(c2.joinPortsToWires([o]), 0); assert.equal(d2.state.wires.length, 1); void w;
});

test('a wire attached to the same component is never split by its own pin (no short circuit)', () => {
  const {doc, cs, r1, pb} = wired();
  const before = doc.state.wires.length;
  assert.equal(cs.joinPortsToWires([r1]), 0); assert.equal(doc.state.wires.length, before); void pb;
});
