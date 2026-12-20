// Chamadas que esperam (EEVL Scripts): funções do registro que devolvem o resultado depois, como `simulate` e `validate`, que rodam
// um modelo .evlm fora do Worker do script. Módulo ESM puro. Referência: docs/SCRIPT-EXECUTION.md, "Chamadas que esperam".
//
// `analyzeAsync(ast, info, mode)` -> {functions: Set de funções do usuário que esperam, main: boolean, errors: [...]}
//   - uma função espera se chama, direto, uma função do registro de ASYNC_FUNCTIONS ou outra função do usuário que espera
//     (fechamento pelo grafo de chamadas, inclusive recursão);
//   - `main` espera se o script chama uma delas;
//   - no modo rápido as funções comuns são síncronas: uma função anônima que espera, ou um handle (@f) para uma função que espera,
//     é erro de tradução (`asyncAnonymous`, `asyncHandle`); no modo de depuração tudo é gerador e funciona.
// O modo de depuração espera com `yield` (o condutor aguarda a promessa e retoma o gerador); o rápido usa `async`/`await` só nas
// funções marcadas, que continuam tão rápidas quanto antes quando não esperam.

import { makeCompileError } from './support.js';

/** Funções do registro que esperam (o código gerado as chama por rt.callAsync). */
export const ASYNC_FUNCTIONS = Object.freeze(new Set(['simulate', 'validate']));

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

/** Chamadas diretas de um trecho: {builtin: Set, funcs: Set}; não entra em funções anônimas (elas são vistas à parte). */
function directCalls(body, info) {
  const builtin = new Set(), funcs = new Set();
  visit(body, (n) => {
    if (n.type === 'AnonFn') return false;
    if (n.type === 'CallOrIndex' && n.callee.type === 'Ident') {
      const k = info.call.get(n);
      if (k === 'builtin') builtin.add(n.callee.name);
      else if (k === 'func') funcs.add(n.callee.name);
    } else if (n.type === 'Ident') {
      const k = info.ident.get(n);
      if (k === 'builtin') builtin.add(n.name);
      else if (k === 'func') funcs.add(n.name);
    }
    return true;
  });
  return { builtin, funcs };
}

export function analyzeAsync(ast, info, mode) {
  const calls = new Map([...info.funcs].map(([name, f]) => [name, directCalls(f.body, info)]));
  const waits = (c, set) => [...c.builtin].some((b) => ASYNC_FUNCTIONS.has(b)) || [...c.funcs].some((f) => set.has(f));
  const functions = new Set();
  for (let changed = true; changed;) {
    changed = false;
    for (const [name, c] of calls) if (!functions.has(name) && waits(c, functions)) { functions.add(name); changed = true; }
  }
  const main = waits(directCalls(ast.body, info), functions);
  const errors = [];
  if (mode === 'fast') {
    visit(ast, (n) => {
      if (n.type === 'AnonFn' && waits(directCalls(n.body, info), functions)) errors.push(makeCompileError('asyncAnonymous', {}, n.loc));
      if (n.type === 'FuncHandle' && (functions.has(n.name) || ASYNC_FUNCTIONS.has(n.name))) errors.push(makeCompileError('asyncHandle', { name: n.name }, n.loc));
      return true;
    });
  }
  return { functions, main, errors };
}
