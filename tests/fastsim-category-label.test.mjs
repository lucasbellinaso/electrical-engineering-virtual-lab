// Paleta do FastSim: a categoria de id `machines` tem o rótulo «Cargas e Geradores» nos três idiomas (o id não muda).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getSpec } from '../assets/js/editor/domains/fastsim.js';

const locales = JSON.parse(readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8'));

test('cat.machines tem o novo rótulo em pt-BR, en e es', () => {
  assert.equal(locales['pt-BR']['cat.machines'], 'Cargas e Geradores');
  assert.equal(locales.en['cat.machines'], 'Loads and Generators');
  assert.equal(locales.es['cat.machines'], 'Cargas y Generadores');
});

test('o id da categoria continua machines', () => {
  for (const kind of ['induction_motor', 'dc_machine', 'pmsm', 'pv_generator']) assert.equal(getSpec(kind).cat, 'machines');
});

test('o nome antigo não resta nos textos da interface', () => {
  const text = JSON.stringify(locales);
  assert.ok(!/Máquinas e Geradores|Machines and Generators|Máquinas y Generadores/.test(text));
});
