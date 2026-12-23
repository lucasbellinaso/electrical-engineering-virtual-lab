/**
 * Scenarios of a FastSim model (docs/FAST-SIM.md, "Cenários"): named sets of values of the root parameters, and of the stop time, kept in the
 * model. Pure data: no DOM and no engine. A scenario holds only what varies: when a new one changes a parameter the others did not have, each of
 * the others keeps the value it had until then, so every scenario always says all the `controlled` values and the rest of the model is common.
 *
 *   model.scenarios = [{name: 'sombra', label: 'Sombra', values: {G: 50, ctrl: "'pi'"}, tStop?: 0.2, dt?: 5e-6, decimation?: 20, save?: true}]
 *
 * What is in or out of the simulation varies too: `disabled: ['MRAC', 'R3']` names groups of components and components. A name that some scenario lists is in
 * the simulation in the scenarios that do not list it. Everything below works on scenarios as `unfold` gives them, with one value `@off:<component>` for each
 * component that varies; `fold` writes them back with the shortest names.
 *
 * `save`: the results of the scenario go to a CSV file each time it runs. Values are the ones of the parameters table (`model.parameters[k].value`): a number, true / false, a matrix, or a text with its quotes.
 * `current` and `base` below are what `snapshot(model)` gives; `base` is the model when a scenario was last opened or saved.
 * @module fastsim/scenarios
 */
export const STOP_TIME = '@tStop';   // a run setting among the parameters: not a name a parameter can have
/** The run settings a scenario can have of its own, and their names among the values: a long test needs another step. Nothing inherited: a parameter may be named `constructor`. */
export const RUN_SETTINGS = Object.freeze({ __proto__: null, [STOP_TIME]: 'tStop', '@dt': 'dt', '@decimation': 'decimation' });
/** {tStop, dt, ...}: the run settings among some values. */
export const settingsIn = (values) => Object.fromEntries(Object.entries(RUN_SETTINGS).filter(([k]) => values[k] !== undefined).map(([k, name]) => [name, values[k]]));
export const MAX_SCENARIOS = 50;
const OFF = '@off:';
export const isOff = (key) => key.startsWith(OFF);
export const offKey = (id) => OFF + id;
export const offId = (key) => key.slice(OFF.length);

const text = (v) => (Array.isArray(v) ? `[${v.map((r) => (Array.isArray(r) ? r : [r]).join(' ')).join('; ')}]` : String(v).trim());
export const sameValue = (a, b) => a === b || (a !== undefined && b !== undefined && (text(a) === text(b) || (typeof a !== 'boolean' && typeof b !== 'boolean' && text(a) !== '' && text(b) !== '' && Number(text(a)) === Number(text(b)))));
export const valueText = text;

/**
 * What can be in or out of the simulation in a drawing: {ids, off: Set, groups: Map name -> ids, names: id -> name in the text}. `can(component)`: whether it can
 * be disabled; `names`: only the ids written in another way (`R_1` is `R(1)`).
 */
export function partsOf(diagram, can = () => true, names = {}) {
  const ids = [], off = new Set(), groups = new Map();
  for (const c of diagram?.components ?? []) {
    if (!can(c)) continue;
    ids.push(c.id); if (c.disabled === true) off.add(c.id);
    if (c.group) { if (!groups.has(c.group)) groups.set(c.group, []); groups.get(c.group).push(c.id); }
  }
  return { ids, off, groups, names };
}
const NO_PARTS = Object.freeze({ ids: [], off: new Set(), groups: new Map(), names: {} });
/** The components a name of `disabled` stands for: a group, a component, or all the instances of an array. */
const named = (name, p) => p.groups.get(name) ?? (p.ids.includes(name) ? [name] : p.ids.filter((id) => p.names[id] === name || p.names[id]?.startsWith(`${name}(`)));
/** Scenarios of the model -> with a value for each component that varies. A name that is nothing in the drawing now is kept aside (`unknown`). */
export function unfold(scenarios, parts = NO_PARTS) {
  const lists = (scenarios ?? []).map((s) => { const all = (s.disabled ?? []).map((n) => [n, named(n, parts)]); return { off: new Set(all.flatMap(([, ids]) => ids)), unknown: all.filter(([, ids]) => !ids.length).map(([n]) => n) }; });
  const varies = [...new Set(lists.flatMap((l) => [...l.off]))];
  return (scenarios ?? []).map((s, i) => { const { disabled, ...rest } = s; void disabled; return { ...rest, values: { ...s.values, ...Object.fromEntries(varies.map((id) => [offKey(id), lists[i].off.has(id)])) }, ...(lists[i].unknown.length ? { unknown: lists[i].unknown } : {}) }; });
}
/** The shortest names for a set of components: the groups that are whole in it, then the components left. */
export function shortNames(ids, parts) {
  const left = new Set(ids), out = [];
  for (const [name, all] of parts.groups) if (all.every((id) => left.has(id))) { out.push(name); for (const id of all) left.delete(id); }
  return [...out, ...left];
}
/** The inverse of `unfold`: what is kept in the model. */
export function fold(scenarios, parts = NO_PARTS) {
  return scenarios.map((s) => {
    const { unknown = [], values, ...rest } = s, all = Object.entries(values), names = [...shortNames(all.filter(([k, v]) => isOff(k) && v === true).map(([k]) => offId(k)), parts), ...unknown];
    return { ...rest, values: Object.fromEntries(all.filter(([k]) => !isOff(k))), ...(names.length ? { disabled: names } : {}) };
  });
}
/**
 * The names in `disabled` follow a drawing that changed (scenarios as in the model): a component or a group with another name, and a group that is no more, whose
 * components are then named one by one. A component that enters or leaves a group needs nothing: the name of the group stands for what is in it. null: nothing to change.
 */
