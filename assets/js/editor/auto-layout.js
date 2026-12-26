// Shared automatic layout + routing of editor documents (docs/VISUAL-EDITOR.md "Auto-layout", docs/FAST-SIM-TEXT.md section 3).
// Pure module (no DOM, no domain knowledge): given an editor registry (descriptors with port offsets) and a NETLIST (components with
// port -> net name) it produces an `eevl-editor-document` whose nets, computed by the editor's own `computeNets`, are exactly the
// netlist's connectivity (asserted; a mismatch throws). It can also work incrementally on top of a previous document.
//
// Method (reuse decision and evidence: docs/VISUAL-EDITOR.md, tests/fastsim-autolayout.test.mjs):
//  - Placement: signal-flow layering (left -> right). Directed edges = signal nets (driver -> consumers) plus, inside every physical
//    cluster, the BFS tree from a seed (sources first); back edges of cycles are dropped by a DFS (feedback). Columns = longest path;
//    rows are ordered by barycentre sweeps and aligned on the pins of their neighbours. Everything snaps to the 10 px grid.
//  - Reference nets (ground): every pin gets its own ground symbol (a pool of the netlist's ground components is reused first).
//  - Long, backward or crossing nets use net labels (domain label types found in the registry: net_label/th_label, goto/from).
//  - Routing: `GridRouter` (A* on a 10 px grid, bend/crossing/near-body penalties, tree growth per net, junctions at branches) was the
//    generator of the FastSim examples (scripts/build-fastsim-examples.mjs) and is the default; `router: 'pair'` connects the pins of a
//    net pair by pair with the editor's `routeOrthogonal` (view/wire-route.js, which reuses schematic/routing.js `routePair`).
//  - Incremental mode: components that exist in `previous` keep their placement (unless `positions` says otherwise); nets whose pins,
//    placements and wiring are unchanged keep their wires, junctions and labels; only the other nets are removed and re-routed.
import {FORMAT, FORMAT_VERSION, fromJSON, computeNets, componentPorts as allPorts, transformPoint, transformVector, endpointPosition, placementAfter} from './document.js?v=1.1.183';
/** Ports the automatic layout may use: the pins a busbar has only for wiring by hand (`manual`) are left out. */
const componentPorts = (registry, c) => allPorts(registry, c).filter((p) => !p.manual);
import {splitSharedRuns} from './wire-junctions.js?v=1.1.183';
import {routeOrthogonal} from './view/wire-route.js?v=1.1.183';
import {clearPinsFromWires} from './wire-clearance.js?v=1.1.183';

const G_DEFAULT = 10;
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const clone = (v) => JSON.parse(JSON.stringify(v));
const snapTo = (v, g) => Math.round(v / g) * g;

/** Bounding box {x0,y0,x1,y1} of a component placed with (position, rotation, mirror); `size` = {W,H} of its body box. */
export function boxOf(c, size) {
  const y0 = size.y0 ?? 0, y1 = y0 + size.H;   // `y0`: the body does not start at the top of the symbol (a busbar is only its axis)
  const pts = [[0, y0], [size.W, y0], [0, y1], [size.W, y1]].map(([x, y]) => transformPoint({x, y}, c.rotation ?? 0, !!c.mirror, c.position));
  return {x0: Math.min(...pts.map((p) => p.x)), x1: Math.max(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), y1: Math.max(...pts.map((p) => p.y))};
}
/** Position and outward direction (towards the nearest edge of the body box) of a port of a placed component. */
export function portExit(registry, c, port, box) {
  const pos = transformPoint(port.offset, c.rotation ?? 0, !!c.mirror, c.position);
  const dl = Math.abs(pos.x - box.x0), dr = Math.abs(pos.x - box.x1), dt = Math.abs(pos.y - box.y0), db = Math.abs(pos.y - box.y1), m = Math.min(dl, dr, dt, db);
  let dir = m === dl ? [-1, 0] : m === dr ? [1, 0] : m === dt ? [0, -1] : [0, 1];
  if (port.hidden && port.side) { const v = transformVector({t: {x: 0, y: -1}, b: {x: 0, y: 1}, l: {x: -1, y: 0}, r: {x: 1, y: 0}}[port.side], c.rotation ?? 0, !!c.mirror); dir = [v.x, v.y]; }   // a pin on a thin body leaves by its side
  return {pos, dir, edgeDistance: m};
}

/* ======================================================================================================================
 *  GridRouter: A* on a grid, one tree per net (moved from scripts/build-fastsim-examples.mjs, behaviour unchanged)
 * ==================================================================================================================== */
/** Cost of a step along a bar in the cells beside it (a wire parallel to a bar and less than two grid steps from it): larger than any detour. */
const BAR_HUG = 400;
const edgeKey = (i, j, a, b) => { const p = `${i},${j}`, q = `${a},${b}`; return p < q ? `${p}|${q}` : `${q}|${p}`; };

