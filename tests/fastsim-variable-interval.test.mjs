import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCKS } from '../assets/js/fastsim/blocks.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-11, `${a} != ${b}`);
const ctx = { id: 'x', inW: [1], outW: [1], dt: 1, prevDt: 1, variable: true, k: 0 };
const arr = (x) => new Float64Array([x]);

test('continuous integrators use the duration belonging to each side of a step', () => {
  for (const method of ['euler', 'tustin', 'predictive']) {
    const b = BLOCKS.integrator, c = { ...ctx }, s = b.init({ method }, c), y = arr(0);
    b.output(s, [arr(2)], [y], c); b.update(s, [arr(2)], c);
    c.k++; c.prevDt = 1; c.dt = 0.25;
    b.output(s, [arr(2)], [y], c); near(y[0], 2); b.update(s, [arr(2)], c);
    c.k++; c.prevDt = 0.25; c.dt = 0.5;
    b.output(s, [arr(2)], [y], c); near(y[0], 2.5);
  }
});

test('rate limit uses elapsed interval', () => {
  const b = BLOCKS.rate_limiter, c = { ...ctx }, s = b.init({ rising: 2, falling: -1 }, c), y = arr(0);
  b.output(s, [arr(10)], [y], c); b.update(s);
  c.k++; c.prevDt = 0.25; b.output(s, [arr(10)], [y], c); near(y[0], 0.5);
});

test('continuous transfer function and state space use exact ZOH per interval', () => {
  const cases = [
    ['tf', { num: [1], den: [1, 1] }],
    ['ss', { A: [[-1]], B: [[1]], C: [[1]], D: [[0]] }],
  ];
  for (const [type, p] of cases) {
    const b = BLOCKS[type], c = { ...ctx }, s = b.init(p, c), y = arr(0);
    for (const dt of [0.2, 0.7, 0.2]) { c.dt = dt; b.update(s, [arr(1)], c); }
    b.output(s, [arr(1)], [y], c); near(y[0], 1 - Math.exp(-1.1));
  }
});
