// Seções de 1ª e 2ª ordem (zpk e paralela) e conversões seguras entre layouts: core/tf-sections.js e fastsim/tf-layouts.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { zpkSections, zpkToSS, parallelToSS, parallelSections, polyToZpk, zpkToParallel, splitRoots, groupConjugates, normalizeParallel } from '../assets/js/core/tf-sections.js';
import { convertTfLayout, parseVector, parseComplexVector, formatComplexVector } from '../assets/js/fastsim/tf-layouts.js';
import { tf2zpk, zpk2tf } from '../assets/js/core/analysis.js';

// H(x) = C (xI − A)^-1 B + D num ponto complexo x (eliminação de Gauss complexa, só para o teste)
const cm = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const cd = (a, b) => { const m = b[0] ** 2 + b[1] ** 2; return [(a[0] * b[0] + a[1] * b[1]) / m, (a[1] * b[0] - a[0] * b[1]) / m]; };
function evalSS({ A, B, C, D }, x) {
  const n = A.length;
  const M = A.map((r, i) => [...r.map((v, j) => (i === j ? [x[0] - v, x[1]] : [-v, 0])), [B[i][0], 0]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.hypot(...M[r][c]) > Math.hypot(...M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = cd(M[r][c], M[c][c]); for (let j = c; j <= n; j++) { const t = cm(f, M[c][j]); M[r][j] = [M[r][j][0] - t[0], M[r][j][1] - t[1]]; } }
  }
  let y = [D[0][0], 0];
  for (let i = 0; i < n; i++) { const xi = cd(M[i][n], M[i][i]); const t = cm([C[0][i], 0], xi); y = [y[0] + t[0], y[1] + t[1]]; }
  return y;
}
const polyAt = (c, x) => c.reduce((s, v) => { const t = cm(s, x); return [t[0] + v, t[1]]; }, [0, 0]);
const near = (a, b, tol, m) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol * Math.max(1, Math.hypot(...b)), `${m}: ${a} vs ${b}`);
const W = [[0, 0.3], [0, 2], [0, 17], [0, 400], [0.5, 1]];

test('zpk: cascata de seções reproduz k∏(s−z)/∏(s−p) em vários pontos, com zeros reais e complexos', () => {
  const spec = { z: [-4], zc: [[-1, 3]], p: [-2, -7], pc: [[-3, 5]], k: 3 };
  const ss = zpkToSS(spec);
  const { num, den } = zpk2tf([[-4, 0], [-1, 3], [-1, -3]], [[-2, 0], [-7, 0], [-3, 5], [-3, -5]], 3);
  for (const x of W) near(evalSS(ss, x), (() => cd(polyAt(num, x), polyAt(den, x)))(), 1e-9, `s=${x}`);
});

test('zpk: par complexo de zeros com polos só reais funde duas seções de 1ª ordem; zeros demais recusados', () => {
  const ss = zpkToSS({ zc: [[-1, 3]], p: [-2, -5, -7], k: 3 });
  const { num, den } = zpk2tf([[-1, 3], [-1, -3]], [[-2, 0], [-5, 0], [-7, 0]], 3);
  for (const x of W) near(evalSS(ss, x), cd(polyAt(num, x), polyAt(den, x)), 1e-9, `s=${x}`);
  assert.throws(() => zpkSections({ z: [-1, -2], p: [-3] }), /imprópria/);
  assert.throws(() => zpkSections({ zc: [[-1, 3]], p: [-3, -4], pc: [] , z: [-9]}), /imprópria|zeros/);
  assert.throws(() => zpkSections({ p: [] }), /ao menos um polo/);
  assert.throws(() => zpkSections({ p: [-1], pc: [[-1, -2]] }), /imaginária positiva/);
});

