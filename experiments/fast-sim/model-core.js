// Pure model logic of the FastSim page (no DOM): the `eevl-fastsim-model` JSON of docs/FAST-SIM.md section 3, defaults, validation,
// value parsing (numbers and number[][] matrices) and the payload posted to the simulation Worker.
import { recordingStride } from '../../assets/js/fastsim/sample-rate.js';

export const MODEL_FORMAT = 'eevl-fastsim-model';
export const MODEL_VERSION = 1;
export const MAX_FILE_BYTES = 24 * 1024 * 1024;
export const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const DEFAULT_SIM = Object.freeze({tStop: 0.1, dt: 1e-6, mechDecimation: 10, thermalDecimation: 1000, decimation: 10, recordInterval: 0, maxSwitchIter: 8, cacheLimit: 4096, switchingEvents: false, diodeLocalization: 'fast', autoEventQuant: false, physicalCoupling: 'explicit', autoDecimation: false, steadyStart: false, eventQuant: 1 / 64, integration: 'tustin'});
/** Same nearest-step rule as simulateSteps. Discrete signals have separate clocks. */
export function simulationTimes({dt, tStop, decimation, recordInterval = 0}) {
  const steps = Math.round(tStop / dt);
  const stride = recordInterval > 0 ? recordingStride(recordInterval, dt) : decimation;
  const intervals = Math.floor(steps / stride);
  const times = {steps, stop: steps * dt, last: intervals ? intervals * stride * dt : 0};
  if (recordInterval > 0) times.recordStep = stride * dt;
  return times;
}

/** Simulation settings, their validation limits and whether they must be integers. */
export const SIM_FIELDS = Object.freeze([
  {key: 'tStop', min: 0, int: false}, {key: 'dt', min: 0, int: false},
  {key: 'mechDecimation', min: 1, int: true}, {key: 'thermalDecimation', min: 1, int: true},
  {key: 'recordInterval', min: 0, zero: true}, {key: 'decimation', min: 1, int: true}, {key: 'maxSwitchIter', min: 1, int: true}, {key: 'cacheLimit', min: 1, int: true},
  {key: 'eventQuant', min: 0, max: 1, int: false, advanced: true},   // fraction of dt for the switching-event instants (docs/FAST-SIM.md section 9)
]);
/** Integration rules of the integrator blocks (setting `integration`): value, evaluations of the signal loop per step. */
export const INTEGRATION_CHOICES = Object.freeze(['tustin', 'euler', 'predictive', 'heun', 'rk4', 'rosenbrock']);
/** Boolean simulation switches (checkboxes). */
export const SIM_FLAGS = Object.freeze(['switchingEvents', 'steadyStart', 'autoDecimation']);

export function newModel() {
  return {format: MODEL_FORMAT, version: MODEL_VERSION, name: 'model', title: {}, description: {}, constants: {}, parameters: {}, states: {},
    scripts: {init: '', functions: '', post: ''}, simulation: {...DEFAULT_SIM}, diagram: null, external: {ports: [], symbol: {}}, submodels: {}, probes: []};
}

/** "12", "1e-3", "[1 2; 3 4]", "[1,2,3]" -> number | number[][]; throws RangeError on anything else (no expression evaluation here). */
export function parseValue(text) {
  const s = String(text).trim();
  if (!s) throw new RangeError('empty');
  const scalar = (t) => { const x = t.trim(); if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(x) && !/^[+-]?(Inf|inf|pi)$/.test(x)) throw new RangeError(x); const v = /pi$/.test(x) ? (x[0] === '-' ? -Math.PI : Math.PI) : /nf$/i.test(x) ? (x[0] === '-' ? -Infinity : Infinity) : Number(x); if (Number.isNaN(v)) throw new RangeError(x); return v; };
  if (s[0] !== '[') return scalar(s);
  if (s.at(-1) !== ']') throw new RangeError(s);
  const rows = s.slice(1, -1).split(/;|\n/).map((r) => r.trim()).filter(Boolean).map((r) => r.split(/[\s,]+/).filter(Boolean).map(scalar));
  if (!rows.length || rows.some((r) => r.length !== rows[0].length)) throw new RangeError(s);
  return rows;
}
/** Inverse of parseValue for display in a table cell. */
export function formatValue(v) {
  if (Array.isArray(v)) return '[' + v.map((r) => r.join(' ')).join('; ') + ']';
  return String(v);
}

