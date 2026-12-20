// Resolução estática de nomes e escopos do tradutor (fase 3). Módulo ESM puro, sem DOM.
// Referência: docs/SCRIPT-STUDIO.md seção 6 ("Variável ou função") e seção 8.
//
// Regra (aplicada pelo tradutor, igual nos dois modos): um identificador atribuído ANTES (na ordem do
// texto) no mesmo escopo, ou que é parâmetro, é variável; senão procura-se a função local, depois o
// registro (`lookup`); senão `rt.undefinedName(...)` só quando a linha for alcançada. `pi` e `π` sempre
// vão ao registro (as funções são acrescentadas à parte). No lado direito de `x = x + 1` o `x` do lado
// direito ainda não é variável se ainda não foi atribuído (o alvo entra no escopo depois do valor).
// `knownVariables` são nomes já existentes no workspace (escopo do script apenas).
//
// A resolução não altera a AST: devolve tabelas (Map/Set indexados pelo nó) em `info`:
//   ident    Ident -> 'var' | 'func' | 'builtin' | 'undefined' | 'nargin' | 'nargout'
//   call     CallOrIndex -> 'index' | 'func' | 'builtin' | 'undefined'  (índice ou chamada)
//   handle   FuncHandle -> 'func' | 'builtin' | 'undefined'
//   anon     AnonFn -> {captures: [nomes capturados por valor]}
//   end      End -> {owner: CallOrIndex ou alvo indexado, k, n}   (o `end` liga ao valor indexado mais interno)
//   endOwners  Set dos nós que têm algum `end` ligado a eles
//   checked  Set de nós-alvo (Ident, CallOrIndex ou Declarator) cuja atribuição passa por checagem de declaração
//   funcs    Map nome -> nó Function;  funcInfo Map Function -> {vars: [nomes], mangled}
// e `errors`, a lista de erros de compilação (formato dos erros de sintaxe).

import { protectedVariableName, protectedFunctionName } from './protected-names.js';
import { lookup } from '../runtime/registry.js';
import {
  makeCompileError, SUPPORTED_VALIDATORS, SUPPORTED_ARGUMENT_CLASSES,
} from './support.js';

/** Nome JS seguro: letras ASCII, dígitos e _ ficam; qualquer outro caractere vira `_u` + 4 dígitos hexadecimais. */
/** Nome da variável que um alvo de atribuição altera: x em x, x(2), x.a, x(k).a.b(3) (null se não houver). */
export function targetRoot(t) {
  let c = t;
  while (c && (c.type === 'Field' || c.type === 'CallOrIndex')) c = c.type === 'Field' ? c.object : c.callee;
  return c && c.type === 'Ident' ? c.name : null;
}

