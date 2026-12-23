// Reader of the .evlm model language, version 1.0 candidate (docs/evlm/GRAMATICA.md, docs/evlm/README.md).
// Text -> syntax tree with the line and column of every node. Only syntax is checked here (code E113, plus E105 for argument order and
// repeated names); names, pins and types are the semantic validator's job. Errors are collected, not thrown: the reader skips to the next
// line and goes on, so one pass reports every problem. Pure module, no DOM: runs in the page, in workers and in Node tests.

export const EVLM_VERSION = 1;
/** Sections whose lines are all `name = kind(...)`. */
export const EVLM_SECTIONS = Object.freeze(['ports', 'requirements', 'constants', 'parameters', 'states', 'scenarios', 'probes', 'files', 'netlist', 'checks',
  'external', 'layout', 'wires', 'drawings']);
const SECTION = new Set(EVLM_SECTIONS);
/** Sections reserved for later versions (equations, events, initialization, state machines, physical domains): read and kept as text,
 * reported as not supported yet (E114). Their blocks nest by these words at the start of a line. */
export const EVLM_RESERVED = Object.freeze(['equations', 'events', 'initial', 'statemachine', 'domain']);
const RESERVED_OPENERS = new Set(['state', 'entry', 'exit', 'during', 'when', 'for', 'if', 'while', 'function']);

