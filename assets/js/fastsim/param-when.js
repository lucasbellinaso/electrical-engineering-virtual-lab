/**
 * The condition of a field of the parameter window (`when=method == 'srf'` in a `param`, docs/evlm/README.md): read with the .evlm parser
 * and evaluated with the values in the window. A condition that cannot be read or evaluated shows the field (never hide by doubt).
 * @module fastsim/param-when
 */
import { parseEvlm } from '../evlm/parser.js';
import { conditionHolds, tryEval } from '../evlm/validate.js';
import { valueOfText } from './param-window.js';

const parsed = new Map();
function parse(expr) {
  if (!parsed.has(expr)) {
    const r = parseEvlm(`w = ${expr}`, { fragment: true, lang: 'en' });
    parsed.set(expr, r.errors.length ? null : r.items?.[0]?.value ?? null);
    if (parsed.size > 500) parsed.delete(parsed.keys().next().value);
  }
  return parsed.get(expr);
}
/**
 * Whether a field or port whose condition is `expr` is shown with `values` ({name: value or field text}); true when it cannot be read. `derived`:
 * {name: {expr, field}}, the names worked out from others (`on = param(a)`). A field that still holds `field` may be the default, that follows `a`, or
 * the same value given on purpose: nothing in it says which, so the condition is false only when it is false both ways (a port with a wire is never
 * taken out by doubt; the run reads the text, where the difference is written).
 */
export function whenActive(expr, values = {}, derived = {}) {
  if (typeof expr !== 'string' || !expr.trim()) return true;
  const node = parse(expr);
  if (!node) return true;
  const own = (o, k) => Object.hasOwn(o, k);
  const any = (follows) => {   // follows: name -> whether that field is read as the default
    let doubt = null;
    const busy = new Set(), lookup = (name) => {
      const d = own(derived, name) ? derived[name] : null, field = own(values, name);
      if (d && field && String(values[name]) === String(d.field) && !follows.has(name)) { doubt = name; return undefined; }
      if (!d || (field && follows.get(name) !== true)) return field ? valueOfText(values[name]) : undefined;
      const from = busy.has(name) ? null : parse(d.expr);
      if (!from) return undefined;
      busy.add(name);
      try { return from.type === 'string' ? from.value : tryEval(from, lookup); } finally { busy.delete(name); }
    };
    let value;
    try { value = tryEval(node, lookup); } catch { return true; }
    if (doubt === null) return conditionHolds(value);
    return follows.size >= 6 || [true, false].some((x) => any(new Map(follows).set(doubt, x)));
  };
  return any(new Map());
}
