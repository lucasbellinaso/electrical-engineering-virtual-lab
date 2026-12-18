// Testes de assets/js/core/spectrum.js. As referências são independentes do módulo: DFT ingênua O(N²)
// escrita aqui, fórmulas fechadas (senoide, onda quadrada, onda triangular, série de Fourier) e
// propriedades que não dependem da implementação (ex.: DC separado, Nyquist sem dobrar).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as SP from '../assets/js/core/spectrum.js';

const TWO_PI = 2 * Math.PI;

/** Erro absoluto máximo entre dois vetores de mesmo tamanho. */
const maxAbsDiff = (a, b) => {
  assert.equal(a.length, b.length, 'tamanhos diferentes');
  let m = 0;
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i]));
  return m;
};

/** Vetor uniforme t_i = i/fs, i = 0..n-1 (tempo sem reamostragem). */
const grid = (n, fs) => Array.from({ length: n }, (_, i) => i / fs);

/**
 * DFT ingênua independente: F_k = Σ x_n e^{-j2πkn/N}, sem FFT. Devolve a amplitude de um lado
 * com a convenção documentada: A_0 = |F_0|/N, A_k = 2|F_k|/N, e o bin de Nyquist (N par) sem dobrar.
 * `x` já deve estar sem média quando a referência for com detrend.
 */
function naiveAmplitude(x) {
  const N = x.length;
  const half = Math.floor(N / 2);
  const A = [];
  for (let k = 0; k <= half; k++) {
    let re = 0; let im = 0;
    for (let n = 0; n < N; n++) {
      const ang = (TWO_PI * k * n) / N;
      re += x[n] * Math.cos(ang);
      im -= x[n] * Math.sin(ang);
    }
    const mag = Math.hypot(re, im) / N;
    A.push(k === 0 || (N % 2 === 0 && k === half) ? mag : 2 * mag);
  }
  return A;
}

/** Sinal determinístico, sem simetria especial, para comparar a FFT com a DFT ingênua. */
const pseudo = (n) => Array.from({ length: n }, (_, i) => Math.sin(0.37 * i + 0.11) + 0.5 * Math.cos(1.9 * i * i * 0.01) - 0.25 * (i % 7));

// ---------------------------------------------------------------------------------------------
// amplitudeSpectrum
// ---------------------------------------------------------------------------------------------

test('amplitudeSpectrum: senoide em bin exato (retangular) dá pico = A com erro < 1e-12', () => {
  // N = 64, fs = 64 Hz: bin k = 5 cai exatamente em 5 Hz. Sem vazamento, o pico é A.
  // Tolerância 1e-12: erro de arredondamento da FFT para N = 64 (várias ordens abaixo).
  const N = 64; const fs = 64; const A0 = 2.5; const k0 = 5;
  const x = grid(N, fs).map((t) => A0 * Math.sin(TWO_PI * k0 * t));
  const s = SP.amplitudeSpectrum(x, fs, { detrend: false });
  assert.equal(s.f.length, N / 2 + 1);
  assert.equal(s.f[k0], k0);
  assert.ok(Math.abs(s.A[k0] - A0) < 1e-12, `pico ${s.A[k0]}`);
  // Nos demais bins o espectro de uma senoide em bin exato é zero (mesma tolerância).
  for (let k = 0; k < s.A.length; k++) if (k !== k0) assert.ok(s.A[k] < 1e-12, `bin ${k}: ${s.A[k]}`);
});

test('amplitudeSpectrum: DC + senoide com detrend false dá A[0] = DC e pico = A', () => {
  // Sem remoção de média, A_0 = |F_0|/N = média do sinal. Tolerância 1e-12 (exata a menos de arredondamento).
  const N = 128; const fs = 128; const DC = 3; const A0 = 1.5;
  const x = grid(N, fs).map((t) => DC + A0 * Math.cos(TWO_PI * 8 * t));
  const s = SP.amplitudeSpectrum(x, fs, { detrend: false });
  assert.ok(Math.abs(s.A[0] - DC) < 1e-12, `A0 ${s.A[0]}`);
  assert.ok(Math.abs(s.A[8] - A0) < 1e-12, `A8 ${s.A[8]}`);
  assert.ok(Math.abs(s.dc - DC) < 1e-12);
});

