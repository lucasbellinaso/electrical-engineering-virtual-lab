// Model files of the Fast Sim page (no DOM): what Save writes and how Open reads it (docs/FAST-SIM.md, "Arquivos do modelo").
// Saving writes the `.evlm` text (docs/FAST-SIM-TEXT.md) generated from the current model WITH the `wires` section, so reopening the file gives
// back the same diagram (positions, wires, junctions, labels, ids) instead of a new auto-layout. A file that is already `.json` keeps the JSON
// format (saving over it never changes its type). Opening reads `.evlm` (and the legacy `.eevl`) text or the `eevl-fastsim-model` JSON.
import {parseModelText, printModelText, mergeTextIntoModel} from '../../assets/js/fastsim/text-model.js?v=1.1.183';
import {MAX_FILE_BYTES, checkModel, fileStem} from './model-core.js?v=1.1.183';

export const MODEL_EXTENSION = '.evlm';
/** Extensions the page opens, the default (what Save writes) first. */
export const MODEL_EXTENSIONS = Object.freeze(['.evlm', '.json']);
/** File types offered by the save picker: the format of the file first, the other one second (a name ending in .json is saved as JSON). */
export const MODEL_FILE_TYPES = Object.freeze({
  evlm: Object.freeze([{description: 'EEVL model (.evlm)', accept: {'text/plain': ['.evlm']}}, {description: 'JSON', accept: {'application/json': ['.json']}}]),
  json: Object.freeze([{description: 'JSON', accept: {'application/json': ['.json']}}, {description: 'EEVL model (.evlm)', accept: {'text/plain': ['.evlm']}}]),
});
const TEXT_NAME = /\.(evlm|eevl)$/i, JSON_NAME = /\.json$/i;

/** True when `text` (named `name`) is a text model: by extension, or by its first word `model` (after blank and `%` comment lines). */
export const isModelText = (text, name = '') => TEXT_NAME.test(name) || /^(\s|%[^\n]*\n)*model\b/.test(text);
/** Format a file named `name` is saved in: 'json' only for a name ending in .json, else 'evlm'. */
export const saveFormat = (name) => (JSON_NAME.test(String(name ?? '')) ? 'json' : 'evlm');

/**
 * Text of the model file: {name, text, format, mime, extension}. `name` (optional) is the file saved over or the name asked for; without it the
 * name is the model's. `.evlm` always carries the wires section, whatever the "include wires" box of the Text tab says.
 */
export function modelFileText(model, name = null) {
  const format = saveFormat(name), extension = '.' + format;
  const stem = name ? String(name).replace(/\.(json|evlm|eevl)$/i, '') : fileStem(model);
  const text = format === 'json' ? JSON.stringify(model, null, 1) + '\n' : printModelText(model, {wires: true});
  return {name: stem + extension, text, format, extension, mime: format === 'json' ? 'application/json' : 'text/plain'};
}

/**
 * Reads a model file. Returns {ok:true, model, kind:'text'|'json', mode, layout, restored, warnings, layoutWarnings, parsed} or
 * {ok:false, message, errors?, warnings?, parsed?}. `warnings` are those of the text (line/column), `layoutWarnings` those of building the diagram.
 * Text: parse, then merge into no model (`mode` 'generated': the wires section, when present, is the diagram; without it the shared auto-layout
 * draws one) and validate. `restored` is true when nothing had to be placed or routed (the drawing of the file was used as it is).
 */
export function readModelFile(text, name = '', {lang = 'en'} = {}) {
  if (typeof text !== 'string') return {ok: false, message: 'not text'};
  if (text.length > MAX_FILE_BYTES) return {ok: false, message: 'too big', tooBig: true};
  if (isModelText(text, name)) {
    const parsed = parseModelText(text, {lang});
    if (!parsed.ok) return {ok: false, kind: 'text', parsed, errors: parsed.errors, warnings: parsed.warnings, message: parsed.errors[0]?.message ?? 'syntax'};
    const merged = mergeTextIntoModel(null, parsed);
    const r = checkModel(merged.model);
    if (!r.ok) return {ok: false, kind: 'text', parsed, message: r.message, warnings: parsed.warnings, layoutWarnings: merged.warnings};
    const layout = merged.layout ?? {placed: 0, netsRouted: 0, labelsAdded: 0};
    return {ok: true, kind: 'text', model: r.model, mode: merged.mode, layout, restored: merged.mode !== 'netlist' && !layout.placed && !layout.netsRouted && !layout.labelsAdded,
      parsed, warnings: parsed.warnings, layoutWarnings: merged.warnings};
  }
  let data;
  try { data = JSON.parse(text); } catch (e) { return {ok: false, kind: 'json', message: String(e?.message ?? e)}; }
  const r = checkModel(data);
  return r.ok ? {ok: true, kind: 'json', model: r.model, mode: 'json', restored: true, warnings: [], layoutWarnings: []} : {ok: false, kind: 'json', message: r.message};
}
