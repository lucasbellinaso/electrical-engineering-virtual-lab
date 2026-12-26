import {initialize} from '../../../assets/js/common.js';
import {escapeHtml, downloadBlob} from '../../../assets/js/util.js';
import {language, t} from '../../../assets/js/i18n.js';
import {setupLessonParts} from '../../../assets/js/lesson-view.js';
import {appStateChanged, appStateHash, openAppState, resetAppState} from '../../../assets/js/app-state.js';
import katex from '../../../assets/vendor/katex/katex.mjs';
import {bounds, checkState, presets, simulate} from './model.js';
import {equations} from './equations.js';

const $ = id => document.getElementById(id);
const form = $('parameters');
const SVG_FONT = '"Segoe UI","Liberation Sans","DejaVu Sans",Arial,Helvetica,sans-serif';

let dictionary = {};
let currentPreset = 'text';
let rows = presets.dyadic.symbols.map((symbol, i) => ({symbol, probability: presets.dyadic.probabilities[i]}));
let result = null;
let errorCode = '';
let timer = 0;

const tr = (key, values = {}) => Object.entries(values).reduce(
  (s, [k, v]) => s.replaceAll(`{${k}}`, String(v)),
  dictionary[language]?.[key] ?? dictionary.en?.[key] ?? key
);

const decimalComma = () => language !== 'en';
function fmt(value, digits = 4) {
  if (!Number.isFinite(value)) return '∞';
  const text = new Intl.NumberFormat('en', {useGrouping: false, maximumFractionDigits: digits, minimumFractionDigits: 0}).format(Object.is(value, -0) ? 0 : value);
  return decimalComma() ? text.replace('.', ',') : text;
}
function fmtFixed(value, digits = 3) {
  if (!Number.isFinite(value)) return '∞';
  const text = value.toFixed(digits);
  return decimalComma() ? text.replace('.', ',') : text;
}
function fmtSig(value, digits = 3) {
  const text = value === 0 ? '0' : Math.abs(value) < 1e-3 ? value.toExponential(digits - 1) : String(Number(value.toPrecision(digits)));
  return decimalComma() ? text.replace('.', ',') : text;
}

const katexOptions = displayMode => ({displayMode, throwOnError: false, trust: false, output: 'htmlAndMathml'});
/** Mixed text with explicit $…$ math; everything else is escaped plain text. */
function mixed(text) {
  return String(text).split('$').map((part, i) => (i % 2 ? katex.renderToString(part, katexOptions(false)) : escapeHtml(part))).join('');
}
const plain = text => String(text).replace(/\$([^$]*)\$/g, (_, m) => m.replace(/\\[a-zA-Z]+\s*/g, '').replace(/[{}^_]/g, ''));

function applyTranslations() {
  document.querySelectorAll('[data-m]').forEach(el => { el.innerHTML = mixed(tr(el.dataset.m)); });
  document.querySelectorAll('[data-m-aria]').forEach(el => el.setAttribute('aria-label', plain(tr(el.dataset.mAria))));
  $('prediction').innerHTML = mixed(tr({dyadic: 'predDyadic', skewed: 'predSkewed', text: 'predText', uniform: 'predUniform'}[currentPreset] ?? 'predText'));
  document.title = `${plain(tr('title'))} · EEVL`;
  $('equations').innerHTML = equations.map(eq => `<div class="equation-block"><h3>${mixed(tr(eq.heading))}</h3><p>${mixed(tr(eq.text))}</p>${eq.latex.map(l => `<div class="equation" tabindex="0">${katex.renderToString(l, katexOptions(true))}</div>`).join('')}</div>`).join('');
  renderSymbolRows();
}

// ---------- Form state ----------
const mode = () => form.querySelector('input[name="mode"]:checked')?.value ?? 'text';

function readInput() {
  if (mode() === 'text') return {mode: 'text', text: $('message').value};
  return {
    mode: 'memoryless',
    symbols: rows.map(r => r.symbol),
    probabilities: rows.map(r => r.probability),
    length: Number($('length').value),
    seed: Number($('seed').value)
  };
}

function writeInput(p) {
  form.querySelector(`input[name="mode"][value="${p.mode}"]`).checked = true;
  if (p.mode === 'text') $('message').value = p.text;
  else {
    rows = p.symbols.map((symbol, i) => ({symbol, probability: p.probabilities[i]}));
    $('length').value = p.length;
    $('seed').value = p.seed;
  }
  syncMode();
  renderSymbolRows();
}

