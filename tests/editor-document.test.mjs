import test from 'node:test';
import assert from 'node:assert/strict';
import {createDocument, createRegistry, fromJSON, validateDomainPackage, validateTypeDescriptor, checkPortCompatibility,
  transformPoint, EditorError, validateState} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {fakePackage, makeRegistry} from './editor-fixture.mjs';

const code = (fn) => { try { fn(); } catch (e) { assert.ok(e instanceof EditorError, String(e)); return e.code; } assert.fail('expected EditorError'); };
const setup = (domain = null) => { const registry = makeRegistry(); const doc = createDocument({domain, registry}); return {registry, doc, st: createCommandStack(doc)}; };
const ep = (componentId, portId) => ({componentId, portId});

test('registry validates descriptors and packages with explicit errors', () => {
  assert.equal(code(() => validateDomainPackage(null)), 'invalid-package');
  assert.equal(code(() => validateDomainPackage({id: 'x', types: {}})), 'invalid-package');
  assert.equal(code(() => validateDomainPackage({id: 'x', types: {t: {prefix: 'T', ports: []}}, parse: 5})), 'invalid-package');
  const t = (d) => () => validateTypeDescriptor('t', 'x', d);
  assert.equal(code(t({prefix: 'R_', ports: []})), 'invalid-descriptor');
  assert.equal(code(t({prefix: 'R', ports: [{id: 'a', kind: 'mechanical', domain: 'x'}]})), 'invalid-descriptor');
  assert.equal(code(t({prefix: 'R', ports: [{id: 'a', kind: 'electrical'}]})), 'invalid-descriptor');
  assert.equal(code(t({prefix: 'R', ports: [{id: 'a', kind: 'electrical', domain: 'x'}, {id: 'a', kind: 'electrical', domain: 'x'}]})), 'invalid-descriptor');
  assert.equal(code(t({prefix: 'R', ports: [{id: 'a', kind: 'electrical', domain: 'x', offset: {x: 0.5, y: 0}}]})), 'invalid-point');
  assert.equal(code(t({prefix: 'R', ports: [], params: {p: {type: 'number', default: 5, min: 6}}})), 'invalid-descriptor');
  assert.equal(code(t({prefix: 'R', ports: [], params: {p: {type: 'number', default: 1, min: 3, max: 2}}})), 'invalid-descriptor');
  assert.equal(code(t({prefix: 'R', ports: [], params: {p: {type: 'enum', default: 'a', options: []}}})), 'invalid-descriptor');
  assert.equal(code(t({prefix: 'R', ports: [], params: {p: {type: 'number'}}})), 'invalid-descriptor');
  const reg = makeRegistry();
  assert.equal(code(() => reg.register(fakePackage)), 'duplicate-package');
  assert.equal(code(() => reg.register({id: 'z', types: {res: {prefix: 'Q', ports: []}}})), 'duplicate-type');
  assert.equal(code(() => reg.getType('nope')), 'unknown-type');
  assert.equal(reg.getType('res').domainId, 'fake');
  assert.ok(Object.isFrozen(reg.getType('res')));
});

test('createDocument: domain handling, ids per prefix, derived ports', () => {
  assert.equal(code(() => createDocument({})), 'invalid-registry');
  assert.equal(code(() => createDocument({registry: makeRegistry(), domain: 'zzz'})), 'unknown-domain');
  const {doc, st} = setup('fake');
  assert.equal(st.addComponent({type: 'res', position: {x: 4, y: 2}}), 'R1');
  assert.equal(st.addComponent({type: 'res', position: {x: 0, y: 0}}), 'R2');
  assert.equal(st.addComponent({type: 'node', position: {x: 0, y: 0}}), 'G1');
  assert.equal(doc.getComponent('R1').domainId, 'fake');
  assert.deepEqual(doc.getComponent('R1').params, {r: 1000, tol: '5%', n: 1, tag: '', on: true});
  assert.deepEqual(doc.ports('R1').map((p) => [p.id, p.position]), [['a', {x: 2, y: 2}], ['b', {x: 6, y: 2}]]);
  assert.equal(code(() => st.addComponent({type: 'ores'})), 'domain-mismatch');
  assert.equal(st.addComponent({type: 'probe'}), 'P1'); // interface components cross domains
  assert.ok(Object.isFrozen(doc.state) && Object.isFrozen(doc.state.components[0].position));
  assert.throws(() => { doc.state.components.push(1); }, TypeError);
  // ids are not reused after delete
  st.removeComponent('R2');
  assert.equal(st.addComponent({type: 'res'}), 'R3');
});

