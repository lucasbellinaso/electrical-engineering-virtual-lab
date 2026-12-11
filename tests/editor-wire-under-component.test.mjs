// Regression: a component dropped (or dragged) on a wire takes the place of the piece of wire between its pins, instead of being
// short-circuited by it. commands.js joinPortsToWires / removeWiresUnder; descriptor `across` (voltmeter keeps the wire).
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain} from '../assets/js/editor/domains/analog.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';

const P = (componentId, portId) => ({componentId, portId});
function setup(pkg = analogDomain, domain = 'analog', type = 'resistor', [pa, pb] = ['a', 'b']) {
  const registry = createRegistry([pkg]);
  const doc = createDocument({domain, registry}), cs = createCommandStack(doc);
  // R1 ... long horizontal wire ... R2 (R1.b at x = 60, R2.a at x = 400, both at y = 110 for the analog resistor)
  const r1 = cs.addComponent({type, position: {x: 0, y: 100}}), r2 = cs.addComponent({type, position: {x: 400, y: 100}});
  const w = cs.addWire({from: P(r1, pb), to: P(r2, pa)});
  const y = doc.ports(r1).find((p) => p.id === pb).position.y;
  return {registry, doc, cs, r1, r2, w, y, pa, pb};
}
const netOf = (doc, cid, pid) => doc.nets().find((n) => n.ports.some((p) => p.componentId === cid && p.portId === pid));
const sameNet = (doc, a, b) => { const n = netOf(doc, ...a); return !!n && n.ports.some((p) => p.componentId === b[0] && p.portId === b[1]); };
/** Rotation and position that put the two pins `ids` of a new `type` horizontally on the line y, the first pin at x. */
function placementOnLine(doc, cs, type, ids, x, y, params) {
  for (const rotation of [0, 90]) {
    const probe = cs.addComponent({type, position: {x: 0, y: 0}, rotation, ...(params ? {params} : {})});
    const ports = doc.ports(probe); cs.undo();
    const a = ports.find((p) => p.id === ids[0]).position, b = ports.find((p) => p.id === ids[1]).position;
    if (a.y === b.y) return a.x < b.x ? {rotation, position: {x: x - a.x, y: y - a.y}} : {rotation, position: {x: x - b.x, y: y - b.y}};
  }
  throw new Error('no horizontal placement');
}
const insert = (cs, spec) => cs.transaction('inserir', (s) => { const id = s.addComponent(spec); s.joinPortsToWires([id]); return id; });

for (const [type, ids, params] of [['resistor', ['a', 'b']], ['capacitor', ['a', 'b']], ['inductor', ['a', 'b']], ['ammeter', ['p', 'n']], ['vsource', ['plus', 'minus']], ['isource', ['plus', 'minus']]]) {
  test(`${type} placed on a wire: the piece under it is removed and the wire ends on its pins (one undo entry)`, () => {
    const {doc, cs, r1, r2, y} = setup();
    const before = doc.state, depth = cs.undoDepth;
    const spec = placementOnLine(doc, cs, type, ids, 200, y, params);
    const id = insert(cs, {type, ...spec, ...(params ? {params} : {})});
    assert.equal(cs.undoDepth, depth + 1, 'one history entry');
    assert.equal(doc.state.wires.length, 2, 'two outer pieces; the piece between the pins is gone');
    assert.equal(doc.state.junctions.length, 0, 'no junction left at the pins: the wires end on them');
    assert.ok(doc.state.wires.every((w) => [w.from, w.to].some((e) => e.componentId === id)), 'each piece ends on a pin of the new component');
    assert.ok(sameNet(doc, [r1, 'b'], [id, ids[0]]) || sameNet(doc, [r1, 'b'], [id, ids[1]]), 'R1.b reaches a pin');
    assert.ok(!sameNet(doc, [id, ids[0]], [id, ids[1]]), 'the component is not short-circuited');
    assert.ok(!sameNet(doc, [r1, 'b'], [r2, 'a']), 'the current goes through the component');
    cs.undo();
    assert.equal(doc.state, before, 'undo restores the wire and removes the component in one step');
  });
}

