// Parameter-dependent ports of the shared editor (descriptor `ports` as a function of the params; package `aliases`).
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument, validateTypeDescriptor, computeNets, fromJSON, portsOf, descriptorPorts, EditorError} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';

const sig = (kind, id, x, y) => ({id, kind, domain: 'dyn', offset: {x, y}});
const pkg = {
  id: 'dyn',
  types: {
    // n inputs on the left, one output on the right; the box grows with n
    mux: {prefix: 'M', ports: ({n}) => [...Array.from({length: n}, (_, i) => sig('signal-in', 'u' + (i + 1), 0, 20 + 20 * i)), sig('signal-out', 'y', 60, 20)],
      params: {n: {type: 'integer', default: 2, min: 1, max: 8, since: true}}},
    src: {prefix: 'S', ports: [sig('signal-out', 'y', 0, 0)]},
    snk: {prefix: 'K', ports: [sig('signal-in', 'u', 0, 0)]},
    // sum: one input per sign; a bad text throws (refused by setParam / validateState)
    sum: {prefix: 'SM', ports: ({signs}) => { if (!/^[+-]+$/.test(signs)) throw new Error('signs'); return [...[...signs].map((_, i) => sig('signal-in', 'u' + (i + 1), 0, 20 * (i + 1))), sig('signal-out', 'y', 60, 20)]; },
      params: {signs: {type: 'string', default: '+-'}}},
  },
  aliases: {mux3: {type: 'mux', params: {n: 3}}},
};
const make = () => { const registry = createRegistry([pkg]), doc = createDocument({domain: 'dyn', registry}); return {registry, doc, st: createCommandStack(doc)}; };
const code = (fn) => { try { fn(); } catch (e) { return e.code; } return null; };
const ep = (componentId, portId) => ({componentId, portId});

test('descriptor: ports as a function give the default list, portsFor(params) the list of a component', () => {
  const d = createRegistry([pkg]).getType('mux');
  assert.equal(d.dynamicPorts, true);
  assert.deepEqual(d.ports.map((p) => p.id), ['u1', 'u2', 'y']);
  assert.deepEqual(descriptorPorts(d, {n: 4}).map((p) => p.id), ['u1', 'u2', 'u3', 'u4', 'y']);
  const p = {n: 3}; assert.equal(descriptorPorts(d, p), descriptorPorts(d, p));                                          // cached per params object
  assert.equal(createRegistry([pkg]).getType('src').dynamicPorts, undefined);
  assert.equal(code(() => validateTypeDescriptor('x', 'dyn', {prefix: 'X', ports: () => 5})), 'invalid-descriptor');
  assert.equal(code(() => validateTypeDescriptor('x', 'dyn', {prefix: 'X', ports: 7})), 'invalid-descriptor');
});

test('document: portsOf, wires and computeNets follow the params', () => {
  const {doc, st} = make();
  const m = st.addComponent({type: 'mux', params: {n: 3}}), a = st.addComponent({type: 'src', position: {x: -40, y: 60}});
  assert.deepEqual(doc.ports(m).map((p) => p.id), ['u1', 'u2', 'u3', 'y']);
  assert.equal(doc.ports(m)[2].position.y, 60);
  st.addWire({from: ep(a, 'y'), to: ep(m, 'u3'), vertices: [{x: -40, y: 60}].slice(1)});
  assert.equal(computeNets(doc.state, doc.registry).length, 1);
  assert.equal(code(() => st.addWire({from: ep(a, 'y'), to: ep(m, 'u4')})), 'unknown-port');       // a 4th input does not exist for n = 3
  assert.equal(doc.checkConnection(ep(a, 'y'), ep(m, 'u4')).ok, false);
});

test('setParam: raising the count adds ports; lowering removes the wires on the removed ports, undo restores everything', () => {
  const {doc, st} = make();
  const m = st.addComponent({type: 'mux', params: {n: 4}}), a = st.addComponent({type: 'src', position: {x: -40, y: 80}}), b = st.addComponent({type: 'src', position: {x: -40, y: 20}});
  const k = st.addComponent({type: 'snk', position: {x: 100, y: 20}});
  const w4 = st.addWire({from: ep(a, 'y'), to: ep(m, 'u4')}), w1 = st.addWire({from: ep(b, 'y'), to: ep(m, 'u1')}), wy = st.addWire({from: ep(m, 'y'), to: ep(k, 'u')});
  const before = doc.state;
  assert.equal(st.setParam(m, 'n', 2), true);
  assert.deepEqual(doc.ports(m).map((p) => p.id), ['u1', 'u2', 'y']);
  assert.deepEqual(doc.state.wires.map((w) => w.id).sort(), [w1, wy].sort());                         // the wire on u4 is gone, the others stay
  assert.equal(doc.state.junctions.length, 0);
  for (const w of doc.state.wires) assert.ok(doc.wirePoints(w.id).every(Boolean));
  assert.equal(st.undoLabel, 'parâmetro n');
  st.undo();
  assert.equal(doc.state, before);                                                                      // exact previous state, one undo step
  assert.ok(doc.state.wires.some((w) => w.id === w4));
  st.redo();
  assert.equal(doc.state.wires.length, 2);
  st.undo(); assert.equal(st.setParam(m, 'n', 6), true);                                                // growing keeps every wire
  assert.equal(doc.ports(m).length, 7); assert.equal(doc.state.wires.length, 3);
  assert.equal(code(() => st.setParam(m, 'n', 99)), 'invalid-param');                                   // outside the schema's range
});

