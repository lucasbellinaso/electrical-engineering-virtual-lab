// Atrasos internos (LFT) no núcleo: interconexões, resposta em frequência exata, Padé e simulação.
// Referências: fórmulas fechadas (H = G/(1+G) com e^{−sτ}) e soluções analíticas pelo método dos passos.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../assets/js/core/delay-lft.js';
import { ss2tf } from '../assets/js/core/control.js';

const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`);
const cdiv = (a, b) => { const m = b.re ** 2 + b.im ** 2; return { re: (a.re * b.re + a.im * b.im) / m, im: (a.im * b.re - a.re * b.im) / m }; };
const cmul = (a, b) => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
const ex = (s, t) => ({ re: Math.exp(-s.re * t) * Math.cos(s.im * t), im: -Math.exp(-s.re * t) * Math.sin(s.im * t) });
const grid = (h, tf) => Array.from({ length: Math.round(tf / h) + 1 }, (_, i) => i * h);

const integ = (tau) => D.fromIODelay({ A: [[0]], B: [[1]], C: [[1]], D: 0 }, tau);          // e^{−sτ}/s
const lag = (a, tau) => D.fromIODelay({ A: [[-a]], B: [[1]], C: [[1]], D: 0 }, tau);         // e^{−sτ}/(s + a)
const gain = (k) => D.fromIODelay({ A: [], B: [], C: [[]], D: k }, 0);

test('resposta em frequência exata: feedback, série e paralelo contra fórmulas fechadas', () => {
  const G = lag(1, 0.4), H = lag(3, 0.25);
  const Gf = (s) => cmul(ex(s, 0.4), cdiv({ re: 1, im: 0 }, { re: s.re + 1, im: s.im }));
  const Hf = (s) => cmul(ex(s, 0.25), cdiv({ re: 1, im: 0 }, { re: s.re + 3, im: s.im }));
  for (const w of [0.01, 0.3, 1, 4.7, 20]) {
    const s = { re: 0, im: w }, g = Gf(s), h = Hf(s);
    const cases = [
      [D.feedback(G, H, -1), cdiv(g, { re: 1 + g.re * h.re - g.im * h.im, im: g.re * h.im + g.im * h.re })],
      [D.feedback(G, H, +1), cdiv(g, { re: 1 - (g.re * h.re - g.im * h.im), im: -(g.re * h.im + g.im * h.re) })],
      [D.series(G, H), cmul(g, h)],
      [D.parallel(G, H, -1), { re: g.re - h.re, im: g.im - h.im }],
    ];
    for (const [L, ref] of cases) { const v = D.evaluate(L, s); near(v.re, ref.re, 1e-12, `re w=${w}`); near(v.im, ref.im, 1e-12, `im w=${w}`); }
  }
});

test('laço algébrico: D11 do ramo direto e do retorno', () => {
  const T = D.feedback(gain(2), gain(0.5), -1);   // 2/(1 + 1) = 1
  near(D.evaluate(T, { re: 0, im: 1 }).re, 1, 1e-14);
  assert.throws(() => D.feedback(gain(2), gain(0.5), +1), /ill-posed/);
});

test('degrau de feedback(e^{−s}/s, 1): solução exata pelo método dos passos em [0, 3]', () => {
  const t = grid(0.01, 3), r = D.simulate(D.feedback(integ(1), gain(1), -1), t.map(() => 1), t);
  const y = (x) => (x < 1 ? 0 : x < 2 ? x - 1 : (x - 1) - (x - 2) ** 2 / 2);
  t.forEach((x, i) => near(r.y[i], y(x), 1e-12, `t=${x}`));
});

test('atraso de entrada não múltiplo do passo: e^{−0.7s}/(s+1)', () => {
  const t = grid(0.01, 3), r = D.simulate(lag(1, 0.7), t.map(() => 1), t);
  t.forEach((x, i) => near(r.y[i], x < 0.7 - 1e-12 ? 0 : 1 - Math.exp(-(x - 0.7)), 1e-12, `t=${x}`));
});

test('dois atrasos diferentes na malha: convergência de 2ª ordem para a referência de passo fino', () => {
  const T = D.feedback(lag(1, 0.3), lag(2, 0.17), -1);
  const ref = D.simulate(T, grid(0.0005, 6).map(() => 1), grid(0.0005, 6));
  const at = (h) => { const t = grid(h, 6), r = D.simulate(T, t.map(() => 1), t); return Math.max(...t.map((x, i) => Math.abs(r.y[i] - ref.y[Math.round(x / 0.0005)]))); };
  const e1 = at(0.02), e2 = at(0.01);
  assert.ok(e2 < 1e-3 && e1 / e2 > 3, `erros ${e1}, ${e2}`);
  near(ref.y.at(-1), D.dcgain(T), 2e-3, 'valor final');
  near(D.dcgain(T), 1 / (1 + 0.5), 1e-12, 'ganho DC');
});

test('Padé converge para a resposta exata e mantém o ganho DC', () => {
  const T = D.feedback(lag(1, 0.5), gain(1), -1);
  const P = D.pade(T, 6), tf = ss2tf(P.A, P.B, P.C, P.D[0][0]);
  const ev = (p, s) => p.reduce((acc, c) => ({ re: acc.re * s.re - acc.im * s.im + c, im: acc.re * s.im + acc.im * s.re }), { re: 0, im: 0 });
  for (const w of [0, 0.5, 2]) {
    const s = { re: 0, im: w }, v = cdiv(ev(tf.num, s), ev(tf.den, s)), e = D.evaluate(T, s);
    near(v.re, e.re, 1e-6, `re w=${w}`); near(v.im, e.im, 1e-6, `im w=${w}`);
  }
});

test('dados inválidos', () => {
  assert.throws(() => D.series(lag(1, 0.2), { ...lag(1, 0.3), tau: [-1] }), RangeError);
});