test('a component dragged onto a wire: the piece under it is removed; move + join are one undo entry', () => {
  const {doc, cs, r1, r2, y} = setup();
  const id = cs.addComponent({type: 'resistor', position: {x: 200, y: 300}});
  const before = doc.state, depth = cs.undoDepth;
  const a = doc.ports(id).find((p) => p.id === 'a').position;
  cs.moveComponents([id], 40, 0); cs.moveComponents([id], 0, y - a.y);   // a drag: several moves of the same set coalesce
  assert.equal(cs.joinPortsToWires([id]), 2);
  assert.equal(cs.undoDepth, depth + 1, 'one history entry');
  assert.equal(doc.state.wires.length, 2); assert.equal(doc.state.junctions.length, 0);
  assert.ok(sameNet(doc, [r1, 'b'], [id, 'a']) && sameNet(doc, [id, 'b'], [r2, 'a']));
  assert.ok(!sameNet(doc, [id, 'a'], [id, 'b']));
  assert.equal(cs.joinPortsToWires([id]), 0, 'idempotent');
  cs.undo();
  assert.equal(doc.state, before);
});

test('a pin on a wire end that is free: the piece between that end and the other pin is removed too', () => {
  const registry = createRegistry([analogDomain]);
  const doc = createDocument({domain: 'analog', registry}), cs = createCommandStack(doc);
  const r1 = cs.addComponent({type: 'resistor', position: {x: 0, y: 100}});
  cs.addWire({from: P(r1, 'b'), to: {point: {x: 260, y: 110}}});
  const id = insert(cs, {type: 'resistor', position: {x: 200, y: 100}});   // pin a at x = 200 (interior), pin b at x = 260 (the free end)
  assert.equal(doc.state.wires.length, 1); assert.equal(doc.state.junctions.length, 0);
  assert.ok(sameNet(doc, [r1, 'b'], [id, 'a'])); assert.ok(!sameNet(doc, [id, 'a'], [id, 'b']));
});

test('a voltmeter (across) dropped on a wire keeps the wire between its pins', () => {
  const {doc, cs, r1, r2, y} = setup();
  const params = {symbolStyle: 'differential'};
  const spec = placementOnLine(doc, cs, 'voltmeter', ['p', 'n'], 200, y, params);
  const id = insert(cs, {type: 'voltmeter', ...spec, params});
  assert.equal(doc.state.wires.length, 3, 'split at both pins, nothing removed');
  assert.ok(sameNet(doc, [r1, 'b'], [r2, 'a']), 'the circuit is not opened by a voltmeter');
  assert.ok(sameNet(doc, [id, 'p'], [id, 'n']));
});

test('only one pin on the wire (component across it): nothing is removed', () => {
  const {doc, cs, r1, r2, y} = setup();
  const v = cs.addComponent({type: 'resistor', rotation: 90, position: {x: 0, y: 0}}), a = doc.ports(v).find((p) => p.id === 'a').position; cs.undo();
  const r3 = insert(cs, {type: 'resistor', rotation: 90, position: {x: 200 - a.x, y: y - a.y}});
  assert.equal(doc.state.wires.length, 2); assert.equal(doc.state.junctions.length, 1);
  assert.ok(sameNet(doc, [r1, 'b'], [r2, 'a']) && sameNet(doc, [r1, 'b'], [r3, 'a']));
});

test('Fast Sim: a resistor dropped on a wire takes the place of the piece under it; the voltmeter keeps it', () => {
  const {doc, cs, r1, r2, y} = setup(fastsimDomain, 'fastsim', 'resistor', ['p', 'n']);
  const spec = placementOnLine(doc, cs, 'resistor', ['p', 'n'], 200, y);
  const id = insert(cs, {type: 'resistor', ...spec});
  assert.equal(doc.state.wires.length, 2); assert.equal(doc.state.junctions.length, 0);
  assert.ok(!sameNet(doc, [id, 'p'], [id, 'n'])); assert.ok(!sameNet(doc, [r1, 'n'], [r2, 'p']));
  assert.equal(doc.registry.getType('voltmeter').across, true);
  assert.equal(doc.registry.getType('resistor').across, undefined);
});

