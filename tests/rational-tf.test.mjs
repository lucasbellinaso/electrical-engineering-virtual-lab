// Função de transferência racional estruturada e realização escalada (assets/js/core/rational-tf.js).
// A realização é conferida por reconstrução independente: ss2tf (núcleo) devolve Ĥ(p) e, com p = s/ω0, deve reproduzir H(s);
// H(jω) da realização, C(jω/ω0·I − A)⁻¹B + D por eliminação de Gauss complexa escrita aqui, deve coincidir com a forma fechada.
import test from 'node:test';
import assert from 'node:assert/strict';
import {rationalTF, realizeRationalTF, evalRationalTF, dcGainRationalTF, originPoleCount, polesZerosRationalTF, frequencyScale, RATIONAL_TF_LIMITS}
  from '../assets/js/core/rational-tf.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${msg ?? ''} ${a} vs ${b}`);

// H(jω) da realização: resolve (jω/ω0·I − A) x = B por Gauss complexo com pivotamento parcial.
function realizationAt(r, omega) {
  const n = r.n;
  if (!n) return [r.D, 0];
  const M = Array.from({length: n}, (_, i) => Array.from({length: n}, (_, j) => [-r.A[i][j], i === j ? omega / r.omega0 : 0]));
  const b = r.B.map((v) => [v, 0]);
  const mul = (a, c) => [a[0] * c[0] - a[1] * c[1], a[0] * c[1] + a[1] * c[0]];
  const dv = (a, c) => { const d = c[0] * c[0] + c[1] * c[1]; return [(a[0] * c[0] + a[1] * c[1]) / d, (a[1] * c[0] - a[0] * c[1]) / d]; };
  for (let k = 0; k < n; k++) {
    let p = k; for (let i = k + 1; i < n; i++) if (Math.hypot(...M[i][k]) > Math.hypot(...M[p][k])) p = i;
    [M[k], M[p]] = [M[p], M[k]]; [b[k], b[p]] = [b[p], b[k]];
    for (let i = k + 1; i < n; i++) {
      const f = dv(M[i][k], M[k][k]);
      for (let j = k; j < n; j++) { const t = mul(f, M[k][j]); M[i][j] = [M[i][j][0] - t[0], M[i][j][1] - t[1]]; }
      const t = mul(f, b[k]); b[i] = [b[i][0] - t[0], b[i][1] - t[1]];
    }
  }
  const x = new Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i];
    for (let j = i + 1; j < n; j++) { const t = mul(M[i][j], x[j]); s = [s[0] - t[0], s[1] - t[1]]; }
    x[i] = dv(s, M[i][i]);
  }
  let y = [r.D, 0];
  for (let j = 0; j < n; j++) y = [y[0] + r.C[j] * x[j][0], y[1] + r.C[j] * x[j][1]];
  return y;
}

test('rationalTF: validation, normalization, exact cancellation of s^k only', () => {
  const h = rationalTF([2, 4], [4, 2, 8]);
  assert.deepEqual(h.num, [0.5, 1]);
  assert.deepEqual(h.den, [1, 0.5, 2]);
  assert.equal(h.order, 2); assert.equal(h.relativeDegree, 1);
  assert.ok(Object.isFrozen(h) && Object.isFrozen(h.num));
  const c = rationalTF([1, 0], [1, 1, 0]);              // s/(s²+s) = 1/(s+1)
  assert.deepEqual([c.num, c.den], [[1], [1, 1]]);
  const k = rationalTF([1, 1], [1, 1]);                 // (s+1)/(s+1): not cancelled
  assert.equal(k.order, 1);
  const zero = rationalTF([0], [1, 2, 3]);
  assert.deepEqual([zero.num, zero.den, zero.order], [[0], [1], 0]);
  assert.deepEqual(rationalTF([0, 0, 3], [0, 2, 1]).den, [1, 0.5]);   // leading zeros trimmed
  assert.throws(() => rationalTF([1, 0, 0], [1, 1]), (e) => e.code === 'TF_IMPROPER');
  assert.throws(() => rationalTF([1], Array(10).fill(1)), (e) => e.code === 'TF_ORDER');
  assert.equal(RATIONAL_TF_LIMITS.maxOrder, 8);
  assert.equal(rationalTF([1], Array(10).fill(1), {maxOrder: 9}).order, 9);
  assert.throws(() => rationalTF([1], [0, 0]), RangeError);
  assert.throws(() => rationalTF([NaN], [1]), RangeError);
  assert.throws(() => rationalTF([1], [Infinity, 1]), RangeError);
  assert.throws(() => rationalTF('1', [1]), TypeError);
  assert.throws(() => rationalTF([1], [1], {maxOrder: -1}), RangeError);
});

