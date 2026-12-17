// Signal pins that touch (same grid point) are connected without a wire, like electrical pins (document.js `coincidences`).
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument, fromJSON} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';

const registry = createRegistry([fastsimDomain]);
const setup = () => { const doc = createDocument({domain: 'fastsim', registry}); return {doc, cs: createCommandStack(doc)}; };
const together = (doc, a, b) => doc.nets().some((n) => n.ports.some((p) => p.componentId === a[0] && p.portId === a[1]) && n.ports.some((p) => p.componentId === b[0] && p.portId === b[1]));
const at = (doc, id, port) => doc.ports(id).find((p) => p.id === port).position;

test('gain output touching a sum input is connected without a wire: every rotation and mirror, after moving, and after reloading', () => {
  for (const rotation of [0, 90, 180, 270]) for (const mirror of [false, true]) for (const style of ['circle', 'circle-tb', 'circle3', 'box']) {
    const {doc, cs} = setup();
    const g = cs.addComponent({type: 'gain', position: {x: 100, y: 100}});
    const out = at(doc, g, 'y');
    const params = style === 'box' ? {signs: '+-++', symbolStyle: 'box'} : {signs: style === 'circle3' ? '+-+' : '+-', symbolStyle: style};
    const s0 = cs.addComponent({type: 'sum', position: {x: 0, y: 0}, rotation, mirror, params});
    const off = at(doc, s0, 'u1'); cs.undo();
    const s = cs.addComponent({type: 'sum', position: {x: out.x - off.x, y: out.y - off.y}, rotation, mirror, params});
    const tag = `${style} rot ${rotation} mirror ${mirror}`;
    assert.deepEqual(at(doc, s, 'u1'), out, `${tag}: same grid point`);
    assert.ok(together(doc, [g, 'y'], [s, 'u1']), `${tag}: connected by coincidence`);
    assert.ok(doc.isPortConnected(g, 'y') && doc.isPortConnected(s, 'u1'), tag);
    assert.ok(!together(doc, [g, 'y'], [s, 'u2']), `${tag}: the other input is not`);
    const back = fromJSON(JSON.parse(JSON.stringify(doc.toJSON())), registry);
    assert.ok(together(back, [g, 'y'], [s, 'u1']), `${tag}: after save and load`);
    cs.moveComponents([s], 10, 0);
    assert.ok(together(doc, [g, 'y'], [s, 'u1']), `${tag}: moved apart keeps the connection`);
    assert.ok(doc.state.wires.length >= 1, `${tag}: with a wire drawn between the pins`);
    cs.moveComponents([s], -10, 0);
    assert.ok(together(doc, [g, 'y'], [s, 'u1']), `${tag}: moved back`);
  }
});

test('an input touching an input, two outputs, or two drivers of one input are not joined', () => {
  const {doc, cs} = setup();
  const a = cs.addComponent({type: 'gain', position: {x: 100, y: 100}});
  const pin = at(doc, a, 'u');
  const probe = cs.addComponent({type: 'gain', position: {x: 0, y: 0}}), offU = at(doc, probe, 'u'), offY = at(doc, probe, 'y'); cs.undo();
  const b = cs.addComponent({type: 'gain', position: {x: pin.x - offU.x, y: pin.y - offU.y}});   // u on u
  assert.ok(!together(doc, [a, 'u'], [b, 'u']), 'input on input');
  const c = cs.addComponent({type: 'gain', position: {x: pin.x - offY.x, y: pin.y - offY.y}});   // y of c on u of a and of b: one driver, two inputs
  assert.ok(together(doc, [c, 'y'], [a, 'u']) && together(doc, [c, 'y'], [b, 'u']), 'fan-out to both inputs');
  const d = cs.addComponent({type: 'gain', position: {x: pin.x - offY.x, y: pin.y - offY.y}});   // second driver on the same point
  assert.ok(!(together(doc, [c, 'y'], [d, 'y'])), 'two outputs are never joined');
});
