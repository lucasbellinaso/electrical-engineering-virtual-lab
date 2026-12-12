// Port counts as parameters (docs/FAST-SIM.md section 4): sum.signs, product.n, mux/demux.n, script.nin/nout; old per-count types are aliases.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { toNetlist, validateModel, portSpecs } from '../assets/js/fastsim/model.js';
import { createRegistry, createDocument, fromJSON, componentPorts } from '../assets/js/editor/document.js';
import { createCommandStack } from '../assets/js/editor/commands.js';
import { fastsimDomain, FASTSIM_ALIASES, FASTSIM_CATEGORIES, getSpec, normalizeComponent, normalizeDiagram } from '../assets/js/editor/domains/fastsim.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fscp-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
test.after(() => rmSync(dir, { recursive: true, force: true }));
const registry = createRegistry([fastsimDomain]);
const ids = (type, params) => componentPorts(registry, { type, params: { ...Object.fromEntries(Object.entries(registry.getType(type).params).map(([k, s]) => [k, s.default])), ...params } }).map((p) => p.id);
const ep = (componentId, portId) => ({ componentId, portId });

test('palette: one entry per counted block; the old names are hidden aliases', () => {
  const all = FASTSIM_CATEGORIES.flatMap((c) => c.types);
  for (const t of ['sum', 'product', 'mux', 'demux', 'script']) assert.equal(all.filter((x) => x === t).length, 1, t);
  for (const t of ['sum3', 'sum4', 'mux3', 'mux4', 'mux6', 'demux3', 'demux4', 'demux6', 'script1', 'script3', 'script4', 'script6']) {
    assert.ok(!all.includes(t) && !registry.hasType(t), t);
    assert.ok(registry.resolveAlias(t), t);
  }
});

test('ports follow the parameters', () => {
  assert.deepEqual(ids('sum', {}), ['u1', 'u2', 'y']);
  assert.deepEqual(ids('sum', { signs: '+-+' }), ['u1', 'u2', 'u3', 'y']);
  assert.deepEqual(ids('product', { n: 3 }), ['u1', 'u2', 'u3', 'y']);
  assert.deepEqual(ids('mux', { n: 4 }), ['u1', 'u2', 'u3', 'u4', 'y']);
  assert.deepEqual(ids('demux', { n: 3 }), ['u', 'y1', 'y2', 'y3']);
  assert.deepEqual(ids('script', { nin: 3, nout: 1 }), ['u1', 'u2', 'u3', 'y1']);
  assert.ok(getSpec('mux', { n: 6 }).H > getSpec('mux', { n: 2 }).H);                 // the block grows with its ports
  assert.deepEqual(getSpec('script', { nin: 2, nout: 5 }).ports.length, 7);
  // the simulator's own port list agrees with the editor's
  for (const [t, p] of [['sum', { signs: '+--' }], ['product', { n: 3 }], ['mux', { n: 4 }], ['demux', { n: 3 }], ['script', { nin: 3, nout: 2 }]]) assert.deepEqual(portSpecs(t, p).map((x) => x.id), ids(t, p), t);
});

test('editor: changing the count in the inspector path (setParam) adds / removes ports and wires, undo restores', () => {
  const doc = createDocument({ domain: 'fastsim', registry }), st = createCommandStack(doc);
  const s = st.addComponent({ type: 'sum', params: { signs: '+-' } }), k = st.addComponent({ type: 'constant', position: { x: -120, y: 40 } });
  const k3 = st.addComponent({ type: 'constant', position: { x: -120, y: 100 } });
  st.setParam(s, 'signs', '+-+');
  assert.deepEqual(doc.ports(s).map((p) => p.id), ['u1', 'u2', 'u3', 'y']);
  st.addWire({ from: ep(k3, 'y'), to: ep(s, 'u3') });
  st.addWire({ from: ep(k, 'y'), to: ep(s, 'u1') });
  const state = doc.state;
  st.setParam(s, 'signs', '+-');
  assert.equal(doc.state.wires.length, 1);
  st.undo(); assert.equal(doc.state, state);
  assert.throws(() => st.setParam(s, 'signs', '+*'), (e) => e.code === 'invalid-param');
  assert.throws(() => st.setParam(st.addComponent({ type: 'mux' }), 'n', 17), (e) => e.code === 'invalid-param');
});

