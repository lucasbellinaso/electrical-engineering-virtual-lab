// Diagnósticos estáticos do tradutor (fase 7): avisos e dicas sobre um script, sem executá-lo. Módulo ESM puro, sem DOM.
// Referência: docs/SCRIPT-STUDIO.md seções 6.3 e 9.2 (painel Problemas); docs/SCRIPT-EXECUTION.md ("Diagnósticos").
//
//   analyze(source, {knownVariables: []})
//     -> [{severity: 'warning' | 'info', code, line, col, endLine, endCol, start, end, params}]
//
// Só LÊ: usa o parser e a resolução de nomes do tradutor (resolve.js) e não toca no código gerado nem na semântica
// de execução. Script com erro de sintaxe devolve [] (os erros de sintaxe são do lint, que já os mostra). `params` é
// estável e independente de idioma; o texto está em messages/ (`localizeDiagnostic`). `start`/`end` são os
// deslocamentos UTF-16 do intervalo (end exclusivo), para o editor sublinhar; `line`/`col`/`endLine`/`endCol` são 1-based.
//
// Códigos (cada um no máximo UMA vez por nome e por escopo, na primeira ocorrência, para não gerar uma lista longa):
//   growInLoop         warning  variável que cresce por indexação dentro de laço, sem pré-alocação
//   undefinedBeforeUse warning  leitura de nome que não é variável (atribuída antes no texto), função do usuário nem do registro
//   commandAmbiguous   warning  `x -1` lido como sintaxe de comando, `x('-1')`, porque `x` não é variável neste ponto (primeiro argumento começa com operador colado)
//   shadowsFunction    warning  atribuição a nome de função do registro (`sum = 3`); `i`/`j`: info; variável de `for i = ...`: nada
//   unusedVariable     info     variável atribuída e nunca lida (exceto ans, exibidas sem `;`, saídas de função, variável de laço)
// Não implementado: `intDivision` (`int x = a / b`): a análise de tipos só distingue number/boolean/double real e não
// sabe se a divisão é exata, então qualquer regra seria um falso positivo frequente (ver docs).

import { parse } from '../parser.js';
import { resolve } from './resolve.js';
import { lookup } from '../runtime/registry.js';

/** Severidades, da mais grave à menos grave (a ordem usada pelos contadores do painel). */
export const SEVERITIES = Object.freeze(['error', 'warning', 'info']);
/** Nomes que, ao receberem uma atribuição, são só dica (variáveis de índice comuns que também são a unidade imaginária). */
const INFO_SHADOW = new Set(['i', 'j']);

const isEmptyMatrix = (e) => e.type === 'Matrix' && e.rows.every((r) => r.length === 0);
const isScalarLiteral = (e) => {
  let n = e;
  while (n && (n.type === 'Paren' || (n.type === 'Unary' && (n.operator === '-' || n.operator === '+')))) n = n.type === 'Paren' ? n.expression : n.operand;
  return !!n && n.type === 'Number';
};
/** 'empty' (`[]`, `''`), 'scalar' (literal numérico) ou 'full' (qualquer outro valor: assume-se que já tem o tamanho certo). */
function valueKind(e) {
  if (!e) return 'empty';
  if (isEmptyMatrix(e) || (e.type === 'String' && e.value === '')) return 'empty';
  if (isScalarLiteral(e)) return 'scalar';
  return 'full';
}

const diag = (severity, code, loc, params, extra = {}) => ({
  severity,
  code,
  line: loc.line,
  col: loc.col,
  endLine: extra.endLine ?? loc.endLine,
  endCol: extra.endCol ?? loc.endCol,
  start: loc.start,
  end: extra.end ?? loc.end,
  params,
});

