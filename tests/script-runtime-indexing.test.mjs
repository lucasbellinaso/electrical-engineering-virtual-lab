import test from 'node:test';
import assert from 'node:assert/strict';
import {
  endValue, subsref, subsasgn, colon, horzcat, vertcat,
} from '../assets/js/script/runtime/indexing.js';
import {
  fromRows, toRows, COLON, makeMatrix, sizeOf, classOf, isComplex, setLimits, limits, rowVector, colVector, canon,
} from '../assets/js/script/runtime/value.js';

const R = (...xs) => rowVector(xs);
const C = (...xs) => colVector(xs);
const M3 = fromRows([[8, 1, 6], [3, 5, 7], [4, 9, 2]]);
const mask = (rows) => canon(makeMatrix(rows.length, rows[0].length, Float64Array.from(rows[0].map((_, j) => rows.map((r) => r[j])).flat()), null, true));
const lrow = (...xs) => mask([xs]);
const lcol = (...xs) => mask(xs.map((x) => [x]));
const list = (v) => toRows(v).flat();
const cplx = (re, im) => fromRows([re], [im]);

function throwsCode(fn, code, params) {
  assert.throws(fn, (e) => {
    assert.equal(e.code, code, `código ${e.code}: ${e.message}`);
    if (params) for (const k of Object.keys(params)) assert.deepEqual(e.params[k], params[k], `param ${k}`);
    return true;
  });
}

test('endValue', () => {
  const A = fromRows([[1, 2, 3], [4, 5, 6]]);
  assert.equal(endValue(A, 1, 1), 6);
  assert.equal(endValue(A, 1, 2), 2);
  assert.equal(endValue(A, 2, 2), 3);
  assert.equal(endValue(A, 3, 3), 1);
  assert.equal(endValue(5, 1, 1), 1);
  assert.equal(endValue('abcd', 1, 1), 4);
  assert.equal(endValue('', 1, 1), 0);
});

test('subsref: A(:) e formas lineares', () => {
  assert.deepEqual(sizeOf(subsref(M3, [COLON])), [9, 1]);
  assert.deepEqual(list(subsref(M3, [COLON])), [8, 3, 4, 1, 5, 9, 6, 7, 2]);
  const r = R(1, 2, 3, 4, 5);
  const c = C(1, 2, 3, 4, 5);
  assert.deepEqual(sizeOf(subsref(r, [C(1, 2)])), [1, 2]);
  assert.deepEqual(sizeOf(subsref(c, [R(1, 2)])), [2, 1]);
  assert.deepEqual(sizeOf(subsref(M3, [R(1, 2)])), [1, 2]);
  assert.deepEqual(sizeOf(subsref(M3, [C(1, 2)])), [2, 1]);
  assert.deepEqual(sizeOf(subsref(r, [fromRows([[1, 2], [3, 4]])])), [2, 2]);
  assert.deepEqual(sizeOf(subsref(c, [fromRows([[1, 2], [3, 4]])])), [2, 2]);
  assert.equal(subsref(r, [3]), 3);
  assert.equal(subsref(M3, [4]), 1);
  assert.equal(subsref(M3, [2, 3]), 7);
  assert.deepEqual(sizeOf(subsref(r, [COLON])), [5, 1]);
  assert.equal(subsref(7, [1]), 7);
  assert.deepEqual(sizeOf(subsref(5, [R(1, 1, 1)])), [1, 3]);
  assert.deepEqual(sizeOf(subsref(5, [C(1, 1)])), [2, 1]);
});

test('subsref: vazios e escalares', () => {
  const r = R(1, 2, 3);
  assert.deepEqual(sizeOf(subsref(r, [makeMatrix(0, 0)])), [0, 0]);
  assert.deepEqual(sizeOf(subsref(M3, [makeMatrix(0, 0)])), [0, 0]);
  assert.deepEqual(sizeOf(subsref(r, [makeMatrix(1, 0)])), [1, 0]);
  assert.deepEqual(sizeOf(subsref(C(1, 2, 3), [makeMatrix(1, 0)])), [0, 1]);
  assert.deepEqual(sizeOf(subsref(M3, [makeMatrix(0, 1)])), [0, 1]);
  assert.equal(subsref(r, []), r);
  assert.deepEqual(sizeOf(subsref(makeMatrix(3, 0), [COLON])), [0, 1]);
});

