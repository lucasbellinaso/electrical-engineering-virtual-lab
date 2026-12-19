/**
 * The Fast Sim editor's changes written back into the .evlm text (docs/evlm/README.md, "Texto e editor"; docs/evlm/PLANO.md, PR 6b.4).
 *
 *   diagramSteps(view, edited, {lang}) -> {steps, refused}
 *   applyDiagram(doc, edited, viewRevision) -> the result of doc.transaction, or throws EvlmEditError with the reasons
 *
 * `edited` is the model the editor holds now (buildModel() of the page), `view` the view it was drawn from. Every difference becomes an
 * edit of the document (edit.js), on the exact characters of its line: a component moved, rotated or mirrored (its layout line), an
 * argument changed in the inspector (its line, or the line of the for for an instance of an array), a stored wire moved, added or removed
 * without changing the connections. A difference the text cannot hold faithfully is refused with the reason, and nothing is written:
 * adding, removing or reconnecting components in the diagram (the netlist is edited in the text for now), the code and the pin lists of
 * a programmable block, drawings and notes, junctions and labels, and the ground symbols the automatic layout draws. The text is never
 * rebuilt from the model.
 * @module evlm/fastsim-sync
 */
import { EvlmEditError } from './edit.js';
import { toNetlist } from '../fastsim/model.js';
import { STRING_PARAMS, createFastsimRegistry, subKeyOf } from '../fastsim/submodel.js';
import { sameTopology } from '../fastsim/text-model.js?v=1.1.183';
import { isDrawingType } from '../editor/drawing.js?v=1.1.183';
import { FASTSIM_MODEL_TYPES } from '../editor/domains/fastsim.js?v=1.1.183';

/** Parameters the view derives from the text (pin lists, code, function name): changed only in the text. */
const DERIVED = new Set(['nin', 'nout', 'inNames', 'outNames', 'fn', 'cSource', 'cWasm', 'cStamp']);
const MESSAGES = {
  'pt-BR': {
    add: '{id}: componentes novos ainda são acrescentados no texto (aba Texto), na seção netlist.',
    remove: '{id}: para tirar um componente, apague a linha dele no texto (aba Texto).',
    type: '{id}: o tipo de um componente é mudado no texto.',
    rewire: 'As ligações mudaram no diagrama: no .evlm elas vêm das redes da netlist; ligue ou desligue pinos no texto (aba Texto).',
    derived: '{id}: {name} vem das listas inputs/outputs ou do código no texto; edite lá.',
    auto: '{id}: este símbolo é desenhado pelo posicionamento automático e não está no texto.',
    drawing: '{id}: desenhos e notas ainda são editados no texto.',
    junction: 'Junções e rótulos de rede ainda são editados no texto.',
    level: 'O submodelo {key} não está no texto: as mudanças dentro dele não podem ser escritas.',
    unwritable: '{what}: {message}',
  },
  en: {
    add: '{id}: new components are still added in the text (Text tab), in the netlist section.',
    remove: '{id}: to take a component out, delete its line in the text (Text tab).',
    type: '{id}: the type of a component is changed in the text.',
    rewire: 'The connections changed in the diagram: in .evlm they come from the nets of the netlist; connect or disconnect pins in the text (Text tab).',
    derived: '{id}: {name} comes from the inputs/outputs lists or from the code in the text; edit it there.',
    auto: '{id}: this symbol is drawn by the automatic layout and is not in the text.',
    drawing: '{id}: drawings and notes are still edited in the text.',
    junction: 'Junctions and net labels are still edited in the text.',
    level: 'Submodel {key} is not in the text: changes inside it cannot be written.',
    unwritable: '{what}: {message}',
  },
  es: {
    add: '{id}: los componentes nuevos todavía se agregan en el texto (pestaña Texto), en la sección netlist.',
    remove: '{id}: para quitar un componente, borre su línea en el texto (pestaña Texto).',
    type: '{id}: el tipo de un componente se cambia en el texto.',
    rewire: 'Las conexiones cambiaron en el diagrama: en .evlm vienen de las redes de la netlist; conecte o desconecte pines en el texto (pestaña Texto).',
    derived: '{id}: {name} viene de las listas inputs/outputs o del código en el texto; edítelo allí.',
    auto: '{id}: este símbolo lo dibuja el posicionamiento automático y no está en el texto.',
    drawing: '{id}: los dibujos y notas todavía se editan en el texto.',
    junction: 'Las uniones y etiquetas de red todavía se editan en el texto.',
    level: 'El submodelo {key} no está en el texto: los cambios dentro de él no se pueden escribir.',
    unwritable: '{what}: {message}',
  },
};
const say = (lang, kind, params = {}) => (MESSAGES[lang] ?? MESSAGES.en)[kind].replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const pos = (c) => ({ x: c.position?.x ?? 0, y: c.position?.y ?? 0, rotation: c.rotation ?? 0, mirror: !!c.mirror });
/** A parameter value of the editor as .evlm text: words of a choice are quoted, numbers and expressions are written as they are. */
function valueText(spec, name, value, was) {
  if (typeof value === 'boolean') return String(value);
  if (typeof value === 'number') return value === Infinity ? 'inf' : value === -Infinity ? '-inf' : String(value);
  if (name === 'Ts' && String(value) === '-1') return 'inherit';
  const s = String(value);
  if (spec?.type === 'enum' || STRING_PARAMS.has(name) || /^'.*'$/s.test(was ?? '')) return `'${s.replace(/'/g, "''")}'`;
  return s;
}
/** The level `key` of a model: its diagram and the library of submodels its netlist is read with. */
function level(model, key, root) {
  const m = key === root ? model : model.submodels?.[key];
  return m ? { model: m, diagram: m.diagram, reg: createFastsimRegistry({ ...(model.submodels ?? {}) }) } : null;
}
/** The text's name of one end of a wire of the editor ({componentId, portId} | {junctionId} | {point}), for addWire and setWire. */
function endOf(e, ids) {
  if (e?.point) return { point: e.point };
  if (e?.junctionId !== undefined) return { junction: e.junctionId };
  if (String(e?.componentId).startsWith('PORT_')) return { port: e.componentId.slice(5) };
  return { component: ids[e?.componentId] ?? e?.componentId, pin: e?.portId };
}
const wireKey = (w) => JSON.stringify([w.from, w.to, (w.vertices ?? []).map((p) => [p.x, p.y])]);

