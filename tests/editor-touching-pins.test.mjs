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
