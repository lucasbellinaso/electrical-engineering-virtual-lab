// Function Registry do EEVL Scripts: análise de sinais simulados (fftplot, thd, rms, winstats, sigfreq, pq, mag2db, db2mag). Adaptadores sobre o núcleo
// compartilhado core/spectrum.js (reamostragem uniforme, espectro de amplitude, harmônicos coerentes, medidas em janela).
// Módulo ESM puro. Formato das entradas e utilitários em fnlib.js; ver o comentário inicial de registry.js.
//
// Decisões:
//  1. Tempo: as formas fftplot(t, x) e fftplot(x, fs) são aceitas (um 2º argumento escalar é fs). Passo não constante (saída do Spice,
//     Fast Sim com eventos) é reamostrado por interpolação linear no menor passo do trecho, limitado a 2^18 pontos, com aviso.
//  2. Amplitude de um lado na convenção do app dft-spectrum (A_0 = |F_0|/N, A_k = 2|F_k|/N), corrigida pelo ganho coerente da janela.
//     A escala da amplitude é sempre linear (a opção dB não existe nesta versão); 'scale' escolhe o eixo da FREQUÊNCIA ('linear' ou 'log').
//  3. fftplot remove a média por padrão ('detrend', true); a média (componente DC) sai como 3ª saída. Em escala log o bin f = 0 não é desenhado.
//  4. fftplot, como instrução, desenha (figures-auto.js); com saídas, só calcula [f, A, dc].
//  5. thd(t, x, f1, N) soma N harmônicos por correlação coerente sobre períodos inteiros de f1 (sem vazamento). DIVERGE do thd do MATLAB:
//     devolve a distorção em PORCENTAGEM da fundamental (100·sqrt(Σ_{k=2..N} A_k²)/A_1), e não em dBc; [p, A, dc] = thd(...).
//  6. rms(x) = sqrt(mean(|x|²)) por coluna (como o MATLAB); winstats integra no tempo, vale para passo variável.
//  7. Só vetores reais; NaN/Inf e t não crescente são erros.
//  9. mag2db(m) = 20·log10(m) e db2mag(d) = 10^(d/20), elemento a elemento (mesmas fórmulas de core/analysis.js). Real apenas: mag2db de valor
//     negativo dá domainError (como log10); mag2db(0) = -Inf. É o caminho para ver o espectro do fftplot em dB: mag2db(A).
//  8. pq(t, v, i, f1) mede a ÚLTIMA janela de 200 ms (10 ciclos em 50 Hz, 12 em 60 Hz; outras frequências, 10 ciclos) que termina em tend
//     (padrão: fim do sinal), com o núcleo core/power-measure.js: P, Q (método: ieee1459 → Q1, padrão; budeanu; fryze), S, FP = P/S (totais) e
//     cos φ = P1/S1 (fundamental) como saídas distintas, mais a decomposição da IEEE 1459. f1 = 0 pede o modo DC (Q = 0). Referência didática,
//     sem declaração de conformidade com a IEEE 1459 nem com a IEC 61000-4-7/-30.

import { toRealScalar } from './value.js';
import { numeric, build, bad, entry, unary, domain } from './fnlib.js';
import { emitWarning } from './io.js';
import * as SP from '../../core/spectrum.js';
import * as PM from '../../core/power-measure.js';

export const ENTRIES = [];

const isStr = (v) => typeof v === 'string';

function core(fname, f) {
  try { return f(); } catch (e) {
    if (e instanceof RangeError || e instanceof TypeError) return bad(fname, e.message);
    throw e;
  }
}

/** Vetor real (linha, coluna ou escalar) como Array comum. */
function realVector(v, fname, what) {
  const M = numeric(v, fname);
  if (M.im) bad(fname, `${what} complexo não é suportado.`);
  if (!(M.rows === 1 || M.cols === 1)) bad(fname, `${what} deve ser um vetor.`);
  return { data: Array.from(M.re), isRow: M.rows === 1 };
}

const isScalarArg = (v) => { try { const M = numeric(v, 'x'); return M.rows * M.cols === 1; } catch { return false; } };