/** Steps that write the editor's changes of one level into the text, and the reasons for what cannot be written. */
function levelSteps(view, key, base, ed, lang, steps, refused) {
  const sources = view.sources[key] ?? {}, ids = view.ids[key] ?? {}, irModel = view.ir?.models?.[key];
  const named = (id) => sources[id] !== undefined;
  const bc = new Map((base.diagram?.components ?? []).map((c) => [c.id, c])), ec = new Map((ed.diagram?.components ?? []).map((c) => [c.id, c]));
  for (const [id, c] of ec) {
    const b = bc.get(id);
    if (isDrawingType(c.type)) { if (!b || !same(pos(b), pos(c)) || !same(b.params, c.params)) refused.push(say(lang, 'drawing', { id })); continue; }
    if (!b) { refused.push(say(lang, 'add', { id })); continue; }
    if (b.type !== c.type) { refused.push(say(lang, 'type', { id })); continue; }
    const moved = !same(pos(b), pos(c)), changed = Object.keys({ ...b.params, ...c.params }).filter((k) => !same(b.params?.[k], c.params?.[k]));
    if (!moved && !changed.length) continue;
    if (!named(id)) { refused.push(say(lang, 'auto', { id })); continue; }
    if (moved) steps.push(['move', { id, model: key, ...pos(c) }]);
    const desc = FASTSIM_MODEL_TYPES[c.type] ?? null, irc = irModel?.components.find((x) => x.name === (ids[id] ?? id));
    for (const k of changed) {
      if (id.startsWith('PORT_') || DERIVED.has(k) || (desc && !desc.params?.[k] && subKeyOf(c.type) === null)) { refused.push(say(lang, 'derived', { id, name: k })); continue; }
      steps.push(['setParam', { id, model: key, name: k, value: valueText(desc?.params?.[k], k, c.params[k], irc?.params?.[k]?.expr) }]);
    }
  }
  for (const id of bc.keys()) if (!ec.has(id)) refused.push(say(lang, isDrawingType(bc.get(id).type) ? 'drawing' : 'remove', { id }));
  if (refused.length) return;
  // a component placed by hand among others the automatic layout places would move them all when the text is read again: the first move
  // of a level fixes every component of it where the editor shows it (new layout lines; the lines already written stay as they are)
  if (steps.some(([op, a]) => op === 'move' && a.model === key)) {
    const placed = new Set(steps.filter(([op, a]) => op === 'move' && a.model === key).map(([, a]) => a.id));
    for (const [id, c] of ec) if (named(id) && !sources[`layout:${id}`] && !placed.has(id) && !isDrawingType(c.type)) steps.push(['move', { id, model: key, ...pos(c) }]);
  }
  // connections: the nets of the netlist must stay the same; only the drawing of the wires may change
  let topo = true;
  try { topo = sameTopology(toNetlist({ ...base.model, diagram: base.diagram, netlist: undefined }, base.reg), toNetlist({ ...ed.model, diagram: ed.diagram, netlist: undefined }, ed.reg)); }
  catch { topo = false; }
  if (!topo) { refused.push(say(lang, 'rewire')); return; }
  const stored = Object.keys(sources).some((k) => k.startsWith('wire:'));
  if (!stored) return;   // the text has no wires: they are drawn again by the automatic layout
  if (!same((base.diagram.junctions ?? []).map((j) => [j.id, j.position]), (ed.diagram.junctions ?? []).map((j) => [j.id, j.position]))) { refused.push(say(lang, 'junction')); return; }
  const bw = new Map((base.diagram.wires ?? []).map((w) => [w.id, w])), ew = new Map((ed.diagram.wires ?? []).map((w) => [w.id, w]));
  const call = (w) => ({ from: endOf(w.from, ids), to: endOf(w.to, ids), via: (w.vertices ?? []).map((p) => ({ x: p.x, y: p.y })) });
  for (const [id, w] of bw) {
    const e = ew.get(id);
    if (e && wireKey(e) === wireKey(w)) continue;
    if (!sources[`wire:${id}`]) { refused.push(say(lang, 'junction')); return; }
    steps.push(e ? ['setWire', { model: key, name: id, ...call(e) }] : ['removeWire', { model: key, name: id }]);
  }
  for (const [id, w] of ew) if (!bw.has(id)) steps.push(['addWire', { model: key, ...call(w) }]);
}

