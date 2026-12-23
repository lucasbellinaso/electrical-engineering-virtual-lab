// Formatted text as lines of units, for editing directly on the slide. A unit is one UTF-16 character or one whole node
// (equation, code or line break), with the marks over it. The nodes of the native format are built from the units, so the
// same text always gives the same markup, whatever the browser did while typing.
import {
  inlineToMarkdown, isLectureInline, isLectureList, isLectureTextBox, LECTURE_INLINE_CONTAINERS, LECTURE_LIST_LEVELS, lectureLiteral, markdownToInline,
} from './text.js';

const ORDER = ['strong', 'em', 'u', 's', 'sub', 'sup'];
const LINK = 'a:';
const node = (tag, children, attrs = {}) => ({ tag, attrs, children });
export const isLectureBreak = unit => unit?.node?.tag === 'br';
const isBlank = unit => unit.node ? isLectureBreak(unit) : !unit.raw && /\s/.test(unit.text);
export const lectureUnits = (text, marks = [], extra = {}) => Array.from({ length: text.length }, (_, at) => ({ text: text[at], marks, ...extra }));

/** Units of the inline children of a paragraph, item or cell. */
export function unitsOfInline(children, marks = []) {
  return children.flatMap(child => {
    // A line break in the HTML source of a paragraph is only a space.
    if (typeof child === 'string') return lectureUnits(child.replace(/\s*[\r\n]\s*/g, ' '), marks);
    if (child.tag === 'br' || child.tag === 'code') return [{ node: child, marks }];
    const mark = child.tag === 'a' ? LINK + child.attrs.href : child.tag;
    return unitsOfInline(child.children, marks.includes(mark) ? marks : [...marks, mark]);
  });
}

/** Equations and code opened as text (`raw`) become nodes again. Returns new units and the new place of `offsets`. */
export function closeRawUnits(units, offsets = []) {
  const result = [];
  const moved = [...offsets];
  for (let at = 0; at < units.length;) {
    let end = at + 1;
    if (units[at].raw) while (units[end]?.raw === units[at].raw) end++;
    const part = units.slice(at, end);
    const next = units[at].raw
      ? unitsOfInline(markdownToInline(part.map(({ text }) => text).join('')), units[at].marks) : part;
    offsets.forEach((offset, index) => {
      if (offset > at && offset <= end) moved[index] = result.length + (offset === end ? next.length : Math.min(offset - at, next.length));
    });
    result.push(...next);
    at = end;
  }
  return { units: result, offsets: moved };
}

/** Marks do not start or end in a space, as `*word *` would not be a mark in the side panel. */
function build(units, applied) {
  const result = [];
  const extent = (at, mark) => {
    let end = at;
    while (units[end]?.marks.includes(mark)) end++;
    return end;
  };
  for (let at = 0; at < units.length;) {
    const unit = units[at];
    const open = unit.marks.filter(mark => !applied.includes(mark) && (mark.startsWith(LINK) || !isBlank(unit)));
    if (!open.length) {
      if (unit.node) result.push(structuredClone(unit.node));
      else if (typeof result.at(-1) === 'string') result.push(result.pop() + unit.text);
      else result.push(unit.text);
      at++;
      continue;
    }
    // The longest mark goes outside, but a link is never cut in two by the others.
    const link = open.find(mark => mark.startsWith(LINK));
    let best = null;
    let end = at;
    for (const mark of [...(link ? [link] : []), ...ORDER.filter(item => open.includes(item))]) {
      let reach = extent(at, mark);
      for (let before = -1; mark !== link && before !== reach && reach > at;) {
        before = reach;
        const across = units[reach - 1].marks.find(item => item.startsWith(LINK) && !applied.includes(item));
        if (across && units[reach]?.marks.includes(across)) while (reach > at && units[reach - 1].marks.includes(across)) reach--;
        while (reach > at && isBlank(units[reach - 1])) reach--;
      }
      if (reach > end) { best = mark; end = reach; }
    }
    const inside = build(units.slice(at, end), [...applied, best]);
    result.push(best === link ? node('a', inside, { href: link.slice(LINK.length) }) : node(best, inside));
    at = end;
  }
  return result;
}

export const inlineOfUnits = units => build(closeRawUnits(units).units, []);

/**
 * Lines of a text box or of a single text (cell, caption or label). In a box each block or item is a line, with its `type`:
 * 'p', 'h3', 'ul' or 'ol'. A single text is one line without a type. Returns null when the content has other structures.
 */
