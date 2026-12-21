// Compare tab. By default: the figures of the Figures panel (subplots, axes, LaTeX labels) with the executions ticked in a list overlaid and named
// in the legend ("curve [Run 1]", "curve [Current]"), then the parameters that differ and the workspace variables against the reference run (★ or
// chosen). Error metrics (signal, metric, error plot) appear ONLY after the user adds them with "Add metric", and only while there are at least two
// executions (the current one and a saved one). No innerHTML. Generic: the page supplies the store (saved-runs.js), `getCurrent()` (a run record
// of the current result, or null), `getFigures()` (the figure specs of the Figures panel: [{id, spec}]), `createGallery(hostElement)` (builds a figure-gallery.js gallery, or null) and the strings.
// createComparePanel({host, store, getCurrent, getFigures, createGallery, tr}) -> {render(), state}
import {METRICS, commonSignals, compareSignal, compareFigureSpecs, diffParams, diffWorkspace, metricValue} from './compare-core.js';

const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const NS = 'http://www.w3.org/2000/svg';
const sv = (tag, attrs = {}) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); return n; };
const num = (v) => (v === undefined ? '—' : typeof v === 'number' ? (Number.isFinite(v) ? new Intl.NumberFormat('en', {maximumSignificantDigits: 5, useGrouping: false}).format(v) : String(v)) : String(v));

/** Polyline path of (x, y) scaled into the box; NaN breaks the line. */
function path(x, y, box, xr, yr) {
  const sx = (v) => box.x + (v - xr[0]) / ((xr[1] - xr[0]) || 1) * box.w, sy = (v) => box.y + box.h - (v - yr[0]) / ((yr[1] - yr[0]) || 1) * box.h;
  const step = Math.max(1, Math.floor(x.length / 1500)); let d = '', pen = false;
  for (let i = 0; i < x.length; i += step) {
    if (!Number.isFinite(y[i])) { pen = false; continue; }
    d += `${pen ? 'L' : 'M'}${sx(x[i]).toFixed(1)},${sy(y[i]).toFixed(1)}`; pen = true;
  }
  return d;
}
const range = (arrs) => { let lo = Infinity, hi = -Infinity; for (const a of arrs) for (const v of a) if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } if (!(lo <= hi)) return [0, 1]; if (lo === hi) { lo -= 0.5; hi += 0.5; } const p = (hi - lo) * 0.05; return [lo - p, hi + p]; };

function chart(cmp, ref, cur, tr, label) {
  const W = 360, H = 240, L = 44, R = 8, g = 22, h1 = 110, h2 = 60, top = 8;
  const svg = sv('svg', {viewBox: `0 0 ${W} ${H}`, class: 'fs-cmp-chart', role: 'img', 'aria-label': tr('cmp.chartLabel', {name: label})});
  const xr = [cmp.t0, cmp.t1], b1 = {x: L, y: top, w: W - L - R, h: h1}, b2 = {x: L, y: top + h1 + g, w: W - L - R, h: h2};
  const inWin = (s) => { const xs = [], ys = []; for (let i = 0; i < s.x.length; i++) if (s.x[i] >= xr[0] && s.x[i] <= xr[1]) { xs.push(s.x[i]); ys.push(s.y[i]); } return {x: xs, y: ys}; };
  const r = inWin(ref), c = inWin(cur), y1 = range([r.y, c.y]), y2 = range([cmp.err, [0]]);
  for (const [b, yr, items, cls] of [[b1, y1, [[r, 'fs-cmp-ref'], [c, 'fs-cmp-cur']]], [b2, y2, [[{x: cmp.x, y: cmp.err}, 'fs-cmp-err']]]]) {
    svg.append(sv('rect', {x: b.x, y: b.y, width: b.w, height: b.h, class: 'fs-cmp-frame'}));
    for (const [s, k] of items) svg.append(sv('path', {d: path(s.x, s.y, b, xr, yr), class: k}));
    for (const [v, ty] of [[yr[1], b.y + 8], [yr[0], b.y + b.h]]) { const t = sv('text', {x: b.x - 3, y: ty, 'text-anchor': 'end', class: 'fs-cmp-tick'}); t.textContent = num(Number(v.toPrecision(3))); svg.append(t); }
  }
  const zero = b2.y + b2.h - (0 - y2[0]) / ((y2[1] - y2[0]) || 1) * b2.h;
  if (zero > b2.y && zero < b2.y + b2.h) svg.append(sv('line', {x1: b2.x, x2: b2.x + b2.w, y1: zero, y2: zero, class: 'fs-cmp-zero'}));
  for (const [v, anchor, x] of [[xr[0], 'start', L], [xr[1], 'end', W - R]]) { const t = sv('text', {x, y: H - 4, 'text-anchor': anchor, class: 'fs-cmp-tick'}); t.textContent = num(Number(v.toPrecision(4))); svg.append(t); }
  return svg;
}

