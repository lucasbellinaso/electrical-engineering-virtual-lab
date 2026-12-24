/**
 * The condition of a field of the parameter window (`when=method == 'srf'` in a `param`, docs/evlm/README.md): read with the .evlm parser
 * and evaluated with the values in the window. A condition that cannot be read or evaluated shows the field (never hide by doubt).
 * @module fastsim/param-when
 */
import { parseEvlm } from '../evlm/parser.js';
import { conditionHolds, tryEval } from '../evlm/validate.js';
import { valueOfText } from './param-window.js';

const parsed = new Map();
/** Whether a field whose condition is `expr` is shown with `values` ({name: value or field text}); true when it cannot be read. */
export function whenActive(expr, values = {}) {
  if (typeof expr !== 'string' || !expr.trim()) return true;
  if (!parsed.has(expr)) {
    const r = parseEvlm(`w = ${expr}`, { fragment: true, lang: 'en' });
    parsed.set(expr, r.errors.length ? null : r.items?.[0]?.value ?? null);
    if (parsed.size > 500) parsed.delete(parsed.keys().next().value);
  }
  const node = parsed.get(expr);
  if (!node) return true;
  let v;
  try { v = tryEval(node, (name) => (Object.hasOwn(values, name) ? valueOfText(values[name]) : undefined)); } catch { return true; }
  return conditionHolds(v);
}