const MESSAGES = {
  'pt-BR': {
    version: 'A primeira linha deve ser "evlm 1".', versionTooNew: 'Este arquivo é da versão {version} da linguagem; esta página lê até a versão {max}.',
    hashComment: 'Comentário começa com %, não com #.', pythonBool: 'Use {fix} (minúsculo), como no EEVL Scripts.',
    siSuffix: 'Sufixo de unidade não é aceito: use notação científica, como {fix}.', listBraces: 'Listas usam colchetes: [{items}]. Chaves só em associações {nome: valor}.',
    unclosedFence: 'Cerca de código aberta aqui e não fechada: feche com uma linha só com {ticks}.', unclosed: 'Falta fechar {open} aberto na linha {line}.',
    unexpectedClose: '{close} sem o par de abertura.', expected: 'Esperado {what}, encontrado {found}.', unexpectedEnd: 'O arquivo terminou antes de fechar {what}.',
    positionalAfterKeyword: 'Argumento posicional depois de um nomeado: ponha os posicionais primeiro.', duplicateKeyword: 'O argumento {name} aparece duas vezes.',
    duplicateKey: 'A chave {name} aparece duas vezes na associação.', badString: 'Texto sem a aspa de fechamento.', badChar: 'Caractere inesperado: {char}.',
    lineAfter: 'Sobrou texto depois do fim da linha: {found}.', modelOutside: 'Submodelo só pode ficar dentro de um model.',
    notSupportedYet: 'A seção {name} está reservada para uma versão futura do .evlm e ainda não é simulada.', forOutside: 'for só pode ficar dentro de uma seção (como netlist).', caseOutside: 'case só pode ficar dentro de variants.', headerPorts: 'As portas ficam só em ports: escreva "model {name}" sem a lista entre parênteses.',
  },
  en: {
    version: 'The first line must be "evlm 1".', versionTooNew: 'This file is from version {version} of the language; this page reads up to version {max}.',
    hashComment: 'Comments start with %, not #.', pythonBool: 'Use {fix} (lowercase), as in EEVL Scripts.',
    siSuffix: 'Unit suffixes are not accepted: use scientific notation, such as {fix}.', listBraces: 'Lists use square brackets: [{items}]. Braces only for maps {name: value}.',
    unclosedFence: 'Code fence opened here and never closed: close it with a line holding only {ticks}.', unclosed: '{open} opened on line {line} is not closed.',
    unexpectedClose: '{close} without its opening pair.', expected: 'Expected {what}, found {found}.', unexpectedEnd: 'The file ended before closing {what}.',
    positionalAfterKeyword: 'Positional argument after a named one: put the positional ones first.', duplicateKeyword: 'The argument {name} appears twice.',
    duplicateKey: 'The key {name} appears twice in the map.', badString: 'Text without its closing quote.', badChar: 'Unexpected character: {char}.',
    lineAfter: 'Text left after the end of the line: {found}.', modelOutside: 'A submodel can only be inside a model.',
    notSupportedYet: 'The section {name} is reserved for a future version of .evlm and is not simulated yet.', forOutside: 'for can only be inside a section (such as netlist).', caseOutside: 'case can only be inside variants.', headerPorts: 'Ports go only in ports: write "model {name}" without the list in parentheses.',
  },
  es: {
    version: 'La primera línea debe ser "evlm 1".', versionTooNew: 'Este archivo es de la versión {version} del lenguaje; esta página lee hasta la versión {max}.',
    hashComment: 'Los comentarios empiezan con %, no con #.', pythonBool: 'Use {fix} (minúscula), como en EEVL Scripts.',
    siSuffix: 'No se aceptan sufijos de unidad: use notación científica, como {fix}.', listBraces: 'Las listas usan corchetes: [{items}]. Llaves solo en asociaciones {nombre: valor}.',
    unclosedFence: 'Bloque de código abierto aquí y no cerrado: ciérrelo con una línea que solo tenga {ticks}.', unclosed: 'Falta cerrar {open} abierto en la línea {line}.',
    unexpectedClose: '{close} sin su par de apertura.', expected: 'Se esperaba {what}, se encontró {found}.', unexpectedEnd: 'El archivo terminó antes de cerrar {what}.',
    positionalAfterKeyword: 'Argumento posicional después de uno con nombre: ponga primero los posicionales.', duplicateKeyword: 'El argumento {name} aparece dos veces.',
    duplicateKey: 'La clave {name} aparece dos veces en la asociación.', badString: 'Texto sin la comilla de cierre.', badChar: 'Carácter inesperado: {char}.',
    lineAfter: 'Sobró texto después del fin de la línea: {found}.', modelOutside: 'Un submodelo solo puede estar dentro de un model.',
    notSupportedYet: 'La sección {name} está reservada para una versión futura de .evlm y todavía no se simula.', forOutside: 'for solo puede estar dentro de una sección (como netlist).', caseOutside: 'case solo puede estar dentro de variants.', headerPorts: 'Los puertos van solo en ports: escriba "model {name}" sin la lista entre paréntesis.',
  },
};
const WORDS = {
  'pt-BR': {eof: 'fim do arquivo', eol: 'fim da linha', fence: 'cerca de código', value: 'um valor', name: 'um nome', modelName: 'o nome do modelo',
    paramName: 'o nome do parâmetro', item: 'uma seção, um nome ou uma cerca', commaParen: '"," ou ")"', commaBrace: '"," ou "}"', caseEnd: '"case" ou "end"', or: 'ou'},
  en: {eof: 'end of file', eol: 'end of line', fence: 'code fence', value: 'a value', name: 'a name', modelName: 'the model name',
    paramName: 'the parameter name', item: 'a section, a name or a fence', commaParen: '"," or ")"', commaBrace: '"," or "}"', caseEnd: '"case" or "end"', or: 'or'},
  es: {eof: 'fin del archivo', eol: 'fin de la línea', fence: 'bloque de código', value: 'un valor', name: 'un nombre', modelName: 'el nombre del modelo',
    paramName: 'el nombre del parámetro', item: 'una sección, un nombre o un bloque de código', commaParen: '"," o ")"', commaBrace: '"," o "}"', caseEnd: '"case" o "end"', or: 'o'},
};
const KIND_CODE = {positionalAfterKeyword: 'E105', duplicateKeyword: 'E105', duplicateKey: 'E105', notSupportedYet: 'E114'};

/** Message text of a diagnostic in a language (pt-BR, en, es; falls back to en). */
export function evlmMessage(kind, params = {}, lang = 'pt-BR') {
  const table = MESSAGES[lang] || MESSAGES.en;
  return String(table[kind] ?? MESSAGES.en[kind] ?? kind).replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));
}

const SUFFIX = {f: 'e-15', p: 'e-12', n: 'e-9', u: 'e-6', µ: 'e-6', m: 'e-3', k: 'e3', K: 'e3', M: 'e6', meg: 'e6', Meg: 'e6', MEG: 'e6', G: 'e9', g: 'e9', T: 'e12'};
const CLOSE = {'(': ')', '[': ']', '{': '}'};
const OPS = ['==', '~=', '!=', '<=', '>=', '&&', '||', '.*', './', '.^', '.', '+', '-', '*', '/', '^', '<', '>', '~', '!', '=', ':', ',', ';', '(', ')', '[', ']', '{', '}'];

