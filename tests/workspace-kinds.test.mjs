import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runModel} from '../assets/js/fastsim/runner.js';
import {workspaceRows, summarizeSignals, isAutoSignal} from '../assets/js/fastsim/workspace-summary.js';
import {sortByKind, countKinds, createKindFilter, WORKSPACE_KINDS, DEFAULT_HIDDEN_KINDS} from '../assets/js/ui/workspace-filter.js';
import {measureRows} from '../experiments/circuit-editor/workspace-view.js';
import {makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'ws-kinds-'));
test.after(() => rmSync(dir, {recursive: true, force: true}));

test('a Fast Sim run types its variables: constant, parameter, initial, final; signals are measures', async () => {
  const model = {format: 'eevl-fastsim-model', version: 1, name: 'm', constants: {C0: 5}, parameters: {Kp: {value: 2}}, states: {},
    scripts: {init: 'a = Kp*C0;', functions: '', post: 'b = a + 1; y2 = 2*y;'}, simulation: {tStop: 1e-3, dt: 1e-4},
    netlist: {components: [{id: 's', type: 'constant', params: {value: 'Kp'}, ports: {y: 'y'}}, {id: 'p', type: 'probe', params: {name: 'y'}, ports: {u: 'y'}}]}};
  const r = await runModel(model, {}, {loader: makeLoader(dir)});
  const rows = workspaceRows({initVars: r.initVars, postVars: r.postVars, constants: model.constants, parameters: model.parameters});
  assert.deepEqual(Object.fromEntries(rows.map((x) => [x.name, x.group])), {C0: 'constant', Kp: 'parameter', a: 'init', b: 'final', y2: 'final'});
  assert.equal(summarizeSignals(r.t, r.signals)[0].kind, 'signal');   // the panel types signals as measures
});

test('rows are ordered and counted by type', () => {
  const rows = [{group: 'measure'}, {group: 'final'}, {group: 'parameter'}, {group: 'init'}, {group: 'constant'}, {group: 'init'}];
  assert.deepEqual(sortByKind(rows).map((r) => r.group), ['parameter', 'constant', 'init', 'init', 'final', 'measure']);
  assert.equal(countKinds(rows).init, 2);
});

test('.meas values become Workspace rows, one value per .step', () => {
  assert.deepEqual(measureRows([[{name: 'vmax', value: 2}]], String), [{name: 'vmax', values: ['2'], size: '1×1', cls: 'double', meas: true}]);
  assert.deepEqual(measureRows([[{name: 'm', value: 1}], [{name: 'm', error: 'meas-signal'}]], String)[0].values, ['[1 —]']);
});

test('Fast Sim: constants and parameters of submodel instances are listed as `instance/name`, with the value the parent gave', async () => {
  const sub = {format: 'eevl-fastsim-model', version: 1, name: 'sub', constants: {fsw: 1000}, parameters: {L: {value: 1e-3}}, states: {}, scripts: {init: 'k = 3;', functions: '', post: ''},
    netlist: {components: [{id: 'in', type: 'port', params: {name: 'u', portKind: 'in'}, ports: {y: 'u'}}, {id: 'g', type: 'gain', params: {k: 'L'}, ports: {u: 'u', y: 'y'}}, {id: 'out', type: 'port', params: {name: 'y', portKind: 'out'}, ports: {u: 'y'}}]}};
  const model = {format: 'eevl-fastsim-model', version: 1, name: 'm', constants: {}, parameters: {Vin: {value: 4}}, states: {}, scripts: {init: '', functions: '', post: ''}, simulation: {tStop: 1e-3, dt: 1e-4}, submodels: {sub},
    netlist: {components: [{id: 's', type: 'constant', params: {value: 'Vin'}, ports: {y: 'a'}}, {id: 'b1', type: 'sub', params: {L: '2*Vin'}, ports: {u: 'a', y: 'o'}}, {id: 'b2', type: 'sub', params: {}, ports: {u: 'a', y: 'o2'}}, {id: 'p', type: 'probe', params: {name: 'o'}, ports: {u: 'o'}}]}};
  const r = await runModel(model, {}, {loader: makeLoader(mkdtempSync(join(tmpdir(), 'ws-kinds-sub-')))});
  const rows = Object.fromEntries(workspaceRows({initVars: r.initVars, postVars: r.postVars, constants: model.constants, parameters: model.parameters, instances: r.instances}).map((x) => [x.name, [x.group, x.value]]));
  assert.deepEqual(rows, {Vin: ['parameter', 4], 'b1/fsw': ['constant', 1000], 'b1/L': ['parameter', 8], 'b2/fsw': ['constant', 1000], 'b2/L': ['parameter', 1e-3]});
});

test('signals recorded by the simulator on its own (machines) are typed automatic and start hidden', () => {
  for (const n of ['M1.w', 'M1.Te', 'PM.theta', 'M2.Pfe', 'X1/M1.w']) assert.equal(isAutoSignal(n), true, n);
  for (const n of ['VM1', 'iload', 'Q1.Ploss', 'Q1.Tj', 'V_R1', 'analysis_VM1_mean', 'w', 'wref']) assert.equal(isAutoSignal(n), false, n);
  assert.ok(WORKSPACE_KINDS.includes('auto') && DEFAULT_HIDDEN_KINDS.includes('auto'));
  assert.deepEqual(sortByKind([{group: 'auto'}, {group: 'measure'}, {group: 'init'}]).map((r) => r.group), ['init', 'measure', 'auto']);
});

test('the filter starts with the default-hidden types off and remembers when the person turns one on', () => {
  const store = new Map(), host = () => { const els = []; const mkEl = (tag) => { const e = {tag, children: [], listeners: {}, attrs: {}, append(...c) { this.children.push(...c); }, addEventListener(t, fn) { this.listeners[t] = fn; }, setAttribute(k, v) { this.attrs[k] = v; }}; return e; };
    return {ownerDocument: {createElement: mkEl}, append(...c) { els.push(...c); }, setAttribute() {}, els}; };
  globalThis.localStorage = {getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v)};
  try {
    const mount = () => { const h = host(); const f = createKindFilter({host: h, kinds: WORKSPACE_KINDS, tr: (k) => k, storageKey: 'k', defaultHidden: DEFAULT_HIDDEN_KINDS}); return {h, f}; };
    let {h, f} = mount();
    assert.equal(f.shows('measure'), true); assert.equal(f.shows('auto'), false);
    const box = h.els[WORKSPACE_KINDS.indexOf('auto')].children[0];
    box.checked = true; box.listeners.change();   // the person shows the automatic signals
    assert.deepEqual(JSON.parse(store.get('k')), ['+auto']);
    ({f} = mount());
    assert.equal(f.shows('auto'), true);
  } finally { delete globalThis.localStorage; }
});
