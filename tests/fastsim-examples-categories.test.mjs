import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {EXAMPLES, EXAMPLE_CATEGORIES} from '../experiments/fast-sim/examples.js';
import {placeSubmenu} from '../assets/js/ui/figures/context-menu.js';

const loc = JSON.parse(readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8'));

test('FastSim examples: each one has a known category and every category has a name in pt-BR, en and es', () => {
  for (const ex of EXAMPLES) assert.ok(EXAMPLE_CATEGORIES.includes(ex.category), `${ex.id}: ${ex.category}`);
  for (const cat of EXAMPLE_CATEGORIES) {
    assert.ok(EXAMPLES.some((e) => e.category === cat), `empty category ${cat}`);
    for (const l of ['pt-BR', 'en', 'es']) assert.ok(loc[l][`example.cat.${cat}`], `${l} example.cat.${cat}`);
  }
  assert.equal(new Set(EXAMPLE_CATEGORIES).size, EXAMPLE_CATEGORIES.length);
});

test('FastSim examples: the published-article example is under Papers', () => {
  assert.equal(EXAMPLES.find((e) => e.id === 'pv-boost-mrac').category, 'papers');
  assert.deepEqual(EXAMPLES.filter((e) => e.category === 'live').map((e) => e.id).sort(), ['buck-live', 'inverter-motor-live', 'pv-generator-live', 'widgets-xy']);
  assert.equal(EXAMPLES.find((e) => e.id === 'pv-generator').category, 'models');
});

test('submenu placement: to the right of the menu, flipped to the left near the edge, always inside the window', () => {
  const base = {parent: {left: 100, right: 300}, row: {top: 200}, w: 200, h: 150, vw: 1000, vh: 800};
  const right = placeSubmenu(base);
  assert.ok(right.left >= 298 && right.left <= 300 && right.top === 194);
  const flipped = placeSubmenu({...base, parent: {left: 700, right: 900}});
  assert.ok(flipped.left + 200 <= 702, 'opens to the left of the menu');
  const low = placeSubmenu({...base, row: {top: 780}});
  assert.equal(low.top, 800 - 8 - 150);
  const narrow = placeSubmenu({...base, parent: {left: 8, right: 300}, w: 400, vw: 360});
  assert.ok(narrow.left >= 8 && narrow.left + 400 <= 360 + 400);
});
