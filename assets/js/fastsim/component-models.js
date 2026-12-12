// FastSim component models kept in the project folder: a JSON file that gives a power semiconductor (diode, IGBT, MOSFET) the values of its level-2
// ("basic") model, so one datasheet can be reused by many blocks. First schema (docs/FAST-SIM.md): the level-2 parameters, with the two
// temperatures, WITHOUT a gate-voltage lookup. Nothing runs here: the file only fills block parameters, the FastSim engine is unchanged.
//
//   {"format": "eevl-fastsim-component", "version": 1, "kind": "igbt", "name": "FF300R12", "description": "optional",
//    "params": {"Vce0": 0.9, "rce": "4e-3", "Vf": 0.9, "rf": "3e-3", "Eon": 3.5e-3, "Eoff": 2.2e-3, "Err": 1.6e-3, "T2": 125, "Vce0_2": 1.0}}
export const FASTSIM_MODEL_FORMAT = 'eevl-fastsim-component';
export const FASTSIM_MODEL_KINDS = Object.freeze(['diode', 'igbt', 'mosfet']);
// never set by a model file: they are the block's identity / wiring, not a datasheet value
const RESERVED = new Set(['level', 'thermal', 'thermalNet']);
const MAX_PARAMS = 64;

/** True when the text looks like a model file of this format (cheap check, no full validation). */
export const looksLikeComponentModel = (text) => typeof text === 'string' && text.length < 262144 && text.includes(FASTSIM_MODEL_FORMAT) && /^\s*\{/.test(text);

/**
 * Parse and validate one model file. `allowedOf(kind)` returns the names of the parameters of that block type (the app passes the FastSim spec).
 * Returns {ok: true, model: {kind, name, description, params: {name: 'text'}}, ignored: [names]} or {ok: false, error}. Values become the
 * strings the block parameters hold (numbers are written in plain JS notation); a value must be a finite number or a non-empty short text.
 */
export function parseComponentModel(text, allowedOf) {
  let j;
  try { j = JSON.parse(text); } catch (e) { return {ok: false, error: `JSON: ${e.message}`}; }
  if (!j || typeof j !== 'object' || j.format !== FASTSIM_MODEL_FORMAT) return {ok: false, error: 'format'};
  if (j.version !== 1) return {ok: false, error: `version ${j.version}`};
  if (!FASTSIM_MODEL_KINDS.includes(j.kind)) return {ok: false, error: `kind ${j.kind}`};
  if (typeof j.name !== 'string' || !/^[\w.+\- ]{1,64}$/.test(j.name)) return {ok: false, error: 'name'};
  if (!j.params || typeof j.params !== 'object' || Array.isArray(j.params)) return {ok: false, error: 'params'};
  const allowed = new Set(allowedOf(j.kind)), params = {}, ignored = [];
  const entries = Object.entries(j.params);
  if (!entries.length || entries.length > MAX_PARAMS) return {ok: false, error: 'params'};
  for (const [k, v] of entries) {
    if (RESERVED.has(k) || !allowed.has(k)) { ignored.push(k); continue; }
    if (typeof v === 'number' && Number.isFinite(v)) params[k] = String(v);
    else if (typeof v === 'string' && v.trim() && v.length <= 80) params[k] = v.trim();
    else return {ok: false, error: `value of ${k}`};
  }
  if (!Object.keys(params).length) return {ok: false, error: 'params'};
  return {ok: true, model: {kind: j.kind, name: j.name, description: typeof j.description === 'string' ? j.description.slice(0, 200) : '', params}, ignored};
}

/**
 * Catalog items of "Buscar na pasta" for FastSim from [{path, text}]: one per valid model file {type: 'fastsim-model', kind, name, path, ports: [],
 * params: {…}, description, ignored}. Files that are not of this format are skipped without a trace; a file of the format that fails the
 * validation is reported in `problems` [{path, error}].
 */
export function componentModelCatalog(files, allowedOf) {
  const items = [], problems = [];
  for (const {path, text} of files ?? []) {
    if (!looksLikeComponentModel(text)) continue;
    const r = parseComponentModel(text, allowedOf);
    if (!r.ok) { problems.push({path, error: r.error}); continue; }
    items.push({type: 'fastsim-model', kind: r.model.kind, name: r.model.name, path, ports: [], params: r.model.params, description: r.model.description, ignored: r.ignored});
  }
  const count = new Map();
  for (const it of items) { const k = `${it.kind}:${it.name.toLowerCase()}`; count.set(k, (count.get(k) ?? 0) + 1); }
  for (const it of items) it.ambiguous = count.get(`${it.kind}:${it.name.toLowerCase()}`) > 1;
  items.sort((a, b) => a.path.localeCompare(b.path) || a.name.localeCompare(b.name));
  return {items, problems};
}