export function createComparePanel({host, store, getCurrent, getFigures = () => [], createGallery = null, tr}) {
  let gallery = null;
  const st = {refId: null, signal: '', metric: METRICS[0].id, allParams: false, metrics: false, showCurrent: true, hidden: new Set()};   // `hidden`: saved runs unticked in the list (new runs start ticked)
  const figsHost = mk('div', 'fs-cmp-figs');   // lives across renders: the Plotly figures are not redrawn when only the lists change
  function select(id, options, value, onChange, labelText) {
    const wrap = mk('label', 'fs-cmp-field'); wrap.append(mk('span', '', labelText));
    const s = mk('select', 'ce-btn'); s.id = id;
    for (const [v, t] of options) { const o = mk('option', '', t); o.value = String(v); s.append(o); }
    s.value = String(value); s.addEventListener('change', () => onChange(s.value)); wrap.append(s); return wrap;
  }
  function table(head, rows) {
    const t = mk('table', 'ce-ws fs-cmp-table'), tr0 = mk('tr');
    for (const h of head) { const th = mk('th', '', h); th.scope = 'col'; tr0.append(th); }
    const thead = mk('thead'); thead.append(tr0); t.append(thead);
    const body = mk('tbody'); for (const row of rows) { const r = mk('tr'); for (const c of row) r.append(mk('td', '', c)); body.append(r); }
    t.append(body); return t;
  }
  function tick(id, text, checked, onChange) {
    const l = mk('label', 'fs-cmp-all'), cb = mk('input'); cb.type = 'checkbox'; cb.id = id; cb.checked = checked;
    cb.addEventListener('change', () => onChange(cb.checked)); l.append(cb, ' ', text); return l;
  }
  /** Figures of the Figures panel with the ticked executions overlaid; legends name every execution. */
  function drawFigures(runs) {
    host.append(mk('h3', 'fs-cmp-title', tr('cmp.figures')));
    const shown = runs.filter((r) => !st.hidden.has(r.id));
    const list = mk('div', 'fs-cmp-runs', undefined); list.setAttribute('role', 'group'); list.setAttribute('aria-label', tr('cmp.shownRuns'));
    list.append(tick('cmp-show-cur', tr('cmp.currentName') + ' (' + tr('cmp.currentRun') + ')', st.showCurrent, (v) => { st.showCurrent = v; render(); }));
    for (const r of runs) list.append(tick('cmp-show-' + r.id, r.name, !st.hidden.has(r.id), (v) => { v ? st.hidden.delete(r.id) : st.hidden.add(r.id); render(); }));
    host.append(list);
    const figs = getFigures();
    if (!gallery && createGallery && figs.length) gallery = createGallery(figsHost);
    if (!gallery || !figs.length) { gallery?.setSpecs([]); host.append(mk('p', 'ce-hint', tr('cmp.noFigures'))); return; }
    if (!shown.length && !st.showCurrent) { gallery.setSpecs([]); host.append(mk('p', 'ce-hint', tr('cmp.noneShown'))); return; }
    const {specs} = compareFigureSpecs(figs.map((f) => f.spec), shown, {currentName: st.showCurrent ? tr('cmp.currentName') : '', allRuns: runs});
    gallery.setSpecs(figs.map((f, i) => ({id: f.id, spec: specs[i]})));
    host.append(figsHost, mk('p', 'ce-hint fs-cmp-key', tr('cmp.figNote')));
    if (runs.some((r) => r.decimated)) host.append(mk('p', 'ce-hint', tr('cmp.decimatedNote')));
  }
  /** Error metrics: only after "Add metric". Current run against the reference run. */
  function drawMetrics(ref, cur) {
    if (!st.metrics) { const add = mk('button', 'ce-btn', tr('cmp.addMetric')); add.type = 'button'; add.id = 'cmp-add-metric'; add.addEventListener('click', () => { st.metrics = true; render(); document.getElementById('cmp-signal')?.focus(); }); host.append(add); return; }
    const common = commonSignals(ref, cur);
    if (!common.includes(st.signal)) st.signal = common[0] ?? '';
    host.append(mk('h3', 'fs-cmp-title', tr('cmp.signals')));
    const mbar = mk('div', 'fs-cmp-bar');
    if (common.length) mbar.append(select('cmp-signal', common.map((n) => [n, n]), st.signal, (v) => { st.signal = v; render(); }, tr('cmp.signal')));
    mbar.append(select('cmp-metric', METRICS.map((m) => [m.id, tr('cmp.metric.' + m.id)]), st.metric, (v) => { st.metric = v; render(); }, tr('cmp.metricLabel')));
    const rm = mk('button', 'ce-btn', tr('cmp.removeMetric')); rm.type = 'button'; rm.id = 'cmp-remove-metric'; rm.addEventListener('click', () => { st.metrics = false; render(); document.getElementById('cmp-add-metric')?.focus(); });
    mbar.append(rm); host.append(mbar, mk('p', 'ce-hint', tr('cmp.vs', {ref: ref.name})));
    if (!common.length) { host.append(mk('p', 'ce-hint', tr('cmp.noCommon'))); return; }
    const cmp = compareSignal(ref, cur, st.signal);
    if (!cmp) { host.append(mk('p', 'ce-hint', tr('cmp.noOverlap'))); return; }
    const rs = ref.series.find((s) => s.label === st.signal), cs = cur.series.find((s) => s.label === st.signal);
    host.append(mk('p', 'fs-cmp-metric', `${tr('cmp.metric.' + st.metric)}: ${num(metricValue(st.metric, cmp))}`), chart(cmp, rs, cs, tr, st.signal), mk('p', 'ce-hint fs-cmp-key', tr('cmp.legend')));
    if (cmp.partial) host.append(mk('p', 'ce-hint', tr('cmp.partial', {t0: num(cmp.t0), t1: num(cmp.t1)})));
    if (ref.decimated || cur.decimated) host.append(mk('p', 'ce-hint', tr('cmp.decimatedNote')));
  }
  function render() {
    figsHost.remove(); host.replaceChildren();
    const runs = store.list(), cur = getCurrent();
    if (!cur) { gallery?.setSpecs([]); host.append(mk('p', 'ce-ws-empty', tr('cmp.noCurrent'))); return; }
    if (!runs.length) { gallery?.setSpecs([]); host.append(mk('p', 'ce-ws-empty', tr('cmp.noRuns'))); return; }
    for (const id of [...st.hidden]) if (!runs.some((r) => r.id === id)) st.hidden.delete(id);
    if (!runs.some((r) => r.id === st.refId)) st.refId = store.reference() ?? runs[0].id;
    const ref = store.get(st.refId);
    drawFigures(runs);
    const bar = mk('div', 'fs-cmp-bar');
    bar.append(select('cmp-ref', runs.map((r) => [r.id, (r.id === store.reference() ? '★ ' : '') + r.name]), st.refId, (v) => { st.refId = Number(v); render(); }, tr('cmp.reference')));
    host.append(bar);
    drawMetrics(ref, cur);
    host.append(mk('h3', 'fs-cmp-title', tr('cmp.params')));
    const pr = diffParams(ref.params, cur.params, {all: st.allParams});
    host.append(tick('cmp-all-params', tr('cmp.showAll'), st.allParams, (v) => { st.allParams = v; render(); }));
    host.append(pr.length ? table([tr('cmp.key'), tr('cmp.refCol'), tr('cmp.curCol')], pr.map((r) => [r.key, num(r.ref), num(r.cur)])) : mk('p', 'ce-hint', tr('cmp.noDiff')));
    host.append(mk('h3', 'fs-cmp-title', tr('cmp.workspace')));
    const wr = diffWorkspace(ref.workspace, cur.workspace);
    host.append(wr.length ? table([tr('ws.name'), tr('cmp.refCol'), tr('cmp.curCol'), tr('cmp.diff'), '%'], wr.map((r) => [r.name, num(r.ref), num(r.cur), num(r.diff), r.pct === null ? '—' : num(r.pct)])) : mk('p', 'ce-hint', tr('cmp.noDiff')));
  }
  return {render, state: st, refreshFigures: () => gallery?.refresh()};
}