test('amplitudeSpectrum: com detrend (padrão) o DC sai de A[0] e vai para dc', () => {
  const N = 128; const fs = 128; const DC = -2; const A0 = 0.75;
  const x = grid(N, fs).map((t) => DC + A0 * Math.sin(TWO_PI * 8 * t));
  const s = SP.amplitudeSpectrum(x, fs);
  assert.ok(Math.abs(s.dc - DC) < 1e-12, `dc ${s.dc}`);
  assert.ok(s.A[0] < 1e-12, `A0 ${s.A[0]} deveria ser ~0 com detrend`);
  assert.ok(Math.abs(s.A[8] - A0) < 1e-12, `pico ${s.A[8]}`);
});

test('amplitudeSpectrum: janela Hann com senoide fora do bin tem pico dentro de 2% de A (offset de 0,1 bin)', () => {
  // f = 20,1 Hz com fs = N = 256 (df = 1 Hz) fica 0,1 bin acima do bin 20. A janela Hann tem perda de
  // escalonamento (scalloping) de ~0,6% nessa posição (medido: 0,9936), dentro de 2%.
  const N = 256; const fs = 256; const A0 = 1;
  const x = grid(N, fs).map((t) => A0 * Math.sin(TWO_PI * 20.1 * t));
  const s = SP.amplitudeSpectrum(x, fs, { window: 'hann', detrend: false });
  const peak = Math.max(...s.A);
  assert.ok(Math.abs(peak - A0) / A0 < 0.02, `pico ${peak}`);
});

test('amplitudeSpectrum: Hann no pior caso de escalonamento (0,5 bin) perde ~15%, como o esperado da janela', () => {
  // Fora do bin, a Hann perde amplitude por escalonamento (scalloping): no meio do bin a perda é de
  // ~1,42 dB (fator ~0,85, valor assintótico conhecido da Hann). O valor medido com N = 256 é 0,8488.
  // Tolerância 1% relativa, porque o fator depende de N finito. O teste documenta o limite da janela:
  // a implementação não compensa o escalonamento, e isso é esperado.
  const N = 256; const fs = 256; const A0 = 1;
  const x = grid(N, fs).map((t) => A0 * Math.sin(TWO_PI * 20.5 * t));
  const s = SP.amplitudeSpectrum(x, fs, { window: 'hann', detrend: false });
  const peak = Math.max(...s.A);
  assert.ok(Math.abs(peak - 0.849) / 0.849 < 0.01, `pico ${peak}`);
});

test('amplitudeSpectrum: zero padding (nfft > N) mantém a amplitude', () => {
  // Normalização por N (não por nfft). N = 64 e nfft = 512: o bin de 5 Hz vira o bin 5·512/64 = 40.
  // Tolerância 1e-12 (senoide em bin exato de N; zeros não alteram a soma).
  const N = 64; const fs = 64; const A0 = 1.25; const k0 = 5;
  const x = grid(N, fs).map((t) => A0 * Math.sin(TWO_PI * k0 * t));
  const s = SP.amplitudeSpectrum(x, fs, { nfft: 512, detrend: false });
  assert.equal(s.nfft, 512);
  assert.equal(s.f.length, 512 / 2 + 1);
  assert.ok(Math.abs(s.f[40] - k0) < 1e-12);
  assert.ok(Math.abs(s.A[40] - A0) < 1e-12, `pico ${s.A[40]}`);
});

test('amplitudeSpectrum: comparação com DFT ingênua para N = 64 (potência de 2) e N = 50 (Bluestein)', () => {
  // Referência: DFT O(N²) escrita no teste, com a mesma convenção de amplitude. Tolerância 1e-9:
  // erro de arredondamento acumulado de N termos com |x| ≤ ~2 e a FFT de Bluestein para N = 50.
  for (const N of [64, 50]) {
    const x = pseudo(N);
    const mean = x.reduce((a, b) => a + b, 0) / N;
    const ref = naiveAmplitude(x.map((v) => v - mean));
    const s = SP.amplitudeSpectrum(x, N, { detrend: true });
    assert.equal(s.A.length, ref.length, `N=${N}`);
    const err = maxAbsDiff(s.A, ref);
    assert.ok(err < 1e-9, `N=${N}: erro máximo ${err}`);
    assert.ok(Math.abs(s.dc - mean) < 1e-12);
  }
});

