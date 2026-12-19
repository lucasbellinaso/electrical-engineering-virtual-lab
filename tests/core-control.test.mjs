import test from 'node:test';
import assert from 'node:assert/strict';
import {siso as sisoVm} from './helpers/siso-reference.mjs';
// Objetos e arrays criados no vm têm outro realm; copia para o realm atual antes de comparar.
const plain = (v) => Array.isArray(v) ? Array.from(v, plain) : (v !== null && typeof v === 'object') ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)])) : v;
const wrap = (r) => typeof r === 'function' ? (...a) => plain(r(...a)) : plain(r);
const siso = Object.fromEntries(Object.entries(sisoVm).map(([k, f]) => [k, (...args) => wrap(f(...args))]));
import * as C from '../assets/js/core/control.js';
import { nearAbs as near } from './helpers/harness.mjs';

const R2D = 180 / Math.PI;
const nearArr = (a, b, tol) => {
  assert.equal(a.length, b.length, `comprimento ${a.length} vs ${b.length}`);
  a.forEach((v, i) => near(v, b[i], tol, `[${i}]`));
};
// Remove zeros líderes (relativos) e normaliza pelo coeficiente líder do denominador.
const strip = (p) => { const mx = Math.max(...p.map(Math.abs)); let i = 0; while (i < p.length - 1 && Math.abs(p[i]) <= 1e-12 * mx) i++; return p.slice(i); };
const normTF = (n, d) => ({ num: strip(n).map(v => v / d[0]), den: strip(d).map(v => v / d[0]) });

const plants = [
  {num: [1, 2], den: [1, 3, 2]},
  {num: [2, 0, 1], den: [1, 4, 5, 6]},
  {num: [3], den: [2, 1, 4]},
];
const frCases = [
  {name: 'contínuo com atraso', z: [[-2, 0]], p: [[-1, 0], [-3, 0]], k: 5, disc: false, Ts: undefined, delay: 0.1},
  {name: 'discreto', z: [[0.5, 0.5], [0.5, -0.5]], p: [[0.8, 0]], k: -0.3, disc: true, Ts: 0.1, delay: 0},
  {name: 'pólos complexos', z: [], p: [[-1, 2], [-1, -2]], k: 2, disc: false, Ts: undefined, delay: 0},
];
const W = [0.01, 0.3, 1, 3, 10, 50];

/* ---------- 1. regressão exata contra o original ---------- */
test('tf2ss idêntico ao original', () => {
  for (const p of plants) assert.deepEqual(C.tf2ss(p.num, p.den), siso.tf2ss(p.num, p.den));
});

// c2d passou a balancear A antes do expm (fix-step): deixa de ser idêntico bit a bit ao original e passa a
// coincidir a ~1e-13 (diferença de arredondamento, bem condicionados); o caso mal escalado está em core-step-scaling.
const proxC2d = (a, b) => {
  for (const k of ['Ad', 'Bd']) a[k].forEach((row, i) => row.forEach((v, j) => assert.ok(Math.abs(v - b[k][i][j]) <= 1e-13 * Math.max(1, Math.abs(b[k][i][j])), `${k}[${i}][${j}] ${v} vs ${b[k][i][j]}`)));
};
test('c2d coincide com o original (tolerância 1e-13, balanceamento)', () => {
  for (const p of plants) {
    const ss = siso.tf2ss(p.num, p.den);
    for (const dt of [0.01, 0.1, 0.5]) proxC2d(C.c2d(ss.A, ss.B, dt), siso.c2d(ss.A, ss.B, dt));
  }
  const A = [[0, 1], [-2, -3]], B = [[0], [1]];
  proxC2d(C.c2d(A, B, 0.2), siso.c2d(A, B, 0.2));
});

test('pade idêntico ao original', () => {
  for (const T of [0.05, 0.5, 2]) for (const N of [1, 2, 3, 4]) assert.deepEqual(C.pade(T, N), siso.pade(T, N));
});

