// Análise espectral e medidas em janela de sinais amostrados (núcleo compartilhado, sem dependência de interface).
// Usado pelas funções fftplot, thd, rms, winstats e sigfreq do EEVL Scripts (script/runtime/fn-analysis.js) e
// reaproveitável pelas medidas elétricas. Módulo ESM puro; erros de validação são RangeError/TypeError.
//
// Convenções (as mesmas do app dft-spectrum, docs/DFT-SPECTRUM.md):
//  - amplitude de um lado: A_0 = |F_0|/N, A_k = 2|F_k|/N (k ≥ 1); no bin de Nyquist (nfft par) A = |F|/N, sem dobrar;
//  - com janela w, divide-se pelo ganho coerente sum(w)/N, e o pico de uma senoide mantém a amplitude correta;
//  - com completamento de zeros (nfft > N) a normalização continua sendo por N, o número de amostras do sinal.
// Tempo não uniforme (saída do Spice, Fast Sim com eventos) é reamostrado por interpolação linear em passo constante
// (resampleUniform); o resultado informa quando isso aconteceu.

import { fft as coreFft, hann as coreHann, hamming as coreHamming, blackman as coreBlackman } from './signal.js';

/** Teto de pontos de uma reamostragem uniforme para a FFT (a FFT do core usa objetos: 2^18 pontos levam ~1 s). */
export const MAX_POINTS = 2 ** 18;
/** Teto de pontos da janela dos harmônicos (soma coerente, sem FFT). */
export const MAX_HARMONIC_POINTS = 2 ** 20;
/** Maior número de harmônicos aceito por harmonics(). */
export const MAX_HARMONICS = 200;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
/** Leva um ângulo (rad) para (−π, π]. */
const wrapPi = (a) => { const r = a - 2 * Math.PI * Math.round(a / (2 * Math.PI)); return r <= -Math.PI ? r + 2 * Math.PI : r; };
const RAD2DEG = 180 / Math.PI;

/** Janela padrão de medida (IEC 61000-4-30, referência didática): 200 ms = 10 ciclos em 50 Hz e 12 ciclos em 60 Hz. */
export const WINDOW_SECONDS = 0.2;

/**
 * Janela de medida para a frequência f1: { cycles, seconds }. Em 50 e 60 Hz vale 200 ms (10 e 12 ciclos). Outras frequências
 * usam 10 ciclos (200 ms deixaria de conter ciclos inteiros). `cycles` (inteiro ≥ 1) e `seconds` (> 0) substituem o padrão;
 * com `seconds`, `cycles` = seconds·f1 e `integer` informa se é inteiro (senão há vazamento espectral).
 */
export function measurementWindow(f1, { cycles, seconds } = {}) {
  if (!(f1 > 0) || !Number.isFinite(f1)) throw new RangeError('a frequência f1 deve ser finita e positiva.');
  if (cycles !== undefined && seconds !== undefined) throw new RangeError("use 'cycles' ou 'seconds', não os dois.");
  if (cycles !== undefined) {
    if (!Number.isInteger(cycles) || cycles < 1) throw new RangeError('o número de ciclos deve ser um inteiro ≥ 1.');
    return { cycles, seconds: cycles / f1, integer: true };
  }
  if (seconds !== undefined) {
    if (!(seconds > 0) || !Number.isFinite(seconds)) throw new RangeError('a janela em segundos deve ser finita e positiva.');
    const c = seconds * f1;
    return { cycles: Math.round(c), seconds, integer: Math.abs(c - Math.round(c)) < 1e-6 && Math.round(c) >= 1 };
  }
  const c = Math.abs(f1 - 50) < 1e-9 ? 10 : Math.abs(f1 - 60) < 1e-9 ? 12 : 10;
  return { cycles: c, seconds: c / f1, integer: true };
}

