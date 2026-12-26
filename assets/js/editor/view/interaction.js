// Pure interaction helpers of the editor view (no DOM, domain-agnostic): click/drag discrimination, hit-testing on
// wires, wire-target snapping, label placement and ghost placement. Coordinates are document units (y down).
import {snap, snapPoint, distToSegment, transformBBox, pointInRect} from './geometry.js?v=1.1.183';
import {simplifyPath} from '../wire-geometry.js?v=1.1.183';

/** Movement (screen px) after which a press counts as a drag, per pointer type. */
export const DRAG_PX = Object.freeze({mouse: 4, pen: 5, touch: 9});
export const DOUBLE_CLICK_MS = 350, DOUBLE_CLICK_PX = 6;

/**
 * Click vs drag: a press is a drag once it moved at least the per-type threshold. A very short press (< 90 ms) that
 * moved less than twice the threshold is still a click (hand jitter on a quick tap).
 */
export function isDrag({distPx, ms = Infinity, pointerType = 'mouse'}) {
  const thr = DRAG_PX[pointerType] ?? DRAG_PX.mouse;
  if (!(distPx >= thr)) return false;
  return !(ms < 90 && distPx < thr * 2);
}
/** Two clicks {t (ms), x, y (screen px)} form a double click when close in time and space. */
export function isDoubleClick(prev, cur, {ms = DOUBLE_CLICK_MS, px = DOUBLE_CLICK_PX} = {}) {
  return !!prev && !!cur && cur.t - prev.t <= ms && cur.t >= prev.t && Math.hypot(cur.x - prev.x, cur.y - prev.y) <= px;
}
/** Append a sample to a freehand trace when it is at least `minDist` away from the last one. Returns the trace. */
export function appendTrace(trace, p, minDist = 2) {
  const last = trace[trace.length - 1];
  if (!last || Math.hypot(p.x - last.x, p.y - last.y) >= minDist) trace.push({x: p.x, y: p.y});
  return trace;
}
/** Number of bends (direction changes) of an orthogonal polyline. */
export const bendCount = (pts) => Math.max(0, simplifyPath(pts).length - 2);

// ---------- wire hit-testing ----------
/** Nearest segment over wires [{id, points}] to p: {wire, segment, dist, proj} or null. Zero-length segments are skipped. */
export function nearestSegment(wires, p, maxDist = Infinity) {
  let best = null;
  for (const w of wires) {
    for (let k = 0; k + 1 < w.points.length; k++) {
      const a = w.points[k], b = w.points[k + 1];
      if (a.x === b.x && a.y === b.y) continue;
      const d = distToSegment(p, a, b);
      if (d <= maxDist && (!best || d < best.dist)) {
        const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
        const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
        best = {wire: w, segment: k, dist: d, proj: {x: a.x + t * dx, y: a.y + t * dy}};
      }
    }
  }
  return best;
}
/** Point of segment a-b nearest to p, snapped to the grid along the segment (clamped to its extent). */
export function snapOnSegment(a, b, p, grid = 10) {
  if (a.y === b.y) return {x: Math.max(Math.min(a.x, b.x), Math.min(Math.max(a.x, b.x), snap(p.x, grid))), y: a.y};
  if (a.x === b.x) return {x: a.x, y: Math.max(Math.min(a.y, b.y), Math.min(Math.max(a.y, b.y), snap(p.y, grid)))};
  return snapPoint(p, grid);
}
/** Wire connection target near p: {wireId, segment, point (on the grid), dist} or null. */
export function nearestOnWires(wires, p, tol, grid = 10) {
  const n = nearestSegment(wires, p, tol);
  if (!n) return null;
  const point = snapOnSegment(n.wire.points[n.segment], n.wire.points[n.segment + 1], p, grid);
  return {wireId: n.wire.id, segment: n.segment, point, dist: n.dist};
}
/**
 * Editing hit-test of the select tool. scene = {ports, components:[{id,bbox}], wires:[{id,points}], junctions:[{id,x,y}]}.
 * Priority: port > junction > component body (bbox inset by `bodyInset`) > wire vertex > wire segment > component edge.
 * Results: {kind:'port', componentId, portId, x, y} | {kind:'junction', id, x, y} | {kind:'component', id} |
 * {kind:'vertex', wireId, index (index in wire.vertices), x, y} | {kind:'segment', wireId, segment, horiz, point} | null.
 */
