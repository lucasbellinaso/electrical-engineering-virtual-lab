// Equation block (`expression`): yK = exprK(x1, ..., xN, t), one line per output (`expr`, `expr2`, ..., `exprM`). Before the simulation each
// block becomes a script block that calls a generated function, so the equations go through the same compiler as the model's scripts (no eval). Names that are not inputs (model constants, init
// variables, submodel parameters) are passed as `args`, evaluated in the block's scope.
import { tokenize } from '../script/lexer.js';
import { compileScript } from '../script/exec/function-module.js';

/** Names that are constants of the language, never model variables. */
const BUILTIN = new Set(['pi', 'Inf', 'inf', 'NaN', 'nan', 'eps', 'i', 'j', 'true', 'false']);

/** Parameter that holds the equation of output `k` (1-based). */
export const equationParam = (k) => (k === 1 ? 'expr' : `expr${k}`);

/** Inputs, time use and outside names of an expression; throws a message for the user. `output` names the line in the messages. */
export function analyzeEquation(id, source, nin, isVariable = () => false, output = '') {
  const expr = String(source ?? '').trim();
  const fail = (why) => { throw new Error(`fastsim: ${id}: equação inválida${output ? ` (${output})` : ''}: ${why}`); };
  if (!expr) fail('escreva uma expressão, por exemplo x1 + 2*x2');
  if (/\n/.test(expr)) fail('use uma única linha');
  const tokens = tokenize(expr).tokens.filter((t) => t.type !== 'eof' && t.type !== 'newline');
  const names = [];
  let withTime = false;
  let brackets = 0;   // inside [ ] a ';' separates the rows of a matrix
  tokens.forEach((t, k) => {
    if (t.type === 'op' && (t.value === '[' || t.value === ']')) brackets += t.value === '[' ? 1 : -1;
    if (t.type === 'op' && (t.value === '=' || (t.value === ';' && brackets <= 0))) fail(`'${t.value}' não é permitido (escreva só o lado direito da equação)`);
    if (t.type !== 'ident' || tokens[k - 1]?.value === '.') return;
    const input = /^x(\d+)$/.exec(t.value);
    if (input) { const n = Number(input[1]); if (n < 1 || n > nin) fail(`${t.value} não existe: o bloco tem ${nin} entrada(s)`); return; }
    if (t.value === 't') { withTime = true; return; }
    if (BUILTIN.has(t.value) || names.includes(t.value)) return;
    if (/^y\d+$/.test(t.value) && !isVariable(t.value)) fail(`${t.value}: uma saída não pode usar outra saída (escreva a expressão com as entradas x1, x2, …)`);
    if (tokens[k + 1]?.value === '(' && !isVariable(t.value)) return;   // a function call
    names.push(t.value);
  });
  return { expr, names, withTime };
}

/**
 * Turns the equation blocks of a flattened model into script blocks. Returns `flat` unchanged when there is none; otherwise a copy whose
 * `scripts.functions` also defines the generated functions.
 */
export function lowerEquations(flat) {
  if (!flat.components.some((c) => c.type === 'expression')) return flat;
  const scopes = new Map((flat.scopes ?? []).map((s) => [s.tag, s]));
  const variableIn = (tag) => {
    const sc = scopes.get(tag) ?? { constants: flat.constants, params: flat.parameters, init: flat.scripts.init };
    return (name) => name in (sc.constants ?? {}) || name in (sc.params ?? {}) || new RegExp(`(^|[;\\n,\\[])\\s*${name}\\s*(=[^=]|[,\\]])`).test(sc.init ?? '');
  };
  const generated = [];
  const components = flat.components.map((c) => {
    if (c.type !== 'expression') return c;
    const nin = Number(c.params.nin ?? 1), nout = Number(c.params.nout ?? 1), fn = `eevl_eq_${generated.length + 1}`;
    const lines = Array.from({ length: nout }, (_, k) => analyzeEquation(c.id, c.params[equationParam(k + 1)], nin, variableIn(c.scope ?? ''), nout > 1 ? `y${k + 1}` : ''));
    const names = [...new Set(lines.flatMap((l) => l.names))], withTime = lines.some((l) => l.withTime);
    const args = [...Array.from({ length: nin }, (_, i) => `x${i + 1}`), ...(withTime ? ['t'] : []), ...names];
    const outs = lines.map((_, k) => `y${k + 1}`);
    const head = `function [${outs.join(', ')}] = ${fn}(${args.join(', ')})\n${lines.map((l, k) => `  y${k + 1} = (${l.expr});\n`).join('')}`;
    const check = compileScript(`${head}end\n`, { exportFunctions: [fn], name: 'equation' });
    if (!check.ok) throw new Error(`fastsim: ${c.id}: equação inválida: ${check.errors.map((e) => `${nout > 1 && e.loc?.line > 1 ? `y${e.loc.line - 1}: ` : ''}${e.message ?? e}`).join('; ')}`);
    generated.push(head);
    return { ...c, type: 'script', params: { fn, nin, nout, Ts: c.params.Ts ?? 0, offset: c.params.offset ?? 0, state: '', args: names.join(', '), withTime: withTime ? '1' : '0', equation: true } };
  });
  // the init also reads `scripts.functions`, where every function closes with `end`
  const functions = `${flat.scripts.functions ?? ''}\n${generated.map((g) => `${g}end\n`).join('')}`;
  return { ...flat, components, scripts: { ...flat.scripts, functions } };
}
