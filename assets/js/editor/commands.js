// Command stack of the generic visual editor (experimental, no app consumer yet). Pure logic, no DOM.
// Every mutation goes through a command: a pure reducer (state) -> {state, result}. History keeps
// immutable before/after snapshots (structurally shared), so undo restores the exact previous state.
import {EditorError, ROTATIONS, checkComponentId, checkConnection, checkParamValue, checkPoint, nextId,
  normalizeEndpoint, resolveParams, checkLabelName, placementAfter, TILTABLE, checkDisplay, WIRE_PREFIX, JUNCTION_PREFIX, endpointPosition, endpointKey, validateState, transformVector, linkedGroup, descriptorPorts, componentPorts, computeNets, checkNetPorts, adaptConnection, coincidentPortPairs, canDisable, isGroupName} from './document.js?v=1.1.183';
import {SEP_REGION_TYPE} from './regions.js?v=1.1.183';
import {seriesPlacement} from './series-insert.js?v=1.1.183';
import {followEnds, locateOnPath, moveSegment, moveVertex, orthogonalizePath, samePoint, simplifyPath} from './wire-geometry.js?v=1.1.183';

export const DEFAULT_LIMIT = 500;
const fail = (code, message, details) => { throw new EditorError(code, message, details); };
const isInt = Number.isSafeInteger;

function idList(state, ids, what = 'componente') {
  const list = Array.isArray(ids) ? ids : [ids];
  if (!list.length) fail('empty-selection', 'Seleção vazia.');
  const set = new Set();
  for (const id of list) {
    if (!state.components.some((c) => c.id === id)) fail('unknown-component', `Componente "${id}" inexistente.`, {id});
    set.add(id);
  }
  return set;
}
/** Região SEP: um componente removido deixa de constar em `members` (a associação é por id, e um id ausente seria um membro inexistente). */
function pruneRegionMembers(components, gone) {
  return components.map((c) => {
    if (c.type !== SEP_REGION_TYPE) return c;
    let list; try { list = JSON.parse(c.params.members ?? '[]'); } catch { return c; }
    const kept = list.filter((m) => !gone.has(m));
    return kept.length === list.length ? c : {...c, params: {...c.params, members: JSON.stringify(kept)}};
  });
}
const sameVerts = (a, b) => a.length === b.length && a.every((p, i) => samePoint(p, b[i]));
const intOr = (v, what) => { if (!isInt(v)) fail('invalid-point', `${what} deve ser inteiro (grade).`); return v; };
const mapComponents = (state, set, fn) => ({...state, components: state.components.map((c) => set.has(c.id) ? fn(c) : c)});

/**
 * Create a command stack bound to a document.
 * Commands throw EditorError (state and history unchanged) on invalid input; use `doc.checkConnection`
 * for a non-throwing pre-check of wires. Options: {limit=500, onListenerError} (listener exceptions are isolated and reported there).
 */
