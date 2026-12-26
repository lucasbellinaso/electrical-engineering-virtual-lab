import {initialize} from '../../../assets/js/common.js';
import {escapeHtml} from '../../../assets/js/util.js';
import {language, t} from '../../../assets/js/i18n.js';
import {lessonView, setupLessonParts} from '../../../assets/js/lesson-view.js';
import {appStateChanged, appStateHash, openAppState, resetAppState} from '../../../assets/js/app-state.js';
import katex from '../../../assets/vendor/katex/katex.mjs';
import {dctBasis} from '../../../assets/js/core/transform-coding.js';
import {bounds, checkState, presets, syntheticImage, analyzeImage, encode, psnrAxis, rateDistortion, inspectBlock} from './model.js';
import {equations} from './equations.js';

const $ = id => document.getElementById(id);
const form = $('parameters');
const MAX_UPLOAD_SIDE = 256;

let dictionary = {};
let currentPreset = 'typical';
let customImage = null;
let encoded = null;
let analysis = null;
let selected = {bx: 0, by: 0};
let errorCode = '';
let timer = 0;
const analyses = new Map();
const curves = new Map();

const tr = (key, values = {}) => Object.entries(values).reduce(
  (s, [k, v]) => s.replaceAll(`{${k}}`, String(v)),
  dictionary[language]?.[key] ?? dictionary.en?.[key] ?? key
);
const comma = text => (language === 'en' ? text : text.replace('.', ','));
const fixed = (v, d = 2) => (Number.isFinite(v) ? comma(v.toFixed(d)) : '∞');
const katexOptions = displayMode => ({displayMode, throwOnError: false, trust: false, output: 'htmlAndMathml'});
const mixed = text => String(text).split('$').map((part, i) => (i % 2 ? katex.renderToString(part, katexOptions(false)) : escapeHtml(part))).join('');
const plain = text => String(text).replace(/\$([^$]*)\$/g, (_, m) => m.replace(/\\[a-zA-Z]+\s*/g, '').replace(/[{}^_]/g, ''));

// ---------- Translations ----------
function applyTranslations() {
  document.querySelectorAll('[data-m]').forEach(el => { el.innerHTML = mixed(tr(el.dataset.m)); });
  document.querySelectorAll('[data-m-aria]').forEach(el => el.setAttribute('aria-label', plain(tr(el.dataset.mAria))));
  const pred = {typical: 'predTypical', blocking: 'predBlocking', ringing: 'predRinging', smooth: 'predSmooth', uniform: 'predUniform'};
  $('prediction').innerHTML = mixed(tr(pred[currentPreset] ?? 'predTypical'));
  document.title = `${plain(tr('title'))} · EEVL`;
  $('equations').innerHTML = equations.map(eq => `<div class="equation-block"><h3>${mixed(tr(eq.heading))}</h3><p>${mixed(tr(eq.text))}</p>${eq.latex.map(l => `<div class="equation" tabindex="0">${katex.renderToString(l, katexOptions(true))}</div>`).join('')}</div>`).join('');
  $('canvas-original').setAttribute('aria-label', plain(tr('labelOriginal')));
  $('canvas-reconstructed').setAttribute('aria-label', plain(tr('labelReconstructed')));
  $('canvas-error').setAttribute('aria-label', plain(tr('labelError')));
  $('basis').setAttribute('aria-label', tr('basisDesc'));
}

// ---------- Input ----------
const imageKey = () => form.querySelector('input[name="image"]:checked')?.value ?? 'scene';
const tableName = () => form.querySelector('input[name="table"]:checked')?.value ?? 'jpeg';
const quality = () => Number($('quality-number').value);

function writeInput(p) {
  form.querySelector(`input[name="image"][value="${p.image}"]`).checked = true;
  form.querySelector(`input[name="table"][value="${p.table}"]`).checked = true;
  $('quality-number').value = p.quality;
  $('quality-slider').value = p.quality;
}