test('port transform: mirror then clockwise rotation', () => {
  const o = {x: 2, y: 1}, p = {x: 10, y: 10};
  assert.deepEqual(transformPoint(o, 0, false, p), {x: 12, y: 11});
  assert.deepEqual(transformPoint(o, 90, false, p), {x: 9, y: 12});
  assert.deepEqual(transformPoint(o, 180, false, p), {x: 8, y: 9});
  assert.deepEqual(transformPoint(o, 270, false, p), {x: 11, y: 8});
  assert.deepEqual(transformPoint(o, 0, true, p), {x: 8, y: 11});
  assert.equal(code(() => transformPoint(o, 45, false, p)), 'invalid-rotation');
  assert.ok(Object.is(transformPoint({x: 0, y: 0}, 180, false, {x: 0, y: 0}).x, 0));
});

test('port compatibility rules give explicit reasons', () => {
  const el = (domain) => ({kind: 'electrical', domain}), out = {kind: 'signal-out', domain: 'a'}, inn = {kind: 'signal-in', domain: 'b'};
  assert.deepEqual(checkPortCompatibility(el('x'), el('x')), {ok: true});
  assert.equal(checkPortCompatibility(el('x'), el('y')).code, 'domain-mismatch');
  assert.equal(checkPortCompatibility(el('x'), out).code, 'kind-mismatch');
  assert.equal(checkPortCompatibility(inn, el('x')).code, 'kind-mismatch');
  assert.deepEqual(checkPortCompatibility(out, inn), {ok: true});
  assert.deepEqual(checkPortCompatibility(inn, out), {ok: true});
  assert.equal(checkPortCompatibility(out, out).code, 'signal-direction');
  assert.equal(checkPortCompatibility(inn, inn).code, 'signal-direction');
  assert.match(checkPortCompatibility(inn, inn).reason, /entradas/);
});

test('connections through wires: rules, duplicates, drivers, junction nets', () => {
  const {doc, st} = setup();
  st.addComponent({type: 'res'}); st.addComponent({type: 'res'}); st.addComponent({type: 'ores'});
  st.addComponent({type: 'src'}); st.addComponent({type: 'src'}); st.addComponent({type: 'gain'}); st.addComponent({type: 'gain'});
  assert.equal(st.addWire({from: ep('R1', 'b'), to: ep('R2', 'a')}), 'W1');
  assert.equal(doc.checkConnection(ep('R1', 'a'), ep('Z1', 'a')).code, 'domain-mismatch');
  assert.equal(code(() => st.addWire({from: ep('R1', 'a'), to: ep('Z1', 'a')})), 'domain-mismatch');
  assert.equal(code(() => st.addWire({from: ep('R2', 'b'), to: ep('S1', 'out')})), 'kind-mismatch');
  assert.equal(code(() => st.addWire({from: ep('R1', 'b'), to: ep('R2', 'a')})), 'duplicate-wire');
  assert.equal(code(() => st.addWire({from: ep('R2', 'a'), to: ep('R1', 'b')})), 'duplicate-wire');
  assert.equal(code(() => st.addWire({from: ep('R1', 'a'), to: ep('R1', 'a')})), 'same-endpoint');
  assert.equal(code(() => st.addWire({from: ep('S1', 'out'), to: ep('S2', 'out')})), 'signal-direction');
  assert.equal(code(() => st.addWire({from: ep('K1', 'in'), to: ep('K2', 'in')})), 'signal-direction');
  st.addWire({from: ep('S1', 'out'), to: ep('K1', 'in')});
  st.addWire({from: ep('S1', 'out'), to: ep('K2', 'in')}); // fan-out allowed
  // second driver on an already driven input, via the net rule
  assert.equal(code(() => st.addWire({from: ep('S2', 'out'), to: ep('K1', 'in')})), 'multiple-drivers');
  // junction merges nets: an electrical port cannot join a signal junction
  const j = st.addJunction({position: {x: 5, y: 5}});
  st.addWire({from: {junctionId: j}, to: ep('K1', 'out')});
  assert.equal(code(() => st.addWire({from: {junctionId: j}, to: ep('R1', 'a')})), 'kind-mismatch');
  assert.equal(code(() => st.addWire({from: ep('R1', 'a'), to: ep('R9', 'a')})), 'unknown-component');
  assert.equal(code(() => st.addWire({from: ep('R1', 'zz'), to: ep('R2', 'b')})), 'unknown-port');
  assert.equal(code(() => st.addWire({from: {junctionId: 'J9'}, to: ep('R2', 'b')})), 'unknown-junction');
  assert.equal(code(() => st.addWire({from: {x: 1}, to: ep('R2', 'b')})), 'invalid-endpoint');
  assert.equal(code(() => st.addWire({from: {point: {x: 1.5, y: 0}}, to: ep('R2', 'b')})), 'invalid-point');
  assert.equal(code(() => st.addWire({from: ep('R1', 'a'), to: ep('R2', 'b'), vertices: [{x: 0, y: NaN}]})), 'invalid-point');
});

