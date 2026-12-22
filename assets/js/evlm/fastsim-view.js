/**
 * The FastSim editor's view of an .evlm text (docs/evlm/README.md, "Texto e editor"; docs/evlm/PLANO.md, PR 6b.2).
 *
 *   evlmView(text, {lang, values, previous}) -> view
 *
 * The text is the document; the view is only what the editor draws. It is the compiled model (compile-fastsim.js, the same one Simulate
 * runs) with the drawing added from the IR (layout, wires, drawings), and it keeps, for every drawn item,
 * where it was written (`sources`), so the editor can write its changes back to those characters (PR 6b.3). It is never printed back.
 *
 * Revisions: every text the view is asked about is one revision of the document (`revision`, counted from `previous`). The tree, the IR,
 * the diagram and every span in `sources` belong to `drawnRevision`, the last revision that could be read, whose text is `drawnText`. The expanded view has its own
 * count, `viewRevision`, which also moves when only the values change (the view keeps its own copy of them, `values`) (N = 4 to N = 6, another variant): the topology can change with the
 * same text. A graphical edit carries the view revision it was made on and is refused when that is not the current one (spans and
 * instances of an older view point at the wrong things), and while the text has a syntax error the diagram can be zoomed, scrolled and
 * selected but not edited (`editable: false`).
 *
 * Errors come in three levels, and only the first stops the drawing:
 *   - syntax (E113): the view stays the last valid one (`stale: true`), so a half-typed line never erases the diagram;
 *   - meaning (validator errors): the model is still drawn and edited, with the problems listed;
 *   - engine (E116): what the FastSim does not simulate yet (library instances, bus, c_function, blackbox, enable, trigger, phasor ports,
 *     ports with size > 1, system, analysis) is drawn as a placeholder and only blocks Simulate (`canSimulate: false`).
 * @module evlm/fastsim-view
 */
import { compileEvlm } from './compile-fastsim.js';
import { FASTSIM_ENGINE } from './fastsim-engine.js';
import { DRAWING_TYPE, DRAWING_NOTE_TYPE, canvasDrawingDescriptor, canvasNoteDescriptor } from '../editor/drawing.js?v=1.1.183';
import { SEP_REGION_TYPE } from '../editor/regions.js?v=1.1.183';
import { SEP_REGION_PARAMS, regionParamDefaults } from '../editor/region-component.js?v=1.1.183';
import { VISUAL_BLOCK_TYPES } from '../fastsim/visual-blocks.js?v=1.1.183';
import { mergeTextIntoModel } from '../fastsim/text-model.js?v=1.1.183';

/** Pin of a port component by its kind (port_in writes `y` inside the model, port_out reads `u`). */
const PORT_PIN = { e: 'p', m: 'p', th: 'p', in: 'y', out: 'u' };

/** The drawing of one level, from its IR: positions (`layout`), wires, junctions and labels (`wiring`), drawings and notes. */
function addDrawing(m, out, sources, { idOf, portKinds }) {
  if (m.layout) {
    out.layout = {};
    for (const [n, p] of Object.entries(m.layout)) { out.layout[idOf(n)] = { x: p.x ?? 0, y: p.y ?? 0, rotation: p.rot ?? 0, mirror: p.mirror === true }; sources[`layout:${idOf(n)}`] = p.source; }
  }
  if (m.wires) {
    const end = (e) => (!e ? null : e.component !== undefined ? { componentId: idOf(e.component), portId: e.pin } : e.junction !== undefined
      ? (e.junction in portKinds ? { componentId: `PORT_${e.junction}`, portId: PORT_PIN[portKinds[e.junction]] } : { junctionId: e.junction })
      : { point: e.point });
    for (const w of m.wires) sources[`wire:${w.name}`] = w.source;
    out.wiring = {
      labels: m.wires.filter((w) => w.type === 'net_label').map((w) => ({ id: w.name, type: 'label', name: String(w.label), x: w.x ?? 0, y: w.y ?? 0, rotation: w.rot ?? 0, mirror: w.mirror === true })),
      blocks: m.wires.filter((w) => VISUAL_BLOCK_TYPES.includes(w.type)).map(({ name, type, x, y, rot, mirror, source, ...params }) => ({ id: name, type, params, x: x ?? 0, y: y ?? 0, rotation: rot ?? 0, mirror: mirror === true })),
      junctions: m.wires.filter((w) => w.type === 'junction').map((w) => ({ id: w.name, x: w.x ?? 0, y: w.y ?? 0 })),
      wires: m.wires.filter((w) => w.type === 'wire' && w.from && w.to).map((w) => ({ id: w.name, from: end(w.from), to: end(w.to), via: (w.via ?? []).map(([x, y]) => ({ x, y })) })),
    };
  }
  if (m.drawings) {
    out.drawings = m.drawings.map((x) => {
      sources[`drawing:${x.name}`] = x.source;
      if (x.type === 'sep_region') {   // Região SEP: parâmetros iguais aos do componente; os membros voltam do nome no texto ao id do editor
        const params = regionParamDefaults(x.mode);   // o que o texto omite segue o modo
        // bases: os pinos `Comp.pino` (anchor, bases, base_decisions) voltam do nome no texto ao id do editor
        const pinId = (t) => String(t).replace(/^([^.=\s]+)\./, (m, c) => `${idOf(c)}.`);
        for (const [k, v] of Object.entries(x)) if (k in SEP_REGION_PARAMS && k !== 'members') params[k] = k === 'anchor' ? pinId(v) : (k === 'bases' || k === 'base_decisions' || k === 'conversions') ? JSON.stringify((Array.isArray(v) ? v : [v]).map(pinId)) : v;
        if (x.members !== undefined) params.members = JSON.stringify((Array.isArray(x.members) ? x.members : [x.members]).map((n) => idOf(String(n))));
        return { id: x.name, type: SEP_REGION_TYPE, domainId: 'fastsim', position: { x: x.x ?? 0, y: x.y ?? 0 }, rotation: 0, mirror: false, params };
      }
      const note = x.type === 'note', spec = (note ? canvasNoteDescriptor : canvasDrawingDescriptor).params;
      const params = Object.fromEntries(Object.entries(spec).map(([k, s]) => [k, s.default]));
      if (!note) params.kind = x.type;
      for (const [k, v] of Object.entries(x)) {
        if (['name', 'type', 'x', 'y', 'rot', 'mirror', 'source'].includes(k) || !(k in spec)) continue;
        params[k] = k === 'points' && Array.isArray(v) ? JSON.stringify(v.map(([px, py]) => ({ x: px, y: py }))) : Array.isArray(v) ? v.join('\n') : v;
      }
      return { id: x.name, type: note ? DRAWING_NOTE_TYPE : DRAWING_TYPE, domainId: 'fastsim', position: { x: x.x ?? 0, y: x.y ?? 0 }, rotation: x.rot ?? 0, mirror: x.mirror === true, params };
    });
  }
}

