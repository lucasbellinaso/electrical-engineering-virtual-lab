// Conferência cruzada de assets/js/core/power-measure.js e spectrum.js contra implementações INGÊNUAS escritas aqui
// (somas diretas, DFT O(N²), fórmulas à mão). Nada é importado além dos alvos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { powerMeasures, energy } from '../assets/js/core/power-measure.js';
import { harmonicSpectrum, tddPercent } from '../assets/js/core/spectrum.js';

const TAU = 2 * Math.PI;
const SQ = Math.SQRT1_2;
const RAD2DEG = 180 / Math.PI;
const PPC = 20000; // pontos por ciclo (passo fino)
const TOL = 1e-5; // tolerância relativa
const H = 12; // harmônicos do cenário 2

const cyclesOf = (f) => (f === 60 ? 12 : 10); // janela padrão: 200 ms = 10 ciclos em 50 Hz, 12 em 60 Hz
const wrapDeg = (d) => ((((d + 180) % 360) + 360) % 360) - 180;

/** Grade t_k = k·Δt, k = 0…n, n = ciclos·PPC: a última amostra fecha a janela. */
function grid(f, cycles, ppc = PPC) {
  const n = cycles * ppc; const dt = 1 / (f * ppc);
  return { t: Array.from({ length: n + 1 }, (_, k) => k * dt), n };
}

function near(obt, esp, tol = TOL) {
  assert.ok(Math.abs(obt - esp) <= tol * Math.abs(esp) + 1e-9, `obtido ${obt}, esperado ${esp} (tol. relativa ${tol})`);
}

function nearDeg(obt, esp) {
  assert.ok(Math.abs(wrapDeg(obt - esp)) <= TOL * Math.max(1, Math.abs(esp)) + 1e-9, `fase obtida ${obt}°, esperada ${esp}°`);
}

// ---------- Cenário 1: potência ----------
// v = 311 sen(wt) + 20 sen(3wt+0.4) + 8 sen(5wt-0.2); i = 10 sen(wt-0.5) + 4 sen(3wt+0.1) + 2 sen(5wt+0.7) + 1 (DC)
const V_PK = [311, 20, 8]; const V_TH = [0, 0.4, -0.2];
const I_PK = [10, 4, 2]; const I_TH = [-0.5, 0.1, 0.7]; const I_DC = 1;

function cenario1(f) {
  const w = TAU * f; const { t, n } = grid(f, cyclesOf(f));
  const v = t.map((x) => V_PK.reduce((s, a, k) => s + a * Math.sin((2 * k + 1) * w * x + V_TH[k]), 0));
  const i = t.map((x) => I_DC + I_PK.reduce((s, a, k) => s + a * Math.sin((2 * k + 1) * w * x + I_TH[k]), 0));
  return { t, v, i, n };
}

/** Soma ingênua sobre as n amostras de uma janela de ciclos inteiros. */
function somaIngenua(v, i, n) {
  let vi = 0; let vv = 0; let ii = 0;
  for (let k = 0; k < n; k++) { vi += v[k] * i[k]; vv += v[k] * v[k]; ii += i[k] * i[k]; }
  return { P: vi / n, Vrms: Math.sqrt(vv / n), Irms: Math.sqrt(ii / n) };
}

/** Referência à mão, com valores eficazes (V_h = Vpico/√2) e φ_h = θv − θi (senoidal). */
function referencia1() {
  const Vr = V_PK.map((a) => a * SQ); const Ir = I_PK.map((a) => a * SQ);
  const phi = V_TH.map((th, k) => th - I_TH[k]);
  const Vrms = Math.hypot(...Vr); const Irms = Math.sqrt(Ir.reduce((s, x) => s + x * x, 0) + I_DC * I_DC);
  const S = Vrms * Irms;
  let P = 0; let QB = 0;
  for (let k = 0; k < Vr.length; k++) { P += Vr[k] * Ir[k] * Math.cos(phi[k]); QB += Vr[k] * Ir[k] * Math.sin(phi[k]); }
  const V1 = Vr[0]; const I1 = Ir[0]; const S1 = V1 * I1;
  const P1 = S1 * Math.cos(phi[0]); const Q1 = S1 * Math.sin(phi[0]);
  const VH = Math.sqrt(Vrms * Vrms - V1 * V1); const IH = Math.sqrt(Irms * Irms - I1 * I1);
  const PH = P - P1; const SH = VH * IH; const DH = Math.sqrt(SH * SH - PH * PH);
  const DI = V1 * IH; const DV = VH * I1;
  const Ia = P / Vrms; const Iq = Math.sqrt(Irms * Irms - Ia * Ia);
  return { Vrms, Irms, S, P, FP: P / S, QB, N: Math.sqrt(S * S - P * P), DB: Math.sqrt(S * S - P * P - QB * QB),
    S1, P1, Q1, cosphi: Math.cos(phi[0]), phi1: phi[0] * RAD2DEG, VH, IH, SH, PH, DH, DI, DV,
    Ia, Iq, Nf: Vrms * Iq, thdv: (100 * Math.hypot(Vr[1], Vr[2])) / V1, thdi: (100 * Math.hypot(Ir[1], Ir[2])) / I1 };
}

