/**
 * The symbol of a block as something the Canvas can edit (docs/FAST-SIM.md, "Símbolo no Canvas"). Pure functions, no DOM.
 *
 * In the symbol view the Canvas holds an ordinary document whose components are the drawings and texts of `external.symbol.drawings`, and whose
 * `meta.symbol` holds the rest of `external`: {ports: [{id, side, order}], label?, width?, height?, names: {editor id: name in the text}}. Being part of
 * the document's state, the frame, the pins and the title are undone and redone like the drawings.
 *
 *   symbolDocument(external, empty, prefixes) -> state        the document state to show (`empty`: emptyState of the domain)
 *   externalFromState(state, previous, portNames) -> external what the document says now; a part nobody changed is the one of `previous`
 *   withFrame(state, patch) -> state                          another size, title or pins
 *   movePin(ports, id, side, at, written) -> ports            pin `id` on `side`, near the position `at` (px along it); the others keep a place `written` for them
 *   allowedInSymbol(component)                                only drawings and texts
 *   symbolRefusal(next, now) -> text key | null               why a change of the document is refused in the symbol view
 * @module evlm/symbol-edit
 */
import { DRAWING_TYPE, DRAWING_NOTE_TYPE } from '../editor/drawing.js?v=1.1.183';
import { MAX_SYMBOL_DRAWINGS, SYMBOL_SIZE } from './symbol-drawings.js';

/** What a drawing of a symbol has when its text sets nothing: the ink of the theme and the line of the symbols. `currentColor` is never written. */
export const SYMBOL_STYLE = Object.freeze({ color: 'currentColor', strokeWidth: 1.5 });
export const SYMBOL_TEXT_SIZE = 11;
export const allowedInSymbol = (c) => c?.type === DRAWING_TYPE || c?.type === DRAWING_NOTE_TYPE;

/**
 * The size a frame needs for the glyphs' corners (their place is written from the corner of the block): `patch` ({width?, height?}, `undefined` = automatic)
 * with a width or height that leaves a corner outside raised to it, in steps of 20 px; erasing a size with a glyph past the automatic one keeps the room.
 * `drawings`: the symbol's, as written. The pins may still ask for more (deriveSubSpec).
 */
export function glyphRoom(patch, drawings = []) {
  const corner = (axis) => Math.max(0, ...drawings.filter((d) => d.type === 'glyph' && !d.view).map((d) => d.position?.[axis] ?? 0));
  const out = { ...patch };
  for (const [k, axis] of [['width', 'x'], ['height', 'y']]) {
    if (!(k in patch)) continue;
    const need = corner(axis) ? 20 * Math.ceil(corner(axis) / 20) : 0;
    if (need && (patch[k] === undefined || patch[k] < need)) out[k] = need;
  }
  return out;
}

