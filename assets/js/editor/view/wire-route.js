// Orthogonal wire routing for the editor view: reuses schematic/routing.js (bounded A*) with an L-shape fallback.
// Pure (no DOM). Wire vertices are interior points only; endpoints come from the ports.
import {routePair} from '../../schematic/routing.js?v=1.1.183';

const eq = (a, b) => a.x === b.x && a.y === b.y;
const dedupe = (pts) => pts.filter((p, i) => i === 0 || !eq(p, pts[i - 1]));
/** Remove collinear middle points. */
export function simplify(pts) {
  const out = dedupe(pts);
  return out.filter((p, i) => i === 0 || i === out.length - 1 ||
    !((out[i - 1].x === p.x && p.x === out[i + 1].x) || (out[i - 1].y === p.y && p.y === out[i + 1].y)));
}
/** L-shaped fallback: horizontal first, then vertical. Returns the interior vertices. */
export function lShapeVertices(a, b) {
  if (a.x === b.x || a.y === b.y) return [];
  return [{x: b.x, y: a.y}];
}
/**
 * Route between points `a` and `b`. rects: [{x,y,width,height}] obstacles (component boxes); foreignPins: other ports
 * to avoid. Returns {vertices, routed:boolean} (routed=false when the L-shape fallback was used).
 */
export function routeVertices(a, b, rects = [], foreignPins = [], {clearance = 10, maxNodes = 20000} = {}) {
  try {
    const segs = routePair(a, b, rects, [], foreignPins, {clearance, maxNodes});
    if (segs && segs.length) {
      const pts = simplify([{x: segs[0].x1, y: segs[0].y1}, ...segs.map((s) => ({x: s.x2, y: s.y2}))]);
      if (pts.every((p) => Number.isSafeInteger(p.x) && Number.isSafeInteger(p.y))) return {vertices: pts.slice(1, -1), routed: true};
    }
  } catch { /* fall through to the L-shape */ }
  return {vertices: lShapeVertices(a, b), routed: false};
}

// ---------------------------------------------------------------------------------------------------------------
// Freehand trace -> orthogonal polyline, and click-click routing preview. Pure (no DOM).
import {simplifyPath, asRect, samePoint} from '../wire-geometry.js?v=1.1.183';
import {crossesRect} from '../../schematic/geometry.js?v=1.1.183';
import {snap} from './geometry.js?v=1.1.183';
import {segmentInRect, crossPoint} from '../wire-quality.js?v=1.1.183';

/**
 * orthogonalizeTrace(points, {grid=10, start, end, bendPenalty=2}) -> full polyline [start, ..., end].
 *
 * Method (documented in docs/VISUAL-EDITOR.md):
 *  1. Snap the samples to the grid, drop repeats, and put the exact `start` / `end` at the two extremes.
 *  2. Label every interval between consecutive samples 'h' or 'v' by a Viterbi (dynamic programming) pass minimising
 *     sum(off-axis displacement in cells) + bendPenalty * (number of label changes). So jitter smaller than the
 *     penalty is absorbed, while real staircases keep their steps.
 *  3. Maximal runs of equal label become segments; the level of a run (y for 'h', x for 'v') is the median of its
 *     snapped points. Consecutive runs are joined at their intersection, the first/last run are pinned to start/end.
 *  4. If the trace collapses to one run and start/end are not aligned, one perpendicular run is appended (an L).
 *  5. The result is simplified (collinear / zero-length points removed). Ends are exact, interior points are on the grid.
 */
