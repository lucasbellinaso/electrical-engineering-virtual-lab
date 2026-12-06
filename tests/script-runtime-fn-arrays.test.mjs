import test from 'node:test';
import assert from 'node:assert/strict';
import { lookup, callFunction } from '../assets/js/script/runtime/registry.js';
import { ScriptError } from '../assets/js/script/runtime/errors.js';
import { fromRows, toRows, makeMatrix, isMatrix, classOf, sizeOf } from '../assets/js/script/runtime/value.js';

const outs = (name, args, nargout = 1) => callFunction(name, args, nargout);
const call = (name, ...args) => outs(name, args)[0];
const err = (fn) => { try { fn(); } catch (e) { assert.ok(e instanceof ScriptError, String(e)); return e; } return assert.fail('esperava ScriptError'); };
const E = (r, c) => makeMatrix(r, c);
const row = (...x) => fromRows([x]);
const col = (...x) => fromRows(x.map((v) => [v]));
const lg = (...x) => makeMatrix(1, x.length, Float64Array.from(x.map(Number)), null, true);
const cx = (reRows, imRows) => fromRows(reRows, imRows);

function assertCanonical(v) {
  if (isMatrix(v)) {
    assert.equal(v.dims, null);
    if (v.rows === 1 && v.cols === 1) assert.ok(v.im !== null, 'matriz 1×1 real deveria ser escalar');
    if (v.im) assert.equal(v.logical, false);
    assert.equal(v.re.length, v.rows * v.cols);
  } else assert.ok(['number', 'boolean', 'string'].includes(typeof v));
}
// Compara forma e valores (NaN igual a NaN); aceita number/boolean como 1×1.
function same(v, rowsExpected, r, c) {
  assertCanonical(v);
  assert.deepEqual(sizeOf(v), [r, c]);
  assert.deepEqual(toRows(v), rowsExpected);
}

test('metadados e aridade das entradas de fn-arrays', () => {
  const names = ['horzcat', 'vertcat', 'cat', 'fliplr', 'flipud', 'circshift', 'tril', 'triu', 'find', 'any', 'all', 'nnz', 'sort', 'cumsum', 'cumprod', 'dot', 'cross'];
  for (const n of names) {
    const e = lookup(n);
    assert.ok(e, n);
    assert.ok(e.doc.length > 5 && e.example.length > 2);
    assert.ok(Object.isFrozen(e));
  }
  assert.equal(lookup('any').retKind, 'logical');
  assert.equal(lookup('all').retKind, 'logical');
  assert.equal(lookup('sort').maxOut, 2);
  assert.equal(lookup('find').maxOut, 3);
  assert.equal(lookup('sort').retKind, 'sameAsInput');
  assert.equal(lookup('cumsum').retKind, 'double');
  assert.equal(err(() => outs('fliplr', [])).code, 'tooFewInputs');
  assert.equal(err(() => outs('fliplr', [1, 2])).code, 'tooManyInputs');
  assert.equal(err(() => outs('circshift', [1])).code, 'tooFewInputs');
  assert.equal(err(() => outs('circshift', [1, 1, 1, 1])).code, 'tooManyInputs');
  assert.equal(err(() => outs('find', [1], 4)).code, 'tooManyOutputs');
  assert.equal(err(() => outs('sort', [1], 3)).code, 'tooManyOutputs');
  assert.equal(err(() => outs('any', [1], 2)).code, 'tooManyOutputs');
  assert.equal(err(() => outs('dot', [1])).code, 'tooFewInputs');
  assert.equal(err(() => outs('cross', [1, 2, 3, 4])).code, 'tooManyInputs');
  assert.equal(err(() => outs('cat', [])).code, 'tooFewInputs');
});

test('horzcat, vertcat, cat', () => {
  same(call('horzcat', row(1, 2), row(3)), [[1, 2, 3]], 1, 3);
  same(call('vertcat', row(1, 2), row(3, 4)), [[1, 2], [3, 4]], 2, 2);
  same(call('horzcat'), [], 0, 0);
  same(call('vertcat', E(0, 0), row(1, 2)), [[1, 2]], 1, 2);
  assert.equal(call('horzcat', 'ab', 'c'), 'abc');
  assert.equal(classOf(call('horzcat', true, false)), 'logical');
  same(call('cat', 1, row(1, 2), row(3, 4)), [[1, 2], [3, 4]], 2, 2);
  same(call('cat', 2, row(1, 2), row(3, 4)), [[1, 2, 3, 4]], 1, 4);
  same(call('cat', 3, row(1, 2)), [[1, 2]], 1, 2);
  same(call('cat', 3, E(0, 0), row(1, 2)), [[1, 2]], 1, 2);
  same(call('cat', 3), [], 0, 0);
  assert.equal(err(() => call('cat', 3, row(1), row(2))).code, 'tooManyDims');
  assert.equal(err(() => call('cat', 0, row(1))).code, 'badArgument');
  assert.equal(err(() => call('cat', 1.5, row(1))).code, 'badArgument');
  assert.equal(err(() => call('horzcat', col(1, 2), col(1, 2, 3))).code, 'concatMismatch');
  assert.equal(err(() => call('vertcat', row(1, 2), row(1))).code, 'concatMismatch');
  const c = call('horzcat', cx([[1]], [[2]]), 3);
  same(c, [[1, 3]], 1, 2);
  assert.deepEqual(Array.from(c.im), [2, 0]);
});

