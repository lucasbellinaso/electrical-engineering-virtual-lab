// The symbol view of a submodel (docs/FAST-SIM.md, "Símbolo no Canvas"): the same Canvas, with the frame, the pins and the title of the block under the
// drawings, handles to size the frame and pins that can be dragged. Everything it changes goes through the command stack, so it is undone like a drawing.
// The page (app.js) owns the document and switches the view; the data is of assets/js/evlm/symbol-edit.js.
import {deriveSubSpec} from '../../assets/js/fastsim/submodel.js';
import {renderSubFrame} from '../../assets/js/editor/domains/fastsim-view.js?v=1.1.183';
import {SYMBOL_STYLE, SYMBOL_TEXT_SIZE, frameSize, glyphRoom, movePin, nearestSide, withFrame} from '../../assets/js/evlm/symbol-edit.js?v=1.1.183';

const NS = 'http://www.w3.org/2000/svg';
const mk = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); e.append(...kids); return e; };
const LINE = {...SYMBOL_STYLE, behind: false};
/** New drawings and texts take the look of the symbols; a highlight keeps its own. */
export const SYMBOL_ARTWORK = Object.freeze({pen: LINE, line: LINE, arrow: LINE, box: {...LINE, cornerRadius: 0}, circle: LINE, text: {size: SYMBOL_TEXT_SIZE}});

/** `ctx`: {view, doc, stack, tr, active(): bool, locked(): bool, key(): submodel's name, sub(): the submodel with the diagram of its circuit}. */
export function createSymbolMode({view, doc, stack, tr, active, locked, key, sub}) {
  const svg = view.svg, under = mk('g', {class: 'fs-symbol-frame eev-comp', 'aria-hidden': 'true'}), over = mk('g', {class: 'fs-symbol-handles'});
  svg.querySelector('.eev-drawings-behind').before(under); svg.append(over);
  let drag = null;
  const frame = () => doc.state.meta?.symbol ?? {ports: []};
  // the glyphs (catalog components drawn in the symbol) are not in the document: they come from the submodel as written, and are drawn in the frame, under the
  // drawings and without handles
  const glyphs = () => (sub()?.external?.symbol?.drawings ?? []).filter((d) => d.type === 'glyph' && !d.view);
  const specOf = (f) => deriveSubSpec(key(), {...sub(), external: {ports: f.ports, symbol: {label: f.label, width: f.width, height: f.height, drawings: [...glyphs(), ...doc.state.components]}}});
  /** The frame never leaves a glyph's corner outside it (its place is written from the corner of the block): the same rule as the panel's fields. */
  const fit = (v, axis) => { const k = axis === 'x' ? 'width' : 'height'; return glyphRoom({[k]: frameSize(v) ?? 20}, glyphs())[k]; };
  const spec = () => specOf(drag?.frame ?? frame());
  const change = (patch, label) => { try { return stack.applyState(withFrame(doc.state, patch), tr(label)); } catch (e) { if (!locked()) console.error(e); return false; } };   // refused by the lock, with its message

  function draw() {
    under.replaceChildren(); over.replaceChildren();
    if (!active()) return;
    const s = spec();
    under.append(renderSubFrame(s, document));
    if (locked()) return;
    for (const [id, x, y] of [['e', s.W, s.H / 2], ['s', s.W / 2, s.H], ['se', s.W, s.H]]) over.append(mk('g', {'data-frame': id}, mk('title', {}, document.createTextNode(tr('sym.resize'))),
      mk('circle', {cx: x, cy: y, r: 9, class: 'fs-symbol-hit'}), mk('rect', {x: x - 3, y: y - 3, width: 6, height: 6, class: 'fs-symbol-handle'})));
    for (const p of s.ports) over.append(mk('g', {'data-pin-handle': p.id}, mk('title', {}, document.createTextNode(tr('sym.pin', {name: p.id}))), mk('circle', {cx: p.offset.x, cy: p.offset.y, r: 8, class: 'fs-symbol-hit'}),
      mk('circle', {cx: p.offset.x, cy: p.offset.y, r: 4, class: 'fs-symbol-pin'})));
  }
  const world = (e) => { const m = svg.getScreenCTM().inverse(); return {x: m.a * e.clientX + m.e, y: m.d * e.clientY + m.f}; };
  over.addEventListener('pointerdown', (e) => {
    const h = e.target.closest('[data-frame],[data-pin-handle]');
    if (!h || e.button > 0 || view.tool !== 'select') return;
    e.stopPropagation(); e.preventDefault();
    const s = spec();
    drag = {pointer: e.pointerId, size: h.dataset.frame, pin: h.dataset.pinHandle, start: world(e), s, frame: frame()};
    view.setSelection([]); svg.setPointerCapture(e.pointerId);
  });
  const mine = (e) => drag && e.pointerId === drag.pointer;
  const plan = (e) => {
    const p = world(e), f = frame();
    if (drag.pin) { const {side, at} = nearestSide(p, drag.s.W, drag.s.H); return {...f, ports: movePin(drag.s.ports, drag.pin, side, at, f.ports) ?? f.ports}; }
    // never smaller than the pins need: deriveSubSpec says the size it really has
    return {...f, ...(drag.size !== 's' ? {width: fit(Math.max(20, drag.s.W + p.x - drag.start.x), 'x')} : {}), ...(drag.size !== 'e' ? {height: fit(Math.max(20, drag.s.H + p.y - drag.start.y), 'y')} : {})};
  };
  // in the capture phase: while a handle is dragged the Canvas sees none of these events
  svg.addEventListener('pointermove', (e) => { if (!mine(e)) return; e.stopImmediatePropagation(); drag.frame = plan(e); draw(); }, true);
  const end = (e, keep) => {
    if (!mine(e)) return;
    e.stopImmediatePropagation();
    const d = drag, next = keep ? plan(e) : null, moved = next && Math.hypot(world(e).x - d.start.x, world(e).y - d.start.y) > 2;
    drag = null;
    if (moved && d.pin) change({ports: next.ports}, 'sym.pinUndo');
    else if (moved) { const s = specOf(next); change({...(d.size !== 's' ? {width: s.W} : {}), ...(d.size !== 'e' ? {height: s.H} : {})}, 'sym.sizeUndo'); }
    draw();
  };
  svg.addEventListener('pointerup', (e) => end(e, true), true); svg.addEventListener('pointercancel', (e) => end(e, false), true);
  document.addEventListener('keydown', (e) => { if (drag && e.key === 'Escape') { e.stopImmediatePropagation(); drag = null; draw(); } }, true);
  stack.subscribe(draw);

  return {
    draw, change,
    /** What the page does when the view changes: the look of new drawings, and the frame in sight with room around it. */
    enter() {
      view.setArtworkBase(SYMBOL_ARTWORK); draw();
      const s = spec(), r = svg.getBoundingClientRect(), xs = [0, s.W], ys = [0, s.H];
      for (const c of doc.state.components) { xs.push(c.position.x); ys.push(c.position.y); }
      const x = Math.min(...xs) - 60, y = Math.min(...ys) - 60, w = Math.max(...xs) + 60 - x, h = Math.max(...ys) + 60 - y, k = Math.max(w / Math.max(1, r.width), h / Math.max(1, r.height), 1 / 6);
      const W = k * Math.max(1, r.width), H = k * Math.max(1, r.height);
      view.setViewBox({x: x + (w - W) / 2, y: y + (h - H) / 2, w: W, h: H});
    },
    leave() { drag = null; if (view.hasArtworkBase()) view.setArtworkBase(null); draw(); },
  };
}