export function followNames(scenarios, before, after) {
  if (!scenarios?.some((s) => s.disabled?.length)) return null;
  const a = new Map((before?.components ?? []).map((c) => [c.id, c])), b = new Map((after?.components ?? []).map((c) => [c.id, c])), swap = new Map();
  const gone = [...a.values()].filter((c) => !b.has(c.id)), fresh = [...b.values()].filter((c) => !a.has(c.id));
  if (gone.length === 1 && fresh.length === 1 && gone[0].type === fresh[0].type && gone[0].position?.x === fresh[0].position?.x && gone[0].position?.y === fresh[0].position?.y) swap.set(gone[0].id, [fresh[0].id]);
  const members = (m) => { const g = new Map(); for (const c of m.values()) if (c.group) g.set(c.group, [...(g.get(c.group) ?? []), c.id]); return g; }, ga = members(a), gb = members(b);
  for (const [name, ids] of ga) {
    if (gb.has(name)) continue;
    const kept = ids.filter((id) => b.has(id)), now = new Set(kept.map((id) => b.get(id).group));
    if (!kept.length) continue;   // its components were deleted, and may come back
    const to = [...now][0];
    swap.set(name, now.size === 1 && to && !ga.has(to) ? [to] : kept);
  }
  if (!swap.size || !scenarios.some((s) => s.disabled?.some((n) => swap.has(n)))) return null;
  return scenarios.map((s) => (s.disabled ? { ...s, disabled: [...new Set(s.disabled.flatMap((n) => swap.get(n) ?? [n]))] } : s));
}

/** {parameter: value, '@tStop': seconds, '@off:R3': true | false} of the root model as it is. */
export const snapshot = (model, parts = NO_PARTS) => ({ ...Object.fromEntries(Object.entries(model.parameters ?? {}).map(([k, p]) => [k, p.value])), ...Object.fromEntries(Object.entries(RUN_SETTINGS).map(([k, name]) => [k, model.simulation?.[name]])), ...Object.fromEntries(parts.ids.map((id) => [offKey(id), parts.off.has(id)])) });
/** The same of a scenario: only what it says. */
export const valuesOf = (s) => ({ ...s.values, ...Object.fromEntries(Object.entries(RUN_SETTINGS).filter(([, name]) => s[name] !== undefined).map(([k, name]) => [k, s[name]])) });
const withValues = (s, v) => {
  const rest = { ...s }; for (const name of Object.values(RUN_SETTINGS)) delete rest[name];
  return { ...rest, values: Object.fromEntries(Object.entries(v).filter(([k]) => !(k in RUN_SETTINGS))), ...settingsIn(v) };
};

/** Everything some scenario sets, in the order first seen. */
export const controlled = (scenarios) => [...new Set((scenarios ?? []).flatMap((s) => Object.keys(valuesOf(s))))];
/** Whether the model is as the scenario says. */
export const matches = (s, current) => Object.entries(valuesOf(s)).every(([k, v]) => sameValue(current[k], v));
/** The scenario the model is in: the preferred one when it matches, else the first that does, else null. */
export const activeScenario = (scenarios, current, preferred = null) => (scenarios ?? []).find((s) => s.name === preferred && matches(s, current)) ?? (scenarios ?? []).find((s) => matches(s, current)) ?? null;
/** The value a name had in `base`: a component that was not there yet was not out of the simulation. */
const was = (base, k) => (Object.hasOwn(base, k) ? base[k] : isOff(k) ? false : undefined);
/** Names whose value is not the one of `base`. */
export const changedFrom = (base, current) => (base ? Object.keys(current).filter((k) => was(base, k) !== undefined && !sameValue(was(base, k), current[k])) : []);

