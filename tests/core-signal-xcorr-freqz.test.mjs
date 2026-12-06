import test from 'node:test';
import assert from 'node:assert/strict';
import { xcorr, freqz, fft } from '../assets/js/core/signal.js';

// Contrato do núcleo: vetores JS (números ou {re, im}); a conferência numérica contra a soma direta e contra a avaliação
// direta de B/A está também em tests/script-runtime-fn-signal.test.mjs, pelo registro.

test('xcorr: autocorrelação de [1 2 3] e correlação cruzada com atraso', () => {
  const a = xcorr([1, 2, 3]);
  assert.deepEqual(a.r, [3, 8, 14, 8, 3]);
  assert.deepEqual(a.lags, [-2, -1, 0, 1, 2]);
  // r_xy(m) = Σ x(n+m) y(n): x = y atrasado de 1 → pico em m = 1
  const c = xcorr([0, 1, 2, 3], [1, 2, 3, 0]);
  assert.equal(c.lags[c.r.indexOf(Math.max(...c.r))], 1);
  assert.equal(Math.max(...c.r), 14);
});

test('xcorr: modos de escala e maxlag', () => {
  const x = [1, 2, 3];
  assert.deepEqual(xcorr(x, null, { scale: 'biased' }).r, [3, 8, 14, 8, 3].map((v) => v / 3));
  assert.deepEqual(xcorr(x, undefined, { scale: 'unbiased' }).r, [3 / 1, 8 / 2, 14 / 3, 8 / 2, 3 / 1]);
  const co = xcorr(x, null, { scale: 'coeff' }).r;
  assert.equal(co[2], 1);
  assert.ok(Math.abs(co[0] - 3 / 14) < 1e-16);
  assert.deepEqual(xcorr(x, null, { maxlag: 1 }).r, [8, 14, 8]);
  assert.deepEqual(xcorr(x, null, { maxlag: 0 }).lags, [0]);
  assert.deepEqual(xcorr(x, null, { maxlag: 4 }).r, [0, 0, 3, 8, 14, 8, 3, 0, 0]);
  // unbiased: divisor 1 quando N - |m| <= 0 (valores já nulos)
  assert.deepEqual(xcorr([1, 2], null, { maxlag: 3, scale: 'unbiased' }).r, [0, 0, 2, 2.5, 2, 0, 0]);
});

test('xcorr: complexos devolvem {re, im}; x e y de tamanhos diferentes', () => {
  const r = xcorr([{ re: 0, im: 1 }], [{ re: 1, im: 0 }]); // r(0) = x·conj(y) = i
  assert.deepEqual(r.r, [{ re: 0, im: 1 }]);
  const s = xcorr([1, 2, 3], [1]); // y completado com zeros: N = 3
  assert.deepEqual(s.r, [0, 0, 1, 2, 3]);
  assert.deepEqual(s.lags, [-2, -1, 0, 1, 2]);
});

test('xcorr: caminho por FFT concorda com o direto (mesmos dados, limiar contornado por tamanho)', () => {
  const n = 1400;
  const x = Array.from({ length: n }, (_, i) => Math.sin(0.01 * i * i) + 0.1 * Math.cos(i));
  const big = xcorr(x); // 2799 atrasos × 1400 > 2e6: FFT
  for (const m of [-1399, -700, -1, 0, 1, 33, 1000, 1399]) {
    let ref = 0;
    for (let k = Math.max(0, -m); k < Math.min(n, n - m); k++) ref += x[k + m] * x[k];
    assert.ok(Math.abs(big.r[m + 1399] - ref) <= 1e-11 * 700, `m=${m}`);
  }
  // com maxlag pequeno (soma direta) os mesmos atrasos coincidem
  const small = xcorr(x, null, { maxlag: 5 });
  for (let m = -5; m <= 5; m++) assert.ok(Math.abs(small.r[m + 5] - big.r[m + 1399]) <= 1e-11 * 700);
});

test('xcorr: validação', () => {
  assert.throws(() => xcorr([]), RangeError);
  assert.throws(() => xcorr([1], []), RangeError);
  assert.throws(() => xcorr([1, NaN]), TypeError);
  assert.throws(() => xcorr('a'), TypeError);
  assert.throws(() => xcorr([1, 2], null, { maxlag: -1 }), RangeError);
  assert.throws(() => xcorr([1, 2], null, { maxlag: 1.5 }), RangeError);
  assert.throws(() => xcorr([1, 2], null, { scale: 'foo' }), RangeError);
  assert.throws(() => xcorr([1, 2], null, null), TypeError);
  assert.ok(Number.isNaN(xcorr([0, 0], null, { scale: 'coeff' }).r[0])); // 0/0
});

test('freqz: grade [0, π), valores analíticos e vetor de frequências', () => {
  const f = freqz([1, 1], [1], 4);
  assert.deepEqual(f.w, [0, Math.PI / 4, Math.PI / 2, (3 * Math.PI) / 4]);
  assert.deepEqual(f.h[0], { re: 2, im: 0 });
  assert.ok(Math.abs(f.h[2].re - 1) < 1e-15 && Math.abs(f.h[2].im + 1) < 1e-15); // 1 + e^{-jπ/2} = 1 - j
  assert.equal(freqz([1]).h.length, 512);
  const g = freqz([1, 0, 0.5], undefined, [0, 1, 2, -1]);
  assert.deepEqual(g.w, [0, 1, 2, -1]);
  assert.ok(Math.abs(g.h[1].re - (1 + 0.5 * Math.cos(2))) < 1e-15 && Math.abs(g.h[1].im + 0.5 * Math.sin(2)) < 1e-15);
});

test('freqz: coincide com a DFT dos coeficientes nas frequências 2πk/N (FIR)', () => {
  const b = [1, -2, 0.5, 3, 0, -1];
  const N = 16;
  const spec = fft(b.concat(new Array(N - b.length).fill(0)));
  const w = Array.from({ length: N }, (_, k) => (2 * Math.PI * k) / N);
  const h = freqz(b, [1], w).h;
  h.forEach((z, k) => { assert.ok(Math.abs(z.re - spec[k].re) < 1e-13 && Math.abs(z.im - spec[k].im) < 1e-13, `k=${k}`); });
});

test('freqz: validação e polo no círculo unitário (IEEE)', () => {
  assert.throws(() => freqz([]), RangeError);
  assert.throws(() => freqz([1], []), RangeError);
  assert.throws(() => freqz([1], [1], 0), RangeError);
  assert.throws(() => freqz([1], [1], 2.5), RangeError);
  assert.throws(() => freqz([1], [1], [1]), RangeError); // vetor com 1 elemento
  assert.throws(() => freqz([1], [1], [0, NaN]), TypeError);
  assert.throws(() => freqz([1, Infinity]), TypeError);
  const p = freqz([1], [1, -1], 2); // A(1) = 0 em ω = 0
  assert.equal(p.h[0].re, Infinity);
  assert.ok(Number.isFinite(p.h[1].re));
  assert.ok(Number.isNaN(freqz([0], [1, -1], 2).h[0].re)); // 0/0
});
