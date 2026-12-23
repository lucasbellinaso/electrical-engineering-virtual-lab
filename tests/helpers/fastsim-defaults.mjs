import { DEFAULT_SIM } from '../../assets/js/fastsim/model.js';
import { FASTSIM_MODEL_TYPES } from '../../assets/js/editor/domains/fastsim.js';

/** {simulation: {setting: default}, components: {type: {parameter: default}}}, in the order of the names. */
export function currentDefaults() {
  const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
  return { simulation: sorted(DEFAULT_SIM), components: sorted(Object.fromEntries(Object.entries(FASTSIM_MODEL_TYPES).map(([t, s]) => [t, sorted(Object.fromEntries(Object.entries(s.params ?? {}).map(([k, p]) => [k, p.default])))]))) };
}
