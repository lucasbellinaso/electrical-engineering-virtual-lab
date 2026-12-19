// Atrasos internos no EEVL Scripts (etapa 2, SISO contínuo): feedback e paralelo com atrasos diferentes.
// Referências analíticas: T = G/(1 + G) com G = e^{−s}/s; degrau pelo método dos passos em [0, 3].
import test from 'node:test';
import assert from 'node:assert/strict';
import { runScript } from './helpers/run-script.mjs';

const re = (v) => (typeof v === 'number' ? [v] : Array.from(v.re));
const im = (v) => (typeof v === 'number' ? [0] : v.im ? Array.from(v.im) : new Array(v.re.length).fill(0));
const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`);
async function run(code) { const r = await runScript(code); assert.equal(r.error, null, r.error && r.error.message); return r; }
async function fails(code, errCode) { const r = await runScript(code); assert.ok(r.error, `devia falhar: ${code}`); assert.equal(r.error.code, errCode, r.error.message); }

const PRE = "G = tf(1, [1 0], 'InputDelay', 1); T = feedback(G, 1);";
const Tref = (w) => { const g = { re: -Math.sin(w) / w, im: -Math.cos(w) / w }, d = { re: 1 + g.re, im: g.im }, m = d.re ** 2 + d.im ** 2; return [(g.re * d.re + g.im * d.im) / m, (g.im * d.re - g.re * d.im) / m]; };

test('feedback com atraso: resposta em frequência exata (freqresp, evalfr, bode, nyquist)', async () => {
  const w = [0.1, 0.7, 1.3, 5];
  const e = (await run(`${PRE} w = [${w.join(' ')}]; H = freqresp(T, w); v = evalfr(T, 0.7j); [m, ph] = bode(T, w); [nr, ni] = nyquist(T, w); k = dcgain(T); n = order(T); d = T.InternalDelay;`)).env;
  w.forEach((x, i) => {
    const [a, b] = Tref(x);
    near(re(e.H)[i], a, 1e-12, 'Re'); near(im(e.H)[i], b, 1e-12, 'Im');
    near(re(e.m)[i], Math.hypot(a, b), 1e-12, 'mag'); near(re(e.nr)[i], a, 1e-12, 'nyq');
  });
  near(re(e.v)[0], Tref(0.7)[0], 1e-12, 'evalfr'); near(im(e.v)[0], Tref(0.7)[1], 1e-12, 'evalfr im');
  near(e.k, 1, 1e-6, 'dcgain'); assert.equal(e.n, 1); assert.deepEqual(re(e.d), [1]);
});

test('feedback com atraso: degrau e lsim pelo método dos passos', async () => {
  const e = (await run(`${PRE} t = 0:0.01:3; [y, tt] = step(T, t); y2 = lsim(T, 2*ones(size(t)), t);`)).env;
  const y = re(e.y), t = re(e.tt), y2 = re(e.y2);
  const ref = (x) => (x < 1 ? 0 : x < 2 ? x - 1 : (x - 1) - (x - 2) ** 2 / 2);
  t.forEach((x, i) => { near(y[i], ref(x), 1e-12, `t=${x}`); near(y2[i], 2 * ref(x), 1e-12, `lsim t=${x}`); });
});

test('paralelo com atrasos diferentes, série com sistema de atraso interno e Padé', async () => {
  const e = (await run(`P = tf(1, [1 1], 'InputDelay', 0.3) - tf(2, [1 2], 'InputDelay', 0.1); h = freqresp(P, 2); k = dcgain(P);

${PRE} S = 2*T*tf(1, [1 3]); hs = freqresp(S, 0.7); Tp = pade(T, 8); hp = freqresp(Tp, 0.7); hT = freqresp(T, 0.7);`)).env;
  const g1 = [Math.cos(0.6), -Math.sin(0.6)], f1 = [1 / 5, -2 / 5];
  const g2 = [Math.cos(0.2), -Math.sin(0.2)], f2 = [2 * 2 / 8, -2 * 2 / 8];
  const mul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
  const a = mul(g1, f1), b = mul(g2, f2);
  near(re(e.h)[0], a[0] - b[0], 1e-12, 'paralelo re'); near(im(e.h)[0], a[1] - b[1], 1e-12, 'paralelo im');
  near(e.k, 0, 1e-14, 'dc paralelo');
  const [tr, ti] = Tref(0.7), f3 = mul([2, 0], [3 / 9.49, -0.7 / 9.49]), sref = mul([tr, ti], f3);
  near(re(e.hs)[0], sref[0], 1e-12, 'série re'); near(im(e.hs)[0], sref[1], 1e-12, 'série im');
  near(re(e.hp)[0], re(e.hT)[0], 1e-8, 'padé re'); near(im(e.hp)[0], im(e.hT)[0], 1e-8, 'padé im');
});

test('exibição e funções que ainda não aceitam atrasos internos', async () => {
  const r = await run(`${PRE} T`);
  assert.match(r.text, /atrasos internos: 1 estado\(s\), 1 atraso\(s\) interno\(s\) \[1\] segundos/);
  for (const f of ['pole(T)', 'zero(T)', 'margin(T)', 'c2d(T, 0.1)', 'tf(T)', 'minreal(T)', 'rlocus(T)', 'T.num', '1/T']) {
    await fails(`${PRE} x = ${f};`, 'sysDelayNotSupported');
  }
  await fails(`${PRE} x = lsim(T, ones(1, 3), [0 1 3]);`, 'badArgument');
});