/** Interpreta (t, x, ...) ou (x, fs, ...) e devolve { t, x, isRow, rest, fsForm }. */
function signalArgs(fname, args) {
  if (args.length < 2) bad(fname, 'faltam argumentos: use (t, x, ...) ou (x, fs, ...).');
  let t; let x; let isRow; let fsForm = false;
  if (isScalarArg(args[1]) && !isStr(args[1])) {
    const xv = realVector(args[0], fname, 'x');
    const fs = toRealScalar(args[1], 'fs');
    if (!(fs > 0) || !Number.isFinite(fs)) bad(fname, 'a taxa de amostragem fs deve ser finita e positiva.');
    x = xv.data; isRow = xv.isRow; fsForm = true;
    t = x.map((_, i) => i / fs);
  } else {
    const tv = realVector(args[0], fname, 't'); const xv = realVector(args[1], fname, 'x');
    t = tv.data; x = xv.data; isRow = xv.isRow;
  }
  core(fname, () => SP.checkSignal(t, x));
  return { t, x, isRow, rest: args.slice(2), fsForm };
}

/** Pares nome-valor: spec = { nome: 'num' | 'bool' | 'int' | ['op1', 'op2'] }. Devolve { nome: valor } só com os dados. */
function parseOptions(fname, rest, spec) {
  if (rest.length % 2) bad(fname, 'as opções devem ser pares nome-valor.');
  const out = {};
  for (let i = 0; i < rest.length; i += 2) {
    if (!isStr(rest[i])) bad(fname, 'o nome de uma opção deve ser um texto.');
    const key = rest[i].toLowerCase(); const v = rest[i + 1];
    if (!Object.prototype.hasOwnProperty.call(spec, key)) bad(fname, `opção '${rest[i]}' desconhecida (use ${Object.keys(spec).join(', ')}).`);
    if (Object.prototype.hasOwnProperty.call(out, key)) bad(fname, `opção '${rest[i]}' repetida.`);
    const kind = spec[key];
    if (Array.isArray(kind)) {
      const s = isStr(v) ? v.toLowerCase() : null;
      if (!kind.includes(s)) bad(fname, `${rest[i]} deve ser ${kind.map((k) => `'${k}'`).join(' ou ')}.`);
      out[key] = s;
    } else {
      const n = toRealScalar(v, rest[i]);
      if (kind === 'bool') out[key] = n !== 0;
      else if (kind === 'int') { if (!Number.isInteger(n)) bad(fname, `${rest[i]} deve ser um inteiro.`); out[key] = n; } else {
        if (Number.isNaN(n)) bad(fname, `${rest[i]} não pode ser NaN.`);
        out[key] = n;
      }
    }
  }
  return out;
}

const vec = (arr, isRow) => build(isRow ? 1 : arr.length, isRow ? arr.length : 1, Float64Array.from(arr));
const scalar = (v) => build(1, 1, Float64Array.of(v));

// ---- fftplot -----------------------------------------------------------------------------------------

const FFT_OPTIONS = { window: SP.WINDOW_NAMES, tstart: 'num', tend: 'num', fmax: 'num', scale: ['linear', 'log'], detrend: 'bool', nfft: 'int' };

/** Calcula o espectro de fftplot (usado também pelo desenhista em figures-auto.js). */
export function computeSpectrum(fname, args) {
  const s = signalArgs(fname, args);
  const o = parseOptions(fname, s.rest, FFT_OPTIONS);
  return core(fname, () => {
    const w = SP.sliceWindow(s.t, s.x, o.tstart ?? -Infinity, o.tend ?? Infinity);
    const u = SP.resampleUniform(w.t, w.x);
    if (u.resampled) emitWarning(`sinal não uniforme: reamostrado em passo constante de ${u.dt.toPrecision(4)} s (${u.x.length} pontos).${u.capped ? ' O passo foi limitado pelo teto de 262144 pontos.' : ''}`, 'Analysis:resampled', { points: u.x.length, dt: u.dt });
    const sp = SP.amplitudeSpectrum(u.x, u.fs, { window: o.window ?? 'rect', nfft: o.nfft, detrend: o.detrend ?? true });
    let f = sp.f; let A = sp.A;
    if (o.fmax !== undefined) {
      if (!(o.fmax > 0)) throw new RangeError('fmax deve ser positivo.');
      if (o.fmax > u.fs / 2) emitWarning(`fmax (${o.fmax} Hz) é maior que fs/2 (${u.fs / 2} Hz): a faixa útil termina em fs/2.`, 'Analysis:fmax', { fmax: o.fmax, nyquist: u.fs / 2 });
      let k = f.length;
      while (k > 1 && f[k - 1] > o.fmax) k--;
      f = f.slice(0, k); A = A.slice(0, k);
    }
    return { f, A, dc: sp.dc, df: sp.df, fs: u.fs, window: o.window ?? 'rect', scale: o.scale ?? 'linear', detrend: o.detrend ?? true, isRow: s.isRow };
  });
}

