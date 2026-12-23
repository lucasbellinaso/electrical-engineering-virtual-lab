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
 * after the word, and `*word *` is not a mark: the signs stay beside the words. Each line is marked apart, after its first
 * `prefix(line)` characters, as the marker of an item. `word` is used when there is nothing to mark.
 */
export function toggleLectureMark(value, start, end, tag, { prefix = () => 0, word = '' } = {}) {
  const sign = LECTURE_MARK_SIGNS[tag];
  const parts = [];
  let offset = 0;
  for (const line of value.split('\n')) {
    const first = offset + prefix(line);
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
/** Blocks of a text box, in any order and mixture. A quotation and a teacher note are boxes too. */
export const LECTURE_TEXT_BLOCKS = Object.freeze(['p', 'h3', 'ul', 'ol']);
export const lectureTextBox = blocks => node('div', blocks, { 'data-role': 'text' });
export const isPlainTextBox = content => content.tag === 'div' && content.attrs['data-role'] === 'text';
export const isLectureTextBox = content => isPlainTextBox(content) || content.tag === 'blockquote' || content.tag === 'aside';
