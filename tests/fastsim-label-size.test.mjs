import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {labelBoxParams} from '../assets/js/editor/domains/fastsim-label-size.js';

test('linear label sizes grow within the supported grid and never shrink', () => {
  const p = labelBoxParams('tf', {cols: 4, rows: 2}, 'x'.repeat(30), {width: 240, height: 10});
  assert.ok(p.cols > 4);
  assert.equal(labelBoxParams('tf', p, 'x', {width: 8, height: 10}).cols, p.cols);
  assert.throws(() => labelBoxParams('ss', {}, 'x'.repeat(200), {width: 500, height: 10}), RangeError);
  assert.deepEqual(labelBoxParams('gain', {a: 1}, 'long'), {a: 1});
});

test('oversized labels leave the document unchanged', () => {
  const registry = createRegistry([fastsimDomain]);
  const doc = createDocument({domain: 'fastsim', registry});
  const cs = createCommandStack(doc);
  const id = cs.addComponent({type: 'ss', position: {x: 0, y: 0}});
  const before = doc.toJSON();
  assert.throws(() => cs.setDisplay(id, {text: 'x'.repeat(200)}), {code: 'display-too-large'});
  assert.deepEqual(doc.toJSON(), before);
});

test('editing a linear label follows explicit wires and undo restores geometry', () => {
  const registry = createRegistry([fastsimDomain]);
  const doc = createDocument({domain: 'fastsim', registry});
  const cs = createCommandStack(doc);
  const a = cs.addComponent({type: 'tf', position: {x: 0, y: 0}});
  const b = cs.addComponent({type: 'gain', position: {x: 400, y: 0}});
  cs.addWire({from: {componentId: a, portId: 'y'}, to: {componentId: b, portId: 'u'}});
  const before = doc.toJSON();
  const pin = doc.ports(a).find(p => p.id === 'y').position;
  cs.setDisplay(a, {text: 'long custom label '.repeat(2)}, {width: 140, height: 10});
  assert.ok(doc.ports(a).find(p => p.id === 'y').position.x > pin.x);
  assert.ok(doc.nets().some(n => n.ports.some(p => p.componentId === a && p.portId === 'y') && n.ports.some(p => p.componentId === b && p.portId === 'u')));
  cs.undo();
  assert.deepEqual(doc.toJSON(), before);
});

test('expansion cannot disconnect coincident pins', () => {
  const registry = createRegistry([fastsimDomain]);
  const doc = createDocument({domain: 'fastsim', registry});
  const cs = createCommandStack(doc);
  const a = cs.addComponent({type: 'tf', position: {x: 0, y: 0}});
  const pin = doc.ports(a).find(p => p.id === 'y').position;
  const probe = cs.addComponent({type: 'gain', position: {x: 0, y: 0}});
  const offset = doc.ports(probe).find(p => p.id === 'u').position;
  cs.undo();
  cs.addComponent({type: 'gain', position: {x: pin.x - offset.x, y: pin.y - offset.y}});
  const before = doc.toJSON();
  assert.throws(() => cs.setDisplay(a, {text: 'long custom label '.repeat(2)}, {width: 140, height: 10}), {code: 'display-resize-connectivity'});
  assert.deepEqual(doc.toJSON(), before);
});
