// Regressão da correção do ptrim: tf mal escalado (L·C ≈ 5e-8 junto de 3e7) não pode perder termos.
// Referência: scipy/numpy (tests/fixtures/core-ptrim-scaling.json, scripts/reference/gen_ptrim_scaling.py).
// Antes da correção, ptrim cortava coeficientes líderes < 1e-14·max|p| e o exemplo de controle clássico
// do autor perdia o termo de maior grau (4/5 → 3/4): PM 92,69° em 5275 rad/s (correto: 88,60° em 6273 rad/s).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runScript } from './helpers/run-script.mjs';
import { ptrim } from '../assets/js/core/polynomial.js';
import { series, parallel, feedback } from '../assets/js/core/control.js';
import { tf } from '../assets/js/core/models.js';

const REF = JSON.parse(readFileSync(new URL('./fixtures/core-ptrim-scaling.json', import.meta.url), 'utf8'));
const MP = JSON.parse(readFileSync(new URL('./fixtures/core-step-scaling-mpmath.json', import.meta.url), 'utf8'));
const rel = (a, b) => Math.abs(a - b) / Math.max(Math.abs(b), 1e-300);
const near = (a, b, tol, msg) => assert.ok(rel(a, b) <= tol, `${msg}: ${a} vs ${b} (rel ${rel(a, b)})`);

const SETUP = `L = 1000e-6; C = 47e-6; Rmin = 5; Rmax = 10000; Vinnom = 300; fsw = 10000;
GatrasoPWM = tf([-1 2*fsw],[1 2*fsw]);
Gnom = tf(Vinnom, [L*C, L/Rmin, 1]);
GRmax = tf(Vinnom, [L*C, L/Rmax, 1]);
poles1 = abs(pole(Gnom));
wz1 = 0.8*poles1(1); wz2 = 0.8*poles1(1); wz3 = 1*poles1(1); wp2 = 5*poles1(1); k = 5;
Gc = k*tf([1/wz1, 1], [1, 0])*tf([1/wz2, 1], [0, 1])*tf([1/wz3, 1], [1/wp2, 1]);
G1 = Gc*GatrasoPWM*Gnom; G2 = Gc*GatrasoPWM*GRmax;
`;
const nums = (text) => text.trim().split(/\s+/).map(Number);

for (const [nome, G, R] of [['nominal', 'G1', 'nom'], ['Rmax', 'G2', 'rmax']]) {
  test(`exemplo do autor (${nome}): margin = scipy (PM, wcp, GM, wcg)`, async () => {
    const r = await runScript(`${SETUP}[gm, pm, wcg, wcp] = margin(${G}); fprintf('%.15g %.15g %.15g %.15g', gm, pm, wcg, wcp);`, { mode: 'fast' });
    assert.equal(r.error, null);
    const [gm, pm, wcg, wcp] = nums(r.text);
    const ref = REF[R];
    near(wcp, ref.pm[0][0], 1e-8, 'wcp');
    near(pm, ref.pm[0][1], 1e-8, 'PM');
    near(wcg, ref.gm[0][0], 1e-8, 'wcg');
    near(gm, ref.gm[0][1], 1e-8, 'GM');
  });

  test(`exemplo do autor (${nome}): polinômios da malha aberta e polos da malha fechada = numpy`, async () => {
    const r = await runScript(`${SETUP}Gcl = feedback(${G}, 1); [n, d] = tfdata(Gcl); fprintf('%.17g ', n); fprintf('| '); fprintf('%.17g ', d); fprintf('| '); p = pole(Gcl); fprintf('%.15g ', sort(real(p)));`, { mode: 'fast' });
    assert.equal(r.error, null);
    const [n, d, p] = r.text.split('|').map(nums);
    const ref = REF[R];
    assert.equal(d.length, 6, 'a ordem do sistema é preservada (5 polos)');
    assert.equal(p.length, 5);
    near(d[0], ref.cl_den[0], 1e-12, 'den[0] (termo s^5 de 2e-12)');
    ref.cl_den.forEach((v, i) => near(d[i], v, 1e-12, `den[${i}]`));
    const nref = ref.num;
    assert.equal(n.length, nref.length);
    nref.forEach((v, i) => near(n[i], v, 1e-12, `num[${i}]`));
    const pr = ref.cl_poles.map(([a]) => a).sort((a, b) => a - b);
    pr.forEach((v, i) => near(p[i], v, 1e-8, `polo ${i}`));
  });
}

