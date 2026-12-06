import test from 'node:test';
import assert from 'node:assert/strict';
import { formatValue, formatDisp, TEXTS, resolveLang } from '../assets/js/script/runtime/format.js';
import { fromRows, makeMatrix, complexScalar, rowVector, colVector } from '../assets/js/script/runtime/value.js';

// Convenção: as células da tabela da seção 9.1 têm um espaço de preenchimento antes e depois do
// texto entre crases; os valores esperados abaixo são as linhas sem esse espaço (como no MATLAB).
const L = (...lines) => lines.join('\n');
const fv = (v, name, format = 'short', extra = {}) => formatValue(v, { name, format, ...extra });
const cm = (rows, imRows) => fromRows(rows, imRows);

test('9.1 format short: escalares', () => {
  assert.equal(fv(2, 'a'), 'a = 2');
  assert.equal(fv(Math.PI, 'x'), 'x = 3.1416');
  assert.equal(fv(1234.5678, 'y'), 'y = 1.2346e+03');
  assert.equal(fv(0.0005, 'z'), 'z = 5.0000e-04');
  assert.equal(fv(12345.678, 'y'), 'y = 1.2346e+04');
  assert.equal(fv(0.0001, 'y'), 'y = 1.0000e-04');
  assert.equal(fv(true, 'b'), 'b = 1');
  assert.equal(fv('abc', 's'), "s = 'abc'");
  assert.equal(fv(complexScalar(3, 4), 'c'), 'c = 3 + 4i');
  assert.equal(fv(complexScalar(0, Math.SQRT2), 'd'), 'd = 0 + 1.4142i');
});

test('9.1 format short: matrizes', () => {
  assert.equal(fv(rowVector([1, 2, 3]), 'v'), L('v =', '     1     2     3'));
  assert.equal(fv(rowVector([0.5, 1.25]), 'w'), L('w =', '    0.5000    1.2500'));
  assert.equal(fv(rowVector([1, 1000.5]), 'u'), L('u =', '   1.0e+03 *', '    0.0010    1.0005'));
});

test('9.1 raízes complexas com parte imaginária zero aparecem como reais', () => {
  const r = makeMatrix(2, 1, Float64Array.of(2, 1), new Float64Array(2));
  assert.equal(fv(r, 'r'), L('r =', '     2', '     1'));
  assert.equal(fv(complexScalar(4, 0), 'q'), 'q = 4');
});

test('9.1 vazios, texto e disp', () => {
  assert.equal(fv(makeMatrix(0, 0), 'e'), 'e = []');
  assert.equal(fv(makeMatrix(1, 0), 'f', 'short', { lang: 'en' }), 'f = 1×0 empty double row vector');
  assert.equal(fv('', 's'), "s = ''");
  assert.equal(formatDisp(Math.PI), '3.1416');
  assert.equal(formatDisp('abc'), 'abc');
  assert.equal(formatDisp(rowVector([1, 2])), '     1     2');
  assert.equal(formatDisp(makeMatrix(0, 0)), '');
});

test('9.1 format shortEng', () => {
  const e = (v, n) => fv(v, n, 'shortEng');
  assert.equal(e(Math.PI, 'x'), 'x = 3.1416e+00');
  assert.equal(e(12345.678, 'y'), 'y = 12.3457e+03');
  assert.equal(e(4.7e-4, 'C'), 'C = 470.0000e-06');
  assert.equal(e(2.2e-9, 'L'), 'L = 2.2000e-09');
  assert.equal(e(rowVector([1500, 0.022]), 'v'), L('v =', '    1.5000e+03   22.0000e-03'));
  assert.equal(e(5000, 'n'), 'n = 5000');
});

test('eng: vai-um do arredondamento muda o expoente; negativos; longEng', () => {
  assert.equal(fv(999.99996, 'x', 'shortEng'), 'x = 1.0000e+03');
  assert.equal(fv(-0.0123, 'x', 'shortEng'), 'x = -12.3000e-03');
  assert.equal(fv(1e5 + 0.5, 'x', 'shortEng'), 'x = 100.0005e+03');
  assert.equal(fv(Math.PI, 'x', 'longEng'), 'x = 3.141592653589793e+00');
  assert.equal(fv(0.25, 'x', 'longEng'), 'x = 250.000000000000000e-03');
  assert.equal(fv(rowVector([5, 1000.5]), 'x', 'longEng'), L('x =', '   5.000000000000000e+00   1.000500000000000e+03'));
});

test('format long', () => {
  assert.equal(fv(Math.PI, 'x', 'long'), 'x = 3.141592653589793');
  assert.equal(fv(1234.5, 'x', 'long'), 'x = 1.234500000000000e+03');
  assert.equal(fv(rowVector([0.5, 1.25]), 'w', 'long'), L('w =', '   0.500000000000000   1.250000000000000'));
  assert.equal(fv(7, 'n', 'long'), 'n = 7');
});

