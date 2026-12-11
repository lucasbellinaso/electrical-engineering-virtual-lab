import {engineeringAxis} from '../../../assets/js/graphics/engineering-axis.js';
const chartSpecs = [
  ['controllerGains', ['\\theta_1', '\\theta_2', '\\theta_y', '\\theta_r']],
  ['outputs', ['y', 'y_m']],
  ['trackingError', ['e_1']],
  ['controlAction', ['u']],
  ['covarianceDiagonal', ['P_{11}', 'P_{22}', 'P_{33}', 'P_{44}']],
  ['internalSignals', ['\\omega_1', '\\omega_2']],
  ['parameterNorm', ['\\lVert\\theta\\rVert', 'M_0', '2M_0']],
  ['normalizerSignal', ['m']],
  ['augmentedError', ['\\varepsilon_1']]
];
const lineStyles = [[], [8, 4], [5, 3, 2, 3], [2, 4]];

function node(tag, className) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  return element;
}

function extent(series) {
  let min = Infinity, max = -Infinity;
  for (const values of series) for (const value of values) {
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  return [min, max];
}

function fitScale([min, max]) {
  const unit = Math.max(Math.abs(min), Math.abs(max)) || 1;
  const low = min / unit, high = max / unit;
  const padding = (high - low || 1) * 0.1;
  const start = Math.max(-Number.MAX_VALUE, (low - padding) * unit);
  const end = Math.min(Number.MAX_VALUE, (high + padding) * unit);
  return start === end ? [start - Number.MIN_VALUE, end + Number.MIN_VALUE] : [start, end];
}

function lowerBound(time, value) {
  let from = 0, to = time.length;
  while (from < to) {
    const middle = (from + to) >>> 1;
    if (time[middle] < value) from = middle + 1;
    else to = middle;
  }
  return from;
}

// Retain the extrema of each group of samples and visit them in temporal order.
function trace(ctx, time, values, from, to, pixels, x, y) {
  const stride = Math.max(1, Math.floor((to - from) / pixels));
  ctx.beginPath();
  ctx.moveTo(x(time[from]), y(values[from]));
  for (let start = from; start <= to; start += stride) {
    let min = start, max = start;
    for (let k = start + 1; k < Math.min(start + stride, to + 1); k++) {
      if (values[k] < values[min]) min = k;
      if (values[k] > values[max]) max = k;
    }
    for (const k of [Math.min(min, max), Math.max(min, max)]) ctx.lineTo(x(time[k]), y(values[k]));
  }
  ctx.lineTo(x(time[to]), y(values[to]));
  ctx.stroke();
}

function draw(chart, time, series, view, format, theme) {
  const {canvas, limits} = chart;
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (!width || !height) return;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(ratio, ratio);
  ctx.font = '12px system-ui, sans-serif';
  ctx.strokeStyle = theme.getPropertyValue('--line');
  ctx.fillStyle = theme.getPropertyValue('--ink');

  const [lo, hi] = view, [min, max] = limits;
  const timeUnit = engineeringAxis('s', view);
  chart.timeUnit.textContent = timeUnit?.label ?? 's';
  const unit = Math.max(Math.abs(min), Math.abs(max)) || 1;
  const low = min / unit, high = max / unit;
  const right = width - 10, top = 11, bottom = height - 25;
  const ticks = Array.from({length: 5}, (_, i) => format(unit * (low * (1 - i / 4) + high * i / 4)));
  const left = Math.ceil(Math.max(...ticks.map(label => ctx.measureText(label).width))) + 9;
  // Cap only drawing coordinates so outliers never overflow the canvas API.
  const cap = fraction => Math.min(100_000, Math.max(-100_000, fraction));
  const x = value => left + cap((value - lo) / (hi - lo)) * (right - left);
  const y = value => bottom - cap((value / unit - low) / (high - low)) * (bottom - top);
  const subdivisions = width < 350 ? 2 : 4;
  for (let i = 0; i <= 4; i++) {
    const py = bottom - (bottom - top) * i / 4;
    ctx.beginPath();
    ctx.moveTo(left, py);
    ctx.lineTo(right, py);
    ctx.stroke();
    ctx.textAlign = 'right';
    ctx.fillText(ticks[i], left - 5, py + 4);
  }
  for (let i = 0; i <= subdivisions; i++) {
    const fraction = i / subdivisions, px = left + (right - left) * fraction;
    ctx.beginPath();
    ctx.moveTo(px, top);
    ctx.lineTo(px, bottom);
    ctx.stroke();
    ctx.textAlign = i === subdivisions ? 'right' : 'center';
    const value = lo * (1 - fraction) + hi * fraction;
    ctx.fillText(timeUnit ? timeUnit.format(value) : format(value), px, bottom + 17);
  }

  const from = Math.max(0, lowerBound(time, lo) - 1);
  const to = Math.min(time.length - 1, lowerBound(time, hi));
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, right - left, bottom - top);
  ctx.clip();
  ctx.lineWidth = 1.6;
  series.forEach((values, i) => {
    ctx.strokeStyle = theme.getPropertyValue(`--chart-${i}`);
    ctx.setLineDash(lineStyles[i]);
    trace(ctx, time, values, from, to, Math.ceil(width), x, y);
  });
  ctx.restore();
}

