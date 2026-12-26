// Clearance between a busbar and the wires that run beside it (pure functions over an editor state; no DOM).
// A wire reaches a bar by its end, across it (a lead, perpendicular to the bar), and never runs parallel to it closer than `clear` px: a stretch of wire
// that close to the bar and along it reads as part of the bar (or as a second bar). The shipped rule of the drawing of a region (docs/SEP-DESENHO-UNIFILAR.md).
import {transformPoint, componentPorts} from './document.js?v=1.1.183';
import {wirePaths} from './wire-quality.js?v=1.1.183';

/** Minimum distance (px) between the axis of a bar and a stretch of wire parallel to it; two steps of the 10 px grid. */
export const BAR_CLEARANCE = 20;
const BAR_END = 10;

/** Axis of every busbar: [{id, a, b}] in the plane (axis-aligned; a bar turned by a multiple of 90 degrees). It runs along the pins, one grid step past the first and the last. */
export function barAxes(state, registry) {
  return state.components.filter((c) => c.type === 'busbar').map((c) => {
    const xs = componentPorts(registry, c).map((p) => p.offset.x), at = (x) => transformPoint({x, y: 20}, c.rotation ?? 0, !!c.mirror, c.position);
    return {id: c.id, a: at(Math.min(...xs) - BAR_END), b: at(Math.max(...xs) + BAR_END)};
  });
}

/**
 * Stretches of wire parallel to a bar, closer to its axis than `clear` and beside its length (a stretch at the very axis, a wire that runs along the bar, is
 * included). Returns [{wire, bar, distance}], one entry per wire and bar. Wires only crossing the bar (perpendicular) or leaving it are not listed.
 */
export function barParallelClose(state, registry, {clear = BAR_CLEARANCE} = {}) {
  const bars = barAxes(state, registry), out = [];
  if (!bars.length) return out;
  for (const w of wirePaths(state, registry)) {
    for (const bar of bars) {
      const horizontal = bar.a.y === bar.b.y, lo = Math.min(horizontal ? bar.a.x : bar.a.y, horizontal ? bar.b.x : bar.b.y), hi = Math.max(horizontal ? bar.a.x : bar.a.y, horizontal ? bar.b.x : bar.b.y);
      let worst = null;
      for (let k = 1; k < w.pts.length; k++) {
        const p = w.pts[k - 1], q = w.pts[k];
        if (horizontal ? p.y !== q.y : p.x !== q.x) continue;   // perpendicular to the bar: a lead or a crossing
        const dist = Math.abs(horizontal ? p.y - bar.a.y : p.x - bar.a.x);
        const [s0, s1] = horizontal ? [Math.min(p.x, q.x), Math.max(p.x, q.x)] : [Math.min(p.y, q.y), Math.max(p.y, q.y)];
        if (dist < clear && Math.min(s1, hi + clear) - Math.max(s0, lo - clear) > 0 && (worst === null || dist < worst)) worst = dist;
      }
      if (worst !== null) out.push({wire: w.id, bar: bar.id, distance: worst});
    }
  }
  return out;
}
