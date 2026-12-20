// Auxiliares de execução do código gerado pelo tradutor (fase 3, modo de depuração).
// O Worker monta `rt = {...runtime.js, ...support.js}`: tudo que este módulo exporta é alcançado
// pelo código gerado como `rt.<nome>`. Por isso os nomes não podem colidir com os do runtime
// (o teste tests/script-translate.test.mjs verifica). Módulo ESM puro, sem DOM.
// Referência: docs/SCRIPT-STUDIO.md seções 5, 6, 8, 9 e docs/SCRIPT-RUNTIME.md.
//
// Erros novos (mensagens pt-BR na tabela SUPPORT_MESSAGES_PT; só `code` e `params` são estáveis):
//   execução: internalError, recursionTooDeep, noOutput, outputNotAssigned, outputsMissing,
//             scalarLogicalRequired, switchSubject, fieldAccess, fieldNotFound, argClass, argSize,
//             argValidator; as estruturas usam os erros do runtime (noSuchField, fieldOnNonStruct... em runtime/errors.js);
//   compilação (usados por resolve.js): nestedIndexAssign, breakOutsideLoop,
//             endInFunctionCall, endOutsideIndex, duplicateFunction, duplicateParam, varargUnsupported,
//             argumentsUnsupported, argumentsUnknownName, namedArgNotSupported, handleQualified,
//             declAfterUse, nameCollision, unsupportedMode, generatedCodeRejected;
//   depuração (exec/debug.js): noSection, emptySelection, badSelection.
// Os erros já existentes do runtime (undefinedFunction, tooManyInputs, tooManyOutputs) são reaproveitados.

import { ScriptError, fail as rtFail } from '../runtime/errors.js';
import { formatMessage as syntaxMessage } from '../errors.js';
import { SUPPORT_MESSAGES_PT } from './support-messages.js';
import {
  truthy, empty, isMatrix, classOf, describe, sizeOf, makeMatrix, canon, toMatrix, complexScalar, COLON,
} from '../runtime/value.js';
import { subsref, subsasgn as rtSubsasgn, rangeSpec, structPositionsOf } from '../runtime/indexing.js';
import { scalarStruct, isStruct, fieldOf, withField, emptyScalarStruct, makeStruct, elementAt, blankElement, unionFields, checkStructSize } from '../runtime/struct.js';
import { isTable, withTableColumn, nameList } from '../runtime/table.js';
import { braceAsgn, braceContent } from '../runtime/cell.js';
import { checkAssign } from '../runtime/decl.js';
import { callFunction, lookup } from '../runtime/registry.js';
import { summaryText } from '../runtime/fn-table-ops.js';
import { writeOutput } from '../runtime/io.js';
import { evlmRequest, simulateResult, validateResult } from '../runtime/fn-evlm.js';
import { drawAuto } from '../runtime/figures-auto.js';
import { sysProperty as rtSysProperty } from '../runtime/sys.js';
import { formatValue } from '../runtime/format.js';

export { SUPPORT_MESSAGES_PT };

/** Cria um ScriptError com a mensagem desta tabela (o ScriptError só conhece os códigos do runtime). */
export function makeScriptError(code, params = {}) {
  const e = new ScriptError(code, params);
  const fn = SUPPORT_MESSAGES_PT[code];
  if (fn) e.message = fn(params);
  return e;
}

const fail = (code, params) => { throw makeScriptError(code, params); };

/** Erro de compilação no formato dos erros de sintaxe: {code, params, loc, message}. */
export function makeCompileError(code, params, loc) {
  const p = params || {};
  const fn = SUPPORT_MESSAGES_PT[code];
  return { code, params: p, loc: loc || null, message: fn ? fn(p) : syntaxMessage(code, p) };
}

// ---- linhas de erro --------------------------------------------------------------------------------

/**
 * Anexa {line, func} a um ScriptError que ainda não tem linha (o quadro mais interno vence) e converte
 * erros inesperados do JavaScript em ScriptError `internalError` (ou `recursionTooDeep`).
 * Devolve o erro, para `throw rt.atLine(e, ln, "f")`.
 */
export function atLine(e, line, func, io) {
  let err = e;
  if (!(e instanceof ScriptError)) {
    let detail;
    try { detail = e && e.message !== undefined ? String(e.message) : String(e); } catch { detail = 'valor sem representação em texto'; }
    // Sem expressão regular: na borda da pilha a própria regex estoura (o Chrome lança SyntaxError
    // "Stack overflow" de dentro dela). Pilha estourada do motor também conta como recursão profunda.
    let deep = false;
    try {
      const low = detail.toLowerCase();
      deep = (e instanceof RangeError && low.indexOf('call stack') >= 0) || low.indexOf('stack overflow') >= 0
        || low.indexOf('too much recursion') >= 0;
    } catch { deep = true; }
    err = makeScriptError(deep ? 'recursionTooDeep' : 'internalError', { detail });
    if (e && e.stack) err.cause = e;
  }
  if (err.line === undefined) {
    err.line = line;
    err.func = func === undefined ? null : func;
  }
  // Modo de depuração: cada quadro por onde o erro passa registra sua linha (pilha do erro, innermost primeiro).
  if (io && typeof io.unwind === 'function') io.unwind(err, func === undefined ? null : func, line);
  if (func === null || func === undefined) callDepth = 0; // o erro chegou ao script: a pilha de funções acabou
  return err;
}

// ---- variáveis `persistent` ---------------------------------------------------------------------------
// O armazenamento pertence ao contexto de execução (o objeto `io`): cada execução / cada createScriptContext tem o
// seu, e dois módulos ligados a contextos diferentes não compartilham estado. Map (chave "função\0nome"), nunca
// um objeto simples: nomes como __proto__ ou constructor são só chaves.
const persistStores = new WeakMap();
function persistStore(io) {
  let m = persistStores.get(io);
  if (!m) { m = new Map(); persistStores.set(io, m); }
  return m;
}
/** Primeira execução da declaração desta variável persistente neste contexto? Marca como inicializada (valor []). */
export function persistFirst(io, fn, name) {
  const m = persistStore(io);
  const k = `${fn}\0${name}`;
  if (m.has(k)) return false;
  m.set(k, empty());
  return true;
}
/** Valor guardado (ou [] se nunca guardado). */
export function persistLoad(io, fn, name) {
  const m = persistStore(io);
  const k = `${fn}\0${name}`;
  return m.has(k) ? m.get(k) : empty();
}
/** Guarda o valor ao sair da função (ignora variável ainda não declarada). */
export function persistSave(io, fn, name, value) {
  if (value !== undefined) persistStore(io).set(`${fn}\0${name}`, value);
}
/** `clear all`: esquece todas as variáveis persistentes do contexto. */
export function persistReset(io) { persistStores.delete(io); }