test('amplitudeSpectrum: bin de Nyquist não é dobrado', () => {
  // x_n = A·(-1)^n é uma senoide no bin de Nyquist (N par). F_{N/2} = A·N, logo A_{N/2} = A (não 2A).
  const N = 64; const A0 = 0.8;
  const x = Array.from({ length: N }, (_, n) => A0 * (n % 2 === 0 ? 1 : -1));
  const s = SP.amplitudeSpectrum(x, N, { detrend: false });
  assert.ok(Math.abs(s.A[N / 2] - A0) < 1e-12, `Nyquist ${s.A[N / 2]}`);
  // Para N ímpar não há bin de Nyquist: o último bin (k = (N-1)/2) é dobrado como os demais.
  const M = 63;
  const y = Array.from({ length: M }, (_, n) => Math.cos((TWO_PI * 31 * n) / M)); // bin 31 de 63
  const sy = SP.amplitudeSpectrum(y, M, { detrend: false });
  assert.ok(Math.abs(sy.A[31] - 1) < 1e-12, `bin 31 de N=63: ${sy.A[31]}`);
});

test('amplitudeSpectrum: entradas inválidas (nfft < N, janela desconhecida, fs inválido, N < 2)', () => {
  const x = pseudo(16);
  assert.throws(() => SP.amplitudeSpectrum(x, 1, { nfft: 8 }), RangeError);
  assert.throws(() => SP.amplitudeSpectrum(x, 1, { window: 'kaiser' }), RangeError);
  assert.throws(() => SP.amplitudeSpectrum(x, 0), RangeError);
  assert.throws(() => SP.amplitudeSpectrum(x, NaN), RangeError);
  assert.throws(() => SP.amplitudeSpectrum([1], 1), RangeError);
});

// ---------------------------------------------------------------------------------------------
// resampleUniform / isUniform
// ---------------------------------------------------------------------------------------------

test('isUniform e resampleUniform: grade uniforme não é reamostrada', () => {
  const t = grid(100, 1000);
  assert.equal(SP.isUniform(t), true);
  const x = t.map((v) => Math.sin(TWO_PI * 50 * v));
  const r = SP.resampleUniform(t, x);
  assert.equal(r.resampled, false);
  assert.equal(r.capped, false);
  assert.equal(r.x.length, 100);
  assert.ok(Math.abs(r.fs - 1000) < 1e-9, `fs ${r.fs}`);
  assert.equal(maxAbsDiff(r.x, x), 0);
});

test('resampleUniform: grade não uniforme gera resampled = true e preserva a amplitude (1%)', () => {
  // Grade irregular com jitter determinístico ~±20% do passo nominal (1 ms). Senoide em bin exato
  // da grade reamostrada: a DFT retangular mede o pico sem vazamento. Tolerância 1% (pedida):
  // a interpolação linear em passo de ~1 ms para uma senoide de 50 Hz tem erro relativo ~ (ω·dt)²/8 ≈ 1e-4.
  const n = 400;
  const t = Array.from({ length: n }, (_, i) => i * 1e-3 + 2e-4 * Math.sin(i * 1.7));
  assert.equal(SP.isUniform(t), false);
  // Descobre a grade reamostrada (depende só de t) e escolhe f = k·fs/M, bin exato dela.
  const probe = SP.resampleUniform(t, new Array(n).fill(0));
  assert.equal(probe.resampled, true);
  const M = probe.x.length;
  const k = 50 * M / probe.fs; // ~ bin de 50 Hz
  const kBin = Math.round(k);
  const f = (kBin * probe.fs) / M;
  const A0 = 1.3;
  const x = t.map((v) => A0 * Math.sin(TWO_PI * f * v));
  const r = SP.resampleUniform(t, x);
  assert.equal(r.resampled, true);
  assert.equal(r.capped, false);
  const s = SP.amplitudeSpectrum(r.x, r.fs, { detrend: false });
  const peak = Math.max(...s.A);
  assert.ok(Math.abs(peak - A0) / A0 < 0.01, `pico ${peak} vs ${A0}`);
  assert.ok(Math.abs(s.f[kBin] - f) < 1e-9);
});

