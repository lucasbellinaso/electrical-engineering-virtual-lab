import test from 'node:test';
import assert from 'node:assert/strict';
import {createDocument, fromJSON, validateState, EditorError} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {simplifyPath, followEnds, isOrthogonalPath} from '../assets/js/editor/wire-geometry.js';
import {orthogonalizeTrace, orthogonalizeTraceWithLeads, routeOrthogonal} from '../assets/js/editor/view/wire-route.js';
import {mulberry32} from '../assets/js/core/random.js';
import {makeRegistry} from './editor-fixture.mjs';

const code = (fn) => { try { fn(); } catch (e) { assert.ok(e instanceof EditorError, String(e)); return e.code; } assert.fail('expected EditorError'); };
const ep = (componentId, portId) => ({componentId, portId});
const setup = () => { const registry = makeRegistry(); const doc = createDocument({domain: 'fake', registry}); return {registry, doc, st: createCommandStack(doc)}; };
const pts = (doc, id) => doc.wirePoints(id);
// res ports at (-2,0) and (2,0) relative to position
const res = (st, x, y) => st.addComponent({type: 'res', position: {x, y}});

test('T-junction on a segment interior splits the wire, creates a junction dot and merges nets', () => {
  const {doc, st} = setup();
  res(st, 2, 0); res(st, 30, 0); res(st, 16, 20);    // R1.b(4,0) R2.a(28,0); R3.a(14,20)
  const w = st.addWire({from: ep('R1', 'b'), to: ep('R2', 'a')});
  assert.deepEqual(pts(doc, w), [{x: 4, y: 0}, {x: 28, y: 0}]);
  const w3 = st.addWire({from: ep('R3', 'a'), to: {wireId: w, point: {x: 14, y: 0}}});
  assert.equal(doc.state.junctions.length, 1);
  assert.deepEqual(doc.state.junctions[0].position, {x: 14, y: 0});
  assert.equal(doc.state.wires.length, 3);
  assert.equal(doc.nets().length, 1);
  assert.equal(doc.nets()[0].ports.length, 3);
  assert.ok(isOrthogonalPath(pts(doc, w3)));
  const dots = doc.connectionDots();
  assert.deepEqual(dots.map((d) => [d.kind, d.degree, d.x, d.y]), [['junction', 3, 14, 0]]);
  assert.equal(doc.junctionDegree('J1'), 3);
  assert.equal(code(() => st.addWire({from: ep('R3', 'b'), to: {wireId: w, point: {x: 14, y: 5}}})), 'point-not-on-wire');
  // splitting only affects the intended wire; undo restores everything
  while (st.undo());
  assert.equal(doc.state.wires.length, 0);
});

test('split at a vertex, at a free end and reuse of an existing junction', () => {
  const {doc, st} = setup();
  res(st, 2, 0); res(st, 22, 20);                    // R1.b(4,0); R2.a(20,20)
  const w = st.addWire({from: ep('R1', 'b'), to: ep('R2', 'a')});   // elbow at (20,0)
  assert.deepEqual(pts(doc, w), [{x: 4, y: 0}, {x: 20, y: 0}, {x: 20, y: 20}]);
  const j = st.splitWire(w, {x: 20, y: 0});
  assert.deepEqual(doc.state.wires.map((x) => x.vertices), [[], []]);
  assert.equal(st.splitWire(doc.state.wires[0].id, {x: 20, y: 0}), j);  // existing junction at an end: reused
  const f = st.addWire({from: {point: {x: 0, y: 40}}, to: {point: {x: 10, y: 40}}});
  const j2 = st.splitWire(f, {x: 10, y: 40});                          // free end becomes a junction
  assert.equal(doc.state.wires.find((x) => x.id === f).to.junctionId, j2);
  assert.equal(doc.state.wires.length, 3);
});

