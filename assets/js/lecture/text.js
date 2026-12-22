// Inline text of a lesson as Markdown, and back to the nodes of the native format.
// Marks: **strong**, *em*, `code`, $inline math$, $$display math$$, [text](address), ~sub~, ^sup^. A new line is a br.

const SPECIAL = /[\\`*$[\]~^]/g;
const MARKS = [['**', 'strong'], ['*', 'em'], ['~', 'sub'], ['^', 'sup']];
const INLINE_CONTAINERS = new Set(['p', 'div', 'h3', 'li', 'td', 'th', 'caption', 'figcaption']);
const INLINE = new Set(['a', 'br', 'code', 'em', 'strong', 'sub', 'sup']);
const LINK = /^\]\(([^\s()]*(?:\([^\s()]*\)[^\s()]*)*)\)/;
const ADDRESS = /^(?:https?:\/\/[^\s]+|#[a-z][a-z0-9-]*)$/i;
const node = (tag, children, attrs = {}) => ({ tag, attrs, children });

/** Code or math starting at `at`. Their content is literal. */
function literal(source, at) {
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
    const skipped = literal(source, at);
    if (skipped) { at = skipped.end - 1; continue; }
    if (mark === '*' && source.startsWith('**', at)) {
      const end = closing(source, '**', at + 2);
      at = end === -1 ? at + 1 : end + 1;
      continue;
    }
    if (source.startsWith(mark, at)) return mark === '**' && source[at + 2] === '*' ? at + 1 : at;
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
    if (character === '\\' && /[\\`*$[\]~^]/.test(source[at + 1] ?? '')) {
      text += source[at + 1];
      at += 2;
      continue;
    }
    if (character === '\n') { push(node('br', [])); at++; continue; }
    const raw = literal(source, at);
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

function write(children, escape) {
  return children.map(child => {
    if (typeof child === 'string') return escape ? child.replace(SPECIAL, '\\$&') : child;
    if (child.tag === 'br') return '\n';
    if (child.tag === 'code') {
      const mark = { inline: '$', display: '$$' }[child.attrs['data-math']] ?? '`';
      return mark + child.children.join('') + mark;
    }
    const content = write(child.children, escape);
    if (child.tag === 'a') return `[${content}](${child.attrs.href})`;
    const mark = MARKS.find(([, tag]) => tag === child.tag)[0];
    return mark + content + mark;
  }).join('');
}

/** Returns null when the nodes cannot be written in this subset without loss. */
export function inlineToMarkdown(children) {
  if (children.some(child => typeof child !== 'string' && !INLINE.has(child.tag))) return null;
  const expected = normalize(children);
  const wanted = JSON.stringify(expected);
  for (const escape of [false, true]) {
    const source = write(expected, escape);
    if (JSON.stringify(normalize(markdownToInline(source))) === wanted) return source;
  }
  return null;
}

const isInline = children => children.every(child => typeof child === 'string' || INLINE.has(child.tag));

/**
 * Editable fields of an object, in reading order: { path, kind, value }.
 * kind: 'inline' (Markdown), 'list' (one Markdown line per item), 'code' (literal) or 'segment' (one text node).
 */
export function lectureTextFields(content, path = []) {
  const { tag, children } = content;
  if (tag === 'pre') return [{ path: [...path, 0], kind: 'code', value: children[0].children.join('') }];
  if (tag === 'ul' || tag === 'ol') {
    const items = children.map(item => inlineToMarkdown(item.children));
    if (items.every(item => item !== null && !item.includes('\n'))) return [{ path, kind: 'list', value: items.join('\n') }];
  }
  if (INLINE_CONTAINERS.has(tag) && isInline(children)) {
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
  else if (kind === 'list') at(path).children = value.split('\n').map(line => node('li', markdownToInline(line)));
  else at(path).children = markdownToInline(value);
}

export const LECTURE_TEXT_KINDS = Object.freeze(['p', 'h3', 'ul', 'ol']);

/** Changes a paragraph, heading or list into another one. Returns null if some content would be lost. */
export function convertLectureText(content, tag) {
  if (![content.tag, tag].every(name => LECTURE_TEXT_KINDS.includes(name))) return null;
  const isList = name => name === 'ul' || name === 'ol';
  const items = isList(content.tag) ? content.children.map(item => item.children) : [content.children];
  if (!items.every(isInline)) return null;
  if (isList(content.tag) === isList(tag)) return node(tag, content.children);
  if (isList(tag)) {
    const lines = [[]];
    for (const child of items[0]) {
      if (child.tag === 'br') lines.push([]);
      else lines.at(-1).push(child);
    }
    return node(tag, lines.map(line => node('li', line)));
  }
  return node(tag, items.flatMap((item, index) => index ? [node('br', []), ...item] : item));
}
