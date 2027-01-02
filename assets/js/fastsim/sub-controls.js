/**
 * Control pins of a submodel (C8): the enable pin (runs while it is on) and the trigger pin (runs once at each edge). Pure, no imports: the solver worker,
 * the text printer and the editor read the same answer.
 *
 * Two ways to say it, with the same result: the fields `enable: {port, outputs, states}` and `trigger: {port, edge, runAtStart}` of the submodel (the contract of the
 * engine), or a port of the diagram with `control` = 'enable' | 'trigger' and the same settings as parameters of the port (what the editor draws and the text writes).
 * The fields win; the first port of each control counts, any other one stays an ordinary input.
 * @module fastsim/sub-controls
 */
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const truthy = (v) => v === true || v === 'true' || v === 1 || v === '1';

/** `{enable?, trigger?}` of a submodel (the values as written; model.js validates them). */
export function subControls(sub) {
  const out = {};
  if (sub?.enable !== undefined) out.enable = sub.enable;
  if (sub?.trigger !== undefined) out.trigger = sub.trigger;
  for (const c of sub?.diagram?.components ?? sub?.netlist?.components ?? []) {
    if (c?.type !== 'port' || (c.params?.portKind ?? 'e') !== 'in') continue;
    const p = c.params ?? {}, name = p.name;
    if (p.control === 'enable' && out.enable === undefined) {
      out.enable = { port: name, ...(p.outputs ? { outputs: p.outputs } : {}), ...(p.states ? { states: p.states } : {}) };
    } else if (p.control === 'trigger' && out.trigger === undefined) {
      out.trigger = { port: name, ...(p.edge ? { edge: p.edge } : {}), ...(truthy(p.runAtStart) ? { runAtStart: true } : {}) };
    }
  }
  return out;
}

/** 'enable' | 'trigger' | null: what the port component `c` is for the submodel `sub` (its own `control`, or the port named by the fields). */
export function controlOf(sub, c) {
  if (c?.type !== 'port' || (c.params?.portKind ?? 'e') !== 'in') return null;
  const { enable, trigger } = subControls(sub), name = c.params?.name;
  if (isObj(enable) && enable.port === name) return 'enable';
  if (isObj(trigger) && trigger.port === name) return 'trigger';
  return null;
}