export function pickTarget(scene, p, {portRadius = 6, wireTol = 4, vertexTol = wireTol * 1.5, junctionTol = wireTol * 1.5, bodyInset = 3, ports = true} = {}) {
  if (ports) {
    let bp = null, bd = Infinity;
    for (const q of scene.ports) { if (q.hidden) continue; const d = Math.hypot(p.x - q.x, p.y - q.y); if (d <= portRadius && d < bd) { bd = d; bp = q; } }   // a hidden pin (a busbar's) is only a target for a wire
    if (bp) return {kind: 'port', componentId: bp.componentId, portId: bp.portId, x: bp.x, y: bp.y};
  }
  let bj = null, jd = Infinity;
  for (const j of scene.junctions ?? []) { const d = Math.hypot(p.x - j.x, p.y - j.y); if (d <= junctionTol && d < jd) { jd = d; bj = j; } }
  if (bj) return {kind: 'junction', id: bj.id, x: bj.x, y: bj.y};
  const inner = (b) => (b.w > 2 * bodyInset + 2 && b.h > 2 * bodyInset + 2 ? {x: b.x + bodyInset, y: b.y + bodyInset, w: b.w - 2 * bodyInset, h: b.h - 2 * bodyInset} : b);
  for (let i = scene.components.length - 1; i >= 0; i--) if (pointInRect(p, inner(scene.components[i].bbox))) return {kind: 'component', id: scene.components[i].id};
  let bv = null; jd = Infinity;
  for (const w of scene.wires) {
    for (let k = 1; k + 1 < w.points.length; k++) {
      const d = Math.hypot(p.x - w.points[k].x, p.y - w.points[k].y);
      if (d <= vertexTol && d < jd) { jd = d; bv = {kind: 'vertex', wireId: w.id, index: k - 1, x: w.points[k].x, y: w.points[k].y}; }
    }
  }
  if (bv) return bv;
  const seg = nearestSegment(scene.wires, p, wireTol);
  if (seg) { const a = seg.wire.points[seg.segment], b = seg.wire.points[seg.segment + 1]; return {kind: 'segment', wireId: seg.wire.id, segment: seg.segment, horiz: a.y === b.y, point: seg.proj}; }
  for (let i = scene.components.length - 1; i >= 0; i--) if (pointInRect(p, scene.components[i].bbox, 1)) return {kind: 'component', id: scene.components[i].id};
  return null;
}
/**
 * Component picked by its label (labels with `hit`) or by the middle of its body (`bodies`: {hit, x, y, w, h}), before the pins around it.
 * For a symbol that is only a line: with the drawing small on the screen, its pins would take every press.
 * A pin still wins when the press is nearer to it than to the middle of the label or body (its own pins, only outside the label or body), and so does another component under the tolerance around the box.
 */
export function pickSlim(scene, bodies, p, {labelTol = 2, bodyTol = 0, portRadius = 6} = {}) {
  const box = (scene.labels ?? []).find((q) => q.hit && pointInRect(p, q, labelTol)) ?? bodies.find((q) => pointInRect(p, q, bodyTol));
  if (!box) return null;
  const inside = pointInRect(p, box), reach = Math.min(portRadius, Math.hypot(p.x - box.x - box.w / 2, p.y - box.y - box.h / 2));
  if (scene.ports.some((q) => !q.hidden && !(inside && q.componentId === box.hit) && Math.hypot(p.x - q.x, p.y - q.y) <= reach)) return null;
  if (!inside && scene.components.some((c) => c.id !== box.hit && pointInRect(p, c.bbox))) return null;
  return {kind: 'component', id: box.hit};
}
/** CSS cursor name for an editing hit (perpendicular resize for segments). */
export function cursorFor(hit) {
  if (!hit) return '';
  if (hit.kind === 'segment') return hit.horiz ? 'seg-h' : 'seg-v';
  return hit.kind === 'vertex' || hit.kind === 'junction' ? 'move' : '';
}

// ---------- label placement ----------
const segHitsRect = (a, b, r) => Math.max(a.x, b.x) >= r.x && Math.min(a.x, b.x) <= r.x + r.w && Math.max(a.y, b.y) >= r.y && Math.min(a.y, b.y) <= r.y + r.h;
const rectsOverlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** Rough text box {w, h} of a label (font size px, average glyph width 0.58 em). */
export const labelSize = (text, fontPx = 11) => ({w: Math.ceil(String(text).length * fontPx * 0.58) + 4, h: Math.ceil(fontPx * 1.2)});
/**
 * Break label items (name, value, shown parameters) into lines. Vertical component (taller than wide): one item per line, stacked.
 * Horizontal component: items share a line while the line stays within the component width plus one grid step on each side; the next
 * item starts a new line. Returns {lines:string[], size:{w,h}} (the block box, line height from labelSize).
 */
