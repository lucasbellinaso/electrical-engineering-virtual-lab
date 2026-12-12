// Fields of EEVL Spice that hold an EXPRESSION over the workspace variables (`Rl/2`, `2*pi*f0*L`). The diagram keeps the plain number; the expression
// lives in the hidden `exprs` parameter (assets/js/editor/domains/analog.js: readExprs / writeExprs). When a simulation starts, the initial script and the
// expressions are evaluated together in a Worker (workspace-client.js) and the results go to the netlist as plain numbers (buildNetlist(doc, {values})),
// so the solver never sees an expression. An undefined variable is an error only here, when simulating.
import {readExprs} from '../../assets/js/editor/domains/analog.js?v=1.1.183';

export class ExpressionError extends Error {}

/** {'R1.value': 'Rl/2'} for every component field that holds an expression. */
export function collectExpressions(components) {
  const out = {};
  for (const c of components) for (const [param, text] of Object.entries(readExprs(c.params?.exprs))) out[`${c.id}.${param}`] = text;
  return out;
}

/** Text of the initial script block (one per circuit), or ''. */
export const initScriptText = (components) => components.find((c) => c.params?.role === 'init')?.params.text ?? '';

/**
 * Runs the initial script and the expressions. Resolves to null when there is nothing to run, else
 * {values: {'R1.value': 2000}, variables: [{name, text}], expressions: [{key, text, value}]}; rejects with ExpressionError (message ready to show).
 */
export async function resolveExpressions({components, run}) {
  const exprs = collectExpressions(components), init = initScriptText(components);
  if (!Object.keys(exprs).length && !init.trim()) return null;
  const r = await run(init, exprs);
  if (!r?.ok) throw new ExpressionError(r?.message ?? 'script error');
  return {values: r.values ?? {}, variables: r.variables ?? [], expressions: Object.keys(exprs).map((key) => ({key, text: exprs[key], value: r.values?.[key]}))};
}
