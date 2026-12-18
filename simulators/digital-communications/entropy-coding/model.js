/**
 * Entropy coding experiment: compares fixed-length, Huffman and arithmetic
 * coding of a text message (empirical model) or of a sequence drawn from a
 * discrete memoryless source (known model). Pure ESM without DOM.
 * Equations, assumptions and limits: docs/ENTROPY-CODING.md.
 */
import {
  entropy, huffmanCode, kraftSum, averageLength, prefixEncode, prefixDecode,
  quantizeFrequencies, arithmeticEncode, arithmeticDecode, arithmeticIntervalTrace
} from '../../../assets/js/core/source-coding.js';
import {mulberry32} from '../../../assets/js/core/random.js';

export const MODES = Object.freeze(['text', 'memoryless']);

export const bounds = Object.freeze({
  textLength: [1, 2000],
  symbols: [1, 8],
  symbolLabelLength: 3,
  length: [10, 5000],
  seed: [1, 2147483647],
  traceSteps: 8,
  previewSymbols: 32,
  maxOrder: 4,
  maxExtensionAlphabet: 4096,
  arithmeticTotal: 65536
});

const letters = n => Array.from({length: n}, (_, i) => String.fromCharCode(65 + i));

export const presets = Object.freeze({
  dyadic: Object.freeze({mode: 'memoryless', symbols: letters(4), probabilities: [0.5, 0.25, 0.125, 0.125], length: 1000, seed: 2026}),
  skewed: Object.freeze({mode: 'memoryless', symbols: letters(2), probabilities: [0.9, 0.1], length: 2000, seed: 2026}),
  text: Object.freeze({mode: 'text', text: 'a casa amarela da esquina tem uma janela azul e uma porta verde'}),
  uniform: Object.freeze({mode: 'memoryless', symbols: letters(8), probabilities: Array(8).fill(0.125), length: 1000, seed: 2026})
});

export const defaults = presets.text;

function fail(code) {
  const error = new RangeError(code);
  error.code = code;
  throw error;
}

const inRange = (value, [min, max]) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

/** Validate and normalize the input; returns a new object (probabilities summing to 1). */
export function validate(input = defaults) {
  if (!input || !MODES.includes(input.mode)) fail('MODE');
  if (input.mode === 'text') {
    if (typeof input.text !== 'string') fail('TEXT_EMPTY');
    const chars = Array.from(input.text);
    if (chars.length < bounds.textLength[0]) fail('TEXT_EMPTY');
    if (chars.length > bounds.textLength[1]) fail('TEXT_TOO_LONG');
    return {mode: 'text', text: input.text};
  }
  const {symbols, probabilities, length, seed} = input;
  if (!Array.isArray(symbols) || !Array.isArray(probabilities) || symbols.length !== probabilities.length) fail('SYMBOL_COUNT');
  if (!inRange(symbols.length, bounds.symbols)) fail('SYMBOL_COUNT');
  const seen = new Set();
  for (const s of symbols) {
    if (typeof s !== 'string' || !s.trim() || Array.from(s).length > bounds.symbolLabelLength || seen.has(s)) fail('SYMBOL_INVALID');
    seen.add(s);
  }
  if (probabilities.some(p => typeof p !== 'number' || !Number.isFinite(p) || p <= 0)) fail('PROBABILITY_INVALID');
  if (!Number.isInteger(length) || !inRange(length, bounds.length)) fail('LENGTH_RANGE');
  if (!Number.isInteger(seed) || !inRange(seed, bounds.seed)) fail('SEED_RANGE');
  const sum = probabilities.reduce((a, b) => a + b, 0);
  return {mode: 'memoryless', symbols: [...symbols], probabilities: probabilities.map(p => p / sum), rawSum: sum, length, seed};
}

/** Draw `length` i.i.d. symbol indices by inverse-CDF sampling with Mulberry32. */
export function sampleSource(probabilities, length, seed) {
  const uniform = mulberry32(seed), cdf = [];
  let acc = 0;
  for (const p of probabilities) cdf.push(acc += p);
  cdf[cdf.length - 1] = 1;
  return Array.from({length}, () => {
    const u = uniform();
    let s = 0;
    while (u >= cdf[s] && s < cdf.length - 1) s++;
    return s;
  });
}

const visibleLabel = symbol => ({' ': '␣', '\n': '↵', '\t': '⇥', '\r': '␍'}[symbol] ?? symbol);

/** Empirical alphabet of a text: ordered by decreasing count, ties by first appearance. */
export function textAlphabet(text) {
  const chars = Array.from(text), counts = new Map();
  chars.forEach((c, i) => { const entry = counts.get(c); if (entry) entry.count++; else counts.set(c, {symbol: c, count: 1, first: i}); });
  const alphabet = [...counts.values()].sort((a, b) => b.count - a.count || a.first - b.first);
  const index = new Map(alphabet.map((a, i) => [a.symbol, i]));
  return {alphabet, sequence: chars.map(c => index.get(c))};
}

