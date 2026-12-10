import test from 'node:test';
import assert from 'node:assert/strict';
import {createDocument, validateState, EditorError} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {mulberry32} from '../assets/js/core/random.js';
import {makeRegistry} from './editor-fixture.mjs';

const code = (fn) => { try { fn(); } catch (e) { assert.ok(e instanceof EditorError, String(e)); return e.code; } assert.fail('expected EditorError'); };
const setup = (opts) => { const registry = makeRegistry(); const doc = createDocument({registry}); return {registry, doc, st: createCommandStack(doc, opts)}; };
const ep = (componentId, portId) => ({componentId, portId});

test('Canvas sessions preserve independent undo and redo across tab switches', () => {
  const {doc, st} = setup();
  const id = st.addComponent({type:'res', position:{x:10,y:20}});
  st.moveComponents(id, 20, 30);
  st.undo();
  const first = st.captureSession();
  st.clearHistory();
  st.addComponent({type:'node'});
  const second = st.captureSession();
  st.restoreSession(first);
  assert.equal(st.canRedo, true);
  st.redo();
  assert.deepEqual(doc.getComponent(id).position, {x:30,y:50});
  st.restoreSession(second);
  assert.equal(doc.state.components.length, 2);
  st.undo();
  assert.equal(doc.state.components.length, 1);
  st.restoreSession(first);
  assert.equal(st.canRedo, true);
  st.begin();
  assert.equal(code(() => st.captureSession()), 'transaction-open');
  st.rollback();
});

test('do/undo/redo restore exact states and clear redo on new command', () => {
  const {doc, st} = setup();
  const s0 = doc.state;
  assert.equal(st.canUndo, false);
  const id = st.addComponent({type: 'res', position: {x: 1, y: 1}});
  const s1 = doc.state;
  assert.equal(st.undoLabel, 'adicionar res');
  assert.equal(st.undo(), true);
  assert.equal(doc.state, s0);
  assert.equal(st.redo(), true);
  assert.deepEqual(doc.state, s1);
  st.undo();
  st.addComponent({type: 'node'});                 // new command drops redo
  assert.equal(st.canRedo, false);
  assert.equal(st.redo(), false);
  assert.equal(st.undo(), true); assert.equal(st.undo(), false);
  assert.equal(id, 'R1');
});

test('command semantics: rotate, mirror, setParam, rename, remove with attached wires', () => {
  const {doc, st} = setup();
  st.addComponent({type: 'res'}); st.addComponent({type: 'res'}); st.addComponent({type: 'res'});
  st.addWire({from: ep('R1', 'b'), to: ep('R2', 'a')});
  st.addWire({from: ep('R2', 'b'), to: ep('R3', 'a')});
  st.rotate(['R1', 'R2']); st.rotate('R1', 270); st.rotate('R3', -90);
  assert.deepEqual(['R1', 'R2', 'R3'].map((i) => doc.getComponent(i).rotation), [0, 90, 270]);
  assert.equal(st.rotate('R1', 360), false);
  assert.equal(code(() => st.rotate('R1', 45)), 'invalid-rotation');
  st.mirror('R1'); assert.equal(doc.getComponent('R1').mirror, true); st.mirror('R1'); assert.equal(doc.getComponent('R1').mirror, false);
  assert.equal(st.setParam('R1', 'r', 4700), true);
  assert.equal(doc.getComponent('R1').params.r, 4700);
  assert.equal(st.setParam('R1', 'r', 4700), false);   // no-op leaves no history
  const depth = st.undoDepth;
  assert.equal(code(() => st.setParam('R1', 'r', -5)), 'invalid-param');
  assert.equal(code(() => st.setParam('R1', 'r', '10')), 'invalid-param');
  assert.equal(code(() => st.setParam('R1', 'r', NaN)), 'invalid-param');
  assert.equal(code(() => st.setParam('R1', 'tol', '7%')), 'invalid-param');
  assert.equal(code(() => st.setParam('R1', 'n', 1.5)), 'invalid-param');
  assert.equal(code(() => st.setParam('R1', 'n', 10)), 'invalid-param');
  assert.equal(code(() => st.setParam('R1', 'on', 'x')), 'invalid-param');
  assert.equal(code(() => st.setParam('R1', 'nope', 1)), 'invalid-param');
  assert.equal(code(() => st.setParam('R9', 'r', 1)), 'unknown-component');
  assert.equal(st.undoDepth, depth);                   // failed commands leave no trace
  // rename: unique and wires follow
  assert.equal(st.renameComponent('R2', 'Rmid'), 'Rmid');
  assert.equal(doc.state.wires[0].to.componentId, 'Rmid');
  assert.equal(code(() => st.renameComponent('R3', 'R1')), 'duplicate-id');
  assert.equal(code(() => st.renameComponent('R3', 'bad id')), 'invalid-id');
  assert.equal(code(() => st.renameComponent('R3', 'a__b')), 'invalid-id');
  assert.equal(code(() => st.renameComponent('R9', 'X')), 'unknown-component');
  assert.equal(st.addComponent({type: 'res', id: 'R4'}), 'R4');
  st.renameComponent('R3', 'R5'); st.addComponent({type: 'res'}); st.addComponent({type: 'res'}); // counter skips taken ids
  assert.deepEqual(doc.state.components.map((c) => c.id), ['R1', 'Rmid', 'R5', 'R4', 'R5'.length ? 'R6' : '', 'R7']);
  assert.equal(code(() => st.addComponent({type: 'res', id: 'R1'})), 'duplicate-id');
  // removal cuts every attached wire in one undoable step
  const before = doc.state;
  st.removeComponent('Rmid');
  assert.equal(doc.state.wires.length, 0);
  assert.equal(doc.state.components.some((c) => c.id === 'Rmid'), false);
  st.undo();
  assert.equal(doc.state, before);
  assert.equal(code(() => st.removeComponent('nope')), 'unknown-component');
  assert.equal(code(() => st.removeComponent([])), 'empty-selection');
  const w = doc.state.wires[0].id;
  st.removeWire(w); assert.equal(code(() => st.removeWire(w)), 'unknown-wire');
});