test('subsref: dois subscritos', () => {
  assert.deepEqual(toRows(subsref(M3, [R(1, 2), R(2, 3)])), [[1, 6], [5, 7]]);
  assert.deepEqual(toRows(subsref(M3, [COLON, 2])), [[1], [5], [9]]);
  assert.deepEqual(toRows(subsref(M3, [2, COLON])), [[3, 5, 7]]);
  assert.deepEqual(toRows(subsref(M3, [C(3, 1), R(1)])), [[4], [8]]);
  assert.deepEqual(sizeOf(subsref(M3, [COLON, COLON])), [3, 3]);
  assert.deepEqual(sizeOf(subsref(M3, [R(), COLON])), [0, 3]);
  assert.deepEqual(sizeOf(subsref(R(1, 2, 3, 4, 5), [COLON, R(1, 2)])), [1, 2]);
  assert.deepEqual(sizeOf(subsref(R(1, 2, 3, 4, 5), [1, COLON])), [1, 5]);
});

test('subsref: máscaras lógicas', () => {
  const m = mask([[1, 0, 1], [0, 1, 0], [0, 0, 1]]);
  const res = subsref(M3, [m]);
  assert.deepEqual(sizeOf(res), [4, 1]);
  assert.deepEqual(list(res), [8, 5, 6, 2]);
  assert.deepEqual(sizeOf(subsref(M3, [lrow(true, false, true)])), [1, 2]);
  assert.deepEqual(sizeOf(subsref(M3, [lcol(true, false, true)])), [2, 1]);
  assert.deepEqual(sizeOf(subsref(R(1, 2, 3), [lcol(true, false, true)])), [1, 2]);
  assert.deepEqual(sizeOf(subsref(R(1, 2, 3, 4, 5), [mask([[1, 0], [0, 1]])])), [1, 2]);
  assert.equal(subsref(R(1, 2, 3), [true]), 1);
  assert.deepEqual(sizeOf(subsref(R(1, 2, 3), [false])), [0, 0]);
  assert.deepEqual(list(subsref(M3, [lrow(true, false, true), lrow(false, true, false)])), [1, 9]);
  // máscara mais longa que o arranjo, mas sem true além do fim: permitido
  assert.deepEqual(list(subsref(R(1, 2, 3), [lrow(true, false, true, false, false)])), [1, 3]);
  throwsCode(() => subsref(R(1, 2, 3), [lrow(true, false, true, true)]), 'indexOutOfBounds', { index: 4, dim: 0, size: 3 });
});

test('subsref: erros de índice', () => {
  const r = R(1, 2, 3);
  throwsCode(() => subsref(r, [0]), 'badIndex', { value: 0 });
  throwsCode(() => subsref(r, [-1]), 'badIndex', { value: -1 });
  throwsCode(() => subsref(r, [1.5]), 'badIndex', { value: 1.5 });
  throwsCode(() => subsref(r, [NaN]), 'badIndex');
  throwsCode(() => subsref(r, [Infinity]), 'badIndex');
  throwsCode(() => subsref(r, ['a']), 'badIndex');
  throwsCode(() => subsref(r, [cplx([1], [1])]), 'badIndex');
  throwsCode(() => subsref(r, [4]), 'indexOutOfBounds', { index: 4, dim: 0, size: 3 });
  throwsCode(() => subsref(M3, [10]), 'indexOutOfBounds', { index: 10, dim: 0, size: 9 });
  throwsCode(() => subsref(M3, [4, 1]), 'indexOutOfBounds', { index: 4, dim: 1, size: 3 });
  throwsCode(() => subsref(M3, [1, 5]), 'indexOutOfBounds', { index: 5, dim: 2, size: 3 });
  throwsCode(() => subsref(M3, [1, 1, 1]), 'tooManyDims');
  throwsCode(() => subsref(M3, [R(1, 2, 0)]), 'badIndex');
});

test('subsref: classes (texto, lógico, complexo)', () => {
  assert.equal(subsref('abc', [2]), 'b');
  assert.equal(subsref('abc', [R(3, 1)]), 'ca');
  assert.equal(subsref('abc', [COLON, 2]), 'b');
  assert.equal(subsref('abc', [1, COLON]), 'abc');
  assert.equal(subsref('abc', [makeMatrix(0, 0)]), '');
  assert.equal(subsref('abc', [lrow(true, false, true)]), 'ac');
  throwsCode(() => subsref('abc', [4]), 'indexOutOfBounds');
  const l = lrow(true, false, true);
  const lr = subsref(l, [R(1, 2)]);
  assert.equal(classOf(lr), 'logical');
  assert.equal(subsref(l, [3]), true);
  assert.equal(subsref(l, [2]), false);
  const z = cplx([1, 2, 3], [0, 5, -1]);
  const zr = subsref(z, [R(2, 3)]);
  assert.ok(isComplex(zr));
  assert.deepEqual(toRows(zr, { im: true }), { re: [[2, 3]], im: [[5, -1]] });
  const z1 = subsref(z, [1]); // complexo 1×1 continua Matrix, mesmo com im = 0
  assert.ok(isComplex(z1));
  assert.deepEqual(sizeOf(z1), [1, 1]);
});