test('crossing wires without a junction stay separate nets', () => {
  const {doc, st} = setup();
  res(st, 12, 0); res(st, 12, 40); res(st, 40, 20); res(st, 40, 60);   // all horizontal parts
  const wa = st.addWire({from: {point: {x: 20, y: -10}}, to: ep('R1', 'a')});
  st.removeWire(wa);
  // horizontal wire R1.a(10,0)..R1.b(14,0)? use free points crossing explicitly
  const h = st.addWire({from: ep('R1', 'b'), to: {point: {x: 30, y: 0}}});
  const v = st.addWire({from: ep('R2', 'b'), to: {point: {x: 20, y: 40}}, vertices: [{x: 20, y: 40}]});
  const cross = st.addWire({from: {point: {x: 20, y: -10}}, to: {point: {x: 20, y: 10}}});
  assert.equal(doc.state.junctions.length, 0);
  const nets = doc.nets();
  assert.ok(nets.every((n) => n.wires.length >= 1));
  assert.notEqual(nets.find((n) => n.wires.includes(h)), nets.find((n) => n.wires.includes(cross)));
  assert.equal(nets.find((n) => n.wires.includes(cross)).wires.length, 1);
  assert.equal(doc.connectionDots().length, 0);
  void v;
});

test('port connection info and dots on ports with 2+ wires', () => {
  const {doc, st} = setup();
  res(st, 2, 0); res(st, 30, 0); res(st, 30, 20);
  assert.equal(doc.isPortConnected('R1', 'b'), false);
  st.addWire({from: ep('R1', 'b'), to: ep('R2', 'a')});
  assert.equal(doc.isPortConnected('R1', 'b'), true);
  assert.equal(doc.isPortConnected('R1', 'a'), false);
  assert.deepEqual([...doc.connectedPorts()].sort(), ['R1.b', 'R2.a']);
  assert.equal(doc.connectionDots().length, 0);
  st.addWire({from: ep('R1', 'b'), to: ep('R3', 'a')});
  assert.deepEqual(doc.connectionDots().map((d) => [d.kind, d.id, d.degree]), [['port', 'R1.b', 2]]);
});

test('followEnds: minimal rubber-band change and rigid translation', () => {
  const old = [{x: 0, y: 0}, {x: 20, y: 0}, {x: 20, y: 30}, {x: 50, y: 30}];
  // start moves down 10: only an elbow next to the start
  assert.deepEqual(followEnds(old, {x: 0, y: 10}, {x: 50, y: 30}), [{x: 0, y: 10}, {x: 20, y: 10}, {x: 20, y: 30}, {x: 50, y: 30}]);
  // end moves up 10: path keeps its first segments
  assert.deepEqual(followEnds(old, {x: 0, y: 0}, {x: 50, y: 20}), [{x: 0, y: 0}, {x: 20, y: 0}, {x: 20, y: 20}, {x: 50, y: 20}]);
  // both ends shift equally: rigid
  assert.deepEqual(followEnds(old, {x: 5, y: 5}, {x: 55, y: 35}), old.map((p) => ({x: p.x + 5, y: p.y + 5})));
  // single straight segment, end moves perpendicular: one elbow
  assert.deepEqual(followEnds([{x: 0, y: 0}, {x: 40, y: 0}], {x: 0, y: 0}, {x: 40, y: 20}), [{x: 0, y: 0}, {x: 40, y: 0}, {x: 40, y: 20}]);
});

test('moving a component keeps the user path except the end segments', () => {
  const {doc, st} = setup();
  res(st, 2, 0); res(st, 62, 40);                      // R1.b(4,0); R2.a(60,40)
  const w = st.addWire({from: ep('R1', 'b'), to: ep('R2', 'a'), vertices: [{x: 20, y: 0}, {x: 20, y: 60}, {x: 40, y: 60}, {x: 40, y: 40}]});
  assert.deepEqual(pts(doc, w).slice(1, -1), [{x: 20, y: 0}, {x: 20, y: 60}, {x: 40, y: 60}, {x: 40, y: 40}]);
  st.moveComponents(['R1'], 0, 10);                     // R1.b -> (4,10)
  assert.deepEqual(pts(doc, w), [{x: 4, y: 10}, {x: 20, y: 10}, {x: 20, y: 60}, {x: 40, y: 60}, {x: 40, y: 40}, {x: 60, y: 40}]);
  st.moveComponents(['R1', 'R2'], 10, 0);               // both move: rigid
  assert.deepEqual(pts(doc, w).slice(1, 4), [{x: 30, y: 10}, {x: 30, y: 60}, {x: 50, y: 60}]);
  while (st.undo());
  assert.deepEqual(doc.state.wires, []);
});

