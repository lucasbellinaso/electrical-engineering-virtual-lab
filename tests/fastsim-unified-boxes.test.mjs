// tf / ss: ONE editor block each with `domain` = continuous | discrete. The engine still receives dtf / dss; old files with dtf / dss are migrated.
import test from 'node:test';
import assert from 'node:assert/strict';
import {fastsimDomain, normalizeComponent, FASTSIM_MODEL_TYPES, getSpec} from '../assets/js/editor/domains/fastsim.js';
import {createRegistry, migrateAliases} from '../assets/js/editor/document.js';

const T = fastsimDomain.types;

test('dtf and dss are no longer editor types: only tf and ss, with domain / Ts / offset', () => {
  assert.equal(T.dtf, undefined); assert.equal(T.dss, undefined);
  for (const id of ['tf', 'ss']) {
    assert.deepEqual(T[id].params.domain.options, ['continuous', 'discretized', 'discrete'], id);
    assert.equal(T[id].params.domain.default, 'continuous', id);
    assert.deepEqual(T[id].params.Ts.when, {domain: ['discretized', 'discrete']}, id);
    assert.deepEqual(T[id].params.offset.when, {domain: ['discretized', 'discrete']}, id);
  }
});

test('normalizeComponent: discrete -> dtf / dss (Ts, offset kept, domain dropped); continuous drops Ts / offset', () => {
  const d = normalizeComponent({id: 'G', type: 'tf', params: {domain: 'discrete', num: '[1]', den: '[1 -0.5]', Ts: '1e-3', offset: '0', cols: 4, rows: 2}});
  assert.equal(d.type, 'dtf'); assert.equal(d.params.Ts, '1e-3'); assert.equal('domain' in d.params, false);
  const s = normalizeComponent({id: 'S', type: 'ss', params: {domain: 'discrete', A: '[0.9]', B: '[1]', C: '[1]', D: '0', x0: '0', Ts: '2e-4'}});
  assert.equal(s.type, 'dss'); assert.equal(s.params.Ts, '2e-4');
  const c = normalizeComponent({id: 'C', type: 'tf', params: {domain: 'continuous', num: '[1]', den: '[1e-3 1]', Ts: '1e-4', offset: '0'}});
  assert.equal(c.type, 'tf'); assert.deepEqual(Object.keys(c.params).sort(), ['den', 'num']);
  assert.equal(normalizeComponent({id: 'C', type: 'tf', params: {num: '[1]', den: '[1 1]'}}).type, 'tf');   // old file: no domain = continuous
});

test('old dtf / dss files migrate to tf / ss with domain=discrete and keep their parameters', () => {
  const registry = createRegistry([fastsimDomain]);
  const data = {components: [{id: 'D1', type: 'dtf', params: {num: '[2]', den: '[1 -0.9]', Ts: '5e-4', offset: '0'}}, {id: 'D2', type: 'dss', params: {A: '[0.5]', B: '[1]', C: '[1]', D: '0', x0: '0', Ts: '1e-4'}}]};
  const out = migrateAliases(data, registry);
  assert.deepEqual(out.components.map((c) => c.type), ['tf', 'ss']);
  assert.equal(out.components[0].params.domain, 'discrete'); assert.equal(out.components[0].params.den, '[1 -0.9]'); assert.equal(out.components[0].params.Ts, '5e-4');
  assert.equal(normalizeComponent(out.components[0]).type, 'dtf');
});

test('engine descriptors: tf / ss are continuous only, dtf / dss keep Ts and offset', () => {
  assert.deepEqual(Object.keys(FASTSIM_MODEL_TYPES.tf.params), ['num', 'den', 'cols', 'rows']);
  assert.ok('Ts' in FASTSIM_MODEL_TYPES.dtf.params && 'offset' in FASTSIM_MODEL_TYPES.dss.params);
  assert.equal(getSpec('dtf', {}).W, 80);
});

test('simulation: tf / ss with domain=discrete behave as dtf / dss; no domain = continuous (old files)', async () => {
  const {runModel} = await import('../assets/js/fastsim/runner.js');
  const {writeFileSync, mkdtempSync, rmSync} = await import('node:fs');
  const {tmpdir} = await import('node:os'); const {join} = await import('node:path'); const {pathToFileURL} = await import('node:url');
  const dir = mkdtempSync(join(tmpdir(), 'eevl-ub-')); let seq = 0;
  const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
  try {
    const C = (id, type, ports, params = {}) => ({id, type, ports, params});
    const run = (comps) => runModel({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: comps}, simulation: {tStop: 1e-3, dt: 1e-5, decimation: 1}}, {}, {loader});
    const src = [C('R', 'ramp', {y: 'u'}, {slope: 1000})];
    const P = (s) => C('P' + s, 'probe', {u: s}, {name: s});
    const a = await run([...src, C('F', 'dtf', {u: 'u', y: 'y'}, {num: '[1]', den: '[1 0]', Ts: 4e-5}), P('y')]);
    const b = await run([...src, C('F', 'tf', {u: 'u', y: 'y'}, {domain: 'discrete', num: '[1]', den: '[1 0]', Ts: 4e-5}), P('y')]);
    assert.ok(a.signals.y.length > 5); assert.deepEqual(b.signals.y, a.signals.y); assert.deepEqual(b.rates.y, {Ts: 4e-5, offset: 0});
    const c = await run([...src, C('F', 'tf', {u: 'u', y: 'y'}, {num: '[1]', den: '[1e-4 1]'}), P('y')]);
    assert.equal(c.signals.y.length, c.t.length);   // continuous: on the common grid
    assert.equal(c.rates?.y, undefined);
    const d = await run([...src, C('F', 'dss', {u: 'u', y: 'y'}, {A: '[0]', B: '[1]', C: '[1]', D: '0', x0: '0', Ts: 4e-5}), P('y')]);
    const e = await run([...src, C('F', 'ss', {u: 'u', y: 'y'}, {domain: 'discrete', A: '[0]', B: '[1]', C: '[1]', D: '0', x0: '0', Ts: 4e-5}), P('y')]);
    assert.ok(d.signals.y.length > 5); assert.deepEqual(e.signals.y, d.signals.y);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

test('text model with dtf / dss opens in the editor as tf / ss with domain=discrete', async () => {
  const {buildDiagram} = await import('../assets/js/fastsim/netlist-diagram.js');
  const model = {format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: [
    {id: 'R', type: 'ramp', ports: {y: 'u'}, params: {slope: 1}},
    {id: 'F', type: 'dtf', ports: {u: 'u', y: 'y'}, params: {num: '[1]', den: '[1 -0.5]', Ts: 1e-4}},
    {id: 'G', type: 'tf', ports: {u: 'y', y: 'z'}, params: {num: '[1]', den: '[1 1]'}},
    {id: 'P', type: 'probe', ports: {u: 'z'}, params: {name: 'z'}}]}, simulation: {tStop: 1e-3, dt: 1e-5}};
  const doc = buildDiagram({model});
  const comps = doc.diagram.components.filter((c) => c.id === 'F' || c.id === 'G');
  const byId = Object.fromEntries(comps.map((c) => [c.id, c]));
  assert.equal(byId.F.type, 'tf'); assert.equal(byId.F.params.domain, 'discrete'); assert.equal(byId.F.params.den, '[1 -0.5]');
  assert.equal(byId.G.type, 'tf'); assert.equal(byId.G.params.domain, 'continuous');
});