/** Depuração: a função do usuário entrou em cena. `getter()` devolve os valores das variáveis `names` (na ordem). */
export function enterFrame(io, name, names, getter) {
  if (io && typeof io.enterFrame === 'function') io.enterFrame(name, names, getter);
}

/** Depuração: a função do usuário terminou (normalmente ou por erro). */
export function leaveFrame(io) {
  if (io && typeof io.leaveFrame === 'function') io.leaveFrame();
}

// `command`: texto da instrução quando ela foi lida como sintaxe de comando (`x -1`); `ambiguous`: o primeiro
// argumento começa com operador colado (`x -1`), então o autor pode ter querido uma expressão.
export function undefinedName(name, command, ambiguous) {
  throw makeScriptError('undefinedFunction', command === undefined ? { name } : { name, command, ambiguous: !!ambiguous });
}

// ---- pequenos auxiliares de expressão --------------------------------------------------------------

/** Tamanho de um array (o código gerado não acessa `.length`). */
export const len = (a) => a.length;

/** Primeira saída de uma chamada usada como valor; chamada sem saída é erro. */
export function one(outs, name) {
  if (outs.length === 0) fail('noOutput', { name: name === undefined ? '?' : name });
  return outs[0];
}

/** Verificação de uma atribuição a variável declarada que pode não ter registro (declaração não alcançada). */
export function declCheck(decl, value) {
  return decl === undefined ? value : checkAssign(decl, value);
}

/** Exibição implícita dentro de funções: só no console, nunca no workspace (seção 9, item 4). */
export function displayLocal(io, name, value, decl) {
  io.write(formatValue(value, { name, format: io.format, lang: io.lang, asInt: !!decl && decl.typeName === 'int' }));
}

/** `&&` e `||`: operando escalar (lógico, número, texto de 1 caractere); senão erro. Devolve boolean do JS. */
export function shortCircuit(v, op) {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return truthy(v);
  if (typeof v === 'string' && v.length === 1) return truthy(v);
  if (isMatrix(v) && v.rows === 1 && v.cols === 1) return truthy(v);
  return fail('scalarLogicalRequired', { op });
}

// ---- for ------------------------------------------------------------------------------------------------

/**
 * Valores da variável de um `for` (seção 6): o número de iterações fica fixo ao começar; uma matriz
 * percorre as COLUNAS; escalar (ou outro valor) uma vez; vazio nunca. Atribuir à variável do laço
 * dentro do corpo não afeta as iterações seguintes (cada valor vem daqui).
 */
export function* forValues(v) {
  if (typeof v === 'string') {
    const n = v.length;
    for (let i = 0; i < n; i++) yield v[i];
    return;
  }
  if (isStruct(v)) { for (let k = 0; k < v.elems.length; k++) yield elementAt(v, k); return; } // um elemento por passo
  if (!isMatrix(v)) { yield v; return; }
  const { rows, cols, re, im, logical } = v;
  if (rows === 0 || cols === 0) return;
  if (rows === 1) {
    for (let j = 0; j < cols; j++) {
      if (im) yield complexScalar(re[j], im[j]);
      else yield logical ? re[j] !== 0 : re[j];
    }
    return;
  }
  for (let j = 0; j < cols; j++) {
    const col = makeMatrix(rows, 1, re.slice(j * rows, (j + 1) * rows), im ? im.slice(j * rows, (j + 1) * rows) : null, logical);
    yield canon(col);
  }
}

// ---- switch ---------------------------------------------------------------------------------------------

function sameScalar(a, b) {
  const sa = typeof a === 'string';
  const sb = typeof b === 'string';
  if (sa || sb) return sa && sb && a === b;
  if (!(typeof a === 'number' || typeof a === 'boolean' || isMatrix(a))) return false;
  if (!(typeof b === 'number' || typeof b === 'boolean' || isMatrix(b))) return false;
  const ma = toMatrix(a);
  const mb = toMatrix(b);
  if (ma.rows * ma.cols !== 1 || mb.rows * mb.cols !== 1) return false;
  const ai = ma.im ? ma.im[0] : 0;
  const bi = mb.im ? mb.im[0] : 0;
  return ma.re[0] === mb.re[0] && ai === bi;
}

/** Verifica o assunto do `switch` (na linha do `switch`) e o devolve. */
export function checkSwitch(subject) {
  const sub = typeof subject === 'string' || typeof subject === 'number' || typeof subject === 'boolean'
    || (isMatrix(subject) && subject.rows * subject.cols === 1);
  if (!sub) fail('switchSubject');
  return subject;
}

/**
 * `switch`: o assunto deve ser escalar ou texto. `candidates` é o array de valores do `case`
 * (`case {a, b}` tem vários: basta um igual). Número: igualdade numérica; texto: igualdade de texto;
 * texto nunca é igual a número.
 */
export function switchMatch(subject, candidates) {
  for (const c of candidates) if (sameScalar(subject, c)) return true;
  return false;
}

// ---- valores de função --------------------------------------------------------------------------------

const isFunctionValue = (v) => v !== null && typeof v === 'object' && v.type === 'function';

/** callSync de um valor de função: consome o gerador até o fim (ignora pausas) e devolve o array de saídas. */
function runSync(it) {
  let r = it.next();
  while (!r.done) {
    // um pedido adiado (rt.callAsync: simulate/validate) dentro de algo que chama sem esperar (ode45, integral...): o erro entra no
    // gerador, na linha da chamada, e o pedido nunca é feito; uma promessa comum é abandonada sem virar rejeição sem tratamento
    if (r.value && typeof r.value.then === 'function') {
      if (!isDeferred(r.value)) r.value.then(null, () => {});
      r = it.throw(new ScriptError('asyncInSyncCall', {}));
      continue;
    }
    r = it.next();
  }
  return r.value;
}

