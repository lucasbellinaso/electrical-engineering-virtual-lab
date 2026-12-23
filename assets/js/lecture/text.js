// Inline text of a lesson as Markdown, and back to the nodes of the native format.
// Marks: **strong**, *em*, ++u++, ~~s~~, `code`, $inline math$, $$display math$$, [text](address), ~sub~, ^sup^.
// A new line is a br. Between two marks that would be read as another one, \| separates them: **a**\|*b*.

const SPECIAL = /[\\`*$[\]~^]|\+(?=\+)|(?<=\+)\+/g;
const ESCAPED = /[\\`*$[\]~^+]/;
const MARKS = [['**', 'strong'], ['*', 'em'], ['~~', 's'], ['~', 'sub'], ['++', 'u'], ['^', 'sup']];
export const LECTURE_MARK_SIGNS = Object.freeze(Object.fromEntries(MARKS.map(([sign, tag]) => [tag, sign])));
export const LECTURE_INLINE_CONTAINERS = new Set(['p', 'div', 'h3', 'li', 'td', 'th', 'caption', 'figcaption']);
const INLINE = new Set(['a', 'br', 'code', 'em', 's', 'strong', 'sub', 'sup', 'u']);
const LINK = /^\]\(([^\s()]*(?:\([^\s()]*\)[^\s()]*)*)\)/;
const ADDRESS = /^(?:https?:\/\/[^\s]+|#[a-z][a-z0-9-]*)$/i;
const node = (tag, children, attrs = {}) => ({ tag, attrs, children });

/** Code or math starting at `at`. Their content is literal. */
export function lectureLiteral(source, at) {
  if (source[at] === '`') {
    const end = source.indexOf('`', at + 1);
    return end > at + 1 ? { end: end + 1, node: node('code', [source.slice(at + 1, end)]) } : null;
  }
  if (source[at] !== '$') return null;
  const mark = source.startsWith('$$', at) ? '$$' : '$';
  const start = at + mark.length;
  if (!source[start] || /\s/.test(source[start])) return null;
  for (let end = start; end < source.length; end++) {
    if (source[end] === '\\') { end++; continue; }
    if (!source.startsWith(mark, end)) continue;
    // Keep prices as text: "R$ 5" and "R$5 e R$10" are not equations.
    if (end === start || /\s/.test(source[end - 1]) || (mark === '$' && /\d/.test(source[end + 1] ?? ''))) {
      if (mark === '$') continue;
      return null;
    }
    return { end: end + mark.length, node: node('code', [source.slice(start, end)], { 'data-math': mark === '$' ? 'inline' : 'display' }) };
  }
  return null;
}

function closing(source, mark, from) {
  for (let at = from; at < source.length; at++) {
    if (source[at] === '\\') { at++; continue; }
    const skipped = lectureLiteral(source, at);
    if (skipped) { at = skipped.end - 1; continue; }
    if ((mark === '*' || mark === '~') && source.startsWith(mark + mark, at)) {
      const end = closing(source, mark + mark, at + 2);
      if (end === -1 && mark === '~') return at;
      at = end === -1 ? at + 1 : end + 1;
      continue;
    }
    // In ***, the inner mark closes first.
    if (source.startsWith(mark, at)) return (mark === '**' || mark === '~~') && source[at + 2] === mark[0] ? at + 1 : at;
  }
  return -1;
}

export function markdownToInline(source, inLink = false) {
  const result = [];
  let text = '';
  const push = item => {
    if (text) result.push(text);
    text = '';
    if (item) result.push(item);
  };
  for (let at = 0; at < source.length;) {
    const character = source[at];
    if (character === '\\' && source[at + 1] === '|') { at += 2; continue; }
    if (character === '\\' && ESCAPED.test(source[at + 1] ?? '')) {
      text += source[at + 1];
      at += 2;
      continue;
    }
    if (character === '\n') { push(node('br', [])); at++; continue; }
    const raw = lectureLiteral(source, at);
    if (raw) { push(raw.node); at = raw.end; continue; }
    if (character === '[' && !inLink) {
      const end = closing(source, ']', at + 1);
      const link = end > at + 1 ? LINK.exec(source.slice(end)) : null;
      if (link && ADDRESS.test(link[1]) && (link[1][0] === '#' || URL.canParse(link[1]))) {
        push(node('a', markdownToInline(source.slice(at + 1, end), true), { href: link[1] }));
        at = end + link[0].length;
        continue;
      }
    }
    const mark = MARKS.find(([sign]) => source.startsWith(sign, at));
    if (mark) {
      const [sign, tag] = mark;
      const start = at + sign.length;
      const end = closing(source, sign, start);
      const content = end === -1 ? '' : source.slice(start, end);
      if (content && !/^\s|\s$/.test(content) && !((sign === '~' || sign === '^') && /\s/.test(content))) {
        push(node(tag, markdownToInline(content, inLink)));
        at = end + sign.length;
        continue;
      }
      text += sign;
      at = start;
      continue;
    }
    text += character;
    at++;
  }
  push();
  return result;
}

function normalize(children) {
  const result = [];
  for (const child of children) {
    if (typeof child !== 'string') {
      result.push(child.tag === 'code' ? child : { ...child, children: normalize(child.children) });
      continue;
    }
    // A line break in the HTML source of a paragraph is only a space.
    const value = child.replace(/\s*[\r\n]\s*/g, ' ');
    if (!value) continue;
    if (typeof result.at(-1) === 'string') result.push(result.pop() + value);
    else result.push(value);
  }
  return result;
}

function write(children, escape, separate) {
  // Two equal signs would be read as another mark, and $x$ before a digit as a price.
  const join = (before, after) => separate && /([*~+^$])\n\1|\$\n\d/.test(`${before.at(-1)}\n${after[0]}`) ? `${before}\\|${after}` : before + after;
  return children.map(child => {
    if (typeof child === 'string') return escape ? child.replace(SPECIAL, '\\$&') : child;
    if (child.tag === 'br') return '\n';
    if (child.tag === 'code') {
      const mark = { inline: '$', display: '$$' }[child.attrs['data-math']] ?? '`';
      return mark + child.children.join('') + mark;
    }
    const content = write(child.children, escape, separate);
    if (child.tag === 'a') return `[${content}](${child.attrs.href})`;
    const mark = LECTURE_MARK_SIGNS[child.tag];
    return join(join(mark, content), mark);
  }).reduce(join, '');
}

/** Returns null when the nodes cannot be written in this subset without loss. */
export function inlineToMarkdown(children) {
  if (children.some(child => typeof child !== 'string' && !INLINE.has(child.tag))) return null;
  const expected = normalize(children);
  const wanted = JSON.stringify(expected);
  for (const [escape, separate] of [[false, false], [true, false], [false, true], [true, true]]) {
    const source = write(expected, escape, separate);
    if (JSON.stringify(normalize(markdownToInline(source))) === wanted) return source;
  }
  return null;
}

/**
 * Adds or removes a mark on the selected text of a Markdown field. A double click on Windows also selects the space
 * after the word, and `*word *` is not a mark: the signs stay beside the words. Each line, and the text after the marker
 * of a list item, is marked apart. `word` is used when there is nothing to mark.
 */
export function toggleLectureMark(value, start, end, tag, { list = false, word = '' } = {}) {
  const sign = LECTURE_MARK_SIGNS[tag];
  const parts = [];
  let offset = 0;
  for (const line of value.split('\n')) {
    const first = offset + (list ? line.length - readItem(line).text.length : 0);
    let from = Math.max(start, first);
    let to = Math.min(end, offset + line.length);
    while (from < to && /\s/.test(value[from])) from++;
    while (to > from && /\s/.test(value[to - 1])) to--;
    if (from < to) parts.push([from, to]);
    offset += line.length + 1;
  }
  if (!parts.length) {
    return { value: value.slice(0, end) + sign + word + sign + value.slice(end), start: end + sign.length, end: end + sign.length + word.length };
  }
  // How many signs touch a position. The runs of * and ~ hold two marks: ** and *.
  const count = (at, step) => {
    let total = 0;
    while (value[at] === sign[0]) { total++; at += step; }
    return step < 0 && value[at] === '\\' ? total - 1 : total;
  };
  const holds = total => sign.length === 2 ? total >= 2 : total % 2 === 1;
  const found = parts.map(([from, to]) => {
    if (holds(Math.min(count(from - 1, -1), count(to, 1)))) return 'outside';
    const inside = Math.min(count(from, 1), count(to - 1, -1));
    return holds(inside) && to - from > 2 * inside ? 'inside' : null;
  });
  const remove = found.every(Boolean);
  let result = '';
  let last = 0;
  const range = [];
  parts.forEach(([from, to], index) => {
    const skip = remove ? sign.length : 0;
    const [open, close] = found[index] === 'outside' ? [from - skip, to + skip] : [from, to];
    const text = remove && found[index] === 'inside' ? value.slice(from + skip, to - skip) : value.slice(from, to);
    const mark = remove || found[index] ? '' : sign;
    result += value.slice(last, open) + mark;
    range.push(result.length, result.length + text.length);
    result += text + mark;
    last = close;
  });
  return { value: result + value.slice(last), start: range[0], end: range.at(-1) };
}

export const isLectureInline = children => children.every(child => typeof child === 'string' || INLINE.has(child.tag));

export const isLectureList = name => name === 'ul' || name === 'ol';
export const LECTURE_LIST_LEVELS = 9;
// "- item" (also * and •) or "1. item" (also "1)"). The level comes from the indentation.
const ITEM = /^([ \t]*)(?:(?:([-*•])|(\d{1,3})[.)])(?: |$))?(.*)$/;
const readItem = line => {
  const [, indent, bullet, number, text] = ITEM.exec(line);
  return { indent: indent.replace(/\t/g, '  ').length, type: bullet ? 'ul' : number ? 'ol' : null, text };
};

