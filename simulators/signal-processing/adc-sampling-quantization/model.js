import { fft } from '../../../assets/js/core/signal.js';

export const WAVEFORMS = ['sine', 'two-tone', 'triangle', 'sawtooth'];
export const QUANTIZER_TYPES = ['mid-tread', 'mid-rise', 'truncate'];
export const RECONSTRUCTIONS = ['zoh', 'sinc'];

export const LIMITS = {
  minAmplitude: 0.05,
  maxAmplitude: 20,
  minFreq: 1,
  maxFreq: 50000,
  minSampleRate: 10,
  maxSampleRate: 200000,
  minDurationMs: 1,
  maxDurationMs: 1000,
  minBits: 1,
  maxBits: 12,
  maxSamples: 4096,
  continuousPoints: 1024
};

export const defaults = {
  waveform: 'sine',
  amplitude: 2.5,
  frequency: 100,
  phaseDeg: 0,
  dcOffset: 0,
  amplitude2: 1.0,
  frequency2: 420,
  sampleRate: 1000,
  durationMs: 30,
  bits: 4,
  vMin: -3.3,
  vMax: 3.3,
  quantizerType: 'mid-tread',
  antiAliasing: false,
  cutoffHz: 400,
  reconstruction: 'zoh'
};

export const presets = {
  nyquist: {
    ...defaults,
    waveform: 'sine',
    amplitude: 2.8,
    frequency: 100,
    phaseDeg: 0,
    dcOffset: 0,
    sampleRate: 1000,
    durationMs: 30,
    bits: 4,
    vMin: -3.3,
    vMax: 3.3,
    quantizerType: 'mid-tread',
    antiAliasing: false,
    reconstruction: 'sinc'
  },
  aliasing: {
    ...defaults,
    waveform: 'sine',
    amplitude: 2.8,
    frequency: 850,
    phaseDeg: 0,
    dcOffset: 0,
    sampleRate: 1000,
    durationMs: 25,
    bits: 6,
    vMin: -3.3,
    vMax: 3.3,
    quantizerType: 'mid-tread',
    antiAliasing: false,
    reconstruction: 'sinc'
  },
  coarse: {
    ...defaults,
    waveform: 'sine',
    amplitude: 3.0,
    frequency: 100,
    phaseDeg: 0,
    dcOffset: 0,
    sampleRate: 2000,
    durationMs: 20,
    bits: 2,
    vMin: -3.3,
    vMax: 3.3,
    quantizerType: 'mid-rise',
    antiAliasing: false,
    reconstruction: 'zoh'
  },
  clipping: {
    ...defaults,
    waveform: 'sine',
    amplitude: 4.5,
    frequency: 100,
    phaseDeg: 0,
    dcOffset: 0.6,
    sampleRate: 1600,
    durationMs: 25,
    bits: 4,
    vMin: -3.3,
    vMax: 3.3,
    quantizerType: 'mid-tread',
    antiAliasing: false,
    reconstruction: 'zoh'
  },
  antialiasing: {
    ...defaults,
    waveform: 'two-tone',
    amplitude: 2.0,
    frequency: 100,
    phaseDeg: 0,
    dcOffset: 0,
    amplitude2: 1.2,
    frequency2: 750,
    sampleRate: 1000,
    durationMs: 30,
    bits: 6,
    vMin: -3.3,
    vMax: 3.3,
    quantizerType: 'mid-tread',
    antiAliasing: true,
    cutoffHz: 350,
    reconstruction: 'sinc'
  }
};

function assertFinite(value, code) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new RangeError(code);
  }
}