// Pedido adiado: um thenable que só começa (chama `start`) quando alguém o espera (`then`: o `await` do modo rápido, o condutor da
// depuração ao receber o `yield`). Quem chama sem esperar (runSync) o reconhece e recusa antes de qualquer pedido à página.
const DEFERRED = Symbol('deferred');
const isDeferred = (v) => v !== null && typeof v === 'object' && v[DEFERRED] === true;
function deferred(start) {
  let p = null;
  return Object.freeze({
    [DEFERRED]: true,
    then(ok, ko) { p ??= new Promise((resolve) => resolve(start())); return p.then(ok, ko); },
  });
}

// `io` da execução corrente, instalado pelo condutor a cada execução (setActiveIo). Um handle guardado no
// workspace numa execução anterior capturou o `io` daquela execução; callSync usa o ativo, para que a saída
// de funções chamadas por ode45, fzero etc. chegue ao console da execução atual.
let activeIo = null;

/** Instala o `io` da execução corrente (chamado pelo condutor no início de cada execução). */
export function setActiveIo(io) { activeIo = io || null; callDepth = 0; }

// Profundidade de chamadas de funções do usuário: limite FIXO e igual nos dois modos (requisito 1; a pilha
// nativa do navegador é menor no modo rápido que no de depuração). 500 é o RecursionLimit padrão do MATLAB.
// checkCall soma, outputs subtrai; um erro encerra a execução (não há try/catch na v1) e setActiveIo zera.
export const MAX_CALL_DEPTH = 500;
let callDepth = 0;

/** Monta um valor de função (contrato v2 §4): `call` é gerador; `callSync` o executa de forma síncrona. */
function makeFunctionValue(fields, call, io) {
  const fv = {
    type: 'function', ...fields,
    call,
    callSync(args, nargout = 1) { return runSync(call(args, nargout, activeIo || io)); },
  };
  return Object.freeze(fv);
}

/** Handle de função local do usuário (`@nome`); `gen` é o gerador uf_<nome>(rt, io, nargout, args). */
export function userHandle(rt, name, gen, io) {
  return makeFunctionValue({ kind: 'handle', name, text: `@${name}`, nargin: -1 },
    function* call(args, nargout, io2) { return yield* gen(rt, io2 === undefined ? io : io2, nargout, args); }, io);
}

/** Handle de função do registro (`@sin`). */
export function registryHandle(name, io) {
  return makeFunctionValue({ kind: 'handle', name, text: `@${name}`, nargin: -1 },
    function* call(args, nargout, io2) { return callAuto(name, args, nargout, io2 === undefined ? io : io2); }, io);
}

/**
 * Função anônima: `gen(args, nargout, io)` é o gerador do corpo (devolve o array de saídas). As
 * variáveis usadas foram capturadas POR VALOR na criação (pelo código gerado, como parâmetros de uma
 * função de fechamento). `text` é o trecho original, para exibição.
 */
export function makeAnon(text, nparams, gen, io) {
  return makeFunctionValue({ kind: 'anonymous', name: null, text, nargin: nparams },
    function* call(args, nargout, io2) {
      if (args.length > nparams) fail('tooManyInputs', { name: text, max: nparams });
      return yield* gen(args, nargout, io2 === undefined ? io : io2);
    }, io);
}

// ---- valores de função, modo rápido (fase 4) -----------------------------------------------------------
// Mesmo formato de valor ({type:'function', kind, name, text, nargin, call, callSync}); aqui `fn` é uma função
// COMUM e `callSync` a chama direto. `call` é um gerador trivial em volta dela (um handle criado no modo rápido
// continua utilizável pelos auxiliares do modo de depuração).

function makeFunctionValueSync(fields, fn, io) {
  return Object.freeze({
    type: 'function', ...fields,
    call: function* call(args, nargout, io2) { return fn(args, nargout, io2 === undefined ? (activeIo || io) : io2); },
    callSync(args, nargout = 1) { return fn(args, nargout, activeIo || io); },
  });
}

/** Handle de função local do usuário (`@nome`); `fn` é uf_<nome>(rt, io, nargout, args), função comum. */
export function userHandleSync(rt, name, fn, io) {
  return makeFunctionValueSync({ kind: 'handle', name, text: `@${name}`, nargin: -1 },
    (args, nargout, io2) => fn(rt, io2, nargout, args), io);
}

/** Handle de função do registro (`@sin`), modo rápido. */
export function registryHandleSync(name, io) {
  return makeFunctionValueSync({ kind: 'handle', name, text: `@${name}`, nargin: -1 },
    (args, nargout, io2) => callAuto(name, args, nargout, io2), io);
}

/** Função anônima, modo rápido: `fn(args, nargout, io)` é o corpo (função comum que devolve o array de saídas). */
export function makeAnonSync(text, nparams, fn, io) {
  return makeFunctionValueSync({ kind: 'anonymous', name: null, text, nargin: nparams },
    (args, nargout, io2) => {
      if (args.length > nparams) fail('tooManyInputs', { name: text, max: nparams });
      return fn(args, nargout, io2);
    }, io);
}

// ---- valores de função que esperam, modo rápido (translate/async.js) ----------------------------------------------------
// Uma anônima ou um handle de função que chama simulate/validate (direto ou não) vira um valor com `callAsync` (devolve a promessa das
// saídas). `call` rende a promessa, que a depuração espera como qualquer outra; `callSync` (ode45, integral, arrayfun...) é o erro
// asyncInSyncCall, sem começar a simulação.

function makeFunctionValueAsync(fields, fn, io) {
  return Object.freeze({
    type: 'function', ...fields, waits: true,
    call: function* call(args, nargout, io2) { return yield deferred(() => fn(args, nargout, io2 === undefined ? (activeIo || io) : io2)); },
    callSync() { throw new ScriptError('asyncInSyncCall', {}); },
    callAsync(args, nargout = 1, io2) { return fn(args, nargout, io2 || activeIo || io); },
  });
}

