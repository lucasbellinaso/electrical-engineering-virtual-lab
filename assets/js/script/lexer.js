// Lexer do EEVL Scripts (fase 1). Módulo ESM puro, sem DOM e sem dependências.
// Referência: docs/SCRIPT-STUDIO.md seção 8 e docs/SCRIPT-GRAMMAR.md.
//
// Decisões do lexer que o parser pressupõe:
//  - Dentro de [...] e {...} o lexer insere vírgulas e ponto e vírgula "virtuais"
//    (token op com `virtual: true`): espaço entre dois elementos vira ',' e quebra
//    de linha vira ';' (regra do MATLAB para literais de matriz).
//  - `'` é transposta após identificador, número, string, ')', ']', '}', `'`, `.'` ou `end` de
//    índice, como no MATLAB (mesmo com espaços antes); dentro de [...] e {...} o espaço antes
//    de `'` abre string e, sem espaço, é transposta.
//  - Sintaxe de comando (`hold on`): o lexer não a conhece; o parser a reconhece (scanCommand, no fim deste arquivo),
//    descarta os tokens do trecho e pede a releitura do resto do texto com tokenize(src, {start}).
//  - Posições: line/col 1-based; col conta unidades de código UTF-16; end é exclusivo.

import { makeError } from './errors.js';

export const MATLAB_KEYWORDS = new Set([
  'break', 'case', 'catch', 'classdef', 'continue', 'else', 'elseif', 'end', 'for', 'function',
  'global', 'if', 'otherwise', 'parfor', 'persistent', 'return', 'spmd', 'switch', 'try', 'while',
]);
// Reservadas para a futura linguagem de modelagem. `state`, `next`, `block`, `port`, `parameter` e `der`
// são identificadores comuns; no futuro serão palavras-chave contextuais só dentro de um bloco `model`.
export const FUTURE_RESERVED = new Set(['classdef', 'model']);
// Existem no MATLAB, mas não na v1.
export const UNSUPPORTED_V1 = new Set(['try', 'catch', 'global', 'spmd']);
export const KEYWORDS = new Set([...MATLAB_KEYWORDS, ...FUTURE_RESERVED]);
// Palavras de declaração: só valem no início da instrução, seguidas de identificador.
export const DECL_TYPES = new Set(['int', 'real', 'complex', 'bool', 'char', 'sys']);
// Modificador de declaração (`varsize real x`): vale só antes de um tipo, no início da instrução.
// `persistent x = 0, y` (e o sinônimo contextual `static x`): variáveis que mantêm o valor entre chamadas da função.
export const PERSISTENT_WORDS = new Set(['persistent', 'static']);
export const DECL_MODIFIER = 'varsize';

// ---- REGRA OCTAVE (confirmada pelo autor) ------------------------------------------
// Toda a detecção de sintaxe exclusiva do Octave está neste bloco e em `octaveStep`.
// Para desligar: tokenize(src, {octave: false}) ou apague `octaveStep`.
export const OCTAVE_END_WORDS = new Set(['endif', 'endfor', 'endwhile', 'endfunction', 'endswitch', 'end_try_catch', 'endparfor']);
// -----------------------------------------------------------------------------------

const VALUE_END_OPS = new Set([')', ']', '}', "'", ".'"]);
const TWO_OPS = new Set(['==', '~=', '<=', '>=', '&&', '||', '.*', './', '.\\', '.^']);
const ONE_OPS = new Set(['+', '-', '*', '/', '\\', '^', '<', '>', '&', '|', '~', '(', ')', '[', ']', '{', '}', ',', ';', ':', '=', '@', '.']);