test('resampleUniform: teto maxPoints define capped = true e limita o número de pontos', () => {
  const n = 200;
  const t = Array.from({ length: n }, (_, i) => i * 1e-3 + 2e-4 * Math.sin(i * 1.7));
  const x = t.map((v) => v);
  const r = SP.resampleUniform(t, x, { maxPoints: 50 });
  assert.equal(r.resampled, true);
  assert.equal(r.capped, true);
  assert.equal(r.x.length, 50);
  assert.ok(Math.abs(r.dt - (t[n - 1] - t[0]) / 49) < 1e-15);
  // Sem teto restritivo, o mesmo sinal não é limitado.
  const free = SP.resampleUniform(t, x);
  assert.equal(free.capped, false);
  assert.ok(free.x.length > 50);
});

// ---------------------------------------------------------------------------------------------
// harmonics + thdPercent
// ---------------------------------------------------------------------------------------------

test('harmonics e thdPercent: 50 Hz + 3º harmônico (0,3) sobre 4 períodos dá A1, A3 exatos e THD = 10%', () => {
  // A fundamental é 3 para que THD = 100·0,3/3 = 10%. (Com A1 = 1, a THD seria 30%.)
  // Grade uniforme de 200 pontos por período; a soma coerente sobre períodos inteiros não tem
  // vazamento. Tolerância 1e-9 (pedida): só arredondamento, pois a grade contém os pontos exatos.
  const f1 = 50; const A1 = 3; const A3 = 0.3; const ppp = 200; const periods = 4;
  const n = ppp * periods + 1; // inclui t = 4T (mesmo valor que t = 0)
  const t = Array.from({ length: n }, (_, i) => (i * 1 / (f1 * ppp)));
  const x = t.map((v) => A1 * Math.sin(TWO_PI * f1 * v) + A3 * Math.sin(TWO_PI * 3 * f1 * v));
  const h = SP.harmonics(t, x, f1, 5);
  assert.ok(Math.abs(h.A[0] - A1) < 1e-9, `A1 ${h.A[0]}`);
  assert.ok(Math.abs(h.A[2] - A3) < 1e-9, `A3 ${h.A[2]}`);
  for (const k of [1, 3, 4]) assert.ok(h.A[k] < 1e-9, `A${k + 1} ${h.A[k]}`);
  assert.ok(Math.abs(SP.thdPercent(h.A) - 10) < 1e-7, `THD ${SP.thdPercent(h.A)}`);
  assert.equal(h.periods, 4);
  assert.equal(h.resampled, false);
});

/** Onda quadrada ±1 de frequência f1, amostrada em pontos médios (sem cair na descontinuidade). */
function squareWave(f1, ppp, periods) {
  const n = ppp * periods;
  const t = Array.from({ length: n }, (_, i) => (i + 0.5) / (f1 * ppp));
  const x = t.map((v) => (Math.sin(TWO_PI * f1 * v) >= 0 ? 1 : -1));
  return { t, x };
}

test('harmonics: onda quadrada ±1 tem A_k = 4/(πk) (ímpar), ~0 (par), e THD com N = 9 igual à fórmula fechada', () => {
  // Série de Fourier: b_k = 4/(πk) para k ímpar, 0 para k par. Amostragem em pontos médios com 2000
  // pontos por período: o erro medido nos ímpares é ≤ 3,3e-5 relativo (aliasing e a fase exata do
  // meio-ponto), então a tolerância é 1e-4 relativa. Pares: medido ~1e-17; tolerância 1e-9 absoluta.
  const f1 = 50; const { t, x } = squareWave(f1, 2000, 4);
  const h = SP.harmonics(t, x, f1, 9);
  for (let k = 1; k <= 9; k++) {
    const v = h.A[k - 1];
    if (k % 2 === 1) {
      const ref = (4 / (Math.PI * k));
      assert.ok(Math.abs(v - ref) / ref < 1e-4, `A${k} ${v} vs ${ref}`);
    } else {
      assert.ok(v < 1e-9, `A${k} (par) ${v}`);
    }
  }
  // THD = 100·sqrt(Σ_{k=3,5,7,9} (A_k/A_1)²) com A_k/A_1 = 1/k: fórmula fechada independente.
  // Medido: erro relativo 1e-5; tolerância 1e-4 pelo mesmo motivo acima.
  const closed = 100 * Math.sqrt(1 / 9 + 1 / 25 + 1 / 49 + 1 / 81);
  const thd = SP.thdPercent(h.A);
  assert.ok(Math.abs(thd - closed) / closed < 1e-4, `THD ${thd} vs ${closed}`);
});