/** One line per item, indented by level. Returns null when the list cannot be written without loss. */
function listToMarkdown(list, depth = 0) {
  const lines = [];
  for (const [index, item] of list.children.entries()) {
    if (item.tag !== 'li') return null;
    let split = item.children.findIndex(child => typeof child !== 'string' && isLectureList(child.tag));
    if (split === -1) split = item.children.length;
    const text = inlineToMarkdown(item.children.slice(0, split));
    const nested = item.children.slice(split);
    if (text === null || text.includes('\n') || nested.some(child => !isLectureList(child.tag))) return null;
    lines.push(`${'  '.repeat(depth)}${list.tag === 'ol' ? `${index + 1}.` : '-'} ${text}`);
    for (const child of nested) {
      const inner = listToMarkdown(child, depth + 1);
      if (inner === null) return null;
      lines.push(inner);
    }
  }
  return lines.join('\n');
}

/**
 * Builds the list written in `source`. `fallback` is the type of the lines without a marker.
 * The first item decides the type of the list; inside an item, a change of marker starts another sublist.
 */
export function markdownToList(source, fallback = 'ul') {
  let root = null;
  const stack = [];
  for (const line of source.split('\n')) {
    const { indent, type, text } = readItem(line);
    while (stack.length > 1 && indent < stack.at(-1).indent) stack.pop();
    const item = node('li', markdownToInline(text));
    if (!root) {
      root = node(type ?? fallback, [item]);
      stack.push({ indent, list: root, item });
      continue;
    }
    let top = stack.at(-1);
    if (indent > top.indent && stack.length < LECTURE_LIST_LEVELS) {
      const list = node(type ?? top.list.tag, [item]);
      top.item.children.push(list);
      stack.push({ indent, list, item });
      continue;
    }
    if (type && type !== top.list.tag && stack.length > 1) {
      top.list = node(type, []);
      stack.at(-2).item.children.push(top.list);
    }
    top.list.children.push(item);
    top.item = item;
  }
  return root;
}

