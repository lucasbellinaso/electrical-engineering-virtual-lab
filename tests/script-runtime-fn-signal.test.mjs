import test from 'node:test';
import assert from 'node:assert/strict';
import { lookup, callFunction } from '../assets/js/script/runtime/registry.js';
import { ScriptError } from '../assets/js/script/runtime/errors.js';
import { SAMPLES } from '../assets/js/script/runtime/fn-signal.js';
import { fromRows, toRows, makeMatrix, isMatrix, isComplex, sizeOf } from '../assets/js/script/runtime/value.js';

// Testes de fn-signal.js (polinômios, sinais, estatística e numérica). Os números de referência REF foram gerados
// com numpy 2.x (np.roots, np.poly, np.polyval, np.polyfit, np.polyder, np.polyint, np.convolve, np.polydiv, np.fft,
// np.hamming/hanning/blackman, np.unwrap, np.std/var/median, np.trapz, np.diff, np.interp, np.logspace, np.meshgrid)
// e por um laço direto da equação de diferenças para filter. Os casos de comportamento do MATLAB que o numpy não tem
// (conv 'same' de v par, spline not-a-knot, mode, esgotamento de diff, dim) foram escritos à mão.

const REF = {"roots5": [[-1.1675533550415729, 0.1425290867633836, 1.2625121341390946, 1.2625121341390946], [0.0, 0.0, -1.1877224328813831, 1.1877224328813831]], "roots3": [[1.0000000000000002, 1.999999999999998, 3.0000000000000018], [0.0, 0.0, 0.0]], "poly_roots": [1.0, -0.5, -7.0, 9.5, -3.0], "poly_cplx": [[1.0, -4.0, 5.0], [0.0, -1.0, 5.0]], "poly_A": [1.0, -16.0, -11.999999999999996, 2.999999999999986], "polyval": [-22.0, 7.0, 7.75, 35.5], "polyval_c": [[-5.5, 6.125], [-15.0, 1.21875]], "polyfit1": [1.9914285714285707, 1.0380952380952362], "polyfit2": [0.008928571428571716, 1.946785714285714, 1.0678571428571448], "polyder": [9, 4, 1], "polyder_prod": [3, 4, 3], "polyint": [1.0, 1.0, 1.0, 5.0], "conv": [1, 1, 3, 5, 2, 8], "conv_same": [2, 2, 2, 2, -4], "conv_valid": [2, 2, 2], "deconv": [[1.0, 3.0, 0.0], [2.0]], "fft7": [[7.5, 1.5807610046519385, 0.9064114339409999, -2.7371724385929386, -2.7371724385929386, 0.9064114339409999, 1.5807610046519385], [0.0, 2.2229989125611445, -3.3442677994308982, 3.5087959074932797, -3.5087959074932797, 3.3442677994308982, -2.2229989125611445]], "fft_pad": [[5.0, 0.12132034355964283, 4.0, -4.121320343559643, 3.0, -4.121320343559643, 4.0, 0.12132034355964283], [0.0, -0.7071067811865476, -3.0, -0.7071067811865476, 0.0, 0.7071067811865476, 3.0, 0.7071067811865476]], "fft_trunc": [[2.0, 1.0, 0.0, 1.0], [0.0, -3.0, 0.0, 3.0]], "fft_mat": [[[6.0, 7.0], [1.0, -2.0], [-4.0, 5.0], [1.0, -2.0]], [[0.0, 0.0], [-1.0, 3.0], [0.0, 0.0], [1.0, -3.0]]], "fft_mat2": [[[3.0, -1.0], [2.0, 4.0], [4.0, -4.0], [4.0, 0.0]], [[0.0, 0.0], [0.0, 0.0], [0.0, 0.0], [0.0, 0.0]]], "ifft": [[0.7499999999999994, 5.25, -3.7500000000000004, -8.25, 9.75, -1.4999999999999993, 5.25], [-0.655855296000901, -1.9491664386220866, -2.4884913117687133, 2.6307987903917764, 2.240742699116581, -0.012543835013614413, 0.2345153918969572]], "hamming": [[0.08000000000000002, 0.54, 1.0, 0.54, 0.08000000000000002], [0.08000000000000002, 0.2531946911449826, 0.6423596296199047, 0.9544456792351128, 0.9544456792351128, 0.6423596296199047, 0.2531946911449826, 0.08000000000000002]], "hann": [[0.0, 0.5, 1.0, 0.5, 0.0], [0.0, 0.18825509907063326, 0.6112604669781572, 0.9504844339512095, 0.9504844339512095, 0.6112604669781572, 0.18825509907063326, 0.0]], "blackman": [[-1.3877787807814457e-17, 0.34, 0.9999999999999999, 0.34, -1.3877787807814457e-17], [-1.3877787807814457e-17, 0.09045342435412808, 0.45918295754596367, 0.9203636180999082, 0.9203636180999082, 0.45918295754596367, 0.09045342435412808, -1.3877787807814457e-17]], "hamming_p": [0.08000000000000002, 0.21473088065418822, 0.54, 0.865269119345812, 1.0, 0.865269119345812, 0.54, 0.21473088065418822], "unwrap": [0.0, 2.5, 5.0, 7.5, 10.0, 11.566370614359172, 12.766370614359172, 9.783185307179586, 6.9], "unwrap_cut": [0.0, 1.5, 3.0, 4.5, 6.0], "std": [3.1622776601683795, 2.160246899469287, 3.4034296427770228], "std_row": [1.5275252316519465, 2.6457513110645907, 2.309401076758503, 3.214550253664318], "std1": [2.7386127875258306, 1.8708286933869707, 2.947456530637899], "var": [10.0, 4.666666666666667, 11.583333333333334], "median": [3.5, 3.5, 6.5], "median_row": [2.0, 7.0, 5.0, 1.0], "trapz": 14.0, "trapz_x": 15.25, "trapz_mat": [14.5, 10.0, 19.5], "trapz_mat2": [5.5, 10.5, 12.0, 3.5], "cumtrapz": [0.0, 1.25, 4.25, 6.25, 15.25], "diff": [[6.0, -1.0, 6.0], [-3.0, 2.0, 2.0], [-4.0, -5.0, -3.0]], "diff2": [[-9.0, 3.0, -4.0], [-1.0, -7.0, -5.0]], "diff_row": [[2.0, -3.0], [-5.0, 4.0], [0.0, 4.0], [-1.0, 6.0]], "diff3v": [0, 0, 0], "interp": [NaN, 1.0, 2.0, 2.3333333333333335, 4.4, 4.0, NaN], "logspace": [0.1, 0.6309573444801934, 3.981071705534973, 25.11886431509582, 158.48931924611142, 1000.0], "mesh": [[[1, 2, 3], [1, 2, 3]], [[10, 10, 10], [20, 20, 20]]], "filter": [0.2, 0.7999999999999999, 1.0499999999999998, 0.32499999999999996, 0.20000000000000012, 0.91875, 1.259375], "filter_fir": [0.3333333333333333, 1.0, 1.9999999999999998, 2.9999999999999996, 4.0], "std_c": 2.1330729007701543, "var_c1": 3.6399999999999997, "mean_c": [0.6000000000000001, 0.5], "hann_p": [0.0, 0.14644660940672627, 0.5, 0.8535533905932737, 1.0, 0.8535533905932737, 0.5, 0.14644660940672627], "blackman_p": [-1.3877787807814457e-17, 0.06644660940672624, 0.34, 0.7735533905932738, 0.9999999999999999, 0.7735533905932738, 0.34, 0.06644660940672624], "conv_c": [[-1.0, 2.0, 5.0, 6.0], [1.0, 4.0, 3.0, -2.0]]};

const outs = (name, args, nargout = 1) => callFunction(name, args, nargout);
const call = (name, ...args) => outs(name, args)[0];
const err = (fn) => { try { fn(); } catch (e) { assert.ok(e instanceof ScriptError, String(e)); return e; } return assert.fail('esperava ScriptError'); };
const row = (...x) => fromRows([x]);
const col = (...x) => fromRows(x.map((v) => [v]));
const MAT = (rows) => fromRows(rows);
const flat = (a) => (Array.isArray(a) || ArrayBuffer.isView(a) ? Array.from(a).flatMap(flat) : [a]);
const E = makeMatrix(0, 0);

function assertCanonical(v) {
  if (isMatrix(v)) {
    assert.equal(v.dims, null);
    if (v.rows === 1 && v.cols === 1) assert.ok(v.im !== null, 'matriz 1×1 real deveria ser escalar');
    if (v.im) assert.equal(v.logical, false);
    assert.equal(v.re.length, v.rows * v.cols);
  } else assert.ok(['number', 'boolean', 'string'].includes(typeof v));
}
function near(actual, expected, tol = 1e-12, msg = '') {
  const a = flat(actual), e = flat(expected);
  assert.equal(a.length, e.length, `${msg} tamanho ${a.length} ≠ ${e.length}`);
  for (let k = 0; k < a.length; k++) {
    if (Number.isNaN(e[k])) { assert.ok(Number.isNaN(a[k]), `${msg} [${k}] esperado NaN, veio ${a[k]}`); continue; }
    assert.ok(Math.abs(a[k] - e[k]) <= tol * Math.max(1, Math.abs(e[k])), `${msg} [${k}] ${a[k]} ≠ ${e[k]}`);
  }
}
const rowsOf = (v) => toRows(v);
const cRows = (v) => toRows(v, { im: true });
const shapeOf = (v) => sizeOf(v);