test('harmonics: grade não uniforme (tempo irregular, amostrando uma senoide) dá A1 dentro de 0,5%', () => {
  // Grade com jitter de até ±20% do passo (dt ≈ 0,1 ms para 50 Hz). A interpolação linear antes da
  // soma coerente tem erro relativo ~ (ω·dt)²/8 ≈ 1e-4; a tolerância de 0,5% pedida é folgada por isso.
  const f1 = 50; const A1 = 2; const dt = 1e-4;
  const n = 4 * 200 * 5 + 1; // ~ 4 períodos com folga
  const t = Array.from({ length: n }, (_, i) => i * dt + 2e-5 * Math.sin(i * 2.3));
  assert.equal(SP.isUniform(t), false);
  const x = t.map((v) => A1 * Math.sin(TWO_PI * f1 * v));
  const h = SP.harmonics(t, x, f1, 3);
  assert.equal(h.resampled, true);
  assert.ok(Math.abs(h.A[0] - A1) / A1 < 0.005, `A1 ${h.A[0]}`);
});

test('harmonics: entradas inválidas (nh fora de 1..200, f1 ≤ 0, períodos demais)', () => {
  const f1 = 50; const { t, x } = squareWave(f1, 200, 4);
  assert.throws(() => SP.harmonics(t, x, f1, 0), RangeError);
  assert.throws(() => SP.harmonics(t, x, f1, 201), RangeError);
  assert.throws(() => SP.harmonics(t, x, f1, 2.5), RangeError);
  assert.throws(() => SP.harmonics(t, x, 0, 3), RangeError);
  assert.throws(() => SP.harmonics(t, x, -50, 3), RangeError);
  assert.throws(() => SP.harmonics(t, x, f1, 3, { periods: 5 }), RangeError); // só 4 disponíveis
});

// ---------------------------------------------------------------------------------------------
// windowMeasures
// ---------------------------------------------------------------------------------------------

test('windowMeasures: senoide A·sin em período inteiro dá rms = A/√2 e média 0', () => {
  // Tolerância 1e-5: a integração é trapezoidal exata para o sinal linear por partes; o erro vem de
  // representar a senoide por cordas, ~ (ω·dt)²/12 com 1000 pontos por período (≈ 3e-6).
  const f = 50; const A = 2.2; const n = 1001;
  const t = Array.from({ length: n }, (_, i) => i / (1000 * f)); // 1000 pontos por período, t = 0..T
  const x = t.map((v) => A * Math.sin(TWO_PI * f * v));
  const m = SP.windowMeasures(t, x);
  assert.ok(Math.abs(m.rms - A / Math.SQRT2) < 1e-5, `rms ${m.rms}`);
  assert.ok(Math.abs(m.mean) < 1e-6, `média ${m.mean}`);
  assert.ok(Math.abs(m.max - A) < 1e-5 && Math.abs(m.min + A) < 1e-5);
});

test('windowMeasures: onda quadrada ±A dá rms = A', () => {
  // Tolerância 1e-3 relativa: a borda de cada salto é uma rampa de um passo de amostragem (1/2000
  // do período), que contribui com erro ~ dt/T por borda. Com 2000 pontos por período fica em ~1e-3.
  const A = 1.7; const f = 50; const ppp = 2000; const n = ppp + 1;
  const t = Array.from({ length: n }, (_, i) => i / (ppp * f));
  const x = t.map((v) => (Math.sin(TWO_PI * f * v + 1e-9) >= 0 ? A : -A));
  const m = SP.windowMeasures(t, x);
  assert.ok(Math.abs(m.rms - A) / A < 1e-3, `rms ${m.rms}`);
});

test('windowMeasures: triangular ±A dá rms = A/√3 (vértices em pontos da grade: exato)', () => {
  // Com os vértices (0, T/4, T/2, 3T/4) sobre pontos da grade, a função é linear por partes e a
  // integração do módulo é exata; tolerância 1e-9 (só arredondamento).
  const A = 2; const f = 50; const ppp = 400; const n = ppp + 1;
  const t = Array.from({ length: n }, (_, i) => i / (ppp * f));
  const x = t.map((v) => {
    const p = (v * f) % 1; // fase em [0, 1)
    const q = p < 0 ? p + 1 : p;
    const tri = q < 0.25 ? 4 * q : q < 0.75 ? 2 - 4 * q : 4 * q - 4;
    return A * tri;
  });
  const m = SP.windowMeasures(t, x);
  assert.ok(Math.abs(m.rms - A / Math.sqrt(3)) < 1e-9, `rms ${m.rms}`);
  assert.ok(Math.abs(m.mean) < 1e-9);
});

