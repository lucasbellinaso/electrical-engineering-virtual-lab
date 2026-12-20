// Chamadas que esperam (EEVL Scripts): funções do registro que devolvem o resultado depois, como `simulate` e `validate`, que rodam
// um modelo .evlm fora do Worker do script. Módulo ESM puro. Referência: docs/SCRIPT-EXECUTION.md, "Chamadas que esperam".
//
// `analyzeAsync(ast, info, mode)` -> {functions, main, calls, anons, errors}
//   - functions: Set das funções do usuário que esperam: chamam, direto, uma função do registro de ASYNC_FUNCTIONS, outra função do
//     usuário que espera (fechamento pelo grafo de chamadas, inclusive recursão) ou uma das chamadas de `calls`;
//   - main: o script espera;
//   - anons: Set das funções anônimas (nós AnonFn) cujo corpo espera;
//   - calls: Set das chamadas (nós CallOrIndex) que esperam por causa de um valor de função: fminsearch, fminbnd ou fzero
//     (STEPPED_FUNCTIONS) cujo primeiro argumento é uma função que espera, e a chamada de uma variável que guarda uma função que espera;
//   - variants: Map(nome -> {params, calls, anons, variantCalls}) das funções que esperam só quando recebem uma função que espera
//     em certos parâmetros (`function R = otimiza(f)` com `fminbnd(f, ...)`, inclusive passando-a adiante a outra função): o modo
//     rápido gera para elas uma segunda versão, `async function ufw_<nome>`, com esses parâmetros tratados como funções que esperam;
//     a versão comum, uf_<nome>, continua síncrona e com a mesma velocidade;
//   - variantCalls: Set das chamadas de funções do usuário que passam uma função que espera a um desses parâmetros (usam ufw_).
// Uma "função que espera", como valor, é uma anônima de `anons`, um handle (@f) de uma função de `functions` ou uma variável que recebeu
// uma delas por atribuição simples (`f = @(k) custo(k)`) em algum ponto do mesmo escopo (o script ou a função; os parâmetros de uma
// função não contam). A análise é conservadora para o lado de esperar: esperar um valor que não espera só custa uma promessa.
//
// Modo de depuração: tudo é gerador; simulate e validate esperam com `yield`, e fminsearch, fminbnd e fzero sempre rodam pelo caminho que
// espera (rt.callSteps), então uma função guardada em qualquer lugar funciona. Modo rápido: só o que esta análise marca vira `async`,
// com `await` nas chamadas; o restante continua síncrono e com a mesma velocidade. Um valor de função que espera e chega a quem chama sem
// esperar (ode45, integral, arrayfun, ou, no modo rápido, uma função guardada fora do que a tradução acompanha, como um campo de
// estrutura ou um handle para uma função intermediária) dá o erro `asyncInSyncCall` na execução, antes de qualquer simulação.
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
  // funções que esperam só quando recebem, em certos parâmetros (índices), uma função que espera: ganham uma segunda versão (variants)
  const paramWaits = new Map();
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
  /** Chamada de função do usuário que recebe uma função que espera num parâmetro que a faz esperar: usa a versão que espera. */
  function variantCallWaits(n, vars) {
    const idx = paramWaits.get(n.callee.name);
    return !!idx && n.args.some((a, i) => idx.has(i) && fnValueWaits(a, vars));
  }
  /** Avaliar o trecho espera? Não entra no corpo das anônimas (criar uma não espera); `record` guarda chamadas e anônimas. */
  function waitsIn(body, vars, record = null) {
    let found = false;
    visit(body, (n) => {
      if (n.type === 'AnonFn') {
        if (record && waitsIn(n.body, without(vars, n.params), record)) record.anons.add(n);
        return false;
      }
      if (n.type === 'CallOrIndex' && n.callee.type === 'Ident') {
        const k = info.call.get(n);
        if (k === 'func' && functions.has(n.callee.name)) {
          found = true;
          // função que espera por natureza recebendo uma função que espera num parâmetro que importa: esse parâmetro passa a ser
          // tratado, dentro dela, como função que espera (asyncSeeds)
          const idx = paramWaits.get(n.callee.name);
          if (record && idx) n.args.forEach((a, i) => { if (idx.has(i) && fnValueWaits(a, vars)) record.seeds.push([n.callee.name, i]); });
        } else if (k === 'builtin' && ASYNC_FUNCTIONS.has(n.callee.name)) found = true;
        else if (k === 'func') { if (variantCallWaits(n, vars)) { found = true; record?.variantCalls.add(n); } }
        else if (valueCallWaits(n, vars)) { found = true; record?.calls.add(n); }
      } else if (n.type === 'Ident') {
        const k = info.ident.get(n);
        if ((k === 'builtin' && ASYNC_FUNCTIONS.has(n.name)) || (k === 'func' && functions.has(n.name))) found = true;
      }
      return true;
    });
    return found;
  }
  /** Variáveis do escopo que guardam uma função que espera (ponto fixo: `g = f` depois de `f = @(k) ...`), a partir de `seed`. */
  function scopeVars(body, seed = []) {
    const vars = new Set(seed);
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
  const waitingParams = (f) => [...paramWaits.get(f.name)].map((i) => f.params[i].name);

  const newRecord = () => ({ calls: new Set(), anons: new Set(), variantCalls: new Set(), seeds: [] });
  const recordOf = (f, seed) => { const rec = newRecord(); waitsIn(f.body, scopeVars(f.body, seed), rec); return rec; };
  const size = (rec) => rec.calls.size + rec.anons.size + rec.variantCalls.size;
  /**
   * O parâmetro `p` faz o corpo de `f` esperar quando recebe uma função que espera? Numa função comum: o corpo passa a esperar. Numa que
   * já espera por natureza (chama simulate/validate): há mais chamadas ou anônimas que esperam do que sem ele.
   */
  const paramMatters = (f, p) => (functions.has(f.name)
    ? size(recordOf(f, [p])) > size(recordOf(f, []))
    : waitsIn(f.body, scopeVars(f.body, [p])));

  // ponto fixo: funções que sempre esperam e parâmetros que fazem esperar (um parâmetro passado adiante, inclusive em cadeia). Uma função
  // pode esperar por natureza e também ter parâmetros que fazem esperar: os dois são acompanhados.
  for (let changed = true; changed;) {
    changed = false;
    for (const [name, f] of info.funcs) {
      if (!functions.has(name) && waitsIn(f.body, scopeVars(f.body))) { functions.add(name); changed = true; }
      const idx = paramWaits.get(name) ?? new Set();
      f.params.forEach((p, i) => {
        if (p.ignored || idx.has(i)) return;
        if (paramMatters(f, p.name)) { idx.add(i); changed = true; }
      });
      if (idx.size) paramWaits.set(name, idx);
    }
  }
  // Registros finais. Numa função que espera por natureza (só a versão async), um parâmetro é tratado como função que espera apenas se
  // alguma chamada lhe passa uma (asyncSeeds): assim `x(2)` numa matriz recebida continua síncrono. Como os registros de uma função
  // dependem dessas sementes e as sementes vêm das chamadas registradas, repete até parar de mudar.
  const asyncSeeds = new Map();
  let record, main, variants;
  for (let changed = true; changed;) {
    changed = false;
    record = newRecord();
    for (const f of info.funcs.values()) {
      const seed = [...(asyncSeeds.get(f.name) ?? [])].map((i) => f.params[i].name);
      waitsIn(f.body, scopeVars(f.body, functions.has(f.name) ? seed : []), record);
    }
    main = waitsIn(ast.body, scopeVars(ast.body), record);
    // a versão que espera (ufw_) de uma função comum de paramWaits, só as que alguma chamada usa (a partir do script, das funções e de uma
    // versão para outra): os parâmetros que fazem esperar entram como variáveis que guardam uma função que espera; sem uso, o código não muda
    variants = new Map();
    const seeds = [...record.seeds];
    const pending = [...record.variantCalls].map((n) => n.callee.name);
    while (pending.length) {
      const name = pending.pop();
      if (variants.has(name)) continue;
      const f = info.funcs.get(name), rec = newRecord(), params = waitingParams(f);
      waitsIn(f.body, scopeVars(f.body, params), rec);
      variants.set(name, { params, calls: rec.calls, anons: rec.anons, variantCalls: rec.variantCalls });
      seeds.push(...rec.seeds);
      for (const n of rec.variantCalls) pending.push(n.callee.name);
    }
    for (const [name, i] of seeds) {
      const set = asyncSeeds.get(name) ?? new Set();
      if (!set.has(i)) { set.add(i); asyncSeeds.set(name, set); changed = true; }
    }
  }

  const errors = [];
  if (mode === 'fast') {
    visit(ast, (n) => {
      if (n.type === 'FuncHandle' && ASYNC_FUNCTIONS.has(n.name)) errors.push(makeCompileError('asyncHandle', { name: n.name }, n.loc));
      return true;
    });
  }
  return { functions, main, calls: record.calls, anons: record.anons, variantCalls: record.variantCalls, variants, errors };
}