/** Scenarios with what is new in `current` said by all: the others keep the value of `base`. */
function widen(scenarios, current, base) {
  const known = new Set(controlled(scenarios)), fresh = changedFrom(base, current).filter((k) => !known.has(k));
  const keys = [...known, ...fresh].filter((k) => Object.hasOwn(current, k));
  return { keys, scenarios: scenarios.map((s) => withValues(s, { ...Object.fromEntries(fresh.map((k) => [k, was(base, k)])), ...valuesOf(s) })) };
}
/**
 * Scenarios as they come from a file, where one may leave out what another sets: that one has the value of the model as it was written. Said by all before any is
 * opened, or the value would depend on the one opened before. A name that is not in the model is left alone.
 */
export function complete(scenarios, written) {
  const keys = controlled(scenarios).filter((k) => Object.hasOwn(written, k) && written[k] !== undefined);
  return (scenarios ?? []).map((s) => { const own = valuesOf(s), left = keys.filter((k) => !Object.hasOwn(own, k)); return left.length ? withValues(s, { ...own, ...pick(written, left) }) : s; });
}
const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]));

/** A name for the text (`sombra_mrac`), not used yet and not a word of the language. */
export function scenarioName(label, used = [], reserved = () => false) {
  const base = String(label).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40).toLowerCase(), first = /^[a-z]/.test(base) ? base : `c_${base}`.replace(/_$/, '');
  let name = first;
  for (let n = 2; used.includes(name) || reserved(name); n++) name = `${first}_${n}`;
  return name;
}
/** The current values as a new scenario, at the end. */
export function addScenario(scenarios, { label, current, base, reserved }) {
  const list = scenarios ?? [], w = widen(list, current, base), name = scenarioName(label, list.map((s) => s.name), reserved);
  return { name, scenarios: [...w.scenarios, withValues({ name, label: String(label).trim() }, pick(current, w.keys))] };
}
/** The current values over the ones of an existing scenario. */
export function updateScenario(scenarios, name, { current, base }) {
  const w = widen(scenarios, current, base);
  return w.scenarios.map((s) => (s.name === name ? withValues(s, pick(current, w.keys)) : s));
}
export const renameScenario = (scenarios, name, label) => scenarios.map((s) => (s.name === name ? { ...s, label: String(label).trim() } : s));
/** Whether the results of the scenario are saved to a file when it runs. */
export const setSave = (scenarios, name, on) => scenarios.map((s) => { if (s.name !== name) return s; const { save, ...rest } = s; void save; return on ? { ...rest, save: true } : rest; });
export const removeScenario = (scenarios, name) => scenarios.filter((s) => s.name !== name);
/** `key` (or each key of a list) stops being set by the scenarios: the value in the model holds for all. */
export const releaseKey = (scenarios, key) => { const keys = new Set([key].flat()); return scenarios.map((s) => withValues(s, Object.fromEntries(Object.entries(valuesOf(s)).filter(([k]) => !keys.has(k))))); };
/** Two scenarios that say the same, or null: the second is no use. */
export const twin = (scenarios, s) => scenarios.find((x) => x.name !== s.name && matches(x, valuesOf(s)) && matches(s, valuesOf(x))) ?? null;
/** What varies, as rows to show: [{keys, name, off}], one for each value; a group whose components always vary together is one row. */
export function rowsOf(scenarios, parts = NO_PARTS) {
  const keys = controlled(scenarios), ids = keys.filter(isOff).map(offId), together = (g) => g.every((id) => ids.includes(id)) && scenarios.every((s) => new Set(g.map((id) => s.values[offKey(id)])).size === 1);
  const groups = [...parts.groups].filter(([, g]) => together(g)), taken = new Set(groups.flatMap(([, g]) => g));
  return [...keys.filter((k) => !isOff(k)).map((k) => ({ keys: [k], name: k, off: false })), ...groups.map(([name, g]) => ({ keys: g.map(offKey), name, off: true })), ...ids.filter((id) => !taken.has(id)).map((id) => ({ keys: [offKey(id)], name: id, off: true }))];
}