export function orthogonalizeTrace(points, {grid = 10, start, end, bendPenalty = 2} = {}) {
  if (!Number.isInteger(grid) || grid < 1) throw new RangeError('orthogonalizeTrace: grid must be an integer >= 1');
  if (!start || !end || ![start.x, start.y, end.x, end.y].every(Number.isSafeInteger)) throw new TypeError('orthogonalizeTrace: integer start and end required');
  const S = {x: start.x, y: start.y}, E = {x: end.x, y: end.y};
  const sn = (p) => ({x: snap(p.x, grid), y: snap(p.y, grid)});
  const snapped = [];
  for (const p of [S, ...(points ?? []), E]) { const q = sn(p); if (!snapped.length || !samePoint(snapped[snapped.length - 1], q)) snapped.push(q); }
  if (snapped.length < 2) return aligned2(S, E);
  const m = snapped.length - 1;
  // Viterbi over interval labels 0='h', 1='v'
  const mismatch = (k, l) => { const a = snapped[k], b = snapped[k + 1]; return (l === 0 ? Math.abs(b.y - a.y) : Math.abs(b.x - a.x)) / grid; };
  const cost = [[mismatch(0, 0), mismatch(0, 1)]], from = [[-1, -1]];
  for (let k = 1; k < m; k++) {
    const c = [0, 0], f = [0, 0];
    for (const l of [0, 1]) {
      const stay = cost[k - 1][l], sw = cost[k - 1][1 - l] + bendPenalty;
      if (stay <= sw) { c[l] = stay + mismatch(k, l); f[l] = l; } else { c[l] = sw + mismatch(k, l); f[l] = 1 - l; }
    }
    cost.push(c); from.push(f);
  }
  const labels = new Array(m);
  let l = cost[m - 1][0] <= cost[m - 1][1] ? 0 : 1;
  for (let k = m - 1; k >= 0; k--) { labels[k] = l; l = from[k][l]; }
  // runs
  const runs = [];
  for (let k = 0; k < m; k++) {
    if (!runs.length || runs[runs.length - 1].l !== labels[k]) runs.push({l: labels[k], pts: [snapped[k]]});
    runs[runs.length - 1].pts.push(snapped[k + 1]);
  }
  const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  for (const r of runs) r.level = median(r.pts.map((p) => (r.l === 0 ? p.y : p.x)));
  runs[0].level = runs[0].l === 0 ? S.y : S.x;
  if (runs.length === 1) {
    const only = runs[0];
    if (only.l === 0 ? S.y !== E.y : S.x !== E.x) runs.push({l: 1 - only.l, level: only.l === 0 ? E.x : E.y});
    else return simplifyPath([S, E]);
  }
  const lastRun = runs[runs.length - 1];
  lastRun.level = lastRun.l === 0 ? E.y : E.x;
  const out = [S];
  for (let j = 0; j + 1 < runs.length; j++) {
    const a = runs[j], b = runs[j + 1];
    out.push(a.l === 0 ? {x: b.level, y: a.level} : {x: a.level, y: b.level});
  }
  out.push(E);
  return simplifyPath(out);
}
/**
 * orthogonalizeTraceWithLeads(points, {grid, start, end, startDir, endDir, lead=grid, bendPenalty}) -> polyline | null.
 * Like orthogonalizeTrace, but when the ends are ports (unit axis directions = port.dir) the first / last segment leaves /
 * enters along the pin axis, at least `lead` long. The trace is straightened between the two stub points, so a trace that
 * already heads along the axis gets no extra bend (the stub merges into its first run). Samples inside the stub zone are
 * ignored. Returns null if the result would fold back on itself (callers fall back to the plain trace or the router).
 */