test('registro: nomes, metadados e classes de retorno', () => {
  const names = ['roots', 'poly', 'polyval', 'polyfit', 'polyder', 'polyint', 'conv', 'deconv', 'residue', 'fft', 'ifft', 'fftshift', 'ifftshift',
    'filter', 'unwrap', 'hamming', 'hann', 'blackman', 'std', 'var', 'median', 'mode', 'trapz', 'cumtrapz', 'diff', 'interp1', 'logspace', 'meshgrid'];
  for (const n of names) {
    const e = lookup(n);
    assert.ok(e, n);
    assert.ok(Object.isFrozen(e));
    assert.ok(e.doc.length > 5 && e.example.length > 2, n);
    assert.ok(Object.hasOwn(SAMPLES, n), `SAMPLES.${n}`);
    assertCanonical(callFunction(n, SAMPLES[n], 1)[0]);
  }
  for (const n of ['roots', 'fft', 'ifft', 'residue']) assert.equal(lookup(n).retClass, 'alwaysComplex', n);
  for (const n of ['hamming', 'hann', 'blackman', 'std', 'var', 'median', 'mode', 'polyfit', 'logspace', 'meshgrid', 'interp1']) assert.equal(lookup(n).retClass, 'alwaysReal', n);
  for (const n of ['polyval', 'conv', 'filter', 'trapz', 'diff']) assert.equal(lookup(n).retClass, 'realToReal', n);
  assert.equal(lookup('std').onComplex, 'real');
  assert.equal(lookup('fft').onComplex, 'complex');
  assert.equal(lookup('residue').maxOut, 3);
  assert.equal(lookup('filter').maxOut, 2);
  assert.equal(lookup('meshgrid').maxOut, 2);
});

// ---- roots, poly, polyval -------------------------------------------------------------------

