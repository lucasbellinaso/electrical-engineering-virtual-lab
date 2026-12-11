import test from 'node:test';
import assert from 'node:assert/strict';
import {aliasMatches} from '../assets/js/editor/palette-aliases.js';
const fold = (x) => x.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
test('the switch is found by contatora / contator / chave', () => {
  for (const q of ['contatora', 'contato', 'chave']) assert.ok(aliasMatches('switch', q, fold), q);
  assert.ok(!aliasMatches('resistor', 'contatora', fold));
});