/** A list without its levels would not be the same: true when some item has a sublist. */
export const isNestedLectureList = content => isLectureList(content.tag)
  && content.children.some(item => item.children.some(child => typeof child !== 'string' && isLectureList(child.tag)));

/**
 * Editing of the lines of a list field. `action`: 'indent', 'outdent', 'ul', 'ol' or 'enter'.
 * Returns the new { value, start, end }, or null when the default behavior of the key is the right one.
 */
export function editLectureListLines(value, start, end, action) {
  const lines = value.split('\n');
  const lineAt = position => value.slice(0, position).split('\n').length - 1;
  const first = lineAt(start);
  const last = Math.max(first, lineAt(end > start && value[end - 1] === '\n' ? end - 1 : end));
  const parts = lines.map(line => {
    const [, indent, marker = '', text] = /^([ \t]*)((?:[-*•]|\d{1,3}[.)])(?: |$))?(.*)$/.exec(line);
    const width = indent.replace(/\t/g, '  ').length;
    return { width, type: /\d/.test(marker) ? 'ol' : marker ? 'ul' : null, marker, text };
  });
  const offsetOf = index => lines.slice(0, index).reduce((sum, line) => sum + line.length + 1, 0);
  if (action === 'enter') {
    const part = parts[first];
    if (start !== end || start - offsetOf(first) < lines[first].length - part.text.length) return null;
    if (!part.text) {
      if (!part.width) return null;
      return editLectureListLines(value, start, end, 'outdent');
    }
    const insert = `\n${' '.repeat(part.width)}${part.type === 'ol' ? '1. ' : part.type ? '- ' : ''}`;
    const next = renumber(value.slice(0, start) + insert + value.slice(end));
    const caret = next.split('\n').slice(0, first + 2).join('\n').length
      - (value.slice(end, offsetOf(first) + lines[first].length).length);
    return { value: next, start: caret, end: caret };
  }
  // The object has one list: a change of type on a top item is a change of all of them.
  if ((action === 'ul' || action === 'ol') && parts.slice(first, last + 1).some(({ width }) => width === parts[0].width)) {
    for (const part of parts) if (part.width === parts[0].width) Object.assign(part, { type: action });
  }
  for (let index = first; index <= last; index++) {
    const part = parts[index];
    if (action === 'indent') {
      // An item goes at most one level below the one above it.
      const above = index ? parts[index - 1].width : -2;
      part.width = Math.min(part.width + 2, above + 2, (LECTURE_LIST_LEVELS - 1) * 2);
      part.width = Math.max(0, part.width);
    } else if (action === 'outdent') {
      part.width = Math.max(0, part.width - 2);
      // An item promoted to the top takes the marker of the list, which has one type only.
      if (index && part.width <= parts[0].width) part.type = parts[0].type;
    }
    else {
      part.type = action;
      part.marker = action === 'ol' ? '1. ' : '- ';
    }
  }
  const next = renumber(parts.map(({ width, type, text }) =>
    `${' '.repeat(width)}${type === 'ol' ? '1. ' : type ? '- ' : ''}${text}`).join('\n'));
  const result = next.split('\n');
  const from = result.slice(0, first).reduce((sum, line) => sum + line.length + 1, 0);
  const to = from + result.slice(first, last + 1).join('\n').length;
  if (start !== end) return { value: next, start: from, end: to };
  const caret = Math.max(from, to - (offsetOf(first) + lines[first].length - start));
  return { value: next, start: caret, end: caret };
}

