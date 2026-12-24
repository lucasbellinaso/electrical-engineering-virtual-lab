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
 * {name: {expr, field}}, the names worked out from others unless `values` holds something other than `field`.
 */
export function whenActive(expr, values = {}, derived = {}) {
  if (typeof expr !== 'string' || !expr.trim()) return true;
  const node = parse(expr), busy = new Set();
  if (!node) return true;
  const lookup = (name) => {
    const d = Object.hasOwn(derived, name) && (!Object.hasOwn(values, name) || String(values[name]) === String(derived[name].field)) ? derived[name] : null;
    if (!d) return Object.hasOwn(values, name) ? valueOfText(values[name]) : undefined;
    const from = busy.has(name) ? null : parse(d.expr);
    if (!from) return undefined;
    busy.add(name);
    try { return from.type === 'string' ? from.value : tryEval(from, lookup); } finally { busy.delete(name); }
  };
  try { return conditionHolds(tryEval(node, lookup)); } catch { return true; }
}
