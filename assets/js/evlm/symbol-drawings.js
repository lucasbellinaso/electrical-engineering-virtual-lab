/**
 * The drawings of an .evlm as editor objects, and the symbol of a block from its `external` section (docs/evlm/README.md). Pure data: numbers, colours
 * from the closed list of the Canvas drawings (editor/drawing.js) and raster images; nothing here is markup.
 *
 *   drawingComponent(line)  -> the drawing or note of one line of the IR (`drawings` and `external` share the form)
 *   symbolFromExternal(ext) -> {symbol: {label?, width?, height?, drawings?}, lost: [names]}   `lost`: what cannot be drawn, by its name in the text
 * In a symbol, a drawing without `color` or `strokeWidth` has none in `params`: it is drawn with the ink and the line of the symbol, in both themes.
 * @module evlm/symbol-drawings
 */
import { DRAWING_TYPE, DRAWING_NOTE_TYPE, canvasDrawingDescriptor, canvasNoteDescriptor } from '../editor/drawing.js?v=1.1.183';

export const MAX_SYMBOL_DRAWINGS = 200;
/** Limits of `box(width=, height=)`, in px of the diagram. */
export const SYMBOL_SIZE = Object.freeze({ min: 20, max: 1000 });
const specOf = (type) => (type === 'note' ? canvasNoteDescriptor : canvasDrawingDescriptor).params;

export function drawingComponent(x) {
  const note = x.type === 'note', spec = specOf(x.type);
  const params = Object.fromEntries(Object.entries(spec).map(([k, s]) => [k, s.default]));
  if (!note) params.kind = x.type;
  for (const [k, v] of Object.entries(x)) {
    if (['name', 'type', 'x', 'y', 'rot', 'mirror', 'source'].includes(k) || !(k in spec)) continue;
    params[k] = k === 'points' && Array.isArray(v) ? JSON.stringify((v.some(Array.isArray) ? v : [v]).map(([px, py]) => ({ x: px, y: py }))) : Array.isArray(v) ? v.join('\n') : v;
  }
  return { id: x.name, type: note ? DRAWING_NOTE_TYPE : DRAWING_TYPE, domainId: 'fastsim', position: { x: x.x ?? 0, y: x.y ?? 0 }, rotation: x.rot ?? 0, mirror: x.mirror === true, params };
}

/** Is a parameter one the Canvas accepts? The same descriptor checks a drawing of the diagram. */
function valid(spec, v) {
  if (spec.type === 'number') return Number.isFinite(v) && v >= (spec.min ?? -Infinity) && v <= (spec.max ?? Infinity);
  if (spec.type === 'boolean') return typeof v === 'boolean';
  if (spec.type === 'enum') return spec.options.includes(v);
  return typeof v === 'string' && (spec.validate ? spec.validate(v) : true);
}
export function symbolFromExternal(ext) {
  const symbol = {}, lost = [], drawings = [];
  for (const e of ext ?? []) {
    if (e.type === 'pin' || e.type === 'sep_profile') continue;   // o perfil SEP não é desenho
    if (e.type === 'box') {
      if (e.name !== 'symbol') { lost.push(e.name); continue; }
      if (typeof e.label === 'string') symbol.label = e.label;
      for (const k of ['width', 'height']) if (e[k] !== undefined) { if (Number.isFinite(e[k]) && e[k] >= SYMBOL_SIZE.min && e[k] <= SYMBOL_SIZE.max) symbol[k] = e[k]; else lost.push(k); }
      continue;
    }
    const c = drawingComponent(e), spec = specOf(e.type);
    if (e.color === undefined && e.type !== 'note') delete c.params.color;
    if (e.strokeWidth === undefined) delete c.params.strokeWidth;
    const ok = drawings.length < MAX_SYMBOL_DRAWINGS && [0, 90, 180, 270].includes(c.rotation) && Number.isFinite(c.position.x) && Number.isFinite(c.position.y)
      && Object.entries(c.params).every(([k, v]) => valid(spec[k], v)) && (e.type !== 'image' || c.params.src !== '');
    if (ok) drawings.push(c); else lost.push(e.name);
  }
  if (drawings.length) symbol.drawings = drawings;
  return { symbol, lost };
}