for (const f of [50, 60]) {
  test(`potência cenário 1 a ${f} Hz: P, Vrms e Irms batem com a soma ingênua v·i/N`, () => {
    const { t, v, i, n } = cenario1(f); const s = somaIngenua(v, i, n);
    const r = powerMeasures(t, v, i, { f1: f });
    near(r.P, s.P); near(r.Vrms, s.Vrms); near(r.Irms, s.Irms);
  });

  test(`potência cenário 1 a ${f} Hz: S, FP, N, Q de Budeanu, Q1, cos φ1 e THD batem com a referência à mão`, () => {
    const { t, v, i } = cenario1(f); const R = referencia1();
    const r = powerMeasures(t, v, i, { f1: f });
    near(r.S, R.S); near(r.P, R.P); near(r.FP, R.FP); near(r.N, R.N);
    near(r.S1, R.S1); near(r.P1, R.P1); near(r.Q1, R.Q1); near(r.cosphi, R.cosphi); near(r.phi1, R.phi1);
    near(r.budeanu.Q, R.QB); near(r.budeanu.D, R.DB);
    near(r.thdv, R.thdv); near(r.thdi, R.thdi);
    near(powerMeasures(t, v, i, { f1: f, method: 'budeanu' }).Q, R.QB);
    near(powerMeasures(t, v, i, { f1: f, method: 'fryze' }).Q, R.N);
  });

  test(`IEEE 1459 a ${f} Hz: DI, DV, PH, DH e identidade S² = P1²+Q1²+PH²+DH²+DI²+DV²`, () => {
    const { t, v, i } = cenario1(f); const R = referencia1();
    const r = powerMeasures(t, v, i, { f1: f }); const q = r.ieee1459;
    near(q.VH, R.VH); near(q.IH, R.IH); near(q.SH, R.SH); near(q.PH, R.PH); near(q.DH, R.DH); near(q.DI, R.DI); near(q.DV, R.DV);
    near(r.S * r.S, r.P1 * r.P1 + r.Q1 * r.Q1 + q.PH * q.PH + q.DH * q.DH + q.DI * q.DI + q.DV * q.DV);
    near(r.S * r.S, r.P * r.P + r.N * r.N);
  });

  test(`Fryze a ${f} Hz: Ia, Iq e N = Vrms·Iq batem com a referência`, () => {
    const { t, v, i } = cenario1(f); const R = referencia1();
    const r = powerMeasures(t, v, i, { f1: f });
    near(r.fryze.Ia, R.Ia); near(r.fryze.Iq, R.Iq); near(r.fryze.N, R.Nf); near(R.Nf, R.N);
  });
}

// ---------- Cenário 2: espectro ----------
// x = 3 + 10 sen(wt+0.2) + 4 sen(3wt−0.6) + 2 sen(5wt+1.1) + sen(7wt+0.9)
function cenario2(f, cycles = cyclesOf(f)) {
  const w = TAU * f; const { t, n } = grid(f, cycles);
  const x = t.map((s) => 3 + 10 * Math.sin(w * s + 0.2) + 4 * Math.sin(3 * w * s - 0.6)
    + 2 * Math.sin(5 * w * s + 1.1) + Math.sin(7 * w * s + 0.9));
  return { t, x, n };
}