/**
 * The editor's view of an .evlm text: `{text, stale, ok, ir, model, sources, problems: {syntax, validation, engine}, canSimulate, mode}`.
 * `model` is the FastSim model with its diagram (drawn from the stored `layout` and `wires`, or by the auto-layout); `sources[model][id]`
 * is where each component, port, layout line, wire (`wire:<name>`) and drawing (`drawing:<name>`) was written. With a syntax error the
 * view is `previous`, marked stale, with the new syntax problems; with no previous view, `model` is null.
 */
/** Throws when a graphical edit was made on another revision than the view's, or while the text cannot be read. */
export function checkRevision(view, viewRevision) {
  if (!view?.editable) throw new Error('evlm: the text has a syntax error; fix it before editing the diagram');
  if (viewRevision !== view.viewRevision || view.drawnRevision !== view.revision) throw new Error(`evlm: edit made on view revision ${viewRevision}, the view is at revision ${view.viewRevision}`);
}
const sameValues = (a, b) => JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});
/** A copy of the values of the run that the caller cannot change afterwards (vectors and matrices included). */
export const snapshotValues = (v) => (v === undefined || v === null ? v : Object.freeze(structuredClone(v)));

export function evlmView(text, { lang = 'pt-BR', values, previous = null, revision, merge = true } = {}) {
  values = snapshotValues(values);
  const rev = revision ?? (previous ? (previous.text === text ? previous.revision : previous.revision + 1) : 1);
  const viewRev = previous ? (previous.text === text && sameValues(previous.values, values) ? previous.viewRevision : previous.viewRevision + 1) : 1;
  const x = compileEvlm(text, { lang, values, engine: FASTSIM_ENGINE });
  if (!x.ir) {
    const empty = { syntax: [], validation: [], engine: [] };
    return { ...(previous ?? { ir: null, model: null, sources: {}, ids: {}, mode: null, drawnRevision: null }), text, values, revision: rev, viewRevision: viewRev, drawnText: previous?.drawnText ?? null, stale: true, editable: false, ok: false,
      problems: { ...(previous?.problems ?? empty), syntax: x.problems.syntax }, canSimulate: false };
  }
  const { sources, ids } = x;
  for (const [k, lvl] of Object.entries(x.levels)) addDrawing(x.ir.models[k], lvl.model, sources[k], lvl);
  const root = { model: x.model };
  const parsed = { ok: true, model: root.model, errors: [], warnings: [] };
  const merged = merge ? mergeTextIntoModel(previous?.model ?? null, parsed) : { model: root.model, mode: 'netlist', layout: null };
  return {
    text, values, revision: rev, viewRevision: viewRev, drawnRevision: rev, drawnText: text, stale: false, editable: true, ok: x.ok, ir: x.ir, model: merged.model, mode: merged.mode, layout: merged.layout, root: x.ir.root, sources, ids,
    placeholders: x.placeholders, problems: x.problems, canSimulate: x.canSimulate,
  };
}

/**
 * The FastSim model of an .evlm text in netlist form, with its `layout`, `wiring` and `drawings` (the form mergeTextIntoModel draws):
 * `{ok, model, errors, warnings}`. What the FastSim does not run yet (E116) is an error here, with its line, so a caller that simulates
 * the text never drops a line silently. The editor uses evlmView; this is for code that only reads or runs a text (tests, the examples).
 */
export function parseEvlmModel(text, { lang = 'pt-BR', values } = {}) {
  const v = evlmView(String(text), { lang, values, merge: false });
  const p = v.problems, errors = [...p.syntax, ...p.validation.filter((i) => i.severity === 'error'), ...p.engine];
  return { ok: !!v.model && !errors.length, model: v.model, errors, warnings: p.validation.filter((i) => i.severity !== 'error') };
}