export function orthogonalizeTraceWithLeads(points, {grid = 10, start, end, startDir = null, endDir = null, lead = grid, bendPenalty = 2} = {}) {
  const sd = axisDir(startDir), ed = axisDir(endDir);
  if (!sd && !ed) return orthogonalizeTrace(points, {grid, start, end, bendPenalty});
  const S = {x: start.x, y: start.y}, E = {x: end.x, y: end.y};
  const S1 = sd ? {x: S.x + sd.x * lead, y: S.y + sd.y * lead} : S, E1 = ed ? {x: E.x + ed.x * lead, y: E.y + ed.y * lead} : E;
  const inZone = (p, o, d) => d && (p.x - o.x) * d.x + (p.y - o.y) * d.y < lead && Math.abs((p.x - o.x) * d.y) + Math.abs((p.y - o.y) * d.x) < lead;
  const kept = (points ?? []).filter((p) => !inZone(p, S, sd) && !inZone(p, E, ed));
  const tr = orthogonalizeTrace(kept, {grid, start: S1, end: E1, bendPenalty});
  const out = simplifyPath([...(sd ? [S] : []), ...tr, ...(ed ? [E] : [])]);
  return folds(out) ? null : out;
}
function aligned2(S, E) {
  if (S.x === E.x || S.y === E.y) return [S, E];
  return [S, {x: E.x, y: S.y}, E];
}

// segment blocked by a body: crosses its open interior or runs along an edge (same rule as schematic/routing.js)
function blockedBy(a, b, r) {
  const seg = {x1: a.x, y1: a.y, x2: b.x, y2: b.y};
  if (r.width <= 0 || r.height <= 0) return false;
  if (crossesRect(seg, r)) return true;
  if (a.x === b.x && (a.x === r.x || a.x === r.x + r.width)) return Math.max(Math.min(a.y, b.y), r.y) < Math.min(Math.max(a.y, b.y), r.y + r.height);
  if (a.y === b.y && (a.y === r.y || a.y === r.y + r.height)) return Math.max(Math.min(a.x, b.x), r.x) < Math.min(Math.max(a.x, b.x), r.x + r.width);
  return false;
}
const overlapLen = (a, b, c, d) => {                       // collinear overlap length of segments ab and cd
  if (a.x === b.x && c.x === d.x && a.x === c.x) return Math.max(0, Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y)) - Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y)));
  if (a.y === b.y && c.y === d.y && a.y === c.y) return Math.max(0, Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x)) - Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x)));
  return 0;
};

/**
 * routeOrthogonal(start, end, {obstacles=[], preferFirst='h', existingWires=[], grid=10, clearance=10, maxNodes=20000})
 *   -> {points, routed}. `points` is the full orthogonal polyline [start..end] (simplified).
 * Candidates: straight line, both L shapes and Z shapes (h-v-h / v-h-v) with the middle leg on candidate coordinates
 * (grid lines between the ends plus lines around each obstacle). A candidate is rejected if any segment crosses an
 * obstacle (rects {x,y,width,height} or {x,y,w,h}) or runs along its edge. Score = bends*100 + length +
 * 60 * length overlapping existing wires (collinear overlap) + 3 when the first leg is not `preferFirst`; crossings of
 * other wires are allowed (they do not connect). If no candidate is free, the bounded A* of schematic/routing.js is
 * used (clearance = margin around bodies); `routed` is false when everything fails and the plain L is returned.
 * Obstacles are expected to exclude the pins of the two ends (inset the boxes like the view does).
 * Option avoidPoints (foreign pins): a route over one, or with a corner on the middle of an existing wire, costs more than any bend.
 * Option bodies [{r:{x0,y0,x1,y1}, skipFirst?, skipLast?}]: drawn bodies (already grown by the touch distance); a segment through one costs BODY_COST (the lead
 * segment of the component the wire starts / ends at is exempt: skipFirst / skipLast). Option crossCost (default 0): cost of each crossing of an existing wire.
 * Option leadSlack (default 0): lets a lead be dropped when keeping it costs that many more bends (see the body).
 */