/** `k = k + N` ou `k = N + k` (N literal positivo) em qualquer ponto do corpo: `k` é um contador crescente. */
function collectCounters(body) {
  const out = new Set();
  const scan = (stmts) => {
    for (const s of stmts || []) {
      if (s.type === 'Assign' && s.targets.length === 1 && s.targets[0].type === 'Ident' && s.value.type === 'Binary' && s.value.operator === '+') {
        const k = s.targets[0].name;
        const { left, right } = s.value;
        const isK = (x) => x.type === 'Ident' && x.name === k;
        const posNum = (x) => x.type === 'Number' && !x.imaginary && x.value > 0;
        if ((isK(left) && posNum(right)) || (posNum(left) && isK(right))) out.add(k);
      }
      scan(s.body); scan(s.elseBody);
      for (const ei of s.elseifs || []) scan(ei.body);
      for (const c of s.cases || []) scan(c.body);
      if (s.otherwise) scan(s.otherwise.body);
    }
  };
  scan(body);
  return out;
}

function analyzeScope(body, ctx, scope) {
  const { info, out, projectScripts, projectFunctions } = ctx;
  const defs = new Map(); // nome -> [{start, kind}] (kind: 'full' | 'scalar' | 'empty' | 'index')
  const assigned = new Map(); // nome -> {loc, display, nonUnused}
  const reads = new Set();
  const grown = new Set();
  const shadowed = new Set();
  const undef = new Set();
  const varsized = new Set(); // `varsize real y = []`: o usuário escolheu o crescimento
  const loops = []; // pilha de {node, start, varName, counters}

  for (const p of scope.params) defs.set(p, [{ start: -1, kind: 'full' }]);
  const outputs = new Set(scope.outputs);

  const addDef = (name, start, kind) => {
    if (!defs.has(name)) defs.set(name, []);
    defs.get(name).push({ start, kind });
  };
  const markAssigned = (name, loc, display, nonUnused) => {
    const a = assigned.get(name);
    if (!a) assigned.set(name, { loc, display, nonUnused });
    else { a.display = a.display || display; a.nonUnused = a.nonUnused || nonUnused; }
  };
  const shadow = (name, loc, inForHeader) => {
    if (shadowed.has(name) || !INFO_SHADOW.has(name)) return;
    const isIJ = INFO_SHADOW.has(name);
    if (inForHeader && isIJ) return;
    shadowed.add(name);
    out.push(diag(isIJ ? 'info' : 'warning', 'shadowsFunction', loc, { name }));
  };

  // ---- expressões: leituras e nomes indefinidos
  const read = (e) => {
    if (!e || typeof e !== 'object') return;
    const visit = (n) => {
      switch (n.type) {
        case 'Ident': {
          const k = info.ident.get(n);
          if (k === 'var') reads.add(n.name);
          else if (k === 'undefined' && !projectFunctions.has(n.name) && !undef.has(n.name)) {
            undef.add(n.name);
            out.push(diag('warning', 'undefinedBeforeUse', n.loc, { name: n.name }));
          }
          return;
        }
        case 'FuncHandle':
          if (info.handle.get(n) === 'undefined' && !projectFunctions.has(n.name) && !undef.has(n.name)) {
            undef.add(n.name);
            out.push(diag('warning', 'undefinedBeforeUse', n.loc, { name: n.name }));
          }
          return;
        case 'Number': case 'String': case 'Colon': case 'End': return;
        case 'Range': visit(n.start); if (n.step) visit(n.step); visit(n.stop); return;
        case 'Binary': visit(n.left); visit(n.right); return;
        case 'Unary': case 'Postfix': visit(n.operand); return;
        case 'Paren': visit(n.expression); return;
        case 'Matrix': case 'Cell': for (const r of n.rows) for (const x of r) visit(x); return;
        case 'NamedArg': visit(n.value); return;
        case 'Field': visit(n.object); return;
        case 'CallOrIndex': visit(n.callee); for (const a of n.args) visit(a); return;
        case 'AnonFn': visit(n.body); return;
        default: return;
      }
    };
    visit(e);
  };

  // ---- crescimento em laço
  const containsEnd = (a) => {
    // y(end+1): soma com `end` (de qualquer lado); y(end), y(end-1) e y(1:end) não aumentam o vetor.
    if (a.type === 'Paren') return containsEnd(a.expression);
    return a.type === 'Binary' && a.operator === '+' && (a.left.type === 'End' || a.right.type === 'End');
  };
  const loopOwning = (a) => {
    let n = a;
    while (n.type === 'Paren') n = n.expression;
    let name = null;
    if (n.type === 'Ident') name = n.name;
    else if (n.type === 'Binary' && (n.operator === '+' || n.operator === '-')) {
      const [id, num] = n.left.type === 'Ident' ? [n.left, n.right] : [n.right, n.left];
      if (id.type === 'Ident' && num.type === 'Number' && !num.imaginary) name = id.name;
    }
    if (name === null) return null;
    for (let i = loops.length - 1; i >= 0; i--) if (loops[i].varName === name || loops[i].counters.has(name)) return loops[i];
    return null;
  };
  const checkGrowth = (t, value) => {
    if (!loops.length || t.callee.type !== 'Ident') return;
    const name = t.callee.name;
    if (grown.has(name) || varsized.has(name) || isEmptyMatrix(value)) return; // `y(i) = []` remove elementos
    let frame = null;
    let form = null;
    for (const a of t.args) {
      if (containsEnd(a)) { form = 'end'; frame = loops[loops.length - 1]; break; }
      const f = loopOwning(a);
      if (f && (!frame || f.start > frame.start)) { frame = f; form = 'index'; }
    }
    if (!frame) return;
    // Pré-alocada: alguma atribuição de corpo inteiro (não `[]`, não escalar literal, não indexada) antes do laço.
    // `y(end+1)` cresce de qualquer forma; só a forma indexada tem a pré-alocação como defesa.
    if (form === 'index' && (defs.get(name) || []).some((d) => d.kind === 'full' && d.start < frame.start)) return;
    grown.add(name);
    out.push(diag('warning', 'growInLoop', t.loc, { name, form, dims: t.args.length }));
  };

  // ---- instruções
  const assignTarget = (t, s, kind, value) => {
    if (t.type === 'Ident') {
      addDef(t.name, s.loc.start, kind);
      markAssigned(t.name, t.loc, !!s.display, false);
      shadow(t.name, t.loc, false);
    } else if (t.type === 'CallOrIndex' && t.callee.type === 'Ident') {
      for (const a of t.args) read(a);
      checkGrowth(t, value);
      addDef(t.callee.name, s.loc.start, 'index');
      markAssigned(t.callee.name, t.callee.loc, !!s.display, false);
    } else if (t.type === 'Field' || t.type === 'CallOrIndex') { // campo de estrutura: r.a = v, s(k).a(2) = v
      let c = t;
      while (c.type === 'Field' || c.type === 'CallOrIndex') { if (c.type === 'CallOrIndex') for (const a of c.args) read(a); c = c.type === 'Field' ? c.object : c.callee; }
      if (c.type !== 'Ident') return;
      addDef(c.name, s.loc.start, 'index');
      markAssigned(c.name, c.loc, !!s.display, false);
    }
  };

  const block = (stmts) => { for (const s of stmts || []) stmt(s); };
  const stmt = (s) => {
    switch (s.type) {
      case 'Assign': {
        read(s.value);
        const kind = s.targets.length === 1 ? valueKind(s.value) : 'full';
        for (const t of s.targets) if (t.type !== 'Ignore') assignTarget(t, s, kind, s.value);
        return;
      }
      case 'ExprStmt': {
        if (s.command) {
          // Sintaxe de comando (`x -1` com `x` que não é variável aqui): ambígua com uma expressão.
          const call = s.expression;
          if (call.ambiguous && !undef.has(`cmd:${call.callee.name}`)) {
            undef.add(`cmd:${call.callee.name}`);
            out.push(diag('warning', 'commandAmbiguous', call.loc, { name: call.callee.name, text: call.text }));
          } else if (!call.ambiguous) read(call.callee);
          markAssigned('ans', call.loc, true, true);
          return;
        }
        if(s.expression.type==='Ident' && projectScripts.has(s.expression.name) && info.ident.get(s.expression)==='undefined') return;
        read(s.expression);
        if (!(s.expression.type === 'Ident' && info.ident.get(s.expression) === 'var')) markAssigned('ans', s.expression.loc, true, true);
        return;
      }
      case 'Decl':
        for (const d of s.declarators) {
          if (s.varsize) varsized.add(d.name);
          read(d.init);
          addDef(d.name, s.loc.start, d.init ? valueKind(d.init) : 'empty');
          const dloc = { ...d.loc, endLine: d.loc.line, endCol: d.loc.col + d.name.length, end: d.loc.start + d.name.length };
          markAssigned(d.name, dloc, !!s.display, false);
          shadow(d.name, dloc, false);
        }
        return;
      case 'If':
        read(s.condition); block(s.body);
        for (const ei of s.elseifs) { read(ei.condition); block(ei.body); }
        block(s.elseBody);
        return;
      case 'While':
        read(s.condition);
        loops.push({ node: s, start: s.loc.start, varName: null, counters: collectCounters(s.body) });
        block(s.body);
        loops.pop();
        return;
      case 'For': case 'Parfor': {
        read(s.iterable);
        if (s.workers) read(s.workers);
        const v = s.variable;
        const name = v.type === 'Ident' ? v.name : v.callee.name;
        addDef(name, s.loc.start, 'full');
        markAssigned(name, v.loc, false, true); // variável de laço: nunca "não usada"
        shadow(name, v.loc, true);
        loops.push({ node: s, start: s.loc.start, varName: name, counters: collectCounters(s.body) });
        block(s.body);
        loops.pop();
        return;
      }
      case 'Switch':
        read(s.subject);
        for (const c of s.cases) { for (const v of c.values) read(v); block(c.body); }
        if (s.otherwise) block(s.otherwise.body);
        return;
      default: return;
    }
  };

  block(body);

  for (const [name, a] of assigned) {
    if (name === 'ans' || a.nonUnused || a.display || reads.has(name) || outputs.has(name)) continue;
    out.push(diag('info', 'unusedVariable', a.loc, { name }));
  }
}

