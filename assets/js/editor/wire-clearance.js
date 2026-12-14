// Clearance between wires and pins: a wire of one net must not pass over a pin it does not end at (the pin of the same component, or of another
// one, would read as connected to it, with no dot and no hop). The rule of the editor: a wire keeps at least one grid step (10 px) from every
// pin that is not its own end, so a pin on a wire is a defect that the layouts must not leave (wire-quality.js counts it as `pinsOnWire`).
//
// clearPinsFromWires(state, registry, {bodyOf, only, grid, rounds}) -> {state, moved}: reroutes the wires that pass over a foreign pin
// (the pins become obstacles of the router; the other wires are kept), and keeps a new route only when the quality score of the whole
// drawing improves, so nothing else gets worse (no wire through a body, no new crossing, no U-turn). `state` is a copy.
import {endpointPosition, portsOf} from './document.js?v=1.1.183';
import {routeOrthogonal} from './view/wire-route.js?v=1.1.183';
import {analyzeWires, wireQualityScore, pinsOf} from './wire-quality.js?v=1.1.183';
import {branchReport} from './wire-junctions.js?v=1.1.183';
import {simplifyPath} from './wire-geometry.js?v=1.1.183';

const DEFECTS = ['throughBody', 'overlaps', 'bodyOverlaps'];   // never traded for a pin off the wire (a crossing gets a hop, a U-turn is only ugly)
// no wires running together from one pin and no dot off its branch (wire-junctions.js) that the old route did not have
const branchOk = (cand, b0, registry) => { const b = branchReport(cand, registry); return b.overlaps.length <= b0.overlaps.length && b.strayDots.length <= b0.strayDots.length; };
const same = (a, b) => a.x === b.x && a.y === b.y;
export function clearPinsFromWires(state, registry, {bodyOf, only = null, grid = 10, rounds = 4} = {}) {
  let st = JSON.parse(JSON.stringify(state)), moved = 0;
  const report = (s) => analyzeWires(s, registry, {bodyOf});
  let score = wireQualityScore(report(st));
  for (let round = 0; round < rounds; round++) {
    const bad = [...new Set(report(st).pinsOnWire.map((x) => x.wire))].filter((id) => !only || only.has(id));
    if (!bad.length) break;
    let progress = false;
    for (const id of bad) {
      const w = st.wires.find((x) => x.id === id), before = report(st), beforeBranch = branchReport(st, registry);
      const a = endpointPosition(st, registry, w.from), b = endpointPosition(st, registry, w.to);
      if (!a || !b) continue;
      const pins = pinsOf(st, registry).map((p) => p.pos).filter((p) => !same(p, a) && !same(p, b));
      const others = st.wires.filter((x) => x !== w).map((x) => simplifyPath([endpointPosition(st, registry, x.from), ...x.vertices, endpointPosition(st, registry, x.to)]));
      const bodies = bodyOf ? st.components.map((c) => bodyOf(c)).filter((r) => r && r.w > 0 && r.h > 0).map((r) => ({r: {x0: r.x - 3, y0: r.y - 3, x1: r.x + r.w + 3, y1: r.y + r.h + 3}, skipFirst: true, skipLast: true})) : [];
      const inBox = (r, p) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
      const boxes = bodyOf ? st.components.map((c) => bodyOf(c)).filter((r) => r && r.w > 0 && r.h > 0 && !inBox(r, a) && !inBox(r, b)).map((r) => ({x: r.x, y: r.y, width: r.w, height: r.h})) : [];
      const leadOf = (e) => {   // outward axis of the pin the wire ends at (null for a junction / free end)
        const c = e.componentId !== undefined ? st.components.find((x) => x.id === e.componentId) : null;
        const d = c ? portsOf(registry, c).find((p) => p.id === e.portId)?.dir : null;
        return d && (d.x || d.y) ? d : null;
      };
      const sd = leadOf(w.from), ed = leadOf(w.to);
      const tries = [{startDir: sd, endDir: ed}, {}, {preferFirst: 'v'}];
      for (const extra of tries) {
        const r = routeOrthogonal(a, b, {obstacles: [...boxes, ...pins.map((p) => ({x: p.x - 1, y: p.y - 1, width: 2, height: 2}))], existingWires: others, avoidPoints: pins, bodies, grid, crossCost: 40, ...extra});
        if (!r.routed) continue;
        const cand = JSON.parse(JSON.stringify(st)), cw = cand.wires.find((x) => x.id === id);
        cw.vertices = r.points.slice(1, -1).map((p) => ({x: p.x, y: p.y}));
        const rep = report(cand), s = wireQualityScore(rep);
        // fewer pins on wires, no other defect gained
        if (rep.pinsOnWire.length < before.pinsOnWire.length && DEFECTS.every((k) => rep[k].length <= before[k].length) && branchOk(cand, beforeBranch, registry)) { st = cand; score = s; moved++; progress = true; break; }
      }
    }
    if (!progress) break;
  }
  return {state: st, moved};
}