function fftplotFn(args, nargout) {
  const r = computeSpectrum('fftplot', args);
  const out = [vec(r.f, r.isRow), vec(r.A, r.isRow), scalar(r.dc)];
  return out.slice(0, Math.max(1, nargout));
}

// ---- thd ---------------------------------------------------------------------------------------------

const THD_OPTIONS = { tstart: 'num', tend: 'num', periods: 'int' };

/** Calcula harmônicos e THD (usado também pelo desenhista em figures-auto.js). */
export function computeThd(fname, args) {
  if (args.length < 3) bad(fname, 'use thd(t, x, f1) ou thd(t, x, f1, N).');
  const s = signalArgs(fname, [args[0], args[1]]);
  const f1 = toRealScalar(args[2], 'f1');
  let rest = args.slice(3); let nh = 10;
  if (rest.length % 2 === 1) { nh = toRealScalar(rest[0], 'N'); rest = rest.slice(1); }
  const o = parseOptions(fname, rest, THD_OPTIONS);
  return core(fname, () => {
    const h = SP.harmonics(s.t, s.x, f1, nh, { tstart: o.tstart, tend: o.tend, periods: o.periods });
    if (h.resampled) emitWarning(`sinal não uniforme: reamostrado em ${h.M} pontos (${h.periods} período(s) de ${f1} Hz).`, 'Analysis:resampled', { points: h.M });
    return { ...h, nh, thd: SP.thdPercent(h.A), isRow: s.isRow };
  });
}

function thdFn(args, nargout) {
  const r = computeThd('thd', args);
  return [scalar(r.thd), vec(r.A, true), scalar(r.dc)].slice(0, Math.max(1, nargout));
}

// ---- rms ---------------------------------------------------------------------------------------------

function rmsFn(args) {
  const M = numeric(args[0], 'rms');
  if (M.rows * M.cols === 0) return [scalar(NaN)];
  const rows = M.rows; const cols = M.cols;
  const sq = (k) => M.re[k] * M.re[k] + (M.im ? M.im[k] * M.im[k] : 0);
  const vector = rows === 1 || cols === 1;
  const len = vector ? rows * cols : rows; const count = vector ? 1 : cols;
  const out = new Float64Array(count);
  for (let j = 0; j < count; j++) { let s = 0; for (let i = 0; i < len; i++) s += sq(j * len + i); out[j] = Math.sqrt(s / len); }
  return [build(1, count, out)];
}

// ---- winstats e sigfreq ------------------------------------------------------------------------------

const WIN_OPTIONS = { tstart: 'num', tend: 'num', f: 'num', periods: 'int' };

function winstatsFn(args, nargout) {
  const s = signalArgs('winstats', args);
  const o = parseOptions('winstats', s.rest, WIN_OPTIONS);
  if (o.periods !== undefined && o.f === undefined) bad('winstats', "a opção 'periods' exige 'f' (frequência do sinal).");
  const m = core('winstats', () => SP.windowMeasures(s.t, s.x, o));
  return [m.rms, m.mean, m.pp, m.max, m.min, m.final].map(scalar).slice(0, Math.max(1, nargout));
}

function sigfreqFn(args, nargout) {
  const s = signalArgs('sigfreq', args);
  const o = parseOptions('sigfreq', s.rest, { tstart: 'num', tend: 'num', method: ['zerocross', 'fft'] });
  const r = core('sigfreq', () => SP.signalFrequency(s.t, s.x, o));
  if (!Number.isFinite(r.f)) emitWarning('não foi possível medir a frequência (menos de 2 cruzamentos ascendentes pela média na janela).', 'Analysis:nofreq');
  return [r.f, r.T].map(scalar).slice(0, Math.max(1, nargout));
}

// ---- pq ----------------------------------------------------------------------------------------------

const PQ_OPTIONS = { method: PM.METHODS, hmax: 'int', cycles: 'int', window: 'num', tend: 'num' };
const PQ_OUTPUTS = ['P', 'Q', 'S', 'FP', 'cosphi', 'P1', 'Q1', 'S1', 'N', 'PH', 'DI', 'DV', 'DH'];