test('fliplr e flipud', () => {
  same(call('fliplr', row(1, 2, 3)), [[3, 2, 1]], 1, 3);
  same(call('flipud', row(1, 2, 3)), [[1, 2, 3]], 1, 3);
  same(call('flipud', col(1, 2, 3)), [[3], [2], [1]], 3, 1);
  const A = fromRows([[1, 2, 3], [4, 5, 6]]);
  same(call('fliplr', A), [[3, 2, 1], [6, 5, 4]], 2, 3);
  same(call('flipud', A), [[4, 5, 6], [1, 2, 3]], 2, 3);
  assert.deepEqual(toRows(A), [[1, 2, 3], [4, 5, 6]]); // argumento intacto
  assert.equal(call('fliplr', 'abc'), 'cba');
  assert.equal(call('flipud', 'abc'), 'abc');
  assert.equal(call('fliplr', ''), '');
  assert.equal(call('fliplr', 5), 5);
  same(call('fliplr', E(0, 0)), [], 0, 0);
  same(call('fliplr', E(0, 3)), [], 0, 3);
  same(call('flipud', E(1, 0)), [[]], 1, 0);
  const l = call('fliplr', lg(true, false, false));
  assert.equal(classOf(l), 'logical');
  assert.deepEqual(toRows(l), [[0, 0, 1]]);
  const z = call('fliplr', cx([[1, 2]], [[3, 4]]));
  assert.deepEqual(Array.from(z.re), [2, 1]);
  assert.deepEqual(Array.from(z.im), [4, 3]);
  assert.equal(err(() => call('fliplr', { type: 'sys' })).code, 'typeError');
});

test('circshift', () => {
  same(call('circshift', row(1, 2, 3, 4), 1), [[4, 1, 2, 3]], 1, 4);
  same(call('circshift', row(1, 2, 3, 4), -1), [[2, 3, 4, 1]], 1, 4);
  same(call('circshift', row(1, 2, 3, 4), 5), [[4, 1, 2, 3]], 1, 4);
  same(call('circshift', col(1, 2, 3), 1), [[3], [1], [2]], 3, 1);
  const A = fromRows([[1, 2, 3], [4, 5, 6], [7, 8, 9]]);
  same(call('circshift', A, 1), [[7, 8, 9], [1, 2, 3], [4, 5, 6]], 3, 3); // primeira dimensão
  same(call('circshift', A, 1, 2), [[3, 1, 2], [6, 4, 5], [9, 7, 8]], 3, 3);
  same(call('circshift', A, -1, 1), [[4, 5, 6], [7, 8, 9], [1, 2, 3]], 3, 3);
  same(call('circshift', A, row(1, 1)), [[9, 7, 8], [3, 1, 2], [6, 4, 5]], 3, 3);
  same(call('circshift', A, row(0, 0)), toRows(A), 3, 3);
  same(call('circshift', A, 1, 3), toRows(A), 3, 3);
  same(call('circshift', A, E(0, 0)), toRows(A), 3, 3);
  assert.equal(call('circshift', 'abcd', 1), 'dabc');
  same(call('circshift', E(0, 0), 2), [], 0, 0);
  same(call('circshift', E(1, 0), 2), [[]], 1, 0);
  same(call('circshift', E(0, 3), 1), [], 0, 3);
  assert.equal(call('circshift', 7, 3), 7);
  assert.equal(classOf(call('circshift', lg(true, false), 1)), 'logical');
  assert.equal(err(() => call('circshift', A, 1.5)).code, 'badArgument');
  assert.equal(err(() => call('circshift', A, row(1, 2), 1)).code, 'badArgument');
  assert.equal(err(() => call('circshift', A, 1, 0)).code, 'badArgument');
  assert.equal(err(() => call('circshift', A, cx([[1]], [[1]]))).code, 'badArgument');
});

