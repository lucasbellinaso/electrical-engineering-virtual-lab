// Testes de core/special.js: erfinv, erfcinv, gamma, gammaln, beta, betaln, factorial, nchoosek, e de numeric.js: quantileSorted.
// Referências SciPy/NumPy em tests/fixtures/script-stats-python.json (gerado por scripts/reference/gen_script_stats.py).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { erf, erfc, ndtr, ndtri, erfinv, erfcinv, gamma, gammaln, beta, betaln, factorial, nchoosek } from '../assets/js/core/special.js';
import { quantileSorted, quantile } from '../assets/js/core/numeric.js';

const ref = JSON.parse(await readFile(new URL('./fixtures/script-stats-python.json', import.meta.url), 'utf8')).special;
const rel = (a, b, tol, msg = '') => {
  if (Object.is(a, b)) return;
  assert.ok(Math.abs(a - b) <= tol * Math.max(Math.abs(b), Number.MIN_VALUE), `${msg} ${a} != ${b} (tol relativa ${tol})`);
};
const abs = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} != ${b} (tol absoluta ${tol})`);

test('erfinv e erfcinv: SciPy e identidades erf(erfinv(y)) = y, erfc(erfcinv(y)) = y', () => {
  for (const [y, x] of ref.erfinv) rel(erfinv(y), x, 4e-15, `erfinv(${y})`);
  for (const [y, x] of ref.erfcinv) rel(erfcinv(y), x, 4e-15, `erfcinv(${y})`);
  for (let y = -0.999; y < 1; y += 0.00311) rel(erf(erfinv(y)), y, 1e-15, `erf(erfinv(${y}))`);
  for (const y of [1e-300, 1e-100, 1e-20, 1e-10, 1e-5, 0.01, 0.3, 0.9, 1.2, 1.9, 1.9999999]) {
    const x = erfcinv(y);
    // erfc tem número de condição ≈ 2x²: a comparação admite esse fator
    rel(erfc(x), y, 1e-15 * Math.max(1, 2 * x * x) * 4, `erfc(erfcinv(${y}))`);
  }
  assert.equal(erfinv(0), 0);
  assert.ok(Object.is(erfinv(-0), -0));
  assert.equal(erfinv(1), Infinity);
  assert.equal(erfinv(-1), -Infinity);
  assert.equal(erfcinv(0), Infinity);
  assert.equal(erfcinv(2), -Infinity);
  assert.equal(erfcinv(1), 0);
  for (const bad of [1.0000001, -1.5, NaN]) assert.ok(Number.isNaN(erfinv(bad)), `erfinv(${bad})`);
  for (const bad of [-1e-9, 2.0000001, NaN]) assert.ok(Number.isNaN(erfcinv(bad)), `erfcinv(${bad})`);
  assert.equal(erfinv(-0.3), -erfinv(0.3), 'ímpar');
  rel(erfcinv(0.5), erfinv(0.5), 1e-15, 'erfcinv(1-y) = erfinv(y)');
  assert.throws(() => erfinv('0.5'), TypeError);
});

test('gamma: SciPy, inteiros exatos, polos, reflexão e recorrência', () => {
  for (const [x, g] of ref.gamma) rel(gamma(x), g, 5e-15, `gamma(${x})`);
  for (let n = 1; n <= 171; n++) assert.equal(gamma(n), factorial(n - 1), `gamma(${n}) = (${n - 1})!`);
  assert.equal(gamma(5), 24);
  assert.equal(gamma(1), 1);
  assert.equal(gamma(0), Infinity);
  assert.equal(gamma(-0), -Infinity);
  for (const p of [-1, -2, -10]) assert.equal(gamma(p), Infinity, `polo ${p}`);
  assert.ok(Number.isNaN(gamma(-Infinity)) && Number.isNaN(gamma(NaN)));
  assert.equal(gamma(Infinity), Infinity);
  assert.equal(gamma(171.7), Infinity);
  assert.equal(gamma(172), Infinity);
  assert.ok(gamma(171.5) > 9e307 && Number.isFinite(gamma(171.5)));
  rel(gamma(0.5) ** 2, Math.PI, 1e-15, 'Γ(1/2)² = π');
  for (let x = 0.013; x < 160; x += 0.37) {
    const x1 = Math.fround(x); // x e x + 1 exatos
    rel(gamma(x1 + 1), x1 * gamma(x1), 2e-15, `Γ(x+1) = xΓ(x), x = ${x1}`);
  }
  for (let x = 0.021; x < 0.99; x += 0.049) rel(gamma(x) * gamma(1 - x), Math.PI / Math.sin(Math.PI * x), 4e-15, `reflexão ${x}`);
  assert.ok(gamma(-170.5) < 0 && Math.abs(gamma(-170.5)) < 1e-307); // subfluxo gradual, sinal de (-1)^171
  assert.throws(() => gamma('1'), TypeError);
});

test('gammaln: SciPy, identidades com gamma e valores especiais', () => {
  for (const [x, g] of ref.gammaln) abs(gammaln(x), g, 2e-15 * Math.max(1, Math.abs(g)), `gammaln(${x})`);
  assert.equal(gammaln(1), 0);
  assert.equal(gammaln(2), 0);
  assert.equal(gammaln(0), Infinity);
  assert.equal(gammaln(Infinity), Infinity);
  assert.ok(Number.isNaN(gammaln(NaN)));
  assert.equal(gammaln(-1), Infinity);
  for (const x of [0.2, 1.7, 4.5, 12.25, 90.5]) rel(gammaln(x), Math.log(gamma(x)), 2e-15 * Math.max(1, Math.abs(Math.log(gamma(x)))) / Math.abs(Math.log(gamma(x))), `ln Γ(${x})`);
  assert.ok(Number.isFinite(gammaln(200)) && !Number.isFinite(gamma(200)), 'gammaln(200) não transborda onde gamma transborda');
  // x < 0: ln|Γ(x)|
  rel(gammaln(-0.5), Math.log(Math.abs(gamma(-0.5))), 4e-15);
  rel(gammaln(-2.7), Math.log(Math.abs(gamma(-2.7))), 4e-15);
});

test('beta, betaln: SciPy, simetria, casos especiais', () => {
  for (const [a, b, v] of ref.beta) rel(beta(a, b), v, 1e-14, `beta(${a},${b})`);
  for (const [a, b, v] of ref.betaln) abs(betaln(a, b), v, 2e-14 * Math.max(1, Math.abs(v)), `betaln(${a},${b})`);
  rel(beta(3.5, 7.25), beta(7.25, 3.5), 1e-14);
  assert.equal(beta(1, 1), 1);
  rel(beta(1, 5), 1 / 5, 1e-15, 'B(1,w) = 1/w');
  assert.equal(beta(0, 3), Infinity);
  assert.equal(betaln(0, 3), Infinity);
  assert.ok(Number.isNaN(beta(-1, 2)) && Number.isNaN(betaln(2, -1)) && Number.isNaN(beta(NaN, 1)));
  assert.ok(beta(400, 400) < 1e-200 && beta(400, 400) > 0, 'via exp(betaln) sem NaN');
});

test('factorial e nchoosek', () => {
  assert.equal(factorial(0), 1);
  assert.equal(factorial(1), 1);
  assert.equal(factorial(5), 120);
  assert.equal(factorial(20), 2432902008176640000);
  rel(factorial(170), 7.257415615307994e306, 1e-15);
  assert.equal(factorial(171), Infinity);
  assert.equal(factorial(Infinity), Infinity);
  for (const bad of [-1, 2.5, NaN]) assert.ok(Number.isNaN(factorial(bad)), `factorial(${bad})`);
  for (const [n, k, c] of ref.comb) assert.equal(nchoosek(n, k), c, `C(${n},${k})`);
  assert.equal(nchoosek(5, 0), 1);
  assert.equal(nchoosek(5, 5), 1);
  assert.equal(nchoosek(0, 0), 1);
  assert.equal(nchoosek(7, 3), nchoosek(7, 4), 'simetria');
  assert.equal(nchoosek(1e20, 1), 1e20);
  assert.equal(nchoosek(2 ** 53 + 2, 2) > 4e31, true);
  assert.equal(nchoosek(1030, 515), Infinity);
  assert.equal(nchoosek(1e9, 500000000), Infinity);
  assert.equal(nchoosek(60, 30), 118264581564861424, 'um só arredondamento (exato abaixo de 2^53 não se aplica aqui)');
  for (const [n, k] of [[3, 5], [-1, 0], [5, -1], [2.5, 1], [5, 1.5], [NaN, 1]]) assert.ok(Number.isNaN(nchoosek(n, k)), `C(${n},${k})`);
  // identidade de Pascal
  for (let n = 1; n < 40; n++) for (let k = 1; k < n; k++) assert.equal(nchoosek(n, k), nchoosek(n - 1, k - 1) + nchoosek(n - 1, k));
  // gamma(n+1) = n!
  for (let n = 0; n <= 170; n += 7) assert.equal(gamma(n + 1), factorial(n));
});

test('quantileSorted: método 5 (MATLAB/Octave) e método 7 (NumPy)', () => {
  const s = [1, 2, 3, 4];
  assert.equal(quantileSorted(s, 0.25), 1.5);
  assert.equal(quantileSorted(s, 0.5), 2.5);
  assert.equal(quantileSorted(s, 0.75), 3.5);
  assert.equal(quantileSorted(s, 0), 1);
  assert.equal(quantileSorted(s, 0.125), 1, 'em 0.5/n o mínimo');
  assert.equal(quantileSorted(s, 0.1), 1, 'abaixo de 0.5/n o mínimo');
  assert.equal(quantileSorted(s, 0.9), 4, 'acima de 1 - 0.5/n o máximo');
  assert.equal(quantileSorted(s, 1), 4);
  assert.equal(quantileSorted(s, 0.25, 7), 1.75);
  assert.equal(quantileSorted(s, 0.25, 7), quantile(s, 0.25), 'método 7 é o do quantile do core');
  assert.equal(quantileSorted([7], 0.3), 7);
  assert.ok(Number.isNaN(quantileSorted([], 0.5)));
  assert.equal(quantileSorted([1, Infinity], 0.5), Infinity);
  assert.equal(quantileSorted([-Infinity, 1], 0.5), -Infinity);
  assert.equal(quantileSorted([Infinity, Infinity], 0.5), Infinity);
  assert.throws(() => quantileSorted(s, 1.1), RangeError);
  assert.throws(() => quantileSorted(s, NaN), RangeError);
  assert.throws(() => quantileSorted(s, 0.5, 6), RangeError);
  assert.throws(() => quantileSorted('abc', 0.5), TypeError);
});

test('ndtri/ndtr: exatidão usada por norminv e normcdf', () => {
  for (const [p, x] of ref.ndtri) rel(ndtri(p), x, 1e-14, `ndtri(${p})`);
  for (let p = 0.001; p < 1; p += 0.0137) rel(ndtr(ndtri(p)), p, 1e-14, `ndtr(ndtri(${p}))`);
});