/** What the Canvas of the symbol does not edit: a glyph, and a drawing of another view (the icon). */
export const keptAside = (d) => d.type === 'glyph' || !!d.view;
/** Why the symbol cannot become `state`: 'sym.onlyDrawings', 'sym.full' (more than MAX_SYMBOL_DRAWINGS), or null. One that already passes a limit can still get smaller. */
export function symbolRefusal(state, now = null) {
  if (!state.components.every(allowedInSymbol)) return 'sym.onlyDrawings';
  // the glyphs and the drawings of another view are not in the document, but count in the limit (`meta.symbol.kept`, set by symbolDocument)
  const total = (s) => s.components.length + (s.meta?.symbol?.kept ?? 0);
  return total(state) > MAX_SYMBOL_DRAWINGS && total(state) > (now ? total(now) : 0) ? 'sym.full' : null;
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
const shape = (c) => JSON.stringify([c.type, c.position.x, c.position.y, c.rotation ?? 0, c.mirror === true, sorted(c.params)]);
/** A stored drawing as a component of the document: every parameter present, and in the order the list draws it (`behind` has no meaning in a symbol). */
const toEditor = (d, id) => ({ id, type: d.type, domainId: 'fastsim', position: { x: d.position.x, y: d.position.y }, rotation: d.rotation ?? 0, mirror: d.mirror === true,
  params: { ...(d.type === DRAWING_TYPE ? SYMBOL_STYLE : {}), ...d.params, behind: false } });
function toStored(c, id) {
  const params = { ...c.params, behind: false };
  if (c.type === DRAWING_TYPE) for (const [k, v] of Object.entries(SYMBOL_STYLE)) if (params[k] === v) delete params[k];
  return { id, type: c.type, domainId: 'fastsim', position: { x: c.position.x, y: c.position.y }, rotation: c.rotation, mirror: c.mirror, params };
}
/** Editor ids are letters, digits and single `_`: another name gets a free one here and keeps its own in `names`. */
const editable = (name) => /^[A-Za-z][A-Za-z0-9_]*$/.test(name) && !name.includes('__');

export function symbolDocument(external, empty) {
  // a `glyph` (a catalog component drawn in the symbol) and a drawing of another view (`view='icon'`) are not drawings of this Canvas: they stay as written
  // (the view shows the glyphs under the drawings)
  const symbol = external?.symbol ?? {}, list = (symbol.drawings ?? []).filter((d) => !keptAside(d)), taken = new Set((symbol.drawings ?? []).map((d) => d.id)), names = {}, component = {};
  let n = 0;
  const components = list.map((d) => {
    let id = d.id;
    if (!editable(id)) { do id = `D${++n}`; while (taken.has(id)); taken.add(id); names[id] = d.id; }
    return toEditor(d, id);
  });
  // new drawings are numbered after the ones there, so an id never comes back for another drawing in the same view
  for (const { id } of components) { const m = /^([A-Za-z]+)(\d{1,6})$/.exec(id); if (m) component[m[1]] = Math.max(component[m[1]] ?? 0, Number(m[2])); }
  const kept = (symbol.drawings ?? []).length - list.length;
  const frame = { ports: structuredClone(external?.ports ?? []), names, ...(kept ? { kept } : {}) };
  for (const k of ['label', 'width', 'height']) if (symbol[k] !== undefined) frame[k] = symbol[k];
  return { ...empty, components, counters: { ...empty.counters, component }, meta: { ...empty.meta, symbol: frame } };
}

export function externalFromState(state, previous, portNames = []) {
  const { ports = [], names = {}, label, width, height } = state.meta?.symbol ?? {}, before = new Map((previous?.symbol?.drawings ?? []).map((d) => [d.id, d]));
  // a drawing shares its section of the text with the pins and with the frame, so it cannot have the name of one; `sep` is the SEP profile of the component
  const glyphs = (previous?.symbol?.drawings ?? []).filter(keptAside);   // kept as they were, under the drawings
  const reserved = new Set(['symbol', 'icon', 'sep', ...portNames, ...ports.map((p) => p.id), ...glyphs.map((d) => d.id)]), used = new Set(reserved);
  const items = state.components.filter(allowedInSymbol), behind = items.filter((c) => c.params.behind === true);
  const drawings = [...behind, ...items.filter((c) => c.params.behind !== true)].map((c) => {   // all of them: the limit is kept by symbolRefusal, before a change, and never by cutting here
    let id = names[c.id] ?? c.id;
    for (let k = 2; used.has(id); k++) id = `${names[c.id] ?? c.id}_${k}`;
    used.add(id);
    const old = before.get(id);
    if (old && shape(toEditor(old, id)) === shape({ ...c, params: { ...c.params, behind: false } })) return old;
    // what the Canvas does not hold stays with the drawing: its condition, and its colour by role while no other colour is chosen for it
    const stored = toStored(c, id);
    if (old?.when) stored.when = old.when;
    if (old?.tone && (stored.params.color === undefined || stored.params.color === 'currentColor')) stored.tone = old.tone;
    if (old?.fillTone && (stored.params.fill ?? 'none') === 'none') stored.fillTone = true;
    return stored;
  });
  const all = [...glyphs, ...drawings];
  const icon = previous?.symbol?.icon;   // the icon's frame is written in the text only
  const symbol = { ...(label ? { label } : {}), ...(width ? { width } : {}), ...(height ? { height } : {}), ...(icon ? { icon: structuredClone(icon) } : {}), ...(all.length ? { drawings: all } : {}) };
  const old = previous?.symbol ?? {};
  return { ...previous, ports: same(ports, previous?.ports ?? []) ? previous?.ports ?? [] : ports, symbol: same(sorted(symbol), sorted(old)) ? old : symbol };
}

export const withFrame = (state, patch) => {
  const symbol = { ...state.meta.symbol, ...patch };
  for (const k of ['label', 'width', 'height']) if (!symbol[k]) delete symbol[k];
  return { ...state, meta: { ...state.meta, symbol } };
};
/** A size someone gave, on the grid of the symbols and inside their limits; null = automatic. */
export function frameSize(v) {
  const n = Number(v);
  return v === '' || v === null || v === undefined || !Number.isFinite(n) || n <= 0 ? null : Math.min(SYMBOL_SIZE.max, Math.max(SYMBOL_SIZE.min, 20 * Math.round(n / 20)));
}
/**
 * `placed`: the pins as drawn now ([{id, side, offset}] of deriveSubSpec). Only the order in a side counts, so the ones of both sides are numbered again; a pin
 * with its place written (`at`, in `written`: the ports of the frame) keeps it, unless it is the one moved, which goes by its order from then on.
 */
export function movePin(placed, id, side, at, written = []) {
  const along = (p) => (p.side === 'l' || p.side === 'r' ? p.offset.y : p.offset.x), pin = placed.find((p) => p.id === id);
  if (!pin) return null;
  const out = [];
  for (const s of ['l', 'r', 't', 'b']) {
    const list = placed.filter((p) => p.side === s && p !== pin).sort((a, b) => along(a) - along(b)).map((p) => p.id);
    if (s === side) list.splice(Math.max(0, Math.min(list.length, Math.round((at - 20) / 20))), 0, id);
    list.forEach((name, order) => { const w = written.find((p) => p.id === name && p.side === s); out.push({ id: name, side: s, order, ...(name !== id && Number.isFinite(w?.at) ? { at: w.at } : {}) }); });
  }
  return out;
}
/** The side of a frame W x H nearest to a point, with the position along it. */
export function nearestSide({ x, y }, W, H) {
  const [side] = [['l', Math.abs(x)], ['r', Math.abs(x - W)], ['t', Math.abs(y)], ['b', Math.abs(y - H)]].sort((a, b) => a[1] - b[1])[0];
  return { side, at: side === 'l' || side === 'r' ? y : x };
}