/** Handle (`@nome`) de uma função do usuário que espera; `fn` é a async function uf_<nome>(rt, io, nargout, args). */
export function userHandleAsync(rt, name, fn, io) {
  return makeFunctionValueAsync({ kind: 'handle', name, text: `@${name}`, nargin: -1 },
    (args, nargout, io2) => fn(rt, io2, nargout, args), io);
}

/** Função anônima que espera: `fn(args, nargout, io)` é o corpo, uma async function que devolve o array de saídas. */
export function makeAnonAsync(text, nparams, fn, io) {
  return makeFunctionValueAsync({ kind: 'anonymous', name: null, text, nargin: nparams },
    async (args, nargout, io2) => {
      if (args.length > nparams) fail('tooManyInputs', { name: text, max: nparams });
      return fn(args, nargout, io2);
    }, io);
}

/** Chamada de uma variável que pode guardar uma função que espera (o código gerado espera o resultado com await). */
export function indexOrCallAwait(value, args, nargout, io) {
  if (isFunctionValue(value) && typeof value.callAsync === 'function') return value.callAsync(args, nargout, io);
  return indexOrCallSync(value, args, nargout, io);
}

/** Índice ou chamada, modo rápido: devolve SEMPRE um array de saídas. */
export function indexOrCallSync(value, args, nargout, io) {
  if (isFunctionValue(value)) return value.callSync(args, nargout);
  return [subsref(value, args)];
}

/**
 * Índice ou chamada: valor de função é chamado; qualquer outro valor é indexado. Devolve SEMPRE um
 * array de saídas (a indexação devolve um elemento).
 */
export function* indexOrCall(value, args, nargout, io) {
  if (isFunctionValue(value)) return yield* value.call(args, nargout, io);
  return [subsref(value, args)];
}

/**
 * Chama um valor de função de forma síncrona (equivale a `fn.callSync`; aceita também objetos só com `call`).
 */
export function callValueSync(fn, args, nargout, io) {
  if (!isFunctionValue(fn)) fail('badArgument', { name: 'função', detail: 'o argumento não é uma função.' });
  if (typeof fn.callSync === 'function') return fn.callSync(args, nargout);
  return runSync(fn.call(args, nargout, io));
}

/** Campo de um valor (`x.nome`): estrutura 1×1 (struct.js) ou propriedade de `sys` (sysProperty); os demais não têm campos. */
export function getField(value, name) {
  if (isTable(value)) {
    if (name === 'Properties') return scalarStruct([['VariableNames', nameList(value.names)], ['VariableDescriptions', nameList(value.descriptions ?? value.names.map(() => ''))]]);
    const i = value.names.indexOf(name);
    if (i < 0) return rtFail('tableNames', { name });
    return share(value.columns[i]);
  }
  if (isStruct(value)) return fieldOf(value, name);
  if (value !== null && typeof value === 'object' && value.type === 'sys') return rtSysProperty(value, name);
  return fail('fieldAccess', { name, type: describe(value) });
}

// ---- atribuição por caminho (estruturas) ---------------------------------------------------------------
// `r.a.b(3) = v` vira `v_r = rt.setPath(v_r, ["a", "b", [3]], v)`: cada passo é um nome de campo (texto) ou os índices de
// um parêntese (array). O valor antigo nunca é alterado: o caminho que muda é montado de novo e o resto é reaproveitado.

const isEmptyDouble = (v) => isMatrix(v) && v.rows === 0 && v.cols === 0;
/** Passo de caminho para c{i} (o código gerado não escreve objetos literais): os índices das chaves. */
export const braceStep = (subs) => ({ brace: subs });

function setAt(base, steps, i, value) {
  if (i === steps.length) return value;
  const step = steps[i];
  // c{i} = v e c{i}.a(2) = v: o conteúdo de uma posição da célula (que pode ser nova)
  if (step !== null && typeof step === 'object' && !Array.isArray(step) && step.brace) {
    const current = i === steps.length - 1 ? undefined : braceContent(base, step.brace);
    return braceAsgn(base, step.brace, setAt(current, steps, i + 1, value));
  }
  if (typeof step === 'string') {
    if (isTable(base)) {
      const index = base.names.indexOf(step);
      const current = index < 0 ? undefined : base.columns[index];
      return withTableColumn(base, step, setAt(current, steps, i + 1, value));
    }
    let s;
    if (base === undefined || isEmptyDouble(base)) s = emptyScalarStruct();
    else if (isStruct(base)) s = base;
    else return rtFail('fieldOnNonStruct', { name: step, type: describe(base) });
    if (s.elems.length !== 1) return rtFail('structArrayField', { name: step, size: `${s.rows}×${s.cols}` });
    const m = s.elems[0];
    return withField(s, step, setAt(m.has(step) ? m.get(step) : undefined, steps, i + 1, value));
  }
  // parêntese: o último passo é a atribuição indexada comum; antes de um campo, escolhe UM elemento de um array de estruturas
  if (i === steps.length - 1) return rtSubsasgn(base, step, value);
  const next = steps[i + 1];
  if (base !== undefined && !isStruct(base) && !isEmptyDouble(base)) return rtFail('fieldOnNonStruct', { name: String(next), type: describe(base) });
  const s = isStruct(base) ? base : null;
  const list = structPositionsOf(s ?? undefined, step, true);
  if (list.length !== 1) return rtFail('structArrayField', { name: String(next), size: `1×${list.length}` });
  const k = list[0];
  const n = s ? s.elems.length : 0;
  checkStructSize(Math.max(n, k + 1)); // antes de alocar e de descer no caminho: s(1e9).a = v é erro de tamanho
  const fields = s ? s.fields : [];
  const elem = k < n ? elementAt(s, k) : makeStruct(fields, [blankElement(fields)]);
  const changed = setAt(elem, steps, i + 1, value);
  const all = unionFields(fields, changed.fields);
  const size = Math.max(n, k + 1);
  const elems = new Array(size);
  for (let t = 0; t < size; t++) {
    if (t === k) { elems[t] = new Map(all.map((f) => [f, changed.elems[0].get(f)])); continue; }
    const old = t < n ? s.elems[t] : blankElement(fields);
    elems[t] = all.length === fields.length ? old : new Map(all.map((f) => [f, old.has(f) ? old.get(f) : empty()]));
  }
  return makeStruct(all, elems, 1, size);
}

