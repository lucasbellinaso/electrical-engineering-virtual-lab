// Pure orthogonal-polyline helpers of the editor wire model (no DOM, no document/registry knowledge).
// A "path" is the FULL polyline [end, ...vertices, end]; points are {x,y} on the integer grid.
// See docs/VISUAL-EDITOR.md (wire model) and docs/API.md.

export const samePoint = (a, b) => a.x === b.x && a.y === b.y;
const norm = (n) => (Object.is(n, -0) ? 0 : n);
const P = (x, y) => ({x: norm(x), y: norm(y)});
const aligned = (a, b) => a.x === b.x || a.y === b.y;

/** True when every consecutive pair shares x or y. */
export const isOrthogonalPath = (pts) => pts.every((q, i) => i === 0 || aligned(q, pts[i - 1]));

const collinear = (a, b, c) => (a.x === b.x && b.x === c.x) || (a.y === b.y && b.y === c.y);

/**
 * Drop zero-length segments and collinear middle points (including back-tracking spikes). The first and last
 * points are never moved. Always returns at least two points (a degenerate path is [p, p]).
 */
export function simplifyPath(pts) {
  const out = [];
  for (const p of pts) {
    if (out.length && samePoint(out[out.length - 1], p)) continue;
    while (out.length >= 2 && collinear(out[out.length - 2], out[out.length - 1], p)) out.pop();
    out.push({x: p.x, y: p.y});
  }
  if (out.length === 1) out.push({...out[0]});
  return out;
}

/** Direction of the first non-degenerate segment: 'h' | 'v' (default 'h'). `fromEnd` looks at the last segment. */
export function endDirection(pts, fromEnd = false) {
  const n = pts.length;
  for (let k = 0; k < n - 1; k++) {
    const a = fromEnd ? pts[n - 1 - k] : pts[k], b = fromEnd ? pts[n - 2 - k] : pts[k + 1];
    if (a.y === b.y && a.x !== b.x) return 'h';
    if (a.x === b.x && a.y !== b.y) return 'v';
  }
  return 'h';
}

/**
 * Make any polyline orthogonal by inserting one elbow per diagonal pair, then simplify. The elbow turns relative to
 * the previous segment (alternating direction); the first diagonal uses `preferFirst` ('h' moves along x first).
 */
export function orthogonalizePath(pts, preferFirst = 'h') {
  const out = [pts[0]];
  let dir = null;
  for (let i = 1; i < pts.length; i++) {
    const a = out[out.length - 1], b = pts[i];
    if (!aligned(a, b)) {
      const first = dir === null ? preferFirst : (dir === 'h' ? 'v' : 'h');
      out.push(first === 'h' ? P(b.x, a.y) : P(a.x, b.y));
    }
    const last = out[out.length - 1];
    if (!samePoint(last, b)) dir = last.y === b.y ? 'h' : 'v';
    out.push(b);
  }
  return simplifyPath(out);
}

/**
 * Rubber-band repair: `oldPts` was orthogonal; its two end points moved to `newStart` / `newEnd` while the interior
 * vertices stay. If both ends moved by the same offset the whole path translates rigidly. Otherwise at most one elbow
 * is inserted next to each moved end, keeping the direction of the old attached segment; the result is simplified.
 */
export function followEnds(oldPts, newStart, newEnd) {
  const n = oldPts.length, o0 = oldPts[0], oN = oldPts[n - 1];
  const d0 = {x: newStart.x - o0.x, y: newStart.y - o0.y}, dN = {x: newEnd.x - oN.x, y: newEnd.y - oN.y};
  if (d0.x === 0 && d0.y === 0 && dN.x === 0 && dN.y === 0) return oldPts.map((p) => ({...p}));
  if (d0.x === dN.x && d0.y === dN.y) return oldPts.map((p) => P(p.x + d0.x, p.y + d0.y));
  const startDir = endDirection(oldPts, false), endDir = endDirection(oldPts, true);
  const V = oldPts.slice(1, -1);
  const res = [{x: newStart.x, y: newStart.y}];
  if (!V.length) {
    if (!aligned(newStart, newEnd)) res.push(startDir === 'h' ? P(newEnd.x, newStart.y) : P(newStart.x, newEnd.y));
  } else {
    const first = V[0], last = V[V.length - 1];
    if (!aligned(newStart, first)) res.push(startDir === 'h' ? P(first.x, newStart.y) : P(newStart.x, first.y));
    res.push(...V.map((p) => ({...p})));
    if (!aligned(last, newEnd)) res.push(endDir === 'h' ? P(last.x, newEnd.y) : P(newEnd.x, last.y));
  }
  res.push({x: newEnd.x, y: newEnd.y});
  return simplifyPath(res);
}