test('property: random moves / rotations / mirrors keep wires orthogonal, valid and undo exact', () => {
  for (const seed of [11, 12, 13, 14, 15, 16]) {
    const rnd = mulberry32(seed), int = (n) => Math.floor(rnd() * n) - Math.floor(n / 2);
    const {registry, doc, st} = setup();
    for (let i = 0; i < 5; i++) st.addComponent({type: 'res', position: {x: int(20) * 2, y: int(20) * 2}});
    for (let i = 0; i < 6; i++) {
      const a = 'R' + (1 + Math.floor(rnd() * 5)), b = 'R' + (1 + Math.floor(rnd() * 5));
      try { st.addWire({from: ep(a, rnd() < 0.5 ? 'a' : 'b'), to: ep(b, rnd() < 0.5 ? 'a' : 'b'), vertices: [{x: int(10) * 2, y: int(10) * 2}]}); } catch { /* duplicates etc. */ }
    }
    assert.ok(doc.state.wires.length > 0);
    const first = doc.state;
    for (let i = 0; i < 60; i++) {
      const id = 'R' + (1 + Math.floor(rnd() * 5)), before = doc.state, r = rnd();
      if (r < 0.5) st.moveComponents([id], int(8), int(8)); else if (r < 0.7) st.rotate([id], 90); else if (r < 0.8) st.mirror([id]);
      else if (r < 0.9 && doc.state.wires.length) { const w = doc.state.wires[Math.floor(rnd() * doc.state.wires.length)]; const n = w.vertices.length + 1; st.moveWireSegment(w.id, Math.floor(rnd() * n), int(6)); st.breakCoalescing(); }
      else if (doc.state.wires.length) { const w = doc.state.wires[Math.floor(rnd() * doc.state.wires.length)]; if (w.vertices.length) st.moveWireVertex(w.id, Math.floor(rnd() * w.vertices.length), int(6), int(6)); st.breakCoalescing(); }
      validateState(doc.state, registry);
      for (const w of doc.state.wires) {
        const p = doc.wirePoints(w.id);
        assert.ok(isOrthogonalPath(p), `seed ${seed}`);
        assert.deepEqual(simplifyPath(p), p, 'no zero-length or collinear points');
      }
      if (doc.state !== before) { const after = doc.state; st.breakCoalescing(); assert.ok(st.undo()); assert.deepEqual(doc.state, before); assert.ok(st.redo()); assert.equal(doc.state, after); }
    }
    while (st.undo());
    assert.deepEqual(doc.state.wires, []);
    assert.ok(first.wires.length > 0);
  }
});

test('moveWireSegment: stays orthogonal, attachments fixed, coalesces, undoes exactly', () => {
  const {doc, st} = setup();
  res(st, 2, 0); res(st, 62, 40);
  const w = st.addWire({from: ep('R1', 'b'), to: ep('R2', 'a'), vertices: [{x: 20, y: 0}, {x: 20, y: 40}]});  // h,v,h
  const before = doc.state, depth = st.undoDepth;
  let idx = st.moveWireSegment(w, 1, 10);                 // middle vertical segment x 20 -> 30
  assert.equal(idx, 1);
  assert.deepEqual(pts(doc, w), [{x: 4, y: 0}, {x: 30, y: 0}, {x: 30, y: 40}, {x: 60, y: 40}]);
  idx = st.moveWireSegment(w, idx, 10);
  assert.deepEqual(pts(doc, w)[1], {x: 40, y: 0});
  assert.equal(st.undoDepth, depth + 1);                  // coalesced into one entry
  st.breakCoalescing();
  // first segment: end attached to the port, a vertex is inserted
  idx = st.moveWireSegment(w, 0, 10);
  assert.deepEqual(pts(doc, w)[0], {x: 4, y: 0});
  assert.deepEqual(pts(doc, w).slice(0, 3), [{x: 4, y: 0}, {x: 4, y: 10}, {x: 40, y: 10}]);
  assert.ok(isOrthogonalPath(pts(doc, w)));
  assert.equal(idx, 1);
  st.undo(); st.undo();
  assert.deepEqual(doc.state, before);
  assert.equal(code(() => st.moveWireSegment(w, 9, 10)), 'invalid-segment');
  // object delta uses the perpendicular component only
  assert.equal(st.moveWireSegment(w, 1, {x: 10, y: 99}), 1);
  assert.deepEqual(pts(doc, w)[1], {x: 30, y: 0});
  // collapsing onto the neighbour merges collinear segments
  st.breakCoalescing();
  st.moveWireSegment(w, 1, 30);
  assert.deepEqual(pts(doc, w), [{x: 4, y: 0}, {x: 60, y: 0}, {x: 60, y: 40}]);
});