/** Valida o par (t, x): arrays do mesmo tamanho, finitos, t estritamente crescente, ao menos 2 amostras. */
export function checkSignal(t, x) {
  if (!(t && typeof t.length === 'number') || !(x && typeof x.length === 'number')) throw new TypeError('t e x devem ser vetores.');
  if (t.length !== x.length) throw new RangeError(`t e x devem ter o mesmo número de elementos (${t.length} e ${x.length}).`);
  if (t.length < 2) throw new RangeError('o sinal precisa de ao menos 2 amostras.');
  for (let i = 0; i < t.length; i++) {
    if (!isNum(t[i]) || !isNum(x[i])) throw new RangeError('t e x não podem conter NaN nem Inf.');
    if (i > 0 && !(t[i] > t[i - 1])) throw new RangeError('t deve ser estritamente crescente.');
  }
}

/** Recorta o sinal em [tstart, tend] (padrão: tudo). Devolve novos arrays com as amostras dentro da janela. */
export function sliceWindow(t, x, tstart = -Infinity, tend = Infinity) {
  if (Number.isNaN(tstart) || Number.isNaN(tend)) throw new RangeError('tstart e tend não podem ser NaN.');
  if (!(tstart < tend)) throw new RangeError('a janela de tempo é vazia: tstart deve ser menor que tend.');
  const tt = []; const xx = [];
  for (let i = 0; i < t.length; i++) if (t[i] >= tstart && t[i] <= tend) { tt.push(t[i]); xx.push(x[i]); }
  if (tt.length < 2) throw new RangeError('a janela de tempo tem menos de 2 amostras.');
  return { t: tt, x: xx };
}

/** Interpola linearmente (t crescente) em tq; pontos fora de [t0, tN] usam a extremidade. `hint` acelera varreduras crescentes. */
export function interpAt(t, x, tq, state = { k: 0 }) {
  const n = t.length;
  if (tq <= t[0]) return x[0];
  if (tq >= t[n - 1]) return x[n - 1];
  let k = state.k;
  if (k >= n - 1 || t[k] > tq) k = 0;
  while (k < n - 2 && t[k + 1] <= tq) k++;
  state.k = k;
  const f = (tq - t[k]) / (t[k + 1] - t[k]);
  return x[k] + f * (x[k + 1] - x[k]);
}

/** O passo é constante? (variação relativa de até 1e-6 do passo médio.) */
export function isUniform(t) {
  const n = t.length;
  if (n < 3) return true;
  let dmin = Infinity; let dmax = -Infinity;
  for (let i = 1; i < n; i++) { const d = t[i] - t[i - 1]; if (d < dmin) dmin = d; if (d > dmax) dmax = d; }
  return dmax - dmin <= 1e-6 * ((t[n - 1] - t[0]) / (n - 1));
}

/**
 * Reamostra (t, x) em passo constante. Passo constante já existente não é alterado (resampled = false). Senão o passo é o
 * menor do trecho, limitado por maxPoints (capped = true quando o teto mudou o passo).
 * Devolve { x, dt, fs, t0, resampled, capped }.
 */
export function resampleUniform(t, x, { maxPoints = MAX_POINTS } = {}) {
  const n = t.length;
  const span = t[n - 1] - t[0];
  if (isUniform(t)) return { x: Array.from(x), dt: span / (n - 1), fs: (n - 1) / span, t0: t[0], resampled: false, capped: false };
  let dmin = Infinity;
  for (let i = 1; i < n; i++) dmin = Math.min(dmin, t[i] - t[i - 1]);
  let m = Math.floor(span / dmin + 1e-9) + 1; let capped = false;
  if (m > maxPoints) { m = maxPoints; capped = true; }
  const dt = span / (m - 1);
  const out = new Array(m); const st = { k: 0 };
  for (let i = 0; i < m; i++) out[i] = interpAt(t, x, t[0] + i * dt, st);
  return { x: out, dt, fs: 1 / dt, t0: t[0], resampled: true, capped };
}

const WINDOWS = { rect: null, hann: coreHann, hamming: coreHamming, blackman: coreBlackman };
export const WINDOW_NAMES = Object.freeze(Object.keys(WINDOWS));

