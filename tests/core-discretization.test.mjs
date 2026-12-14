import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { c2dModel, d2cModel, d2dModel, conversionMethod } from '../assets/js/core/discretization.js';
import { evalTF } from '../assets/js/core/control.js';
import { tf, ss } from '../assets/js/core/models.js';
import { mmul } from '../assets/js/core/matrix.js';

const ref = JSON.parse(readFileSync(new URL('./fixtures/discretization-octave.json', import.meta.url), 'utf8'));
const vec = x => Array.isArray(x) ? x : [x];
const near = (a, b, tol = 1e-9) => {
  a = vec(a); b = vec(b);
  // Octave mantém zeros iniciais; o core remove zeros exatos.
  while (a.length > 1 && Math.abs(a[0]) < Math.min(tol, 1e-8)) a = a.slice(1);
  while (b.length > 1 && Math.abs(b[0]) < Math.min(tol, 1e-8)) b = b.slice(1);
  assert.equal(a.length, b.length, `${a} != ${b}`);
  a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) <= tol * Math.max(1, Math.abs(b[i])), `${x} != ${b[i]}`));
};

for (const [i, r] of ref.cases.entries()) test(`core conversões vs Octave ${ref.octave} control ${ref.control}: ${i}/${r.method}`, () => {
  const G = tf(vec(r.num), vec(r.den));
  const w = r.method === 'prewarp' ? r.Wc : undefined;
  const d = c2dModel(G, r.T, r.method, w);
  near(d.num, r.numd); near(d.den, r.dend);
  const b = d2cModel(d, r.method, w);
  // Inversa comparada ao protótipo exato; reamostragem à discretização direta do Octave.
  near(b.num, G.num, 1e-7); near(b.den, G.den, 1e-7);
  const rr = d2dModel(d, r.T2, r.method, w);
  near(rr.num, r.numr); near(rr.den, r.denr);
  assert.equal(rr.dt, r.T2);
});

test('prewarp preserva resposta complexa exatamente em Wc; bilinear é alias exato', () => {
  const G = tf([2, 4], [1, 5, 6]); const T = 0.02; const w = 50;
  const d = c2dModel(G, T, 'prewarp', w);
  near(evalTF(d.num, d.den, [Math.cos(w * T), Math.sin(w * T)]), evalTF(G.num, G.den, [0, w]), 1e-12);
  assert.deepEqual(c2dModel(G, T, 'bilinear'), c2dModel(G, T, 'tustin'));
  const dt = c2dModel(G, T, 'tustin');
  assert.deepEqual(d2cModel(dt, 'bilinear'), d2cModel(dt, 'tustin'));
  assert.deepEqual(d2dModel(dt, T / 2, 'bilinear'), d2dModel(dt, T / 2, 'tustin'));
});

test('Euler direto: s=(z-1)/T, inversa e reamostragem, incluindo MIMO', () => {
  const G = tf([10], [1, 30]);
  const d = c2dModel(G, 0.01, 'euler');
  near(d.num, [0.1], 1e-13); near(d.den, [1, -0.7], 1e-13);
  const b = d2cModel(d, 'euler'); near(b.num, G.num); near(b.den, G.den);
  const d2 = d2dModel(d, 0.02, 'euler'); near(d2.num, [0.2]); near(d2.den, [1, -0.4]);
  const M = ss([[-2, 1], [0, -3]], [[1, 0], [0, 1]], [[1, 2], [0, 1]], [[0, 1], [2, 0]]);
  for (const method of ['zoh', 'tustin', 'prewarp', 'euler']) {
    const w = method === 'prewarp' ? 10 : undefined;
    const before = JSON.stringify(M);
    const out = c2dModel(M, 0.01, method, w);
    const back = d2cModel(out, method, w);
    // A realização Tustin inversa do core pode reescalar os estados (B*2, C/2).
    for (const k of ['A', 'D']) near(back[k].flat(), M[k].flat(), 1e-10);
    near(mmul(back.C, back.B).flat(), mmul(M.C, M.B).flat(), 1e-10);
    assert.equal(JSON.stringify(M), before);
    const resampled = d2dModel(out, 0.02, method, w);
    const direct = c2dModel(M, 0.02, method, w);
    for (const k of ['A', 'D']) near(resampled[k].flat(), direct[k].flat(), 1e-10);
    near(mmul(resampled.C, resampled.B).flat(), mmul(direct.C, direct.B).flat(), 1e-10);
    near(mmul(resampled.C, mmul(resampled.A, resampled.B)).flat(), mmul(direct.C, mmul(direct.A, direct.B)).flat(), 1e-10);
  }
});

