// Shared panel-layout maths (no DOM; tested in Node: tests/panel-layout.test.mjs). Independent of any application.
// Used by the EEVL Scripts layout (re-exported by experiments/scripts/layout-core.js) and by the circuit editor shell.
// A "splitter" controls the size of one panel on one axis: `axis` ('x' = vertical bar dragged horizontally, 'y' = horizontal
// bar dragged vertically) and `sign` (+1: dragging right/down grows the panel, -1: shrinks it).

export const STEP_PX = 16;
export const BIG_STEP_PX = 64;

/** Panel bounds in px: never below `minPx`, never above what remains after the other panels (`reservedPx`). */
export function boundsPx(minPx, totalPx, reservedPx = 0) {
  const max = Math.max(minPx, totalPx - reservedPx);
  return { min: minPx, max };
}
export const clampPx = (px, b) => Math.min(b.max, Math.max(b.min, Number.isFinite(px) ? px : b.min));
export const pxToPct = (px, totalPx) => (totalPx > 0 ? Math.round((px / totalPx) * 1000) / 10 : 0);
export const pctToPx = (pct, totalPx) => (pct / 100) * totalPx;

/** New size (px) for a splitter key, or null if the key is not one of its keys. Arrows move the splitter (the panel's
 *  direction depends on `sign`); Home and End take the panel to its minimum and maximum. Shift = big step. */
export function keyTarget(key, curPx, bounds, { axis, sign }, big = false) {
  const step = big ? BIG_STEP_PX : STEP_PX;
  if (key === 'Home') return bounds.min;
  if (key === 'End') return bounds.max;
  const dir = axis === 'x' ? { ArrowRight: 1, ArrowLeft: -1 }[key] : { ArrowDown: 1, ArrowUp: -1 }[key];
  if (!dir) return null;
  return clampPx(curPx + sign * dir * step, bounds);
}

/** Stored state -> { sizes, collapsed }. `spec` = { sizes: {name: {def, min, max}}, panels: [names] } (sizes in px).
 *  Anything invalid falls back to the defaults, so a damaged or foreign value never breaks the page. */
export function parsePanelState(raw, spec) {
  const out = { sizes: {}, collapsed: {} };
  for (const [k, s] of Object.entries(spec.sizes)) out.sizes[k] = s.def;
  for (const p of spec.panels) out.collapsed[p] = spec.collapsed?.[p] === true;   // spec.collapsed: optional per-panel default (a panel that starts minimized)
  let o = null;
  try { o = JSON.parse(raw); } catch { return out; }
  if (!o || typeof o !== 'object') return out;
  for (const [k, s] of Object.entries(spec.sizes)) {
    const v = o.sizes && o.sizes[k];
    if (typeof v === 'number' && Number.isFinite(v) && v >= s.min && v <= s.max) out.sizes[k] = v;
  }
  for (const p of spec.panels) if (o.collapsed && typeof o.collapsed[p] === 'boolean') out.collapsed[p] = o.collapsed[p];
  return out;
}
export const serializePanelState = (state) => JSON.stringify({ sizes: state.sizes, collapsed: state.collapsed });