/**
 * Average Huffman length per source symbol, L_n/n, coding blocks of n i.i.d.
 * symbols (n-th extension). Orders whose alphabet K^n exceeds the limit are skipped.
 */
export function extensionLengths(probabilities, maxOrder = bounds.maxOrder, maxAlphabet = bounds.maxExtensionAlphabet) {
  const K = probabilities.length, H = entropy(probabilities), rows = [];
  for (let n = 1; n <= maxOrder; n++) {
    const size = K ** n;
    if (size > maxAlphabet) break;
    let weights = [1];
    for (let k = 0; k < n; k++) weights = weights.flatMap(w => probabilities.map(p => w * p));
    const {lengths} = huffmanCode(weights);
    const perSymbol = averageLength(weights, lengths) / n;
    rows.push({order: n, alphabetSize: size, perSymbol, upperBound: H + 1 / n, redundancy: perSymbol - H});
    if (K === 1) break;
  }
  return rows;
}

/** Run the complete experiment. Throws RangeError with `code` on invalid input. */
export function simulate(input = defaults) {
  const p = validate(input);
  let alphabet, sequence, designWeights, frequencies, probabilities, baselineBits;
  if (p.mode === 'text') {
    const text = textAlphabet(p.text);
    sequence = text.sequence;
    designWeights = text.alphabet.map(a => a.count);
    frequencies = designWeights;
    probabilities = designWeights.map(c => c / sequence.length);
    alphabet = text.alphabet.map((a, i) => ({symbol: a.symbol, label: visibleLabel(a.symbol), count: a.count, probability: probabilities[i]}));
    baselineBits = 8;
  } else {
    probabilities = p.probabilities;
    sequence = sampleSource(probabilities, p.length, p.seed);
    designWeights = probabilities;
    frequencies = quantizeFrequencies(probabilities, bounds.arithmeticTotal);
    const counts = Array(probabilities.length).fill(0);
    for (const s of sequence) counts[s]++;
    alphabet = p.symbols.map((symbol, i) => ({symbol, label: visibleLabel(symbol), count: counts[i], probability: probabilities[i]}));
    baselineBits = null;
  }
  const N = sequence.length, K = alphabet.length;
  const H = entropy(probabilities);
  const huffman = huffmanCode(designWeights);
  alphabet.forEach((a, i) => {
    a.selfInformation = -Math.log2(a.probability);
    a.codeword = huffman.codewords[i];
    a.length = huffman.lengths[i];
  });
  const fixedLength = Math.max(1, Math.ceil(Math.log2(K)));
  const huffmanBits = prefixEncode(sequence, huffman.codewords);
  const huffmanDecoded = prefixDecode(huffmanBits, huffman.codewords);
  // Only symbols with non-zero frequency appear in the arithmetic model.
  const arithmetic = arithmeticEncode(sequence, frequencies);
  const arithmeticDecoded = arithmeticDecode(arithmetic.bits, frequencies, N);
  const sameSequence = decoded => decoded.length === N && decoded.every((s, i) => s === sequence[i]);
  const empiricalCounts = Array(K).fill(0);
  for (const s of sequence) empiricalCounts[s]++;
  const averageHuffman = averageLength(designWeights, huffman.lengths);
  const traceSteps = Math.min(bounds.traceSteps, N);
  let offset = 0;
  const preview = sequence.slice(0, bounds.previewSymbols).map((s, i) => {
    const item = {position: i, symbol: s, codeword: huffman.codewords[s], start: offset};
    offset += huffman.codewords[s].length;
    return item;
  });
  return {
    parameters: p,
    alphabet,
    sequence,
    length: N,
    alphabetSize: K,
    entropy: H,
    empiricalEntropy: entropy(empiricalCounts),
    fixedLength,
    baselineBits,
    huffman: {
      codewords: huffman.codewords,
      lengths: huffman.lengths,
      nodes: huffman.nodes,
      root: huffman.root,
      averageLength: averageHuffman,
      efficiency: averageHuffman > 0 ? H / averageHuffman : 1,
      redundancy: averageHuffman - H,
      kraft: kraftSum(huffman.lengths),
      bits: huffmanBits,
      bitLength: huffmanBits.length,
      perSymbol: huffmanBits.length / N,
      roundTrip: sameSequence(huffmanDecoded)
    },
    arithmetic: {
      frequencies,
      total: frequencies.reduce((a, b) => a + b, 0),
      bits: arithmetic.bits,
      bitLength: arithmetic.bitLength,
      idealBits: arithmetic.idealBits,
      perSymbol: arithmetic.bitLength / N,
      roundTrip: sameSequence(arithmeticDecoded),
      trace: arithmeticIntervalTrace(sequence, frequencies, traceSteps)
    },
    totals: {
      baseline: baselineBits ? baselineBits * N : null,
      fixed: fixedLength * N,
      huffman: huffmanBits.length,
      arithmetic: arithmetic.bitLength,
      entropy: H * N
    },
    preview,
    extension: extensionLengths(probabilities)
  };
}
