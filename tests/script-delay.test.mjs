// Atraso de transporte no EEVL Scripts (etapa 1, SISO): construção, aritmética, resposta em frequência,
// margens, respostas no tempo, discretização e Padé, contra fórmulas fechadas.
// Referências analíticas (sem Octave): G(s) = e^{−sτ}/(s + 1) e L(s) = K·e^{−sτ}/s.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runScript } from './helpers/run-script.mjs';
import * as TR from '../assets/js/core/timeresp.js';
import * as A from '../assets/js/core/analysis.js';
import { c2dModel, d2cModel, d2dModel } from '../assets/js/core/discretization.js';
import { pade } from '../assets/js/core/control.js';

const R2D = 180 / Math.PI;
const re = (v) => (typeof v === 'number' ? [v] : typeof v === 'boolean' ? [Number(v)] : Array.from(v.re));
const im = (v) => (typeof v === 'number' ? [0] : v.im ? Array.from(v.im) : new Array(v.re.length).fill(0));
const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`);
const nearArr = (a, b, tol, msg = '') => { assert.equal(a.length, b.length, `${msg} (comprimento)`); a.forEach((x, i) => near(x, b[i], tol, `${msg}[${i}]`)); };
async function run(code, mode = 'debug') {
  const r = await runScript(code, { mode });
  assert.ok(r.ok, `${JSON.stringify(r.error)}\n${code}`);
  return r;
}
async function fails(code, codeErr) {
  const r = await runScript(code);
  assert.equal(r.ok, false, code);
  assert.equal(r.error.code, codeErr, `${code}: ${r.error.message}`);
}

test('construção: InputDelay, exp(-T*s), propriedades, exibição e validação', async () => {
  const r = await run(`s = tf('s');
G1 = tf(1, [1 1], 'InputDelay', 0.5); G2 = exp(-0.5*s)/(s + 1); G3 = zpk([], -1, 1, 'IODelay', 0.2, 'OutputDelay', 0.3);
G4 = ss(-1, 1, 1, 0, 'inputdelay', 0.5); Gd = tf(1, [1 -0.5], 0.1, 'InputDelay', 3);
d1 = G1.InputDelay; d2 = G2.InputDelay; d3 = G3.InputDelay; d4 = G4.InputDelay; dd = Gd.InputDelay; od = G1.OutputDelay;
igual = G1 == G2; difere = G1 == tf(1, [1 1]);
G1`);
  const e = r.env;
  for (const k of ['d1', 'd2', 'd3', 'd4']) near(re(e[k])[0], 0.5, 1e-15, k);
  assert.equal(re(e.dd)[0], 3);
  assert.equal(re(e.od)[0], 0);
  assert.equal(re(e.igual)[0], 1);
  assert.equal(re(e.difere)[0], 0);
  assert.match(r.text, /Atraso de entrada: 0\.5 segundos/);
  await fails("G = tf(1, [1 1], 0.1, 'InputDelay', 0.5)", 'sysDelayInvalid');   // discreto: amostras inteiras
  await fails("G = tf(1, [1 1], 'InputDelay', -1)", 'sysDelayInvalid');
  await fails("G = ss([0 1; -2 -3], [0 0; 1 1], eye(2), 0, 'InputDelay', 0.1)", 'sysDelayNotSupported');   // MIMO
  await fails("s = tf('s'); G = exp(s)", 'sysExpDelay');
  await fails("s = tf('s'); G = exp(s^2)", 'sysExpDelay');
  await fails("G = tf(1, [1 1], 'Foo', 1)", 'badArgument');
});

test('aritmética: série soma atrasos; paralelo só com atrasos iguais; feedback e inversa dão erro', async () => {
  const r = await run(`s = tf('s'); G = exp(-0.5*s)/(s + 1); H = exp(-0.2*s)*2;
