// EEVL Scripts · infraestrutura compartilhada: scripts de inicialização e funções do usuário compiladas
// para outros Workers (por exemplo, o do simulador rápido). Contrato em docs/SCRIPT-EXECUTION.md.
//
// Todo JavaScript executado vem de translate() (modo rápido) + validateGenerated e é carregado como módulo por
// Blob URL (`import()`); nunca eval/Function. O módulo gerado recebe `rt` como argumento (main(rt, env, io) e
// uf_x(rt, io, nargout, args)); aqui `rt` é o mesmo objeto montado pelo runtime-worker.js (runtime + support).
//
//   compileScript(source, {knownVariables, exportFunctions, name, lang}) -> {ok, code, errors}
//   loadModule(code, {loader})                    -> Promise<módulo>
//   createScriptContext({rt, now})                -> {rt, io, output, messages, ...}
//   runMain(module, ctx, {inputs})                -> Promise<{ok, error, vars, texts, output, figures, skipped}>
//   bindFunction(module, ctx, name, {nargin, nargout}) -> call(argsArray) -> array de number | Float64Array
//   toRuntime(v) / fromRuntime(v)

import * as runtime from '../runtime/runtime.js';
import * as support from '../translate/support.js';
import { translate } from '../translate/translate.js';
import { Conductor } from './conductor.js';
import { makeMatrix, fromRows, isMatrix, canon } from '../runtime/value.js';

let sharedRt = null;
/** `rt` único do contexto (mesma composição do runtime-worker.js). */
export function defaultRuntime() {
  if (!sharedRt) sharedRt = Object.freeze({ ...runtime, ...support });
  return sharedRt;
}

export function compileScript(source, { knownVariables = [], exportFunctions = [], name = 'script', lang } = {}) {
  let res;
  try {
    res = translate(String(source ?? ''), { mode: 'fast', validate: true, knownVariables, exportFunctions, name, lang });
  } catch (e) {
    return { ok: false, code: null, errors: [{ code: 'internalError', params: { detail: String(e && e.message || e) }, message: String(e && e.message || e) }] };
  }
  if (!res.ok) return { ok: false, code: null, errors: res.errors };
  return { ok: true, code: res.code, errors: [], functions: res.functions, functionArity: res.functionArity };
}

/**
 * Carrega o texto emitido como módulo. Navegador: Blob + URL.createObjectURL + import() e revogação.
 * `loader(code)` (opcional, para testes em Node) substitui o caminho de Blob.
 */
export async function loadModule(code, { loader } = {}) {
  if (typeof code !== 'string') throw new TypeError('loadModule: código ausente (compileScript falhou?)');
  let mod;
  if (loader) mod = await loader(code);
  else {
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    try { mod = await import(/* @vite-ignore */ url); } finally { URL.revokeObjectURL(url); }
  }
  if (mod && mod.__userFunctions) Object.freeze(mod.__userFunctions);
  return mod;
}

/** Contexto de execução sem Host: `rt` e um Conductor cujas mensagens são coletadas. */
export function createScriptContext({ rt = defaultRuntime(), lang = 'pt-BR', now } = {}) {
  const ctx = { rt, lang, output: [], figures: [], messages: [], conductor: null, env: null, errors: [] };
  ctx.reset = () => {
    ctx.output.length = 0; ctx.figures.length = 0; ctx.messages.length = 0; ctx.errors.length = 0;
    ctx.env = Object.create(null);
    const post = (m) => {
      if (m.type === 'out') ctx.output.push(m.kind === 'warning' ? { warning: m.text } : m.text);
      else if (m.type === 'fig') ctx.figures.push(...(m.ops || []));
      else if (m.type === 'error') ctx.errors.push(m.error);
      else ctx.messages.push(m);
    };
    ctx.conductor = new Conductor({ post, env: ctx.env, decls: Object.create(null), lang, rt, ...(now ? { now } : {}) });
    ctx.io = ctx.conductor.io;
    ctx.conductor.installRuntime();
  };
  ctx.reset();
  return ctx;
}