test('inteiros: sem decimais, negativos, largura, lógicos, grandes', () => {
  assert.equal(fv(rowVector([-1, 20, 300]), 'v'), L('v =', '    -1    20   300'));
  assert.equal(fv(rowVector([1000, 2]), 'v'), L('v =', '   1000      2'));
  assert.equal(fv(-5, 'n'), 'n = -5');
  assert.equal(fv(1e9, 'n'), 'n = 1.0000e+09');
  assert.equal(fv(123456789, 'n'), 'n = 123456789');
  assert.equal(fv(makeMatrix(1, 3, Float64Array.of(1, 0, 1), null, true), 'b'), L('b =', '  1  0  1'));
  assert.equal(fv(false, 'b'), 'b = 0');
  assert.equal(fv(rowVector([1, NaN, 3]), 'v'), L('v =', '     1   NaN     3'));
});

test('especiais e -0', () => {
  assert.equal(fv(Infinity, 'x'), 'x = Inf');
  assert.equal(fv(-Infinity, 'x'), 'x = -Inf');
  assert.equal(fv(NaN, 'x'), 'x = NaN');
  assert.equal(fv(-0, 'x'), 'x = 0');
  assert.equal(fv(rowVector([-0, 0.5]), 'x'), L('x =', '         0    0.5000'));
  assert.equal(fv(rowVector([Infinity, 0.5, NaN]), 'x'), L('x =', '       Inf    0.5000       NaN'));
  assert.equal(fv(rowVector([-0.5, 1]), 'x'), L('x =', '   -0.5000    1.0000'));
});

test('matriz: fator de escala, científico por razão, colunas', () => {
  assert.equal(fv(rowVector([0.0005, 0.0006]), 'x'), L('x =', '   1.0e-04 *', '    5.0000    6.0000'));
  assert.equal(fv(rowVector([12345.5, 2]), 'x'), L('x =', '   1.0e+04 *', '    1.2346    0.0002'));
  assert.equal(fv(rowVector([1, 0.0005]), 'x'), L('x =', '    1.0000    0.0005'));
  assert.equal(fv(rowVector([1, 1e-6]), 'x'), L('x =', '   1.0000e+00   1.0000e-06'));
  assert.equal(fv(rowVector([100, 2.5]), 'x'), L('x =', '   100.0000     2.5000'));
  assert.equal(fv(colVector([1.5, -22.25]), 'x'), L('x =', '     1.5000', '   -22.2500'));
  assert.equal(fv(fromRows([[1, 2], [3, 4.5]]), 'A'), L('A =', '    1.0000    2.0000', '    3.0000    4.5000'));
});

test('matriz larga em blocos de colunas, traduzida', () => {
  const v = rowVector(Array.from({ length: 12 }, (_, i) => i + 1)); // largura 6 -> 13 colunas em 80
  assert.equal(fv(v, 'v', 'short', { lang: 'en' }), L('v =', '     1     2     3     4     5     6     7     8     9    10    11    12'));
  const w = rowVector(Array.from({ length: 12 }, (_, i) => i + 1));
  const out = fv(w, 'w', 'short', { lang: 'en', width: 40 }).split('\n');
  assert.deepEqual(out, ['w =', ' Columns 1 through 6', '     1     2     3     4     5     6',
    ' Columns 7 through 12', '     7     8     9    10    11    12']);
  const t = fv(rowVector([1, 2, 3, 4, 5]), 't', 'short', { lang: 'en', width: 24 }).split('\n');
  assert.deepEqual(t, ['t =', ' Columns 1 through 4', '     1     2     3     4', ' Column 5', '     5']);
  const u = fv(rowVector([1, 2, 3, 4, 5, 6]), 'u', 'short', { lang: 'en', width: 24 }).split('\n');
  assert.deepEqual(u.slice(3), [' Columns 5 and 6', '     5     6']);
  const p = fv(rowVector([1, 2, 3, 4, 5]), 't', 'short', { lang: 'pt-BR', width: 24 }).split('\n');
  assert.deepEqual(p, ['t =', ' Colunas 1 a 4', '     1     2     3     4', ' Coluna 5', '     5']);
  const e = fv(rowVector([1, 2, 3, 4, 6, 5]), 't', 'short', { lang: 'es', width: 24 }).split('\n');
  assert.deepEqual(e.filter((l) => l.startsWith(' C')), [' Columnas 1 a 4', ' Columnas 5 y 6']);
  // fator de escala uma vez, antes dos blocos
  const s = fv(rowVector([0.0001, 0.0002, 0.0003, 0.0004, 0.0005]), 's', 'short', { lang: 'en', width: 40 }).split('\n');
  assert.equal(s[1], '   1.0e-04 *');
  assert.equal(s.filter((l) => l.includes('1.0e-04')).length, 1);
  assert.equal(s[2], ' Columns 1 through 4');
  // largura mínima: ao menos uma coluna por bloco
  assert.equal(fv(rowVector([1, 2]), 'x', 'short', { lang: 'en', width: 1 }).split('\n').length, 5);
});

