// C8 Canvas commands: create, change and remove the control port of an open submodel from the context menu; undo and redo; the instance follows the interface.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createDocument, createRegistry} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {createFastSimRegistry, getSubSpec, reconcileModel} from '../assets/js/fastsim/submodel.js';
import {controlPortItems, addControlPort, setPortControl, controlPortOf, freshPortName, inputPorts} from '../assets/js/editor/control-port-commands.js';

const setup = () => { const doc = createDocument({domain: 'fastsim', registry: createRegistry([fastsimDomain])}); return {doc, stack: createCommandStack(doc)}; };
const tr = (k) => k;
const items = (env, selection = [], world = {x: 100, y: 100}) => controlPortItems({...env, selection, world, tr});
const byId = (list, id) => list.find((i) => i.id === id);

test('canvas menu: add Enable and Trigger ports, one undo entry each; the item turns off when the port exists', () => {
  const env = setup();
  const menu = items(env);
  assert.deepEqual(menu.map((i) => [i.id, i.enabled]), [['cport-add-enable', true], ['cport-add-trigger', true]]);
  byId(menu, 'cport-add-enable').run();
  const en = controlPortOf(env.doc.state, 'enable');
  assert.ok(en); assert.deepEqual(env.doc.getComponent(en).params.name, 'en'); assert.equal(env.doc.getComponent(en).params.portKind, 'in');
  assert.deepEqual(env.doc.getComponent(en).position, {x: 100, y: 100});
  assert.equal(byId(items(env), 'cport-add-enable').enabled, false);
  byId(items(env), 'cport-add-trigger').run();
  assert.ok(controlPortOf(env.doc.state, 'trigger'));
  env.stack.undo(); assert.equal(controlPortOf(env.doc.state, 'trigger'), null); assert.ok(controlPortOf(env.doc.state, 'enable'), 'one undo undoes one command');
  env.stack.undo(); assert.equal(controlPortOf(env.doc.state, 'enable'), null);
  env.stack.redo(); env.stack.redo();
  assert.ok(controlPortOf(env.doc.state, 'enable') && controlPortOf(env.doc.state, 'trigger'));
});

test('the world point is snapped to the grid; names do not repeat', () => {
  const env = setup();
  const a = addControlPort(env.stack, env.doc, 'enable', {x: 103, y: 97});
  assert.deepEqual(env.doc.getComponent(a).position, {x: 100, y: 100});
  assert.equal(freshPortName(env.doc.state, 'enable'), 'en2');
  assert.throws(() => addControlPort(env.stack, env.doc, 'enable'), /já tem uma porta enable/);
  assert.throws(() => addControlPort(env.stack, env.doc, 'nope'), /controle desconhecido/);
});

test('an entry port selected: its kind is checkable; a kind that another port has is off; undo restores it', () => {
  const env = setup();
  const data = env.stack.addComponent({type: 'port', position: {x: 0, y: 0}, params: {portKind: 'in', name: 'u'}});
  const other = env.stack.addComponent({type: 'port', position: {x: 0, y: 60}, params: {portKind: 'in', name: 'v'}});
  let menu = items(env, [`c:${data}`]);
  assert.deepEqual(menu.map((i) => [i.id, i.checked, i.enabled]), [['cport-kind-data', true, true], ['cport-kind-enable', false, true], ['cport-kind-trigger', false, true]]);
  byId(menu, 'cport-kind-enable').run();
  assert.equal(env.doc.getComponent(data).params.control, 'enable');
  menu = items(env, [`c:${other}`]);
  assert.equal(byId(menu, 'cport-kind-enable').enabled, false, 'the submodel has one Enable');
  assert.throws(() => setPortControl(env.stack, env.doc, other, 'enable'), /já tem uma porta enable/);
  menu = items(env, [`c:${data}`]);
  assert.deepEqual([byId(menu, 'cport-kind-enable').checked, !!byId(menu, 'cport-remove')], [true, true]);
  byId(menu, 'cport-kind-data').run(); assert.equal(env.doc.getComponent(data).params.control, '');
  env.stack.undo(); assert.equal(env.doc.getComponent(data).params.control, 'enable');
  env.stack.redo(); assert.equal(env.doc.getComponent(data).params.control, '');
});

