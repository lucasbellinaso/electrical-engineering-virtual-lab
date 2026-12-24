/**
 * The parameter window of a block (docs/evlm/README.md, `parameters`; docs/evlm/PLANO.md, step 7): the fields of a submodel instance come
 * from the `param(...)` of the submodel, and the control from its value.
 *
 *   paramControl(p)          -> the inspector schema of one parameter ({value, unit, description, min, max, choices, group, when} of the model)
 *   orderByGroup(names, ps)  -> the names with the parameters without a group first, then each group together, in the order they appear
 *   (param-when.js: whenActive(expr, values), whether a field with a condition is shown; kept apart so the runner does not load the parser)
 *   valueOfText(text)        -> the value a field's text stands for, for a condition: 'srf' -> srf, true -> true, 2.5 -> 2.5
 *
 * | value                       | control                                                     |
 * | true or false               | checkbox                                                    |
 * | text with choices           | list of the choices (the value is kept in quotes, 'srf')    |
 * | inherit or continuous       | text field (a period: the word or a number)                 |
 * | number, matrix, expression  | text field with the unit, and min / max checked when a number is written |
 * Pure, no DOM.
 * @module fastsim/param-window
 */

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** A text as an .evlm (and EEVL Scripts) expression: in quotes, a quote doubled. */
export const quote = (s) => `'${String(s).replace(/'/g, "''")}'`;
export const unquote = (s) => { const m = /^\s*'((?:[^']|'')*)'\s*$/s.exec(String(s)); return m ? m[1].replace(/''/g, "'") : null; };
/** The text of a value in a field, as submodel.js fmtValue writes it (the run compares an instance's text with it to tell an override). */
function fieldText(v) {
  if (Array.isArray(v)) return '[' + v.map((r) => (Array.isArray(r) ? r.join(' ') : r)).join('; ') + ']';
  return String(v ?? '');
}
const textOf = (d) => (typeof d === 'string' ? d : isObj(d) ? d.en ?? Object.values(d)[0] ?? '' : '');

/** The name of an option: a text, or {'pt-BR', en, es} for the inspector to choose from; null when there is none. */
const labelOf = (t) => (typeof t === 'string' ? t.trim() || null : isObj(t) && Object.values(t).some((x) => typeof x === 'string' && x.trim()) ? t : null);
/** The inspector schema of one parameter of a model (`p` is {value, ...} or the bare value). */
export function paramControl(p) {
  const e = isObj(p) ? p : { value: p };
  const label = textOf(e.description);
  const extra = { ...(label ? { label } : {}), ...(typeof e.group === 'string' && e.group ? { group: e.group } : {}), ...(typeof e.when === 'string' && e.when ? { whenExpr: e.when } : {}) };
  if (typeof e.value === 'boolean') return { type: 'boolean', default: e.value, ...extra };
  if (Array.isArray(e.choices) && e.choices.length) {
    const options = [...new Set(e.choices.map(String))].map(quote), now = unquote(e.value) ?? String(e.value);
    return { type: 'enum', options, optionLabels: Object.fromEntries(options.map((o) => [o, labelOf(e.labels?.[unquote(o)]) ?? unquote(o)])), default: options.includes(quote(now)) ? quote(now) : options[0], ...extra };
  }
  const range = { ...(typeof e.min === 'number' && Number.isFinite(e.min) ? { min: e.min } : {}), ...(typeof e.max === 'number' && Number.isFinite(e.max) ? { max: e.max } : {}) };
  return { type: 'string', default: fieldText(e.value), ...(typeof e.unit === 'string' && e.unit ? { unit: e.unit } : {}), ...(Object.keys(range).length ? { range } : {}), ...extra };
}

/** Parameters without a group first, then each group together, in the order their first parameter appears (the window draws one title per group). */
export function orderByGroup(names, specs) {
  const groups = [];
  for (const n of names) { const g = specs[n]?.group ?? ''; if (!groups.includes(g)) groups.push(g); }
  groups.sort((a, b) => (a === '' ? -1 : b === '' ? 1 : 0));
  return groups.flatMap((g) => names.filter((n) => (specs[n]?.group ?? '') === g));
}

/** The value a field's text stands for, for a condition: a text in quotes, true/false, a number; anything else is unknown (undefined). */
export function valueOfText(v) {
  if (typeof v === 'boolean' || typeof v === 'number') return v;
  const s = String(v ?? '').trim(), q = unquote(s);
  if (q !== null) return q;
  if (s === 'true' || s === 'false') return s === 'true';
  if (/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(s)) return Number(s);
  return undefined;
}

/** When a field has a range and its text is a plain number outside it: {key, params} of the inspector's message; else null. */
export function rangeError(range, text) {
  if (!range) return null;
  const v = valueOfText(text);
  if (typeof v !== 'number') return null;
  if (range.min !== undefined && v < range.min) return { key: 'inspector.belowMin', params: { min: String(range.min) } };
  if (range.max !== undefined && v > range.max) return { key: 'inspector.aboveMax', params: { max: String(range.max) } };
  return null;
}