test('subsref: não altera o original', () => {
  const copy = M3.re.slice();
  subsref(M3, [COLON]);
  subsref(M3, [R(1, 2), COLON]);
  assert.deepEqual(M3.re, copy);
});

// ---- subsasgn ---------------------------------------------------------------------------------

test('subsasgn: atribuição simples e broadcast', () => {
  const r = R(1, 2, 3, 4);
  const out = subsasgn(r, [2], 9);
  assert.deepEqual(list(out), [1, 9, 3, 4]);
  assert.deepEqual(list(r), [1, 2, 3, 4], 'original intacto');
  assert.deepEqual(list(subsasgn(r, [R(1, 3)], 0)), [0, 2, 0, 4]);
  assert.deepEqual(list(subsasgn(r, [R(1, 3)], R(7, 8))), [7, 2, 8, 4]);
  assert.deepEqual(list(subsasgn(r, [R(1, 3)], C(7, 8))), [7, 2, 8, 4]);
  assert.deepEqual(list(subsasgn(r, [R(1, 1, 2)], R(7, 8, 9))), [8, 9, 3, 4]); // o último vence
  throwsCode(() => subsasgn(r, [R(1, 2)], R(7, 8, 9)), 'assignCountMismatch', { left: 2, right: 3 });
  const Z = fromRows([[0, 0], [0, 0]]);
  assert.deepEqual(toRows(subsasgn(Z, [COLON], 5)), [[5, 5], [5, 5]]);
  assert.deepEqual(toRows(subsasgn(Z, [COLON], R(1, 2, 3, 4))), [[1, 3], [2, 4]]);
  assert.deepEqual(toRows(subsasgn(Z, [R(3, 4)], R(5, 6))), [[0, 5], [0, 6]]);
  throwsCode(() => subsasgn(Z, [COLON], R(1, 2, 3)), 'assignCountMismatch');
  assert.deepEqual(list(subsasgn(r, [makeMatrix(0, 0)], 5)), [1, 2, 3, 4]);
  throwsCode(() => subsasgn(r, [makeMatrix(0, 0)], R(1, 2)), 'assignCountMismatch');
});

test('subsasgn: dois subscritos', () => {
  const Z = makeMatrix(2, 3);
  assert.deepEqual(toRows(subsasgn(Z, [COLON, 2], 9)), [[0, 9, 0], [0, 9, 0]]);
  assert.deepEqual(toRows(subsasgn(Z, [COLON, 1], R(1, 2))), [[1, 0, 0], [2, 0, 0]]);
  assert.deepEqual(toRows(subsasgn(Z, [1, COLON], C(1, 2, 3))), [[1, 2, 3], [0, 0, 0]]);
  assert.deepEqual(toRows(subsasgn(Z, [COLON, COLON], fromRows([[1, 2, 3], [4, 5, 6]]))), [[1, 2, 3], [4, 5, 6]]);
  assert.deepEqual(toRows(subsasgn(Z, [R(1, 2), R(1, 2)], fromRows([[1, 2], [3, 4]]))), [[1, 2, 0], [3, 4, 0]]);
  assert.deepEqual(toRows(subsasgn(Z, [R(1, 2), R(1, 2)], 7)), [[7, 7, 0], [7, 7, 0]]);
  assert.deepEqual(toRows(subsasgn(Z, [R(), COLON], 7)), toRows(Z));
  throwsCode(() => subsasgn(Z, [R(1, 2), R(1, 2, 3)], R(1, 2, 3, 4, 5, 6)), 'assignCountMismatch', { left: '2×3', right: '1×6' });
  throwsCode(() => subsasgn(Z, [R(1, 2), R(1, 2, 3)], fromRows([[1, 2], [3, 4], [5, 6]])), 'assignCountMismatch');
  throwsCode(() => subsasgn(Z, [1, 2], R(1, 2)), 'assignCountMismatch');
  throwsCode(() => subsasgn(Z, [COLON, 1], makeMatrix(2, 0)), 'assignCountMismatch');
  throwsCode(() => subsasgn(Z, [1, 1, 1], 1), 'tooManyDims');
  throwsCode(() => subsasgn(Z, [0, 1], 1), 'badIndex', { value: 0 });
  assert.deepEqual(toRows(subsasgn(Z, [lrow(true, false), 1], 4)), [[4, 0, 0], [0, 0, 0]]);
});

