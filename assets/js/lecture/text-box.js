// Text boxes as Markdown, one block or item per line, and the editable texts of every other object.
// "- a" is a bullet, "1. a" a number, "### a" a subheading and any other line a paragraph. The indentation gives the level.
// A line that ends in \ continues in the next one (a line break inside of the block), and so does an open $$equation$$.
// {align=center} at the end of a block, after a space, aligns it. Before one of those markers, \ shows it as text: "\- a".
import { LECTURE_ALIGNMENTS } from './font.js';
import { inlineOfUnits, richLinesOf, richTypeAt, setRichLines, toggleRichList, unitsOfInline } from './rich-text.js';
import {
  inlineToMarkdown, isLectureInline, isLectureList, isLectureShapeBlocks, isLectureTextBox, LECTURE_INLINE_CONTAINERS, LECTURE_LIST_LEVELS, lectureLiteral, lectureTextBox, markdownToInline,
} from './text.js';

const ITEM = /^([ \t]*)(?:([-*•])|\d{1,3}[.)])(?: |$)/;
const HEADING = /^#{1,6}(?: |$)/;
const ALIGN = new RegExp(`(?:^| )\\{align=(${LECTURE_ALIGNMENTS.join('|')})\\}$`);
const LITERAL_MARKER = /^[ \t]*\\*(?:[-*•]|\d{1,3}[.)]|#{1,6})(?: |$)/;

/** Reads the marker of a line: { type, indent, prefix, escaped }. `prefix` is the length of what comes before the text. */
function markerOf(line) {
  const item = ITEM.exec(line);
  if (item) return { type: item[2] ? 'ul' : 'ol', indent: item[1].replace(/\t/g, '  ').length, prefix: item[0].length };
  const heading = HEADING.exec(line);
  if (heading) return { type: 'h3', indent: 0, prefix: heading[0].length };
  return { type: 'p', indent: 0, prefix: 0, escaped: LITERAL_MARKER.test(line) && line.trimStart()[0] === '\\' };
}
const unescapeMarker = text => text.replace('\\', '');
const escapeMarker = text => LITERAL_MARKER.test(text) ? text.replace(/^[ \t]*/, '$&\\') : text;
/** Where the text of a line starts and ends: a mark must not touch the marker or the alignment. */
export const lectureLineBounds = line => {
  const { prefix, escaped } = markerOf(line);
  return [escaped ? /^[ \t]*\\*\S+ ?/.exec(line)[0].length : prefix, Math.max(prefix, line.length - (ALIGN.exec(line)?.[0].length ?? 0))];
};

/** Where the block that starts at `at` ends in the source. */
function endOfBlock(source, at) {
  while (at < source.length && source[at] !== '\n') {
    if (source[at] === '\\') { at += 2; continue; }
    const found = lectureLiteral(source, at);
    at = found && (source.startsWith('$$', at) || !source.slice(at, found.end).includes('\n')) ? found.end : at + 1;
  }
  return Math.min(at, source.length);
}

/** Blocks of the source: { from, to, type, depth, prefix, suffix, align, text }, with `text` as it is written. */
function blocksOf(source) {
  const blocks = [];
  let open = [];
  for (let from = 0; from <= source.length;) {
    const { type, indent, prefix, escaped } = markerOf(source.slice(from).split('\n', 1)[0]);
    const to = endOfBlock(source, from + prefix);
    const align = ALIGN.exec(source.slice(from + prefix, to));
    const suffix = align?.[0].length ?? 0;
    const text = source.slice(from + prefix, to - suffix);
    if (isLectureList(type)) while (open.length && (open.at(-1) >= indent || open.length >= LECTURE_LIST_LEVELS)) open.pop();
    else open = [];
    blocks.push({ from, to, type, depth: open.length, prefix, suffix, align: align?.[1], text: escaped ? unescapeMarker(text) : text });
    if (isLectureList(type)) open.push(indent);
    from = to + 1;
  }
  return blocks;
}

/** A break inside of a block is written "\" and a new line. Returns null when a literal has a new line that would end the block. */
function writeBreaks(text) {
  let result = '';
  for (let at = 0; at < text.length;) {
    const [character, next] = [text[at], text[at + 1]];
    if (character === '\\') {
      const last = next === undefined || next === '\n';
      result += last ? '\\\\' : character + next;
      at += last ? 1 : 2;
      continue;
    }
    if (character === '\n') { result += '\\\n'; at++; continue; }
    const end = lectureLiteral(text, at)?.end ?? at + 1;
    const part = text.slice(at, end);
    if (part.includes('\n') && !part.startsWith('$$')) return null;
    result += part;
    at = end;
  }
  return result;
}
const readBreaks = text => text.replace(/\\([^])/g, (pair, next) => next === '\n' ? '\n' : pair);

const linesOf = source => blocksOf(source).map(({ type, depth, align, text }) => ({ type, depth, ...(align ? { align } : {}), units: unitsOfInline(markdownToInline(readBreaks(text))) }));

/** Lines of rich-text.js as Markdown, and back. Returns null when they cannot be written without loss. */
export function linesToMarkdown(lines) {
  const content = lectureTextBox([]);
  setRichLines(content, lines.map(line => ({ ...line, type: line.type ?? 'p' })));
  return boxToMarkdown(content);
}
export const markdownToLines = linesOf;

const suffixOf = (align, text) => align ? `${text ? ' ' : ''}{align=${align}}` : '';
function write(blocks) {
  const counts = [];
  return blocks.map(({ type, depth, align, text: content }) => {
    const text = content + suffixOf(align, content);
    if (!isLectureList(type)) { counts.length = 0; return type === 'h3' ? `### ${text}` : escapeMarker(text); }
    counts.length = Math.min(counts.length, depth + 1);
    // Another type at the same level is another list.
    if (counts[depth]?.type !== type) counts[depth] = { type, number: 0 };
    return `${'  '.repeat(depth)}${type === 'ol' ? `${++counts[depth].number}.` : '-'} ${text}`;
  });
}