test('old files: sum3 / mux4 / demux3 / script3 / script1 open as the base type with the matching params and the same wires', () => {
  const comp = (id, type, params, y) => ({ id, type, domainId: 'fastsim', position: { x: 0, y }, rotation: 0, mirror: false, params });
  const old = { format: 'eevl-editor-document', version: 4, domain: 'fastsim', meta: {}, counters: { component: {}, wire: 1, junction: 0 }, junctions: [],
    components: [comp('S1', 'sum3', { signs: '+-+' }, 0), comp('X1', 'mux4', {}, 200), comp('D1', 'demux3', {}, 400), comp('C1', 'script3', { fn: 'f', Ts: '0', state: '' }, 600), comp('C2', 'script1', { fn: 'g', Ts: '0', state: '' }, 800), comp('P1', 'script', { fn: 'h', Ts: '0', state: '' }, 1000),
      { ...comp('K1', 'constant', { value: '1' }, 40), position: { x: -80, y: -20 } }],
    wires: [{ id: 'W1', from: ep('K1', 'y'), to: ep('S1', 'u3'), vertices: [] }] };
  const doc = fromJSON(old, registry);
  const by = (id) => doc.getComponent(id);
  assert.deepEqual([by('S1').type, by('S1').params.signs], ['sum', '+-+']);
  assert.deepEqual([by('X1').type, by('X1').params.n], ['mux', 4]);
  assert.deepEqual([by('D1').type, by('D1').params.n], ['demux', 3]);
  assert.deepEqual([by('C1').type, by('C1').params.nin, by('C1').params.nout], ['script', 3, 3]);
  assert.deepEqual([by('C2').params.nin, by('C2').params.nout], [1, 1]);
  assert.deepEqual([by('P1').params.nin, by('P1').params.nout], [2, 2]);          // plain `script` was 2 -> 2: the default
  assert.equal(doc.state.wires[0].to.portId, 'u3');
  assert.ok(doc.toJSON().components.every((c) => registry.hasType(c.type)));
  // normalization is trivial for count types
  for (const c of doc.state.components) assert.deepEqual(normalizeComponent(c), { ...c });
  assert.deepEqual(normalizeDiagram({ components: [by('X1')] }).components[0], { ...by('X1') });
  assert.deepEqual(FASTSIM_ALIASES.mux4, { type: 'mux', params: { n: 4 } });
  assert.deepEqual(normalizeComponent({ id: 'a', type: 'port_in', params: { name: 'x' } }).params, { name: 'x', portKind: 'in' });
  const nl = toNetlist({ diagram: old });
  assert.equal(nl.components.find((c) => c.id === 'X1').type, 'mux');
});

test('simulation: sum with three signs, n-ary product, mux n=3', async () => {
  const C = (id, type, ports, params = {}) => ({ id, type, ports, params });
  const m = { format: 'eevl-fastsim-model', version: 1, name: 't', simulation: { tStop: 0.02, dt: 0.01, decimation: 1 }, netlist: { components: [
    C('A', 'constant', { y: 'a' }, { value: 2 }), C('B', 'constant', { y: 'b' }, { value: 3 }), C('K', 'constant', { y: 'c' }, { value: 4 }),
    C('S', 'sum', { u1: 'a', u2: 'b', u3: 'c', y: 's' }, { signs: '+-+' }), C('P', 'product', { u1: 'a', u2: 'b', u3: 'c', y: 'p' }, { n: 3 }),
    C('M', 'mux', { u1: 'a', u2: 'b', u3: 'c', y: 'm' }, { n: 3 }),
    C('P1', 'probe', { u: 's' }, { name: 's' }), C('P2', 'probe', { u: 'p' }, { name: 'p' }), C('P3', 'probe', { u: 'm' }, { name: 'm' })] } };
  assert.ok(validateModel(m).ok, validateModel(m).errors.join(';'));
  const r = await runModel(m, {}, { loader });
  assert.equal(r.signals.s[0], 3); assert.equal(r.signals.p[0], 24);
  assert.deepEqual([0, 1, 2].map((i) => r.signals.m[i][0]), [2, 3, 4]);
});
