// Pure geometry helpers of the editor view (no DOM): snapping, viewBox math, hit-testing, marquee.
// Coordinates are document coordinates (integers on the grid, y down). See docs/API.md (editor view).
import {transformPoint} from '../document.js?v=1.1.183';

const norm = (n) => (Object.is(n, -0) ? 0 : n);
/** Round to the nearest multiple of `grid` (ties up); never returns -0. */
export function snap(v, grid = 10) {
  if (!Number.isFinite(v) || !(grid > 0)) throw new RangeError('snap: finite value and grid > 0 required');
  return norm(Math.round(v / grid) * grid);
}
export const snapPoint = (p, grid = 10) => ({x: snap(p.x, grid), y: snap(p.y, grid)});

// ---------- viewBox ({x,y,w,h}) ----------
export const DEFAULT_VIEWBOX = Object.freeze({x: -20, y: -20, w: 480, h: 320});
export const ZOOM_LIMITS = Object.freeze({minW: 40, maxW: 40000});

/** Keep world scale (w) and centre, but adopt the pixel aspect ratio W:H. */
export function fixAspect(vb, W, H) {
  if (!(W > 0) || !(H > 0)) return vb;
  const h = vb.w * H / W;
  return {x: vb.x, y: vb.y + (vb.h - h) / 2, w: vb.w, h};
}
/** Screen pixel -> world. `rect` is the element's client rect {left, top, width, height}. */
export function clientToWorld(vb, rect, cx, cy) {
  return {x: vb.x + (cx - rect.left) / rect.width * vb.w, y: vb.y + (cy - rect.top) / rect.height * vb.h};
}
export function worldToClient(vb, rect, x, y) {
  return {x: rect.left + (x - vb.x) / vb.w * rect.width, y: rect.top + (y - vb.y) / vb.h * rect.height};
}
/** Zoom by `factor` (>1 zooms in) keeping the world point (wx, wy) fixed on screen; width clamped to limits. */
export function zoomAt(vb, factor, wx, wy, {minW, maxW} = ZOOM_LIMITS) {
  if (!(factor > 0) || !Number.isFinite(factor)) throw new RangeError('zoomAt: factor must be > 0');
  const w = Math.min(maxW, Math.max(minW, vb.w / factor)), f = vb.w / w;
  return {x: wx - (wx - vb.x) / f, y: wy - (wy - vb.y) / f, w, h: vb.h / f};
}
export const panBy = (vb, dx, dy) => ({...vb, x: vb.x - dx, y: vb.y - dy});
/** viewBox that fits `bbox` {x,y,w,h} in a W x H pixel area with `margin` world units around. */
export function fitBox(bbox, W, H, margin = 40, minWidth = 0) {
  if (!bbox || !(bbox.w >= 0) || !(bbox.h >= 0)) return {...DEFAULT_VIEWBOX};
  const bw = bbox.w + 2 * margin, bh = bbox.h + 2 * margin, aspect = W > 0 && H > 0 ? W / H : 4 / 3;
  let w = bw, h = bw / aspect;
  if (h < bh) { h = bh; w = bh * aspect; }
  w = Math.min(ZOOM_LIMITS.maxW, Math.max(ZOOM_LIMITS.minW, minWidth, w)); h = w / aspect;
  return {x: bbox.x + bbox.w / 2 - w / 2, y: bbox.y + bbox.h / 2 - h / 2, w, h};
}
/** Keep labels near their nominal size on narrow portrait canvases. */
export function openingBox(bbox, W, H, components = []) {
  const full = fitBox(bbox, W, H, 40, 360);
  if (!bbox || W <= 1 || W > 600 || H <= W || full.w <= W / 0.9) return full;
  const w = Math.max(ZOOM_LIMITS.minW, W / 0.9), h = w * H / W;
  let cx = bbox.x + bbox.w / 2, cy = bbox.y + bbox.h / 2;
  // Avoid opening on empty space between distant clusters.
  let best = Infinity, anchor;
  for (const c of components) {
    if (!c) continue;
    const x = c.x + c.w / 2, y = c.y + c.h / 2;
    const distance = Math.hypot((x - cx) / w, (y - cy) / h);
    if (distance < best) { best = distance; anchor = {x, y}; }
  }
  if (anchor && best > 0.35) { cx = anchor.x; cy = anchor.y; }
  return {x: cx - w / 2, y: cy - h / 2, w, h};
}
export function unionBox(boxes) {
  const list = boxes.filter(Boolean);
  if (!list.length) return null;
  const x0 = Math.min(...list.map((b) => b.x)), y0 = Math.min(...list.map((b) => b.y));
  const x1 = Math.max(...list.map((b) => b.x + b.w)), y1 = Math.max(...list.map((b) => b.y + b.h));
  return {x: x0, y: y0, w: x1 - x0, h: y1 - y0};
}

// ---------- boxes and distances ----------
export function rectFromPoints(a, b) {
  return {x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y)};
}
export const pointInRect = (p, r, pad = 0) => p.x >= r.x - pad && p.x <= r.x + r.w + pad && p.y >= r.y - pad && p.y <= r.y + r.h + pad;
export const rectsIntersect = (a, b) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
export const rectContains = (outer, inner) => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
export function distToSegment(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
export function distToPolyline(p, pts) {
  if (pts.length === 1) return Math.hypot(p.x - pts[0].x, p.y - pts[0].y);
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) best = Math.min(best, distToSegment(p, pts[i - 1], pts[i]));
  return best;
}
/** Axis-aligned world box of a local box {x,y,w,h} placed with (rotation, mirror, position) as the document does. */
export function transformBBox(box, rotation, mirror, position) {
  const pts = [[box.x, box.y], [box.x + box.w, box.y], [box.x, box.y + box.h], [box.x + box.w, box.y + box.h]]
    .map(([x, y]) => transformPoint({x, y}, rotation, mirror, position));
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  return {x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys)};
}
/** SVG matrix [a b c d e f] of the document placement (mirror x -> -x, then clockwise rotation, then translate). */
export function placementMatrix(rotation, mirror, position) {
  const o = transformPoint({x: 0, y: 0}, rotation, mirror, position);
  const px = transformPoint({x: 1, y: 0}, rotation, mirror, position), py = transformPoint({x: 0, y: 1}, rotation, mirror, position);
  return [px.x - o.x, px.y - o.y, py.x - o.x, py.y - o.y, o.x, o.y].map(norm);
}