/** Returns null when the box cannot be written without loss. */
export function boxToMarkdown(content) {
  const lines = richLinesOf(content);
  if (!lines) return null;
  const blocks = lines.map(line => {
    const text = inlineToMarkdown(inlineOfUnits(line.units));
    return { ...line, text: text === null ? null : writeBreaks(text) };
  });
  if (blocks.some(({ text }) => text === null)) return null;
  const source = write(blocks).join('\n');
  const [before, after] = [lines, linesOf(source)].map(list => {
    const copy = { ...content };
    setRichLines(copy, list);
    return JSON.stringify(copy.children);
  });
  return before === after ? source : null;
}

export function setBoxMarkdown(content, source) {
  setRichLines(content, linesOf(source));
}

const wholeBox = lines => ({ lines, start: { line: 0, offset: 0 }, end: { line: lines.length - 1, offset: Infinity } });
/** Type of all the lines of a box, or null when they are different. */
export function lectureBoxType(content) {
  const lines = isLectureTextBox(content) ? richLinesOf(content) : null;
  return lines && richTypeAt(wholeBox(lines));
}

/** The button of a list on a whole box. Returns false when the box has other structures. */
export function toggleBoxList(content, type) {
  const lines = isLectureTextBox(content) ? richLinesOf(content) : null;
  if (lines) setRichLines(content, toggleRichList(wholeBox(lines), type).lines);
  return !!lines;
}
export function setBoxType(content, type) {
  setRichLines(content, richLinesOf(content).map(line => ({ ...line, type })));
}

/** The equation of a box that has nothing else, or null. */
export function lectureLoneEquation(content) {
  const [block, ...others] = isLectureTextBox(content) ? content.children : [];
  const only = !others.length && block?.tag === 'p' && block.children.length === 1 ? block.children[0] : null;
  return only?.attrs?.['data-math'] ? only : null;
}

/**
 * Editing of the lines of a box field. `action`: 'ul', 'ol', 'indent', 'outdent', 'enter' or an alignment.
 * Returns the new { value, start, end }, or null when the default behavior of the key is the right one.
 */
export function editBoxLines(value, start, end, action) {
  const blocks = blocksOf(value);
  const at = position => blocks.findIndex(({ to }) => position <= to);
  const first = at(start);
  let last = at(end);
  if (last > first && blocks[last].from === end) last--;
  const chosen = blocks.slice(first, last + 1);
  const isItem = ({ type }) => isLectureList(type);
  const fromEnd = Math.max(0, blocks[first].to - blocks[first].suffix - start);
  let focus = first;
  const level = (block, step) => {
    const index = blocks.indexOf(block);
    const above = index && isItem(blocks[index - 1]) ? blocks[index - 1].depth : -1;
    block.depth = Math.max(0, Math.min(block.depth + step, step > 0 ? above + 1 : block.depth, LECTURE_LIST_LEVELS - 1));
  };
  if (action === 'enter') {
    const [block] = chosen;
    if (start !== end || !isItem(block) || start < block.from + block.prefix) return null;
    if (block.text) {
      blocks.splice(first + 1, 0, { ...block, text: block.text.slice(block.text.length - fromEnd) });
      block.text = block.text.slice(0, block.text.length - fromEnd);
      focus++;
    } else if (block.depth) level(block, -1);
    else block.type = 'p';
  } else if (action === 'indent' || action === 'outdent') {
    if (!chosen.some(isItem)) return null;
    for (const block of chosen) if (isItem(block)) level(block, action === 'indent' ? 1 : -1);
  } else if (LECTURE_ALIGNMENTS.includes(action)) for (const block of chosen) block.align = action;
  else {
    const type = chosen.every(block => block.type === action) ? 'p' : action;
    for (const block of chosen) {
      if (block.type === 'p') block.text = block.text.trimStart();
      block.type = type;
    }
  }
  // Levels closed by a paragraph, or left without the item above, start again.
  const open = [];
  for (const block of blocks) {
    if (!isItem(block)) { open.length = block.depth = 0; continue; }
    while (open.length && open.at(-1) >= block.depth) open.pop();
    open.push(block.depth);
    block.depth = open.length - 1;
  }
  const lines = write(blocks);
  const offset = index => lines.slice(0, index).reduce((sum, line) => sum + line.length + 1, 0);
  const next = lines.join('\n');
  if (start !== end) return { value: next, start: offset(first), end: offset(last) + lines[last].length };
  const place = offset(focus) + lines[focus].length - suffixOf(blocks[focus].align, blocks[focus].text).length;
  const caret = Math.max(place - blocks[focus].text.length, place - fromEnd);
  return { value: next, start: caret, end: caret };
}

/**
 * Editable fields of an object, in reading order: { path, kind, value }.
 * kind: 'box' (Markdown, one block per line), 'inline' (Markdown), 'code' (literal) or 'segment' (one text node).
 */
export function lectureTextFields(content, path = []) {
  const { tag, children } = content;
  if (tag === 'pre') return [{ path: [...path, 0], kind: 'code', value: children[0].children.join('') }];
  if (isLectureTextBox(content) || isLectureShapeBlocks(content)) {
    const value = boxToMarkdown(content);
    if (value !== null) return [{ path, kind: 'box', value }];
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
  else if (kind === 'box') setBoxMarkdown(at(path), value);
  else at(path).children = markdownToInline(value);
}