test('matched: integradores, zero em DC, polos conjugados, zeros no infinito e ganho nulo', () => {
  for (const G of [tf([1], [1, 0]), tf([1, 0], [1, 3]), tf([1], [1, 2, 5]), tf([1], [1, 3, 2, 0])]) {
    const d = c2dModel(G, 0.01, 'matched');
    const b = d2cModel(d, 'matched');
    near(b.num, G.num, 1e-8); near(b.den, G.den, 1e-8);
  }
  const d = c2dModel(tf([1], [1, 0]), 0.01, 'matched');
  near(d.num, [0.01]); near(d.den, [1, -1]);
  const zero = c2dModel(tf([0], [1, 30]), 0.01, 'matched'); near(zero.num, [0]);
  for (const method of ['zoh', 'tustin', 'bilinear', 'prewarp', 'euler', 'matched']) {
    const w = method === 'prewarp' ? 2 : undefined;
    const g = c2dModel(tf([3], [1]), 0.1, method, w);
    near(g.num, [3]); near(d2cModel(g, method, w).num, [3]);
  }
});

test('validação: métodos, frequência/Nyquist, domínios, singularidades e limites matched', () => {
  const G = tf([1], [1, 3]);
  for (const T of [0, -1, Infinity, NaN]) assert.throws(() => c2dModel(G, T));
  for (const w of [undefined, 0, -1, Infinity, NaN, Math.PI / 0.1, 40]) assert.throws(() => c2dModel(G, 0.1, 'prewarp', w));
  assert.throws(() => conversionMethod('foh', undefined, 0.1));
  assert.throws(() => c2dModel(G, 0.1, 'tustin', 2));
  assert.throws(() => c2dModel(tf([1], [1, -20]), 0.1, 'tustin'));
  assert.throws(() => c2dModel(tf([1, 0], [1]), 0.1));
  assert.throws(() => c2dModel({ ...G, dt: 0.1 }, 0.1));
  assert.throws(() => d2cModel(G));
  assert.throws(() => d2dModel(G, 0.2));
  assert.throws(() => d2dModel(c2dModel(G, 0.01), 0.1, 'prewarp', 40));
  assert.throws(() => d2dModel(c2dModel(G, 0.1), 0.01, 'prewarp', 40));
  const M = ss([[-1]], [[1, 2]], [[1]], [[0, 0]]);
  assert.throws(() => c2dModel(M, 0.1, 'matched'));
  for (const den of [[1, 0], [1, 1]]) assert.throws(() => d2cModel(tf([1], den, 0.1), 'matched'));
  assert.throws(() => c2dModel(tf([1], [1, -1e6]), 1, 'matched'));
});

test('impulse: resposta amostrada, MIMO e restrições', () => {
  const T = 0.1;
  const a = Math.exp(-T);
  const d = c2dModel(tf([1], [1, 1]), T, 'impulse');
  near(d.num, [T, 0], 1e-12); near(d.den, [1, -a], 1e-12);
  const G = ss([[-1, 0], [0, -2]], [[1, 2], [3, 4]], [[1, 2], [3, 4]], [[0, 0], [0, 0]]);
  const before = JSON.stringify(G);
  const M = c2dModel(G, T, 'impulse');
  let power = [[1, 0], [0, 1]];
  near(M.D.flat(), mmul(G.C, G.B).flat().map(x => x * T));
  for (let k = 1; k <= 5; k++) {
    const expected = [[Math.exp(-k*T), 0], [0, Math.exp(-2*k*T)]];
    near(mmul(M.C, mmul(power, M.B)).flat(), mmul(G.C, mmul(expected, G.B)).flat().map(x => x * T));
    power = mmul(power, M.A);
  }
  assert.equal(JSON.stringify(G), before);
  assert.throws(() => c2dModel(tf([1, 2], [1, 3]), T, 'impulse'), /estritamente/);
  assert.throws(() => c2dModel(ss([[-1]], [[1]], [[1]], [[0.1]]), T, 'impulse'), /estritamente/);
  assert.throws(() => d2cModel(d, 'impulse'), /contínua/);
  assert.throws(() => d2dModel(d, T, 'impulse'), /contínua/);
});