test('moveWireVertex keeps 90 degrees; deleteWireSegment splits; undo restores', () => {
  const {doc, st} = setup();
  res(st, 2, 0); res(st, 62, 40);
  const w = st.addWire({from: ep('R1', 'b'), to: ep('R2', 'a'), vertices: [{x: 20, y: 0}, {x: 20, y: 40}]});
  const before = doc.state;
  assert.equal(st.moveWireVertex(w, 0, 10, 10), 1);
  assert.ok(isOrthogonalPath(pts(doc, w)));
  assert.deepEqual(pts(doc, w).find((p) => p.x === 30 && p.y === 10), {x: 30, y: 10});
  st.undo();
  assert.deepEqual(doc.state, before);
  assert.equal(code(() => st.moveWireVertex(w, 5, 1, 1)), 'invalid-vertex');
  const ids = st.deleteWireSegment(w, 1);                 // remove middle vertical
  assert.equal(ids.length, 2);
  assert.deepEqual(doc.state.wires.map((x) => [x.from.componentId ?? 'free', x.to.componentId ?? 'free']), [['R1', 'free'], ['free', 'R2']]);
  assert.equal(doc.nets().length, 2);
  st.undo();
  assert.deepEqual(doc.state, before);
  assert.deepEqual(st.deleteWireSegment(w, 0).length, 1);  // first segment: only the tail remains
  st.undo();
  const solo = st.addWire({from: ep('R1', 'a'), to: {point: {x: 0, y: 20}}, vertices: []});
  assert.deepEqual(st.deleteWireSegment(solo, 0), []);
});

test('removing a branch dissolves the degree-2 junction and merges the wires back', () => {
  const {doc, st} = setup();
  res(st, 2, 0); res(st, 30, 0); res(st, 16, 20);
  const w = st.addWire({from: ep('R1', 'b'), to: ep('R2', 'a')});
  const base = doc.state;
  const w3 = st.addWire({from: ep('R3', 'a'), to: {wireId: w, point: {x: 14, y: 0}}});
  st.removeWire(w3);
  assert.equal(doc.state.junctions.length, 0);
  assert.deepEqual(doc.state.wires, base.wires);
  assert.equal(doc.nets().length, 1);
});

test('connectWireEnd attaches a free end to a wire interior; moveJunction follows', () => {
  const {doc, st} = setup();
  res(st, 2, 0); res(st, 30, 0); res(st, 16, 20);
  const w = st.addWire({from: ep('R1', 'b'), to: ep('R2', 'a')});
  const f = st.addWire({from: ep('R3', 'a'), to: {point: {x: 14, y: 10}}});
  st.connectWireEnd(f, 'to', {wireId: w, point: {x: 14, y: 0}});
  assert.equal(doc.nets().length, 1);
  const j = doc.state.junctions[0].id;
  st.moveJunction(j, 0, 0);
  st.moveComponents(['R3'], 6, 0);
  assert.ok(doc.state.wires.every((x) => isOrthogonalPath(doc.wirePoints(x.id))));
  assert.equal(code(() => st.connectWireEnd(f, 'to', {wireId: f, point: {x: 0, y: 0}})), 'invalid-wire');
});

