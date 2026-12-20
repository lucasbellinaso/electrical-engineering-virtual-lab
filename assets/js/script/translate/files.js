// Nomes de arquivo literais usados pelo script (EEVL Scripts, leitura/escrita de dados delimitados). Módulo ESM puro.
//
// `collectFileNames(ast, info)` -> {read: [...], write: [...], dynamic: boolean}
//   read     nomes lidos: 1.º argumento de readmatrix, readtable, csvread, dlmread, simulate e validate (o modelo .evlm);
//   write    nomes gravados: 2.º argumento de writematrix e writetable, 1.º de csvwrite e dlmwrite;
//   dynamic  true se alguma chamada de LEITURA tem nome que não se resolve a texto constante (o host então envia todos os
//            arquivos da raiz da pasta, com limite), ou se uma dessas funções é usada como valor (@readmatrix, feval('readmatrix', ...)).
// Um nome é "literal" se o argumento é um texto constante ('a.csv' ou "a.csv") ou uma variável cujas atribuições, em todo o
// programa, são TODAS de um único texto constante (`f = 'a.csv'; readmatrix(f)`); concatenações, num2str, cell e variáveis
// vindas de execuções anteriores (workspace) não são literais. Só nomes de leitura precisam ser enviados; a escrita
// com nome não literal não torna a execução dinâmica (nada precisa ser lido por causa dela).
// Sem custo para scripts sem essas funções: `scanFileNames` testa o texto com uma expressão simples antes de percorrer a AST.

import { parse } from '../parser.js';
import { resolve } from './resolve.js';

export const FILE_READ_FNS = Object.freeze({ readmatrix: 0, readtable: 0, csvread: 0, dlmread: 0, simulate: 0, validate: 0 }); // índice (0-based) do argumento do arquivo (simulate/validate: o .evlm)
export const FILE_WRITE_FNS = Object.freeze({ writematrix: 1, writetable: 1, csvwrite: 0, dlmwrite: 0 });
const QUICK = /readmatrix|readtable|csvread|dlmread|writematrix|writetable|csvwrite|dlmwrite|simulate|validate/;
export const NO_FILES = Object.freeze({ read: Object.freeze([]), write: Object.freeze([]), dynamic: false });

/** Verificação barata do texto: o script pode usar alguma função de arquivo? */
export function mayUseFiles(source) { return QUICK.test(String(source)); }

const isFileFn = (name) => Object.prototype.hasOwnProperty.call(FILE_READ_FNS, name) || Object.prototype.hasOwnProperty.call(FILE_WRITE_FNS, name);

export function collectFileNames(ast, info) {
  // 1. Passagem única: chamadas de funções de arquivo, lugares que ligam nomes e handles.
  const calls = []; // {n, name}
  const lits = new Map(); // variável -> [{pos, value}] (atribuições literais)
  const bad = new Set(); // variáveis com alguma ligação não literal
  let handle = false;
  const bindBad = (node) => {
    let t = node;
    while (t && (t.type === 'CallOrIndex' || t.type === 'Field' || t.type === 'Paren')) t = t.callee || t.object || t.expression;
    if (t && t.type === 'Ident') bad.add(t.name);
  };
  const stack = [ast];
  while (stack.length) {
    const n = stack.pop();
    if (Array.isArray(n)) { for (const c of n) if (c && typeof c === 'object') stack.push(c); continue; }
    switch (n.type) {
      case 'CallOrIndex':
        if (n.callee && n.callee.type === 'Ident' && isFileFn(n.callee.name) && info.call.get(n) !== 'index' && info.call.get(n) !== 'func') calls.push({ n, name: n.callee.name });
        break;
      case 'FuncHandle': if (isFileFn(n.name)) handle = true; break;
      case 'String': if (isFileFn(n.value)) handle = true; break; // feval('readmatrix', ...), cellfun('csvread', ...)
      case 'Assign':
        if (n.targets.length === 1 && !n.bracket && n.targets[0].type === 'Ident' && n.value && n.value.type === 'String') {
          const k = n.targets[0].name;
          if (!lits.has(k)) lits.set(k, []);
          lits.get(k).push({ pos: n.loc.start, value: n.value.value });
        } else for (const t of n.targets) bindBad(t);
        break;
      case 'For': bindBad(n.variable); break;
      case 'Param': if (!n.ignored) bad.add(n.name); break;
      case 'AnonFn': for (const p of n.params) if (!p.ignored) bad.add(p.name); break;
      case 'Declarator': bad.add(n.name); break;
      case 'ArgumentDecl': bad.add(n.name); break;
      default: break;
    }
    for (const k in n) {
      if (k === 'loc') continue;
      const v = n[k];
      if (Array.isArray(v)) { for (const c of v) if (c && typeof c === 'object') stack.push(c); }
      else if (v && typeof v === 'object' && typeof v.type === 'string') stack.push(v);
    }
  }
  // 2. Resolve o argumento de cada chamada.
  const read = new Set();
  const write = new Set();
  let dynamic = handle;
  calls.sort((a, b) => a.n.loc.start - b.n.loc.start); // ordem do texto
  for (const { n, name } of calls) {
    const isRead = Object.prototype.hasOwnProperty.call(FILE_READ_FNS, name);
    const idx = isRead ? FILE_READ_FNS[name] : FILE_WRITE_FNS[name];
    const arg = n.args[idx];
    let names = null; // Set de textos, ou null se não literal
    if (arg && arg.type === 'String') names = new Set([arg.value]);
    else if (arg && arg.type === 'Ident' && info.ident.get(arg) === 'var' && lits.has(arg.name) && !bad.has(arg.name)) names = new Set(lits.get(arg.name).sort((a, b) => a.pos - b.pos).map((x) => x.value));
    if (names) for (const s of names) (isRead ? read : write).add(s);
    else if (isRead) dynamic = true;
  }
  return { read: [...read], write: [...write], dynamic };
}

/**
 * Nomes de arquivo do texto, para a página decidir o que ler da pasta antes de executar (sem gerar código): a mesma análise de
 * `translate`. Erro de sintaxe ou de resolução: devolve NO_FILES (a execução relatará o erro).
 */
export function scanFileNames(source, { knownVariables = [] } = {}) {
  if (!mayUseFiles(source)) return NO_FILES;
  try {
    const parsed = parse(String(source));
    if (!parsed.ok || parsed.errors.length) return NO_FILES;
    const resolved = resolve(parsed.ast, { knownVariables });
    if (resolved.errors.length) return NO_FILES;
    return collectFileNames(parsed.ast, resolved.info);
  } catch { return NO_FILES; }
}
