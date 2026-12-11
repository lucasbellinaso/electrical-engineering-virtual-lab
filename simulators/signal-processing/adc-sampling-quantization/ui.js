import { initialize } from '../../../assets/js/common.js';
import { language } from '../../../assets/js/i18n.js';
import {engineeringAxis} from '../../../assets/js/graphics/engineering-axis.js';
import katex from '../../../assets/vendor/katex/katex.mjs';
import { defaults, presets, simulate } from './model.js';
import { steps } from './equations.js';

const $ = id => document.getElementById(id);
const form = $('parameters');

const DEFAULT_TIME_Y_RANGE = [-4.2, 4.2];
const DEFAULT_SPEC_Y_RANGE = [-110, 5];

let dictionary = {};
let currentPreset = 'nyquist';
let secTab = 'error';
let timeYRange = [...DEFAULT_TIME_Y_RANGE];
let lastResult = null;
let lastErrorCode = '';

const tr = (key, values = {}) =>
  Object.entries(values).reduce(
    (s, [k, v]) => s.replaceAll(`{${k}}`, String(v)),
    dictionary[language]?.[key] ?? dictionary.en?.[key] ?? key
  );

const escapeHtml = s =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const formatNum = (x, digits = 4) => {
  if (!Number.isFinite(x)) return '∞';
  return new Intl.NumberFormat('en', {useGrouping: false,
    maximumSignificantDigits: digits,
    notation: x !== 0 && (Math.abs(x) < 1e-3 || Math.abs(x) >= 1e5) ? 'scientific' : 'standard'
  }).format(Object.is(x, -0) ? 0 : x);
};

const formatFixed = (x, decimals = 2) => {
  if (!Number.isFinite(x)) return '∞';
  return new Intl.NumberFormat('en', {useGrouping: false,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  }).format(Object.is(x, -0) ? 0 : x);
};

const TOKEN_RE = /6\.02N \+ 1\.76|6,02N \+ 1,76|\[V_min, V_max\]|\[−Δ\/2, Δ\/2\]|Δ\/√12|±Δ\/2|\+Δ\/2|2\^N − 1|2\^N|f_s \/ f_max|f_Nyq = f_s\/2|f_max > f_Nyq|f_alias|f_Nyq|V_min|V_max|V_dc|e_q\[n\]|x_q\[n\]|x̂\(t\)|x\(t\)|x\[n\]|f_s|f_0|f_2|f_c|A_2|R_b|e_q|x_q|Δ|φ/g;

const TOKEN_LATEX = new Map([
  ['6.02N + 1.76', String.raw`6.02N + 1.76`],
  ['6,02N + 1,76', String.raw`6{,}02N + 1{,}76`],
  ['[V_min, V_max]', String.raw`[V_{\min}, V_{\max}]`],
  ['[−Δ/2, Δ/2]', String.raw`[-\Delta/2, \Delta/2]`],
  ['Δ/√12', String.raw`\Delta/\sqrt{12}`],
  ['±Δ/2', String.raw`\pm\Delta/2`],
  ['+Δ/2', String.raw`+\Delta/2`],
  ['2^N − 1', String.raw`2^N - 1`],
  ['2^N', String.raw`2^N`],
  ['f_s / f_max', String.raw`f_s / f_{\max}`],
  ['f_Nyq = f_s/2', String.raw`f_{\text{Nyq}} = f_s/2`],
  ['f_max > f_Nyq', String.raw`f_{\max} > f_{\text{Nyq}}`],
  ['f_alias', String.raw`f_{\text{alias}}`],
  ['f_Nyq', String.raw`f_{\text{Nyq}}`],
  ['V_min', String.raw`V_{\min}`],
  ['V_max', String.raw`V_{\max}`],
  ['V_dc', String.raw`V_{\text{dc}}`],
  ['e_q[n]', String.raw`e_q[n]`],
  ['x_q[n]', String.raw`x_q[n]`],
  ['x̂(t)', String.raw`\hat{x}(t)`],
  ['x(t)', String.raw`x(t)`],
  ['x[n]', String.raw`x[n]`],
  ['f_s', String.raw`f_s`],
  ['f_0', String.raw`f_0`],
  ['f_2', String.raw`f_2`],
  ['f_c', String.raw`f_c`],
  ['A_2', String.raw`A_2`],
  ['R_b', String.raw`R_b`],
  ['e_q', String.raw`e_q`],
  ['x_q', String.raw`x_q`],
  ['Δ', String.raw`\Delta`],
  ['φ', String.raw`\varphi`]
]);