export function routeOrthogonal(start, end, opts = {}) {
  const best = routeWithLeads(start, end, opts);
  const sd = axisDir(opts.startDir), ed = axisDir(opts.endDir), slack = opts.leadSlack ?? 0;
  if ((!sd && !ed) || !(slack > 0)) return best;
  // leadSlack (default 0 = leads are kept): a lead is then a preference, not a rule. When honouring it costs `leadSlack` or more bends over
  // the route that leaves / arrives sideways at that pin (the U and Z steps around a pin whose axis points away from the other end), the
  // sideways route wins; a single bend is never worth the exception with leadSlack >= 2.
  const bends = (r) => r.points.length - 2;
  let pick = best;
  const variants = [];
  if (sd) variants.push([null, opts.endDir]);
  if (ed) variants.push([opts.startDir, null]);
  if (sd && ed) variants.push([null, null]);
  for (const [s2, e2] of variants) {
    const r = routeWithLeads(start, end, {...opts, startDir: s2, endDir: e2});
    if (r.routed && bends(r) < bends(pick) && bends(best) - bends(r) >= slack) pick = r;
  }
  return pick;
}
function routeWithLeads(start, end, {obstacles = [], preferFirst = 'h', existingWires = [], grid = 10, clearance = 10, maxNodes = 20000, startDir = null, endDir = null, lead = grid, avoidPoints = [], bodies = [], crossCost = 0} = {}) {
  const S0 = {x: start.x, y: start.y}, E0 = {x: end.x, y: end.y};
  // Lead-axis preference: leave S0 along startDir and arrive at E0 along endDir (unit axis vectors = port.dir), with at least
  // `lead` of straight wire before the first turn. When no lead-respecting route exists the unconstrained route is returned.
  const sd = axisDir(startDir), ed = axisDir(endDir);
  if (sd || ed) {
    const common = {obstacles, preferFirst, existingWires, grid, clearance, maxNodes, avoidPoints, bodies, crossCost};
    // Facing pins (ed = -sd, e.g. a source pin above a ground pin): the plain L already leaves along sd, and forcing the
    // arrival along ed would only add a Z jog, so for them just the departure is constrained (fewer bends first).
    const facing = !!(sd && ed && sd.x === -ed.x && sd.y === -ed.y);
    if (!facing) {
      const stubS = sd ? {x: S0.x + sd.x * lead, y: S0.y + sd.y * lead} : S0, stubE = ed ? {x: E0.x + ed.x * lead, y: E0.y + ed.y * lead} : E0;
      const inner = routeCore(stubS, stubE, {...common, wrap: {S0, E0, sd, ed}});
      if (inner) return {points: inner, routed: true};
    }
    if (sd) {
      const first = routeCore(S0, E0, {...common, first: {dir: sd, min: lead}});
      if (first) return first;
    }
    if (facing) {
      const stubS = {x: S0.x + sd.x * lead, y: S0.y + sd.y * lead}, stubE = {x: E0.x + ed.x * lead, y: E0.y + ed.y * lead};
      const inner = routeCore(stubS, stubE, {...common, wrap: {S0, E0, sd, ed}});
      if (inner) return {points: inner, routed: true};
    }
  }
  return routeCore(S0, E0, {obstacles, preferFirst, existingWires, grid, clearance, maxNodes, avoidPoints, bodies, crossCost});
}
/** Unit axis vector {x,y} or null (zero / diagonal / missing). */
function axisDir(d) {
  if (!d || !Number.isFinite(d.x) || !Number.isFinite(d.y)) return null;
  if (d.x !== 0 && d.y === 0) return {x: Math.sign(d.x), y: 0};
  if (d.y !== 0 && d.x === 0) return {x: 0, y: Math.sign(d.y)};
  return null;
}
const dirOfSeg = (a, b) => ({x: Math.sign(b.x - a.x), y: Math.sign(b.y - a.y)});
/** True when the polyline folds back on itself (two consecutive collinear segments in opposite directions). */
function folds(pts) {
  const q = pts.filter((p, i) => i === 0 || !eq(p, pts[i - 1]));
  for (let i = 2; i < q.length; i++) {
    const a = dirOfSeg(q[i - 2], q[i - 1]), b = dirOfSeg(q[i - 1], q[i]);
    if (a.x * b.x + a.y * b.y < 0) return true;
  }
  return false;
}
const overlapWith = (pts, wireSegs) => { let n = 0; for (let i = 1; i < pts.length; i++) for (const [p, q] of wireSegs) n += overlapLen(pts[i - 1], pts[i], p, q); return n; };
/** Cost of a route that runs over a foreign pin or turns / ends on the middle of another wire (it reads as joined to it). */
const TOUCH_COST = 250, PIN_COST = 700, BODY_COST = 450;
const onSeg = (p, a, b) => (a.x === b.x ? p.x === a.x && p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y) : a.y === b.y && p.y === a.y && p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x));
function touches(pts, avoidPoints, wireSegs) {
  let n = 0;
  for (const q of avoidPoints) for (let i = 1; i < pts.length; i++) if (onSeg(q, pts[i - 1], pts[i])) { n += PIN_COST; break; }
  for (let k = 1; k < pts.length - 1; k++) for (const [a, b] of wireSegs) if (onSeg(pts[k], a, b) && !(a.x === pts[k].x && a.y === pts[k].y) && !(b.x === pts[k].x && b.y === pts[k].y)) { n += TOUCH_COST; break; }
  // ... and the corners / ends of the existing wires that this route runs over (it would pass through their dot-less corner)
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    for (const [p, q] of wireSegs) for (const v of [p, q]) if (onSeg(v, a, b) && !(v.x === a.x && v.y === a.y) && !(v.x === b.x && v.y === b.y)) { n += TOUCH_COST; }
  }
  return n;
}
function routeCore(start, end, {obstacles = [], preferFirst = 'h', existingWires = [], grid = 10, clearance = 10, maxNodes = 20000, wrap = null, first = null, avoidPoints = [], bodies = [], crossCost = 0} = {}) {
  const S = {x: start.x, y: start.y}, E = {x: end.x, y: end.y};
  // With `wrap` the candidates are the middle of [S0, S, ..., E, E0]; the lead stubs take part in the obstacle/fold checks.
  const full = (c) => (wrap ? [wrap.S0, ...c, wrap.E0] : c);
  const rects = obstacles.map(asRect);
  const wireSegs = [];
  for (const w of existingWires) { const pts = Array.isArray(w) ? w : w.points; for (let i = 1; i < pts.length; i++) wireSegs.push([pts[i - 1], pts[i]]); }
  const xs = new Set([S.x, E.x]), ys = new Set([S.y, E.y]);
  const lo = (a, b) => [Math.min(a, b), Math.max(a, b)];
  const [x0, x1] = lo(S.x, E.x), [y0, y1] = lo(S.y, E.y);
  for (let x = Math.ceil(x0 / grid) * grid; x <= x1; x += grid) xs.add(x);
  for (let y = Math.ceil(y0 / grid) * grid; y <= y1; y += grid) ys.add(y);
  // Lanes around an obstacle sit on the grid (a symbol edge is often between grid lines): rounded outward, so the clearance is never smaller.
  const down = (v) => Math.floor(v / grid) * grid, up = (v) => Math.ceil(v / grid) * grid;
  for (const r of rects) {
    xs.add(down(r.x - clearance)); xs.add(up(r.x + r.width + clearance)); xs.add(down(r.x + clearance)); xs.add(up(r.x + r.width - clearance));
    ys.add(down(r.y - clearance)); ys.add(up(r.y + r.height + clearance)); ys.add(down(r.y + clearance)); ys.add(up(r.y + r.height - clearance));
  }
  if (first) { for (const d of [-first.min, first.min]) { xs.add(S.x + d); xs.add(E.x + d); ys.add(S.y + d); ys.add(E.y + d); } }
  if (xs.size * ys.size > maxNodes * 2) { xs.clear(); xs.add(S.x); xs.add(E.x); ys.clear(); ys.add(S.y); ys.add(E.y); }
  const cands = S.x === E.x || S.y === E.y ? [[S, E]] : [];
  cands.push([S, {x: E.x, y: S.y}, E], [S, {x: S.x, y: E.y}, E]);
  for (const x of xs) cands.push([S, {x, y: S.y}, {x, y: E.y}, E]);
  for (const y of ys) cands.push([S, {x: S.x, y}, {x: E.x, y}, E]);
  let best = null, bestScore = Infinity;
  for (const c of cands) {
    if (wrap && folds(full(c))) continue;
    const pts = simplifyPath(full(c));
    if (first && !(pts.length > 1 && dirOfSeg(pts[0], pts[1]).x === first.dir.x && dirOfSeg(pts[0], pts[1]).y === first.dir.y && Math.abs(pts[1].x - pts[0].x) + Math.abs(pts[1].y - pts[0].y) >= first.min)) continue;
    let ok = true, len = 0, ov = 0, extra = 0;
    for (let i = 1; i < pts.length && ok; i++) {
      const a = pts[i - 1], b = pts[i];
      if (rects.some((r) => blockedBy(a, b, r))) ok = false;
      len += Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
      for (const [p, q] of wireSegs) { ov += overlapLen(a, b, p, q); if (crossCost && crossPoint(a, b, p, q)) extra += crossCost; }
      for (const bd of bodies) if (!((bd.skipFirst && i === 1) || (bd.skipLast && i === pts.length - 1)) && segmentInRect(a, b, bd.r)) extra += BODY_COST;
    }
    if (!ok) continue;
    const firstH = pts.length > 1 && pts[0].y === pts[1].y && pts[0].x !== pts[1].x;
    const score = (pts.length - 2) * 100 + len + 60 * ov + ((firstH ? 'h' : 'v') === preferFirst || pts.length < 3 ? 0 : 3) + touches(pts, avoidPoints, wireSegs) + extra;
    if (score < bestScore) { bestScore = score; best = pts; }
  }
  if (best) return wrap ? best : {points: best, routed: true};
  if (first) return null;
  try {
    const segs = routePair(S, E, rects, [], [], {clearance, maxNodes});
    if (segs && segs.length) {
      const raw = [{x: segs[0].x1, y: segs[0].y1}, ...segs.map((q) => ({x: q.x2, y: q.y2}))];
      if (wrap && folds(full(raw))) return null;
      let pts = simplifyPath(full(raw));
      // Boxes off the grid make the A* turn at 2-8 px offsets (a staircase of tiny jogs). The interior corners go back on the grid when the
      // wire stays orthogonal and clear of the bodies; the ends (ports) are kept exactly.
      const lastI = raw.length - 1, onGrid = raw.map((p, i) => (i === 0 || i === lastI ? p : {x: Math.round(p.x / grid) * grid, y: Math.round(p.y / grid) * grid}));
      const snapped = simplifyPath(full(dedupe(onGrid)));
      if (!(snapped.length < pts.length)) { const lanes = snapLanes(full(dedupe(raw)), obstacles, grid, wrap, folds); if (lanes && overlapWith(lanes, wireSegs) <= overlapWith(pts, wireSegs)) pts = lanes; }
      if (snapped.length < pts.length && snapped.every((p, i) => i === 0 || p.x === snapped[i - 1].x || p.y === snapped[i - 1].y) && !pathBlocked(snapped, obstacles) && !(wrap && folds(snapped))
        && overlapWith(snapped, wireSegs) <= overlapWith(pts, wireSegs)) pts = snapped;
      if (pts.every((p) => Number.isSafeInteger(p.x) && Number.isSafeInteger(p.y))) return wrap ? pts : {points: pts, routed: true};
    }
  } catch { /* fall through */ }
  if (wrap) return null;
  const L = preferFirst === 'v' ? [S, {x: S.x, y: E.y}, E] : [S, {x: E.x, y: S.y}, E];
  return {points: simplifyPath(L), routed: false};
}

