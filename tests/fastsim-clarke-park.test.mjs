// Clarke / Park block: the six transforms, both scalings, axis conventions and the change of transform.
import test from 'node:test';
import assert from 'node:assert/strict';
import {BLOCKS} from '../assets/js/fastsim/blocks.js';
import {FASTSIM_CATEGORIES, fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {createDocument, createRegistry} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';

const TYPES = ['abc2ab', 'ab2abc', 'abc2dq', 'dq2abc', 'ab2dq', 'dq2ab'];
const DEF = {scaling: 'amplitude', zeroseq: 'no', refaxis: 'd', qaxis: 'lead'};
function run(type, x, theta = 0, p = {}) {
  const b = BLOCKS[type], par = {...DEF, ...p}, width = b.widths(par, [x.length], {id: 'T'})[0], y = new Float64Array(width);
  b.output(b.init(par), [Float64Array.from(x), Float64Array.of(theta)], [y]);
  return [...y];
}
const near = (a, b, msg) => { assert.equal(a.length, b.length, msg); a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, `${msg}: ${a} != ${b}`)); };
const balanced = (th, A = 10) => [0, -1, 1].map((k) => A * Math.cos(th + k * 2 * Math.PI / 3));

test('balanced set: dq is (A, 0) with d on phase a, and follows the axis options', () => {
  const th = 0.7;
  near(run('abc2dq', balanced(th), th), [10, 0], 'default');
  near(run('abc2dq', balanced(th), th, {refaxis: 'q'}), [0, 10], 'q on phase a');
  near(run('abc2dq', balanced(th + 0.3), th), [10 * Math.cos(0.3), 10 * Math.sin(0.3)], 'q leads');
  near(run('abc2dq', balanced(th + 0.3), th, {qaxis: 'lag'}), [10 * Math.cos(0.3), -10 * Math.sin(0.3)], 'q lags');
  near(run('abc2ab', balanced(th)), [10 * Math.cos(th), 10 * Math.sin(th)], 'alpha beta');
});

test('every option round-trips, and abc -> dq equals Clarke followed by Park', () => {
  const x = [3, -1, 2.5], th = 1.1;
  for (const scaling of ['amplitude', 'power']) for (const refaxis of ['d', 'q']) for (const qaxis of ['lead', 'lag']) {
    const p = {scaling, refaxis, qaxis, zeroseq: 'yes'}, m = JSON.stringify(p);
    near(run('dq2abc', run('abc2dq', x, th, p), th, p), x, m);
    near(run('ab2abc', run('abc2ab', x, 0, p), 0, p), x, m);
    near(run('abc2dq', x, th, p), run('ab2dq', run('abc2ab', x, 0, p), th, p), m);
    near(run('dq2ab', run('ab2dq', [1, 2, 3], th, p), th, p), [1, 2, 3], m);
  }
});

test('power invariant keeps the power', () => {
  const v = [3, -1, 2.5], i = [0.5, 2, -4], p = {scaling: 'power', zeroseq: 'yes'}, dot = (a, b) => a.reduce((s, x, k) => s + x * b[k], 0);
  assert.ok(Math.abs(dot(run('abc2ab', v, 0, p), run('abc2ab', i, 0, p)) - dot(v, i)) < 1e-9);
});

test('one item in the palette; changing the transform keeps input, angle and output wires', () => {
  const types = FASTSIM_CATEGORIES.flatMap((c) => c.types);
  assert.deepEqual(TYPES.filter((t) => types.includes(t)), ['abc2dq']);
  const registry = createRegistry([fastsimDomain]), doc = createDocument({registry}), stack = createCommandStack(doc);
  stack.transaction('x', (s) => {
    s.addComponent({type: 'constant', position: {x: 0, y: 0}, rotation: 0, mirror: false});
    s.addComponent({type: 'abc2dq', position: {x: 200, y: 0}, rotation: 0, mirror: false});
  });
  const [src, cp] = doc.state.components.map((c) => c.id);
  stack.transaction('w', (s) => s.addWire({from: {componentId: src, portId: 'y'}, to: {componentId: cp, portId: 'theta'}}));
  for (const type of ['dq2abc', 'ab2dq', 'dq2ab', 'abc2dq']) {
    stack.convertComponentType(cp, type);
    assert.deepEqual(doc.state.wires.map((w) => w.to.portId), ['theta'], type);
  }
});
