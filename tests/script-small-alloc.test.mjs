import test from 'node:test';
import assert from 'node:assert/strict';
import { newReal, makeMatrix } from '../assets/js/script/runtime/value.js';
import { plus, minus, times, rdivide, mtimes } from '../assets/js/script/runtime/ops.js';
import { numericBytes } from '../assets/js/script/exec/parfor-data.js';

test('newReal: vetores novos, zerados, sem sobreposição, em todos os tamanhos', () => {
  const live = [];
  for (let round = 0; round < 3000; round++) {
    const n = (round * 37) % 300;
    const a = newReal(n);
    assert.ok(a instanceof Float64Array);
    assert.equal(a.length, n);
    assert.equal(a.byteLength, 8 * n);
    assert.ok(a.every((v) => v === 0));
    a.fill(round + 1);
    live.push([a, round + 1]);
  }
  for (const [a, v] of live) assert.ok(a.every((x) => x === v), 'nenhum vetor foi sobrescrito por outro');
});

test('newReal: slice, set e structuredClone copiam só o vetor', () => {
  const a = newReal(12); a.set(Array.from({ length: 12 }, (_, i) => i));
  const b = a.slice(); b[0] = 99; assert.equal(a[0], 0);
  const c = structuredClone(a); assert.deepEqual(Array.from(c), Array.from(a)); c[1] = 7; assert.equal(a[1], 1);
});

test('numericBytes conta só os elementos da matriz (vista de bloco)', () => {
  assert.equal(numericBytes(makeMatrix(3, 4)), 96);
  assert.equal(numericBytes(makeMatrix(1, 1000)), 8000);
});

// Referência: broadcasting genérico, elemento a elemento, para comparar com os laços reais rápidos.
function ref(A, B, f) {
  const rows = A.rows === B.rows ? A.rows : A.rows === 1 ? B.rows : A.rows;
  const cols = A.cols === B.cols ? A.cols : A.cols === 1 ? B.cols : A.cols;
  const out = [];
  for (let j = 0; j < cols; j++) for (let i = 0; i < rows; i++) {
    const a = A.re[(A.cols === 1 ? 0 : j * A.rows) + (A.rows === 1 ? 0 : i)], b = B.re[(B.cols === 1 ? 0 : j * B.rows) + (B.rows === 1 ? 0 : i)];
    out.push(f(a, b));
  }
  return { rows, cols, out };
}
const special = [0, -0, 1, -2.5, 1e308, -1e-308, Infinity, -Infinity, NaN, 3.141592653589793];
const mat = (r, c, seed) => { const m = makeMatrix(r, c); for (let k = 0; k < r * c; k++) m.re[k] = special[(k * 7 + seed) % special.length] * ((k % 3) + 1); return m; };
const flat = (v) => (typeof v === 'number' ? [v] : Array.from(v.re));

test('+ - .* ./ reais: mesmo resultado bit a bit do broadcasting genérico (inclui -0, Inf, NaN)', () => {
  const shapes = [[[3, 4], [3, 4]], [[3, 4], [1, 1]], [[1, 1], [3, 4]], [[3, 1], [1, 4]], [[1, 4], [3, 1]], [[3, 4], [1, 4]], [[3, 4], [3, 1]], [[12, 1], [12, 1]], [[0, 3], [1, 1]]];
  const ops = [[plus, (a, b) => a + b], [minus, (a, b) => a - b], [times, (a, b) => a * b], [rdivide, (a, b) => a / b]];
  let seed = 0;
  for (const [[ra, ca], [rb, cb]] of shapes) for (const [op, f] of ops) {
    const A = mat(ra, ca, seed++), B = mat(rb, cb, seed++);
    const r = ref(A, B, f), got = op(A, B), g = flat(got);
    assert.equal(g.length, r.out.length);
    for (let k = 0; k < g.length; k++) assert.ok(Object.is(g[k], r.out[k]), `${op.name} ${ra}x${ca} ${rb}x${cb} k=${k}: ${g[k]} != ${r.out[k]}`);
  }
});

test('mtimes real: mesma ordem de somas (bit a bit) e propagação de NaN com Inf·0', () => {
  for (const [m, p, n] of [[3, 4, 2], [12, 12, 1], [1, 12, 25], [12, 25, 1], [5, 1, 5]]) {
    const A = mat(m, p, m), B = mat(p, n, n);
    const want = new Float64Array(m * n);
    for (let j = 0; j < n; j++) for (let l = 0; l < p; l++) for (let i = 0; i < m; i++) want[j * m + i] += A.re[l * m + i] * B.re[j * p + l];
    const g = flat(mtimes(A, B));
    for (let k = 0; k < want.length; k++) assert.ok(Object.is(g[k], want[k]), `${m}x${p}*${p}x${n} k=${k}`);
  }
  const A = makeMatrix(2, 2); A.re.set([Infinity, 0, 0, 1]);
  const B = makeMatrix(2, 1); B.re.set([0, 1]);
  assert.ok(Number.isNaN(flat(mtimes(A, B))[0]));
});