/**
 * SVG matrix of a TILTED placement (document `tilt`): the normal placement followed by +45° (clockwise) about the world pivot `pivotWorld`.
 * Returns {m: [a b c d e f], inverse(point) -> local point}.
 */
export function tiltedMatrix(P, pivotWorld) {
  const k = Math.SQRT1_2, [a, b, c, d, e, f] = P, px = pivotWorld.x, py = pivotWorld.y;
  // R = [[k, -k], [k, k]] acting on column vectors (x' = k(x - y), y' = k(x + y)); matrix(a b c d e f): x' = a x + c y + e, y' = b x + d y + f
  const m = [k * a - k * b, k * a + k * b, k * c - k * d, k * c + k * d, k * (e - px) - k * (f - py) + px, k * (e - px) + k * (f - py) + py].map(norm);
  const det = m[0] * m[3] - m[1] * m[2];
  const inverse = ({x, y}) => { const dx = x - m[4], dy = y - m[5]; return {x: norm((m[3] * dx - m[2] * dy) / det), y: norm((-m[1] * dx + m[0] * dy) / det)}; };
  return {m, inverse};
}
/** Axis-aligned world box of a local box under an SVG matrix. */
export function matrixBBox(box, m) {
  const pts = [[box.x, box.y], [box.x + box.w, box.y], [box.x, box.y + box.h], [box.x + box.w, box.y + box.h]].map(([x, y]) => ({x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5]}));
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  return {x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys)};
}

// ---------- hit-testing ----------
/**
 * scene = {ports:[{componentId, portId, x, y}], components:[{id, bbox}] (paint order, last = top), wires:[{id, points}]}.
 * Priority: port (within portRadius, nearest) > component (topmost) > wire (within wireTol, nearest).
 */
export function hitTest(scene, p, {portRadius = 6, wireTol = 4} = {}) {
  let bestPort = null, bd = Infinity;
  for (const q of scene.ports) {
    if (q.hidden) continue;   // a hidden pin (a busbar's) is only a target for a wire, never picked by itself
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d <= portRadius && d < bd) { bd = d; bestPort = q; }
  }
  if (bestPort) return {kind: 'port', componentId: bestPort.componentId, portId: bestPort.portId, x: bestPort.x, y: bestPort.y};
  for (let i = scene.components.length - 1; i >= 0; i--) {
    if (pointInRect(p, scene.components[i].bbox, 1)) return {kind: 'component', id: scene.components[i].id};
  }
  let bestWire = null; bd = Infinity;
  for (const w of scene.wires) {
    const d = distToPolyline(p, w.points);
    if (d <= wireTol && d < bd) { bd = d; bestWire = w; }
  }
  return bestWire ? {kind: 'wire', id: bestWire.id} : null;
}
/** Nearest port within `radius` (optionally excluding one), for wire targets. */
export function nearestPort(scene, p, radius = 8, exclude = null) {
  let best = null, bd = Infinity, bt = -Infinity;
  for (const q of scene.ports) {
    if (exclude && q.componentId === exclude.componentId && q.portId === exclude.portId) continue;
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    // pins at the same point (a busbar's, one per side): the one that leaves towards the pointer
    const toward = q.dir ? (p.x - q.x) * q.dir.x + (p.y - q.y) * q.dir.y : 0;
    if (d <= radius && (d < bd - 1e-9 || (Math.abs(d - bd) <= 1e-9 && toward > bt))) { bd = d; bt = toward; best = q; }
  }
  return best;
}
/** Marquee: components whose box intersects the rectangle; wires entirely inside it. Returns selection keys. */
export function marqueeSelect(scene, rect) {
  const keys = [];
  for (const c of scene.components) if (rectsIntersect(c.bbox, rect)) keys.push('c:' + c.id);
  for (const w of scene.wires) if (w.points.every((q) => pointInRect(q, rect))) keys.push('w:' + w.id);
  return keys;
}
/** True when consecutive points share x or y (orthogonal path). */
export const isOrthogonalPath = (pts) => pts.every((q, i) => i === 0 || q.x === pts[i - 1].x || q.y === pts[i - 1].y);

/**
 * Detaches the pin dots a symbol draws at its own (untilted) terminals (`circle[data-pin]`, FastSim) and puts each at `pinTo.get(pin)` (local frame), so on a
 * 45° component the dot sits on the grid pin where the lead ends and the port circle is drawn. Returns the moved dots; pins without an entry are left alone.
 */
export function relocatePinDots(node, pinTo) {
  const moved = [];
  for (const dot of [...(node.querySelectorAll?.('circle[data-pin]') ?? [])]) {
    const to = pinTo.get(dot.getAttribute('data-pin')); if (!to) continue;
    dot.remove(); dot.setAttribute('cx', to.x); dot.setAttribute('cy', to.y); moved.push(dot);
  }
  return moved;
}