test('subsasgn: crescimento com preenchimento de zeros', () => {
  assert.deepEqual(toRows(subsasgn(makeMatrix(0, 0), [3], 1)), [[0, 0, 1]]);
  assert.deepEqual(toRows(subsasgn(undefined, [3], 1)), [[0, 0, 1]]);
  assert.deepEqual(toRows(subsasgn(C(1, 2, 3), [5], 2)), [[1], [2], [3], [0], [2]]);
  assert.deepEqual(toRows(subsasgn(5, [3], 1)), [[5, 0, 1]]);
  assert.deepEqual(toRows(subsasgn(makeMatrix(0, 0), [2, 3], 1)), [[0, 0, 0], [0, 0, 1]]);
  assert.deepEqual(toRows(subsasgn(R(1, 2, 3), [2, 2], 1)), [[1, 2, 3], [0, 1, 0]]);
  assert.deepEqual(toRows(subsasgn(makeMatrix(2, 2), [3, 3], 1)), [[0, 0, 0], [0, 0, 0], [0, 0, 1]]);
  assert.deepEqual(toRows(subsasgn(fromRows([[1, 2], [3, 4]]), [COLON, 3], C(5, 6))), [[1, 2, 5], [3, 4, 6]]);
  assert.deepEqual(toRows(subsasgn(fromRows([[1, 2], [3, 4]]), [3, COLON], 7)), [[1, 2], [3, 4], [7, 7]]);
  assert.deepEqual(sizeOf(subsasgn(makeMatrix(1, 0), [3], 1)), [1, 3]);
  assert.deepEqual(sizeOf(subsasgn(makeMatrix(0, 1), [3], 1)), [1, 3]);
  throwsCode(() => subsasgn(makeMatrix(2, 2), [7], 1), 'linearGrowthMatrix');
  assert.deepEqual(sizeOf(subsasgn(makeMatrix(2, 2), [4], 1)), [2, 2]);
  // dimensão zero indexada por ':' toma o tamanho de V
  assert.deepEqual(sizeOf(subsasgn(makeMatrix(0, 0), [COLON, 3], 1)), [1, 3]);
  assert.deepEqual(sizeOf(subsasgn(makeMatrix(0, 0), [COLON, 1], R(1, 2, 3))), [3, 1]);
  assert.deepEqual(toRows(subsasgn(makeMatrix(0, 0), [2, COLON], R(1, 2, 3))), [[0, 0, 0], [1, 2, 3]]);
  assert.deepEqual(sizeOf(subsasgn(makeMatrix(0, 0), [1, COLON], C(1, 2, 3))), [1, 3]);
  assert.deepEqual(sizeOf(subsasgn(makeMatrix(0, 0), [COLON, COLON], fromRows([[1, 2, 3], [4, 5, 6]]))), [2, 3]);
  assert.equal(subsasgn(makeMatrix(0, 0), [COLON, COLON], 5), 5);
  assert.deepEqual(sizeOf(subsasgn(makeMatrix(0, 0), [R(1, 2), COLON], 5)), [2, 1]);
  assert.deepEqual(sizeOf(subsasgn(makeMatrix(0, 0), [COLON], 5)), [0, 0]);
  throwsCode(() => subsasgn(makeMatrix(0, 0), [COLON], R(1, 2)), 'assignCountMismatch');
  assert.deepEqual(toRows(subsasgn(makeMatrix(2, 0), [COLON, 2], C(1, 2))), [[0, 1], [0, 2]]);
  assert.deepEqual(toRows(subsasgn(makeMatrix(0, 0), [4, 1], 0)), [[0], [0], [0], [0]]);
});

test('subsasgn: máscara lógica, inclusive crescendo', () => {
  const m = mask([[1, 0], [0, 1]]);
  assert.deepEqual(toRows(subsasgn(fromRows([[1, 2], [3, 4]]), [m], 0)), [[0, 2], [3, 0]]);
  assert.deepEqual(list(subsasgn(R(1, 2, 3), [lrow(true, false, true)], R(7, 8))), [7, 2, 8]);
  assert.deepEqual(list(subsasgn(R(1, 2, 3), [lrow(false, false, false, false, true)], 9)), [1, 2, 3, 0, 9]);
  assert.deepEqual(list(subsasgn(R(1, 2, 3), [lrow(true, true, true, true)], 9)), [9, 9, 9, 9]);
  assert.deepEqual(list(subsasgn(R(1, 2, 3), [lrow(true, false, false, false, false)], 9)), [9, 2, 3]);
  assert.deepEqual(toRows(subsasgn(makeMatrix(0, 0), [lrow(false, false, true)], 7)), [[0, 0, 7]]);
  throwsCode(() => subsasgn(R(1, 2, 3), [lrow(true, true, false)], R(1, 2, 3)), 'assignCountMismatch');
});

