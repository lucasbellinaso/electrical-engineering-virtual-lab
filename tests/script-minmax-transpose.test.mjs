// max/min de dois argumentos reais e transposta de vetores: caminhos rápidos do runtime têm de dar o mesmo que a regra geral
// (NaN perde, empate fica com o primeiro, -0 preservado, logicos viram double, complexo e tamanhos diferentes seguem o caminho genérico).
import test from 'node:test';
import assert from 'node:assert/strict';
import { runScript } from './helpers/run-script.mjs';

const run = (src) => runScript(src, { mode: 'fast', format: 'short', lang: 'en' });
const arr = (v) => (typeof v === 'number' ? [v] : Array.from(v.re));
const same = (a, b) => assert.equal(a.length, b.length) || a.forEach((x, i) => assert.ok(Object.is(x, b[i]), `${i}: ${x} vs ${b[i]}`));
const lit = (x) => (Object.is(x, -0) ? 'z' : x === Infinity ? 'Inf' : x === -Infinity ? '-Inf' : String(x));
const pick = (a, b, isMax) => (Number.isNaN(a) ? (Number.isNaN(b) ? a : b) : Number.isNaN(b) ? a : (isMax ? b > a : b < a) ? b : a);

test('max/min: matriz x matriz, matriz x número e número x matriz', async () => {
  const A = [1, NaN, -0, 0, 5, -3, Infinity, NaN], B = [NaN, 2, 0, -0, 5, -3.5, -Infinity, NaN];
  const r = await run(`z = -0; A = [${A.map(lit)}]; B = [${B.map(lit)}]; c = 0.5;
    m1 = max(A,B); n1 = min(A,B); m2 = max(A,c); n2 = min(c,A); m3 = max(A,NaN); n3 = min(0,A); m4 = max(A,z); m5 = max(z,A);`);
  assert.equal(r.error, null);
  same(arr(r.env.m1), A.map((a, i) => pick(a, B[i], true)));
  same(arr(r.env.n1), A.map((a, i) => pick(a, B[i], false)));
  same(arr(r.env.m2), A.map((a) => pick(a, 0.5, true)));
  same(arr(r.env.n2), A.map((a) => pick(0.5, a, false)));
  same(arr(r.env.m3), A.map((a) => pick(a, NaN, true)));
  same(arr(r.env.n3), A.map((a) => pick(0, a, false)));
  same(arr(r.env.m4), A.map((a) => pick(a, -0, true)));
  same(arr(r.env.m5), A.map((a) => pick(-0, a, true)));
});

test('max/min: lógico, complexo, tamanhos diferentes e erro', async () => {
  const r = await run('l = [1 0 1] > 0; a = max(l, 0.5); b = max([1 2 3], [1;2;3]); c = max([1+1i 2], 1);');
  assert.equal(r.error, null);
  same(arr(r.env.a), [1, 0.5, 1]);
  assert.equal(r.env.b.rows, 3); assert.equal(r.env.b.cols, 3);
  const e = await run('x = max([1 2 3], [1 2]);');
  assert.ok(e.error);
});

test('transposta de vetores: linha, coluna, lógico e texto', async () => {
  const r = await run('a = (1:20)\'; b = a\'; c = b.\'; l = ([1 0 1 1 0 0 1 1 1 0] > 0)\'; d = a\' * a; z = [1+2i 3]\';');
  assert.equal(r.error, null);
  assert.equal(r.env.b.rows, 1); assert.equal(r.env.b.cols, 20);
  same(arr(r.env.c), Array.from({ length: 20 }, (_, i) => i + 1));
  assert.equal(r.env.l.logical, true); assert.equal(r.env.l.rows, 10);
  assert.equal(r.env.d, 2870);
  const t = await run('a = (1:12)\'; b = a\'; a(1) = 100; c = b(1);');
  assert.equal(t.env.c, 1);
});
