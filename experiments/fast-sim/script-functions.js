/* Definitions of user functions inside the `functions` script of a Fast Sim model (pure text helpers, no DOM).
 * Used by the buttons of the Non-linear state space block (f and g) to jump to a function and to create a skeleton when it does not exist yet. */

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Range [from, to) of the NAME in `function ... name(` inside `text`, or null when the function is not defined. */
export function findFunction(text, name) {
  const m = new RegExp(`^[ \\t]*function\\b[^\\n]*?\\b(${escapeRe(name)})\\s*\\(`, 'm').exec(String(text ?? ''));
  if (!m) return null;
  const from = m.index + m[0].lastIndexOf(m[1] + '(');
  return {from, to: from + name.length};
}

/** Extra argument names of `args` (the "Extra arguments" field: names separated by commas or spaces), only valid identifiers. */
export const extraArgNames = (args) => String(args ?? '').split(/[\s,;]+/).filter((a) => /^[A-Za-z_]\w*$/.test(a));

/** Skeleton of f (state) or g (output) of a Non-linear state space block: signature (x, u, t[, args...]) as the block calls it. */
export function nlssSkeleton(kind, name, {discrete = false, args = ''} = {}) {
  const sig = ['x', 'u', discrete ? 'k' : 't', ...extraArgNames(args)].join(', ');
  if (kind === 'g') return `function y = ${name}(${sig})\n  % output y = g(${sig.split(', ').slice(0, 3).join(',')})\n  y = x;\nend\n`;
  return discrete
    ? `function xn = ${name}(${sig})\n  % next state x[k+1] = f(x,u,k)\n  xn = x;\nend\n`
    : `function dx = ${name}(${sig})\n  % state derivative dx/dt = f(x,u,t)\n  dx = zeros(size(x));\nend\n`;
}

/** Finds `name` in the script, appending `skeleton` (after a blank line) when missing. Returns {text, from, to, created}. */
export function ensureFunction(text, name, skeleton) {
  text = String(text ?? '');
  let hit = findFunction(text, name);
  if (hit) return {text, ...hit, created: false};
  const base = text.length && !text.endsWith('\n') ? text + '\n' : text;
  const next = base + (base.trim() ? '\n' : '') + skeleton;
  hit = findFunction(next, name);
  return {text: next, ...(hit ?? {from: next.length, to: next.length}), created: true};
}