/** Valor novo da variável depois de `raiz<passos> = value` (ver o comentário acima). `root` undefined: variável nova. */
export function setPath(root, steps, value) {
  return setAt(root, steps, 0, value);
}

/** Valor no caminho, ou undefined se ele ainda não existe (base de `end` em `s(end+1).a = ...` e `r.x(end+1) = ...`). */
export function peekPath(root, steps) {
  let v = root;
  for (const step of steps) {
    if (v === undefined) return undefined;
    if (step !== null && typeof step === 'object' && !Array.isArray(step) && step.brace) {
      try { v = braceContent(v, step.brace); } catch { return undefined; }
      continue;
    }
    if (typeof step === 'string') {
      if (isTable(v)) { v = v.columns[v.names.indexOf(step)]; continue; }
      if (!isStruct(v) || v.elems.length !== 1 || !v.elems[0].has(step)) return undefined;
      v = v.elems[0].get(step);
    } else {
      try { v = subsref(v, step); } catch { return undefined; }
    }
  }
  return v;
}

// ---- chamadas que esperam (translate/async.js) ---------------------------------------------------------
/**
 * simulate/validate: monta o pedido (arquivo da pasta e valores; um erro aqui sai na hora, na linha da chamada), pede ao host por
 * `io.evlm` e devolve a promessa das saídas. O código gerado espera com `yield` (depuração) ou `await` (rápido).
 */
export function callAsync(name, args, nargout, io) {
  const req = evlmRequest(name, args);
  if (!io || typeof io.evlm !== 'function') return rtFail('noEnvironment', { name });
  // o pedido à página só sai quando alguém espera (deferred): uma chamada sem espera é recusada antes de simular
  return deferred(() => Promise.resolve(io.evlm({ op: req.op, text: req.text, values: req.values, files: req.files, path: req.path, lang: io.lang }))
    .catch((e) => rtFail('evlmFailed', { file: req.file, detail: String(e?.message ?? e) }))
    .then((raw) => (name === 'simulate'
      ? [simulateResult(raw, req.file)]
      : validateResult(raw, Number(nargout) || 0, writeOutput))));
}

// ---- fminsearch, fminbnd e fzero esperando a função objetivo ----------------------------------------------------------
// A entrada do registro tem `steps(args)`: um gerador que rende cada avaliação como {fn, args} e recebe a primeira saída
// (runtime/fn-handles.js). Aqui ele é conduzido esperando a função quando ela espera (simulate na função objetivo).

/** Entrada com `steps` e a quantidade de saídas a devolver, com as mesmas verificações de callFunction. */
function steppedEntry(name, args, nargout) {
  const e = lookup(name);
  if (!e || typeof e.steps !== 'function') return rtFail('undefinedFunction', { name });
  if (args.length < e.minIn) rtFail('tooFewInputs', { name: e.name, min: e.minIn });
  if (args.length > e.maxIn) rtFail('tooManyInputs', { name: e.name, max: e.maxIn });
  const want = Math.max(1, Number(nargout) || 0);
  if (want > e.maxOut) rtFail('tooManyOutputs', { name: e.name, max: e.maxOut });
  return { e, want };
}

/**
 * Depuração: roda o gerador da função; cada avaliação roda o gerador da função do usuário como callSync (pausas e linhas são
 * ignoradas), mas uma promessa (simulate, validate) sobe ao condutor, que espera e devolve o valor ou lança o erro ali.
 */
export function* callSteps(name, args, nargout, io) {
  const { e, want } = steppedEntry(name, args, nargout);
  const it = e.steps(args);
  let r = it.next();
  while (!r.done) {
    const g = r.value.fn.call(r.value.args, 1, io || activeIo || undefined); // o io de quem chama: a execução corrente
    let s = g.next();
    while (!s.done) {
      if (s.value && typeof s.value.then === 'function') {
        let value, error, failed = false;
        try { value = yield s.value; } catch (err) { error = err; failed = true; }
        s = failed ? g.throw(error) : g.next(value);
      } else s = g.next();
    }
    r = it.next(s.value[0]);
  }
  return r.value.slice(0, want);
}

/** Modo rápido: o mesmo, esperando com await a função que espera (callAsync); as demais são chamadas direto. */
export async function callStepsAsync(name, args, nargout, io) {
  const { e, want } = steppedEntry(name, args, nargout);
  const it = e.steps(args);
  let r = it.next();
  while (!r.done) {
    const { fn, args: a } = r.value;
    const out = typeof fn.callAsync === 'function' ? await fn.callAsync(a, 1, io) : fn.callSync(a, 1);
    r = it.next(out[0]);
  }
  return r.value.slice(0, want);
}

// ---- chamadas do registro -----------------------------------------------------------------------------

// Funções cujo valor é descartado numa instrução (o MATLAB não mostra nada): tic devolve o id, rng a semente
// anterior, fprintf a contagem de bytes; warning, error e assert não têm saída útil.
const DISCARDED = new Set(['tic', 'rng', 'fprintf', 'warning', 'error', 'assert', 'figure', 'gcf']);

/** Texto de toc sem saída ("Elapsed time is X seconds."), como o MATLAB: 6 casas decimais. */
export const elapsedText = (seconds) => `Elapsed time is ${Number(seconds).toFixed(6)} seconds.\n`;

/**
 * Chamada de função do registro como INSTRUÇÃO (sem atribuição; docs/SCRIPT-RUNTIME.md "Funções chamadas
 * como instrução"). Devolve o array de saídas: vazio quando nada deve ir para `ans`.
 *   plotsWithoutOutput         -> desenha o gráfico (figures-auto.js) e devolve [];
 *   maxOut 0 (disp, clc, ...)  -> chama sem saída e devolve []; `decls` (disp/print) e `argNames` (plot e afins: nome simples
 *                                 de cada argumento ou null, para os rótulos automáticos) são opcionais;
 *   summary                    -> imprime o resumo da tabela (fn-table-ops.js) e devolve [];
 *   toc                        -> imprime "Elapsed time is X seconds." por writeOutput e devolve [];
 *   tic, rng, fprintf          -> valor descartado, devolve [];
 *   demais                     -> as saídas (o código gerado atribui a primeira a `ans`).
 */
