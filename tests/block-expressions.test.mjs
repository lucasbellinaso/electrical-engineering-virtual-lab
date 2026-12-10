import test from 'node:test';
import assert from 'node:assert/strict';
import {compileBlock, BLOCK_KINDS, MATH_FUNCTIONS} from '../assets/js/circuits/block-expressions.js';
import {parseBehavioralExpression as parse} from '../assets/js/circuits/behavioral-expression.js';

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} != ${b}`);
const throwsAs = (fn, Ctor, pattern) => assert.throws(fn, err => err instanceof Ctor && pattern.test(err.message), `expected ${Ctor.name} ${pattern}`);

/** Compile, parse with the real parser, check its node list, and evaluate at the given node voltages. */
function evaluateBlock(kind, inputs, params, values) {
  const expression = compileBlock(kind, {inputs, params});
  const parsed = parse(expression);
  const expected = [...new Set(inputs.map(n => n.toLowerCase()).filter(n => n !== '0'))].sort();
  assert.deepEqual([...parsed.nodes].sort(), expected);
  return parsed.evaluate(name => values[name]);
}

const value = (kind, inputs, params, values) => evaluateBlock(kind, inputs, params, values).value;
const names = (prefix, count) => Array.from({length: count}, (_, i) => `${prefix}${i}`);

test('block catalogue: only the blocks that do not need LAPLACE, with units and bounds', () => {
  const kinds = BLOCK_KINDS.map(b => b.kind);
  assert.deepEqual(kinds, ['gain', 'sum', 'product', 'divide', 'min', 'max', 'mathFunction', 'limiter', 'table',
    'comparator', 'not', 'and', 'nand', 'or', 'nor', 'xor', 'xnor']);
  for (const kind of ['integrator', 'derivative', 'transfer', 'laplace']) assert.ok(!kinds.includes(kind));
  assert.ok(Object.isFrozen(BLOCK_KINDS) && Object.isFrozen(MATH_FUNCTIONS));
  const sum = BLOCK_KINDS.find(b => b.kind === 'sum');
  assert.deepEqual([sum.inputs.min, sum.inputs.max], [2, 16]);
  assert.equal(BLOCK_KINDS.find(b => b.kind === 'not').inputs.min, 1);
  assert.equal(BLOCK_KINDS.find(b => b.kind === 'comparator').params.threshold.default, 0);
  for (const block of BLOCK_KINDS) for (const p of Object.values(block.params)) assert.equal(typeof p.unit, 'string');
});

test('gain: V = k * v(in), with derivative k', () => {
  near(value('gain', ['in'], {k: -2.5}, {in: 0.4}), -1);
  near(value('gain', ['in'], undefined, {in: 0.4}), 0.4);
  const r = evaluateBlock('gain', ['in'], {k: 3}, {in: 2});
  near(r.value, 6); near(r.derivatives.get('in'), 3);
});

test('sum: signed N-input sum matches the sign string at several points', () => {
  const points = [[3, 1, 2], [-1.5, 0.25, 4], [0, 0, 0], [1e-3, -2e3, 7]];
  for (const [a, b, c] of points) {
    near(value('sum', ['a', 'b', 'c'], {signs: '+-+'}, {a, b, c}), a - b + c);
    near(value('sum', ['a', 'b', 'c'], undefined, {a, b, c}), a + b + c);
    near(value('sum', ['a', 'b', 'c'], {signs: '-++'}, {a, b, c}), -a + b + c);
  }
  const many = names('n', 16), values = Object.fromEntries(many.map((n, i) => [n, i + 0.5]));
  near(value('sum', many, {signs: '+-'.repeat(8)}, values), Array.from({length: 16}, (_, i) => (i % 2 ? -1 : 1) * (i + 0.5)).reduce((s, x) => s + x, 0));
});

test('product: N-input product, including zero and negative factors', () => {
  near(value('product', ['a', 'b', 'c'], undefined, {a: 2, b: -3, c: 0.5}), -3);
  near(value('product', ['a', 'b'], undefined, {a: 0, b: 1e6}), 0);
  const many = names('p', 16), values = Object.fromEntries(many.map(n => [n, 1.1]));
  near(value('product', many, undefined, values), 1.1 ** 16, 1e-12);
});

test('divide with zeroPolicy error: N/D, and division by zero fails in evaluation', () => {
  near(value('divide', ['n', 'd'], undefined, {n: 6, d: 3}), 2);
  near(value('divide', ['n', 'd'], {zeroPolicy: 'error'}, {n: -1, d: 0.25}), -4);
  assert.throws(() => value('divide', ['n', 'd'], undefined, {n: 1, d: 0}), /Division by zero/);
});

test('divide with zeroPolicy clamp: Dq = D for |D| >= eps, else +eps (D >= 0, sgn(0)=+1) or -eps', () => {
  const p = {zeroPolicy: 'clamp', eps: 1e-3};
  const cases = [
    [0.5, 4], [-0.5, -4], [2e-3, 1000], [0.001, 2000], [-0.001, -2000],
    [0, 2000], [-0, 2000], [5e-4, 2000], [-5e-4, -2000], [-1e-12, -2000],
  ];
  for (const [d, expected] of cases) near(value('divide', ['n', 'd'], p, {n: 2, d}), expected);
  const inside = evaluateBlock('divide', ['n', 'd'], p, {n: 2, d: 0});
  assert.equal(inside.derivatives.get('d') ?? 0, 0);
  const outside = evaluateBlock('divide', ['n', 'd'], p, {n: 2, d: 0.5});
  near(outside.derivatives.get('d'), -8);
  near(outside.derivatives.get('n'), 2);
  throwsAs(() => compileBlock('divide', {inputs: ['n', 'd'], params: {zeroPolicy: 'clamp'}}), TypeError, /eps is required/);
  throwsAs(() => compileBlock('divide', {inputs: ['n', 'd'], params: {zeroPolicy: 'clamp', eps: 0}}), RangeError, /greater than zero/);
  throwsAs(() => compileBlock('divide', {inputs: ['n', 'd'], params: {zeroPolicy: 'clamp', eps: -1e-3}}), RangeError, /greater than zero/);
  throwsAs(() => compileBlock('divide', {inputs: ['n', 'd'], params: {zeroPolicy: 'ignore'}}), RangeError, /zeroPolicy/);
  throwsAs(() => compileBlock('divide', {inputs: ['n', 'd'], params: {eps: 1e-3}}), TypeError, /applies only/);
});

test('min and max over 2..16 inputs match Math.min/Math.max, including ties and negatives', () => {
  let seed = 12345;
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648 * 20 - 10;
  for (const count of [2, 3, 4, 5, 7, 8, 11, 16]) {
    for (let trial = 0; trial < 4; trial++) {
      const list = names('x', count);
      const values = Object.fromEntries(list.map(n => [n, trial === 0 ? 1.5 : rand()]));
      const xs = list.map(n => values[n]);
      near(value('min', list, undefined, values), Math.min(...xs), 0);
      near(value('max', list, undefined, values), Math.max(...xs), 0);
    }
  }
  const tie = {a: 2, b: 2, c: 2};
  near(value('min', ['a', 'b', 'c'], undefined, tie), 2, 0);
  const derivative = evaluateBlock('min', ['a', 'b'], undefined, {a: -1, b: 4});
  near(derivative.value, -1); near(derivative.derivatives.get('a'), 1); near(derivative.derivatives.get('b'), 0);
  throwsAs(() => compileBlock('min', {inputs: ['a']}), RangeError, /2 to 16/);
  throwsAs(() => compileBlock('max', {inputs: names('x', 17)}), RangeError, /2 to 16/);
});

test('min and max with long node names fail clearly instead of exceeding the parser limit', () => {
  const long = Array.from({length: 16}, (_, i) => `node_name_with_long_suffix_${i}`);
  throwsAs(() => compileBlock('min', {inputs: long}), RangeError, /characters; the limit is 4096/);
  assert.ok(compileBlock('min', {inputs: names('n', 16)}).length <= 4096);
});

test('mathFunction: only listed functions, fixed arity, name and argument order preserved', () => {
  for (const [fn, arity] of Object.entries(MATH_FUNCTIONS)) {
    const inputs = names('a', arity);
    const expression = compileBlock('mathFunction', {inputs, params: {fn}});
    assert.equal(expression, `${fn}(${inputs.map(n => `v(${n})`).join(',')})`);
  }
  near(value('mathFunction', ['x'], {fn: 'sqrt'}, {x: 4}), 2);
  near(value('mathFunction', ['x'], {fn: 'ln'}, {x: Math.E}), 1);
  near(value('mathFunction', ['y', 'x'], {fn: 'atan2'}, {y: 1, x: 1}), Math.PI / 4);
  near(value('mathFunction', ['a', 'b'], {fn: 'max'}, {a: -3, b: 2}), 2);
  near(value('mathFunction', ['a', 'b'], {fn: 'min'}, {a: -3, b: 2}), -3);
  throwsAs(() => compileBlock('mathFunction', {inputs: ['x'], params: {fn: 'pow'}}), RangeError, /Unsupported math function/);
  throwsAs(() => compileBlock('mathFunction', {inputs: ['x'], params: {fn: 'constructor'}}), RangeError, /Unsupported math function/);
  throwsAs(() => compileBlock('mathFunction', {inputs: ['x'], params: {}}), RangeError, /Unsupported math function/);
  throwsAs(() => compileBlock('mathFunction', {inputs: ['x'], params: {fn: 'atan2'}}), RangeError, /expects 2 inputs/);
  throwsAs(() => compileBlock('mathFunction', {inputs: ['x', 'y'], params: {fn: 'sin'}}), RangeError, /expects 1 inputs/);
});

test('limiter: LIMIT(x, lo, hi) with derivative of the active branch', () => {
  const p = {lo: -1, hi: 2};
  for (const [x, expected, slope] of [[-3, -1, 0], [0.5, 0.5, 1], [5, 2, 0]]) {
    const r = evaluateBlock('limiter', ['x'], p, {x});
    near(r.value, expected); near(r.derivatives.get('x'), slope);
  }
  throwsAs(() => compileBlock('limiter', {inputs: ['x'], params: {lo: 2, hi: 2}}), RangeError, /lo < hi/);
  throwsAs(() => compileBlock('limiter', {inputs: ['x'], params: {lo: 3, hi: -1}}), RangeError, /lo < hi/);
  throwsAs(() => compileBlock('limiter', {inputs: ['x'], params: {lo: -1}}), TypeError, /params.lo and params.hi/);
});

test('table: piecewise-linear interpolation, clamping and slopes; validates breakpoints', () => {
  const p = {points: [[-1, -2], [0, 0], [2, 1]]};
  for (const [x, expected] of [[-3, -2], [-1, -2], [-0.5, -1], [0, 0], [1, 0.5], [2, 1], [3, 1]]) {
    near(value('table', ['x'], p, {x}), expected);
  }
  near(evaluateBlock('table', ['x'], p, {x: -0.5}).derivatives.get('x'), 2);
  near(evaluateBlock('table', ['x'], p, {x: 1}).derivatives.get('x'), 0.5);
  near(value('table', ['x'], {points: [[0, 0], [1, 5]]}, {x: 0.25}), 1.25);
  throwsAs(() => compileBlock('table', {inputs: ['x'], params: {points: [[0, 0]]}}), RangeError, /2 to 64/);
  throwsAs(() => compileBlock('table', {inputs: ['x'], params: {points: [[0, 0], [0, 1]]}}), RangeError, /strictly increasing/);
  throwsAs(() => compileBlock('table', {inputs: ['x'], params: {points: [[1, 0], [0, 1]]}}), RangeError, /strictly increasing/);
  throwsAs(() => compileBlock('table', {inputs: ['x'], params: {points: [[0, 0, 0], [1, 1]]}}), TypeError, /\[x, y\]/);
  throwsAs(() => compileBlock('table', {inputs: ['x'], params: {points: [[0, NaN], [1, 1]]}}), RangeError, /finite/);
  throwsAs(() => compileBlock('table', {inputs: ['x'], params: {points: Array.from({length: 65}, (_, i) => [i, i])}}), RangeError, /2 to 64/);
  assert.equal(compileBlock('table', {inputs: ['x'], params: {points: Array.from({length: 64}, (_, i) => [i, i])}}).startsWith('TABLE(v(x),0,0,1,1'), true);
  throwsAs(() => compileBlock('table', {inputs: ['x']}), TypeError, /requires params.points/);
});

test('comparator: high if v(p,n) > threshold, otherwise low; strict inequality', () => {
  const p = {high: 5, low: -5, threshold: 0.1};
  for (const [pos, neg, expected] of [[1.2, 1, 5], [1.05, 1, -5], [-1, 0, -5], [0, 0, -5], [0.1, 0, -5], [0.1000001, 0, 5]]) {
    const r = evaluateBlock('comparator', ['p', 'n'], p, {p: pos, n: neg});
    near(r.value, expected, 0);
    near(r.derivatives.get('p') ?? 0, 0, 0);
  }
  near(value('comparator', ['p', '0'], undefined, {p: 1e-9}), 1, 0);
  near(value('comparator', ['p', '0'], undefined, {p: 0}), 0, 0);
  near(value('comparator', ['p', '0'], undefined, {p: -2}), 0, 0);
});

test('not: high when input is at or below threshold, low when above', () => {
  const p = {high: 5, low: -5, threshold: 2};
  near(value('not', ['a'], p, {a: 3}), -5, 0);
  near(value('not', ['a'], p, {a: 1}), 5, 0);
  near(value('not', ['a'], p, {a: 2}), 5, 0);
  near(value('not', ['a'], undefined, {a: 0}), 1, 0);
  near(value('not', ['a'], undefined, {a: 1}), 0, 0);
});

/** Independent reference for the logic gates on boolean bits. */
const reference = {
  and: bits => bits.every(Boolean),
  nand: bits => !bits.every(Boolean),
  or: bits => bits.some(Boolean),
  nor: bits => !bits.some(Boolean),
  xor: bits => bits.reduce((x, b) => x !== b, false),
  xnor: bits => !bits.reduce((x, b) => x !== b, false),
};

for (const kind of Object.keys(reference)) {
  for (const [count, levels] of [[2, {high: 1, low: 0}], [3, {high: 1, low: 0}], [3, {high: 5, low: -2}]]) {
    test(`${kind} truth table with ${count} inputs and levels high=${levels.high} low=${levels.low}`, () => {
      const list = names('i', count);
      for (let code = 0; code < 2 ** count; code++) {
        const bits = list.map((_, i) => Boolean(code & (1 << i)));
        const values = Object.fromEntries(list.map((n, i) => [n, bits[i] ? levels.high : levels.low]));
        const expected = reference[kind](bits) ? levels.high : levels.low;
        near(value(kind, list, levels, values), expected, 0);
      }
    });
  }
}

test('logic gates: inputs exactly at threshold count as false; threshold override is honored', () => {
  near(value('and', ['a', 'b'], undefined, {a: 1, b: 0.5}), 0, 0);
  near(value('or', ['a', 'b'], undefined, {a: 0.5, b: 0.6}), 1, 0);
  near(value('and', ['a', 'b'], {threshold: 0.2}, {a: 0.3, b: 0.25}), 1, 0);
  near(value('not', ['a'], {threshold: 0.9}, {a: 0.9}), 1, 0);
});

test('NOT is a single-input gate and gate inputs are checked', () => {
  throwsAs(() => compileBlock('not', {inputs: ['a', 'b']}), RangeError, /expects 1 inputs/);
  throwsAs(() => compileBlock('and', {inputs: ['a']}), RangeError, /2 to 16/);
  throwsAs(() => compileBlock('xor', {inputs: names('a', 17)}), RangeError, /2 to 16/);
  assert.ok(compileBlock('xnor', {inputs: names('a', 16)}).length <= 4096);
});

test('input node names: ground allowed, invalid names and types rejected', () => {
  near(value('gain', ['0'], {k: 2}, {}), 0, 0);
  near(value('product', ['A', 'vc+'], undefined, {a: 2, 'vc+': 3}), 6, 0);
  for (const bad of ['', 'a b', 'a,b', 'a)', 'v(a)', 'a*b', 'a\nb', 'x y']) {
    throwsAs(() => compileBlock('gain', {inputs: [bad]}), RangeError, /Invalid node name/);
  }
  throwsAs(() => compileBlock('gain', {inputs: [42]}), TypeError, /must be a string/);
  throwsAs(() => compileBlock('gain', {inputs: [null]}), TypeError, /must be a string/);
});

test('kind, inputs and params: malformed configurations fail with clear errors', () => {
  throwsAs(() => compileBlock(7, {inputs: ['a']}), TypeError, /kind must be a string/);
  throwsAs(() => compileBlock('integrator', {inputs: ['a']}), RangeError, /Unknown block kind/);
  throwsAs(() => compileBlock('constructor', {inputs: ['a']}), RangeError, /Unknown block kind/);
  throwsAs(() => compileBlock('gain', {inputs: 'a'}), TypeError, /array of node names/);
  throwsAs(() => compileBlock('gain'), TypeError, /array of node names/);
  throwsAs(() => compileBlock('gain', {inputs: ['a', 'b']}), RangeError, /expects 1 inputs/);
  throwsAs(() => compileBlock('sum', {inputs: ['a']}), RangeError, /2 to 16/);
  throwsAs(() => compileBlock('sum', {inputs: names('a', 17)}), RangeError, /2 to 16/);
  throwsAs(() => compileBlock('divide', {inputs: ['n', 'd', 'x']}), RangeError, /expects 2 inputs/);
  throwsAs(() => compileBlock('gain', {inputs: ['a'], params: {gain: 2}}), TypeError, /unknown parameter "gain"/);
  throwsAs(() => compileBlock('gain', {inputs: ['a'], params: [2]}), TypeError, /params must be an object/);
  throwsAs(() => compileBlock('gain', {inputs: ['a'], params: null}), TypeError, /params must be an object/);
  throwsAs(() => compileBlock('gain', {inputs: ['a'], params: {k: NaN}}), RangeError, /finite/);
  throwsAs(() => compileBlock('gain', {inputs: ['a'], params: {k: Infinity}}), RangeError, /finite/);
  throwsAs(() => compileBlock('gain', {inputs: ['a'], params: {k: '2'}}), TypeError, /must be a number/);
  throwsAs(() => compileBlock('sum', {inputs: ['a', 'b', 'c'], params: {signs: '+-'}}), RangeError, /sum signs/);
  throwsAs(() => compileBlock('sum', {inputs: ['a', 'b'], params: {signs: '+x'}}), RangeError, /sum signs/);
  throwsAs(() => compileBlock('comparator', {inputs: ['p', 'n'], params: {high: Infinity}}), RangeError, /finite/);
  throwsAs(() => compileBlock('and', {inputs: ['a', 'b'], params: {threshold: NaN}}), RangeError, /finite/);
  throwsAs(() => compileBlock('nand', {inputs: ['a', 'b'], params: {low: 'off'}}), TypeError, /must be a number/);
});

test('every compiled block is accepted by the parser for a sample of values', () => {
  const samples = [
    ['gain', ['a'], {k: 0.5}],
    ['sum', ['a', 'b'], {signs: '-+'}],
    ['product', ['a', 'b', 'c'], undefined],
    ['divide', ['a', 'b'], {zeroPolicy: 'clamp', eps: 1e-6}],
    ['min', ['a', 'b', 'c'], undefined],
    ['max', ['a', 'b', 'c'], undefined],
    ['mathFunction', ['a'], {fn: 'exp'}],
    ['limiter', ['a'], {lo: -1, hi: 1}],
    ['table', ['a'], {points: [[0, 0], [1, 2]]}],
    ['comparator', ['a', 'b'], undefined],
    ['not', ['a'], undefined],
    ['xor', ['a', 'b', 'c'], undefined],
  ];
  for (const [kind, inputs, params] of samples) {
    const r = evaluateBlock(kind, inputs, params, {a: 0.3, b: 0.7, c: -0.2});
    assert.ok(Number.isFinite(r.value), kind);
  }
});
