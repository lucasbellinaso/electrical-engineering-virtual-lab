/**
 * The drawings of an .evlm as editor objects, and the symbol of a block from its `external` section (docs/evlm/README.md). Pure data: numbers, colours
 * from the closed list of the Canvas drawings (editor/drawing.js) and raster images; nothing here is markup.
 *
 *   drawingComponent(line)  -> the drawing or note of one line of the IR (`drawings` and `external` share the form)
 *   symbolFromExternal(ext) -> {symbol: {label?, width?, height?, drawings?}, pins: {name: at}, lost: [names]}   `lost`: what cannot be drawn, by its name
 *                              in the text; `pins`: the place written for a pin (`y=` on the left or right, `x=` on the top or bottom), when it is a good one:
 *                              on the grid of 10 px, and at least 20 px from the one written before it on the same side
 * In a symbol, a drawing without `color` or `strokeWidth` has none in `params`: it is drawn with the ink and the line of the symbol, in both themes.
 * Colours by role follow the theme: `color='ink'` (the default), `'muted'` or `'accent'` (`tone` of the drawing) and `fill='fill'` (`fillTone`: a light fill of the
 * colour of its line). `when=` (an expression of the parameters, `when`) shows the drawing only for the instances whose values make it true.
 * `glyph('igbt', x=, y=, rot=, mirror=)`: the symbol of a component of the catalog, as the Canvas draws it, without its pins (`{type: 'glyph', glyph, position, ...}`).
 * Its corner (`x`, `y`) is inside the block (the size written in `box`); the drawing, of the component's own size, may pass the edge.
 * A note's text may show the value an instance gives a parameter: `{fsw}`.
 * `icon = box(width=, height=)`: the frame of the palette's icon, for when the symbol made small is not legible; a drawing with `view='icon'` belongs to it
 * (`symbol.icon = {width, height}`; the drawing keeps `view`), and the Canvas does not draw it. Without `icon`, the icon is the symbol made small.
 * @module evlm/symbol-drawings
 */
import { DRAWING_TYPE, DRAWING_NOTE_TYPE, canvasDrawingDescriptor, canvasNoteDescriptor } from '../editor/drawing.js?v=1.1.183';
import { component } from './catalog.js';