export function createCommandStack(doc, {limit = DEFAULT_LIMIT, onListenerError = (e) => console.error(e)} = {}) {
  if (!Number.isInteger(limit) || limit < 1) fail('invalid-limit', 'limit deve ser inteiro >= 1.');
  const registry = doc.registry;

  // ----- wire model helpers (pure over states) -----
  const pos = (s, e) => endpointPosition(s, registry, e);
  const fullPts = (s, w) => [pos(s, w.from), ...w.vertices, pos(s, w.to)];
  const findWire = (s, id) => { const w = s.wires.find((x) => x.id === id); if (!w) fail('unknown-wire', `Fio "${id}" inexistente.`, {id}); return w; };
  const withWire = (s, w) => ({...s, wires: s.wires.map((x) => x.id === w.id ? w : x)});
  const mapVerts = (pts) => pts.slice(1, -1);

  /** Rubber-band: wires whose ends sit on moved components / junctions follow with minimal change. */
  function followWires(prev, next, {components = new Set(), junctions = new Set(), origin = null}) {   // origin: Map(wire in `next` -> the same wire in `prev`, when an end changed port
    const moved = (e) => (e.componentId !== undefined && components.has(e.componentId)) || (e.junctionId !== undefined && junctions.has(e.junctionId));
    let changed = false;
    const wires = next.wires.map((w) => {
      if (!moved(w.from) && !moved(w.to)) return w;
      const oldPts = fullPts(prev, origin?.get(w) ?? w), a = pos(next, w.from), b = pos(next, w.to);
      let pts = followEnds(oldPts, a, b);
      // A straight branch whose end is a junction that travelled: keep it arriving along its own axis (a Z), instead of an L whose last leg runs
      // along the through line and would meet it away from the dot.
      if (oldPts.length === 2 && pts.length === 3 && (moved(w.from) !== moved(w.to)) && (w.from.junctionId !== undefined || w.to.junctionId !== undefined)) {
        const [o0, o1] = oldPts, vert = o0.x === o1.x;
        const flip = vert ? a.y !== b.y : a.x !== b.x;
        if (flip && (vert ? a.x !== b.x : a.y !== b.y)) {
          pts = vert ? [a, {x: a.x, y: Math.round((a.y + b.y) / 2)}, {x: b.x, y: Math.round((a.y + b.y) / 2)}, b]
                     : [a, {x: Math.round((a.x + b.x) / 2), y: a.y}, {x: Math.round((a.x + b.x) / 2), y: b.y}, b];
          pts = simplifyPath(pts);
        }
      }
      if (!pts.every((p, i) => i === 0 || p.x === pts[i - 1].x || p.y === pts[i - 1].y)) pts = orthogonalizePath(pts);
      const vertices = mapVerts(pts);
      if (sameVerts(vertices, w.vertices)) return w;
      changed = true;
      return {...w, vertices};
    });
    return changed ? {...next, wires} : next;
  }

  /**
   * Junctions that travel with a translated set of components: those where MORE than half of the attached wire ends lead to something that moves
   * (a moved component's pin, or another junction that moves; iterated to a fixpoint). A junction left behind while the wires on both sides of it
   * go with the blocks would end up off the line it belongs to, joined by a spurious stub; a branch to a component that stays just re-routes.
   */
  function junctionsMovingWith(s, components) {
    const moving = new Set();
    for (let grew = true; grew;) {
      grew = false;
      for (const j of s.junctions) {
        if (moving.has(j.id)) continue;
        let total = 0, go = 0;
        for (const w of s.wires) {
          for (const [e, o] of [[w.from, w.to], [w.to, w.from]]) {
            if (e.junctionId !== j.id) continue;
            total++;
            if ((o.componentId !== undefined && components.has(o.componentId)) || (o.junctionId !== undefined && o.junctionId !== j.id && moving.has(o.junctionId))) go++;
          }
        }
        if (go * 2 > total) { moving.add(j.id); grew = true; }
      }
    }
    return moving;
  }

  const degreeOf = (s, jid) => s.wires.reduce((n, w) => n + (w.from.junctionId === jid) + (w.to.junctionId === jid), 0);
  /**
   * Pins that were connected only by touching (coincidence) and are pulled apart by moving one of the components keep their connection: a wire
   * is drawn between them (orthogonal, one elbow if needed). Pairs that still touch, pairs inside the moved set and pairs already joined by a
   * wire are left alone; a pair the domain would refuse to wire is skipped.
   */
  function keepTouchingConnections(prev, next, moving) {
    let s = next;
    for (const {a, b} of coincidentPortPairs(prev, registry)) {
      if (moving.has(a.componentId) === moving.has(b.componentId)) continue;
      const pa = pos(s, a), pb = pos(s, b);
      if (!pa || !pb || samePoint(pa, pb)) continue;
      const same = (e, x) => e.componentId === x.componentId && e.portId === x.portId;
      if (s.wires.some((w) => (same(w.from, a) && same(w.to, b)) || (same(w.from, b) && same(w.to, a)))) continue;
      if (!checkConnection(s, registry, a, b).ok) continue;
      const n = nextId(s, 'wire', WIRE_PREFIX);
      s = {...s, counters: {...s.counters, wire: n.n}, wires: [...s.wires, {id: n.id, from: {...a}, to: {...b}, vertices: mapVerts(orthogonalizePath([pa, pb], 'h'))}]};
    }
    return s;
  }
  /**
   * Tidy junctions touched by a removal: degree 0 -> removed; degree 1 -> the wire end becomes a free point;
   * degree 2 -> the two wires merge into one (path simplified) unless that would duplicate/loop. Others untouched.
   */
  function tidyJunctions(s, ids) {
    for (const jid of ids) {
      const j = s.junctions.find((x) => x.id === jid);
      if (!j) continue;
      const deg = degreeOf(s, jid);
      if (deg === 0) { s = {...s, junctions: s.junctions.filter((x) => x.id !== jid)}; continue; }
      if (deg === 1) {
        const free = {point: {x: j.position.x, y: j.position.y}};
        s = {...s, junctions: s.junctions.filter((x) => x.id !== jid), wires: s.wires.map((w) => ({...w,
          from: w.from.junctionId === jid ? free : w.from, to: w.to.junctionId === jid ? free : w.to}))};
        continue;
      }
      if (deg !== 2) continue;
      const [w1, w2] = s.wires.filter((w) => w.from.junctionId === jid || w.to.junctionId === jid);
      const p1 = fullPts(s, w1), p2 = fullPts(s, w2);
      const in1 = w1.to.junctionId === jid, in2 = w2.from.junctionId === jid;
      const a = in1 ? w1.from : w1.to, b = in2 ? w2.to : w2.from;
      const ka = endpointKey(a), kb = endpointKey(b);
      if (ka && ka === kb) continue;
      if (ka && kb && s.wires.some((w) => w !== w1 && w !== w2 && (() => { const x = endpointKey(w.from), y = endpointKey(w.to); return x && y && [x, y].sort().join('|') === [ka, kb].sort().join('|'); })())) continue;
      const left = in1 ? p1.slice(0, -1) : p1.slice(1).reverse();      // a ... (before J)
      const right = in2 ? p2.slice(1) : p2.slice(0, -1).reverse();     // (after J) ... b
      const pts = simplifyPath([...left, {x: j.position.x, y: j.position.y}, ...right]);
      s = {...s, junctions: s.junctions.filter((x) => x.id !== jid),
        wires: s.wires.filter((w) => w !== w2).map((w) => w === w1 ? {id: w1.id, from: a, to: b, vertices: mapVerts(pts)} : w)};
    }
    return s;
  }
  const junctionsOf = (wires) => [...new Set(wires.flatMap((w) => [w.from.junctionId, w.to.junctionId]).filter((x) => x !== undefined))];

  /**
   * Resolve a {wireId, point} target to a real endpoint, splitting the wire there when needed (the junction is created
   * at the point; the wire is cut in two that meet at it). Returns {state, endpoint}.
   */
  function resolveOnWire(s, wireId, point) {
    const w = findWire(s, wireId), p = checkPoint(point, 'point');
    const pts = fullPts(s, w), loc = locateOnPath(pts, p);
    if (!loc) fail('point-not-on-wire', `O ponto (${p.x}, ${p.y}) não está sobre o fio ${wireId}.`, {wireId, point: p});
    const last = pts.length - 1;
    const newJunction = (st) => {
      const ex = st.junctions.find((j) => samePoint(j.position, p));
      if (ex) return {st, id: ex.id};
      const n = nextId(st, 'junction', JUNCTION_PREFIX);
      return {st: {...st, counters: {...st.counters, junction: n.n}, junctions: [...st.junctions, {id: n.id, position: p}]}, id: n.id};
    };
    if (loc.vertex === 0 || loc.vertex === last) {
      const end = loc.vertex === 0 ? w.from : w.to;
      if (end.point === undefined) return {state: s, endpoint: end};
      const {st, id} = newJunction(s);
      const ep = {junctionId: id};
      return {state: withWire(st, loc.vertex === 0 ? {...w, from: ep} : {...w, to: ep}), endpoint: ep};
    }
    const {st, id} = newJunction(s);
    const ep = {junctionId: id};
    const lastBefore = loc.vertex >= 0 ? loc.vertex - 1 : loc.segment;
    const firstAfter = loc.vertex >= 0 ? loc.vertex + 1 : loc.segment + 1;
    const wn = nextId(st, 'wire', WIRE_PREFIX);
    const w1 = {...w, to: ep, vertices: pts.slice(1, lastBefore + 1)};
    const w2 = {id: wn.id, from: ep, to: w.to, vertices: pts.slice(firstAfter, last)};
    const wires = st.wires.flatMap((x) => x.id === w.id ? [w1, w2] : [x]);
    return {state: {...st, counters: {...st.counters, wire: wn.n}, wires}, endpoint: ep};
  }
  /**
   * Remove the piece of wire under a component dropped on a wire (joinPortsToWires). `made` maps the junctions just created at pins to
   * their {componentId, portId}. A wire is removed when one of its ends is such a junction, its other end is a junction or free end on ANOTHER
   * pin of the same component of the same domain and net class (throughPair), and its path is a straight segment between the two pins (so it
   * runs under the component and short-circuits it, or carries a signal past a block). The pin junction is then dropped and the remaining piece of wire ends on the pin itself. Components whose type is `across`
   * (voltmeter: no current between its pins) keep the wire. A removal the domain refuses (validateState) is skipped, leaving the old result.
   */
  // Two pins can pass a wire through the component only when they are of the same domain and net class (electrical, signal in/out, bundle):
  // a gain's input and output do, a speed sensor's shaft pin and its signal output do not.
  const netClass = (k) => (k === 'electrical' ? 'e' : k === 'bundle' ? 'b' : 's');
  const throughPair = (s, cid, pa, pb) => {
    const c = s.components.find((x) => x.id === cid), ports = componentPorts(registry, c);
    const a = ports.find((q) => q.id === pa), b = ports.find((q) => q.id === pb);
    return a && b && a.domain === b.domain && (a.kind === 'any' || b.kind === 'any' || netClass(a.kind) === netClass(b.kind));
  };
  function removeWiresUnder(s, made) {
    const pinAt = (st, e, cid) => {
      if (e.junctionId !== undefined && made.has(e.junctionId)) { const m = made.get(e.junctionId); return m.componentId === cid ? m.portId : null; }
      if (e.componentId !== undefined) return null;
      const P = pos(st, e), c = st.components.find((x) => x.id === cid);
      const q = P && componentPorts(registry, c).find((k) => { const at = pos(st, {componentId: cid, portId: k.id}); return at && samePoint(at, P); });
      return q ? q.id : null;
    };
    for (const [jid, {componentId: cid}] of made) {
      if (registry.getType(s.components.find((c) => c.id === cid).type).across) continue;
      for (const w of s.wires.filter((x) => x.from.junctionId === jid || x.to.junctionId === jid)) {
        if (!s.wires.includes(w)) continue;
        const pa = pinAt(s, w.from, cid), pb = pinAt(s, w.to, cid);
        if (!pa || !pb || pa === pb || !throughPair(s, cid, pa, pb) || simplifyPath(fullPts(s, w)).length !== 2) continue;
        let next = {...s, wires: s.wires.filter((x) => x !== w)};
        for (const e of [w.from, w.to]) {
          const j = e.junctionId;
          if (j === undefined || !made.has(j)) continue;
          const others = next.wires.filter((x) => x.from.junctionId === j || x.to.junctionId === j);
          if (others.length > 1) continue;   // a junction with two or more wires stays: it coincides with the pin, which connects it
          const pin = {componentId: cid, portId: made.get(j).portId};
          next = {...next, junctions: next.junctions.filter((x) => x.id !== j),
            wires: next.wires.map((x) => (others.includes(x) ? {...x, from: x.from.junctionId === j ? pin : x.from, to: x.to.junctionId === j ? pin : x.to} : x))};
        }
        try { validateState(next, registry); } catch (e) { if (e instanceof EditorError) continue; throw e; }
        s = next;
      }
    }
    return s;
  }
  /**
   * A pin that touched another pin and was pulled away along a wire of that pin got a connecting wire (keepTouchingConnections) that runs on top
   * of the existing wire. When the pin comes to rest on that wire, the extra wire is redundant: it is removed so that joinPortsToWires splits
   * the existing wire at the pin (the junction dot goes with the component) instead of leaving two overlapping wires and a dot left behind.
   */
  function dropRedundantFollowers(s, set) {
    const sameEnd = (a, b) => (a.componentId !== undefined && a.componentId === b.componentId && a.portId === b.portId) || (a.junctionId !== undefined && a.junctionId === b.junctionId);
    const mid = (a, b) => ({x: (a.x + b.x) / 2, y: (a.y + b.y) / 2});
    for (const w2 of [...s.wires]) {
      const mine = [w2.from, w2.to].findIndex((e) => e.componentId !== undefined && set.has(e.componentId));
      if (mine < 0) continue;
      const other = mine === 0 ? w2.to : w2.from;
      if (other.point !== undefined || (other.componentId !== undefined && set.has(other.componentId))) continue;
      const pts2 = fullPts(s, w2);
      if (pts2.length < 2) continue;
      const host = s.wires.find((w1) => {
        if (w1 === w2 || ![w1.from, w1.to].some((e) => sameEnd(e, other))) return false;
        const p1 = fullPts(s, w1);
        return pts2.every((q, i) => locateOnPath(p1, q) && (i === 0 || locateOnPath(p1, mid(pts2[i - 1], q))));
      });
      if (host) { s = tidyJunctions({...s, wires: s.wires.filter((x) => x !== w2)}, junctionsOf([w2])); continue; }
      // The pin went past the end of the shared stretch (a corner of the wire): the dot moves to where the two routes part, and the new wire
      // continues from there.
      const w1 = s.wires.find((x) => x !== w2 && [x.from, x.to].some((e) => sameEnd(e, other)));
      if (!w1) continue;
      let p1 = fullPts(s, w1), q = pts2;
      if (!sameEnd(w1.from, other)) p1 = [...p1].reverse();
      if (mine === 0) q = [...q].reverse();   // both now start at `other`
      const d1 = {x: Math.sign(p1[1].x - p1[0].x), y: Math.sign(p1[1].y - p1[0].y)}, d2 = {x: Math.sign(q[1].x - q[0].x), y: Math.sign(q[1].y - q[0].y)};
      if (d1.x !== d2.x || d1.y !== d2.y) continue;
      const l1 = Math.abs(p1[1].x - p1[0].x) + Math.abs(p1[1].y - p1[0].y), l2 = Math.abs(q[1].x - q[0].x) + Math.abs(q[1].y - q[0].y);
      const P = l2 <= l1 ? q[1] : p1[1];
      if (l2 > l1 && p1.length === 2) continue;   // the shared stretch ends at the far end of the other wire: nothing to branch from
      if (samePoint(P, q[q.length - 1])) continue;
      let r;
      try { r = resolveOnWire(s, w1.id, P); } catch (e) { if (e instanceof EditorError) continue; throw e; }
      if (r.endpoint.junctionId === undefined) continue;
      const path = simplifyPath([P, ...q.slice(1).filter((x) => !samePoint(x, P))]), end = mine === 0 ? w2.from : w2.to;
      const wn = {...w2, from: mine === 0 ? end : r.endpoint, to: mine === 0 ? r.endpoint : end, vertices: mapVerts(mine === 0 ? [...path].reverse() : path)};
      const next = {...r.state, wires: r.state.wires.map((x) => x.id === w2.id ? wn : x)};
      try { validateState(next, registry); } catch (e) { if (e instanceof EditorError) continue; throw e; }
      s = next;
    }
    return s;
  }
  const resolveEndpoint = (s, e) => (e && typeof e === 'object' && 'wireId' in e) ? resolveOnWire(s, e.wireId, e.point)
    : {state: s, endpoint: normalizeEndpoint(s, registry, e)};
  let undoStack = [], redoStack = [];       // entries: {label, before, after, key}
  let tx = null;                            // {depth, label, before}
  let guard = null;                         // () -> null | reason why the document cannot change now (a protected model)
  let lastKey = null;                       // coalescing key of the top undo entry (null = closed)
  const listeners = new Set();

  function emit(type, label, prev) {
    const event = Object.freeze({type, label, state: doc.state, previous: prev, inTransaction: tx !== null});
    for (const fn of [...listeners]) { try { fn(event); } catch (e) { onListenerError(e); } }
  }
  function push(entry) {
    undoStack.push(entry);
    if (undoStack.length > limit) undoStack.splice(0, undoStack.length - limit);
  }
  /** Apply reducer; record history unless inside a transaction; no-op results leave no entry. */
  function run(label, reducer, key0 = null) {
    const before = doc.state;
    const {state, result, key: rkey} = reducer(before);
    const key = rkey !== undefined ? rkey : key0;
    if (state === before) return result;
    const refused = guard?.(state);   // the guard sees what the document would become
    if (refused) fail('protected', refused);
    doc.replaceState(state, {validate: false});
    if (tx) { lastKey = null; emit('do', label, before); return result; }
    const top = undoStack[undoStack.length - 1];
    redoStack = [];
    if (key !== null && key === lastKey && top && top.key === key) top.after = state;
    else { push({label, before, after: state, key}); lastKey = key; }
    if (key === null) lastKey = null;
    emit('do', label, before);
    return result;
  }

  const stack = {
    get doc() { return doc; },
    get state() { return doc.state; },
    get canUndo() { return tx === null && undoStack.length > 0; },
    get canRedo() { return tx === null && redoStack.length > 0; },
    get undoLabel() { return undoStack.length ? undoStack[undoStack.length - 1].label : null; },
    get redoLabel() { return redoStack.length ? redoStack[redoStack.length - 1].label : null; },
    get undoDepth() { return undoStack.length; },
    get redoDepth() { return redoStack.length; },
    get limit() { return limit; },
    get inTransaction() { return tx !== null; },

    /** Subscribe to change events {type:'do'|'undo'|'redo'|'rollback'|'clear'|'restore', label, state, previous, inTransaction}. Returns unsubscribe. */
    subscribe(fn) {
      if (typeof fn !== 'function') fail('invalid-listener', 'Listener deve ser função.');
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    unsubscribe(fn) { return listeners.delete(fn); },
    /** `fn() -> null | reason`: while it gives a reason, every command, undo and redo leaves the document as it is (commands throw 'protected'). Off by default. */
    setGuard(fn) { guard = fn ?? null; },
    /** The reason the guard gives now, or null. */
    get refusal() { return guard?.() ?? null; },
    /** Close the coalescing run: the next move starts a new history entry. */
    breakCoalescing() { lastKey = null; },

    undo() {
      if (tx) fail('transaction-open', 'undo indisponível dentro de transação.');
      if (guard?.()) return false;
      const e = undoStack.pop();
      if (!e) return false;
      const prev = doc.state;
      redoStack.push(e); lastKey = null;
      doc.replaceState(e.before, {validate: false});
      emit('undo', e.label, prev);
      return true;
    },
    redo() {
      if (tx) fail('transaction-open', 'redo indisponível dentro de transação.');
      if (guard?.()) return false;
      const e = redoStack.pop();
      if (!e) return false;
      const prev = doc.state;
      undoStack.push(e); lastKey = null;
      doc.replaceState(e.after, {validate: false});
      emit('redo', e.label, prev);
      return true;
    },
    clearHistory() { undoStack = []; redoStack = []; lastKey = null; emit('clear', 'clear', doc.state); },
    /** Trusted in-memory Canvas tab snapshot; never used as an external file format. */
    captureSession() {
      if (tx) fail('transaction-open', 'Conclua a edição antes de trocar de aba.');
      return {state: doc.state, undo: [...undoStack], redo: [...redoStack]};
    },
    restoreSession(session) {
      if (tx) fail('transaction-open', 'Conclua a edição antes de trocar de aba.');
      const previous = doc.state;
      doc.replaceState(session.state);
      undoStack = [...session.undo].slice(-limit);
      redoStack = [...session.redo].slice(-limit);
      lastKey = null;
      emit('restore', 'restore', previous);
    },

    /** Group commands into one history entry. Nested begin/commit pairs join the outermost one. */
    begin(label = 'transação') {
      if (tx) { tx.depth++; return; }
      tx = {depth: 1, label, before: doc.state}; lastKey = null;
    },
    commit() {
      if (!tx) fail('no-transaction', 'commit sem begin.');
      if (--tx.depth > 0) return;
      const {label, before} = tx, after = doc.state;
      tx = null;
      if (after !== before) { redoStack = []; push({label, before, after, key: null}); }
      lastKey = null;
    },
    /** Discard everything done since the outermost begin and restore the state (no history entry). */
    rollback() {
      if (!tx) fail('no-transaction', 'rollback sem begin.');
      const {before} = tx, prev = doc.state;
      tx = null; lastKey = null;
      if (prev !== before) { doc.replaceState(before, {validate: false}); emit('rollback', 'rollback', prev); }
    },
    /** begin; fn(stack); commit — rolls back and rethrows if fn throws. */
    transaction(label, fn) {
      stack.begin(label);
      try { const r = fn(stack); stack.commit(); return r; }
      catch (e) { stack.rollback(); throw e; }
    },

    // ----- commands -----
    /** addComponent({type, position, rotation?, mirror?, params?, id?}) -> id. Missing params get schema defaults. */
    addComponent({type, position = {x: 0, y: 0}, rotation = 0, mirror = false, tilt = false, disabled = false, group = '', params = {}, id} = {}) {
      return run(`adicionar ${type}`, (s) => {
        const d = registry.getType(type);
        if (s.domain !== null && d.domainId !== s.domain && !d.interface) fail('domain-mismatch', `Tipo ${type} é do domínio "${d.domainId}"; o documento é "${s.domain}".`);
        if (!ROTATIONS.includes(rotation)) fail('invalid-rotation', `Rotação ${rotation} inválida (0, 90, 180, 270).`);
        if (typeof mirror !== 'boolean') fail('invalid-component', 'mirror deve ser booleano.');
        const pos = checkPoint(position, 'position');
        const p = resolveParams(d, params);
        let cid, counters = s.counters;
        if (id !== undefined) {
          checkComponentId(id);
          if (s.components.some((c) => c.id === id)) fail('duplicate-id', `Id "${id}" já existe.`, {id});
          if (s.components.some((c) => c.group === id)) fail('group-name', `"${id}" já é o nome de um grupo de componentes.`, {id});
          cid = id;
        } else {
          const n = nextId(s, 'component', d.prefix);
          cid = n.id;
          counters = {...s.counters, component: {...s.counters.component, [d.prefix]: n.n}};
        }
        if (tilt && !TILTABLE.has(d.type)) fail('invalid-component', `tilt (45°) só vale para ${[...TILTABLE].join(', ')}.`);
        const comp = {id: cid, type, domainId: d.domainId, position: pos, rotation, mirror, ...(tilt ? {tilt: true} : {}), ...(disabled === true && canDisable(d, {params: p}) ? {disabled: true} : {}), ...(group && isGroupName(group) && canDisable(d, {params: p}) ? {group} : {}), params: p};
        return {state: {...s, counters, components: [...s.components, comp]}, result: cid};
      });
    },
    /**
     * removeComponent(id | ids). Policy: every wire attached to a removed component is removed with it
     * (not cut into free ends); junctions stay. All in one history entry.
     */
    removeComponent(ids) {
      return run('remover componente', (s) => {
        const set = idList(s, ids);
        const gone = s.wires.filter((w) => set.has(w.from.componentId) || set.has(w.to.componentId));
        const next = {...s, components: pruneRegionMembers(s.components.filter((c) => !set.has(c.id)), set), wires: s.wires.filter((w) => !gone.includes(w))};
        return {state: tidyJunctions(next, junctionsOf(gone)), result: [...set]};
      });
    },
    /** moveComponents(ids, dx, dy) by integer grid steps. Consecutive moves of the same set coalesce. */
    moveComponents(ids, dx, dy) {
      if (!isInt(dx) || !isInt(dy)) fail('invalid-point', 'dx e dy devem ser inteiros (grade).');
      let key = null;
      return run('mover', (s) => {
        const set = idList(s, ids);
        key = 'move:' + [...set].sort().join(',');
        let mx = dx, my = dy;
        if (set.size === 1) {   // a winding of a common-mode choke (Z drawing) moved alone only slides across its axis: it stays parallel to the other winding
          const c = s.components.find((x) => set.has(x.id));
          if (c.params?.linkStyle === 'z' && registry.getType(c.type).link) {
            const u = transformVector({x: 1, y: 0}, c.rotation, c.mirror), along = dx * u.x + dy * u.y;
            mx = Math.round(along * u.x); my = Math.round(along * u.y);
          }
        }
        if (mx === 0 && my === 0) return {state: s, result: false};
        const js = junctionsMovingWith(s, set);
        const moved = mapComponents(s, set, (c) => ({...c, position: {x: c.position.x + mx, y: c.position.y + my}}));
        const next = js.size ? {...moved, junctions: moved.junctions.map((j) => js.has(j.id) ? {...j, position: {x: j.position.x + mx, y: j.position.y + my}} : j)} : moved;
        return {state: keepTouchingConnections(s, followWires(s, next, {components: set, junctions: js}), set), result: true};
      }, (() => { try { return 'move:' + [...idList(doc.state, ids)].sort().join(','); } catch { return null; } })());
    },
    /**
     * rotate(ids, degrees=90): adds a multiple of 90 (clockwise) to each component about ITS PIVOT (the type's centre,
     * `descriptor.pivot`): the pivot keeps its world position, so `position` is adjusted. Pins stay on the grid when the
     * pivot is a grid multiple. Wires follow rubber-band style.
     */
    rotate(ids, degrees = 90) {
      return run('girar', (s) => {
        if (!isInt(degrees) || degrees % 90 !== 0) fail('invalid-rotation', `Ângulo ${degrees} deve ser múltiplo de 90.`);
        const set = idList(s, ids);
        if (((degrees % 360) + 360) % 360 === 0) return {state: s, result: false};
        return {state: followWires(s, mapComponents(s, set, (c) => ({...c, ...placementAfter(registry.getType(c.type), c, {rotate: degrees})})), {components: set}), result: true};
      });
    },
    /**
     * setDisabled(ids, on) -> boolean: takes the components out of the simulation, or puts them back (`disabled`, document.js canDisable). What cannot be
     * disabled is left as it is; false when nothing changes. Putting one back can be refused by the rule of its net (another source took its place).
     */
    setDisabled(ids, on = true) {
      return run(on ? 'desabilitar' : 'habilitar', (s) => {
        const set = new Set([...idList(s, ids)].filter((id) => { const c = s.components.find((x) => x.id === id); return canDisable(registry.getType(c.type), c) && (c.disabled === true) !== on; }));
        if (!set.size) return {state: s, result: false};
        const next = mapComponents(s, set, (c) => { const {disabled, ...rest} = c; return on ? {...rest, disabled: true} : rest; });
        if (!on) validateState(next, registry);
        return {state: next, result: true};
      });
    },
    /** setGroup(ids, name) -> boolean: puts the components in a group of components, or takes them out of theirs ('' as the name). What cannot be disabled is left as it is. */
    setGroup(ids, name = '') {
      if (name !== '' && !isGroupName(name)) fail('invalid-component', 'Nome de grupo inválido.');
      return run('grupo de componentes', (s) => {
        if (name !== '' && s.components.some((c) => c.id === name)) fail('group-name', `"${name}" já é o nome de um componente.`, {id: name});
        const set = new Set([...idList(s, ids)].filter((id) => { const c = s.components.find((x) => x.id === id); return canDisable(registry.getType(c.type), c) && (c.group ?? '') !== name; }));
        if (!set.size) return {state: s, result: false};
        return {state: mapComponents(s, set, (c) => { const {group, ...rest} = c; void group; return name ? {...rest, group: name} : rest; }), result: true};
      });
    },
    /**
     * rotate45(ids): one 45° step clockwise for the two-terminal R, L, C in the set (`tilt`): 0° -> 45° -> 90° ... (the other types are left as they are;
     * false when none qualifies). The pivot keeps its world position; the pins snap to the grid and wires follow.
     */
    rotate45(ids) {
      return run('girar 45°', (s) => {
        const set = new Set([...idList(s, ids)].filter((id) => { const c = s.components.find((x) => x.id === id); return c && TILTABLE.has(registry.getType(c.type).type); }));
        if (!set.size) return {state: s, result: false};
        return {state: followWires(s, mapComponents(s, set, (c) => ({...c, ...placementAfter(registry.getType(c.type), c, 'rotate45')})), {components: set}), result: true};
      });
    },
    /** mirror(ids): flips left-right ON SCREEN about the pivot (stored as mirror toggle + rotation -> -rotation). One history entry. */
    mirror(ids) {
      return run('espelhar', (s) => {
        const set = idList(s, ids);
        return {state: followWires(s, mapComponents(s, set, (c) => ({...c, ...placementAfter(registry.getType(c.type), c, 'mirror')})), {components: set}), result: true};
      });
    },
    /**
     * flipVertical(ids): flips top-bottom ON SCREEN about the pivot. Stored without a new format field as
     * mirror toggle + rotation -> 180 - rotation (exactly R180 after the x-reflection). One history entry.
     */
    flipVertical(ids) {
      return run('espelhar na vertical', (s) => {
        const set = idList(s, ids);
        return {state: followWires(s, mapComponents(s, set, (c) => ({...c, ...placementAfter(registry.getType(c.type), c, 'flipV')})), {components: set}), result: true};
      });
    },
    /**
     * convertComponentType(id, newType): turn a component into a sibling type (e.g. a transformer with another number of windings). Same domain and
     * designator prefix; the id, position and rotation stay; parameters present in both types are kept and the rest take the new defaults; wire
     * ends follow the port with the same index (the same id in `variants.byId` families), and wires on ports the new type does not have are removed (junctions are tidied). One undo entry.
     */
    convertComponentType(id, newType) {
      return run('converter tipo', (s) => {
        const c = s.components.find((x) => x.id === id);
        if (!c) fail('unknown-component', `Componente "${id}" inexistente.`, {id});
        const d0 = registry.getType(c.type), d1 = registry.getType(newType);
        if (d0.domainId !== d1.domainId || (d0.prefix !== d1.prefix && !d0.variants?.options.some((o) => o.type === newType))) fail('invalid-component', `${c.type} não pode virar ${newType}.`, {id});
        if (c.type === newType) return {state: s, result: false};
        const carried = Object.fromEntries(Object.entries(c.params).filter(([k]) => k in d1.params));
        const params = resolveParams(d1, carried);
        // sibling families keep the port of the same index; `variants.byId` (switch contacts and poles): the port of the same id
        const before = descriptorPorts(d0, c.params), after = descriptorPorts(d1, params);
        // `variants.role(portId, type)` (Clarke / Park): the port with the same role, whatever it is called
        const role = d0.variants?.role;
        const map = new Map(before.map((p, i) => [p.id, role ? after.find((q) => role(q.id, newType) === role(p.id, c.type))?.id : d0.variants?.byId ? after.find((q) => q.id === p.id)?.id : after[i]?.id]));
        const ep = (e) => (e.componentId === id ? {...e, portId: map.get(e.portId)} : e);
        const touches = (w) => w.from.componentId === id || w.to.componentId === id;
        const gone = s.wires.filter((w) => touches(w) && [w.from, w.to].some((e) => e.componentId === id && !map.get(e.portId)));
        const next = {...s, components: s.components.map((x) => (x.id === id ? {...x, type: newType, params} : x)),
          wires: s.wires.filter((w) => !gone.includes(w)).map((w) => (touches(w) ? {...w, from: ep(w.from), to: ep(w.to)} : w))};
        return {state: tidyJunctions(next, junctionsOf(gone)), result: true};
      });
    },
    /**
     * splitIntoSeparate(id, count): replace a component by `count` separate components of the type its variants.split names (a transformer -> 2, 3 or 4 coupled
     * inductors). The new ones sit side by side from the old position, take their parameters from split.make, and are linked through the new type's `link` parameter;
     * wire ends follow winding j (ports 2j-1, 2j of the old component, swapped for the secondary of an inverted 2-winding transformer) to pins a, b of component j,
     * wires on windings that have no counterpart are removed. One undo entry. Returns the new ids.
     */
    splitIntoSeparate(id, count, preset) {
      return run('separar em componentes', (s) => {
        const c = s.components.find((x) => x.id === id);
        if (!c) fail('unknown-component', `Componente "${id}" inexistente.`, {id});
        const d0 = registry.getType(c.type), sp = d0.variants?.split;
        if (!sp || !sp.counts.includes(count)) fail('invalid-component', `${c.type} não pode ser separado em ${count}.`, {id});
        const d1 = registry.getType(sp.type), made = sp.make(c.params, count, preset), link = d1.link?.param;
        let counters = s.counters;
        const ids = made.map(() => { const n = nextId({...s, counters}, 'component', d1.prefix); counters = {...counters, component: {...counters.component, [d1.prefix]: n.n}}; return n.id; });
        const comps = made.map((m, t) => {
          const {partnerIndexes, rotation = 0, mirror = false, offset, ...rest} = m;
          const raw = {...rest, ...(link && partnerIndexes ? {[link]: partnerIndexes.map((i) => ids[i]).join(' ')} : {})};
          return {id: ids[t], type: sp.type, domainId: d1.domainId, position: {x: c.position.x + (offset ? offset.x : 100 * t), y: c.position.y + (offset ? offset.y : 0)}, rotation, mirror, params: resolveParams(d1, raw)};
        });
        const map = new Map();
        d0.ports.forEach((p, i) => { const t = Math.floor(i / 2); if (t < count) { const swapped = d0.ports.length === 4 && c.params.invert === true && t === 1; map.set(p.id, {componentId: ids[t], portId: d1.ports[swapped ? 1 - (i % 2) : i % 2].id}); } });
        const touches = (w) => w.from.componentId === id || w.to.componentId === id;
        const ep = (e) => (e.componentId === id ? map.get(e.portId) : e);
        const gone = s.wires.filter((w) => touches(w) && [w.from, w.to].some((e) => e.componentId === id && !map.get(e.portId)));
        const next = {...s, counters, components: [...s.components.filter((x) => x.id !== id), ...comps],
          wires: s.wires.filter((w) => !gone.includes(w)).map((w) => (touches(w) ? {...w, from: ep(w.from), to: ep(w.to)} : w))};
        return {state: tidyJunctions(next, junctionsOf(gone)), result: ids};
      });
    },
    /**
     * joinSeparate(id): the opposite of splitIntoSeparate. The group of coupled components that `id` belongs to (descriptor.link.param partners) is replaced by ONE
     * component of the type link.group.typeFor(size) with the parameters link.group.toVirtual gives (the first inductor's position, rotation 0). The two pins of
     * component j go to the ports 2j-1, 2j of the new one. One undo entry. Returns the new id.
     */
    joinSeparate(id) {
      return run('juntar em um componente', (s) => {
        const c0 = s.components.find((x) => x.id === id);
        if (!c0) fail('unknown-component', `Componente "${id}" inexistente.`, {id});
        const d0 = registry.getType(c0.type), g = d0.link?.group, ids = linkedGroup(s, id, registry);
        if (!g || ids.length < 2) fail('invalid-component', `${id} não está acoplado a outro componente.`, {id});
        const type = g.typeFor(ids.length);
        if (!type) fail('invalid-component', `Não há tipo para juntar ${ids.length} componentes.`, {id});
        const d1 = registry.getType(type), members = ids.map((i) => s.components.find((x) => x.id === i));
        const n = nextId(s, 'component', d1.prefix), counters = {...s.counters, component: {...s.counters.component, [d1.prefix]: n.n}};
        const comp = {id: n.id, type, domainId: d1.domainId, position: {...members[0].position}, rotation: 0, mirror: false, params: resolveParams(d1, g.toVirtual(members.map((m) => m.params)))};
        const map = new Map();
        members.forEach((m, t) => d0.ports.forEach((p, i) => map.set(m.id + '\u0000' + p.id, {componentId: n.id, portId: d1.ports[2 * t + i].id})));
        const mine = (e) => e.componentId && ids.includes(e.componentId), ep = (e) => (mine(e) ? map.get(e.componentId + '\u0000' + e.portId) : e);
        const touches = (w) => mine(w.from) || mine(w.to);
        const wires = s.wires.map((w) => (touches(w) ? {...w, from: ep(w.from), to: ep(w.to)} : w));
        const next = {...s, counters, components: [...s.components.filter((x) => !ids.includes(x.id)), comp], wires};
        return {state: tidyJunctions(next, []), result: n.id};
      });
    },
    /**
     * setDisplay(id | ids, {name?, value?, params?: {param: boolean}, pos?: 'auto'|'right'|'left'|'top'|'bottom'}): show/hide the component's name and value labels (both default to true) and choose the parameters shown beside it.
     * The field is stored only when something is hidden, so default components keep the old JSON shape. Undoable.
     */
    setDisplay(ids, flags, metrics = null) {
      return run('exibir/ocultar rótulos', (s) => {
        const set = idList(s, ids);
        checkDisplay({...(flags.pos === 'auto' ? {...flags, pos: 'right'} : flags), ...('text' in flags ? {text: flags.text === '' ? 'x' : flags.text} : {})}, 'setDisplay');   // text '' clears the override
        if (!Object.keys(flags).length) return {state: s, result: false};
        let changed = false;
        let next = mapComponents(s, set, (c) => {
          const cur = {name: c.display?.name !== false, value: c.display?.value !== false, params: c.display?.params ?? {}, pos: c.display?.pos ?? 'auto', text: c.display?.text ?? ''};
          const params = {...cur.params, ...(flags.params ?? {})};
          for (const k of Object.keys(params)) if (!params[k]) delete params[k];
          const merged = {name: flags.name ?? cur.name, value: flags.value ?? cur.value, params, pos: flags.pos ?? cur.pos, text: flags.text ?? cur.text};
          const same = merged.name === cur.name && merged.value === cur.value && merged.pos === cur.pos && merged.text === cur.text && JSON.stringify(Object.keys(params).sort()) === JSON.stringify(Object.keys(cur.params).sort());
          if (same) return c;
          changed = true;
          const {display, ...rest} = c;
          const disp = {...(merged.name && merged.value ? {} : {name: merged.name, value: merged.value}), ...(Object.keys(params).length ? {params} : {}), ...(merged.pos !== 'auto' ? {pos: merged.pos} : {}), ...(merged.text ? {text: merged.text} : {})};
          const updated = Object.keys(disp).length ? {...rest, display: disp} : rest;
          const fit = registry.getType(c.type).fitDisplay;
          if (flags.text && fit) {
            try { return {...updated, params: fit(c.params, flags.text, metrics)}; }
            catch (e) { fail('display-too-large', e.message, {id: c.id}); }
          }
          return updated;
        });
        if (changed && flags.text) {
          const resized = new Set(next.components.filter(c => c.params !== s.components.find(x => x.id === c.id)?.params &&
            JSON.stringify(c.params) !== JSON.stringify(s.components.find(x => x.id === c.id)?.params)).map(c => c.id));
          if (!resized.size) return {state: next, result: true};
          next = followWires(s, next, {components: resized});
          // Touching pins can be connected without an explicit wire. Keep the
          // original geometry if expansion would change any net connectivity.
          const signature = state => JSON.stringify(computeNets(state, registry)
            .map(n => n.ports.map(p => `${p.componentId}.${p.portId}`).sort().join(',')).sort());
          if (signature(s) !== signature(next)) {
            fail('display-resize-connectivity', 'O bloco não pode ser ampliado sem alterar conexões existentes. Separe os pinos coincidentes e tente novamente.');
          }
        }
        return {state: changed ? next : s, result: changed};
      });
    },
    /** setParam(id, name, value) validated against the type's schema (type, min/max, enum). */
    setParam(id, name, value) {
      return run(`parâmetro ${name}`, (s) => {
        const c = s.components.find((x) => x.id === id);
        if (!c) fail('unknown-component', `Componente "${id}" inexistente.`, {id});
        const d = registry.getType(c.type);
        if (!Object.prototype.hasOwnProperty.call(d.params, name)) fail('invalid-param', `Parâmetro desconhecido "${name}" para ${c.type}.`, {name});
        checkParamValue(d.params[name], name, value);
        if (d.netLabel?.param === name) checkLabelName(d, value);
        if (c.params[name] === value) return {state: s, result: false};
        if (d.guardParam) { const m = d.guardParam(s, c, name, value); if (m) fail('invalid-param', m, {name, value}); }
        let params = {...c.params, [name]: value};
        if (d.derive) {   // linked parameters of the type (e.g. transformer k <-> Lm, form switch) change in the same undo step
          const r = d.derive(params, name) ?? {};
          if (r.error) fail('invalid-param', `Parâmetro "${name}": ${r.error}`, {name, value});
          for (const [k, v] of Object.entries(r.set ?? {})) { checkParamValue(d.params[k], k, v); params[k] = v; }
        }
        const next = mapComponents(s, new Set([id]), (x) => ({...x, params}));
        if (d.netLabel?.param === name) {   // a label name joins nets: refuse a name that would mix kinds/domains or give a net two drivers
          const nets = computeNets(next, registry);
          for (const n of nets) {
            const r = checkNetPorts(n.ports.map((p) => nets._portDescriptors.get(p.componentId).get(p.portId)));
            if (!r.ok) fail(r.code, `Rótulo "${value}": ${r.reason}`, {name, value});
          }
        }
        if (!d.dynamicPorts) return {state: next, result: true};
        // parameter-dependent ports (descriptor.portsFor): wires on the ports that disappear are removed (junctions tidied), the others follow their (possibly moved) ports
        const before = descriptorPorts(d, c.params), after = new Map(descriptorPorts(d, params).map((p) => [p.id, p]));
        const dead = new Set(before.filter((p) => !after.has(p.id) || after.get(p.id).kind !== p.kind || after.get(p.id).domain !== p.domain).map((p) => p.id));   // gone, or now of another kind/domain (e.g. bundle `kind`)
        // descriptor.portCarry(before, after) -> {oldPortId: newPortId}: the wire of a pin that disappears moves to the pin that takes its place (rms_mean: rms <-> mean)
        const carry = new Map(Object.entries(d.portCarry?.(c.params, params) ?? {}).filter(([from, to]) => dead.has(from) && after.has(to)));
        const gone = s.wires.filter((w) => [w.from, w.to].some((e) => e.componentId === id && dead.has(e.portId) && !carry.has(e.portId)));
        const moved = (e) => (e.componentId === id && carry.has(e.portId) ? {...e, portId: carry.get(e.portId)} : e);
        const origin = new Map();
        const kept = {...next, wires: next.wires.filter((w) => !gone.includes(w)).map((w) => { if (!carry.size) return w; const w2 = {...w, from: moved(w.from), to: moved(w.to)}; if (w2.from !== w.from || w2.to !== w.to) origin.set(w2, w); return w2; })};
        return {state: tidyJunctions(followWires(s, kept, {components: new Set([id]), origin}), junctionsOf(gone)), result: true};
      });
    },
    /**
     * renameComponent(id, newId): wire endpoints follow. Error codes: unknown-component, invalid-id (syntax),
     * duplicate-id (case-insensitive: SPICE names are), invalid-designator (the domain's `validateComponentName`
     * refuses it, e.g. analog cards must start with the type's SPICE letter). Same name -> no-op. Undoable.
     */
    renameComponent(id, newId) {
      return run('renomear', (s) => {
        const c0 = s.components.find((c) => c.id === id);
        if (!c0) fail('unknown-component', `Componente "${id}" inexistente.`, {id});
        checkComponentId(newId);
        if (newId === id) return {state: s, result: false};
        const clash = s.components.find((c) => c.id !== id && c.id.toLowerCase() === newId.toLowerCase());
        if (clash) fail('duplicate-id', `Id "${newId}" já existe${clash.id === newId ? '' : ` (como "${clash.id}", maiúsculas/minúsculas não distinguem)`}.`, {id: newId, existing: clash.id});
        if (s.components.some((c) => c.group === newId)) fail('group-name', `"${newId}" já é o nome de um grupo de componentes.`, {id: newId});
        const d = registry.getType(c0.type), pkg = registry.getPackage(d.domainId);
        if (pkg.validateComponentName) {
          const r = pkg.validateComponentName(c0.type, newId);
          if (!r || r.ok !== true) fail('invalid-designator', r?.reason ?? `Nome "${newId}" não é válido para ${c0.type}.`, {id: newId, type: c0.type});
        }
        const ep = (e) => e.componentId === id ? {...e, componentId: newId} : e;
        return {state: {...s, components: s.components.map((c) => c.id === id ? {...c, id: newId} : c),
          wires: s.wires.map((w) => (w.from.componentId === id || w.to.componentId === id) ? {...w, from: ep(w.from), to: ep(w.to)} : w)}, result: newId};
      });
    },
    /**
     * applyState(next, label?) -> boolean: replace the whole document state in ONE history entry (used by the netlist
     * text -> graph sync). `next` is validated first (throws EditorError, state and history unchanged); a state equal to the
     * current one is a no-op (false, no entry).
     */
    applyState(next, label = 'aplicar estado') {
      return run(label, (s) => {
        validateState(next, registry);
        return {state: JSON.stringify(next) === JSON.stringify(s) ? s : next, result: JSON.stringify(next) !== JSON.stringify(s)};
      });
    },
    /** addJunction({position, id?}) -> id. A junction is a free-standing connection node for wires. */
    addJunction({position, id} = {}) {
      return run('adicionar junção', (s) => {
        const pos = checkPoint(position, 'position');
        let jid = id, counters = s.counters;
        if (jid !== undefined) {
          if (typeof jid !== 'string' || !/^[A-Za-z][A-Za-z0-9_]*$/.test(jid) || jid.includes('__')) fail('invalid-id', `Id de junção inválido "${jid}".`);
          if (s.junctions.some((j) => j.id === jid)) fail('duplicate-id', `Junção "${jid}" já existe.`, {id: jid});
        } else {
          const n = nextId(s, 'junction', JUNCTION_PREFIX);
          jid = n.id; counters = {...s.counters, junction: n.n};
        }
        return {state: {...s, counters, junctions: [...s.junctions, {id: jid, position: pos}]}, result: jid};
      });
    },
    /** removeJunction(id): also removes attached wires. */
    removeJunction(id) {
      return run('remover junção', (s) => {
        if (!s.junctions.some((j) => j.id === id)) fail('unknown-junction', `Junção "${id}" inexistente.`, {id});
        const gone = s.wires.filter((w) => w.from.junctionId === id || w.to.junctionId === id);
        const next = {...s, junctions: s.junctions.filter((j) => j.id !== id), wires: s.wires.filter((w) => !gone.includes(w))};
        return {state: tidyJunctions(next, junctionsOf(gone).filter((j) => j !== id)), result: id};
      });
    },
    /**
     * addWire({from, to, vertices?, id?}) -> id. Endpoints: {componentId,portId} | {junctionId} | {point:{x,y}}.
     * Throws EditorError (code + reason) when the connection is refused; see doc.checkConnection for a pre-check.
     */
    addWire({from, to, vertices = [], id} = {}) {
      return run('adicionar fio', (s0) => {
        if (!Array.isArray(vertices)) fail('invalid-wire', 'vertices deve ser array.');
        const vs = vertices.map((v, i) => checkPoint(v, `vertices[${i}]`));
        const ra = resolveEndpoint(s0, from), rb = resolveEndpoint(ra.state, to);
        const a = ra.endpoint, b = rb.endpoint, s = adaptConnection(rb.state, registry, a, b);   // a join/split takes the kind of what it is wired to
        const r = checkConnection(s, registry, a, b);
        if (!r.ok) fail(r.code, r.reason, {from: a, to: b});
        // geometry is user-owned but must be orthogonal: diagonal hops get one elbow each (horizontal first)
        const pts = orthogonalizePath([pos(s, a), ...vs, pos(s, b)], 'h');
        let wid = id, counters = s.counters;
        if (wid !== undefined) {
          if (typeof wid !== 'string' || !/^[A-Za-z][A-Za-z0-9_]*$/.test(wid) || wid.includes('__')) fail('invalid-id', `Id de fio inválido "${wid}".`);
          if (s.wires.some((w) => w.id === wid)) fail('duplicate-id', `Fio "${wid}" já existe.`, {id: wid});
        } else {
          const n = nextId(s, 'wire', WIRE_PREFIX);
          wid = n.id; counters = {...s.counters, wire: n.n};
        }
        return {state: {...s, counters, wires: [...s.wires, {id: wid, from: a, to: b, vertices: mapVerts(pts)}]}, result: wid};
      });
    },
    /**
     * connectWireEnd(wireId, 'from'|'to', target): re-attach one end of a wire to another endpoint (port, junction,
     * free point or {wireId, point} on a wire, which splits that wire). Geometry follows rubber-band style.
     */
    connectWireEnd(wireId, which, target) {
      return run('ligar extremidade', (s0) => {
        if (which !== 'from' && which !== 'to') fail('invalid-wire', "extremidade deve ser 'from' ou 'to'.");
        const w0 = findWire(s0, wireId);
        if (target && typeof target === 'object' && target.wireId === wireId) fail('invalid-wire', 'Não é possível ligar um fio a si mesmo.');
        const {state: s, endpoint} = resolveEndpoint(s0, target);
        const w = findWire(s, wireId);
        const oldPts = fullPts(s0, w0);
        const nw = {...w, [which]: endpoint};
        const pts = orthogonalizePath(followEnds(oldPts, pos(s, nw.from), pos(s, nw.to)));
        const out = {...nw, vertices: mapVerts(pts)};
        const next = withWire(s, out);
        validateState(next, registry);
        return {state: next, result: endpoint};
      });
    },
    /**
     * joinPortsToWires(ids) -> number of connections made. A port of one of `ids` that lies on the INTERIOR of a wire (not at its ends,
     * not already attached to a wire / junction / another port, and the wire is not attached to the same component) splits the wire there:
     * the new junction coincides with the port, which connects them (no extra wire). When two pins of the same component fall on the same
     * wire, the straight piece of wire between them (under the component) is removed and the outer pieces end on the pins: the component
     * takes the place of that piece instead of being short-circuited by it (removeWiresUnder; a voltmeter, descriptor `across`, keeps it).
     * Shares the coalescing key of moveComponents, so right after a drag it merges into the same history entry.
     */
    joinPortsToWires(ids) {
      let count = 0;
      return run('mover', (s0) => {
        const set = idList(s0, ids);
        let s = dropRedundantFollowers(s0, set);
        const made = new Map();   // junction id created at a pin -> {componentId, portId}
        for (const cid of set) {
          const c = s.components.find((x) => x.id === cid), d = registry.getType(c.type);
          for (const p of componentPorts(registry, c)) {
            const P = pos(s, {componentId: cid, portId: p.id});
            if (!P) continue;
            const wires = s.wires;
            const taken = wires.some((w) => (w.from.componentId === cid && w.from.portId === p.id) || (w.to.componentId === cid && w.to.portId === p.id))
              || wires.some((w) => [w.from, w.to].some((e) => e.componentId === undefined && samePoint(pos(s, e), P)))
              || s.junctions.some((j) => samePoint(j.position, P))
              || s.components.some((o) => o.id !== cid && componentPorts(registry, o).some((q) => samePoint(pos(s, {componentId: o.id, portId: q.id}) ?? {x: NaN, y: NaN}, P)));
            if (taken) continue;
            const w = wires.find((x) => {
              if ([x.from, x.to].some((e) => e.componentId === cid)) return false;
              const loc = locateOnPath(fullPts(s, x), P), last = x.vertices.length + 1;
              return loc && loc.vertex !== 0 && loc.vertex !== last;
            });
            if (!w) continue;
            const r = resolveOnWire(s, w.id, P);
            s = r.state; count++;
            if (r.endpoint.junctionId !== undefined) made.set(r.endpoint.junctionId, {componentId: cid, portId: p.id});
          }
        }
        return {state: made.size ? removeWiresUnder(s, made) : s, result: count};
      }, (() => { try { return 'move:' + [...idList(doc.state, ids)].sort().join(','); } catch { return null; } })());
    },
    /**
     * joinFreeEnds(wireIds?) -> number of ends joined. A free end ({point}) of one of `wireIds` (default: every wire) that lies on ANOTHER wire
     * (on its interior, a bend or a free end) or on a junction is attached there: the other wire is split at a junction (resolveOnWire), so the
     * connection is real and shows its dot. Without this, a free end merely touching a wire joins only its own wire (computeNets) and the
     * drawing looks connected while the netlist is not. Ends on a port are left alone (the coincidence rule already connects them). A join the
     * domain refuses (validateState) is skipped. Wiring then calls this in the same transaction (one undo entry).
     */
    joinFreeEnds(wireIds) {
      let count = 0;
      return run('ligar pontas soltas', (s0) => {
        let s = s0;
        const ids = wireIds === undefined ? s0.wires.map((w) => w.id) : [...new Set(wireIds)];
        const portAt = (st, P) => st.components.some((c) => componentPorts(registry, c).some((q) => { const at = pos(st, {componentId: c.id, portId: q.id}); return at && samePoint(at, P); }));
        for (const wid of ids) for (const which of ['from', 'to']) {
          const w = s.wires.find((x) => x.id === wid);
          if (!w || w[which].point === undefined) continue;
          const P = w[which].point;
          if (portAt(s, P)) continue;
          let target = null, st = s;
          const j = s.junctions.find((x) => samePoint(x.position, P));
          if (j) target = {junctionId: j.id};
          else {
            const other = s.wires.find((x) => x.id !== wid && locateOnPath(fullPts(s, x), P));
            if (!other) continue;
            ({state: st, endpoint: target} = resolveOnWire(s, other.id, P));
            if (target.point !== undefined) continue;
          }
          const cur = st.wires.find((x) => x.id === wid);
          const next = withWire(st, {...cur, [which]: target});
          try { validateState(next, registry); } catch (e) { if (e instanceof EditorError) continue; throw e; }
          s = next; count++;
        }
        return {state: s, result: count};
      });
    },
    /**
     * insertSeries(wireId, {type, params?, ports: [p, q]}) -> component id. Puts a two-terminal component in series in ONE wire (the piece between two connections; other branches of the net are not
     * touched): the wire is cut at the two pins and the piece between them is replaced by the component, turned along the wire. The place is chosen by seriesPlacement (series-insert.js).
     * Error `series-no-room`: no straight segment is long enough. Net labels, junctions and components at both ends keep their connections.
     */
    insertSeries(wireId, {type, params = {}, ports: [pp, qp]}) {
      return run('inserir em série', (s) => {
        const w = findWire(s, wireId), d = registry.getType(type), path = simplifyPath(fullPts(s, w)), n = nextId(s, 'component', d.prefix);
        const base = {id: n.id, type, domainId: d.domainId, position: {x: 0, y: 0}, rotation: 0, mirror: false, params: resolveParams(d, params)};
        const boxOf = (c) => { const at = componentPorts(registry, c).map((q) => pos(s, {componentId: c.id, portId: q.id})), xs = at.map((q) => q.x), ys = at.map((q) => q.y); return at.length ? {x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys)} : null; };
        const turned = [0, 90].map((rotation) => { const c = {...base, rotation}, st = {...s, components: [...s.components, c]}; return {rotation, p: pos(st, {componentId: n.id, portId: pp}), q: pos(st, {componentId: n.id, portId: qp})}; });
        const place = seriesPlacement(path, turned, {
          boxes: s.components.filter((c) => !registry.getType(c.type).hiddenByDefault).map(boxOf).filter(Boolean),
          paths: s.wires.filter((x) => x.id !== w.id).map((x) => fullPts(s, x)),
        });
        if (!place) fail('series-no-room', `O trecho ${wireId} é curto demais para um elemento em série; afaste os componentes.`, {wireId});
        const comp = {...base, rotation: place.rotation, position: checkPoint(place.position, 'position')};
        const [first, last] = place.reversed ? [qp, pp] : [pp, qp], extra = [];
        const wires = s.wires.filter((x) => x.id !== w.id);
        let counters = {...s.counters, component: {...s.counters.component, [d.prefix]: n.n}};
        if (place.before.length > 1) extra.push({id: w.id, from: w.from, to: {componentId: n.id, portId: first}, vertices: mapVerts(place.before)});
        if (place.after.length > 1) {
          let id = w.id;
          if (extra.length) { const nw = nextId(s, 'wire', WIRE_PREFIX); id = nw.id; counters = {...counters, wire: nw.n}; }
          extra.push({id, from: {componentId: n.id, portId: last}, to: w.to, vertices: mapVerts(place.after)});
        }
        const next = {...s, counters, components: [...s.components, comp], wires: [...wires, ...extra]};
        validateState(next, registry);
        return {state: next, result: n.id};
      });
    },
    /**
     * bypassSeries(id, [p, q]) -> the inverse of insertSeries: removes the component and joins what was at its two pins with a plain wire. A pin that only touches another pin or a junction
     * (no wire) is joined to it.
     */
    bypassSeries(id, [pp, qp]) {
      return run('trocar por fio', (s0) => {
        const c = s0.components.find((x) => x.id === id);
        if (!c) fail('unknown-component', `Componente "${id}" inexistente.`, {id});
        const ends = [pp, qp].map((portId) => ({componentId: id, portId})), at = ends.map((e) => pos(s0, e)), made = [];
        let s = s0;
        const joins = ends.map((e, k) => {
          const mine = (x) => x.componentId === id && x.portId === e.portId, P = at[k];
          if (!s0.wires.some((w) => mine(w.from) || mine(w.to))) {
            for (const o of s0.components) for (const q of o.id === id ? [] : componentPorts(registry, o)) { const t = {componentId: o.id, portId: q.id}, X = pos(s0, t); if (X && samePoint(X, P)) return t; }
            const j = s0.junctions.find((x) => samePoint(x.position, P));
            if (j) return {junctionId: j.id};
          }
          const nj = nextId(s, 'junction', JUNCTION_PREFIX), to = {junctionId: nj.id};
          made.push(nj.id);
          s = {...s, counters: {...s.counters, junction: nj.n}, junctions: [...s.junctions, {id: nj.id, position: {x: P.x, y: P.y}}], wires: s.wires.map((w) => ({...w, from: mine(w.from) ? to : w.from, to: mine(w.to) ? to : w.to}))};
          return to;
        });
        const others = s.wires.filter((w) => w.from.componentId === id || w.to.componentId === id), nw = nextId(s, 'wire', WIRE_PREFIX);
        s = {...s, counters: {...s.counters, wire: nw.n}, components: pruneRegionMembers(s.components.filter((x) => x.id !== id), new Set([id])),
          wires: [...s.wires.filter((w) => !others.includes(w)), {id: nw.id, from: joins[0], to: joins[1], vertices: mapVerts(orthogonalizePath(at, 'h'))}]};
        s = tidyJunctions(s, [...made, ...junctionsOf(others)]);
        validateState(s, registry);
        return {state: s, result: true};
      });
    },
    /** splitWire(wireId, point) -> junction id: cut a wire at any point of its path and create (or reuse) a junction there. */
    splitWire(wireId, point) {
      return run('dividir fio', (s) => {
        const r = resolveOnWire(s, wireId, point);
        return {state: r.endpoint.junctionId !== undefined ? r.state : s, result: r.endpoint.junctionId ?? null};
      });
    },
    /**
     * moveWireSegment(wireId, segIndex, delta) -> new segment index. Segment `segIndex` (0 .. vertices.length) moves
     * perpendicular to itself by `delta` (integer, or {x,y} of which only the perpendicular component is used).
     * Adjacent vertices move to keep 90 degrees; attached ends stay (a vertex is inserted next to them).
     * Consecutive drags of the same wire coalesce; call breakCoalescing() on pointer-up.
     */
    moveWireSegment(wireId, segIndex, delta) {
      return run('mover segmento', (s) => {
        const w = findWire(s, wireId), pts = fullPts(s, w);
        if (!isInt(segIndex) || segIndex < 0 || segIndex > pts.length - 2) fail('invalid-segment', `Segmento ${segIndex} inexistente no fio ${wireId}.`, {wireId, segIndex});
        const a = pts[segIndex], b = pts[segIndex + 1];
        if (a.x !== b.x && a.y !== b.y) fail('invalid-segment', 'Segmento não ortogonal.', {wireId, segIndex});
        if (a.x === b.x && a.y === b.y) fail('invalid-segment', 'Segmento de comprimento zero.', {wireId, segIndex});
        const horiz = a.y === b.y;
        const d = typeof delta === 'number' ? intOr(delta, 'delta') : intOr(horiz ? delta?.y : delta?.x, 'delta');
        if (d === 0) return {state: s, result: segIndex};
        const r = moveSegment(pts, segIndex, d);
        return {state: withWire(s, {...w, vertices: mapVerts(r.pts)}), result: r.index, key: r.index >= 0 ? `wireseg:${wireId}:${r.index}` : null};
      });
    },
    /** setWireVertices(wireId, vertices) -> true. Replaces the interior vertices of a wire (integer points); the ends stay attached. */
    setWireVertices(wireId, vertices) {
      return run('desviar fio', (s) => {
        const w = findWire(s, wireId);
        if (!Array.isArray(vertices)) fail('invalid-vertices', 'vertices deve ser uma lista.', {wireId});
        const vs = vertices.map((v) => ({x: intOr(v?.x, 'x'), y: intOr(v?.y, 'y')}));
        return {state: withWire(s, {...w, vertices: vs}), result: true};
      });
    },
    /** moveWireVertex(wireId, vertexIndex, dx, dy) -> new vertex index (or -1 if it merged). Interior vertices only. */
    moveWireVertex(wireId, vertexIndex, dx, dy) {
      return run('mover vértice', (s) => {
        const w = findWire(s, wireId);
        intOr(dx, 'dx'); intOr(dy, 'dy');
        if (!isInt(vertexIndex) || vertexIndex < 0 || vertexIndex >= w.vertices.length) fail('invalid-vertex', `Vértice ${vertexIndex} inexistente no fio ${wireId}.`, {wireId, vertexIndex});
        if (dx === 0 && dy === 0) return {state: s, result: vertexIndex};
        let r;
        try { r = moveVertex(fullPts(s, w), vertexIndex + 1, dx, dy); } catch (e) { fail('invalid-vertex', e.message, {wireId, vertexIndex}); }
        const idx = r.index < 0 ? -1 : r.index - 1;
        return {state: withWire(s, {...w, vertices: mapVerts(r.pts)}), result: idx, key: idx >= 0 ? `wirevtx:${wireId}:${idx}` : null};
      });
    },
    /**
     * deleteWireSegment(wireId, segIndex) -> ids of the remaining wires. The segment is removed; what remains on each
     * side stays as a wire whose cut end becomes a free point (the first part keeps the id). Wires left without a
     * segment disappear. Junctions at the far ends are tidied.
     */
    deleteWireSegment(wireId, segIndex) {
      return run('excluir segmento', (s) => {
        const w = findWire(s, wireId), pts = fullPts(s, w), n = pts.length;
        if (!isInt(segIndex) || segIndex < 0 || segIndex > n - 2) fail('invalid-segment', `Segmento ${segIndex} inexistente no fio ${wireId}.`, {wireId, segIndex});
        const parts = [];
        if (segIndex > 0) parts.push({from: w.from, to: {point: {...pts[segIndex]}}, vertices: pts.slice(1, segIndex)});
        if (segIndex + 1 < n - 1) parts.push({from: {point: {...pts[segIndex + 1]}}, to: w.to, vertices: pts.slice(segIndex + 2, n - 1)});
        let counters = s.counters;
        const made = parts.map((p, k) => {
          if (k === 0) return {id: w.id, ...p};
          const nn = nextId({...s, counters}, 'wire', WIRE_PREFIX);
          counters = {...counters, wire: nn.n};
          return {id: nn.id, ...p};
        });
        if (parts.length === 1 && segIndex === 0) made[0].id = w.id;
        const wires = s.wires.flatMap((x) => x.id === w.id ? made : [x]);
        const next = tidyJunctions({...s, counters, wires}, junctionsOf([w]));
        return {state: next, result: made.map((m) => m.id)};
      });
    },
    /** moveJunction(id, dx, dy): attached wires follow (rubber-band, one elbow per end). Coalesces like moveComponents. */
    moveJunction(id, dx, dy) {
      intOr(dx, 'dx'); intOr(dy, 'dy');
      return run('mover junção', (s) => {
        if (!s.junctions.some((j) => j.id === id)) fail('unknown-junction', `Junção "${id}" inexistente.`, {id});
        if (dx === 0 && dy === 0) return {state: s, result: false};
        const next = {...s, junctions: s.junctions.map((j) => j.id === id ? {...j, position: {x: j.position.x + dx, y: j.position.y + dy}} : j)};
        return {state: followWires(s, next, {junctions: new Set([id])}), result: true};
      }, 'movej:' + id);
    },
    removeWire(id) {
      return run('remover fio', (s) => {
        const w = findWire(s, id);
        return {state: tidyJunctions({...s, wires: s.wires.filter((x) => x !== w)}, junctionsOf([w])), result: id};
      });
    }
  };
  return stack;
}
