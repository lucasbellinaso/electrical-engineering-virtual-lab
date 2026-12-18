// Categoria "Medidas elétricas" da paleta do Fast Sim: conteúdo, rótulos nos 3 idiomas e busca.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FASTSIM_CATEGORIES } from '../assets/js/editor/domains/fastsim.js';
import { aliasMatches } from '../assets/js/editor/palette-aliases.js';

const loc = JSON.parse(readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8'));
const cat = (id) => FASTSIM_CATEGORIES.find((c) => c.id === id)?.types ?? [];
const fold = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

test('a categoria measures vem logo depois de electrical e reúne medidor de tensão, de corrente, valor eficaz, medidor de potência e Clarke/Park', () => {
  const ids = FASTSIM_CATEGORIES.map((c) => c.id);
  assert.equal(ids.indexOf('measures'), ids.indexOf('electrical') + 1);
  assert.deepEqual(cat('measures'), ['voltmeter', 'ammeter', 'rms_mean', 'power_meter', 'power_split', 'harmonic_meter', 'pll', 'abc2dq']);
});

test('voltímetro, amperímetro e Clarke/Park saíram das categorias antigas; a Sonda não entra', () => {
  for (const t of ['voltmeter', 'ammeter']) assert.ok(!cat('electrical').includes(t), t);
  assert.ok(!cat('math').includes('abc2dq'));
  assert.ok(!cat('measures').includes('probe') && !cat('measures').includes('wire-probe'));
  assert.ok(cat('io').includes('probe') || !cat('measures').includes('probe'));
});

test('rótulos da categoria e do item nos 3 idiomas', () => {
  for (const lang of ['pt-BR', 'en', 'es']) {
    const d = loc[lang];
    for (const k of ['cat.measures', 'type.rms_mean', 'tip.rms_mean', 'palette.clarkepark', 'param.rms_mean.method', 'param.rms_mean.f1', 'param.rms_mean.tau', 'param.rms_mean.window',
      'type.power_meter', 'tip.power_meter', 'param.power_meter.input', 'param.power_meter.mode', 'param.power_meter.show_P', 'param.power_meter.show_cosphi', 'opt.power_meter.electrical', 'opt.power_meter.signals', 'opt.power_meter.ieee1459', 'type.power_split', 'tip.power_split', 'param.power_split.input', 'param.power_split.method', 'param.power_split.show_P1', 'param.power_split.show_cosphi', 'opt.power_split.ieee1459', 'opt.power_split.fryze', 'opt.power_split.budeanu', 'type.harmonic_meter', 'tip.harmonic_meter', 'param.harmonic_meter.input', 'param.harmonic_meter.hmaxList', 'param.harmonic_meter.thdmethod', 'param.harmonic_meter.IL', 'param.harmonic_meter.show_mag', 'param.harmonic_meter.show_f1out', 'opt.harmonic_meter.custom', 'opt.harmonic_meter.total',
      'opt.rms_mean.window', 'opt.rms_mean.fullcycle', 'opt.rms_mean.halfcycle', 'opt.rms_mean.lowpass']) assert.ok(d[k], `${lang}: ${k}`);
  }
  assert.equal(loc['pt-BR']['cat.measures'], 'Medidas elétricas');
});

test('a busca acha o valor eficaz por RMS, eficaz e média', () => {
  for (const q of ['rms', 'eficaz', 'media', 'mean']) assert.ok(aliasMatches('rms_mean', fold(q), fold) || fold('rms_mean').includes(fold(q)), q);
});

test('a busca acha o medidor de potência por wattímetro, potência, fator de potência, cos φ, energia e kWh', () => {
  for (const q of ['wattimetro', 'potencia', 'fator de potencia', 'power factor', 'cos φ', 'energia', 'kwh', 'wm']) assert.ok(aliasMatches('power_meter', fold(q), fold), q);
});

test('a busca acha o separador de potências por IEEE 1459, Fryze, Budeanu e potência reativa', () => {
  for (const q of ['ieee 1459', 'fryze', 'budeanu', 'separador de potencias', 'reactive power', 'distorcao']) assert.ok(aliasMatches('power_split', fold(q), fold), q);
});

test('a busca acha o medidor de harmônicas por harmônicas, THD, TDD, FFT e IEEE 519', () => {
  for (const q of ['harmonicas', 'harmonics', 'armonicos', 'thd', 'tdd', 'distorcao harmonica', 'fft', 'ieee 519']) assert.ok(aliasMatches('harmonic_meter', fold(q), fold), q);
});