/** DFT ingênua O(N²) sobre a janela de `cycles` ciclos: harmônico h tem h·cycles bins. c_h, s_h = (1/N)Σx·cos/sen(2πhk/N); A_h = 2|c_h + j s_h|; α_h = atan2(−s_h, c_h) (referência cosseno). */
function naiveSpectrum(xs, Hmax, cycles) {
  const N = xs.length; const c = []; const s = [];
  for (let h = 0; h <= Hmax; h++) {
    let cc = 0; let ss = 0;
    for (let k = 0; k < N; k++) { const a = (TAU * h * cycles * k) / N; cc += xs[k] * Math.cos(a); ss += xs[k] * Math.sin(a); }
    c.push(cc / N); s.push(ss / N);
  }
  const A = [c[0]]; const al = [0];
  for (let h = 1; h <= Hmax; h++) { A.push(2 * Math.hypot(c[h], s[h])); al.push(Math.atan2(-s[h], c[h])); }
  return { dc: c[0], c, s, A, al };
}

for (const f of [50, 60]) {
  test(`espectro a ${f} Hz: mag (rms e peak), DC, fase relativa e re/im batem com a DFT ingênua; largura hmax+1`, () => {
    const { t, x, n } = cenario2(f); const D = naiveSpectrum(x.slice(0, n), H, cyclesOf(f));
    for (const scale of ['peak', 'rms']) {
      const k = scale === 'rms' ? SQ : 1;
      const s = harmonicSpectrum(t, x, f, { hmax: H, scale });
      assert.equal(s.mag.length, H + 1); assert.equal(s.fase.length, H + 1);
      near(s.mag[0], Math.abs(D.dc));
      for (let h = 1; h <= H; h++) near(s.mag[h], D.A[h] * k);
      assert.equal(s.fase[0], 0); assert.ok(Math.abs(s.fase[1]) < 1e-9, `fase da fundamental ${s.fase[1]}`);
      for (let h = 2; h <= H; h++) if (D.A[h] > 1e-6) nearDeg(s.fase[h], wrapDeg((D.al[h] - h * D.al[1]) * RAD2DEG));
    }
    const s = harmonicSpectrum(t, x, f, { hmax: H });
    for (let h = 1; h <= H; h++) { near(s.re[h - 1], 2 * D.c[h]); near(s.im[h - 1], -2 * D.s[h]); }
  });

  test(`espectro a ${f} Hz: THD-F, rms total e rms da fundamental batem com a referência`, () => {
    const { t, x, n } = cenario2(f); const D = naiveSpectrum(x.slice(0, n), H, cyclesOf(f));
    const s = harmonicSpectrum(t, x, f, { hmax: H });
    const thd = (100 * Math.sqrt(D.A.slice(2).reduce((acc, a) => acc + a * a, 0))) / D.A[1];
    near(s.thd, thd); near(s.thd, (100 * Math.sqrt(21)) / 10);
    near(s.rms, Math.sqrt(D.dc * D.dc + D.A.slice(1).reduce((acc, a) => acc + (a * a) / 2, 0)));
    near(s.rms1, D.A[1] * SQ);
  });
}

test('espectro: deslocar o início da janela por ciclos inteiros não muda a fase; Δt muda a fase absoluta em k·ω·Δt', () => {
  const { t, x } = cenario2(50, 20);
  const s0 = harmonicSpectrum(t, x, 50, { hmax: H, tend: 0.2 });
  const s1 = harmonicSpectrum(t, x, 50, { hmax: H, tend: 0.3 }); // início desloca 5 ciclos
  const s2 = harmonicSpectrum(t, x, 50, { hmax: H, tend: 0.35 }); // início desloca 7,5 ciclos (Δt = 0,15 s)
  for (let h = 1; h <= H; h++) {
    if (s0.mag[h] <= 1e-6) continue;
    near(s1.mag[h], s0.mag[h]); nearDeg(s1.fase[h], s0.fase[h]); nearDeg(s2.fase[h], s0.fase[h]);
    nearDeg(s1.phaseAbs[h - 1] * RAD2DEG, s0.phaseAbs[h - 1] * RAD2DEG);
    nearDeg(s2.phaseAbs[h - 1] * RAD2DEG, s0.phaseAbs[h - 1] * RAD2DEG + ((h * TAU * 50 * 0.15) * RAD2DEG));
  }
});

