// Saved runs ("Execução salva"): named snapshots of a simulation result kept IN MEMORY, per document tab, to overlay on later runs.
// Pure data, no DOM, no app code (shared by FastSim and, later, Spice). A run holds its curves as decimated copies (min/max envelope kept),
// the workspace rows and a flat map of the parameters of that moment. Copies never alias the live result: a later run that reuses the
// worker's buffers cannot corrupt a saved one. Limits: `maxRuns` per tab and `maxBytes` per tab; the oldest run that is not the reference
// is dropped first. State is structured-clonable (doc-tabs registerState).
import {decimate, PALETTE_SIZE} from '../script/runtime/figures.js';
import {estimateBytes} from './state-size.js?v=1.1.183';

export const SAVED_RUN_LIMITS = Object.freeze({maxRuns: 16, maxBytes: 150 * 1024 * 1024, maxPoints: 20000});
const STYLES = ['--', ':', '-.'];   // line styles of the overlaid runs (the current run stays solid)

/** Copy of one curve, reduced to at most `maxPoints` points keeping the envelope (decimate). Float64Array out. */
export function copySeries(x, y, maxPoints = SAVED_RUN_LIMITS.maxPoints) {
  const d = decimate(x, y, maxPoints);
  return {x: Float64Array.from(d.x), y: Float64Array.from(d.y), decimated: d.decimated};
}

/**
 * @param {{series: {label:string, x:ArrayLike<number>, y:ArrayLike<number>, discrete?:boolean}[], workspace?: object[], params?: object, name?: string}} data
 * Builds a run record (no id yet).
 */
export function snapshotRun({series, workspace = [], params = {}, figures = null}, maxPoints = SAVED_RUN_LIMITS.maxPoints) {
  const out = series.map(({label, x, y, discrete = false}) => ({label, discrete, ...copySeries(x, y, maxPoints)}));
  return {series: out, workspace: structuredClone(workspace), params: {...params}, decimated: out.some((s) => s.decimated > 0), ...(figures?.length ? {figures: structuredClone(figures)} : {})};
}

export function createSavedRuns({limits = {}, now = () => Date.now(), onChange = () => {}} = {}) {
  const lim = {...SAVED_RUN_LIMITS, ...limits};
  let runs = [], counter = 0, reference = null;
  const bytes = () => runs.reduce((s, r) => s + r.bytes, 0);
  const emit = () => onChange(api);
  function enforce() {
    const dropped = [];
    while (runs.length > lim.maxRuns || (bytes() > lim.maxBytes && runs.length > 1)) {
      const i = runs.findIndex((r) => r.id !== reference);
      if (i < 0) break;
      dropped.push(runs.splice(i, 1)[0].name);
    }
    return dropped;
  }
  const api = {
    limits: lim,
    /**
     * Saves a copy. Returns {run, dropped:[names]}; a run that alone exceeds maxBytes is refused ({run: null}). `origin` (a scenario): the earlier run of the
     * same origin gives its place, and its ★, to this one, only once this one is good to keep; runs the person saved have none and are never replaced.
     * `reduced`: `data` is what snapshotRun gave, and is kept as it is: reducing it again would change the curves and lose the count of what was reduced.
     */
    save(data, name, {origin = null, reduced = false} = {}) {
      const rec = reduced ? {...data} : snapshotRun(data, lim.maxPoints);
      rec.bytes = estimateBytes(rec.series) + (rec.figures ? estimateBytes(rec.figures) : 0);
      if (rec.bytes > lim.maxBytes) return {run: null, dropped: []};
      const id = ++counter;
      const run = {id, name: name || `Run ${id}`, time: now(), ...(origin ? {origin} : {}), ...rec};
      const old = origin ? runs.find((r) => r.origin === origin) : null;
      if (old) { runs = runs.filter((r) => r !== old); if (reference === old.id) reference = id; }
      runs.push(run);
      const dropped = enforce();
      emit();
      return {run, dropped};
    },
    list: () => runs.slice(),
    get: (id) => runs.find((r) => r.id === id) ?? null,
    remove(id) { const n = runs.length; runs = runs.filter((r) => r.id !== id); if (reference === id) reference = null; if (runs.length !== n) emit(); },
    rename(id, name) { const r = api.get(id); if (r && String(name).trim()) { r.name = String(name).trim(); emit(); } },
    setReference(id) { reference = id !== null && api.get(id) ? id : null; emit(); },
    reference: () => reference,
    clear() { if (runs.length) { runs = []; reference = null; emit(); } },
    totalBytes: bytes,
    exportState: () => (runs.length ? {runs: runs.slice(), counter, reference} : null),
    importState(s) { runs = s ? s.runs.slice() : []; counter = s?.counter ?? 0; reference = s?.reference ?? null; emit(); },
  };
  return api;
}

/**
 * Adds, to a figure spec built by tranWaveformSpec, one dashed curve per (plotted curve, run) with the same label, named "label [Run]" and
 * the same colour as the current curve. The spec keeps its own copies: it survives the removal of the run. Returns how many traces were added.
 */
export function overlayRuns(spec, runs) {
  const ax = spec?.axes?.[0]; if (!ax || !runs?.length) return 0;
  const base = ax.traces.slice();
  let added = 0;
  runs.forEach((run, k) => {
    for (const cur of base) {
      const s = run.series.find((q) => q.label === cur.name); if (!s) continue;
      const t = structuredClone(cur);
      Object.assign(t, {x: Array.from(s.x), y: Array.from(s.y), name: `${cur.name} [${run.name}]`, lineStyle: STYLES[k % STYLES.length], colorIndex: cur.colorIndex % PALETTE_SIZE, decimated: s.decimated});
      if (cur.kind === 'stem' || cur.lineStyle === 'none') Object.assign(t, {kind: cur.kind, marker: cur.marker === 'none' ? '.' : cur.marker});
      ax.traces.push(t); added++;
    }
  });
  if (added) { ax.legend.show = true; ax.nextColor = ax.traces.length; }
  return added;
}