test('tril e triu', () => {
  const A = fromRows([[1, 2, 3], [4, 5, 6], [7, 8, 9]]);
  same(call('tril', A), [[1, 0, 0], [4, 5, 0], [7, 8, 9]], 3, 3);
  same(call('triu', A), [[1, 2, 3], [0, 5, 6], [0, 0, 9]], 3, 3);
  same(call('tril', A, 1), [[1, 2, 0], [4, 5, 6], [7, 8, 9]], 3, 3);
  same(call('tril', A, -1), [[0, 0, 0], [4, 0, 0], [7, 8, 0]], 3, 3);
  same(call('triu', A, 1), [[0, 2, 3], [0, 0, 6], [0, 0, 0]], 3, 3);
  same(call('triu', A, -1), [[1, 2, 3], [4, 5, 6], [0, 8, 9]], 3, 3);
  const R = fromRows([[1, 2, 3, 4], [5, 6, 7, 8]]);
  same(call('tril', R), [[1, 0, 0, 0], [5, 6, 0, 0]], 2, 4);
  same(call('triu', R, 2), [[0, 0, 3, 4], [0, 0, 0, 8]], 2, 4);
  same(call('tril', R, 10), toRows(R), 2, 4);
  same(call('triu', R, 10), [[0, 0, 0, 0], [0, 0, 0, 0]], 2, 4);
  same(call('tril', row(1, 2, 3)), [[1, 0, 0]], 1, 3);
  same(call('triu', col(1, 2, 3)), [[1], [0], [0]], 3, 1);
  assert.equal(call('tril', 5), 5);
  same(call('tril', E(0, 0)), [], 0, 0);
  same(call('triu', E(0, 3)), [], 0, 3);
  assert.equal(classOf(call('tril', makeMatrix(2, 2, Float64Array.of(1, 1, 1, 1), null, true))), 'logical');
  const z = call('triu', cx([[1, 2], [3, 4]], [[1, 1], [1, 1]]));
  assert.deepEqual(Array.from(z.re), [1, 0, 2, 4]);
  assert.deepEqual(Array.from(z.im), [1, 0, 1, 1]);
  assert.equal(err(() => call('tril', A, 0.5)).code, 'badArgument');
  assert.equal(err(() => call('tril', A, row(1, 2))).code, 'scalarRequired');
});

test('find: orientação e formas vazias', () => {
  same(call('find', row(0, 3, 0, 5)), [[2, 4]], 1, 2);
  same(call('find', col(0, 3, 0, 5)), [[2], [4]], 2, 1);
  const A = fromRows([[0, 1], [1, 1]]);
  same(call('find', A), [[2], [3], [4]], 3, 1); // matriz: coluna, ordem column-major
  same(call('find', 7), [[1]], 1, 1);
  same(call('find', 0), [], 0, 0);
  same(call('find', E(0, 0)), [], 0, 0);
  same(call('find', E(1, 0)), [[]], 1, 0);
  same(call('find', E(0, 1)), [], 0, 1);
  same(call('find', E(1, 3)), [[]], 1, 0);
  same(call('find', E(3, 1)), [], 0, 1);
  same(call('find', E(2, 2)), [], 0, 1);
  same(call('find', E(0, 3)), [], 0, 1);
  same(call('find', E(3, 0)), [], 0, 1);
  same(call('find', row(0, NaN, Infinity)), [[2, 3]], 1, 2); // NaN é não nulo
  same(call('find', 'a'), [[1]], 1, 1);
  same(call('find', lg(true, false, true)), [[1, 3]], 1, 2);
  assert.equal(classOf(call('find', lg(true, false, true))), 'double');
  same(call('find', cx([[0, 0, 1, 0]], [[0, 2, 0, 0]])), [[2, 3]], 1, 2);
});

test('find: n, direção e múltiplas saídas', () => {
  const x = row(1, 0, 1, 1, 0, 1);
  same(call('find', x, 2), [[1, 3]], 1, 2);
  same(call('find', x, 2, 'last'), [[4, 6]], 1, 2);
  same(call('find', x, 2, 'FIRST'), [[1, 3]], 1, 2);
  same(call('find', x, 1, 'last'), [[6]], 1, 1);
  same(call('find', x, 10), [[1, 3, 4, 6]], 1, 4);
  same(call('find', col(1, 1, 1), 2, 'last'), [[2], [3]], 2, 1);
  same(call('find', E(1, 3), 2), [[]], 1, 0);
  assert.equal(err(() => call('find', x, 0)).code, 'badArgument');
  assert.equal(err(() => call('find', x, 1.5)).code, 'badArgument');
  assert.equal(err(() => call('find', x, -1)).code, 'badArgument');
  assert.equal(err(() => call('find', x, 1, 'middle')).code, 'badArgument');
  assert.equal(err(() => call('find', x, 'first')).code, 'badArgument');
  assert.equal(err(() => call('find', x, 1, 5)).code, 'badArgument');
  const A = fromRows([[0, 2, 0], [3, 0, 4]]);
  const [r, c, v] = outs('find', [A], 3);
  same(r, [[2], [1], [2]], 3, 1);
  same(c, [[1], [2], [3]], 3, 1);
  same(v, [[3], [2], [4]], 3, 1);
  const [r2, c2] = outs('find', [row(0, 5, 0, 6)], 2);
  same(r2, [[1, 1]], 1, 2);
  same(c2, [[2, 4]], 1, 2);
  const [re0, ce0, ve0] = outs('find', [E(2, 2)], 3);
  same(re0, [], 0, 1); same(ce0, [], 0, 1); same(ve0, [], 0, 1);
  const [rs, cs, vs] = outs('find', [0], 3);
  same(rs, [], 0, 0); same(cs, [], 0, 0); same(vs, [], 0, 0);
  const lv = outs('find', [lg(true, false, true)], 3)[2];
  assert.equal(classOf(lv), 'logical');
  const zv = outs('find', [cx([[0, 1]], [[0, 1]])], 3)[2];
  assert.deepEqual(Array.from(zv.im), [1]);
  assert.equal(outs('find', ['a\0b'], 3)[2], 'ab');
});

