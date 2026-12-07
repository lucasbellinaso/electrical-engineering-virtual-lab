import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaults,
  presets,
  quantizeClassical,
  aliasedFrequency,
  butterworth2Response,
  simulate
} from '../simulators/signal-processing/adc-sampling-quantization/model.js';

test('mid-tread quantizer has exact zero level on symmetric range and bounds error by delta/2', () => {
  const q0 = quantizeClassical(0, { vMin: -4, vMax: 4, bits: 3, quantizerType: 'mid-tread' });
  assert.equal(q0.delta, 1);
  assert.equal(q0.levels, 8);
  assert.equal(q0.code, 4);
  assert.equal(q0.binary, '100');
  assert.equal(q0.value, 0);
  assert.equal(q0.error, 0);

  const xs = [-3.4, -2.1, -0.49, 0.49, 1.8, 2.9];
  const res = quantizeClassical(xs, { vMin: -4, vMax: 4, bits: 3, quantizerType: 'mid-tread' });
  res.errors.forEach(e => {
    assert.ok(Math.abs(e) <= res.delta / 2 + 1e-12, `error ${e} exceeded delta/2`);
  });
});

test('mid-rise quantizer places threshold at zero and offsets levels by delta/2', () => {
  const neg = quantizeClassical(-1e-6, { vMin: -4, vMax: 4, bits: 3, quantizerType: 'mid-rise' });
  const pos = quantizeClassical(1e-6, { vMin: -4, vMax: 4, bits: 3, quantizerType: 'mid-rise' });
  assert.equal(neg.code, 3);
  assert.equal(neg.value, -0.5);
  assert.equal(pos.code, 4);
  assert.equal(pos.value, 0.5);
  assert.ok(Math.abs(neg.error) <= 0.5 + 1e-12);
  assert.ok(Math.abs(pos.error) <= 0.5 + 1e-12);
});

test('truncate quantizer keeps error in [-delta, 0] and exhibits -delta/2 mean bias', () => {
  const res = simulate({
    ...defaults,
    waveform: 'sine',
    amplitude: 3.1,
    frequency: 113,
    sampleRate: 4000,
    durationMs: 100,
    bits: 4,
    vMin: -3.2,
    vMax: 3.2,
    quantizerType: 'truncate'
  });
  for (const s of res.samples) {
    assert.equal(s.saturated, false);
    assert.ok(s.error <= 1e-12 && s.error >= -res.metrics.delta - 1e-12);
  }
  const expectedBias = -res.metrics.delta / 2;
  assert.ok(Math.abs(res.metrics.meanError - expectedBias) < 0.05 * res.metrics.delta);
});

test('clipping saturates codes at 0 and 2^N - 1 and reports saturation percentage', () => {
  const res = simulate(presets.clipping);
  assert.ok(res.metrics.saturationPct > 0);
  for (const s of res.samples) {
    if (s.analog < res.params.vMin) {
      assert.equal(s.saturated, true);
      assert.equal(s.code, 0);
    } else if (s.analog > res.params.vMax) {
      assert.equal(s.saturated, true);
      assert.equal(s.code, res.metrics.levels - 1);
    } else {
      assert.equal(s.saturated, false);
    }
  }
});

test('aliasing frequency matches analytical folding and FFT peak matches aliased tone', () => {
  assert.equal(aliasedFrequency(850, 1000), 150);
  assert.equal(aliasedFrequency(1150, 1000), 150);
  assert.equal(aliasedFrequency(250, 1000), 250);

  const res = simulate({
    ...presets.aliasing,
    durationMs: 120,
    bits: 10
  });
  assert.equal(res.metrics.isAliased, true);
  assert.equal(res.metrics.aliasFreq1, 150);

  // Peak in quantized sampled spectrum (excluding DC bin 0) should be near 150 Hz
  const acBins = res.spectra.sampled.slice(1);
  const peak = acBins.reduce((best, b) => (b.dbfs > best.dbfs ? b : best), acBins[0]);
  assert.ok(Math.abs(peak.freqHz - 150) < 15, `expected FFT peak near 150 Hz, got ${peak.freqHz}`);
});

test('full-scale incoherent sine converges to classical SQNR = 6.02N + 1.76 dB and RMS = delta/sqrt(12)', () => {
  const res = simulate({
    ...defaults,
    waveform: 'sine',
    amplitude: 3.25,
    frequency: 137,
    sampleRate: 4096,
    durationMs: 250,
    bits: 8,
    vMin: -3.3,
    vMax: 3.3,
    quantizerType: 'mid-tread'
  });
  assert.equal(res.metrics.saturatedCount, 0);
  assert.ok(Math.abs(res.metrics.measuredSqnrDb - res.metrics.theoreticalSqnrDb) < 0.6);
  assert.ok(Math.abs(res.metrics.rmsError - res.metrics.theoreticalRmsError) < 0.05 * res.metrics.theoreticalRmsError);
});

test('2nd-order Butterworth anti-aliasing filter has -3.01 dB at cutoff and suppresses alias tone', () => {
  const atCutoff = butterworth2Response(500, 500);
  assert.ok(Math.abs(atCutoff.mag - Math.SQRT1_2) < 1e-12);

  const withoutAaf = simulate({ ...presets.antialiasing, antiAliasing: false });
  const withAaf = simulate({ ...presets.antialiasing, antiAliasing: true });
  const findNear250 = bins =>
    bins.filter(b => b.freqHz >= 210 && b.freqHz <= 290).reduce((m, b) => Math.max(m, b.dbfs), -140);

  const aliasBefore = findNear250(withoutAaf.spectra.sampled);
  const aliasAfter = findNear250(withAaf.spectra.sampled);
  assert.ok(aliasBefore - aliasAfter > 10, `expected >10 dB alias attenuation, got ${aliasBefore - aliasAfter}`);
});

test('rejects invalid parameters', () => {
  assert.throws(() => simulate({ ...defaults, vMin: 5, vMax: 5 }), /INVALID_RANGE/);
  assert.throws(() => simulate({ ...defaults, vMin: 5, vMax: -5 }), /INVALID_RANGE/);
  assert.throws(() => simulate({ ...defaults, bits: 0 }), /INVALID_BITS/);
  assert.throws(() => simulate({ ...defaults, bits: 13 }), /INVALID_BITS/);
  assert.throws(() => simulate({ ...defaults, sampleRate: 0 }), /INVALID_SAMPLE_RATE/);
  assert.throws(() => simulate({ ...defaults, amplitude: Number.NaN }), /INVALID_AMPLITUDE/);
  assert.throws(() => simulate({ ...defaults, sampleRate: 100000, durationMs: 100 }), /TOO_MANY_SAMPLES/);
});
