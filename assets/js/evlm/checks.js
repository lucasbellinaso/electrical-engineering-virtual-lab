/**
 * The checks of an .evlm model (docs/evlm/README.md, section `checks`), read after a run: one evaluator shared by the FastSim page,
 * EEVL Scripts and the command line, so a check passes or fails the same way wherever the model runs.
 *
 *   evaluateChecks(checks, {signal, t0, tEnd}) -> [{name, type, label?, signal?, passed, measured?, limit, message?}]
 *   formatCheck(result, lang) -> one line: "✓ c1 Saída regulada: vout de 11.9 a 12.1 (limite 11.8 a 12.2)"
 *   checkSignalNames(check) -> the names of signals a check reads (its signal, or the names in its expression)
 *
 * `checks` are the model's checks with every argument already a number (the runner evaluates the ones written as expressions in the
 * workspace of the run, so a parameter changed in the window is the one a limit uses); an `expect` check arrives with `ok` (the value of
 * its expression over its window) or `emptyWindow`, and any check whose arguments could not be evaluated with `error` (its reason, kept).
 * An argument that is not a number, or is NaN, fails the check; ±inf is an open bound or window, never a band, a target or a tolerance. `signal(name)` answers {t, y, held} for a recorded signal, or null: `t` the instants, `y` the samples
 * (a Float64Array; a vector signal comes as an array of columns), `held` true when the signal is discrete (it holds each sample until
 * the next instant). The module has no state and reads nothing else.
 *
 * What each type measures, over the window after ≤ t ≤ before (the whole run when they are not given):
 *   steady, peak: the smallest and the largest sample; passes when min ≤ smallest and largest ≤ max (a bound left out is open).
 *   settle: the settling time, the first instant after which the signal stays within ±within·|reference| of the reference (target
 *     when given, else the last sample; within is relative, |reference| times it, and absolute, in the signal's unit, when the reference
 *     is 0); passes when it is ≤ before. With target, a signal that is outside the band at the end never settles and fails. The result
 *     carries the reference and the band it used.
 *   rms, mean: the value over the window, integrated in time (trapezoids; steps for a discrete signal); passes when it is within
 *     tol·|target| of target (tol 0.01 when left out) or between min and max.
 *   overshoot: (largest excursion beyond the final value) / |final value − first value|, from after on; passes when it is ≤ max.
 *   match: the largest |signal − reference| at the instants of a table of the model (the time in its first column, `column` the one after it, 1 when left out), the
 *     signal read between its samples; passes when it is ≤ abs + rel·(largest |reference|) (rel 0.01 when both are left out). A run that does not reach every instant of
 *     the reference in the window fails: what was not simulated is not compared. The check brings `table`: {t, y}, or `tableError`. The result carries `at` (the instant of the
 *     largest difference), `rmse`, `points` and `curve` {t, reference, measured}.
 *   expect: the expression is true (every element of it, when it is a vector).
 * A signal that was not recorded, an empty window or a value that is not a number fails the check with the reason.
 * @module evlm/checks
 */

export const CHECK_TYPES = Object.freeze(['steady', 'settle', 'peak', 'rms', 'mean', 'overshoot', 'match', 'expect']);
/** The arguments of a check that are numbers (the others are its signal, its expression and its label). */
export const CHECK_NUMBERS = Object.freeze(['min', 'max', 'after', 'before', 'within', 'target', 'tol', 'column', 'abs', 'rel']);
const DEFAULT_TOL = 0.01;