export function mangle(name) {
  let s = '';
  for (const ch of name) {
    if (/[A-Za-z0-9_]/.test(ch)) s += ch;
    else s += `_u${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
  }
  return s;
}

const ALWAYS_BUILTIN = new Set(['pi', 'π']);

class Scope {
  constructor(kind, parent = null) {
    this.kind = kind; // 'script' | 'function' | 'anon'
    this.parent = parent;
    this.vars = new Set();
    this.declared = new Set();
    this.assignedHere = new Set();
    this.captures = new Set();
    this.persist = new Set(); // nomes `persistent` (só em função)
    this.fn = null;
    this.known = null; // só no script
  }

  isVar(name) {
    if (this.vars.has(name)) return true;
    if (this.kind === 'anon' && this.parent.isVar(name)) {
      this.captures.add(name);
      this.vars.add(name);
      return true;
    }
    return false;
  }
}

export function resolve(ast, { knownVariables = [], externalFunctionNames = new Set() } = {}) {
  const errors = [];
  const info = {
    ident: new Map(),
    call: new Map(),
    handle: new Map(),
    anon: new Map(),
    end: new Map(),
    endOwners: new Set(),
    checked: new Set(),
    funcs: new Map(),
    funcInfo: new Map(),
  };
  const err = (code, params, node) => errors.push(makeCompileError(code, params, node && node.loc));

  // Funções locais primeiro: podem ser chamadas antes da definição, que fica no fim do arquivo.
  const fnByMangled = new Map();
  for (const fn of ast.functions || []) {
    if (protectedFunctionName(fn.name)) err('protectedName', { name: fn.name }, fn);
    const old = info.funcs.get(fn.name);
    if (old) { err('duplicateFunction', { name: fn.name, line: old.loc.line }, fn); continue; }
    info.funcs.set(fn.name, fn);
    // Nomes diferentes que geram o mesmo uf_<mangled> (α1 e _u03B11) dariam um módulo inválido.
    const m = mangle(fn.name);
    if (fnByMangled.has(m)) err('nameCollision', { a: fnByMangled.get(m), b: fn.name }, fn);
    else fnByMangled.set(m, fn.name);
  }

  const known = new Set(knownVariables);
  const protectedVariable = (name, node) => {
    if (protectedVariableName(name) || info.funcs.has(name) || externalFunctionNames.has(name))
      err('protectedName', { name }, node);
  };

  function classify(name, scope) {
    if (scope.isVar(name)) return 'var';
    if (scope.kind === 'function') {
      if (name === 'nargin') return 'nargin';
      if (name === 'nargout') return 'nargout';
    }
    if (info.funcs.has(name)) return 'func';
    if (ALWAYS_BUILTIN.has(name) || lookup(name)) return 'builtin';
    return 'undefined';
  }

  // ---- expressões ----------------------------------------------------------------------------------
  // ctx = {ends: pilha de {owner, k, n}}; função e anônima começam com pilha vazia.
  function expr(n, scope, ctx) {
    if (!n) return;
    switch (n.type) {
      case 'Number': case 'String': case 'Colon': return;
      case 'Ident': info.ident.set(n, classify(n.name, scope)); return;
      case 'End': {
        const top = ctx.ends[ctx.ends.length - 1];
        if (!top) {
          if (ctx.inCall) err('endInFunctionCall', { name: ctx.inCall }, n);
          else err('endOutsideIndex', {}, n);
          return;
        }
        info.end.set(n, top);
        info.endOwners.add(top.owner);
        return;
      }
      case 'Range': expr(n.start, scope, ctx); expr(n.step, scope, ctx); expr(n.stop, scope, ctx); return;
      case 'Binary': expr(n.left, scope, ctx); expr(n.right, scope, ctx); return;
      case 'Unary': case 'Postfix': expr(n.operand, scope, ctx); return;
      case 'Paren': expr(n.expression, scope, ctx); return;
      case 'Matrix': case 'Cell': for (const row of n.rows) for (const e of row) expr(e, scope, ctx); return;
      case 'NamedArg': err('namedArgNotSupported', { name: n.name }, n); expr(n.value, scope, ctx); return;
      case 'Field': expr(n.object, scope, ctx); return;
      case 'CallOrIndex': callOrIndex(n, scope, ctx); return;
      case 'AnonFn': anonFn(n, scope); return;
      case 'FuncHandle': {
        if (n.name.includes('.')) { err('handleQualified', { name: n.name }, n); return; }
        if (info.funcs.has(n.name)) info.handle.set(n, 'func');
        else if (ALWAYS_BUILTIN.has(n.name) || lookup(n.name)) info.handle.set(n, 'builtin');
        else info.handle.set(n, 'undefined');
        return;
      }
      default: return;
    }
  }

  function callOrIndex(n, scope, ctx) {
    let kind = 'index';
    if (n.callee.type === 'Ident') {
      const k = classify(n.callee.name, scope);
      info.ident.set(n.callee, k);
      kind = k === 'var' ? 'index' : (k === 'func' || k === 'builtin' || k === 'undefined') ? k : 'undefined';
      // c{i} só numa variável: f{1} de uma função não existe (o nome ainda não atribuído continua erro na execução)
      if (n.brace && (kind === 'func' || kind === 'builtin')) err('braceOnFunction', { name: n.callee.name }, n);
    } else expr(n.callee, scope, ctx);
    info.call.set(n, kind);
    if (kind === 'index') {
      n.args.forEach((a, i) => {
        ctx.ends.push({ owner: n, k: i + 1, n: n.args.length });
        expr(a, scope, ctx);
        ctx.ends.pop();
      });
    } else {
      // Chamada de função: `end` dentro dos argumentos continua ligado ao índice externo, como em A(min(end, 3)).
      const saved = ctx.inCall;
      ctx.inCall = n.callee.name;
      for (const a of n.args) expr(a, scope, ctx);
      ctx.inCall = saved;
    }
  }

  function anonFn(n, scope) {
    const s = new Scope('anon', scope);
    for (const p of n.params) if (!p.ignored) { protectedVariable(p.name, p); s.vars.add(p.name); }
    expr(n.body, s, { ends: [], inCall: null });
    info.anon.set(n, { captures: [...s.captures] });
    // Parâmetros e capturas viram locais v_<mangled>: nomes diferentes que geram o mesmo identificador
    // (α e _u03B1) dariam resultado errado ou um módulo inválido.
    const byMangled = new Map();
    for (const name of new Set([...n.params.filter((p) => !p.ignored).map((p) => p.name), ...s.captures])) {
      const m = mangle(name);
      if (byMangled.has(m)) err('nameCollision', { a: byMangled.get(m), b: name }, n);
      else byMangled.set(m, name);
    }
  }

  // ---- alvos de atribuição ---------------------------------------------------------------------------
  function needsCheck(name, scope) {
    return scope.declared.has(name) || (scope.kind === 'script' && known.has(name));
  }

  function target(t, scope, ctx) {
    if (t.type === 'Ignore') return;
    if (t.type === 'Ident') {
      protectedVariable(t.name, t);
      if (needsCheck(t.name, scope)) info.checked.add(t);
      scope.vars.add(t.name);
      scope.assignedHere.add(t.name);
      return;
    }
    if (t.type === 'CallOrIndex') {
      if (t.brace) { pathTarget(t, scope, ctx); return; }
      if (t.callee.type === 'Ident') {
        t.args.forEach((a, i) => {
          ctx.ends.push({ owner: t, k: i + 1, n: t.args.length });
          expr(a, scope, ctx);
          ctx.ends.pop();
        });
        protectedVariable(t.callee.name, t);
        if (needsCheck(t.callee.name, scope)) info.checked.add(t);
        scope.vars.add(t.callee.name);
        scope.assignedHere.add(t.callee.name);
        return;
      }
      if (t.callee.type === 'Field' || t.callee.brace) { pathTarget(t, scope, ctx); return; }
      err('nestedIndexAssign', {}, t);
      return;
    }
    if (t.type === 'Field') { pathTarget(t, scope, ctx); return; }
    err('invalidAssignTarget', {}, t);
  }

  /**
   * Alvo com campo (estruturas): r.a = v, r.a.b(3) = v, s(k).a = v. Os índices de cada parêntese são lidos com `end` ligado
   * àquele parêntese; a raiz vira variável (como em x(3) = v). a(1)(2) continua recusado em qualquer ponto do caminho.
   */
  function pathTarget(t, scope, ctx) {
    const chain = [];
    let c = t;
    while (c.type === 'Field' || c.type === 'CallOrIndex') {
      if (c.type === 'CallOrIndex' && c.callee.type === 'CallOrIndex' && !c.callee.brace) { err('nestedIndexAssign', {}, t); return; }
      chain.push(c);
      c = c.type === 'Field' ? c.object : c.callee;
    }
    if (c.type !== 'Ident') { err('invalidAssignTarget', {}, t); return; }
    for (const n of chain.reverse()) {
      if (n.type !== 'CallOrIndex') continue;
      n.args.forEach((a, i) => {
        ctx.ends.push({ owner: n, k: i + 1, n: n.args.length });
        expr(a, scope, ctx);
        ctx.ends.pop();
      });
    }
    protectedVariable(c.name, c);
    if (needsCheck(c.name, scope)) info.checked.add(t);
    scope.vars.add(c.name);
    scope.assignedHere.add(c.name);
  }

  // ---- instruções --------------------------------------------------------------------------------------
  function block(body, scope, ctx, loop) {
    for (const s of body) stmt(s, scope, ctx, loop);
  }

  function stmt(s, scope, ctx, loop) {
    switch (s.type) {
      case 'Section': return;
      case 'Assign': {
        expr(s.value, scope, ctx);
        for (const t of s.targets) target(t, scope, ctx);
        return;
      }
      case 'ExprStmt': {
        expr(s.expression, scope, ctx);
        const e = s.expression;
        const bareVar = e.type === 'Ident' && info.ident.get(e) === 'var';
        if (!bareVar) scope.vars.add('ans');
        return;
      }
      case 'Decl': {
        if (s.persistent) {
          for (const d of s.declarators) {
            if (scope.kind !== 'function') { err('persistentOutsideFunction', { name: d.name }, d); continue; }
            if (d.init) expr(d.init, scope, ctx);
            const again = scope.persist.has(d.name);
            if (!again && (scope.vars.has(d.name) || scope.assignedHere.has(d.name) || scope.fn.outputs.some((o) => o.name === d.name))) { err('persistentConflict', { name: d.name }, d); continue; }
            protectedVariable(d.name, d);
            scope.vars.add(d.name);
            scope.persist.add(d.name);
          }
          return;
        }
        for (const d of s.declarators) {
          if (d.init) expr(d.init, scope, ctx);
          if (scope.assignedHere.has(d.name)) err('declAfterUse', { name: d.name }, d);
          protectedVariable(d.name, d);
          scope.vars.add(d.name);
          scope.declared.add(d.name);
          info.checked.add(d);
        }
        return;
      }
      case 'If': {
        expr(s.condition, scope, ctx);
        block(s.body, scope, ctx, loop);
        for (const ei of s.elseifs) { expr(ei.condition, scope, ctx); block(ei.body, scope, ctx, loop); }
        if (s.elseBody) block(s.elseBody, scope, ctx, loop);
        return;
      }
      case 'While': expr(s.condition, scope, ctx); block(s.body, scope, ctx, loop + 1); return;
      case 'For': case 'Parfor': {
        expr(s.iterable, scope, ctx);
        if (s.workers) expr(s.workers, scope, ctx);
        target(s.variable, scope, ctx);
        block(s.body, scope, ctx, loop + 1);
        return;
      }
      case 'Switch': {
        expr(s.subject, scope, ctx);
        for (const c of s.cases) { for (const v of c.values) expr(v, scope, ctx); block(c.body, scope, ctx, loop); }
        if (s.otherwise) block(s.otherwise.body, scope, ctx, loop);
        return;
      }
      case 'Break': case 'Continue':
        if (loop === 0) err('breakOutsideLoop', { word: s.type === 'Break' ? 'break' : 'continue' }, s);
        return;
      case 'Return': return;
      default: return;
    }
  }

  // ---- funções --------------------------------------------------------------------------------------
  function checkArguments(fn, scope, ctx) {
    const params = fn.params.map((p) => (p.ignored ? null : p.name));
    for (const blk of fn.argumentBlocks) {
      if (blk.attributes && blk.attributes.length) {
        err('argumentsUnsupported', { what: `o atributo (${blk.attributes[0]})` }, blk);
        continue;
      }
      for (const a of blk.entries) {
        if (a.name.includes('.')) { err('argumentsUnsupported', { what: `o campo ${a.name} (struct)` }, a); continue; }
        if (!params.includes(a.name)) { err('argumentsUnknownName', { name: a.name, func: fn.name }, a); continue; }
        if (a.dims) {
          if (a.dims.length !== 2) err('argumentsUnsupported', { what: 'dimensões diferentes de duas' }, a);
          for (const d of a.dims) {
            if (!(d.type === 'Colon' || (d.type === 'Number' && !d.imaginary && Number.isInteger(d.value) && d.value >= 0))) {
              err('argumentsUnsupported', { what: 'dimensão que não é um inteiro literal nem ":"' }, d);
            }
          }
        }
        if (a.className && !SUPPORTED_ARGUMENT_CLASSES.includes(a.className)) {
          err('argumentsUnsupported', { what: `a classe ${a.className}` }, a);
        }
        for (const v of a.validators || []) {
          if (v.type !== 'Ident' || !SUPPORTED_VALIDATORS.includes(v.name)) {
            err('argumentsUnsupported', { what: `o validador ${v.type === 'Ident' ? v.name : 'com argumentos'}` }, v);
          }
        }
        if (a.defaultValue) expr(a.defaultValue, scope, ctx);
      }
    }
  }

  function func(fn) {
    const scope = new Scope('function');
    scope.fn = fn;
    const ctx = { ends: [], inCall: null };
    const seen = new Set();
    for (const p of fn.params) {
      if (p.ignored) continue;
      if (seen.has(p.name)) err('duplicateParam', { name: p.name, func: fn.name }, p);
      protectedVariable(p.name, p);
      seen.add(p.name);
      scope.vars.add(p.name);
    }
    for (const o of [...fn.params.filter((p) => !p.ignored), ...fn.outputs]) {
      if (o.name === 'varargin' || o.name === 'varargout') err('varargUnsupported', { name: o.name }, o);
    }
    for (const o of fn.outputs) protectedVariable(o.name, o);
    checkArguments(fn, scope, ctx);
    block(fn.body, scope, ctx, 0);
    // Todas as variáveis do escopo viram `let` no topo; verifica colisões do nome mangulado.
    const all = new Set([...scope.vars, ...fn.outputs.map((o) => o.name)]);
    const byMangled = new Map();
    for (const name of all) {
      const m = mangle(name);
      if (byMangled.has(m) && byMangled.get(m) !== name) err('nameCollision', { a: byMangled.get(m), b: name }, fn);
      byMangled.set(m, name);
    }
    info.funcInfo.set(fn, { vars: [...all], persist: [...scope.persist] });
  }

  // ---- programa -------------------------------------------------------------------------------------
  const top = new Scope('script');
  for (const k of known) top.vars.add(k);
  block(ast.body, top, { ends: [], inCall: null }, 0);
  for (const fn of info.funcs.values()) func(fn);
  info.scriptVars = [...top.vars];
  return { errors, info };
}
