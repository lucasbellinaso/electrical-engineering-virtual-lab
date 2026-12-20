// Análise de tipos do modo rápido (fase 5). Módulo ESM puro, sem DOM.
// Referência: docs/SCRIPT-STUDIO.md seções 6 e 6.1; uso em codegen-fast.js.
//
// Primeira versão, deliberadamente simples e conservadora: por escopo (script ou função), cada variável
// recebe UM tipo para o escopo inteiro (análise insensível ao fluxo), resultado da junção dos tipos de todas
// as atribuições a ela, até um ponto fixo:
//   'num'     double real escalar: o valor é sempre um `number` do JavaScript (forma canônica de value.js);
//   'bool'    lógico escalar: sempre um `boolean`;
//   'rd'      double real (number ou matriz real não lógica, de qualquer tamanho; nunca complexo, lógico nem texto):
//             resultado de zeros/ones/eye/rand/randn/linspace e de a:b com argumentos 'num', de um literal [...] só
//             com 'num'/'rd', e variável que só recebe isso ou A(i)=v com v 'num'. Permite tipar A(i) e A(i,j) com
//             índices 'num' como 'num' (leitura de elemento) e hoistar a leitura/escrita direta no Float64Array;
//   'unknown' qualquer outro caso (matriz, complexo, texto, função, ou tipo que a análise não prova).
// Se uma variável tem tipo 'num', TODO valor que ela recebe no escopo é um number; uma leitura dela antes da
// primeira atribuição continua dando o erro de variável não definida (o gerador mantém a verificação `??`).
//
// O tipo de uma expressão depende só dos tipos dos operandos e do nome da função (requisito 2), nunca dos
// valores; por isso o código especializado dá exatamente o mesmo resultado que o despachante genérico.
// O que fica 'unknown' vai para as rotinas genéricas do runtime, como no modo de depuração.

/** Constantes do registro sem argumentos com tipo fixo (verificado em tests/script-types-analysis.test.mjs). */
export const NUM_CONSTANTS = new Set(['pi', 'Inf', 'inf', 'NaN', 'nan', 'eps', 'realmax', 'realmin']);
export const BOOL_CONSTANTS = new Set(['true', 'false']);

/**
 * Funções do registro que, com todos os argumentos 'num', devolvem sempre um number (ou dão erro): o tipo
 * do resultado é 'num'. As de "real para real" (sqrt, log...) dão erro em vez de complexo (seção 6.1).
 * Lista verificada em tests/script-types-analysis.test.mjs com valores aleatórios e casos de borda.
 */
export const NUM_FUNCTIONS = new Map([
  ...['abs', 'sqrt', 'sin', 'cos', 'tan', 'atan', 'sinh', 'cosh', 'tanh', 'exp', 'log', 'log10', 'log2',
    'floor', 'ceil', 'round', 'fix', 'sign'].map((n) => [n, 1]),
  ...['mod', 'rem', 'atan2', 'hypot'].map((n) => [n, 2]),
]);

/**
 * Funções do registro que, com todos os argumentos 'num', devolvem sempre um double real (number ou matriz real,
 * nunca lógico nem complexo) ou dão erro. Lista verificada em tests/script-types-analysis.test.mjs.
 */
export const RD_FUNCTIONS = new Set(['zeros', 'ones', 'eye', 'rand', 'randn', 'linspace']);

const ARITH = new Set(['+', '-', '.*', '*', './', '/', '.\\', '\\', '.^', '^']);
const COMPARE = new Set(['==', '~=', '<', '<=', '>', '>=']);
const LOGICAL = new Set(['&', '|']);

// Ordem: bottom < num < rd < unknown; bool só junta com ele mesmo (bool com num ou rd dá unknown).
/** Variável que um alvo de atribuição altera (x em x(2), x.a, x(k).a(3)). */
function rootOf(t) {
  let c = t;
  while (c.type === 'Field' || c.type === 'CallOrIndex') c = c.type === 'Field' ? c.object : c.callee;
  return c.name;
}

export function join(a, b) {
  if (a === b) return a;
  if (a === 'bottom') return b;
  if (b === 'bottom') return a;
  if ((a === 'num' && b === 'rd') || (a === 'rd' && b === 'num')) return 'rd';
  return 'unknown';
}

const scalarLike = (t) => t === 'num' || t === 'bool';

/**
 * Tipos das variáveis de um escopo. `body`: instruções do escopo; `seedUnknown`: nomes com valor de fora
 * (parâmetros, variáveis do workspace anterior). Devolve Map nome -> 'num' | 'bool' | 'unknown'
 * (variável nunca atribuída no escopo não aparece; o gerador trata como 'unknown').
 */
