// Etapa L2a: auditoria do catálogo de compatibilidade SEP contra o registro de tipos, e compatibilidade por representação.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry} from '../assets/js/editor/document.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {SEP_COMPAT, SEP_NEUTRAL, SEP_REGION_TYPE, classifyType, compatibility, compatibilityInfo, compatibleVariants, itemTypes, sepLibrary, SEP_LIBRARY_LAYOUT} from '../assets/js/editor/regions.js';
import {REGION_MESSAGES} from '../assets/js/editor/region-messages.js';
import {readFileSync} from 'node:fs';

const reg = createRegistry([fastsimDomain]);
const known = reg.typeNames({includeHidden: true});

test('todo tipo registrado está no catálogo SEP ou na lista neutra explícita (novos componentes exigem decisão)', () => {
  const unclassified = known.filter((t) => classifyType(t) === 'unclassified');
  assert.deepEqual(unclassified, [], `classifique em SEP_COMPAT ou SEP_NEUTRAL: ${unclassified.join(', ')}`);
});
test('a lista neutra só cita tipos registrados, sem repetição, e nenhum tipo está no catálogo e na lista neutra', () => {
  const set = new Set(known), neutral = Object.values(SEP_NEUTRAL).flat();
  assert.deepEqual(neutral.filter((t, i) => neutral.indexOf(t) !== i), [], 'tipos repetidos na lista neutra');
  assert.deepEqual(neutral.filter((t) => !set.has(t)), []);
  const cat = new Set(SEP_COMPAT.flatMap(itemTypes));
  assert.deepEqual(neutral.filter((t) => cat.has(t)), []);
});
test('o catálogo só cita tipos registrados', () => {
  const set = new Set(known);
  for (const it of SEP_COMPAT) for (const t of itemTypes(it)) assert.ok(set.has(t) || t === SEP_REGION_TYPE, `${it.id}: ${t}`);
});
test('compatibilityInfo informa a procedência; tipo não classificado fica fora da região (D5) e livre fora dela', () => {
  assert.equal(compatibilityInfo('resistor', null).source, 'catalog');
  assert.equal(compatibilityInfo('gain', {analysis: 'power-flow'}).source, 'neutral');
  const x = compatibilityInfo('custom_lib_part', {analysis: 'power-flow'});
  assert.deepEqual([x.ok, x.reason, x.source], [false, 'no-sep-profile', 'unclassified']);   // D5: sem declaração SEP, não entra na região
  assert.deepEqual(compatibilityInfo('custom_lib_part', null), {ok: true, source: 'unclassified'}, 'fora da região nada muda');
});
test('representação: itens com restrição declarada são recusados com motivo; sem declaração nada é presumido', () => {
  const cat = [{id: 'x', group: 'loads', ref: 'x1', scope: 'shared', analyses: ['power-flow'], symbol: null, variants: {x1: ['power-flow'], x3: ['power-flow']}, variantRepresentations: {x3: ['abc']}}];
  const region = (representation) => ({id: 'SEP1', analysis: 'power-flow', mode: 'steady', representation});
  assert.deepEqual(compatibility('x1', region('single'), cat), {ok: true});
  assert.deepEqual(compatibility('x3', region('abc'), cat), {ok: true});
  assert.deepEqual(compatibility('x3', region('single'), cat), {ok: false, reason: 'representation-incompatible'});
  assert.deepEqual(compatibleVariants('x1', region('single'), cat), ['x1']);
  assert.equal(compatibility('x3', null, cat).ok, true);   // fora de região, sem restrição
  for (const r of Object.values(REGION_MESSAGES)) assert.ok(r['representation-incompatible']);
});
test('o catálogo atual não restringe representação (nenhuma combinação foi presumida)', () => {
  assert.ok(SEP_COMPAT.every((i) => !i.representations && !i.variantRepresentations));
});
test('todo motivo de recusa tem texto nos três idiomas da paleta', () => {
  const loc = JSON.parse(readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8'));
  for (const lang of ['pt-BR', 'en', 'es']) for (const code of ['needs-region', 'analysis-incompatible', 'representation-incompatible', 'no-nesting', 'not-implemented']) assert.ok(loc[lang]['sep.reason.' + code], `${lang} ${code}`);
});
test('Conversores: uma só entrada de fronteira na biblioteca SEP, igual dentro e fora da região, habilitada com Agrupar e Separar (mux/demux de condutores ABC)', () => {
  const region = {id: 'SEP1', analysis: 'power-flow', mode: 'steady', representation: 'positive'};
  for (const r of [null, region]) {
    const found = sepLibrary(r, {known: new Set(known)}).flatMap((g) => g.items).filter((i) => i.id === 'converters');
    assert.equal(found.length, 1);
    assert.equal(found[0].enabled, true);
    assert.deepEqual(found[0].variants, ['mux', 'demux', 'phase_order', 'phase_select']);
  }
  assert.equal(SEP_COMPAT.find((i) => i.id === 'converters').scope, 'boundary');
  assert.ok(SEP_LIBRARY_LAYOUT.flatMap((g) => g.ids).includes('converters'));
});
