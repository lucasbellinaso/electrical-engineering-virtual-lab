// Deliberately conservative independence analysis. No execution or JavaScript input.
import { walk } from '../ast.js';
import { makeCompileError } from './support.js';
import { ASYNC_FUNCTIONS } from './async.js';
export const PARFOR_PURE = new Set(('abs acos asin atan atan2 ceil cos cosh exp floor log log10 log2 round sign sin sinh sqrt tan tanh fix mod rem min max sum prod mean median std var norm dot cross det inv pinv rank trace eig svd fft ifft real imag conj transpose ctranspose size length numel zeros ones eye diag reshape repmat linspace logspace sort cumsum cumprod').split(' '));

// simulate/validate esperam o simulador da página: ainda não rodam numa iteração do parfor (docs/SCRIPT-PARFOR.md)
const pureCall = (node) => {
  if (ASYNC_FUNCTIONS.has(node.callee.name)) throw makeCompileError('parforWaits', { name: node.callee.name }, node.loc);
  return PARFOR_PURE.has(node.callee.name);
};
const CONSTANTS = new Set(['pi', 'π', 'Inf', 'NaN', 'true', 'false', 'eps']);
const FUNCTION_NODES = new Set(('Assign Ignore If ElseIf For While Switch Case Otherwise Break Continue Return Section Number Ident Colon End Range Binary Unary Postfix CallOrIndex Matrix Paren').split(' '));

// Only statically resolved, numerical local functions and their transitive
// dependencies are admitted. No handles, dynamic dispatch, declarations,
// implicit console output, external state, or recursive call graphs.
function collectFunction(name, info, source, dependencies, visiting, reject, call) {
  if (visiting.has(name)) reject(call);
  if (dependencies.has(name)) return;
  const fn = info.funcs.get(name);
  if (!fn || fn.argumentBlocks.length) reject(call);
  visiting.add(name);
  const local = new Set(info.funcInfo.get(fn).vars);
  for (const statement of fn.body) walk(statement, (node, parent) => {
    if (node.externalScriptLabel||node.externalScriptExit||!FUNCTION_NODES.has(node.type)) reject(node);
    if (node.type === 'Assign' && node.display) reject(node);
    if (node.type === 'CallOrIndex') {
      if (node.callee.type !== 'Ident') reject(node);
      const target = parent?.type === 'Assign' && parent.targets.includes(node);
      if (target) {
        if (!local.has(node.callee.name)) reject(node);
      } else {
        const kind = info.call.get(node);
        if (kind === 'func') collectFunction(node.callee.name, info, source, dependencies, visiting, reject, node);
        else if (kind === 'builtin' ? !pureCall(node) : kind !== 'index' || !local.has(node.callee.name)) reject(node);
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
    if (kind === 'func') collectFunction(node.name, info, source, dependencies, visiting, reject, node);
    else if (kind === 'builtin' ? !CONSTANTS.has(node.name) : kind !== 'var' && kind !== 'nargin' && kind !== 'nargout') reject(node);
  }
  function validateExpression(node, parent) {
    if (!FUNCTION_NODES.has(node.type)) reject(node);
    if (node.type === 'CallOrIndex') {
      if (node.callee.type !== 'Ident') reject(node);
      const kind = info.call.get(node);
      if (kind === 'func') collectFunction(node.callee.name, info, source, dependencies, visiting, reject, node);
      else if (kind === 'builtin' ? !pureCall(node) : kind !== 'index' || !local.has(node.callee.name)) reject(node);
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
      const index = node.variable.name, outputs = [], slices = [], targets = [], temporary = new Set(), inputs = new Set(), dependencies = new Map(), visiting = new Set();
      for (const statement of node.body) {
        if (statement.type !== 'Assign' || !statement.targets.length) reject(statement);
        for (const target of statement.targets) {
          if (target.type === 'Ignore') continue;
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
        walk(statement.value, value => {
          if (['AnonFn', 'FuncHandle', 'Field', 'String', 'NamedArg'].includes(value.type) || value.type === 'CallOrIndex' && value.callee.name === index) reject(value);
          if (value.type === 'CallOrIndex' && info.call.get(value) !== 'index') {
            if (info.call.get(value) === 'func') collectFunction(value.callee.name, info, source, dependencies, visiting, reject, value);
            else if (info.call.get(value) !== 'builtin' || !pureCall(value)) reject(value);
            for (const arg of value.args) read(arg);
            return false;
          }
          if (value.type === 'Ident') inspect(value);
        });
        for (const target of statement.targets) if (target.type === 'Ident') assigned.add(target.name);
      }
      function inspect(value) {
        const name = value.name;
        if (outputs.includes(name) || (temporary.has(name) && !assigned.has(name))) reject(value);
        if (assigned.has(name)) return;
        if (info.ident.get(value) === 'func') { collectFunction(name, info, source, dependencies, visiting, reject, value); return; }
        if (info.ident.get(value) === 'builtin') { if (!CONSTANTS.has(name)) reject(value); return; }
        inputs.add(name);
      }
      function read(value) {
        walk(value, v => {
          if (['AnonFn', 'FuncHandle', 'Field', 'String', 'NamedArg'].includes(v.type) || v.type === 'CallOrIndex' && v.callee.name === index) reject(v);
          if (v.type === 'CallOrIndex' && info.call.get(v) !== 'index') {
            if (info.call.get(v) === 'func') collectFunction(v.callee.name, info, source, dependencies, visiting, reject, v);
            else if (info.call.get(v) !== 'builtin' || !pureCall(v)) reject(v);
            v.args.forEach(read); return false;
          }
          if (v.type === 'Ident') inspect(v);
        });
      }
      const plan = { index, outputs, slices, inputs: [...inputs], body: source.slice(node.body[0].loc.start, node.body.at(-1).loc.end), bodyLine: node.body[0].loc.line, line: node.loc.line, functions: [...dependencies.values()] };
      plans.set(node, { ...plan, targets });
    } catch (error) { errors.push(error); }
    return false;
  });
  return { plans, errors };
}
