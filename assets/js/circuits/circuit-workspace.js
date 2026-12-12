/**
 * Workspace of an EEVL Spice circuit (pure, no DOM): the INITIAL script (EEVL Scripts) defines variables; fields of the components may then hold a
 * number OR an expression over those variables (`Rl/2`, `2*pi*f0*L`). Both are resolved to plain numbers before the netlist reaches the solver, so the
 * solver never sees an expression the diagram could not hold. An undefined variable is an error only when simulating (not when the field is applied).
 * The FINAL script (plots and analyses over the signals and measures) is the next slice; this module only returns the workspace it will extend.
 */
import {compileScript, loadModule, createScriptContext, runMain} from '../script/exec/function-module.js';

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