export class GridRouter {
  /**
   * @param registry editor registry
   * @param comps    editor components ({id,type,params,position,rotation,mirror}) = obstacles and pins
   * @param opts     {sizeOf(c)->{W,H}, grid=10, margin=160}
   */
  // `manualPins`: a script that wires the busbar by hand may use all of its pins (two of them share a point, one on each side)
  constructor(registry, comps, {sizeOf, grid = G_DEFAULT, margin = 160, manualPins = false} = {}) {
    this.registry = registry; this.portsOf = manualPins ? allPorts : componentPorts; this.G = grid; this.sizeOf = sizeOf; this.byId = new Map();
    const boxes = comps.map((c) => this.boxOf(c));
    const X0 = Math.min(...boxes.map((b) => b.x0)) - margin, X1 = Math.max(...boxes.map((b) => b.x1)) + margin;
    const Y0 = Math.min(...boxes.map((b) => b.y0)) - margin, Y1 = Math.max(...boxes.map((b) => b.y1)) + margin;
    this.ox = X0; this.oy = Y0; this.W = Math.ceil((X1 - X0) / grid) + 1; this.H = Math.ceil((Y1 - Y0) / grid) + 1;
    this.blocked = new Uint8Array(this.W * this.H); this.near = new Uint8Array(this.W * this.H);
    this.hug = new Uint8Array(this.W * this.H);   // cells beside a bar (a body that is only a line): 1 = along a horizontal bar, 2 = along a vertical one; running parallel there costs BAR_HUG
    this.pinCell = new Map();            // cell index -> {ref, dir, i, j, pos}
    this.pinRef = new Map();             // ref -> the same record (two pins of a busbar may share a cell)
    this.occ = new Map();                // cell index -> {net, h, v, node}
    this.nets = new Map();               // tag -> {refs, edges, cells}  (insertion order = routing order)
    this.crossings = 0;
    for (const c of comps) this.addBody(c);
  }
  boxOf(c) { return boxOf(c, this.sizeOf(c)); }
  idx(i, j) { return j * this.W + i; }
  toCell(p) { return [Math.round((p.x - this.ox) / this.G), Math.round((p.y - this.oy) / this.G)]; }
  inside(i, j) { return i >= 0 && j >= 0 && i < this.W && j < this.H; }
  /** Registers a component: its body blocks cells, its ports become pin cells (entered only from outside). */
  addBody(c) {
    this.byId.set(c.id, c);
    const b = this.boxOf(c), [i0, j0] = this.toCell({x: b.x0, y: b.y0}), [i1, j1] = this.toCell({x: b.x1, y: b.y1});
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (this.inside(i, j)) this.blocked[this.idx(i, j)] = 1;
    for (let j = j0 - 1; j <= j1 + 1; j++) for (let i = i0 - 1; i <= i1 + 1; i++) if (this.inside(i, j) && !this.blocked[this.idx(i, j)]) this.near[this.idx(i, j)] = 1;
    if (b.y1 === b.y0 || b.x1 === b.x0) {   // a bar: a wire may leave it or reach it across, but not run along it closer than two grid steps
      const horiz = b.y1 === b.y0;
      for (let j = j0 - (horiz ? 1 : 0); j <= j1 + (horiz ? 1 : 0); j++) for (let i = i0 - (horiz ? 0 : 1); i <= i1 + (horiz ? 0 : 1); i++) {
        if (this.inside(i, j) && !this.blocked[this.idx(i, j)] && (horiz ? j !== j0 : i !== i0)) this.hug[this.idx(i, j)] = horiz ? 1 : 2;
      }
    }
    for (const p of this.portsOf(this.registry, c)) {
      const {pos, dir, edgeDistance} = portExit(this.registry, c, p, b), [i, j] = this.toCell(pos);
      if (edgeDistance > 0) throw new Error(`${c.id}.${p.id}: pino fora da borda do símbolo`);
      const rec = {ref: `${c.id}.${p.id}`, dir, i, j, pos};
      if (this.pinCell.has(this.idx(i, j))) (this.shared ??= new Map()).set(this.idx(i, j), [this.pinCell.get(this.idx(i, j)), rec]);
      this.pinCell.set(this.idx(i, j), rec); this.pinRef.set(rec.ref, rec);
    }
  }
  pinPos(ref) {
    const [id, pid] = ref.split('.'), c = this.byId.get(id), p = c && this.portsOf(this.registry, c).find((q) => q.id === pid);
    if (!p) throw new Error(`pino inexistente ${ref}`);
    return transformPoint(p.offset, c.rotation ?? 0, !!c.mirror, c.position);
  }
  /** Occupies the cells of already existing wires (polylines of absolute points) so that new nets avoid them. `tag` must differ from routed tags. */
  addFixed(polylines, tag) {
    for (const pts of polylines) {
      const cells = pts.map((p) => this.toCell(p));
      cells.forEach(([i, j], s) => {
        if (!this.inside(i, j)) return;
        const k = this.idx(i, j), o = this.occ.get(k) ?? {net: tag, h: false, v: false, node: false};
        if (s === 0 || s === cells.length - 1) o.node = true;
        const prev = cells[s - 1], next = cells[s + 1];
        if (prev && prev[0] !== i && prev[1] === j) o.h = true; if (prev && prev[1] !== j && prev[0] === i) o.v = true;
        if (next && next[0] !== i && next[1] === j) o.h = true; if (next && next[1] !== j && next[0] === i) o.v = true;
        if (prev && next && ((prev[0] !== next[0]) && (prev[1] !== next[1]))) o.node = true;
        this.occ.set(k, o);
        if (next) {   // walk the straight run between consecutive vertices
          const [a, b] = next, dx = Math.sign(a - i), dy = Math.sign(b - j);
          if ((dx === 0) !== (dy === 0)) for (let x = i + dx, y = j + dy; (x !== a || y !== b) && this.inside(x, y); x += dx, y += dy) {
            const kk = this.idx(x, y), q = this.occ.get(kk) ?? {net: tag, h: false, v: false, node: false};
            if (dx !== 0) q.h = true; else q.v = true;
            this.occ.set(kk, q);
          }
        }
      });
    }
  }
  /** Cells index -> set of occupied flags are restored by `undo`; `routeNet` returns {ok, crossings, failed?}. */
  routeNet(ni, refs, weights = null) {
    const {W, H} = this, idx = (i, j) => this.idx(i, j), occ = this.occ, pinCell = this.pinCell;
    const pins = refs.map((ref) => ({ref, ...this.pinRef.get(ref)}));
    if (pins.some((p) => p.i === undefined)) throw new Error(`net ${ni}: pino não encontrado`);
    const mine = new Set(pins.map((p) => idx(p.i, p.j)));
    const tree = new Map(), edges = new Set(), journal = [];
    const mark = (i, j, axis, node) => {
      const k = idx(i, j), old = occ.get(k);
      journal.push([k, old ? {...old} : undefined]);
      const o = old ?? {net: ni, h: false, v: false, node: false};
      if (axis === 'h') o.h = true; else if (axis === 'v') o.v = true;
      if (node) o.node = true;
      occ.set(k, o); tree.set(k, [i, j]);
    };
    const fail = (pin) => { for (let n = journal.length - 1; n >= 0; n--) { const [k, old] = journal[n]; if (old) occ.set(k, old); else occ.delete(k); } return {ok: false, failed: pin}; };
    let crossings = 0;
    mark(pins[0].i, pins[0].j, null, true);
    const todo = pins.slice(1).sort((a, b) => (Math.abs(a.i - pins[0].i) + Math.abs(a.j - pins[0].j)) - (Math.abs(b.i - pins[0].i) + Math.abs(b.j - pins[0].j)));
    for (const pin of todo) {
      const path = this._search(pin, mine, tree, ni, weights);
      if (!path) return fail(pin);
      crossings += path.crossings;
      const cells = path.cells;
      for (let s = 0; s < cells.length; s++) {
        const [i, j] = cells[s], prev = cells[s - 1], next = cells[s + 1];
        const bend = prev && next && (prev[0] !== next[0] && prev[1] !== next[1]);
        const axes = [];
        for (const q of [prev, next]) if (q) axes.push(q[0] !== i ? 'h' : 'v');
        for (const a of axes) mark(i, j, a, false);
        if (bend || s === 0 || s === cells.length - 1) mark(i, j, null, true);
        if (next) edges.add(edgeKey(i, j, next[0], next[1]));
      }
    }
    this.nets.set(ni, {refs, edges, journal});
    this.crossings += crossings;
    return {ok: true, crossings};
  }
  /** Removes a routed net (restores the occupancy it changed). */
  undo(ni) {
    const n = this.nets.get(ni); if (!n) return;
    for (let k = n.journal.length - 1; k >= 0; k--) { const [c, old] = n.journal[k]; if (old) this.occ.set(c, old); else this.occ.delete(c); }
    this.nets.delete(ni);
  }
  _search(pin, mine, tree, ni, weights = null) {
    const CROSS = weights?.cross ?? 40, BEND = weights?.bend ?? 20, NEAR = weights?.near ?? 3;
    const {W, H, blocked, near, pinCell, occ} = this, idx = (i, j) => this.idx(i, j);
    const heap = [], push = (e) => { heap.push(e); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= e[0]) break; heap[k] = heap[p]; k = p; } heap[k] = e; };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { let k = 0; for (;;) { let c = 2 * k + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= last[0]) break; heap[k] = heap[c]; k = c; } heap[k] = last; } return top; };
    const dist = new Map(), came = new Map();
    const dirIdx = DIRS.findIndex((d) => d[0] === pin.dir[0] && d[1] === pin.dir[1]);
    const startKey = (pin.j * W + pin.i) * 4 + dirIdx;
    dist.set(startKey, 0);
    push([0, startKey, pin.i, pin.j, dirIdx, 0]);
    while (heap.length) {
      const [cost, sk, i, j, d, cr] = pop();
      if (dist.get(sk) < cost) continue;
      const here = idx(i, j), atStart = sk === startKey;
      if (!atStart && tree.has(here)) {
        const cells = [[i, j]];
        let k = sk;
        while (k !== startKey) { k = came.get(k); cells.push([Math.floor(k / 4) % W, Math.floor(Math.floor(k / 4) / W)]); }
        cells.reverse();
        const out = cells.filter((c, s) => s === 0 || c[0] !== cells[s - 1][0] || c[1] !== cells[s - 1][1]);
        return {cells: out, crossings: cr};
      }
      for (let nd = 0; nd < 4; nd++) {
        if (atStart && nd !== dirIdx) continue;                          // leave the pin outward
        if (nd === (d + 2) % 4) continue;                                // no U-turn
        const ni2 = i + DIRS[nd][0], nj = j + DIRS[nd][1];
        if (ni2 < 0 || nj < 0 || ni2 >= W || nj >= H) continue;
        const nidx = idx(ni2, nj);
        let step = 10, ncr = cr;
        const pc = pinCell.get(nidx);
        if (blocked[nidx]) {
          if (!(pc && mine.has(nidx))) continue;
          if (!(pc.dir[0] === -DIRS[nd][0] && pc.dir[1] === -DIRS[nd][1]) && !(this.shared?.get(nidx) ?? []).some((q) => q.dir[0] === -DIRS[nd][0] && q.dir[1] === -DIRS[nd][1])) continue;   // may enter a pin of this net only from its outward side
        }
        const o = occ.get(nidx);
        if (o && o.net !== ni) {
          const axis = nd % 2 === 0 ? 'h' : 'v';
          if (o.node || (o.h && o.v) || (axis === 'h' ? o.h : o.v) || nd !== d) continue;   // cross straight, perpendicular, plain wire cells only
          if (weights?.pinClear && this._pinWithin(ni2, nj, weights.pinClear)) continue;   // a crossing next to a pin reads as a connection
          step += CROSS; ncr++;
        }
        if (this.hug[nidx] && (this.hug[nidx] === 1) === (nd % 2 === 0)) step += BAR_HUG;   // moving along the bar, beside it
        if (near[nidx]) step += NEAR;
        if (nd !== d && !atStart) step += BEND;
        const nk = nidx * 4 + nd, nc = cost + step;
        if (dist.has(nk) && dist.get(nk) <= nc) continue;
        if (occ.get(idx(i, j))?.net !== undefined && occ.get(idx(i, j)).net !== ni && nd !== d) continue;   // leaving a crossed cell: continue straight
        dist.set(nk, nc); came.set(nk, sk);
        push([nc, nk, ni2, nj, nd, ncr]);
      }
    }
    return null;
  }
  /** True when a pin cell lies within `r` cells (Chebyshev) of (i, j). */
  _pinWithin(i, j, r) {
    for (let b = j - r; b <= j + r; b++) for (let a = i - r; a <= i + r; a++) if (this.inside(a, b) && this.pinCell.has(this.idx(a, b))) return true;
    return false;
  }
  /** Wires and junctions of the routed nets (in routing order). Ids continue from `wireStart` / `junctionStart`. */
  build({wireStart = 0, junctionStart = 0} = {}) {
    const {G, ox, oy} = this, idx = (i, j) => this.idx(i, j);
    const wires = [], junctions = [];
    let jn = junctionStart;
    for (const [, net] of this.nets) {
      const edges = net.edges;
      if (!edges.size) continue;
      const adj = new Map();
      const add = (a, b) => { if (!adj.has(a)) adj.set(a, new Set()); adj.get(a).add(b); };
      for (const e of edges) { const [a, b] = e.split('|'); add(a, b); add(b, a); }
      const pinAt = new Map(net.refs.map((ref) => { const p = this.pinRef.get(ref); return [`${p.i},${p.j}`, ref]; }));
      const special = new Set([...pinAt.keys()]);
      for (const [c, ns] of adj) if (ns.size >= 3) special.add(c);
      for (const [c, ns] of adj) if (ns.size === 1 && !special.has(c)) throw new Error(`net: ponta solta em ${c}`);
      const endpointOf = new Map();
      const ep = (cell) => {
        if (pinAt.has(cell)) { const [cid, pid] = pinAt.get(cell).split('.'); return {componentId: cid, portId: pid}; }
        if (!endpointOf.has(cell)) { const [i, j] = cell.split(',').map(Number); const id = `J${++jn}`; junctions.push({id, position: {x: ox + i * G, y: oy + j * G}}); endpointOf.set(cell, {junctionId: id}); }
        return endpointOf.get(cell);
      };
      const exactOff = (cell) => {   // pin whose exact position is off the router grid: the wire first runs along the edge to the cell centre
        const ref = pinAt.get(cell); if (!ref) return null;
        const exact = this.pinPos(ref), [i, j] = cell.split(',').map(Number), c = {x: ox + i * G, y: oy + j * G};
        return exact.x === c.x && exact.y === c.y ? null : c;
      };
      const seen = new Set();
      for (const start of special) {
        for (const nb of adj.get(start) ?? []) {
          if (seen.has(`${start}>${nb}`)) continue;
          const chain = [start, nb];
          seen.add(`${start}>${nb}`);
          while (!special.has(chain.at(-1))) {
            const cur = chain.at(-1), nxt = [...adj.get(cur)].find((x) => x !== chain.at(-2));
            chain.push(nxt);
          }
          seen.add(`${chain.at(-1)}>${chain.at(-2)}`);
          const pts = chain.map((s) => s.split(',').map(Number));
          const verts = [];
          for (let s = 1; s < pts.length - 1; s++) {
            const a = pts[s - 1], b = pts[s], c = pts[s + 1];
            if ((a[0] - b[0]) * (c[1] - b[1]) - (a[1] - b[1]) * (c[0] - b[0]) !== 0) verts.push({x: ox + b[0] * G, y: oy + b[1] * G});
          }
          const s0 = exactOff(chain[0]), s1 = exactOff(chain.at(-1));
          if (s0) verts.unshift(s0);
          if (s1) verts.push(s1);
          wires.push({from: ep(chain[0]), to: ep(chain.at(-1)), vertices: verts});
        }
      }
    }
    wires.forEach((w, k) => { w.id = `W${wireStart + k + 1}`; });
    return {wires: wires.map((w) => ({id: w.id, from: w.from, to: w.to, vertices: w.vertices})), junctions, stats: {crossings: this.crossings}};
  }
}