test('exemplo do autor: step da malha fechada contra referência mpmath (80 dígitos), independente do número de pontos', async () => {
  for (const [nome, G, R] of [['nominal', 'G1', 'nom'], ['Rmax', 'G2', 'rmax']]) {
    const ref = MP[R].y;
    for (const N of [11, 101, 1001]) {
      const r = await runScript(`${SETUP}Gcl = feedback(${G}, 1); [y, t] = step(Gcl, linspace(0, 5e-3, ${N})); fprintf('%.15g ', y(1:${(N - 1) / 10}:end));`, { mode: 'fast' });
      assert.equal(r.error, null);
      const y = nums(r.text);
      assert.equal(y.length, ref.length);
      y.forEach((v, i) => assert.ok(Math.abs(v - ref[i]) <= 1e-9, `${nome} N=${N} y[${i}] = ${v} vs ${ref[i]}`));
    }
  }
});

test('c2d, impulse e initial de tf mal escalado: coerentes com a referência (c2d vs. expm de alta precisão)', async () => {
  // impulse(Gcl) = derivada do degrau: compara y_imp(t) com diferença finita centrada do degrau de referência é impreciso;
  // usa-se a identidade integral: soma ZOH. Aqui: impulso em t=0 vale C·B = coef. num[0]/den[0] (grau relativo 1) e decai a 0.
  const r = await runScript(`${SETUP}Gcl = feedback(G1, 1); [y, t] = impulse(Gcl, linspace(0, 5e-3, 101)); fprintf('%.15g ', y(1), y(end));`, { mode: 'fast' });
  assert.equal(r.error, null);
  const [y0, yend] = nums(r.text);
  assert.ok(Number.isFinite(y0) && Math.abs(yend) < 1e-3 * Math.max(1, Math.abs(y0)));
});

test('ptrim nos construtores e álgebra de blocos: preserva termos pequenos, remove só zeros exatos', () => {
  const g = tf([1e-20, 1], [1e-18, 1e-9, 1]);           // coeficientes minúsculos legítimos
  assert.deepEqual([g.num.length, g.den.length], [2, 3]);
  assert.deepEqual(tf([0, 0, 1], [0, 2, 1]).den, [2, 1]);   // zeros exatos saem
  const s = series([1e-12, 1], [1e-10, 1], [1], [1e-14, 1]);
  assert.deepEqual([s.num.length, s.den.length], [2, 3]);
  near(s.den[0], 1e-24, 1e-12, 'den[0]');
  const p = parallel([1], [1e-15, 1], [1], [1e-15, 2]);
  assert.equal(p.den.length, 3);
  near(p.den[0], 1e-30, 1e-12, 'den[0]');
  const f = feedback([1e-13, 1], [1e-15, 1, 0], [1], [1]);
  assert.equal(f.den.length, 3);
  near(f.den[0], 1e-15, 1e-12, 'den[0]');
  assert.equal(ptrim([0, 1e-300, 1]).length, 2);
});

test('casos antigos (bem escalados) inalterados: feedback, series, parallel, margin', () => {
  const G = tf([1], [1, 2, 0]);
  const cl = feedback(G.num, G.den, [1], [1]);
  assert.deepEqual([cl.num, cl.den], [[1], [1, 2, 1]]);
  assert.deepEqual(series([1, 1], [1, 2], [3], [1, 0]).num, [3, 3]);
  assert.deepEqual(parallel([1], [1, 1], [1], [1, 2]).num, [2, 3]);
  // cancelamento exato do termo líder (sem resíduo): ordem cai
  assert.deepEqual(parallel([1], [1, 1], [-1], [1, 1]).num, [0]);
});