test('JSON: v2 round trip and v1 migration makes diagonal wires orthogonal', () => {
  const {doc, st} = setup();
  res(st, 2, 0); res(st, 62, 40);
  st.addWire({from: ep('R1', 'b'), to: ep('R2', 'a'), vertices: [{x: 20, y: 0}]});
  const json = JSON.stringify(doc);
  assert.equal(JSON.parse(json).version, 6);
  assert.deepEqual(fromJSON(json, doc.registry).state, doc.state);
  const v1 = JSON.parse(json); v1.version = 1;
  v1.wires[0].vertices = [];                            // v1 allowed a diagonal hop (the view re-routed it)
  const m = fromJSON(v1, doc.registry);
  assert.equal(m.state.version, 6);
  assert.ok(isOrthogonalPath(m.wirePoints('W1')));
  assert.deepEqual(m.wirePoints('W1'), [{x: 4, y: 0}, {x: 60, y: 0}, {x: 60, y: 40}]);
  // v2 files with diagonal wires are refused
  const bad = JSON.parse(json); bad.wires[0].vertices = [{x: 30, y: 5}];
  assert.equal(code(() => fromJSON(bad, doc.registry)), 'wire-not-orthogonal');
  assert.equal(code(() => fromJSON({...JSON.parse(json), version: 7}, doc.registry)), 'unsupported-version');
});

const bends = (p) => p.length - 2;
test('orthogonalizeTrace: exact ends, grid, few bends on staircase and noisy traces', () => {
  const start = {x: 0, y: 0}, end = {x: 100, y: 60};
  // staircase of 3 steps, sampled densely
  const trace = [];
  for (let x = 0; x <= 40; x += 2) trace.push({x, y: 0});
  for (let y = 0; y <= 20; y += 2) trace.push({x: 40, y});
  for (let x = 40; x <= 80; x += 2) trace.push({x, y: 20});
  for (let y = 20; y <= 60; y += 2) trace.push({x: 80, y});
  for (let x = 80; x <= 100; x += 2) trace.push({x, y: 60});
  const p = orthogonalizeTrace(trace, {grid: 10, start, end});
  assert.deepEqual(p[0], start); assert.deepEqual(p.at(-1), end);
  assert.ok(isOrthogonalPath(p)); assert.ok(bends(p) <= 5, JSON.stringify(p));
  assert.deepEqual(simplifyPath(p), p);
  assert.ok(p.slice(1, -1).every((q) => q.x % 10 === 0 && q.y % 10 === 0));
  // noisy straight line + a single turn: jitter must not create bends
  const rnd = mulberry32(5), noisy = [];
  for (let x = 0; x <= 100; x += 3) noisy.push({x, y: Math.round((rnd() - 0.5) * 8)});
  for (let y = 0; y <= 60; y += 3) noisy.push({x: 100 + Math.round((rnd() - 0.5) * 8), y});
  const q = orthogonalizeTrace(noisy, {start, end});
  assert.deepEqual(q, [start, {x: 100, y: 0}, end]);
  // degenerate inputs
  assert.deepEqual(orthogonalizeTrace([], {start, end}), [start, {x: 100, y: 0}, end]);
  assert.deepEqual(orthogonalizeTrace([{x: 50, y: 0}], {start, end: {x: 100, y: 0}}), [start, {x: 100, y: 0}]);
  assert.deepEqual(orthogonalizeTrace([], {start, end: start}), [start, start]);
  // off-grid ends stay exact
  const r = orthogonalizeTrace([{x: 52, y: 4}, {x: 97, y: 31}], {start: {x: 3, y: 1}, end: {x: 98, y: 33}});
  assert.deepEqual(r[0], {x: 3, y: 1}); assert.deepEqual(r.at(-1), {x: 98, y: 33}); assert.ok(isOrthogonalPath(r));
  assert.throws(() => orthogonalizeTrace([], {start}), TypeError);
  assert.throws(() => orthogonalizeTrace([], {start, end, grid: 0}), RangeError);
});