test('any e all', () => {
  assert.equal(call('any', row(0, 0, 1)), true);
  assert.equal(call('any', row(0, 0, 0)), false);
  assert.equal(call('all', row(1, 2, 3)), true);
  assert.equal(call('all', row(1, 0, 3)), false);
  const A = fromRows([[1, 0, 0], [1, 1, 0]]);
  const a1 = call('any', A);
  assert.equal(classOf(a1), 'logical');
  same(a1, [[1, 1, 0]], 1, 3);
  same(call('all', A), [[1, 0, 0]], 1, 3);
  same(call('any', A, 2), [[1], [1]], 2, 1);
  same(call('all', A, 2), [[0], [0]], 2, 1);
  same(call('all', A, 3), [[1, 0, 0], [1, 1, 0]], 2, 3);
  assert.equal(classOf(call('all', A, 3)), 'logical');
  assert.equal(call('any', col(0, 0)), false);
  assert.equal(call('any', col(0, 1)), true);
  assert.equal(call('any', NaN), true);
  assert.equal(call('all', row(NaN, 1)), true);
  assert.equal(call('any', 'a'), true);
  assert.equal(call('any', cx([[0]], [[1]])), true);
  assert.equal(call('all', cx([[0, 1]], [[0, 0]])), false);
  // vazios
  assert.equal(call('any', E(0, 0)), false);
  assert.equal(call('all', E(0, 0)), true);
  assert.equal(call('any', E(1, 0)), false);
  assert.equal(call('all', E(1, 0)), true);
  assert.equal(call('any', E(0, 1)), false);
  assert.equal(call('all', E(0, 1)), true);
  same(call('any', E(0, 3)), [[0, 0, 0]], 1, 3);
  same(call('all', E(0, 3)), [[1, 1, 1]], 1, 3);
  same(call('any', E(3, 0)), [[]], 1, 0);
  same(call('all', E(3, 0)), [[]], 1, 0);
  same(call('any', E(0, 0), 1), [[]], 1, 0);
  same(call('all', E(0, 0), 2), [], 0, 1);
  assert.equal(call('all', ''), true);
  assert.equal(err(() => call('any', A, 0)).code, 'badArgument');
  assert.equal(err(() => call('any', A, 'all')).code, 'badArgument');
  assert.equal(err(() => call('all', A, 1.5)).code, 'badArgument');
});

test('nnz', () => {
  assert.equal(call('nnz', row(1, 0, 2, 0, NaN)), 3);
  assert.equal(call('nnz', E(0, 0)), 0);
  assert.equal(call('nnz', E(3, 0)), 0);
  assert.equal(call('nnz', 0), 0);
  assert.equal(call('nnz', 4), 1);
  assert.equal(call('nnz', true), 1);
  assert.equal(call('nnz', 'ab'), 2);
  assert.equal(call('nnz', cx([[0, 0, 1]], [[0, 1, 0]])), 2);
  assert.equal(err(() => call('nnz', { type: 'function' })).code, 'typeError');
});

test('sort: básico, dim, modo, índices', () => {
  same(call('sort', row(3, 1, 2)), [[1, 2, 3]], 1, 3);
  same(call('sort', col(3, 1, 2)), [[1], [2], [3]], 3, 1);
  same(call('sort', row(3, 1, 2), 'descend'), [[3, 2, 1]], 1, 3);
  same(call('sort', row(3, 1, 2), 'ASCEND'), [[1, 2, 3]], 1, 3);
  const A = fromRows([[3, 1, 2], [1, 3, 1]]);
  same(call('sort', A), [[1, 1, 1], [3, 3, 2]], 2, 3);
  same(call('sort', A, 2), [[1, 2, 3], [1, 1, 3]], 2, 3);
  same(call('sort', A, 1, 'descend'), [[3, 3, 2], [1, 1, 1]], 2, 3);
  same(call('sort', A, 2, 'descend'), [[3, 2, 1], [3, 1, 1]], 2, 3);
  same(call('sort', A, 3), toRows(A), 2, 3);
  assert.deepEqual(toRows(A), [[3, 1, 2], [1, 3, 1]]);
  const [B, I] = outs('sort', [row(30, 10, 20)], 2);
  same(B, [[10, 20, 30]], 1, 3);
  same(I, [[2, 3, 1]], 1, 3);
  // estabilidade (também em descend)
  same(outs('sort', [row(2, 1, 2, 1)], 2)[1], [[2, 4, 1, 3]], 1, 4);
  same(outs('sort', [row(2, 1, 2, 1), 'descend'], 2)[1], [[1, 3, 2, 4]], 1, 4);
  same(outs('sort', [A, 2], 2)[1], [[2, 3, 1], [1, 3, 2]], 2, 3);
  same(outs('sort', [A, 3], 2)[1], [[1, 1, 1], [1, 1, 1]], 2, 3);
  assert.equal(outs('sort', [5], 2)[1], 1);
  assert.equal(call('sort', 5), 5);
  same(call('sort', row(Infinity, -Infinity, 0)), [[-Infinity, 0, Infinity]], 1, 3);
});

