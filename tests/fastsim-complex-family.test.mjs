// Complex functions: one palette item (real->complex, complex->real, magnitude and angle, absolute value).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {FASTSIM_CATEGORIES, fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {createDocument, createRegistry} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {runModel} from '../assets/js/fastsim/runner.js';

const KINDS = ['real2complex', 'complex2real', 'abs_angle', 'absval'];
const dir = mkdtempSync(join(tmpdir(), 'eevl-fscx-'));
let seq = 0;
const loader = (code) => { const file = join(dir, `m${seq++}.mjs`); writeFileSync(file, code); return import(pathToFileURL(file).href); };
test.after(() => rmSync(dir, {recursive: true, force: true}));
const C = (id, type, ports, params = {}) => ({id, type, ports, params});

test('one item in the palette; the four functions are its topologies', () => {
  const types = FASTSIM_CATEGORIES.flatMap((c) => c.types);
  assert.deepEqual(KINDS.filter((t) => types.includes(t)), ['real2complex']);
  assert.deepEqual(fastsimDomain.types.real2complex.variants.options.map((o) => o.type), KINDS);
});

test('absolute value takes a complex input only', async () => {
  const model = (components) => ({format: 'eevl-fastsim-model', version: 1, netlist: {components}, simulation: {tStop: 1e-3, dt: 1e-4}});
  const res = await runModel(model([
    C('a', 'constant', {y: 're'}, {value: '-3'}), C('b', 'constant', {y: 'im'}, {value: '4'}), C('z', 'real2complex', {re: 're', im: 'im', z: 'z'}),
    C('c', 'absval', {u: 'z', y: 'yz'}), C('q', 'probe', {u: 'yz'}, {name: 'complex'}),
  ]), {}, {loader});
  assert.equal(res.signals.complex.at(-1), 5);
  await assert.rejects(async () => runModel(model([C('a', 'constant', {y: 're'}, {value: '-3'}), C('r', 'absval', {u: 're', y: 'ya'}), C('p', 'probe', {u: 'ya'}, {name: 'real'})]), {}, {loader}), /entrada complexa/);
});

test('changing the function keeps the wires by position', () => {
  const registry = createRegistry([fastsimDomain]), doc = createDocument({registry}), stack = createCommandStack(doc);
  stack.transaction('x', (s) => {
    s.addComponent({type: 'constant', position: {x: 0, y: 0}, rotation: 0, mirror: false});
    s.addComponent({type: 'abs_angle', position: {x: 200, y: 0}, rotation: 0, mirror: false});
  });
  const [src, cx] = doc.state.components.map((c) => c.id);
  stack.transaction('w', (s) => s.addWire({from: {componentId: src, portId: 'y'}, to: {componentId: cx, portId: 'z'}}));
  for (const [type, pin] of [['absval', 'u'], ['complex2real', 'z'], ['real2complex', 're'], ['abs_angle', 'z']]) {
    stack.convertComponentType(cx, type);
    assert.deepEqual(doc.state.wires.map((w) => w.to.portId), [pin], type);
  }
});