a = (G*H).InputDelay; b = (G^3).InputDelay; c = (G + G).InputDelay; d = minreal(G).InputDelay; e = (-G).InputDelay;
f = ss(G).InputDelay; g = zpk(G).InputDelay; Gp = G + G; num = Gp.num;`);
  near(re(r.env.a)[0], 0.7, 1e-15, 'série');
  near(re(r.env.b)[0], 1.5, 1e-15, 'potência');
  for (const k of ['c', 'd', 'e', 'f', 'g']) near(re(r.env[k])[0], 0.5, 1e-15, k);
  await fails("s = tf('s'); G = exp(-0.5*s)/(s + 1); T = feedback(G, 1)", 'sysDelayCombine');
  // discreto: o atraso de d amostras é incorporado exatamente (z^{−d}) em feedback e em paralelo
  const dz = await run(`Gd = tf(0.1, [1 -0.9], 0.1, 'InputDelay', 2); C = tf([2 -1.8], [1 -1], 0.1); T = feedback(C*Gd, 1); n = T.num; d = T.den; P = Gd + 1; pd = P.den;`);
  nearArr(re(dz.env.n), [0.2, -0.18], 1e-14, 'num'); nearArr(re(dz.env.d), [1, -1.9, 0.9, 0.2, -0.18], 1e-14, 'den');
  nearArr(re(dz.env.pd), [1, -0.9, 0, 0], 1e-15, 'paralelo');
  await fails("s = tf('s'); G = exp(-0.5*s)/(s + 1); T = G + 1", 'sysDelayCombine');
  await fails("s = tf('s'); G = exp(-0.5*s)/(s + 1); T = 1/G", 'sysDelayNotSupported');
  await fails("s = tf('s'); G = exp(-0.5*s)/(s + 1); r = rlocus(G)", 'sysDelayNotSupported');
  await fails("s = tf('s'); G = ss(exp(-0.5*s)/(s + 1)); K = lqr(G, 1, 1)", 'sysDelayNotSupported');
});

test('resposta em frequência exata: freqresp, bode, nichols, nyquist e evalfr', async () => {
  const tau = 0.5, w = [0.1, 1, 3, 10, 40];
  const r = await run(`s = tf('s'); G = exp(-${tau}*s)/(s + 1); w = [${w.join(' ')}];