const MESSAGES = {
  'pt-BR': {
    noSignal: 'o sinal {signal} não foi gravado nesta simulação', empty: 'nenhuma amostra de {signal} na janela', notNumber: '{arg} não é um número', notFinite: '{arg} precisa ser finito', emptyWindow: 'nenhum instante na janela',
    vector: '{signal} é um vetor: {type} lê um sinal escalar', unknown: 'tipo de check desconhecido: {type}', error: 'a expressão não pôde ser avaliada: {message}',
    range: '{signal} de {lo} a {hi}', settle: '{signal} assenta em {value} s', settleNever: '{signal} não assenta na faixa', value: '{type}({signal}) = {value}',
    overshoot: 'sobressinal de {signal} = {value}', expectTrue: 'a expressão é verdadeira', expectFalse: 'a expressão é falsa',
    limitRange: 'limite {min} a {max}', limitMax: 'limite ≤ {max}', limitMin: 'limite ≥ {min}', limitBefore: 'limite ≤ {before} s', band: 'faixa ±{within} de {target}', bandAbs: 'faixa ±{within} absoluta em torno de 0', limitTarget: 'alvo {target} ± {tol}',
    none: 'sem limite',
    match: '{signal} difere de {reference} em até {value}, em t = {at} s ({n} pontos)', table: 'não dá para ler a referência {reference}: {message}', emptyReference: '{reference} não tem pontos na janela', notCovered: 'a simulação não cobre a referência {reference}, de {from} a {to} s',
  },
  en: {
    noSignal: 'the signal {signal} was not recorded in this run', empty: 'no sample of {signal} in the window', notNumber: '{arg} is not a number', notFinite: '{arg} must be finite', emptyWindow: 'no instant in the window',
    vector: '{signal} is a vector: {type} reads a scalar signal', unknown: 'unknown check type: {type}', error: 'the expression could not be evaluated: {message}',
    range: '{signal} from {lo} to {hi}', settle: '{signal} settles at {value} s', settleNever: '{signal} does not settle in the band', value: '{type}({signal}) = {value}',
    overshoot: 'overshoot of {signal} = {value}', expectTrue: 'the expression is true', expectFalse: 'the expression is false',
    limitRange: 'limit {min} to {max}', limitMax: 'limit ≤ {max}', limitMin: 'limit ≥ {min}', limitBefore: 'limit ≤ {before} s', band: 'band ±{within} of {target}', bandAbs: 'absolute band ±{within} around 0', limitTarget: 'target {target} ± {tol}',
    none: 'no limit',
    match: '{signal} differs from {reference} by up to {value}, at t = {at} s ({n} points)', table: 'the reference {reference} cannot be read: {message}', emptyReference: '{reference} has no points in the window', notCovered: 'the simulation does not cover the reference {reference}, from {from} to {to} s',
  },
  es: {
    noSignal: 'la señal {signal} no se grabó en esta simulación', empty: 'ninguna muestra de {signal} en la ventana', notNumber: '{arg} no es un número', notFinite: '{arg} debe ser finito', emptyWindow: 'ningún instante en la ventana',
    vector: '{signal} es un vector: {type} lee una señal escalar', unknown: 'tipo de check desconocido: {type}', error: 'la expresión no pudo evaluarse: {message}',
    range: '{signal} de {lo} a {hi}', settle: '{signal} se asienta en {value} s', settleNever: '{signal} no se asienta en la banda', value: '{type}({signal}) = {value}',
    overshoot: 'sobrepaso de {signal} = {value}', expectTrue: 'la expresión es verdadera', expectFalse: 'la expresión es falsa',
    limitRange: 'límite {min} a {max}', limitMax: 'límite ≤ {max}', limitMin: 'límite ≥ {min}', limitBefore: 'límite ≤ {before} s', band: 'banda ±{within} de {target}', bandAbs: 'banda absoluta ±{within} alrededor de 0', limitTarget: 'objetivo {target} ± {tol}',
    none: 'sin límite',
    match: '{signal} difiere de {reference} hasta {value}, en t = {at} s ({n} puntos)', table: 'no se puede leer la referencia {reference}: {message}', emptyReference: '{reference} no tiene puntos en la ventana', notCovered: 'la simulación no cubre la referencia {reference}, de {from} a {to} s',
  },
};
const say = (lang, kind, params = {}) => (MESSAGES[lang] ?? MESSAGES.en)[kind].replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));
/** A number as people read it: 4 significant digits, no trailing zeros. */
export const fmtNumber = (v) => (typeof v !== 'number' ? String(v) : !Number.isFinite(v) ? String(v) : String(Number(v.toPrecision(4))));

