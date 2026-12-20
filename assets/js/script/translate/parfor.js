// Deliberately conservative independence analysis. No execution or JavaScript input.
import { walk } from '../ast.js';
import { makeCompileError } from './support.js';
import { joinPath, splitFileRef } from '../../evlm/files.js';
export const PARFOR_PURE = new Set(('abs acos asin atan atan2 ceil cos cosh exp floor log log10 log2 round sign sin sinh sqrt tan tanh fix mod rem min max sum prod mean median std var norm dot cross det inv pinv rank trace eig svd fft ifft real imag conj transpose ctranspose size length numel zeros ones eye diag reshape repmat linspace logspace sort cumsum cumprod trapz').split(' '));

// Modelos .evlm na iteração (docs/SCRIPT-PARFOR.md, "Simulações .evlm"): simulate e validate rodam no próprio Worker da iteração;
// component, ismodel, struct, isempty e isfield montam e conferem os pedidos. Nenhuma delas guarda estado entre chamadas.
export const PARFOR_EVLM = new Set(['simulate', 'validate', 'component', 'ismodel', 'struct', 'isempty', 'isfield']);
// Tabelas como entrada (docs/PROPOSTA-SCRIPTS-TABLE.md, etapa F): a iteração lê a sua linha (p = table2struct(Entradas(k, :))).
export const PARFOR_TABLE = new Set(['table2struct', 'height', 'width', 'istable']);
const WAITS = new Set(['simulate', 'validate']);
/** Função do registro aceita na iteração; `found.waits` marca a região que simula (os Workers dela têm prazo maior, parfor-data.js). */
const pureCall = (node, found) => {
  if (WAITS.has(node.callee.name)) found.waits = true;
  return PARFOR_PURE.has(node.callee.name) || PARFOR_EVLM.has(node.callee.name) || PARFOR_TABLE.has(node.callee.name);
};
const CONSTANTS = new Set(['pi', 'π', 'Inf', 'NaN', 'true', 'false', 'eps']);
const FUNCTION_NODES = new Set(('Assign Ignore If ElseIf For While Switch Case Otherwise Break Continue Return Section Number Ident Colon End Range Binary Unary Postfix CallOrIndex Matrix Paren String Field NamedArg').split(' '));
/** O nome na base de r.a.b(2) ou y(i).c: o Ident de onde a cadeia de campos e índices parte (ou null). */
export function chainBase(n) {
  while (n && (n.type === 'Field' || n.type === 'CallOrIndex')) n = n.type === 'Field' ? n.object : n.callee;
  return n?.type === 'Ident' ? n : null;
}
/** Um texto que cita um arquivo .evlm ('rc.evlm', 'cargas/rl.evlm#rl'): o caminho, relativo à raiz da pasta, que a iteração lê. */
function evlmLiteral(node, found) {
  if (node.type !== 'String' || typeof node.value !== 'string' || !/\.evlm(#[^#]*)?$/i.test(node.value.trim())) return;
  const path = joinPath('', splitFileRef(node.value.trim()).path);
  if (path) found.files.add(path);
}

// Only statically resolved, numerical local functions and their transitive
// dependencies are admitted. No handles, dynamic dispatch, declarations,
// implicit console output, external state, or recursive call graphs.
function collectFunction(name, info, source, dependencies, visiting, reject, call, evlm) {
  if (visiting.has(name)) reject(call);
  if (dependencies.has(name)) return;
  const fn = info.funcs.get(name);
  if (!fn || fn.argumentBlocks.length) reject(call);
  visiting.add(name);
  const local = new Set(info.funcInfo.get(fn).vars);
  for (const statement of fn.body) walk(statement, (node, parent) => {
    if (node.externalScriptLabel||node.externalScriptExit||!FUNCTION_NODES.has(node.type)) reject(node);
    if (node.type === 'Assign' && node.display) reject(node);
    if (node.brace) reject(node);   // células não entram na iteração
    evlmLiteral(node, evlm);
    const target = parent?.type === 'Assign' && parent.targets.includes(node);
    if (target && node.type === 'Field' || node.type === 'CallOrIndex' && node.callee.type !== 'Ident') {
      // p.Kp = k ou r.signals.y(end): campos e índices de uma variável local (escrita só numa local da função)
      const base = chainBase(node);
      if (!base || target && !local.has(base.name)) reject(node);
      for (let n = node; n !== base; n = n.type === 'Field' ? n.object : n.callee) if (n.type === 'CallOrIndex') n.args.forEach(arg => walk(arg, validateExpression));
      if (!target) validateIdent(base, null);
      return false;
    }
    if (node.type === 'CallOrIndex') {
      if (target) {
        if (!local.has(node.callee.name)) reject(node);
      } else {
        const kind = info.call.get(node);
        if (kind === 'func') collectFunction(node.callee.name, info, source, dependencies, visiting, reject, node, evlm);
        else if (kind === 'builtin' ? !pureCall(node, evlm) : kind !== 'index' || !local.has(node.callee.name)) reject(node);
      }
      for (const arg of node.args) walk(arg, validateExpression);
      return false;
    }
    if (node.type === 'Ident') validateIdent(node, parent);
  });
  function validateIdent(node, parent) {
    if (parent?.type === 'Assign' && parent.targets.includes(node) || parent?.type === 'For' && parent.variable === node) {
      if (!local.has(node.name)) reject(node);
      return;
    }
    const kind = info.ident.get(node);
    if (kind === 'func') collectFunction(node.name, info, source, dependencies, visiting, reject, node, evlm);
    else if (kind === 'builtin' ? !CONSTANTS.has(node.name) : kind !== 'var' && kind !== 'nargin' && kind !== 'nargout') reject(node);
  }
  function validateExpression(node, parent) {
    if (!FUNCTION_NODES.has(node.type) || node.brace) reject(node);
    evlmLiteral(node, evlm);
    if (node.type === 'CallOrIndex' && node.callee.type !== 'Ident') {
      const base = chainBase(node);
      if (!base) reject(node);
      for (let n = node; n !== base; n = n.type === 'Field' ? n.object : n.callee) if (n.type === 'CallOrIndex') n.args.forEach(arg => walk(arg, validateExpression));
      validateIdent(base, null);
      return false;
    }
    if (node.type === 'CallOrIndex') {
      const kind = info.call.get(node);
      if (kind === 'func') collectFunction(node.callee.name, info, source, dependencies, visiting, reject, node, evlm);
      else if (kind === 'builtin' ? !pureCall(node, evlm) : kind !== 'index' || !local.has(node.callee.name)) reject(node);
      node.args.forEach(arg => walk(arg, validateExpression));
      return false;
    }
    if (node.type === 'Ident') validateIdent(node, parent);
  }
  visiting.delete(name);
  dependencies.set(name, {name, source: source.slice(fn.loc.start, fn.loc.end), line: fn.loc.line});
}

export function analyzeParfors(ast, info, source) {
  const plans = new Map(), errors = [];
  const reject = node => { throw makeCompileError('parforUnsupported', {}, node.loc); };
  walk(ast, node => {
    if (node.type !== 'Parfor') return;
    try {
      if (!ast.body.includes(node) || node.iterable.type !== 'Range' || !node.body.length) reject(node);
      const index = node.variable.name, outputs = [], slices = [], targets = [], temporary = new Set(), inputs = new Set(), dependencies = new Map(), visiting = new Set(), evlm = { files: new Set(), waits: false };
      const fieldTarget = target => target.type === 'Field' || target.type === 'CallOrIndex' && (target.callee.type !== 'Ident' || target.brace);
      for (const statement of node.body) {
        if (statement.type !== 'Assign' || !statement.targets.length) reject(statement);
        for (const target of statement.targets) {
          if (target.type === 'Ignore' || fieldTarget(target)) continue;   // p.Kp = K(i): conferido abaixo, numa temporária já atribuída
          if (target.type === 'Ident' && target.name !== index) temporary.add(target.name);
          else if (target.type === 'CallOrIndex' && target.callee.type === 'Ident') {
            const args=target.args, idx=a=>a?.type==='Ident' && a.name===index, colon=a=>a?.type==='Colon';
            const slice=args.length===1 && idx(args[0])?'scalar':args.length===2 && idx(args[0]) && colon(args[1])?'row':args.length===2 && colon(args[0]) && idx(args[1])?'column':null;
            if (!slice || outputs.includes(target.callee.name) || target.callee.name===index) reject(target);
            outputs.push(target.callee.name); slices.push(slice); targets.push(target);
          } else reject(target);
        }
      }
      if (!outputs.length || outputs.some(name => temporary.has(name))) reject(node);
      const assigned = new Set([index]);
      for (const statement of node.body) {
        read(statement.value);
        for (const target of statement.targets) {
          if (!fieldTarget(target)) continue;
          // um campo só numa temporária que a iteração já atribuiu inteira (p = struct(...); p.D = 0.4): no for ela começaria igual
          const base = chainBase(target);
          if (!base || base.name === index || !temporary.has(base.name) || !assigned.has(base.name)) reject(target);
          for (let n = target; n !== base; n = n.type === 'Field' ? n.object : n.callee) if (n.type === 'CallOrIndex') n.args.forEach(read);
        }
        for (const target of statement.targets) if (target.type === 'Ident') assigned.add(target.name);
      }
      function inspect(value) {
        const name = value.name;
        if (outputs.includes(name) || (temporary.has(name) && !assigned.has(name))) reject(value);
        if (assigned.has(name)) return;
        if (info.ident.get(value) === 'func') { collectFunction(name, info, source, dependencies, visiting, reject, value, evlm); return; }
        if (info.ident.get(value) === 'builtin') { if (!CONSTANTS.has(name)) reject(value); return; }
        inputs.add(name);
      }
      function read(value) {
        walk(value, v => {
          if (['AnonFn', 'FuncHandle', 'Cell'].includes(v.type) || v.type === 'CallOrIndex' && (v.brace || v.callee.name === index)) reject(v);
          evlmLiteral(v, evlm);
          if (v.type === 'CallOrIndex' && v.callee.type === 'Ident' && info.call.get(v) !== 'index') {
            if (info.call.get(v) === 'func') collectFunction(v.callee.name, info, source, dependencies, visiting, reject, v, evlm);
            else if (info.call.get(v) !== 'builtin' || !pureCall(v, evlm)) reject(v);
            v.args.forEach(read); return false;
          }
          if (v.type === 'Ident') inspect(v);
        });
      }
      const plan = { index, outputs, slices, inputs: [...inputs], body: source.slice(node.body[0].loc.start, node.body.at(-1).loc.end), bodyLine: node.body[0].loc.line, line: node.loc.line, functions: [...dependencies.values()], ...(evlm.waits ? { waits: true } : {}), ...(evlm.files.size ? { evlm: [...evlm.files].sort() } : {}) };
      plans.set(node, { ...plan, targets });
    } catch (error) { errors.push(error); }
    return false;
  });
  return { plans, errors };
}