// ---- LETRAS GREGAS EM IDENTIFICADORES (docs/SCRIPT-STUDIO.md, seção 8) -------------
// Divergência deliberada do MATLAB/Octave, que só aceitam ASCII. Vale só o alfabeto grego básico,
// sem acentos, para não abrir a porta a outros alfabetos com letras iguais às latinas.
//  - Maiúsculas iguais a letras latinas e o ómicron são erro (requisito 8: uma única leitura).
//  - Variantes tipográficas são sinônimos da forma comum (µ → μ, ϕ → φ, ϑ → θ, ϵ → ε, ς → σ ...).
// O token guarda o nome canônico em `value`; o texto original continua em source[start, end).
export const GREEK_LOOKALIKES = Object.freeze({
  'Α': 'A', 'Β': 'B', 'Ε': 'E', 'Ζ': 'Z', 'Η': 'H', 'Ι': 'I', 'Κ': 'K', 'Μ': 'M',
  'Ν': 'N', 'Ο': 'O', 'Ρ': 'P', 'Τ': 'T', 'Υ': 'Y', 'Χ': 'X', 'ο': 'o',
});
export const GREEK_VARIANTS = Object.freeze({
  'µ': 'μ', // U+00B5 sinal de micro (AltGr+M no teclado ABNT2) → U+03BC mu
  'ϕ': 'φ', 'ϑ': 'θ', 'ϵ': 'ε', 'ς': 'σ', 'ϖ': 'π', 'ϰ': 'κ', 'ϱ': 'ρ',
});
// Constantes que não podem ser redefinidas (π = pi). `pi` continua redefinível como no MATLAB.
export const CONSTANT_NAMES = new Set(['π']);
const isGreekLetter = (c) => (c >= 'α' && c <= 'ω') || (c >= 'Α' && c <= 'Ω' && c !== '\u03A2');
const isGreekChar = (c) => c !== undefined && (isGreekLetter(c) || c in GREEK_VARIANTS);
// -----------------------------------------------------------------------------------

const isDigit = (c) => c >= '0' && c <= '9';
export const isIdentStart = (c) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_' || isGreekChar(c);
export const isIdentChar = (c) => isIdentStart(c) || isDigit(c);

export function createLocator(source) {
  const starts = [0];
  for (let i = 0; i < source.length; i++) if (source.charCodeAt(i) === 10) starts.push(i + 1);
  let hint = 0;
  const lineOf = (off) => {
    if (off >= starts[hint] && (hint + 1 >= starts.length || off < starts[hint + 1])) return hint;
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= off) lo = mid; else hi = mid - 1;
    }
    hint = lo;
    return lo;
  };
  return (start, end = start) => {
    const a = lineOf(start);
    const line = a + 1;
    const col = start - starts[a] + 1;
    const b = end === start ? a : lineOf(end);
    return { line, col, endLine: b + 1, endCol: end - starts[b] + 1, start, end };
  };
}