export function validateParams(raw = {}) {
  const p = { ...defaults, ...raw };
  if (!WAVEFORMS.includes(p.waveform)) throw new RangeError('INVALID_WAVEFORM');
  if (!QUANTIZER_TYPES.includes(p.quantizerType)) throw new RangeError('INVALID_QUANTIZER');
  if (!RECONSTRUCTIONS.includes(p.reconstruction)) throw new RangeError('INVALID_RECONSTRUCTION');

  assertFinite(p.amplitude, 'INVALID_AMPLITUDE');
  assertFinite(p.frequency, 'INVALID_FREQUENCY');
  assertFinite(p.phaseDeg, 'INVALID_PHASE');
  assertFinite(p.dcOffset, 'INVALID_DC');
  assertFinite(p.amplitude2, 'INVALID_AMPLITUDE2');
  assertFinite(p.frequency2, 'INVALID_FREQUENCY2');
  assertFinite(p.sampleRate, 'INVALID_SAMPLE_RATE');
  assertFinite(p.durationMs, 'INVALID_DURATION');
  assertFinite(p.vMin, 'INVALID_RANGE');
  assertFinite(p.vMax, 'INVALID_RANGE');
  assertFinite(p.cutoffHz, 'INVALID_CUTOFF');

  if (p.amplitude < LIMITS.minAmplitude || p.amplitude > LIMITS.maxAmplitude) throw new RangeError('INVALID_AMPLITUDE');
  if (p.frequency < LIMITS.minFreq || p.frequency > LIMITS.maxFreq) throw new RangeError('INVALID_FREQUENCY');
  if (p.phaseDeg < -360 || p.phaseDeg > 360) throw new RangeError('INVALID_PHASE');
  if (p.amplitude2 < 0 || p.amplitude2 > LIMITS.maxAmplitude) throw new RangeError('INVALID_AMPLITUDE2');
  if (p.frequency2 < LIMITS.minFreq || p.frequency2 > LIMITS.maxFreq) throw new RangeError('INVALID_FREQUENCY2');
  if (p.sampleRate < LIMITS.minSampleRate || p.sampleRate > LIMITS.maxSampleRate) throw new RangeError('INVALID_SAMPLE_RATE');
  if (p.durationMs < LIMITS.minDurationMs || p.durationMs > LIMITS.maxDurationMs) throw new RangeError('INVALID_DURATION');
  if (!Number.isInteger(p.bits) || p.bits < LIMITS.minBits || p.bits > LIMITS.maxBits) throw new RangeError('INVALID_BITS');
  if (!(p.vMax > p.vMin)) throw new RangeError('INVALID_RANGE');
  if (p.cutoffHz <= 0 || p.cutoffHz > LIMITS.maxSampleRate * 5) throw new RangeError('INVALID_CUTOFF');

  const durationSec = p.durationMs / 1000;
  const sampleCount = Math.floor(durationSec * p.sampleRate + 1e-12) + 1;
  if (sampleCount < 4) throw new RangeError('TOO_FEW_SAMPLES');
  if (sampleCount > LIMITS.maxSamples) throw new RangeError('TOO_MANY_SAMPLES');

  return {
    ...p,
    antiAliasing: Boolean(p.antiAliasing),
    durationSec,
    sampleCount
  };
}

/** Complex frequency response of a 2nd-order Butterworth low-pass filter at f / fc. */
export function butterworth2Response(freqHz, cutoffHz) {
  const u = freqHz / cutoffHz;
  const reDen = 1 - u * u;
  const imDen = Math.SQRT2 * u;
  const mag2 = reDen * reDen + imDen * imDen;
  return {
    mag: 1 / Math.sqrt(mag2),
    phaseRad: -Math.atan2(imDen, reDen)
  };
}

/** Evaluate continuous-time input signal (with optional steady-state 2nd-order Butterworth AAF). */
export function evaluateInput(t, params) {
  const {
    waveform,
    amplitude,
    frequency,
    phaseDeg,
    dcOffset,
    amplitude2,
    frequency2,
    antiAliasing,
    cutoffHz
  } = params;
  const phi = (phaseDeg * Math.PI) / 180;

  const evalHarmonic = (amp, freq, phase) => {
    if (amp === 0) return 0;
    if (!antiAliasing) {
      return amp * Math.sin(2 * Math.PI * freq * t + phase);
    }
    const { mag, phaseRad } = butterworth2Response(freq, cutoffHz);
    return amp * mag * Math.sin(2 * Math.PI * freq * t + phase + phaseRad);
  };

  if (waveform === 'sine') {
    return dcOffset + evalHarmonic(amplitude, frequency, phi);
  }
  if (waveform === 'two-tone') {
    return dcOffset + evalHarmonic(amplitude, frequency, phi) + evalHarmonic(amplitude2, frequency2, 0);
  }
  if (waveform === 'triangle') {
    // Odd harmonics: (8/pi^2) * sum_{m=0}^K (-1)^m / (2m+1)^2 * sin((2m+1)*w*t + phase)
    let sum = 0;
    const harmonics = 35;
    for (let m = 0; m < harmonics; m++) {
      const k = 2 * m + 1;
      const coeff = ((m % 2 === 0 ? 1 : -1) * 8) / (Math.PI * Math.PI * k * k);
      sum += evalHarmonic(amplitude * coeff, k * frequency, k * phi);
    }
    return dcOffset + sum;
  }
  // Sawtooth: (2/pi) * sum_{k=1}^K (-1)^(k+1) / k * sin(k*(w*t + phi))
  let sum = 0;
  const harmonics = 45;
  for (let k = 1; k <= harmonics; k++) {
    const coeff = ((k % 2 === 1 ? 1 : -1) * 2) / (Math.PI * k);
    sum += evalHarmonic(amplitude * coeff, k * frequency, k * phi);
  }
  return dcOffset + sum;
}