test('routeOrthogonal: straight, preferFirst, avoids a body and existing wires', () => {
  const a = {x: 0, y: 0}, b = {x: 100, y: 40};
  assert.deepEqual(routeOrthogonal(a, b, {}).points, [a, {x: 100, y: 0}, b]);
  assert.deepEqual(routeOrthogonal(a, b, {preferFirst: 'v'}).points, [a, {x: 0, y: 40}, b]);
  assert.deepEqual(routeOrthogonal(a, {x: 100, y: 0}).points, [a, {x: 100, y: 0}]);
  const body = {x: 40, y: -20, width: 20, height: 40};
  const r = routeOrthogonal(a, {x: 100, y: 0}, {obstacles: [body]});
  assert.ok(r.routed && isOrthogonalPath(r.points));
  for (let i = 1; i < r.points.length; i++) {
    const s = r.points.slice(i - 1, i + 1), x0 = Math.min(s[0].x, s[1].x), x1 = Math.max(s[0].x, s[1].x), y0 = Math.min(s[0].y, s[1].y), y1 = Math.max(s[0].y, s[1].y);
    assert.ok(!(x1 > 40 && x0 < 60 && y1 > -20 && y0 < 20), 'segment enters the body');
  }
  assert.deepEqual(routeOrthogonal(a, {x: 100, y: 0}, {obstacles: [{x: 40, y: -20, w: 20, h: 40}]}).points, r.points);  // {w,h} accepted
  // an existing collinear wire is avoided when an equal alternative exists
  const over = routeOrthogonal(a, b, {existingWires: [[a, {x: 100, y: 0}]]});
  assert.deepEqual(over.points, [a, {x: 0, y: 40}, b]);
  // fully enclosed endpoint falls back to the plain L (routed=false)
  const wall = routeOrthogonal({x: 50, y: 0}, {x: 150, y: 0}, {obstacles: [{x: 40, y: -10, width: 20, height: 20}, {x: 45, y: -5, width: 10, height: 10}], clearance: 10});
  assert.ok(isOrthogonalPath(wall.points));
});

test('routeOrthogonal: lead-axis preference (startDir/endDir) leaves and enters along the pin axis, at least one step out', () => {
  const L = (x, y) => ({x, y});
  const firstDir = (pts) => ({x: Math.sign(pts[1].x - pts[0].x), y: Math.sign(pts[1].y - pts[0].y)});
  const lastDir = (pts) => ({x: Math.sign(pts.at(-1).x - pts.at(-2).x), y: Math.sign(pts.at(-1).y - pts.at(-2).y)});
  const len = (pts, i) => Math.abs(pts[i + 1].x - pts[i].x) + Math.abs(pts[i + 1].y - pts[i].y);
  // pin facing up, target to the lower right: unconstrained goes horizontal first, constrained leaves upward
  const free = routeOrthogonal(L(0, 0), L(100, 40), {});
  assert.deepEqual(firstDir(free.points), {x: 1, y: 0});
  const up = routeOrthogonal(L(0, 0), L(100, 40), {startDir: L(0, -1), endDir: L(-1, 0)});
  assert.ok(isOrthogonalPath(up.points) && up.routed);
  assert.deepEqual(up.points[0], L(0, 0)); assert.deepEqual(up.points.at(-1), L(100, 40));
  assert.deepEqual(firstDir(up.points), {x: 0, y: -1}); assert.ok(len(up.points, 0) >= 10, 'one grid step before turning');
  assert.deepEqual(lastDir(up.points), {x: 1, y: 0}); assert.ok(len(up.points, up.points.length - 2) >= 10);
  // pin facing left while the target is to the right: no folding back over the lead
  const back = routeOrthogonal(L(0, 0), L(100, 40), {startDir: L(-1, 0)});
  assert.deepEqual(firstDir(back.points), {x: -1, y: 0}); assert.ok(len(back.points, 0) >= 10);
  assert.ok(back.points.every((p, i, a) => i < 2 || !(a[i - 2].y === a[i - 1].y && a[i - 1].y === p.y)), 'no collinear fold');
  // facing pins on one line stay straight; too close for two leads falls back to the plain route
  assert.deepEqual(routeOrthogonal(L(0, 0), L(100, 0), {startDir: L(1, 0), endDir: L(-1, 0)}).points, [L(0, 0), L(100, 0)]);
  assert.deepEqual(routeOrthogonal(L(0, 0), L(10, 0), {startDir: L(1, 0), endDir: L(-1, 0)}).points, [L(0, 0), L(10, 0)]);
  // the lead respects obstacles: a body above the pin forces the fallback (still a valid orthogonal path)
  const blocked = routeOrthogonal(L(0, 0), L(100, 40), {startDir: L(0, -1), obstacles: [{x: -20, y: -30, width: 40, height: 25}]});
  assert.ok(isOrthogonalPath(blocked.points));
  // diagonal / zero / missing directions are ignored
  assert.deepEqual(routeOrthogonal(L(0, 0), L(100, 40), {startDir: L(1, 1), endDir: L(0, 0)}).points, free.points);
  // lead option
  const far = routeOrthogonal(L(0, 0), L(100, 60), {startDir: L(0, 1), lead: 20});
  assert.ok(len(far.points, 0) >= 20);
});

