// Workspace rows of a Fast Sim run (no DOM; used by the Worker and by the page): variables left by init and recorded
// simulation signals. The runner removes generated temporaries by origin before passing the workspace here.

function stats(chunks) {
  let min = Infinity, max = -Infinity, last = NaN, n = 0;
  for (const c of chunks) for (let i = 0; i < c.length; i++) { const v = c[i]; if (typeof v !== 'number') continue; n++; last = v; if (v < min) min = v; if (v > max) max = v; }
  return n ? {min, max, last} : {min: NaN, max: NaN, last: NaN};
}

/** init workspace ({name: number | number[][] | number[]}) -> rows; values that are not real numeric data (strings, structs, complex) are left out. */
export function summarizeVars(vars = {}) {
  const out = [];
  for (const [name, v] of Object.entries(vars)) {
    if (typeof v === 'number') { out.push({name, kind: 'var', rows: 1, cols: 1, value: v, min: v, max: v, last: v}); continue; }
    if (!Array.isArray(v) || !v.length) continue;
    const grid = Array.isArray(v[0]) ? v : [v];
    if (!grid.every((r) => Array.isArray(r) && r.length === grid[0].length && r.every((x) => typeof x === 'number'))) continue;
    out.push({name, kind: 'var', rows: grid.length, cols: grid[0].length, ...stats(grid), ...(grid.length * grid[0].length <= 6 ? {data: grid} : {})});   // up to 6 elements are shown as in EEVL Scripts
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Variable rows of a run with their type (`group`): the model's constants and parameters, what init defined and what post added.
 */
export function workspaceRows({initVars = {}, postVars = {}, constants = {}, parameters = {}, instances = []} = {}) {
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  // submodel instances: only their constants and parameters, named `instance/name` (nested: `a/b/name`)
  const inst = instances.flatMap(({tag, constants: cs, parameters: ps, vars}) => {
    const pick = (names, group) => summarizeVars(Object.fromEntries(names.filter((n) => n in vars).map((n) => [n, vars[n]]))).map((r) => ({...r, name: `${tag}${r.name}`, group}));
    return [...pick(cs, 'constant'), ...pick(ps, 'parameter')];
  });
  return [
    ...inst,
    ...summarizeVars(initVars).map((r) => ({...r, group: has(constants, r.name) ? 'constant' : has(parameters, r.name) ? 'parameter' : 'init'})),
    ...summarizeVars(postVars).map((r) => ({...r, group: 'final'})),
  ];
}

/**
 * Recorded signals ({name: Float64Array | Float64Array[]}) with `t` -> rows (a vector signal is one row with `cols` columns, in the order of the engine).
 * `rates` ({name: {Ts, offset}}, optional): discrete-time signals, recorded at their own sampling instants (rows = number of samples, `Ts` in the row).
 */
/** Signals the simulator records on its own (nobody asked for them): the machines' speed, torque, rotor angle and iron losses. The Workspace hides them until the filter shows them. */
export const isAutoSignal = (name) => /^[^.]+\.(w|Te|theta|Pfe)$/.test(String(name));

export function summarizeSignals(t, signals = {}, rates = {}) {
  const n = t?.length ?? 0, out = [];
  for (const [name, v] of Object.entries(signals)) {
    const cols = Array.isArray(v) ? v : [v];
    if (!cols.length || !cols.every((c) => c && typeof c.length === 'number' && typeof c[0] === 'number')) continue;
    const rate = rates?.[name];
    out.push({name, kind: 'signal', rows: rate ? cols[0].length : n, cols: cols.length, ...(rate ? {Ts: rate.Ts} : {}), ...stats(cols)});
  }
  return out;
}

/** Columns of a signal as named series: a scalar -> [{label: name, y}]; a vector -> name(1), name(2), ... */
export function signalSeries(name, v) {
  const cols = Array.isArray(v) ? v : [v];
  return cols.length === 1 ? [{label: name, y: cols[0]}] : cols.map((y, i) => ({label: `${name}(${i + 1})`, y}));
}
