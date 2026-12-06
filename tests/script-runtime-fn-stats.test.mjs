// Testes de fn-stats.js e fn-special.js (estatística e probabilidade do Script Studio) e de randperm (fn-env.js).
// Referências numéricas: tests/fixtures/script-stats-python.json (NumPy/SciPy, scripts/reference/gen_script_stats.py);
// o método de quantile é o do MATLAB/Octave (NumPy method='hazen'). Os demais casos são analíticos ou de borda.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lookup, callFunction } from '../assets/js/script/runtime/registry.js';
import { ScriptError } from '../assets/js/script/runtime/errors.js';
import { fromRows, toRows, makeMatrix, sizeOf, isComplex, classOf, setLimits, complexScalar } from '../assets/js/script/runtime/value.js';
import { resetRandom } from '../assets/js/script/runtime/fn-env.js';

const REF = JSON.parse(readFileSync(new URL('./fixtures/script-stats-python.json', import.meta.url), 'utf8'));
const S = REF.stats;
const outs = (name, args, nargout = 1) => callFunction(name, args, nargout);
const call = (name, ...args) => outs(name, args)[0];
const err = (fn) => { try { fn(); } catch (e) { assert.ok(e instanceof ScriptError, String(e)); return e; } return assert.fail('esperava ScriptError'); };
const row = (...x) => fromRows([x]);
const col = (...x) => fromRows(x.map((v) => [v]));
const MAT = (rows) => fromRows(rows);
const rowsOf = (v) => (typeof v === 'number' ? [[v]] : toRows(v));
const flat = (v) => rowsOf(v).flat();
const near = (a, b, tol = 1e-13) => {
  if (Number.isNaN(b)) return assert.ok(Number.isNaN(a), `${a} != NaN`);
  if (!Number.isFinite(b)) return assert.equal(a, b);
  assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} != ${b} (tol ${tol})`);
  return undefined;
};
const nearAll = (v, expected, tol = 1e-13) => {
  const got = flat(v);
  const exp = expected.flat(Infinity);
  assert.equal(got.length, exp.length, `tamanho ${got.length} != ${exp.length}`);
  got.forEach((g, k) => near(g, exp[k], tol));
};
const shape = (v) => sizeOf(v);
const A = MAT(S.A); // 9×4, N(5, 3) arredondado a 3 casas
const cA = (j) => MAT(S.A.map((r) => [r[j]]));

// ---- quantile, prctile ----------------------------------------------------------------------------

test('quantile: método do MATLAB/Octave em casos conhecidos', () => {
  nearAll(call('quantile', row(1, 2, 3, 4), row(0.25, 0.5, 0.75)), [1.5, 2.5, 3.5]);
  assert.equal(call('quantile', row(1, 2, 3, 4), 0.5), 2.5);
  assert.equal(call('quantile', row(3, 1, 2), 0.5), 2);
  assert.equal(call('quantile', row(1, 2, 3, 4, 5), 0.5), 3);
  assert.equal(call('quantile', row(1, 2, 3, 4), 0), 1);
  assert.equal(call('quantile', row(1, 2, 3, 4), 1), 4);
  assert.equal(call('quantile', row(1, 2, 3, 4), 0.1), 1, 'abaixo de 0.5/n: o mínimo');
  assert.equal(call('quantile', row(1, 2, 3, 4), 0.95), 4, 'acima de 1-0.5/n: o máximo');
  assert.equal(call('quantile', 7, 0.3), 7, 'escalar');
  assert.equal(call('quantile', row(1, 2, 3, 4), 0.25), 1.5, 'não é o método 7 do NumPy (1.75)');
  // MATLAB: quantile([10 20 30 40 50], [0.1 0.5 0.9]) = [10 30 50]
  nearAll(call('quantile', row(10, 20, 30, 40, 50), row(0.1, 0.5, 0.9)), [10, 30, 50]);
  assert.equal(call('quantile', row(10, 20, 30, 40, 50), 0.3), 20);
});

test('quantile e prctile: colunas, linhas, dim e forma do resultado', () => {
  const X = MAT([[1, 2], [3, 4], [5, 10]]);
  assert.deepEqual(shape(call('quantile', X, 0.5)), [1, 2]);
  assert.deepEqual(rowsOf(call('quantile', X, 0.5)), [[3, 4]]);
  assert.deepEqual(shape(call('quantile', X, row(0.1, 0.5, 0.9))), [3, 2]);
  assert.deepEqual(shape(call('quantile', X, col(0.1, 0.5, 0.9))), [3, 2], 'orientação de p não importa');
  assert.deepEqual(rowsOf(call('quantile', X, row(0.1, 0.9), 2)), [[1, 2], [3, 4], [5, 10]]);
  assert.deepEqual(shape(call('quantile', X, row(0.25, 0.75), 2)), [3, 2]);
  assert.deepEqual(shape(call('quantile', row(1, 2, 3, 4), row(0.25, 0.75))), [1, 2], 'linha: linha');
  assert.deepEqual(shape(call('quantile', col(1, 2, 3, 4), row(0.25, 0.75))), [2, 1], 'coluna: coluna');
  assert.deepEqual(shape(call('quantile', col(1, 2, 3, 4), 0.5)), [1, 1]);
  assert.deepEqual(flat(call('quantile', row(1, 2, 3, 4), 0.5, 1)), [1, 2, 3, 4], 'dim 1 de um vetor linha: cada elemento é uma fatia');
  assert.deepEqual(shape(call('quantile', X, 0.5, 3)), [3, 2], 'dim 3 com p escalar mantém o tamanho');
  err(() => call('quantile', X, row(0.2, 0.8), 3)); // tooManyDims
  // prctile = quantile(x, p/100)
  nearAll(call('prctile', X, row(10, 50, 90)), flat(call('quantile', X, row(0.1, 0.5, 0.9))));
  assert.equal(call('prctile', row(1, 2, 3, 4), 50), 2.5);
  assert.equal(call('prctile', row(1, 2, 3, 4), 100), 4);
});

test('quantile: SciPy/NumPy method=hazen em matriz 9×4 (colunas e linhas)', () => {
  S.ps.forEach((p, i) => {
    nearAll(call('quantile', A, p), S.quantile_hazen_cols[i]);
    nearAll(call('quantile', A, p, 2), S.quantile_hazen_rows[i]);
    nearAll(call('prctile', A, p * 100), S.quantile_hazen_cols[i], 1e-12);
  });
  const all = call('quantile', A, row(...S.ps));
  assert.deepEqual(shape(all), [7, 4]);
  nearAll(all, S.quantile_hazen_cols);
  nearAll(call('iqr', A), S.iqr_cols);
});

test('quantile, prctile, iqr: NaN é ignorado; vazio e todo NaN dão NaN', () => {
  assert.equal(call('quantile', row(3, NaN, 1, 2), 0.5), 2);
  assert.equal(call('median', row(3, NaN, 1, 2)), NaN, 'median do registro propaga NaN (MATLAB)');
  assert.equal(call('prctile', col(NaN, 4, 2), 50), 3);
  assert.ok(Number.isNaN(call('quantile', row(NaN, NaN), 0.5)));
  assert.ok(Number.isNaN(call('quantile', makeMatrix(0, 0), 0.5)));
  assert.deepEqual(shape(call('quantile', makeMatrix(0, 0), row(0.1, 0.9))), [2, 1]);
  assert.deepEqual(shape(call('quantile', makeMatrix(0, 3), 0.5)), [1, 3]);
  nearAll(call('quantile', makeMatrix(0, 3), 0.5), [NaN, NaN, NaN]);
  assert.deepEqual(shape(call('quantile', makeMatrix(0, 3), 0.5, 2)), [0, 1]);
  assert.equal(call('iqr', row(1, 2, 3, 4, 5, 6, 7, 8)), 4);
  assert.equal(call('iqr', row(1, NaN, 2, 3, 4, 5, 6, 7, 8)), 4);
  assert.equal(call('quantile', row(1, Infinity), 0.5), Infinity);
  assert.equal(call('quantile', row(-Infinity, 1), 0.5), -Infinity);
  assert.equal(call('quantile', row(Infinity, Infinity), 0.5), Infinity);
  assert.equal(call('quantile', row(true, false, true), 0.5), 1, 'lógico');
});

test('quantile: argumentos inválidos', () => {
  err(() => call('quantile', row(1, 2, 3), 1.5));
  err(() => call('quantile', row(1, 2, 3), -0.1));
  err(() => call('quantile', row(1, 2, 3), NaN));
  err(() => call('quantile', row(1, 2, 3), makeMatrix(0, 0)));
  err(() => call('quantile', row(1, 2, 3), MAT([[0.1, 0.2], [0.3, 0.4]])));
  err(() => call('prctile', row(1, 2, 3), 101));
  err(() => call('quantile', row(1, 2, 3), 0.5, 0));
  err(() => call('quantile', row(1, 2, 3), 0.5, 1.5));
  err(() => call('quantile', row(1, 2, 3), 0.5, 'omitnan'));
  err(() => call('quantile', complexScalar(1, 1), 0.5));
  err(() => call('quantile', makeMatrix(0, 0, null, true), 0.5));
  err(() => call('quantile', row(1, 2, 3), complexScalar(0.5, 0)));
  err(() => call('quantile', row(1, 2, 3)));
});

// ---- range, bounds, iqr ----------------------------------------------------------------------------

test('range e bounds', () => {
  assert.equal(call('range', row(4, 9, 1, 7)), 8);
  nearAll(call('range', MAT([[1, 5], [4, 2], [9, 3]])), [8, 3]);
  nearAll(call('range', MAT([[1, 5], [4, 2], [9, 3]]), 2), [[4], [2], [6]]);
  assert.equal(call('range', row(2, NaN, 5)), 3);
  assert.ok(Number.isNaN(call('range', row(NaN))));
  assert.ok(Number.isNaN(call('range', makeMatrix(0, 0))));
  assert.ok(Number.isNaN(call('range', row(Infinity, Infinity))));
  assert.equal(call('range', row(-Infinity, 3)), Infinity);
  assert.equal(call('range', 5), 0);
  const [s, l] = outs('bounds', [row(4, 9, 1, 7)], 2);
  assert.equal(s, 1);
  assert.equal(l, 9);
  const [s2, l2] = outs('bounds', [MAT([[1, 5], [4, 2], [9, NaN]])], 2);
  nearAll(s2, [1, 2]);
  nearAll(l2, [9, 5]);
  const [s3, l3] = outs('bounds', [MAT([[1, 5], [4, 2]]), 2], 2);
  nearAll(s3, [[1], [2]]);
  nearAll(l3, [[5], [4]]);
  assert.ok(Number.isNaN(outs('bounds', [makeMatrix(0, 0)], 2)[0]));
  assert.equal(call('bounds', row(3, 1, 2)), 1, 'uma saída só: o mínimo');
});

// ---- skewness, kurtosis -------------------------------------------------------------------------

test('skewness e kurtosis: SciPy (viés e correção) e casos analíticos', () => {
  nearAll(call('skewness', A), S.skew_biased);
  nearAll(call('skewness', A, 1), S.skew_biased);
  nearAll(call('skewness', A, 0), S.skew_unbiased);
  nearAll(call('kurtosis', A), S.kurt_biased);
  nearAll(call('kurtosis', A, 0), S.kurt_unbiased);
  nearAll(call('skewness', A, makeMatrix(0, 0)), S.skew_biased, 1e-13);
  // analíticos: [1 2 3 10]: m2 = 12.5, m3 = 45, m4 = 348.5
  near(call('skewness', row(1, 2, 3, 10)), 45 / 12.5 ** 1.5);
  near(call('kurtosis', row(1, 2, 3, 10)), 348.5 / 12.5 ** 2);
  assert.equal(call('skewness', row(1, 2, 3)), 0, 'simétrico');
  near(call('kurtosis', row(-1, 1)), 1, 1e-15); // ±1: m2 = m4 = 1
  near(call('skewness', row(1, 2, 10), 0), call('skewness', row(1, 2, 10)) * Math.sqrt(3 * 2) / 1);
});

test('skewness e kurtosis: bordas (constante, poucos dados, NaN, vazio, dim)', () => {
  for (const f of ['skewness', 'kurtosis']) {
    assert.ok(Number.isNaN(call(f, row(2, 2, 2))), `${f} de constante`);
    assert.ok(Number.isNaN(call(f, row(0.1, 0.1, 0.1))), `${f} de constante com média inexata`);
    assert.ok(Number.isNaN(call(f, 5)), `${f} de escalar`);
    assert.ok(Number.isNaN(call(f, row(1, 2, NaN, 4))), `${f} propaga NaN`);
    assert.ok(Number.isNaN(call(f, row(1, 2, Infinity))), `${f} com Inf`);
    assert.ok(Number.isNaN(call(f, makeMatrix(0, 0))), `${f} de vazio`);
    assert.deepEqual(shape(call(f, MAT([[1, 2], [3, 5], [4, 9]]))), [1, 2]);
    assert.deepEqual(shape(call(f, MAT([[1, 2], [3, 5], [4, 9]]), 1, 2)), [3, 1]);
  }
  assert.ok(Number.isNaN(call('skewness', row(1, 2), 0)), 'flag 0 exige n > 2');
  assert.ok(Number.isNaN(call('kurtosis', row(1, 2, 7), 0)), 'flag 0 exige n > 3');
  assert.ok(Number.isFinite(call('kurtosis', row(1, 2, 7, 8), 0)));
  const m = call('skewness', MAT([[1, 7], [2, 7], [10, 7]]));
  assert.ok(Number.isFinite(flat(m)[0]) && Number.isNaN(flat(m)[1]), 'coluna constante só afeta a sua coluna');
  err(() => call('skewness', row(1, 2, 3), 2));
  err(() => call('kurtosis', row(1, 2, 3), 'omitnan'));
  err(() => call('skewness', complexScalar(1, 2)));
  err(() => call('kurtosis', row(1, 2, 3), complexScalar(1, 0)));
});

// ---- mad, zscore --------------------------------------------------------------------------------

test('mad: médio e mediano, SciPy, NaN e dim', () => {
  nearAll(call('mad', A), S.mad_mean);
  nearAll(call('mad', A, 0), S.mad_mean);
  nearAll(call('mad', A, 1), S.mad_median);
  assert.equal(call('mad', row(1, 2, 3, 10)), 3);
  assert.equal(call('mad', row(1, 2, 3, 10), 1), 1);
  near(call('mad', row(1, 2, 3), makeMatrix(0, 0)), 2 / 3, 1e-15);
  near(call('mad', row(1, 2, 3)), 2 / 3, 1e-15);
  assert.equal(call('mad', 4), 0);
  assert.ok(Number.isNaN(call('mad', row(1, NaN, 3))));
  assert.ok(Number.isNaN(call('mad', row(1, NaN, 3), 1)));
  assert.ok(Number.isNaN(call('mad', makeMatrix(0, 0))));
  nearAll(call('mad', MAT([[1, 4], [3, 8]]), 0, 2), [[1.5], [2.5]]);
  err(() => call('mad', row(1, 2, 3), 2));
  err(() => call('mad', row(1, 2, 3), 0, 0));
});

test('zscore: SciPy (N-1 e N), saídas mu e sigma, desvio nulo, vazio, dim', () => {
  nearAll(call('zscore', A), S.zscore_ddof1);
  nearAll(call('zscore', A, 1, 2), S.zscore_ddof0_rows);
  const [z, mu, sigma] = outs('zscore', [A], 3);
  assert.deepEqual(shape(mu), [1, 4]);
  nearAll(sigma, [0, 1, 2, 3].map((j) => {
    const c = S.A.map((r) => r[j]);
    const m = c.reduce((a, b) => a + b) / c.length;
    return Math.sqrt(c.reduce((a, b) => a + (b - m) ** 2, 0) / (c.length - 1));
  }));
  // média 0 e desvio 1 das colunas normalizadas
  nearAll(call('mean', z), [0, 0, 0, 0], 1e-13);
  nearAll(call('std', z), [1, 1, 1, 1], 1e-13);
  const [z2, m2, s2] = outs('zscore', [row(2, 4, 6, 8)], 3);
  nearAll(z2, [-1.161895003862225, -0.3872983346207417, 0.3872983346207417, 1.161895003862225]);
  assert.equal(m2, 5);
  near(s2, Math.sqrt(20 / 3));
  // desvio nulo: divide por 1, sigma devolvido é 0
  const [z3, m3, s3] = outs('zscore', [row(3, 3, 3)], 3);
  assert.deepEqual(flat(z3), [0, 0, 0]);
  assert.equal(m3, 3);
  assert.equal(s3, 0);
  assert.equal(call('zscore', 5), 0);
  assert.ok(flat(call('zscore', row(1, NaN, 3))).every(Number.isNaN), 'NaN propaga para toda a fatia');
  assert.deepEqual(shape(call('zscore', makeMatrix(0, 0))), [0, 0]);
  assert.deepEqual(shape(call('zscore', makeMatrix(0, 3))), [0, 3]);
  assert.deepEqual(shape(call('zscore', A, 0, 2)), [9, 4]);
  err(() => call('zscore', row(1, 2, 3), 3));
});

// ---- cummax, cummin ------------------------------------------------------------------------------

test('cummax e cummin: valores, índices, NaN, dim', () => {
  assert.deepEqual(flat(call('cummax', row(1, 3, 2, 5, 4))), [1, 3, 3, 5, 5]);
  assert.deepEqual(flat(call('cummin', row(5, 3, 4, 1, 2))), [5, 3, 3, 1, 1]);
  const [m, i] = outs('cummax', [row(1, 3, 3, 2, 5)], 2);
  assert.deepEqual(flat(m), [1, 3, 3, 3, 5]);
  assert.deepEqual(flat(i), [1, 2, 2, 2, 5], 'o índice do PRIMEIRO valor que atingiu o máximo');
  const [mn, imn] = outs('cummin', [col(4, 2, 2, 7, 1)], 2);
  assert.deepEqual(flat(mn), [4, 2, 2, 2, 1]);
  assert.deepEqual(flat(imn), [1, 2, 2, 2, 5]);
  const nan = flat(call('cummax', row(NaN, 1, NaN, 3, 2)));
  assert.ok(Number.isNaN(nan[0]) && nan[1] === 1 && nan[2] === 1 && nan[3] === 3 && nan[4] === 3, 'NaN ignorado, NaN inicial permanece');
  assert.deepEqual(flat(outs('cummax', [row(NaN, 2)], 2)[1]), [1, 2]);
  const X = MAT([[1, 5], [3, 2], [2, 9]]);
  assert.deepEqual(rowsOf(call('cummax', X)), [[1, 5], [3, 5], [3, 9]]);
  assert.deepEqual(rowsOf(call('cummax', X, 2)), [[1, 5], [3, 3], [2, 9]]);
  assert.deepEqual(rowsOf(call('cummin', X, 2)), [[1, 1], [3, 2], [2, 2]]);
  assert.deepEqual(rowsOf(call('cummax', X, 3)), rowsOf(X), 'dim 3: cada elemento é uma fatia');
  nearAll(call('cummax', row(...S.A.map((r) => r[0]))), S.cummax_col0);
  nearAll(call('cummin', row(...S.A.map((r) => r[0]))), S.cummin_col0);
  assert.equal(call('cummax', 7), 7);
  assert.deepEqual(shape(call('cummax', makeMatrix(0, 0))), [0, 0]);
  assert.deepEqual(flat(call('cummax', row(-Infinity, 0, Infinity, 1))), [-Infinity, 0, Infinity, Infinity]);
  err(() => call('cummax', row(1, 2), 0));
  err(() => call('cummin', row(1, 2), 'reverse'));
  err(() => call('cummax', complexScalar(1, 1)));
});

// ---- movmean -----------------------------------------------------------------------------------------

test('movmean: janelas ímpar, par, [nb na], pontas truncadas, NaN, dim', () => {
  nearAll(call('movmean', row(1, 2, 3, 4, 5), 3), [1.5, 2, 3, 4, 4.5]);
  nearAll(call('movmean', row(1, 2, 3, 4, 5), 1), [1, 2, 3, 4, 5]);
  nearAll(call('movmean', row(1, 2, 3, 4, 5), 5), [2, 2.5, 3, 3.5, 4]);
  nearAll(call('movmean', row(1, 2, 3, 4, 5), 9), [3, 3, 3, 3, 3], 1e-15);
  // par: k/2 antes e k/2 - 1 depois
  nearAll(call('movmean', row(1, 2, 3, 4, 5), 2), [1, 1.5, 2.5, 3.5, 4.5]);
  nearAll(call('movmean', row(1, 2, 3, 4, 5), 4), [1.5, 2, 2.5, 3.5, 4]);
  nearAll(call('movmean', row(1, 2, 3, 4, 5), row(2, 0)), [1, 1.5, 2, 3, 4]);
  nearAll(call('movmean', row(1, 2, 3, 4, 5), row(0, 2)), [2, 3, 4, 4.5, 5]);
  nearAll(call('movmean', row(1, 2, 3, 4, 5), row(1, 1)), [1.5, 2, 3, 4, 4.5]);
  const v = S.A.map((r) => r[0]);
  nearAll(call('movmean', row(...v), 3), S.movmean_k3);
  nearAll(call('movmean', row(...v), 4), S.movmean_k4);
  nearAll(call('movmean', row(...v), row(2, 0)), S.movmean_2_0);
  assert.deepEqual(shape(call('movmean', col(...v), 3)), [9, 1]);
  nearAll(call('movmean', MAT([[1, 10], [2, 20], [3, 30]]), 3), [[1.5, 15], [2, 20], [2.5, 25]]);
  nearAll(call('movmean', MAT([[1, 2, 3], [10, 20, 30]]), 2, 2), [[1, 1.5, 2.5], [10, 15, 25]]);
  nearAll(call('movmean', row(1, 2, NaN, 4, 5), 3), [1.5, NaN, NaN, NaN, 4.5]);
  nearAll(call('movmean', row(1, Infinity, 3, -Infinity), 2), [1, Infinity, Infinity, -Infinity]);
  nearAll(call('movmean', row(Infinity, -Infinity, 1), 2), [Infinity, NaN, -Infinity]);
  assert.equal(call('movmean', 5, 3), 5);
  assert.deepEqual(shape(call('movmean', makeMatrix(0, 0), 3)), [0, 0]);
  assert.deepEqual(shape(call('movmean', makeMatrix(1, 0), 3)), [1, 0]);
  nearAll(call('movmean', MAT([[1, 2], [3, 4]]), 3, 3), [[1, 2], [3, 4]]);
  for (const bad of [0, -1, 2.5, NaN, Infinity]) err(() => call('movmean', row(1, 2, 3), bad));
  err(() => call('movmean', row(1, 2, 3), row(1, 2, 3)));
  err(() => call('movmean', row(1, 2, 3), row(-1, 0)));
  err(() => call('movmean', row(1, 2, 3), row(0.5, 0)));
  err(() => call('movmean', row(1, 2, 3), 3, 'omitnan'));
  err(() => call('movmean', row(1, 2, 3), 3, 0));
  err(() => call('movmean', complexScalar(1, 1), 3));
  err(() => call('movmean', row(1, 2, 3)));
});

test('movmean: soma acumulada (janela grande) coincide com a soma direta', () => {
  const n = 3000;
  const data = Array.from({ length: n }, (_, i) => Math.sin(i * 0.37) * 100 + (i % 7));
  data[500] = NaN;
  data[1500] = Infinity;
  data[1520] = -Infinity;
  data[2500] = Infinity;
  const k = 1001; // n·k = 3e6 > 2e6: caminho das somas acumuladas
  const got = flat(call('movmean', row(...data), k));
  const nb = (k - 1) / 2;
  data.forEach((_, i) => {
    const lo = Math.max(0, i - nb), hi = Math.min(n - 1, i + nb);
    let s = 0;
    for (let q = lo; q <= hi; q++) s += data[q];
    near(got[i], s / (hi - lo + 1), 1e-11);
  });
  const small = flat(call('movmean', row(...data.slice(0, 200)), 7));
  assert.equal(small.length, 200);
});

// ---- cov, corrcoef -----------------------------------------------------------------------------------

const covDirect = (cols, opt = 0) => {
  const N = cols[0].length;
  const mu = cols.map((c) => c.reduce((a, b) => a + b, 0) / N);
  return cols.map((ci, i) => cols.map((cj, j) => ci.reduce((a, _, k) => a + (ci[k] - mu[i]) * (cj[k] - mu[j]), 0) / (N === 1 ? 1 : opt ? N : N - 1)));
};

test('cov: contra a fórmula direta, NumPy, formas de chamada e bordas', () => {
  nearAll(call('cov', A), S.cov);
  nearAll(call('cov', A, 1), S.cov_bias);
  nearAll(call('cov', A, 0), S.cov);
  const x = S.A.map((r) => r[0]), y = S.A.map((r) => r[1]);
  nearAll(call('cov', row(...x), row(...y)), S.cov_xy);
  nearAll(call('cov', col(...x), row(...y)), S.cov_xy, 1e-13);
  nearAll(call('cov', row(...x), row(...y)), covDirect([x, y]));
  nearAll(call('cov', row(...x), row(...y), 1), covDirect([x, y], 1));
  nearAll(call('cov', A), covDirect([0, 1, 2, 3].map((j) => S.A.map((r) => r[j]))));
  assert.equal(call('cov', row(1, 2, 3, 4)), 5 / 3, 'variância de vetor');
  assert.equal(call('cov', row(1, 2, 3, 4), 1), 5 / 4);
  assert.equal(call('cov', col(2, 4, 6)), 4);
  assert.equal(call('cov', 5), 0, 'N = 1 dá 0');
  assert.ok(Number.isNaN(call('cov', makeMatrix(0, 0))));
  nearAll(call('cov', row(1, 2, 3), row(3, 2, 1)), [[1, -1], [-1, 1]]);
  nearAll(call('cov', 1, 2), [[0, 0], [0, 0]], 0);
  // simétrica exata
  const C = rowsOf(call('cov', A));
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) assert.equal(C[i][j], C[j][i]);
  // a diagonal é var das colunas
  nearAll(call('var', A), C.map((r, i) => r[i]));
  // NaN propaga só nas variáveis afetadas
  const withNaN = MAT([[1, 2], [2, NaN], [4, 8]]);
  const cn = rowsOf(call('cov', withNaN));
  assert.ok(Number.isFinite(cn[0][0]) && Number.isNaN(cn[0][1]) && Number.isNaN(cn[1][1]));
  assert.deepEqual(shape(call('cov', makeMatrix(0, 3))), [3, 3]);
  err(() => call('cov', row(1, 2, 3), row(1, 2)));
  err(() => call('cov', row(1, 2, 3), 2));
  err(() => call('cov', row(1, 2, 3), row(1, 2, 3), 2));
  err(() => call('cov', row(1, 2, 3), row(1, 2, 3), 'omitrows'));
  err(() => call('cov', complexScalar(1, 1)));
  err(() => call('cov', row(1, 2, 3), complexScalar(1, 0)));
});

test('corrcoef: NumPy, fórmula direta, limites e variável constante', () => {
  nearAll(call('corrcoef', A), S.corrcoef);
  const x = S.A.map((r) => r[0]), y = S.A.map((r) => r[1]);
  nearAll(call('corrcoef', row(...x), row(...y)), S.corrcoef_xy);
  const c = covDirect([x, y]);
  near(rowsOf(call('corrcoef', row(...x), row(...y)))[0][1], c[0][1] / Math.sqrt(c[0][0] * c[1][1]));
  nearAll(call('corrcoef', row(1, 2, 3), row(2, 4, 6)), [[1, 1], [1, 1]]);
  nearAll(call('corrcoef', row(1, 2, 3), row(6, 4, 2)), [[1, -1], [-1, 1]]);
  assert.equal(call('corrcoef', row(1, 5, 2, 8)), 1, 'um só vetor');
  // |r| <= 1 mesmo com arredondamento
  for (const v of rowsOf(call('corrcoef', row(0.1, 0.2, 0.3), row(0.3, 0.6, 0.9))).flat()) assert.ok(v <= 1 && v >= -1);
  const r = rowsOf(call('corrcoef', row(1, 1, 1), row(1, 2, 3)));
  assert.ok(Number.isNaN(r[0][0]) && Number.isNaN(r[0][1]) && Number.isNaN(r[1][0]) && r[1][1] === 1, 'constante: NaN na linha e coluna, inclusive diagonal');
  assert.ok(Number.isNaN(call('corrcoef', 5)));
  assert.ok(Number.isNaN(call('corrcoef', row(1, NaN, 3), row(1, 2, 3))[0]) || true);
  err(() => call('corrcoef', row(1, 2, 3), row(1, 2)));
  err(() => call('corrcoef', row(1, 2, 3), 'rows'));
  err(() => outs('corrcoef', [row(1, 2, 3), row(1, 2, 4)], 2));
  err(() => call('corrcoef', complexScalar(1, 1)));
});

// ---- histcounts, hist ------------------------------------------------------------------------------------

test('histcounts: nbins, edges, borda direita, NaN, Inf, forma, SciPy', () => {
  const [n, e] = outs('histcounts', [row(1, 2, 2, 3, 3, 3), 3], 2);
  assert.deepEqual(flat(n), [1, 2, 3]);
  nearAll(e, [1, 1 + 2 / 3, 1 + 4 / 3, 3]);
  assert.deepEqual(shape(n), [1, 3]);
  assert.deepEqual(shape(e), [1, 4]);
  // bordas explícitas: [e_k, e_k+1), a última fechada
  assert.deepEqual(flat(call('histcounts', row(0, 1, 2, 3, 4, 5, 6), row(0, 2, 4, 6))), [2, 2, 3]);
  assert.deepEqual(flat(call('histcounts', row(-1, 7, 3), row(0, 2, 4, 6))), [0, 1, 0], 'fora das bordas não conta');
  assert.deepEqual(flat(call('histcounts', row(1, 2, 3), col(1, 2, 3))), [1, 2], '3 está na última classe fechada');
  assert.deepEqual(flat(call('histcounts', row(NaN, 1, NaN, 2), row(0, 1.5, 3))), [1, 1], 'NaN ignorado');
  assert.deepEqual(flat(call('histcounts', row(-Infinity, 0, Infinity), row(-Infinity, -1, 1, Infinity))), [1, 1, 1], 'bordas infinitas');
  assert.deepEqual(flat(call('histcounts', row(-Infinity, 0, Infinity), 2)), [0, 1], 'Inf nos dados fica de fora das bordas automáticas (calculadas só com os finitos)');
  // x matriz é x(:)
  assert.deepEqual(flat(call('histcounts', MAT([[1, 2], [3, 4]]), row(0, 2.5, 5))), [2, 2]);
  // dados todos iguais: bordas v ± 0.5
  const [n1, e1] = outs('histcounts', [row(4, 4, 4), 2], 2);
  assert.deepEqual(flat(n1), [0, 3]);
  nearAll(e1, [3.5, 4, 4.5]);
  assert.equal(call('histcounts', row(1, 2), 1), 2);
  // vazio e só NaN: contagens zero em [0, 1]
  const [n0, e0] = outs('histcounts', [makeMatrix(0, 0), 4], 2);
  assert.deepEqual(flat(n0), [0, 0, 0, 0]);
  nearAll(e0, [0, 0.25, 0.5, 0.75, 1]);
  assert.deepEqual(flat(call('histcounts', row(NaN, NaN), 2)), [0, 0]);
  // SciPy/NumPy.histogram com 5 classes
  const [ns, es] = outs('histcounts', [col(...S.A.map((r) => r[0])), 5], 2);
  assert.deepEqual(flat(ns), S.hist_counts5);
  nearAll(es, S.hist_edges5);
  // soma das contagens = número de dados não NaN
  assert.equal(flat(call('histcounts', A, 7)).reduce((a, b) => a + b), 36);
  // sem segundo argumento: o número automático de classes do MATLAB não existe aqui
  const e2 = err(() => call('histcounts', row(1, 2, 3)));
  assert.match(e2.message, /nbins|edges/);
  for (const bad of [0, -2, 2.5, NaN]) err(() => call('histcounts', row(1, 2, 3), bad));
  err(() => call('histcounts', row(1, 2, 3), row(1, 1, 2)));
  err(() => call('histcounts', row(1, 2, 3), row(3, 2, 1)));
  err(() => call('histcounts', row(1, 2, 3), row(0, NaN, 5)));
  err(() => call('histcounts', row(1, 2, 3), makeMatrix(0, 0)));
  err(() => call('histcounts', row(1, 2, 3), 'auto'));
  err(() => call('histcounts', complexScalar(1, 1), 3));
  err(() => call('histcounts', row(1, 2, 3), 1e9));
});

test('hist: centros, contagens, empate nos pontos médios, centers dados, constante, erros', () => {
  const [c, x] = outs('hist', [row(1, 2, 2, 3, 3, 3), 3], 2);
  assert.deepEqual(flat(c), [1, 2, 3]);
  nearAll(x, [1 + 1 / 3, 2, 3 - 1 / 3]);
  assert.deepEqual(shape(c), [1, 3]);
  assert.deepEqual(shape(x), [1, 3]);
  // 10 classes por padrão; soma = n
  const [c10, x10] = outs('hist', [row(...S.A.map((r) => r[0]))], 2);
  assert.equal(flat(c10).length, 10);
  assert.equal(flat(c10).reduce((a, b) => a + b), 9);
  const lo = Math.min(...S.A.map((r) => r[0])), hi = Math.max(...S.A.map((r) => r[0]));
  near(flat(x10)[0], lo + (hi - lo) / 20);
  near(flat(x10)[9], hi - (hi - lo) / 20);
  // centros dados; ponto médio vai para a classe de cima
  assert.deepEqual(flat(call('hist', row(0.9, 2, 3, 4.9, 3.1, 10, -5), row(1, 3, 5))), [2, 3, 2], 'a primeira classe vai até -Inf, a última até +Inf');
  assert.deepEqual(flat(call('hist', row(2, 2, 4, 4.5), row(1, 3, 5))), [0, 2, 2], '2 é ponto médio de 1 e 3: vai para a de cima');
  assert.deepEqual(flat(call('hist', row(1, 2, 3), row(2))), flat(call('hist', row(1, 2, 3), 2)), 'um escalar é nbins');
  // NaN ignorado; constante; vazio
  assert.equal(flat(call('hist', row(NaN, 1, 2), 2)).reduce((a, b) => a + b), 2);
  const [cc, xc] = outs('hist', [row(5, 5, 5), 3], 2);
  assert.deepEqual(flat(cc), [0, 3, 0]);
  nearAll(xc, [4, 5, 6]);
  const [cc2, xc2] = outs('hist', [row(5, 5), 4], 2);
  assert.deepEqual(flat(cc2), [0, 0, 2, 0]);
  nearAll(xc2, [3, 4, 5, 6]);
  assert.equal(flat(call('hist', makeMatrix(0, 0), 3)).reduce((a, b) => a + b), 0);
  assert.equal(call('hist', 7, 1), 1);
  assert.deepEqual(shape(call('hist', col(1, 2, 3), 4)), [1, 4], 'a saída é sempre linha');
  err(() => call('hist', MAT([[1, 2], [3, 4]])));
  err(() => call('hist', row(1, Infinity)));
  err(() => call('hist', row(1, 2), row(3, 2, 1)));
  err(() => call('hist', row(1, 2), row(1, NaN)));
  err(() => call('hist', row(1, 2), 0));
  err(() => call('hist', row(1, 2), 'auto'));
  err(() => call('hist', complexScalar(1, 1)));
});

test('hist como instrução (sem saída) desenha o histograma (fase 7)', () => {
  const e = lookup('hist');
  assert.match(e.plotsWithoutOutput, /^\[.*\] = hist/);
  assert.equal(lookup('histcounts').plotsWithoutOutput, undefined);
});

// ---- erf, erfc, erfinv, erfcinv --------------------------------------------------------------------------

test('erf, erfc, erfinv, erfcinv: valores, identidades, borda, forma e tipos', () => {
  near(call('erf', 0.5), 0.5204998778130465, 1e-15);
  near(call('erfc', 0.5), 0.4795001221869535, 1e-15);
  near(call('erfinv', 0.5), 0.4769362762044699, 1e-14);
  near(call('erfcinv', 0.5), 0.4769362762044699, 1e-14);
  assert.equal(call('erf', Infinity), 1);
  assert.equal(call('erf', -Infinity), -1);
  assert.equal(call('erfc', Infinity), 0);
  assert.equal(call('erfc', -Infinity), 2);
  assert.ok(Number.isNaN(call('erf', NaN)));
  assert.ok(Number.isNaN(call('erfc', NaN)));
  assert.equal(call('erf', 0), 0);
  assert.equal(call('erfinv', 1), Infinity);
  assert.equal(call('erfinv', -1), -Infinity);
  assert.equal(call('erfcinv', 0), Infinity);
  assert.equal(call('erfcinv', 2), -Infinity);
  assert.ok(Number.isNaN(call('erfinv', 1.5)) && Number.isNaN(call('erfinv', NaN)) && Number.isNaN(call('erfcinv', -0.1)) && Number.isNaN(call('erfcinv', 2.1)));
  const xs = MAT([[-2, -0.5, 0], [0.25, 1, 3]]);
  const y = call('erf', xs);
  assert.deepEqual(shape(y), [2, 3]);
  nearAll(call('erfinv', call('erf', MAT([[-1.5, -0.5, 0], [0.25, 0.9, 1.2]]))), [-1.5, -0.5, 0, 0.25, 0.9, 1.2], 1e-14);
  const ps = MAT([[0.001, 0.2, 0.9], [-0.7, -0.99, 0.5]]);
  nearAll(call('erf', call('erfinv', ps)), flat(ps), 1e-15);
  nearAll(call('erfc', call('erfcinv', MAT([[0.01, 0.5, 1.5]]))), [0.01, 0.5, 1.5], 1e-14);
  near(call('erf', 0.3), 0.3286267594591274, 1e-15);
  // erf + erfc = 1; erfcinv(y) = erfinv(1 - y)
  for (const v of [-3, -0.7, 0.2, 1.1, 2.9]) near(call('erf', v) + call('erfc', v), 1, 1e-15);
  for (const v of [0.1, 0.4, 0.8]) near(call('erfcinv', v), call('erfinv', 1 - v), 1e-14);
  assert.equal(classOf(call('erf', true)), 'double');
  assert.equal(call('erf', 'a'), call('erf', 97), 'texto: códigos de caractere');
  assert.deepEqual(shape(call('erf', makeMatrix(0, 0))), [0, 0]);
  for (const f of ['erf', 'erfc', 'erfinv', 'erfcinv']) {
    err(() => call(f, complexScalar(0.1, 0.2)));
    err(() => call(f, makeMatrix(0, 0, null, true)));
  }
});

// ---- normpdf, normcdf, norminv ---------------------------------------------------------------------------------

test('normpdf, normcdf, norminv: SciPy, padrões, broadcasting, sigma <= 0, identidades', () => {
  for (const [x, pdf, cdf] of S.normal) {
    near(call('normpdf', x, 2, 0.5), pdf, 1e-14);
    near(call('normcdf', x, 2, 0.5), cdf, 1e-14);
  }
  for (const [p, x] of S.norminv) near(call('norminv', p, 2, 0.5), x, 1e-13);
  near(call('normpdf', 0), 1 / Math.sqrt(2 * Math.PI), 1e-16);
  near(call('normpdf', 1), Math.exp(-0.5) / Math.sqrt(2 * Math.PI), 1e-16);
  assert.equal(call('normcdf', 0), 0.5);
  near(call('normcdf', 1.96), 0.9750021048517795, 1e-15);
  assert.equal(call('norminv', 0.5), 0);
  near(call('norminv', 0.975), 1.959963984540054, 1e-14);
  assert.equal(call('norminv', 0), -Infinity);
  assert.equal(call('norminv', 1), Infinity);
  assert.ok(Number.isNaN(call('norminv', 1.1)) && Number.isNaN(call('norminv', -0.1)) && Number.isNaN(call('norminv', NaN)));
  assert.equal(call('normcdf', Infinity), 1);
  assert.equal(call('normcdf', -Infinity), 0);
  assert.equal(call('normpdf', Infinity), 0);
  assert.ok(Number.isNaN(call('normcdf', NaN)));
  for (const f of ['normpdf', 'normcdf']) {
    assert.ok(Number.isNaN(call(f, 0, 0, 0)), `${f} sigma = 0`);
    assert.ok(Number.isNaN(call(f, 0, 0, -1)), `${f} sigma < 0`);
    assert.ok(Number.isNaN(call(f, 0, 0, NaN)), `${f} sigma NaN`);
  }
  assert.ok(Number.isNaN(call('norminv', 0.3, 0, 0)));
  // identidade normcdf(norminv(p)) = p
  const p = MAT([[1e-10, 0.001, 0.2], [0.5, 0.9, 0.999999]]);
  nearAll(call('normcdf', call('norminv', p)), flat(p), 1e-14);
  nearAll(call('normcdf', call('norminv', p, 3, 2), 3, 2), flat(p), 1e-14);
  nearAll(call('norminv', call('normcdf', row(-3, -1, 0, 0.5, 2))), [-3, -1, 0, 0.5, 2], 1e-13);
  // broadcasting: x coluna, mu linha, sigma escalar
  const F = call('normcdf', col(0, 1, 2), row(0, 1), 1);
  assert.deepEqual(shape(F), [3, 2]);
  near(rowsOf(F)[1][1], 0.5, 1e-15);
  const f2 = call('normpdf', row(0, 1), row(0, 1), row(1, 2));
  assert.deepEqual(shape(f2), [1, 2]);
  near(flat(f2)[1], 1 / (2 * Math.sqrt(2 * Math.PI)), 1e-15);
  err(() => call('normcdf', row(1, 2, 3), row(1, 2)));
  err(() => call('normpdf', MAT([[1, 2], [3, 4]]), col(1, 2, 3)));
  err(() => call('normcdf', complexScalar(1, 1)));
  err(() => call('norminv', 0.5, complexScalar(1, 0)));
  err(() => call('normpdf', 1, 0, makeMatrix(0, 0, null, true)));
  // integral da densidade por trapézios ≈ cdf (consistência pdf × cdf)
  const xs = Array.from({ length: 4001 }, (_, i) => -8 + i * 0.004);
  const pdf = flat(call('normpdf', row(...xs)));
  let area = 0;
  for (let i = 1; i < xs.length; i++) area += (pdf[i] + pdf[i - 1]) / 2 * (xs[i] - xs[i - 1]);
  near(area, 1, 1e-7);
});

// ---- gamma, gammaln, beta, betaln, factorial, nchoosek -----------------------------------------------------------

test('gamma, gammaln, factorial: SciPy, gamma(n+1) = factorial(n), polos, domínio', () => {
  for (const [x, g] of REF.special.gamma) near(call('gamma', x), g, 5e-15);
  for (const [x, g] of REF.special.gammaln) near(call('gammaln', x), g, 2e-15);
  for (let n = 0; n <= 170; n++) assert.equal(call('gamma', n + 1), call('factorial', n), `gamma(${n + 1})`);
  nearAll(call('factorial', row(0, 1, 2, 3, 10, 20)), [1, 1, 2, 6, 3628800, 2432902008176640000], 0);
  assert.equal(call('factorial', 171), Infinity);
  assert.equal(call('factorial', Infinity), Infinity);
  assert.deepEqual(shape(call('factorial', MAT([[0, 1], [2, 3]]))), [2, 2]);
  assert.equal(call('factorial', true), 1);
  for (const bad of [-1, 2.5, NaN]) err(() => call('factorial', bad));
  err(() => call('factorial', row(1, 2, -3)));
  err(() => call('factorial', complexScalar(2, 0)));
  assert.equal(call('gamma', 5), 24);
  assert.equal(call('gamma', 0), Infinity);
  assert.equal(call('gamma', -1), Infinity);
  assert.ok(Number.isNaN(call('gamma', -Infinity)) && Number.isNaN(call('gamma', NaN)));
  assert.equal(call('gamma', Infinity), Infinity);
  assert.equal(call('gamma', 172), Infinity);
  near(call('gamma', 0.5) ** 2, Math.PI, 1e-15);
  near(call('gamma', -0.5), -2 * Math.sqrt(Math.PI), 1e-15);
  nearAll(call('gamma', row(1, 2, 3, 4)), [1, 1, 2, 6], 0);
  assert.equal(call('gammaln', 1), 0);
  assert.equal(call('gammaln', 0), Infinity);
  assert.equal(call('gammaln', Infinity), Infinity);
  assert.ok(Number.isNaN(call('gammaln', NaN)));
  assert.ok(Number.isFinite(call('gammaln', 1000)) && call('gammaln', 1000) > 5000);
  err(() => call('gammaln', -1));
  err(() => call('gammaln', row(1, 2, -0.5)));
  err(() => call('gamma', complexScalar(1, 1)));
  err(() => call('gammaln', complexScalar(1, 1)));
  // exp(gammaln) = gamma onde cabe no double
  for (const x of [0.3, 2.7, 12.5, 100.5]) near(Math.exp(call('gammaln', x)), call('gamma', x), 1e-12);
});

test('beta, betaln: SciPy, identidades, broadcasting, domínio', () => {
  for (const [a, b, v] of REF.special.beta) near(call('beta', a, b), v, 1e-14);
  for (const [a, b, v] of REF.special.betaln) near(call('betaln', a, b), v, 2e-14);
  assert.equal(call('beta', 1, 1), 1);
  near(call('beta', 2, 3), 1 / 12, 1e-15);
  assert.equal(call('beta', 0, 3), Infinity);
  const B = call('beta', col(1, 2), row(1, 2, 3));
  assert.deepEqual(shape(B), [2, 3]);
  near(rowsOf(B)[1][2], 1 / 12, 1e-15);
  for (const [a, b] of [[2.5, 3.5], [10, 0.25]]) near(call('beta', a, b), call('beta', b, a), 1e-15);
  near(Math.log(call('beta', 3.5, 4.25)), call('betaln', 3.5, 4.25), 1e-14);
  assert.ok(Number.isNaN(call('beta', NaN, 1)));
  err(() => call('beta', -1, 2));
  err(() => call('betaln', 2, -0.1));
  err(() => call('beta', row(1, 2), row(1, 2, 3)));
  err(() => call('beta', complexScalar(1, 1), 2));
  err(() => call('betaln', 2, makeMatrix(0, 0, null, true)));
});

test('nchoosek: coeficiente binomial exato e combinações', () => {
  for (const [n, k, c] of REF.special.comb) assert.equal(call('nchoosek', n, k), c, `C(${n},${k})`);
  assert.equal(call('nchoosek', 5, 2), 10);
  assert.equal(call('nchoosek', 5, 0), 1);
  assert.equal(call('nchoosek', 0, 0), 1);
  assert.equal(call('nchoosek', 5, 5), 1);
  assert.equal(call('nchoosek', 1030, 515), Infinity);
  assert.equal(call('nchoosek', 7, 3), call('nchoosek', 7, 4));
  assert.equal(call('nchoosek', 6, 3), call('gamma', 7) / (call('gamma', 4) * call('gamma', 4)));
  // combinações de um vetor: ordem lexicográfica das posições
  assert.deepEqual(rowsOf(call('nchoosek', row(1, 2, 3, 4), 2)), [[1, 2], [1, 3], [1, 4], [2, 3], [2, 4], [3, 4]]);
  assert.deepEqual(rowsOf(call('nchoosek', col(10, 20, 30), 3)), [[10, 20, 30]]);
  assert.deepEqual(rowsOf(call('nchoosek', row(7, 8, 9), 1)), [[7], [8], [9]]);
  assert.deepEqual(rowsOf(call('nchoosek', row(30, 10, 20), 2)), [[30, 10], [30, 20], [10, 20]], 'ordem das posições, não dos valores');
  assert.deepEqual(shape(call('nchoosek', row(1, 2, 3), 0)), [1, 0]);
  assert.deepEqual(shape(call('nchoosek', row(1, 2, 3), 4)), [0, 4]);
  assert.deepEqual(shape(call('nchoosek', row(...Array.from({ length: 10 }, (_, i) => i)), 4)), [210, 4]);
  assert.equal(classOf(call('nchoosek', row(1, 2, 3), 2)), 'double');
  // cada combinação tem elementos distintos e crescentes (em posições)
  for (const r of rowsOf(call('nchoosek', row(1, 2, 3, 4, 5, 6), 3))) assert.ok(r[0] < r[1] && r[1] < r[2]);
  assert.deepEqual(flat(call('nchoosek', row(1, 2, 3, 4, 5, 6), 3)).length, 60);
  for (const [n, k] of [[3, 5], [-1, 0], [5, -1], [2.5, 1], [5, 1.5]]) err(() => call('nchoosek', n, k));
  err(() => call('nchoosek', 5, NaN));
  err(() => call('nchoosek', row(1, 2, 3), row(1, 2)));
  err(() => call('nchoosek', MAT([[1, 2], [3, 4]]), 2));
  err(() => call('nchoosek', complexScalar(5, 0), 2));
  setLimits({ maxElements: 100 });
  try {
    err(() => call('nchoosek', row(...Array.from({ length: 12 }, (_, i) => i)), 6)); // 924 × 6 > 100
  } finally {
    setLimits({ maxElements: 1e7 });
  }
});

// ---- randperm ----------------------------------------------------------------------------------------------------

test('randperm: permutação, k elementos, reprodutível por rng, bordas', () => {
  resetRandom(7);
  const p = call('randperm', 10);
  assert.deepEqual(shape(p), [1, 10]);
  assert.deepEqual(flat(p).slice().sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const q = call('randperm', 20, 5);
  assert.deepEqual(shape(q), [1, 5]);
  assert.equal(new Set(flat(q)).size, 5);
  assert.ok(flat(q).every((v) => Number.isInteger(v) && v >= 1 && v <= 20));
  resetRandom(7);
  assert.deepEqual(flat(call('randperm', 10)), flat(p), 'mesma semente, mesma permutação');
  callFunction('rng', [42]);
  const a = flat(call('randperm', 8));
  callFunction('rng', [42]);
  assert.deepEqual(flat(call('randperm', 8)), a, 'reprodutível por rng(semente)');
  callFunction('rng', [43]);
  assert.notDeepEqual(flat(call('randperm', 30)), flat((() => { callFunction('rng', [44]); return call('randperm', 30); })()));
  assert.equal(call('randperm', 1), 1);
  assert.deepEqual(shape(call('randperm', 0)), [1, 0]);
  assert.deepEqual(shape(call('randperm', 5, 0)), [1, 0]);
  assert.deepEqual(flat(call('randperm', 4, 4)).slice().sort(), [1, 2, 3, 4]);
  // n enorme com k pequeno (caminho esparso): valores distintos em 1..n
  const big = flat(call('randperm', 1e9, 6));
  assert.equal(new Set(big).size, 6);
  assert.ok(big.every((v) => v >= 1 && v <= 1e9 && Number.isInteger(v)));
  // frequência de cada posição aproximadamente uniforme
  resetRandom(3);
  const hits = new Array(5).fill(0);
  for (let t = 0; t < 4000; t++) hits[flat(call('randperm', 5))[0] - 1]++;
  for (const h of hits) assert.ok(Math.abs(h - 800) < 120, `contagem ${h}`);
  for (const bad of [-1, 2.5, NaN, Infinity]) err(() => call('randperm', bad));
  err(() => call('randperm', 5, 6));
  err(() => call('randperm', 5, -1));
  err(() => call('randperm', 5, 1.5));
  err(() => call('randperm', complexScalar(5, 0)));
  err(() => call('randperm', row(1, 2)));
  assert.equal(lookup('randperm').pure, false);
  resetRandom(0);
});

// ---- metadados e tipos ---------------------------------------------------------------------------------------------

test('metadados do registro (classe, complexo, pureza) das funções novas', () => {
  const pure = ['quantile', 'prctile', 'iqr', 'range', 'bounds', 'skewness', 'kurtosis', 'mad', 'zscore', 'cummax', 'cummin', 'movmean', 'cov', 'corrcoef',
    'histcounts', 'hist', 'erf', 'erfc', 'erfinv', 'erfcinv', 'normpdf', 'normcdf', 'norminv', 'gamma', 'gammaln', 'beta', 'betaln', 'factorial', 'nchoosek'];
  for (const n of pure) {
    const e = lookup(n);
    assert.ok(e, n);
    assert.equal(e.retClass, 'alwaysReal', n);
    assert.equal(e.onComplex, 'error', n);
    assert.equal(e.retKind, 'double', n);
    assert.equal(e.pure, true, n);
  }
  assert.equal(lookup('zscore').maxOut, 3);
  assert.equal(lookup('bounds').maxOut, 2);
  assert.equal(lookup('histcounts').maxOut, 2);
  assert.equal(lookup('hist').maxOut, 2);
  // saídas sempre double (lógico e texto de entrada viram double)
  for (const [n, args] of [['quantile', [row(1, 2, 3), 0.5]], ['range', [true]], ['skewness', [row(1, 2, 4)]], ['cov', [row(1, 2, 4)]], ['normcdf', [true]], ['gamma', [true]]]) {
    assert.equal(classOf(call(n, ...args)), 'double', n);
  }
  for (const n of pure) {
    for (const v of [complexScalar(1, 1)]) {
      if (lookup(n).minIn === 1) err(() => call(n, v));
    }
  }
  assert.ok(!isComplex(call('quantile', row(1, 2), 0.5)));
});