test('move: integer grid only, coalescing of the same selection, breaks on other commands', () => {
  const {doc, st} = setup();
  st.addComponent({type: 'res'}); st.addComponent({type: 'res'});
  const base = st.undoDepth, s0 = doc.state;
  for (let i = 0; i < 10; i++) st.moveComponents(['R1', 'R2'], 1, 2);
  assert.equal(st.undoDepth, base + 1);
  assert.deepEqual(doc.getComponent('R2').position, {x: 10, y: 20});
  st.moveComponents(['R2', 'R1'], 1, 0);               // same set, other order: still coalesces
  assert.equal(st.undoDepth, base + 1);
  st.moveComponents('R1', 1, 0);                       // different selection
  assert.equal(st.undoDepth, base + 2);
  st.undo(); st.undo();
  assert.equal(doc.state, st.state);
  assert.deepEqual(doc.getComponent('R1').position, {x: 0, y: 0});
  st.redo();
  assert.deepEqual(doc.getComponent('R1').position, {x: 11, y: 20});
  st.undo(); assert.equal(doc.state.components[0].position.x, 0);
  // break by explicit call, by interleaved command and by undo
  st.moveComponents('R1', 1, 0); st.breakCoalescing(); st.moveComponents('R1', 1, 0);
  assert.equal(st.undoDepth, base + 2);
  st.rotate('R1'); st.moveComponents('R1', 1, 0); assert.equal(st.undoDepth, base + 4);
  assert.equal(st.moveComponents('R1', 0, 0), false);  // no-op
  assert.equal(st.undoDepth, base + 4);
  assert.equal(code(() => st.moveComponents('R1', 0.5, 1)), 'invalid-point');
  assert.equal(code(() => st.moveComponents('Rx', 1, 1)), 'unknown-component');
  assert.equal(code(() => st.moveComponents([], 1, 1)), 'empty-selection');
  void s0;
});

test('transactions: single history entry, nesting, rollback, no undo inside', () => {
  const {doc, st} = setup();
  const s0 = doc.state;
  st.begin('lote');
  const a = st.addComponent({type: 'res'}), b = st.addComponent({type: 'res'});
  st.begin(); st.addWire({from: ep(a, 'b'), to: ep(b, 'a')}); st.commit();
  assert.equal(st.undoDepth, 0);                       // nothing recorded until outer commit
  assert.equal(st.inTransaction, true);
  assert.equal(code(() => st.undo()), 'transaction-open');
  st.commit();
  assert.equal(st.undoDepth, 1); assert.equal(st.undoLabel, 'lote');
  st.undo(); assert.equal(doc.state, s0);
  st.redo(); assert.equal(doc.state.components.length, 2);
  // rollback restores state and records nothing
  const s1 = doc.state;
  st.begin('x'); st.addComponent({type: 'node'}); st.rollback();
  assert.equal(doc.state, s1); assert.equal(st.undoDepth, 1);
  // transaction() helper rolls back on error
  assert.throws(() => st.transaction('t', (s) => { s.addComponent({type: 'node'}); s.setParam('R1', 'r', -1); }), EditorError);
  assert.equal(doc.state, s1); assert.equal(st.inTransaction, false);
  assert.equal(st.transaction('ok', (s) => s.addComponent({type: 'node'})), 'G1');
  assert.equal(st.undoDepth, 2);
  st.begin(); st.commit(); assert.equal(st.undoDepth, 2);  // empty transaction leaves no entry
  assert.equal(code(() => st.commit()), 'no-transaction');
  assert.equal(code(() => st.rollback()), 'no-transaction');
  // moves inside a transaction do not coalesce into earlier entries
  st.moveComponents('R1', 1, 1); st.begin(); st.moveComponents('R1', 1, 1); st.commit();
  assert.equal(st.undoDepth, 4);
});

test('history limit drops the oldest entries', () => {
  const {st} = setup({limit: 5});
  for (let i = 0; i < 12; i++) st.addComponent({type: 'node'});
  assert.equal(st.undoDepth, 5);
  let n = 0; while (st.undo()) n++;
  assert.equal(n, 5);
  assert.equal(st.state.components.length, 7);
  assert.equal(code(() => createCommandStack(createDocument({registry: makeRegistry()}), {limit: 0})), 'invalid-limit');
  assert.equal(setup().st.limit, 500);
});

