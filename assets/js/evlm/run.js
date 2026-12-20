/**
 * The scientific run of a .evlm model, shared by the AI Connection, the command line and the EEVL Scripts (`simulate`, `validate`):
 * compile with the values asked for the root parameters, run, evaluate the checks, and answer everything the simulator recorded.
 * The reductions of each caller (the AI Connection's 200 points by default, at most 5000, and its JSON without NaN) happen after this,
 * in its own code: the EEVL Scripts gets every recorded sample.
 *
 *   validateEvlm(text, {values?, lang?})                       -> {ok, canSimulate, problems, compiled}
 *   await runEvlm(text, {values?, lang?, run, compileC?})     ->
 *     {ok: false, canSimulate: false, problems} |
 *     {ok: true, canSimulate: true, problems, checks, passed, t, signals, times, parameters, output, stats}
 *
 * `values` ({name: number | matrix | text | true/false | model descriptor}) go to the compiler, which checks their kind, limits and requirements; the run
 * gets the same values (a text as an expression in quotes, which the init evaluates to text). `run(model, params)` answers what runModel
 * answers; `compileC(job)` compiles the C of simple_c blocks, only when the model has one. `passed` is null when there are no checks.
 * `parameters` are the effective values of the root model's parameters (after `values` and the expressions), as the compiler gives them;
 * a model parameter gives the chosen descriptor ({evlm: 'model/1', source, ref, params, pins}). `files` ({path: text}) are the .evlm files
 * of the open folder that `component('x.evlm')` reads, `path` the main file's path (references are relative to it); `dependencies` lists
 * each file read with its SHA-256.
 * Nothing here touches the DOM, the network or files.
 * @module evlm/run
 */
import { compileEvlm } from './compile-fastsim.js';
import { FASTSIM_ENGINE } from './fastsim-engine.js';
import { formatCheck } from './checks.js';
import { buildSimpleC } from '../fastsim/simple-c-build.js';

const problemOf = (p, where) => ({ where, severity: p.severity ?? 'error', code: p.code, ...(p.kind ? { kind: p.kind } : {}), line: p.line, col: p.col, ...(p.file ? { file: p.file, fileLine: p.fileLine } : {}), message: p.message });
/** The problems of a compile, as the Text tab lists them: syntax and meaning, then what the Fast Sim does not run yet. */
export function problemsOf(c) {
  return [...c.problems.syntax.map((p) => problemOf(p, 'syntax')), ...c.problems.validation.map((p) => problemOf(p, 'validation')),
    ...c.problems.engine.map((p) => problemOf({ ...p, severity: 'error' }, 'engine'))];
}

/** Compile only: the problems, whether the text is valid (`ok`: no error but the engine's) and whether the Fast Sim runs it. */
export function validateEvlm(text, { values = {}, lang = 'en', files = null, path = '' } = {}) {
  const compiled = compileEvlm(text, { engine: FASTSIM_ENGINE, lang, values, files, path });
  const problems = problemsOf(compiled);
  return { ok: !problems.some((p) => p.severity === 'error' && p.where !== 'engine'), canSimulate: !!compiled.canSimulate, problems, compiled };
}

/** Effective values of the root model's parameters: {name: value} (number, text, true/false or a matrix as rows). */
export function effectiveParameters(c) {
  const m = c.ir?.models?.[c.ir.root];
  // um parâmetro de modelo dá o descritor escolhido na forma de entrada (com o marcador do envelope), pronto para voltar como valor
  return Object.fromEntries(Object.entries(m?.parameters ?? {}).map(([name, p]) => [name, p.kind === 'model' ? (p.descriptor ? { evlm: 'model/1', ...p.descriptor } : null) : p.value ?? p.expr]));
}

export async function runEvlm(text, { values = {}, lang = 'en', run, compileC, files = null, path = '' } = {}) {
  const { compiled: c, problems } = validateEvlm(text, { values, lang, files, path });
  if (!c.canSimulate) return { ok: false, canSimulate: false, problems };
  if (typeof run !== 'function') throw new Error('evlm: no runner');
  const model = structuredClone(c.model);
  // a text parameter runs as an expression in quotes, which the init evaluates to text
  const textParams = new Set(Object.entries(c.ir.models[c.ir.root].parameters ?? {}).filter(([k, p]) => typeof p.value === 'string' && (typeof values[k] === 'string' || /^'.*'$/s.test(String(p.expr ?? '').trim()))).map(([k]) => k));
  const params = Object.fromEntries(Object.entries(model.parameters ?? {}).map(([k, p]) => [k, textParams.has(k) && !/^'.*'$/s.test(String(p.value)) ? `'${String(p.value).replace(/'/g, "''")}'` : p.value]));
  await buildSimpleC(model, compileC ?? (() => { throw new Error('this model has simple_c blocks and no C compiler is available here'); }));
  const r = await run(model, params);
  const checks = (r.checks ?? []).map((x) => ({ ...x, text: formatCheck(x, lang) }));
  return {
    ok: true, canSimulate: true, problems, checks, passed: checks.length ? checks.every((x) => x.passed) : null,
    t: r.t, signals: r.signals ?? {}, times: r.times ?? {}, parameters: effectiveParameters(c), output: r.output ?? [], stats: r.stats,
    ...(c.ir.dependencies ? { dependencies: c.ir.dependencies } : {}),
  };
}
