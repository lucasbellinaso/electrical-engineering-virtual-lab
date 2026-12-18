// Origin of a parameter value written by name (`Vdc`, `Rl/2`): shared by the inspector of every editor app (Fast Sim, EEVL Spice).
// Pure functions, no DOM. The app supplies `resolve(name)`: where the name is defined and its value; this module reads the text of
// the field, finds the names in it and builds the line "Vdc → 48 V" with a "go to definition" action for each name.

/** Names read in the text of a field, in order, without repeats. Numbers (`1e3`, `10u`) and function names (`sin(`) are not names. */
export function referencedNames(raw) {
  const out = [], re = /(\.?\d[\w.]*)|([A-Za-z_]\w*)(\s*\()?/g;
  const text = String(raw ?? '').replace(/%.*$/gm, '');
  let m;
  while ((m = re.exec(text))) { if (m[2] && !m[3] && !out.includes(m[2])) out.push(m[2]); }
  return out;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Where `name` is first assigned in a script (`name = ...`, `[a, name] = ...`, `name(2) = ...`): {from, to, line} (offsets of the name; line from 1)
 * or null. Comments (`%` / `#`) and text after `==` are not definitions.
 */
export function findDefinition(script, name) {
  if (!name || typeof script !== 'string') return null;
  const n = escapeRe(name), direct = new RegExp(`(^|[\\s;,])(${n})(\\s*\\([^)]*\\))?\\s*=(?!=)`), multi = new RegExp(`\\[[^\\]=]*(?<![\\w.])(${n})(?![\\w.])[^\\]=]*\\]\\s*=(?!=)`);
  let offset = 0, lineNo = 0;
  for (const line of script.split('\n')) {
    lineNo++;
    const code = line.replace(/[%#].*$/, ''), at = offset;
    offset += line.length + 1;
    const d = direct.exec(code), mm = multi.exec(code);
    const hit = d ? {col: d.index + d[1].length} : mm ? {col: mm.index + mm[0].indexOf(name, mm[0].indexOf('['))} : null;
    if (hit) return {from: at + hit.col, to: at + hit.col + name.length, line: lineNo};
  }
  return null;
}

/** "48 V" / "1.5" / "matrix 2×2": a resolved value as text; `unit` only follows a plain number. */
export function formatResolved(value, unit, format = (v) => String(v)) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value === 'number') return unit ? `${format(value)} ${unit}` : format(value);
  return String(value);
}

/**
 * Items of the line under a field: one per name of `raw` that `resolve` knows.
 * resolve(name) -> {value?, unit?, source, go?} | null. `source` is a short word the app translates ('parameter', 'constant', 'script', ...).
 * Returns [{name, text, source, go?}], text = `name → value` or just `name` when only the place is known (e.g. no run yet).
 */
export function describeOrigin(raw, resolve, {format} = {}) {
  const items = [];
  for (const name of referencedNames(raw)) {
    const r = resolve(name);
    if (!r) continue;
    const v = formatResolved(r.value, r.unit, format);
    items.push({name, text: v ? `${name} → ${v}` : name, source: r.source, ...(r.go ? {go: r.go} : {})});
  }
  return items;
}
