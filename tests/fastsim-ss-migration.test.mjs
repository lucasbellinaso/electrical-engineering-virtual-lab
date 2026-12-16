import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument, fromJSON, transformPoint} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {isOrthogonalPath} from '../assets/js/editor/wire-geometry.js';

test('version 5 state-space boxes grow and retain attached wires', () => {
  const registry = createRegistry([fastsimDomain]);
  for (const rotation of [0, 90, 180, 270]) for (const mirror of [false, true]) {
    const doc = createDocument({domain:'fastsim', registry}), st = createCommandStack(doc);
    const id = st.addComponent({type:'ss', position:{x:200,y:200}, rotation, mirror, params:{cols:4,rows:2}});
    const source = st.addComponent({type:'constant', position:{x:0,y:0}});
    st.addWire({from:{componentId:source,portId:'y'}, to:{componentId:id,portId:'u'}});
    const saved = doc.toJSON(); saved.version = 5;
    const migrated = fromJSON(saved, registry);
    assert.equal(migrated.getComponent(id).params.cols, 8);
    assert.equal(migrated.getComponent(id).params.rows, 3);
    assert.deepEqual(migrated.state.wires[0].to, {componentId:id,portId:'u'});
    assert.ok(isOrthogonalPath(migrated.wirePoints(migrated.state.wires[0].id)));
  }
});

test('legacy state-space endpoints use old geometry through every version and orientation', () => {
  const registry = createRegistry([fastsimDomain]);
  for (const version of [1, 2, 3, 4, 5]) for (const type of ['ss', 'dss'])
    for (const rotation of [0, 90, 180, 270]) for (const mirror of [false, true]) {
      const doc = createDocument({domain: 'fastsim', registry}), stack = createCommandStack(doc);
      const id = stack.addComponent({type: 'ss', position: {x: 300, y: 200}, rotation, mirror, params: {cols: 4, rows: 2}});
      const source = stack.addComponent({type: 'constant', position: {x: 0, y: 0}});
      const sink = stack.addComponent({type: 'gain', position: {x: 600, y: 400}});
      stack.addWire({from: {componentId: source, portId: 'y'}, to: {componentId: id, portId: 'u'}});
      stack.addWire({from: {componentId: id, portId: 'y'}, to: {componentId: sink, portId: 'u'}});
      const saved = doc.toJSON();
      saved.version = version;
      saved.components.find(c => c.id === id).type = type;
      delete saved.components.find(c => c.id === id).params.cols;
      delete saved.components.find(c => c.id === id).params.rows;
      const migrated = fromJSON(saved, registry);
      const wires = migrated.state.wires;
      assert.deepEqual(migrated.wirePoints(wires[0].id).at(-1), transformPoint({x: 0, y: 30}, rotation, mirror, {x: 300, y: 200}));
      assert.deepEqual(migrated.wirePoints(wires[1].id)[0], transformPoint({x: 160, y: 30}, rotation, mirror, {x: 300, y: 200}));
      assert.ok(wires.every(w => isOrthogonalPath(migrated.wirePoints(w.id))));
      assert.ok(migrated.netOf(id, 'u').ports.some(p => p.componentId === source));
      assert.ok(migrated.netOf(id, 'y').ports.some(p => p.componentId === sink));
      assert.deepEqual(fromJSON(migrated.toJSON(), registry).toJSON(), migrated.toJSON());
    }
});

test('resizing a rotated or mirrored state-space block keeps both nets and supports undo', () => {
  const registry = createRegistry([fastsimDomain]);
  for (const rotation of [0, 90, 180, 270]) for (const mirror of [false, true]) {
    const doc = createDocument({domain: 'fastsim', registry}), stack = createCommandStack(doc);
    const id = stack.addComponent({type: 'ss', position: {x: 300, y: 200}, rotation, mirror});
    const source = stack.addComponent({type: 'constant', position: {x: 0, y: 0}});
    const sink = stack.addComponent({type: 'gain', position: {x: 600, y: 400}});
    stack.addWire({from: {componentId: source, portId: 'y'}, to: {componentId: id, portId: 'u'}});
    stack.addWire({from: {componentId: id, portId: 'y'}, to: {componentId: sink, portId: 'u'}});
    const original = doc.toJSON();
    stack.setParam(id, 'cols', 12);
    stack.setParam(id, 'rows', 5);
    assert.deepEqual(doc.ports(id).find(p => p.id === 'y').position, transformPoint({x: 240, y: 50}, rotation, mirror, {x: 300, y: 200}));
    assert.ok(doc.state.wires.every(w => isOrthogonalPath(doc.wirePoints(w.id))));
    assert.ok(doc.netOf(id, 'u').ports.some(p => p.componentId === source));
    assert.ok(doc.netOf(id, 'y').ports.some(p => p.componentId === sink));
    stack.undo(); stack.undo();
    assert.deepEqual(doc.toJSON(), original);
  }
});

test('migration rejects separating coincident ports without an explicit wire', () => {
  const registry = createRegistry([fastsimDomain]);
  const doc = createDocument({domain: 'fastsim', registry}), stack = createCommandStack(doc);
  const source = stack.addComponent({type: 'gain', position: {x: 0, y: 0}});
  const p = doc.ports(source).find(q => q.id === 'u').position;
  const id = stack.addComponent({type: 'ss', position: {x: p.x - 80, y: p.y - 20}, params: {cols: 4, rows: 2}});
  const saved = doc.toJSON(); saved.version = 5;
  delete saved.components.find(c => c.id === id).params.cols;
  delete saved.components.find(c => c.id === id).params.rows;
  assert.throws(() => fromJSON(saved, registry), e => e.code === 'migration-coincident-ports');
});

test('migration rejects separating a free wire end from a pin', () => {
  const registry = createRegistry([fastsimDomain]);
  const doc = createDocument({domain: 'fastsim', registry}), stack = createCommandStack(doc);
  const id = stack.addComponent({type: 'ss', position: {x: 200, y: 200}, params: {cols: 4, rows: 2}});
  const saved = doc.toJSON(); saved.version = 5;
  saved.wires.push({id: 'W1', from: {point: {x: 100, y: 220}}, to: {point: {x: 280, y: 220}}, vertices: []});
  delete saved.components.find(c => c.id === id).params.cols;
  delete saved.components.find(c => c.id === id).params.rows;
  assert.throws(() => fromJSON(saved, registry), e => e.code === 'migration-coincident-end');
});

test('unscoped documents resolve state-space through the registry', () => {
  const registry = createRegistry([fastsimDomain]);
  const doc = createDocument({registry}), stack = createCommandStack(doc);
  const id = stack.addComponent({type: 'ss', position: {x: 0, y: 0}, params: {cols: 4, rows: 2}});
  const saved = doc.toJSON(); saved.version = 5;
  delete saved.components.find(c => c.id === id).params.cols;
  delete saved.components.find(c => c.id === id).params.rows;
  assert.equal(fromJSON(saved, registry).getComponent(id).params.cols, 8);
});
