/**
 * The .evlm tools of the AI Connection and of the command line (docs/evlm/PLANO.md, step 9): the same compiler, runner and check
 * evaluator as the FastSim page, so a model an AI writes is read, simulated and checked exactly as the page would.
 *
 *   evlmCatalog({type?, category?, lang?})                   -> the components the FastSim runs: a list, or one with its pins and arguments
 *   evlmValidate({text, parameters?, lang?})                  -> {ok, canSimulate, problems, root, parameters, checks}
 *   await evlmSimulate({text, parameters?, signals?, maxPoints?, lang?}, {run, compileC}) ->
 *     {ok, canSimulate, problems, passed, checks, t, signals, output, stats}
 *
 * `parameters` ({name: number | matrix | text | true/false | model {source, ref, params?, pins?}}) are the values of the root model's parameters for this run. They go to the
 * compiler (its `values`), so validation, requirements, limits, the structural expansion (`for`), the variants and the sizes use them,
 * and the run gets the same values: one set of effective values from the text to the simulation. `passed` is true when every check
 * passed, false when one failed, and null when the model has no checks (a run with nothing to check is not a run that passed).
 *
 * `run(model, params)` runs a FastSim model and answers what runModel answers ({t, signals, times, checks, output, stats}): runModel
 * itself in Node, the FastSim Worker in the browser. `compileC(job)` compiles the C of simple_c blocks (wcc), only when the model has
 * one. Nothing here touches the DOM, the network or files.
 * @module evlm/tools
 */
import { CATALOG, component, labelOf } from './catalog.js';
import { validateEvlm, runEvlm } from './run.js';

export const MAX_TEXT = 512 * 1024;
export const LANGS = Object.freeze(['en', 'pt-BR', 'es']);
const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** Refuses fields a tool does not take (a misspelled field must not be ignored in silence). */
function fields(input, allowed) {
  if (!object(input)) throw new Error('Invalid input: expected an object');
  const extra = Object.keys(input).filter((k) => !allowed.includes(k));
  if (extra.length) throw new Error(`Invalid input fields: ${extra.join(', ')} (accepted: ${allowed.join(', ')})`);
}
const langOf = (lang) => {
  if (lang === undefined) return 'en';
  if (!LANGS.includes(lang)) throw new Error(`Invalid lang: ${lang} (accepted: ${LANGS.join(', ')})`);
  return lang;
};
const textOf = (text) => {
  if (typeof text !== 'string' || !text.trim()) throw new Error('Invalid text: the .evlm file as a string');
  if (text.length > MAX_TEXT) throw new Error(`Invalid text: more than ${MAX_TEXT} characters`);
  return text;
};

