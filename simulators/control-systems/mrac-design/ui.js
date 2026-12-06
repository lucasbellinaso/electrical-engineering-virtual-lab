import {initialize} from '../../../assets/js/common.js';
import {formatNumber, language} from '../../../assets/js/i18n.js';
import katex from '../../../assets/vendor/katex/katex.mjs';
import {numberLatex, proseParts} from '../../electrical-circuits/shared/presentation.js';
import {DEFAULT_PARAMETERS} from './model.js';
import {createPlots} from './plots.js';

const $ = id => document.getElementById(id);
const vectors = new Set(['pn', 'pd', 'mn', 'md', 'theta']);
const groups = [
  ['plantModel', [
    ['pn', 'plantNumerator'], ['pd', 'plantDenominator'],
    ['mn', 'modelNumerator'], ['md', 'modelDenominator'],
    ['theta', 'initialGains', '\\theta(0)'],
    ['sgn', 'gainSign', '\\operatorname{sign}(k_p/k_m)', [[1], [-1]]]
  ]],
  ['adaptation', [
    ['law', 'adaptiveLaw', null, [['Gradient', 'gradient'], ['LS', 'leastSquares']]],
    ['g', 'gradientGain', '\\gamma'], ['p0', 'covarianceGain', 'P_0'],
    ['F', 'filterCoefficient', 'F'], ['q', 'filterGain', 'q'],
    ['norm', 'normalization'],
    ['sig', 'sigmaModification', '\\sigma', [['Off', 'off'], ['Original', 'original'], ['Linear transition', 'linearTransition']]],
    ['M', 'sigmaThreshold', 'M_0'], ['s0', 'sigmaGain', '\\sigma_0']
  ]],
  ['simulation', [
    ['ts', 'samplingTime', 'T_s\\,(\\mathrm{s})'], ['T', 'duration', 'T\\,(\\mathrm{s})'],
    ['ref', 'referenceType', 'r', [['sine', 'sine'], ['step', 'step'], ['square', 'square']]],
    ['freq', 'frequency', '\\mathrm{Hz}'], ['amp', 'amplitude'], ['phase', 'phase', '{}^{\\circ}']
  ]]
];
const fieldLabels = Object.fromEntries(groups.flatMap(([, fields]) => fields.map(([id, label]) => [id, label])));
const normalizers = [
  ['w', '\\sqrt{1+\\omega^{\\mathsf{T}}\\omega}'], ['z', '\\sqrt{1+\\zeta^{\\mathsf{T}}\\zeta}'],
  ['G', '\\sqrt{1+\\zeta^{\\mathsf{T}}\\Gamma\\zeta}'], ['P', '\\sqrt{1+\\zeta^{\\mathsf{T}}P\\zeta}'],
  ['1', '1']
];
const csvHeader = 'time,r,theta1,theta2,thetay,thetar,y,ym,e1,u,p11,p22,p33,p44,w1,w2,normtheta,M0,2M0,m,E1';

let dictionary, result, worker, error, exporting = false, windowError = false, initialized = false;

function tr(key, values = {}) {
  const text = dictionary?.[language]?.[key] ?? dictionary?.en?.[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (match, name) => values[name] ?? match);
}

function math(source, displayMode = false) {
  const span = document.createElement(displayMode ? 'div' : 'span');
  katex.render(source, span, {displayMode, trust: false, throwOnError: false});
  return span;
}

function translatedNode(tag, key) {
  const node = document.createElement(tag);
  node.dataset.m = key;
  return node;
}