const nBends = (pts) => simplifyPath(pts).length - 2;
const dirAt = (pts, i) => ({x: Math.sign(pts[i + 1].x - pts[i].x), y: Math.sign(pts[i + 1].y - pts[i].y)});
test('routeOrthogonal: facing pins (source minus pin to an offset ground) use a single L, not a Z', () => {
  const L = (x, y) => ({x, y}), down = L(0, 1), up = L(0, -1);
  // V1 minus (dir down) -> GND1 pin below and to the left (dir up); diode cathode (dir down) -> GND2 below and to the right
  for (const [a, b] of [[L(100, 40), L(70, 130)], [L(100, 40), L(130, 120)], [L(0, 0), L(-20, 50)], [L(0, 0), L(20, 20)]]) {
    const r = routeOrthogonal(a, b, {startDir: down, endDir: up});
    assert.ok(isOrthogonalPath(r.points) && r.routed);
    assert.deepEqual(r.points[0], a); assert.deepEqual(r.points.at(-1), b);
    assert.ok(nBends(r.points) <= 1, `bends ${nBends(r.points)} ${JSON.stringify(r.points)}`);
    assert.deepEqual(dirAt(r.points, 0), down, 'still leaves along the pin axis');
    assert.ok(Math.abs(r.points[1].y - r.points[0].y) >= 10, 'at least one grid before turning');
  }
  // offset smaller than the lead: still a single L, never a jog
  const small = routeOrthogonal(L(0, 0), L(10, 60), {startDir: down, endDir: up});
  assert.ok(nBends(small.points) <= 1, JSON.stringify(small.points));
  // too close to leave a full lead before the turn: still a valid path (falls back to a route with the lead where possible)
  const close = routeOrthogonal(L(0, 0), L(20, 10), {startDir: down, endDir: up});
  assert.ok(isOrthogonalPath(close.points));
  // an obstacle on the L forces more bends, but the departure still follows the pin axis
  const blocked = routeOrthogonal(L(0, 0), L(-30, 90), {startDir: down, endDir: up, obstacles: [{x: -40, y: 80, width: 20, height: 5}]});
  assert.ok(isOrthogonalPath(blocked.points)); assert.deepEqual(dirAt(blocked.points, 0), down);
  // non-facing perpendicular pins keep both lead rules (see the lead-axis test)
  const perp = routeOrthogonal(L(0, 0), L(100, 40), {startDir: up, endDir: L(-1, 0)});
  assert.deepEqual(dirAt(perp.points, perp.points.length - 2), {x: 1, y: 0});
});