export function createPlots(container, tr, math, language) {
  let result, view, frame = 0;
  const charts = chartSpecs.map(([titleKey, series], index) => {
    const panel = node('section', 'panel mrac-plot');
    const heading = node('h2');
    heading.id = `plot-heading-${index}`;
    const canvas = node('canvas');
    canvas.id = `plot${index}`;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-labelledby', heading.id);

    const axis = node('span', 'plot-axis');
    const timeLabel = node('span');
    const timeUnit = node('span');
    axis.append(timeLabel, ' (', timeUnit, ')');
    axis.id = `plot-axis-${index}`;
    const legend = node('ul', 'plot-legend');
    legend.id = `plot-legend-${index}`;
    const adjust = node('button', 'button');
    adjust.type = 'button';
    adjust.setAttribute('aria-describedby', heading.id);
    const outside = node('p', 'plot-outside');
    outside.id = `plot-outside-${index}`;
    outside.hidden = true;
    const descriptions = `${axis.id} ${legend.id}`;
    canvas.setAttribute('aria-describedby', descriptions);
    const actions = node('div', 'actions');
    actions.append(adjust);
    for (const [i, label] of series.entries()) {
      const item = node('li');
      const swatch = node('span', 'swatch');
      swatch.dataset.trace = String(i);
      swatch.setAttribute('aria-hidden', 'true');
      item.append(swatch, math(label));
      legend.append(item);
    }
    panel.append(heading, canvas, axis, legend, actions, outside);
    container.append(panel);
    const chart = {titleKey, heading, canvas, timeLabel, timeUnit, adjust, outside, descriptions};
    adjust.addEventListener('click', () => {
      chart.limits = fitScale(chart.extent);
      indicateRange(chart);
      requestDraw();
    });
    return chart;
  });

  function indicateRange(chart) {
    chart.outside.hidden = chart.extent[0] >= chart.limits[0] && chart.extent[1] <= chart.limits[1];
    chart.canvas.setAttribute('aria-describedby', chart.outside.hidden ? chart.descriptions : `${chart.descriptions} ${chart.outside.id}`);
  }

  function requestDraw() {
    if (frame || !result) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const theme = getComputedStyle(document.documentElement);
      const formatter = new Intl.NumberFormat('en', {useGrouping: false, maximumSignificantDigits: 4, notation: 'engineering'});
      charts.forEach((chart, i) => draw(chart, result.time, result.series[i], view, formatter.format, theme));
    });
  }

  new ResizeObserver(requestDraw).observe(container);
  new MutationObserver(requestDraw).observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme']});

  return {
    translate() {
      for (const chart of charts) {
        chart.heading.textContent = tr(chart.titleKey);
        chart.timeLabel.textContent = tr('time');
        chart.adjust.textContent = tr('adjustScale');
        chart.outside.textContent = tr('outOfRange');
      }
      requestDraw();
    },
    show(next) {
      result = next;
      view = [0, next.time[next.N - 1] || next.ts];
      charts.forEach((chart, i) => {
        chart.extent = extent(next.series[i]);
        chart.limits ??= fitScale(chart.extent);
        indicateRange(chart);
      });
      container.hidden = false;
      requestDraw();
    },
    clear() {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      result = undefined;
      container.hidden = true;
    },
    view(next) {
      view = next;
      requestDraw();
    }
  };
}
