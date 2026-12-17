import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain} from '../assets/js/editor/domains/analog.js';

const registry = createRegistry([analogDomain]);
const setup = () => { const doc = createDocument({domain: 'analog', registry}); return {doc, cs: createCommandStack(doc)}; };
const P = (componentId, portId) => ({componentId, portId});
const portPos = (doc, id, p) => doc.ports(id).find((q) => q.id === p).position;
const sameNet = (doc, a, b) => doc.nets().some((n) => n.ports.some((p) => p.componentId === a[0] && p.portId === a[1]) && n.ports.some((p) => p.componentId === b[0] && p.portId === b[1]));

test('two components joined by a wire and then brought together show no junction dot (only 2 connections)', () => {
  const {doc, cs} = setup();
  const r1 = cs.addComponent({type: 'resistor', position: {x: 100, y: 100}}), r2 = cs.addComponent({type: 'resistor', position: {x: 300, y: 100}});
  cs.addWire({from: P(r1, 'b'), to: P(r2, 'a')});
  const pb = portPos(doc, r1, 'b'), pa = portPos(doc, r2, 'a');
  cs.moveComponents([r2], pb.x - pa.x, pb.y - pa.y);
  assert.deepEqual(portPos(doc, r2, 'a'), pb, 'pins coincide');
  assert.equal(doc.connectionDots().length, 0, 'no dot for two touching pins');
  assert.ok(sameNet(doc, [r1, 'b'], [r2, 'a']));
});

test('three connections at one point still show the dot', () => {
  const {doc, cs} = setup();
  const r1 = cs.addComponent({type: 'resistor', position: {x: 100, y: 100}}), r2 = cs.addComponent({type: 'resistor', position: {x: 300, y: 100}}), r3 = cs.addComponent({type: 'resistor', position: {x: 100, y: 300}});
  cs.addWire({from: P(r1, 'b'), to: P(r3, 'a')});
  const pb = portPos(doc, r1, 'b'), pa = portPos(doc, r2, 'a');
  cs.moveComponents([r2], pb.x - pa.x, pb.y - pa.y);
  assert.equal(doc.connectionDots().length, 1, 'wire + two touching pins = 3 connections');
});

test('pins connected by touching keep the connection with a wire when moved apart', () => {
  const {doc, cs} = setup();
  const r1 = cs.addComponent({type: 'resistor', position: {x: 100, y: 100}}), r2 = cs.addComponent({type: 'resistor', position: {x: 300, y: 300}});
  const pb = portPos(doc, r1, 'b'), pa = portPos(doc, r2, 'a');
  cs.moveComponents([r2], pb.x - pa.x, pb.y - pa.y);
  assert.equal(doc.state.wires.length, 0);
  assert.ok(sameNet(doc, [r1, 'b'], [r2, 'a']), 'connected by touching');
  cs.breakCoalescing();
  const depth = cs.undoDepth;
  cs.moveComponents([r2], 100, 50);
  assert.equal(doc.state.wires.length, 1, 'a wire appeared');
  assert.ok(sameNet(doc, [r1, 'b'], [r2, 'a']), 'still connected');
  const w = doc.state.wires[0];
  assert.deepEqual([w.from, w.to].map((e) => e.componentId + '.' + e.portId).sort(), [`${r1}.b`, `${r2}.a`].sort());
  assert.equal(cs.undoDepth, depth + 1);
  cs.undo(); assert.equal(doc.state.wires.length, 0);
});

test('moving both components together creates no wire; a pair already wired gets no second wire', () => {
  const {doc, cs} = setup();
  const r1 = cs.addComponent({type: 'resistor', position: {x: 100, y: 100}}), r2 = cs.addComponent({type: 'resistor', position: {x: 300, y: 300}});
  const pb = portPos(doc, r1, 'b'), pa = portPos(doc, r2, 'a');
  cs.moveComponents([r2], pb.x - pa.x, pb.y - pa.y);
  cs.moveComponents([r1, r2], 50, 50);
  assert.equal(doc.state.wires.length, 0);
  cs.moveComponents([r2], 100, 0);
  cs.moveComponents([r2], -100, 0);
  cs.moveComponents([r2], 100, 0);
  assert.equal(doc.state.wires.length, 1);
});

// A pin touching another pin that also has a wire is dragged away ALONG that wire, to its corner and past it (joinPortsToWires on release).
function dragAlongWire(dx) {
  const {doc, cs} = setup();
  const v = cs.addComponent({type: 'vsource', position: {x: 300, y: 400}, rotation: 90});
  cs.addWire({from: P(v, 'plus'), to: {point: {x: 500, y: 300}}, vertices: [{x: 500, y: 420}]});
  const r = cs.addComponent({type: 'resistor', position: {x: 310, y: 420}, rotation: 90});
  cs.joinPortsToWires([r]); cs.breakCoalescing();
  for (let i = 0; i < dx / 20; i++) cs.moveComponents([r], 20, 0);
  cs.joinPortsToWires([r]);
  return {doc, v, r, a: doc.ports(r)[0].position};
}
const dotAt = (doc, x, y) => doc.connectionDots().some((d) => d.x === x && d.y === y);
for (const dx of [60, 100, 200, 260, 300]) {
  test(`pin dragged away along the wire by ${dx}: still connected to the source and the dot goes with the pin or the corner`, () => {
    const {doc, v, r, a} = dragAlongWire(dx);
    assert.ok(sameNet(doc, [v, 'plus'], [r, 'a']), 'connected');
    const dot = dx <= 200 ? a : {x: 500, y: 420};   // on the pin while it is on the wire; at the corner after it leaves the wire
    assert.ok(dotAt(doc, dot.x, dot.y), 'dot at ' + JSON.stringify(dot));
    assert.ok(!dotAt(doc, 300, 420), 'no dot left behind at the source');
    const overlapping = doc.state.wires.filter((w) => w.from.componentId === v && w.to.componentId === r);
    assert.equal(overlapping.length, 0, 'no second wire laid over the existing one');
  });
}