test('domain connectionRules veto', () => {
  const registry = createRegistry([{...fakePackage, connectionRules: (a, b) => a.id === 'a' && b.id === 'a' ? {ok: false, reason: 'a-a proibido'} : {ok: true}}]);
  const st = createCommandStack(createDocument({registry}));
  st.addComponent({type: 'res'}); st.addComponent({type: 'res'});
  assert.throws(() => st.addWire({from: ep('R1', 'a'), to: ep('R2', 'a')}), /proibido|domain-rule|Recusado/);
  assert.equal(st.doc.checkConnection(ep('R1', 'a'), ep('R2', 'a')).code, 'domain-rule');
  st.addWire({from: ep('R1', 'a'), to: ep('R2', 'b')});
});

test('nets derivation: grouping, junctions, free points, determinism', () => {
  const {doc, st} = setup();
  for (let i = 0; i < 3; i++) st.addComponent({type: 'res', position: {x: i * 10, y: 0}});
  st.addComponent({type: 'node'});
  const j = st.addJunction({position: {x: 3, y: 3}});
  st.addWire({from: ep('R1', 'b'), to: {junctionId: j}});
  st.addWire({from: {junctionId: j}, to: ep('R2', 'a')});
  st.addWire({from: {junctionId: j}, to: ep('R3', 'a')});
  st.addWire({from: ep('R3', 'b'), to: {point: {x: 99, y: 99}}});
  const nets = doc.nets();
  assert.equal(nets.length, 2);
  assert.deepEqual(nets[0].ports, [ep('R1', 'b'), ep('R2', 'a'), ep('R3', 'a')]);
  assert.deepEqual(nets[0].wires, ['W1', 'W2', 'W3']);
  assert.deepEqual(nets[0].junctions, [j]);
  assert.equal(nets[0].kind, 'electrical'); assert.equal(nets[0].domain, 'fake');
  assert.deepEqual(nets[1].ports, [ep('R3', 'b')]);       // free point end: still own net
  assert.equal(doc.netOf('R2', 'a').id, 'N1');
  assert.equal(doc.netOf('G1', 'p'), null);               // unconnected ports have no net
  assert.equal(doc.nets(), doc.nets());                    // memoized per state
  assert.deepEqual(fromJSON(doc.toJSON(), doc.registry).nets(), nets);
  // removing the junction removes its wires
  st.removeJunction(j);
  assert.equal(doc.nets().length, 1);
});