export function richLinesOf(content) {
  if (!isLectureTextBox(content)) {
    if (!LECTURE_INLINE_CONTAINERS.has(content.tag) || !isLectureInline(content.children)) return null;
    return [{ depth: 0, type: null, units: unitsOfInline(content.children) }];
  }
  const lines = [];
  // Two numbered lists in a row count from 1 twice, which the lines cannot say.
  const read = (blocks, depth) => blocks.every((block, index) => {
    if (typeof block === 'string' || (block.tag === 'ol' && blocks[index - 1]?.tag === 'ol')) return false;
    if (!isLectureList(block.tag)) {
      if (depth || !isLectureInline(block.children)) return false;
      lines.push({ depth, type: block.tag, units: unitsOfInline(block.children) });
      return true;
    }
    return block.children.every(item => {
      let split = item.children.findIndex(child => typeof child !== 'string' && isLectureList(child.tag));
      if (split === -1) split = item.children.length;
      const text = item.children.slice(0, split);
      if (!isLectureInline(text)) return false;
      lines.push({ depth, type: block.tag, units: unitsOfInline(text) });
      return read(item.children.slice(split), depth + 1);
    });
  });
  return read(content.children, 0) && lines.length ? lines : null;
}

/** Writes the lines in the node they came from. */
export function setRichLines(content, lines) {
  if (!lines[0].type) {
    content.children = inlineOfUnits(lines[0].units);
    return;
  }
  const blocks = [];
  // Lists open at each level, with their last item.
  let stack = [];
  for (const { depth, type, units } of level(lines)) {
    if (!isLectureList(type)) {
      blocks.push(node(type, inlineOfUnits(units)));
      stack = [];
      continue;
    }
    stack.length = Math.min(stack.length, depth + 1);
    if (stack[depth]?.list.tag !== type) {
      const list = node(type, []);
      (depth ? stack[depth - 1].item.children : blocks).push(list);
      stack[depth] = { list };
    }
    const item = node('li', inlineOfUnits(units));
    stack[depth].list.children.push(item);
    stack[depth].item = item;
  }
  content.children = blocks;
}

// Editing. A state is { lines, start, end }, with start and end as { line, offset } in order. Each action returns another state.
export const richPointOrder = (a, b) => a.line - b.line || a.offset - b.offset;
const caret = (lines, point) => ({ lines, start: point, end: point });
const isEmpty = ({ start, end }) => richPointOrder(start, end) === 0;
const withUnits = (state, change) => state.lines.map((line, index) => {
  if (index < state.start.line || index > state.end.line) return line;
  const from = index === state.start.line ? state.start.offset : 0;
  const to = index === state.end.line ? state.end.offset : line.units.length;
  return { ...line, units: line.units.map((unit, at) => at >= from && at < to ? change(unit) : unit) };
});
const selected = state => {
  const found = [];
  withUnits(state, unit => { found.push(unit); return unit; });
  return found;
};

const isItem = line => isLectureList(line.type);
/** The lines of the selection. A selection that ends at the start of a line does not take it. */
function chosenLines({ start, end }) {
  return [start.line, end.line > start.line && end.offset === 0 ? end.line - 1 : end.line];
}

/**
 * An item is at most one level below the one above it, and the items of the same level stay together. A paragraph
 * closes the lists: the next item starts again at the first level.
 */
function level(lines) {
  const open = [];
  return lines.map(line => {
    if (!isItem(line)) { open.length = 0; return line.depth ? { ...line, depth: 0 } : line; }
    while (open.length && open.at(-1) >= line.depth) open.pop();
    const depth = open.length;
    open.push(line.depth);
    return depth === line.depth ? line : { ...line, depth };
  });
}

/** Marks for the text typed at the caret, or present in the whole selection. Spaces do not count. */
export function richMarksAt(state) {
  if (isEmpty(state)) {
    const { units } = state.lines[state.start.line];
    const { offset } = state.start;
    const before = units[offset - 1];
    const unit = before && !isLectureBreak(before) ? before : units[offset];
    // Text typed at the edge of a link stays out of it.
    return (unit?.marks ?? []).filter(mark => !mark.startsWith(LINK) || (offset && units[offset]?.marks.includes(mark)));
  }
  const units = selected(state);
  const words = units.filter(unit => !unit.node && !isBlank(unit));
  const counted = words.length ? words : units;
  // A selection of only the break between two items has no text.
  if (!counted.length) return [];
  return counted[0].marks.filter(mark => counted.every(unit => unit.marks.includes(mark)));
}

