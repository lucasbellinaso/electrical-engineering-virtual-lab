// Automatic formatter of the .evlm model language (docs/evlm/README.md): tree -> text in the recommended form. Two-space indentation,
// one statement per line, a call that does not fit (or holds comments) broken with one argument per line and a trailing comma, spaces
// around comparisons, + and -, none around * / ^, lists with ", " (a row of plain numbers keeps spaces: [0 0; 15 -20]). Comments and the
// blank lines between groups are kept; fence text is only re-indented. Same input, same output, and formatting twice changes nothing.
// A text with syntax errors is returned unchanged, with the errors. Pure module.

import { parseEvlm } from './parser.js';

const SPACED = new Set(['==', '~=', '<', '<=', '>', '>=', '&&', '||', '+', '-']);
const quote = (s) => `'${String(s).replace(/'/g, "''")}'`;
const literal = (n) => n.type === 'number' || (n.type === 'unary' && n.value.type === 'number');

/** One expression as text, on one line. */
export function formatExpr(n) {
  switch (n.type) {
    case 'number': return n.raw;
    case 'string': return quote(n.value);
    case 'name': return n.name;
    case 'member': return `${formatExpr(n.object)}.${n.name}`;
    case 'group': return `(${formatExpr(n.value)})`;
    case 'unary': return n.op + formatExpr(n.value);
    case 'binary': return SPACED.has(n.op) ? `${formatExpr(n.left)} ${n.op} ${formatExpr(n.right)}` : `${formatExpr(n.left)}${n.op}${formatExpr(n.right)}`;
    case 'call': return `${typeof n.callee === 'string' ? n.callee : formatExpr(n.callee)}(${argTexts(n).join(', ')})`;
    case 'list': return `[${n.rows.map((row) => row.map(formatExpr).join(row.every(literal) ? ' ' : ', ')).join('; ')}]`;
    case 'map': return `{${n.entries.map((e) => `${e.key}: ${formatExpr(e.value)}`).join(', ')}}`;
    default: return '';
  }
}
const argTexts = (call) => [...call.args.map(formatExpr), ...call.kwargs.map((k) => `${k.name}=${formatExpr(k.value)}`)];

/**
 * Format an .evlm text. Options: width (longest line before a call is broken, comments not counted; default 120), lang (messages).
 * Returns {text, changed, errors}; with syntax errors, text is the input as it was.
 */
