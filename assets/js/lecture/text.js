// Inline text of a lesson as Markdown, and back to the nodes of the native format.
// An Internet address is a link by itself: http://, https:// or www.
// Marks: **strong**, *em*, ++u++, ~~s~~, `code`, $inline math$, $$display math$$, [text](address), ~sub~, ^sup^.
// [@id] is a numbered reference, and $$display math$$ {#id} a numbered equation; with {#id -} it has the id and no number.
// [text]{font=georgia size=28} is a text with its own font, size or both. A new line is a br. Between two marks that would be read as another one, \| separates them: **a**\|*b*.

import { isLectureStyleValue, LECTURE_FONT_KEYS } from './font.js';
import { isLectureReference, lectureReference } from './numbering.js';

const SPECIAL = /[\\`*$[\]~^]|\+(?=\+)|(?<=\+)\+/g;
const ESCAPED = /[\\`*$[\]~^+]/;
const MARKS = [['**', 'strong'], ['*', 'em'], ['~~', 's'], ['~', 'sub'], ['++', 'u'], ['^', 'sup']];
const wholeLine = line => [0, line.length];
export const LECTURE_MARK_SIGNS = Object.freeze(Object.fromEntries(MARKS.map(([sign, tag]) => [tag, sign])));
export const LECTURE_INLINE_CONTAINERS = new Set(['p', 'div', 'h3', 'li', 'td', 'th', 'caption', 'figcaption']);
const INLINE = new Set(['a', 'br', 'code', 'em', 's', 'span', 'strong', 'sub', 'sup', 'u']);
const LINK = /^\]\(([^\s()]*(?:\([^\s()]*\)[^\s()]*)*)\)/;
// "]{font=arial size=24 color=red highlight=yellow}": any of them, in this order.
const FONT = /^\]\{(?=[a-z])(?:font=([a-z-]+))?(?: ?size=(\d+))?(?: ?color=([a-z]+))?(?: ?highlight=([a-z]+))?\}/;
const ADDRESS = /^(?:https?:\/\/[^\s]+|#[a-z][a-z0-9-]*)$/i;
const REFERENCE = /^\[@([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\]/;
const NUMBER = /^ ?\{#([a-z][a-z0-9]*(?:-[a-z0-9]+)*)( -)?\}/;
const node = (tag, children, attrs = {}) => ({ tag, attrs, children });

// An address is not the end of a word nor part of an e-mail.
const BARE = /(?<![\p{L}\p{N}@/.])(?:https?:\/\/|www\.)[^\s<>"]+/iuy;
const hrefOf = address => /^www\./i.test(address) ? `https://${address}` : address;

/**
 * The address that starts at `at`: { text, href }, or null. The punctuation of the sentence stays out, and so does a bracket
 * that the address does not open. Signs that addresses use, as in C++ or in file~, stay: inside of a mark its closing sign is not read.
 */
function addressAt(source, at) {
  BARE.lastIndex = at;
  let text = BARE.exec(source)?.[0];
  if (!text) return null;
  const count = sign => text.split(sign).length - 1;
  const unopened = () => [['(', ')'], ['[', ']'], ['{', '}']].some(([open, close]) => text.endsWith(close) && count(close) > count(open));
  while (/[.,;:!?'|\\]$/.test(text) || unopened()) text = text.slice(0, -1);
  const href = hrefOf(text);
  return /^(?:https?:\/\/|www\.)[\p{L}\p{N}[]/iu.test(text) && URL.canParse(href) ? { text, href } : null;
}

/** A link that shows its own address, which is written and edited as plain text. */
export const isLectureBareLink = ({ tag, attrs, children }) => tag === 'a' && children.length === 1 && typeof children[0] === 'string'
  && hrefOf(children[0]) === attrs.href && addressAt(children[0], 0)?.text === children[0];

/** The inline nodes with a link over each address written in them. Links, code and equations stay as they are. */
export function linkLectureAddresses(children) {
  return children.flatMap(child => {
    if (typeof child !== 'string') return ['a', 'code'].includes(child.tag) || !child.children.length ? [child] : [{ ...child, children: linkLectureAddresses(child.children) }];
    const result = [];
    let done = 0;
    for (const { index } of child.matchAll(/https?:\/\/|www\./gi)) {
      const found = index >= done && addressAt(child, index);
      if (!found) continue;
      if (index > done) result.push(child.slice(done, index));
      result.push(node('a', [found.text], { href: found.href }));
      done = index + found.text.length;
    }
    if (done < child.length) result.push(child.slice(done));
    return result;
  });
}

/** Attributes of the font written after a text, or null. */
function fontOf(source) {
  const found = FONT.exec(source);
  // One space between two of them, and none before the first one.
  if (!found || found[0].slice(2, -1).split(' ').length !== found.slice(1).filter(Boolean).length) return null;
  const values = found.slice(1);
  const attrs = Object.fromEntries(LECTURE_FONT_KEYS.map((key, index) => [`data-${key}`, values[index]]).filter(([, value]) => value));
  const valid = LECTURE_FONT_KEYS.every((key, index) => values[index] === undefined || isLectureStyleValue(key, values[index]));
  return valid && Object.keys(attrs).length ? { attrs, length: found[0].length } : null;
}

/** Code or math starting at `at`. Their content is literal. */
export function lectureLiteral(source, at) {
  if (source[at] === '`') {
    const end = source.indexOf('`', at + 1);
    return end > at + 1 ? { end: end + 1, node: node('code', [source.slice(at + 1, end)]) } : null;
  }
  if (source[at] !== '$') return null;
  const mark = source.startsWith('$$', at) ? '$$' : '$';
  // The dollar of a price, as in R$5, does not open an equation.
  if (mark === '$' && /[\p{L}\p{N}]/u.test(source[at - 1] ?? '')) return null;
  const start = at + mark.length;
  if (!source[start] || /\s/.test(source[start])) return null;
  for (let end = start; end < source.length; end++) {
    if (source[end] === '\\') { end++; continue; }
    if (!source.startsWith(mark, end)) continue;
    // Keep prices as text: "R$ 5" and "R$5 e R$10" are not equations. A dollar that cannot close does not belong to one either.
    if (end === start || /\s/.test(source[end - 1]) || (mark === '$' && /\d/.test(source[end + 1] ?? ''))) return null;
    const number = mark === '$$' ? NUMBER.exec(source.slice(end + 2, end + 90)) : null;
    return { end: end + mark.length + (number?.[0].length ?? 0), node: node('code', [source.slice(start, end)],
      { 'data-math': mark === '$' ? 'inline' : 'display', ...(number ? { id: number[1], ...(number[2] ? {} : { 'data-number': '' }) } : {}) }) };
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
    if (mark === ']' && source[at] === '[') {
      const end = closing(source, mark, at + 1);
      if (end === -1) return -1;
      at = end;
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
    const address = inLink ? null : addressAt(source, at);
    if (address) { push(node('a', [address.text], { href: address.href })); at += address.text.length; continue; }
    if (character === '[') {
      const reference = inLink ? null : REFERENCE.exec(source.slice(at, at + 90));
      if (reference) { push(lectureReference(reference[1])); at += reference[0].length; continue; }
      const end = closing(source, ']', at + 1);
      const font = end > at + 1 ? fontOf(source.slice(end)) : null;
      if (font) {
        push(node('span', markdownToInline(source.slice(at + 1, end), inLink), font.attrs));
        at = end + font.length;
        continue;
      }
      const link = end > at + 1 && !inLink ? LINK.exec(source.slice(end)) : null;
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
const expectedOf = children => linkLectureAddresses(normalize(children));

/** What follows the signs of an equation that has an id. */
export const lectureNumberMark = ({ attrs }) => attrs.id ? ` {#${attrs.id}${Object.hasOwn(attrs, 'data-number') ? '' : ' -'}}` : '';

function write(children, escape, separate) {
  // Two equal signs would be read as another mark, $x$ before a digit as a price and $$x$$ before {#id} as a numbered equation.
  const join = (before, after) => separate && /([*~+^$])\n\1|\$\n\d|\$\n[ {]|[\p{L}\p{N}]\n\$/u.test(`${before.at(-1) ?? ''}\n${after[0] ?? ''}`) ? `${before}\\|${after}` : before + after;
  return children.map((child, index) => {
    // Beside other letters, an address would not be read as one: it keeps the form with the brackets.
    const [before, after] = [children[index - 1], children[index + 1]];
    if (isLectureBareLink(child) && (typeof before !== 'string' || /[\s(]$/.test(before)) && (typeof after !== 'string' || /^[\s.,;:!?)]/.test(after))) return child.children[0];
    if (typeof child === 'string') return escape ? child.replace(SPECIAL, '\\$&') : child;
    if (child.tag === 'br') return '\n';
    if (child.tag === 'code') {
      const mark = { inline: '$', display: '$$' }[child.attrs['data-math']] ?? '`';
      return mark + child.children.join('') + mark + lectureNumberMark(child);
    }
    if (isLectureReference(child)) return `[@${child.attrs['data-ref']}]`;
    const content = write(child.children, escape, separate);
    if (child.tag === 'a') return `[${content}](${child.attrs.href})`;
    if (child.tag === 'span') return `[${content}]{${LECTURE_FONT_KEYS.filter(key => child.attrs[`data-${key}`]).map(key => `${key}=${child.attrs[`data-${key}`]}`).join(' ')}}`;
    const mark = LECTURE_MARK_SIGNS[child.tag];
    return join(join(mark, content), mark);
  }).reduce(join, '');
}

/** Returns null when the nodes cannot be written in this subset without loss. */
export function inlineToMarkdown(children) {
  if (children.some(child => typeof child !== 'string' && !INLINE.has(child.tag))) return null;
  const expected = expectedOf(children);
  const wanted = JSON.stringify(expected);
  for (const [escape, separate] of [[false, false], [true, false], [false, true], [true, true]]) {
    const source = write(expected, escape, separate);
    if (JSON.stringify(expectedOf(markdownToInline(source))) === wanted) return source;
  }
  return null;
}

/**
 * Adds or removes a mark on the selected text of a Markdown field. A double click on Windows also selects the space
 * after the word, and `*word *` is not a mark: the signs stay beside the words. Each line is marked apart, between the
 * places that `bounds(line)` gives: the marker of an item stays out. `word` is used when there is nothing to mark.
 */
export function toggleLectureMark(value, start, end, tag, { bounds = wholeLine, word = '' } = {}) {
  const sign = LECTURE_MARK_SIGNS[tag];
  const parts = [];
  let offset = 0;
  for (const line of value.split('\n')) {
    const [first, last] = bounds(line);
    let from = Math.max(start, offset + first);
    let to = Math.min(end, offset + last);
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

/**
 * Font or size of the selected text of a Markdown field, as [text]{font=georgia size=28}. Each line is taken apart,
 * between the places of `bounds(line)`. A selection that is exactly such a text, or its inside, changes it; 'theme' takes the choice away.
 */
export function fontLectureSelection(value, start, end, key, chosen, bounds = wholeLine) {
  const lines = [];
  let range = null;
  let offset = 0;
  let written = 0;
  for (const line of value.split('\n')) {
    const at = offset;
    offset += line.length + 1;
    const [first, last] = bounds(line);
    let from = Math.max(start, at + first);
    let to = Math.min(end, at + last);
    while (from < to && /\s/.test(value[from])) from++;
    while (to > from && /\s/.test(value[to - 1])) to--;
    let next = line;
    if (from < to) {
      const around = value[from - 1] === '[' ? fontOf(value.slice(to)) : null;
      if (around) { from--; to += around.length; }
      let text = value.slice(from, to);
      let attrs = {};
      const close = text[0] === '[' ? closing(text, ']', 1) : -1;
      const own = close === -1 ? null : fontOf(text.slice(close));
      if (own && close + own.length === text.length) [text, attrs] = [text.slice(1, close), own.attrs];
      attrs = { ...attrs, [`data-${key}`]: chosen === 'theme' ? null : chosen };
      const values = LECTURE_FONT_KEYS.filter(name => attrs[`data-${name}`]).map(name => `${name}=${attrs[`data-${name}`]}`);
      const place = written + from - at + (values.length ? 1 : 0);
      range = [range?.[0] ?? place, place + text.length];
      next = value.slice(at, from) + (values.length ? `[${text}]{${values.join(' ')}}` : text) + value.slice(to, at + line.length);
    }
    lines.push(next);
    written += next.length + 1;
  }
  return { value: lines.join('\n'), start: range?.[0] ?? start, end: range?.[1] ?? end };
}

export const isLectureInline = children => children.every(child => typeof child === 'string' || INLINE.has(child.tag));

export const isLectureList = name => name === 'ul' || name === 'ol';
export const LECTURE_LIST_LEVELS = 9;
/** Blocks of a text box, in any order and mixture. A quotation and a teacher note are boxes too. */
export const LECTURE_TEXT_BLOCKS = Object.freeze(['p', 'h3', 'ul', 'ol']);
export const lectureTextBox = blocks => node('div', blocks, { 'data-role': 'text' });
export const isPlainTextBox = content => content.tag === 'div' && content.attrs['data-role'] === 'text';
/** A shape whose text is made of blocks (paragraphs, lists), like a text box. A shape with plain text keeps the text as its own children. */
export const isLectureShapeBlocks = content => typeof content === 'object' && Object.hasOwn(content.attrs ?? {}, 'data-shape')
  && content.children.some(child => typeof child === 'object' && LECTURE_TEXT_BLOCKS.includes(child.tag));
export const isLectureTextBox = content => isPlainTextBox(content) || content.tag === 'blockquote' || content.tag === 'aside';