function currentAnalysis() {
  const key = imageKey();
  if (key === 'custom') {
    if (!customImage) throw Object.assign(new RangeError('IMAGE'), {code: 'IMAGE'});
    if (!analyses.has(customImage.id)) analyses.set(customImage.id, analyzeImage(customImage.image));
    return {key: customImage.id, analysis: analyses.get(customImage.id)};
  }
  if (!analyses.has(key)) analyses.set(key, analyzeImage(syntheticImage(key)));
  return {key, analysis: analyses.get(key)};
}

// ---------- Run ----------
function schedule(delay = 60) { clearTimeout(timer); timer = setTimeout(run, delay); }

function run() {
  try {
    const current = currentAnalysis();
    if (analysis !== current.analysis) {
      analysis = current.analysis;
      selected = defaultBlock(analysis);
    }
    encoded = encode(analysis, {quality: quality(), table: tableName()});
    showError('');
    render();
    ensureCurves(current.key);
    appStateChanged();
  } catch (error) {
    console.error(error);
    showError(error?.code || 'GENERIC');
  }
}

function defaultBlock(a) {
  // Start on a block with structure: the one with the largest AC energy near the centre.
  let best = {bx: Math.floor(a.blocksX / 2), by: Math.floor(a.blocksY / 2)}, bestEnergy = -1;
  for (let by = 0; by < a.blocksY; by++) for (let bx = 0; bx < a.blocksX; bx++) {
    const b = by * a.blocksX + bx;
    let e = 0;
    for (let i = 1; i < 64; i++) e += a.coefficients[b * 64 + i] ** 2;
    const dist = Math.hypot(bx - a.blocksX / 2, by - a.blocksY / 2);
    const score = Math.min(e, 4e5) / (1 + 0.15 * dist);
    if (score > bestEnergy) { bestEnergy = score; best = {bx, by}; }
  }
  return best;
}

function showError(code) {
  errorCode = code;
  $('error-box').hidden = !code;
  $('error-box').innerHTML = code ? mixed(tr(`err${code}`) === `err${code}` ? tr('errGeneric') : tr(`err${code}`)) : '';
  document.querySelector('.results').classList.toggle('stale', Boolean(code));
}

function ensureCurves(key) {
  let pending = false;
  for (const table of ['jpeg', 'uniform']) {
    const id = `${key}|${table}`;
    if (curves.has(id)) continue;
    pending = true;
    curves.set(id, null);
    setTimeout(() => {
      curves.set(id, rateDistortion(analyses.get(key), table));
      renderRd();
    }, 30);
  }
  if (!pending) renderRd();
}

// ---------- Rendering ----------
function render() {
  if (!encoded) return;
  drawImages();
  renderMetrics();
  renderInspector();
  drawBasis();
  renderRd();
}