/** Calcula as medidas de pq (também útil a outros consumidores): devolve o objeto de powerMeasures com os campos de PQ_OUTPUTS. */
export function computePq(fname, args) {
  if (args.length < 4) bad(fname, 'use pq(t, v, i, f1) (f1 = 0 para corrente contínua).');
  const tv = realVector(args[0], fname, 't'); const vv = realVector(args[1], fname, 'v'); const iv = realVector(args[2], fname, 'i');
  const f1 = toRealScalar(args[3], 'f1');
  const o = parseOptions(fname, args.slice(4), PQ_OPTIONS);
  if (o.cycles !== undefined && o.window !== undefined) bad(fname, "use 'cycles' ou 'window', não os dois.");
  return core(fname, () => {
    if (!(f1 >= 0) || !Number.isFinite(f1)) throw new RangeError('f1 deve ser finito e ≥ 0 (0 = corrente contínua).');
    const dc = f1 === 0;
    const r = PM.powerMeasures(tv.data, vv.data, iv.data, { f1, mode: dc ? 'dc' : 'ac', method: o.method, hmax: o.hmax, cycles: o.cycles, seconds: o.window ?? (dc ? 0.2 : undefined), tend: o.tend });
    for (const w of r.warnings) emitWarning(w.message, `Analysis:${w.code}`);
    const e = r.ieee1459 ?? { PH: 0, DI: 0, DV: 0, DH: 0 };
    return { ...r, PH: e.PH, DI: e.DI, DV: e.DV, DH: e.DH };
  });
}

function pqFn(args, nargout) {
  const r = computePq('pq', args);
  return PQ_OUTPUTS.map((k) => scalar(r[k])).slice(0, Math.max(1, nargout));
}

function realOnly(fname, v) {
  const M = numeric(v, fname);
  if (M.im) bad(fname, `${'x'} complexo não é suportado.`);
  return M;
}
const mag2dbFn = (args) => unary('mag2db', realOnly('mag2db', args[0]), {
  real: (m, idx) => (m < 0 ? domain('Magnitude negativa em mag2db', 'abs(x)')(m, idx) : 20 * Math.log10(m)),
});
const db2magFn = (args) => unary('db2mag', realOnly('db2mag', args[0]), { real: (d) => Math.pow(10, d / 20) });

