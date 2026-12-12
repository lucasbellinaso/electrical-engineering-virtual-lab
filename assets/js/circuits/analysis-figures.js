// Pure builders: circuit analysis results -> EEVL Scripts figure specs (the shape assets/js/script/runtime/figures.js emits as
// figureSpec(): {id, sgtitle, current, axes:[{cell,title,xlabel,ylabel,xscale,traces,...}]}). The interactive view
// (experiments/scripts/figure-view.js: Plotly, datatips, grid/legend toggles, PNG) and the headless SVG renderer then draw them
// exactly like an EEVL Scripts figure; nothing here duplicates drawing code. No DOM, no Plotly.
import {decimate, FIGURE_LIMITS, PALETTE_SIZE} from '../script/runtime/figures.js';
import {visibleNodes} from './internal-nodes.js';

export const MAX_DEFAULT_SIGNALS = 8;

const axes = (cell, extra) => ({
  cell, title: '', xlabel: '', ylabel: '', xscale: 'linear', yscale: 'linear', xlim: null, ylim: null,
  grid: {x: true, y: true, minor: false}, equal: false, tight: false, barmode: 'group', hold: true,
  legend: {show: false, labels: null, location: 'best'}, traces: [], texts: [], nextColor: 0,
  yside: 'left', yright: null, polar: false, dim3: false, zlabel: '', zlim: null, view: null, colormap: 'parula', colorbar: false,
  explicit: {x: true, y: true, z: false, legend: true}, ...extra,
});
function addLine(ax, name, x, y, {shape = null} = {}) {
  const idx = ax.traces.length;
  let X = Array.from(x), Y = Array.from(y);
  let decimated = 0;
  if (Y.length > FIGURE_LIMITS.maxTracePoints) ({x: X, y: Y, decimated} = decimate(X, Y));
  ax.traces.push({
    kind: 'line', x: X, y: Y, dataTips: null, name, color: null, colorIndex: idx % PALETTE_SIZE, lineStyle: '-', lineWidth: 1.5,
    marker: 'none', markerSize: 6, markerFace: null, markerEdge: null, filled: false, sizes: null, baseline: 0, barWidth: null, shape,
    decimated, errNeg: null, errPos: null, z: null, levels: null, faceAlpha: null, edge: null, yside: 'left',
    cvalues: null, cmin: null, cmax: null, pointColors: null, noLegend: false, xName: null, yName: null,
  });
  ax.nextColor = ax.traces.length;
}
/** Samples at most this many are drawn as stems (line from 0 to the sample, plus marker); more samples are drawn as markers only. */
export const MAX_STEM_SAMPLES = 400;
/**
 * A discrete-time signal: the samples y[n] at the instants x[n] as points (a stem plot, or markers alone past MAX_STEM_SAMPLES), never
 * joined by lines, because a sequence has no value between its sampling instants.
 */
function addSamples(ax, name, x, y) {
  addLine(ax, name, x, y);
  const t = ax.traces[ax.traces.length - 1];
  if (t.x.length <= MAX_STEM_SAMPLES) Object.assign(t, {kind: 'stem', marker: 'o', markerSize: 5, filled: true, lineWidth: 1});
  else Object.assign(t, {lineStyle: 'none', marker: '.', markerSize: 6});
}
// Default selection: the first MAX_DEFAULT_SIGNALS visible nodes (internal LAPLACE nodes are left out, internal-nodes.js); a node
// named in `signals` is drawn even when internal.
const pickSignals = (all, wanted) => {
  const available = wanted ? all : visibleNodes(all);
  const list = wanted ? wanted.filter((n) => available.includes(n)) : available.slice(0, MAX_DEFAULT_SIGNALS);
  return {list, hidden: wanted ? 0 : Math.max(0, available.length - list.length)};
};

/**
 * Bode figure (magnitude in dB over frequency in Hz, then unwrapped phase in degrees) of the node voltages of a solveLinearAC result.
 * @param {object} ac solveLinearAC result  @param {{id?:number,signals?:string[],label?:(node:string)=>string,labels?:{freq:string,mag:string,phase:string,title?:string}}} [o]
 */
export function acBodeSpec(ac, {id = 1, signals, label = (n) => n, labels = {freq: 'f (Hz)', mag: '|V| (dB)', phase: '∠V (°)'}} = {}) {
  const {list, hidden} = pickSignals(ac.nodes.filter((n) => n !== '0'), signals);
  const mag = axes({m: 2, n: 1, r0: 0, c0: 0, r1: 0, c1: 0}, {xunit: 'Hz', xscale: 'log', xlabel: '', ylabel: labels.mag, title: labels.title ?? '', grid: {x: true, y: true, minor: true}});
  const ph = axes({m: 2, n: 1, r0: 1, c0: 0, r1: 1, c1: 0}, {xunit: 'Hz', xscale: 'log', xlabel: labels.freq, ylabel: labels.phase, grid: {x: true, y: true, minor: true}});
  for (const n of list) { addLine(mag, label(n), ac.frequencies, ac.magnitudeDb[n]); addLine(ph, label(n), ac.frequencies, ac.phaseDeg[n]); }
  if (list.length > 1) { mag.legend.show = true; ph.legend.show = false; }
  return {spec: {id, sgtitle: '', current: 1, axes: [mag, ph]}, shown: list, hidden};
}

/**
 * Waveform figure (node voltages over time, s) of a solveLinearTransient result. `tran.nodeTimes` (optional) gives a node its own
 * sampling instants: that node is a discrete-time signal and is drawn as points (addSamples), the others as lines over `tran.time`.
 */
export function tranWaveformSpec(tran, {id = 1, signals, label = (n) => n, xunit = 's', labels = {time: 't (s)', volt: 'V (V)', title: ''}} = {}) {
  const {list, hidden} = pickSignals(tran.nodes.filter((n) => n !== '0'), signals);
  const ax = axes({m: 1, n: 1, r0: 0, c0: 0, r1: 0, c1: 0}, {xunit, xlabel: labels.time, ylabel: labels.volt, title: labels.title ?? '', tight: false});
  for (const n of list) {
    const ts = tran.nodeTimes?.[n];
    if (ts) addSamples(ax, label(n), ts, tran.nodeVoltages[n]); else addLine(ax, label(n), tran.time, tran.nodeVoltages[n]);
  }
  if (list.length > 1) ax.legend.show = true;
  return {spec: {id, sgtitle: '', current: 0, axes: [ax]}, shown: list, hidden};
}

/**
 * `.step`: one figure with the curves of every step. `results` are builder results ({spec, shown, hidden}) of the same signals, one per
 * step value, already labelled with the step (e.g. "out [R2=2k]"); the traces of the later ones are appended to the first one's axes
 * (same axis order), with their own colours, and the legends turn on when there is more than one curve.
 */
export function mergeStepSpecs(results) {
  const out = results[0];
  for (const r of results.slice(1)) {
    r.spec.axes.forEach((ax, k) => {
      const into = out.spec.axes[k];
      for (const t of ax.traces) { t.colorIndex = into.traces.length % PALETTE_SIZE; into.traces.push(t); }
      into.nextColor = into.traces.length;
    });
    out.shown = [...new Set([...out.shown, ...r.shown])]; out.hidden = Math.max(out.hidden, r.hidden);
  }
  out.spec.axes.forEach((ax, k) => { ax.legend.show = k === 0 ? ax.traces.length > 1 : false; });
  return out;
}