function syncMode() {
  const text = mode() === 'text';
  $('text-fields').hidden = !text;
  $('source-fields').hidden = text;
  if (!text && !$('length').value) { $('length').value = presets.dyadic.length; $('seed').value = presets.dyadic.seed; }
}

function renderSymbolRows() {
  $('symbol-rows').innerHTML = rows.map((row, i) => `<tr>
    <td><input type="text" data-row="${i}" data-field="symbol" value="${escapeHtml(row.symbol)}" maxlength="3" aria-label="${escapeHtml(plain(tr('colSymbol')))} ${i + 1}"></td>
    <td><input type="number" data-row="${i}" data-field="probability" value="${Number.isFinite(row.probability) ? row.probability : ''}" min="0" step="any" inputmode="decimal" aria-label="${escapeHtml(plain(tr('colProbability')))} ${i + 1}"></td>
    <td><button type="button" class="icon" data-remove="${i}" aria-label="${escapeHtml(tr('removeSymbol', {symbol: row.symbol}))}" ${rows.length <= 1 ? 'disabled' : ''}>×</button></td>
  </tr>`).join('');
  $('add-symbol').disabled = rows.length >= bounds.symbols[1];
  const sum = rows.reduce((a, r) => a + (Number.isFinite(r.probability) ? r.probability : 0), 0);
  const note = $('probability-note');
  note.hidden = Math.abs(sum - 1) < 1e-9;
  note.textContent = tr('probabilityNote', {sum: fmt(sum, 4)});
}

function nextSymbolLabel() {
  const used = new Set(rows.map(r => r.symbol));
  for (let c = 65; c < 91; c++) if (!used.has(String.fromCharCode(c))) return String.fromCharCode(c);
  return String(rows.length + 1);
}

// ---------- Run ----------
function schedule() { clearTimeout(timer); timer = setTimeout(run, 160); }

function run() {
  updateCharCount();
  try {
    result = simulate(readInput());
    showError('');
    render();
    appStateChanged();
  } catch (error) {
    showError(error?.code || 'GENERIC');
  }
}

function showError(code) {
  errorCode = code;
  const box = $('error-box');
  box.hidden = !code;
  box.innerHTML = code ? mixed(tr(`err${code}`) === `err${code}` ? tr('errGeneric') : tr(`err${code}`)) : '';
  document.querySelector('.results').classList.toggle('stale', Boolean(code));
}

function updateCharCount() {
  const n = Array.from($('message').value).length;
  $('char-count').textContent = `${n} / ${bounds.textLength[1]}`;
  $('char-count').classList.toggle('over', n > bounds.textLength[1]);
}

// ---------- Rendering ----------
function render() {
  if (!result) return;
  renderMetrics();
  renderComparison();
  renderExtension();
  renderTree();
  renderTable();
  renderStream();
  renderIntervals();
}