/** The edits that write the editor's model `edited` into the text of `view`, and the reasons for what cannot be written (nothing then). */
export function diagramSteps(view, edited, { lang = 'pt-BR' } = {}) {
  const steps = [], refused = [];
  if (!view?.model) return { steps, refused };
  const keys = [view.root, ...Object.keys({ ...(view.model.submodels ?? {}), ...(edited.submodels ?? {}) })];
  for (const key of new Set(keys)) {
    const base = level(view.model, key, view.root), ed = level(edited, key, view.root);
    if (!base || !ed) { if (base?.diagram || ed?.diagram) refused.push(say(lang, 'level', { key })); continue; }
    if (same(base.diagram, ed.diagram)) continue;
    if (!view.sources[key]) { refused.push(say(lang, 'level', { key })); continue; }
    levelSteps(view, key, base, ed, lang, steps, refused);
  }
  return refused.length ? { steps: [], refused } : { steps, refused };
}

/** Writes the editor's changes into the document as one transaction (one step of undo), or refuses all of them with the reasons. */
export function applyDiagram(doc, edited, viewRevision, { lang = 'pt-BR' } = {}) {
  const { steps, refused } = diagramSteps(doc.view, edited, { lang });
  if (refused.length) throw new EvlmEditError('diagram', refused.join('\n'));
  if (!steps.length) return { view: doc.view, steps };
  try { return { ...doc.transaction(steps, viewRevision), steps }; }
  catch (e) {
    if (e instanceof EvlmEditError) throw e;
    throw new EvlmEditError('diagram', say(lang, 'unwritable', { what: steps.map(([op, a]) => a.id ?? a.name ?? op).join(', '), message: e.message }));
  }
}