test('subsasgn: classes do resultado', () => {
  // double recebendo lógico continua double
  const d = subsasgn(R(1, 2, 3), [2], true);
  assert.equal(classOf(d), 'double');
  assert.deepEqual(list(d), [1, 1, 3]);
  // lógico recebendo double continua lógico (não nulo -> true)
  const l = subsasgn(lrow(true, true, true), [2], 5);
  assert.equal(classOf(l), 'logical');
  assert.deepEqual(list(l), [1, 1, 1]);
  const l0 = subsasgn(lrow(true, true, true), [R(1, 3)], R(0, -2));
  assert.equal(classOf(l0), 'logical');
  assert.deepEqual(list(l0), [0, 1, 1]);
  throwsCode(() => subsasgn(lrow(true, true), [1], NaN), 'logicalNaN');
  throwsCode(() => subsasgn(lrow(true, true), [1], 'a'), 'typeError');
  // lógico 1×1 recebe lógico: boolean
  assert.equal(subsasgn(true, [1], false), false);
  assert.equal(classOf(subsasgn(true, [2], true)), 'logical');
  // lógico recebendo complexo vira complexo (double)
  const lz = subsasgn(lrow(true, false), [1], cplx([0], [1]));
  assert.ok(isComplex(lz));
  assert.equal(classOf(lz), 'double');
  // texto
  assert.equal(subsasgn('abc', [2], 65), 'aAc');
  assert.equal(subsasgn('abc', [2], 'z'), 'azc');
  assert.equal(subsasgn('abc', [2], true), 'a\u0001c');
  const ds = subsasgn('abc', [2], cplx([2], [1]));
  assert.ok(isComplex(ds));
  assert.deepEqual(toRows(ds, { im: true }).re, [[97, 2, 99]]);
  // texto em double guarda os códigos
  const dd = subsasgn(R(1, 2, 3), [2], 'a');
  assert.equal(classOf(dd), 'double');
  assert.deepEqual(list(dd), [1, 97, 3]);
  // [] (double 0×0) continua double mesmo recebendo texto; variável inexistente toma a classe de V
  assert.equal(classOf(subsasgn(makeMatrix(0, 0), [2], 'a')), 'double');
  assert.equal(classOf(subsasgn(undefined, [3], true)), 'logical');
  assert.equal(subsasgn(undefined, [1], 'a'), 'a');
  assert.equal(subsasgn(undefined, [3], 'a'), '\u0000\u0000a');
  // complexo em real torna tudo complexo
  const z = subsasgn(R(1, 2, 3), [2], cplx([0], [1]));
  assert.ok(isComplex(z));
  assert.deepEqual(toRows(z, { im: true }), { re: [[1, 0, 3]], im: [[0, 1, 0]] });
  // real em complexo mantém complexo (parte imaginária zerada na posição)
  const z2 = subsasgn(cplx([1, 2], [3, 4]), [2], 5);
  assert.deepEqual(toRows(z2, { im: true }), { re: [[1, 5]], im: [[3, 0]] });
  const z3 = subsasgn(cplx([1, 2], [3, 4]), [4], 5);
  assert.deepEqual(toRows(z3, { im: true }), { re: [[1, 2, 0, 5]], im: [[3, 4, 0, 0]] });
  // escalar complexo canônico
  assert.ok(isComplex(subsasgn(undefined, [1], cplx([1], [1]))));
});

test('subsasgn: crescimento de texto', () => {
  const s = subsasgn('abc', [5], 'z');
  assert.equal(s.length, 5);
  assert.deepEqual([...s].map((c) => c.charCodeAt(0)), [97, 98, 99, 0, 122]);
  assert.equal(subsasgn('', [1], 'q'), 'q');
  assert.equal(subsasgn('abc', [1, COLON], 'xyz'), 'xyz');
  throwsCode(() => subsasgn('abc', [2, 1], 'z'), 'charRows');
});

test('subsasgn: não altera o original (value semantics)', () => {
  const A = fromRows([[1, 2], [3, 4]]);
  const re = A.re.slice();
  const out = subsasgn(A, [1, 1], 9);
  assert.deepEqual(A.re, re);
  assert.notEqual(out, A);
  subsasgn(A, [3, 3], 1);
  subsasgn(A, [1], makeMatrix(0, 0));
  subsasgn(A, [COLON, 1], makeMatrix(0, 0));
  assert.deepEqual(A.re, re);
  assert.deepEqual([A.rows, A.cols], [2, 2]);
  const z = cplx([1, 2], [3, 4]);
  const zim = z.im.slice();
  subsasgn(z, [1], 0);
  assert.deepEqual(z.im, zim);
  const V = R(7, 8);
  const vre = V.re.slice();
  subsasgn(R(1, 2, 3), [R(1, 2)], V);
  assert.deepEqual(V.re, vre);
});