function paint(canvas, pixels, width, height) {
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(width, height);
  for (let i = 0; i < pixels.length; i++) {
    const v = pixels[i], j = 4 * i;
    image.data[j] = image.data[j + 1] = image.data[j + 2] = v;
    image.data[j + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  ctx.strokeStyle = '#ff8a00';
  ctx.lineWidth = 1;
  ctx.strokeRect(selected.bx * 8 - 0.5, selected.by * 8 - 0.5, 9, 9);
}

function drawImages() {
  const {width, height, pixels} = analysis;
  paint($('canvas-original'), pixels, width, height);
  paint($('canvas-reconstructed'), encoded.reconstruction, width, height);
  const error = new Uint8ClampedArray(pixels.length);
  for (let i = 0; i < error.length; i++) error[i] = 4 * Math.abs(pixels[i] - encoded.reconstruction[i]);
  paint($('canvas-error'), error, width, height);
}

function renderMetrics() {
  const e = encoded, bytes = e.bits / 8;
  const size = bytes >= 1024 ? `${fixed(bytes / 1024, 1)} KiB` : `${Math.round(bytes)} B`;
  const raw = (analysis.width * analysis.height) / 1024;
  const items = [
    ['mPsnr', `${fixed(e.psnr, 2)} dB`, 'psnr'],
    ['mRate', `${fixed(e.bpp, 3)} ${tr('unitBpp')}`, 'rate'],
    ['mRatio', `${fixed(e.compressionRatio, 1)} : 1`, ''],
    ['mSize', `${size} / ${fixed(raw, 0)} KiB`, ''],
    ['mMse', fixed(e.mse, 2), ''],
    ['mZeros', `${fixed(100 * e.zeroFraction, 1)} %`, ''],
    ['mBreakdown', `${e.breakdown.dcHuffman} · ${e.breakdown.acHuffman} · ${e.breakdown.amplitude}`, 'wide']
  ];
  $('metrics').innerHTML = items.map(([k, v, cls]) => `<div class="${cls ? `metric-${cls}` : ''}"><span>${mixed(tr(k))}</span><strong>${escapeHtml(v)}</strong></div>`).join('');
}

/** Cells of an 8 × 8 grid: [text, class, background, colour]. The colours are set one by one: a lesson refuses style attributes. */
function fillGrid(id, cells) {
  $(id).replaceChildren(...cells.map(([text, name = '', background = '', color = '']) => {
    const cell = document.createElement('span');
    cell.className = name;
    cell.textContent = text;
    Object.assign(cell.style, {background, color});
    return cell;
  }));
}
const grayCell = v => [v, '', `rgb(${v},${v},${v})`, v > 140 ? '#111' : '#fff'];

function renderInspector() {
  const info = inspectBlock(analysis, encoded, selected.bx, selected.by);
  $('inspector-title').innerHTML = mixed(tr('inspectorTitle', {bx: info.bx, by: info.by}));
  fillGrid('grid-pixels', Array.from(info.original, v => grayCell(Math.round(v))));
  const maxAbs = Math.max(1, ...Array.from(info.coefficients, Math.abs));
  fillGrid('grid-dct', Array.from(info.coefficients, v => {
    const a = Math.min(1, Math.log1p(Math.abs(v)) / Math.log1p(maxAbs));
    const color = v >= 0 ? `rgba(18,100,162,${(0.08 + 0.7 * a).toFixed(2)})` : `rgba(194,92,40,${(0.08 + 0.7 * a).toFixed(2)})`;
    return [Math.round(v), a > 0.6 ? 'strong' : '', color];
  }));
  const maxQ = Math.max(...info.table);
  fillGrid('grid-table', Array.from(info.table, v => [v, '', `rgba(122,90,245,${(0.06 + 0.55 * v / maxQ).toFixed(2)})`]));
  fillGrid('grid-levels', Array.from(info.levels, v => [v, v === 0 ? 'zero' : 'nonzero']));
  fillGrid('grid-recon', Array.from(info.reconstructed, grayCell));
  const s = info.symbols;
  const list = [`<li class="sym-dc">${escapeHtml(tr('symbolsDc', {diff: s.dc.difference, size: s.dc.size}))}</li>`];
  for (const sym of s.ac) {
    if (sym.symbol === 0x00) list.push(`<li class="sym-eob">${escapeHtml(tr('symbolsEob'))}</li>`);
    else if (sym.symbol === 0xf0) list.push(`<li>${escapeHtml(tr('symbolsZrl'))}</li>`);
    else list.push(`<li>${escapeHtml(tr('symbolsPair', {run: sym.run, value: sym.value, size: sym.size}))}</li>`);
  }
  $('symbols').innerHTML = list.join('');
  $('symbols-summary').textContent = tr('symbolsSummary', {nonzero: info.nonzero, bits: info.bits});
  selected.levels = info.levels;
}

let basisCache = null;
function drawBasis() {
  const canvas = $('basis'), tile = 40, gap = 2, size = 8 * tile + 7 * gap;
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!basisCache) {
    basisCache = ctx.createImageData(size, size);
    for (let u = 0; u < 8; u++) for (let v = 0; v < 8; v++) {
      const basis = dctBasis(u, v), max = Math.max(...Array.from(basis, Math.abs));
      for (let py = 0; py < tile; py++) for (let px = 0; px < tile; px++) {
        const value = basis[Math.floor(py / 5) * 8 + Math.floor(px / 5)] / max;
        const g = Math.round(128 + 127 * value), x = v * (tile + gap) + px, y = u * (tile + gap) + py, j = 4 * (y * size + x);
        basisCache.data[j] = basisCache.data[j + 1] = basisCache.data[j + 2] = g;
        basisCache.data[j + 3] = 255;
      }
    }
  }
  ctx.putImageData(basisCache, 0, 0);
  const levels = selected.levels;
  if (!levels) return;
  ctx.strokeStyle = '#1e88e5';
  ctx.lineWidth = 3;
  for (let i = 0; i < 64; i++) if (levels[i] !== 0) {
    const u = Math.floor(i / 8), v = i % 8;
    ctx.strokeRect(v * (tile + gap) + 1.5, u * (tile + gap) + 1.5, tile - 3, tile - 3);
  }
}

function renderRd() {
  if (!encoded || !analysis) return;
  const key = imageKey() === 'custom' ? customImage?.id : imageKey();
  const sets = ['jpeg', 'uniform'].map(t => ({table: t, data: curves.get(`${key}|${t}`)}));
  const W = 560, H = 320, pad = {l: 52, r: 16, t: 14, b: 46};
  const all = sets.flatMap(s => s.data ?? []).concat([{bpp: encoded.bpp, psnr: encoded.psnr}]).filter(p => Number.isFinite(p.psnr));
  const xMax = Math.max(0.5, ...all.map(p => p.bpp)) * 1.05;
  const {min: yMin, max: yMax} = psnrAxis(all.map(p => p.psnr));
  const sx = x => pad.l + (x / xMax) * (W - pad.l - pad.r);
  const sy = y => pad.t + ((yMax - Math.min(yMax, y)) / (yMax - yMin)) * (H - pad.t - pad.b);
  let svg = '';
  for (let i = 0; i <= 5; i++) {
    const v = yMin + ((yMax - yMin) * i) / 5, x = (xMax * i) / 5;
    svg += `<path class="grid" d="M${pad.l} ${sy(v).toFixed(1)}H${W - pad.r}"/><text class="tick" x="${pad.l - 6}" y="${(sy(v) + 4).toFixed(1)}" text-anchor="end">${fixed(v, 0)}</text>`;
    svg += `<text class="tick" x="${sx(x).toFixed(1)}" y="${H - pad.b + 16}" text-anchor="middle">${fixed(x, x < 2 ? 2 : 1)}</text>`;
  }
  svg += `<path class="axis" d="M${pad.l} ${pad.t}V${H - pad.b}H${W - pad.r}"/>`;
  let pendingCurve = false;
  for (const set of sets) {
    if (!set.data) { pendingCurve = true; continue; }
    const pts = set.data.filter(p => Number.isFinite(p.psnr));
    svg += `<path class="rd-${set.table}" d="${pts.map((p, i) => `${i ? 'L' : 'M'}${sx(p.bpp).toFixed(1)} ${sy(p.psnr).toFixed(1)}`).join('')}"/>`;
    pts.forEach(p => { svg += `<circle class="rd-pt-${set.table}" cx="${sx(p.bpp).toFixed(1)}" cy="${sy(p.psnr).toFixed(1)}" r="3"><title>Q = ${p.quality}: ${fixed(p.bpp, 3)} bpp, ${fixed(p.psnr, 1)} dB</title></circle>`; });
  }
  if (Number.isFinite(encoded.psnr)) svg += `<circle class="rd-current" cx="${sx(encoded.bpp).toFixed(1)}" cy="${sy(encoded.psnr).toFixed(1)}" r="7"/>`;
  if (pendingCurve) svg += `<text class="tick" x="${W / 2}" y="${pad.t + 18}" text-anchor="middle">${escapeHtml(tr('rdComputing'))}</text>`;
  svg += `<text class="axis-title" x="${(pad.l + W - pad.r) / 2}" y="${H - 8}" text-anchor="middle">${escapeHtml(tr('rdAxisX'))}</text>`;
  svg += `<text class="axis-title" transform="translate(14 ${(pad.t + H - pad.b) / 2}) rotate(-90)" text-anchor="middle">${escapeHtml(tr('rdAxisY'))}</text>`;
  $('rd-content').innerHTML = svg;
  $('rd-title').textContent = plain(tr('rdTitle'));
  $('rd-desc').textContent = tr('rdDesc');
  $('rd-current').innerHTML = mixed(tr(Number.isFinite(encoded.psnr) ? 'rdCurrent' : 'rdCurrentExact', {q: encoded.quality}));
}

// ---------- Upload ----------
async function loadUpload(file) {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_UPLOAD_SIDE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(bounds.side[0], Math.round(bitmap.width * scale)), height = Math.max(bounds.side[0], Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0, width, height);
    const rgba = ctx.getImageData(0, 0, width, height).data;
    const pixels = new Uint8ClampedArray(width * height);
    for (let i = 0; i < pixels.length; i++) pixels[i] = Math.round(0.299 * rgba[4 * i] + 0.587 * rgba[4 * i + 1] + 0.114 * rgba[4 * i + 2]);
    customImage = {id: `custom-${Date.now()}`, image: {width, height, pixels}};
    $('custom-choice').hidden = false;
    $('image-left').hidden = true;
    form.querySelector('input[name="image"][value="custom"]').checked = true;
    currentPreset = '';
    document.querySelectorAll('.experiments button').forEach(b => b.setAttribute('aria-pressed', 'false'));
    run();
  } catch (error) {
    console.error(error);
    $('error-box').hidden = false;
    $('error-box').textContent = tr('uploadError');
  }
}

