import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {categoryIds, matchesCategory, validCategories, featuredSlides} from '../assets/js/catalog.js';

const read = path => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const catalog = read('data/simulators.json');
const known = new Set(read('data/categories.json').map(c => c.id));
const fast = catalog.find(s => s.id === 'fast-sim');

test('FastSim belongs to both categories but is one entry in the complete catalog', () => {
  assert.deepEqual(categoryIds(fast), ['power-electronics', 'programming-design']);
  for (const id of ['', 'power-electronics', 'programming-design']) {
    assert.equal(catalog.filter(s => matchesCategory(s, id) && s.id === fast.id).length, 1);
  }
  assert.equal(matchesCategory(fast, 'analog-electronics'), false);
  assert.equal(catalog.filter(s => matchesCategory(s, '')).length, catalog.length);
  assert.equal(new Set(catalog.map(s => s.id)).size, catalog.length);
  for (const id of categoryIds(fast)) {
    const primaryCount = catalog.filter(s => s.category === id).length;
    const extraCount = catalog.filter(s => s.category !== id && s.additionalCategories?.includes(id)).length;
    assert.equal(catalog.filter(s => matchesCategory(s, id)).length, primaryCount + extraCount);
  }
});

test('category validation supports existing single-category entries and rejects malformed memberships', () => {
  assert.ok(catalog.every(s => validCategories(s, known)));
  const entry = {category: 'power-electronics'};
  assert.deepEqual(categoryIds(entry), ['power-electronics']);
  assert.ok(validCategories(entry, known));
  for (const additionalCategories of ['programming-design', null, ['unknown'], ['power-electronics'], ['programming-design', 'programming-design'], [123]]) {
    assert.equal(validCategories({...entry, additionalCategories}, known), false);
  }
  assert.equal(validCategories({category: 'unknown'}, known), false);
});

test('featured carousel order and FastSim thumbnail are preserved; unavailable entries are skipped', () => {
  assert.deepEqual(featuredSlides(catalog).map(s => s.id), ['script-studio', 'fast-sim', 'siso-design', 'mrac-design']);
  assert.equal(featuredSlides(catalog)[1].thumbnail, 'assets/images/fast-sim.webp');
  assert.deepEqual(featuredSlides(catalog.map(s => s.id === fast.id ? {...s, status: 'planned'} : s)).map(s => s.id), ['script-studio', 'siso-design', 'mrac-design']);
});

test('FastSim has the approved description and translations in all three languages', () => {
  assert.equal(fast.description['pt-BR'], 'Simulador multidomínio para eletrônica de potência, máquinas elétricas, sistemas de energia e controle. Integre modelos elétricos, mecânicos e térmicos, programe controladores em C ou EEVL Scripts e analise a resposta dinâmica dos sistemas.');
  for (const lang of ['en', 'es']) assert.match(fast.description[lang], /C .*EEVL Scripts/);
});