const isH = (a, b) => a.y === b.y && a.x !== b.x;
const isV = (a, b) => a.x === b.x && a.y !== b.y;

/**
 * Move segment `i` (pts[i] -> pts[i+1]) perpendicular by the signed amount `d` (positive = +y for horizontal
 * segments, +x for vertical ones). Neighbouring perpendicular segments stretch; where there is no perpendicular
 * neighbour (an attached end or a collinear neighbour) a vertex is inserted at the old position, so the end stays put.
 * RAW result (no simplification): returns {pts, index} with `index` the new index of the moved segment.
 */
export function moveSegmentRaw(pts, i, d, hint = null) {
  const n = pts.length;
  if (!Number.isInteger(i) || i < 0 || i > n - 2) throw new RangeError('moveSegment: segment index out of range');
  const a = pts[i], b = pts[i + 1];
  const degenerate = samePoint(a, b);
  const horiz = degenerate && hint ? hint === 'h' : isH(a, b);
  if (!degenerate && !horiz && !isV(a, b)) throw new RangeError('moveSegment: segment must be axis-aligned');
  if (degenerate && !hint) throw new RangeError('moveSegment: segment must be non-degenerate');
  const off = horiz ? {x: 0, y: d} : {x: d, y: 0};
  const A = P(a.x + off.x, a.y + off.y), B = P(b.x + off.x, b.y + off.y);
  const perp = (p, q) => (horiz ? isV(p, q) : isH(p, q));
  const prevPerp = i > 0 && perp(pts[i - 1], a);
  const nextPerp = i + 2 < n && perp(b, pts[i + 2]);
  const out = pts.slice(0, i).map((p) => ({...p}));
  if (!prevPerp) out.push({...a});
  const index = out.length;
  out.push(A, B);
  if (!nextPerp) out.push({...b});
  out.push(...pts.slice(i + 2).map((p) => ({...p})));
  return {pts: out, index};
}

/** Index in `pts` of the segment that is parallel to the moved one and contains point `m` (or -1). */
export function findSegmentAt(pts, m, horiz) {
  for (let k = 0; k < pts.length - 1; k++) {
    const a = pts[k], b = pts[k + 1];
    if (horiz && isH(a, b) && a.y === m.y && m.x >= Math.min(a.x, b.x) && m.x <= Math.max(a.x, b.x)) return k;
    if (!horiz && isV(a, b) && a.x === m.x && m.y >= Math.min(a.y, b.y) && m.y <= Math.max(a.y, b.y)) return k;
  }
  return -1;
}

/**
 * moveSegment(pts, i, d): moveSegmentRaw + simplification. Returns {pts, index} where `index` locates the moved
 * segment in the simplified path (-1 if it no longer exists).
 */
export function moveSegment(pts, i, d) {
  const a = pts[i], b = pts[i + 1], horiz = isH(a, b);
  const raw = moveSegmentRaw(pts, i, d);
  const mid = {x: (raw.pts[raw.index].x + raw.pts[raw.index + 1].x) / 2, y: (raw.pts[raw.index].y + raw.pts[raw.index + 1].y) / 2};
  const simple = simplifyPath(raw.pts);
  return {pts: simple, index: findSegmentAt(simple, {x: Math.round(mid.x), y: Math.round(mid.y)}, horiz)};
}

/**
 * Move interior vertex `k` (1..n-2) of `pts` by (dx, dy) while keeping 90 degrees: the two adjacent (perpendicular)
 * segments are each moved by their perpendicular component. Returns {pts, index}: simplified path and the index of
 * the vertex in it (-1 if it merged away). Throws RangeError for an end point or non-perpendicular neighbours.
 */
export function moveVertex(pts, k, dx, dy) {
  const n = pts.length;
  if (!Number.isInteger(k) || k < 1 || k > n - 2) throw new RangeError('moveVertex: only interior vertices can move');
  const a0 = pts[k - 1], v = pts[k], b0 = pts[k + 1];
  const aH = isH(a0, v), bH = isH(v, b0);
  if (!(aH || isV(a0, v)) || !(bH || isV(v, b0)) || aH === bH) throw new RangeError('moveVertex: adjacent segments must be perpendicular');
  const target = P(v.x + dx, v.y + dy);
  // a is (k-1), b is k. Move a by its perpendicular component, then b (index found right after a in the raw path).
  const da = aH ? dy : dx, db = bH ? dy : dx;
  let cur = pts, ia = k - 1;
  if (da !== 0) { const r = moveSegmentRaw(cur, ia, da); cur = r.pts; ia = r.index; }
  if (db !== 0) { const r = moveSegmentRaw(cur, ia + 1, db, bH ? 'h' : 'v'); cur = r.pts; }
  const simple = simplifyPath(cur);
  const idx = simple.findIndex((p, j) => j > 0 && j < simple.length - 1 && samePoint(p, target));
  return {pts: simple, index: idx};
}

