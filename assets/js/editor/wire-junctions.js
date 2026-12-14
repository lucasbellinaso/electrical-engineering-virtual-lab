// Branch points of the editor wire model (pure functions over an editor state; no DOM, no domain knowledge).
//
// Two wires that leave the same pin (or junction) and run together for a while before they part draw their connection dot on the pin, but the
// branch seems to start where they part, with no dot there (the SR latch example: both wires of an output left the pin along one line and the
// feedback wire turned down 20 px later). `splitSharedRuns` moves the branch to where it is drawn: the shared run becomes one wire from the
// pin to a new junction at the point where the wires part, and each branch continues from that junction. Connectivity does not change.
// `branchReport` lists what is still wrong (shared runs, wire ends touching the middle of another wire, dots that are not at a real branch);
// tests/editor-wire-junctions.test.mjs runs it over every example.
import {endpointPosition, endpointKey, JUNCTION_PREFIX, WIRE_PREFIX} from './document.js?v=1.1.183';
import {simplifyPath, samePoint} from './wire-geometry.js?v=1.1.183';

const sign = (n) => Math.sign(n);
const seg = (a, b) => ({x: sign(b.x - a.x), y: sign(b.y - a.y), len: Math.abs(b.x - a.x) + Math.abs(b.y - a.y)});
const maxId = (items, prefix) => items.reduce((m, it) => { const k = new RegExp(`^${prefix}(\\d+)$`).exec(it.id); return k ? Math.max(m, +k[1]) : m; }, 0);

/** Full polyline of a wire (ends included), simplified. */
function pathOf(state, registry, w) {
  return simplifyPath([endpointPosition(state, registry, w.from), ...w.vertices, endpointPosition(state, registry, w.to)]);
}
/** Length of the run that two paths (both starting at the same point) share, and the point where they part. */
function sharedRun(pa, pb) {
  let ia = 0, ib = 0, pos = pa[0], offA = 0, offB = 0;   // offA / offB: distance already walked on the current segment of each path
  let total = 0;
  while (ia < pa.length - 1 && ib < pb.length - 1) {
    const sa = seg(pa[ia], pa[ia + 1]), sb = seg(pb[ib], pb[ib + 1]);
    if (sa.x !== sb.x || sa.y !== sb.y) break;
    const step = Math.min(sa.len - offA, sb.len - offB);
    pos = {x: pos.x + sa.x * step, y: pos.y + sa.y * step}; total += step; offA += step; offB += step;
    if (offA === sa.len) { ia++; offA = 0; }
    if (offB === sb.len) { ib++; offB = 0; }
  }
  return {total, point: pos, ia, offA, ib, offB};
}
/** Rest of a path after walking `off` px into segment `i`: [point, ...remaining vertices, end]. */
function restOf(path, i, off, point) {
  return simplifyPath([point, ...path.slice(i + 1)]);
}

/** True when `pt` is strictly inside a segment of a wire other than `except` (a dot there would suggest a connection that does not exist). */
function onForeignWire(state, registry, pt, except) {
  for (const w of state.wires) {
    if (except.includes(w)) continue;
    const p = pathOf(state, registry, w);
    for (let i = 1; i < p.length; i++) {
      const a = p[i - 1], b = p[i];
      if (a.x === b.x ? pt.x === a.x && pt.y > Math.min(a.y, b.y) && pt.y < Math.max(a.y, b.y) : pt.y === a.y && pt.x > Math.min(a.x, b.x) && pt.x < Math.max(a.x, b.x)) return true;
    }
  }
  return false;
}

/**
 * Splits the shared runs of wires that leave the same pin or junction. Returns {state, split}: `state` is a copy (the input is not changed),
 * `split` the number of junctions added. With `only` (a Set of wire ids) just the pairs that include one of those wires are split (the others are
 * the user's drawing and stay as they are). Wires keep their ids (the branches), the shared run gets a new wire.
 */