/**
 * Classical uniform ADC quantizer with delta = (vMax - vMin) / 2^bits.
 * - mid-tread: y_k = vMin + k * delta, k = clip(round((x - vMin) / delta), 0, L - 1)
 * - mid-rise:  y_k = vMin + (k + 0.5) * delta, k = clip(floor((x - vMin) / delta), 0, L - 1)
 * - truncate:  y_k = vMin + k * delta, k = clip(floor((x - vMin) / delta), 0, L - 1)
 */
export function quantizeClassical(values, { vMin, vMax, bits, quantizerType }) {
  const levels = 2 ** bits;
  const fsr = vMax - vMin;
  const delta = fsr / levels;

  const quantizeOne = x => {
    const u = (x - vMin) / delta;
    let rawIndex;
    if (quantizerType === 'mid-tread') {
      rawIndex = Math.floor(u + 0.5);
    } else {
      rawIndex = Math.floor(u);
    }
    const code = Math.max(0, Math.min(levels - 1, rawIndex));
    const quantized = quantizerType === 'mid-rise'
      ? vMin + (code + 0.5) * delta
      : vMin + code * delta;
    const error = quantized - x;
    const saturated = x < vMin || x > vMax;
    const binary = code.toString(2).padStart(bits, '0');
    return { value: quantized, code, binary, error, saturated };
  };

  if (Array.isArray(values)) {
    const items = values.map(quantizeOne);
    return {
      values: items.map(i => i.value),
      codes: items.map(i => i.code),
      binaries: items.map(i => i.binary),
      errors: items.map(i => i.error),
      saturated: items.map(i => i.saturated),
      levels,
      delta,
      fsr
    };
  }
  return { ...quantizeOne(values), levels, delta, fsr };
}

/** Exact analytical aliased frequency in [0, fs / 2]. */
export function aliasedFrequency(freqHz, sampleRate) {
  return Math.abs(freqHz - sampleRate * Math.round(freqHz / sampleRate));
}

function nextPow2(n) {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

/** Compute single-sided amplitude spectrum in dBFS using Hann window and core fft(). */
export function computeSpectrum(signal, sampleRate, fullScalePeak) {
  const n = signal.length;
  const nFft = Math.max(256, nextPow2(n));
  const windowed = new Array(nFft).fill(0);
  let winSum = 0;
  for (let i = 0; i < n; i++) {
    const w = n > 1 ? 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1))) : 1;
    windowed[i] = signal[i] * w;
    winSum += w;
  }
  const spec = fft(windowed);
  const half = nFft / 2;
  const ref = Math.max(fullScalePeak, 1e-12);
  const bins = [];
  for (let k = 0; k <= half; k++) {
    const mag = Math.hypot(spec[k].re, spec[k].im);
    const scale = k === 0 || k === half ? 1 : 2;
    const amp = (scale * mag) / Math.max(winSum, 1e-12);
    const dbfs = 20 * Math.log10(Math.max(amp / ref, 1e-7));
    bins.push({
      freqHz: (k * sampleRate) / nFft,
      amp,
      dbfs: Math.max(-140, dbfs)
    });
  }
  return bins;
}

function sinc(u) {
  if (Math.abs(u) < 1e-9) return 1;
  const pu = Math.PI * u;
  return Math.sin(pu) / pu;
}

export function reconstructSignal(tGrid, sampleTimes, quantizedValues, sampleRate, mode) {
  const nSamples = quantizedValues.length;
  if (mode === 'zoh') {
    return tGrid.map(t => {
      const idx = Math.min(nSamples - 1, Math.max(0, Math.floor(t * sampleRate + 1e-12)));
      return quantizedValues[idx];
    });
  }
  // Sinc interpolation over finite window
  return tGrid.map(t => {
    let acc = 0;
    for (let n = 0; n < nSamples; n++) {
      acc += quantizedValues[n] * sinc((t - sampleTimes[n]) * sampleRate);
    }
    return acc;
  });
}