/** Numbers of the ordered items, counted per level. */
function renumber(value) {
  const counts = [];
  return value.split('\n').map(line => {
    const [, indent, marker, text] = /^([ \t]*)((?:[-*•]|\d{1,3}[.)])(?: |$))?(.*)$/.exec(line);
    const width = indent.replace(/\t/g, '  ').length;
    while (counts.length && counts.at(-1).width > width) counts.pop();
    if (counts.at(-1)?.width !== width) counts.push({ width, number: 0 });
    const level = counts.at(-1);
    if (!marker || !/\d/.test(marker)) { level.number = 0; return line; }
    return `${indent}${++level.number}. ${text}`;
  }).join('\n');
}

/**
 * Editable fields of an object, in reading order: { path, kind, value }.
 * kind: 'inline' (Markdown), 'list' (one Markdown line per item), 'code' (literal) or 'segment' (one text node).
 */
export function lectureTextFields(content, path = []) {
  const { tag, children } = content;
  if (tag === 'pre') return [{ path: [...path, 0], kind: 'code', value: children[0].children.join('') }];
  if (isLectureList(tag)) {
    const value = listToMarkdown(content);
    if (value !== null) return [{ path, kind: 'list', value }];
  }
  if (LECTURE_INLINE_CONTAINERS.has(tag) && isLectureInline(children)) {
    const value = inlineToMarkdown(children);
    if (value !== null) return [{ path, kind: 'inline', value }];
  }
  return children.flatMap((child, index) => typeof child === 'string'
    ? child.trim() ? [{ path: [...path, index], kind: 'segment', value: child }] : []
    : lectureTextFields(child, [...path, index]));
}

export function setLectureTextField(content, { path, kind }, value) {
  const at = steps => steps.reduce((part, index) => part.children[index], content);
  if (kind === 'segment') at(path.slice(0, -1)).children[path.at(-1)] = value;
  else if (kind === 'code') at(path).children = [value];
  else if (kind === 'list') {
    const target = at(path);
    const { tag, children } = markdownToList(value, target.tag);
    target.tag = tag;
    target.children = children;
  }
  else at(path).children = markdownToInline(value);
}

export const LECTURE_TEXT_KINDS = Object.freeze(['p', 'h3', 'ul', 'ol']);

/** Changes a paragraph, heading or list into another one. Returns null if some content would be lost. */
export function convertLectureText(content, tag) {
  if (![content.tag, tag].every(name => LECTURE_TEXT_KINDS.includes(name))) return null;
  // Between the two kinds of list, every level changes.
  if (isLectureList(content.tag) && isLectureList(tag)) {
    const retag = list => node(tag, list.children.map(item => node('li', item.children.map(child =>
      typeof child !== 'string' && isLectureList(child.tag) ? retag(child) : child))));
    return retag(content);
  }
  const items = isLectureList(content.tag) ? content.children.map(item => item.children) : [content.children];
  if (!items.every(isLectureInline)) return null;
  if (isLectureList(content.tag) === isLectureList(tag)) return node(tag, content.children);
  if (isLectureList(tag)) {
    const lines = [[]];
    for (const child of items[0]) {
      if (child.tag === 'br') lines.push([]);
      else lines.at(-1).push(child);
    }
    return node(tag, lines.map(line => node('li', line)));
  }
  return node(tag, items.flatMap((item, index) => index ? [node('br', []), ...item] : item));
}
