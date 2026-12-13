/**
 * Workspace of an EEVL Spice circuit (pure, no DOM): the INITIAL script (EEVL Scripts) defines variables; fields of the components may then hold a
 * number OR an expression over those variables (`Rl/2`, `2*pi*f0*L`). Both are resolved to plain numbers before the netlist reaches the solver, so the
 * solver never sees an expression the diagram could not hold. An undefined variable is an error only when simulating (not when the field is applied).
 * The FINAL script (plots and analyses over the signals and measures) is the next slice; this module only returns the workspace it will extend.
 */
import {compileScript, loadModule, createScriptContext, runMain} from '../script/exec/function-module.js';
import {makeMatrix} from '../script/runtime/value.js';

const fmtErrors = (what, errors) => `${what}: ${errors.map((e) => `${e.line ? `line ${e.line}: ` : ''}${e.message ?? e.code}`).join('; ')}`;

/** True when `text` is a plain number with SPICE/engineering suffix handled by the caller (`parseNumber`), i.e. needs no workspace. */
export const needsWorkspace = (text, parseNumber) => typeof text === 'string' && text.trim() !== '' && !Number.isFinite(parseNumber(text));

/**
 * Runs `init` and evaluates `expressions` ({key: 'expr'}) in the same workspace.
 * @returns {Promise<{ok:true, vars:object, values:object<string,number>, output:Array}|{ok:false, message:string}>}
 */
export async function evaluateWorkspace(init = '', expressions = {}, {loader} = {}) {
  const keys = Object.keys(expressions), lines = keys.map((k, i) => `ewf_${i} = ${String(expressions[k]).trim()};`);
  const src = `${init}\n${lines.join('\n')}\n`;
  try {
    const c = compileScript(src, {name: 'init'});
    if (!c.ok) return {ok: false, message: fmtErrors('init', c.errors)};
    const r = await runMain(await loadModule(c.code, {loader}), createScriptContext(), {inputs: {}});
    if (!r.ok) return {ok: false, message: fmtErrors('init', [r.error])};
    const values = {};
    for (let i = 0; i < keys.length; i++) {
      const v = r.vars[`ewf_${i}`];
      if (v === undefined) return {ok: false, message: `'${keys[i]}': the expression gave no value`};
      if (typeof v !== 'number' || !Number.isFinite(v)) return {ok: false, message: `'${keys[i]}' (${expressions[keys[i]]}) must be a real number`};
      values[keys[i]] = v;
    }
    return {ok: true, vars: r.vars, values, output: r.output ?? []};
  } catch (e) {
    return {ok: false, message: String(e?.message ?? e)};
  }
}

/** `{columns: [Float64Array, ...]}` (one column per `.step` value) becomes a matrix rows x steps. */
const asSignal = (v) => {
  if (!v || !Array.isArray(v.columns)) return v;
  const n = v.columns[0]?.length ?? 0, d = new Float64Array(n * v.columns.length);
  v.columns.forEach((c, j) => d.set(c, j * n));
  return makeMatrix(n, v.columns.length, d);
};
const isSignalValue = (v) => typeof v === 'number' || Array.isArray(v) || v instanceof Float64Array;

/** Identifier of a signal name (`V(out)` -> `V_out_`, `I(R1)` -> `I_R1_`); a leading digit gets an underscore. */
export const signalIdentifier = (name) => { const id = String(name).replace(/[^A-Za-z0-9_]/g, '_'); return /^[A-Za-z_]/.test(id) ? id : `_${id}`; };

/** Finds distinct signal names that collapse to the same script identifier, including reserved axes/parameters. */
export function signalIdentifierCollisions(names = [], reserved = []) {
  const owners = new Map();
  const collisions = [];
  for (const name of reserved) {
    const id = signalIdentifier(name);
    if (owners.has(id)) collisions.push({identifier: id, names: [owners.get(id), name]});
    owners.set(id, name);
  }
  for (const name of new Set(names.map(String))) {
    const id = signalIdentifier(name), prior = owners.get(id);
    if (prior !== undefined) collisions.push({identifier: id, names: [prior, name]});
    else owners.set(id, name);
  }
  return collisions;
}

/** Workspace rows for diode operating-point measures across all `.step` runs. */
export function diodeStepRows(runs, diodes, format) {
  const rows = [];
  for (const d of diodes) for (const [prefix, field] of [['Vd', 'v'], ['Id', 'i']]) {
    rows.push({name: `${prefix}(${d.name})`, values: runs.map((run) => {
      const item = run.result.diodes.find((x) => x.name === d.name);
      return item ? format(item[field]) : '—';
    }), size: '1×1', cls: 'double'});
  }
  return rows;
}

/**
 * Runs the FINAL script over the result of a simulation: the workspace of the initial script (numbers and vectors) plus the measured signals
 * (`signals`: {identifier: Float64Array | number}, the axis included: `t`, `f`, ...) are its variables. Returns what it defined and the figure operations
 * (plot...) for the Figures panel, like the post script of the Fast Sim.
 * @returns {Promise<{ok:true, vars:object, fresh:object, output:Array, figureOps:Array}|{ok:false, message:string}>}
 */
export async function evaluateFinal(init = '', finalText = '', signals = {}, {loader} = {}) {
  try {
    const base = await evaluateWorkspace(init, {}, {loader});
    if (!base.ok) return base;
    const pin = {};
    for (const [k, v] of Object.entries(base.vars)) if (!k.startsWith('ewf_') && !k.startsWith('__') && isSignalValue(v)) pin[k] = v;
    for (const [k, v] of Object.entries(signals)) pin[k] = asSignal(v);
    const c = compileScript(finalText, {knownVariables: Object.keys(pin), name: 'final'});
    if (!c.ok) return {ok: false, message: fmtErrors('final', c.errors)};
    const r = await runMain(await loadModule(c.code, {loader}), createScriptContext(), {inputs: pin});
    if (!r.ok) return {ok: false, message: fmtErrors('final', [r.error])};
    const fresh = {};
    for (const [k, v] of Object.entries(r.vars)) if (!(k in pin)) fresh[k] = v;
    return {ok: true, vars: r.vars, fresh, output: r.output ?? [], figureOps: r.figureOps ?? []};
  } catch (e) {
    return {ok: false, message: String(e?.message ?? e)};
  }
}

/** One line per workspace variable for the script block: `Rl = 2000`, `v = [1 2 3]`, `A = matrix 3x3`, `s = "text"`. Pure; safe to post from a Worker. */
export function summarizeVars(vars = {}, {maxElements = 8, format = (x) => String(Number(x.toPrecision(10)))} = {}) {
  const out = [];
  for (const [name, v] of Object.entries(vars)) {
    if (name.startsWith('ewf_') || name.startsWith('__')) continue;
    let text;
    if (typeof v === 'number') text = format(v);
    else if (typeof v === 'boolean') text = String(v);
    else if (typeof v === 'string') text = JSON.stringify(v.length > 40 ? v.slice(0, 39) + '…' : v);
    else if (v && v.type === 'matrix' && v.re) {
      const n = v.rows * v.cols;
      if (n <= maxElements && !v.im) {
        const rows = [];
        for (let i = 0; i < v.rows; i++) rows.push(Array.from({length: v.cols}, (_, j) => format(v.re[j * v.rows + i])).join(' '));
        text = v.rows === 1 && v.cols === 1 ? rows[0] : `[${rows.join('; ')}]`;
      } else text = `matrix ${v.rows}x${v.cols}`;
    } else text = typeof v;
    out.push({name, text});
  }
  return out;
}