// makeFR torna a fase contínua onde o atan2 do original saltava 2π (raízes no semiplano direito
// com Im > 0; no discreto, à direita do ponto do círculo na mesma altura). A magnitude é idêntica;
// a fase difere do original por múltiplos inteiros de 360°, e só depois de um cruzamento.
test('makeFR: magnitude idêntica e fase igual ao original a menos de múltiplos de 360°', () => {
  for (const c of frCases) {
    const ref = siso.makeFR(c.z, c.p, c.k, c.disc, c.Ts, c.delay);
    const got = C.makeFR(c.z, c.p, c.k, c.disc, c.Ts, c.delay);
    for (const w of W) {
      const a = got(w), b = ref(w), turns = (a.ph - b.ph) / 360;
      assert.equal(a.db, b.db, `${c.name} w=${w}`);
      assert.ok(Math.abs(turns - Math.round(turns)) < 1e-9, `${c.name} w=${w}: ${a.ph} vs ${b.ph}`);
      // Sem raízes que provoquem salto antes de w, o resultado é idêntico ao original.
      if (c.name !== 'discreto' || w * c.Ts < Math.PI - Math.asin(0.5)) assert.deepEqual(a, b, `${c.name} w=${w}`);
    }
  }
});

test('makeFR: fase contínua com zeros e polos no semiplano direito e fora do círculo unitário', () => {
  const cases = [
    {z: [[1, 2], [1, -2]], p: [[-1, 0], [-2, 0], [-3, 0]], disc: false, w: [1e-2, 1e2]},
    {z: [[0.5, 3], [0.5, -3]], p: [[2, 1], [2, -1], [-1, 0]], disc: false, w: [1e-2, 1e2]},
    {z: [[1.2, 0.6], [1.2, -0.6]], p: [[0.5, 0.5], [0.5, -0.5], [0.9, 0]], disc: true, Ts: 0.1, w: [1e-2, 0.9999 * Math.PI / 0.1]},
    {z: [[0.3, 0.9], [0.3, -0.9]], p: [[1.5, 0.4], [1.5, -0.4], [0.2, 0]], disc: true, Ts: 0.05, w: [1e-2, 0.9999 * Math.PI / 0.05]},
  ];
  for (const c of cases) {
    const fr = C.makeFR(c.z, c.p, 1, c.disc, c.Ts);
    const n = 20000, ws = Array.from({length: n}, (_, i) => c.w[0] * Math.pow(c.w[1] / c.w[0], i / (n - 1)));
    let prev = fr(ws[0]).ph;
    for (const w of ws.slice(1)) { const ph = fr(w).ph; assert.ok(Math.abs(ph - prev) < 20, `salto de ${ph - prev}° em w=${w}`); prev = ph; }
    // A fase continua sendo o ângulo de L(jω) (ou L(e^{jωTs})), a menos de 360°.
    for (const w of [ws[100], ws[9000], ws[19000]]) {
      const x = c.disc ? [Math.cos(w * c.Ts), Math.sin(w * c.Ts)] : [0, w];
      let ang = 0;
      for (const z of c.z) ang += Math.atan2(x[1] - z[1], x[0] - z[0]);
      for (const p of c.p) ang -= Math.atan2(x[1] - p[1], x[0] - p[0]);
      const turns = (fr(w).ph - ang * R2D) / 360;
      assert.ok(Math.abs(turns - Math.round(turns)) < 1e-9, `w=${w}`);
    }
  }
});

test('margins: zero complexo no semiplano direito não gera cruzamento de fase espúrio', () => {
  // L = 20(s² − 2s + 5)/((s+1)(s+2)(s+3)): o original apontava cruzamento em ω = 2 (salto do zero 1 ± 2j).
  // Cruzamento real: Im L = 0 e Re L < 0 em ω ≈ 1,6255; margem de ganho = −20·log10|L|.
  const z = [[1, 2], [1, -2]], p = [[-1, 0], [-2, 0], [-3, 0]];
  const m = C.margins(C.makeFR(z, p, 20, false), 1e-3, 1e3);
  const L = (w) => { let re = 20, im = 0; const mul = (a, b, inv) => { const d = inv ? a * a + b * b : 1; const [x, y] = inv ? [a / d, -b / d] : [a, b]; [re, im] = [re * x - im * y, re * y + im * x]; };
    for (const r of z) mul(-r[0], w - r[1], false); for (const r of p) mul(-r[0], w - r[1], true); return [re, im]; };
  const v = L(m.gm.w);
  near(v[1], 0, 1e-9 * Math.hypot(...v));
  assert.ok(v[0] < 0);
  near(m.gm.gm, -20 * Math.log10(Math.hypot(...v)), 1e-9);
  assert.ok(Math.abs(m.gm.w - 2) > 0.1, `cruzamento em ${m.gm.w}`);
});

