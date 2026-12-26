import {initialize} from '../../../assets/js/common.js';
import {escapeHtml} from '../../../assets/js/util.js';
import {language, t} from '../../../assets/js/i18n.js';
import {setupLessonParts} from '../../../assets/js/lesson-view.js';
import {appStateChanged, appStateHash, openAppState, resetAppState} from '../../../assets/js/app-state.js';
import katex from '../../../assets/vendor/katex/katex.mjs';
import {presets, simulate, checkState, RULES, bounds} from './model.js';
import {equations} from './equations.js';

const $ = id => document.getElementById(id);
const form = $('parameters');
const RULE_KEYS = {throughput: 'ruleThroughput', bba: 'ruleBba', bola: 'ruleBola'};
const PRED_KEYS = {drop: 'predDrop', oscillating: 'predOscillating', smallBuffer: 'predSmallBuffer', gapped: 'predGapped', mobile: 'predMobile'};

let dictionary = {};
let currentPreset = 'drop';
let result = null;
let errorCode = '';
let timer = 0;

const tr = (key, values = {}) => Object.entries(values).reduce(
  (s, [k, v]) => s.replaceAll(`{${k}}`, String(v)),
  dictionary[language]?.[key] ?? dictionary.en?.[key] ?? key
);
const comma = text => (language === 'en' ? text : text.replace('.', ','));
const fixed = (v, d = 2) => (Number.isFinite(v) ? comma(v.toFixed(d)) : '—');
const katexOptions = displayMode => ({displayMode, throwOnError: false, trust: false, output: 'htmlAndMathml'});
const mixed = text => String(text).split('$').map((part, i) => (i % 2 ? katex.renderToString(part, katexOptions(false)) : escapeHtml(part))).join('');
const plain = text => String(text).replace(/\$([^$]*)\$/g, (_, m) => m.replace(/\\[a-zA-Z]+\s*/g, '').replace(/[{}^_]/g, ''));

function applyTranslations() {
  document.querySelectorAll('[data-m]').forEach(el => { el.innerHTML = mixed(tr(el.dataset.m)); });
  document.querySelectorAll('[data-m-aria]').forEach(el => el.setAttribute('aria-label', plain(tr(el.dataset.mAria))));
  $('prediction').innerHTML = mixed(tr(PRED_KEYS[currentPreset] ?? 'predMobile'));
  document.title = `${plain(tr('title'))} · EEVL`;
  $('equations').innerHTML = equations.map(eq => `<div class="equation-block"><h3>${mixed(tr(eq.heading))}</h3><p>${mixed(tr(eq.text))}</p>${eq.latex.map(l => `<div class="equation" tabindex="0">${katex.renderToString(l, katexOptions(true))}</div>`).join('')}</div>`).join('');
}

// ---------- Input ----------
const radio = name => form.querySelector(`input[name="${name}"]:checked`)?.value;
function readInput() {
  return {
    trace: radio('trace'),
    meanMbps: Number($('mean-number').value),
    ladder: radio('ladder'),
    segmentDuration: Number($('segment').value),
    bufferMax: Number($('buffer-number').value),
    duration: Number($('duration').value),
    seed: Number($('seed').value)
  };
}
function writeInput(p) {
  form.querySelector(`input[name="trace"][value="${p.trace}"]`).checked = true;
  form.querySelector(`input[name="ladder"][value="${p.ladder}"]`).checked = true;
  $('mean-number').value = p.meanMbps; $('mean-slider').value = p.meanMbps;
  $('buffer-number').value = p.bufferMax; $('buffer-slider').value = p.bufferMax;
  $('segment').value = String(p.segmentDuration);
  $('duration').value = p.duration;
  $('seed').value = p.seed;
  syncSeed();
}
const visibleRules = () => RULES.filter(id => form.querySelector(`input[name="show"][value="${id}"]`).checked);
function syncSeed() { $('seed-group').hidden = radio('trace') !== 'mobile'; }

