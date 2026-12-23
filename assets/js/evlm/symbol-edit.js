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
 *   movePin(ports, id, side, at) -> ports                     pin `id` on `side`, near the position `at` (px along it)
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

/** Why the symbol cannot become `state`: 'sym.onlyDrawings', 'sym.full' (more than MAX_SYMBOL_DRAWINGS), or null. One that already passes a limit can still get smaller. */
export function symbolRefusal(state, now = null) {
  if (!state.components.every(allowedInSymbol)) return 'sym.onlyDrawings';
  return state.components.length > MAX_SYMBOL_DRAWINGS && state.components.length > (now?.components.length ?? 0) ? 'sym.full' : null;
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
  const symbol = external?.symbol ?? {}, list = symbol.drawings ?? [], taken = new Set(list.map((d) => d.id)), names = {}, component = {};
  let n = 0;
  const components = list.map((d) => {
    let id = d.id;
    if (!editable(id)) { do id = `D${++n}`; while (taken.has(id)); taken.add(id); names[id] = d.id; }
    return toEditor(d, id);
  });
  // new drawings are numbered after the ones there, so an id never comes back for another drawing in the same view
  for (const { id } of components) { const m = /^([A-Za-z]+)(\d{1,6})$/.exec(id); if (m) component[m[1]] = Math.max(component[m[1]] ?? 0, Number(m[2])); }
  const frame = { ports: structuredClone(external?.ports ?? []), names };
  for (const k of ['label', 'width', 'height']) if (symbol[k] !== undefined) frame[k] = symbol[k];
  return { ...empty, components, counters: { ...empty.counters, component }, meta: { ...empty.meta, symbol: frame } };
}

export function externalFromState(state, previous, portNames = []) {
  const { ports = [], names = {}, label, width, height } = state.meta?.symbol ?? {}, before = new Map((previous?.symbol?.drawings ?? []).map((d) => [d.id, d]));
  // a drawing shares its section of the text with the pins and with the frame, so it cannot have the name of one; `sep` is the SEP profile of the component
  const reserved = new Set(['symbol', 'sep', ...portNames, ...ports.map((p) => p.id)]), used = new Set(reserved);
  const items = state.components.filter(allowedInSymbol), behind = items.filter((c) => c.params.behind === true);
  const drawings = [...behind, ...items.filter((c) => c.params.behind !== true)].map((c) => {   // all of them: the limit is kept by symbolRefusal, before a change, and never by cutting here
    let id = names[c.id] ?? c.id;
    for (let k = 2; used.has(id); k++) id = `${names[c.id] ?? c.id}_${k}`;
    used.add(id);
    const old = before.get(id);
    return old && shape(toEditor(old, id)) === shape({ ...c, params: { ...c.params, behind: false } }) ? old : toStored(c, id);
  });
  const symbol = { ...(label ? { label } : {}), ...(width ? { width } : {}), ...(height ? { height } : {}), ...(drawings.length ? { drawings } : {}) };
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
/** `placed`: the pins as drawn now ([{id, side, offset}] of deriveSubSpec). Only the order in a side counts, so the ones of both sides are numbered again. */
export function movePin(placed, id, side, at) {
  const along = (p) => (p.side === 'l' || p.side === 'r' ? p.offset.y : p.offset.x), pin = placed.find((p) => p.id === id);
  if (!pin) return null;
  const out = [];
  for (const s of ['l', 'r', 't', 'b']) {
    const list = placed.filter((p) => p.side === s && p !== pin).sort((a, b) => along(a) - along(b)).map((p) => p.id);
    if (s === side) list.splice(Math.max(0, Math.min(list.length, Math.round((at - 20) / 20))), 0, id);
    list.forEach((name, order) => out.push({ id: name, side: s, order }));
  }
  return out;
}
/** The side of a frame W x H nearest to a point, with the position along it. */
export function nearestSide({ x, y }, W, H) {
  const [side] = [['l', Math.abs(x)], ['r', Math.abs(x - W)], ['t', Math.abs(y)], ['b', Math.abs(y - H)]].sort((a, b) => a[1] - b[1])[0];
  return { side, at: side === 'l' || side === 'r' ? y : x };
}
