// Command stack of the generic visual editor (experimental, no app consumer yet). Pure logic, no DOM.
// Every mutation goes through a command: a pure reducer (state) -> {state, result}. History keeps
// immutable before/after snapshots (structurally shared), so undo restores the exact previous state.
import {EditorError, ROTATIONS, checkComponentId, checkConnection, checkParamValue, checkPoint, nextId,
  normalizeEndpoint, resolveParams, checkLabelName, placementAfter, checkDisplay, WIRE_PREFIX, JUNCTION_PREFIX, endpointPosition, endpointKey, validateState} from './document.js?v=1.1.113';
import {followEnds, locateOnPath, moveSegment, moveVertex, orthogonalizePath, samePoint, simplifyPath} from './wire-geometry.js?v=1.1.113';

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
  function followWires(prev, next, {components = new Set(), junctions = new Set()}) {
    const moved = (e) => (e.componentId !== undefined && components.has(e.componentId)) || (e.junctionId !== undefined && junctions.has(e.junctionId));
    let changed = false;
    const wires = next.wires.map((w) => {
      if (!moved(w.from) && !moved(w.to)) return w;
      const oldPts = fullPts(prev, w), a = pos(next, w.from), b = pos(next, w.to);
      let pts = followEnds(oldPts, a, b);
      if (!pts.every((p, i) => i === 0 || p.x === pts[i - 1].x || p.y === pts[i - 1].y)) pts = orthogonalizePath(pts);
      const vertices = mapVerts(pts);
      if (sameVerts(vertices, w.vertices)) return w;
      changed = true;
      return {...w, vertices};
    });
    return changed ? {...next, wires} : next;
  }

  const degreeOf = (s, jid) => s.wires.reduce((n, w) => n + (w.from.junctionId === jid) + (w.to.junctionId === jid), 0);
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
  const resolveEndpoint = (s, e) => (e && typeof e === 'object' && 'wireId' in e) ? resolveOnWire(s, e.wireId, e.point)
    : {state: s, endpoint: normalizeEndpoint(s, registry, e)};
  let undoStack = [], redoStack = [];       // entries: {label, before, after, key}
  let tx = null;                            // {depth, label, before}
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

    /** Subscribe to change events {type:'do'|'undo'|'redo'|'rollback'|'clear', label, state, previous, inTransaction}. Returns unsubscribe. */
    subscribe(fn) {
      if (typeof fn !== 'function') fail('invalid-listener', 'Listener deve ser função.');
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    unsubscribe(fn) { return listeners.delete(fn); },
    /** Close the coalescing run: the next move starts a new history entry. */
    breakCoalescing() { lastKey = null; },

    undo() {
      if (tx) fail('transaction-open', 'undo indisponível dentro de transação.');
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
      const e = redoStack.pop();
      if (!e) return false;
      const prev = doc.state;
      undoStack.push(e); lastKey = null;
      doc.replaceState(e.after, {validate: false});
      emit('redo', e.label, prev);
      return true;
    },
    clearHistory() { undoStack = []; redoStack = []; lastKey = null; emit('clear', 'clear', doc.state); },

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
    addComponent({type, position = {x: 0, y: 0}, rotation = 0, mirror = false, params = {}, id} = {}) {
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
          cid = id;
        } else {
          const n = nextId(s, 'component', d.prefix);
          cid = n.id;
          counters = {...s.counters, component: {...s.counters.component, [d.prefix]: n.n}};
        }
        const comp = {id: cid, type, domainId: d.domainId, position: pos, rotation, mirror, params: p};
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
        const next = {...s, components: s.components.filter((c) => !set.has(c.id)), wires: s.wires.filter((w) => !gone.includes(w))};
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
        if (dx === 0 && dy === 0) return {state: s, result: false};
        return {state: followWires(s, mapComponents(s, set, (c) => ({...c, position: {x: c.position.x + dx, y: c.position.y + dy}})), {components: set}), result: true};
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
     * setDisplay(id | ids, {name?, value?}): show/hide the component's name and value labels (both default to true).
     * The field is stored only when something is hidden, so default components keep the old JSON shape. Undoable.
     */
    setDisplay(ids, flags) {
      return run('exibir/ocultar rótulos', (s) => {
        const set = idList(s, ids);
        checkDisplay(flags, 'setDisplay');
        if (!Object.keys(flags).length) return {state: s, result: false};
        let changed = false;
        const next = mapComponents(s, set, (c) => {
          const cur = {name: c.display?.name !== false, value: c.display?.value !== false};
          const merged = {...cur, ...flags};
          if (merged.name === cur.name && merged.value === cur.value) return c;
          changed = true;
          const {display, ...rest} = c;
          return merged.name && merged.value ? rest : {...rest, display: merged};
        });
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
        return {state: mapComponents(s, new Set([id]), (x) => ({...x, params: {...x.params, [name]: value}})), result: true};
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
        const s = rb.state, a = ra.endpoint, b = rb.endpoint;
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
     * the new junction coincides with the port, which connects them (no extra wire). Shares the coalescing key of moveComponents, so right
     * after a drag it merges into the same history entry.
     */
    joinPortsToWires(ids) {
      let count = 0;
      return run('mover', (s0) => {
        const set = idList(s0, ids);
        let s = s0;
        for (const cid of set) {
          const c = s.components.find((x) => x.id === cid), d = registry.getType(c.type);
          for (const p of d.ports) {
            const P = pos(s, {componentId: cid, portId: p.id});
            if (!P) continue;
            const wires = s.wires;
            const taken = wires.some((w) => (w.from.componentId === cid && w.from.portId === p.id) || (w.to.componentId === cid && w.to.portId === p.id))
              || wires.some((w) => [w.from, w.to].some((e) => e.componentId === undefined && samePoint(pos(s, e), P)))
              || s.junctions.some((j) => samePoint(j.position, P))
              || s.components.some((o) => o.id !== cid && registry.getType(o.type).ports.some((q) => samePoint(pos(s, {componentId: o.id, portId: q.id}) ?? {x: NaN, y: NaN}, P)));
            if (taken) continue;
            const w = wires.find((x) => {
              if ([x.from, x.to].some((e) => e.componentId === cid)) return false;
              const loc = locateOnPath(fullPts(s, x), P), last = x.vertices.length + 1;
              return loc && loc.vertex !== 0 && loc.vertex !== last;
            });
            if (!w) continue;
            s = resolveOnWire(s, w.id, P).state; count++;
          }
        }
        return {state: s, result: count};
      }, (() => { try { return 'move:' + [...idList(doc.state, ids)].sort().join(','); } catch { return null; } })());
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
