// Comparison of two saved-run records (saved-runs.js): parameter and workspace differences, the common signals and the error of one signal
// (current - reference) with the metrics offered in the Compare tab. Pure functions, no DOM, no app code (shared by FastSim and, later, Spice).
// A "run" here is any {series:[{label,x,y,discrete?}], workspace:[{name,kind,rows,cols,last}], params:{key:value}}.

/** Linear interpolation of (xs, ys) at each xq (xs ascending). NaN outside [xs[0], xs.at(-1)]. `hold` keeps the last sample instead (discrete signals). */
import {PALETTE_SIZE} from '../script/runtime/figures.js';

export function resample(xs, ys, xq, hold = false) {
  const n = xs.length, out = new Float64Array(xq.length);
  for (let i = 0; i < xq.length; i++) {
    const q = xq[i];
    if (!n || !(q >= xs[0]) || q > xs[n - 1]) { out[i] = NaN; continue; }
    let lo = 0, hi = n - 1;   // last index with xs[lo] <= q
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] <= q) lo = m; else hi = m; }
    if (n === 1 || q >= xs[n - 1]) { out[i] = ys[n - 1]; continue; }
    if (q === xs[lo]) { out[i] = ys[lo]; continue; }   // exact sample: no interpolation (a NaN next sample would poison it)
    const x0 = xs[lo], x1 = xs[lo + 1];
    out[i] = hold || x1 === x0 ? ys[lo] : ys[lo] + (ys[lo + 1] - ys[lo]) * (q - x0) / (x1 - x0);
  }
  return out;
}

/** Parameters that differ: [{key, ref, cur, same}] sorted by key. `all` also lists the equal ones; a key present in one run only has `undefined` on the other. */
export function diffParams(ref, cur, {all = false} = {}) {
  const keys = [...new Set([...Object.keys(ref ?? {}), ...Object.keys(cur ?? {})])].sort();
  const rows = keys.map((key) => ({key, ref: ref?.[key], cur: cur?.[key], same: Object.is(ref?.[key], cur?.[key]) || ref?.[key] === cur?.[key]}));
  return all ? rows : rows.filter((r) => !r.same);
}

/** Scalar workspace variables of both runs: [{name, ref, cur, diff, pct}] ordered by |pct| (largest change first). pct is null when the reference is 0. */
export function diffWorkspace(ref, cur, {all = false} = {}) {
  const scalar = (rows) => new Map((rows ?? []).filter((w) => w.kind === 'var' && (w.rows ?? 1) === 1 && (w.cols ?? 1) === 1 && Number.isFinite(w.last)).map((w) => [w.name, w.last]));
  const a = scalar(ref), b = scalar(cur), out = [];
  for (const [name, c] of b) {
    if (!a.has(name)) continue;
    const r = a.get(name), diff = c - r;
    out.push({name, ref: r, cur: c, diff, pct: r !== 0 ? 100 * diff / Math.abs(r) : (diff === 0 ? 0 : null)});
  }
  const rank = (x) => (x.pct === null ? Infinity : Math.abs(x.pct));
  const rows = out.sort((p, q) => rank(q) - rank(p) || p.name.localeCompare(q.name));
  return all ? rows : rows.filter((r) => r.diff !== 0);
}

/** Labels of the signals present in both runs, in the order of `cur`. */
export const commonSignals = (ref, cur) => cur.series.filter((s) => ref.series.some((q) => q.label === s.label)).map((s) => s.label);

/**
 * Error of one signal over the time window both runs cover. The reference is resampled at the instants of the current run (for the
 * calculation only; the plot shows the original points). Returns null when the signal is missing or the windows do not overlap.
 * -> {x, cur, ref, err, t0, t1}
 */