// ---------- Run ----------
function schedule(delay = 80) { clearTimeout(timer); timer = setTimeout(run, delay); }
function run() {
  try {
    result = simulate(readInput());
    showError('');
    render();
    appStateChanged();
  } catch (error) {
    if (!error?.code) console.error(error);
    showError(error?.code || 'GENERIC');
  }
}
function showError(code) {
  errorCode = code;
  $('error-box').hidden = !code;
  $('error-box').innerHTML = code ? mixed(tr(`err${code}`) === `err${code}` ? tr('errGeneric') : tr(`err${code}`)) : '';
  document.querySelector('.results').classList.toggle('stale', Boolean(code));
}

// ---------- Rendering ----------
function render() {
  if (!result) return;
  renderMetrics();
  renderTimeline();
  renderQoe();
}

function renderMetrics() {
  const best = RULES.reduce((a, id) => (result.sessions[id].qoe.perSegment > result.sessions[a].qoe.perSegment ? id : a), RULES[0]);
  $('metrics-rows').innerHTML = RULES.map(id => {
    const s = result.sessions[id];
    return `<tr class="rule-${id}${id === best ? ' best' : ''}">
      <th scope="row"><i class="dot"></i>${escapeHtml(tr(RULE_KEYS[id]))}</th>
      <td>${fixed(s.averageBitrate / 1000, 2)} Mbit/s</td>
      <td>${s.switches}</td>
      <td class="${s.rebufferTime > 0 ? 'bad' : ''}">${escapeHtml(tr('rebufferValue', {time: fixed(s.rebufferTime, 1), n: s.rebufferEvents}))}</td>
      <td>${fixed(s.startupDelay, 2)} s</td>
      <td><strong>${fixed(s.qoe.perSegment, 2)}</strong>${id === best ? ` <span class="tag">${escapeHtml(tr('bestQoe'))}</span>` : ''}</td>
    </tr>`;
  }).join('');
  $('trace-note').textContent = tr('traceMeanNote', {
    mean: fixed(result.traceMean / 1000, 2),
    ladder: result.ladder.map(r => fixed(r / 1000, r < 1000 ? 2 : 1)).join(' · ')
  });
}