/** Janela periódica de comprimento n (vetor de 1s para 'rect'). */
export function windowOf(name, n) {
  if (!Object.prototype.hasOwnProperty.call(WINDOWS, name)) throw new RangeError(`janela '${name}' desconhecida (use ${WINDOW_NAMES.join(', ')}).`);
  const f = WINDOWS[name];
  return f ? f(n, 'periodic') : new Array(n).fill(1);
}

/**
 * Espectro de amplitude de um lado de um sinal de passo constante.
 * opts: window ('rect' | 'hann' | 'hamming' | 'blackman'), nfft (≥ N), detrend (remove a média antes; padrão true).
 * Devolve { f, A, dc, df, fs, n, nfft, gain }; `dc` é a média do sinal (antes de detrend); A(1) é o bin de f = 0.
 */
export function amplitudeSpectrum(x, fs, { window = 'rect', nfft, detrend = true } = {}) {
  const n = x.length;
  if (n < 2) throw new RangeError('o sinal precisa de ao menos 2 amostras.');
  if (!(fs > 0) || !Number.isFinite(fs)) throw new RangeError('a taxa de amostragem fs deve ser finita e positiva.');
  // too many samples for the FFT: say so in terms of the signal (the message about nfft confused when nfft was not given)
  if (n > MAX_POINTS * 2) throw new RangeError(`o sinal tem ${n} amostras, acima do limite de ${MAX_POINTS * 2} da FFT; encurte a janela com 'tstart' (ou 'tend') ou grave menos pontos (decimação maior).`);
  const nf = nfft === undefined ? n : nfft;
  if (!Number.isInteger(nf) || nf < n || nf > MAX_POINTS * 2) throw new RangeError(`nfft deve ser um inteiro entre ${n} (número de amostras) e ${MAX_POINTS * 2}.`);
  let mean = 0;
  for (let i = 0; i < n; i++) mean += x[i];
  mean /= n;
  const w = windowOf(window, n);
  let sw = 0;
  for (let i = 0; i < n; i++) sw += w[i];
  const gain = sw / n;
  const buf = new Array(nf);
  for (let i = 0; i < nf; i++) buf[i] = i < n ? (x[i] - (detrend ? mean : 0)) * w[i] : 0;
  const X = coreFft(buf);
  const half = Math.floor(nf / 2);
  const f = new Array(half + 1); const A = new Array(half + 1);
  for (let k = 0; k <= half; k++) {
    f[k] = (k * fs) / nf;
    const mag = Math.hypot(X[k].re, X[k].im) / (n * gain);
    A[k] = k === 0 || (nf % 2 === 0 && k === half) ? mag : 2 * mag;
  }
  return { f, A, dc: mean, df: fs / nf, fs, n, nfft: nf, gain };
}

/**
 * Janela de `periods` períodos de f1 terminando em tend (ou nas amostras, se tend é omitido): [início, fim].
 * Sem `periods`, usa o maior número inteiro de períodos que cabe em [tstart, tend].
 */
export function periodWindow(t, f1, { tstart, tend, periods } = {}) {
  if (!(f1 > 0) || !Number.isFinite(f1)) throw new RangeError('a frequência f1 deve ser finita e positiva.');
  const lo = Math.max(tstart ?? t[0], t[0]); const hi = Math.min(tend ?? t[t.length - 1], t[t.length - 1]);
  if (!(lo < hi)) throw new RangeError('a janela de tempo é vazia.');
  const T1 = 1 / f1;
  const fit = Math.floor((hi - lo) * f1 + 1e-9);
  const p = periods === undefined ? fit : periods;
  if (!Number.isInteger(p) || p < 1) throw new RangeError('o número de períodos deve ser um inteiro ≥ 1.');
  if (p > fit) throw new RangeError(`a janela tem só ${fit} período(s) completo(s) de ${f1} Hz (pedidos: ${p}).`);
  return { start: hi - p * T1, end: hi, periods: p, T1 };
}

/**
 * Harmônicos de f1 por soma coerente sobre um número inteiro de períodos (sem vazamento espectral): A_k = 2|Σ x e^{-jkω₁t}|/M,
 * k = 1…nh, com o sinal reamostrado em M = períodos × pontos por período. Devolve { A, dc, f1, periods, start, end, ppp, M, resampled }.
 * opts: tstart, tend, periods.
 */