test('margins idêntico ao original (contínuo e discreto)', () => {
  const cases = [
    {z: [], p: [[0, 0], [-1, 0]], k: 1, disc: false, Ts: undefined, w: [1e-3, 1e3]},
    {z: [], p: [[0, 0], [-1, 0], [-2, 0]], k: 10, disc: false, Ts: undefined, w: [1e-3, 1e3]},
    {z: [], p: [[0.9, 0], [0.5, 0]], k: 0.2, disc: true, Ts: 0.1, w: [1e-2, 30]},
  ];
  for (const c of cases) {
    const got = C.margins(C.makeFR(c.z, c.p, c.k, c.disc, c.Ts), c.w[0], c.w[1]);
    const ref = siso.margins(siso.makeFR(c.z, c.p, c.k, c.disc, c.Ts), c.w[0], c.w[1]);
    assert.deepEqual(got, ref);
  }
});

/* ---------- 2. analíticos ---------- */
test('c2d de integrador: Ad = 1, Bd = dt', () => {
  const dt = 0.1;
  const {Ad, Bd} = C.c2d([[0]], [[1]], dt);
  near(Ad[0][0], 1, 1e-12);
  near(Bd[0][0], dt, 1e-12);
});

test('c2d de A=-1: Ad = e^{-dt}, Bd = 1 - e^{-dt}', () => {
  const dt = 0.3, e = Math.exp(-dt);
  const {Ad, Bd} = C.c2d([[-1]], [[1]], dt);
  near(Ad[0][0], e, 1e-12);
  near(Bd[0][0], 1 - e, 1e-12);
});

test('pade(T,1) = [-T/2, 1] / [T/2, 1]', () => {
  const T = 0.8;
  const {num, den} = C.pade(T, 1);
  nearArr(num, [-T / 2, 1], 1e-12);
  nearArr(den, [T / 2, 1], 1e-12);
});

test('pade é todo-passa: |P(jw)| = 1', () => {
  const {num, den} = C.pade(0.7, 3);
  for (const w of [0.1, 1, 7, 100]) {
    const [re, im] = C.evalTF(num, den, [0, w]);
    near(Math.hypot(re, im), 1, 1e-12, `w=${w}`);
  }
});

test('fase de pade(T,3) ≈ -wT para wT pequeno', () => {
  const T = 0.02, w = 0.5;
  const {num, den} = C.pade(T, 3);
  const [re, im] = C.evalTF(num, den, [0, w]);
  near(Math.atan2(im, re) * R2D, -w * T * R2D, 1e-6);
});

test('makeFR de 1/(s+1) em w=1: -3.0103 dB e -45 graus', () => {
  const fr = C.makeFR([], [[-1, 0]], 1, false, undefined, 0);
  const r = fr(1);
  near(r.db, -3.0103, 1e-4);
  near(r.ph, -45, 1e-9);
});

test('margens de L = 1/(s(s+1)): wc e PM analíticos, GM infinita', () => {
  const fr = C.makeFR([], [[0, 0], [-1, 0]], 1, false, undefined, 0);
  const r = C.margins(fr, 1e-3, 1e3);
  const wcExact = Math.sqrt((Math.sqrt(5) - 1) / 2);
  near(r.pm.w, wcExact, 1e-3, 'wc');
  near(r.pm.pm, 90 - Math.atan(wcExact) * R2D, 1e-3, 'PM');
  assert.equal(r.gm.gm, Infinity);
});

test('ss2tf(tf2ss(n,d)) reproduz n/d normalizado', () => {
  for (const p of plants) {
    const ss = C.tf2ss(p.num, p.den);
    const r = C.ss2tf(ss.A, ss.B, ss.C, ss.D);
    const exp = normTF(p.num, p.den), got = normTF(r.num, r.den);
    nearArr(got.num, exp.num, 1e-9);
    nearArr(got.den, exp.den, 1e-9);
  }
});

test('feedback de 1/(s(s+1)) com H=1 -> num [1], den [1,1,1]', () => {
  assert.deepEqual(C.feedback([1], [1, 1, 0]), {num: [1], den: [1, 1, 1]});
});

test('feedback com sign=+1 (realimentação positiva) de 1/(s+1), H=1 -> 1/s', () => {
  assert.deepEqual(C.feedback([1], [1, 1], [1], [1], 1), {num: [1], den: [1, 0]});
});

test('series, parallel e dcgain em casos simples', () => {
  assert.deepEqual(C.series([1], [1, 1], [2], [1, 2]), {num: [2], den: [1, 3, 2]});
  assert.deepEqual(C.parallel([1], [1, 1], [1], [1, 2]), {num: [2, 3], den: [1, 3, 2]});
  near(C.dcgain([1], [1, 1]), 1, 1e-12);
  near(C.dcgain([2], [1, 3]), 2 / 3, 1e-12);
  assert.equal(C.dcgain([1], [1, 0]), Infinity);
  assert.equal(C.dcgain([-1], [1, 0]), -Infinity);
});

