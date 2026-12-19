// Gerador de código da lista "Análises" (assets/js/ui/analysis-snippets.js): texto inserido no script de saída.
import test from 'node:test';
import assert from 'node:assert/strict';
import { analysisCode } from '../assets/js/ui/analysis-snippets.js';

const tx = (k, p = {}) => `${k}${p.sig ? `(${p.sig})` : ''}`;

test('FFT: chamada mínima e com opções (a escala de amplitude não existe)', () => {
  assert.deepEqual(analysisCode('fft', { signal: 'vo', time: 't' }, tx), ['% analysis.cFft(vo)', 'figure;', 'fftplot(t, vo);']);
  const l = analysisCode('fft', { signal: 'vo', time: 't', window: 'hann', tstart: 0.01, fmax: 5000, fscale: 'log' }, tx);
  assert.equal(l[2], "fftplot(t, vo, 'window', 'hann', 'tstart', 0.01, 'fmax', 5000, 'scale', 'log');");
  assert.ok(!analysisCode('fft', { signal: 'vo', fscale: 'linear' }, tx)[2].includes('scale'));
});
test('THD: f1 obrigatório, N padrão 10', () => {
  assert.equal(analysisCode('thd', { signal: 'i', f1: 60 }, tx)[2], 'thd(t, i, 60, 10);');
  assert.equal(analysisCode('thd', { signal: 'i', f1: 60, nharm: 5, tstart: 0.1 }, tx)[2], "thd(t, i, 60, 5, 'tstart', 0.1);");
  assert.throws(() => analysisCode('thd', { signal: 'i' }, tx), (e) => e.field === 'f1');
  assert.throws(() => analysisCode('thd', { signal: 'i', f1: -1 }, tx), (e) => e.field === 'f1');
});
test('medidas e frequência', () => {
  const m = analysisCode('measures', { signal: 'vo', tstart: 0.02 }, tx);
  assert.equal(m[1], "[vo_rms, vo_avg, vo_pp] = winstats(t, vo, 'tstart', 0.02);");
  assert.match(m[2], /^fprintf\('analysis\.fmtMeasures\(vo\)\\n', vo_rms, vo_avg, vo_pp, 100\*vo_pp\/abs\(vo_avg\)\);$/);
  assert.equal(analysisCode('measures', { signal: 'vo', f: 50 }, tx)[1], "[vo_rms, vo_avg, vo_pp] = winstats(t, vo, 'f', 50);");
  assert.equal(analysisCode('freq', { signal: 'vo', method: 'fft' }, tx)[1], "[vo_f, vo_T] = sigfreq(t, vo, 'method', 'fft');");
});
test('entradas inválidas', () => {
  assert.throws(() => analysisCode('fft', { signal: '1x' }, tx), (e) => e.field === 'signal');
  assert.throws(() => analysisCode('fft', { signal: 'v', tstart: NaN }, tx), (e) => e.field === 'tstart');
  assert.throws(() => analysisCode('nada', { signal: 'v' }, tx));
});