test('windowMeasures: DC dá rms = |DC|', () => {
  const t = grid(50, 100);
  const x = t.map(() => -2.5);
  const m = SP.windowMeasures(t, x);
  assert.ok(Math.abs(m.rms - 2.5) < 1e-12);
  assert.ok(Math.abs(m.mean + 2.5) < 1e-12);
  assert.ok(Math.abs(m.pp) < 1e-12);
});

test('windowMeasures: opção f restringe a períodos inteiros; equivale à janela explícita', () => {
  // Grade de 0 a 0,093 s (4,65 períodos de 50 Hz). Com f = 50 a janela vira os 4 períodos completos
  // que terminam em tend: [0,013; 0,093]. Comparada com essa janela explícita, a diferença deve ser
  // de arredondamento (1e-12). Frações de período deixariam média não nula (teste de contraste).
  // dt = 2e-5 (1000 pontos por período): erro trapezoidal ~ (2π/1000)²/12 ≈ 3e-6 no rms (medido 2,3e-6).
  const f = 50; const A = 1; const dt = 2e-5;
  const n = Math.round(0.093 / dt) + 1;
  const t = Array.from({ length: n }, (_, i) => i * dt);
  const x = t.map((v) => A * Math.sin(TWO_PI * f * v));
  const byF = SP.windowMeasures(t, x, { f });
  assert.ok(Math.abs(byF.t0 - 0.013) < 1e-12 && Math.abs(byF.t1 - 0.093) < 1e-12, `${byF.t0} ${byF.t1}`);
  const explicit = SP.windowMeasures(t, x, { tstart: 0.013, tend: 0.093 });
  assert.ok(Math.abs(byF.rms - explicit.rms) < 1e-12);
  assert.ok(Math.abs(byF.mean) < 1e-6, `média em períodos inteiros ${byF.mean}`);
  assert.ok(Math.abs(byF.rms - A / Math.SQRT2) < 1e-5);
  // Janela sem período inteiro: a média não é nula (contraste).
  const frac = SP.windowMeasures(t, x, { tstart: 0, tend: 0.093 });
  assert.ok(Math.abs(frac.mean) > 1e-3, `contraste: média ${frac.mean}`);
});

test('windowMeasures: passo variável dá o mesmo resultado que passo uniforme (tol 1e-3)', () => {
  // Mesma senoide de 50 Hz em duas grades: uniforme e com jitter de até ±20% do passo. A integral
  // trapezoidal é exata para o sinal linear por partes; a diferença vem de cordas em passos diferentes,
  // da ordem de (ω·dt)²/12 ≈ 1e-5 para dt = 0,2 ms. Tolerância 1e-3 (pedida) é folgada por isso.
  const f = 50; const A = 1.5; const dt = 2e-4; const n = 401; // 4 períodos
  const tu = Array.from({ length: n }, (_, i) => i * dt);
  const tv = tu.map((v, i) => (i === 0 || i === n - 1 ? v : v + 4e-5 * Math.sin(i * 2.9)));
  const fu = (v) => A * Math.sin(TWO_PI * f * v) + 0.2;
  const m1 = SP.windowMeasures(tu, tu.map(fu));
  const m2 = SP.windowMeasures(tv, tv.map(fu));
  assert.ok(Math.abs(m1.rms - m2.rms) < 1e-3, `rms ${m1.rms} vs ${m2.rms}`);
  assert.ok(Math.abs(m1.mean - m2.mean) < 1e-3, `média ${m1.mean} vs ${m2.mean}`);
  assert.ok(Math.abs(m1.pp - m2.pp) < 1e-3);
});

// ---------------------------------------------------------------------------------------------
// signalFrequency
// ---------------------------------------------------------------------------------------------