test('paralela: residue (s) e residuez (z) reproduzem a soma dos termos', () => {
  const spec = { r: [1, 2], p: [-1, -3], rc: [[1, 0.5]], pc: [[-1, 2]], d: 0.5 };
  const ss = parallelToSS(spec, 's');
  for (const x of W) {
    let y = [0.5, 0];
    for (const [r, p] of [[1, -1], [2, -3]]) { const t = cd([r, 0], [x[0] - p, x[1]]); y = [y[0] + t[0], y[1] + t[1]]; }
    for (const s of [[-1, 2], [-1, -2]]) { const rr = s[1] > 0 ? [1, 0.5] : [1, -0.5], t = cd(rr, [x[0] - s[0], x[1] - s[1]]); y = [y[0] + t[0], y[1] + t[1]]; }
    near(evalSS(ss, x), y, 1e-9, `s=${x}`);
  }
  const sz = parallelToSS(spec, 'z');
  for (const x of [[0.3, 0.4], [-0.5, 0.2], [1.5, -0.7]]) {
    let y = [0.5, 0];
    const term = (r, p) => cd(r, [1 - (p[0] * x[0] + p[1] * x[1]) / (x[0] ** 2 + x[1] ** 2), (p[0] * x[1] - p[1] * x[0]) / (x[0] ** 2 + x[1] ** 2)]);   // r / (1 − p z⁻¹)
    for (const [r, p] of [[[1, 0], [-1, 0]], [[2, 0], [-3, 0]], [[1, 0.5], [-1, 2]], [[1, -0.5], [-1, -2]]]) { const t = term(r, p); y = [y[0] + t[0], y[1] + t[1]]; }
    near(evalSS(sz, x), y, 1e-9, `z=${x}`);
  }
});

test('paralela: erros claros (polos repetidos, tamanhos, polo em z=0 no discreto)', () => {
  assert.throws(() => parallelSections({ r: [1, 1], p: [-1, -1] }), /repetidos/);
  assert.throws(() => parallelSections({ r: [1], p: [-1, -2] }), /r tem 1/);
  assert.throws(() => parallelSections({ r: [1], p: [0] }, 'z'), /z = 0/);
});

test('polinomial -> zpk só quando seguro; grau alto é recusado', () => {
  const { num, den } = zpk2tf([[-2, 0]], [[-1, 0], [-1, 2], [-1, -2]], 5);
  const r = polyToZpk(num, den, undefined, tf2zpk, zpk2tf);
  assert.ok(r.ok); assert.equal(r.p.length, 3); assert.equal(r.p.filter((c) => c[1] > 0).length, 1); near([r.k, 0], [5, 0], 1e-9, 'k');
  const hi = zpk2tf([], Array.from({ length: 14 }, (_, i) => [-(i + 1), 0]), 1);
  const bad = polyToZpk([1], hi.den, undefined, tf2zpk, zpk2tf);
  assert.equal(bad.ok, false); assert.match(bad.reason, /grau/);
  assert.equal(polyToZpk([1, 0, 0], [1, 1], undefined, tf2zpk, zpk2tf).ok, false);   // imprópria
});

test('zpk -> paralela: resíduos corretos em s e em z; polos próximos recusados', () => {
  const zpk = { z: [-2], zc: [], p: [-1, -5], pc: [[-3, 4]], k: 7 };
  for (const dom of ['s', 'z']) {
    const r = zpkToParallel(zpk, dom);
    assert.ok(r.ok, r.reason);
    const x = dom === 's' ? [0.2, 3] : [0.4, 0.5];
    const ss = parallelToSS({ r: r.r, p: r.p, d: r.d }, dom), ref = zpkToSS(zpk);
    // z: zpk em z, paralela em residuez: a mesma função H(z)
    near(evalSS(ss, x), evalSS(ref, x), 1e-9, dom);
  }
  assert.equal(zpkToParallel({ p: [-1, -1.0001], k: 1 }).ok, false);
  assert.equal(zpkToParallel({ z: [-1, -2, -3], p: [-1, -5] }).ok, false);
});

test('splitRoots e parseVector', () => {
  assert.deepEqual(splitRoots([[-1, 0], [-2, 3], [-2, -3]]), { real: [-1], pairs: [[-2, 3]] });
  assert.equal(splitRoots([[-2, 3]]), null);
  assert.deepEqual(parseVector('[1 -2 3e1]'), [1, -2, 30]); assert.deepEqual(parseVector('[]'), []); assert.equal(parseVector('[a b]'), null); assert.deepEqual(parseVector('2*pi'), [2 * Math.PI]);
});