H = freqresp(G, w); [m, ph] = bode(G, w); [mn, phn] = nichols(G, w); [nr, ni] = nyquist(G, w); v = evalfr(G, 0.3 + 2i); v0 = evalfr(G, 0.7);
Gd = tf(0.1, [1 -0.9], 0.1, 'InputDelay', 4); Hd = freqresp(Gd, [1 5 20]); Hr = freqresp(tf(0.1, [1 -0.9 0 0 0 0], 0.1), [1 5 20]);`);
  const e = r.env;
  const ref = w.map((x) => { const d = 1 + x * x, gr = 1 / d, gi = -x / d, c = Math.cos(x * tau), sn = Math.sin(x * tau); return [gr * c + gi * sn, gi * c - gr * sn]; });
  nearArr(re(e.H), ref.map((z) => z[0]), 1e-12, 'Re H'); nearArr(im(e.H), ref.map((z) => z[1]), 1e-12, 'Im H');
  nearArr(re(e.m), w.map((x) => 1 / Math.hypot(1, x)), 1e-12, '|G|');
  nearArr(re(e.ph), w.map((x) => -Math.atan(x) * R2D - x * tau * R2D), 1e-10, 'fase contínua sem desembrulhar');
  nearArr(re(e.phn), re(e.ph), 0, 'nichols = bode');
  nearArr(re(e.nr), ref.map((z) => z[0]), 1e-12, 'nyquist re'); nearArr(re(e.ni), ref.map((z) => z[1]), 1e-12, 'nyquist im');
  // evalfr: e^{−sτ}/(s + 1) em s = 0,3 + 2j e em s = 0,7 (real)
  const sr = 0.3, si = 2, mg = Math.exp(-sr * tau), er = mg * Math.cos(si * tau), ei = -mg * Math.sin(si * tau);
  const dr = 1 + sr, den = dr * dr + si * si, gr = dr / den, gi = -si / den;
  near(re(e.v)[0], gr * er - gi * ei, 1e-12, 'evalfr re'); near(im(e.v)[0], gr * ei + gi * er, 1e-12, 'evalfr im');
  near(re(e.v0)[0], Math.exp(-0.7 * tau) / 1.7, 1e-14, 'evalfr real');
  // discreto: atraso de 4 amostras ≡ z^{−4}
  nearArr(re(e.Hd), re(e.Hr), 1e-12, 'discreto re'); nearArr(im(e.Hd), im(e.Hr), 1e-12, 'discreto im');
});

test('margin exato com atraso: L = K·e^{−sτ}/s', async () => {
  for (const [K, tau] of [[1, 0.5], [2, 0.1], [0.5, 1], [3, 0.02]]) {
    const r = await run(`s = tf('s'); L = ${K}*exp(-${tau}*s)/s; [Gm, Pm, Wcg, Wcp] = margin(L);`);
    const wcg = Math.PI / (2 * tau);
    near(re(r.env.Gm)[0], wcg / K, 1e-9, 'Gm');
    near(re(r.env.Pm)[0], 90 - K * tau * R2D, 1e-9, 'Pm');
    near(re(r.env.Wcg)[0], wcg, 1e-9, 'Wcg');
    near(re(r.env.Wcp)[0], K, 1e-9, 'Wcp');
  }
  // discreto: igual ao sistema com o atraso absorvido no denominador
  const m1 = A.margin({ num: [0.4], den: [1, -1], dt: 0.1, inputDelay: 2 });
  const m2 = A.margin({ num: [0.4], den: [1, -1, 0, 0], dt: 0.1 });
  for (const k of ['gm', 'pm', 'wcg', 'wcp']) near(m1[k], m2[k], 1e-9, k);
});

test('respostas no tempo exatas com atraso fracionário: step, impulse, lsim (core e EEVL Scripts)', async () => {
  const tau = 0.375, h = 0.01, t = Array.from({ length: 301 }, (_, k) => k * h);
  const sys = { A: [[-1]], B: [[1]], C: [[1]], D: [[0]], inputDelay: tau };
  const st = TR.step(sys, t), im0 = TR.impulse(sys, t);
  t.forEach((x, k) => {
    near(st.y[k], x < tau ? 0 : 1 - Math.exp(-(x - tau)), 1e-13, `step t=${x}`);
    near(im0.y[k], x < tau ? 0 : Math.exp(-(x - tau)), 1e-13, `impulse t=${x}`);
  });
  // lsim com entrada ZOH qualquer: referência = sistema sem atraso numa grade 8 vezes mais fina (τ múltiplo do passo fino),
  // com a entrada mantida e deslocada; a discretização ZOH é exata nas duas.
  const u = t.map((x) => Math.sign(Math.sin(7 * x)) + 0.3 * Math.cos(3 * x));
  const ls = TR.lsim(sys, u, t);
  const hf = h / 8, tf = Array.from({ length: 300 * 8 + 1 }, (_, k) => k * hf), shift = Math.round(tau / hf);
  const uf = tf.map((_, k) => { const j = Math.floor((k - shift) / 8 + 1e-9); return k - shift < 0 ? 0 : u[Math.min(j, u.length - 1)]; });
  const ref = TR.lsim({ ...sys, inputDelay: 0 }, uf, tf);
  t.forEach((_, k) => near(ls.y[k], ref.y[8 * k], 1e-12, `lsim k=${k}`));
  // termo direto D com atraso
  const sd = TR.step({ A: [[-2]], B: [[1]], C: [[1]], D: [[3]], inputDelay: 0.3 }, t);
  assert.equal(sd.y[29], 0); near(sd.y[30], 3, 1e-15, 'D no instante do atraso');
  // EEVL Scripts: step com Tfinal e ganho estático com atraso
  const r = await run(`G = tf(1, [1 1], 'InputDelay', ${tau}); [y, ty] = step(G, 3); K = tf(2, 1, 'InputDelay', 0.5); [yk, tk] = step(K, 1);`);
  re(r.env.ty).forEach((x, k) => near(re(r.env.y)[k], x < tau ? 0 : 1 - Math.exp(-(x - tau)), 1e-12, `Scripts step t=${x}`));
  re(r.env.tk).forEach((x, k) => assert.equal(re(r.env.yk)[k], x < 0.5 - 1e-12 ? 0 : 2, `ganho estático t=${x}`));
  // discreto: atraso inteiro desloca as amostras
  const dz = TR.step({ A: [[0.5]], B: [[1]], C: [[1]], D: [[0]], dt: 0.1, inputDelay: 3 }, Array.from({ length: 8 }, (_, k) => k * 0.1));
  assert.deepEqual(dz.y, [0, 0, 0, 0, 1, 1.5, 1.75, 1.875]);
});

test('c2d com atraso fracionário (ZOH modificado) é exato nas amostras; d2c e d2d preservam o atraso', async () => {
  const tau = 0.37, Ts = 0.1;
  const gd = c2dModel({ num: [2], den: [1, 3, 2], inputDelay: tau }, Ts);
  assert.equal(gd.inputDelay, 3);
  const exact = (x) => (x < tau ? 0 : 1 - 2 * Math.exp(-(x - tau)) + Math.exp(-2 * (x - tau)));
  const r = await run(`G = tf(2, [1 3 2], 'InputDelay', ${tau}); Gd = c2d(G, ${Ts}); [y, t] = step(Gd, 4); d = Gd.InputDelay;
