// Linguagem do editor do EEVL Scripts para o CodeMirror 6 (sem DOM e sem importar o CodeMirror: recebe o `octave` do
// legacy-modes). Envolve o modo octave e reclassifica as palavras segundo o LEXER REAL do EEVL Scripts
// (assets/js/script/lexer.js), que é a fonte das listas de palavras:
//  - palavras-chave (KEYWORDS), declarações (DECL_TYPES e o modificador `varsize`) só no início da instrução e seguidas de
//    um nome (como o parser decide: `real x` declara, `real(x)` chama a função), `π` e constantes como átomos;
//  - identificadores com letras gregas inteiros (o `\b` do modo octave não alcança letras gregas depois de ASCII);
//  - funções do registro como `builtin` (via `isFunction`, injetado);
//  - sintaxe de comando (`hold on`, `format long`): no início da instrução, nome que não é variável conhecida seguido de
//    espaço e texto de argumento (mesma regra do parser, `scanCommand`): o nome é função e os argumentos ficam como string;
//    variáveis conhecidas = atribuídas antes (`x =`), variável de `for`, parâmetros/saídas de `function` e nomes declarados;
//  - sintaxe só do Octave (endif, printf...) como erro (o parser também recusa; ver lint).
// Também calcula a indentação (blocos if/for/while/switch/function) para Enter e para digitar `end`.
import { KEYWORDS, DECL_TYPES, DECL_MODIFIER, OCTAVE_END_WORDS, CONSTANT_NAMES, isIdentChar, scanCommand } from '../../assets/js/script/lexer.js';

export const ATOM_WORDS = new Set([...CONSTANT_NAMES, 'pi', 'eps', 'Inf', 'NaN', 'true', 'false']);
const NOT_STUDIO = new Set([...OCTAVE_END_WORDS, 'printf']);
const OPENERS = new Map([['if', 1], ['for', 1], ['parfor', 1], ['while', 1], ['function', 1], ['switch', 2]]);
const STMT_RESTART = new Set(['else', 'otherwise']);
const BLOCK_START_RE = /^(end|function|if|for|parfor|while|else|elseif|switch|case|otherwise)\b/;
const IS_WORD_START = /^[A-Za-z_¡-￿]/;

// Fluxo mínimo (a parte da API do StringStream que o modo octave usa) só para descobrir o tokenizador "depois de valor".
function miniStream(text) {
  return {
    string: text,
    pos: 0,
    start: 0,
    sol() { return this.pos === 0; },
    peek() { return this.string[this.pos] ?? null; },
    next() { return this.string[this.pos++] ?? null; },
    eatSpace() { const m = /^\s+/.exec(this.string.slice(this.pos)); if (m) this.pos += m[0].length; return !!m; },
    skipToEnd() { this.pos = this.string.length; },
    current() { return this.string.slice(this.start, this.pos); },
    match(pattern, consume = true) {
      const rest = this.string.slice(this.pos);
      const m = typeof pattern === 'string' ? (rest.startsWith(pattern) ? [pattern] : null) : pattern.exec(rest);
      if (m && consume) this.pos += m[0].length;
      return m;
    },
  };
}

/**
 * @param {object} octave modo `octave` do @codemirror/legacy-modes (startState/token)
 * @param {{isFunction?: (name: string) => boolean}} [options]
 * @returns {object} StreamParser para `StreamLanguage.define` (acrescente `tokenTable`)
 */
const EMPTY = new Set();
function addVar(state, word) {
  if (state.vars.has(word)) return;
  state.vars = new Set(state.vars).add(word);
}