test('sort: NaN, vazios, tipos, complexos, erros', () => {
  same(call('sort', row(NaN, 2, 1, NaN)), [[1, 2, NaN, NaN]], 1, 4);
  same(call('sort', row(NaN, 2, 1, NaN), 'descend'), [[NaN, NaN, 2, 1]], 1, 4);
  same(outs('sort', [row(NaN, 2, 1, NaN)], 2)[1], [[3, 2, 1, 4]], 1, 4);
  same(outs('sort', [row(NaN, 2, 1, NaN), 'descend'], 2)[1], [[1, 4, 2, 3]], 1, 4);
  same(call('sort', E(0, 0)), [], 0, 0);
  same(call('sort', E(1, 0)), [[]], 1, 0);
  same(call('sort', E(0, 3)), [], 0, 3);
  same(call('sort', E(3, 0)), [[], [], []], 3, 0);
  same(outs('sort', [E(0, 0)], 2)[1], [], 0, 0);
  assert.equal(call('sort', 'hello'), 'ehllo');
  assert.equal(call('sort', 'hello', 'descend'), 'ollhe');
  assert.equal(call('sort', ''), '');
  assert.equal(classOf(call('sort', lg(true, false, true))), 'logical');
  same(call('sort', lg(true, false, true)), [[0, 1, 1]], 1, 3);
  // abs: 5, 1, 1, 1; ângulos: 0.93, π/2, π, 0
  const z = call('sort', cx([[3, 0, -1, 1]], [[4, 1, 0, 0]]));
  assert.deepEqual(Array.from(z.re), [1, 0, -1, 3]);
  assert.deepEqual(Array.from(z.im), [0, 1, 0, 4]);
  const zd = outs('sort', [cx([[3, 0, -1, 1]], [[4, 1, 0, 0]]), 'descend'], 2);
  assert.deepEqual(Array.from(zd[0].re), [3, -1, 0, 1]);
  assert.deepEqual(Array.from(zd[1].re), [1, 3, 2, 4]);
  const zn = call('sort', cx([[NaN, 1, 2]], [[0, 0, 0]]));
  assert.deepEqual(Array.from(zn.re).slice(0, 2), [1, 2]);
  assert.ok(Number.isNaN(zn.re[2]));
  assert.equal(err(() => call('sort', row(1, 2), 'up')).code, 'badArgument');
  assert.equal(err(() => call('sort', row(1, 2), 0)).code, 'badArgument');
  assert.equal(err(() => call('sort', row(1, 2), 'descend', 1)).code, 'badArgument');
  assert.equal(err(() => call('sort', row(1, 2), 1, 2)).code, 'badArgument');
  assert.equal(err(() => call('sort', { type: 'sys' })).code, 'typeError');
});

test('cumsum e cumprod', () => {
  same(call('cumsum', row(1, 2, 3, 4)), [[1, 3, 6, 10]], 1, 4);
  same(call('cumsum', col(1, 2, 3)), [[1], [3], [6]], 3, 1);
  const A = fromRows([[1, 2, 3], [4, 5, 6]]);
  same(call('cumsum', A), [[1, 2, 3], [5, 7, 9]], 2, 3);
  same(call('cumsum', A, 2), [[1, 3, 6], [4, 9, 15]], 2, 3);
  same(call('cumsum', A, 3), toRows(A), 2, 3);
  same(call('cumprod', row(1, 2, 3, 4)), [[1, 2, 6, 24]], 1, 4);
  same(call('cumprod', A), [[1, 2, 3], [4, 10, 18]], 2, 3);
  same(call('cumprod', A, 2), [[1, 2, 6], [4, 20, 120]], 2, 3);
  assert.equal(call('cumsum', 5), 5);
  assert.equal(call('cumprod', 5), 5);
  same(call('cumsum', E(0, 0)), [], 0, 0);
  same(call('cumsum', E(1, 0)), [[]], 1, 0);
  same(call('cumprod', E(0, 3)), [], 0, 3);
  same(call('cumsum', row(1, NaN, 2)), [[1, NaN, NaN]], 1, 3);
  same(call('cumsum', row(Infinity, -Infinity)), [[Infinity, NaN]], 1, 2);
  const lgc = call('cumsum', lg(true, true, false, true));
  assert.equal(classOf(lgc), 'double');
  same(lgc, [[1, 2, 2, 3]], 1, 4);
  same(call('cumsum', 'ab'), [[97, 195]], 1, 2);
  const zs = call('cumsum', cx([[1, 2]], [[1, -3]]));
  assert.deepEqual(Array.from(zs.re), [1, 3]);
  assert.deepEqual(Array.from(zs.im), [1, -2]);
  const zp = call('cumprod', cx([[0, 1]], [[1, 1]])); // i, i*(1+i) = -1+i
  assert.deepEqual(Array.from(zp.re), [0, -1]);
  assert.deepEqual(Array.from(zp.im), [1, 1]);
  assert.equal(err(() => call('cumsum', A, 0)).code, 'badArgument');
  assert.equal(err(() => call('cumsum', A, 'reverse')).code, 'badArgument');
});