function renderInlineMath(text) {
  let out = '';
  let last = 0;
  for (const match of text.matchAll(TOKEN_RE)) {
    const idx = match.index ?? 0;
    if (idx > last) out += escapeHtml(text.slice(last, idx));
    const tok = match[0];
    const latex = TOKEN_LATEX.get(tok);
    out += latex
      ? katex.renderToString(latex, { displayMode: false, throwOnError: false, trust: false, output: 'htmlAndMathml' })
      : escapeHtml(tok);
    last = idx + tok.length;
  }
  if (last < text.length) out += escapeHtml(text.slice(last));
  return out;
}

function applyTranslations() {
  document.querySelectorAll('[data-m]').forEach(el => {
    const key = el.getAttribute('data-m');
    el.innerHTML = renderInlineMath(tr(key));
  });
  document.querySelectorAll('[data-m-aria]').forEach(el => {
    const key = el.getAttribute('data-m-aria');
    el.setAttribute('aria-label', tr(key));
  });
  updatePrediction();
  renderEquations();
}

function updatePrediction() {
  const keyMap = {
    nyquist: 'predNyquist',
    aliasing: 'predAliasing',
    coarse: 'predCoarse',
    clipping: 'predClipping',
    antialiasing: 'predAntiAliasing'
  };
  const key = keyMap[currentPreset] || 'predNyquist';
  $('prediction').innerHTML = renderInlineMath(tr(key));
}

function readParams() {
  const fd = new FormData(form);
  return {
    waveform: String(fd.get('waveform') || 'sine'),
    amplitude: Number($('amp-input').value),
    frequency: Number($('freq-input').value),
    phaseDeg: Number($('phase-input').value),
    dcOffset: Number($('dc-input').value),
    amplitude2: Number($('amp2-input').value),
    frequency2: Number($('freq2-input').value),
    sampleRate: Number($('fs-input').value),
    durationMs: Number($('dur-input').value),
    antiAliasing: $('aaf-check').checked,
    cutoffHz: Number($('cutoff-input').value),
    reconstruction: String(fd.get('reconstruction') || 'zoh'),
    bits: Number.parseInt($('bits-input').value, 10),
    vMin: Number($('vmin-input').value),
    vMax: Number($('vmax-input').value),
    quantizerType: String(fd.get('quantizerType') || 'mid-tread')
  };
}

function writeParams(p) {
  const wfRadio = form.querySelector(`input[name="waveform"][value="${p.waveform}"]`);
  if (wfRadio) wfRadio.checked = true;
  $('amp-input').value = p.amplitude;
  $('amp-slider').value = Math.min(10, Math.max(0.1, p.amplitude));
  $('freq-input').value = p.frequency;
  $('freq-slider').value = Math.min(2000, Math.max(10, p.frequency));
  $('phase-input').value = p.phaseDeg;
  $('dc-input').value = p.dcOffset;
  $('amp2-input').value = p.amplitude2;
  $('freq2-input').value = p.frequency2;
  $('fs-input').value = p.sampleRate;
  $('fs-slider').value = Math.min(5000, Math.max(100, p.sampleRate));
  $('dur-input').value = p.durationMs;
  $('aaf-check').checked = Boolean(p.antiAliasing);
  $('cutoff-input').value = p.cutoffHz;
  const recRadio = form.querySelector(`input[name="reconstruction"][value="${p.reconstruction}"]`);
  if (recRadio) recRadio.checked = true;
  $('bits-input').value = p.bits;
  $('bits-slider').value = p.bits;
  $('vmin-input').value = p.vMin;
  $('vmax-input').value = p.vMax;
  const qtRadio = form.querySelector(`input[name="quantizerType"][value="${p.quantizerType}"]`);
  if (qtRadio) qtRadio.checked = true;
  syncConditionalFields();
}

function syncConditionalFields() {
  const wf = form.querySelector('input[name="waveform"]:checked')?.value;
  $('two-tone-fields').hidden = wf !== 'two-tone';
  $('aaf-cutoff-group').hidden = !$('aaf-check').checked;
}