/** Diagnósticos estáticos de `source`; ver o cabeçalho do arquivo. `knownVariables`: nomes já existentes no workspace. */
export function analyze(source, { knownVariables = [], projectScripts = [], projectFunctions = [] } = {}) {
  let parsed;
  try { parsed = parse(String(source), { knownVariables }); } catch { return []; }
  if (!parsed.ok || parsed.errors.length) return [];
  let resolved;
  try { resolved = resolve(parsed.ast, { knownVariables, externalFunctionNames:new Set(projectFunctions) }); } catch { return []; }
  const out = resolved.errors.filter(e=>e.code==='protectedName'&&e.loc).map(e=>diag('error',e.code,e.loc,e.params));
  const ctx = { info: resolved.info, out, projectScripts:new Set(projectScripts), projectFunctions:new Set(projectFunctions) };
  try {
    analyzeScope(parsed.ast.body, ctx, { params: [], outputs: [], known: knownVariables });
    for (const fn of parsed.ast.functions || []) {
      analyzeScope(fn.body, ctx, {
        params: fn.params.filter((p) => !p.ignored).map((p) => p.name),
        outputs: fn.outputs.map((o) => o.name),
        known: [],
      });
    }
  } catch { return []; } // a análise nunca pode atrapalhar a edição
  return out.sort((a, b) => a.start - b.start || a.code.localeCompare(b.code));
}

export default analyze;
