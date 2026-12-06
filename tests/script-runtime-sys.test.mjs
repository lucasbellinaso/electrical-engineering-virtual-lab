// Tipo sistema (sys): representação, conversões, operadores, erros e exibição (docs/SCRIPT-STUDIO.md 7.2 e 9.1).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as rt from '../assets/js/script/runtime/runtime.js';
import * as S from '../assets/js/script/runtime/sys.js';
import { ScriptError } from '../assets/js/script/runtime/errors.js';
import { fromRows, rowVector, classOf, complexScalar } from '../assets/js/script/runtime/value.js';
import { declare, checkAssign } from '../assets/js/script/runtime/decl.js';

const call = (name, ...args) => rt.callFunction(name, args)[0];
const raises = (fn, code) => { try { fn(); } catch (e) { assert.ok(e instanceof ScriptError, String(e)); assert.equal(e.code, code, e.message); return e; } return assert.fail(`esperava ${code}`); };
const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} != ${b}`);
const nearArr = (a, b, tol = 1e-9) => { assert.equal(a.length, b.length, `${a} != ${b}`); a.forEach((x, i) => near(x, b[i], tol)); };
const s = call('tf', 's');
const tfOf = (num, den, Ts) => (Ts === undefined ? call('tf', rowVector(num), rowVector(den)) : call('tf', rowVector(num), rowVector(den), Ts));
// H(jw) por avaliação direta do tf equivalente
const H = (sys, w) => { const t = S.tfCore(sys); return rt.callFunction('evalfr', [tfOf(t.num, t.den, sys.Ts), complexScalar(0, w)])[0]; };

test('representação: tf(num, den), tf(s), imutável e classOf', () => {
  assert.equal(classOf(s), 'sys');
  assert.equal(s.kind, 'tf');
  assert.deepEqual(s.core, { num: [1, 0], den: [1] });
  assert.equal(s.Ts, 0);
  assert.equal(s.nin, 1); assert.equal(s.nout, 1);
  const z = call('tf', 'z', 0.01);
  assert.deepEqual(z.core, { num: [1, 0], den: [1], dt: 0.01 });
  assert.equal(z.Ts, 0.01);
  assert.throws(() => { s.core.num.push(5); }, TypeError);
  assert.throws(() => { s.Ts = 3; }, TypeError);
  raises(() => call('tf', 'z'), 'sysNeedsTs');
  raises(() => call('tf', 'w'), 'badArgument');
});

test('operadores sobre tf: forma de aula, G*H, G+H, G-H, -G, G/H, ganhos', () => {
  const G = rt.mrdivide(10, rt.plus(rt.plus(rt.mpower(s, 2), rt.mtimes(2, s)), 10));
  assert.deepEqual(G.core, { num: [10], den: [1, 2, 10] });
  const a = tfOf([1], [1, 1]);
  const b = tfOf([1], [1, 2]);
  assert.deepEqual(rt.mtimes(a, b).core, { num: [1], den: [1, 3, 2] });
  assert.deepEqual(rt.plus(a, b).core, { num: [2, 3], den: [1, 3, 2] });
  assert.deepEqual(rt.minus(a, b).core, { num: [1], den: [1, 3, 2] });
  assert.deepEqual(rt.uminus(a).core, { num: [-1], den: [1, 1] });
  assert.equal(rt.uplus(a), a);
  assert.deepEqual(rt.mrdivide(a, b).core, { num: [1, 2], den: [1, 1] });
  assert.deepEqual(rt.mrdivide(2, a).core, { num: [2, 2], den: [1] });
  assert.deepEqual(rt.mtimes(3, a).core, { num: [3], den: [1, 1] });
  assert.deepEqual(rt.mtimes(a, 3).core, { num: [3], den: [1, 1] });
  assert.deepEqual(rt.plus(a, 2).core, { num: [2, 3], den: [1, 1] });
  assert.deepEqual(rt.plus(2, a).core, { num: [2, 3], den: [1, 1] });
  assert.deepEqual(rt.minus(2, a).core, { num: [2, 1], den: [1, 1] });
  assert.deepEqual(rt.mrdivide(a, 2).core, { num: [1], den: [2, 2] });
  assert.deepEqual(rt.mldivide(a, b).core, { num: [1, 1], den: [1, 2] });   // inv(a)*b
  assert.deepEqual(rt.mtimes(true, a).core, { num: [1], den: [1, 1] });
});

test('potência G^n', () => {
  const a = tfOf([1], [1, 1]);
  assert.deepEqual(rt.mpower(a, 3).core, { num: [1], den: [1, 3, 3, 1] });
  assert.deepEqual(rt.mpower(a, 1).core, a.core);
  assert.deepEqual(rt.mpower(a, 0).core, { num: [1], den: [1] });
  assert.deepEqual(rt.mpower(a, -2).core, { num: [1, 2, 1], den: [1] });
  assert.deepEqual(rt.mpower(s, 2).core, { num: [1, 0, 0], den: [1] });
  raises(() => rt.mpower(a, 0.5), 'sysPowerExponent');
  raises(() => rt.mpower(a, a), 'sysPowerExponent');
  raises(() => rt.mpower(2, a), 'sysOpUndefined');
  raises(() => rt.mpower(tfOf([0], [1, 1]), -1), 'sysNotInvertible');
});

test('operadores indefinidos e erros em pt-BR', () => {
  const a = tfOf([1], [1, 1]);
  let e = raises(() => rt.times(a, a), 'sysOpUndefined');
  assert.match(e.message, /não é definida para sistemas/);
  assert.match(e.message, /'\*'/);
  raises(() => rt.rdivide(a, a), 'sysOpUndefined');
  raises(() => rt.power(a, 2), 'sysOpUndefined');
  raises(() => rt.times(2, a), 'sysOpUndefined');
  raises(() => rt.lt(a, a), 'typeError');
  raises(() => rt.and(a, 1), 'typeError');
  raises(() => rt.transpose(a), 'typeError');
  raises(() => rt.plus('a', a), 'typeError');
  raises(() => rt.plus(complexScalar(1, 1), a), 'sysComplexGain');
  // objeto cru sem dados não é sistema válido
  raises(() => rt.plus({ type: 'sys' }, 1), 'typeError');
});

test('Ts: mesmo Ts, diferente é erro, ganho combina com qualquer Ts', () => {
  const a = tfOf([1], [1, -0.5], 0.1);
  const b = tfOf([1], [1, -0.2], 0.1);
  assert.equal(rt.mtimes(a, b).Ts, 0.1);
  assert.equal(rt.plus(a, 3).Ts, 0.1);
  assert.equal(rt.mtimes(2, a).Ts, 0.1);
  assert.deepEqual(rt.mtimes(a, b).core, { num: [1], den: [1, -0.7, 0.1], dt: 0.1 });
  const c = tfOf([1], [1, -0.2], 0.2);
  const e = raises(() => rt.plus(a, c), 'sysTsMismatch');
  assert.match(e.message, /períodos de amostragem/);
  raises(() => rt.mtimes(a, tfOf([1], [1, 1])), 'sysTsMismatch');
});

test('forma do resultado: ss > zpk > tf', () => {
  const a = tfOf([1], [1, 1]);
  const z = call('zpk', rowVector([-2]), rowVector([-3, -4]), 5);
  const x = call('ss', fromRows([[-1]]), fromRows([[1]]), fromRows([[1]]), 0);
  assert.equal(rt.mtimes(a, z).kind, 'zpk');
  assert.equal(rt.mtimes(z, a).kind, 'zpk');
  assert.equal(rt.mtimes(a, x).kind, 'ss');
  assert.equal(rt.plus(z, x).kind, 'ss');
  assert.equal(rt.mtimes(2, z).kind, 'zpk');
  assert.equal(rt.mtimes(2, x).kind, 'ss');
  assert.equal(rt.mtimes(a, a).kind, 'tf');
  // mesma função de transferência nas três formas
  const w = 1.7;
  const base = rt.mtimes(a, z);
  const asTf = S.asKind(base, 'tf');
  const asSs = S.asKind(base, 'ss');
  const hz = H(base, w); const ht = H(asTf, w); const hs = H(asSs, w);
  nearArr([hz.re[0], hz.im[0]], [ht.re[0], ht.im[0]]);
  nearArr([hz.re[0], hz.im[0]], [hs.re[0], hs.im[0]]);
  // zpk série: zeros e polos concatenados, ganho multiplicado
  assert.deepEqual(rt.mtimes(z, z).core.k, 25);
  assert.equal(rt.mtimes(z, z).core.p.length, 4);
});

test('zpk: inverso troca zeros e polos; ss*ss e feedback ss coincidem com tf', () => {
  const z = call('zpk', rowVector([-2]), rowVector([-3, -4]), 5);
  const iz = rt.mrdivide(1, z);
  assert.equal(iz.kind, 'zpk');
  assert.deepEqual(iz.core.z, [[-3, 0], [-4, 0]]);
  assert.deepEqual(iz.core.p, [[-2, 0]]);
  near(iz.core.k, 0.2);
  // ss 3x3 do exemplo (numpy: C(sI-A)^-1 B + D em s = 1+2j é 0.525 - 0.075j)
  const A = fromRows([[0, 1, 0], [0, 0, 1], [-6, -11, -6]]);
  const G = call('ss', A, fromRows([[0], [0], [1]]), fromRows([[2, 1, 0]]), 0.5);
  const h = rt.callFunction('evalfr', [G, complexScalar(1, 2)])[0];
  nearArr([h.re[0], h.im[0]], [0.525, -0.075]);
  const Hs = tfOf([1], [1, 1]);
  const T = call('feedback', G, Hs);
  assert.equal(T.kind, 'ss');
  assert.equal(T.core.A.length, 4);
  // polos de malha fechada: np.roots([1, 7.5, 20, 23.5, 11])
  const poles = rt.callFunction('pole', [T])[0];
  const got = [...poles.re].map((x, i) => [x, poles.im[i]]).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const ref = [[-3.25315598, 0], [-2, 0], [-1.12342201, -0.65466703], [-1.12342201, 0.65466703]].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  got.forEach((p, i) => { near(p[0], ref[i][0], 1e-6); near(p[1], ref[i][1], 1e-6); });
  // série e paralelo em ss = tf correspondente (em ω = 0.9)
  const gt = S.asKind(G, 'tf');
  const prod = rt.mtimes(G, Hs);
  const prodT = rt.mtimes(gt, Hs);
  const p1 = H(prod, 0.9); const p2 = H(prodT, 0.9);
  nearArr([p1.re[0], p1.im[0]], [p2.re[0], p2.im[0]]);
  const sum = rt.minus(G, Hs); const sumT = rt.minus(gt, Hs);
  const q1 = H(sum, 0.9); const q2 = H(sumT, 0.9);
  nearArr([q1.re[0], q1.im[0]], [q2.re[0], q2.im[0]]);
  // inverso de ss com D ≠ 0: G*inv(G) tem H = 1
  const GG = rt.mrdivide(G, G);
  const r = H(GG, 1.3);
  nearArr([r.re[0], r.im[0]], [1, 0]);
  raises(() => rt.mrdivide(1, call('ss', A, fromRows([[0], [0], [1]]), fromRows([[2, 1, 0]]), 0)), 'sysNotInvertible');
});

test('ss MIMO: série, paralelo, dimensões e feedback', () => {
  const P = call('ss', fromRows([[-1, 0], [0, -2]]), fromRows([[1, 0], [0, 1]]), fromRows([[1, 0], [0, 1]]), fromRows([[0, 0], [0, 0]]));
  assert.equal(P.nin, 2); assert.equal(P.nout, 2);
  const g = rt.mtimes(P, P);
  assert.equal(g.core.A.length, 4);
  assert.equal(g.nin, 2);
  const p = rt.plus(P, P);
  assert.equal(p.core.A.length, 4);
  const siso = call('ss', fromRows([[-1]]), fromRows([[1]]), fromRows([[1]]), 0);
  const e = raises(() => rt.mtimes(P, siso), 'sysDimMismatch');
  assert.match(e.message, /2×2/);
  raises(() => rt.plus(P, siso), 'sysDimMismatch');
  // ganho matricial real * sistema MIMO
  const M = rt.mtimes(fromRows([[1, 1]]), P);
  assert.equal(M.nout, 1); assert.equal(M.nin, 2);
  // feedback MIMO com H = identidade: polos de A - BC
  const T = call('feedback', P, fromRows([[1, 0], [0, 1]]));
  const poles = rt.callFunction('pole', [T])[0];
  assert.deepEqual([...poles.re].sort((x, y) => x - y), [-3, -2]);
  // tf de MIMO é erro
  raises(() => call('tf', P), 'sysSISORequired');
});

test('imutabilidade: operações não alteram os argumentos', () => {
  const a = tfOf([1], [1, 1]);
  const z = call('zpk', rowVector([-2]), rowVector([-3, -4]), 5);
  const x = call('ss', fromRows([[-1]]), fromRows([[1]]), fromRows([[1]]), 0);
  const snap = JSON.stringify([a, z, x]);
  rt.mtimes(a, z); rt.plus(a, x); rt.mrdivide(z, a); rt.mpower(a, 3); rt.uminus(x); call('feedback', a, z);
  assert.equal(JSON.stringify([a, z, x]), snap);
});

test('igualdade estrutural', () => {
  const a = tfOf([1], [1, 1]);
  const b = tfOf([1], [1, 1]);
  assert.equal(rt.eq(a, b), true);
  assert.equal(rt.ne(a, b), false);
  assert.equal(rt.eq(a, tfOf([1], [1, 2])), false);
  assert.equal(rt.eq(a, 1), false);
  assert.equal(rt.ne(a, 1), true);
  assert.equal(rt.eq(a, tfOf([1], [1, 1], 0.1)), false);
});

test('propriedades G.num, G.den, G.Ts, G.A..., G.z/p/k', () => {
  const G = rt.mrdivide(10, rt.plus(rt.plus(rt.mpower(s, 2), rt.mtimes(2, s)), 10));
  assert.equal(S.sysProperty(G, 'num'), 10);
  assert.deepEqual([...S.sysProperty(G, 'den').re], [1, 2, 10]);
  assert.equal(S.sysProperty(G, 'Ts'), 0);
  assert.equal(S.sysProperty(G, 'k'), 10);
  const p = S.sysProperty(G, 'p');
  nearArr([...p.re].sort(), [-1, -1]);
  assert.deepEqual([...p.im].map(Math.abs), [3, 3]);
  const A = S.sysProperty(G, 'A');
  assert.equal(A.rows, 2); assert.equal(A.cols, 2);
  assert.deepEqual([...A.re], [-2, 1, -10, 0]);  // column-major de [-2 -10; 1 0]
  assert.equal(S.sysProperty(G, 'D'), 0);
  raises(() => S.sysProperty(G, 'foo'), 'sysNoProperty');
});

test('exibição tf (seção 9.1), contínuo, discreto, idiomas e format long', () => {
  const G = rt.mrdivide(10, rt.plus(rt.plus(rt.mpower(s, 2), rt.mtimes(2, s)), 10));
  assert.equal(rt.formatValue(G, { name: 'G', lang: 'en' }),
    'G =\n \n        10\n  --------------\n  s^2 + 2 s + 10\n \nContinuous-time transfer function.');
  assert.match(rt.formatValue(G, { name: 'G' }), /^G =\n \n {8}10\n.*\nFunção de transferência de tempo contínuo\.$/s);
  assert.match(rt.formatValue(G, { name: 'G', lang: 'es' }), /Función de transferencia de tiempo continuo\.$/);
  const Gd = tfOf([0.5, 0.25], [1, -0.9, 0.2], 0.01);
  assert.equal(rt.formatValue(Gd, { name: 'Gd', lang: 'en' }),
    'Gd =\n \n    0.5 z + 0.25\n  -----------------\n  z^2 - 0.9 z + 0.2\n \nSample time: 0.01 seconds\nDiscrete-time transfer function.');
  assert.equal(rt.formatDisp(tfOf([1], [1, 1]), { lang: 'en' }), ' \n    1\n  -----\n  s + 1\n \nContinuous-time transfer function.');
  // sinais, coeficiente 1 e -1, constante
  assert.match(rt.formatValue(tfOf([-1, 1], [1, 0, -2]), { name: 'a', lang: 'en' }), /-s \+ 1\n.*\n  s\^2 - 2/);
  assert.match(rt.formatValue(rt.mtimes(2, s), { name: 'a', lang: 'en' }), /^a =\n \n  2 s\n  ---\n   1\n/);
  // ganho estático
  assert.match(rt.formatValue(call('tf', 5), { name: 'k', lang: 'en' }), /Static gain\.$/);
  // format short: 4 algarismos; long: mais
  const Q = tfOf([3.14159265358979], [1, 2.71828182845905]);
  assert.match(rt.formatValue(Q, { name: 'Q', lang: 'en' }), /3\.142\n.*\n  s \+ 2\.718\n/);
  assert.match(rt.formatValue(Q, { name: 'Q', lang: 'en', format: 'long' }), /3\.14159265358979/);
  // textos desconhecidos continuam como antes
  assert.equal(rt.formatValue({ type: 'sys' }, { name: 'G' }), 'G = <sys>');
});

test('exibição zpk e ss', () => {
  const Z = call('zpk', rowVector([-1]), rowVector([-2, -3]), 5);
  assert.equal(rt.formatValue(Z, { name: 'Z', lang: 'en' }), 'Z =\n \n    5 (s+1)\n  -----------\n  (s+2) (s+3)\n \nContinuous-time zero/pole/gain model.');
  // polos repetidos, na origem e par complexo
  const Y = call('zpk', rowVector([]), rowVector([0, -1, -1]), 2);
  assert.match(rt.formatValue(Y, { name: 'Y', lang: 'en' }), /\n {6}2\n {2}-{9}\n {2}s \(s\+1\)\^2\n/);
  const C = rt.mtimes(1, call('zpk', rowVector([]), fromRows([[-1, -1]], [[2, -2]]), 1));
  assert.match(rt.formatValue(C, { name: 'C', lang: 'en' }), /\(s\^2 \+ 2s \+ 5\)/);
  const X = call('ss', fromRows([[0, 1], [-2, -3]]), fromRows([[0], [1]]), fromRows([[1, 0]]), 0, 0.5);
  const text = rt.formatValue(X, { name: 'X', lang: 'en' });
  assert.match(text, /^X =\n \n {2}A =\n {7}x1  x2\n {3}x1   0   1\n {3}x2  -2  -3\n/);
  assert.match(text, /\n {2}D =\n {7}u1\n {3}y1   0\n \nSample time: 0.5 seconds\nDiscrete-time state-space model\.$/);
  assert.match(rt.formatValue(call('ss', 3), { name: 'k', lang: 'en' }), /Static gain\.$/);
});

test('declaração sys G = ...', () => {
  const d = declare('G', 'sys');
  const G = tfOf([1], [1, 1]);
  assert.equal(checkAssign(d, G), G);
  assert.equal(checkAssign(d, rt.mtimes(2, G)).kind, 'tf');
  raises(() => checkAssign(declare('H', 'sys'), 3), 'declClass');
  raises(() => checkAssign(declare('x', 'real'), G), 'declClass');
});

test('caminhos numéricos inalterados', () => {
  assert.equal(rt.plus(1, 2), 3);
  assert.equal(rt.mtimes(2, 3), 6);
  assert.equal(rt.mpower(2, 3), 8);
  assert.equal(rt.eq(1, 1), true);
  assert.equal(rt.uminus(3), -3);
});