function showError(code) {
  lastErrorCode = code;
  const box = $('error-box');
  if (!code) {
    box.hidden = true;
    box.textContent = '';
    return;
  }
  const map = {
    INVALID_RANGE: 'errInvalidRange',
    TOO_FEW_SAMPLES: 'errTooFewSamples',
    TOO_MANY_SAMPLES: 'errTooManySamples'
  };
  box.innerHTML = renderInlineMath(tr(map[code] || 'errGeneric'));
  box.hidden = false;
}

function renderMetrics(res) {
  const m = res.metrics;
  const items = [
    [tr('mDelta'), `${formatNum(m.delta, 4)} V`],
    [tr('mLevels'), `${m.levels}`],
    [tr('mNyquist'), `${formatNum(m.nyquistFreq, 4)} Hz`],
    [tr('mAlias'), `${formatNum(m.aliasFreq1, 4)} Hz`],
    [tr('mRmsErr'), `${formatNum(m.rmsError, 4)} V`],
    [tr('mTheoryErr'), `${formatNum(m.theoreticalRmsError, 4)} V`],
    [tr('mSqnr'), Number.isFinite(m.measuredSqnrDb) ? `${formatFixed(m.measuredSqnrDb, 2)} dB` : '∞'],
    [tr('mTheorySqnr'), `${formatFixed(m.theoreticalSqnrDb, 2)} dB`],
    [tr('mEnob'), `${formatFixed(m.enob, 2)} bits`],
    [tr('mMeanErr'), `${formatNum(m.meanError, 3)} V`],
    [tr('mSaturation'), `${formatFixed(m.saturationPct, 1)}%`],
    [tr('mBitRate'), m.bitRateBps >= 1000 ? `${formatNum(m.bitRateBps / 1000, 4)} kbps` : `${m.bitRateBps} bps`]
  ];

  $('metrics-grid').innerHTML = items
    .map(([label, val]) => `<div><span>${renderInlineMath(label)}</span><strong>${escapeHtml(val)}</strong></div>`)
    .join('');

  const badges = [];
  if (m.isAliased) {
    badges.push(`<span class="badge badge-warn">${renderInlineMath(tr('statusAliasing', { f: formatNum(m.aliasFreq1, 4) }))}</span>`);
  } else {
    badges.push(`<span class="badge badge-ok">${renderInlineMath(tr('statusNyquistOk', { ratio: formatFixed(m.nyquistRatio, 2) }))}</span>`);
  }
  if (m.saturationPct > 0) {
    badges.push(`<span class="badge badge-warn">${renderInlineMath(tr('statusClipped', { pct: formatFixed(m.saturationPct, 1) }))}</span>`);
  }
  $('status-badges').innerHTML = badges.join('');
}

function buildTicks(min, max, count = 5) {
  const ticks = [];
  for (let i = 0; i <= count; i++) {
    ticks.push(min + ((max - min) * i) / count);
  }
  return ticks;
}

