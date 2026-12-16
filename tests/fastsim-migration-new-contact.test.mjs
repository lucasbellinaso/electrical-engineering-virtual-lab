import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument, fromJSON} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';

test('migration rejects a new implicit contact at the expanded output', () => {
  const registry = createRegistry([fastsimDomain]);
  const doc = createDocument({domain: 'fastsim', registry});
  const stack = createCommandStack(doc);
  stack.addComponent({type: 'ss', position: {x: 0, y: 0}, params: {cols: 4, rows: 2}});
  const temporary = stack.addComponent({type: 'gain', position: {x: 0, y: 0}});
  const pin = doc.ports(temporary).find(p => p.id === 'u').position;
  stack.undo();
  stack.addComponent({type: 'gain', position: {x: 160 - pin.x, y: 30 - pin.y}});
  const saved = doc.toJSON();
  saved.version = 5;
  const original = structuredClone(saved);
  assert.equal(doc.nets().length, 0);
  assert.throws(() => fromJSON(saved, registry), {code: 'migration-connectivity'});
  assert.deepEqual(saved, original);
});
