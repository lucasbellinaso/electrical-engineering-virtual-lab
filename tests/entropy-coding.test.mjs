import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {bounds, presets, defaults, simulate, validate, textAlphabet, extensionLengths, sampleSource} from '../simulators/digital-communications/entropy-coding/model.js';

const close = (a, b, tol = 1e-12) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b} (tol ${tol})`);

test('all presets run losslessly and respect H ≤ L̄ < H + 1', () => {
  for (const [name, preset] of Object.entries(presets)) {
    const r = simulate(preset);
    assert.ok(r.huffman.roundTrip && r.arithmetic.roundTrip, name);
    assert.ok(r.huffman.averageLength >= r.entropy - 1e-12 && r.huffman.averageLength < r.entropy + 1, name);
    assert.ok(r.huffman.kraft <= 1 + 1e-12, name);
    assert.ok(r.arithmetic.bitLength <= r.arithmetic.idealBits + 2 + 1e-9, name);
  }
  assert.equal(defaults, presets.text);
});

test('dyadic source: Huffman efficiency is exactly 100 %', () => {
  const r = simulate(presets.dyadic);
  close(r.entropy, 1.75);
  close(r.huffman.averageLength, 1.75);
  close(r.huffman.efficiency, 1);
  assert.deepEqual(r.huffman.lengths, [1, 2, 3, 3]);
  assert.equal(r.fixedLength, 2);
});

test('uniform source: no compression below log2 K', () => {
  const r = simulate(presets.uniform);
  close(r.entropy, 3);
  close(r.huffman.averageLength, 3);
  assert.equal(r.huffman.bitLength, 3 * r.length);
  r.extension.forEach(row => close(row.perSymbol, 3, 1e-12));
});

test('skewed binary source: Huffman stuck at 1 bit, blocks and arithmetic approach H', () => {
  const r = simulate(presets.skewed);
  close(r.entropy, 0.4689955935892812, 1e-12);
  close(r.huffman.averageLength, 1);
  assert.ok(r.arithmetic.perSymbol < 0.53, `arithmetic ${r.arithmetic.perSymbol}`);
  const orders = r.extension.map(x => x.order);
  assert.deepEqual(orders, [1, 2, 3, 4]);
  // Analytical second extension: p = {0.81, 0.09, 0.09, 0.01} → lengths {1, 2, 3, 3}.
  close(r.extension[1].perSymbol, (0.81 * 1 + 0.09 * 2 + 0.09 * 3 + 0.01 * 3) / 2, 1e-12);
  r.extension.forEach(x => assert.ok(x.perSymbol >= r.entropy - 1e-12 && x.perSymbol < x.upperBound, `n=${x.order}`));
  for (let i = 1; i < r.extension.length; i++) assert.ok(r.extension[i].perSymbol <= r.extension[i - 1].perSymbol + 1e-12);
});

test('text mode: empirical alphabet, counts and 8-bit baseline', () => {
  const {alphabet, sequence} = textAlphabet('abracadabra');
  assert.deepEqual(alphabet.map(a => [a.symbol, a.count]), [['a', 5], ['b', 2], ['r', 2], ['c', 1], ['d', 1]]);
  assert.equal(sequence.length, 11);
  const r = simulate({mode: 'text', text: 'abracadabra'});
  assert.equal(r.baselineBits, 8);
  assert.equal(r.totals.baseline, 88);
  assert.equal(r.fixedLength, 3);
  assert.equal(r.huffman.bitLength, 23); // classical result for "abracadabra"
  close(r.entropy, r.empiricalEntropy);
  // Semi-static arithmetic model: ideal bits equal N·H of the empirical distribution.
  close(r.arithmetic.idealBits, r.length * r.entropy, 1e-9);
  assert.equal(simulate({mode: 'text', text: 'a ação é ótima'}).alphabet.find(a => a.symbol === ' ').label, '␣');
});

test('single-symbol message: H = 0 and degenerate 1-bit Huffman code', () => {
  const r = simulate({mode: 'text', text: 'zzzz'});
  assert.equal(r.entropy, 0);
  assert.deepEqual(r.huffman.codewords, ['0']);
  assert.equal(r.fixedLength, 1);
  assert.ok(r.arithmetic.roundTrip && r.arithmetic.bitLength <= 2);
});

test('memoryless source: normalization, reproducible sampling and empirical frequencies', () => {
  const p = validate({mode: 'memoryless', symbols: ['x', 'y'], probabilities: [3, 1], length: 100, seed: 5});
  close(p.probabilities[0], 0.75);
  assert.deepEqual(sampleSource([0.75, 0.25], 50, 9), sampleSource([0.75, 0.25], 50, 9));
  const r = simulate({mode: 'memoryless', symbols: ['x', 'y'], probabilities: [0.75, 0.25], length: 5000, seed: 3});
  assert.ok(Math.abs(r.alphabet[0].count / 5000 - 0.75) < 0.03);
  assert.equal(r.arithmetic.total, bounds.arithmeticTotal);
});

test('extension stops before exceeding the block alphabet limit', () => {
  const rows = extensionLengths(Array(20).fill(0.05));
  assert.deepEqual(rows.map(r => r.order), [1, 2]);
  assert.ok(rows.every(r => r.alphabetSize <= bounds.maxExtensionAlphabet));
});

test('invalid inputs report explicit codes', () => {
  const code = input => { try { simulate(input); return null; } catch (e) { return e.code; } };
  assert.equal(code({mode: 'x'}), 'MODE');
  assert.equal(code({mode: 'text', text: ''}), 'TEXT_EMPTY');
  assert.equal(code({mode: 'text', text: 'a'.repeat(2001)}), 'TEXT_TOO_LONG');
  const base = {mode: 'memoryless', symbols: ['A', 'B'], probabilities: [0.5, 0.5], length: 100, seed: 1};
  assert.equal(code({...base, symbols: ['A', 'A']}), 'SYMBOL_INVALID');
  assert.equal(code({...base, symbols: ['A', '']}), 'SYMBOL_INVALID');
  assert.equal(code({...base, symbols: Array(9).fill(0).map((_, i) => String(i)), probabilities: Array(9).fill(1)}), 'SYMBOL_COUNT');
  assert.equal(code({...base, probabilities: [0.5, 0]}), 'PROBABILITY_INVALID');
  assert.equal(code({...base, probabilities: [0.5, NaN]}), 'PROBABILITY_INVALID');
  assert.equal(code({...base, length: 5}), 'LENGTH_RANGE');
  assert.equal(code({...base, length: 100.5}), 'LENGTH_RANGE');
  assert.equal(code({...base, seed: 0}), 'SEED_RANGE');
});

test('locales: same keys and placeholders in pt-BR, en and es; error codes translated', async () => {
  const locales = JSON.parse(await readFile(new URL('../simulators/digital-communications/entropy-coding/locales.json', import.meta.url), 'utf8'));
  const keys = Object.keys(locales.en).sort();
  for (const lang of ['pt-BR', 'es']) {
    assert.deepEqual(Object.keys(locales[lang]).sort(), keys, lang);
    for (const key of keys) {
      const ph = s => (s.replace(/\$[^$]*\$/g, '').match(/\{\w+\}/g) || []).sort(); // ignore LaTeX braces
      assert.deepEqual(ph(locales[lang][key]), ph(locales.en[key]), `${lang}/${key}`);
      assert.equal((locales[lang][key].match(/\$/g) || []).length % 2, 0, `unbalanced math ${lang}/${key}`);
    }
  }
  for (const code of ['MODE', 'TEXT_EMPTY', 'TEXT_TOO_LONG', 'SYMBOL_COUNT', 'SYMBOL_INVALID', 'PROBABILITY_INVALID', 'LENGTH_RANGE', 'SEED_RANGE']) assert.ok(locales.en[`err${code}`], code);
});