export function layoutLabelLines(items, bbox, {grid = 10, fontPx = 11} = {}) {
  const list = items.filter(Boolean), lines = [];
  if (bbox.h > bbox.w) lines.push(...list);
  else {
    const maxW = bbox.w + 2 * grid;
    for (const it of list) {
      const last = lines.length - 1;
      if (last >= 0 && labelSize(`${lines[last]} ${it}`, fontPx).w <= maxW) lines[last] += ` ${it}`; else lines.push(it);
    }
  }
  const lh = labelSize('x', fontPx).h;
  return {lines, size: {w: Math.max(0, ...lines.map((l) => labelSize(l, fontPx).w)), h: lines.length * lh}, lineHeight: lh};
}
/**
 * Labels placed by slot (a component whose renderer returns `labelSlots`, e.g. the transformer): each slot is {side, at:{x,y}, items}
 * in local coordinates. `matrix` = the component's placement matrix [a,b,c,d,e,f]. A slot keeps its side on the symbol (the label of a
 * winding stays beside that winding), so the text side is the side after rotation / mirroring. Returns [{side, box, lines:[{text,x,y}], anchor}].
 */
export function layoutLabelSlots(slots, matrix, {fontPx = 11} = {}) {
  const [a, b, c, d, e, f] = matrix, lh = labelSize('x', fontPx).h, DIR = {left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1]};
  return slots.map((slot) => {
    const wx = a * slot.at.x + c * slot.at.y + e, wy = b * slot.at.x + d * slot.at.y + f;
    const [dx, dy] = DIR[slot.side], vx = a * dx + c * dy, vy = b * dx + d * dy;
    const side = Math.abs(vx) >= Math.abs(vy) ? (vx > 0 ? 'right' : 'left') : (vy > 0 ? 'bottom' : 'top');
    const w = Math.max(...slot.items.map((t) => labelSize(t, fontPx).w)), h = slot.items.length * lh;
    const box = side === 'right' ? {x: wx, y: wy - h / 2, w, h} : side === 'left' ? {x: wx - w, y: wy - h / 2, w, h}
      : side === 'top' ? {x: wx - w / 2, y: wy - h, w, h} : {x: wx - w / 2, y: wy, w, h};
    const anchor = side === 'right' ? 'start' : side === 'left' ? 'end' : 'middle';
    const x = anchor === 'start' ? box.x : anchor === 'end' ? box.x + w : box.x + w / 2;
    return {key: slot.key, side, box, anchor, lines: slot.items.map((text, i) => ({text, x, y: box.y + (i + 1) * lh - 3}))};
  });
}
/**
 * Choose the side of a component box where its label overlaps the fewest things. obstacles = {segments:[[a,b]] (wires,
 * axis-aligned), points:[{x,y,r?}] (pins), rects:[{x,y,w,h}] (other bodies and labels already placed)}. Candidates in
 * `sides` order (default bottom, top, right, left); ties keep the earlier one. Returns {side, box, score}.
 */
export function chooseLabelPlacement(bbox, size, obstacles = {}, {gap = 4, sides = ['bottom', 'top', 'right', 'left'], center = null, diag = 9} = {}) {
  const cx = bbox.x + bbox.w / 2, cy = bbox.y + bbox.h / 2;
  // 45° symbols: the diagonal sides ul / ur / ll / lr put the block beside the body's middle (a corner of the block `diag` off the centre `center` on both axes),
  // not at the corner of the tilted box
  const px = center?.x ?? cx, py = center?.y ?? cy;
  const boxes = {
    bottom: {x: cx - size.w / 2, y: bbox.y + bbox.h + gap, w: size.w, h: size.h},
    top: {x: cx - size.w / 2, y: bbox.y - gap - size.h, w: size.w, h: size.h},
    right: {x: bbox.x + bbox.w + gap, y: cy - size.h / 2, w: size.w, h: size.h},
    left: {x: bbox.x - gap - size.w, y: cy - size.h / 2, w: size.w, h: size.h},
    ul: {x: px - diag - size.w, y: py - diag - size.h, w: size.w, h: size.h},
    ur: {x: px + diag, y: py - diag - size.h, w: size.w, h: size.h},
    ll: {x: px - diag - size.w, y: py + diag, w: size.w, h: size.h},
    lr: {x: px + diag, y: py + diag, w: size.w, h: size.h}
  };
  let best = null;
  for (const side of sides) {
    const box = boxes[side];
    let score = 0;
    for (const [a, b] of obstacles.segments ?? []) if (segHitsRect(a, b, box)) score += 1;
    for (const q of obstacles.points ?? []) if (pointInRect(q, box, q.r ?? 4)) score += 1;
    for (const r of obstacles.rects ?? []) if (rectsOverlap(box, r)) score += 2;
    if (!best || score < best.score) best = {side, box, score};
    if (score === 0) break;
  }
  return best;
}

// ---------- placement ghost ----------
/** Snapped component position that centres the placed (rotated/mirrored) local box `bbox` on the world point. */
export function ghostPosition(bbox, rotation, mirror, world, grid = 10) {
  const b = transformBBox(bbox, rotation, mirror, {x: 0, y: 0});
  return snapPoint({x: world.x - (b.x + b.w / 2), y: world.y - (b.y + b.h / 2)}, grid);
}