test('evalTF em s=jw coincide com makeFR (módulo e fase)', () => {
  const num = [1, 2], den = [1, 3, 2];
  const fr = C.makeFR([[-2, 0]], [[-1, 0], [-2, 0]], 1, false, undefined, 0);
  for (const w of [0.5, 5, 20]) {
    const [re, im] = C.evalTF(num, den, [0, w]);
    const r = fr(w);
    near(20 * Math.log10(Math.hypot(re, im)), r.db, 1e-9, `db w=${w}`);
    const dph = ((Math.atan2(im, re) * R2D - r.ph) % 360 + 540) % 360 - 180;
    near(dph, 0, 1e-9, `fase w=${w}`);
  }
});

/* ---------- 3. entradas inválidas ---------- */
test('entradas inválidas lançam TypeError/RangeError', () => {
  assert.throws(() => C.tf2ss([1], [0]), RangeError);
  assert.throws(() => C.tf2ss('x', [1, 1]), TypeError);
  assert.throws(() => C.tf2ss([1, 2, 3], [1, 1]), RangeError);
  assert.throws(() => C.c2d([[0]], [[1]], -1), RangeError);
  assert.throws(() => C.c2d([[0, 1]], [[1]], 0.1), RangeError);
  assert.throws(() => C.pade(-1, 2), RangeError);
  assert.throws(() => C.pade(1, 1.5), RangeError);
  assert.throws(() => C.makeFR([], [], 0, false), RangeError);
  assert.throws(() => C.makeFR([], [], 1, true), TypeError);
  assert.throws(() => C.margins(C.makeFR([], [], 1, false), 10, 1), RangeError);
  assert.throws(() => C.ss2tf([[0, 1]], [[1]], [[1, 0]], 0), RangeError);
  assert.throws(() => C.series([1], [0], [1], [1]), RangeError);
  assert.throws(() => C.dcgain([1, 'a'], [1]), TypeError);
  assert.throws(() => C.evalTF([1], [1], 'a'), TypeError);
  assert.throws(() => C.evalTF([1, NaN], [1], [0, 1]), RangeError);
});

test('margins concorda com analysis.margin (avaliação direta de L) em sistemas aleatórios', async () => {
  // Raízes complexas nos dois semiplanos (contínuo) e dentro/fora do círculo unitário (discreto).
  // Antes da correção de continuidade da fase, o método do original divergia em ~64% destes casos.
  const A = await import('../assets/js/core/analysis.js'), Pm = await import('../assets/js/core/polynomial.js');
  let s = 12345; const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  let tot = 0;
  for (let it = 0; it < 300; it++) {
    const disc = it % 2 === 1, Ts = 0.1;
    const mk = (n) => { const r = []; for (let i = 0; i < n; i++) { if (rnd() < 0.5) { const re = (rnd() * 4 - 2) * (disc ? 0.4 : 1), im = rnd() * 3 * (disc ? 0.3 : 1); r.push([disc ? re + 0.3 : re, im], [disc ? re + 0.3 : re, -im]); } else r.push([disc ? rnd() * 2 - 0.8 : rnd() * 6 - 4, 0]); } return r; };
    const z = mk(1 + Math.floor(rnd() * 2)), p = mk(2 + Math.floor(rnd() * 2));
    if (z.length >= p.length) continue;
    const k = (rnd() * 20 + 0.5) * (rnd() < 0.2 ? -1 : 1);
    const num = Pm.pscale(Pm.polyFromRoots(z), k), den = Pm.polyFromRoots(p);
    let a; try { a = A.margin(disc ? {num, den, dt: Ts} : {num, den}); } catch { continue; }
    const m = C.margins(C.makeFR(z, p, k, disc, Ts), 1e-4, disc ? 0.9999 * Math.PI / Ts : 1e4);
    const gmA = Number.isFinite(a.gm) ? 20 * Math.log10(a.gm) : Infinity;
    if (Number.isFinite(gmA)) near(m.gm.gm, gmA, 1e-6 * Math.max(1, Math.abs(gmA)), `gm caso ${it}`); else assert.equal(m.gm.gm, Infinity, `gm caso ${it}`);
    if (Number.isFinite(a.pm)) near(m.pm.pm, a.pm, 1e-6, `pm caso ${it}`); else assert.equal(m.pm.pm, Infinity, `pm caso ${it}`);
    tot++;
  }
  assert.ok(tot > 200, `casos: ${tot}`);
});