/* ======================================================================================================================
 *  Metrics and checks
 * ==================================================================================================================== */
/** {wires, junctions, length, bends, crossings}: crossings = proper intersections of wires of different nets (not at ends). */
export function layoutMetrics(state, registry) {
  const nets = computeNets(state, registry), netOf = new Map();
  for (const n of nets) for (const w of n.wires) netOf.set(w, n.id);
  const polys = state.wires.map((w) => ({id: w.id, net: netOf.get(w.id) ?? w.id, pts: [endpointPosition(state, registry, w.from), ...w.vertices, endpointPosition(state, registry, w.to)]}));
  const segs = [];
  let length = 0, bends = 0;
  for (const p of polys) {
    let prevDir = null;
    for (let i = 1; i < p.pts.length; i++) {
      const a = p.pts[i - 1], b = p.pts[i];
      if (a.x === b.x && a.y === b.y) continue;
      length += Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
      const dir = a.x === b.x ? 'v' : 'h';
      if (prevDir && prevDir !== dir) bends++;
      prevDir = dir;
      segs.push({net: p.net, x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), y0: Math.min(a.y, b.y), y1: Math.max(a.y, b.y), h: dir === 'h'});
    }
  }
  let crossings = 0;
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
    const a = segs[i], b = segs[j];
    if (a.net === b.net || a.h === b.h) continue;
    const H = a.h ? a : b, V = a.h ? b : a;
    if (V.x0 > H.x0 && V.x0 < H.x1 && H.y0 > V.y0 && H.y0 < V.y1) crossings++;
  }
  // pins of one net that lie on a wire of another net (they read as a connection)
  let pinsOnWire = 0;
  const pinNet = new Map();
  for (const n of nets) for (const r of n.ports) pinNet.set(`${r.componentId}.${r.portId}`, n.id);
  for (const c of state.components) for (const port of componentPorts(registry, c)) {
    const at = transformPoint(port.offset, c.rotation, c.mirror, c.position), own = pinNet.get(`${c.id}.${port.id}`);
    if (segs.some((g) => g.net !== own && at.x >= g.x0 && at.x <= g.x1 && at.y >= g.y0 && at.y <= g.y1)) pinsOnWire++;
  }
  return {wires: state.wires.length, junctions: state.junctions.length, length, bends, crossings, pinsOnWire};
}
/** Routing class of a port: 'power' (electrical domain), 'mechanical', 'thermal' or 'signal'. Power wires are routed first and bend / cross least. */
export function portClass(port) {
  if (port.kind === 'bundle') return 'power';   // a grouped port of the unifilar profile
  if (port.kind !== 'electrical') return 'signal';
  return port.domain === 'thermal' ? 'thermal' : port.domain === 'mechanical' ? 'mechanical' : 'power';
}
const CLASS_RANK = {power: 0, mechanical: 1, thermal: 2, signal: 3};
/** Per class of net {length, bends} and crossings by pair of classes ('power-signal'...), from the document state (metrics by priority class). */
export function layoutMetricsByClass(state, registry) {
  const nets = computeNets(state, registry), cls = new Map(), byId = new Map(state.components.map((c) => [c.id, c]));
  for (const n of nets) {
    const ranks = n.ports.map((r) => { const c = byId.get(r.componentId), pt = c && componentPorts(registry, c).find((q) => q.id === r.portId); return pt ? portClass(pt) : 'signal'; });
    const best = ranks.sort((a, b) => CLASS_RANK[a] - CLASS_RANK[b])[0] ?? 'signal';
    for (const w of n.wires) cls.set(w, best);
  }
  const out = {}, segs = [], bump = (k) => (out[k] ??= {length: 0, bends: 0});
  const netOf = new Map(); for (const n of nets) for (const w of n.wires) netOf.set(w, n.id);
  for (const w of state.wires) {
    const k = cls.get(w.id) ?? 'signal', pts = [endpointPosition(state, registry, w.from), ...w.vertices, endpointPosition(state, registry, w.to)];
    let prev = null;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      if (a.x === b.x && a.y === b.y) continue;
      bump(k).length += Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
      const h = a.y === b.y;
      if (prev !== null && prev !== h) bump(k).bends++;
      prev = h;
      segs.push({net: netOf.get(w.id) ?? w.id, k, x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), y0: Math.min(a.y, b.y), y1: Math.max(a.y, b.y), h});
    }
  }
  const crossings = {};
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
    const a = segs[i], b = segs[j];
    if (a.net === b.net || a.h === b.h) continue;
    const H = a.h ? a : b, V = a.h ? b : a;
    if (V.x0 > H.x0 && V.x0 < H.x1 && H.y0 > V.y0 && H.y0 < V.y1) { const key = [a.k, b.k].sort((x, y) => CLASS_RANK[x] - CLASS_RANK[y]).join('-'); crossings[key] = (crossings[key] ?? 0) + 1; }
  }
  return {classes: out, crossings};
}
/** Pairs of components whose body boxes (inflated by `margin`) overlap. */
export function bodyOverlaps(state, registry, sizeOf, margin = 0) {
  const boxes = state.components.map((c) => ({id: c.id, ...boxOf(c, sizeOf(c))})), out = [];
  for (let a = 0; a < boxes.length; a++) for (let b = a + 1; b < boxes.length; b++) {
    const p = boxes[a], q = boxes[b];
    if (p.x0 < q.x1 + margin && q.x0 < p.x1 + margin && p.y0 < q.y1 + margin && q.y0 < p.y1 + margin) out.push([p.id, q.id]);
  }
  return out;
}

/* ======================================================================================================================
 *  autoLayout
 * ==================================================================================================================== */
const defaultSize = (registry) => (c) => {
  const ps = componentPorts(registry, c);
  return {W: Math.max(20, ...ps.map((p) => p.offset.x)), H: Math.max(20, ...ps.map((p) => p.offset.y))};
};
/** A port that joins conductors (electrical, or a grouped port): its nets have no driver. */
const isPhysical = (port) => port.kind === 'electrical' || port.kind === 'bundle';
const refOf = (id, port) => `${id}.${port}`;
const dist1 = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

function findLabelTypes(registry) {
  const phys = new Map(); let goto = null, from = null, anyT = null;
  for (const t of registry.typeNames()) {
    const d = registry.getType(t);
    if (!d.netLabel || d.dynamicPorts || d.ports.length !== 1) continue;
    const p = d.ports[0];
    if (p.kind === 'any') { if (!anyT) anyT = t; }
    else if (p.kind === 'electrical') { if (!phys.has(p.domain)) phys.set(p.domain, t); }
    else if (p.kind === 'signal-in' && p.relay && !goto) goto = t;
    else if (p.kind === 'signal-out' && p.relay && !from) from = t;
  }
  if (anyT) {   // one wildcard label serves every kind
    return {phys: {get: (dom) => phys.get(dom) ?? anyT, has: (dom) => phys.has(dom) || !!anyT}, goto: goto ?? anyT, from: from ?? anyT};
  }
  return {phys, goto, from};
}

/** Parameters of a component of `type`: the descriptor's defaults overridden by `given`, coerced to the declared types (text stays text). */
export function completeParams(registry, type, given = {}) {
  const d = registry.getType(type), out = {};
  for (const [k, s] of Object.entries(d.params ?? {})) {
    const v = given?.[k] ?? s.default;
    out[k] = s.type === 'integer' || s.type === 'number' ? Number(v) : s.type === 'boolean' ? (typeof v === 'string' ? !['', '0', 'false'].includes(v.trim().toLowerCase()) : !!v) : String(v);   // text models write booleans as 1 / 0
  }
  return out;
}

/**
 * autoLayout({registry, netlist, previous, positions, options}) -> {document, stats, warnings}
 *
 * netlist:   {components:[{id, type, params, ports:{portId: netName}}]} with editor types and text params. Net names are free strings.
 * previous:  an `eevl-editor-document` (JSON) to update incrementally, or null.
 * positions: {id: {x, y, rotation?, mirror?}} placements imposed by the caller (the text `layout` section); they win over `previous`.
 * options:   {grid=10, sizeOf(c)->{W,H}, router:'grid'|'pair', groundTypes:{electrical,mechanical,thermal} (editor types of ground symbols per
 *             port domain), referenceNames:[names of reference nets, e.g. '0'], labelThreshold=420 (Manhattan span above which a net gets
 *             labels), maxCrossings=2, seedPriority(c)->number, domain, meta,
 *             orient=true (false: skip the orientation attempt; components keep rotation 0 and no mirror; the oriented layout wins only when its length + bends + crossings score is lower), namedNets: Set of net names drawn only with labels of exactly that name, even with a single pin (the net is published
 *             elsewhere under that name, e.g. by a component without a pin); names that cannot take a label are routed normally}
 * stats:     {components, placed, kept, nets, netsKept, netsRouted, labelsAdded, wiresKept, wires, junctions, crossings, length, bends}
 */