test('subsasgn: remoção', () => {
  const r = R(1, 2, 3, 4, 5);
  const c = C(1, 2, 3, 4, 5);
  const E = makeMatrix(0, 0);
  assert.deepEqual(toRows(subsasgn(r, [2], E)), [[1, 3, 4, 5]]);
  assert.deepEqual(toRows(subsasgn(c, [2], E)), [[1], [3], [4], [5]]);
  assert.deepEqual(toRows(subsasgn(r, [R(1, 5)], E)), [[2, 3, 4]]);
  assert.deepEqual(toRows(subsasgn(r, [lrow(true, false, true, false, false)], E)), [[2, 4, 5]]);
  assert.deepEqual(sizeOf(subsasgn(r, [COLON], E)), [0, 0]);
  assert.deepEqual(sizeOf(subsasgn(c, [COLON], E)), [0, 0]);
  assert.deepEqual(sizeOf(subsasgn(r, [R(1, 2, 3, 4, 5)], E)), [1, 0]);
  assert.equal(subsasgn(r, [makeMatrix(0, 0)], E), r, 'índice vazio não muda nada');
  // matriz com índice linear: vetor linha dos restantes
  assert.deepEqual(toRows(subsasgn(M3, [2], E)), [[8, 4, 1, 5, 9, 6, 7, 2]]);
  assert.deepEqual(sizeOf(subsasgn(M3, [R(1, 2)], E)), [1, 7]);
  // dois subscritos
  assert.deepEqual(toRows(subsasgn(M3, [2, COLON], E)), [[8, 1, 6], [4, 9, 2]]);
  assert.deepEqual(toRows(subsasgn(M3, [COLON, 2], E)), [[8, 6], [3, 7], [4, 2]]);
  assert.deepEqual(toRows(subsasgn(M3, [COLON, R(1, 3)], E)), [[1], [5], [9]]);
  assert.deepEqual(sizeOf(subsasgn(M3, [COLON, R(1, 2, 3)], E)), [3, 0]);
  assert.deepEqual(sizeOf(subsasgn(M3, [R(1, 2, 3), COLON], E)), [0, 3]);
  assert.deepEqual(sizeOf(subsasgn(M3, [R(1, 2, 3), 2], E)), [3, 2], 'faixa completa vale como ":"');
  assert.deepEqual(sizeOf(subsasgn(M3, [COLON, COLON], E)), [0, 3]);
  assert.deepEqual(sizeOf(subsasgn(M3, [1, COLON], E)), [2, 3]);
  assert.deepEqual(toRows(subsasgn(r, [1, 2], E)), [[1, 3, 4, 5]]);
  assert.deepEqual(sizeOf(subsasgn(r, [1, COLON], E)), [0, 5]);
  assert.deepEqual(toRows(subsasgn(r, [COLON, R(1, 2)], E)), [[3, 4, 5]]);
  assert.equal(subsasgn(M3, [COLON, makeMatrix(1, 0)], E), M3);
  assert.equal(subsasgn(M3, [1, makeMatrix(1, 0)], E), M3);
  throwsCode(() => subsasgn(M3, [1, 2], E), 'deleteShape');
  throwsCode(() => subsasgn(M3, [R(1, 2), R(1, 2)], E), 'deleteShape');
  // fora dos limites
  throwsCode(() => subsasgn(r, [6], E), 'indexOutOfBounds', { index: 6, dim: 0, size: 5 });
  throwsCode(() => subsasgn(M3, [COLON, 4], E), 'indexOutOfBounds', { index: 4, dim: 2, size: 3 });
  throwsCode(() => subsasgn(M3, [4, COLON], E), 'indexOutOfBounds', { index: 4, dim: 1, size: 3 });
  throwsCode(() => subsasgn(r, [0], E), 'badIndex');
  throwsCode(() => subsasgn(r, [lrow(false, false, false, false, false, true)], E), 'indexOutOfBounds');
  // classes preservadas
  assert.equal(subsasgn('abcd', [2], E), 'acd');
  assert.equal(subsasgn('abcd', [COLON], E), '');
  assert.equal(subsasgn('a', [1], E), '');
  assert.equal(classOf(subsasgn(lrow(true, false, true), [1], E)), 'logical');
  const z = subsasgn(cplx([1, 2, 3], [4, 5, 6]), [2], E);
  assert.deepEqual(toRows(z, { im: true }), { re: [[1, 3]], im: [[4, 6]] });
  // [] lógico 0×0 ou texto vazio não removem
  throwsCode(() => subsasgn(r, [2], ''), 'assignCountMismatch');
  assert.deepEqual(sizeOf(subsasgn(5, [1], E)), [1, 0]);
  // original intacto
  assert.deepEqual(list(r), [1, 2, 3, 4, 5]);
});

test('subsasgn: limite maxElements', () => {
  const old = limits.maxElements;
  try {
    setLimits({ maxElements: 100 });
    throwsCode(() => subsasgn(makeMatrix(0, 0), [101], 1), 'matrixTooLarge');
    throwsCode(() => subsasgn(makeMatrix(0, 0), [1e12], 1), 'matrixTooLarge');
    throwsCode(() => subsasgn(makeMatrix(2, 2), [11, 11], 1), 'matrixTooLarge');
    assert.equal(sizeOf(subsasgn(makeMatrix(0, 0), [100], 1))[1], 100);
    throwsCode(() => horzcat(makeMatrix(1, 60), makeMatrix(1, 60)), 'matrixTooLarge');
    throwsCode(() => colon(1, 101), 'rangeTooLong', { n: 101, limit: 100 });
  } finally {
    setLimits({ maxElements: old });
  }
  assert.equal(limits.maxElements, old);
});