const WORDS = new Set(['t', 'true', 'false', 'inf', 'Inf', 'NaN', 'pi', 'eps', 'end']);
/** The names of signals a check reads: its signal, or, for `expect`, the names written in its expression (functions and words left out). */
export function checkSignalNames(check) {
  if (check?.type !== 'expect') return check?.signal ? [String(check.signal)] : [];
  const text = String(check.signal ?? '').replace(/'[^']*'|"[^"]*"/g, ' ');
  const out = new Set();
  for (const m of text.matchAll(/(?<![\w.])([A-Za-z_]\w*)(?!\w)(\s*\()?/g)) {
    if (WORDS.has(m[1])) continue;
    if (m[2] && FUNCTION_NAMES.has(m[1])) continue;   // a call; `vo(t > 1)` indexes the signal vo
    out.add(m[1]);
  }
  return [...out];
}
/** Functions an `expect` expression may call (a name followed by "(" that is one of these is not a signal: `vo(t > 1)` indexes vo). */
const FUNCTION_NAMES = new Set(['sqrt', 'abs', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'sinh', 'cosh', 'tanh', 'exp', 'log', 'log10',
  'log2', 'min', 'max', 'floor', 'ceil', 'round', 'fix', 'mod', 'rem', 'sign', 'real', 'imag', 'conj', 'angle', 'deg2rad', 'rad2deg', 'mean',
  'rms', 'sum', 'prod', 'numel', 'length', 'size', 'zeros', 'ones', 'eye', 'linspace', 'any', 'all', 'isempty', 'diff', 'find', 'std', 'trapz',
  'cumsum', 'interp1', 'norm', 'median', 'var']);

/** The samples of a signal inside the window, with their instants: {t: number[], y: number[]} (both empty when none). */
function windowOf(sig, after, before) {
  const t = [], y = [], lo = Number.isFinite(after) ? after : -Infinity, hi = Number.isFinite(before) ? before : Infinity;
  const tol = 1e-12 * Math.max(1, ...[lo, hi].filter(Number.isFinite).map(Math.abs));
  for (let k = 0; k < sig.t.length; k++) {
    const tk = sig.t[k];
    if (tk >= lo - tol && tk <= hi + tol) { t.push(tk); y.push(sig.y[k]); }
  }
  return { t, y };
}
/** Integral over the window: trapezoids for a continuous signal, steps (each sample held until the next instant) for a discrete one. */
function integrate(t, y, held, f) {
  let s = 0;
  for (let k = 1; k < t.length; k++) {
    const dt = t[k] - t[k - 1];
    s += held ? f(y[k - 1]) * dt : 0.5 * (f(y[k - 1]) + f(y[k])) * dt;
  }
  return s;
}
/** The smallest and the largest sample, in one pass (no spread: a run can have millions of samples). */
function extremes(y) {
  let lo = Infinity, hi = -Infinity;
  for (let k = 0; k < y.length; k++) { const v = y[k]; if (v < lo) lo = v; if (v > hi) hi = v; }
  return [lo, hi];
}
const FINITE_ONLY = new Set(['within', 'target', 'tol', 'column', 'abs', 'rel']);
/** The value of a signal at `x`: held for a discrete one, else on the line between its samples. `from`: where to start looking. */
function valueAt(sig, x, from) {
  let k = from; while (k + 1 < sig.t.length && sig.t[k + 1] <= x) k++;
  const a = sig.t[k], b = sig.t[k + 1];
  return { k, y: sig.held || b === undefined || x <= a ? sig.y[k] : sig.y[k] + (sig.y[k + 1] - sig.y[k]) * (x - a) / (b - a) };
}
const bounded = (v, lo, hi) => (lo === undefined || v >= lo) && (hi === undefined || v <= hi);

/**
 * Evaluates the checks over the signals of a run. Pure: same checks and signals, same results.
 * @param {Array<object>} checks @param {{signal:(name:string)=>({t:ArrayLike<number>, y:any, held?:boolean}|null)}} run
 */
export function evaluateChecks(checks, { signal } = {}) {
  return (checks ?? []).map((c) => evaluateOne(c, signal ?? (() => null)));
}

function evaluateOne(c, signal) {
  const base = { name: c.name, type: c.type, ...(c.label !== undefined ? { label: String(c.label) } : {}), ...(c.signal !== undefined ? { signal: String(c.signal) } : {}),
    ...(c.line !== undefined ? { line: c.line } : {}) };
  const fail = (reason, params = {}) => ({ ...base, passed: false, limit: limitOf(c), reason, reasonParams: params });
  if (!CHECK_TYPES.includes(c.type)) return fail('unknown', { type: c.type });
  // an argument that could not be evaluated fails with its own reason; NaN is never a limit (it would make every comparison false, and
  // a window or a band of NaN would read as no limit at all); ±inf is an open bound or window, but not a band, a target or a tolerance
  if (c.error) return fail('error', { message: c.error });
  for (const k of CHECK_NUMBERS) {
    if (c[k] === undefined) continue;
    if (typeof c[k] !== 'number' || Number.isNaN(c[k])) return fail('notNumber', { arg: k });
    if (!Number.isFinite(c[k]) && FINITE_ONLY.has(k)) return fail('notFinite', { arg: k });
  }
  if (c.type === 'expect') {
    if (c.emptyWindow) return fail('emptyWindow');
    return { ...base, passed: c.ok === true, measured: c.ok === true, limit: limitOf(c) };
  }
  const sig = signal(String(c.signal));
  if (!sig) return fail('noSignal', { signal: c.signal });
  if (Array.isArray(sig.y)) {   // a vector signal: steady and peak read every element, the others need a scalar
    if (c.type !== 'steady' && c.type !== 'peak') return fail('vector', { signal: c.signal, type: c.type });
    let lo = Infinity, hi = -Infinity, any = false;
    for (const col of sig.y) {
      const w = windowOf({ t: sig.t, y: col }, c.after, c.before);
      for (const v of w.y) { any = true; lo = Math.min(lo, v); hi = Math.max(hi, v); }
    }
    if (!any) return fail('empty', { signal: c.signal });
    return { ...base, passed: bounded(lo, c.min, undefined) && bounded(hi, undefined, c.max) && Number.isFinite(lo) && Number.isFinite(hi), measured: [lo, hi], limit: limitOf(c) };
  }
  if (c.type === 'match') {
    if (!c.table) return fail('table', { reference: c.reference ?? '?', message: c.tableError ?? '' });
    const ref = windowOf({ t: c.table.t, y: c.table.y }, c.after, c.before), n = ref.t.length, slack = 1e-9 * Math.max(1e-9, Math.abs(sig.t.at(-1)));
    if (!n || !sig.t.length) return fail('emptyReference', { reference: c.reference });
    if (ref.t[0] < sig.t[0] - slack || ref.t[n - 1] > sig.t.at(-1) + slack) return fail('notCovered', { signal: c.signal, reference: c.reference, from: fmtNumber(ref.t[0]), to: fmtNumber(ref.t[n - 1]) });
    const measured = new Float64Array(n); let k = 0, worst = 0, sum = 0, at = ref.t[0], top = 0;
    for (let i = 0; i < n; i++) {
      const v = valueAt(sig, ref.t[i], k), e = Math.abs(v.y - ref.y[i]); k = v.k; measured[i] = v.y; sum += e * e; top = Math.max(top, Math.abs(ref.y[i]));
      if (!(e <= worst)) { worst = e; at = ref.t[i]; }
    }
    const limit = (c.abs ?? 0) + (c.rel ?? (c.abs === undefined ? DEFAULT_TOL : 0)) * top;
    return { ...base, passed: worst <= limit, measured: worst, limit: { ...limitOf(c), max: limit }, reference: String(c.reference), at, rmse: Math.sqrt(sum / n), points: n, curve: { t: Float64Array.from(ref.t), reference: Float64Array.from(ref.y), measured } };
  }
  const after = c.type === 'settle' ? undefined : c.after;
  const before = c.type === 'settle' || c.type === 'overshoot' ? undefined : c.before;
  const w = windowOf(sig, after, before);
  if (!w.y.length) return fail('empty', { signal: c.signal });
  const finite = w.y.every(Number.isFinite);
  switch (c.type) {
    case 'steady': case 'peak': {
      const [lo, hi] = extremes(w.y);
      return { ...base, passed: finite && bounded(lo, c.min, undefined) && bounded(hi, undefined, c.max), measured: [lo, hi], limit: limitOf(c) };
    }
    case 'rms': case 'mean': {
      const span = w.t.at(-1) - w.t[0];
      const v = span > 0 ? (c.type === 'mean' ? integrate(w.t, w.y, sig.held, (x) => x) / span : Math.sqrt(integrate(w.t, w.y, sig.held, (x) => x * x) / span))
        : (c.type === 'mean' ? w.y[0] : Math.abs(w.y[0]));
      const passed = Number.isFinite(v) && (c.target !== undefined
        ? Math.abs(v - c.target) <= (c.tol ?? DEFAULT_TOL) * Math.abs(c.target) && bounded(v, c.min, c.max)
        : bounded(v, c.min, c.max));
      return { ...base, passed, measured: v, limit: limitOf(c) };
    }
    case 'settle': {
      // the reference: `target` when given, else the last sample (which is then always in the band)
      const ref = c.target ?? w.y.at(-1), band = (c.within ?? 0.02) * (ref !== 0 ? Math.abs(ref) : 1);
      let k = w.y.length;
      while (k > 0 && Math.abs(w.y[k - 1] - ref) <= band) k--;
      // k = the first sample of the last stretch inside the band; none when the last sample is outside (it does not settle there)
      const ts = finite && k < w.y.length ? w.t[k] : NaN;
      const passed = Number.isFinite(ts) && (c.before === undefined || ts <= c.before);
      return { ...base, passed, measured: ts, limit: limitOf(c), reference: ref, band };   // band: the half-width used, in the signal's unit
    }
    case 'overshoot': {
      const y0 = w.y[0], yf = w.y.at(-1), step = yf - y0;
      const [lo, hi] = extremes(w.y), beyond = step >= 0 ? hi - yf : yf - lo;
      const os = step !== 0 ? Math.max(0, beyond) / Math.abs(step) : beyond > 0 ? Infinity : 0;
      return { ...base, passed: finite && bounded(os, undefined, c.max), measured: os, limit: limitOf(c) };
    }
    default: return fail('unknown', { type: c.type });
  }
}
/** The limit a check compares with, as given: only the bounds it has. */
function limitOf(c) {
  const out = {};
  for (const k of ['min', 'max', 'before', 'target', 'tol', 'within']) if (c[k] !== undefined) out[k] = c[k];
  if (c.type === 'settle') { delete out.min; delete out.max; delete out.tol; if (out.within === undefined) out.within = 0.02; }
  else if (c.target !== undefined && out.tol === undefined) out.tol = DEFAULT_TOL;
  return out;
}

/** One line for a result, as the page, Scripts and the command line print it: ✓ or ✗, the name, the label, what was measured and the limit. */
export function formatCheck(r, lang = 'en') {
  const head = `${r.passed ? '✓' : '✗'} ${r.name}${r.label ? ` ${r.label}` : ''}`;
  if (r.reason) return `${head}: ${say(lang, r.reason, { ...r.reasonParams, signal: r.reasonParams?.signal ?? r.signal })}`;
  const n = fmtNumber, L = r.limit ?? {};
  let measured;
  if (r.type === 'expect') measured = say(lang, r.measured ? 'expectTrue' : 'expectFalse');
  else if (r.type === 'steady' || r.type === 'peak') measured = say(lang, 'range', { signal: r.signal, lo: n(r.measured[0]), hi: n(r.measured[1]) });
  else if (r.type === 'settle') measured = Number.isFinite(r.measured) ? say(lang, 'settle', { signal: r.signal, value: n(r.measured) }) : say(lang, 'settleNever', { signal: r.signal });
  else if (r.type === 'match') measured = say(lang, 'match', { signal: r.signal, reference: r.reference, value: n(r.measured), at: n(r.at), n: r.points });
  else if (r.type === 'overshoot') measured = say(lang, 'overshoot', { signal: r.signal, value: n(r.measured) });
  else measured = say(lang, 'value', { type: r.type, signal: r.signal, value: n(r.measured) });
  let limit = '';
  if (r.type === 'settle') {
    // a target of 0 makes within an absolute half-width (a percentage of 0 would be no band at all): say so
    limit = [L.target === undefined ? '' : L.target === 0 ? say(lang, 'bandAbs', { within: n(L.within) }) : say(lang, 'band', { within: `${n(L.within * 100)}%`, target: n(L.target) }),
      L.before !== undefined ? say(lang, 'limitBefore', { before: n(L.before) }) : ''].filter(Boolean).join(', ');
  }
  else if (L.target !== undefined) limit = say(lang, 'limitTarget', { target: n(L.target), tol: `${n(L.tol * 100)}%` });
  else if (L.min !== undefined && L.max !== undefined) limit = say(lang, 'limitRange', { min: n(L.min), max: n(L.max) });
  else if (L.max !== undefined) limit = say(lang, 'limitMax', { max: n(L.max) });
  else if (L.min !== undefined) limit = say(lang, 'limitMin', { min: n(L.min) });
  return `${head}: ${measured}${limit ? ` (${limit})` : ''}`;
}
