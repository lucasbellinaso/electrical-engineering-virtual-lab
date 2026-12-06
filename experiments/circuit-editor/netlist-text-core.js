// Pure helpers of the editable netlist panel (no DOM): layout-comment filtering/merging with line mapping, caret line
// matching across regenerated texts, and diagnostic presentation data. Tested in Node (tests/circuit-editor-netlist-text.test.mjs).

/** `* @pos R1 ...`, `* @wire ...` (any `* @name` structured layout comment). */
export const isLayoutLine = (line) => /^\s*\*\s*@[A-Za-z]+/.test(line);
const isEnd = (line) => /^\s*\.end\s*$/i.test(line);
const norm = (text) => String(text).replace(/\r\n?/g, '\n');

/** splitLayout(text) -> {visible, hidden}: `hidden` are the layout lines in order, `visible` is the text without them. */
export function splitLayout(text) {
  const hidden = [], keep = [];
  for (const l of norm(text).split('\n')) (isLayoutLine(l) ? hidden : keep).push(l);
  return {visible: keep.join('\n'), hidden};
}

/**
 * mergeLayout(visible, hidden) -> {text, insertAt, count}: the hidden layout lines go right before the last `.end` line (or at the
 * end, before a final newline, when there is none). `insertAt` = number of visible lines before the block, `count` = its length;
 * together they map line numbers between the full and the visible text (see visibleLine / fullLine).
 */
export function mergeLayout(visible, hidden) {
  const lines = norm(visible).split('\n');
  if (!hidden.length) return {text: lines.join('\n'), insertAt: lines.length, count: 0};
  let at = -1;
  for (let i = lines.length - 1; i >= 0; i--) if (isEnd(lines[i])) { at = i; break; }
  if (at < 0) at = lines.length && lines[lines.length - 1] === '' ? lines.length - 1 : lines.length;
  lines.splice(at, 0, ...hidden);
  return {text: lines.join('\n'), insertAt: at, count: hidden.length};
}

/** Full-text line (1-based, 0 = none) -> {line, hidden}: visible line number; a hidden layout line maps to the last visible line before it. */
export function visibleLine(full, {insertAt, count}) {
  if (full <= 0) return {line: full, hidden: false};
  if (!count || full <= insertAt) return {line: full, hidden: false};
  if (full <= insertAt + count) return {line: Math.max(1, insertAt), hidden: true};
  return {line: full - count, hidden: false};
}
/** Visible line (1-based) -> full-text line. */
export function fullLine(vis, {insertAt, count}) { return vis <= insertAt || !count ? vis : vis + count; }

/** Key that identifies a line across regenerated texts: the card id, the layout directive + id, or the whole directive/comment. */
export function lineKey(line) {
  const t = line.trim().split(/\s+/);
  if (!t[0]) return '';
  if (t[0] === '*' && /^@/.test(t[1] ?? '')) return `${t[0]} ${t[1].toLowerCase()} ${(t[2] ?? '').toLowerCase()}`;
  if (/^[A-Za-z]/.test(t[0])) return t[0].toLowerCase();
  return line.trim();
}
/** Line (1-based) of `next` that corresponds to line `oldLine` of `old` (same key, nearest to the old index); falls back to the same number, clamped. */
export function matchLine(old, next, oldLine) {
  const o = norm(old).split('\n'), n = norm(next).split('\n');
  const idx = Math.min(Math.max(oldLine, 1), o.length) - 1;
  const key = lineKey(o[idx]);
  let best = -1;
  if (key) n.forEach((l, i) => { if (lineKey(l) === key && (best < 0 || Math.abs(i - idx) < Math.abs(best - idx))) best = i; });
  return (best >= 0 ? best : Math.min(idx, n.length - 1)) + 1;
}

/** Common prefix/suffix of two strings -> minimal replaced range {from, to, insert} turning `a` into `b` (null when equal). */
export function minimalChange(a, b) {
  if (a === b) return null;
  let s = 0; const m = Math.min(a.length, b.length);
  while (s < m && a[s] === b[s]) s++;
  let e = 0;
  while (e < m - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  return {from: s, to: a.length - e, insert: b.slice(s, b.length - e)};
}

/**
 * Presentation data of one parser diagnostic: translation key (`nlErr.<code>`) and parameters taken from the offending line
 * (`name` = first word, `token` = word at the column, `param` = parameter name of `param-*` errors). `map` (from mergeLayout) converts the line to the visible text.
 */
export function describeDiagnostic(d, fullText, map = null) {
  const lines = norm(fullText).split('\n');
  const raw = d.line > 0 ? lines[d.line - 1] ?? '' : '';
  const name = raw.trim().split(/\s+/)[0] ?? '';
  const token = d.column ? (raw.slice(d.column - 1).match(/^[^\s=,()]+/)?.[0] ?? '') : '';
  const v = map ? visibleLine(d.line, map) : {line: d.line, hidden: false};
  return {line: v.line, hiddenLine: v.hidden, code: d.code, key: 'nlErr.' + d.code, params: {name: /^param-/.test(d.code) ? (/^([^:]+):/.exec(d.message)?.[1] ?? name) : name, token: token || name, param: /parameter "([^"]+)"/.exec(d.message)?.[1] ?? '', message: d.message}, severity: d.severity};
}
