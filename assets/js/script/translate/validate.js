// Validador de segurança do JavaScript EMITIDO pelo tradutor (fase 3). Módulo ESM puro, sem dependências.
// Referência: docs/SCRIPT-STUDIO.md seções 3 (item 2) e 10 ("Segurança").
//
// É uma rede contra bugs do gerador, não a defesa principal (a defesa é a geração controlada). Um
// tokenizador mínimo de JavaScript verifica que o texto só usa:
//   - identificadores permitidos: rt, env, io, main, args, nargout, ln, e, uf_*, t<número>, a<número> (só modo rápido), v_*;
//   - palavras do JavaScript necessárias (let const if else for of while break continue return try catch
//     throw yield function export true false null undefined);
//   - propriedades SÓ depois de `rt.` e `io.` (`io.decls` e os demais nomes de io permitidos);
//   - colchetes de acesso só como env["texto"], io.decls["texto"], args[número] e t<n>[número];
//   - textos entre aspas duplas bem formados como strings JSON, números decimais simples,
//     pontuação da lista abaixo e o comentário `//# sourceURL=...` do início.
// Não aceita crases, aspas simples, barras, regex, `new`, `this`, `eval`, `import`, `class`, `async` etc.
//
// validateGenerated(code, {allowedRt}) -> {ok, problems: [{message, index, line}]}.
// `allowedRt` (Set ou array de nomes, opcional): se dado, só esses nomes valem depois de `rt.`.

