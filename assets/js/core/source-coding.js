/**
 * Lossless source coding: entropy, Huffman prefix codes and integer arithmetic coding.
 *
 * Pure ESM without DOM. Symbols are integer indices 0..K−1; callers map their
 * own alphabet (characters, block symbols) to indices. Weights may be counts or
 * probabilities (only their ratios matter for Huffman). Invalid input throws
 * TypeError/RangeError. See docs/API.md (Codificação de fonte) and
 * docs/ENTROPY-CODING.md for conventions, limits and references.
 */

const isNumber = value => typeof value === 'number' && Number.isFinite(value);

function checkWeights(weights, name = 'weights') {
  if (!Array.isArray(weights) && !ArrayBuffer.isView(weights)) throw new TypeError(`${name} deve ser um vetor.`);
  if (weights.length < 1) throw new RangeError(`${name} deve ter ao menos um elemento.`);
  let total = 0;
  for (const w of weights) {
    if (!isNumber(w)) throw new TypeError(`${name} deve conter números finitos.`);
    if (w < 0) throw new RangeError(`${name} não pode conter valores negativos.`);
    total += w;
  }
  if (!(total > 0)) throw new RangeError(`${name} deve ter soma positiva.`);
  return total;
}

/** Shannon entropy in bits of a (not necessarily normalized) non-negative weight vector. */
export function entropy(weights) {
  const total = checkWeights(weights);
  let h = 0;
  for (const w of weights) if (w > 0) { const p = w / total; h -= p * Math.log2(p); }
  return Math.max(0, h);
}

/** Kraft sum Σ 2^−l for codeword lengths l ≥ 1 (≤ 1 for any uniquely decodable binary code). */
export function kraftSum(lengths) {
  if (!Array.isArray(lengths) || !lengths.length) throw new TypeError('lengths deve ser um vetor não vazio.');
  let sum = 0;
  for (const l of lengths) {
    if (!Number.isInteger(l) || l < 1 || l > 1000) throw new RangeError('lengths deve conter inteiros em [1, 1000].');
    sum += 2 ** -l;
  }
  return sum;
}

/** Average codeword length Σ p_i l_i (weights normalized internally). */
export function averageLength(weights, lengths) {
  const total = checkWeights(weights);
  if (!Array.isArray(lengths) || lengths.length !== weights.length) throw new RangeError('lengths deve ter o mesmo tamanho de weights.');
  let sum = 0;
  for (let i = 0; i < weights.length; i++) sum += (weights[i] / total) * lengths[i];
  return sum;
}

// Min-heap ordered by (weight, order). `order` makes ties deterministic.
function heapPush(heap, node) {
  heap.push(node);
  let i = heap.length - 1;
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (!less(heap[i], heap[parent])) break;
    [heap[i], heap[parent]] = [heap[parent], heap[i]];
    i = parent;
  }
}
function heapPop(heap) {
  const top = heap[0], last = heap.pop();
  if (heap.length) {
    heap[0] = last;
    let i = 0;
    for (;;) {
      const l = 2 * i + 1, r = l + 1;
      let m = i;
      if (l < heap.length && less(heap[l], heap[m])) m = l;
      if (r < heap.length && less(heap[r], heap[m])) m = r;
      if (m === i) break;
      [heap[i], heap[m]] = [heap[m], heap[i]];
      i = m;
    }
  }
  return top;
}
const less = (a, b) => a.weight < b.weight || (a.weight === b.weight && a.order < b.order);

/**
 * Binary Huffman code for weights w_0..w_{K−1} (all > 0).
 *
 * Deterministic tie-breaking: the two nodes with the smallest (weight, order)
 * are merged; leaves have order = index and the m-th internal node order K+m.
 * The first popped node receives bit '0', the second bit '1'.
 * K = 1 is a degenerate case: the single symbol receives the codeword '0'.
 *
 * Returns {codewords, lengths, nodes, root, merges}: `nodes` lists leaves
 * (0..K−1) followed by internal nodes, each {id, weight, symbol|null,
 * children:[zero, one]|null}; `merges` records [zeroId, oneId, parentId].
 */