function field(id, key, symbol, options) {
  const label = document.createElement('label');
  label.className = 'field';
  label.append(translatedNode('span', key));
  if (symbol) label.append(' ', math(symbol));
  const input = document.createElement(options ? 'select' : 'input');
  input.id = id;
  input.name = id;
  if (options) {
    for (const [value, optionKey] of options) {
      const option = optionKey ? translatedNode('option', optionKey) : document.createElement('option');
      if (!optionKey) option.textContent = formatNumber(value);
      option.value = value;
      input.append(option);
    }
  } else {
    input.type = vectors.has(id) ? 'text' : 'number';
    input.required = true;
    input.step = 'any';
    if (vectors.has(id)) input.setAttribute('aria-describedby', 'vector-help');
  }
  label.append(input);
  return label;
}

function normalizerField() {
  const field = document.createElement('fieldset');
  field.className = 'normalizers';
  field.append(translatedNode('legend', 'normalization'));
  for (const [value, symbol] of normalizers) {
    const label = document.createElement('label');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'norm';
    radio.value = value;
    label.append(radio, math(symbol));
    field.append(label);
  }
  return field;
}

for (const [key, fields] of groups) {
  const section = document.createElement('fieldset');
  section.className = 'panel';
  section.append(translatedNode('legend', key));
  for (const spec of fields) section.append(spec[0] === 'norm' ? normalizerField() : field(...spec));
  $('parameters').append(section);
}
const controls = $('settings').elements;
const plots = createPlots($('plots'), tr, math, () => language);
$('coefficients').classList.add('mrac-coefficients');
$('coefficients').tabIndex = 0;

function resetFields() {
  for (const [key, value] of Object.entries(DEFAULT_PARAMETERS)) {
    controls[key].value = Array.isArray(value) ? `[${value.join(' ')}]` : value;
  }
  $('lo').value = '0';
  $('hi').value = '0.016667';
}

function readParameters() {
  const parameters = {};
  for (const [key, fallback] of Object.entries(DEFAULT_PARAMETERS)) {
    const input = controls[key];
    if (vectors.has(key)) {
      const text = input.value.trim().replace(/^\[/, '').replace(/\]$/, '').trim();
      const value = text.split(/[\s,;]+/).map(Number);
      if (!text || value.some(number => !Number.isFinite(number))) throw {code: 'invalidField', details: {id: key}};
      parameters[key] = value;
    } else if (typeof fallback === 'number') {
      parameters[key] = key === 'sgn' ? Number(input.value) : input.valueAsNumber;
    } else {
      parameters[key] = input.value;
    }
  }
  return parameters;
}

function renderCoefficients() {
  if (!result) return;
  const coefficientLabel = (key, {a, b}) => {
    const label = document.createElement('p');
    label.textContent = tr(key);
    const vector = coefficients => `[${coefficients.map(value => numberLatex(value, language, 10)).join(';\\,')}]`;
    return [label, math(`b=${vector(b)},\\quad a=${vector(a)}`, true)];
  };
  $('coefficients').replaceChildren(...coefficientLabel('plantZoh', result.plant),
    ...coefficientLabel('modelZoh', result.model));
  $('coefficients').hidden = false;
}

function renderState() {
  const processing = Boolean(worker);
  const complete = result ? tr('complete', {count: formatNumber(result.N)}) : tr('ready');
  $('status').textContent = processing ? tr('computing') : exporting ? tr('pendingExport') : error && !result ? '' : complete;
  $('progress').hidden = !processing;
  $('progress').setAttribute('aria-label', tr('computing'));
  $('run').disabled = !initialized || processing || exporting;
  $('reset').disabled = !initialized || processing || exporting;
  $('csv').disabled = !result || processing || exporting;
  $('interval').disabled = !result || result.time[result.N - 1] === 0;
  $('full').disabled = !result;
  $('interval-error').hidden = !windowError;
  $('interval-error').textContent = windowError ? tr('invalidInterval') : '';
  $('error').hidden = !error;
  if (!error) {
    $('error').textContent = '';
    return;
  }
  const {code, details = {}} = error;
  const {id, time, count, maxOrder} = details;
  $('error').textContent = tr(code, {
    field: tr(fieldLabels[id] ?? 'simulation'),
    system: tr(id === 'plant' ? 'plant' : 'referenceModel'),
    time: time === undefined ? '' : formatNumber(time, {maximumSignificantDigits: 6}),
    count: count === undefined ? '' : formatNumber(count),
    maxOrder: maxOrder === undefined ? '' : formatNumber(maxOrder)
  });
}

