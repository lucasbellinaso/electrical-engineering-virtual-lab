/**
 * Scenarios of a FastSim model (docs/FAST-SIM.md, "Cenários"): named sets of values of the root parameters, and of the stop time, kept in the
 * model. Pure data: no DOM and no engine. A scenario holds only what varies: when a new one changes a parameter the others did not have, each of
 * the others keeps the value it had until then, so every scenario always says all the `controlled` values and the rest of the model is common.
 *
 *   model.scenarios = [{name: 'sombra', label: 'Sombra', values: {G: 50, ctrl: "'pi'"}, tStop?: 0.2, save?: true}]
 *
 * `save`: the results of the scenario go to a CSV file each time it runs. Values are the ones of the parameters table (`model.parameters[k].value`): a number, true / false, a matrix, or a text with its quotes.
 * `current` and `base` below are what `snapshot(model)` gives; `base` is the model when a scenario was last opened or saved.
 * @module fastsim/scenarios
 */
export const STOP_TIME = '@tStop';   // the stop time among the parameters: not a name a parameter can have
export const MAX_SCENARIOS = 50;

const text = (v) => (Array.isArray(v) ? `[${v.map((r) => (Array.isArray(r) ? r : [r]).join(' ')).join('; ')}]` : String(v).trim());
export const sameValue = (a, b) => a === b || (a !== undefined && b !== undefined && (text(a) === text(b) || (typeof a !== 'boolean' && typeof b !== 'boolean' && text(a) !== '' && text(b) !== '' && Number(text(a)) === Number(text(b)))));
export const valueText = text;

/** {parameter: value, '@tStop': seconds} of the root model as it is. */
export const snapshot = (model) => ({ ...Object.fromEntries(Object.entries(model.parameters ?? {}).map(([k, p]) => [k, p.value])), [STOP_TIME]: model.simulation?.tStop });
/** The same of a scenario: only what it says. */
export const valuesOf = (s) => ({ ...s.values, ...(s.tStop !== undefined ? { [STOP_TIME]: s.tStop } : {}) });
const withValues = (s, v) => { const { [STOP_TIME]: tStop, ...values } = v, { tStop: old, ...rest } = s; void old; return { ...rest, values, ...(tStop !== undefined ? { tStop } : {}) }; };

/** Everything some scenario sets, in the order first seen. */
export const controlled = (scenarios) => [...new Set((scenarios ?? []).flatMap((s) => Object.keys(valuesOf(s))))];
/** Whether the model is as the scenario says. */
export const matches = (s, current) => Object.entries(valuesOf(s)).every(([k, v]) => sameValue(current[k], v));
/** The scenario the model is in: the preferred one when it matches, else the first that does, else null. */
export const activeScenario = (scenarios, current, preferred = null) => (scenarios ?? []).find((s) => s.name === preferred && matches(s, current)) ?? (scenarios ?? []).find((s) => matches(s, current)) ?? null;
/** Names whose value is not the one of `base`. */
export const changedFrom = (base, current) => Object.keys(current).filter((k) => !sameValue(base?.[k], current[k]) && base && k in base);

/** Scenarios with what is new in `current` said by all: the others keep the value of `base`. */
function widen(scenarios, current, base) {
  const known = new Set(controlled(scenarios)), fresh = changedFrom(base, current).filter((k) => !known.has(k));
  const keys = [...known, ...fresh].filter((k) => k in current);
  return { keys, scenarios: scenarios.map((s) => withValues(s, { ...Object.fromEntries(fresh.map((k) => [k, base[k]])), ...valuesOf(s) })) };
}
/**
 * Scenarios as they come from a file, where one may leave out what another sets: that one has the value of the model as it was written. Said by all before any is
 * opened, or the value would depend on the one opened before. A name that is not in the model is left alone.
 */
export function complete(scenarios, written) {
  const keys = controlled(scenarios).filter((k) => written[k] !== undefined);
  return (scenarios ?? []).map((s) => { const own = valuesOf(s), left = keys.filter((k) => !(k in own)); return left.length ? withValues(s, { ...own, ...pick(written, left) }) : s; });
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
/** `key` stops being set by the scenarios: the value in the model holds for all. */
export const releaseKey = (scenarios, key) => scenarios.map((s) => { const { [key]: gone, ...rest } = valuesOf(s); void gone; return withValues(s, rest); });
/** Two scenarios that say the same, or null: the second is no use. */
export const twin = (scenarios, s) => scenarios.find((x) => x.name !== s.name && matches(x, valuesOf(s)) && matches(s, valuesOf(x))) ?? null;