export function callStmt(name, args, io, decls, argNames) {
  const e = lookup(name);
  if (!e) return fail('undefinedFunction', { name });
  // Funções que desenham quando chamadas sem saída (bode, step, nyquist, hist...).
  if (e.plotsWithoutOutput) { drawAuto(e.name, args, argNames); return []; }
  if (e.maxOut === 0) {
    if (args.length < e.minIn) rtFail('tooFewInputs', { name: e.name, min: e.minIn });
    if (args.length > e.maxIn) rtFail('tooManyInputs', { name: e.name, max: e.maxIn });
    e.fn(args, 0, io, decls, argNames);
    return [];
  }
  const outs = callFunction(name, args, 1);
  if (e.name === 'summary') { // como no MATLAB: sem saída, imprime o resumo em vez de mostrar a estrutura
    writeOutput(summaryText(args[0]));
    return [];
  }
  if (e.name === 'toc') {
    writeOutput(elapsedText(outs[0]));
    return [];
  }
  if (DISCARDED.has(e.name)) return [];
  return outs;
}

/** Chamada com saída pedida (nargout >= 1): função sem saída (maxOut 0) é erro `noOutput`. */
export function callValue(name, args, nargout) {
  const e = lookup(name);
  if (e && e.maxOut === 0) return fail('noOutput', { name: e.name });
  return callFunction(name, args, nargout);
}

/** nargout só conhecido na execução (corpo de função anônima/handle): 0 = instrução, senão valor. */
export function callAuto(name, args, nargout, io) {
  return nargout <= 0 ? callStmt(name, args, io) : callValue(name, args, nargout);
}

// ---- funções do usuário --------------------------------------------------------------------------------

/** nargin/nargout na entrada de uma função do usuário (fora do try: o erro vale para a linha da chamada). */
export function checkCall(name, args, nargout, maxIn, maxOut) {
  if (args.length > maxIn) fail('tooManyInputs', { name, max: maxIn });
  if (nargout > maxOut) fail('tooManyOutputs', { name, max: maxOut });
  if (++callDepth > MAX_CALL_DEPTH) { callDepth = 0; fail('recursionTooDeep', { limit: MAX_CALL_DEPTH, name }); }
}

/**
 * Saídas de uma função do usuário. Com nargout >= 1 todas as saídas pedidas devem estar atribuídas;
 * com nargout = 0 devolve a primeira se existir, senão nenhuma.
 */
export function outputs(name, nargout, values, names) {
  if (callDepth > 0) callDepth--;
  if (nargout <= 0) return values.length > 0 && values[0] !== undefined ? [values[0]] : [];
  const out = [];
  for (let i = 0; i < nargout; i++) {
    if (values[i] === undefined) fail('outputNotAssigned', { name, output: names[i] });
    out.push(values[i]);
  }
  return out;
}

/** Atribuição múltipla: garante que a chamada devolveu os valores necessários (`need` = último alvo usado). */
export function takeOutputs(outs, need) {
  if (outs.length < need) fail('outputsMissing', { index: need, got: outs.length });
  return outs;
}

// ---- bloco arguments --------------------------------------------------------------------------------------

const toRealArrays = (v) => {
  if (typeof v === 'number' || typeof v === 'boolean' || isMatrix(v)) return toMatrix(v);
  return null;
};

function everyElement(m, test) {
  const n = m.rows * m.cols;
  for (let k = 0; k < n; k++) if (!test(m.re[k], m.im ? m.im[k] : 0)) return false;
  return true;
}

const VALIDATORS = {
  mustBeReal: (v) => classOf(v) !== 'double' && classOf(v) !== 'logical' ? false : !(isMatrix(v) && v.im),
  mustBeNumeric: (v) => classOf(v) === 'double',
  mustBeFinite: (v, m) => !!m && everyElement(m, (re, im) => Number.isFinite(re) && Number.isFinite(im)),
  mustBeInteger: (v, m) => !!m && !m.im && everyElement(m, (re) => Number.isInteger(re)),
  mustBePositive: (v, m) => !!m && !m.im && everyElement(m, (re) => re > 0),
  mustBeNonnegative: (v, m) => !!m && !m.im && everyElement(m, (re) => re >= 0),
  mustBeNegative: (v, m) => !!m && !m.im && everyElement(m, (re) => re < 0),
  mustBeNonpositive: (v, m) => !!m && !m.im && everyElement(m, (re) => re <= 0),
  mustBeNonzero: (v, m) => !!m && everyElement(m, (re, im) => re !== 0 || im !== 0),
  mustBeNonempty: (v) => { const [r, c] = sizeOf(v); return r * c > 0; },
};

/** Nomes de validadores aceitos (resolve.js usa para dar erro de compilação nos demais). */
export const SUPPORTED_VALIDATORS = Object.freeze(Object.keys(VALIDATORS));
export const SUPPORTED_ARGUMENT_CLASSES = Object.freeze(['double', 'logical', 'char', 'sys', 'function_handle']);

const CLASS_OF = { function_handle: 'function' };

/**
 * Verifica um argumento de função contra o bloco `arguments`: tamanho (`dims`: [linhas|null, colunas|null]),
 * classe (`double`, `logical`, `char`, `sys`, `function_handle`; sem conversão) e validadores, nesta ordem.
 * Devolve o próprio valor.
 */
export function argCheck(func, name, value, dims, cls, validators) {
  if (dims) {
    const [r, c] = sizeOf(value);
    if ((dims[0] !== null && dims[0] !== r) || (dims[1] !== null && dims[1] !== c)) {
      fail('argSize', { func, name, expected: `${dims[0] === null ? ':' : dims[0]}×${dims[1] === null ? ':' : dims[1]}`, r, c });
    }
  }
  if (cls) {
    const want = CLASS_OF[cls] || cls;
    if (classOf(value) !== want) fail('argClass', { func, name, expected: cls, got: describe(value) });
  }
  if (validators) {
    const m = toRealArrays(value);
    for (const vname of validators) {
      if (!VALIDATORS[vname](value, m)) fail('argValidator', { func, name, validator: vname });
    }
  }
  return value;
}