ENTRIES.push(
  entry({
    name: 'fftplot', fn: fftplotFn, minIn: 2, maxIn: Infinity, maxOut: 3, retClass: 'alwaysReal', onComplex: 'error',
    plotsWithoutOutput: '[f, A, dc] = fftplot(t, x)',
    doc: "Espectro de amplitude de um lado de um sinal simulado: fftplot(t, x) ou fftplot(x, fs). Desenha como instrução; [f, A, dc] = fftplot(...) só calcula (f em Hz, A na amplitude do sinal, dc = média). A amplitude é sempre linear; para ver o espectro em dB use mag2db(A). Tempo não uniforme é reamostrado com aviso. Opções: 'window' ('rect', 'hann', 'hamming', 'blackman'), 'tstart', 'tend', 'fmax', 'scale' (eixo da frequência: 'linear' ou 'log'), 'detrend' (remove a média, padrão 1), 'nfft'.",
    example: 'fftplot(t, u)',
  }),
  entry({
    name: 'thd', fn: thdFn, minIn: 3, maxIn: Infinity, maxOut: 3, retClass: 'alwaysReal', onComplex: 'error',
    plotsWithoutOutput: '[p, A, dc] = thd(t, x, f1, N)',
    doc: "Harmônicos e distorção harmônica total: [p, A, dc] = thd(t, x, f1, N) soma os harmônicos 1 a N de f1 sobre períodos inteiros (sem vazamento). p é a THD em % da fundamental (diverge do thd do MATLAB, que dá dB), A(k) a amplitude do k-ésimo harmônico, dc a média. Opções 'tstart', 'tend', 'periods' (últimos períodos). Como instrução, desenha as barras e escreve a tabela.",
    example: 'p = thd(t, u, 1, 5)',
  }),
  entry({
    name: 'rms', fn: rmsFn, minIn: 1, maxIn: 1, retClass: 'alwaysReal', onComplex: 'real',
    doc: 'Valor eficaz sqrt(mean(abs(x).^2)) por coluna de uma matriz; de um vetor, um escalar. Para amostras em passo variável use winstats(t, x).',
    example: 'rms([1 -1 1 -1])',
  }),
  entry({
    name: 'winstats', fn: winstatsFn, minIn: 2, maxIn: Infinity, maxOut: 6, retClass: 'alwaysReal', onComplex: 'error',
    doc: "Medidas de um sinal numa janela, integrando no tempo (vale para passo variável): [rms, media, pp, xmax, xmin, xfinal] = winstats(t, x). Janela por 'tstart'/'tend' ou por períodos inteiros: 'f' (frequência) e 'periods' (padrão: todos os períodos inteiros que cabem, terminando em tend).",
    example: 'winstats(t, u, "tstart", 0.2)',
  }),
  entry({
    name: 'sigfreq', fn: sigfreqFn, minIn: 2, maxIn: Infinity, maxOut: 2, retClass: 'alwaysReal', onComplex: 'error',
    doc: "Frequência do sinal: [f, T] = sigfreq(t, x). Por padrão conta cruzamentos ascendentes pela média (histerese de 25% do pico a pico, interpolação linear); 'method', 'fft' usa o pico do espectro. Opções 'tstart', 'tend'. Dá NaN, com aviso, se não houver 2 cruzamentos.",
    example: 'sigfreq(t, u)',
  }),
  entry({
    name: 'mag2db', fn: mag2dbFn, minIn: 1, maxIn: 1, retClass: 'realToReal', onComplex: 'error',
    doc: 'Magnitude linear para decibéis: mag2db(m) = 20*log10(m), elemento a elemento. m deve ser real e >= 0; mag2db(0) = -Inf. Para ver o espectro de fftplot em dB: [f, A] = fftplot(t, u); plot(f, mag2db(A)).',
    example: 'mag2db([1 10 100])',
  }),
  entry({
    name: 'db2mag', fn: db2magFn, minIn: 1, maxIn: 1, retClass: 'realToReal', onComplex: 'error',
    doc: 'Decibéis para magnitude linear: db2mag(d) = 10^(d/20), elemento a elemento. Inversa de mag2db.',
    example: 'db2mag([0 20 40])',
  }),
  entry({
    name: 'pq', fn: pqFn, minIn: 4, maxIn: Infinity, maxOut: PQ_OUTPUTS.length, retClass: 'alwaysReal', onComplex: 'error',
    doc: "Potências de tensão e corrente simuladas na última janela de 200 ms (10 ciclos em 50 Hz, 12 em 60 Hz): [P, Q, S, FP, cosphi, P1, Q1, S1, N, PH, DI, DV, DH] = pq(t, v, i, f1). FP = P/S usa os valores totais; cosphi = P1/S1 é o fator de deslocamento da fundamental (são saídas distintas). Q é Q1 (IEEE 1459, padrão), a de Budeanu ou N de Fryze, conforme 'method'. N = sqrt(S^2 - P^2); PH, DI, DV e DH são da IEEE 1459. f1 = 0 pede corrente contínua (Q = 0). Opções: 'method' ('ieee1459', 'fryze', 'budeanu'), 'hmax' (padrão 50), 'cycles' ou 'window' (s), 'tend'. Referência didática, sem declaração de conformidade com a IEEE 1459 ou a IEC 61000-4-7.",
    example: 'P = pq(t, v, i, 60)',
  }),
);

const rowV = (...x) => build(1, x.length, Float64Array.from(x));
export const SAMPLES = {
  fftplot: [rowV(0, 0.25, 0.5, 0.75), rowV(0, 1, 0, -1)], thd: [rowV(0, 0.25, 0.5, 0.75, 1), rowV(0, 1, 0, -1, 0), 1, 1],
  pq: [rowV(0, 0.25, 0.5, 0.75, 1), rowV(0, 1, 0, -1, 0), rowV(0, 1, 0, -1, 0), 1, 'cycles', 1],
  mag2db: [rowV(1, 10, 100)], db2mag: [rowV(0, 20, 40)],
  rms: [rowV(1, -1, 1, -1)], winstats: [rowV(0, 1, 2, 3), rowV(1, 2, 3, 4)], sigfreq: [rowV(0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2), rowV(-1, 0, 1, 0, -1, 0, 1, 0, -1)],
};