test('roots: coluna complexa, conferida com np.roots', () => {
  const r = call('roots', row(2, -3, 0.5, 7, -1));
  assert.deepEqual(shapeOf(r), [4, 1]);
  assert.ok(isComplex(r));
  const { re, im } = cRows(r);
  const got = re.map((x, k) => [x[0], im[k][0]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const ref = REF.roots5[0].map((x, k) => [x, REF.roots5[1][k]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  near(got, ref, 1e-9);
  const r3 = call('roots', row(1, -6, 11, -6));
  near(cRows(r3).re.map((x) => x[0]).sort((a, b) => a - b), REF.roots3[0], 1e-9);
  assert.ok(cRows(r3).im.every((x) => Math.abs(x[0]) < 1e-9));
});

test('roots: zeros à esquerda e à direita, grau 1, 2, vazio e entradas inválidas', () => {
  const r = call('roots', row(0, 0, 1, -3, 2, 0, 0));
  assert.deepEqual(shapeOf(r), [4, 1]);
  const re = cRows(r).re.map((x) => x[0]);
  near(re.slice(0, 2).sort(), [1, 2]);
  assert.deepEqual(re.slice(2), [0, 0]); // raízes nulas ao fim
  const r2 = call('roots', col(1, 2, 5)); // aceita coluna; -1 ± 2i
  near(cRows(r2).re.map((x) => x[0]), [-1, -1]);
  near(cRows(r2).im.map((x) => x[0]), [2, -2]);
  const r1 = call('roots', row(2, -4));
  assert.ok(isMatrix(r1) && isComplex(r1));
  assert.deepEqual(shapeOf(r1), [1, 1]);
  assert.deepEqual(shapeOf(call('roots', 5)), [0, 0]);
  assert.deepEqual(shapeOf(call('roots', makeMatrix(0, 0))), [0, 0]);
  assert.deepEqual(shapeOf(call('roots', row(0, 0))), [0, 0]);
  assert.equal(err(() => call('roots', MAT([[1, 2], [3, 4]]))).code, 'badArgument');
  assert.equal(err(() => call('roots', row(1, NaN, 2))).code, 'badArgument');
  assert.equal(err(() => call('roots', fromRows([[1, 2]], [[0, 1]]))).code, 'badArgument');
});

test('poly: de raízes reais, complexas e de matriz (np.poly)', () => {
  const p = call('poly', row(1, 2, -3, 0.5));
  assert.deepEqual(shapeOf(p), [1, 5]);
  near(rowsOf(p)[0], REF.poly_roots);
  assert.ok(!isComplex(p));
  const pc = call('poly', fromRows([[1, 3]], [[2, -1]]));
  assert.ok(isComplex(pc));
  near(cRows(pc).re[0], REF.poly_cplx[0]);
  near(cRows(pc).im[0], REF.poly_cplx[1]);
  // conjugados: continua complexo (sem colapso)
  const pq = call('poly', fromRows([[1, 1]], [[1, -1]]));
  assert.ok(isComplex(pq));
  near(cRows(pq).re[0], [1, -2, 2]);
  assert.ok(cRows(pq).im[0].every((x) => Math.abs(x) < 1e-15));
  const pA = call('poly', MAT([[1, 2, 3], [4, 5, 6], [7, 8, 10]]));
  near(rowsOf(pA)[0], REF.poly_A, 1e-10);
  near(rowsOf(call('poly', MAT([[0, 1], [-2, -3]]))), [[1, 3, 2]]);
  assert.equal(call('poly', makeMatrix(0, 0)), 1);
  near(rowsOf(call('poly', 3)), [[1, -3]]);
  assert.equal(err(() => call('poly', MAT([[1, 2, 3], [4, 5, 6]]))).code, 'badArgument');
});

test('polyval: real, complexo, matriz, mu e vazio', () => {
  const x = row(-2, 0, 1.5, 3);
  const y = call('polyval', row(2, -3, 0.5, 7), x);
  near(rowsOf(y)[0], REF.polyval);
  assert.deepEqual(shapeOf(y), [1, 4]);
  const z = call('polyval', row(2, -3, 0.5, 7), fromRows([[1, -0.5]], [[2, 0.25]]));
  assert.ok(isComplex(z));
  near(cRows(z).re[0], REF.polyval_c[0]);
  near(cRows(z).im[0], REF.polyval_c[1]);
  const m = call('polyval', row(1, 0, -1), MAT([[1, 2], [3, 4]]));
  assert.deepEqual(rowsOf(m), [[0, 3], [8, 15]]);
  const pc = call('polyval', fromRows([[1, 0]], [[0, 1]]), 2); // x + i
  assert.ok(isComplex(pc));
  assert.deepEqual([pc.re[0], pc.im[0]], [2, 1]);
  assert.equal(call('polyval', makeMatrix(0, 0), 3), 0);
  assert.deepEqual(Array.from(call('polyval', 5, row(1, 2)).re), [5, 5]);
  assert.equal(call('polyval', row(1, 0), 5, makeMatrix(0, 0), row(1, 2)), 2); // p((x - 1)/2)
  assert.equal(err(() => call('polyval', MAT([[1, 2], [3, 4]]), 1)).code, 'badArgument');
  assert.equal(err(() => call('polyval', row(1, 2), 1, 7)).code, 'badArgument');
});

test('polyfit: ajuste por mínimos quadrados (np.polyfit)', () => {
  const x = row(0, 1, 2, 3, 4, 5), y = row(1.1, 2.9, 5.2, 6.8, 9.1, 11.0);
  const p1 = call('polyfit', x, y, 1);
  assert.deepEqual(shapeOf(p1), [1, 2]);
  near(rowsOf(p1)[0], REF.polyfit1, 1e-11);
  near(rowsOf(call('polyfit', col(0, 1, 2, 3, 4, 5), y, 2))[0], REF.polyfit2, 1e-10);
  near(rowsOf(call('polyfit', row(0, 1, 2), row(1, 3, 5), 1))[0], [2, 1], 1e-12);
  assert.equal(err(() => call('polyfit', row(1, 2), row(1, 2, 3), 1)).code, 'badArgument');
  assert.equal(err(() => call('polyfit', row(1, 2), row(1, 2), 2)).code, 'badArgument');
  assert.equal(err(() => call('polyfit', row(1, 2), row(1, 2), -1)).code, 'badArgument');
  assert.equal(err(() => outs('polyfit', [x, y, 1], 2)).code, 'tooManyOutputs');
});

test('polyder, polyint, conv e deconv', () => {
  near(rowsOf(call('polyder', row(3, 2, 1, 5)))[0], REF.polyder);
  assert.equal(call('polyder', 7), 0);
  near(rowsOf(call('polyder', row(0, 0, 1, 2)))[0], [1]); // zeros à esquerda removidos
  near(rowsOf(call('polyder', row(1, 2), row(1, 0, 3)))[0], REF.polyder_prod);
  const [q, d] = outs('polyder', [row(1, 0), row(1, 1)], 2); // (x/(x+1))' = 1/(x+1)²
  near(rowsOf(q)[0], [1]); near(rowsOf(d)[0], [1, 2, 1]);
  const pc = call('polyder', fromRows([[1, 2]], [[1, 0]])); // (1+i)x + 2 → 1+i
  assert.ok(isComplex(pc)); assert.deepEqual([pc.re[0], pc.im[0]], [1, 1]);
  near(rowsOf(call('polyint', row(3, 2, 1), 5))[0], REF.polyint);
  near(rowsOf(call('polyint', row(3, 2, 1)))[0], [1, 1, 1, 0]);
  const ic = call('polyint', fromRows([[2, 4]], [[0, 2]]));
  assert.ok(isComplex(ic)); near(cRows(ic).im[0], [0, 2, 0]);
  assert.equal(err(() => call('polyint', row(1, 2), row(1, 2))).code, 'badArgument');
  // conv
  const c = call('conv', row(1, 2, 3, 4), row(1, -1, 2));
  assert.deepEqual(shapeOf(c), [1, 6]);
  near(rowsOf(c)[0], REF.conv);
  near(rowsOf(call('conv', row(1, 2, 3, 4, 5), row(1, 0, -1), 'same'))[0], REF.conv_same);
  near(rowsOf(call('conv', row(1, 2, 3, 4, 5), row(1, 0, -1), 'valid'))[0], REF.conv_valid);
  near(rowsOf(call('conv', row(1, 2, 3), row(1, 1), 'same'))[0], [3, 5, 3]); // MATLAB (não o np) para v par
  assert.deepEqual(shapeOf(call('conv', col(1, 2), row(1, 1, 1))), [4, 1]); // orientação de u
  assert.deepEqual(shapeOf(call('conv', 2, col(1, 2, 3))), [3, 1]);
  assert.deepEqual(shapeOf(call('conv', row(1, 2), row(1, 2, 3), 'valid')), [1, 0]);
  const cc = call('conv', fromRows([[1, 2, 3]], [[1, 0, -1]]), fromRows([[0, 2]], [[1, 0]]));
  assert.ok(isComplex(cc));
  near(cRows(cc).re[0], REF.conv_c[0]); near(cRows(cc).im[0], REF.conv_c[1]);
  assert.equal(err(() => call('conv', row(1), row(1), 'xx')).code, 'badArgument');
  assert.equal(err(() => call('conv', MAT([[1, 2], [3, 4]]), row(1))).code, 'badArgument');
  // deconv
  const [dq, dr] = outs('deconv', [row(1, 5, 6, 2), row(1, 2)], 2);
  near(rowsOf(dq)[0], REF.deconv[0]); near(rowsOf(dr)[0], [0, 0, 0, ...REF.deconv[1]].slice(-4));
  assert.deepEqual(shapeOf(dr), [1, 4]); // r com o tamanho de b
  const [q2, r2] = outs('deconv', [row(1, 2), row(1, 0, 1)], 2);
  assert.equal(q2, 0); near(rowsOf(r2)[0], [1, 2]);
  assert.equal(err(() => call('deconv', row(1, 2), row(0, 1))).code, 'badArgument');
});

test('residue: reconstrução da fração parcial', () => {
  const cmul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
  const cdiv = (a, b) => { const d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; };
  const polyC = (c, s) => c.reduce((y, a) => { const t = cmul(y, s); return [t[0] + a, t[1]]; }, [0, 0]);
  const check = (b, a) => {
    const [r, p, k] = outs('residue', [row(...b), row(...a)], 3);
    assert.ok(isComplex(r) && isComplex(p));
    assert.equal(shapeOf(p)[1], 1); assert.equal(shapeOf(r)[1], 1);
    const R = cRows(r), P = cRows(p);
    const rr = R.re.map((x, i) => [x[0], R.im[i][0]]), pp = P.re.map((x, i) => [x[0], P.im[i][0]]);
    const kk = shapeOf(k)[0] === 0 ? [] : rowsOf(k)[0];
    const s = [0.3, 0.7];
    let acc = polyC(kk, s);
    const mult = {};
    pp.forEach((q, i) => {
      const key = `${q[0].toFixed(4)},${q[1].toFixed(4)}`;
      mult[key] = (mult[key] || 0) + 1;
      let den = [1, 0];
      for (let t = 0; t < mult[key]; t++) den = cmul(den, [s[0] - q[0], s[1] - q[1]]);
      const term = cdiv(rr[i], den);
      acc = [acc[0] + term[0], acc[1] + term[1]];
    });
    near(acc, cdiv(polyC(b, s), polyC(a, s)), 1e-7, `b=${b} a=${a}`);
    return { rr, pp, kk };
  };
  const { rr, pp } = check([1], [1, 3, 2]);
  const byPole = Object.fromEntries(pp.map((q, i) => [Math.round(q[0]), rr[i][0]]));
  near(byPole[-1], 1, 1e-9); near(byPole[-2], -1, 1e-9);
  near(check([1, 0, 0, 1], [1, 3, 2]).kk, [1, -3], 1e-9);
  check([1, 0], [1, 2, 1]); // polo duplo
  check([2, 1], [1, 2, 5]); // polos complexos
  check([1, 2, 3], [1, 0, 4, 0]); // polo na origem
  const [r0, , k0] = outs('residue', [row(1), row(1, 3, 2)], 3);
  assert.deepEqual(shapeOf(k0), [0, 0]);
  assert.deepEqual(shapeOf(r0), [2, 1]);
  assert.equal(err(() => call('residue', row(1), row(0, 0))).code, 'badArgument');
  assert.equal(err(() => call('residue', row(1), fromRows([[1, 2]], [[0, 1]]))).code, 'badArgument');
});

// ---- fft e família -------------------------------------------------------------------------------

test('fft: vetor, N (zeros/truncar), matriz por coluna e dim (np.fft)', () => {
  const sig = row(1, 2, 0, -1, 3, 0.5, 2);
  const F = call('fft', sig);
  assert.ok(isComplex(F)); assert.deepEqual(shapeOf(F), [1, 7]);
  near(cRows(F).re[0], REF.fft7[0], 1e-12); near(cRows(F).im[0], REF.fft7[1], 1e-12);
  const Fp = call('fft', row(1, 2, 0, -1, 3), 8);
  assert.deepEqual(shapeOf(Fp), [1, 8]);
  near(cRows(Fp).re[0], REF.fft_pad[0]); near(cRows(Fp).im[0], REF.fft_pad[1]);
  const Ft = call('fft', sig, 4);
  assert.deepEqual(shapeOf(Ft), [1, 4]);
  near(cRows(Ft).re[0], REF.fft_trunc[0]); near(cRows(Ft).im[0], REF.fft_trunc[1]);
  const X = MAT([[1, 2], [3, -1], [0, 4], [2, 2]]);
  const Fm = call('fft', X);
  near(cRows(Fm).re, REF.fft_mat[0]); near(cRows(Fm).im, REF.fft_mat[1]);
  const Fm2 = call('fft', X, E, 2);
  near(cRows(Fm2).re, REF.fft_mat2[0]); near(cRows(Fm2).im, REF.fft_mat2[1]);
  assert.deepEqual(shapeOf(call('fft', col(1, 2, 3, 4))), [4, 1]);
  const f1 = call('fft', 5);
  assert.ok(isMatrix(f1) && f1.im !== null); assert.deepEqual([f1.re[0], f1.im[0]], [5, 0]);
  assert.deepEqual(shapeOf(call('fft', X, 6)), [6, 2]);
  assert.deepEqual(shapeOf(call('fft', makeMatrix(0, 0))), [0, 0]);
  const fn = call('fft', row(1, NaN, 3));
  assert.ok(Array.from(fn.re).every(Number.isNaN));
  assert.ok(isComplex(call('fft', X, 1, 3))); // dim > 2: só com N = 1
  assert.equal(err(() => call('fft', X, 4, 3)).code, 'tooManyDims');
  assert.equal(err(() => call('fft', row(1, 2), 1.5)).code, 'badArgument');
  assert.ok(isComplex(call('fft', true)));
});

test('ifft: inversa, sempre complexa, N e dim', () => {
  const sig = row(1, 2, 0, -1, 3, 0.5, 2);
  const spec = call('fft', sig);
  const back = call('ifft', spec);
  assert.ok(isComplex(back));
  near(cRows(back).re[0], rowsOf(sig)[0], 1e-13);
  assert.ok(cRows(back).im[0].every((v) => Math.abs(v) < 1e-13));
  // referência numpy: ifft(fft(x) * (1..7))
  const S = cRows(spec);
  const prod = fromRows([S.re[0].map((v, k) => v * (k + 1))], [S.im[0].map((v, k) => v * (k + 1))]);
  const ib = call('ifft', prod);
  near(cRows(ib).re[0], REF.ifft[0], 1e-12); near(cRows(ib).im[0], REF.ifft[1], 1e-12);
  const X = MAT([[1, 2], [3, -1], [0, 4], [2, 2]]);
  near(cRows(call('ifft', call('fft', X))).re, rowsOf(X), 1e-13);
  assert.deepEqual(shapeOf(call('ifft', row(1, 2, 3), 5)), [1, 5]);
  assert.deepEqual(shapeOf(call('ifft', makeMatrix(0, 0))), [0, 0]);
  const one = call('ifft', 3);
  assert.ok(isMatrix(one) && one.im !== null);
});

test('fftshift e ifftshift', () => {
  assert.deepEqual(rowsOf(call('fftshift', row(0, 1, 2, 3, 4))), [[3, 4, 0, 1, 2]]);
  assert.deepEqual(rowsOf(call('ifftshift', row(3, 4, 0, 1, 2))), [[0, 1, 2, 3, 4]]);
  assert.deepEqual(rowsOf(call('fftshift', row(1, 2, 3, 4))), [[3, 4, 1, 2]]);
  assert.deepEqual(rowsOf(call('ifftshift', row(1, 2, 3, 4))), [[3, 4, 1, 2]]);
  assert.deepEqual(rowsOf(call('ifftshift', call('fftshift', row(1, 2, 3, 4, 5, 6, 7)))), [[1, 2, 3, 4, 5, 6, 7]]);
  assert.deepEqual(rowsOf(call('fftshift', col(1, 2, 3))), [[3], [1], [2]]);
  const M = MAT([[1, 2, 3], [4, 5, 6], [7, 8, 9]]);
  assert.deepEqual(rowsOf(call('fftshift', M)), [[9, 7, 8], [3, 1, 2], [6, 4, 5]]);
  assert.deepEqual(rowsOf(call('fftshift', M, 1)), [[7, 8, 9], [1, 2, 3], [4, 5, 6]]);
  assert.deepEqual(rowsOf(call('fftshift', M, 2)), [[3, 1, 2], [6, 4, 5], [9, 7, 8]]);
  const z = call('fftshift', fromRows([[1, 2, 3]], [[0, 1, 0]]));
  assert.ok(isComplex(z)); assert.deepEqual(Array.from(z.im), [0, 0, 1]);
  assert.deepEqual(rowsOf(M), [[1, 2, 3], [4, 5, 6], [7, 8, 9]]); // sem mutação
  assert.equal(call('fftshift', 5), 5);
});

test('filter: IIR e FIR, matriz por coluna, dim, estado zi/zf e complexo', () => {
  const x = row(1, 2, 0, -1, 3, 0.5, 2);
  const y = call('filter', row(0.2, 0.3, 0.1), row(1, -0.5, 0.25), x);
  assert.deepEqual(shapeOf(y), [1, 7]);
  near(rowsOf(y)[0], REF.filter);
  near(rowsOf(call('filter', row(1, 1, 1), 3, row(1, 2, 3, 4, 5)))[0], REF.filter_fir);
  assert.deepEqual(shapeOf(call('filter', 1, row(1, -0.5), col(1, 0, 0))), [3, 1]);
  near(rowsOf(call('filter', 1, row(1, -0.5), row(1, 0, 0, 0)))[0], [1, 0.5, 0.25, 0.125]);
  const X = MAT([[1, 2], [0, 1], [0, 0]]);
  near(rowsOf(call('filter', 1, row(1, -0.5), X)), [[1, 2], [0.5, 2], [0.25, 1]]);
  near(rowsOf(call('filter', 1, row(1, -0.5), X, E, 2)), [[1, 2.5], [0, 1], [0, 0]]);
  const b = row(0.2, 0.3, 0.1), a = row(1, -0.5, 0.25);
  const [y1, zf] = outs('filter', [b, a, row(1, 2, 0, -1)], 2);
  assert.deepEqual(shapeOf(zf), [2, 1]);
  const [y2] = outs('filter', [b, a, row(3, 0.5, 2), zf], 2);
  near([...rowsOf(y1)[0], ...rowsOf(y2)[0]], REF.filter);
  const [, zf2] = outs('filter', [1, row(1, -0.5), X], 2);
  assert.deepEqual(shapeOf(zf2), [1, 2]);
  const yc = call('filter', 1, row(1, -0.5), fromRows([[1, 0, 0]], [[1, 0, 0]]));
  assert.ok(isComplex(yc)); near(cRows(yc).re[0], [1, 0.5, 0.25]); near(cRows(yc).im[0], [1, 0.5, 0.25]);
  assert.ok(!isComplex(call('filter', 1, 1, row(1, 2))));
  assert.equal(err(() => call('filter', 1, row(0, 1), x)).code, 'badArgument');
  assert.equal(err(() => call('filter', row(1, 1), 1, x, row(1, 2, 3))).code, 'badArgument');
  assert.equal(err(() => call('filter', makeMatrix(0, 0), 1, x)).code, 'badArgument');
  assert.deepEqual(shapeOf(call('filter', 1, 1, makeMatrix(0, 0))), [0, 0]);
});

test('unwrap: np.unwrap, cutoff e dim', () => {
  const p = row(0, 2.5, 5, 7.5, 10, -1, 0.2, 3.5, 6.9);
  near(rowsOf(call('unwrap', p))[0], REF.unwrap, 1e-12);
  near(rowsOf(call('unwrap', row(0, 1.5, 3.0, 4.5, 6.0), 1.0))[0], REF.unwrap_cut, 1e-12);
  const M = MAT([[0, 0], [4, 1], [8, 2], [12, 3]]);
  near(rowsOf(call('unwrap', M)), [[0, 0], [4 - 2 * Math.PI, 1], [8 - 4 * Math.PI, 2], [12 - 6 * Math.PI, 3]], 1e-12, 'unwrap matriz');
  assert.deepEqual(shapeOf(call('unwrap', col(0, 4, 8))), [3, 1]);
  assert.equal(call('unwrap', 4), 4);
  assert.equal(err(() => call('unwrap', fromRows([[1, 2]], [[0, 1]]))).code, 'badArgument');
  assert.equal(err(() => call('unwrap', row(1, 2), -1)).code, 'badArgument');
});

test('janelas: hamming, hann, blackman (np.*), colunas, periodic', () => {
  const win = (name, n, flag) => (flag ? call(name, n, flag) : call(name, n));
  [5, 8].forEach((n, k) => {
    for (const [name, ref] of [['hamming', REF.hamming], ['hann', REF.hann], ['blackman', REF.blackman]]) {
      const w = win(name, n);
      assert.deepEqual(shapeOf(w), [n, 1], name);
      near(w.re, ref[k], 1e-14, name);
    }
  });
  near(win('hamming', 8, 'periodic').re, REF.hamming_p, 1e-14);
  near(win('hann', 8, 'PERIODIC').re, REF.hann_p, 1e-14);
  near(win('blackman', 8, 'periodic').re, REF.blackman_p, 1e-14);
  const h5 = win('hann', 5);
  assert.deepEqual([h5.re[0], h5.re[4]], [0, 0]); // extremos nulos (MATLAB hann simétrica)
  assert.equal(win('hamming', 1), 1);
  assert.deepEqual(shapeOf(win('hann', 0)), [0, 1]);
  assert.equal(err(() => win('hamming', 4.5)).code, 'badArgument');
  assert.equal(err(() => win('hamming', -1)).code, 'badArgument');
  assert.equal(err(() => win('hamming', 4, 'foo')).code, 'badArgument');
  assert.equal(err(() => call('hamming', row(1, 2))).code, 'scalarRequired');
});

// ---- estatística --------------------------------------------------------------------------------

const D = MAT([[2, 4, 1], [8, 3, 7], [5, 5, 9], [1, 0, 6]]);

test('std e var: colunas, linhas, w, dim e complexo (np.std/np.var)', () => {
  near(rowsOf(call('std', D))[0], REF.std);
  assert.deepEqual(shapeOf(call('std', D)), [1, 3]);
  near(rowsOf(call('std', D, 0, 2)).map((r) => r[0]), REF.std_row);
  assert.deepEqual(shapeOf(call('std', D, 0, 2)), [4, 1]);
  near(rowsOf(call('std', D, 1))[0], REF.std1);
  near(rowsOf(call('std', D, E, 1))[0], REF.std);
  near(rowsOf(call('var', D))[0], REF.var);
  near(call('std', row(1, 2, 3, 4)), Math.sqrt(5 / 3));
  assert.equal(call('var', col(1, 2, 3, 4), 1), 1.25);
  assert.equal(call('std', 5), 0);
  assert.ok(Number.isNaN(call('std', makeMatrix(0, 0))));
  assert.ok(Number.isNaN(call('var', row(1, NaN, 3))));
  assert.deepEqual(shapeOf(call('std', makeMatrix(0, 3))), [1, 3]);
  assert.deepEqual(shapeOf(call('std', D, 0, 3)), [4, 3]); // dim > 2: fatias de 1 elemento
  assert.ok(rowsOf(call('std', D, 0, 3)).flat().every((v) => v === 0));
  const z = fromRows([[1, 3, 0, -2, 1]], [[2, -1, 0.5, 0, 1]]); // |x - média|², resultado real
  const s = call('std', z);
  assert.equal(typeof s, 'number'); near(s, REF.std_c);
  near(call('var', z, 1), REF.var_c1);
  const [, m] = outs('std', [z], 2);
  assert.ok(isComplex(m)); near([m.re[0], m.im[0]], REF.mean_c);
  const [, mr] = outs('var', [D], 2);
  near(rowsOf(mr)[0], [4, 3, 5.75]);
  assert.equal(err(() => call('std', row(1, 2), 0.5)).code, 'badArgument');
  assert.equal(err(() => call('std', row(1, 2), row(1, 1))).code, 'scalarRequired');
  assert.equal(err(() => call('std', row(1, 2), 0, 0)).code, 'badArgument');
});

test('median e mode', () => {
  near(rowsOf(call('median', D))[0], REF.median);
  near(rowsOf(call('median', D, 2)).map((r) => r[0]), REF.median_row);
  assert.equal(call('median', row(3, 1, 4, 1, 5)), 3);
  assert.equal(call('median', row(4, 1, 3, 2)), 2.5);
  assert.ok(Number.isNaN(call('median', row(1, NaN, 3))));
  assert.ok(Number.isNaN(call('median', makeMatrix(0, 0))));
  assert.equal(call('median', row(Infinity, Infinity)), Infinity);
  assert.ok(Number.isNaN(call('median', row(-Infinity, Infinity))));
  assert.equal(call('median', true), 1);
  assert.deepEqual(rowsOf(D)[0], [2, 4, 1]); // sem mutação
  assert.equal(err(() => call('median', fromRows([[1, 2]], [[0, 1]]))).code, 'badArgument');
  assert.equal(call('mode', row(1, 2, 2, 3, 3)), 2); // menor dos mais frequentes
  const [m, f] = outs('mode', [row(5, 1, 1, 5, 7)], 2);
  assert.equal(m, 1); assert.equal(f, 2);
  near(rowsOf(call('mode', MAT([[1, 2], [1, 3], [2, 3]])))[0], [1, 3]);
  assert.equal(call('mode', row(NaN, 4, NaN, 4, 9)), 4);
  assert.ok(Number.isNaN(call('mode', row(NaN, NaN))));
  assert.ok(Number.isNaN(call('mode', makeMatrix(0, 0))));
  near(rowsOf(call('mode', MAT([[1, 1, 2], [2, 2, 2]]), 2)).map((r) => r[0]), [1, 2]);
});

// ---- integração e diferenças --------------------------------------------------------------------

test('trapz e cumtrapz (np.trapz)', () => {
  const y = row(1, 4, 2, 6, 3);
  near(call('trapz', y), REF.trapz);
  near(call('trapz', row(0, 0.5, 1.5, 2, 4), y), REF.trapz_x);
  near(call('trapz', col(0, 0.5, 1.5, 2, 4), y), REF.trapz_x); // orientações diferentes
  near(rowsOf(call('trapz', D))[0], REF.trapz_mat);
  near(rowsOf(call('trapz', D, 2)).map((r) => r[0]), REF.trapz_mat2);
  near(rowsOf(call('trapz', row(0, 1, 2, 3), D, 1))[0], REF.trapz_mat);
  near(rowsOf(call('trapz', col(0, 1, 2, 3), D))[0], REF.trapz_mat);
  near(rowsOf(call('trapz', D, D))[0], rowsOf(call('trapz', D, D, 1))[0]); // x do tamanho de y
  assert.equal(call('trapz', 5), 0);
  assert.equal(call('trapz', makeMatrix(0, 0)), 0);
  const c = call('cumtrapz', row(0, 0.5, 1.5, 2, 4), y);
  assert.deepEqual(shapeOf(c), [1, 5]);
  near(rowsOf(c)[0], [0, 1.25, 4.25, 6.25, 15.25]);
  near(c.re[4], REF.trapz_x);
  const cm = call('cumtrapz', D);
  assert.deepEqual(shapeOf(cm), [4, 3]);
  near(rowsOf(cm)[3], REF.trapz_mat);
  near(rowsOf(cm)[0], [0, 0, 0]);
  near(rowsOf(call('cumtrapz', D, 2))[1], [0, 5.5, 10.5]);
  const zc = call('trapz', fromRows([[1, 3, 5]], [[0, 2, 0]]));
  assert.ok(isComplex(zc)); near([zc.re[0], zc.im[0]], [6, 2]);
  assert.equal(err(() => call('trapz', row(1, 2), row(1, 2, 3))).code, 'badArgument');
});

test('diff: ordem, dim e esgotamento', () => {
  near(rowsOf(call('diff', D)), REF.diff);
  near(rowsOf(call('diff', D, 1, 2)), REF.diff_row);
  near(rowsOf(call('diff', D, 2)), REF.diff2);
  near(rowsOf(call('diff', row(1, 4, 9, 16, 25, 36), 3))[0], REF.diff3v);
  assert.deepEqual(shapeOf(call('diff', row(1, 4, 9))), [1, 2]);
  assert.deepEqual(shapeOf(call('diff', col(1, 4, 9))), [2, 1]);
  assert.deepEqual(shapeOf(call('diff', row(1, 4, 9), 3)), [0, 0]); // esgota: []
  assert.deepEqual(shapeOf(call('diff', 5)), [0, 0]);
  assert.deepEqual(shapeOf(call('diff', makeMatrix(0, 0))), [0, 0]);
  assert.deepEqual(shapeOf(call('diff', row(1, 4, 9), 5, 2)), [1, 0]);
  assert.deepEqual(shapeOf(call('diff', MAT([[1, 2], [3, 5]]), 2)), [1, 1]); // 2×2 ordem 2 → 1×2 → 1×1
  assert.deepEqual(rowsOf(call('diff', row(1, 4, 9), 0)), [[1, 4, 9]]);
  const dc = call('diff', fromRows([[1, 2, 4]], [[0, 1, 3]]));
  assert.ok(isComplex(dc)); near(cRows(dc).re[0], [1, 2]); near(cRows(dc).im[0], [1, 2]);
  assert.equal(err(() => call('diff', row(1, 2), 1, 3)).code, 'tooManyDims');
  assert.equal(err(() => call('diff', row(1, 2), 1.5)).code, 'badArgument');
  assert.equal(err(() => call('diff', row(1, 2), -1)).code, 'badArgument');
});

// ---- interp1, logspace, meshgrid ----------------------------------------------------------------

test('interp1: linear (np.interp com NaN fora), nearest, previous, next', () => {
  const xp = row(0, 1, 2.5, 4, 6), fp = row(1, 3, 2, 5, 4);
  const v = call('interp1', xp, fp, row(-1, 0, 0.5, 2, 3.7, 6, 7));
  assert.deepEqual(shapeOf(v), [1, 7]);
  near(rowsOf(v)[0], REF.interp);
  assert.deepEqual(shapeOf(call('interp1', xp, fp, col(0.5, 1.5))), [2, 1]); // formato de xi
  assert.deepEqual(shapeOf(call('interp1', col(0, 1, 2), row(5, 6, 7), 0.5)), [1, 1]);
  assert.equal(call('interp1', xp, fp, 1.75), 2.5);
  assert.equal(call('interp1', row(2.5, 0, 1, 6, 4), row(2, 1, 3, 4, 5), 1.75), 2.5); // x desordenado
  assert.equal(call('interp1', row(1, 2), row(10, 20), 1.5, 'nearest'), 20); // empate sobe
  near(rowsOf(call('interp1', xp, fp, row(0.4, 0.6, 2.4, 3.2, 5.9), 'nearest'))[0], [1, 3, 2, 2, 4]);
  near(rowsOf(call('interp1', xp, fp, row(0, 0.9, 1, 2.4, 4, 5), 'previous'))[0], [1, 1, 3, 3, 5, 5]);
  near(rowsOf(call('interp1', xp, fp, row(0, 0.9, 1, 2.6, 4, 5), 'next'))[0], [1, 3, 3, 5, 5, 4]);
  assert.ok(Number.isNaN(call('interp1', xp, fp, 6.5, 'previous')));
  assert.equal(call('interp1', xp, fp, 7, 'linear', 0), 0); // valor de extrapolação
  assert.equal(call('interp1', xp, fp, -1, 'extrap'), -1); // reta do primeiro segmento
  assert.equal(call('interp1', xp, fp, 8, 'linear', 'extrap'), 3); // último segmento: 4 + (-0.5)*2
  assert.equal(call('interp1', xp, fp, 8, 'extrap', 'nearest'), 4);
  assert.ok(Number.isNaN(call('interp1', xp, fp, NaN)));
  assert.equal(call('interp1', row(10, 20, 40), 2.5), 30); // interp1(y, xi): x = 1..n
  const o = call('interp1', row(0, 1, 2), MAT([[0, 10], [1, 20], [4, 40]]), row(0.5, 1.5, 3)); // y matriz
  assert.deepEqual(shapeOf(o), [3, 2]);
  near(rowsOf(o), [[0.5, 15], [2.5, 30], [NaN, NaN]]);
  assert.deepEqual(shapeOf(call('interp1', xp, fp, makeMatrix(0, 0))), [0, 0]);
  assert.equal(err(() => call('interp1', row(1, 1, 2), row(1, 2, 3), 1.5)).code, 'badArgument');
  assert.equal(err(() => call('interp1', row(1), row(1), 1)).code, 'badArgument');
  assert.equal(err(() => call('interp1', row(1, 2, 3), row(1, 2), 1)).code, 'badArgument');
  assert.equal(err(() => call('interp1', xp, fp, 1, 'pchip')).code, 'badArgument');
});

test('interp1 spline (not-a-knot): reproduz cúbicas exatamente', () => {
  const cubic = (x) => 0.5 * x ** 3 - 2 * x ** 2 + x - 3;
  const xs = [-2, -0.5, 1, 2.5, 3, 5.5, 6];
  const q = [-2, -1.3, 0, 0.7, 2.9, 4.1, 6, 7.5, -3];
  const v = call('interp1', row(...xs), row(...xs.map(cubic)), row(...q), 'spline', 'extrap');
  near(rowsOf(v)[0], q.map(cubic), 1e-11);
  assert.ok(Number.isNaN(call('interp1', row(...xs), row(...xs.map(cubic)), 7.5, 'spline')));
  near(call('interp1', row(0, 1, 2, 3), row(0, 1, 8, 27), 1.5, 'spline'), 3.375, 1e-13);
  near(call('interp1', row(0, 1, 2), row(0, 1, 4), 1.5, 'spline'), 2.25, 1e-13); // 3 pontos: parábola
  near(call('interp1', row(0, 2), row(1, 5), 1, 'spline'), 3, 1e-13); // 2 pontos: reta
  const ys2 = [1, -2, 0.5, 4, 3], xn = [0, 1, 2.5, 3, 7]; // passa pelos nós
  near(rowsOf(call('interp1', row(...xn), row(...ys2), row(...xn), 'spline'))[0], ys2, 1e-12);
});

test('logspace e meshgrid', () => {
  near(rowsOf(call('logspace', -1, 3, 6))[0], REF.logspace, 1e-12);
  assert.equal(call('logspace', 0, 2, 1), 100);
  assert.deepEqual(shapeOf(call('logspace', 0, 1)), [1, 50]);
  assert.deepEqual(shapeOf(call('logspace', 0, 1, 0)), [1, 0]);
  near(rowsOf(call('logspace', 0, 2, 3))[0], [1, 10, 100]);
  assert.equal(err(() => call('logspace', row(1, 2), 1)).code, 'scalarRequired');
  const [X, Y] = outs('meshgrid', [row(1, 2, 3), row(10, 20)], 2);
  assert.deepEqual(rowsOf(X), REF.mesh[0]); assert.deepEqual(rowsOf(Y), REF.mesh[1]);
  const [X1, Y1] = outs('meshgrid', [col(1, 2)], 2);
  assert.deepEqual(rowsOf(X1), [[1, 2], [1, 2]]); assert.deepEqual(rowsOf(Y1), [[1, 1], [2, 2]]);
  assert.deepEqual(shapeOf(call('meshgrid', row(1, 2, 3), col(1, 2))), [2, 3]);
  assert.equal(err(() => call('meshgrid', fromRows([[1, 2]], [[0, 1]]))).code, 'badArgument');
});

test('argumentos nunca são alterados e aridade é verificada', () => {
  const snap = (v) => JSON.stringify(toRows(v));
  const cases = [['roots', row(1, -3, 2)], ['polyval', row(1, 2, 3), row(1, 2)], ['conv', row(1, 2), row(3, 4)], ['fft', D], ['ifft', D], ['fftshift', D],
    ['filter', row(1, 1), row(1), D], ['unwrap', D], ['std', D], ['median', D], ['mode', D], ['trapz', D], ['cumtrapz', D], ['diff', D],
    ['interp1', row(0, 1, 2), row(1, 2, 3), row(0.5)], ['deconv', row(1, 5, 6), row(1, 2)]];
  for (const [n, ...a] of cases) {
    const before = a.map(snap);
    assertCanonical(outs(n, a)[0]);
    assert.deepEqual(a.map(snap), before, n);
  }
  assert.equal(err(() => outs('roots', [row(1, 2), 3])).code, 'tooManyInputs');
  assert.equal(err(() => outs('conv', [row(1, 2)])).code, 'tooFewInputs');
  assert.equal(err(() => outs('std', [D], 3)).code, 'tooManyOutputs');
  assert.equal(err(() => outs('hamming', [4, 'periodic', 1])).code, 'tooManyInputs');
});

// ---- xcorr ----------------------------------------------------------------------------------------

// Referência independente: soma direta r(m) = Σ_n x(n+m)·conj(y(n)), com x e y completados com zeros até N.
function directXcorr(x, y, maxlag, scale = 'none') {
  const N = Math.max(x.length, y.length);
  const g = (v, i) => (i >= 0 && i < v.length ? v[i] : [0, 0]);
  const out = [];
  const lags = [];
  for (let m = 0 - maxlag; m <= maxlag; m++) {
    let re = 0;
    let im = 0;
    for (let n = 0; n < N; n++) {
      const a = g(x, n + m);
      const b = g(y, n);
      if (n + m < 0 || n + m >= N) continue;
      re += a[0] * b[0] + a[1] * b[1];
      im += a[1] * b[0] - a[0] * b[1];
    }
    let d = 1;
    if (scale === 'biased') d = N;
    else if (scale === 'unbiased') d = N - Math.abs(m) > 0 ? N - Math.abs(m) : 1;
    else if (scale === 'coeff') d = Math.sqrt(x.reduce((s, z) => s + z[0] ** 2 + z[1] ** 2, 0) * y.reduce((s, z) => s + z[0] ** 2 + z[1] ** 2, 0));
    out.push([re / d, im / d]);
    lags.push(m);
  }
  return { out, lags };
}
const same = (v, rowsExpected, r, c) => { assert.deepEqual(sizeOf(v), [r, c]); assert.deepEqual(toRows(v), rowsExpected); };
const pairsOf = (v) => (typeof v === 'number' ? [[v, 0]] : Array.from({ length: v.rows * v.cols }, (_, k) => [v.re[k], v.im ? v.im[k] : 0]));
const asPairs = (arr) => arr.map((x) => [x, 0]);
function prng(seed) { let a = seed; return () => { a = (a * 1664525 + 1013904223) % 4294967296; return a / 4294967296 - 0.5; }; }
const closeTo = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} != ${b} (tol ${tol})`);

test('xcorr: metadados e exemplo conhecido xcorr([1 2 3]) = [3 8 14 8 3]', () => {
  const e = lookup('xcorr');
  assert.equal(e.pure, true);
  assert.equal(e.maxOut, 2);
  assert.equal(e.retClass, 'realToReal');
  const [r, lags] = outs('xcorr', [row(1, 2, 3)], 2);
  same(r, [[3, 8, 14, 8, 3]], 1, 5);
  same(lags, [[-2, -1, 0, 1, 2]], 1, 5);
  // autocorrelação: simétrica, r(0) = Σ x²
  const [rc] = outs('xcorr', [col(1, -2, 0.5, 4)], 1);
  const v = Array.from(rc.re);
  assert.equal(rc.cols, 1);
  for (let k = 0; k < v.length; k++) closeTo(v[k], v[v.length - 1 - k], 1e-15);
  closeTo(v[3], 1 + 4 + 0.25 + 16, 1e-14);
});

test('xcorr: soma direta, quatro modos de escala, maxlag e vetores de comprimentos diferentes', () => {
  const rnd = prng(7);
  const x = Array.from({ length: 7 }, rnd);
  const y = Array.from({ length: 5 }, rnd);
  for (const scale of ['none', 'biased', 'unbiased', 'coeff']) {
    for (const maxlag of [undefined, 0, 2, 6, 9]) {
      const args = [row(...x), row(...y)];
      if (maxlag !== undefined) args.push(maxlag);
      if (scale !== 'none' || maxlag === 2) args.push(scale);
      const [r, lags] = outs('xcorr', args, 2);
      const ml = maxlag === undefined ? 6 : maxlag;
      const ref = directXcorr(asPairs(x), asPairs(y), ml, scale);
      const got = pairsOf(r);
      assert.equal(got.length, 2 * ml + 1);
      got.forEach((g, k) => closeTo(g[0], ref.out[k][0], 1e-14, `${scale} maxlag=${maxlag} k=${k}`));
      assert.deepEqual(typeof lags === 'number' ? [lags] : Array.from(lags.re), ref.lags);
      assert.ok(!isComplex(r));
    }
  }
});

test('xcorr: relações entre os modos (biased = r/N, unbiased = r/(N-|m|), coeff com r(0) = 1)', () => {
  const x = [2, -1, 3, 0.5, 1];
  const N = 5;
  const raw = Array.from(call('xcorr', row(...x)).re);
  const bi = Array.from(call('xcorr', row(...x), 'biased').re);
  const un = Array.from(call('xcorr', row(...x), 'unbiased').re);
  const co = Array.from(call('xcorr', row(...x), 'coeff').re);
  raw.forEach((r, k) => {
    const m = k - (N - 1);
    closeTo(bi[k], r / N, 1e-15);
    closeTo(un[k], r / (N - Math.abs(m)), 1e-15);
    closeTo(co[k], r / raw[N - 1], 1e-15);
  });
  closeTo(co[N - 1], 1, 1e-15);
  // coeff entre dois sinais: |r| ≤ 1 (Cauchy-Schwarz) e o valor é r/√(Σx²·Σy²)
  const y = [1, 4, -2, 0, 1];
  for (const v of call('xcorr', row(...x), row(...y), 'coeff').re) assert.ok(Math.abs(v) <= 1 + 1e-14);
  // unbiased com maxlag além de N-1: o divisor vira 1 e r é zero ali
  // x = [1 2]: r(0) = 5, r(±1) = 2; lags -4..4 → [0 0 0 2 2,5 2 0 0 0] (r(0)/2, r(±1)/1)
  assert.deepEqual(Array.from(call('xcorr', row(1, 2), 4, 'unbiased').re), [0, 0, 0, 2, 2.5, 2, 0, 0, 0]);
});

test('xcorr: sinal atrasado tem pico no atraso (convenção r(m) = Σ x(n+m)·y(n)): x(n) = y(n-d) → pico em m = d', () => {
  const y = row(1, 2, 3, 0, 0, 0);
  const x = row(0, 0, 1, 2, 3, 0); // y atrasado de 2
  const [r, lags] = outs('xcorr', [x, y], 2);
  let best = 0;
  r.re.forEach((v, k) => { if (v > r.re[best]) best = k; });
  assert.equal(lags.re[best], 2);
  closeTo(r.re[best], 14, 1e-14);
  const [r2, l2] = outs('xcorr', [y, x], 2); // trocar os argumentos inverte o atraso
  let b2 = 0;
  r2.re.forEach((v, k) => { if (v > r2.re[b2]) b2 = k; });
  assert.equal(l2.re[b2], -2);
});

test('xcorr: complexos (conjuga y), saída complexa; real não vira complexo', () => {
  const x = [[1, 1], [0, 2], [-1, 0.5]];
  const y = [[2, -1], [1, 1], [0, 3]];
  const X = fromRows([x.map((z) => z[0])], [x.map((z) => z[1])]);
  const Y = fromRows([y.map((z) => z[0])], [y.map((z) => z[1])]);
  const r = call('xcorr', X, Y);
  assert.ok(isComplex(r));
  const ref = directXcorr(x, y, 2);
  pairsOf(r).forEach((g, k) => { closeTo(g[0], ref.out[k][0], 1e-14); closeTo(g[1], ref.out[k][1], 1e-14); });
  // autocorrelação complexa é hermitiana: r(-m) = conj(r(m)) e r(0) é real
  const ra = pairsOf(call('xcorr', X));
  for (let k = 0; k < ra.length; k++) { closeTo(ra[k][0], ra[ra.length - 1 - k][0], 1e-14); closeTo(ra[k][1], -ra[ra.length - 1 - k][1], 1e-14); }
  closeTo(ra[2][1], 0, 1e-14);
  // real x complexo y: complexo; escalar complexo
  assert.ok(isComplex(call('xcorr', row(1, 2), Y.cols === 3 ? fromRows([[1, 2]], [[1, 0]]) : Y)));
  assert.ok(isComplex(call('xcorr', fromRows([[0]], [[1]]))));
  assert.ok(!isComplex(call('xcorr', row(1, 2))));
});

test('xcorr: caminho por FFT (muitos atrasos) coincide com a soma direta', () => {
  const rnd = prng(99);
  const x = Array.from({ length: 1500 }, rnd);
  const y = Array.from({ length: 1400 }, rnd);
  const r = call('xcorr', row(...x), row(...y));
  const ref = directXcorr(asPairs(x), asPairs(y), 1499);
  const scale = Math.max(...ref.out.map((z) => Math.abs(z[0])));
  let maxErr = 0;
  pairsOf(r).forEach((g, k) => { maxErr = Math.max(maxErr, Math.abs(g[0] - ref.out[k][0])); assert.equal(g[1], 0); });
  assert.ok(maxErr <= 1e-12 * scale * 10, `erro máximo ${maxErr}`);
  // maxlag muito maior que N: zeros fora de ±(N-1), sem aliasing do FFT
  const long = pairsOf(call('xcorr', row(...x.slice(0, 600)), 4000));
  assert.equal(long.length, 8001);
  assert.ok(long.slice(0, 4000 - 599).every((z) => z[0] === 0) && long.slice(4000 + 600).every((z) => z[0] === 0));
});

test('xcorr: orientação (linha só se x e y são linhas), lags sempre linha', () => {
  assert.deepEqual(sizeOf(call('xcorr', row(1, 2, 3))), [1, 5]);
  assert.deepEqual(sizeOf(call('xcorr', col(1, 2, 3))), [5, 1]);
  assert.deepEqual(sizeOf(call('xcorr', row(1, 2, 3), col(1, 2, 3))), [5, 1]);
  assert.deepEqual(sizeOf(call('xcorr', col(1, 2, 3), row(1, 2, 3))), [5, 1]);
  assert.deepEqual(sizeOf(call('xcorr', row(1, 2, 3), row(1, 2))), [1, 5]);
  assert.deepEqual(sizeOf(outs('xcorr', [col(1, 2, 3)], 2)[1]), [1, 5]);
  assert.equal(call('xcorr', 3), 9); // escalar: r(0) = x²
  assert.equal(call('xcorr', 3, 'coeff'), 1);
  assert.equal(call('xcorr', true), 1);
  // segundo argumento escalar é maxlag (e não y), mesmo com x escalar
  assert.deepEqual(sizeOf(call('xcorr', row(1, 2, 3), 1)), [1, 3]);
  same(call('xcorr', row(1, 2, 3), 0), [[14]].map((r) => r), 1, 1);
});

test('xcorr: bordas e erros', () => {
  assert.equal(err(() => call('xcorr', MAT([[1, 2], [3, 4]]))).code, 'badArgument'); // matriz (multicanal)
  assert.equal(err(() => call('xcorr', E)).code, 'badArgument');
  assert.equal(err(() => call('xcorr', row(1, NaN))).code, 'badArgument');
  assert.equal(err(() => call('xcorr', row(1, Infinity), row(1, 2))).code, 'badArgument');
  assert.equal(err(() => call('xcorr', row(1, 2), row(1, 2), 1.5)).code, 'badArgument');
  assert.equal(err(() => call('xcorr', row(1, 2), -1)).code, 'badArgument');
  assert.equal(err(() => call('xcorr', row(1, 2), NaN)).code, 'badArgument');
  assert.equal(err(() => call('xcorr', row(1, 2), fromRows([[1]], [[1]]))).code, 'badArgument'); // maxlag complexo
  assert.equal(err(() => call('xcorr', row(1, 2), 'foo')).code, 'badArgument');
  assert.equal(err(() => call('xcorr', row(1, 2), 'coeff', 1)).code, 'badArgument'); // texto só no fim
  assert.equal(err(() => call('xcorr', row(1, 2), row(1, 2), 1, 'coeff', 2)).code, 'tooManyInputs');
  assert.equal(err(() => call('xcorr', row(1, 2), E)).code, 'badArgument'); // y vazio
  assert.equal(err(() => call('xcorr', row(1, 2), 1e9)).code, 'matrixTooLarge');
  assert.equal(err(() => outs('xcorr', [row(1)], 3)).code, 'tooManyOutputs');
  assert.ok(Number.isNaN(call('xcorr', row(0, 0), 'coeff').re[0]) || Number.isNaN(call('xcorr', row(0, 0), 'coeff'))); // 0/0
  // argumentos não são alterados
  const x = row(3, 1, 2);
  const snap = Array.from(x.re);
  call('xcorr', x, 'biased');
  assert.deepEqual(Array.from(x.re), snap);
});

// ---- freqz ----------------------------------------------------------------------------------------

// Referência independente: B(e^{jw})/A(e^{jw}) com potências calculadas por cos/sin(kw) (sem Horner).
function directFreqz(b, a, w) {
  const ev = (c) => c.reduce((s, ck, k) => [s[0] + ck * Math.cos(k * w), s[1] - ck * Math.sin(k * w)], [0, 0]);
  const num = ev(b);
  const den = ev(a);
  const d = den[0] ** 2 + den[1] ** 2;
  return [(num[0] * den[0] + num[1] * den[1]) / d, (num[1] * den[0] - num[0] * den[1]) / d];
}

test('freqz: metadados, grade de n pontos em [0, pi) e tamanho padrão 512', () => {
  const e = lookup('freqz');
  assert.equal(e.pure, true);
  assert.equal(e.retClass, 'alwaysComplex');
  assert.equal(e.maxOut, 2);
  assert.ok(e.plotsWithoutOutput);
  const [h, w] = outs('freqz', [row(1, 1), 1, 8], 2);
  assert.deepEqual(sizeOf(h), [8, 1]);
  assert.deepEqual(sizeOf(w), [8, 1]);
  assert.ok(isComplex(h) && !isComplex(w));
  for (let k = 0; k < 8; k++) closeTo(w.re[k], (Math.PI * k) / 8, 1e-15);
  assert.ok(Math.max(...w.re) < Math.PI); // π não está na grade
  const [h0, w0] = outs('freqz', [row(1, 2, 1)], 2);
  assert.deepEqual(sizeOf(h0), [512, 1]);
  closeTo(w0.re[511], (Math.PI * 511) / 512, 1e-14);
});

test('freqz: igual à avaliação direta de B(e^{jw})/A(e^{jw}) (FIR, IIR, coeficientes aleatórios)', () => {
  const rnd = prng(3);
  for (const [b, a] of [[[1, 1], [1]], [[0.2, 0.4, 0.2], [1, -0.5, 0.25]], [Array.from({ length: 6 }, rnd), [1, ...Array.from({ length: 4 }, () => rnd() * 0.3)]], [[1, -2, 1], [1, 0, 0, 0.5]]]) {
    const [h, w] = outs('freqz', [row(...b), row(...a), 64], 2);
    for (let k = 0; k < 64; k++) {
      const ref = directFreqz(b, a, w.re[k]);
      closeTo(h.re[k], ref[0], 1e-13 * (1 + Math.hypot(...ref)), `re k=${k}`);
      closeTo(h.im[k], ref[1], 1e-13 * (1 + Math.hypot(...ref)), `im k=${k}`);
    }
  }
});

test('freqz: casos analíticos — média móvel de 2 pontos e passa-baixas de 1ª ordem; ganho DC', () => {
  const [h, w] = outs('freqz', [row(1, 1), 1, 100], 2);
  for (let k = 0; k < 100; k++) { // 1 + e^{-jw}: módulo 2|cos(w/2)|, fase -w/2
    closeTo(Math.hypot(h.re[k], h.im[k]), 2 * Math.cos(w.re[k] / 2), 1e-14);
    closeTo(Math.atan2(h.im[k], h.re[k]), -w.re[k] / 2, 1e-14);
  }
  const [g] = outs('freqz', [1, row(1, -0.5), 100], 2); // |H|² = 1/(1,25 - cos w)
  const [, w2] = outs('freqz', [1, row(1, -0.5), 100], 2);
  for (let k = 0; k < 100; k++) closeTo(g.re[k] ** 2 + g.im[k] ** 2, 1 / (1.25 - Math.cos(w2.re[k])), 1e-14);
  // ω = 0: H = Σb / Σa, exatamente real
  const [hd] = outs('freqz', [row(0.2, 0.4, 0.2), row(1, -0.5, 0.25), 4], 2);
  assert.equal(hd.im[0], 0);
  closeTo(hd.re[0], 0.8 / 0.75, 1e-15);
  // a não é normalizada: freqz(2, 2) = 1
  closeTo(call('freqz', 2, 2, 3).re[1], 1, 1e-15);
});

test('freqz: vetor de frequências w, n = 1 e coeficientes complexos', () => {
  const wv = [0, 0.5, 1, 2.5, 3.14159];
  const [h, w] = outs('freqz', [row(0.3, 0.6), row(1, -0.4), row(...wv)], 2);
  assert.deepEqual(Array.from(w.re), wv);
  // orientação de w (Octave 10.2: freqz(b, a, [0 0.5 1 2]) é 1×4): w linha → h e w em linha; w coluna → colunas; n → colunas
  assert.deepEqual([sizeOf(h), sizeOf(w)], [[1, 5], [1, 5]]);
  const [hcol, wcol] = outs('freqz', [row(1, 2), 1, col(0, 1, 2)], 2);
  assert.deepEqual([sizeOf(hcol), sizeOf(wcol)], [[3, 1], [3, 1]]);
  assert.deepEqual(sizeOf(outs('freqz', [row(1, 2), 1, 4], 2)[0]), [4, 1]);
  wv.forEach((x, k) => { const ref = directFreqz([0.3, 0.6], [1, -0.4], x); closeTo(h.re[k], ref[0], 1e-14); closeTo(h.im[k], ref[1], 1e-14); });
  assert.deepEqual(sizeOf(outs('freqz', [row(1, 2), 1, col(0, 1, 2)], 2)[0]), [3, 1]); // w pode ser coluna
  // w pode passar de π e ser negativo (H(e^{-jw}) = conj(H(e^{jw})) para coeficientes reais)
  const [hn] = outs('freqz', [row(1, 2, 3), row(1, 0.1), row(-1, 1)], 2);
  closeTo(hn.re[0], hn.re[1], 1e-15);
  closeTo(hn.im[0], -hn.im[1], 1e-15);
  const [h1, w1] = outs('freqz', [row(1, 1), 1, 1], 2);
  assert.equal(w1, 0);
  assert.ok(isComplex(h1) && h1.rows === 1 && h1.cols === 1);
  assert.equal(h1.re[0], 2);
  // b complexo: H = 1i·(1 + e^{-jw})
  const [hc] = outs('freqz', [fromRows([[0, 0]], [[1, 1]]), 1, 4], 2);
  closeTo(hc.re[0], 0, 1e-15);
  closeTo(hc.im[0], 2, 1e-15);
  assert.ok(isComplex(call('freqz', 1, 1, 2)));
});

test('freqz: consistente com freqresp de tf discreto e com os polos (módulo máximo perto do polo)', () => {
  const b = [0.2, 0.4, 0.2];
  const a = [1, -0.5, 0.25];
  const G = call('tf', row(...b), row(...a), 1);
  const wv = row(0.1, 0.7, 1.3, 2.9);
  const Hfr = call('freqresp', G, wv);
  const [h] = outs('freqz', [row(...b), row(...a), wv], 2);
  for (let k = 0; k < 4; k++) { closeTo(h.re[k], Hfr.re[k], 1e-13); closeTo(h.im[k], Hfr.im[k], 1e-13); }
  // polo sobre o círculo unitário: H(1) = Inf em ω = 0, resto finito
  const [hp] = outs('freqz', [1, row(1, -1), 4], 2);
  assert.equal(hp.re[0], Infinity);
  assert.ok(Number.isFinite(hp.re[1]) && Number.isFinite(hp.im[1]));
});

test('freqz: erros e limites', () => {
  assert.equal(err(() => call('freqz', E)).code, 'badArgument'); // b vazio
  assert.equal(err(() => call('freqz', MAT([[1, 2], [3, 4]]))).code, 'badArgument'); // matriz
  assert.equal(err(() => call('freqz', row(1, NaN))).code, 'badArgument');
  assert.equal(err(() => call('freqz', row(1, 2), 1, 0)).code, 'badArgument'); // n = 0
  assert.equal(err(() => call('freqz', row(1, 2), 1, 2.5)).code, 'badArgument'); // n não inteiro
  assert.equal(err(() => call('freqz', row(1, 2), 1, -3)).code, 'badArgument');
  assert.equal(err(() => call('freqz', row(1, 2), 1, row(0, NaN))).code, 'badArgument');
  assert.equal(err(() => call('freqz', row(1, 2), 1, fromRows([[1, 2]], [[0, 1]]))).code, 'badArgument'); // w complexo
  assert.equal(err(() => call('freqz', row(1, 2), 1, MAT([[1, 2], [3, 4]]))).code, 'badArgument');
  assert.equal(err(() => call('freqz', row(1, 2), 1, 1e9)).code, 'matrixTooLarge');
  assert.equal(err(() => call('freqz', row(1, 2), 1, 8, 1)).code, 'tooManyInputs'); // sem fs nem 'whole'
  assert.equal(err(() => call('freqz')).code, 'tooFewInputs');
  assert.equal(err(() => outs('freqz', [row(1)], 3)).code, 'tooManyOutputs');
  // a = [] e n = [] valem os padrões (a = 1, n = 512)
  const h = call('freqz', row(1, 1), E, E);
  assert.deepEqual(sizeOf(h), [512, 1]);
  assert.equal(h.re[0], 2);
  // entradas não são alteradas
  const b = row(1, 2, 3);
  const snap = Array.from(b.re);
  call('freqz', b, 1, 4);
  assert.deepEqual(Array.from(b.re), snap);
});