export function formatEvlm(text, {width = 120, lang = 'pt-BR'} = {}) {
  const source = String(text ?? '').replace(/\r\n?/g, '\n');
  const tree = parseEvlm(source, {lang});
  if (tree.errors.length || !tree.model) return {text: source, changed: false, errors: tree.errors};
  const lines = source.split('\n'), out = [];
  const byLine = new Map();
  for (const c of tree.comments) {
    const whole = /^\s*/.exec(lines[c.line - 1])[0].length + 1 === c.col;
    if (!byLine.has(c.line)) byLine.set(c.line, []);
    byLine.get(c.line).push({...c, whole, used: false});
  }
  const take = (line, filter = () => true) => {
    const list = (byLine.get(line) ?? []).filter((c) => !c.used && filter(c));
    for (const c of list) c.used = true;
    return list.map((c) => c.text.trim());
  };
  const trailing = (line) => take(line, (c) => !c.whole).join(' ');
  const pad = (depth) => '  '.repeat(depth);
  let pendingBlank = false;
  // Lines are {code, comment}; a fence body line is {raw}. Trailing comments are aligned at the end (see align()).
  const emit = (code, comment = '') => {
    if (pendingBlank && out.length && out[out.length - 1].raw !== '') out.push({raw: ''});
    pendingBlank = false;
    out.push({code: code.replace(/\s+$/, ''), comment});
  };
  // Whole-line comments and blank lines strictly between two source lines, at a depth.
  const gap = (from, to, depth) => {
    for (let l = from + 1; l < to; l++) {
      if (!lines[l - 1]?.trim()) { pendingBlank = true; continue; }
      for (const c of take(l, (c) => c.whole)) emit(pad(depth) + c);
    }
  };
  const join2 = (a, b) => [a, b].filter(Boolean).join(' ');
  const openBlock = () => { pendingBlank = false; };
  const closeBlock = () => { pendingBlank = false; };

  function statement(s, depth) {
    const head = `${pad(depth)}${s.name}${s.index ? `(${s.index.map(formatExpr).join(', ')})` : ''} = `;
    const one = head + formatExpr(s.value);
    const inner = s.value.type === 'call' && [...Array(Math.max(0, s.endLine - s.line)).keys()].some((k) => (byLine.get(s.line + k) ?? []).length)
      || (s.value.type === 'call' && s.endLine > s.line && (byLine.get(s.endLine) ?? []).some((c) => c.whole));
    if (s.value.type !== 'call' || (one.length <= width && !inner)) { emit(one, join2(trailing(s.line), s.endLine > s.line ? trailing(s.endLine) : '')); return; }
    const call = s.value, callee = typeof call.callee === 'string' ? call.callee : formatExpr(call.callee);
    emit(`${head}${callee}(`, trailing(s.line));
    const parts = [...call.args.map((a) => ({line: a.line, text: formatExpr(a)})), ...call.kwargs.map((k) => ({line: k.line, text: `${k.name}=${formatExpr(k.value)}`}))];
    let prev = s.line;
    parts.forEach((part, i) => {
      for (let l = prev + 1; l <= part.line; l++) for (const c of take(l, (c) => c.whole)) emit(pad(depth + 1) + c);
      const lastOnLine = !parts.slice(i + 1).some((q) => q.line === part.line);
      emit(`${pad(depth + 1)}${part.text},`, lastOnLine && part.line !== s.line ? trailing(part.line) : '');
      prev = Math.max(prev, part.line);
    });
    for (let l = prev + 1; l < s.endLine; l++) for (const c of take(l)) emit(pad(depth + 1) + c);
    emit(`${pad(depth)})`, trailing(s.endLine));
  }
  function fence(f, depth) {
    emit(`${pad(depth)}${'`'.repeat(f.ticks)}${f.info}`);
    for (const l of f.text.split('\n')) out.push({raw: l.trim() ? pad(depth) + l.replace(/\s+$/, '') : ''});
    if (f.text === '') out.pop();
    out.push({raw: pad(depth) + '`'.repeat(f.ticks)});
  }
  function items(list, depth, from, to) {
    let prev = from;
    openBlock();
    for (const it of list) {
      gap(prev, it.line, depth);
      item(it, depth);
      prev = it.endLine ?? it.line;
    }
    gap(prev, to, depth);
    closeBlock();
  }
  function item(it, depth) {
    switch (it.type) {
      case 'statement': statement(it, depth); break;
      case 'fence': fence(it, depth); break;
      case 'section':
        emit(`${pad(depth)}${it.name}`, trailing(it.line));
        items(it.statements, depth + 1, it.line, it.endLine);
        emit(`${pad(depth)}end`, trailing(it.endLine));
        break;
      case 'for': {
        const r = it.range;
        emit(`${pad(depth)}for ${it.variable} = ${formatExpr(r.start)}:${r.step ? `${formatExpr(r.step)}:` : ''}${formatExpr(r.stop)}`, trailing(it.line));
        items(it.statements, depth + 1, it.line, it.endLine);
        emit(`${pad(depth)}end`, trailing(it.endLine));
        break;
      }
      case 'variants': {
        emit(`${pad(depth)}variants ${it.param}`, trailing(it.line));
        let prev = it.line;
        openBlock();
        it.cases.forEach((c, i) => {
          gap(prev, c.line, depth + 1);
          emit(`${pad(depth + 1)}case ${formatExpr(c.value)}`, trailing(c.line));
          const stop = i + 1 < it.cases.length ? it.cases[i + 1].line : it.endLine;
          const last = c.items.length ? c.items[c.items.length - 1] : null;
          items(c.items, depth + 2, c.line, last ? (last.endLine ?? last.line) + 1 : c.line + 1);
          prev = last ? (last.endLine ?? last.line) : c.line;
          if (i + 1 === it.cases.length) gap(prev, stop, depth + 2);
        });
        closeBlock();
        emit(`${pad(depth)}end`, trailing(it.endLine));
        break;
      }
      case 'model':
        emit(`${pad(depth)}model ${it.name}`, trailing(it.line));
        items(it.items, depth + 1, it.line, it.endLine);
        emit(`${pad(depth)}end`, trailing(it.endLine));
        break;
      default: break;
    }
  }

  const versionLine = tree.version !== null ? lines.findIndex((l) => /^\s*evlm\b/.test(l)) + 1 : 0;
  gap(0, versionLine || tree.model.line, 0);
  if (versionLine) emit(`evlm ${tree.version}`, trailing(versionLine));
  gap(versionLine, tree.model.line, 0);
  item(tree.model, 0);
  gap(tree.model.endLine, lines.length + 1, 0);
  const result = align(out, width).join('\n').replace(/\n+$/, '') + '\n';
  return {text: result, changed: result !== source, errors: []};
}

/** Trailing comments of consecutive lines at the same indentation start in one column (two spaces after the longest code of the run),
 * unless that column would pass 100; then each comment sits two spaces after its own code. */
function align(entries, width) {
  const text = [];
  const indent = (e) => /^\s*/.exec(e.code)[0].length;
  for (let i = 0; i < entries.length;) {
    const e = entries[i];
    if (e.raw !== undefined) { text.push(e.raw); i++; continue; }
    let j = i;
    while (j < entries.length && entries[j].raw === undefined && entries[j].code && indent(entries[j]) === indent(e)) j++;
    const run = entries.slice(i, Math.max(j, i + 1));
    const withComment = run.filter((r) => r.comment);
    const col = Math.max(0, ...withComment.map((r) => r.code.length)) + 2;
    for (const r of run) text.push(r.comment ? (col <= Math.min(100, width) ? r.code.padEnd(col) : `${r.code}  `) + r.comment : r.code);
    i += run.length;
  }
  return text;
}