export function inferScope(body, info, seedUnknown = []) {
  const vars = new Map();
  for (const n of seedUnknown) vars.set(n, 'unknown');
  // Variável declarada com outro tipo que não `real`/`int` (complex, bool, char, sys) pode guardar um valor
  // diferente do atribuído (`complex z = 1` guarda um complexo; rt.checkAssign converte): sempre 'unknown'.
  const declaredOther = new Set();
  const scan = (stmts) => {
    for (const s of stmts) {
      if (s.type === 'Decl' && s.typeName !== 'real' && s.typeName !== 'int') for (const d of s.declarators) declaredOther.add(d.name);
      if (s.body) scan(s.body);
      if (s.elseifs) for (const ei of s.elseifs) scan(ei.body);
      if (s.elseBody) scan(s.elseBody);
      if (s.cases) for (const c of s.cases) scan(c.body);
      if (s.otherwise) scan(s.otherwise.body);
    }
  };
  scan(body);
  let changed = true;
  const set = (name, t0) => {
    const t = declaredOther.has(name) ? 'unknown' : t0;
    const old = vars.get(name) || 'bottom';
    const nw = join(old, t);
    if (nw !== old) { vars.set(name, nw); changed = true; }
  };
  const typeOf = (n) => exprType(n, info, vars);

  const visit = (stmts) => {
    for (const s of stmts) {
      switch (s.type) {
        case 'Assign':
          if (s.targets.length === 1 && s.targets[0].type === 'Ident') set(s.targets[0].name, typeOf(s.value));
          else if (s.targets.length === 1 && s.targets[0].type === 'CallOrIndex' && s.targets[0].callee.type === 'Ident' && !s.targets[0].brace) {
            // A(idx) = v com v number: a variável passa a ser (ou continua) um double real; qualquer outro valor
            // (complexo, lógico, texto, [] que remove elementos...) pode mudar a classe: 'unknown'.
            set(s.targets[0].callee.name, typeOf(s.value) === 'num' ? 'rd' : 'unknown');
          } else for (const t of s.targets) { if (t.type === 'Ident') set(t.name, 'unknown'); else if (t.type !== 'Ignore') set(rootOf(t), 'unknown'); }
          break;
        case 'ExprStmt': set('ans', 'unknown'); break;
        case 'Decl': if (!s.persistent) for (const d of s.declarators) if (d.init) set(d.name, typeOf(d.init)); break;
        case 'If': visit(s.body); for (const ei of s.elseifs) visit(ei.body); if (s.elseBody) visit(s.elseBody); break;
        case 'While': visit(s.body); break;
        case 'For':
          if (s.variable.type === 'Ident') set(s.variable.name, s.iterable.type === 'Range' ? 'num' : 'unknown');
          else set(s.variable.callee.name, 'unknown');
          visit(s.body);
          break;
        case 'Switch': for (const c of s.cases) visit(c.body); if (s.otherwise) visit(s.otherwise.body); break;
        default: break; // Break, Continue, Return, Section
      }
    }
  };
  while (changed) { changed = false; visit(body); }
  return vars;
}

/** Tipo de uma expressão, dados os tipos das variáveis do escopo (`vars`, Map; null = tudo 'unknown'). */
export function exprType(n, info, vars) {
  switch (n.type) {
    case 'Number': return n.imaginary ? 'unknown' : 'num';
    case 'Paren': return exprType(n.expression, info, vars);
    case 'Range': {
      const parts = [n.start, n.stop];
      if (n.step) parts.push(n.step);
      return parts.every((p) => exprType(p, info, vars) === 'num') ? 'rd' : 'unknown';
    }
    case 'Matrix': {
      for (const row of n.rows) for (const e of row) { const t = exprType(e, info, vars); if (t !== 'num' && t !== 'rd') return 'unknown'; }
      return 'rd';
    }
    case 'Ident': {
      const k = info.ident.get(n);
      if (k === 'var') return (vars && vars.get(n.name)) || 'unknown';
      if (k === 'nargin' || k === 'nargout') return 'num';
      if (k === 'builtin') {
        if (NUM_CONSTANTS.has(n.name)) return 'num';
        if (BOOL_CONSTANTS.has(n.name)) return 'bool';
      }
      return 'unknown';
    }
    case 'Binary': {
      const l = exprType(n.left, info, vars);
      const r = exprType(n.right, info, vars);
      if (n.operator === '&&' || n.operator === '||') return 'bool'; // rt.shortCircuit devolve boolean
      if (!scalarLike(l) || !scalarLike(r)) return 'unknown';
      // Aritmética e comparação: só com os dois number (com lógicos o runtime promove; fica genérico).
      if (ARITH.has(n.operator)) return l === 'num' && r === 'num' ? 'num' : 'unknown';
      if (COMPARE.has(n.operator)) return l === 'num' && r === 'num' ? 'bool' : 'unknown';
      if (LOGICAL.has(n.operator)) return 'bool';
      return 'unknown';
    }
    case 'Unary': {
      const t = exprType(n.operand, info, vars);
      if (n.operator === '~' || n.operator === '!') return scalarLike(t) ? 'bool' : 'unknown';
      return t === 'num' ? 'num' : 'unknown'; // - e + de um number dão number
    }
    case 'Postfix': {
      const t = exprType(n.operand, info, vars);
      return t === 'num' ? 'num' : 'unknown';
    }
    case 'CallOrIndex': {
      if (n.brace) return 'unknown';   // c{i}: qualquer valor
      if (n.callee.type === 'Ident' && info.call.get(n) === 'index') {
        // Elemento de um double real com índices number: um number (ou erro de índice).
        const base = (vars && vars.get(n.callee.name)) || 'unknown';
        return base === 'rd' && (n.args.length === 1 || n.args.length === 2)
          && n.args.every((a) => exprType(a, info, vars) === 'num') ? 'num' : 'unknown';
      }
      if (n.callee.type !== 'Ident' || info.call.get(n) !== 'builtin') return 'unknown';
      if (RD_FUNCTIONS.has(n.callee.name)) {
        return n.args.every((a) => exprType(a, info, vars) === 'num') ? 'rd' : 'unknown';
      }
      const arity = NUM_FUNCTIONS.get(n.callee.name);
      if (arity === undefined || n.args.length !== arity) return 'unknown';
      return n.args.every((a) => exprType(a, info, vars) === 'num') ? 'num' : 'unknown';
    }
    default: return 'unknown';
  }
}