test('dot', () => {
  assert.equal(call('dot', row(1, 2, 3), row(4, 5, 6)), 32);
  assert.equal(call('dot', row(1, 2, 3), col(4, 5, 6)), 32);
  assert.equal(call('dot', col(1, 2, 3), col(4, 5, 6)), 32);
  assert.equal(call('dot', 3, 4), 12);
  assert.equal(call('dot', E(0, 0), E(0, 0)), 0);
  assert.equal(call('dot', E(1, 0), E(0, 1)), 0);
  const A = fromRows([[1, 2], [3, 4]]);
  const B = fromRows([[5, 6], [7, 8]]);
  same(call('dot', A, B), [[26, 44]], 1, 2);
  same(call('dot', A, B, 2), [[17], [53]], 2, 1);
  same(call('dot', A, B, 3), [[5, 12], [21, 32]], 2, 2);
  same(call('dot', row(1, 2), row(3, 4), 2), [[11]], 1, 1);
  same(call('dot', E(0, 3), E(0, 3)), [[0, 0, 0]], 1, 3);
  // conjuga o primeiro argumento: conj(1+i)*(1+i) + 2*(1+i) = 2 + 2 + 2i
  const z = call('dot', cx([[1, 2]], [[1, 0]]), cx([[1, 1]], [[1, 1]]));
  assert.deepEqual([z.re[0], z.im[0]], [4, 2]);
  const w = call('dot', cx([[0]], [[1]]), 1); // conj(i)*1 = -i
  assert.deepEqual([w.re[0], w.im[0]], [0, -1]);
  // colunas: conj(1+i)*5 + conj(3+i)*7 = 26-12i ; conj(2+i)*6 + conj(4+i)*8 = 44-14i
  const m = call('dot', cx([[1, 2], [3, 4]], [[1, 1], [1, 1]]), B);
  assert.deepEqual(Array.from(m.re), [26, 44]);
  assert.deepEqual(Array.from(m.im), [-12, -14]);
  assert.equal(call('dot', 'ab', row(1, 1)), 195);
  assert.ok(Number.isNaN(call('dot', row(NaN, 1), row(1, 1))));
  assert.equal(err(() => call('dot', row(1, 2), row(1, 2, 3))).code, 'dimMismatch');
  assert.equal(err(() => call('dot', A, row(1, 2, 3, 4))).code, 'dimMismatch');
  assert.equal(err(() => call('dot', row(1, 2), col(1, 2), 1)).code, 'dimMismatch');
  assert.equal(err(() => call('dot', A, B, 0)).code, 'badArgument');
});

test('cross', () => {
  same(call('cross', row(1, 0, 0), row(0, 1, 0)), [[0, 0, 1]], 1, 3);
  same(call('cross', col(1, 2, 3), col(4, 5, 6)), [[-3], [6], [-3]], 3, 1);
  same(call('cross', row(1, 2, 3), col(4, 5, 6)), [[-3], [6], [-3]], 3, 1);
  same(call('cross', row(0, 1, 0), row(1, 0, 0)), [[0, 0, -1]], 1, 3);
  const A = fromRows([[1, 0], [0, 1], [0, 0]]); // colunas e1, e2
  const B = fromRows([[0, 1], [1, 0], [0, 0]]); // e2, e1
  same(call('cross', A, B), [[0, 0], [0, 0], [1, -1]], 3, 2);
  const C = fromRows([[1, 0, 0], [0, 1, 0]]); // linhas e1, e2 (2×3)
  const D = fromRows([[0, 1, 0], [1, 0, 0]]);
  same(call('cross', C, D), [[0, 0, 1], [0, 0, -1]], 2, 3);
  same(call('cross', C, D, 2), [[0, 0, 1], [0, 0, -1]], 2, 3);
  const S = fromRows([[1, 2, 3], [4, 5, 6], [7, 8, 9]]);
  const T = fromRows([[9, 8, 7], [6, 5, 4], [3, 2, 1]]);
  // 3×3 sem dim usa a dimensão 1 (colunas)
  same(call('cross', S, T), [[-30, -30, -30], [60, 60, 60], [-30, -30, -30]], 3, 3);
  same(call('cross', S, T, 2), [[-10, 20, -10], [-10, 20, -10], [-10, 20, -10]], 3, 3);
  // complexo: (i,0,0) x (0,1,0) = (0,0,i)
  const z = call('cross', cx([[0, 0, 0]], [[1, 0, 0]]), row(0, 1, 0));
  assert.deepEqual(Array.from(z.re), [0, 0, 0]);
  assert.deepEqual(Array.from(z.im), [0, 0, 1]);
  assert.equal(err(() => call('cross', row(1, 2), row(3, 4))).code, 'badArgument');
  assert.equal(err(() => call('cross', row(1, 2, 3), row(1, 2, 3, 4))).code, 'dimMismatch');
  assert.equal(err(() => call('cross', row(1, 2, 3), row(1, 2, 3), 1)).code, 'badArgument');
  assert.equal(err(() => call('cross', row(1, 2, 3), row(1, 2, 3), 3)).code, 'badArgument');
  assert.equal(err(() => call('cross', E(0, 0), E(0, 0))).code, 'badArgument');
});