// ---- colon ------------------------------------------------------------------------------------

test('colon: inteiros e passos', () => {
  assert.deepEqual(list(colon(1, 5)), [1, 2, 3, 4, 5]);
  assert.deepEqual(sizeOf(colon(1, 5)), [1, 5]);
  assert.deepEqual(list(colon(1, 2, 10)), [1, 3, 5, 7, 9]);
  assert.deepEqual(list(colon(10, -3, 1)), [10, 7, 4, 1]);
  assert.deepEqual(list(colon(5, 1)), []);
  assert.deepEqual(sizeOf(colon(5, 1)), [1, 0]);
  assert.deepEqual(sizeOf(colon(1, 0)), [1, 0]);
  assert.deepEqual(sizeOf(colon(1, -1, 5)), [1, 0]);
  assert.deepEqual(sizeOf(colon(5, 1, 1)), [1, 0]);
  assert.deepEqual(sizeOf(colon(1, 0, 5)), [1, 0]);
  assert.equal(colon(3, 3), 3);
  assert.equal(colon(3, 5, 3), 3);
  assert.deepEqual(list(colon(-2, 2)), [-2, -1, 0, 1, 2]);
  assert.deepEqual(list(colon(1.5, 4)), [1.5, 2.5, 3.5]);
  assert.deepEqual(list(colon(0, 1e6)).length, 1000001);
  assert.deepEqual(list(colon(true, 3)), [1, 2, 3]);
  assert.deepEqual(list(colon(R(1), C(3))), [1, 2, 3]);
  assert.deepEqual(sizeOf(colon(1, Infinity, 0)), [1, 0]);
  assert.deepEqual(sizeOf(colon(Infinity, 1)), [1, 0]);
});

test('colon: ponto flutuante igual ao Octave', () => {
  assert.equal(sizeOf(colon(0, 0.1, 1))[1], 11);
  assert.deepEqual(list(colon(0, 0.1, 0.3)), [0, 0.10000000000000001, 0.20000000000000001, 0.29999999999999999]);
  assert.equal(colon(0, 0.1, 1).re[10], 1);
  assert.deepEqual(list(colon(1, -0.1, 0.5)), [1, 0.9, 0.8, 1 + 3 * -0.1, 1 + 4 * -0.1, 0.5]);
  assert.equal(sizeOf(colon(0, 0.1, 0.29))[1], 3);
  assert.equal(sizeOf(colon(0, 1 / 3, 1))[1], 4);
  assert.equal(sizeOf(colon(1, 0.1, 2.1))[1], 12);
  const neg = colon(-1, 0.2, 1);
  assert.equal(sizeOf(neg)[1], 11);
  assert.equal(neg.re[3], -1 + 3 * 0.2); // -0.39999999999999991, como no Octave
  assert.equal(neg.re[10], 1);
  // o último nunca passa do limite
  const r = colon(0, 0.1, 0.7);
  assert.ok(r.re[r.re.length - 1] <= 0.7);
  assert.equal(r.re[r.re.length - 1], 0.7);
});

test('colon: erros', () => {
  throwsCode(() => colon(NaN, 3), 'rangeStep');
  throwsCode(() => colon(1, NaN, 3), 'rangeStep');
  throwsCode(() => colon(1, NaN), 'rangeStep');
  throwsCode(() => colon(1, Infinity), 'rangeTooLong');
  throwsCode(() => colon(cplx([1], [1]), 3), 'scalarRequired');
  throwsCode(() => colon(1, cplx([1], [0]), 3), 'scalarRequired');
  throwsCode(() => colon(R(1, 2), 3), 'scalarRequired');
  throwsCode(() => colon('a', 3), 'scalarRequired');
});

// ---- concatenação -----------------------------------------------------------------------------

test('horzcat/vertcat: formas e valores', () => {
  assert.deepEqual(toRows(horzcat(1, 2, 3)), [[1, 2, 3]]);
  assert.deepEqual(toRows(vertcat(1, 2, 3)), [[1], [2], [3]]);
  assert.deepEqual(toRows(horzcat(R(1, 2), 3, R(4))), [[1, 2, 3, 4]]);
  const A = fromRows([[1, 2], [3, 4]]);
  assert.deepEqual(toRows(horzcat(A, C(5, 6))), [[1, 2, 5], [3, 4, 6]]);
  assert.deepEqual(toRows(vertcat(A, R(5, 6))), [[1, 2], [3, 4], [5, 6]]);
  assert.deepEqual(toRows(vertcat(horzcat(1, 2), horzcat(3, 4))), [[1, 2], [3, 4]]);
  assert.equal(horzcat(7), 7);
  assert.equal(vertcat(7), 7);
  assert.deepEqual(sizeOf(horzcat()), [0, 0]);
  assert.deepEqual(sizeOf(vertcat()), [0, 0]);
  assert.equal(classOf(horzcat()), 'double');
});