test('rationalTF: DC gain, origin poles, poles and zeros', () => {
  assert.deepEqual(dcGainRationalTF(rationalTF([3], [2, 4])), {value: 0.75, singular: false});
  const integ = rationalTF([1], [1, 0]);
  const g = dcGainRationalTF(integ);
  assert.equal(g.singular, true); assert.ok(Number.isNaN(g.value));
  assert.equal(originPoleCount(integ), 1);
  assert.equal(originPoleCount(rationalTF([1], [1, 0, 0])), 2);
  assert.equal(originPoleCount(rationalTF([1], [1, 1])), 0);
  assert.equal(dcGainRationalTF(rationalTF([1, 0], [1, 5])).value, 0);   // filtered derivative: H(0) = 0
  const {poles, zeros} = polesZerosRationalTF(rationalTF([1, 3], [1, 3, 2]));
  const sorted = poles.map((p) => p[0]).sort((a, b) => a - b);
  close(sorted[0], -2, 1e-12); close(sorted[1], -1, 1e-12); close(zeros[0][0], -3, 1e-12);
  assert.deepEqual(polesZerosRationalTF(rationalTF([2], [1])), {poles: [], zeros: []});
});

test('frequencyScale: geometric mean of nonzero poles, high-frequency gain for poles at the origin', () => {
  close(frequencyScale(rationalTF([1], [1, 2e3, 1e6])), 1e3, 1e-14);
  close(frequencyScale(rationalTF([1], [1, 6283.185307179586])), 6283.185307179586, 1e-14);
  close(frequencyScale(rationalTF([5e4], [1, 0])), 5e4, 1e-14);        // K/s
  close(frequencyScale(rationalTF([1e6], [1, 0, 0])), 1e3, 1e-14);     // K/s²
  close(frequencyScale(rationalTF([1, 1e3], [1, 0, 1e6, 0])), 1e3, 1e-14); // s(s²+1e6): nonzero part
  assert.equal(frequencyScale(rationalTF([1, 0], [1, 0])), 1);         // cancelled: order 0
  assert.equal(frequencyScale(rationalTF([1, 1, 0], [1, 0, 0])), 1);   // (s+1)/s after cancel: pole at 0, n = m
});

test('realizeRationalTF reproduces H(jω) and H(s) for reference cases (independent check)', () => {
  const W = 2 * Math.PI * 1e3, wn = 2 * Math.PI * 2000, p1 = 2 * Math.PI * 500, z = 2 * Math.PI * 3000, a = 0.4 * wn, b = wn * wn, K = p1 * b / z;
  const cases = [
    ['integrator', [1], [1, 0], (w) => [0, -1 / w]],
    ['K/s', [5e4], [1, 0], (w) => [0, -5e4 / w]],
    ['lowpass 1', [1], [1 / W, 1], (w) => { const d = 1 + (w / W) ** 2; return [1 / d, -(w / W) / d]; }],
    ['lowpass 2', [W * W], [1, 0.6 * W, W * W], (w) => { const re = W * W - w * w, im = 0.6 * W * w, d = re * re + im * im; return [W * W * re / d, -W * W * im / d]; }],
    ['filtered derivative', [1, 0], [1 / W, 1], (w) => { const d = 1 + (w / W) ** 2; return [w * w / W / d, w / d]; }],
    ['order 3', [K, K * z], [1, a + p1, b + a * p1, p1 * b], (w) => {
      // product of the factors, evaluated factor by factor
      const m = (x, y) => [x[0] * y[0] - x[1] * y[1], x[0] * y[1] + x[1] * y[0]];
      const inv = (x) => { const d = x[0] * x[0] + x[1] * x[1]; return [x[0] / d, -x[1] / d]; };
      return m([K, 0], m([z, w], inv(m([p1, w], [b - w * w, a * w]))));
    }],
    ['gain', [-3], [1], () => [-3, 0]],
  ];
  for (const [name, num, den, ref] of cases) {
    const h = rationalTF(num, den), r = realizeRationalTF(h);
    for (const f of [1, 30, 300, 1e3, 3e3, 1e4, 1e5]) {
      const w = 2 * Math.PI * f, want = ref(w), mag = Math.hypot(...want);
      for (const got of [evalRationalTF(h, w), realizationAt(r, w)]) {
        assert.ok(Math.hypot(got[0] - want[0], got[1] - want[1]) <= 1e-12 * mag, `${name} at ${f} Hz: ${got} vs ${want}`);
      }
    }
    assert.ok(r.omega0 > 0 && r.sigma > 0);
    for (const v of r.A.flat()) assert.ok(Math.abs(v) < 10, `${name}: time-scaled A coefficient ${v} is O(1)`);
    if (r.n) assert.ok(Math.max(...r.C.map(Math.abs)) === 1 || r.C.every((v) => v === 0), `${name}: C normalized by sigma`);
  }
});

test('realizeRationalTF: scaled controllable form, direct term and order 0', () => {
  const r = realizeRationalTF(rationalTF([1e6], [1, 2e3, 1e6]));
  assert.deepEqual(r.A, [[-2, -1], [1, 0]]); assert.deepEqual(r.B, [1, 0]); assert.deepEqual(r.C, [0, 1]);
  assert.equal(r.D, 0); assert.equal(r.omega0, 1e3); assert.equal(r.sigma, 1);
  const g = realizeRationalTF(rationalTF([2], [4]));
  assert.deepEqual([g.n, g.D, g.A, g.B, g.C], [0, 0.5, [], [], []]);
  const W = 1e4, d = realizeRationalTF(rationalTF([1, 0], [1 / W, 1]));   // s/(1+s/W) = W − W²/(s+W)
  assert.equal(d.D, W); close(d.A[0][0], -1, 1e-15); close(d.B[0] * d.C[0], -W, 1e-12);
  assert.throws(() => realizeRationalTF({num: [1]}), TypeError);
});