test('signalFrequency: método zerocross acha 60 Hz com erro < 0,1%', () => {
  // Grade de 1000 Hz, 1000 pontos (0,999 s, ~60 períodos). Cruzamentos interpolados linearmente; a
  // estimativa é (último - primeiro)/(n - 1) entre cruzamentos. Medido: erro relativo ~1,6e-5, bem
  // abaixo de 0,1% (o erro de interpolação linear do cruzamento é ~(ω·dt)²/8 ≈ 2e-4 no pior caso).
  const f = 60; const t = Array.from({ length: 1000 }, (_, i) => i / 1000);
  const x = t.map((v) => 2 * Math.sin(TWO_PI * f * v + 0.3));
  const r = SP.signalFrequency(t, x);
  assert.ok(Math.abs(r.f - f) / f < 1e-3, `f ${r.f}`);
  assert.ok(Math.abs(r.T - 1 / f) / (1 / f) < 1e-3);
  assert.ok(r.crossings >= 2);
});

test('signalFrequency: método fft acha 60 Hz com erro < 0,1%', () => {
  // Grade de 1000 Hz com 1000 pontos: df = 1 Hz e 60 Hz cai exatamente em um bin. A janela Hann
  // mais a interpolação parabólica do pico fica dentro de 0,1%.
  const f = 60; const t = Array.from({ length: 1000 }, (_, i) => i / 1000);
  const x = t.map((v) => 2 * Math.sin(TWO_PI * f * v + 0.3));
  const r = SP.signalFrequency(t, x, { method: 'fft' });
  assert.ok(Math.abs(r.f - f) / f < 1e-3, `f ${r.f}`);
});

test('signalFrequency: sinal constante dá NaN', () => {
  const t = grid(100, 100);
  const x = t.map(() => 4);
  assert.ok(Number.isNaN(SP.signalFrequency(t, x).f));
  assert.ok(Number.isNaN(SP.signalFrequency(t, x, { method: 'fft' }).f));
});

test('signalFrequency: método desconhecido lança RangeError', () => {
  const t = grid(10, 10); const x = t.map((v) => Math.sin(v));
  assert.throws(() => SP.signalFrequency(t, x, { method: 'autocorr' }), RangeError);
});

// ---------------------------------------------------------------------------------------------
// periodWindow / erros de validação
// ---------------------------------------------------------------------------------------------

test('periodWindow: sem periods usa o maior número inteiro de períodos que cabe', () => {
  const t = grid(1000, 1000); // 0 .. 0,999 s
  const w = SP.periodWindow(t, 50, {});
  assert.equal(w.periods, 49); // floor(0,999 × 50) = 49
  assert.ok(Math.abs(w.end - 0.999) < 1e-12);
  assert.ok(Math.abs(w.start - (0.999 - 49 / 50)) < 1e-12);
});

test('erros de validação do sinal: tamanhos, t não crescente, NaN, Infinity, janela vazia, janela desconhecida', () => {
  assert.throws(() => SP.checkSignal([0, 1, 2], [0, 1]), RangeError, 'tamanhos diferentes');
  assert.throws(() => SP.checkSignal([0, 2, 1], [0, 1, 2]), RangeError, 't não crescente');
  assert.throws(() => SP.checkSignal([0, 1, 1], [0, 1, 2]), RangeError, 't com repetição');
  assert.throws(() => SP.checkSignal([0, NaN, 2], [0, 1, 2]), RangeError, 'NaN em t');
  assert.throws(() => SP.checkSignal([0, 1, 2], [0, Infinity, 2]), RangeError, 'Inf em x');
  assert.throws(() => SP.checkSignal([0], [0]), RangeError, 'uma amostra');
  assert.throws(() => SP.checkSignal(null, [0, 1]), TypeError, 't nulo');
  assert.throws(() => SP.windowMeasures([0, 1, 2], [0, 1, 2], { tstart: 1, tend: 1 }), RangeError, 'janela vazia');
  assert.throws(() => SP.sliceWindow([0, 1, 2], [0, 1, 2], 2, 1), RangeError, 'tstart > tend');
  assert.throws(() => SP.sliceWindow([0, 1, 2], [0, 1, 2], 0.5, 0.7), RangeError, 'menos de 2 amostras');
  assert.throws(() => SP.windowMeasures([0, 1, 2], [0, 1, 2], { tstart: NaN }), RangeError, 'tstart NaN');
});