test('horzcat/vertcat: vazios', () => {
  const E = makeMatrix(0, 0);
  assert.deepEqual(toRows(horzcat(E, R(1, 2), E)), [[1, 2]]);
  assert.deepEqual(toRows(vertcat(E, R(1, 2), E)), [[1, 2]]);
  assert.deepEqual(sizeOf(horzcat(E, E)), [0, 0]);
  assert.deepEqual(toRows(vertcat(makeMatrix(0, 3), R(1, 2, 3))), [[1, 2, 3]]);
  assert.deepEqual(sizeOf(vertcat(makeMatrix(0, 3), makeMatrix(0, 3))), [0, 3]);
  assert.deepEqual(toRows(horzcat(makeMatrix(1, 0), R(1, 2))), [[1, 2]]);
  assert.deepEqual(sizeOf(horzcat(makeMatrix(0, 3), makeMatrix(0, 2))), [0, 5]);
  assert.deepEqual(sizeOf(vertcat(makeMatrix(3, 0), makeMatrix(2, 0))), [5, 0]);
  throwsCode(() => horzcat(makeMatrix(2, 0), R(1, 2)), 'concatMismatch', { dir: 'h', a: 2, b: 1 });
  throwsCode(() => vertcat(makeMatrix(0, 3), makeMatrix(0, 2)), 'concatMismatch', { dir: 'v', a: 3, b: 2 });
  throwsCode(() => vertcat(makeMatrix(0, 3), R(1, 2)), 'concatMismatch', { dir: 'v' });
});

test('horzcat/vertcat: erros de dimensão', () => {
  const A = fromRows([[1, 2], [3, 4]]);
  throwsCode(() => horzcat(A, R(1, 2)), 'concatMismatch', { dir: 'h', a: 2, b: 1 });
  throwsCode(() => vertcat(A, R(1, 2, 3)), 'concatMismatch', { dir: 'v', a: 2, b: 3 });
  throwsCode(() => vertcat(R(1, 2), R(1, 2, 3)), 'concatMismatch', { dir: 'v' });
});

test('horzcat/vertcat: classes', () => {
  assert.equal(horzcat('ab', 'c'), 'abc');
  assert.equal(horzcat('ab', '', 'c'), 'abc');
  assert.equal(horzcat('ab', 65), 'abA');
  assert.equal(horzcat(72, 'i'), 'Hi');
  assert.equal(horzcat('', 65), 'A');
  assert.equal(horzcat('', ''), '');
  assert.equal(horzcat(true, 'a'), '\u0001a');
  assert.equal(horzcat('ab', R(99, 100)), 'abcd');
  assert.equal(vertcat('ab'), 'ab');
  assert.equal(vertcat('', 'ab'), 'ab');
  throwsCode(() => vertcat('ab', 'cd'), 'charRows');
  throwsCode(() => vertcat('ab', 'c'), 'concatMismatch', { dir: 'v' });
  throwsCode(() => vertcat('ab', R(99, 100)), 'charRows');
  const d = horzcat(true, 2);
  assert.equal(classOf(d), 'double');
  assert.deepEqual(list(d), [1, 2]);
  const l = horzcat(true, false, lrow(true));
  assert.equal(classOf(l), 'logical');
  assert.deepEqual(list(l), [1, 0, 1]);
  assert.equal(classOf(vertcat(true, false)), 'logical');
  assert.equal(horzcat(true), true);
  const z = horzcat(1, cplx([2], [3]));
  assert.ok(isComplex(z));
  assert.deepEqual(toRows(z, { im: true }), { re: [[1, 2]], im: [[0, 3]] });
  const zv = vertcat(cplx([1], [1]), 5);
  assert.deepEqual(toRows(zv, { im: true }), { re: [[1], [5]], im: [[1], [0]] });
  assert.ok(isComplex(horzcat(cplx([1], [1]))));
  throwsCode(() => horzcat(1, { type: 'sys' }), 'typeError');
});

test('horzcat/vertcat: não alteram os argumentos', () => {
  const a = R(1, 2);
  const b = R(3, 4);
  const r1 = a.re.slice();
  const out = horzcat(a, b);
  out.re[0] = 99;
  assert.deepEqual(a.re, r1);
  const out2 = vertcat(a, b);
  out2.re[0] = 99;
  assert.deepEqual(a.re, r1);
});