function renderTimePlot(res) {
  const W = 760;
  const H = 290;
  const pad = { l: 54, r: 18, t: 16, b: 36 };
  const pw = W - pad.l - pad.r;
  const ph = H - pad.t - pad.b;

  const tMax = res.params.durationMs;
  const timeUnit = engineeringAxis('s', [0, tMax / 1000]);
  const [yMin, yMax] = timeYRange;
  const sx = t => pad.l + (t / tMax) * pw;
  const sy = y => pad.t + ((yMax - y) / (yMax - yMin)) * ph;

  // Check if any values fall outside fixed Y range
  let outOfBounds = false;
  for (const y of res.xCont) {
    if (y < yMin || y > yMax) { outOfBounds = true; break; }
  }
  if (!outOfBounds) {
    for (const y of res.xRecon) {
      if (y < yMin || y > yMax) { outOfBounds = true; break; }
    }
  }
  $('time-clip-badge').hidden = !outOfBounds;

  let grid = '';
  for (const y of buildTicks(yMin, yMax, 4)) {
    const py = sy(y);
    grid += `<line class="grid" x1="${pad.l}" y1="${py}" x2="${W - pad.r}" y2="${py}"/>`;
    grid += `<text class="tick-label" x="${pad.l - 7}" y="${py + 4}" text-anchor="end">${escapeHtml(formatFixed(y, 2))}</text>`;
  }
  for (const x of buildTicks(0, tMax, 5)) {
    const px = sx(x);
    grid += `<line class="grid" x1="${px}" y1="${pad.t}" x2="${px}" y2="${H - pad.b}"/>`;
    grid += `<text class="tick-label" x="${px}" y="${H - 12}" text-anchor="middle">${escapeHtml(timeUnit ? timeUnit.format(x / 1000) : formatFixed(x, 1))}</text>`;
  }

  // Optional quantization grid levels when bits <= 4
  let qGrid = '';
  if (res.params.bits <= 4) {
    const { vMin } = res.params;
    const { delta, levels } = res.metrics;
    const offset = res.params.quantizerType === 'mid-rise' ? 0.5 : 0;
    for (let k = 0; k < levels; k++) {
      const y = vMin + (k + offset) * delta;
      if (y >= yMin && y <= yMax) {
        const py = sy(y);
        qGrid += `<line class="grid" stroke-opacity="0.45" x1="${pad.l}" y1="${py}" x2="${W - pad.r}" y2="${py}"/>`;
      }
    }
  }

  const contPath = res.timeMsCont
    .map((t, i) => `${i === 0 ? 'M' : 'L'}${sx(t).toFixed(2)},${sy(res.xCont[i]).toFixed(2)}`)
    .join(' ');
  const reconPath = res.timeMsCont
    .map((t, i) => `${i === 0 ? 'M' : 'L'}${sx(t).toFixed(2)},${sy(res.xRecon[i]).toFixed(2)}`)
    .join(' ');

  const vMinY = sy(res.params.vMin);
  const vMaxY = sy(res.params.vMax);
  const limitLines =
    `<line class="curve-limit" x1="${pad.l}" y1="${vMinY}" x2="${W - pad.r}" y2="${vMinY}"/>` +
    `<line class="curve-limit" x1="${pad.l}" y1="${vMaxY}" x2="${W - pad.r}" y2="${vMaxY}"/>`;

  const dots = res.samples.length <= 240
    ? res.samples
        .map(s => `<circle class="sample-dot${s.saturated ? ' clipped' : ''}" cx="${sx(s.timeMs).toFixed(2)}" cy="${sy(s.analog).toFixed(2)}" r="3.2"/>`)
        .join('')
    : '';

  $('time-plot').innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(tr('timeTitle'))}">
      <defs>
        <clipPath id="time-clip"><rect x="${pad.l}" y="${pad.t}" width="${pw}" height="${ph}"/></clipPath>
      </defs>
      ${grid}
      <line class="axis" x1="${pad.l}" y1="${pad.t}" x2="${pad.l}" y2="${H - pad.b}"/>
      <line class="axis" x1="${pad.l}" y1="${H - pad.b}" x2="${W - pad.r}" y2="${H - pad.b}"/>
      <g clip-path="url(#time-clip)">
        ${qGrid}
        ${limitLines}
        <path class="curve-analog" d="${contPath}"/>
        <path class="curve-quant" d="${reconPath}"/>
        ${dots}
      </g>
      <text class="tick-label" x="${W - pad.r}" y="${H - 2}" text-anchor="end">t (${timeUnit?.label ?? 'ms'})</text>
      <text class="tick-label" x="14" y="${pad.t + 10}">V</text>
    </svg>`;
}

function renderSecondaryPlot(res) {
  const W = 420;
  const H = 250;
  const pad = { l: 50, r: 16, t: 14, b: 34 };
  const pw = W - pad.l - pad.r;
  const ph = H - pad.t - pad.b;

  if (secTab === 'error') {
    const tMax = res.params.durationMs;
    const timeUnit = engineeringAxis('s', [0, tMax / 1000]);
    const maxAbsErr = Math.max(res.metrics.delta, ...res.samples.map(s => Math.abs(s.error)));
    const yLim = maxAbsErr * 1.15;
    const sx = t => pad.l + (t / tMax) * pw;
    const sy = y => pad.t + ((yLim - y) / (2 * yLim)) * ph;

    let grid = '';
    for (const y of buildTicks(-yLim, yLim, 4)) {
      const py = sy(y);
      grid += `<line class="grid" x1="${pad.l}" y1="${py}" x2="${W - pad.r}" y2="${py}"/>`;
      grid += `<text class="tick-label" x="${pad.l - 6}" y="${py + 4}" text-anchor="end">${escapeHtml(formatNum(y, 3))}</text>`;
    }

    const halfD = res.metrics.delta / 2;
    const bounds =
      `<line class="curve-limit" x1="${pad.l}" y1="${sy(halfD)}" x2="${W - pad.r}" y2="${sy(halfD)}"/>` +
      `<line class="curve-limit" x1="${pad.l}" y1="${sy(-halfD)}" x2="${W - pad.r}" y2="${sy(-halfD)}"/>`;

    const errPath = res.samples
      .map((s, i) => `${i === 0 ? 'M' : 'L'}${sx(s.timeMs).toFixed(2)},${sy(s.error).toFixed(2)}`)
      .join(' ');

    $('secondary-plot').innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(tr('tabError'))}">
        ${grid}
        <line class="axis" x1="${pad.l}" y1="${pad.t}" x2="${pad.l}" y2="${H - pad.b}"/>
        <line class="axis" x1="${pad.l}" y1="${sy(0)}" x2="${W - pad.r}" y2="${sy(0)}"/>
        ${bounds}
        <path class="curve-err" d="${errPath}"/>
        <text class="tick-label" x="${W - pad.r}" y="${H - 6}" text-anchor="end">t (${timeUnit?.label ?? 'ms'})</text>
      </svg>`;
    return;
  }

  // Transfer curve x_q vs x
  const pts = res.transferCurve;
  const xMin = pts[0].x;
  const xMax = pts[pts.length - 1].x;
  const yMin = res.params.vMin - res.metrics.delta * 0.5;
  const yMax = res.params.vMax + res.metrics.delta * 0.5;
  const sx = x => pad.l + ((x - xMin) / (xMax - xMin)) * pw;
  const sy = y => pad.t + ((yMax - y) / (yMax - yMin)) * ph;

  let grid = '';
  for (const y of buildTicks(yMin, yMax, 4)) {
    const py = sy(y);
    grid += `<line class="grid" x1="${pad.l}" y1="${py}" x2="${W - pad.r}" y2="${py}"/>`;
    grid += `<text class="tick-label" x="${pad.l - 6}" y="${py + 4}" text-anchor="end">${escapeHtml(formatFixed(y, 2))}</text>`;
  }
  for (const x of buildTicks(xMin, xMax, 4)) {
    const px = sx(x);
    grid += `<line class="grid" x1="${px}" y1="${pad.t}" x2="${px}" y2="${H - pad.b}"/>`;
    grid += `<text class="tick-label" x="${px}" y="${H - 10}" text-anchor="middle">${escapeHtml(formatFixed(x, 1))}</text>`;
  }

  const idealPath = `M${sx(xMin).toFixed(2)},${sy(xMin).toFixed(2)} L${sx(xMax).toFixed(2)},${sy(xMax).toFixed(2)}`;
  const stairPath = pts
    .map((pt, i) => `${i === 0 ? 'M' : 'L'}${sx(pt.x).toFixed(2)},${sy(pt.y).toFixed(2)}`)
    .join(' ');

  $('secondary-plot').innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(tr('tabTransfer'))}">
      <defs><clipPath id="tr-clip"><rect x="${pad.l}" y="${pad.t}" width="${pw}" height="${ph}"/></clipPath></defs>
      ${grid}
      <line class="axis" x1="${pad.l}" y1="${pad.t}" x2="${pad.l}" y2="${H - pad.b}"/>
      <line class="axis" x1="${pad.l}" y1="${H - pad.b}" x2="${W - pad.r}" y2="${H - pad.b}"/>
      <g clip-path="url(#tr-clip)">
        <path class="curve-spec-cont" d="${idealPath}"/>
        <path class="curve-transfer" d="${stairPath}"/>
      </g>
      <text class="tick-label" x="${W - pad.r}" y="${H - 2}" text-anchor="end">x (V)</text>
    </svg>`;
}

function renderSpectrumPlot(res) {
  const W = 420;
  const H = 250;
  const pad = { l: 50, r: 16, t: 14, b: 34 };
  const pw = W - pad.l - pad.r;
  const ph = H - pad.t - pad.b;

  const cont = res.spectra.continuous;
  const quant = res.spectra.sampled;
  const fMax = Math.max(
    res.metrics.nyquistFreq,
    cont.length ? cont[cont.length - 1].freqHz : res.metrics.nyquistFreq
  );
  const freqUnit = engineeringAxis('Hz', [0, fMax]);
  const [yMin, yMax] = DEFAULT_SPEC_Y_RANGE;
  const sx = f => pad.l + (f / fMax) * pw;
  const sy = db => pad.t + ((yMax - Math.max(yMin, Math.min(yMax, db))) / (yMax - yMin)) * ph;

  let grid = '';
  for (const db of [-100, -80, -60, -40, -20, 0]) {
    const py = sy(db);
    grid += `<line class="grid" x1="${pad.l}" y1="${py}" x2="${W - pad.r}" y2="${py}"/>`;
    grid += `<text class="tick-label" x="${pad.l - 6}" y="${py + 4}" text-anchor="end">${db}</text>`;
  }
  for (const f of buildTicks(0, fMax, 4)) {
    const px = sx(f);
    grid += `<line class="grid" x1="${px}" y1="${pad.t}" x2="${px}" y2="${H - pad.b}"/>`;
    grid += `<text class="tick-label" x="${px}" y="${H - 10}" text-anchor="middle">${escapeHtml(freqUnit ? freqUnit.format(f) : formatNum(f, 3))}</text>`;
  }

  const contPath = cont
    .map((b, i) => `${i === 0 ? 'M' : 'L'}${sx(b.freqHz).toFixed(2)},${sy(b.dbfs).toFixed(2)}`)
    .join(' ');
  const quantPath = quant
    .map((b, i) => `${i === 0 ? 'M' : 'L'}${sx(b.freqHz).toFixed(2)},${sy(b.dbfs).toFixed(2)}`)
    .join(' ');
  const nyqX = sx(res.metrics.nyquistFreq);

  $('spectrum-plot').innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(tr('spectrumTitle'))}">
      <defs><clipPath id="sp-clip"><rect x="${pad.l}" y="${pad.t}" width="${pw}" height="${ph}"/></clipPath></defs>
      ${grid}
      <line class="axis" x1="${pad.l}" y1="${pad.t}" x2="${pad.l}" y2="${H - pad.b}"/>
      <line class="axis" x1="${pad.l}" y1="${H - pad.b}" x2="${W - pad.r}" y2="${H - pad.b}"/>
      <g clip-path="url(#sp-clip)">
        <path class="curve-spec-cont" d="${contPath}"/>
        <path class="curve-spec-quant" d="${quantPath}"/>
        <line class="nyq-line" x1="${nyqX}" y1="${pad.t}" x2="${nyqX}" y2="${H - pad.b}"/>
      </g>
      <text class="tick-label" x="${W - pad.r}" y="${H - 2}" text-anchor="end">f (${freqUnit?.label ?? 'Hz'})</text>
      <text class="tick-label" x="10" y="${pad.t + 10}">dBFS</text>
    </svg>`;
}