export function splitSharedRuns(state, registry, {only = null} = {}) {
  const st = JSON.parse(JSON.stringify(state));
  let split = 0;
  let nJ = Math.max(maxId(st.junctions, JUNCTION_PREFIX), st.counters?.junction ?? 0), nW = Math.max(maxId(st.wires, WIRE_PREFIX), st.counters?.wire ?? 0);
  for (let guard = 0; guard < 500; guard++) {
    // wire ends by node, each as the path oriented from the node outwards
    const byNode = new Map();
    for (const w of st.wires) {
      const p = pathOf(st, registry, w);
      if (p.length < 2) continue;
      for (const [e, at] of [[w.from, 'from'], [w.to, 'to']]) {
        const k = endpointKey(e);
        if (!k) continue;
        if (!byNode.has(k)) byNode.set(k, []);
        byNode.get(k).push({w, at, path: at === 'from' ? p : [...p].reverse()});
      }
    }
    let done = false;
    outer: for (const list of byNode.values()) {
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        if (a.w === b.w || (only && !only.has(a.w.id) && !only.has(b.w.id))) continue;
        const run = sharedRun(a.path, b.path);
        if (run.total === 0) continue;
        const restA = restOf(a.path, run.ia, run.offA, run.point), restB = restOf(b.path, run.ib, run.offB, run.point);
        const emptyA = restA.length < 2, emptyB = restB.length < 2;
        if (emptyA && emptyB) continue;   // the same wire twice: not a branch
        if (!emptyA && !emptyB && onForeignWire(st, registry, run.point, [a.w, b.w])) continue;   // the dot would sit on a line it is not joined to
        const otherEnd = (x) => (x.at === 'from' ? x.w.to : x.w.from);
        const setBranch = (x, rest, startEnd) => {   // x.w becomes startEnd -> its old other end along `rest` (oriented from the branch point)
          const other = otherEnd(x), inner = rest.slice(1, -1).map((p) => ({x: p.x, y: p.y}));
          if (x.at === 'from') { x.w.from = startEnd; x.w.vertices = inner; x.w.to = other; }
          else { x.w.to = startEnd; x.w.vertices = inner.reverse(); x.w.from = other; }
        };
        if (emptyA || emptyB) {
          // one wire ends exactly where the other parts: the other continues from that end (no new junction)
          const short = emptyA ? a : b, long = emptyA ? b : a, rest = emptyA ? restB : restA;
          setBranch(long, rest, otherEnd(short));
        } else {
          const jid = `${JUNCTION_PREFIX}${++nJ}`;
          st.junctions.push({id: jid, position: {x: run.point.x, y: run.point.y}});
          const node = a.at === 'from' ? a.w.from : a.w.to, runPts = simplifyPath([...a.path.slice(0, run.ia + 1), run.point]);
          setBranch(a, restA, {junctionId: jid}); setBranch(b, restB, {junctionId: jid});
          st.wires.push({id: `${WIRE_PREFIX}${++nW}`, from: node, to: {junctionId: jid}, vertices: runPts.slice(1, -1).map((p) => ({x: p.x, y: p.y}))});
          split++;
        }
        done = true; break outer;
      }
    }
    if (!done) break;
  }
  if (st.counters) { st.counters.junction = Math.max(st.counters.junction ?? 0, nJ); st.counters.wire = Math.max(st.counters.wire ?? 0, nW); }
  return {state: st, split};
}

/**
 * What is wrong with the branch points of a state: {overlaps, touches, strayDots}.
 *  - overlaps: wires of one node that run together (collinear overlap of two wires that share an end): the dot is off the real branch.
 *  - touches: a wire end (port, junction or free end) lying in the middle of a segment of a wire it is not attached to (looks joined, is not).
 *  - strayDots: connection dots (ports with >= 2 wires, junctions with >= 3) at which every wire leaves along the same first segment.
 */
export function branchReport(state, registry) {
  const paths = state.wires.map((w) => ({w, p: pathOf(state, registry, w)}));
  const overlaps = [], touches = [], strayDots = [];
  const byNode = new Map();
  for (const {w, p} of paths) for (const [e, at] of [[w.from, 'from'], [w.to, 'to']]) {
    const k = endpointKey(e);
    if (!k) continue;
    if (!byNode.has(k)) byNode.set(k, []);
    byNode.get(k).push({w, path: at === 'from' ? p : [...p].reverse()});
  }
  for (const [k, list] of byNode) {
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) if (list[i].w !== list[j].w && sharedRun(list[i].path, list[j].path).total > 0) overlaps.push({node: k, wires: [list[i].w.id, list[j].w.id]});
    const dots = k.startsWith('j:') ? list.length >= 3 : list.length >= 2;
    if (dots && list.length >= 2 && list.every((x) => { const s0 = seg(x.path[0], x.path[1]), s1 = seg(list[0].path[0], list[0].path[1]); return s0.x === s1.x && s0.y === s1.y; })) strayDots.push({node: k});
  }
  const ends = [];
  for (const {w} of paths) for (const [e, key] of [[w.from, 'from'], [w.to, 'to']]) { const pt = endpointPosition(state, registry, e); if (pt) ends.push({w, pt, key: endpointKey(e)}); }
  for (const {w, pt, key} of ends) for (const {w: o, p} of paths) {
    if (o === w || (key && (endpointKey(o.from) === key || endpointKey(o.to) === key))) continue;
    for (let i = 1; i < p.length; i++) {
      const a = p[i - 1], b = p[i];
      const inside = a.x === b.x ? pt.x === a.x && pt.y > Math.min(a.y, b.y) && pt.y < Math.max(a.y, b.y) : pt.y === a.y && pt.x > Math.min(a.x, b.x) && pt.x < Math.max(a.x, b.x);
      if (inside) touches.push({wire: w.id, on: o.id, at: {x: pt.x, y: pt.y}});
    }
  }
  void samePoint;
  return {overlaps, touches, strayDots};
}