test('resultados canônicos e argumentos não alterados', () => {
  const A = fromRows([[3, 1], [2, 4]]);
  const snap = JSON.stringify(Array.from(A.re));
  for (const [n, a] of [['sort', [A]], ['cumsum', [A]], ['fliplr', [A]], ['circshift', [A, 1]], ['tril', [A]], ['find', [A]], ['any', [A]], ['dot', [A, A]], ['horzcat', [A, A]]]) {
    assertCanonical(call(n, ...a));
  }
  assert.equal(JSON.stringify(Array.from(A.re)), snap);
});

// ---- unique -------------------------------------------------------------------------------------

const uniq = (A, ...opts) => outs('unique', [A, ...opts], 3);

test('unique: metadados (tipo do resultado, 3 saídas, pura)', () => {
  const e = lookup('unique');
  assert.equal(e.pure, true);
  assert.equal(e.maxOut, 3);
  assert.equal(e.retKind, 'sameAsInput');
  assert.equal(e.onComplex, 'sameAsInput');
  assert.equal(e.retClass, 'realToReal');
});

test('unique: vetor linha, ordem crescente, ia (primeira ocorrência) e ic como colunas', () => {
  const [C, ia, ic] = uniq(row(3, 1, 3, 2, 1));
  same(C, [[1, 2, 3]], 1, 3);
  same(ia, [[2], [4], [1]], 3, 1);
  same(ic, [[3], [1], [3], [2], [1]], 5, 1);
});

test("unique: 'last' e 'stable' ('first' é o padrão)", () => {
  const A = row(3, 1, 3, 2, 1);
  same(uniq(A, 'last')[1], [[5], [4], [3]], 3, 1);
  same(uniq(A, 'first')[1], [[2], [4], [1]], 3, 1);
  assert.deepEqual(toRows(uniq(A, 'first')[1]), toRows(uniq(A)[1]));
  const [C, ia, ic] = uniq(A, 'stable');
  same(C, [[3, 1, 2]], 1, 3);
  same(ia, [[1], [2], [4]], 3, 1);
  same(ic, [[1], [2], [1], [3], [2]], 5, 1);
  same(uniq(A, 'sorted')[0], [[1, 2, 3]], 1, 3);
  same(uniq(A, 'LAST')[1], [[5], [4], [3]], 3, 1); // sem diferenciar maiúsculas
  assert.equal(err(() => uniq(A, 'stable', 'last')).code, 'badArgument');
  assert.equal(err(() => uniq(A, 'first', 'last')).code, 'badArgument');
  assert.equal(err(() => uniq(A, 'rows')).code, 'badArgument');
  assert.equal(err(() => uniq(A, 2)).code, 'badArgument');
});

test('unique: ia e ic reconstroem A (C = A(ia), A(:) = C(ic)) em casos aleatórios com repetição', () => {
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let t = 0; t < 40; t++) {
    const n = 1 + Math.floor(rnd() * 25);
    const vals = Array.from({ length: n }, () => Math.floor(rnd() * 8) - 3);
    for (const opt of [[], ['last'], ['stable']]) {
      const [C, ia, ic] = uniq(row(...vals), ...opt);
      const c = toRows(C)[0] ?? [toRows(C)];
      const cv = Array.isArray(c) ? c : [c];
      const iav = toRows(ia).map((r) => r[0]);
      const icv = toRows(ic).map((r) => r[0]);
      assert.deepEqual(iav.map((k) => vals[k - 1]), cv, `C = A(ia) ${vals} ${opt}`);
      assert.deepEqual(icv.map((k) => cv[k - 1]), vals, `A = C(ic) ${vals} ${opt}`);
      assert.equal(new Set(cv).size, cv.length);
      if (!opt.length || opt[0] === 'last') assert.deepEqual(cv, [...cv].sort((a, b) => a - b));
      // 'first': nenhum elemento anterior igual; 'last': nenhum posterior igual
      iav.forEach((k, j) => {
        if (opt[0] === 'last') assert.ok(!vals.slice(k).includes(cv[j]));
        else assert.ok(!vals.slice(0, k - 1).includes(cv[j]));
      });
    }
  }
});