export function toggleRichMark(state, mark) {
  const remove = richMarksAt(state).includes(mark);
  // An index is not a power at the same time.
  const other = { sub: 'sup', sup: 'sub' }[mark];
  return {
    ...state,
    lines: withUnits(state, unit => {
      const marks = unit.marks.filter(item => item !== mark && item !== other);
      return { ...unit, marks: remove ? unit.marks.filter(item => item !== mark) : [...marks, mark] };
    }),
  };
}

export function deleteRichRange({ lines, start, end }) {
  const first = lines[start.line];
  const units = [...first.units.slice(0, start.offset), ...lines[end.line].units.slice(end.offset)];
  return caret(level([...lines.slice(0, start.line), { ...first, units }, ...lines.slice(end.line + 1)]), start);
}

export function insertRichUnits(state, units) {
  const { lines, start } = isEmpty(state) ? state : deleteRichRange(state);
  const line = lines[start.line];
  const next = { ...line, units: [...line.units.slice(0, start.offset), ...units, ...line.units.slice(start.offset)] };
  return caret(lines.with(start.line, next), { line: start.line, offset: start.offset + units.length });
}

export const insertRichBreak = state => insertRichUnits(state, [{ node: node('br', []), marks: [] }]);

/** Enter: another line of the same type. An empty item goes one level up and then leaves the list. A single text only has line breaks. */
export function splitRichLine(state) {
  const base = isEmpty(state) ? state : deleteRichRange(state);
  const { lines, start } = base;
  const line = lines[start.line];
  if (!line.type) return insertRichBreak(base);
  if (isItem(line) && !line.units.length) return line.depth ? indentRichLines(base, -1) : setRichType(base, 'p');
  const rest = line.units.slice(start.offset);
  // After a subheading comes ordinary text.
  const type = line.type === 'h3' && !rest.length ? 'p' : line.type;
  return caret([...lines.slice(0, start.line), { ...line, units: line.units.slice(0, start.offset) },
    { ...line, type, units: rest }, ...lines.slice(start.line + 1)], { line: start.line + 1, offset: 0 });
}

/** Text without format. A new line of the text is a new line of the box. */
export function insertRichText(state, text, marks = [], extra = {}) {
  const parts = text.replace(/\r\n?|[\u2028\u2029]/g, '\n').replace(/\t/g, ' ').replace(/[\0-\x09\x0b-\x1f\x7f]/g, '').split('\n');
  if (parts.length > 1 && !parts.at(-1)) parts.pop();
  return parts.reduce((current, part, index) => {
    const line = current.lines[current.start.line];
    // An empty line of the text does not leave an empty item.
    const next = index && !(isItem(line) && !line.units.length) ? splitRichLine(current) : current;
    return insertRichUnits(next, lectureUnits(part, marks, extra));
  }, state);
}

/** Changes the level of the chosen items. */
export function indentRichLines(state, step) {
  const [first, last] = chosenLines(state);
  const lines = [...state.lines];
  for (let index = first; index <= last; index++) {
    const line = lines[index];
    if (!isItem(line)) continue;
    const above = index && isItem(lines[index - 1]) ? lines[index - 1].depth : -1;
    const depth = Math.max(0, Math.min(line.depth + step, step > 0 ? above + 1 : line.depth, LECTURE_LIST_LEVELS - 1));
    if (depth === line.depth) continue;
    // The item follows the type of the list that it joins.
    let at = index - 1;
    while (at >= 0 && isItem(lines[at]) && lines[at].depth > depth) at--;
    lines[index] = { ...line, depth, type: at >= 0 && isItem(lines[at]) && lines[at].depth === depth ? lines[at].type : line.type };
  }
  return { ...state, lines: level(lines) };
}

/** Gives the chosen lines a type: 'p', 'h3', 'ul' or 'ol'. */
export function setRichType(state, type) {
  const [first, last] = chosenLines(state);
  return { ...state, lines: level(state.lines.map((line, index) => index >= first && index <= last ? { ...line, type } : line)) };
}

/** Type of the chosen lines, or null when they are different or the text is not in a box. */
export function richTypeAt(state) {
  const [first, last] = chosenLines(state);
  const { type } = state.lines[first];
  return state.lines.slice(first, last + 1).every(line => line.type === type) ? type : null;
}

/** Button of a list: turns the chosen lines into items, or items of that type into paragraphs. */
export const toggleRichList = (state, type) => setRichType(state, richTypeAt(state) === type ? 'p' : type);