export function harmonics(t, x, f1, nh, opts = {}) {
  checkSignal(t, x);
  if (!Number.isInteger(nh) || nh < 1 || nh > MAX_HARMONICS) throw new RangeError(`o número de harmônicos deve ser um inteiro de 1 a ${MAX_HARMONICS}.`);
  const win = periodWindow(t, f1, opts);
  let dmin = Infinity;
  for (let i = 1; i < t.length; i++) dmin = Math.min(dmin, t[i] - t[i - 1]);
  let ppp = Math.max(Math.ceil(win.T1 / dmin - 1e-6), 4 * (nh + 1));
  if (ppp * win.periods > MAX_HARMONIC_POINTS) ppp = Math.floor(MAX_HARMONIC_POINTS / win.periods);
  if (ppp < 2 * nh + 2) throw new RangeError('períodos demais ou harmônicos demais para o teto de pontos; reduza periods ou N.');
  const M = ppp * win.periods; const dt = win.T1 / ppp;
  const xs = new Array(M); const st = { k: 0 };
  let dc = 0;
  for (let i = 0; i < M; i++) { xs[i] = interpAt(t, x, win.start + i * dt, st); dc += xs[i]; }
  dc /= M;
  const cosT = new Float64Array(M); const sinT = new Float64Array(M);
  for (let i = 0; i < M; i++) { cosT[i] = Math.cos((2 * Math.PI * i) / M); sinT[i] = Math.sin((2 * Math.PI * i) / M); }
  const A = new Array(nh); const re = new Array(nh); const im = new Array(nh); const phaseAbs = new Array(nh);
  for (let k = 1; k <= nh; k++) {
    const step = (k * win.periods) % M;
    let sr = 0; let si = 0; let idx = 0;
    for (let i = 0; i < M; i++) { sr += xs[i] * cosT[idx]; si -= xs[i] * sinT[idx]; idx += step; if (idx >= M) idx -= M; }
    A[k - 1] = (2 * Math.hypot(sr, si)) / M;
    re[k - 1] = (2 * sr) / M; im[k - 1] = (2 * si) / M;
    phaseAbs[k - 1] = A[k - 1] > 0 ? Math.atan2(si, sr) : 0;
  }
  // Fase relativa à fundamental: φ_k − k·φ_1 (invariante ao instante de início da janela); NaN se a fundamental é nula.
  const phase = new Array(nh);
  for (let k = 1; k <= nh; k++) phase[k - 1] = A[0] > 0 ? wrapPi(phaseAbs[k - 1] - k * phaseAbs[0]) : NaN;
  return { A, re, im, phaseAbs, phase, dc, f1, periods: win.periods, start: win.start, end: win.end, ppp, M, resampled: !isUniform(t) };
}

/** THD em % a partir das amplitudes dos harmônicos (A[0] é a fundamental): 100·sqrt(Σ_{k≥2} A_k²)/A_1. NaN se A_1 = 0. */
export function thdPercent(A) {
  if (!(A[0] > 0)) return NaN;
  let s = 0;
  for (let k = 1; k < A.length; k++) s += A[k] * A[k];
  return (100 * Math.sqrt(s)) / A[0];
}

/**
 * Medidas de um sinal numa janela, integrando no tempo (trapézio exato para o sinal linear por partes), válidas para passo variável.
 * opts: tstart, tend; ou f (+ periods) para usar períodos inteiros terminando em tend.
 * Devolve { rms, mean, acrms, pp, max, min, final, crest, t0, t1 }.
 */