/** Locate a point on a polyline: {segment, vertex} (vertex = index of an exactly matching point, else -1) or null. */
export function locateOnPath(pts, p) {
  for (let k = 0; k < pts.length - 1; k++) {
    const a = pts[k], b = pts[k + 1];
    if (isH(a, b) ? (p.y === a.y && p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x))
      : isV(a, b) ? (p.x === a.x && p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y)) : samePoint(p, a)) {
      const vertex = samePoint(p, a) ? k : samePoint(p, b) ? k + 1 : -1;
      return {segment: k, vertex};
    }
  }
  return null;
}

/** Normalized (non-negative size) rect from {x,y,width,height} or {x,y,w,h}. */
export const asRect = (r) => ({x: r.x, y: r.y, width: r.width ?? r.w, height: r.height ?? r.h});

/**
 * SVG path data of `pts` (a full orthogonal polyline) with a small hop (half circle) wherever a HORIZONTAL segment crosses a vertical
 * segment of another wire strictly inside both segments (so no connection exists there: a connection always ends a wire at that point).
 * `others` = array of full polylines of the other wires. Only horizontal segments hop, so each crossing is drawn once.
 * `touching` = polylines of wires of ANOTHER net: they are not connected to this one, so a vertical segment of theirs that merely ENDS on this
 * wire (a pin of the same component sitting on the wire, a corner resting on it) also gets the hop: without it the contact reads as a connection.
 * A horizontal end of such a wire that lands on a VERTICAL segment of this one makes that segment hop sideways, away from the landing wire.
 */
export function hopPathData(pts, others, r = 5, touching = []) {
  if (!pts.length) return '';
  const verticals = [];
  for (const o of others) for (let i = 1; i < o.length; i++) if (o[i].x === o[i - 1].x && o[i].y !== o[i - 1].y) verticals.push({x: o[i].x, y0: Math.min(o[i].y, o[i - 1].y), y1: Math.max(o[i].y, o[i - 1].y)});
  for (const o of touching) for (let i = 1; i < o.length; i++) if (o[i].x === o[i - 1].x && o[i].y !== o[i - 1].y) verticals.push({x: o[i].x, y0: Math.min(o[i].y, o[i - 1].y) - 0.5, y1: Math.max(o[i].y, o[i - 1].y) + 0.5});
  const landings = [];   // ends of horizontal segments of the touching wires: {x, y, side} (side = which way the wire runs from its end)
  for (const o of touching) for (let i = 1; i < o.length; i++) if (o[i].y === o[i - 1].y && o[i].x !== o[i - 1].x) {
    landings.push({x: o[i - 1].x, y: o[i - 1].y, side: Math.sign(o[i].x - o[i - 1].x)}, {x: o[i].x, y: o[i].y, side: Math.sign(o[i - 1].x - o[i].x)});
  }
  let d = `M${pts[0].x},${pts[0].y}`;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (a.x === b.x && a.y !== b.y) {
      const dir = b.y > a.y ? 1 : -1, lo = Math.min(a.y, b.y), hi = Math.max(a.y, b.y);
      let last = -Infinity;
      for (const q of landings.filter((l) => l.x === a.x && l.y - r > lo && l.y + r < hi).sort((p, q) => dir * (p.y - q.y))) {
        if (Math.abs(q.y - last) < 2 * r) continue;
        last = q.y;
        d += `L${a.x},${q.y - dir * r}A${r},${r} 0 0 ${-q.side * dir > 0 ? 1 : 0} ${a.x},${q.y + dir * r}`;
      }
    }
    if (a.y === b.y && a.x !== b.x) {
      const dir = b.x > a.x ? 1 : -1, lo = Math.min(a.x, b.x), hi = Math.max(a.x, b.x);
      const xs = [...new Set(verticals.filter((v) => v.x - r > lo && v.x + r < hi && v.y0 < a.y && v.y1 > a.y).map((v) => v.x))].sort((p, q) => dir * (p - q));
      let last = -Infinity;
      for (const x of xs) {
        if (Math.abs(x - last) < 2 * r) continue;   // crossings closer than a hop: leave the second one flat
        last = x;
        d += `L${x - dir * r},${a.y}A${r},${r} 0 0 ${dir > 0 ? 1 : 0} ${x + dir * r},${a.y}`;
      }
    }
    d += `L${b.x},${b.y}`;
  }
  return d;
}
