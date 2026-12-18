// Categoria "Medidas elétricas" da paleta do Fast Sim: conteúdo, rótulos nos 3 idiomas e busca.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FASTSIM_CATEGORIES } from '../assets/js/editor/domains/fastsim.js';
import { aliasMatches } from '../assets/js/editor/palette-aliases.js';

const loc = JSON.parse(readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8'));
const cat = (id) => FASTSIM_CATEGORIES.find((c) => c.id === id)?.types ?? [];
const fold = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

test('a categoria measures vem logo depois de electrical e reúne medidor de tensão, de corrente, valor eficaz e Clarke/Park', () => {
  const ids = FASTSIM_CATEGORIES.map((c) => c.id);
  assert.equal(ids.indexOf('measures'), ids.indexOf('electrical') + 1);
  assert.deepEqual(cat('measures'), ['voltmeter', 'ammeter', 'rms_mean', 'abc2dq']);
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
      'opt.rms_mean.window', 'opt.rms_mean.fullcycle', 'opt.rms_mean.halfcycle', 'opt.rms_mean.lowpass']) assert.ok(d[k], `${lang}: ${k}`);
  }
  assert.equal(loc['pt-BR']['cat.measures'], 'Medidas elétricas');
});

test('a busca acha o valor eficaz por RMS, eficaz e média', () => {
  for (const q of ['rms', 'eficaz', 'media', 'mean']) assert.ok(aliasMatches('rms_mean', fold(q), fold) || fold('rms_mean').includes(fold(q)), q);
});