export function autoLayout(args) {
  if (args.options?.orient === false) return autoLayoutOnce(args);
  const once = (orient, shaftSlack = 0) => autoLayoutOnce({...args, options: {...args.options, orient, shaftSlack}});
  // length + bends + crossings; a warning, a pin lying on a foreign wire or a shaft that could not be drawn straight count a lot more
  const score = (r) => r.stats.length + 60 * r.stats.bends + 300 * r.stats.crossings + 1000 * r.warnings.length + 600 * (r.stats.pinsOnWire ?? 0) + 8000 * (r.stats.shaftsOpen ?? 0);
  const best = (slack) => {
    const plain = once(false, slack);
    let oriented = null;
    try { oriented = once(true, slack); } catch { return plain; }
    return score(oriented) < score(plain) ? oriented : plain;   // the oriented layout only when it is not worse than the plain one
  };
  let winner = best(0);
  // a pin that ended on a foreign wire: more distance between the components of a shaft changes the room of the other wires and may clear it
  if (winner.stats.pinsOnWire) for (const slack of [20, 60]) { const r = best(slack); if (score(r) < score(winner)) winner = r; if (!winner.stats.pinsOnWire) break; }
  return winner;
}
function autoLayoutOnce({registry, netlist, previous = null, positions = {}, options = {}}) {
  const G = options.grid ?? G_DEFAULT;
  const sizeOf = options.sizeOf ?? defaultSize(registry);
  const groundTypes = options.groundTypes ?? {};
  const groundSet = new Set(Object.values(groundTypes));
  const refNames = new Set(options.referenceNames ?? []);
  const labelThreshold = options.labelThreshold ?? 420, maxCrossings = options.maxCrossings ?? 2;
  const routerKind = options.router ?? 'grid';
  const namedNets = new Set(options.namedNets ?? []);
  const warnings = [];
  let shaftsOpen = 0;                          // shafts (mechanical nets) that could not be drawn straight
  const labels = findLabelTypes(registry);
  const isLabelType = (t) => !!registry.getType(t).netLabel;
  const isTie = (c) => registry.getType(c.type).tie === true;   // a busbar: its pins are one node without any wire

  /* ---------- 1. input: real components, pins, nets ---------- */
  const real = [], groundPool = [];            // groundPool: netlist ground components (reused as symbols of reference nets)
  const seenIds = new Set();
  for (const nc of netlist.components) {
    if (seenIds.has(nc.id)) throw new Error(`auto-layout: id duplicado ${nc.id}`);
    seenIds.add(nc.id);
    if (!registry.hasType(nc.type)) throw new Error(`auto-layout: tipo desconhecido ${nc.type}`);
    (groundSet.has(nc.type) ? groundPool : real).push(nc);
  }
  const d_of = (t) => registry.getType(t);
  const paramsFor = (nc) => completeParams(registry, nc.type, nc.params);
  const comps = new Map();                     // id -> editor component (placement filled later)
  for (const nc of real) comps.set(nc.id, {id: nc.id, type: nc.type, domainId: d_of(nc.type).domainId, position: {x: 0, y: 0}, rotation: 0, mirror: false, ...(nc.disabled === true ? {disabled: true} : {}), ...(nc.group ? {group: nc.group} : {}), params: paramsFor(nc)});
  const portList = (c) => componentPorts(registry, c);
  const nets = new Map();                      // net name -> {name, pins:[{ref,comp,port,kind,domain}], reference, ground:[netlist ground comps]}
  const netOf = (name) => { if (!nets.has(name)) nets.set(name, {name, pins: [], reference: refNames.has(name), grounds: []}); return nets.get(name); };
  for (const nc of real) {
    const c = comps.get(nc.id), ports = portList(c);
    for (const [pid, net] of Object.entries(nc.ports ?? {})) {
      const p = ports.find((q) => q.id === pid);
      if (!p) { warnings.push(`${nc.id}.${pid}: porta inexistente`); continue; }
      netOf(String(net)).pins.push({ref: refOf(nc.id, pid), comp: c, port: p});
    }
  }
  for (const g of groundPool) for (const net of Object.values(g.ports ?? {})) { const n = netOf(String(net)); n.reference = true; n.grounds.push(g); }
  const pinInfo = new Map();                   // ref -> net
  for (const n of nets.values()) for (const p of n.pins) pinInfo.set(p.ref, n);

  /* ---------- 2. previous document ---------- */
  let prev = null;
  if (previous) {
    try { prev = fromJSON(previous, registry).state; } catch (e) { warnings.push(`documento anterior ignorado: ${e.message}`); }
  }
  const prevComp = new Map((prev?.components ?? []).map((c) => [c.id, c]));
  const keptReal = new Set();                  // real components that keep their identity (same id and type)
  for (const c of comps.values()) { const p = prevComp.get(c.id); if (p && p.type === c.type) keptReal.add(c.id); }
  const placement = new Map();                 // id -> {x,y,rotation,mirror} for components whose placement is known
  const fixedByCaller = new Set();
  for (const c of comps.values()) {
    const pos = positions[c.id];
    if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
      placement.set(c.id, {x: snapTo(pos.x, G), y: snapTo(pos.y, G), rotation: [0, 90, 180, 270].includes(pos.rotation) ? pos.rotation : 0, mirror: !!pos.mirror});
      fixedByCaller.add(c.id);
    } else if (keptReal.has(c.id)) { const p = prevComp.get(c.id); placement.set(c.id, {x: p.position.x, y: p.position.y, rotation: p.rotation, mirror: p.mirror}); }
  }
  const moved = new Set();                     // kept components whose placement differs from `previous`
  for (const id of keptReal) { const p = prevComp.get(id), q = placement.get(id); if (!q || q.x !== p.position.x || q.y !== p.position.y || q.rotation !== p.rotation || q.mirror !== p.mirror) moved.add(id); }

  /* ---------- 3. which previous nets survive ---------- */
  const keptNets = [];                         // {net (computeNets entry), name}
  const prevHelpers = new Set();               // ids of previous components that are not real (labels, ground symbols)
  const isHelperPrev = (c) => !comps.has(c.id) && (isLabelType(c.type) || groundSet.has(c.type));
  let prevNets = [];
  if (prev) {
    for (const c of prev.components) if (isHelperPrev(c)) prevHelpers.add(c.id);
    prevNets = computeNets(prev, registry);
    const manualRefs = new Set(prev.components.flatMap((c) => allPorts(registry, c).filter((p) => p.manual).map((p) => refOf(c.id, p.id))));
    const portsByNet = new Map();
    for (const pn of prevNets) {
      const realPins = pn.ports.filter((p) => keptReal.has(p.componentId) && !manualRefs.has(refOf(p.componentId, p.portId))).map((p) => refOf(p.componentId, p.portId));   // a wire on a pin of the busbar's grid keeps its net
      const foreign = pn.ports.some((p) => !keptReal.has(p.componentId) && !prevHelpers.has(p.componentId));
      if (foreign || !realPins.length || realPins.some((r) => moved.has(r.split('.')[0]))) continue;
      const target = new Set(realPins.map((r) => pinInfo.get(r)?.name));
      if (target.size !== 1 || target.has(undefined)) continue;
      const X = nets.get([...target][0]);
      const hasGround = pn.ports.some((p) => prevHelpers.has(p.componentId) && groundSet.has(prevComp.get(p.componentId).type));
      if (X.reference) { if (!hasGround) continue; if (!realPins.every((r) => pinInfo.get(r) === X)) continue; }
      else {
        if (hasGround || X.pins.length !== realPins.length) continue;
        if (!X.pins.every((p) => realPins.includes(p.ref))) continue;
      }
      // every real pin of the old net must still exist with the same net membership (checked above)
      keptNets.push({pn, net: X}); portsByNet.set(pn.id, X);
    }
  }
  const keptPin = new Set(keptNets.flatMap((k) => k.pn.ports.filter((p) => keptReal.has(p.componentId)).map((p) => refOf(p.componentId, p.portId))));
  const keptWireIds = new Set(keptNets.flatMap((k) => k.pn.wires)), keptJunctionIds = new Set(keptNets.flatMap((k) => k.pn.junctions));
  const keptHelperIds = new Set(keptNets.flatMap((k) => k.pn.ports.filter((p) => prevHelpers.has(p.componentId)).map((p) => p.componentId)));

  /* ---------- 4. placement of components without a known position ---------- */
  const todo = [...comps.values()].filter((c) => !placement.has(c.id));
  if (todo.length) {
    if (!placement.size) fullPlacement(todo);
    else incrementalPlacement(todo);
  }
  if (options.orient === true && todo.length) orientComponents(todo);
  if (todo.length) alignShafts(todo);
  for (const c of comps.values()) { const p = placement.get(c.id); c.position = {x: p.x, y: p.y}; c.rotation = p.rotation; c.mirror = p.mirror; }

  /* ---------- 5. document pieces that survive; counters ---------- */
  const outComps = [...comps.values()];
  const keptHelperComps = prev ? prev.components.filter((c) => keptHelperIds.has(c.id)).map(clone) : [];
  const allComps = () => [...outComps, ...keptHelperComps, ...newHelpers];
  const newHelpers = [];
  const outWires = prev ? prev.wires.filter((w) => keptWireIds.has(w.id)).map(clone) : [];
  const outJunctions = prev ? prev.junctions.filter((j) => keptJunctionIds.has(j.id)).map(clone) : [];
  for (const c of outComps) {   // kept components: keep their extra fields (display...), refresh params and placement
    const p = prevComp.get(c.id);
    if (p && keptReal.has(c.id)) { const off = c.disabled, group = c.group, extra = {...clone(p), params: c.params, position: c.position, rotation: c.rotation, mirror: c.mirror}; Object.assign(c, extra); if (off) c.disabled = true; else delete c.disabled; if (group) c.group = group; else delete c.group; }
  }
  const counters = {component: {...(prev?.counters.component ?? {})}, wire: prev?.counters.wire ?? 0, junction: prev?.counters.junction ?? 0};
  const usedIds = new Set([...outComps, ...keptHelperComps].map((c) => c.id));
  const takeId = (prefix, preferred) => {
    if (preferred && !usedIds.has(preferred)) { usedIds.add(preferred); return preferred; }
    let n = counters.component[prefix] ?? 0;
    do n++; while (usedIds.has(prefix + n));
    counters.component[prefix] = n; usedIds.add(prefix + n); return prefix + n;
  };
  const labelNames = new Set(keptHelperComps.filter((c) => isLabelType(c.type)).map((c) => c.params[d_of(c.type).netLabel.param]));
  for (const c of outComps) if (isLabelType(c.type)) labelNames.add(c.params[d_of(c.type).netLabel.param]);
  for (const name of namedNets) labelNames.add(name);   // reserved: other nets never take these names

  /* ---------- 6. helpers (ground symbols, labels) and routing of the nets that are not kept ---------- */
  const bodyComps = () => [...outComps, ...keptHelperComps, ...newHelpers];
  const keptPolylines = outWires.map((w) => [w.from, ...[], w.to]);   // placeholder, filled below with absolute points
  const stateForPos = {components: bodyComps(), junctions: outJunctions, wires: outWires};
  const absPoints = (w) => { const a = endpointPosition(stateForPos, registry, w.from), b = endpointPosition(stateForPos, registry, w.to); return [a, ...w.vertices, b]; };
  void keptPolylines;
  const router = new GridRouter(registry, bodyComps(), {sizeOf, grid: G, margin: 280});
  if (routerKind === 'grid') router.addFixed(outWires.map(absPoints), -1);
  const boxes = new Map(bodyComps().map((c) => [c.id, boxOf(c, sizeOf(c))]));
  const fixedSegs = outWires.flatMap((w) => { const p = absPoints(w); return p.slice(1).map((q, i) => ({a: p[i], b: q})); });
  const collides = (box, margin) => {
    for (const b of boxes.values()) if (box.x0 < b.x1 + margin && b.x0 < box.x1 + margin && box.y0 < b.y1 + margin && b.y0 < box.y1 + margin) return true;
    for (const s of fixedSegs) {
      const x0 = Math.min(s.a.x, s.b.x), x1 = Math.max(s.a.x, s.b.x), y0 = Math.min(s.a.y, s.b.y), y1 = Math.max(s.a.y, s.b.y);
      if (x1 > box.x0 && x0 < box.x1 && y1 > box.y0 && y0 < box.y1) return true;
    }
    return false;
  };
  let wireSeq = 0, tagSeq = 0;
  const newWires = [], stubWires = [];
  const stats = {components: comps.size, placed: todo.length, kept: keptReal.size, nets: 0, netsKept: keptNets.length, netsRouted: 0, labelsAdded: 0, wiresKept: outWires.length};

  const addHelper = (type, name, preferredId) => {
    const d = d_of(type), params = Object.fromEntries(Object.entries(d.params ?? {}).map(([k, s]) => [k, s.default]));
    if (d.netLabel) params[d.netLabel.param] = name;
    return {id: takeId(d.prefix, preferredId), type, domainId: d.domainId, position: {x: 0, y: 0}, rotation: 0, mirror: false, params};
  };
  /** Places helper `h` so that its port faces pin `pin` (exit direction `dir`); returns the pin ref of the helper or null. */
  function placeStub(pin, h) {
    const d = d_of(h.type), hp = d.ports[0], size = sizeOf(h);
    const exit = portExit(registry, pin.comp, pin.port, boxes.get(pin.comp.id)), e = {x: exit.dir[0], y: exit.dir[1]};
    const cands = [];
    for (const rotation of [0, 90, 180, 270]) for (const mirror of [false, true]) {
      const probe = {...h, position: {x: 0, y: 0}, rotation, mirror}, box0 = boxOf(probe, size);
      const q = portExit(registry, probe, hp, box0), face = {x: q.dir[0], y: q.dir[1]};
      const penalty = (rotation ? 3 : 0) + (mirror ? 1 : 0);   // a turned label (straight stub) beats a one-bend stub (cost >= 7): no U-shaped detour around the pin
      for (const L of [20, 30, 40, 60, 80, 100, 120]) {
        // straight stub: helper pin at pin + e*L, helper facing back
        if (face.x === -e.x && face.y === -e.y) cands.push({rotation, mirror, at: {x: exit.pos.x + e.x * L, y: exit.pos.y + e.y * L}, cost: penalty + L / 10});
        // one-bend stub: helper pin at pin + e*L + s*perp*20, helper facing back along the perpendicular
        for (const s of [1, -1]) for (const M of [20, 30, 50, 70, 100]) {
          const perp = {x: Math.abs(e.y) * s, y: Math.abs(e.x) * s};
          if (face.x === -perp.x && face.y === -perp.y) cands.push({rotation, mirror, at: {x: exit.pos.x + e.x * L + perp.x * M, y: exit.pos.y + e.y * L + perp.y * M}, cost: penalty + L / 10 + 5 + (s < 0 ? 0.5 : 0) + M / 40});
        }
      }
    }
    cands.sort((a, b) => a.cost - b.cost);
    for (const cand of cands) {
      const probe = {...h, position: {x: 0, y: 0}, rotation: cand.rotation, mirror: cand.mirror};
      const off = transformPoint(hp.offset, cand.rotation, cand.mirror, {x: 0, y: 0});
      probe.position = {x: snapTo(cand.at.x - off.x, G), y: snapTo(cand.at.y - off.y, G)};
      const box = boxOf(probe, size);
      if (collides(box, 10)) continue;
      Object.assign(h, {position: probe.position, rotation: cand.rotation, mirror: cand.mirror});
      return true;
    }
    return false;
  }
  /** Connects two pin refs: grid router first (atomic), then pair router, then a plain L. Returns {wires?, ok}. */
  const stubNets = [];
  function connectStub(a, b) {
    const tag = ++tagSeq;
    if (routerKind === 'grid') {
      const r = router.routeNet(tag, [a, b]);
      if (r.ok) { stubNets.push(tag); return; }
    }
    pairWires([a, b]);
  }
  function pairWires(refs) {
    const pts = refs.map((r) => ({ref: r, pos: router.pinPos(r)}));
    const joined = [pts[0]];
    const obstacles = bodyComps().map((c) => ({...boxOf(c, sizeOf(c))})).map((b) => ({x: b.x0 + 1, y: b.y0 + 1, width: b.x1 - b.x0 - 2, height: b.y1 - b.y0 - 2}));
    const rest = pts.slice(1);
    const existing = [];
    while (rest.length) {
      let best = null;
      for (const p of rest) for (const q of joined) { const d = dist1(p.pos, q.pos); if (!best || d < best.d) best = {p, q, d}; }
      rest.splice(rest.indexOf(best.p), 1);
      const dirOf = (ref) => { const c = router.byId.get(ref.split('.')[0]), port = componentPorts(registry, c).find((x) => x.id === ref.split('.')[1]); const ex = portExit(registry, c, port, boxOf(c, sizeOf(c))); return {x: ex.dir[0], y: ex.dir[1]}; };
      const r = routeOrthogonal(best.q.pos, best.p.pos, {obstacles: obstacles.filter((o) => !(best.q.pos.x >= o.x && best.q.pos.x <= o.x + o.width && best.q.pos.y >= o.y && best.q.pos.y <= o.y + o.height) && !(best.p.pos.x >= o.x && best.p.pos.x <= o.x + o.width && best.p.pos.y >= o.y && best.p.pos.y <= o.y + o.height)), existingWires: existing, grid: G, startDir: dirOf(best.q.ref), endDir: dirOf(best.p.ref)});
      existing.push(r.points);
      const [ci, pi] = [best.q.ref.split('.'), best.p.ref.split('.')];
      newWires.push({from: {componentId: ci[0], portId: ci[1]}, to: {componentId: pi[0], portId: pi[1]}, vertices: r.points.slice(1, -1).map((p) => ({x: p.x, y: p.y}))});
      joined.push(best.p);
    }
  }
  const pinRefOfHelper = (h) => refOf(h.id, d_of(h.type).ports[0].id);
  const registerHelper = (h) => {
    newHelpers.push(h); boxes.set(h.id, boxOf(h, sizeOf(h))); router.addBody(h);
  };
  /** Plans a helper symbol for `pin` (placement found, box reserved, nothing routed yet); null when no free place exists. */
  function planStub(pin, type, name, preferredId) {
    const h = addHelper(type, name, preferredId);
    if (!placeStub(pin, h)) { if (globalThis.__dbg) console.log('nofit', pin.ref, type); usedIds.delete(h.id); return null; }
    boxes.set(h.id, boxOf(h, sizeOf(h)));
    return {pin, h};
  }
  const dropPlan = (pl) => { boxes.delete(pl.h.id); usedIds.delete(pl.h.id); };
  function commitStub(pl) { newHelpers.push(pl.h); router.addBody(pl.h); connectStub(pl.pin.ref, pinRefOfHelper(pl.h)); }
  function stubFor(pin, type, name, preferredId) {
    const pl = planStub(pin, type, name, preferredId);
    if (!pl) return false;
    commitStub(pl); return true;
  }
  const labelName = (net) => {
    if (namedNets.has(net.name)) return net.name;
    const base = /^[A-Za-z_]/.test(net.name) ? net.name.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 20) : `n${String(net.name).replace(/[^A-Za-z0-9_]/g, '_')}`.slice(0, 20);
    let name = base || 'n', k = 2;
    while (labelNames.has(name)) name = `${base}_${k++}`.slice(0, 24);
    labelNames.add(name);
    return name;
  };
  const domainOf = (pin) => pin.port.domain;
  const keptRefs = keptPin;

  // reference nets: a ground symbol per pin
  const poolByDomain = new Map();
  for (const g of groundPool) { const dom = d_of(g.type).ports[0].domain; if (!poolByDomain.has(dom)) poolByDomain.set(dom, []); poolByDomain.get(dom).push(g); }
  const netList = [...nets.values()].filter((n) => n.pins.length || n.grounds.length);
  stats.nets = netList.filter((n) => n.reference || n.pins.length > 1).length;
  const refNets = netList.filter((n) => n.reference);
  const keptNetNames = new Set(keptNets.map((k) => k.net.name));
  for (const n of refNets) {
    let touched = false;
    for (const pin of n.pins) {
      if (keptRefs.has(pin.ref)) continue;
      const type = groundTypes[domainOf(pin)];
      if (!type) { warnings.push(`${pin.ref}: sem símbolo de terra para o domínio ${domainOf(pin)}`); continue; }
      const pool = n.grounds.filter((g) => g.type === type && !usedIds.has(g.id));
      if (!stubFor(pin, type, '', pool[0]?.id)) warnings.push(`${pin.ref}: sem espaço para o símbolo de terra`);
      touched = true;
    }
    if (touched) stats.netsRouted++;
  }
  // signal / physical nets: shortest first; labels for long, backward or crossing nets
  const spanOf = (n) => { const ps = n.pins.map((p) => router.pinPos(p.ref)); return Math.max(...ps.map((p) => p.x)) - Math.min(...ps.map((p) => p.x)) + Math.max(...ps.map((p) => p.y)) - Math.min(...ps.map((p) => p.y)); };
  const isNamed = (n) => namedNets.has(n.name) && n.pins.length > 0;
  // priority classes (power > mechanical > thermal > signal): higher classes are routed first, in their order, and pay more for bends and crossings;
  // lower classes yield (accept a detour or a crossing of a higher class instead of pushing it aside). `options.priority === false` restores one class.
  const prioOn = options.priority !== false;
  const netClass = (n) => (prioOn ? n.pins.map((p) => portClass(p.port)).sort((a, b) => CLASS_RANK[a] - CLASS_RANK[b])[0] ?? 'signal' : 'power');
  const WEIGHTS = {power: {cross: 80, bend: 30}, mechanical: {cross: 50, bend: 24}, thermal: {cross: 30, bend: 16}, signal: {cross: 25, bend: 14}};
  const weightsOf = (n) => (prioOn ? WEIGHTS[netClass(n)] : null);
  const work = netList.filter((n) => !n.reference && (n.pins.length > 1 || isNamed(n)) && !keptNetNames.has(n.name)).map((n) => ({n, span: spanOf(n), rank: CLASS_RANK[netClass(n)]})).sort((a, b) => a.rank - b.rank || a.span - b.span);
  const labelCapable = (n) => {
    const kinds = new Set(n.pins.map((p) => (isPhysical(p.port) ? 'e' : 's')));
    if (kinds.size !== 1) return false;
    if (n.pins.some((p) => isTie(p.comp))) return false;   // the bar already is the node: wires to it, never labels
    // a shaft (rotational mechanical net) is never drawn with net labels, only with wire; unless the net was named by the user (namedNets)
    if (!isNamed(n) && n.pins.some((p) => p.port.domain === 'mechanical')) return false;
    return kinds.has('e') ? new Set(n.pins.map(domainOf)).size === 1 && labels.phys.has(n.pins[0].port.domain) : !!(labels.goto && labels.from);
  };
  const backward = (n) => {
    if (n.pins.some((p) => isPhysical(p.port))) return false;
    const drv = n.pins.filter((p) => p.port.kind === 'signal-out'), con = n.pins.filter((p) => p.port.kind === 'signal-in');
    return drv.some((d) => con.some((c) => router.pinPos(c.ref).x <= router.pinPos(d.ref).x));
  };
  function labelNet(n) {
    const name = labelName(n);
    const kinds = isPhysical(n.pins[0].port) ? 'phys' : 'sig';
    const plans = [];
    for (const pin of n.pins) {
      const type = kinds === 'phys' ? labels.phys.get(pin.port.domain) : (pin.port.kind === 'signal-out' ? labels.goto : labels.from);
      const pl = planStub(pin, type, name);
      if (!pl) { plans.forEach(dropPlan); if (!namedNets.has(name)) labelNames.delete(name); return false; }
      plans.push(pl);
    }
    for (const pl of plans) { commitStub(pl); stats.labelsAdded++; }
    return true;
  }
  /**
   * Wires of a net with busbars: every other pin goes to a tap of its own while there are free ones (the nearest), and each bar after the first is
   * wired to the one before. Returns lists of refs, each one tree of wires; null for a net without a busbar.
   */
  function tapGroups(n) {
    const bars = [...new Set(n.pins.filter((p) => isTie(p.comp)).map((p) => p.comp))];
    if (!bars.length) return null;
    const at = (p) => router.pinPos(p.ref), taps = n.pins.filter((p) => isTie(p.comp)), used = new Map();
    const nearest = (from, list) => {
      const free = list.filter((t) => !used.has(t.ref)), pool = free.length ? free : list;
      return pool.reduce((a, b) => (dist1(at(b), at(from)) < dist1(at(a), at(from)) ? b : a));
    };
    const join = (tap, ref) => used.set(tap.ref, [...(used.get(tap.ref) ?? [tap.ref]), ref]);
    bars.slice(1).forEach((bar, i) => { const a = nearest(taps.find((t) => t.comp === bar), taps.filter((t) => t.comp === bars[i])); const b = nearest(a, taps.filter((t) => t.comp === bar)); join(a, b.ref); used.set(b.ref, used.get(b.ref) ?? [b.ref]); });
    for (const p of n.pins) if (!isTie(p.comp)) join(nearest(p, taps), p.ref);
    return [...used.values()].filter((g) => g.length > 1);
  }
  for (const {n, span} of work) {
    stats.netsRouted++;
    const cap = labelCapable(n);
    if (isNamed(n) && cap) { if (labelNet(n)) continue; warnings.push(`rede ${n.name}: sem espaço para os rótulos com o nome da rede`); }
    if (n.pins.length < 2) continue;
    const taps = tapGroups(n);
    if (taps) {
      for (const g of taps) {
        const tag = ++tagSeq;
        if (routerKind === 'grid' && router.routeNet(tag, g, weightsOf(n)).ok) { stubNets.push(tag); continue; }
        if (routerKind === 'grid') warnings.push(`rede ${n.name}: sem rota livre; fios ortogonais simples (podem cruzar símbolos)`);
        pairWires(g);
      }
      continue;
    }
    if (cap && (span > labelThreshold || backward(n))) { if (labelNet(n)) continue; }
    const refs = n.pins.map((p) => p.ref);
    if (routerKind === 'grid') {
      const tag = ++tagSeq, r = router.routeNet(tag, refs, weightsOf(n));
      if (r.ok && !(cap && r.crossings > maxCrossings)) { stubNets.push(tag); continue; }
      if (r.ok) router.undo(tag);
      if (cap && labelNet(n)) continue;
      if (r.ok) { const again = router.routeNet(++tagSeq, refs, weightsOf(n)); if (again.ok) { stubNets.push(tagSeq); continue; } }
      warnings.push(`rede ${n.name}: sem rota livre; fios ortogonais simples (podem cruzar símbolos)`);
    }
    pairWires(refs);
  }

  /* ---------- 7. assemble ---------- */
  const built = router.build({wireStart: 0, junctionStart: 0});
  let wn = Math.max(counters.wire, ...outWires.map((w) => Number(/^W(\d+)$/.exec(w.id)?.[1] ?? 0)), 0);
  let jn = Math.max(counters.junction, ...outJunctions.map((j) => Number(/^J(\d+)$/.exec(j.id)?.[1] ?? 0)), 0);
  const jmap = new Map();
  for (const j of built.junctions) { const id = `J${++jn}`; jmap.set(j.id, id); outJunctions.push({id, position: j.position}); }
  const fixEp = (e) => (e.junctionId !== undefined ? {junctionId: jmap.get(e.junctionId)} : e);
  const drawnNow = new Set();
  for (const w of [...built.wires, ...newWires]) { const id = `W${++wn}`; drawnNow.add(id); outWires.push({id, from: fixEp(w.from), to: fixEp(w.to), vertices: w.vertices}); }
  const documentJSON0 = {
    format: FORMAT, version: FORMAT_VERSION, domain: options.domain ?? prev?.domain ?? outComps[0]?.domainId ?? null,
    components: allComps(), junctions: outJunctions, wires: outWires, meta: clone(options.meta ?? prev?.meta ?? {}),
    counters: {component: counters.component, wire: wn, junction: jn}
  };
  // wires drawn now that leave one pin together and part later: the branch point (dot) goes where they part, not on the pin
  const documentJSON1 = splitSharedRuns(documentJSON0, registry, {only: drawnNow}).state;
  // a wire keeps one grid step from the pins it does not end at (see wire-clearance.js)
  const documentJSON = clearPinsFromWires(documentJSON1, registry, {only: drawnNow, grid: G, bodyOf: (c) => { const b = boxOf(c, sizeOf(c)); return {x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0}; }}).state;
  for (const c of documentJSON.components) {   // component counters follow the ids in use
    const d = d_of(c.type), m = new RegExp(`^${d.prefix}(\\d+)$`).exec(c.id);
    if (m) documentJSON.counters.component[d.prefix] = Math.max(documentJSON.counters.component[d.prefix] ?? 0, Number(m[1]));
  }
  // verification: the editor's own connectivity must equal the netlist
  const {state} = fromJSON(documentJSON, registry);
  assertConnectivity(state, registry, nets, groundSet, refNames);
  const m = layoutMetrics(state, registry);
  Object.assign(stats, {wires: m.wires, junctions: m.junctions, crossings: m.crossings, length: m.length, bends: m.bends, pinsOnWire: m.pinsOnWire, shaftsOpen, warnings: warnings.length});
  return {document: documentJSON, stats, warnings};

  /* ---------------------------------------------------------------------------------------------------------------- */
  /** Layered placement of every component of `list` (no component has a known position). */
  function fullPlacement(list) {
    const idsList = list.map((c) => c.id), index = new Map(idsList.map((id, i) => [id, i]));
    const succ = new Map(idsList.map((id) => [id, []])), adj = new Map(idsList.map((id) => [id, []]));
    const link = (a, b, kind, via) => { if (a === b) return; succ.get(a).push({to: b, kind, via}); };
    const physAdj = new Map(idsList.map((id) => [id, new Set()]));
    for (const n of nets.values()) {
      if (n.reference) continue;
      const pins = n.pins.filter((p) => index.has(p.comp.id));
      if (pins.length < 2) continue;
      if (isPhysical(pins[0].port)) {
        for (const p of pins) for (const q of pins) if (p.comp.id !== q.comp.id) { physAdj.get(p.comp.id).add(q.comp.id); }
      } else {
        const drv = pins.filter((p) => p.port.kind === 'signal-out'), con = pins.filter((p) => p.port.kind === 'signal-in');
        for (const d of drv) for (const c of con) link(d.comp.id, c.comp.id, 'sig', n.name);
      }
      for (const p of pins) for (const q of pins) if (p.comp.id !== q.comp.id) adj.get(p.comp.id).push({to: q.comp.id, a: p, b: q});
    }
    // physical clusters: BFS tree from the seed (highest priority, then netlist order)
    const prio = options.seedPriority ?? (() => 0);
    const seen = new Set();
    const order = [...idsList].sort((a, b) => prio(comps.get(b)) - prio(comps.get(a)) || index.get(a) - index.get(b));
    for (const s of order) {
      if (seen.has(s) || !physAdj.get(s).size) continue;
      seen.add(s);
      const q = [s];
      for (let h = 0; h < q.length; h++) {
        const u = q[h];
        for (const v of [...physAdj.get(u)].sort((a, b) => index.get(a) - index.get(b))) if (!seen.has(v)) { seen.add(v); link(u, v, 'phys', ''); q.push(v); }
      }
    }
    // cycle removal: DFS from the sources, physical edges first; back edges are dropped
    const indeg = new Map(idsList.map((id) => [id, 0]));
    for (const [, es] of succ) for (const e of es) indeg.set(e.to, indeg.get(e.to) + 1);
    const state = new Map(), kept = new Map(idsList.map((id) => [id, []]));
    const roots = [...idsList.filter((id) => !indeg.get(id)), ...idsList.filter((id) => indeg.get(id))];
    const finish = [];
    for (const r of roots) {
      if (state.has(r)) continue;
      const stack = [{id: r, es: [...succ.get(r)].sort((a, b) => (a.kind === 'phys' ? 0 : 1) - (b.kind === 'phys' ? 0 : 1)), i: 0}];
      state.set(r, 1);
      while (stack.length) {
        const top = stack.at(-1);
        if (top.i >= top.es.length) { state.set(top.id, 2); finish.push(top.id); stack.pop(); continue; }
        const e = top.es[top.i++];
        const st = state.get(e.to);
        if (st === 1) continue;               // back edge: feedback, dropped
        kept.get(top.id).push(e.to);
        if (st === undefined) { state.set(e.to, 1); stack.push({id: e.to, es: [...succ.get(e.to)].sort((a, b) => (a.kind === 'phys' ? 0 : 1) - (b.kind === 'phys' ? 0 : 1)), i: 0}); }
      }
    }
    const layer = new Map(idsList.map((id) => [id, 0]));
    for (const id of [...finish].reverse()) for (const to of kept.get(id)) layer.set(to, Math.max(layer.get(to), layer.get(id) + 1));
    const cols = [];
    for (const id of idsList) { const l = layer.get(id); (cols[l] ??= []).push(id); }
    const size = new Map(list.map((c) => [c.id, sizeOf(c)]));
    const GAPX = 150, GAPY = 80;
    // pin offsets used to align neighbours: first pin of the connecting net
    const pinY = (c, ref) => { const pid = ref.split('.')[1]; const p = portList(c).find((q) => q.id === pid); return p ? p.offset.y : 0; };
    const y = new Map();
    for (const col of cols) { if (!col) continue; let cur = 40; for (const id of col) { y.set(id, cur); cur += size.get(id).H + GAPY; } }
    const targetY = (id, dirSign) => {
      const c = comps.get(id), ts = [];
      for (const e of adj.get(id)) {
        if ((layer.get(e.to) - layer.get(id)) * dirSign <= 0) continue;   // dirSign=-1: neighbours on the left
        const nb = comps.get(e.to);
        ts.push(y.get(e.to) + pinY(nb, e.b.ref) - pinY(c, e.a.ref));
      }
      return ts.length ? ts.reduce((a, b) => a + b, 0) / ts.length : null;
    };
    const restack = (col, dirSign) => {
      const t = new Map(col.map((id) => [id, targetY(id, dirSign) ?? y.get(id)]));
      col.sort((a, b) => t.get(a) - t.get(b) || index.get(a) - index.get(b));
      let cur = -Infinity;
      for (const id of col) { const v = Math.max(t.get(id), cur); y.set(id, snapTo(v, G)); cur = snapTo(v, G) + size.get(id).H + GAPY; }
    };
    for (let it = 0; it < 4; it++) {
      for (let l = 1; l < cols.length; l++) if (cols[l]) restack(cols[l], -1);
      for (let l = cols.length - 2; l >= 0; l--) if (cols[l]) restack(cols[l], 1);
    }
    for (let l = 1; l < cols.length; l++) if (cols[l]) restack(cols[l], -1);
    let minY = Infinity;
    for (const id of idsList) minY = Math.min(minY, y.get(id));
    let x = 40;
    cols.forEach((col) => {
      if (!col) return;
      const w = Math.max(...col.map((id) => size.get(id).W));
      for (const id of col) placement.set(id, {x: snapTo(x + (w - size.get(id).W) / 2, G), y: snapTo(y.get(id) - minY + 60, G), rotation: 0, mirror: false});
      x += w + GAPX;
    });
  }
  /**
   * Orientation of the components placed here (never those imposed by the caller or kept from `previous`): after the position is known, each one
   * takes the rotation / mirror (8 in all, about its pivot) that makes the wires to the other pins of its nets shortest and straightest: a pin
   * whose exit points away from its neighbour costs a U turn, a neighbour off the pin's axis costs a bend. The change must clear a margin, keep the
   * pins on the grid and not overlap another body; two sweeps let neighbours settle. `options.orient === false` turns it off.
   */
  function orientComponents(list) {
    const BEND = 20, UTURN = 70, MARGIN = 15;
    const sz = (c) => sizeOf(c);
    const pinsOf = (c) => portList(c).filter((p) => pinInfo.get(refOf(c.id, p.id)));
    const placedOf = (c, pl) => ({...c, position: {x: pl.x, y: pl.y}, rotation: pl.rotation, mirror: pl.mirror});
    const cost = (c, pl) => {
      const pc = placedOf(c, pl), box = boxOf(pc, sz(c));
      let total = 0;
      for (const port of pinsOf(c)) {
        const net = pinInfo.get(refOf(c.id, port.id));
        if (net.reference) continue;
        const ex = portExit(registry, pc, port, box);
        let best = null;
        for (const q of net.pins) {
          if (q.comp.id === c.id || !placement.has(q.comp.id)) continue;
          const qp = placement.get(q.comp.id), qc = placedOf(q.comp, qp);
          const t = transformPoint(q.port.offset, qc.rotation, qc.mirror, qc.position), dx = t.x - ex.pos.x, dy = t.y - ex.pos.y, d = Math.abs(dx) + Math.abs(dy);
          if (!best || d < best.d) best = {d, dx, dy};
        }
        if (!best) continue;
        const along = ex.dir[0] * best.dx + ex.dir[1] * best.dy, across = Math.abs(ex.dir[0] * best.dy) + Math.abs(ex.dir[1] * best.dx);
        total += best.d + (along < 0 ? UTURN : 0) + (across > 0 ? BEND : 0);
      }
      return total;
    };
    for (let sweep = 0; sweep < 2; sweep++) {
      for (const c of list) {
        const base = placement.get(c.id), desc = registry.getType(c.type);
        // dynamic ports are turned only while they are the descriptor's default ones (placementAfter works on those)
        if ((desc.dynamicPorts && JSON.stringify(desc.portsFor(c.params ?? {})) !== JSON.stringify(desc.ports)) || desc.netLabel || !pinsOf(c).length) continue;
        const others = [...placement.entries()].filter(([id]) => id !== c.id).map(([id, p]) => boxOf(placedOf(comps.get(id), p), sz(comps.get(id))));
        let best = {pl: base, cost: cost(c, base)};
        const start = best.cost;
        for (const mirror of [false, true]) for (const rot of [0, 90, 180, 270]) {
          if (mirror === base.mirror && rot === base.rotation) continue;
          let q = {position: {x: base.x, y: base.y}, rotation: base.rotation, mirror: base.mirror};
          try {
            if (mirror !== base.mirror) q = placementAfter(desc, q, 'mirror');
            const turn = (rot - q.rotation + 360) % 360;
            if (turn) q = placementAfter(desc, q, {rotate: turn});
          } catch { continue; }
          const pl = {x: q.position.x, y: q.position.y, rotation: q.rotation, mirror: q.mirror};
          if (pl.rotation !== rot || pl.mirror !== mirror) continue;
          const pc = placedOf(c, pl), box = boxOf(pc, sz(c));
          if (!portList(c).every((port) => { const w = transformPoint(port.offset, pl.rotation, pl.mirror, pc.position); return w.x % G === 0 && w.y % G === 0; })) continue;
          if (others.some((o) => box.x0 < o.x1 + 20 && o.x0 < box.x1 + 20 && box.y0 < o.y1 + 20 && o.y0 < box.y1 + 20)) continue;
          const k = cost(c, pl);
          if (k < best.cost) best = {pl, cost: k};
        }
        if (best.pl !== base && start - best.cost > MARGIN) placement.set(c.id, best.pl);
      }
    }
  }
  /**
   * Shafts do not bend (a rotational wire is a straight segment between collinear pins; a gearbox is what turns the direction). After placement and
   * orientation, every two-pin mechanical net between components placed here is made straight: starting from a component that stays put, its neighbour
   * across the shaft takes the orientation (only when `options.orient === true`) and the distance along the shaft that put the two pins on one line facing
   * each other, without overlapping another body or having a body on the segment. Chains and 90-degree gearboxes follow link by link. A shaft that cannot
   * be aligned (pins already placed by the caller or by `previous`, a net of three or more pins, a loop) stays as it is and gets a warning.
   */
  function alignShafts(list) {
    const movable = new Set(list.map((c) => c.id)), isMech = (p) => p.port.domain === 'mechanical';
    const links = [];
    for (const n of nets.values()) {
      if (n.reference || n.pins.length < 2 || !n.pins.every(isMech)) continue;
      const pins = n.pins;
      if (pins.length === 2 && pins[0].comp.id !== pins[1].comp.id) links.push({net: n, pins});
      else { shaftsOpen++; warnings.push(`rede ${n.name}: eixo com ${pins.length} pinos não pode ser traçado sem curvas`); }
    }
    if (!links.length) return;
    const placedOf = (c, pl) => ({...c, position: {x: pl.x, y: pl.y}, rotation: pl.rotation, mirror: pl.mirror});
    const exitOf = (c, port, pl) => { const pc = placedOf(c, pl); return portExit(registry, pc, port, boxOf(pc, sizeOf(c))); };
    const anchored = new Set([...comps.keys()].filter((id) => !movable.has(id)));
    const touched = new Set(links.flatMap((l) => l.pins.map((p) => p.comp.id)));
    const pending = new Set(links);
    const attach = (a, b) => {   // a: anchored pin, b: pin of the component to move
      const ca = a.comp, cb = b.comp, ea = exitOf(ca, a.port, placement.get(ca.id));
      const base = placement.get(cb.id), desc = registry.getType(cb.type);
      const cur = exitOf(cb, b.port, base), Lcur = (cur.pos.x - ea.pos.x) * ea.dir[0] + (cur.pos.y - ea.pos.y) * ea.dir[1] + (options.shaftSlack ?? 0);
      const orients = [{pl: base, change: 0}];
      if (options.orient === true && !(desc.dynamicPorts && JSON.stringify(desc.portsFor(cb.params ?? {})) !== JSON.stringify(desc.ports))) {
        for (const mirror of [false, true]) for (const rot of [0, 90, 180, 270]) {
          if (mirror === base.mirror && rot === base.rotation) continue;
          let q = {position: {x: base.x, y: base.y}, rotation: base.rotation, mirror: base.mirror};
          try {
            if (mirror !== base.mirror) q = placementAfter(desc, q, 'mirror');
            const turn = (rot - q.rotation + 360) % 360;
            if (turn) q = placementAfter(desc, q, {rotate: turn});
          } catch { continue; }
          if (q.rotation === rot && q.mirror === mirror) orients.push({pl: {x: q.position.x, y: q.position.y, rotation: rot, mirror}, change: 1});
        }
      }
      const others = [...placement.entries()].filter(([id]) => id !== cb.id).map(([id, p]) => boxOf(placedOf(comps.get(id), p), sizeOf(comps.get(id))));
      const cands = [];
      for (const o of orients) {
        const eb = exitOf(cb, b.port, o.pl);
        if (eb.dir[0] !== -ea.dir[0] || eb.dir[1] !== -ea.dir[1]) continue;
        for (let L = 40; L <= 400; L += G) {
          const tx = ea.pos.x + ea.dir[0] * L, ty = ea.pos.y + ea.dir[1] * L, dx = tx - eb.pos.x, dy = ty - eb.pos.y;
          if (dx % G || dy % G) continue;
          cands.push({pl: {x: o.pl.x + dx, y: o.pl.y + dy, rotation: o.pl.rotation, mirror: o.pl.mirror}, cost: o.change * 30 + Math.abs(L - Math.max(40, Lcur)) / 10 + (Math.abs(dx) + Math.abs(dy)) / 40, a: ea.pos, bpos: {x: tx, y: ty}});
        }
      }
      cands.sort((u, v) => u.cost - v.cost);
      for (const k of cands) {
        const box = boxOf(placedOf(cb, k.pl), sizeOf(cb));
        if (others.some((o) => box.x0 < o.x1 + 20 && o.x0 < box.x1 + 20 && box.y0 < o.y1 + 20 && o.y0 < box.y1 + 20)) continue;
        const sx0 = Math.min(k.a.x, k.bpos.x), sx1 = Math.max(k.a.x, k.bpos.x), sy0 = Math.min(k.a.y, k.bpos.y), sy1 = Math.max(k.a.y, k.bpos.y);
        if (others.some((o) => o.x0 < sx1 && sx0 < o.x1 && o.y0 < sy1 && sy0 < o.y1)) continue;   // another body on the shaft
        placement.set(cb.id, k.pl);
        return true;
      }
      return false;
    };
    for (;;) {
      let progress = false;
      for (const l of [...pending]) {
        const [p, q] = l.pins, ap = anchored.has(p.comp.id), aq = anchored.has(q.comp.id);
        if (ap && aq) { pending.delete(l); if (!shaftStraight(p, q)) { shaftsOpen++; warnings.push(`rede ${l.net.name}: eixo entre ${p.ref} e ${q.ref} não pôde ser alinhado (componentes fixos)`); } continue; }
        if (!ap && !aq) continue;
        const [a, b] = ap ? [p, q] : [q, p];
        pending.delete(l); progress = true;
        if (attach(a, b)) anchored.add(b.comp.id);
        else { anchored.add(b.comp.id); shaftsOpen++; warnings.push(`rede ${l.net.name}: sem espaço para alinhar o eixo entre ${a.ref} e ${b.ref}`); }
      }
      if (progress) continue;
      // nothing is anchored in the remaining chains: the first component (netlist order) stays and the others follow
      const next = [...pending][0];
      if (!next) break;
      anchored.add(next.pins[0].comp.id);
    }
    void touched;
    function shaftStraight(p, q) {
      const a = exitOf(p.comp, p.port, placement.get(p.comp.id)), b = exitOf(q.comp, q.port, placement.get(q.comp.id));
      return (a.pos.x === b.pos.x || a.pos.y === b.pos.y) && a.dir[0] === -b.dir[0] && a.dir[1] === -b.dir[1];
    }
  }
  /** Places components next to the neighbours that already have a position. */
  function incrementalPlacement(list) {
    const size = (c) => sizeOf(c);
    const placedBoxes = () => [...placement.entries()].map(([id, p]) => boxOf({position: {x: p.x, y: p.y}, rotation: p.rotation, mirror: p.mirror}, size(comps.get(id))));
    const pending = new Set(list.map((c) => c.id));
    const neighbours = (c) => {
      const out = [];
      for (const n of nets.values()) {
        if (n.reference) continue;
        const mine = n.pins.filter((p) => p.comp.id === c.id);
        if (!mine.length) continue;
        for (const q of n.pins) if (q.comp.id !== c.id && placement.has(q.comp.id)) out.push({q, mine: mine[0]});
      }
      return out;
    };
    const anchorOf = (c) => {
      const nb = neighbours(c);
      if (!nb.length) return null;
      let sx = 0, sy = 0;
      for (const {q, mine} of nb) {
        const o = comps.get(q.comp.id), p = placement.get(o.id), ob = {W: size(o).W, H: size(o).H};
        const qpos = q.port.offset;
        const left = mine.port.kind === 'signal-in' || (mine.port.kind === 'electrical' && true);
        const dx = mine.port.kind === 'signal-out' && q.port.kind === 'signal-in' ? -(size(c).W + 120) : (left ? ob.W + 120 : ob.W + 120);
        sx += p.x + dx; sy += p.y + qpos.y - mine.port.offset.y;
      }
      return {x: sx / nb.length, y: sy / nb.length};
    };
    const order = [...list];
    const remaining = new Set(order.map((c) => c.id));
    while (remaining.size) {
      // pick the pending component with the most placed neighbours first
      let best = null;
      for (const c of order) { if (!remaining.has(c.id)) continue; const nb = neighbours(c).length; if (!best || nb > best.nb) best = {c, nb}; }
      const c = best.c;
      remaining.delete(c.id);
      const sz = size(c), anchor = anchorOf(c) ?? (() => { const bs = placedBoxes(); return {x: Math.min(...bs.map((b) => b.x0)), y: Math.max(...bs.map((b) => b.y1)) + 80}; })();
      const bs = placedBoxes(), ax = snapTo(anchor.x, G), ay = snapTo(anchor.y, G);
      const free = (x, y) => {
        const b = boxOf({position: {x, y}, rotation: 0, mirror: false}, sz), m = 50;
        for (const o of bs) if (b.x0 < o.x1 + m && o.x0 < b.x1 + m && b.y0 < o.y1 + m && o.y0 < b.y1 + m) return false;
        for (const s of fixedWireSegs()) { const x0 = Math.min(s.a.x, s.b.x), x1 = Math.max(s.a.x, s.b.x), y0 = Math.min(s.a.y, s.b.y), y1 = Math.max(s.a.y, s.b.y); if (x1 > b.x0 - 10 && x0 < b.x1 + 10 && y1 > b.y0 - 10 && y0 < b.y1 + 10) return false; }
        return true;
      };
      let found = null;
      for (let r = 0; r <= 4000 && !found; r += G) {
        let bestD = Infinity;
        for (let dx = -r; dx <= r; dx += G) for (const dy of (Math.abs(dx) === r ? range(-r, r, G) : [-r, r])) {
          const d = Math.hypot(dx, dy * 1.2);
          if (d < bestD && free(ax + dx, ay + dy)) { bestD = d; found = {x: ax + dx, y: ay + dy}; }
        }
      }
      placement.set(c.id, {x: (found ?? {x: ax, y: ay}).x, y: (found ?? {x: ax, y: ay}).y, rotation: 0, mirror: false});
      pending.delete(c.id);
    }
  }
  function range(a, b, step) { const out = []; for (let v = a; v <= b; v += step) out.push(v); return out; }
  function fixedWireSegs() {
    // wires of surviving nets, evaluated lazily (after `outWires` exists)
    if (!prev) return [];
    const st = {components: prev.components, junctions: prev.junctions, wires: prev.wires.filter((w) => keptWireIds.has(w.id))};
    return st.wires.flatMap((w) => { const a = endpointPosition(prev, registry, w.from), b = endpointPosition(prev, registry, w.to); const p = [a, ...w.vertices, b]; return p.slice(1).map((q, i) => ({a: p[i], b: q})); });
  }
}