/** "- " or "1. " just typed at the start of a paragraph starts a list. Returns null in any other case. */
export function startTypedList(state) {
  const { line, offset } = state.start;
  const { type, units } = state.lines[line];
  if (type !== 'p' || !isEmpty(state) || offset < 2 || offset > 3 || units.slice(0, offset).some(unit => unit.node)) return null;
  const found = /^(?:([-*•])|1[.)])[ \u00a0]$/.exec(units.slice(0, offset).map(({ text }) => text).join(''));
  return found ? setRichType(deleteRichRange({ ...state, start: { line, offset: 0 } }), found[1] ? 'ul' : 'ol') : null;
}

/** Backspace (-1) and Delete (1) beside a node or at the edge of a line. Returns null for ordinary text. */
export function deleteRichEdge(state, direction) {
  if (!isEmpty(state)) return deleteRichRange(state);
  const { lines, start } = state;
  const line = lines[start.line];
  if (direction < 0 && start.offset === 0) {
    // The marker goes first. Then the line joins the one above.
    if (isItem(line)) return setRichType(state, 'p');
    if (!start.line) return state;
    const above = lines[start.line - 1];
    if (!isItem(above) && !above.units.length) return caret(lines.toSpliced(start.line - 1, 1), { line: start.line - 1, offset: 0 });
    return deleteRichRange({ lines, start: { line: start.line - 1, offset: lines[start.line - 1].units.length }, end: start });
  }
  if (direction > 0 && start.offset === line.units.length) {
    if (start.line === lines.length - 1) return state;
    if (line.type && !isItem(line) && !line.units.length) return caret(level(lines.toSpliced(start.line, 1)), start);
    return deleteRichRange({ lines, start, end: { line: start.line + 1, offset: 0 } });
  }
  const at = direction < 0 ? start.offset - 1 : start.offset;
  if (!line.units[at].node) return null;
  return deleteRichRange({ lines, start: { line: start.line, offset: at }, end: { line: start.line, offset: at + 1 } });
}

/** `$x$` and `` `x` `` just typed before the caret become an equation or code. Returns null when there is none. */
export function closeTypedLiteral(state) {
  if (!isEmpty(state)) return null;
  const { line, offset } = state.start;
  const { units } = state.lines[line];
  let from = offset;
  while (from > 0 && !units[from - 1].node && !units[from - 1].raw) from--;
  const text = units.slice(from, offset).map(unit => unit.text).join('');
  for (let at = 0; at < text.length; at++) {
    // The dollar of a price, as in R$5, does not open an equation.
    if (!/[$`]/.test(text[at]) || /[\p{L}\p{N}$`\\]/u.test(text[at - 1] ?? '')) continue;
    const found = lectureLiteral(text, at);
    if (found?.end !== text.length) continue;
    const start = { line, offset: from + at };
    return insertRichUnits({ ...state, start }, [{ node: found.node, marks: units[from + at].marks }]);
  }
  return null;
}

let serial = 0;
/** Opens the equation or code at `point` as text with its signs. Returns null when there is nothing to open. */
export function openRichNode({ lines }, { line, offset }) {
  const unit = lines[line].units[offset];
  if (unit?.node?.tag !== 'code') return null;
  const source = inlineToMarkdown([unit.node]);
  if (source === null) return null;
  const signs = /^\$*/.exec(source)[0].length || 1;
  const state = { lines, start: { line, offset }, end: { line, offset: offset + 1 } };
  const next = insertRichUnits(state, lectureUnits(source, unit.marks, { raw: ++serial }));
  return { ...next, start: { line, offset: offset + signs }, end: { line, offset: offset + source.length - signs } };
}

/** The word around a point, without the spaces beside it. */
export function richWordAt({ lines }, { line, offset }) {
  const { units } = lines[line];
  const isWord = unit => !!unit && !unit.node && /[\p{L}\p{N}\p{M}_\ud800-\udfff]/u.test(unit.text);
  let from = offset;
  let to = offset;
  while (isWord(units[from - 1])) from--;
  while (isWord(units[to])) to++;
  return { lines, start: { line, offset: from }, end: { line, offset: to } };
}

/** Text for the clipboard. Equations and code go with their signs. */
export const richPlainText = state => {
  const text = units => units.map(unit => isLectureBreak(unit) ? '\n' : unit.node ? inlineToMarkdown([unit.node]) ?? unit.node.children.join('') : unit.text).join('');
  return state.lines.slice(state.start.line, state.end.line + 1).map((line, index, all) => text(line.units.slice(
    index ? 0 : state.start.offset, index === all.length - 1 ? state.end.offset : undefined))).join('\n');
};