test('convertTfLayout: polinomial -> zpk -> paralela; os demais caminhos não convertem', () => {
  const p = { num: '[5 10]', den: '[1 3 2]' };
  const a = convertTfLayout(p, 'polynomial', 'zpk');
  assert.deepEqual(parseVector(a.set.z).map((v) => Math.round(v * 1e9) / 1e9), [-2]); assert.equal(Math.round(Number(a.set.k) * 1e9) / 1e9, 5);
  const b = convertTfLayout({ ...p, ...a.set }, 'zpk', 'parallel', 'continuous');
  assert.ok(b.set.r && b.set.d === '0'); assert.deepEqual(parseComplexVector(b.set.p).map((c) => Math.round(c[0])), [-2, -1]);
  assert.equal(convertTfLayout(p, 'parallel', 'polynomial'), null);
  assert.equal(convertTfLayout(p, 'zpk', 'polynomial'), null);
  assert.equal(convertTfLayout({ num: '[a]', den: '[1 1]' }, 'polynomial', 'zpk'), null);   // não constante
  assert.match(convertTfLayout({ num: '[1]', den: '[1 1 1 1 1 1 1 1 1 1 1 1]' }, 'polynomial', 'zpk').note, /grau/);
});

test('vetores complexos do Scripts: pares conjugados agrupados em seções de 2ª ordem (zpk e paralela)', () => {
  const a = zpkToSS({ z: [[-1, 3], [-1, -3]], p: [-2, [-3, 5], -7, [-3, -5]], k: 3 });
  const b = zpkToSS({ zc: [[-1, 3]], p: [-2, -7], pc: [[-3, 5]], k: 3 });
  for (const x of W) near(evalSS(a, x), evalSS(b, x), 1e-12, `s=${x}`);   // mesma função, mesma seção
  const par = parallelToSS({ r: [1, [1, 0.5], 2, [1, -0.5]], p: [-1, [-1, 2], -3, [-1, -2]], d: 0.5 }, 's');
  const ref = parallelToSS({ r: [1, 2], p: [-1, -3], rc: [[1, 0.5]], pc: [[-1, 2]], d: 0.5 }, 's');
  for (const x of W) near(evalSS(par, x), evalSS(ref, x), 1e-12, `s=${x}`);
  // zeros imaginários desprezíveis viram raiz real; ordem dos pares não importa
  assert.deepEqual(groupConjugates([[-3, 1e-12], [-1, -2], [-5, 0], [-1, 2]], 'p').real, [-3, -5]);
});

test('conjugação: tolerância pequena sem aviso, tolerância maior (poucos dígitos) com aviso, e erro quando o sistema não é real', () => {
  const warns = [];
  groupConjugates([[-1, 2], [-1, -2 + 1e-12]], 'p', (m) => warns.push(m)); assert.equal(warns.length, 0);
  const g = groupConjugates([[-1.234, 2.5678], [-1.2341, -2.5679]], 'p', (m) => warns.push(m));   // 5 dígitos colados
  assert.equal(warns.length, 1); assert.match(warns[0], /poucos dígitos/); assert.equal(g.pairs.length, 1);
  assert.throws(() => groupConjugates([[-1, 2]], 'p'), /não tem a conjugada.*não é real/);
  assert.throws(() => groupConjugates([[-1, 2], [-1, -3]], 'z'), /conjugada/);
  assert.throws(() => zpkToSS({ p: [[-1, 2], -3], k: 1 }), /conjugada/);
  // resíduos: polo complexo com resíduos não conjugados, polo real com resíduo complexo
  assert.throws(() => normalizeParallel({ r: [[1, 0.5], [1, 0.5]], p: [[-1, 2], [-1, -2]], d: 0 }), /não são conjugados/);
  assert.throws(() => normalizeParallel({ r: [[1, 0.5]], p: [-1], d: 0 }), /resíduo complexo/);
  const w = []; normalizeParallel({ r: [[1.2345, 0.5432], [1.2346, -0.5433]], p: [[-1.234, 2.5678], [-1.2341, -2.5679]], d: 0 }, (m) => w.push(m));
  assert.ok(w.length >= 1);
  assert.throws(() => normalizeParallel({ r: [1], p: [-1, -2], d: 0 }), /r tem 1/);
});

test('parseComplexVector / formatComplexVector: sintaxe do Scripts', () => {
  assert.deepEqual(parseComplexVector('[-5 -1+2j -1-2i 3.5e-2-4j 2j -j]'), [[-5, 0], [-1, 2], [-1, -2], [0.035, -4], [0, 2], [0, -1]]);
  assert.deepEqual(parseComplexVector('[]'), []); assert.equal(parseComplexVector('[a 1]'), null); assert.equal(parseComplexVector('roots([1 2 5])'), null);
  assert.equal(formatComplexVector([[-5, 0], [-1, 2], [-1, -2]]), '[-5 -1+2j -1-2j]');
});