test('JSON round trip, versioning and explicit validation errors', () => {
  const {doc, st} = setup('fake');
  st.addComponent({type: 'res', position: {x: 2, y: 4}, rotation: 90, mirror: true, params: {r: 4700}});
  st.addComponent({type: 'res'}); st.addComponent({type: 'res'}); st.removeComponent('R3');
  st.addWire({from: ep('R1', 'a'), to: ep('R2', 'b'), vertices: [{x: 0, y: 5}]});
  const json = JSON.stringify(doc);
  const back = fromJSON(json, doc.registry);
  assert.deepEqual(back.state, doc.state);
  assert.equal(JSON.stringify(back), json);
  assert.equal(doc.toJSON().version, 4);
  assert.equal(doc.toJSON().format, 'eevl-editor-document');
  // counters survive: next id continues deterministically
  assert.equal(createCommandStack(back).addComponent({type: 'res'}), 'R4');
  const reg = doc.registry, base = () => JSON.parse(json);
  const bad = (mut) => { const d = base(); mut(d); return code(() => fromJSON(d, reg)); };
  assert.equal(code(() => fromJSON('{nope', reg)), 'invalid-json');
  assert.equal(code(() => fromJSON(5, reg)), 'invalid-document');
  assert.equal(code(() => fromJSON({}, reg)), 'invalid-document');
  assert.equal(bad((d) => { delete d.version; }), 'missing-version');
  assert.equal(bad((d) => { d.version = 5; }), 'unsupported-version');
  assert.equal(bad((d) => { d.components[0].type = 'zzz'; }), 'unknown-type');
  assert.equal(bad((d) => { d.components[1].id = 'R1'; }), 'duplicate-id');
  assert.equal(bad((d) => { d.components[0].id = 'R__x'; }), 'invalid-id');
  assert.equal(bad((d) => { d.components[0].rotation = 45; }), 'invalid-rotation');
  assert.equal(bad((d) => { d.components[0].position.x = 1.2; }), 'invalid-point');
  assert.equal(bad((d) => { d.components[0].params.r = -1; }), 'invalid-param');
  assert.equal(bad((d) => { d.components[0].params.extra = 1; }), 'invalid-param');
  assert.equal(bad((d) => { delete d.components[0].params.r; }), 'invalid-param');
  assert.equal(bad((d) => { d.components[0].domainId = 'other'; }), 'invalid-component');
  assert.equal(bad((d) => { d.components[0].mirror = 'yes'; }), 'invalid-component');
  assert.equal(bad((d) => { d.wires[0].from.portId = 'zz'; }), 'unknown-port');
  assert.equal(bad((d) => { d.wires[0].to = {componentId: 'R7', portId: 'a'}; }), 'unknown-component');
  assert.equal(bad((d) => { d.wires[0].vertices = [{x: 'a', y: 1}]; }), 'invalid-point');
  assert.equal(bad((d) => { d.wires[0].to = d.wires[0].from; }), 'invalid-wire');
  assert.equal(bad((d) => { d.domain = 'nope'; }), 'unknown-domain');
  assert.equal(bad((d) => { d.counters.wire = -1; }), 'invalid-document');
  assert.equal(bad((d) => { d.components = {}; }), 'invalid-document');
  assert.equal(bad((d) => { d.wires.push({...d.wires[0]}); }), 'invalid-wire');
  // prototype pollution attempt via params / counters
  assert.equal(bad((d) => { d.counters.component = JSON.parse('{"__proto__":1}'); }), 'invalid-document');
  assert.equal(bad((d) => { d.components[0].params = JSON.parse('{"__proto__":{"x":1}}'); }), 'invalid-param');
  assert.equal(({}).x, undefined);
  // illegal net in file (electrical across domains)
  const mixed = {format: 'eevl-editor-document', version: 1, domain: null, meta: {}, junctions: [], counters: {component: {}, wire: 0, junction: 0},
    components: [{id: 'R1', type: 'res', domainId: 'fake', position: {x: 0, y: 0}, rotation: 0, mirror: false, params: {r: 1, tol: '5%', n: 1, tag: '', on: true}},
      {id: 'Z1', type: 'ores', domainId: 'other', position: {x: 0, y: 0}, rotation: 0, mirror: false, params: {}}],
    wires: [{id: 'W1', from: ep('R1', 'a'), to: ep('Z1', 'a'), vertices: []}]};
  assert.equal(code(() => fromJSON(mixed, reg)), 'domain-mismatch');
  assert.equal(code(() => validateState(null, reg)), 'invalid-document');
});
