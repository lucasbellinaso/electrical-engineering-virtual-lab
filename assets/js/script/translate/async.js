// Chamadas que esperam (EEVL Scripts): funções do registro que devolvem o resultado depois, como `simulate` e `validate`, que rodam
// um modelo .evlm fora do Worker do script. Módulo ESM puro. Referência: docs/SCRIPT-EXECUTION.md, "Chamadas que esperam".
//
// `analyzeAsync(ast, info, mode)` -> {functions, main, calls, anons, errors}
//   - functions: Set das funções do usuário que esperam: chamam, direto, uma função do registro de ASYNC_FUNCTIONS, outra função do
//     usuário que espera (fechamento pelo grafo de chamadas, inclusive recursão) ou uma das chamadas de `calls`;
//   - main: o script espera;
//   - anons: Set das funções anônimas (nós AnonFn) cujo corpo espera;
//   - calls: Set das chamadas (nós CallOrIndex) que esperam por causa de um valor de função: fminsearch, fminbnd ou fzero
//     (STEPPED_FUNCTIONS) cujo primeiro argumento é uma função que espera, e a chamada de uma variável que guarda uma função que espera.
// Uma "função que espera", como valor, é uma anônima de `anons`, um handle (@f) de uma função de `functions` ou uma variável que recebeu
// uma delas por atribuição simples (`f = @(k) custo(k)`) em algum ponto do mesmo escopo (o script ou a função; os parâmetros de uma
// função não contam). A análise é conservadora para o lado de esperar: esperar um valor que não espera só custa uma promessa.
//
// Modo de depuração: tudo é gerador; simulate e validate esperam com `yield`, e fminsearch, fminbnd e fzero sempre rodam pelo caminho que
// espera (rt.callSteps), então uma função guardada em qualquer lugar funciona. Modo rápido: só o que esta análise marca vira `async`,
// com `await` nas chamadas; o restante continua síncrono e com a mesma velocidade. Um valor de função que espera e chega a quem chama sem
// esperar (ode45, integral, arrayfun, ou, no modo rápido, um parâmetro de outra função) dá o erro `asyncInSyncCall` na execução.
// O único erro de tradução é `asyncHandle`, no modo rápido: um handle para simulate ou validate (@simulate); na depuração ele é recusado
// na execução (asyncOnly).

import { makeCompileError } from './support.js';

/** Funções do registro que esperam (o código gerado as chama por rt.callAsync). */
export const ASYNC_FUNCTIONS = Object.freeze(new Set(['simulate', 'validate']));
/** Funções do registro que chamam uma função recebida e sabem esperar por ela (entradas com `steps`, runtime/fn-handles.js). */
export const STEPPED_FUNCTIONS = Object.freeze(new Set(['fminsearch', 'fminbnd', 'fzero']));

function visit(node, fn) {
  const stack = [node];
  while (stack.length) {
    const n = stack.pop();
    if (!n || typeof n !== 'object') continue;
    if (Array.isArray(n)) { for (const c of n) stack.push(c); continue; }
    if (fn(n) === false) continue;
    for (const k in n) {
      if (k === 'loc') continue;
      const v = n[k];
      if (v && typeof v === 'object') stack.push(v);
    }
  }
}

export function analyzeAsync(ast, info, mode) {
  const functions = new Set();
  const isVar = (n) => n.type === 'Ident' && info.ident.get(n) === 'var';
  // os parâmetros de uma anônima escondem as variáveis de mesmo nome de fora
  const without = (vars, params) => {
    if (!params.some((p) => vars.has(p.name))) return vars;
    const inner = new Set(vars);
    for (const p of params) inner.delete(p.name);
    return inner;
  };

  /** O valor da expressão `n` é uma função que espera? (`vars`: variáveis do escopo que guardam uma) */
  function fnValueWaits(n, vars) {
    if (!n) return false;
    if (n.type === 'Paren') return fnValueWaits(n.expression, vars);
    if (n.type === 'AnonFn') return waitsIn(n.body, without(vars, n.params));
    if (n.type === 'FuncHandle') return functions.has(n.name);
    return isVar(n) && vars.has(n.name);
  }
  /** A chamada `n` (CallOrIndex) espera por causa de um valor de função? */
  function valueCallWaits(n, vars) {
    if (n.callee.type !== 'Ident') return false;
    const k = info.call.get(n);
    if (k === 'builtin') return STEPPED_FUNCTIONS.has(n.callee.name) && fnValueWaits(n.args[0], vars);
    return k === 'index' && vars.has(n.callee.name);
  }
  /** Avaliar o trecho espera? Não entra no corpo das anônimas (criar uma não espera); `record` guarda as chamadas e as anônimas. */
  function waitsIn(body, vars, record = null) {
    let found = false;
    visit(body, (n) => {
      if (n.type === 'AnonFn') {
        if (record && waitsIn(n.body, without(vars, n.params), record)) record.anons.add(n);
        return false;
      }
      if (n.type === 'CallOrIndex' && n.callee.type === 'Ident') {
        const k = info.call.get(n);
        if ((k === 'builtin' && ASYNC_FUNCTIONS.has(n.callee.name)) || (k === 'func' && functions.has(n.callee.name))) found = true;
        else if (valueCallWaits(n, vars)) { found = true; record?.calls.add(n); }
      } else if (n.type === 'Ident') {
        const k = info.ident.get(n);
        if ((k === 'builtin' && ASYNC_FUNCTIONS.has(n.name)) || (k === 'func' && functions.has(n.name))) found = true;
      }
      return true;
    });
    return found;
  }
  /** Variáveis do escopo que recebem uma função que espera (ponto fixo: `g = f` depois de `f = @(k) ...`). */
  function scopeVars(body) {
    const vars = new Set();
    for (let changed = true; changed;) {
      changed = false;
      visit(body, (n) => {
        if (n.type === 'AnonFn') return false;
        if (n.type === 'Assign' && n.targets.length === 1 && n.targets[0].type === 'Ident' && !vars.has(n.targets[0].name)
          && fnValueWaits(n.value, vars)) { vars.add(n.targets[0].name); changed = true; }
        return true;
      });
    }
    return vars;
  }

  for (let changed = true; changed;) {
    changed = false;
    for (const [name, f] of info.funcs) {
      if (!functions.has(name) && waitsIn(f.body, scopeVars(f.body))) { functions.add(name); changed = true; }
    }
  }
  const record = { calls: new Set(), anons: new Set() };
  for (const f of info.funcs.values()) waitsIn(f.body, scopeVars(f.body), record);
  const main = waitsIn(ast.body, scopeVars(ast.body), record);

  const errors = [];
  if (mode === 'fast') {
    visit(ast, (n) => {
      if (n.type === 'FuncHandle' && ASYNC_FUNCTIONS.has(n.name)) errors.push(makeCompileError('asyncHandle', { name: n.name }, n.loc));
      return true;
    });
  }
  return { functions, main, calls: record.calls, anons: record.anons, errors };
}