function renderSamplesTable(res) {
  const rows = res.samples.slice(0, 120);
  $('samples-tbody').innerHTML = rows
    .map(
      s => `<tr class="${s.saturated ? 'is-clipped' : ''}">
        <td>${s.index}</td>
        <td>${escapeHtml(formatFixed(s.timeMs, 3))}</td>
        <td>${escapeHtml(formatFixed(s.analog, 4))}</td>
        <td>${escapeHtml(formatFixed(s.quantized, 4))}</td>
        <td>${escapeHtml(formatFixed(s.error, 4))}</td>
        <td>${s.code}</td>
        <td class="mono">${escapeHtml(s.binary)}</td>
        <td>${escapeHtml(s.saturated ? tr('clipYes') : tr('clipNo'))}</td>
      </tr>`
    )
    .join('');
}

function renderEquations() {
  const list = $('equations-list');
  const titles = ['eq1Title', 'eq2Title', 'eq3Title', 'eq4Title'];
  const descs = ['eq1Desc', 'eq2Desc', 'eq3Desc', 'eq4Desc'];
  list.innerHTML = steps
    .map((pair, idx) => {
      const formulas = pair
        .map(latex => `<div class="eq-math">${katex.renderToString(latex, { displayMode: true, throwOnError: false, trust: false, output: 'htmlAndMathml' })}</div>`)
        .join('');
      return `<div class="eq-step">
        <h3>${renderInlineMath(tr(titles[idx]))}</h3>
        <p>${renderInlineMath(tr(descs[idx]))}</p>
        ${formulas}
      </div>`;
    })
    .join('');
}