export function tokenize(source, options = {}) {
  const octave = options.octave !== false;
  const locate = createLocator(source);
  const tokens = [];
  const errors = [];
  const stack = [];
  const n = source.length;
  // `options.start`: começa a ler neste deslocamento (o parser relê o resto do texto depois de uma sintaxe de comando).
  let i = options.start || 0;
  let space = false;
  let first = i === 0 || source[i - 1] === '\n';

  const err = (code, params, a, b) => errors.push(makeError(code, params, locate(a, b)));
  const last = () => tokens[tokens.length - 1];
  const push = (type, value, start, end, extra) => {
    const t = { type, value, start, end, space };
    if (extra) Object.assign(t, extra);
    tokens.push(t);
    space = false;
    first = false;
    return t;
  };
  const virtual = (value, pos) => tokens.push({ type: 'op', value, start: pos, end: pos, space: false, virtual: true });
  const isValueEnd = (t) => !!t && !t.virtual && (
    t.type === 'num' || t.type === 'str' || t.type === 'ident'
    || (t.type === 'kw' && t.value === 'end' && t.inBracket)
    || (t.type === 'op' && VALUE_END_OPS.has(t.value)));

  const inMatrix = () => { const t = stack[stack.length - 1]; return t === '[' || t === '{'; };

  function startsValue(p) {
    const ch = source[p];
    const nx = source[p + 1];
    if (isIdentStart(ch) || isDigit(ch)) return true;
    switch (ch) {
      case "'": case '"': case '(': case '[': case '{': case '@': return true;
      case '.': return nx !== undefined && isDigit(nx);
      case '~': case '!': return nx !== '=';
      case '+': case '-': return nx !== undefined && nx !== ' ' && nx !== '\t' && nx !== '\n' && nx !== '\r' && nx !== '=';
      default: return false;
    }
  }

  function newline(pos) {
    const top = stack[stack.length - 1];
    if (top === '[' || top === '{') {
      const l = last();
      if (l && !(l.type === 'op' && (l.value === ';' || l.value === ',' || l.value === '[' || l.value === '{'))) virtual(';', pos);
    } else {
      if (top === '(' || top === '{i') stack.length = 0; // recuperação: parêntese não fechado na linha
      push('nl', '\n', pos, pos + 1);
    }
  }

  function skipBlockComment(start, eol) {
    let depth = 1;
    let pos = eol + 1;
    while (eol < n && pos <= n) {
      let e = source.indexOf('\n', pos);
      if (e < 0) e = n;
      const t = source.slice(pos, e).trim();
      if (t === '%{') depth++;
      else if (t === '%}' && --depth === 0) return e;
      if (e >= n) break;
      pos = e + 1;
    }
    err('unterminatedBlockComment', {}, start, Math.min(eol, n));
    return n;
  }

  function lexNumber() {
    const start = i;
    if (source[i] === '.') {
      i++;
      while (i < n && isDigit(source[i])) i++;
    } else {
      while (i < n && isDigit(source[i])) i++;
      const nx = source[i + 1];
      if (source[i] === '.' && !(nx === '.' && source[i + 2] === '.') && !(nx !== undefined && '*/\\^\''.includes(nx))) {
        i++;
        while (i < n && isDigit(source[i])) i++;
      }
    }
    if ((source[i] === 'e' || source[i] === 'E')) {
      const a = source[i + 1];
      const b = source[i + 2];
      if ((a !== undefined && isDigit(a)) || ((a === '+' || a === '-') && b !== undefined && isDigit(b))) {
        i += 2;
        while (i < n && isDigit(source[i])) i++;
      }
    }
    let imag = false;
    if ('ij'.includes(source[i] || '#') && !(i + 1 < n && isIdentChar(source[i + 1]))) {
      imag = true;
      i++;
    }
    if (i < n && isIdentChar(source[i])) {
      while (i < n && isIdentChar(source[i])) i++;
      err('invalidNumber', { text: source.slice(start, i) }, start, i);
    }
    push('num', source.slice(start, i), start, i, { imag });
  }

  function lexString(quote) {
    const start = i;
    let j = i + 1;
    let value = '';
    for (;;) {
      if (j >= n || source[j] === '\n') {
        err('unterminatedString', { quote }, start, j);
        break;
      }
      const c = source[j];
      if (c === quote) {
        if (source[j + 1] === quote) { value += quote; j += 2; continue; }
        j++;
        break;
      }
      if (c === '\r' && source[j + 1] === '\n') { j++; continue; }
      value += c;
      j++;
    }
    i = j;
    push('str', value, start, j, { quote });
  }

  // Nome canônico de source[a, b): variantes gregas viram a forma comum; letras gregas iguais às
  // latinas dão erro e são trocadas pela latina (recuperação), para o parser seguir adiante.
  function canonicalWord(a, b) {
    let word = '';
    for (let k = a; k < b; k++) {
      const c = source[k];
      if (c in GREEK_LOOKALIKES) {
        err('greekLookalike', { char: c, latin: GREEK_LOOKALIKES[c] }, k, k + 1);
        word += GREEK_LOOKALIKES[c];
      } else word += GREEK_VARIANTS[c] ?? c;
    }
    return word;
  }

  // REGRA OCTAVE: devolve true se tratou o caractere (e avançou `i`).
  function octaveStep(c) {
    if (c === '#') {
      let eol = source.indexOf('\n', i);
      if (eol < 0) eol = n;
      err('octaveComment', {}, i, i + 1);
      i = eol;
      return true;
    }
    const nx = source[i + 1];
    if (c === '!') {
      if (nx === '=') { err('octaveNotEqual', {}, i, i + 2); push('op', '~=', i, i + 2); i += 2; return true; }
      err('octaveNot', {}, i, i + 1);
      push('op', '~', i, i + 1);
      i++;
      return true;
    }
    if ((c === '+' || c === '-') && nx === c) {
      let j = i + 2;
      while (source[j] === ' ' || source[j] === '\t') j++;
      const e = source[j];
      if (e === undefined || e === '\n' || e === '\r' || e === ';' || e === ',' || e === '%' || e === ')') {
        err('octaveIncrement', { op: c + c }, i, i + 2);
        i += 2;
        return true;
      }
    }
    if ('+-*/^'.includes(c) && nx === '=' && source[i + 2] !== '=') {
      err('octaveCompoundAssign', { op: c + '=' }, i, i + 2);
      push('op', '=', i, i + 2);
      i += 2;
      return true;
    }
    return false;
  }

  while (i < n) {
    const c = source[i];
    if (c === ' ' || c === '\t' || c === '\r' || c === '\f' || c === '\v' || c === ' ' || c === '﻿') { i++; space = true; continue; }
    if (c === '\n') { newline(i); i++; first = true; space = false; continue; }
    if (c === '%') {
      let eol = source.indexOf('\n', i);
      if (eol < 0) eol = n;
      if (first) {
        const line = source.slice(i, eol).trim();
        if (line === '%{') { i = skipBlockComment(i, eol); continue; }
        if (line.startsWith('%%') && stack.length === 0) {
          push('section', line.slice(2).trim(), i, i + source.slice(i, eol).trimEnd().length);
          i = eol;
          continue;
        }
      }
      i = eol;
      continue;
    }
    if (c === '.' && source.startsWith('...', i)) {
      const e = source.indexOf('\n', i);
      i = e < 0 ? n : e + 1;
      space = true;
      continue;
    }
    if (octave && octaveStep(c)) continue;

    const top = stack[stack.length - 1];
    if ((top === '[' || top === '{') && space && isValueEnd(last()) && startsValue(i)) virtual(',', i);

    if (isDigit(c) || (c === '.' && i + 1 < n && isDigit(source[i + 1]))) { lexNumber(); continue; }
    if (isIdentStart(c)) {
      let j = i + 1;
      while (j < n && isIdentChar(source[j])) j++;
      const word = canonicalWord(i, j);
      const l = last();
      const afterDot = l && l.type === 'op' && l.value === '.' && !l.virtual && l.end === i;
      if (afterDot) push('ident', word, i, j);
      else if (KEYWORDS.has(word)) push('kw', word, i, j, { inBracket: stack.length > 0 });
      else if (octave && OCTAVE_END_WORDS.has(word)) {
        err('octaveEnd', { word }, i, j);
        push('kw', 'end', i, j, { inBracket: stack.length > 0, octave: true });
      } else {
        if (octave && word === 'printf') err('octavePrintf', {}, i, j);
        push('ident', word, i, j);
      }
      i = j;
      continue;
    }
    if (c === "'") {
      const l = last();
      if (isValueEnd(l) && (l.end === i || !inMatrix())) { push('op', "'", i, i + 1); i++; } else lexString("'");
      continue;
    }
    if (c === '"') { lexString('"'); continue; }
    if (c === '.' && source[i + 1] === "'" && isValueEnd(last()) && (last().end === i || !inMatrix())) {
      push('op', ".'", i, i + 2);
      i += 2;
      continue;
    }
    const two = source.substr(i, 2);
    if (TWO_OPS.has(two)) { push('op', two, i, i + 2); i += 2; continue; }
    if (ONE_OPS.has(c)) {
      // c{i} (logo depois de um valor, sem espaço numa matriz): índice de célula, que separa como um parêntese, não como {a b}
      if (c === '{' && isValueEnd(last()) && !(space && inMatrix())) stack.push('{i');
      else if (c === '(' || c === '[' || c === '{') stack.push(c);
      else if (c === ')' || c === ']' || c === '}') {
        const open = c === ')' ? '(' : c === ']' ? '[' : '{';
        let k = stack.length - 1;
        while (k >= 0 && stack[k] !== open && !(open === '{' && stack[k] === '{i')) k--;
        if (k >= 0) stack.length = k;
      }
      push('op', c, i, i + 1);
      i++;
      continue;
    }
    err('unexpectedChar', { char: c }, i, i + 1);
    i++;
  }
  tokens.push({ type: 'eof', value: '', start: n, end: n, space });
  return { tokens, errors, locate };
}

