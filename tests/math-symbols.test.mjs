import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as scripts from '../experiments/scripts/greek.js';
import { GREEK, GREEK_ENTRIES } from '../assets/js/math-notation/greek.js';
import { SYMBOL_GROUPS, SYMBOL_LANGUAGES } from '../assets/js/math-notation/symbols.js';
import { appendLectureText } from '../assets/js/lecture/rich-text.js';
import { lectureTextBox } from '../assets/js/lecture/text.js';
import { boxToMarkdown, setBoxMarkdown } from '../assets/js/lecture/text-box.js';

test('Caracteres especiais: um caractere por item, sem repetição no grupo, com nome nos três idiomas', () => {
  const items = SYMBOL_GROUPS.flatMap(group => group.items);
  // The ohm is a letter and a unit: it is in two groups.
  for (const group of SYMBOL_GROUPS) assert.equal(new Set(group.items.map(({ ch }) => ch)).size, group.items.length);
  for (const { ch, names } of items) {
    assert.equal([...ch].length, 1, ch);
    assert.equal(names.length, SYMBOL_LANGUAGES.length, ch);
    assert.ok(names.every(name => name.trim()), ch);
  }
  for (const ch of '±×÷·≈≠≤≥∞∂∇∫∑∏√→←↔⇒⇔∈∉⊂∪∩∀∃∠°′″µΩℒℱπΔ') assert.ok(items.some(item => item.ch === ch), ch);
});

test('Caracteres especiais: as letras gregas são as mesmas do EEVL Scripts', () => {
  assert.equal(scripts.GREEK, GREEK);
  assert.equal(scripts.GREEK_ENTRIES, GREEK_ENTRIES);
  const letters = SYMBOL_GROUPS.filter(({ id }) => id === 'lower' || id === 'upper').flatMap(({ items }) => items.map(({ ch }) => ch));
  assert.deepEqual(letters, GREEK_ENTRIES.map(({ ch }) => ch));
});

test('Lecture: um caractere no fim da caixa segue as marcas do último texto', () => {
  const append = source => { const content = lectureTextBox([]); setBoxMarkdown(content, source); appendLectureText(content, 'π𝒵'); return boxToMarkdown(content); };
  assert.equal(append('a\n- **b**'), 'a\n- **bπ𝒵**');
  assert.equal(append('[x](https://a.example)'), '[x](https://a.example)π𝒵');
  assert.equal(append(''), 'π𝒵');
  const cell = { tag: 'td', attrs: {}, children: ['R = 2 '] };
  assert.equal(appendLectureText(cell, 'Ω'), true);
  assert.deepEqual(cell.children, ['R = 2 Ω']);
  assert.equal(appendLectureText({ tag: 'table', attrs: {}, children: [] }, 'Ω'), false);
});