function translate() {
  for (const node of document.querySelectorAll('[data-m]')) {
    node.replaceChildren(...proseParts(tr(node.dataset.m)).map(part => part.latex ? math(part.latex) : part.text));
  }
  document.title = `${tr('title')} · EEVL`;
  plots.translate();
  renderCoefficients();
  renderState();
}

function finishRun(message) {
  worker?.terminate();
  worker = null;
  error = message.error;
  if (message.result) {
    result = message.result;
    windowError = false;
    plots.show(result);
    renderCoefficients();
  } else {
    result = undefined;
    windowError = false;
    plots.clear();
    $('coefficients').hidden = true;
  }
  renderState();
  if (error?.details?.id && $(error.details.id)) $(error.details.id).focus();
}

function run() {
  if (worker || exporting) return;
  let parameters;
  try {
    parameters = readParameters();
  } catch (error) {
    finishRun({error});
    return;
  }
  error = undefined;
  try {
    worker = new Worker(new URL('./worker.js', import.meta.url), {type: 'module'});
    worker.addEventListener('message', event => finishRun(event.data), {once: true});
    worker.addEventListener('error', event => {
      console.error(event.message);
      finishRun({error: {code: 'workerError'}});
    }, {once: true});
    worker.postMessage(parameters);
  } catch (failure) {
    console.error(failure);
    finishRun({error: {code: 'workerError'}});
  }
  renderState();
}

async function exportCsv() {
  if (!result || exporting) return;
  exporting = true;
  renderState();
  const {time, r, series, N} = result;
  const arrays = [time, r, ...series.flat()];
  try {
    const parts = [csvHeader];
    for (let offset = 0; offset < N; offset += 4_096) {
      const rows = [];
      for (let k = offset; k < Math.min(N, offset + 4_096); k++) {
        rows.push(arrays.map(values => values[k]).join(','));
      }
      parts.push(`\n${rows.join('\n')}`);
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    const url = URL.createObjectURL(new Blob(parts, {type: 'text/csv;charset=utf-8'}));
    const link = document.createElement('a');
    try {
      link.href = url;
      link.download = 'mrac_results.csv';
      link.click();
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    }
  } catch (failure) {
    console.error(failure);
    error = {code: 'exportError'};
  } finally {
    exporting = false;
    renderState();
  }
}

$('settings').addEventListener('submit', event => { event.preventDefault(); run(); });
$('reset').addEventListener('click', resetFields);
$('csv').addEventListener('click', exportCsv);
$('window').addEventListener('submit', event => {
  event.preventDefault();
  if (!result) return;
  const lo = $('lo').valueAsNumber, hi = $('hi').valueAsNumber;
  const end = result.time[result.N - 1];
  windowError = !(lo >= 0 && hi > lo && hi <= end + 1e-12);
  if (!windowError) plots.view([lo, hi]);
  renderState();
});
$('full').addEventListener('click', () => {
  windowError = false;
  plots.view([0, result.time[result.N - 1] || result.ts]);
  renderState();
});
document.addEventListener('languagechange', translate);

try {
  const response = await fetch(new URL('./locales.json', import.meta.url));
  if (!response.ok) throw new Error('Translations unavailable');
  dictionary = await response.json();
  for (const node of document.querySelectorAll('[data-math]')) node.append(math(node.dataset.math));
  resetFields();
  await initialize();
  initialized = true;
  run();
} catch (failure) {
  console.error(failure);
  $('error').textContent = dictionary ? tr('loadError') : 'Unable to load MRAC Design.';
  $('error').hidden = false;
}