test('orthogonalizeTraceWithLeads: first / last segment follow the pin axis, no extra bend when already aligned', () => {
  const L = (x, y) => ({x, y}), down = L(0, 1), up = L(0, -1);
  const S = L(100, 50), E = L(60, 150);
  // trace that heads sideways first: the stub is inserted (one grid down) and the wire still ends at the pins
  const side = orthogonalizeTraceWithLeads([L(100, 50), L(90, 50), L(80, 50), L(70, 50), L(60, 50), L(60, 100), L(60, 140), L(60, 150)], {grid: 10, start: S, end: E, startDir: down, endDir: up});
  assert.ok(isOrthogonalPath(side)); assert.deepEqual(side[0], S); assert.deepEqual(side.at(-1), E);
  assert.deepEqual(dirAt(side, 0), down); assert.ok(side[1].y - side[0].y >= 10);
  assert.deepEqual(dirAt(side, side.length - 2), up.y === -1 ? down : up, 'arrives moving down into a pin that faces up');
  assert.ok(side.at(-1).y - side.at(-2).y >= 10);
  // trace that already leaves downward and arrives downward: no bend added compared with the plain trace
  const E2 = L(0, 150), tr = [L(100, 50), L(100, 70), L(100, 100), ...[90, 80, 70, 60, 50, 40, 30, 20, 10, 0].map((x) => L(x, 100)), L(0, 120), L(0, 140), L(0, 150)];
  const plain = orthogonalizeTrace(tr, {grid: 10, start: S, end: E2});
  const led = orthogonalizeTraceWithLeads(tr, {grid: 10, start: S, end: E2, startDir: down, endDir: up});
  assert.deepEqual(led, plain); assert.equal(nBends(led), 2);
  // straight trace between aligned facing pins stays a straight segment
  assert.deepEqual(orthogonalizeTraceWithLeads([L(0, 0), L(0, 30)], {grid: 10, start: L(0, 0), end: L(0, 60), startDir: down, endDir: up}), [L(0, 0), L(0, 60)]);
  // no directions -> identical to orthogonalizeTrace
  assert.deepEqual(orthogonalizeTraceWithLeads(tr, {grid: 10, start: S, end: E2}), plain);
  // free end (no endDir): only the departure is constrained
  const half = orthogonalizeTraceWithLeads([L(100, 50), L(120, 50), L(140, 50), L(140, 80)], {grid: 10, start: S, end: L(140, 80), startDir: down});
  assert.deepEqual(dirAt(half, 0), down); assert.deepEqual(half.at(-1), L(140, 80));
});

test('moving the components on both sides of a T junction carries the junction along; a branch to a fixed component just re-routes', () => {
  const {doc, st} = setup();
  res(st, 2, 0); res(st, 30, 0); res(st, 16, 20);    // R1.b(4,0) R2.a(28,0); R3.a(14,20)
  const w = st.addWire({from: ep('R1', 'b'), to: ep('R2', 'a')});
  st.addWire({from: ep('R3', 'a'), to: {wireId: w, point: {x: 14, y: 0}}});
  st.moveComponents(['R1', 'R2'], 0, -10);
  assert.deepEqual(doc.state.junctions[0].position, {x: 14, y: -10});
  for (const x of doc.state.wires) { assert.ok(isOrthogonalPath(pts(doc, x.id))); }
  // the through line stays straight and the junction lies on it
  const through = doc.state.wires.filter((x) => x.from.componentId === 'R1' || x.to.componentId === 'R2');
  for (const x of through) assert.ok(pts(doc, x.id).every((p) => p.y === -10));
  assert.equal(doc.nets().length, 1);
  // moving only one of them leaves the junction in place (1 of 3 wire ends moves)
  st.moveComponents(['R1'], 0, 10);
  assert.deepEqual(doc.state.junctions[0].position, {x: 14, y: -10});
});

test('moving both blocks of a T junction sideways: the vertical branch to the fixed component still meets the line at the junction', () => {
  const {doc, st} = setup();
  res(st, 2, 0); res(st, 30, 0); res(st, 16, 20);    // R1.b(4,0) R2.a(28,0); R3.a(14,20)
  const w = st.addWire({from: ep('R1', 'b'), to: ep('R2', 'a')});
  const w3 = st.addWire({from: ep('R3', 'a'), to: {wireId: w, point: {x: 14, y: 0}}});
  for (const dx of [10, -6]) {
    st.moveComponents(['R1', 'R2'], dx, 0);
    const j = doc.state.junctions[0].position, p = pts(doc, w3);
    assert.deepEqual(p.at(-1), j);
    assert.ok(isOrthogonalPath(p));
    assert.equal(p.at(-1).x, p.at(-2).x, 'the branch arrives vertically, not along the through line');
    assert.equal(doc.nets().length, 1);
  }
});