/**
 * Tokens of the text outside fences. Newlines are tokens only at bracket depth 0 (a call, list or map may span lines); inside square brackets
 * a newline that does not follow a comma or semicolon is a row break, as in EEVL Scripts. Fences become one token each, with their raw text.
 */
function tokenize(text, report) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n'), tokens = [], comments = [], stack = [];
  // offset of each line in the original text (line breaks \n, \r\n or \r), so spans point at the exact characters of the file
  const lineStart = [0];
  for (const m of text.matchAll(/\r\n|\r|\n/g)) lineStart.push(m.index + m[0].length);
  const off = (line, col) => lineStart[line - 1] + col - 1;
  const push = (type, value, line, col, extra) => tokens.push({type, value, line, col, start: off(line, col), end: off(line, col) + String(extra?.raw ?? value).length, ...extra});
  for (let li = 0; li < lines.length; li++) {
    const src = lines[li], line = li + 1;
    const fence = stack.length === 0 && /^(\s*)(`{3,})(.*)$/.exec(src);
    if (fence) {
      const ticks = fence[2].length, info = fence[3].trim(), body = [];
      let end = li + 1;
      while (end < lines.length && !new RegExp(`^\\s*\`{${ticks},}\\s*$`).test(lines[end])) body.push(lines[end++]);
      if (end >= lines.length) report('unclosedFence', line, fence[1].length + 1, {ticks: '`'.repeat(ticks)});
      const last = Math.min(end, lines.length - 1);
      push('fence', info, line, fence[1].length + 1, {ticks, text: dedent(body), endLine: Math.min(end, lines.length) + 1});
      tokens[tokens.length - 1].end = lineStart[last] + lines[last].length;
      if (stack.length === 0) push('nl', '\n', line, src.length + 1, {raw: ''});
      li = end;
      continue;
    }
    const reserved = stack.length === 0 && new RegExp(`^(\\s*)(${EVLM_RESERVED.join('|')})\\b(?!\\s*=)(.*)$`).exec(src);
    if (reserved) {
      let depth = 0, end = li + 1;
      for (; end < lines.length; end++) {
        const word = /^\s*([A-Za-z_]\w*)/.exec(lines[end].replace(/%.*$/, ''))?.[1];
        if (word === 'end') { if (depth === 0) break; depth--; } else if (RESERVED_OPENERS.has(word)) depth++;
      }
      const last = Math.min(end, lines.length - 1);
      push('reserved', reserved[2], line, reserved[1].length + 1, {head: reserved[3].replace(/%.*$/, '').trim(),
        text: lines.slice(li + 1, end).join('\n'), endLine: last + 1});
      tokens[tokens.length - 1].end = lineStart[last] + lines[last].length;
      push('nl', '\n', line, src.length + 1, {raw: ''});
      li = end;
      continue;
    }
    let i = 0, spaced = true;
    while (i < src.length) {
      const c = src[i], col = i + 1;
      if (c === ' ' || c === '\t') { i++; spaced = true; continue; }
      if (c === '%') { comments.push({line, col, text: src.slice(i), depth: stack.length, span: [off(line, col), off(line, col) + src.length - i]}); break; }
      if (c === '#') { report('hashComment', line, col); comments.push({line, col, text: src.slice(i), depth: stack.length, span: [off(line, col), off(line, col) + src.length - i]}); break; }
      const top = stack[stack.length - 1];
      if (c === "'" || c === '"') {
        let j = i + 1, value = '', closed = false;
        while (j < src.length) {
          if (src[j] === c) { if (src[j + 1] === c) { value += c; j += 2; continue; } closed = true; j++; break; }
          value += src[j++];
        }
        if (!closed) report('badString', line, col);
        push('string', value, line, col, {spaced, raw: src.slice(i, j)}); i = j; spaced = false; continue;
      }
      const num = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?([A-Za-zµ]\w*)?/.exec(src.slice(i));
      if (num && /[\d.]/.test(c) && (c !== '.' || /\d/.test(src[i + 1] ?? ''))) {
        if (num[3]) report('siSuffix', line, col, {fix: suffixFix(num[1], num[3])});
        push('number', num[1] + (num[2] ?? ''), line, col, {spaced, raw: num[0]}); i += num[0].length; spaced = false; continue;
      }
      const word = /^[A-Za-z_]\w*(\.[A-Za-z_]\w*)*/.exec(src.slice(i));
      if (word) {
        if (word[0] === 'True' || word[0] === 'False') report('pythonBool', line, col, {fix: word[0].toLowerCase()});
        push('ident', word[0], line, col, {spaced}); i += word[0].length; spaced = false; continue;
      }
      const op = OPS.find((o) => src.startsWith(o, i));
      if (!op) { report('badChar', line, col, {char: c}); i++; continue; }
      if (op in CLOSE) stack.push({open: op, line, col});
      else if (op === ')' || op === ']' || op === '}') {
        if (top && CLOSE[top.open] === op) stack.pop();
        else report('unexpectedClose', line, col, {close: op});
      }
      push('op', op, line, col, {spaced, tight: src[i + op.length] !== ' ' && src[i + op.length] !== '\t'});
      i += op.length; spaced = false;
    }
    const top = stack[stack.length - 1];
    if (!top) push('nl', '\n', line, src.length + 1, {raw: ''});
    else if (top.open === '[') {
      const last = tokens[tokens.length - 1];
      if (!(last && last.type === 'op' && (last.value === ',' || last.value === ';' || last.value === '['))) push('op', ';', line, src.length + 1, {spaced: true, row: true, raw: ''});
    }
  }
  for (const open of stack) report('unclosed', open.line, open.col, {open: open.open, line: open.line});
  push('eof', '', lines.length, (lines[lines.length - 1] ?? '').length + 1, {raw: ''});
  return {tokens, comments};
}