test('setParam: junctions of removed wires are tidied; a text param that gives no valid ports is refused and changes nothing', () => {
  const {doc, st} = make();
  const s = st.addComponent({type: 'sum', params: {signs: '+-+'}}), a = st.addComponent({type: 'src', position: {x: -60, y: 20}}), b = st.addComponent({type: 'src', position: {x: -60, y: 60}});
  const k1 = st.addComponent({type: 'snk', position: {x: 100, y: 20}});
  st.addWire({from: ep(a, 'y'), to: ep(s, 'u1')}); st.addWire({from: ep(b, 'y'), to: ep(s, 'u3')}); st.addWire({from: ep(s, 'y'), to: ep(k1, 'u')});
  const state = doc.state;
  assert.equal(code(() => st.setParam(s, 'signs', '+x')), 'invalid-param');
  assert.equal(doc.state, state);
  st.setParam(s, 'signs', '+-');
  assert.deepEqual(doc.ports(s).map((p) => p.id), ['u1', 'u2', 'y']);
  assert.equal(doc.state.wires.length, 2);
  // the output pin does not move for this type, but a type whose pin moves keeps its wire attached (rubber band)
  const m = st.addComponent({type: 'mux', params: {n: 2}, position: {x: 200, y: 0}});
  const k2 = st.addComponent({type: 'snk', position: {x: 300, y: 100}});
  st.addWire({from: ep(m, 'y'), to: ep(k2, 'u'), vertices: [{x: 260, y: 20}, {x: 260, y: 100}]});
  st.setParam(m, 'n', 3);
  for (const x of doc.state.wires) assert.ok(doc.wirePoints(x.id).every(Boolean));
});

test('serialization: fromJSON(toJSON) round-trips and validates the ports of each component', () => {
  const {doc, st, registry} = make();
  const m = st.addComponent({type: 'mux', params: {n: 5}}), a = st.addComponent({type: 'src', position: {x: -40, y: 100}});
  st.addWire({from: ep(a, 'y'), to: ep(m, 'u5')});
  const back = fromJSON(JSON.stringify(doc.toJSON()), registry);
  assert.deepEqual(back.state.wires.map((w) => w.to), [ep(m, 'u5')]);
  assert.deepEqual(portsOf(registry, back.getComponent(m)).map((p) => p.id).length, 6);
  const bad = doc.toJSON(); bad.components.find((c) => c.id === m).params.n = 2;
  assert.throws(() => fromJSON(bad, registry), (e) => e instanceof EditorError && e.code === 'unknown-port');   // wire on u5 but only 2 inputs
});

test('aliases: an old type name is migrated to the base type with its params on load; params absent in old files take the default', () => {
  const registry = createRegistry([pkg]);
  assert.equal(registry.hasType('mux3'), false);
  assert.deepEqual({...registry.resolveAlias('mux3'), params: {...registry.resolveAlias('mux3').params}}, {type: 'mux', params: {n: 3}});
  assert.equal(registry.typeNames().includes('mux3'), false);
  const old = {format: 'eevl-editor-document', version: 4, domain: 'dyn', meta: {}, counters: {component: {M: 1, S: 1}, wire: 1, junction: 0}, junctions: [],
    components: [{id: 'M1', type: 'mux3', domainId: 'dyn', position: {x: 0, y: 0}, rotation: 0, mirror: false, params: {}},
      {id: 'S1', type: 'src', domainId: 'dyn', position: {x: -40, y: 60}, rotation: 0, mirror: false, params: {}},
      {id: 'M2', type: 'mux', domainId: 'dyn', position: {x: 0, y: 200}, rotation: 0, mirror: false, params: {}}],   // canonical type saved before `n` existed
    wires: [{id: 'W1', from: ep('S1', 'y'), to: ep('M1', 'u3'), vertices: []}]};
  const doc = fromJSON(old, registry);
  assert.equal(doc.getComponent('M1').type, 'mux'); assert.equal(doc.getComponent('M1').params.n, 3);
  assert.equal(doc.getComponent('M2').params.n, 2);
  assert.equal(doc.state.wires[0].to.portId, 'u3');
  assert.equal(doc.toJSON().components.some((c) => c.type === 'mux3'), false);
  assert.throws(() => createRegistry([{...pkg, aliases: {mux: {type: 'mux'}}}]), (e) => e.code === 'invalid-package');
  assert.throws(() => createRegistry([{...pkg, aliases: {x: {type: 'nope'}}}]), (e) => e.code === 'invalid-package');
  assert.throws(() => createRegistry([{...pkg, aliases: {x: {type: 'mux', params: {n: 99}}}}]), (e) => e.code === 'invalid-package');
});

test('setParam: a junction left with two wires after a port disappears is merged away', () => {
  const {doc, st} = make();
  const m = st.addComponent({type: 'mux', params: {n: 3}}), a = st.addComponent({type: 'src', position: {x: -60, y: 20}});
  const w1 = st.addWire({from: ep(a, 'y'), to: ep(m, 'u1'), vertices: []});
  st.addWire({from: {wireId: w1, point: {x: -30, y: 20}}, to: ep(m, 'u3'), vertices: [{x: -30, y: 60}]});
  assert.equal(doc.state.junctions.length, 1);
  st.setParam(m, 'n', 2);
  assert.equal(doc.state.junctions.length, 0);
  assert.equal(doc.state.wires.length, 1);
  assert.equal(computeNets(doc.state, doc.registry).length, 1);
  st.undo();
  assert.equal(doc.state.junctions.length, 1); assert.equal(doc.state.wires.length, 3);
});