/** Fast Sim: two `type` components joined by a horizontal wire from left.`out` to right.`in`; returns the line y. */
function fastLine(leftType, outPin, rightType, inPin) {
  const registry = createRegistry([fastsimDomain]);
  const doc = createDocument({domain: 'fastsim', registry}), cs = createCommandStack(doc);
  const a = cs.addComponent({type: leftType, position: {x: 0, y: 100}});
  const pa = doc.ports(a).find((p) => p.id === outPin).position;
  const b0 = cs.addComponent({type: rightType, position: {x: 0, y: 0}}), pb = doc.ports(b0).find((p) => p.id === inPin).position; cs.undo();
  const b = cs.addComponent({type: rightType, position: {x: 500 - pb.x, y: pa.y - pb.y}});
  cs.addWire({from: P(a, outPin), to: P(b, inPin)});
  return {doc, cs, a, b, y: pa.y};
}

for (const [label, line, type, ids] of [
  ['gain on a signal wire', ['constant', 'y', 'probe', 'u'], 'gain', ['u', 'y']],
  ['transfer function on a signal wire', ['step', 'y', 'probe', 'u'], 'tf', ['u', 'y']],
  ['torque sensor on a shaft', ['friction', 'n', 'friction', 'p'], 'torque_sensor', ['p', 'n']],
  ['thermal resistor on a thermal wire', ['thermal_resistor', 'n', 'thermal_resistor', 'p'], 'thermal_resistor', ['p', 'n']]
]) {
  test(`Fast Sim: ${label} takes the place of the piece of wire under it (one undo entry)`, () => {
    const {doc, cs, a, b, y} = fastLine(...line);
    const before = doc.state;
    const id = insert(cs, {type, ...placementOnLine(doc, cs, type, ids, 200, y)});
    assert.equal(doc.state.wires.length, 2); assert.equal(doc.state.junctions.length, 0);
    assert.ok(sameNet(doc, [a, line[1]], [id, ids[0]]) && sameNet(doc, [id, ids[1]], [b, line[3]]), 'the line goes in one pin and out the other');
    assert.ok(!sameNet(doc, [a, line[1]], [b, line[3]]), 'nothing bypasses the component');
    cs.undo();
    assert.equal(doc.state, before);
  });
}

test('Fast Sim: a sensor whose shaft pin and signal output both fall on a wire keeps the wire (pins of different kinds)', () => {
  const {doc, cs, a, b, y} = fastLine('friction', 'n', 'friction', 'p');
  insert(cs, {type: 'speed_sensor', ...placementOnLine(doc, cs, 'speed_sensor', ['p', 'w'], 200, y)});
  assert.ok(sameNet(doc, [a, 'n'], [b, 'p']), 'the shaft line is not cut');
});

test('a pin on an existing junction of the wire (a T): the piece under the component up to that junction is removed too', () => {
  const {doc, cs, r1, r2, y} = setup();
  const j = cs.splitWire(doc.state.wires[0].id, {x: 260, y});
  const g = cs.addComponent({type: 'ground', position: {x: 0, y: 300}}); cs.addWire({from: {junctionId: j}, to: P(g, 'gnd')});
  const id = insert(cs, {type: 'resistor', position: {x: 200, y: y - 10}});   // pin a at x = 200 (interior), pin b at x = 260 (the junction)
  assert.ok(!sameNet(doc, [id, 'a'], [id, 'b']), 'not short-circuited');
  assert.ok(sameNet(doc, [r1, 'b'], [id, 'a']) && sameNet(doc, [id, 'b'], [r2, 'a']) && sameNet(doc, [id, 'b'], [g, 'gnd']));
});