export function compareSignal(ref, cur, label) {
  const a = ref.series.find((s) => s.label === label), b = cur.series.find((s) => s.label === label);
  if (!a || !b || !a.x.length || !b.x.length) return null;
  // window of FINITE samples of each run: a signal that does not exist over part of the axis (a region shorter than the grid, NaN there) does not shrink or poison the comparison
  const sa = finiteSpan(a), sb = finiteSpan(b);
  if (!sa || !sb) return null;
  const t0 = Math.max(sa[0], sb[0]), t1 = Math.min(sa[1], sb[1]);
  if (!(t1 >= t0)) return null;
  const xi = [], yi = [], bi = [];   // bi: index in the current run of each sample, to tell where samples were left out
  for (let i = 0; i < b.x.length; i++) if (b.x[i] >= t0 && b.x[i] <= t1 && Number.isFinite(b.y[i])) { xi.push(b.x[i]); yi.push(b.y[i]); bi.push(i); }
  if (!xi.length) return null;
  const x = Float64Array.from(xi), cy = Float64Array.from(yi), ry = resample(a.x, a.y, x, !!a.discrete);
  const keep = []; for (let i = 0; i < x.length; i++) if (Number.isFinite(ry[i])) keep.push(i);   // pairs whose reference value is missing are left out of the error
  if (!keep.length) return null;
  const px = Float64Array.from(keep, (i) => x[i]), pc = Float64Array.from(keep, (i) => cy[i]), pr = Float64Array.from(keep, (i) => ry[i]);
  const err = new Float64Array(px.length), brk = new Uint8Array(px.length);   // brk[k] = 1: samples were left out between pair k-1 and pair k (a gap with no data to compare)
  for (let i = 0; i < px.length; i++) err[i] = pc[i] - pr[i];
  // a cut where pairs were dropped, where the current run skipped samples, or where the REFERENCE has a non-finite sample between the two instants (two adjacent current samples may span a reference gap)
  const badRef = []; for (let i = 0; i < a.x.length; i++) if (!Number.isFinite(a.y[i])) badRef.push(a.x[i]);
  let bp = 0;
  for (let k = 1; k < keep.length; k++) {
    while (bp < badRef.length && badRef[bp] <= px[k - 1]) bp++;
    const refGap = bp < badRef.length && badRef[bp] < px[k];
    brk[k] = keep[k] - keep[k - 1] !== 1 || bi[keep[k]] - bi[keep[k - 1]] !== 1 || refGap ? 1 : 0;
  }
  let covered = 0; for (let k = 1; k < px.length; k++) if (!brk[k]) covered += px[k] - px[k - 1];
  const all0 = Math.min(a.x[0], b.x[0]), all1 = Math.max(a.x[a.x.length - 1], b.x[b.x.length - 1]);
  return {x: px, cur: pc, ref: pr, err, brk, covered, t0: px[0], t1: px[px.length - 1], partial: px[0] > all0 || px[px.length - 1] < all1 || keep.length < x.length || xi.length < b.x.length || brk.includes(1)};
}

/** [x of the first finite sample, x of the last finite sample] of a series, or null when it has none. */
function finiteSpan(s) {
  let i = 0, j = s.y.length - 1;
  while (i <= j && !Number.isFinite(s.y[i])) i++;
  while (j >= i && !Number.isFinite(s.y[j])) j--;
  return i <= j ? [s.x[i], s.x[j]] : null;
}

/** Time-weighted RMS (trapezoids) of f over x, only across the intervals with data on both ends: `brk[k]` = 1 cuts the interval before k, so a gap is not bridged and does not count in the duration.
 *  When x has a single point or no interval is covered (`covered` = 0 in the result of compareSignal), the value is the plain RMS of the samples: a sampled value, not a time average. */
function rmsOver(x, f, brk) {
  const n = x.length; if (n === 1) return Math.abs(f[0]);
  let s = 0, T = 0;
  for (let i = 1; i < n; i++) { if (brk?.[i]) continue; s += 0.5 * (f[i] * f[i] + f[i - 1] * f[i - 1]) * (x[i] - x[i - 1]); T += x[i] - x[i - 1]; }
  if (T > 0) return Math.sqrt(s / T);
  let q = 0; for (let i = 0; i < n; i++) q += f[i] * f[i];
  return Math.sqrt(q / n);
}

/** Metrics of the drop-down list. `fn(cmp)` takes the result of compareSignal; value in the unit of the signal. Overshoot and settling time come later. */
export const METRICS = Object.freeze([
  {id: 'maxError', fn: (c) => c.err.reduce((m, e) => (Math.abs(e) > Math.abs(m) ? e : m), 0)},   // signed value of the largest |error|
  {id: 'rmsError', fn: (c) => rmsOver(c.x, c.err, c.brk)},
  {id: 'finalDiff', fn: (c) => c.err[c.err.length - 1]},
]);
export const metricValue = (id, cmp) => METRICS.find((m) => m.id === id)?.fn(cmp) ?? NaN;