function runSimulation() {
  syncConditionalFields();
  try {
    const params = readParams();
    const res = simulate(params);
    lastResult = res;
    showError('');
    renderMetrics(res);
    renderTimePlot(res);
    renderSecondaryPlot(res);
    renderSpectrumPlot(res);
    renderSamplesTable(res);
  } catch (err) {
    showError(err?.message || 'GENERIC');
  }
}

function exportCsv() {
  if (!lastResult) return;
  const header = 'n,time_ms,analog_V,quantized_V,error_V,code,binary,saturated\n';
  const body = lastResult.samples
    .map(s => `${s.index},${s.timeMs},${s.analog},${s.quantized},${s.error},${s.code},${s.binary},${s.saturated ? 1 : 0}`)
    .join('\n');
  const blob = new Blob([header + body], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `adc-${lastResult.params.waveform}-${lastResult.params.bits}bit.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// Sync range <-> number inputs
function bindPair(numId, sliderId) {
  const num = $(numId);
  const sld = $(sliderId);
  num.addEventListener('input', () => {
    const v = Number(num.value);
    if (Number.isFinite(v)) sld.value = v;
    runSimulation();
  });
  sld.addEventListener('input', () => {
    num.value = sld.value;
    runSimulation();
  });
}

bindPair('amp-input', 'amp-slider');
bindPair('freq-input', 'freq-slider');
bindPair('fs-input', 'fs-slider');
bindPair('bits-input', 'bits-slider');

form.addEventListener('input', e => {
  if (!['amp-input', 'amp-slider', 'freq-input', 'freq-slider', 'fs-input', 'fs-slider', 'bits-input', 'bits-slider'].includes(e.target.id)) {
    runSimulation();
  }
});
form.addEventListener('change', runSimulation);

document.querySelectorAll('.experiments button[data-preset]').forEach(btn => {
  btn.addEventListener('click', () => {
    currentPreset = btn.getAttribute('data-preset');
    document.querySelectorAll('.experiments button').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
    writeParams(presets[currentPreset]);
    updatePrediction();
    runSimulation();
  });
});

document.querySelectorAll('.tab-btn[data-sec-tab]').forEach(btn => {
  btn.addEventListener('click', () => {
    secTab = btn.getAttribute('data-sec-tab');
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b === btn));
    if (lastResult) renderSecondaryPlot(lastResult);
  });
});

$('fit-scale-btn').addEventListener('click', () => {
  if (!lastResult) return;
  const vals = [...lastResult.xCont, ...lastResult.xRecon, lastResult.params.vMin, lastResult.params.vMax].filter(Number.isFinite);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const span = Math.max(hi - lo, 0.5);
  const margin = 0.1 * span;
  timeYRange = [lo - margin, hi + margin];
  renderTimePlot(lastResult);
});

$('reset-scale-btn').addEventListener('click', () => {
  timeYRange = [...DEFAULT_TIME_Y_RANGE];
  if (lastResult) renderTimePlot(lastResult);
});

$('reset-btn').addEventListener('click', () => {
  currentPreset = 'nyquist';
  document.querySelectorAll('.experiments button').forEach(b => b.setAttribute('aria-pressed', String(b.getAttribute('data-preset') === 'nyquist')));
  writeParams(defaults);
  timeYRange = [...DEFAULT_TIME_Y_RANGE];
  updatePrediction();
  runSimulation();
});

$('export-csv-btn').addEventListener('click', exportCsv);

document.addEventListener('languagechange', () => {
  applyTranslations();
  if (lastResult) {
    renderMetrics(lastResult);
    renderTimePlot(lastResult);
    renderSecondaryPlot(lastResult);
    renderSpectrumPlot(lastResult);
    renderSamplesTable(lastResult);
  }
  if (lastErrorCode) showError(lastErrorCode);
});

await initialize();
dictionary = await fetch('./locales.json').then(r => r.json());
writeParams(presets[currentPreset]);
document.querySelector('.experiments button[data-preset="nyquist"]')?.setAttribute('aria-pressed', 'true');
applyTranslations();
runSimulation();
