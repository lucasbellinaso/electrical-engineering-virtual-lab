// Clearance between wires and pins: a wire of one net must not pass over a pin it does not end at (the pin of the same component, or of another
// one, would read as connected to it, with no dot and no hop). The rule of the editor: a wire keeps at least one grid step (10 px) from every
// pin that is not its own end, so a pin on a wire is a defect that the layouts must not leave (wire-quality.js counts it as `pinsOnWire`).
//
// clearPinsFromWires(state, registry, {bodyOf, only, grid, rounds}) -> {state, moved}: reroutes the wires that pass over a foreign pin
// (the pins become obstacles of the router; the other wires are kept), and keeps a new route only when the quality score of the whole
// drawing improves, so nothing else gets worse (no wire through a body, no new crossing, no U-turn). `state` is a copy.
import {endpointPosition, portsOf, placementAfter} from './document.js?v=1.1.183';
import {routeOrthogonal} from './view/wire-route.js?v=1.1.183';
import {analyzeWires, wireQualityScore, pinsOf} from './wire-quality.js?v=1.1.183';
import {branchReport} from './wire-junctions.js?v=1.1.183';
import {simplifyPath} from './wire-geometry.js?v=1.1.183';

const DEFECTS = ['throughBody', 'overlaps', 'bodyOverlaps'];
const NEAR = [{x: 10, y: 0}, {x: -10, y: 0}, {x: 0, y: 10}, {x: 0, y: -10}, {x: 20, y: 0}, {x: -20, y: 0}, {x: 0, y: 20}, {x: 0, y: -20}];   // a crossing this close to a pin or a junction reads as a connection (wire-quality.js `near`)
const hardOf = (extended) => (r) => r.pinsOnWire.length + (extended ? r.crossingsNearPin.length + r.throughBody.length + r.overlaps.length : 0);   // never traded for a pin off the wire (a crossing gets a hop, a U-turn is only ugly)
// no wires running together from one pin and no dot off its branch (wire-junctions.js) that the old route did not have
const branchOk = (cand, b0, registry) => { const b = branchReport(cand, registry); return b.overlaps.length <= b0.overlaps.length && b.strayDots.length <= b0.strayDots.length; };
const same = (a, b) => a.x === b.x && a.y === b.y;
export function clearPinsFromWires(state, registry, {bodyOf, only = null, grid = 10, rounds = 4, extended = false} = {}) {
  let st = JSON.parse(JSON.stringify(state)), moved = 0;
  const hard = hardOf(extended);
  const report = (s) => analyzeWires(s, registry, {bodyOf});
  let score = wireQualityScore(report(st));
  for (let round = 0; round < rounds; round++) {
    const rp = report(st), bad = [...new Set([...rp.pinsOnWire.map((x) => x.wire), ...(extended ? [...rp.crossingsNearPin.flatMap((x) => x.wires), ...rp.throughBody.map((x) => x.wire), ...rp.overlaps.flatMap((x) => x.wires)] : [])])].filter((id) => !only || only.has(id));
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
      const ring = [...pins, ...st.junctions.map((j) => j.position).filter((p) => !same(p, a) && !same(p, b))].flatMap((p) => NEAR.map((d) => ({x: p.x + d.x, y: p.y + d.y})));
      const tries = [{startDir: sd, endDir: ed}, {}, {preferFirst: 'v'}, ...(extended ? [{startDir: sd, endDir: ed, avoidPoints: [...pins, ...ring]}, {avoidPoints: [...pins, ...ring]}, {preferFirst: 'v', avoidPoints: [...pins, ...ring]}] : [])];
      for (const extra of tries) {
        const r = routeOrthogonal(a, b, {obstacles: [...boxes, ...pins.map((p) => ({x: p.x - 1, y: p.y - 1, width: 2, height: 2}))], existingWires: others, avoidPoints: pins, bodies, grid, crossCost: 40, ...extra});
        if (!r.routed) continue;
        const cand = JSON.parse(JSON.stringify(st)), cw = cand.wires.find((x) => x.id === id);
        cw.vertices = r.points.slice(1, -1).map((p) => ({x: p.x, y: p.y}));
        const rep = report(cand), s = wireQualityScore(rep);
        // fewer pins on wires, no other defect gained
        if (hard(rep) < hard(before) && (!extended || (rep.uTurns.length <= before.uTurns.length && rep.crossings.length <= before.crossings.length)) && DEFECTS.every((k) => rep[k].length <= before[k].length) && rep.pinsOnWire.length <= before.pinsOnWire.length && branchOk(cand, beforeBranch, registry)) { st = cand; score = s; moved++; progress = true; break; }
      }
    }
    if (!progress) break;
  }
  return {state: st, moved};
}

/** Violations that no layout may keep (wire-quality.js): the "hard" criteria of the automatic layouts. */
export const hardCount = (r) => r.throughBody.length + r.pinsOnWire.length + r.overlaps.length + r.bodyOverlaps.length + r.crossingsNearPin.length;

/**
 * reorientRepair(state, registry, {bodyOf, grid}) -> {state, turned}: when a criterion is still broken after the wires were rerouted, the components
 * whose wires break it are mirrored / flipped / turned 180 degrees about their pivot (the pin order of a gate decides whether the wire of one pin has
 * to cross the lead of the next one), the wires of the component are routed again, and the change is kept only if the hard count falls (ties: the
 * quality score). Bodies may not overlap and the pins stay on the grid.
 */