const texText = (v) => String(v).replace(/[\\{}$%&#_^~ ]/g, (c) => ({'\\': '\\backslash\\ ', '^': '\\^{}', '~': '\\sim\\ ', ' ': '\\ '}[c] ?? '\\' + c));
/** Curve name "name [suffix]"; a curve drawn from a LaTeX name (`nameDisplay`, which the renderer prefers) keeps it and gets the suffix in upright type. */
const suffixed = (t, suffix) => { t.name = t.name ? `${t.name} [${suffix}]` : suffix; if (t.nameDisplay) t.nameDisplay = `${t.nameDisplay}\\,\\mathrm{[${texText(suffix)}]}`; };
const RUN_LINE_STYLES = ['--', ':', '-.'];   // line styles of the overlaid runs; the current run stays solid (same convention as saved-runs.js overlayRuns)

/**
 * Figures of the Compare tab: copies of the figure specs of the Figures panel in which every curve whose name is the label of a recorded signal
 * is repeated once per run in `runs`, in the colour of the curve with a distinct line style, and named "curve [run]". The current curve is named
 * "curve [currentName]" (omitted when `currentName` is falsy: the current run is not shown). The legend of an axes that gained curves is turned on.
 * Dashed curves of saved runs that the Figures panel already overlays (named "curve [run]") are dropped first (`allRuns`: every saved run). Curves whose name matches no saved signal (e.g. a script's own x-y plot) are kept as they are and are not repeated. Specs are never mutated.
 * A run with `figures` (the specs its own scripts drew, saved with a scenario) gives its curves from them, whatever their names.
 * -> {specs, added}  (`added`: number of curves added to all figures)
 */
export function compareFigureSpecs(specs, runs, {currentName = '', allRuns = runs} = {}) {
  let added = 0;
  const overlayNames = new Set((allRuns ?? []).flatMap((r) => (r.series ?? []).map((q) => `${q.label} [${r.name}]`)));   // dashed curves the Figures panel already overlays
  const out = (specs ?? []).map((spec, fi) => {
    const copy = structuredClone(spec);
    for (const [ai, ax] of (copy.axes ?? []).entries()) {
      if (!ax || ax.dim3 || !Array.isArray(ax.traces)) continue;
      const base = ax.traces.filter((t) => !overlayNames.has(t.name)), extra = [], own = new Set();
      runs.forEach((run, k) => {
        for (const [ti, cur] of base.entries()) {
          // the figures the run itself drew (a scenario), curve by curve in the same place; else the recorded signal of the curve's name
          const drawn = run.figures?.[fi]?.axes?.[ai]?.traces?.[ti];
          const s = drawn && drawn.kind === cur.kind && drawn.name === cur.name ? drawn : cur.name ? run.series?.find((q) => q.label === cur.name) : null;
          if (!s) continue;
          const t = structuredClone(cur);
          suffixed(t, run.name);
          Object.assign(t, {x: Array.from(s.x), y: Array.from(s.y), lineStyle: RUN_LINE_STYLES[k % RUN_LINE_STYLES.length], decimated: s.decimated ?? 0});
          if (runs.length > RUN_LINE_STYLES.length) { t.colorIndex = (ti + k * base.length) % PALETTE_SIZE; delete t.color; }   // more runs than line styles: told apart by the colour too
          if (cur.kind === 'stem' || cur.lineStyle === 'none') Object.assign(t, {marker: cur.marker === 'none' ? '.' : cur.marker});
          extra.push(t); own.add(cur);
        }
      });
      if (!extra.length) { ax.traces = base; continue; }
      added += extra.length;
      if (currentName) { for (const cur of base) if (own.has(cur)) suffixed(cur, currentName); }
      ax.traces = (currentName ? base : base.filter((t) => !own.has(t))).concat(extra);
      ax.legend = {...(ax.legend ?? {}), show: true}; ax.nextColor = ax.traces.length;
    }
    return copy;
  });
  return {specs: out, added};
}