// ---- escrita sem cópia (docs/SCRIPT-STUDIO.md seção 6.3) ------------------------------------------------
// Uma matriz com `owner === nome` pertence só à variável `nome`: foi criada por uma atribuição indexada a ela e
// nenhuma leitura criou outra referência desde então (toda leitura passa por share, que zera a posse). Nesse
// caso A(i) = v e A(i,j) = v com índices válidos e valor real escalar escrevem no próprio array, sem copiar:
// preencher uma matriz elemento a elemento passa de O(n²) para O(n). Mesmo resultado que subsasgn (que copia).

/** Leitura de variável que pode criar outra referência: a matriz deixa de ter posse exclusiva. */
export function share(v) {
  if (v !== null && typeof v === 'object' && v.type === 'matrix') v.owner = null;
  return v;
}

/**
 * A(:,j) = V ou A(i,:) = V no próprio array de A (já possuída, real, não lógica): V é um número (preenche a fatia) ou
 * uma matriz real não lógica, não complexa, vetor com tantos elementos quanto a fatia (qualquer orientação, como no
 * subsasgn genérico). Índice fora dos limites, não inteiro ou qualquer outro formato: devolve false sem escrever
 * nada, e o caminho genérico dá o mesmo resultado ou o mesmo erro. V nunca compartilha buffer com A: a leitura de A
 * como valor passa por share (zera a posse) e subsref copia.
 */
function ownedSliceWrite(A, s0, s1, V) {
  let n; let offset; let stride;
  if (s0 === COLON && typeof s1 === 'number' && Number.isInteger(s1) && s1 >= 1 && s1 <= A.cols && A.rows >= 1) {
    n = A.rows; offset = (s1 - 1) * A.rows; stride = 1;
  } else if (s1 === COLON && typeof s0 === 'number' && Number.isInteger(s0) && s0 >= 1 && s0 <= A.rows && A.cols >= 1) {
    n = A.cols; offset = s0 - 1; stride = A.rows;
  } else return false;
  if (typeof V === 'number') {
    for (let t = 0; t < n; t++) A.re[offset + t * stride] = V;
    return true;
  }
  if (V === null || typeof V !== 'object' || V.type !== 'matrix' || V.im !== null || V.logical || V.dims !== null
    || V.re === A.re || (V.rows !== 1 && V.cols !== 1) || V.rows * V.cols !== n) return false;
  const vre = V.re;
  for (let t = 0; t < n; t++) A.re[offset + t * stride] = vre[t];
  return true;
}

/** A(subs...) = V para a variável `token`: no próprio array quando possível, senão subsasgn (cópia nova, possuída). */
export function subsasgnOwned(A, subs, V, token) {
  if (typeof V === 'number' && A !== undefined && A !== null && typeof A === 'object' && A.owner === token
    && A.type === 'matrix' && A.im === null && !A.logical) {
    if (subs.length === 1) {
      const i = subs[0];
      if (typeof i === 'number' && Number.isInteger(i) && i >= 1 && i <= A.rows * A.cols) { A.re[i - 1] = V; return A; }
    } else if (subs.length === 2) {
      const i = subs[0], j = subs[1];
      if (typeof i === 'number' && typeof j === 'number' && Number.isInteger(i) && Number.isInteger(j)
        && i >= 1 && j >= 1 && i <= A.rows && j <= A.cols) { A.re[(j - 1) * A.rows + (i - 1)] = V; return A; }
    }
  }
  if (subs.length === 2 && A !== undefined && A !== null && typeof A === 'object' && A.owner === token
    && A.type === 'matrix' && A.im === null && !A.logical && A.dims === null && ownedSliceWrite(A, subs[0], subs[1], V)) return A;
  const r = rtSubsasgn(A, subs, V);
  // Só reivindica a posse de um resultado novo, sem buffer compartilhado com A ou V.
  if (r !== null && typeof r === 'object' && r.type === 'matrix' && r !== A && r !== V
    && !(A && typeof A === 'object' && A.re === r.re) && !(V && typeof V === 'object' && V.re === r.re)) r.owner = token;
  return r;
}


// ---- tamanho fixo no laço (docs/SCRIPT-STUDIO.md seção 6.3, fase 5) ------------------------------------------------
// Antes de um laço em que a variável A só aparece como A(i) ou A(i,j) (leitura, ou escrita com índices e valor
// number), o código gerado chama rt.hoistReal(A, escreve, "A"): se A é uma matriz real (não lógica, não complexa),
// devolve a própria matriz (ou, se o laço escreve e a posse não é da variável, uma cópia só dela, igual ao que a
// primeira escrita indexada faria); senão null. O código lê então o Float64Array e as dimensões UMA vez
// (rt.matRe, rt.matRows, rt.matCols) e, dentro do laço, lê/escreve direto com a verificação de limites
// `1 <= i <= n` e rt.isInt(i); qualquer outro caso (fora dos limites, não inteiro, não matriz real) cai no
// caminho genérico, que dá o mesmo resultado ou o mesmo erro (mesmo código, mesma linha) da depuração.

/** Matriz real não lógica de A (ou null); com `own`, garante que a posse é da variável `token` (copia se preciso). */
export function hoistReal(A, own, token) {
  if (A === null || typeof A !== 'object' || A.type !== 'matrix' || A.im !== null || A.logical) return null;
  if (own && A.owner !== token) {
    const c = makeMatrix(A.rows, A.cols, A.re.slice(), null, false);
    c.owner = token;
    return c;
  }
  return A;
}

