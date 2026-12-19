// Analysis of a Fast Sim model (docs/FAST-SIM.md section 17): the type (op, dc, ac, tran) and the settings of the DC and AC sweeps.
// It is part of the model (`model.analysis` in the JSON, section `analysis` of the text model) and is the model's default: a caller such as
// a future simulation function of EEVL Scripts passes overrides with `withAnalysisOverrides`. Values are kept as written (numbers, or text
// such as '10k' that the page reads with its engineering parser); names are text. Pure module: no DOM.

export const ANALYSIS_TYPES = Object.freeze(['op', 'dc', 'ac', 'tran']);
export const DEFAULT_ANALYSIS = Object.freeze({
  type: 'tran',
  dc: Object.freeze({param: '', start: 0, stop: 1, points: 11, out: ''}),
  ac: Object.freeze({input: '', amp: 0.01, out: '', fstart: 0.1, fstop: 10, points: 20, settle: 5, measure: 5}),
});
/** Keys whose value is a name or a list of names (always text). */
export const ANALYSIS_TEXT_KEYS = Object.freeze({dc: Object.freeze(['param', 'out']), ac: Object.freeze(['input', 'out'])});

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const plain = (v) => (typeof v === 'number' && Number.isFinite(v)) || typeof v === 'string';
export const defaultAnalysis = () => ({type: DEFAULT_ANALYSIS.type, dc: {...DEFAULT_ANALYSIS.dc}, ac: {...DEFAULT_ANALYSIS.ac}});

/**
 * Checks and completes an analysis object: {ok:true, analysis} (a new object with every key, defaults filled) or {ok:false, message}.
 * Unknown types, sweeps or keys and values that are neither numbers nor text are refused.
 */
export function checkAnalysis(data) {
  if (data === undefined || data === null) return {ok: true, analysis: defaultAnalysis()};
  if (!isObj(data)) return {ok: false, message: 'analysis'};
  const out = defaultAnalysis();
  for (const [k, v] of Object.entries(data)) {
    if (k === 'type') { if (!ANALYSIS_TYPES.includes(v)) return {ok: false, message: `analysis.type "${v}"`}; out.type = v; continue; }
    if (k !== 'dc' && k !== 'ac') return {ok: false, message: `analysis.${k}`};
    if (!isObj(v)) return {ok: false, message: `analysis.${k}`};
    for (const [key, value] of Object.entries(v)) {
      if (!(key in DEFAULT_ANALYSIS[k])) return {ok: false, message: `analysis.${k}.${key}`};
      if (!plain(value) || (ANALYSIS_TEXT_KEYS[k].includes(key) && typeof value !== 'string')) return {ok: false, message: `analysis.${k}.${key}`};
      out[k][key] = value;
    }
  }
  return {ok: true, analysis: out};
}

/** True when `a` equals the default (nothing to write). */
export function isDefaultAnalysis(a) {
  const r = checkAnalysis(a);
  return r.ok && JSON.stringify(r.analysis) === JSON.stringify(defaultAnalysis());
}

/**
 * The model's analysis with overrides applied: `overrides` = {type?, dc?: {...}, ac?: {...}} (only the keys given change).
 * Returns {ok:true, analysis} or {ok:false, message}; the model's own analysis is not changed.
 */
export function withAnalysisOverrides(base, overrides = {}) {
  const b = checkAnalysis(base);
  if (!b.ok) return b;
  if (!isObj(overrides)) return {ok: false, message: 'analysis overrides'};
  const merged = {type: overrides.type ?? b.analysis.type, dc: {...b.analysis.dc, ...(overrides.dc ?? {})}, ac: {...b.analysis.ac, ...(overrides.ac ?? {})}};
  for (const k of Object.keys(overrides)) if (!['type', 'dc', 'ac'].includes(k)) return {ok: false, message: `analysis.${k}`};
  return checkAnalysis(merged);
}
