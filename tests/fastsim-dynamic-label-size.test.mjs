import test from 'node:test';
import assert from 'node:assert/strict';
import {dynamicLabelLayout, fitDynamicLabel} from '../assets/js/editor/domains/fastsim-dynamic-label-size.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';

test('named block sizing reserves pin strips and respects the grid', () => {
  const p = fitDynamicLabel({}, 'label', {width: 140, height: 65});
  assert.equal(p.cols, 13);
  assert.equal(p.rows, 5);
  assert.throws(() => fitDynamicLabel({}, 'label', {width: 500, height: 1}), RangeError);
  assert.throws(() => fitDynamicLabel({}, 'label'), RangeError);
});

for (const type of ['expression', 'script', 'simple_c']) {
  test(type + ' retains pin identities when resized', () => {
    const d = fastsimDomain.types[type];
    const initial = Object.fromEntries(Object.entries(d.params).map(([k, v]) => [k, v.default]));
    const resized = d.fitDisplay(initial, 'label', {width: 160, height: 100});
    const before = d.ports(initial), after = d.ports(resized);
    assert.deepEqual(after.map(({id, kind, domain}) => ({id, kind, domain})), before.map(({id, kind, domain}) => ({id, kind, domain})));
    assert.ok(after.every(q => Number.isInteger(q.offset.x / 10) && Number.isInteger(q.offset.y / 10)));
  });
}
import {createRegistry, createDocument} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';

for (const type of ['expression', 'script', 'simple_c']) {
  test(type + ' follows wires and undoes label expansion', () => {
    const registry = createRegistry([fastsimDomain]);
    const doc = createDocument({domain: 'fastsim', registry});
    const cs = createCommandStack(doc);
    const a = cs.addComponent({type, position: {x: 0, y: 0}});
    const b = cs.addComponent({type: 'gain', position: {x: 500, y: 0}});
    cs.addWire({from: {componentId: a, portId: 'y1'}, to: {componentId: b, portId: 'u'}});
    const before = doc.toJSON();
    cs.setDisplay(a, {text: 'custom'}, {width: 160, height: 100});
    assert.ok(doc.nets().some(n => n.ports.some(p => p.componentId === a && p.portId === 'y1') &&
      n.ports.some(p => p.componentId === b && p.portId === 'u')));
    assert.ok(doc.ports(a).find(p => p.id === 'y1').position.x > 100);
    cs.undo();
    assert.deepEqual(doc.toJSON(), before);
  });
}
test('unlabelled blocks retain original default geometry', () => {
  for (const [type, n] of [['expression', 1], ['script', 2], ['simple_c', 1]]) {
    const d = fastsimDomain.types[type];
    const p = Object.fromEntries(Object.entries(d.params).map(([k, v]) => [k, v.default]));
    assert.deepEqual(d.ports(p).map(q => [q.id, q.offset.x, q.offset.y]), [
      ...Array.from({length: n}, (_, i) => ['u' + (i + 1), 0, 20 + i * 20]),
      ...Array.from({length: n}, (_, i) => ['y' + (i + 1), 100, 20 + i * 20])
    ]);
  }
});
