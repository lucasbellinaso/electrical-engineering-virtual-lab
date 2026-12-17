import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {aliasMatches} from '../assets/js/editor/palette-aliases.js';

const locales = JSON.parse(readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8'));
const fold = (x) => x.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const found = (type, q) => aliasMatches(type, fold(q), fold);

test('Sonda na paleta: rótulo, dica e mensagens nos três idiomas', () => {
  for (const lang of ['pt-BR', 'en', 'es']) {
    for (const k of ['palette.probe', 'palette.probeTip', 'tip.probe', 'probe.pickNone', 'probe.hint', 'probe.menu']) assert.ok(locales[lang][k], `${lang} ${k}`);
    assert.match(locales[lang]['tip.probe'], /Scope/);
  }
  assert.equal(locales['pt-BR']['palette.probe'], 'Sonda');
  assert.equal(locales.es['palette.probe'], 'Sonda');
  assert.equal(locales.en['palette.probe'], 'Probe');
  assert.equal(locales['pt-BR']['type.probe'], 'Scope');   // o Scope atual segue com o nome
});

test('busca da paleta: Sonda e Scope acham por sonda, probe, scope e osciloscópio', () => {
  for (const q of ['sonda', 'probe', 'ponta de prova', 'scope', 'osciloscópio', 'oscilloscope']) assert.ok(found('wire-probe', q), `Sonda ~ ${q}`);
  for (const q of ['scope', 'osciloscopio', 'oscilloscope']) assert.ok(found('probe', q), `Scope ~ ${q}`);
  assert.ok(!found('probe', 'sonda'));
});

test('a Sonda da paleta usa a mesma lógica da sonda de fio (model.probes), sem tipo novo', () => {
  const app = readFileSync(new URL('../experiments/fast-sim/app.js', import.meta.url), 'utf8');
  assert.match(app, /view\.setTool\('pick'/);
  assert.match(app, /toggleProbeAt\(net\.id\)/);
  assert.equal((app.match(/model\.probes = \[\.\.\.list, p\]/g) ?? []).length, 1);   // um só ponto cria a entrada
});