export function huffmanCode(weights, {maxSymbols = 65536} = {}) {
  checkWeights(weights);
  const K = weights.length;
  if (K > maxSymbols) throw new RangeError(`Alfabeto com mais de ${maxSymbols} símbolos.`);
  if ([...weights].some(w => w <= 0)) throw new RangeError('Huffman exige pesos estritamente positivos.');
  const nodes = Array.from(weights, (weight, symbol) => ({id: symbol, weight, symbol, children: null}));
  if (K === 1) return {codewords: ['0'], lengths: [1], nodes, root: 0, merges: []};
  const heap = [];
  for (const node of nodes) heapPush(heap, {weight: node.weight, order: node.id, id: node.id});
  const merges = [];
  while (heap.length > 1) {
    const zero = heapPop(heap), one = heapPop(heap);
    const id = nodes.length;
    nodes.push({id, weight: zero.weight + one.weight, symbol: null, children: [zero.id, one.id]});
    merges.push([zero.id, one.id, id]);
    heapPush(heap, {weight: zero.weight + one.weight, order: id, id});
  }
  const root = heap[0].id, codewords = new Array(K);
  const stack = [[root, '']];
  while (stack.length) {
    const [id, prefix] = stack.pop(), node = nodes[id];
    if (node.children) { stack.push([node.children[1], prefix + '1'], [node.children[0], prefix + '0']); }
    else codewords[node.symbol] = prefix;
  }
  return {codewords, lengths: codewords.map(c => c.length), nodes, root, merges};
}

function checkSequence(sequence, K) {
  if (!Array.isArray(sequence) && !ArrayBuffer.isView(sequence)) throw new TypeError('sequence deve ser um vetor de índices.');
  for (const s of sequence) if (!Number.isInteger(s) || s < 0 || s >= K) throw new RangeError('sequence contém índice fora do alfabeto.');
}

function checkPrefixCode(codewords) {
  if (!Array.isArray(codewords) || !codewords.length) throw new TypeError('codewords deve ser um vetor não vazio.');
  for (const c of codewords) if (typeof c !== 'string' || !/^[01]+$/.test(c)) throw new TypeError('codewords deve conter cadeias binárias não vazias.');
  const sorted = [...codewords].sort();
  for (let i = 1; i < sorted.length; i++) if (sorted[i].startsWith(sorted[i - 1])) throw new RangeError('codewords não forma um código de prefixo.');
}

/** Concatenate the codewords of a symbol sequence (string of '0'/'1'). */
export function prefixEncode(sequence, codewords) {
  checkPrefixCode(codewords);
  checkSequence(sequence, codewords.length);
  let bits = '';
  for (const s of sequence) bits += codewords[s];
  return bits;
}

/** Decode a bit string with a prefix code; throws if bits end inside a codeword. */
export function prefixDecode(bits, codewords) {
  checkPrefixCode(codewords);
  if (typeof bits !== 'string' || !/^[01]*$/.test(bits)) throw new TypeError('bits deve ser uma cadeia de 0 e 1.');
  const lookup = new Map(codewords.map((c, i) => [c, i]));
  const out = [];
  let current = '';
  for (const b of bits) {
    current += b;
    const symbol = lookup.get(current);
    if (symbol !== undefined) { out.push(symbol); current = ''; }
  }
  if (current) throw new RangeError('Sequência de bits termina no meio de uma palavra-código.');
  return out;
}

/**
 * Integer frequencies with a fixed total (largest-remainder rounding), every
 * symbol with weight > 0 keeping at least 1. Used to feed the arithmetic coder
 * from probabilities.
 */
export function quantizeFrequencies(weights, total = 65536) {
  const sum = checkWeights(weights);
  if (!Number.isInteger(total) || total < weights.length || total > 2 ** 24) throw new RangeError('total deve ser inteiro entre K e 2^24.');
  const positive = weights.filter(w => w > 0).length;
  const budget = total - positive;
  const raw = Array.from(weights, w => (w > 0 ? (w / sum) * budget : 0));
  const freq = raw.map((r, i) => (weights[i] > 0 ? 1 + Math.floor(r) : 0));
  let missing = total - freq.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i]).filter(([, i]) => weights[i] > 0).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; missing > 0; k = (k + 1) % order.length, missing--) freq[order[k][1]]++;
  return freq;
}

const PRECISION = 32;
const FULL = 2 ** PRECISION, HALF = FULL / 2, QUARTER = FULL / 4;

function cumulative(frequencies) {
  if (!Array.isArray(frequencies) || !frequencies.length) throw new TypeError('frequencies deve ser um vetor não vazio.');
  const cum = [0];
  for (const f of frequencies) {
    if (!Number.isInteger(f) || f < 0) throw new RangeError('frequencies deve conter inteiros não negativos.');
    cum.push(cum.at(-1) + f);
  }
  const total = cum.at(-1);
  if (total < 1 || total > QUARTER) throw new RangeError('Soma de frequencies deve estar em [1, 2^30].');
  return {cum, total};
}