function renderTimeline() {
  const W = 900, left = 58, right = 14, plotW = W - left - right;
  const horizon = Math.ceil(result.horizon / 10) * 10;
  const sx = t => left + (t / horizon) * plotW;
  const rules = visibleRules();
  const rate = {top: 22, h: 200}, buf = {top: 262, h: 160}, stall = {top: 450, rowH: 22};
  const height = stall.top + RULES.length * stall.rowH + 48;
  const maxRate = Math.max(...result.trace.values.slice(0, horizon + 1), result.ladder.at(-1)) / 1000 * 1.08;
  const ry = v => rate.top + rate.h - (v / maxRate) * rate.h;
  const bMax = result.parameters.bufferMax, by = v => buf.top + buf.h - (v / (bMax * 1.08)) * buf.h;
  let svg = '';
  // grids and axes
  const xStep = horizon <= 120 ? 20 : horizon <= 300 ? 30 : 60;
  for (let t = 0; t <= horizon; t += xStep) {
    svg += `<path class="grid" d="M${sx(t).toFixed(1)} ${rate.top}V${stall.top + RULES.length * stall.rowH}"/>`;
    svg += `<text class="tick" x="${sx(t).toFixed(1)}" y="${height - 26}" text-anchor="middle">${t}</text>`;
  }
  const yTicks = (max, n) => Array.from({length: n + 1}, (_, i) => (max * i) / n);
  for (const v of yTicks(maxRate / 1.08, 4)) svg += `<path class="grid" d="M${left} ${ry(v).toFixed(1)}H${W - right}"/><text class="tick" x="${left - 6}" y="${(ry(v) + 4).toFixed(1)}" text-anchor="end">${fixed(v, v < 10 ? 1 : 0)}</text>`;
  for (const v of yTicks(bMax, 3)) svg += `<path class="grid" d="M${left} ${by(v).toFixed(1)}H${W - right}"/><text class="tick" x="${left - 6}" y="${(by(v) + 4).toFixed(1)}" text-anchor="end">${fixed(v, 0)}</text>`;
  svg += `<text class="panel-label" x="${left}" y="${rate.top - 8}">${escapeHtml(tr('panelRate'))}</text>`;
  svg += `<text class="panel-label" x="${left}" y="${buf.top - 8}">${escapeHtml(tr('panelBuffer'))}</text>`;
  svg += `<text class="panel-label" x="${left}" y="${stall.top - 8}">${escapeHtml(tr('panelStalls'))}</text>`;
  svg += `<text class="axis-title" x="${left + plotW / 2}" y="${height - 6}" text-anchor="middle">${escapeHtml(tr('axisTime'))}</text>`;
  // throughput trace (step area)
  const values = result.trace.values, dt = result.trace.dt;
  let area = `M${sx(0)} ${ry(0)}`;
  for (let k = 0; k * dt < horizon; k++) area += `L${sx(k * dt).toFixed(1)} ${ry(values[k] / 1000).toFixed(1)}L${sx(Math.min(horizon, (k + 1) * dt)).toFixed(1)} ${ry(values[k] / 1000).toFixed(1)}`;
  area += `L${sx(horizon)} ${ry(0)}Z`;
  svg += `<path class="trace-area" d="${area}"/>`;
  // bitrate staircases
  for (const id of rules) {
    const recs = result.sessions[id].records;
    let d = '';
    recs.forEach((r, i) => {
      const t1 = i + 1 < recs.length ? recs[i + 1].start : r.end;
      d += `${i ? 'L' : 'M'}${sx(r.start).toFixed(1)} ${ry(r.bitrate / 1000).toFixed(1)}L${sx(t1).toFixed(1)} ${ry(r.bitrate / 1000).toFixed(1)}`;
    });
    svg += `<path class="rate-line line-${id}" d="${d}"/>`;
  }
  // buffer
  svg += `<path class="bmax" d="M${left} ${by(bMax).toFixed(1)}H${W - right}"/>`;
  for (const id of rules) {
    const curve = result.sessions[id].bufferCurve;
    svg += `<path class="buffer-line line-${id}" d="${curve.map(([t, b], i) => `${i ? 'L' : 'M'}${sx(t).toFixed(1)} ${by(b).toFixed(1)}`).join('')}"/>`;
  }
  // stalls rows
  RULES.forEach((id, row) => {
    const y = stall.top + row * stall.rowH, s = result.sessions[id];
    svg += `<rect class="stall-row${rules.includes(id) ? '' : ' muted'}" x="${left}" y="${y + 3}" width="${plotW}" height="${stall.rowH - 6}"/>`;
    svg += `<rect class="startup" x="${left}" y="${y + 3}" width="${(sx(s.startupDelay) - left).toFixed(1)}" height="${stall.rowH - 6}"/>`;
    for (const [a, b] of s.stalls) svg += `<rect class="stall" x="${sx(a).toFixed(1)}" y="${y + 3}" width="${Math.max(1.5, sx(b) - sx(a)).toFixed(1)}" height="${stall.rowH - 6}"><title>${fixed(b - a, 1)} s</title></rect>`;
    svg += `<circle class="dot-${id}" cx="${left - 10}" cy="${y + stall.rowH / 2}" r="5"/>`;
  });
  $('timeline').setAttribute('viewBox', `0 0 ${W} ${height}`);
  $('timeline-content').innerHTML = svg;
  $('timeline-title').textContent = tr('timelineTitle');
  $('timeline-desc').textContent = tr('timelineDesc');
}

