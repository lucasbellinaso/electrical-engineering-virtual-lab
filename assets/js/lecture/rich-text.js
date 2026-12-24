// Formatted text as lines of units, for editing directly on the slide. A unit is one UTF-16 character or one whole node
// (equation, code or line break), with the marks over it. The nodes of the native format are built from the units, so the
// same text always gives the same markup, whatever the browser did while typing.
import { LECTURE_FONT_KEYS, readLectureStyle, writeLectureStyle } from './font.js';
import { isLectureReference, lectureReference } from './numbering.js';
import {
  inlineToMarkdown, isLectureBareLink, isLectureInline, isLectureList, isLectureShapeBlocks, isLectureTextBox, LECTURE_INLINE_CONTAINERS, linkLectureAddresses, LECTURE_LIST_LEVELS, lectureLiteral, markdownToInline,
} from './text.js';

const ORDER = ['strong', 'em', 'u', 's', 'sub', 'sup'];
const LINK = 'a:';
/** Marks with a value: "font:georgia", "size:28". They go outside of the others. */
const isFont = (mark, key) => key ? mark.startsWith(`${key}:`) : LECTURE_FONT_KEYS.some(name => mark.startsWith(`${name}:`));
const fontValue = (marks, key) => marks.find(mark => isFont(mark, key))?.slice(key.length + 1);
const withFont = (marks, key, value) => [...marks.filter(mark => !isFont(mark, key)), ...(value ? [`${key}:${value}`] : [])];
const node = (tag, children, attrs = {}) => ({ tag, attrs, children });
export const isLectureBreak = unit => unit?.node?.tag === 'br';
const isBlank = unit => unit.node ? isLectureBreak(unit) : !unit.raw && /\s/.test(unit.text);
export const lectureUnits = (text, marks = [], extra = {}) => Array.from({ length: text.length }, (_, at) => ({ text: text[at], marks, ...extra }));