export function windowMeasures(t, x, opts = {}) {
  checkSignal(t, x);
  let a = Math.max(opts.tstart ?? t[0], t[0]); let b = Math.min(opts.tend ?? t[t.length - 1], t[t.length - 1]);
  if (opts.f !== undefined) { const w = periodWindow(t, opts.f, opts); a = w.start; b = w.end; }
  if (!(a < b)) throw new RangeError('a janela de tempo é vazia: tstart deve ser menor que tend.');
  const pts = [a]; const vals = [interpAt(t, x, a)];
  for (let i = 0; i < t.length; i++) if (t[i] > a && t[i] < b) { pts.push(t[i]); vals.push(x[i]); }
  pts.push(b); vals.push(interpAt(t, x, b));
  let i1 = 0; let i2 = 0; let mx = -Infinity; let mn = Infinity; let peak = 0;
  for (let i = 0; i < pts.length; i++) {
    const v = vals[i];
    if (v > mx) mx = v;
    if (v < mn) mn = v;
    if (Math.abs(v) > peak) peak = Math.abs(v);
    if (i > 0) {
      const h = pts[i] - pts[i - 1]; const y0 = vals[i - 1];
      i1 += (h * (y0 + v)) / 2;
      i2 += (h * (y0 * y0 + y0 * v + v * v)) / 3;
    }
  }
  const T = b - a; const mean = i1 / T; const rms = Math.sqrt(i2 / T);
  return { rms, mean, acrms: Math.sqrt(Math.max(0, rms * rms - mean * mean)), pp: mx - mn, max: mx, min: mn, final: vals[vals.length - 1], crest: rms > 0 ? peak / rms : NaN, t0: a, t1: b };
}

/**
 * Frequência do sinal. method 'zerocross' (padrão): cruzamentos ascendentes pela média da janela, com histerese de 25% do pico a pico
 * (com 5% uma ondulação rápida acima de ~11% da fundamental rearmava o detector e contava cruzamentos dela; com 25% só uma ondulação maior que a própria
 * fundamental faz isso)
 * e interpolação linear; f = (cruzamentos - 1)/(último - primeiro). 'fft': pico do espectro (janela Hann, sem DC) refinado por parábola.
 * Devolve { f, T, crossings } (f = NaN se não há ao menos 2 cruzamentos / um pico).
 */
export function signalFrequency(t, x, { tstart, tend, method = 'zerocross' } = {}) {
  checkSignal(t, x);
  const w = sliceWindow(t, x, tstart ?? -Infinity, tend ?? Infinity);
  if (method === 'fft') {
    const u = resampleUniform(w.t, w.x);
    const s = amplitudeSpectrum(u.x, u.fs, { window: 'hann', detrend: true });
    let k = 1;
    for (let i = 2; i < s.A.length - 1; i++) if (s.A[i] > s.A[k]) k = i;
    if (!(s.A[k] > 0) || k >= s.A.length - 1) return { f: NaN, T: NaN, crossings: 0 };
    const [a0, b0, c0] = [s.A[k - 1], s.A[k], s.A[k + 1]];
    const den = a0 - 2 * b0 + c0;
    const delta = den === 0 ? 0 : (0.5 * (a0 - c0)) / den;
    const f = (k + delta) * s.df;
    return { f, T: 1 / f, crossings: 0 };
  }
  if (method !== 'zerocross') throw new RangeError("method deve ser 'zerocross' ou 'fft'.");
  const m = windowMeasures(w.t, w.x);
  const hys = 0.25 * m.pp;
  if (!(hys > 0)) return { f: NaN, T: NaN, crossings: 0 };
  const lo = m.mean - hys;
  const cross = []; let armed = w.x[0] < m.mean;
  for (let i = 1; i < w.x.length; i++) {
    if (w.x[i] < lo) armed = true;
    if (armed && w.x[i - 1] < m.mean && w.x[i] >= m.mean) {
      cross.push(w.t[i - 1] + ((m.mean - w.x[i - 1]) / (w.x[i] - w.x[i - 1])) * (w.t[i] - w.t[i - 1]));
      armed = false;
    }
  }
  if (cross.length < 2) return { f: NaN, T: NaN, crossings: cross.length };
  const T = (cross[cross.length - 1] - cross[0]) / (cross.length - 1);
  return { f: 1 / T, T, crossings: cross.length };
}

/** Fator de conversão de pico para eficaz de cada escala de módulo dos harmônicos. */
const SCALE_FACTOR = { peak: 1, rms: Math.SQRT1_2 };
export const HARMONIC_SCALES = Object.freeze(Object.keys(SCALE_FACTOR));