function renderMetrics() {
  const r = result, unit = tr('unitBitsSymbol');
  const items = [
    ['mEntropy', `${fmtFixed(r.entropy, 4)} ${unit}`, 'entropy'],
    ['mHuffman', `${fmtFixed(r.huffman.averageLength, 4)} ${unit}`, 'huffman'],
    ['mArithmetic', `${fmtFixed(r.arithmetic.perSymbol, 4)} ${unit}`, 'arithmetic'],
    ...(r.parameters.mode === 'memoryless' ? [['mEmpirical', `${fmtFixed(r.empiricalEntropy, 4)} ${unit}`, '']] : []),
    ['mFixed', `${r.fixedLength} ${unit}`, ''],
    ...(r.baselineBits ? [['mBaseline', `${r.baselineBits} ${unit}`, '']] : []),
    ['mEfficiency', `${fmtFixed(100 * r.huffman.efficiency, 1)} %`, ''],
    ['mKraft', fmt(r.huffman.kraft, 6), ''],
    ['mAlphabet', `${r.alphabetSize} · ${r.length}`, '']
  ];
  $('metrics').innerHTML = items.map(([key, value, tone]) => `<div class="${tone ? `metric-${tone}` : ''}"><span>${mixed(tr(key))}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
  const ok = r.huffman.roundTrip && r.arithmetic.roundTrip;
  const badge = $('round-trip');
  badge.className = `badge ${ok ? 'badge-ok' : 'badge-warn'}`;
  badge.textContent = ok ? `✓ ${tr('roundTripOk', {n: r.length})}` : `✗ ${tr('roundTripFail')}`;
}

function svgMixed(text, x, y, width, height, align = 'start', size = 12) {
  return `<foreignObject x="${x}" y="${y}" width="${width}" height="${height}" font-size="${size}"><div xmlns="http://www.w3.org/1999/xhtml" class="svg-math align-${align}"><span>${mixed(text)}</span></div></foreignObject>`;
}

function renderComparison() {
  const r = result, N = r.length;
  const bars = [
    ...(r.totals.baseline ? [['barBaseline', r.totals.baseline, 'bar-baseline']] : []),
    ['barFixed', r.totals.fixed, 'bar-fixed'],
    ['barHuffman', r.totals.huffman, 'bar-huffman'],
    ['barArithmetic', r.totals.arithmetic, 'bar-arithmetic'],
    ['barEntropy', r.totals.entropy, 'bar-entropy']
  ];
  const max = Math.max(...bars.map(b => b[1]), 1);
  const left = 150, width = 560 - left - 14, rowH = 46, top = 10;
  let svg = '';
  bars.forEach(([key, bits, cls], i) => {
    const y = top + i * rowH, w = Math.max(2, (bits / max) * width);
    svg += svgMixed(tr(key), 0, y, left - 10, 24, 'end', 12.5);
    svg += `<rect class="${cls}" x="${left}" y="${y + 3}" width="${w.toFixed(1)}" height="18" rx="3"/>`;
    svg += `<text class="bar-label" x="${left}" y="${y + 38}">${escapeHtml(tr('barValue', {bits: fmt(bits, bits < 100 ? 1 : 0), rate: fmtFixed(bits / N, 3)}))}</text>`;
  });
  const svgEl = $('comparison');
  svgEl.setAttribute('viewBox', `0 0 560 ${top + bars.length * rowH}`);
  $('comparison-content').innerHTML = svg;
  $('comparison-title').textContent = plain(tr('comparisonTitle'));
  $('comparison-desc').textContent = tr('comparisonDesc');
}

function renderExtension() {
  const r = result, rows = r.extension, H = r.entropy;
  const W = 560, Hh = 280, pad = {l: 56, r: 16, t: 14, b: 52};
  const nMax = Math.max(4, rows.length);
  const values = [H, ...rows.map(x => x.perSymbol), H + 1];
  let yMin = Math.max(0, Math.floor((Math.min(...values) - 0.05) * 10) / 10);
  let yMax = Math.ceil((Math.max(...rows.map(x => x.perSymbol), H + 1 / 1) + 0.05) * 10) / 10;
  if (yMax - yMin < 0.2) yMax = yMin + 0.2;
  const sx = n => pad.l + ((n - 0.5) / nMax) * (W - pad.l - pad.r);
  const sy = v => pad.t + ((yMax - v) / (yMax - yMin)) * (Hh - pad.t - pad.b);
  let svg = '';
  for (let i = 0; i <= 4; i++) {
    const v = yMin + ((yMax - yMin) * i) / 4, y = sy(v);
    svg += `<path class="grid" d="M${pad.l} ${y.toFixed(1)}H${W - pad.r}"/><text class="tick" x="${pad.l - 6}" y="${(y + 4).toFixed(1)}" text-anchor="end">${fmtFixed(v, 2)}</text>`;
  }
  for (let n = 1; n <= nMax; n++) svg += `<text class="tick" x="${sx(n).toFixed(1)}" y="${Hh - pad.b + 16}" text-anchor="middle">${n}</text>`;
  svg += `<path class="axis" d="M${pad.l} ${pad.t}V${Hh - pad.b}H${W - pad.r}"/>`;
  svg += `<path class="line-h" d="M${pad.l} ${sy(H).toFixed(1)}H${W - pad.r}"/>`;
  const bound = Array.from({length: 61}, (_, i) => 1 + (i / 60) * (nMax - 1)).map((n, i) => `${i ? 'L' : 'M'}${sx(n).toFixed(1)} ${sy(Math.min(yMax, H + 1 / n)).toFixed(1)}`).join('');
  svg += `<path class="line-bound" d="${bound}"/>`;
  if (rows.length) {
    svg += `<path class="line-ln" d="${rows.map((x, i) => `${i ? 'L' : 'M'}${sx(x.order).toFixed(1)} ${sy(x.perSymbol).toFixed(1)}`).join('')}"/>`;
    rows.forEach(x => { svg += `<circle class="pt-ln" cx="${sx(x.order).toFixed(1)}" cy="${sy(x.perSymbol).toFixed(1)}" r="5"><title>n = ${x.order}: ${fmtFixed(x.perSymbol, 4)}</title></circle><text class="pt-label" x="${sx(x.order).toFixed(1)}" y="${(sy(x.perSymbol) - 10).toFixed(1)}" text-anchor="middle">${fmtFixed(x.perSymbol, 3)}</text>`; });
  }
  svg += svgMixed(tr('extensionAxisX'), pad.l, Hh - 28, W - pad.l - pad.r, 24, 'center', 12);
  svg += `<text class="axis-title" transform="translate(14 ${(pad.t + Hh - pad.b) / 2}) rotate(-90)" text-anchor="middle">${escapeHtml(tr('extensionAxisY'))}</text>`;
  $('extension-content').innerHTML = svg;
  $('extension-title').textContent = plain(tr('extensionTitle'));
  $('extension-desc').textContent = tr('extensionDesc');
}

function renderTree() {
  const {nodes, root} = result.huffman, alphabet = result.alphabet;
  // In-order leaf placement: zero branch on the left.
  const pos = new Map();
  let leafIndex = 0, maxDepth = 0;
  const place = (id, depth) => {
    const node = nodes[id];
    maxDepth = Math.max(maxDepth, depth);
    if (!node.children) { pos.set(id, {x: leafIndex++, depth}); return; }
    place(node.children[0], depth + 1);
    place(node.children[1], depth + 1);
    pos.set(id, {x: (pos.get(node.children[0]).x + pos.get(node.children[1]).x) / 2, depth});
  };
  place(root, 0);
  const leafGap = 56, levelGap = 64, marginX = 34, top = 26;
  const W = Math.max(560, marginX * 2 + (leafIndex - 1) * leafGap);
  const H = top + maxDepth * levelGap + 86;
  const shift = (W - (marginX * 2 + (leafIndex - 1) * leafGap)) / 2;
  const X = id => marginX + shift + pos.get(id).x * leafGap, Y = id => top + pos.get(id).depth * levelGap;
  const total = nodes[root].weight;
  let edges = '', marks = '';
  for (const node of nodes) {
    if (!node.children || !pos.has(node.id)) continue;
    node.children.forEach((child, bit) => {
      edges += `<path class="edge" d="M${X(node.id)} ${Y(node.id)}L${X(child)} ${Y(child)}"/>`;
      const mx = (X(node.id) + X(child)) / 2, my = (Y(node.id) + Y(child)) / 2;
      marks += `<text class="edge-bit" x="${(mx + (bit ? 7 : -7)).toFixed(1)}" y="${(my - 3).toFixed(1)}" text-anchor="middle">${bit}</text>`;
    });
  }
  let shapes = '';
  for (const [id] of pos) {
    const node = nodes[id], x = X(id), y = Y(id), p = node.weight / total;
    if (node.children) {
      shapes += `<g class="inner"><circle cx="${x}" cy="${y}" r="17"/><text x="${x}" y="${y + 4}" text-anchor="middle">${fmtFixed(p, 2)}</text></g>`;
    } else {
      const a = alphabet[node.symbol];
      shapes += `<g class="leaf"><rect x="${x - 19}" y="${y - 17}" width="38" height="34" rx="6"/><text class="leaf-symbol" x="${x}" y="${y - 1}" text-anchor="middle">${escapeHtml(a.label)}</text><text class="leaf-p" x="${x}" y="${y + 12}" text-anchor="middle">${fmtFixed(a.probability, 3)}</text><text class="leaf-code" x="${x}" y="${y + 34}" text-anchor="middle">${escapeHtml(a.codeword)}</text></g>`;
    }
  }
  const svg = $('tree');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.style.minWidth = `${Math.min(W, 4000)}px`;
  svg.style.maxWidth = `${Math.max(W, 560) * 1.25}px`;
  $('tree-content').innerHTML = edges + marks + shapes;
  $('tree-title').textContent = plain(tr('treeTitle'));
  $('tree-desc').textContent = tr('treeDesc');
}

function renderTable() {
  $('code-rows').innerHTML = result.alphabet.map(a => `<tr>
    <td><span class="symbol-chip">${escapeHtml(a.label)}</span></td>
    <td>${a.count}</td>
    <td>${fmtFixed(a.probability, 4)}</td>
    <td>${fmtFixed(a.selfInformation, 3)}</td>
    <td><code>${a.codeword}</code></td>
    <td>${a.length}</td>
  </tr>`).join('');
}

function renderStream() {
  const r = result, items = r.preview;
  $('stream-title').innerHTML = mixed(tr('streamTitle', {n: items.length}));
  $('stream').innerHTML = items.map((item, i) => `<span class="chunk tone-${i % 2}"><span class="chunk-symbol">${escapeHtml(r.alphabet[item.symbol].label)}</span><code>${item.codeword}</code></span>`).join('');
  const huffmanBits = items.reduce((a, x) => a + x.codeword.length, 0);
  $('stream-summary').textContent = tr('streamSummary', {n: items.length, huffman: huffmanBits, fixed: items.length * r.fixedLength});
}

function renderIntervals() {
  const r = result, trace = r.arithmetic.trace, K = r.alphabetSize;
  const W = 760, left = 150, right = 20, barW = W - left - right, rowH = 30, gap = 30, top = 16;
  const height = top + trace.length * (rowH + gap) + 4;
  let svg = '';
  trace.forEach((step, k) => {
    const y = top + k * (rowH + gap), width = step.high - step.low;
    const sx = v => left + ((v - step.low) / width) * barW;
    for (let s = 0; s < K; s++) {
      const x0 = sx(step.boundaries[s]), x1 = sx(step.boundaries[s + 1]);
      if (x1 - x0 <= 0) continue;
      const chosen = s === step.symbol;
      svg += `<rect class="seg ${chosen ? 'seg-chosen' : `seg-${s % 2}`}" x="${x0.toFixed(2)}" y="${y}" width="${(x1 - x0).toFixed(2)}" height="${rowH}"/>`;
      if (x1 - x0 > 16) svg += `<text class="seg-label${chosen ? ' chosen' : ''}" x="${((x0 + x1) / 2).toFixed(1)}" y="${y + rowH / 2 + 4}" text-anchor="middle">${escapeHtml(r.alphabet[s].label)}</text>`;
    }
    svg += `<rect class="seg-frame" x="${left}" y="${y}" width="${barW}" height="${rowH}"/>`;
    svg += `<text class="row-label" x="${left - 10}" y="${y + 13}" text-anchor="end">${escapeHtml(tr('intervalRow', {k: k + 1, symbol: r.alphabet[step.symbol].label}))}</text>`;
    const nextWidth = step.nextHigh - step.nextLow;
    svg += `<text class="row-sub" x="${left - 10}" y="${y + 27}" text-anchor="end">${escapeHtml(tr('intervalWidth', {width: fmtSig(nextWidth, 3), bits: fmtFixed(step.informationBits, 2)}))}</text>`;
    const digits = Math.min(15, Math.max(3, Math.ceil(-Math.log10(width)) + 3));
    svg += `<text class="edge-value" x="${left}" y="${y - 3}">${fmtLow(step.low, digits)}</text><text class="edge-value" x="${left + barW}" y="${y - 3}" text-anchor="end">${fmtLow(step.high, digits)}</text>`;
    if (k < trace.length - 1) {
      const yb = y + rowH, yn = y + rowH + gap;
      svg += `<path class="zoom" d="M${sx(step.nextLow).toFixed(2)} ${yb}L${left} ${yn}M${sx(step.nextHigh).toFixed(2)} ${yb}L${left + barW} ${yn}"/>`;
    }
  });
  $('intervals').setAttribute('viewBox', `0 0 ${W} ${height}`);
  $('intervals-content').innerHTML = svg;
  $('intervals-title').textContent = plain(tr('intervalTitle'));
  $('intervals-desc').textContent = tr('intervalDesc');
}
function fmtLow(value, digits) {
  const text = Number(value.toFixed(digits)).toString();
  return decimalComma() ? text.replace('.', ',') : text;
}

function exportCsv() {
  if (!result) return;
  const header = '# EEVL entropy coding\n' + `# H_bits=${result.entropy},L_huffman=${result.huffman.averageLength},arithmetic_bits_per_symbol=${result.arithmetic.perSymbol},N=${result.length}\n`;
  const quote = v => `"${String(v).replaceAll('"', '""')}"`;
  const body = 'symbol,count,probability,information_bits,codeword,length\n' + result.alphabet.map(a => [quote(a.symbol), a.count, a.probability, a.selfInformation, quote(a.codeword), a.length].join(',')).join('\n');
  downloadBlob(new Blob(['\uFEFF' + header + body], {type: 'text/csv;charset=utf-8'}), 'eevl-entropy-coding.csv', 1000);
}

// ---------- Events ----------
function openInput(input, preset) {
  currentPreset = preset;
  document.querySelectorAll('.experiments button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.preset === preset)));
  writeInput(input);
  applyTranslations();
  run();
}
const selectPreset = name => openInput(name === 'text' ? {...presets.text, text: tr('presetText')} : presets[name], name);

const state = {
  id: 'entropy-coding', version: 1, check: checkState,
  read: () => ({...readInput(), preset: currentPreset}),
  write: input => openInput(input, input.preset)
};

document.querySelectorAll('.experiments button[data-preset]').forEach(b => b.addEventListener('click', () => selectPreset(b.dataset.preset)));
form.addEventListener('submit', e => e.preventDefault());
form.querySelectorAll('input[name="mode"]').forEach(radio => radio.addEventListener('change', () => { syncMode(); run(); }));
$('message').addEventListener('input', () => { updateCharCount(); schedule(); });
$('length').addEventListener('input', schedule);
$('seed').addEventListener('input', schedule);
$('symbol-rows').addEventListener('input', e => {
  const input = e.target.closest('input[data-row]');
  if (!input) return;
  const row = rows[Number(input.dataset.row)];
  if (input.dataset.field === 'symbol') row.symbol = input.value;
  else row.probability = input.value === '' ? NaN : Number(input.value);
  const sum = rows.reduce((a, r) => a + (Number.isFinite(r.probability) ? r.probability : 0), 0);
  $('probability-note').hidden = Math.abs(sum - 1) < 1e-9;
  $('probability-note').textContent = tr('probabilityNote', {sum: fmt(sum, 4)});
  schedule();
});
$('symbol-rows').addEventListener('click', e => {
  const button = e.target.closest('button[data-remove]');
  if (!button || rows.length <= 1) return;
  rows.splice(Number(button.dataset.remove), 1);
  renderSymbolRows();
  run();
});
$('add-symbol').addEventListener('click', () => {
  if (rows.length >= bounds.symbols[1]) return;
  rows.push({symbol: nextSymbolLabel(), probability: 0.1});
  renderSymbolRows();
  $('symbol-rows').querySelector(`input[data-row="${rows.length - 1}"][data-field="probability"]`)?.focus();
  run();
});
$('new-realization').addEventListener('click', () => {
  const seed = Number($('seed').value);
  $('seed').value = Number.isInteger(seed) && seed < bounds.seed[1] ? seed + 1 : 1;
  run();
});
$('reset').addEventListener('click', () => { if (!resetAppState(state)) selectPreset('text'); });
$('export-csv').addEventListener('click', exportCsv);

let previousPresetText = '';
document.addEventListener('languagechange', () => {
  if (!dictionary.en) return;
  // Keep the example sentence in the reader's language unless the user edited it.
  if ($('message').value === previousPresetText) $('message').value = tr('presetText');
  previousPresetText = tr('presetText');
  applyTranslations();
  if (mode() === 'text') run(); else render();
  if (errorCode) showError(errorCode);
});

try {
  await initialize();
  dictionary = await fetch(new URL('./locales.json', import.meta.url)).then(r => r.json());
  previousPresetText = tr('presetText');
  selectPreset('text');
  await openAppState(state, t);
  setupLessonParts({label: part => tr(`part-${part}`), fullPage: t('fullSimulator'), stateHash: () => appStateHash(state), text: tr, fixed: t('fixedValues')});
} catch (error) {
  console.error(error);
  showError('GENERIC');
}