test('other selections have no control items; an output or a physical port is not offered', () => {
  const env = setup();
  const out = env.stack.addComponent({type: 'port', position: {x: 0, y: 0}, params: {portKind: 'out', name: 'y'}});
  const phys = env.stack.addComponent({type: 'port', position: {x: 0, y: 60}, params: {portKind: 'e', name: 'p'}});
  assert.deepEqual(items(env, [`c:${out}`]), []);
  assert.deepEqual(items(env, [`c:${phys}`]), []);
  assert.deepEqual(items(env, [`c:${out}`, `c:${phys}`]), []);
  assert.throws(() => setPortControl(env.stack, env.doc, out, 'trigger'), /só uma porta de entrada/);
});

test('removing the control port is one undo entry', () => {
  const env = setup();
  const p = addControlPort(env.stack, env.doc, 'trigger', {x: 0, y: 0});
  const g = env.stack.addComponent({type: 'gain', position: {x: 100, y: 0}, params: {K: '2'}});
  env.stack.removeComponent([p]);
  assert.equal(controlPortOf(env.doc.state, 'trigger'), null);
  env.stack.undo(); assert.equal(controlPortOf(env.doc.state, 'trigger'), p); assert.ok(env.doc.getComponent(g));
  const menu = items(env, [`c:${p}`]); byId(menu, 'cport-remove').run();
  assert.equal(controlPortOf(env.doc.state, 'trigger'), null);
  assert.deepEqual(inputPorts(env.doc.state), []);
});

test('the instance follows the new interface: the control pin goes to the bottom face and a wire on it is redone in L; removed, its wire goes', () => {
  const env = setup();
  const u = env.stack.addComponent({type: 'port', position: {x: 0, y: 0}, params: {portKind: 'in', name: 'tk'}});
  env.stack.addComponent({type: 'port', position: {x: 200, y: 0}, params: {portKind: 'out', name: 'y'}});
  const subOf = () => ({name: 'S', diagram: env.doc.toJSON(), external: {ports: [], symbol: {}}, submodels: {}});
  const parent = (s) => {
    const m = {submodels: {s}, diagram: {components: [{id: 'X1', type: 'sub.s', position: {x: 200, y: 200}, rotation: 0, mirror: false, params: {}},
      {id: 'K1', type: 'constant', position: {x: 0, y: 260}, rotation: 0, mirror: false, params: {value: '1'}}], wires: [], junctions: []}};
    createFastSimRegistry(m.submodels);
    return m;
  };
  let s = subOf(); createFastSimRegistry({s});
  const before = getSubSpec('sub.s').ports.find((p) => p.id === 'tk');
  assert.notEqual(before.side, 'b');
  setPortControl(env.stack, env.doc, u, 'trigger');
  s = subOf(); createFastSimRegistry({s});
  const after = getSubSpec('sub.s').ports.find((p) => p.id === 'tk');
  assert.deepEqual([after.side, after.control], ['b', 'trigger']);
  const m = parent(s);
  m.diagram.wires = [{id: 'W1', from: {componentId: 'K1', portId: 'y'}, to: {componentId: 'X1', portId: 'tk'}, vertices: []}];
  const kept = reconcileModel(structuredClone(m)).diagram.wires;
  assert.equal(kept.length, 1, 'the wire on the moved pin stays');
  env.stack.removeComponent([u]);
  createFastSimRegistry({s: subOf()});
  const gone = reconcileModel({...structuredClone(m), submodels: {s: subOf()}}).diagram.wires;
  assert.equal(gone.length, 0, 'the pin is gone and so is its wire');
});