/** Valor JS -> valor do runtime: number | number[] (linha) | number[][] | Float64Array (coluna) | valor do runtime. */
export function toRuntime(v) {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof Float64Array) return v.length === 1 ? v[0] : makeMatrix(v.length, 1, v.slice());
  if (Array.isArray(v)) {
    if (v.length && Array.isArray(v[0])) return fromRows(v);
    return v.length === 1 ? Number(v[0]) : makeMatrix(1, v.length, Float64Array.from(v));
  }
  if (v && v.re !== undefined && v.im !== undefined && !isMatrix(v)) {
    if (typeof v.re === 'number' && typeof v.im === 'number') return runtime.complexScalar(v.re, v.im);
    // vetor complexo (coluna): {re: Float64Array|number[], im: Float64Array|number[]}
    const re = Float64Array.from(v.re), im = Float64Array.from(v.im);
    return re.length === 1 ? runtime.complexScalar(re[0], im[0]) : makeMatrix(re.length, 1, re, im);
  }
  return v;
}

/**
 * Valor do runtime -> JS puro: number, number[][] (linhas), {re, im} (cada parte nas mesmas formas) ou
 * `undefined` se não numérico (texto, handle, sys...).
 */
export function fromRuntime(v) {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (!isMatrix(v)) return undefined;
  const rows = (arr) => { const out = []; for (let i = 0; i < v.rows; i++) { const r = new Array(v.cols); for (let j = 0; j < v.cols; j++) r[j] = arr[j * v.rows + i]; out.push(r); } return out; };
  if (v.im) return { re: v.rows * v.cols === 1 ? v.re[0] : rows(v.re), im: v.rows * v.cols === 1 ? v.im[0] : rows(v.im) };
  if (v.rows * v.cols === 1) return v.re[0];
  return rows(v.re);
}

/** Executa main() com `inputs` injetados em env; devolve as variáveis numéricas do workspace. */
export async function runMain(module, ctx, { inputs = {} } = {}) {
  if (typeof module.main !== 'function') throw new Error('módulo sem main()');
  ctx.reset();
  for (const k of Object.keys(inputs)) ctx.env[k] = toRuntime(inputs[k]);
  const c = ctx.conductor;
  const done = c.runFast(() => module.main(ctx.rt, ctx.env, c.io));
  if (done && typeof done.then === 'function') await done;
  const vars = {};
  const skipped = [];
  const texts = {};   // text values (char) of the workspace, apart from `vars` (which stays numeric for every caller that reads it)
  for (const name of Object.keys(ctx.env)) {
    const v = fromRuntime(ctx.env[name]);
    if (v === undefined) { skipped.push({ name, reason: 'not numeric' }); if (typeof ctx.env[name] === 'string') texts[name] = ctx.env[name]; } else vars[name] = v;
  }
  const figures = typeof ctx.rt.snapshotFigures === 'function' ? ctx.rt.snapshotFigures() : [];
  return { ok: ctx.errors.length === 0, error: ctx.errors[0] || null, vars, texts, output: [...ctx.output], figures, figureOps: [...ctx.figures], skipped };
}

/**
 * Liga uma função do usuário exportada (`exportFunctions`). `call(args)` com args = array de number |
 * Float64Array (vira vetor coluna) | number[][]; devolve array de `nargout` itens: number, Float64Array
 * (coluna, ordem de coluna) ou `{re, im}` (complexo: números ou Float64Array). Síncrono, sem mensagens: erros viram exceção com `line`/`code`.
 */
export function bindFunction(module, ctx, name, { nargin, nargout = 1 } = {}) {
  const table = module.__userFunctions;
  const fn = table && Object.prototype.hasOwnProperty.call(table, name) ? table[name] : null;
  if (typeof fn !== 'function') throw new Error(`função não exportada: ${name}`);
  const { rt, io } = ctx;
  const n = nargin ?? fn.length;
  return function call(args) {
    const a = new Array(args.length);
    for (let i = 0; i < args.length; i++) a[i] = toRuntime(args[i]);
    const out = fn(rt, io, nargout, a);
    const res = new Array(nargout);
    for (let i = 0; i < nargout; i++) {
      const v = canon(out[i]);
      if (typeof v === 'number') res[i] = v;
      else if (typeof v === 'boolean') res[i] = v ? 1 : 0;
      else if (isMatrix(v) && !v.im) res[i] = v.re.slice();
      else if (isMatrix(v) && v.im) res[i] = v.re.length === 1 ? { re: v.re[0], im: v.im[0] } : { re: v.re.slice(), im: v.im.slice() };   // complexo: {re, im}
      else throw new Error(`saída ${i + 1} de ${name} não é numérica real`);
    }
    return res;
  };
}