function renderQoe() {
  const W = 900, left = 230, right = 20, rowH = 50, top = 14;
  const parts = RULES.map(id => result.sessions[id].qoe);
  const maxPos = Math.max(...parts.map(q => q.quality), 1);
  const maxNeg = Math.max(...parts.map(q => q.smoothness + q.rebuffer + q.startup), 0.001);
  const span = maxPos + maxNeg, zero = left + (maxNeg / span) * (W - left - right);
  const scale = v => (v / span) * (W - left - right);
  let svg = `<path class="axis" d="M${zero.toFixed(1)} ${top - 6}V${top + RULES.length * rowH}"/>`;
  RULES.forEach((id, i) => {
    const q = parts[i], y = top + i * rowH;
    svg += `<text class="row-label" x="${left - 10}" y="${y + 17}" text-anchor="end">${escapeHtml(tr(RULE_KEYS[id]))}</text>`;
    svg += `<rect class="b-quality" x="${zero.toFixed(1)}" y="${y + 4}" width="${scale(q.quality).toFixed(1)}" height="20"/>`;
    let x = zero;
    for (const [cls, v] of [['b-smooth', q.smoothness], ['b-rebuffer', q.rebuffer], ['b-startup', q.startup]]) {
      const w = scale(v);
      x -= w;
      if (w > 0.2) svg += `<rect class="${cls}" x="${x.toFixed(1)}" y="${y + 4}" width="${w.toFixed(1)}" height="20"><title>${fixed(v, 1)}</title></rect>`;
    }
    svg += `<text class="bar-label" x="${left - 10}" y="${y + 34}" text-anchor="end">${escapeHtml(tr('qoeBar', {total: fixed(q.total, 1), per: fixed(q.perSegment, 2)}))}</text>`;
  });
  $('qoe').setAttribute('viewBox', `0 0 ${W} ${top + RULES.length * rowH + 4}`);
  $('qoe-content').innerHTML = svg;
  $('qoe-title').textContent = plain(tr('qoeTitle'));
  $('qoe-desc').textContent = tr('qoeDesc');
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
  id: 'adaptive-streaming', version: 1, check: checkState,
  read: () => ({...readInput(), show: visibleRules(), preset: currentPreset}),
  write(input) {
    form.querySelectorAll('input[name="show"]').forEach(box => { box.checked = input.show.includes(box.value); });
    openInput(input, input.preset);
  }
};
function linkSlider(slider, number, delay) {
  $(slider).addEventListener('input', e => { $(number).value = e.target.value; schedule(delay); });
  $(number).addEventListener('input', e => { if (e.target.value !== '') $(slider).value = e.target.value; schedule(250); });
}
document.querySelectorAll('.experiments button[data-preset]').forEach(b => b.addEventListener('click', () => selectPreset(b.dataset.preset)));
form.addEventListener('submit', e => e.preventDefault());
form.querySelectorAll('input[name="trace"], input[name="ladder"]').forEach(r => r.addEventListener('change', () => { syncSeed(); run(); }));
form.querySelectorAll('input[name="show"]').forEach(c => c.addEventListener('change', () => render()));
linkSlider('mean-slider', 'mean-number', 60);
linkSlider('buffer-slider', 'buffer-number', 60);
$('segment').addEventListener('change', () => run());
$('duration').addEventListener('input', () => schedule(250));
$('seed').addEventListener('input', () => schedule(250));
$('new-realization').addEventListener('click', () => {
  const s = Number($('seed').value);
  $('seed').value = Number.isInteger(s) && s < bounds.seed[1] ? s + 1 : 1;
  run();
});
$('reset').addEventListener('click', () => { if (!resetAppState(state)) selectPreset('drop'); });
document.addEventListener('languagechange', () => {
  if (!dictionary.en) return;
  applyTranslations();
  render();
  if (errorCode) showError(errorCode);
});

try {
  await initialize();
  dictionary = await fetch(new URL('./locales.json', import.meta.url)).then(r => r.json());
  selectPreset('drop');
  await openAppState(state, t);
  setupLessonParts({label: part => tr(`part-${part}`), fullPage: t('fullSimulator'), stateHash: () => appStateHash(state), text: tr, fixed: t('fixedValues')});
} catch (error) {
  console.error(error);
  showError('GENERIC');
}