function suffixFix(mantissa, suffix) {
  const split = /^([A-Za-zµ]+?)(\d+)$/.exec(suffix);   // 4u7 -> 4.7e-6
  if (split && (split[1] in SUFFIX)) return `${mantissa}.${split[2]}${SUFFIX[split[1]]}`;
  const exp = SUFFIX[suffix] ?? SUFFIX[suffix.toLowerCase()] ?? SUFFIX[suffix[0]];
  return exp ? `${mantissa}${exp}` : `${mantissa}e3`;
}

function dedent(lines) {
  const indents = lines.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)[0].length);
  const cut = indents.length ? Math.min(...indents) : 0;
  return lines.map((l) => l.slice(cut)).join('\n');
}

const PREC = {'||': 1, '&&': 2, '==': 3, '~=': 3, '!=': 3, '<': 3, '<=': 3, '>': 3, '>=': 3, '+': 4, '-': 4, '*': 5, '/': 5, '.*': 5, './': 5, '^': 7, '.^': 7};

/**
 * Parse an .evlm text. Options: lang (messages), fragment (no version line and no model: a sequence of items, as in the snippets of the
 * reference). Returns {version, model, items (fragment), comments, errors: [{code, kind, line, col, message}]}.
 */
export function parseEvlm(text, {lang = 'pt-BR', fragment = false} = {}) {
  const errors = [];
  const report = (kind, line, col, params = {}) => errors.push({code: KIND_CODE[kind] ?? 'E113', kind, line, col, params, message: evlmMessage(kind, params, lang)});
  const {tokens, comments} = tokenize(String(text ?? ''), report);
  let p = 0;
  const peek = (k = 0) => tokens[Math.min(p + k, tokens.length - 1)];
  let lastEnd = 0;   // end offset of the last token consumed (newlines and the end of file do not count)
  const next = () => { const t = tokens[Math.min(p++, tokens.length - 1)]; if (t.type !== 'nl' && t.type !== 'eof') lastEnd = t.end; return t; };
  /** `span: [start, end]`: the exact characters of the node in the original text, up to the last token consumed. */
  const fin = (node, start) => { node.span = [start, lastEnd]; return node; };
  const is = (type, value, t = peek()) => t.type === type && (value === undefined || t.value === value);
  const W = WORDS[lang] || WORDS.en;
  const show = (t) => (t.type === 'eof' ? W.eof : t.type === 'nl' ? W.eol : t.type === 'fence' ? W.fence : JSON.stringify(t.value));
  const fail = (what, t = peek()) => { report(t.type === 'eof' ? 'unexpectedEnd' : 'expected', t.line, t.col, {what, found: show(t)}); throw SKIP; };
  const expect = (type, value, what) => (is(type, value) ? next() : fail(what ?? JSON.stringify(value ?? type)));
  const skipLine = () => { while (!is('nl') && !is('eof')) next(); if (is('nl')) next(); };
  const blank = () => { while (is('nl')) next(); };
  const endLine = () => {
    if (is('nl')) { next(); return; }
    if (is('eof')) return;
    const t = peek(); report('lineAfter', t.line, t.col, {found: show(t)}); throw SKIP;
  };
  const at = (t) => ({line: t.line, col: t.col});

  // ---- expressions ----
  function expr(min = 0) {
    let left = unary();
    for (;;) {
      const t = peek();
      if (t.type !== 'op' || !(t.value in PREC) || PREC[t.value] <= min) break;
      if (inMatrix && t.spaced && t.tight && (t.value === '+' || t.value === '-')) break;   // [1 -2]: two elements; [1 - 2]: one
      next();
      const right = expr(t.value === '^' || t.value === '.^' ? PREC[t.value] - 1 : PREC[t.value]);
      left = fin({type: 'binary', op: t.value === '!=' ? '~=' : t.value, left, right, ...at(t)}, left.span[0]);
    }
    return left;
  }
  function unary() {
    const t = peek();
    if (is('op', '-') || is('op', '+') || is('op', '~') || is('op', '!')) { next(); return fin({type: 'unary', op: t.value === '!' ? '~' : t.value, value: expr(6), ...at(t)}, t.start); }
    return postfix(primary());
  }
  function postfix(node) {
    for (;;) {
      if (is('op', '(') && !(inMatrix && peek().spaced)) { node = callArgs(node); continue; }
      // S(2).p: a pin of one instance of an array (wires); the dot touches both sides
      if (is('op', '.') && !peek().spaced && node.type === 'call' && peek(1).type === 'ident' && !peek(1).spaced) {
        next(); const name = next();
        node = fin({type: 'member', object: node, name: name.value, ...at(name)}, node.span[0]);
        continue;
      }
      return node;
    }
  }
  let inMatrix = false;
  function primary() {
    const t = peek();
    if (t.type === 'number') { next(); return fin({type: 'number', value: Number(t.value), raw: t.value, ...at(t)}, t.start); }
    if (t.type === 'string') { next(); return fin({type: 'string', value: t.value, ...at(t)}, t.start); }
    if (t.type === 'ident') { next(); return fin({type: 'name', name: t.value, ...at(t)}, t.start); }
    if (is('op', '(')) { next(); const saved = inMatrix; inMatrix = false; const e = expr(); inMatrix = saved; expect('op', ')', '")"'); return fin({type: 'group', value: e, ...at(t)}, t.start); }
    if (is('op', '[')) return list();
    if (is('op', '{')) return map();
    return fail(W.value);
  }
  function callArgs(callee) {
    const open = next(), args = [], kwargs = [], seen = new Set();
    const saved = inMatrix; inMatrix = false;
    while (!is('op', ')')) {
      if (is('eof')) fail('")"');
      const t = peek();
      if (t.type === 'ident' && !t.value.includes('.') && is('op', '=', peek(1))) {
        next(); next();
        if (seen.has(t.value)) report('duplicateKeyword', t.line, t.col, {name: t.value});
        seen.add(t.value);
        kwargs.push(fin({name: t.value, value: expr(), ...at(t)}, t.start));
      } else {
        if (kwargs.length) report('positionalAfterKeyword', t.line, t.col);
        args.push(expr());
      }
      if (is('op', ',')) next(); else if (!is('op', ')')) fail(W.commaParen);
    }
    next(); inMatrix = saved;
    return fin({type: 'call', callee: callee.type === 'name' ? callee.name : callee, args, kwargs, ...at(callee.line ? callee : open)}, callee.span?.[0] ?? open.start);
  }
  function list() {
    const open = next(), rows = [[]];
    const saved = inMatrix; inMatrix = true;
    while (!is('op', ']')) {
      if (is('eof')) { inMatrix = saved; fail('"]"'); }
      if (is('op', ';')) { next(); if (rows[rows.length - 1].length) rows.push([]); continue; }
      if (is('op', ',')) { next(); continue; }
      rows[rows.length - 1].push(expr());
    }
    next(); inMatrix = saved;
    if (!rows[rows.length - 1].length) rows.pop();
    return fin({type: 'list', rows, ...at(open)}, open.start);
  }
  function map() {
    const open = next(), entries = [], seen = new Set();
    const saved = inMatrix; inMatrix = false;
    while (!is('op', '}')) {
      if (is('eof')) fail('"}"');
      const t = peek();
      if (t.type === 'ident' && is('op', ':', peek(1))) {
        next(); next();
        if (seen.has(t.value)) report('duplicateKey', t.line, t.col, {name: t.value});
        seen.add(t.value);
        entries.push(fin({key: t.value, value: expr(), ...at(t)}, t.start));
      } else {
        // {a, b}: a list written with braces.
        const items = [];
        while (!is('op', '}') && !is('eof')) { const tk = next(); if (tk.type !== 'op' || tk.value !== ',') items.push(tk.type === 'string' ? `'${tk.value}'` : tk.value); }
        report('listBraces', t.line, t.col, {items: items.join(', ')});
        break;
      }
      if (is('op', ',')) next(); else if (!is('op', '}')) fail(W.commaBrace);
    }
    if (is('op', '}')) next();
    inMatrix = saved;
    return fin({type: 'map', entries, ...at(open)}, open.start);
  }

  // ---- lines and blocks ----
  function statement() {
    const t = expect('ident', undefined, W.name);
    let index = null;
    if (is('op', '(')) index = callArgs(fin({type: 'name', name: t.value, ...at(t)}, t.start)).args;   // L(k) = ...: one instance of an array
    expect('op', '=', '"="');
    const value = expr(), last = tokens[p - 1];
    const node = fin({type: 'statement', name: t.value, ...(index ? {index} : {}), value, endLine: last.line, ...at(t)}, t.start);
    endLine();
    return node;
  }
  /** for k = a:b (or a:step:b) ... end inside a section; expanded before simulation, not here. */
  function forBlock() {
    const t = next(), variable = expect('ident', undefined, W.name);
    expect('op', '=', '"="');
    const start = expr();
    expect('op', ':', '":"');
    let stop = expr(), step = null;
    if (is('op', ':')) { next(); step = stop; stop = expr(); }
    endLine();
    const body = sectionBody('for');
    return fin({type: 'for', variable: variable.value, range: {type: 'range', start, step, stop}, statements: body.statements, endLine: body.endLine, ...at(t)}, t.start);
  }
  function fenceItem() {
    const t = next(), parts = t.value.split(/\s+/).filter(Boolean), lang = (parts.shift() ?? '').toLowerCase(), attrs = {};
    let target = null;
    for (const part of parts) { const m = /^([\w-]+)=(.*)$/.exec(part); if (m) attrs[m[1]] = m[2].replace(/^'(.*)'$/, '$1'); else if (target === null) target = part; }
    const node = fin({type: 'fence', lang, target, attrs, info: t.value, text: t.text, ticks: t.ticks, endLine: t.endLine, ...at(t)}, t.start);
    if (is('nl')) next();
    return node;
  }
  function block(endWords, ctx) {
    const items = [];
    for (;;) {
      blank();
      const t = peek();
      if (t.type === 'eof') { if (endWords.length) report('unexpectedEnd', t.line, t.col, {what: ctx}); return items; }
      if (t.type === 'ident' && endWords.includes(t.value) && !is('op', '=', peek(1))) return items;
      try {
        items.push(item(ctx));
      } catch (e) {
        if (e !== SKIP) throw e;
        skipLine();
      }
    }
  }
  function sectionBody(name) {
    const statements = [];
    for (;;) {
      blank();
      const t = peek();
      if (t.type === 'eof') { report('unexpectedEnd', t.line, t.col, {what: name}); return {statements, endLine: t.line, endAt: lastEnd}; }
      if (is('ident', 'end') && !is('op', '=', peek(1))) { next(); const endAt = lastEnd; endLineSoft(); return {statements, endLine: t.line, endAt}; }
      try {
        if (t.type === 'fence') { statements.push(fenceItem()); continue; }
        if (is('ident', 'for') && !is('op', '=', peek(1))) { statements.push(forBlock()); continue; }
        statements.push(statement());
      } catch (e) { if (e !== SKIP) throw e; skipLine(); }
    }
  }
  const endLineSoft = () => { try { endLine(); } catch (e) { if (e !== SKIP) throw e; skipLine(); } };
  function item(ctx) {
    const t = peek();
    if (t.type === 'fence') return fenceItem();
    if (t.type === 'reserved') {
      next();
      const node = fin({type: 'reserved', name: t.value, head: t.head, text: t.text, endLine: t.endLine, ...at(t)}, t.start);
      if (is('nl')) next();
      report('notSupportedYet', t.line, t.col, {name: t.value});
      return node;
    }
    if (t.type === 'ident' && t.value === 'for' && !is('op', '=', peek(1))) { report('forOutside', t.line, t.col); return forBlock(); }
    if (t.type !== 'ident') fail(W.item);
    const word = t.value, assigns = is('op', '=', peek(1));
    if (!assigns && SECTION.has(word)) {
      next(); endLine();
      const {endAt, ...body} = sectionBody(word);
      return {type: 'section', name: word, ...body, ...at(t), span: [t.start, endAt]};
    }
    if (!assigns && word === 'variants') {
      next(); const param = expect('ident', undefined, W.paramName); endLine();
      const cases = [];
      let endAt = peek().line;
      for (;;) {
        blank();
        if (is('ident', 'case')) {
          const c = next(), value = expr(); endLine();
          cases.push(fin({type: 'case', value, items: block(['case', 'end'], 'case'), ...at(c)}, c.start));
          continue;
        }
        if (is('ident', 'end')) { endAt = peek().line; next(); break; }
        if (is('eof')) { endAt = peek().line; report('unexpectedEnd', peek().line, peek().col, {what: 'variants'}); break; }
        fail(W.caseEnd);
      }
      const node = fin({type: 'variants', param: param.value, cases, endLine: endAt, ...at(t)}, t.start);
      endLineSoft();
      return node;
    }
    if (!assigns && word === 'model') {
      if (ctx === 'case') report('modelOutside', t.line, t.col);
      return modelBlock();
    }
    if (!assigns && word === 'case') { report('caseOutside', t.line, t.col); throw SKIP; }
    return statement();
  }
  function modelBlock() {
    const t = next(), name = expect('ident', undefined, W.modelName);
    if (is('op', '(')) { report('headerPorts', peek().line, peek().col, {name: name.value}); while (!is('nl') && !is('eof')) next(); }
    endLine();
    const items = block(['end'], 'model'), endAt = peek().line;
    if (is('ident', 'end')) next();
    const node = fin({type: 'model', name: name.value, items, endLine: endAt, ...at(t)}, t.start);
    endLineSoft();
    return node;
  }

  let version = null, model = null, items = null;
  try {
    blank();
    if (fragment) items = block([], '');
    else {
      if (is('ident', 'evlm') && peek(1).type === 'number') {
        next(); version = Number(next().value); endLineSoft();
        if (version > EVLM_VERSION) report('versionTooNew', tokens[0].line, tokens[0].col, {version, max: EVLM_VERSION});
      } else report('version', peek().line, peek().col);
      blank();
      if (is('ident', 'model')) model = modelBlock();
      else fail('"model"');
      blank();
      if (!is('eof')) { const t = peek(); report('lineAfter', t.line, t.col, {found: show(t)}); }
    }
  } catch (e) { if (e !== SKIP) throw e; }
  errors.sort((a, b) => a.line - b.line || a.col - b.col);
  return {type: 'file', version, model, items, comments, errors};
}
const SKIP = Symbol('skip');

/** Items of a list node as a flat array, in the argument context (`args=[P, Ts]` -> two items); a matrix keeps its rows. */
export function listItems(node) {
  if (!node || node.type !== 'list') return [];
  return node.rows.length === 1 ? node.rows[0] : node.rows.flat();
}