// ---- SINTAXE DE COMANDO (regra do MATLAB; docs/SCRIPT-GRAMMAR.md, regra 7) --------------------------------------
// `scanCommand(src, nameEnd)`: `nameEnd` é o fim de um identificador no INÍCIO de uma instrução. Devolve null se o
// texto que segue não é sintaxe de comando, senão {words, ambiguous, end, stop, unterminated}:
//  - words: [{v, s, e}] argumentos (texto sem as aspas; s/e = posições no texto);  end: fim do último argumento;
//  - stop: posição do terminador (`;` `,` `%`, quebra de linha ou fim do texto);
//  - ambiguous: o primeiro argumento começa com operador colado (`x -1`, `a +b`): podia ser uma expressão;
//  - unterminated: {quote, start, end} se uma aspa de argumento não fecha na linha.
// Classificação pelo primeiro caractere depois dos espaços (que são obrigatórios depois do nome):
//  - fim de instrução, `=`, `(`, `)`, `]`, `}`, `...`: não é comando (`clc`, `a = b`, `f (1)`);
//  - operador seguido de espaço: expressão (`a - 1`); operador colado ao argumento: comando, ambiguous (`a -1`);
//  - qualquer outro caractere (letra, dígito, aspas, `[`, `{`, `@`, `/` de caminho...): comando.
// Argumentos: palavras separadas por espaço; aspas simples ou duplas no começo da palavra agrupam (aspas duplicadas
// são o escape); `;` `,` e `%` fora de aspas terminam o comando; `...` continua na linha seguinte.
// O chamador decide se o identificador é variável (então NÃO é comando) e se está mesmo no início da instrução.
const CMD_OPS2 = new Set(['==', '!=', '~=', '<=', '>=', '&&', '||', '.*', './', '.\\', '.^', ".'"]);
const CMD_OPS1 = new Set(['!', '+', '-', '*', '/', '\\', '^', '<', '>', '&', '|', '~', ':', '.']);
const isBlank = (c) => c === ' ' || c === '\t' || c === '\r' || c === '\f' || c === '\v';