test('change events: subscribe, unsubscribe, payload, listener errors isolated', () => {
  const errors = [];
  const {st} = setup({onListenerError: (e) => errors.push(e)});
  const seen = [];
  const off = st.subscribe((e) => seen.push([e.type, e.label, e.inTransaction, e.state === st.state, e.previous !== e.state]));
  st.subscribe(() => { throw new Error('listener boom'); });
  st.addComponent({type: 'res'}); st.undo(); st.redo();
  st.begin(); st.addComponent({type: 'node'}); st.rollback();
  assert.deepEqual(seen.map((s) => s[0]), ['do', 'undo', 'redo', 'do', 'rollback']);
  assert.equal(seen[3][2], true);
  assert.ok(seen.every((s) => s[3] && s[4]));
  assert.equal(errors.length, 5);                       // reported to onListenerError, never breaking the stack
  off();
  const n = seen.length; st.addComponent({type: 'node'});
  assert.equal(seen.length, n);
  assert.equal(code(() => st.subscribe(5)), 'invalid-listener');
});

// ---- property test: random command sequences ----
function randomCommand(st, rnd) {
  const s = st.state, pick = (a) => a[Math.floor(rnd() * a.length)];
  const comps = s.components.map((c) => c.id);
  const int = (n) => Math.floor(rnd() * n) - Math.floor(n / 2);
  const types = ['res', 'node', 'src', 'gain', 'probe', 'ores'];
  const op = Math.floor(rnd() * 13);
  const sel = () => comps.filter(() => rnd() < 0.5);
  const portsOf = (id) => st.doc.ports(id);
  const randEp = () => {
    const r = rnd();
    if (r < 0.15 && s.junctions.length) return {junctionId: pick(s.junctions).id};
    if (r < 0.2) return {point: {x: int(10), y: int(10)}};
    if (!comps.length) return {point: {x: 0, y: 0}};
    const id = pick(comps); const p = pick(portsOf(id)); return ep(id, p.id);
  };
  switch (op) {
    case 0: case 1: return () => st.addComponent({type: pick(types), position: {x: int(20), y: int(20)}, rotation: pick([0, 90, 180, 270])});
    case 2: return () => st.removeComponent(pick(comps));
    case 3: case 4: return () => st.moveComponents(sel(), int(5), int(5));
    case 5: return () => st.rotate(sel(), pick([90, -90, 180, 0]));
    case 6: return () => st.mirror(sel());
    case 7: return () => st.setParam(pick(comps), pick(['r', 'k', 'tol', 'n']), pick([1, 5, -1, 100, '5%', 'x']));
    case 8: case 9: return () => st.addWire({from: randEp(), to: randEp(), vertices: [{x: int(9), y: int(9)}]});
    case 10: return () => st.removeWire(pick(s.wires)?.id);
    case 11: return () => st.addJunction({position: {x: int(9), y: int(9)}});
    default: return () => st.renameComponent(pick(comps), pick(['A', 'B', 'R1', 'K2', 'Q9']));
  }
}

test('property: random sequences keep invariants; undo-all/redo-all are exact; JSON round trips', () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const rnd = mulberry32(seed);
    const {registry, doc, st} = setup();
    const snapshots = [doc.state];
    let applied = 0, rejected = 0;
    for (let i = 0; i < 150; i++) {
      let f; try { f = randomCommand(st, rnd); } catch { continue; } // e.g. pick from empty list
      const depth = st.undoDepth, before = doc.state;
      try { f(); } catch (e) {
        assert.ok(e instanceof EditorError, `seed ${seed}: ${e}`);
        assert.equal(doc.state, before); assert.equal(st.undoDepth, depth); rejected++; continue;
      }
      validateState(doc.state, registry);
      if (doc.state !== before) {
        applied++;
        // do + undo restores the exact previous state, redo restores the result
        const after = doc.state;
        const coalesced = st.undoDepth === depth;
        if (!coalesced) {
          assert.equal(st.undo(), true);
          assert.deepEqual(doc.state, before); assert.equal(doc.state, before);
          assert.equal(st.redo(), true); assert.equal(doc.state, after);
          snapshots.push(after);
        } else snapshots[snapshots.length - 1] = after;
      }
    }
    assert.ok(applied > 20 && rejected > 0, `seed ${seed}: applied ${applied} rejected ${rejected}`);
    const final = doc.state;
    const rt = JSON.parse(JSON.stringify(doc));
    assert.deepEqual(createDocumentFromJson(rt, registry).state, final);
    let steps = 0; while (st.undo()) steps++;
    assert.deepEqual(doc.state.components, []); assert.deepEqual(doc.state.wires, []);
    assert.deepEqual(doc.state, snapshots[0]);
    while (st.redo()) steps--;
    assert.equal(steps, 0); assert.equal(doc.state, final);
  }
});
import {fromJSON} from '../assets/js/editor/document.js';
function createDocumentFromJson(j, reg) { return fromJSON(j, reg); }