/**
 * Puts the interior lanes of an A* path on the grid: each interior segment that is off the grid goes to the grid line below or above it (every
 * combination is tried, up to 2^8), keeping the ends (ports) exactly. Returns the shortest clear orthogonal result with the fewest bends, or null
 * when no combination is clear (or the path is already on the grid).
 */
function snapLanes(raw, obstacles, grid, wrap, foldsFn) {
  const pts = simplifyPath(raw);
  if (pts.length < 4) return null;
  const n = pts.length - 1, horiz = (i) => pts[i].y === pts[i + 1].y;
  const off = [];
  for (let i = 1; i < n - 1; i++) { const c = horiz(i) ? pts[i].y : pts[i].x; if (c % grid) off.push(i); }
  if (!off.length || off.length > 8) return null;
  let best = null, bestKey = null;
  for (let mask = 0; mask < 1 << off.length; mask++) {
    const lane = new Map();
    off.forEach((i, k) => { const c = horiz(i) ? pts[i].y : pts[i].x; lane.set(i, ((mask >> k) & 1 ? Math.ceil(c / grid) : Math.floor(c / grid)) * grid); });
    const cand = [pts[0]];
    for (let v = 1; v < n; v++) {   // vertex v joins segments v-1 and v: one horizontal, one vertical
      const h = horiz(v - 1) ? v - 1 : v, w = horiz(v - 1) ? v : v - 1;
      cand.push({x: lane.get(w) ?? pts[w].x, y: lane.get(h) ?? pts[h].y});
    }
    cand.push(pts[n]);
    const q = simplifyPath(cand);
    if (!q.every((p, i) => i === 0 || p.x === q[i - 1].x || p.y === q[i - 1].y) || pathBlocked(q, obstacles) || foldsFn(q)) continue;
    const key = (q.length - 2) * 1000 + q.reduce((t, p, i) => t + (i ? Math.abs(p.x - q[i - 1].x) + Math.abs(p.y - q[i - 1].y) : 0), 0);
    if (bestKey === null || key < bestKey) { bestKey = key; best = q; }
  }
  void wrap;
  return best;
}

