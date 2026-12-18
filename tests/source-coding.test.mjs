import test from 'node:test';
import assert from 'node:assert/strict';
import {
  entropy, kraftSum, averageLength, huffmanCode, prefixEncode, prefixDecode,
  quantizeFrequencies, arithmeticEncode, arithmeticDecode, arithmeticIntervalTrace
} from '../assets/js/core/source-coding.js';
import {mulberry32} from '../assets/js/core/random.js';

const close = (a, b, tol = 1e-12) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b} (tol ${tol})`);

function bruteForceOptimalLength(p) {
  // Exhaustive search over full binary trees, by repeated merging of every pair (small K only).
  const best = weights => {
    if (weights.length === 1) return 0;
    let min = Infinity;
    for (let i = 0; i < weights.length; i++) for (let j = i + 1; j < weights.length; j++) {
      const rest = weights.filter((_, k) => k !== i && k !== j);
      const merged = weights[i] + weights[j];
      min = Math.min(min, merged + best([...rest, merged]));
    }
    return min;
  };
  return best(p);
}

test('entropy: analytical values in bits', () => {
  close(entropy([0.5, 0.5]), 1);
  close(entropy([1, 1, 1, 1, 1, 1, 1, 1]), 3);
  close(entropy([0.5, 0.25, 0.125, 0.125]), 1.75);
  close(entropy([4, 0]), 0);
  const p = 0.1;
  close(entropy([1 - p, p]), -(p * Math.log2(p) + (1 - p) * Math.log2(1 - p)));
  close(entropy([2, 1, 1]), entropy([0.5, 0.25, 0.25]));
});

test('entropy: rejects invalid weights', () => {
  assert.throws(() => entropy([]), RangeError);
  assert.throws(() => entropy([0, 0]), RangeError);
  assert.throws(() => entropy([0.5, -0.1]), RangeError);
  assert.throws(() => entropy([NaN]), TypeError);
  assert.throws(() => entropy('ab'), TypeError);
});

test('Huffman: dyadic source reaches the entropy with Kraft equality', () => {
  const p = [0.5, 0.25, 0.125, 0.125];
  const code = huffmanCode(p);
  assert.deepEqual(code.lengths, [1, 2, 3, 3]);
  close(averageLength(p, code.lengths), entropy(p));
  close(kraftSum(code.lengths), 1);
});

test('Huffman: average length is optimal and within [H, H + 1) for random sources', () => {
  const random = mulberry32(7);
  for (let trial = 0; trial < 60; trial++) {
    const K = 2 + Math.floor(random() * 6);
    const w = Array.from({length: K}, () => 0.01 + random());
    const sum = w.reduce((a, b) => a + b, 0), p = w.map(x => x / sum);
    const {lengths, codewords} = huffmanCode(p);
    const L = averageLength(p, lengths), H = entropy(p);
    assert.ok(L >= H - 1e-12 && L < H + 1, `L=${L}, H=${H}`);
    close(L, bruteForceOptimalLength(p), 1e-9);
    close(kraftSum(lengths), 1, 1e-12); // Huffman trees are full binary trees.
    const sorted = [...codewords].sort();
    for (let i = 1; i < sorted.length; i++) assert.ok(!sorted[i].startsWith(sorted[i - 1]), 'prefix property');
  }
});

test('Huffman: deterministic tie-breaking and degenerate single symbol', () => {
  assert.deepEqual(huffmanCode([1, 1, 1, 1]).codewords, ['00', '01', '10', '11']);
  assert.deepEqual(huffmanCode([0.9, 0.1]).codewords, ['1', '0']);
  const single = huffmanCode([5]);
  assert.deepEqual(single.codewords, ['0']);
  assert.equal(single.merges.length, 0);
  assert.throws(() => huffmanCode([1, 0]), RangeError);
});

test('prefix code: encode/decode round trip and error handling', () => {
  const {codewords} = huffmanCode([5, 3, 1, 1]);
  const sequence = [0, 1, 2, 3, 0, 0, 1, 3, 2];
  const bits = prefixEncode(sequence, codewords);
  assert.deepEqual(prefixDecode(bits, codewords), sequence);
  assert.throws(() => prefixDecode('1', ['0', '10', '11']), RangeError);
  assert.throws(() => prefixEncode([0], ['0', '01']), RangeError);
  assert.throws(() => prefixEncode([3], ['0', '1']), RangeError);
});

test('quantizeFrequencies: exact total, positive counts and proportionality', () => {
  const f = quantizeFrequencies([0.9, 0.1], 65536);
  assert.equal(f[0] + f[1], 65536);
  close(f[1] / 65536, 0.1, 1e-4);
  const tiny = quantizeFrequencies([1, 1e-9, 1e-9], 1024);
  assert.equal(tiny.reduce((a, b) => a + b, 0), 1024);
  assert.ok(tiny.every(x => x >= 1));
  assert.deepEqual(quantizeFrequencies([2, 0, 2], 10).map(x => x > 0), [true, false, true]);
});

test('arithmetic coding: lossless round trip and length within ideal + 2 bits', () => {
  const random = mulberry32(2026);
  for (let trial = 0; trial < 200; trial++) {
    const K = 1 + Math.floor(random() * 12);
    const frequencies = Array.from({length: K}, () => 1 + Math.floor(random() * (random() < 0.3 ? 4 : 3000)));
    const N = Math.floor(random() * 600);
    const sequence = Array.from({length: N}, () => Math.floor(random() * K));
    const {bits, bitLength, idealBits} = arithmeticEncode(sequence, frequencies);
    assert.equal(bits.length, bitLength);
    assert.ok(bitLength <= idealBits + 2 + 1e-9, `bits ${bitLength} > ideal ${idealBits} + 2`);
    assert.deepEqual(arithmeticDecode(bits, frequencies, N), sequence);
  }
});

test('arithmetic coding: rate approaches the entropy of a skewed binary source', () => {
  const p = [0.9, 0.1], N = 20000, random = mulberry32(11);
  const sequence = Array.from({length: N}, () => (random() < p[0] ? 0 : 1));
  const frequencies = quantizeFrequencies(p, 65536);
  const {bitLength, idealBits} = arithmeticEncode(sequence, frequencies);
  const counts = [sequence.filter(s => s === 0).length, sequence.filter(s => s === 1).length];
  const expected = -(counts[0] * Math.log2(frequencies[0] / 65536) + counts[1] * Math.log2(frequencies[1] / 65536));
  close(idealBits, expected, 1e-6);
  assert.ok(Math.abs(bitLength / N - entropy(p)) < 0.02, `rate ${bitLength / N}`);
  assert.deepEqual(arithmeticDecode(arithmeticEncode(sequence, frequencies).bits, frequencies, N), sequence);
});

test('arithmetic coding: rejects symbols with zero frequency and invalid totals', () => {
  assert.throws(() => arithmeticEncode([1], [3, 0]), RangeError);
  assert.throws(() => arithmeticEncode([0], [2 ** 31]), RangeError);
  assert.throws(() => arithmeticDecode('2', [1, 1], 1), TypeError);
});

test('interval trace: widths are products of probabilities and intervals are nested', () => {
  const trace = arithmeticIntervalTrace([0, 1, 2, 0], [2, 1, 1], 4);
  const p = [0.5, 0.25, 0.25];
  let width = 1;
  trace.forEach((step, k) => {
    close(step.high - step.low, width, 1e-15);
    width *= p[[0, 1, 2, 0][k]];
    close(step.nextHigh - step.nextLow, width, 1e-15);
    assert.ok(step.nextLow >= step.low && step.nextHigh <= step.high);
    close(step.informationBits, -Math.log2(width), 1e-12);
  });
});