Gi = c2d(tf(1, [1 1], 'InputDelay', 0.3), 0.1, 'tustin'); di = Gi.InputDelay;
Gz = c2d(tf(1, [1 1], 'InputDelay', 0.3), 0.1); Gc = d2c(Gz); dc = Gc.InputDelay; dcn = max(abs([Gc.num - 1, Gc.den - [1 1]]));`);
  re(r.env.t).forEach((x, k) => near(re(r.env.y)[k], exact(x), 1e-12, `c2d t=${x}`));
  assert.equal(re(r.env.d)[0], 3);
  assert.equal(re(r.env.di)[0], 3);
  near(re(r.env.dc)[0], 0.3, 1e-12, 'd2c: 3 amostras → 0,3 s');
  assert.ok(re(r.env.dcn)[0] < 1e-12, 'd2c recupera a parte racional');
  await fails("G = c2d(tf(1, [1 1], 'InputDelay', 0.35), 0.1, 'tustin')", 'badArgument');
  near(d2cModel({ num: [1], den: [1, -0.5], dt: 0.1, inputDelay: 3 }).inputDelay, 0.3, 1e-12, 'd2c core');
  assert.equal(d2dModel({ num: [1], den: [1, -0.5], dt: 0.1, inputDelay: 3 }, 0.05).inputDelay, 6);
});

test('pade: coeficientes do core e substituição do atraso do sistema', async () => {
  const r = await run(`[nm, dn] = pade(0.5, 3); G = tf(1, [1 1], 'InputDelay', 0.5); Gp = pade(G, 3); P = tf(nm, dn);
Gref = tf(1, [1 1])*P; dif = max(abs([Gp.num - Gref.num, Gp.den - Gref.den])); dp = Gp.InputDelay; G0 = pade(tf(1, [1 1]), 2);
T = feedback(Gp, 1); pT = pole(T);`);
  const p = pade(0.5, 3);
  nearArr(re(r.env.nm), p.num, 1e-15, 'num'); nearArr(re(r.env.dn), p.den, 1e-15, 'den');
  assert.equal(re(r.env.dif)[0], 0);
  assert.equal(re(r.env.dp)[0], 0);
  assert.equal(re(r.env.pT).length, 4);
});

test('Run e Fast Run dão o mesmo resultado com atraso', async () => {
  const code = `s = tf('s'); G = 2*exp(-0.3*s)/(s^2 + s + 1); [Gm, Pm] = margin(G); [y, t] = step(G); Gd = c2d(G, 0.1); [yd, td] = step(Gd, 5);`;
  const a = await run(code, 'debug'), b = await run(code, 'fast');
  for (const k of ['Gm', 'Pm', 'y', 't', 'yd', 'td']) assert.deepEqual(re(a.env[k]), re(b.env[k]), k);
});