/** True when any segment of the polyline crosses an obstacle interior or runs along its edge (rects {x,y,width,height}). */
export function pathBlocked(points, obstacles) {
  const rects = obstacles.map(asRect);
  for (let i = 1; i < points.length; i++) if (rects.some((r) => blockedBy(points[i - 1], points[i], r))) return true;
  return false;
}

const strictlyInside = (p, r) => p.x > r.x && p.x < r.x + r.width && p.y > r.y && p.y < r.y + r.height;
/**
 * Detour of the parts of a wire that cross a component body: each blocked stretch is replaced by a routed path around the bodies
 * between the last clear vertex before it and the first clear vertex after it, so the wire returns to its original route.
 * Returns the new polyline, or null when it was never blocked / no clean detour exists (a vertex lies inside a body, the router fails).
 */
export function detourPath(points, obstacles, {grid = 10, clearance = 10} = {}) {
  const rects = obstacles.map(asRect);
  let pts = points.map((p) => ({x: p.x, y: p.y}));
  let changed = false;
  for (let guard = 0; guard < 16; guard++) {
    const i = pts.findIndex((p, k) => k > 0 && rects.some((r) => blockedBy(pts[k - 1], p, r)));
    if (i < 0) return changed ? simplify(pts) : null;
    let lo = i - 1, hi = i;
    while (lo > 0 && rects.some((r) => strictlyInside(pts[lo], r))) lo--;
    while (hi < pts.length - 1 && rects.some((r) => strictlyInside(pts[hi], r))) hi++;
    if (rects.some((r) => strictlyInside(pts[lo], r) || strictlyInside(pts[hi], r))) return null;
    const route = routeOrthogonal(pts[lo], pts[hi], {obstacles, grid, clearance})?.points;
    if (!route || pathBlocked(route, obstacles)) return null;
    pts = [...pts.slice(0, lo), ...route, ...pts.slice(hi + 1)];
    changed = true;
  }
  return null;
}
