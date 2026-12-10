// Workspace rows of a Fast Sim run (no DOM; used by the Worker and by the page): the variables left by the init script and the recorded
// simulation signals, each summarised as {name, kind, rows, cols, min, max, last}. `value` is set for scalars. Internal names (fsp_/fss_/fsq_) are skipped.
const INTERNAL = /^fs[psq]_\d+$/;

function stats(chunks) {
  let min = Infinity, max = -Infinity, last = NaN, n = 0;
  for (const c of chunks) for (let i = 0; i < c.length; i++) { const v = c[i]; if (typeof v !== 'number') continue; n++; last = v; if (v < min) min = v; if (v > max) max = v; }
  return n ? {min, max, last} : {min: NaN, max: NaN, last: NaN};
}

/** init workspace ({name: number | number[][] | number[]}) -> rows; values that are not real numeric data (strings, structs, complex) are left out. */
export function summarizeVars(vars = {}) {
  const out = [];
  for (const [name, v] of Object.entries(vars)) {
    if (INTERNAL.test(name)) continue;
    if (typeof v === 'number') { out.push({name, kind: 'var', rows: 1, cols: 1, value: v, min: v, max: v, last: v}); continue; }
    if (!Array.isArray(v) || !v.length) continue;
    const grid = Array.isArray(v[0]) ? v : [v];
    if (!grid.every((r) => Array.isArray(r) && r.length === grid[0].length && r.every((x) => typeof x === 'number'))) continue;
    out.push({name, kind: 'var', rows: grid.length, cols: grid[0].length, ...stats(grid)});
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Recorded signals ({name: Float64Array | Float64Array[]}) with `t` -> rows (a vector signal is one row with `cols` columns, in the order of the engine). */
export function summarizeSignals(t, signals = {}) {
  const n = t?.length ?? 0, out = [];
  for (const [name, v] of Object.entries(signals)) {
    const cols = Array.isArray(v) ? v : [v];
    if (!cols.length || !cols.every((c) => c && typeof c.length === 'number' && typeof c[0] === 'number')) continue;
    out.push({name, kind: 'signal', rows: n, cols: cols.length, ...stats(cols)});
  }
  return out;
}

/** Columns of a signal as named series: a scalar -> [{label: name, y}]; a vector -> name(1), name(2), ... */
export function signalSeries(name, v) {
  const cols = Array.isArray(v) ? v : [v];
  return cols.length === 1 ? [{label: name, y: cols[0]}] : cols.map((y, i) => ({label: `${name}(${i + 1})`, y}));
}