/** Units of the inline children of a paragraph, item or cell. */
export function unitsOfInline(children, marks = []) {
  return children.flatMap(child => {
    // A line break in the HTML source of a paragraph is only a space.
    if (typeof child === 'string') return lectureUnits(child.replace(/\s*[\r\n]\s*/g, ' '), marks);
    if (child.tag === 'br' || child.tag === 'code' || isLectureReference(child)) return [{ node: child, marks }];
    if (child.tag === 'span') {
      return unitsOfInline(child.children, LECTURE_FONT_KEYS.reduce((list, key) => child.attrs[`data-${key}`] ? withFont(list, key, child.attrs[`data-${key}`]) : list, marks));
    }
    // Read as text, so that the link follows what is typed over the address.
    if (isLectureBareLink(child)) return unitsOfInline(child.children, marks);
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

/** The font and the size of the same text are one element. */
function fontNode(mark, inside) {
  const at = mark.indexOf(':');
  const attrs = { [`data-${mark.slice(0, at)}`]: mark.slice(at + 1) };
  const [only] = inside;
  return inside.length === 1 && only.tag === 'span' ? node('span', only.children, { ...attrs, ...only.attrs }) : node('span', inside, attrs);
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
    for (const mark of [...(link ? [link] : []), ...LECTURE_FONT_KEYS.flatMap(key => open.filter(mark => isFont(mark, key))), ...ORDER.filter(item => open.includes(item))]) {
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
    result.push(best === link ? node('a', inside, { href: link.slice(LINK.length) }) : isFont(best) ? fontNode(best, inside) : node(best, inside));
    at = end;
  }
  return result;
}

export const inlineOfUnits = units => linkLectureAddresses(build(closeRawUnits(units).units, []));

const aligned = ({ align: _, ...line }, align) => align ? { ...line, align } : line;
/**
 * Lines of a text box or of a single text (cell, caption or label). In a box each block or item is a line, with its `type`:
 * 'p', 'h3', 'ul' or 'ol', and its `align`, if any. A single text is one line without a type. Returns null when the content has other structures.
 */
export function richLinesOf(content) {
  if (!isLectureTextBox(content) && !isLectureShapeBlocks(content)) {
    if (!LECTURE_INLINE_CONTAINERS.has(content.tag) || !isLectureInline(content.children)) return null;
    return [{ depth: 0, type: null, units: unitsOfInline(content.children) }];
  }
  const lines = [];
  // Two numbered lists in a row count from 1 twice, which the lines cannot say.
  const read = (blocks, depth, inherited) => blocks.every((block, index) => {
    if (typeof block === 'string' || (block.tag === 'ol' && blocks[index - 1]?.tag === 'ol')) return false;
    if (!isLectureList(block.tag)) {
      if (depth || !isLectureInline(block.children)) return false;
      lines.push(aligned({ depth, type: block.tag, units: unitsOfInline(block.children) }, block.attrs['data-align']));
      return true;
    }
    return block.children.every(item => {
      let split = item.children.findIndex(child => typeof child !== 'string' && isLectureList(child.tag));
      if (split === -1) split = item.children.length;
      const text = item.children.slice(0, split);
      if (!isLectureInline(text)) return false;
      const align = item.attrs['data-align'] ?? inherited;
      lines.push(aligned({ depth, type: block.tag, units: unitsOfInline(text) }, align));
      return read(item.children.slice(split), depth + 1, align);
    });
  });
  return read(content.children, 0) && lines.length ? lines : null;
}

/** Writes the lines in the node they came from. */
export function setRichLines(content, lines) {
  // The text of a shape stays plain, as in files that already exist, until it needs a list, a heading or an alignment.
  const plain = !lines[0].type || (lines.length === 1 && lines[0].type === 'p' && !lines[0].align && Object.hasOwn(content.attrs ?? {}, 'data-shape'));
  if (plain) {
    content.children = inlineOfUnits(lines[0].units);
    return;
  }
  const blocks = [];
  // Lists open at each level, with their last item.
  let stack = [];
  for (const { depth, type, units, align } of level(lines)) {
    if (!isLectureList(type)) {
      blocks.push(node(type, inlineOfUnits(units), align ? { 'data-align': align } : {}));
      stack = [];
      continue;
    }
    stack.length = Math.min(stack.length, depth + 1);
    if (stack[depth]?.list.tag !== type) {
      const list = node(type, []);
      (depth ? stack[depth - 1].item.children : blocks).push(list);
      stack[depth] = { list };
    }
    // An item without alignment would take the one of the item above it.
    const own = align ?? (stack.slice(0, depth).some(({ item }) => item.attrs['data-align']) ? 'left' : null);
    const item = node('li', inlineOfUnits(units), own ? { 'data-align': own } : {});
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

/** Lines copied from another text. The first one joins the line of the caret, unless that line is empty, and the last one takes what follows. */
export function insertRichLines(state, added) {
  const base = isEmpty(state) ? state : deleteRichRange(state);
  const { lines, start } = base;
  const line = lines[start.line];
  if (!line.type) return insertRichUnits(base, added.flatMap(({ units }, index) => index ? [{ node: node('br', []), marks: [] }, ...units] : units));
  if (added.length === 1 && line.units.length) return insertRichUnits(base, added[0].units);
  const [head, tail] = [line.units.slice(0, start.offset), line.units.slice(start.offset)];
  const next = added.map((item, index) => !index && head.length ? { ...line, units: [...head, ...item.units] } : item);
  const offset = next.at(-1).units.length;
  next[next.length - 1] = { ...next.at(-1), units: [...next.at(-1).units, ...tail] };
  return caret(level([...lines.slice(0, start.line), ...next, ...lines.slice(start.line + 1)]), { line: start.line + added.length - 1, offset });
}

/** Font or size of the chosen text: a value, 'theme' for the one of the theme or null for a mixture. */
export function richFontAt(state, key, marks = null) {
  const units = marks || isEmpty(state) ? [{ marks: marks ?? richMarksAt(state) }] : selected(state).filter(unit => !isBlank(unit));
  const values = new Set((units.length ? units : [{ marks: [] }]).map(unit => fontValue(unit.marks, key) ?? state.box?.[key] ?? 'theme'));
  return values.size === 1 ? [...values][0] : null;
}

/** Marks with another font or size, for what is typed next. */
export const fontMarks = withFont;

const everyUnit = (lines, change) => lines.map(line => ({ ...line, units: line.units.map(unit => ({ ...unit, marks: change(unit.marks) })) }));
/**
 * Gives a font or a size to the chosen text; 'theme' takes it away. `state.box` is the style of the whole object or cell: it is
 * used when everything is chosen, so the markers of the lists follow it.
 */
export function setRichFont(state, key, chosen) {
  const value = chosen === 'theme' ? null : chosen;
  const { lines, start, end, box = {} } = state;
  // A highlighter is never of the box: it stays in the parts of the lines.
  if (key === 'highlight') return { ...state, lines: withUnits(state, unit => ({ ...unit, marks: withFont(unit.marks, key, value) })) };
  const whole = start.line === 0 && start.offset === 0 && end.line === lines.length - 1 && end.offset >= lines[end.line].units.length;
  if (whole) return { ...state, box: { ...box, [key]: value }, lines: everyUnit(lines, marks => withFont(marks, key, null)) };
  if (value || !box[key]) return { ...state, lines: withUnits(state, unit => ({ ...unit, marks: withFont(unit.marks, key, value) })) };
  // Out of the font of the object: the rest of the text takes it by itself.
  const spread = { ...state, box: { ...box, [key]: null }, lines: everyUnit(lines, marks => withFont(marks, key, fontValue(marks, key) ?? box[key])) };
  return { ...spread, lines: withUnits(spread, unit => ({ ...unit, marks: withFont(unit.marks, key, null) })) };
}

/** Aligns the chosen lines of a box, or a single text: 'left', 'center', 'right' or 'justify'. */
export function setRichAlign(state, align) {
  if (!state.lines[0].type) return { ...state, box: { ...state.box, align } };
  const [first, last] = chosenLines(state);
  return { ...state, lines: state.lines.map((line, index) => index >= first && index <= last ? aligned(line, align) : line) };
}
/** Alignment of a whole object: of each block of a text box, of each cell of a table or of a single text. Returns false when it has none. */
export function setLectureAlign(content, align) {
  if (isLectureTextBox(content)) {
    const lines = richLinesOf(content);
    if (lines) setRichLines(content, lines.map(line => aligned(line, align)));
    return !!lines;
  }
  if (content.tag === 'table') { for (const cell of cellsOf(content)) writeLectureStyle(cell, { ...readLectureStyle(cell), align }); return true; }
  if (content.tag === 'figure') return content.children.slice(1).every(caption => setLectureAlign(caption, align));
  writeLectureStyle(content, { ...readLectureStyle(content), align });
  return true;
}
const cellsOf = table => table.children.flatMap(({ tag, children }) => tag === 'caption' ? [] : children.flatMap(row => row.children));
/** The alignment written in an object: a value, null for a mixture or undefined when there is none. */
export function lectureAlignOf(content) {
  const parts = isLectureTextBox(content) ? richLinesOf(content) ?? [] : content.tag === 'table' ? cellsOf(content).map(readLectureStyle)
    : (content.tag === 'figure' ? content.children.slice(1) : [content]).map(readLectureStyle);
  const values = new Set(parts.map(({ align }) => align));
  return values.size > 1 ? null : [...values][0];
}

/** The same font or size in all the text of an object, whatever its structure. */
export function setLectureFont(content, key, chosen) {
  const value = chosen === 'theme' ? null : chosen;
  const clear = part => {
    if (typeof part === 'string') return [part];
    const children = part.children.flatMap(clear);
    if (part.tag !== 'span') return [{ ...part, children }];
    const { [`data-${key}`]: _, ...attrs } = part.attrs;
    return Object.keys(attrs).length ? [{ ...part, attrs, children }] : children;
  };
  const join = parts => parts.reduce((list, part) => {
    if (typeof part === 'string' && typeof list.at(-1) === 'string') list.push(list.pop() + part);
    else list.push(typeof part === 'string' ? part : { ...part, children: join(part.children) });
    return list;
  }, []);
  content.children = join(content.children.flatMap(clear));
  writeLectureStyle(content, { ...readLectureStyle(content), [key]: value });
}
/** Font or size of an object: a value, 'theme' or null for a mixture. */
export function lectureFontOf(content, key) {
  const own = content.attrs[`data-${key}`];
  const values = new Set();
  const visit = (part, value) => {
    if (typeof part === 'string') { if (part.trim()) values.add(value); return; }
    if (part.tag === 'code') { values.add(value); return; }
    part.children.forEach(child => visit(child, part.attrs[`data-${key}`] ?? value));
  };
  content.children.forEach(child => visit(child, own ?? 'theme'));
  return values.size > 1 ? null : [...values][0] ?? own ?? 'theme';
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
  const typed = units.slice(from, offset);
  const plain = typed.map(unit => unit.text).join('');
  // A dollar that was typed as \$ is still \$ for an equation: it neither opens nor closes one, and its LaTeX keeps it.
  const escaped = typed.map(unit => unit.literal && unit.text === '$' ? '\\$' : unit.text);
  const math = escaped.join('');
  let inMath = 0;
  for (let at = 0, index = 0; index < typed.length; at += typed[index].text.length, inMath += escaped[index].length, index++) {
    const code = plain[at] === '`';
    if (!/[$`]/.test(typed[index].text) || typed[index].literal || /[\p{L}\p{N}$`\\]/u.test(plain[at - 1] ?? '')) continue;
    const text = code ? plain : math;
    const found = lectureLiteral(text, code ? at : inMath);
    if (found?.end !== text.length) continue;
    const start = { line, offset: from + index };
    return insertRichUnits({ ...state, start }, [{ node: found.node, marks: typed[index].marks }]);
  }
  return null;
}

/** "\$" just typed is a dollar that never opens or closes an equation. Returns null when there is none. */
export function closeTypedDollar(state) {
  const { line, offset } = state.start;
  const { units } = state.lines[line];
  if (!isEmpty(state) || units[offset - 1]?.text !== '$' || units[offset - 2]?.text !== '\\' || units[offset - 1].raw) return null;
  return insertRichUnits({ ...state, start: { line, offset: offset - 2 } }, [{ text: '$', marks: units[offset - 1].marks, literal: true }]);
}

/** `number`, only for display: { id, shown }. The id stays without the number, so that the references come back with it. */
const equation = (latex, mode, number) => ({ tag: 'code', attrs: { 'data-math': mode, ...(number?.id && mode === 'display' ? { id: number.id, ...(number.shown ? { 'data-number': '' } : {}) } : {}) }, children: latex ? [latex] : [] });
/** Puts an equation in the place of the selection, whose text becomes its LaTeX. The caret stays before it. */
export function insertRichMath(state, mode = 'inline') {
  const units = state.start.line === state.end.line ? selected(state) : [];
  const latex = units.some(unit => unit.node) ? '' : units.map(({ text }) => text).join('').trim();
  const base = isEmpty(state) || units.some(unit => unit.node) || state.start.line !== state.end.line ? caret(state.lines, state.end) : deleteRichRange(state);
  const next = insertRichUnits(base, [{ node: equation(latex, mode), marks: base === state ? richMarksAt(state) : [] }]);
  return caret(next.lines, base.start);
}
/** Changes the equation at a point. Without LaTeX, `end` takes it away. */
export function setRichMath({ lines }, { line, offset }, latex, mode, end = false, number = null) {
  const units = [...lines[line].units];
  if (end && !latex.trim()) units.splice(offset, 1);
  else units[offset] = { ...units[offset], node: equation(latex, mode, number) };
  return caret(lines.with(line, { ...lines[line], units }), { line, offset: offset + (end && latex.trim() ? 1 : 0) });
}

let serial = 0;
/** Opens the code at `point` as text with its signs. Returns null when there is nothing to open. */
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

/** Units of a reference after `before`: the text of the line up to it. The word, as "seção", is ordinary text and is not repeated. */
export function richReference(before, id, word = '', marks = []) {
  const repeated = word && new RegExp(`${word}\\s*$`, 'iu').test(before);
  const space = before && !/[\s(\[“"'–—-]$/u.test(before) ? ' ' : '';
  return [...lectureUnits(`${space}${word && !repeated ? `${word}\u00a0` : ''}`, marks), { node: lectureReference(id), marks }];
}
const lineText = units => units.map(unit => unit.node ? '\ufffc' : unit.text).join('');
/** Puts a reference in the place of the selection. */
export function insertRichReference(state, id, word, marks = []) {
  const base = isEmpty(state) ? state : deleteRichRange(state);
  return insertRichUnits(base, richReference(lineText(base.lines[base.start.line].units.slice(0, base.start.offset)), id, word, marks));
}

/** Writes at the end of an object, with the marks of its last text. Returns false when it has no text of its own. */
export function appendLectureText(content, text) {
  return append(content, (_, marks) => lectureUnits(text, marks));
}
export function appendLectureReference(content, id, word) {
  return append(content, (units, marks) => richReference(lineText(units), id, word, marks));
}
function append(content, write) {
  const lines = richLinesOf(content);
  if (!lines) return false;
  const last = lines.at(-1);
  const marks = last.units.at(-1)?.marks.filter(mark => !mark.startsWith(LINK)) ?? [];
  setRichLines(content, lines.with(-1, { ...last, units: [...last.units, ...write(last.units, marks)] }));
  return true;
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

const plain = ({ tag, attrs: { id: _, 'data-number': __, ...attrs }, children }) => node(tag, children, attrs);
/** The chosen part of the lines, as lines. */
export const richSelection = ({ lines, start, end }) => lines.slice(start.line, end.line + 1).map((line, index, all) => ({
  ...line, units: line.units.slice(index ? 0 : start.offset, index === all.length - 1 ? end.offset : undefined),
}));
/** Text for the clipboard. Equations and code go with their signs, and a reference as `show(id)`. */
export const richPlainText = (state, show = () => '') => {
  const text = units => units.map(unit => isLectureBreak(unit) ? '\n' : isLectureReference(unit.node) ? show(unit.node.attrs['data-ref']) : unit.node ? inlineToMarkdown([plain(unit.node)]) ?? unit.node.children.join('') : unit.text).join('');
  return state.lines.slice(state.start.line, state.end.line + 1).map((line, index, all) => text(line.units.slice(
    index ? 0 : state.start.offset, index === all.length - 1 ? state.end.offset : undefined))).join('\n');
};