export function reorientRepair(state, registry, {bodyOf, grid = 10, rounds = 6} = {}) {
  let st = JSON.parse(JSON.stringify(state)), turned = 0;
  const report = (x) => analyzeWires(x, registry, {bodyOf});
  const key = (r) => [hardCount(r), wireQualityScore(r)];
  const better = (a, b) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1] - 1e-9);
  for (let round = 0; round < rounds; round++) {
    const r0 = report(st);
    if (hardCount(r0) === 0) break;
    const wiresBad = new Set([...r0.throughBody.map((x) => x.wire), ...r0.overlaps.flatMap((x) => x.wires), ...r0.crossingsNearPin.flatMap((x) => x.wires), ...r0.pinsOnWire.map((x) => x.wire)]);
    const comps = new Set();
    for (const w of st.wires) if (wiresBad.has(w.id)) for (const e of [w.from, w.to]) if (e.componentId !== undefined) comps.add(e.componentId);
    for (const x of r0.pinsOnWire) comps.add(x.pin.split('.')[0]);
    let progress = false;
    for (const id of comps) {
      const c = st.components.find((x) => x.id === id);
      if (!c) continue;
      const desc = registry.getType(c.type);
      let cur = key(report(st));
      const stub = st.wires.filter((w) => w.from.componentId === id || w.to.componentId === id).length === 1;   // a label or a ground: it can also slide away from its pin
      const ops = ['mirror', 'flipV', {rotate: 180}, {rotate: 90}, {rotate: 270}, ...(stub ? [10, 20, 30, 40].flatMap((d) => [{move: {x: d, y: 0}}, {move: {x: -d, y: 0}}, {move: {x: 0, y: d}}, {move: {x: 0, y: -d}}]) : [])];
      for (const op of ops) {
        let q;
        try { q = op.move ? {position: {x: c.position.x + op.move.x, y: c.position.y + op.move.y}, rotation: c.rotation ?? 0, mirror: !!c.mirror, tilt: c.tilt} : placementAfter(desc, {position: c.position, rotation: c.rotation ?? 0, mirror: !!c.mirror, tilt: c.tilt}, op); } catch { continue; }
        const cand = JSON.parse(JSON.stringify(st)), cc = cand.components.find((x) => x.id === id);
        Object.assign(cc, {position: q.position, rotation: q.rotation, mirror: q.mirror});
        if (q.tilt !== undefined) cc.tilt = q.tilt;
        if (!portsOf(registry, cc).every((p) => p.position.x % grid === 0 && p.position.y % grid === 0)) continue;
        const attached = cand.wires.filter((w) => w.from.componentId === id || w.to.componentId === id);
        const ids = new Set(attached.map((w) => w.id));
        for (const w of attached) {
          const a = endpointPosition(cand, registry, w.from), b = endpointPosition(cand, registry, w.to);
          if (!a || !b) continue;
          const leadOf = (e) => { const k = e.componentId !== undefined ? cand.components.find((x) => x.id === e.componentId) : null; const d = k ? portsOf(registry, k).find((p) => p.id === e.portId)?.dir : null; return d && (d.x || d.y) ? d : null; };
          const pins = pinsOf(cand, registry).map((p) => p.pos).filter((p) => !same(p, a) && !same(p, b));
          const others = cand.wires.filter((x) => x !== w).map((x) => simplifyPath([endpointPosition(cand, registry, x.from), ...x.vertices, endpointPosition(cand, registry, x.to)]));
          const inBox = (rc, p) => p.x >= rc.x && p.x <= rc.x + rc.w && p.y >= rc.y && p.y <= rc.y + rc.h;
          const bodies = cand.components.map((k) => bodyOf(k)).filter((rc) => rc && rc.w > 0 && rc.h > 0);
          const boxes = bodies.filter((rc) => !inBox(rc, a) && !inBox(rc, b)).map((rc) => ({x: rc.x, y: rc.y, width: rc.w, height: rc.h}));
          const bodyList = bodies.map((rc) => ({r: {x0: rc.x - 3, y0: rc.y - 3, x1: rc.x + rc.w + 3, y1: rc.y + rc.h + 3}, skipFirst: true, skipLast: true}));
          const r = routeOrthogonal(a, b, {obstacles: [...boxes, ...pins.map((p) => ({x: p.x - 1, y: p.y - 1, width: 2, height: 2}))], existingWires: others, avoidPoints: pins, bodies: bodyList, grid, crossCost: 40, startDir: leadOf(w.from), endDir: leadOf(w.to)});
          w.vertices = r.routed ? r.points.slice(1, -1).map((p) => ({x: p.x, y: p.y})) : [];
        }
        const polished = clearPinsFromWires(cand, registry, {bodyOf, only: ids, grid, extended: true}).state;
        const rep = report(polished), k = key(rep);
        if (rep.bodyOverlaps.length === 0 && better(k, cur)) { st = polished; cur = k; turned++; progress = true; break; }
      }
    }
    if (!progress) break;
  }
  return {state: st, turned};
}