test('erros de validação em spectrum: nfft < N já coberto; janela desconhecida; f1 e períodos', () => {
  assert.throws(() => SP.windowOf('kaiser', 8), RangeError);
  assert.throws(() => SP.periodWindow([0, 0.1, 0.2], 0), RangeError);
  assert.throws(() => SP.periodWindow([0, 0.1, 0.2], 50, { periods: 0 }), RangeError);
  assert.throws(() => SP.periodWindow([0, 0.1, 0.2], 50, { periods: 1.5 }), RangeError);
});

// ---- etapa 0 das medidas elétricas: janela padrão, fase, escala eficaz/pico e TDD ----
import * as SPX from '../assets/js/core/spectrum.js';
import * as PMX from '../assets/js/core/power-measure.js';

test('measurementWindow: 200 ms = 10 ciclos em 50 Hz e 12 em 60 Hz; 10 ciclos em 400 Hz', () => {
  assert.deepEqual(SPX.measurementWindow(50), { cycles: 10, seconds: 0.2, integer: true });
  assert.equal(SPX.measurementWindow(60).cycles, 12);
  assert.ok(Math.abs(SPX.measurementWindow(60).seconds - 0.2) < 1e-12);
  assert.equal(SPX.measurementWindow(400).cycles, 10);
  assert.equal(SPX.measurementWindow(400, { seconds: 0.2 }).integer, true);
  assert.equal(SPX.measurementWindow(59.7, { seconds: 0.2 }).integer, false);
  assert.throws(() => SPX.measurementWindow(0), RangeError);
  assert.throws(() => SPX.measurementWindow(50, { cycles: 2, seconds: 0.1 }), RangeError);
});

test('harmonicSpectrum: mag eficaz/pico, fase em graus relativa à fundamental, TDD', () => {
  const f = 60; const N = 24000; const t = []; const x = [];
  for (let k = 0; k <= N; k++) { const tt = (k * 0.2) / N; t.push(tt); x.push(2 + 10 * Math.cos(2 * Math.PI * f * tt + 0.3) + 3 * Math.cos(2 * Math.PI * 3 * f * tt + 1.0)); }
  const r = SPX.harmonicSpectrum(t, x, f, { hmax: 5 });
  assert.equal(r.mag.length, 6); assert.equal(r.fase.length, 6);
  assert.ok(Math.abs(r.mag[0] - 2) < 1e-6);
  assert.ok(Math.abs(r.mag[1] - 10 / Math.SQRT2) < 1e-4);
  assert.ok(Math.abs(r.mag[3] - 3 / Math.SQRT2) < 1e-4);
  assert.equal(r.fase[1], 0);
  assert.ok(Math.abs(r.fase[3] - ((1.0 - 3 * 0.3) * 180) / Math.PI) < 1e-2);
  assert.ok(Math.abs(SPX.harmonicSpectrum(t, x, f, { hmax: 5, scale: 'peak' }).mag[1] - 10) < 1e-4);
  assert.ok(Math.abs(r.thd - 30) < 1e-3);
  assert.ok(Math.abs(SPX.tddPercent(r.mag.slice(1), 20) - (100 * (3 / Math.SQRT2)) / 20) < 1e-3);
  assert.throws(() => SPX.tddPercent(r.mag.slice(1), 0), RangeError);
  assert.throws(() => SPX.harmonicSpectrum(t, x, 59.7, { seconds: 0.2 }), RangeError);
});

test('powerSeries: janela parcial final descartada e simulação curta só avisa', () => {
  const t = []; const v = []; const i = [];
  for (let k = 0; k <= 5000; k++) { const tt = k * 1e-4; t.push(tt); v.push(100 * Math.sin(2 * Math.PI * 50 * tt)); i.push(5 * Math.sin(2 * Math.PI * 50 * tt)); }
  const s = PMX.powerSeries(t, v, i, { f1: 50 });
  assert.equal(s.results.length, 2);
  assert.ok(Math.abs(s.results[0].P - 250) < 0.1);
  const short = PMX.powerSeries(t.slice(0, 1000), v.slice(0, 1000), i.slice(0, 1000), { f1: 50 });
  assert.equal(short.results.length, 0);
  assert.equal(short.warnings[0].code, 'shortSimulation');
  const dc = PMX.powerMeasures(t, v.map(() => 10), i.map(() => 2), { mode: 'dc' });
  assert.ok(Math.abs(dc.P - 20) < 1e-12 && dc.Q === 0);
});