export function scanCommand(src, nameEnd) {
  const n = src.length;
  if (!isBlank(src[nameEnd])) return null;
  let q = nameEnd;
  while (q < n && isBlank(src[q])) q++;
  const c = src[q];
  if (c === undefined || c === '\n' || c === ';' || c === ',' || c === '%' || c === '=' || c === '(' || c === ')' || c === ']' || c === '}') return null;
  if (src.startsWith('...', q)) return null;
  let ambiguous = false;
  const two = src.substr(q, 2);
  const op = CMD_OPS2.has(two) ? two : CMD_OPS1.has(c) && !(c === '.' && isDigit(src[q + 1] || '')) ? c : null;
  if (op) {
    const after = src[q + op.length];
    if (after === undefined || after === '\n' || isBlank(after) || op[0] === '=') return null;
    ambiguous = true;
  }
  const words = [];
  let cur = null;
  let ws = q;
  let end = q;
  let j = q;
  const flush = () => { if (cur !== null) { words.push({ v: cur, s: ws, e: end }); cur = null; } };
  for (; j < n; j++) {
    const ch = src[j];
    if (ch === '\n') break;
    if (isBlank(ch)) { flush(); continue; }
    if (ch === ';' || ch === ',' || ch === '%') break;
    if (ch === '.' && cur === null && src.startsWith('...', j)) {
      const e = src.indexOf('\n', j);
      j = e < 0 ? n : e; // continua na linha seguinte
      continue;
    }
    if ((ch === "'" || ch === '"') && cur === null) {
      let k = j + 1;
      let v = '';
      for (;;) {
        if (k >= n || src[k] === '\n') return { words, ambiguous, end: k, stop: k, unterminated: { quote: ch, start: j, end: k } };
        if (src[k] === ch) { if (src[k + 1] === ch) { v += ch; k += 2; continue; } break; }
        v += src[k];
        k++;
      }
      ws = j;
      cur = v;
      j = k;
      end = k + 1;
      continue;
    }
    if (cur === null) ws = j;
    cur = (cur || '') + ch;
    end = j + 1;
  }
  flush();
  if (!words.length) return null;
  return { words, ambiguous, end, stop: j, unterminated: null };
}