test('unique: orientação — coluna e matriz dão coluna (ordem de coluna); linha dá linha', () => {
  same(call('unique', col(2, 1, 2)), [[1], [2]], 2, 1);
  const [C, ia, ic] = uniq(fromRows([[1, 2], [2, 1]]));
  same(C, [[1], [2]], 2, 1);
  same(ia, [[1], [2]], 2, 1); // A(:) = [1 2 2 1]: primeiras ocorrências 1 e 2
  same(ic, [[1], [2], [2], [1]], 4, 1);
  assert.equal(call('unique', 7), 7);
  assert.equal(call('unique', row(4, 4, 4)), 4); // 1×1
});

test('unique: NaN é sempre distinto e vai para o fim; -0 e 0 são iguais; Inf', () => {
  const [C, ia, ic] = uniq(row(NaN, 2, NaN, 1, 2, -Infinity, Infinity));
  same(C, [[-Infinity, 1, 2, Infinity, NaN, NaN]], 1, 6);
  same(ia, [[6], [4], [2], [7], [1], [3]], 6, 1);
  same(ic, [[5], [3], [6], [2], [3], [1], [4]], 7, 1);
  same(call('unique', row(NaN, NaN, NaN)), [[NaN, NaN, NaN]], 1, 3);
  const z = call('unique', row(0, -0, 0));
  assert.equal(z, 0); // um só elemento
  assert.ok(Object.is(call('unique', row(-0, 0)), -0)); // vale o da primeira ocorrência
  assert.ok(Object.is(call('unique', row(0, -0), 'last'), -0));
  // 'stable' mantém os NaN na ordem em que aparecem
  same(call('unique', row(NaN, 5, NaN, 5), 'stable'), [[NaN, 5, NaN]], 1, 3);
});

test('unique: vazios (forma e ia/ic 0×1)', () => {
  let [C, ia, ic] = uniq(E(0, 0));
  assert.deepEqual([sizeOf(C), sizeOf(ia), sizeOf(ic)], [[0, 0], [0, 1], [0, 1]]);
  [C, ia, ic] = uniq(E(1, 0));
  assert.deepEqual([sizeOf(C), sizeOf(ia), sizeOf(ic)], [[1, 0], [0, 1], [0, 1]]);
  [C, ia, ic] = uniq(E(0, 1));
  assert.deepEqual(sizeOf(C), [0, 1]);
  assert.deepEqual(sizeOf(call('unique', E(0, 3))), [0, 1]);
  assert.equal(call('unique', ''), '');
});

test('unique: texto, lógico e complexo mantêm a classe', () => {
  const [C, ia, ic] = uniq('hello');
  assert.equal(C, 'ehlo');
  same(ia, [[2], [1], [3], [5]], 4, 1);
  same(ic, [[2], [1], [3], [3], [4]], 5, 1);
  const L = call('unique', lg(1, 0, 1, 1));
  assert.equal(classOf(L), 'logical');
  same(L, [[false, true]].map((r) => r.map(Number)), 1, 2);
  // complexo: ordem por módulo e depois ângulo; iguais se re e im iguais; -0i = +0i
  const Z = cx([[1, 0, 1, -1, 0]], [[1, 1, 1, -0, 0]]);
  const [Cz, iaz, icz] = uniq(Z);
  assert.ok(Cz.im, 'resultado complexo');
  // módulos: |1+i| = √2 (duas vezes), |i| = 1, |-1| = 1, |0| = 0  →  0, i (ângulo π/2), -1 (ângulo π), 1+i
  assert.deepEqual(Array.from(Cz.re), [0, 0, -1, 1]);
  assert.deepEqual(Array.from(Cz.im, (v) => v + 0), [0, 1, 0, 1]); // (-0 vale o da ocorrência escolhida)
  same(iaz, [[5], [2], [4], [1]], 4, 1);
  same(icz, [[4], [2], [4], [3], [1]], 5, 1);
  const [Ce] = outs('unique', [makeMatrix(0, 0, null, true)], 1);
  assert.ok(Ce.im !== null && Ce.rows === 0, 'vazio complexo continua complexo');
});

test('unique: NaN complexo é distinto; não altera o argumento; resultado canônico', () => {
  const A = cx([[NaN, 1, NaN]], [[0, 0, 1]]);
  const snap = JSON.stringify([Array.from(A.re), Array.from(A.im)]);
  const [C] = uniq(A);
  assert.equal(C.cols, 3);
  assert.equal(JSON.stringify([Array.from(A.re), Array.from(A.im)]), snap);
  const B = row(3, 1, 2);
  const s2 = JSON.stringify(Array.from(B.re));
  for (const v of uniq(B)) assertCanonical(v);
  assert.equal(JSON.stringify(Array.from(B.re)), s2);
  assert.equal(err(() => call('unique')).code, 'tooFewInputs');
  assert.equal(err(() => outs('unique', [row(1)], 4)).code, 'tooManyOutputs');
});