export const MAX_SYMBOL_DRAWINGS = 200;
/** Limits of `box(width=, height=)`, in px of the diagram. */
export const SYMBOL_SIZE = Object.freeze({ min: 20, max: 1000 });
/** Colours of a symbol by role (they follow the theme); `ink` is the one a drawing has when it sets none. */
export const SYMBOL_TONES = Object.freeze(['ink', 'muted', 'accent']);
/** The views a drawing may belong to besides the symbol (`view=`): the palette's icon. ('single', the one-line frame, is for later.) */
export const SYMBOL_VIEWS = Object.freeze(['icon']);
/** Types that are not a symbol to draw inside another: texts, drawings, regions and net labels. */
const NOT_GLYPHS = new Set(['note', 'drawing', 'sep_region', 'label', 'net_label']);
/** A pin's place along its side: on the grid of 10 px, from 10 px of the corner on; null when it is not one. */
export const pinPlace = (v) => (Number.isFinite(v) && v >= 10 && v <= SYMBOL_SIZE.max && Number.isInteger(v / 10) ? v : null);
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
  const symbol = {}, lost = [], drawings = [], pins = {}, sides = {};
  // the frame a glyph's corner must be inside: the one of its view (`symbol = box(...)`, or `icon = box(...)` for `view='icon'`), as written, wherever the
  // line is (more room only when it is not written)
  const boxOf = (name) => (ext ?? []).find((e) => e.type === 'box' && e.name === name);
  const side = (view, k) => { const box = boxOf(view === 'icon' ? 'icon' : 'symbol'); return Number.isFinite(box?.[k]) && box[k] >= SYMBOL_SIZE.min && box[k] <= SYMBOL_SIZE.max ? box[k] : SYMBOL_SIZE.max; };
  for (const e of ext ?? []) {
    if (e.type === 'pin') {
      const side = e.side ?? 'left', vertical = side === 'left' || side === 'right', at = vertical ? e.y : e.x, other = vertical ? e.x : e.y, axis = vertical ? 'y' : 'x';
      // in the order of the text: a place closer than 20 px to one already taken on the same side (the room of the automatic pins) goes back to the order
      const near = Object.entries(pins).some(([n, a]) => sides[n] === side && Math.abs(a - at) < 20);
      if (at !== undefined) { if (pinPlace(at) !== null && !near) { pins[e.name] = at; sides[e.name] = side; } else lost.push(`${e.name}.${axis}`); }
      if (other !== undefined && !Number.isFinite(other)) lost.push(`${e.name}.${vertical ? 'x' : 'y'}`);
      continue;
    }
    if (e.type === 'sep_profile') continue;   // o perfil SEP não é desenho
    if (e.view !== undefined && !SYMBOL_VIEWS.includes(e.view)) { lost.push(e.name); continue; }   // a view this EEVL does not draw (a glyph too)
    if (e.type === 'glyph') {
      const rot = e.rot ?? 0, ok = drawings.length < MAX_SYMBOL_DRAWINGS && typeof e.glyph === 'string' && component(e.glyph) && !NOT_GLYPHS.has(e.glyph)
        && [0, 90, 180, 270].includes(rot) && [[e.x ?? 0, side(e.view, 'width')], [e.y ?? 0, side(e.view, 'height')]].every(([v, most]) => Number.isFinite(v) && v >= 0 && v <= most)
        && (e.mirror === undefined || typeof e.mirror === 'boolean') && (e.color === undefined || SYMBOL_TONES.includes(e.color) || /^#[0-9a-f]{6}$/i.test(e.color));
      if (!ok) { lost.push(e.name); continue; }
      drawings.push({ id: e.name, type: 'glyph', glyph: e.glyph, domainId: 'fastsim', position: { x: e.x ?? 0, y: e.y ?? 0 }, rotation: rot, mirror: e.mirror === true, params: {},
        ...(SYMBOL_TONES.includes(e.color) && e.color !== 'ink' ? { tone: e.color } : /^#/.test(e.color ?? '') ? { color: e.color } : {}), ...(typeof e.when === 'string' && e.when.trim() ? { when: e.when } : {}), ...(e.view ? { view: e.view } : {}) });
      continue;
    }
    if (e.type === 'box' && e.name === 'icon') {
      const icon = {};
      for (const k of ['width', 'height']) if (Number.isFinite(e[k]) && e[k] >= SYMBOL_SIZE.min && e[k] <= SYMBOL_SIZE.max) icon[k] = e[k]; else lost.push(`icon.${k}`);
      if (icon.width && icon.height) symbol.icon = icon;
      continue;
    }
    if (e.type === 'box') {
      if (e.name !== 'symbol') { lost.push(e.name); continue; }
      if (typeof e.label === 'string') symbol.label = e.label;
      for (const k of ['width', 'height']) if (e[k] !== undefined) { if (Number.isFinite(e[k]) && e[k] >= SYMBOL_SIZE.min && e[k] <= SYMBOL_SIZE.max) symbol[k] = e[k]; else lost.push(k); }
      continue;
    }
    const { when, view, ...plain } = e, tone = SYMBOL_TONES.includes(e.color) ? e.color : null, fillTone = e.fill === 'fill' && e.type !== 'note';
    if (tone) delete plain.color;
    if (fillTone) delete plain.fill;
    const c = drawingComponent(plain), spec = specOf(e.type);
    if (plain.color === undefined && e.type !== 'note') delete c.params.color;
    if (tone && e.type === 'note') c.params.color = 'currentColor';
    if (tone && tone !== 'ink') c.tone = tone;
    if (fillTone) c.fillTone = true;
    if (typeof when === 'string' && when.trim()) c.when = when;
    if (view) c.view = view;
    if (e.strokeWidth === undefined) delete c.params.strokeWidth;
    const ok = drawings.length < MAX_SYMBOL_DRAWINGS && [0, 90, 180, 270].includes(c.rotation) && Number.isFinite(c.position.x) && Number.isFinite(c.position.y)
      && Object.entries(c.params).every(([k, v]) => valid(spec[k], v)) && (e.type !== 'image' || c.params.src !== '');
    if (ok) drawings.push(c); else lost.push(e.name);
  }
  if (drawings.length) symbol.drawings = drawings;
  return { symbol, pins, lost };
}