test('complexos', () => {
  assert.equal(fv(complexScalar(3, -4), 'c'), 'c = 3 - 4i');
  assert.equal(fv(complexScalar(1.5, 2), 'c'), 'c = 1.5000 + 2.0000i');
  assert.equal(fv(complexScalar(0.5, 0), 'c'), 'c = 0.5000');
  assert.equal(fv(complexScalar(1234.5, 1), 'c'), 'c = 1.2345e+03 + 1.0000e+00i');
  assert.equal(fv(complexScalar(NaN, Infinity), 'c'), 'c = NaN + Infi');
  assert.equal(fv(complexScalar(3, 4), 'c', 'shortEng'), 'c = 3 + 4i');
  assert.equal(fv(complexScalar(1500.5, 2), 'c', 'shortEng'), 'c = 1.5005e+03 + 2.0000e+00i');
  assert.equal(fv(cm([[1, 3]], [[2, -4]]), 'z'), L('z =', '   1 + 2i   3 - 4i'));
  assert.equal(fv(cm([[1.5, 3]], [[2, -4.25]]), 'z'), L('z =', '   1.5000 + 2.0000i   3.0000 - 4.2500i'));
  assert.equal(fv(cm([[1], [10]], [[1], [2]]), 'z'), L('z =', '    1 + 1i', '   10 + 2i'));
});

test('vazios traduzidos (pt-BR, en, es)', () => {
  const r = makeMatrix(1, 0); const c = makeMatrix(0, 1); const m = makeMatrix(3, 0);
  const lg = makeMatrix(0, 2, null, null, true);
  assert.equal(fv(r, 'f', 'short', { lang: 'pt-BR' }), 'f = vetor linha vazio 1×0 (double)');
  assert.equal(fv(c, 'f', 'short', { lang: 'pt-BR' }), 'f = vetor coluna vazio 0×1 (double)');
  assert.equal(fv(m, 'f', 'short', { lang: 'pt-BR' }), 'f = matriz vazia 3×0 (double)');
  assert.equal(fv(lg, 'f', 'short', { lang: 'pt-BR' }), 'f = matriz vazia 0×2 (lógico)');
  assert.equal(fv(r, 'f', 'short', { lang: 'en' }), 'f = 1×0 empty double row vector');
  assert.equal(fv(c, 'f', 'short', { lang: 'en' }), 'f = 0×1 empty double column vector');
  assert.equal(fv(m, 'f', 'short', { lang: 'en' }), 'f = 3×0 empty double matrix');
  assert.equal(fv(lg, 'f', 'short', { lang: 'en' }), 'f = 0×2 empty logical matrix');
  assert.equal(fv(r, 'f', 'short', { lang: 'es' }), 'f = vector fila vacío 1×0 (double)');
  assert.equal(fv(c, 'f', 'short', { lang: 'es' }), 'f = vector columna vacío 0×1 (double)');
  assert.equal(fv(m, 'f', 'short', { lang: 'es' }), 'f = matriz vacía 3×0 (double)');
  assert.equal(formatDisp(r, { lang: 'en' }), '1×0 empty double row vector');
  assert.equal(fv(r, 'f'), 'f = vetor linha vazio 1×0 (double)'); // padrão pt-BR
});

test('idioma não altera números e nomes; resolveLang', () => {
  for (const lang of Object.keys(TEXTS)) {
    assert.equal(fv(Math.PI, 'x', 'short', { lang }), 'x = 3.1416');
    assert.equal(fv(rowVector([0.5, 1.25]), 'w', 'short', { lang }), L('w =', '    0.5000    1.2500'));
  }
  assert.equal(resolveLang('pt'), 'pt-BR');
  assert.equal(resolveLang('es-MX'), 'es');
  assert.equal(resolveLang('en-US'), 'en');
  assert.equal(resolveLang('fr'), 'en');
  assert.deepEqual(Object.keys(TEXTS).sort(), ['en', 'es', 'pt-BR']);
});

test('sem nome, tipos desconhecidos, formato inválido, aspas', () => {
  assert.equal(formatValue(Math.PI), '3.1416');
  assert.equal(formatValue('abc'), "'abc'");
  assert.equal(formatValue("it's"), "'it''s'");
  assert.equal(fv({ type: 'sys' }, 'G'), 'G = <sys>');
  assert.equal(fv({ type: 'function' }, 'f'), 'f = <function>');
  assert.equal(fv(rowVector([1, 2]), undefined), '     1     2');
  assert.throws(() => fv(1, 'x', 'bogus'), RangeError);
});

test('não altera o valor de entrada', () => {
  const m = rowVector([1.5, 2.5]);
  const copy = JSON.stringify([m.re, m.rows, m.cols]);
  fv(m, 'm'); fv(m, 'm', 'shortEng');
  assert.equal(JSON.stringify([m.re, m.rows, m.cols]), copy);
});