const KEYWORDS = new Set([
  'let', 'const', 'if', 'else', 'for', 'of', 'while', 'break', 'continue', 'return', 'try', 'catch',
  'throw', 'yield', 'async', 'await', 'function', 'export', 'true', 'false', 'null', 'undefined',
]);
const BARE = new Set(['rt', 'env', 'io', 'main', 'args', 'nargout', 'ln', 'e']);
const IO_PROPS = new Set(['parfor', 'display', 'publish', 'write', 'format', 'setFormat', 'lang', 'decls', 'clc', 'clearVars']);
const DENY_PROPS = new Set([
  'constructor', '__proto__', 'prototype', '__defineGetter__', '__defineSetter__', '__lookupGetter__',
  '__lookupSetter__', 'hasOwnProperty', 'toString', 'valueOf', 'call', 'apply', 'bind',
]);
// Ordem importa: mais longos primeiro.
const PUNCT = ['===', '!==', '=>', '??', '&&', '||', '<=', '>=', '<', '>', '=', '!', '?', ':', ';', ',', '.', '(', ')', '[', ']', '{', '}', '*', '+', '-', '/'];
// Operadores aritméticos do caminho nativo do modo rápido (fase 5). Só como operador BINÁRIO depois de um
// valor (identificador, número, `)` que não fecha if/while/for/catch, `]`) e antes de um valor; o `-` também
// como unário logo depois de `(`, na forma `(-x)` que o gerador emite. Assim `/` nunca inicia uma regex nem um
// comentário, e não há `++`, `--`, `**`, `+=` nem `+x` (conversão).
const ARITH_OPS = new Set(['+', '-', '*', '/']);
const NUMBER = /^(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/;
const IDENT_START = /[A-Za-z_]/;
const IDENT_PART = /[A-Za-z0-9_]/;
const SOURCE_URL = /^\/\/# sourceURL=[A-Za-z0-9._-]+(?:\n|$)/;

function tokenize(code, problems) {
  const tokens = [];
  const lineAt = (i) => { let l = 1; for (let k = 0; k < i; k++) if (code.charCodeAt(k) === 10) l++; return l; };
  const bad = (message, index) => problems.push({ message, index, line: lineAt(index) });
  let i = 0;
  const n = code.length;
  while (i < n) {
    const ch = code[i];
    if (ch === ' ' || ch === '\n' || ch === '\t' || ch === '\r') { i++; continue; }
    // Dois sinais contíguos formam um operador de deslocamento, que o gerador nunca emite.
    if (code.startsWith('<<', i) || code.startsWith('>>', i)) { bad('deslocamento de bits não permitido', i); i += 2; continue; }
    if (ch === '/') {
      const m = i === 0 ? SOURCE_URL.exec(code) : null;
      if (m) { i += m[0].length; continue; }
      if (code[i + 1] === '/' || code[i + 1] === '*') { bad('comentário ou barra não permitidos', i); i++; continue; }
      // Barra simples: divisão (a posição é verificada em validateGenerated).
    }
    if (ch === '"') {
      let j = i + 1;
      let closed = false;
      while (j < n) {
        const c = code[j];
        if (c === '\\') { j += 2; continue; }
        if (c === '"') { closed = true; break; }
        j++;
      }
      if (!closed) { bad('texto sem aspas de fechamento', i); break; }
      const lexeme = code.slice(i, j + 1);
      let okStr = true;
      for (let k = 0; k < lexeme.length; k++) {
        const cc = lexeme.charCodeAt(k);
        if (cc < 0x20 || cc === 0x2028 || cc === 0x2029) okStr = false;
      }
      let value;
      if (okStr) {
        try { value = JSON.parse(lexeme); } catch { okStr = false; }
      }
      if (!okStr) bad('texto mal formado (não é uma string JSON)', i);
      tokens.push({ type: 'str', value, index: i });
      i = j + 1;
      continue;
    }
    if (ch >= '0' && ch <= '9') {
      const m = NUMBER.exec(code.slice(i, i + 40));
      if (!m) { bad('número inválido', i); i++; continue; }
      i += m[0].length;
      if (i < n && (IDENT_PART.test(code[i]) || code[i] === '.')) bad('número seguido de letra ou ponto', i);
      // Infinity é emitido como 1e999 (codegen-debug.js num()); outros não finitos não vêm do gerador.
      if (!Number.isFinite(Number(m[0])) && m[0] !== '1e999') bad('número não finito', i - m[0].length);
      tokens.push({ type: 'num', value: m[0], index: i - m[0].length });
      continue;
    }
    if (IDENT_START.test(ch)) {
      let j = i + 1;
      while (j < n && IDENT_PART.test(code[j])) j++;
      tokens.push({ type: 'word', value: code.slice(i, j), index: i });
      i = j;
      continue;
    }
    const p = PUNCT.find((x) => code.startsWith(x, i));
    if (p) { tokens.push({ type: 'punct', value: p, index: i }); i += p.length; continue; }
    bad(`caractere não permitido ${JSON.stringify(ch)}`, i);
    i++;
  }
  return { tokens, lineAt };
}

// Chamadas do runtime que o modo rápido espera com await (translate/async.js).
const AWAITED_RT = new Set(['callAsync', 'callStepsAsync', 'indexOrCallAwait']);

export function validateGenerated(code, { allowedRt = null, mode = 'debug', asyncFunctions = [] } = {}) {
  const fast = mode === 'fast';
  const waiting = new Set(asyncFunctions); // modo rápido: as funções uf_x que esperam (translate/async.js); só elas podem ser async
  const problems = [];
  if (typeof code !== 'string') return { ok: false, problems: [{ message: 'código não é texto', index: 0, line: 1 }] };
  const allowRt = allowedRt ? new Set(allowedRt) : null;
  const { tokens, lineAt } = tokenize(code, problems);
  const bad = (message, tok) => problems.push({ message, index: tok.index, line: lineAt(tok.index) });
  const T = (k) => tokens[k] || { type: 'eof', value: '', index: code.length };
  const isPunct = (t, v) => t.type === 'punct' && t.value === v;

  const stack = [];
  const pairs = { ')': '(', ']': '[', '}': '{' };
  const openerPrev = new Map(); // índice do `)` -> token anterior ao `(` correspondente
  // Fim de um valor: um operador binário depois dele é aritmética (nunca regex/comentário em JS).
  const valueEnd = (k) => {
    const p = T(k);
    if (p.type === 'num') return true;
    if (p.type === 'word') return isPunct(T(k - 1), '.') || !KEYWORDS.has(p.value); // propriedade ou nome
    if (isPunct(p, ']')) return true;
    if (isPunct(p, ')')) {
      const before = openerPrev.get(k);
      return !(before && before.type === 'word' && KEYWORDS.has(before.value));
    }
    return false;
  };
  const valueStart = (t) => t.type === 'word' || t.type === 'num' || isPunct(t, '(');

  // Modo rápido: `export const __userFunctions = {"nome": uf_nome, ...};` (tabela de funções exportadas, function-module.js).
  const skip = new Set();
  let tables = 0;
  const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
  const table = (k) => {
    if (!(fast && T(k).value === 'export' && T(k + 1).value === 'const' && T(k + 2).value === '__userFunctions' && isPunct(T(k + 3), '=') && isPunct(T(k + 4), '{'))) return false;
    let j = k + 5;
    while (!isPunct(T(j), '}')) {
      if (T(j).type === 'str' && FORBIDDEN_KEYS.has(T(j).value)) return false;
      if (!(T(j).type === 'str' && isPunct(T(j + 1), ':') && T(j + 2).type === 'word' && /^uf_[A-Za-z0-9_]+$/.test(T(j + 2).value))) return false;
      j += 3;
      if (isPunct(T(j), ',')) j++;
      else if (!isPunct(T(j), '}')) return false;
    }
    if (!isPunct(T(j + 1), ';')) return false;
    if (++tables > 1) return false;   // no máximo uma tabela
    for (let x = k; x <= j + 1; x++) skip.add(x);
    return true;
  };

  for (let k = 0; k < tokens.length; k++) {
    if (skip.has(k)) continue;
    const t = tokens[k];
    if (t.type === 'word' && t.value === 'export' && table(k)) continue;
    const prev = T(k - 1);
    const next = T(k + 1);

    if (t.type === 'punct') {
      if (t.value === '(' || t.value === '[' || t.value === '{') stack.push({ ...t, k });
      else if (pairs[t.value]) {
        const open = stack.pop();
        if (!open || open.value !== pairs[t.value]) bad('delimitadores desbalanceados', t);
        else if (t.value === ')') openerPrev.set(k, T(open.k - 1));
      }
      if (ARITH_OPS.has(t.value)) {
        const generatorStar = !fast && t.value === '*' && prev.type === 'word' && (prev.value === 'function' || prev.value === 'yield');
        const binary = valueEnd(k - 1) && valueStart(next);
        const unaryMinus = t.value === '-' && isPunct(prev, '(') && valueStart(next);
        if (!generatorStar && !binary && !unaryMinus) bad(`operador '${t.value}' fora da forma permitida`, t);
        continue;
      }
      if (t.value === '.') {
        // Acesso a propriedade: só depois de `rt` ou `io`.
        const obj = prev;
        const member = next;
        if (obj.type !== 'word' || (obj.value !== 'rt' && obj.value !== 'io')) bad('acesso a propriedade só é permitido depois de rt. ou io.', t);
        if (member.type !== 'word') bad('nome de propriedade esperado depois do ponto', t);
        else if (DENY_PROPS.has(member.value)) bad(`propriedade proibida: ${member.value}`, member);
        else if (obj.value === 'io' && !IO_PROPS.has(member.value)) bad(`propriedade de io não permitida: ${member.value}`, member);
        else if (obj.value === 'rt' && allowRt && !allowRt.has(member.value)) bad(`função de rt não permitida: ${member.value}`, member);
      }
      if (t.value === '[') {
        // `[` depois de qualquer valor é acesso por colchetes (inclusive depois de `}`, número ou texto:
        // `function(){}["constructor"]`, `{}["__proto__"]`, `"env"["x"]`); só depois de pontuação de
        // expressão ou de palavra-chave é um array literal.
        const arrayAccess = fast && prev.type === 'word' && /^a\d+$/.test(prev.value) && !isPunct(T(k - 2), '.');
        if (arrayAccess) {
          // Float64Array do caminho direto: a<n>[ ... ] com só t<n>, números, ( ) - * + dentro (valor numérico).
          let j = k + 1;
          let okIdx = true;
          for (; j < tokens.length && !isPunct(T(j), ']'); j++) {
            const x = T(j);
            const good = (x.type === 'word' && /^t\d+$/.test(x.value)) || x.type === 'num'
              || (x.type === 'punct' && ['(', ')', '-', '*', '+'].includes(x.value));
            if (!good) okIdx = false;
          }
          if (!okIdx || j >= tokens.length || j === k + 1) bad('índice do array direto não permitido', t);
          continue;
        }
        const memberAccess = (prev.type === 'word' && !KEYWORDS.has(prev.value)) || isPunct(prev, ')') || isPunct(prev, ']')
          || isPunct(prev, '}') || prev.type === 'str' || prev.type === 'num';
        if (memberAccess) {
          const pp = T(k - 2);
          const w = prev.type === 'word';
          const ok = isPunct(T(k + 2), ']') && (
            (w && prev.value === 'env' && next.type === 'str')
            || (w && prev.value === 'decls' && isPunct(pp, '.') && T(k - 3).value === 'io' && next.type === 'str')
            || (w && (prev.value === 'args' || /^t\d+$/.test(prev.value)) && !isPunct(pp, '.') && next.type === 'num')
          );
          if (!ok) bad('acesso por colchetes não permitido', t);
        }
      }
      if (t.value === '{' && (['(', ',', '=', ':', '?', '[', '=>'].some((v) => isPunct(prev, v)) || (prev.type === 'word' && (prev.value === 'return' || prev.value === 'yield')))) {
        // Único objeto literal emitido pelo gerador: as opções de rt.declare, {"varsize": true}.
        const okObj = T(k + 1).type === 'str' && T(k + 1).value === 'varsize' && isPunct(T(k + 2), ':')
          && T(k + 3).type === 'word' && T(k + 3).value === 'true' && isPunct(T(k + 4), '}');
        if (!okObj) bad('objeto literal não permitido', t);
      }
      if (t.value === '=>') {
        // Setas emitidas: ((v_a, v_b) => rt.makeAnon(...))(...), a captura por valor das funções anônimas; e, só no
        // modo de depuração, o leitor das variáveis locais da função: rt.enterFrame(io, "f", [...], () => [v_a, v_b]).
        const capture = isPunct(prev, ')') && next.type === 'word' && next.value === 'rt';
        let getter = false;
        if (!fast && isPunct(prev, ')') && isPunct(T(k - 2), '(') && isPunct(T(k - 3), ',') && isPunct(next, '[')) {
          let j = k + 2;
          getter = true;
          for (; j < tokens.length && !isPunct(T(j), ']'); j++) {
            const x = T(j);
            const needName = (j - (k + 2)) % 2 === 0;
            if (needName ? !(x.type === 'word' && /^v_[A-Za-z0-9_]+$/.test(x.value)) : !isPunct(x, ',')) { getter = false; break; }
          }
          // sem variáveis (vazio) vale; terminado em vírgula não; depois do `]` vem o `)` que fecha rt.enterFrame
          const count = j - (k + 2);
          if (j >= tokens.length || (count !== 0 && count % 2 === 0) || !isPunct(T(j + 1), ')') || !isPunct(T(j + 2), ';')) getter = false;
        }
        if (!capture && !getter) bad("'=>' só na captura das funções anônimas ou no leitor de variáveis da função", t);
      }
      if (t.value === '=') {
        // Alvos de atribuição permitidos: env["x"], io.decls["x"], v_*, t<n>, ln (opcionalmente depois de let).
        const p1 = T(k - 1);
        const okWord = p1.type === 'word' && (/^v_[A-Za-z0-9_]+$/.test(p1.value) || /^t\d+$/.test(p1.value) || p1.value === 'ln'
          || (fast && /^a\d+$/.test(p1.value)));
        let okArray = false;
        if (fast && isPunct(p1, ']')) {
          let j = k - 2;
          while (j >= 0 && !isPunct(T(j), '[')) j--;
          okArray = j > 0 && T(j - 1).type === 'word' && /^a\d+$/.test(T(j - 1).value);
        }
        const okIndex = isPunct(p1, ']') && T(k - 2).type === 'str' && isPunct(T(k - 3), '[') && T(k - 4).type === 'word'
          && (T(k - 4).value === 'env' ? !isPunct(T(k - 5), '.') : T(k - 4).value === 'decls' && isPunct(T(k - 5), '.') && T(k - 6).value === 'io');
        if (!okWord && !okIndex && !okArray) bad('alvo de atribuição não permitido', t);
      }
      continue;
    }

    if (t.type === 'word') {
      const v = t.value;
      if (isPunct(prev, '.')) continue; // propriedade: já verificada no ponto
      if (fast && v === 'finally') {
        // Modo rápido: o `finally` de main copia as variáveis locais para env.
        if (!(isPunct(prev, '}') && isPunct(next, '{'))) bad("'finally' só como } finally {", t);
        continue;
      }
      if (!fast && v === 'finally') {
        // Modo de depuração: só o `finally { rt.leaveFrame(io); [rt.persistSave(...);] }` das funções do usuário.
        const shape = isPunct(prev, '}') && isPunct(next, '{') && T(k + 2).value === 'rt' && isPunct(T(k + 3), '.')
          && T(k + 4).value === 'leaveFrame' && isPunct(T(k + 5), '(') && T(k + 6).value === 'io' && isPunct(T(k + 7), ')')
          && isPunct(T(k + 8), ';') && (isPunct(T(k + 9), '}') || (T(k + 9).value === 'rt' && T(k + 11).value === 'persistSave')); // depois de leaveFrame só rt.persistSave(...) (validadas como qualquer rt.*)
        if (!shape) bad("'finally' só como } finally { rt.leaveFrame(io); }", t);
        continue;
      }
      if (KEYWORDS.has(v)) {
        if (fast && v === 'yield') { bad("'yield' não é permitido no modo rápido", t); continue; }
        if (!fast && v === 'yield') {
          const pause = isPunct(next, '(') && T(k + 2).value === 'ln' && isPunct(T(k + 3), '=')
            && T(k + 4).type === 'num' && isPunct(T(k + 5), ')') && isPunct(T(k + 6), ';')
            && ['{', '}', ';'].some(x => isPunct(prev, x));
          const parfor = isPunct(prev, '=') && /^t\d+$/.test(T(k - 2).value) && next.value === 'io'
            && isPunct(T(k + 2), '.') && T(k + 3).value === 'parfor' && isPunct(T(k + 4), '(');
          const waits = isPunct(prev, '(') && next.value === 'rt' && isPunct(T(k + 2), '.') && T(k + 3).value === 'callAsync' && isPunct(T(k + 4), '(');
          if (!pause && !parfor && !waits && !isPunct(next, '*')) bad("'yield' só com ponto de pausa, parfor, rt.callAsync ou delegação", t);
        }
        // anônima que espera: só como 3.º argumento de rt.makeAnonAsync(texto, n, async function (...
        const asyncAnon = next.value === 'function' && isPunct(T(k + 2), '(') && isPunct(prev, ',') && T(k - 2).type === 'num'
          && isPunct(T(k - 3), ',') && isPunct(T(k - 5), '(') && T(k - 6).value === 'makeAnonAsync' && isPunct(T(k - 7), '.') && T(k - 8).value === 'rt';
        const asyncFn = next.value === 'function' && ((prev.value === 'export' && T(k + 2).value === 'main') || (prev.value !== 'export' && waiting.has(T(k + 2).value)) || asyncAnon);
        if (v === 'async' && !(fast && asyncFn)) bad('async somente em main, numa função uf_ do modo rápido ou em rt.makeAnonAsync', t);
        const awaited = (next.value === 'io' && T(k + 2).value === '.' && T(k + 3).value === 'parfor')
          || (isPunct(prev, '(') && next.value === 'rt' && isPunct(T(k + 2), '.') && AWAITED_RT.has(T(k + 3).value) && isPunct(T(k + 4), '('))
          || (isPunct(prev, '(') && waiting.has(next.value) && isPunct(T(k + 2), '('));
        if (v === 'await' && !(fast && awaited)) bad('await somente em io.parfor, rt.callAsync, rt.callStepsAsync, rt.indexOrCallAwait ou numa função uf_', t);
        if (v === 'export' && !(next.type === 'word' && (next.value === 'function' || (fast && next.value === 'async')))) bad("'export' só antes de function", t);
        if (v === 'function' && fast) {
          // Modo rápido: só funções comuns: function main(, function uf_x( ou function ( dos corpos anônimos.
          const named = next.type === 'word' && (next.value === 'main' || /^ufw?_[A-Za-z0-9_]+$/.test(next.value)) && isPunct(T(k + 2), '(');
          const anon = isPunct(next, '(') && (isPunct(prev, ',') || (prev.value === 'async' && isPunct(T(k - 2), ',')));
          if (!named && !anon) bad("'function' só como function main(, function uf_x( ou function ( anônima", t);
        } else {
          // Só geradores: function* main, function* uf_x ou function* (...) das funções anônimas.
          if (v === 'function' && !isPunct(next, '*')) bad("'function' só como function*", t);
          // function* sem nome só como argumento (rt.makeAnon(..., function* (...) {...}, io)).
          if (v === 'function' && isPunct(T(k + 2), '(') && !isPunct(prev, ',')) bad('function* anônima fora de rt.makeAnon', t);
        }
        if (v === 'throw' && !(next.value === 'rt' && isPunct(T(k + 2), '.') && T(k + 3).value === 'atLine')) bad("'throw' só com rt.atLine(...)", t);
        continue;
      }
      if(/^sl_eevlPrivateFn_\d+$/.test(v)){
        const definition=isPunct(next,':')&&T(k+2).value==='while';
        const exit=prev.value==='break'&&isPunct(next,';');
        if(!definition&&!exit)bad('invalid external script label',t);
        continue;
      }
      if (BARE.has(v) || (fast ? /^ufw?_[A-Za-z0-9_]+$/ : /^uf_[A-Za-z0-9_]+$/).test(v) || /^t\d+$/.test(v) || /^v_[A-Za-z0-9_]+$/.test(v) || (fast && /^a\d+$/.test(v))) {
        if (v === 'env') {
          // O workspace inteiro aparece apenas na assinatura main(rt, env, io); usos no corpo são indexados.
          const signature = isPunct(prev, ',') && T(k - 2).value === 'rt' && isPunct(T(k - 3), '(')
            && T(k - 4).value === 'main' && (T(k - 5).value === 'function'
              || (isPunct(T(k - 5), '*') && T(k - 6).value === 'function'))
            && isPunct(next, ',') && T(k + 2).value === 'io' && isPunct(T(k + 3), ')');
          if (!isPunct(next, '[') && !signature) bad("'env' só pode ser indexado com texto ou declarado em main", t);
        }
        continue;
      }
      bad(`identificador não permitido: ${v}`, t);
    }
  }
  if (stack.length) bad('delimitador sem fechamento', stack[stack.length - 1]);
  return { ok: problems.length === 0, problems };
}
