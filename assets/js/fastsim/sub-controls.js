/**
 * Control pins of a submodel (C8): the enable pin (runs while it is on) and the trigger pin (runs once at each edge). Pure, no imports: the solver worker,
 * the text printer and the editor read the same answer.
 *
 * The port is the only place where a control is written: a port of the diagram with `portKind = in`, `control` = 'enable' | 'trigger' and the settings of the
 * control as parameters of the port (`outputs`, `states` | `edge`, `runAtStart`). The text `en = enable(...)` and the Canvas inspector change the same parameters.
 * Only one port of each control is allowed (`controlConflicts`); the fields `enable` / `trigger` of the submodel no longer exist (`legacyControlFields`).
 * @module fastsim/sub-controls
 */
const truthy = (v) => v === true || v === 'true' || v === 1 || v === '1';
const compsOf = (sub) => sub?.diagram?.components ?? sub?.netlist?.components ?? [];
const isIn = (c) => c?.type === 'port' && (c.params?.portKind ?? 'e') === 'in';

/** `{enable?, trigger?}` of a submodel: the first port of each control, with its settings as written (model.js validates them). */
export function subControls(sub) {
  const out = {};
  for (const c of compsOf(sub)) {
    if (!isIn(c)) continue;
    const p = c.params ?? {}, name = p.name;
    if (p.control === 'enable' && out.enable === undefined) out.enable = { port: name, ...(p.outputs ? { outputs: p.outputs } : {}), ...(p.states ? { states: p.states } : {}) };
    else if (p.control === 'trigger' && out.trigger === undefined) out.trigger = { port: name, ...(p.edge ? { edge: p.edge } : {}), ...(truthy(p.runAtStart) ? { runAtStart: true } : {}) };
  }
  return out;
}

/** Controls with more than one port: `[{control, ports:[name, ...]}]`. Empty when the submodel is sound: nothing is chosen in silence. */
export function controlConflicts(sub) {
  const found = [];
  for (const kind of ['enable', 'trigger']) {
    const names = [...new Set(compsOf(sub).filter((c) => isIn(c) && c.params?.control === kind).map((c) => c.params?.name))];
    if (names.length > 1) found.push({ control: kind, ports: names });
  }
  return found;
}

/** Text of a conflict for the user (the submodel problem and the engine error). */
export const conflictText = (x) => `mais de uma porta ${x.control === 'enable' ? 'Enable' : 'Trigger'}: ${x.ports.join(', ')} (só uma é permitida por submodelo)`;

/** The fields of the old contract that a submodel still carries (`['enable']`, `['trigger']`, both or none): the engine refuses them by name instead of ignoring them. */
export const legacyControlFields = (sub) => ['enable', 'trigger'].filter((k) => sub?.[k] !== undefined);

/** 'enable' | 'trigger' | null: what the port component `c` is for the submodel `sub`. */
export function controlOf(sub, c) {
  if (!isIn(c)) return null;
  const { enable, trigger } = subControls(sub), name = c.params?.name;
  if (enable?.port === name) return 'enable';
  if (trigger?.port === name) return 'trigger';
  return null;
}

/**
 * The period of the origin of a trigger, only when it can be shown (C8c), for the compiler (model.js) and the editor's estimate (inherit-ts-estimate.js): ONE trigger above
 * the block (`edges` = the edge of each one), on one edge (`rising` or `falling`, not `both`), from a `pulse` by frequency (`src` = {type, params} with numbers) with a duty
 * cycle strictly between 0 and 1 and levels on the two sides of the threshold 0.5 (one accepted edge per period 1/f). Null for anything else.
 */
export function triggerPeriod(edges, src) {
  if (edges.length !== 1 || !['rising', 'falling'].includes(edges[0] ?? 'rising')) return null;
  if (src?.type === 'carrier' && src.sync === true) { const f = Number(src.params?.f); return f > 0 && Number.isFinite(f) ? 1 / f : null; }   // the `sync` pin of the carrier: one pulse at the start of each period, whatever the duty
  if (src?.type !== 'pulse' || String(src.params?.timing ?? 'freq') !== 'freq') return null;
  const p = src.params ?? {}, f = Number(p.f), duty = Number(p.duty ?? 0.5), v1 = Number(p.v1 ?? 0), v2 = Number(p.v2 ?? 1);
  if (!(f > 0 && Number.isFinite(f)) || !(duty > 0 && duty < 1) || !Number.isFinite(v1) || !Number.isFinite(v2) || !((v1 > 0.5) !== (v2 > 0.5))) return null;
  return 1 / f;
}
