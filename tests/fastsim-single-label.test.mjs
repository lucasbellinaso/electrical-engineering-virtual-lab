import test from 'node:test';
import assert from 'node:assert/strict';
import { createFastsimRegistry } from '../assets/js/fastsim/submodel.js';
import { toNetlist } from '../assets/js/fastsim/model.js';
import { fromJSON, createDocument, checkConnection, checkPortCompatibility, checkNetPorts } from '../assets/js/editor/document.js';
import { createCommandStack } from '../assets/js/editor/commands.js';

const reg = createFastsimRegistry();
function build(comps, wires = []) {
  const cs = comps.map(([id, type, x, y, params = {}]) => {
    const d = reg.getType(type);
    return { id, type, domainId: d.domainId, position: { x, y }, rotation: 0, mirror: false, params: { ...Object.fromEntries(Object.entries(d.params).map(([k, s]) => [k, s.default])), ...params } };
  });
  const pos = (ref) => { const [c, p] = ref.split('.'), cc = cs.find((q) => q.id === c), pp = reg.getType(cc.type).ports.find((q) => q.id === p); return { x: cc.position.x + pp.offset.x, y: cc.position.y + pp.offset.y }; };
  const ws = wires.map(([a, b], i) => { const A = pos(a), B = pos(b), [ci, pi] = a.split('.'), [cj, pj] = b.split('.');
    return { id: `W${i + 1}`, from: { componentId: ci, portId: pi }, to: { componentId: cj, portId: pj }, vertices: A.x === B.x || A.y === B.y ? [] : [{ x: A.x, y: B.y }] }; });
  return { format: 'eevl-editor-document', version: 4, domain: 'fastsim', components: cs, junctions: [], wires: ws, meta: {}, counters: { component: {}, wire: 0, junction: 0 } };
}

test('the wildcard pin of the label is compatible with every port and ignored by the net rules', () => {
  const any = { kind: 'any', domain: 'any' };
  for (const k of ['electrical', 'signal-in', 'signal-out']) assert.ok(checkPortCompatibility(any, { kind: k, domain: 'thermal' }).ok);
  assert.ok(checkNetPorts([any, { kind: 'signal-out', domain: 'signal' }, { kind: 'signal-in', domain: 'signal' }]).ok);
  assert.equal(checkNetPorts([any, { kind: 'electrical', domain: 'electrical' }, { kind: 'signal-in', domain: 'signal' }]).code, 'kind-mismatch');
});

test('one label joins signal nets by name (driver on one side, consumer on the other)', () => {
  const d = build([['C', 'constant', 0, 0, { value: '3' }], ['L1', 'label', 100, 0, { name: 'a' }], ['L2', 'label', 100, 100, { name: 'a' }], ['P', 'probe', 200, 100]],
    [['C.y', 'L1.p'], ['L2.p', 'P.u']]);
  const nl = toNetlist({ diagram: fromJSON(d, reg).toJSON() }, reg);
  const net = (id, p) => nl.components.find((c) => c.id === id).ports[p];
  assert.equal(net('C', 'y'), net('P', 'u'));
});

test('the same name on nets of different kinds is an error naming the label', () => {
  const d = build([['C', 'constant', 0, 0], ['L1', 'label', 100, 0, { name: 'a' }], ['R', 'resistor', 0, 200], ['L2', 'label', 100, 200, { name: 'a' }]],
    [['C.y', 'L1.p'], ['R.p', 'L2.p']]);
  assert.throws(() => fromJSON(d, reg), /rótulo "a".*mistura/);
});

test('two drivers joined by a label name are an error', () => {
  const d = build([['C1', 'constant', 0, 0], ['C2', 'constant', 0, 100], ['L1', 'label', 100, 0, { name: 'a' }], ['L2', 'label', 100, 100, { name: 'a' }]], [['C1.y', 'L1.p'], ['C2.y', 'L2.p']]);
  assert.throws(() => fromJSON(d, reg), /driver/);
});

test('the editor refuses the wire and the rename that would mix kinds', () => {
  const d = build([['C', 'constant', 0, 0], ['L1', 'label', 100, 0, { name: 'a' }], ['R', 'resistor', 0, 200], ['L2', 'label', 100, 200, { name: 'b' }]], [['C.y', 'L1.p'], ['R.p', 'L2.p']]);
  const doc = createDocument({ registry: reg, state: fromJSON(d, reg).state });
  const st = createCommandStack(doc);
  assert.equal(checkConnection(doc.state, reg, { componentId: 'R', portId: 'n' }, { componentId: 'C', portId: 'y' }).ok, false);   // direct: physical to signal
  assert.throws(() => st.setParam('L2', 'name', 'a'), /Rótulo "a"/);
  assert.equal(doc.state.components.find((c) => c.id === 'L2').params.name, 'b');
  assert.equal(st.setParam('L2', 'name', 'c'), true);
});

test('documents with the former label types open as `label` (goto/from pins u/y become p)', () => {
  const d = build([['C', 'constant', 0, 0], ['L1', 'label', 100, 0, { name: 'a' }], ['L2', 'label', 100, 100, { name: 'a' }], ['P', 'probe', 200, 100]], [['C.y', 'L1.p'], ['L2.p', 'P.u']]);
  d.components[1] = { ...d.components[1], type: 'goto' }; d.components[2] = { ...d.components[2], type: 'from' };
  d.wires[0].to.portId = 'u'; d.wires[1].from.portId = 'y';
  const r = fromJSON(d, reg).toJSON();
  assert.deepEqual(r.components.map((c) => c.type), ['constant', 'label', 'label', 'probe']);
  assert.deepEqual([r.wires[0].to.portId, r.wires[1].from.portId], ['p', 'p']);
});