/** Asserts that the nets computed from the document are the nets of the netlist; throws Error('auto-layout: ...') otherwise. */
export function assertConnectivity(state, registry, nets, groundSet, refNames) {
  const computed = computeNets(state, registry), group = new Map();   // real pin ref -> logical group
  for (const n of nets.values()) for (const p of n.pins) group.set(p.ref, n.reference ? `@ref:${p.port.domain}` : `net:${n.name}`);
  const problems = [];
  const have = new Map();
  for (const cn of computed) {
    const pins = cn.ports.map((p) => refOf(p.componentId, p.portId)).filter((r) => group.has(r));
    const groups = new Set(pins.map((r) => group.get(r)));
    if (groups.size > 1) problems.push(`rede fundida: ${pins.join(' ')}`);
    const hasGround = cn.ports.some((p) => groundSet.has(state.components.find((c) => c.id === p.componentId)?.type));
    for (const r of pins) have.set(r, {net: cn.id, ground: hasGround});
  }
  for (const n of nets.values()) {
    const pins = n.pins.map((p) => p.ref);
    if (n.reference) { for (const p of n.pins) if (groundSet.size && Object.values({}).length === 0 && p.port.kind === 'electrical' && !have.get(p.ref)?.ground) problems.push(`pino sem terra: ${p.ref}`); }
    else if (pins.length > 1) { const ids = new Set(pins.map((r) => have.get(r)?.net)); if (ids.size !== 1 || ids.has(undefined)) problems.push(`rede ${n.name} não conectada: ${pins.join(' ')}`); }
  }
  void refNames;
  if (problems.length) throw new Error(`auto-layout: conectividade difere da netlist: ${problems.slice(0, 5).join('; ')}`);
}