/* ---------------------------------------------------------------- catalog ---------------------------------------------------------------- */
/** How to write a component in the unifilar profile, from its own grouped ports (`conductors`) and scalar neutral ports (`neutral`). */
function unifilarNote(ports) {
  const groups = ports.filter((p) => p.conductors), neutrals = ports.filter((p) => p.neutral), g = groups[0], ids = (l) => l.map((p) => p.id).join(', ');
  const stands = g ? `, e.g. ${g.id}=bus stands for ${[...g.conductors].map((x) => `${x}=bus.${x}`).join(', ')}` : '';
  return `Write view=uni. Grouped port${groups.length > 1 ? 's' : ''} ${ids(groups)}: each takes ONE net that carries every conductor${stands}. `
    + (neutrals.length ? `Port${neutrals.length > 1 ? 's' : ''} ${ids(neutrals)} ${neutrals.length > 1 ? 'are ordinary scalar nets' : 'is an ordinary scalar net'} (for example gnd). ` : '')
    + 'A pin of another component on one conductor of a grouped net is written net.CONDUCTOR (bus.A); `bus` is only an example name.';
}
/** One component as an AI writes it: its pins (kind, vector), its arguments (kind, default, choices, unit) and a line to start from. */
function entryOf(type, c, lang) {
  const ports = (c.ports ?? []).map((p) => ({ id: p.id, kind: p.kind, ...(p.vector ? { vector: true } : {}) }));
  const params = Object.fromEntries(Object.entries(c.params ?? {}).map(([k, p]) => [k, {
    kind: p.kind, ...(p.default !== undefined ? { default: p.default } : {}), ...(p.choices ? { choices: p.choices } : {}),
    ...(p.unit ? { unit: p.unit } : {}), ...(labelOf(p, lang) ? { label: labelOf(p, lang) } : {}),
  }]));
  const args = [...ports.map((p) => `${p.id}=${p.kind === 'out' || p.kind === 'in' ? 's' : 'n'}${p.id}`),
    ...Object.entries(params).filter(([, p]) => p.default !== undefined && p.kind === 'number').slice(0, 3).map(([k, p]) => `${k}=${p.default}`)];
  // unifilar profile (view=uni): grouped ports; `S=bus` carries every conductor of `bus` and the pins of the other components on one conductor are `bus.A`
  const unifilar = c.unifilar ? { ports: c.unifilar.ports.map((p) => ({ id: p.id, kind: p.kind, ...(p.conductors ? { conductors: p.conductors } : {}), ...(p.neutral ? { neutral: true } : {}) })), note: unifilarNote(c.unifilar.ports) } : null;
  return { type, name: labelOf(c, lang, type), category: c.category, ...(c.portsFrom?.length ? { portsFrom: c.portsFrom } : {}), ports, ...(unifilar ? { unifilar } : {}), params,
    example: `${c.prefix ?? 'X'}1 = ${type}(${args.join(', ')})` };
}
export function evlmCatalog(input = {}) {
  fields(input, ['type', 'category', 'lang']);
  const lang = langOf(input.lang);
  if (input.type !== undefined) {
    if (typeof input.type !== 'string') throw new Error('Invalid type');
    const c = component(input.type);
    if (!c) {
      const near = Object.keys(CATALOG.components).filter((k) => k.includes(input.type) || input.type.includes(k)).slice(0, 8);
      return { found: false, type: input.type, suggestions: near };
    }
    return { found: true, ...entryOf(input.type, c, lang), kinds: CATALOG.kinds };
  }
  if (input.category !== undefined && !CATALOG.categories.includes(input.category)) throw new Error(`Invalid category (accepted: ${CATALOG.categories.join(', ')})`);
  const components = Object.entries(CATALOG.components)
    .filter(([, c]) => c.palette !== false && (input.category === undefined || c.category === input.category))
    .map(([type, c]) => ({ type, name: labelOf(c, lang, type), category: c.category, pins: (c.ports ?? []).map((p) => `${p.id}:${p.kind}`).join(' ') }));
  return { engine: CATALOG.engine, categories: CATALOG.categories, kinds: CATALOG.kinds, components, more: 'evlm.catalog with {"type": "<type>"} gives one component with its arguments' };
}

/* ---------------------------------------------------------------- validate --------------------------------------------------------------- */
/** The values asked for the root parameters, checked for their JSON shape (their kind and limits are the compiler's to check). */
function valuesOf(parameters) {
  if (parameters === undefined) return {};
  if (!object(parameters)) throw new Error('Invalid parameters: an object {name: number | matrix | text | true/false}');
  const num = (x) => typeof x === 'number' && Number.isFinite(x);
  for (const [k, v] of Object.entries(parameters)) {
    const ok = num(v) || typeof v === 'boolean' || (typeof v === 'string' && v.length <= 1000)
      || (Array.isArray(v) && v.length <= 4096 && v.every((r) => num(r) || (Array.isArray(r) && r.length <= 4096 && r.every(num))))
      || (object(v) && 'ref' in v && JSON.stringify(v).length <= 10000);   // a model parameter: {source, ref, params?, pins?}, checked by the compiler
    if (!ok) throw new Error(`Invalid value for parameter ${k}: a finite number, vector or matrix, a text, true/false or a model {source, ref, params?, pins?}`);
  }
  return parameters;
}
export function evlmValidate(input) {
  fields(input, ['text', 'parameters', 'lang']);
  const lang = langOf(input.lang), { ok, canSimulate, problems, compiled: c } = validateEvlm(textOf(input.text), { lang, values: valuesOf(input.parameters) });
  const root = c.ir?.root, m = c.ir?.models?.[root];
  return {
    ok, canSimulate, problems,
    ...(root ? { root, models: Object.keys(c.ir.models) } : {}),
    ...(m ? {
      parameters: Object.entries(m.parameters ?? {}).map(([name, p]) => ({ name, value: p.kind === 'model' ? p.descriptor ?? null : p.value ?? p.expr, ...(p.kind === 'model' ? { kind: 'model' } : {}), ...(p.unit ? { unit: p.unit } : {}),
        ...(p.min !== undefined ? { min: p.min } : {}), ...(p.max !== undefined ? { max: p.max } : {}) })),
      checks: (m.checks ?? []).map((x) => ({ name: x.name, type: x.type, ...(x.signal !== undefined ? { signal: x.signal } : {}), line: x.source?.line })),
    } : {}),
  };
}