/**
 * Static-model binary arithmetic encoder (Witten, Neal and Cleary, 1987) with
 * 32-bit integer interval and E3 (underflow) handling. `frequencies` are
 * integer counts per symbol; a symbol with frequency 0 cannot be coded.
 * Returns {bits, bitLength, idealBits}, where idealBits = −Σ log2(f_s/total).
 * All products stay below 2^53, so Number arithmetic is exact.
 */
export function arithmeticEncode(sequence, frequencies) {
  const {cum, total} = cumulative(frequencies);
  checkSequence(sequence, frequencies.length);
  let low = 0, high = FULL - 1, pending = 0, idealBits = 0;
  const out = [];
  const emit = bit => {
    out.push(bit);
    for (; pending > 0; pending--) out.push(bit ^ 1);
  };
  for (const s of sequence) {
    if (frequencies[s] === 0) throw new RangeError(`Símbolo ${s} tem frequência nula.`);
    idealBits -= Math.log2(frequencies[s] / total);
    const range = high - low + 1;
    high = low + Math.floor((range * cum[s + 1]) / total) - 1;
    low = low + Math.floor((range * cum[s]) / total);
    for (;;) {
      if (high < HALF) emit(0);
      else if (low >= HALF) { emit(1); low -= HALF; high -= HALF; }
      else if (low >= QUARTER && high < 3 * QUARTER) { pending++; low -= QUARTER; high -= QUARTER; }
      else break;
      low = 2 * low;
      high = 2 * high + 1;
    }
  }
  pending++;
  emit(low < QUARTER ? 0 : 1);
  const bits = out.join('');
  return {bits, bitLength: bits.length, idealBits};
}

/** Decode `length` symbols produced by arithmeticEncode with the same frequencies. */
export function arithmeticDecode(bits, frequencies, length) {
  const {cum, total} = cumulative(frequencies);
  if (typeof bits !== 'string' || !/^[01]*$/.test(bits)) throw new TypeError('bits deve ser uma cadeia de 0 e 1.');
  if (!Number.isInteger(length) || length < 0) throw new RangeError('length deve ser inteiro não negativo.');
  let position = 0;
  const next = () => (position < bits.length ? Number(bits[position++]) : (position++, 0));
  let value = 0;
  for (let i = 0; i < PRECISION; i++) value = 2 * value + next();
  let low = 0, high = FULL - 1;
  const out = [];
  for (let n = 0; n < length; n++) {
    const range = high - low + 1;
    const scaled = Math.floor(((value - low + 1) * total - 1) / range);
    let lo = 0, hi = frequencies.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (cum[mid] <= scaled) lo = mid; else hi = mid - 1; }
    const s = lo;
    out.push(s);
    high = low + Math.floor((range * cum[s + 1]) / total) - 1;
    low = low + Math.floor((range * cum[s]) / total);
    for (;;) {
      if (high < HALF) { /* no offset */ }
      else if (low >= HALF) { low -= HALF; high -= HALF; value -= HALF; }
      else if (low >= QUARTER && high < 3 * QUARTER) { low -= QUARTER; high -= QUARTER; value -= QUARTER; }
      else break;
      low = 2 * low;
      high = 2 * high + 1;
      value = 2 * value + next();
    }
  }
  return out;
}

/**
 * Real-valued interval refinement [low, high) of arithmetic coding for the
 * first `steps` symbols (didactic trace; double precision, so keep steps small).
 * Returns one entry per step with the interval before coding, the cumulative
 * subdivision and the chosen sub-interval.
 */
export function arithmeticIntervalTrace(sequence, frequencies, steps = 8) {
  const {cum, total} = cumulative(frequencies);
  checkSequence(sequence, frequencies.length);
  if (!Number.isInteger(steps) || steps < 0 || steps > 40) throw new RangeError('steps deve ser inteiro em [0, 40].');
  let low = 0, high = 1;
  const trace = [];
  for (const s of sequence.slice(0, steps)) {
    const width = high - low;
    const boundaries = cum.map(c => low + (width * c) / total);
    const next = [boundaries[s], boundaries[s + 1]];
    trace.push({symbol: s, low, high, boundaries, nextLow: next[0], nextHigh: next[1], informationBits: -Math.log2((next[1] - next[0]))});
    [low, high] = next;
  }
  return trace;
}
