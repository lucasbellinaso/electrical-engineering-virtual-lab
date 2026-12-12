import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument, componentPorts, transformPoint} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain} from '../assets/js/editor/domains/analog.js';

const registry = createRegistry([analogDomain]);
// A 2-pin component put (or moved) so that both pins lie on a straight wire replaces the piece of wire under it, for every kind and rotation.
for (const [type, rotation] of [['resistor', 0], ['resistor', 90], ['capacitor', 0], ['inductor', 180], ['diode', 0], ['vsource', 0], ['vsource', 90], ['isource', 0], ['switch', 0]]) {
  test(`${type} rot ${rotation}: the wire under it is removed (placed, then moved onto the wire)`, () => {
    const doc = createDocument({domain: 'analog', registry}), cs = createCommandStack(doc);
    const probe = cs.addComponent({type, position: {x: 200, y: 200}, rotation});
    const c = doc.getComponent(probe), pins = componentPorts(registry, c).slice(0, 2).map((p) => transformPoint(p.offset, c.rotation, c.mirror, c.position));
    cs.removeComponent(probe);
    const [a, b] = pins, horiz = a.y === b.y;
    const A = horiz ? {x: Math.min(a.x, b.x) - 100, y: a.y} : {x: a.x, y: Math.min(a.y, b.y) - 100}, B = horiz ? {x: Math.max(a.x, b.x) + 100, y: a.y} : {x: a.x, y: Math.max(a.y, b.y) + 100};
    cs.addWire({from: {point: A}, to: {point: B}});
    // 1) dropped straight on the wire
    const id = cs.addComponent({type, position: {x: 200, y: 200}, rotation});
    cs.joinPortsToWires([id]);
    assert.equal(doc.state.wires.length, 2, 'two pieces of wire end on the pins, none under the component');
    // 2) a component set apart and moved (nudge) onto the wire does the same
    const doc2 = createDocument({domain: 'analog', registry}), cs2 = createCommandStack(doc2);
    cs2.addWire({from: {point: A}, to: {point: B}});
    const id2 = cs2.addComponent({type, position: {x: 200, y: 200 - 100}, rotation});
    cs2.moveComponents([id2], 0, 100); cs2.joinPortsToWires([id2]);
    assert.equal(doc2.state.wires.length, 2);
  });
}