// ---------- Events ----------
function openInput(input, preset) {
  currentPreset = preset;
  document.querySelectorAll('.experiments button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.preset === preset)));
  writeInput(input);
  applyTranslations();
  run();
}
const selectPreset = name => openInput(presets[name], name);

const state = {
  id: 'image-compression-dct', version: 1, check: checkState,
  read: () => ({image: imageKey(), table: tableName(), quality: quality(), preset: currentPreset, block: {bx: selected.bx, by: selected.by}}),
  write(input) {
    const left = input.image === 'custom';
    $('image-left').hidden = !left;
    openInput(left ? {...input, image: presets.typical.image} : input, input.preset);
    if (left) return;
    selected = {...input.block};
    render();
  }
};

function pickBlock(event) {
  if (!analysis) return;
  const rect = event.currentTarget.getBoundingClientRect();
  const x = ((event.clientX - rect.left) / rect.width) * analysis.width, y = ((event.clientY - rect.top) / rect.height) * analysis.height;
  selected = {bx: Math.min(analysis.blocksX - 1, Math.max(0, Math.floor(x / 8))), by: Math.min(analysis.blocksY - 1, Math.max(0, Math.floor(y / 8)))};
  render();
}

document.querySelectorAll('.experiments button[data-preset]').forEach(b => b.addEventListener('click', () => selectPreset(b.dataset.preset)));
form.addEventListener('submit', e => e.preventDefault());
form.querySelectorAll('input[name="image"], input[name="table"]').forEach(r => r.addEventListener('change', () => run()));
$('quality-slider').addEventListener('input', e => { $('quality-number').value = e.target.value; schedule(); });
$('quality-number').addEventListener('input', e => {
  const v = Number(e.target.value);
  if (Number.isInteger(v) && v >= 1 && v <= 100) $('quality-slider').value = v;
  schedule(150);
});
$('upload').addEventListener('change', e => { const file = e.target.files?.[0]; if (file) loadUpload(file); e.target.value = ''; });
document.querySelectorAll('canvas.pick').forEach(c => c.addEventListener('click', pickBlock));
$('reset').addEventListener('click', () => { if (!resetAppState(state)) selectPreset('typical'); });
document.addEventListener('languagechange', () => {
  if (!dictionary.en) return;
  applyTranslations();
  render();
  if (errorCode) showError(errorCode);
});

try {
  await initialize();
  dictionary = await fetch(new URL('./locales.json', import.meta.url)).then(r => r.json());
  // In a slide the quality comes first: it is what a lesson changes most.
  if (lessonView) form.prepend($('quality-number').closest('.field-group'));
  // Each image takes more than a second of calculation: the first experiment only opens when there are no values in the address.
  if (!await openAppState(state, t)) selectPreset('typical');
  setupLessonParts({label: part => tr(`part-${part}`), fullPage: t('fullSimulator'), stateHash: () => appStateHash(state), text: tr, fixed: t('fixedValues')});
} catch (error) {
  console.error(error);
  showError('GENERIC');
}