export function createStudioParser(octave, options = {}) {
  const isFunction = options.isFunction || (() => false);
  // Descobre, uma vez, as funções internas do modo octave (não exportadas): estado inicial e "depois de valor".
  const base = octave.startState();
  const probe = octave.startState();
  octave.token(miniStream('x'), probe);
  const baseFn = base.tokenize;
  const afterValueFn = probe.tokenize;
  let commentFn = null; // tokenizador de comentário de bloco (%{ ... %}), aprendido ao ver `%{`

  const parser = {
    name: 'studio',
    startState: () => ({ inner: octave.startState(), stmt: true, depth: 0, stack: [], vars: EMPTY, collect: false, forVar: false, cmd: 0 }),
    // `vars` é imutável (copia ao acrescentar), então o estado o compartilha.
    copyState: (s) => ({ inner: { ...s.inner }, stmt: s.stmt, depth: s.depth, stack: s.stack.slice(), vars: s.vars, collect: s.collect, forVar: s.forVar, cmd: s.cmd }),
    token(stream, state) {
      if (state.cmd) { // argumentos de um comando: texto até o terminador
        if (stream.eatSpace()) return null;
        const end = state.cmd;
        state.cmd = 0;
        if (stream.pos < end) { stream.pos = end; state.inner.tokenize = baseFn; return 'string'; }
      }
      if (stream.sol()) {
        state.collect = false;
        state.forVar = false;
        state.cmd = 0;
        if (state.depth > 0 && stream.match(BLOCK_START_RE, false)) state.depth = 0; // [ ou ( esquecido não prende o resto
        if (state.depth === 0) state.stmt = true;
      }
      const inBlockComment = commentFn !== null && state.inner.tokenize === commentFn;
      let style = octave.token(stream, state.inner);
      let text = stream.current();
      if (inBlockComment) return style;
      if (style === 'comment' && text.startsWith('%{') && state.inner.tokenize !== baseFn && state.inner.tokenize !== afterValueFn) commentFn = state.inner.tokenize;
      if (style === 'keyword' || style === 'builtin' || style === 'variable') {
        if (IS_WORD_START.test(text)) {
          while (isIdentChar(stream.peek() || undefined)) stream.next(); // letras gregas coladas num prefixo ASCII
          text = stream.current();
          style = classify(stream, state, text);
          state.inner.tokenize = style === 'keyword' || style === 'error' || style === 'typeName' || style === 'modifier' ? baseFn : afterValueFn;
        }
        return style;
      }
      if (text.length === 1 && style !== 'string') {
        if ('([{'.includes(text)) state.depth++;
        else if (')]}'.includes(text) && state.depth > 0) state.depth--;
        else if ((text === ';' || text === ',') && state.depth === 0) state.stmt = true;
        else if (style !== null) state.stmt = false;
      } else if (style !== null) state.stmt = false;
      return style;
    },
    indent(state, textAfter, context) {
      const total = state.stack.reduce((a, b) => a + b, 0);
      const top = state.stack.length ? state.stack[state.stack.length - 1] : 0;
      let levels = total;
      if (/^end\b/.test(textAfter)) levels = total - top;
      else if (/^(else|elseif)\b/.test(textAfter)) levels = total - Math.min(1, top);
      else if (/^(case|otherwise)\b/.test(textAfter) && top === 2) levels = total - 1;
      return Math.max(0, levels) * context.unit;
    },
    languageData: {
      commentTokens: { line: '%' },
      indentOnInput: /^\s*(end|else|elseif|case|otherwise)$/,
      closeBrackets: { brackets: ['(', '[', '{', '"'] },
    },
  };

  // Classifica uma palavra inteira e atualiza o estado do início de instrução e dos blocos.
  function classify(stream, state, word) {
    const wasStmt = state.stmt;
    state.stmt = false;
    if (NOT_STUDIO.has(word)) return 'error';
    if (state.collect && !KEYWORDS.has(word)) addVar(state, word); // cabeçalho de function, declaração
    if (KEYWORDS.has(word)) {
      if (word === 'function') state.collect = true;
      else if (word === 'for' || word === 'parfor') state.forVar = true;
      if (state.depth === 0) {
        if (OPENERS.has(word)) state.stack.push(OPENERS.get(word));
        else if (word === 'end' && state.stack.length) state.stack.pop();
      }
      if (STMT_RESTART.has(word)) state.stmt = true;
      return 'keyword';
    }
    if (wasStmt && state.depth === 0) {
      if (word === DECL_MODIFIER && stream.match(/^\s+[A-Za-z_¡-￿]/, false)) { state.stmt = true; return 'modifier'; }
      if (DECL_TYPES.has(word) && stream.match(/^\s+[A-Za-z_¡-￿]/, false)) { state.collect = true; return 'typeName'; }
      if (!state.vars.has(word)) {
        if (stream.match(/^\s*=(?!=)/, false)) addVar(state, word); // `x = ...`
        else {
          const sc = scanCommand(stream.string, stream.pos);
          if (sc) { state.cmd = sc.end; return isFunction(word) ? 'builtin' : 'variable'; }
        }
      }
    }
    if (state.forVar) { addVar(state, word); state.forVar = false; }
    if (ATOM_WORDS.has(word)) return 'atom';
    if (isFunction(word)) return 'builtin';
    return 'variable';
  }
  return parser;
}