// ---------- TDD ----------
for (const f of [50, 60]) {
  test(`tddPercent a ${f} Hz = THD-F·I1/IL com harmônicos eficazes sem DC`, () => {
    const { t } = grid(f, cyclesOf(f)); const w = TAU * f;
    const x = t.map((s) => 10 * Math.sin(w * s + 0.3) + 4 * Math.sin(3 * w * s) + 2 * Math.sin(5 * w * s - 1));
    const s = harmonicSpectrum(t, x, f, { hmax: 10, scale: 'rms' });
    const IL = 20;
    const ref = (100 * Math.sqrt(10)) / IL; // Σ_{h≥2} Ih² = (4²+2²)/2 = 10, em A eficazes
    near(tddPercent(s.mag.slice(1), IL), ref);
    near(tddPercent(s.mag.slice(1), IL), (s.thd * s.mag[1]) / IL);
    assert.throws(() => tddPercent([1, 1], 0), RangeError);
    assert.throws(() => tddPercent([1, 1], -5), RangeError);
    assert.throws(() => tddPercent([1, 1], NaN), RangeError);
  });
}

// ---------- Energia ----------
test('energia: 100 W por 3600 s dá 100 Wh, 0,1 kWh e 360000 J', () => {
  const t = Array.from({ length: 3601 }, (_, k) => k);
  const v = t.map(() => 10); const i = t.map(() => 10);
  const r = energy(t, v, i, { unit: 'Wh' });
  near(r.final.E, 100); near(r.final.Ep, 100); near(r.final.Em, 0);
  near(energy(t, v, i, { unit: 'kWh' }).final.E, 0.1);
  near(energy(t, v, i, { unit: 'J' }).final.E, 360000);
});

test('energia: E+ e E− com p que muda de sinal batem com integração numérica fina (1 s, 50 Hz)', () => {
  const { t } = grid(50, 50, 2000); const w = TAU * 50;
  const v = t.map((s) => 10 * Math.sin(w * s)); const i = t.map((s) => 2 * Math.sin(w * s) + 1);
  const r = energy(t, v, i, { unit: 'J' });
  // referência: trapézio com passo de 1 µs sobre p(t) = 10 sen·(2 sen + 1), avaliado diretamente
  const M = 1000000; const h = 1 / M;
  const p = (s) => { const y = Math.sin(w * s); return 10 * y * (2 * y + 1); };
  let ep = 0; let em = 0; let pa = p(0);
  for (let k = 1; k <= M; k++) {
    const pb = p(k * h);
    ep += ((Math.max(pa, 0) + Math.max(pb, 0)) / 2) * h;
    em += ((Math.max(-pa, 0) + Math.max(-pb, 0)) / 2) * h;
    pa = pb;
  }
  near(r.final.Ep, ep); near(r.final.Em, em); near(r.final.E, ep - em); near(r.final.E, 10);
});

test('energia: valor final não depende de seconds (0,1; 0,2; 1 s)', () => {
  const { t } = grid(50, 50, 2000); const w = TAU * 50;
  const v = t.map((s) => 10 * Math.sin(w * s)); const i = t.map((s) => 2 * Math.sin(w * s) + 1);
  const ref = energy(t, v, i, { unit: 'J' }).final.E;
  for (const sec of [0.1, 0.2, 1]) {
    const r = energy(t, v, i, { unit: 'J', seconds: sec });
    assert.equal(r.t.length, Math.round(1 / sec));
    near(r.final.E, ref); near(r.E.at(-1), ref);
  }
});

// ---------- Erros ----------
test('erros: tamanhos diferentes, NaN, f1 <= 0 e método desconhecido lançam RangeError/TypeError', () => {
  const t = [0, 1e-3, 2e-3]; const x = [1, 2, 3];
  assert.throws(() => powerMeasures(t, [1, 2], x, { f1: 50 }), RangeError);
  assert.throws(() => powerMeasures(t, [1, NaN, 3], x, { f1: 50 }), RangeError);
  assert.throws(() => powerMeasures(t, x, x, { f1: 0 }), RangeError);
  assert.throws(() => powerMeasures(t, x, x, { f1: -50 }), RangeError);
  assert.throws(() => powerMeasures(t, x, x, { f1: 50, method: 'xyz' }), RangeError);
  assert.throws(() => powerMeasures(undefined, x, x, { f1: 50 }), TypeError);
  assert.throws(() => harmonicSpectrum(t, [1, 2], 50), RangeError);
  assert.throws(() => harmonicSpectrum(t, [1, NaN, 3], 50), RangeError);
  assert.throws(() => harmonicSpectrum(t, x, 0), RangeError);
  assert.throws(() => harmonicSpectrum(t, x, -50), RangeError);
  assert.throws(() => energy(t, x, [1, 2]), RangeError);
  assert.throws(() => energy(t, [1, NaN, 3], x), RangeError);
  assert.throws(() => energy(t, x, x, { unit: 'cal' }), RangeError);
});