/** A text in quotes as an .evlm writes it ('srf', a quote doubled), or the words a period takes: kept as they are written. */
const TEXT_VALUE_RE = /^'(?:[^'\n]|'')*'$|^(?:inherit|continuous)$/;
/** Value of a parameter from its cell: true / false, a text in quotes, inherit / continuous, or what parseValue reads; throws RangeError. */
export function parseParam(text) {
  const s = String(text).trim();
  if (s === 'true' || s === 'false') return s === 'true';
  return TEXT_VALUE_RE.test(s) ? s : parseValue(s);
}
/** Whether a parameter can be swept: one number, not a text, a switch or a matrix. */
export const isNumericParam = (p) => { try { return typeof parseParam(formatValue(p?.value)) === 'number'; } catch { return false; } };

/** Validates a parsed model object; returns {ok:true, model} (normalised copy) or {ok:false, message}. */
export function checkModel(data) {
  const fail = (message) => ({ok: false, message});
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return fail('not an object');
  if (data.format !== MODEL_FORMAT) return fail(`format must be "${MODEL_FORMAT}"`);
  if (data.version !== MODEL_VERSION) return fail(`unsupported version ${data.version} (expected ${MODEL_VERSION})`);
  const base = newModel(), isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const m = {...base, ...data, scripts: {...base.scripts, ...(isObj(data.scripts) ? data.scripts : {})}, simulation: {...base.simulation, ...(isObj(data.simulation) ? data.simulation : {})}};
  if ('motorCoupling' in m.simulation && !('physicalCoupling' in data.simulation)) m.simulation.physicalCoupling = m.simulation.motorCoupling;
  delete m.simulation.motorCoupling;
  for (const k of ['constants', 'parameters', 'states', 'title', 'description', 'submodels']) m[k] = isObj(data[k]) ? data[k] : {};
  m.external = isObj(data.external) ? data.external : base.external;
  for (const k of ['init', 'functions', 'post']) if (typeof m.scripts[k] !== 'string') return fail(`scripts.${k} must be text`);
  for (const [name, v] of Object.entries(m.constants)) { if (!NAME_RE.test(name)) return fail(`constant name "${name}"`); try { parseValue(formatValue(v)); } catch { return fail(`constant ${name}`); } }
  for (const [name, p] of Object.entries(m.parameters)) {
    if (!NAME_RE.test(name) || !isObj(p)) return fail(`parameter "${name}"`);
    try { parseParam(formatValue(p.value)); } catch { return fail(`parameter ${name}: value`); }
  }
  for (const [name, e] of Object.entries(m.states)) if (!NAME_RE.test(name) || typeof e !== 'string') return fail(`state "${name}"`);
  for (const f of SIM_FIELDS) {
    const v = m.simulation[f.key];
    if (typeof v !== 'number' || !Number.isFinite(v) || (v < f.min || (v === 0 && !f.zero)) || (f.int && !Number.isInteger(v)) || (f.key === 'tStop' && v <= 0) || (f.max !== undefined && v > f.max)) return fail(`simulation.${f.key}`);
  }
  if (!['off', 'fast', 'precise'].includes(m.simulation.diodeLocalization)) return fail('simulation.diodeLocalization');
  if (!['explicit', 'predictive'].includes(m.simulation.physicalCoupling)) return fail('simulation.physicalCoupling');
  if (typeof m.simulation.autoEventQuant !== 'boolean') return fail('simulation.autoEventQuant');
  for (const k of SIM_FLAGS) if (typeof m.simulation[k] !== 'boolean') return fail(`simulation.${k}`);
  for (const [k, sub] of Object.entries(m.submodels)) if (!NAME_RE.test(k) || !isObj(sub)) return fail(`submodel "${k}"`);
  if (data.probes !== undefined && !Array.isArray(data.probes)) return fail('probes');
  m.probes = Array.isArray(data.probes) ? data.probes : [];
  for (const p of m.probes) if (!isObj(p) || typeof p.net !== 'string' || !p.net || !NAME_RE.test(String(p.name))) return fail(`probe "${p?.name}"`);
  for (const p of m.probes) if (p.vars !== undefined && (!Array.isArray(p.vars) || p.vars.some((v) => typeof v !== 'string'))) return fail(`probe "${p.name}" vars`);   // optional: variables of a pin (assets/js/fastsim/probe-vars.js)
  if (m.diagram !== null && !isObj(m.diagram)) return fail('diagram');
  return {ok: true, model: m};
}

/** `params` of the run message: {name: value} from the parameters table. */
export function runParams(model) {
  return Object.fromEntries(Object.entries(model.parameters).map(([k, p]) => [k, p.value]));
}
/** Message posted to the Worker: {type:'run', model, params}. `normalize(diagram)` maps editor types to the canonical FAST-SIM types. */
export function runMessage(model, diagram, normalize = (d) => d) {
  return {type: 'run', model: {...model, diagram: normalize(diagram)}, params: runParams(model)};
}
/** File name stem of a model: its `name`, reduced to safe characters. */
export const fileStem = (model) => String(model.name || 'model').replace(/[^\p{L}\p{N} ._-]+/gu, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'model';
