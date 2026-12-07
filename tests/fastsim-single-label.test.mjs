import test from 'node:test';
import assert from 'node:assert/strict';
import { createFastsimRegistry } from '../assets/js/fastsim/submodel.js';
import { toNetlist } from '../assets/js/fastsim/model.js';
import { fromJSON, createDocument, componentPorts, checkConnection, checkPortCompatibility, checkNetPorts } from '../assets/js/editor/document.js';
import { createCommandStack } from '../assets/js/editor/commands.js';

const reg = createFastsimRegistry();
function build(comps, wires = []) {
  const cs = comps.map(([id, type, x, y, params = {}]) => {
    const d = reg.getType(type);
    return { id, type, domainId: d.domainId, position: { x, y }, rotation: 0, mirror: false, params: { ...Object.fromEntries(Object.entries(d.params).map(([k, s]) => [k, s.default])), ...params } };
  });
  const pos = (ref) => { const [c, p] = ref.split('.'), cc = cs.find((q) => q.id === c), pp = componentPorts(reg, cc).find((q) => q.id === p); return { x: cc.position.x + pp.offset.x, y: cc.position.y + pp.offset.y }; };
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

test('bundles: three electrical lines through Agrupar/Separar become three plain nets in the netlist', () => {
  const d = build([
    ['R1', 'resistor', 0, 0], ['R2', 'resistor', 0, 100], ['R3', 'resistor', 0, 200],
    ['B', 'mux', 200, 0, { lines: 'eee', n: 3 }], ['U', 'demux', 400, 0, { lines: 'eee', n: 3 }],
    ['C1', 'capacitor', 600, 0], ['C2', 'capacitor', 600, 100], ['C3', 'capacitor', 600, 200]],
    [['R1.n', 'B.u1'], ['R2.n', 'B.u2'], ['R3.n', 'B.u3'], ['B.y', 'U.u'], ['U.y1', 'C1.p'], ['U.y2', 'C2.p'], ['U.y3', 'C3.p']]);
  const nl = toNetlist({ diagram: fromJSON(d, reg).toJSON() }, reg), net = (id, p) => nl.components.find((c) => c.id === id).ports[p];
  assert.ok(!nl.components.some((c) => c.type === 'bundle' || c.type === 'unbundle'));
  for (const i of [1, 2, 3]) assert.equal(net(`R${i}`, 'n'), net(`C${i}`, 'p'));
  assert.notEqual(net('R1', 'n'), net('R2', 'n'));
});

test('bundles only connect to equal bundles; the editor refuses anything else', () => {
  const d = build([['B', 'mux', 0, 0, { lines: 'eee', n: 3 }], ['U', 'demux', 300, 0, { lines: 'eeee', n: 4 }], ['S', 'demux', 300, 200, { lines: 'ttt', n: 3 }], ['R', 'resistor', 300, 400],
    ['R1', 'resistor', -200, 0], ['R2', 'resistor', 600, 0], ['T', 'thermal_resistor', 600, 200]],
    [['R1.n', 'B.u1'], ['U.y1', 'R2.p'], ['S.y1', 'T.p']]);   // wired blocks keep their kind
  const st = fromJSON(d, reg).state, ck = (a, b) => checkConnection(st, reg, a, b);
  assert.equal(ck({ componentId: 'B', portId: 'y' }, { componentId: 'U', portId: 'u' }).code, 'bundle-mismatch');   // 3 lines x 4 lines
  assert.equal(ck({ componentId: 'B', portId: 'y' }, { componentId: 'S', portId: 'u' }).code, 'bundle-mismatch');   // electrical x thermal
  assert.equal(ck({ componentId: 'B', portId: 'y' }, { componentId: 'R', portId: 'p' }).code, 'kind-mismatch');     // bundle x single port
  assert.equal(ck({ componentId: 'B', portId: 'y' }, { componentId: 'B', portId: 'y' }).code, 'same-endpoint');
});

test('submodel connection: one `port` type with portKind; the old port_* types open as it with the same pins', () => {
  const d = build([['R', 'resistor', 0, 0], ['PE', 'port', 200, 0, { name: 'a', portKind: 'e' }], ['PI', 'port', 200, 100, { name: 'u', portKind: 'in' }], ['PO', 'port', 200, 200, { name: 'y', portKind: 'out' }]]);
  const pins = (k) => componentPorts(reg, { type: 'port', params: { name: 'x', portKind: k } }).map((p) => `${p.id}:${p.kind}:${p.domain}`);
  assert.deepEqual([pins('e'), pins('m'), pins('th'), pins('in'), pins('out')], [['p:electrical:electrical'], ['p:electrical:mechanical'], ['p:electrical:thermal'], ['y:signal-out:signal'], ['u:signal-in:signal']]);
  d.components[1] = { ...d.components[1], type: 'port_e', params: { name: 'a' } }; d.components[2] = { ...d.components[2], type: 'port_in', params: { name: 'u' } };
  const r = fromJSON(d, reg).toJSON();
  assert.deepEqual(r.components.slice(1).map((c) => [c.type, c.params.portKind]), [['port', 'e'], ['port', 'in'], ['port', 'out']]);
});

test('join/split take their kind from the first wire; a wired block refuses another kind (red X)', () => {
  const d = build([['J', 'mux', 0, 0], ['S', 'demux', 300, 0], ['R1', 'resistor', -200, 0], ['R2', 'resistor', -200, 100], ['M', 'constant', -200, 200], ['R3', 'resistor', 600, 0]]);
  const doc = createDocument({ registry: reg, state: fromJSON(d, reg).state }), st = createCommandStack(doc);
  const e = (c, p) => ({ componentId: c, portId: p }), par = (id) => doc.state.components.find((c) => c.id === id).params;
  assert.equal(par('J').as, 'vector');
  assert.ok(checkConnection(doc.state, reg, e('J', 'u1'), e('M', 'y')).ok);              // a signal keeps it a vector
  st.addWire({ from: e('J', 'u1'), to: e('R1', 'n') });                                   // a physical port turns the unwired join into an electrical bundle
  assert.equal(par('J').lines, 'es');
  st.addWire({ from: e('J', 'u2'), to: e('R2', 'n') });
  assert.equal(checkConnection(doc.state, reg, e('J', 'u1'), e('M', 'y')).ok, false);     // now wired: another kind is refused
  assert.equal(checkConnection(doc.state, reg, e('J', 'y'), e('M', 'y')).ok, false);
  st.addWire({ from: e('J', 'y'), to: e('S', 'u') });                                     // the unwired split takes the bundle
  assert.deepEqual([par('S').lines, par('S').n, par('S').as], ['ee', 2, 'bundle']);
  st.addWire({ from: e('S', 'y1'), to: e('R3', 'p') });
  const nl = toNetlist({ diagram: doc.toJSON() }, reg), net = (id, p) => nl.components.find((c) => c.id === id).ports[p];
  assert.equal(net('R1', 'n'), net('R3', 'p'));
});

test('a bundle may mix line kinds (order matters); only signals of one kind make a numeric vector', () => {
  const d = build([['J', 'mux', 0, 0, { n: 3, as: 'bundle', lines: 'ees' }], ['S', 'demux', 300, 0, { n: 3, as: 'bundle', lines: 'ees' }], ['X', 'demux', 300, 300, { n: 3, as: 'bundle', lines: 'ese' }],
    ['R1', 'resistor', -200, 0], ['R2', 'resistor', -200, 100], ['C', 'constant', -200, 200, { value: '5' }], ['L1', 'resistor', 600, 0], ['L2', 'resistor', 600, 100], ['P', 'probe', 600, 200], ['RX', 'resistor', 600, 300]],
    [['X.y1', 'RX.p'], ['R1.n', 'J.u1'], ['R2.n', 'J.u2'], ['C.y', 'J.u3'], ['J.y', 'S.u'], ['S.y1', 'L1.p'], ['S.y2', 'L2.p'], ['S.y3', 'P.u']]);
  const st = fromJSON(d, reg).state, e = (c, p) => ({ componentId: c, portId: p });
  assert.equal(checkConnection(st, reg, e('J', 'y'), e('X', 'u')).code, 'bundle-mismatch');   // e e s x e s e
  const nl = toNetlist({ diagram: fromJSON(d, reg).toJSON() }, reg), net = (id, p) => nl.components.find((c) => c.id === id).ports[p];
  assert.equal(net('R1', 'n'), net('L1', 'p')); assert.equal(net('R2', 'n'), net('L2', 'p')); assert.equal(net('C', 'y'), net('P', 'u'));
  assert.ok(!nl.components.some((c) => c.type === 'mux' || c.type === 'demux'));
  // all signals and no `as` = a numeric vector: the block stays in the netlist
  const v = build([['J', 'mux', 0, 0], ['C1', 'constant', -200, 0], ['C2', 'constant', -200, 100], ['P', 'probe', 300, 0]], [['C1.y', 'J.u1'], ['C2.y', 'J.u2'], ['J.y', 'P.u']]);
  assert.ok(toNetlist({ diagram: fromJSON(v, reg).toJSON() }, reg).components.some((c) => c.type === 'mux'));
});