/**
 * Espectro de harmônicos de uma janela de ciclos inteiros: vetores de largura hmax + 1 (índice 0 = DC, índice h = harmônico h).
 *  - mag: módulo, em valor eficaz (padrão, como a IEC) ou de pico (scale = 'peak'); o DC entra com |média| nas duas escalas;
 *  - fase: graus, relativa à fundamental (índice 1 = 0 por definição; índice 0 = 0); NaN se a fundamental é nula.
 * Janela: `cycles` ou `seconds` (padrão: measurementWindow(f1)), terminando em `tend` (padrão: fim do sinal).
 * Devolve { mag, fase, thd, rms, rms1, dc, f1, window, hmax, scale, ... }; thd = THD-F em % (harmônicos 2…hmax sobre o 1).
 * `rms` é o valor eficaz total da janela (DC + harmônicos 1…hmax); `rms1` o da fundamental.
 */
export function harmonicSpectrum(t, x, f1, { hmax = 50, scale = 'rms', cycles, seconds, tstart, tend } = {}) {
  if (!Object.prototype.hasOwnProperty.call(SCALE_FACTOR, scale)) throw new RangeError(`scale deve ser ${HARMONIC_SCALES.map((k) => `'${k}'`).join(' ou ')}.`);
  const w = measurementWindow(f1, { cycles, seconds });
  if (!w.integer) throw new RangeError(`a janela de ${w.seconds} s não contém número inteiro de ciclos de ${f1} Hz; use 'cycles'.`);
  const h = harmonics(t, x, f1, hmax, { tstart, tend, periods: w.cycles });
  const k = SCALE_FACTOR[scale];
  const mag = [Math.abs(h.dc), ...h.A.map((a) => a * k)];
  const fase = [0, ...h.phase.map((p, i) => (i === 0 ? 0 : p * RAD2DEG))];
  if (!(h.A[0] > 0)) for (let i = 2; i < fase.length; i++) fase[i] = NaN;
  let s2 = h.dc * h.dc;
  for (const a of h.A) s2 += (a * a) / 2;
  return { mag, fase, thd: thdPercent(h.A), rms: Math.sqrt(s2), rms1: h.A[0] * Math.SQRT1_2, dc: h.dc, f1, window: w, hmax, scale,
    re: h.re, im: h.im, phaseAbs: h.phaseAbs, start: h.start, end: h.end, resampled: h.resampled };
}

/**
 * TDD (IEEE 519) em %: 100·sqrt(Σ_{h=2..hmax} I_h²)/IL, com I_h e IL em valor EFICAZ (A) e IL a corrente máxima de demanda.
 * `Arms` = eficazes dos harmônicos a partir da fundamental (como `mag` sem o DC). IL deve ser finito e > 0 (senão RangeError).
 */
export function tddPercent(Arms, IL) {
  if (!(IL > 0) || !Number.isFinite(IL)) throw new RangeError('IL (corrente máxima de demanda) deve ser finita e positiva.');
  let s = 0;
  for (let k = 1; k < Arms.length; k++) s += Arms[k] * Arms[k];
  return (100 * Math.sqrt(s)) / IL;
}

/**
 * THD total em %: 100·sqrt(Xrms² − X1²)/X1, com Xrms o valor eficaz TOTAL da janela (inclui harmônicos, inter-harmônicas e todas as frequências
 * da amostragem) e X1 o eficaz da fundamental; a base continua sendo a fundamental, então o valor pode passar de 100 %. Não depende de hmax
 * (ao contrário do THD-F de thdPercent) e é sempre ≥ THD-F; NaN se X1 = 0. O THD-R de base RMS total não é calculado.
 */
export function thdTotalPercent(rmsTotal, rms1) {
  if (!(rms1 > 0) || !Number.isFinite(rmsTotal)) return NaN;
  return (100 * Math.sqrt(Math.max(0, rmsTotal * rmsTotal - rms1 * rms1))) / rms1;
}
