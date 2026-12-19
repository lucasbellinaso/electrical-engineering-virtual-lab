/**
 * Simulate from the .evlm document in memory (docs/evlm/PLANO.md, PR 6c.3; docs/FAST-SIM-TEXT.md, "Simular").
 *
 *   prepareDocumentRun({doc, generated, textDirty, model, lang, create, print, last}) ->
 *     {ok: false, reason: {code, message, line?, col?}, doc, generated}
 *     {ok: true, model, kind, numeric, ir, ids, doc, generated, notes, redraw}
 *   numericUpdate(previous, next, numeric, ids) -> the model of the last run with only the listed numbers taken from `next`
 *
 * The document is the source: the diagram's pending changes are written into it first (evlmSaveText: none when there are none, so an
 * unchanged document keeps its text, its revision and its undo history), and the model that runs is the one its text compiles to (the
 * view, compileEvlm plus the drawing). Simulate is refused, with the reason, when the Text tab holds text that was not applied, when the
 * diagram's changes cannot be written, and when the text has an error or something the Fast Sim does not run yet: an older version of the
 * model never runs in its place.
 *
 * Between two runs, classifyChange decides what the new run needs: the same model ('none') runs the last model again; a change of
 * numbers only ('numeric': a parameter's value, a component's numeric argument, the end time) keeps the last model and takes in just
 * those numbers, so the structure built for the last run is kept (the hook for parametric runs and for an engine that keeps its
 * matrices); anything else ('graphic', 'structural') runs the new model.
 * @module evlm/fastsim-run
 */
import { EvlmEditError } from './edit.js';
import { classifyChange } from './compile-fastsim.js';
import { evlmSaveText, simulateBlock } from './fastsim-sync.js';

const MESSAGES = {
  'pt-BR': {
    dirty: 'O texto da aba Texto tem mudanças que não foram aplicadas: aplique-as ou descarte-as para simular. O modelo anterior não é simulado no lugar delas.',
    notWritten: 'As mudanças do diagrama não puderam ir para o texto, então nada foi simulado: {message}',
  },
  en: {
    dirty: 'The Text tab has changes that were not applied: apply or discard them to simulate. The earlier model is not simulated in their place.',
    notWritten: 'The diagram\'s changes could not go into the text, so nothing was simulated: {message}',
  },
  es: {
    dirty: 'El texto de la pestaña Texto tiene cambios que no se aplicaron: aplíquelos o descártelos para simular. El modelo anterior no se simula en su lugar.',
    notWritten: 'Los cambios del diagrama no pudieron ir al texto, así que no se simuló nada: {message}',
  },
};
const say = (lang, kind, params = {}) => (MESSAGES[lang] ?? MESSAGES.en)[kind].replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** The model of one level of a model (the root or a submodel) by its name in the text. */
const levelOf = (model, key, root) => (key === root ? model : model?.submodels?.[key]);
/** The editor ids of a component of a level by its name in the text (S(2) is drawn as S_2): the inverse of `ids[level]`. */
const editorIds = (ids, name) => {
  const out = Object.entries(ids ?? {}).filter(([, n]) => n === name).map(([id]) => id);
  return out.length ? out : [name];
};
/** Every component object of a level with this editor id (its drawing and, when the model has one, its netlist line). */
const componentsOf = (lvl, id) => [...(lvl?.diagram?.components ?? []), ...(lvl?.netlist?.components ?? [])].filter((c) => c.id === id);

/**
 * The model of the last run with the numbers listed by classifyChange (`numeric`: {model, path, from, to}) taken from `next`, the model
 * the new text compiles to; nothing else of `next` is used, so whatever the last run built stays as it was. `ids` is the view's
 * `ids` (the editor id of each name), `root` the name of the root model. Returns null when a listed number cannot be found in both (the
 * caller then runs `next`).
 */
export function numericUpdate(previous, next, numeric, { ids = {}, root } = {}) {
  const out = structuredClone(previous);
  for (const n of numeric) {
    const a = levelOf(out, n.model, root), b = levelOf(next, n.model, root);
    if (!a || !b) return null;
    const [where, name, arg] = n.path;
    if (where === 'parameters' || where === 'constants') {
      if (!(name in (a[where] ?? {})) || !(name in (b[where] ?? {}))) return null;
      const v = b[where][name];
      if (isObj(a[where][name]) && isObj(v) && 'value' in v) a[where][name].value = structuredClone(v.value);
      else a[where][name] = structuredClone(v);
    } else if (where === 'simulation') {
      if (!isObj(a.simulation) || !isObj(b.simulation) || !(name in b.simulation)) return null;
      a.simulation[name] = b.simulation[name];
    } else if (where === 'components') {
      for (const id of editorIds(ids[n.model], name)) {
        const to = componentsOf(b, id), at = componentsOf(a, id);
        if (!to.length || !at.length || !to[0].params || !(arg in to[0].params)) return null;
        for (const c of at) c.params[arg] = structuredClone(to[0].params[arg]);
      }
    } else return null;
  }
  return out;
}

/**
 * What Simulate runs for a tab whose model is an .evlm document. `model` is the editor's model (buildModel()); `last` the previous
 * run of this document ({ir, model}) or null; `create(text)` and `print(model)` as for evlmSaveText. The document is changed only
 * when the diagram has changes it does not hold yet.
 */
export function prepareDocumentRun({ doc, generated = false, textDirty = false, model, lang = 'pt-BR', create, print, last = null }) {
  const refuse = (reason, d = doc, g = generated) => ({ ok: false, reason, doc: d, generated: g });
  if (textDirty) return refuse({ code: 'dirty', message: say(lang, 'dirty') });
  let saved;
  try { saved = evlmSaveText({ doc, generated, dirtyText: null, model, lang, create, print }); }
  catch (e) {
    if (e instanceof EvlmEditError) return refuse({ code: e.kind, message: say(lang, 'notWritten', { message: e.message }) });
    throw e;
  }
  const d = saved.doc, view = d.view;
  const blocked = simulateBlock(view, { lang });
  if (blocked) return refuse({ code: blocked.code, message: blocked.message, line: blocked.line, col: blocked.col }, d, saved.generated);
  const change = last ? classifyChange(last.ir, view.ir) : { kind: 'structural', numeric: [] };
  let run = view.model;
  if (change.kind === 'none') run = last.model;
  else if (change.kind === 'numeric') run = numericUpdate(last.model, view.model, change.numeric, { ids: view.ids, root: view.root }) ?? view.model;
  return { ok: true, model: run, kind: change.kind, numeric: change.numeric, ir: view.ir, ids: view.ids, doc: d, generated: saved.generated,
    notes: saved.notes ?? [], redraw: !!saved.redraw };
}
