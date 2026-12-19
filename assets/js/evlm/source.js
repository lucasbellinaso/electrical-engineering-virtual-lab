/**
 * Edits on the text of an .evlm file by the exact characters of its syntax tree (docs/evlm/README.md, "Texto e editor").
 * The file is the document: the editor changes only the characters of the statement or argument it edits and keeps every other
 * character, comments and blank lines included. Every node of the tree has `span: [start, end]` in the original text (parser.js);
 * the IR points back to them (`source.span`, expand.js). Pure module, no DOM.
 * @module evlm/source
 */

/** Text of a node: the characters it was written with. */
export function sourceText(text, node) {
  return node?.span ? text.slice(node.span[0], node.span[1]) : '';
}

/**
 * Whole lines of a span: from the start of its first line to the end of its last line, line break included, when the span is alone on
 * those lines (indentation before it, a comment or blanks after it). Used to remove a statement without leaving an empty line behind.
 * Returns null when other code shares those lines.
 */
export function lineRange(text, span) {
  let a = span[0], b = span[1];
  while (a > 0 && (text[a - 1] === ' ' || text[a - 1] === '\t')) a--;
  if (a > 0 && text[a - 1] !== '\n' && text[a - 1] !== '\r') return null;
  const rest = /^[ \t]*(%[^\r\n]*)?(\r\n|\r|\n|$)/.exec(text.slice(b));
  if (!rest) return null;
  b += rest[0].length;
  return [a, b];
}

/** Indentation of the line that holds an offset. */
export function indentAt(text, offset) {
  let a = offset;
  while (a > 0 && text[a - 1] !== '\n' && text[a - 1] !== '\r') a--;
  return /^[ \t]*/.exec(text.slice(a))[0];
}

/** Line break used by the file (\r\n, \r or \n), so new lines match the rest. */
export function lineBreakOf(text) {
  return /\r\n|\r|\n/.exec(text)?.[0] ?? '\n';
}

/**
 * Applies edits `[{span: [start, end], text}]` to the original text. Spans are offsets in the original text; they may not overlap
 * (an insertion, start === end, may touch another edit). Edits are applied from the end, so their offsets stay valid.
 */
export function applyEdits(text, edits) {
  const list = [...edits].sort((x, y) => y.span[0] - x.span[0] || y.span[1] - x.span[1]);
  let out = String(text), floor = Infinity;
  for (const e of list) {
    const [a, b] = e.span;
    if (!(Number.isInteger(a) && Number.isInteger(b) && a >= 0 && a <= b && b <= text.length)) throw new RangeError(`bad span [${a}, ${b}]`);
    if (b > floor) throw new RangeError(`overlapping edits at [${a}, ${b}]`);
    out = out.slice(0, a) + e.text + out.slice(b);
    floor = a;
  }
  return out;
}

/** The named argument `name=` of a call node, or null. */
export function argumentOf(call, name) {
  return call?.kwargs?.find((k) => k.name === name) ?? null;
}