/* ---------------------------------------------------------------- simulate --------------------------------------------------------------- */
/** n indices spread over 0..len-1 (all when there are fewer). */
const spread = (len, n) => (len <= n ? Array.from({ length: len }, (_, i) => i) : Array.from({ length: n }, (_, i) => Math.round((i * (len - 1)) / (n - 1))));
/** A recorded signal at the instants `at` of the run (a discrete one, recorded on its own instants `tt`, held between them). */
function sampleAt(y, tt, t, at) {
  const col = (v) => {
    if (!tt) return at.map((i) => v[i]);
    let k = -1;
    return at.map((i) => { while (k + 1 < tt.length && tt[k + 1] <= t[i] + 1e-12 * Math.max(1, Math.abs(t[i]))) k++; return k < 0 ? null : v[k]; });
  };
  const fix = (a) => a.map((v) => (v === null || Number.isFinite(v) ? v : String(v)));   // JSON has no NaN or Infinity
  return Array.isArray(y) ? y.map((c) => fix(col(c))) : fix(col(y));
}
export async function evlmSimulate(input, { run, compileC } = {}) {
  fields(input, ['text', 'parameters', 'signals', 'maxPoints', 'lang']);
  const values = valuesOf(input.parameters);
  const lang = langOf(input.lang), text = textOf(input.text);
  const maxPoints = input.maxPoints ?? 200;
  if (!Number.isInteger(maxPoints) || maxPoints < 2 || maxPoints > 5000) throw new Error('Invalid maxPoints: an integer from 2 to 5000');
  if (input.signals !== undefined && !(Array.isArray(input.signals) && input.signals.length <= 64 && input.signals.every((s) => typeof s === 'string'))) {
    throw new Error('Invalid signals: a list of up to 64 signal names');
  }
  if (typeof run !== 'function') throw new Error('evlm.simulate: no runner');
  // the scientific run (evlm/run.js, the same as the EEVL Scripts' simulate) answers every recorded sample; the AI Connection's own
  // reduction follows: the signals asked for, at most maxPoints instants, and JSON without NaN or Infinity
  const r = await runEvlm(text, { values, lang, run, compileC });
  if (!r.canSimulate) return { ok: false, canSimulate: false, problems: r.problems };
  const names = input.signals ?? Object.keys(r.signals);
  const missing = names.filter((n) => !(n in r.signals));
  if (missing.length) throw new Error(`Unknown signals: ${missing.join(', ')} (recorded: ${Object.keys(r.signals).join(', ')})`);
  const at = spread(r.t.length, maxPoints);
  return {
    ok: true, canSimulate: true, problems: r.problems, passed: r.passed, checks: r.checks,
    t: at.map((i) => r.t[i]), signals: Object.fromEntries(names.map((n) => [n, sampleAt(r.signals[n], r.times?.[n], r.t, at)])),
    points: { recorded: r.t.length, returned: at.length }, output: r.output, stats: r.stats ? { steps: r.stats.steps, wallMs: Math.round(r.stats.wallMs ?? 0) } : undefined,
  };
}

/** One request of the AI Connection ({tool, input}) for the .evlm tools; null for any other tool. */
export async function evlmTool(tool, input, env) {
  if (tool === 'evlm.catalog') return evlmCatalog(input ?? {});
  if (tool === 'evlm.validate') return evlmValidate(input ?? {});
  if (tool === 'evlm.simulate') return evlmSimulate(input ?? {}, env);
  return null;
}
