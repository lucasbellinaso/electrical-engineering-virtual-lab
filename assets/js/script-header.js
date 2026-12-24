/**
 * What a script says of itself in the comments it starts with (docs/SCRIPT-STUDIO.md, "Dados do trabalho"): lines MATLAB and GNU Octave read as comments.
 *
 *   % @title Comparação entre dois controladores
 *   % @author Nome Sobrenome; institution=Universidade; orcid=0000-0002-1825-0097
 *   % @version 1.0.0
 *   % @license CC-BY-4.0
 *   % @publication authors=Nome; Nome; title=…; year=2027; venue=…; doi=…; url=…; repository=…
 *   % @reference AUTOR. Título. Ano. DOI: …
 *   % @tested eevl=1.0.0; date=2026-12-23
 *   % @file data/experimental.csv sha256=…
 *
 *   readHeader(text) -> {title, work: {authors?, version?, license?, publication?} | null, references: [], tested: {version, date} | null, files: [{path, sha256}]}
 *   writeHeader(text, {title, work}) -> the text with those lines (the other lines, @reference, @tested and @file included, stay as they are)
 *
 * Only the block of comments and empty lines before the first statement is read. It is text: nothing in it runs or becomes markup.
 * @module script-header
 */
import { PAPER_ARGS, PERSON_ARGS, personOf } from './evlm/work.js';

const LINE = /^\s*%+\s*@([a-z]+)\b[ \t]*(.*)$/i, OURS = new Set(['title', 'author', 'version', 'license', 'publication']);
const clean = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();
/** The lines of the block, as [first, last): comments and empty lines, up to the first line of code. A block comment (%{ … %}) is code here: it is not read. */
function blockEnd(lines) { let n = 0; while (n < lines.length && /^\s*(%(?!\{)|$)/.test(lines[n])) n++; return n; }
/** `a=1; b=2` for the names that are known; what comes before the first of them is `rest`. A `;` in a value stays when no known name follows it. */
function fields(text, names) {
  const at = [...text.matchAll(new RegExp(`(?:^|;)\\s*(${names.join('|')})\\s*=`, 'g'))], out = {};
  at.forEach((m, i) => { const v = clean(text.slice(m.index + m[0].length, at[i + 1]?.index)).replace(/;$/, '').trim(); if (v) out[m[1]] = v; });
  return { rest: clean(text.slice(0, at[0]?.index ?? text.length)).replace(/;$/, '').trim(), out };
}

export function readHeader(text) {
  const lines = String(text ?? '').replace(/^\uFEFF/, '').split(/\r\n?|\n/), work = {}, authors = [], references = [], files = [];
  let title = '', tested = null;
  for (const line of lines.slice(0, blockEnd(lines))) {
    const m = LINE.exec(line); if (!m || !clean(m[2])) continue;
    const key = m[1].toLowerCase(), value = clean(m[2]);
    if (key === 'title') title ||= value;
    else if (key === 'author') { const { rest, out } = fields(value, PERSON_ARGS); if (rest) authors.push(Object.keys(out).length ? { name: rest, ...Object.fromEntries(PERSON_ARGS.filter((k) => out[k]).map((k) => [k, out[k]])) } : rest); }
    else if (key === 'version' || key === 'license') work[key] ??= value;
    else if (key === 'publication') { const { out } = fields(value, PAPER_ARGS); if (Object.keys(out).length) work.publication ??= out; }
    else if (key === 'reference') references.push(value);
    else if (key === 'file') { const f = /^(.+?)(?:\s+sha256=([0-9a-f]{64}))?$/i.exec(value); if (!files.some((x) => x.path === f[1])) files.push({ path: f[1], sha256: (f[2] ?? '').toLowerCase() }); }
    else if (key === 'tested') { const { out } = fields(value, ['eevl', 'date']); if (out.eevl) tested ??= { version: out.eevl, ...(out.date ? { date: out.date } : {}) }; }
  }
  if (authors.length) work.authors = authors;
  return { title, work: Object.keys(work).length ? work : null, references, tested, files };
}

const pairs = (o, names) => names.filter((k) => clean(o?.[k])).map((k) => `${k}=${clean(o[k])}`);
/** The lines for `title` and `work`, in the order of the header. */
function linesOf({ title, work }) {
  const p = pairs(work?.publication, PAPER_ARGS), out = [];
  if (clean(title)) out.push(`% @title ${clean(title)}`);
  for (const a of work?.authors ?? []) { const person = personOf(a); if (clean(person.name)) out.push(`% @author ${[clean(person.name), ...pairs(person, PERSON_ARGS)].join('; ')}`); }
  for (const k of ['version', 'license']) if (clean(work?.[k])) out.push(`% @${k} ${clean(work[k])}`);
  if (p.length) out.push(`% @publication ${p.join('; ')}`);
  return out;
}
export function writeHeader(text, data) {
  const br = /\r\n/.test(text) ? '\r\n' : '\n', lines = String(text).split(/\r\n|\r|\n/), end = blockEnd(lines), mine = (l) => { const m = LINE.exec(l); return !!m && OURS.has(m[1].toLowerCase()); };
  const first = lines.slice(0, end).findIndex(mine), kept = lines.filter((l, i) => i >= end || !mine(l)), next = linesOf(data);
  const at = first >= 0 ? first : 0;
  if (first < 0 && next.length && kept.length && clean(kept[0]) && !/^\s*%/.test(kept[0])) next.push('');   // apart from the code
  return [...kept.slice(0, at), ...next, ...kept.slice(at)].join(br);
}