// ---- soma fundida (fase 6: etapas 2 e 3 do plano de laços com matrizes) --------------------------------------------
// `x = x + y`, `b = b - lr*db`, `h = tanh(A*x + B*h + b)`: uma cadeia de + e - (opcionalmente com termos escalar*matriz e
// um tanh por fora) vira UM laço, sem as matrizes intermediárias. Cada termo chega pronto (já calculado, na ordem do
// código), como par (valor, escala). A ordem das operações em cada elemento é a das operações separadas
// ((t0 ± t1) ± t2 ..., termo = escala*valor), portanto o resultado é idêntico bit a bit. Devolve null, sem efeito
// algum, quando qualquer termo não é número real ou matriz real não lógica 2-D, quando as matrizes não têm o mesmo
// tamanho, ou quando o resultado seria escalar/vazio: o gerador então cai na expressão genérica (mesmos erros).
// Posse: se um termo é matriz possuída pela variável `token` (a que recebe o resultado), o resultado é escrito nela
// mesma (lê-se o índice k de todos os termos antes de escrever o k); senão o resultado é uma matriz nova, que passa a
// ser possuída por `token`.
export function fuseSum(fname, token, signs, ...a) {
  const L = signs.length;
  let rows = -1, cols = -1, owned = null;
  for (let l = 0; l < L; l++) {
    const v = a[2 * l];
    if (typeof v === 'number') continue;
    if (v === null || typeof v !== 'object' || v.type !== 'matrix' || v.im !== null || v.logical || v.dims !== null) return null;
    if (rows < 0) { rows = v.rows; cols = v.cols; } else if (v.rows !== rows || v.cols !== cols) return null;
    if (owned === null && v.owner === token) owned = v;
  }
  const n = rows * cols;
  if (rows < 0 || n <= 1) return null;
  let out;
  if (owned !== null) {
    out = owned;
    const oa = out.re;
    for (let l = 0; l < L; l++) {
      const v = a[2 * l];
      if (typeof v === 'number' || v.re === oa) continue;
      if (v.re.buffer === oa.buffer && v.re.byteOffset < oa.byteOffset + oa.byteLength && oa.byteOffset < v.re.byteOffset + v.re.byteLength) return null;
    }
  } else {
    out = makeMatrix(rows, cols, null);
    out.owner = token;
  }
  const ore = out.re;
  const arr = new Array(L), cst = new Array(L), sc = new Array(L);
  for (let l = 0; l < L; l++) {
    const v = a[2 * l], s = a[2 * l + 1];
    if (typeof v === 'number') { arr[l] = null; cst[l] = s * v; sc[l] = 1; } else { arr[l] = v.re; cst[l] = 0; sc[l] = s; }
  }
  const tanh = fname === 'tanh';
  // Caminhos especializados (mesma conta, mesma ordem, sem o laço interno sobre os termos).
  if (L === 2 && arr[0] !== null && arr[1] !== null && !tanh) {
    const x = arr[0], y = arr[1], s0 = sc[0], s1 = sc[1];
    if (signs.charCodeAt(1) === 45) {
      if (s0 === 1 && s1 === 1) for (let k = 0; k < n; k++) ore[k] = x[k] - y[k];
      else for (let k = 0; k < n; k++) ore[k] = x[k] * s0 - y[k] * s1;
    } else if (s0 === 1 && s1 === 1) for (let k = 0; k < n; k++) ore[k] = x[k] + y[k];
    else for (let k = 0; k < n; k++) ore[k] = x[k] * s0 + y[k] * s1;
    return out;
  }
  if (L === 3 && arr[0] !== null && arr[1] !== null && arr[2] !== null && signs === '+++' && sc[0] === 1 && sc[1] === 1 && sc[2] === 1) {
    const x = arr[0], y = arr[1], z = arr[2];
    if (tanh) for (let k = 0; k < n; k++) ore[k] = Math.tanh((x[k] + y[k]) + z[k]);
    else for (let k = 0; k < n; k++) ore[k] = (x[k] + y[k]) + z[k];
    return out;
  }
  const minus = new Array(L);
  for (let l = 0; l < L; l++) minus[l] = signs.charCodeAt(l) === 45;
  for (let k = 0; k < n; k++) {
    let acc = arr[0] === null ? cst[0] : arr[0][k] * sc[0];
    for (let l = 1; l < L; l++) {
      const x = arr[l] === null ? cst[l] : arr[l][k] * sc[l];
      acc = minus[l] ? acc - x : acc + x;
    }
    ore[k] = tanh ? Math.tanh(acc) : acc;
  }
  return out;
}
export const matRe = (A) => A.re;
export const matRows = (A) => A.rows;
export const matCols = (A) => A.cols;
/** Number.isInteger: índices do caminho direto (um número inteiro entre 1 e o tamanho da dimensão). */
export const isInt = Number.isInteger;


// ---- laço for sobre um intervalo (fase 5) ------------------------------------------------------------------
// `for k = a:s:b` não aloca o vetor (como no MATLAB, o laço não tem o limite de elementos de uma matriz):
// os dois modos usam a mesma descrição [n, base, inc, last] de rangeSpec, e o elemento i vale
// base + i·inc (o último vale `last`), exatamente os valores de a:s:b.

/** [n, base, inc, last] de a:b ou a:s:b para um laço for. */
export function forRange(a, b, c) {
  const { n, base, inc, last } = rangeSpec(a, b, c);
  if (!Number.isFinite(n)) rtFail('rangeTooLong', { n, limit: Number.MAX_SAFE_INTEGER });
  return [n, base, inc, last];
}

/** Valores do laço (modo de depuração): os mesmos que o laço nativo do modo rápido calcula. */
export function* rangeValues(spec) {
  const n = spec[0], base = spec[1], inc = spec[2], last = spec[3];
  for (let i = 0; i < n; i++) yield i === n - 1 ? last : base + i * inc;
}


// ---- chamadas escalares do modo rápido (fase 5) -------------------------------------------------------------
// Para as funções de types.js NUM_FUNCTIONS com argumentos number: a mesma implementação do registro (e.fn),
// sem as verificações de aridade (o tradutor só emite com a aridade certa) nem os arrays de saída.
// Resultado idêntico a rt.one(rt.callFunction(nome, args, 1), nome).
export function callNum1(name, a) {
  const r = lookup(name).fn([a], 1);
  return Array.isArray(r) ? r[0] : r;
}
export function callNum2(name, a, b) {
  const r = lookup(name).fn([a, b], 1);
  return Array.isArray(r) ? r[0] : r;
}