export function simulate(raw = {}) {
  const params = validateParams(raw);
  const {
    waveform,
    amplitude,
    frequency,
    amplitude2,
    frequency2,
    sampleRate,
    durationSec,
    sampleCount,
    bits,
    vMin,
    vMax,
    quantizerType,
    reconstruction
  } = params;

  // Continuous-time reference grid
  const contN = LIMITS.continuousPoints;
  const contDt = durationSec / contN;
  const contFs = 1 / contDt;
  const tCont = new Array(contN);
  const xCont = new Array(contN);
  for (let i = 0; i < contN; i++) {
    const t = i * contDt;
    tCont[i] = t;
    xCont[i] = evaluateInput(t, params);
  }

  // Sampled instants
  const tSamples = new Array(sampleCount);
  const xSamples = new Array(sampleCount);
  for (let n = 0; n < sampleCount; n++) {
    const t = n / sampleRate;
    tSamples[n] = t;
    xSamples[n] = evaluateInput(t, params);
  }

  // Quantization
  const q = quantizeClassical(xSamples, { vMin, vMax, bits, quantizerType });

  // Reconstruction onto continuous grid
  const xRecon = reconstructSignal(tCont, tSamples, q.values, sampleRate, reconstruction);

  // Metrics
  let sumErr = 0;
  let sumErrSq = 0;
  let sumSig = 0;
  let satCount = 0;
  for (let n = 0; n < sampleCount; n++) {
    sumErr += q.errors[n];
    sumErrSq += q.errors[n] * q.errors[n];
    sumSig += xSamples[n];
    if (q.saturated[n]) satCount++;
  }
  const meanError = sumErr / sampleCount;
  const rmsError = Math.sqrt(sumErrSq / sampleCount);
  const theoreticalRmsError = q.delta / Math.sqrt(12);
  const meanSig = sumSig / sampleCount;
  let sumSigAcSq = 0;
  for (let n = 0; n < sampleCount; n++) {
    const d = xSamples[n] - meanSig;
    sumSigAcSq += d * d;
  }
  const sigPower = sumSigAcSq / sampleCount;
  const noisePower = sumErrSq / sampleCount;
  const measuredSqnrDb = noisePower > 0 && sigPower > 0
    ? 10 * Math.log10(sigPower / noisePower)
    : Infinity;
  const theoreticalSqnrDb = 6.020599913279624 * bits + 1.7609125905568124;
  const enob = Number.isFinite(measuredSqnrDb)
    ? (measuredSqnrDb - 1.7609125905568124) / 6.020599913279624
    : bits;

  const nyquistFreq = sampleRate / 2;
  const fMaxFundamental = waveform === 'two-tone'
    ? Math.max(frequency, frequency2)
    : frequency;
  const aliasFreq1 = aliasedFrequency(frequency, sampleRate);
  const aliasFreq2 = waveform === 'two-tone' ? aliasedFrequency(frequency2, sampleRate) : null;
  const nyquistRatio = sampleRate / fMaxFundamental;
  const isAliased = fMaxFundamental > nyquistFreq;

  // Transfer curve points for ADC characteristic plot
  const transferSamples = 400;
  const pad = q.delta * 1.25;
  const xMinPlot = vMin - pad;
  const xMaxPlot = vMax + pad;
  const transferCurve = [];
  for (let i = 0; i <= transferSamples; i++) {
    const x = xMinPlot + ((xMaxPlot - xMinPlot) * i) / transferSamples;
    const qx = quantizeClassical(x, { vMin, vMax, bits, quantizerType });
    transferCurve.push({ x, y: qx.value, err: qx.error });
  }

  // Spectra (dBFS relative to FSR / 2)
  const fsPeak = q.fsr / 2;
  const sampledSpectrum = computeSpectrum(q.values, sampleRate, fsPeak);
  const idealSampledSpectrum = computeSpectrum(xSamples, sampleRate, fsPeak);
  const contSpectrum = computeSpectrum(xCont, contFs, fsPeak)
    .filter(b => b.freqHz <= Math.max(sampleRate * 1.25, fMaxFundamental * 1.5));

  const samples = tSamples.map((t, n) => ({
    index: n,
    timeMs: t * 1000,
    analog: xSamples[n],
    quantized: q.values[n],
    error: q.errors[n],
    code: q.codes[n],
    binary: q.binaries[n],
    saturated: q.saturated[n]
  }));

  return {
    params,
    timeMsCont: tCont.map(t => t * 1000),
    xCont,
    xRecon,
    samples,
    transferCurve,
    spectra: {
      sampled: sampledSpectrum,
      idealSampled: idealSampledSpectrum,
      continuous: contSpectrum
    },
    metrics: {
      levels: q.levels,
      delta: q.delta,
      fsr: q.fsr,
      sampleCount,
      bitRateBps: bits * sampleRate,
      nyquistFreq,
      nyquistRatio,
      aliasFreq1,
      aliasFreq2,
      isAliased,
      meanError,
      rmsError,
      theoreticalRmsError,
      measuredSqnrDb,
      theoreticalSqnrDb,
      enob,
      saturationPct: (100 * satCount) / sampleCount,
      saturatedCount: satCount
    }
  };
}
